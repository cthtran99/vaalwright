import type {PlanInput,PlanResult} from './model';
import {compareRoutes} from './ranking';
import {sequenceGroup} from './sequence-cache';
import {comparisonCache} from './comparison-cache';
import {createOptimizerWorker} from './optimizer-worker-client';
export interface OptimizerWorker {onmessage:((event:MessageEvent)=>void)|null;onerror:((event:ErrorEvent)=>void)|null;postMessage:(value:unknown)=>void;terminate:()=>void}
interface Callbacks {message:(message:{type:'progress';done:number;total:number}|{type:'result';result:PlanResult}|{type:'error';message:string})=>void;error:(event:ErrorEvent)=>void}
export function optimizerConcurrency(input:PlanInput,hardware=typeof navigator==='undefined'?2:navigator.hardwareConcurrency){
 const exact=input.objective==='safe'||input.objective==='guaranteed'||input.targets.some(t=>t.rollFloor)||!!input.completion;
 // Six-stat endgame graphs retain more states and traces. Limit simultaneous
 // heaps, not search coverage; queued candidates still run in full.
 const memoryLimit=input.targets.length>=5?2:4;
 return exact?Math.min(input.candidates.length||1,memoryLimit,Math.max(1,Math.floor((hardware||2)/2))):1;
}
export function mergeCandidateResults(input:PlanInput,results:PlanResult[]):PlanResult{
 // Original candidate order is restored before stable sorting, so completion
 // order on different CPU workers cannot change tied recommendations.
 const routes=results.flatMap(r=>r.routes).sort((a,b)=>compareRoutes(a,b,input.objective));
 const unranked=routes.some(r=>r.expectedCost!=null)?undefined:results.flatMap(r=>r.unranked?[r.unranked]:[]).sort((a,b)=>(a.knownCost??Infinity)-(b.knownCost??Infinity))[0];
 return{routes,rejected:results.flatMap(r=>r.rejected),coverage:results[0]?.coverage,complete:false,unranked};
}
export function runOptimizer(input:PlanInput,callbacks:Callbacks,options:{hardware?:number;factory?:()=>OptimizerWorker}={}){
 const cached=comparisonCache.get(input);if(cached){let stopped=false;queueMicrotask(()=>{if(!stopped)callbacks.message({type:'result',result:cached});});return{terminate:()=>{stopped=true;}};}
 const factory=options.factory??createOptimizerWorker,count=optimizerConcurrency(input,options.hardware);
 const workers:OptimizerWorker[]=[],results:PlanResult[]=new Array(input.candidates.length),pending=input.candidates.map((_,i)=>i),groups=input.candidates.map(sequenceGroup),affinity=new WeakMap<OptimizerWorker,string>();let stopped=false,done=0;
 const sessionId=crypto.randomUUID();
 const terminate=()=>{if(stopped)return;stopped=true;for(const worker of workers)worker.terminate();};
 if(count===1){const worker=factory();workers.push(worker);worker.onmessage=event=>{if(stopped)return;if(event.data.type==='result')comparisonCache.put(input,event.data.result);callbacks.message(event.data);if(event.data.type==='error'||event.data.type==='result')terminate();};worker.onerror=event=>{if(stopped)return;terminate();callbacks.error(event);};worker.postMessage(input);return{terminate};}
 function assign(worker:OptimizerWorker){
  if(!pending.length)return;
  const preferred=pending.findIndex(i=>groups[i]===affinity.get(worker)),index=pending.splice(preferred<0?0:preferred,1)[0];affinity.set(worker,groups[index]);
  worker.onmessage=event=>{if(stopped)return;const message=event.data;
   if(message.type==='error'){terminate();callbacks.message(message);return;}
   if(message.type!=='result')return;results[index]=message.result;done++;callbacks.message({type:'progress',done,total:input.candidates.length});
   if(done===input.candidates.length){const result=mergeCandidateResults(input,results);comparisonCache.put(input,result);terminate();callbacks.message({type:'result',result});}else assign(worker);
  };
  worker.postMessage({input:{...input,candidates:[input.candidates[index]]},sessionId});
 }
 for(let n=0;n<count;n++){const worker=factory();workers.push(worker);worker.onerror=event=>{if(stopped)return;terminate();callbacks.error(event);};assign(worker);}
 return{terminate};
}
