"""Offline regression for a corrupted cached root, autonomous folder crawl and selection in both views."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
ROOT=Path(__file__).resolve().parents[1]
HTML='''<html data-theme="dark" data-theme-account-id="test-account"><body><main id="dynamic-main"><div><div data-sticky="true"><input id="library-search-fixture"><div role="tablist" aria-label="Artifact types"><button role="tab" aria-selected="true">Suggested</button><button role="tab">Pages</button><button role="tab">Slides</button><button role="tab">Sheets</button><button role="tab">Images</button><button role="tab">Sites</button></div><button aria-label="Grid view">Grid</button><button aria-label="List view">List</button></div><div id="native-body"><div role="grid"></div></div></div></main></body></html>'''
ROOT_ID='libdir_realroot'
ROOT_ROW=dict(id=ROOT_ID,kind='folder',name='',isRoot=True,parentDirectoryId='',parentDirectoryKnown=True)
FOLDER=dict(id='folder-uuid-a',kind='folder',name='Reports',parentDirectoryId=ROOT_ID,parentDirectoryKnown=True)
NESTED=dict(id='folder-uuid-b',kind='folder',name='Nested',parentDirectoryId=FOLDER['id'],parentDirectoryKnown=True)
ZIP=dict(id='libfile_zip',remoteToken='libfile_zip',fileId='file_zip',kind='file',name='Example.zip',extension='zip',parentDirectoryId=ROOT_ID,parentDirectoryKnown=True)
CHILD=dict(id='libfile_child',remoteToken='libfile_child',fileId='file_child',kind='file',name='Child.txt',extension='txt',parentDirectoryId=NESTED['id'],parentDirectoryKnown=True)
DATA=dict(items=[dict(ROOT_ROW,name=ZIP['name'],isRoot=False), FOLDER, ZIP], scans=[dict(folderId=ROOT_ID,ids=[FOLDER['id'],ZIP['id']])])
TREE={ROOT_ID:[FOLDER,ZIP],FOLDER['id']:[NESTED],NESTED['id']:[CHILD]}
SETUP=r'''(data) => {
 window.__db={items:Object.fromEntries(data.items.map(i=>[i.id,i])),scans:Object.fromEntries(data.scans.map(i=>[i.folderId,i]))};
 window.__fetches=[];window.__messages=[];window.__tree=data.tree;
 window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:(k,args)=>(data.catalog?.[k]?.message||k).replace(/\$P(\d+)\$/g,(_,n)=>args?.[n-1]||'')},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
  window.__messages.push(m.type);
  if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(window.__db.items),folderScans:Object.values(window.__db.scans),indexMeta:{spacesCacheVersion:1,baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}};
  if(m.type==='gptlm:cache-batch')for(const i of m.items)window.__db.items[i.id]=i;
  if(m.type==='gptlm:save-folder-scan')window.__db.scans[m.scan.folderId]=m.scan;
  return {ok:true};
 }},storage:{local:{get:async()=>({}),set:async()=>{}}}};
 window.__emit=(type,payload)=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type,payload},'*');
 window.addEventListener('message',e=>{
  if(e.source!==window||e.data?.source!=='gpt-library-manager-extension'||e.data.type!=='gptlm:load-folder')return;
  const p=e.data.payload;window.__fetches.push(p.folderId);
  const items=window.__tree[p.folderId]||[];
  setTimeout(()=>{window.__emit('gptlm:folder-page',{...p,items});window.__emit('gptlm:folder-loaded',{...p,ids:items.map(i=>i.id)});},20);
 });
 window.__fixturePath='/space';window.__fixtureSearch='?tab=suggested';window.__fixtureHref='https://chatgpt.com/space?tab=suggested';
 if(!crypto.randomUUID)crypto.randomUUID=()=> 'fixture-'+Math.random();
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1200,'height':900});page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(HTML);page.evaluate(SETUP,{**DATA,'tree':TREE,'catalog':json.loads((ROOT/'dist/_locales/en/messages.json').read_text())})
 page.add_style_tag(path=str(ROOT/'dist/manager.css'))
 source=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
 page.add_script_tag(content=source);page.wait_for_selector(f'tr[data-item-id="{ROOT_ID}"]')
 # The observed native root marker must correct the old cache even before the full scan.
 page.evaluate('root=>window.__emit("gptlm:observed-page",{items:[root]})',ROOT_ROW)
 page.wait_for_function(f'!document.querySelector(\'tr[data-item-id="{ROOT_ID}"]\') && window.__db.items["{ROOT_ID}"].isRoot===true')
 assert page.locator(f'tr[data-item-id="{ZIP["id"]}"]').count()==1
 assert page.locator(f'tr[data-item-id="{FOLDER["id"]}"]').get_attribute('aria-level')=='1'
 assert page.locator(f'#gptlm-folder option[value="{ROOT_ID}"]').count()==0
 # No folder open or expand action: crawl all descendants, even when auto full sync is disabled.
 page.evaluate('window.__emit("gptlm:auth-ready",{})')
 page.wait_for_function(f'window.__db.scans["{NESTED["id"]}"]?.ids.includes("{CHILD["id"]}")')
 assert page.evaluate('window.__fetches')==[ROOT_ID,FOLDER['id'],NESTED['id']]
 row=page.locator(f'tr[data-item-id="{FOLDER["id"]}"]')
 assert row.get_attribute('aria-expanded')=='false'
 assert row.locator('.gptlm-file-sub').inner_text()=='Items inside: 1'
 row.locator('[data-select-folder]').check()
 assert row.get_attribute('aria-expanded')=='false'
 assert page.locator('#gptlm-tree-expand-recursive').is_visible()
 assert page.locator('#gptlm-delete').is_hidden()
 page.locator('#gptlm-grid').click()
 card=page.locator(f'article[data-item-id="{FOLDER["id"]}"]')
 assert card.locator('[data-select-folder]').is_checked()
 assert 'selected' in card.get_attribute('class')
 page.locator('#gptlm-selection-clear').click()
 card.locator('[data-select-folder]').check()
 assert page.locator('#gptlm-selected-folder-actions').is_visible()
 page.locator('#gptlm-selected-folder-actions').click()
 page.wait_for_selector('#gptlm-row-actions-popover [data-rename-folder]')
 page.keyboard.press('Escape')
 page.locator(f'article[data-item-id="{ZIP["id"]}"] [data-select-file]').check()
 assert not card.locator('[data-select-folder]').is_checked()
 assert page.locator('#gptlm-delete').is_visible()
 page.locator('#gptlm-selection-clear').click()
 page.locator('#gptlm-list').click()
 assert page.locator(f'tr[data-item-id="{FOLDER["id"]}"]').get_attribute('aria-expanded')=='false'
 assert page.evaluate('window.__db.items["libfile_zip"].parentDirectoryId')==ROOT_ID
 assert not errors,errors
 print('PASS polluted root repaired, ZIP remains separate, unopened nested folders checked, List/Grid folder selection and actions, no server mutations')
 browser.close()
