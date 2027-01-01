import {describe,it,expect,vi} from 'vitest';
import {createSearchPlan,emptyUnion,type MarketQuery} from '../../src/web/crafting/trade-search-plan';
const stat=(id:string)=>({type:'count',value:{min:1},filters:[{id,value:{min:2}}]});
function query(id:string):MarketQuery{return{mode:'partial',label:id,proofGroup:'paired-fractures',body:{query:{status:{option:'securable'},type:'Test base',stats:[stat('fractured.common'),stat(id)],filters:{type_filters:{filters:{rarity:{option:'nonunique'},ilvl:{min:81}}},misc_filters:{filters:{corrupted:{option:'false'},mirrored:{option:'false'},sanctified:{option:'false'},identified:{option:'true'}}},trade_filters:{filters:{collapse:{option:'true'}}}}},sort:{price:'asc'}}};}
const answer=(total=0,result:string[]=[],inexact=false)=>({id:'query',total,result,inexact,observedAt:123});
describe('full-coverage shared trade searches',()=>{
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
