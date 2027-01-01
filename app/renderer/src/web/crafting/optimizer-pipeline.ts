import {optimizerConcurrency,mergeCandidateResults,type OptimizerWorker} from './optimizer-runner';
import {sequenceGroup} from './sequence-cache';
import {comparisonCache} from './comparison-cache';
import {createOptimizerWorker} from './optimizer-worker-client';
import type {Candidate,PlanInput,PlanResult} from './model';
type Message={type:'progress';done:number;total:number}|{type:'result';result:PlanResult}|{type:'error';message:string};
interface Task {candidate:Candidate;promise:Promise<PlanResult>;resolve:(result:PlanResult)=>void;reject:(error:Error)=>void;settled:boolean}
const mathKey=(input:PlanInput)=>{const {candidates,...common}=input;return JSON.stringify(common);};
const candidateKey=(candidate:Candidate)=>{const {observedAt,url,...math}=candidate;return JSON.stringify(math);};
// This pool belongs to one price comparison. Pure computation overlaps the
// existing sequential market queue; it never performs any network requests.
export function createOptimizerPipeline(options:{hardware?:number;factory?:()=>OptimizerWorker}={}){
 const factory=options.factory??createOptimizerWorker;
 const workers:OptimizerWorker[]=[],jobs=new Map<string,Task>(),pending:Task[]=[],active=new Map<OptimizerWorker,Task>(),affinity=new WeakMap<OptimizerWorker,string>(),fracturedWorkers=new WeakSet<OptimizerWorker>();
 const hardware=options.hardware??(typeof navigator==='undefined'?2:navigator.hardwareConcurrency);
 const smaller=(task:Task)=>task.candidate.state.mods.length>=4&&task.candidate.state.mods.some(row=>row.fractured);
 const sessionId=crypto.randomUUID();let base:PlanInput|undefined,key='',capacity=0,stopped=false,finalizing=false,failure:Error|undefined;
 const runnable=(task:Task)=>{
  const required=base?.completion?.sanctify?.requiredFracture;
  // During pricing, generic partials often leave the diversified selection
  // once fracture-specific searches arrive. Defer, never exclude, that work.
  // Finalization releases every remaining candidate regardless of its mods.
  return finalizing||!required||task.candidate.kind!=='partial'||task.candidate.state.mods.some(row=>row.fractured||row.mod===required);
 };
 const terminate=()=>{if(stopped)return;stopped=true;for(const worker of workers)worker.terminate();const error=new DOMException('Cancelled','AbortError');for(const task of jobs.values())if(!task.settled){task.settled=true;task.reject(error);}pending.length=0;active.clear();};
 function fail(error:Error){failure=error;for(const task of jobs.values())if(!task.settled){task.settled=true;task.reject(error);}terminate();}
 function discardQueued(wanted:Set<string>){
  for(let i=pending.length-1;i>=0;i--){const task=pending[i],id=candidateKey(task.candidate);if(wanted.has(id))continue;pending.splice(i,1);jobs.delete(id);task.settled=true;task.reject(new DOMException('Provisional item was not selected','AbortError'));}
 }
 function retireUnselected(wanted:Set<string>){
  for(const [worker,task] of active){if(wanted.has(candidateKey(task.candidate)))continue;active.delete(worker);jobs.delete(candidateKey(task.candidate));task.settled=true;task.reject(new DOMException('Provisional item was not selected','AbortError'));worker.onmessage=null;worker.onerror=null;worker.terminate();workers.splice(workers.indexOf(worker),1);}
 }
 function dispatch(worker:OptimizerWorker){
  if(stopped||active.has(worker)||!pending.length)return;
  const fractured=fracturedWorkers.has(worker),heavyWaiting=!fractured&&workers.some(w=>fracturedWorkers.has(w))&&pending.some(task=>runnable(task)&&!smaller(task));
  const eligible=(task:Task)=>runnable(task)&&(fractured?smaller(task):!heavyWaiting||!smaller(task));
  const preferred=pending.findIndex(t=>eligible(t)&&sequenceGroup(t.candidate)===affinity.get(worker)),index=preferred<0?pending.findIndex(eligible):preferred;if(index<0)return;
  const task=pending.splice(index,1)[0];active.set(worker,task);affinity.set(worker,sequenceGroup(task.candidate));
  worker.postMessage({input:{...base!,candidates:[task.candidate]},sessionId});
 }
 function addWorker(fractured=false){
  const worker=factory();workers.push(worker);if(fractured)fracturedWorkers.add(worker);worker.onerror=e=>fail(new Error(e.message||'Crafting worker failed.'));worker.onmessage=e=>{
   if(stopped)return;const message=e.data;if(message.type==='progress')return;
   const task=active.get(worker);if(!task)return;
   if(message.type==='error'){fail(new Error(message.message));return;}
   if(message.type==='result'){active.delete(worker);task.settled=true;task.resolve(message.result);pump();}
  };dispatch(worker);
 }
 function pump(){
  for(const worker of workers)dispatch(worker);
  while(!stopped&&pending.length&&workers.filter(w=>!fracturedWorkers.has(w)).length<capacity)addWorker();
  // A fractured, occupied item cannot enter the large early-fracture fill
  // kernels. On machines with enough CPU, give these items one separate lane;
  // it must never take an unfractured job or raise the two large-heap limit.
  if(!stopped&&capacity===2&&base!.targets.length>=5&&hardware>=8&&pending.some(smaller)&&!workers.some(w=>fracturedWorkers.has(w)))addWorker(true);
 }
 function prepare(input:PlanInput){
  if(stopped||!input.candidates.length)return false;
  if(comparisonCache.get(input))return true;
  const exact=input.objective==='safe'||input.objective==='guaranteed'||input.targets.some(t=>t.rollFloor)||!!input.completion;if(!exact)return false;
  const next=mathKey(input);if(base&&next!==key)return false;
  if(!base){base=JSON.parse(JSON.stringify({...input,candidates:[]}));key=next;capacity=optimizerConcurrency({...input,candidates:Array.from({length:4},()=>input.candidates[0])},options.hardware);}
  const wanted=new Set(input.candidates.map(candidateKey));
  discardQueued(wanted);retireUnselected(wanted);
  for(const original of input.candidates){const id=candidateKey(original);if(jobs.has(id))continue;const candidate=JSON.parse(JSON.stringify(original));let resolve!:Task['resolve'],reject!:Task['reject'];const promise=new Promise<PlanResult>((r,j)=>{resolve=r;reject=j;});void promise.catch(()=>{});const task={candidate,promise,resolve,reject,settled:false};jobs.set(id,task);pending.push(task);}
  pump();return true;
 }
 function finish(input:PlanInput,callback:(message:Message)=>void){
  if(stopped)return false;
  const cached=comparisonCache.get(input);if(cached){callback({type:'result',result:cached});terminate();return true;}
  // An unselected speculative item may fail. Let the ordinary full run decide
  // the final candidate set rather than failing an otherwise valid comparison.
  if(failure)return false;
  if(base&&mathKey(input)!==key)return false;
  finalizing=true;
  const wanted=new Set(input.candidates.map(candidateKey));
  discardQueued(wanted);
  // Only stop speculative jobs absent from the final market selection. Every
  // final starting item, price, crafting action and protection rule is retained.
  retireUnselected(wanted);
  if(!prepare(input))return false;
  let done=0;
  void Promise.all(input.candidates.map(candidate=>jobs.get(candidateKey(candidate))!.promise.then(result=>{
   if(!stopped)callback({type:'progress',done:++done,total:input.candidates.length});
   return{...result,routes:result.routes.map(route=>({...route,candidate})),unranked:result.unranked?{...result.unranked,candidate}:undefined};
  }))).then(results=>{if(stopped)return;const result=mergeCandidateResults(input,results);comparisonCache.put(input,result);callback({type:'result',result});terminate();}).catch(error=>{if(failure)callback({type:'error',message:failure.message});else if(!stopped)callback({type:'error',message:error.message});terminate();});
  return true;
 }
 return{prepare,finish,terminate};
}
