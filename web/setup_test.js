// Unit tests for the setup module's pure helpers (`node web/setup_test.js`).
//
// No runner and no build step: each helper is lifted out of the shipped
// module and evaluated against small browser-shaped stubs, so the test
// pins the code that actually ships instead of a copy that can drift.
const fs = require('fs');

const page = fs.readFileSync(__dirname + '/assets/dashboard/setup.js', 'utf8');

function liftFunction(name) {
  const at = page.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in setup.js');
  let i = page.indexOf('{', at), depth = 0;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}' && --depth === 0) return page.slice(at, j + 1);
  }
  throw new Error('unbalanced body for ' + name);
}

function liftConst(name) {
  const m = new RegExp('(?:export\\s+)?const\\s+' + name + '\\s*=').exec(page);
  if (!m) throw new Error('no const ' + name + ' in setup.js');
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

// `t` fills placeholders from the English default, like a browser with no
// catalogue loaded.
const t = (k, d, v) => String(d).replace(/\{(\w+)\}/g, (m, n) => (v && n in v) ? v[n] : m);

const presetName = new Function('t', 'return (' + liftConst('presetName') + ')')(t);

let els = {};
const document = { getElementById: id => els[id] || null };
const roleValueText = new Function('document', 't',
  'return (' + liftFunction('roleValueText') + ')')(document, t);
const roleRowLabel = new Function('document',
  'return (' + liftFunction('roleRowLabel') + ')')(document);
const roleCurrent = new Function('document',
  'return (' + liftFunction('roleCurrent') + ')')(document);
const roleWant = new Function('document',
  'return (' + liftFunction('roleWant') + ')')(document);

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}

// presetSig: every stored appearance key participates, in LOOK_KEYS order,
// with empty strings standing in for absent keys. Two states that differ
// only in one key must produce different signatures.
{
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  const sig = new Function('LOOK_KEYS', 'localStorage',
    'return (' + liftFunction('presetSig') + ')')(['theme', 'accent'], localStorage);
  ok(sig() === '\u0001\u0001\u0001', 'absent keys are empty fields: ' + JSON.stringify(sig()));
  store.theme = 'dark';
  store.accent = 'blue';
  store.uiCompact = '1';
  store.layoutPrefs = '{"hidden":["x"]}';
  ok(sig() === 'dark\u0001blue\u00011\u0001{"hidden":["x"]}',
    'signature follows LOOK_KEYS then compact then layout: ' + JSON.stringify(sig()));
  store.uiCompact = '0';
  ok(sig() !== 'dark\u0001blue\u00011\u0001{"hidden":["x"]}', 'changing compact moves the signature');
  delete store.accent;
  ok(sig().split('\u0001')[1] === '', 'a removed key reads as empty, not as null');
}

// presetName: the three shipped looks, with anything else falling back to Full.
ok(presetName('classic') === 'Classic', 'classic name');
ok(presetName('dense') === 'Dense', 'dense name');
ok(presetName('full') === 'Full', 'full name');
ok(presetName('other') === 'Full', 'unknown preset falls back to Full');

// roleValueText: a select answers with its own option text, trimmed; a
// checkbox with on/off; anything else with its string value or "not set".
{
  els = { cat: { tagName: 'SELECT', options: [
    { value: 'tv', textContent: ' TV shows ' },
    { value: 'movies', textContent: 'Movies' },
  ] } };
  ok(roleValueText('cat', 'movies') === 'Movies', 'select uses option text');
  ok(roleValueText('cat', 'tv') === 'TV shows', 'select text is trimmed');
  ok(roleValueText('cat', 'gone') === 'gone', 'unmatched select value passes through');

  els = { tick: { tagName: 'INPUT', type: 'checkbox' } };
  ok(roleValueText('tick', 1) === 'on', 'checkbox 1 is on');
  ok(roleValueText('tick', true) === 'on', 'checkbox true is on');
  ok(roleValueText('tick', '1') === 'on', 'checkbox "1" is on');
  ok(roleValueText('tick', 0) === 'off', 'checkbox 0 is off');
  ok(roleValueText('tick', '0') === 'off', 'checkbox "0" is off');

  els = { text: { tagName: 'INPUT', type: 'text' } };
  ok(roleValueText('text', 'abc') === 'abc', 'text value passes through');
  ok(roleValueText('text', 0) === '0', 'numeric zero is not empty');
  ok(roleValueText('text', '') === 'not set', 'empty string is not set');
  ok(roleValueText('text', null) === 'not set', 'null is not set');
  ok(roleValueText('missing', undefined) === 'not set', 'missing control with undefined is not set');
}

// roleRowLabel: the control's own accessible name, trimmed, else fallback.
{
  els = { a: { getAttribute: n => (n === 'aria-label' ? '  Connections  ' : null) } };
  ok(roleRowLabel('a', 'fallback') === 'Connections', 'aria-label label is trimmed');
  els = { a: { getAttribute: () => '   ' } };
  ok(roleRowLabel('a', 'fallback') === 'fallback', 'whitespace label falls back');
  els = { a: { getAttribute: () => null } };
  ok(roleRowLabel('a', 'fallback') === 'fallback', 'missing label falls back');
  els = {};
  ok(roleRowLabel('missing', 'fallback') === 'fallback', 'missing control falls back');
}

// roleCurrent/roleWant: both sides compare in the control's own shape.
{
  els = { c: { type: 'checkbox' } };
  ok(roleCurrent({ c: 1 }, { k: 'c', id: 'c' }) === 1, 'current checkbox true is 1');
  ok(roleCurrent({ c: '1' }, { k: 'c', id: 'c' }) === 1, 'current checkbox "1" is 1');
  ok(roleCurrent({ c: 0 }, { k: 'c', id: 'c' }) === 0, 'current checkbox false is 0');
  ok(roleWant({ id: 'c', v: true }) === 1, 'want checkbox true is 1');
  ok(roleWant({ id: 'c', v: 0 }) === 0, 'want checkbox false is 0');

  els = { t: { type: 'text' } };
  ok(roleCurrent({ t: 42 }, { k: 't', id: 't' }) === '42', 'current text is a string');
  ok(roleCurrent({ t: null }, { k: 't', id: 't' }) === '', 'current null is empty');
  ok(roleCurrent({}, { k: 't', id: 't' }) === '', 'current undefined is empty');
  ok(roleWant({ id: 't', v: 42 }) === '42', 'want text is a string');
}

if (failed) { console.error(failed + ' setup assertion(s) failed'); process.exit(1); }
console.log('setup: all assertions passed');
