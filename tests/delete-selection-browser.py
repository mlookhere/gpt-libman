"""Chromium regression: metadata-poor Library files remain selectable for confirmed deletion."""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
HTML='''<!doctype html><html data-theme="dark" data-theme-account-id="test-account"><head>
<style>html,body{margin:0;height:100%;overflow:hidden}#host{height:340px;overflow:auto;transform:translateZ(0)}
input[type=checkbox]{opacity:.03;width:1px;height:1px}</style></head><body><main id="main"><div id="host">
<section data-sticky data-scroll-collapse><input id="library-search-test" placeholder="Search library" />
<button aria-label="Grid view" aria-pressed="false"></button><button aria-label="List view" aria-pressed="true"></button></section>
<section id="native-original"><div role="grid"><div role="row">Native row</div></div></section>
</div></main></body></html>'''
SETUP='''(() => {
window.__requests=[]; window.addEventListener('message',event=>{if(event.data?.source==='gpt-library-manager-extension')
 window.__requests.push(event.data)});
const files=[
 {id:'folder-uuid-001',kind:'folder',name:'Reports',parentDirectoryId:'libdir_root',isRoot:false},
 ...[1,2].map(n=>({id:`libfile_file${n}`,kind:'file',remoteToken:`libfile_file${n}`,
 fileId:n===1?'':`file_file${n}`,parentDirectoryId:'folder-uuid-001',name:`Document ${n}.pdf`,
 extension:'pdf',mimeType:'application/pdf',sizeBytes:230,modified:'2026-09-29T00:00:00Z'}))
];
window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:key=>key},
 runtime:{onMessage:{addListener:()=>{}},sendMessage:async(message)=>message.type==='gptlm:get-state'
 ? {ok:true,items:files,indexMeta:{itemCount:2,baselineComplete:true},settings:{autoIndexOnOpen:false},supportPrefs:{autoPromptDisabled:true}}
 : {ok:true}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
})();'''
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        page=browser.new_page(viewport={'width':1024,'height':720})
        page.set_default_timeout(10000)
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto('about:blank')
        page.set_content(HTML)
        page.evaluate(SETUP)
        page.evaluate("() => {if(!crypto.randomUUID) crypto.randomUUID=()=> '00000000-0000-4000-8000-000000000001'}")
        page.add_style_tag(path=str(ROOT/'dist/manager.css'))
        source=(ROOT/'dist/content.js').read_text().replace(
            'return location.pathname === "/library" || location.pathname.startsWith("/library/");',
            'return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");', 'return true;')
        page.add_script_tag(content=source)
        page.wait_for_selector('#gptlm-tbody tr')
        page.locator('#gptlm-folder').select_option('folder-uuid-001')
        page.wait_for_selector('tr[data-item-id="libfile_file1"]')
        one=page.locator('tr[data-item-id="libfile_file1"] [data-select-file]')
        two=page.locator('tr[data-item-id="libfile_file2"] [data-select-file]')
        assert one.is_visible() and two.is_visible()
        assert one.evaluate('(node)=>getComputedStyle(node).width')=='18px'
        page.evaluate('''() => window.__oldCheckbox=document.querySelector('tr[data-item-id="libfile_file1"] [data-select-file]')''')
        one.check()
        assert page.evaluate('() => window.__oldCheckbox===document.querySelector("tr[data-item-id=libfile_file1] [data-select-file]")')
        assert page.locator('#gptlm-select-all').evaluate('(node)=>node.indeterminate')
        assert page.locator('#gptlm-selection').is_visible()
        assert not page.locator('#gptlm-delete').is_disabled(), 'folder file selection incorrectly disables delete'
        page.locator('#gptlm-select-all').check()
        assert two.is_checked() and one.is_checked()
        assert page.locator('#gptlm-select-all').is_checked()
        page.locator('#gptlm-select-all').uncheck()
        assert not one.is_checked() and not two.is_checked()
        print('PASS visible individual checks; header checks all shown; indeterminate state; no replaced row')
        page.locator('#gptlm-grid').click()
        page.locator('article[data-item-id="libfile_file2"] [data-select-file]').check()
        assert page.locator('#gptlm-select-page').evaluate('(node)=>node.indeterminate')
        page.locator('#gptlm-select-page').check()
        assert page.locator('article [data-select-file]:checked').count()==2
        page.locator('#gptlm-list').click()
        assert page.locator('#gptlm-tbody [data-select-file]:checked').count()==2
        print('PASS grid/list shared selection; select-visible checkbox responds in grid header')
        page.evaluate('() => document.getElementById("host").scrollTop=1000')
        rect=page.locator('#gptlm-selection').bounding_box()
        assert rect and rect['y']>500 and rect['y']+rect['height']<720,(rect,'selection toolbar not viewport floating')
        page.locator('#gptlm-delete').click()
        dialog=page.locator('#gptlm-modal-backdrop')
        assert dialog.evaluate('(node)=>node.open && node.matches(":modal")')
        rect=dialog.bounding_box()
        assert rect and rect['y']==0 and rect['height']==720,rect
        page.locator('#gptlm-confirm-delete').click()
        assert dialog.evaluate('(node)=>node.open && node.matches(":modal")')
        assert page.locator('#gptlm-modal').inner_text()
        operation=page.locator('#gptlm-operation')
        assert operation.evaluate('(node)=>node.matches(":popover-open")')
        page.evaluate('() => document.getElementById("host").scrollTop=0')
        op_rect=operation.bounding_box()
        assert op_rect and 0<=op_rect['y']<80,op_rect
        print('PASS top-layer deletion dialog survives confirmation and floating operation stays in viewport')
        request=page.evaluate('''() => window.__requests.find(e=>e.type==='gptlm:delete')?.payload.requestId''')
        assert request,'deletion request not dispatched'
        delete_payload=page.evaluate('''() => window.__requests.find(e=>e.type==='gptlm:delete')?.payload''')
        assert {item['parentDirectoryId'] for item in delete_payload['items']}=={'folder-uuid-001'},delete_payload
        page.evaluate('''(requestId)=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
          type:'gptlm:delete-complete',payload:{requestId,processed:2,deleted:2,absent:0,failed:0}},'*')''',request)
        page.wait_for_function('document.querySelector("#gptlm-operation-title")?.textContent.includes("filesRemoved")')
        page.wait_for_timeout(4300)
        assert dialog.evaluate('(node)=>node.open && node.matches(":modal")'),'completed dialog closed itself'
        assert page.locator('#gptlm-toasts .gptlm-toast').count()==1,'completion toast did not persist'
        page.locator('#gptlm-modal [data-close]').first.click()
        assert not dialog.evaluate('(node)=>node.open')
        assert operation.evaluate('(node)=>node.matches(":popover-open")')
        page.locator('#gptlm-operation-close').click()
        assert not operation.evaluate('(node)=>node.matches(":popover-open")')
        page.locator('#gptlm-toasts .gptlm-toast-close').click()
        assert not page.locator('#gptlm-toasts').evaluate('(node)=>node.matches(":popover-open")')
        assert not errors,errors
        print('PASS completed modal and success popup persist until explicitly dismissed, then close independently')
    finally:
        browser.close()
