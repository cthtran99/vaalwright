import {describe,it,expect} from 'vitest';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {optimize} from '../../src/web/crafting/engine';
import type {ClassData,Mod,PlanInput} from '../../src/web/crafting/model';
const mod=(id:string,kind:'prefix'|'suffix',weight=100):Mod=>({id,kind,section:'normal',family:[id],lines:['+# '+id],tiers:{all:[{tier:1,name:id,ilvl:1,weight,weightSource:'poe2db',values:[[1,1]]}]}});
function input():PlanInput{
  const data:ClassData={class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],essences:[],mods:[mod('rare','prefix',100),mod('bad-p','prefix',900),mod('common','suffix',900),mod('bad-s','suffix',100),mod('p1','prefix'),mod('p2','prefix'),mod('s1','suffix'),mod('s2','suffix')]};
  return{data,variant:'all',baseName:'Test Ring',itemLevel:80,targets:[{mod:'common',tier:1},{mod:'rare',tier:1}],candidates:[{id:'test',kind:'partial',label:'Test Ring',price:1,itemLevel:80,state:{rarity:'Rare',mods:['p1','p2','s1','s2'].map(mod=>({mod,tier:1}))}}],prices:Object.fromEntries([['Exalted Orb',1],['Omen of Sinistral Exaltation',3],['Omen of Dextral Exaltation',3]].map(([name,value])=>[name,{value:Number(value),source:'test',observedAt:Date.now()}])),trials:100,budget:20,seed:1,allowEstimates:true};
}
describe('cost-optimized modifier order',()=>{
  it('chooses the cheaper rare-first sequence independent of target input order',()=>{
    const args=input(),route=optimizeSequence(args,args.candidates[0])!;
    expect(route.plan?.order).toEqual(['rare','common']);expect(route.expectedCost).toBeCloseTo(2.5/.09,8);
    expect(route.plan?.steps.map(s=>s.probability)).toEqual([.05,.9]);expect(route.plan?.steps[0].currencies).toEqual(['Exalted Orb']);
    args.targets.reverse();expect(optimizeSequence(args,args.candidates[0])?.expectedCost).toBeCloseTo(route.expectedCost!,8);
  });
  it('can Regal a one-affix Magic item instead of buying an unnecessary Augmentation',()=>{
    const args=input();args.data.mods=[mod('s1','suffix'),mod('s2','suffix')];args.targets=[{mod:'s1',tier:1},{mod:'s2',tier:1}];args.candidates[0].price=0;args.candidates[0].state={rarity:'Magic',mods:[{mod:'s1',tier:1}]};args.prices={'Regal Orb':{value:2,source:'test',observedAt:Date.now()}};
    const route=optimizeSequence(args,args.candidates[0])!;expect(route.expectedCost).toBe(2);expect(route.plan?.steps).toHaveLength(1);expect(route.plan?.steps[0].currencies).toEqual(['Regal Orb']);expect(route.plan?.steps[0].probability).toBe(1);
  });
  it('selects a guaranteed essence when it has lower expected cost than a random upgrade',()=>{
    const args=input();args.candidates[0].price=0;args.candidates[0].state={rarity:'Magic',mods:[{mod:'s1',tier:1}]};args.targets=[{mod:'rare',tier:1}];args.data.essences=[{name:'Test Essence',kind:'prefix',removes:false,alloy:false,perfect:false,variants:['all'],values:[[1,1]],matches:{all:{mod:'rare',tier:1}}}];args.prices={'Regal Orb':{value:1,source:'test',observedAt:Date.now()},'Test Essence':{value:3,source:'test',observedAt:Date.now()}};
    const route=optimizeSequence(args,args.candidates[0])!;expect(route.expectedCost).toBe(3);expect(route.plan?.steps[0].currencies).toEqual(['Test Essence']);expect(route.plan?.steps[0].probability).toBe(1);
  });
  it('includes the chance of retaining earlier targets in a guaranteed swap',()=>{
    const args=input(),crafted=mod('crafted','prefix');crafted.section='crafted';crafted.tiers.all[0].weight=null;crafted.tiers.all[0].weightSource='unknown';args.data.mods.push(crafted);args.data.essences=[{name:'Perfect Test Essence',kind:'prefix',removes:true,alloy:false,perfect:true,variants:['all'],values:[[1,1]],matches:{all:null},outcomes:{all:{mod:'crafted',tier:1}}}];args.targets=[{mod:'p1',tier:1},{mod:'s1',tier:1},{mod:'crafted',tier:1}];args.candidates[0].price=10;args.prices={'Perfect Test Essence':{value:2,source:'test',observedAt:Date.now()}};
    const route=optimizeSequence(args,args.candidates[0])!;expect(route.plan?.steps[0].probability).toBe(.5);expect(route.expectedCost).toBe(24);
  });
  it('does not calculate odds from unknown pools or stale prices',()=>{
    const args=input();args.data.mods[0].tiers.all[0].weightSource='unknown';args.data.mods[2].tiers.all[0].weightSource='unknown';expect(optimizeSequence(args,args.candidates[0])).toBeNull();
    for(const p of Object.values(args.prices))if(p)p.observedAt=0;expect(optimizeSequence(args,args.candidates[0])).toBeNull();
  });
  it('returns one cheapest recommendation with an explained plan after comparing policies',()=>{
    const args=input(),result=optimize(args),winner=result.routes[0];
    expect(winner.expectedCost).toBeCloseTo(2.5/.09,8);expect(winner.plan?.steps.length).toBeGreaterThan(0);
    expect(result.routes.filter(r=>r.expectedCost!=null).every(r=>r.expectedCost!>=winner.expectedCost!-1e-9)).toBe(true);
  });
  it('rejects an illegal or mismatched starting item',()=>{
    const args=input();args.candidates[0].state.mods.push({mod:'p1',tier:1});expect(optimizeSequence(args,args.candidates[0])).toBeNull();
    args.candidates[0].state.mods.pop();args.candidates[0].baseName='Other Ring';expect(optimizeSequence(args,args.candidates[0])).toBeNull();
  });
});
