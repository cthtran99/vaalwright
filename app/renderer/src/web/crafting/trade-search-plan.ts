import type {Target} from './model';
import type {makeQuery} from './trade-search';
import type {SearchResult} from '../price-check/trade/pathofexile-trade';

export interface MarketQuery {mode:'finished'|'partial'|'scratch';label:string;body:ReturnType<typeof makeQuery>;required?:Target[];fractured?:Target;fracturedTargets?:Target[];proofGroup?:'near-finish'|'paired-fractures'}
type Body=MarketQuery['body'];
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
const key=(value:unknown)=>JSON.stringify(canonical(value));
// Prove an OR-union of conjunctions without weakening any child predicate.
// Only one differing count>=1 group per child is accepted. All status, base,
// level, rarity, corruption, sort and other stat groups must remain identical.
export function emptyUnion(queries:MarketQuery[]):Body|undefined{
 if(queries.length<2)return;
 const base=queries[0].body,{stats,...rest}=base.query;
 if(!stats.length||queries.some(q=>key({...q.body,query:{...q.body.query,stats:[]}})!==key({...base,query:{...rest,stats:[]}})))return;
 const common=stats.filter(g=>queries.every(q=>q.body.query.stats.some(row=>key(row)===key(g))));
 if(!common.length)return;
 const different=queries.map(q=>q.body.query.stats.filter(g=>!common.some(row=>key(row)===key(g))));
 if(different.some(groups=>groups.length!==1))return;
 const groups=different.map(g=>g[0]);
 if(groups.some(g=>g.type!=='count'||g.value?.min!==1||'max' in g.value||!g.filters.length||g.filters.some(f=>!f.id)))return;
 const filters=[...new Map(groups.flatMap(g=>g.filters).map(f=>[key(f),f])).values()];
 if(common.reduce((n,g)=>n+g.filters.length,0)+filters.length>30)return;
 return{...base,query:{...rest,stats:[...common,{type:'count',value:{min:1},filters}]}};
}
export function createSearchPlan(queries:MarketQuery[],fetcher:(body:Body)=>Promise<SearchResult>,active:()=>void=()=>{}){
 const memo=new Map<string,Promise<SearchResult>>(),plans=new Map<MarketQuery,{body:Body;proof?:Promise<SearchResult|undefined>}>();
 const once=(body:Body)=>{active();const id=key(body);let found=memo.get(id);if(!found){found=fetcher(body);memo.set(id,found);}return found;};
 for(const group of ['near-finish','paired-fractures'] as const){
  const members=queries.filter(q=>q.proofGroup===group),body=emptyUnion(members);if(!body)continue;
  const plan={body};for(const q of members)plans.set(q,plan);
 }
 return{async search(query:MarketQuery):Promise<{result:SearchResult;combined:boolean}>{
  active();const plan=plans.get(query);
  if(plan){
   plan.proof??=once(plan.body).then(result=>!result.inexact&&result.total===0&&Array.isArray(result.result)&&result.result.length===0?result:undefined).catch(()=>{active();return undefined;});
   const proof=await plan.proof;active();if(proof)return{result:proof,combined:true};
  }
  const result=await once(query.body);active();return{result,combined:false};
 }};
}
