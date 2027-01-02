import {it,expect} from 'vitest';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {optimizeSequence as exhaustive} from './reference/sequence-before-compaction';
import type {Mod,PlanInput} from '../../src/web/crafting/model';
import {preparationPresent} from '../../src/web/crafting/goals';
import {safeChaosActions} from '../../src/web/crafting/safe-chaos';
import {safeChaosActions as oldChaos} from './reference/safe-chaos-before-pools';
import {createRollContext} from '../../src/web/crafting/roll-context';

function fixture(seed:number):PlanInput{
 const mods:Mod[]=Array.from({length:8},(_,i)=>({id:'m'+i,kind:i<4?'prefix':'suffix',section:'normal',family:['f'+i],lines:['+# modifier '+i],tiers:{all:[{tier:1,name:'high',ilvl:50,weight:100+(i*31+seed*17)%200,weightSource:'poe2db',values:[[10,20]]},{tier:2,name:'low',ilvl:1,weight:300,weightSource:'poe2db',values:[[1,5]]}]}}));
 const names=['Orb of Transmutation','Orb of Augmentation','Regal Orb','Exalted Orb','Fracturing Orb','Orb of Annulment','Chaos Orb','Omen of Whittling','Omen of Sinistral Annulment','Omen of Dextral Annulment','Omen of Sinistral Exaltation','Omen of Dextral Exaltation','Swap'];
 const values=[.01,.01,.02,.03,.1+seed*.3,.03,.02,.02,.01,.02,.03,.03,.04];
 return{data:{class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],mods,essences:[{name:'Swap',kind:'prefix',removes:true,alloy:false,perfect:true,variants:['all'],values:[[10,20]],matches:{all:{mod:'m2',tier:1}}}]},variant:'all',baseName:'Test Ring',itemLevel:60,objective:'safe',targets:[0,1,2,4,5,6].map(i=>({mod:'m'+i,tier:1})),candidates:[{id:'test',label:'Test Ring',kind:'scratch',price:.01,itemLevel:60,state:{rarity:'Magic',mods:[{mod:'m0',tier:1}]}}],prices:Object.fromEntries(names.map((n,i)=>[n,{value:values[i],observedAt:Date.now(),source:'Synthetic regression quote'}])),allowEstimates:true,trials:100,budget:1,seed};
}

for(const seed of [1,3,11])it('matches full unmerged filler enumeration at price setup '+seed,()=>{
 const input=fixture(seed),original=structuredClone(input.candidates),before=exhaustive(input,input.candidates[0]),after=optimizeSequence(input,input.candidates[0]);
 expect(input.candidates).toEqual(original);expect(after).not.toBeNull();expect(before).not.toBeNull();
 expect(after!.expectedCost).toBeCloseTo(before!.expectedCost!,10);expect(after!.probability).toBeCloseTo(before!.probability,12);expect(after!.attemptCost).toBeCloseTo(before!.attemptCost!,10);
 const ledger=(r:NonNullable<typeof after>)=>Object.fromEntries(r.materials.map(m=>[m.name,m.perSuccess!]));
 const a=ledger(after!),b=ledger(before!);expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());for(const name of Object.keys(a))expect(a[name]).toBeCloseTo(b[name],9);
 for(const step of after!.plan!.steps){expect(step.protectionChance).toBe(1);for(const target of input.targets)if(preparationPresent(step.before,target,input))expect(preparationPresent(step.after,target,input)).toBe(true);}
},60000);

it('reconsiders generic fracture preparation when it beats the legal incumbent',()=>{
 const input=fixture(1);input.data.mods.find(m=>m.id==='m2')!.tiers.all[0].weight=.001;input.prices['Fracturing Orb']!.value=.0001;
 const before=exhaustive(input,input.candidates[0]),after=optimizeSequence(input,input.candidates[0]),incumbent=optimizeSequence(input,input.candidates[0],true);
 expect(before).not.toBeNull();expect(after).not.toBeNull();expect(after!.expectedCost).toBeCloseTo(before!.expectedCost!,8);expect(after!.probability).toBeCloseTo(before!.probability,12);
 expect(after!.plan!.steps.some(s=>s.kind==='fracture')).toBe(true);expect(after!.expectedCost!).toBeLessThan(incumbent!.expectedCost!);
},60000);

it('keeps exact costs across distinct filler levels above and below protected levels',()=>{
 const input=fixture(2);
 for(const m of input.data.mods){if(['m3','m7'].includes(m.id)){m.tiers.all=[60,40,1].map((ilvl,i)=>({tier:i+1,ilvl,name:'filler '+i,weight:100+i*70,weightSource:'poe2db',values:[[1,5]]}));}else m.tiers.all[0].ilvl=30;}
 input.data.mods.find(m=>m.id==='m2')!.tiers.all[0].weight=.001;input.prices['Fracturing Orb']!.value=.0001;
 const before=exhaustive(input,input.candidates[0])!,after=optimizeSequence(input,input.candidates[0])!;
 expect(after.expectedCost).toBeCloseTo(before.expectedCost!,8);expect(after.probability).toBeCloseTo(before.probability,12);
 const ledger=(r:typeof after)=>Object.fromEntries(r.materials.map(m=>[m.name,m.perSuccess!]));const a=ledger(after),b=ledger(before);expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());for(const n of Object.keys(a))expect(a[n]).toBeCloseTo(b[n],8);
 for(const step of after.plan!.steps){
   for(const target of input.targets)if(preparationPresent(step.before,target,input))expect(preparationPresent(step.after,target,input)).toBe(true);
   if(step.kind==='roll'&&!step.currencies.some(n=>n.includes('Chaos Orb')))for(const held of step.before.mods)expect(step.after.mods.find(r=>r.mod===held.mod)).toEqual(held);
 }
},60000);

it('reuses only identical legal Chaos pools and retains every old action and material quantity',()=>{
 const input=fixture(2);input.data.mods[0].family.push('shared');input.data.mods[3].family.push('shared');
 for(const n of ['Omen of Sinistral Erasure','Omen of Dextral Erasure','Greater Chaos Orb','Perfect Chaos Orb'])input.prices[n]={value:.1,observedAt:Date.now(),source:'Synthetic quote'};
 const context=createRollContext(input,60);
 for(const extras of [[],[{mod:'m3',tier:1}],[{mod:'m3',tier:2}],[{mod:'m7',tier:1}],[{mod:'m7',tier:2}],[{mod:'m1',tier:1},{mod:'m7',tier:2}]]){
   const state={rarity:'Rare' as const,mods:[{mod:'m0',tier:1,fractured:true},{mod:'m4',tier:1},...extras]};
   expect(safeChaosActions(input,state,60,context)).toEqual(oldChaos(input,state,60));
 }
});
