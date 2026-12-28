const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const hook = fs.readFileSync('dist/page-hook.js','utf8');

function harness(resolver) {
  const requests = [], messages = [], listeners = {};
  const location = { origin:'https://chatgpt.com', href:'https://chatgpt.com/library?tab=all' };
  const original = async (input, init={}) => {
    const url = new URL(typeof input==='string' ? input : input.url, location.href);
    requests.push({ path:url.pathname, query:url.searchParams, method:init.method||'GET', body:init.body, headers:init.headers });
    const payload = await resolver(url,init);
    return new Response(payload.status===204 ? null : JSON.stringify(payload.body), {status:payload.status||200,headers:{'content-type':'application/json'}});
  };
  const window = { fetch:original, addEventListener:(name,cb)=>{(listeners[name] ||= []).push(cb)},
    postMessage: (msg)=>{messages.push(msg)}, XMLHttpRequest:null };
  const document = { documentElement:{dataset:{themeAccountId:'account-test'}} };
  const sandbox = {window,document,
    location, Headers, URL, Response, Node: class Node {}, Window: class Window {},crypto:{randomUUID:()=> 'test-request'},
    setTimeout,clearTimeout,AbortController,DOMException,TextDecoder,console,performance};
  vm.runInNewContext(hook,sandbox,{timeout:5000});
  const request = (type,payload,accountId='') => {
    const data = {source:'gpt-library-manager-extension',type,payload,accountId};
    listeners.message.forEach(fn=>fn({source:window,data}));
  };
  const untilWhere = (type, predicate=()=>true) => new Promise((resolve,reject)=>{
    let ticks=0;const check=()=>{
      const found=messages.find(msg=>msg.type===type && predicate(msg.payload));
      if(found) resolve(found.payload);
      else if(++ticks>600)reject(new Error(`Event ${type} not delivered`));
      else setTimeout(check,2);
    }; check();
  });
  return {window,document,requests,messages,request,until:(type)=>untilWhere(type),untilWhere};
}
const baseResolver = (url, init) => {
  if(url.pathname.endsWith('/nodes'))return {body:{items:[],cursor:null}};
  if(url.pathname.endsWith('/directories'))return {body:{id:'folder-uuid-001',name:JSON.parse(init.body).name,parent_directory_id:'libdir_root',is_root:false}};
  if(url.pathname.endsWith('/move'))return {body:{success:true}};
  throw new Error('Unexpected request '+url.pathname);
};
const authHeaders={ authorization:'demo-not-a-real-credential', 'chatgpt-account-id':'account-test' };
async function ready(h) {
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes', {method:'GET',headers:authHeaders});
  assert.ok(h.messages.find(m=>m.type==='gptlm:auth-ready'));
}

test('confirmed native folder creation preserves UUID folder ID and root parent returned by server', async () => {
 const h=harness(baseResolver);await ready(h);
 h.request('gptlm:create-folder',{requestId:'create1',name:'Reports',parentDirectoryId:null});
 const result=await h.until('gptlm:folder-created');
 assert.equal(result.requestId,'create1');assert.equal(result.item.id,'folder-uuid-001');
 assert.equal(result.item.kind,'folder');assert.equal(result.item.parentDirectoryId,'libdir_root');
 const sent=h.requests.find(r=>r.method==='POST');
 assert.equal(sent.path,'/backend-api/files/library/directories');
 assert.deepEqual(JSON.parse(sent.body),{name:'Reports',parent_directory_id:null});
 assert.equal(sent.headers.get('authorization'),authHeaders.authorization);
 assert.equal(sent.headers.get('x-openai-target-path'),sent.path);
});

test('nested folder POST retains requested parent ID', async()=>{
 const h=harness(baseResolver);await ready(h);
 h.request('gptlm:create-folder',{requestId:'create2',name:'Nested',parentDirectoryId:'folder-uuid-001'});
 await h.until('gptlm:folder-created');
 assert.equal(JSON.parse(h.requests.find(r=>r.method==='POST').body).parent_directory_id,'folder-uuid-001');
});



test('files inside non-libdir server folders can be deleted', async()=>{
 const h=harness((url,init)=>url.pathname.includes('/delete_stream')
   ? {body:{event:'file.deletion.completed',progress:100,message:'Deleted'}}
   : url.pathname.endsWith('/nodes') ? {body:{items:[{id:'libfile_inside',file_id:'file_inside',parent_directory_id:'folder-uuid-001',name:'Inside.pdf',kind:'file'}],cursor:null}}
   : baseResolver(url,init));
 await ready(h);
 h.request('gptlm:delete',{requestId:'delete-inside-folder',concurrency:1,maxRetries:0,items:[{
   id:'libfile_inside',remoteToken:'libfile_inside',fileId:'file_inside',
   parentDirectoryId:'folder-uuid-001',name:'Inside.pdf'
 }]});
 const result=await h.untilWhere('gptlm:delete-complete',p=>p.requestId==='delete-inside-folder');
 assert.equal(result.deleted,1);assert.equal(result.failed,0);
 const request=h.requests.find(r=>r.path.includes('/delete_stream'));
 assert.ok(request);
 assert.equal(request.query.get('file_id'),'file_inside');
 assert.equal(request.query.get('parent_directory_id'),'folder-uuid-001');
});
test('PATCH uses the confirmed file-move body; no earlier optimistic acknowledgement', async()=>{
 const h=harness(baseResolver);await ready(h);
 h.request('gptlm:move-files',{requestId:'move1',fileIds:['libfile_file1','libfile_file1','libfile_file2'],directoryId:'folder-uuid-001'});
 const completed=await h.until('gptlm:move-complete');
 assert.deepEqual(Array.from(completed.completed).sort(), ['libfile_file1','libfile_file2']);
 assert.equal(completed.failed.length,0);
 const moves=h.requests.filter(r=>r.method==='PATCH');assert.equal(moves.length,2);
 for(const move of moves) {
  assert.match(move.path,/^\/backend-api\/files\/library\/files\/libfile_file[12]\/move$/);
  assert.deepEqual(JSON.parse(move.body),{directory_id:'folder-uuid-001'});
  assert.equal(move.headers.get('x-openai-target-path'),move.path);
 }
 assert.equal(h.messages.filter(m=>m.type==='gptlm:file-moved').length,2);
});

test('failures are reported without showing a file as moved', async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/move')?{status:403,body:{success:false}}:baseResolver(url,init));await ready(h);
 h.request('gptlm:move-files',{requestId:'fail1',fileIds:['libfile_file1'],directoryId:'folder-uuid-001'});
 const result=await h.until('gptlm:move-complete');
 assert.equal(result.completed.length,0);assert.equal(result.failed.length,1);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:file-moved').length,0);
});

test('invalid folder names and invalid remote IDs never issue write requests',async()=>{
 const h=harness(baseResolver);await ready(h);
 h.request('gptlm:create-folder',{requestId:'bad1',name:'bad/name',parentDirectoryId:null});await h.until('gptlm:folder-error');
 h.request('gptlm:move-files',{requestId:'bad2',fileIds:['../invalid'],directoryId:'folder-uuid-001'});await h.until('gptlm:move-error');
 assert.equal(h.requests.filter(r=>r.method==='POST'||r.method==='PATCH').length,0);
});

