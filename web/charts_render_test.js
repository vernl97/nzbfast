// Charts render + palette refresh gate (`node web/charts_render_test.js`).
//
// Pins what the dashboard charts got wrong at their seams:
//   - the time axis labelled "now" through `window.t` (undefined: there is
//     no global t), and drawLines' loop variable `t` shadowed the imported
//     helper - so the label threw or was lost;
//   - drawStacked/drawLines do paint with a plain canvas 2D context;
//   - the identity palette PC is refreshed IN PLACE when --id0..--id5
//     move, because charts.js/queue.js/modals.js index the exported array;
//   - the login form falls back to POST, so a JS failure never leaks a
//     password into a GET query string.
//
// Functions are lifted from the modules the way visfit_test.js does it:
// the dashboard modules import each other and touch the DOM at load, so
// requiring them in Node is not an option.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WEB = __dirname;
const chartsSrc = fs.readFileSync(path.join(WEB, 'assets/dashboard/charts.js'), 'utf8');
const coreSrc = fs.readFileSync(path.join(WEB, 'assets/dashboard/core.js'), 'utf8');
const i18nSrc = fs.readFileSync(path.join(WEB, 'assets/dashboard/i18n.js'), 'utf8');

function lift(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name);
  const i = src.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

function stripComments(s) {
  return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

// ---- no `window.t` anywhere in charts.js --------------------------------
assert(
  !/\bwindow\s*\.\s*t\s*\(/.test(stripComments(chartsSrc)),
  'charts.js: the time axis must call the imported t(), not window.t()'
);

const FIT_MIN = Number((coreSrc.match(/const FIT_MIN = (\d+);/) || [])[1]);
const PERIOD = Number((coreSrc.match(/const PERIOD = (\d+);/) || [])[1]);
assert(FIT_MIN >= 2, 'FIT_MIN is defined in core.js');
assert(PERIOD > 0, 'PERIOD is defined in core.js');

// ---- a canvas 2D context that records what was asked of it --------------
function makeCanvas(w, h) {
  const calls = { fillText: [], fill: 0, stroke: 0, clearRect: 0 };
  const ctx = {
    setTransform() {},
    clearRect() { calls.clearRect++; },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    fill() { calls.fill++; },
    stroke() { calls.stroke++; },
    fillText(s) { calls.fillText.push(String(s)); },
    measureText(s) { return { width: String(s).length * 5 }; },
  };
  const cv = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ width: w, height: h }),
    getContext: () => ctx,
    parentElement: { offsetHeight: h },
  };
  return { cv, calls };
}

// ---- build drawStacked/drawLines with real fit/css/chartDetail/t --------
function buildCharts(cssMap) {
  const root = { nodeType: 1 };
  const documentMock = { hidden: false, documentElement: root };
  const getComputedStyleMock = (el) => ({
    getPropertyValue: (name) =>
      el === root && cssMap.has(name) ? cssMap.get(name) : '#808080',
  });
  const provHist = {
    srvA: Array.from({ length: 80 }, (_, i) => Math.round(5 + 5 * Math.sin(i / 5))),
    srvB: Array.from({ length: 80 }, (_, i) => Math.round(3 + 3 * Math.cos(i / 7))),
  };
  const PC = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666'];
  const fn = new Function(
    'document',
    'getComputedStyle',
    'devicePixelRatio',
    'innerHeight',
    'provHist',
    'PC',
    'I18N',
    'i18n',
    'fmtRate',
    'FIT_MIN',
    'PERIOD',
    [
      lift(chartsSrc, 'fit'),
      lift(chartsSrc, 'chartDetail'),
      lift(chartsSrc, 'drawStacked'),
      lift(chartsSrc, 'drawLines'),
      lift(coreSrc, 'css'),
      lift(i18nSrc, 't'),
      lift(coreSrc, 'visFit'),
      'return { drawStacked, drawLines };',
    ].join('\n')
  );
  return fn(
    documentMock,
    getComputedStyleMock,
    1,
    900,
    provHist,
    PC,
    {},
    {
      dict: {},
      t(k, en, p) {
        let s = en;
        if (p) for (const [a, b] of Object.entries(p)) s = s.split('{' + a + '}').join(b);
        return s;
      },
    },
    (v) => (Number(v) || 0).toFixed(1) + ' MB/s',
    FIT_MIN,
    PERIOD
  );
}

