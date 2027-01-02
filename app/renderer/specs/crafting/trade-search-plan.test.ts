import {describe,it,expect,vi} from 'vitest';
import {createSearchPlan,emptyUnion,emptyProof,expandExactQueries,partitionExactQuery,type MarketQuery} from '../../src/web/crafting/trade-search-plan';
import {TradeRequestError} from '../../src/web/price-check/trade/trade-error';
const stat=(id:string)=>({type:'count',value:{min:1},filters:[{id,value:{min:2}}]});
function query(id:string):MarketQuery{return{mode:'partial',label:id,proofGroup:'paired-fractures',body:{query:{status:{option:'securable'},type:'Test base',stats:[stat('fractured.common'),stat(id)],filters:{type_filters:{filters:{rarity:{option:'nonunique'},ilvl:{min:81}}},misc_filters:{filters:{corrupted:{option:'false'},mirrored:{option:'false'},sanctified:{option:'false'},identified:{option:'true'}}},trade_filters:{filters:{collapse:{option:'true'}}}}},sort:{price:'asc'}}};}
const answer=(total=0,result:string[]=[],inexact=false)=>({id:'query',total,result,inexact,observedAt:123});
describe('full-coverage shared trade searches',()=>{
 it('stops availability proofs immediately on a throttle without fallback pricing calls',async()=>{
  const error=new TradeRequestError({code:3,message:'Rate limit exceeded'},new Response('{}',{status:429,headers:{'x-vaalwright-cooldown-until':String(Date.now()+60000)}})),queries=[query('life'),query('armour')],fetcher=vi.fn().mockRejectedValue(error),plan=createSearchPlan(queries,fetcher);
  await expect(plan.search(queries[0])).rejects.toBe(error);expect(fetcher).toHaveBeenCalledTimes(1);expect(error.message).toContain('Trade is cooling down.');
 });
 it('partitions preparation searches while preserving their eligibility and sample metadata',()=>{
  const original=query('a');original.label='Required modifier before fracturing';original.required=[{mod:'life',tier:1}];original.fracturedTargets=[{mod:'life',tier:1}];original.body.query.stats=Array.from({length:6},(_,i)=>({type:'count',value:{min:1},filters:Array.from({length:4},(_,j)=>({id:i+':'+j,value:{min:i+1}}))}));
  const parts=expandExactQueries([original]);expect(parts).toHaveLength(2);
  for(const part of parts){expect(part.mode).toBe('partial');expect(part.required).toEqual(original.required);expect(part.fracturedTargets).toEqual(original.fracturedTargets);expect(part.sourceLabel).toBe(original.label);expect(part.proofGroup).toBe(original.proofGroup);expect(part.body.query.stats).toHaveLength(6);expect(part.body.query.stats.reduce((n,g)=>n*g.filters.length,1)).toBeLessThanOrEqual(2048);}
 });
 it('uses only a complete empty superset to suppress expensive finished branches',async()=>{
  const original=query('a');original.mode='finished';original.proofGroup='finished';original.body.query.stats=Array.from({length:6},(_,i)=>({type:'count',value:{min:1},filters:Array.from({length:5},(_,j)=>({id:i+':'+j,value:{min:i+1}}))}));
  const parts=expandExactQueries([original]),proof=emptyProof(parts)!;expect(proof.query.stats.length).toBeGreaterThan(0);expect(proof.query.stats.length).toBeLessThan(original.body.query.stats.length);expect(proof.query.stats.reduce((n,g)=>n*g.filters.length,1)).toBeLessThanOrEqual(2048);
  const fetcher=vi.fn(async(_body:MarketQuery['body'])=>answer()),plan=createSearchPlan(parts,fetcher);for(const part of parts)expect((await plan.search(part)).combined).toBe(true);expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0][0]).toEqual(proof);
  const nonempty=vi.fn().mockResolvedValueOnce(answer(1,['superset-only'])).mockResolvedValue(answer()),fallback=createSearchPlan(parts,nonempty);for(const part of parts)expect((await fallback.search(part)).combined).toBe(false);expect(nonempty.mock.calls.slice(1).map(c=>c[0])).toEqual(parts.map(p=>p.body));
 });
 it('does not prove across different mutability restrictions',()=>{
  const a=query('a'),b=query('b');b.body.query.filters.misc_filters.filters.corrupted!.option='true';expect(emptyProof([a,b])).toBeUndefined();
 });
 it('runs small finished splits directly without an extra availability request',async()=>{
  const a=query('a'),b=query('b');a.mode=b.mode='finished';a.proofGroup=b.proofGroup='finished';const fetcher=vi.fn(async()=>answer()),plan=createSearchPlan([a,b],fetcher);for(const q of [a,b])expect((await plan.search(q)).combined).toBe(false);expect(fetcher).toHaveBeenCalledTimes(2);
 });
 it('partitions complex finished predicates exactly while retaining the cheapest union sample',()=>{
  const body=query('unused').body;body.query.stats=Array.from({length:4},(_,i)=>({type:'count',value:{min:1},filters:['a','b'].map(source=>({id:i+source,value:{min:i+2}}))}));
  const parts=partitionExactQuery(body,4);expect(parts).toHaveLength(4);for(const p of parts){expect({...p,query:{...p.query,stats:[]}}).toEqual({...body,query:{...body.query,stats:[]}});expect(p.query.stats).toHaveLength(4);expect(p.query.stats.reduce((n,g)=>n*g.filters.length,1)).toBeLessThanOrEqual(4);for(let i=0;i<4;i++)expect(p.query.stats[i].filters.every(f=>f.value.min===i+2)).toBe(true);}
  const ids=body.query.stats.flatMap(g=>g.filters.map(f=>f.id)),matches=(q:typeof body,held:Set<string>)=>q.query.stats.every(g=>g.filters.some(f=>held.has(f.id))),items:{id:number;price:number;held:Set<string>}[]=[];
  for(let bits=0;bits<256;bits++){const held=new Set(ids.filter((_,i)=>bits&(1<<i)));expect(parts.some(p=>matches(p,held))).toBe(matches(body,held));items.push({id:bits,price:256-bits,held});}
  const byPrice=(a:typeof items[number],b:typeof items[number])=>a.price-b.price,original=items.filter(i=>matches(body,i.held)).sort(byPrice).slice(0,10),merged=new Set(parts.flatMap(p=>items.filter(i=>matches(p,i.held)).sort(byPrice).slice(0,10).map(i=>i.id)));
  expect(original.every(i=>merged.has(i.id))).toBe(true);
 });
 it('does not partition count predicates whose meaning would change',()=>{
  const body=query('a').body;body.query.stats[0].value.min=2;expect(partitionExactQuery(body,1)).toEqual([body]);
 });
 it('constructs the exact union of child predicates without changing base, level, status or sorting',()=>{
  const a=query('fractured.life'),b=query('fractured.armour'),union=emptyUnion([a,b])!;expect(union).toBeDefined();expect({...union,query:{...union.query,stats:[]}}).toEqual({...a.body,query:{...a.body.query,stats:[]}});
  for(const common of [false,true])for(const life of [false,true])for(const armour of [false,true]){
   const values=new Set([...(common?['fractured.common']:[]),...(life?['fractured.life']:[]),...(armour?['fractured.armour']:[])]),matches=(q:MarketQuery['body'])=>q.query.stats.every(g=>g.filters.some(f=>values.has(f.id)));
   expect(matches(union)).toBe(matches(a.body)||matches(b.body));
  }
 });
 it('replaces all child lookups only after a complete zero-result union, preserving its original time',async()=>{
  const queries=[query('life'),query('armour'),query('chaos'),query('elemental')],fetcher=vi.fn(async()=>answer()),plan=createSearchPlan(queries,fetcher);
  for(const q of queries)expect(await plan.search(q)).toEqual({result:answer(),combined:true});expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it.each([answer(3,['a','b','c']),answer(50,['a']),answer(0,[],true),answer(0,['unexpected'])])('falls back to every original query for a nonempty, truncated or ambiguous result',async result=>{
  const queries=[query('life'),query('armour')],fetcher=vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce(answer(1,['life-item'])).mockResolvedValueOnce(answer(1,['armour-item'])),plan=createSearchPlan(queries,fetcher);
  expect((await plan.search(queries[0])).result.result).toEqual(['life-item']);expect((await plan.search(queries[1])).result.result).toEqual(['armour-item']);expect(fetcher).toHaveBeenCalledTimes(3);expect(fetcher.mock.calls.slice(1).map(c=>c[0])).toEqual(queries.map(q=>q.body));
 });
 it('combines exactly duplicated queries without losing separate local eligibility checks',async()=>{
  const a=query('life'),b={...a,label:'Different purpose'},fetcher=vi.fn(async()=>answer(1,['a'])),plan=createSearchPlan([a,b],fetcher);expect((await plan.search(a)).result.result).toEqual(['a']);expect((await plan.search(b)).result.result).toEqual(['a']);expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('does not combine different rarity filters, different item levels, or unsafe stat groups',()=>{
  const a=query('life'),b=query('armour');b.body.query.filters.type_filters.filters.ilvl.min=82;expect(emptyUnion([a,b])).toBeUndefined();b.body.query.filters.type_filters.filters.ilvl.min=81;b.body.query.stats[1].value.min=2;expect(emptyUnion([a,b])).toBeUndefined();
 });
 it('retains every original query if the optional shared lookup fails',async()=>{
  const queries=[query('life'),query('armour')],fetcher=vi.fn().mockRejectedValueOnce(new Error('Provider unavailable')).mockResolvedValue(answer()),plan=createSearchPlan(queries,fetcher);for(const q of queries)expect((await plan.search(q)).combined).toBe(false);expect(fetcher).toHaveBeenCalledTimes(3);
 });
 it('stops before fallback requests after cancellation',async()=>{
  let stopped=false;const queries=[query('life'),query('armour')],fetcher=vi.fn(async()=>{stopped=true;return answer(2,['a']);}),plan=createSearchPlan(queries,fetcher,()=>{if(stopped)throw new DOMException('Cancelled','AbortError');});await expect(plan.search(queries[0])).rejects.toMatchObject({name:'AbortError'});expect(fetcher).toHaveBeenCalledTimes(1);
 });
});
