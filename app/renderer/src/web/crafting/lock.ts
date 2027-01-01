import type {ItemState,PlanInput} from './model';
// Reviewed glove recipe only. Repeated preview resets must never lower an
// achieved final stat. Range-crossing providers and unrelated junk are excluded.
// At least one unfrozen variable roll is needed for an ordinary Divine reset.
export function divineResetSafe(input:PlanInput,state:ItemState){
  const spec=input.completion?.sanctify;if(!spec)return false;
  let variable=false;
  for(const row of state.mods){
    if(row.fractured)continue;
    const mod=input.data.mods.find(m=>m.id===row.mod),tier=mod?.tiers[input.variant]?.find(t=>t.tier===row.tier),floor=spec.finalFloors[row.mod];
    if(!mod||!tier)return false;
    variable||=tier.values.some(v=>Math.min(...v)<Math.max(...v));
    if(!floor){
      // Unrelated junk can reset safely. Compound providers of a required line
      // need an aggregate-stat proof, so exclude them rather than assume one.
      if(mod.lines.some(line=>/Armour|Evasion|maximum Life|Level of all .*Skills|Chaos Resistance|all Resistances|Glory/i.test(line)||input.targets.some(t=>input.data.mods.find(m=>m.id===t.mod)?.lines.includes(line))))return false;
      continue;
    }
    if(tier.values.length!==floor.length)return false;
    const alwaysMet=floor.every((n,i)=>Math.min(...tier.values[i])>=n);
    const neverMet=floor.some((n,i)=>Math.max(...tier.values[i])<n);
    if(!alwaysMet&&!neverMet)return false;
  }
  return variable;
}
