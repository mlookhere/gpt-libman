const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('dist/background.js','utf8');
function setup(ready=false,networkEvidence=false){
 const opened=[], requests=[];let listener;
 const chrome={i18n:{getMessage:k=>k},tabs:{create:async({url})=>opened.push(url)},runtime:{id:'fixture',onInstalled:{addListener(){}},onMessage:{addListener(fn){listener=fn}}},action:{onClicked:{addListener(){}}},storage:{local:{}}};
 vm.runInNewContext(source,{chrome,URL,URLSearchParams,AbortSignal,console,indexedDB:{},fetch:async(url,options)=>{requests.push([url,options]);return {ok:ready,json:async()=>({ready,networkEvidence})};}});
 const call=(report,extra={},sender={id:'fixture',url:'https://chatgpt.com/space',tab:{id:1}})=>new Promise(resolve=>listener({type:'gptlm:open-diagnostic-report',report,...extra},sender,resolve));
 return {opened,requests,call};
}
const report={schema:1,version:'3.2.10',durationMs:1000,dropped:0,steps:[[0,'snapshot',{cached:249,eligible:71}],[20,'step',{action:'images',showFolders:false,filename:'private.png'}]],events:[[50,'network',{owner:'manager',route:'nodes',method:'GET',httpStatus:403,authorization:'private-token'}]],network:{'manager:nodes:GET:403':1,'private-account':42}};
test('unavailable relay returns an inline, redacted draft without navigating; approval opens exact GitHub issue body',async()=>{
 const app=setup();const review=await app.call(report);assert.equal(review.ok,true);assert.equal(app.opened.length,0);assert.match(review.fallbackBody,/"eligible":71/);assert.match(review.fallbackBody,/manager:nodes:GET:403/);assert.doesNotMatch(review.fallbackBody,/private|Attach the downloaded/);
 const done=await app.call(report,{fallbackConfirmed:true});assert.equal(done.opened,true);assert.equal(app.requests.length,1);const url=new URL(app.opened[0]);assert.equal(url.origin,'https://github.com');assert.equal(url.pathname,'/mlookhere/gpt-libman/issues/new');assert.equal(url.searchParams.get('body'),review.fallbackBody);assert.equal(url.searchParams.has('labels'),false);assert.match(url.searchParams.get('title'),/^\[GSM Diagnostics\]/);
});
test('long report has bounded encoded URL, preserves initial and final steps and declares omitted entries',async()=>{
 const app=setup();const large={...report,steps:Array.from({length:100},(_,i)=>[i,'step',{action:'images',selected:i,cached:249,eligible:71,visible:71,showFolders:false}]),events:Array.from({length:100},(_,i)=>[i,'network',{owner:'manager',route:'nodes',method:'GET',httpStatus:403,durationMs:i}])};const review=await app.call(large);assert.equal(review.ok,true);await app.call(large,{fallbackConfirmed:true});assert.ok(app.opened[0].length<=3500);assert.match(review.fallbackBody,/Compact report/);assert.match(review.fallbackBody,/"selected":0[,}]/);assert.match(review.fallbackBody,/"selected":99[,}]/);assert.match(review.fallbackBody,/manager:nodes:GET:403/);
});
test('configured relay gets full redacted report in fragment, not query or upload',async()=>{
 const app=setup(true);const response=await app.call(report);assert.equal(response.automatic,true);const url=new URL(app.opened[0]);assert.equal(url.search,'');const data=JSON.parse(decodeURIComponent(url.hash.slice(1)));assert.equal(data.steps.length,2);assert.equal(data.events.length,1);assert.doesNotMatch(JSON.stringify(data),/private/);assert.equal(app.requests.length,1);assert.match(app.requests[0][0],/health=1$/);
});
test('unauthorized sender cannot open report destination or trigger health check',async()=>{
 const app=setup();const r=await app.call(report,{fallbackConfirmed:true},{id:'other',url:'https://example.org',tab:{id:1}});assert.equal(r.ok,false);assert.equal(app.opened.length,0);assert.equal(app.requests.length,0);
});

test('compact issue keeps safe preflight reason and context, not raw error detail',async()=>{
 const app=setup();const input={...report,steps:Array.from({length:60},(_,i)=>[i,'step',{action:'images',cached:4189,eligible:4189,ready:false,selected:1}]),events:[[5,'in:diagnostic-context',{ready:false,hasNodesContext:false,hasPostContext:false,hasRecoveryContext:false}],[6,'in:delete-error',{reason:'library-context-missing',error:'private filename and token',ready:false}]]};
 const review=await app.call(input);assert.equal(review.ok,true);assert.match(review.fallbackBody,/library-context-missing/);assert.match(review.fallbackBody,/hasNodesContext/);assert.doesNotMatch(review.fallbackBody,/private filename/);await app.call(input,{fallbackConfirmed:true});assert.ok(app.opened[0].length<=3500);
});

test('structural reports fall back for older relay and retain evidence with upgraded relay',async()=>{
 const input={...report,version:'3.2.12',events:[...report.events,[60,'network-detail',{owner:'manager',route:'nodes',method:'GET',httpStatus:200,capture:'json',responseShape:'$.items:a $.items[].file_id:s',requestShape:'$.secret:s'}]]};
 const old=setup(true);const draft=await old.call(input);assert.equal(draft.automatic,false);assert.match(draft.fallbackBody,/responseShape/);assert.doesNotMatch(draft.fallbackBody,/secret/);
 const current=setup(true,true);const result=await current.call(input);assert.equal(result.automatic,true);const decoded=JSON.parse(decodeURIComponent(new URL(current.opened[0]).hash.slice(1)));assert.equal(decoded.events[1][2].responseShape,'$.items:a $.items[].file_id:s');assert.equal(decoded.events[1][2].requestShape,undefined);
});
