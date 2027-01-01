import type { Candidate, ItemState, Mod, PlanInput, PlanStep, Recipe, Tier } from './model';

interface Outcome { probability:number; cost:number; minCost:number; maxCost:number; materials:Record<string,number>; trace?:PlanStep[] }
export interface EnumerationContext {
  byId:Map<string,Mod>; pools:Map<number,{mod:Mod;tier:Tier}[]>;
  caps:{prefix:number;suffix:number}; magicCaps:{prefix:number;suffix:number};
  possible:(state:ItemState)=>boolean; success:(state:ItemState)=>boolean;
  price:(name:string)=>number;
  explain?:boolean;
}
export class EnumerationLimit extends Error {}
export function canEnumerate(recipe:Recipe) {
  return recipe.start==='magic'&&recipe.rescue==='none'&&!recipe.swap&&!recipe.forge&&!recipe.fracture&&!recipe.flux&&!recipe.greaterExalt;
}

// Enumerate the same keep/abandon policy used by the simulator. This is exact
// relative to its supplied modifier weights, not a claim that community weights
// are known game probabilities. Tier outcomes with identical future behavior
// are combined; removals and other history-dependent operations are excluded.
export function enumerateRecipe(input:PlanInput,candidate:Candidate,recipe:Recipe,ctx:EnumerationContext,maxStates=60000) {
  if(!canEnumerate(recipe))return null;
  const memo=new Map<string,Outcome>();let states=0,edges=0;
  const terminal=(hit:boolean):Outcome=>({probability:hit?1:0,cost:0,minCost:0,maxCost:0,materials:{}});
  const charge=(out:Outcome,names:string[]):Outcome=>{
    const extra=names.reduce((sum,name)=>sum+ctx.price(name),0),materials={...out.materials};
    for(const name of names)materials[name]=(materials[name]??0)+1;
    const trace=out.trace?.length?[{...out.trace[0],currencies:names,label:names[names.length-1],cost:extra},...out.trace.slice(1)]:out.trace;
    return{...out,cost:out.cost+extra,minCost:out.minCost+extra,maxCost:out.maxCost+extra,materials,trace};
  };
  type Phase='start'|'magic'|'regal'|'fill';
  const key=(state:ItemState,phase:Phase)=>phase+':'+state.mods.map(r=>r.mod+':'+(input.targets.some(t=>t.mod===r.mod&&r.tier<=t.tier)?'hit':'other')).sort().join('|');
  function draw(state:ItemState,rarity:ItemState['rarity'],floor:number,phase:Phase,side?:'prefix'|'suffix'):Outcome {
    const families=new Set(state.mods.flatMap(r=>ctx.byId.get(r.mod)!.family));
    const counts={prefix:0,suffix:0};for(const r of state.mods)counts[ctx.byId.get(r.mod)!.kind]++;
    const caps=rarity==='Magic'?ctx.magicCaps:ctx.caps;
    const available=(ctx.pools.get(floor)??[]).filter(({mod})=>(!side||mod.kind===side)&&counts[mod.kind]<caps[mod.kind]&&!mod.family.some(f=>families.has(f)));
    if(available.some(e=>e.tier.weightSource==='unknown'||!(e.tier.weight!>0)))throw new Error('This modifier pool has unknown weights; numeric odds are unavailable.');
    const total=available.reduce((sum,e)=>sum+e.tier.weight!,0);
    if(!total)return terminal(false);
    const combined=new Map<string,{mod:string;tier:number;weight:number}>();
    for(const {mod,tier} of available){
      const hit=input.targets.some(t=>t.mod===mod.id&&tier.tier<=t.tier),id=mod.id+':'+hit;
      const row=combined.get(id);if(row)row.weight+=tier.weight!;else combined.set(id,{mod:mod.id,tier:tier.tier,weight:tier.weight!});
    }
    const out:Outcome={probability:0,cost:0,minCost:Infinity,maxCost:0,materials:{}};
    let bestMass=0;
    for(const row of combined.values()){
      if(++edges>2000000)throw new EnumerationLimit('Weighted calculation exceeded its state budget.');
      const next=solve({rarity,mods:[...state.mods,{mod:row.mod,tier:row.tier}]},phase),p=row.weight/total;
      out.probability+=p*next.probability;out.cost+=p*next.cost;
      out.minCost=Math.min(out.minCost,next.minCost);out.maxCost=Math.max(out.maxCost,next.maxCost);
      for(const [name,n]of Object.entries(next.materials))out.materials[name]=(out.materials[name]??0)+p*n;
      if(ctx.explain&&p*next.probability>bestMass){
        bestMass=p*next.probability;const target=input.targets.find(t=>t.mod===row.mod&&row.tier<=t.tier);
        out.trace=[{kind:target?'roll':'prepare',target,label:'',currencies:[],probability:p,chanceLabel:target?'Obtain this modifier on the shown item':'Obtain the shown supporting modifier',cost:0,before:structuredClone(state),after:{rarity,mods:[...state.mods,{mod:row.mod,tier:row.tier}]},onMiss:'Follow this policy’s keep/restart rule. Re-copy a different useful roll to update.'},...(next.trace??[])];
      }
    }
    return out;
  }
  function solve(state:ItemState,phase:Phase):Outcome {
    if(ctx.success(state))return terminal(true);
    if(!ctx.possible(state))return terminal(false);
    const id=key(state,phase),cached=memo.get(id);if(cached)return cached;
    if(++states>maxStates)throw new EnumerationLimit('Weighted calculation exceeded its state budget.');
    let out:Outcome;
    if(phase==='start'&&state.rarity==='Normal')out=charge(draw(state,'Magic',recipe.transmuteFloor,'magic'),[recipe.transmute]);
    else if((phase==='start'||phase==='magic')&&state.rarity==='Magic'&&state.mods.length<2)out=charge(draw(state,'Magic',recipe.transmuteFloor,'regal'),[recipe.augment]);
    else if(state.rarity==='Magic'){
      if(recipe.essence){
        const guaranteed=recipe.essence.matches[input.variant]!,mod=ctx.byId.get(guaranteed.mod)!;
        if(state.mods.some(r=>ctx.byId.get(r.mod)!.family.some(f=>mod.family.includes(f)))||state.mods.filter(r=>ctx.byId.get(r.mod)!.kind===mod.kind).length>=ctx.caps[mod.kind])out=terminal(false);
        else {
          const after:ItemState={rarity:'Rare',mods:[...state.mods,{...guaranteed}]},future=solve(after,'fill');
          out=charge({...future,trace:ctx.explain?[{kind:'essence',target:input.targets.find(t=>t.mod===guaranteed.mod),label:'',currencies:[],probability:1,chanceLabel:'Guaranteed modifier',cost:0,before:structuredClone(state),after,onMiss:'Check the remaining targets before continuing.'},...(future.trace??[])]:undefined},[recipe.essence.name]);
        }
      }else out=charge(draw(state,'Rare',recipe.regalFloor,'fill'),[recipe.regal]);
    }else if(state.rarity==='Rare'&&state.mods.length<ctx.caps.prefix+ctx.caps.suffix){
      const missing=input.targets.find(t=>!state.mods.some(r=>r.mod===t.mod&&r.tier<=t.tier))!;
      const side=recipe.steering?ctx.byId.get(missing.mod)!.kind:undefined;
      out=charge(draw(state,'Rare',recipe.exaltFloor,'fill',side),[...(side?[side==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation']:[]),recipe.exalt]);
    }else out=terminal(false);
    memo.set(id,out);return out;
  }
  const out=solve(candidate.state,'start');
  return{...out,cost:out.cost+candidate.price,minCost:out.minCost+candidate.price,maxCost:out.maxCost+candidate.price,states};
}
