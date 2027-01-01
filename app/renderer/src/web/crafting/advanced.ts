import type { ClassData, Essence, ItemState, Mod, PlanInput, Recipe, RolledMod } from './model';
import { outcomeOf } from './model';

export type Side = 'prefix' | 'suffix';
export interface ActionContext {
  data: ClassData; variant: string; itemLevel: number; caps: Record<Side, number>;
  byId: Map<string, Mod>; targets: PlanInput['targets']; random: () => number;
  spend: (name: string) => void;
  add: (state: ItemState, floor: number, side?: Side) => boolean;
}
export const sameFamily = (a: Mod, b: Mod) => a.id === b.id || a.family.some(f => b.family.includes(f));
export const isWanted = (row: RolledMod, targets: PlanInput['targets']) => targets.some(t => t.mod === row.mod && row.tier <= t.tier);
export function removable(state: ItemState, ctx: ActionContext, side?: Side, whittle = false) {
  let rows = state.mods.map((mod, index) => ({ mod, index })).filter(r => !r.mod.fractured && (!side || ctx.byId.get(r.mod.mod)?.kind === side));
  if (whittle && rows.length) {
    const level = (r: typeof rows[number]) => ctx.byId.get(r.mod.mod)?.tiers[ctx.variant]?.find(t => t.tier === r.mod.tier)?.ilvl;
    if (rows.some(r => level(r) == null)) return [];
    const lowest = Math.min(...rows.map(r => level(r)!));
    rows = rows.filter(r => level(r) === lowest);
  }
  return rows;
}
export function removeOne(state: ItemState, ctx: ActionContext, side?: Side, whittle = false) {
  const pool = removable(state, ctx, side, whittle);
  if (!pool.length) return false;
  state.mods.splice(pool[Math.floor(ctx.random() * pool.length)].index, 1);
  return true;
}
export function applySwap(state: ItemState, ctx: ActionContext, essence: Essence, side?: Side, clearConflict = false) {
  if (state.rarity !== 'Rare' || state.corrupted || state.mirrored || state.sanctified) return false;
  const outcome = outcomeOf(essence, ctx.variant);
  const added = outcome && ctx.byId.get(outcome.mod);
  if (!outcome || !added) return false;
  const conflict = () => state.mods.find(r => r.crafted || sameFamily(ctx.byId.get(r.mod)!, added));
  if (clearConflict) {
    for (let attempt = 0; conflict() && attempt < 6; attempt++) {
      const bad = conflict()!;
      if (bad.fractured) return false;
      const removalSide = ctx.byId.get(bad.mod)!.kind;
      if (!removable(state, ctx, removalSide).length) return false;
      ctx.spend(removalSide === 'prefix' ? 'Omen of Sinistral Annulment' : 'Omen of Dextral Annulment');
      ctx.spend('Orb of Annulment');
      if (!removeOne(state, ctx, removalSide)) return false;
    }
  }
  if (conflict()) return false;
  const occupied = state.mods.filter(r => ctx.byId.get(r.mod)!.kind === added.kind).length;
  if (occupied >= ctx.caps[added.kind] && side && side !== added.kind) return false;
  const removalSide = side ?? (occupied >= ctx.caps[added.kind] ? added.kind : undefined);
  if (!removable(state, ctx, removalSide).length) return false;
  if (side) ctx.spend(side === 'prefix' ? 'Omen of Sinistral Crystallisation' : 'Omen of Dextral Crystallisation');
  ctx.spend(essence.name);
  removeOne(state, ctx, removalSide);
  state.mods.push({ ...outcome, crafted: true, ...(essence.name==='Essence of the Breach'?{fractured:true}:{}) });
  return true;
}
export function applyFracture(state: ItemState, ctx: ActionContext) {
  if (state.rarity !== 'Rare' || state.mods.some(r => r.fractured)) return false;
  const pool = state.mods.filter(r => !r.desecrated && !r.unrevealed && ctx.byId.get(r.mod)?.section !== 'desecrated');
  if (pool.length < 4) return false;
  ctx.spend('Fracturing Orb');
  const picked = pool[Math.floor(ctx.random() * pool.length)];
  picked.fractured = true;
  // This policy restarts after locking a modifier outside the target.
  return isWanted(picked, ctx.targets);
}
export function applyForge(state: ItemState, ctx: ActionContext, forge: NonNullable<Recipe['forge']>) {
  if (state.mods.some(r => r.fractured) || ctx.itemLevel < forge.floor || (forge.floor === 0 && !forge.upgrading && ctx.itemLevel > 64) || (forge.upgrading && ctx.itemLevel > 35)) return false;
  const choices = state.mods.filter(r => !isWanted(r, ctx.targets)).slice(0, forge.count);
  if (!choices.length) return false;
  // Mark all chosen slots before reforging; each result locks only at the bench.
  const positions = choices.map(r => ({ side: ctx.byId.get(r.mod)!.kind, row: r }));
  for (const { row } of positions) { ctx.spend(forge.currency); state.mods.splice(state.mods.indexOf(row), 1); }
  for (const { side, row } of positions) {
    if (forge.upgrading) {
      const better = ctx.byId.get(row.mod)!.tiers[ctx.variant]?.find(t => t.tier === row.tier - 1);
      if (!better) return false;
      state.mods.push({ mod: row.mod, tier: better.tier, fractured: true });
    } else {
      if (!ctx.add(state, forge.floor, side)) return false;
      state.mods[state.mods.length - 1].fractured = true;
    }
  }
  return true;
}
const ELEMENTS: Record<string, { family: string; currency: string }> = {
  fire: { family: 'FireResistance', currency: 'Blazing Flux' },
  cold: { family: 'ColdResistance', currency: 'Chilling Flux' },
  lightning: { family: 'LightningResistance', currency: 'Crackling Flux' },
  chaos: { family: 'ChaosResistance', currency: 'Void Flux' },
};
export function fluxCurrency(element: string) { return ELEMENTS[element]?.currency; }
export function applyFlux(state: ItemState, ctx: ActionContext, element: NonNullable<Recipe['flux']>) {
  const to = ELEMENTS[element];
  const destination = ctx.data.mods.find(m => m.section === 'normal' && m.family.includes(to.family) && m.tiers[ctx.variant]);
  if (!destination || state.mods.some(r => ctx.byId.get(r.mod)?.family.includes(to.family))) return false;
  const candidates = state.mods.filter(r => {
    const mod = ctx.byId.get(r.mod)!;
    return ['FireResistance', 'ColdResistance', 'LightningResistance'].some(f => mod.family.includes(f));
  });
  if (!candidates.length || candidates.some(r => r.fractured)) return false;
  // The measured Void tier map is for a sole Cold-resistance source only.
  if (element === 'chaos' && (candidates.length !== 1 || !ctx.byId.get(candidates[0].mod)!.family.includes('ColdResistance'))) return false;
  const chosen = candidates[Math.floor(ctx.random() * candidates.length)];
  const before = ctx.byId.get(chosen.mod)!.tiers[ctx.variant].find(t => t.tier === chosen.tier)!;
  const mapped = element === 'chaos' ? ({1:1,2:2,3:2,4:3,5:3,6:4,7:5,8:6} as Record<number,number>)[chosen.tier] : destination.tiers[ctx.variant].find(t => t.ilvl === before.ilvl && JSON.stringify(t.values) === JSON.stringify(before.values))?.tier;
  if (mapped == null || !destination.tiers[ctx.variant].some(t => t.tier === mapped)) return false;
  ctx.spend(to.currency); chosen.mod = destination.id; chosen.tier = mapped;
  return true;
}

