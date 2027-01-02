import {createSearchPlan,expandExactQueries,type MarketQuery} from './trade-search-plan';
import {isTradeRequestError} from '../price-check/trade/trade-error';
import {quoteRefreshBatches} from './quote-refresh';
import {MarketCache,marketScopeKey} from './market-cache';
import {matchesCompletion} from './completion';
import {tradeQuoteTime} from './price-age';
import {checkRollFloors} from './roll-finishing';
import { usePoeninja } from '../background/Prices';
import { AppConfig, poeWebApi } from '../Config';
import { requestTradeResultList, requestResults, createTradeRequest } from '../price-check/trade/pathofexile-trade';
import type { PricingResult } from '../price-check/trade/pathofexile-trade';
import type { Candidate, ClassData, Prices, Target } from './model';
import { recipes } from './engine';
import { fromTradeItem } from './items';
import { getCurrencyDetailsId } from '../price-check/trends/getDetailsId';
import { Host } from '../background/IPC';
import { createFilters } from '../price-check/filters/create-item-filters';
import { createExactStatFilters } from '../price-check/filters/create-stat-filters';
import type { ParsedItem } from '@/parser';
import { modText } from './items';
import { allMaterialNames } from './methods';
import {goalPresent,frozenFinal,satisfiesPreparation} from './goals';
import {breachEssence} from './catalysts';
import {methodSearchTargets,methodStartingRarity} from './target-methods';

