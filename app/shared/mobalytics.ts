export interface MobaAffix {slug:string;kind:'prefix'|'suffix';required:boolean}
export interface MobaEquipment {
  slot:string;name:string;slug:string;itemClass:string;unique:boolean;icon?:string;
  descriptions:{text:string;required:boolean}[];affixes:MobaAffix[];
  stats:{name:string;value:string}[];augments:string[];anointment?:string;tradeUrl?:string;itemLevel?:number;
}
export interface MobaVariant {id:string;name:string;equipment:MobaEquipment[]}
export interface MobaBuild {sourceId:string;url:string;name:string;author:string;importedAt:number;selectedVariantId:string;variantWidgetId?:string;variants:MobaVariant[]}
const record=(x:unknown):Record<string,any>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,any>:{};
const text=(x:unknown,max=500)=>typeof x==='string'?x.slice(0,max):'';
export function mobalyticsUrl(value:string){
  let url:URL;try{url=new URL(value);}catch{throw new Error('Enter a public Mobalytics PoE 2 build link.');}
  if(url.protocol!=='https:'||!['mobalytics.gg','www.mobalytics.gg'].includes(url.hostname)||url.username||url.password||url.port&&!['443'].includes(url.port)||!/^\/poe-2\/(?:builds\/[a-zA-Z0-9_-]+|profile\/[a-zA-Z0-9_-]+\/builds\/[a-zA-Z0-9_-]+)\/?$/.test(url.pathname))throw new Error('Only public https://mobalytics.gg/poe-2/builds/… links are supported.');
  url.hostname='mobalytics.gg';url.hash='';if(url.href.length>5000)throw new Error('The build link is too long.');return url;
}
export function safeMobaIcon(value:unknown){try{const u=new URL(String(value));return u.protocol==='https:'&&u.hostname==='cdn.mobalytics.gg'&&!u.username&&!u.password&&!u.port?u.href:undefined;}catch{return;}}
export function safeTradeUrl(value:unknown){try{const u=new URL(String(value));return u.protocol==='https:'&&['pathofexile2.com','www.pathofexile2.com','www.pathofexile.com','pathofexile.com'].includes(u.hostname)&&u.pathname.includes('/trade')&&!u.username&&!u.password&&!u.port?u.href:undefined;}catch{return;}}
function equipmentRow(value:unknown,slot:string):MobaEquipment|undefined{
  const item=record(value);if(!text(item.name)||!text(item.slug))return;
  const descriptions=(Array.isArray(item.explicitDescriptions)?item.explicitDescriptions:[]).slice(0,30).map((d:any)=>({text:text(d.description,1500).replace(/<[^>]+>/g,''),required:d.mustHave===true})).filter((d:any)=>d.text);
  const affixes:MobaAffix[]=[];
  for(const kind of ['prefix','suffix'] as const)for(const row of (Array.isArray(item[kind+'es'])?item[kind+'es']:[]).slice(0,6)){if(text(row.slug))affixes.push({slug:text(row.slug,150),kind,required:row.mustHave===true});}
  return{slot,name:text(item.name,180),slug:text(item.slug,180),itemClass:text(item.itemClassSlug,100),unique:item.isUnique===true,icon:safeMobaIcon(item.iconURL),descriptions,affixes,stats:(Array.isArray(item.stats)?item.stats:[]).slice(0,25).map((r:any)=>({name:text(r.name,100),value:text(r.value,150)})),augments:[],tradeUrl:safeTradeUrl(record(item.poe2TradeRequest).url),...(Number.isInteger(item.itemLevel)&&item.itemLevel>=1&&item.itemLevel<=100?{itemLevel:item.itemLevel}:{})};
}
export function normalizeMobalyticsState(state:unknown,sourceUrl:string):MobaBuild{
  const url=mobalyticsUrl(sourceUrl),queries=record(record(record(record(state).poe2State).apollo).graphqlV2).queries;
  if(!Array.isArray(queries))throw new Error('Mobalytics did not expose public build data. The page may be unavailable or its format may have changed.');
  const documentQuery=queries.find(q=>Array.isArray(q.queryKey)&&q.queryKey[0]==='ngf-ug-featured-document-page');
  const data=documentQuery?.state?.data;
  const response=(Array.isArray(data)?data:[data]).find((r:any)=>r?.game?.documents?.userGeneratedDocumentBySlug)?.game.documents.userGeneratedDocumentBySlug;
  const doc=record(response?.data),build=record(doc.data),rawVariants=record(build.buildVariants).values;
  if(!doc.id||!Array.isArray(rawVariants)||!rawVariants.length)throw new Error('No public equipment variants were found in this Mobalytics build.');
  const content=Array.isArray(doc.content)?doc.content:[],variantWidgets=content.filter((c:any)=>c.__typename==='NgfDocumentCmWidgetContentVariantsV1');
  const names=new Map<string,string>();for(const widget of variantWidgets)for(const v of widget.data?.childrenVariants??[])names.set(String(v.id),text(v.title,180));
  let selected=text(build.previewVariantId,100)||String(rawVariants[0].id);
  for(const [key,value]of url.searchParams){if(key.startsWith('ws-ngf')&&value.startsWith('activeVariantId,')){const id=value.slice('activeVariantId,'.length);if(rawVariants.some((v:any)=>String(v.id)===id))selected=id;}}
  if(rawVariants.length>40)throw new Error('This build has too many variants to import in one profile.');
  const variants:MobaVariant[]=rawVariants.map((raw:any,index:number)=>{
    const id=text(String(raw.id),100),equipment:MobaEquipment[]=[];
    function walk(value:unknown,path:string,depth=0){
      if(depth>8||equipment.length>=100||!value||typeof value!=='object')return;
      const row=record(value),item=equipmentRow(row.commonItem,path);
      if(item){item.augments=(Array.isArray(row.runes)?row.runes:[]).map((r:any)=>text(r.slug,150)).filter(Boolean);item.anointment=text(record(row.anointment).slug)||undefined;equipment.push(item);return;}
      if(Array.isArray(value)){value.forEach((v,i)=>walk(v,`${path}.${i+1}`,depth+1));return;}
      for(const [key,child]of Object.entries(row)){if(['priorityList','stats','modifiers','requirements','poe2TradeRequest','providedSkill','anointment','runes'].includes(key))continue;walk(child,path?`${path}.${key}`:key,depth+1);}
    }
    walk(raw.equipment,'');walk(raw.squireEquipment,'squire');
    for(const [j,jewel]of (Array.isArray(raw.passiveTree?.jewels)?raw.passiveTree.jewels:[]).entries()){
      const source=record(jewel),item=equipmentRow(source.commonItem,`jewel.${j+1}`)??equipmentRow({...source,name:source.name??source.jewelSlug,slug:source.jewelSlug,itemClassSlug:'jewel',explicitDescriptions:source.explicitDescriptions??[],prefixes:(source.prefixSlugs??[]).map((slug:string)=>({slug})),suffixes:(source.suffixSlugs??[]).map((slug:string)=>({slug}))},`jewel.${j+1}`);
      if(item)equipment.push(item);
    }
    return{id,name:names.get(id)||`Variant ${index+1}`,equipment};
  });
  if(!variants.some(v=>v.equipment.length))throw new Error('This public build has no equipment to import.');
  return{sourceId:text(doc.id,120),url:url.href,name:text(build.name,250)||'Mobalytics build',author:text(record(doc.author).name,180),importedAt:Date.now(),selectedVariantId:variants.some(v=>v.id===selected)?selected:variants[0].id,variantWidgetId:text(variantWidgets[0]?.id,120)||undefined,variants};
}
export function stateFromMobalyticsHtml(html:string){
  if(html.length>12*1024*1024)throw new Error('The build page is too large.');
  const match=html.match(/<script\b[^>]*>\s*window\.__PRELOADED_STATE__\s*=([\s\S]*?)<\/script>/i);
  if(!match)throw new Error('The page did not provide public equipment data.');
  return JSON.parse(match[1].trim().replace(/;\s*$/,''));
}