test('native folder create and file move are observed when user acts through the site',async()=>{
 const h=harness(baseResolver);await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/directories',{method:'POST',headers:authHeaders,body:JSON.stringify({name:'Native',parent_directory_id:null})});
 await h.until('gptlm:folder-created');
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/files/libfile_file1/move',{method:'PATCH',headers:authHeaders,body:JSON.stringify({directory_id:'folder-uuid-001'})});
 await h.until('gptlm:file-moved');
});


test('mutation UI receives no success before the server responds',async()=>{
 let finish;
 const gate = new Promise(resolve=>finish=resolve);
 const h=harness((url,init)=>url.pathname.endsWith('/move')?gate:baseResolver(url,init));
 await ready(h);
 h.request('gptlm:move-files',{requestId:'pending',fileIds:['libfile_file1'],directoryId:'folder-uuid-001'});
 await new Promise(resolve=>setTimeout(resolve,12));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:file-moved').length,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:move-complete').length,0);
 finish({body:{success:true}});
 const result=await h.until('gptlm:move-complete');
 assert.equal(result.completed.length,1);
});

test('native PATCH with a Request body is observed',async()=>{
 const h=harness(baseResolver);await ready(h);
 await h.window.fetch(new Request('https://chatgpt.com/backend-api/files/library/files/libfile_file1/move',{
  method:'PATCH',headers:authHeaders,body:JSON.stringify({directory_id:'folder-uuid-001'})}));
 const moved=await h.until('gptlm:file-moved');
 assert.equal(moved.id,'libfile_file1');
 assert.equal(moved.directoryId,'folder-uuid-001');
});

test('confirmed folder rename sends PATCH with name only',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001')
   ? {body:{id:'folder-uuid-001',name:'Renamed',parent_directory_id:'libdir_root',is_root:false}}
   :baseResolver(url,init));await ready(h);
 h.request('gptlm:update-folder',{requestId:'rename1',folderId:'folder-uuid-001',name:' Renamed '});
 const result=await h.until('gptlm:folder-updated');
 assert.equal(result.requestId,'rename1');
 assert.equal(result.item.name,'Renamed');
 assert.equal(result.item.parentDirectoryId,'libdir_root');
 const patch=h.requests.find(r=>r.method==='PATCH');
 assert.equal(patch.path,'/backend-api/files/library/directories/folder-uuid-001');
 assert.deepEqual(JSON.parse(patch.body),{name:'Renamed'});
 assert.equal(patch.headers.get('x-openai-target-route'),'/backend-api/files/library/directories/{directory_id}');
});

test('confirmed folder relocation sends parent ID only',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001')
   ? {body:{id:'folder-uuid-001',name:'Reports',parent_directory_id:'libdir_other',is_root:false}}
   :baseResolver(url,init));await ready(h);
 h.request('gptlm:update-folder',{requestId:'movefolder',folderId:'folder-uuid-001',parentDirectoryId:'libdir_other'});
 const changed=await h.until('gptlm:folder-updated');
 assert.equal(changed.item.parentDirectoryId,'libdir_other');
 assert.deepEqual(JSON.parse(h.requests.find(r=>r.method==='PATCH').body),{parent_directory_id:'libdir_other'});
});

test('folder change with mismatched server confirmation never updates the explorer',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001')
   ? {body:{id:'folder-uuid-001',name:'Original',parent_directory_id:'libdir_root',is_root:false}}
   :baseResolver(url,init));await ready(h);
 h.request('gptlm:update-folder',{requestId:'rejected',folderId:'folder-uuid-001',name:'Renamed'});
 const failed=await h.until('gptlm:folder-error');
 assert.equal(failed.requestId,'rejected');
 assert.equal(h.messages.filter(r=>r.type==='gptlm:folder-updated').length,0);
});

test('root mutation, self-parenting and two-field PATCH are rejected before network',async()=>{
 const h=harness(baseResolver);await ready(h);
 const invalid=[
  {folderId:'folder-uuid-001',parentDirectoryId:'folder-uuid-001'},
  {folderId:'folder-uuid-001',name:'A',parentDirectoryId:'libdir_other'},
  {folderId:'folder-uuid-001',name:'bad/name'}
 ];
 for (let index=0;index<invalid.length;index++) {
  h.request('gptlm:update-folder',{requestId:'invalid'+index,...invalid[index]});
  await h.until('gptlm:folder-error');
 }
 assert.equal(h.requests.filter(r=>r.method==='PATCH').length,0);
});

test('native folder rename through fetch is observed without a duplicate extension mutation',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001')
   ? {body:{id:'folder-uuid-001',name:'Renamed',parent_directory_id:'libdir_root',is_root:false}}
   :baseResolver(url,init));await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/directories/folder-uuid-001',{
   method:'PATCH',headers:authHeaders,body:JSON.stringify({name:'Renamed'})});
 const changed=await h.until('gptlm:folder-updated');
 assert.equal(changed.item.id,'folder-uuid-001');
 assert.equal(changed.requestId,'');
 assert.equal(h.requests.filter(r=>r.method==='PATCH').length,1);
});

test('Project Sources refresh only after project file attachment response confirms file IDs',async()=>{
 const h=harness((url,init)=>{
  if(url.pathname.endsWith('/nodes'))return {body:{items:[],cursor:null}};
  if(url.pathname.endsWith('/files') && url.pathname.startsWith('/backend-api/projects/')) {
   return {body:{resource:{gizmo:{id:'g-p-test'},files:[{file_id:'file_abc',name:'Test.txt'}]}}};
  }
  if(url.pathname==='/backend-api/files')return {body:{status:'success',file_id:'file_abc',upload_url:'[redacted]'}};
  return baseResolver(url,init);
 });await ready(h);
 const path='https://chatgpt.com/backend-api/projects/g-p-test/files';
 await h.window.fetch('https://chatgpt.com/backend-api/files',{method:'POST',headers:authHeaders,
   body:JSON.stringify({file_name:'Test.txt',file_size:50})});
 await new Promise(resolve=>setTimeout(resolve,8));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:project-attachment-confirmed').length,0);
 await h.window.fetch(path,{method:'POST',headers:authHeaders,body:JSON.stringify({files:[{file_id:'file_abc'}]})});
 const confirmed=await h.until('gptlm:project-attachment-confirmed');
 assert.equal(confirmed.projectId,'g-p-test');
});

test('Project Source attachment partial confirmation does not report success',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/nodes')?{body:{items:[],cursor:null}}:
   {body:{resource:{gizmo:{id:'g-p-test'},files:[{file_id:'file_first'}]}}});await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/projects/g-p-test/files',{method:'POST',headers:authHeaders,
  body:JSON.stringify({files:[{file_id:'file_first'},{file_id:'file_missing'}]})});
 await new Promise(resolve=>setTimeout(resolve,8));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:project-attachment-confirmed').length,0);
});

