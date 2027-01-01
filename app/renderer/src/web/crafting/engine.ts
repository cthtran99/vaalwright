import {applyCompletion,validateCompletion} from './completion';
import {addRollFinishing,rollProbability} from './roll-finishing';
import { affixCaps, normalMods, allMods, outcomeOf } from './model';
import { advancedRecipes, applySwap, applyFracture, applyForge, applyFlux, removable, removeOne } from './advanced';
import type { ActionContext } from './advanced';
import { buildConditionalRoutes, methodCoverage } from './methods';
import { canEnumerate, enumerateRecipe, EnumerationLimit } from './enumerate';
import {optimizeSequence} from './sequence';
import type {SequenceSession} from './sequence';
import type {FractureAction} from './fracture-setup';
import {eligibleTiers} from './pool';
import {goalPresent} from './goals';
import {compareRoutes} from './ranking';
import {planDesecration} from './desecration';
export {eligibleTiers} from './pool';
import type { Candidate, ClassData, ItemState, Mod, PlanInput, PlanResult, PlanStep, Recipe, RolledMod, RouteResult, Tier } from './model';

export function seededRandom(seed: number) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function validatePlan(input: PlanInput) {
  validateCompletion(input);
  if (!input.targets.length || input.targets.length > 6) throw new Error('Choose 1–6 required modifiers.');
  if (!Number.isInteger(input.itemLevel) || input.itemLevel < 1 || input.itemLevel > 100) throw new Error('Item level must be 1–100.');
  if (!Number.isFinite(input.budget) || input.budget < 0) throw new Error('Budget must be a non-negative number.');
  if (!Number.isInteger(input.trials) || input.trials < 100 || input.trials > 100000) throw new Error('Simulation size must be 100–100,000.');
  for(const target of input.targets)if(target.rollFloor&&(![1,2].includes(target.rollFloor.length)||target.rollFloor.some(n=>!Number.isInteger(n)||n<0)||input.data.mods.find(m=>m.id===target.mod)?.lines.length!==1||!rollProbability(input,target)))throw new Error('This numerical-roll goal is not supported.');
  const caps = affixCaps(input.data, input.baseName);
  const wanted = input.targets.map(t => {
    const mod = input.data.mods.find(m => m.id === t.mod);
    const guaranteed = [...input.data.essences, ...(input.data.liquid ?? [])].some(e => { const o = outcomeOf(e, input.variant); return o?.mod === t.mod && o.tier <= t.tier; });
    if (!mod?.tiers[input.variant]?.some(r => r.tier <= t.tier && (r.ilvl <= input.itemLevel || guaranteed))) throw new Error('A target cannot roll at this item level or on this base.');
    return mod;
  });
  for (const side of ['prefix', 'suffix'] as const) {
    if (wanted.filter(m => m.kind === side).length > caps[side]) throw new Error(`Too many target ${side}es for this base.`);
  }
  wanted.forEach((mod, i) => {
    if (wanted.slice(0, i).some(other => other.id === mod.id || other.family.some(f => mod.family.includes(f)))) throw new Error('Two targets belong to the same modifier family.');
  });
  if (wanted.filter(m => m.section === 'crafted').length > 1) throw new Error('These targets need more than one crafted modifier. This base has one crafted slot.');
  if (wanted.filter(m => m.section === 'desecrated').length > 1) throw new Error('An item can have one desecrated modifier.');
  if (wanted.filter(m => m.section === 'bloodforged').length > 1) throw new Error('One Bloodmark can be forged on an item.');
}

