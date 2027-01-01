// The desktop uses an isolated heap; the browser worker uses this same engine.
import {optimize} from '../../../renderer/src/web/crafting/engine.ts';
let sessionId,session={fractures:new Map()};
process.parentPort.on('message',event=>{
 try{
  const packet=event.data,input='input' in packet?packet.input:packet,next='input' in packet?packet.sessionId:undefined;
  if(next!==sessionId||next==null){sessionId=next;session={fractures:new Map()};}
  const result=optimize(input,()=>{},session);
  process.parentPort.postMessage({type:'result',result});
 }catch(error){process.parentPort.postMessage({type:'error',message:error.message});}
});
