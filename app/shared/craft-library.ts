import type {Candidate,PlanInput,Prices,RouteResult,Target,UnrankedPlan,CompletionSpec} from '../renderer/src/web/crafting/model';
import type {MobaBuild,MobaEquipment} from './mobalytics';

export interface CraftSource {profileId:string;variantId:string;slot:string;name:string;descriptions:string[];unmatched:string[];levelInferred:boolean;mappingNotes?:string[];acknowledged?:boolean}
export interface CraftSnapshot {
  className:string;baseName:string;itemLevel:number;targets:Target[];objective:NonNullable<PlanInput['objective']>;
  catalystEstimates:boolean;allowEstimates:boolean;trials:number;budget:number;league:string;
  rawText:string;imported:Candidate|null;importPrice:string;importKind:'market'|'owned';manualBase:string;manualPrices:Record<string,string>;
  source?:CraftSource;prices?:Prices;completion?:CompletionSpec;
  market?:{candidates:Candidate[];prices:Prices;finished:{id:string;price:number;url:string;seller:string}[];observedAt:number;league:string;warnings:string[];links:{label:string;url:string}[]};
  calculationVersion?:number;
  result?:{route?:RouteResult;unranked?:UnrankedPlan};
}
export interface LibraryFolder {id:string;name:string;parentId:string|null;archived?:boolean}
export interface SavedCraft {id:string;name:string;folderId:string|null;snapshot:CraftSnapshot;createdAt:number;updatedAt:number;archived?:boolean}
export interface EquipmentPlan {item:MobaEquipment;className?:string;baseName?:string;targets:Target[];itemLevel:number;status:'ready'|'review'|'unique'|'unsupported';unmatched:string[];craftId?:string;completion?:CompletionSpec;mappingNotes?:string[];guide:string[]}
export interface BuildProfile {mappingVersion?:number;id:string;folderId:string;build:MobaBuild;variants:{id:string;name:string;equipment:EquipmentPlan[]}[];archived?:boolean}
export interface CraftLibrary {version:1;revision:number;folders:LibraryFolder[];crafts:SavedCraft[];profiles:BuildProfile[];openTabs:string[];activeTab:string;activeProfileId:string|null;drafts:Record<string,CraftSnapshot>}
export type LibraryAction =
  |{type:'save';id:string;name:string;folderId:string|null;snapshot:CraftSnapshot}
  |{type:'draft';id:string;snapshot:CraftSnapshot}
  |{type:'activate';id:string}|{type:'close';id:string}
  |{type:'folder';id:string;name:string;parentId:string|null}
  |{type:'rename';id:string;name:string}|{type:'move';id:string;folderId:string|null}
  |{type:'archive'|'restore';id:string}
  |{type:'profile';profile:BuildProfile;folders:LibraryFolder[];crafts:SavedCraft[]}
  |{type:'remap-profile';id:string;mappingVersion:number;variants:BuildProfile['variants']}
  |{type:'show-profile';id:string|null}
  |{type:'profile-variant';id:string;variantId:string};
