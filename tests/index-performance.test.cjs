const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const pageHook = fs.readFileSync('dist/page-hook.js','utf8');

function harness(resolveRequest, path="/library?tab=all") {
  const requests = [], messages = [], listeners = {};
  const location = {origin:'https://chatgpt.com',href:'https://chatgpt.com'+path};
  const original = async (input,init={}) => {
    const url = new URL(typeof input === 'string' ? input : input.url,location.href);
    requests.push({url,init});
    const answer = await resolveRequest(url,init);
    return new Response(JSON.stringify(answer.body), {status:answer.status||200, headers:answer.headers||{'content-type':'application/json'}});
  };
  const window = {fetch:original, postMessage:(message)=>messages.push(message),addEventListener:(name,listener)=>{(listeners[name] ||= []).push(listener)},XMLHttpRequest:null};
  const document = {documentElement:{dataset:{themeAccountId:'account-test'}}};
  const sandbox = {window,document,location,Headers,URL,Response,Node:class Node{},Window:class Window{},crypto:{randomUUID:()=> 'request-id'},setTimeout,clearTimeout,AbortController,DOMException,console,performance};
  vm.runInNewContext(pageHook,sandbox,{timeout:5000});
  return {
    window, requests, messages,
    send: (type,payload={})=>listeners.message.forEach(listener=>listener({source:window,data:{source:'gpt-library-manager-extension',type,payload}})),
    wait: (type)=>new Promise((resolve,reject)=>{
      const started=Date.now();
      function check(){
        const event=messages.find(item=>item.type===type);
        if(event)resolve(event.payload);
        else if(Date.now()-started>1200)reject(new Error('Missing '+type));
        else setTimeout(check,2);
      }
      check();
    })
  };
}
const file = (id) => ({kind:'file',id:`libfile_${id}`,file_id:`file_${id}`,name:`${id}.txt`,parent_directory_id:null,mime_type:'text/plain',updated_at:'2026-09-26T00:00:00Z'});
async function ready(h) {
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes?limit=50', {method:'GET',headers:{authorization:'test-not-a-real-token'}});
}

test('full scan uses page size 100 and follows cursors sequentially',async()=>{
  const h=harness(url=>{
    if(url.searchParams.get('limit')==='50')return {body:{items:[],cursor:null}};
    if(!url.searchParams.has('cursor'))return {body:{items:[file('one')],cursor:'next-cursor-001'}};
    assert.equal(url.searchParams.get('cursor'),'next-cursor-001');
    return {body:{items:[file('two')],cursor:null}};
  });
  await ready(h);
  h.send('gptlm:index',{requestId:'full',mode:'full'});
  const result=await h.wait('gptlm:index-complete');
  assert.equal(result.comprehensive,true);
  assert.equal(result.pages,2);
  assert.equal(result.total,2);
  assert.equal(result.perf.pageSizeFallbackUsed,false);
  assert.equal(result.perf.pipelinedPages,1);
  assert.deepEqual(h.requests.slice(1).map(entry=>entry.url.searchParams.get('limit')),['100','100']);
  assert(h.requests.slice(1).every(entry=>entry.url.searchParams.get('hydrate_folder_thumbnails')==='true'));
  assert.deepEqual(h.messages.filter(msg=>msg.type==='gptlm:index-progress').map(msg=>msg.payload.page),[1,2]);
});

test('full scan pipelines the known next cursor before publishing its current page',async()=>{
  let nextRequestedBeforeProgress=false;
  let h;
  h=harness(url=>{
    if(url.searchParams.get('limit')==='50')return {body:{items:[],cursor:null}};
    if(!url.searchParams.has('cursor'))return {body:{items:[file('first')],cursor:'page-two-0001'}};
    nextRequestedBeforeProgress=!h.messages.some(event=>event.type==='gptlm:index-progress');
    return {body:{items:[file('second')],cursor:null}};
  });
  await ready(h);
  h.send('gptlm:index',{requestId:'pipeline',mode:'full'});
  const result=await h.wait('gptlm:index-complete');
  assert.equal(nextRequestedBeforeProgress,true);
  assert.equal(result.total,2);
  assert.equal(result.perf.pipelinedPages,1);
  assert.equal(h.requests.length,3);
});

