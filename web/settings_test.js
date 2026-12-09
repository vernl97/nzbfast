// Unit tests for the pure logic in web/assets/dashboard/settings.js
// (`node web/settings_test.js`).
//
// Same approach as web/capchip_test.js: the dashboard has no build step
// and no test runner, so the shipped functions are lifted straight out of
// the module and run against the few globals they touch, rather than
// keeping a copy that could drift.
//
// What it pins:
//   - the tuner-freshness mirror of conntune::STALE_SECS / EXPIRE_SECS /
//     knee_applies. A knee past its appointment still caps jobs, and one
//     past four appointments does not apply at all; the UI's "auto-tuned"
//     claim has to agree with the daemon's arithmetic, including the
//     no-probe-time (checked 0) case Rust treats as expired.
//   - cardTitleText and rowSearchKeys, the two search/index primitives
//     that decide which settings a query can find.
//   - sizeStr's exact round-trip strings for the size fields.
//   - shortWhen's today vs older-date shape.
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/settings.js', 'utf8');

function lift(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in settings.js');
  let i = page.indexOf('{', at), depth = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) { end = j + 1; break; }
  }
  if (end < 0) throw new Error('unbalanced body for ' + name);
  return page.slice(at, end);
}

const tuneDecl = /export const TUNE_STALE_D=7, TUNE_EXPIRE_D=TUNE_STALE_D\*4;/.exec(page);
if (!tuneDecl) throw new Error('no TUNE_STALE_D/TUNE_EXPIRE_D declaration');
const tuneConsts = tuneDecl[0].replace(/^export /, '');

const pure = new Function(
  [tuneConsts,
    lift('tuneAgeDays'), lift('tuneStale'), lift('tuneExpired'), lift('tuneApplies'),
    lift('cardTitleText'), lift('rowSearchKeys'), lift('sizeStr'),
    'return { tuneAgeDays, tuneStale, tuneExpired, tuneApplies, cardTitleText, rowSearchKeys, sizeStr };',
  ].join('\n')
)();

// shortWhen is the one function here that reads a module global (LOCALE);
// the shipped catalogue value is a BCP-47 tag handed to toLocaleString, so
// pin the same tag in the assertion's expected value.
const LOCALE = 'en-GB';
const shortWhen = new Function('LOCALE', lift('shortWhen') + '\nreturn shortWhen;')(LOCALE);

let failed = 0, ran = 0;
function is(got, want, what) {
  ran++;
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error(`FAIL ${what}\n  expected ${w}\n  got      ${g}`);
}
function ok(cond, what) {
  ran++;
  if (cond) return;
  failed++;
  console.error('FAIL ' + what);
}

const DAY = 86400;
const nowSec = Date.now() / 1000;

// ---- tuner freshness -------------------------------------------------
is(pure.tuneAgeDays(null), null, 'tuneAgeDays: no entry is no age');
is(pure.tuneAgeDays({}), null, 'tuneAgeDays: a missing checked time is no age');
is(pure.tuneAgeDays({ checked: 0 }), null, 'tuneAgeDays: checked 0 cannot be vouched for');
is(pure.tuneAgeDays({ checked: -50 }), null, 'tuneAgeDays: a negative stamp is no age');
ok(Math.abs(pure.tuneAgeDays({ checked: nowSec - 3 * DAY }) - 3) < 0.01,
  'tuneAgeDays: reports days since the probe');
is(pure.tuneAgeDays({ checked: nowSec + 10 * DAY }), 0, 'tuneAgeDays: a future probe clamps to 0');

is(pure.tuneStale(null), true, 'tuneStale: no entry is stale');
is(pure.tuneStale({ checked: nowSec - 6.5 * DAY }), false, 'tuneStale: inside the 7 day appointment');
is(pure.tuneStale({ checked: nowSec - 7.5 * DAY }), true, 'tuneStale: past the 7 day appointment');
is(pure.tuneStale({ checked: 0 }), true, 'tuneStale: no probe time is stale');

is(pure.tuneExpired(null), true, 'tuneExpired: no entry is expired');
is(pure.tuneExpired({ checked: nowSec - 27 * DAY }), false, 'tuneExpired: inside the 28 day cap');
is(pure.tuneExpired({ checked: nowSec - 29 * DAY }), true, 'tuneExpired: past four appointments');
is(pure.tuneExpired({ checked: 0 }), true, 'tuneExpired: checked 0 expires like Rust');

