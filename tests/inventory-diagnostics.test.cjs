const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {execFileSync}=require('node:child_process');const vm=require('node:vm');
const ts=(()=>{try{return require('typescript')}catch{return require(path.join(execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim(),'typescript'))}})();
function load(file){const module={exports:{}};vm.runInThisContext('(function(module,exports){'+ts.transpileModule(fs.readFileSync('src/'+file+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText+'})')(module,module.exports);return module.exports;}
const {reconciledInventory}=load('inventory');const {createDiagnostics}=load('diagnostics');const relay=require('../vercel-relay/api/diagnostics.js');
const folder=(id,parentDirectoryId,isRoot=false)=>({id,kind:'folder',parentDirectoryId,parentDirectoryKnown:true,isRoot});
const file=(id,parentDirectoryId)=>({id,kind:'file',parentDirectoryId,parentDirectoryKnown:true});
const nodes=[folder('root','',true),folder('docs','root'),folder('removed','root'),file('gone','docs'),file('keep','docs'),file('child','removed'),file('rootfile',''),file('unknown','unknown')];
const scans=new Map([['root',new Set(['docs','rootfile'])],['docs',new Set(['keep'])],['removed',new Set(['child'])]]);
test('one reconciled inventory excludes stale files and stale folder descendants, not unknown records',()=>{assert.deepEqual(reconciledInventory(nodes,scans,'root').map(n=>n.id),['root','docs','keep','rootfile','unknown']);});
test('failed or missing scans never constitute a deletion; later verified membership can recover records',()=>{assert.equal(reconciledInventory(nodes,new Map(),'root').length,nodes.length);const copy=new Map(scans);copy.set('docs',new Set(['keep','gone']));assert.ok(reconciledInventory(nodes,copy,'root').some(n=>n.id==='gone'));});
test('diagnostic export captures steps and network failures, never raw filenames, ids, query or credentials',()=>{const d=createDiagnostics('3.2.9',()=>({cached:249,eligible:71,source:'all',query:'secret-search',accountId:'secret-account'}));d.record('step',{selected:99});d.start();d.record('step',{control:'gptlm-show-folders',showFolders:false,action:'images',name:'private.pdf',query:'private-query'});d.record('out:delete',{count:98,items:[{id:'libfile_private'}],authorization:'private-token'});d.record('network',{owner:'manager',route:'delete_stream',method:'POST',httpStatus:409,durationMs:700,url:'https://secret.example'});d.record('in:delete-progress',{failed:92,deleted:6,outcome:'failed',httpStatus:409,details:'secret details'});d.stop();const report=d.report();const text=JSON.stringify(report);assert.equal(report.steps.length,3);assert.equal(report.network['manager:delete_stream:POST:409'],1);assert.match(text,/"eligible":71/);assert.doesNotMatch(text,/private|secret|libfile_/);assert.deepEqual(relay.sanitize(report),report);});
test('bounded recording retains start, latest errors and aggregate counts',()=>{const d=createDiagnostics('3.2.9',()=>({cached:1}));d.start();for(let i=0;i<300;i++)d.record('network',{owner:'manager',route:'nodes',method:'GET',httpStatus:500,durationMs:i});d.stop();const r=d.report();assert.equal(r.events.length,100);assert.equal(r.network['manager:nodes:GET:500'],300);assert.equal(r.dropped,200);assert.equal(r.events[0][2].durationMs,0);assert.equal(r.events.at(-1)[2].durationMs,299);});
test('server independently removes unauthorized fields and rejects malformed steps',()=>{const report={schema:1,version:'3.2.9',durationMs:100,dropped:0,steps:[[0,'step',{action:'images',accountId:'secret',control:'private',selected:98}]],events:[],network:{'manager:nodes:GET:200':1,'private token':3}};const clean=relay.sanitize(report);assert.deepEqual(clean.steps[0][2],{action:'images',selected:98});assert.deepEqual(clean.network,{'manager:nodes:GET:200':1});assert.throws(()=>relay.sanitize({...report,steps:[[0,'private-data',{}]]}));});

test('report relay requires configuration, same origin, and verified anti-spam challenge; creates labeled issue with redacted evidence',async()=>{
 const keys=['GSM_GITHUB_ISSUES_TOKEN','GSM_TURNSTILE_SITE_KEY','GSM_TURNSTILE_SECRET_KEY','GSM_REPORT_HOSTNAME'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));const fetchOld=global.fetch;
 function invoke(req){return new Promise(resolve=>{const res={statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v},end(body){resolve({status:this.statusCode,headers:this.headers,body})}};Promise.resolve(relay(req,res)).catch(e=>resolve({error:e}));});}
 try {
  keys.forEach(k=>delete process.env[k]);
  const unavailable=await invoke({method:'GET',query:{health:'1'}});assert.equal(unavailable.status,503);
  Object.assign(process.env,{GSM_GITHUB_ISSUES_TOKEN:'fixture-token',GSM_TURNSTILE_SITE_KEY:'fixture-site',GSM_TURNSTILE_SECRET_KEY:'fixture-secret',GSM_REPORT_HOSTNAME:'report.example'});
  const ready=await invoke({method:'GET',query:{health:'1'}});assert.equal(ready.status,200);
  const report={schema:1,version:'3.2.9',durationMs:10,dropped:0,steps:[[0,'step',{action:'images',name:'secret-name'}]],events:[],network:{}};
  assert.equal((await invoke({method:'POST',headers:{origin:'https://bad.example'},body:{report,challenge:'fixture'}})).status,403);
  let allow=false;let createdIssue;let calls=[];global.fetch=async(url,options={})=>{
   calls.push(url);
   if(url.includes('siteverify'))return new Response(JSON.stringify({success:allow,hostname:'report.example',action:'gsm_report'}));
   if(url.includes('/search/issues'))return new Response(JSON.stringify({items:[]}));
   if(url.endsWith('/labels/diagnostics-report'))return new Response('{}',{status:404});
   if(url.endsWith('/labels'))return new Response('{}',{status:201});
   if(url.endsWith('/issues')){createdIssue=JSON.parse(options.body);return new Response(JSON.stringify({html_url:'https://github.com/mlookhere/gpt-libman/issues/123'}),{status:201});}
   throw Error(url);
  };
  const request={method:'POST',headers:{origin:'https://report.example'},body:{report,challenge:'fixture',notes:'Image filter returned wrong count'}};
  assert.equal((await invoke(request)).status,403);assert.equal(calls.length,1);allow=true;
  const result=await invoke(request);assert.equal(result.status,201);assert.deepEqual(createdIssue.labels,['diagnostics-report','bug']);assert.match(createdIssue.title,/^\[GSM Diagnostics\]/);assert.match(createdIssue.body,/Steps to reproduce/);assert.doesNotMatch(createdIssue.body,/secret-name/);
 }finally{global.fetch=fetchOld;for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});

test('relay and recorder agree on redacted diagnostic context and deletion failure reasons',()=>{
 const d=createDiagnostics('3.2.11',()=>({ready:false}));d.start();d.record('in:diagnostic-context',{ready:false,hasNodesContext:false,hasPostContext:false,hasRecoveryContext:true});d.record('in:delete-error',{reason:'library-context-missing',error:'private error',hasRecoveryContext:true});d.record('in:delete-error',{reason:'private filename'});d.stop();const r=d.report();assert.deepEqual(relay.sanitize(r),r);assert.match(JSON.stringify(r),/library-context-missing/);assert.doesNotMatch(JSON.stringify(r),/private/);
});

test('technical schemas disclose field types, never private keys or values; relay revalidates schemas',()=>{
 const {diagnosticShape,diagnosticDetails}=load('diagnostics');
 const schema=diagnosticShape({items:[{id:'libfile_secret',file_id:'file_private',name:'private.pdf',private_dynamic_key:'secret',parent_directory_id:'libdir_secret'}],next_cursor:'secret-cursor',has_more:true});
 assert.match(schema,/\$\.items\[\]\.file_id:s/);assert.match(schema,/\$\.next_cursor:s/);assert.match(schema,/\$\.has_more:b/);assert.doesNotMatch(schema,/secret|private/);
 const detail=diagnosticDetails({responseShape:schema,queryShape:'$.secret:s',requestShape:'$.id:private',capture:'json',responseCount:1});
 assert.equal(detail.responseShape,schema);assert.equal(detail.queryShape,undefined);assert.equal(detail.requestShape,undefined);
 const d=createDiagnostics('3.2.12',()=>({ready:true}));d.start();d.record('network-detail',{owner:'manager',route:'nodes',method:'GET',httpStatus:200,...detail});d.stop();assert.deepEqual(relay.sanitize(d.report()),d.report());
});

test('134 repeated listing requests cannot evict deletion outcome or structural evidence',()=>{
 const {diagnosticShape,diagnosticIssueDraft}=load('diagnostics');const d=createDiagnostics('3.2.12',()=>({cached:4187,eligible:4187,ready:true,selected:1,folders:39,scans:38}));d.start();
 d.record('in:diagnostic-context',{ready:true,hasNodesContext:true});
 d.record('step',{control:'gptlm-open-file'});d.record('step',{control:'gptlm-tree-toggle'});d.record('step',{control:'gptlm-select-file',selected:1});d.record('step',{control:'gptlm-confirm-delete',selected:1});
 const base={owner:'manager',route:'nodes',method:'GET',httpStatus:200};
 const detail={...base,capture:'json',responseShape:diagnosticShape({items:[{id:'secret',file_id:'secret',name:'secret'}],next_cursor:'secret'}),responseCount:20};
 for(let i=0;i<134;i++){
  d.record('network',{...base,requestIdNumber:i,durationMs:300});d.record('network-detail',{...detail,requestIdNumber:i,durationMs:300});d.record('in:folder-page',{count:20});
  if(i===70){d.record('out:delete',{count:1});d.record('network',{owner:'manager',route:'delete_stream',method:'POST',httpStatus:200});d.record('network-detail',{owner:'manager',route:'delete_stream',method:'POST',httpStatus:200,capture:'stream',queryShape:diagnosticShape({file_id:'secret',parent_directory_id:'secret',file_name:'secret',soft_delete:'true'})});d.record('in:delete-stream',{streamEvent:'file.deletion.completed',progress:100});d.record('in:delete-complete',{deleted:1,failed:0,total:1});}
 }
 d.stop();const r=d.report();assert.equal(r.network['manager:nodes:GET:200'],134);assert.equal(r.events.filter(x=>x[1]==='network-detail'&&x[2].route==='nodes').length,1);assert.ok(r.events.some(x=>x[1]==='in:delete-complete'));assert.ok(r.events.some(x=>x[2].streamEvent==='file.deletion.completed'));
 const draft=diagnosticIssueDraft(r);assert.ok(draft.url.length<=3500);assert.match(draft.body,/in:delete-complete/);assert.match(draft.body,/delete_stream/);assert.match(draft.body,/queryShape/);assert.match(draft.body,/responseShape/);assert.match(draft.body,/Confirm deletion/);assert.doesNotMatch(draft.body,/secret/);
});
