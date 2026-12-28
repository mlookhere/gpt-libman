"""Simple custom Library menus: no broken native menu handoff."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HTML='''<!DOCTYPE html><html data-theme="dark" data-theme-account-id="test-account"><head></head><body>
<main id="main"><div id="host"><section data-sticky="true" id="native-header">
<div role="tablist" aria-label="Library sections"><button role="tab">Suggested</button><button role="tab">Favorites</button><button role="tab">Folders</button><button role="tab">Images</button><button role="tab" aria-selected="true">All</button></div>
<input id="artifacts-library-search-input" aria-label="Search library" />
<button id="native-new" aria-haspopup="menu" aria-expanded="false">New</button>
</section><section id="native-content" data-native="true">
<div data-page-table-selection-id="libfile_test2"><span>Report.pdf</span><button id="native-file-menu" aria-haspopup="menu" aria-expanded="false" aria-label="Open actions menu for Report.pdf">⋯</button></div>
</section></div></main></body></html>'''
STUB='''(() => {
window.chrome={i18n:{getUILanguage:()=>"en-US",getMessage:k=>k},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
if(m.type==="gptlm:get-state")return {ok:true,items:[{id:"libfile_test2",kind:"file",name:"Report.pdf",remoteToken:"libfile_test2",fileId:"file_test2",extension:"pdf",parentDirectoryId:"libdir_root"}],indexMeta:{itemCount:1,baselineComplete:true},settings:{autoIndexOnOpen:false},supportPrefs:{}};
return {ok:true};}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
window.__nativeClicks={new:0,file:0};
for(const [kind,id] of [["new","native-new"],["file","native-file-menu"]]){
 const b=document.getElementById(id);
 b.addEventListener('click',()=>{ window.__nativeClicks[kind]++;
 const existing=document.querySelector('#site-menu');if(existing)existing.remove();
 const next=b.getAttribute('aria-expanded')==='true'?'false':'true';b.setAttribute('aria-expanded',next);
 if(next==='true'){const menu=document.createElement('div');menu.id='site-menu';menu.setAttribute('role','menu');menu.style='position:fixed;top:90px;right:20px;background:rgb(40,40,40);color:white;padding:10px;';menu.textContent=kind==='new'?'Native creation options':'Native file actions';document.body.append(menu);}
 });
}
})();'''

with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 try:
  page=browser.new_page()
  page.goto('about:blank')
  page.set_content(HTML)
  page.evaluate(STUB)
  page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000001';}")
  page.add_style_tag(path=str(ROOT/'dist/manager.css'))
  content=(ROOT/'dist/content.js').read_text().replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;').replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;')
  page.add_script_tag(content=content)
  page.wait_for_selector('#gptlm-root')
  assert not page.locator('#native-header').is_visible(), 'native surface starts hidden'
  page.locator('#gptlm-new').click()
  new_menu=page.locator('#gptlm-new-menu')
  assert new_menu.is_visible()
  assert new_menu.locator('button').count()==2, 'only Upload files and New folder should remain'
  assert new_menu.locator('#gptlm-upload').count()==1
  assert new_menu.locator('#gptlm-create-folder').count()==1
  assert page.locator('#gptlm-new-other').count()==0
  assert not page.locator('#native-header').is_visible(), 'opening New must not switch views'
  new_menu.locator('#gptlm-create-folder').click()
  assert page.locator('#gptlm-folder-form').count()==1, 'New folder remains usable'
  page.locator('#gptlm-modal [data-close]').first.click()
  print('PASS + New has only Upload files and New folder; creates folder without native handoff')

  page.locator('#gptlm-list').click()
  page.locator('tr[data-item-id="libfile_test2"] [data-native-actions]').click()
  menu=page.locator('#gptlm-row-actions-popover')
  assert menu.is_visible()
  assert menu.locator('[data-open]').count()==1
  assert menu.locator('[data-move]').count()==1
  assert menu.locator('[data-star]').count()==1
  assert menu.locator('[data-native]').count()==0
  assert menu.locator('button').count()==3, 'no broken native action entry'
  assert not page.locator('#native-header').is_visible()
  assert page.locator('#gptlm-return-to-library').count()==0
  menu.locator('[data-star]').click()
  assert page.locator('#gptlm-root').is_visible()
  assert page.locator('.gptlm-toast.error').count()==0
  assert page.evaluate('window.__nativeClicks.new===0 && window.__nativeClicks.file===0')
  print('PASS file menu keeps Open, Move and Favorite; native actions and return mode are absent')
 finally:
  browser.close()
