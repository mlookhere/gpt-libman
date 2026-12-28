"""End-to-end synthetic authenticated favorite flow; no ChatGPT account or network access."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main><div id="host"><section data-sticky="true" data-collapsible="true">
<div role="tablist" aria-label="Library sections">
<button role="tab" aria-selected="false">Favorites</button><button role="tab" aria-selected="true">All</button>
</div><input aria-label="Search library"/><button aria-haspopup="menu">New</button>
</section><section data-native="all"></section></div></main></body></html>'''
SETUP = r'''(() => {
const records = [
 {id:'libfile_saved',kind:'file',name:'Native favorite.pdf',remoteToken:'libfile_saved',fileId:'file_saved',parentDirectoryId:'',extension:'pdf',mimeType:'application/pdf'},
 {id:'libfile_plain',kind:'file',name:'Not favorited.pdf',remoteToken:'libfile_plain',fileId:'file_plain',parentDirectoryId:'',extension:'pdf',mimeType:'application/pdf'}
];
const favorites = window.__favorites = new Map([['libfile_saved','fav_saved']]);
window.__requests = [];
window.fetch = async (input,init={}) => {
 const url = new URL(typeof input === 'string' ? input : input.url,'https://chatgpt.com/library?tab=all');
 const method = init.method || input?.method || 'GET';
 const body = init.body ? JSON.parse(init.body) : {};
 window.__requests.push({method,path:url.pathname,body});
 const response = (json,status=200) => new Response(status===204 ? null : JSON.stringify(json),
   {status,headers:{'content-type':'application/json'}});
 if (url.pathname.endsWith('/nodes')) return response({items:records,cursor:null});
 if (url.pathname.endsWith('/favorites/status')) return response({items:body.target_refs.map(ref=>({
   target_ref:ref,availability:'available',favorite:favorites.has(ref.library_file_id) ?
     {favorite_id:favorites.get(ref.library_file_id),target_ref:ref} : null
 }))});
 // Deliberately unavailable, to verify per-file status fallback works without a favorites listing.
 if (url.pathname.endsWith('/favorites') && method==='GET') return response({error:'Unavailable'},404);
 if (url.pathname.endsWith('/favorites') && method==='POST') {
   const id=body.target_ref.library_file_id;
   if(favorites.has(id)) throw new Error('Duplicate creation');
   const favoriteId='fav_added'; favorites.set(id,favoriteId);
   return response({favorite_id:favoriteId,target_ref:body.target_ref});
 }
 if (url.pathname.includes('/favorites/') && method==='DELETE') {
   const favoriteId=decodeURIComponent(url.pathname.split('/').at(-1));
   const file=[...favorites].find(([,id])=>id===favoriteId)?.[0];
   if(!file) return response({error:'not found'},404);
   favorites.delete(file); return response(null,204);
 }
 throw new Error('Unexpected fixture request '+method+' '+url.pathname);
};
window.chrome={
 i18n:{getUILanguage:()=> 'en-US',getMessage:key=>key},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async ({type})=> type==='gptlm:get-state' ?
   {ok:true,items:records,indexMeta:{itemCount:2,baselineComplete:true},settings:{autoIndexOnOpen:false},supportPrefs:{}} :
   {ok:true}},
 storage:{local:{get:async()=>({}),set:async()=>{}}}
};
})();'''

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        page = browser.new_page()
        page.set_default_timeout(10000)
        page_errors = []
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        page.goto('about:blank')
        page.set_content(HTML)
        page.evaluate(SETUP)
        page.evaluate("""() => { let sequence = 0; if (!crypto.randomUUID)
          crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12,'0')}`; }""")
        page.evaluate("""() => {const send=window.postMessage.bind(window); window.postMessage=(value)=>send(value,'*')}""")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        base="const location = {origin:'https://chatgpt.com',href:'https://chatgpt.com/library?tab=all',pathname:'/library',search:'?tab=all'};"
        page.add_script_tag(content=(ROOT/'dist/page-hook.js').read_text().replace('\"use strict\";', '\"use strict\";\n'+base,1))
        content=(ROOT/'dist/content.js').read_text().replace(
            'return location.pathname === "/library" || location.pathname.startsWith("/library/");',
            'return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");', 'return true;')
        page.add_script_tag(content=content.replace('\"use strict\";', '\"use strict\";\n'+base,1))
        page.wait_for_selector('tr[data-item-id="libfile_saved"] [data-star]')
        assert page.locator('tr[data-item-id="libfile_saved"] [data-star]').count()==1
        page.evaluate("""() => fetch('https://chatgpt.com/backend-api/files/library/nodes', {
          headers:{authorization:'fixture-bearer','chatgpt-account-id':'test-account'}})""")
        page.wait_for_function('''() => {
          const saved=document.querySelector('tr[data-item-id="libfile_saved"] [data-star]');
          const plain=document.querySelector('tr[data-item-id="libfile_plain"] [data-star]');
          return saved?.getAttribute('aria-pressed')==='true' && !saved.disabled &&
            plain?.getAttribute('aria-pressed')==='false' && !plain.disabled;
        }''')
        page.locator('tr[data-item-id="libfile_saved"] [data-star]').click()
        page.wait_for_function('''() => !window.__favorites.has('libfile_saved') &&
          document.querySelector('tr[data-item-id="libfile_saved"] [data-star]')?.getAttribute('aria-pressed')==='false' ''')
        page.locator('tr[data-item-id="libfile_plain"] [data-star]').click()
        page.wait_for_function('''() => window.__favorites.get('libfile_plain')==='fav_added' &&
          document.querySelector('tr[data-item-id="libfile_plain"] [data-star]')?.getAttribute('aria-pressed')==='true' ''')
        page.locator('#gptlm-grid').click()
        page.wait_for_function('''() =>
          document.querySelector('article[data-item-id="libfile_plain"] [data-star]')?.getAttribute('aria-pressed')==='true' ''')
        page.locator('article[data-item-id="libfile_plain"] [data-star]').click()
        page.wait_for_function('''() => window.__favorites.size===0 &&
          document.querySelector('article[data-item-id="libfile_plain"] [data-star]')?.getAttribute('aria-pressed')==='false' ''')
        history = page.evaluate('window.__requests')
        creates = [r for r in history if r['method']=='POST' and r['path'].endswith('/favorites')]
        deletes = [r for r in history if r['method']=='DELETE' and '/favorites/' in r['path']]
        statuses = [r for r in history if r['path'].endswith('/favorites/status')]
        assert len(creates)==1, history
        assert [r['path'].split('/')[-1] for r in deletes]==['fav_saved','fav_added'], history
        assert all(r['body'].get('target_refs') for r in statuses), history
        assert page.locator('article[data-item-id="libfile_plain"] [data-star]').get_attribute('aria-pressed')=='false'
        assert not page_errors, page_errors
        print('PASS favorite status hydration, 200 create, 204 delete and List/Grid synchronization without GET listing')
    finally:
        browser.close()
