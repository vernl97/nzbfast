// Dashboard leaf: API transport and the credential/session state it owns.
//
// Why this is a leaf: api() is called from every domain (queue, settings,
// charts, the key modal itself), and it needs the credential epoch, launch
// handoff, URL repair and rotation promises to be the SAME mutable state for
// every caller. Keeping that state here - with no import back into core.js or
// any domain module - makes the auth loop a leaf instead of a cycle. core.js
// re-exports this surface for compatibility, so call sites keep their import.
import { authFail, authHeaders, csrfToken, sessionLapsed } from '../shared/auth.js';
import { createAuthModal, signInIfAsked } from '../shared/auth-modal.js';
import { t, tErr } from './i18n.js';

// Every failure the daemon can answer with is a JSON {status:false,error}
// body, so callers all test j.status. A failure it CANNOT answer that way -
// a 414 on an over-long request line, a 502 from a reverse proxy, a
// truncated body - used to reject the promise instead, and since the
// onclick handlers drop the promise, the save simply vanished with no
// toast. Turning it into the same shape means the existing !j.status
// branch reports it, for all ~60 callers at once.
export function httpFail(r) { return { status: false, error: 'HTTP ' + r.status }; }

// The other half of that hole: a request that never gets an answer at all -
// the daemon restarting, the machine asleep, the network gone - REJECTS the
// fetch, and the same dropped promises swallowed it. Same failure shape as
// httpFail, reported by the same !j.status branch the callers already have.
export const ERR_UNREACHABLE = 'could not reach nzbfast';

export function fetchFail() { return { status: false, error: ERR_UNREACHABLE }; }

export async function readJson(r) {
  // Auth refusals are 403 with the same JSON error body (SAB parity);
  // authFail() needs the phrase from that body, not a bare HTTP code.
  try { const j = await r.json(); if (r.ok || (j && j.error)) return j; } catch (_) {}
  return httpFail(r);
}

// ---- Credential state ---------------------------------------------------
export let key = localStorage.nzbfastKey || '';

export function _set_key(__v) { return (key = __v); }

// Every adoption of a different key goes through here, and every one of
// them bumps the epoch. A 403 is only ever news about the key the request
// CARRIED: if the page has moved on since it went out, the refusal says
// nothing about the key the page holds now, and asking the user for one
// would be asking about a credential that no longer exists. api() compares
// the epoch it sent under against this one for exactly that reason.
export let keyEpoch = 0;

// TODO 19: with a session in force the key is NOT written to localStorage.
// A key stored BEFORE the login was set up is left alone rather than
// deleted, because deleting it would strand a user who then turns the login
// off again.
export function adoptKey(v) {
  key = v;
  if (!csrfToken()) localStorage.nzbfastKey = v;
  keyEpoch++;
}

// A rotation THIS page is performing (Create new, or typing your own key
// into Settings). Between the request going out and its answer being
// adopted, the daemon's key and this page's key genuinely disagree, so
// every poll already in flight comes back refused. Those refusals must wait
// for the mint rather than open the key modal.
export let keyRotating = null, keyRotateDone = null;

export function keyRotateStart() { if (!keyRotating) keyRotating = new Promise(r => { keyRotateDone = r; }); }

export function keyRotateEnd() { const r = keyRotateDone; keyRotating = null; keyRotateDone = null; if (r) r(); }

// A URL key never displaces a stored key up front: it is kept aside, and
// api() adopts it only after the stored key is actually refused.
export let urlKey = '';

export function _set_urlKey(__v) { return (urlKey = __v); }

// A launch handoff token is traded for a key; api() holds on this promise
// before sending, and keyRotating is the belt for anything that got out
// anyway.
export let keyHandoff = null;

// NZB key typed this session (never persisted) - authorizes the first apikey
// bootstrap.
export let nzbkeyMem = '';

export function _set_nzbkeyMem(__v) { return (nzbkeyMem = __v); }

