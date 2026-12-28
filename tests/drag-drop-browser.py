"""Offline Spaces drag/drop regression using native Chromium mouse drags and mocked server acknowledgments."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
HTML='''<html data-theme="dark" data-theme-account-id="test-account"><body><main id="dynamic-main"><div><div data-sticky="true"><input id="library-search-fixture"><div role="tablist" aria-label="Artifact types"><button role="tab" aria-selected="true">Suggested</button><button role="tab">Pages</button><button role="tab">Slides</button><button role="tab">Sheets</button><button role="tab">Images</button><button role="tab">Sites</button></div><button aria-label="Grid view">Grid</button><button aria-label="List view">List</button></div><div id="native-body"><div role="grid"><div data-library-item data-library-selection-id="page_demo"><div role="row"><a data-library-item-action href="/space/page_demo">Demo page</a></div></div></div></div></div></main></body></html>'''
root='libdir_root'; folder='libdir_reports'; other='libdir_other'
items=[dict(id=root,kind='folder',name='',isRoot=True,parentDirectoryId='',parentDirectoryKnown=True),
       dict(id=folder,kind='folder',name='Reports',parentDirectoryId=root,parentDirectoryKnown=True),
       dict(id=other,kind='folder',name='Other',parentDirectoryId=root,parentDirectoryKnown=True)]
items += [dict(id=f'libfile_{i}',remoteToken=f'libfile_{i}',fileId=f'file_{i}',kind='file',name=f'File {i}.txt',extension='txt',parentDirectoryId=root,parentDirectoryKnown=True) for i in range(1,5)]
SETUP='''items=>{
 window.__db=Object.fromEntries(items.map(i=>[i.id,i]));window.__moves=[];window.__uploads=0;
 const scans=()=>items.filter(i=>i.kind==='folder').map(i=>({folderId:i.id,ids:Object.values(window.__db).filter(f=>f.parentDirectoryId===i.id).map(f=>f.id)}));
 window.chrome={i18n:{getUILanguage:()=> 'en-US',getMessage:k=>k},runtime:{onMessage:{addListener:()=>{}},sendMessage:async m=>{
 if(m.type==='gptlm:get-state')return {ok:true,items:Object.values(window.__db),folderScans:scans(),indexMeta:{spacesCacheVersion:3,baselineComplete:true},settings:{autoIndexOnOpen:false,rowsPerPage:100},supportPrefs:{autoPromptDisabled:true}};
 if(m.type==='gptlm:cache-batch')for(const i of m.items)window.__db[i.id]=i;return {ok:true};}},storage:{local:{get:async()=>({}),set:async()=>{}}}};
 window.__emit=(type,payload)=>window.postMessage({source:'gpt-library-manager-page',accountId:'test-account',type,payload},'*');
 window.addEventListener('message',e=>{if(e.source!==window||e.data?.source!=='gpt-library-manager-extension')return;const p=e.data.payload;
 if(e.data.type==='gptlm:move-files')window.__moves.push(p);
 if(e.data.type==='gptlm:load-folder'){const rows=Object.values(window.__db).filter(i=>i.parentDirectoryId===p.folderId);window.__emit('gptlm:folder-page',{...p,items:rows});window.__emit('gptlm:folder-loaded',{...p,ids:rows.map(i=>i.id)});}
 });
 document.addEventListener('drop',()=>window.__uploads++);
 window.__ack=(success)=>{const p=window.__moves.at(-1);if(success)for(const id of p.fileIds)window.__emit('gptlm:file-moved',{requestId:p.requestId,id,directoryId:p.directoryId});window.__emit('gptlm:move-complete',{requestId:p.requestId,completed:success?p.fileIds:[],failed:success?[]:p.fileIds.map(id=>({id,error:'HTTP 403'})),skipped:0});};
 window.__fixturePath='/space';window.__fixtureSearch='?tab=suggested';window.__fixtureHref='https://chatgpt.com/space?tab=suggested';if(!crypto.randomUUID)crypto.randomUUID=()=> 'fixture-'+Math.random();
}'''
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox'])
 page=browser.new_page(viewport={'width':1400,'height':1100});page.set_default_timeout(6000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content(HTML);page.evaluate(SETUP,items);page.add_style_tag(path=str(ROOT/'dist/manager.css'))
 source=(ROOT/'dist/content.js').read_text().replace('location.pathname','window.__fixturePath').replace('location.search','window.__fixtureSearch').replace('location.href','window.__fixtureHref')
 page.add_script_tag(content=source);page.wait_for_selector('tr[data-item-id="libfile_1"]');page.evaluate('window.__emit("gptlm:auth-ready",{})');page.wait_for_timeout(350)
 def row(id):return page.locator(f'tr[data-item-id="{id}"]')
 def card(id):return page.locator(f'article[data-item-id="{id}"]')
 def count():return page.evaluate('window.__moves.length')
 def drag(src,dst):src.locator('[data-gptlm-drag-file]').first.drag_to(dst)
 assert row(folder).get_attribute('aria-expanded')=='false'
 assert row('page_demo').locator('[data-gptlm-drag-file]').count()==0
 drag(row('libfile_1'),row(folder));page.wait_for_function('window.__moves.length===1')
 assert page.evaluate('window.__moves[0].fileIds')==['libfile_1']
 assert page.evaluate('window.__moves[0].directoryId')==folder
 assert page.evaluate('window.__db.libfile_1.parentDirectoryId')==root # no optimistic move
 page.evaluate('window.__ack(true)');page.wait_for_function(f'window.__db.libfile_1.parentDirectoryId==="{folder}"')
 assert row(folder).get_attribute('aria-expanded')=='false'
 assert page.locator('.gptlm-drop-target').count()==0
 page.locator('#gptlm-grid').click();card('libfile_2').locator('[data-select-file]').check();card('libfile_3').locator('[data-select-file]').check()
 drag(card('libfile_2'),card(other));page.wait_for_function('window.__moves.length===2')
 assert set(page.evaluate('window.__moves[1].fileIds'))=={'libfile_2','libfile_3'}
 page.evaluate('window.__ack(false)');page.wait_for_timeout(150)
 assert page.evaluate('window.__db.libfile_2.parentDirectoryId')==root
 assert card('libfile_2').locator('[data-select-file]').is_checked()
 drag(card('libfile_2'),card(other));page.wait_for_function('window.__moves.length===3');page.evaluate('window.__ack(true)');page.wait_for_function(f'window.__db.libfile_3.parentDirectoryId==="{other}"')
 drag(card('libfile_2'),card(other));page.wait_for_timeout(100);assert count()==3 # same folder
 drag(card('libfile_4'),card('libfile_3'));page.wait_for_timeout(100);assert count()==3 # not a folder
 assert page.evaluate('window.__uploads')==0 # internal drops never bubble to native upload handler
 page.evaluate('''()=>{const dt=new DataTransfer();dt.setData('text/plain','external');document.querySelector('article[data-item-id="libdir_other"]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));}''');assert count()==3
 assert page.evaluate('window.__uploads')==1
 # Existing keyboard/click-driven move dialog uses the same submit helper.
 card('libfile_4').locator('[data-select-file]').check()
 page.locator('#gptlm-move-selected').click();page.locator('#gptlm-folder-parent').select_option(folder)
 page.locator('#gptlm-folder-submit').click();page.wait_for_function('window.__moves.length===4')
 assert page.evaluate('window.__moves[3].fileIds')==['libfile_4']
 page.evaluate('window.__ack(true)');page.wait_for_function(f'window.__db.libfile_4.parentDirectoryId==="{folder}"')
 assert page.locator('#gptlm-modal-backdrop').is_hidden()
 assert not errors,errors
 print('PASS native mouse drag, closed folder, single and checked batch, confirmed cache updates, failed move retry, same folder/file rejection, external drop isolation, artifact exclusion')
 # Long, nested ChatGPT scrollport: the source starts far below its destination.
 long_items=[dict(id=root,kind='folder',name='',isRoot=True,parentDirectoryId='',parentDirectoryKnown=True)]
 long_items += [dict(id=f'libdir_long_{i:03}',kind='folder',name=f'Folder {i:03}',parentDirectoryId=root,parentDirectoryKnown=True) for i in range(65)]
 long_items += [dict(id='libfile_long',remoteToken='libfile_long',fileId='file_long',kind='file',name='Zzz file.txt',extension='txt',parentDirectoryId=root,parentDirectoryKnown=True)]
 scrollpage=browser.new_page(viewport={'width':1400,'height':850});scrollpage.set_default_timeout(6000)
 scrollpage.on('pageerror',lambda e:errors.append(str(e)))
 scrollpage.set_content(HTML);scrollpage.evaluate(SETUP,long_items)
 scrollpage.evaluate('''()=>{window.__scrollSteps=0;const original=Element.prototype.scrollBy;Element.prototype.scrollBy=function(...args){window.__scrollSteps++;return original.apply(this,args)}}''')
 scrollpage.add_style_tag(path=str(ROOT/'dist/manager.css'))
 scrollpage.add_style_tag(content='body { margin:0; overflow:hidden; } main {height:700px; margin:30px 0; overflow-y:auto; }')
 scrollpage.add_script_tag(content=source);scrollpage.wait_for_selector('tr[data-item-id="libfile_long"]',state='attached')
 scrollpage.evaluate('window.__emit("gptlm:auth-ready",{})');scrollpage.wait_for_timeout(350)
 def scrollpos():return scrollpage.locator('main').evaluate('(el)=>el.scrollTop')
 def begin_long_drag(view):
  handle=scrollpage.locator(f'{view}[data-item-id="libfile_long"] [data-gptlm-drag-file]').first
  b=handle.evaluate("el=>{el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,display:getComputedStyle(el).display,rects:el.getClientRects().length,scroll:document.querySelector('main').scrollTop}}")
  assert b['width']>0 and b['height']>0,b
  x=b['x']+b['width']/2;y=b['y']+b['height']/2
  scrollpage.mouse.move(x,y);scrollpage.mouse.down();scrollpage.mouse.move(x+12,y-8,steps=4)
  scrollpage.mouse.move(500,400,steps=8);scrollpage.mouse.move(501,400)
  scrollpage.wait_for_selector('.gptlm-file-dragging')
 def move_to(x,y):
  scrollpage.mouse.move(x,y,steps=4);scrollpage.mouse.move(x+1,y)
 def hit_folder(x,y):return scrollpage.evaluate('''([x,y])=>document.elementFromPoint(x,y)?.closest('[data-gptlm-drop-folder]')?.dataset.itemId''',[x,y])
 def hold_edge(y):
  move_to(500,y)
  # Chromium's native drag event delivery is driven by input in the headless fixture.
  for i in range(4):
   scrollpage.wait_for_timeout(180);scrollpage.mouse.move(500+i%2,y)
 begin_long_drag('tr')
 initial=scrollpos();assert initial>1000,initial
 # A server favorite update normally rebuilds the table; keep the drag source
 # connected until the gesture ends, then apply the deferred render.
 scrollpage.evaluate("window.__dragOrigin=document.querySelector('tr[data-item-id=libfile_long] [data-gptlm-drag-file]');window.__emit('gptlm:favorites-snapshot',{ids:[]})")
 scrollpage.wait_for_timeout(100)
 assert scrollpage.evaluate('window.__dragOrigin.isConnected')
 hold_edge(45);up=scrollpos();assert up<initial-200,(initial,up)
 assert scrollpage.evaluate("window.__scrollSteps")>0 # extension, not only native autoscroll
 move_to(500,400);scrollpage.wait_for_timeout(100);middle=scrollpos();scrollpage.wait_for_timeout(250);assert abs(scrollpos()-middle)<10,(middle,scrollpos())
 # Wheel support when the browser dispatches an event during drag. CDP native drag
 # may suppress physical wheel input, so explicitly dispatch the delivered event.
 scrollpage.evaluate('''()=>document.elementFromPoint(500,400).dispatchEvent(new WheelEvent('wheel',{clientX:500,clientY:400,deltaY:-300,bubbles:true,cancelable:true}))''')
 assert scrollpos()<middle-200,(middle,scrollpos())
 wheelpos=scrollpos()
 hold_edge(715);down=scrollpos();assert down>wheelpos+150,(wheelpos,down)
 move_to(500,400);scrollpage.wait_for_timeout(150);move_to(500,400);scrollpage.wait_for_timeout(100);target=hit_folder(501,400);assert target,target
 assert scrollpage.locator(f'[data-item-id="{target}"].gptlm-drop-target').count()==1
 scrollpage.mouse.up();scrollpage.wait_for_function('window.__moves.length===1')
 assert scrollpage.evaluate('window.__moves[0].directoryId')==target
 scrollpage.evaluate('window.__ack(false)');scrollpage.wait_for_timeout(150)
 assert scrollpage.locator('.gptlm-file-dragging,.gptlm-drop-target').count()==0
 assert not scrollpage.evaluate('window.__dragOrigin.isConnected')
 stopped=scrollpos();scrollpage.wait_for_timeout(300);assert scrollpos()==stopped
 # Grid drag across a scrollport, followed by a cancellation outside the manager.
 scrollpage.locator('#gptlm-grid').click();scrollpage.locator('article[data-item-id=libfile_long] [data-select-file]').check();begin_long_drag('article')
 initial=scrollpos();assert initial>100,initial
 hold_edge(45);assert scrollpos()<initial-100,(initial,scrollpos())
 move_to(500,800);scrollpage.mouse.up();scrollpage.wait_for_timeout(200)
 assert scrollpage.evaluate('window.__moves.length')==1
 assert scrollpage.locator('.gptlm-file-dragging,.gptlm-drop-target').count()==0
 stopped=scrollpos();scrollpage.wait_for_timeout(300);assert scrollpos()==stopped
 assert not errors,errors
 print('PASS long nested scrollport: List/Grid edge scrolling, delivered wheel, live target, rejected move, and outside cancellation')
 # Pagination: retain the original drag handle as a new page is appended, then
 # drop onto a folder that was not even mounted when the drag began.
 scrollpage=browser.new_page(viewport={'width':1400,'height':850});scrollpage.set_default_timeout(6000)
 scrollpage.on('pageerror',lambda e:errors.append(str(e)))
 scrollpage.set_content(HTML);scrollpage.evaluate(SETUP.replace('rowsPerPage:100','rowsPerPage:50'),long_items)
 scrollpage.add_style_tag(path=str(ROOT/'dist/manager.css'))
 scrollpage.add_style_tag(content='body { margin:0; overflow:hidden; } main {height:700px; margin:30px 0; overflow-y:auto; }')
 scrollpage.add_script_tag(content=source);scrollpage.wait_for_selector('tr[data-item-id="libdir_long_000"]')
 scrollpage.evaluate('window.__emit("gptlm:auth-ready",{});window.__emit("gptlm:favorites-snapshot",{ids:["libfile_long"]})')
 scrollpage.wait_for_selector('tr[data-item-id="libfile_long"]');scrollpage.wait_for_timeout(200)
 assert scrollpage.locator('tr[data-item-id="libdir_long_064"]').count()==0
 begin_long_drag('tr')
 scrollpage.evaluate("window.__dragOrigin=document.querySelector('tr[data-item-id=libfile_long] [data-gptlm-drag-file]');const el=document.querySelector('main');el.scrollTop=el.scrollHeight-1000")
 hold_edge(715)
 scrollpage.wait_for_selector('tr[data-item-id="libdir_long_064"]',state='attached')
 assert scrollpage.evaluate('window.__dragOrigin.isConnected')
 destination=scrollpage.locator('tr[data-item-id="libdir_long_064"]')
 destination.evaluate("el=>el.scrollIntoView({block:'center'})")
 b=destination.bounding_box();move_to(500,b['y']+b['height']/2)
 scrollpage.mouse.up();scrollpage.wait_for_function('window.__moves.length===1')
 assert scrollpage.evaluate('window.__moves[0].directoryId')=='libdir_long_064'
 assert not errors,errors
 print('PASS pagination appends new destinations during a drag without replacing the source')
 browser.close()
