const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const content = fs.readFileSync('src/content.ts', 'utf8');

function extract(name) {
  const start = content.indexOf(`  function ${name}(`);
  assert.notEqual(start, -1, `${name} exists`);
  const open = content.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < content.length; i++) {
    if (content[i] === '{') depth++;
    else if (content[i] === '}' && --depth === 0) return content.slice(start, i + 1);
  }
  throw new Error(`Unbalanced ${name}`);
}

function harness(remote = [], local = [], hidden = []) {
  const sent = [];
  const state = {
    mode: 'library', accountId: 'acct-test', remoteStars: new Set(remote),
    stars: new Set(local), locallyUnstarred: new Set(hidden),
    remoteFavoriteIds: new Map(remote.map((id) => [id, `fav_${id}`])),
    favoriteConfirmations: new Map(), favoritePending: new Map(), favoriteSnapshotLoaded: true, favoriteCheckedAt: new Map()
  };
  const sandbox = {state, t: key => key, crypto: {randomUUID: () => `request_${sent.length}`},
    currentAccountId: () => 'acct-test', postToPage: (type, payload) => sent.push({type, payload}),
    renderTable: () => {}, toast: () => { throw new Error('Unexpected toast'); }, escapeAttr: (s) => s};
  vm.runInNewContext(`${extract('isStarred')}\n${extract('favoriteKnown')}\n${extract('starMarkup')}\n${extract('toggleStar')}\nthis.isStarred=isStarred;this.starMarkup=starMarkup;this.toggleStar=toggleStar;`,sandbox);
  return {state,sent,...sandbox};
}
const item = {id:'libfile_one',kind:'file',name:'Example.png'};

test('legacy browser-only star never masquerades as native favorite', () => {
  const h = harness([], [item.id]);
  assert.equal(h.isStarred(item), false);
  assert.match(h.starMarkup(item), /aria-pressed="false"/);
  assert.match(h.starMarkup(item), /starButton/);
  h.toggleStar(item);
  assert.equal(h.sent.length,1);
  assert.equal(h.sent[0].type,'gptlm:set-favorite');
  assert.equal(h.sent[0].payload.favorite,true);
  assert.equal(h.state.stars.has(item.id),true); // A legacy fixture flag cannot change native state.
});

test('legacy locally hidden setting cannot conceal a real ChatGPT favorite', () => {
  const h = harness([item.id], [], [item.id]);
  assert.equal(h.isStarred(item), true);
  assert.match(h.starMarkup(item), /aria-pressed="true"/);
  assert.match(h.starMarkup(item), /unstarButton/);
  h.toggleStar(item);
  assert.equal(h.sent.length,1);
  assert.equal(h.sent[0].payload.favorite,false);
  assert.equal(h.sent[0].payload.favoriteId,'fav_libfile_one');
});

test('pending favorite action blocks a second conflicting toggle until confirmation', () => {
  const h = harness();
  h.toggleStar(item);
  h.toggleStar(item);
  assert.equal(h.sent.length,1);
  assert.equal(h.state.favoritePending.get(item.id).favorite,true);
});

test('unknown native favorite status blocks a speculative mutation', () => {
  const h = harness(); h.state.favoriteSnapshotLoaded = false;
  assert.match(h.starMarkup(item), /disabled/);
  h.toggleStar(item); assert.equal(h.sent.length, 0);
});
