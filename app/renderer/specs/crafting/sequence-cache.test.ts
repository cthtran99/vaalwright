import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {optimizeSequence,type SequenceSession} from '../../src/web/crafting/sequence';
import {sequenceGroup} from '../../src/web/crafting/sequence-cache';
import type {PlanInput} from '../../src/web/crafting/model';
function fixture(){const f=JSON.parse(readFileSync('specs/crafting/fixtures/glove-speed-snapshot.json','utf8'));return{...f,data:JSON.parse(readFileSync('public/crafting/gloves.json','utf8')),variant:'str',candidates:f.candidates.filter((c:any)=>c.id===f.winnerId),prices:Object.fromEntries(Object.entries(f.priceValues).map(([n,value])=>[n,{value,source:'Fixed cache regression quote',observedAt:Date.now()}])),objective:'safe',allowEstimates:true,trials:100,seed:1,budget:1000} as PlanInput;}
it('shares only affix work while retaining each starting price, full ledger and exact steps',()=>{
 const input=fixture(),session:SequenceSession={},a=input.candidates[0];
 optimizeSequence(input,a,false,undefined,session);const cached=session.cache;
 const b={...a,id:'second-seed',price:a.price+7},shared=optimizeSequence(input,b,false,undefined,session),fresh=optimizeSequence(input,b);
 expect(session.cache).toBe(cached);expect(shared).toEqual(fresh);
},60000);
it('invalidates reusable actions for changed prices and estimates, and recalculates each item’s preparation',()=>{
 const input=fixture(),session:SequenceSession={},a=input.candidates[0];optimizeSequence(input,a,false,undefined,session);let previous=session.cache;
 input.prices['Omen of Light']={...input.prices['Omen of Light']!,value:500};expect(optimizeSequence(input,a,false,undefined,session)).toEqual(optimizeSequence(input,a));expect(session.cache).not.toBe(previous);previous=session.cache;
 const changed={...a,state:{...a.state,armourQuality:20,augmentSockets:1,augments:['Rune of Renown']}};expect(sequenceGroup(a)).toBe(sequenceGroup(changed));expect(optimizeSequence(input,changed,false,undefined,session)).toEqual(optimizeSequence(input,changed));
 expect(session.cache).toBe(previous);input.allowEstimates=false;expect(optimizeSequence(input,a,false,undefined,session)).toEqual(optimizeSequence(input,a));expect(session.cache).not.toBe(previous);
},60000);
it('keeps frozen values and flags distinct when shared states are interned',()=>{
 const input=fixture(),session:SequenceSession={},a=input.candidates[0];optimizeSequence(input,a,false,undefined,session);
 const b=structuredClone(a);b.id='other-frozen-roll';const frozen=b.state.mods.find(r=>r.fractured)!;frozen.values=frozen.values!.map(n=>n-1);
 expect(optimizeSequence(input,b,false,undefined,session)).toEqual(optimizeSequence(input,b));
},60000);
it('uses the same exact family exclusions when a class needs more than 64 family bits',()=>{
 const input=fixture(),candidate=input.candidates[0],expected=optimizeSequence(input,candidate)!;
 for(let n=0;n<70;n++)input.data.mods.unshift({id:'unused-'+n,section:'unused',kind:'prefix',family:['unused-family-'+n],lines:['Unused'],tiers:{str:[{tier:1,name:'unused',ilvl:1,weight:1,weightSource:'poe2db',values:[[1,1]]}]}});
 const actual=optimizeSequence(input,candidate)!;expect(actual.expectedCost).toBe(expected.expectedCost);expect(actual.probability).toBe(expected.probability);expect(actual.materials).toEqual(expected.materials);expect(actual.plan).toEqual(expected.plan);
},60000);
