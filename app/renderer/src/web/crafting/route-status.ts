import type {Candidate,ConditionalRoute,PlanResult,RouteResult} from './model';
export function routeStatus(kind:Candidate['kind'],route:RouteResult|undefined,candidates:Candidate[],rejected:PlanResult['rejected'],conditional:ConditionalRoute[],busy=false){
  if(route?.expectedCost!=null)return route.probabilityMethod==='weighted-enumeration'?'Calculated from modifier weights':'Estimated from successful trials';
  if(busy)return 'Comparing routes…';
  if(!candidates.some(c=>c.kind===kind))return kind==='scratch'?'Starting-base price needed. The recipe is shown below.':'No verified starting item in the trade sample.';
  if(route){
    if(route.probabilityMethod==='weighted-enumeration'&&route.probability===0)return 'This policy cannot reach every target from this item.';
    return `${route.successes} successes in ${route.trials.toLocaleString()} trials; average cost unresolved. The steps are still available.`;
  }
  const reasons=rejected.filter(r=>r.kind===kind).map(r=>r.reason),missing=reasons.find(r=>r.startsWith('Missing or stale price:'));
  if(missing)return missing+' — add a current material price in Options.';
  if(conditional.some(r=>r.kind===kind))return 'The required special outcome has unknown odds. See the recipe and per-attempt materials.';
  return reasons[0]??'No numeric route is available. The base recipe remains available below.';
}
