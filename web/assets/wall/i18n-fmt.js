// i18n and display formatters for /wall.
import { resolveLocale, RTL_LOCALES } from '../shared/i18n.js';
import { DAEMON_LOCALE, st } from './state.js';

export const LOCALE = resolveLocale(DAEMON_LOCALE);
export { RTL_LOCALES };

let I18N = {};
const _pr = new Intl.PluralRules(LOCALE);
const _nf = {};

export function setI18n(d) {
  I18N = d || {};
}

export function t(k, en, p) {
  let s = I18N[k] ?? en;
  if (p) {
    for (const [a, b] of Object.entries(p)) s = s.split('{' + a + '}').join(b);
  }
  return s;
}

export function tn(base, n, enOne, enMany) {
  const cat = _pr.select(n);
  const suf = I18N[base + '.' + cat] != null ? cat : 'many';
  return t(base + '.' + suf, cat === 'one' ? enOne : enMany, { n });
}

export function tErr(m) {
  return m == null ? m : (I18N['err.' + m] ?? m);
}

export function num(v, d) {
  (_nf[d] ??= new Intl.NumberFormat(LOCALE, {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
    useGrouping: false,
  }));
  return _nf[d].format(v);
}

export function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(node => {
    const el = /** @type {HTMLElement} */ (node);
    const tr = I18N[el.dataset.i18n];
    if (tr == null) return;
    const n = el.firstChild;
    if (n && n.nodeType === 3 && el.children.length) {
      n.nodeValue = n.nodeValue.replace(/\S(?:[\s\S]*\S)?/, tr);
    } else {
      el.textContent = tr;
    }
  });
  document.querySelectorAll('[data-i18n-title]').forEach(node => {
    const el = /** @type {HTMLElement} */ (node);
    const tr = I18N[el.dataset.i18nTitle];
    if (tr == null) return;
    el.title = tr;
    if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', tr);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(node => {
    const el = /** @type {HTMLInputElement|HTMLTextAreaElement} */ (node);
    const tr = I18N[el.dataset.i18nPlaceholder];
    if (tr != null) el.placeholder = tr;
  });
}

export const UNIT_EN = { GB: 'GB', TB: 'TB' };
const UNIT_T = {
  GB: () => t('unit.GB', 'GB'),
  TB: () => t('unit.TB', 'TB'),
};
export function unit(k) { const f=UNIT_T[k]; return f?f():UNIT_EN[k]; }

export const gb = n => (
  n >= 1e12 ? num(n / 1e12, 2) + ' ' + unit('TB') : num(n / 1e9, n < 10e9 ? 2 : 1) + ' ' + unit('GB')
);

export const fmtVotes = n => (
  n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n)
);

export function fmtDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
  const d = new Date(iso + 'T00:00:00Z');
  if (isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
  } catch (_) {
    return iso;
  }
}

export function age(ts) {
  if (!ts) return '-';
  const s = Date.now() / 1e3 - ts;
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm';
  if (s < 86400) return Math.round(s / 3600) + 'h';
  if (s < 86400 * 365) return Math.round(s / 86400) + 'd';
  return (s / 86400 / 365).toFixed(1) + 'y';
}

export function fixCase(s) {
  s = s == null ? '' : String(s);
  if (!s.includes(' ')) return s;
  return s
    .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Xiii|Xiv|Xv)\b/g, m => m.toUpperCase())
    .replace(/\b(Us|Uk|Usa|Wwe|Nhl|Nba|Nfl|Ufc|Fbi|Cia|Swat|Nasa|Bbc|Cnn|Espn|Uefa)\b/g, m => m.toUpperCase());
}

export function hue(s) {
  let h = 0;
  for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 360;
}

export function phBg(title) {
  const h = hue(title);
  return `linear-gradient(160deg,hsl(${h} 42% 26%),hsl(${(h + 40) % 360} 50% 14%) 70%,hsl(${(h + 70) % 360} 40% 9%))`;
}

export function phq(s) {
  return (typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches)
    ? s.replace(/\s*\( \/ \)\s*$/, '')
    : s;
}

export function stripKbdHint() {
  const q = /** @type {HTMLInputElement} */ (document.getElementById('q'));
  if (!q) return;
  q.placeholder = phq(q.placeholder);
  q.dataset.lr = '1';
  q.setAttribute('aria-label', q.placeholder.replace(/\s*\( \/ \)\s*$/, ''));
}

export function bestQuality(c) {
  const order = ['2160p REMUX', '2160p', '1080p REMUX', '1080p', '720p'];
  const qs = c.releases.map(r => r.quality).filter(Boolean);
  for (const o of order) {
    if (qs.some(q => q.startsWith(o.split(' ')[0]) && (o.includes('REMUX') ? q.includes('REMUX') : true))) {
      return o;
    }
  }
  return qs[0] || '';
}

export const isMatched = c => !!(c.poster || c.overview || c.rating);

export function customName(k) {
  const c = st.customCats.find(x => x.slug === k);
  return c ? (c.name || c.slug) : null;
}

export const canWatch = k => k === 'tv' || k === 'movie' || customName(k) !== null;

export function watchTip(k) {
  if (k === 'tv') return t('wall.watch.tv', 'auto-grab new episodes as they appear, upgrading quality automatically');
  if (k === 'movie') return t('wall.watch.movie', "auto-grab this film when it appears (or a better version than what's here)");
  return t('wall.watch.cat', 'auto-grab new {cat} releases matching this title as they appear, upgrading quality automatically', {
    cat: customName(k) || k,
  });
}

export function rotName(r) {
  let n = r.title || r.name;
  if (r.season != null && r.episode != null) {
    n += ` S${String(r.season).padStart(2, '0')}E${String(r.episode).padStart(2, '0')}`;
  } else if (r.year) {
    n += ` (${r.year})`;
  }
  return n;
}

export function roleLabel(r) {
  return (r || '').split(',').map(x => x.trim()).filter(x => x && x !== 'actor')
    .map(x => x.replace(/\b\w/g, c => c.toUpperCase())).join(' · ');
}

export function candGap(sec) {
  const v = Math.abs(sec | 0);
  return v >= 172800 ? Math.round(v / 86400) + 'd'
    : v >= 5400 ? Math.round(v / 3600) + 'h'
    : Math.max(1, Math.round(v / 60)) + 'm';
}

export function sessDt(s) {
  const a = Math.abs(s);
  const v = a < 5400 ? Math.max(1, Math.round(a / 60)) + 'm'
    : a < 172800 ? Math.round(a / 3600) + 'h'
    : Math.round(a / 86400) + 'd';
  return (s < 0 ? '-' : '+') + v;
}
