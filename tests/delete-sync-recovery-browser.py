"""Real DOM regression for deletion, stale folder responses, and stalled refresh recovery."""
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
fixture=(ROOT/'tests/spaces-folder-repair-browser.py').read_text().split('with sync_playwright() as p:')[0]
ns={'__file__':str(ROOT/'tests/spaces-folder-repair-browser.py')}
exec(compile(fixture,ns['__file__'],'exec'),ns)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={'width':1200,'height':900});page.set_default_timeout(10000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_content(ns['HTML'])
    page.evaluate('''() => {
      window.__fixturePath='/space';window.__fixtureSearch='?tab=suggested';window.__fixtureHref='https://chatgpt.com/space?tab=suggested';
      const timer=window.setTimeout.bind(window); window.setTimeout=(fn,ms,...args)=>timer(fn,ms===120000?1000:ms,...args);
      const root={id:'libdir_root',kind:'folder',isRoot:true,name:'',parentDirectoryKnown:true,parentDirectoryId:''};
      const dir={id:'libdir_docs',kind:'folder',name:'Documents',parentDirectoryId:root.id,parentDirectoryKnown:true};
      const f=(id)=>({id:'libfile_'+id,remoteToken:'libfile_'+id,fileId:'file_'+id,kind:'file',name:id+'.txt',parentDirectoryId:dir.id,parentDirectoryKnown:true,sizeBytes:100,extension:'txt'});
      const files=[f('one'),f('two'),f('keep')]; const original=[root,dir,...files];
      window.__db={items:Object.fromEntries(original.map(i=>[i.id,i])),scans:{libdir_root:{folderId:root.id,ids:[dir.id]}},meta:{spacesCacheVersion:3,baselineComplete:true}};
      window.__server=[...original];window.__requests=[];window.__writes=[];window.__held=null;window.__stall=false;
      if(!crypto.randomUUID)crypto.randomUUID=()=>`test-${Math.random()}`;
      window.__emit=(type,payload)=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type,payload},'*');
      window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
        __writes.push(m);
        if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(__db.items),folderScans:Object.values(__db.scans),indexMeta:__db.meta,settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}};
        if(m.type==='gptlm:cache-batch')for(const i of m.items)__db.items[i.id]=i;
        if(m.type==='gptlm:delete-cache'){await new Promise(r=>timer(r,50));for(const id of m.ids)delete __db.items[id];}
        if(m.type==='gptlm:invalidate-folder-scans'){await new Promise(r=>timer(r,50));for(const id of m.folderIds)delete __db.scans[id];}
        if(m.type==='gptlm:save-folder-scan')__db.scans[m.scan.folderId]=m.scan;
        if(m.type==='gptlm:finalize-index')Object.assign(__db.meta,m.meta);
        return {ok:true};
      }},storage:{local:{get:async()=>({}),set:async()=>{}}}};
      window.addEventListener('message',e=>{
        if(e.source!==window||e.data?.source!=='gpt-library-manager-extension')return;
        const p=e.data.payload;__requests.push(e.data);
        if(e.data.type==='gptlm:load-folder'){
          if(!__held){__held=p;return;} // first background scan stalls across delete
          const rows=__server.filter(i=>i.parentDirectoryId===p.folderId);
          __emit('gptlm:folder-page',{...p,items:rows});__emit('gptlm:folder-loaded',{...p,ids:rows.map(i=>i.id)});
        }
        if(e.data.type==='gptlm:delete'){
          const ids=new Set(p.items.map(i=>i.id));__server=__server.filter(i=>!ids.has(i.id));
          p.items.forEach((item,i)=>__emit('gptlm:delete-progress',{requestId:p.requestId,processed:i+1,deleted:i+1,absent:0,failed:0,completed:{item,status:'deleted'}}));
          // Deliberately deliver the old, now stale folder scan during cleanup.
          __emit('gptlm:folder-page',{...__held,items:files});__emit('gptlm:folder-loaded',{...__held,ids:files.map(i=>i.id)});
          __emit('gptlm:delete-complete',{requestId:p.requestId,processed:p.items.length,deleted:p.items.length,absent:0,failed:0});
        }
        if(e.data.type==='gptlm:index'&&!__stall){
          const rows=__server;
          __emit('gptlm:index-progress',{requestId:p.requestId,page:1,items:rows,rootIds:[root.id]});
          __emit('gptlm:index-complete',{requestId:p.requestId,pages:1,comprehensive:true,pruneSafe:false,rootIds:[root.id],rootScan:{folderId:root.id,ids:[dir.id]}});
        }
      });
    }''')
    page.add_style_tag(path=str(ROOT/'dist/manager.css'))
    source=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
    page.add_script_tag(content=source);page.wait_for_selector('#gptlm-index')
    page.evaluate('__emit("gptlm:auth-ready",{})')
    page.wait_for_function('__held!==null')
    page.locator('#gptlm-folder').select_option('libdir_docs')
    for name in ['one','two']:page.locator(f'tr[data-item-id="libfile_{name}"] [data-select-file]').check()
    page.locator('#gptlm-delete').click();page.locator('#gptlm-confirm-delete').click()
    page.wait_for_function('!document.querySelector("#gptlm-index").disabled && !__db.items.libfile_one && !__db.items.libfile_two')
    page.wait_for_function('__db.scans.libdir_docs?.ids.length===1 && __db.scans.libdir_docs.ids[0]==="libfile_keep"')
    assert page.evaluate('__writes.filter(m=>m.type==="gptlm:delete-cache").length')==1
    assert page.evaluate('__requests.some(m=>m.type==="gptlm:cancel-folder-crawl"&&m.payload.requestId===__held.requestId)')
    page.locator('#gptlm-modal [data-close]').last.click()
    page.locator('#gptlm-index').click();page.wait_for_function('document.querySelector("#gptlm-index").textContent==="fullSyncButton" && __db.meta.spacesCacheVersion===3')
    assert page.evaluate('Object.keys(__db.items).filter(id=>id.startsWith("libfile_")).join()')=='libfile_keep'
    print('PASS delete during folder crawl; batched persistence; stale scan ignored; refresh completes')
    page.evaluate('__stall=true');page.locator('#gptlm-index').click();page.wait_for_function('document.querySelector("#gptlm-index-title").textContent==="syncInterrupted"')
    assert page.evaluate('!!__db.items.libfile_keep')
    page.evaluate('__stall=false');page.locator('#gptlm-index').click();page.wait_for_function('document.querySelector("#gptlm-index").textContent==="fullSyncButton" && __db.meta.spacesCacheVersion===3')
    assert not errors,errors
    print('PASS lost index response exits busy state, retains cache, and retry succeeds')
    browser.close()
