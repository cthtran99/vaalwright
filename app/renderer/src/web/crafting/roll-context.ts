import type {PlanInput,ItemState,RolledMod,Target,Mod,Tier} from './model';
import {normalMods,affixCaps} from './model';
import {eligibleTiers} from './pool';
import {preparationPresent,satisfiesPreparation} from './goals';
export interface RollPoolRow {mod:Mod;tier:Tier;targets:Set<Target>}
export interface RollContext {
 byId:Map<string,Mod>;caps:{prefix:number;suffix:number};
 pool:(floor:number)=>RollPoolRow[];
 accepts:(row:RolledMod,target:Target)=>boolean;
 present:(state:ItemState,target:Target)=>boolean;
 protected:(row:RolledMod)=>boolean;
 append?:(state:ItemState,row:RolledMod)=>ItemState;
}
// One immutable calculation snapshot only; never shared across leagues,
// refreshed prices, item levels, changed goals or changed modifier data.
export function createRollContext(input:PlanInput,itemLevel:number,fast?:Pick<RollContext,'accepts'|'present'|'protected'> & Pick<RollContext,'append'>):RollContext{
 const byId=new Map(input.data.mods.map(m=>[m.id,m])),caps=affixCaps(input.data,input.baseName),mods=normalMods(input.data,input.variant),goals=[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])],pools=new Map<number,RollPoolRow[]>();
 const accepts=fast?.accepts??((row,target)=>satisfiesPreparation(row,target,input)),present=fast?.present??((state,target)=>preparationPresent(state,target,input));
 return{byId,caps,accepts,present,append:fast?.append,protected:fast?.protected??(row=>goals.some(t=>present({rarity:'Rare',mods:[row]},t))),pool(floor){let rows=pools.get(floor);if(!rows){rows=mods.flatMap(mod=>eligibleTiers(mod,input.variant,itemLevel,floor).map(tier=>({mod,tier,targets:new Set(input.targets.filter(t=>accepts({mod:mod.id,tier:tier.tier},t)))})));pools.set(floor,rows);}return rows;}};
}
