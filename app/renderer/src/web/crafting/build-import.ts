import type {ClassData} from './model';
import {affixCaps} from './model';
import {resolveBuildAffixes} from './build-affixes';
import {legalAlternative} from './legal-alternatives';
export const BUILD_MAPPING_VERSION=7;
import {targetDescription} from './guide';
import {guaranteedMethods} from './target-methods';
import type {MobaBuild,MobaEquipment} from '../../../../shared/mobalytics';
import type {BuildProfile,CraftSnapshot,EquipmentPlan,LibraryFolder,SavedCraft} from '../../../../shared/craft-library';

const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export function mapBuildEquipment(item:MobaEquipment,data:ClassData|undefined):EquipmentPlan{
  const base=data?.bases.find(b=>b.name.toLowerCase()===item.name.toLowerCase()||slug(b.name)===item.slug);
  const result:EquipmentPlan={item,className:data?.class,baseName:base?.name,targets:[],itemLevel:item.itemLevel??1,status:item.unique?'unique':base?'ready':'unsupported',unmatched:[],guide:[]};
  if(item.unique){result.guide=['Buy this unique item on trade. Ordinary rare-item crafting cannot make its unique modifiers.','Check the rolls, sockets and required level against the build before buying.'];return result;}
  if(!data||!base){result.guide=['This equipment class or base is not covered by the crafting optimizer.','Use the source equipment listing and the in-game price check.'];return result;}
  const variant=base.variant,resolved=resolveBuildAffixes(item,data,variant);
  const alternative=resolved.unmatched.length?legalAlternative(item,data,variant):undefined;
  if(alternative){resolved.targets=alternative.targets;resolved.unmatched=[];resolved.notes=alternative.notes;result.completion=alternative.completion;}
  result.targets=resolved.targets;result.unmatched=resolved.unmatched;result.mappingNotes=resolved.notes;
  const caps=affixCaps(data,base.name),families=new Set<string>();
  for(const side of ['prefix','suffix'] as const)if(result.targets.filter(t=>data.mods.find(m=>m.id===t.mod)?.kind===side).length>caps[side])result.unmatched.push('Too many '+side+' targets for this base.');
  for(const t of result.targets)for(const f of data.mods.find(m=>m.id===t.mod)!.family){if(families.has(f))result.unmatched.push('Conflicting modifier families need review.');families.add(f);}
  if(result.targets.length>6){result.unmatched.push('More than six targets need review.');result.targets=result.targets.slice(0,6);}
  if(!result.targets.length)result.unmatched.push('No exact modifier tiers could be mapped.');
  result.unmatched=[...new Set(result.unmatched)];result.status=result.unmatched.length?'review':'ready';
  result.itemLevel=item.itemLevel??Math.max(1,(base as typeof base&{req_level?:number}).req_level??1,...result.targets.map(t=>data.mods.find(m=>m.id===t.mod)!.tiers[variant].find(v=>v.tier===t.tier)!.ilvl));
  result.guide=[`Get a ${base.name} able to roll these modifiers. ${item.itemLevel?'The source gives item level '+item.itemLevel+'.':'The source omits item level; '+result.itemLevel+' is an inferred lower bound. Check the actual base level before pricing.'}`,
    ...result.targets.map(t=>{const methods=guaranteedMethods(data,variant,t),kind=data.mods.find(m=>m.id===t.mod)!.section;if(kind==='acquired')return `${targetDescription(data,variant,t)} — buy a Berserking item already carrying this Vorana’s prefix, then craft the remaining affixes. Its creation odds are not modeled; it cannot be added by ordinary orbs.`;if(kind==='desecrated')return `${targetDescription(data,variant,t)} — desecrate and reveal at the Well of Souls. Reveal odds remain unknown.`;if(kind==='bloodforged')return `${targetDescription(data,variant,t)} — requires a Bloodmark. Outcome weights are unknown; a full completion cost cannot be verified.`;return `${targetDescription(data,variant,t)} — ${methods.length?'available through '+methods.map(e=>e.name).join(' / ')+'. Check rarity, slots and removal protection.':'no verified guaranteed addition at this tier. Start with it already present or accept a weighted roll.'}`;}),
    ...(item.augments.length||item.anointment?['After the affix craft, match the listed augments and anointment. Their costs are separate from the affix simulation.']:[]),
    ...resolved.notes,
    'Imported targets use tier minimums at or above the source rolls. Costs are conservative where a weaker tier could meet the goal with a high roll.',
    ...(result.status==='review'?['Resolve the listed source modifiers before pricing a full-goal craft.']:['Open the crafting calculator to compare finished items, partial items and a base at current prices. The optimized sequence and RNG checkpoints appear there.'])];
  return result;
}
export async function prepareBuildProfile(build:MobaBuild,classes:ClassData[],parentId:string|null){
  const id=crypto.randomUUID(),folderId=crypto.randomUUID(),folders:LibraryFolder[]=[{id:folderId,name:build.name.slice(0,180),parentId}],crafts:SavedCraft[]=[],now=Date.now();
  const variants=build.variants.map(variant=>{
    const variantFolder=crypto.randomUUID();folders.push({id:variantFolder,name:variant.name.slice(0,180),parentId:folderId});
    const equipment=variant.equipment.map(item=>{
      const data=classes.find(c=>c.bases.some(b=>b.name.toLowerCase()===item.name.toLowerCase()||slug(b.name)===item.slug));
      const plan=mapBuildEquipment(item,data);
      if(data&&plan.baseName&&!['unique','unsupported'].includes(plan.status)){
        const craftId=crypto.randomUUID();plan.craftId=craftId;
        const snapshot:CraftSnapshot={className:data.class,baseName:plan.baseName,itemLevel:plan.itemLevel,targets:plan.targets,objective:'safe',catalystEstimates:false,allowEstimates:true,trials:2000,budget:20,league:'',rawText:'',imported:null,importPrice:'',importKind:'market',manualBase:'',manualPrices:{},completion:plan.completion,source:{profileId:id,variantId:variant.id,slot:item.slot,name:item.name,descriptions:item.descriptions.map(d=>d.text),unmatched:plan.unmatched,levelInferred:!item.itemLevel,mappingNotes:plan.mappingNotes}};
        crafts.push({id:craftId,name:`${slotLabel(item.slot)} · ${item.name}`.slice(0,180),folderId:variantFolder,snapshot,createdAt:now,updatedAt:now});
      }
      return plan;
    });return{id:variant.id,name:variant.name,equipment};
  });
  const profile:BuildProfile={id,folderId,build,variants,mappingVersion:BUILD_MAPPING_VERSION};return{profile,folders,crafts};
}
export function slotLabel(slot:string){return slot.split('.').map(s=>({amulet:'Amulet',belt:'Belt',body:'Body armour',boots:'Boots',gloves:'Gloves',helmet:'Helmet',leftRing:'Left ring',rightRing:'Right ring',extraRing:'Extra ring',mainHand:'Main hand',offHand:'Off hand',set1:'Set 1',set2:'Set 2',set3:'Set 3',squire:'Squire',jewel:'Jewel'}[s]??s.replace(/^(flask|charm)(\d+)$/i,'$1 $2'))).join(' · ');}
