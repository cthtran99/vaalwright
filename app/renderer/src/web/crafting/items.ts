import type { ParsedItem } from '@/parser';
import type { FetchResult } from '../price-check/trade/pathofexile-trade';
import type { ClassData, ItemState, Mod, RolledMod } from './model';
import {catalystType} from './catalysts';
import { allMods, outcomeOf } from './model';

export function modText(text: string) {
  return text.replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/[\[\]]/g,'')
    .replace(/\([^)]*\)/g,'').replace(/[-+]?\d+(?:\.\d+)?/g,'#').replace(/[+-](?=#)/g,'')
    .replace(/— Unscalable Value/gi,'').replace(/\s+/g,' ').trim().toLowerCase();
}
function matchAffix(data: ClassData, variant: string, name: string, type: string, texts: string[] = [], tier?: number, level?: number): RolledMod | null {
  const kind = /prefix/i.test(type) ? 'prefix' : /suffix/i.test(type) ? 'suffix' : undefined;
  let hits = allMods(data,variant).filter(m => !kind || m.kind === kind).flatMap(mod => mod.tiers[variant].map(t => ({ mod, t })));
  const special = /crafted|desecrated|fractured|bloodforged/.test(type);
  if (!special) hits = hits.filter(h => ['normal','acquired'].includes(h.mod.section));
  if (/crafted/.test(type)) {
    const outcomes = [...data.essences,...(data.liquid ?? [])].map(e=>outcomeOf(e,variant)).filter(Boolean);
    hits = hits.filter(h => h.mod.section === 'crafted' || outcomes.some(o=>o!.mod===h.mod.id&&o!.tier===h.t.tier));
  }
  if (/desecrated/.test(type)) hits = hits.filter(h => ['normal','desecrated'].includes(h.mod.section));
  if (texts.length) {
    const normalized = texts.map(modText);
    const byText = hits.filter(h => h.mod.lines.every(line => normalized.includes(modText(line))));
    if (!byText.length) return null;
    hits = byText;
  }
  const byName = name ? hits.filter(h => h.t.name === name) : [];
  if (byName.length) hits = byName;
  else if (!texts.length) return null;
  if (tier != null && tier > 0) { const tierHits = hits.filter(h => h.t.tier === tier); if (tierHits.length) hits = tierHits; }
  if (level != null) { const levels = hits.filter(h => h.t.ilvl === level); if (levels.length) hits = levels; }
  if (hits.length !== 1) return null;
  const hit = hits[0];
  const numeric=hit.mod.lines.flatMap(line=>{const matches=texts.filter(t=>modText(t)===modText(line));return matches.length===1?(matches[0].match(/[-+]?\d+(?:\.\d+)?/g)??[]).map(Number):[];});
  const count=hit.mod.lines.reduce((n,line)=>n+(line.match(/#/g)??[]).length,0);
  return { ...(numeric.length===count&&count?{values:numeric}:{}),mod: hit.mod.id, tier: hit.t.tier, fractured: /fractured/.test(type), ...(/crafted/.test(type) || hit.mod.section === 'crafted' ? {crafted:true}:{}), ...(/desecrated/.test(type) || hit.mod.section === 'desecrated' ? {desecrated:true}:{}) };
}
export function readParsedModifiers(item: ParsedItem, data: ClassData, variant: string) {
  const mods: RolledMod[] = [], unknown: string[] = [];
  for (const modifier of item.newMods) {
    if (!['explicit','fractured','crafted','desecrated','veiled'].includes(modifier.info.type)) continue;
    const texts = modifier.stats.map(s => s.stat.ref);
    const hit = matchAffix(data,variant,modifier.info.name ?? '', `${modifier.info.type} ${modifier.info.generation ?? ''}`, texts, modifier.info.tier);
    if (hit) mods.push(hit); else unknown.push(texts.join(' / ') || modifier.info.name || 'Unrevealed modifier');
  }
  unknown.push(...item.unknownModifiers.filter(m => ['explicit','fractured','crafted','desecrated','veiled'].includes(m.type)).map(m => m.text));
  return { mods, unknown };
}
export function fromParsedItem(item: ParsedItem, data: ClassData, variant: string): ItemState {
  if (!['Normal','Magic','Rare'].includes(item.rarity ?? '')) throw new Error('Unique items can be priced, but cannot use these affix-crafting routes.');
  if (item.isUnidentified || item.isCorrupted || item.isMirrored || item.isSanctified || item.isUnmodifiable) throw new Error('This item can be priced, but cannot be modified.');
  const read = readParsedModifiers(item,data,variant);
  if (read.unknown.length) throw new Error(`Unmatched modifiers: ${read.unknown.join('; ')}. The price check can still run.`);
  if (item.rarity !== 'Normal' && !read.mods.length) throw new Error('No affix details were copied. Hover the tooltip and copy advanced text with Ctrl+Alt+C.');
  return { rarity: item.rarity as ItemState['rarity'], mods: read.mods,armourQuality:['Helmets','Gloves','Boots','Body Armours'].includes(data.class)?item.quality:undefined, ...(item.qualityType&&item.quality!=null?{quality:{type:catalystType(item.qualityType)??'unknown',amount:item.quality}}:{}) };
}
export function fromTradeItem(item: FetchResult['item'], data: ClassData, variant: string, forCraft = true): ItemState {
  if (!item.identified || !['Normal','Magic','Rare'].includes(item.rarity)) throw new Error('Unique or unidentified listing.');
  if (forCraft && (item.corrupted || item.sanctified || item.duplicated)) throw new Error('This listing cannot be modified.');
  const mods: RolledMod[] = [];
  const lists = ['explicit','fractured','crafted','desecrated','mutated','veiled'] as const;
  const groups = new Map<string,{name:string;type:string;tier?:number;level?:number;texts:string[]}>();
  const unknown: string[] = [];
  let rawCount = 0;
  for (const type of lists) {
    const raw: NonNullable<FetchResult['item']['explicitMods']>[number][] | undefined = item[`${type}Mods`];
    if (!raw?.length) continue;
    rawCount += raw.length;
    if (raw.every(line => typeof line !== 'string')) {
      for (const line of raw) {
        if (typeof line === 'string') continue;
        const source = /desecrated/.test(line.hash) ? 'desecrated' : /crafted/.test(line.hash) ? 'crafted' : /fractured/.test(line.hash) ? 'fractured' : type;
        if (!line.mods?.length) { unknown.push(line.description); continue; }
        for (const meta of line.mods) {
          // Magnitudes describe this stat line, not the modifier's identity.
          // Hybrid affixes have different magnitude ranges on their two lines.
          const key = JSON.stringify([source,meta.name,meta.tier,meta.level]);
          const group = groups.get(key) ?? { name:meta.name ?? '',type:source,tier:Number(meta.tier?.match(/\d+/)?.[0]) || undefined,level:meta.level,texts:[] as string[] };
          group.texts.push(line.description); groups.set(key,group);
        }
      }
    } else {
      const metadata = item.extended?.mods?.[type] ?? [];
      if (!metadata.length) { unknown.push(...raw.map(r => typeof r === 'string' ? r : r.description)); continue; }
      for (const meta of metadata) {
        const texts = raw.map(r => typeof r === 'string' ? r : r.description);
        groups.set(`${type}:${meta.name}:${meta.tier}:${meta.level}`, { name:meta.name,type,tier:Number(meta.tier?.match(/\d+/)?.[0]) || undefined,level:meta.level,texts });
      }
    }
  }
  for (const group of groups.values()) {
    const hit = matchAffix(data,variant,group.name,group.type,group.texts,group.tier,group.level);
    if (!hit) { unknown.push(group.texts.join(' / ')); continue; }
    if (!mods.some(r => r.mod === hit.mod && r.tier === hit.tier)) mods.push(hit);
  }
  if (item.rarity !== 'Normal' && !mods.length) throw new Error('Trade listing lacks exact modifier metadata.');
  const covered = mods.flatMap(r => data.mods.find(m => m.id === r.mod)!.lines).length;
  if (forCraft && (unknown.length || covered !== rawCount)) throw new Error('Trade modifier metadata is incomplete or combines affixes.');
  if(forCraft&&['Helmets','Gloves'].includes(data.class)&&mods.some(r=>{const tier=data.mods.find(m=>m.id===r.mod)!.tiers[variant].find(t=>t.tier===r.tier)!;return r.values&&r.values.some((v,i)=>!tier.values[i]?.length||v<Math.min(...tier.values[i])||v>Math.max(...tier.values[i]));}))throw new Error('Trade modifier values do not match the identified armour affix.');
  const propertyName=(name:string)=>name.replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/[\[\]]/g,'').trim();
  const qualityProp=item.properties?.find(p=>/^Quality \(([^)]+)\)$/i.test(propertyName(p.name)));
  const qualityText=qualityProp?propertyName(qualityProp.name).match(/\(([^)]+)\)/)?.[1]:undefined;
  const qualityType=qualityText?catalystType(qualityText):undefined;
  const qualityAmount=Number(qualityProp?.values[0]?.[0]?.replace(/[^\d.]/g,''));
  const raw=item as unknown as {socketedItems?:{name?:string;typeLine?:string;baseType?:string}[];sockets?:unknown[]};
  const property=(name:string)=>{const p=item.properties?.find(p=>propertyName(p.name)===name),n=Number(p?.values[0]?.[0]?.replace(/[^\d.]/g,''));return Number.isFinite(n)?n:undefined;};
  return {armourQuality:property('Quality'),augmentSockets:raw.sockets?.length,augments:raw.socketedItems?.map(a=>a.name||a.typeLine||a.baseType||'').filter(Boolean),defences:{armour:property('Armour'),evasion:property('Evasion Rating')}, ...(qualityType&&Number.isFinite(qualityAmount)?{quality:{type:qualityType,amount:qualityAmount}}:{}),rarity:item.rarity as ItemState['rarity'],mods,corrupted:item.corrupted,sanctified:item.sanctified,mirrored:item.duplicated };
}
export function targetsPresent(state: ItemState, targets: { mod:string;tier:number }[]) {
  return targets.every(t => state.mods.some(r => r.mod === t.mod && r.tier <= t.tier));
}
export function targetLabel(mod: Mod) { return mod.lines.join(' / '); }
