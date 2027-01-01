import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {optimize} from '../../src/web/crafting/engine';
import {catalystMultiplier,catalystsForQuality,maxCatalystQuality,catalystQualityLevels} from '../../src/web/crafting/catalysts';
import {selectPartialCandidates} from '../../src/web/crafting/trade-search';
import type {ClassData,Mod,PlanInput,ItemState} from '../../src/web/crafting/model';
const quote=(value:number)=>({value,source:'synthetic quality test',observedAt:Date.now()});
function mod(id:string,kind:'prefix'|'suffix',weight=100,tags:string[]=[]):Mod{return{id,kind,section:'normal',family:[id],lines:['+# '+id],tags,tiers:{all:[{tier:1,name:id,ilvl:1,weight,weightSource:'poe2db',values:[[1,1]]}]}};}
function input():PlanInput{
 const breach={...mod('breach','prefix'),section:'crafted',lines:['+#% to Maximum Quality']};breach.tiers.all[0].values=[[20,20]];
 const data:ClassData={class:'Rings',code:'Ring',pages:[],bases:[{name:'Test Ring',variant:'all'}],mods:[mod('life','prefix',100,['life']),mod('bad-p','prefix',900),mod('filler','prefix'),mod('held','suffix'),mod('bad-s','suffix',900),breach],essences:[{name:'Essence of the Breach',kind:'prefix',removes:true,alloy:false,perfect:false,variants:['all'],values:[[20,20]],matches:{all:null},outcomes:{all:{mod:'breach',tier:1}}}]};
 return{data,variant:'all',baseName:'Test Ring',itemLevel:80,targets:[{mod:'life',tier:1},{mod:'held',tier:1}],candidates:[{id:'base',label:'Test Ring',baseName:'Test Ring',itemLevel:80,kind:'partial',price:1000,state:{rarity:'Rare',mods:[{mod:'held',tier:1,fractured:true},{mod:'filler',tier:1}]}}],prices:Object.fromEntries([['Essence of the Breach',2],['Exalted Orb',1],['Omen of Catalysing Exaltation',.1],['Flesh Catalyst',.01],['Omen of Sinistral Exaltation',1]].map(([n,v])=>[n,quote(Number(v))])),budget:20,trials:100,seed:1,allowEstimates:true,catalystEstimates:true,objective:'cost'};
}
const rolls=(route:ReturnType<typeof optimizeSequence>)=>route?.plan?.steps.filter(s=>s.catalystQuality!=null)??[];
describe('legal higher-quality catalyst setups',()=>{
 it('uses the diminished slope above 20%, not a 9x multiplier at 40%',()=>{
  expect(catalystMultiplier(0)).toBe(1);expect(catalystMultiplier(20)).toBe(5);expect(catalystMultiplier(40)).toBe(7.4);expect(catalystMultiplier(50)).toBe(8.6);
  expect(catalystsForQuality(80,40)).toBe(33.6);expect(catalystsForQuality(80,40,20)).toBe(16.8);
  expect(catalystQualityLevels(40,30)).toEqual([30,40]);
 });
 it('pays for a non-target Breach setup, then 40% quality, omen, side omen and orb',()=>{
  const args=input(),route=optimizeSequence(args,args.candidates[0])!,p=7.4/(7.4+10);
  expect(route.plan?.steps[0].label).toBe('Raise quality cap to 40%');expect(route.plan?.steps[0].currencies).toEqual(['Essence of the Breach']);
  expect(route.plan?.steps[0].after.mods.find(r=>r.mod==='breach')).toMatchObject({fractured:true,crafted:true});
  expect(rolls(route).map(s=>s.catalystQuality)).toEqual([40]);expect(route.probability).toBeCloseTo(p);
  expect(route.expectedCost).toBeCloseTo((1000+2+1+.1+1+33.6*.01)/p);
  expect(route.materials.find(m=>m.name==='Essence of the Breach')?.perSuccess).toBeCloseTo(1/p);
  expect(route.materials.find(m=>m.name==='Flesh Catalyst')?.perSuccess).toBeCloseTo(33.6/p);
  expect(route.catalystEstimate).toBe(true);expect(route.plan?.steps.at(-1)?.after.quality?.amount).toBe(0);expect(route.expectedCost).toBeGreaterThan(args.budget);
 });
 it('chooses 20% when the extra catalyst spend makes 40% worse',()=>{
  const args=input();args.candidates[0].price=1;args.prices['Flesh Catalyst']=quote(100);args.prices['Exalted Orb']=quote(1000);
  const route=optimizeSequence(args,args.candidates[0])!;expect(rolls(route).map(s=>s.catalystQuality)).toEqual([20]);expect(route.plan?.steps.some(s=>s.currencies.includes('Essence of the Breach'))).toBe(false);
 });
 it('chooses 20% when the quality-cap essence is too expensive in total',()=>{
  const args=input();args.prices['Essence of the Breach']=quote(1000);
  const route=optimizeSequence(args,args.candidates[0])!;expect(rolls(route)[0].catalystQuality).toBe(20);expect(route.plan?.steps).toHaveLength(1);
 });
 it('compares an already-prepared purchased base without charging Breach twice',()=>{
  const args=input();args.objective='safe';const prepared=structuredClone(args.candidates[0]);prepared.id='bought-breach';prepared.price=990;prepared.state.mods=[{mod:'held',tier:1,fractured:true},{mod:'breach',tier:1,fractured:true,crafted:true}];args.candidates.push(prepared);
  const winner=optimize(args).routes[0];expect(winner.candidate.id).toBe(prepared.id);expect(winner.plan?.steps).toHaveLength(1);expect(winner.materials.some(m=>m.name==='Essence of the Breach')).toBe(false);expect(rolls(winner)[0].catalystQuality).toBe(40);
 });
 it('charges only the refill of matching existing quality; replacing its type pays the full refill',()=>{
  const args=input();args.candidates[0].state.mods[1]={mod:'breach',tier:1,crafted:true,fractured:true};args.candidates[0].state.quality={type:'life',amount:20};
  expect(rolls(optimizeSequence(args,args.candidates[0]))[0].quantities?.['Flesh Catalyst']).toBe(16.8);
  args.candidates[0].state.quality={type:'mana',amount:20};expect(rolls(optimizeSequence(args,args.candidates[0]))[0].quantities?.['Flesh Catalyst']).toBe(33.6);
  args.candidates[0].state.quality={type:'life',amount:40};const free=optimizeSequence(args,args.candidates[0])!;expect(rolls(free)[0].currencies).not.toContain('Flesh Catalyst');expect(rolls(free)[0].catalystQuality).toBe(40);
 });
 it('never assigns 40% to an ordinary base without a cap source or an essence quote',()=>{
  const args=input();delete args.prices['Essence of the Breach'];expect(rolls(optimizeSequence(args,args.candidates[0]))[0].catalystQuality).toBe(20);
  expect(maxCatalystQuality(args.data,'all',args.baseName,args.candidates[0].state)).toBe(20);
  delete args.prices['Flesh Catalyst'];expect(rolls(optimizeSequence(args,args.candidates[0]))).toHaveLength(0);
 });
 it('reserves the permanent prefix and the crafted slot instead of assuming free capacity',()=>{
  const args=input();args.targets.push({mod:'bad-p',tier:1},{mod:'filler',tier:1});
  const route=optimizeSequence(args,args.candidates[0]);expect(route?.plan?.steps.some(s=>s.currencies.includes('Essence of the Breach'))??false).toBe(false);
  args.targets=args.targets.slice(0,2);const other=mod('other-crafted','prefix');other.section='crafted';args.data.mods.push(other);args.candidates[0].state.mods[1]={mod:other.id,tier:1,crafted:true};
  expect(optimizeSequence(args,args.candidates[0])?.plan?.steps.some(s=>s.currencies.includes('Essence of the Breach'))).toBe(false);
 });
 it('shows and charges a safe removal omen, and refuses unsafe setup in protection mode',()=>{
  const args=input();args.objective='safe';args.candidates[0].state.mods[0].fractured=false;
  const noOmen=optimizeSequence(args,args.candidates[0])!;expect(rolls(noOmen)[0].catalystQuality).toBe(20);
  args.prices['Omen of Sinistral Crystallisation']=quote(3);const safe=optimizeSequence(args,args.candidates[0])!;
  expect(safe.plan?.steps[0].currencies).toContain('Omen of Sinistral Crystallisation');expect(safe.plan?.steps[0].cost).toBe(5);expect(safe.plan?.steps.every(s=>s.protectionChance===1)).toBe(true);expect(rolls(safe)[0].catalystQuality).toBe(40);
 });
 it('includes failed setup spending and its conditional downstream costs',()=>{
  const args=input();args.candidates[0].state.mods[0].fractured=false;args.targets.push({mod:'breach',tier:1});
  const route=optimizeSequence(args,args.candidates[0])!,p=7.4/(7.4+10);
  expect(route.plan?.steps[0].probability).toBe(.5);expect(route.probability).toBeCloseTo(.5*p);
  expect(route.expectedCost).toBeCloseTo((1000+2+.5*(1+.1+1+33.6*.01))/(.5*p));
 });
 it('can add a disposable modifier before Breach on an otherwise fully fractured base',()=>{
  const args=input();args.candidates[0].state.mods.pop();const route=optimizeSequence(args,args.candidates[0])!;
  expect(route).toBeTruthy();expect(route.materials.some(m=>m.name==='Essence of the Breach')).toBe(true);
  expect(route.plan?.steps.some(s=>s.label==='Add a removable modifier for Breach')||route.plan?.steps[0].target?.mod==='life').toBe(true);
  expect(route.expectedCost).toBeCloseTo(route.attemptCost/route.probability);
 });
 it('uses base implicits and the 50% hard cap, including Refined Breach Ring',()=>{
  const data=JSON.parse(readFileSync('public/crafting/rings.json','utf8')) as ClassData,state:ItemState={rarity:'Rare',mods:[]};
  expect(maxCatalystQuality(data,'all','Breach Ring',state)).toBe(40);expect(maxCatalystQuality(data,'all','Refined Breach Ring',state)).toBe(45);
  const essence=data.essences.find(e=>e.name==='Essence of the Breach')!,outcome=essence.outcomes!.all;state.mods.push({...outcome,fractured:true,crafted:true});
  expect(maxCatalystQuality(data,'all','Breach Ring',state)).toBe(50);expect(maxCatalystQuality(data,'all','Refined Breach Ring',state)).toBe(50);
 });
 it('still requires explicit estimate permission and never applies this jewellery model to belts',()=>{
  const args=input();args.catalystEstimates=false;expect(rolls(optimizeSequence(args,args.candidates[0]))).toHaveLength(0);
  args.catalystEstimates=true;args.allowEstimates=false;expect(rolls(optimizeSequence(args,args.candidates[0]))).toHaveLength(0);
  args.allowEstimates=true;args.data.class='Belts';expect(rolls(optimizeSequence(args,args.candidates[0]))).toHaveLength(0);
 });
 it('chooses safe cleanup and repeatable rolls when cheaper than rebuilding the quality cap',()=>{
  const args=input(),old=mod('old-crafted','prefix');old.section='crafted';args.data.mods.push(old);args.candidates[0].state.mods[1]={mod:old.id,tier:1,crafted:true};
  args.prices['Orb of Annulment']=quote(2);args.prices['Omen of Sinistral Annulment']=quote(3);args.objective='safe';
  const route=optimizeSequence(args,args.candidates[0])!;
  expect(route.plan?.steps[0].currencies).toEqual(['Orb of Annulment']);expect(route.plan?.steps[0].cost).toBe(2);
  expect(route.plan?.steps.some(s=>s.label==='Add a target with safe annul retries')).toBe(true);expect(route.expectedCost).toBeLessThan(1100);
  expect(route.plan?.steps.every(s=>s.protectionChance===1)).toBe(true);
 });
 it('rebuilds 40% quality separately for consecutive successful catalyst rolls',()=>{
  const args=input(),life2=mod('life-2','prefix',100,['life']);args.data.mods.push(life2);args.targets.push({mod:life2.id,tier:1});args.candidates[0].state.mods[1]={mod:'breach',tier:1,crafted:true,fractured:true};
  const route=optimizeSequence(args,args.candidates[0])!,first=1480/(1480+1000),second=740/(740+1000);
  expect(rolls(route)).toHaveLength(2);expect(rolls(route).every(s=>s.catalystQuality===40&&s.quantities?.['Flesh Catalyst']===33.6&&s.after.quality?.amount===0)).toBe(true);
  expect(route.probability).toBeCloseTo(first*second);
  expect(route.materials.find(m=>m.name==='Flesh Catalyst')?.perAttempt).toBeCloseTo(33.6*(1+first));
  expect(route.expectedCost).toBeCloseTo((1000+(1+first)*(1+.1+1+.336))/(first*second));
 });
 it('retains an expensive ready-made quality-cap base when sampling partial items',()=>{
  const args=input(),prepared=structuredClone(args.candidates[0]);prepared.id='prepared';prepared.price=5000;prepared.state.mods[1]={mod:'breach',tier:1,crafted:true,fractured:true};
  const cheap=Array.from({length:10},(_,i)=>({...structuredClone(args.candidates[0]),id:'cheap'+i,price:i+1}));
  expect(selectPartialCandidates([...cheap,prepared],args.targets,args.data,'all',true,true).some(c=>c.id===prepared.id)).toBe(true);
 });
});
