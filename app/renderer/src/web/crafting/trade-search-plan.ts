import type {Target} from './model';
import type {makeQuery} from './trade-search';
import type {SearchResult} from '../price-check/trade/pathofexile-trade';
import {isTradeRequestError} from '../price-check/trade/trade-error';

export interface MarketQuery {mode:'finished'|'partial'|'scratch';label:string;sourceLabel?:string;body:ReturnType<typeof makeQuery>;required?:Target[];fractured?:Target;fracturedTargets?:Target[];proofGroup?:'finished'|'near-finish'|'paired-fractures'}
type Body=MarketQuery['body'];
// Partition an AND of OR groups into an exact union of smaller requests. Every
// branch keeps every required stat, numeric bound, base/status filter and sort.
// Finished-item callers fetch the original sample size from EACH branch; their
// union therefore contains the original union's cheapest sample, not a truncated
// mixture of independently ranked lists.
export function partitionExactQuery(body:Body,budget=2048):Body[]{
 if(!Number.isFinite(budget)||budget<1||body.query.stats.some(g=>g.type!=='count'||g.value?.min!==1||'max' in g.value||!g.filters.length))return[body];
 const combinations=body.query.stats.reduce((n,g)=>n*g.filters.length,1);if(combinations<=budget)return[body];
 let index=-1;for(let i=0;i<body.query.stats.length;i++)if(body.query.stats[i].filters.length>1&&(index<0||body.query.stats[i].filters.length>body.query.stats[index].filters.length))index=i;
 if(index<0)return[body];
 const group=body.query.stats[index],width=Math.max(1,Math.floor(budget/(combinations/group.filters.length))),result:Body[]=[];
 for(let i=0;i<group.filters.length;i+=width){const stats=body.query.stats.map((g,j)=>j===index?{...g,filters:g.filters.slice(i,i+width)}:g);result.push(...partitionExactQuery({...body,query:{...body.query,stats}},budget));}
 return result;
}
export function expandExactQueries(queries:MarketQuery[]):MarketQuery[]{
 return queries.flatMap(query=>{const parts=partitionExactQuery(query.body);return parts.length===1?[query]:parts.map((body,i)=>({...query,body,sourceLabel:query.sourceLabel??query.label,label:`${query.label} ${i+1}/${parts.length}`}));});
}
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
// A complete zero-result superset also proves every child empty. It is used
// only for availability: a nonempty, inexact, failed or malformed response
// always falls back to every original fully constrained pricing request.
export function emptyProof(queries:MarketQuery[]):Body|undefined{
 if(queries.length<2)return;
 const exact=emptyUnion(queries),affordable=(body:Body)=>body.query.stats.reduce((n,g)=>n*g.filters.length,1)<=2048&&body.query.stats.reduce((n,g)=>n+g.filters.length,0)<=30;
 if(exact&&affordable(exact))return exact;
 const base=queries[0].body,rest={...base,query:{...base.query,stats:[]}};
 if(queries.some(q=>key({...q.body,query:{...q.body.query,stats:[]}})!==key(rest)))return;
 const common=base.query.stats.filter(g=>g.type==='count'&&g.value?.min===1&&!('max' in g.value)&&g.filters.length&&queries.every(q=>q.body.query.stats.some(row=>key(row)===key(g))));
 const stats:Body['query']['stats']=[];let combinations=1,count=0;
 for(const group of common){if(combinations*group.filters.length>2048||count+group.filters.length>30)continue;stats.push(group);combinations*=group.filters.length;count+=group.filters.length;}
 if(!stats.length)return;
 return{...base,query:{...base.query,stats}};
}
export function createSearchPlan(queries:MarketQuery[],fetcher:(body:Body)=>Promise<SearchResult>,active:()=>void=()=>{}){
 const memo=new Map<string,Promise<SearchResult>>(),plans=new Map<MarketQuery,{body:Body;proof?:Promise<SearchResult|undefined>}>();
 const once=(body:Body)=>{active();const id=key(body);let found=memo.get(id);if(!found){found=fetcher(body);memo.set(id,found);}return found;};
 for(const group of ['finished','near-finish','paired-fractures'] as const){
  const members=queries.filter(q=>q.proofGroup===group);
  // Small finished splits are cheaper to run directly. A nonempty probe adds
  // a request and can push an otherwise short comparison into a quota wait.
  if(group==='finished'&&members.length<4)continue;
  const body=emptyProof(members);if(!body)continue;
  const plan={body};for(const q of members)plans.set(q,plan);
 }
 return{async search(query:MarketQuery):Promise<{result:SearchResult;combined:boolean}>{
  active();const plan=plans.get(query);
  if(plan){
   plan.proof??=once(plan.body).then(result=>!result.inexact&&result.total===0&&Array.isArray(result.result)&&result.result.length===0?result:undefined).catch(error=>{active();if(isTradeRequestError(error))throw error;return undefined;});
   const proof=await plan.proof;active();if(proof)return{result:proof,combined:true};
  }
  const result=await once(query.body);active();return{result,combined:false};
 }};
}
