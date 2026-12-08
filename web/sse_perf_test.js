// Frontend performance gate (`node web/sse_perf_test.js`).
//
// Pins the boot/stream costs that are invisible until they are not:
//   - css() caches getComputedStyle lookups per token, and a palette
//     refresh (or an explicit clear) invalidates them;
//   - the SSE client normalises CR/CRLF per CHUNK, never by re-scanning
//     the whole buffer (quadratic on a long-lived stream), including a
//     CRLF split across two chunks;
//   - 401/403 and early-EoF closes back off 2s → 4s → … 60s instead of
//     retrying on the poll's 1 Hz cadence, and a valid frame resets it;
//   - non-English boot starts /i18n/ before the one startup pass, so it
//     no longer fires the same API burst twice.
//
// Modules import each other and touch the DOM at load, so (like
// charts_render_test.js and visfit_test.js) the functions are lifted out
// of the source and run in small sandboxes.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WEB = __dirname;
const read = (p) => fs.readFileSync(path.join(WEB, p), 'utf8');
const coreSrc = read('assets/dashboard/core.js');
const chartsSrc = read('assets/dashboard/charts.js');
const bootSrc = read('assets/dashboard/boot.js');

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

// ---- css(): one getComputedStyle read per token, until cleared --------
{
  const tokens = new Map([
    ['--id0', '#000000'],
    ['--id1', '#010101'],
  ]);
  let reads = 0;
  const documentMock = { documentElement: {} };
  const getComputedStyleMock = () => ({
    getPropertyValue: (name) => {
      reads++;
      return '  ' + (tokens.get(name) || '') + '\t';
    },
  });
  const PC = ['x0', 'x1', 'x2', 'x3', 'x4', 'x5'];
  const sb = new Function(
    'document',
    'getComputedStyle',
    'PC',
    [
      'const _cssCache = new Map();',
      lift(coreSrc, 'clearCssCache'),
      lift(coreSrc, 'css'),
      lift(coreSrc, 'paletteNow'),
      lift(coreSrc, 'refreshPalette'),
      'return { css, clearCssCache, refreshPalette, PC };',
    ].join('\n')
  )(documentMock, getComputedStyleMock, PC);

  assert.strictEqual(sb.css('--id0'), '#000000', 'css: trims the token value');
  assert.strictEqual(reads, 1, 'css: first read hits getComputedStyle');
  assert.strictEqual(sb.css('--id0'), '#000000');
  assert.strictEqual(reads, 1, 'css: the second read is a cache hit');

  sb.css('--id1');
  assert.strictEqual(reads, 2, 'css: caches per token, not globally');

  sb.clearCssCache();
  sb.css('--id0');
  assert.strictEqual(reads, 3, 'clearCssCache: forces a fresh read');

  // A palette change moves the token values, not the key: only clearing
  // the cache from refreshPalette can make the new colour visible.
  tokens.set('--id0', '#abcdef');
  assert.strictEqual(sb.css('--id0'), '#000000', 'css: still serves the old cached value');
  sb.refreshPalette();
  assert.strictEqual(sb.css('--id0'), '#abcdef',
    'refreshPalette: invalidates the css() cache');
  assert.deepStrictEqual(sb.PC, ['#abcdef', '#010101', '', '', '', ''],
    'refreshPalette: still refreshes the identity palette in place');
}

// The lifted function must not throw in the sandbox charts_render_test.js
// builds, which has no _cssCache in scope, and a DOM-less run is empty.
{
  const bare = new Function(
    lift(coreSrc, 'css') + '\nreturn css;'
  )();
  assert.strictEqual(bare('--id0'), '', 'css: no DOM reads as empty, not a throw');
  assert.doesNotThrow(() => bare('--id0'), 'css: sandbox without _cssCache is safe');
}

// ---- SSE chunk normalisation (per chunk, CRLF across the seam) --------
const sseAppend = new Function(
  lift(chartsSrc, 'sseAppend') + '\nreturn sseAppend;'
)();

{
  assert.strictEqual(
    sseAppend('', 'data: {"a":1}\r\n\r\n'),
    'data: {"a":1}\n\n',
    'sseAppend: normalises complete CRLF line endings'
  );
  // The CR and its LF arrive in different chunks: the pair must become
  // ONE line break, not two.
  assert.strictEqual(
    sseAppend('data: {"a":1}\r', '\n\r\n'),
    'data: {"a":1}\n\n',
    'sseAppend: joins a CR/LF pair split across chunks'
  );
  // A frame split mid-payload, with the CRLF seam in the last chunk.
  let buf = '';
  buf = sseAppend(buf, 'data: {"a":');
  buf = sseAppend(buf, '1}\r');
  buf = sseAppend(buf, '\n\r\n');
  assert.strictEqual(buf, 'data: {"a":1}\n\n',
    'sseAppend: buffers a partial frame across chunks');
  assert.strictEqual(
    sseAppend('', 'one\rtwo\r\nthree'),
    'one\ntwo\nthree',
    'sseAppend: lone CR endings are line breaks too'
  );
  assert.strictEqual(sseAppend('', ''), '', 'sseAppend: empty chunk is a no-op');
}

