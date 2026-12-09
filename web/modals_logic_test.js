// Pure-logic tests for web/assets/dashboard/modals.js (`node web/modals_logic_test.js`).
//
// The dashboard modules import each other and touch the DOM at load, so
// requiring modals.js in Node is not an option. Like fmt_test.js and
// charts_render_test.js, these lift the declarations straight out of the
// shipping file and run them against stub dependencies - a copy here could
// drift, and drift is the bug being tested for.
//
// What they pin:
//   - fsJoin keeps Windows backslash paths backslash, and joins with one
//     separator whether or not the directory already ends in one;
//   - the group category chips and the post-age buckets render through
//     literal full-key t() calls (a callable map) rather than assembled
//     `grp.cat.`+c / `pq.age.b`+key keys the i18n extractor cannot see;
//   - gbAgo/gbAge keep their boundary rounding and their null/zero answers,
//     and gbRate keeps per-day vs per-week;
//   - ladderPhaseText names every prober phase and falls back to climbing.
const assert = require('assert');
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/modals.js', 'utf8');

function lift(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name);
  const i = page.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) return page.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

// Lift a whole `const NAME = ...;` declaration, including arrow values and
// object/array literals. Braces, brackets, parens and quoted strings are
// tracked so the terminating semicolon is the declaration's own.
function liftDecl(name) {
  const m = new RegExp('(?:export )?const\\s+' + name + '\\s*=').exec(page);
  if (!m) throw new Error('no const ' + name);
  const start = m.index;
  let depth = 0, quote = null;
  for (let i = page.indexOf('=', start) + 1; i < page.length; i++) {
    const ch = page[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if ('{[('.includes(ch)) depth++;
    else if ('}])'.includes(ch)) depth--;
    else if (ch === ';' && depth === 0) return page.slice(start, i + 1).replace(/^export /, '');
  }
  throw new Error('unterminated const ' + name);
}

function makeT(overrides) {
  return (key, en, vars) => {
    let s = Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : en;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  };
}

function load(overrides) {
  overrides = overrides || {};
  const t = makeT(overrides);
  const gbFmt = n => String(n);
  const fmtGB = b => 'GB:' + b;
  const body = [
    liftDecl('GB_CATS'), liftDecl('GB_CAT_EN'), liftDecl('GB_CAT_LABEL'),
    liftDecl('AGE_EN'), liftDecl('AGE_LABEL'),
    lift('gbCatLabel'), lift('ageLabel'),
    lift('gbAgo'), lift('gbAge'), lift('gbRate'), liftDecl('gbVol'),
    lift('fsJoin'), lift('ladderPhaseText'),
  ].join('\n');
  return new Function('t', 'gbFmt', 'fmtGB',
    body + '\nreturn { GB_CATS, GB_CAT_EN, GB_CAT_LABEL, AGE_EN, AGE_LABEL, ' +
    'gbCatLabel, ageLabel, gbAgo, gbAge, gbRate, gbVol, fsJoin, ladderPhaseText };'
  )(t, gbFmt, fmtGB);
}

// ---- key maps are literal, not assembled --------------------------------
assert(!/t\(\s*'grp\.cat\.'\s*\+/.test(page),
  "modals.js: gbCatLabel must not assemble t('grp.cat.'+c)");
assert(!/t\(\s*'pq\.age\.b'\s*\+/.test(page),
  "modals.js: ageLabel must not assemble t('pq.age.b'+key)");
for (const c of ['all', 'movies', 'tv', 'music', 'books', 'comics', 'games',
  'software', 'anime', 'sports', 'adult', 'other']) {
  assert(page.includes("t('grp.cat." + c + "'"),
    'modals.js: missing literal grp.cat.' + c + ' call');
}
assert(page.includes("t('grp.chip.new','Newly added')"), 'the Newly added chip keeps its literal key');
for (const i of [0, 1, 2, 3, 4, 5, 6]) {
  assert(page.includes("t('pq.age.b" + i + "'"),
    'modals.js: missing literal pq.age.b' + i + ' call');
}

const m = load();

// ---- fsJoin -------------------------------------------------------------
assert.strictEqual(m.fsJoin('/downloads', 'movies'), '/downloads/movies');
assert.strictEqual(m.fsJoin('/downloads/', 'movies'), '/downloads/movies');
assert.strictEqual(m.fsJoin('C:\\downloads', 'movies'), 'C:\\downloads\\movies');
assert.strictEqual(m.fsJoin('C:\\downloads\\', 'movies'), 'C:\\downloads\\movies');
// A mixed path has a forward slash, so it is treated as POSIX - the same
// rule the picker applies when the daemon sends a path.
assert.strictEqual(m.fsJoin('C:\\downloads/sub', 'movies'), 'C:\\downloads/sub/movies');
assert.strictEqual(m.fsJoin('', 'movies'), '/movies');

// ---- category chips -----------------------------------------------------
assert.deepStrictEqual(Object.keys(m.GB_CAT_LABEL).sort(), m.GB_CATS.slice().sort(),
  'every category chip has a callable label');
for (const c of m.GB_CATS) {
  assert.strictEqual(typeof m.GB_CAT_LABEL[c], 'function', c + ' is callable at render time');
}
assert.strictEqual(m.gbCatLabel('all'), 'All');
assert.strictEqual(m.gbCatLabel('movies'), 'Movies');
assert.strictEqual(m.gbCatLabel('sports'), 'Sports & motors');
assert.strictEqual(m.gbCatLabel('_new'), 'Newly added', '_new keeps its own chip key');
assert.strictEqual(m.gbCatLabel('other'), 'Other');
// A category the server invents beyond the fixed list is shown as-is,
// English not invented for it.
assert.strictEqual(m.gbCatLabel('amateur'), 'amateur');

const translated = load({
  'grp.cat.movies': 'Filme',
  'grp.chip.new': 'Neu',
});
assert.strictEqual(translated.gbCatLabel('movies'), 'Filme');
assert.strictEqual(translated.gbCatLabel('_new'), 'Neu');

// ---- post-age bucket labels --------------------------------------------
assert.deepStrictEqual(Object.keys(m.AGE_LABEL).sort(), ['0', '1', '2', '3', '4', '5', '6']);
assert.strictEqual(m.ageLabel('?'), 'undated');
assert.strictEqual(m.ageLabel('0'), '0-1d');
assert.strictEqual(m.ageLabel('4'), '90-365d');
assert.strictEqual(m.ageLabel('6'), '3y+');
// Unknown bucket: the daemon's English label, then the key itself.
assert.strictEqual(m.ageLabel('9', '9-30y'), '9-30y');
assert.strictEqual(m.ageLabel('9'), '9');
const ageTranslated = load({ 'pq.age.b3': '30-90g' });
assert.strictEqual(ageTranslated.ageLabel('3'), '30-90g');

// ---- gbAgo --------------------------------------------------------------
assert.strictEqual(m.gbAgo(0), 'just now');
assert.strictEqual(m.gbAgo(90 * 60 - 1), 'just now');
assert.strictEqual(m.gbAgo(90 * 60), '2 h ago', '90 minutes rounds to 2 h');
assert.strictEqual(m.gbAgo(47 * 3600), '47 h ago');
assert.strictEqual(m.gbAgo(48 * 3600), '2 d ago', '48 hours switches to days');
assert.strictEqual(m.gbAgo(7 * 86400), '7 d ago');

// ---- gbAge --------------------------------------------------------------
assert.strictEqual(m.gbAge(0), null, 'no timestamp is null, not "just now"');
assert.strictEqual(m.gbAge(null), null);
assert.strictEqual(m.gbAge(undefined), null);
const now = Math.floor(Date.now() / 1000);
assert.strictEqual(m.gbAge(now - 10), 'just now');
assert.strictEqual(m.gbAge(now + 100), 'just now', 'a future stamp clamps to now');
assert.strictEqual(m.gbAge(now - 3700), '1 h ago');
assert.strictEqual(m.gbAge(now - 49 * 3600), '2 d ago');
assert.strictEqual(m.gbAge(now - 400 * 86400), '1.1 y ago');

// ---- gbRate -------------------------------------------------------------
assert.strictEqual(m.gbRate(null), null);
assert.strictEqual(m.gbRate(undefined), null);
assert.strictEqual(m.gbRate(0), null);
assert.strictEqual(m.gbRate(-3), null);
assert.strictEqual(m.gbRate(1), '1/day');
assert.strictEqual(m.gbRate(1.4), '1/day');
assert.strictEqual(m.gbRate(1.5), '2/day');
assert.strictEqual(m.gbRate(0.99), '7/week');
assert.strictEqual(m.gbRate(0.5), '4/week', 'half a post a day is 3.5 a week, rounded');
assert.strictEqual(m.gbRate(0.2), '1/week');

// ---- gbVol --------------------------------------------------------------
assert.strictEqual(m.gbVol({ per_day: 2, avg_bytes: 1e9 }), 'GB:2000000000');
assert.strictEqual(m.gbVol({ per_day: 0, avg_bytes: 1e9 }), null);
assert.strictEqual(m.gbVol({ per_day: 2, avg_bytes: 0 }), null);
assert.strictEqual(m.gbVol({}), null);

// ---- ladder phase sentences --------------------------------------------
assert.strictEqual(m.ladderPhaseText('recheck', 8),
  'Re-racing 8 connections - one slow sample must not end the climb');
assert.strictEqual(m.ladderPhaseText('refine', 4), 'Narrowing in - trying 4 connections');
assert.strictEqual(m.ladderPhaseText('ceiling', 12), 'Checking your account ceiling - 12 connections');
assert.strictEqual(m.ladderPhaseText('runoff', 6), 'Run-off - re-timing 6 connections');
assert.strictEqual(m.ladderPhaseText('runoff2', 6), 'Run-off, second pass - 6 connections');
assert.strictEqual(m.ladderPhaseText('done'), 'Finished');
assert.strictEqual(m.ladderPhaseText('climb', 2), 'Climbing - measuring 2 connections');
assert.strictEqual(m.ladderPhaseText('unknown-phase', 3),
  'Climbing - measuring 3 connections', 'an unknown phase is still climbing');

console.log('modals_logic_test: ok');