test('a delayed Library response from a previous account is ignored',async()=>{
 let finish;
 const gate=new Promise(resolve=>finish=resolve);
 const h=harness((url,init)=>url.pathname.endsWith('/nodes')?gate:baseResolver(url,init));
 const pending=h.window.fetch('https://chatgpt.com/backend-api/files/library/nodes',{
  method:'GET',headers:authHeaders});
 h.document.documentElement.dataset.themeAccountId='account-other';
 finish({body:{items:[{kind:'file',id:'libfile_old',file_id:'file_old',name:'Old.pdf',parent_directory_id:'libdir_root'}],cursor:null}});
 await pending;
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:observed-page').length,0);
 h.request('gptlm:auth-status',{});
 const status=h.messages.find(m=>m.type==='gptlm:auth-status');
 assert.equal(status.payload.ready,false);
});

test('a delayed folder mutation from a previous account does not update the next account',async()=>{
 let finish;
 const gate=new Promise(resolve=>finish=resolve);
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001')?gate:baseResolver(url,init));await ready(h);
 const pending=h.window.fetch('https://chatgpt.com/backend-api/files/library/directories/folder-uuid-001',{
  method:'PATCH',headers:authHeaders,body:JSON.stringify({name:'Changed'})});
 h.document.documentElement.dataset.themeAccountId='account-other';
 finish({body:{id:'folder-uuid-001',name:'Changed',parent_directory_id:'libdir_root',is_root:false}});
 await pending;
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:folder-updated').length,0);
});

test('Project upload handoff chooses the labeled Add sources button, not an arbitrary Project action',async()=>{
 const h=harness(baseResolver);
 let add=0, wrong=0;
 const surface={querySelectorAll:()=>[
  {getAttribute:()=>'',textContent:'Delete project',click:()=>wrong++},
  {getAttribute:()=>'',textContent:'Add sources',click:()=>add++}
 ]};
 h.document.getElementById=()=>null;
 h.document.querySelector=(selector)=>selector.includes('data-project-home-sources-surface')?surface:null;
 h.request('gptlm:open-project-sources',{});
 assert.equal(add,1);
 assert.equal(wrong,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:project-upload-error').length,0);
});

test('Project upload handoff fails closed when all native button targets are ambiguous',async()=>{
 const h=harness(baseResolver);
 let clicks=0;
 const surface={querySelectorAll:()=>[
  {getAttribute:()=>'',textContent:'Settings',click:()=>clicks++},
  {getAttribute:()=>'',textContent:'Details',click:()=>clicks++}
 ]};
 h.document.getElementById=()=>null;
 h.document.querySelector=(selector)=>selector.includes('data-project-home-sources-surface')?surface:null;
 h.request('gptlm:open-project-sources',{});
 assert.equal(clicks,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:project-upload-error').length,1);
});

test('extension-issued Library writes ignore confirmations delivered after account switch', async()=>{
  for (const scenario of [
    {type:'gptlm:create-folder',payload:{name:'Old folder',parentDirectoryId:null},suffix:'/directories',event:'gptlm:folder-created',result:{id:'folder-uuid-001',name:'Old folder',parent_directory_id:'libdir_root',is_root:false}},
    {type:'gptlm:update-folder',payload:{folderId:'folder-uuid-001',name:'Old rename'},suffix:'/folder-uuid-001',event:'gptlm:folder-updated',result:{id:'folder-uuid-001',name:'Old rename',parent_directory_id:'libdir_root',is_root:false}},
    {type:'gptlm:move-files',payload:{fileIds:['libfile_file1','libfile_file2'],directoryId:'folder-uuid-001'},suffix:'/move',event:'gptlm:file-moved',result:{success:true}}
  ]) {
    let finish;
    const gate=new Promise(resolve=>finish=resolve);
    const h=harness((url,init)=>url.pathname.endsWith(scenario.suffix)?gate:baseResolver(url,init));
    await ready(h);
    h.request(scenario.type,{requestId:'old-account',...scenario.payload});
    await new Promise(resolve=>setTimeout(resolve,5));
    h.document.documentElement.dataset.themeAccountId='account-other';
    finish({body:scenario.result});
    await new Promise(resolve=>setTimeout(resolve,18));
    assert.equal(h.messages.filter(m=>m.type===scenario.event).length,0,scenario.type);
    assert.equal(h.messages.filter(m=>m.type==='gptlm:move-complete').length,0,scenario.type);
    assert.equal(h.requests.filter(r=>r.method==='POST'||r.method==='PATCH').length,scenario.type==='gptlm:move-files' ? 2 : 1,scenario.type);
  }
});

test('opening a folder loads its own paginated /nodes listing, not the breadcrumb endpoint', async () => {
  const h = harness((url, init) => {
    if (url.pathname.endsWith('/nodes') && url.searchParams.has('parent_directory_id')) {
      if (!url.searchParams.has('cursor')) return {body: {items: [
        {kind:'file',id:'libfile_inside1',file_id:'file_inside1',name:'Inside.pdf',mime_type:'application/pdf'}
      ],cursor:'next-folder-page'}};
      return {body: {items: [
        {kind:'file',id:'libfile_inside2',file_id:'file_inside2',name:'Another.md',parent_directory_id:'folder-uuid-001'}
      ],cursor:null}};
    }
    return baseResolver(url, init);
  });
  await ready(h);
  h.request('gptlm:load-folder', {requestId:'list1',folderId:'folder-uuid-001'});
  const complete = await h.until('gptlm:folder-loaded');
  assert.equal(complete.requestId,'list1');
  assert.deepEqual([...complete.ids].sort(), ['libfile_inside1','libfile_inside2']);
  const pages = h.messages.filter(m=>m.type==='gptlm:folder-page');
  assert.equal(pages.length, 2);
  assert.equal(pages[0].payload.items[0].parentDirectoryId,'folder-uuid-001');
  assert.equal(pages[0].payload.items[0].parentDirectoryKnown,true);
  const requested = h.requests.filter(r=>r.query.has('parent_directory_id'));
  assert.equal(requested.length,2);
  assert.ok(requested.every(r=>r.path==='/backend-api/files/library/nodes'));
  assert.equal(requested[0].query.get('parent_directory_id'),'folder-uuid-001');
  assert.equal(requested[0].headers.get('authorization'),authHeaders.authorization);
});

test('folder refresh fetches only actual folders and never clears cache on an empty page', async () => {
  const h = harness((url,init)=>url.pathname.endsWith('/nodes') ? {body:{items:[
    {kind:'directory',id:'folder-uuid-001',name:'Reports',parent_directory_id:'libdir_root'},
    {kind:'file',id:'libfile_ignored',file_id:'file_ignored',name:'Ignored.txt'}
  ],cursor:null}} : baseResolver(url,init));
  await ready(h);
  h.request('gptlm:refresh-folders',{});
  await h.until('gptlm:folders-refreshed');
  const batches=h.messages.filter(m=>m.type==='gptlm:observed-page');
  assert.ok(batches.some(m=>m.payload.items.some(i=>i.kind==='folder')));
  const refresh=h.requests.find(r=>r.query.get('include_files')==='false');
  assert.ok(refresh);
  assert.equal(refresh.query.has('parent_directory_id'),false);
});

test('image thumbnail endpoint is JSON that resolves to a signed image URL',async()=>{
  const h=harness((url,init)=>url.pathname.endsWith('/thumbnail')
    ? {body:{thumbnail_url:'https://images.example.invalid/signed-image.png?sig=example'}} : baseResolver(url,init));
  await ready(h);
  h.request('gptlm:thumbnail',{id:'libfile_image1'});
  const result=await h.until('gptlm:thumbnail-result');
  assert.equal(result.id,'libfile_image1');
  assert.equal(result.url,'https://images.example.invalid/signed-image.png?sig=example');
  const fetched=h.requests.find(r=>r.path.endsWith('/thumbnail'));
  assert.equal(fetched.headers.get('authorization'),authHeaders.authorization);
  assert.equal(fetched.path,'/backend-api/files/library/files/libfile_image1/thumbnail');
});

test('native successful DELETE of a directory updates the cache only after its response',async()=>{
  let finish;
  const gate=new Promise(resolve=>finish=resolve);
  const h=harness((url,init)=>init.method==='DELETE'?gate:baseResolver(url,init));await ready(h);
  const pending=h.window.fetch('https://chatgpt.com/backend-api/files/library/directories/folder-uuid-001',{
    method:'DELETE',headers:authHeaders});
  await new Promise(resolve=>setTimeout(resolve,12));
  assert.equal(h.messages.filter(m=>m.type==='gptlm:folder-deleted').length,0);
  finish({body:{success:true}});
  await pending;
  const result=await h.until('gptlm:folder-deleted');
  assert.equal(result.id,'folder-uuid-001');
});

test('invalid thumbnail ID never makes an authenticated request',async()=>{
 const h=harness(baseResolver);await ready(h);
 h.request('gptlm:thumbnail',{id:'../bad'});
 await new Promise(resolve=>setTimeout(resolve,6));
 assert.equal(h.requests.filter(r=>r.path.includes('thumbnail')).length,0);
});

// Request and confirmation structures are based on the 2026-09-27 diagnostic.
// The recorder redacts enum literals; the page hook learns the real target type
// from the native favorites-status call, then uses it for future writes.
test('native POST favorite uses the observed target-ref type and waits for a matching favorite_id',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status')) return {body:{items:[{target_ref:{type:'native_file_type',library_file_id:'libfile_test1'},availability:'available',favorite:null}]}};
   if(url.pathname.endsWith('/favorites')){
     const ref=JSON.parse(init.body).target_ref;
     return {body:{favorite_id:'fav_captured1',target_ref:ref,created_at:'2026-09-27T17:25:12Z'}};
   }
   return baseResolver(url,init);
 });await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites/status',{
   method:'POST',headers:authHeaders,body:JSON.stringify({target_refs:[{type:'native_file_type',library_file_id:'libfile_seen'}]})
 }).catch(()=>{}); // Native type observation happens even when this mocked route is missing.
 h.request('gptlm:set-favorite',{requestId:'favcreate',id:'libfile_test1',favorite:true});
 const result=await h.until('gptlm:favorite-changed');
 assert.equal(result.requestId,'favcreate'); assert.equal(result.favorite,true); assert.equal(result.favoriteId,'fav_captured1');
 const write=h.requests.find(r=>r.path==='/backend-api/files/library/favorites' && r.method==='POST');
 assert.equal(JSON.parse(write.body).target_ref.type,'native_file_type');
 assert.equal(JSON.parse(write.body).target_ref.library_file_id,'libfile_test1');
 assert.equal(write.headers.get('x-openai-target-route'),null);
});

