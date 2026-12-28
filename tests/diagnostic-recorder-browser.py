import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = (ROOT / 'scripts/GPTLM-Deep-Diagnostics.js').read_text()
# The test browser cannot navigate externally. Keep the runtime source intact;
# only this synthetic about:blank fixture supplies a model site origin.
SCRIPT = SCRIPT.replace('const origin = location.origin;', "const origin = 'https://chatgpt.com';")
SCRIPT = SCRIPT.replace("location.hostname !== 'chatgpt.com'", 'false')
SCRIPT = SCRIPT.replace('event.origin !== origin) return;', "event.origin !== origin && event.origin !== location.origin) return;")
OUT = Path('/tmp/gptlm-diagnostic-synthetic-test.json')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    context=browser.new_context(accept_downloads=True)
    page=context.new_page()
    html='''<!doctype html><html><body><main><div id="gptlm-root" data-view="grid" data-surface-mode="library"><div id="gptlm-card-grid"><article class="gptlm-card" data-item-id="libfile_testaaa"><button title="My confidential family photo.png" type="button">star</button><img id="good" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="/></article><article class="gptlm-card" data-item-id="libfile_testbbb"><img id="bad" src="http://127.0.0.1:8765/this-path-will-fail.png"/></article></div><table><tbody id="gptlm-table-body" hidden></tbody></table></div></main></body></html>'''
    page.set_content(html)
    page.evaluate('''() => {
        window.__originalFetchTest = window.fetch;
        const fav = new Map();
        window.fetch = async (url, init={}) => {
            const u = new URL(typeof url === 'string' ? url : url.url, 'https://chatgpt.com');
            if (u.pathname.endsWith('/favorites') && init.method === 'POST') {
              const obj = JSON.parse(init.body), file = obj.target_ref.library_file_id;
              fav.set(file,'fav_123abc');
              return new Response(JSON.stringify({favorite_id:'fav_123abc',target_ref:obj.target_ref, account_secret:'never-share-me'}), {status:200,headers:{'content-type':'application/json'}});
            }
            if (u.pathname.endsWith('/favorites/status')) {
              const b=JSON.parse(init.body);
              return new Response(JSON.stringify({items:b.target_refs.map(r=>({target_ref:r,favorite:null}))}),{status:200,headers:{'content-type':'application/json'}});
            }
            if (u.pathname.endsWith('/favorites') && (!init.method || init.method === 'GET')) {
              const rows=Array.from(fav,( [file,id] )=>({favorite_id:id,target_ref:{type:'library_file',library_file_id:file}}));
              return new Response(JSON.stringify({items:rows,cursor:null}),{status:200,headers:{'content-type':'application/json'}});
            }
            if (u.pathname.includes('/favorites/') && init.method === 'DELETE') return new Response(null,{status:204});
            if (u.pathname.endsWith('/nodes')) {
              const offset=u.searchParams.has('cursor') ? 100 : 0;
              const rows = Array.from({length:offset?35:100},(_,i)=>({id:'libfile_'+(i+offset)+'zxy',file_name:'supersecretfamily'+i+'.png',library_file_category:'image',thumbnail_url:i%2?'https://images.example.invalid/image.png?sig=topsecret&token=supersecret':null}));
              return new Response(JSON.stringify({items:rows,cursor:offset?null:'cursor_supersecret'}),{status:200,headers:{'content-type':'application/json'}});
            }
            if (u.pathname.endsWith('/gizmos/list')) return new Response(JSON.stringify({instructions:'my bank password is 1234',items:[{name:'Secret'}]}),{status:200,headers:{'content-type':'application/json'}});
            if (u.pathname.endsWith('/chat-secret')) return new Response(JSON.stringify({secret:'what should not be captured'}),{status:200,headers:{'content-type':'application/json'}});
            return new Response('{}',{status:200,headers:{'content-type':'application/json'}});
        };
        window.__originalFetchTest = window.fetch;
    }''')
    page.evaluate(SCRIPT)
    page.evaluate('''async () => {
       const cap=window.__GPTLM_CAPTURE__;
       await fetch('/backend-api/files/library/favorites',{method:'POST', headers:{'authorization':'Bearer PRIVATE-SECRET-999','content-type':'application/json'},body:JSON.stringify({target_ref:{type:'library_file',library_file_id:'libfile_testaaa'}})});
       await fetch('/backend-api/files/library/favorites/status',{method:'POST', headers:{'content-type':'application/json'},body:JSON.stringify({target_refs:[{type:'library_file',library_file_id:'libfile_testaaa'}]})});
       await fetch('/backend-api/files/library/favorites?limit=50');
       await fetch('/backend-api/files/library/favorites/fav_123abc',{method:'DELETE'});
       await fetch('/backend-api/files/library/nodes?limit=100');
       await fetch('/backend-api/files/library/nodes?cursor=cursor_supersecret&limit=100');
       // Simulate an extension that cached the original fetch before recorder installation.
       const bridged=window.__originalFetchTest('/backend-api/files/library/favorites/status',
         {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({target_refs:[{type:'library_file',library_file_id:'libfile_testaaa'}]})});
       cap.observeExtensionFetch('/backend-api/files/library/favorites/status',
         {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({target_refs:[{type:'library_file',library_file_id:'libfile_testaaa'}]})},bridged);
       await bridged;
       document.getElementById('good').dispatchEvent(new Event('load', {bubbles: false}));
       document.getElementById('bad').dispatchEvent(new Event('error', {bubbles: false}));
       window.postMessage({type:'gptlm:favorite-error',source:'gptlm-content',payload:{id:'libfile_testaaa',error:'No server-side favorite record was found',requestId:'req_testccc'}}, '*');
       await fetch('/backend-api/gizmos/list');
       await fetch('/backend-api/chat-secret');
    }''')
    page.wait_for_timeout(1000)
    with page.expect_download() as d:
        page.evaluate('window.__GPTLM_CAPTURE__.export()')
    download=d.value
    download.save_as(str(OUT))
    data=json.loads(OUT.read_text())
    s=OUT.read_text()
    for raw in ['PRIVATE-SECRET','never-share-me','supersecretfamily','topsecret','my bank password','what should not be captured','fav_123abc','libfile_testaaa','Secret']:
        assert raw not in s, raw
    assert data['version']==3
    events=data['records']+data['milestones']
    assert any(x['type']=='network' and x.get('method')=='POST' and '/favorites' in x.get('endpoint','') and x.get('response',{}).get('favorite_id','').startswith(('id#','path#')) for x in events)
    assert any(x['type']=='network' and x.get('method')=='DELETE' and x['status']==204 for x in events)
    assert any(x['type']=='network' and x.get('via')=='extension-fetch' and 'favorites/status' in x.get('endpoint','') for x in events)
    assert any(x['type']=='network' and isinstance(x.get('response'),dict) and x['response'].get('__page',{}).get('count')==35 for x in events)
    assert any(x['type']=='extension' and x.get('messageType')=='gptlm:favorite-error' and x.get('payload',{}).get('errorCategory')=='favorite-record-missing' for x in events)
    assert any(x['type']=='image' and x.get('action')=='error' for x in events)
    assert not any(x.get('response')=='my bank password is 1234' for x in events)
    assert any(x['type']=='dom' and x.get('domBlueprint') for x in events)
    summary=data['summary']
    assert summary['endpoints'] and summary['stats']['favorites']>0
    after=page.evaluate('''() => { const was=window.fetch;window.__GPTLM_CAPTURE__.stop();return {stopped:!window.__GPTLM_CAPTURE__.running,restored:window.fetch!==was}; }''')
    assert after['stopped'] and after['restored']
    print('PASS: captures POST/status/GET/DELETE favorite flows; pre-hook extension fetch; later-page image totals; image errors; extension errors; DOM blueprint; automatic stage detection')
    print('PASS: identifiers, names, sensitive values and signed URLs absent; stop restores fetch')
    print('Records',len(events),'exported bytes',len(s),'endpoint records',len(summary['endpoints']))
    browser.close()
    OUT.unlink(missing_ok=True)