test('quick scan does not issue speculative cursor requests',async()=>{
  let nextRequestedBeforeProgress=false;
  let h;
  h=harness(url=>{
    if(url.searchParams.get('limit')==='50')return {body:{items:[],cursor:null}};
    if(!url.searchParams.has('cursor'))return {body:{items:[file('known')],cursor:'page-two-0001'}};
    nextRequestedBeforeProgress=!h.messages.some(event=>event.type==='gptlm:index-progress');
    return {body:{items:[file('known')],cursor:null}};
  });
  await ready(h);
  h.send('gptlm:index',{requestId:'quick',mode:'quick',knownIds:['libfile_known']});
  await h.wait('gptlm:index-complete');
  assert.equal(nextRequestedBeforeProgress,false);
});

test('unsupported page size falls back to observed native size without losing first page',async()=>{
  const h=harness(url=>{
    if(url.searchParams.get('limit')==='100')return {status:400,body:{error:'size not supported'}};
    if(!url.searchParams.has('cursor'))return {body:{items:[file('first')],cursor:'after-first'}};
    return {body:{items:[file('last')],cursor:null}};
  });
  await ready(h);
  h.send('gptlm:index',{requestId:'fallback',mode:'full'});
  const result=await h.wait('gptlm:index-complete');
  assert.equal(result.comprehensive,true);
  assert.equal(result.pages,2);
  assert.equal(result.total,2);
  assert.equal(result.perf.pageSizeFallbackUsed,true);
  assert.deepEqual(h.requests.slice(1).map(entry=>entry.url.searchParams.get('limit')),['100','50','50']);
  assert.deepEqual(h.messages.filter(msg=>msg.type==='gptlm:index-progress').map(msg=>msg.payload.page),[1,2]);
  assert.equal(h.messages.filter(msg=>msg.type==='gptlm:index-retry').length,0);
});

test('nonretryable 401 fails after one indexing request',async()=>{
  const h=harness(url=>url.searchParams.get('limit')==='100'?{status:401,body:{error:'unauthorized'}}:{body:{items:[],cursor:null}});
  await ready(h);
  h.send('gptlm:index',{requestId:'unauth',mode:'full'});
  const result=await h.wait('gptlm:index-error');
  assert.match(result.error,/401/);
  assert.equal(h.requests.length,2);
  assert.equal(h.messages.filter(msg=>msg.type==='gptlm:index-retry').length,0);
  assert.equal(h.messages.filter(msg=>msg.type==='gptlm:index-complete').length,0);
});

test('unsupported response schema never claims a complete baseline',async()=>{
  const h=harness(url=>url.searchParams.get('limit')==='100'?{body:{unexpected:true}}:{body:{items:[],cursor:null}});
  await ready(h);
  h.send('gptlm:index',{requestId:'schema',mode:'full'});
  await h.wait('gptlm:index-error');
  assert.equal(h.messages.filter(msg=>msg.type==='gptlm:index-complete').length,0);
});

test('Spaces observed page artifacts are emitted separately from file-only index records', async()=>{
 const page={kind:'file',id:'page_example',file_id:'page_example',library_artifact_type:'page',name:'Example page'};
 const slide={kind:'file',id:'page_slides',file_id:'page_slides',library_artifact_type:'page',document_type:'presentation',name:'Example slides'};
 const site={id:'site_example',library_artifact_type:'site',name:'Example site'};
 const h=harness(url=>url.searchParams.get('limit')==='50'?{body:{items:[],home_items:[{node:page},{node:slide},{node:site}],cursor:null}}:{body:{items:[file('one'),page,slide,site],cursor:null}});
 await ready(h);
 const observed=await h.wait('gptlm:space-artifacts');
 assert.equal(observed.items.length,3);
 assert.equal(observed.items[0].kind,'artifact');
 assert.equal(observed.items[0].nativeHref,'/space/page_example');
 assert.equal(observed.items[1].section,'slides');
 assert.equal(observed.items[2].nativeHref,'');
 h.send('gptlm:index',{requestId:'full',mode:'full'});
 const result=await h.wait('gptlm:index-complete');
 assert.equal(result.total,1);
 const batch=await h.wait('gptlm:index-progress');
 assert.equal(batch.items.length,1);
 assert.equal(batch.items[0].id,'libfile_one');
});

