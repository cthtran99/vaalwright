export class TradeRequestError extends Error {
  readonly status:number;
  readonly code:number;
  readonly cooldownUntil?:number;
  constructor(error:{code:number;message:string},response:Response){
    const until=Number(response.headers.get('x-vaalwright-cooldown-until'));
    const rateLimited=response.status===429||error.code===3;
    super(rateLimited?(Number.isFinite(until)&&until>Date.now()?`Trade is cooling down. Try again after ${new Date(until).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}.`:'Trade is cooling down. Please wait before checking prices again.'):error.message);
    this.name='TradeRequestError';this.status=response.status;this.code=error.code;this.cooldownUntil=Number.isFinite(until)&&until>0?until:undefined;
  }
}
export const isTradeCooldownError=(error:unknown)=>error instanceof TradeRequestError&&(error.status===429||error.code===3);
export const isTradeRequestError=(error:unknown):error is TradeRequestError=>error instanceof TradeRequestError;
