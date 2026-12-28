const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('dist/page-hook.js','utf8');

function harness(streamResponse = () => new Response('data: {"event":"file.deletion.completed","progress":100}\n', {status:200}), options={}) {
  const requests=[], messages=[], listeners={};
  const location={origin:'https://chatgpt.com',href:'https://chatgpt.com/library'};
  const mockFetch=async(input,init={})=>{
    const url=new URL(typeof input==='string'?input:input.url||input.href,location.href);
    requests.push(url);
    if(url.pathname.endsWith('/fixture-context')) return new Response('{}',{status:init.headers?.['x-test-denied']?403:200});
    if(url.pathname.endsWith('/nodes') && options.probeStatus) return new Response('{}',{status:options.probeStatus});
    if(url.pathname.endsWith('/nodes') && options.probeGate) await options.probeGate;
    if(url.pathname.endsWith('/nodes')) return new Response(JSON.stringify({items:[
      {id:'libfile_partial',name:'Sample.pdf',file_id:'file_trusted',parent_directory_id:'libdir_abc',type:'file'}
    ]}),{status:200,headers:{'content-type':'application/json'}});
    if(url.pathname.endsWith('/delete_stream')) return streamResponse();
    throw Error('unexpected '+url.pathname);
  };
  const window={fetch:mockFetch,XMLHttpRequest:null,
    addEventListener:(name,fn)=>(listeners[name] ||= []).push(fn),postMessage:msg=>messages.push(msg)};
  const document={documentElement:{dataset:{themeAccountId:'account-test'}}};
  const sandbox={window,document,location,Headers,URL,Response,TextDecoder,AbortController,DOMException,
    crypto:{randomUUID:()=> 'test-request'},setTimeout,clearTimeout,console,performance};
  vm.runInNewContext(source,sandbox,{timeout:5000});
  const post=(type,payload)=>listeners.message.forEach(fn=>fn({source:window,data:{source:'gpt-library-manager-extension',type,payload}}));
  const wait=(type)=>new Promise((resolve,reject)=>{
    let tries=0;const poll=()=>{const found=messages.find(m=>m.type===type); if(found) resolve(found.payload);
      else if(++tries>300) reject(Error(`No ${type}: ${JSON.stringify(messages.map(m=>m.type))}`));
      else setTimeout(poll,3);};poll();
  });
  return {window,document,requests,messages,post,wait};
}
test('compiled page-hook resolves incomplete file metadata then performs a confirmed deletion',async()=>{
  const h=harness();
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes',{
    method:'GET',headers:{authorization:'fixture', 'chatgpt-account-id':'account-test'}});
  h.post('gptlm:delete',{requestId:'test-delete',items:[{id:'libfile_partial',name:'Sample.pdf',kind:'file',remoteToken:'libfile_partial'}],concurrency:1,maxRetries:0});
  const result=await h.wait('gptlm:delete-complete');
  assert.equal(result.deleted,1);assert.equal(result.failed,0);
  const stream=h.requests.find(u=>u.pathname.endsWith('/delete_stream'));
  assert.equal(stream.searchParams.get('file_id'),'file_trusted');
  assert.equal(stream.searchParams.get('parent_directory_id'),'libdir_abc');
});


test('confirmed deletion completes even when server leaves its stream open',async()=>{
  let cancelled=false;
  const h=harness(()=>new Response(new ReadableStream({start(controller){
    controller.enqueue(new TextEncoder().encode('data: {"event":"file.deletion.completed","progress":100}\n'));
    // Do not close the stream: previous implementation waited forever for EOF.
  },cancel(){cancelled=true;}}),{status:200}));
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes',{method:'GET',headers:{authorization:'fixture'}});
  h.post('gptlm:delete',{requestId:'open-stream',items:[{id:'libfile_partial',name:'Sample.pdf',kind:'file',remoteToken:'libfile_partial'}],concurrency:1,maxRetries:0});
  const result=await h.wait('gptlm:delete-complete');
  assert.equal(result.deleted,1);assert.equal(result.failed,0);assert.equal(cancelled,true);
});