is(pure.tuneApplies(null), false, 'tuneApplies: no entry does not apply');
is(pure.tuneApplies({ connections: 0, checked: nowSec - DAY }), false,
  'tuneApplies: a never-probed entry (connections 0) does not apply');
is(pure.tuneApplies({ connections: 6, checked: nowSec - DAY }), true,
  'tuneApplies: a fresh measured knee applies');
is(pure.tuneApplies({ connections: 6, checked: nowSec - DAY, suspect: true }), false,
  'tuneApplies: a suspect knee does not apply');
is(pure.tuneApplies({ connections: 6, checked: nowSec - 29 * DAY }), false,
  'tuneApplies: an expired knee does not apply');
is(pure.tuneApplies({ connections: 6, checked: 0 }), false,
  'tuneApplies: an entry with no probe time does not apply');

// ---- card titles and search keys ------------------------------------
const h3 = (children) => ({
  childNodes: children,
  textContent: children.map(n => n.textContent).join(''),
});
const card = (kids) => ({ querySelector: sel => sel === 'h3' ? h3(kids) : null });

is(pure.cardTitleText(null), '', 'cardTitleText: no card is empty');
is(pure.cardTitleText({ querySelector: () => null }), '', 'cardTitleText: a card with no h3 is empty');
is(pure.cardTitleText(card([
  { nodeType: 3, textContent: 'Speed ' },
  { nodeType: 1, textContent: 'ignored badge' },
  { nodeType: 3, textContent: 'units' },
])), 'Speed units', 'cardTitleText: only direct text nodes join, then trim');
is(pure.cardTitleText(card([{ nodeType: 1, textContent: 'Only an icon' }])),
  'Only an icon', 'cardTitleText: an element-only title falls back to textContent');
is(pure.cardTitleText(card([{ nodeType: 3, textContent: '  Spaced  ' }])),
  'Spaced', 'cardTitleText: surrounding whitespace is trimmed');

const ctl = (id, onchange) => ({
  id,
  getAttribute: n => n === 'onchange' ? onchange : null,
});
is(pure.rowSearchKeys({ querySelectorAll: () => [] }), '', 'rowSearchKeys: no controls is empty');
is(pure.rowSearchKeys({ querySelectorAll: () => [ctl('s_speedlimit'), ctl('ui_tts')] }),
  'speedlimit tts', 'rowSearchKeys: strips the s_/ui_ prefixes and lowercases');
is(pure.rowSearchKeys({ querySelectorAll: () => [
  ctl('', "setCfg('watch_keep_nzb','1')"),
  ctl('', "setCfg( 'history_keep_secs','0')"),
] }), 'watch_keep_nzb history_keep_secs', 'rowSearchKeys: reads the setCfg() name from onchange');
is(pure.rowSearchKeys({ querySelectorAll: () => [ctl('s_port', 'other()')] }),
  'port', 'rowSearchKeys: a non-setCfg handler adds no key');

// ---- size strings ----------------------------------------------------
is(pure.sizeStr(0), '0', 'sizeStr: zero is the literal 0');
is(pure.sizeStr('0'), '0', 'sizeStr: a string zero is the literal 0');
is(pure.sizeStr(1000), '1K', 'sizeStr: a whole thousand reads as K');
is(pure.sizeStr(500e6), '500M', 'sizeStr: megabytes');
is(pure.sizeStr(10e9), '10G', 'sizeStr: gigabytes');
is(pure.sizeStr(1e12), '1T', 'sizeStr: terabytes');
is(pure.sizeStr(1500), '1500', 'sizeStr: a non-multiple below a megabyte stays raw');
is(pure.sizeStr(1073741824), '1.073741824G',
  'sizeStr: a GiB shows its exact round-tripping decimal form');

// ---- schedule timestamps --------------------------------------------
is(shortWhen(0), '', 'shortWhen: no time is empty');
const today = new Date(nowSec * 1000);
is(shortWhen(nowSec),
  today.toLocaleString(LOCALE, { timeStyle: 'short' }),
  'shortWhen: today is a time of day');
const olderSec = nowSec - 8 * DAY;
const older = new Date(olderSec * 1000);
is(shortWhen(olderSec),
  older.toLocaleString(LOCALE, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
  'shortWhen: an older day shows date and time');

if (failed) { console.error(`${failed} settings assertion(s) failed`); process.exit(1); }
console.log(`settings_test: ${ran} checks passed`);