// ---- Key modal ----------------------------------------------------------
export let keyPrompt = null;
export let keyResolve = null;
export let keyDeclined = sessionStorage.nzbfastKeyDeclined === '1';

export function _set_keyDeclined(__v) { return (keyDeclined = __v); }

// Accessor bridge for shared/auth-modal.js: keep the exported `let` bindings
// live while the shared factory writes prompt/declined/resolve through the
// same object.
const authState = {
  get key() { return key; },
  set key(v) { key = v; },
  get keyEpoch() { return keyEpoch; },
  get keyDeclined() { return keyDeclined; },
  set keyDeclined(v) { keyDeclined = v; },
  get keyPrompt() { return keyPrompt; },
  set keyPrompt(v) { keyPrompt = v; },
  get keyResolve() { return keyResolve; },
  set keyResolve(v) { keyResolve = v; },
};

// Dashboard UI hooks injected by core during module evaluation, before
// init_layout's direct tick(). Keeping them here avoids importing core.js or
// services.js (which would recreate the cycle).
const ui = { modalOpen: null, modalClose: null, busy: null, onAccepted: null };
let authModal = null;

export function configureAuthUi(hooks) {
  Object.assign(ui, hooks);
}

function modal() {
  if (!authModal) {
    authModal = createAuthModal({
      state: authState,
      api,
      adoptKey,
      authFail,
      t,
      tErr,
      modalOpen: (...a) => ui.modalOpen(...a),
      modalClose: (...a) => ui.modalClose(...a),
      busy: (...a) => ui.busy(...a),
      onAccepted: (...a) => { if (ui.onAccepted) ui.onAccepted(...a); },
      probeExtra: '&limit=1&output=json',
      noticeButtonClass: 'ghost mini',
      unreachable: ERR_UNREACHABLE,
    });
  }
  return authModal;
}

export function keyNotice(on) { return modal().keyNotice(on); }
export function reenterKey() { return modal().reenterKey(); }
export function ensureKey(failedKey) { return modal().ensureKey(failedKey); }
export function keyFinish(ok) { return modal().keyFinish(ok); }
export function keyCancel() { return modal().keyCancel(); }
export function keyToggleShow() { return modal().keyToggleShow(); }
export function keySubmit() { return modal().keySubmit(); }

// ---- Transport ----------------------------------------------------------
// `post` sends the same query-string request as a POST. Modes that reach
// out to an address the caller picked (notify_test) or that are
// irreversible (shutdown) require it, so a page you merely visit cannot
// fire them with an <img> or a link prefetch.
export async function api(mode, extra, authKey, post, signal) {
  // A launch handoff still in flight: the key is one round trip away, so
  // hold rather than send a request that is certain to be refused.
  if (authKey == null && keyHandoff) await keyHandoff;
  // While the key modal is up, later callers (the 1 Hz poll keeps ticking)
  // wait on its outcome instead of racing more 403s past it - the daemon
  // rate-limits bad keys per IP, and a minute of open modal must not spend
  // that budget. Explicit one-shot credentials go straight through.
  if (authKey == null && keyPrompt && !(await keyPrompt))
    return { status: false, error: 'API Key Required' };
  const sent = authKey != null ? authKey : key;
  // Which key generation this request goes out under - read BEFORE the
  // fetch, compared after (see keyEpoch).
  const epoch = keyEpoch;
  // The key rides the X-Api-Key header, not the query string, so it stays
  // out of reverse-proxy access logs, browser history and Referer headers.
  const hdrs = authHeaders(sent, authKey != null);
  if (signal && signal.aborted) return fetchFail();
  let r;
  try {
    r = await fetch(`/api?mode=${mode}${extra || ''}`,
      { method: post ? 'POST' : 'GET', headers: hdrs, signal });
  } catch (_) { return fetchFail(); }
  const j = await readJson(r);
  // authKey set = an explicit one-shot credential (the apikey bootstrap):
  // never prompt for it, surface the error instead.
  if (authKey == null && signInIfAsked(j)) return j;
  if (authFail(j) && authKey == null) {
    // A dead session's token was refused: retry under the key first.
    if (sessionLapsed(hdrs)) return api(mode, extra, undefined, post, signal);
    // A rotation started in this page after this request went out: the
    // refusal is about the key it carried, and the replacement is already
    // on its way. Wait for it rather than putting a modal in front of the
    // person who is pressing the button.
    if (keyRotating) await keyRotating;
    // The key moved on while this was in flight: retry under the current
    // one before deciding anybody needs to be asked for anything.
    if (keyEpoch !== epoch && key !== sent) return api(mode, extra, undefined, post, signal);
    // Another surface on this origin already re-paired. localStorage is
    // shared between the dashboard and the wall, but each caches its own
    // copy at load.
    const stored = localStorage.nzbfastKey || '';
    if (stored && stored !== sent && stored !== key) {
      adoptKey(stored);
      return api(mode, extra, undefined, post, signal);
    }
    // Stored key refused and a different one arrived on the launch URL:
    // adopt that one and retry before involving the user.
    if (urlKey && urlKey !== sent) {
      const uk = urlKey; urlKey = '';
      adoptKey(uk);
      return api(mode, extra, undefined, post, signal);
    }
    if (await ensureKey(sent)) return api(mode, extra, undefined, post, signal);
  }
  return j;
}