test('unfavorite deletes the recorded favorite_id, not the library_file_id, after HTTP 204',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname==='/backend-api/files/library/favorites/status')return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_one'},favorite:{favorite_id:'fav_server_one'}}]}};
   if(url.pathname==='/backend-api/files/library/favorites/fav_server_one')return {status:204};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'favremove',id:'libfile_one',favorite:false});
 const result=await h.until('gptlm:favorite-changed');
 assert.equal(result.favorite,false); assert.equal(result.favoriteId,'');
 const deletion=h.requests.find(r=>r.method==='DELETE');
 assert.equal(deletion.path,'/backend-api/files/library/favorites/fav_server_one');
 assert.equal(deletion.headers.get('x-openai-target-route'),null);
 assert.equal(h.requests.filter(r=>r.method==='POST' && r.path.endsWith('/favorites/status')).length,1);
});

test('freshly created favorite survives stale status/listing and unstarrs with its confirmed ID',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='POST') {
     return {body:{favorite_id:'fav_just_created',target_ref:JSON.parse(init.body).target_ref}};
   }
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='GET')return {body:{items:[],cursor:null}};
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_new'},favorite:null}]}};
   if(url.pathname.endsWith('/fav_just_created'))return {status:204};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'make-new',id:'libfile_new',favorite:true});
 const created=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='make-new');
 assert.equal(created.favoriteId,'fav_just_created');
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites/status',{
   method:'POST',headers:authHeaders,body:JSON.stringify({target_refs:[{type:'library_file',library_file_id:'libfile_new'}]})});
 h.request('gptlm:get-favorites',{});
 const snapshot=await h.until('gptlm:favorites-snapshot');
 assert.ok(snapshot.ids.includes('libfile_new'));
 assert.ok(snapshot.entries.some(item=>item.id==='libfile_new' && item.favoriteId==='fav_just_created'));
 h.request('gptlm:set-favorite',{requestId:'remove-new',id:'libfile_new',favorite:false,favoriteId:created.favoriteId});
 const removed=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='remove-new');
 assert.equal(removed.favorite,false);
 assert.equal(h.requests.filter(r=>r.method==='DELETE' && r.path.endsWith('/fav_just_created')).length,1);
});

test('missing favorite ID is recovered from paginated native favorites when status is null',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_missing'},favorite:null}]}};
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='GET') {
     return url.searchParams.has('cursor') ? {body:{items:[{favorite_id:'fav_found_page2',target_ref:{type:'library_file',library_file_id:'libfile_missing'}}],cursor:null}}
      : {body:{items:[{favorite_id:'fav_someone_else',target_ref:{type:'library_file',library_file_id:'libfile_other'}}],cursor:'cursor-page-two'}};
   }
   if(url.pathname.endsWith('/fav_found_page2'))return {status:204};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'recover',id:'libfile_missing',favorite:false});
 const result=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='recover');
 assert.equal(result.favorite,false);
 assert.equal(h.requests.filter(r=>r.method==='GET' && r.path.endsWith('/favorites')).length,2);
 assert.equal(h.requests.filter(r=>r.method==='DELETE' && r.path.endsWith('/fav_found_page2')).length,1);
});

