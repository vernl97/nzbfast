// Shared i18n core for dashboard, wall, and login.
// English is the source language and lives inline in markup + t() defaults;
// non-English locales fetch /i18n/<lang>.json.

import { renderSafeHtml } from './dom.js';

export const LOCALES = [
  'en', 'fr', 'de', 'it', 'es', 'nl', 'pt', 'sv', 'da', 'nb', 'fi', 'tr', 'ro',
  'ru', 'pl', 'cs', 'uk', 'el', 'ja', 'he', 'ar', 'fa', 'hu', 'sk', 'hr', 'sr', 'bg', 'sl',
];

export const RTL_LOCALES = ['he', 'ar', 'fa'];

const ALIAS = { no: 'nb', nn: 'nb', sh: 'sr' };

export function normalizeLocale(v) {
  const p = String(v || '').toLowerCase().split(/[-_]/)[0];
  return ALIAS[p] || p;
}

export function resolveLocale(daemonLocale, savedLocale, navLang) {
  let saved = savedLocale;
  if (saved === undefined) {
    try { saved = localStorage.nzbfastLocale || ''; } catch (_) { saved = ''; }
  }
  const dloc = daemonLocale && !String(daemonLocale).startsWith('__') ? daemonLocale : '';
  const nav = navLang !== undefined
    ? navLang
    : (typeof navigator !== 'undefined' ? navigator.language : '');
  for (const c of [saved, dloc, nav]) {
    const p = normalizeLocale(c);
    if (LOCALES.includes(p)) return p;
  }
  return 'en';
}

export function createI18n(daemonLocale) {
  const locale = resolveLocale(daemonLocale);
  let dict = {};
  let pr = null;
  try { pr = new Intl.PluralRules(locale); } catch (_) {}

  function t(k, en, vars) {
    let s = dict[k] ?? en;
    if (vars) {
      for (const [vk, vv] of Object.entries(vars)) {
        s = s.replaceAll('{' + vk + '}', String(vv));
      }
    }
    return s;
  }

  function tn(base, n, one, many, vars) {
    const cat = pr ? pr.select(n) : (n === 1 ? 'one' : 'other');
    const form = dict[base + '.' + cat] ?? (cat === 'one'
      ? (dict[base + '.one'] ?? one)
      : (dict[base + '.many'] ?? many));
    return t('__raw__', form, { n, ...(vars || {}) });
  }

  function applyDom(root = document) {
    root.querySelectorAll('[data-i18n]').forEach(el => {
      const ds = /** @type {HTMLElement} */ (el).dataset;
      const tr = dict[ds.i18n];
      if (tr != null) el.textContent = tr;
    });
    root.querySelectorAll('[data-i18n-html]').forEach(el => {
      const ds = /** @type {HTMLElement} */ (el).dataset;
      const tr = dict[ds.i18nHtml];
      if (tr != null) renderSafeHtml(el, tr);
    });
    root.querySelectorAll('[data-i18n-title]').forEach(el => {
      const ds = /** @type {HTMLElement} */ (el).dataset;
      const tr = dict[ds.i18nTitle];
      if (tr != null) el.setAttribute('title', tr);
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const ds = /** @type {HTMLElement} */ (el).dataset;
      const tr = dict[ds.i18nPlaceholder];
      if (tr != null) el.setAttribute('placeholder', tr);
    });
    root.querySelectorAll('[data-i18n-aria]').forEach(el => {
      const ds = /** @type {HTMLElement} */ (el).dataset;
      const tr = dict[ds.i18nAria];
      if (tr != null) el.setAttribute('aria-label', tr);
    });
  }

  function setDict(d) {
    dict = d || {};
  }

  return {
    locale,
    get dict() { return dict; },
    setDict,
    t,
    tn,
    applyDom,
  };
}
