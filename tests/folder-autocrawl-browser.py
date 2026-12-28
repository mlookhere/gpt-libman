"""Regression: autonomous breadth/queue folder crawl, durable empty/unknown distinctions and reload."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main id="main"><div id="host"><section data-sticky data-scroll-collapse>
<input id="library-search-test" placeholder="Search Library" /><button aria-label="Grid view" aria-pressed="false"></button>
<button aria-label="List view" aria-pressed="true"></button></section>
<section id="native-original"></section></div></main></body></html>'''
ROOT_ITEM={'id':'libdir_root','kind':'folder','name':'Root','parentDirectoryId':'','isRoot':True}
A={'id':'libdir_A','kind':'folder','name':'A','parentDirectoryId':'libdir_root'}
B={'id':'libdir_B','kind':'folder','name':'B','parentDirectoryId':'libdir_root'}
A1={'id':'libdir_A1','kind':'folder','name':'A1','parentDirectoryId':'libdir_A'}
A2={'id':'libdir_A2','kind':'folder','name':'A2','parentDirectoryId':'libdir_A'}
A1A={'id':'libdir_A1a','kind':'folder','name':'A1a','parentDirectoryId':'libdir_A1'}
PHANTOM={'id':'gptlm_synthetic-folder','kind':'folder','name':'Unverified','parentDirectoryId':'libdir_root'}
FILE={'id':'libfile_leaf','kind':'file','name':'leaf.txt','parentDirectoryId':'libdir_A1',
      'fileId':'file_leaf','remoteToken':'libfile_leaf','extension':'txt','mimeType':'text/plain'}
BY_FOLDER={'libdir_root':[A,B,PHANTOM],'libdir_A':[A1,A2],'libdir_B':[],
           'libdir_A1':[A1A,FILE],'libdir_A2':[],'libdir_A1a':[]}
SETUP=r'''(() => {
 const data=__DATA__, catalog=__LOCALE__;
 window.__db={items:data.items,scans:data.scans};
 window.__fetches=[];window.__firstFailure=__FAIL__;window.__indexRequests=[];
 window.addEventListener('message',event=>{
   const msg=event.data;
   if(event.source!==window || msg?.source!=='gpt-library-manager-extension')return;
   if(msg.type==='gptlm:index') {
     window.__indexRequests.push(msg.payload);
     setTimeout(()=>{
       const base={source:'gpt-library-manager-page',accountId:'test-account'};
       const items=Object.values(window.__db.items);
       window.postMessage({...base,type:'gptlm:index-progress',payload:{requestId:msg.payload.requestId,page:1,visited:items.length,items}},'*');
       setTimeout(()=>window.postMessage({...base,type:'gptlm:index-complete',payload:{requestId:msg.payload.requestId,comprehensive:true,pages:1}},'*'),10);
     },5);
     return;
   }
   if(msg.type!=='gptlm:load-folder')return;
   const p=msg.payload;
   window.__fetches.push(p.folderId);
   const kids=__CHILDREN__[p.folderId]||[];
   setTimeout(()=>{
     const base={source:'gpt-library-manager-page',accountId:'test-account'};
     if(p.folderId==='libdir_B' && window.__firstFailure){
       window.__firstFailure=false;
       window.postMessage({...base,type:'gptlm:folder-load-error',payload:{...p,error:'temporary API failure'}},'*');
       return;
     }
     window.postMessage({...base,type:'gptlm:folder-page',payload:{...p,items:kids}},'*');
     window.postMessage({...base,type:'gptlm:folder-loaded',payload:{...p,ids:kids.map(c=>c.id)}},'*');
   },5);
 });
 window.chrome={
  i18n:{getUILanguage:()=>'en-US',getMessage:(k,args)=>(catalog[k]?.message||k).replace(/\$P(\d+)\$/g,(_,n)=>args?.[n-1]||'')},
  runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
    if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(window.__db.items),
      folderScans:Object.values(window.__db.scans),indexMeta:{baselineComplete:true},
      settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}};
    if(m.type==='gptlm:cache-batch')for(const item of m.items)window.__db.items[item.id]=item;
    if(m.type==='gptlm:save-folder-scan')window.__db.scans[m.scan.folderId]={...m.scan,scannedAt:Date.now()};
    if(m.type==='gptlm:invalidate-folder-scans')for(const id of m.folderIds)delete window.__db.scans[id];
    return {ok:true};
  }},storage:{local:{get:async()=>({}),set:async()=>{}}}
 };
})();'''

def setup(page, data, first_failure):
    page.set_content(HTML)
    page.evaluate(SETUP.replace('__DATA__',json.dumps(data))
                        .replace('__FAIL__','true' if first_failure else 'false')
                        .replace('__LOCALE__',(ROOT/'public/_locales/en/messages.json').read_text())
                        .replace('__CHILDREN__',json.dumps(BY_FOLDER)))
    page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-'+Math.floor(Math.random()*1e12).toString().padStart(12,'0')}")
    page.add_style_tag(path=str(ROOT/'dist/manager.css'))
    source=(ROOT/'dist/content.js').read_text()
    source=source.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;')
    source=source.replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
    page.add_script_tag(content=source)
    page.wait_for_selector('tr[data-item-id="libdir_A"]')
    page.evaluate("window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')")

with sync_playwright() as playwright:
    browser=playwright.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1200,'height':900})
        page.set_default_timeout(15000)
        errors=[]
        page.on('pageerror',lambda error: errors.append(str(error)))
        setup(page, {'items':{i['id']:i for i in [ROOT_ITEM,A,B]},'scans':{}}, True)
        page.wait_for_function("() => Object.keys(window.__db.scans).length===5 && !window.__firstFailure")
        assert len(page.evaluate('window.__fetches'))==6, page.evaluate('window.__fetches')
        assert page.evaluate('window.__db.items.libfile_leaf.name')=='leaf.txt'
        assert page.evaluate("window.__db.scans.libdir_A1a.ids.length") == 0, 'empty folder must be positively confirmed'
        assert page.evaluate("!window.__db.scans.libdir_B"), 'failed listing must not be recorded as empty'
        status = page.locator('#gptlm-folder-status-line').inner_text()
        assert 'Checking folders…' in status, status
        assert 'libdir_' not in status and 'not scanned' not in status and 'indexed' not in status, status
        assert page.locator('#gptlm-index-children').count()==0, 'folder crawling must not require a second action'
        assert page.locator('#gptlm-folder-refresh').count()==0, 'one refresh action for the entire Library'
        assert page.locator('#gptlm-full-index').count()==0, 'no duplicate full-refresh button'
        # Failure is not marked empty; bounded automatic retry succeeds without opening B.
        page.wait_for_function("() => !!window.__db.scans.libdir_B", timeout=12000)
        assert page.evaluate("window.__fetches.filter(x=>x==='libdir_B').length") == 2
        status = page.locator('#gptlm-folder-status-line').inner_text()
        assert status == 'All folders are up to date', status
        assert 'Empty folder' in page.locator('tr[data-item-id="libdir_B"] .gptlm-file-sub').inner_text()
        assert 'Items inside: 2' in page.locator('tr[data-item-id="libdir_A"] .gptlm-file-sub').inner_text()
        assert 'Empty folder' in page.locator('tr[data-item-id="libdir_B"] .gptlm-file-sub').inner_text()
        assert not page.evaluate("window.__fetches.includes('gptlm_synthetic-folder')"), 'never send synthetic IDs to native folder API' 
        page.locator('tr[data-item-id="libdir_A"] [data-open-file]').click()
        page.locator('tr[data-item-id="libdir_A1"] [data-open-file]').click()
        assert page.locator('tr[data-item-id="libfile_leaf"]').count()==1
        assert 'Empty folder' in page.locator('tr[data-item-id="libdir_A1a"] .gptlm-file-sub').inner_text()
        print('PASS nested autocrawl, bounded transient retries, invalid-ID filtering, verified empty/unknown states')
        saved=page.evaluate('JSON.parse(JSON.stringify(window.__db))')
        page.close()
        reloaded=browser.new_page(viewport={'width':1200,'height':900})
        reloaded.set_default_timeout(15000)
        reloaded.on('pageerror',lambda error: errors.append(str(error)))
        setup(reloaded,saved,False)
        reloaded.wait_for_timeout(700)
        assert reloaded.evaluate('window.__fetches')==[], 'complete listings must persist across reloads'
        assert 'All folders are up to date' in reloaded.locator('#gptlm-folder-status-line').inner_text()
        assert reloaded.locator('#gptlm-index').inner_text()=='Refresh all files'
        reloaded.locator('#gptlm-index').click()
        reloaded.wait_for_function("() => window.__indexRequests.length===1")
        reloaded.wait_for_function("() => window.__fetches.length>=6")
        reloaded.wait_for_function("() => Object.keys(window.__db.scans).length===6")
        assert len(reloaded.evaluate('window.__fetches'))==6, 'one Library refresh must scan each known folder once'
        assert not errors,errors
        reloaded.wait_for_function("() => document.querySelector('#gptlm-index').textContent === 'Refresh all files'")
        assert 'files ready' in reloaded.locator('#gptlm-index-title').inner_text()
        print('PASS cached folders remain ready after reload; one Refresh library action rechecks all descendants')
    finally:
        browser.close()
