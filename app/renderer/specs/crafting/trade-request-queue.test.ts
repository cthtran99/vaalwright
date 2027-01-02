import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {TradeRequestQueue,tradeCooldown,type TradeReply} from '../../../shared/trade-request-queue';
const reply=(status=200,headers:TradeReply['headers']={},text='{}'):TradeReply=>({status,headers,body:new TextEncoder().encode(text)});
const ticks=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
describe('shared desktop trade request queue',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('serializes requests from different windows with a conservative default pace',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[],send=vi.fn(async()=>{times.push(Date.now());return reply();});
  const a=q.request('a','search',send),b=q.request('b','fetch',send);await ticks();expect(send).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(1199);expect(send).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(1);await Promise.all([a,b]);expect(times).toEqual([100000,101200]);
 });
 it('shares one server policy across search and fetch and reserves headroom',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[],send=async()=>{times.push(Date.now());return reply(200,{'x-rate-limit-policy':'trade-common','x-rate-limit-rules':'account','x-rate-limit-account':'10:10:30','x-rate-limit-account-state':'1:10:0'});};
  await q.request('a','search',send);const b=q.request('b','fetch',send);await vi.advanceTimersByTimeAsync(1349);expect(times).toHaveLength(1);await vi.advanceTimersByTimeAsync(1);await b;const c=q.request('c','search',send);await vi.advanceTimersByTimeAsync(1350);await c;expect(times).toEqual([100000,101350,102700]);
 });
 it('combines duplicate concurrent searches and preserves the real observation time on cache hits',async()=>{
  const q=new TradeRequestQueue(),send=vi.fn(async()=>reply(200,{'x-rate-limit-policy':'old-policy','set-cookie':['test=value']}));const a=q.request('same','search',send),b=q.request('same','search',send);const [first,shared]=await Promise.all([a,b]);expect(send).toHaveBeenCalledTimes(1);expect(shared.headers['x-tembrune-trade-source']).toBe('shared');await vi.advanceTimersByTimeAsync(60000);const cached=await q.request('same','search',send);expect(send).toHaveBeenCalledTimes(1);expect(cached.headers['x-tembrune-trade-source']).toBe('cache');expect(cached.headers['x-rate-limit-policy']).toBeUndefined();expect(cached.headers['set-cookie']).toBeUndefined();expect(cached.headers['x-tembrune-observed-at']).toBe(first.headers['x-tembrune-observed-at']);
 });
 it('expires cached searches and clears cached data on session changes',async()=>{
  const q=new TradeRequestQueue(1000),send=vi.fn(async()=>reply());await q.request('a','search',send);await vi.advanceTimersByTimeAsync(1200);await q.request('a','search',send);expect(send).toHaveBeenCalledTimes(2);q.clearCache();const third=q.request('a','search',send);await vi.advanceTimersByTimeAsync(1200);await third;expect(send).toHaveBeenCalledTimes(3);
 });
 it('returns the first throttle immediately and honors the longest cooldown without retrying',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[],send=vi.fn(async()=>{times.push(Date.now());return times.length===1?reply(429,{'retry-after':'55','x-rate-limit-rules':'ip','x-rate-limit-ip-state':'11:60:70'}):reply();});
  const done=await q.request('a','search',send);expect(done.status).toBe(429);expect(done.headers['x-tembrune-rate-retries']).toBe('0');await vi.advanceTimersByTimeAsync(70999);expect((await q.request('b','search',send)).headers['x-tembrune-trade-source']).toBe('cooldown');expect(send).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(1);expect((await q.request('c','search',send)).status).toBe(200);expect(times).toEqual([100000,171000]);
 });
 it('does not send a different query during a shared cooldown',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[],send=vi.fn(async()=>{times.push(Date.now());return times.length===1?reply(429,{'retry-after':'5'}):reply();});const a=q.request('a','search',send),b=q.request('b','fetch',send);expect((await a).status).toBe(429);expect((await b).headers['x-tembrune-trade-source']).toBe('cooldown');await vi.advanceTimersByTimeAsync(5999);expect(send).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(1);await q.request('c','fetch',send);expect(times).toEqual([100000,106000]);
 });
 it('never automatically retries or caches throttle responses',async()=>{
  const q=new TradeRequestQueue(),send=vi.fn(async()=>reply(429,{'retry-after':'1'}));expect((await q.request('a','search',send)).status).toBe(429);expect((await q.request('a','search',send)).headers['x-tembrune-trade-source']).toBe('cooldown');expect(send).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(2000);expect((await q.request('a','search',async()=>reply())).headers['x-tembrune-trade-source']).toBe('network');
 });
 it('allows an already cached quote during cooldown without another upstream call',async()=>{
  const q=new TradeRequestQueue();await q.request('cached','search',async()=>reply());await vi.advanceTimersByTimeAsync(1200);const send=vi.fn(async()=>reply(429,{'retry-after':'60'})),controller=new AbortController();const denied=q.request('other','search',send,controller.signal).catch(e=>e.name);await ticks();const cached=await q.request('cached','search',send);expect(cached.status).toBe(200);expect(send).toHaveBeenCalledTimes(1);controller.abort();expect(await denied).toMatchObject({status:429});
 });
 it('keeps a combined request alive when only one consumer cancels',async()=>{
  const q=new TradeRequestQueue(),controller=new AbortController(),send=vi.fn(async()=>reply());const a=q.request('same','search',send,controller.signal).catch(e=>e.name),b=q.request('same','search',send);controller.abort();expect(await a).toBe('AbortError');expect((await b).status).toBe(200);expect(send).toHaveBeenCalledTimes(1);
 });
 it('never sends an abandoned queued request and still lets later work run',async()=>{
  const q=new TradeRequestQueue();await q.request('first','search',async()=>reply());const controller=new AbortController(),send=vi.fn(async()=>reply());const cancelled=q.request('cancelled','fetch',send,controller.signal).catch(e=>e.name);controller.abort();expect(await cancelled).toBe('AbortError');const next=q.request('next','search',send);await vi.advanceTimersByTimeAsync(1200);await next;expect(send).toHaveBeenCalledTimes(1);
 });
 it('waits for the current response before starting another network operation',async()=>{
  const q=new TradeRequestQueue();let complete!:(r:TradeReply)=>void;const a=q.request('a','search',()=>new Promise(r=>complete=r)),send=vi.fn(async()=>reply()),b=q.request('b','fetch',send);await ticks();await vi.advanceTimersByTimeAsync(20000);expect(send).not.toHaveBeenCalled();complete(reply());await a;await vi.advanceTimersByTimeAsync(1200);await b;expect(send).toHaveBeenCalledTimes(1);
 });
 it('counts response latency toward start-to-start cadence without overlapping requests',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[];
  const send=async()=>{times.push(Date.now());await new Promise(r=>setTimeout(r,800));return reply(200,{'x-rate-limit-policy':'common','x-rate-limit-rules':'account','x-rate-limit-account':'10:10:30','x-rate-limit-account-state':'1:10:0'});};
  const a=q.request('a','search',send),b=q.request('b','fetch',send);await vi.advanceTimersByTimeAsync(1349);expect(times).toEqual([100000]);await vi.advanceTimersByTimeAsync(801);await Promise.all([a,b]);expect(times).toEqual([100000,101350]);
 });
 it('keeps learned cadence when an otherwise successful reply omits quota headers',async()=>{
  const q=new TradeRequestQueue();await q.request('a','search',async()=>reply(200,{'x-rate-limit-policy':'search','x-rate-limit-rules':'account','x-rate-limit-account':'3:5:60','x-rate-limit-account-state':'1:5:0'}));
  const b=q.request('b','search',async()=>reply(200,{'x-rate-limit-policy':'search'}));await vi.advanceTimersByTimeAsync(2184);await b;const send=vi.fn(async()=>reply()),c=q.request('c','search',send);await vi.advanceTimersByTimeAsync(2183);expect(send).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);await c;
 });
 it('holds back when the server reports almost exhausted quota',async()=>{
  const q=new TradeRequestQueue();await q.request('a','search',async()=>reply(200,{'x-rate-limit-policy':'common','x-rate-limit-rules':'account','x-rate-limit-account':'10:60:60','x-rate-limit-account-state':'9:60:0'}));const send=vi.fn(async()=>reply()),b=q.request('b','fetch',send);await vi.advanceTimersByTimeAsync(60999);expect(send).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);await b;
 });
 it('does not cache or automatically retry authentication errors',async()=>{
  const q=new TradeRequestQueue(),send=vi.fn(async()=>reply(403));expect((await q.request('a','search',send)).status).toBe(403);const again=q.request('a','search',send);await vi.advanceTimersByTimeAsync(1200);await again;expect(send).toHaveBeenCalledTimes(2);
 });
});
describe('documented Trade cooldown formats',()=>{
 it('accepts seconds, HTTP dates and rule timeouts',()=>{expect(tradeCooldown({'retry-after':'10'})).toBe(10000);expect(tradeCooldown({'Retry-After':new Date(120000).toUTCString()},'',100000)).toBe(20000);expect(tradeCooldown({'x-rate-limit-rules':'account,ip','x-rate-limit-account-state':'1:60:0','x-rate-limit-ip-state':'10:60:40','retry-after':'5'})).toBe(40000);});
 it('uses the server message only as a fallback and rejects malformed delays',()=>{expect(tradeCooldown({},'Rate limit exceeded; Please wait 55 seconds before trying again.')).toBe(55000);expect(tradeCooldown({'retry-after':'unknown'})).toBe(0);expect(tradeCooldown({'retry-after':'-1'})).toBe(0);});
});

