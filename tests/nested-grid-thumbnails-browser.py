"""Nested-folder image hydration must use the folder-scoped native API and draw Grid thumbnails."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
import json

ROOT=Path(__file__).resolve().parents[1]
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF4sAAAAASUVORK5CYII=')
HTML='''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body><main id="main">
<section data-sticky data-scroll-collapse><input id="library-search-test" placeholder="Search Library" />
<button aria-label="Grid view"></button><button aria-label="List view"></button></section>
<section id="native-original"><div role="grid"><div role="row">Native row</div></div></section></main></body></html>'''
root={'id':'libdir_root','kind':'folder','name':'Root','isRoot':True,'parentDirectoryId':''}
folder={'id':'libdir_nested','kind':'folder','name':'Photos','parentDirectoryId':'libdir_root'}
subfolder={'id':'libdir_deep','kind':'folder','name':'2026','parentDirectoryId':'libdir_nested'}
image={'id':'libfile_deepimg','remoteToken':'libfile_deepimg','fileId':'file_deepimg','kind':'file','name':'View.png',
       'extension':'png','mimeType':'image/png','parentDirectoryId':'libdir_deep','previewUrl':''}
folder_img={'id':'libdir_cover','kind':'folder','name':'Covers','parentDirectoryId':'libdir_root',
            'previewUrl':'https://chatgpt.com/thumb-fixture.png?id=cover'}

SETUP='''(() => {
window.__requests=[];window.__calls=[];window.__pageMessages=[];
window.addEventListener('message', event => {
 if(event.source===window && event.data?.source==='gpt-library-manager-extension')window.__requests.push(event.data);if(event.source===window && event.data?.source==='gpt-library-manager-page')window.__pageMessages.push(event.data);
});
window.chrome={i18n:{getUILanguage:()=>'en-US',getMessage:key=>key},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'?{
   ok:true,items:__ITEMS__,folderScans:[{folderId:'libdir_root',ids:['libdir_nested','libdir_cover']},
   {folderId:'libdir_nested',ids:['libdir_deep']},{folderId:'libdir_deep',ids:['libfile_deepimg']}],
   indexMeta:{baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:50},supportPrefs:{autoPromptDisabled:true}
 }:{ok:true}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
window.fetch=async (input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url,'https://chatgpt.com');
 window.__calls.push({path:url.pathname,parent:url.searchParams.get('parent_directory_id'),
   hydrate:url.searchParams.get('hydrate_folder_thumbnails')});
 const scoped=url.searchParams.get('parent_directory_id');
 const data=scoped==='libdir_deep'?[{id:'libfile_deepimg',file_id:'file_deepimg',name:'View.png',
    mime_type:'image/png',parent_directory_id:'libdir_deep',thumbnail_preview_url:'https://chatgpt.com/thumb-fixture.png?id=deep'}]:[];
 return new Response(JSON.stringify({nodes:data,has_more:false}),{status:200,headers:{'content-type':'application/json'}});
};
})();'''

with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  try:
    page=browser.new_page(viewport={'width':1180,'height':780})
    page.set_default_timeout(10000)
    page.route('https://chatgpt.com/thumb-fixture.png*',lambda route:route.fulfill(status=200,content_type='image/png',body=PNG))
    page.goto('about:blank')
    page.set_content(HTML)
    page.evaluate(SETUP.replace('__ITEMS__',json.dumps([root,folder,subfolder,image,folder_img])))
    page.evaluate("() => { if (!crypto.randomUUID) crypto.randomUUID=()=>('00000000-0000-4000-8000-'+Math.floor(Math.random()*1e12).toString().padStart(12,'0')); }")
    page.add_style_tag(path=str(ROOT/'dist/manager.css'))
    hook=(ROOT/'dist/page-hook.js').read_text()
    hook=hook.replace('},location.origin);','},"*");').replace('}, location.origin);','}, "*");')
    hook=hook.replace('new URL(item.previewUrl, location.origin)', 'new URL(item.previewUrl, "https://chatgpt.com")').replace('new URL(item.previewUrl,location.origin)', 'new URL(item.previewUrl,"https://chatgpt.com")')
    page.add_script_tag(content=hook)
    # Teach the page hook a real native /nodes template without issuing a live request.
    page.evaluate("() => window.fetch('https://chatgpt.com/backend-api/files/library/nodes', {headers:{authorization:'Bearer fixture'}})")
    content=(ROOT/'dist/content.js').read_text()
    content=content.replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
    content=content.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;')
    page.add_script_tag(content=content)
    page.wait_for_selector('tr[data-item-id="libdir_nested"]')
    page.locator('#gptlm-grid').click()
    page.wait_for_selector('article[data-item-id="libfile_deepimg"]')
    page.evaluate("() => window.postMessage({source:'gpt-library-manager-page',type:'gptlm:auth-ready',accountId:'test-account',payload:{}},'*')")
    page.wait_for_function("() => window.__calls.some(c=>c.parent==='libdir_deep' && c.hydrate==='true')")
    page.wait_for_function("() => document.querySelector('article[data-item-id=libfile_deepimg] img')?.naturalWidth===1")
    assert page.locator('article[data-item-id="libfile_deepimg"] img').get_attribute('src').endswith('id=deep')
    assert page.locator('article[data-item-id="libfile_deepimg"] .gptlm-card-image').count()==1
    assert page.locator('#gptlm-tbody tr').count()==0
    print('PASS deep nested Grid image resolved from its parent /nodes listing; real thumbnail loaded')
    page.locator('#gptlm-folder').select_option('libdir_deep')
    page.locator('#gptlm-list').click()
    assert page.locator('#gptlm-tbody tr[data-item-id="libfile_deepimg"] img').count()==1
    print('PASS cached signed thumbnail remains visible when switching Grid to List')
    page.locator('#gptlm-folder').select_option('')
    page.locator('#gptlm-grid').click()
    card=page.locator('article[data-item-id="libdir_cover"]')
    assert card.count()==1
    # Cached signed URLs expire and are stripped at startup. A fresh native
    # folder cover should draw on the visible card; other folders retain icons.
    assert card.locator('.gptlm-card-preview').count()==1
    page.evaluate('''() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
      type:'gptlm:observed-page',payload:{items:[{id:'libdir_cover',kind:'folder',name:'Covers',
      parentDirectoryId:'libdir_root',previewUrl:'https://chatgpt.com/thumb-fixture.png?id=cover'}]}},'*')''')
    page.wait_for_function("() => document.querySelector('article[data-item-id=libdir_cover] img')?.naturalWidth===1")
    assert page.locator('article[data-item-id="libdir_nested"] .gptlm-card-preview svg').count()==1
    print('PASS fresh native folder-cover thumbnail draws while other folders retain their icons')
  finally:
    browser.close()
