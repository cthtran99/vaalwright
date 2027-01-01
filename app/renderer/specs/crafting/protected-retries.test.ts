import {describe,it,expect} from 'vitest';
import {earlyFractures} from '../../src/web/crafting/fracture-setup';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import type {Mod,PlanInput} from '../../src/web/crafting/model';
const mod=(id:string,kind:'prefix'|'suffix',weight:number,ilvl=1):Mod=>({id,kind,section:'normal',family:[id],lines:[id],tiers:{all:[{tier:1,name:id,ilvl,weight,weightSource:'poe2db',values:[[2,2]]}]}});
const quote=(value:number)=>({value,source:'Synthetic analytical test',observedAt:Date.now()});
function fixture():PlanInput{return{data:{class:'Gloves',code:'Gloves',bases:[{name:'Test',variant:'all'}],pages:[],essences:[],mods:[mod('held','suffix',1),mod('wanted','prefix',1),mod('junk','prefix',9)]},variant:'all',baseName:'Test',itemLevel:100,targets:[{mod:'held',tier:1},{mod:'wanted',tier:1}],candidates:[{id:'test',label:'Test',baseName:'Test',kind:'partial',price:100,itemLevel:100,state:{rarity:'Rare',mods:[{mod:'held',tier:1,fractured:true}]}}],prices:{'Exalted Orb':quote(1),'Orb of Annulment':quote(2)},objective:'safe',allowEstimates:true,budget:1,trials:1,seed:1};}
describe('protected renewal and finite fracture kernels',()=>{
 it('prices a geometric safe-annul loop without charging another seed for every miss',()=>{
  const input=fixture(),route=optimizeSequence(input,input.candidates[0])!;
  expect(route.expectedCost).toBeCloseTo(100+10+9*2);expect(route.probability).toBeCloseTo(1);
  expect(route.materials.find(m=>m.name==='Exalted Orb')!.perSuccess).toBeCloseTo(10);
  expect(route.materials.find(m=>m.name==='Orb of Annulment')!.perSuccess).toBeCloseTo(9);
  expect(route.plan!.steps[0].probability).toBeCloseTo(.1);expect(route.plan!.steps[0].note).toContain('expected safe retries');expect(route.randomSteps).toBe(1);
  input.objective='guaranteed';expect(optimizeSequence(input,input.candidates[0])).toBeNull();
 });
 it('never uses plain annul when an existing unfrozen required modifier can be removed',()=>{
  const input=fixture();input.candidates[0].state.mods[0].fractured=false;
  const route=optimizeSequence(input,input.candidates[0])!;expect(route.expectedCost).toBeCloseTo(101/.1);expect(route.materials.some(m=>m.name==='Orb of Annulment')).toBe(false);
 });
 it('repairs a Regal miss with Exalts after cleanup, without illegally repeating the Regal',()=>{
  const input=fixture();input.candidates[0].state.rarity='Magic';input.prices['Regal Orb']=quote(.5);
  const route=optimizeSequence(input,input.candidates[0])!;expect(route.expectedCost).toBeCloseTo(127.5);expect(route.probability).toBeCloseTo(1);
  expect(route.materials.find(m=>m.name==='Regal Orb')!.perSuccess).toBeCloseTo(1);expect(route.materials.find(m=>m.name==='Exalted Orb')!.perSuccess).toBeCloseTo(9);expect(route.materials.find(m=>m.name==='Orb of Annulment')!.perSuccess).toBeCloseTo(9);expect(route.plan!.steps[0].after.rarity).toBe('Rare');expect(route.plan!.steps[0].note).toContain('not the upgrade currency');
 });
 it('uses Whittling only for a strictly lower-level unwanted roll; ties stop',()=>{
  const input=fixture();input.candidates[0].state.mods[0].fractured=false;input.data.mods[0].tiers.all[0].ilvl=80;input.data.mods[1].tiers.all[0].ilvl=90;input.data.mods[2].tiers.all[0].ilvl=10;
  delete input.prices['Orb of Annulment'];input.prices['Chaos Orb']=quote(1);input.prices['Omen of Whittling']=quote(2);
  const route=optimizeSequence(input,input.candidates[0])!;expect(route.expectedCost).toBeCloseTo(100+1+9*3);expect(route.probability).toBeCloseTo(1);expect(route.plan!.steps[0].note).toContain('strictly lower');
  input.data.mods[2].tiers.all[0].ilvl=80;const tied=optimizeSequence(input,input.candidates[0])!;expect(tied.materials.some(m=>m.name==='Omen of Whittling')).toBe(false);expect(tied.expectedCost).toBeCloseTo(101/.1);
 });
 it('repairs existing junk on a bought partial even when required mods share its full side',()=>{
  const input=fixture();input.data.mods.push(mod('p1','prefix',1,70),mod('p2','prefix',1,60));input.data.mods[0].tiers.all[0].ilvl=80;input.data.mods[1].tiers.all[0].ilvl=90;input.data.mods[2].tiers.all[0].ilvl=10;
  input.targets.push({mod:'p1',tier:1},{mod:'p2',tier:1});input.candidates[0].state.mods=[{mod:'held',tier:1},{mod:'p1',tier:1},{mod:'p2',tier:1},{mod:'junk',tier:1}];delete input.prices['Orb of Annulment'];input.prices['Chaos Orb']=quote(1);input.prices['Omen of Whittling']=quote(2);
  const route=optimizeSequence(input,input.candidates[0])!;expect(route.expectedCost).toBeCloseTo(130);expect(route.plan!.steps[0].label).toBe('Replace an unwanted modifier safely');expect(route.plan!.steps[0].probability).toBeCloseTo(.1);expect(route.plan!.steps[0].protectionChance).toBe(1);expect(route.materials.find(m=>m.name==='Omen of Whittling')!.perSuccess).toBeCloseTo(10);
  input.data.mods[2].tiers.all[0].ilvl=60;expect(optimizeSequence(input,input.candidates[0])).toBeNull();
 });
 it('counts every early filler, 25% fracture and cleanup only on a correct fracture',()=>{
  const input=fixture();input.data.mods=[mod('held','suffix',1),...['a','b','c'].map(id=>mod(id,'prefix',1))];input.targets=[{mod:'held',tier:1}];input.completion={quality:20,augment:'test',proof:[],sanctify:{requiredFracture:'held',physicalMod:'none',armourMod:'none',finalFloors:{held:[2]},protectedTargets:[]}};
  const state={rarity:'Magic' as const,mods:[{mod:'held',tier:1}]};input.prices={'Regal Orb':quote(1),'Exalted Orb':quote(2),'Fracturing Orb':quote(4),'Orb of Annulment':quote(3)};
  const actions=earlyFractures(input,state,100);expect(actions).toHaveLength(1);const a=actions[0];expect(a.edges.reduce((n,e)=>n+e.p,0)).toBeCloseTo(.25);expect(a.cost).toBeCloseTo(11.25);
  for(const [name,n] of Object.entries({'Regal Orb':1,'Exalted Orb':2,'Fracturing Orb':1,'Orb of Annulment':.75}))expect(a.quantities[name]).toBeCloseTo(n);expect(a.edges[0].state.mods).toEqual([{mod:'held',tier:1,fractured:true}]);expect(a.edges[0].trace.find(s=>s.kind==='fracture')!.probability).toBe(.25);expect(a.edges[0].trace).toHaveLength(7);
  const cache=new Map();const first=earlyFractures(input,state,100,cache);const second=earlyFractures(input,{...state,armourQuality:20,augmentSockets:1,augments:['Rune of Renown']},100,cache);expect(cache.size).toBe(1);expect(second[0].cost).toBeCloseTo(first[0].cost);expect(second[0].edges[0].state.armourQuality).toBe(20);expect(second[0].edges[0].trace.every(s=>s.before.armourQuality===20&&s.after.augments?.[0]==='Rune of Renown')).toBe(true);expect(first[0].edges[0].state.armourQuality).toBeUndefined();
 });
});
