import {it,expect} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {mapBuildEquipment} from '../../src/web/crafting/build-import';
import type {ClassData} from '../../src/web/crafting/model';
import type {MobaBuild} from '../../../shared/mobalytics';
import {validatePlan,optimize} from '../../src/web/crafting/engine';
import {addRollFinishing,checkRollFloors,rollProbability} from '../../src/web/crafting/roll-finishing';
import type {PlanInput,RouteResult} from '../../src/web/crafting/model';
import {optimizeSequence} from '../../src/web/crafting/sequence';
import {normalMods} from '../../src/web/crafting/model';
const build=JSON.parse(readFileSync('specs/crafting/fixtures/mobalytics-eviscerate.json','utf8')) as MobaBuild;
const index=JSON.parse(readFileSync('public/crafting/index.json','utf8'));
const classes=index.classes.map((c:{file:string})=>JSON.parse(readFileSync('public/crafting/'+c.file,'utf8'))) as ClassData[];
it('audits all public equipment mappings',()=>{
 const mapped=build.variants.flatMap(v=>v.equipment.map(i=>({variant:v.name,...mapBuildEquipment(i,classes.find(c=>c.bases.some(b=>b.name.toLowerCase()===i.name.toLowerCase())))})));
 writeFileSync('../../reports/affix-mapping-audit.json',JSON.stringify(mapped,null,2));
 expect(mapped).toHaveLength(188);
 expect(mapped.filter(m=>m.status==='ready')).toHaveLength(111);
 expect(mapped.filter(m=>m.status==='review').map(m=>m.baseName)).toEqual([]);
 expect(mapped.filter(m=>m.targets.some(t=>t.rollFloor))).toHaveLength(9);
 for(const plan of mapped.filter(m=>m.status==='ready')){
   const data=classes.find(c=>c.class===plan.className)!;
   expect(()=>validatePlan({data,variant:data.bases.find(b=>b.name===plan.baseName)!.variant,baseName:plan.baseName!,itemLevel:plan.itemLevel,targets:plan.targets,completion:plan.completion,candidates:[],prices:{},budget:20,trials:100,seed:1,allowEstimates:true,objective:'safe'})).not.toThrow();
 }
});
function finishInput():PlanInput{
 const data=classes.find(c=>c.class==='Rings')!;
 return{data,variant:'all',baseName:'Amethyst Ring',itemLevel:82,targets:[{mod:'prefix-adds-to-physical-damage-to-attacks',tier:1,rollFloor:[13,23]}],prices:{'Divine Orb':{value:1,source:'test fixture',observedAt:Date.now()}},candidates:[],budget:20,trials:100,seed:1,allowEstimates:true,objective:'safe'};
}
function route():RouteResult{return{id:'test',candidate:{id:'base',label:'Base',kind:'scratch',price:1,itemLevel:82,state:{rarity:'Rare',mods:[{mod:'prefix-adds-to-physical-damage-to-attacks',tier:1}]}},recipe:{} as RouteResult['recipe'],trials:0,successes:0,probability:1,probabilityLow:1,probabilityHigh:1,expectedCost:10,attemptCost:10,successWithinBudget:1,p50Cost:10,p90Cost:11,estimatedWeights:false,materials:[],warnings:[],steps:[],plan:{steps:[],order:[],rule:'Preserve targets',optimizedOrder:true}};}
it('prices the high-roll finish instead of weakening 13–23 damage to the T1 minimum 12–22',()=>{
 const input=finishInput(),p=70/88;
 expect(rollProbability(input,input.targets[0])).toBeCloseTo(p);
 const result=addRollFinishing(input,route());
 expect(result.expectedCost).toBeCloseTo(10+1/p);
 expect(result.materials[0].perSuccess).toBeCloseTo(1/p);
 expect(result.plan?.steps.at(-1)?.probability).toBeCloseTo(p);
 expect(result.warnings.join(' ')).toContain('uniform');
 expect(result.p90Cost).toBeNull();expect(result.successWithinBudget).toBeNull();
 expect(checkRollFloors(['Adds 12 to 32 Physical Damage to Attacks'],input.targets,input)).toBe(false);
 expect(checkRollFloors(['Adds 13 to 23 Physical Damage to Attacks'],input.targets,input)).toBe(true);
});
it('does not quote complete costs with missing Divine prices, estimates disabled, or an unverified fractured numerical floor',()=>{
 const input=finishInput();input.prices={};expect(addRollFinishing(input,route()).expectedCost).toBeNull();
 input.prices={'Divine Orb':{value:1,source:'test',observedAt:Date.now()}};input.allowEstimates=false;expect(addRollFinishing(input,route()).expectedCost).toBeNull();
 input.allowEstimates=true;const fractured=route();fractured.candidate.state.mods=[{mod:input.targets[0].mod,tier:1,fractured:true}];expect(addRollFinishing(input,fractured).expectedCost).toBeNull();
});
it('compares a cheaper T2 high-roll item with T1 using each tier’s finishing cost',()=>{
 const input=finishInput();input.objective='cost';input.targets[0].tier=2;
 input.candidates=[
   {...route().candidate,id:'tier-two',price:1,state:{rarity:'Rare',mods:[{mod:input.targets[0].mod,tier:2}]}},
   {...route().candidate,id:'tier-one',price:10},
 ];
 const result=optimize(input),two=result.routes.find(r=>r.candidate.id==='tier-two')!,one=result.routes.find(r=>r.candidate.id==='tier-one')!;
 expect(two.expectedCost).toBeCloseTo(5.5); // T2: 3/6 × 4/9 = 2/9; 4.5 Divines
 expect(one.expectedCost).toBeCloseTo(10+88/70);
 expect(result.routes[0].candidate.id).toBe('tier-two');
 expect(two.plan?.steps.at(-1)?.probability).toBeCloseTo(2/9);
 expect(two.materials.find(m=>m.name==='Divine Orb')?.perSuccess).toBeCloseTo(4.5);
});
it('does not turn impossible source damage on Massive Mitts into a weaker crafting goal',()=>{
 const v=build.variants.find(v=>v.id==='9')!,item=v.equipment.find(i=>i.name==='Massive Mitts')!;
 const plan=mapBuildEquipment(item,classes.find(c=>c.class==='Gloves'));
 expect(plan.status).toBe('ready');expect(plan.unmatched).toEqual([]);expect(plan.item).toEqual(item);expect(plan.completion?.sanctify?.finalFloors['prefix-adds-to-physical-damage-to-attacks']).toEqual([21,36]);expect(plan.completion?.proof.find(p=>p.stat==='Local Evasion contribution')?.provided).toBe('0');
});
it('requires an existing Vorana prefix instead of adding it to the ordinary crafting pool',()=>{
 const data=classes.find(c=>c.class==='Helmets')!,target={mod:'acquired-prefix-voranas-maximum-rage',tier:1};
 const input={...finishInput(),data,variant:'str_dex',baseName:'Gladiatorial Helm',targets:[target]};
 const base={...route().candidate,baseName:'Gladiatorial Helm',state:{rarity:'Normal' as const,mods:[]}};
 expect(optimizeSequence(input,base)).toBeNull();
 expect(normalMods(data,'str_dex').some(r=>r.id===target.mod)).toBe(false);
 const bought={...base,kind:'partial' as const,price:20,state:{rarity:'Rare' as const,mods:[target]}};
 expect(optimizeSequence(input,bought)?.expectedCost).toBe(20);
});
