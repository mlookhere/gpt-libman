"""Regression: fresh durable index must not trigger new scan on mount."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT/'tests/folder-autocrawl-browser.py').read_text().split('with sync_playwright() as playwright:')[0]
ns = {'__file__':str(ROOT/'tests/folder-autocrawl-browser.py')}
exec(compile(source,str(ROOT/'tests/folder-autocrawl-browser.py'),'exec'),ns)

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    try:
        for fresh in (True,False):
            page=browser.new_page(viewport={'width':1200,'height':900})
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            setup_code = ns['SETUP'].replace('autoIndexOnOpen:false','autoIndexOnOpen:true')
            stamp='Date.now()' if fresh else 'Date.now()-600000'
            setup_code=setup_code.replace('indexMeta:{baselineComplete:true}',f'indexMeta:{{baselineComplete:true,lastSyncAt:{stamp}}}')
            page.set_content(ns['HTML'])
            page.evaluate(setup_code.replace('__DATA__','{"items":{},"scans":{}}')
                                    .replace('__FAIL__','false')
                                    .replace('__CHILDREN__','{}'))
            page.evaluate("() => {if(!crypto.randomUUID)crypto.randomUUID=()=>'00000000-0000-4000-8000-000000000001'}")
            page.add_style_tag(path=str(ROOT/'dist/manager.css'))
            code=(ROOT/'dist/content.js').read_text()
            code=code.replace('return location.pathname === "/library" || location.pathname.startsWith("/library/");','return true;')
            code=code.replace('return location.pathname==="/library"||location.pathname.startsWith("/library/");','return true;')
            page.add_script_tag(content=code)
            page.wait_for_selector('#gptlm-index')
            page.evaluate("window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type:'gptlm:auth-ready',payload:{}},'*')")
            page.wait_for_timeout(1050)
            actual=page.evaluate('window.__indexRequests.length')
            assert actual == (0 if fresh else 1), f'{fresh=} {actual=} expected 0 fresh/1 stale'
            assert not errors,errors
            page.close()
        print('PASS fresh cached index suppresses redundant automatic sync; stale cache refreshes once')
    finally:
        browser.close()
