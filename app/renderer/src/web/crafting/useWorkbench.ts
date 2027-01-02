import {runOptimizer} from './optimizer-runner';
import {createOptimizerPipeline} from './optimizer-pipeline';
import {prepareComparisonCache} from './comparison-cache';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { ParsedItem } from '@/parser';
import { parseClipboard } from '@/parser';
import { Host } from '../background/IPC';
import { AppConfig } from '../Config';
import { useLeagues } from '../background/Leagues';
import type { Widget, WidgetManager, PriceCheckWidget } from '../overlay/interfaces';
import { openCoE } from '../item-check/hotkeyable-actions';
import { allMods, affixCaps } from './model';
import type { Candidate, ClassData, PlanInput, PlanResult, Prices, RouteResult, Target, Mod, ConditionalRoute } from './model';
import { fromParsedItem, readParsedModifiers } from './items';
import { loadMarket } from './live';
import type { MarketResult } from './live';
import { validatePlan, recipes } from './engine';
import { buildGuide, targetDescription } from './guide';
import { routeStatus } from './route-status';
import {marketPricesStale} from './price-age';
import { allMaterialNames, methodCoverage } from './methods';
import {compareRoutes} from './ranking';
import {preparationPresent} from './goals';
import {useSavedCrafts} from './useSavedCrafts';
import type {CraftSnapshot,CraftSource} from '../../../../shared/craft-library';
import {guaranteedMethods} from './target-methods';

