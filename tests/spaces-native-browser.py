"""Spaces uses one manager surface and native actions beneath it.
The optional saved HTML is read locally and reduced to a structural fixture.
No account data is shipped with tests or release packages.
"""
import json, os
from pathlib import Path
from zipfile import ZipFile
from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]

def fixture(saved=False):
    tabs=''.join(f'<button role="tab" aria-selected="{str(i==0).lower()}">{x}</button>' for i,x in enumerate(['Suggested','Pages','Slides','Sheets','Images','Sites']))
    count=4
    if saved:
        with ZipFile(os.environ['GPTLM_SPACES_ARCHIVE']) as z:
            soup=BeautifulSoup(z.read('spaces.html'),'html.parser')
        header=soup.select_one('[role=tablist][aria-label="Artifact types"]').find_parent(attrs={'data-sticky':True})
        assert header.select_one('input[id^=library-search-]')
        assert header.select_one('[aria-label="Grid view"]')
        count=len(header.find_next_sibling().select('[data-library-item] [role=checkbox]'))
        assert count==50, count
    rows=''.join(f'<div data-library-item data-library-selection-id="libfile_test{i}"><div role="row" aria-selected="false"><button role="checkbox" aria-checked="false">Select</button><a data-library-item-action href="/space/file/libfile_test{i}">File {i}</a></div></div>' for i in range(count))
    rows += '<div data-library-item data-library-selection-id="page_demo"><div role="row"><button role="checkbox" aria-checked="false">Select</button><a data-library-item-action href="/space/page_demo">Demo page</a><button id="native-page-menu" aria-haspopup="menu" aria-expanded="false">Actions</button></div></div>'
    return f'''<html data-theme="dark" data-theme-account-id="test-account"><body><main id="other"><input placeholder="Unrelated search"></main><main id="dynamic-main"><div id="host"><div data-sticky="true" id="native-header"><input id="library-search-demo"><input type="file" multiple><div role="tablist" aria-label="Artifact types">{tabs}</div><button aria-label="Grid view">Grid</button><button aria-label="List view">List</button><button id="native-create" aria-haspopup="menu" aria-expanded="false">Create</button></div><div id="native-body"><div role="grid">{rows}</div></div></div></main></body></html>''',count

