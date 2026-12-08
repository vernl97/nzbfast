// Unit tests for the shared safe-DOM helpers (`node web/dom_test.js`).
//
// web/assets/shared/dom.js is the one module every page uses to build nodes
// without ever touching `.innerHTML`, inline `on*=` handlers or `style=`
// attributes (strict CSP: zero inline script/style). These tests import it
// directly with a tiny in-memory DOM so they run in plain Node, no browser
// and no external dependency.
//
// What it pins:
//  - el/frag/txt/clear/setChildren/setHidden/svgIcon/decodeEntities build
//    the node shape the pages rely on;
//  - the URL guards only admit the schemes each one is for (relative,
//    http(s), `#`; plus blob:/data:image for src) and reject javascript:,
//    vbscript:, data:text/html and whitespace/control-character tricks;
//  - applySafeCssDecl applies allowlisted properties and --custom vars via
//    CSSOM, and drops url(...), expression(...), @import and unknown props;
//  - parseRichNodes/renderSafeHtml keep the small rich-text allowlist and
//    turn everything else (<script>, <style>, <iframe>, on*=, style=,
//    javascript: hrefs) into inert text or nothing at all;
//  - parseMarkupNodes/mountMarkup parse the UI allowlist (HTML + SVG +
//    tables + forms/inputs + data-s styles) while hard-blocking executable
//    markup.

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
const SVG_NS = 'http://www.w3.org/2000/svg';

function makeStyle() {
  const props = new Map();
  return {
    setProperty(k, v) { props.set(String(k), String(v)); },
    getPropertyValue(k) { return props.get(String(k)) || ''; },
    removeProperty(k) { props.delete(String(k)); },
    get cssText() { return ''; },
  };
}

