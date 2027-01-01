import type {ClassData,CompletionSpec,Target} from './model';
import type {MobaEquipment} from '../../../../shared/mobalytics';
// Reviewed against the 1.0.1.2.3 game export. Original source records are kept
// intact; these are explicit effect-preserving alternatives, not invented IDs.
export function legalAlternative(item:MobaEquipment,data:ClassData,variant:string):{targets:Target[];completion:CompletionSpec;notes:string[]}|undefined{
  const ids=new Set(item.affixes.map(a=>a.slug));
  if(item.name==='Shielded Helm'&&data.class==='Helmets'&&ids.has('LocalArmourAndEvasionAndStunThreshold2')&&ids.has('StunThreshold5')&&item.augments.length===1&&item.augments[0]==='greater-desert-rune'&&sameEffects(item,['+80 to maximum Life','+26% to Cold Resistance','+21 to Dexterity','70% increased Armour and Evasion','+87 to Stun Threshold'],{Armour:'181','Evasion Rating':'163'})){
    const targets:Target[]=[{mod:'prefix-to-maximum-life',tier:5},{mod:'prefix-increased-armour-and-evasion',tier:3,rollFloor:[70]},{mod:'suffix-to-cold-resistance',tier:4},{mod:'suffix-to-dexterity',tier:4},{mod:'suffix-to-fire-resistance',tier:6,rollFloor:[18]}];
    if(!valid(targets,data,variant))return;
    return{targets,completion:{quality:20,augment:'Greater Stone Rune',augmentAlternatives:['Perfect Stone Rune'],defenceFloor:{armour:181,evasion:163},proof:[
      {stat:'Maximum Life',required:'80',provided:'80+',method:'Native life prefix'},
      {stat:'Local Armour / Evasion',required:'70%',provided:'70%+',method:'Legal hybrid defence prefix'},
      {stat:'Cold Resistance',required:'26%',provided:'26%+',method:'Native suffix'},
      {stat:'Dexterity',required:'21',provided:'21+',method:'Native suffix'},
      {stat:'Fire Resistance',required:'18% from Desert Rune',provided:'18%+',method:'Moved to a native suffix'},
      {stat:'Stun Threshold',required:'87',provided:'110+',method:'Stone Rune in the single augment socket'},
      {stat:'Item defences',required:'181 Armour / 163 Evasion',provided:'197+ / 177+',method:'20% armour quality; same Shielded Helm base'},
    ]},notes:['Legal same-stat layout: fire resistance moves to an affix and stun threshold moves to the augment. Every listed source effect is retained or exceeded.','The total includes the selected Stone Rune, an augment socket when needed, and armour quality. The source item and original augment remain visible in the preservation table.']};
  }
  if(item.name==='Massive Mitts'&&data.class==='Gloves'&&variant==='str'&&ids.has('LocalAddedPhysicalDamage8')&&ids.has('LocalIncreasedArmourAndEvasion6')&&item.augments.length===1&&item.augments[0]==='rune-of-renown'&&sameEffects(item,['+16% to Chaos Resistance','+120 to maximum Life','+32% of Armour also applies to Elemental Damage','Adds 21 to 36 Physical Damage','80% increased Armour and Evasion','+2 to Level of all Melee Skills'],{Armour:'428'})){
    const physicalMod='prefix-adds-to-physical-damage-to-attacks',armourMod='prefix-increased-armour',requiredFracture='suffix-to-level-of-all-melee-skills';
    const targets:Target[]=[
      {mod:'prefix-to-maximum-life',tier:1,rollFloor:[154]},
      {mod:physicalMod,tier:1,rollFloor:[18,30]},
      {mod:armourMod,tier:3,exactTier:true,rollFloor:[75]},
      {mod:'suffix-of-armour-also-applies-to-elemental-damage',tier:1,rollFloor:[42]},
      {mod:'suffix-to-chaos-resistance',tier:1,rollFloor:[21]},
      {mod:requiredFracture,tier:1},
    ];
    if(!valid(targets,data,variant))return;
    return{targets,completion:{quality:20,augment:'Rune of Renown',defenceFloor:{armour:428},sanctify:{physicalMod,armourMod,requiredFracture,protectedTargets:[{mod:'prefix-to-maximum-life',tier:2},{mod:armourMod,tier:2},{mod:'suffix-of-armour-also-applies-to-elemental-damage',tier:2},{mod:'suffix-to-chaos-resistance',tier:3},{mod:requiredFracture,tier:1}],finalFloors:{'prefix-to-maximum-life':[120],[physicalMod]:[21,36],[armourMod]:[91],'suffix-of-armour-also-applies-to-elemental-damage':[32],'suffix-to-chaos-resistance':[16],[requiredFracture]:[2]}},proof:[
      {stat:'Maximum Life',required:'120',provided:'120+',method:'Optimize Life preparation; preserve frozen 120+ or inspect a final preview passing 120+'},
      {stat:'Physical Damage to Attacks',required:'21 to 36',provided:'21 to 36+',method:'T1 physical prefix, checked after Sanctification'},
      {stat:'Local Armour',required:'80% / item Armour 428',provided:'91%+ / Armour 428+',method:'Exact T3 preparation, verified frozen armour91+, or native T1 Armour with a successful Lock preview; 20% quality'},
      {stat:'Local Evasion contribution',required:'0 on this pure-armour source base',provided:'0',method:'Source has no Evasion and no augment adds Evasion. An invalid local Evasion multiplier adds zero; no effective Evasion stat is removed.'},
      {stat:'Armour applies to Elemental Damage',required:'32%',provided:'32%+',method:'Optimize preparation; retain frozen 32+ or require the final preview to pass 32+'},
      {stat:'Chaos Resistance',required:'16%',provided:'16%+',method:'Optimize preparation; retain frozen 16+ or require the final preview to pass 16+'},
      {stat:'Level of all Melee Skills',required:'+2',provided:'+2',method:'Nearest-integer Sanctification keeps native +2 unchanged across 78–122%; fracturing is optional and priced when beneficial'},
      {stat:'Glory generation',required:'50% from Rune of Renown',provided:'50%',method:'Keep Rune of Renown'},
    ]},notes:['Legal effect-preserving alternative on Massive Mitts. The source’s local Evasion multiplier contributes zero because this base and its augment have no Evasion; the proof records that explicitly.','This is a staged Sanctification plan. The left-hand modifiers are unfrozen preparation requirements; verified fractured final stats can meet the lower source floors directly; the preservation table states the actual final goals.','Native T1 Armour is retained as a preview-only alternative; its final Sanctification must pass Hinekora’s Lock inspection. Numerical preparation thresholds are compared as nondominated cost/probability choices, including lower native tiers and passing-preview protection. Numerical and Sanctification odds are explicitly labelled estimates. A failed Sanctification locks the item; do not continue spending on it.']};
  }
}
function valid(targets:Target[],data:ClassData,variant:string){return targets.every(t=>data.mods.some(m=>m.id===t.mod&&m.tiers[variant]?.some(r=>r.tier===t.tier&&(!t.rollFloor||r.values.length===t.rollFloor.length&&r.values.every((v,i)=>Math.max(...v)>=t.rollFloor![i])))));}
function sameEffects(item:MobaEquipment,lines:string[],stats:Record<string,string>){return JSON.stringify(item.descriptions.map(d=>d.text.trim()).sort())===JSON.stringify([...lines].sort())&&item.stats.length===Object.keys(stats).length&&item.stats.every(s=>stats[s.name]===s.value);}
