import {preparationPresent} from '../../src/web/crafting/goals';
import {earlyFractures} from '../../src/web/crafting/fracture-setup';
import {earlyFractures as oldFractures} from './reference/fracture-before-speed';
import {it,expect} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {optimize} from '../../src/web/crafting/engine';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {optimizeSequence as before} from './reference/sequence-before-speed';
import type {PlanInput} from '../../src/web/crafting/model';
function fixture(){const f=JSON.parse(readFileSync('specs/crafting/fixtures/glove-speed-snapshot.json','utf8')),data=JSON.parse(readFileSync('public/crafting/gloves.json','utf8'));const input:PlanInput={...f,data,variant:'str',prices:Object.fromEntries(Object.entries(f.priceValues).map(([n,value])=>[n,{value,source:'Controlled performance replay only',observedAt:Date.now()}])),objective:'safe',allowEstimates:true,trials:100,seed:1,budget:1000};return{f,input};}
it('retains exact costs, odds and state coverage for representative fractured glove inputs',()=>{
 const {f,input}=fixture();input.candidates=input.candidates.filter(c=>f.expected.some((r:any)=>r.candidateId===c.id&&r.states<=450));const started=performance.now(),marks:number[]=[];const result=optimize(input,(done,total)=>{marks.push(performance.now()-started);console.log('Candidate '+done+'/'+total+' at '+((performance.now()-started)/1000).toFixed(2)+'s');}),elapsedMs=performance.now()-started;
 expect(result.routes[0].candidate.id).toBe(f.winnerId);
 for(const candidate of input.candidates){const expected=f.expected.find((r:any)=>r.candidateId===candidate.id),actual=result.routes.find(r=>r.candidate.id===candidate.id);if(!expected){expect(actual,candidate.id).toBeUndefined();continue;}expect(actual,candidate.id).toBeDefined();expect(actual!.expectedCost).toBeCloseTo(expected.expectedCost,7);expect(actual!.probability).toBeCloseTo(expected.p,13);expect(actual!.enumeratedStates).toBe(expected.states);expect(actual!.warnings.some(s=>s.includes('calculation limit'))).toBe(false);}
 writeFileSync('../../reports/optimizer-speed-focused-replay.json',JSON.stringify({mode:'Controlled original-price snapshot; no API requests',elapsedMs,candidateMarksMs:marks,candidates:input.candidates.length,winner:result.routes[0],routes:result.routes.map(r=>({id:r.candidate.id,cost:r.expectedCost,p:r.probability,states:r.enumeratedStates,randomSteps:r.randomSteps}))},null,2));
},180000);
it('matches the old policy, full material ledger and every semantic step for the glove winner',()=>{
 const {f,input}=fixture(),candidate=input.candidates.find(c=>c.id===f.winnerId)!,old=before(input,candidate),updated=optimizeSequence(input,candidate);const canonical=(value:any):any=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,entry])=>[key,key==='mods'&&Array.isArray(entry)?entry.map(canonical).sort((a:any,b:any)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):canonical(entry)])):value;expect(canonical(updated)).toEqual(canonical(old));
},60000);

it('reuses fracture weights without sharing frozen numeric rolls or changing branches',()=>{
 const {input}=fixture(),state={rarity:'Magic' as const,mods:[{mod:'prefix-to-maximum-life',tier:1,values:[149]},{mod:'suffix-to-level-of-all-melee-skills',tier:1,values:[2]}]},cache=new Map();
 const a=earlyFractures(input,state,81,cache),old=oldFractures(input,state,81,new Map());expect(a).toEqual(old);
 const b=structuredClone(state);b.mods[0].values=[155];const reused=earlyFractures(input,b,81,cache),fresh=oldFractures(input,b,81,new Map());expect(cache.size).toBe(1);expect(reused).toEqual(fresh);
 for(const action of reused)for(const edge of action.edges){expect(edge.state.mods.find(r=>r.mod==='prefix-to-maximum-life')!.values).toEqual([155]);for(const step of edge.trace)for(const frame of [step.before,step.after])expect(frame.mods.find(r=>r.mod==='prefix-to-maximum-life')!.values).toEqual([155]);}
},60000);

it('finishes the real 26766-state input beyond the old cap without losing required modifiers',()=>{
 const {input}=fixture(),large=JSON.parse(readFileSync('specs/crafting/fixtures/glove-large-search.json','utf8'));input.candidates=[large.candidate];input.prices=Object.fromEntries(Object.entries(large.priceValues).map(([n,value]:[string,any])=>[n,{value,source:'Fixed large-input regression quote',observedAt:Date.now()}]));
 const original=structuredClone(input.candidates),route=optimize(input).routes[0];expect(input.candidates).toEqual(original);expect(route).toBeDefined();expect(route.enumeratedStates).toBe(26766);expect(route.expectedCost).toBeCloseTo(large.expected.cost,7);expect(route.probability).toBeCloseTo(large.expected.p,13);expect(route.warnings.some(w=>w.includes('calculation limit'))).toBe(false);
 for(const step of route.plan!.steps)for(const target of input.targets)if(preparationPresent(step.before,target,input))expect(preparationPresent(step.after,target,input)).toBe(true);
},180000);