export function recipes(data: ClassData, variant: string, targets: PlanInput['targets']): Recipe[] {
  const profiles = [
    { id: 'basic', transmute: 'Orb of Transmutation', augment: 'Orb of Augmentation', regal: 'Regal Orb', exalt: 'Exalted Orb', transmuteFloor: 0, regalFloor: 0, exaltFloor: 0 },
    { id: 'greater', transmute: 'Greater Orb of Transmutation', augment: 'Greater Orb of Augmentation', regal: 'Greater Regal Orb', exalt: 'Greater Exalted Orb', transmuteFloor: 44, regalFloor: 35, exaltFloor: 35 },
    { id: 'perfect', transmute: 'Perfect Orb of Transmutation', augment: 'Perfect Orb of Augmentation', regal: 'Perfect Regal Orb', exalt: 'Perfect Exalted Orb', transmuteFloor: 70, regalFloor: 50, exaltFloor: 50 },
    { id: 'mixed', transmute: 'Orb of Transmutation', augment: 'Orb of Augmentation', regal: 'Perfect Regal Orb', exalt: 'Perfect Exalted Orb', transmuteFloor: 0, regalFloor: 50, exaltFloor: 50 },
  ];
  const result: Recipe[] = [];
  for (const profile of profiles) {
    for (const start of ['magic', 'alchemy'] as const) {
      result.push({ ...profile, id: `${profile.id}-${start}`, label: `${start === 'alchemy' ? 'Alchemy' : 'Transmute → augment → regal'} / ${profile.id}`, start, steering: false, rescue: 'none' });
    }
    result.push({ ...profile, id: `${profile.id}-steer`, label: `Steer missing affixes / ${profile.id}`, start: 'magic', steering: true, rescue: 'none' });
  }
  // A guaranteed essence can replace Regal only if it unambiguously adds a target.
  for (const essence of data.essences.filter(e => !e.removes && !e.alloy && e.variants.includes(variant))) {
    const match = essence.matches[variant];
    if (!match || !targets.some(t => t.mod === match.mod && match.tier <= t.tier)) continue;
    // Multi-result essences (e.g. attributes) require a choice model we do not assume.
    if (data.essences.filter(e => e.name === essence.name && e.variants.includes(variant)).length !== 1) continue;
    for (const profile of [profiles[0], profiles[3]]) {
      result.push({ ...profile, id: `${profile.id}-${essence.name}`, label: `${essence.name} / ${profile.id}`, start: 'magic', steering: false, rescue: 'none', essence });
    }
  }
  for (const rescue of ['chaos', 'annul'] as const) result.push({ ...profiles[3], id: `repair-${rescue}`, label: `Up to 8 ${rescue === 'chaos' ? 'Chaos swaps' : 'annul + exalt repairs'}`, start: 'magic', steering: false, rescue });
  return [...result, ...advancedRecipes(data, variant, targets, result)];
}

