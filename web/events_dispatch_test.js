// Unit tests for the dashboard's delegated bubble dispatcher
// (`node web/events_dispatch_test.js`).
//
// events.js is a browser module: importing it pulls in the rest of the
// dashboard, which reads document/navigator/localStorage at module load.
// Like web/wall_module_test.js we install minimal globals first, then import
// the shipped module and exercise the exported dispatcher with plain fake
// elements. No DOM implementation and no third-party packages are involved.
//
// Frozen semantics pinned here:
//  - dynamic (data-act / data-ev-*) runs before static (data-sh-*) on the
//    same element; the walk then visits each parent in turn
//  - this inside a handler is the element carrying the attribute
//  - returning false calls preventDefault
//  - data-stop is honoured only on an element with a dynamic attribute
//    (data-act / data-ev-*), keyed by dataset truthiness; it returns before
//    that element's static handler and before the parent walk
//  - a handler setting event.cancelBubble ends the walk
//  - unknown action/static keys are no-ops
//  - malformed JSON in a *-args attribute yields []
//  - click, change/input and contextmenu each use their own attribute pair

const path = require('path');
const { pathToFileURL } = require('url');

let failed = 0;
function ok(cond, what) {
  if (cond) return;
  failed++;
  console.error('FAIL: ' + what);
}
function eq(got, want, what) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + g + '\n  want ' + w);
}

// ---- minimal browser globals --------------------------------------------
function stubNode() {
  return {
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    appendChild() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}
const documentElement = stubNode();
documentElement.lang = 'en';
documentElement.dir = '';

Object.defineProperty(globalThis, 'localStorage', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'en-US', userAgent: 'node' }, configurable: true,
});
globalThis.document = {
  documentElement,
  body: stubNode(),
  head: stubNode(),
  hidden: false,
  readyState: 'complete',
  cookie: '',
  createElement() { return stubNode(); },
  createTextNode() { return {}; },
  getElementById() { return stubNode(); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  removeEventListener() {},
};
globalThis.window = globalThis;
globalThis.HTMLInputElement = class {};
globalThis.HTMLTextAreaElement = class {};
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
globalThis.setInterval = () => 0;
globalThis.setTimeout = () => 0;
globalThis.location = { href: 'http://localhost/', reload() {} };

// ---- fake elements and events -------------------------------------------
function camel(name) {
  return name.replace(/^data-/, '').replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}
class El {
  constructor(attrs = {}, parent = null) {
    this.nodeType = 1;
    this.parentElement = parent;
    this.attrs = attrs;
    this.dataset = {};
    for (const [k, v] of Object.entries(attrs)) this.dataset[camel(k)] = v;
  }
  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name);
  }
}
function evt(target) {
  return {
    target,
    cancelBubble: false,
    defaultPrevented: false,
    stopPropagation() { this.cancelBubble = true; },
    preventDefault() { this.defaultPrevented = true; },
  };
}

