import type {ClassData,ItemState,Mod} from './model';
import {outcomeOf} from './model';

// Craft of Exile simulator assumptions, not measured game probabilities.
// Higher-quality consumption extrapolates the reviewed 20% jewellery samples.
// Refined jewel catalysts remain outside this jewellery model.
export const catalysts = [
  {name:'Flesh Catalyst',type:'life',tags:['life']},
  {name:'Neural Catalyst',type:'mana',tags:['mana']},
  {name:'Carapace Catalyst',type:'defence',tags:['defences','defence','armour','evasion','energy_shield']},
  {name:"Uul-Netol's Catalyst",type:'physical',tags:['physical']},
  {name:"Xoph's Catalyst",type:'fire',tags:['fire']},
  {name:"Tul's Catalyst",type:'cold',tags:['cold']},
  {name:"Esh's Catalyst",type:'lightning',tags:['lightning']},
  {name:"Chayula's Catalyst",type:'chaos',tags:['chaos']},
  {name:'Reaver Catalyst',type:'attack',tags:['attack']},
  {name:'Sibilant Catalyst',type:'caster',tags:['caster']},
  {name:'Skittering Catalyst',type:'speed',tags:['speed']},
  {name:'Adaptive Catalyst',type:'attribute',tags:['attribute']},
  {name:'Necrotic Catalyst',type:'minion',tags:['minion']},
];
export const favours=(mod:Mod,catalyst:typeof catalysts[number])=>!!mod.tags?.some(tag=>catalyst.tags.includes(tag));
export function catalystsForQuality(itemLevel:number,quality:number,existing=0){
  // Expected uses recorded in the CoE simulator. Round UP to the next sampled
  // item level; do not import PoE1 rarity-based catalyst consumption.
  const samples=[[1,1],[20,2],[40,3],[60,7],[75,10],[82,16.8],[100,16.9]];
  const uses=samples.find(([level])=>level>=itemLevel)?.[1]??16.9;
  return uses*Math.max(0,quality-Math.min(quality,existing))/20;
}
export const catalystsFor20=(itemLevel:number,existing=0)=>catalystsForQuality(itemLevel,20,existing);
export function catalystMultiplier(quality:number){
  return 1+.2*Math.min(20,quality)+.12*Math.max(0,quality-20);
}
export function catalystModelNote(quality:number){
  return `Estimate: Craft of Exile model. Apply catalysts until ${quality}% quality, activate the listed omens, then use the Exalted Orb. Matching tags receive ${catalystMultiplier(quality).toLocaleString(undefined,{maximumFractionDigits:2})}× weight. Catalyst quantities are average consumption by item level; higher-quality and partial refills are extrapolated. All quality is spent on a hit or miss.`;
}
function qualityBonus(lines:string[],values:number[][]){
  return lines.reduce((sum,line,i)=>/^\+#% to Maximum Quality$/i.test(line)&&values[i]?.length?sum+Math.min(...values[i]):sum,0);
}
export function maxCatalystQuality(data:ClassData,variant:string,baseName:string,state:ItemState){
  if(!['Rings','Amulets'].includes(data.class))return 0;
  const base=data.bases.find(b=>b.name===baseName),native=(base?.implicits??[]).reduce((sum,i)=>sum+qualityBonus(i.lines,i.values),0);
  const explicit=state.mods.reduce((sum,row)=>{const mod=data.mods.find(m=>m.id===row.mod),tier=mod?.tiers[variant]?.find(t=>t.tier===row.tier);return sum+(mod&&tier?qualityBonus(mod.lines,tier.values):0);},0);
  return Math.min(50,20+native+explicit);
}
export function breachEssence(data:ClassData,variant:string){
  if(!['Rings','Amulets'].includes(data.class))return;
  const entries=data.essences.filter(e=>e.name==='Essence of the Breach'&&e.variants.includes(variant));
  if(entries.length!==1)return;
  const essence=entries[0],outcome=outcomeOf(essence,variant),mod=data.mods.find(m=>m.id===outcome?.mod),tier=mod?.tiers[variant]?.find(t=>t.tier===outcome?.tier);
  if(!outcome||!mod||!tier||qualityBonus(mod.lines,tier.values)!==20||!essence.removes)return;
  return {essence,outcome,mod};
}
export function catalystQualityLevels(cap:number,existing=0){
  // Formula and estimated spend are linear between 0 / 20 / current / cap.
  // Endpoints suffice for the cost optimum in each of those segments.
  return [...new Set([Math.min(20,cap),cap,...(existing>0&&existing<=cap?[existing]:[])])].filter(q=>q>0&&q>=existing).sort((a,b)=>a-b);
}

export function catalystType(raw:string){
  const value=raw.toLowerCase().replace(/_catalyst$/, '').replace(/ modifiers?$/, '');
  if(['defences','armour','evasion','energy shield'].includes(value))return 'defence';
  return catalysts.some(c=>c.type===value)?value:undefined;
}
