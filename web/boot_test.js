// Behaviour tests for the dashboard boot module (`node web/boot_test.js`).
//
// boot.js imports most of the dashboard, so the tests strip the import
// lines and evaluate the shipped source in a vm context where every import
// is a recording stub. That exercises the real control flow (async
// initUnitMode, the idxNavPill guards, and boot's English/catalogue races)
// without a browser or a module loader.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'assets/dashboard/boot.js'), 'utf8');

const IMPORTED = [
  'loadWatchlist', 'refreshWatchStatus', 'applyUnitMode', 'pollIdxStats',
  'relabelLimitOptions', 'tick', 'IS_RTL', 'UNIT_BITS', '_set_I18N', 'api',
  'applyI18n', 'helpHints', 'injectHelp', 't', 'IDX_COUNT', 'IDX_ON', 'LOCALE',
  'SPOT_ON', 'inSettings', 'loadBenchHist', 'fillVoices', 'renderSndEvents',
  'HIST_ROWS', '_set_HIST_ROWS', 'applyChipColor', 'applyHistColor',
  'colRelabel', 'installSync', 'layoutModeSync', 'renderCardMgr',
  'renderHiddenBar', 'refreshUsage', 'renderHistory', 'checkWelcome',
  'loadSetup', 'loadSettings', 'restoreAfterLangChange',
];

function defaultDocument() {
  return {
    documentElement: { lang: '', dir: '' },
    querySelectorAll: () => [],
    getElementById: () => null,
  };
}

function harness(overrides) {
  overrides = overrides || {};
  const events = [];
  const args = {};
  const fns = overrides.fns || {};
  const sb = {};
  for (const name of IMPORTED) {
    sb[name] = (...a) => {
      events.push(name);
      (args[name] = args[name] || []).push(a);
      if (fns[name]) return fns[name](...a);
    };
  }
  sb.helpHints = (...a) => {
    events.push('helpHints');
    (args.helpHints = args.helpHints || []).push(a);
    return fns.helpHints ? fns.helpHints(...a) : {};
  };
  Object.assign(sb, {
    IDX_ON: false,
    IDX_COUNT: 0,
    SPOT_ON: false,
    LOCALE: 'en',
    IS_RTL: false,
    UNIT_BITS: false,
    HIST_ROWS: 50,
    inSettings: false,
  }, overrides.constants || {});
  sb.api = (...a) => {
    events.push('api');
    (args.api = args.api || []).push(a);
    return overrides.api ? overrides.api(...a) : Promise.resolve({ config: { nzbfast: {} } });
  };
  sb.document = overrides.document || defaultDocument();
  sb.fetch = (...a) => {
    events.push('fetch');
    (args.fetch = args.fetch || []).push(a);
    return overrides.fetch ? overrides.fetch(...a) : Promise.reject(new Error('unexpected fetch'));
  };
  sb.setTimeout = (fn, ms) => {
    events.push('setTimeout');
    (args.setTimeout = args.setTimeout || []).push([fn, ms]);
    return overrides.setTimeout ? overrides.setTimeout(fn, ms) : 1;
  };
  sb.console = console;

  const src = SRC
    .replace(/^import .*;$/gm, '')
    .replace(/^export /gm, '');
  const exprs = '({initUnitMode,idxNavPill,init_boot,bootShell,startupPass,applyCatalogue,CATALOGUE_WAIT_MS})';
  const api = vm.runInNewContext(src + '\n;' + exprs, sb, { filename: 'boot.js' });
  return { api, events, args, sb };
}

const count = (events, name) => events.filter((e) => e === name).length;
const at = (events, name) => events.indexOf(name);
const flush = () => new Promise((r) => setTimeout(r, 0));

function navDocument(opts) {
  opts = opts || {};
  const calls = [];
  const navWall = opts.navWall === undefined
    ? { title: '', setAttribute: (k, v) => calls.push(['navWall.set', k, v]) }
    : opts.navWall;
  const lbl = opts.lbl === undefined
    ? { textContent: 'Wall', removeAttribute: (n) => calls.push(['lbl.remove', n]) }
    : opts.lbl;
  return {
    calls,
    navWall,
    lbl,
    doc: {
      documentElement: { lang: '', dir: '' },
      querySelectorAll: () => [],
      getElementById: (id) => (id === 'navWall' ? navWall : id === 'navWallLbl' ? lbl : null),
    },
  };
}

