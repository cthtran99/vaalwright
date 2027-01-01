import {describe,it,expect} from 'vitest';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {applyLibraryAction,emptyLibrary,folderPath,isArchived,readLibrary} from '../../../shared/craft-library';
import type {CraftSnapshot,BuildProfile,EquipmentPlan} from '../../../shared/craft-library';
import {LibraryStore} from '../../../main/src/crafting/LibraryStore';
function snapshot():CraftSnapshot{return{className:'Rings',baseName:'Ruby Ring',itemLevel:82,targets:[{mod:'prefix-life',tier:1}],objective:'safe',catalystEstimates:true,allowEstimates:true,trials:2000,budget:20,league:'Test league',rawText:'',imported:null,importPrice:'',importKind:'market',manualBase:'',manualPrices:{},market:{candidates:[],prices:{'Exalted Orb':{value:1,source:'synthetic archived price',observedAt:12345}},finished:[],observedAt:12345,league:'Test league',warnings:[],links:[]}};}
describe('saved simulation library',()=>{
 it('upgrades imported mappings in place while preserving bookmarks, folders, customized drafts, and the current item',()=>{
   const s=snapshot();s.source={profileId:'profile-a',variantId:'one',slot:'leftRing',name:'Ruby Ring',descriptions:['Adds 13 to 23 Physical Damage'],unmatched:['old affix'],levelInferred:true};
   let state=applyLibraryAction(emptyLibrary(),{type:'save',id:'craft-a',name:'My ring',folderId:null,snapshot:s});
   const item={slot:'leftRing',name:'Ruby Ring',slug:'ruby-ring',itemClass:'ring',unique:false,descriptions:[],affixes:[],stats:[],augments:[]};
   const plan:EquipmentPlan={item,className:'Rings',baseName:'Ruby Ring',targets:s.targets,itemLevel:82,status:'review',unmatched:['old affix'],craftId:'craft-a',guide:[]};
   state.profiles.push({id:'profile-a',folderId:'f',build:{selectedVariantId:'one'} as BuildProfile['build'],variants:[{id:'one',name:'One',equipment:[plan]}]});state.activeProfileId='profile-a';
   const customized=structuredClone(s);customized.targets[0].tier=2;state.drafts['craft-a']=customized;state.drafts.current=snapshot();
   const updated:EquipmentPlan={...plan,targets:[{mod:'flat-physical',tier:1,rollFloor:[13,23]}],status:'ready',unmatched:[],mappingNotes:['Numerical finish required']};
   const next=applyLibraryAction(state,{type:'remap-profile',id:'profile-a',mappingVersion:2,variants:[{id:'one',name:'One',equipment:[updated]}]});
   expect(next.crafts[0].id).toBe('craft-a');expect(next.crafts[0].name).toBe('My ring');expect(next.openTabs).toEqual(state.openTabs);expect(next.activeProfileId).toBe('profile-a');
   expect(next.crafts[0].snapshot.targets).toEqual(updated.targets);expect(next.crafts[0].snapshot.market).toBeUndefined();expect(next.crafts[0].snapshot.source?.unmatched).toEqual([]);
   expect(next.drafts['craft-a']).toEqual(customized);expect(next.drafts.current).toEqual(state.drafts.current);expect(next.profiles[0].build.selectedVariantId).toBe('one');
 });
 it('saves a simulation and keeps its price timestamp unchanged on reopening',()=>{
  let state=emptyLibrary();state=applyLibraryAction(state,{type:'save',id:'craft-a',name:'Life Ring',folderId:null,snapshot:snapshot()});
  expect(state.openTabs).toEqual(['craft-a']);expect(state.activeTab).toBe('craft-a');
  state=applyLibraryAction(state,{type:'activate',id:'current'});state=applyLibraryAction(state,{type:'activate',id:'craft-a'});
  expect(state.crafts[0].snapshot.market?.observedAt).toBe(12345);expect(state.crafts[0].snapshot.catalystEstimates).toBe(true);
 });
 it('keeps working drafts separate from saved simulations and clears the draft on save',()=>{
  let state=applyLibraryAction(emptyLibrary(),{type:'save',id:'craft-a',name:'Ring',folderId:null,snapshot:snapshot()});const edit=snapshot();edit.targets[0].tier=2;
  state=applyLibraryAction(state,{type:'draft',id:'craft-a',snapshot:edit});expect(state.drafts['craft-a'].targets[0].tier).toBe(2);expect(state.crafts[0].snapshot.targets[0].tier).toBe(1);
  state=applyLibraryAction(state,{type:'save',id:'craft-a',name:'Updated',folderId:null,snapshot:edit});expect(state.drafts['craft-a']).toBeUndefined();expect(state.crafts).toHaveLength(1);
 });
 it('closes a tab without deleting its bookmark or draft',()=>{
  let state=applyLibraryAction(emptyLibrary(),{type:'save',id:'craft-a',name:'Ring',folderId:null,snapshot:snapshot()});const edit=snapshot();edit.itemLevel=90;
  state=applyLibraryAction(state,{type:'draft',id:'craft-a',snapshot:edit});state=applyLibraryAction(state,{type:'close',id:'craft-a'});
  expect(state.activeTab).toBe('current');expect(state.crafts).toHaveLength(1);expect(state.drafts['craft-a'].itemLevel).toBe(90);expect(state.openTabs).toEqual([]);
 });
 it('creates nested folders, renames and moves bookmarks, and rejects cycles',()=>{
  let state=applyLibraryAction(emptyLibrary(),{type:'folder',id:'build',name:'Duelist',parentId:null});state=applyLibraryAction(state,{type:'folder',id:'endgame',name:'Endgame',parentId:'build'});
  state=applyLibraryAction(state,{type:'save',id:'craft',name:'Ring',folderId:'endgame',snapshot:snapshot()});
  expect(folderPath(state,'endgame')).toBe('Duelist / Endgame');expect(()=>applyLibraryAction(state,{type:'folder',id:'build',name:'Duelist',parentId:'endgame'})).toThrow('own child');
  state=applyLibraryAction(state,{type:'rename',id:'craft',name:'Life Ring'});state=applyLibraryAction(state,{type:'move',id:'craft',folderId:'build'});expect(state.crafts[0].name).toBe('Life Ring');expect(state.crafts[0].folderId).toBe('build');
 });
 it('archives folders recoverably and keeps their simulations intact',()=>{
  let state=applyLibraryAction(emptyLibrary(),{type:'folder',id:'folder',name:'Saved',parentId:null});state=applyLibraryAction(state,{type:'save',id:'craft',name:'Ring',folderId:'folder',snapshot:snapshot()});state=applyLibraryAction(state,{type:'archive',id:'folder'});
  expect(isArchived(state,'folder')).toBe(true);expect(state.crafts).toHaveLength(1);expect(state.openTabs).toEqual([]);expect(()=>applyLibraryAction(state,{type:'activate',id:'craft'})).toThrow();
  state=applyLibraryAction(state,{type:'restore',id:'folder'});state=applyLibraryAction(state,{type:'activate',id:'craft'});expect(state.activeTab).toBe('craft');
 });
 it('rejects malformed or prototype-key bookmarks',()=>{
  expect(()=>applyLibraryAction(emptyLibrary(),{type:'save',id:'__proto__',name:'Ring',folderId:null,snapshot:snapshot()})).toThrow();
  expect(()=>applyLibraryAction(emptyLibrary(),{type:'save',id:'a',name:'Ring',folderId:null,snapshot:{...snapshot(),itemLevel:999}})).toThrow();
  expect(()=>readLibrary({version:2})).toThrow();
 });
 it('persists concurrent changes atomically and preserves the backup if the main file becomes corrupt',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'exile-library-')),file=path.join(root,'library.json'),store=new LibraryStore(file);
  try{
   await Promise.all([store.update({type:'folder',id:'one',name:'One',parentId:null}),store.update({type:'folder',id:'two',name:'Two',parentId:null})]);
   await store.update({type:'save',id:'craft',name:'Ring',folderId:'one',snapshot:snapshot()});
   const reloaded=await new LibraryStore(file).read();expect(reloaded.folders).toHaveLength(2);expect(reloaded.crafts[0].snapshot.market?.observedAt).toBe(12345);
   const backup=await fs.readFile(file+'.backup','utf8');await fs.writeFile(file,'corrupt user file','utf8');
   await expect(store.update({type:'folder',id:'three',name:'Three',parentId:null})).rejects.toThrow();expect(await fs.readFile(file,'utf8')).toBe('corrupt user file');expect(await fs.readFile(file+'.backup','utf8')).toBe(backup);
  }finally{for(const suffix of ['', '.backup','.tmp'])try{await fs.unlink(file+suffix);}catch{}await fs.rmdir(root);}
 });
});