export function forgeCurrencies(data: ClassData) {
  if (data.class === 'Jewels') return [{ currency: 'Raw Bloodstone', floor: 0 }];
  const jewellery = ['Rings','Amulets'].includes(data.class);
  const armour = ['Gloves','Boots','Helmets','Body Armours','Tower Shields','Crest Shields','Targes','Bucklers','Foci','Belts'].includes(data.class);
  const names = jewellery ? ['Vermilion Gold','Auric Gold','Eternal Gold','Sanguar Oil'] : armour ? ['Scarlet Hide','Incurable Hide','Undying Hide','Sanguar Thread'] : ['Crimson Iron','Sanguine Iron','Sovereign Iron','Sanguar Resin'];
  return names.map((currency, i) => ({ currency, floor: [0,35,50,0][i], upgrading: i === 3 }));
}
export function advancedRecipes(data: ClassData, variant: string, targets: PlanInput['targets'], basics: Recipe[]): Recipe[] {
  const profiles = [basics.find(r => r.id === 'basic-magic')!, basics.find(r => r.id === 'mixed-magic')!];
  const result: Recipe[] = [];
  const swaps = [...data.essences, ...(data.liquid ?? [])].filter(e => e.removes !== false && e.variants.includes(variant) && (() => { const o = outcomeOf(e, variant); return o && targets.some(t => t.mod === o.mod && o.tier <= t.tier); })());
  for (const essence of swaps) {
    // A currency with several distinct outcomes needs its own measured choice model.
    if ([...data.essences, ...(data.liquid ?? [])].filter(e => e.name === essence.name && e.variants.includes(variant)).length !== 1) continue;
    for (const p of profiles) for (const order of ['early','late'] as const) for (const side of [undefined,'prefix','suffix'] as const) {
      result.push({ ...p, id: `swap:${essence.name}:${order}:${side ?? 'any'}:${p.id}`, label: `${essence.name}${side ? ` · remove ${side}` : ''} · ${order === 'early' ? 'before' : 'after'} filling`, swap: { essence, side, order, clearConflict: true } });
    }
  }
  for (const p of profiles) {
    for (const side of [undefined,'prefix','suffix'] as const) for (const whittle of [false,true]) {
      result.push({ ...p, id: `chaos:${p.id}:${side ?? 'any'}:${whittle}`, label: `${whittle ? 'Whittling + ' : ''}${side ? side+' ' : ''}Chaos repairs`, rescue: 'chaos', repairSide: side, whittle, repairCurrency: p.exaltFloor ? 'Perfect Chaos Orb' : 'Chaos Orb', repairFloor: p.exaltFloor });
    }
    for (const side of ['prefix','suffix'] as const) result.push({ ...p, id: `annul:${p.id}:${side}`, label: `Remove ${side} + exalt`, rescue: 'annul', repairSide: side });
    result.push({ ...p, id: `fracture:${p.id}`, label: 'Fracture a target, then craft', fracture: true });
    for (const forge of forgeCurrencies(data)) for (const count of [1,2,3]) result.push({ ...p, id: `forge:${forge.currency}:${count}:${p.id}`, label: `${forge.currency} · ${count} marks, then craft`, forge: { ...forge, count } });
    for (const element of Object.keys(ELEMENTS) as NonNullable<Recipe['flux']>[]) {
      if (targets.some(t => data.mods.find(m => m.id === t.mod)?.family.includes(ELEMENTS[element].family))) result.push({ ...p, id: `flux:${element}:${p.id}`, label: `${ELEMENTS[element].currency}, then craft`, flux: element });
    }
  }
  return result;
}
