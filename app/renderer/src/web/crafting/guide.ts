import type {Candidate,ClassData,Recipe,Target} from './model';
import {outcomeOf} from './model';
import {boneNames} from './methods';
import {validatePlan} from './engine';
export interface CraftStep {title:string;materials:string[];action:string;check:string;onMiss?:string;when?:string}
export interface CraftGuide {title:string;targets:string[];steps:CraftStep[];warning?:string}
export function targetDescription(data:ClassData,variant:string,target:Target){
  const mod=data.mods.find(m=>m.id===target.mod),tier=mod?.tiers[variant]?.find(t=>t.tier===target.tier);
  let n=0;const text=mod?.lines.map(line=>line.replace(/#/g,()=>{const values=tier?.values[n++]??[];return values.length?[...new Set(values)].join('–'):'#';})).join(' / ')??target.mod;
  return `${target.exactTier?'Preparation: exactly T'+target.tier:'T'+target.tier+' or better'}: ${text}`+(target.rollFloor?' · numerical minimum '+target.rollFloor.join(' to '):'');
}
export function buildGuide(args:{data:ClassData;variant:string;baseName:string;itemLevel:number;targets:Target[];recipe:Recipe;candidate?:Candidate}):CraftGuide{
  const {data,variant,baseName,itemLevel,targets,recipe,candidate}=args,steps:CraftStep[]=[];
  const labels=targets.map(t=>targetDescription(data,variant,t));
  try{validatePlan({...args,candidates:[],prices:{},trials:100,budget:0,seed:1,allowEstimates:true});}
  catch(e){return{title:'Change the target before crafting',targets:labels,steps:[],warning:(e as Error).message};}
  const has=(t:Target)=>candidate?.state.mods.some(r=>r.mod===t.mod&&r.tier<=t.tier);
  const checkpoint='After this step, compare the item with the target list below. Stop as soon as every target is present at its required tier.';
  const restart='If a lower-tier modifier blocks a required family, or too few slots remain, abandon this attempt and start with another base. This policy does not repair blocked items.';
  const add=(step:CraftStep)=>steps.push(step);
  add({title:candidate?.kind==='owned'?'Start with your item':'Get the starting item',materials:[baseName],action:candidate?`Use ${candidate.label} (item level ${candidate.itemLevel}). Its starting price is ${candidate.price.toLocaleString(undefined,{maximumFractionDigits:4})} divine.`:`Buy an uncorrupted, unmirrored ${baseName}, item level ${itemLevel} or higher. Use a Normal base for these instructions.`,check:candidate?'Keep its existing modifiers and fractures; do not treat occupied slots as empty.':'Check the base name, level and affix limits before buying. If no base price is listed, enter a real quote to calculate the total.'});
  if(candidate&&targets.every(has)){
    add({title:'The item already meets this goal',materials:[],action:'No crafting currency is needed for the selected modifiers.',check:'Change the target tiers or add the upgrades you want before planning more crafting.'});
    return{title:'No craft needed',targets:labels,steps};
  }
  const rarity=candidate?.state.rarity??'Normal';
  if(rarity==='Normal'){
    if(recipe.start==='alchemy')add({title:'Roll four modifiers',materials:['Orb of Alchemy'],action:'Use one Orb of Alchemy on the Normal base. It becomes Rare with four random modifiers.',check:checkpoint,onMiss:recipe.rescue==='none'?restart:'Continue to the repair step if a target is blocked.'});
    else add({title:'Make the base Magic',materials:[recipe.transmute],action:`Use one ${recipe.transmute}. It adds a random modifier and makes the item Magic.`,check:checkpoint,onMiss:restart});
  }
  const startsMagic=rarity==='Magic'||(rarity==='Normal'&&recipe.start==='magic');
  if(startsMagic){
    if(!candidate||candidate.state.mods.length<2||rarity==='Normal')add({title:'Add the second Magic modifier',materials:[recipe.augment],when:'Only while the item is Magic with one affix, the goal is not yet met, and it remains reachable.',action:`Use one ${recipe.augment}. Do not use it on a Rare item.`,check:checkpoint,onMiss:restart});
    const essence=recipe.essence,guaranteed=essence&&outcomeOf(essence,variant),guaranteedTarget=guaranteed&&targetDescription(data,variant,guaranteed);
    add({title:'Upgrade to Rare',materials:[essence?.name??recipe.regal],when:'Skip this if the item already meets every target.',action:essence?`Use one ${essence.name}. It upgrades Magic to Rare and guarantees ${guaranteedTarget}. Leave its modifier family and affix side open.`:`Use one ${recipe.regal}. It upgrades Magic to Rare and adds a random modifier.`,check:checkpoint,onMiss:restart});
  }
  const swap=()=>{if(recipe.swap){const e=recipe.swap.essence,o=outcomeOf(e,variant),omen=recipe.swap.side?`Omen of ${recipe.swap.side==='prefix'?'Sinistral':'Dextral'} Crystallisation`:undefined;
    add({title:`Apply ${e.name}`,materials:[e.name,...(omen?[omen]:[])],when:'Only on a Rare item, after clearing any existing crafted modifier or conflicting family.',action:`${recipe.swap.clearConflict?'If needed, use side-steered Annulment to clear that conflict first; it can also remove a wanted modifier. ':''}${omen?`Activate ${omen}, then use`:'Use'} one ${e.name}. It removes a modifier and adds ${o?targetDescription(data,variant,o):'its guaranteed outcome'}.`,check:'Check which modifier was removed. A full affix side constrains removal; the opposite-side omen cannot create an illegal extra slot.',onMiss:'If a wanted modifier was removed, the remaining rolls must recover it. If the item is blocked, restart with another base.'});}};
  if(recipe.swap?.order==='early')swap();
  if(recipe.fracture)add({title:'Lock a target modifier',materials:[recipe.exalt,'Fracturing Orb'],action:`If needed, use ${recipe.exalt} until at least four fracturable modifiers are present. Use one Fracturing Orb before any existing fracture.`,check:'Keep the item only if the orb fractures a required modifier at the desired tier. Desecrated modifiers cannot be fractured.',onMiss:'If it fractures the wrong modifier, this policy buys another starting item and restarts.'});
  if(recipe.forge)add({title:'Mark and reforge unwanted slots',materials:[recipe.forge.currency],action:`Mark up to ${recipe.forge.count} unwanted modifiers with ${recipe.forge.currency}. Place all marks before reforging once at the bench.`,check:'Each marked slot keeps its affix side and becomes a fractured result. Check the currency’s item-level limit and floor.',onMiss:'Do not mark a wanted modifier. If the forged results block a target, start again.'});
  if(recipe.flux)add({title:'Convert a resistance',materials:[({fire:'Blazing Flux',cold:'Chilling Flux',lightning:'Crackling Flux',chaos:'Void Flux'})[recipe.flux]],action:`Convert an eligible elemental resistance to ${recipe.flux} when the destination resistance is absent.`,check:recipe.flux==='chaos'?'This calculator only prices the tested sole-Cold-to-Chaos mapping. Other sources are unresolved.':'Check that the converted tier still meets the target. Fractured sources are excluded from this policy.'});
  const guaranteed=[recipe.essence,recipe.swap?.essence].filter(Boolean).map(e=>outcomeOf(e!,variant));
  const ordinary=targets.filter(t=>!has(t)&&data.mods.find(m=>m.id===t.mod)?.section==='normal'&&!guaranteed.some(o=>o?.mod===t.mod&&o.tier<=t.tier));
  if(ordinary.length)add({title:'Fill the remaining affix slots',materials:[recipe.exalt,...(recipe.steering?['Omen of Sinistral Exaltation','Omen of Dextral Exaltation']:[])],when:'Only on a Rare item with a legal open slot; stop when every target is met.',action:`Use one ${recipe.exalt} at a time. ${recipe.steering?'Before each orb, activate Sinistral Exaltation for a missing prefix or Dextral Exaltation for a missing suffix. ':''}Roll toward: ${ordinary.map(t=>targetDescription(data,variant,t)).join('; ')}.`,check:checkpoint,onMiss:recipe.rescue==='none'?restart:'At the affix limit or a blocked family, use the repair step below.'});
  if(recipe.swap?.order==='late')swap();
  for(const target of targets.filter(t=>!has(t)&&['desecrated','bloodforged'].includes(data.mods.find(m=>m.id===t.mod)!.section))){
    const mod=data.mods.find(m=>m.id===target.mod)!;
    if(mod.section==='desecrated'){
      const bone=boneNames(data.class,candidate?.itemLevel??itemLevel).find(n=>n.startsWith('Preserved'))??boneNames(data.class,itemLevel)[0],omen=`Omen of ${mod.kind==='prefix'?'Sinistral':'Dextral'} Necromancy`;
      add({title:'Desecrate and reveal the special modifier',materials:[bone,omen],action:`On a Rare item, use ${bone} with ${omen}, then reveal at the Well of Souls and choose ${targetDescription(data,variant,target)} if offered. Clear an old desecrated modifier first with Light + Annulment.`,check:'There can be one desecrated modifier. Making room can remove a modifier on the chosen side; verify what survived.',onMiss:'A missed reveal can be cleared with Omen of Light + Orb of Annulment, then retried. Reveal weights and total retry cost are unknown.'});
    }else add({title:'Forge the Bloodmark before any fracture',materials:[],action:`Use a class-eligible Bloodvial on an unwanted suffix, then reforge at the bench. Keep the result only if it grants ${targetDescription(data,variant,target)}.`,check:'Requires a legal Bloodmark slot, item level 65 or higher and no existing fracture.',onMiss:'The Bloodforged outcome weights are unknown. A wrong fractured result requires another base.'});
  }
  if(recipe.rescue!=='none')add({title:'Repair a miss, up to eight times',materials:recipe.rescue==='chaos'?[recipe.repairCurrency??'Chaos Orb',...(recipe.whittle?['Omen of Whittling']:[]),...(recipe.repairSide?[`Omen of ${recipe.repairSide==='prefix'?'Sinistral':'Dextral'} Erasure`]:[])]:['Orb of Annulment',recipe.exalt,...(recipe.repairSide?[`Omen of ${recipe.repairSide==='prefix'?'Sinistral':'Dextral'} Annulment`]:[])],action:recipe.rescue==='chaos'?`Use ${recipe.repairCurrency??'Chaos Orb'} to remove and replace a modifier${recipe.repairSide?' from the '+recipe.repairSide+' removal side':''}. ${recipe.whittle?'Whittling chooses the lowest modifier level, with ties random.':''}`:`Remove a modifier with Annulment${recipe.repairSide?' steered to '+recipe.repairSide:''}, then add one with ${recipe.exalt}.`,check:'Fractures survive removal. Other wanted modifiers can be lost; check all target families and tiers after every repair.',onMiss:'After eight failed repairs, replace the starting item. Stop immediately if the full goal is met.'});
  add({title:'Check the finished item',materials:[],action:'Verify every required modifier and tier against the checklist. Stop spending when all are present.',check:'Re-copy the item after a real roll to plan from its new state. Quality, sockets, implicits and perfect numeric rolls are outside this affix-tier goal.'});
  return{title:recipe.label,targets:labels,steps,warning:targets.some(t=>['desecrated','bloodforged'].includes(data.mods.find(m=>m.id===t.mod)!.section)&&!has(t))?'This includes a special outcome with unknown odds. The steps are a recipe, not a guaranteed result or a priced average to finish.':undefined};
}
