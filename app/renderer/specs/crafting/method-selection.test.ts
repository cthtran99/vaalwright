import {describe,it,expect} from 'vitest';
import {craftingMethodCases} from '../../../../tools/crafting-method-cases.mjs';
import {optimize} from '../../src/web/crafting/engine';
import {goalPresent} from '../../src/web/crafting/goals';
import {methodStartingRarity,methodSearchTargets} from '../../src/web/crafting/target-methods';
import type {PlanInput} from '../../src/web/crafting/model';
interface MethodCase {label:string;input:PlanInput;expect:{currency?:string;omen?:string;bone?:string;unknown?:boolean;random?:boolean;probability?:number;fracture?:boolean;prepare?:boolean;estimate?:boolean;quality?:number;setup?:string}}
const cases=await craftingMethodCases() as unknown as MethodCase[];
describe('real-data method selection across item types',()=>{
 for(const test of cases)it(test.label,()=>{
  const input=test.input as PlanInput,result=optimize(input),winner=result.routes[0];
  if(!test.expect.fracture&&!test.expect.estimate&&test.expect.currency!=='Essence of the Breach')expect(methodStartingRarity(input.data,input.variant,input.targets[0])).toBe(test.expect.unknown||test.expect.currency?.startsWith('Perfect ')?'rare':test.expect.currency?'magic':undefined);
  if(test.expect.unknown){
   expect(winner).toBeUndefined();expect(result.unranked).toBeDefined();expect(result.unranked!.expectedCost).toBeNull();expect(result.unranked!.probability).toBeNull();
   expect(result.unranked!.plan.steps.flatMap(s=>s.currencies)).toEqual(expect.arrayContaining([test.expect.bone,test.expect.omen]));
   expect(result.unranked!.plan.steps.find(s=>s.kind==='desecrate')!.currencies).toEqual([test.expect.omen,test.expect.bone]);
   expect(result.unranked!.plan.steps.at(-1)?.kind).toBe('reveal');expect(result.unranked!.plan.steps.at(-1)?.probability).toBeNull();expect(result.unranked!.knownCost).toBeCloseTo(10.4);
   expect(result.unranked!.plan.steps.every(s=>s.protectionChance===1)).toBe(true);
  }else{
   expect(winner).toBeDefined();const names=winner.plan!.steps.flatMap(s=>s.currencies);
   if(test.expect.currency)expect(names).toContain(test.expect.currency);if(test.expect.omen)expect(names).toContain(test.expect.omen);
   if(test.expect.quality)expect(winner.plan!.steps.some(s=>s.catalystQuality===test.expect.quality)).toBe(true);
   if(test.expect.setup)expect(names).toContain(test.expect.setup);
   if(test.expect.fracture)expect(winner.plan!.steps.some(s=>s.kind==='fracture')).toBe(true);
   if(test.expect.prepare)expect(winner.plan!.steps.some(s=>s.label==='Fill a fracture slot')).toBe(true);
   if(test.expect.estimate)expect(winner.plan!.steps.some(s=>s.note?.includes('Estimate: Craft of Exile'))).toBe(true);
   if(test.expect.random)expect(winner.probability).toBeLessThan(1);else expect(winner.probability).toBeCloseTo(1);
   expect(winner.plan!.steps.every(s=>s.protectionChance===1)).toBe(true);
  }
 });
 it('does not replace a normal target with an unknown desecration estimate',()=>{
  const input=structuredClone(cases[0].input) as PlanInput,result=optimize(input);expect(result.unranked).toBeUndefined();expect(result.routes[0].expectedCost).not.toBeNull();
 });
 it('keeps desecration out of guaranteed-finish mode',()=>{
  const input=structuredClone(cases[4].input) as PlanInput;input.objective='guaranteed';const result=optimize(input);expect(result.routes).toHaveLength(0);expect(result.unranked).toBeUndefined();
 });
 it('does not erase held targets on a full desired affix side',()=>{
  const input=structuredClone(cases[4].input) as PlanInput,side=input.data.mods.find(m=>m.id===input.targets[0].mod)!.kind,state=input.candidates[0].state;
  const families=new Set(state.mods.flatMap(r=>input.data.mods.find(m=>m.id===r.mod)!.family));
  while(state.mods.filter(r=>input.data.mods.find(m=>m.id===r.mod)?.kind===side).length<3){const m=input.data.mods.find(m=>m.section==='normal'&&m.kind===side&&m.tiers[input.variant]?.some(t=>t.ilvl<=input.itemLevel)&&!m.family.some(f=>families.has(f)))!;state.mods.push({mod:m.id,tier:m.tiers[input.variant].find(t=>t.ilvl<=input.itemLevel)!.tier});m.family.forEach(f=>families.add(f));}
  expect(optimize(input).unranked).toBeUndefined();
 });
 it('clears an unwanted old desecration with Light before applying a new bone',()=>{
  const input=structuredClone(cases[4].input) as PlanInput,m=input.data.mods.find(m=>m.section==='desecrated'&&m.id!==input.targets[0].mod&&m.tiers[input.variant]?.length)!;
  input.candidates[0].state.mods.push({mod:m.id,tier:m.tiers[input.variant][0].tier,desecrated:true});const result=optimize(input);
  expect(result.unranked?.plan.steps[0].currencies).toEqual(['Omen of Light','Orb of Annulment']);
  expect(result.unranked!.plan.steps[0].after.mods.some(r=>r.mod===m.id)).toBe(false);
  expect(result.unranked!.plan.steps.every(s=>input.targets.slice(1).every(t=>goalPresent(s.after,t,input.data,input.variant)))).toBe(true);
 });
 it('does not assign safe preservation to unstable jewel desecration',()=>{
  const input=structuredClone(cases[4].input) as PlanInput;input.data.class='Jewels';expect(optimize(input).unranked).toBeUndefined();
 });
 it('orders a guaranteed essence upgrade before desecration and leaves reveal odds unknown',()=>{
  const input=structuredClone(cases[1].input) as PlanInput,m=input.data.mods.find(m=>m.section==='desecrated'&&m.tiers[input.variant]?.some(t=>t.ilvl<=86)&&!input.targets.some(t=>input.data.mods.find(n=>n.id===t.mod)!.family.some(f=>m.family.includes(f))))!;
  input.targets.push({mod:m.id,tier:m.tiers[input.variant].find(t=>t.ilvl<=86)!.tier});input.prices['Preserved Rib']={value:.3,source:'test',observedAt:Date.now()};input.prices[m.kind==='prefix'?'Omen of Sinistral Necromancy':'Omen of Dextral Necromancy']={value:.1,source:'test',observedAt:Date.now()};
  const result=optimize(input);expect(result.unranked!.plan.steps.map(s=>s.kind)).toEqual(['essence','desecrate','reveal']);expect(result.unranked!.knownCost).toBeCloseTo(12.4);expect(result.unranked!.expectedCost).toBeNull();
 });
 it('keeps the method visible but never treats an unknown bone price as free',()=>{
  const input=structuredClone(cases[4].input) as PlanInput;delete input.prices[cases[4].expect.bone!];const result=optimize(input);expect(result.unranked).toBeDefined();expect(result.unranked!.knownCost).toBeNull();expect(result.unranked!.expectedCost).toBeNull();
 });
 it('does not desecrate again when the requested reveal is already on the starting item',()=>{
  const input=structuredClone(cases[4].input) as PlanInput;input.candidates[0].state.mods.push({...input.targets[0],desecrated:true});const result=optimize(input);expect(result.routes[0].probability).toBe(1);expect(result.routes[0].plan!.steps).toHaveLength(0);expect(result.unranked).toBeUndefined();
 });
 it('searches for the prepared desecration base even when that target was entered last',()=>{
  const input=structuredClone(cases[4].input) as PlanInput,special=input.targets[0],families=new Set(input.data.mods.find(m=>m.id===special.mod)!.family),normal=[];
  for(const side of ['prefix','prefix','prefix','suffix','suffix'] as const){const m=input.data.mods.find(m=>m.section==='normal'&&m.kind===side&&m.tiers[input.variant]?.some(t=>t.ilvl<=86)&&!m.family.some(f=>families.has(f)))!;normal.push({mod:m.id,tier:m.tiers[input.variant].at(-1)!.tier});m.family.forEach(f=>families.add(f));}
  expect(methodSearchTargets(input.data,input.variant,[...normal,special])[0].mod).toBe(special.mod);expect(methodSearchTargets(input.data,input.variant,[...normal,special])).toHaveLength(3);
 });
});
