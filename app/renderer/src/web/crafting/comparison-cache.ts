import type {PlanInput,PlanResult} from './model';
export interface ComparisonRecord {key:string;at:number;result:PlanResult}
function completeResult(input:PlanInput,result:PlanResult){return!!result&&Array.isArray(result.routes)&&Array.isArray(result.rejected)&&result.routes.length>0&&result.routes.length+result.rejected.length===input.candidates.length&&new Set(result.routes.map(r=>r.candidate?.id)).size===result.routes.length&&!result.unranked&&result.routes.every(r=>input.candidates.some(c=>c.id===r.candidate?.id)&&r.probabilityMethod==='weighted-enumeration'&&r.expectedCost!=null&&Number.isFinite(r.expectedCost)&&Number.isFinite(r.probability)&&r.probability>0&&r.probability<=1+1e-12&&r.successWithinBudget==null&&r.p50Cost==null&&r.p90Cost==null);}
function signature(input:PlanInput){
 const exact=input.objective==='safe'||input.objective==='guaranteed'||input.targets.some(t=>t.rollFloor)||!!input.completion;
 if(!exact||!Number.isFinite(input.budget)||input.budget<0||!Number.isInteger(input.trials)||input.trials<100||input.trials>100000)return;
 const now=Date.now();
 if(!input.prices||Object.values(input.prices).some(p=>p&&(!(p.value>0)||!Number.isFinite(p.value)||!Number.isFinite(p.observedAt)||p.observedAt>now||now-p.observedAt>35*60000)))return;
 if(input.candidates.some(c=>c.observedAt!=null&&(!Number.isFinite(c.observedAt)||c.observedAt>now||now-c.observedAt>5*60000)))return;
 // Exact acquisition cost/odds do not depend on a spending budget, trial count
 // or random seed. Those controls are validated above; budget UI is derived
 // separately. Only priced exact results with null budget percentiles are kept.
 const {candidates,prices,budget,trials,seed,...math}=input;
 return JSON.stringify([2,math,candidates.map(({observedAt,url,...c})=>c),Object.entries(prices).map(([name,p])=>[name,p?.value])]);
}
export class ComparisonCache {
 private entries=new Map<string,{at:number;result:PlanResult}>();
 constructor(private save?:(records:ComparisonRecord[])=>void){}
 records(){let records=[...this.entries].filter(([,e])=>Date.now()>=e.at&&Date.now()-e.at<=5*60000).map(([key,e])=>({key,...e}));while(records.length&&new TextEncoder().encode(JSON.stringify(records)).byteLength>3*1024*1024)records.shift();return structuredClone(records);}
 restore(value:unknown){if(!Array.isArray(value))return;for(const record of value.slice(-3)){if(!record||typeof record.key!=='string'||record.key.length>1024*1024||!Number.isFinite(record.at)||record.at>Date.now()||Date.now()-record.at>5*60000||!record.result||!Array.isArray(record.result.routes)||!Array.isArray(record.result.rejected))continue;this.entries.set(record.key,{at:record.at,result:structuredClone(record.result)});}while(this.entries.size>3)this.entries.delete(this.entries.keys().next().value!);}
 get(input:PlanInput){
  const key=signature(input);if(!key)return;const entry=this.entries.get(key);if(!entry)return;
  if(Date.now()<entry.at||Date.now()-entry.at>5*60000||!completeResult(input,entry.result)){this.entries.delete(key);return;}
  this.entries.delete(key);this.entries.set(key,entry);
  const result=structuredClone(entry.result),current=new Map(input.candidates.map(c=>[c.id,c]));
  for(const route of result.routes)route.candidate=structuredClone(current.get(route.candidate.id)!);
  return result;
 }
 put(input:PlanInput,result:PlanResult){
  const key=signature(input);if(!key||!completeResult(input,result))return;
  this.entries.delete(key);this.entries.set(key,{at:Date.now(),result:structuredClone(result)});while(this.entries.size>3)this.entries.delete(this.entries.keys().next().value!);this.save?.(this.records());
 }
}
export const comparisonCache=new ComparisonCache(records=>{void fetch('/workbench/comparison-cache',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1,entries:records})}).catch(()=>{});});
let ready:Promise<void>|undefined;
export function prepareComparisonCache(){return ready??=fetch('/workbench/comparison-cache',{signal:AbortSignal.timeout(2000)}).then(r=>r.ok?r.json():undefined).then(value=>{if(value?.version===1)comparisonCache.restore(value.entries);}).catch(()=>{});}