(async () => {
  const mod = await import(pathToFileURL(
    path.join(__dirname, 'assets', 'dashboard', 'events.js')
  ).href);
  const { dispatchBubbleEvent: dispatch, parseArgs } = mod;

  // Dynamic before static on the same element, then the same pair on the
  // parent: a button inside a row must not reorder the row's handlers.
  {
    const calls = [];
    const outer = new El({ 'data-act': 'hit', 'data-args': '["x"]', 'data-sh-click': 'row' });
    const inner = new El({ 'data-act': 'hit', 'data-args': '["x"]', 'data-sh-click': 'row' }, outer);
    const dyn = { hit(event, args) { calls.push(['dyn', this, args]); } };
    const sh = { click: { row(event) { calls.push(['static', this]); } } };
    dispatch(evt(inner), 'click', dyn, sh);
    eq(calls.map(c => c[0]), ['dyn', 'static', 'dyn', 'static'], 'nested order: dyn/static then parent dyn/static');
    ok(calls[0][1] === inner && calls[1][1] === inner, 'same-element this: inner element');
    ok(calls[2][1] === outer && calls[3][1] === outer, 'parent this: outer element');
    eq(calls[0][2], ['x'], 'data-args JSON reaches dynamic handler');
  }

  // Legacy data-stop contract: only an element with a dynamic attribute
  // honours it, and it returns straight after the dynamic handler. The
  // same-element static handler is therefore skipped and the parent walk
  // never starts.
  {
    const calls = [];
    const outer = new El({ 'data-act': 'hit' });
    const inner = new El({ 'data-act': 'hit', 'data-stop': '1', 'data-sh-click': 'row' }, outer);
    const dyn = { hit() { calls.push('dyn'); } };
    const sh = { click: { row() { calls.push('static'); } } };
    const event = evt(inner);
    dispatch(event, 'click', dyn, sh);
    eq(calls, ['dyn'], 'data-stop: dynamic runs, same-element static and parent skipped');
    ok(event.cancelBubble, 'data-stop calls stopPropagation');
  }

  // A static-only data-stop is ignored: the legacy check lives inside the
  // dynamic branch, so a static element stops nothing and the walk continues.
  {
    const calls = [];
    const outer = new El({ 'data-act': 'hit' });
    const inner = new El({ 'data-sh-click': 'row', 'data-stop': '1' }, outer);
    const dyn = { hit() { calls.push('parent'); } };
    const sh = { click: { row() { calls.push('static'); } } };
    const event = evt(inner);
    dispatch(event, 'click', dyn, sh);
    eq(calls, ['static', 'parent'], 'static-only data-stop is ignored; walk continues');
    ok(!event.cancelBubble, 'static-only data-stop never calls stopPropagation');
  }

  // Truthiness, not attribute presence: data-stop="" is falsy and does not
  // stop, while data-stop="0" is a non-empty string and therefore truthy.
  {
    const emptyOuter = new El({ 'data-act': 'parent' });
    const empty = new El({ 'data-act': 'hit', 'data-stop': '' }, emptyOuter);
    const emptyCalls = [];
    const emptyEvent = evt(empty);
    dispatch(emptyEvent, 'click', {
      hit() { emptyCalls.push('hit'); },
      parent() { emptyCalls.push('parent'); },
    }, { click: {} });
    eq(emptyCalls, ['hit', 'parent'], 'data-stop="" does not stop');
    ok(!emptyEvent.cancelBubble, 'data-stop="" does not call stopPropagation');

    const zeroOuter = new El({ 'data-act': 'parent' });
    const zero = new El({ 'data-act': 'hit', 'data-stop': '0' }, zeroOuter);
    const zeroCalls = [];
    const zeroEvent = evt(zero);
    dispatch(zeroEvent, 'click', {
      hit() { zeroCalls.push('hit'); },
      parent() { zeroCalls.push('parent'); },
    }, { click: {} });
    eq(zeroCalls, ['hit'], 'data-stop="0" is truthy and stops');
    ok(zeroEvent.cancelBubble, 'data-stop="0" calls stopPropagation');
  }

  // event.cancelBubble set by a handler ends the walk after that element.
  {
    const calls = [];
    const outer = new El({ 'data-act': 'parent' });
    const inner = new El({ 'data-act': 'stop' }, outer);
    const dyn = {
      stop(event) { calls.push('inner'); event.cancelBubble = true; },
      parent() { calls.push('parent'); },
    };
    dispatch(evt(inner), 'click', dyn, { click: {} });
    eq(calls, ['inner'], 'cancelBubble stops parent walk');
  }

  // return false prevents the default; undefined does not.
  {
    const el = new El({ 'data-act': 'no' });
    const event = evt(el);
    dispatch(event, 'click', { no() { return false; } }, { click: {} });
    ok(event.defaultPrevented, 'dynamic return false -> preventDefault');

    const softEvent = evt(el);
    dispatch(softEvent, 'click', { no() { return undefined; } }, { click: {} });
    ok(!softEvent.defaultPrevented, 'dynamic undefined -> default allowed');

    const staticEl = new El({ 'data-sh-click': 'no' });
    const staticEvent = evt(staticEl);
    dispatch(staticEvent, 'click', {}, { click: { no() { return false; } } });
    ok(staticEvent.defaultPrevented, 'static return false -> preventDefault');
  }

  // Unknown dynamic or static keys are no-ops, and do not stop the walk.
  {
    const calls = [];
    const outer = new El({ 'data-act': 'hit' });
    const inner = new El({ 'data-act': 'missing', 'data-sh-click': 'also-missing' }, outer);
    const dyn = { hit() { calls.push('parent'); } };
    const sh = { click: { row() { calls.push('unexpected'); } } };
    dispatch(evt(inner), 'click', dyn, sh);
    eq(calls, ['parent'], 'unknown keys no-op; walk continues');
  }

  // Malformed JSON in an args attribute arrives as [].
  {
    let got = null;
    const el = new El({ 'data-act': 'hit', 'data-args': '{"broken":' });
    dispatch(evt(el), 'click', { hit(event, args) { got = args; } }, { click: {} });
    eq(got, [], 'malformed data-args -> []');
    ok(Array.isArray(parseArgs(el, 'args')) && parseArgs(el, 'args').length === 0,
      'parseArgs: malformed JSON -> []');
    eq(parseArgs(new El({ 'data-args': '[1,2]' }), 'args'), [1, 2], 'parseArgs: valid JSON array');
    eq(parseArgs(new El({}), 'args'), [], 'parseArgs: missing attribute -> []');
  }

  // Attribute variants per event type.
  {
    const changeCalls = [];
    const changeEl = new El({
      'data-ev-change': 'onChange', 'data-change-args': '["c"]',
      'data-sh-change': 'onChangeStatic',
    });
    dispatch(evt(changeEl), 'change', {
      onChange(event, args) { changeCalls.push(['dyn', args]); },
    }, {
      change: { onChangeStatic() { changeCalls.push(['static']); } },
    });
    eq(changeCalls, [['dyn', ['c']], ['static']], 'change: data-ev-change + data-change-args');

    const inputCalls = [];
    const inputEl = new El({
      'data-ev-input': 'onInput', 'data-input-args': '["i"]',
      'data-sh-input': 'onInputStatic',
    });
    dispatch(evt(inputEl), 'input', {
      onInput(event, args) { inputCalls.push(['dyn', args]); },
    }, {
      input: { onInputStatic() { inputCalls.push(['static']); } },
    });
    eq(inputCalls, [['dyn', ['i']], ['static']], 'input: data-ev-input + data-input-args');

    const ctxCalls = [];
    const ctxEl = new El({
      'data-ctx': 'onCtx', 'data-ctx-args': '[7]',
      'data-sh-contextmenu': 'onCtxStatic',
    });
    dispatch(evt(ctxEl), 'contextmenu', {
      onCtx(event, args) { ctxCalls.push(['dyn', args]); },
    }, {
      contextmenu: { onCtxStatic() { ctxCalls.push(['static']); } },
    });
    eq(ctxCalls, [['dyn', [7]], ['static']], 'contextmenu: data-ctx + data-ctx-args');

    // The click dispatcher must not read the change attributes.
    let clicked = false;
    const mixed = new El({ 'data-ev-change': 'onChange' });
    dispatch(evt(mixed), 'click', { onChange() { clicked = true; } }, { click: {} });
    ok(!clicked, 'click ignores data-ev-change');
  }

  if (failed) {
    console.error('events_dispatch_test: ' + failed + ' failure(s)');
    process.exit(1);
  }
  console.log('events_dispatch_test: ok');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
