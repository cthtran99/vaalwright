import { describe, it, expect } from 'vitest';
import { applySwap, applyFracture, applyForge, applyFlux, removable } from '../../src/web/crafting/advanced';
import type { ActionContext } from '../../src/web/crafting/advanced';
import { optimize, recipes, simulateRoute } from '../../src/web/crafting/engine';
import { buildConditionalRoutes, boneNames } from '../../src/web/crafting/methods';
import { fromTradeItem } from '../../src/web/crafting/items';
import type { Mod, ClassData, ItemState, Essence, PlanInput } from '../../src/web/crafting/model';

const mod=(id:string,kind:'prefix'|'suffix',section='normal',ilvl=1):Mod=>({id,kind,section,family:[id],lines:['+# '+id],tiers:{all:[{tier:1,name:id,ilvl,weight:section==='normal'?1:null,weightSource:section==='normal'?'poe2db':'unknown',values:[[10,20]]}]}});
function setup(){
  const data:ClassData={class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],essences:[],mods:[mod('p1','prefix'),mod('p2','prefix'),mod('p3','prefix'),mod('s1','suffix'),mod('s2','suffix'),mod('s3','suffix'),mod('crafted','prefix','crafted',90),mod('desecrated','suffix','desecrated')]};
  const essence:Essence={name:'Perfect Essence of Test',kind:'prefix',removes:true,alloy:false,perfect:true,variants:['all'],values:[[10,20]],matches:{all:null},outcomes:{all:{mod:'crafted',tier:1}}};data.essences.push(essence);
  const spent:string[]=[];
  const ctx:ActionContext={data,variant:'all',itemLevel:82,caps:{prefix:3,suffix:3},byId:new Map(data.mods.map(m=>[m.id,m])),targets:[{mod:'crafted',tier:1}],random:()=>0,spend:n=>spent.push(n),add:(state,_floor,side)=>{state.mods.push({mod:side==='suffix'?'s3':'p3',tier:1});return true;}};
  const state:ItemState={rarity:'Rare',mods:['p1','p2','p3','s1','s2','s3'].map(mod=>({mod,tier:1}))};
  const input:PlanInput={data,variant:'all',baseName:'Test Ring',itemLevel:82,targets:[{mod:'desecrated',tier:1}],candidates:[{id:'test',kind:'partial',label:'Test Ring',price:2,itemLevel:82,state}],prices:Object.fromEntries(['Preserved Collarbone','Ancient Collarbone','Omen of Dextral Necromancy','Omen of Abyssal Echoes','Omen of Light','Orb of Annulment'].map(n=>[n,{value:1,observedAt:Date.now(),source:'test'}])),budget:10,trials:100,seed:42,allowEstimates:true};
  return{data,essence,spent,ctx,state,input};
}
describe('advanced operations',()=>{
  it('constrains a full-side swap and refuses the opposite-side omen without spending',()=>{
    const {state,ctx,essence,spent}=setup();
    expect(applySwap(state,ctx,essence,'suffix')).toBe(false);expect(spent).toEqual([]);
    expect(applySwap(state,ctx,essence)).toBe(true);expect(state.mods.filter(r=>ctx.byId.get(r.mod)!.kind==='prefix')).toHaveLength(3);
    expect(state.mods.find(r=>r.mod==='crafted')?.crafted).toBe(true);expect(state.mods.some(r=>r.mod==='s1')).toBe(true);
  });
  it('refuses existing crafted or fractured family conflicts',()=>{
    const {state,ctx,essence,spent}=setup();state.mods[0].crafted=true;
    expect(applySwap(state,ctx,essence)).toBe(false);expect(spent).toEqual([]);
    state.mods[0].crafted=false;ctx.byId.get('p1')!.family=['crafted'];state.mods[0].fractured=true;
    expect(applySwap(state,ctx,essence,undefined,true)).toBe(false);expect(spent).toEqual([]);
  });
  it('accounts for side-steered annulment when clearing a crafted slot',()=>{
    const {state,ctx,essence,spent}=setup();state.mods[0].crafted=true;
    expect(applySwap(state,ctx,essence,undefined,true)).toBe(true);
    expect(spent.slice(0,2)).toEqual(['Omen of Sinistral Annulment','Orb of Annulment']);expect(state.mods.filter(r=>r.crafted)).toHaveLength(1);
  });
  it('fractures only eligible modifiers and refuses a second fracture',()=>{
    const {state,ctx,spent}=setup();ctx.targets=[{mod:'p2',tier:1}];state.mods[0].desecrated=true;
    expect(applyFracture(state,ctx)).toBe(true);expect(state.mods[1].fractured).toBe(true);expect(state.mods[0].fractured).toBeUndefined();
    expect(applyFracture(state,ctx)).toBe(false);expect(spent).toEqual(['Fracturing Orb']);
  });
  it('uses modifier level for Whittling and excludes fractures',()=>{
    const {state,ctx}=setup();for(const m of ctx.data.mods)m.tiers.all[0].ilvl=50;ctx.byId.get('p2')!.tiers.all[0].ilvl=5;ctx.byId.get('s1')!.tiers.all[0].ilvl=5;state.mods[1].fractured=true;
    expect(removable(state,ctx,undefined,true).map(r=>r.mod.mod)).toEqual(['s1']);
  });
  it('places all Forgemarks before producing multiple fractured results, with level guards',()=>{
    const {state,ctx,spent}=setup();expect(applyForge(state,ctx,{currency:'Vermilion Gold',floor:0,count:2})).toBe(false);
    expect(applyForge(state,ctx,{currency:'Eternal Gold',floor:50,count:2})).toBe(true);
    expect(spent).toEqual(['Eternal Gold','Eternal Gold']);expect(state.mods.filter(r=>r.fractured)).toHaveLength(2);
    expect(applyForge(state,ctx,{currency:'Eternal Gold',floor:50,count:1})).toBe(false);
  });
  it('converts equivalent resistance tiers but protects fractures and unknown Void maps',()=>{
    const {ctx,spent}=setup();const cold=mod('cold','suffix'),fire=mod('fire','suffix'),chaos=mod('chaos','suffix');cold.family=['ColdResistance'];fire.family=['FireResistance'];chaos.family=['ChaosResistance'];ctx.data.mods.push(cold,fire,chaos);for(const m of [cold,fire,chaos])ctx.byId.set(m.id,m);
    const state:ItemState={rarity:'Rare',mods:[{mod:'cold',tier:1,fractured:true}]};expect(applyFlux(state,ctx,'fire')).toBe(false);
    state.mods[0].fractured=false;expect(applyFlux(state,ctx,'fire')).toBe(true);expect(state.mods[0].mod).toBe('fire');expect(spent).toEqual(['Blazing Flux']);
    expect(applyFlux(state,ctx,'chaos')).toBe(false);
  });
  it('permits guaranteed crafted tiers above base item level without requiring unknown weighted pools',()=>{
    const {input,essence}=setup();input.targets=[{mod:'crafted',tier:1}];input.candidates[0].state.mods=input.candidates[0].state.mods.slice(0,1);input.prices[essence.name]={value:1,source:'test',observedAt:Date.now()};
    const recipe=recipes(input.data,'all',input.targets).find(r=>r.swap?.order==='early'&&!r.swap.side)!;
    const route=simulateRoute(input,input.candidates[0],recipe,42);expect(route.expectedCost).toBe(3);expect(route.probability).toBe(1);
  });
});
describe('special affix import and uncertainty',()=>{
  it('imports known guaranteed crafted affixes with their source flag',()=>{
    const {data}=setup();const item={rarity:'Rare',identified:true,craftedMods:[{hash:'stat.crafted.test',description:'15 crafted',mods:[{name:'of the Essence'}]}]};
    expect(fromTradeItem(item as never,data,'all').mods).toEqual([{mod:'crafted',tier:1,fractured:false,crafted:true,values:[15]}]);
  });
  it('prices desecration attempts without inventing reveal odds or a ranked average',()=>{
    const {input}=setup();const result=optimize(input);expect(result.routes).toHaveLength(0);expect(result.conditionalRoutes!.length).toBeGreaterThan(0);
    const bone=result.conditionalRoutes!.find(r=>r.label==='Preserved Collarbone · suffix')!;expect(bone.attemptCost).toBe(4);expect(bone.expectedCost).toBeNull();expect(result.complete).toBe(false);
    expect(result.coverage?.find(r=>r.name.startsWith('Desecration'))?.status).toBe('unknown-odds');
  });
  it('enforces bone level limits and rejects stale prices for conditional costs',()=>{
    expect(boneNames('Rings',82)).not.toContain('Gnawed Collarbone');expect(boneNames('Rings',30)).not.toContain('Ancient Collarbone');
    const {input}=setup();input.prices['Preserved Collarbone']!.observedAt=0;
    expect(buildConditionalRoutes(input).find(r=>r.label==='Preserved Collarbone · suffix')!.attemptCost).toBeNull();
  });
});
