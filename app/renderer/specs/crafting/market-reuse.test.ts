import {it,expect,vi} from 'vitest';
const calls=vi.hoisted(()=>({economy:vi.fn(),proxy:vi.fn(),search:vi.fn(),results:vi.fn()}));
vi.mock('@/web/Config',()=>({AppConfig:()=>({accountName:'test'}),poeWebApi:()=> 'www.pathofexile.com'}));
vi.mock('@/web/background/Prices',()=>({usePoeninja:calls.economy}));
vi.mock('@/web/background/IPC',()=>({Host:{proxy:calls.proxy}}));
vi.mock('@/web/price-check/trade/pathofexile-trade',()=>({requestTradeResultList:calls.search,requestResults:calls.results,createTradeRequest:vi.fn()}));
vi.mock('@/web/price-check/filters/create-item-filters',()=>({createFilters:vi.fn()}));
vi.mock('@/web/price-check/filters/create-stat-filters',()=>({createExactStatFilters:vi.fn()}));
vi.mock('@/web/price-check/trends/getDetailsId',()=>({getCurrencyDetailsId:vi.fn()}));
import {loadMarket,type MarketResult} from '../../src/web/crafting/live';
import {marketScopeKey} from '../../src/web/crafting/market-cache';
it('uses a valid complete saved market without sending any pricing requests or renewing timestamps',async()=>{
 const args={data:{class:'Test',mods:[],bases:[],essences:[],code:'Test',pages:[]},variant:'all',baseName:'Base',itemLevel:82,targets:[],objective:'safe' as const,league:'League',signal:new AbortController().signal,progress:vi.fn(),prepare:vi.fn()},scope=await marketScopeKey({...args,accountName:'test'}),now=Date.now(),cached:MarketResult={scope,searchComplete:true,searchObservedAt:now-1000,candidates:[{id:'a',label:'a',kind:'scratch',price:1,itemLevel:82,state:{rarity:'Normal',mods:[]},observedAt:now-1000}],finished:[],prices:{currency:{value:1,source:'Actual snapshot',observedAt:now-2000}},observedAt:now-1000,currencyObservedAt:now-2000,league:'League',warnings:[],links:[]};
 const network=vi.fn(()=>Promise.reject(new Error('Expected fresh lookup')));vi.stubGlobal('fetch',network);
 try{const result=await loadMarket({...args,cached});expect(result).toEqual(cached);expect(args.prepare).toHaveBeenCalledWith(cached.candidates,cached.prices);expect(network).not.toHaveBeenCalled();for(const call of Object.values(calls))expect(call).not.toHaveBeenCalled();await expect(loadMarket({...args,cached,forceRefresh:true})).rejects.toThrow('Expected fresh lookup');expect(network).toHaveBeenCalledTimes(1);}finally{vi.unstubAllGlobals();}
});