const cssMap = new Map();
const { drawStacked, drawLines } = buildCharts(cssMap);

// ---- drawStacked: paints one fill per provider, labels "now" ------------
{
  const st = makeCanvas(600, 140);
  drawStacked(st.cv, ['srvA', 'srvB'], 0);
  assert(st.calls.fillText.includes('now'), 'drawStacked: labels the right edge "now"');
  assert(st.calls.fill >= 2, 'drawStacked: one filled area per provider row');
  assert(st.calls.stroke >= 3, 'drawStacked: grid and time ticks are stroked');
}

// ---- drawLines: strokes every series and labels "now" -------------------
{
  const ln = makeCanvas(600, 120);
  const series = [{
    data: Array.from({ length: 80 }, (_, i) => (i * 2) % 100),
    color: '#123456',
    cap: '100 MB/s',
  }];
  drawLines(ln.cv, series, 0);
  assert(ln.calls.fillText.includes('now'), 'drawLines: labels the right edge "now"');
  assert(ln.calls.fillText.includes('100 MB/s'), 'drawLines: prints the series cap');
  assert(ln.calls.stroke >= 4, 'drawLines: grid, ticks and the series line are stroked');
}

// ---- refreshPalette: rewrites PC in place -------------------------------
function buildRefreshPalette() {
  return new Function(
    'PC',
    'document',
    'getComputedStyle',
    [
      lift(coreSrc, 'paletteNow'),
      lift(coreSrc, 'refreshPalette'),
      'return refreshPalette;',
    ].join('\n')
  );
}

{
  const next = new Map([
    ['--id0', '#010101'],
    ['--id1', '#020202'],
    ['--id2', '#030303'],
    ['--id3', '#040404'],
    ['--id4', '#050505'],
    ['--id5', '#060606'],
  ]);
  const PC = ['old0', 'old1', 'old2', 'old3', 'old4', 'old5'];
  const refreshPalette = buildRefreshPalette()(
    PC,
    { documentElement: {} },
    () => ({ getPropertyValue: (name) => next.get(name) || '' })
  );
  refreshPalette();
  assert.strictEqual(PC.length, 6, 'refreshPalette: keeps the six-slot array');
  assert.deepStrictEqual(
    PC,
    ['#010101', '#020202', '#030303', '#040404', '#050505', '#060606'],
    'refreshPalette: picks up the new --id* values in place'
  );
}

// A DOM-less sandbox (the Node tests) must be a no-op, not a throw.
{
  const PC = ['old0', 'old1', 'old2', 'old3', 'old4', 'old5'];
  const refreshPalette = buildRefreshPalette()(PC, undefined, undefined);
  assert.doesNotThrow(() => refreshPalette(), 'refreshPalette: safe with no document');
  assert.deepStrictEqual(PC, ['', '', '', '', '', ''],
    'refreshPalette: no DOM reads as empty tokens');
}

// ---- login form: POST fallback, never a GET query string ----------------
{
  const login = fs.readFileSync(path.join(WEB, 'login.html'), 'utf8');
  const form = login.match(/<form\b[^>]*\bid="f"[^>]*>/i);
  assert(form, 'login.html: has a <form id="f" ...>');
  assert(/\bmethod\s*=\s*"post"/i.test(form[0]),
    'login.html: the sign-in form posts');
  assert(/\baction\s*=\s*"\/login"/i.test(form[0]),
    'login.html: the sign-in form posts to /login');
}

console.log('charts_render_test: ok');
