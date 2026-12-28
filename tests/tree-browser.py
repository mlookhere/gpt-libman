"""Chromium regression: arbitrarily nested List tree, recursive actions, and lazy children."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><body>
<main id="main"><div id="host"><section data-sticky data-scroll-collapse>
<input id="library-search-test" placeholder="Search Library" />
<button aria-label="Grid view" aria-pressed="false"></button><button aria-label="List view" aria-pressed="true"></button>
</section><section id="native-original"></section></div></main></body></html>'''
ITEMS = [
    dict(id='libdir_root',kind='folder',name='Root',parentDirectoryId='',isRoot=True),
    dict(id='libdir_a',kind='folder',name='A',parentDirectoryId='libdir_root'),
    dict(id='libdir_b',kind='folder',name='B',parentDirectoryId='libdir_a'),
    dict(id='libdir_c',kind='folder',name='C',parentDirectoryId='libdir_b'),
    dict(id='libdir_d',kind='folder',name='D',parentDirectoryId='libdir_c'),
    dict(id='libdir_lazy',kind='folder',name='Lazy',parentDirectoryId='libdir_b'),
    dict(id='libfile_root',kind='file',remoteToken='libfile_root',fileId='file_root',name='top.pdf',parentDirectoryId='libdir_root',extension='pdf',mimeType='application/pdf'),
    dict(id='libfile_deep',kind='file',remoteToken='libfile_deep',fileId='file_deep',name='deep.txt',parentDirectoryId='libdir_d',extension='txt',mimeType='text/plain'),
]
SETUP = r'''(() => {
 const items = __RECORDS__;
 window.__treeFetches=[];
 window.addEventListener('message',event=>{
  if(event.source!==window || event.data?.source!=='gpt-library-manager-extension')return;
  if(event.data.type!=='gptlm:load-folder')return;
  const payload=event.data.payload;
  window.__treeFetches.push(payload);
  const children=items.filter(item=>item.parentDirectoryId===payload.folderId);
  if(payload.folderId==='libdir_lazy')children.push({id:'libfile_lazy',kind:'file',remoteToken:'libfile_lazy',fileId:'file_lazy',name:'found-after-loading.png',parentDirectoryId:'libdir_lazy',parentDirectoryKnown:true,extension:'png',mimeType:'image/png'});
  setTimeout(()=>{
   const base={source:'gpt-library-manager-page',accountId:'test-account'};
   window.postMessage({...base,type:'gptlm:folder-page',payload:{...payload,items:children}},'*');
   window.postMessage({...base,type:'gptlm:folder-loaded',payload:{...payload,ids:children.map(i=>i.id)}},'*');
  },15);
 });
 window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'?
 {ok:true,items,indexMeta:{itemCount:3,baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}}:{ok:true}},
 storage:{local:{get:async()=>({}),set:async()=>{}}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1100,'height':900})
        page.set_default_timeout(15000)
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto('about:blank')
        page.set_content(HTML)
        page.evaluate(SETUP.replace('__RECORDS__',json.dumps(ITEMS)))
        page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000001';}")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        source=(ROOT/'dist/content.js').read_text()
        source=source.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
        page.add_script_tag(content=source)
        page.wait_for_selector('tr[data-item-id="libdir_a"]')
        assert page.locator('tr[data-item-id="libdir_b"]').count()==0
        assert page.locator('tr[data-item-id="libfile_root"]').count()==1
        # A folder name and its small disclosure triangle both expand inline.
        page.locator('tr[data-item-id="libdir_a"] [data-open-file]').click()
        assert page.locator('tr[data-item-id="libdir_b"]').count()==1
        assert page.locator('tr[data-item-id="libdir_b"]').get_attribute('aria-level')=='2'
        assert page.locator('tr[data-item-id="libdir_b"] .gptlm-tree-guide.gptlm-tree-junction').count()==1
        page.locator('tr[data-item-id="libdir_b"] [data-tree-toggle]').click()
        assert page.locator('tr[data-item-id="libdir_c"]').count()==1
        page.locator('tr[data-item-id="libdir_a"] [data-tree-toggle]').click()
        assert page.locator('tr[data-item-id="libdir_b"]').count()==0
        # Checkbox selects a single folder, not its files, and always displays both actions.
        page.locator('tr[data-item-id="libdir_a"] [data-select-folder]').check()
        assert page.locator('#gptlm-tree-expand-recursive').is_visible()
        assert page.locator('#gptlm-tree-collapse-recursive').is_visible()
        assert page.locator('#gptlm-tree-expand-recursive').evaluate('(el)=>parseInt(getComputedStyle(el).fontSize)')<=12
        assert page.locator('#gptlm-delete').is_hidden()
        page.locator('#gptlm-tree-collapse-recursive').click()
        assert page.locator('tr[data-item-id="libdir_b"]').count()==0
        page.evaluate("window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')")
        page.locator('#gptlm-tree-expand-recursive').click()
        page.wait_for_selector('tr[data-item-id="libfile_lazy"]')
        assert page.locator('tr[data-item-id="libfile_deep"]').get_attribute('aria-level')=='5'
        deep = page.locator('tr[data-item-id="libfile_deep"]')
        assert deep.locator('.gptlm-tree-guides .gptlm-tree-guide').count()==4, 'deep files need guides for all four ancestors'
        assert deep.locator('.gptlm-tree-guide.gptlm-tree-junction').count()==1
        assert 'B ▸ C ▸ D' in deep.locator('.gptlm-tree-sub').inner_text(), 'file folder path must be visible'
        deep.locator('[data-native-actions]').click()
        action_menu = page.locator('#gptlm-row-actions-popover')
        assert action_menu.is_visible()
        assert action_menu.evaluate('(el)=>el.parentElement===document.body'), 'menu must escape clipped Library containers'
        surface = action_menu.evaluate("""(el)=>({background:getComputedStyle(el).backgroundColor,
            text:getComputedStyle(el).color,border:getComputedStyle(el).borderTopColor})""")
        assert surface['background'] not in ('transparent','rgba(0, 0, 0, 0)') and surface['background'], surface
        assert surface['text'] and surface['border'], surface
        page.keyboard.press('Escape')
        assert action_menu.count()==0
        print('PASS deep-file guide lines, parent paths, and opaque portaled action menu')
        assert page.evaluate("() => window.__treeFetches.some(x=>x.folderId==='libdir_lazy'&&x.tree===true)")
        fetches=page.evaluate("window.__treeFetches")
        assert len(fetches)<=len(ITEMS)+1, 'automatic crawl should remain bounded'
        assert len({f['folderId'] for f in fetches})==len(fetches), 'a folder should not be fetched twice' 
        print('PASS nested folders, folder-only recursive actions, and serialized lazy loading')
        # File selection removes folder-only controls and retains working deletion path.
        page.locator('tr[data-item-id="libfile_deep"] [data-select-file]').check()
        assert not page.locator('tr[data-item-id="libdir_a"] [data-select-folder]').is_checked()
        assert page.locator('#gptlm-tree-expand-recursive').is_hidden()
        assert not page.locator('#gptlm-delete').is_disabled()
        page.locator('#gptlm-selection-clear').click()
        page.locator('#gptlm-grid').click()
        assert page.locator('article[data-item-id="libfile_deep"]').count()==1
        assert page.locator('article[data-item-id="libdir_lazy"]').count()==1
        assert page.locator('article[data-item-id="libfile_lazy"]').count()==1
        page.locator('#gptlm-list').click()
        assert page.locator('tr[data-item-id="libfile_deep"]').count()==1
        page.locator('tr[data-item-id="libdir_a"] [data-select-folder]').check()
        page.locator('#gptlm-tree-collapse-recursive').click()
        assert page.locator('tr[data-item-id="libfile_deep"]').count()==0
        page.locator('#gptlm-tree-expand-recursive').click()
        assert page.locator('tr[data-item-id="libfile_lazy"]').count()==1
        page.locator('#gptlm-tree-collapse-recursive').click()
        page.locator('#gptlm-selection-clear').click()
        page.locator('#gptlm-search').fill('deep.txt')
        assert page.locator('tr[data-item-id="libfile_deep"]').count()==1, 'search should reveal a nested match'
        assert page.locator('tr[data-item-id="libdir_a"]').count()==1, 'search should retain ancestor context'
        page.locator('#gptlm-search-clear').click()
        page.locator('#gptlm-show-folders').click()
        assert page.locator('tr[data-item-id="libdir_a"]').count()==0
        assert page.locator('tr[data-item-id="libfile_deep"]').count()==1, 'hiding folders must not hide their files'
        page.locator('#gptlm-show-folders').click()
        assert not errors,errors
        print('PASS Grid untouched, List tree state restored, and recursive re-expand succeeds')
    finally:
        browser.close()