export function simulateRoute(input: PlanInput, candidate: Candidate, recipe: Recipe, seed: number,explain=false): RouteResult {
  const rng = seededRandom(seed);
  const mods = allMods(input.data, input.variant);
  const rollMods = normalMods(input.data, input.variant);
  const byId = new Map(mods.map(m => [m.id, m]));
  const caps = affixCaps(input.data, input.baseName);
  const capacity = caps.prefix + caps.suffix;
  const magicCaps = { prefix: Math.max(0, caps.prefix - (input.data.class === 'Jewels' ? 1 : 2)), suffix: Math.max(0, caps.suffix - (input.data.class === 'Jewels' ? 1 : 2)) };
  const itemLevel = candidate.itemLevel;
  if (!Number.isFinite(candidate.price) || candidate.price < 0) throw new Error('Starting-item price is missing or invalid.');
  if (candidate.state.corrupted || candidate.state.mirrored || candidate.state.sanctified) throw new Error('Starting item cannot be modified.');
  if (candidate.state.mods.some(r => !byId.get(r.mod)?.tiers[input.variant]?.some(t => t.tier === r.tier && (t.ilvl <= itemLevel || r.crafted || byId.get(r.mod)?.section === 'crafted')))) throw new Error('Starting item has unmatched or impossible modifiers.');
  if (candidate.state.mods.length > (candidate.state.rarity === 'Magic' ? 2 : capacity)) throw new Error('Starting item exceeds its affix limit.');
  const usedGroups = new Set<string>();
  for (const r of candidate.state.mods) for (const family of byId.get(r.mod)!.family) {
    if (usedGroups.has(family)) throw new Error('Starting item has conflicting modifier families.');
    usedGroups.add(family);
  }
  for (const side of ['prefix', 'suffix'] as const) if (candidate.state.mods.filter(r => byId.get(r.mod)!.kind === side).length > (candidate.state.rarity === 'Magic' ? magicCaps[side] : caps[side])) throw new Error('Starting item exceeds its prefix/suffix capacity.');
  const pools = new Map<number, { mod: Mod; tier: Tier }[]>();
  const floors = new Set([0, recipe.transmuteFloor, recipe.regalFloor, recipe.exaltFloor, recipe.repairFloor ?? 0, recipe.forge?.floor ?? 0]);
  let estimated = false;
  for (const floor of floors) {
    const entries = rollMods.flatMap(mod => eligibleTiers(mod, input.variant, itemLevel, floor).map(tier => ({ mod, tier })));
    if (entries.some(e => e.tier.weightSource === 'estimate'||e.tier.weightSource === 'community')) estimated = true;
    pools.set(floor, entries);
  }
  if (estimated && !input.allowEstimates) throw new Error('This pool contains community or estimated weights; enable estimates or choose another base.');
  const price = (name: string) => {
    const p = input.prices[name];
    if (!p || !Number.isFinite(p.value) || p.value <= 0 || !Number.isFinite(p.observedAt) || Date.now() - p.observedAt > 35 * 60_000 || p.observedAt > Date.now()) throw new Error(`Missing or stale price: ${name}`);
    return p.value;
  };
  const isHit = (state: ItemState, target: PlanInput['targets'][number]) => goalPresent(state,target,input.data,input.variant);
  const success = (state: ItemState) => input.targets.every(t => isHit(state, t));
  let winningTrace:PlanStep[]|undefined,trace:PlanStep[]=[],pendingNames:string[]=[],pendingBefore:ItemState|undefined;
  const snapshot=(s:ItemState):ItemState=>structuredClone(s);
  const traceEnabled=()=>explain&&!winningTrace;
  const flush=(before:ItemState,after:ItemState,kind:PlanStep['kind'],probability:number|null,chanceLabel:string,label?:string)=>{
    if(!traceEnabled())return;
    const target=input.targets.find(t=>!isHit(before,t)&&isHit(after,t));
    const names=[...pendingNames];
    trace.push({kind,target,label:label??names[names.length-1]??'Continue craft',currencies:names,probability,chanceLabel,cost:names.reduce((sum,n)=>sum+price(n),0),before:snapshot(pendingBefore??before),after:snapshot(after),onMiss:recipe.rescue==='none'?'Replace the base if the next target is blocked. Re-copy a different useful roll.':'Follow the repair rule; check all targets after a removal.'});
    pendingNames=[];pendingBefore=undefined;
  };
  const retained=(before:ItemState,after:ItemState)=>input.targets.every(t=>!isHit(before,t)||isHit(after,t));
  function swapChance(before:ItemState,ctx:ActionContext):number|null{
    const swap=recipe.swap!,outcome=outcomeOf(swap.essence,input.variant)!,mod=byId.get(outcome.mod)!;
    if(before.mods.some(r=>r.crafted||byId.get(r.mod)!.family.some(f=>mod.family.includes(f))))return null;
    const occupied=before.mods.filter(r=>byId.get(r.mod)!.kind===mod.kind).length,side=swap.side??(occupied>=caps[mod.kind]?mod.kind:undefined),pool=removable(before,ctx,side);
    let good=0;for(let i=0;i<pool.length;i++){const after=snapshot(before);if(applySwap(after,{...ctx,random:()=>(i+.5)/pool.length,spend:()=>{}},swap.essence,swap.side,false)&&retained(before,after))good++;}
    return pool.length?good/pool.length:0;
  }
  function fluxChance(before:ItemState,ctx:ActionContext):number{
    const pool=before.mods.filter(r=>['FireResistance','ColdResistance','LightningResistance'].some(f=>byId.get(r.mod)!.family.includes(f)));let good=0;
    for(let i=0;i<pool.length;i++){const after=snapshot(before);if(applyFlux(after,{...ctx,random:()=>(i+.5)/pool.length,spend:()=>{}},recipe.flux!)&&retained(before,after)&&input.targets.some(t=>!isHit(before,t)&&isHit(after,t)))good++;}
    return pool.length?good/pool.length:0;
  }
  const possible = (state: ItemState) => {
    for (const target of input.targets) {
      if (isHit(state, target)) continue;
      const desired = byId.get(target.mod)!;
      if (recipe.swap && outcomeOf(recipe.swap.essence, input.variant)?.mod === target.mod) continue;
      if (recipe.flux && desired.family.includes(({fire:'FireResistance',cold:'ColdResistance',lightning:'LightningResistance',chaos:'ChaosResistance'})[recipe.flux])) continue;
      if (state.mods.some(r => byId.get(r.mod)!.family.some(f => desired.family.includes(f)))) return false;
    }
    for (const side of ['prefix', 'suffix'] as const) {
      const occupied = state.mods.filter(r => byId.get(r.mod)!.kind === side).length;
      const missing = input.targets.filter(t => !isHit(state, t) && byId.get(t.mod)!.kind === side && !(recipe.swap && outcomeOf(recipe.swap.essence, input.variant)?.mod === t.mod)).length;
      if (missing > caps[side] - occupied) return false;
    }
    return true;
  };
  function add(state: ItemState, floor: number, side?: 'prefix' | 'suffix') {
    const groups = new Set(state.mods.flatMap(r => byId.get(r.mod)!.family));
    const counts = { prefix: 0, suffix: 0 };
    for (const r of state.mods) counts[byId.get(r.mod)!.kind]++;
    const available = (pools.get(floor) ?? []).filter(({ mod }) =>
      (!side || mod.kind === side) && counts[mod.kind] < (state.rarity === 'Magic' ? magicCaps[mod.kind] : caps[mod.kind]) && !mod.family.some(f => groups.has(f)));
    if (available.some(e => e.tier.weightSource === 'unknown' || !(e.tier.weight! > 0))) throw new Error('This modifier pool has unknown weights; numeric odds are unavailable.');
    const total = available.reduce((n, e) => n + e.tier.weight!, 0);
    if (!total) return false;
    let roll = rng() * total;
    const chosen = available.find(e => (roll -= e.tier.weight!) < 0) ?? available[available.length - 1];
    const before=traceEnabled()?snapshot(state):undefined;
    state.mods.push({ mod: chosen.mod.id, tier: chosen.tier.tier });
    if(before){
      const target=input.targets.find(t=>t.mod===chosen.mod.id&&chosen.tier.tier<=t.tier),p=available.filter(e=>e.mod.id===chosen.mod.id&&(!target||e.tier.tier<=target.tier)).reduce((sum,e)=>sum+e.tier.weight!,0)/total;
      const alchemy=pendingNames.includes('Orb of Alchemy')||(!pendingNames.length&&trace[trace.length-1]?.currencies.includes('Orb of Alchemy'));
      if(alchemy&&!pendingNames.length){const last=trace[trace.length-1];last.after=snapshot(state);last.probability=null;last.chanceLabel='Joint four-affix odds are not calculated';}
      else flush(before,state,target?'roll':'prepare',alchemy?null:p,alchemy?'Joint four-affix odds are not calculated':pendingNames.some(n=>n.includes('Chaos Orb')||n==='Orb of Annulment')?'Roll chance after the shown removal':target?'Roll this modifier on the shown state':'Roll the shown supporting affix');
    }
    return true;
  }
  const totals: Record<string, number> = {};
  const attempts: { cost: number; success: boolean }[] = [];
  let wins = 0;
  for (let trial = 0; trial < input.trials; trial++) {
    const state: ItemState = structuredClone(candidate.state);
    trace=[];pendingNames=[];pendingBefore=undefined;
    let cost = candidate.price;
    const spend = (name: string) => { if(traceEnabled()){if(!pendingNames.length)pendingBefore=snapshot(state);pendingNames.push(name);}cost += price(name); totals[name] = (totals[name] ?? 0) + 1; };
    const context: ActionContext = { data: input.data, variant: input.variant, itemLevel, caps, byId, targets: input.targets, random: rng, spend, add };
    if (state.rarity === 'Normal') {
      if (recipe.start === 'alchemy' && !recipe.essence) {
        spend('Orb of Alchemy'); state.rarity = 'Rare';
        for (let i = 0; i < 4; i++) if (!add(state, 0)) throw new Error('Alchemy has no legal modifier pool.');
      } else {
        spend(recipe.transmute); state.rarity = 'Magic';
        if (!add(state, recipe.transmuteFloor)) throw new Error('Transmutation cannot be used at this item level.');
      }
    }
    let canContinue = success(state) || possible(state) || recipe.rescue !== 'none' || !!recipe.forge || !!recipe.fracture || !!recipe.flux;
    if (state.rarity === 'Magic' && canContinue && !success(state)) {
      if (state.mods.length < 2) {
        spend(recipe.augment);
        if (!add(state, recipe.transmuteFloor)) throw new Error('Augmentation cannot be used at this item level.');
      }
      if (!success(state) && (possible(state) || recipe.rescue !== 'none' || recipe.forge || recipe.fracture || recipe.flux)) {
        if (recipe.essence) {
          const matched = recipe.essence.matches[input.variant]!;
          const mod = byId.get(matched.mod)!;
          if (!state.mods.some(r => byId.get(r.mod)!.family.some(f => mod.family.includes(f))) && state.mods.filter(r => byId.get(r.mod)!.kind === mod.kind).length < caps[mod.kind]) {
            const before=traceEnabled()?snapshot(state):undefined;spend(recipe.essence.name); state.rarity = 'Rare'; state.mods.push({ mod: matched.mod, tier: matched.tier });if(before)flush(before,state,'essence',1,'Guaranteed modifier');
          } else canContinue = false;
        } else {
          spend(recipe.regal); state.rarity = 'Rare';
          if (!add(state, recipe.regalFloor)) throw new Error('Regal cannot be used at this item level.');
        }
      } else if (!success(state)) canContinue = false;
    }
    if (state.rarity === 'Rare' && canContinue && !success(state)) {
      if (recipe.swap?.order === 'early') {
        const outcome = outcomeOf(recipe.swap.essence, input.variant)!;
        if (!state.mods.some(r => r.mod === outcome.mod && r.tier <= outcome.tier)) {const before=traceEnabled()?snapshot(state):undefined;canContinue = applySwap(state, context, recipe.swap.essence, recipe.swap.side, recipe.swap.clearConflict);if(before)flush(before,state,'essence',swapChance(before,context),'Add the guaranteed modifier and retain earlier targets');}
      }
      if (recipe.fracture || recipe.forge) {
        while (canContinue && state.mods.length < 4) { spend(recipe.exalt); if (!add(state, recipe.exaltFloor)) { canContinue = false; break; } }
        if (canContinue && recipe.fracture) {const before=traceEnabled()?snapshot(state):undefined;canContinue = applyFracture(state, context);if(before){const pool=before.mods.filter(r=>!r.desecrated&&!r.unrevealed&&byId.get(r.mod)!.section!=='desecrated');flush(before,state,'fracture',pool.filter(r=>input.targets.some(t=>t.mod===r.mod&&r.tier<=t.tier)).length/pool.length,'Lock a required modifier');}}
        if (canContinue && recipe.forge) {const before=traceEnabled()?snapshot(state):undefined,start=trace.length;canContinue = applyForge(state, context, recipe.forge);if(before){pendingNames=[...trace.splice(start).flatMap(s=>s.currencies),...pendingNames];pendingBefore=before;flush(before,state,'prepare',null,'Joint reforge odds are not calculated',recipe.forge.currency);}}
      }
      if (recipe.flux) {const before=traceEnabled()?snapshot(state):undefined;if(applyFlux(state, context, recipe.flux)&&before)flush(before,state,'flux',fluxChance(before,context),'Convert to the required resistance and retain earlier targets');}
    }
    // Keep or abandon after each result. No automated crafting is performed.
    while (canContinue && state.rarity === 'Rare' && !success(state) && state.mods.length < capacity) {
      if (!possible(state) && recipe.rescue === 'none' && !recipe.flux) break;
      let side: 'prefix' | 'suffix' | undefined;
      if (recipe.steering) {
        side = byId.get(input.targets.find(t => !isHit(state, t))!.mod)!.kind;
        spend(side === 'prefix' ? 'Omen of Sinistral Exaltation' : 'Omen of Dextral Exaltation');
      }
      spend(recipe.exalt);
      if (!add(state, recipe.exaltFloor, side)) break;
    }
    if (canContinue && recipe.swap?.order === 'late' && !success(state)) {
      const outcome = outcomeOf(recipe.swap.essence, input.variant)!;
      if (!state.mods.some(r => r.mod === outcome.mod && r.tier <= outcome.tier)) {const before=traceEnabled()?snapshot(state):undefined;canContinue = applySwap(state, context, recipe.swap.essence, recipe.swap.side, recipe.swap.clearConflict);if(before)flush(before,state,'essence',swapChance(before,context),'Add the guaranteed modifier and retain earlier targets');}
    }
    if (canContinue && recipe.flux && !success(state)) {const before=traceEnabled()?snapshot(state):undefined;if(applyFlux(state, context, recipe.flux)&&before)flush(before,state,'flux',fluxChance(before,context),'Convert to the required resistance and retain earlier targets');}
    if (canContinue && state.rarity === 'Rare' && recipe.rescue !== 'none') {
      for (let repair = 0; repair < 8 && !success(state); repair++) {
        const removals = removable(state, context, recipe.repairSide, recipe.whittle);
        if (!removals.length) break;
        if (recipe.repairSide) spend(recipe.rescue === 'chaos' ? (recipe.repairSide === 'prefix' ? 'Omen of Sinistral Erasure' : 'Omen of Dextral Erasure') : (recipe.repairSide === 'prefix' ? 'Omen of Sinistral Annulment' : 'Omen of Dextral Annulment'));
        if (recipe.whittle) spend('Omen of Whittling');
        spend(recipe.rescue === 'chaos' ? recipe.repairCurrency ?? 'Chaos Orb' : 'Orb of Annulment');
        removeOne(state, context, recipe.repairSide, recipe.whittle);
        if (recipe.rescue === 'annul') spend(recipe.exalt);
        if (!add(state, recipe.rescue === 'chaos' ? recipe.repairFloor ?? 0 : recipe.exaltFloor)) break;
      }
    }
    const hit = success(state);
    if (hit) {wins++;if(traceEnabled())winningTrace=trace;}
    attempts.push({ cost, success: hit });
  }
  let probability = wins / input.trials;
  let average = attempts.reduce((n, a) => n + a.cost, 0) / attempts.length;
  const z = 1.96, n = input.trials;
  const center = (probability + z * z / (2 * n)) / (1 + z * z / n);
  const margin = z * Math.sqrt(probability * (1 - probability) / n + z * z / (4 * n * n)) / (1 + z * z / n);
  const reliable = wins >= 30;
  let enumeration:ReturnType<typeof enumerateRecipe>=null;
  let enumerationLimited=false;
  if(!reliable&&canEnumerate(recipe)){
    try{enumeration=enumerateRecipe(input,candidate,recipe,{byId,pools,caps,magicCaps,price,possible,success,explain});}
    catch(e){if(e instanceof EnumerationLimit)enumerationLimited=true;else throw e;}
    if(enumeration){probability=enumeration.probability;average=enumeration.cost;}
  }
  // Empirical repeated-attempt spending, not budget/average rounded into fake odds.
  const successfulSpend: number[] = [];
  let within = 0;
  if (reliable) for (let journey = 0; journey < 1500; journey++) {
    let spent = 0, hit = false;
    for (let i = 0; i < Math.min(200000, Math.ceil(25 / probability)); i++) {
      const attempt = attempts[Math.floor(rng() * attempts.length)];
      spent += attempt.cost;
      if (attempt.success) { hit = true; break; }
    }
    if (hit) { successfulSpend.push(spent); if (spent <= input.budget) within++; }
  }
  successfulSpend.sort((a, b) => a - b);
  const expectedCost=enumeration ? probability>0 ? average/probability : null : reliable ? average/probability : null;
  const constantAttempt=enumeration&&Math.abs(enumeration.maxCost-enumeration.minCost)<1e-9;
  const affordableAttempts=average>0?Math.floor(input.budget/average):0;
  const geometricQuantile=(q:number)=>probability===1?average:probability>0?Math.ceil(Math.log1p(-q)/Math.log1p(-probability))*average:null;
  return {
    id: `${candidate.id}:${recipe.id}`, candidate, recipe, trials: n, successes: wins,
    probability, probabilityLow: enumeration?probability:Math.max(0, center - margin), probabilityHigh: enumeration?probability:Math.min(1, center + margin),
    probabilityMethod:enumeration?'weighted-enumeration':'simulation',enumeratedStates:enumeration?.states,
    attemptCost: average, expectedCost,
    successWithinBudget: reliable ? within / 1500 : constantAttempt&&probability>0&&average>0 ? affordableAttempts===0?0:probability===1?1:-Math.expm1(affordableAttempts*Math.log1p(-probability)) : null,
    p50Cost: reliable ? successfulSpend[Math.floor(successfulSpend.length * 0.5)] ?? null : constantAttempt?geometricQuantile(.5):null,
    p90Cost: reliable ? successfulSpend[Math.floor(successfulSpend.length * 0.9)] ?? null : constantAttempt?geometricQuantile(.9):null,
    materials: enumeration?Object.entries(enumeration.materials).map(([name,count])=>({name,perAttempt:count,perSuccess:probability>0?count/probability:null})):Object.entries(totals).map(([name, count]) => ({ name, perAttempt: count / n, perSuccess: reliable ? count / wins : null })),
    plan:explain?{steps:enumeration?.trace??winningTrace??[],order:[...new Set((enumeration?.trace??winningTrace??[]).flatMap(s=>s.target?[s.target.mod]:[]))],optimizedOrder:false,rule:recipe.rescue==='none'?'Keep a different roll if all targets remain reachable; replace a blocked base.':'Use up to eight repairs, then replace the starting item.'}:undefined,
    estimatedWeights: estimated, warnings: [
      'Prices assume you can buy another similar base for the same amount. Sale proceeds and trade time are not counted.',
      'Odds use the supplied modifier weights. Methods without measured odds cannot be ranked by completion cost.',
      ...(recipe.swap ? ['Swap limits, same-family refusal, and full-side removal follow the documented/community rules in the coverage notes.'] : []),
      ...(recipe.forge ? ['Forgemark results use ordinary weights and the mark’s side. Bench outcome details rely in part on community simulator evidence.'] : []),
      ...(recipe.flux ? ['Elemental fluxes match the equivalent tier. The Void Flux tier map is the community-tested Cold-resistance case.'] : []),
      ...(enumeration ? ['Probability and mean cost use an enumeration of legal weighted outcomes for this policy. They remain dependent on the accuracy of the supplied weights. Budget chance and spending percentiles are omitted when attempt costs vary.'] : !reliable ? ['Fewer than 30 successful trials. The recipe is available, but a reliable average is not yet available. Increase the trial count or loosen the target.'] : []),
      ...(enumerationLimited?['The weighted state search exceeded its calculation limit; no exact average is claimed.']:[]),
    ], steps: [
      candidate.kind === 'owned' ? 'Start with your imported item; starting price is its entered opportunity cost.' : `Buy ${candidate.label} for ${candidate.price.toFixed(4)} divine.`,
      ...(candidate.state.rarity === 'Normal' ? [recipe.start === 'alchemy' ? 'Use an Orb of Alchemy to roll four modifiers.' : `Use ${recipe.transmute}; then ${recipe.augment} if the targets remain reachable.`] : []),
      ...(candidate.state.rarity==='Magic'||(candidate.state.rarity==='Normal'&&recipe.start==='magic') ? [`If the goal is not already met, upgrade a viable magic item with ${recipe.essence?.name ?? recipe.regal}.`] : []),
      ...(recipe.swap ? [`${recipe.swap.order === 'early' ? 'Before' : 'After'} filling: clear a conflicting/crafted modifier with a side-steered Annulment if needed; use ${recipe.swap.essence.name}${recipe.swap.side ? ` with Omen of ${recipe.swap.side === 'prefix' ? 'Sinistral' : 'Dextral'} Crystallisation` : ''}.`] : []),
      ...(recipe.fracture ? ['Reach four fracturable modifiers. Use a Fracturing Orb; restart if it locks a modifier outside the target.'] : []),
      ...(recipe.forge ? [`Replace up to ${recipe.forge.count} unwanted modifiers with ${recipe.forge.currency}, then reforge once at the bench before any other fracture. All marked slots become fractured results.`] : []),
      ...(recipe.flux ? [`Use ${recipe.flux === 'chaos' ? 'Void' : recipe.flux === 'cold' ? 'Chilling' : recipe.flux === 'fire' ? 'Blazing' : 'Crackling'} Flux when the item has a convertible resistance and no resistance of the destination type.`] : []),
      `Add missing modifiers with ${recipe.exalt}${recipe.steering ? ' and the prefix/suffix Exaltation omen matching the next missing target' : ''}.`,
      recipe.rescue === 'none' ? 'Stop on success. Abandon and replace the base as soon as a target family is blocked or too few affix slots remain.' : `Stop on success. At the rare-item limit, try up to eight ${recipe.rescue === 'chaos' ? 'Chaos swaps' : 'annul-and-exalt repairs'} before replacing it.`,
    ],
  };
}

