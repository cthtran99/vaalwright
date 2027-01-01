import {it,expect,vi} from 'vitest';
import {ComparisonCache} from '../../src/web/crafting/comparison-cache';
import type {PlanInput,PlanResult} from '../../src/web/crafting/model';
function fixture(){const now=Date.now(),candidate={id:'a',label:'a',kind:'scratch',price:1,itemLevel:82,state:{rarity:'Normal',mods:[]},observedAt:now,url:'original'};const input={data:{class:'Test'},variant:'all',baseName:'Base',itemLevel:82,targets:[{mod:'life',tier:1}],objective:'safe',allowEstimates:true,budget:100,trials:100,seed:1,candidates:[candidate,{...candidate,id:'b',label:'Other supported input',kind:'partial'}],prices:{currency:{value:1,source:'Original',observedAt:now}}} as unknown as PlanInput,result={routes:[{candidate,expectedCost:10,probability:0.5,probabilityMethod:'weighted-enumeration',successWithinBudget:null,p50Cost:null,p90Cost:null,materials:[{name:'currency',perSuccess:18,perAttempt:9}]}],rejected:[{route:'Other supported input',kind:'partial',reason:'No verified finish'}],coverage:[],complete:false} as unknown as PlanResult;return{input,result};}
it('reuses the entire evaluated comparison, rebinding only current quote metadata',()=>{
 const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,result);const newer=structuredClone(input);newer.candidates[0].url='current';newer.candidates[0].observedAt=Date.now();newer.prices.currency!.observedAt=Date.now();newer.budget=200;newer.trials=5000;newer.seed=99;
 const hit=cache.get(newer)!;expect(hit.routes).toHaveLength(1);expect(hit.rejected).toEqual(result.rejected);expect(hit.routes[0].candidate).toEqual(newer.candidates[0]);expect(hit.routes[0].materials).toEqual(result.routes[0].materials);hit.routes[0].expectedCost=999;expect(cache.get(newer)!.routes[0].expectedCost).toBe(10);
});
it('invalidates changes to targets, item state, prices, data and protection',()=>{
 const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,result);
 for(const mutate of [(i:PlanInput)=>{i.targets[0].tier=2;},(i:PlanInput)=>{i.candidates[0].price=2;},(i:PlanInput)=>{i.candidates[0].state.mods=[{mod:'life',tier:1,fractured:true,values:[5]}];},(i:PlanInput)=>{i.prices.currency!.value=2;},(i:PlanInput)=>{i.allowEstimates=false;},(i:PlanInput)=>{i.objective='guaranteed';},(i:PlanInput)=>{i.data.class='Other';},(i:PlanInput)=>{i.budget=-1;},(i:PlanInput)=>{i.trials=1;}]){const changed=structuredClone(input);mutate(changed);expect(cache.get(changed)).toBeUndefined();}
});
it('never reuses stale or future quotes, partial output, or seeded simulations',()=>{
 const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,result);const stale=structuredClone(input);stale.candidates[0].observedAt=Date.now()-300001;expect(cache.get(stale)).toBeUndefined();stale.candidates[0].observedAt=Date.now()+1;expect(cache.get(stale)).toBeUndefined();const simulated={...input,objective:'cost' as const};cache.put(simulated,result);expect(cache.get(simulated)).toBeUndefined();
 const partial={...result,routes:[{...result.routes[0],expectedCost:null}]};const empty=new ComparisonCache();empty.put(input,partial);expect(empty.get(input)).toBeUndefined();
});
it('expires its own stored calculation without renewing price timestamps',()=>{
 vi.useFakeTimers();try{const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,result);vi.advanceTimersByTime(300001);expect(cache.get(input)).toBeUndefined();}finally{vi.useRealTimers();}
});
it('refuses a result that did not evaluate every starting item',()=>{
 const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,{...result,rejected:[]});expect(cache.get(input)).toBeUndefined();
});
it('restores a complete comparison after restart without renewing its calculation or quote times',()=>{
 const {input,result}=fixture(),cache=new ComparisonCache();cache.put(input,result);const records=cache.records(),restored=new ComparisonCache();restored.restore(JSON.parse(JSON.stringify({entries:records})).entries);expect(restored.get(input)).toEqual(result);expect(restored.records()[0].at).toBe(records[0].at);expect(restored.get(input)!.routes[0].candidate.observedAt).toBe(input.candidates[0].observedAt);
 const bad=structuredClone(records);bad[0].result.rejected=[];const incomplete=new ComparisonCache();incomplete.restore(bad);expect(incomplete.get(input)).toBeUndefined();
});
