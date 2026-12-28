const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('src/content.ts', 'utf8');
const hook = fs.readFileSync('dist/page-hook.js', 'utf8');
function extract(name) {
  const i = source.indexOf(`  function ${name}(`);
  assert.ok(i >= 0, `found ${name}`);
  const open = source.indexOf('{', i);
  let depth = 0;
  for (let j = open; j < source.length; j++) {
    if (source[j] === '{') depth++;
    if (source[j] === '}' && --depth === 0) return source.slice(i, j + 1);
  }
  throw new Error('unbalanced ' + name);
}
// Ensure that previously cached synthetic launchers are hidden regardless of
// whether the capability request has finished; real folders remain visible.
test('a disconnected or unknown Google Drive launcher is hidden, not a real same-name folder', () => {
  const state = { connectedProviders: new Set() };
  const ctx = { state };
  vm.runInNewContext(`${extract('providerFolderKey')}\n${extract('folderDisplayable')}\nthis.visible = folderDisplayable`, ctx);
  const synthetic = {kind:'folder', id:'gptlm_3baf',name:'Google Drive'};
  const marked = {kind:'folder', id:'folder-server-123',name:'Google Drive',providerKey:'google_drive'};
  const actual = {kind:'folder', id:'libdir_abc',name:'Google Drive'};
  assert.equal(ctx.visible(synthetic),false);
  assert.equal(ctx.visible(marked),false);
  assert.equal(ctx.visible(actual),true);
  state.connectedProviders.add('google_drive');
  assert.equal(ctx.visible(synthetic),true);
  assert.equal(ctx.visible(marked),true);
});

function pageHarness() {
  const messages = [], listeners = {};
  const location = {origin:'https://chatgpt.com',href:'https://chatgpt.com/library?tab=all'};
  let status = { providers:{google_drive:{link_id:null,capabilities:{library_browsing:{state:'unavailable'}}}}, eligible_link_browsing:{google_drive:false} };
  const window = { fetch: async (url) => new Response(JSON.stringify(String(url).includes('capabilities') ? status : {items:[],cursor:null}),{status:200,headers:{'content-type':'application/json'}}),
    addEventListener:(name,cb)=>{(listeners[name] ||= []).push(cb)},postMessage: msg=>messages.push(msg), XMLHttpRequest:null };
  const document={documentElement:{dataset:{themeAccountId:'account-test'}}};
  vm.runInNewContext(hook,{window,document,location,Headers,URL,Response,Node:class {},Window:class {},
    crypto:{randomUUID:()=> 'req'},setTimeout,clearTimeout,AbortController,DOMException,TextDecoder,console,performance}, {timeout:5000});
  return {window,messages,setStatus: next=>{status=next}};
}
const flush = () => new Promise(resolve=>setTimeout(resolve,30));
test('native provider availability switches false to true without a new connector request',async()=>{
  const h=pageHarness();
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/connector-capabilities');
  await flush();
  assert.equal(h.messages.find(m=>m.type==='gptlm:provider-connections')?.payload.providers.google_drive,false);
  h.setStatus({providers:{google_drive:{link_id:'link_test',capabilities:{library_browsing:{state:'available'}}}}, eligible_link_browsing:{google_drive:true}});
  await h.window.fetch('https://chatgpt.com/backend-api/files/library/connector-capabilities');
  await flush();
  const statuses=h.messages.filter(m=>m.type==='gptlm:provider-connections');
  assert.equal(statuses.at(-1)?.payload.providers.google_drive,true);
});
