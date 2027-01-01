import {it,expect,vi} from 'vitest';
import {completionOutcomes} from '../../src/web/crafting/completion';
import {completionOutcomes as reference} from './reference/completion-before-lazy';
import fixture from './fixtures/glove-speed-snapshot.json';
import data from '../../public/crafting/gloves.json';
import type {PlanInput,ItemState,Candidate} from '../../src/web/crafting/model';

it('retains every terminal cost, probability, material and full guide while deferring unused guide construction',()=>{
 const input={...fixture,data,variant:'str',objective:'safe',allowEstimates:true,prices:Object.fromEntries(Object.entries(fixture.priceValues).map(([n,value])=>[n,{value,observedAt:Date.now(),source:'Regression'}]))} as unknown as PlanInput;
 for(const values of [false,true])for(const quality of [0,20]){
  const state:ItemState={rarity:'Rare',mods:input.targets.map(t=>({mod:t.mod,tier:t.tier,...(t.mod===input.completion!.sanctify!.requiredFracture?{fractured:true}:{}),...(values&&t.rollFloor?{values:[...t.rollFloor]}:{})}))};
  const candidate={...input.candidates[0],state:{...state,armourQuality:quality}} as Candidate;
  const expected=reference(input,state,candidate);expect(expected.length).toBeGreaterThan(0);
  const spy=vi.spyOn(globalThis,'structuredClone');let actual;
  try{actual=completionOutcomes(input,state,candidate);expect(spy).not.toHaveBeenCalled();}finally{spy.mockRestore();}
  expect(JSON.parse(JSON.stringify(actual))).toEqual(JSON.parse(JSON.stringify(expected)));
  for(const option of actual!){expect(option.steps).toBe(option.steps);expect(option.steps.at(-1)?.kind).toBe('sanctify');}
 }
});