test('stale favorite record 404 retries once with a fresh listing ID',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/fav_old'))return {status:404,body:{success:false}};
   if(url.pathname.endsWith('/fav_new'))return {status:204};
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='GET')return {body:{items:[{favorite_id:'fav_new',target_ref:{type:'library_file',library_file_id:'libfile_changed'}}],cursor:null}};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'retry',id:'libfile_changed',favorite:false,favoriteId:'fav_old'});
 const result=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='retry');
 assert.equal(result.favorite,false);
 assert.deepEqual(h.requests.filter(r=>r.method==='DELETE').map(r=>r.path),[
   '/backend-api/files/library/favorites/fav_old','/backend-api/files/library/favorites/fav_new']);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/favorites/status')).length,0);
});

test('favorite already deleted in another tab reconciles after a 404 and complete empty listing',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/fav_just_gone'))return {status:404,body:{success:false}};
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='GET')return {body:{items:[],cursor:null}};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'already-absent',id:'libfile_gone',favorite:false,favoriteId:'fav_just_gone'});
 const result=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='already-absent');
 assert.equal(result.favorite,false);
 assert.equal(h.requests.filter(r=>r.method==='DELETE').length,1);
 assert.equal(h.requests.filter(r=>r.method==='GET' && r.path.endsWith('/favorites')).length,1);
});

test('queued extension action from a previous account cannot mutate the new account',async()=>{
 const h=harness(baseResolver);await ready(h);
 h.document.documentElement.dataset.themeAccountId='account-other';
 h.request('gptlm:set-favorite',{requestId:'old-account',id:'libfile_one',favorite:true},'account-test');
 await new Promise(r=>setTimeout(r,12));
 assert.equal(h.requests.filter(r=>r.method==='POST').length,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:favorite-changed').length,0);
});

test('favorite reconciliation removes a stale local star when server confirms no record',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_absent'},favorite:null}]}};
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='GET')return {body:{items:[],cursor:null}};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'not-found',id:'libfile_absent',favorite:false});
 const result=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='not-found');
 assert.equal(result.favorite,false);
 assert.equal(h.requests.filter(r=>r.method==='DELETE').length,0);
});

test('a failed unfavorite does not post success',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_one'},favorite:{favorite_id:'fav_one'}}]}};
   if(url.pathname.endsWith('/fav_one'))return {status:403,body:{success:false}};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'favfail',id:'libfile_one',favorite:false});
 const error=await h.until('gptlm:favorite-error');
 assert.equal(error.requestId,'favfail');
 assert.equal(h.messages.some(m=>m.type==='gptlm:favorite-changed'),false);
});

test('favorite creation rejects a mismatched confirmation and does not show a star',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/favorites') ?
   {body:{favorite_id:'fav_one',target_ref:{type:'library_file',library_file_id:'libfile_other'}}}:baseResolver(url,init));
 await ready(h);
 h.request('gptlm:set-favorite',{requestId:'mismatch',id:'libfile_one',favorite:true});
 await h.until('gptlm:favorite-error');
 assert.equal(h.messages.some(m=>m.type==='gptlm:favorite-changed'),false);
});

test('a pending folder DELETE has no success until the server confirms {success:true}',async()=>{
 let resolve;
 const gate=new Promise(r=>resolve=r);
 const h=harness((url,init)=>url.pathname.endsWith('/folder-uuid-001') && init.method==='DELETE' ? gate :baseResolver(url,init));
 await ready(h);
 h.request('gptlm:delete-folder',{requestId:'del1',folderId:'folder-uuid-001'});
 await new Promise(r=>setTimeout(r,12));
 assert.equal(h.messages.some(m=>m.type==='gptlm:folder-deleted'),false);
 resolve({body:{success:true}});
 const result=await h.until('gptlm:folder-deleted');
 assert.equal(result.requestId,'del1'); assert.equal(result.id,'folder-uuid-001');
 const deletion=h.requests.find(r=>r.method==='DELETE');
 assert.equal(deletion.path,'/backend-api/files/library/directories/folder-uuid-001');
 assert.equal(deletion.headers.get('x-openai-target-route'),'/backend-api/files/library/directories/{directory_id}');
});

test('failed folder deletion preserves the folder and reports an error',async()=>{
 const h=harness((url,init)=>init.method==='DELETE'?{status:200,body:{success:false}}:baseResolver(url,init));await ready(h);
 h.request('gptlm:delete-folder',{requestId:'delfail',folderId:'folder-uuid-001'});
 const error=await h.until('gptlm:folder-delete-error');
 assert.equal(error.requestId,'delfail');assert.equal(h.messages.some(m=>m.type==='gptlm:folder-deleted'),false);
});

test('native favorite mutations propagate when using ChatGPT outside the extension',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname==='/backend-api/files/library/favorites' && init.method==='POST')return {body:{favorite_id:'fav_a',target_ref:{type:'library_file',library_file_id:'libfile_a'}}};
   if(url.pathname.endsWith('/fav_a') && init.method==='DELETE')return {status:204};
   return baseResolver(url,init);
 });await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites',{method:'POST',headers:authHeaders,
   body:JSON.stringify({target_ref:{type:'library_file',library_file_id:'libfile_a'}})});
 await h.until('gptlm:favorite-changed');
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites/fav_a',{method:'DELETE',headers:authHeaders});
 await new Promise(r=>setTimeout(r,12));
 const results=h.messages.filter(m=>m.type==='gptlm:favorite-changed').map(m=>m.payload.favorite);
 assert.deepEqual(results,[true,false]);
});

test('a late favorite confirmation from a previous account cannot update the new account',async()=>{
 let resolve;
 const gate=new Promise(r=>resolve=r);
 const h=harness((url,init)=>url.pathname.endsWith('/favorites') ? gate : baseResolver(url,init));
 await ready(h);
 h.request('gptlm:set-favorite',{requestId:'account-star',id:'libfile_one',favorite:true});
 await new Promise(r=>setTimeout(r,8));
 h.document.documentElement.dataset.themeAccountId='account-other';
 resolve({body:{favorite_id:'fav_one',target_ref:{type:'library_file',library_file_id:'libfile_one'}}});
 await new Promise(r=>setTimeout(r,12));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:favorite-changed').length,0);
});

test('a late folder deletion from a previous account cannot invalidate the new account',async()=>{
 let resolve;
 const gate=new Promise(r=>resolve=r);
 const h=harness((url,init)=>init.method==='DELETE' ? gate : baseResolver(url,init));
 await ready(h);
 h.request('gptlm:delete-folder',{requestId:'account-delete',folderId:'folder-uuid-001'});
 await new Promise(r=>setTimeout(r,8));
 h.document.documentElement.dataset.themeAccountId='account-other';
 resolve({body:{success:true}});
 await new Promise(r=>setTimeout(r,12));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:folder-deleted').length,0);
});

