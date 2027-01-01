import {nativePrefixDesecrations} from '../../../src/web/crafting/native-desecration';
import {doubleExaltations} from '../../../src/web/crafting/double-exalt';
import {completionOutcomes} from '../../../src/web/crafting/completion';
import {numericalFinish} from '../../../src/web/crafting/roll-finishing';
import {affixCaps,allMods,normalMods,outcomeOf} from '../../../src/web/crafting/model';
import type {Candidate,ItemState,Mod,PlanInput,PlanStep,Recipe,RouteResult,Target,Tier} from '../../../src/web/crafting/model';
import {eligibleTiers} from '../../../src/web/crafting/pool';
import {applySwap,applyFlux,removable} from '../../../src/web/crafting/advanced';
import type {ActionContext,Side} from '../../../src/web/crafting/advanced';
import {preparationPresent,satisfiesPreparation,satisfies,frozenFinal} from '../../../src/web/crafting/goals';
import {earlyFractures} from './fracture-before-speed';
import type {FractureAction} from './fracture-before-speed';
import {safeChaosActions} from '../../../src/web/crafting/safe-chaos';
import {divineResetSafe} from '../../../src/web/crafting/lock';
import {catalysts,catalystsForQuality,favours,catalystModelNote,catalystMultiplier,maxCatalystQuality,catalystQualityLevels,breachEssence} from '../../../src/web/crafting/catalysts';