import {makeQuery,selectPartialCandidates,purchasedFractureMatches} from './trade-search';
import type {MappingFile} from './trade-search';
export {makeQuery} from './trade-search';
export interface ItemQuote { minimum: number | null; median: number | null; maximum: number | null; rows: {id:string;price:number;seller:string;icon?:string}[]; url:string; observedAt:number; currencyObservedAt?:number; warnings:string[] }
let dynamicMapping: { at:number; rows:MappingFile['dynamic'] } | undefined;
async function mappingsFor(signal: AbortSignal) {
  const file = await fetch('/crafting/trade-stats.json',{signal}).then(r => r.json()) as MappingFile;
  if (!dynamicMapping || Date.now()-dynamicMapping.at > 30*60_000) {
    try {
      const response = await Host.proxy('www.pathofexile.com/api/trade2/data/stats',{signal});
      if (response.ok) {
        const parsed = await response.json() as {result:{id:string;entries:{id:string;text:string}[]}[]};
        const rows: NonNullable<MappingFile['dynamic']> = {};
        for (const group of parsed.result) if (['explicit','fractured','crafted','desecrated'].includes(group.id)) for (const stat of group.entries) (rows[modText(stat.text)] ??= []).push({id:stat.id,type:group.id});
        dynamicMapping = {at:Date.now(),rows};
      }
    } catch (error) { if (signal.aborted) throw error; }
  }
  file.dynamic = dynamicMapping?.rows;
  return file;
}
async function economyFor(signal:AbortSignal) {
  const economy=usePoeninja();
  if (!economy.lastUpdateAt.value || Date.now()-economy.lastUpdateAt.value > 30000) await economy.refreshPrices();
  assertActive(signal);
  if (!economy.lastUpdateAt.value || Date.now()-economy.lastUpdateAt.value > 35*60_000) throw new Error('Could not load material prices. Check the league and connection.');
  return economy;
}
function divinePrice(row:PricingResult, economy:ReturnType<typeof usePoeninja>) {
  if (['divine','div'].includes(row.priceCurrency)) return row.priceAmount;
  const price=economy.findPriceByQuery(getCurrencyDetailsId(row.priceCurrency));
  return price?.primaryValue ? row.priceAmount*price.primaryValue : NaN;
}
export async function priceItem(item:ParsedItem, league:string, signal:AbortSignal):Promise<ItemQuote> {
  if (!league) throw new Error('Choose a league.');
  const economy=await economyFor(signal);
  const filters=createFilters(item,{league,currency:null,listingType:'securable',collapseListings:'api',activateStockFilter:false,exact:true,useEn:true});
  const stats=createExactStatFilters(item,item.statsByType,{searchStatRange:0,defaultAllSelected:true});
  assertActive(signal);
  const search=await requestTradeResultList(createTradeRequest(filters,stats,item),league,signal);
  assertActive(signal);
  const results=search.result.length ? await requestResults(search.id,search.result.slice(0,10),{accountName:AppConfig().accountName,signal}) : [];
  assertActive(signal);
  const rows=results.filter(r=>!r.isMine&&!r.gone&&(r.accountStatus==='online'||r.isInstantBuyout)).map(r=>({id:r.id,price:divinePrice(r,economy),seller:r.accountName,icon:r.rawItem?.icon})).filter(r=>r.price>0&&Number.isFinite(r.price)).sort((a,b)=>a.price-b.price);
  const values=rows.map(r=>r.price), n=values.length;
  return {minimum:values[0]??null,maximum:values[n-1]??null,median:n?(n%2?values[(n-1)/2]:(values[n/2-1]+values[n/2])/2):null,rows,url:`https://${poeWebApi()}/trade2/search/poe2/${encodeURIComponent(league)}/${search.id}`,observedAt:tradeQuoteTime(results),currencyObservedAt:economy.lastUpdateAt.value,warnings:['These are asking prices for comparable listings, not completed sales.']};
}
export interface MarketResult {
  scope?:string;searchComplete?:boolean;searchObservedAt?:number;
  candidates: Candidate[]; finished: { id: string; price: number; url: string; seller: string; observedAt?:number }[];
  prices: Prices; observedAt: number; currencyObservedAt?:number; league: string; warnings: string[]; links: { label: string; url: string }[];
}
const marketCache=new MarketCache();
function assertActive(signal: AbortSignal) { if (signal.aborted) throw new DOMException('Cancelled', 'AbortError'); }
export async function loadMarket(args: {
  data: ClassData; variant: string; baseName: string; itemLevel: number; targets: Target[];
  league: string; signal: AbortSignal; progress: (message: string) => void;objective?:'cost'|'safe'|'guaranteed';catalystEstimates?:boolean;completion?:import('./model').CompletionSpec;
  prepare?: (candidates:Candidate[],prices:Prices)=>void;
  cached?:MarketResult|null;forceRefresh?:boolean;
}): Promise<MarketResult> {
  const { data, variant, baseName, itemLevel, targets, league, signal, progress } = args;
  if (!league.trim()) throw new Error('Choose a trade league first.');
  assertActive(signal);
  const scope=await marketScopeKey({...args,accountName:AppConfig().accountName});assertActive(signal);
  if(!args.forceRefresh){const cached=marketCache.get(scope,args.cached);if(cached){progress('Using recently checked prices…');args.prepare?.(cached.candidates,cached.prices);return cached;}}
  const mappings = await mappingsFor(signal);
  const preparedTargets=targets.map(t=>{const tiers=args.completion?.sanctify&&t.rollFloor&&!t.exactTier?data.mods.find(m=>m.id===t.mod)!.tiers[variant]?.filter(r=>satisfiesPreparation({mod:t.mod,tier:r.tier},t,{data,variant,completion:args.completion})):[];return{...t,tier:tiers?.length?Math.max(...tiers.map(r=>r.tier)):t.tier,rollFloor:undefined};});
  const finishedTargets=args.completion?.sanctify?targets.map(t=>({...t,exactTier:false,rollFloor:args.completion!.sanctify!.finalFloors[t.mod]})):targets;
  // Validate all searches before issuing any price request.
  const queries:MarketQuery[] = (['finished', 'partial', 'scratch'] as const).flatMap(mode => {
    const body=makeQuery(data,variant,baseName,itemLevel,mode==='finished'?finishedTargets:mode==='partial'?preparedTargets:targets,mappings,mode);
    return[{mode,label:mode as string,body,...(mode==='finished'?{proofGroup:'finished' as const}:{})}];
  });
  const acquired=targets.filter(t=>data.mods.find(m=>m.id===t.mod)?.section==='acquired');
  if(acquired.length){const body=makeQuery(data,variant,baseName,itemLevel,acquired,mappings,'partial');body.query.stats=makeQuery(data,variant,baseName,itemLevel,acquired,mappings,'finished').query.stats;if(body.query.stats.length)queries.push({mode:'partial',label:'Existing Berserking prefix',body,required:acquired});}
  if(args.objective&&args.objective!=='cost'){
    // Cheap one-mod listings bias every result toward generic orb progression.
    // Also sample near-finished items, including targets with no guaranteed add.
    // Guaranteed additions get priority; bound the extra searches to three.
    const searchTargets=methodSearchTargets(data,variant,targets);
    for(const target of searchTargets){
      const required=preparedTargets.filter(t=>t.mod!==target.mod);if(!required.length)continue;
      const body=makeQuery(data,variant,baseName,itemLevel,required,mappings,'partial');body.query.stats=makeQuery(data,variant,baseName,itemLevel,required,mappings,'finished').query.stats;
      const rarity=methodStartingRarity(data,variant,target);
      if(rarity==='magic'&&required.length>2)continue;
      if(rarity)body.query.filters.type_filters.filters.rarity.option=rarity;
      queries.push({mode:'partial',label:'Prepare '+target.mod,body,required,proofGroup:'near-finish'});
    }
    queries.push({mode:'scratch',label:'Magic bases',body:makeQuery(data,variant,baseName,itemLevel,targets,mappings,'scratch','magic')});
  }
  const fractureSeed=targets.find(t=>t.mod===args.completion?.sanctify?.requiredFracture);
  if(fractureSeed){const magic=makeQuery(data,variant,baseName,itemLevel,[fractureSeed],mappings,'finished');magic.query.filters.type_filters.filters.rarity.option='magic';if(magic.query.stats.length)queries.push({mode:'partial',label:'Magic required-modifier seeds',body:magic,required:[fractureSeed]});const body=makeQuery(data,variant,baseName,itemLevel,[fractureSeed],mappings,'finished');if(body.query.stats.length)queries.push({mode:'partial',label:'Required modifier before fracturing',body,required:[fractureSeed]});}
  for(const target of [...targets.filter(t=>t.mod===args.completion?.sanctify?.requiredFracture),...targets].filter((t,i,a)=>a.findIndex(x=>x.mod===t.mod)===i).slice(0,args.completion?.sanctify?targets.length:3)){
    if(args.completion?.sanctify){const floors=args.completion.sanctify.finalFloors[target.mod];if(!data.mods.find(m=>m.id===target.mod)?.tiers[variant]?.some(t=>t.values.length===floors?.length&&floors.every((n,i)=>Math.max(...t.values[i])>=n)))continue;}
    const frozenTarget=args.completion?.sanctify?{...target,exactTier:false,rollFloor:args.completion.sanctify.finalFloors[target.mod]}:target;
    const body=makeQuery(data,variant,baseName,itemLevel,[frozenTarget],mappings,'finished','normal','fractured');
    // Never turn a missing fractured-stat mapping into an unfiltered search.
    if(body.query.stats.length)queries.push({mode:'partial',label:'Fractured '+target.mod,body,fractured:target});
  }
  if(fractureSeed&&args.completion?.sanctify){
    for(const target of targets.filter(t=>t.mod!==fractureSeed.mod&&t.mod!==args.completion!.sanctify!.physicalMod)){
      const frozenTargets=[fractureSeed,target].map(t=>({...t,exactTier:false,rollFloor:args.completion!.sanctify!.finalFloors[t.mod]}));
      const body=makeQuery(data,variant,baseName,itemLevel,frozenTargets,mappings,'finished','normal','fractured');
      const name=target.mod===args.completion.sanctify.armourMod?'Armour':target.mod==='prefix-to-maximum-life'?'Life':target.mod==='suffix-to-chaos-resistance'?'Chaos resistance':'Armour applies to elemental damage';
      if(body.query.stats.length===frozenTargets.length)queries.push({mode:'partial',label:'Fractured Melee + '+name,body,fractured:fractureSeed,fracturedTargets:frozenTargets,proofGroup:'paired-fractures'});
    }
  }
  if(args.catalystEstimates){
    const breach=breachEssence(data,variant);
    if(breach){
      const body=makeQuery(data,variant,baseName,itemLevel,[breach.outcome],mappings,'finished','normal','fractured');
      if(body.query.stats.length)queries.push({mode:'partial',label:'Breach quality-cap bases',body,fractured:breach.outcome});
    }
  }
  queries.splice(0,queries.length,...expandExactQueries(queries));
  const economy = await economyFor(signal);
  progress('Refreshing currency and crafting-material prices…');
  assertActive(signal);
  const observedAt = economy.lastUpdateAt.value;
  if (!observedAt || Date.now() - observedAt > 35 * 60_000) throw new Error('Material prices could not be refreshed. Check the connection and league, then retry.');
  const prices: Prices = {};
  const warnings: string[] = [];
  const materials = new Set<string>(allMaterialNames({data,variant,targets,itemLevel,completion:args.completion}));
  if(targets.some(t=>t.rollFloor))materials.add('Divine Orb');
  for (const recipe of recipes(data, variant, targets)) {
    [recipe.transmute, recipe.augment, recipe.regal, recipe.exalt, recipe.essence?.name].forEach(name => { if (name) materials.add(name); });
  }
  for (const name of materials) {
    const found = economy.findPriceByQuery({ ns: 'ITEM', name });
    if (found && Number.isFinite(found.primaryValue) && found.primaryValue > 0) prices[name] = { value: found.primaryValue, source: found.url, observedAt };
  }
  const toDivine = (row: PricingResult) => {
    if (row.priceCurrency === 'divine' || row.priceCurrency === 'div') return row.priceAmount;
    const quote = economy.findPriceByQuery(getCurrencyDetailsId(row.priceCurrency));
    return quote?.primaryValue ? row.priceAmount * quote.primaryValue : NaN;
  };
  const candidates: Candidate[] = [], finished: MarketResult['finished'] = [], links: MarketResult['links'] = [];
  const sellers = new Set<string>(),quotedListings=new Map<string,PricingResult>();let searchComplete=true,searchObservedAt=Date.now();
  const chooseCandidates=()=>{
    const baseCandidates=candidates.filter(c=>c.kind==='scratch');
    const partial=selectPartialCandidates(candidates.filter(c=>c.kind==='partial'),targets,data,variant,!!args.objective&&args.objective!=='cost',!!args.catalystEstimates,args.completion);
    const bases=args.objective&&args.objective!=='cost'?[...baseCandidates.filter(c=>c.state.rarity==='Normal').slice(0,1),...baseCandidates.filter(c=>c.state.rarity==='Magic').slice(0,2)]:baseCandidates.slice(0,baseCandidates[0]?.state.rarity==='Magic'?3:1);
    return [...bases,...partial];
  };
  const searchPlan=createSearchPlan(queries,body=>requestTradeResultList(body as unknown as Parameters<typeof requestTradeResultList>[0],league,signal,{maxAgeMs:args.forceRefresh?0:undefined}),()=>assertActive(signal));
  for (const query of queries) {
    const {mode,body,label,required,fractured,fracturedTargets}=query;
    try {
    assertActive(signal);
    progress(`Checking ${mode === 'scratch' ? 'clean bases' : mode === 'partial' ? 'partial items' : 'finished items'} on trade…`);
    // The desktop proxy queues real requests; cached lookups do not borrow quota.
    const planned=await searchPlan.search(query),search=planned.result;
    searchObservedAt=search.observedAt&&search.observedAt>0&&search.observedAt<=Date.now()?Math.min(searchObservedAt,search.observedAt):0;
    assertActive(signal);
    const url = `https://${poeWebApi()}/trade2/search/poe2/${encodeURIComponent(league)}/${encodeURIComponent(search.id)}`;
    links.push({ label:planned.combined?label+' (combined availability)':label, url });
    const rows:PricingResult[]=[];
    const sample=fracturedTargets?40:fractured&&fractured.mod===args.completion?.sanctify?.requiredFracture?60:(query.sourceLabel??label)==='Required modifier before fracturing'?30:fractured?20:10;
    for(let offset=0;offset<Math.min(sample,search.result.length);offset+=10){const ids=search.result.slice(offset,offset+10),missing=ids.filter(id=>!quotedListings.has(id));if(missing.length){assertActive(signal);for(const row of await requestResults(search.id,missing,{accountName:AppConfig().accountName,signal,maxAgeMs:args.forceRefresh?0:undefined}))quotedListings.set(row.id,row);}rows.push(...ids.flatMap(id=>quotedListings.get(id)??[]));}
    for (const row of rows) {
      assertActive(signal);
      const price = toDivine(row);
      if (!(price > 0) || !Number.isFinite(price)) { warnings.push(`${mode}: a listing's ${row.priceCurrency} price could not be converted reliably.`); continue; }
      if (row.isMine || row.gone || !row.observedAt || Date.now() - row.observedAt > 5 * 60_000 || (row.accountStatus !== 'online' && !row.isInstantBuyout)) continue;
      const item = row.rawItem;
      if (!item || item.baseType !== baseName || !item.ilvl || item.ilvl < itemLevel) continue;
      try {
        const checkedForPurchase = fromTradeItem(item, data, variant, false);
        const purchaseLines=(item.explicitMods??[]).map(r=>typeof r==='string'?r:r.description);
        const matched = args.completion?matchesCompletion(checkedForPurchase,targets,args.completion,{data,variant}):targets.every(t=>goalPresent(checkedForPurchase,t,data,variant))&&checkRollFloors(purchaseLines,targets,{data});
        if(required&&!required.every(t=>goalPresent(checkedForPurchase,t,data,variant)))continue;
        if(fracturedTargets&&!fracturedTargets.every(t=>checkedForPurchase.mods.some(r=>frozenFinal(r,t,{data,variant,completion:args.completion}))))continue;
        if(fractured&&!purchasedFractureMatches(checkedForPurchase,fractured,{data,variant,completion:args.completion}))continue;
        const itemUrl = url + `#${encodeURIComponent(row.id)}`;
        if (matched) {
          if (!finished.some(r => r.id === row.id)) finished.push({ id: row.id, price, url: itemUrl, seller: row.accountName,observedAt:row.observedAt });
          continue;
        }
        if (mode === 'finished') continue;
        const state = fromTradeItem(item, data, variant);
        if (sellers.has(`${label}:${row.accountName}`)||candidates.some(c=>c.id===row.id)) continue;
        sellers.add(`${label}:${row.accountName}`);
        candidates.push({ id: row.id, label: `${item.baseType} · ${state.rarity} · ${state.mods.length} affixes · ilvl ${item.ilvl}`,baseName:item.baseType, kind: mode === 'scratch' ? 'scratch' : 'partial', price, state, itemLevel: item.ilvl, url: itemUrl,observedAt:row.observedAt });
      } catch (error) { warnings.push(`${mode}: skipped listing — ${(error as Error).message}`); }
    }
    } catch(error) { if(signal.aborted||isTradeRequestError(error))throw error;searchComplete=false;warnings.push(`${label} search failed: ${(error as Error).message}`); }
    if(label==='scratch'&&!candidates.some(c=>c.kind==='scratch')&&!queries.some(q=>q.label==='Magic bases'))queries.push({mode:'scratch',label:'Magic bases',body:makeQuery(data,variant,baseName,itemLevel,targets,mappings,'scratch','magic')});
    args.prepare?.(chooseCandidates(),prices);
  }
  finished.sort((a, b) => a.price - b.price);
  // Bound simulations; diversify price/starting states rather than hide the search links.
  let selectedCandidates = chooseCandidates();
  const refresh=quoteRefreshBatches([...selectedCandidates,...finished],Date.now(),15000);
  if(refresh.length){
    progress('Rechecking selected listing prices before calculating…');
    const updated=new Map<string,PricingResult>();
    for(const batch of refresh){assertActive(signal);const rows=await requestResults(batch.query,batch.ids,{accountName:AppConfig().accountName,signal,maxAgeMs:15000});for(const row of rows)updated.set(row.id,row);}
    const refreshedIds=new Set(refresh.flatMap(b=>b.ids));
    const valid=(row:PricingResult|undefined)=>row&&!row.gone&&!row.isMine&&(row.accountStatus==='online'||row.isInstantBuyout)&&row.rawItem?.baseType===baseName&&row.rawItem.ilvl!>=itemLevel&&toDivine(row)>0;
    selectedCandidates=selectedCandidates.flatMap(candidate=>{
      if(!refreshedIds.has(candidate.id))return[candidate];const row=updated.get(candidate.id);if(!valid(row))return[];
      try{const checked=fromTradeItem(row!.rawItem!,data,variant,false);if(args.completion&&matchesCompletion(checked,targets,args.completion,{data,variant})){if(!finished.some(f=>f.id===candidate.id))finished.push({id:candidate.id,price:toDivine(row!),url:candidate.url!,seller:row!.accountName,observedAt:row!.observedAt});return[];}const state=fromTradeItem(row!.rawItem!,data,variant);return[{...candidate,state,price:toDivine(row!),observedAt:row!.observedAt,itemLevel:row!.rawItem!.ilvl!,kind:candidate.kind==='scratch'&&state.rarity==='Rare'?'partial' as const:candidate.kind}];}catch{return[];}
    });
    for(let i=finished.length-1;i>=0;i--){const old=finished[i];if(!refreshedIds.has(old.id))continue;const row=updated.get(old.id);try{const state=valid(row)?fromTradeItem(row!.rawItem!,data,variant,false):undefined;if(!state||!(args.completion?matchesCompletion(state,targets,args.completion,{data,variant}):targets.every(t=>goalPresent(state,t,data,variant))&&checkRollFloors((row!.rawItem!.explicitMods??[]).map(r=>typeof r==='string'?r:r.description),targets,{data})))finished.splice(i,1);else finished[i]={...old,price:toDivine(row!),observedAt:row!.observedAt};}catch{finished.splice(i,1);}}
    finished.sort((a,b)=>a.price-b.price);
  }
  if (!finished.length) warnings.push('No finished match was verified in the fetched sample. This does not mean none exists; open the finished search for more listings.');
  if (!selectedCandidates.some(c => c.kind === 'scratch')) warnings.push('No Normal or Magic base was verified in the fetched samples. The recipe is still available; enter an actual Normal-base quote beside the comparison to calculate its total.');
  if (!selectedCandidates.some(c => c.kind === 'partial')) warnings.push('No partial listing had complete, supported affix metadata in the fetched sample.');
  const result:MarketResult={scope,searchComplete,searchObservedAt,candidates: selectedCandidates, finished, prices, observedAt: tradeQuoteTime([...selectedCandidates,...finished]), currencyObservedAt:observedAt, league, warnings: [...new Set(warnings)], links};if(searchComplete)marketCache.put(scope,result);return result;
}
