// nzbfast sign-in page module (strict CSP, zero inline scripts).
import { createI18n, RTL_LOCALES } from '../shared/i18n.js';

const DAEMON_LOCALE = document.documentElement.dataset.locale || '';
const i18n = createI18n(DAEMON_LOCALE);
const { locale: LOCALE, t } = i18n;

if (LOCALE !== 'en') {
  document.documentElement.lang = LOCALE;
  if (RTL_LOCALES.includes(LOCALE)) document.documentElement.dir = 'rtl';
  fetch('/i18n/' + LOCALE + '.json')
    .then(r => (r.ok ? r.json() : {}))
    .then(d => {
      i18n.setDict(d);
      i18n.applyDom();
    })
    .catch(() => {});
}

// Every branch is a literal t(key, default) call so web/i18n/extract.js scrapes
// all five strings into en.reference.json and all 27 catalogues.
export function errText(code) {
  switch (code) {
    case 'login.busy':
      return t('login.busy', 'nzbfast is checking other sign-ins right now. Try again in a moment.');
    case 'login.blocked':
      return t('login.blocked', 'Too many tries from this address. Wait a minute, then try again.');
    case 'login.crosssite':
      return t('login.crosssite', "Sign in from nzbfast's own page.");
    case 'login.off':
      return t('login.off', 'This nzbfast has no login set up. Open the dashboard directly.');
    case 'login.nornd':
      return t('login.nornd', 'nzbfast could not start a session. Its log says why.');
    default:
      return t('login.bad', 'That name and password were not accepted.');
  }
}

const f = /** @type {HTMLFormElement|null} */ (document.getElementById('f'));
const e = document.getElementById('e');
const go = /** @type {HTMLButtonElement|null} */ (document.getElementById('go'));
const u = /** @type {HTMLInputElement|null} */ (document.getElementById('u'));
const p = /** @type {HTMLInputElement|null} */ (document.getElementById('p'));

if (f && e && go && u && p) {
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    e.textContent = '';
    const was = go.textContent;
    go.disabled = true;
    go.textContent = t('login.working', 'Signing in…');
    try {
      const body = new URLSearchParams({
        username: u.value,
        password: p.value,
      });
      const post = () => fetch('/login', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      let r;
      try {
        r = await post();
        if (r.status === 503) {
          await new Promise(res => setTimeout(res, 400));
          r = await post();
        }
      } catch (_) {
        e.textContent = t('login.unreachable', 'nzbfast did not answer. Is it still running at this address?');
        return;
      }
      let j = null;
      try { j = await r.json(); } catch (_) {}
      if (j && j.status) {
        location.href = '/';
        return;
      }
      e.textContent = errText((j && j.error) || 'login.bad');
      p.select();
    } finally {
      go.disabled = false;
      go.textContent = was;
    }
  });
  u.focus();
}
