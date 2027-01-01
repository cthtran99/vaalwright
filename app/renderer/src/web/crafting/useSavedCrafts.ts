import {computed,onBeforeUnmount,ref,watch} from 'vue';
import type {ClassData} from './model';
import {useCraftLibrary} from './useCraftLibrary';
import {prepareBuildProfile,mapBuildEquipment,BUILD_MAPPING_VERSION} from './build-import';
import {folderPath,isArchived} from '../../../../shared/craft-library';
import type {CraftSnapshot,LibraryAction} from '../../../../shared/craft-library';
export function useSavedCrafts(deps:{capture:()=>CraftSnapshot|null;restore:(s:CraftSnapshot)=>Promise<void>;classes:()=>Promise<ClassData[]>;refresh:()=>Promise<void>;canRestore?:()=>boolean;canCapture?:()=>boolean}){
  const library=useCraftLibrary(),libraryOpen=ref(false),restoring=ref(false),saveDialog=ref(false),saveName=ref(''),saveFolder=ref<string|null>(null),saveCopy=ref(false),saveId=ref('');let timer:ReturnType<typeof setTimeout>|undefined,initialized=false;
  const folders=computed(()=>library.state.value.folders.filter(f=>!f.archived&&!isArchived(library.state.value,f.parentId)));
  const folderName=(id:string|null)=>folderPath(library.state.value,id);
  const activeProfile=computed(()=>library.state.value.profiles.find(p=>p.id===library.state.value.activeProfileId&&!p.archived));
  const tabs=computed(()=>library.state.value.openTabs.map(id=>library.state.value.crafts.find(c=>c.id===id)).filter((c):c is NonNullable<typeof c>=>!!c&&!c.archived));
  const activeBookmark=computed(()=>library.state.value.crafts.find(c=>c.id===library.state.value.activeTab));
  const dirty=computed(()=>!!library.state.value.drafts[library.state.value.activeTab]);
  function snapshot(id:string){return library.state.value.drafts[id]??library.state.value.crafts.find(c=>c.id===id)?.snapshot;}
  async function restore(id:string){const s=snapshot(id);if(!s)return;restoring.value=true;try{await deps.restore(s);}finally{restoring.value=false;}}
  async function initialize(){
    await library.load();if(!library.ready.value)return;
    try{
      const pending=library.state.value.profiles.filter(p=>(p.mappingVersion??0)<BUILD_MAPPING_VERSION);
      if(pending.length){
        const classes=await deps.classes();
        for(const p of pending){
          const variants=p.variants.map(v=>({...v,equipment:v.equipment.map(old=>({...mapBuildEquipment(old.item,classes.find(c=>c.class===old.className)),craftId:old.craftId}))}));
          await library.commit({type:'remap-profile',id:p.id,mappingVersion:BUILD_MAPPING_VERSION,variants});
        }
      }
      if(deps.canRestore?.()===false)await library.commit({type:'activate',id:'current'});else await restore(library.state.value.activeTab);initialized=true;
    }catch(e){library.error.value=(e as Error).message;}
  }
  async function flush(){clearTimeout(timer);if(!initialized||restoring.value||deps.canCapture?.()===false)return;const s=deps.capture();if(!s)return;await library.commit({type:'draft',id:library.state.value.activeTab,snapshot:s});}
  watch(()=>JSON.stringify(deps.capture()),()=>{if(!initialized||restoring.value)return;clearTimeout(timer);timer=setTimeout(()=>{flush().catch(()=>{});},900);});
  async function openCraft(id:string,price=false){try{await flush();await library.commit({type:'activate',id});await restore(id);initialized=true;libraryOpen.value=false;if(price)await deps.refresh();}catch(e){library.error.value=(e as Error).message;}}
  async function closeTab(id:string){try{const wasActive=library.state.value.activeTab===id;if(wasActive)await flush();await library.commit({type:'close',id});if(wasActive)await restore(library.state.value.activeTab);}catch(e){library.error.value=(e as Error).message;}}
  async function showProfile(id:string|null){try{await flush();await library.commit({type:'show-profile',id});libraryOpen.value=false;}catch(e){library.error.value=(e as Error).message;}}
  async function beforeItemImport(){if(!initialized)return;await flush();await library.commit({type:'activate',id:'current'});libraryOpen.value=false;}
  function editSave(id?:string){const existing=id?library.state.value.crafts.find(c=>c.id===id):activeBookmark.value;saveId.value=existing?.id??'';saveName.value=existing?.name??deps.capture()?.source?.name??deps.capture()?.baseName??'New craft';saveFolder.value=existing?.folderId??null;saveCopy.value=false;saveDialog.value=true;}
  async function save(){try{
    const editingOther=saveId.value&&saveId.value!==library.state.value.activeTab;
    if(editingOther&&!saveCopy.value){await library.commit({type:'rename',id:saveId.value,name:saveName.value});await library.commit({type:'move',id:saveId.value,folderId:saveFolder.value});saveDialog.value=false;return;}
    await flush();
    const s=editingOther?snapshot(saveId.value):deps.capture();if(!s||!s.targets.length)throw new Error('Add at least one target before saving a simulation.');
    await library.commit({type:'save',id:!saveCopy.value&&saveId.value?saveId.value:crypto.randomUUID(),name:saveName.value,folderId:saveFolder.value,snapshot:s});if(editingOther)await restore(library.state.value.activeTab);saveDialog.value=false;
  }catch(e){library.error.value=(e as Error).message;}}
  async function act(action:LibraryAction){try{await library.commit(action);}catch(e){library.error.value=(e as Error).message;}}
  async function importBuild(link:string,parent:string|null){
    try{await flush();const build=await library.readBuild(link);library.importBusy.value=true;library.importStatus.value=`Matching equipment in ${build.variants.length} variants…`;const prepared=await prepareBuildProfile(build,await deps.classes(),parent);await library.commit({type:'profile',...prepared});libraryOpen.value=false;}
    catch(e){library.error.value=(e as Error).message;}finally{library.importBusy.value=false;library.importStatus.value='';}
  }
  onBeforeUnmount(()=>{clearTimeout(timer);flush().catch(()=>{});});
  return{folders,folderName,library,libraryOpen,activeProfile,tabs,activeBookmark,dirty,saveDialog,saveName,saveFolder,saveCopy,saveId,initialize,flush,openCraft,closeTab,showProfile,beforeItemImport,editSave,save,act,importBuild};
}
