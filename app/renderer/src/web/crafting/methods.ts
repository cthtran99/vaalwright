import type { Candidate, ConditionalRoute, MethodCoverage, PlanInput } from './model';
import { affixCaps } from './model';
import {catalysts} from './catalysts';
import { forgeCurrencies, isWanted } from './advanced';

const KEYWORDS = 'https://poe2db.tw/us/Keywords';
const MECHANICS = 'https://poe2db.tw/us/Crafting';
const OMENS = 'https://poe2db.tw/us/Omen';
export function methodCoverage(input: Pick<PlanInput, 'data' | 'variant' | 'targets'>): MethodCoverage[] {
  const rows: MethodCoverage[] = [
    { name: 'Transmutation, Augmentation, Regal, Alchemy, Exalted', status: 'simulated', detail: 'Normal, Greater and Perfect currencies; legal modifier pools and item levels.', source: MECHANICS },
    { name: 'Ordinary essences', status: 'simulated', detail: 'Magic-to-rare upgrades with an unambiguous guaranteed outcome.', source: 'https://poe2db.tw/us/Essence' },
    { name: 'Perfect and corrupted essence swaps', status: 'simulated', detail: 'Random or side-steered removal, family conflicts and the crafted-slot limit. Random-effect essences stay unpriced.', source: 'https://poe2db.tw/us/Essence' },
    { name: 'Alloys and liquid emotions', status: 'simulated', detail: 'Guaranteed class-specific outcomes and Crystallisation where it applies.', source: KEYWORDS },
    { name: 'Chaos, Erasure and Whittling', status: 'simulated', detail: 'Side-specific removal, lowest modifier level, ties, fractures and Greater/Perfect added-modifier floors.', source: OMENS },
    { name: 'Annulment omens', status: 'simulated', detail: 'Prefix/suffix removal before adding or swapping a modifier.', source: OMENS },
    { name: 'Fracturing Orb', status: 'simulated', detail: 'At least four fracturable modifiers; one orb use before any existing fracture. Desecrated modifiers are not fractured.', source: KEYWORDS },
    { name: 'Forgemarks and upgrading marks', status: 'simulated', detail: 'Chosen unwanted slots, all marks before the first reforge, fixed sides, level floors and fractured results. Some bench details use community evidence.', source: KEYWORDS },
    { name: 'Resistance fluxes', status: 'simulated', detail: 'Elemental equivalents and the tested sole-Cold-to-Chaos tier map. Other Void mappings and fractured-source selection stay unresolved.', source: 'https://poe2db.tw/us/Stackable_Currency' },
    { name: 'Native glove prefix Desecration', status: 'simulated', detail: 'With estimates enabled, compare the last required glove prefix using the CoE weighted normal-pool model, three distinct groups, optional Echoes and Light-only safe retries. Actual reveal weights are unmeasured. Exclusive suffix mixtures remain unranked.', source: 'https://poe2db.tw/us/Desecrated_Modifiers' },
    { name: 'Desecration and Necromancy omens', status: 'unknown-odds', detail: 'Bones, side/lord steering, reveal, Echoes, Light retries and the Abyss mark are planned and priced per attempt. Craft of Exile assumes flat reveal weights; game weights remain unknown.', source: 'https://poe2db.tw/us/Desecrated_Modifiers' },
    { name: 'Berserking / Vorana’s prefix', status: 'unknown-odds', detail: 'Buy an item already carrying this prefix, then price the remaining craft. Creation odds are unknown; ordinary currency cannot add it.', source: 'https://gamingwithdaopa.ellatha.com/poe2/wiki/mods/berserkinfluencemaximumrage2/' },
    { name: 'Bloodmarks', status: 'unknown-odds', detail: 'Vial, class, suffix, level and one-mark constraints are checked. Bloodforged outcome weights are unknown.', source: KEYWORDS },
    { name: 'Greater Exaltation and omen stacking', status: input.data.class==='Gloves'?'simulated':'unknown-odds', detail: 'Two required-modifier draws use the same grade floor, sequential family exclusions and legal open slots. Side omens are used only when both draws fit that side.', source: OMENS },
    { name: 'Catalysing Exaltation', status: 'unknown-odds', detail: 'Optional CoE estimate: 20% and legal higher-quality jewellery setups, including Essence of the Breach to 40%. Prices the permanent prefix, removal, refill and subsequent attempts. Refined jewel catalysts are not ranked.', source: OMENS },
    { name: 'Hinekora’s Lock', status: input.data.class==='Gloves'&&input.targets.some(t=>t.mod==='suffix-to-level-of-all-melee-skills')?'simulated':'unknown-odds', detail: 'Reviewed glove plans compare priced previews, safe ordinary Divine resets, and Sanctification previews with all preparation and retry costs. Reset loops are excluded when tier ranges can lose an achieved final stat. Preview counts remain random estimates; other item recipes are not ranked with Locks.', source: 'https://poe2db.tw/us/Hinekoras_Lock' },
    { name: 'Corruption, Putrefaction and Sanctification', status: 'not-needed', detail: 'These change implicits, numerical rolls or item state. They cannot improve an ordinary modifier-tier target reliably; terminal risks are shown, not assigned invented odds.', source: KEYWORDS },
    { name: 'Divine, quality, catalysts, sockets and augments', status: 'not-needed', detail: 'They do not change the requested affix tiers. Numerical-roll, implicit and socket goals require a different target definition.', source: KEYWORDS },
    { name: 'Chance and Mirror', status: 'not-needed', detail: 'Chance targets a unique, while Mirror copies an existing finished item. Neither builds a non-unique affix combination from these bases.', source: MECHANICS },
    { name: 'Three-item reforging', status: 'unknown-odds', detail: 'Three bases can become a fresh item; the result distribution and three-item purchase basket are not established for this comparison.', source: MECHANICS },
    { name: 'Recombinator and Omen of Recombination', status: 'unavailable', detail: 'Disabled in the active game version. Old merge-item guides are not treated as live crafting routes.', source: 'https://www.pathofexile.com/forum/view-thread/3932540' },
    { name: 'Legacy Coronation, Alchemy and Homogenising omens', status: 'unavailable', detail: 'Retired or unavailable in the active league. They are not assumed obtainable just because an old guide lists them.', source: OMENS },
  ];
  return rows;
}
export function boneNames(className: string, itemLevel: number) {
  if (className === 'Jewels') return ['Preserved Cranium'];
  const part = ['Rings','Amulets','Belts'].includes(className) ? 'Collarbone' : ['Gloves','Boots','Helmets','Body Armours','Tower Shields','Crest Shields','Targes','Bucklers','Foci'].includes(className) ? 'Rib' : 'Jawbone';
  return [...(itemLevel <= 64 ? [`Gnawed ${part}`] : []), `Preserved ${part}`, ...(itemLevel >= 40 ? [`Ancient ${part}`] : [])];
}
export function allMaterialNames(input: Pick<PlanInput, 'data' | 'variant' | 'targets' | 'itemLevel' | 'completion'>) {
  return [...new Set([
    'Orb of Transmutation','Orb of Augmentation','Regal Orb','Orb of Alchemy','Exalted Orb','Chaos Orb','Orb of Annulment',
    'Greater Orb of Transmutation','Greater Orb of Augmentation','Greater Regal Orb','Greater Exalted Orb','Greater Chaos Orb',
    'Perfect Orb of Transmutation','Perfect Orb of Augmentation','Perfect Regal Orb','Perfect Exalted Orb','Perfect Chaos Orb',
    'Fracturing Orb',...(input.completion?["Armourer's Scrap","Artificer's Orb",input.completion.augment,...(input.completion.augmentAlternatives??[])]:[]),'Omen of Whittling','Omen of Sinistral Erasure','Omen of Dextral Erasure',
    'Omen of Sinistral Exaltation','Omen of Dextral Exaltation','Omen of Greater Exaltation',
    'Omen of Sinistral Annulment','Omen of Dextral Annulment','Omen of Greater Annulment',
    'Omen of Sinistral Crystallisation','Omen of Dextral Crystallisation',
    'Omen of Sinistral Necromancy','Omen of Dextral Necromancy','Omen of Abyssal Echoes','Omen of Light',
    'Omen of the Liege','Omen of the Sovereign','Omen of the Blackblooded','Omen of Putrefaction','Essence of the Abyss',
    'Blazing Flux','Chilling Flux','Crackling Flux','Void Flux',
    'Bloodvial of Komaki','Bloodvial of Eldra','Bloodvial of Rithva','Bloodvial of Sevira',
    ...catalysts.map(c=>c.name),'Omen of Catalysing Exaltation',"Hinekora's Lock",'Divine Orb','Vaal Orb','Omen of Sanctification',
    ...boneNames(input.data.class, input.itemLevel), ...forgeCurrencies(input.data).map(f => f.currency),
    ...input.data.essences.filter(e => e.variants.includes(input.variant)).map(e => e.name),
    ...(input.data.liquid ?? []).filter(e => e.variants.includes(input.variant)).map(e => e.name),
  ])];
}
export function buildConditionalRoutes(input: PlanInput): ConditionalRoute[] {
  const routes: ConditionalRoute[] = [];
  const byId = new Map(input.data.mods.map(m => [m.id,m]));
  const caps = affixCaps(input.data, input.baseName);
  const targetMods = input.targets.map(t => byId.get(t.mod)!);
  const add = (candidate: Candidate, label: string, materials: string[], steps: string[], reason: string, protectionChance?: number) => {
    const counts = materials.reduce<Record<string, number>>((out, name) => { out[name] = (out[name] ?? 0) + 1; return out; }, {});
    const priced = Object.entries(counts).map(([name,quantity]) => {
      const p = input.prices[name];
      return { name, quantity, price: p && Number.isFinite(p.value) && p.value > 0 && Number.isFinite(p.observedAt) && p.observedAt <= Date.now() && Date.now() - p.observedAt <= 35 * 60_000 ? p.value : null };
    });
    routes.push({ id: `${candidate.id}:conditional:${routes.length}`, candidate, kind: candidate.kind, label, methods: materials,
      materials: priced, attemptCost: priced.every(p => p.price !== null) ? candidate.price + priced.reduce((n,p) => n + p.quantity*p.price!,0) : null,
      expectedCost: null, steps, reason, protectionChance, evidence: ['https://poe2db.tw/us/Keywords','https://poe2db.tw/us/Desecrated_Modifiers','https://poe2db.tw/us/Omen'] });
  };
  for (const candidate of input.candidates) {
    if (input.targets.every(t => candidate.state.mods.some(r => r.mod === t.mod && r.tier <= t.tier))) continue;
    const preface = candidate.state.rarity === 'Rare' ? [] : ['Upgrade this base to Rare first. Its rolls and upgrade cost are additional to the attempt cost below.'];
    const missing = input.targets.filter(t => !candidate.state.mods.some(r => r.mod === t.mod && r.tier <= t.tier));
    for (const target of missing.filter(t => byId.get(t.mod)!.section !== 'bloodforged' && byId.get(t.mod)!.section !== 'crafted')) {
      const mod = byId.get(target.mod)!;
      const side = mod.kind;
      const alreadyDesecrated = candidate.state.mods.some(r => r.desecrated || byId.get(r.mod)?.section === 'desecrated');
      const fullSide = candidate.state.mods.filter(r => byId.get(r.mod)?.kind === side).length >= caps[side];
      const removable = candidate.state.mods.filter(r => !r.fractured && byId.get(r.mod)?.kind === side);
      if (fullSide && !removable.length) continue;
      const protection = candidate.state.rarity === 'Rare' ? (fullSide ? removable.filter(r => !isWanted(r, input.targets)).length / removable.length : 1) : undefined;
      const tier = mod.tiers[input.variant].find(t => t.tier === target.tier);
      const lord = /Ulaman/i.test(tier?.name ?? '') ? 'Omen of the Sovereign' : /Amanamu/i.test(tier?.name ?? '') ? 'Omen of the Liege' : /Kurgal/i.test(tier?.name ?? '') ? 'Omen of the Blackblooded' : undefined;
      const canLord = !['Belts','Quivers','Gloves','Boots','Helmets','Body Armours','Tower Shields','Crest Shields','Targes','Bucklers','Foci','Jewels'].includes(input.data.class);
      for (const bone of boneNames(input.data.class, candidate.itemLevel)) for (const echoes of [false,true]) {
        const materials = [bone, side === 'prefix' ? 'Omen of Sinistral Necromancy' : 'Omen of Dextral Necromancy', ...(lord && canLord ? [lord] : []), ...(echoes ? ['Omen of Abyssal Echoes'] : []), ...(alreadyDesecrated ? ['Omen of Light','Orb of Annulment'] : [])];
        add(candidate, `${bone} · ${side}${lord && canLord ? ' · lord omen' : ''}${echoes ? ' · Echoes' : ''}`, materials,
          [...preface, ...(alreadyDesecrated ? ['Remove the old desecrated modifier with Omen of Light + Orb of Annulment.'] : []), `Use ${materials.filter(n => !['Omen of Light','Orb of Annulment'].includes(n)).join(' + ')}.`, `At the Well of Souls, choose ${mod.lines.join(' / ')} at T${target.tier} or better if offered.`, ...(echoes ? ['Reroll the reveal options once with Echoes if the target is absent.'] : []), 'On a miss, Light + Annulment can clear the desecrated slot for another attempt. Recheck any ordinary modifier lost when making room.', 'Finish the remaining targets with the listed ordinary or crafted methods.'],
          'Reveal-option weights are unknown. This is a priced attempt, not an average cost to finish. Upgrades, retries and remaining targets add cost.', protection);
      }
      if (mod.section === 'desecrated') add(candidate, 'Essence of the Abyss → desecration', ['Essence of the Abyss', ...boneNames(input.data.class,candidate.itemLevel).filter(n => n.startsWith('Preserved')).slice(0,1), side === 'prefix' ? 'Omen of Sinistral Crystallisation' : 'Omen of Dextral Crystallisation'],
        [...preface, 'Clear an existing crafted modifier or conflicting family before applying the essence.', 'Use Essence of the Abyss with the matching Crystallisation omen. It removes a modifier and adds the Abyssal Lord mark.', 'Desecrate the mark. The mark is replaced by a higher-tier unrevealed modifier; reveal it and choose the target if offered.', 'Clear a missed reveal with Light + Annulment before retrying.'],
        'The higher-tier reveal distribution is unknown. Mark placement and removal can also change the starting item.');
    }
    if (targetMods.some(m => m.section === 'bloodforged') && candidate.itemLevel >= 65 && !candidate.state.mods.some(r => r.fractured)) {
      for (const target of targetMods.filter(m => m.section === 'bloodforged')) {
        const vials = target.tags?.flatMap(tag => tag.includes('karui') ? ['Bloodvial of Komaki'] : tag.includes('ezomyte') ? ['Bloodvial of Eldra'] : tag.includes('maraketh') ? ['Bloodvial of Rithva'] : tag.includes('vampire') ? ['Bloodvial of Sevira'] : []) ?? [];
        for (const vial of [...new Set(vials)]) add(candidate, `${vial} → Bloodforged suffix`, [vial],
          ['Before any fracture, replace a chosen unwanted suffix with the Bloodmark.', 'Place any Forgemarks before reforging. A mark still occupies its suffix slot.', 'Reforge once at the bench. The Bloodmark becomes a fractured Bloodforged modifier.', `Keep it if it grants ${target.lines.join(' / ')}; otherwise replace the starting item.`, ...preface],
          'Bloodforged weights are unknown. Vial eligibility follows the dataset’s faction tags; amulet pool differences are not fully established.');
      }
    }
    if (missing.length >= 2) add(candidate, 'Two-modifier Exaltation', ['Omen of Greater Exaltation','Exalted Orb'], [...preface, 'Keep two legal affix slots open.', 'Use Omen of Greater Exaltation with the chosen Exalted Orb.', 'Check both results before continuing.'], 'Omen stacking and slot-edge behavior are not established well enough for a reliable average.');
    if (['Rings','Amulets','Belts','Jewels'].includes(input.data.class)) add(candidate, 'Catalyst-weighted Exaltation', ['Omen of Catalysing Exaltation','Exalted Orb'], [...preface, 'Apply the catalyst type matching the modifier you want.', 'Use Catalysing Exaltation. It consumes the catalyst quality for the next Exalted attempt.'], 'The quality-to-weight multiplier is unknown. Catalyst quantity and cost are additional.');
    if (candidate.state.rarity === 'Rare') add(candidate, 'Preview an expensive craft with Hinekora’s Lock', ["Hinekora's Lock"], ['Use the Lock before the expensive step.', 'Inspect that step’s preview. Choose whether to accept it or change the item before proceeding.'], 'Preview branches, reset costs and the chosen next step are not priced as a complete success strategy.');
  }
  return routes;
}
