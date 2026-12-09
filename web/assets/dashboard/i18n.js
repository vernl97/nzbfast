// Dashboard leaf: catalogue translation and locale-bound formatting.
//
// It depends only on leaves (shared/i18n.js, shared/format.js, env.js and
// state.js), which lets fmt.js and api.js use the same t()/num()/unit()/rate
// bindings without importing core.js. core.js re-exports this surface so the
// rest of the dashboard keeps its historical import path.
import { createI18n } from '../shared/i18n.js';
import { UNIT_EN, createFormatters } from '../shared/format.js';
import { LOCALE } from './env.js';
import { UNIT_BITS } from './state.js';

export { UNIT_EN };

const i18n = createI18n(LOCALE);

// Live mirror of the active catalogue ({} = English). Callers that walk the
// catalogue DOM directly (applyI18n) read this; _set_I18N keeps both in step.
export let I18N = {};

export function _set_I18N(v) {
  I18N = v || {};
  i18n.setDict(I18N);
  return I18N;
}

export function t(k, en, p) {
  return i18n.t(k, en, p);
}

// Plural selection via CLDR categories, with dashboard semantics: an
// unmatched category falls back to .many, and the English default follows
// only one-vs-many. Kept in one place rather than re-derived per consumer.
export const _pr = new Intl.PluralRules(LOCALE);

export function tn(base, n, enOne, enMany, extra) {
  const dict = i18n.dict;
  const cat = _pr.select(n);
  const suf = dict[base + '.' + cat] != null ? cat : 'many';
  return i18n.t(base + '.' + suf, cat === 'one' ? enOne : enMany, { n, ...(extra || {}) });
}

export function tErr(m) {
  return m == null ? m : (i18n.dict['err.' + m] ?? m);
}

export function tStatus(s) {
  return s == null ? s : (i18n.dict['status.' + s] ?? s);
}

// Locale-aware decimal formatting (comma locales), grouping off so English
// output stays byte-identical to toFixed. Cached: this runs in the chart loop.
export const _nf = {};

export function num(v, d) {
  (_nf[d] ??= new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
    useGrouping: false,
  }));
  return _nf[d].format(v);
}

export function unit(k) {
  return t('unit.' + k, UNIT_EN[k]);
}

// The canonical rate and byte formatters (shared/format.js). UNIT_BITS is a
// state leaf binding so a bits/bytes flip is seen live by rateParts.
const fmt = createFormatters({
  unit,
  num,
  getUnitBits: () => UNIT_BITS,
});

export const rateParts = fmt.rateParts;
export const fmtRate = fmt.fmtRate;
export const fmtBytes = fmt.fmtBytes;
export const fmtMB = fmt.fmtMB;
export const fmtSize = fmt.fmtSize;
export const fmtGB = fmt.fmtGB;
