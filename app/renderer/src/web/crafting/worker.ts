import {optimize,type OptimizationSession} from './engine';
import type {PlanInput} from './model';
let sessionId:string|undefined,session:OptimizationSession={fractures:new Map()};
self.onmessage=(event:MessageEvent<PlanInput|{input:PlanInput;sessionId:string}>)=>{
 try{
  const packet=event.data,input='input' in packet?packet.input:packet;
  const nextSession='input' in packet?packet.sessionId:undefined;
  if(nextSession!==sessionId||nextSession==null){sessionId=nextSession;session={fractures:new Map()};}
  const result=optimize(input,(done,total)=>self.postMessage({type:'progress',done,total}),session);
  self.postMessage({type:'result',result});
 }catch(error){self.postMessage({type:'error',message:(error as Error).message});}
};
