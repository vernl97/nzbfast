// Unit tests for the watchlist row logic (`node web/watchlist_test.js`).
//
// The dashboard ships as plain ES modules with no build step, so the pure
// helpers are lifted straight out of web/assets/dashboard/watchlist.js and
// exercised with small fakes for the DOM nodes they touch. A copied
// implementation here could drift from the one that ships; lifting it cannot.
//
// Pinned: the kind-driven field visibility (wlKind), the grabbed-slot
// label (slotLabel), the instant-grab and skipped-reason lines
// (instantLine/skipLine), the dead-slot summary (failedParts), the list
// source mode switch (lsrcMode), and the interest label lookup
// (interestLabel).
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/watchlist.js', 'utf8');

function lift(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in watchlist.js');
  let i = page.indexOf('{', at), depth = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) { end = j + 1; break; }
  }
  if (end < 0) throw new Error('unbalanced body for ' + name);
  return page.slice(at, end);
}

function makeT() {
  return (key, dflt, vars) => String(dflt).replace(/\{(\w+)\}/g,
    (m, k) => vars && Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m);
}

const t = makeT();
const tn = (key, n, one, many) => String(n === 1 ? one : many).replace(/\{n\}/g, String(n));

const slotLabel = new Function('return (' + lift('slotLabel') + ')')();
const instantLine = new Function('t', 'return (' + lift('instantLine') + ')')(t);
const skipLine = new Function('t', 'return (' + lift('skipLine') + ')')(t);
const failedParts = new Function('slotLabel', 'tn', 'return (' + lift('failedParts') + ')')(slotLabel, tn);
const interestLabel = new Function('INTEREST_LABELS', 't', 'return (' + lift('interestLabel') + ')')(
  { tv: ['idx.want.tv', 'TV shows'], music: ['idx.want.music', 'Music'] }, t);

let failed = 0;
function eq(got, want, what) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + g + '\n  want ' + w);
}
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}

// ---- slotLabel: one grabbed slot, named the way its post is named.
eq(slotLabel(''), '', 'an empty slot has no label');
eq(slotLabel(null), '', 'a missing slot has no label');
eq(slotLabel('movie'), '', 'a film slot needs no label');
eq(slotLabel('s02e03'), 'S02E03 ', 'an episode slot uppercases with a separator');
eq(slotLabel('S02'), 'S02 ', 'a season pack slot uppercases');
eq(slotLabel('d:20260721'), '2026-07-21 ', 'a daily slot renders its air date');
eq(slotLabel('d:2026072'), 'D:2026072 ', 'a malformed daily slot is left as-is, uppercased');
eq(slotLabel('c:formula-1:formula1:2026:round11 hungary qualifying'),
  'round11 hungary qualifying ', 'a category slot uses its last segment');

// ---- instantLine: only after a grab, with the honest lag when there is one.
eq(instantLine(null), '', 'no status means no instant line');
eq(instantLine({}), '', 'a status without an instant grab is silent');
eq(instantLine({ instant: {} }), '', 'an instant record without a stem is silent');
eq(instantLine({ instant: { stem: 'Show.S01E02', lag: 0 } }),
  ' · ⚡ Show.S01E02, grabbed as it arrived', 'a zero lag reads as arriving in place');
eq(instantLine({ instant: { stem: 'Show.S01E02', lag: 45 } }),
  ' · ⚡ Show.S01E02, 45s after it was posted', 'a small lag is quoted in seconds');
eq(instantLine({ instant: { stem: 'Show.S01E02', lag: 3600 } }),
  ' · ⚡ Show.S01E02, grabbed as it arrived', 'an hour or more is not sold as instant');

// ---- skipLine: a declined candidate is no longer silence.
eq(skipLine(null), '', 'no status means no skip line');
eq(skipLine({}), '', 'a status without a skip reason is silent');
eq(skipLine({ skipped_reason: 'giveup' }),
  ' · given up on: nothing more is grabbed for it', 'giveup is explained');
eq(skipLine({ skipped_reason: 'age' }),
  ' · a matching post was passed over by the age window', 'the age window is explained');
eq(skipLine({ skipped_reason: 'indexer_budget:Acct One, Acct Two' }),
  ' · today’s search allowance is used up (Acct One, Acct Two)', 'a budget skip names the accounts');
eq(skipLine({ skipped_reason: 'indexer_backoff:Acct One' }),
  ' · an indexer asked us to slow down (Acct One)', 'a backoff skip names the accounts');
