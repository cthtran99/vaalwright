import type {Candidate,ClassData,CompletionSpec,Target,ItemState,PlanInput} from './model';
import {modText} from './items';
import {maxCatalystQuality} from './catalysts';
import {goalPresent,satisfies,preparationPresent,frozenFinal} from './goals';
import {affixCaps} from './model';
export interface StatMapping { ids?: string[]; text?:string; searchable?: boolean; reason?: string }
export interface MappingFile { classes: Record<string, Record<string, StatMapping>>; dynamic?: Record<string, {id:string;type:string}[]> }
export function makeQuery(data: ClassData, variant: string, baseName: string, itemLevel: number, targets: Target[], mappings: MappingFile, mode: 'finished' | 'partial' | 'scratch',baseRarity:'normal'|'magic'='normal',source?:'fractured') {
  const groups = targets.flatMap(target => {
    const mod = data.mods.find(m => m.id === target.mod)!;
    const map = mappings.classes[data.class]?.[target.mod];
    const tier = mod.tiers[variant]?.find(t => t.tier === target.tier);
    return mod.lines.flatMap((line,index)=>{
      let ids=mappings.dynamic?.[modText(line)]?.filter(row=>source?row.type===source:mod.section==='crafted'?row.type==='crafted':mod.section==='desecrated'?row.type==='desecrated':true).map(row=>row.id) ?? [];
      // Text normalization intentionally removes annotations for item parsing.
      // A class-mapped Local stat must nevertheless keep its trade identity:
      // global Attack Speed is a different effect, not another source of the
      // required local weapon affix. Retain every matching source namespace.
      const localMappings=Object.values(mappings.classes[data.class]??{}).filter(row=>row.text&&/\(Local\)/i.test(row.text)&&modText(row.text)===modText(line));
      if(localMappings.length){
        const mapped=new Set(localMappings.flatMap(row=>row.ids??[]).map(id=>id.slice(id.indexOf('.')+1)));
        const local=ids.filter(id=>mapped.has(id.slice(id.indexOf('.')+1)));
        if(local.length)ids=local;
      }
      if (!source && !ids.length && index===0) ids=map?.ids??[];
      if (!ids.length) return [];
      const single=(line.match(/#/g)?.length??0)===1;
      const minimum=target.rollFloor&&mod.lines.length===1?target.rollFloor.reduce((a,b)=>a+b,0)/target.rollFloor.length:single?Math.min(...(tier?.values[index]??[])):undefined;
      const maximum=target.exactTier&&single&&mod.lines.length===1?Math.max(...(tier?.values[0]??[])):undefined;
      return [{type:'count',value:{min:1},filters:[...new Set(ids)].map(id=>({id,value:{...(Number.isFinite(minimum)?{min:minimum}:{}),...(Number.isFinite(maximum)?{max:maximum}:{})}}))}];
    });
  });
  return {
    query: {
      status: { option: 'securable' }, type: baseName,
      stats: mode==='scratch'?[]:mode==='partial'?[{type:'count',value:{min:1},filters:groups.flatMap(group=>group.filters)}]:groups,
      filters: {
        type_filters: { filters: { rarity: { option: mode === 'scratch' ? baseRarity : 'nonunique' }, ilvl: { min: itemLevel } } },
        misc_filters: { filters: { ...(mode==='finished'&&!source?{}:{corrupted:{option:'false'},mirrored:{option:'false'},sanctified:{option:'false'}}), identified: { option: 'true' } } },
        trade_filters: { filters: { collapse: { option: 'true' } } },
      },
    }, sort: { price: 'asc' },
  };
}

export function hasFracturedTarget(candidate:Candidate,targets:Target[],data:ClassData,variant:string){
  return candidate.state.mods.some(row=>row.fractured&&targets.some(target=>satisfies(row,target,data,variant)));
}
export function purchasedFractureMatches(state:ItemState,target:Target,input:Pick<PlanInput,'data'|'variant'|'completion'>){
  return state.mods.some(row=>row.fractured&&(input.completion?.sanctify?frozenFinal(row,target,input):satisfies(row,target,input.data,input.variant)));
}
export function selectPartialCandidates(candidates:Candidate[],targets:Target[],data:ClassData,variant:string,safe:boolean,qualitySetups=false,completion?:CompletionSpec){
  if(completion?.sanctify){
    const input={data,variant,completion},byId=new Map(data.mods.map(m=>[m.id,m]));
    const viable=candidates.filter(c=>{
      const caps=affixCaps(data,c.baseName??'');
      return (['prefix','suffix'] as const).every(side=>{
        const locked=c.state.mods.filter(r=>r.fractured&&byId.get(r.mod)?.kind===side);
        if(locked.some(r=>!targets.some(t=>frozenFinal(r,t,input))))return false;
        const missing=targets.filter(t=>byId.get(t.mod)?.kind===side&&!locked.some(r=>frozenFinal(r,t,input)));
        return locked.length+missing.length<=caps[side];
      });
    });
    const score=(c:Candidate)=>targets.filter(t=>preparationPresent(c.state,t,input)).length;
    const fractured=viable.filter(c=>c.state.mods.some(r=>targets.some(t=>frozenFinal(r,t,input))));
    // Keep cheap seeds and richer partials; the cheapest upfront item need not
    // have the cheapest full craft. Incompatible locked slots cannot crowd out
    // a usable fracture in the bounded candidate set.
    const cheap=[...fractured].sort((a,b)=>a.price-b.price).slice(0,8);
    const rich=[...fractured].sort((a,b)=>score(b)-score(a)||a.price-b.price).slice(0,8);
    const unfractured=viable.filter(c=>!c.state.mods.some(r=>r.fractured)&&c.state.mods.some(r=>r.mod===completion.sanctify!.requiredFracture));
    const seeds=[...[...unfractured].sort((a,b)=>a.price-b.price).slice(0,3),...[...unfractured].sort((a,b)=>score(b)-score(a)||a.price-b.price).slice(0,3)];
    const lockedSetups=targets.flatMap(t=>fractured.filter(c=>c.state.mods.some(r=>frozenFinal(r,t,input))).sort((a,b)=>a.price-b.price).slice(0,3));
    const other=[...viable].sort((a,b)=>score(b)-score(a)||a.price-b.price).slice(0,6);
    return [...new Map([...cheap,...rich,...lockedSetups,...seeds,...other].map(c=>[c.id,c])).values()];
  }
  const rows=[...candidates].sort((a,b)=>(safe?targets.filter(t=>goalPresent(b.state,t,data,variant)).length-targets.filter(t=>goalPresent(a.state,t,data,variant)).length:0)||a.price-b.price);
  // Keep one cheapest listing for each useful fracture, even when its upfront
  // quote is high. A low starting price is not a total-completion cost.
  const fractured=targets.flatMap(target=>rows.filter(c=>hasFracturedTarget(c,[target],data,variant)).sort((a,b)=>a.price-b.price).slice(0,1));
  const prepared=qualitySetups?rows.filter(c=>maxCatalystQuality(data,variant,c.baseName??'',c.state)>maxCatalystQuality(data,variant,c.baseName??'',{rarity:'Rare',mods:[]})&&c.state.mods.some(r=>r.fractured&&data.mods.find(m=>m.id===r.mod)?.lines.includes('+#% to Maximum Quality'))).sort((a,b)=>a.price-b.price).slice(0,2):[];
  return [...new Map([...fractured,...prepared,...rows].map(c=>[c.id,c])).values()].slice(0,Math.max(6,fractured.length));
}
