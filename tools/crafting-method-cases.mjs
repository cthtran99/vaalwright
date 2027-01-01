import {readFile} from 'node:fs/promises';
const quote=value=>({value,source:'Explicit synthetic test quote',observedAt:Date.now()});
async function load(file){return JSON.parse(await readFile(new URL('../app/renderer/public/crafting/'+file,import.meta.url),'utf8'));}
function builder(data,label){
 const base=data.bases.find(b=>!b.implicits?.some(i=>i.lines.some(l=>/Modifier allowed/.test(l))))??data.bases[0],variant=base.variant,level=86,used=new Set(),rows=[];
 const eligible=m=>m.tiers[variant]?.some(t=>t.ilvl<=level);
 const tier=m=>m.tiers[variant].find(t=>t.ilvl<=level).tier;
 const reserve=m=>{m.family.forEach(f=>used.add(f));return m;};
 const pick=(kind,section='normal')=>{const m=data.mods.find(m=>m.kind===kind&&m.section===section&&eligible(m)&&!m.family.some(f=>used.has(f)));if(!m)throw new Error(label+': no legal '+kind);return reserve(m);};
 const row=(m,t=tier(m))=>{const r={mod:m.id,tier:t};rows.push(r);return r;};
 const input={data,variant,baseName:base.name,itemLevel:level,targets:[],candidates:[{id:label,label:base.name,baseName:base.name,kind:'partial',itemLevel:level,price:10,state:{rarity:'Rare',mods:rows}}],prices:{},trials:100,budget:100,seed:123,allowEstimates:true,objective:'safe'};
 return{input,base,variant,pick,row,reserve,tier};
}
async function ordinary(file,essenceName,label){
 const b=builder(await load(file),label),e=b.input.data.essences.find(e=>e.name===essenceName&&e.variants.includes(b.variant));if(!e)throw new Error(label+': essence absent');
 const out=e.outcomes?.[b.variant]??e.matches[b.variant],desired=b.reserve(b.input.data.mods.find(m=>m.id===out.mod)),held=b.pick(desired.kind==='prefix'?'suffix':'prefix');
 b.row(held);b.input.targets=[out,{mod:held.id,tier:b.tier(held)}];b.input.candidates[0].state.rarity='Magic';b.input.prices={[essenceName]:quote(2),'Regal Orb':quote(.01),'Exalted Orb':quote(.01)};
 return{label,input:b.input,expect:{currency:essenceName,probability:1}};
}
async function perfect(file,essenceName,label,normalSpell=false){
 const b=builder(await load(file),label),e=b.input.data.essences.find(e=>e.name===essenceName&&e.variants.includes(b.variant));
 const out=e.outcomes?.[b.variant]??e.matches[b.variant],desired=b.reserve(b.input.data.mods.find(m=>m.id===out.mod)),opposite=desired.kind==='prefix'?'suffix':'prefix',held=b.pick(opposite);
 b.row(held);b.row(b.pick(desired.kind));b.row(b.pick(desired.kind));b.row(b.pick(opposite));
 const target=normalSpell?{mod:b.input.data.mods.find(m=>m.section==='normal'&&m.lines.includes('+# to Level of all Spell Skills')).id,tier:2}:out;
 b.input.targets=[target,{mod:held.id,tier:b.tier(held)}];
 const omen=desired.kind==='prefix'?'Omen of Sinistral Crystallisation':'Omen of Dextral Crystallisation';
 b.input.prices={[essenceName]:quote(2),'Omen of Sinistral Crystallisation':quote(5),'Omen of Dextral Crystallisation':quote(5),'Exalted Orb':quote(.01)};
 return{label,input:b.input,expect:{currency:essenceName,omen,probability:1}};
}
async function reveal(file,label,side){
 const b=builder(await load(file),label),desired=b.pick(side,'desecrated'),opposite=side==='prefix'?'suffix':'prefix',held=b.pick(opposite);
 b.row(held);b.row(b.pick(opposite));b.row(b.pick(side));b.input.targets=[{mod:desired.id,tier:b.tier(desired)},{mod:held.id,tier:b.tier(held)}];
 const bone=['Rings','Amulets','Belts'].includes(b.input.data.class)?'Preserved Collarbone':['Bows','Wands'].includes(b.input.data.class)?'Preserved Jawbone':'Preserved Rib',omen=side==='prefix'?'Omen of Sinistral Necromancy':'Omen of Dextral Necromancy';
 b.input.prices={[bone]:quote(.3),[omen]:quote(.1),'Omen of Light':quote(.7),'Orb of Annulment':quote(.1),'Exalted Orb':quote(.01)};
 return{label,input:b.input,expect:{bone,omen,unknown:true}};
}
async function fractureCase(prepared=true,bought=false){
 const b=builder(await load('rings.json'),'Ring fracture setup'),e=b.input.data.essences.find(e=>e.name==='Essence of the Breach');
 const out=e.outcomes[b.variant],desired=b.reserve(b.input.data.mods.find(m=>m.id===out.mod)),p=b.pick('prefix'),s=b.pick('suffix');
 b.row(p);b.row(s);b.row(b.pick('prefix'));if(prepared)b.row(b.pick('suffix'));
 b.input.targets=[{mod:p.id,tier:b.tier(p)},{mod:s.id,tier:b.tier(s)},out];
 b.input.prices={'Essence of the Breach':quote(2),'Fracturing Orb':quote(20),'Omen of Sinistral Crystallisation':quote(3),'Omen of Dextral Crystallisation':quote(3),...(!prepared?{'Exalted Orb':quote(1)}:{})};
 if(bought){const candidate=structuredClone(b.input.candidates[0]);candidate.id='bought-fracture';candidate.price=200;candidate.state.mods[0].fractured=true;b.input.candidates.push(candidate);}
 return{label:bought?'Bought fractured Ring (expensive but protected)':prepared?'Ring fracture first, then Breach':'Ring fill to four, fracture, then Breach',input:b.input,expect:{currency:'Essence of the Breach',fracture:true,random:true,prepare:!prepared}};
}
async function catalystCase(){
 const b=builder(await load('rings.json'),'Ring catalyst estimate'),life=b.reserve(b.input.data.mods.find(m=>m.section==='normal'&&m.kind==='prefix'&&m.lines.includes('+# to maximum Life'))),held=b.pick('suffix');
 b.row(held);b.row(b.pick('prefix'));b.input.targets=[{mod:life.id,tier:b.tier(life)},{mod:held.id,tier:b.tier(held)}];b.input.candidates[0].price=1000;b.input.catalystEstimates=true;
 b.input.prices={'Exalted Orb':quote(.01),'Perfect Exalted Orb':quote(.02),'Omen of Sinistral Exaltation':quote(.2),'Omen of Dextral Exaltation':quote(.2),'Omen of Catalysing Exaltation':quote(.001),'Flesh Catalyst':quote(.00001)};
 return{label:'Ring catalyst-weighted Life (explicit estimate)',input:b.input,expect:{currency:'Flesh Catalyst',omen:'Omen of Catalysing Exaltation',random:true,estimate:true}};
}
async function higherCatalystCase(kind){
 const ring=kind==='native40'||kind==='native50',b=builder(await load(ring?'rings.json':'amulets.json'),'Higher catalyst setup');
 const desired=b.reserve(b.input.data.mods.find(m=>m.section==='normal'&&m.lines.includes(ring?'+# to maximum Life':'#% increased Cast Speed'))),held=b.pick(desired.kind==='prefix'?'suffix':'prefix');
 const heldRow=b.row(held);heldRow.fractured=true;b.row(b.pick('prefix'));
 const essence=b.input.data.essences.find(e=>e.name==='Essence of the Breach'),out=essence.outcomes[b.variant];
 if(ring){const base=b.input.data.bases.find(v=>v.name===(kind==='native50'?'Refined Breach Ring':'Breach Ring'));b.input.baseName=base.name;b.input.candidates[0].baseName=base.name;b.input.candidates[0].label=base.name;}
 b.input.targets=[{mod:desired.id,tier:b.tier(desired)},{mod:held.id,tier:b.tier(held)}];b.input.candidates[0].price=1000;b.input.catalystEstimates=true;
 const catalyst=ring?'Flesh Catalyst':'Skittering Catalyst',side=desired.kind==='prefix'?'Omen of Sinistral Exaltation':'Omen of Dextral Exaltation';
 b.input.prices={'Exalted Orb':quote(.01),'Perfect Exalted Orb':quote(.02),[side]:quote(.2),'Omen of Catalysing Exaltation':quote(.001),[catalyst]:quote(.00001),...(kind!=='native40'?{'Essence of the Breach':quote(2)}:{})};
 if(kind==='prepared'){b.input.candidates[0].state.mods[1]={...out,fractured:true,crafted:true};delete b.input.prices['Essence of the Breach'];}
 if(kind==='unsafe'){heldRow.fractured=false;}
 const quality=kind==='native50'?50:kind==='unsafe'?20:40;
 return{label:kind==='native40'?'Breach Ring native 40% catalyst setup':kind==='native50'?'Refined Breach Ring 50% cap setup':kind==='prepared'?'Purchased 40% Breach amulet':kind==='unsafe'?'Amulet keeps 20% when Breach removal is unsafe':'Amulet Breach setup and 40% catalysts',input:b.input,expect:{currency:catalyst,omen:'Omen of Catalysing Exaltation',quality,setup:['breach','native50'].includes(kind)?'Essence of the Breach':undefined,random:true,estimate:true}};
}
export async function craftingMethodCases(){
 const cases=[await ordinary('amulets.json','Greater Essence of the Body','Amulet Life essence'),await ordinary('boots.json','Greater Essence of the Body','Boots Life essence'),await perfect('wands.json','Perfect Essence of Sorcery','Wand protected spell-level swap',true),await perfect('bows.json','Perfect Essence of Battle','Bow protected attack-level swap'),await reveal('body-armours.json','Body armour suffix desecration','suffix'),await reveal('rings.json','Ring prefix desecration','prefix'),await reveal('bows.json','Bow prefix desecration','prefix')];
 const b=builder(await load('rings.json'),'Ring prefix Exaltation omen'),life=b.reserve(b.input.data.mods.find(m=>m.section==='normal'&&m.kind==='prefix'&&m.lines.includes('+# to maximum Life'))),held=b.pick('suffix');
 b.row(held);b.row(b.pick('prefix'));b.input.targets=[{mod:life.id,tier:b.tier(life)},{mod:held.id,tier:b.tier(held)}];b.input.prices={'Exalted Orb':quote(.01),'Perfect Exalted Orb':quote(.02),'Greater Exalted Orb':quote(.015),'Omen of Sinistral Exaltation':quote(.2),'Omen of Dextral Exaltation':quote(.2)};
 cases.push({label:'Ring prefix Exaltation omen',input:b.input,expect:{omen:'Omen of Sinistral Exaltation',random:true}});
 cases.push(await fractureCase(),await fractureCase(false),await fractureCase(true,true),await catalystCase());
 cases.push(await higherCatalystCase('breach'),await higherCatalystCase('native40'),await higherCatalystCase('native50'),await higherCatalystCase('prepared'),await higherCatalystCase('unsafe'));
 return cases;
}
