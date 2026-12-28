"""View regression: the archived page used a newer sticky-header variant.

Optionally set GPTLM_GRID_ARCHIVE to a user's saved HTML ZIP. This test reads
its DOM shape only and never ships the archived document with the extension.
"""
import json
import os
from pathlib import Path
from zipfile import ZipFile

from bs4 import BeautifulSoup
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = os.environ.get('GPTLM_GRID_ARCHIVE', '')
if ARCHIVE:
    with ZipFile(ARCHIVE) as z:
        saved = BeautifulSoup(z.read('newgrid.html'), 'html.parser')
    header = saved.select_one('input[id^="library-search-"]').find_parent(attrs={'data-sticky': True})
    manager = saved.select_one('#gptlm-root')
    assert header.has_attr('data-scroll-collapse'), 'archived site changed the sticky header contract'
    assert not header.select_one('[role="tablist"]'), 'archived site no longer uses Library section tabs'
    assert manager.get('data-view') == 'list'
    assert not manager.select_one('#gptlm-card-grid').has_attr('hidden')
    assert len(manager.select('#gptlm-card-grid article')) > 0
    assert len(manager.select('#gptlm-tbody tr')) > 0
    print('PASS archived capture reproduces both renderers populated and an unhidden grid in List mode')

records = [
    {'id': f'libfile_fixture{i}', 'kind': 'file', 'name': f'Fixture {i}.txt',
     'fileId': f'file_fixture{i}', 'remoteToken': f'libfile_fixture{i}',
     'extension': 'txt', 'mimeType': 'text/plain', 'sourceType': 'uploaded',
     'modified': '2026-09-27T00:00:00Z'} for i in range(4)
]
state = {'items': records, 'indexMeta': {'itemCount': 4, 'baselineComplete': True},
         'settings': {'autoIndexOnOpen': False}, 'supportPrefs': {}}
script = r'''(() => {
const local={};
window.chrome={
  i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},
  runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>m.type==='gptlm:get-state' ?
    {ok:true,...__STATE__}:{ok:true}},
  storage:{local:{get:async()=>local,set:async x=>Object.assign(local,x)}}
};
})();'''

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        for header_attrs in ('data-sticky data-collapsible', 'data-sticky data-scroll-collapse',
                             'data-sticky data-scroll-collapse data-no-tabs'):
            tabs = ''.join('<button role="tab" aria-selected="{}">{}</button>'.format(str(tab == 'all').lower(), tab)
                           for tab in ('suggested', 'favorites', 'folders', 'images', 'all'))
            navigation = ('<input id="library-search-test" placeholder="Search library" />'
                          '<button aria-label="Grid view" aria-pressed="false"></button>'
                          '<button aria-label="List view" aria-pressed="true"></button>') if 'data-no-tabs' in header_attrs else (
                              f'<div role="tablist" aria-label="Library sections">{tabs}</div>')
            html = (f'<html data-theme="dark" data-theme-account-id="test-account"><body><main id="main">'
                f'<div id="library-host"><section {header_attrs}>'
                f'{navigation}</section>'
                f'<section id="native-original"><div role="grid"><div role="row">NATIVE LIST</div></div></section>'
                f'</div></main></body></html>')
            page = browser.new_page()
            page.set_default_timeout(8000)
            page.goto('about:blank')
            page.set_content(html)
            page.evaluate(script.replace('__STATE__', json.dumps(state)))
            page.add_style_tag(path=str(ROOT / 'dist' / 'manager.css'))
            source = (ROOT / 'dist' / 'content.js').read_text()
            source = source.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");', 'return true;').replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");', 'return true;')
            page.add_script_tag(content=source)
            page.wait_for_selector('#gptlm-root #gptlm-tbody tr')

            def display(selector):
                return page.locator(selector).evaluate('e => getComputedStyle(e).display')

            assert display('#native-original') == 'none', 'native rows stay hidden'
            assert page.locator('#gptlm-tbody tr').count() == 4
            assert page.locator('#gptlm-card-grid article').count() == 0
            assert display('#gptlm-card-grid') == 'none'
            assert page.locator('#gptlm-root').get_attribute('data-view') == 'list'
            # Even if the inactive view loses its hidden attribute, the selected
            # view remains authoritative during an interrupted DOM mutation.
            page.locator('#gptlm-card-grid').evaluate('e => { e.hidden = false; }')
            assert display('#gptlm-card-grid') == 'none'

            page.locator('#gptlm-grid').click()
            assert page.locator('#gptlm-root').get_attribute('data-view') == 'grid'
            assert page.locator('#gptlm-card-grid article').count() == 4
            assert page.locator('#gptlm-tbody tr').count() == 0
            assert display('#gptlm-root .gptlm-table') == 'none'
            page.locator('#gptlm-root .gptlm-table').evaluate('e => { e.hidden = false; }')
            assert display('#gptlm-root .gptlm-table') == 'none'

            # The next index page must stay in the active renderer, while a
            # newly appended native content panel cannot leak below it.
            page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',
                type:'gptlm:observed-page',payload:{items:[{id:'libfile_fixture4',kind:'file',
                name:'Fixture 4.txt',remoteToken:'libfile_fixture4',fileId:'file_fixture4',
                extension:'txt',mimeType:'text/plain',sourceType:'uploaded',
                modified:'2026-09-27T00:00:00Z'}]}},'*')""")
            page.wait_for_function('document.querySelectorAll("#gptlm-card-grid article").length === 5')
            assert page.locator('#gptlm-tbody tr').count() == 0
            page.evaluate("""() => {
                const native=document.createElement('section');native.id='native-late';
                native.innerHTML='<div role="grid"><div role="row">LATE NATIVE LIST</div></div>';
                document.querySelector('#library-host').append(native);
            }""")
            assert display('#native-late') == 'none'
            page.wait_for_timeout(200)
            assert page.locator('#gptlm-root').count() == 1
            assert page.locator('#gptlm-card-grid article').count() == 5
            assert display('#native-late') == 'none'

            # The original report appeared after the first page of 100.
            # Cross that boundary in both views instead of checking page one.
            page.evaluate("""() => window.postMessage({source:'gpt-library-manager-page',
                accountId:'test-account',type:'gptlm:observed-page',payload:{items:
                Array.from({length:102},(_,i)=>({id:'libfile_extra'+i,kind:'file',
                name:'Extra '+i+'.txt',remoteToken:'libfile_extra'+i,fileId:'file_extra'+i,
                extension:'txt',mimeType:'text/plain',sourceType:'uploaded',
                modified:'2026-09-27T00:00:00Z'}))}},'*')""")
            page.wait_for_function('document.querySelectorAll("#gptlm-card-grid article").length === 100')
            assert page.locator('#gptlm-tbody tr').count() == 0
            page.locator('#gptlm-pager').scroll_into_view_if_needed()
            page.wait_for_function('document.querySelectorAll("#gptlm-card-grid article").length === 107')
            assert page.locator('#gptlm-next').count() == 0
            assert page.locator('#gptlm-tbody tr').count() == 0
            assert display('#native-late') == 'none'

            page.locator('#gptlm-list').click()
            page.wait_for_function('document.querySelectorAll("#gptlm-tbody tr").length === 107')
            assert page.locator('#gptlm-card-grid article').count() == 0
            assert display('#gptlm-card-grid') == 'none'
            assert display('#native-late') == 'none'
            assert page.locator('#gptlm-tbody tr').count() == 107
            assert page.locator('#gptlm-card-grid article').count() == 0
            print('PASS', header_attrs, 'exclusive List/Grid across 100-item pages and late native React rows')
            page.close()
    finally:
        browser.close()
