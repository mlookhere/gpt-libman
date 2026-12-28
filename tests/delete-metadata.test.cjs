const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript');

const source = fs.readFileSync('src/page-hook.ts', 'utf8');
const tree = ts.createSourceFile('page-hook.ts', source, ts.ScriptTarget.ES2022, true);
function sourceOf(name) {
  let found;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.ok(found, `Missing function ${name}`);
  return source.slice(found.getStart(tree), found.end);
}
function fixture(pages, root = []) {
  let calls = 0;
  const context = {
    Map, Set, URL, Array, pageAccountId: 'a', deleteCancelled: false, activeLibraryDeleteId: undefined,
    deleteControllers: new Map(), AbortController, setTimeout, clearTimeout, post:()=>{},
    document: {documentElement:{dataset:{themeAccountId:'a'}}},
    lastNodesRequest: {url:'https://chatgpt.com/backend-api/files/library/nodes',headers:[['authorization','fixture']]},
    nodesTemplate:()=>({url:"https://chatgpt.com/backend-api/files/library/nodes",headers:[["authorization","fixture"]]}),
    knownRootDirectoryIds:new Set(root),
    isLibraryDirectoryId: id=>typeof id==='string' && /^libdir_[a-z0-9_-]+$/i.test(id),
    tr: ()=> 'missing file metadata',
    buildListRequest: ()=>({url:'https://chatgpt.com/backend-api/files/library/nodes',init:{headers:[]}}),
    originalFetch: async(url)=>{
      calls++;
      const parent = new URL(url).searchParams.get('parent_directory_id') || '';
      return {ok:true,json:async()=>pages[parent] || {items:[]}};
    },
    findNodeArray: d=>d.items,
    findNextCursor: d=>d.next_cursor||'',
    normalizeNode: row=> ({...row,kind:row.kind||'file',
      parentDirectoryKnown:Object.prototype.hasOwnProperty.call(row,'parentDirectoryId')})
  };
  const impl = vm.runInNewContext([sourceOf('isDeleteMetadataComplete'),sourceOf('observeRootDirectories'),sourceOf('hydrateDeleteMetadata'),
    '({isDeleteMetadataComplete,hydrateDeleteMetadata})'].join('\n'),context);
  return {...impl,calls:()=>calls};
}
const item={id:'libfile_good',remoteToken:'libfile_good',name:'report.pdf',kind:'file'};
test('compact file becomes deletable with exact record ID and resolved metadata',async()=>{
  const f=fixture({'':{items:[{id:'libfile_good',name:'report.pdf',fileId:'file_good',parentDirectoryId:'libdir_projects'}]}});
  const got=await f.hydrateDeleteMetadata([item]);
  assert.equal(got.get(item.id).fileId,'file_good');
  assert.equal(got.get(item.id).parentDirectoryId,'libdir_projects');
  assert.equal(f.calls(),1);
});
test('known folder is queried directly and supplies missing parent only when folder scope identifies it',async()=>{
  const f=fixture({libdir_projects:{items:[{id:'libfile_good',name:'report.pdf',fileId:'file_good'}]}});
  const got=await f.hydrateDeleteMetadata([{...item,parentDirectoryId:'libdir_projects'}]);
  assert.equal(got.get(item.id).parentDirectoryId,'libdir_projects');
  assert.equal(f.calls(),1);
});
test('root can be resolved from an explicit null parent only with one server-observed root',async()=>{
  const f=fixture({'':{items:[{id:'libfile_good',name:'report.pdf',fileId:'file_good',parentDirectoryId:''}]}},['libdir_root']);
  const got=await f.hydrateDeleteMetadata([item]);
  assert.equal(got.get(item.id).parentDirectoryId,'libdir_root');
});
test('never fabricates an ID, parent or accepted deletion when file metadata cannot be recovered',async()=>{
  const f=fixture({'':{items:[{id:'libfile_good',name:'report.pdf',fileId:'file_good'}]}});
  const got=await f.hydrateDeleteMetadata([item]);
  assert.equal(got.has(item.id),false);
});
test('never replaces a conflicting backing file identifier',async()=>{
  const f=fixture({'':{items:[{id:'libfile_good',name:'report.pdf',fileId:'file_other',parentDirectoryId:'libdir_projects'}]}});
  const got=await f.hydrateDeleteMetadata([{...item,fileId:'file_expected'}]);
  assert.equal(got.has(item.id),false);
});

test('complete but stale metadata is not used when record is missing from fresh listing',async()=>{
 const f=fixture({libdir_projects:{items:[]},'':{items:[]}});
 const got=await f.hydrateDeleteMetadata([{...item,fileId:'file_good',parentDirectoryId:'libdir_projects'}]);
 assert.equal(got.has(item.id),false);assert.equal(f.calls(),2);
});
test('scope mismatch cannot invent a folder or substitute a different file',async()=>{
 const f=fixture({libdir_projects:{items:[{id:'libfile_good',fileId:'file_good',name:'report.pdf'},{id:'libfile_other',fileId:'file_other',name:'other.pdf',parentDirectoryId:'libdir_else'}]},'':{items:[]}});
 const got=await f.hydrateDeleteMetadata([{...item,fileId:'file_good',parentDirectoryId:'libdir_projects'}]);
 assert.equal(got.has(item.id),false);
});
