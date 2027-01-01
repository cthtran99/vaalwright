<template>
  <div class="sequence">
    <div class="sequence-head"><span>Order</span><span>Modifier / checkpoint</span><span>Currency</span><span>Hit chance</span></div>
    <template v-if="plan?.steps.length">
      <article v-for="(step,index) in plan.steps" :key="index" class="craft-step" :data-probability="step.probability">
        <span class="number">{{ index+1 }}</span>
        <div class="goal"><template v-if="gained(step).length"><div v-for="target in gained(step)" :key="target.mod"><span class="mod-kind" :class="find(target.mod)?.kind">{{ find(target.mod)?.kind }} · T{{ target.tier }}+</span><h3>{{ label(target) }}</h3></div></template><template v-else><span class="mod-kind">{{ step.kind==='fracture'?'Fracture':step.kind==='desecrate'?'Desecration':step.kind==='sanctify'?'Final Sanctification':'Preparation' }}</span><h3>{{ support(step) }}</h3></template><small v-if="step.kind==='reveal'">{{ step.label }}</small><small v-if="step.catalystQuality" class="quality-checkpoint">Prepare {{ step.catalystQuality }}% catalyst quality</small><small v-if="step.note">{{ step.note }}</small><small v-if="step.probability!=null&&step.probability<1" class="miss-note">On a miss: {{ step.onMiss }}</small><small>{{ step.before.rarity }} → {{ step.after.rarity }} · {{ slots(step.after) }}</small></div>
        <div class="currency"><span v-if="step.kind==='reveal'">Well of Souls</span><span v-for="entry in currencies(step.currencies,step.quantities)" :key="entry.name"><GameIcon :name="entry.name" /><span>{{ entry.count!==1?entry.count.toLocaleString(undefined,{maximumFractionDigits:2})+' × ':'' }}{{ entry.name }}</span></span><small>{{ money(step.cost) }} / {{ Object.values(step.quantities??{}).some(n=>n>1)?'expected uses':'step' }}</small></div>
        <div class="odds"><span class="outcome-type" :class="{random:(step.kind==='fracture'||step.label==='Fill a fracture slot'||step.label==='Add a removable modifier for Breach')||step.probability==null||step.probability<1-1e-12}">{{ step.kind==='fracture'?'Random fracture · inspect the result':(step.label==='Fill a fracture slot'||step.label==='Add a removable modifier for Breach')?'Random filler · inspect the result':step.probability==null?'Unknown odds':step.probability>=1-1e-12?'Guaranteed step':step.chanceLabel.startsWith('Estimated')?'Random outcome · estimated':'Random outcome' }}</span><strong>{{ percent(step.probability) }}</strong><small>{{ step.chanceLabel }}</small><small v-if="step.protectionChance!=null">Keep required mods: {{ percent(step.protectionChance) }}</small><small v-else-if="step.currencies.some(n=>/Annulment|Chaos|Essence|Alloy/.test(n))">May remove required mods</small></div>
      </article>
      <div class="rule"><strong>{{ guaranteedSequence?'Finish':'On a miss' }}</strong><span v-if="guaranteedSequence">Check every required modifier after the final step, then stop spending.</span><span v-else>{{ plan.rule }} Re-copy a different useful outcome before spending again.</span></div>
      <p class="rate-note">Step odds apply to the shown item state. Full-goal odds also include other accepted outcomes. Modifier weights may be community estimates.</p>
    </template>
    <template v-else-if="plan && !plan.steps.length"><div class="complete">The starting item already meets every target. No crafting currency needed.</div></template>
    <template v-else-if="guide">
      <p class="preview-note">Recipe preview. A priced result is needed to optimize the order and calculate step odds.</p>
      <article v-for="(step,index) in guide.steps" :key="index" class="craft-step preview"><span class="number">{{ index+1 }}</span><div class="goal"><h3>{{ step.title }}</h3><p>{{ step.action }}</p><small>{{ step.when }}</small></div><div class="currency"><span v-for="entry in currencies(step.materials)" :key="entry.name"><GameIcon :name="entry.name" />{{ entry.name }}</span></div><div class="odds"><strong>?</strong><small>Not calculated</small></div></article>
      <p v-if="guide.warning" class="preview-note">{{ guide.warning }}</p>
    </template>
  </div>