eq(skipLine({ skipped_reason: 'indexer_error:Acct One' }),
  ' · your indexer accounts did not answer (Acct One)', 'an error skip names the accounts');
eq(skipLine({ skipped_reason: 'mystery' }), '', 'an unknown reason prints nothing');
eq(skipLine({ skipped_reason: ':detail-only' }), '', 'a token-less reason prints nothing');

// ---- failedParts: dead slots keep their label and their count.
eq(failedParts([]), [], 'no slots means no dead summary');
eq(failedParts([
  { stem: '', failed: 2, slot: 's01e02' },
  { stem: 'live', failed: 5, slot: 's01' },
  { stem: '', failed: 0, slot: 's01' },
  { stem: '', failed: 1, slot: 'movie' },
]), ['S01E02: 2 releases tried and failed', '1 release tried and failed'],
  'only stem-less failed slots are summarised, with labels and pluralisation');

// ---- wlKind: the kind decides which grid cells are visible.
function fakeRow(keys) {
  const els = {};
  for (const k of keys) els[k] = { style: { visibility: 'setting' } };
  return {
    els,
    querySelector(sel) {
      const m = /^\[data-k=(.+)\]$/.exec(sel);
      return m ? els[m[1]] : null;
    },
  };
}
const wlKind = new Function('return (' + lift('wlKind') + ')')();
{
  const row = fakeRow(['year', 'seasons', 'episodes']);
  wlKind({ value: 'tv', closest: () => row });
  eq([row.els.year.style.visibility, row.els.seasons.style.visibility, row.els.episodes.style.visibility],
    ['hidden', 'visible', 'visible'], 'a TV row hides the year and shows seasons/episodes');
}
{
  const row = fakeRow(['year', 'seasons', 'episodes']);
  wlKind({ value: 'movie', closest: () => row });
  eq([row.els.year.style.visibility, row.els.seasons.style.visibility, row.els.episodes.style.visibility],
    ['visible', 'hidden', 'hidden'], 'a movie row shows the year and hides seasons/episodes');
}
{
  const row = fakeRow(['year', 'seasons', 'episodes']);
  wlKind({ value: 'sports', closest: () => row });
  eq([row.els.year.style.visibility, row.els.seasons.style.visibility, row.els.episodes.style.visibility],
    ['visible', 'visible', 'visible'], 'a category row shows both shapes');
}

// ---- lsrcMode: the mode swaps credentials and resets the leave-list default.
const LSRC_RM_DEFAULT = m => m === 'account';
const lsrcMode = new Function('lsrcList', 'LSRC_RM_DEFAULT', 'return (' + lift('lsrcMode') + ')')([
  { id: 1, has_token: true, has_url: false },
  { id: 2, has_token: false, has_url: true },
  { id: 3, has_token: false, has_url: false },
], LSRC_RM_DEFAULT);

function fakeSourceRow(id) {
  const row = fakeRow(['url', 'link', 'forget', 'rm']);
  row.dataset = { id: String(id) };
  return row;
}
{
  const row = fakeSourceRow(1);
  lsrcMode({ value: 'account', closest: () => row });
  eq(row.els.url.style.display, 'none', 'account mode hides the address field');
  eq(row.els.link.style.display, '', 'account mode shows the link button');
  eq(row.els.forget.style.display, '', 'account mode offers Forget when a token is held');
  eq(row.els.rm.checked, true, 'account mode defaults to removing missing titles');
}
{
  const row = fakeSourceRow(2);
  lsrcMode({ value: 'rss', closest: () => row });
  eq(row.els.url.style.display, '', 'rss mode shows the address field');
  eq(row.els.link.style.display, 'none', 'rss mode hides the link button');
  eq(row.els.forget.style.display, '', 'rss mode offers Forget when an address is held');
  eq(row.els.rm.checked, false, 'rss mode defaults to keeping missing titles');
}
{
  const row = fakeSourceRow(3);
  lsrcMode({ value: 'rss', closest: () => row });
  eq(row.els.forget.style.display, 'none', 'rss mode hides Forget with no address held');
}

// ---- interestLabel: known keys translate, unknown ones pass through.
eq(interestLabel('tv'), 'TV shows', 'a known interest uses its translated label');
eq(interestLabel('music'), 'Music', 'another known interest translates');
eq(interestLabel('podcasts'), 'podcasts', 'an unknown interest passes through unchanged');

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('watchlist_test: ok');
