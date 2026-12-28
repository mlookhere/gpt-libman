"""Regression for repeated folder/search requests and stale folder membership."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
source = (ROOT / 'tests/folder-autocrawl-browser.py').read_text()
fixture_source = source.split('with sync_playwright() as playwright:')[0]
fixture = {'__file__': str(ROOT / 'tests/folder-autocrawl-browser.py')}
exec(compile(fixture_source, str(ROOT / 'tests/folder-autocrawl-browser.py'), 'exec'), fixture)
A, FILE, ROOT_ITEM = (fixture[k] for k in ('A', 'FILE', 'ROOT_ITEM'))
FILE = {**FILE, 'parentDirectoryId': 'libdir_A', 'parentDirectoryKnown': True}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    try:
        page = browser.new_page(viewport={'width': 1200, 'height': 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        data = {
            'items': {it['id']:it for it in [ROOT_ITEM, A, FILE]},
            'scans': {
                'libdir_root': {'folderId':'libdir_root','ids':['libdir_A'],'scannedAt':1},
                'libdir_A': {'folderId':'libdir_A','ids':['libfile_leaf'],'scannedAt':1},
            }
        }
        fixture['setup'](page, data, False)
        page.evaluate("""() => {
          window.__cacheWrites=0;window.__scanWrites=0;
          const original=chrome.runtime.sendMessage;
          chrome.runtime.sendMessage=async m=>{
            if(m.type==='gptlm:cache-batch')window.__cacheWrites++;
            if(m.type==='gptlm:save-folder-scan')window.__scanWrites++;
            return original(m);
          };
        }""")
        page.locator('tr[data-item-id="libdir_A"] [data-open-file]').click()
        page.wait_for_timeout(100)
        assert page.evaluate('window.__fetches') == [], 'cached navigation refetched folder'
        assert page.locator('tr[data-item-id="libfile_leaf"]').count() == 1
        event = { 'source':'gpt-library-manager-page', 'accountId':'test-account',
                  'type':'gptlm:observed-page', 'payload': {'items':[FILE]} }
        page.evaluate('(e)=>window.postMessage(e,"*")',event)
        page.wait_for_timeout(200)
        first_writes = page.evaluate('window.__cacheWrites')
        for _ in range(4): page.evaluate('(e)=>window.postMessage(e,"*")',event)
        page.wait_for_timeout(250)
        assert page.evaluate('window.__cacheWrites') == first_writes, 'identical search pages wrote cache again'
        new_file = {**FILE,'id':'libfile_new','remoteToken':'libfile_new','fileId':'file_new','name':'new.txt'}
        event['payload']['items'] = [new_file]
        page.evaluate('(e)=>window.postMessage(e,"*")',event)
        page.wait_for_function('() => window.__db.scans.libdir_A.ids.includes("libfile_new")')
        assert page.locator('tr[data-item-id="libfile_new"]').count() == 1, 'new file hidden by older folder membership'
        assert not page.evaluate('window.__fetches'), 'new file triggered redundant folder crawl'
        assert not errors, errors
        print('PASS cache navigation, duplicate observed pages, and newly discovered folder child')
    finally:
        browser.close()