interface PlannedState extends ItemState {fractureSetup?:boolean;breachSetup?:boolean}
interface Edge {p:number;state:PlannedState;trace?:PlanStep[]}
interface Action {target?:Target;kind:PlanStep['kind'];label:string;names:string[];cost:number;edges:Edge[];protection:number;quantities?:Record<string,number>;note?:string;catalystQuality?:number;risky?:number;displayProbability?:number;chanceLabel?:string;onMiss?:string}
interface Node {p:number;cost:number;risky:number;materials:Record<string,number>;action?:Action;children?:{edge:Edge;node:Node}[];catalystEstimate?:boolean;completion?:PlanStep[]}
const grades=[
  {transmute:'Orb of Transmutation',augment:'Orb of Augmentation',regal:'Regal Orb',exalt:'Exalted Orb',magicFloor:0,rareFloor:0},
  {transmute:'Greater Orb of Transmutation',augment:'Greater Orb of Augmentation',regal:'Greater Regal Orb',exalt:'Greater Exalted Orb',magicFloor:44,rareFloor:35},
  {transmute:'Perfect Orb of Transmutation',augment:'Perfect Orb of Augmentation',regal:'Perfect Regal Orb',exalt:'Perfect Exalted Orb',magicFloor:70,rareFloor:50},
];
const clone=(state:ItemState)=>structuredClone(state);
export function optimizeSequence(input:PlanInput,candidate:Candidate,targetOnlyFracture=false,fractureCache?:Map<string,FractureAction[]>):RouteResult|null{
  const boundedFallback=()=>{if(targetOnlyFracture)return null;const route=optimizeSequence(input,candidate,true,fractureCache);if(route)route.warnings.push('The full filler-state search reached its calculation limit. This priced fallback fractures after acquiring four or more useful modifiers. Bought fractured bases are still compared separately. The cheapest filler-first policy is not established.');return route;};
  const data=input.data,variant=input.variant,byId=new Map(allMods(data,variant).map(m=>[m.id,m])),caps=affixCaps(data,input.baseName);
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
  const memberships=new WeakMap<Target,Map<string,boolean>>();
  const accepts=(row:ItemState['mods'][number],target:Target)=>{let rows=memberships.get(target);if(!rows){rows=new Map();memberships.set(target,rows);}const key=row.mod+':'+row.tier+':'+!!row.fractured+':'+!!row.unrevealed+':'+(row.fractured?JSON.stringify(row.values):'');let value=rows.get(key);if(value==null){value=!!row.fractured&&!!input.completion?.sanctify?frozenFinal(row,target,input):satisfiesPreparation(row,target,input);rows.set(key,value);}return value;};
  const hit=(s:ItemState,t:Target)=>s.mods.some(row=>accepts(row,t));
  if(input.completion?.sanctify&&candidate.state.mods.some(r=>r.fractured&&!input.targets.some(t=>frozenFinal(r,t,input))))return null;
  if(input.targets.some(t=>byId.get(t.mod)?.section==='acquired'&&!hit(candidate.state,t)))return null;
  const complete=(s:ItemState)=>input.targets.every(t=>hit(s,t));
  const preserves=(before:ItemState,after:ItemState)=>[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].every(t=>!hit(before,t)||hit(after,t));
  const price=(names:string[],quantities:Record<string,number>={})=>{let cost=0;for(const name of names){const p=input.prices[name];if(!p||!(p.value>0)||!Number.isFinite(p.value)||!Number.isFinite(p.observedAt)||p.observedAt>Date.now()||Date.now()-p.observedAt>35*60000)return null;cost+=p.value*(quantities[name]??1);}return cost;};
  const pools=new Map<number,{mod:Mod;tier:Tier}[]>();
  for(const floor of [0,35,44,50,70])pools.set(floor,normalMods(data,variant).flatMap(mod=>eligibleTiers(mod,variant,candidate.itemLevel,floor).map(tier=>({mod,tier}))));
  const sourceGoals=[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])],protectedPool=new Set<string>();
  for(const e of pools.get(0)??[])if(sourceGoals.some(t=>satisfies({mod:e.mod.id,tier:e.tier.tier},t,data,variant)))protectedPool.add(e.mod.id+':'+e.tier.tier);
  const completionCache=new Map<string,ReturnType<typeof completionOutcomes>>();
  let estimates=false,limited=false;const cache=new Map<string,Action[]>();
  const key=(s:PlannedState)=>[s.rarity,s.fractureSetup,s.breachSetup,s.quality?.type,s.quality?.amount].join(':')+':'+s.mods.map(r=>[r.mod,r.tier,!!r.fractured,!!r.crafted,!!r.desecrated,r.values].join(',')).sort().join('|');
  const currencies=[...data.essences,...(data.liquid??[])].filter(e=>e.variants.includes(variant));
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
  function actions(s:PlannedState):Action[]{
    const id=key(s),cached=cache.get(id);if(cached)return cached;
    if(cache.size>12000){limited=true;return[];}
    const result:Action[]=[],remaining=input.targets.filter(t=>!hit(s,t)),families=new Set(s.mods.flatMap(r=>byId.get(r.mod)!.family));
    const counts={prefix:0,suffix:0};for(const r of s.mods)counts[byId.get(r.mod)!.kind]++;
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
      const pool=(pools.get(floor)??[]).filter(({mod})=>(!side||mod.kind===side)&&counts[mod.kind]<limit[mod.kind]&&!mod.family.some(f=>families.has(f)));
      if(pool.some(e=>e.tier.weightSource==='unknown'||!(e.tier.weight!>0)||(!input.allowEstimates&&['estimate','community'].includes(e.tier.weightSource))))return;
      if(pool.some(e=>['estimate','community'].includes(e.tier.weightSource)))estimates=true;
      const weight=(e:typeof pool[number])=>e.tier.weight!*(catalyst&&favours(e.mod,catalyst)?catalystMultiplier(quality):1);
      const total=pool.reduce((sum,e)=>sum+weight(e),0);if(!total)return;
      const edges:Edge[]=[];
      if(filler){
        // During fracture preparation, keep all legal rolls, not just targets.
        // Coalesce tiers only when they have identical target satisfaction;
        // family/side/crafted/fracture effects remain separate states.
        const groups=new Map<string,{p:number;mod:string;tier:number}>();
        for(const e of pool){const goals=[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].map(t=>satisfies({mod:e.mod.id,tier:e.tier.tier},t,data,variant));const id=e.mod.id+':'+goals.join(',')+(input.targets.some(t=>t.rollFloor&&satisfies({mod:e.mod.id,tier:e.tier.tier},t,data,variant))?':'+e.tier.tier:'');const row=groups.get(id)??{p:0,mod:e.mod.id,tier:e.tier.tier};row.p+=weight(e)/total;row.tier=Math.max(row.tier,e.tier.tier);groups.set(id,row);}
        for(const row of groups.values())edges.push({p:row.p,state:{...s,rarity,...(setup==='breach'?{breachSetup:true}:{fractureSetup:true}),mods:[...s.mods,{mod:row.mod,tier:row.tier}]}});
      }else{
      for(const target of remaining){const good=pool.filter(e=>accepts({mod:e.mod.id,tier:e.tier.tier},target));if(!good.length)continue;
        const outcomes=target.rollFloor?good.map(e=>({p:weight(e)/total,tier:e.tier.tier})):[{p:good.reduce((sum,e)=>sum+weight(e),0)/total,tier:good[good.length-1].tier.tier}];
        for(const {p,tier} of outcomes)edges.push({p,state:{...s,rarity,...(catalyst?{quality:{type:catalyst.type,amount:0}}:{}),mods:[...s.mods,{mod:target.mod,tier}]}});
      }
      }
      if(!filler&&!catalyst&&edges.length&&input.objective!=='guaranteed'){
        const good=(e:typeof pool[number])=>remaining.some(t=>accepts({mod:e.mod.id,tier:e.tier.tier},t));
        const protectedRow=(e:typeof pool[number])=>protectedPool.has(e.mod.id+':'+e.tier.tier);
        const recoveries=pool.filter(e=>!good(e)&&!protectedRow(e)).map(e=>{
          const names=s.mods.every(r=>r.fractured)?['Orb of Annulment']:s.mods.every(r=>r.fractured||byId.get(r.mod)!.kind!==e.mod.kind)?[e.mod.kind==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment','Orb of Annulment']:[];
          return{p:weight(e)/total,names,cost:names.length?price(names):null};
        }).filter(e=>e.cost!=null);
        const retryMass=recoveries.reduce((n,e)=>n+e.p,0);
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
            const hp=(pools.get(floor)??[]).filter(({mod})=>(!repairSide||mod.kind===repairSide)&&counts[mod.kind]<(rarity==='Rare'?caps:magicCaps)[mod.kind]&&!mod.family.some(f=>families.has(f)));
            if(hp.some(e=>!(e.tier.weight!>0)||e.tier.weightSource==='unknown'||!input.allowEstimates&&['estimate','community'].includes(e.tier.weightSource)))continue;
            const ht=hp.reduce((n,e)=>n+e.tier.weight!,0);if(!ht)continue;
            const recovery=hp.filter(e=>!good(e)&&!protectedRow(e)).map(e=>{const ns=s.mods.every(r=>r.fractured)?['Orb of Annulment']:s.mods.every(r=>r.fractured||byId.get(r.mod)!.kind!==e.mod.kind)?[e.mod.kind==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment','Orb of Annulment']:[];return{p:e.tier.weight!/ht,names:ns,cost:ns.length?price(ns):null};}).filter(e=>e.cost!=null);
            const repeat=recovery.reduce((n,e)=>n+e.p,0);if(repeat>=1-1e-12)continue;
            const extra=retryMass/(1-repeat),q:Record<string,number>={};for(const n of names)q[n]=(q[n]??0)+1;for(const e of recoveries)for(const n of e.names)q[n]=(q[n]??0)+e.p;
            for(const n of repairNames)q[n]=(q[n]??0)+extra;for(const e of recovery)for(const n of e.names)q[n]=(q[n]??0)+extra*e.p;
            const repaired:Edge[]=[];for(const e of hp)if(good(e))repaired.push({p:extra*e.tier.weight!/ht,state:{...s,rarity,mods:[...s.mods,{mod:e.mod.id,tier:e.tier.tier}]}});
            if(!repaired.length)continue;const ns=Object.keys(q);result.push({kind:'roll',label:'Upgrade, then retry safely',names:ns,cost:price(ns,q)!,edges:[...edges,...repaired],protection:1,quantities:q,risky:1,displayProbability:edges.reduce((n,e)=>n+e.p,0),note:'Start with '+names.join(' + ')+'. If the new modifier is unwanted and is the only unfrozen modifier in its annulment pool, remove it with the listed Annulment setup. The item remains '+rarity+'; continue with '+repairNames.join(' + ')+', not the upgrade currency. Never remove a required stat. Stop and re-copy any protected, tied or otherwise unsafe outcome. Quantities include the initial upgrade and expected safe cleanup/retries; the hit chance is for the initial draw.'});
          }
        }
        if(rarity==='Rare'){
          const existing=s.mods.filter(r=>!r.fractured),levels=existing.map(r=>byId.get(r.mod)!.tiers[variant]!.find(t=>t.tier===r.tier)!.ilvl);
          const canRecover=(e:{mod:Mod;tier:Tier})=>!remaining.some(t=>accepts({mod:e.mod.id,tier:e.tier.tier},t))&&!protectedRow(e)&&levels.every(l=>e.tier.ilvl<l);
          const recoverMass=pool.filter(canRecover).reduce((n,e)=>n+weight(e)/total,0);
          if(recoverMass>0)for(const g of [{name:'Chaos Orb',floor:0},{name:'Greater Chaos Orb',floor:35},{name:'Perfect Chaos Orb',floor:50}]){
            const repairNames=[...(existing.length?['Omen of Whittling']:[]),g.name],repairCost=price(repairNames);if(repairCost==null)continue;
            const repairPool=(pools.get(g.floor)??[]).filter(({mod})=>counts[mod.kind]<caps[mod.kind]&&!mod.family.some(f=>families.has(f)));
            if(repairPool.some(e=>!(e.tier.weight!>0)||e.tier.weightSource==='unknown'||!input.allowEstimates&&['estimate','community'].includes(e.tier.weightSource)))continue;
            const repairTotal=repairPool.reduce((n,e)=>n+e.tier.weight!,0);if(!repairTotal)continue;
            const repeat=repairPool.filter(canRecover).reduce((n,e)=>n+e.tier.weight!/repairTotal,0);if(repeat>=1-1e-12)continue;
            const extra=recoverMass/(1-repeat),q:Record<string,number>={};for(const n of names)q[n]=(q[n]??0)+1;for(const n of repairNames)q[n]=(q[n]??0)+extra;
            const repaired:Edge[]=[];for(const e of repairPool){const t=remaining.find(t=>accepts({mod:e.mod.id,tier:e.tier.tier},t));if(t)repaired.push({p:extra*e.tier.weight!/repairTotal,state:{...s,rarity,mods:[...s.mods,{mod:e.mod.id,tier:e.tier.tier}]}});}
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
      const eligible=pool.filter(r=>input.targets.some(t=>input.completion?.sanctify?frozenFinal({...r,fractured:true},t,input):!t.rollFloor&&satisfies(r,t,data,variant)));
      const sets=eligible.map(r=>[r]);if(eligible.length>1)sets.push(eligible);
      for(const accepted of sets){
        const edges:Edge[]=accepted.map(r=>{const after=clone(s) as PlannedState;after.fractureSetup=false;after.mods.find(m=>m.mod===r.mod)!.fractured=true;return{p:1/pool.length,state:after};});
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
    for(const essence of currencies){
      if(currencies.filter(e=>e.name===essence.name).length!==1)continue;
      if(s.breachSetup&&essence!==breach?.essence)continue;
      const outcome=outcomeOf(essence,variant),target=outcome?remaining.find(t=>accepts(outcome,t)):undefined,qualitySetup=wantsBreach&&essence===breach?.essence;
      if(!outcome||!target&&!qualitySetup)continue;
      const mod=byId.get(outcome.mod)!;
      if(s.rarity==='Magic'&&!essence.removes&&!essence.alloy&&!mod.family.some(f=>families.has(f))&&counts[mod.kind]<caps[mod.kind]){
        add('essence',essence.name,[essence.name],[{p:1,state:{...s,rarity:'Rare',mods:[...s.mods,{...outcome,...(mod.section==='crafted'?{crafted:true}:{})}]}}],target);
      }
      if(s.rarity==='Rare'&&essence.removes!==false){
        for(const side of [undefined,'prefix','suffix'] as const){
          const occupied=s.mods.filter(r=>byId.get(r.mod)!.kind===mod.kind).length;
          const removalSide=side??(occupied>=caps[mod.kind]?mod.kind:undefined),pool=removable(s,context(()=>0,[]),removalSide);if(!pool.length)continue;
          const edges:Edge[]=[],names:string[]=[];let protection=0;
          for(let i=0;i<pool.length;i++){const after=clone(s) as PlannedState,spent:string[]=[];if(applySwap(after,context(()=>(i+.5)/pool.length,spent),essence,side,false)){if(preserves(s,after))protection+=1/pool.length;if((target?hit(after,target):maxCatalystQuality(data,variant,input.baseName,after)>cap)&&preserves(s,after)){if(qualitySetup)after.breachSetup=false;edges.push({p:1/pool.length,state:after});if(!names.length)names.push(...spent);}}}
          const raisedCap=Math.min(50,cap+20);
          add(target?'essence':'prepare',target?essence.name:`Raise quality cap to ${raisedCap}%`,names,edges,target,protection,undefined,qualitySetup?`Essence of the Breach adds a permanently fractured crafted prefix. It occupies one prefix and the crafted slot. Keep it for the rest of this craft; the ${raisedCap}% catalyst refill and later omens are priced separately below.`:undefined);
        }
      }
    }
    if(s.breachSetup){cache.set(id,result);return result;}
    if(wantsBreach&&price(['Essence of the Breach'])!=null&&!removable(s,context(()=>0,[])).length){
      for(const g of grades)draw([g.exalt],g.rareFloor,'Rare',undefined,undefined,true,20,'breach');
    }
    result.push(...safeChaosActions(input,s,candidate.itemLevel),...doubleExaltations(input,s,candidate.itemLevel));
    const reveals=nativePrefixDesecrations(input,s,candidate.itemLevel);if(reveals.length){estimates=true;result.push(...reveals);}
    if(input.completion?.sanctify)result.push(...earlyFractures(input,s,candidate.itemLevel,fractureCache));
    const needsSwap=!!input.completion?.sanctify&&!s.mods.some(r=>r.mod===input.completion!.sanctify!.requiredFracture&&r.fractured)||remaining.some(t=>currencies.some(e=>e.removes&&outcomeOf(e,variant)&&satisfies(outcomeOf(e,variant)!,t,data,variant)))||wantsBreach&&price(['Essence of the Breach'])!=null;
    if(price(['Fracturing Orb'])!=null&&(!safe||!result.some(a=>(a.kind==='essence'||a.label.startsWith('Raise quality cap'))&&a.edges.reduce((n,e)=>n+e.p,0)>=1-1e-12))&&needsSwap&&!s.mods.some(r=>r.fractured)&&s.mods.some(r=>input.targets.some(t=>satisfies(r,t,data,variant)))){
      if(s.mods.filter(r=>!r.desecrated&&!r.unrevealed&&byId.get(r.mod)?.section!=='desecrated').length<4){
        if(!targetOnlyFracture&&!input.completion?.sanctify)for(const g of grades){if(s.rarity==='Magic')draw([g.regal],g.rareFloor,'Rare',undefined,undefined,true);if(s.rarity==='Rare')draw([g.exalt],g.rareFloor,'Rare',undefined,undefined,true);}
      }else fracture();
    }
    if(s.rarity==='Rare'||s.rarity==='Magic'){
      // Clear a conflicting crafted/family modifier only from a removal pool
      // containing no required mods. All possible removals must preserve them.
      const conflicts=s.mods.filter(r=>canConsiderBreach&&price(['Essence of the Breach'])!=null&&(r.crafted||byId.get(r.mod)?.section==='crafted')||remaining.some(t=>{const wanted=byId.get(t.mod)!;return byId.get(r.mod)!.family.some(f=>wanted.family.includes(f))||byId.get(r.mod)!.kind===wanted.kind&&remaining.filter(t=>byId.get(t.mod)!.kind===wanted.kind).length>caps[wanted.kind]-counts[wanted.kind];})||currencies.some(e=>{const o=outcomeOf(e,variant),m=o&&byId.get(o.mod);return !!o&&!!m&&remaining.some(t=>satisfies(o,t,data,variant))&&(r.crafted||byId.get(r.mod)!.family.some(f=>m.family.includes(f)));}));
      for(const side of [undefined,'prefix','suffix'] as const){
        const pool=removable(s,context(()=>0,[]),side);
        if(!pool.length||!pool.some(row=>conflicts.some(c=>c.mod===row.mod.mod))||pool.some(row=>[...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].some(t=>hit({rarity:s.rarity,mods:[row.mod]},t))))continue;
        const edges=pool.map(row=>{const after=clone(s);after.mods.splice(row.index,1);return{p:1/pool.length,state:after};});
        add('prepare','Clear an unwanted '+(side??'modifier'),[...(side?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment']:[]),'Orb of Annulment'],edges);
      }
      const sources=(s.rarity==='Rare'?s.mods:[]).filter(r=>['FireResistance','ColdResistance','LightningResistance'].some(f=>byId.get(r.mod)!.family.includes(f)));
      for(const element of ['fire','cold','lightning','chaos'] as const){const edges:Edge[]=[],names:string[]=[];let target:Target|undefined,protection=0;
        for(let i=0;i<sources.length;i++){const after=clone(s),spent:string[]=[];if(applyFlux(after,context(()=>(i+.5)/sources.length,spent),element)&&preserves(s,after)){protection+=1/sources.length;const gained=remaining.find(t=>hit(after,t));if(gained){target=gained;edges.push({p:1/sources.length,state:after});if(!names.length)names.push(...spent);}}}
        add('flux',names[0]??'Resistance flux',names,edges,target,protection);
      }
    }
    const previewPrice=price(["Hinekora's Lock",'Divine Orb']);
    if(input.allowEstimates&&input.objective!=='guaranteed'&&previewPrice!=null&&divineResetSafe(input,s)){
      if(s.rarity==='Rare')for(const side of [undefined,'prefix','suffix'] as const){
        const pool=removable(s,context(()=>0,[]),side),good=pool.filter(row=>![...input.targets,...(input.completion?.sanctify?.protectedTargets??[])].some(t=>hit({rarity:s.rarity,mods:[row.mod]},t))&&remaining.some(t=>{const wanted=byId.get(t.mod)!;return byId.get(row.mod.mod)!.family.some(f=>wanted.family.includes(f))||byId.get(row.mod.mod)!.kind===wanted.kind&&remaining.filter(t=>byId.get(t.mod)!.kind===wanted.kind).length>caps[wanted.kind]-counts[wanted.kind];}));
        if(!good.length||good.length===pool.length)continue;
        const names=[...(side?[side==='prefix'?'Omen of Sinistral Annulment':'Omen of Dextral Annulment']:[]),'Orb of Annulment'],unit=price(names);if(unit==null)continue;
        const p=good.length/pool.length,quantities={...Object.fromEntries(names.map(n=>[n,1])),"Hinekora's Lock":1/p,'Divine Orb':1/p};
        result.push({kind:'prepare',label:'Preview removal of the blocking modifier',names:[...names,"Hinekora's Lock",'Divine Orb'],cost:unit+previewPrice/p,quantities,edges:good.map(row=>({p:1/good.length,state:{...s,mods:s.mods.filter((_,i)=>i!==row.index).map(r=>r.fractured?r:{...r,values:undefined})}})),protection:1,risky:1,displayProbability:p,chanceLabel:'Random preview; annul only a blocking unwanted modifier',onMiss:'Do not use Annulment on a required modifier. Disable Divine-affecting omens, clear foresight with an ordinary Divine, apply a new Lock and preview again.',note:'Use an ordinary Divine reset, then Hinekora’s Lock. Preview '+names.join(' + ')+'. Commit only if a blocking unwanted modifier is removed and every required stat survives. Reset and preview again after any rejected result; never apply the rejected Annulment. Quantities include all expected Locks and safe resets. Preview count and spending remain random; no finite budget is guaranteed.'});
      }
      for(const action of [...result]){
        if(!['roll','fracture'].includes(action.kind)||action.displayProbability!=null||action.catalystQuality!=null||action.edges.some(e=>e.trace))continue;
        const p=action.edges.reduce((n,e)=>n+e.p,0);if(!(p>0&&p<1-1e-12))continue;
        const quantities={...(action.quantities??Object.fromEntries(action.names.map(n=>[n,1]))),"Hinekora's Lock":1/p,'Divine Orb':1/p};
        result.push({...action,label:action.kind==='fracture'?'Preview the fracture before committing':'Preview the modifier before committing',names:[...action.names,"Hinekora's Lock",'Divine Orb'],quantities,cost:action.cost+previewPrice/p,edges:action.edges.map(e=>({...e,p:e.p/p,state:{...e.state,mods:e.state.mods.map(r=>s.mods.some(b=>b.mod===r.mod&&b.fractured)?r:{...r,values:undefined})}})),risky:1,displayProbability:p,chanceLabel:'Random preview; commit only a preserving required outcome',onMiss:'Do not apply the previewed crafting currency. Disable Divine-affecting omens, use an ordinary Divine to clear foresight, then apply another Lock and preview again. Stop if the actual item fails the listed reset prerequisites.',note:'Disable Divine-affecting omens. Start each preview with an ordinary Divine reset, then apply Hinekora’s Lock. Activate the exact crafting omen setup and inspect '+action.names.join(' + ')+'. Commit only a required outcome with every earlier required stat intact. '+(action.kind==='fracture'?'Accepted fracture: '+action.chanceLabel?.replace('Random fracture: ','')+'. ':'')+'Existing unfrozen tier ranges either always meet their final floor or cannot yet meet it; resets cannot lose an achieved final stat. Estimated repeated independent previews use the normal modifier weights. Quantities include all Locks and resets; the crafting currency and its omen are spent only once on an accepted preview. RNG remains in preview count and cost; finite spending is not guaranteed.'});
      }
    }
    const preserving=input.completion?.sanctify?result.filter(a=>a.edges.every(e=>preserves(s,e.state))):result;
    cache.set(id,preserving);return preserving;
  }
  function context(random:()=>number,spent:string[]):ActionContext{return{data,variant,itemLevel:candidate.itemLevel,caps,byId,targets:input.targets,random,spend:n=>spent.push(n),add:()=>false};}
  let root:Node|undefined,states=0;
  function solveFor(value:number):Node{
    const memo=new Map<string,Node>();
    function solve(s:PlannedState):Node{
      const id=key(s),cached=memo.get(id);if(cached)return cached;
      let best:Node={p:0,cost:0,risky:Infinity,materials:{}},score=0;
      if(complete(s)&&input.completion){let options=completionCache.get(id);if(!options){options=completionOutcomes(input,s,candidate);completionCache.set(id,options);}const choices=options.sort((a,b)=>(a.cost-value*a.p)-(b.cost-value*b.p));const finish=choices[0];if(finish&&finish.cost-value*finish.p<=1e-11*Math.max(1,finish.cost,Math.abs(value*finish.p))){best={p:finish.p,cost:finish.cost,risky:finish.risky,materials:finish.materials,completion:finish.steps};score=best.cost-value*best.p;}if(!input.completion.sanctify||s.mods.some(r=>r.fractured))return best;}
      else if(complete(s)){const f=numericalFinish(input,s);return f.cost==null||f.cost-value>1e-11*Math.max(1,f.cost,Math.abs(value))?best:{p:1,cost:f.cost,risky:f.p<1?1:0,materials:f.quantity?{'Divine Orb':f.quantity}:{}};}
      if(++states>300000){limited=true;return{p:0,cost:0,risky:Infinity,materials:{}};}
      for(const action of actions(s)){
        const node:Node={p:0,cost:action.cost,risky:0,materials:{},action,children:[],catalystEstimate:action.catalystQuality!=null};for(const name of action.names)node.materials[name]=(node.materials[name]??0)+(action.quantities?.[name]??1);
        for(const edge of action.edges){const child=solve(edge.state);node.p+=edge.p*child.p;node.cost+=edge.p*child.cost;node.children!.push({edge,node:child});node.catalystEstimate||=child.catalystEstimate;for(const [name,n]of Object.entries(child.materials))node.materials[name]=(node.materials[name]??0)+edge.p*n;}
        const nextScore=node.cost-value*node.p;
        if(!node.p||input.objective==='guaranteed'&&node.p<1-1e-12)continue;
        node.risky=(action.risky??(action.edges.reduce((n,e)=>n+e.p,0)<1-1e-12?1:0))+Math.max(0,...node.children!.filter(c=>c.node.p>0).map(c=>c.node.risky));
        const tolerance=1e-11*Math.max(1,Math.abs(node.cost),Math.abs(value*node.p));
        const preferSafety=false;
        const comparable=true;
        if(preferSafety||comparable&&(nextScore<score-tolerance||(Math.abs(nextScore-score)<=tolerance&&node.p>best.p))){best=node;score=nextScore;}
      }
      memo.set(id,best);return best;
    }
    return solve(candidate.state);
  }
  // Fractional-cost optimization: minimize cost - V*success, then update V=C/P.
  // No random trials, and no interpretation of missing prices as zero.
  let value=1e80;
  for(let iteration=0;iteration<24;iteration++){
    root=solveFor(value);if(limited||!root.p)return limited?boundedFallback():null;
    const next=(candidate.price+root.cost)/root.p;if(!Number.isFinite(next))return null;
    if(Math.abs(next-value)<=1e-8*Math.max(1,next)){value=next;break;}value=next;
  }
  if(!root||!root.p||limited)return limited?boundedFallback():null;
  const steps:PlanStep[]=[];let node=root,state=candidate.state;
  while(node.action&&node.children?.length&&steps.length<64){
    const action=node.action,branch=[...node.children].sort((a,b)=>{const mass=b.edge.p*b.node.p-a.edge.p*a.node.p;return Math.abs(mass)>1e-12?mass:b.node.p-a.node.p;})[0];if(!branch?.node.p)break;
    if(branch.edge.trace){steps.push(...branch.edge.trace);state=branch.edge.state;node=branch.node;continue;}
    const target=action.target??input.targets.find(t=>!hit(state,t)&&hit(branch.edge.state,t));
    const probability=action.displayProbability??(action.kind==='roll'?action.edges.filter(e=>target&&hit(e.state,target)).reduce((sum,e)=>sum+e.p,0):action.edges.reduce((sum,e)=>sum+e.p,0));
    steps.push({kind:action.kind,target,label:action.label,currencies:action.names,quantities:action.quantities,note:action.note,catalystQuality:action.catalystQuality,probability,protectionChance:action.protection,chanceLabel:action.chanceLabel??(action.displayProbability!=null?'Random initial draw: any remaining required modifier':action.kind==='prepare'?(action.label==='Fill a fracture slot'||action.label==='Add a removable modifier for Breach'?'Any legal filler accepted; shown modifier is one example':action.label.startsWith('Raise quality cap')?'Raise the quality cap and retain required mods':'Clear unwanted modifiers and retain required mods'):action.kind==='fracture'?'Lock a required modifier':action.kind==='roll'?'Random roll: any accepted tier of this modifier':'Add this modifier and retain earlier targets'),cost:action.cost,before:clone(state),after:clone(branch.edge.state),onMiss:action.onMiss??'Stop and re-copy the actual item after a miss. Do not follow the shown successful branch blindly.'});
    state=branch.edge.state;node=branch.node;
  }
  if(node.completion)steps.push(...node.completion);
  const recipe:Recipe={id:'optimized-order',label:safe?'Preserve required modifiers':'Optimized modifier order',start:'magic',...grades[0],transmuteFloor:0,regalFloor:0,exaltFloor:0,steering:false,rescue:'none'};
  return{rollFinishingPriced:input.targets.some(t=>!!t.rollFloor),id:candidate.id+':optimized-order',candidate,recipe,trials:0,successes:0,randomSteps:root.risky,probability:root.p,probabilityLow:root.p,probabilityHigh:root.p,probabilityMethod:'weighted-enumeration',enumeratedStates:cache.size,attemptCost:candidate.price+root.cost,expectedCost:(candidate.price+root.cost)/root.p,successWithinBudget:null,p50Cost:null,p90Cost:null,materials:Object.entries(root.materials).map(([name,count])=>({name,perAttempt:count,perSuccess:count/root!.p})),estimatedWeights:estimates||!!root.catalystEstimate||input.targets.some(t=>!!t.rollFloor),catalystEstimate:!!root.catalystEstimate,warnings:[...(safe?['Required modifiers are protected. Among preserving policies, compare the full expected cost first; remaining RNG is shown at each step.']:[]),'Completion odds are per starting item before a forced restart, including safe repeated previews/rerolls; they are not odds for one currency use. Finite spending is not guaranteed.',...(input.completion?.sanctify&&steps.some(s=>s.kind==='desecrate')?['Desecration odds use the explicit Craft of Exile normal-pool model. Actual reveal weights are unknown; this modeled expected total is not a measured game cost. Disable probability estimates to exclude this route.']:[]),'Expected cost includes replacement bases after misses. Order and currency choices are optimized within the supported target-acquisition policies.','Full-goal odds include accepted useful modifiers obtained in a different order. The table shows one recommended continuation; re-copy a different useful outcome to update it.'],steps:steps.map(s=>s.label),plan:{steps,order:[...new Set(steps.flatMap(s=>s.target?[s.target.mod]:[]))],optimizedOrder:true,rule:safe?'Required modifiers are preserved by every modeled action. A random miss can still block completion: stop and re-copy the actual item.':'Keep a required modifier at its target tier while retaining earlier targets. Restart if the roll gains no accepted target.'}};
}
