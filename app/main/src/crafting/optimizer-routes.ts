import {app,utilityProcess,type UtilityProcess} from 'electron';
import path from 'node:path';
import type {Server,ServerResponse,IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';

// Only the local app can submit calculations. Each renderer worker owns one
// isolated process, reused for its session's exact kernels, then terminated.
export function addOptimizerRoutes(server:Server){
 const children=new Map<string,{child:UtilityProcess;response?:ServerResponse;timer?:NodeJS.Timeout}>(),cancelled=new Map<string,number>();
 const send=(response:ServerResponse,value:unknown,status=200)=>{if(response.destroyed||response.writableEnded)return;response.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});response.end(JSON.stringify(value));};
 function stop(id:string,message='Crafting calculation stopped.'){
  const entry=children.get(id);if(!entry)return;children.delete(id);clearTimeout(entry.timer);entry.child.kill();if(entry.response)send(entry.response,{type:'error',message},503);
 }
 app.on('before-quit',()=>{for(const id of children.keys())stop(id);});server.on('close',()=>{for(const id of children.keys())stop(id);});
 server.on('request',async(request:IncomingMessage,response:ServerResponse)=>{
  if(request.url!=='/workbench/optimizer')return;
  const port=(server.address() as AddressInfo)?.port,origin=request.headers.origin;
  if(request.method!=='POST'||!origin||![`http://127.0.0.1:${port}`,`http://localhost:${port}`].includes(origin)||!request.headers['content-type']?.startsWith('application/json')){send(response,{type:'error',message:'Open this calculation from Vaalwright.'},403);return;}
  try{
   let text='';for await(const chunk of request){text+=chunk.toString();if(Buffer.byteLength(text)>4*1024*1024)throw new Error('This crafting calculation is too large.');}
   const {workerId,packet,release}=JSON.parse(text);if(typeof workerId!=='string'||!/^[a-f0-9-]{36}$/i.test(workerId))throw new Error('Invalid crafting worker.');
   for(const [id,at] of cancelled)if(Date.now()-at>60000)cancelled.delete(id);
   if(release===true){cancelled.set(workerId,Date.now());stop(workerId);send(response,{released:true});return;}
   if(cancelled.has(workerId)||response.destroyed)return send(response,{type:'error',message:'Cancelled calculation.'},409);
   const input=packet?.input??packet;if(!input||!Array.isArray(input.candidates)||!Array.isArray(input.targets)||!input.data)throw new Error('Invalid crafting input.');
   let entry=children.get(workerId);
   if(!entry){
    if(children.size>=4)throw new Error('Too many active crafting workers. Cancel the previous calculation first.');
    const child=utilityProcess.fork(path.join(__dirname,'optimizer.js'),[],{serviceName:'Vaalwright crafting',execArgv:['--max-old-space-size=4096']});
    entry={child};children.set(workerId,entry);
    child.on('message',message=>{
     const current=children.get(workerId);if(!current||!current.response)return;
     const target=current.response;current.response=undefined;send(target,message);
     current.timer=setTimeout(()=>stop(workerId),120000);current.timer.unref();
    });
    child.on('exit',()=>{const current=children.get(workerId);if(!current)return;children.delete(workerId);clearTimeout(current.timer);if(current.response)send(current.response,{type:'error',message:'The crafting process exited. No partial comparison was recommended.'},503);});
    child.on('error',()=>stop(workerId,'The crafting process failed. No partial comparison was recommended.'));
   }
   if(entry.response)throw new Error('This crafting worker is busy.');
   clearTimeout(entry.timer);entry.response=response;
   response.on('close',()=>{if(children.get(workerId)?.response===response)stop(workerId);});
   entry.child.postMessage(packet);
  }catch(error){send(response,{type:'error',message:(error as Error).message},400);}
 });
}
