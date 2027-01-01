import {numericalSetups} from './sanctify-plans';
import type {Candidate,CompletionSpec,ItemState,PlanInput,PlanStep,RouteResult,Target} from './model';
import {rollProbability,numericalFinish} from './roll-finishing';
import {satisfies,satisfiesPreparation,goalPresent,frozenFinal} from './goals';
import {divineResetSafe} from './lock';

const fresh=(input:PlanInput,name:string)=>{const q=input.prices[name];return q&&q.value>0&&Number.isFinite(q.value)&&Number.isFinite(q.observedAt)&&q.observedAt<=Date.now()&&Date.now()-q.observedAt<=35*60000?q.value:null;};
const normalized=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,'');

// Current CoE quality-consumption model: level-dependent gains, with a 20%
// extra point at the one-point end. This is explicitly labelled an estimate.
export function scrapUses(itemLevel:number,target:number,existing=0){
  const needed=Math.max(0,target-existing),gain=Math.floor(Math.max(1,Math.min(20,30*Math.exp(-itemLevel/30)-.3)));
  if(gain>1)return Math.ceil(needed/gain);
  const uses=[0];for(let n=1;n<=needed;n++)uses[n]=1+.8*uses[n-1]+.2*(uses[n-2]??0);return uses[needed];
}
function fixedMaterials(input:PlanInput,candidate:Candidate){
  const spec=input.completion!,names=[spec.augment,...(spec.augmentAlternatives??[])];
  const existing=candidate.state.augments??[],already=names.some(n=>existing.some(e=>normalized(e)===normalized(n)));
  const priced=names.map(name=>({name,price:fresh(input,name)})).filter(e=>e.price!=null).sort((a,b)=>a.price!-b.price!);
  const augment=already?names.find(n=>existing.some(e=>normalized(e)===normalized(n)))!:priced[0]?.name??spec.augment;
  const rows:{name:string;quantity:number}[]=[];
  const scraps=scrapUses(candidate.itemLevel,spec.quality,candidate.state.armourQuality??0);
  if(scraps&&!input.allowEstimates)return{rows:[],missing:['Quality consumption estimates are disabled'],cost:null,augment,scraps};
  if(scraps)rows.push({name:"Armourer's Scrap",quantity:scraps});
  if(!already){if(!(candidate.state.augmentSockets!>0))rows.push({name:"Artificer's Orb",quantity:1});rows.push({name:augment,quantity:1});}
  const missing=rows.filter(r=>fresh(input,r.name)==null).map(r=>r.name);
  const cost=missing.length?null:rows.reduce((s,r)=>s+fresh(input,r.name)!*r.quantity,0);
  return{rows,missing,cost,augment,scraps};
}
function step(state:ItemState,label:string,materials:{name:string;quantity:number}[],cost:number|null,note:string):PlanStep{
  return{kind:'prepare',label,currencies:materials.map(m=>m.name),quantities:Object.fromEntries(materials.map(m=>[m.name,m.quantity])),probability:1,chanceLabel:'Preserves the required affixes',protectionChance:1,cost,before:structuredClone(state),after:structuredClone(state),onMiss:'Stop if the actual item differs from the listed prerequisites.',note};
}
export interface SanctifySetup {targets:Target[];probability:number;divines:number;prepareCost:number;total:number}
export function sanctifySetups(input:PlanInput,affixMean:number):SanctifySetup[]{
  const spec=input.completion?.sanctify;if(!spec||!input.allowEstimates||input.objective==='guaranteed')return[];
  const divine=fresh(input,'Divine Orb'),omen=fresh(input,'Omen of Sanctification');if(divine==null||omen==null)return[];
  const result:SanctifySetup[]=[];
  for(const low of [18,19])for(const high of [30,31,32])for(const armour of [75,76,77,78,79]){
    const targets=input.targets.map(t=>({...t,rollFloor:t.mod===spec.physicalMod?[low,high]:t.mod===spec.armourMod?[armour]:t.rollFloor}));
    let pRoll=1;for(const t of targets.filter(t=>t.rollFloor)){const p=rollProbability(input,t);if(!p){pRoll=0;break;}pRoll*=p;}
    if(!pRoll)continue;
    // One shared scale for both endpoints of the physical modifier; separate
    // scales for distinct modifiers. Sanctification rounds to the nearest integer (CoE model).
    let physicalHits=0,armourHits=0;
    for(let scale=78;scale<=122;scale++){
      if(Math.round(low*scale/100)>=21&&Math.round(high*scale/100)>=36)physicalHits++;
      if(Math.round(armour*scale/100)>=91)armourHits++;
    }
    const probability=physicalHits*armourHits/(45*45);if(!probability)continue;
    const divines=1/pRoll,prepareCost=divines*divine;
    result.push({targets,probability,divines,prepareCost,total:(affixMean+prepareCost+omen+divine)/probability});
  }
  return result.sort((a,b)=>a.total-b.total);
}
export interface CompletionOutcome {p:number;cost:number;risky:number;materials:Record<string,number>;steps:PlanStep[]}
export function completionOutcomes(input:PlanInput,state:ItemState,candidate:Candidate):CompletionOutcome[]{
  const spec=input.completion;if(!spec)return[];
  const fixed=fixedMaterials(input,candidate);if(fixed.cost==null)return[];
  const rowCost=(rows:{name:string;quantity:number}[])=>rows.reduce((n,r)=>n+fresh(input,r.name)!*r.quantity,0);
  let fixedTrace:PlanStep[]|undefined;
  const fixedSteps=()=>{
    if(fixedTrace)return fixedTrace;
  const preparation=step(state,'Prepare quality and augment socket',fixed.rows.filter(r=>r.name!==fixed.augment),rowCost(fixed.rows.filter(r=>r.name!==fixed.augment)),'Raise armour quality to '+spec.quality+'% before the final locking step. Socket preparation is charged only when no socket is recorded. Scrap count uses an explicitly labelled item-level model.');
  preparation.after.armourQuality=spec.quality;preparation.after.augmentSockets=1;
  const rune=step(preparation.after,'Socket '+fixed.augment,fixed.rows.filter(r=>r.name===fixed.augment),rowCost(fixed.rows.filter(r=>r.name===fixed.augment)),'The preservation table accounts for every effect of the original augment; no second socket is assumed.');rune.after.augments=[fixed.augment];
    return fixedTrace=[preparation,rune];
  };
  const materials=Object.fromEntries(fixed.rows.map(r=>[r.name,r.quantity]));
  if(!spec.sanctify){const f=numericalFinish(input,state);if(f.cost==null)return[];return[{p:1,cost:fixed.cost+f.cost,risky:f.p<1?1:0,materials:{...materials,...(f.quantity?{'Divine Orb':f.quantity}:{})},get steps(){return fixedSteps();}}];}
  const sanc=spec.sanctify,divine=fresh(input,'Divine Orb'),omen=fresh(input,'Omen of Sanctification');
  if(!input.allowEstimates||input.objective==='guaranteed'||divine==null||omen==null)return[];
  const lock=fresh(input,"Hinekora's Lock"),canPreview=lock!=null&&divineResetSafe(input,state);
  const choices:{setup:ReturnType<typeof numericalSetups>[number];p:number;cost:number;locked:boolean;quantity:number;locks:number;resets:number}[]=[];
  for(const setup of numericalSetups(input,state)){
    const quantity=setup.ready?0:1/setup.pRoll,prepFee=quantity*divine;
    if(setup.plain)choices.push({setup,p:setup.q,cost:fixed.cost+prepFee+omen+divine,locked:false,quantity,locks:0,resets:0});
    if(canPreview){const locks=1/setup.q,resets=(1-setup.q)/setup.q/setup.pRoll;choices.push({setup,p:1,cost:fixed.cost+prepFee+locks*lock!+resets*divine+omen+divine,locked:true,quantity,locks,resets});}
  }
  // A more expensive finish with no greater success probability cannot win at
  // any restart valuation. Build full step traces only for nondominated costs.
  choices.sort((a,b)=>a.cost-b.cost||b.p-a.p);let bestP=-1;
  const result:CompletionOutcome[]=[];
  for(const choice of choices){
    if(choice.p<=bestP+1e-14)continue;bestP=choice.p;
    const {setup,quantity,locks,resets,locked}=choice;
    let trace:PlanStep[]|undefined;
    const buildSteps=()=>{
      if(trace)return trace;
    const [preparation,rune]=fixedSteps();
    const checks=Object.entries(setup.floors).map(([id,values])=>input.data.mods.find(m=>m.id===id)!.lines.join(' / ')+' >= '+values.join(' to ')).join('; ');
    const prep=step(state,setup.ready?'Inspect the preparation values':'Roll the preparation values',quantity?[{name:'Divine Orb',quantity}]:[],quantity*divine,'Preparation checkpoints: '+checks+'. These are optimized intermediate values, not weaker final requirements. Frozen final stats remain fixed. Joint numeric-roll odds use the stated uniform-roll estimate.');
    prep.kind=setup.ready?'prepare':'roll';prep.probability=setup.ready?1:setup.pRoll;prep.chanceLabel=setup.ready?'Verified starting values meet this setup':'Estimated chance per Divine to meet all preparation checkpoints';prep.onMiss='Reroll only while ordinary rerolls preserve every achieved required stat. Check all preparation values together before the final step.';
    const before=structuredClone(rune.after),after=structuredClone(before);after.sanctified=true;
    const finalChecks=Object.entries(sanc.finalFloors).map(([id,values])=>input.data.mods.find(m=>m.id===id)!.lines.join(' / ')+' >= '+values.join(' to ')).join('; ');
    const finish:PlanStep={kind:'sanctify',label:'Sanctify after checking the protected floors',currencies:['Omen of Sanctification','Divine Orb'],quantities:{'Omen of Sanctification':1,'Divine Orb':1},probability:locked?1:setup.q,chanceLabel:locked?'Commit only the already verified successful preview':'Estimated chance to pass every final numerical check',cost:omen+divine,before,after,onMiss:locked?'Never commit a failed preview. Stop if the real item differs.':'The item is locked after this attempt. Keep or sell a miss; replace the starting item rather than spend more on it. Every replacement is priced.',note:'Final checks: '+finalChecks+'; '+spec.quality+'% armour quality, '+fixed.augment+' and displayed Armour '+spec.defenceFloor?.armour+'+. Independent uniform integer 78-122% modifier scales are estimates, not measured game weights. Physical endpoints share a scale; results round to the nearest integer. Native +2 Melee remains +2. '+(locked?'Inspect every final value before committing; weaker preparation tiers are accepted only through a passing preview.':'This unpreviewed setup preserves all already-achieved final stats even on its worst scale; missing numerical goals can still fail.')};
    const steps=[prep,preparation,rune];
    if(locked){
      const preview=step(rune.after,'Preview Sanctification before committing',[{name:"Hinekora's Lock",quantity:locks},...(resets?[{name:'Divine Orb',quantity:resets}]:[])],locks*lock!+resets*divine,'Use a Lock, activate Omen of Sanctification and preview the Divine. Commit only if EVERY final stat, rune and defence check passes: '+finalChecks+'. On rejection, disable the Sanctification omen, use ordinary Divines to clear foresight and restore every listed preparation checkpoint, then try a new Lock. All expected Locks and reset Divines are included. Reset safety is checked against entire tier ranges; spending and preview counts remain random.');
      preview.kind='roll';preview.probability=setup.q;preview.chanceLabel='Estimated chance per preview to pass every final check';preview.onMiss='Do not Sanctify a rejected preview. Disable the omen before clearing foresight with an ordinary Divine, restore preparation values, then retry.';steps.push(preview);
    }
    steps.push(finish);
      return trace=steps;
    };
    result.push({p:choice.p,cost:choice.cost,risky:(setup.ready?1:2),materials:{...materials,'Divine Orb':quantity+resets+1,'Omen of Sanctification':1,...(locked?{"Hinekora's Lock":locks}:{})},get steps(){return buildSteps();}});
  }
  return result;
}
export function applyCompletion(input:PlanInput,route:RouteResult):RouteResult{
  if(!input.completion)return route;
  // Completion costs/probabilities are integrated in the sequence solver's
  // terminal nodes, including all accepted native/crafted outcomes. Never
  // append a chosen branch's cost to an already averaged route.
  route.estimatedWeights=true;route.successWithinBudget=null;route.p50Cost=null;route.p90Cost=null;
  route.warnings.push('The original source effects are preserved by an explicit legal alternative. Quality, augment socket and rune costs are included. Unknown starting quality/socket metadata is budgeted conservatively. Quality consumption uses the CoE item-level estimate.');
  if(input.completion.sanctify)route.warnings.push('Compared nondominated numerical preparation tiers and checkpoints inside the weighted policy search. The full expected total includes every accepted preview, safe reset or unpreviewed Sanctification miss, replacement seed, affix craft, Divine preparation, quality, socket, rune and final currency. Uniform preparation and Sanctification odds are conservative model estimates; this is the cheapest verified modeled policy, not an exhaustive market guarantee.');
  return route;
}
export function matchesCompletion(state:ItemState,targets:Target[],completion:CompletionSpec,input:Pick<PlanInput,'data'|'variant'>){
  const allowed=[completion.augment,...(completion.augmentAlternatives??[])];
  if(!allowed.some(a=>state.augments?.some(n=>normalized(n)===normalized(a))))return false;
  if(completion.defenceFloor){for(const key of ['armour','evasion'] as const){const floor=completion.defenceFloor[key];if(floor!=null&&!(state.defences?.[key]!>=floor))return false;}}
  else if((state.armourQuality??0)<completion.quality)return false;
  if(completion.sanctify){return Object.entries(completion.sanctify.finalFloors).every(([id,minimum])=>{const wanted=input.data.mods.find(m=>m.id===id);const row=state.mods.find(r=>{const actual=input.data.mods.find(m=>m.id===r.mod);return !r.unrevealed&&(r.mod===id||actual?.section==='crafted'&&actual.kind===wanted?.kind&&JSON.stringify(actual.lines)===JSON.stringify(wanted.lines)&&actual.family.some(f=>wanted.family.includes(f)));});return row?.values?.length===minimum.length&&minimum.every((n,i)=>row.values![i]>=n);});}
  return targets.every(t=>{
    const tier=input.data.mods.find(m=>m.id===t.mod)?.tiers[input.variant]?.find(r=>r.tier===t.tier),floor=t.rollFloor??tier?.values.map(v=>Math.min(...v));
    return !!floor?.length&&state.mods.some(r=>satisfies(r,t,input.data,input.variant)&&r.values?.length===floor.length&&floor.every((v,i)=>r.values![i]>=v));
  });
}
// These finishing recipes are reviewed source alternatives. Reject a modified
// recipe instead of allowing a stale bookmark to silently weaken its proof.
export function validateCompletion(input:PlanInput){
  const c=input.completion;if(!c)return;
  const fail=()=>{throw new Error('The legal alternative no longer matches its reviewed stat-preservation recipe. Reopen the build equipment to restore it.');};
  if(c.quality!==20||!Array.isArray(c.proof)||!c.proof.length||c.proof.some(p=>!p.stat||!p.required||!p.provided||!p.method))fail();
  const target=(id:string,tier:number,floor?:number[],exact=false)=>input.targets.some(t=>t.mod===id&&t.tier===tier&&!!t.exactTier===exact&&JSON.stringify(t.rollFloor)===JSON.stringify(floor));
  if(!c.sanctify){
    if(input.data.class!=='Helmets'||input.baseName!=='Shielded Helm'||c.augment!=='Greater Stone Rune'||(c.augmentAlternatives??[]).some(n=>n!=='Perfect Stone Rune')||c.defenceFloor?.armour!==181||c.defenceFloor?.evasion!==163||input.targets.length!==5||![['prefix-to-maximum-life',5],['prefix-increased-armour-and-evasion',3],['suffix-to-cold-resistance',4],['suffix-to-dexterity',4],['suffix-to-fire-resistance',6]].every(([id,tier])=>target(String(id),Number(tier),id==='prefix-increased-armour-and-evasion'?[70]:id==='suffix-to-fire-resistance'?[18]:undefined)))fail();
    return;
  }
  const s=c.sanctify,physical='prefix-adds-to-physical-damage-to-attacks',armour='prefix-increased-armour',melee='suffix-to-level-of-all-melee-skills';
  const floors={'prefix-to-maximum-life':[120],[physical]:[21,36],[armour]:[91],'suffix-of-armour-also-applies-to-elemental-damage':[32],'suffix-to-chaos-resistance':[16],[melee]:[2]};
  if(input.data.class!=='Gloves'||input.baseName!=='Massive Mitts'||input.variant!=='str'||c.augment!=='Rune of Renown'||c.augmentAlternatives?.length||c.defenceFloor?.armour!==428||s.physicalMod!==physical||s.armourMod!==armour||s.requiredFracture!==melee||input.targets.length!==6||!target('prefix-to-maximum-life',1,[154])||!target(physical,1,[18,30])||!target(armour,3,[75],true)||!target('suffix-of-armour-also-applies-to-elemental-damage',1,[42])||!target('suffix-to-chaos-resistance',1,[21])||!target(melee,1)||Object.keys(s.finalFloors).length!==6||!Object.entries(floors).every(([id,values])=>JSON.stringify(s.finalFloors[id])===JSON.stringify(values))||![['prefix-to-maximum-life',2],[armour,2],['suffix-of-armour-also-applies-to-elemental-damage',2],['suffix-to-chaos-resistance',3],[melee,1]].every(([id,tier])=>s.protectedTargets.some(t=>t.mod===id&&t.tier===tier&&!t.exactTier)))fail();
}