export function useWorkbench(config: Widget) {
  const wm=inject<WidgetManager>('wm')!;
  const catalogue=ref<{class:string;file:string}[]>([]), data=shallowRef<ClassData|null>(null);
  const className=ref('Rings'),baseName=ref('Amethyst Ring'),itemLevel=ref(82),budget=ref(20);
  const targets=ref<Target[]>([]),rawText=ref(''),search=ref(''),sourceFilter=ref('all');
  const item=shallowRef<ParsedItem|null>(null);
  const craftSource=ref<CraftSource|null>(null);
  const completion=ref<import('./model').CompletionSpec|undefined>();
  const imported=shallowRef<Candidate|null>(null),importPrice=ref(''),importKind=ref<'market'|'owned'>('market');
  const unmatched=ref<string[]>([]),market=shallowRef<MarketResult|null>(null),result=shallowRef<PlanResult|null>(null);
  const status=ref(''),error=ref(''),auth=ref(''),busy=ref(false),trials=ref(2000),allowEstimates=ref(true),autoUpdate=ref(true),progress=ref(0),sideFilter=ref('all');
  const manualBase=ref(''),manualPrices=ref<Record<string,string>>({}),prices=shallowRef<Prices>({});
  const catalystEstimates=ref(false);
  const objective=ref<NonNullable<PlanInput['objective']>>('safe');
  const rank=ref('cost'),selected=ref('scratch'),specific=ref(''),selectedConditional=shallowRef<ConditionalRoute|null>(null),guideKind=ref<Candidate['kind']>('scratch');
  const leagues=useLeagues(), league=computed({get:()=>AppConfig().leagueId??'',set:(id:string)=>{AppConfig().leagueId=id;}});
  const priceShortcut=computed(()=>AppConfig<PriceCheckWidget>('price-check')?.hotkeyLocked??'your price-check shortcut');
  const variant=computed(()=>data.value?.bases.find(b=>b.name===baseName.value)?.variant??'all');
  const caps=computed(()=>data.value?affixCaps(data.value,baseName.value):{prefix:3,suffix:3});
  const mods=computed(()=>data.value?allMods(data.value,variant.value).filter(m=>m.tiers[variant.value].some(t=>t.ilvl<=itemLevel.value)||m.section==='crafted'):[]);
  const choices=computed(()=>mods.value.filter(m=>(sourceFilter.value==='all'||m.section===sourceFilter.value)&&(sideFilter.value==='all'||m.kind===sideFilter.value)&&m.lines.join(' ').toLowerCase().includes(search.value.toLowerCase())).slice(0,70));
  const mod=(id:string)=>data.value?.mods.find(m=>m.id===id);
  const tiers=(id:string)=>mod(id)?.tiers[variant.value]?.filter(t=>t.ilvl<=itemLevel.value||mod(id)?.section==='crafted')??[];
  const clock=ref(Date.now()),timer=setInterval(()=>{clock.value=Date.now();},15000);
  const stale=computed(()=>marketPricesStale(market.value,Math.max(clock.value,Date.now())));
  const age=computed(()=>market.value?Math.max(0,Math.floor((clock.value-Math.min(market.value.observedAt,market.value.searchObservedAt??market.value.observedAt))/60000)):0);
  const kinds=computed<{id:Candidate['kind'];name:string}[]>(()=>[{id:'partial',name:'Buy a partial item'},{id:'scratch',name:'Craft from a base'},...(imported.value&&importKind.value==='owned'&&importPrice.value!==''?[{id:'owned' as const,name:'Use my item'}]:[])]);
  const routes=computed(()=>[...(result.value?.routes??[])].sort((a,b)=>rank.value==='budget'?(b.expectedCost!=null?b.successWithinBudget??-1:-1)-(a.expectedCost!=null?a.successWithinBudget??-1:-1)||(a.expectedCost??Infinity)-(b.expectedCost??Infinity):(a.expectedCost??Infinity)-(b.expectedCost??Infinity)||b.probability-a.probability));
  const best=(kind:string)=>routes.value.find(r=>r.candidate.kind===kind);
  const winner=computed(()=>[...(result.value?.routes??[])].filter(r=>r.expectedCost!=null&&Number.isFinite(r.expectedCost)).sort((a,b)=>compareRoutes(a,b,objective.value))[0]);
  const unranked=computed(()=>result.value?.unranked);
  const start=computed(()=>winner.value?.candidate??unranked.value?.candidate);
  const acquisition=computed(()=>targets.value.map(target=>({target,present:!!data.value&&!!start.value&&preparationPresent(start.value.state,target,{data:data.value,variant:variant.value,completion:completion.value}),methods:data.value?guaranteedMethods(data.value,variant.value,target):[],desecrated:data.value?.mods.find(m=>m.id===target.mod)?.section==='desecrated'})));
  const chosen=computed(()=>winner.value??routes.value.find(r=>r.probability>0));
  const plan=computed(()=>winner.value?.plan??chosen.value?.plan??unranked.value?.plan);
  const itemName=computed(()=>item.value?.rarity==='Rare'?item.value.rawText.split(/\r?\n/)[2]:baseName.value);
  const targetText=(target:Target)=>data.value?targetDescription(data.value,variant.value,target).replace(/^T\d+ or better: /,''):target.mod;
  const targetCount=(side:'prefix'|'suffix')=>targets.value.filter(t=>mod(t.mod)?.kind===side).length;
  const active=computed(()=>specific.value?routes.value.find(r=>r.id===specific.value):best(selected.value));
  const conditional=computed(()=>result.value?.conditionalRoutes??[]);
  const coverage=computed(()=>result.value?.coverage??(data.value?methodCoverage({data:data.value,variant:variant.value,targets:targets.value}):[]));
  const notes=computed(()=>[...new Set([...(market.value?.warnings??[]),...(result.value?.rejected.map(r=>`${r.route}: ${r.reason}`)??[])])]);
  const startingCandidates=computed(()=>{
    const rows=[...(market.value?.candidates??[])];
    if(manualBase.value!==''&&Number.isFinite(Number(manualBase.value))&&Number(manualBase.value)>=0)rows.push({id:'manual-base',label:baseName.value,baseName:baseName.value,kind:'scratch',price:Number(manualBase.value),itemLevel:itemLevel.value,state:{rarity:'Normal',mods:[]}});
    if(imported.value&&importPrice.value!==''&&Number.isFinite(Number(importPrice.value))&&Number(importPrice.value)>=0)rows.push({...imported.value,kind:importKind.value==='owned'?'owned':'partial',price:Number(importPrice.value)});
    return rows;
  });
  const routeMessage=(kind:Candidate['kind'])=>routeStatus(kind,best(kind),startingCandidates.value,result.value?.rejected??[],conditional.value,busy.value);
  const guideRoute=computed(()=>chosen.value);
  const guideCandidate=computed(()=>guideRoute.value?.candidate??startingCandidates.value.find(c=>c.kind==='scratch'));
  const guide=computed(()=>{
    if(!data.value||!targets.value.length)return null;
    if(objective.value!=='cost')return null;
    const choices=recipes(data.value,variant.value,targets.value);
    const recipe=guideRoute.value?.recipe??choices.find(r=>r.swap&&r.swap.order==='early'&&!r.swap.side)??choices.find(r=>r.essence)??choices.find(r=>r.id==='basic-magic')!;
    return buildGuide({data:data.value,variant:variant.value,baseName:baseName.value,itemLevel:itemLevel.value,targets:targets.value,recipe,candidate:guideCandidate.value});
  });
  const recommendation=computed(()=>{
    const options:{key:string;name:string;cost:number;chance:number|null}[]=[];
    if(market.value?.finished[0]) options.push({key:'finished',name:'Buy finished',cost:market.value.finished[0].price,chance:market.value.finished[0].price<=budget.value?1:0});
    for(const kind of kinds.value){const r=best(kind.id);if(r?.expectedCost!=null)options.push({key:kind.id,name:kind.name,cost:r.expectedCost,chance:r.successWithinBudget});}
    const ranked=rank.value==='budget'?options.filter(o=>o.chance!==null):options;
    return ranked.sort((a,b)=>rank.value==='budget'?(b.chance??-1)-(a.chance??-1)||a.cost-b.cost:a.cost-b.cost)[0];
  });
  const materials=computed(()=>data.value?allMaterialNames({data:data.value,variant:variant.value,targets:targets.value,itemLevel:itemLevel.value,completion:completion.value}):[]);
  const cache=new Map<string,ClassData>();
  let controller:AbortController|undefined,worker:{terminate:()=>void}|undefined,operation=0,importing=false,importOperation=0,debounce:ReturnType<typeof setTimeout>|undefined;
  let readyResolve:()=>void=()=>{};
  const ready=new Promise<void>(resolve=>{readyResolve=resolve;});
  async function getClass(name:string){
    if(cache.has(name))return cache.get(name)!;
    const entry=catalogue.value.find(c=>c.class===name);if(!entry)throw new Error('No crafting data for this item class.');
    const response=await fetch(`/crafting/${entry.file}`);if(!response.ok)throw new Error('Could not load modifier data.');
    const loaded=await response.json() as ClassData;cache.set(name,loaded);return loaded;
  }
  function captureSnapshot():CraftSnapshot|null{
    if(!data.value)return null;
    return JSON.parse(JSON.stringify({className:className.value,baseName:baseName.value,itemLevel:itemLevel.value,targets:targets.value,objective:objective.value,catalystEstimates:catalystEstimates.value,allowEstimates:allowEstimates.value,trials:trials.value,budget:budget.value,league:league.value,rawText:rawText.value,imported:imported.value,importPrice:importPrice.value,importKind:importKind.value,manualBase:manualBase.value,manualPrices:manualPrices.value,source:craftSource.value??undefined,completion:completion.value,prices:prices.value,market:market.value??undefined,calculationVersion:6,result:result.value?{route:winner.value,unranked:unranked.value}:undefined}));
  }
  async function restoreSnapshot(snapshot:CraftSnapshot){
    cancel(false);clearTimeout(debounce);const restoreRequest=++importOperation;importing=true;
    try{
      const loaded=await getClass(snapshot.className);if(restoreRequest!==importOperation)return;if(!loaded.bases.some(b=>b.name===snapshot.baseName))throw new Error('This saved base is no longer in the crafting data. The bookmark has been kept.');
      className.value=snapshot.className;data.value=loaded;baseName.value=snapshot.baseName;itemLevel.value=snapshot.itemLevel;
      targets.value=structuredClone(snapshot.targets);completion.value=snapshot.completion?structuredClone(snapshot.completion):undefined;objective.value=snapshot.objective;catalystEstimates.value=!!snapshot.catalystEstimates;allowEstimates.value=snapshot.allowEstimates!==false;trials.value=snapshot.trials??2000;budget.value=snapshot.budget??20;
      if(snapshot.league)league.value=snapshot.league;
      rawText.value=snapshot.rawText??'';item.value=null;
      if(rawText.value){const parsed=parseClipboard(rawText.value);if(parsed.isOk())item.value=parsed.value;}
      imported.value=snapshot.imported?structuredClone(snapshot.imported):null;importPrice.value=snapshot.importPrice??'';importKind.value=snapshot.importKind??'market';manualBase.value=snapshot.manualBase??'';manualPrices.value={...snapshot.manualPrices};craftSource.value=snapshot.source?structuredClone(snapshot.source):null;
      unmatched.value=snapshot.source?.unmatched??[];
      const v=loaded.bases.find(b=>b.name===snapshot.baseName)!.variant;
      const missing=targets.value.filter(t=>!loaded.mods.some(m=>m.id===t.mod&&m.tiers[v]?.some(row=>row.tier===t.tier)));
      if(missing.length)throw new Error('Some saved modifier tiers have changed. Review this bookmark before pricing it.');
      await nextTick();if(restoreRequest!==importOperation)return;market.value=snapshot.calculationVersion===6&&snapshot.market?structuredClone(snapshot.market):null;prices.value={...(snapshot.prices??snapshot.market?.prices??{})};
      result.value=snapshot.calculationVersion===6&&snapshot.result?{routes:snapshot.result.route?[structuredClone(snapshot.result.route)]:[],rejected:[],conditionalRoutes:[],coverage:[],complete:false,unranked:snapshot.result.unranked?structuredClone(snapshot.result.unranked):undefined}:null;
      error.value='';clock.value=Date.now();status.value=market.value?'Saved simulation. Prices are a snapshot; refresh before spending.':'Saved craft target. Check prices to calculate the route.';
      await nextTick();
    }finally{if(restoreRequest===importOperation)importing=false;}
  }
  const saved=useSavedCrafts({capture:captureSnapshot,restore:restoreSnapshot,classes:()=>Promise.all(catalogue.value.map(c=>getClass(c.class))),refresh:compare,canRestore:()=>importOperation===0,canCapture:()=>!importing});
  async function confirmSource(){if(craftSource.value){craftSource.value={...craftSource.value,acknowledged:true};await compare();}}
  function clearResults(){market.value=null;result.value=null;specific.value='';selectedConditional.value=null;}
  function cancel(announce=true){operation++;clearTimeout(debounce);controller?.abort();worker?.terminate();worker=undefined;busy.value=false;if(announce)status.value='Stopped.';}
  function schedule(){if(!autoUpdate.value||importing||!targets.value.length)return;clearTimeout(debounce);debounce=setTimeout(()=>compare(),700);}
  watch([baseName,itemLevel,league,()=>targets.value.map(t=>`${t.mod}:${t.tier}:${t.rollFloor?.join(',')??''}`).join('|')],()=>{
    if(!importing){cancel(false);clearResults();if(item.value&&item.value.info.refName!==baseName.value){item.value=null;rawText.value='';imported.value=null;}schedule();}
  });
  watch([budget,trials,allowEstimates,importPrice,importKind,manualBase,()=>JSON.stringify(manualPrices.value)],()=>{
    if(importing)return;
    if(result.value||(busy.value&&worker)||(market.value&&!busy.value)){cancel(false);result.value=null;if(market.value&&!stale.value){clearTimeout(debounce);debounce=setTimeout(()=>simulate(),500);}}
  });
  watch(catalystEstimates,()=>{if(!importing){cancel(false);clearResults();schedule();}});
  watch(objective,()=>{if(!importing){cancel(false);clearResults();schedule();}});
  async function changeClass(){craftSource.value=null;completion.value=undefined;cancel(false);clearResults();targets.value=[];item.value=null;imported.value=null;rawText.value='';try{data.value=await getClass(className.value);baseName.value=data.value.bases[0]?.name??'';}catch(e){error.value=(e as Error).message;}}
  function addTarget(entry:Mod){if(completion.value)return;const available=tiers(entry.id);if(available.length&&!targets.value.some(t=>t.mod===entry.id))targets.value.push({mod:entry.id,tier:available[0].tier});}
  function args():PlanInput{
    if(!data.value)throw new Error('Choose a base.');
    const amounts:Prices={...(market.value?.prices??{})};
    for(const [name,text]of Object.entries(manualPrices.value))if(text!==''){const n=Number(text);if(!(n>0))throw new Error(`Enter a positive price for ${name}.`);amounts[name]={value:n,source:'Manual price',observedAt:Date.now()};}
    prices.value=amounts;
    const candidates=[...(market.value?.candidates??[])];
    if(manualBase.value!==''){const n=Number(manualBase.value);if(!Number.isFinite(n)||n<0)throw new Error('Base price must be non-negative.');candidates.push({id:'manual-base',label:baseName.value,baseName:baseName.value,kind:'scratch',price:n,itemLevel:itemLevel.value,state:{rarity:'Normal',mods:[]}});}
    if(imported.value&&importPrice.value!==''&&imported.value.baseName===baseName.value&&imported.value.itemLevel>=itemLevel.value){const n=Number(importPrice.value);if(!Number.isFinite(n)||n<0)throw new Error('Item price must be non-negative.');candidates.push({...imported.value,kind:importKind.value==='owned'?'owned':'partial',price:n});}
    return{data:data.value,variant:variant.value,baseName:baseName.value,itemLevel:itemLevel.value,targets:targets.value,candidates,prices:amounts,budget:budget.value,trials:trials.value,seed:20261230,allowEstimates:allowEstimates.value,catalystEstimates:catalystEstimates.value,objective:objective.value,completion:completion.value};
  }
  function simulate(prepared?:ReturnType<typeof createOptimizerPipeline>){
    error.value='';
    try{
      if(craftSource.value?.unmatched.length&&!craftSource.value.acknowledged)throw new Error('Review the unresolved source modifiers before pricing the full item.');
      const input=args();validatePlan(input);
      if(market.value&&(stale.value||market.value.league!==league.value))throw new Error('Prices are old. Check the item again.');
      if(worker!==prepared)worker?.terminate();busy.value=true;progress.value=0;status.value='Optimizing modifier order…';
      const current=++operation;
      const callbacks:Parameters<typeof runOptimizer>[1]={message:message=>{
        if(current!==operation)return;
        if(message.type==='progress'){progress.value=Math.round(message.done/Math.max(1,message.total)*100);status.value='Optimizing modifier order…';}
        if(message.type==='error'){error.value=message.message;busy.value=false;worker?.terminate();}
        if(message.type==='result'){result.value=message.result;busy.value=false;progress.value=100;status.value=winner.value?(winner.value.probability>=1-1e-12&&!(winner.value.randomSteps??0)?'Guaranteed finish found for this starting item.':'Chance-based steps remain. This is not a guaranteed finish.'):unranked.value?'Desecration plan available. Reveal odds and total completion cost are unknown.':objective.value==='guaranteed'?'No fully guaranteed finish verified.':objective.value==='safe'?'No verified preserving route found. Check the modifier methods below.':'Price or probability data is missing. Recipe preview below.';worker?.terminate();worker=undefined;}
      },error:event=>{if(current!==operation)return;error.value=event.message||'The calculation failed. Your item and targets are kept.';busy.value=false;worker?.terminate();}};
      const snapshot=JSON.parse(JSON.stringify(input));
      if(prepared){worker=prepared;if(prepared.finish(snapshot,callbacks.message))return;prepared.terminate();}
      worker=runOptimizer(snapshot,callbacks);
    }catch(e){error.value=(e as Error).message;busy.value=false;}
  }
  async function compare(forceRefresh=false){
    cancel(false);error.value='';result.value=null;
    const current=operation;
    controller=new AbortController();const signal=controller.signal;busy.value=true;
    try{
      if(current!==operation||signal.aborted)return;
      if(!data.value||!targets.value.length){busy.value=false;status.value='Choose the modifiers you want to compare crafting routes.';return;}
      if(craftSource.value?.unmatched.length&&!craftSource.value.acknowledged)throw new Error('Review the unresolved source modifiers before pricing the full item.');
      const input=args();validatePlan(input);
      const prepared=createOptimizerPipeline();worker=prepared;
      await prepareComparisonCache();if(current!==operation||signal.aborted)return;
      const loaded=await loadMarket({data:input.data,variant:input.variant,baseName:input.baseName,itemLevel:input.itemLevel,targets:input.targets,objective:objective.value,catalystEstimates:catalystEstimates.value,completion:completion.value,league:league.value,signal,cached:market.value,forceRefresh,prepare:(candidates,prices)=>{if(current===operation&&!signal.aborted&&!Object.values(manualPrices.value).some(p=>p!==''))prepared.prepare({...input,candidates,prices});},progress:text=>{if(current===operation)status.value=text;}});
      if(current!==operation||signal.aborted)return;
      market.value=loaded;clock.value=Date.now();simulate(prepared);
    }catch(e){if(current!==operation)return;worker?.terminate();worker=undefined;busy.value=false;if((e as Error).name!=='AbortError')error.value=(e as Error).message;}
  }
  async function importText(text:string){
    try{await saved.beforeItemImport();}catch(e){error.value=(e as Error).message;return;}
    craftSource.value=null;completion.value=undefined;
    cancel(false);clearTimeout(debounce);const request=++importOperation;importing=true;error.value='';clearResults();unmatched.value=[];
    try{
      await ready;
      const parsed=parseClipboard(text);if(!parsed.isOk())throw new Error('Could not read that item. Copy its tooltip with Ctrl+Alt+C.');
      if(request!==importOperation)return;
      rawText.value=text;item.value=parsed.value;imported.value=null;importPrice.value='';importKind.value='market';
      const base=parsed.value.info.unique?.base??parsed.value.info.refName;
      let found:ClassData|undefined;
      for(const entry of catalogue.value){const candidate=await getClass(entry.class);if(request!==importOperation)return;if(candidate.bases.some(b=>b.name===base)){found=candidate;break;}}
      targets.value=[];
      if(found){className.value=found.class;data.value=found;baseName.value=base;itemLevel.value=parsed.value.itemLevel??82;
        const v=found.bases.find(b=>b.name===base)!.variant;
        const read=readParsedModifiers(parsed.value,found,v);unmatched.value=read.unknown;
        targets.value=read.mods.map(r=>({mod:r.mod,tier:r.tier}));
        try{imported.value={id:'imported',label:base,baseName:base,kind:'partial',price:0,itemLevel:itemLevel.value,state:fromParsedItem(parsed.value,found,v)};}catch(e){if(!unmatched.value.length)unmatched.value=[(e as Error).message];}
      }else{data.value=null;unmatched.value=[`Its item class is not in the crafting dataset. Use ${priceShortcut.value} to price it.`];}
      await nextTick();importing=false;
      if(request===importOperation)await compare();
    }catch(e){if(request===importOperation){error.value=(e as Error).message;importing=false;busy.value=false;}}
  }
  async function check(event?:MouseEvent){
    if(item.value&&rawText.value){await compare(!!event?.shiftKey);return;}
    if(targets.value.length){await compare(!!event?.shiftKey);return;}
    try{await importText(await navigator.clipboard.readText());}catch{error.value='Paste the copied item into Options → Item text.';}
  }
  async function login(){auth.value='Opening trade sign-in…';try{const response=await fetch('/workbench/login',{method:'POST'});const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not open sign-in.');auth.value='Trade sign-in is open. Sign in there, then check the item again.';}catch(e){auth.value=(e as Error).message;}}
  const authListener=Host.onEvent('MAIN->CLIENT::workbench-auth',event=>{auth.value=event.message;});
  const captureListener=Host.onEvent('MAIN->CLIENT::item-text',event=>{
    if(event.target!=='craft-optimizer'||Host.isElectron)return;
    wm.show(config.wmId);Host.sendEvent({name:'CLIENT->MAIN::user-action',payload:{action:'open-workbench'}});importText(event.clipboard);
  });
  const paste=(event:ClipboardEvent)=>{if(Host.isElectron)return;const text=event.clipboardData?.getData('text/plain');if(text&&/^(Item Class:|Rarity:)/.test(text)&&!(event.target instanceof HTMLTextAreaElement)){event.preventDefault();importText(text);}};
  onMounted(async()=>{
    document.addEventListener('paste',paste);
    try{catalogue.value=(await fetch('/crafting/index.json').then(r=>r.json())).classes;data.value=await getClass(className.value);if(new URLSearchParams(location.search).has('workbench'))wm.show(config.wmId);}catch(e){error.value=(e as Error).message;}finally{readyResolve();}
    await prepareComparisonCache();await saved.initialize();
  });
  onBeforeUnmount(()=>{cancel(false);clearTimeout(debounce);clearInterval(timer);captureListener.abort();authListener.abort();document.removeEventListener('paste',paste);});
  const selectRoute=async(route:RouteResult)=>{selected.value=route.candidate.kind;guideKind.value=route.candidate.kind;selectedConditional.value=null;specific.value=route.id;await nextTick();document.getElementById('craft-guide')?.scrollIntoView({behavior:'smooth',block:'start'});};
  const chooseKind=(key:string)=>{selected.value=key;if(['scratch','partial','owned'].includes(key))guideKind.value=key as Candidate['kind'];specific.value='';selectedConditional.value=null;};
  const showGuide=async(key:string)=>{chooseKind(key);await nextTick();document.getElementById('craft-guide')?.scrollIntoView({behavior:'smooth',block:'start'});};
  const chooseConditional=(route:ConditionalRoute)=>{selectedConditional.value=route;specific.value='';};
  return{saved,completion,craftSource,confirmSource,catalystEstimates,objective,acquisition,unranked,start,catalogue,data,className,baseName,itemLevel,budget,targets,rawText,search,sourceFilter,item,imported,importPrice,importKind,unmatched,market,result,status,error,auth,busy,progress,trials,allowEstimates,autoUpdate,manualBase,manualPrices,prices,rank,selected,specific,selectedConditional,leagues,league,priceShortcut,variant,caps,mods,choices,mod,tiers,stale,age,kinds,routes,best,active,conditional,coverage,notes,recommendation,materials,guide,guideKind,guideRoute,guideCandidate,startingCandidates,routeMessage,showGuide,winner,chosen,plan,itemName,targetText,targetCount,sideFilter,changeClass,addTarget,simulate,compare,importText,check,login,cancel,selectRoute,chooseKind,chooseConditional,
    close:()=>wm.hide(config.wmId),external:()=>{if(item.value)openCoE(item.value);},money:(n:number|null|undefined)=>n==null?'—':`${n<0.01?n.toPrecision(3):n.toLocaleString(undefined,{maximumFractionDigits:2})} div`,percent:(n:number|null|undefined)=>n==null?'?':`${(n*100).toLocaleString(undefined,{maximumSignificantDigits:3})}%`,attempts:(n:number)=>n>0?Math.ceil(1/n).toLocaleString():'—'};
}
