export interface TradeReply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Uint8Array;
}
export interface TradeQueueState {cooldownUntil?:number;onCooldown?:(until:number)=>void}
type Send = (signal: AbortSignal) => Promise<TradeReply>;
const aborted = () => new DOMException("Cancelled", "AbortError");
const header = (headers: TradeReply["headers"], name: string) => {
  const value = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === name.toLowerCase(),
  )?.[1];
  return Array.isArray(value) ? value.join(",") : (value ?? "");
};
export function tradeCooldown(
  headers: TradeReply["headers"],
  message = "",
  now = Date.now(),
) {
  const retry = header(headers, "retry-after"),
    seconds = Number(retry);
  let delay = retry
    ? Number.isFinite(seconds)
      ? seconds * 1000
      : Math.max(0, (Date.parse(retry) || now) - now)
    : 0;
  for (const rule of header(headers, "x-rate-limit-rules")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean))
    for (const state of header(headers, `x-rate-limit-${rule}-state`).split(
      ",",
    ))
      delay = Math.max(delay, (Number(state.split(":")[2]) || 0) * 1000);
  // Only a fallback: documented status/code and headers take precedence.
  const match = message.match(/(?:wait|after)\s+(\d+)\s+seconds?/i);
  if (match) delay = Math.max(delay, Number(match[1]) * 1000);
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}
function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(aborted());
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(aborted());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
// One instance belongs to the desktop host, shared by every app window.
// Policies, not endpoint names, own server quotas. No burst borrowing.
export class TradeRequestQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private pending = new Map<
    string,
    {
      promise: Promise<TradeReply>;
      controller: AbortController;
      waiters: number;
      started:boolean;
    }
  >();
  private cache = new Map<string, { reply: TradeReply; expires: number }>();
  private policies = new Map<string, { spacing: number; next: number; history:number[];verified:boolean }>();
  private endpointPolicies = new Map<string, string>();
  private next = 0;
  private cooldown = 0;
  constructor(private ttl = 5 * 60000,private state:TradeQueueState={}) {
    if(Number.isFinite(state.cooldownUntil)&&state.cooldownUntil!>Date.now())this.cooldown=state.cooldownUntil!;
  }
  private holdCooldown(until:number){if(Number.isFinite(until)&&until>this.cooldown){this.cooldown=until;this.state.onCooldown?.(until);}}
  private cooldownReply():TradeReply{return{status:429,headers:{'retry-after':String(Math.max(1,Math.ceil((this.cooldown-Date.now())/1000))),'x-vaalwright-cooldown-until':String(this.cooldown),'x-vaalwright-local-cooldown':'1','x-tembrune-observed-at':'0','x-tembrune-rate-retries':'0'},body:new TextEncoder().encode(JSON.stringify({error:{code:3,message:'Trade is cooling down.'}}))};}
  clearCache() {
    this.cache.clear();
  }
  private cached(key: string, maxAge = this.ttl) {
    if(maxAge<=0)return;
    const row = this.cache.get(key);
    if (row && row.expires > Date.now() && Date.now()>=Number(header(row.reply.headers,'x-tembrune-observed-at'))&&Date.now()-Number(header(row.reply.headers,'x-tembrune-observed-at'))<=maxAge) return row.reply;
    if (row && row.expires<=Date.now()) this.cache.delete(key);
  }
  private copy(reply: TradeReply, source: string): TradeReply {
    if(header(reply.headers,'x-vaalwright-local-cooldown')==='1')source='cooldown';
    const headers: TradeReply["headers"] = {
      ...reply.headers,
      "x-tembrune-trade-source": source,
    };
    if (source !== "network") delete headers["set-cookie"];
    if (source === "cache")
      for (const key of Object.keys(headers))
        if (
          key.toLowerCase().startsWith("x-rate-limit") ||
          key.toLowerCase() === "retry-after"
        )
          delete headers[key];
    return { ...reply, headers };
  }
  private waitTime(endpoint: string) {
    const policy = this.endpointPolicies.get(endpoint),
      known = policy ? this.policies.get(policy) : undefined;
    const verified=known?.verified&&[...this.endpointPolicies.values()].every(p=>this.policies.get(p)?.verified);
    // A new endpoint might share an already observed policy. Use the most
    // restrictive known deadline until its response identifies its policy.
    return Math.max(
      0,
      (verified?0:this.next) - Date.now(),
      this.cooldown - Date.now(),
      (known?.next ??
        Math.max(0, ...[...this.policies.values()].map((p) => p.next))) -
        Date.now(),
    );
  }
  private observe(endpoint: string, reply: TradeReply, startedAt:number) {
    const now = Date.now(),
      policy = header(reply.headers, "x-rate-limit-policy") || this.endpointPolicies.get(endpoint) || endpoint;
    this.endpointPolicies.set(endpoint, policy);
    const history=[...(this.policies.get(policy)?.history??[]).filter(t=>t>now-24*3600000),now];
    let spacing = this.policies.get(policy)?.spacing??0,
      deadline = 0,shortWindow=false;
    const rules=header(reply.headers, "x-rate-limit-rules")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    let verified=!!header(reply.headers,'x-rate-limit-policy')&&rules.length>0;
    for (const rule of rules) {
      let validRule=false;
      const states = header(reply.headers, `x-rate-limit-${rule}-state`)
        .split(",")
        .map((s) => s.split(":").map(Number));
      for (const entry of header(reply.headers, `x-rate-limit-${rule}`).split(
        ",",
      )) {
        const [max, period] = entry.split(":").map(Number);
        if (!(max > 0 && period > 0)) continue;
        validRule=true;
        // Short burst windows set cadence. Minute/hour windows remain hard
        // budgets below, with one request reserved; they do not add an
        // artificial full-window average delay to an isolated price check.
        if(period<=10){shortWindow=true;spacing = Math.max(spacing, Math.ceil((1250 * period) / max) + 100);}
        const state = states.find((s) => s[1] === period);
        if(!state||state.length<3||state.some(n=>!Number.isFinite(n)))verified=false;
        const reserve=period>=60?Math.min(Math.max(1,max-1),Math.max(2,Math.ceil(max*.05))):1;
        if (state && state[0] >= max - reserve)
          // Server counters can include traffic from other clients. A local
          // request expiring cannot prove when those unseen hits will expire.
          deadline = Math.max(deadline, (period>=60?now:(history.find(t=>t>now-period*1000)??now)) + period * 1000 + 1000);
      }
      if(!validRule)verified=false;
    }
    if(!verified||!shortWindow)spacing=Math.max(spacing,1200);
    this.policies.set(policy, {
      spacing,
      verified,
      // Cadence is between request starts. Waiting for the full response still
      // prevents overlap; response latency must not add a second pacing fee.
      // Server-reported exhausted windows and penalties remain response-based.
      next: Math.max(deadline, startedAt + spacing),
      history,
    });
    this.next = startedAt + 1200;
    const delay = tradeCooldown(
      reply.headers,
      reply.status === 429 ? new TextDecoder().decode(reply.body) : "",
      now,
    );
    if (reply.status === 429)
      this.holdCooldown(now + Math.max(delay, delay ? 0 : 60000) + 1000);
    else if (delay) this.holdCooldown(now + delay + 1000);
  }
  request(
    key: string,
    endpoint: string,
    send: Send,
    signal?: AbortSignal,
    maxAge = this.ttl,
  ): Promise<TradeReply> {
    if (signal?.aborted) return Promise.reject(aborted());
    const cached = this.cached(key,maxAge);
    if (cached) return Promise.resolve(this.copy(cached, "cache"));
    if(this.cooldown>Date.now())return Promise.resolve(this.copy(this.cooldownReply(),'cooldown'));
    let job = this.pending.get(key);
    const shared = !!job;
    if (!job) {
      const controller = new AbortController();
      const promise = this.tail
        .catch(() => {})
        .then(async () => {
          const cached = this.cached(key,maxAge);
          if (cached) return cached;
          if(this.cooldown>Date.now())return this.cooldownReply();
          for (let attempt = 0; ; attempt++) {
            if (controller.signal.aborted) throw aborted();
            let delay = this.waitTime(endpoint);
            while (delay > 0) {
              await pause(delay, controller.signal);
              delay = this.waitTime(endpoint);
            }
            // A sent request can consume quota even if the UI no longer wants
            // its result. Let it finish so the shared limiter observes headers.
            const startedAt=Date.now(),known=this.policies.get(this.endpointPolicies.get(endpoint)??'');
            if(known)known.next=Math.max(known.next,Date.now()+known.spacing);
            this.next=Math.max(this.next,Date.now()+1200);
            job!.started=true;
            let reply:TradeReply;
            try{reply=await send(controller.signal);}finally{job!.started=false;}
            this.observe(endpoint, reply, startedAt);
            // Return a throttle immediately. A fresh comparison must stop;
            // never hide a 429 behind an automatic delayed retry.
            const stamped = {
              ...reply,
              headers: {
                ...reply.headers,
                "x-tembrune-observed-at": String(Date.now()),
                "x-tembrune-rate-retries": String(attempt),
                "x-vaalwright-dispatched-at": String(startedAt),
                ...(this.cooldown>Date.now()?{'x-vaalwright-cooldown-until':String(this.cooldown)}:{}),
              },
            };
            if (reply.status === 200) {
              this.cache.delete(key);
              this.cache.set(key, {
                reply: stamped,
                expires: Date.now() + this.ttl,
              });
              while (this.cache.size > 128)
                this.cache.delete(this.cache.keys().next().value!);
            }
            return stamped;
          }
        });
      job = { promise, controller, waiters: 0, started:false };
      this.pending.set(key, job);
      this.tail = promise.catch(() => {});
      const current = job;
      void promise
        .finally(() => {
          if (this.pending.get(key) === current) this.pending.delete(key);
        })
        .catch(() => {});
    }
    const active = job;
    active.waiters++;
    return new Promise<TradeReply>((resolve, reject) => {
      let done = false;
      const finish = (callback: () => void) => {
        if (done) return;
        done = true;
        signal?.removeEventListener("abort", abort);
        active.waiters--;
        if (!active.waiters && !active.started && this.pending.get(key) === active) {
          active.controller.abort();
          this.pending.delete(key);
        }
        callback();
      };
      const abort = () => finish(() => reject(aborted()));
      signal?.addEventListener("abort", abort, { once: true });
      active.promise.then(
        (reply) =>
          finish(() =>
            resolve(this.copy(reply, shared ? "shared" : "network")),
          ),
        (error) => finish(() => reject(error)),
      );
    });
  }
}
