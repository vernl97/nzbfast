// Behaviour tests for the dashboard env module (`node web/env_test.js`).
//
// env.js is an ES module whose top-level constants are derived from the
// document, localStorage and navigator at parse time, so the tests lift the
// shipped source into an isolated vm context (export keywords stripped) and
// give it stubbed globals. That keeps a single source of truth: there is no
// copy of the locale resolver here to drift from the one that ships.
//
// Pinned here:
//   - LOCALE precedence (saved choice → daemon default → navigator) and the
//     alias table (no/nn → nb, sh → sr), primary-subtag reduction, and the
//     placeholder/unknown fallbacks;
//   - the catalogue metadata (LOCALES / LOCALE_NAMES / RTL_LOCALES);
//   - init_env's no-flash DOM/storage effects: the manual's wallNav flag,
//     the noidx/nowatch classes and hidden wall pill, and the macapp class.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'assets/dashboard/env.js'), 'utf8');

function loadEnv(opts) {
  opts = opts || {};
  const htmlClasses = [];
  const bodyClasses = [];
  const storage = [];
  const navWall = opts.navWall === undefined ? { style: { display: '' } } : opts.navWall;
  const documentMock = {
    documentElement: {
      dataset: opts.dataset || {},
      classList: { add: (c) => htmlClasses.push(c) },
    },
    body: { classList: { add: (c) => bodyClasses.push(c) } },
    getElementById: (id) => (id === 'navWall' ? navWall : null),
  };
  const localStorageMock = {
    nzbfastLocale: opts.saved,
    setItem: (k, v) => storage.push([k, v]),
  };
  const sandbox = {
    document: documentMock,
    localStorage: localStorageMock,
    navigator: { language: opts.language || 'en', userAgent: opts.userAgent || '' },
  };
  const src = SRC.replace(/^export /gm, '') +
    '\n;({DAEMON_LOCALE,IDX_ON,IDX_COUNT,SPOT_ON,WATCH_OK,LOCALES,LOCALE_NAMES,RTL_LOCALES,LOCALE,init_env})';
  const api = vm.runInNewContext(src, sandbox, { filename: 'env.js' });
  return { api, htmlClasses, bodyClasses, storage, navWall };
}

// ---- LOCALE resolution -------------------------------------------------
{
  assert.strictEqual(loadEnv({ language: 'xx-YY' }).api.LOCALE, 'en',
    'unknown navigator language falls back to en');
  assert.strictEqual(loadEnv({ saved: 'not-a-locale', language: 'zz' }).api.LOCALE, 'en',
    'unknown saved choice does not win');
}

// Aliases: Norwegian variants all land on the Bokmål catalogue.
for (const tag of ['no', 'nn', 'no-NO', 'nn_NO']) {
  assert.strictEqual(loadEnv({ language: tag }).api.LOCALE, 'nb',
    tag + ': Norwegian alias resolves to nb');
}
assert.strictEqual(loadEnv({ language: 'sh-RS' }).api.LOCALE, 'sr',
  'sh alias resolves to sr');

// Primary subtag, case-insensitive, both separators.
for (const tag of ['PT_BR', 'pt-BR', 'PT-br']) {
  assert.strictEqual(loadEnv({ language: tag }).api.LOCALE, 'pt',
    tag + ': reduces to primary subtag');
}
assert.strictEqual(loadEnv({ saved: 'DE-de' }).api.LOCALE, 'de',
  'saved choice is normalised the same way');

// Precedence: saved > daemon > navigator.
assert.strictEqual(
  loadEnv({ saved: 'fr', dataset: { locale: 'de' }, language: 'ja' }).api.LOCALE, 'fr',
  'saved choice beats daemon and navigator');
assert.strictEqual(
  loadEnv({ dataset: { locale: 'de' }, language: 'ja' }).api.LOCALE, 'de',
  'daemon default beats navigator');
assert.strictEqual(
  loadEnv({ saved: 'zz', dataset: { locale: 'de' }, language: 'ja' }).api.LOCALE, 'de',
  'unknown saved choice falls through to daemon');
assert.strictEqual(
  loadEnv({ saved: '', dataset: { locale: '' }, language: 'sv-SE' }).api.LOCALE, 'sv',
  'navigator is the last real source');
assert.strictEqual(
  loadEnv({ dataset: { locale: '__NZBFAST_LOCALE__' }, language: 'fi' }).api.LOCALE, 'fi',
  'unreplaced serve-time placeholder is ignored');
assert.strictEqual(
  loadEnv({ saved: 'en-GB' }).api.LOCALE, 'en',
  'regional English reduces to en');

