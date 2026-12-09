// Behaviour tests for the dashboard entry point (`node web/main_test.js`).
//
// main.js is the import graph's root: it hydrates the [data-hide] markers,
// publishes installSync for the mac wrapper, then calls each module's init
// in a fixed order. A browser is not needed to pin that contract - the
// shipped source is evaluated in a vm context with one recording stub per
// imported binding, and the observed call order is asserted.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'assets/dashboard/main.js'), 'utf8');

// Collect the imported bindings straight from the source so a new init
// module cannot slip in without an assertion update.
const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"];?/g;
const imported = [];
let match;
while ((match = IMPORT_RE.exec(SRC))) {
  for (const raw of match[1].split(',')) {
    const name = raw.trim();
    if (name) imported.push(name);
  }
}

const EXPECTED = [
  'initSoundHooks',
  'init_events',
  'init_env',
  'init_core',
  'init_charts',
  'init_queue_history',
  'init_indexer_logs',
  'init_appearance',
  'init_actions',
  'init_modals',
  'init_ladder',
  'init_upload',
  'init_settings',
  'init_servers_diag',
  'init_layout',
  'init_boot',
];

const timeline = [];
const calls = {};
const sandbox = {};

for (const name of imported) {
  sandbox[name] = (...a) => {
    timeline.push(name);
    (calls[name] = calls[name] || []).push(a);
  };
}

const nodes = [
  { id: 0, style: { display: '' }, attrs: ['data-hide'] },
  { id: 1, style: { display: '' }, attrs: ['data-hide'] },
];
for (const node of nodes) {
  node.removeAttribute = (name) => {
    timeline.push('hydrate:' + node.id);
    node.attrs = node.attrs.filter((a) => a !== name);
  };
}

const windowMock = {};
sandbox.window = windowMock;
sandbox.document = {
  querySelectorAll: (sel) => (sel === '[data-hide]' ? nodes : []),
};

const src = SRC.replace(/^import .*;$/gm, '');
vm.runInNewContext(src, sandbox, { filename: 'main.js' });

// Every init import is called exactly once, and in the shipped order.
const initCalls = timeline.filter((name) => name !== 'hydrate:0' && name !== 'hydrate:1');
assert.deepStrictEqual(initCalls, EXPECTED,
  'init modules run once, in order');

for (const name of EXPECTED) {
  assert.strictEqual((calls[name] || []).length, 1, name + ' called once');
  assert.deepStrictEqual(calls[name][0], [], name + ' called without arguments');
}

// The hydration pass mutates the markers before anything boots.
assert.ok(timeline.indexOf('hydrate:0') < timeline.indexOf('initSoundHooks'),
  'data-hide markers are hydrated before the first init');
assert.ok(timeline.indexOf('hydrate:1') < timeline.indexOf('initSoundHooks'),
  'every data-hide marker is hydrated before the first init');
assert.strictEqual(timeline.filter((n) => n.startsWith('hydrate:')).length, 2,
  'each marker is hydrated exactly once');
for (const node of nodes) {
  assert.strictEqual(node.style.display, 'none', 'marker hidden through CSSOM');
  assert.deepStrictEqual(node.attrs, [], 'data-hide attribute removed');
}

// installSync is not called at boot; it is published for the native wrapper
// after initSoundHooks and before the module inits.
assert.strictEqual(windowMock.installSync, sandbox.installSync,
  'mac wrapper hook points at the imported installSync');
assert.strictEqual((calls.installSync || []).length, 0,
  'installSync is published, not invoked during boot');
assert.ok(timeline.indexOf('initSoundHooks') >= 0, 'sound hooks initialised');

// Sanity: the harness saw exactly the modules the source imports (minus
// installSync, which is only published).
for (const name of imported) {
  if (name === 'installSync') continue;
  assert.ok(EXPECTED.includes(name), name + ' has an order assertion');
}

console.log('main_test: ok');
