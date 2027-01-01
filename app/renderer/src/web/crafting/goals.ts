import type {ClassData,ItemState,Mod,PlanInput,RolledMod,Target} from './model';

const indexes=new WeakMap<ClassData,{rows:Mod[];size:number;positions:Map<string,number>}>();
function findMod(data:ClassData,id:string){
  let cached=indexes.get(data),position=cached?.positions.get(id);
  if(!cached||cached.rows!==data.mods||cached.size!==data.mods.length||position==null||data.mods[position]?.id!==id){
    const positions=new Map<string,number>();data.mods.forEach((m,i)=>{if(!positions.has(m.id))positions.set(m.id,i);});
    cached={rows:data.mods,size:data.mods.length,positions};indexes.set(data,cached);position=positions.get(id);
  }
  // Read through the array so edits to an existing modifier object/tier remain
  // visible. Pools call this millions of times during one comparison.
  return position==null?undefined:data.mods[position];
}

// Tier numbers belong to a particular source. A crafted T1 is not automatically
// better than a natural T2. Only compare known, identical positive stat lines.
function comparable(mod:Mod){
  return mod.lines.every(line=>/^\+# to (maximum Life|maximum Mana|Strength|Dexterity|Intelligence|all Attributes|Level of all .+ Skills|maximum number of Elemental Infusions)$/.test(line)||line==='#% increased Exposure Effect');
}
export function satisfies(row:RolledMod,target:Target,data:ClassData,variant:string):boolean{
  if(row.unrevealed)return false;
  if(row.mod===target.mod)return target.exactTier?row.tier===target.tier:row.tier<=target.tier;
  if(target.exactTier)return false;
  const actual=findMod(data,row.mod);if(actual?.section!=='crafted')return false;
  const wanted=findMod(data,target.mod);
  if(!wanted||wanted.section!=='normal'||actual.kind!==wanted.kind||!comparable(wanted))return false;
  if(JSON.stringify(actual.lines)!==JSON.stringify(wanted.lines)||!actual.family.some(f=>wanted.family.includes(f)))return false;
  const offered=actual.tiers[variant]?.find(t=>t.tier===row.tier),minimum=wanted.tiers[variant]?.find(t=>t.tier===target.tier);
  if(!offered||!minimum||offered.values.length!==minimum.values.length||!minimum.values.length)return false;
  return minimum.values.every((values,i)=>values.length>0&&values.every(n=>Number.isFinite(n)&&n>=0)&&offered.values[i]?.length>0&&offered.values[i].every(n=>Number.isFinite(n)&&n>=Math.min(...values)));
}
export const goalPresent=(state:ItemState,target:Target,data:ClassData,variant:string)=>state.mods.some(row=>satisfies(row,target,data,variant));

// A frozen final value does not need the higher unfrozen buffer used to survive
// Sanctification. Require actual values, or a tier whose entire range qualifies.
export function frozenFinal(row:RolledMod,target:Target,input:Pick<PlanInput,'data'|'variant'|'completion'>){
  const floor=input.completion?.sanctify?.finalFloors[target.mod];if(!row.fractured||!floor||row.unrevealed)return false;
  const actual=findMod(input.data,row.mod),wanted=findMod(input.data,target.mod);
  if(!actual||!wanted||row.mod!==target.mod&&(actual.section!=='crafted'||actual.kind!==wanted.kind||JSON.stringify(actual.lines)!==JSON.stringify(wanted.lines)||!actual.family.some(f=>wanted.family.includes(f))))return false;
  const values=row.values??actual.tiers[input.variant]?.find(t=>t.tier===row.tier)?.values.map(v=>Math.min(...v));
  return values?.length===floor.length&&floor.every((n,i)=>Number.isFinite(values[i])&&values[i]>=n);
}
export function satisfiesPreparation(row:RolledMod,target:Target,input:Pick<PlanInput,'data'|'variant'|'completion'>){
  if(satisfies(row,target,input.data,input.variant))return true;
  const spec=input.completion?.sanctify;
  if(!spec||row.unrevealed||row.fractured||row.mod!==target.mod)return false;
  const tier=findMod(input.data,row.mod)?.tiers[input.variant]?.find(t=>t.tier===row.tier),floor=spec.finalFloors[target.mod];
  if(!tier||!floor||tier.values.length!==floor.length)return false;
  // Preparation is allowed to be weaker than the final stat. A preview must
  // pass every original final floor; ordinary resets may not cross an achieved
  // final requirement. Tier labels alone are not the user's final stat goal.
  const reachable=floor.every((n,i)=>Math.round(Math.max(...tier.values[i])*1.22)>=n);
  const always=floor.every((n,i)=>Math.min(...tier.values[i])>=n),never=floor.some((n,i)=>Math.max(...tier.values[i])<n);
  return reachable&&(always||never);
}
export const preparationPresent=(state:ItemState,target:Target,input:Pick<PlanInput,'data'|'variant'|'completion'>)=>state.mods.some(r=>r.fractured&&input.completion?.sanctify?frozenFinal(r,target,input):satisfiesPreparation(r,target,input));
