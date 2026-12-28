const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const content = fs.readFileSync('src/content.ts', 'utf8');
const hook = fs.readFileSync('src/page-hook.ts', 'utf8');
const manifest = JSON.parse(fs.readFileSync('public/manifest.json','utf8'));
function extract(name) {
  const match = new RegExp(`  function ${name}\\(`).exec(content);
  assert.ok(match, `${name} exists`);
  let i = content.indexOf('{', match.index), balance = 0;
  for (let j = i; j < content.length; j += 1) {
    if (content[j] === '{') balance += 1;
    if (content[j] === '}') balance -= 1;
    if (!balance) return content.slice(match.index, j + 1);
  }
  throw new Error('Missing closure ' + name);
}
const state = {
 mode:'library', source:'all', filters:new Set(), query:'', folderId:'', showFolders:true,
 sortKey:'modified', sortDir:'desc', stars:new Set(), remoteStars:new Set(),
 folderResults:new Map(), pendingMoves:new Map(),
 libraryNodes: [
  {id:'libdir_1',kind:'folder',name:'Work',parentDirectoryId:''},
  {id:'libdir_2',kind:'folder',name:'Nested',parentDirectoryId:'libdir_1'},
  {id:'libfile_1',kind:'file',name:'Diagram.png',extension:'png',parentDirectoryId:'libdir_2',sourceType:'generated',modified:'2026-09-26'},
  {id:'libfile_2',kind:'file',name:'Report.pdf',extension:'pdf',parentDirectoryId:'',sourceType:'uploaded',modified:'2026-09-27'},
  {id:'libfile_3',kind:'file',name:'Unknown.zip',extension:'zip',parentDirectoryId:'',sourceType:'unknown',modified:'2026-09-25'}
 ]
};
const sandbox = {state, UI_LOCALE:'en', EXT:{pdfs:new Set(['pdf']),images:new Set(['png'])}, dateValue: s=>Date.parse(s)||0,
  libraryRootId:()=>'', isStarred: i=>state.stars.has(i.id) || state.remoteStars.has(i.id),
  matchesFilter: (i, filter) => filter==='all'||filter==='images'&&i.extension==='png'||filter==='pdfs'&&i.extension==='pdf'||filter==='zips'&&i.extension==='zip'};
sandbox.spaceItems = () => state.libraryNodes;
sandbox.folderDisplayable = () => true;
sandbox.providerVisibilityPredicate = () => () => true;
sandbox.matchesActiveFilters = i => state.filters.size===0 || [...state.filters].some(filter=>sandbox.matchesFilter(i,filter));
vm.runInNewContext(`${extract('compareItems')}\n${extract('visibleItems')}\nthis.visibleItems=visibleItems;`,sandbox);
const names=()=>Array.from(sandbox.visibleItems(), v=>v.name);
test('single unfiltered explorer shows files and actual directories',()=>{
 assert.deepEqual(names().slice().sort(),['Diagram.png','Nested','Report.pdf','Unknown.zip','Work']);
});
test('type filters combine with OR semantics and toggle independently',()=>{
 state.filters.add('images');state.filters.add('zips');
 assert.deepEqual(names().filter(name=>name.includes('.')).slice().sort(),['Diagram.png','Unknown.zip']);
 state.filters.delete('images');assert.deepEqual(names().filter(name=>name.includes('.')),['Unknown.zip']);
 state.filters.clear();assert.deepEqual(names().filter(name=>name.includes('.')).slice().sort(),['Diagram.png','Report.pdf','Unknown.zip']);
});
test('source filters never guess unknown file membership',()=>{
 state.source='uploaded';assert.deepEqual(names().slice().sort(),['Nested','Report.pdf','Work']);
 state.source='generated';assert.deepEqual(names().slice().sort(),['Diagram.png','Nested','Work']);
 state.source='all';
});
test('folder selection uses server parent ids, not filename heuristics',()=>{
 state.folderId='libdir_2';assert.deepEqual(names(),['Diagram.png']);
 state.folderId='__root__';assert.deepEqual(names().slice().sort(),['Report.pdf','Unknown.zip','Work']);
 state.folderId='';
});
test('stars sort first regardless of descending dates and reverse name',()=>{
 state.stars.add('libfile_3');assert.equal(names()[0],'Unknown.zip');
 state.sortKey='name';state.sortDir='asc';assert.equal(names()[0],'Unknown.zip');
 state.remoteStars.add('libfile_1');assert.deepEqual(names().slice(0,2),['Diagram.png','Unknown.zip']);
});
test('grid/list use same source selector and contain no native view fallback',()=>{
 assert.match(content, /renderCardGrid\(pageRows, folderNames, folderTotals, appendFrom\)/);
 assert.match(content, /grid\.hidden = !gridActive/);
 assert.match(content, /table\.hidden = !listActive/);
 assert.match(content, /for \(const item of listActive \? pageRows.slice\(appendFrom\) : \[\]\)/);
 assert.match(content, /if \(gridActive\) renderCardGrid\(pageRows, folderNames, folderTotals, appendFrom\)/);
 assert.doesNotMatch(content,/renderLibraryTabs\(\)/);
 assert.match(content, /state\.nativeView = false;/);
 assert.equal(manifest.version, JSON.parse(fs.readFileSync('package.json','utf8')).version.replace(/\.0$/, ''));
});
test('source cursor request strips native filters and signed thumbnails never persist',()=>{
 assert.match(hook,/url\.searchParams\.delete\("source"\)/);
 assert.match(hook,/url\.searchParams\.delete\("parent_directory_id"\)/);
 assert.match(hook,/url\.searchParams\.set\("source", source\)/);
 assert.match(fs.readFileSync('src/background.ts','utf8'),/previewUrl: ""/);
});