test('observed root directories and explicitly tagged root deletion are both protected',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/nodes')
   ? {body:{items:[{kind:'directory',id:'libdir_root',is_root:true,name:'Library'}],cursor:null}}
   :baseResolver(url,init));
 await ready(h);
 await h.until('gptlm:observed-page');
 h.request('gptlm:delete-folder',{requestId:'root1',folderId:'libdir_root'});
 await h.until('gptlm:folder-delete-error');
 h.request('gptlm:delete-folder',{requestId:'root2',folderId:'folder-uuid-001',isRoot:true});
 await new Promise(r=>setTimeout(r,12));
 assert.equal(h.requests.filter(r=>r.method==='DELETE').length,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:folder-delete-error').length,2);
});

test('native nodes listing hydrates second-page previews without per-file null lookups', async () => {
 const cursor='next-cursor-123456';
 const h=harness((url,init)=> {
   if(url.pathname.endsWith('/nodes')) {
     if(!url.searchParams.has('hydrate_folder_thumbnails'))return {body:{items:[],cursor:null}};
     const image=n=>({kind:'file',id:`libfile_image${n}`,file_id:`file_image${n}`,name:`Image ${n}.png`,
       mime_type:'image/png',thumbnail_url:`https://chatgpt.com/thumb-${n}.png?sig=mock`});
     return url.searchParams.get('cursor')===cursor ? {body:{items:[image(150)],cursor:null}}
       :{body:{items:[image(1)],cursor}};
   }
   if(url.pathname.endsWith('/thumbnail'))return {body:{thumbnail_url:null}};
   throw Error('No image-category POST should be needed');
 });
 await ready(h);
 h.request('gptlm:thumbnail',{id:'libfile_image150'});
 await h.until('gptlm:thumbnail-error');
 h.request('gptlm:refresh-image-previews',{requestId:'native-cycle',ids:['libfile_image150']});
 const result=await h.until('gptlm:image-preview-complete');
 assert.equal(result.pages,2);
 assert.deepEqual(h.messages.filter(m=>m.type==='gptlm:image-preview-page').flatMap(m=>m.payload.items).map(i=>i.id),['libfile_image1','libfile_image150']);
 assert.equal(h.requests.filter(r=>r.path==='/backend-api/files/library').length,0);
 const calls=h.requests.filter(r=>r.path.endsWith('/nodes'));
 assert.equal(calls.length,3);
 assert.equal(calls[1].headers.get('authorization'),authHeaders.authorization);
 assert.equal(calls[1].query.get('hydrate_folder_thumbnails'),'true');
 assert.equal(calls[2].query.get('cursor'),cursor);
});

test('native nodes unavailable falls back to image-category POST',async()=>{
 const h=harness((url,init)=> {
  if(url.pathname.endsWith('/nodes'))return url.searchParams.has('hydrate_folder_thumbnails')
    ? {status:422,body:{message:'unsupported'}} : {body:{items:[],cursor:null}};
  if(url.pathname==='/backend-api/files/library')return {body:{items:[{kind:'file',id:'libfile_image2',file_id:'file_image2',
    name:'Old.png',mime_type:'image/png',thumbnail_url:'https://chatgpt.com/img-old.png'}],cursor:null}};
  return baseResolver(url,init);
 });
 await ready(h);
 // Observe the native POST shape first; the preview fallback reuses its auth.
 await h.window.fetch('https://chatgpt.com/backend-api/files/library',{method:'POST',headers:authHeaders,
   body:JSON.stringify({categories:['image'],cursor:null})});
 h.request('gptlm:refresh-image-previews',{requestId:'fallback',ids:['libfile_image2']});
 await h.until('gptlm:image-preview-complete');
 assert.ok(h.messages.some(m=>m.type==='gptlm:image-preview-page'&&m.payload.items.some(i=>i.id==='libfile_image2')));
 assert.equal(h.requests.filter(r=>r.path==='/backend-api/files/library').length,2);
});

test('native preview hydration recognizes image category or extension when MIME is omitted',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/nodes')
   ? {body:{items:[
     {kind:'file',id:'libfile_category',file_id:'file_category',name:'Category',library_file_category:'image',thumbnail_url:'https://chatgpt.com/img-category.png'},
     {kind:'file',id:'libfile_extension',file_id:'file_extension',name:'Screenshot.webp',thumbnail_url:'https://chatgpt.com/img-extension.webp'},
     {kind:'file',id:'libfile_document',file_id:'file_document',name:'Report.txt',thumbnail_url:'https://chatgpt.com/not-an-image'}
   ],cursor:null}} : baseResolver(url,init));
 await ready(h);
 h.request('gptlm:refresh-image-previews',{requestId:'mime-omitted',ids:['libfile_category','libfile_extension']});
 await h.until('gptlm:image-preview-complete');
 const ids=h.messages.filter(m=>m.type==='gptlm:image-preview-page').flatMap(m=>m.payload.items).map(i=>i.id);
 assert.deepEqual(ids,['libfile_category','libfile_extension']);
});

test('native preview hydration stops on authorization errors without a POST fallback',async()=>{
 const h=harness((url,init)=>url.pathname.endsWith('/nodes')
   ? url.searchParams.has('hydrate_folder_thumbnails') ? {status:403,body:{message:'Forbidden'}} : baseResolver(url,init)
   :baseResolver(url,init));
 await ready(h);
 h.request('gptlm:refresh-image-previews',{requestId:'denied',ids:['libfile_image2']});
 const error=await h.until('gptlm:image-preview-error');
 assert.match(error.error,/403/);
 assert.equal(h.requests.filter(r=>r.path==='/backend-api/files/library').length,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:image-preview-complete').length,0);
});

test('native preview stream from a prior account cannot update a new account',async()=>{
 let release; const waiting=new Promise(resolve=>release=resolve);
 const h=harness((url,init)=>url.pathname.endsWith('/nodes') && url.searchParams.has('hydrate_folder_thumbnails')
   ? waiting:baseResolver(url,init));
 await ready(h);
 h.request('gptlm:refresh-image-previews',{requestId:'old-account',ids:['libfile_old']});
 await new Promise(resolve=>setTimeout(resolve,6));
 h.document.documentElement.dataset.themeAccountId='other-account';
 h.request('gptlm:auth-status',{});
 release({body:{items:[{kind:'file',id:'libfile_old',file_id:'file_old',name:'Old.png',
   mime_type:'image/png',thumbnail_url:'https://chatgpt.com/old.png'}],cursor:null}});
 await new Promise(resolve=>setTimeout(resolve,22));
 assert.equal(h.messages.filter(m=>m.type==='gptlm:image-preview-page').length,0);
 assert.equal(h.messages.filter(m=>m.type==='gptlm:image-preview-complete').length,0);
});

test('successful native listing with null previews recovers missing file through POST',async()=>{
 const h=harness((url,init)=> {
  if(url.pathname.endsWith('/nodes'))return url.searchParams.has('hydrate_folder_thumbnails')
    ? {body:{items:[{kind:'file',id:'libfile_late',name:'Late.png',mime_type:'image/png',thumbnail_url:null}],cursor:null}}
    :baseResolver(url,init);
  if(url.pathname==='/backend-api/files/library')return {body:{items:[{kind:'file',id:'libfile_late',
    name:'Late.png',mime_type:'image/png',thumbnail_url:'https://chatgpt.com/late.png'}],cursor:null}};
  return baseResolver(url,init);
 });
 await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library',{method:'POST',headers:authHeaders,
   body:JSON.stringify({categories:['image'],cursor:null})});
 h.request('gptlm:refresh-image-previews',{requestId:'post-recover',ids:['libfile_late']});
 await h.until('gptlm:image-preview-complete');
 assert.ok(h.messages.some(m=>m.type==='gptlm:image-preview-page'&&
   m.payload.items.some(i=>i.id==='libfile_late')));
 assert.equal(h.requests.filter(r=>r.path==='/backend-api/files/library').length,2);
});



