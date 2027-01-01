import type {ClassData,Target} from './model';
import {outcomeOf} from './model';
import {satisfies} from './goals';
export function guaranteedMethods(data:ClassData,variant:string,target:Target){
  const all=[...data.essences,...(data.liquid??[])].filter(e=>e.variants.includes(variant));
  return all.filter(e=>all.filter(other=>other.name===e.name).length===1).filter(e=>{const o=outcomeOf(e,variant);return !!o&&satisfies(o,target,data,variant);});
}
export function methodStartingRarity(data:ClassData,variant:string,target:Target):'magic'|'rare'|undefined{
  if(data.mods.find(m=>m.id===target.mod)?.section==='desecrated')return'rare';
  const methods=guaranteedMethods(data,variant,target);if(!methods.length)return;
  if(methods.every(e=>!e.removes))return'magic';
  if(methods.every(e=>e.removes))return'rare';
}
export function methodSearchTargets(data:ClassData,variant:string,targets:Target[]){
  const priority=(target:Target)=>data.mods.find(m=>m.id===target.mod)?.section==='desecrated'?2:guaranteedMethods(data,variant,target).length?1:0;
  return [...targets].sort((a,b)=>priority(b)-priority(a)).slice(0,3);
}