async function spacesReady(h) {
  await h.window.fetch('https://chatgpt.com/backend-api/files/library', {method:'POST',headers:{authorization:'test-not-a-real-token'},body:JSON.stringify({limit:50,cursor:null,ranking:'suggested',include_uploaded_files:false,include_imagegen_files:false})});
}
test('Spaces POST-only bootstrap scans all nodes, never replays suggested restrictions', async()=>{
  const h=harness((url,init)=>{
    if(init.method==='POST') return {body:{items:[],home_items:[],cursor:null}};
    assert.equal(url.pathname,'/backend-api/files/library/nodes');
    assert.equal(url.searchParams.get('include_files'),'true');
    assert.equal(url.searchParams.get('include_hidden_files'),'true');
    assert.equal(url.searchParams.get('include_pages'),'true');
    assert.equal(url.searchParams.has('ranking'),false);
    assert.equal(init.headers.get('authorization'),'test-not-a-real-token');
    return {body:{items:[file(url.searchParams.has('cursor')?'two':'one')],cursor:url.searchParams.has('cursor')?null:'next-cursor'}};
  },'/space?tab=suggested');
  await spacesReady(h);h.send('gptlm:index',{requestId:'spaces-full',mode:'full'});
  const result=await h.wait('gptlm:index-complete');
  assert.equal(result.total,2);assert.equal(result.pages,2);assert.equal(result.comprehensive,true);assert.equal(result.pruneSafe,false);
});
test('Spaces POST-only source scan follows pagination and preserves explicit source membership',async()=>{
  const h=harness((url,init)=>{
    if(init.method==='POST')return {body:{items:[]}};
    assert.equal(url.searchParams.get('source'),'uploaded');
    return {body:{items:[file(url.searchParams.has('cursor')?'two':'one')],cursor:url.searchParams.has('cursor')?null:'next-cursor'}};
  },'/space?tab=suggested');await spacesReady(h);
  h.send('gptlm:source',{source:'uploaded'});const result=await h.wait('gptlm:source-complete');
  assert.equal(result.complete,true);assert.equal(result.pages,2);
  assert.deepEqual(h.messages.filter(x=>x.type==='gptlm:observed-page').flatMap(x=>x.payload.items.map(i=>i.sourceType)),['uploaded','uploaded']);
});
test('repeated server cursor fails closed instead of claiming completion',async()=>{
  const h=harness((url,init)=>init.method==='POST'?{body:{items:[]}}:{body:{items:[file('one')],cursor:'same-cursor'}},'/space');
  await spacesReady(h);h.send('gptlm:index',{requestId:'repeat',mode:'full'});
  await h.wait('gptlm:index-error');assert.equal(h.messages.some(x=>x.type==='gptlm:index-complete'),false);
});

