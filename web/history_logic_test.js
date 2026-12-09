// Unit tests for the history row logic (`node web/history_logic_test.js`).
//
// The dashboard ships as plain ES modules with no build step, so the pure
// helpers are lifted straight out of web/assets/dashboard/history.js and
// exercised with the few globals they call. A copied implementation here
// could drift from the one that ships; lifting it cannot.
//
// Pinned: the status test every "is this row red" decision goes through
// (histFailed), the alternate-copy reason mapping (altReason), the short vs
// full finished-time formats (histWhen), the post-download tail threshold
// (histTailSpan), and the first-clause cutter used for reason lines
// (firstClause).
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/history.js', 'utf8');

function lift(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in history.js');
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
const LOCALE = 'en-US';
const escA = s => String(s);
const esc = s => String(s);
const fmtEta = n => n + 's';

const histFailed = new Function('return (' + lift('histFailed') + ')')();
const altReason = new Function('t', 'return (' + lift('altReason') + ')')(t);
const histWhen = new Function('LOCALE', 'return (' + lift('histWhen') + ')')(LOCALE);
const histTailSpan = new Function('escA', 'esc', 't', 'fmtEta', 'return (' + lift('histTailSpan') + ')')(escA, esc, t, fmtEta);
const firstClause = new Function('return (' + lift('firstClause') + ')')();

let failed = 0;
function eq(got, want, what) {
  if (got === want) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + JSON.stringify(got) + '\n  want ' + JSON.stringify(want));
}
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}

// ---- histFailed: Completed and Moving are the only non-red terminal states.
ok(histFailed({ status: 'Failed' }), 'Failed is a failure');
ok(histFailed({ status: 'AnythingElse' }), 'an unknown status is treated as failed');
ok(!histFailed({ status: 'Completed' }), 'Completed is not a failure');
ok(!histFailed({ status: 'Moving' }), 'a row still moving is not a failure');
ok(!histFailed({ status: 'Moving', password_required: true }), 'password state does not change the verdict');

// ---- altReason: three daemon reasons, else the daemon's own detail text.
eq(altReason({ reason: 'recovery' }), 'the repair data for this post cannot be fetched from your provider', 'recovery reason');
eq(altReason({ reason: 'gone' }), 'no server you have set up still carries this post', 'gone reason');
eq(altReason({ reason: 'short' }), 'this post is damaged beyond what its repair data can rebuild', 'short reason');
eq(altReason({ reason: 'recovery', detail: 'ignored' }), 'the repair data for this post cannot be fetched from your provider', 'a known reason outranks detail');
eq(altReason({ detail: 'provider said 430' }), 'provider said 430', 'unknown reason falls back to detail');
eq(altReason({}), '', 'no reason and no detail is silent');
eq(altReason({ reason: 'other', detail: '' }), '', 'empty detail is silent');

// A caller-supplied translator must be the one used, so the keys stay stable.
{
  const keyed = (k, d) => 'K:' + k;
  const mapped = new Function('t', 'return (' + lift('altReason') + ')')(keyed);
  eq(mapped({ reason: 'short' }), 'K:queue.alt.why.short', 'altReason uses the short translation key');
}

// ---- histWhen: nothing when unfinished; full and compact share a record.
eq(histWhen({ completed: 0 }, false), '', 'no completion time renders nothing');
eq(histWhen({}, true), '', 'missing completion time renders nothing');

{
  const ts = Date.UTC(2026, 0, 15, 12, 34) / 1000;
  const want = new Date(ts * 1000).toLocaleString(LOCALE, { dateStyle: 'full', timeStyle: 'short' });
  eq(histWhen({ completed: ts }, true), want, 'full format uses dateStyle full + timeStyle short');
  ok(want.includes('2026'), 'full format carries the year');
}

{
  // Today: the compact format drops the date to the bare time.
  const ts = Math.floor(Date.now() / 1000);
  const want = new Date(ts * 1000).toLocaleString(LOCALE, { timeStyle: 'short' });
  eq(histWhen({ completed: ts }, false), want, 'today uses time only');
}

{
  // Earlier this year: day, short month, time - no year.
  const now = new Date();
  const d = new Date(now.getFullYear(), 0, 2, 12, 0, 0);
  if (d.toDateString() === now.toDateString()) d.setDate(3);
  const ts = d.getTime() / 1000;
  const want = d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  eq(histWhen({ completed: ts }, false), want, 'earlier this year uses day/month/time');
  ok(!want.includes(String(now.getFullYear())), 'earlier this year omits the year');
}

{
  // A previous year: day, short month and the year; no clock time.
  const d = new Date(new Date().getFullYear() - 1, 5, 15, 9, 0, 0);
  const ts = d.getTime() / 1000;
  const want = d.toLocaleString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
  eq(histWhen({ completed: ts }, false), want, 'a previous year uses day/month/year');
  ok(want.includes(String(d.getFullYear())), 'a previous year names the year');
}

// ---- histTailSpan: only the dominant tail earns a line.
eq(histTailSpan({ postproc_secs: 0, elapsed_secs: 60 }), '', 'no tail is silent');
eq(histTailSpan({ postproc_secs: 29, elapsed_secs: 40 }), '', 'a 29s tail under the absolute floor and the download is silent');
eq(histTailSpan({ postproc_secs: 2, elapsed_secs: 5 }), '', 'a short tail shorter than the download is silent');
ok(histTailSpan({ postproc_secs: 2, elapsed_secs: 2 }) !== '', 'a short tail as long as the download is shown');
ok(histTailSpan({ postproc_secs: 30, elapsed_secs: 0 }) !== '', 'a 30s tail clears the absolute floor');

{
  const html = histTailSpan({ postproc_secs: 42, elapsed_secs: 0 });
  ok(html.includes('then 42s finishing'), 'the tail prints the formatted duration');
  ok(html.includes('class="nowrap"'), 'a normal tail is not warned');
  ok(html.includes('title="'), 'the tail carries its explanation tooltip');
}

{
  const html = histTailSpan({ postproc_secs: 120, elapsed_secs: 0 });
  ok(html.includes('class="nowrap warn"'), 'a two-minute tail is warned');
}

// ---- firstClause: the opening verdict, not the evidence after it.
eq(firstClause(''), '', 'empty message is empty');
eq(firstClause(null), '', 'null message is empty');
eq(firstClause('Download failed; missing articles on every server'), 'Download failed', 'a semicolon ends the clause');
eq(firstClause('Download failed. Try another release'), 'Download failed.', 'a sentence end keeps its full stop');
eq(firstClause('version 1.2 could not be read'), 'version 1.2 could not be read', 'a dot without a following space does not cut');
eq(firstClause('first;second.third'), 'first', 'the earliest separator wins');
eq(firstClause(';leading semicolon is not a cut'), ';leading semicolon is not a cut', 'a semicolon at position 0 is ignored');

{
  const long = 'x'.repeat(200);
  const out = firstClause(long);
  eq(out.length, 150, 'a long clause is capped at 150 characters including the ellipsis');
  ok(out.endsWith('…'), 'the capped clause ends with an ellipsis');
  eq(out.slice(0, 149), 'x'.repeat(149), 'the capped clause keeps the first 149 characters');
}

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('history_logic_test: ok');
