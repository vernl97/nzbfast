// Unit tests for the keyed <tbody> reconciler (`node web/reconcile_rows_test.js`).
//
// `reconcileRows` in web/assets/shared/dom.js is what lets queue and history
// repaint once a second without destroying the row the reader is using. These
// tests pin the three properties that matter:
//  - a row whose markup did not change keeps its EXACT node (focus, caret,
//    :hover, text selection and an open <details> all live on that node);
//  - only the key whose markup changed is re-parsed;
//  - reorder and removal move/keep existing nodes rather than rebuilding them,
//    and an empty/missing tbody is not an error.
// Plus the table-accessibility fix: a queue row (<tr class="qrow">) must keep
// its native `row` semantics, so it must not carry role="button".

const fs = require('fs');
const path = require('path');

let failed = 0;
function ok(cond, what) {
  if (!cond) {
    failed++;
    console.error('FAIL: ' + what);
  }
}
function eq(got, want, what) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + g + '\n  want ' + w);
}

// ---- a very small fake DOM ------------------------------------------------
class FakeNode {
  constructor(doc, nodeType, tagName) {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.tagName = nodeType === 1 ? tagName.toUpperCase() : '';
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = { setProperty() {} };
    this._text = '';
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get nextElementSibling() {
    const p = this.parentNode;
    if (!p) return null;
    const sibs = p.children;
    return sibs[sibs.indexOf(this) + 1] || null;
  }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', String(v)); }
  get textContent() {
    if (this.nodeType === 3) return this._text;
    return this.childNodes.map(c => c.textContent).join('');
  }
  _detach(child) {
    const i = this.childNodes.indexOf(child);
    if (i >= 0) this.childNodes.splice(i, 1);
    child.parentNode = null;
  }
  _append(child) {
    if (child == null) return;
    if (child.nodeType === 11) {
      for (const c of child.childNodes.slice()) this._append(c);
      child.childNodes = [];
      return;
    }
    if (child.parentNode) child.parentNode._detach(child);
    child.parentNode = this;
    this.childNodes.push(child);
  }
  appendChild(child) { this._append(child); return child; }
  insertBefore(node, ref) {
    if (!node) return node;
    if (ref == null) return this.appendChild(node);
    const i = this.childNodes.indexOf(ref);
    if (i < 0) throw new Error('insertBefore: reference node is not a child');
    if (node.parentNode) node.parentNode._detach(node);
    node.parentNode = this;
    this.childNodes.splice(i, 0, node);
    return node;
  }
  remove() {
    const p = this.parentNode;
    if (!p) return;
    const i = p.childNodes.indexOf(this);
    if (i >= 0) p.childNodes.splice(i, 1);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attributes.set(String(k), String(v)); }
  getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
  hasAttribute(k) { return this.attributes.has(String(k)); }
}

const fakeDoc = {
  createElement: tag => new FakeNode(fakeDoc, 1, tag),
  createElementNS: (ns, tag) => new FakeNode(fakeDoc, 1, tag),
  createTextNode: s => {
    const t = new FakeNode(fakeDoc, 3, '#text');
    t._text = String(s);
    return t;
  },
  createDocumentFragment: () => new FakeNode(fakeDoc, 11, '#fragment'),
  getElementById: id => (fakeDoc._byId && fakeDoc._byId.get(id)) || null,
  _byId: new Map(),
};

// The helpers resolve `document` at call time; install the fake first.
globalThis.document = fakeDoc;

const row = (id, text) => `<tr data-id="${id}"><td>${text}</td></tr>`;
const keys = tb => tb.children.map(n => n.dataset.rk);
const ids = tb => tb.children.map(n => n.getAttribute('data-id'));

(async () => {
  const { reconcileRows } = await import('./assets/shared/dom.js');

  // ---- first paint, then an unchanged tick ------------------------------
  const tb = new FakeNode(fakeDoc, 1, 'tbody');
  const item = (k, id, text) => ({ key: k, html: row(id, text) });

  reconcileRows(tb, [item('q:a', 'a', 'alpha'), item('q:b', 'b', 'beta'), item('q:c', 'c', 'gamma')]);
  eq(keys(tb), ['q:a', 'q:b', 'q:c'], 'first reconcile stamps the keys in items order');
  eq(ids(tb), ['a', 'b', 'c'], 'first reconcile renders the rows');
  const first = tb.children.slice();

  reconcileRows(tb, [item('q:a', 'a', 'alpha'), item('q:b', 'b', 'beta'), item('q:c', 'c', 'gamma')]);
  ok(tb.children[0] === first[0] && tb.children[1] === first[1] && tb.children[2] === first[2],
    'an unchanged tick reuses the exact row nodes (focus, hover and selection survive)');
  eq(tb.children[1].textContent, 'beta', 'a reused row keeps its markup');

  // ---- one changed key: only that row is re-parsed ----------------------
  reconcileRows(tb, [item('q:a', 'a', 'alpha'), item('q:b', 'b', 'beta v2'), item('q:c', 'c', 'gamma')]);
  ok(tb.children[0] === first[0], 'a changed sibling leaves the row above it untouched');
  ok(tb.children[2] === first[2], 'a changed sibling leaves the row below it untouched');
  ok(tb.children[1] !== first[1], 'the changed key is re-parsed into a new node');
  eq(tb.children[1].textContent, 'beta v2', 'the changed row carries the new markup');
  eq(tb.children[1].dataset.rk, 'q:b', 'a re-parsed row is stamped with its key');
  const second = tb.children.slice();

  // ---- reorder: existing nodes move, none are re-parsed ------------------
  reconcileRows(tb, [item('q:c', 'c', 'gamma'), item('q:a', 'a', 'alpha'), item('q:b', 'b', 'beta v2')]);
  eq(keys(tb), ['q:c', 'q:a', 'q:b'], 'reconcile keeps the new item order');
  ok(tb.children[0] === second[2] && tb.children[1] === second[0] && tb.children[2] === second[1],
    'a reorder moves the existing nodes without re-parsing them');

  // ---- removal: the dropped key goes, survivors keep their nodes --------
  reconcileRows(tb, [item('q:a', 'a', 'alpha'), item('q:b', 'b', 'beta v2')]);
  eq(keys(tb), ['q:a', 'q:b'], 'rows missing from items are removed');
  ok(tb.children[0] === second[0] && tb.children[1] === second[1],
    'removal leaves the surviving row nodes alone');
  ok(second[2].parentNode === null, 'a removed row is detached');

  // ---- empty state and a stale setHtml cache ---------------------------
  tb.__h = '<tr>old cache</tr>';
  reconcileRows(tb, [{ key: '__empty', html: '<tr><td colspan="4">nothing here</td></tr>' }]);
  eq(keys(tb), ['__empty'], 'the empty state is one keyed row');
  ok(!('__h' in tb), 'reconcileRows clears a stale setHtml change cache');
  reconcileRows(tb, [{ key: '__empty', html: '<tr><td colspan="4">nothing here</td></tr>' }]);
  eq(tb.children.length, 1, 'a stable empty state does not grow the tbody');

  // ---- defensive inputs ------------------------------------------------
  reconcileRows(null, [{ key: 'x', html: row('x', 'x') }]); // must not throw
  reconcileRows(tb, null); // must not throw
  eq(keys(tb), ['__empty'], 'a null item list leaves the tbody as it was');
  reconcileRows('missing-id', [{ key: 'x', html: row('x', 'x') }]); // must not throw
  fakeDoc._byId.set('rb', tb);
  reconcileRows('rb', [{ key: 'q:z', html: row('z', 'zed') }]);
  eq(keys(tb), ['q:z'], 'a string tbody id is resolved through document.getElementById');

  // ---- a node stamped outside the reconciler is adopted, not rebuilt ----
  // This is the history drawer: toggleHistRow inserts its <tr> itself (with
  // key and markup stamped), and the next list render must take that node as
  // it stands - including any <details> the reader opened inside it.
  {
    const dt = new FakeNode(fakeDoc, 1, 'tbody');
    const d = new FakeNode(fakeDoc, 1, 'tr');
    d.className = 'drawer';
    d.dataset.rk = 'hd:7';
    d.__rkHtml = '<tr class="drawer"><td colspan="4">detail</td></tr>';
    dt.appendChild(d);
    const stale = new FakeNode(fakeDoc, 1, 'tr'); // pre-reconcile leftover
    dt.appendChild(stale);
    reconcileRows(dt, [
      { key: 'h:7', html: row('7', 'seven') },
      { key: 'hd:7', html: d.__rkHtml },
    ]);
    ok(dt.children[1] === d, 'an externally inserted keyed node is reused, not re-parsed');
    eq(keys(dt), ['h:7', 'hd:7'], 'the adopted drawer keeps its place after its row');
    eq(dt.children.some(n => n === stale), false, 'an unkeyed leftover row is removed');
  }

  // ---- table row semantics ---------------------------------------------
  const idxSrc = fs.readFileSync(path.join(__dirname, 'assets/dashboard/indexer-logs.js'), 'utf8');
  const qrowLines = idxSrc.split('\n').filter(l => l.includes('<tr class="qrow'));
  ok(qrowLines.length > 0, 'indexer-logs.js still renders a <tr class="qrow">');
  for (const line of qrowLines) {
    ok(!/role="button"/.test(line),
      'a <tr class="qrow"> keeps native row/cell semantics (no role="button")');
    ok(/tabindex="0"/.test(line), 'a queue row stays keyboard-focusable');
    ok(/aria-expanded=/.test(line), 'a queue row still announces its drawer state');
  }
  const histSrc = fs.readFileSync(path.join(__dirname, 'assets/dashboard/history.js'), 'utf8');
  for (const line of histSrc.split('\n').filter(l => l.includes('<tr class="item'))) {
    ok(!/role="button"/.test(line), 'a history <tr class="item"> carries no role="button"');
  }

  if (failed) {
    console.error(failed + ' failure(s)');
    process.exit(1);
  }
  console.log('reconcile_rows_test: ok');
})();
