// Unit tests for settings-lists' pure helpers (`node web/settings-lists_test.js`).
//
// Dependency-free like the rest of web/*_test.js: the functions are lifted
// out of the shipped module and evaluated with the few globals they use,
// so these assertions exercise the real source rather than a copy.
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/settings-lists.js', 'utf8');

function liftFunction(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in settings-lists.js');
  let i = page.indexOf('{', at), depth = 0;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) return page.slice(at, j + 1);
  }
  throw new Error('unbalanced body for ' + name);
}

function liftConst(name) {
  const m = new RegExp('(?:export\\s+)?const\\s+' + name + '\\s*=').exec(page);
  if (!m) throw new Error('no const ' + name + ' in settings-lists.js');
  const start = m.index + m[0].length;
  let depth = 0, quote = '', escaped = false;
  for (let j = start; j < page.length; j++) {
    const ch = page[j];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth--;
    else if (ch === ';' && depth === 0) return page.slice(start, j);
  }
  throw new Error('unterminated const ' + name);
}

const t = (k, d, v) => String(d).replace(/\{(\w+)\}/g, (m, n) => (v && n in v) ? v[n] : m);

const parseSchedText = new Function('return (' + liftFunction('parseSchedText') + ')')();
const schedActValue = new Function('return (' + liftFunction('schedActValue') + ')')();
const patWarn = new Function('t', 'return (' + liftFunction('patWarn') + ')')(t);
const catDirIsAbsolute = new Function('return (' + liftFunction('catDirIsAbsolute') + ')')();
const catSlug = new Function('return (' + liftFunction('catSlug') + ')')();
const arrUrlHint = new Function('return (' + liftConst('arrUrlHint') + ')')();

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}

// parseSchedText: stored schedule JSON is an array or nothing. Anything
// else - malformed text, a JSON object, a missing setting - reads as an
// empty list so the editor always renders.
ok(JSON.stringify(parseSchedText('[]')) === '[]', 'empty array parses');
ok(parseSchedText('[{"time":"08:00","action":"pause"}]')[0].time === '08:00', 'rows parse');
ok(parseSchedText('{"time":"08:00"}').length === 0, 'an object is not a schedule');
ok(parseSchedText('not json').length === 0, 'malformed JSON is empty');
ok(parseSchedText('').length === 0, 'empty string is empty');
ok(parseSchedText(null).length === 0, 'null is empty');
ok(parseSchedText(undefined).length === 0, 'undefined is empty');
{
  const input = '[{"time":"09:30","action":"speedlimit","value":"4M"}]';
  const parsed = parseSchedText(input);
  ok(JSON.stringify(parsed) === input, 'valid rows round-trip unchanged');
}

// schedActValue: only the three value-carrying actions show the value box.
for (const act of ['speedlimit', 'server_enable', 'server_disable']) {
  ok(schedActValue(act) === true, act + ' carries a value');
}
for (const act of ['pause', 'resume', 'quota_reset', '', undefined]) {
  ok(schedActValue(act) === false, String(act) + ' carries no value');
}

// patWarn: the daemon's two verdicts, each with its distinct "but not"
// wording, and silence for a healthy rule.
{
  const literal = patWarn('literal', 'match');
  ok(literal.includes('did not compile') && literal.includes('plain text'), 'literal match warns: ' + literal);
  const literalNot = patWarn('literal', 'not');
  ok(literalNot.includes('but not') && literalNot.includes('plain text'), 'literal not-match warns differently: ' + literalNot);
  ok(literal !== literalNot, 'the two literal warnings are not the same sentence');

  const all = patWarn('matches_everything', 'match');
  ok(all.includes('EVERY release') && all.includes('claims the whole queue'), 'everything match warns: ' + all);
  const allNot = patWarn('matches_everything', 'not');
  ok(allNot.includes('but not') && allNot.includes('switched off'), 'everything not-match warns: ' + allNot);
  ok(all !== allNot, 'the two everything warnings are not the same sentence');

  ok(patWarn('', 'match') === '', 'a clean match is silent');
  ok(patWarn(undefined, 'not') === '', 'a missing verdict is silent');
  ok(patWarn('other', 'match') === '', 'an unknown verdict is silent');
}

// catDirIsAbsolute: absolute paths are move destinations; plain names are
// subfolders. Windows drives and UNC shares count.
for (const p of ['/downloads', '\\share\\tv', 'C:\\TV', 'C:/TV', 'd:\\Movies']) {
  ok(catDirIsAbsolute(p) === true, p + ' is absolute');
}
for (const p of ['', 'movies', 'movies/anime', 'C:relative', 'sub\\dir']) {
  ok(catDirIsAbsolute(p) === false, p + ' is not absolute');
}

// catSlug: the same lowercase alnum runs joined by '-', as the daemon
// derives it. This value is what apps are offered and what releases are
// keyed under, so the shapes matter.
ok(catSlug('Formula 1') === 'formula-1', 'spaces become a separator');
ok(catSlug('  TV & Movies  ') === 'tv-movies', 'edge space and punctuation collapse');
ok(catSlug('a__b') === 'a-b', 'repeated punctuation is one dash');
ok(catSlug('Movies') === 'movies', 'case is lowered');
ok(catSlug('') === '', 'empty name is empty');
ok(catSlug('!!!') === '', 'punctuation-only name is empty');
ok(catSlug(null) === '', 'null name is empty');
ok(catSlug(undefined) === '', 'undefined name is empty');

// arrUrlHint: each app gets its own default port; anything else is Sonarr's.
ok(arrUrlHint('radarr') === 'http://192.168.1.40:7878', 'radarr hint');
ok(arrUrlHint('sonarr') === 'http://192.168.1.40:8989', 'sonarr hint');
ok(arrUrlHint('other') === 'http://192.168.1.40:8989', 'unknown kind falls back to sonarr');
ok(arrUrlHint(undefined) === 'http://192.168.1.40:8989', 'missing kind falls back to sonarr');

if (failed) { console.error(failed + ' settings-lists assertion(s) failed'); process.exit(1); }
console.log('settings-lists: all assertions passed');
