import type {PlanInput,ItemState,RolledMod,Target,Mod,Tier} from './model';
import {normalMods,affixCaps} from './model';
import {eligibleTiers} from './pool';
import {preparationPresent,satisfiesPreparation} from './goals';
export interface RollPoolRow {mod:Mod;tier:Tier;targets:Set<Target>;targetMask?:number;protected?:boolean}
export interface RollContext {
 byId:Map<string,Mod>;caps:{prefix:number;suffix:number};
 pool:(floor:number)=>RollPoolRow[];
 accepts:(row:RolledMod,target:Target)=>boolean;
 present:(state:ItemState,target:Target)=>boolean;
 protected:(row:RolledMod)=>boolean;
 append?:(state:ItemState,row:RolledMod)=>ItemState;
 rarePool?:(state:ItemState,floor:number)=>RollPoolRow[];
}
// One immutable calculation snapshot only; never shared across leagues,
// refreshed prices, item levels, changed goals or changed modifier data.
export function createRollContext(input:PlanInput,itemLevel:number,fast?:Pick<RollContext,'accepts'|'present'|'protected'> & Pick<RollContext,'append'>):RollContext{
 const byId=new Map(input.data.mods.map(m=>[m.id,m])),caps=affixCaps(input.data,input.baseName),mods=normalMods(input.data,input.variant),goals=[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])],pools=new Map<number,RollPoolRow[]>();
 const accepts=fast?.accepts??((row,target)=>satisfiesPreparation(row,target,input)),present=fast?.present??((state,target)=>preparationPresent(state,target,input));
 const protectedRow=fast?.protected??(row=>goals.some(t=>present({rarity:'Rare',mods:[row]},t)));
 const familyNumbers=new Map([...new Set(input.data.mods.flatMap(m=>m.family))].map((f,i)=>[f,i])),bits=new Map<string,{lo:number;hi:number}>(),available=new Map<string,RollPoolRow[]>();
 if(familyNumbers.size<=64)for(const mod of input.data.mods){let lo=0,hi=0;for(const family of mod.family){const n=familyNumbers.get(family)!;if(n<32)lo|=1<<n;else hi|=1<<(n-32);}bits.set(mod.id,{lo,hi});}
 const context:RollContext={byId,caps,accepts,present,append:fast?.append,protected:protectedRow,pool(floor){let rows=pools.get(floor);if(!rows){rows=mods.flatMap(mod=>eligibleTiers(mod,input.variant,itemLevel,floor).map(tier=>{const row={mod:mod.id,tier:tier.tier},targets=new Set(input.targets.filter(t=>accepts(row,t))),targetMask=input.targets.reduce((mask,t,i)=>mask|(targets.has(t)?1<<i:0),0);return{mod,tier,targets,targetMask,protected:protectedRow(row)};}));pools.set(floor,rows);}return rows;}};
 if(bits.size===byId.size)context.rarePool=(state,floor)=>{
   let lo=0,hi=0;const counts={prefix:0,suffix:0};for(const row of state.mods){const b=bits.get(row.mod)!;lo|=b.lo;hi|=b.hi;counts[byId.get(row.mod)!.kind]++;}
   const key=[floor,lo,hi,counts.prefix,counts.suffix].join(':');let rows=available.get(key);if(!rows){rows=context.pool(floor).filter(e=>{const b=bits.get(e.mod.id)!;return counts[e.mod.kind]<caps[e.mod.kind]&&!(b.lo&lo)&&!(b.hi&hi);});if(available.size>=8192)available.clear();available.set(key,rows);}return rows;
 };
 return context;
}
