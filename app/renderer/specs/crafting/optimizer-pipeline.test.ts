import {it,expect} from 'vitest';
import {createOptimizerPipeline} from '../../src/web/crafting/optimizer-pipeline';
import type {OptimizerWorker} from '../../src/web/crafting/optimizer-runner';
import type {PlanInput} from '../../src/web/crafting/model';
class FakeWorker implements OptimizerWorker {onmessage:OptimizerWorker['onmessage']=null;onerror:OptimizerWorker['onerror']=null;sent:any[]=[];terminated=false;postMessage(v:any){this.sent.push(v);}terminate(){this.terminated=true;}finish(){const c=this.sent.at(-1).input.candidates[0];this.onmessage?.({data:{type:'result',result:{routes:[{candidate:c,expectedCost:c.price+5,probability:1,materials:[],plan:{steps:[]}}],rejected:[],coverage:[],complete:false}}} as MessageEvent);}}
const candidate=(id:string,price=1)=>({id,label:id,kind:'scratch',price,itemLevel:82,state:{rarity:'Normal',mods:[]}});
const input=(...candidates:any[])=>({objective:'safe',targets:[{mod:'life',tier:1}],candidates,prices:{currency:{value:1,observedAt:100,source:'Test'}}} as unknown as PlanInput);
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
function setup(){const workers:FakeWorker[]=[],events:any[]=[],run=createOptimizerPipeline({hardware:4,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});return{workers,events,run};}
it('overlaps computation but publishes only after every final starting item completes',async()=>{
 const {workers,events,run}=setup(),a=candidate('a'),b=candidate('b');run.prepare(input(a));workers[0].finish();await flush();expect(events).toEqual([]);
 run.prepare(input(a,b));expect(workers.flatMap(w=>w.sent).filter(p=>p.input.candidates[0].id==='a')).toHaveLength(1);
 expect(run.finish(input(a,b),m=>events.push(m))).toBe(true);await flush();expect(events.some(m=>m.type==='result')).toBe(false);workers.find(w=>w.sent.at(-1).input.candidates[0].id==='b')!.finish();await flush();expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['a','b']);expect(workers.every(w=>w.terminated)).toBe(true);
});
it('recalculates changed listing prices and carries the refreshed quote timestamp into results',async()=>{
 const {workers,events,run}=setup(),a=candidate('a');run.prepare(input(a));workers[0].finish();await flush();const refreshed={...a,price:9,observedAt:200,url:'current'};run.finish(input(refreshed),m=>events.push(m));workers[0].finish();await flush();expect(events.at(-1).result.routes[0].expectedCost).toBe(14);expect(events.at(-1).result.routes[0].candidate).toEqual(refreshed);
});
it('rejects a different economic snapshot and leaves seeded simulation to its original runner',()=>{
 const {run,workers}=setup(),a=candidate('a');run.prepare(input(a));const changed=input(a);changed.prices.currency!.value=2;expect(run.finish(changed,()=>{})).toBe(false);run.terminate();expect(workers.every(w=>w.terminated)).toBe(true);expect(createOptimizerPipeline().prepare({...input(a),objective:'cost'})).toBe(false);
});
it('cancels all active work without displaying late results',async()=>{
 const {run,workers,events}=setup();run.prepare(input(candidate('a'),candidate('b')));run.finish(input(candidate('a'),candidate('b')),m=>events.push(m));run.terminate();workers.forEach(w=>w.finish());await flush();expect(events).toEqual([]);expect(workers.every(w=>w.terminated)).toBe(true);
});
it('falls back to a full final comparison if speculative work fails',()=>{
 const {run,workers}=setup();run.prepare(input(candidate('obsolete')));workers[0].onerror?.({message:'Speculative worker failed'} as ErrorEvent);expect(run.finish(input(candidate('actual')),()=>{})).toBe(false);expect(workers.every(w=>w.terminated)).toBe(true);
});
it('retires only unselected speculative work and computes every final candidate',async()=>{
 const {run,workers,events}=setup(),a=candidate('a'),obsolete=candidate('obsolete'),queued=candidate('queued'),c=candidate('c');run.prepare(input(a,obsolete,queued));
 const old=workers.find(w=>w.sent[0].input.candidates[0].id==='obsolete')!;expect(run.finish(input(a,c),m=>events.push(m))).toBe(true);expect(old.terminated).toBe(true);expect(workers.flatMap(w=>w.sent).some(p=>p.input.candidates[0].id==='queued')).toBe(false);
 for(const worker of workers)if(!worker.terminated)worker.finish();await flush();expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['a','c']);expect(workers.every(w=>w.terminated)).toBe(true);
});
it('can schedule a provisionally dropped item again if it belongs to the final selection',async()=>{
 const {run,workers,events}=setup(),a=candidate('a'),b=candidate('b'),c=candidate('c');run.prepare(input(a,b,c));run.prepare(input(a,b));run.finish(input(a,b,c),m=>events.push(m));
 for(const w of workers)w.finish();await flush();const active=workers.find(w=>w.sent.at(-1).input.candidates[0].id==='c')!;active.finish();await flush();expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['a','b','c']);
});
it('releases CPU from obsolete active items during pricing and recomputes a returning final item',async()=>{
 const {run,workers,events}=setup(),a=candidate('a'),b=candidate('b'),c=candidate('c');run.prepare(input(a,b));
 const obsolete=workers.find(w=>w.sent.at(-1).input.candidates[0].id==='b')!;
 run.prepare(input(a,c));expect(obsolete.terminated).toBe(true);expect(workers.some(w=>!w.terminated&&w.sent.at(-1).input.candidates[0].id==='c')).toBe(true);
 run.finish(input(a,b,c),m=>events.push(m));
 for(const w of workers)if(!w.terminated)w.finish();await flush();
 const returning=workers.find(w=>!w.terminated&&w.sent.at(-1).input.candidates[0].id==='b')!;returning.finish();await flush();
 expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['a','b','c']);
});
it('uses one occupied-fractured lane without running a third large job or omitting a queued item',async()=>{
 const workers:FakeWorker[]=[],events:any[]=[],run=createOptimizerPipeline({hardware:8,factory:()=>{const w=new FakeWorker();workers.push(w);return w;}});
 const a=candidate('large-a'),b=candidate('large-b'),c=candidate('large-c'),small={...candidate('fractured'),state:{rarity:'Rare',mods:[{mod:'held',tier:1,fractured:true},...['a','b','c'].map(mod=>({mod,tier:1}))]}};
 const args={...input(a,b,c,small),targets:Array.from({length:6},(_,i)=>({mod:'target'+i,tier:1}))};run.prepare(args);expect(workers).toHaveLength(3);expect(workers[2].sent[0].input.candidates[0].id).toBe('fractured');
 run.finish(args,m=>events.push(m));workers[2].finish();expect(workers[2].sent).toHaveLength(1);
 workers[0].finish();workers[1].finish();await flush();expect(events.some(m=>m.type==='result')).toBe(false);workers[0].finish();await flush();
 expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['large-a','large-b','large-c','fractured']);expect(workers.every(w=>w.terminated)).toBe(true);
});
it('defers generic partial speculation but includes it in the complete final comparison',async()=>{
 const {run,workers,events}=setup(),generic={...candidate('generic'),kind:'partial'},base=candidate('base'),seed={...candidate('seed'),kind:'partial',state:{rarity:'Magic',mods:[{mod:'held',tier:1}]}};
 const args={...input(generic,base,seed),completion:{sanctify:{requiredFracture:'held'}}} as unknown as PlanInput;
 run.prepare(args);expect(workers.flatMap(w=>w.sent).map(p=>p.input.candidates[0].id)).toEqual(['base','seed']);
 run.finish(args,m=>events.push(m));workers[0].finish();workers[1].finish();await flush();expect(events.some(m=>m.type==='result')).toBe(false);
 expect(workers[0].sent.at(-1).input.candidates[0].id).toBe('generic');workers[0].finish();await flush();
 expect(events.at(-1).result.routes.map((r:any)=>r.candidate.id)).toEqual(['generic','base','seed']);expect(workers.every(w=>w.terminated)).toBe(true);
});
