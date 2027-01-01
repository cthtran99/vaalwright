export interface QuoteReference {id:string;url?:string;observedAt?:number}
// Refresh only selected listings; no new market searches or repeated bulk scan.
export function quoteRefreshBatches(rows:QuoteReference[],now=Date.now(),maxAge=60000){
  const groups=new Map<string,string[]>(),seen=new Set<string>();
  for(const row of rows){
    if(seen.has(row.id)||row.observedAt&&row.observedAt<=now&&now-row.observedAt<=maxAge)continue;
    if(!row.url)continue;
    try{const url=new URL(row.url),query=decodeURIComponent(url.pathname.split('/').at(-1)!);if(!query||!url.pathname.includes('/trade2/search/'))continue;const ids=groups.get(query)??[];ids.push(row.id);groups.set(query,ids);seen.add(row.id);}catch{}
  }
  return [...groups].flatMap(([query,ids])=>Array.from({length:Math.ceil(ids.length/10)},(_,i)=>({query,ids:ids.slice(i*10,i*10+10)})));
}