describe('cooldown state across app restarts',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('persists only the deadline and serves local cooldown errors without a network call',async()=>{
  let saved=0;const q=new TradeRequestQueue(undefined,{onCooldown:until=>{saved=until;}});await q.request('a','search',async()=>reply(429,{'retry-after':'60'}));expect(saved).toBe(161000);
  const restored=new TradeRequestQueue(undefined,{cooldownUntil:saved}),send=vi.fn(async()=>reply());const blocked=await restored.request('b','search',send);expect(blocked.status).toBe(429);expect(blocked.headers['x-tembrune-trade-source']).toBe('cooldown');expect(blocked.headers['x-tembrune-observed-at']).toBe('0');expect(send).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(61000);expect((await restored.request('c','search',send)).status).toBe(200);expect(send).toHaveBeenCalledTimes(1);
 });
});
describe('selected listing revalidation',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('can request a younger cached quote without changing the normal cache lifetime',async()=>{
  const q=new TradeRequestQueue(),send=vi.fn(async()=>reply());const first=await q.request('a','fetch',send);await vi.advanceTimersByTimeAsync(1200);const cached=await q.request('a','fetch',send);expect(cached.headers['x-tembrune-observed-at']).toBe(first.headers['x-tembrune-observed-at']);const fresh=await q.request('a','fetch',send,undefined,500);expect(send).toHaveBeenCalledTimes(2);expect(fresh.headers['x-tembrune-observed-at']).toBe('101200');
 });
 it('forces a fresh provider request even when the cached response has the same millisecond timestamp',async()=>{
  const q=new TradeRequestQueue(),send=vi.fn(async()=>reply());await q.request('same','search',send);const result=q.request('same','search',send,undefined,0);await vi.advanceTimersByTimeAsync(1200);await result;expect(send).toHaveBeenCalledTimes(2);
 });
 it('uses live short-window cadence while retaining minute and hour budgets',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[],send=async()=>{times.push(Date.now());return reply(200,{'x-rate-limit-policy':'search','x-rate-limit-rules':'Account,Ip','x-rate-limit-account':'3:5:60','x-rate-limit-account-state':'1:5:0','x-rate-limit-ip':'8:10:60,15:60:120,60:300:1800,600:21600:3600','x-rate-limit-ip-state':'1:10:0,2:60:0,6:300:0,250:21600:0'});};
  await q.request('a','search',send);const b=q.request('b','search',send);await vi.advanceTimersByTimeAsync(2183);expect(times).toHaveLength(1);await vi.advanceTimersByTimeAsync(1);await b;expect(times).toEqual([100000,102184]);
 });
 it('holds the full reported window when unseen traffic has almost used its budget',async()=>{
  const q=new TradeRequestQueue(),headers={'x-rate-limit-policy':'search','x-rate-limit-rules':'Ip','x-rate-limit-ip':'10:300:60','x-rate-limit-ip-state':'1:300:0'};
  await q.request('a','search',async()=>reply(200,headers));await vi.advanceTimersByTimeAsync(100000);await q.request('b','search',async()=>reply(200,{...headers,'x-rate-limit-ip-state':'9:300:0'}));const send=vi.fn(async()=>reply()),c=q.request('c','search',send);await vi.advanceTimersByTimeAsync(300999);expect(send).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);await c;expect(send).toHaveBeenCalledTimes(1);
 });
});