test('HTTP 200 without favorite_id reconciles through native favorite status',async()=>{
 let statusCalls=0;
 const h=harness((url,init)=>{
  if(url.pathname==='/backend-api/files/library/favorites'&&init.method==='POST')
    return {body:{success:true}};
  if(url.pathname.endsWith('/favorites/status'))
    return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_image1'},availability:'available',
      favorite:++statusCalls === 1 ? null : {favorite_id:'fav_from_status',target_ref:{type:'library_file',library_file_id:'libfile_image1'}}}]}};
  return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'status-confirmed',id:'libfile_image1',favorite:true});
 const result=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='status-confirmed');
 assert.equal(result.favoriteId,'fav_from_status');
 assert.equal(h.requests.filter(r=>r.method==='POST'&&r.path==='/backend-api/files/library/favorites').length,1);
});

test('HTTP 200 without any server favorite record never marks star as confirmed',async()=>{
 const h=harness((url,init)=>{
  if(url.pathname==='/backend-api/files/library/favorites'&&init.method==='POST')return {body:{success:true}};
  if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{target_ref:{type:'library_file',library_file_id:'libfile_absent'},favorite:null}]}};
  if(url.pathname==='/backend-api/files/library/favorites'&&init.method==='GET')return {body:{items:[],cursor:null}};
  return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'not-confirmed',id:'libfile_absent',favorite:true});
 const error=await h.untilWhere('gptlm:favorite-error',p=>p.requestId==='not-confirmed');
 assert.match(error.error,/did not provide or confirm a favorite record/i);
 assert.equal(h.messages.some(m=>m.type==='gptlm:favorite-changed'),false);
 assert.equal(h.requests.filter(r=>r.method==='POST'&&r.path==='/backend-api/files/library/favorites').length,1);
});

test('favorite status hydrates a mixed visible batch with real relationship IDs', async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status')){
     const refs=JSON.parse(init.body).target_refs;
     return {body:{items:refs.map((ref)=>({target_ref:ref,availability:'available',favorite:
       ref.library_file_id==='libfile_saved' ? {favorite_id:'fav_saved',target_ref:ref} : null}))}};
   }
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:check-favorites',{ids:['libfile_saved','libfile_plain','libfile_saved','../../invalid']});
 const result=await h.untilWhere('gptlm:observed-favorites',p=>Array.isArray(p.checkedIds));
 assert.deepEqual([...result.checkedIds],['libfile_saved','libfile_plain']);
 assert.deepEqual([...result.items].map(r=>[r.id,r.favorite,r.favoriteId]),[
   ['libfile_saved',true,'fav_saved'],['libfile_plain',false,'']]);
 assert.deepEqual(JSON.parse(h.requests.find(r=>r.path.endsWith('/favorites/status')).body).target_refs.map(r=>r.library_file_id),
   ['libfile_saved','libfile_plain']);
 assert.equal(h.requests.filter(r=>r.method==='GET'&&r.path.endsWith('/favorites')).length,0);
});

test('an existing native favorite is synchronized without creating a duplicate record',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{
     target_ref:{type:'library_file',library_file_id:'libfile_existing'},availability:'available',
     favorite:{favorite_id:'fav_native',target_ref:{type:'library_file',library_file_id:'libfile_existing'}}}]}};
   if(url.pathname.endsWith('/fav_native'))return {status:204};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'existing',id:'libfile_existing',favorite:true});
 const synced=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='existing');
 assert.equal(synced.favoriteId,'fav_native');
 assert.equal(h.requests.filter(r=>r.method==='POST'&&r.path.endsWith('/favorites')).length,0);
 h.request('gptlm:set-favorite',{requestId:'unstar-existing',id:'libfile_existing',favorite:false});
 const removed=await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='unstar-existing');
 assert.equal(removed.favorite,false);
 assert.equal(h.requests.filter(r=>r.method==='DELETE'&&r.path.endsWith('/fav_native')).length,1);
});

test('favorite creation fails closed if its preflight status is unavailable',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites/status'))return {body:{items:[{
     target_ref:{type:'library_file',library_file_id:'libfile_unknown'},availability:'unavailable',favorite:null}]}};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'unknown',id:'libfile_unknown',favorite:true});
 const error=await h.untilWhere('gptlm:favorite-error',p=>p.requestId==='unknown');
 assert.match(error.error,/could not verify/i);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/favorites')&&r.method==='POST').length,0);
 assert.equal(h.messages.some(m=>m.type==='gptlm:favorite-changed'),false);
});

test('unfavorite requires HTTP 204 or explicit confirmation, not an empty HTTP 200',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/fav_no_confirmation'))return {body:null};
   return baseResolver(url,init);
 });await ready(h);
 h.request('gptlm:set-favorite',{requestId:'no-deletion',id:'libfile_one',favorite:false,favoriteId:'fav_no_confirmation'});
 const error=await h.untilWhere('gptlm:favorite-error',p=>p.requestId==='no-deletion');
 assert.match(error.error,/did not confirm unfavoriting/i);
 assert.equal(h.messages.some(m=>m.type==='gptlm:favorite-changed'),false);
});

test('native HTTP 200 empty favorite DELETE does not remove an observed favorite',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/favorites')&&init.method==='POST')return {body:{favorite_id:'fav_native',target_ref:{type:'library_file',library_file_id:'libfile_native'}}};
   if(url.pathname.endsWith('/fav_native'))return {body:null};
   return baseResolver(url,init);
 });await ready(h);
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites', {method:'POST',headers:authHeaders,
   body:JSON.stringify({target_ref:{type:'library_file',library_file_id:'libfile_native'}})});
 await h.until('gptlm:favorite-changed');
 await h.window.fetch('https://chatgpt.com/backend-api/files/library/favorites/fav_native', {method:'DELETE',headers:authHeaders});
 await new Promise(r=>setTimeout(r,12));
 assert.deepEqual(h.messages.filter(m=>m.type==='gptlm:favorite-changed').map(m=>m.payload.favorite),[true]);
});

