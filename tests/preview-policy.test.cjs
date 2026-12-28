const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const content = fs.readFileSync('src/content.ts', 'utf8');
function extract(name) {
  const start = content.indexOf(`  function ${name}(`);
  assert.notEqual(start, -1, `${name} exists`);
  let depth = 0;
  const open = content.indexOf('{', start);
  for (let pos = open; pos < content.length; pos++) {
    if (content[pos] === '{') depth++;
    if (content[pos] === '}' && --depth === 0) return content.slice(start, pos + 1);
  }
  throw new Error(`Unbalanced ${name}`);
}
function previewHarness(origin = 'https://chatgpt.com') {
  const state = {previews: new Map(), thumbnailFailures: new Map()};
  const sandbox = {URL, location:{origin}, state, matchesFilter:(item, type) => type === 'images' &&
    (item.libraryFileCategory === 'image' || item.mimeType?.startsWith('image/') ||
     /\.(png|jpe?g|webp|gif)$/i.test(item.name)), nativeGridThumbnail:() => ''};
  vm.runInNewContext(`${extract('safeThumbnailUrl')}\n${extract('previewFor')}\nthis.safeThumbnailUrl = safeThumbnailUrl; this.previewFor = previewFor;`,sandbox);
  return sandbox;
}

test('advanced preview policy rejects blob, data and non-HTTPS URLs', () => {
  const h = previewHarness();
  assert.equal(h.safeThumbnailUrl('blob:https://chatgpt.com/1234'),'');
  assert.equal(h.safeThumbnailUrl('blob:https://other.example/1234'),'');
  assert.equal(h.safeThumbnailUrl('data:image/png;base64,iVBORw0KGgo='),'');
  assert.equal(h.safeThumbnailUrl('javascript:alert(1)'),'');
  assert.equal(h.safeThumbnailUrl('https://img.example/a.png'),'https://img.example/a.png');
});

test('image previews come from shared memory for MIME-less category and extension records', () => {
  const h = previewHarness();
  const category = {id:'libfile_2',kind:'file',name:'imagefile',mimeType:'',libraryFileCategory:'image',previewUrl:''};
  const extension = {id:'libfile_3',kind:'file',name:'diagram.PNG',mimeType:'',previewUrl:''};
  h.state.previews.set(category.id, 'https://img.example/category.png');
  h.state.previews.set(extension.id, 'https://img.example/extension.png');
  assert.equal(h.previewFor(category), 'https://img.example/category.png');
  assert.equal(h.previewFor(extension), 'https://img.example/extension.png');
});

test('a known failed signed image is never reintroduced from stale native data', () => {
  const h = previewHarness();
  const item = {id:'libfile_3',kind:'file',name:'diagram.png',mimeType:'image/png',previewUrl:'https://img.example/expired.png'};
  // Both production onerror handlers clear the stale URL before scheduling hydration.
  h.state.previews.delete(item.id); item.previewUrl = ""; h.state.thumbnailFailures.set(item.id, Date.now());
  assert.equal(h.previewFor(item),'');
  h.state.previews.set(item.id,'https://img.example/renewed.png');
  assert.equal(h.previewFor(item),'https://img.example/renewed.png');
});

test('non-image files do not receive an image preview from similarly named records', () => {
  const h = previewHarness();
  const item = {id:'libfile_4',kind:'file',name:'report.txt',mimeType:'text/plain',previewUrl:'https://img.example/other.png'};
  assert.equal(h.previewFor(item),'');
});
