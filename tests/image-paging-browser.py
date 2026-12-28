"""Validate progressive paging and image previews past the first batch."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
import json

ROOT = Path(__file__).resolve().parents[1]
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF4sAAAAASUVORK5CYII=')
RECORDS = [dict(id=f'libfile_img{i}', kind='file', remoteToken=f'libfile_img{i}', fileId=f'file_img{i}',
                name=f'Image {i}.png', extension='png', mimeType='image/png', sourceType='generated',
                parentDirectoryId='', previewUrl='', modified='2026-09-27T00:00:00Z') for i in range(135)]
HTML = '''<html data-theme="dark" data-theme-account-id="test-account"><body><main id="main">
<div id="library-host"><section data-sticky data-scroll-collapse>
<input id="library-search-test" placeholder="Search library" />
<button aria-label="Grid view" aria-pressed="false"></button>
<button aria-label="List view" aria-pressed="true"></button></section>
<section id="native-original"><div role="grid"><div role="row">Native row</div></div></section>
</div></main></body></html>'''
SCRIPT = '''(() => {
const requests = window.__requests = [];
window.addEventListener('message',e => {if(e.source===window && e.data?.source==='gpt-library-manager-extension') requests.push(e.data);});
window.chrome = {
  i18n:{getUILanguage:()=>'en-US',getMessage:k=>k},
  runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'?{
    ok:true,items:__ITEMS__,indexMeta:{itemCount:135,baselineComplete:true},
    settings:{rowsPerPage:25,autoIndexOnOpen:false},supportPrefs:{}
  }:{ok:true}},
  storage:{local:{get:async()=>({}),set:async()=>{}}}
};
})();'''

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        page = browser.new_page(viewport={'width': 1120, 'height': 700})
        page.set_default_timeout(10000)
        page.goto('about:blank')
        page.route('https://chatgpt.com/thumb-fixture.png*',
                   lambda route: route.fulfill(status=200, content_type='image/png', body=PNG))
        page.set_content(HTML)
        page.evaluate(SCRIPT.replace('__ITEMS__',json.dumps(RECORDS)))
        page.evaluate("() => { if (!crypto.randomUUID) crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000001'; }")
        page.add_style_tag(path=str(ROOT / 'dist/manager.css'))
        bundle=(ROOT / 'dist/content.js').read_text()
        bundle=bundle.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
        page.add_script_tag(content=bundle)
        page.wait_for_selector('#gptlm-tbody tr')
        page.locator('#gptlm-grid').click()
        assert page.locator('#gptlm-card-grid article').count()>=25
        assert page.locator('#gptlm-tbody tr').count()==0
        assert page.locator('#gptlm-next').count()==0
        assert page.locator('#native-original').evaluate('el=>getComputedStyle(el).display')=='none'
        print('PASS first batch has 25 grid cards and no list rows or Next button')
        assert page.locator('#gptlm-grid-select').is_visible()
        page.locator('#gptlm-select-page').check()
        assert page.locator('#gptlm-card-grid article input:checked').count()==page.locator('#gptlm-card-grid article').count()
        assert page.locator('#gptlm-selection').is_visible()
        page.locator('#gptlm-select-page').uncheck()
        assert page.locator('#gptlm-card-grid article input:checked').count()==0
        print('PASS grid header checkbox selects and clears loaded files')

        page.evaluate('''() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:auth-ready',payload:{}},'*')''')
        page.wait_for_function("window.__requests.some(e=>e.type==='gptlm:refresh-image-previews')")
        rid=page.evaluate("window.__requests.find(e=>e.type==='gptlm:refresh-image-previews').payload.requestId")
        # The later image is sent before its batch is rendered. It must remain
        # available in transient memory and be used when that batch scrolls in.
        page.evaluate('''rid => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:image-preview-page',payload:{requestId:rid,items:[
          {id:'libfile_img8',url:'https://chatgpt.com/thumb-fixture.png?id=8'},
          {id:'libfile_img45',url:'https://chatgpt.com/thumb-fixture.png?id=45'},
          {id:'libfile_img125',url:'https://chatgpt.com/thumb-fixture.png?id=125'}
          ]}},'*')''',rid)
        page.wait_for_function("document.querySelector('article[data-item-id=libfile_img8] img')?.naturalWidth===1")
        print('PASS first-batch signed image preview loads after listing hydration')

        previous=page.locator('#gptlm-card-grid article').count()
        while previous<135:
            page.locator('#gptlm-pager').scroll_into_view_if_needed()
            page.wait_for_function('(n)=>document.querySelectorAll("#gptlm-card-grid article").length>n',arg=previous)
            count=page.locator('#gptlm-card-grid article').count()
            assert count==min(135,previous+25),(count,previous)
            assert page.locator('#gptlm-tbody tr').count()==0
            previous=count
        assert page.locator('article[data-item-id="libfile_img45"] img').count()==1
        assert page.locator('article[data-item-id="libfile_img125"] img').count()==1
        assert page.locator('article[data-item-id="libfile_img125"] img').get_attribute('src').endswith('id=125')
        page.wait_for_function("document.querySelector('article[data-item-id=libfile_img125] img')?.naturalWidth===1")
        assert page.locator('#gptlm-pager').inner_text().strip()
        assert page.locator('#gptlm-next').count()==0
        print('PASS scroll loads every successive 25-card batch; later signed images render correctly')

        page.locator('#gptlm-list').click()
        assert page.locator('#gptlm-card-grid article').count()==0
        assert page.locator('#gptlm-tbody tr').count()==135
        assert page.locator('#gptlm-card-grid').evaluate('el=>getComputedStyle(el).display')=='none'
        assert not page.locator('#gptlm-grid-select').is_visible()
        for i in (8,45,125):
            thumb=page.locator(f'#gptlm-tbody tr[data-item-id="libfile_img{i}"] .gptlm-file-icon img')
            assert thumb.count()==1, ('missing list thumbnail',i)
            assert thumb.get_attribute('src').endswith(f'id={i}')
        page.locator('#gptlm-tbody tr[data-item-id="libfile_img125"] .gptlm-file-icon img').scroll_into_view_if_needed()
        page.wait_for_function('''() => document.querySelector('#gptlm-tbody tr[data-item-id="libfile_img125"] .gptlm-file-icon img')?.naturalWidth===1''')
        page.locator('#gptlm-select-all').check()
        assert page.locator('#gptlm-tbody input[data-select-file]:checked').count()==135
        page.locator('#gptlm-select-all').uncheck()
        assert page.locator('#gptlm-tbody input[data-select-file]:checked').count()==0
        print('PASS signed previews and header selection work in List as well as Grid')
        # Complete the earlier Grid request. A List-only missing thumbnail
        # must independently trigger native listing hydration.
        page.evaluate('''rid => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:image-preview-complete',payload:{requestId:rid,pages:2}},'*')''',rid)
        page.wait_for_function("window.__requests.filter(e=>e.type==='gptlm:refresh-image-previews').length>1")
        rid2=page.evaluate("window.__requests.filter(e=>e.type==='gptlm:refresh-image-previews').at(-1).payload.requestId")
        page.evaluate('''rid => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:image-preview-page',payload:{requestId:rid,items:[
          {id:'libfile_img119',url:'https://chatgpt.com/thumb-fixture.png?id=119'}]}},'*')''',rid2)
        page.wait_for_function('''() => document.querySelector('#gptlm-tbody tr[data-item-id="libfile_img119"] .gptlm-file-icon img')?.src.endsWith('id=119')''')
        print('PASS List mode independently requests and renders a missing late-batch thumbnail')
        page.locator('#gptlm-settings').click()
        switch=page.locator('#gptlm-setting-auto')
        assert switch.get_attribute('role')=='switch'
        assert switch.evaluate('el=>getComputedStyle(el).opacity')=='0'
        assert page.locator('#gptlm-modal input[type=checkbox]').count()==1
        page.locator('#gptlm-setting-auto').check(force=True)
        assert switch.is_checked()
        assert page.locator('.gptlm-switch-track').is_visible()
        page.locator('#gptlm-modal [data-close]').first.click()
        print('PASS automatic sync uses one accessible slider without visible native checkbox')
        page.locator('#gptlm-search').fill('Image 119')
        page.wait_for_function('document.querySelectorAll("#gptlm-tbody tr").length===1')
        assert page.locator('#gptlm-tbody tr').first.get_attribute('data-item-id')=='libfile_img119'
        page.locator('#gptlm-grid').click()
        assert page.locator('#gptlm-card-grid article').count()==1
        assert page.locator('#gptlm-tbody tr').count()==0
        assert page.locator('#native-original').evaluate('el=>getComputedStyle(el).display')=='none'
        print('PASS List/Grid exclusivity and searching reset loaded batch state')
        page.close()
    finally:
        browser.close()
