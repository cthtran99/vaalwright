import type {ItemState,PlanInput} from './model';
import {frozenFinal,satisfiesPreparation} from './goals';
export interface NumericalSetup {pRoll:number;q:number;ready:boolean;plain:boolean;floors:Record<string,number[]>}
function frontier(rows:NumericalSetup[]){
  rows.sort((a,b)=>b.pRoll-a.pRoll||b.q-a.q||Number(b.ready)-Number(a.ready)||Number(b.plain)-Number(a.plain));
  const best=[-1,-1,-1,-1],keep:NumericalSetup[]=[];
  for(const row of rows){const flags=(row.ready?2:0)|(row.plain?1:0);if(best.some((q,f)=>(f&flags)===flags&&q>=row.q-1e-14))continue;best[flags]=Math.max(best[flags],row.q);keep.push(row);}
  return keep;
}
// Joint uniform numeric rerolls; independent estimated 78..122 modifier scales.
// Both endpoints of physical damage share a scale. No final floor is weakened.
export function numericalSetups(input:PlanInput,state:ItemState):NumericalSetup[]{
  const spec=input.completion?.sanctify;if(!spec)return[];
  let setups:NumericalSetup[]=[{pRoll:1,q:1,ready:true,plain:true,floors:{}}];
  for(const target of input.targets){
    if(state.mods.some(r=>frozenFinal(r,target,input)))continue;
    const row=state.mods.find(r=>satisfiesPreparation(r,target,input)),floor=spec.finalFloors[target.mod];if(!row||!floor)return[];
    const tier=input.data.mods.find(m=>m.id===row.mod)?.tiers[input.variant]?.find(t=>t.tier===row.tier);if(!tier||tier.values.length!==floor.length)return[];
    const ranges=tier.values.map(v=>({min:Math.min(...v),max:Math.max(...v)}));if(ranges.some(r=>!Number.isInteger(r.min)||!Number.isInteger(r.max)||r.min<0))return[];
    const options:NumericalSetup[]=[];
    function enumerate(values:number[],p:number){
      if(values.length<ranges.length){const r=ranges[values.length];for(let n=r.min;n<=r.max;n++)enumerate([...values,n],p*(r.max-n+1)/(r.max-r.min+1));return;}
      let hits=0;for(let scale=78;scale<=122;scale++)if(floor.every((n,i)=>Math.round(values[i]*scale/100)>=n))hits++;
      if(!hits)return;
      const achieved=ranges.every((r,i)=>r.min>=floor[i]);
      const plain=!achieved||floor.every((n,i)=>Math.round(values[i]*.78)>=n);
      const ready=row!.values?.length===values.length?values.every((n,i)=>row!.values![i]>=n):ranges.every(r=>r.min===r.max);
      options.push({pRoll:p,q:hits/45,ready,plain,floors:{[target.mod]:values}});
    }
    enumerate([],1);if(!options.length)return[];
    const choices=frontier(options);
    setups=frontier(setups.flatMap(s=>choices.map(o=>({pRoll:s.pRoll*o.pRoll,q:s.q*o.q,ready:s.ready&&o.ready,plain:s.plain&&o.plain,floors:{...s.floors,...o.floors}}))));
  }
  return setups;
}
