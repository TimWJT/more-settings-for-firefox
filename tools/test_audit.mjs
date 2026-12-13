// Run with node tools/test_audit.mjs. No browser or network required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
const section = (start, end) => {
  const i = source.indexOf(start);
  const j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
};
const match = vm.runInNewContext(section('const siteIndexes', 'const hostOf') + 'onSite');
for (const n of [1, 5, 63, 64, 1000]) {
  const names = Array.from({ length: n }, (_, i) => 'site' + i + '.test');
  for (const list of [names, Object.fromEntries(names.map(s => [s, 'all']))]) {
    assert.equal(match(list, 'site0.test'), true);
    assert.equal(match(list, 'a.b.site' + (n - 1) + '.test'), true);
    assert.equal(match(list, 'othersite0.test'), false);
    assert.equal(match(list, 'site0.test.example'), false);
    assert.equal(match(list, ''), false);
  }
  assert.equal(match(names.slice(1), 'site0.test'), false);
}

const reenabled = vm.runInNewContext(
  section('const validHost =', 'const matchesFor') +
  section('function tcReenabled', 'async function tcAll(') + 'tcReenabled');
const before = { pausedSites: ['a.test', 'b.test'], tabColourOffSites: ['c.test'] };
assert.deepEqual([...reenabled(before, { pausedSites: ['b.test', 'd.test'] })], ['a.test']);
assert.deepEqual([...reenabled(before, { tabColourOffSites: ['c.test', 'd.test'] })], []);
assert.deepEqual([...reenabled(before, { tabColourOffSites: [] })], ['c.test']);

let reads = 0, pending = 0, high = 0;
const injected = [];
const browser = {
  storage: { session: { async get(keys) {
    reads++;
    assert.equal(keys.length, 100);
    return { tc2: { script: true } };
  } } },
  scripting: { async executeScript({ target }) {
    high = Math.max(high, ++pending);
    await new Promise(resolve => setImmediate(resolve));
    pending--;
    if (target.tabId === 3) throw Error('tab closed');
    injected.push(target.tabId);
  } },
};
const ensure = vm.runInNewContext(
  section('const TC_KEY =', 'const tcApplied') +
  section('async function tcEnsureScripts', 'async function tcFromPage') + 'tcEnsureScripts',
  { browser, tcOnFor: url => url !== 'paused' });
await ensure([]);
assert.equal(reads, 0);
await ensure(Array.from({ length: 100 }, (_, id) => ({ id, url: id === 1 ? 'paused' : 'active' })));
assert.equal(reads, 1);
assert.equal(high, 4);
assert.equal(new Set(injected).size, 97);
assert.ok([1, 2, 3].every(id => !injected.includes(id)));
console.log('PASS site matching, list replacement, 100 tabs in one read, bounded injections, closed tab');

// A replaced overlay may still be held by the page. Undo must restore the first value
// even after repeated writes, including when the element has been temporarily detached.
const popups = fs.readFileSync(new URL('../content/popups.js', import.meta.url), 'utf8');
const win = {};
vm.runInNewContext(popups.replace('  boot();', '  window.setStyle = setStyle;'), {
  window: win, addEventListener() {}, clearTimeout,
  browser: { storage: { onChanged: { addListener() {} } } },
});
const styles = new Map([['position', ['fixed', 'important']]]);
const el = { removeAttribute() {}, style: {
  getPropertyValue: key => styles.get(key)?.[0] ?? '',
  getPropertyPriority: key => styles.get(key)?.[1] ?? '',
  setProperty: (key, value, priority) => styles.set(key, [value, priority]),
  removeProperty: key => styles.delete(key),
} };
for (let cycle = 0; cycle < 2; cycle++) {
  win.setStyle(el, 'position', 'static');
  win.setStyle(el, 'position', 'absolute');
  win.setStyle(el, 'filter', 'none');
  win.msfPopups.stop();
  assert.deepEqual([...styles], [['position', ['fixed', 'important']]]);
}
console.log('PASS undo preserves original values and priorities across repeated cycles');