(async function main() {
  // ---- initUnitMode: one config fetch applies display preferences ------
  {
    const h = harness({
      constants: { UNIT_BITS: false, HIST_ROWS: 50 },
      api: async () => ({
        config: {
          nzbfast: {
            unit_bits: true,
            history_rows: 75,
            history_color_names: false,
            media_chip_color: false,
            shape_chip_color: false,
          },
        },
      }),
    });
    await h.api.initUnitMode();
    assert.deepStrictEqual(h.args.applyHistColor[0], [false], 'history colour names off');
    assert.deepStrictEqual(h.args.applyChipColor[0], [false, false], 'media+shape chip colours off');
    assert.deepStrictEqual(h.args._set_HIST_ROWS[0], [75], 'history row count applied');
    assert.deepStrictEqual(h.args.applyUnitMode[0], [true], 'bits preference applied');
    assert.strictEqual(count(h.events, 'relabelLimitOptions'), 0, 'applyUnitMode does its own relabel');
    assert.ok(at(h.events, '_set_HIST_ROWS') < at(h.events, 'renderHistory'),
      'rows are set before the history rebuild');
    assert.ok(at(h.events, 'applyHistColor') < at(h.events, 'applyUnitMode'),
      'width/colour preferences precede the unit flip');
    assert.strictEqual(count(h.events, 'tick'), 0,
      'initUnitMode does not start the startup pass itself');
  }

  // Match the current unit: only relabel the preset options.
  {
    const h = harness({
      constants: { UNIT_BITS: false, HIST_ROWS: 50 },
      api: async () => ({
        config: {
          nzbfast: { unit_bits: false, history_rows: 50, history_color_names: true },
        },
      }),
    });
    await h.api.initUnitMode();
    assert.deepStrictEqual(h.args.applyHistColor[0], [true], 'missing colour flag defaults on');
    assert.deepStrictEqual(h.args.applyChipColor[0], [true, true], 'missing chip flags default on');
    assert.deepStrictEqual(h.args.relabelLimitOptions[0], [], 'matching unit only relabels');
    assert.strictEqual(h.args.applyUnitMode, undefined, 'no unit flip when already matching');
    assert.strictEqual(h.args._set_HIST_ROWS, undefined, 'matching row count is left alone');
    assert.strictEqual(h.args.renderHistory, undefined, 'matching row count skips the rebuild');
  }

  // Missing config and a failed fetch both fall back to relabelling.
  {
    const h = harness({ api: async () => ({ config: {} }) });
    await h.api.initUnitMode();
    assert.strictEqual(h.args.relabelLimitOptions.length, 1, 'missing nzbfast config relabels');
    assert.strictEqual(h.args.applyHistColor, undefined, 'nothing to apply without config');
  }
  {
    const h = harness({ api: async () => { throw new Error('offline'); } });
    await h.api.initUnitMode();
    assert.strictEqual(h.args.relabelLimitOptions.length, 1, 'fetch failure relabels instead of throwing');
  }

  // ---- idxNavPill: only rename when the pill survives -----------------
  {
    const d = navDocument();
    const h = harness({
      document: d.doc,
      constants: { IDX_ON: false, IDX_COUNT: 2, SPOT_ON: false },
      fns: { t: (k, fallback) => fallback },
    });
    h.api.idxNavPill();
    assert.strictEqual(d.lbl.textContent, 'find', 'label becomes search-and-grab');
    assert.deepStrictEqual(d.calls, [['lbl.remove', 'data-i18n'],
      ['navWall.set', 'data-i18n-title', 'hdr.find.title']],
    'label loses its static key and the pill gains the new tooltip key');
    assert.strictEqual(d.navWall.title, 'Search for releases and grab them', 'tooltip replaced');
    assert.deepStrictEqual(h.args.t, [['hdr.find', 'find'], ['hdr.find.title', 'Search for releases and grab them']],
      'both strings resolve through t()');
  }
  {
    const d = navDocument();
    const h = harness({
      document: d.doc,
      constants: { IDX_ON: false, IDX_COUNT: 0, SPOT_ON: true },
      fns: { t: (k, fallback) => fallback },
    });
    h.api.idxNavPill();
    assert.strictEqual(d.lbl.textContent, 'find', 'spots alone still rename the pill');
  }
  {
    const d = navDocument();
    const h = harness({ document: d.doc, constants: { IDX_ON: false, IDX_COUNT: 0, SPOT_ON: false } });
    h.api.idxNavPill();
    assert.strictEqual(d.lbl.textContent, 'Wall', 'no surviving wall surface leaves the label');
    assert.deepStrictEqual(d.calls, [], 'nothing is restamped');
  }
  {
    const d = navDocument();
    const h = harness({ document: d.doc, constants: { IDX_ON: true, IDX_COUNT: 3 } });
    h.api.idxNavPill();
    assert.strictEqual(d.lbl.textContent, 'Wall', 'built-in indexer keeps the wall name');
  }
  {
    const h = harness({ constants: { IDX_ON: false, IDX_COUNT: 2 }, fns: { t: (k, f) => f } });
    h.api.idxNavPill();
    assert.deepStrictEqual(h.args.t, undefined, 'missing nav element is a no-op');
  }

  // ---- init_boot: English boots inline, one startup pass --------------
  {
    const h = harness({ constants: { LOCALE: 'en', inSettings: true }, fns: { t: (k, f) => f } });
    h.api.init_boot();
    assert.strictEqual(h.sb.document.documentElement.lang, '', 'English leaves <html lang> alone');
    assert.strictEqual(count(h.events, 'fetch'), 0, 'English fetches no catalogue');
    assert.strictEqual(at(h.events, 'injectHelp') < at(h.events, 'pollIdxStats'), true,
      'bootShell paints before the startup pass');
    for (const name of ['pollIdxStats', 'loadWatchlist', 'refreshWatchStatus', 'loadBenchHist',
      'refreshUsage', 'loadSetup', 'loadSettings', 'tick']) {
      assert.strictEqual(count(h.events, name), 1, name + ' runs exactly once');
    }
    assert.ok(at(h.events, 'loadSetup') < at(h.events, 'loadSettings'), 'settings load after setup');
    assert.ok(at(h.events, 'loadSettings') < at(h.events, 'tick'), 'tick is last');
    const last = h.args.setTimeout[h.args.setTimeout.length - 1];
    assert.strictEqual(last[0], h.sb.restoreAfterLangChange, 'restore is scheduled');
    assert.strictEqual(last[1], 0, 'restore runs at the first tick');
  }

  // Non-English catalogue wins the race: stamp lang/dir, apply, boot once.
  {
    const catalogue = { hello: 'Bonjour' };
    const h = harness({
      constants: { LOCALE: 'fr', IS_RTL: false },
      fns: { t: (k, f) => f },
      fetch: () => Promise.resolve({ ok: true, json: async () => catalogue }),
    });
    h.api.init_boot();
    assert.strictEqual(h.sb.document.documentElement.lang, 'fr', 'lang stamped synchronously');
    assert.strictEqual(h.sb.document.documentElement.dir, '', 'LTR page is not mirrored');
    assert.deepStrictEqual(h.args.fetch[0], ['/i18n/fr.json'], 'fetches this locale catalogue');
    await flush();
    assert.deepStrictEqual(h.args._set_I18N[0], [catalogue], 'catalogue installed before boot');
    assert.ok(at(h.events, '_set_I18N') < at(h.events, 'pollIdxStats'),
      'translation lands before the startup pass');
    assert.strictEqual(count(h.events, 'pollIdxStats'), 1, 'catalogue path boots once');
    assert.strictEqual(count(h.events, 'restoreAfterLangChange'), 0,
      'restore is deferred through setTimeout, not called inline');
  }

  // RTL locales mirror on the first paint.
  {
    const h = harness({
      constants: { LOCALE: 'he', IS_RTL: true },
      fetch: () => Promise.resolve({ ok: true, json: async () => ({}) }),
    });
    h.api.init_boot();
    assert.strictEqual(h.sb.document.documentElement.lang, 'he', 'RTL lang stamped');
    assert.strictEqual(h.sb.document.documentElement.dir, 'rtl', 'RTL dir stamped');
    await flush();
  }

  // Stalled catalogue: fall back in English immediately, apply the late
  // catalogue whenever it lands, and never fire the startup burst twice.
  {
    let resolveCat;
    const catPromise = new Promise((res) => { resolveCat = res; });
    const late = { hello: 'Bonjour' };
    const h = harness({
      constants: { LOCALE: 'fr', IS_RTL: false },
      fns: { t: (k, f) => f },
      fetch: () => catPromise,
      setTimeout: (fn, ms) => { if (ms === h.api.CATALOGUE_WAIT_MS) fn(); return 1; },
    });
    h.api.init_boot();
    await flush();
    assert.strictEqual(count(h.events, 'pollIdxStats'), 1, 'fallback boots straight away');
    assert.strictEqual(h.args._set_I18N, undefined, 'no catalogue yet');
    assert.deepStrictEqual(h.args.fetch[0], ['/i18n/fr.json'], 'the fetch is still in flight');

    resolveCat({ ok: true, json: async () => late });
    await flush();
    assert.deepStrictEqual(h.args._set_I18N[0], [late], 'late catalogue is applied when it lands');
    assert.strictEqual(count(h.events, 'pollIdxStats'), 1, 'late apply does not rerun startupPass');
    assert.strictEqual(count(h.events, 'restoreAfterLangChange'), 0, 'restore stays deferred');
    const restore = h.args.setTimeout.filter(([fn]) => fn === h.sb.restoreAfterLangChange);
    assert.strictEqual(restore.length, 1, 'restore scheduled exactly once');
  }

  console.log('boot_test: ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
