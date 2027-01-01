import type {PlanInput,RouteResult} from './model';
export function compareRoutes(a:RouteResult,b:RouteResult,objective:PlanInput['objective']='cost'){
  const pricedA=a.expectedCost!=null&&Number.isFinite(a.expectedCost),pricedB=b.expectedCost!=null&&Number.isFinite(b.expectedCost);
  if(pricedA!==pricedB)return pricedA?-1:1;
  return (a.expectedCost??Infinity)-(b.expectedCost??Infinity)||b.probability-a.probability;
}