export interface OptimizationSession {fractures:Map<string,FractureAction[]>;sequence?:SequenceSession}
export function optimize(input: PlanInput, progress?: (done: number, total: number) => void,session?:OptimizationSession): PlanResult {
  validatePlan(input);
  const fractureCache=session?.fractures??new Map<string,FractureAction[]>();
  const sequenceSession=session?(session.sequence??={}):{};
  if(input.objective==='safe'||input.objective==='guaranteed'||input.targets.some(t=>t.rollFloor)||!!input.completion){
    const routes:RouteResult[]=[],rejected:PlanResult['rejected']=[];
    input.candidates.forEach((candidate,i)=>{
      const route=optimizeSequence(input,candidate,false,fractureCache,sequenceSession);if(route)routes.push(route);else rejected.push({route:candidate.label,kind:candidate.kind,reason:input.objective==='guaranteed'?'No fully guaranteed finish was verified from this starting item with the available prices and modeled actions.':'No completion preserving required modifiers was verified with the available prices and modeled actions.'});
      progress?.(i+1,input.candidates.length);
    });
    routes.forEach(route=>applyCompletion(input,addRollFinishing(input,route)));
    routes.sort((a,b)=>compareRoutes(a,b,input.objective));
    return{routes,rejected,coverage:methodCoverage(input),complete:false,unranked:routes.some(r=>r.expectedCost!=null)?undefined:planDesecration(input)};
  }
  const allRecipes = recipes(input.data, input.variant, input.targets);
  const jobs = input.candidates.flatMap(candidate => allRecipes.filter(recipe =>
    !input.targets.some(t => ['desecrated','bloodforged','acquired'].includes(input.data.mods.find(m=>m.id===t.mod)!.section) && !candidate.state.mods.some(r=>r.mod===t.mod&&r.tier<=t.tier)) &&
    (candidate.kind === 'scratch' || recipe.start === 'magic') &&
    (candidate.state.rarity !== 'Rare' || !recipe.essence) &&
    (candidate.state.rarity !== 'Rare' || recipe.swap || recipe.forge || recipe.fracture || recipe.flux || recipe.whittle || recipe.repairSide || ['basic-magic', 'greater-magic', 'perfect-magic', 'basic-steer', 'perfect-steer', 'repair-chaos', 'repair-annul'].includes(recipe.id))
  ).map(recipe => ({ candidate, recipe })));
  const routes: RouteResult[] = [], rejected: PlanResult['rejected'] = [];
  jobs.forEach(({ candidate, recipe }, i) => {
    try { routes.push(simulateRoute(input, candidate, recipe, input.seed + i * 997)); }
    catch (error) { rejected.push({ route: `${candidate.label} / ${recipe.label}`, reason: (error as Error).message,kind:candidate.kind }); }
    progress?.(i + 1, jobs.length+input.candidates.length);
  });
  input.candidates.forEach((candidate,i)=>{const sequence=optimizeSequence(input,candidate,false,fractureCache);if(sequence)routes.push(sequence);progress?.(jobs.length+i+1,jobs.length+input.candidates.length);});
  routes.forEach(route=>applyCompletion(input,addRollFinishing(input,route)));
  routes.sort((a, b) => (a.expectedCost ?? Infinity) - (b.expectedCost ?? Infinity) || b.probability - a.probability);
  const winner=routes.find(r=>r.expectedCost!=null);
  if(winner&&!winner.plan){
    const index=jobs.findIndex(j=>j.candidate.id===winner.candidate.id&&j.recipe.id===winner.recipe.id);
    if(index>=0)try{winner.plan=addRollFinishing(input,simulateRoute(input,winner.candidate,winner.recipe,input.seed+index*997,true)).plan;}catch{}
  }
  const conditionalRoutes = buildConditionalRoutes(input);
  const coverage = methodCoverage(input);
  return { routes, rejected, conditionalRoutes, coverage, complete: conditionalRoutes.length === 0 && rejected.length === 0,unranked:winner?undefined:planDesecration(input) };
}