describe('interactive search cadence with quota headroom',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('uses available short-window quota without exceeding any rolling budget',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[];
  const send=async()=>{const now=Date.now();times.push(now);return reply(200,{'x-rate-limit-policy':'search','x-rate-limit-rules':'Account,Ip','x-rate-limit-account':'3:5:60','x-rate-limit-account-state':times.filter(t=>t>now-5000).length+':5:0','x-rate-limit-ip':'100:10:60,15:60:120,600:21600:3600','x-rate-limit-ip-state':times.filter(t=>t>now-10000).length+':10:0,'+times.filter(t=>t>now-60000).length+':60:0,'+times.length+':21600:0'});};
  for(let n=0;n<18;n++){const r=q.request('item-'+n,'search',send);await vi.runAllTimersAsync();await r;}
  expect(times[1]-times[0]).toBe(2184);
  for(const now of times){expect(times.filter(t=>t<=now&&t>now-5000).length).toBeLessThanOrEqual(2);expect(times.filter(t=>t<=now&&t>now-60000).length).toBeLessThanOrEqual(14);}
  expect(times[14]-times[0]).toBeGreaterThanOrEqual(61000);
 });
});

describe('cancelled interactive requests still account for server quota',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('finishes an already-sent request to observe its headers while rejecting its obsolete UI consumer immediately',async()=>{
  const q=new TradeRequestQueue(),controller=new AbortController();let complete!:(r:TradeReply)=>void,upstream:AbortSignal|undefined;
  const old=q.request('old','search',signal=>{upstream=signal;return new Promise(r=>{complete=r;});},controller.signal).catch(e=>e.name);await ticks();controller.abort();expect(await old).toBe('AbortError');expect(upstream!.aborted).toBe(false);
  const nextSend=vi.fn(async()=>reply()),next=q.request('new','search',nextSend);await ticks();expect(nextSend).not.toHaveBeenCalled();complete(reply(200,{'x-rate-limit-policy':'search','x-rate-limit-rules':'Account','x-rate-limit-account':'3:5:60','x-rate-limit-account-state':'1:5:0'}));await ticks();await vi.advanceTimersByTimeAsync(2183);expect(nextSend).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);await next;expect(nextSend).toHaveBeenCalledTimes(1);
 });
 it('does not retry an unwanted 429 after every UI consumer has cancelled',async()=>{
  const q=new TradeRequestQueue(),controller=new AbortController();let complete!:(r:TradeReply)=>void;const send=vi.fn(()=>new Promise<TradeReply>(r=>{complete=r;}));const request=q.request('old','search',send,controller.signal).catch(e=>e.name);await ticks();controller.abort();expect(await request).toBe('AbortError');complete(reply(429,{'retry-after':'5'}));await ticks();await vi.advanceTimersByTimeAsync(20000);expect(send).toHaveBeenCalledTimes(1);
 });
});
describe('separate verified provider policies',()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(100000);});afterEach(()=>vi.useRealTimers());
 it('paces independent known policies separately while retaining serialized requests and headroom',async()=>{
  const q=new TradeRequestQueue(),times:{policy:string;at:number}[]=[];
  const send=(policy:string)=>async()=>{const at=Date.now();times.push({policy,at});const own=times.filter(t=>t.policy===policy),max=policy==='search'?3:6,period=policy==='search'?5:4;return reply(200,{'x-rate-limit-policy':policy,'x-rate-limit-rules':'Account','x-rate-limit-account':`${max}:${period}:60`,'x-rate-limit-account-state':`${own.filter(t=>t.at>at-period*1000).length}:${period}:0`});};
  for(const policy of ['search','fetch','search','fetch','fetch','search','fetch','fetch','fetch','fetch']){const result=q.request(String(times.length),policy,send(policy));await vi.runAllTimersAsync();await result;}
  expect(times[1].at).toBe(102184);expect(times[2].at).toBe(102184);expect(times[3].at-times[1].at).toBe(934);
  for(const row of times){const period=row.policy==='search'?5000:4000,max=row.policy==='search'?2:5;expect(times.filter(t=>t.policy===row.policy&&t.at<=row.at&&t.at>row.at-period).length).toBeLessThanOrEqual(max);}
 });
 it('keeps the conservative global gap when a policy lacks complete quota headers',async()=>{
  const q=new TradeRequestQueue(),times:number[]=[];const a=q.request('a','search',async()=>reply(200,{'x-rate-limit-policy':'search','x-rate-limit-rules':'Account','x-rate-limit-account':'3:5:60','x-rate-limit-account-state':'1:5:0'}));await a;
  const b=q.request('b','fetch',async()=>{times.push(Date.now());return reply(200,{'x-rate-limit-policy':'fetch'});});await vi.advanceTimersByTimeAsync(2184);await b;
  const c=q.request('c','search',async()=>{times.push(Date.now());return reply();});await vi.advanceTimersByTimeAsync(1199);expect(times).toHaveLength(1);await vi.advanceTimersByTimeAsync(1);await c;expect(times).toEqual([102184,103384]);
 });
});