test('opaque native favorite IDs reconcile existing stars and persist add/remove without false errors',async()=>{
  const records = new Map([['libfile_old','favorite:v1.old'],['libfile_added','favorite:v1.added']]);
  const h = harness((url,init)=>{
    const method=init.method||'GET';
    if(url.pathname.endsWith('/favorites/status')) {
      const refs=JSON.parse(init.body).target_refs;
      return {body:{items:refs.map(ref=>({target_ref:ref,availability:'available',retryable:false,
        favorite:records.has(ref.library_file_id)? {favorite_id:records.get(ref.library_file_id),target_ref:ref}:null}))}};
    }
    if(url.pathname.endsWith('/favorites') && method==='GET')return {body:{items:[...records].map(([id,favorite_id])=>({favorite_id,target_ref:{type:'library_file',library_file_id:id}})),cursor:null}};
    if(url.pathname.endsWith('/favorites') && method==='POST') {
      const id=JSON.parse(init.body).target_ref.library_file_id;
      if(records.has(id))throw new Error('duplicate server favorite');
      records.set(id,'favorite:v1.created');
      return {body:{favorite_id:'favorite:v1.created',target_ref:{type:'library_file',library_file_id:id}}};
    }
    if(method==='DELETE' && url.pathname.includes('/favorites/')) {
      const id=[...records].find(([,value])=>value===decodeURIComponent(url.pathname.split('/').at(-1)))?.[0];
      if(!id)throw new Error('wrong favorite relationship');
      records.delete(id);return {status:204};
    }
    return baseResolver(url,init);
  });await ready(h);
  h.request('gptlm:set-favorite',{requestId:'remove-opaque',id:'libfile_old',favorite:false,favoriteId:'favorite:v1.old'});
  assert.equal((await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='remove-opaque')).favorite,false);
  assert.ok(!records.has('libfile_old'));
  h.request('gptlm:set-favorite',{requestId:'add-existing',id:'libfile_added',favorite:true});
  assert.equal((await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='add-existing')).favoriteId,'favorite:v1.added');
  h.request('gptlm:set-favorite',{requestId:'add-fresh',id:'libfile_fresh',favorite:true});
  assert.equal((await h.untilWhere('gptlm:favorite-changed',p=>p.requestId==='add-fresh')).favoriteId,'favorite:v1.created');
  assert.deepEqual(h.messages.filter(m=>m.type==='gptlm:favorite-error'),[]);
  assert.equal(h.requests.filter(r=>r.method==='DELETE' && r.path.includes('/favorites/')).length,1);
  assert.equal(h.requests.filter(r=>r.method==='POST' && r.path.endsWith('/favorites')).length,1);
});

test('an empty nested folder emits a confirmed complete listing (not unknown)', async () => {
 const h = harness((url) => url.pathname.endsWith('/nodes') ? {body:{items:[],cursor:null}} : baseResolver(url));
 await ready(h);
 h.request('gptlm:load-folder',{requestId:'empty-scan',folderId:'libdir_empty',tree:true});
 const finished=await h.untilWhere('gptlm:folder-loaded',p=>p.requestId==='empty-scan');
 assert.deepEqual(Array.from(finished.ids),[]);
 assert.equal(h.requests.find(r=>r.query.get('parent_directory_id')==='libdir_empty').query.get('cursor'),null);
});

test('a partial nested folder listing never emits a false completion', async () => {
 const h = harness((url) => {
   if (url.pathname.endsWith('/nodes') && url.searchParams.get('parent_directory_id')==='libdir_partial') {
     if (url.searchParams.get('cursor')) return {body:{items:[],has_more:true}};
     return {body:{items:[{id:'libfile_found',name:'found.txt',file_id:'file_found'}],next_cursor:'next-page'}};
   }
   return baseResolver(url);
 });
 await ready(h);
 h.request('gptlm:load-folder',{requestId:'partial-scan',folderId:'libdir_partial',tree:true});
 const failed=await h.untilWhere('gptlm:folder-load-error',p=>p.requestId==='partial-scan');
 assert.match(failed.error,/Incomplete|pagination/i);
 assert.equal(h.messages.some(m=>m.type==='gptlm:folder-loaded'&&m.payload?.requestId==='partial-scan'),false);
 assert.equal(h.messages.some(m=>m.type==='gptlm:folder-page'&&m.payload?.requestId==='partial-scan'),true);
});

test('folder crawl can initialize from Spaces POST without a previous native nodes GET',async()=>{
 const h=harness((url,init)=>{
   if(url.pathname.endsWith('/library'))return {body:{items:[],home_items:[]}};
   assert.equal(url.pathname,'/backend-api/files/library/nodes');assert.equal(url.searchParams.get('parent_directory_id'),'libdir_nested');
   return {body:{items:[{kind:'file',id:'libfile_nested',file_id:'file_nested',name:'nested.txt'}],cursor:null}};
 });
 await h.window.fetch('https://chatgpt.com/backend-api/files/library',{method:'POST',headers:authHeaders,body:JSON.stringify({home_tab:'suggested',cursor:null})});
 h.request('gptlm:load-folder',{requestId:'spaces-folder',folderId:'libdir_nested'});
 const result=await h.until('gptlm:folder-loaded');assert.equal(result.ids[0],'libfile_nested');
});

test('root-level file metadata repairs the root identity independently of its name and protects it from writes',async()=>{
 const h=harness((url,init)=> url.pathname.endsWith('/library') ? {body:{items:[{id:'libfile_zip',file_id:'file_zip',file_name:'Example.zip',directory_id:'libdir_realroot',is_root_level:true}],cursor:null}} : baseResolver(url,init));
 await h.window.fetch('https://chatgpt.com/backend-api/files/library',{method:'POST',headers:authHeaders,body:'{}'});
 const root=await h.untilWhere('gptlm:observed-page',p=>p.items.some(i=>i.id==='libdir_realroot'&&i.isRoot));
 assert.equal(root.items[0].name,'');
 const file=await h.untilWhere('gptlm:observed-page',p=>p.items.some(i=>i.id==='libfile_zip'));
 assert.equal(file.items[0].kind,'file');
 h.request('gptlm:update-folder',{requestId:'root-rename',folderId:'libdir_realroot',name:'Wrong'});
 await h.until('gptlm:folder-error');
 h.request('gptlm:delete-folder',{requestId:'root-delete',folderId:'libdir_realroot'});
 await h.until('gptlm:folder-delete-error');
 assert.ok(!h.requests.some(r=>r.method==='PATCH'||r.method==='DELETE'));
});
test('a folder response containing unrelated account files is rejected before membership is cached',async()=>{
 const h=harness((url,init)=>url.searchParams.has('parent_directory_id') ? {body:{items:[{id:'libfile_unrelated',kind:'file',name:'Other.zip',file_id:'file_unrelated',parent_directory_id:'libdir_realroot',is_root_level:true}],cursor:null}} : baseResolver(url,init));
 await ready(h);h.request('gptlm:load-folder',{requestId:'wrong-scope',folderId:'libdir_other',tree:true});
 await h.untilWhere('gptlm:folder-load-error',p=>p.requestId==='wrong-scope');
 assert.ok(!h.messages.some(m=>['gptlm:folder-page','gptlm:folder-loaded'].includes(m.type)&&m.payload.requestId==='wrong-scope'));
});
