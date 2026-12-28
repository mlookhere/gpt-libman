"""Compiled page hook, real browser fetch promises and bounded diagnostic structures."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
ROOT=Path(__file__).resolve().parents[1]
src=(ROOT/'dist/page-hook.js').read_text().replace('location.origin','"https://chatgpt.com"').replace('},"https://chatgpt.com");','},"*");')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page();page.set_content('<html data-theme-account-id="acct_fixture"><body><main></main></body></html>')
    page.evaluate('''() => {
      window.__diagnostics=[];window.__calls=[];
      window.addEventListener('message',e=>{if(e.data?.source==='gpt-library-manager-page'&&e.data.type.startsWith('gptlm:diagnostic-'))__diagnostics.push(e.data);});
      window.fetch=async (input,init={})=>{
        const u=new URL(typeof input==='string'?input:input.url,'https://chatgpt.com');__calls.push(u.pathname);
        if(u.pathname.endsWith('/delete_stream'))return new Response('data: {"event":"file.deletion.completed"}\\n',{headers:{'content-type':'text/event-stream'}});
        if(u.pathname.endsWith('/nodes'))return new Response(JSON.stringify({items:[{id:'libfile_SECRET',file_id:'file_SECRET',name:'PRIVATE.png',parent_directory_id:'libdir_SECRET',unknown_PRIVATE:'secret'}],next_cursor:'SECRET_CURSOR',has_more:true}),{headers:{'content-type':'application/json'}});
        if(u.pathname.endsWith('/favorites/status'))return new Response(JSON.stringify({error:{code:'private_error',message:'PRIVATE_MESSAGE'}}),{status:403,headers:{'content-type':'application/json'}});
        return new Response(JSON.stringify({private:'SECRET_CHAT'}),{headers:{'content-type':'application/json'}});
      };
    }''')
    page.add_script_tag(content=src)
    page.evaluate('''() => window.postMessage({source:'gpt-library-manager-extension',accountId:'acct_fixture',type:'gptlm:diagnostic-toggle',payload:{enabled:true}},'*')''')
    page.wait_for_function('__diagnostics.some(x=>x.type==="gptlm:diagnostic-context")')
    result=page.evaluate('''async () => {
      const base='https://chatgpt.com/backend-api/';
      const r=await fetch(base+'files/library/nodes?limit=100&directory_id=libdir_SECRET&cursor=SECRET_CURSOR',{headers:{authorization:'Bearer NEVER_EXPORT'}});
      const json=await r.json();
      await (await fetch(base+'files/library/favorites/status',{method:'POST',body:JSON.stringify({target_refs:[{id:'libfile_SECRET',type:'library_file'}]})})).text();
      await (await fetch(base+'files/library/files/libfile_SECRET/delete_stream?file_id=file_SECRET&parent_directory_id=libdir_SECRET&file_name=PRIVATE.png&soft_delete=true',{method:'POST'})).text();
      await (await fetch(base+'conversation/private')).text();
      return json.items[0].name;
    }''')
    assert result=='PRIVATE.png' # Observer must not consume the original response.
    page.wait_for_function('__diagnostics.filter(x=>x.type==="gptlm:diagnostic-network-detail").length===3')
    events=page.evaluate('__diagnostics.filter(x=>x.type==="gptlm:diagnostic-network-detail").map(x=>x.payload)')
    text=json.dumps(events)
    for secret in ('SECRET','PRIVATE','NEVER_EXPORT','private_error','secret'):
        assert secret not in text, text
    nodes=next(e for e in events if e['route']=='nodes');assert nodes['limit']==100 and nodes['responseCount']==1 and nodes['cursorPresent'] and nodes['queryDirectory']
    assert '$.items[].file_id:s' in nodes['responseShape']
    failure=next(e for e in events if e['route']=='favorites-status');assert failure['httpStatus']==403 and '$.target_refs[].id:s' in failure['requestShape'] and '$.error.message:s' in failure['responseShape']
    deletion=next(e for e in events if e['route']=='delete_stream');assert deletion['capture']=='stream' and deletion['fileIdPresent'] and deletion['parentKnown'] and deletion['softDelete']
    assert page.evaluate('__calls.length')==4
    page.evaluate('''() => window.postMessage({source:'gpt-library-manager-extension',accountId:'acct_fixture',type:'gptlm:diagnostic-toggle',payload:{enabled:false}},'*')''')
    page.wait_for_timeout(100)
    page.evaluate('''async () => {await fetch('https://chatgpt.com/backend-api/files/library/nodes');}''');page.wait_for_timeout(100)
    assert page.evaluate('__diagnostics.filter(x=>x.type==="gptlm:diagnostic-network-detail").length')==3
    print('PASS compiled page hook: successful JSON, failed JSON, deletion stream, request parameters, redaction, no duplicate API requests, opt-in stop, original response preserved')
    browser.close()
