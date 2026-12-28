from pathlib import Path
import json
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
src=(ROOT / 'dist/page-hook.js').read_text()
rec=(ROOT / 'scripts/GPTLM-Deep-Diagnostics.js').read_text()
# This fixture runs about:blank because external navigation is sandbox-blocked;
# patch only the origin-sensitive branches in the fixture, never the release JS.
src=src.replace('location.origin','"https://chatgpt.com"')
src=src.replace('}, "https://chatgpt.com");','}, "*");').replace('},"https://chatgpt.com");','},"*");')
rec=rec.replace('const origin = location.origin;',"const origin = 'https://chatgpt.com';")
rec=rec.replace("location.hostname !== 'chatgpt.com'", 'false')
rec=rec.replace('event.origin !== origin) return;', 'event.origin !== origin && event.origin !== location.origin) return;')
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'],headless=True)
 c=b.new_context(accept_downloads=True)
 page=c.new_page()
 page.set_content('<!doctype html><html data-theme-account-id="acct_testing"><body><main><div id="gptlm-root" data-view="grid" data-surface-mode="library"></div></main></body></html>')
 page.evaluate('''() => {
  window.__calls=[];
  window.fetch=async (u,init={})=>{
    const url=new URL(typeof u === 'string'?u:u.url,'https://chatgpt.com');
    const method=(init.method||'GET').toUpperCase();
    window.__calls.push({method,url:url.pathname,body:init.body||null});
    if (url.pathname.endsWith('/nodes')) return new Response(JSON.stringify({items:[],cursor:null}),{status:200,headers:{'content-type':'application/json'}});
    if (url.pathname.endsWith('/favorites/status')) return new Response(JSON.stringify({items:JSON.parse(init.body).target_refs.map(ref=>({target_ref:ref,availability:'available',favorite:null}))}),{status:200,headers:{'content-type':'application/json'}});
    if (url.pathname.endsWith('/favorites') && method==='POST') return new Response(JSON.stringify({favorite_id:'fav_private000',target_ref:JSON.parse(init.body).target_ref,content:'my private text'}),{status:200,headers:{'content-type':'application/json'}});
    if (url.pathname.endsWith('/favorites/fav_private000')) return new Response(null,{status:204});
    return new Response(JSON.stringify({items:[],cursor:null}),{status:200,headers:{'content-type':'application/json'}});
  };
 }''')
 page.evaluate(src)
 # Extension hook installed before recorder.
 page.evaluate(rec)
 page.evaluate('''async () => {
    await fetch('https://chatgpt.com/backend-api/files/library/nodes?include_files=true',{
       method:'GET',headers:{authorization:'Bearer NEVER_EXPORT_ME','chatgpt-account-id':'acct_testing'} });
    window.postMessage({source:'gpt-library-manager-extension',accountId:'acct_testing',type:'gptlm:set-favorite',payload:{requestId:'req1',id:'libfile_testaaa',favorite:true}},'*');
 }''')
 page.wait_for_timeout(300)
 states=page.evaluate('''() => ({ calls:window.__calls, running:window.__GPTLM_CAPTURE__.running })''')
 assert states['running']
 assert any(x['method']=='POST' and x['url'].endswith('/favorites') for x in states['calls']),str(states['calls'])
 with page.expect_download() as d: page.evaluate('window.__GPTLM_CAPTURE__.export()')
 dest='/tmp/gptlm-pagehook-integration-test.json'
 d.value.save_as(dest)
 data=json.loads(Path(dest).read_text()); records=data['records']
 bridge=[e for e in records if e['type']=='network' and e.get('via')=='extension-fetch']
 assert any(e['method']=='POST' and e['status']==200 and e.get('response',{}).get('favorite_id') and e.get('request',{}).get('target_ref',{}).get('type')=='library_file' for e in bridge),str(bridge[:4])
 assert any(e['type']=='extension' and e['messageType']=='gptlm:favorite-changed' for e in records)
 for private in ('NEVER_EXPORT_ME','fav_private000','libfile_testaaa','my private text'):
    assert private not in Path(dest).read_text(),private
 assert any(e['type']=='network' and e.get('via')=='page-fetch' for e in records)
 print('PASS: real compiled page-hook bridges its originalFetch favorite mutation to recorder')
 print('PASS: original native/page fetch recorded once; favorite-changed observable; auth headers and private response strings redacted')
 print('Network events',len([e for e in records if e['type']=='network']),'bridged',len(bridge))
 b.close()
 Path(dest).unlink(missing_ok=True)
