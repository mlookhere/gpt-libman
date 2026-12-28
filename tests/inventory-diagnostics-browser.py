from pathlib import Path
import json
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/spaces-folder-repair-browser.py').read_text().split('with sync_playwright() as p:')[0]
ns={'__file__':str(ROOT/'tests/spaces-folder-repair-browser.py')};exec(compile(fixture,ns['__file__'],'exec'),ns)
root={'id':'libdir_root','kind':'folder','isRoot':True,'parentDirectoryKnown':True,'parentDirectoryId':'','name':''}
dir={'id':'libdir_images','kind':'folder','name':'Private folder','parentDirectoryId':root['id'],'parentDirectoryKnown':True}
files=[dict(id=f'libfile_fixture{i}',remoteToken=f'libfile_fixture{i}',fileId=f'file_fixture{i}',kind='file',name=f'private-photo-{i}.png',extension='png',mimeType='image/png',parentDirectoryId=dir['id'],parentDirectoryKnown=True,sizeBytes=100,sourceType='uploaded') for i in range(6)]
setup=ns['SETUP'].replace('spacesCacheVersion:1','spacesCacheVersion:3')
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);context=browser.new_context(accept_downloads=True,viewport={'width':1200,'height':900});page=context.new_page();page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(ns['HTML']);page.evaluate(setup,{'items':[root,dir,*files],'scans':[dict(folderId=root['id'],ids=[dir['id']]),dict(folderId=dir['id'],ids=[f['id'] for f in files[:2]])],'tree':{},'catalog':json.loads((ROOT/'dist/_locales/en/messages.json').read_text())});page.add_style_tag(path=str(ROOT/'dist/manager.css'))
 src=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref');page.add_script_tag(content=src);page.wait_for_selector('#gptlm-settings');page.evaluate('__emit("gptlm:auth-ready",{})')
 page.locator('#gptlm-settings').click();page.locator('#gptlm-debug').click();page.locator('#gptlm-debug-record').click();assert 'gptlm-debug-active' in page.locator('#gptlm-settings').get_attribute('class')
 page.locator('#gptlm-show-folders').click();page.locator('[data-filter="images"]').click();page.wait_for_function('document.querySelectorAll("tr[data-item-id^=libfile_]").length===2')
 assert page.locator('[data-filter="images"] .gptlm-filter-count').inner_text()=='2'
 page.locator('#gptlm-select-all').check();page.locator('#gptlm-delete').click();assert page.locator('#gptlm-modal .gptlm-delete-row').count()==2
 page.locator('#gptlm-modal [data-close]').first.click();page.locator('#gptlm-settings').click();page.locator('#gptlm-debug').click();page.locator('#gptlm-debug-stop').click();assert 'gptlm-debug-active' not in page.locator('#gptlm-settings').get_attribute('class')
 with page.expect_download() as dl:page.locator('#gptlm-debug-download').click()
 report=json.loads(Path(dl.value.path()).read_text());text=json.dumps(report)
 assert 'private-photo' not in text and 'Private folder' not in text and 'libfile_fixture' not in text
 assert any(step[2].get('action')=='images' for step in report['steps']),report
 assert any(step[2].get('selected')==2 for step in report['steps']),report
 assert report['steps'][0][2]['eligible']==2,report
 assert report['steps'][0][2]['cached']==6,report
 page.evaluate(r'''() => {const original=chrome.runtime.sendMessage;window.__reportRequests=[];chrome.runtime.sendMessage=async m=>{if(m.type!=='gptlm:open-diagnostic-report')return original(m);window.__reportRequests.push(m);return m.fallbackConfirmed?{ok:true,opened:true}:{ok:true,fallbackBody:'Public GitHub issue.\n## Recorded reproduction steps\nImages, hide folders, 2 selected'};};}''')
 page.locator('#gptlm-debug-report').click();page.wait_for_selector('#gptlm-debug-confirm-report')
 assert 'Images, hide folders, 2 selected' in page.locator('#gptlm-modal pre').inner_text()
 assert page.evaluate('__reportRequests.length')==1
 page.locator('#gptlm-modal [data-close]').last.click();assert page.locator('#gptlm-debug-report').is_visible()
 assert page.evaluate('__reportRequests.length')==1
 page.locator('#gptlm-debug-report').click();page.locator('#gptlm-debug-confirm-report').click();page.wait_for_selector('#gptlm-debug-report')
 assert page.evaluate('__reportRequests.length')==3
 assert page.evaluate('__reportRequests[2].fallbackConfirmed') is True
 assert page.evaluate('JSON.stringify(__reportRequests[1].report)===JSON.stringify(__reportRequests[2].report)')
 assert not errors,errors
 print('PASS: stale cached image count/list/selection consistent, settings recording, download redaction, exact issue review and consent handoff')
 browser.close()
