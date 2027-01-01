import {BrowserWindow,session} from 'electron';
import {mobalyticsUrl,normalizeMobalyticsState} from '../../../shared/mobalytics';
import type {MobaBuild} from '../../../shared/mobalytics';
const cache=new Map<string,{expires:number;build:MobaBuild}>();

// Use an ordinary, sandboxed Chromium page. No cookie borrowing, UA spoofing,
// challenge solving, private endpoints or paywall handling.
export async function importMobalytics(link:string){
  const url=mobalyticsUrl(link),cached=cache.get(url.href);if(cached&&cached.expires>Date.now())return structuredClone(cached.build);
  const isolated=session.fromPartition('workbench-public-build-import');
  isolated.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  isolated.webRequest.onBeforeRequest({urls:['*://*/*']},(details,callback)=>callback({cancel:details.resourceType==='media'}));
  const window=new BrowserWindow({title:'Reading Mobalytics build',width:1100,height:800,show:false,autoHideMenuBar:true,webPreferences:{session:isolated,nodeIntegration:false,contextIsolation:true,sandbox:true,images:false}});
  window.webContents.setAudioMuted(true);window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  const navigation=(event:Electron.Event,next:string)=>{try{mobalyticsUrl(next);}catch{event.preventDefault();}};
  window.webContents.on('will-navigate',navigation);window.webContents.on('will-redirect',navigation);
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Mobalytics took too long to load. Your saved crafts have not changed.')),30000);});
    await Promise.race([new Promise<void>((resolve,reject)=>{window.webContents.on('dom-ready',()=>{try{mobalyticsUrl(window.webContents.getURL());resolve();}catch{}});window.loadURL(url.href).catch(reject);}),deadline]);
    // The public inline equipment JSON is already parsed into the DOM. Stop
    // unrelated resource loads before reading it; blocked/challenge pages still
    // fail below and are never handled as equipment.
    window.webContents.stop();
    const json=await Promise.race([window.webContents.executeJavaScript(`(()=>{const prefix='window.__PRELOADED_STATE__=';const element=[...document.scripts].find(s=>s.textContent.trim().startsWith(prefix));if(!element)return null;return element.textContent.trim().slice(prefix.length).replace(/;\\s*$/,'');})()`),deadline]);
    if(typeof json!=='string'||json.length>12*1024*1024)throw new Error('Mobalytics did not provide public equipment data. The page may be blocked, private or unavailable.');
    const build=normalizeMobalyticsState(JSON.parse(json),url.href);if(cache.size>=8)cache.delete(cache.keys().next().value!);cache.set(url.href,{expires:Date.now()+10*60000,build});return build;
  }finally{if(timer)clearTimeout(timer);if(!window.isDestroyed())window.destroy();}
}
