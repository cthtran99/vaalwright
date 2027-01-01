import type {PlanInput} from './model';
import type {MarketResult} from './live';
import {marketPricesStale} from './price-age';
export type MarketScope=Pick<PlanInput,'data'|'variant'|'baseName'|'itemLevel'|'targets'|'objective'|'catalystEstimates'|'completion'>&{league:string;accountName?:string};
export async function marketScopeKey(scope:MarketScope){
 // Bump the marker when parser, mapping or market-selection semantics change.
 const text=JSON.stringify([3,scope.data,scope.variant,scope.baseName,scope.itemLevel,scope.targets,scope.objective,scope.catalystEstimates,scope.completion,scope.league,scope.accountName]);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export function validMarket(market:MarketResult|undefined|null,scope:string,now=Date.now()):market is MarketResult{
 if(!market||!market.searchComplete||market.scope!==scope||!(market.observedAt>0)||!market.searchObservedAt||market.searchObservedAt>now||now-market.searchObservedAt>5*60000||marketPricesStale(market,now))return false;
 if(!market.currencyObservedAt||market.currencyObservedAt>now||now-market.currencyObservedAt>35*60000)return false;
 if(Object.values(market.prices).some(p=>p&&(!(p.value>0)||!Number.isFinite(p.value))))return false;
 return [...market.candidates,...market.finished].every(r=>!!r.observedAt&&r.observedAt>0&&r.observedAt<=now&&now-r.observedAt<=5*60000&&Number.isFinite(r.price)&&r.price>0);
}
export class MarketCache {
 private entries=new Map<string,MarketResult>();
 get(scope:string,existing?:MarketResult|null,now=Date.now()){
  const value=validMarket(existing,scope,now)?existing:this.entries.get(scope);
  if(!validMarket(value,scope,now)){this.entries.delete(scope);return;}
  this.entries.delete(scope);this.entries.set(scope,value);return structuredClone(value);
 }
 put(scope:string,market:MarketResult){this.entries.delete(scope);this.entries.set(scope,structuredClone(market));while(this.entries.size>8)this.entries.delete(this.entries.keys().next().value!);}
}
