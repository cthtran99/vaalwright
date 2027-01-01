import type {ItemState,PlanInput,PlanStep,UnrankedPlan} from './model';
import {affixCaps} from './model';
import {goalPresent} from './goals';
import {optimizeSequence} from './sequence';
import {boneNames} from './methods';

// A reveal cannot be cost-ranked without its outcome distribution. Only expose
// a single conditional plan after verified, guaranteed preparation. Do not turn
// unknown reveal odds into a numeric RouteResult or a guaranteed completion.
export function planDesecration(input:PlanInput):UnrankedPlan|undefined{
  if(input.objective==='guaranteed'||input.data.class==='Jewels')return;
  const special=input.targets.filter(t=>input.data.mods.find(m=>m.id===t.mod)?.section==='desecrated');
  if(special.length!==1)return;
  const target=special[0],mod=input.data.mods.find(m=>m.id===target.mod)!,other=input.targets.filter(t=>t!==target),plans:UnrankedPlan[]=[];
  const caps=affixCaps(input.data,input.baseName),byId=new Map(input.data.mods.map(m=>[m.id,m]));
  const clone=(s:ItemState):ItemState=>structuredClone(s);
  const price=(names:string[])=>{let sum=0;for(const n of names){const p=input.prices[n];if(!p||!(p.value>0)||!Number.isFinite(p.value)||!Number.isFinite(p.observedAt)||p.observedAt>Date.now()||Date.now()-p.observedAt>35*60000)return null;sum+=p.value;}return sum;};
  for(const candidate of input.candidates){
    if(goalPresent(candidate.state,target,input.data,input.variant)||candidate.state.mods.some(r=>r.unrevealed))continue;
    const prep=optimizeSequence({...input,targets:other,objective:'safe'},candidate);
    if(!prep?.plan||prep.probability<1-1e-12||prep.plan.steps.some(s=>s.probability==null||s.probability<1-1e-12))continue;
    let state=clone(prep.plan.steps.at(-1)?.after??candidate.state);
    if(state.rarity!=='Rare')continue;
    if(!mod.tiers[input.variant]?.some(t=>t.tier<=target.tier&&t.ilvl<=candidate.itemLevel))continue;
    const steps:PlanStep[]=[...prep.plan.steps];let cost=prep.expectedCost;
    const append=(kind:PlanStep['kind'],names:string[],after:ItemState,p:number|null,label:string)=>{
      const amount=price(names);if(cost!=null)cost=amount==null?null:cost+amount;
      steps.push({kind,label,currencies:names,cost:amount,probability:p,protectionChance:1,chanceLabel:kind==='reveal'?'Desired reveal option and tier: odds unknown':kind==='desecrate'?'Desired reveal option: odds unknown':'Clear only the old desecrated modifier',before:clone(state),after:clone(after),target:kind==='reveal'?target:undefined,onMiss:'Stop and re-copy the item if the requested option is absent. A missed reveal is not a completed item.'});state=after;
    };
    const old=state.mods.filter(r=>r.desecrated||byId.get(r.mod)?.section==='desecrated');
    if(old.length>1||old.some(r=>r.fractured))continue;
    if(old.length){
      if(other.some(t=>old.some(r=>goalPresent({rarity:'Rare',mods:[r]},t,input.data,input.variant))))continue;
      append('prepare',['Omen of Light','Orb of Annulment'],{...state,mods:state.mods.filter(r=>!old.includes(r))},1,'Clear the old desecrated modifier');
    }
    // Full-side removal has additional assumptions. A preserving reveal plan
    // requires a free total slot AND a free slot on the requested affix side.
    if(state.mods.length>=caps.prefix+caps.suffix||state.mods.filter(r=>byId.get(r.mod)?.kind===mod.kind).length>=caps[mod.kind])continue;
    if(state.mods.some(r=>byId.get(r.mod)?.family.some(f=>mod.family.includes(f))))continue;
    const bone=boneNames(input.data.class,candidate.itemLevel).find(n=>n.startsWith('Preserved'));
    if(!bone)continue;
    const omen=mod.kind==='prefix'?'Omen of Sinistral Necromancy':'Omen of Dextral Necromancy';
    append('desecrate',[omen,bone],{...state,mods:[...state.mods,{...target,desecrated:true,unrevealed:true}]},null,'Activate the omen, then use the bone on the open '+mod.kind+' slot');
    append('reveal',[],{...state,mods:state.mods.map(r=>r.unrevealed?{...r,unrevealed:false}:r)},null,'Reveal at the Well of Souls; choose the target only if offered');
    plans.push({candidate,knownCost:cost,expectedCost:null,probability:null,reason:'Desecration is required for this target. The reveal distribution is not verified, so success chance, retry count and average completion cost are unknown. The quoted amount covers guaranteed preparation and the first reveal attempt only.',plan:{steps,order:[...prep.plan.order,target.mod],optimizedOrder:false,rule:'At the Well of Souls, select the required modifier at its target tier only if offered. Otherwise stop and re-copy. Light + Annulment may clear a missed reveal before another attempt; retry costs are additional.'}});
  }
  return plans.sort((a,b)=>(a.knownCost??Infinity)-(b.knownCost??Infinity))[0];
}
