import {createRollContext,type RollContext} from './roll-context';
import type {ItemState,PlanInput} from './model';
import {affixCaps,normalMods} from './model';
import {eligibleTiers} from './pool';
import {preparationPresent,satisfiesPreparation} from './goals';
export function doubleExaltations(input:PlanInput,state:ItemState,itemLevel:number,shared?:RollContext){
  if(input.data.class!=='Gloves'||state.rarity!=='Rare')return[];
  const context=shared??createRollContext(input,itemLevel),{byId,caps}=context,remaining=input.targets.filter(t=>!context.present(state,t)),counts={prefix:0,suffix:0};for(const row of state.mods)counts[byId.get(row.mod)!.kind]++;const families=new Set(state.mods.flatMap(r=>byId.get(r.mod)!.family));
  if(remaining.length<2)return[];
  const price=(n:string)=>{const q=input.prices[n];return q&&q.value>0&&q.observedAt<=Date.now()&&Date.now()-q.observedAt<=35*60000?q.value:null;};
  const actions=[];
  for(const g of [{name:'Exalted Orb',floor:0},{name:'Greater Exalted Orb',floor:35},{name:'Perfect Exalted Orb',floor:50}])for(const side of [undefined,'prefix','suffix'] as const){
    const open=(s:ItemState,k:'prefix'|'suffix')=>caps[k]-s.mods.filter(r=>byId.get(r.mod)!.kind===k).length;
    if(side?open(state,side)<2:open(state,'prefix')+open(state,'suffix')<2)continue;
    const names=['Omen of Greater Exaltation',...(side?[side==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation']:[]),g.name];if(names.some(n=>price(n)==null))continue;
    const base=context.pool(g.floor);
    if(base.some(e=>!(e.tier.weight!>0)||e.tier.weightSource==='unknown'||!input.allowEstimates&&e.tier.weightSource!=='poe2db'))continue;
    const first=base.filter(e=>(!side||e.mod.kind===side)&&counts[e.mod.kind]<caps[e.mod.kind]&&!e.mod.family.some(f=>families.has(f))),total=first.reduce((n,e)=>n+e.tier.weight!,0),edges=[];
    for(const a of first){if(!remaining.some(t=>a.targets.has(t)))continue;
      const mid=context.append?.(state,{mod:a.mod.id,tier:a.tier.tier})??{...state,mods:[...state.mods,{mod:a.mod.id,tier:a.tier.tier}]},selectedFamilies=new Set(a.mod.family);
      const second=first.filter(e=>counts[e.mod.kind]+Number(e.mod.kind===a.mod.kind)<caps[e.mod.kind]&&!e.mod.family.some(f=>selectedFamilies.has(f))),sum=second.reduce((n,e)=>n+e.tier.weight!,0);if(!sum)continue;
      for(const b of second)if(remaining.some(t=>b.targets.has(t)))edges.push({p:a.tier.weight!/total*b.tier.weight!/sum,state:context.append?.(mid,{mod:b.mod.id,tier:b.tier.tier})??{...mid,mods:[...mid.mods,{mod:b.mod.id,tier:b.tier.tier}]}});
    }
    if(edges.length)actions.push({kind:'roll' as const,label:'Add two required modifiers with Greater Exaltation',names,cost:names.reduce((n,k)=>n+price(k)!,0),edges,protection:1,risky:1,note:'Keep two legal slots open. Activate Greater Exaltation'+(side?' and the '+side+' Exaltation omen':'')+', then use '+g.name+'. Both draws use the same grade floor; the second pool accounts for the first added family and occupied slot. This continuation accepts two useful modifiers. Stop and re-copy other outcomes; required existing stats are never removed. Failed attempts and replacement items are included in the full total.'});
  }
  return actions;
}
