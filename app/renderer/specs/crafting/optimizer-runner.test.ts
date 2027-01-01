import {describe,it,expect} from 'vitest';
import {runOptimizer,optimizerConcurrency,type OptimizerWorker} from '../../src/web/crafting/optimizer-runner';
import type {PlanInput,PlanResult} from '../../src/web/crafting/model';
class FakeWorker implements OptimizerWorker {onmessage:OptimizerWorker['onmessage']=null;onerror:OptimizerWorker['onerror']=null;sent:any[]=[];terminated=false;postMessage(value:unknown){this.sent.push(value);}terminate(){this.terminated=true;}finish(){const p=this.sent.at(-1),c=p.input.candidates[0];this.onmessage?.({data:{type:'result',result:{routes:[{candidate:c,expectedCost:10,probability:1}],rejected:[],coverage:[],complete:false}}} as MessageEvent);}}
function input(){return{objective:'safe',targets:[{mod:'life',tier:1}],candidates:Array.from({length:7},(_,i)=>({id:String(i)}))} as PlanInput;}
describe('complete candidate worker scheduling',()=>{
 it('evaluates every candidate once and keeps original tie ordering after out-of-order finishes',()=>{
  const workers:FakeWorker[]=[],events:any[]=[];runOptimizer(input(),{message:m=>events.push(m),error:e=>{throw e;}},{hardware:8,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});
  expect(workers).toHaveLength(4);workers[2].finish();workers[0].finish();workers[2].finish();workers[1].finish();workers[3].finish();workers[0].finish();workers[2].finish();
  expect(workers.flatMap(w=>w.sent.map(m=>m.input.candidates[0].id)).sort()).toEqual(['0','1','2','3','4','5','6']);expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['0','1','2','3','4','5','6']);expect(workers.every(w=>w.terminated)).toBe(true);
  expect(new Set(workers.flatMap(w=>w.sent.map(m=>m.sessionId))).size).toBe(1);
 });
 it('cancels all active workers without scheduling or accepting obsolete results',()=>{
  const workers:FakeWorker[]=[],events:any[]=[];const run=runOptimizer(input(),{message:m=>events.push(m),error:()=>{}},{hardware:8,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});run.terminate();workers.forEach(w=>w.finish());expect(workers.every(w=>w.terminated&&w.sent.length===1)).toBe(true);expect(events).toEqual([]);
 });
 it('keeps seeded simulation jobs together and leaves CPU headroom',()=>{
  const value=input();value.objective='cost';expect(optimizerConcurrency(value,16)).toBe(1);expect(optimizerConcurrency({...value,objective:'safe'},4)).toBe(2);expect(optimizerConcurrency({...value,objective:'safe'},16)).toBe(4);expect(optimizerConcurrency({...value,objective:'safe',targets:Array.from({length:6},(_,i)=>({mod:String(i),tier:1}))},16)).toBe(2);
  const workers:FakeWorker[]=[];runOptimizer(value,{message:()=>{},error:()=>{}},{hardware:16,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});expect(workers).toHaveLength(1);expect(workers[0].sent[0]).toBe(value);
 });
 it('stops the whole calculation on worker failure instead of silently omitting candidates',()=>{
  const workers:FakeWorker[]=[],errors:ErrorEvent[]=[];runOptimizer(input(),{message:()=>{},error:e=>errors.push(e)},{hardware:8,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});workers[0].onerror?.({message:'worker failed'} as ErrorEvent);expect(errors).toHaveLength(1);expect(workers.every(w=>w.terminated)).toBe(true);
 });
});
