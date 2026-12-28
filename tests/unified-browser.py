from pathlib import Path
import os
from zipfile import ZipFile
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
import json
import re

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = Path(os.environ.get('GPTLM_HTML_ARCHIVE', '/mnt/data/updated gpt library site(1).zip'))

def contrast_ratio(foreground, background):
    def luminance(color):
        components = [int(n) / 255 for n in re.findall(r'\d+(?:\.\d+)?', color)[:3]]
        channels = [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in components]
        return sum(channel * weight for channel, weight in zip(channels, (.2126, .7152, .0722)))
    a, b = sorted((luminance(foreground), luminance(background)), reverse=True)
    return (a + .05) / (b + .05)

def html_fixture(name):
    if not ARCHIVE.is_file():
        tabs = ''.join(f'<button role="tab" aria-selected="{str(label == "all").lower()}">{label.title()}</button>'
            for label in ['suggested','favorites','folders','images','all'])
        return (f'<html data-theme="dark" data-theme-account-id="test-account"><head></head><body>'
          f'<main><div id="host"><section data-sticky="true" data-collapsible="true">'
          f'<div role="tablist" aria-label="Library sections">{tabs}</div>'
          f'<input id="library-search-fixture" /><button aria-haspopup="menu">New</button>'
          f'</section><section data-native="{name}"></section></div></main></body></html>')
    with ZipFile(ARCHIVE) as z:
        soup = BeautifulSoup(z.read(name), 'lxml')
    tabs = soup.select_one('[role="tablist"][aria-label="Library sections"]')
    header = tabs.find_parent(attrs={'data-sticky':True,'data-collapsible':True})
    content = header.find_next_sibling()
    for manager in content.select('#gptlm-root'): manager.decompose()
    assert header and content
    return f'<html data-theme="dark" data-theme-account-id="test-account"><head></head><body><div id="host">{str(header)}{str(content)}</div></body></html>'

# Representative normalized records from observed node schema. No user data.
ITEMS = [
  {'id':'libdir_root','kind':'folder','name':'Library root','parentDirectoryId':'','parentDirectoryKnown':True,'isRoot':True},
  {'id':'libdir_test1','kind':'folder','name':'Work','parentDirectoryId':'','modified':'2026-09-26T12:00:00Z'},
  {'id':'libfile_test1','kind':'file','name':'Diagram.png','remoteToken':'libfile_test1','fileId':'file_test1','parentDirectoryId':'libdir_test1','extension':'png','mimeType':'image/png','sourceType':'generated','modified':'2026-09-26T12:00:00Z'},
  {'id':'libfile_test2','kind':'file','name':'Report.pdf','remoteToken':'libfile_test2','fileId':'file_test2','parentDirectoryId':'','extension':'pdf','mimeType':'application/pdf','sourceType':'uploaded','modified':'2026-09-26T11:00:00Z'},
  {'id':'libfile_test3','kind':'file','name':'Archive.zip','remoteToken':'libfile_test3','fileId':'file_test3','parentDirectoryId':'','extension':'zip','mimeType':'application/zip','sourceType':'unknown','modified':'2026-09-26T10:00:00Z'},
]