</template>
<script setup lang="ts">
import {computed} from 'vue';
import type {ClassData,CraftPlan,ItemState,PlanStep,Target} from './model';
import type {CraftGuide} from './guide';
import {targetDescription} from './guide';
import {goalPresent} from './goals';
import GameIcon from './GameIcon.vue';
const props=defineProps<{plan?:CraftPlan;guide?:CraftGuide|null;data:ClassData;variant:string;targets:Target[]}>();
const guaranteedSequence=computed(()=>!!props.plan?.steps.length&&props.plan.steps.every(s=>s.probability!=null&&s.probability>=1-1e-12&&s.protectionChance!=null&&s.protectionChance>=1-1e-12));
const find=(id:string)=>props.data.mods.find(m=>m.id===id);
const gained=(s:PlanStep)=>{
  const targets=props.targets.filter(t=>goalPresent(s.after,t,props.data,props.variant)&&!goalPresent(s.before,t,props.data,props.variant)).map(t=>{const row=s.after.mods.find(r=>r.mod===t.mod);return{mod:t.mod,tier:row?.tier??t.tier};});
  if(!targets.length&&s.target){const row=s.after.mods.find(r=>r.mod===s.target!.mod&&!s.before.mods.some(b=>b.mod===r.mod&&b.tier===r.tier));if(row)targets.push({mod:row.mod,tier:row.tier});}
  return targets;
};
const label=(t:Target)=>targetDescription(props.data,props.variant,t).replace(/^T\d+ or better: /,'');
const slots=(s:ItemState)=>`${s.mods.filter(r=>find(r.mod)?.kind==='prefix').length}P / ${s.mods.filter(r=>find(r.mod)?.kind==='suffix').length}S`;
const support=(s:PlanStep)=>s.kind==='prepare'&&s.currencies.length===1&&s.currencies[0]==='Orb of Annulment'?'Remove one unwanted modifier':s.kind==='fracture'?'Lock '+s.after.mods.filter(r=>r.fractured&&!s.before.mods.some(b=>b.mod===r.mod&&b.fractured)).map(r=>label({mod:r.mod,tier:r.tier})).join(' · '):s.kind==='prepare'&&s.after.mods.length>s.before.mods.length?s.after.mods.filter(r=>!s.before.mods.some(b=>b.mod===r.mod)).map(r=>label({mod:r.mod,tier:r.tier})).join(' · '):s.label;
const percent=(p:number|null)=>p==null?'?':(p*100).toLocaleString(undefined,{maximumSignificantDigits:3})+'%';
const money=(p:number|null)=>p==null?'—':(p<.01?p.toPrecision(3):p.toLocaleString(undefined,{maximumFractionDigits:3}))+' div';
const currencies=(names:string[],quantities:Record<string,number>={})=>Object.entries(names.reduce<Record<string,number>>((all,n)=>{all[n]=(all[n]??0)+(quantities[n]??1);return all;},{})).map(([name,count])=>({name,count}));
</script>
<style scoped>
.sequence-head,.craft-step{display:grid;grid-template-columns:40px minmax(180px,1.2fr) minmax(170px,1fr) 124px;gap:14px;align-items:center}.sequence-head{padding:10px 14px;background:#211b13;color:#bfa675;font:12px FontinSmallCaps,serif;border-block:1px solid #5a4930}.craft-step{padding:18px 14px;border-bottom:1px solid #3c3428;background:#11100e}.craft-step:nth-of-type(even){background:#15130f}.number{display:flex;justify-content:center;align-items:center;width:26px;height:30px;color:#d4b77b;border:1px solid #665232;background:#080807;font:16px FontinSmallCaps,serif}.goal h3{font:14px Fontin,serif;color:#9999ff;line-height:1.6;margin:3px 0 5px}.goal small,.currency small,.odds small{display:block;color:#9e9686;font:11px Arial,sans-serif;line-height:1.6}.mod-kind{font:10px FontinSmallCaps,serif;color:#bfa878;letter-spacing:.4px}.mod-kind.suffix{color:#a6b6d0}.currency{display:flex;flex-direction:column;gap:6px}.currency>span{display:flex;align-items:center;gap:9px;font:12px Fontin,serif;color:#d7cbb4;line-height:1.4}.currency small{padding-left:39px}.odds{text-align:right;align-self:start;padding-top:8px}.odds strong{font:19px Fontin,serif;color:#b9d0a1;white-space:nowrap;font-variant-numeric:tabular-nums}.odds small{margin-top:7px;font-size:10px}.rule{display:flex;gap:15px;padding:13px 14px;background:#211810;border-bottom:1px solid #5f4730;font:12px Fontin,serif;line-height:1.6}.rule strong{flex:0 0 66px;color:#d5a978;font-family:FontinSmallCaps,serif}.rule span{color:#bfb19d}.rate-note,.preview-note{padding:10px 14px;margin:0;color:#8c8578;font:11px Arial,sans-serif;line-height:1.6}.preview-note{color:#c0a876;background:#211b13}.preview .goal h3{color:#cfc1a0}.preview .goal p{font:12px Fontin,serif;line-height:1.65;color:#b6ada0}.complete{padding:30px 18px;color:#b9d0a1;background:#11110d;font:15px Fontin,serif;line-height:1.8}@media(max-width:1200px){.sequence-head{display:none}.craft-step{grid-template-columns:30px minmax(0,1fr) 116px;gap:10px;align-items:start}.goal{grid-column:2}.currency{grid-column:2;margin-top:7px}.odds{grid-column:3;grid-row:1/3}.number{grid-row:1/3}.currency small{padding-left:0}.rule{gap:8px}.currency>span{font-size:12px}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
</style>
<style scoped>
.outcome-type{display:block;color:#a9bd92;font:10px FontinSmallCaps,serif;margin-bottom:7px}.outcome-type.random{color:#d2a571}
</style>
