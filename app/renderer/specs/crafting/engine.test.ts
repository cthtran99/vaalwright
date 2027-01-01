import { describe, it, expect } from 'vitest';
import { eligibleTiers, recipes, simulateRoute, validatePlan } from '../../src/web/crafting/engine';
import type { Candidate, ClassData, Mod, PlanInput, Recipe } from '../../src/web/crafting/model';
import { fromTradeItem } from '../../src/web/crafting/items';
import { affixCaps } from '../../src/web/crafting/model';

const mod = (id: string, kind: 'prefix' | 'suffix'): Mod => ({ id, kind, section: 'normal', family: [id], lines: ['+# '+id], tiers: { all: [{ tier: 1, name: id, ilvl: 1, weight: 1, weightSource: 'poe2db', values: [[1, 1]] }] } });
const data = (): ClassData => ({ class: 'Rings', code: 'Ring', bases: [{ name: 'Test Ring', variant: 'all' }], essences: [], pages: [], mods: [mod('p1', 'prefix'), mod('p2', 'prefix'), mod('target', 'prefix'), mod('s1', 'suffix'), mod('s2', 'suffix'), mod('s3', 'suffix')] });
const candidate = (): Candidate => ({ id: 'test', label: 'Test base', kind: 'partial', price: 2, itemLevel: 82, state: { rarity: 'Rare', mods: ['p1', 'p2', 's1', 's2', 's3'].map(id => ({ mod: id, tier: 1 })) } });
const input = (): PlanInput => {
  const d = data();
  d.mods[2].tiers.all.push({ tier: 2, name: 'weak target', ilvl: 1, weight: 3, weightSource: 'poe2db', values: [[0, 0]] });
  return { data: d, variant: 'all', baseName: 'Test Ring', itemLevel: 82, targets: [{ mod: 'target', tier: 1 }], candidates: [candidate()], prices: { 'Exalted Orb': { value: 1, source: 'synthetic', observedAt: Date.now() } }, budget: 10, trials: 10000, seed: 42, allowEstimates: true };
};
const recipe = (args: PlanInput): Recipe => recipes(args.data, 'all', args.targets).find(r => r.id === 'basic-magic')!;

