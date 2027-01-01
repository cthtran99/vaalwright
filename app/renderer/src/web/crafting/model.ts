export interface Tier {
  tier: number; name: string; ilvl: number; weight: number | null;
  weightSource: 'poe2db' | 'community' | 'estimate' | 'unknown';
  values: number[][];
}
export interface Mod {
  id: string; section: string; kind: 'prefix' | 'suffix'; family: string[];
  lines: string[]; tiers: Record<string, Tier[]>;
  currency?: string; tags?: string[];
}
export interface Essence {
  name: string; kind: 'prefix' | 'suffix'; removes: boolean; alloy: boolean;
  perfect: boolean; variants: string[]; values: number[][];
  family?: string[]; lines?: string[]; ilvl?: number;
  matches: Record<string, { mod: string; tier: number } | null>;
  outcomes?: Record<string, { mod: string; tier: number }>;
}
export interface ClassData {
  class: string; code: string;
  bases: { name: string; variant: string; implicits?: { lines: string[]; values: number[][] }[] }[];
  mods: Mod[]; essences: Essence[];
  liquid?: Essence[];
  pages: { variant: string; fetched: string; url: string }[];
}
export interface Target { mod: string; tier: number; rollFloor?:number[];exactTier?:boolean }
export interface EffectProof {stat:string;required:string;provided:string;method:string}
export interface CompletionSpec {
  quality:number;augment:string;augmentAlternatives?:string[];proof:EffectProof[];
  defenceFloor?:{armour?:number;evasion?:number};
  sanctify?:{physicalMod:string;armourMod:string;requiredFracture:string;finalFloors:Record<string,number[]>;protectedTargets:Target[]};
}
export interface RolledMod { mod: string; tier: number; fractured?: boolean; crafted?: boolean; desecrated?: boolean; unrevealed?: boolean;values?:number[] }
export interface ItemState {
  rarity: 'Normal' | 'Magic' | 'Rare'; mods: RolledMod[];
  corrupted?: boolean; mirrored?: boolean; sanctified?: boolean;
  quality?: { type: string; amount: number };
  armourQuality?:number;augmentSockets?:number;augments?:string[];
  defences?:{armour?:number;evasion?:number};
}
export interface Candidate {
  id: string; label: string; kind: 'scratch' | 'partial' | 'owned';
  price: number; state: ItemState; itemLevel: number; url?: string;
  baseName?: string; observedAt?:number;
}
export interface CurrencyPrice { value: number; source: string; observedAt: number }
export type Prices = Record<string, CurrencyPrice | undefined>;
export interface PlanInput {
  data: ClassData; variant: string; baseName: string; itemLevel: number;
  targets: Target[]; candidates: Candidate[]; prices: Prices;
  budget: number; trials: number; seed: number; allowEstimates: boolean;
  maxRecipes?: number; allowLegacy?: boolean;
  objective?:'cost'|'safe'|'guaranteed';
  catalystEstimates?: boolean;
  completion?:CompletionSpec;
}
export interface Recipe {
  id: string; label: string; start: 'alchemy' | 'magic';
  transmute: string; augment: string; regal: string; exalt: string;
  transmuteFloor: number; regalFloor: number; exaltFloor: number;
  steering: boolean; rescue: 'none' | 'chaos' | 'annul'; essence?: Essence;
  swap?: { essence: Essence; side?: 'prefix' | 'suffix'; order: 'early' | 'late'; clearConflict?: boolean };
  fracture?: boolean; whittle?: boolean; repairSide?: 'prefix' | 'suffix';
  repairCurrency?: string; repairFloor?: number; greaterExalt?: boolean;
  flux?: 'fire' | 'cold' | 'lightning' | 'chaos';
  forge?: { currency: string; floor: number; upgrading?: boolean; count: number };
}
export interface RouteResult {
  id: string; candidate: Candidate; recipe: Recipe; trials: number; successes: number;
  probability: number; probabilityLow: number; probabilityHigh: number;
  attemptCost: number; expectedCost: number | null; successWithinBudget: number | null;
  probabilityMethod?: 'simulation' | 'weighted-enumeration'; enumeratedStates?: number;
  p50Cost: number | null; p90Cost: number | null;
  materials: { name: string; perAttempt: number; perSuccess: number | null }[];
  estimatedWeights: boolean; warnings: string[]; steps: string[];
  catalystEstimate?: boolean;
  rollFinishingPriced?:boolean;
  plan?: CraftPlan;
  randomSteps?:number;
}
export interface PlanStep {
  kind:'roll'|'essence'|'fracture'|'flux'|'prepare'|'desecrate'|'reveal'|'sanctify';
  target?:Target; label:string; currencies:string[];
  probability:number|null; chanceLabel:string; cost:number|null;
  before:ItemState; after:ItemState; onMiss:string;
  protectionChance?:number;
  quantities?: Record<string,number>;
  note?: string;
  catalystQuality?: number;
}
export interface CraftPlan { steps:PlanStep[]; order:string[]; rule:string; optimizedOrder:boolean }
export interface UnrankedPlan {
  candidate:Candidate;plan:CraftPlan;knownCost:number|null;reason:string;
  expectedCost:null;probability:null;
}
export interface ConditionalRoute {
  id: string; kind: Candidate['kind']; candidate: Candidate; label: string;
  methods: string[]; materials: { name: string; quantity: number; price: number | null }[];
  attemptCost: number | null; expectedCost: null; steps: string[]; reason: string;
  protectionChance?: number; evidence: string[];
}
export interface MethodCoverage { name: string; status: 'simulated' | 'unknown-odds' | 'not-needed' | 'unavailable'; detail: string; source: string }
export interface PlanResult { routes: RouteResult[]; rejected: { route: string; reason: string; kind?: Candidate['kind'] }[]; conditionalRoutes?: ConditionalRoute[]; coverage?: MethodCoverage[]; complete?: boolean;unranked?:UnrankedPlan; }

export function normalMods(data: ClassData, variant: string) {
  return data.mods.filter(m => m.section === 'normal' && m.tiers[variant]?.length);
}
export function allMods(data: ClassData, variant: string) {
  return data.mods.filter(m => m.tiers[variant]?.length);
}
export function outcomeOf(essence: Essence, variant: string) {
  return essence.outcomes?.[variant] ?? essence.matches[variant] ?? null;
}
export function affixCaps(data: ClassData, baseName: string): { prefix: number; suffix: number } {
  if (data.class === 'Jewels') return { prefix: 2, suffix: 2 };
  const base = data.bases.find(b => b.name === baseName);
  const caps = { prefix: 3, suffix: 3 };
  for (const implicit of base?.implicits ?? []) {
    implicit.lines.forEach((line, i) => {
      const value = implicit.values[i]?.[0] ?? 0;
      if (/Prefix Modifier allowed/.test(line)) caps.prefix += line.startsWith('-') ? -value : value;
      if (/Suffix Modifier allowed/.test(line)) caps.suffix += line.startsWith('-') ? -value : value;
    });
  }
  return caps;
}
