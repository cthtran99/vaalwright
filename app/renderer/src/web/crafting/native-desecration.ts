import {affixCaps,normalMods} from './model';
import type {ItemState,PlanInput,Target,Tier} from './model';
import {eligibleTiers} from './pool';
import {preparationPresent,satisfiesPreparation} from './goals';
// CoE's ordinary pool selects up to three distinct modifier groups, weighting
// their eligible tiers normally. This model is NOT a measured reveal rate.
export function revealFamilyChance(weights:number[],target:number,picks=3){
  const total=weights.reduce((a,b)=>a+b,0);if(!total||!(weights[target]>0))return 0;
  const count=Math.min(picks,weights.length);let hit=0;
  function visit(used:number[],mass:number,left:number){const remaining=total-used.reduce((n,i)=>n+weights[i],0);if(!left||!remaining)return;hit+=mass*weights[target]/remaining;if(left>1)for(let i=0;i<weights.length;i++)if(i!==target&&!used.includes(i))visit([...used,i],mass*weights[i]/remaining,left-1);}
  visit([],1,count);return Math.min(1,hit);
}
export function nativePrefixDesecrations(input:PlanInput,state:ItemState,itemLevel:number){
  if(!input.completion?.sanctify||input.data.class!=='Gloves'||!input.allowEstimates||input.objective==='guaranteed'||state.rarity!=='Rare'||state.mods.some(r=>r.desecrated||r.unrevealed))return[];
  const byId=new Map(input.data.mods.map(m=>[m.id,m])),caps=affixCaps(input.data,input.baseName),counts={prefix:0,suffix:0};for(const r of state.mods)counts[byId.get(r.mod)!.kind]++;
  if(counts.prefix>=caps.prefix)return[];
  const missing=input.targets.filter(t=>byId.get(t.mod)?.kind==='prefix'&&!preparationPresent(state,t,input));if(missing.length!==1)return[];
  const target=missing[0],families=new Set(state.mods.flatMap(r=>byId.get(r.mod)!.family));
  // Gloves have no exclusive desecrated prefixes. Do not apply this normal-only
  // model to suffixes or other classes with an unmeasured special-pool mixture.
  if(input.data.mods.some(m=>m.section==='desecrated'&&m.kind==='prefix'&&m.tiers[input.variant]?.length))return[];
  const price=(name:string)=>{const q=input.prices[name];return q&&q.value>0&&Number.isFinite(q.value)&&q.observedAt<=Date.now()&&Date.now()-q.observedAt<=35*60000?q.value:null;};
  const actions=[];
  for(const bone of [{name:'Preserved Rib',floor:0},{name:'Ancient Rib',floor:40}]){
    const pool=normalMods(input.data,input.variant).filter(m=>m.kind==='prefix'&&!m.family.some(f=>families.has(f))).map(mod=>({mod,tiers:eligibleTiers(mod,input.variant,itemLevel,bone.floor)})).filter(g=>g.tiers.length);
    if(pool.some(g=>g.tiers.some(t=>!(t.weight!>0)||t.weightSource==='unknown')))continue;
    const group=pool.findIndex(g=>g.mod.id===target.mod);if(group<0)continue;
    const good=pool[group].tiers.filter(t=>satisfiesPreparation({mod:target.mod,tier:t.tier},target,input));if(!good.length)continue;
    const weights=pool.map(g=>g.tiers.reduce((n,t)=>n+t.weight!,0)),goodWeight=good.reduce((n,t)=>n+t.weight!,0),p=revealFamilyChance(weights,group)*goodWeight/weights[group];if(!p)continue;
    for(const echoes of [false,true]){
      const q=echoes?1-(1-p)**2:p;
      const quantities:Record<string,number>={[bone.name]:1/q,...(counts.suffix<caps.suffix?{'Omen of Sinistral Necromancy':1/q}:{}),...(echoes?{'Omen of Abyssal Echoes':1/q}:{}),...(q<1-1e-12?{'Omen of Light':(1-q)/q,'Orb of Annulment':(1-q)/q}:{})};
      const names=Object.keys(quantities);if(names.some(n=>price(n)==null))continue;
      actions.push({kind:'desecrate' as const,label:'Desecrate the final prefix with safe Light retries',target,names,quantities,cost:names.reduce((n,k)=>n+quantities[k]*price(k)!,0),edges:good.map(t=>({p:t.weight!/goodWeight,state:{...state,mods:[...state.mods,{mod:target.mod,tier:t.tier,desecrated:true}]}})),protection:1,risky:1,displayProbability:q,chanceLabel:'Estimated CoE-model reveal chance; actual reveal weights unknown',onMiss:'Choose an unwanted option, then use Omen of Light + Annulment to remove ONLY the missed desecrated modifier. Never clear an accepted required stat.',note:'Keep one prefix slot open. '+(counts.suffix<caps.suffix?'Activate Sinistral Necromancy before the bone. ':'Suffixes are full, so no side omen is needed. ')+'Use '+bone.name+', then reveal three distinct modifier-group options at the Well of Souls. '+(echoes?'Activate Echoes before revealing; reroll the board once only when the target is absent. ':'')+'Choose '+byId.get(target.mod)!.lines.join(' / ')+' at an accepted preparation tier. On a miss all other required prefix families are already blocked, so an unwanted option can be selected and safely cleared with Light. Never desecrate a full side or erase an accepted target. Quantities include every failed board, bone, Echoes use and cleanup. Probabilities use the explicit CoE ordinary-weight model; real reveal weights are unmeasured.'});
    }
  }
  return actions;
}
