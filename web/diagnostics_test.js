// Behaviour tests for the diagnostics module's scoreboard cost, database
// cap and shortfall copy (`node web/diagnostics_test.js`).
//
// Same approach as web/stale_list_test.js: the shipped module runs in a vm
// with stubbed page globals, so the tests exercise the code that ships.
const fs = require('fs');
const vm = require('vm');

const src = fs.readFileSync(__dirname + '/assets/dashboard/diagnostics.js', 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '');

function fmt(s, vars) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars) ? vars[k] : m);
}
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const els = {};
const writes = [];
const ctx = vm.createContext({
  document: {
    getElementById: id => els[id] || null,
    querySelectorAll: () => [],
  },
  setHtml: (target, html) => writes.push([target, html]),
  t: (k, en, vars) => fmt(en == null ? k : en, vars),
  tn: (k, n, one, many, vars) => fmt(n === 1 ? one : many, Object.assign({ n }, vars)),
  esc,
  fmtBytes: v => 'B' + v,
  setTimeout, clearTimeout, console, Math, JSON, Object, String, Number, Array,
});
vm.runInContext(src, ctx);

let failed = 0, ran = 0;
function is(got, want, what) {
  ran++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${w}\n  got      ${g}`);
}
function lastWrite() { return writes[writes.length - 1]; }
function reset() { writes.length = 0; for (const k of Object.keys(els)) delete els[k]; }

// ---- sbCatCost ----------------------------------------------------------
const CATS = vm.runInContext('SB_CAT_BOXES', ctx);
function tick(cats, calibrate) {
  for (const [, id] of CATS) els[id] = { checked: cats.indexOf(id) >= 0 };
  els.s_scoreboard_calibrate = { checked: !!calibrate };
}
reset();
els.sbCatCost = {};
tick([], false);
ctx.sbCatCost();
is(lastWrite()[1], '0 requests a day', 'no ticked categories costs no requests');

reset();
els.sbCatCost = {};
tick([CATS[0][1]], false);
ctx.sbCatCost();
is(lastWrite()[1], '1 request a day', 'one ticked category reads in the singular');

reset();
els.sbCatCost = {};
tick([CATS[0][1], CATS[1][1]], false);
ctx.sbCatCost();
is(lastWrite()[1], '2 requests a day', 'two ticked categories read in the plural');

reset();
els.sbCatCost = {};
tick([CATS[0][1], CATS[1][1]], true);
ctx.sbCatCost();
is(lastWrite()[1], '2 requests a day, plus up to 5 downloads for the spot-check',
  'the calibration spot-check is added to the cost line');

reset();
tick([CATS[0][1]], true);
ctx.sbCatCost();
is(writes.length, 0, 'a missing cost element is left alone');

// ---- dbCapOf ------------------------------------------------------------
is(ctx.dbCapOf({ max_bytes: 5, index_max_bytes: 6, cap_bytes: 7 }), 5,
  'dbCapOf prefers max_bytes');
is(ctx.dbCapOf({ index_max_bytes: 6, cap_bytes: 7 }), 6,
  'dbCapOf falls back to index_max_bytes');
is(ctx.dbCapOf({ cap_bytes: 7 }), 7, 'dbCapOf falls back to cap_bytes');
is(ctx.dbCapOf({}), 0, 'dbCapOf with no size field is 0');
is(ctx.dbCapOf({ max_bytes: 0, index_max_bytes: 6 }), 0,
  'dbCapOf keeps an explicit zero rather than skipping it');
is(ctx.dbCapOf({ max_bytes: null, index_max_bytes: 6 }), 6,
  'dbCapOf treats null as absent');

// ---- dbCapText ----------------------------------------------------------
is(ctx.dbCapText(null), null, 'dbCapText omits a null cap');
is(ctx.dbCapText(''), null, 'dbCapText omits an empty cap');
is(ctx.dbCapText(0), null, 'dbCapText omits a zero numeric cap');
is(ctx.dbCapText('0'), null, 'dbCapText omits a zero string cap');
is(ctx.dbCapText(1536), 'B1536', 'dbCapText formats a numeric cap');
is(ctx.dbCapText('10G'), '10G', 'dbCapText renders a text cap');
is(ctx.dbCapText('<10G>'), '&lt;10G&gt;', 'dbCapText escapes a text cap');

// ---- shrinkShortfall ----------------------------------------------------
ok(ctx.shrinkShortfall({ protected_keys: 2 }).indexOf('protected') >= 0,
  'a shortfall with protected releases explains the protection');
ok(ctx.shrinkShortfall({ protected_keys: 0 }).indexOf('as small as this database gets') >= 0,
  'a shortfall without protected releases names the database floor');
ok(ctx.shrinkShortfall({}).indexOf('as small as this database gets') >= 0,
  'a missing protected count is the floor case');
ok(ctx.shrinkShortfall({ protected_keys: -1 }).indexOf('as small as this database gets') >= 0,
  'a negative protected count is the floor case');
ok(ctx.shrinkShortfall({ protected_keys: '1' }).indexOf('protected') >= 0,
  'a string protected count is read as a positive count');

function ok(cond, what) { is(!!cond, true, what); }

if (failed) { console.error(`${failed} failure(s) over ${ran} checks run`); process.exit(1); }
console.log(`diagnostics_test: ${ran} checks passed`);