M = {'get-state': {'items':ITEMS, 'indexMeta':{'itemCount':3,'baselineComplete':True},'settings':{'autoIndexOnOpen':False},'supportPrefs':{}}}
STUB = r'''(() => {
const db = globalThis.__stubDB = {};
const messages = globalThis.__sent = [];
const checkoutRequests = globalThis.__checkoutRequests = [];
const favoriteRequests = globalThis.__favoriteRequests = [];
window.addEventListener('message', event => {
  if (event.source !== window || event.data?.source !== 'gpt-library-manager-extension') return;
  if (event.data.type === 'gptlm:get-favorites') {
    queueMicrotask(() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
      type:'gptlm:favorites-snapshot',payload:{ids:[],entries:[]}},'*'));
    return;
  }
  if (event.data.type !== 'gptlm:set-favorite') return;
  favoriteRequests.push(event.data.payload);
  const {id, requestId, favorite} = event.data.payload;
  queueMicrotask(() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
    type:'gptlm:favorite-changed',payload:{id,requestId,favorite,favoriteId:favorite?'fav-fixture':''}},'*'));
});
window.chrome = {
 i18n: {getUILanguage: () => 'en-US', getMessage: (key,args) => ({hideFolders:'Hide folders',showFolders:'Show folders'}[key]||key)},
 runtime: {onMessage:{addListener:()=>{}}, sendMessage: async message => {
   messages.push(message.type);
   if (message.type === 'gptlm:open-support-checkout') checkoutRequests.push(message);
   if(message.type==='gptlm:get-state') return {ok:true,...__INITIAL__, supportPrefs:db.supportPrefs || __INITIAL__.supportPrefs};
   if(message.type==='gptlm:set-support-preferences') {
     db.supportPrefs={autoPromptDisabled:Boolean(message.preferences.autoPromptDisabled),lastAutoPromptAt:0};
     return {ok:true,supportPrefs:db.supportPrefs};
   }
   return {ok:true};
 }},
 storage: {local:{get:async () => db, set: async update => {Object.assign(db,update)}}}
};
})();'''

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        for name in ['all.html','all_grid.html','favorites_grid.html','folders.html']:
            page = browser.new_page()
            page.set_default_timeout(7000)
            page.goto('about:blank')
            page.set_content(html_fixture(name))
            page.evaluate(STUB.replace('__INITIAL__', json.dumps(M['get-state'])))
            page.evaluate("""() => {if (!crypto.randomUUID) crypto.randomUUID=() => '00000000-0000-4000-8000-000000000001';}""")
            page.add_style_tag(path=str(ROOT/'dist/manager.css'))
            bundle = (ROOT/'dist/content.js').read_text()
            bundle = bundle.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");', 'return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");', 'return true;')
            page.add_script_tag(content=bundle)
            page.wait_for_selector('#gptlm-root .gptlm-source-options',timeout=10000)
            assert page.locator('#gptlm-root').count()==1, name
            assert page.locator('#gptlm-library-tabs').count()==0, name
            assert page.locator('#gptlm-tbody tr').count()==3, name
            assert page.locator('tr[data-item-id="libfile_test1"]').count()==0, name
            page.locator('tr[data-item-id="libdir_test1"] [data-tree-toggle]').click()
            assert page.locator('#gptlm-tbody tr').count()==4, name
            page.locator('#gptlm-grid').click()
            assert page.locator('#gptlm-card-grid').evaluate('(e)=>getComputedStyle(e).display')=='grid',name
            assert page.locator('#gptlm-card-grid article').count()==4,name
            assert page.locator('#gptlm-root').get_attribute('data-view')=='grid',name
            assert page.locator('#gptlm-grid').get_attribute('aria-pressed')=='true',name
            assert page.locator('#gptlm-grid').evaluate('(e)=>getComputedStyle(e).outlineWidth')=='1px',name
            assert page.locator('#gptlm-grid-header').is_visible(),name
            assert page.locator('#gptlm-grid-select span').inner_text()=='selectVisibleFiles',name
            grid_action = page.locator('article[data-item-id="libfile_test2"] [data-native-actions]')
            grid_action.click()
            grid_menu_geometry = page.evaluate('''() => {
              const menu=document.querySelector('#gptlm-row-actions-popover');
              const anchor=document.querySelector('article[data-item-id="libfile_test2"] [data-native-actions]');
              const m=menu.getBoundingClientRect(), a=anchor.getBoundingClientRect();
              return {parent:menu.parentElement===document.body,left:m.left,top:m.top,right:m.right,bottom:m.bottom,
                anchorRight:a.right,width:innerWidth,height:innerHeight};
            }''')
            assert grid_menu_geometry['parent'],name
            assert grid_menu_geometry['left'] >= 7 and grid_menu_geometry['right'] <= grid_menu_geometry['width'] - 7,name
            assert grid_menu_geometry['top'] >= 7 and grid_menu_geometry['bottom'] <= grid_menu_geometry['height'] - 7,name
            assert abs(grid_menu_geometry['right'] - grid_menu_geometry['anchorRight']) < 2,name
            page.keyboard.press('Escape')
            assert page.evaluate("""() => {
              const header=document.querySelector('#gptlm-grid-header');
              const grid=document.querySelector('#gptlm-card-grid');
              return header?.parentElement===grid?.parentElement && header?.nextElementSibling===grid;
            }"""),name
            # Local star first in both renderers, including after sorting.
            page.locator('article[data-item-id="libfile_test2"] [data-star]').click()
            page.wait_for_function('document.querySelector("#gptlm-card-grid article")?.dataset.itemId==="libfile_test2"')
            page.locator('#gptlm-list').click()
            assert page.locator('#gptlm-list').get_attribute('aria-pressed')=='true',name
            assert page.locator('#gptlm-list').evaluate('(e)=>getComputedStyle(e).outlineWidth')=='1px',name
            assert not page.locator('#gptlm-grid-header').is_visible(),name
            list_action = page.locator('#gptlm-tbody tr[data-item-id="libfile_test2"] [data-native-actions]')
            list_action.click()
            list_menu_geometry = page.evaluate('''() => {
              const menu=document.querySelector('#gptlm-row-actions-popover');
              const anchor=document.querySelector('#gptlm-tbody tr[data-item-id="libfile_test2"] [data-native-actions]');
              const m=menu.getBoundingClientRect(), a=anchor.getBoundingClientRect();
              return {parent:menu.parentElement===document.body,left:m.left,top:m.top,right:m.right,bottom:m.bottom,
                anchorRight:a.right,width:innerWidth,height:innerHeight};
            }''')
            assert list_menu_geometry['parent'],name
            assert list_menu_geometry['left'] >= 7 and list_menu_geometry['right'] <= list_menu_geometry['width'] - 7,name
            assert list_menu_geometry['top'] >= 7 and list_menu_geometry['bottom'] <= list_menu_geometry['height'] - 7,name
            assert abs(list_menu_geometry['right'] - list_menu_geometry['anchorRight']) < 2,name
            page.keyboard.press('Escape')
            assert page.locator('#gptlm-tbody tr').first.get_attribute('data-item-id')=='libfile_test2',name
            page.locator('#gptlm-filters [data-filter="images"]').click()
            page.locator('#gptlm-filters [data-filter="zips"]').click()
            assert page.locator('#gptlm-filters .gptlm-filter.active').count()==2,name
            assert set(page.locator('#gptlm-tbody tr').evaluate_all('(rows)=>rows.map(row=>row.dataset.itemId)'))=={'libdir_test1','libfile_test1','libfile_test3'},name
            page.locator('#gptlm-filters [data-filter="images"]').click()
            assert set(page.locator('#gptlm-tbody tr').evaluate_all('(rows)=>rows.map(row=>row.dataset.itemId)'))=={'libdir_test1','libfile_test3'},name
            page.locator('#gptlm-filters [data-filter="all"]').click()
            assert page.locator('#gptlm-filters [data-filter="all"]').get_attribute('aria-pressed')=='true',name
            assert page.locator('#gptlm-tbody tr').count()==4,name
            page.locator('#gptlm-folder').select_option('libdir_test1')
            assert page.locator('#gptlm-tbody tr').count()==1,name
            assert page.locator('#gptlm-tbody tr').first.get_attribute('data-item-id')=='libfile_test1',name
            page.locator('#gptlm-folder').select_option('')
            page.locator('[data-source="generated"]').click()
            assert page.locator('#gptlm-tbody tr').count()==2,name # folder plus generated file
            page.locator('[data-source="uploaded"]').click()
            assert page.locator('#gptlm-tbody tr').count()==2,name # folder plus uploaded file
            page.locator('[data-source="all"]').click()
            assert page.locator('#gptlm-tbody tr').count()==4,name
            page.locator('#gptlm-grid').click()
            # Simulate React replacing native content; extension retains view and folder.
            page.evaluate('''() => {
              const header = document.querySelector('[data-sticky][data-collapsible]');
              const content = header.nextElementSibling.id==='gptlm-root' ? header.nextElementSibling.nextElementSibling : header.nextElementSibling;
              const copy=content.cloneNode(true); content.replaceWith(copy);
            }''')
            page.wait_for_timeout(400)
            assert page.locator('#gptlm-root').count()==1,name
            assert page.locator('#gptlm-root').get_attribute('data-view')=='grid',name
            assert page.locator('#gptlm-card-grid article').count()==4,name
            print('PASS',name,'unified list/grid/star/folder/source and rerender')
            if name == 'all.html':
                controls = page.evaluate('''() => ['#gptlm-new','#gptlm-grid','#gptlm-support',
                    '#gptlm-root .gptlm-view-controls select',
                    '#gptlm-root .gptlm-source-options button','#gptlm-root .gptlm-filter',
                    'article[data-item-id="libfile_test2"] .gptlm-row-more']
                    .map(selector=>{const e=document.querySelector(selector),s=getComputedStyle(e);
                      return {selector,width:s.borderTopWidth,color:s.borderTopColor};})''')
                assert all(entry['width']=='1px' and entry['color']!='rgba(0, 0, 0, 0)' for entry in controls), controls

                # The entire image remains visible; image controls have an opaque
                # dark backplate, and the caption is on its own readable surface.
                page.evaluate('''() => {
                  const card=document.querySelector('article[data-item-id="libfile_test1"]');
                  const preview=card.querySelector('.gptlm-card-image');
                  const image=document.createElement('img');
                  image.src='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="300" height="600"%3E%3Crect width="300" height="600" fill="white"/%3E%3Ctext x="30" y="80" fill="black" font-size="38"%3EPREVIEW%3C/text%3E%3C/svg%3E';
                  preview.replaceChildren(image);
                }''')
                image_styles = page.evaluate('''() => {
                  const card=document.querySelector('article[data-item-id="libfile_test1"]');
                  const preview=card.querySelector('.gptlm-card-image');
                  const caption=card.querySelector('.gptlm-card-detail');
                  const star=card.querySelector('.gptlm-star');
                  return {fit:getComputedStyle(preview.querySelector('img')).objectFit,
                    background:getComputedStyle(caption).backgroundColor,
                    foreground:getComputedStyle(caption.querySelector('button')).color,
                    starBackground:getComputedStyle(star).backgroundColor,
                    imageHeight:preview.getBoundingClientRect().height};
                }''')
                assert image_styles['fit']=='contain',image_styles
                assert image_styles['background'] not in ['rgba(0, 0, 0, 0)', 'transparent'],image_styles
                assert image_styles['starBackground']=='rgba(0, 0, 0, 0.78)',image_styles
                assert image_styles['imageHeight']>=148,image_styles
                assert contrast_ratio(image_styles['foreground'], image_styles['background']) >= 4.5,image_styles
                light_colors = page.evaluate('''() => {
                  const root=document.querySelector('#gptlm-root');
                  root.style.setProperty('--app-color-background-elevated-primary-opaque','rgb(250, 250, 250)');
                  root.style.setProperty('--app-color-text-foreground','rgb(25, 25, 25)');
                  const caption=document.querySelector('article[data-item-id="libfile_test1"] .gptlm-card-detail');
                  const result={foreground:getComputedStyle(caption.querySelector('button')).color,
                    background:getComputedStyle(caption).backgroundColor};
                  root.style.removeProperty('--app-color-background-elevated-primary-opaque');
                  root.style.removeProperty('--app-color-text-foreground');
                  return result;
                }''')
                assert contrast_ratio(light_colors['foreground'], light_colors['background']) >= 4.5,light_colors
                print('PASS all.html outlined buttons and full previews with readable light/dark captions and overlays')

                page.locator('article[data-item-id="libfile_test2"] [data-star]').click()
                page.wait_for_function('window.__favoriteRequests.length >= 2')
                assert page.evaluate('window.__favoriteRequests.at(-1).favoriteId')=='fav-fixture'
                print('PASS all.html native unstar includes previously confirmed favorite record ID')

                # Support footer remains visible independently of the payment options.
                page.locator('#gptlm-support').click()
                page.wait_for_selector('#gptlm-support-optout', state='visible')
                assert page.locator('.gptlm-support-footer').is_visible()
                assert page.locator('#gptlm-support-optout').count() == 1
                assert page.locator('#gptlm-support-optout').is_checked() is False
                page.locator('#gptlm-support-optout').check()
                page.wait_for_function('document.querySelector("#gptlm-support-optout").checked && window.__stubDB.supportPrefs?.autoPromptDisabled === true')
                page.locator('[data-support-mode="one_time"]').click()
                assert page.locator('[data-support-mode="one_time"]').get_attribute('aria-pressed')=='true'
                assert page.locator('#gptlm-support-subscribe').inner_text().startswith('supportOneTimePay')
                assert page.locator('#gptlm-support-optout').is_checked(), 'payment mode retains opt-out'
                page.locator('[data-support-amount="20"]').click()
                assert page.locator('#gptlm-support-optout').is_checked(), 'payment selector retains opt-out'
                page.locator('#gptlm-support-subscribe').click()
                page.wait_for_function('window.__checkoutRequests.length >= 1')
                assert page.evaluate('window.__checkoutRequests.at(-1).mode')=='one_time'
                assert page.evaluate('window.__checkoutRequests.at(-1).amount')=='20'
                page.locator('[data-support-mode="monthly"]').click()
                assert page.locator('[data-support-mode="monthly"]').get_attribute('aria-pressed')=='true'
                assert page.locator('#gptlm-support-optout').is_checked(), 'switching back to monthly retains opt-out'
                print('PASS support one-time Stripe selector routes payment mode separately from monthly')
                page.locator('[data-close]').last.click()
                page.locator('#gptlm-support').click()
                assert page.locator('#gptlm-support-optout').is_checked(), 'manual reopening retains opt-out'
                bounds = page.locator('.gptlm-support-footer').evaluate('e => ({bottom:e.getBoundingClientRect().bottom, view:innerHeight})')
                assert bounds['bottom'] <= bounds['view'], 'opt-out footer stays in viewport'
                page.locator('[data-close]').last.click()
                print('PASS all.html support checkbox stays visible and retained when switching payment options')
                page.evaluate("""() => {
                    window.__mutationRequests = [];
                    window.addEventListener('message', event => {
                        if (event.source === window && event.data?.source === 'gpt-library-manager-extension')
                          window.__mutationRequests.push({type:event.data.type,payload:event.data.payload});
                    });
                }""")
                page.locator('#gptlm-list').click()
                page.locator('#gptlm-new').click()
                page.locator('#gptlm-create-folder').click()
                assert page.locator('#gptlm-folder-form').is_visible()
                page.locator('#gptlm-folder-name').fill('New nested folder')
                page.locator('#gptlm-folder-parent').select_option('libdir_test1')
                page.locator('#gptlm-folder-submit').click()
                page.wait_for_function('window.__mutationRequests.some(m => m.type === "gptlm:create-folder")')
                creation = page.evaluate('window.__mutationRequests.find(m => m.type === "gptlm:create-folder").payload')
                assert creation['name']=='New nested folder'
                assert creation['parentDirectoryId']=='libdir_test1'
                assert page.locator('#gptlm-folder-submit').is_disabled()
                page.evaluate("""payload => window.postMessage({
                  source:'gpt-library-manager-page',accountId:'test-account',
                  type:'gptlm:folder-created',payload:{requestId:payload.requestId,item:{
                    id:'new-folder-uuid',kind:'folder',name:'New nested folder',
                    parentDirectoryId:'libdir_test1',parentDirectoryKnown:true,
                    remoteToken:'',isRoot:false,sourceType:'unknown'}}},'*')""", creation)
                page.wait_for_function('document.querySelector("#gptlm-folder-form")?.closest("#gptlm-modal-backdrop")?.hidden === true')
                page.wait_for_function('!!document.querySelector("#gptlm-folder option[value=new-folder-uuid]")')
                page.locator('#gptlm-tbody tr[data-item-id="libfile_test2"] input').check()
                page.locator('#gptlm-move-selected').click()
                assert page.locator('#gptlm-folder-form').is_visible()
                page.locator('#gptlm-folder-parent').select_option('new-folder-uuid')
                page.locator('#gptlm-folder-submit').click()
                page.wait_for_function('window.__mutationRequests.some(m => m.type === "gptlm:move-files")')
                movement = page.evaluate('window.__mutationRequests.find(m => m.type === "gptlm:move-files").payload')
                assert movement['fileIds']==['libfile_test2']
                assert movement['directoryId']=='new-folder-uuid'
                page.evaluate("""payload => {
                  const base = {source:'gpt-library-manager-page',accountId:'test-account'};
                  window.postMessage({...base,type:'gptlm:file-moved',payload:{requestId:payload.requestId,
                    id:'libfile_test2',directoryId:'new-folder-uuid'}},'*');
                  window.postMessage({...base,type:'gptlm:move-complete',payload:{requestId:payload.requestId,
                    completed:['libfile_test2'],failed:[],skipped:0}},'*');
                }""", movement)
                page.wait_for_function('document.querySelector("#gptlm-modal-backdrop").hidden')
                page.locator('#gptlm-folder').select_option('new-folder-uuid')
                page.wait_for_function('document.querySelectorAll("#gptlm-tbody tr").length === 1')
                assert page.locator('#gptlm-tbody tr').first.get_attribute('data-item-id')=='libfile_test2'
                # A stale listing must not undo a confirmed server move.
                page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:observed-page',payload:{items:[{
                    id:'libfile_test2',kind:'file',name:'Report.pdf',remoteToken:'libfile_test2',
                    fileId:'file_test2',parentDirectoryId:'',parentDirectoryKnown:true,
                    extension:'pdf',mimeType:'application/pdf',sourceType:'unknown'
                  }]}},'*')""")
                page.wait_for_timeout(150)
                assert page.locator('#gptlm-tbody tr').count()==1
                page.locator('#gptlm-grid').click()
                assert page.locator('#gptlm-card-grid article').count()==1
                print('PASS all.html real UI folder-create/move dialogs, confirmation-only updates, stale-page guard')
                page.locator('#gptlm-folder').select_option('')
                page.locator('#gptlm-list').click()
                page.locator('#gptlm-tbody tr[data-item-id="libdir_test1"] [data-native-actions]').click()
                page.locator('#gptlm-row-actions-popover [data-rename-folder]').click()
                page.locator('#gptlm-folder-name').fill('Renamed work')
                page.locator('#gptlm-folder-submit').click()
                page.wait_for_function('window.__mutationRequests.some(m => m.type === "gptlm:update-folder")')
                rename = page.evaluate('window.__mutationRequests.find(m => m.type === "gptlm:update-folder").payload')
                assert rename['folderId']=='libdir_test1'
                assert rename['name']=='Renamed work'
                assert 'parentDirectoryId' not in rename
                page.evaluate("""payload => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:folder-updated',payload:{requestId:payload.requestId,item:{
                    id:'libdir_test1',kind:'folder',name:'Renamed work',isRoot:false,
                    parentDirectoryId:'',parentDirectoryKnown:true}}},'*')""",rename)
                page.wait_for_function('document.querySelector("#gptlm-modal-backdrop").hidden')
                page.wait_for_function('document.querySelector("tr[data-item-id=libdir_test1] .gptlm-file-name")?.textContent === "Renamed work"')
                assert page.locator('tr[data-item-id="libdir_test1"] .gptlm-file-name').inner_text()=='Renamed work'
                page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:observed-page',payload:{items:[{
                    id:'libdir_test1',kind:'folder',name:'Work',isRoot:false,
                    parentDirectoryId:'',parentDirectoryKnown:true}] }},'*')""")
                page.wait_for_timeout(150)
                assert page.locator('tr[data-item-id="libdir_test1"] .gptlm-file-name').inner_text()=='Renamed work'
                print('PASS all.html folder rename is server-confirmed and immune to stale listing')
                page.locator('#gptlm-tbody tr[data-item-id="libdir_test1"] [data-native-actions]').click()
                page.locator('#gptlm-row-actions-popover [data-move-folder]').click()
                choices = page.locator('#gptlm-folder-parent option').evaluate_all('(options)=>options.map(o=>o.value)')
                assert 'libdir_root' in choices
                assert 'libdir_test1' not in choices
                assert 'new-folder-uuid' not in choices
                page.locator('#gptlm-modal [data-close]').first.click()
                page.locator('#gptlm-tbody tr[data-item-id="new-folder-uuid"] [data-native-actions]').click()
                page.locator('#gptlm-row-actions-popover [data-move-folder]').click()
                page.locator('#gptlm-folder-parent').select_option('libdir_root')
                page.locator('#gptlm-folder-submit').click()
                page.wait_for_function('window.__mutationRequests.filter(m => m.type === "gptlm:update-folder").length === 2')
                relocation = page.evaluate('window.__mutationRequests.filter(m => m.type === "gptlm:update-folder")[1].payload')
                assert relocation['folderId']=='new-folder-uuid'
                assert relocation['parentDirectoryId']=='libdir_root'
                assert 'name' not in relocation
                page.evaluate("""payload => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:folder-updated',payload:{requestId:payload.requestId,item:{
                    id:'new-folder-uuid',kind:'folder',name:'New nested folder',isRoot:false,
                    parentDirectoryId:'libdir_root',parentDirectoryKnown:true}}},'*')""",relocation)
                page.wait_for_function('document.querySelector("#gptlm-modal-backdrop").hidden')
                page.locator('#gptlm-folder').select_option('libdir_test1')
                assert page.locator('#gptlm-tbody tr[data-item-id="new-folder-uuid"]').count()==0
                page.locator('#gptlm-folder').select_option('__root__')
                assert page.locator('#gptlm-tbody tr[data-item-id="new-folder-uuid"]').count()==1
                page.locator('#gptlm-grid').click()
                assert page.locator('#gptlm-card-grid article[data-item-id="new-folder-uuid"]').count()==1
                print('PASS all.html folder move excludes cycles; root destination and both views update')
                # A folder listing is fetched on demand; it must not be
                # limited to the files already known from the global cache.
                page.route('https://chatgpt.com/gptlm-test-thumb.png',
                    lambda route: route.fulfill(status=200, content_type='image/png',
                    body=__import__('base64').b64decode(
                      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF4sAAAAASUVORK5CYII=')))
                page.locator('#gptlm-folder').select_option('libdir_test1')
                page.wait_for_function('window.__mutationRequests.some(m => m.type === "gptlm:load-folder" && m.payload.folderId === "libdir_test1")')
                folder_req = page.evaluate('window.__mutationRequests.filter(m => m.type === "gptlm:load-folder" && m.payload.folderId === "libdir_test1").at(-1).payload')
                page.evaluate("""request => {
                  const base = {source:'gpt-library-manager-page',accountId:'test-account'};
                  const file = (id,name,previewUrl='') => ({id,kind:'file',name,
                    remoteToken:id,fileId:id.replace('libfile_', 'file_'),
                    parentDirectoryId:'libdir_test1',parentDirectoryKnown:true,
                    extension:'png',mimeType:'image/png',sourceType:'generated',previewUrl});
                  const rows=[file('libfile_inside','Inside.png','https://chatgpt.com/gptlm-test-thumb.png'),
                    file('libfile_fallback','MissingThumb.png')];
                  window.postMessage({...base,type:'gptlm:folder-page',payload:{...request,items:rows}},'*');
                  window.postMessage({...base,type:'gptlm:folder-loaded',payload:{...request,
                    ids:['libfile_test1','libfile_inside','libfile_fallback'],pages:1}},'*');
                }""", folder_req)
                page.wait_for_function('document.querySelectorAll("#gptlm-card-grid article").length===3')
                assert page.locator('article[data-item-id="libfile_inside"]').count()==1
                assert page.locator('#gptlm-tbody tr').count()==0, 'grid does not retain list rows'
                page.locator('#gptlm-grid').click()
                page.wait_for_function('document.querySelector("article[data-item-id=libfile_inside] img")?.getAttribute("src") === "https://chatgpt.com/gptlm-test-thumb.png"')
                # A listing refresh supplies previews even when the per-file
                # thumbnail JSON endpoint returns {thumbnail_url:null}.
                page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')""")
                page.wait_for_function('window.__mutationRequests.some(m => m.type === "gptlm:refresh-image-previews")')
                hydration = page.evaluate('window.__mutationRequests.filter(m => m.type === "gptlm:refresh-image-previews").at(-1).payload')
                page.evaluate("""requestId => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:image-preview-page',payload:{
                    requestId,items:[{id:'libfile_fallback',url:'https://chatgpt.com/gptlm-test-thumb.png'}]}},'*')""",hydration['requestId'])
                page.wait_for_function('document.querySelector("article[data-item-id=libfile_fallback] img")?.getAttribute("src") === "https://chatgpt.com/gptlm-test-thumb.png"')
                print('PASS all.html uncached folder entries and native image-preview URL in grid')

                # User toggles are truly reactive, including after navigation.
                page.locator('#gptlm-folder').select_option('')
                assert page.locator('#gptlm-show-folders').inner_text()=='Hide folders'
                page.locator('#gptlm-show-folders').click()
                assert page.locator('#gptlm-show-folders').inner_text()=='Show folders'
                assert page.locator('#gptlm-card-grid article[data-item-id="libdir_test1"]').count()==0
                page.locator('#gptlm-show-folders').click()
                assert page.locator('#gptlm-show-folders').inner_text()=='Hide folders'
                assert page.locator('#gptlm-card-grid article[data-item-id="libdir_test1"]').count()==1
                # A single Library refresh replaces the old duplicate folder controls.
                assert page.locator('#gptlm-folder-refresh').count()==0
                assert page.locator('#gptlm-index-children').count()==0
                assert page.locator('#gptlm-full-index').count()==0
                assert page.locator('#gptlm-index').count()==1
                print('PASS all.html show/hide folders and one Library refresh control')

                # Native favorite actions wait for a matching server response.
                page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:observed-favorites',payload:{items:[
                    {id:'libfile_inside',favorite:true,favoriteId:'fav-native'}]}},'*')""")
                page.wait_for_function('document.querySelector("article[data-item-id=libfile_inside] [data-star]")?.getAttribute("aria-pressed")==="true"')
                before_fav = page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:set-favorite").length')
                page.locator('article[data-item-id="libfile_inside"] [data-star]').click()
                page.wait_for_function('(before)=>window.__mutationRequests.filter(m=>m.type==="gptlm:set-favorite").length>before',arg=before_fav)
                result = page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:set-favorite").at(-1).payload')
                assert result['favorite'] is False
                page.wait_for_function('document.querySelector("article[data-item-id=libfile_inside] [data-star]")?.getAttribute("aria-pressed")==="false"')
                assert page.evaluate('window.__stubDB["gptlm:unstarred:test-account"] || []') == [], 'native unstar creates no local override'
                page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:favorites-snapshot',payload:{ids:['libfile_inside'],
                  entries:[{id:'libfile_inside',favoriteId:'fav-stale'}]}},'*')""")
                page.wait_for_timeout(100)
                assert page.locator('article[data-item-id="libfile_inside"] [data-star]').get_attribute('aria-pressed')=='false'
                page.locator('article[data-item-id="libfile_inside"] [data-star]').click()
                page.wait_for_function('document.querySelector("article[data-item-id=libfile_inside] [data-star]")?.getAttribute("aria-pressed")==="true"')
                print('PASS all.html native favorite server confirmation and stale-list guard')

                # The folder action first opens the extension's confirmation;
                # deletion only takes effect after a confirmed response.
                page.locator('#gptlm-list').click()
                page.locator('tr[data-item-id="libdir_test1"] [data-native-actions]').click()
                assert page.locator('#gptlm-row-actions-popover [data-delete-folder]').count()==1
                before_delete=page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").length')
                page.locator('#gptlm-row-actions-popover [data-delete-folder]').click()
                assert page.locator('#gptlm-confirm-folder-delete').is_visible()
                assert page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").length')==before_delete
                page.locator('#gptlm-confirm-folder-delete').click()
                page.wait_for_function('(before)=>window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").length>before',arg=before_delete)
                assert page.locator('tr[data-item-id="libdir_test1"]').count()==1
                deletion=page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").at(-1).payload')
                page.evaluate("""payload => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:folder-delete-error',payload:{...payload,error:'Test rejection'}},'*')""",deletion)
                page.wait_for_function('!document.querySelector("#gptlm-confirm-folder-delete")?.disabled')
                assert page.locator('tr[data-item-id="libdir_test1"]').count()==1
                page.locator('#gptlm-confirm-folder-delete').click()
                page.wait_for_function('(before)=>window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").length>before+1',arg=before_delete)
                deletion=page.evaluate('window.__mutationRequests.filter(m=>m.type==="gptlm:delete-folder").at(-1).payload')
                page.evaluate("""payload => window.postMessage({source:'gpt-library-manager-page',
                  accountId:'test-account',type:'gptlm:folder-deleted',payload:{requestId:payload.requestId,id:payload.folderId}},'*')""",deletion)
                page.wait_for_function('document.querySelector("#gptlm-modal-backdrop").hidden')
                page.wait_for_function('!document.querySelector("tr[data-item-id=libdir_test1]")')
                assert page.locator('tr[data-item-id="libfile_test1"]').count()==0, 'descendant invalidation'
                print('PASS all.html folder delete confirmation, rejected response and successful descendant invalidation')
            page.close()
    finally:
        browser.close()
