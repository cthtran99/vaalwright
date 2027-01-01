import {describe,it,expect} from 'vitest';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {optimize} from '../../src/web/crafting/engine';
import {catalystsFor20} from '../../src/web/crafting/catalysts';
import {makeQuery,selectPartialCandidates} from '../../src/web/crafting/trade-search';
import {modText} from '../../src/web/crafting/items';
import {goalPresent} from '../../src/web/crafting/goals';
import {applySwap} from '../../src/web/crafting/advanced';
import type {ClassData,Mod,PlanInput} from '../../src/web/crafting/model';
const mod=(id:string,kind:'prefix'|'suffix',section='normal'):Mod=>({id,kind,section,family:[id],lines:['+# '+id],tags:[],tiers:{all:[{tier:1,name:id,ilvl:1,weight:100,weightSource:'poe2db',values:[[10,20]]}]}});
const quote=(value:number)=>({value,source:'synthetic test',observedAt:Date.now()});
function input():PlanInput{
 const data:ClassData={class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],essences:[],mods:[mod('p','prefix'),mod('junk-p','prefix'),mod('s','suffix'),mod('junk-s','suffix'),mod('crafted','prefix','crafted')]};
 data.essences=[{name:'Perfect Test Essence',kind:'prefix',removes:true,perfect:true,alloy:false,variants:['all'],values:[[10,20]],matches:{all:null},outcomes:{all:{mod:'crafted',tier:1}}}];
 return{data,variant:'all',baseName:'Test Ring',itemLevel:80,targets:['p','s','crafted'].map(mod=>({mod,tier:1})),candidates:[{id:'base',kind:'partial',label:'Test Ring',baseName:'Test Ring',price:100,itemLevel:80,state:{rarity:'Rare',mods:['p','junk-p','s','junk-s'].map(mod=>({mod,tier:1}))}}],prices:Object.fromEntries([['Fracturing Orb',20],['Perfect Test Essence',2],['Omen of Sinistral Crystallisation',3],['Omen of Dextral Crystallisation',3]].map(([n,v])=>[n,quote(Number(v))])),trials:100,budget:20,seed:1,allowEstimates:true,objective:'safe'};
}
describe('fracture-first protection',()=>{
 it('permits a preserving random fracture and charges replacement items and downstream steps',()=>{
  const args=input(),route=optimizeSequence(args,args.candidates[0])!;
  expect(route.probability).toBe(.5);expect(route.expectedCost).toBe(245);
  expect(route.plan?.steps.map(s=>s.kind)).toEqual(['fracture','essence']);
  expect(route.plan?.steps[0].note).toContain('wrong fracture');
  expect(route.plan?.steps.every(step=>step.protectionChance===1&&args.targets.every(t=>!goalPresent(step.before,t,args.data,'all')||goalPresent(step.after,t,args.data,'all')))).toBe(true);
  args.objective='guaranteed';expect(optimizeSequence(args,args.candidates[0])).toBeNull();
 });
 it('compares an expensive bought fractured base using the full completion cost',()=>{
  const args=input(),base=structuredClone(args.candidates[0]);base.id='bought-fracture';base.price=200;base.state.mods[0].fractured=true;args.candidates.push(base);
  expect(optimize(args).routes[0].candidate.id).toBe(base.id);expect(optimize(args).routes[0].expectedCost).toBe(205);
  // Same guarantee beats fracture RNG in protection mode. Cost mode can choose
  // the lower mean-cost fracture setup when the bought fracture becomes dearer.
  args.objective='cost';base.price=400;
  const own=optimizeSequence(args,args.candidates[0])!,bought=optimizeSequence(args,base)!;
  expect(own.expectedCost).toBeLessThan(bought.expectedCost!);expect(own.expectedCost).toBeGreaterThan(args.budget);
 });
 it('prices the filler needed to reach four fracturable affixes',()=>{
  const args=input();args.candidates[0].price=10;args.candidates[0].state.mods.pop();args.prices['Exalted Orb']=quote(1);
  const route=optimizeSequence(args,args.candidates[0])!;
  expect(route.expectedCost).toBe(67);expect(route.plan?.steps.map(s=>s.kind)).toEqual(['prepare','fracture','essence']);
  expect(route.plan?.steps[0].after.mods).toHaveLength(4);expect(route.plan?.steps[0].chanceLabel).toContain('Any legal filler');
 });
 it('can acquire targets from a Normal base before preparing a fracture',()=>{
  const args=input();args.candidates[0].state={rarity:'Normal',mods:[]};args.candidates[0].price=1;
  for(const n of ['Orb of Transmutation','Regal Orb','Exalted Orb'])args.prices[n]=quote(1);
  const route=optimizeSequence(args,args.candidates[0])!;
  expect(route).toBeTruthy();expect(route.plan?.steps.some(s=>s.kind==='fracture')).toBe(true);
  expect(route.plan?.steps.at(-1)?.kind).toBe('essence');expect(route.expectedCost).toBeGreaterThan(20);
 });
 it('does not count a desecrated fourth modifier as eligible',()=>{
  const args=input();args.candidates[0].state.mods[3].desecrated=true;
  expect(optimizeSequence(args,args.candidates[0])).toBeNull();
 });
 it('still compares a fracture against an available guaranteed swap in cost mode',()=>{
  const args=input();args.targets=args.targets.filter(t=>t.mod!=='s');args.candidates[0].price=0;
  args.prices['Fracturing Orb']=quote(1);args.prices['Perfect Test Essence']=quote(100);args.prices['Omen of Dextral Crystallisation']=quote(100);
  args.objective='cost';const route=optimizeSequence(args,args.candidates[0])!;
  expect(route.plan?.steps[0].kind).toBe('fracture');expect(route.expectedCost).toBe(104);
  args.objective='safe';const protectedRoute=optimizeSequence(args,args.candidates[0])!;
  expect(protectedRoute.probability).toBe(1);expect(protectedRoute.plan?.steps[0].kind).toBe('essence');
 });
});
describe('explicit catalyst estimates',()=>{
 function catalystInput(){const args=input();args.targets=[{mod:'p',tier:1}];args.data.essences=[];args.data.mods[0].tags=['life'];args.data.mods[1].tiers.all[0].weight=900;args.candidates[0].state.mods=args.candidates[0].state.mods.filter(r=>r.mod!=='p'&&r.mod!=='junk-p');args.candidates[0].price=100;args.prices={'Exalted Orb':quote(1),'Omen of Catalysing Exaltation':quote(.1),'Flesh Catalyst':quote(.01)};return args;}
 it('only ranks the simulator model after explicit opt-in, and pays catalysts per attempt',()=>{
  const args=catalystInput(),plain=optimizeSequence(args,args.candidates[0])!;
  expect(plain.plan?.steps[0].currencies).not.toContain('Flesh Catalyst');
  args.catalystEstimates=true;const weighted=optimizeSequence(args,args.candidates[0])!;
  expect(weighted.plan?.steps[0].currencies).toContain('Flesh Catalyst');expect(weighted.plan?.steps[0].note).toContain('Estimate');
  expect(weighted.estimatedWeights).toBe(true);expect(weighted.probability).toBeCloseTo(5/14);expect(weighted.expectedCost).toBeCloseTo((100+1+.1+.168)/(5/14));
  expect(weighted.materials.find(m=>m.name==='Flesh Catalyst')?.perSuccess).toBeCloseTo(16.8/(5/14));
  expect(weighted.plan?.steps[0].after.quality?.amount).toBe(0);
  args.allowEstimates=false;expect(optimizeSequence(args,args.candidates[0])?.plan?.steps[0].currencies).not.toContain('Flesh Catalyst');
 });
 it('does not mistake quality alone for spawn weighting or use PoE1 catalyst counts',()=>{
  const args=catalystInput();args.candidates[0].state.quality={type:'life',amount:20};
  expect(optimizeSequence(args,args.candidates[0])?.probability).toBeCloseTo(.1);
  args.catalystEstimates=true;const weighted=optimizeSequence(args,args.candidates[0])!;
  expect(weighted.plan?.steps[0].currencies).not.toContain('Flesh Catalyst');expect(weighted.plan?.steps[0].currencies).toContain('Omen of Catalysing Exaltation');
  expect(catalystsFor20(1)).toBe(1);expect(catalystsFor20(82)).toBe(16.8);expect(catalystsFor20(100)).toBe(16.9);
 });
 it('keeps catalyst price in the cost decision instead of always choosing weighted rolls',()=>{
  const args=catalystInput();args.objective='cost';args.catalystEstimates=true;args.prices['Flesh Catalyst']=quote(1000);
  expect(optimizeSequence(args,args.candidates[0])?.plan?.steps[0].currencies).not.toContain('Flesh Catalyst');
 });
 it('does not rank the jewellery multiplier on belts or Refined jewels',()=>{
  const args=catalystInput();args.catalystEstimates=true;args.data.class='Belts';expect(optimizeSequence(args,args.candidates[0])?.plan?.steps[0].currencies).not.toContain('Flesh Catalyst');
 });
});
describe('fractured-base market sampling',()=>{
 it('uses fractured stat IDs only and never falls back to explicit IDs',()=>{
  const args=input(),target=args.targets[0],text=modText(args.data.mods[0].lines[0]);
  const mappings={classes:{Rings:{p:{ids:['explicit.p']}}},dynamic:{[text]:[{id:'explicit.p',type:'explicit'},{id:'fractured.p',type:'fractured'}]}};
  const query=makeQuery(args.data,'all',args.baseName,80,[target],mappings,'finished','normal','fractured');
  expect(query.query.stats[0].filters.map(f=>f.id)).toEqual(['fractured.p']);
  delete mappings.dynamic[text];expect(makeQuery(args.data,'all',args.baseName,80,[target],mappings,'finished','normal','fractured').query.stats).toEqual([]);
 });
 it('retains a useful expensive fracture among cheaper partial listings',()=>{
  const args=input(),expensive=structuredClone(args.candidates[0]);expensive.id='fractured';expensive.price=1000;expensive.state.mods[0].fractured=true;
  const cheap=Array.from({length:10},(_,i)=>({...structuredClone(args.candidates[0]),id:'cheap'+i,price:i+1}));
  expect(selectPartialCandidates([...cheap,expensive],args.targets,args.data,'all',true).some(c=>c.id==='fractured')).toBe(true);
 });
});
it('Essence of the Breach adds a permanently fractured crafted modifier',()=>{
 const args=input(),state=structuredClone(args.candidates[0].state),spent:string[]=[];
 const essence={...args.data.essences[0],name:'Essence of the Breach'};
 const result=applySwap(state,{data:args.data,variant:'all',itemLevel:80,caps:{prefix:3,suffix:3},targets:args.targets,byId:new Map(args.data.mods.map(m=>[m.id,m])),random:()=>0,spend:n=>spent.push(n),add:()=>false},essence);
 expect(result).toBe(true);expect(state.mods.at(-1)).toMatchObject({mod:'crafted',crafted:true,fractured:true});
});
