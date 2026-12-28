const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const hook = fs.readFileSync('src/page-hook.ts', 'utf8');
function extract(name) {
 const start = hook.indexOf(`  function ${name}(`);
 assert.notEqual(start, -1, name);
 let depth=0;
 for (let i=hook.indexOf('{',start); i<hook.length; i++) {
  if (hook[i]==='{') depth++;
  if (hook[i]==='}' && --depth===0) return hook.slice(start,i+1);
 }
 throw new Error(name);
}
const context = {Date, Math, Number};
vm.runInNewContext(['findNodeArray','normalizeNode','unwrap','firstValue','firstString','findString','hash','extensionFromName'].map(extract).join('\n')+'\nthis.read=findNodeArray;this.normalize=normalizeNode;',context);
test('Spaces suggested home_items are read even with empty items; legacy lists still work',()=>{
 const rows=[{key:'fixture',node:{id:'libfile_example',kind:'file',name:'Test.png',file_id:'file_example',parent_directory_id:'libdir_root',thumbnail_url:'https://example.test/image'}}];
 assert.equal(context.read({items:[],home_items:rows}), rows);
 assert.equal(context.normalize(rows[0]).id,'libfile_example');
 assert.equal(context.normalize(rows[0]).previewUrl,'https://example.test/image');
 assert.equal(context.read({items:rows}), rows);
});
test('flat file records use their observed directory_id',()=>{
 const record=context.normalize({id:'libfile_example',file_id:'file_example',file_name:'Test.pdf',directory_id:'libdir_root'});
 assert.equal(record.parentDirectoryId,'libdir_root');assert.equal(record.parentDirectoryKnown,true);
});
test('Pages, slides, sheets and sites do not enter the file mutation path',()=>{
 for(const [id,type] of [['page_example','page'],['page_slides','presentation'],['page_sheets','spreadsheet'],['site_example','site']]) {
  assert.equal(context.normalize({id,kind:'file',file_id:id,name:'Test',library_artifact_type:type}),null);
 }
 assert.equal(context.normalize({id:'libdir_fixture',kind:'directory',name:'Folder'}).kind,'folder');
});

test('Spaces mixed listing responses retain both native collections',()=>{
 const a={id:'libfile_one'},b={node:{id:'page_one'}};
 const rows=context.read({items:[a],home_items:[b]});
 assert.equal(rows.length,2);assert.equal(rows[0],a);assert.equal(rows[1],b);
});

test('file parent directory token is never used as its folder identity',()=>{
 const record=context.normalize({id:'libfile_example',file_id:'file_example',file_name:'Test.pdf',directory_id:'libdir_root',source:'uploaded'});
 assert.equal(record.kind,'file');assert.equal(record.id,'libfile_example');assert.equal(record.sourceType,'uploaded');assert.equal(record.parentDirectoryId,'libdir_root');
});

test('root and folder catalog rows retain their own identities rather than inheriting a file name',()=>{
 const root=context.normalize({id:'libdir_root',name:'Example.zip',parent_directory_id:null,is_root:true});
 assert.equal(root.kind,'folder');assert.equal(root.isRoot,true);assert.equal(root.name,'');
 const folder=context.normalize({id:'folder-uuid-001',name:'Real folder',parent_directory_id:'libdir_root',is_root:false});
 assert.equal(folder.kind,'folder');assert.equal(folder.id,'folder-uuid-001');
 assert.equal(context.normalize({id:'libdir_root',kind:'file',file_id:'file_zip',name:'Example.zip'}),null);
 const file=context.normalize({id:'libfile_zip',file_id:'file_zip',file_name:'Example.zip',directory_id:'libdir_root',is_root_level:true});
 assert.equal(file.kind,'file');assert.equal(file.id,'libfile_zip');assert.equal(file.isRootLevel,true);
});
test('a node parent explicitly set to null is not replaced by a wrapper directory ID',()=>{
 const file=context.normalize({directory_id:'libdir_wrong',node:{id:'libfile_example',kind:'file',name:'Example.zip',file_id:'file_example',parent_directory_id:null}});
 assert.equal(file.parentDirectoryId,'');assert.equal(file.parentDirectoryKnown,true);
});
test('a folder thumbnail or child reference is never adopted as the directory identity',()=>{
 const folder=context.normalize({id:'libdir_real',kind:'directory',name:'Real folder',preview:{id:'libfile_preview',file_id:'file_preview'}});
 assert.equal(folder.id,'libdir_real');assert.equal(folder.kind,'folder');assert.equal(folder.remoteToken,'');assert.equal(folder.fileId,'');
});
