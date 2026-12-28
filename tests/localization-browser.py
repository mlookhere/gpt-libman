"""Smoke-test the compiled manager with every packaged Chrome locale, including RTL."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML='''<html data-theme="dark" data-theme-account-id="test-account"><body><main id="dynamic-main"><div><div data-sticky="true"><input id="library-search-demo"><div role="tablist" aria-label="Artifact types">'''+''.join(f'<button role="tab" aria-selected="{str(i==0).lower()}">{name}</button>' for i,name in enumerate(['Suggested','Pages','Slides','Sheets','Images','Sites']))+'''</div><button aria-label="Grid view">Grid</button><button aria-label="List view">List</button><button aria-haspopup="menu" aria-expanded="false">Create</button></div><div id="native-body"><div role="grid"></div></div></div></main></body></html>'''
SOURCE=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
STUB='''({locale,catalog,rtl})=>{
 window.__fixturePath='/space';window.__fixtureSearch='?tab=all';window.__fixtureHref='https://chatgpt.com/space?tab=all';
 if(!crypto.randomUUID)crypto.randomUUID=()=> '00000000-0000-4000-8000-000000000001';
 window.missingKeys=[];
 window.chrome={i18n:{getUILanguage:()=>locale.replace('_','-'),getMessage:(k,args)=>{
   if(k==='@@bidi_dir')return rtl?'rtl':'ltr';if(k==='@@ui_locale')return locale;
   if(!catalog[k]){window.missingKeys.push(k);return '';}
   return catalog[k].message.replace(/\\$P(\\d+)\\$/g,(_,n)=>(Array.isArray(args)?args[n-1]:args)??'');
 }},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state'?{ok:true,items:[{id:'libdir_root',kind:'folder',name:'Root',isRoot:true,parentDirectoryId:''},{id:'libdir_demo',kind:'folder',name:'Folder test',parentDirectoryId:'libdir_root'},{id:'libfile_demo',remoteToken:'libfile_demo',fileId:'file_demo',kind:'file',name:'Example.txt',extension:'txt',parentDirectoryId:'libdir_root'}],folderScans:[{folderId:'libdir_root',ids:['libdir_demo','libfile_demo'],scannedAt:Date.now()},{folderId:'libdir_demo',ids:[],scannedAt:Date.now()}],settings:{autoIndexOnOpen:false},indexMeta:{baselineComplete:true},supportPrefs:{autoPromptDisabled:true}}:{ok:true}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 for file in sorted((ROOT/'dist/_locales').glob('*/messages.json')):
    locale=file.parent.name
    if os.environ.get('GPTLM_TEST_LOCALES') and locale not in os.environ['GPTLM_TEST_LOCALES'].split(','): continue
    catalog=json.loads(file.read_text()); rtl=locale in {'ar','fa','he'}
    page=browser.new_page(viewport={'width':1000,'height':760});page.set_default_timeout(5000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(HTML);page.evaluate(STUB,{'locale':locale,'catalog':catalog,'rtl':rtl});page.add_style_tag(path=str(ROOT/'dist/manager.css'));page.add_script_tag(content=SOURCE)
    root=page.locator('#gptlm-root');root.wait_for();assert root.get_attribute('dir')==('rtl' if rtl else 'ltr'),locale
    assert page.locator('.gptlm-title').inner_text()==catalog['spaceTitle']['message'],locale
    assert page.locator('[data-source="uploaded"]').inner_text()==catalog['sourceUploaded']['message'],locale
    assert page.locator('#gptlm-clear-index').get_attribute('title')==catalog['clearIndexHint']['message'],locale
    page.locator('[data-item-id="libdir_demo"] [data-native-actions]').click()
    menu=page.locator('#gptlm-row-actions-popover');menu.wait_for();assert menu.get_attribute('dir')==('rtl' if rtl else 'ltr'),locale
    menu.locator('[data-delete-folder]').click();page.locator('#gptlm-confirm-folder-delete').wait_for()
    assert page.locator('#gptlm-confirm-folder-delete').inner_text()==catalog['deleteFolder']['message'],locale
    assert catalog['deleteFolderWarning']['message'] in page.locator('.gptlm-modal-body').inner_text(),locale
    page.locator('.gptlm-modal-footer [data-close]').click()
    page.locator('#gptlm-support').click();page.locator('[data-support-mode="one_time"]').click()
    assert catalog['oneTimeSupportDescription']['message'] in page.locator('.gptlm-support-body').inner_text(),locale
    assert '$P1$' not in page.locator('#gptlm-support-subscribe').inner_text(),locale
    assert page.evaluate('window.missingKeys')==[],(locale,page.evaluate('window.missingKeys'))
    assert not errors,(locale,errors)
    print('PASS',locale,flush=True);page.close()
 browser.close()