describe('crafting probability and economic model', () => {
  it('matches a known one-open-slot probability and counts replacing the base on failure', () => {
    const args = input();
    const result = simulateRoute(args, args.candidates[0], recipe(args), 42);
    expect(result.probability).toBeCloseTo(0.25, 1);
    expect(result.attemptCost).toBe(3);
    expect(result.expectedCost!).toBeGreaterThan(11.5);
    expect(result.expectedCost!).toBeLessThan(12.5);
    expect(result.successWithinBudget).toBeGreaterThan(0.54);
    expect(result.successWithinBudget).toBeLessThan(0.62);
    expect(result.materials[0].perSuccess!).toBeGreaterThan(3.8);
    expect(result.materials[0].perSuccess!).toBeLessThan(4.2);
  });
  it('is deterministic for identical inputs and seed', () => {
    const args = input(); args.trials = 200;
    expect(simulateRoute(args, args.candidates[0], recipe(args), 8)).toEqual(simulateRoute(args, args.candidates[0], recipe(args), 8));
  });
  it('calculates rare straight-line outcomes from weights even with zero sampled successes', () => {
    const args = input(); args.trials = 100; args.data.mods[2].tiers.all[1].weight = 1e9;
    const result = simulateRoute(args, args.candidates[0], recipe(args), 42);
    expect(result.successes).toBe(0);expect(result.probabilityMethod).toBe('weighted-enumeration');expect(result.expectedCost).toBeCloseTo(3*(1e9+1),3);expect(result.probability).toBeCloseTo(1/(1e9+1),12);
  });
  it('still refuses an unsupported rare repair average with too few successes',()=>{
    const args=input();args.trials=100;args.data.mods[2].tiers.all[1].weight=1e9;args.prices['Chaos Orb']={value:1,source:'test',observedAt:Date.now()};args.prices['Perfect Exalted Orb']=args.prices['Exalted Orb'];
    const r=recipes(args.data,'all',args.targets).find(r=>r.id==='repair-chaos')!;
    const result=simulateRoute(args,args.candidates[0],r,42);expect(result.expectedCost).toBeNull();expect(result.probabilityMethod).toBe('simulation');
  });
  it('blocks missing, stale, future, and zero material prices', () => {
    for (const price of [undefined, { value: 0, observedAt: Date.now(), source: 'test' }, { value: 1, observedAt: 0, source: 'test' }, { value: 1, observedAt: Date.now() + 10000, source: 'test' }]) {
      const args = input(); args.prices['Exalted Orb'] = price;
      expect(() => simulateRoute(args, args.candidates[0], recipe(args), 42)).toThrow(/Missing or stale/);
    }
  });
  it('blocks unknown pool weights and permits estimates only when selected', () => {
    const args = input(); args.data.mods[2].tiers.all[0].weightSource = 'unknown';
    expect(() => simulateRoute(args, args.candidates[0], recipe(args), 42)).toThrow(/unknown weights/);
    args.data.mods[2].tiers.all[0].weightSource = 'estimate'; args.allowEstimates = false;
    expect(() => simulateRoute(args, args.candidates[0], recipe(args), 42)).toThrow(/estimated weights/);
  });
  it('honors minimum-level floors and preserves only the best reachable fallback tier', () => {
    const m = mod('test', 'prefix');
    m.tiers.all = [
      { ...m.tiers.all[0], tier: 1, ilvl: 90 },
      { ...m.tiers.all[0], tier: 2, ilvl: 30 },
      { ...m.tiers.all[0], tier: 3, ilvl: 10 },
    ];
    expect(eligibleTiers(m, 'all', 82, 50).map(t => t.tier)).toEqual([2]);
    expect(eligibleTiers(m, 'all', 40, 50)).toEqual([]);
    expect(eligibleTiers(m, 'all', 95, 50).map(t => t.tier)).toEqual([1]);
  });
  it('rejects conflicting target families and illegal slot counts', () => {
    const args = input(); args.targets.push({ mod: 'p1', tier: 1 }); args.data.mods[0].family = ['target'];
    expect(() => validatePlan(args)).toThrow(/same modifier family/);
    args.data.mods[0].family = ['p1']; args.targets.push({ mod: 'p2', tier: 1 }); args.targets.push({ mod: 'p2', tier: 1 });
    expect(() => validatePlan(args)).toThrow(/Too many/);
  });
  it('returns success at starting-item cost when the imported item already meets the target', () => {
    const args = input(); args.candidates[0].state.mods.push({ mod: 'target', tier: 1 });
    args.prices = {};
    const result = simulateRoute(args, args.candidates[0], recipe(args), 42);
    expect(result.expectedCost).toBe(2); expect(result.materials).toEqual([]); expect(result.probability).toBe(1);
  });
  it('respects special-base implicit prefix/suffix limits', () => {
    const d = data(); d.bases[0].implicits = [{ lines: ['+# Prefix Modifier allowed', '-# Suffix Modifier allowed'], values: [[1, 1], [1, 1]] }];
    expect(affixCaps(d, 'Test Ring')).toEqual({ prefix: 4, suffix: 2 });
  });
});
describe('trade candidate integrity', () => {
  it('supports the current rich-modifier response and detects inline fractures and special affixes', () => {
    const item = { rarity: 'Rare', identified: true, explicitMods: [
      { hash: 'stat.explicit.stat_p1', description: '1 p1', mods: [{ name: 'p1' }] },
      { hash: 'stat.fractured.stat_s1', description: '1 s1', mods: [{ name: 's1' }] },
    ] };
    expect(fromTradeItem(item as never, data(), 'all').mods[1].fractured).toBe(true);
    item.explicitMods.push({ hash: 'stat.crafted.stat_test', description: 'special', mods: [{ name: 'unknown' }] });
    expect(() => fromTradeItem(item as never, data(), 'all')).toThrow(/incomplete/);
    expect(fromTradeItem(item as never, data(), 'all', false).mods).toHaveLength(2);
  });
  it('reads exact affix metadata and preserves fractures', () => {
    const item = { rarity: 'Rare', identified: true, extended: { mods: { explicit: [{ name: 'p1' }], fractured: [{ name: 's1' }] } }, explicitMods: ['1 p1'], fracturedMods: ['1 s1'] };
    const result = fromTradeItem(item as never, data(), 'all');
    expect(result.mods).toEqual([{ mod: 'p1', tier: 1, fractured: false }, { mod: 's1', tier: 1, fractured: true }]);
  });
  it('does not mistake missing metadata, hybrid lines, or special affixes for empty slots', () => {
    for (const item of [
      { rarity: 'Rare', identified: true, explicitMods: ['1 p1'] },
      { rarity: 'Rare', identified: true, extended: { mods: { explicit: [{ name: 'p1' }] } }, explicitMods: ['1 p1', '1 s1'] },
      { rarity: 'Rare', identified: true, desecratedMods: ['special'] },
    ]) expect(() => fromTradeItem(item as never, data(), 'all')).toThrow();
  });
});