// The stream loop must hand chunks to sseAppend, not re-normalise the
// whole buffer with a concatenation.
{
  const liveSrc = lift(chartsSrc, 'liveStart');
  assert(!/\(\s*buf\s*\+\s*value\s*\)/.test(liveSrc),
    'liveStart: no whole-buffer (buf + value) re-scan');
  assert(/buf\s*=\s*sseAppend\(buf,\s*value\)/.test(liveSrc),
    'liveStart: appends chunks through sseAppend');
  assert(/console\.error\('\[sse\]'/.test(liveSrc),
    'liveStart: frame/render errors are logged, not treated as a dead network');
  assert(/resetLiveBackoff\(\)/.test(liveSrc),
    'liveStart: a parsed frame resets the backoff');
  assert(/Date\.now\(\)-me\.opened\s*<\s*3000/.test(liveSrc),
    'liveStart: an early clean close backs off');
}

// ---- exponential stream backoff ---------------------------------------
const MIN = Number((chartsSrc.match(/LIVE_BACKOFF_MIN\s*=\s*(\d+)/) || [])[1]);
const MAX = Number((chartsSrc.match(/LIVE_BACKOFF_MAX\s*=\s*(\d+)/) || [])[1]);
assert.strictEqual(MIN, 2000, 'LIVE_BACKOFF_MIN is 2 s');
assert.strictEqual(MAX, 60000, 'LIVE_BACKOFF_MAX is 60 s');

const backoff = new Function([
  'let liveBackoffMs = 0, liveRetryAt = 0;',
  'const LIVE_BACKOFF_MIN = ' + MIN + ', LIVE_BACKOFF_MAX = ' + MAX + ';',
  lift(chartsSrc, 'bumpLiveBackoff'),
  lift(chartsSrc, 'resetLiveBackoff'),
  lift(chartsSrc, 'sseRefused'),
  'return { bumpLiveBackoff, resetLiveBackoff, sseRefused,',
  '  ms: () => liveBackoffMs, at: () => liveRetryAt };',
].join('\n'))();

{
  const seen = [];
  for (let i = 0; i < 7; i++) {
    seen.push(backoff.bumpLiveBackoff());
    const at = backoff.at();
    assert(Math.abs(at - Date.now() - backoff.ms()) < 5000,
      'bumpLiveBackoff: arms liveRetryAt by the current backoff');
  }
  assert.deepStrictEqual(seen, [2000, 4000, 8000, 16000, 32000, 60000, 60000],
    'bumpLiveBackoff: doubles from 2 s and caps at 60 s');

  backoff.resetLiveBackoff();
  assert.strictEqual(backoff.ms(), 0, 'resetLiveBackoff: clears the delay');
  assert.strictEqual(backoff.bumpLiveBackoff(), 2000,
    'bumpLiveBackoff: restarts at 2 s after a reset');
}

// 401/403 (logged out, key rotated) must back off too, not tight-loop.
{
  backoff.resetLiveBackoff();
  for (const status of [401, 403, 500]) {
    const refused = backoff.sseRefused({
      ok: false,
      status,
      headers: { get: () => 'text/plain' },
    });
    assert.strictEqual(refused, true, 'sseRefused: HTTP ' + status + ' is refused');
  }
  assert.strictEqual(backoff.ms(), 8000, 'sseRefused: 401/403/500 escalate 2s → 8s');

  const before = backoff.ms();
  const stream = backoff.sseRefused({
    ok: true,
    status: 200,
    headers: { get: () => 'text/event-stream; charset=utf-8' },
  });
  assert.strictEqual(stream, false, 'sseRefused: an event stream is accepted');
  assert.strictEqual(backoff.ms(), before, 'sseRefused: acceptance does not bump');
}

// ---- boot: catalogue first, one startup pass --------------------------
{
  const at = bootSrc.indexOf('export function init_boot()');
  assert(at >= 0, 'boot.js: init_boot exists');
  const body = bootSrc.slice(at);

  assert(/LOCALE==='en'/.test(body), 'boot: English takes the no-fetch path');
  assert(body.indexOf('documentElement.lang=LOCALE') >= 0, 'boot: lang stamped for non-English');
  assert(body.indexOf('documentElement.lang=LOCALE') < body.indexOf("fetch('/i18n/'"),
    'boot: lang/dir stamped before the catalogue fetch starts');

  const fetchAt = body.indexOf("fetch('/i18n/'");
  assert(fetchAt >= 0, 'boot: fetches the locale catalogue');
  assert(fetchAt < body.indexOf('startupPass();', fetchAt),
    'boot: the catalogue fetch starts before the startup pass');
  assert(/Promise\.race\(\[cat, slow\]\)/.test(body),
    'boot: the catalogue is raced against a short timeout');
  assert(/const CATALOGUE_WAIT_MS\s*=\s*500/.test(bootSrc),
    'boot: the race timeout is 500ms');

  const fast = body.slice(body.indexOf('if(d){'));
  assert(fast.indexOf('applyCatalogue(d)') < fast.indexOf('bootShell()'),
    'boot: translations are applied before the shell renders');
  assert(fast.indexOf('applyCatalogue(d)') < fast.indexOf('startupPass();'),
    'boot: translations are applied before the startup pass');
  assert(/cat\.then\(late=>\{ if\(late\) applyCatalogue\(late\); \}\)/.test(body),
    'boot: a late catalogue still applies (without a second startup burst)');

  // Exactly one startup burst in the whole module: the startup calls live
  // in startupPass() and nowhere else.
  for (const call of ['pollIdxStats()', 'loadWatchlist()', 'refreshWatchStatus()',
    'loadBenchHist()', 'refreshUsage()', 'loadSetup()', 'loadSettings()', 'tick()']) {
    const n = (bootSrc.match(new RegExp(call.replace(/[()]/g, '\\$&'), 'g')) || []).length;
    assert.strictEqual(n, 1, 'boot: ' + call + ' is called exactly once');
  }

  assert(/restoreAfterLangChange, 0/.test(bootSrc),
    'boot: restoreAfterLangChange still runs on both paths');
}

console.log('sse_perf_test: ok');
