import type {Prices} from './model';

export function tradeQuoteTime(rows:{observedAt?:number}[],checkedAt=Date.now()){
  const times=rows.flatMap(r=>Number.isFinite(r.observedAt)&&r.observedAt!>0?[r.observedAt!]:[]);
  return times.length?Math.min(...times):checkedAt;
}
export function marketPricesStale(market:{observedAt:number;prices:Prices;searchObservedAt?:number}|null,now=Date.now()){
  if(!market)return false;
  if(!Number.isFinite(market.observedAt)||market.observedAt>now||now-market.observedAt>5*60000)return true;
  if(market.searchObservedAt!=null&&(!(market.searchObservedAt>0)||market.searchObservedAt>now||now-market.searchObservedAt>5*60000))return true;
  return Object.values(market.prices).some(q=>!!q&&(!Number.isFinite(q.observedAt)||q.observedAt>now||now-q.observedAt>35*60000));
}
