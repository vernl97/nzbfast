// Behaviour tests for the ladder module's server identity, event lookup
// and benchmark-limit naming (`node web/ladder_test.js`).
//
// Same approach as web/stale_list_test.js: the dashboard has no build step
// and no test runner, so this runs the shipped module in a vm with stubbed
// page globals rather than keeping a copy that could drift.
const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(__dirname + '/assets/dashboard/ladder.js', 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '');

const ctx = vm.createContext({
  window: {}, document: {}, console, Math, JSON, Object, String, Number, Array, Set, Map,
});
vm.runInContext(src, ctx);

function fmt(s, vars) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars) ? vars[k] : m);
}
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
ctx.t = (k, en, vars) => fmt(en == null ? k : en, vars);

let failed = 0, ran = 0;
function is(got, want, what) {
  ran++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${w}\n  got      ${g}`);
}
function ok(cond, what) { is(!!cond, true, what); }

// ---- srvKey / srvIndexOf / srvHostDiffers -------------------------------
is(ctx.srvKey({ host: 'News.Example.COM', port: '563', username: 'u' }),
  'news.example.com|563|u', 'srvKey lowercases host and keeps port+account');
is(ctx.srvKey({ host: 'h' }), 'h|0|', 'srvKey fills a missing port/account');
is(ctx.srvKey({ host: 'h', port: 'nope' }), 'h|0|', 'srvKey treats an unparsable port as 0');
is(ctx.srvKey(null), '', 'srvKey of no server is empty');
is(ctx.srvKey(undefined), '', 'srvKey of an undefined server is empty');

const list = [
  { host: 'Alpha', port: 1, username: 'u' },
  { host: 'Beta', port: 2 },
  { host: 'beta', port: 2 },
];
is(ctx.srvIndexOf(list, ctx.srvKey(list[0])), 0, 'srvIndexOf finds a unique server');
is(ctx.srvIndexOf(list, ctx.srvKey(list[1]), 0), -1,
  'a duplicate key with a hint on another server is ambiguous, not a match');
is(ctx.srvIndexOf(list, ctx.srvKey(list[1]), 1), 1, 'a duplicate key uses the drawn row hint');
is(ctx.srvIndexOf(list, ctx.srvKey(list[1]), '2'), 2, 'the hint is accepted as a string');
is(ctx.srvIndexOf(list, ctx.srvKey(list[1])), -1, 'a duplicate key with no hint cannot be resolved');
is(ctx.srvIndexOf(list, 'gone|0|', 0), -1, 'a missing server resolves to -1');
is(ctx.srvIndexOf(null, 'x', 0), -1, 'no list resolves to -1');
is(ctx.srvIndexOf(list, '', 0), -1, 'an empty key never matches');

is(ctx.srvHostDiffers('NEWS.a', 'news.A'), false, 'host comparison ignores case');
is(ctx.srvHostDiffers('a', 'b'), true, 'different hosts are reported');
is(ctx.srvHostDiffers('', ''), false, 'two empty hosts are the same');
is(ctx.srvHostDiffers(null, 'a'), false, 'a daemon answer with no host is not a change');
is(ctx.srvHostDiffers('a', undefined), true, 'a named answer against no wanted host is a change');

// ---- eventsNearSample ---------------------------------------------------
const style = {
  cap: { cls: 'fault', label: () => 'connection cap' },
  rotate: { cls: 'tuning', label: () => 'connection rotated' },
};
ctx.esc = esc;
ctx.css = v => 'var(' + v + ')';
ctx.PERIOD = 1;
ctx.EVENT_CLASS = { fault: '--bad', tuning: '--warn' };
ctx.EVENT_STYLE = style;

ctx.poolEvents = [];
ctx.sampleT = [100000];
is(ctx.eventsNearSample(0), '', 'no events leaves the tooltip alone');

ctx.poolEvents = [{ at_ms: 100000, kind: 'cap', host: 'news.example.com', detail: 'a<b' }];
ctx.sampleT = [];
is(ctx.eventsNearSample(0), '', 'an absent sample has no event note');

ctx.sampleT = [0];
ctx.poolEvents = [{ at_ms: 0, kind: 'cap' }];
is(ctx.eventsNearSample(0), '', 'a zero sample timestamp is treated as no sample');

ctx.sampleT = [100000];
ctx.poolEvents = [{ at_ms: 100000, kind: 'cap', host: 'news.example.com', detail: 'a<b>&"' }];
let out = ctx.eventsNearSample(0);
ok(out.indexOf('example.com') >= 0, 'an event names its host');
ok(out.indexOf('news.') < 0, 'the common provider prefix is stripped from the host');
ok(out.indexOf('connection cap') >= 0, 'the event uses the catalogue label');
ok(out.indexOf('var(--bad)') >= 0, 'the event uses its class colour');
ok(out.indexOf('a&lt;b&gt;&amp;&quot;') >= 0, 'the detail is escaped');
ok(out.indexOf('a<b>&"') < 0, 'raw detail markup is not emitted');

// The window is PERIOD seconds either side, inclusive.
ctx.poolEvents = [{ at_ms: 99000, kind: 'cap' }];
ok(ctx.eventsNearSample(0).indexOf('connection cap') >= 0, 'an event exactly one period back is near');
ctx.poolEvents = [{ at_ms: 98999, kind: 'cap' }];
is(ctx.eventsNearSample(0), '', 'an event beyond one period is not near');
ctx.poolEvents = [{ at_ms: 101000, kind: 'cap' }];
ok(ctx.eventsNearSample(0).indexOf('connection cap') >= 0, 'an event exactly one period ahead is near');
ctx.poolEvents = [{ at_ms: 101001, kind: 'cap' }];
is(ctx.eventsNearSample(0), '', 'an event beyond one period ahead is not near');

// Only the first four near events are shown.
ctx.poolEvents = [0, 1, 2, 3, 4, 5].map(i => ({ at_ms: 100000 + i, kind: 'cap' }));
out = ctx.eventsNearSample(0);
is((out.match(/data-s="color:/g) || []).length, 4, 'at most four events are listed');

ctx.poolEvents = [{ at_ms: 100000, kind: 'mystery', host: '' }];
out = ctx.eventsNearSample(0);
ok(out.indexOf('mystery') >= 0, 'an unknown event kind is named rather than dropped');
ok(out.indexOf('color:inherit') >= 0, 'an unknown event kind has no colour class');
ok(out.indexOf(' · ') < 0, 'a hostless run event carries no provider separator');

ctx.poolEvents = [{ at_ms: 100000, kind: 'rotate', host: 'reader.x' }];
out = ctx.eventsNearSample(0);
ok(out.indexOf('○') >= 0, 'a tuning event gets the hollow marker');
ok(out.indexOf('reader.x') < 0, 'the reader prefix is stripped too');

// ---- benchmark limit names ----------------------------------------------
ctx.t = (k, en) => 'T:' + k + ':' + en;
is(ctx.benchBn('network', 'network'), 'T:bench.bn.network:network',
  'nesting names the network limit through a literal catalogue key');
is(ctx.benchBn('compute', 'compute'), 'T:bench.bn.compute:compute',
  'nesting names the compute limit through a literal catalogue key');
is(ctx.benchBn('disk', 'disk'), 'T:bench.bn.disk:disk',
  'nesting names the disk limit through a literal catalogue key');
is(ctx.benchBn('gpu', 'gpu'), 'gpu', 'an unknown limit falls back to the daemon word');

if (failed) { console.error(`${failed} failure(s) over ${ran} checks run`); process.exit(1); }
console.log(`ladder_test: ${ran} checks passed`);
