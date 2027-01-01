import {affixCaps,normalMods} from './model';
import type {ItemState,PlanInput,PlanStep,RolledMod} from './model';
import {eligibleTiers} from './pool';
import {satisfies,satisfiesPreparation,frozenFinal,preparationPresent} from './goals';

export interface FractureEdge {p:number;state:ItemState;trace:PlanStep[]}
export interface FractureAction {kind:'fracture';label:string;names:string[];cost:number;edges:FractureEdge[];protection:number;quantities:Record<string,number>;risky:number}
// Local, finite fill/fracture/cleanup kernels. Irrelevant filler families never
// enter the global acquisition graph. Every draw still uses its actual legal
// family pool; all miss costs and the 1-in-4 fracture are retained.
export function earlyFractures(input:PlanInput,state:ItemState,itemLevel:number,cache?:Map<string,FractureAction[]>):FractureAction[]{
  if(!input.completion?.sanctify||state.rarity==='Normal'||state.mods.length>=4||state.mods.some(r=>r.fractured||r.desecrated||r.unrevealed))return[];
  if(!cache)return buildEarlyFractures(input,state,itemLevel);
  // Affix weights, eligibility, safe cleanup and the fracture draw depend on
  // families/tiers/flags, not existing numeric rolls. Retain those rolls in the
  // caller's frame and attach them to every unchanged seed row below.
  const frame:ItemState={rarity:state.rarity,mods:[...state.mods].sort((a,b)=>a.mod.localeCompare(b.mod)||a.tier-b.tier).map(({values,...row})=>row)};
  const key=JSON.stringify([itemLevel,frame]);let result=cache.get(key);
  if(!result){result=buildEarlyFractures(input,frame,itemLevel);cache.set(key,result);if(cache.size>128)cache.delete(cache.keys().next().value!);}else{cache.delete(key);cache.set(key,result);}
  // The caller owns this cache for one immutable price/input snapshot. Reuse
  // only affix mathematics; each candidate keeps its own quality/socket/rune
  // metadata and every trace receives that candidate's frame.
  const held=new Map(state.mods.map(row=>[row.mod+':'+row.tier,row]));
  const attach=(s:ItemState)=>({...state,...s,mods:s.mods.map(row=>{const seed=held.get(row.mod+':'+row.tier);return seed?{...row,...(seed.values?{values:seed.values}:{})}:row;})});
  return result.filter(a=>a.names.every(n=>{const p=input.prices[n];return p&&p.value>0&&Number.isFinite(p.observedAt)&&p.observedAt<=Date.now()&&Date.now()-p.observedAt<=35*60000;})).map(a=>({...a,edges:a.edges.map(e=>{let bound:PlanStep[]|undefined;return{...e,state:attach(e.state),get trace(){return bound??=e.trace.map(t=>({...t,before:attach(t.before),after:attach(t.after)}));}};})}));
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
  // Only families and side occupancy determine a filler draw's denominator.
  // Reuse that exact pool across grade schedules and tier permutations. Keep
  // every ordered branch and its mass; allocate item frames only for witnesses.
  const legal=new Map<string,{pool:typeof groupedPools[number];total:number;accepted:number}>();
  const side=(r:RolledMod)=>byId.get(r.mod)!.kind==='prefix'?1:2;
  const seedRows=[...state.mods],familySet=new Set(seedRows.flatMap(r=>byId.get(r.mod)!.family));
  const seedKept=seedRows.filter(r=>r.mod!==fractureTarget&&isWanted(r)).reduce((n,r)=>n|side(r),0);
  const seedJunk=seedRows.filter(r=>r.mod!==fractureTarget&&!isWanted(r));
  const seedJunkMask=seedJunk.reduce((n,r)=>n|side(r),0);
  if(seedJunk.some(isProtected)||(seedKept&seedJunkMask))return[];
  const seedPrefix=seedRows.filter(r=>side(r)===1).length;
  // At the terminal draw, filler identity no longer changes a denominator:
  // only its side, safe cleanup and the retained useful rows matter. Cache
  // that bookkeeping, while still visiting and summing EVERY ordered branch
  // in its original order (including exact floating-point accumulation).
  const codes=new WeakMap<RolledMod,number>(),usefulCodes=new Map<string,number>();let codeCount=3;
  for(const row of [...seedRows,...groupedPools.flatMap(p=>p.map(e=>e.row))]){
    let code=row.mod===fractureTarget?0:isWanted(row)?undefined:side(row);
    if(code==null){const key=row.mod+':'+row.tier;code=usefulCodes.get(key);if(code==null){code=codeCount++;usefulCodes.set(key,code);}}
    codes.set(row,code);
  }
  const radix=codeCount;
  const seedShape=seedRows.reduce((shape,row)=>shape*radix+codes.get(row)!,0);
  interface Terminal {id:string;keep:number[];cleanup:{index:number;side:'prefix'|'suffix';names:string[]}[];valid:boolean}
  const terminals=new Map<number,Terminal>();
  const results:FractureAction[]=[];
  const makeStep=(before:ItemState,after:ItemState,label:string,names:string[],p:number,cost:number,note:string):PlanStep=>({kind:label==='Fracturing Orb'?'fracture':'prepare',label,currencies:names,probability:p,protectionChance:1,cost,before,after,chanceLabel:label==='Fracturing Orb'?'Lock '+byId.get(fractureTarget)!.lines.join(' / ')+'; wrong fracture requires a replacement':label==='Fill a fracture slot'?'Random filler; inspect the result before continuing':'Only unwanted modifiers can be removed',onMiss:'Stop and re-copy. Never remove or reroll a required modifier. A wrong fracture requires a new seed; its full cost is included.',note});
  for(const schedule of sequences){
    const quantities:Record<string,number>={},edges=new Map<string,FractureEdge&{witness:number}>();
    const spend=(name:string,n:number)=>{quantities[name]=(quantities[name]??0)+n;};
    const rows=[...seedRows],trace:{row:RolledMod;name:string;p:number;cost:number}[]=[];
    function visit(mass:number,depth:number,prefix:number,keptMask:number,junkMask:number,shape:number){
      if(depth<schedule.length){
        const grade=schedule[depth],g=grades[grade],name=depth===0&&state.rarity==='Magic'?g.regal:g.exalt,unit=price(name);if(unit==null)return;
        const key=grade+':'+rows.map(r=>r.mod).sort().join('|');let available=legal.get(key);
        if(!available){const pool=groupedPools[grade].filter(e=>(e.mod.kind==='prefix'?prefix:rows.length-prefix)<caps[e.mod.kind]&&!e.mod.family.some(f=>familySet.has(f))),total=pool.reduce((n,e)=>n+e.weight,0),accepted=pool.filter(e=>!e.protect||e.good).reduce((n,e)=>n+e.weight/total,0);available={pool,total,accepted};legal.set(key,available);}
        const {pool,total,accepted}=available;if(!total)return;
        spend(name,mass);
        // One witness slot per draw depth. Terminal outcomes never need a new
        // family pool, so do not update that set on the final draw. Every
        // ordered branch and every probability/material addition still runs.
        const slot={row:pool[0].row,name,p:accepted,cost:unit},last=depth+1===schedule.length;trace.push(slot);
        for(const e of pool){
          if(e.protect&&!e.good)continue;
          const bit=e.mod.kind==='prefix'?1:2,nextKept=keptMask|(e.good?bit:0),nextJunk=junkMask|(e.good?0:bit);
          if(nextKept&nextJunk)continue;
          rows.push(e.row);slot.row=e.row;if(!last)for(const f of e.mod.family)familySet.add(f);
          visit(mass*e.weight/total,depth+1,prefix+(bit===1?1:0),nextKept,nextJunk,shape*radix+codes.get(e.row)!);
          if(!last)for(const f of e.mod.family)familySet.delete(f);rows.pop();
        }
        trace.pop();
        return;
      }
      let terminal=terminals.get(shape);
      if(!terminal){const kept=rows.filter(r=>r.mod!==fractureTarget&&isWanted(r)),keep=rows.flatMap((r,index)=>r.mod===fractureTarget||isWanted(r)?[index]:[]),cleanup=rows.flatMap((r,index)=>keep.includes(index)?[]:[{index,side:byId.get(r.mod)!.kind,names:kept.length?[byId.get(r.mod)!.kind==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment','Orb of Annulment']:['Orb of Annulment']}]);terminal={id:keep.map(i=>[rows[i].mod,rows[i].tier,rows[i].mod===fractureTarget].join(':')).sort().join('|'),keep,cleanup,valid:cleanup.every(r=>r.names.every(n=>price(n)!=null))};terminals.set(shape,terminal);}
      if(!terminal.valid)return;
      spend('Fracturing Orb',mass);for(const row of terminal.cleanup)for(const n of row.names)spend(n,mass/4);
      const {id}=terminal,witness=mass/4,old=edges.get(id);
      // Only the representative successful branch needs human-readable steps.
      // All branch probabilities and currency spends above are still counted.
      const makeTrace=()=>{
        const cleanupRows=terminal!.cleanup.map(r=>({...r,row:rows[r.index]})),kept=terminal!.keep.filter(i=>rows[i].mod!==fractureTarget);
        let s=state;const route=trace.map(t=>{const after:ItemState={...s,rarity:'Rare',mods:[...s.mods,t.row]},step=makeStep(s,after,'Fill a fracture slot',[t.name],t.p,t.cost,'Keep useful required rolls. Protected but insufficient rolls stop this continuation. Other filler is retained only when it can be safely removed after the correct fracture.');s=after;return step;});
        const after:ItemState={...s,mods:s.mods.map(r=>r.mod===fractureTarget?{...r,fractured:true}:r)};
        route.push(makeStep(s,after,'Fracturing Orb',['Fracturing Orb'],.25,price('Fracturing Orb')!,'Exactly four fracturable modifiers. A wrong fracture stops this attempt; do not spend cleanup currency on it.'));
        let frame=after;
        for(const {row,side,names}of cleanupRows){const next:ItemState={...frame,mods:frame.mods.filter(r=>r!==row)};route.push(makeStep(frame,next,kept.length?'Clear unwanted '+side:'Clear one unwanted modifier',names,1,names.reduce((n,c)=>n+price(c)!,0),'The fracture is immutable. Every removable modifier in this removal pool is unwanted; all required stats survive every possible removal. Shown removal order is one example.'));frame=next;}
        return route;
      };
      if(old){old.p+=witness;if(witness>old.witness){old.trace=makeTrace();old.witness=witness;}}else{const current:ItemState={...state,rarity:'Rare',mods:terminal.keep.map(i=>rows[i]).map(r=>r.mod===fractureTarget?{...r,fractured:true}:r)};edges.set(id,{p:witness,state:current,trace:makeTrace(),witness});}
    }
    visit(1,0,seedPrefix,seedKept,seedJunkMask,seedShape);
    const names=Object.keys(quantities);if(edges.size)results.push({kind:'fracture',label:'Fracture early, then clear safe filler',names,cost:names.reduce((n,k)=>n+quantities[k]*price(k)!,0),edges:[...edges.values()],protection:1,quantities,risky:schedule.length+1});
  }
  return results;
}
