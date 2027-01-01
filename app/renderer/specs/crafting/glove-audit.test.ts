import {safeChaosActions} from '../../src/web/crafting/safe-chaos';
import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {revealFamilyChance,nativePrefixDesecrations} from '../../src/web/crafting/native-desecration';
import {doubleExaltations} from '../../src/web/crafting/double-exalt';
import {numericalSetups} from '../../src/web/crafting/sanctify-plans';
import {completionOutcomes} from '../../src/web/crafting/completion';
import {mapBuildEquipment} from '../../src/web/crafting/build-import';
import type {Mod,PlanInput} from '../../src/web/crafting/model';
const quote=(value:number)=>({value,source:'Synthetic audit test',observedAt:Date.now()});
const mod=(id:string,kind:'prefix'|'suffix',weight=1,values=[[2,2]],level=60):Mod=>({id,kind,section:'normal',family:[id],lines:[id],tiers:{all:[{tier:1,name:id,ilvl:level,weight,weightSource:'poe2db',values}]}});
function revealInput():PlanInput{
 const mods=[mod('p1','prefix'),mod('p2','prefix'),mod('life','prefix',1,[[140,159]]),mod('j1','prefix'),mod('j2','prefix'),mod('j3','prefix'),...['s1','s2','s3'].map(id=>mod(id,'suffix'))];mods[2].tiers.all.push({tier:2,name:'weak',ilvl:46,weight:1,weightSource:'poe2db',values:[[100,119]]});
 return{data:{class:'Gloves',code:'Gloves',bases:[{name:'Test',variant:'all'}],pages:[],mods,essences:[]},variant:'all',baseName:'Test',itemLevel:81,targets:['p1','p2','s1','s2','s3','life'].map(mod=>({mod,tier:1})),completion:{quality:20,augment:'Rune',proof:[],sanctify:{physicalMod:'none',armourMod:'none',requiredFracture:'none',protectedTargets:[],finalFloors:{life:[120]}}},candidates:[],prices:Object.fromEntries([['Preserved Rib',1],['Ancient Rib',1],['Omen of Light',2],['Orb of Annulment',3],['Omen of Abyssal Echoes',.1],['Omen of Sinistral Necromancy',.2]].map(([n,v])=>[n,quote(Number(v))])),objective:'safe',allowEstimates:true,budget:100,trials:1,seed:1};
}
describe('protected ordinary-prefix reveal audit',()=>{
 it('uses weighted distinct-group offers rather than three independent chances',()=>{expect(revealFamilyChance([2,1,1,1],0)).toBeCloseTo(.9);expect(revealFamilyChance([1,1,1,1],0)).toBeCloseTo(.75);expect(revealFamilyChance([1,1],0)).toBe(1);});
 it('prices every failed board and removes only a missed desecration',()=>{
  const input=revealInput(),state={rarity:'Rare' as const,mods:input.targets.filter(t=>t.mod!=='life').map(t=>({mod:t.mod,tier:1}))},actions=nativePrefixDesecrations(input,state,81),a=actions.find(a=>!a.names.includes('Omen of Abyssal Echoes'))!;
  expect(a.displayProbability).toBeCloseTo(.9);expect(a.cost).toBeCloseTo(1/.9+5*.1/.9);expect(a.edges.reduce((n,e)=>n+e.p,0)).toBeCloseTo(1);expect(a.edges.some(e=>e.state.mods.at(-1)?.tier===2)).toBe(true);expect(a.names).not.toContain('Omen of Sinistral Necromancy');
  for(const e of a.edges){expect(e.state.mods.slice(0,-1)).toEqual(state.mods);expect(e.state.mods.at(-1)?.desecrated).toBe(true);}expect(a.chanceLabel).toContain('actual reveal weights unknown');
 });
 it('charges Echoes per reveal attempt and cleanup only when both boards miss',()=>{
  const input=revealInput(),state={rarity:'Rare' as const,mods:input.targets.filter(t=>t.mod!=='life').map(t=>({mod:t.mod,tier:1}))},a=nativePrefixDesecrations(input,state,81).find(a=>a.names.includes('Omen of Abyssal Echoes'))!;
  expect(a.displayProbability).toBeCloseTo(.99);expect(a.quantities['Omen of Abyssal Echoes']).toBeCloseTo(1/.99);expect(a.quantities['Omen of Light']).toBeCloseTo(.01/.99);
 });
 it('does not destroy held stats, overwrite a desecration, or invent unknown weights',()=>{
  const input=revealInput(),state={rarity:'Rare' as const,mods:input.targets.filter(t=>t.mod!=='life').map(t=>({mod:t.mod,tier:1,desecrated:false}))};state.mods[0].desecrated=true;expect(nativePrefixDesecrations(input,state,81)).toEqual([]);state.mods[0].desecrated=false;input.allowEstimates=false;expect(nativePrefixDesecrations(input,state,81)).toEqual([]);input.allowEstimates=true;input.data.mods[2].tiers.all[0].weightSource='unknown';expect(nativePrefixDesecrations(input,state,81)).toEqual([]);
 });
});
describe('two-modifier omen accounting',()=>{
 it('charges one orb and omen and updates the second family pool',()=>{
  const input=revealInput();input.completion=undefined;input.data.mods=[mod('a','prefix',1),mod('b','prefix',3),mod('junk','prefix',2),mod('held','suffix',1)];input.targets=[{mod:'a',tier:1},{mod:'b',tier:1}];input.prices={'Exalted Orb':quote(1),'Omen of Greater Exaltation':quote(.2)};
  const state={rarity:'Rare' as const,mods:[{mod:'held',tier:1,fractured:true}]},a=doubleExaltations(input,state,81)[0];expect(a.cost).toBe(1.2);expect(a.edges.reduce((n,e)=>n+e.p,0)).toBeCloseTo(1/6*3/5+3/6*1/3);expect(a.edges.every(e=>e.state.mods[0].fractured&&e.state.mods.length===3)).toBe(true);
 });
});
describe('same final stats with cheaper preparation',()=>{
 it('never Whittles away a lower preparation tier that is already protected',()=>{
  const input=revealInput();input.prices=Object.fromEntries(['Chaos Orb','Greater Chaos Orb','Perfect Chaos Orb','Omen of Whittling','Omen of Sinistral Erasure','Omen of Dextral Erasure'].map(n=>[n,quote(.01)]));
  const state={rarity:'Rare' as const,mods:[{mod:'life',tier:2},{mod:'j1',tier:1}]};
  // Life is the lowest-level modifier, but is an accepted preparation goal.
  // Every Chaos removal pool containing it must be rejected, even at near-zero cost.
  expect(safeChaosActions(input,state,81)).toEqual([]);
 });
 it('admits Life T2/T3 and Greater Ruin tiers only through a preserving final finish',()=>{
  const data=JSON.parse(readFileSync('public/crafting/gloves.json','utf8')),build=JSON.parse(readFileSync('specs/crafting/fixtures/mobalytics-eviscerate.json','utf8')),item=build.variants.find((v:any)=>v.id==='9').equipment.find((e:any)=>e.name==='Massive Mitts'),plan=mapBuildEquipment(item,data);
  const input:PlanInput={data,variant:'str',baseName:'Massive Mitts',itemLevel:81,targets:plan.targets,completion:plan.completion,candidates:[],prices:Object.fromEntries(['Divine Orb','Omen of Sanctification',"Hinekora's Lock","Armourer's Scrap","Artificer's Orb",'Rune of Renown'].map(n=>[n,quote(1)])),objective:'safe',allowEstimates:true,budget:1,trials:1,seed:1};
  const state={rarity:'Rare' as const,mods:input.targets.map(t=>({mod:t.mod,tier:t.mod==='prefix-to-maximum-life'?3:t.mod==='suffix-to-chaos-resistance'?3:t.tier}))},candidate={id:'test',label:'test',kind:'partial' as const,baseName:input.baseName,itemLevel:81,price:1,state};
  const before=structuredClone(input.completion!.sanctify!.finalFloors),setups=numericalSetups(input,state),options=completionOutcomes(input,state,candidate);expect(setups.length).toBeGreaterThan(0);expect(options.length).toBeGreaterThan(0);expect(options.every(o=>o.p===1&&o.materials["Hinekora's Lock"]>0)).toBe(true);expect(input.completion!.sanctify!.finalFloors).toEqual(before);expect(options[0].steps.at(-1)!.note).toContain('120');
  delete input.prices["Hinekora's Lock"];expect(completionOutcomes(input,state,candidate)).toEqual([]);
 });
});