export function emptyLibrary():CraftLibrary{return{version:1,revision:0,folders:[],crafts:[],profiles:[],openTabs:[],activeTab:'current',activeProfileId:null,drafts:{}};}
const validId=(value:unknown)=>typeof value==='string'&&!['__proto__','constructor','prototype'].includes(value)&&/^[a-zA-Z0-9_:-]{1,140}$/.test(value);
function name(value:unknown){if(typeof value!=='string'||!value.trim()||value.length>180)throw new Error('Enter a name between 1 and 180 characters.');return value.trim();}
export function checkSnapshot(value:unknown):asserts value is CraftSnapshot{
  const s=value as CraftSnapshot;
  if(!s||typeof s!=='object'||typeof s.className!=='string'||s.className.length>100||typeof s.baseName!=='string'||s.baseName.length>180||!Number.isInteger(s.itemLevel)||s.itemLevel<1||s.itemLevel>100||!Array.isArray(s.targets)||s.targets.length>6||s.targets.some(t=>!t||typeof t.mod!=='string'||t.mod.length>180||!Number.isInteger(t.tier)||t.tier<1||t.tier>100||(t.rollFloor&&(!Array.isArray(t.rollFloor)||![1,2].includes(t.rollFloor.length)||t.rollFloor.some(n=>!Number.isInteger(n)||n<0||n>100000))))||!['safe','cost','guaranteed'].includes(s.objective)||typeof s.rawText!=='string'||s.rawText.length>100000||JSON.stringify(s).length>2*1024*1024)throw new Error('The saved craft is incomplete or too large.');
}
export function readLibrary(value:unknown):CraftLibrary{
  const s=value as CraftLibrary;if(!s||s.version!==1||!Number.isInteger(s.revision)||!Array.isArray(s.folders)||!Array.isArray(s.crafts)||!Array.isArray(s.profiles)||!Array.isArray(s.openTabs)||!s.drafts||typeof s.drafts!=='object')throw new Error('The craft library could not be read. Its saved file has been kept.');
  if(s.crafts.length>1500||s.folders.length>400||s.profiles.length>60||JSON.stringify(s).length>24*1024*1024)throw new Error('The craft library exceeds its size limit.');
  for(const c of s.crafts){if(!validId(c.id)||typeof c.name!=='string')throw new Error('A craft bookmark is invalid.');checkSnapshot(c.snapshot);}
  for(const d of Object.values(s.drafts))checkSnapshot(d);
  return s;
}
export function folderPath(state:CraftLibrary,id:string|null):string{
  const names:string[]=[],seen=new Set<string>();let next=id;
  while(next&&!seen.has(next)){seen.add(next);const folder=state.folders.find(f=>f.id===next);if(!folder)break;names.unshift(folder.name);next=folder.parentId;}
  return names.join(' / ');
}
export function isArchived(state:CraftLibrary,id:string|null){const seen=new Set<string>();let next=id;while(next&&!seen.has(next)){seen.add(next);const f=state.folders.find(f=>f.id===next);if(!f)break;if(f.archived)return true;next=f.parentId;}return false;}
export function applyLibraryAction(previous:CraftLibrary,action:LibraryAction):CraftLibrary{
  const state=structuredClone(previous),now=Date.now();
  function folder(id:string|null){if(id!==null&&(!validId(id)||!state.folders.some(f=>f.id===id&&!f.archived)))throw new Error('Choose an existing folder.');return id;}
  function activate(id:string){if(id!=='current'&&!state.crafts.some(c=>c.id===id&&!c.archived&&!isArchived(state,c.folderId)))throw new Error('This craft is not available.');if(id!=='current'&&!state.openTabs.includes(id))state.openTabs.push(id);state.activeTab=id;state.activeProfileId=null;}
  if(action.type==='save'){
    if(!validId(action.id))throw new Error('Invalid bookmark.');checkSnapshot(action.snapshot);
    const existing=state.crafts.find(c=>c.id===action.id),entry={id:action.id,name:name(action.name),folderId:folder(action.folderId),snapshot:action.snapshot,createdAt:existing?.createdAt??now,updatedAt:now};
    if(existing)Object.assign(existing,entry,{archived:false});else state.crafts.push(entry);
    delete state.drafts[action.id];activate(action.id);
  }else if(action.type==='draft'){
    if(action.id!=='current'&&!state.crafts.some(c=>c.id===action.id))throw new Error('The draft has no bookmark.');checkSnapshot(action.snapshot);if(action.id!=='current'&&JSON.stringify(state.crafts.find(c=>c.id===action.id)!.snapshot)===JSON.stringify(action.snapshot))delete state.drafts[action.id];else state.drafts[action.id]=action.snapshot;
  }else if(action.type==='activate')activate(action.id);
  else if(action.type==='close'){state.openTabs=state.openTabs.filter(id=>id!==action.id);if(state.activeTab===action.id)state.activeTab=state.openTabs[state.openTabs.length-1]??'current';}
  else if(action.type==='folder'){
    if(!validId(action.id))throw new Error('Invalid folder.');folder(action.parentId);
    if(action.parentId===action.id)throw new Error('A folder cannot contain itself.');
    let parent=action.parentId;const visited=new Set<string>();while(parent){if(parent===action.id||visited.has(parent))throw new Error('A folder cannot be moved into its own child.');visited.add(parent);parent=state.folders.find(f=>f.id===parent)?.parentId??null;}
    const existing=state.folders.find(f=>f.id===action.id),entry={id:action.id,name:name(action.name),parentId:action.parentId};if(existing)Object.assign(existing,entry);else state.folders.push(entry);
  }else if(action.type==='rename'){
    const target=state.crafts.find(c=>c.id===action.id)??state.folders.find(f=>f.id===action.id);if(!target)throw new Error('This entry no longer exists.');target.name=name(action.name);
  }else if(action.type==='move'){
    const target=state.crafts.find(c=>c.id===action.id);if(!target)throw new Error('This bookmark no longer exists.');target.folderId=folder(action.folderId);
  }else if(action.type==='archive'||action.type==='restore'){
    const target=state.crafts.find(c=>c.id===action.id)??state.folders.find(f=>f.id===action.id)??state.profiles.find(p=>p.id===action.id);if(!target)throw new Error('This entry no longer exists.');target.archived=action.type==='archive';
    if(target.archived){state.openTabs=state.openTabs.filter(id=>{const c=state.crafts.find(c=>c.id===id);return c&&!c.archived&&!isArchived(state,c.folderId);});if(!state.openTabs.includes(state.activeTab))state.activeTab='current';if(state.activeProfileId===action.id||state.profiles.some(p=>p.id===state.activeProfileId&&isArchived(state,p.folderId)))state.activeProfileId=null;}
  }else if(action.type==='profile'){
    const p=action.profile;if(!p||!validId(p.id)||!validId(p.folderId)||!p.build||!Array.isArray(p.variants)||p.variants.length>40)throw new Error('Invalid build profile.');
    const ids=new Set(state.folders.map(f=>f.id));for(const f of action.folders){if(!validId(f.id)||ids.has(f.id))throw new Error('A build folder already exists.');name(f.name);ids.add(f.id);}
    for(const f of action.folders)if(f.parentId&&!ids.has(f.parentId))throw new Error('A build folder has no parent.');
    state.folders.push(...action.folders);
    for(const c of action.crafts){if(!validId(c.id)||state.crafts.some(row=>row.id===c.id)||!ids.has(c.folderId!))throw new Error('An imported craft bookmark is invalid.');checkSnapshot(c.snapshot);state.crafts.push(c);}
    state.profiles.push(p);state.activeProfileId=p.id;
  }else if(action.type==='remap-profile'){
    const p=state.profiles.find(p=>p.id===action.id);
    if(!p||!Number.isInteger(action.mappingVersion)||action.mappingVersion<1||action.variants.length!==p.variants.length)throw new Error('Invalid equipment mapping update.');
    for(const [vi,v]of action.variants.entries()){
      const previous=p.variants[vi];if(v.id!==previous.id||v.equipment.length!==previous.equipment.length)throw new Error('The source equipment changed during mapping.');
      for(const [ei,plan]of v.equipment.entries()){
        const old=previous.equipment[ei];
        if(plan.craftId!==old.craftId||JSON.stringify(plan.item)!==JSON.stringify(old.item))throw new Error('A mapping cannot replace source equipment or bookmark IDs.');
        if(!plan.craftId)continue;
        const update=(s:CraftSnapshot)=>{
          if(s.source?.profileId!==p.id||s.source.variantId!==v.id||s.source.slot!==old.item.slot||s.source.acknowledged||s.className!==old.className||s.baseName!==old.baseName||JSON.stringify(s.targets)!==JSON.stringify(old.targets))return;
          const changed=JSON.stringify(s.targets)!==JSON.stringify(plan.targets)||JSON.stringify(s.source.unmatched)!==JSON.stringify(plan.unmatched)||JSON.stringify(s.completion)!==JSON.stringify(plan.completion);
          s.targets=structuredClone(plan.targets);s.itemLevel=Math.max(s.itemLevel,plan.itemLevel);s.source.unmatched=[...plan.unmatched];s.source.mappingNotes=plan.mappingNotes;s.completion=plan.completion?structuredClone(plan.completion):undefined;
          // Item quotes/results refer to the old target. Currency timestamps
          // stay unchanged; a new comparison must fetch new item listings.
          if(changed){delete s.result;delete s.market;}
          checkSnapshot(s);
        };
        const craft=state.crafts.find(c=>c.id===plan.craftId);if(craft){update(craft.snapshot);craft.updatedAt=now;}
        const draft=state.drafts[plan.craftId];if(draft)update(draft);
      }
    }
    p.variants=action.variants;p.mappingVersion=action.mappingVersion;
  }else if(action.type==='profile-variant'){const p=state.profiles.find(p=>p.id===action.id);if(!p||!p.variants.some(v=>v.id===action.variantId))throw new Error('This build variant is unavailable.');p.build.selectedVariantId=action.variantId;}
  else if(action.type==='show-profile'){if(action.id&&!state.profiles.some(p=>p.id===action.id&&!p.archived))throw new Error('The build profile is unavailable.');state.activeProfileId=action.id;}
  else throw new Error('Unknown craft library command.');
  state.revision++;return readLibrary(state);
}
