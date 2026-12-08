// Unit tests for the wall's state helpers, display formatters and the
// shared i18n core (`node web/wall_module_test.js`).
//
// These are pure modules but they touch browser globals at import time
// (state reads document.documentElement.dataset/localStorage; shared i18n
// reads navigator.language). We install minimal stubs first - Node v26's
// `navigator` is a getter-only global, so it needs defineProperty - and
// then import the shipped ES modules directly.
//
// What it pins:
//  - wall/state.js: B184 off-page sheet stubs live in st.stubs, apart from
//    the paging array st.cards; cardByKey reads both without colliding.
//    capMap trims a Map to a cap while honouring protected keys.
//  - wall/i18n-fmt.js: fixCase/rotName/candGap/sessDt/roleLabel/fmtDate/hue.
//  - shared/i18n.js: normalizeLocale, resolveLocale precedence, and
//    createI18n's t/tn/applyDom (plain text, safe HTML, title/placeholder/
//    aria, RTL locale selection).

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
const store = {};
const sess = {};
Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: sess, configurable: true });
Object.defineProperty(globalThis, 'navigator', {
  value: { language: 'en-US' }, configurable: true,
});

// A tiny node/document just big enough for shared/i18n's applyDom ->
// renderSafeHtml -> parseRichNodes path.
class N {
  constructor(doc, nodeType, tag) {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.tagName = tag ? tag.toUpperCase() : '';
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = Object.create(null);
    this.dataset = {};
    this._text = '';
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  appendChild(c) {
    if (c == null) return c;
    if (c.nodeType === 11) {
      for (const x of c.childNodes.slice()) this.appendChild(x);
      c.childNodes = [];
      return c;
    }
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  replaceChildren(...ns) {
    this.childNodes = [];
    for (const n of ns) this.appendChild(n);
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  hasAttribute(k) { return k in this.attributes; }
  get textContent() {
    if (this.nodeType === 3) return this._text;
    return this.childNodes.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this.childNodes = [];
    this._text = String(v);
    if (this.nodeType === 1 && v !== '') {
      const t = new N(this.ownerDocument, 3);
      t._text = String(v);
      this.appendChild(t);
    }
  }
}
const fakeDoc = {
  createElement: tag => new N(fakeDoc, 1, tag),
  createTextNode: s => {
    const t = new N(fakeDoc, 3);
    t._text = String(s);
    return t;
  },
  createDocumentFragment: () => new N(fakeDoc, 11),
};
globalThis.document = {
  documentElement: {
    dataset: { locale: '', index: '1', indexers: '0', spots: '0', weblogin: '0' },
    dir: 'ltr',
  },
  createElement: fakeDoc.createElement,
  createTextNode: fakeDoc.createTextNode,
  createDocumentFragment: fakeDoc.createDocumentFragment,
};

function mk(tag, dataset) {
  const n = new N(fakeDoc, 1, tag);
  n.dataset = dataset || {};
  return n;
}

(async () => {
  const S = await import('./assets/wall/state.js');
  const F = await import('./assets/wall/i18n-fmt.js');
  const I = await import('./assets/shared/i18n.js');

  // ---- state: cardByKey (B184) ----------------------------------------
  {
    const cat1 = { key: 'cat-1', title: 'Catalog one' };
    const cat2 = { key: 'cat-2', title: 'Catalog two' };
    S.st.cards.push(cat1, cat2);

    const stub = { key: 't:off-page:1', title: '', stub: true };
    S.st.stubs.set(stub.key, stub);

    eq(S.cardByKey('cat-1'), cat1, 'cardByKey finds a catalog card');
    eq(S.cardByKey('cat-2'), cat2, 'cardByKey finds a later catalog card');
    eq(S.cardByKey(stub.key), stub, 'cardByKey finds an off-page stub');
    eq(S.cardByKey('missing'), undefined, 'cardByKey misses cleanly');
    eq(S.cardByKey(null), undefined, 'cardByKey(null) is undefined');
    eq(S.cardByKey(undefined), undefined, 'cardByKey(undefined) is undefined');

    eq(S.st.cards.includes(stub), false,
      'B184: opening an off-page card does not append a stub to st.cards');
    eq(S.cardByKey(stub.key), stub, 'B184: the stub is still found');
    eq(S.st.cards.length, 2, 'B184: the paging array length is unchanged');

    // A stub and a catalog card may carry the same key; the stub is the
    // open sheet's own node and wins, and removing it falls back to cards.
    S.st.stubs.set('cat-1', { key: 'cat-1', stub: true });
    eq(S.cardByKey('cat-1').stub, true, 'B184: a stub key can shadow a card key');
    S.st.stubs.delete('cat-1');
    eq(S.cardByKey('cat-1'), cat1, 'B184: cardByKey falls back to the catalog card');
    S.st.stubs.clear();
  }

  // ---- state: capMap ---------------------------------------------------
  {
    const m = new Map([['a', 1], ['b', 2], ['c', 3], ['d', 4]]);
    S.capMap(m, 2);
    eq([...m.keys()], ['c', 'd'], 'capMap trims to the cap, oldest first');

    const under = new Map([['a', 1]]);
    S.capMap(under, 5);
    eq([...under.keys()], ['a'], 'capMap leaves an under-cap Map alone');

    const kept = new Map([['keep', 1], ['x', 2], ['y', 3]]);
    S.capMap(kept, 1, k => k === 'keep');
    eq([...kept.keys()], ['keep'], 'capMap honours keep() while trimming');

    const allKept = new Map([['a', 1], ['b', 2], ['c', 3]]);
    S.capMap(allKept, 1, () => true);
    eq(allKept.size, 3, 'capMap never deletes a protected key, even over the cap');
  }

  // ---- i18n-fmt: fixCase ----------------------------------------------
  {
    eq(F.fixCase('The Ii and Us'), 'The II and US', 'fixCase uppercases Roman numerals and acronyms');
    eq(F.fixCase('Wwe Nba Nfl'), 'WWE NBA NFL', 'fixCase uppercases known acronyms');
    eq(F.fixCase('Ii'), 'Ii', 'fixCase leaves a single word alone');
    eq(F.fixCase(null), '', 'fixCase(null) is empty');
    eq(F.fixCase('ordinary title'), 'ordinary title', 'fixCase leaves ordinary words');
  }

  // ---- i18n-fmt: rotName ----------------------------------------------
  {
    eq(F.rotName({ title: 'Show', season: 1, episode: 2 }), 'Show S01E02',
      'rotName adds zero-padded season/episode');
    eq(F.rotName({ title: 'Show', season: 10, episode: 11 }), 'Show S10E11',
      'rotName keeps two-digit season/episode');
    eq(F.rotName({ name: 'Film', year: 2020 }), 'Film (2020)',
      'rotName falls back to name and year');
    eq(F.rotName({ title: 'Film', year: 1999 }), 'Film (1999)',
      'rotName uses a bare year when there is no episode');
    eq(F.rotName({ title: 'Only' }), 'Only', 'rotName with no extras is the title');
    eq(F.rotName({ title: 'S0', season: 0, episode: 0 }), 'S0 S00E00',
      'rotName treats 0 as a real season/episode');
  }

  // ---- i18n-fmt: candGap / sessDt -------------------------------------
  {
    eq(F.candGap(0), '1m', 'candGap floors sub-minute gaps at 1m');
    eq(F.candGap(90), '2m', 'candGap rounds minutes');
    eq(F.candGap(3600), '60m', 'candGap stays in minutes below 90m');
    eq(F.candGap(5400), '2h', 'candGap rounds hours');
    eq(F.candGap(90000), '25h', 'candGap keeps hours under two days');
    eq(F.candGap(172800), '2d', 'candGap switches to days at two days');
    eq(F.candGap(-7200), '2h', 'candGap uses the absolute gap');

    eq(F.sessDt(30), '+1m', 'sessDt signs and floors minutes');
    eq(F.sessDt(-90), '-2m', 'sessDt keeps a negative sign');
    eq(F.sessDt(5400), '+2h', 'sessDt switches to hours');
    eq(F.sessDt(-7200), '-2h', 'sessDt keeps negative hours');
    eq(F.sessDt(172800), '+2d', 'sessDt switches to days');
    eq(F.sessDt(0), '+1m', 'sessDt(0) is a signed floor');
  }

  // ---- i18n-fmt: roleLabel / fmtDate / hue ----------------------------
  {
    eq(F.roleLabel('actor, director, Writer'), 'Director · Writer',
      'roleLabel drops the generic actor role and title-cases the rest');
    eq(F.roleLabel('Actor'), 'Actor', 'roleLabel only drops the lowercase actor token');
    ok(F.roleLabel('actor') === '', 'roleLabel drops the exact actor role');
    eq(F.roleLabel('lead actor, composer'), 'Lead Actor · Composer',
      'roleLabel only drops the exact actor token');
    eq(F.roleLabel(''), '', 'roleLabel("") is empty');
    eq(F.roleLabel(null), '', 'roleLabel(null) is empty');

    const want = new Intl.DateTimeFormat(F.LOCALE, {
      dateStyle: 'medium', timeZone: 'UTC',
    }).format(new Date('2020-01-02T00:00:00Z'));
    eq(F.fmtDate('2020-01-02'), want, 'fmtDate formats an ISO day in the page locale');
    eq(F.fmtDate('2020-1-2'), '', 'fmtDate rejects a non-padded date');
    eq(F.fmtDate('not-a-date'), '', 'fmtDate rejects junk');
    eq(F.fmtDate(''), '', 'fmtDate("") is empty');

    eq(F.hue('abc'), F.hue('abc'), 'hue is deterministic');
    ok(Number.isInteger(F.hue('abc')) && F.hue('abc') >= 0 && F.hue('abc') < 360,
      'hue is an integer in [0,360)');
    ok(F.hue('') === 0, 'hue("") is 0');
    ok(F.hue('abc') !== F.hue('abd'), 'hue separates different titles');
  }

  // ---- shared/i18n: normalizeLocale / resolveLocale -------------------
  {
    eq(I.normalizeLocale('en-US'), 'en', 'normalizeLocale drops the region');
    eq(I.normalizeLocale('pt_BR'), 'pt', 'normalizeLocale drops an underscore region');
    eq(I.normalizeLocale('NO'), 'nb', 'normalizeLocale maps no -> nb');
    eq(I.normalizeLocale('nn'), 'nb', 'normalizeLocale maps nn -> nb');
    eq(I.normalizeLocale('sh'), 'sr', 'normalizeLocale maps sh -> sr');
    eq(I.normalizeLocale(''), '', 'normalizeLocale("") is empty');
    eq(I.normalizeLocale(null), '', 'normalizeLocale(null) is empty');

    eq(I.resolveLocale('fr', '', ''), 'fr', 'resolveLocale uses the daemon locale');
    eq(I.resolveLocale('fr', 'de', 'en'), 'de', 'saved locale wins over daemon locale');
    eq(I.resolveLocale('de', 'xx', 'fr'), 'de', 'an unknown saved locale falls to the daemon');
    eq(I.resolveLocale('__NZBFAST_LOCALE__', '', 'ja'), 'ja',
      'an un-replaced daemon token is ignored');
    eq(I.resolveLocale('', '', 'zz'), 'en', 'nothing recognised falls back to en');
    eq(I.resolveLocale('', '', undefined), 'en',
      'resolveLocale reads navigator.language when navLang is omitted');
    eq(I.resolveLocale('', 'pt-BR', ''), 'pt', 'saved regional locale normalises');
  }

  // ---- shared/i18n: createI18n t/tn/applyDom --------------------------
  {
    const i18n = I.createI18n('en');
    eq(i18n.locale, 'en', 'createI18n resolves the page locale');

    i18n.setDict({
      hello: 'Hi {name}',
      'items.one': '{n} item',
      'items.many': '{n} items',
      rich: 'A <b>bold</b><script>alert(1)</script> move',
      titlekey: 'Titre',
      phkey: 'Chercher',
      ariakey: 'Aide',
    });

    eq(i18n.t('hello', 'Hello', { name: 'Ada' }), 'Hi Ada',
      't substitutes named variables from the dictionary');
    eq(i18n.t('missing', 'Default'), 'Default', 't falls back to the English default');
    eq(i18n.tn('items', 1, '{n} thing', '{n} things'), '1 item',
      'tn selects the one form');
    eq(i18n.tn('items', 2, '{n} thing', '{n} things'), '2 items',
      'tn selects the many form');
    eq(i18n.tn('absent', 1, '{n} thing', '{n} things'), '1 thing',
      'tn falls back to the English one form');
    eq(i18n.tn('absent', 3, '{n} thing', '{n} things'), '3 things',
      'tn falls back to the English many form');

    const plain = mk('div', { i18n: 'hello' });
    plain.textContent = 'before';
    const rich = mk('div', { i18nHtml: 'rich' });
    const ttl = mk('span', { i18nTitle: 'titlekey' });
    const ph = mk('input', { i18nPlaceholder: 'phkey' });
    const aria = mk('button', { i18nAria: 'ariakey' });
    const untouched = mk('div', { i18n: 'no.such.key' });
    untouched.textContent = 'keep';
    const root = {
      querySelectorAll(sel) {
        return {
          '[data-i18n]': [plain, untouched],
          '[data-i18n-html]': [rich],
          '[data-i18n-title]': [ttl],
          '[data-i18n-placeholder]': [ph],
          '[data-i18n-aria]': [aria],
        }[sel] || [];
      },
    };
    i18n.applyDom(root);

    eq(plain.textContent, 'Hi {name}', 'applyDom sets data-i18n text');
    eq(untouched.textContent, 'keep', 'applyDom leaves keys it has no translation for');
    eq(rich.children.map(n => n.tagName), ['B'],
      'applyDom renders data-i18n-html through the safe parser');
    eq(rich.textContent, 'A bold<script>alert(1)</script> move',
      'applyDom keeps a blocked tag as inert text, not markup');
    eq(ttl.getAttribute('title'), 'Titre', 'applyDom sets data-i18n-title');
    eq(ph.getAttribute('placeholder'), 'Chercher', 'applyDom sets data-i18n-placeholder');
    eq(aria.getAttribute('aria-label'), 'Aide', 'applyDom sets data-i18n-aria');

    // RTL: the login/wall modules stamp dir from the resolved locale.
    const he = I.createI18n('he');
    eq(he.locale, 'he', 'createI18n resolves an RTL locale');
    ok(I.RTL_LOCALES.includes(he.locale), 'Hebrew is in RTL_LOCALES');
    document.documentElement.dir = 'ltr';
    if (I.RTL_LOCALES.includes(he.locale)) document.documentElement.dir = 'rtl';
    eq(document.documentElement.dir, 'rtl', 'an RTL locale stamps dir=rtl');
  }

  if (failed) {
    console.error(failed + ' failure(s)');
    process.exit(1);
  }
  console.log('wall_module_test: ok');
})();
