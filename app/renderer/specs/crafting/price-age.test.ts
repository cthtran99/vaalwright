import {describe,it,expect} from 'vitest';
import {marketPricesStale,tradeQuoteTime} from '../../src/web/crafting/price-age';
describe('separate item and currency freshness',()=>{
 it('keeps recent item listings usable with older valid currency quotes, and still expires either source correctly',()=>{
  const now=1800000000000,currency={value:1,source:'Synthetic freshness regression',observedAt:now-10*60000},market={observedAt:tradeQuoteTime([{observedAt:now-2*60000},{observedAt:now-60000}],now),prices:{'Divine Orb':currency}};
  expect(market.observedAt).toBe(now-2*60000);expect(marketPricesStale(market,now)).toBe(false);expect(currency.observedAt).toBe(now-10*60000);
  expect(marketPricesStale({...market,observedAt:now-6*60000},now)).toBe(true);
  expect(marketPricesStale({...market,prices:{'Divine Orb':{...currency,observedAt:now-36*60000}}},now)).toBe(true);
  expect(marketPricesStale({...market,prices:{'Divine Orb':{...currency,observedAt:now+1000}}},now)).toBe(true);
  expect(tradeQuoteTime([],now)).toBe(now);
 });
});
