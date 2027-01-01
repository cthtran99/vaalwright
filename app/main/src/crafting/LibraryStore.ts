import {promises as fs} from 'node:fs';
import path from 'node:path';
import {applyLibraryAction,emptyLibrary,readLibrary} from '../../../shared/craft-library';
import type {LibraryAction} from '../../../shared/craft-library';

export class LibraryStore {
  private pending:Promise<unknown>=Promise.resolve();
  constructor(readonly file:string){}
  async read(){
    try{return readLibrary(JSON.parse(await fs.readFile(this.file,'utf8')));}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return emptyLibrary();throw error;}
  }
  update(action:LibraryAction){
    const job=this.pending.catch(()=>{}).then(async()=>{
      const before=await this.read(),next=applyLibraryAction(before,action);
      await fs.mkdir(path.dirname(this.file),{recursive:true});
      try{await fs.copyFile(this.file,this.file+'.backup');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
      await fs.writeFile(this.file+'.tmp',JSON.stringify(next),'utf8');await fs.rename(this.file+'.tmp',this.file);return next;
    });this.pending=job;return job;
  }
}
