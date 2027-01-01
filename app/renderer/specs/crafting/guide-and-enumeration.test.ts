import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {recipes,simulateRoute} from '../../src/web/crafting/engine';
import {buildGuide} from '../../src/web/crafting/guide';
import {routeStatus} from '../../src/web/crafting/route-status';
import type {ClassData,Mod,PlanInput,RouteResult} from '../../src/web/crafting/model';
const mod=(id:string,kind:'prefix'|'suffix',rare=false):Mod=>({id,kind,section:'normal',family:[id],lines:['+# '+id],tiers:{all:[{tier:1,name:id,ilvl:1,weight:1,weightSource:'poe2db',values:[[1,2]]},...(rare?[{tier:2,name:'weak '+id,ilvl:1,weight:999,weightSource:'poe2db' as const,values:[[0,0]]}]:[])]}});
function input():PlanInput{
  const data:ClassData={class:'Rings',code:'Ring',bases:[{name:'Test Ring',variant:'all'}],pages:[],essences:[],mods:[mod('p','prefix',true),mod('s','suffix',true),mod('junk-p','prefix'),mod('junk-s','suffix')]};
  return{data,variant:'all',baseName:'Test Ring',itemLevel:80,targets:[{mod:'p',tier:1},{mod:'s',tier:1}],candidates:[{id:'base',label:'Test Ring',baseName:'Test Ring',kind:'scratch',price:2,itemLevel:80,state:{rarity:'Normal',mods:[]}}],prices:Object.fromEntries(['Orb of Transmutation','Orb of Augmentation','Regal Orb','Exalted Orb','Orb of Alchemy'].map(n=>[n,{value:1,source:'test',observedAt:Date.now()}])),trials:100,seed:1,budget:20,allowEstimates:true};
}
describe('rare weighted calculations',()=>{
  it('resolves two independent rare tier outcomes without Monte Carlo hits',()=>{
    const args=input(),r=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!;
    const result=simulateRoute(args,args.candidates[0],r,1,true);
    expect(result.successes).toBe(0);expect(result.probabilityMethod).toBe('weighted-enumeration');expect(result.probability).toBeCloseTo(1e-6,12);expect(result.expectedCost).toBeGreaterThan(3e6);
    expect(result.successWithinBudget).toBeNull();expect(result.p90Cost).toBeNull();
    expect(result.attemptCost).toBeCloseTo(2+result.materials.reduce((sum,m)=>sum+m.perAttempt,0),8);
    expect(result.plan?.steps.length).toBeGreaterThan(0);expect(result.plan?.steps[0].currencies).toContain('Orb of Transmutation');expect(result.plan?.steps.every(s=>s.probability!=null&&s.probability>0)).toBe(true);
  });
  it('stops spending if Augmentation completes the goal while still Magic',()=>{
    const args=input();args.data.mods=args.data.mods.slice(0,2);for(const m of args.data.mods)m.tiers.all=m.tiers.all.slice(0,1);args.prices={'Orb of Transmutation':args.prices['Orb of Transmutation'],'Orb of Augmentation':args.prices['Orb of Augmentation']};
    const r=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!;
    const result=simulateRoute(args,args.candidates[0],r,1);expect(result.expectedCost).toBe(4);expect(result.materials.map(m=>m.name)).not.toContain('Regal Orb');
  });
  it('prices the captured four-modifier Prismatic Ring goal with ordinary known weights',()=>{
    const args=input();args.data=JSON.parse(readFileSync('public/crafting/rings.json','utf8')) as ClassData;args.baseName='Prismatic Ring';args.candidates[0].baseName=args.baseName;args.candidates[0].label=args.baseName;
    const find=(line:string)=>args.data.mods.find(m=>m.section==='normal'&&m.lines.some(l=>l.includes(line)))!.id;
    args.targets=[{mod:find('increased Rarity of Items found'),tier:2},{mod:find('to Strength'),tier:5},{mod:find('to Chaos Resistance'),tier:3},{mod:find('Life Regeneration per second'),tier:3}];
    const r=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!;
    const result=simulateRoute(args,args.candidates[0],r,1);expect(result.probabilityMethod).toBe('weighted-enumeration');expect(result.probability).toBeGreaterThan(0);expect(result.expectedCost).toBeGreaterThan(0);expect(Number.isFinite(result.expectedCost)).toBe(true);
  },20000);
  it('prices the captured Jade Amulet goal with three required suffixes',()=>{
    const args=input();args.data=JSON.parse(readFileSync('public/crafting/amulets.json','utf8')) as ClassData;args.baseName='Jade Amulet';args.candidates[0].baseName=args.baseName;args.candidates[0].label=args.baseName;
    const find=(line:string)=>args.data.mods.find(m=>m.section==='normal'&&m.lines.some(l=>l.includes(line)))!.id;
    args.targets=[{mod:find('increased Rarity of Items found'),tier:2},{mod:find('to Dexterity'),tier:2},{mod:find('to all Attributes'),tier:4},{mod:find('Level of all Trap Skills'),tier:3}];
    const r=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!,result=simulateRoute(args,args.candidates[0],r,1);
    expect(result.probabilityMethod).toBe('weighted-enumeration');expect(result.probability).toBeGreaterThan(0);expect(Number.isFinite(result.expectedCost)).toBe(true);
  },20000);
});
describe('recipes remain visible without a finished price',()=>{
  it('shows unpriced base acquisition, specific targets, currency, checkpoints and restarts',()=>{
    const args=input(),recipe=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!;
    const guide=buildGuide({...args,recipe});expect(guide.steps[0].action).toContain('item level 80');expect(guide.steps[0].action).not.toContain('0 divine');expect(guide.steps.some(s=>s.materials.includes('Orb of Transmutation'))).toBe(true);expect(guide.steps.some(s=>s.onMiss?.includes('another base'))).toBe(true);expect(guide.targets[0]).toContain('T1 or better');expect(guide.targets[0]).toContain('1–2');
  });
  it('does not tell the player to Regal an Alchemy-created Rare item',()=>{
    const args=input(),recipe=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-alchemy')!;
    const guide=buildGuide({...args,recipe});expect(guide.steps.some(s=>s.materials.includes('Orb of Alchemy'))).toBe(true);expect(guide.steps.some(s=>s.materials.includes('Regal Orb'))).toBe(false);
  });
  it('does not tell the player to transmute a Magic starting base',()=>{
    const args=input();args.candidates[0].state={rarity:'Magic',mods:[{mod:'junk-p',tier:1}]};
    const recipe=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!,guide=buildGuide({...args,recipe,candidate:args.candidates[0]});expect(guide.steps.some(s=>s.materials.includes('Orb of Transmutation'))).toBe(false);expect(guide.steps.some(s=>s.materials.includes('Orb of Augmentation'))).toBe(true);
  });
  it('refuses to give spending steps for conflicting targets',()=>{
    const args=input();args.targets.push({...args.targets[0]});const recipe=recipes(args.data,'all',args.targets).find(r=>r.id==='basic-magic')!,guide=buildGuide({...args,recipe});expect(guide.steps).toHaveLength(0);expect(guide.warning).toContain('same modifier family');
  });
  it('explains missing quotes, low samples and unknown special outcomes beside the route',()=>{
    expect(routeStatus('scratch',undefined,[],[],[])).toContain('Starting-base price needed');
    const args=input(),route={expectedCost:null,successes:0,trials:2000} as RouteResult;
    expect(routeStatus('scratch',route,args.candidates,[],[])).toContain('0 successes');
    expect(routeStatus('scratch',undefined,args.candidates,[{kind:'scratch',route:'test',reason:'Missing or stale price: Exalted Orb'}],[])).toContain('Exalted Orb');
    expect(routeStatus('scratch',undefined,args.candidates,[],[{kind:'scratch'}] as never)).toContain('unknown odds');
  });
});
