import {beforeEach,it,expect,vi} from 'vitest';
import {effectScope} from 'vue';
const calls=vi.hoisted(()=>({list:vi.fn(),fetch:vi.fn()}));
vi.mock('@/web/Config',()=>({AppConfig:()=>({accountName:'test'})}));
vi.mock('@/web/price-check/trade/pathofexile-trade',()=>({createTradeRequest:()=>({query:{}}),requestTradeResultList:calls.list,requestResults:calls.fetch}));
import {useTradeApi} from '../../src/web/price-check/trade/trade-api';
beforeEach(()=>{calls.list.mockReset();calls.fetch.mockReset();});
const filters={trade:{league:'test'}} as any;
it('cancels an obsolete item search and keeps the newer item result and error state',async()=>{
 const scope=effectScope(),api=scope.run(()=>useTradeApi())!;let firstSignal:AbortSignal|undefined;
 calls.list.mockImplementationOnce((_b,_l,signal:AbortSignal)=>new Promise((_r,j)=>{firstSignal=signal;signal.addEventListener('abort',()=>j(new DOMException('Cancelled','AbortError')));})).mockResolvedValueOnce({id:'new-search',result:['new-item']});calls.fetch.mockResolvedValue([{id:'new-item',accountName:'seller',priceCurrency:'divine',priceAmount:1}]);
 const old=api.search(filters,[],{} as any);await Promise.resolve();const latest=api.search(filters,[],{} as any);await Promise.all([old,latest]);expect(firstSignal!.aborted).toBe(true);expect(api.searchResult.value!.id).toBe('new-search');expect(api.groupedResults.value[0].id).toBe('new-item');expect(api.error.value).toBeNull();scope.stop();
});
it('aborts pending listing fetches when the price-check panel is disposed',async()=>{
 const scope=effectScope(),api=scope.run(()=>useTradeApi())!;const signals:AbortSignal[]=[];calls.list.mockResolvedValue({id:'old',result:['item']});calls.fetch.mockImplementation((_q,_ids,options)=>new Promise((_r,j)=>{signals.push(options.signal);options.signal.addEventListener('abort',()=>j(new DOMException('Cancelled','AbortError')));}));
 const pending=api.search(filters,[],{} as any);for(let n=0;n<5;n++)await Promise.resolve();scope.stop();await pending;expect(signals).toHaveLength(1);expect(signals[0].aborted).toBe(true);expect(api.error.value).toBeNull();
});
