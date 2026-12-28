"""Selection controls across List/Grid with the current compiled content script."""
from pathlib import Path
import json
import base64
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
items=[
 dict(id='libdir_root',kind='folder',name='Library root',parentDirectoryId='',parentDirectoryKnown=True,isRoot=True),
 dict(id='libdir_folder',kind='folder',name='Reports',parentDirectoryId='libdir_root',isRoot=False),
 *[dict(id=f'libfile_{i}',kind='file',name=f'Image {i}.png',remoteToken=f'libfile_{i}',
       fileId=f'file_{i}',parentDirectoryId='libdir_root',parentDirectoryKnown=True,
       extension='png',mimeType='image/png',sourceType='uploaded',sizeBytes=250,modified=f'2026-09-2{i}T01:00:00Z')
   for i in (1,2,3)]
]
initial=json.dumps({'items':items,'indexMeta':{'itemCount':3,'baselineComplete':True},'settings':{'autoIndexOnOpen':False},'supportPrefs':{}})
mock=r'''(() => {window.chrome={i18n:{getUILanguage:()=>'en-US',getMessage:key=>key},
runtime:{onMessage:{addListener:()=>{}},sendMessage:async message=>message.type==='gptlm:get-state'?{ok:true,...__INITIAL__}:{ok:true}},
storage:{local:{get:async()=>({}),set:async()=>{}}}};})();'''.replace('__INITIAL__',initial)
html='''<html data-theme="dark" data-theme-account-id="test-account"><body>
<main><section data-sticky data-collapsible><div role="tablist" aria-label="Library sections"><button role="tab" aria-selected="true">All</button></div><input id="library-search-test"><button aria-haspopup="menu">New</button></section><section id="native"><div role="grid"></div></section></main></body></html>'''
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        page=browser.new_page()
        page.goto('about:blank')
        page.set_content(html)
        png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLk/QAAAABJRU5ErkJggg==')
        page.route('https://chatgpt.com/test-thumb.png',lambda route:route.fulfill(status=200,content_type='image/png',body=png))
        page.evaluate(mock)
        page.evaluate("if (!crypto.randomUUID) crypto.randomUUID = ()=>'00000000-0000-4000-8000-000000000001';")
        page.evaluate("window.__pageMessages=[];window.addEventListener('message',e=>{if(e.data?.source==='gpt-library-manager-extension')window.__pageMessages.push(e.data);});")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        bundle=(ROOT/'dist/content.js').read_text().replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
        page.add_script_tag(content=bundle)
        page.wait_for_selector('#gptlm-tbody tr')
        assert page.locator('#gptlm-select-page').is_hidden()
        assert page.locator('#gptlm-select-all').is_visible()
        assert page.locator('#gptlm-grid-select').is_hidden()
        assert page.locator('#gptlm-tbody tr').count()==4
        # List has real compact image previews, from the same refresh path as Grid.
        page.evaluate("window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')")
        page.wait_for_function("window.__pageMessages.some(m=>m.type==='gptlm:refresh-image-previews')", timeout=4000)
        request=page.evaluate("window.__pageMessages.find(m=>m.type==='gptlm:refresh-image-previews').payload.requestId")
        page.evaluate("""request => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:image-preview-page',payload:{requestId:request,items:[1,2,3].map(n=>({id:'libfile_'+n,
          url:'https://chatgpt.com/test-thumb.png'}))}},'*')""",request)
        page.wait_for_function("document.querySelector('tr[data-item-id=libfile_1] .gptlm-file-icon img')?.naturalWidth===1")
        assert page.locator('#gptlm-tbody .gptlm-file-icon img').count()==3
        assert page.locator('tr[data-item-id="libdir_folder"] input[type=checkbox]').is_enabled()
        assert page.locator('tr[data-item-id="libfile_1"] input[type=checkbox]').is_visible()
        page.locator('#gptlm-select-all').check()
        assert page.locator('#gptlm-tbody tr.selected').count()==3
        assert page.locator('#gptlm-delete').is_enabled()
        assert page.locator('#gptlm-selection').is_visible()
        page.locator('tr[data-item-id="libfile_1"] input[type=checkbox]').uncheck()
        assert page.locator('#gptlm-select-all').evaluate('e=>e.indeterminate')
        assert page.locator('#gptlm-tbody tr.selected').count()==2
        page.locator('#gptlm-grid').click()
        assert page.locator('#gptlm-grid-select').is_visible()
        assert page.locator('#gptlm-select-page').evaluate('e=>e.indeterminate')
        assert page.locator('#gptlm-card-grid article.selected').count()==2
        assert page.locator('#gptlm-tbody tr').count()==0
        assert page.locator('article[data-item-id="libdir_folder"] [data-select-folder]').is_visible()
        assert not page.locator('article[data-item-id="libdir_folder"] [data-select-folder]').is_checked()
        style=page.locator('article[data-item-id="libfile_1"] input[type=checkbox]').evaluate('e=>{let x=e.getBoundingClientRect(),s=getComputedStyle(e);return {w:x.width,h:x.height,opacity:s.opacity,visibility:s.visibility,appearance:s.appearance}}')
        assert style['w']>=17 and style['h']>=17 and style['opacity']=='1' and style['visibility']=='visible',style
        page.locator('#gptlm-select-page').check()
        assert page.locator('#gptlm-card-grid article.selected').count()==3
        assert page.locator('#gptlm-select-page').is_checked()
        page.locator('article[data-item-id="libfile_2"] input[type=checkbox]').uncheck()
        assert page.locator('#gptlm-select-page').evaluate('e=>e.indeterminate')
        assert page.locator('#gptlm-card-grid article.selected').count()==2
        page.locator('#gptlm-list').click()
        assert page.locator('#gptlm-grid-select').is_hidden()
        assert page.locator('#gptlm-tbody tr.selected').count()==2
        assert page.locator('#gptlm-select-all').evaluate('e=>e.indeterminate')
        page.locator('#gptlm-delete').click()
        assert page.locator('#gptlm-modal-backdrop').is_visible()
        assert '2' in page.locator('#gptlm-modal').inner_text()
        print('PASS: List/Grid shared checkbox selection, select-all, mixed-state, delete review, visible boxes, and compact List thumbnails')
        page.close()
    finally:
        browser.close()
