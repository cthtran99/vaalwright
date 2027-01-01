import {afterEach,describe,expect,it,vi} from 'vitest';
import {DesktopOptimizerWorker} from '../../src/web/crafting/optimizer-worker-client';
afterEach(()=>vi.unstubAllGlobals());
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
describe('isolated desktop calculation transport',()=>{
 it('sends the unchanged input and reports the complete result',async()=>{
  const result={type:'result',result:{routes:[{expectedCost:42}],rejected:[]}},fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>result});vi.stubGlobal('fetch',fetcher);
  const worker=new DesktopOptimizerWorker(),received=vi.fn(),packet={input:{targets:[{mod:'life',tier:1}],objective:'safe'},sessionId:'same-session'};worker.onmessage=received;worker.postMessage(packet);await tick();
  expect(JSON.parse(fetcher.mock.calls[0][1].body).packet).toEqual(packet);expect(received.mock.calls[0][0].data).toEqual(result);
  worker.terminate();expect(JSON.parse(fetcher.mock.calls[1][1].body).release).toBe(true);
 });
 it('aborts and releases the owned process and ignores late results',async()=>{
  let resolve!:(value:unknown)=>void;const fetcher=vi.fn().mockImplementationOnce(()=>new Promise(r=>{resolve=r;})).mockResolvedValue({ok:true});vi.stubGlobal('fetch',fetcher);
  const worker=new DesktopOptimizerWorker(),received=vi.fn();worker.onmessage=received;worker.postMessage({});worker.terminate();worker.terminate();resolve({ok:true,json:async()=>({type:'result',result:{routes:[]}})});await tick();
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);expect(fetcher).toHaveBeenCalledTimes(2);expect(received).not.toHaveBeenCalled();
 });
 it('reports calculation failure rather than a partial successful result',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:false,json:async()=>({type:'error',message:'Process exited. No partial comparison.'})}));const worker=new DesktopOptimizerWorker(),received=vi.fn();worker.onmessage=received;worker.postMessage({});await tick();expect(received.mock.calls[0][0].data.type).toBe('error');
 });
});