class FakeNode {
  constructor(doc, nodeType, tagName, ns) {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.namespaceURI = ns || null;
    this.tagName = nodeType === 1 ? (ns ? tagName : tagName.toUpperCase()) : '';
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.dataset = {};
    this.style = makeStyle();
    this.listeners = [];
    this._text = '';
    this.checked = false;
    this.disabled = false;
    this.selected = false;
    this.multiple = false;
    this.hidden = false;
    this.readOnly = false;
    this.required = false;
    this.open = false;
    this.value = '';
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get firstChild() { return this.childNodes[0] || null; }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', String(v)); }
  get classList() {
    const self = this;
    const list = () => (self.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    return {
      contains(c) { return list().includes(c); },
      add(c) {
        const l = list();
        if (!l.includes(c)) l.push(c);
        self.setAttribute('class', l.join(' '));
      },
      remove(c) {
        self.setAttribute('class', list().filter(x => x !== c).join(' '));
      },
      toggle(c, force) {
        const has = list().includes(c);
        const on = force === undefined ? !has : !!force;
        if (on) this.add(c); else this.remove(c);
        return on;
      },
    };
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
  replaceChildren(...nodes) {
    for (const c of this.childNodes.slice()) c.parentNode = null;
    this.childNodes = [];
    for (const n of nodes) this._append(n);
  }
  replaceWith(...nodes) {
    const p = this.parentNode;
    if (!p) return;
    const i = p.childNodes.indexOf(this);
    p.childNodes.splice(i, 1, ...nodes);
    for (const n of nodes) {
      if (n.parentNode) n.parentNode._detach(n);
      n.parentNode = p;
    }
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attributes.set(String(k), String(v)); }
  getAttribute(k) { return this.attributes.has(String(k)) ? this.attributes.get(String(k)) : null; }
  hasAttribute(k) { return this.attributes.has(String(k)); }
  removeAttribute(k) { this.attributes.delete(String(k)); }
  addEventListener(ev, fn) { this.listeners.push([ev, fn]); }
  get textContent() {
    if (this.nodeType === 3) return this._text;
    return this.childNodes.map(c => c.textContent).join('');
  }
  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (this.nodeType === 3) { this._text = String(v); return; }
    const s = String(v);
    if (s) {
      const t = new FakeNode(this.ownerDocument, 3, '#text');
      t._text = s;
      this._append(t);
    }
  }
}

const fakeDoc = {
  createElement: tag => new FakeNode(fakeDoc, 1, tag, null),
  createElementNS: (ns, tag) => new FakeNode(fakeDoc, 1, tag, ns),
  createTextNode: s => {
    const t = new FakeNode(fakeDoc, 3, '#text');
    t._text = String(s);
    return t;
  },
  createDocumentFragment: () => new FakeNode(fakeDoc, 11, '#fragment', null),
};

// The helpers resolve `document` (and `ownerDocument`) at call time; install
// the fake before importing so every module-level default is safe.
globalThis.document = fakeDoc;

function collect(node, out) {
  out = out || [];
  if (node.nodeType === 1) out.push(node);
  for (const c of node.childNodes || []) collect(c, out);
  return out;
}
function names(node) { return collect(node).map(n => n.tagName.toUpperCase()); }
function byTag(node, tag) {
  return collect(node).find(n => n.tagName.toUpperCase() === tag.toUpperCase());
}

(async () => {
  const dom = await import('./assets/shared/dom.js');
  const {
    el, frag, txt, clear, setChildren, setHidden, svgIcon, decodeEntities,
    isSafeHref, isSafeSrc, applySafeCssDecl,
    parseRichNodes, renderSafeHtml, parseMarkupNodes, mountMarkup,
  } = dom;

  // ---- el ---------------------------------------------------------------
  {
    const click = () => {};
    const div = el('div', {
      className: 'card',
      text: 'Hello',
      dataset: { key: 'k1' },
      style: { color: 'red', '--accent': '2px' },
      attrs: { title: 'T', onclick: 'evil()', style: 'color:blue' },
      on: { click },
      checked: true,
      value: 'v',
      'aria-label': 'L',
      'data-z': '9',
    }, ' tail', txt('!'));

    eq(div.tagName, 'DIV', 'el creates an HTML element');
    eq(div.className, 'card', 'el sets className');
    eq(div.textContent, 'Hello tail!', 'el sets text then appends children');
    eq(div.dataset.key, 'k1', 'el sets dataset entries');
    eq(div.style.color, 'red', 'el applies camelCase style through CSSOM');
    eq(div.style.getPropertyValue('--accent'), '2px', 'el applies custom properties');
    eq(div.getAttribute('title'), 'T', 'el keeps plain attributes');
    eq(div.hasAttribute('onclick'), false, 'el refuses an on* attribute');
    eq(div.hasAttribute('style'), false, 'el refuses a style attribute');
    eq(div.checked, true, 'el sets boolean properties');
    eq(div.value, 'v', 'el sets value');
    eq(div.getAttribute('aria-label'), 'L', 'el keeps aria-*');
    eq(div.getAttribute('data-z'), '9', 'el keeps data-*');
    ok(div.listeners.some(([ev, fn]) => ev === 'click' && fn === click),
      'el wires listeners from the on: map');

    const svg = el('svg', { class: 'ic big', viewBox: '0 0 24 24' },
      el('use', { href: '#i-bolt' }));
    eq(svg.namespaceURI, SVG_NS, 'el creates SVG tags in the SVG namespace');
    eq(svg.getAttribute('class'), 'ic big', 'SVG class goes through setAttribute');
    eq(svg.getAttribute('viewBox'), '0 0 24 24', 'SVG viewBox is preserved');
    eq(svg.firstChild.getAttribute('href'), '#i-bolt', 'SVG child href is preserved');

    eq(el('div', { onclick: 'evil()', style: 'color:red' }).hasAttribute('onclick'), false,
      'a stray on* string prop is dropped');
    eq(el('div', { onclick: 'evil()', style: 'color:red' }).hasAttribute('style'), false,
      'a stray style string prop is dropped');
  }

  // ---- frag / txt / clear / setChildren / setHidden ---------------------
  {
    const f = frag('a', el('b', { text: 'B' }), 3);
    eq(f.nodeType, 11, 'frag returns a document fragment');
    eq(f.children.length, 1, 'frag keeps element children');
    eq(f.textContent, 'aB3', 'frag flattens strings, nodes and numbers');

    eq(txt('x').nodeType, 3, 'txt returns a text node');
    eq(txt(null).textContent, '', 'txt(null) is an empty text node');

    const p = el('p', null, el('b', { text: 'old' }), 'tail');
    clear(p);
    eq(p.childNodes.length, 0, 'clear empties the node');

    setChildren(p, 'x', el('i', { text: 'y' }));
    eq(p.childNodes.length, 2, 'setChildren replaces all children');
    eq(p.textContent, 'xy', 'setChildren keeps order');

    setHidden(p, true);
    ok(p.classList.contains('u-hide'), 'setHidden(true) adds u-hide');
    setHidden(p, false);
    ok(!p.classList.contains('u-hide'), 'setHidden(false) removes u-hide');
    setHidden(null, true); // must not throw
  }

  // ---- svgIcon ----------------------------------------------------------
  {
    const ic = svgIcon('i-bolt', 'big');
    eq(ic.namespaceURI, SVG_NS, 'svgIcon makes an SVG element');
    eq(ic.getAttribute('class'), 'ic big', 'svgIcon builds the ic class');
    eq(ic.getAttribute('viewBox'), '0 0 24 24', 'svgIcon sets viewBox');
    eq(ic.getAttribute('aria-hidden'), 'true', 'svgIcon is aria-hidden');
    eq(ic.getAttribute('focusable'), 'false', 'svgIcon is not focusable');
    eq(ic.firstChild.tagName, 'use', 'svgIcon contains a use node');
    eq(ic.firstChild.getAttribute('href'), '#i-bolt', 'svgIcon points at the sprite id');
    eq(svgIcon('x').getAttribute('class'), 'ic', 'svgIcon defaults to class ic');
  }

  // ---- decodeEntities ---------------------------------------------------
  {
    eq(decodeEntities('&lt;b&gt; &amp; &quot;q&quot; &#39;s&#39;'), '<b> & "q" \'s\'',
      'decodeEntities handles named and numeric entities');
    eq(decodeEntities('&#x1F600;'), '\u{1F600}', 'decodeEntities handles hex code points');
    eq(decodeEntities('&nbsp;&middot;&mdash;'), '\u00a0\u00b7\u2014',
      'decodeEntities handles typographic entities');
    eq(decodeEntities('&bogus; &amp;'), '&bogus; &', 'unknown entities stay literal');
    eq(decodeEntities('plain'), 'plain', 'plain text is untouched');
    eq(decodeEntities(''), '', 'empty text is empty');
    eq(decodeEntities(null), '', 'null is empty');
  }

  // ---- isSafeHref -------------------------------------------------------
  {
    const good = ['#main', '/', '/wall', 'http://example.com', 'HTTPS://EXAMPLE.COM/x', 'https://e/x?a=1&b=2'];
    for (const h of good) ok(isSafeHref(h), 'isSafeHref allows ' + JSON.stringify(h));
    const bad = [
      'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)',
      'java\nscript:alert(1)', 'vbscript:msgbox(1)', 'data:text/html,<b>x</b>',
      'mailto:a@b.example', 'blob:https://e/x', '', '   ', null, undefined, 42,
    ];
    for (const h of bad) ok(!isSafeHref(h), 'isSafeHref blocks ' + JSON.stringify(h));
  }

  // ---- isSafeSrc --------------------------------------------------------
  {
    const good = [
      '/poster.jpg', './x.png', '../x.png', 'http://e/x', 'https://e/x',
      'blob:https://e/1234', 'data:image/png;base64,AAAA',
      'data:image/jpeg;base64,AAAA', 'data:image/svg+xml;%3Csvg%3E',
    ];
    for (const s of good) ok(isSafeSrc(s), 'isSafeSrc allows ' + JSON.stringify(s));
    const bad = [
      'javascript:alert(1)', 'vbscript:x', 'data:text/html,<b>x</b>',
      'data:image/svg+xml', 'ftp://e/x', 'mailto:a@b.example', '', '  ', null, 7,
    ];
    for (const s of bad) ok(!isSafeSrc(s), 'isSafeSrc blocks ' + JSON.stringify(s));
    ok(isSafeSrc('blob:https://e/1234'), 'a real blob: URL is allowed');
  }

  // ---- applySafeCssDecl -------------------------------------------------
  {
    const n = el('div');
    applySafeCssDecl(n,
      'color:red; width:10px; --accent:3px; background:url(x.png); '
      + 'position:expression(alert(1)); --bad:@import url(x); evil-prop:1; '
      + 'height:calc(100% - 2px); no-colon');
    eq(n.style.getPropertyValue('color'), 'red', 'applySafeCssDecl applies color');
    eq(n.style.getPropertyValue('width'), '10px', 'applySafeCssDecl applies width');
    eq(n.style.getPropertyValue('--accent'), '3px', 'applySafeCssDecl applies --custom vars');
    eq(n.style.getPropertyValue('height'), 'calc(100% - 2px)',
      'applySafeCssDecl keeps ordinary computed values');
    eq(n.style.getPropertyValue('background'), '', 'applySafeCssDecl blocks url(...)');
    eq(n.style.getPropertyValue('position'), '', 'applySafeCssDecl blocks expression(...)');
    eq(n.style.getPropertyValue('--bad'), '', 'applySafeCssDecl blocks @import even in a var');
    eq(n.style.getPropertyValue('evil-prop'), '', 'applySafeCssDecl blocks non-allowlisted props');
    eq(n.style.getPropertyValue('no-colon'), '', 'applySafeCssDecl ignores malformed parts');
    applySafeCssDecl(null, 'color:red'); // must not throw
    applySafeCssDecl(n, ''); // must not throw
  }

  // ---- parseRichNodes / renderSafeHtml ---------------------------------
  {
    const f = parseRichNodes(
      '<b>bold</b> and <i>it</i> <code>x</code> <kbd>K</kbd><br>'
      + '<a href="https://e.example/x?a=1&amp;b=2">link</a>', fakeDoc);
    eq(names(f), ['B', 'I', 'CODE', 'KBD', 'BR', 'A'], 'rich text keeps the allowlist');
    eq(f.textContent, 'bold and it x Klink', 'rich text preserves order and text');
    const a = byTag(f, 'a');
    eq(a.getAttribute('href'), 'https://e.example/x?a=1&b=2', 'rich link decodes entities in href');
    eq(a.getAttribute('target'), '_blank', 'rich http link opens in a new tab');
    eq(a.getAttribute('rel'), 'noopener noreferrer', 'rich link is rel-protected');
    ok(byTag(f, 'br').hasAttribute('href') === false, 'br takes no attributes');

    const bad = parseRichNodes(
      '<script>alert(1)</script><style>x{}</style><iframe src="x"></iframe>'
      + '<b class="ok go" onclick="evil()" style="color:red">safe</b>'
      + '<a href="javascript:alert(1)">j</a>', fakeDoc);
    eq(names(bad).filter(t => ['SCRIPT', 'STYLE', 'IFRAME'].includes(t)), [],
      'rich text never creates script/style/iframe elements');
    const b = byTag(bad, 'b');
    eq(b.getAttribute('class'), 'ok go', 'rich text keeps a safe class');
    eq(b.hasAttribute('onclick'), false, 'rich text drops on*= attributes');
    eq(b.hasAttribute('style'), false, 'rich text drops style= attributes');
    eq(b.textContent, 'safe', 'rich text keeps the safe contents');
    eq(byTag(bad, 'a').hasAttribute('href'), false, 'rich text drops javascript: hrefs');
    eq(bad.textContent, '<script>alert(1)</script><style>x{}</style><iframe src="x"></iframe>safej',
      'blocked rich tags survive only as inert text');

    const parent = el('div', null, el('span', { text: 'old' }));
    renderSafeHtml(parent, '<b>new</b> <i>text</i>');
    eq(parent.children.length, 2, 'renderSafeHtml replaces the children');
    eq(parent.textContent, 'new text', 'renderSafeHtml renders safe markup');
    eq(parent.children.map(n => n.tagName), ['B', 'I'], 'renderSafeHtml keeps only allowlisted tags');
    renderSafeHtml(null, '<b>x</b>'); // must not throw
  }

  // ---- parseMarkupNodes / mountMarkup ----------------------------------
  {
    const m = parseMarkupNodes(
      '<div class="a"><span data-i18n="k">Hi</span></div>'
      + '<table><tbody><tr><td>c</td></tr></tbody></table>'
      + '<template><div class="t">x</div></template>'
      + '<form><input type="text" value="v" required><button disabled>Go</button></form>',
      fakeDoc);
    const tags = names(m);
    for (const t of ['DIV', 'SPAN', 'TABLE', 'TBODY', 'TR', 'TD', 'INPUT', 'BUTTON']) {
      ok(tags.includes(t), 'markup creates ' + t);
    }
    eq(tags.includes('TEMPLATE'), false, 'markup does not create a template element');
    eq(tags.includes('FORM'), false, 'markup does not create a form element');
    const span = byTag(m, 'span');
    eq(span.getAttribute('data-i18n'), 'k', 'markup keeps data-i18n');
    eq(span.textContent, 'Hi', 'markup keeps text');
    const input = byTag(m, 'input');
    eq(input.getAttribute('type'), 'text', 'markup keeps input type');
    eq(input.value, 'v', 'markup mirrors input value');
    eq(input.required, true, 'markup sets required as a property');
    eq(byTag(m, 'button').disabled, true, 'markup sets disabled as a property');

    const svg = parseMarkupNodes(
      '<svg class="ic" viewBox="0 0 24 24"><use href="#i-bolt"/></svg>', fakeDoc);
    const svgEl = byTag(svg, 'svg');
    eq(svgEl.namespaceURI, SVG_NS, 'markup creates svg in the SVG namespace');
    eq(svgEl.getAttribute('class'), 'ic', 'markup keeps the svg class');
    eq(svgEl.getAttribute('viewBox'), '0 0 24 24', 'markup fixes the svg viewBox case');
    const use = byTag(svg, 'use');
    eq(use.namespaceURI, SVG_NS, 'markup creates use in the SVG namespace');
    eq(use.getAttribute('href'), '#i-bolt', 'markup allows SVG fragment hrefs');

    const styled = parseMarkupNodes(
      '<div data-s="color:red;width:10px;--accent:3px;background:url(x);'
      + 'position:expression(x);--bad:@import url(x);evil:1"></div>', fakeDoc);
    const sdiv = byTag(styled, 'div');
    eq(sdiv.style.getPropertyValue('color'), 'red', 'data-s applies safe CSS');
    eq(sdiv.style.getPropertyValue('width'), '10px', 'data-s applies safe dimensions');
    eq(sdiv.style.getPropertyValue('--accent'), '3px', 'data-s applies custom vars');
    eq(sdiv.style.getPropertyValue('background'), '', 'data-s blocks url(...)');
    eq(sdiv.style.getPropertyValue('position'), '', 'data-s blocks expression(...)');
    eq(sdiv.style.getPropertyValue('--bad'), '', 'data-s blocks @import');
    eq(sdiv.style.getPropertyValue('evil'), '', 'data-s blocks unknown properties');

    const blocked = parseMarkupNodes(
      '<script>alert(1)</script><style>x{}</style><iframe src="x"></iframe>'
      + '<object data="x"></object><embed src="x">'
      + '<div onclick="evil()" onmouseover="x()" style="color:red">ok</div>'
      + '<a href="javascript:alert(1)">j</a><img src="javascript:x">'
      + '<a href="https://e.example/x">safe</a><img src="/p.png">', fakeDoc);
    const bt = names(blocked);
    for (const t of ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED']) {
      eq(bt.includes(t), false, 'markup blocks ' + t);
    }
    const div = byTag(blocked, 'div');
    eq(div.hasAttribute('onclick'), false, 'markup drops onclick attributes');
    eq(div.hasAttribute('onmouseover'), false, 'markup drops other on* attributes');
    eq(div.hasAttribute('style'), false, 'markup drops style= attributes');
    const links = collect(blocked).filter(n => n.tagName === 'A');
    eq(links[0].hasAttribute('href'), false, 'markup drops javascript: hrefs');
    eq(links[1].getAttribute('href'), 'https://e.example/x', 'markup keeps https hrefs');
    const imgs = collect(blocked).filter(n => n.tagName === 'IMG');
    eq(imgs[0].hasAttribute('src'), false, 'markup drops javascript: srcs');
    eq(imgs[1].getAttribute('src'), '/p.png', 'markup keeps relative srcs');

    const comments = parseMarkupNodes('<!-- secret --><b>x</b>', fakeDoc);
    eq(names(comments), ['B'], 'markup skips comments');
    eq(comments.textContent, 'x', 'markup leaves only real content');

    const parent = el('div');
    mountMarkup(parent, '<b>a</b><i>b</i>');
    eq(parent.children.map(n => n.tagName), ['B', 'I'], 'mountMarkup parses markup into the parent');
    mountMarkup(parent, '<span>c</span>');
    eq(parent.children.map(n => n.tagName), ['SPAN'], 'mountMarkup replaces earlier children');
    mountMarkup(parent, '');
    eq(parent.childNodes.length, 0, 'mountMarkup("") clears the parent');
    mountMarkup(null, '<b>x</b>'); // must not throw
  }

  if (failed) {
    console.error(failed + ' failure(s)');
    process.exit(1);
  }
  console.log('dom_test: ok');
})();
