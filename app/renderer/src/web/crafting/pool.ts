import type {Mod,Tier} from './model';
export function eligibleTiers(mod:Mod,variant:string,itemLevel:number,floor:number):Tier[]{
  if(itemLevel<floor)return[];
  const available=(mod.tiers[variant]??[]).filter(t=>t.ilvl<=itemLevel),filtered=available.filter(t=>t.ilvl>=floor);
  if(filtered.length||!available.length)return filtered;
  const highest=Math.max(...available.map(t=>t.ilvl));return available.filter(t=>t.ilvl===highest);
}
