import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {optimize} from '../../src/web/crafting/engine';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {satisfies} from '../../src/web/crafting/goals';
import {guaranteedMethods} from '../../src/web/crafting/target-methods';
import type {ClassData,Mod,PlanInput} from '../../src/web/crafting/model';
const mod=(id:string,kind:'prefix'|'suffix',section='normal'):Mod=>({id,kind,section,family:[id],lines:['+# to maximum Life'],tiers:{all:[{tier:1,name:id,ilvl:1,weight:100,weightSource:'poe2db',values:[[10,20]]}]}});
const quote=(value:number)=>({value,source:'synthetic test',observedAt:Date.now()});
function input():PlanInput{
 const data:ClassData={class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],essences:[],mods:[mod('p','prefix'),mod('junk-p','prefix'),mod('s','suffix'),mod('junk-s','suffix'),mod('crafted','prefix','crafted')]};
 return{data,variant:'all',baseName:'Test Ring',itemLevel:80,targets:[{mod:'p',tier:1}],candidates:[{id:'base',kind:'partial',label:'Test Ring',baseName:'Test Ring',price:0,itemLevel:80,state:{rarity:'Magic',mods:[{mod:'s',tier:1}]}}],prices:{'Regal Orb':quote(.01),'Exalted Orb':quote(.01)},trials:100,budget:20,seed:1,allowEstimates:true,objective:'safe'};
}
function swap(args:PlanInput){args.data.essences=[{name:'Perfect Test Essence',kind:'prefix',removes:true,perfect:true,alloy:false,variants:['all'],values:[[10,20]],matches:{all:null},outcomes:{all:{mod:'crafted',tier:1}}}];args.prices={'Perfect Test Essence':quote(2),'Omen of Dextral Crystallisation':quote(5)};}
describe('preserving and guaranteed crafting',()=>{
 it('minimizes cost among preserving policies and keeps guaranteed-only mode explicit',()=>{
  const args=input();args.data.essences=[{name:'Test Essence',kind:'prefix',removes:false,perfect:false,alloy:false,variants:['all'],values:[[10,20]],matches:{all:{mod:'p',tier:1}}}];args.prices['Test Essence']=quote(50);
  const safe=optimize(args).routes[0];expect(safe.plan?.steps[0].currencies).toEqual(['Regal Orb']);expect(safe.probability).toBeLessThan(1);expect(safe.randomSteps).toBeGreaterThan(0);expect(safe.expectedCost).toBeLessThan(50);expect(safe.plan?.steps.every(s=>s.protectionChance===1)).toBe(true);
  args.objective='guaranteed';const guaranteed=optimize(args).routes[0];expect(guaranteed.plan?.steps[0].currencies).toEqual(['Test Essence']);expect(guaranteed.probability).toBe(1);expect(guaranteed.expectedCost).toBe(50);
 });
 it('pays for a suffix-only removal to guarantee preserving the required prefix',()=>{
  const args=input();swap(args);args.candidates[0].state={rarity:'Rare',mods:['p','junk-p','s','junk-s'].map(mod=>({mod,tier:1}))};args.targets=[{mod:'p',tier:1},{mod:'crafted',tier:1}];args.candidates[0].price=10;
  const route=optimize(args).routes[0];expect(route.probability).toBe(1);expect(route.expectedCost).toBe(17);expect(route.plan?.steps[0].currencies).toContain('Omen of Dextral Crystallisation');expect(route.plan?.steps[0].protectionChance).toBe(1);
  args.objective='cost';const cheap=optimizeSequence(args,args.candidates[0])!;expect(cheap.probability).toBe(.75);expect(cheap.expectedCost).toBe(16);
 });
 it('refuses an unprotected Perfect swap when no safe removal side exists',()=>{
  const args=input();swap(args);args.candidates[0].state={rarity:'Rare',mods:['p','junk-p','s','junk-s'].map(mod=>({mod,tier:1}))};args.targets=[{mod:'p',tier:1},{mod:'s',tier:1},{mod:'crafted',tier:1}];
  expect(optimize(args).routes).toHaveLength(0);
 });
 it('does not silently substitute random orbs in guaranteed-finish mode',()=>{
  const args=input();args.objective='guaranteed';const result=optimize(args);expect(result.routes).toHaveLength(0);expect(result.rejected[0].reason).toContain('No fully guaranteed finish');
 });
 it('can safely clear an unwanted old crafted modifier before the new essence',()=>{
  const args=input();swap(args);args.targets=[{mod:'p',tier:1},{mod:'crafted',tier:1}];args.candidates[0].state={rarity:'Rare',mods:[{mod:'p',tier:1,fractured:true},{mod:'junk-p',tier:1},{mod:'s',tier:1,crafted:true},{mod:'junk-s',tier:1}]};args.prices['Omen of Dextral Annulment']=quote(1);args.prices['Orb of Annulment']=quote(1);
  args.objective='guaranteed';const route=optimize(args).routes[0];expect(route.probability).toBeCloseTo(1);expect(route.plan?.steps[0].kind).toBe('prepare');expect(route.plan?.steps[0].currencies).toContain('Orb of Annulment');expect(route.plan?.steps.every(s=>s.protectionChance===1)).toBe(true);
 });
 it('matches equivalent crafted stats numerically rather than comparing unrelated source tiers',()=>{
  const args=input(),normal=args.data.mods[0],crafted=args.data.mods[4];normal.lines=crafted.lines=['+# to Level of all Spell Skills'];normal.family=crafted.family=['SpellSkillLevel'];normal.tiers.all[0].values=[[2,2]];crafted.tiers.all[0].values=[[2,2]];
  expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(true);
  crafted.tiers.all[0].values=[[1,1]];expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(false);
  crafted.tiers.all[0].values=[[3,3]];crafted.kind='suffix';expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(false);
 });
 it('keeps goal lookups correct after data-array replacement and modifier edits',()=>{
  const args=input(),normal=args.data.mods[0],crafted=args.data.mods[4];normal.family=crafted.family=['Life'];normal.tiers.all[0].values=[[10,20]];crafted.tiers.all[0].values=[[30,30]];
  expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(true);
  args.data.mods=[...args.data.mods].reverse();expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(true);
  args.data.mods[args.data.mods.findIndex(m=>m.id==='crafted')]={...crafted,tiers:{all:[{...crafted.tiers.all[0],values:[[1,1]]}]}};expect(satisfies({mod:'crafted',tier:1},{mod:'p',tier:1},args.data,'all')).toBe(false);
 });
 it('uses a real guaranteed Life essence on an eligible Magic amulet',()=>{
  const args=input();args.data=JSON.parse(readFileSync('public/crafting/amulets.json','utf8')) as ClassData;args.baseName='Jade Amulet';const life=args.data.mods.find(m=>m.section==='normal'&&m.kind==='prefix'&&m.lines.includes('+# to maximum Life'))!,dex=args.data.mods.find(m=>m.section==='normal'&&m.lines.includes('+# to Dexterity'))!;
  args.targets=[{mod:life.id,tier:3},{mod:dex.id,tier:2}];args.candidates[0]={id:'real',label:'Jade Amulet',baseName:args.baseName,kind:'partial',itemLevel:80,price:5,state:{rarity:'Magic',mods:[{mod:dex.id,tier:2}]}};args.prices['Greater Essence of the Body']=quote(2);
  const route=optimize(args).routes[0];expect(route.plan?.steps[0].currencies).toEqual(['Greater Essence of the Body']);expect(route.probability).toBe(1);expect(route.expectedCost).toBe(7);
 });
 it('does not claim ordinary essences guarantee the captured Jade Amulet tiers',()=>{
  const args=input();args.data=JSON.parse(readFileSync('public/crafting/amulets.json','utf8')) as ClassData;
  for(const [text,kind,tier]of [['increased Rarity of Items found','prefix',2],['to Dexterity','suffix',2],['to all Attributes','suffix',4],['Level of all Trap Skills','suffix',3]] as const){const target=args.data.mods.find(m=>m.section==='normal'&&m.kind===kind&&m.lines.some(l=>l.includes(text)))!;expect(guaranteedMethods(args.data,'all',{mod:target.id,tier})).toHaveLength(0);}
 });
 it('recognizes real Perfect Sorcery as +2 spell levels but never as +3',()=>{
  const data=JSON.parse(readFileSync('public/crafting/wands.json','utf8')) as ClassData,target=data.mods.find(m=>m.section==='normal'&&m.lines.includes('+# to Level of all Spell Skills'))!;
  expect(guaranteedMethods(data,'all',{mod:target.id,tier:2}).map(e=>e.name)).toContain('Perfect Essence of Sorcery');
  expect(guaranteedMethods(data,'all',{mod:target.id,tier:1}).map(e=>e.name)).not.toContain('Perfect Essence of Sorcery');
 });
 it('clears a blocking low-tier family only when removal cannot touch a required mod',()=>{
  const args=input();args.data.mods[0].tiers.all.push({...args.data.mods[0].tiers.all[0],tier:2,values:[[1,2]]});args.targets=[{mod:'p',tier:1},{mod:'s',tier:1}];args.candidates[0].state={rarity:'Rare',mods:[{mod:'p',tier:2},{mod:'s',tier:1}]};args.prices['Omen of Sinistral Annulment']=quote(1);args.prices['Orb of Annulment']=quote(1);
  const route=optimize(args).routes[0];expect(route.plan?.steps[0].currencies).toContain('Omen of Sinistral Annulment');expect(route.plan?.steps[0].protectionChance).toBe(1);expect(route.plan?.steps[1].currencies).toContain('Exalted Orb');expect(route.plan?.steps.every(step=>step.protectionChance===1)).toBe(true);
 });
 it('clears all blocking filler before adding targets when the side is not yet full',()=>{
  const args=input();args.data.mods.push(mod('p2','prefix'),mod('p3','prefix'),mod('junk-p2','prefix'));args.targets=['p','p2','p3'].map(mod=>({mod,tier:1}));args.candidates[0].state={rarity:'Rare',mods:[{mod:'s',tier:1,fractured:true},{mod:'junk-p',tier:1},{mod:'junk-p2',tier:1}]};args.prices['Omen of Sinistral Annulment']=quote(.1);args.prices['Orb of Annulment']=quote(.1);
  const result=optimizeSequence(args,args.candidates[0])!;expect(result).not.toBeNull();expect(result.plan!.steps.slice(0,2).map(s=>s.label)).toEqual(['Clear an unwanted modifier','Clear an unwanted modifier']);expect(result.plan!.steps.every(s=>s.protectionChance===1)).toBe(true);
 });

});
