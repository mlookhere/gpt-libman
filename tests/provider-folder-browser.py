"""Synthetic List/Grid regression for a disconnected Google Drive provider launcher."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main id="main"><div id="host"><section data-sticky data-scroll-collapse>
<input id="library-search-test"/><button aria-label="Grid view"></button><button aria-label="List view"></button>
</section><section id="native-original"></section></div></main></body></html>'''
ITEMS = [
 dict(id='libdir_root',kind='folder',name='Root',parentDirectoryId='',isRoot=True),
 dict(id='gptlm_google_launcher',kind='folder',name='Google Drive',providerKey='google_drive',parentDirectoryId='libdir_root'),
 dict(id='libfile_drive',kind='file',name='linked-only.png',extension='png',parentDirectoryId='gptlm_google_launcher'),
 dict(id='folder-uuid-real',kind='folder',name='Google Drive',parentDirectoryId='libdir_root'),
 dict(id='libdir_report',kind='folder',name='Reports',parentDirectoryId='libdir_root'),
]
SETUP = '''(() => {
 const items = __ITEMS__;
 window.__folderFetches=[];
 window.addEventListener('message',e=>{
  if(e.source!==window||e.data?.source!=='gpt-library-manager-extension'||e.data.type!=='gptlm:load-folder')return;
  const payload=e.data.payload;
  window.__folderFetches.push(payload.folderId);
  setTimeout(()=>{
   const children=items.filter(i=>i.parentDirectoryId===payload.folderId);
   const base={source:'gpt-library-manager-page',accountId:'test-account'};
   window.postMessage({...base,type:'gptlm:folder-page',payload:{...payload,items:children}},'*');
   window.postMessage({...base,type:'gptlm:folder-loaded',payload:{...payload,ids:children.map(i=>i.id)}},'*');
  },10);
 });
 window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'
 ? {ok:true,items,indexMeta:{itemCount:0,baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}}
 : {ok:true}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
})();'''
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 try:
  page=browser.new_page(viewport={'width':1050,'height':850})
  page.goto('about:blank');page.set_content(HTML)
  page.evaluate(SETUP.replace('__ITEMS__',json.dumps(ITEMS)))
  page.add_style_tag(path=str(ROOT/'dist/manager.css'))
  code=(ROOT/'dist/content.js').read_text()
  code=code.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;')
  page.add_script_tag(content=code)
  page.wait_for_selector('tr[data-item-id="folder-uuid-real"]')
  assert page.locator('tr[data-item-id="gptlm_google_launcher"]').count()==0
  assert page.locator('tr[data-item-id="libfile_drive"]').count()==0
  assert page.locator('tr[data-item-id="folder-uuid-real"]').count()==1
  assert not page.evaluate('window.__folderFetches.includes("gptlm_google_launcher")')
  page.locator('#gptlm-grid').click()
  assert page.locator('article[data-item-id="gptlm_google_launcher"]').count()==0
  assert page.locator('article[data-item-id="libfile_drive"]').count()==0
  assert page.locator('article[data-item-id="folder-uuid-real"]').count()==1
  assert 'gptlm_google_launcher' not in page.locator('#gptlm-folder').inner_text()
  page.evaluate('''() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:provider-connections',payload:{providers:{google_drive:true}}},'*')''')
  page.wait_for_selector('article[data-item-id="gptlm_google_launcher"]')
  assert page.locator('article[data-item-id="libfile_drive"]').count()==1
  page.evaluate('''() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:provider-connections',payload:{providers:{google_drive:false}}},'*')''')
  page.wait_for_function('!document.querySelector("article[data-item-id=\\"gptlm_google_launcher\\"]")')
  page.locator('#gptlm-list').click()
  assert page.locator('tr[data-item-id="gptlm_google_launcher"]').count()==0
  assert page.locator('tr[data-item-id="folder-uuid-real"]').count()==1
  print('PASS provider launcher hidden without a connection; appears only when connected; same-name real folder retained in List/Grid')
 finally: browser.close()