test('account partitioning prevents metadata appearing across signed-in workspaces', () => {
  const store = fs.readFileSync('src/store.ts','utf8');
  const background = fs.readFileSync('src/background.ts','utf8');
  assert.match(store, /gpt-library-manager-scoped-v1/);
  assert.match(store, /getAll\(keys\(accountId\)\)/);
  assert.match(store, /store\.delete\(`\$\{prefix\}\$\{id\}`\)/);
  assert.match(store, /store\.put\(\{ \.\.\.item, key: `\$\{prefix\}\$\{item\.id\}`/);
  assert.match(background, /getItems\(accountId\)/);
  assert.match(background, /clearIndex\(accountId\)/);
});

test('folder-list responses and transient native image thumbnail route are handled', () => {
  const css = fs.readFileSync('public/manager.css','utf8');
  assert.match(hook, /isDirectoryListingUrl\(url\)/);
  assert.match(hook, /backend-api\/files\/library\/files\/\$\{encodeURIComponent\(id\)\}\/thumbnail/);
  assert.match(hook, /data\?\.thumbnail_url/);
  assert.match(content, /sourceComplete: false/);
  assert.match(css, /\[data-view="grid"\] \.gptlm-table/);
  assert.match(css, /\[data-view="list"\] #gptlm-card-grid/);
});

test('image classification uses the native MIME and Library category when extension is absent', () => {
  const imageFilter = vm.runInNewContext(`${extract('isImageFile')}\n${extract('matchesFilter')}\n({isImageFile, matchesFilter});`, {
    EXT:{images:new Set(['png','jpeg']),documents:new Set(['md']),audio:new Set([])},
  });
  const byMime={kind:'file',extension:'',mimeType:'image/png',libraryFileCategory:''};
  const byCategory={kind:'file',extension:'',mimeType:'application/octet-stream',libraryFileCategory:'image'};
  const other={kind:'file',extension:'',mimeType:'application/octet-stream',libraryFileCategory:''};
  assert.equal(imageFilter.matchesFilter(byMime,'images'),true);
  assert.equal(imageFilter.matchesFilter(byCategory,'images'),true);
  assert.equal(imageFilter.matchesFilter(byMime,'other'),false);
  assert.equal(imageFilter.matchesFilter(byCategory,'other'),false);
  assert.equal(imageFilter.matchesFilter(other,'images'),false);
  assert.equal(imageFilter.matchesFilter(other,'other'),true);
  assert.equal(imageFilter.matchesFilter({kind:'folder',extension:'png'},'images'),false);
});