test('Spaces full sync reuses an exact root scope instead of fetching its entire listing twice', async()=>{
 const root='libdir_confirmedroot';
 const rootFile=id=>({...file(id),parent_directory_id:root,is_root_level:true});
 const folder={kind:'directory',id:'libdir_childfolder',name:'Child',parent_directory_id:root,is_root_level:true,is_root:false};
 const h=harness((url,init)=>{
   if(init.method==='POST')return {body:{items:[]}};
   if(!url.searchParams.has('parent_directory_id'))return {body:{items:[rootFile('one'),folder],cursor:'unscoped-only'}};
   assert.equal(url.searchParams.get('parent_directory_id'),root);
   assert.equal(url.searchParams.get('include_hidden_files'),'true');
   if(!url.searchParams.has('cursor'))return {body:{items:[rootFile('one'),folder],cursor:'scoped-only'}};
   assert.equal(url.searchParams.get('cursor'),'scoped-only');
   return {body:{items:[rootFile('two')],cursor:null}};
 },'/space?tab=suggested');
 await spacesReady(h);h.send('gptlm:index',{requestId:'root-reuse',mode:'full'});
 const result=await h.wait('gptlm:index-complete');
 assert.equal(result.comprehensive,true);assert.equal(result.pruneSafe,false);
 assert.equal(result.rootScan.folderId,root);
 assert.deepEqual(Array.from(result.rootScan.ids),['libfile_one','libdir_childfolder','libfile_two']);
 assert.deepEqual(Array.from(result.rootIds),[root]);
 assert.equal(h.requests.length,4); // bootstrap, probe, two scoped pages
 assert.equal(h.messages.filter(e=>e.type==='gptlm:index-progress').length,2);
});

test('Spaces root shortcut falls back if the scoped result loses probe identities', async()=>{
 const root='libdir_confirmedroot';
 const h=harness((url,init)=>{
   if(init.method==='POST')return {body:{items:[]}};
   if(!url.searchParams.has('parent_directory_id'))return {body:{items:[{...file(url.searchParams.has('cursor')?'tail':'probe'),parent_directory_id:root,is_root_level:true}],cursor:url.searchParams.has('cursor')?null:'unscoped-only'}};
   return {body:{items:[],cursor:null}};
 },'/space');await spacesReady(h);h.send('gptlm:index',{requestId:'scope-mismatch',mode:'full'});
 const result=await h.wait('gptlm:index-complete');assert.equal(result.total,2);assert.equal(result.rootScan,null);
});

test('independent folder requests overlap and cancellation is request-specific',async()=>{
 const root='libdir_confirmedroot';
 let unblockA,unblockB;const a=new Promise(resolve=>unblockA=resolve),b=new Promise(resolve=>unblockB=resolve);
 const h=harness(async(url,init)=>{
  const parent=url.searchParams.get('parent_directory_id');
  if(!parent)return {body:{items:[],cursor:null}};
  if(parent==='libdir_A')await a;else if(parent==='libdir_B')await b;
  if(init.signal.aborted)throw new DOMException('cancelled','AbortError');
  return {body:{items:[{...file(parent),parent_directory_id:parent,is_root_level:false}],cursor:null}};
 });await ready(h);
 h.send('gptlm:load-folder',{requestId:'a',folderId:'libdir_A',tree:true});
 h.send('gptlm:load-folder',{requestId:'b',folderId:'libdir_B',tree:true});
 assert.equal(h.requests.filter(r=>r.url.searchParams.has('parent_directory_id')).length,2);
 h.send('gptlm:cancel-folder-crawl',{requestId:'a'});unblockA();unblockB();
 const result=await h.wait('gptlm:folder-loaded');assert.equal(result.requestId,'b');
 assert.equal(h.messages.filter(m=>m.type==='gptlm:folder-loaded').length,1);
});

test('a native preview with no URL does not force an unrelated full global scan',async()=>{
 const root='libdir_confirmedroot';
 const h=harness((url,init)=>{
  if(init.method==='POST')return {body:{items:[],cursor:null}};
  if(!url.searchParams.has('hydrate_folder_thumbnails'))return {body:{items:[],cursor:null}};
  assert.equal(url.searchParams.get('parent_directory_id'),root);
  assert.equal(url.searchParams.has('cursor'),false);
  return {body:{items:[{...file('missing'),name:'Image.png',mime_type:'image/png',thumbnail_url:null,parent_directory_id:root,is_root_level:true}],cursor:'unneeded-next-page'}};
 });await ready(h);
 h.send('gptlm:refresh-image-previews',{requestId:'negative',ids:['libfile_missing'],folders:[{id:'libfile_missing',parentDirectoryId:root}]});
 await h.wait('gptlm:image-preview-complete');assert.equal(h.requests.length,2);
});
