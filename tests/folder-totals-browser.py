"""Browser regression for cumulative sizes in both Library views."""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body><main id="main"><div id="host"><section data-sticky data-scroll-collapse><input id="library-search-test"/><button aria-label="Grid view" aria-pressed="false"></button><button aria-label="List view" aria-pressed="true"></button></section><section id="native-original"></section></div></main></body></html>'''
ITEMS = [
 dict(id='libdir_root',kind='folder',name='Root',parentDirectoryId='',isRoot=True),
 dict(id='libdir_a',kind='folder',name='A',parentDirectoryId='libdir_root'),
 dict(id='libdir_b',kind='folder',name='B',parentDirectoryId='libdir_a'),
 dict(id='libdir_c',kind='folder',name='C',parentDirectoryId='libdir_b'),
 dict(id='libdir_empty',kind='folder',name='Empty',parentDirectoryId='libdir_root'),
 dict(id='libdir_partial',kind='folder',name='Partial',parentDirectoryId='libdir_root'),
 dict(id='libfile_a',kind='file',name='a.txt',extension='txt',parentDirectoryId='libdir_a',sizeBytes=1024),
 dict(id='libfile_b',kind='file',name='b.txt',extension='txt',parentDirectoryId='libdir_b',sizeBytes=2048),
 dict(id='libfile_c',kind='file',name='c.txt',extension='txt',parentDirectoryId='libdir_c',sizeBytes=3072),
 dict(id='libfile_partial',kind='file',name='partial.txt',extension='txt',parentDirectoryId='libdir_partial',sizeBytes=100),
]
SCANS=[dict(folderId='libdir_root',ids=['libdir_a','libdir_empty','libdir_partial']),
 dict(folderId='libdir_a',ids=['libdir_b','libfile_a']),
 dict(folderId='libdir_b',ids=['libdir_c','libfile_b']),
 dict(folderId='libdir_c',ids=['libfile_c']),dict(folderId='libdir_empty',ids=[])]
SETUP='''(() => {
 const items=__ITEMS__; const folderScans=__SCANS__;
 window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'?
 {ok:true,items,folderScans,indexMeta:{itemCount:4,baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}}:{ok:true}},
 storage:{local:{get:async()=>({}),set:async()=>{}}}};
})();'''

def list_size(page, id):
    return page.locator(f'tr[data-item-id="{id}"] .gptlm-size-col').inner_text()

def grid_size(page, id):
    return page.locator(f'article[data-item-id="{id}"] .gptlm-card-detail small').inner_text()

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1100,'height':900})
        page.set_default_timeout(15000)
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto('about:blank')
        page.set_content(HTML)
        page.evaluate(SETUP.replace('__ITEMS__',json.dumps(ITEMS)).replace('__SCANS__',json.dumps(SCANS)))
        page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000001';}")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        source=(ROOT/'dist/content.js').read_text()
        source=source.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
        page.add_script_tag(content=source)
        page.wait_for_selector('tr[data-item-id="libdir_a"]')
        a=list_size(page,'libdir_a')
        assert '6' in a and ('kB' in a or 'KB' in a),a
        assert '0' in list_size(page,'libdir_empty')
        assert 'so far' in list_size(page,'libdir_partial')
        page.locator('tr[data-item-id="libdir_a"] [data-tree-toggle]').click()
        assert '5' in list_size(page,'libdir_b')
        page.locator('tr[data-item-id="libdir_b"] [data-tree-toggle]').click()
        assert '3' in list_size(page,'libdir_c')
        page.locator('#gptlm-grid').click()
        page.wait_for_selector('article[data-item-id="libdir_a"]')
        assert a in grid_size(page,'libdir_a'),(a,grid_size(page,'libdir_a'))
        assert 'so far' in grid_size(page,'libdir_partial')
        assert '0' in grid_size(page,'libdir_empty')
        assert not errors, errors
        print('PASS recursive folder sizes in List/Grid; verified empty and provisional totals')
    finally:
        browser.close()
