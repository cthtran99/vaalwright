import {ref,shallowRef} from 'vue';
import {emptyLibrary} from '../../../../shared/craft-library';
import type {CraftLibrary,LibraryAction} from '../../../../shared/craft-library';
import {mobalyticsUrl} from '../../../../shared/mobalytics';
import type {MobaBuild} from '../../../../shared/mobalytics';
export function useCraftLibrary(){
  const state=shallowRef<CraftLibrary>(emptyLibrary()),ready=ref(false),error=ref(''),saving=ref(false),importBusy=ref(false),importStatus=ref('');let pending=Promise.resolve();
  async function load(){try{const response=await fetch('/workbench/library');const body=await response.json();if(!response.ok)throw new Error(body.error||'Could not load the craft library.');state.value=body;ready.value=true;error.value='';}catch(e){error.value=(e as Error).message;}}
  function commit(action:LibraryAction):Promise<CraftLibrary>{
    const job=pending.catch(()=>{}).then(async()=>{saving.value=true;try{const response=await fetch('/workbench/library',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)}),body=await response.json();if(!response.ok)throw new Error(body.error||'Could not save the craft library.');state.value=body;error.value='';return body as CraftLibrary;}catch(e){error.value=(e as Error).message;throw e;}finally{saving.value=false;}});pending=job.then(()=>{},()=>{});return job;
  }
  async function readBuild(link:string){
    const url=mobalyticsUrl(link);importBusy.value=true;importStatus.value='Reading public Mobalytics equipment…';error.value='';
    try{const response=await fetch('/workbench/import-mobalytics',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:url.href})}),body=await response.json();if(!response.ok)throw new Error(body.error||'Could not import the build.');return body as MobaBuild;}catch(e){error.value=(e as Error).message;throw e;}finally{importBusy.value=false;}
  }
  return{state,ready,error,saving,importBusy,importStatus,load,commit,readBuild};
}
