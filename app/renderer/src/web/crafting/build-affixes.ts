import type {ClassData,Mod,Target,Tier} from './model';
import type {MobaEquipment} from '../../../../shared/mobalytics';
import {modText} from './items';

// Mobalytics uses game modifier IDs, not the calculator's display IDs. A
// numeric suffix is not a tier: sequences differ between classes and patches.
const family=(s:string)=>s
  .replace(/^GlobalMeleeSkillGemLevel(?:TwoHandWeapon)?$/,'IncreaseSocketedGemLevel')
  .replace(/^JewelStunThreshold$/,'IncreasedStunThreshold').replace(/^Jewel/,'')
  .replace(/^(Fire|Cold|Lightning|Chaos)Resist$/,'$1Resistance')
  .replace(/^LocalIncreased(?:ArmourAndEvasion|ArmourAndEnergyShield|EvasionAndEnergyShield|Armour|EvasionRating|EnergyShield)$/,'DefencesPercent')
  .replace(/^(?:Local)?Added(Physical|Fire|Cold|Lightning|Chaos)Damage$/,'$1Damage')
  .replace(/^LocalIncreasedPhysicalDamagePercent$/,'LocalPhysicalDamagePercent')
  .replace(/^LocalIncreasedAttackSpeed$/,'IncreasedAttackSpeed')
  .replace(/^LocalIncreased(?:Armour|Evasion|EnergyShield|ArmourAndEvasion)AndLife$/,'BaseLocalDefencesAndLife')
  .replace(/^MaximumRageTwoHand$/,'MaximumRage')
  .replace(/^BeltFlaskLifeRecoveryRate$/,'BeltFlaskRecoveryRate')
  .replace(/^IncreasedEvasionRatingPercent$/,'EvasionRatingPercent')
  .replace(/^IncreasedSpirit$/,'BaseSpirit')
  .replace(/^MaximumLifeIncrease$/,'MaximumLifeIncreasePercent')
  .replace(/^LocalBaseArmourAndEvasionRating$/,'BaseLocalDefences')
  .replace(/^LocalIncreasedPhysicalDamageReductionRatingPercent$/,'DefencesPercent')
  .replace(/^IncreasedPhysicalDamageReductionRating$/,'BaseArmour')
  .replace(/^ConquerorsMeleeStrikesSplash$/,'MeleeSplash')
  .replace(/^ConquerorsSwordVampiricSandDisks$/,'VampiricSandDisks')
  .replace(/^ConquerorsGrantsTriggerImpalingBladeOnHeavyStun$/,'GrantedSkill')
  .replace(/^ConquerorsBootsImmuneToChill$/,'ImmuneToChill')
  .replace(/^ConquerorsAmuletImpurty$/,'GrantedSkill')
  .replace(/^ReducedLocalAttributeRequirements$/,'LocalAttributeRequirements')
  .replace(/^AbyssModRingAmuletUlamanSuffixRecoverPercentMaxLifeOnKill$/,'RecoverPercentMaxLifeOnKill')
  .replace(/^EvasionGrantsDeflection$/,'EvasionAppliesToDeflection').toLowerCase();