// ---- Startup wiring -----------------------------------------------------
// First run: the launcher opens this page with ?apikey=<it>. Adopt it, then
// strip it from the URL so it does not sit in history or travel in a copied
// link. A URL key never displaces a stored key up front.
export function init_url_key() {
  const q = new URLSearchParams(location.search), k = q.get('apikey');
  if (!k) return;
  if (!key) { adoptKey(k); }
  else if (k !== key) urlKey = k;
  q.delete('apikey');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
}

// The daemon opened the browser itself: the URL carries a one-time handoff
// token (argv is world-readable on Linux), traded here for the key.
export function init_handoff() {
  const q = new URLSearchParams(location.search), h = q.get('handoff');
  if (!h) return;
  q.delete('handoff');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  keyRotateStart();
  const trade = fetch('/handoff', { method: 'POST', body: h })
    .then(r => r.ok ? r.json() : null)
    .then(j => {
      const k = j && j.apikey;
      if (!k) return;
      // Same rule as a URL key: never displace a stored key up front. A
      // launcher can hand over a key this browser has already rotated away
      // from, and clobbering a working one locks the page out.
      if (!key) adoptKey(k);
      else if (k !== key) urlKey = k;
    })
    .catch(() => {});
  // A hung exchange must never become a hung page. Both holds are only an
  // optimisation - they keep a dozen certain refusals out of the auth-failure
  // log - so they expire on their own, and the page carries on into the
  // modal. A trade that lands after the timeout still adopts its key.
  keyHandoff = Promise.race([trade, new Promise(r => setTimeout(r, 10000))])
    .finally(() => { keyHandoff = null; keyRotateEnd(); });
}

// Another tab on this origin paired or rotated. localStorage is shared
// between every dashboard and wall tab, but each cached its own copy at
// load, so without this the other surfaces sit refused - and ask, one modal
// each, for a key the user has already handed over next door. The event
// fires only in OTHER tabs, so it cannot loop back on the one that rotated.
export function init_auth_sync() {
  addEventListener('storage', e => {
    if (e.key !== 'nzbfastKey' || !e.newValue || e.newValue === key) return;
    adoptKey(e.newValue);
    _set_keyDeclined(false);
    sessionStorage.removeItem('nzbfastKeyDeclined');
    keyNotice(false);
    if (keyPrompt) keyFinish(true);   // the open modal's question just got answered
  });
}
