import {describe,it,expect} from 'vitest';
import {quoteRefreshBatches} from '../../src/web/crafting/quote-refresh';
const row=(id:string,query='one',observedAt=1)=>({id,url:'https://www.pathofexile.com/trade2/search/poe2/League/'+query+'#'+id,observedAt});
describe('selected price refresh batches',()=>{
 it('does not requery recent real quotes',()=>{expect(quoteRefreshBatches([row('a','one',90000)],100000)).toEqual([]);expect(quoteRefreshBatches([row('a','one',70000)],100000,15000)).toHaveLength(1);});
 it('groups old listings by their original search without a new search call',()=>{expect(quoteRefreshBatches([row('a'),row('b'),row('c','two')],100000)).toEqual([{query:'one',ids:['a','b']},{query:'two',ids:['c']}]);});
 it('fetches at most ten listing IDs in a request',()=>{const batches=quoteRefreshBatches(Array.from({length:21},(_,i)=>row(String(i))),100000);expect(batches.map(b=>b.ids.length)).toEqual([10,10,1]);});
 it('deduplicates the same listing from overlapping comparisons',()=>{expect(quoteRefreshBatches([row('a'),row('a','two')],100000)).toHaveLength(1);});
 it('does not invent a listing URL for manual or malformed sources',()=>{expect(quoteRefreshBatches([{id:'manual'}, {...row('bad'),url:'invalid'}],100000)).toEqual([]);});
 it('rechecks missing and future timestamps and decodes search IDs safely',()=>{expect(quoteRefreshBatches([{...row('a','a%2Fb'),observedAt:undefined},row('b','two',200000)],100000)).toEqual([{query:'a/b',ids:['a']},{query:'two',ids:['b']}]);});
});
