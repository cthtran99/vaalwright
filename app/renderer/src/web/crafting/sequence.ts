import {createRollContext} from './roll-context';
import {sequenceGroup} from './sequence-cache';
import {nativePrefixDesecrations} from './native-desecration';
import {doubleExaltations} from './double-exalt';
import {completionOutcomes,type CompletionOutcome} from './completion';
import {numericalFinish} from './roll-finishing';
import {affixCaps,allMods,normalMods,outcomeOf} from './model';
import type {Candidate,ItemState,Mod,PlanInput,PlanStep,Recipe,RouteResult,Target,Tier} from './model';
import {eligibleTiers} from './pool';
import {applySwap,applyFlux,removable} from './advanced';
import type {ActionContext,Side} from './advanced';
import {preparationPresent,satisfiesPreparation,satisfies,frozenFinal} from './goals';
import {earlyFractures} from './fracture-setup';
import type {FractureAction} from './fracture-setup';
import {safeChaosActions} from './safe-chaos';
import {divineResetSafe} from './lock';
import {catalysts,catalystsForQuality,favours,catalystModelNote,catalystMultiplier,maxCatalystQuality,catalystQualityLevels,breachEssence} from './catalysts';

interface PlannedState extends ItemState {fractureSetup?:boolean;breachSetup?:boolean}
interface Edge {p:number;state:PlannedState;trace?:PlanStep[]}
// Keep lazy trace forwarding outside the solver's closure. A getter created
// inside actions() would retain the entire completed graph through its scope.
function previewEdge(edge:Edge,state:PlannedState,p:number):Edge{return{p,state,get trace(){return edge.trace;}};}
function fillerEdge(p:number,parent:ItemState,row:ItemState['mods'][number],rarity:ItemState['rarity'],setup:'fracture'|'breach'):Edge{
  let child:PlannedState|undefined;
  return{p,get state(){return child??={...parent,rarity,...(setup==='fracture'?{fractureSetup:true}:{breachSetup:true}),mods:[...parent.mods,row]};},set state(value){child=value;}};
}
interface Action {target?:Target;kind:PlanStep['kind'];label:string;names:string[];cost:number;edges:Edge[];protection:number;quantities?:Record<string,number>;note?:string;catalystQuality?:number;risky?:number;displayProbability?:number;chanceLabel?:string;onMiss?:string}