STUB='''() => {
  window.sent=[]; window.nativeClicks=0; window.menuClicks=0; window.opened=[];
  document.addEventListener('click',e=>{const tab=e.target.closest('[role=tab]');if(tab){for(const t of tab.parentElement.children)t.setAttribute('aria-selected',String(t===tab));} const a=e.target.closest('a[data-library-item-action]');if(a){e.preventDefault();window.opened.push(a.getAttribute('href'));}});
  document.addEventListener('pointerdown',e=>{const trigger=e.target.closest('button[aria-haspopup=menu]');if(trigger){window.menuClicks++;trigger.setAttribute('aria-expanded','true');const menu=document.createElement('div');menu.id='fixture-native-menu';menu.setAttribute('role','menu');menu.textContent='Native action menu';menu.dataset.state='open';const wrap=document.createElement('div');wrap.setAttribute('data-radix-popper-content-wrapper','');wrap.style.cssText='position:fixed;left:0;top:0;transform:translate(1200px,800px);width:240px';menu.style.cssText='width:240px;height:180px';wrap.append(menu);document.body.append(wrap); }});

  window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},runtime:{onMessage:{addListener:f=>window.toggle=f},sendMessage:async m=>m.type==='gptlm:get-state'?{ok:true,items:[{id:'libfile_test0',remoteToken:'libfile_test0',fileId:'file_test0',kind:'file',name:'File 0.txt',extension:'txt'}],settings:{autoIndexOnOpen:false},indexMeta:{itemCount:1,hasFullBaseline:true}}:{ok:true}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
  window.addEventListener('message',e=>{if(e.data?.source==='gpt-library-manager-extension')window.sent.push(e.data.type)});
  document.addEventListener('click',e=>{const b=e.target.closest('[role=checkbox]');if(!b)return;window.nativeClicks++;const selected=b.getAttribute('aria-checked')!=='true';b.setAttribute('aria-checked',String(selected));b.closest('[role=row]').setAttribute('aria-selected',String(selected));});
}'''
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    for saved in ([False,True] if os.environ.get('GPTLM_SPACES_ARCHIVE') else [False]):
        html,count=fixture(saved)
        if saved: html=html.replace('aria-label="Artifact types"','aria-label="أنواع العناصر"').replace('>Suggested<','>مقترحات<').replace('>Pages<','>الصفحات<').replace('>Slides<','>شرائح<').replace('>Sheets<','>جداول<').replace('>Images<','>صور<').replace('>Sites<','>مواقع<').replace('>Create<','>إنشاء<').replace('<html data-theme','<html dir="rtl" lang="ar" data-theme')
        page=browser.new_page(viewport={'width':820,'height':650}); errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        # Offline Chromium fixture: navigation is simulated, no external page loaded.
        page.goto('about:blank');page.set_content(html);page.evaluate(STUB)
        page.evaluate("window.__fixturePath='/space'; window.__fixtureSearch='?tab=suggested'; window.__fixtureHref='https://chatgpt.com/space?tab=suggested'; if(!crypto.randomUUID)crypto.randomUUID=()=> '00000000-0000-4000-8000-000000000001'")
        source=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
        page.add_style_tag(path=str(ROOT/'dist/manager.css'));page.add_script_tag(content=source)
        page.wait_for_selector('#gptlm-root');page.wait_for_selector('#gptlm-tbody [data-item-id="page_demo"]')
        assert page.locator('#gptlm-spaces-toolbar').count()==0
        assert not page.locator('#native-body').is_visible() and not page.locator('#native-header').is_visible()
        assert page.locator('#gptlm-space-sections button').count()==8
        assert page.locator('#gptlm-tbody [data-item-id="libfile_test0"]').count()==1
        # Native artifacts appear in the same list; only verified files are bulk-selectable.
        assert page.locator('#gptlm-tbody [data-item-id="page_demo"] input').count()==0
        page.locator('#gptlm-select-all').check()
        assert page.locator('#gptlm-tbody input[data-select-file]:checked').count()==1
        assert page.evaluate('nativeClicks')==0
        page.locator('#gptlm-select-all').uncheck()
        # Native creation menu is opened with the original pointer hook.
        page.locator('#gptlm-new').click();page.locator('#gptlm-create-artifact').click()
        page.wait_for_selector('#fixture-native-menu');assert page.evaluate('menuClicks')==1
        page.wait_for_function("() => { const r=document.querySelector('#fixture-native-menu').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight }" )
        # The submenu is independently portal-positioned and must also fit.
        page.evaluate("() => {const w=document.createElement('div');w.setAttribute('data-radix-popper-content-wrapper','');w.style.cssText='position:fixed;left:0;top:0;transform:translate(-300px,900px);width:220px';const m=document.createElement('div');m.id='fixture-submenu';m.setAttribute('role','menu');m.dataset.state='open';m.style.cssText='width:220px;height:180px';w.append(m);document.body.append(w)}")
        page.wait_for_function("() => { const r=document.querySelector('#fixture-submenu').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight }")
        page.evaluate("document.querySelector('#fixture-submenu').parentElement.remove()")
        page.evaluate("document.querySelector('#native-create').setAttribute('aria-expanded','false');document.querySelector('#fixture-native-menu').parentElement.remove()")
        page.wait_for_function("!document.querySelector('[data-gptlm-native-menu-host]')")
        # Native action menu and exact link use the same live row, not a guessed file operation.
        page.locator('#gptlm-tbody [data-item-id="page_demo"] [data-native-actions]').click()
        page.wait_for_selector('#fixture-native-menu');assert page.evaluate('menuClicks')==2
        page.evaluate("document.querySelector('#native-page-menu').setAttribute('aria-expanded','false');document.querySelector('#fixture-native-menu').parentElement.remove()")
        page.wait_for_function("!document.querySelector('[data-gptlm-native-menu-host]')")
        page.locator('#gptlm-tbody [data-item-id="page_demo"] [data-open-file]').click()
        assert page.evaluate('opened')==['/space/page_demo']
        # Same list/grid renderer; no second native explorer.
        page.locator('#gptlm-grid').click();page.wait_for_selector('#gptlm-card-grid [data-item-id="page_demo"]')
        assert page.locator('#gptlm-tbody tr').count()==0
        page.locator('#gptlm-list').click();page.wait_for_selector('#gptlm-tbody [data-item-id="page_demo"]')
        # Native category action and React replacement.
        page.locator('[data-space-section="pages"]').click();page.wait_for_function("document.querySelector('#native-header [aria-selected=true]').textContent===" + json.dumps('الصفحات' if saved else 'Pages'))
        page.wait_for_selector('#gptlm-tbody [data-item-id="page_demo"]')
        page.locator('[data-space-section="all"]').click()
        page.evaluate('''() => {const h=document.querySelector('#native-header');h.replaceWith(h.cloneNode(true));const b=document.querySelector('#native-body');b.replaceWith(b.cloneNode(true));}''')
        page.wait_for_function('document.querySelector("#gptlm-root").nextElementSibling.id==="native-body" && document.querySelector("#native-body").dataset.gptlmNativeContent==="true"')
        assert page.locator('#gptlm-root').count()==1 and not page.locator('#native-body').is_visible()
        # Editors/detail routes remain native; returning remounts the manager automatically.
        page.evaluate('window.__fixturePath="/space/page_demo"; window.__fixtureHref="https://chatgpt.com/space/page_demo"');page.wait_for_function('!document.querySelector("#gptlm-root")')
        assert page.locator('#native-body').is_visible()
        page.evaluate('window.__fixturePath="/space"; window.__fixtureSearch="?tab=all"; window.__fixtureHref="https://chatgpt.com/space?tab=all"');page.wait_for_selector('#gptlm-root')
        assert not page.locator('#native-body').is_visible()
        assert not errors,errors
        print(f'PASS single Spaces manager, {count} native file rows, native artifact, create/actions, category, Grid/List, React replacement, editor return (saved structure={saved})')
        page.close()
    browser.close()
