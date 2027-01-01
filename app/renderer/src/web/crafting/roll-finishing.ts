import type {PlanInput,RouteResult,Target,ItemState} from './model';
import {modText} from './items';

export function rollProbability(input:Pick<PlanInput,'data'|'variant'>,target:Target){
  const tier=input.data.mods.find(m=>m.id===target.mod)?.tiers[input.variant]?.find(t=>t.tier===target.tier);
  if(!target.rollFloor||!tier||tier.values.length!==target.rollFloor.length)return null;
  let p=1;
  for(let i=0;i<tier.values.length;i++){
    const range=tier.values[i],floor=target.rollFloor[i],lo=Math.min(...range),hi=Math.max(...range);
    if(!range.length||![lo,hi,floor].every(Number.isInteger)||floor<0)return null;
    p*=Math.max(0,hi-Math.max(lo,floor)+1)/(hi-lo+1);
  }
  return p;
}
export function checkRollFloors(descriptions:string[],targets:Target[],input:Pick<PlanInput,'data'>){
  return targets.filter(t=>t.rollFloor).every(target=>{
    const mod=input.data.mods.find(m=>m.id===target.mod);
    if(!mod||mod.lines.length!==1)return false;
    const found=descriptions.filter(s=>modText(s)===modText(mod.lines[0]));
    if(found.length!==1)return false;
    const values=(found[0].match(/[-+]?\d+(?:\.\d+)?/g)??[]).map(Number);
    return values.length===target.rollFloor!.length&&values.every((v,i)=>v>=target.rollFloor![i]);
  });
}
export function numericalFinish(input:PlanInput,state:ItemState){
  const targets=input.targets.filter(t=>t.rollFloor);
  if(input.completion?.sanctify)return{p:1,quantity:0,cost:0,reason:''};
  if(!targets.length)return{p:1,quantity:0,cost:0,reason:''};
  let p=1;
  for(const t of targets){
    const actual=state.mods.find(r=>r.mod===t.mod&&r.tier<=t.tier);
    if(!actual)return{p:0,quantity:0,cost:null,reason:'A numerical target is missing.'};
    const chance=rollProbability(input,{...t,tier:actual.tier});
    if(!chance)return{p:0,quantity:0,cost:null,reason:'This tier cannot meet the numerical goal.'};
    if(chance<1&&actual.fractured)return{p:0,quantity:0,cost:null,reason:'Correction of this fractured numerical roll was not verified.'};
    p*=chance;
  }
  if(p>=1)return{p:1,quantity:0,cost:0,reason:''};
  if(!input.allowEstimates||input.objective==='guaranteed'||state.corrupted||state.mirrored||state.sanctified)return{p,quantity:0,cost:null,reason:'Numerical finishing needs estimated random rolls on a modifiable item.'};
  const quote=input.prices['Divine Orb'],unit=quote?.value;
  if(!(unit!=null&&unit>0&&Number.isFinite(unit)&&Number.isFinite(quote?.observedAt)&&quote!.observedAt<=Date.now()&&Date.now()-quote!.observedAt<=35*60000))return{p,quantity:0,cost:null,reason:'Missing or stale Divine Orb quote.'};
  return{p,quantity:1/p,cost:unit/p,reason:''};
}
export function addRollFinishing(input:PlanInput,route:RouteResult):RouteResult{
  const targets=input.targets.filter(t=>t.rollFloor);if(!targets.length||input.completion?.sanctify)return route;
  const state=structuredClone(route.plan?.steps.at(-1)?.after??route.candidate.state),finish=numericalFinish(input,state),{p,quantity,cost}=finish;
  if(!route.rollFinishingPriced){
    route.expectedCost=cost!=null&&route.expectedCost!=null?route.expectedCost+cost:null;
    if(cost!=null)route.attemptCost+=cost*route.probability;
    if(quantity)route.materials.push({name:'Divine Orb',perAttempt:quantity*route.probability,perSuccess:quantity});
    if(p<1)route.randomSteps=(route.randomSteps??0)+1;
  }
  route.successWithinBudget=null;route.p50Cost=null;route.p90Cost=null;route.estimatedWeights ||= p<1;
  route.warnings.push('Numerical finishing uses independent uniform integer rolls inside each actual tier. This is an estimate, not a measured game weight. Costs compare the supported tiers and include a full Divine reroll sequence; inspecting the initial roll can reduce spending.');
  if(finish.reason)route.warnings.push(finish.reason);
  if(p>=1)return route;
  const label='Finish numerical rolls with Divine Orbs';route.steps.push(label);
  if(route.plan)route.plan.steps.push({kind:'roll',label,currencies:['Divine Orb'],quantities:quantity?{'Divine Orb':quantity}:{},probability:p||null,chanceLabel:'Estimated chance per reroll to meet every numerical floor',cost,before:state,after:structuredClone(state),onMiss:'Reroll and inspect every required value again. Divine Orbs reroll numerical values on other unfrozen modifiers too; the selected tier minimums already cover those goals.',note:'Preserves affix identities and tiers. Inspect first; stop once '+targets.map(t=>t.rollFloor!.join(' to ')+' '+input.data.mods.find(m=>m.id===t.mod)!.lines.join(' / ')).join('; ')+' is met. Other numeric rolls can decrease within their tiers. This continuation budgets '+quantity.toFixed(2)+' Divine Orbs using a uniform-roll estimate. The total averages the finishing costs of all accepted tier outcomes.'});
  return route;
}
