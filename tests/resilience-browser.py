"""Regression: a full sync preserves folder-scoped entries; invalidated extension stops safely."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML='''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main id="main"><div id="host"><section data-sticky>
<input id="library-search-fixture" /><button aria-label="Grid view"></button>
<button aria-label="List view"></button></section><section id="native-original"></section>
</div></main></body></html>'''
ITEMS = [
 {'id':'libdir_root','kind':'folder','name':'Root','isRoot':True,'parentDirectoryId':''},
 {'id':'libdir_A','kind':'folder','name':'A','parentDirectoryId':'libdir_root'},
 {'id':'libdir_A1','kind':'folder','name':'A1','parentDirectoryId':'libdir_A'},
 {'id':'libfile_nested','kind':'file','name':'nested.pdf','remoteToken':'libfile_nested','fileId':'file_nested','parentDirectoryId':'libdir_A1','extension':'pdf','mimeType':'application/pdf'},
 {'id':'libfile_current','kind':'file','name':'current.pdf','remoteToken':'libfile_current','fileId':'file_current','parentDirectoryId':'libdir_root','extension':'pdf','mimeType':'application/pdf'},
 {'id':'libfile_obsolete','kind':'file','name':'obsolete.pdf','remoteToken':'libfile_obsolete','fileId':'file_obsolete','parentDirectoryId':'libdir_root','extension':'pdf','mimeType':'application/pdf'}
]
TOP_LEVEL = [ITEMS[0], ITEMS[1], ITEMS[4]]
SETUP=r'''(() => {
const items=__ITEMS__, mainItems=__MAIN__;
window.__db={items:Object.fromEntries(items.map(x=>[x.id,x]))};
window.__cacheCalls=[];window.__sent=[];window.__invalid=false;
window.chrome={
  i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},
  runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
    window.__cacheCalls.push({type:m.type,ids:m.ids||null});
    if(window.__invalid)throw new Error('Extension context invalidated.');
    if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(window.__db.items),
      folderScans:[{folderId:'libdir_root',ids:['libdir_A','libfile_current','libfile_obsolete'],scannedAt:1},
        {folderId:'libdir_A',ids:['libdir_A1'],scannedAt:1},
        {folderId:'libdir_A1',ids:['libfile_nested'],scannedAt:1}],
      indexMeta:{baselineComplete:true,itemCount:3},settings:{autoIndexOnOpen:false},
      supportPrefs:{autoPromptDisabled:true}};
    if(m.type==='gptlm:cache-batch')for(const item of m.items)window.__db.items[item.id]=item;
    if(m.type==='gptlm:delete-cache')for(const id of m.ids)delete window.__db.items[id];
    return {ok:true};
  }},storage:{local:{get:async()=>({}),set:async()=>{}}}
};
window.addEventListener('message',ev=>{
  const msg=ev.data;
  if(ev.source!==window||msg?.source!=='gpt-library-manager-extension')return;
  window.__sent.push(msg.type);
  if(msg.type==='gptlm:index'){
    const rid=msg.payload.requestId;
    setTimeout(()=>{
      const base={source:'gpt-library-manager-page',accountId:'test-account'};
      window.postMessage({...base,type:'gptlm:index-progress',payload:{requestId:rid,page:1,visited:mainItems.length,items:mainItems}},'*');
      setTimeout(()=>window.postMessage({...base,type:'gptlm:index-complete',payload:{requestId:rid,comprehensive:true,pages:1}},'*'),30);
    },30);
  }
});
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1100,'height':800})
        errors=[]
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(12000)
        page.set_content(HTML)
        page.evaluate(SETUP.replace('__ITEMS__',json.dumps(ITEMS)).replace('__MAIN__',json.dumps(TOP_LEVEL)))
        page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>String(Date.now())+Math.random().toString(16).slice(2)}")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        source=(ROOT/'dist/content.js').read_text()
        source=source.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
        page.add_script_tag(content=source)
        page.wait_for_selector('#gptlm-index:not([disabled])')
        page.evaluate("window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')")
        page.locator('#gptlm-index').click()
        page.wait_for_function("() => !!window.__db.items.libfile_nested && !window.__db.items.libfile_obsolete",timeout=12000)
        assert page.evaluate('window.__db.items.libdir_A1.name')=='A1', 'nested folder must be retained'
        assert page.evaluate('window.__db.items.libfile_nested.name')=='nested.pdf', 'nested file must be retained'
        assert page.evaluate("window.__cacheCalls.filter(x=>x.type==='gptlm:delete-cache').flatMap(x=>x.ids).includes('libfile_nested')") is False
        print('PASS full index removes verified top-level stale record but preserves nested folder/file cache')
        # Reloading an unpacked extension invalidates the already-open content script.
        # Only one failed cache operation should be attempted; subsequent page events must be ignored.
        page.evaluate('window.__invalid=true')
        def emit(n):
            page.evaluate("""n=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
              type:'gptlm:observed-page',payload:{items:[{id:'libfile_late'+n,kind:'file',
                name:'late'+n+'.txt',parentDirectoryId:'libdir_root',remoteToken:'libfile_late'+n,
                fileId:'file_late'+n,extension:'txt'}]}},'*')""",n)
        emit(1)
        page.wait_for_function("() => document.querySelector('#gptlm-toasts')?.textContent.includes('reconnectExtension')")
        count=page.evaluate("window.__cacheCalls.length")
        for i in range(2,6):emit(i)
        page.wait_for_timeout(200)
        assert page.evaluate("window.__cacheCalls.length")==count, 'invalidated extension must stop background requests'
        assert not errors, errors
        print('PASS one persistent reload notice and no cache request storm after context invalidation')
    finally:
        browser.close()
