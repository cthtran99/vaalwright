import {it,expect} from 'vitest';
import {readFileSync,writeFileSync} from 'node:fs';
import {optimize} from '../../src/web/crafting/engine';
it('audits the previous winning seed at unchanged historical prices outside the live profile',()=>{
 const old=JSON.parse(readFileSync('specs/crafting/fixtures/glove-historical-regression.json','utf8')),data=JSON.parse(readFileSync('public/crafting/gloves.json','utf8'));
 const prices=Object.fromEntries(Object.entries(old.priceValues).map(([name,value]:[string,any])=>[name,{value,source:'Controlled regression fixture; not a live quote',observedAt:Date.now()}]));
 const input={data,variant:'str',baseName:old.base,itemLevel:old.itemLevel,targets:old.targets,completion:old.completion,candidates:[old.candidate],prices,budget:1000,trials:100,seed:1,allowEstimates:true,objective:'safe' as const};
 const result=optimize(input),winner=result.routes[0];expect(winner).toBeDefined();expect(winner.plan?.steps.at(-1)?.kind).toBe('sanctify');expect(winner.expectedCost!).toBeLessThan(old.previousExpectedCost);
 const noRevealInput={...input,prices:{...prices}};delete noRevealInput.prices['Preserved Rib'];delete noRevealInput.prices['Ancient Rib'];const noReveal=optimize(noRevealInput).routes[0];
 const sum=winner.candidate.price/winner.probability+winner.materials.reduce((n,m)=>n+m.perSuccess!*input.prices[m.name]!.value,0);expect(Math.abs(sum-winner.expectedCost!)/sum).toBeLessThan(1e-9);
 writeFileSync('../../reports/glove-audit-historical-replay.json',JSON.stringify({mode:'Isolated historical price replay; freshness checks use test time, original quote values retained. Not a new live quote.',oldTotal:old.previousExpectedCost,winner,withoutDesecration:noReveal,prices,sourceFinalFloors:old.completion.sanctify.finalFloors},null,2));
},60000);
