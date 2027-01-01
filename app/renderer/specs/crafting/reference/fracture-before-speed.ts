import {affixCaps,normalMods} from '../../../src/web/crafting/model';
import type {ItemState,PlanInput,PlanStep,RolledMod} from '../../../src/web/crafting/model';
import {eligibleTiers} from '../../../src/web/crafting/pool';
import {satisfies,satisfiesPreparation,frozenFinal,preparationPresent} from '../../../src/web/crafting/goals';

export interface FractureEdge {p:number;state:ItemState;trace:PlanStep[]}
export interface FractureAction {kind:'fracture';label:string;names:string[];cost:number;edges:FractureEdge[];protection:number;quantities:Record<string,number>;risky:number}
// Local, finite fill/fracture/cleanup kernels. Irrelevant filler families never
// enter the global acquisition graph. Every draw still uses its actual legal
// family pool; all miss costs and the 1-in-4 fracture are retained.
export function earlyFractures(input:PlanInput,state:ItemState,itemLevel:number,cache?:Map<string,FractureAction[]>):FractureAction[]{
  if(!cache)return buildEarlyFractures(input,state,itemLevel);
  const frame:ItemState={rarity:state.rarity,mods:structuredClone([...state.mods].sort((a,b)=>a.mod.localeCompare(b.mod)||a.tier-b.tier))};
  const key=JSON.stringify([itemLevel,frame]);let result=cache.get(key);
  if(!result){result=buildEarlyFractures(input,frame,itemLevel);cache.set(key,result);}
  // The caller owns this cache for one immutable price/input snapshot. Reuse
  // only affix mathematics; each candidate keeps its own quality/socket/rune
  // metadata and every trace receives that candidate's frame.
  const attach=(s:ItemState)=>({...state,...s});
  return result.filter(a=>a.names.every(n=>{const p=input.prices[n];return p&&p.value>0&&Number.isFinite(p.observedAt)&&p.observedAt<=Date.now()&&Date.now()-p.observedAt<=35*60000;})).map(a=>({...a,edges:a.edges.map(e=>({...e,state:attach(e.state),trace:e.trace.map(t=>({...t,before:attach(t.before),after:attach(t.after)}))}))}));
}
function buildEarlyFractures(input:PlanInput,state:ItemState,itemLevel:number):FractureAction[]{
  if(!input.completion?.sanctify||state.mods.length>=4||state.mods.some(r=>r.fractured))return[];
  // Price each usable early lock separately. A numeric modifier may be frozen
  // only when its entire ordinary range meets the original final requirement.
  const eligible=state.mods.filter(r=>input.targets.some(t=>frozenFinal({...r,values:undefined,fractured:true},t,input)));
  return eligible.flatMap(r=>buildForTarget(input,state,itemLevel,r.mod));
}
function buildForTarget(input:PlanInput,state:ItemState,itemLevel:number,fractureTarget:string):FractureAction[]{
  const spec=input.completion?.sanctify,byId=new Map(input.data.mods.map(m=>[m.id,m]));
  if(!spec||input.objective==='guaranteed'||state.rarity==='Normal'||state.mods.length>=4||state.mods.some(r=>r.fractured||r.desecrated||r.unrevealed))return[];
  const now=Date.now(),unitPrices=new Map(Object.entries(input.prices).map(([name,p])=>[name,p&&p.value>0&&Number.isFinite(p.value)&&Number.isFinite(p.observedAt)&&p.observedAt<=now&&now-p.observedAt<=35*60000?p.value:null]));
  const price=(name:string)=>unitPrices.get(name)??null;
  if(price('Fracturing Orb')==null)return[];
  const caps=affixCaps(input.data,input.baseName),goals=[...input.targets,...spec.protectedTargets];
  const wanted=(r:RolledMod)=>input.targets.some(t=>satisfiesPreparation(r,t,input));
  const protectedRow=(r:RolledMod)=>goals.some(t=>preparationPresent({rarity:state.rarity,mods:[r]},t,input));
  const grades=[{regal:'Regal Orb',exalt:'Exalted Orb',floor:0},{regal:'Greater Regal Orb',exalt:'Greater Exalted Orb',floor:35},{regal:'Perfect Regal Orb',exalt:'Perfect Exalted Orb',floor:50}];
  const pools=grades.map(g=>normalMods(input.data,input.variant).flatMap(mod=>eligibleTiers(mod,input.variant,itemLevel,g.floor).map(tier=>({mod,tier}))));
  if(pools.some(pool=>pool.some(e=>!(e.tier.weight!>0)||e.tier.weightSource==='unknown'||!input.allowEstimates&&e.tier.weightSource!=='poe2db')))return[];
  const groupedPools=pools.map(pool=>{
    const groups=new Map<string,{mod:typeof pool[number]['mod'];row:RolledMod;weight:number;good:boolean;protect:boolean}>();
    for(const e of pool){const row={mod:e.mod.id,tier:e.tier.tier},good=wanted(row),protect=protectedRow(row),id=e.mod.id+':'+(good?e.tier.tier:protect?'protected':'junk');const old=groups.get(id);if(old)old.weight+=e.tier.weight!;else groups.set(id,{mod:e.mod,row,weight:e.tier.weight!,good,protect});}
    return [...groups.values()];
  });
  const sequences:number[][]=[];
  function schedules(path:number[]){if(path.length===4-state.mods.length){sequences.push(path);return;}for(let g=0;g<3;g++)schedules([...path,g]);}schedules([]);
  const useful=new Map(pools.flat().map(e=>{const r={mod:e.mod.id,tier:e.tier.tier};return [r.mod+':'+r.tier,{wanted:wanted(r),protected:protectedRow(r)}] as const;}));
  const rowFlags=new WeakMap<RolledMod,{wanted:boolean;protected:boolean}>();
  const flags=(r:RolledMod)=>{let f=rowFlags.get(r);if(!f){f=useful.get(r.mod+':'+r.tier)??{wanted:wanted(r),protected:protectedRow(r)};rowFlags.set(r,f);}return f;};
  const isWanted=(r:RolledMod)=>flags(r).wanted;
  const isProtected=(r:RolledMod)=>flags(r).protected;
  const results:FractureAction[]=[];
  const makeStep=(before:ItemState,after:ItemState,label:string,names:string[],p:number,cost:number,note:string):PlanStep=>({kind:label==='Fracturing Orb'?'fracture':'prepare',label,currencies:names,probability:p,protectionChance:1,cost,before,after,chanceLabel:label==='Fracturing Orb'?'Lock '+byId.get(fractureTarget)!.lines.join(' / ')+'; wrong fracture requires a replacement':label==='Fill a fracture slot'?'Random filler; inspect the result before continuing':'Only unwanted modifiers can be removed',onMiss:'Stop and re-copy. Never remove or reroll a required modifier. A wrong fracture requires a new seed; its full cost is included.',note});
  for(const schedule of sequences){
    const quantities:Record<string,number>={},edges=new Map<string,FractureEdge&{witness:number}>();
    const spend=(name:string,n:number)=>{quantities[name]=(quantities[name]??0)+n;};
    function visit(s:ItemState,mass:number,depth:number,trace:PlanStep[]){
      const removable=s.mods.filter(r=>r.mod!==fractureTarget),keptNow=removable.filter(isWanted),junkNow=removable.filter(r=>!isWanted(r));
      // Once junk shares a side with an unfrozen required stat, adding more
      // fillers cannot make the eventual cleanup safe. Reject that branch now.
      if(junkNow.some(isProtected)||junkNow.some(r=>keptNow.some(k=>byId.get(k.mod)!.kind===byId.get(r.mod)!.kind)))return;
      if(depth<schedule.length){
        const g=grades[schedule[depth]],name=s.rarity==='Magic'?g.regal:g.exalt,unit=price(name);if(unit==null)return;
        const families=new Set(s.mods.flatMap(r=>byId.get(r.mod)!.family));
        const pool=groupedPools[schedule[depth]].filter(e=>s.mods.filter(r=>byId.get(r.mod)!.kind===e.mod.kind).length<caps[e.mod.kind]&&!e.mod.family.some(f=>families.has(f)));
        const total=pool.reduce((n,e)=>n+e.weight,0);if(!total)return;
        spend(name,mass);
        const groups=pool.filter(e=>!e.protect||e.good);
        const accepted=groups.reduce((n,e)=>n+e.weight/total,0);
        for(const e of groups){const after:ItemState={...s,rarity:'Rare',mods:[...s.mods,e.row]};visit(after,mass*e.weight/total,depth+1,[...trace,makeStep(s,after,'Fill a fracture slot',[name],accepted,unit,'Keep useful required rolls. Protected but insufficient rolls stop this continuation. Other filler is retained only when it can be safely removed after the correct fracture.')]);}
        return;
      }
      const after:ItemState={...s,mods:s.mods.map(r=>r.mod===fractureTarget?{...r,fractured:true}:r)};
      const junk=after.mods.filter(r=>!r.fractured&&!isWanted(r));
      if(junk.some(isProtected))return;
      const kept=after.mods.filter(r=>!r.fractured&&isWanted(r));
      // Never annul a side containing an unfrozen required modifier.
      if(junk.some(r=>kept.some(k=>byId.get(k.mod)!.kind===byId.get(r.mod)!.kind)))return;
      const cleanup:PlanStep[]=[],cleanupNames:string[]=[];
      let current=after;
      for(const row of junk){const side=byId.get(row.mod)!.kind,names=kept.length?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment','Orb of Annulment']:['Orb of Annulment'];if(names.some(n=>price(n)==null))return;
        const next:ItemState={...current,mods:current.mods.filter(r=>r!==row)};
        cleanup.push(makeStep(current,next,kept.length?'Clear unwanted '+side:'Clear one unwanted modifier',names,1,names.reduce((n,c)=>n+price(c)!,0),'The fracture is immutable. Every removable modifier in this removal pool is unwanted; all required stats survive every possible removal. Shown removal order is one example.'));cleanupNames.push(...names);current=next;}
      spend('Fracturing Orb',mass);for(const n of cleanupNames)spend(n,mass/4);
      const id=current.mods.map(r=>[r.mod,r.tier,!!r.fractured].join(':')).sort().join('|'),witness=mass/4,old=edges.get(id);
      const route=[...trace,makeStep(s,after,'Fracturing Orb',['Fracturing Orb'],.25,price('Fracturing Orb')!,'Exactly four fracturable modifiers. A wrong fracture stops this attempt; do not spend cleanup currency on it.'),...cleanup];
      if(old){old.p+=witness;if(witness>old.witness){old.trace=route;old.witness=witness;}}else edges.set(id,{p:witness,state:current,trace:route,witness});
    }
    visit(state,1,0,[]);
    const names=Object.keys(quantities);if(edges.size)results.push({kind:'fracture',label:'Fracture early, then clear safe filler',names,cost:names.reduce((n,k)=>n+quantities[k]*price(k)!,0),edges:[...edges.values()],protection:1,quantities,risky:schedule.length+1});
  }
  return results;
}
