const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const typescript = (() => {
  try { return require('typescript'); }
  catch { return require(path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'typescript')); }
})();
const source = fs.readFileSync(path.join(__dirname, '../src/folder-totals.ts'), 'utf8');
const compiled = typescript.transpileModule(source, { compilerOptions: { module: typescript.ModuleKind.CommonJS, target: typescript.ScriptTarget.ES2022 } }).outputText;
const moduleObj = { exports: {} };
vm.runInNewContext(compiled, { exports: moduleObj.exports, module: moduleObj, Map, Set, Number }, { filename: 'folder-totals.js' });
const { calculateFolderTotals } = moduleObj.exports;

const folder = (id, parentDirectoryId = '') => ({ id, kind: 'folder', parentDirectoryId });
const file = (id, parentDirectoryId, sizeBytes) => ({ id, kind: 'file', parentDirectoryId, sizeBytes });
const scans = (...pairs) => new Map(pairs.map(([id, ids]) => [id, new Set(ids)]));

test('recursive totals include direct files and all descendant files without double counting', () => {
  const nodes = [folder('root'), folder('a','root'), folder('b','a'), folder('c','b'),
    file('f1','a',1024), file('f2','b',2048), file('f3','c',3072), folder('sibling','root'),file('f4','sibling',512)];
  const results = calculateFolderTotals(nodes, scans(['root',['a','sibling']], ['a',['b','f1']], ['b',['c','f2']], ['c',['f3']], ['sibling',['f4']]));
  assert.equal(results.get('a').bytes, 6144);
  assert.equal(results.get('b').bytes, 5120);
  assert.equal(results.get('c').bytes, 3072);
  assert.equal(results.get('root').bytes, 6656);
  assert.equal(results.get('a').complete, true);
  assert.equal(results.get('a').files, 3);
});

test('verified empty folders show a complete zero, while unscanned folders are incomplete', () => {
  const nodes = [folder('empty'), folder('unknown')];
  const totals = calculateFolderTotals(nodes, scans(['empty', []]));
  assert.deepEqual({ ...totals.get('empty') }, { bytes: 0, complete: true, files: 0 });
  assert.equal(totals.get('unknown').complete, false);
  assert.equal(totals.get('unknown').bytes, 0);
});

test('missing sizes or unscanned nested folders keep parent sizes provisional', () => {
  const nodes = [folder('a'), folder('b','a'), file('sized','a',100), file('unknown','b',null)];
  const totals = calculateFolderTotals(nodes, scans(['a',['b','sized']], ['b',['unknown']]));
  assert.equal(totals.get('a').bytes, 100);
  assert.equal(totals.get('a').complete, false);
  assert.equal(totals.get('b').complete, false);
  const partial = calculateFolderTotals(nodes, scans(['a',['b','sized']]));
  assert.equal(partial.get('a').bytes, 100);
  assert.equal(partial.get('a').complete, false);
});

test('stale records absent from verified listings and trashed records are not counted', () => {
  const records = [folder('a'), folder('b','a'), file('kept','a',20), file('stale','a',500),
    { ...file('trashed','a',800), trashedAt:'2026-01-01' }, file('child','b',10)];
  const totals = calculateFolderTotals(records, scans(['a',['b','kept']], ['b',['child']]));
  assert.equal(totals.get('a').bytes, 30);
  assert.equal(totals.get('a').complete, true);
});

test('disconnected-provider records are excluded without hiding normal folders', () => {
  const nodes = [folder('a'), folder('drive','a'), folder('normal','a'), file('drivefile','drive',1000),file('normalfile','normal',12)];
  const totals = calculateFolderTotals(nodes, scans(['a',['drive','normal']],['drive',['drivefile']],['normal',['normalfile']]),
    item => item.id !== 'drive' && item.id !== 'drivefile');
  assert.equal(totals.get('a').bytes, 12);
  assert.equal(totals.has('drive'), false);
});

test('malformed parent cycles terminate and are not reported as complete', () => {
  const nodes = [folder('a','b'), folder('b','a'), file('f1','a',42)];
  const totals = calculateFolderTotals(nodes, scans(['a',['b','f1']],['b',['a']]));
  assert.equal(totals.get('a').complete, false);
  assert.equal(totals.get('b').complete, false);
});
