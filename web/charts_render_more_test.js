// More dashboard chart renderer coverage (`node web/charts_render_more_test.js`).
//
// charts_render_test.js already covers drawStacked/drawLines and the palette
// refresh. This pins the renderers that sit on top of drawArea and the two
// small canvases under the hero:
//   - drawArea: area + line mapping, and the in-bar spark path;
//   - drawSpeed: summary/rich axis furniture and the event overlay;
//   - drawRes: the four-line resource chart and its legend;
//   - drawHistogram: hidden until the interface switch and enough samples;
//   - drawVerifyHealth: unverified/clean/damaged timelines;
//   - drawEventMarks: phase shading and per-event ticks.
//
// Functions are lifted from charts.js, the same way charts_render_test.js
// does it, because the dashboard modules touch the DOM at load.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const chartsSrc = fs.readFileSync(
  path.join(__dirname, 'assets/dashboard/charts.js'), 'utf8');

function lift(name) {
  const at = chartsSrc.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no function ' + name + ' in charts.js');
  const i = chartsSrc.indexOf('{', at);
  let depth = 0;
  for (let j = i; j < chartsSrc.length; j++) {
    if (chartsSrc[j] === '{') depth++;
    else if (chartsSrc[j] === '}' && --depth === 0) return chartsSrc.slice(at, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

function liftObject(name) {
  const at = chartsSrc.indexOf('export const ' + name);
  if (at < 0) throw new Error('no const ' + name + ' in charts.js');
  const open = chartsSrc.indexOf('{', chartsSrc.indexOf('=', at));
  let depth = 0;
  for (let j = open; j < chartsSrc.length; j++) {
    if (chartsSrc[j] === '{') depth++;
    else if (chartsSrc[j] === '}' && --depth === 0) return chartsSrc.slice(open, j + 1);
  }
  throw new Error('unbalanced ' + name);
}

// ---- shared stubs -------------------------------------------------------
const getComputedStyleMock = () => ({
  getPropertyValue: () => '#4da3ff',
});
const css = () => '#4da3ff';
const visFit = (w, n) => Math.max(2, Math.min(n, Math.floor(w / 10)));
const fmtRate = (v) => (Number(v) || 0).toFixed(1) + ' MB/s';
const t = (key, fallback, args) => {
  let out = fallback == null ? key : String(fallback);
  if (args) {
    for (const [k, v] of Object.entries(args)) out = out.split('{' + k + '}').join(v);
  }
  return out;
};
const tn = (key, n, one, many, args) => {
  let out = String(n === 1 ? one : many).replace(/\{n\}/g, n);
  if (args) {
    for (const [k, v] of Object.entries(args)) out = out.split('{' + k + '}').join(v);
  }
  return out;
};

function dom(elements, hidden = false) {
  return {
    hidden,
    documentElement: {},
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
    body: { classList: { contains: () => false } },
  };
}

function makeCanvas(w, h, extra = {}) {
  const calls = {
    fillText: [], fill: 0, stroke: 0, clearRect: 0, fillRect: 0,
    arc: 0, save: 0, restore: 0, gradient: 0, dash: 0,
  };
  const ctx = {
    setTransform() {},
    clearRect() { calls.clearRect++; },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    fill() { calls.fill++; },
    stroke() { calls.stroke++; },
    fillRect() { calls.fillRect++; },
    arc() { calls.arc++; },
    save() { calls.save++; },
    restore() { calls.restore++; },
    setLineDash() { calls.dash++; },
    fillText(s) { calls.fillText.push(String(s)); },
    measureText(s) { return { width: String(s).length * 5 }; },
    createLinearGradient() { calls.gradient++; return { addColorStop() {} }; },
  };
  const cv = {
    width: 0,
    height: 0,
    getBoundingClientRect: () => ({ width: w, height: h }),
    getContext: () => ctx,
    parentElement: { offsetHeight: h, style: { display: '' } },
    closest: (sel) => (extra.closest ? extra.closest(sel) : null),
  };
  return { cv, calls };
}

// ---- drawArea -----------------------------------------------------------
function buildDrawArea(opts = {}) {
  const fn = new Function(
    'document', 'getComputedStyle', 'devicePixelRatio', 'innerHeight',
    'visFit', 'css', 'MOTION_OFF',
    [lift('fit'), lift('drawArea'), 'return drawArea;'].join('\n')
  );
  return fn(dom({}), getComputedStyleMock, 1, 900, visFit, css,
    Boolean(opts.motionOff));
}

{
  const drawArea = buildDrawArea();
  const { cv, calls } = makeCanvas(600, 120);
  const data = Array.from({ length: 60 }, (_, i) => i % 17);
  const map = drawArea(cv, data, '#112233', 0, 0);
  assert(map && typeof map.x === 'function' && typeof map.y === 'function',
    'drawArea: returns the coordinate mapping');
  assert.strictEqual(map.w, 600, 'drawArea: mapping carries the canvas width');
  assert.strictEqual(map.h, 120, 'drawArea: mapping carries the canvas height');
  assert(calls.clearRect === 1, 'drawArea: clears once');
  assert(calls.gradient === 1, 'drawArea: paints one gradient fill');
  assert(calls.fill >= 1 && calls.stroke >= 1,
    'drawArea: fills the area and strokes the line');

  const tiny = makeCanvas(600, 120);
  assert.strictEqual(drawArea(tiny.cv, [1], '#112233'), null,
    'drawArea: fewer than two samples has no mapping');
  assert.strictEqual(tiny.calls.gradient, 0,
    'drawArea: fewer than two samples paints no area');

  let idle = null;
  const bar = makeCanvas(300, 24, {
    closest: (sel) => sel === '.hdr-spark' ? {}
      : sel === '.hdr-speed'
        ? { classList: { toggle: (cls, on) => { idle = [cls, on]; } } }
        : null,
  });
  drawArea(bar.cv, [0, 0], '#112233', 0);
  assert.deepStrictEqual(idle, ['idle', true],
    'drawArea: an all-zero spark marks the header speed idle');
}

// ---- drawSpeed (summary + rich) ----------------------------------------
const EVENT_CLASS = new Function(
  'return (' + liftObject('EVENT_CLASS') + ');')();
const EVENT_STYLE = new Function(
  't', 'return (' + liftObject('EVENT_STYLE') + ');')(t);

function buildDrawSpeed(opts) {
  const documentMock = dom({ speedChart: opts.canvas.cv });
  const fn = new Function(
    'document', 'getComputedStyle', 'devicePixelRatio', 'innerHeight',
    'speedHist', 'pfHist', 'emaHist', 'sampleT', 'poolEvents',
    'linkPeak', 'linkPeakSrc', 'lineHint', 'MOTION_OFF',
    't', 'fmtRate', 'css', 'visFit', 'EVENT_CLASS', 'EVENT_STYLE',
    [
      lift('fit'), lift('chartDetail'), lift('pctOfPeak'),
      lift('drawArea'), lift('drawEventMarks'), lift('drawSpeed'),
      'return drawSpeed;',
    ].join('\n')
  );
  return fn(
    documentMock, getComputedStyleMock, 1, 900,
    opts.speedHist, opts.pfHist, opts.emaHist, opts.sampleT, opts.poolEvents,
    opts.linkPeak || 0, opts.linkPeakSrc || '', opts.lineHint || false,
    Boolean(opts.motionOff), t, fmtRate, css, visFit, EVENT_CLASS, EVENT_STYLE
  );
}

{
  const data = Array.from({ length: 40 }, (_, i) => 10 + Math.sin(i / 3) * 3);
  const summary = makeCanvas(600, 40);
  const drawSpeed = buildDrawSpeed({
    canvas: summary,
    speedHist: data,
    pfHist: data.map((v) => v / 2),
    emaHist: data.slice(),
    sampleT: data.map((_, i) => i * 1000),
    poolEvents: [],
  });
  drawSpeed(0);
  assert(summary.calls.clearRect >= 1, 'drawSpeed: clears the canvas');
  assert(summary.calls.fillText.some((s) => s.includes('peak')),
    'drawSpeed: the summary form names the peak');
  assert(summary.calls.stroke >= 1, 'drawSpeed: the summary trace is stroked');

  const rich = makeCanvas(700, 160);
  const richSpeed = buildDrawSpeed({
    canvas: rich,
    speedHist: data,
    pfHist: data.map(() => 0),
    emaHist: data.slice(),
    sampleT: data.map((_, i) => i * 1000),
    poolEvents: [],
    linkPeak: 100,
  });
  richSpeed(0);
  assert(rich.calls.fillText.some((s) => s.includes('%')),
    'drawSpeed: the rich form labels the anchored percentage axis');
  assert(rich.calls.dash >= 1,
    'drawSpeed: the 100% rule uses a dashed reference line');
}

// ---- drawRes ------------------------------------------------------------
function buildDrawRes(opts) {
  const documentMock = dom({
    rescard: opts.rescard,
    resChart: opts.canvas.cv,
  });
  const html = [];
  const fn = new Function(
    'document', 'getComputedStyle', 'devicePixelRatio', 'innerHeight',
    'resInfo', 'resHist', 't', 'fmtBytes', 'fmtMB', 'fmtRate',
    'css', 'visFit', 'setHtml', 'PERIOD',
    [
      lift('fit'), lift('chartDetail'), lift('drawLines'), lift('drawRes'),
      'return drawRes;',
    ].join('\n')
  );
  return {
    drawRes: fn(
      documentMock, getComputedStyleMock, 1, 900, opts.resInfo, opts.resHist,
      t, (n) => (Number(n) || 0).toFixed(0) + ' B',
      (mb) => (Number(mb) || 0).toFixed(1) + ' MiB', fmtRate, css, visFit,
      (id, markup) => html.push([id, markup]), 1
    ),
    html,
  };
}

{
  const canvas = makeCanvas(600, 120);
  let idle = null;
  const rescard = { classList: { toggle: (cls, on) => { idle = [cls, on]; } } };
  const resHist = {
    cpu: [10, 20, 30],
    ram: [100, 200, 150],
    dw: [0, 5, 2],
    net: [3, 6, 4],
  };
  const res = buildDrawRes({
    canvas, rescard, resHist,
    resInfo: {
      rss_budget: 1000, rss_bytes: 500, cpu_pct: 12,
      disk_total_bytes: 1e9, disk_free_bytes: 5e8,
    },
  });
  res.drawRes(0);
  assert.strictEqual(res.html.length, 1, 'drawRes: repaints the legend once');
  assert.strictEqual(res.html[0][0], 'resLegend',
    'drawRes: the legend goes into resLegend');
  const legend = res.html[0][1];
  assert(legend.includes('CPU') && legend.includes('RAM') && legend.includes('Net'),
    'drawRes: the legend carries the CPU/RAM/Net readings');
  assert(canvas.calls.stroke > 0, 'drawRes: the resource lines are stroked');
  assert.deepStrictEqual(idle, ['is-idle', false],
    'drawRes: recent network/disk traffic keeps the card out of idle');

  const none = buildDrawRes({
    canvas: makeCanvas(600, 120), rescard, resHist, resInfo: null,
  });
  none.drawRes(0);
  assert.strictEqual(none.html.length, 0,
    'drawRes: no resource payload paints no legend');
}

// ---- drawHistogram ------------------------------------------------------
function buildDrawHistogram(opts) {
  const documentMock = dom({ histChart: opts.canvas.cv });
  let synced = 0;
  const fn = new Function(
    'document', 'getComputedStyle', 'devicePixelRatio', 'innerHeight',
    'speedHist', 'localStorage', 't', 'fmtRate', 'css', 'syncHeroActive',
    [
      lift('fit'), lift('heroHist'), lift('drawHistogram'),
      'return drawHistogram;',
    ].join('\n')
  );
  return {
    drawHistogram: fn(
      documentMock, getComputedStyleMock, 1, 900, opts.speedHist,
      opts.localStorage, t, fmtRate, css, () => { synced++; }
    ),
    synced: () => synced,
  };
}

{
  const off = makeCanvas(400, 80);
  const hidden = buildDrawHistogram({
    canvas: off, speedHist: [1, 2], localStorage: {},
  });
  hidden.drawHistogram();
  assert.strictEqual(off.cv.parentElement.style.display, 'none',
    'drawHistogram: hidden while the interface switch is off');
  assert.strictEqual(hidden.synced(), 1,
    'drawHistogram: hiding still syncs the hero layout');
  assert.strictEqual(off.calls.clearRect, 0,
    'drawHistogram: nothing is painted while hidden');

  const samples = Array.from({ length: 30 }, (_, i) => 20 + (i * 7) % 40);
  const on = makeCanvas(400, 80);
  const shown = buildDrawHistogram({
    canvas: on, speedHist: samples, localStorage: { nzbfastHeroHist: '1' },
  });
  shown.drawHistogram();
  assert.strictEqual(on.cv.parentElement.style.display, '',
    'drawHistogram: shown with the switch on and enough samples');
  assert(on.calls.fillText.some((s) => s.includes('typical')),
    'drawHistogram: captions the typical speed');
  assert(on.calls.fill > 0, 'drawHistogram: the buckets are filled');
  assert.strictEqual(shown.synced(), 1, 'drawHistogram: syncing runs once');
}

// ---- drawVerifyHealth ---------------------------------------------------
function buildDrawVerifyHealth() {
  const canvas = makeCanvas(400, 60);
  const documentMock = dom({ vhChart: canvas.cv });
  const html = [];
  const vhSlots = Number((chartsSrc.match(/const VH_SLOTS\s*=\s*(\d+)/) || [])[1]);
  assert(vhSlots > 0, 'drawVerifyHealth: VH_SLOTS is defined in charts.js');
  const fn = new Function(
    'document', 'getComputedStyle', 'devicePixelRatio', 'innerHeight',
    't', 'tn', 'css', 'setHtml',
    [
      'let vhLast = null;',
      'const VH_SLOTS = ' + vhSlots + ';',
      lift('fit'), lift('drawVerifyHealth'),
      'return drawVerifyHealth;',
    ].join('\n')
  );
  return {
    drawVerifyHealth: fn(
      documentMock, getComputedStyleMock, 1, 900, t, tn, css,
      (id, markup) => html.push([id, markup])
    ),
    html,
    canvas,
  };
}

{
  const unverified = buildDrawVerifyHealth();
  unverified.drawVerifyHealth([
    { downloaded_bytes: 10, bad_blocks: null },
    { downloaded_bytes: 20, bad_blocks: null },
  ]);
  assert.strictEqual(unverified.canvas.cv.parentElement.style.display, 'none',
    'drawVerifyHealth: too few verified runs hides the timeline');
  assert.strictEqual(unverified.html[0][0], 'vhsum',
    'drawVerifyHealth: the summary still reports unverified downloads');
  assert(unverified.html[0][1].includes('not verified'),
    'drawVerifyHealth: the summary names the unverified count');
  assert.strictEqual(unverified.canvas.calls.fillRect, 0,
    'drawVerifyHealth: no bars are painted without verified runs');

  const clean = buildDrawVerifyHealth();
  clean.drawVerifyHealth([
    { downloaded_bytes: 10, bad_blocks: 0 },
    { downloaded_bytes: 20, bad_blocks: 0 },
    { downloaded_bytes: 30, bad_blocks: 0 },
  ]);
  assert.strictEqual(clean.canvas.cv.parentElement.style.display, 'none',
    'drawVerifyHealth: all-clean runs hide the bar chart');
  assert(clean.html[0][1].includes('verified clean'),
    'drawVerifyHealth: the summary says the runs were verified clean');
  assert.strictEqual(clean.canvas.calls.fillRect, 0,
    'drawVerifyHealth: clean runs paint no damage bars');

  const damaged = buildDrawVerifyHealth();
  damaged.drawVerifyHealth([
    { downloaded_bytes: 10, bad_blocks: 0 },
    { downloaded_bytes: 20, bad_blocks: 5 },
    { downloaded_bytes: 30, bad_blocks: 60 },
  ]);
  assert.strictEqual(damaged.canvas.cv.parentElement.style.display, '',
    'drawVerifyHealth: damaged runs show the bar chart');
  assert(damaged.html[0][1].includes('bad block'),
    'drawVerifyHealth: the summary counts the bad blocks');
  assert(damaged.canvas.calls.fillRect >= 3,
    'drawVerifyHealth: one bar per verified run');
}

// ---- drawEventMarks -----------------------------------------------------
function buildDrawEventMarks(poolEvents, sampleT) {
  return new Function(
    'poolEvents', 'sampleT', 'EVENT_CLASS', 'EVENT_STYLE', 'css', 't',
    lift('drawEventMarks') + '\nreturn drawEventMarks;'
  )(poolEvents, sampleT, EVENT_CLASS, EVENT_STYLE, css, t);
}

{
  const sampleT = Array.from({ length: 10 }, (_, i) => i * 1000);
  const poolEvents = [
    { kind: 'tail', at_ms: 2000 },
    { kind: 'drained', at_ms: 5000 },
    { kind: 'reconnect', at_ms: 7000 },
    { kind: 'rotate', at_ms: 8000 },
  ];
  const { cv, calls } = makeCanvas(600, 100);
  const drawEventMarks = buildDrawEventMarks(poolEvents, sampleT);
  drawEventMarks({ ctx: cv.getContext(), x: (i) => i * 10, h: 100, s0: 0 });
  assert.strictEqual(calls.save, 1, 'drawEventMarks: saves the context once');
  assert.strictEqual(calls.restore, 1, 'drawEventMarks: restores the context');
  assert(calls.fillRect >= 1, 'drawEventMarks: shades the tail phase');
  assert(calls.arc >= 2, 'drawEventMarks: draws a tick per event');
  assert(calls.stroke >= 3,
    'drawEventMarks: phase boundaries and event lines are stroked');

  const empty = makeCanvas(600, 100);
  buildDrawEventMarks([], sampleT)(
    { ctx: empty.cv.getContext(), x: (i) => i * 10, h: 100, s0: 0 });
  assert.strictEqual(empty.calls.save, 0,
    'drawEventMarks: an empty event ring paints nothing');
}

console.log('charts_render_more_test: ok');