function previewWithNote(preview:Action,action:Action):Action{
 let note:string|undefined;
 // Keep this getter outside the solver scope so it retains only its source
 // action, not a completed graph. Only displayed instructions need the text.
 return Object.defineProperty(preview,'note',{enumerable:true,get(){return note??='Disable Divine-affecting omens. Start each preview with an ordinary Divine reset, then apply Hinekora’s Lock. Activate the exact crafting omen setup and inspect '+action.names.join(' + ')+'. Commit only a required outcome with every earlier required stat intact. '+(action.kind==='fracture'?'Accepted fracture: '+action.chanceLabel?.replace('Random fracture: ','')+'. ':'')+'Existing unfrozen tier ranges either always meet their final floor or cannot yet meet it; resets cannot lose an achieved final stat. Estimated repeated independent previews use the normal modifier weights. Quantities include all Locks and resets; the crafting currency and its omen are spent only once on an accepted preview. RNG remains in preview count and cost; finite spending is not guaranteed.';}});
}
interface Node {p:number;cost:number;risky:number;materials:Record<string,number>;action?:Action;sourceIndex?:number;children?:{edge:Edge;node:Node}[];catalystEstimate?:boolean;completion?:PlanStep[]}
// Display traces are materialized only for the selected terminal policy.
function completionNode(f:CompletionOutcome):Node{return{p:f.p,cost:f.cost,risky:f.risky,materials:f.materials,get completion(){return f.steps;}};}
const grades=[
  {transmute:'Orb of Transmutation',augment:'Orb of Augmentation',regal:'Regal Orb',exalt:'Exalted Orb',magicFloor:0,rareFloor:0},
  {transmute:'Greater Orb of Transmutation',augment:'Greater Orb of Augmentation',regal:'Greater Regal Orb',exalt:'Greater Exalted Orb',magicFloor:44,rareFloor:35},
  {transmute:'Perfect Orb of Transmutation',augment:'Perfect Orb of Augmentation',regal:'Perfect Regal Orb',exalt:'Perfect Exalted Orb',magicFloor:70,rareFloor:50},
];
const clone=(state:ItemState):ItemState=>({...state,mods:state.mods.map(r=>({...r,...(r.values?{values:[...r.values]}:{})})),...(state.quality?{quality:{...state.quality}}:{}),...(state.defences?{defences:{...state.defences}}:{}),...(state.augments?{augments:[...state.augments]}:{})});
interface SequenceCache {actions:Map<string,Action[]>;reusable:Set<string>;completion:Map<string,ReturnType<typeof completionOutcomes>>;stateKeys:WeakMap<PlannedState,string>;rowKeys:WeakMap<ItemState['mods'][number],number>;rowIds:Map<string,number>;estimates:boolean}
export interface SequenceSession {snapshot?:string;group?:string;cache?:SequenceCache}
export function optimizeSequence(input:PlanInput,candidate:Candidate,targetOnlyFracture=false,fractureCache?:Map<string,FractureAction[]>,session?:SequenceSession):RouteResult|null{
  const data=input.data,variant=input.variant,byId=new Map(allMods(data,variant).map(m=>[m.id,m])),caps=affixCaps(data,input.baseName);
  const familyNumbers=new Map([...new Set([...byId.values()].flatMap(m=>m.family))].map((name,index)=>[name,index])),useFamilyBits=familyNumbers.size<=64;
  const familyBits=new Map([...byId].map(([id,mod])=>{let lo=0,hi=0;for(const name of mod.family){const n=familyNumbers.get(name)!;if(n<32)lo|=1<<n;else hi|=1<<(n-32);}return[id,{lo,hi}] as const;}));
  const safe=input.objective==='safe'||input.objective==='guaranteed';
  const magicCaps={prefix:Math.max(0,caps.prefix-(data.class==='Jewels'?1:2)),suffix:Math.max(0,caps.suffix-(data.class==='Jewels'?1:2))};
  if(!Number.isFinite(candidate.price)||candidate.price<0||candidate.state.corrupted||candidate.state.mirrored||candidate.state.sanctified)return null;
  if(candidate.baseName&&candidate.baseName!==input.baseName||candidate.itemLevel<input.itemLevel)return null;
  if(candidate.state.mods.some(r=>!byId.get(r.mod)?.tiers[variant]?.some(t=>t.tier===r.tier&&(t.ilvl<=candidate.itemLevel||r.crafted||byId.get(r.mod)?.section==='crafted'))))return null;
  if(candidate.state.rarity==='Normal'&&candidate.state.mods.length)return null;
  const families=new Set<string>();for(const r of candidate.state.mods)for(const family of byId.get(r.mod)!.family){if(families.has(family))return null;families.add(family);}
  const limits=candidate.state.rarity==='Magic'?magicCaps:caps;
  if(candidate.state.rarity==='Magic'&&candidate.state.mods.length>2)return null;
  if((['prefix','suffix'] as const).some(side=>candidate.state.mods.filter(r=>byId.get(r.mod)!.kind===side).length>limits[side]))return null;
  const sourceGoals=[...new Set([...input.targets,...(input.completion?.sanctify?.protectedTargets??[])])];
  const goalNumbers=new Map(sourceGoals.map((t,i)=>[t,i])),useMask=sourceGoals.length<=30;
  const ordinaryMasks=new Map<string,Map<number,number>>(),frozenMasks=new WeakMap<ItemState['mods'][number],number>(),stateMasks=new WeakMap<ItemState,number>();
  if(useMask)for(const mod of byId.values()){
    const tiers=new Map<number,number>();
    for(const tier of mod.tiers[variant]??[]){let mask=0;for(let i=0;i<sourceGoals.length;i++)if(satisfiesPreparation({mod:mod.id,tier:tier.tier},sourceGoals[i],input))mask|=1<<i;tiers.set(tier.tier,mask);}
    ordinaryMasks.set(mod.id,tiers);
  }
  function rowMask(row:ItemState['mods'][number]){
    if(row.unrevealed)return 0;
    if(!row.fractured||!input.completion?.sanctify)return ordinaryMasks.get(row.mod)?.get(row.tier)??0;
    const known=frozenMasks.get(row);if(known!=null)return known;
    let mask=0;for(let i=0;i<sourceGoals.length;i++)if(frozenFinal(row,sourceGoals[i],input))mask|=1<<i;frozenMasks.set(row,mask);return mask;
  }
  const accepts=(row:ItemState['mods'][number],target:Target)=>{
    const index=goalNumbers.get(target);
    if(useMask&&index!=null)return !!(rowMask(row)&(1<<index));
    return row.fractured&&input.completion?.sanctify?!!frozenFinal(row,target,input):satisfiesPreparation(row,target,input);
  };
  function stateMask(s:ItemState){const known=stateMasks.get(s);if(known!=null)return known;let mask=0;for(const row of s.mods)mask|=rowMask(row);stateMasks.set(s,mask);return mask;}
  const hit=(s:ItemState,t:Target)=>{const index=goalNumbers.get(t);return useMask&&index!=null?!!(stateMask(s)&(1<<index)):s.mods.some(row=>accepts(row,t));};
  if(input.completion?.sanctify&&candidate.state.mods.some(r=>r.fractured&&!input.targets.some(t=>frozenFinal(r,t,input))))return null;
  if(input.targets.some(t=>byId.get(t.mod)?.section==='acquired'&&!hit(candidate.state,t)))return null;
  // A complete preserving policy from a smaller legal subset is an upper
  // bound, never the recommendation. The full pass below retains any action
  // that could improve it. Failure costs zero in the fractional objective;
  // c > bound * sum(outcome mass) is therefore provably dominated for every
  // valuation at or below this legal upper bound, even with free future craft.
  let ceiling=Infinity;
  if(!targetOnlyFracture&&!input.completion&&input.targets.length>=5){
    try{
      const incumbent=optimizeSequence(input,candidate,true,fractureCache);
      if(incumbent?.expectedCost!=null&&Number.isFinite(incumbent.expectedCost))ceiling=incumbent.expectedCost;
    }catch(error){
      // An optional incumbent cannot prevent the full search from running.
      if(!(error instanceof Error)||!error.message.startsWith('This craft exceeds the current search capacity.'))throw error;
    }
  }
  let requiredMask=0;for(const t of input.targets)requiredMask|=1<<goalNumbers.get(t)!;
  const complete=(s:ItemState)=>useMask?(stateMask(s)&requiredMask)===requiredMask:input.targets.every(t=>hit(s,t));
  const protectedRows=new WeakMap<ItemState,ItemState['mods']>();
  const preserves=(before:ItemState,after:ItemState)=>{
    if(!useMask)return sourceGoals.every(t=>!hit(before,t)||hit(after,t));
    let held=protectedRows.get(before);if(!held){held=before.mods.filter(r=>rowMask(r)!==0);protectedRows.set(before,held);}
    // The exact same immutable row objects carry the same required stats.
    // Additive actions and junk-only removals need no new goal-mask frame.
    // Replacements/fractures still run the complete satisfaction comparison.
    if(held.every(row=>after.mods.includes(row)))return true;
    return(stateMask(before)&~stateMask(after))===0;
  };
  const price=(names:string[],quantities:Record<string,number>={})=>{let cost=0;const now=Date.now();for(const name of names){const p=input.prices[name];if(!p||!(p.value>0)||!Number.isFinite(p.value)||!Number.isFinite(p.observedAt)||p.observedAt>now||now-p.observedAt>35*60000)return null;cost+=p.value*(quantities[name]??1);}return cost;};
  type PoolRow={mod:Mod;tier:Tier;goalMask:number;strictProtected:boolean;fillerKey:string;familyLo:number;familyHi:number};
  const pools=new Map<number,PoolRow[]>(),poolRows=new Map<string,PoolRow>();
  for(const floor of [0,35,44,50,70])pools.set(floor,normalMods(data,variant).flatMap(mod=>eligibleTiers(mod,variant,candidate.itemLevel,floor).map(tier=>{
    const id=mod.id+':'+tier.tier,known=poolRows.get(id);if(known)return known;
    const row={mod:mod.id,tier:tier.tier},goals=sourceGoals.map(t=>satisfies(row,t,data,variant));
    const bits=familyBits.get(mod.id)!;const entry:PoolRow={mod,tier,goalMask:ordinaryMasks.get(mod.id)?.get(tier.tier)??0,strictProtected:goals.some(Boolean),familyLo:bits.lo,familyHi:bits.hi,fillerKey:mod.id+':'+goals.join(',')+':level='+tier.ilvl+(input.targets.some(t=>t.rollFloor&&satisfies(row,t,data,variant))?':'+tier.tier:'')};poolRows.set(id,entry);return entry;
  })));
  const rollContext=createRollContext(input,candidate.itemLevel,{accepts,present:hit,protected:row=>useMask?!!rowMask(row):sourceGoals.some(t=>hit({rarity:'Rare',mods:[row]},t)),append:(s,r)=>appendState(s,r.mod,r.tier,s.rarity,undefined,undefined,!!r.crafted)});
  const snapshot=session?JSON.stringify([data,variant,input.baseName,input.itemLevel,input.targets,input.completion,input.objective,input.allowEstimates,input.catalystEstimates,input.prices,Object.values(input.prices).map(p=>!!p&&p.observedAt<=Date.now()&&Date.now()-p.observedAt<=35*60000)]):'';
  if(session&&session.snapshot!==snapshot){session.snapshot=snapshot;session.group=undefined;session.cache=undefined;}
  const group=sequenceGroup(candidate)+':'+targetOnlyFracture+':'+ceiling;
  if(session?.cache&&session.cache.actions.size>50000){session.group=undefined;session.cache=undefined;}
  const shared=session?.group===group&&session.cache?session.cache:{actions:new Map<string,Action[]>(),reusable:new Set<string>(),completion:new Map<string,ReturnType<typeof completionOutcomes>>(),stateKeys:new WeakMap<PlannedState,string>(),rowKeys:new WeakMap<ItemState['mods'][number],number>(),rowIds:new Map<string,number>(),estimates:false};
  if(session){session.group=group;session.cache=shared;}
  // Fixed preparation fees and initial roll readiness belong to this starting
  // item. Share acquisition actions, never another item's finishing costs.
  const completionCache=new Map<string,ReturnType<typeof completionOutcomes>>();
  const bindFrame=(s:ItemState):ItemState=>{const frame={...s};for(const name of ['armourQuality','augmentSockets','augments','defences'] as const){delete frame[name];if(candidate.state[name]!==undefined)Object.assign(frame,{[name]:candidate.state[name]});}return frame;};
  const display=(s:ItemState)=>clone(bindFrame(s));
  let estimates=shared.estimates,limited=false,enumeratedStates=0;const cache=shared.actions;
  const {stateKeys,rowKeys,rowIds}=shared;
  let rowTypeCount=0;const rowTypes=new Map([...byId].map(([id,m])=>[id,new Map((m.tiers[variant]??[]).map(t=>[t.tier,rowTypeCount++]))]));
  const tierLevels=new Map([...byId].map(([id,m])=>[id,new Map((m.tiers[variant]??[]).map(t=>[t.tier,t.ilvl]))])),highTiers=new Map<number,Map<string,number>>();
  const coalesceHighJunk=safe&&!input.completion&&!input.catalystEstimates&&input.targets.every(t=>!t.rollFloor&&byId.get(t.mod)?.section==='normal');
  function highJunkTier(mod:string,level:number){let tiers=highTiers.get(level);if(!tiers){tiers=new Map();for(const [id,m]of byId)if(m.section==='normal')for(const t of m.tiers[variant]??[])if(t.ilvl>=level&&t.ilvl<=candidate.itemLevel&&!(ordinaryMasks.get(id)?.get(t.tier)??sourceGoals.some(g=>satisfies({mod:id,tier:t.tier},g,data,variant))))tiers.set(id,t.tier);highTiers.set(level,tiers);}return tiers.get(mod);}
  let appended=new WeakMap<ItemState,Map<number|string,PlannedState>>();
  const appendedRows=new Map<number,ItemState['mods'][number]>(),resetRows=new WeakMap<ItemState['mods'][number],ItemState['mods'][number]>();
  function resetRow(row:ItemState['mods'][number],keepFrozen=true){
    if(keepFrozen&&row.fractured||row.values===undefined)return row;
    let reset=resetRows.get(row);if(!reset){reset={...row,values:undefined};resetRows.set(row,reset);}return reset;
  }
  function appendState(parent:ItemState,mod:string,tier:number,rarity:ItemState['rarity'],setup?:'fracture'|'breach',qualityType?:string,crafted=false):PlannedState{
    const id=rowTypes.get(mod)!.get(tier)!*32+(rarity==='Magic'?8:rarity==='Rare'?16:0)+(setup==='fracture'?2:setup==='breach'?4:0)+Number(crafted),key=qualityType?id+':'+qualityType:id;
    let children=appended.get(parent);if(!children){children=new Map();appended.set(parent,children);}let child=children.get(key);
    if(!child){const rowId=rowTypes.get(mod)!.get(tier)!*2+Number(crafted);let row=appendedRows.get(rowId);if(!row){row={mod,tier,...(crafted?{crafted:true}:{})};appendedRows.set(rowId,row);}child={...parent,rarity,...(setup==='fracture'?{fractureSetup:true}:setup==='breach'?{breachSetup:true}:{}),...(qualityType?{quality:{type:qualityType,amount:0}}:{}),mods:[...parent.mods,row]};children.set(key,child);}return child;
  }
  const key=(s:PlannedState)=>{
    let known=stateKeys.get(s);if(known!=null)return known;
    // After the sole fracture, achieved normal targets cannot be removed by
    // these preserving policies. Their minimum unfrozen modifier level can
    // only fall as more targets are added. Unwanted natural rows at or above
    // that threshold can never be safely Whittled, now or later. Their exact
    // tier has no other modeled effect: keep their family, side and flags,
    // and coalesce only this provably indistinguishable high-level bucket.
    const protectedLevel=coalesceHighJunk&&s.mods.some(r=>r.fractured)?Math.min(...s.mods.filter(r=>!r.fractured&&rowMask(r)!==0).map(r=>tierLevels.get(r.mod)!.get(r.tier)!)):Infinity;
    // At most six rows: insertion order avoids per-state map/sort callbacks
    // while producing exactly the same numeric canonical row ordering.
    const ids:number[]=[];
    for(const r of s.mods){
      let id=rowKeys.get(r);
      if(id==null){const plain=rowTypes.get(r.mod)!.get(r.tier)!*16+(r.fractured?1:0)+(r.crafted?2:0)+(r.desecrated?4:0)+(r.unrevealed?8:0);id=plain;if(r.values){const signature=plain+':'+r.values.join(',');id=rowIds.get(signature);if(id==null){id=rowTypeCount*16+rowIds.size;rowIds.set(signature,id);}}rowKeys.set(r,id);}
      if(Number.isFinite(protectedLevel)&&!r.fractured&&!r.crafted&&!r.desecrated&&!r.unrevealed&&!r.values&&rowMask(r)===0&&tierLevels.get(r.mod)!.get(r.tier)!>=protectedLevel){const tier=highJunkTier(r.mod,protectedLevel);if(tier!=null)id=rowTypes.get(r.mod)!.get(tier)!*16;}
      let at=ids.length;ids.push(id);while(at>0&&ids[at-1]>id){ids[at]=ids[at-1];at--;}ids[at]=id;
    }
    known=[s.rarity,s.fractureSetup,s.breachSetup,s.quality?.type,s.quality?.amount].join(':');for(const id of ids)known+=':'+id;
    stateKeys.set(s,known);return known;
  };
  const currencies=[...data.essences,...(data.liquid??[])].filter(e=>e.variants.includes(variant));
  // Ambiguous multi-outcome essence definitions are excluded by the same rule
  // as before; determine uniqueness once for this immutable input, not once
  // per reachable item state.
  const uniqueCurrencies=currencies.filter(c=>currencies.filter(e=>e.name===c.name).length===1);
  const currencyInfo=currencies.flatMap(essence=>{const outcome=outcomeOf(essence,variant),mod=outcome&&byId.get(outcome.mod);return outcome&&mod?[{essence,outcome,mod,strict:new Set(input.targets.filter(t=>satisfies(outcome,t,data,variant))),preparation:new Set(input.targets.filter(t=>accepts(outcome,t)))}]:[];});
  const uniqueCurrencyInfo=currencyInfo.filter(row=>uniqueCurrencies.includes(row.essence));
  const strictTiers=new Map([...byId].map(([id,m])=>[id,new Set((m.tiers[variant]??[]).filter(t=>input.targets.some(goal=>satisfies({mod:id,tier:t.tier},goal,data,variant))).map(t=>t.tier))]));
  const strictHit=(r:ItemState['mods'][number])=>!r.unrevealed&&!!strictTiers.get(r.mod)?.has(r.tier);

  if(input.completion?.sanctify&&candidate.state.mods.some(r=>r.fractured)){
    // A second fracture is unavailable. Do not enumerate every order around a
    // held source-required family that cannot reach its preparation goal and
    // has no modeled atomic replacement preserving that stat.
    for(const row of candidate.state.mods.filter(r=>!r.fractured)){
      if(!input.completion.sanctify.protectedTargets.some(t=>satisfies(row,t,data,variant)))continue;
      const blocked=input.targets.find(t=>!hit(candidate.state,t)&&byId.get(t.mod)!.family.some(f=>byId.get(row.mod)!.family.includes(f)));
      if(blocked&&!currencies.some(c=>{const outcome=outcomeOf(c,variant);return outcome&&accepts(outcome,blocked);}))return null;
    }
  }
  const breach=breachEssence(data,variant),useCatalysts=!!input.catalystEstimates&&input.allowEstimates&&['Rings','Amulets'].includes(data.class);
  type DrawSummary={valid:boolean;estimated:boolean;total:number;fillers?:{p:number;mod:string;tier:number}[]};
  type PoolInfo={valid:boolean;total:number;annul:{p:number;names:string[];cost:number}[];annulMass:number;chaosMass:number};
  const familyPools=new Map<string,PoolRow[]>(),poolDraws=new WeakMap<PoolRow[],DrawSummary>();
  const poolInformation=new WeakMap<PoolRow[],Map<string,PoolInfo>>();
  function poolDraw(pool:PoolRow[]){
    const known=poolDraws.get(pool);if(known)return known;
    const valid=!pool.some(e=>e.tier.weightSource==='unknown'||!(e.tier.weight!>0)||(!input.allowEstimates&&['estimate','community'].includes(e.tier.weightSource))),total=pool.reduce((n,e)=>n+e.tier.weight!,0);
    const value:DrawSummary={valid,total,estimated:pool.some(e=>['estimate','community'].includes(e.tier.weightSource))};poolDraws.set(pool,value);return value;
  }
  function actions(s:PlannedState):Action[]{
    const id=key(s),cached=cache.get(id);if(cached)return cached;
    const result:Action[]=[],remaining=input.targets.filter(t=>!hit(s,t)),relevantCurrencies=currencyInfo.filter(row=>remaining.some(t=>row.strict.has(t))),families=useFamilyBits?undefined:new Set(s.mods.flatMap(r=>byId.get(r.mod)!.family));
    let familyLo=0,familyHi=0;const counts={prefix:0,suffix:0};for(const r of s.mods){counts[byId.get(r.mod)!.kind]++;if(useFamilyBits){const bits=familyBits.get(r.mod)!;familyLo|=bits.lo;familyHi|=bits.hi;}}
    const blocked=(mod:Mod)=>{if(!useFamilyBits)return mod.family.some(f=>families!.has(f));const bits=familyBits.get(mod.id)!;return!!((bits.lo&familyLo)||(bits.hi&familyHi));};
    const missingMask=useMask?requiredMask&~stateMask(s):0,legalPools=new Map<string,PoolRow[]>();
    function legalPool(floor:number,rarity:ItemState['rarity'],side?:Side){const limit=rarity==='Magic'?magicCaps:caps;if(!side){if(counts.prefix>=limit.prefix)side='suffix';else if(counts.suffix>=limit.suffix)side='prefix';}const id=floor+':'+rarity+':'+side;let rows=legalPools.get(id);if(!rows){const sharedId=useFamilyBits?[familyLo,familyHi,counts.prefix,counts.suffix,id].join(':'):undefined;rows=sharedId?familyPools.get(sharedId):undefined;if(!rows){rows=(pools.get(floor)??[]).filter(e=>(!side||e.mod.kind===side)&&counts[e.mod.kind]<limit[e.mod.kind]&&(useFamilyBits?!(e.familyLo&familyLo)&&!(e.familyHi&familyHi):!e.mod.family.some(f=>families!.has(f))));if(sharedId)familyPools.set(sharedId,rows);}legalPools.set(id,rows);}return rows;}
    const goodPoolRow=(e:PoolRow)=>useMask?!!(e.goalMask&missingMask):remaining.some(t=>accepts({mod:e.mod.id,tier:e.tier.tier},t));
    const unfrozen=s.mods.filter(r=>!r.fractured),lowestExistingLevel=Math.min(...unfrozen.map(r=>byId.get(r.mod)!.tiers[variant]!.find(t=>t.tier===r.tier)!.ilvl));
    const annulByKind=Object.fromEntries((['prefix','suffix'] as const).map(side=>{const names=!unfrozen.length?['Orb of Annulment']:unfrozen.every(r=>byId.get(r.mod)!.kind!==side)?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment','Orb of Annulment']:[];return[side,{names,cost:names.length?price(names):null}];})) as Record<Side,{names:string[];cost:number|null}>;
    const repairable=(e:PoolRow)=>!goodPoolRow(e)&&!e.strictProtected&&e.tier.ilvl<lowestExistingLevel;
    const information=new WeakMap<PoolRow[],PoolInfo>();
    const informationKey=useMask?[missingMask,lowestExistingLevel,annulByKind.prefix.names.join('|'),annulByKind.prefix.cost,annulByKind.suffix.names.join('|'),annulByKind.suffix.cost].join(':'):undefined;
    function poolInfo(pool:PoolRow[]){let info=information.get(pool);if(info)return info;
      let across=poolInformation.get(pool);if(informationKey&&across?.has(informationKey)){info=across.get(informationKey)!;information.set(pool,info);return info;}
      const {valid,total}=poolDraw(pool);
      const annul=valid&&total?pool.filter(e=>!goodPoolRow(e)&&!e.strictProtected&&annulByKind[e.mod.kind].cost!=null).map(e=>({p:e.tier.weight!/total,names:annulByKind[e.mod.kind].names,cost:annulByKind[e.mod.kind].cost!})):[];
      info={valid,total,annul,annulMass:annul.reduce((n,e)=>n+e.p,0),chaosMass:valid&&total?pool.filter(repairable).reduce((n,e)=>n+e.tier.weight!/total,0):0};information.set(pool,info);if(informationKey){if(!across){across=new Map();poolInformation.set(pool,across);}across.set(informationKey,info);}return info;
    }

    const cap=maxCatalystQuality(data,variant,input.baseName,s);
    const canConsiderBreach=!!breach&&useCatalysts&&s.rarity==='Rare'&&cap<50&&!s.mods.some(r=>r.mod===breach.outcome.mod)&&
      input.targets.filter(t=>byId.get(t.mod)?.kind===breach.mod.kind).length+(input.targets.some(t=>t.mod===breach.outcome.mod)?0:1)<=caps[breach.mod.kind]&&
      !input.targets.some(t=>byId.get(t.mod)?.section==='crafted'&&t.mod!==breach.outcome.mod)&&
      remaining.some(t=>byId.get(t.mod)?.section==='normal'&&catalysts.some(c=>favours(byId.get(t.mod)!,c)));
    const wantsBreach=canConsiderBreach&&!s.mods.some(r=>r.crafted||byId.get(r.mod)?.section==='crafted')&&!(counts[breach!.mod.kind]>=caps[breach!.mod.kind]&&!removable(s,context(()=>0,[]),breach!.mod.kind).length);
    const add=(kind:Action['kind'],label:string,names:string[],edges:Edge[],target?:Target,protection=1,quantities?:Record<string,number>,note?:string,catalystQuality?:number)=>{const cost=price(names,quantities);if(cost!=null&&edges.length&&(!safe||protection>=1-1e-12)&&(!(input.objective==='guaranteed')||edges.reduce((n,e)=>n+e.p,0)>=1-1e-12))result.push({kind,label,names,cost,edges,target,protection,quantities,note,catalystQuality});};
    function draw(names:string[],floor:number,rarity:ItemState['rarity'],side?:Side,catalyst?:typeof catalysts[number],filler=false,quality=20,setup:'fracture'|'breach'='fracture'){
      const existing=catalyst&&s.quality?.type===catalyst.type?s.quality.amount:0;
      if(catalyst&&(existing>quality||quality>cap))return;
      const quantities=catalyst?{[catalyst.name]:catalystsForQuality(candidate.itemLevel,quality,existing)}:undefined;
      if(catalyst)names=[...(quantities![catalyst.name]>0?[catalyst.name]:[]),'Omen of Catalysing Exaltation',...names];
      if(price(names,quantities)==null)return;
      const limit=rarity==='Magic'?magicCaps:caps;
      const pool=legalPool(floor,rarity,side);
      const summary=poolDraw(pool);if(!summary.valid)return;
      if(summary.estimated)estimates=true;
      const weight=(e:typeof pool[number])=>e.tier.weight!*(catalyst&&favours(e.mod,catalyst)?catalystMultiplier(quality):1);
      const total=catalyst?pool.reduce((sum,e)=>sum+weight(e),0):summary.total;if(!total)return;
      const edges:Edge[]=[];
      if(filler){
        // During fracture preparation, keep all legal rolls, not just targets.
        // Coalesce tiers only when they have identical target satisfaction;
        // family/side/crafted/fracture effects remain separate states.
        if(!summary.fillers){const groups=new Map<string,{p:number;mod:string;tier:number}>();for(const e of pool){const row=groups.get(e.fillerKey)??{p:0,mod:e.mod.id,tier:e.tier.tier};row.p+=e.tier.weight!/total;row.tier=Math.max(row.tier,e.tier.tier);groups.set(e.fillerKey,row);}summary.fillers=[...groups.values()];}
        for(const outcome of summary.fillers){const rowId=rowTypes.get(outcome.mod)!.get(outcome.tier)!*2;let row=appendedRows.get(rowId);if(!row){row={mod:outcome.mod,tier:outcome.tier};appendedRows.set(rowId,row);}edges.push(fillerEdge(outcome.p,s,row,rarity,setup));}
      }else{
      for(const target of remaining){const good=pool.filter(e=>useMask?!!(e.goalMask&(1<<goalNumbers.get(target)!)):accepts({mod:e.mod.id,tier:e.tier.tier},target));if(!good.length)continue;
        const outcomes=target.rollFloor?good.map(e=>({p:weight(e)/total,tier:e.tier.tier})):[{p:good.reduce((sum,e)=>sum+weight(e),0)/total,tier:good[good.length-1].tier.tier}];
        for(const {p,tier} of outcomes)edges.push({p,state:appendState(s,target.mod,tier,rarity,undefined,catalyst?.type)});
      }
      }
      if(!filler&&!catalyst&&edges.length&&input.objective!=='guaranteed'){
        const good=goodPoolRow;
        const protectedRow=(e:typeof pool[number])=>e.strictProtected;
        const sourceInfo=poolInfo(pool),recoveries=sourceInfo.annul,retryMass=sourceInfo.annulMass;
        if(rarity===s.rarity&&retryMass>0&&retryMass<1-1e-12){
          const q:Record<string,number>={};for(const n of names)q[n]=(q[n]??0)+1/(1-retryMass);
          for(const e of recoveries)for(const n of e.names)q[n]=(q[n]??0)+e.p/(1-retryMass);
          const retryNames=Object.keys(q),cost=price(retryNames,q);
          if(cost!=null)result.push({kind:'roll',label:'Add a target with safe annul retries',names:retryNames,cost,edges:edges.map(e=>({...e,p:e.p/(1-retryMass)})),protection:1,quantities:q,risky:1,displayProbability:edges.reduce((n,e)=>n+e.p,0),note:'Use '+names.join(' + ')+'. On a nonrequired roll, annul only if the new modifier is the only unfrozen modifier in the removal pool; use the listed side omen when required. Repeat from this same state. Never annul a gained required stat. Stop and re-copy any other result. Quantities and cost include the expected safe retries; the displayed chance is per initial draw, not a guarantee.'});
        }
        if(rarity!==s.rarity&&retryMass>0){
          for(const g of grades)for(const repairSide of (rarity==='Rare'?[undefined,'prefix','suffix']:[undefined]) as (Side|undefined)[]){
            const repairNames=[...(repairSide?[repairSide==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation']:[]),rarity==='Rare'?g.exalt:g.augment],unit=price(repairNames);if(unit==null)continue;
            const floor=rarity==='Rare'?g.rareFloor:g.magicFloor;
            const hp=legalPool(floor,rarity,repairSide);
            const info=poolInfo(hp),ht=info.total;if(!info.valid||!ht)continue;
            const recovery=info.annul,repeat=info.annulMass;if(repeat>=1-1e-12)continue;
            const extra=retryMass/(1-repeat),q:Record<string,number>={};for(const n of names)q[n]=(q[n]??0)+1;for(const e of recoveries)for(const n of e.names)q[n]=(q[n]??0)+e.p;
            for(const n of repairNames)q[n]=(q[n]??0)+extra;for(const e of recovery)for(const n of e.names)q[n]=(q[n]??0)+extra*e.p;
            const repaired:Edge[]=[];for(const e of hp)if(good(e))repaired.push({p:extra*e.tier.weight!/ht,state:appendState(s,e.mod.id,e.tier.tier,rarity)});
            if(!repaired.length)continue;const ns=Object.keys(q);result.push({kind:'roll',label:'Upgrade, then retry safely',names:ns,cost:price(ns,q)!,edges:[...edges,...repaired],protection:1,quantities:q,risky:1,displayProbability:edges.reduce((n,e)=>n+e.p,0),note:'Start with '+names.join(' + ')+'. If the new modifier is unwanted and is the only unfrozen modifier in its annulment pool, remove it with the listed Annulment setup. The item remains '+rarity+'; continue with '+repairNames.join(' + ')+', not the upgrade currency. Never remove a required stat. Stop and re-copy any protected, tied or otherwise unsafe outcome. Quantities include the initial upgrade and expected safe cleanup/retries; the hit chance is for the initial draw.'});
          }
        }
        if(rarity==='Rare'){
          const existing=unfrozen,recoverMass=sourceInfo.chaosMass;
          if(recoverMass>0)for(const g of [{name:'Chaos Orb',floor:0},{name:'Greater Chaos Orb',floor:35},{name:'Perfect Chaos Orb',floor:50}]){
            const repairNames=[...(existing.length?['Omen of Whittling']:[]),g.name],repairCost=price(repairNames);if(repairCost==null)continue;
            const repairPool=legalPool(g.floor,'Rare');
            const info=poolInfo(repairPool),repairTotal=info.total;if(!info.valid||!repairTotal)continue;
            const repeat=info.chaosMass;if(repeat>=1-1e-12)continue;
            const extra=recoverMass/(1-repeat),q:Record<string,number>={};for(const n of names)q[n]=(q[n]??0)+1;for(const n of repairNames)q[n]=(q[n]??0)+extra;
            const repaired:Edge[]=[];for(const e of repairPool){const t=remaining.find(t=>accepts({mod:e.mod.id,tier:e.tier.tier},t));if(t)repaired.push({p:extra*e.tier.weight!/repairTotal,state:appendState(s,e.mod.id,e.tier.tier,rarity)});}
            if(!repaired.length)continue;const repairMaterials=Object.keys(q),cost=price(repairMaterials,q)!;
            result.push({kind:'roll',label:'Add a target with protected Chaos repairs',names:repairMaterials,cost,edges:[...edges,...repaired],protection:1,quantities:q,risky:1,displayProbability:edges.reduce((n,e)=>n+e.p,0),note:'Start with '+names.join(' + ')+'. Repair a nonrequired miss only when its modifier level is strictly lower than every other unfrozen modifier'+(existing.length?' using Omen of Whittling + '+g.name: ' using '+g.name+'; every existing modifier is fractured')+'. Check modifier level, not tier. Ties or a protected roll stop this continuation. Repeat only while the newly added unwanted modifier remains the sole eligible removal. Required stats are never removed. Quantities include the expected repairs; the displayed hit chance is for the initial draw.'});
          }
        }
      }
      add(filler?'prepare':'roll',filler?(setup==='breach'?'Add a removable modifier for Breach':'Fill a fracture slot'):names[names.length-1],names,edges,undefined,1,quantities,catalyst?catalystModelNote(quality):filler?(setup==='breach'?'Essence of the Breach needs a removable modifier. Accept any legal filler, then re-copy the result before applying the essence.':'Keep any legal filler until four fracturable modifiers. The next fracture remains random. Re-copy different filler results before continuing.'):undefined,catalyst?quality:undefined);
    }
    function fracture(){
      const pool=s.mods.filter(r=>!r.desecrated&&!r.unrevealed&&byId.get(r.mod)?.section!=='desecrated');
      if(s.rarity!=='Rare'||pool.length<4||s.mods.some(r=>r.fractured))return;
      const eligible=pool.filter(r=>input.completion?.sanctify?input.targets.some(t=>frozenFinal({...r,fractured:true},t,input)):input.targets.some(t=>!t.rollFloor&&satisfies(r,t,data,variant)));
      const sets=eligible.map(r=>[r]);if(eligible.length>1)sets.push(eligible);
      for(const accepted of sets){
        const edges:Edge[]=accepted.map(r=>({p:1/pool.length,state:{...s,fractureSetup:false,mods:s.mods.map(m=>m.mod===r.mod?{...m,fractured:true}:m)}}));
        const names=accepted.map(r=>byId.get(r.mod)!.lines.join(' / ')).join('; ');
        add('fracture','Fracturing Orb',['Fracturing Orb'],edges,undefined,1,undefined,'Accepted fracture: '+names+'. Check its actual frozen value against the final requirement. A wrong fracture can lock an unwanted or insufficient modifier. This policy replaces the item on a miss; replacement and preparation costs are included.');
        const action=result.at(-1);if(action?.edges===edges){action.risky=1;action.chanceLabel='Random fracture: '+names;}
      }
    }
    if(s.fractureSetup){
      if(s.mods.filter(r=>!r.desecrated&&!r.unrevealed&&byId.get(r.mod)?.section!=='desecrated').length<4){
        if(!targetOnlyFracture&&!input.completion?.sanctify)for(const g of grades){if(s.rarity==='Magic')draw([g.regal],g.rareFloor,'Rare',undefined,undefined,true);if(s.rarity==='Rare')draw([g.exalt],g.rareFloor,'Rare',undefined,undefined,true);}
      }else fracture();
      cache.set(id,result);return result;
    }
    if(!s.breachSetup)for(const g of grades){
      if(s.rarity==='Normal')draw([g.transmute],g.magicFloor,'Magic');
      if(s.rarity==='Magic'){
        if(s.mods.length<2)draw([g.augment],g.magicFloor,'Magic');
        draw([g.regal],g.rareFloor,'Rare');
      }
      if(s.rarity==='Rare'){
        draw([g.exalt],g.rareFloor,'Rare');
        for(const side of ['prefix','suffix'] as const)draw([side==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation',g.exalt],g.rareFloor,'Rare',side);
        if(useCatalysts)for(const catalyst of catalysts.filter(c=>remaining.some(t=>favours(byId.get(t.mod)!,c))))for(const quality of catalystQualityLevels(cap,s.quality?.type===catalyst.type?s.quality.amount:0)){
          draw([g.exalt],g.rareFloor,'Rare',undefined,catalyst,false,quality);
          for(const side of ['prefix','suffix'] as const)draw([side==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation',g.exalt],g.rareFloor,'Rare',side,catalyst,false,quality);
        }
      }
    }
    for(const info of uniqueCurrencyInfo){const {essence,outcome}=info;
      if(s.breachSetup&&essence!==breach?.essence)continue;
      const target=remaining.find(t=>info.preparation.has(t)),qualitySetup=wantsBreach&&essence===breach?.essence;
      if(!outcome||!target&&!qualitySetup)continue;
      const mod=byId.get(outcome.mod)!;
      if(s.rarity==='Magic'&&!essence.removes&&!essence.alloy&&!blocked(mod)&&counts[mod.kind]<caps[mod.kind]){
        add('essence',essence.name,[essence.name],[{p:1,state:appendState(s,outcome.mod,outcome.tier,'Rare',undefined,undefined,mod.section==='crafted')}],target);
      }
      if(s.rarity==='Rare'&&essence.removes!==false){
        for(const side of [undefined,'prefix','suffix'] as const){
          const occupied=s.mods.filter(r=>byId.get(r.mod)!.kind===mod.kind).length;
          const removalSide=side??(occupied>=caps[mod.kind]?mod.kind:undefined),pool=removable(s,context(()=>0,[]),removalSide);if(!pool.length)continue;
          const edges:Edge[]=[],names:string[]=[];let protection=0;
          for(let i=0;i<pool.length;i++){const after:PlannedState={...s,mods:[...s.mods]},spent:string[]=[];if(applySwap(after,context(()=>(i+.5)/pool.length,spent),essence,side,false)){if(preserves(s,after))protection+=1/pool.length;if((target?hit(after,target):maxCatalystQuality(data,variant,input.baseName,after)>cap)&&preserves(s,after)){if(qualitySetup)after.breachSetup=false;edges.push({p:1/pool.length,state:after});if(!names.length)names.push(...spent);}}}
          const raisedCap=Math.min(50,cap+20);
          add(target?'essence':'prepare',target?essence.name:`Raise quality cap to ${raisedCap}%`,names,edges,target,protection,undefined,qualitySetup?`Essence of the Breach adds a permanently fractured crafted prefix. It occupies one prefix and the crafted slot. Keep it for the rest of this craft; the ${raisedCap}% catalyst refill and later omens are priced separately below.`:undefined);
        }
      }
    }
    if(s.breachSetup){cache.set(id,result);return result;}
    if(wantsBreach&&price(['Essence of the Breach'])!=null&&!removable(s,context(()=>0,[])).length){
      for(const g of grades)draw([g.exalt],g.rareFloor,'Rare',undefined,undefined,true,20,'breach');
    }
    result.push(...safeChaosActions(input,s,candidate.itemLevel,rollContext),...doubleExaltations(input,s,candidate.itemLevel,rollContext));
    const reveals=nativePrefixDesecrations(input,s,candidate.itemLevel);if(reveals.length){estimates=true;result.push(...reveals);}
    if(input.completion?.sanctify)result.push(...earlyFractures(input,s,candidate.itemLevel,fractureCache));
    const needsSwap=!!input.completion?.sanctify&&!s.mods.some(r=>r.mod===input.completion!.sanctify!.requiredFracture&&r.fractured)||relevantCurrencies.some(row=>row.essence.removes)||wantsBreach&&price(['Essence of the Breach'])!=null;
    if(price(['Fracturing Orb'])!=null&&(!safe||!result.some(a=>(a.kind==='essence'||a.label.startsWith('Raise quality cap'))&&a.edges.reduce((n,e)=>n+e.p,0)>=1-1e-12))&&needsSwap&&!s.mods.some(r=>r.fractured)&&s.mods.some(strictHit)){
      if(s.mods.filter(r=>!r.desecrated&&!r.unrevealed&&byId.get(r.mod)?.section!=='desecrated').length<4){
        if(!targetOnlyFracture&&!input.completion?.sanctify)for(const g of grades){if(s.rarity==='Magic')draw([g.regal],g.rareFloor,'Rare',undefined,undefined,true);if(s.rarity==='Rare')draw([g.exalt],g.rareFloor,'Rare',undefined,undefined,true);}
      }else fracture();
    }
    if(s.rarity==='Rare'||s.rarity==='Magic'){
      // Clear a conflicting crafted/family modifier only from a removal pool
      // containing no required mods. All possible removals must preserve them.
      const conflicts=s.mods.filter(r=>canConsiderBreach&&price(['Essence of the Breach'])!=null&&(r.crafted||byId.get(r.mod)?.section==='crafted')||remaining.some(t=>{const wanted=byId.get(t.mod)!;return byId.get(r.mod)!.family.some(f=>wanted.family.includes(f))||byId.get(r.mod)!.kind===wanted.kind&&remaining.filter(t=>byId.get(t.mod)!.kind===wanted.kind).length>caps[wanted.kind]-counts[wanted.kind];})||relevantCurrencies.some(({mod})=>r.crafted||byId.get(r.mod)!.family.some(f=>mod.family.includes(f))));
      for(const side of [undefined,'prefix','suffix'] as const){
        const pool=removable(s,context(()=>0,[]),side);
        if(!pool.length||!pool.some(row=>conflicts.some(c=>c.mod===row.mod.mod))||pool.some(row=>[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].some(t=>hit({rarity:s.rarity,mods:[row.mod]},t))))continue;
        const edges=pool.map(row=>({p:1/pool.length,state:{...s,mods:s.mods.filter((_,index)=>index!==row.index)}}));
        add('prepare','Clear an unwanted '+(side??'modifier'),[...(side?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment']:[]),'Orb of Annulment'],edges);
      }
      const sources=(s.rarity==='Rare'?s.mods:[]).filter(r=>['FireResistance','ColdResistance','LightningResistance'].some(f=>byId.get(r.mod)!.family.includes(f)));
      for(const element of ['fire','cold','lightning','chaos'] as const){const edges:Edge[]=[],names:string[]=[];let target:Target|undefined,protection=0;
        for(let i=0;i<sources.length;i++){const after={...s,mods:s.mods.map(r=>sources.includes(r)?{...r}:r)},spent:string[]=[];if(applyFlux(after,context(()=>(i+.5)/sources.length,spent),element)&&preserves(s,after)){protection+=1/sources.length;const gained=remaining.find(t=>hit(after,t));if(gained){target=gained;edges.push({p:1/sources.length,state:after});if(!names.length)names.push(...spent);}}}
        add('flux',names[0]??'Resistance flux',names,edges,target,protection);
      }
    }
    const previewPrice=price(["Hinekora's Lock",'Divine Orb']);
    if(input.allowEstimates&&input.objective!=='guaranteed'&&previewPrice!=null&&previewPrice<=ceiling&&divineResetSafe(input,s)){
      const frozenBefore=new Set(s.mods.filter(r=>r.fractured).map(r=>r.mod)),previewFrames=new WeakMap<PlannedState,PlannedState>();
      function previewFrame(frame:PlannedState):PlannedState{
        const known=previewFrames.get(frame);if(known)return known;
        let mods:ItemState['mods']|undefined;
        for(let i=0;i<frame.mods.length;i++){
          const before=frame.mods[i],after=frozenBefore.has(before.mod)?before:resetRow(before,false);
          if(after!==before&&!mods)mods=frame.mods.slice(0,i);
          if(mods)mods.push(after);
        }
        // A preview of an already range-valued state changes no item rows.
        // Share that exact state, including its mask and canonical-key caches.
        const result=mods?{...frame,mods}:frame;previewFrames.set(frame,result);return result;
      }
      if(s.rarity==='Rare')for(const side of [undefined,'prefix','suffix'] as const){
        const pool=removable(s,context(()=>0,[]),side),good=pool.filter(row=>![...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].some(t=>hit({rarity:s.rarity,mods:[row.mod]},t))&&remaining.some(t=>{const wanted=byId.get(t.mod)!;return byId.get(row.mod.mod)!.family.some(f=>wanted.family.includes(f))||byId.get(row.mod.mod)!.kind===wanted.kind&&remaining.filter(t=>byId.get(t.mod)!.kind===wanted.kind).length>caps[wanted.kind]-counts[wanted.kind];}));
        if(!good.length||good.length===pool.length)continue;
        const names=[...(side?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment']:[]),'Orb of Annulment'],unit=price(names);if(unit==null)continue;
        const p=good.length/pool.length,quantities={...Object.fromEntries(names.map(n=>[n,1])),"Hinekora's Lock":1/p,'Divine Orb':1/p};
        result.push({kind:'prepare',label:'Preview removal of the blocking modifier',names:[...names,"Hinekora's Lock",'Divine Orb'],cost:unit+previewPrice/p,quantities,edges:good.map(row=>({p:1/good.length,state:{...s,mods:s.mods.filter((_,i)=>i!==row.index).map(r=>resetRow(r))}})),protection:1,risky:1,displayProbability:p,chanceLabel:'Random preview; annul only a blocking unwanted modifier',onMiss:'Do not use Annulment on a required modifier. Disable Divine-affecting omens, clear foresight with an ordinary Divine, apply a new Lock and preview again.',note:'Use an ordinary Divine reset, then Hinekora’s Lock. Preview '+names.join(' + ')+'. Commit only if a blocking unwanted modifier is removed and every required stat survives. Reset and preview again after any rejected result; never apply the rejected Annulment. Quantities include all expected Locks and safe resets. Preview count and spending remain random; no finite budget is guaranteed.'});
      }
      for(const action of [...result]){
        if(!['roll','fracture'].includes(action.kind)||action.displayProbability!=null||action.catalystQuality!=null||action.edges.some(e=>e.trace))continue;
        const p=action.edges.reduce((n,e)=>n+e.p,0);if(!(p>0&&p<1-1e-12))continue;
        const quantities={...(action.quantities??Object.fromEntries(action.names.map(n=>[n,1]))),"Hinekora's Lock":1/p,'Divine Orb':1/p};
        result.push(previewWithNote({...action,label:action.kind==='fracture'?'Preview the fracture before committing':'Preview the modifier before committing',names:[...action.names,"Hinekora's Lock",'Divine Orb'],quantities,cost:action.cost+previewPrice/p,edges:action.edges.map(e=>previewEdge(e,previewFrame(e.state),e.p/p)),risky:1,displayProbability:p,chanceLabel:'Random preview; commit only a preserving required outcome',onMiss:'Do not apply the previewed crafting currency. Disable Divine-affecting omens, use an ordinary Divine to clear foresight, then apply another Lock and preview again. Stop if the actual item fails the listed reset prerequisites.'},action));
      }
    }
    const preserving=input.completion?.sanctify?result.filter(a=>a.edges.every(e=>preserves(s,e.state))):result;
    cache.set(id,preserving);return preserving;
  }
  function context(random:()=>number,spent:string[]):ActionContext{return{data,variant,itemLevel:candidate.itemLevel,caps,byId,targets:input.targets,random,spend:n=>spent.push(n),add:()=>false};}
  // Compile every reachable supported action once. Fractional-cost passes need
  // only probability and cost; material ledgers and traces do not affect rank.
  // Build those exactly once from the selected policy after convergence.
  let root:Node;
  if(Number.isFinite(ceiling)){
    // Evaluate the same acyclic policy space lazily at each fractional value.
    // Bounds apply only to this pass. A later value starts a new memo, so an
    // action dominated now is reconsidered whenever the valuation changes.
    interface Entry {state:PlannedState;p:number;cost:number;action?:Action;sourceIndex?:number;children?:{edge:Edge;entry:Entry}[];finish?:Node}
    let final:Entry|undefined;
    for(let iteration=0,value=ceiling;iteration<24;iteration++){
      const memo=new Map<string,Entry>(),visiting=new Set<string>();
      enumeratedStates=0;
      function solve(state:PlannedState):Entry{
        const id=key(state),known=memo.get(id);if(known)return known;
        if(visiting.has(id))throw new Error('A crafting policy contains a state cycle. No approximate result was returned.');
        visiting.add(id);
        const entry:Entry={state,p:0,cost:0};let bestScore=0;
        if(complete(state)){
          const f=numericalFinish(input,state);
          if(f.cost!=null&&f.cost-value<=1e-11*Math.max(1,f.cost,Math.abs(value))){const finish:Node={p:1,cost:f.cost,risky:f.p<1?1:0,materials:f.quantity?{'Divine Orb':f.quantity}:{}};entry.p=1;entry.cost=f.cost;entry.finish=finish;}
        }else{
          enumeratedStates++;if(memo.size+visiting.size>1000000)throw new Error('This craft exceeds the current search capacity. Your targets are unchanged; no complete comparison was returned.');
          if(useMask&&state.mods.every(r=>rowMask(r)!==0))shared.reusable.add(id);
          const available=actions(state);appended.delete(state);if(!shared.reusable.has(id))cache.delete(id);
          for(let sourceIndex=0;sourceIndex<available.length;sourceIndex++){
            const action=available[sourceIndex];
            const suffix=new Float64Array(action.edges.length+1);for(let e=action.edges.length-1;e>=0;e--)suffix[e]=suffix[e+1]+action.edges[e].p;
            const margin=1e-12*(action.edges.length+1)*Math.max(1,action.cost,Math.abs(value*suffix[0]));
            let cost=action.cost,p=0,dominated=false;const children:{edge:Edge;entry:Entry}[]=[];
            for(let e=0;e<action.edges.length;e++){
              // A child costs at least zero and succeeds at most once. This
              // optimistic score includes every unvisited outcome, even one
              // with no legal completion. Strictly worse bounds cannot win.
              if(cost-value*p-value*suffix[e]>bestScore+margin){dominated=true;break;}
              const edge=action.edges[e],child=solve(edge.state);children.push({edge,entry:child});p+=edge.p*child.p;cost+=edge.p*child.cost;
            }
            if(dominated||!p||input.objective==='guaranteed'&&p<1-1e-12)continue;
            const score=cost-value*p,tolerance=1e-11*Math.max(1,Math.abs(cost),Math.abs(value*p));
            if(score<bestScore-tolerance||(Math.abs(score-bestScore)<=tolerance&&p>entry.p)){bestScore=score;Object.assign(entry,{p,cost,action,children,sourceIndex});}
          }
        }
        visiting.delete(id);memo.set(id,entry);return entry;
      }
      final=solve(candidate.state);appended=new WeakMap();
      if(!final.p)return null;
      const next=(candidate.price+final.cost)/final.p;if(!Number.isFinite(next))return null;
      if(Math.abs(next-value)<=1e-8*Math.max(1,next))break;value=next;
    }
    const materialized=new Map<Entry,Node>();
    function build(entry:Entry):Node{
      const known=materialized.get(entry);if(known)return known;
      if(entry.finish)return entry.finish;
      const action=entry.action,node:Node={p:entry.p,cost:entry.cost,risky:0,materials:{},action,sourceIndex:entry.sourceIndex,children:[],catalystEstimate:action?.catalystQuality!=null};materialized.set(entry,node);
      if(!action)return node;
      for(const name of action.names)node.materials[name]=(node.materials[name]??0)+(action.quantities?.[name]??1);
      let worstRisk=0;
      for(const {edge,entry:childEntry} of entry.children??[]){const child=build(childEntry);node.children!.push({edge,node:child});node.catalystEstimate||=child.catalystEstimate;if(child.p>0)worstRisk=Math.max(worstRisk,child.risky);for(const [name,n]of Object.entries(child.materials))node.materials[name]=(node.materials[name]??0)+edge.p*n;}
      node.risky=(action.risky??(action.edges.reduce((n,e)=>n+e.p,0)<1-1e-12?1:0))+worstRisk;return node;
    }
    root=build(final!);
  }else{
  interface Vertex {state:PlannedState;options:Node[];actions:{sourceIndex:number;cost:number;next:number[];masses:number[]}[]}
  const graph:Vertex[]=[],positions=new Map<string,number>(),order:number[]=[],visiting=new Set<number>();
  function compile(s:PlannedState):number{
    const id=key(s),known=positions.get(id);
    if(known!=null){if(visiting.has(known))throw new Error('A crafting policy contains a state cycle. No approximate result was returned.');return known;}
    const index=graph.length,vertex:Vertex={state:s,options:[],actions:[]};graph.push(vertex);positions.set(id,index);visiting.add(index);
    let stop=false;
    if(complete(s)&&input.completion){
      let options=completionCache.get(id);if(!options){options=completionOutcomes(input,bindFrame(s),candidate);completionCache.set(id,options);}
      vertex.options=options.map(completionNode);
      stop=!input.completion.sanctify||s.mods.some(r=>r.fractured);
    }else if(complete(s)){
      const f=numericalFinish(input,s);if(f.cost!=null)vertex.options=[{p:1,cost:f.cost,risky:f.p<1?1:0,materials:f.quantity?{'Divine Orb':f.quantity}:{}}];stop=true;
    }
    if(!stop&&!limited){
      enumeratedStates++;
      if(useMask&&s.mods.every(r=>rowMask(r)!==0))shared.reusable.add(id);
      if(graph.length>1000000)limited=true;
      else {
        const available=actions(s);
        appended.delete(s);
        // Retain only target-only kernels across starting items. The graph
        // needs costs and transitions, not every unused guide/action object.
        if(!shared.reusable.has(id))cache.delete(id);
        for(let sourceIndex=0;sourceIndex<available.length;sourceIndex++){
          const action=available[sourceIndex],next:number[]=[],masses:number[]=[];
          for(const edge of action.edges){if(limited)break;next.push(compile(edge.state));masses.push(edge.p);}
          if(limited)break;
          vertex.actions.push({sourceIndex,cost:action.cost,next,masses});
        }
      }
    }
    visiting.delete(index);order.push(index);return index;
  }
  const rootIndex=compile(candidate.state);
  appended=new WeakMap();
  // The graph above still owns every action and outcome for this item. After
  // compilation, retain only reusable target-acquisition kernels for the next
  // starting item; source-specific junk graphs would otherwise evict them.
  // This is cache eviction only, not search pruning or partial ranking.
  for(const id of cache.keys())if(!shared.reusable.has(id))cache.delete(id);
  if(limited)throw new Error('This craft exceeds the current search capacity. Your targets are unchanged; no complete comparison was returned.');
  const probabilities=new Float64Array(graph.length),costs=new Float64Array(graph.length),selected=new Int32Array(graph.length);
  // Dense, read-only projection for repeated cost passes. Keep the original
  // graph for its complete material ledger and human-readable continuation.
  // Action order, edge order and Float64 arithmetic are unchanged.
  let actionCount=0,edgeCount=0;for(const vertex of graph)for(const a of vertex.actions){actionCount++;edgeCount+=a.next.length;}
  const vertexStarts=new Uint32Array(graph.length+1),edgeStarts=new Uint32Array(actionCount+1),children=new Uint32Array(edgeCount),masses=new Float64Array(edgeCount),actionCosts=new Float64Array(actionCount);
  let actionAt=0,edgeAt=0;
  for(let i=0;i<graph.length;i++){
    vertexStarts[i]=actionAt;
    for(const entry of graph[i].actions){edgeStarts[actionAt]=edgeAt;actionCosts[actionAt++]=entry.cost;for(let e=0;e<entry.next.length;e++){children[edgeAt]=entry.next[e];masses[edgeAt++]=entry.masses[e];}entry.masses=[];}
  }
  vertexStarts[graph.length]=actionAt;edgeStarts[actionAt]=edgeAt;
  function scorePolicy(value:number){
    for(const index of order){
      const vertex=graph[index];let bestP=0,bestCost=0,bestScore=0,choice=0;
      // Preserve the previous solver's stable terminal tie ordering.
      vertex.options.sort((a,b)=>(a.cost-value*a.p)-(b.cost-value*b.p));
      const finish=vertex.options[0];
      if(finish&&finish.cost-value*finish.p<=1e-11*Math.max(1,finish.cost,Math.abs(value*finish.p))){bestP=finish.p;bestCost=finish.cost;bestScore=finish.cost-value*finish.p;choice=-1;}
      const first=vertexStarts[index];
      for(let a=first;a<vertexStarts[index+1];a++){
        let p=0,cost=actionCosts[a];
        for(let e=edgeStarts[a];e<edgeStarts[a+1];e++){const child=children[e],mass=masses[e];p+=mass*probabilities[child];cost+=mass*costs[child];}
        if(!p||input.objective==='guaranteed'&&p<1-1e-12)continue;
        const score=cost-value*p,tolerance=1e-11*Math.max(1,Math.abs(cost),Math.abs(value*p));
        if(score<bestScore-tolerance||(Math.abs(score-bestScore)<=tolerance&&p>bestP)){bestP=p;bestCost=cost;bestScore=score;choice=a-first+1;}
      }
      probabilities[index]=bestP;costs[index]=bestCost;selected[index]=choice;
    }
  }
  // The same fractional objective, initial value, tolerance and iteration limit.
  let value=Number.isFinite(ceiling)?ceiling:1e80;
  for(let iteration=0;iteration<24;iteration++){
    scorePolicy(value);const p=probabilities[rootIndex];if(!p)return null;
    const next=(candidate.price+costs[rootIndex])/p;if(!Number.isFinite(next))return null;
    if(Math.abs(next-value)<=1e-8*Math.max(1,next)){value=next;break;}value=next;
  }
  const policyNodes=new Map<number,Node>();
  function materialize(index:number):Node{
    const known=policyNodes.get(index);if(known)return known;
    const vertex=graph[index],choice=selected[index];
    if(choice<=0){const node:Node=choice===-1?vertex.options[0]:{p:0,cost:0,risky:Infinity,materials:{}};policyNodes.set(index,node);return node;}
    const stored=vertex.actions[choice-1],next=stored.next,id=key(vertex.state),action=actions(vertex.state)[stored.sourceIndex];
    appended.delete(vertex.state);
    if(!shared.reusable.has(id))cache.delete(id);
    if(!action||action.cost!==stored.cost||action.edges.length!==next.length)throw new Error('Crafting prices changed during calculation. Refresh before spending.');
    const first=vertexStarts[index]+choice-1;
    for(let e=0;e<next.length;e++){
      if(action.edges[e].p!==masses[edgeStarts[first]+e]||key(action.edges[e].state)!==key(graph[next[e]].state))throw new Error('Crafting action regeneration changed an outcome. No partial comparison was returned.');
      action.edges[e].state=graph[next[e]].state;
    }
    const node:Node={p:probabilities[index],cost:costs[index],risky:0,materials:{},action,children:[],catalystEstimate:action.catalystQuality!=null};
    policyNodes.set(index,node);
    for(const name of action.names)node.materials[name]=(node.materials[name]??0)+(action.quantities?.[name]??1);
    let worstRisk=0;
    for(let e=0;e<next.length;e++){
      const edge=action.edges[e],child=materialize(next[e]);node.children!.push({edge,node:child});node.catalystEstimate||=child.catalystEstimate;
      if(child.p>0)worstRisk=Math.max(worstRisk,child.risky);
      for(const [name,n]of Object.entries(child.materials))node.materials[name]=(node.materials[name]??0)+edge.p*n;
    }
    node.risky=(action.risky??(action.edges.reduce((n,e)=>n+e.p,0)<1-1e-12?1:0))+worstRisk;return node;
  }
  root=materialize(rootIndex);
  }
  if(!root.p)return null;
  shared.estimates=estimates;
  const steps:PlanStep[]=[];let node=root,state=candidate.state;
  while(node.action&&node.children?.length&&steps.length<64){
    let action=node.action;const branch=[...node.children].sort((a,b)=>{const mass=b.edge.p*b.node.p-a.edge.p*a.node.p;return Math.abs(mass)>1e-12?mass:b.node.p-a.node.p;})[0];if(!branch?.node.p)break;
    let edge=branch.edge;
    if(node.sourceIndex!=null){
      // Rank equivalent filler states together, but render the actual physical
      // continuation. Never let a representative tier change an untouched
      // modifier in the instructions. Regeneration is checked before display.
      const id=key(state);cache.delete(id);const regenerated=actions(state)[node.sourceIndex];appended.delete(state);cache.delete(id);
      const actual=regenerated?.edges[node.children.indexOf(branch)];
      if(!regenerated||regenerated.cost!==action.cost||regenerated.edges.length!==action.edges.length||!actual||actual.p!==edge.p||key(actual.state)!==key(edge.state))throw new Error('Equivalent crafting states produced different actions. No partial comparison was returned.');
      action=regenerated;edge=actual;
    }
    if(edge.trace){steps.push(...edge.trace.map(t=>({...t,before:display(t.before),after:display(t.after)})));state=edge.state;node=branch.node;continue;}
    const target=action.target??input.targets.find(t=>!hit(state,t)&&hit(edge.state,t));
    const probability=action.displayProbability??(action.kind==='roll'?action.edges.filter(e=>target&&hit(e.state,target)).reduce((sum,e)=>sum+e.p,0):action.edges.reduce((sum,e)=>sum+e.p,0));
    steps.push({kind:action.kind,target,label:action.label,currencies:action.names,quantities:action.quantities,note:action.note,catalystQuality:action.catalystQuality,probability,protectionChance:action.protection,chanceLabel:action.chanceLabel??(action.displayProbability!=null?'Random initial draw: any remaining required modifier':action.kind==='prepare'?(action.label==='Fill a fracture slot'||action.label==='Add a removable modifier for Breach'?'Any legal filler accepted; shown modifier is one example':action.label.startsWith('Raise quality cap')?'Raise the quality cap and retain required mods':'Clear unwanted modifiers and retain required mods'):action.kind==='fracture'?'Lock a required modifier':action.kind==='roll'?'Random roll: any accepted tier of this modifier':'Add this modifier and retain earlier targets'),cost:action.cost,before:display(state),after:display(edge.state),onMiss:action.onMiss??'Stop and re-copy the actual item after a miss. Do not follow the shown successful branch blindly.'});
    state=edge.state;node=branch.node;
  }
  if(node.completion)steps.push(...node.completion);
  const recipe:Recipe={id:'optimized-order',label:safe?'Preserve required modifiers':'Optimized modifier order',start:'magic',...grades[0],transmuteFloor:0,regalFloor:0,exaltFloor:0,steering:false,rescue:'none'};
  return{rollFinishingPriced:input.targets.some(t=>!!t.rollFloor),id:candidate.id+':optimized-order',candidate,recipe,trials:0,successes:0,randomSteps:root.risky,probability:root.p,probabilityLow:root.p,probabilityHigh:root.p,probabilityMethod:'weighted-enumeration',enumeratedStates,attemptCost:candidate.price+root.cost,expectedCost:(candidate.price+root.cost)/root.p,successWithinBudget:null,p50Cost:null,p90Cost:null,materials:Object.entries(root.materials).map(([name,count])=>({name,perAttempt:count,perSuccess:count/root!.p})),estimatedWeights:estimates||!!root.catalystEstimate||input.targets.some(t=>!!t.rollFloor),catalystEstimate:!!root.catalystEstimate,warnings:[...(safe?['Required modifiers are protected. Among preserving policies, compare the full expected cost first; remaining RNG is shown at each step.']:[]),'Completion odds are per starting item before a forced restart, including safe repeated previews/rerolls; they are not odds for one currency use. Finite spending is not guaranteed.',...(input.completion?.sanctify&&steps.some(s=>s.kind==='desecrate')?['Desecration odds use the explicit Craft of Exile normal-pool model. Actual reveal weights are unknown; this modeled expected total is not a measured game cost. Disable probability estimates to exclude this route.']:[]),'Expected cost includes replacement bases after misses. Order and currency choices are optimized within the supported target-acquisition policies.','Full-goal odds include accepted useful modifiers obtained in a different order. The table shows one recommended continuation; re-copy a different useful outcome to update it.'],steps:steps.map(s=>s.label),plan:{steps,order:[...new Set(steps.flatMap(s=>s.target?[s.target.mod]:[]))],optimizedOrder:true,rule:safe?'Required modifiers are preserved by every modeled action. A random miss can still block completion: stop and re-copy the actual item.':'Keep a required modifier at its target tier while retaining earlier targets. Restart if the roll gains no accepted target.'}};
}
