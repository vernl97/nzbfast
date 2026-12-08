// Unit tests for the forced-row helpers (`node web/force_test.js`).
//
// Same approach as web/capchip_test.js: the dashboard has no build step, so
// this lifts the pure helpers straight out of the modules that ship rather
// than keeping a copy that could drift:
//   - isForced/forcedTip/forceChip/forceBlock live in
//     web/assets/dashboard/queue-history.js
//   - actArgs lives in web/assets/dashboard/core.js
//
// What it pins: Force priority runs even while the queue is paused, and
// the page's job is to SAY so (a "forced" badge on the row) and to offer
// the way out. The modularised fleet replaced inline `onclick="..."` with
// delegated `data-act` / `data-stop` / `data-args` attributes, so this
// decodes `data-args` exactly as the dispatcher does and asserts the
// arguments handed to unforceJobs and reholdJob - including ids carrying
// quotes and ampersands. It also refuses any `onclick=` in the output.
const fs = require('fs');

const qh = fs.readFileSync(__dirname + '/assets/dashboard/queue-history.js', 'utf8');
const core = fs.readFileSync(__dirname + '/assets/dashboard/core.js', 'utf8');

function lift(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name);
  // `async function` keeps its keyword; a modular `export ` prefix is
  // stripped so vm/new Function see a clean declaration.
  const from = src.slice(Math.max(0, at - 6), at) === 'async ' ? at - 6 : at;
  let i = src.indexOf('{', at), depth = 0, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) { end = j + 1; break; }
  }
  if (end < 0) throw new Error('unbalanced body for ' + name);
  return src.slice(from, end).replace(/^export\s+/, '');
}

const t = (k, d, v) => String(d).replace(/\{(\w+)\}/g, (m, n) => (v && n in v) ? v[n] : m);
// Both helpers are the page's own, lifted like the rest: actArgs is what
// the data-args attribute is built with, and esc is what actArgs uses.
const esc = new Function('return (' + lift(core, 'esc') + ')')();
const escA = s => esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const actArgs = new Function('esc', 'return (' + lift(core, 'actArgs') + ')')(esc);
const isForced = new Function('return (' + lift(qh, 'isForced') + ')')();
const forcedTip = new Function('t', 'return (' + lift(qh, 'forcedTip') + ')')(t);
const svgIc = n => `<svg data-ic="${n}"></svg>`;
const forceChip = new Function('t', 'esc', 'escA', 'actArgs', 'isForced', 'forcedTip', 'svgIc',
  'return (' + lift(qh, 'forceChip') + ')')(t, esc, escA, actArgs, isForced, forcedTip, svgIc);
const forceBlock = new Function('t', 'esc', 'escA', 'actArgs', 'isForced', 'forcedTip',
  'return (' + lift(qh, 'forceBlock') + ')')(t, esc, escA, actArgs, isForced, forcedTip);

// The browser hands a delegated handler `data-args` HTML-decoded, then the
// dispatcher JSON.parses it into the argument array. Do both, exactly.
function decodeEntities(s) {
  return String(s)
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
function buttons(html, act) {
  return (html.match(/<button\b[^>]*>/g) || []).filter(tag => tag.includes('data-act="' + act + '"'));
}
function argsOf(tag) {
  const m = tag && tag.match(/\bdata-args="([^"]*)"/);
  return m ? JSON.parse(decodeEntities(m[1])) : undefined;
}
function argsFor(html, act) {
  const tags = buttons(html, act);
  return tags.length ? argsOf(tags[0]) : undefined;
}

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}
function eq(a, b, what) {
  ok(JSON.stringify(a) === JSON.stringify(b),
    what + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
}

// ---- isForced: the SAB word is the whole test ---------------------------
ok(isForced({ priority: 'Force' }), 'Force is forced');
ok(!isForced({ priority: 'High' }), 'High is not');
ok(!isForced({ priority: 'Normal' }), 'Normal is not');
ok(!isForced({ priority: 'Low' }), 'Low is not');
ok(!isForced({}), 'a row with no priority is not');
ok(!isForced(undefined), 'no row at all is not, and does not throw');
ok(!isForced(null), 'null is not, and does not throw');

// ---- the badge and the drawer block -------------------------------------
{
  const chip = forceChip({ nzo_id: 'SABnzbd_nzo_abc', priority: 'Force' });
  ok(chip.includes('class="qbadge force"'), 'a forced row wears the badge');
  eq(buttons(chip, 'd_unforceJobs_16').length, 1, '...with one unforce control');
  eq(argsFor(chip, 'd_unforceJobs_16'), ['SABnzbd_nzo_abc'],
    'and one click stops forcing it');
  ok(buttons(chip, 'd_unforceJobs_16')[0].includes('data-stop="1"'),
    'the control does not also fold the row open');
  ok(!/onclick\s*=/i.test(chip), 'no inline onclick survives in the chip');
  // An id carrying the characters that close a JS string or an attribute
  // reaches the handler intact (the jsArg rule, stored-XSS history).
  const odd = 'nzo_"a\'&b';
  eq(argsFor(forceChip({ nzo_id: odd, priority: 'Force' }), 'd_unforceJobs_16'), [odd],
    'a quote or ampersand in the id survives the attribute and the JSON literal');
  ok(/title="[^"]*queue is paused[^"]*"/.test(chip), 'the tooltip says what Force does');
  eq(forceChip({ nzo_id: 'n', priority: 'Normal' }), '', 'a Normal row wears nothing');

  const blk = forceBlock({ nzo_id: 'n1', priority: 'Force', held_for: '' });
  eq(argsFor(blk, 'd_unforceJobs_16'), ['n1'], 'an ordinary forced row offers Normal');
  ok(!blk.includes('d_reholdJob_17'), '...and no hold');
  ok(buttons(blk, 'd_unforceJobs_16')[0].includes('data-stop="1"'),
    'the drawer unforce control stops propagation too');

  const dup = forceBlock({ nzo_id: 'n2', priority: 'Force', held_for: 'SABnzbd_nzo_orig' });
  eq(argsFor(dup, 'd_unforceJobs_16'), ['n2'], 'a released duplicate offers Normal');
  eq(argsFor(dup, 'd_reholdJob_17'), ['n2'], '...AND the way back to its hold');
  ok(buttons(dup, 'd_reholdJob_17')[0].includes('data-stop="1"'),
    'the re-hold control stops propagation too');
  eq(argsFor(forceBlock({ nzo_id: odd, priority: 'Force', held_for: 'h' }), 'd_reholdJob_17'), [odd],
    'the drawer hands the handler the raw id too, not an HTML-escaped one');
  ok(!/onclick\s*=/i.test(blk) && !/onclick\s*=/i.test(dup),
    'no inline onclick survives in the drawer block');
  eq(forceBlock({ nzo_id: 'n3', priority: 'Normal', held_for: 'x' }), '',
    'a row that is not forced has no block, whatever it was held for');
}

if (failed) {
  console.error(failed + ' failure(s)');
  process.exit(1);
}
console.log('force_test: ok');