// ---- catalogue metadata ------------------------------------------------
{
  const { api } = loadEnv({});
  assert.deepStrictEqual(Array.from(api.RTL_LOCALES), ['he', 'ar', 'fa'], 'RTL locale list');
  assert.strictEqual(api.LOCALE_NAMES.en.length, 1, 'en has no English translation column');
  assert.deepStrictEqual(Array.from(api.LOCALE_NAMES.fr), ['Français', 'French'], 'fr native + English');
  for (const code of api.LOCALES) {
    assert.ok(Array.isArray(api.LOCALE_NAMES[code]),
      'LOCALE_NAMES has an entry for ' + code);
    assert.ok(api.LOCALE_NAMES[code].length >= 1, code + ' has a native name');
  }
  for (const code of api.LOCALES) {
    const file = code === 'en' ? 'en.reference.json' : code + '.json';
    assert.ok(fs.existsSync(path.join(__dirname, 'i18n', file)),
      'LOCALES entry ' + code + ' has a shipped catalogue');
  }
  assert.strictEqual(new Set(api.LOCALES).size, api.LOCALES.length, 'LOCALES has no duplicates');
}

// ---- stamped feature tokens -------------------------------------------
{
  assert.strictEqual(loadEnv({}).api.IDX_ON, true, 'missing index token means on');
  assert.strictEqual(loadEnv({ dataset: { index: '1' } }).api.IDX_ON, true, 'index=1 is on');
  assert.strictEqual(loadEnv({ dataset: { index: '0' } }).api.IDX_ON, false, 'index=0 is off');
  assert.strictEqual(loadEnv({ dataset: { indexers: '3' } }).api.IDX_COUNT, 3, 'indexer count parsed');
  assert.strictEqual(loadEnv({ dataset: { indexers: 'abc' } }).api.IDX_COUNT, 0, 'junk count is 0');
  assert.strictEqual(loadEnv({ dataset: { spots: '1' } }).api.SPOT_ON, true, 'spots=1 is on');
  assert.strictEqual(loadEnv({ dataset: { spots: 'true' } }).api.SPOT_ON, false, 'only 1 turns spots on');
}

// WATCH_OK: local index, third-party accounts, or spots keep the watchlist.
{
  const combos = [
    [{}, true],
    [{ index: '0' }, false],
    [{ index: '0', indexers: '2' }, true],
    [{ index: '0', spots: '1' }, true],
  ];
  for (const [dataset, want] of combos) {
    assert.strictEqual(loadEnv({ dataset }).api.WATCH_OK, want,
      'WATCH_OK for ' + JSON.stringify(dataset));
  }
}

// ---- init_env DOM/storage effects -------------------------------------
{
  const h = loadEnv({});
  h.api.init_env();
  assert.deepStrictEqual(h.storage, [['nzbfast.wallNav', '1']], 'wallNav flag written for index-on');
  assert.deepStrictEqual(h.bodyClasses, [], 'index-on adds no hiding classes');
  assert.strictEqual(h.navWall.style.display, '', 'index-on leaves the wall pill visible');
}

{
  const h = loadEnv({ dataset: { index: '0', indexers: '0', spots: '' } });
  h.api.init_env();
  assert.deepStrictEqual(h.storage, [['nzbfast.wallNav', '0']], 'wallNav flag is 0 with no wall source');
  assert.deepStrictEqual(h.bodyClasses, ['noidx', 'nowatch'], 'no index and no alternatives hide the watchlist');
  assert.strictEqual(h.navWall.style.display, 'none', 'wall pill is hidden');
}

{
  const h = loadEnv({ dataset: { index: '0', indexers: '2' } });
  h.api.init_env();
  assert.deepStrictEqual(h.storage, [['nzbfast.wallNav', '1']], 'indexer accounts keep wallNav on');
  assert.deepStrictEqual(h.bodyClasses, ['noidx'], 'indexer accounts keep the watchlist');
  assert.strictEqual(h.navWall.style.display, '', 'wall pill stays visible');
}

{
  const h = loadEnv({ dataset: { index: '0', spots: '1' } });
  h.api.init_env();
  assert.deepStrictEqual(h.storage, [['nzbfast.wallNav', '1']], 'spots keep wallNav on');
  assert.deepStrictEqual(h.bodyClasses, ['noidx'], 'spots keep the watchlist');
}

// macapp marker: exactly the wrapper UA token, with the leading space and
// trailing slash the shipped regex requires.
{
  const h = loadEnv({ userAgent: 'Mozilla/5.0 NzbFastApp/1.2.3' });
  h.api.init_env();
  assert.deepStrictEqual(h.htmlClasses, ['macapp'], 'wrapper UA adds the macapp class');
}
{
  const h = loadEnv({ userAgent: 'Mozilla/5.0 Safari/605.1.15' });
  h.api.init_env();
  assert.deepStrictEqual(h.htmlClasses, [], 'plain Safari does not add macapp');
}

console.log('env_test: ok');
