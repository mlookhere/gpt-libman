"""Verify a rapid stream of indexed pages is cached and rendered as one snapshot."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main id="main"><div id="library-host"><section data-sticky data-scroll-collapse>
<input id="library-search-test" placeholder="Search library"/>
<button aria-label="Grid view" aria-pressed="false"></button>
<button aria-label="List view" aria-pressed="true"></button></section>
<section id="native-original"><div role="grid"><div role="row">Native row</div></div></section>
</div></main></body></html>'''
SETUP = '''(() => {
window.__messages = [];
window.__cacheWrites = [];
window.addEventListener('message', e => {
  if (e.source === window && e.data?.source === 'gpt-library-manager-extension')
    window.__messages.push(e.data);
});
window.chrome = {
  i18n:{getUILanguage:()=> 'en-US', getMessage:(k,args)=>({fullSyncButton:'Refresh all files',filesCached:`${args?.[0]||0} files ready`,hideFolders:'Hide folders',showFolders:'Show folders'}[k]||k)},
  runtime:{onMessage:{addListener:()=>{}},sendMessage:async m => {
    if (m.type === 'gptlm:get-state') return {ok:true,items:[],indexMeta:null,
      settings:{rowsPerPage:100,autoIndexOnOpen:false},supportPrefs:{}};
    if (m.type === 'gptlm:cache-batch') window.__cacheWrites.push(m.items.length);
    return {ok:true};
  }},
  storage:{local:{get:async()=>({}),set:async()=>{}}}
};
})();'''

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        page = browser.new_page(viewport={'width': 1200, 'height': 800})
        page.set_default_timeout(10000)
        failures = []
        page.on('pageerror', lambda error: failures.append(str(error)))
        page.goto('about:blank')
        page.set_content(HTML)
        page.evaluate(SETUP)
        page.evaluate("() => { let id=0; if (!crypto.randomUUID) crypto.randomUUID=()=>`00000000-0000-4000-8000-${String(++id).padStart(12,'0')}`; }")
        page.evaluate("() => {const send=window.postMessage.bind(window); window.postMessage=(value)=>send(value,'*')}")
        page.add_style_tag(path=str(ROOT / 'dist/manager.css'))
        bundle = (ROOT / 'dist/content.js').read_text().replace(
            'return location.pathname === "/library" || location.pathname.startsWith("/library/");',
            'return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");', 'return true;')
        base = "const location = {origin:'https://chatgpt.com',href:'https://chatgpt.com/library?tab=all',pathname:'/library',search:'?tab=all'};"
        page.add_script_tag(content=bundle.replace('"use strict";', '"use strict";\n' + base, 1))
        page.wait_for_selector('#gptlm-index')
        page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
          type:'gptlm:auth-ready',accountId:'test-account',payload:{}},'*')""")
        page.wait_for_function("window.__messages.some(m => m.type === 'gptlm:get-favorites')")
        page.wait_for_function("!document.querySelector('#gptlm-index').disabled")
        page.locator('#gptlm-index').click()
        page.wait_for_function("window.__messages.some(m => m.type === 'gptlm:index')")
        result = page.evaluate('''() => {
          const requestId = window.__messages.find(m=>m.type==='gptlm:index').payload.requestId;
          const tbody = document.querySelector('#gptlm-tbody');
          let renders = 0;
          const observer = new MutationObserver(records => {
            renders += records.filter(record=>record.type==='childList' && record.removedNodes.length).length;
          });
          observer.observe(tbody, {childList:true});
          for (let pageNumber=1;pageNumber<=24;pageNumber++) {
            const items = Array.from({length:100},(_,index)=>{
              const number=(pageNumber-1)*100+index;
              return {id:`libfile_perf${number}`,kind:'file',name:`File ${number}.txt`,
                remoteToken:`libfile_perf${number}`,fileId:`file_perf${number}`,
                extension:'txt',mimeType:'text/plain',parentDirectoryId:'',
                sourceType:'unknown',sizeBytes:10,modified:'2026-09-28T00:00:00Z'};
            });
            window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
              type:'gptlm:index-progress',payload:{requestId,mode:'full',page:pageNumber,
                visited:pageNumber*100,items}},'*');
          }
          window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
            type:'gptlm:index-complete',payload:{requestId,mode:'full',comprehensive:true,
              pages:24,visited:2400}},'*');
          window.__renderCount = ()=>renders;
          return requestId;
        }''')
        page.wait_for_function("""() =>
          document.querySelector('#gptlm-filters [data-filter="all"] .gptlm-filter-count')
            ?.textContent?.replace(/\\D/g,'') === '2400'""")
        page.wait_for_function("document.querySelector('#gptlm-index-title')?.textContent==='2,400 files ready'")
        assert page.locator('#gptlm-tbody tr').count() == 100
        assert sum(page.evaluate('window.__cacheWrites')) == 2400
        assert len(page.evaluate('window.__cacheWrites')) <= 6
        assert page.evaluate('window.__renderCount()') <= 3, page.evaluate('window.__renderCount()')
        assert not failures, failures
        print('PASS 24 streamed pages / 2,400 files: final state correct, <=6 batch writes and <=3 list replacements')
    finally:
        browser.close()
