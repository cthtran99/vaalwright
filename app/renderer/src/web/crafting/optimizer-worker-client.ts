import type {OptimizerWorker} from './optimizer-runner';

export class DesktopOptimizerWorker implements OptimizerWorker {
 onmessage:OptimizerWorker['onmessage']=null;onerror:OptimizerWorker['onerror']=null;
 private readonly workerId=crypto.randomUUID();private controller?:AbortController;private stopped=false;
 postMessage(packet:unknown){
  if(this.stopped)return;const controller=new AbortController();this.controller=controller;
  void fetch('/workbench/optimizer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workerId:this.workerId,packet}),signal:controller.signal}).then(async response=>{
   const message=await response.json();if(this.stopped||controller!==this.controller)return;
   if(!response.ok&&message.type!=='error')throw new Error(message.error??'Crafting calculation failed.');
   this.onmessage?.({data:message} as MessageEvent);
  }).catch(error=>{if(!this.stopped&&controller===this.controller)this.onerror?.({message:error.message} as ErrorEvent);});
 }
 terminate(){if(this.stopped)return;this.stopped=true;this.controller?.abort();void fetch('/workbench/optimizer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({workerId:this.workerId,release:true}),keepalive:true}).catch(()=>{});}
}
export function createOptimizerWorker():OptimizerWorker{
 return typeof window!=='undefined'&&navigator.userAgent.includes('Electron/')?new DesktopOptimizerWorker():new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
}