for (const status of [404,409]) test(`HTTP ${status} is not silently considered deleted`,async()=>{
 const h=harness(()=>new Response('{}',{status}));
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes',{method:'GET',headers:{authorization:'fixture'}});
 h.post('gptlm:delete',{requestId:'conflict',items:[{id:'libfile_partial',name:'Sample.pdf',kind:'file',remoteToken:'libfile_partial'}],concurrency:1,maxRetries:0});
 const result=await h.wait('gptlm:delete-complete');
 assert.equal(result.deleted,0);assert.equal(result.absent,0);assert.equal(result.failed,1);assert.equal(result.results[0].httpStatus,status);
});
test('progress 100 without terminal deletion event is not confirmation',async()=>{
 const h=harness(()=>new Response('data: {"event":"file.deletion.failed","progress":100}\n',{status:200}));
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes',{method:'GET',headers:{authorization:'fixture'}});
 h.post('gptlm:delete',{requestId:'not-confirmed',items:[{id:'libfile_partial',name:'Sample.pdf',kind:'file',remoteToken:'libfile_partial'}],concurrency:1,maxRetries:0});
 const result=await h.wait('gptlm:delete-complete');assert.equal(result.deleted,0);assert.equal(result.failed,1);
});

const selection = [{id:'libfile_partial',remoteToken:'libfile_partial',name:'Sample.pdf',kind:'file',parentDirectoryId:'libdir_abc'}];
const requestDelete = h => h.post('gptlm:delete',{requestId:'recovery-test',items:selection,concurrency:1,maxRetries:0});
const observeContext = h => h.window.fetch(new URL('https://chatgpt.com/backend-api/fixture-context'),{method:'GET',headers:{authorization:'fixture','chatgpt-account-id':'account-test'}});
test('missing Library context reproduces the immediate error with no network and a safe reason',async()=>{
 const h=harness();h.post('gptlm:diagnostic-toggle',{enabled:true});
 assert.deepEqual(JSON.parse(JSON.stringify(await h.wait('gptlm:diagnostic-context'))),{ready:false,hasNodesContext:false,hasPostContext:false,hasRecoveryContext:false});
 requestDelete(h);const error=await h.wait('gptlm:delete-error');
 assert.equal(error.reason,'library-context-missing');assert.equal(error.ready,false);assert.equal(h.requests.length,0);
});
test('same-account successful native read permits validated context recovery and confirmed folder deletion',async()=>{
 const h=harness();await observeContext(h);h.post('gptlm:diagnostic-toggle',{enabled:true});
 assert.equal((await h.wait('gptlm:diagnostic-context')).hasRecoveryContext,true);
 requestDelete(h);const result=await h.wait('gptlm:delete-complete');assert.equal(result.deleted,1);
 assert.deepEqual(h.requests.map(u=>u.pathname),['/backend-api/fixture-context','/backend-api/files/library/nodes','/backend-api/files/library/nodes','/backend-api/files/library/files/libfile_partial/delete_stream']);
 assert.equal(h.requests[2].searchParams.get('parent_directory_id'),'libdir_abc');
 assert.equal(h.requests[3].searchParams.get('file_id'),'file_trusted');
 assert.ok(h.messages.some(m=>m.type==='gptlm:diagnostic-network'&&m.payload.route==='nodes'&&m.payload.httpStatus===200));
});
test('rejected recovery makes no destructive request',async()=>{
 const h=harness(undefined,{probeStatus:403});await observeContext(h);h.post('gptlm:diagnostic-toggle',{enabled:true});requestDelete(h);
 const error=await h.wait('gptlm:delete-error');assert.equal(error.reason,'library-context-missing');
 assert.equal(h.requests.length,2);assert.ok(h.messages.some(m=>m.type==='gptlm:diagnostic-network'&&m.payload.httpStatus===403));
});
test('a native read from another account cannot seed recovery',async()=>{
 const h=harness();await h.window.fetch('https://chatgpt.com/backend-api/fixture-context',{headers:{authorization:'fixture','chatgpt-account-id':'other-account'}});requestDelete(h);
 assert.equal((await h.wait('gptlm:delete-error')).reason,'library-context-missing');assert.equal(h.requests.length,1);
});
test('switching accounts during recovery cannot issue a deletion',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve);const h=harness(undefined,{probeGate:gate});await observeContext(h);requestDelete(h);
 h.document.documentElement.dataset.themeAccountId='other-account';h.post('gptlm:auth-status',{});release();
 await h.wait('gptlm:delete-error');assert.equal(h.requests.length,2);assert.ok(!h.requests.some(u=>u.pathname.endsWith('delete_stream')));
});

test('cancelling while context probe is pending prevents deletion after recovery',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve);const h=harness(undefined,{probeGate:gate});await observeContext(h);requestDelete(h);h.post('gptlm:cancel-delete',{});release();
 assert.equal((await h.wait('gptlm:delete-error')).reason,'cancelled');assert.equal(h.requests.length,2);
});
