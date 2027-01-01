import {app} from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import type {Server,IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';
import {LibraryStore} from './LibraryStore';
import {importMobalytics} from './MobalyticsImport';
import type {LibraryAction} from '../../../shared/craft-library';

async function body(request:IncomingMessage){
  let text='';for await(const chunk of request){text+=chunk.toString();if(Buffer.byteLength(text)>4*1024*1024)throw new Error('This library request is too large.');}return JSON.parse(text);
}
export function addCraftLibraryRoutes(server:Server){
  const store=new LibraryStore(path.join(app.getPath('userData'),'apt-data','craft-library.json'));let importing=false;
  const cacheFile=path.join(app.getPath('userData'),'apt-data','craft-comparison-cache.json');let cacheWrites=Promise.resolve();
  const cacheData=(value:any)=>({version:1,entries:value?.version===1&&Array.isArray(value.entries)?value.entries.slice(-3).filter((e:any)=>e&&typeof e.key==='string'&&e.key.length<=1024*1024&&Number.isFinite(e.at)&&e.at<=Date.now()&&Date.now()-e.at<=5*60000&&Array.isArray(e.result?.routes)&&Array.isArray(e.result?.rejected)):[]});
  server.on('request',async(request,response)=>{
    if(!['/workbench/library','/workbench/import-mobalytics','/workbench/comparison-cache'].includes(request.url??''))return;
    response.setHeader('content-type','application/json');response.setHeader('cache-control','no-store');
    const port=(server.address() as AddressInfo)?.port,origins=[`http://127.0.0.1:${port}`,`http://localhost:${port}`];
    try{
      if(request.headers.origin&&!origins.includes(request.headers.origin)||!['GET','POST'].includes(request.method??'')||request.method==='POST'&&(!request.headers.origin||!origins.includes(request.headers.origin)||!request.headers['content-type']?.startsWith('application/json'))){response.writeHead(403);response.end(JSON.stringify({error:'Open this command from Vaalwright.'}));return;}
      if(request.url==='/workbench/comparison-cache'){
        if(request.method==='GET'){let data;try{data=cacheData(JSON.parse(await fs.readFile(cacheFile,'utf8')));}catch{data={version:1,entries:[]};}response.end(JSON.stringify(data));return;}
        const data=cacheData(await body(request)),text=JSON.stringify(data);if(Buffer.byteLength(text)>3*1024*1024)throw new Error('The comparison cache is too large.');
        const write=cacheWrites.catch(()=>{}).then(async()=>{await fs.mkdir(path.dirname(cacheFile),{recursive:true});await fs.writeFile(cacheFile+'.next',text,'utf8');await fs.rename(cacheFile+'.next',cacheFile);});cacheWrites=write;await write;response.end(JSON.stringify({saved:true}));return;
      }
      if(request.url==='/workbench/library'){
        const state=request.method==='GET'?await store.read():await store.update(await body(request) as LibraryAction);response.end(JSON.stringify(state));return;
      }
      if(request.method!=='POST')throw new Error('Use Import build in the workbench.');
      if(importing)throw new Error('A Mobalytics import is already in progress.');
      const input=await body(request);if(typeof input.url!=='string')throw new Error('Enter a Mobalytics build link.');
      importing=true;try{response.end(JSON.stringify(await importMobalytics(input.url)));}finally{importing=false;}
    }catch(error){if(!response.headersSent)response.writeHead(400);response.end(JSON.stringify({error:(error as Error).message}));}
  });
}
