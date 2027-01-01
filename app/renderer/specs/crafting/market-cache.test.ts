import {it,expect} from 'vitest';
import {MarketCache,marketScopeKey,validMarket,type MarketScope} from '../../src/web/crafting/market-cache';
import type {MarketResult} from '../../src/web/crafting/live';
const now=10_000_000;
const market=(scope='scope'):MarketResult=>({scope,searchComplete:true,searchObservedAt:now-1000,candidates:[{id:'a',label:'a',kind:'scratch',price:2,itemLevel:82,state:{rarity:'Normal',mods:[]},observedAt:now-1000}],finished:[],prices:{'Divine Orb':{value:1,source:'Original quote',observedAt:now-5000}},observedAt:now-1000,currencyObservedAt:now-5000,league:'League',warnings:[],links:[]});
it('reuses all candidates and original timestamps without mutating saved quotes',()=>{
 const cache=new MarketCache(),original=market();cache.put('scope',original);const hit=cache.get('scope',undefined,now)!;expect(hit).toEqual(original);hit.candidates[0].price=99;expect(cache.get('scope',undefined,now)).toEqual(original);
});
it('rejects expired, future and unverified quotes and different search scopes',()=>{
 for(const mutate of [(m:MarketResult)=>{m.observedAt=now-300001;},(m:MarketResult)=>{m.candidates[0].observedAt=now+1;},(m:MarketResult)=>{delete m.candidates[0].observedAt;},(m:MarketResult)=>{m.prices['Divine Orb']!.observedAt=now-35*60000-1;},(m:MarketResult)=>{m.currencyObservedAt=now+1;},(m:MarketResult)=>{m.candidates[0].price=NaN;}]){const value=market();mutate(value);expect(validMarket(value,'scope',now)).toBe(false);}
 expect(validMarket(market(),'other',now)).toBe(false);const legacy=market();delete legacy.scope;expect(validMarket(legacy,'scope',now)).toBe(false);
});
it('can reuse a valid saved snapshot, with no renewed observed-at timestamp',()=>{
 const cache=new MarketCache(),snapshot=market();expect(cache.get('scope',snapshot,now+120000)).toEqual(snapshot);expect(cache.get('scope',snapshot,now+300000)).toBeUndefined();
});
it('invalidates search identity for leagues, account, targets, data and protection settings',async()=>{
 const scope={data:{class:'Test',mods:[]},variant:'all',baseName:'Base',itemLevel:82,targets:[{mod:'life',tier:1}],objective:'safe',league:'League',accountName:'account',completion:undefined,catalystEstimates:false} as unknown as MarketScope,key=await marketScopeKey(scope);
 for(const changed of [{...scope,league:'Other'},{...scope,accountName:'Other'},{...scope,targets:[{mod:'life',tier:2}]},{...scope,objective:'cost' as const},{...scope,data:{...scope.data,mods:[{id:'changed'}] as any}},{...scope,catalystEstimates:true}])expect(await marketScopeKey(changed)).not.toBe(key);
 expect(await marketScopeKey(structuredClone(scope))).toBe(key);
});
it('does not reuse a market scan with a failed or unfinished search',()=>{
 const value=market();value.searchComplete=false;expect(validMarket(value,'scope',now)).toBe(false);delete value.searchComplete;expect(validMarket(value,'scope',now)).toBe(false);
});
it('does not renew an old scan when selected item quotes are refreshed',()=>{
 const value=market();value.observedAt=now-100;value.candidates[0].observedAt=now-100;value.searchObservedAt=now-300001;expect(validMarket(value,'scope',now)).toBe(false);
});