const key=(text:string)=>modText(text).replace(/ to attacks$/,'');
// Local hybrid defence text represents both component stats. This also lets
// us detect an impossible evasion request on a pure-armour base.
function keys(text:string){
  const k=key(text),m=k.match(/^#% increased (armour and evasion|armour and energy shield|evasion and energy shield)$/);
  return m?m[1].split(' and ').map(s=>'#% increased '+s):[k.replace('evasion rating','evasion')];
}
export function modifierRanges(mod:Mod,tier:Tier){
  let offset=0;return mod.lines.flatMap(line=>{const n=(line.match(/#/g)??[]).length,values=tier.values.slice(offset,offset+n);offset+=n;return keys(line).map(key=>({key,values}));});
}
export function resolveBuildAffixes(item:MobaEquipment,data:ClassData,variant:string){
  const notes:string[]=[],unmatched:string[]=[],targets:Target[]=[];
  const rows=item.descriptions.flatMap(d=>d.text.split(/\r?\n/)).filter(Boolean).flatMap(text=>keys(text).map(key=>({key,text,values:(text.match(/[-+]?\d+(?:\.\d+)?/g)??[]).map(Number)})));
  const given=new Map(rows.map(r=>[r.key,r]));
  const pool=data.mods.filter(m=>m.tiers[variant]?.length);
  const chosen:Mod[]=[];
  for(const affix of item.affixes){
    const stem=family(affix.slug.replace(/\d+_?$/,''));
    const compatible=(m:Mod)=>m.kind===affix.kind&&m.lines.every(line=>keys(line).every(k=>given.has(k)));
    // An alias may carry a pure-defence spelling on a hybrid base. The family
    // identifies the legal local variant; final aggregate floors are checked.
    const named=pool.filter(m=>m.kind===affix.kind&&m.family.some(f=>family(f)===stem));
    let matches=named;
    if(matches.length>1){const normal=matches.filter(m=>m.section==='normal'&&compatible(m));if(normal.length===1)matches=normal;else matches=matches.filter(compatible);}
    if(matches.length!==1||chosen.some(m=>m.family.some(f=>matches[0].family.includes(f)))){unmatched.push('No verified '+affix.kind+' match for '+affix.slug+' on this base.');continue;}
    chosen.push(matches[0]);
  }
  // Text-only equipment is allowed only when a complete modifier family is
  // uniquely identified; we never invent an affix for an unmatched line.
  if(rows.length){
    for(const row of rows){
      if(chosen.some(m=>m.lines.some(l=>keys(l).includes(row.key))))continue;
      const candidates=pool.filter(m=>!chosen.some(c=>c.family.some(f=>m.family.includes(f)))&&m.lines.every(l=>keys(l).every(k=>given.has(k)))&&m.lines.some(l=>keys(l).includes(row.key)));
      const ordinary=candidates.filter(m=>m.section==='normal'),matches=ordinary.length===1?ordinary:candidates;
      if(matches.length===1&&!chosen.some(m=>m.family.some(f=>matches[0].family.includes(f))))chosen.push(matches[0]);
    }
  }
  const fixedJewel=data.class==='Jewels'&&!rows.length&&chosen.length===item.affixes.length&&chosen.every(m=>m.tiers[variant].length===1);
  if(fixedJewel)return{targets:chosen.map(m=>({mod:m.id,tier:m.tiers[variant][0].tier})),unmatched,notes};
  if(chosen.some(m=>m.section==='acquired'))notes.push('Vorana’s Maximum Rage requires a Berserking item already carrying that prefix. The calculator can price a matching starting item and the remaining craft. It does not roll this prefix with ordinary currency or invent its creation odds.');
  const contributing=new Set(chosen.flatMap(m=>m.lines.flatMap(keys)));
  for(const row of rows)if(!contributing.has(row.key))unmatched.push('Unavailable on this base: '+row.text);
  // Solve connected affix groups jointly (life/hybrid life, physical/hybrid
  // accuracy, rarity prefix/suffix). All selected tier minima must cover the
  // source. Overlapping numeric ranges therefore need no arbitrary tier guess
  // and no invented within-tier roll probabilities.
  const remaining=new Set(chosen);
  while(remaining.size){
    const component=[remaining.values().next().value as Mod];remaining.delete(component[0]);
    const componentKeys=new Set(component[0].lines.flatMap(keys));
    for(let changed=true;changed;){changed=false;for(const mod of remaining)if(mod.lines.flatMap(keys).some(k=>componentKeys.has(k))){component.push(mod);remaining.delete(mod);mod.lines.flatMap(keys).forEach(k=>componentKeys.add(k));changed=true;}}
    const wanted=[...componentKeys].map(k=>given.get(k));
    if(wanted.some(r=>!r||r.values.some(n=>n<0))){unmatched.push('Source rolls are missing for '+component.map(m=>m.lines.join(' / ')).join('; '));continue;}
    let best:Tier[]|undefined,bestExcess=Infinity,bestRank=Infinity,visited=0;
    function search(index:number,tiers:Tier[],sums:Map<string,number[]>){
      if(++visited>25000)return;
      if(index===component.length){
        let excess=0;
        for(const row of wanted){const sum=sums.get(row!.key);if(!sum||sum.length!==row!.values.length||row!.values.some((n,i)=>sum[i]+1e-8<n))return;excess+=row!.values.reduce((s,n,i)=>s+(sum[i]-n)/Math.max(1,Math.abs(n)),0);}
        const rank=tiers.reduce((s,t)=>s+t.tier,0);
        if(excess<bestExcess-1e-8||(Math.abs(excess-bestExcess)<1e-8&&rank>bestRank)){best=tiers.slice();bestExcess=excess;bestRank=rank;}return;
      }
      const mod=component[index];
      for(const tier of mod.tiers[variant]){
        const next=new Map([...sums].map(([k,v])=>[k,v.slice()]));let valid=true;
        for(const line of modifierRanges(mod,tier)){const sum=next.get(line.key)??line.values.map(()=>0);if(line.values.some(v=>!v.length||v.some(n=>!Number.isFinite(n)))){valid=false;break;}line.values.forEach((v,i)=>{sum[i]=(sum[i]??0)+Math.min(...v);});next.set(line.key,sum);}
        if(valid)search(index+1,[...tiers,tier],next);
      }
    }
    search(0,[],new Map());
    if(!best&&component.length===1&&component[0].section==='normal'&&component[0].lines.length===1&&wanted.length===1&&wanted[0]&&wanted[0].values.length===2&&component[0].lines[0].startsWith('Adds # to # ')){
      const mod=component[0],floor=wanted[0].values;
      // The best tier can still need high numerical rolls. Keep that goal
      // explicitly; the optimizer must price the finishing stage as well.
      const tier=mod.tiers[variant].filter(t=>t.values.length===2&&t.values.every((r,i)=>Math.max(...r)>=floor[i])).sort((a,b)=>b.tier-a.tier)[0];
      if(tier){targets.push({mod:mod.id,tier:tier.tier,rollFloor:floor});notes.push('Numerical finish required: '+wanted[0].text+'. The planner compares compatible tiers with their Divine Orb finishing costs, using explicitly labelled uniform-roll estimates.');continue;}
    }
    if(!best||visited>25000){unmatched.push('No verified tier combination covers: '+wanted.filter(Boolean).map(r=>r!.text).filter((x,i,a)=>a.indexOf(x)===i).join(' / '));continue;}
    component.forEach((mod,i)=>targets.push({mod:mod.id,tier:best![i].tier}));
    if(bestExcess>1e-8)notes.push('Conservative tier target: '+component.map((m,i)=>'T'+best![i].tier+'+ '+m.lines.join(' / ')).join('; ')+'. Tier minimums meet or exceed the source rolls; a weaker tier with high rolls may cost less.');
  }
  if(!targets.length)unmatched.push('No complete supported affix targets could be mapped.');
  return{targets,unmatched:[...new Set(unmatched)],notes:[...new Set(notes)]};
}
