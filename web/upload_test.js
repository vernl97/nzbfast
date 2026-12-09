// Upload helpers + sound-card labels (`node web/upload_test.js`).
//
// The dashboard modules import each other and touch the DOM at load, so
// requiring upload.js in Node is not an option. The helpers below are
// lifted out of the shipped source the way charts_render_test.js does it:
// the pure ones are evaluated in a tiny scope, and the sound-label map is
// evaluated with a recording t() so the module-load-vs-render-time
// contract can be asserted without a browser.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, 'assets/dashboard/upload.js'), 'utf8');

function lift(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name);
  const i = src.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

// ---- exports stay put ---------------------------------------------------
for (const sig of [
  'export function adDestPath(', 'export function adJoin(',
  'export function isNzblnk(', 'export function isHttpUrl(',
  'export function renderSndEvents(', 'export const SND=',
]) {
  assert(SRC.includes(sig), 'upload.js no longer exports ' + sig);
}

// ---- pure predicates ----------------------------------------------------
const preds = new Function(
  lift(SRC, 'isNzblnk') + '\n' + lift(SRC, 'isHttpUrl') + '\n' +
  'return {isNzblnk, isHttpUrl};')();

for (const s of ['nzblnk:?h=abc', '  nzblnk:?h=abc', '<nzblnk:?h=abc', '"nzblnk:?h=abc', "'nzblnk:?h=abc"]) {
  assert.strictEqual(preds.isNzblnk(s), true, 'isNzblnk accepts ' + JSON.stringify(s));
}
for (const s of ['', 'http://example.test/x.nzb', 'NZBLNK is a scheme']) {
  assert.strictEqual(preds.isNzblnk(s), false, 'isNzblnk rejects ' + JSON.stringify(s));
}
assert.strictEqual(preds.isNzblnk(undefined), false, 'isNzblnk tolerates undefined');

for (const s of ['https://example.test/a.nzb', ' http://example.test', 'HTTPS://EXAMPLE.TEST']) {
  assert.strictEqual(preds.isHttpUrl(s), true, 'isHttpUrl accepts ' + JSON.stringify(s));
}
for (const s of ['', 'ftp://example.test/a', 'nzblnk:?h=abc', 'example.test/a']) {
  assert.strictEqual(preds.isHttpUrl(s), false, 'isHttpUrl rejects ' + JSON.stringify(s));
}
assert.strictEqual(preds.isHttpUrl(undefined), false, 'isHttpUrl tolerates undefined');

// ---- destination resolution --------------------------------------------
const dest = new Function(
  'let adCfg=null;\n' +
  lift(SRC, 'adJoin') + '\n' + lift(SRC, 'adDestPath') + '\n' +
  'return {setCfg:v=>{adCfg=v}, adDestPath, adJoin};')();

assert.strictEqual(dest.adJoin('/done', 'tv'), '/done/tv', 'POSIX join');
assert.strictEqual(dest.adJoin('/done/', 'tv'), '/done/tv', 'POSIX join keeps one separator');
assert.strictEqual(dest.adJoin('C:\\done', 'tv'), 'C:\\done\\tv', 'Windows join keeps backslashes');
assert.strictEqual(dest.adJoin('C:\\done\\', 'tv'), 'C:\\done\\tv', 'Windows join keeps one separator');
assert.strictEqual(dest.adJoin('C:\\mixed/dir', 'tv'), 'C:\\mixed/dir/tv', 'mixed path uses a slash');

const cfg = {
  dests: new Map([['tv', 'D:\\TV']]),
  move: '/done',
  out: '/incoming',
};
dest.setCfg(cfg);
assert.strictEqual(dest.adDestPath('tv'), 'D:\\TV', 'per-category override wins');
assert.strictEqual(dest.adDestPath('movies'), '/done/movies', 'category joins move root');
assert.strictEqual(dest.adDestPath(''), '/done', 'no category returns move root');
dest.setCfg({ dests: new Map(), move: '', out: '/incoming' });
assert.strictEqual(dest.adDestPath('movies'), '/incoming/movies', 'category joins output root');
assert.strictEqual(dest.adDestPath(''), '/incoming', 'no category returns output root');
dest.setCfg(null);
assert.strictEqual(dest.adDestPath('movies'), '', 'no config renders nothing');

// ---- sound card: literal keys, translated at render time ----------------
const sndStart = SRC.indexOf('export const SND={');
const sndEnd = SRC.indexOf('\n};', sndStart);
assert(sndStart >= 0 && sndEnd > sndStart, 'SND registry found');
const sndKeys = [...SRC.slice(sndStart, sndEnd).matchAll(/^\s{2}(\w+):\s*\{/gm)].map(m => m[1]);
assert(sndKeys.length >= 10, 'SND registry exposes its event keys');

const mapStart = SRC.indexOf('const SND_EV_LABEL={');
assert(mapStart >= 0, 'SND_EV_LABEL map found');
const mapEnd = SRC.indexOf('\n};', mapStart);
assert(mapEnd > mapStart, 'SND_EV_LABEL map is closed');
const mapSrc = SRC.slice(mapStart, mapEnd + 3);

let calls = 0;
const fakeT = (k, en) => { calls++; return 'T:' + k + '|' + en; };
const labels = new Function('t', mapSrc + '\nreturn SND_EV_LABEL;')(fakeT);

assert.strictEqual(calls, 0, 'SND_EV_LABEL must not call t() at module load');
assert.deepStrictEqual(Object.keys(labels).sort(), [...sndKeys].sort(),
  'every SND event has a label entry');

for (const k of sndKeys) {
  assert.strictEqual(typeof labels[k], 'function', 'label for ' + k + ' is callable');
}
for (const k of sndKeys) {
  const before = calls;
  const out = labels[k]();
  assert.strictEqual(calls, before + 1, 'label for ' + k + ' calls t() when rendered');
  assert(out.startsWith('T:snd.ev.' + k + '|'), 'label for ' + k + ' uses its literal key');
  assert(out.length > ('T:snd.ev.' + k + '|').length, 'label for ' + k + ' carries English fallback');
}

assert(!/'snd\.ev\.'\+/.test(SRC), 'no concatenated snd.ev translation keys remain');
assert(/SND_EV_LABEL\[k\]\s*\?/.test(SRC), 'renderSndEvents reads the label map');

console.log('upload_test: ok');
