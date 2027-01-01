import {numericalSetups} from '../../src/web/crafting/sanctify-plans';
import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {mapBuildEquipment} from '../../src/web/crafting/build-import';
import {legalAlternative} from '../../src/web/crafting/legal-alternatives';
import {divineResetSafe} from '../../src/web/crafting/lock';
import {completionOutcomes,matchesCompletion,scrapUses} from '../../src/web/crafting/completion';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {validatePlan,optimize} from '../../src/web/crafting/engine';
import {fromTradeItem} from '../../src/web/crafting/items';
import {selectPartialCandidates,makeQuery,purchasedFractureMatches} from '../../src/web/crafting/trade-search';
import {normalMods,affixCaps} from '../../src/web/crafting/model';
import {eligibleTiers} from '../../src/web/crafting/pool';
import {allMaterialNames} from '../../src/web/crafting/methods';
import type {Candidate,ClassData,ItemState,PlanInput} from '../../src/web/crafting/model';
import type {MobaBuild} from '../../../shared/mobalytics';
const build=JSON.parse(readFileSync('specs/crafting/fixtures/mobalytics-eviscerate.json','utf8')) as MobaBuild;
const quote=(value:number)=>({value,source:'Explicit synthetic completion test',observedAt:Date.now()});
function fixture(gloves=true){
 const data=JSON.parse(readFileSync('public/crafting/'+(gloves?'gloves':'helmets')+'.json','utf8')) as ClassData;
 const source=build.variants.find(v=>v.id===(gloves?'9':'6'))!.equipment.find(i=>i.name===(gloves?'Massive Mitts':'Shielded Helm'))!;
 const original=structuredClone(source),plan=mapBuildEquipment(source,data),variant=data.bases.find(b=>b.name===plan.baseName)!.variant;
 const input:PlanInput={data,baseName:plan.baseName!,variant,itemLevel:100,targets:plan.targets,completion:plan.completion,candidates:[],prices:{'Divine Orb':quote(1),'Omen of Sanctification':quote(2),"Armourer's Scrap":quote(.01),"Artificer's Orb":quote(.1),'Rune of Renown':quote(.4),'Greater Stone Rune':quote(.4),'Perfect Stone Rune':quote(.2)},budget:5000,trials:100,seed:1,allowEstimates:true,objective:'safe'};
 const state:ItemState={rarity:'Rare',mods:input.targets.map(t=>({mod:t.mod,tier:t.tier,...(t.mod===input.completion?.sanctify?.requiredFracture?{fractured:true}:{})}))};
 const candidate:Candidate={id:'prepared',label:input.baseName,kind:'partial',baseName:input.baseName,itemLevel:100,price:100,state};input.candidates=[candidate];
 return{input,state,candidate,plan,source,original};
}
describe('reviewed effect-preserving alternatives',()=>{
 it('keeps source records and every original effect on all three items',()=>{
  let count=0;for(const v of build.variants)for(const item of v.equipment){if(!['Shielded Helm','Massive Mitts'].includes(item.name))continue;const data=JSON.parse(readFileSync('public/crafting/'+(item.name==='Shielded Helm'?'helmets':'gloves')+'.json','utf8'));const before=structuredClone(item),p=mapBuildEquipment(item,data);if(!p.completion)continue;count++;expect(p.item).toEqual(before);expect(p.unmatched).toEqual([]);expect(p.status).toBe('ready');expect(p.completion.proof.length).toBe(item.name==='Shielded Helm'?7:8);}
  expect(count).toBe(3);
 });
 it('does not reuse the proof for new, stronger or additional source effects',()=>{
  for(const gloves of [false,true]){const {input,source}=fixture(gloves),modified=structuredClone(source);modified.descriptions[0].text='+99% to Chaos Resistance';expect(legalAlternative(modified,input.data,input.variant)).toBeUndefined();}
 });
 it('rejects a stale or weakened stored completion recipe',()=>{
  const {input}=fixture();expect(()=>validatePlan(input)).not.toThrow();input.completion!.sanctify!.finalFloors['prefix-adds-to-physical-damage-to-attacks']=[12,22];expect(()=>validatePlan(input)).toThrow('preservation');
  const other=fixture().input;other.targets.find(t=>t.exactTier)!.exactTier=false;expect(()=>validatePlan(other)).toThrow('preservation');
 });
 it('charges quality, socket and the cheapest qualifying rune, without double charging existing preparation',()=>{
  const {input,state,candidate}=fixture(false),rows=completionOutcomes(input,state,candidate);expect(rows).toHaveLength(1);expect(rows[0].materials['Perfect Stone Rune']).toBe(1);expect(rows[0].materials["Artificer's Orb"]).toBe(1);expect(rows[0].cost).toBeCloseTo(scrapUses(100,20)*.01+.1+.2+2);
  candidate.state={...state,armourQuality:20,augmentSockets:1,augments:['Greater Stone Rune']};expect(completionOutcomes(input,state,candidate)[0].cost).toBe(2);
 });
 it('does not treat absent or stale finishing prices as free',()=>{
  for(const name of ['Divine Orb','Omen of Sanctification',"Armourer's Scrap","Artificer's Orb",'Rune of Renown']){const {input,state,candidate}=fixture();delete input.prices[name];expect(completionOutcomes(input,state,candidate)).toEqual([]);input.prices[name]={...quote(1),observedAt:Date.now()-36*60000};expect(optimizeSequence(input,candidate)).toBeNull();}
 });
 it('compares lower helmet tiers plus numerical finishing against stronger already-sufficient tiers',()=>{
  const {input,candidate}=fixture(false);candidate.price=1;
  const higher=structuredClone(candidate);higher.id='higher';higher.price=2;higher.state.mods.find(r=>r.mod==='prefix-increased-armour-and-evasion')!.tier=2;higher.state.mods.find(r=>r.mod==='suffix-to-fire-resistance')!.tier=5;input.candidates.push(higher);
  const result=optimize(input);expect(result.routes[0].candidate.id).toBe('higher');expect(result.routes[0].materials.some(m=>m.name==='Divine Orb')).toBe(false);
  const lower=result.routes.find(r=>r.candidate.id==='prepared')!;expect(lower.materials.find(m=>m.name==='Divine Orb')!.perSuccess).toBeCloseTo(2);expect(lower.expectedCost!-result.routes[0].expectedCost!).toBeCloseTo(1);
  higher.price=5;expect(optimize(input).routes[0].candidate.id).toBe('prepared');
 });
 it('compares nondominated numerical checkpoints without changing any final floor',()=>{
  const {input,state,candidate}=fixture(),before=structuredClone(input.completion!.sanctify!.finalFloors),setups=numericalSetups(input,state),options=completionOutcomes(input,state,candidate);
  expect(options.length).toBeGreaterThan(0);expect(setups.some(s=>s.floors[input.completion!.sanctify!.physicalMod]?.[0]===17)).toBe(true);expect(input.completion!.sanctify!.finalFloors).toEqual(before);
  for(const a of options)for(const b of options)if(a!==b)expect(b.cost<=a.cost&&b.p>=a.p).toBe(false);
  // Nearest-integer rounding needs 41 elemental-armour and 20 chaos, not 42/21.
  for(let scale=78;scale<=122;scale++){expect(Math.round(41*scale/100)).toBeGreaterThanOrEqual(32);expect(Math.round(20*scale/100)).toBeGreaterThanOrEqual(16);}
 });
 it('includes failed Sanctifications and every replacement seed and preparation in the selected expected total',()=>{
  const {input,state,candidate}=fixture(),options=completionOutcomes(input,state,candidate),expected=Math.min(...options.map(o=>(candidate.price+o.cost)/o.p));
  const route=optimizeSequence(input,candidate)!;expect(route.expectedCost).toBeCloseTo(expected);expect(route.expectedCost).toBeCloseTo(route.attemptCost/route.probability);expect(route.probability).toBeLessThan(1);expect(route.randomSteps).toBe(2);
  const finish=route.plan!.steps.at(-1)!;expect(finish.kind).toBe('sanctify');expect(finish.onMiss).toContain('locked');expect(finish.probability).toBeCloseTo(route.probability);expect(route.materials.find(m=>m.name==='Omen of Sanctification')!.perSuccess).toBeCloseTo(1/route.probability);
  const costOfMaterials=route.materials.reduce((sum,m)=>sum+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(candidate.price/route.probability+costOfMaterials);
 });
 it('compares optional fractures without forcing a Melee lock and still labels Sanctification RNG',()=>{
  const {input,candidate}=fixture();candidate.state.mods.forEach(r=>delete r.fractured);
  const plain=optimizeSequence(input,candidate)!;expect(plain).not.toBeNull();expect(plain.plan!.steps.some(s=>s.kind==='fracture')).toBe(false);
  input.prices['Fracturing Orb']=quote(3);const compared=optimizeSequence(input,candidate)!;expect(compared.expectedCost!).toBeLessThanOrEqual(plain.expectedCost!+1e-7);
  input.objective='guaranteed';expect(optimizeSequence(input,candidate)).toBeNull();input.objective='safe';input.allowEstimates=false;expect(optimizeSequence(input,candidate)).toBeNull();
 });
 it('does not remove an already-met T2 armour goal to force the lower-tier Sanctification setup',()=>{
  const {input,candidate}=fixture();candidate.state.mods.find(r=>r.mod==='prefix-increased-armour')!.tier=2;input.prices['Orb of Annulment']=quote(.01);input.prices['Omen of Sinistral Annulment']=quote(.01);input.prices['Exalted Orb']=quote(.01);expect(optimizeSequence(input,candidate)).toBeNull();
 });
 it('checks actual final values, rune and displayed defences on finished listings',()=>{
  const {input,state}=fixture(),spec=input.completion!;state.mods.forEach(r=>r.values=spec.sanctify!.finalFloors[r.mod]);state.augments=['Rune of Renown'];state.defences={armour:428};
  expect(matchesCompletion(state,input.targets,spec,input)).toBe(true);
  const missing=structuredClone(state);delete missing.mods[0].values;expect(matchesCompletion(missing,input.targets,spec,input)).toBe(false);
  for(const [id,values]of Object.entries(spec.sanctify!.finalFloors)){const bad=structuredClone(state);bad.mods.find(r=>r.mod===id)!.values=values.map((v,i)=>i===0?v-1:v);expect(matchesCompletion(bad,input.targets,spec,input)).toBe(false);}
  const bad=structuredClone(state);bad.defences!.armour=427;expect(matchesCompletion(bad,input.targets,spec,input)).toBe(false);state.augments=[];expect(matchesCompletion(state,input.targets,spec,input)).toBe(false);
 });
 it('retains out-of-range final numeric values from trade instead of trusting tier labels',()=>{
  const {input}=fixture(),spec=input.completion!;
  const rows=input.targets.map(t=>{const m=input.data.mods.find(m=>m.id===t.mod)!,tier=m.tiers[input.variant].find(r=>r.tier===t.tier)!,values=[...spec.sanctify!.finalFloors[t.mod]];return{description:m.lines[0].replace(/#/g,()=>String(values.shift())),hash:'explicit.test',mods:[{name:tier.name,tier:'P'+tier.tier,level:tier.ilvl}]};});
  const state=fromTradeItem({identified:true,rarity:'Rare',sanctified:true,explicitMods:rows,properties:[{name:'Armour',values:[['428',0]]}],sockets:[{}],socketedItems:[{name:'Rune of Renown'}]} as never,input.data,input.variant,false);
  expect(matchesCompletion(state,input.targets,spec,input)).toBe(true);expect(state.mods.find(r=>r.mod===spec.sanctify!.physicalMod)!.values).toEqual([21,36]);
 });
 it('rejects a finished helmet whose Sanctified Life fell below the source even when its tier label still qualifies',()=>{
  const {input,state}=fixture(false);state.augments=['Greater Stone Rune'];state.defences={armour:197,evasion:177};state.sanctified=true;
  state.mods.forEach(r=>{const t=input.targets.find(t=>t.mod===r.mod)!;r.values=t.rollFloor??input.data.mods.find(m=>m.id===r.mod)!.tiers[input.variant].find(v=>v.tier===r.tier)!.values.map(v=>Math.min(...v));});
  expect(matchesCompletion(state,input.targets,input.completion!,input)).toBe(true);state.mods.find(r=>r.mod==='prefix-to-maximum-life')!.values=[79];expect(matchesCompletion(state,input.targets,input.completion!,input)).toBe(false);
 });
 it('can price full six-mod acquisition from a clean glove base, with optional fractures and full finishing costs',()=>{
  const {input,candidate}=fixture();candidate.state={rarity:'Normal',mods:[]};candidate.kind='scratch';candidate.price=1;input.prices=Object.fromEntries(allMaterialNames(input).map(n=>[n,quote(.01)]));
  const route=optimizeSequence(input,candidate);expect(route).not.toBeNull();expect(route!.expectedCost).toBeGreaterThan(1);expect(route!.warnings.some(w=>w.includes('calculation limit'))).toBe(false);expect(route!.plan!.steps.at(-1)!.kind).toBe('sanctify');const priced=1/route!.probability+route!.materials.reduce((sum,m)=>sum+m.perSuccess!*input.prices[m.name]!.value,0);expect(Math.abs(priced-route!.expectedCost!)/priced).toBeLessThan(1e-10);
 },180000);
 it('accepts verified frozen final floors instead of demanding the unfrozen preparation buffer',()=>{
  const {input,state,candidate}=fixture(),life=state.mods.find(r=>r.mod==='prefix-to-maximum-life')!;life.tier=2;life.fractured=true;life.values=[120];
  const options=completionOutcomes(input,state,candidate);expect(options.length).toBeGreaterThan(0);const route=optimizeSequence(input,candidate);expect(route).not.toBeNull();expect(route!.plan!.steps[0].note).not.toContain('maximum Life ≥ 154');
  life.values=[119];expect(completionOutcomes(input,state,candidate)).toEqual([]);expect(optimizeSequence(input,candidate)).toBeNull();
 });
 it('keeps sufficient fractured armour fixed and removes its Sanctification gamble',()=>{
  const {input,state,candidate}=fixture(),armour=state.mods.find(r=>r.mod===input.completion!.sanctify!.armourMod)!;armour.tier=1;armour.fractured=true;armour.values=[100];
  const options=completionOutcomes(input,state,candidate);expect(options.length).toBeGreaterThan(0);expect(Math.max(...options.map(o=>o.p))).toBeCloseTo(Array.from({length:45},(_,i)=>78+i).filter(s=>Math.round(19*s/100)>=21&&Math.round(32*s/100)>=36).length/45);expect(optimizeSequence(input,candidate)).not.toBeNull();
 });
 it('does not let cheap impossible multi-fractures crowd out usable melee bases',()=>{
  const {input,candidate}=fixture(),rows=JSON.parse(readFileSync('specs/crafting/fixtures/live-armour-hybrids.json','utf8'));
  const bad={...candidate,id:'blocked',price:25,state:fromTradeItem(rows[1].item,input.data,input.variant)},good={...candidate,id:'clean',price:100,state:{rarity:'Rare' as const,mods:[{mod:input.completion!.sanctify!.requiredFracture,tier:1,fractured:true,values:[2]}]}};
  expect(selectPartialCandidates([bad,good],input.targets,input.data,input.variant,true,false,input.completion).map(c=>c.id)).toEqual(['clean']);
  const seed:Candidate=structuredClone(good);seed.id='pre-fracture';seed.state.rarity='Magic';seed.state.mods[0].fractured=false;seed.price=1;const many=Array.from({length:12},(_,i)=>({...good,id:'fracture-'+i,price:35+i}));expect(selectPartialCandidates([...many,seed],input.targets,input.data,input.variant,true,false,input.completion).some(c=>c.id===seed.id)).toBe(true);
  const lockedArmour=structuredClone(good);lockedArmour.id='valuable-double-fracture';lockedArmour.price=10000;lockedArmour.state.mods.push({mod:input.completion!.sanctify!.armourMod,tier:1,fractured:true,values:[100]});expect(selectPartialCandidates([...many,lockedArmour],input.targets,input.data,input.variant,true,false,input.completion).some(c=>c.id===lockedArmour.id)).toBe(true);
 });
 it('charges no preparation rerolls when actual partial-item values already meet a setup',()=>{
  const {input,state,candidate}=fixture();state.mods.forEach(r=>{const t=input.targets.find(t=>t.mod===r.mod)!,ranges=input.data.mods.find(m=>m.id===r.mod)!.tiers[input.variant].find(t=>t.tier===r.tier)!.values;r.values=ranges.map((v,i)=>Math.max(Math.min(...v),t.rollFloor?.[i]??Math.min(...v)));});
  const options=completionOutcomes(input,state,candidate);const ready=options.find(o=>o.materials['Divine Orb']===1)!;expect(ready).toBeDefined();expect(ready.steps[0].currencies).toEqual([]);expect(ready.steps[0].label).toContain('Inspect');
  const route=optimizeSequence(input,candidate)!;expect(route.expectedCost).toBeCloseTo(Math.min(...options.map(o=>(candidate.price+o.cost)/o.p)));expect(route.randomSteps).toBeGreaterThanOrEqual(1);
 });
 it('searches the exact native armour band for a rerollable partial, without capping final fractured stats',()=>{
  const {input}=fixture(),t=input.targets.find(t=>t.exactTier)!,maps={classes:{Gloves:{[t.mod]:{ids:['explicit.armour']}}}};
  const q=makeQuery(input.data,input.variant,input.baseName,input.itemLevel,[{...t,rollFloor:undefined}],maps,'finished');expect(q.query.stats[0].filters[0].value).toEqual({min:68,max:79});
  const done=makeQuery(input.data,input.variant,input.baseName,input.itemLevel,[{...t,exactTier:false,rollFloor:[91]}],maps,'finished');expect(done.query.stats[0].filters[0].value).toEqual({min:91});
 });
 it('compares full Lock-preview/reset costs against replacing a costly completed affix set',()=>{
  const {input,state,candidate}=fixture();input.prices["Hinekora's Lock"]=quote(720);candidate.price=1000000;
  expect(divineResetSafe(input,state)).toBe(true);const options=completionOutcomes(input,state,candidate),locked=options.find(o=>o.materials["Hinekora's Lock"]>0)!,pRoll=locked.steps[0].probability!,q=locked.steps.at(-2)!.probability!;
  expect(locked.p).toBe(1);expect(locked.materials['Divine Orb']).toBeCloseTo(1/(q*pRoll)+1);expect(locked.materials["Hinekora's Lock"]).toBeCloseTo(1/q);expect(locked.materials['Omen of Sanctification']).toBe(1);
  expect(locked.steps.at(-2)!.probability).toBe(q);expect(locked.steps.at(-1)!.probability).toBe(1);expect(locked.steps.at(-2)!.onMiss).toContain('Disable the omen');
  const route=optimizeSequence(input,candidate)!;expect(route.probability).toBeCloseTo(1);expect(route.randomSteps).toBeGreaterThan(0);expect(route.expectedCost).toBeLessThan(2000000);expect(route.materials.some(m=>m.name==="Hinekora's Lock")).toBe(true);
  const checked=candidate.price/route.probability+route.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(checked);
 });
 it('uses preview protection for a costly missing modifier without presenting random previews as finite guarantees',()=>{
  const {input,candidate}=fixture();candidate.price=1000000;candidate.state.mods=candidate.state.mods.filter(r=>r.mod!=='prefix-to-maximum-life');input.prices['Exalted Orb']=quote(.01);input.prices["Hinekora's Lock"]=quote(720);
  const route=optimizeSequence(input,candidate)!;expect(route.plan!.steps.some(s=>s.label==='Preview the modifier before committing')).toBe(true);expect(route.plan!.steps.some(s=>s.chanceLabel.startsWith('Random preview')&&s.probability!<1)).toBe(true);expect(route.plan!.steps.every(s=>s.protectionChance===1||s.kind==='sanctify')).toBe(true);
  const checked=candidate.price/route.probability+route.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(checked);
 });
 it('rejects preview reset loops when ranges could lose an achieved final stat or no variable roll remains',()=>{
  const {input,state}=fixture();state.mods.find(r=>r.mod===input.completion!.sanctify!.armourMod)!.tier=2;expect(divineResetSafe(input,state)).toBe(false);
  state.mods=state.mods.filter(r=>r.mod===input.completion!.sanctify!.requiredFracture);expect(divineResetSafe(input,state)).toBe(false);
 });
 it('prices Lock-protected removal of blocking junk without annulling required mods',()=>{
  const {input,candidate}=fixture();candidate.state.mods=candidate.state.mods.filter(r=>r.mod!=='prefix-adds-to-physical-damage-to-attacks');const junk=input.data.mods.find(m=>m.id==='prefix-adds-to-fire-damage-to-attacks')!;candidate.state.mods.push({mod:junk.id,tier:1});candidate.price=1000000;input.prices['Orb of Annulment']=quote(.01);input.prices['Exalted Orb']=quote(.01);input.prices["Hinekora's Lock"]=quote(720);
  expect(divineResetSafe(input,candidate.state)).toBe(true);const route=optimizeSequence(input,candidate)!;expect(route).not.toBeNull();expect(route.plan!.steps.some(s=>s.label==='Preview removal of the blocking modifier')).toBe(true);expect(route.plan!.steps.filter(s=>s.label.startsWith('Preview')).every(s=>s.protectionChance===1)).toBe(true);
  const checked=candidate.price/route.probability+route.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(checked);
 });
 it('keeps stronger native T1 armour and requires a successful Lock preview instead of forcing a downgrade',()=>{
  const {input,state,candidate}=fixture(),armour=state.mods.find(r=>r.mod===input.completion!.sanctify!.armourMod)!;armour.tier=1;armour.values=[100];
  expect(optimizeSequence(input,candidate)).toBeNull();input.prices["Hinekora's Lock"]=quote(720);const options=completionOutcomes(input,state,candidate);expect(options).toHaveLength(1);expect(options.every(o=>o.p===1&&o.materials["Hinekora's Lock"]>0)).toBe(true);
  const route=optimizeSequence(input,candidate)!;expect(route).not.toBeNull();expect(route.plan!.steps.at(-2)!.label).toBe('Preview Sanctification before committing');expect(route.plan!.steps.at(-1)!.probability).toBe(1);expect(route.materials.find(m=>m.name==='Omen of Sanctification')!.perSuccess).toBeCloseTo(1);
  const tier=input.data.mods.find(m=>m.id===armour.mod)!.tiers[input.variant].find(t=>t.tier===1)!;expect(Math.min(...tier.values[0])).toBeGreaterThanOrEqual(91);const checked=candidate.price/route.probability+route.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(checked);
 });
 it('can stop an expensive finishing branch instead of forcing its cost into every accepted affix roll',()=>{
  const {input,candidate}=fixture(false),armour='prefix-increased-armour-and-evasion';candidate.price=0;candidate.state.mods=candidate.state.mods.filter(r=>r.mod!==armour);input.prices['Exalted Orb']=quote(.01);
  const byId=new Map(input.data.mods.map(m=>[m.id,m])),families=new Set(candidate.state.mods.flatMap(r=>byId.get(r.mod)!.family)),caps=affixCaps(input.data,input.baseName);
  const pool=normalMods(input.data,input.variant).flatMap(mod=>candidate.state.mods.filter(r=>byId.get(r.mod)!.kind===mod.kind).length<caps[mod.kind]&&!mod.family.some(f=>families.has(f))?eligibleTiers(mod,input.variant,candidate.itemLevel,0).map(tier=>({mod,tier})):[]),total=pool.reduce((n,e)=>n+e.tier.weight!,0),pHigh=pool.filter(e=>e.mod.id===armour&&e.tier.tier<=2).reduce((n,e)=>n+e.tier.weight!/total,0);
  const high={...candidate.state,mods:[...candidate.state.mods,{mod:armour,tier:2}]},low={...candidate.state,mods:[...candidate.state.mods,{mod:armour,tier:3}]},highCost=completionOutcomes(input,high,candidate)[0].cost,lowCost=completionOutcomes(input,low,candidate)[0].cost,expected=.01/pHigh+highCost;
  expect(expected).toBeLessThan(lowCost);const route=optimizeSequence(input,candidate)!;expect(route.probability).toBeCloseTo(pHigh);expect(route.expectedCost).toBeCloseTo(expected);
 });
 it('uses the rounded 20 Chaos buffer without lowering the required16 stat',()=>{
  const {input,state,candidate}=fixture(),chaos=state.mods.find(r=>r.mod==='suffix-to-chaos-resistance')!;chaos.tier=2;chaos.values=[21];const options=completionOutcomes(input,state,candidate);expect(options.length).toBeGreaterThan(0);expect(optimizeSequence(input,candidate)).not.toBeNull();
  const ordinary=fixture(),old=completionOutcomes(ordinary.input,ordinary.state,ordinary.candidate)[0];expect(options.map(o=>({p:o.p,cost:o.cost}))).toEqual(completionOutcomes(ordinary.input,ordinary.state,ordinary.candidate).map(o=>({p:o.p,cost:o.cost})));const tier=input.data.mods.find(m=>m.id===chaos.mod)!.tiers[input.variant].find(t=>t.tier===2)!;expect(Math.min(...tier.values[0])).toBeGreaterThanOrEqual(16);
  chaos.tier=3;chaos.values=[19];expect(optimizeSequence(input,candidate)).toBeNull();
 });
 it('reads real trade API markup in quality and defence property labels',()=>{
  const {input}=fixture(false);
  const state=fromTradeItem({identified:true,rarity:'Normal',properties:[{name:'[Quality]',values:[['+20%',1]],type:6},{name:'[Armour]',values:[['256',1]],type:16},{name:'[Evasion|Evasion Rating]',values:[['230',1]],type:17}],extended:{ar:307,ev:276}} as never,input.data,input.variant);
  expect(state.armourQuality).toBe(20);expect(state.defences).toEqual({armour:256,evasion:230});
  const candidate={...fixture(false).candidate,state:{...fixture(false).state,...state,rarity:'Rare' as const,mods:fixture(false).state.mods,augmentSockets:1,augments:['Greater Stone Rune']}};
  const outcomes=completionOutcomes(input,candidate.state,candidate);expect(outcomes[0].materials["Armourer's Scrap"]).toBeUndefined();expect(outcomes[0].materials["Artificer's Orb"]).toBeUndefined();
 });

 it('keeps live compound armour/life lines together as one affix',()=>{
  const rows=JSON.parse(readFileSync('specs/crafting/fixtures/live-armour-hybrids.json','utf8'));const {input}=fixture();
  const magic=fromTradeItem(rows[0].item,input.data,input.variant);expect(magic.mods).toHaveLength(1);expect(magic.mods[0].mod).toBe('prefix-increased-armour-2');expect(magic.mods[0].values).toEqual([37,38]);
  const rare=fromTradeItem(rows[1].item,input.data,input.variant);expect(rare.mods).toHaveLength(6);expect(rare.mods.find(m=>m.mod==='prefix-increased-armour-2')!.fractured).toBe(true);expect(rare.mods.find(m=>m.mod==='suffix-to-level-of-all-melee-skills')!.fractured).toBe(true);
 });

});

describe('optional glove fracture alternatives',()=>{
 it('keeps +2 Melee unchanged at every legal Sanctification scale',()=>{
  for(let s=78;s<=122;s++)expect(Math.round(2*s/100)).toBe(2);
  const {input,state,candidate}=fixture();state.mods.forEach(r=>delete r.fractured);const options=completionOutcomes(input,state,candidate);expect(options.length).toBeGreaterThan(0);
  input.prices["Hinekora's Lock"]=quote(720);expect(completionOutcomes(input,state,candidate).some(o=>o.p===1&&o.steps.at(-2)?.label.includes('Preview Sanctification'))).toBe(true);
 });
 it('retains useful purchased armour fractures without requiring a second Melee fracture',()=>{
  const {input,candidate}=fixture();candidate.state.mods.forEach(r=>delete r.fractured);const armour=candidate.state.mods.find(r=>r.mod===input.completion!.sanctify!.armourMod)!;armour.tier=1;armour.fractured=true;armour.values=[100];
  expect(purchasedFractureMatches(candidate.state,input.targets.find(t=>t.mod===armour.mod)!,input)).toBe(true);expect(selectPartialCandidates([candidate],input.targets,input.data,input.variant,true,false,input.completion)).toHaveLength(1);const route=optimizeSequence(input,candidate)!;expect(route).not.toBeNull();expect(route.plan!.steps.some(s=>s.kind==='fracture')).toBe(false);expect(route.plan!.steps[0].note).not.toContain('Armour ≥');
  const price=candidate.price/route.probability+route.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(route.expectedCost).toBeCloseTo(price);
 });
 it('can fracture sufficient numeric armour at the end when that is cheaper than repeated finishes',()=>{
  const {input,candidate}=fixture();candidate.state.mods.forEach(r=>delete r.fractured);const armour=candidate.state.mods.find(r=>r.mod===input.completion!.sanctify!.armourMod)!;armour.tier=1;armour.values=[100];
  input.prices['Fracturing Orb']=quote(.001);const route=optimizeSequence(input,candidate)!;expect(route).not.toBeNull();const fracture=route.plan!.steps.find(s=>s.kind==='fracture')!;expect(fracture).toBeDefined();expect(fracture.after.mods.find(r=>r.mod===armour.mod)!.fractured).toBe(true);expect(fracture.chanceLabel).toContain('Armour');
 });
});
