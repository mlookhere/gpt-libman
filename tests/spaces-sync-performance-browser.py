"""Regression: root traversal reuse, bounded parallel folders, durable sync completion."""
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, Error

ROOT = Path(__file__).resolve().parents[1]
fixture = (ROOT / 'tests/spaces-folder-repair-browser.py').read_text().split('with sync_playwright() as p:')[0]
ns = {'__file__': str(ROOT / 'tests/spaces-folder-repair-browser.py')}
exec(compile(fixture, ns['__file__'], 'exec'), ns)

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    page = browser.new_page(viewport={'width': 1200, 'height': 900})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_content(ns['HTML'])
    page.evaluate('''() => {
      window.__fixturePath='/space';window.__fixtureSearch='?tab=suggested';window.__fixtureHref='https://chatgpt.com/space?tab=suggested';
      window.__db={items:{},scans:{},meta:{}};window.__requests=[];window.__active=0;window.__peak=0;
      let id=0;if(!crypto.randomUUID)crypto.randomUUID=()=>`test-request-${++id}`;
      window.__emit=(type,payload)=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type,payload},'*');
      window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
        if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(__db.items),folderScans:Object.values(__db.scans),indexMeta:__db.meta,settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}};
        if(m.type==='gptlm:cache-batch')for(const item of m.items)__db.items[item.id]=item;
        if(m.type==='gptlm:invalidate-folder-scans'){await new Promise(r=>setTimeout(r,50));for(const f of m.folderIds)delete __db.scans[f];}
        if(m.type==='gptlm:save-folder-scan')__db.scans[m.scan.folderId]=m.scan;
        if(m.type==='gptlm:finalize-index')Object.assign(__db.meta,m.meta);
        return {ok:true};
      }},storage:{local:{get:async()=>({}),set:async()=>{}}}};
      window.addEventListener('message',e=>{
        if(e.source!==window||e.data?.source!=='gpt-library-manager-extension')return;
        const p=e.data.payload;
        if(e.data.type==='gptlm:index'){
          const root='libdir_root',children=Array.from({length:34},(_,i)=>({id:`libdir_child_${i}`,kind:'folder',name:`Folder ${i}`,parentDirectoryId:root,parentDirectoryKnown:true}));
          const files=Array.from({length:50},(_,i)=>({id:`libfile_${i}`,kind:'file',name:`File ${i}.txt`,parentDirectoryId:root,parentDirectoryKnown:true,sizeBytes:10}));
          const rows=[...children,...files];
          // Root marker intentionally never arrives via observed-page.
          __emit('gptlm:index-progress',{requestId:p.requestId,mode:'full',page:1,items:rows,rootIds:[root]});
          __emit('gptlm:index-complete',{requestId:p.requestId,mode:'full',pages:1,comprehensive:true,pruneSafe:false,rootIds:[root],rootScan:{folderId:root,ids:rows.map(x=>x.id)}});
        }
        if(e.data.type==='gptlm:load-folder'){
          __requests.push(p.folderId);__active++;__peak=Math.max(__peak,__active);
          const items=p.folderId==='libdir_child_33'?[{id:'libdir_nested',kind:'folder',name:'Nested',parentDirectoryId:p.folderId,parentDirectoryKnown:true}]:[];
          setTimeout(()=>{__active--;__emit('gptlm:folder-page',{...p,items});__emit('gptlm:folder-loaded',{...p,ids:items.map(i=>i.id)});},80);
        }
      });
    }''')
    page.add_style_tag(path=str(ROOT/'dist/manager.css'))
    source=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
    page.add_script_tag(content=source)
    page.wait_for_selector('#gptlm-index')
    page.evaluate('window.__emit("gptlm:auth-ready",{})')
    page.wait_for_function('!document.querySelector("#gptlm-index").disabled')
    page.locator('#gptlm-index').click()
    page.wait_for_function('__db.meta.spacesCacheVersion===3',timeout=15000)
    assert page.evaluate('__peak')==3
    assert page.evaluate('__requests.length')==35
    assert not page.evaluate('__requests.includes("libdir_root")')
    assert page.evaluate('Object.keys(__db.scans).length')==36
    assert page.evaluate('__db.scans.libdir_root.ids.length')==84
    assert page.evaluate('__db.items.libdir_root.isRoot')
    assert page.evaluate('__db.scans.libdir_nested.ids.length')==0
    assert not errors,errors
    print('PASS 34 folders + 1 nested, three concurrent cursor walks, no duplicate root walk, root recovered, completion persisted')
    page.close()

    # Exercise the real IndexedDB implementation and background message path.
    db = browser.new_page()
    temp=TemporaryDirectory()
    fixture_file=Path(temp.name)/'db.html'
    fixture_file.write_text('<html></html>')
    try:
        db.goto(fixture_file.as_uri())
    except Error as error:
        if 'ERR_BLOCKED_BY_ADMINISTRATOR' not in str(error):
            raise
        print('SKIP real IndexedDB: browser policy blocks local fixture navigation')
        browser.close()
        temp.cleanup()
        raise SystemExit(0)
    db.evaluate('''() => {
      let handler;
      window.chrome={runtime:{onInstalled:{addListener(){}},onMessage:{addListener(fn){handler=fn;}}},action:{onClicked:{addListener(){}}},storage:{local:{get:async()=>({}),set:async()=>{}}},i18n:{getMessage:k=>k}};
      window.__bg=message=>new Promise(resolve=>handler({...message,accountId:'test-account'},null,resolve));
    }''')
    db.add_script_tag(path=str(ROOT/'dist/background.js'))
    result=db.evaluate('''async()=>{
      for(let i=0;i<20;i++){
        const responses=await Promise.all([
          __bg({type:'gptlm:finalize-index',meta:{spacesCacheVersion:3,baselineComplete:true,marker:i}}),
          __bg({type:'gptlm:update-index-stats',stats:{itemCount:i,totalBytes:i*10}})
        ]);
        if(responses.some(r=>!r.ok))return responses;
        const state=await __bg({type:'gptlm:get-state'});
        if(state.indexMeta?.marker!==i||state.indexMeta?.spacesCacheVersion!==3||state.indexMeta?.itemCount!==i)return state;
      }
      return 'ok';
    }''')
    assert result=='ok',result
    print('PASS real IndexedDB: 20 concurrent completion/statistics updates preserve both fields')
    browser.close()
    temp.cleanup()
