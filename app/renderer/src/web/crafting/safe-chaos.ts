import {createRollContext,type RollContext} from './roll-context';
import {affixCaps,normalMods} from './model';
import type {ItemState,PlanInput,PlanStep,RolledMod} from './model';
import {eligibleTiers} from './pool';
import {satisfies,satisfiesPreparation,preparationPresent} from './goals';

// Repair existing junk on a purchased partial, including junk sharing a side
// with required mods. Whittling uses modifier level; ties are all enumerated.
export function safeChaosActions(input:PlanInput,state:ItemState,itemLevel:number,shared?:RollContext){
  const results:{kind:PlanStep['kind'];label:string;names:string[];cost:number;edges:{p:number;state:ItemState}[];protection:number;quantities:Record<string,number>;risky:number;displayProbability:number;note:string}[]=[];
  if(state.rarity!=='Rare'||input.objective==='guaranteed')return results;
  const context=shared??createRollContext(input,itemLevel),{byId,caps}=context,protectedRow=context.protected;
  const removable=state.mods.filter(r=>!r.fractured);if(!removable.some(r=>!protectedRow(r)))return results;
  const level=(r:RolledMod)=>byId.get(r.mod)?.tiers[input.variant]?.find(t=>t.tier===r.tier)?.ilvl;
  const price=(n:string)=>{const p=input.prices[n];return p&&p.value>0&&Number.isFinite(p.value)&&Number.isFinite(p.observedAt)&&p.observedAt<=Date.now()&&Date.now()-p.observedAt<=35*60000?p.value:null;};
  const priced=(names:string[])=>names.every(n=>price(n)!=null);
  const removalOptions=[{rows:removable,names:[] as string[],label:'Chaos'},...(['prefix','suffix'] as const).map(side=>({rows:removable.filter(r=>byId.get(r.mod)!.kind===side),names:[side==='prefix'?'Omen of Sinistral Erasure':'Omen of Dextral Erasure'],label:side+' Erasure'}))];
  if(removable.every(r=>level(r)!=null)){const lowest=Math.min(...removable.map(r=>level(r)!));removalOptions.push({rows:removable.filter(r=>level(r)===lowest),names:['Omen of Whittling'],label:'Whittling'});}
  const remaining=input.targets.filter(t=>!context.present(state,t));
  const remainingMask=input.targets.reduce((mask,t,i)=>mask|(remaining.includes(t)?1<<i:0),0);
  for(const option of removalOptions){
    if(!option.rows.length||option.rows.some(protectedRow)||!priced(option.names))continue;
    for(const grade of [{name:'Chaos Orb',floor:0},{name:'Greater Chaos Orb',floor:35},{name:'Perfect Chaos Orb',floor:50}]){
      if(price(grade.name)==null)continue;
      const quantities:Record<string,number>={},edges:{p:number;state:ItemState}[]=[];let displayed=0;
      const spend=(names:string[],mass:number)=>{for(const n of names)quantities[n]=(quantities[n]??0)+mass;};
      spend([...option.names,grade.name],1);
      for(const removed of option.rows){
        const before={...state,mods:state.mods.filter(r=>r!==removed)},families=new Set(before.mods.flatMap(r=>byId.get(r.mod)!.family));
        const counts={prefix:0,suffix:0};for(const row of before.mods)counts[byId.get(row.mod)!.kind]++;
        const pool=context.rarePool?.(before,grade.floor)??context.pool(grade.floor).filter(e=>counts[e.mod.kind]<caps[e.mod.kind]&&!e.mod.family.some(f=>families.has(f)));
        if(pool.some(e=>!(e.tier.weight!>0)||e.tier.weightSource==='unknown'||!input.allowEstimates&&['estimate','community'].includes(e.tier.weightSource)))continue;
        const total=pool.reduce((n,e)=>n+e.tier.weight!,0);if(!total)continue;
        const useful=(e:typeof pool[number])=>e.targetMask!=null?!!(e.targetMask&remainingMask):remaining.some(t=>context.accepts({mod:e.mod.id,tier:e.tier.tier},t));
        const existing=before.mods.filter(r=>!r.fractured),repairNames=[...(existing.length?['Omen of Whittling']:[]),grade.name];
        const retry=priced(repairNames)?pool.filter(e=>!useful(e)&&!(e.protected??protectedRow({mod:e.mod.id,tier:e.tier.tier}))&&existing.every(k=>level(k)!=null&&e.tier.ilvl<level(k)!)).reduce((n,e)=>n+e.tier.weight!/total,0):0;
        if(retry>=1-1e-12)continue;
        const mass=1/option.rows.length;spend(repairNames,mass*retry/(1-retry));
        for(const e of pool){if(!useful(e))continue;const row={mod:e.mod.id,tier:e.tier.tier};displayed+=mass*e.tier.weight!/total;edges.push({p:mass*e.tier.weight!/total/(1-retry),state:{...before,mods:[...before.mods,row]}});}
      }
      if(!edges.length)continue;
      const names=Object.keys(quantities).filter(n=>quantities[n]>0);
      results.push({kind:'roll',label:'Replace an unwanted modifier safely',names,cost:names.reduce((n,k)=>n+quantities[k]*price(k)!,0),edges,protection:1,quantities,risky:1,displayProbability:displayed,note:'Start with '+[...option.names,grade.name].join(' + ')+'. Every possible initial removal is unwanted: '+option.rows.map(r=>byId.get(r.mod)!.lines.join(' / ')+' (modifier level '+level(r)+')').join('; ')+'. Required modifiers cannot be removed. After a miss, repeat only when the new unwanted modifier is strictly below every other unfrozen modifier level, using '+repairNamesForNote(state,option.rows,grade.name)+'. Ties involving a required modifier stop this continuation. Inspect every result. Quantities include the expected safe repairs; the displayed hit chance is per initial use.'});
    }
  }
  return results;
}
function repairNamesForNote(state:ItemState,rows:RolledMod[],currency:string){return state.mods.filter(r=>!r.fractured).length===1&&rows.length===1?currency:'Omen of Whittling + '+currency;}
