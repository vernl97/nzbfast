// Shared API-key modal for the wall (and available to any other surface).
//
// The wall and the dashboard had near-identical copies of this flow: a strip
// that explains why the key is needed, a promise-gated modal, and a submit
// that proves the pasted key against a mode that actually requires auth
// before adopting it. Keeping one implementation here means the accepted
// refusal strings, the "unreachable" wording and the declined-key persistence
// cannot drift between the two pages.
//
// The host supplies its own state object, fetch transport and modal helpers so
// this module stays a leaf: it imports only shared/dom.js.
import { el, setChildren } from './dom.js';

// A keyless install whose dashboard login is switched on answers "Login
// Required": there is no key to ask for, so the way in is the sign-in form,
// never the key prompt. Shared by the dashboard and wall because both read
// the same API refusal shape.
export function signInIfAsked(j) {
  if (!(j && j.error === 'Login Required')) return false;
  location.assign('/login');
  return true;
}

// A refused stream/daemon answer is not a wrong key; it is "try again later".
const HTTP_GATEWAY = new Set(['HTTP 502', 'HTTP 503', 'HTTP 504']);

export function createAuthModal({
  state,
  api,
  adoptKey,
  authFail,
  t,
  tErr,
  modalOpen,
  modalClose,
  sessionKey = 'nzbfastKeyDeclined',
  unreachable = 'could not reach nzbfast',
  probeExtra = '&output=json',
  noticeButtonClass = 'act ghost',
  busy = null,
  onAccepted = null,
}) {
  function keyNotice(on) {
    const box = document.getElementById('keynotice');
    if (!box) return;
    if (!on) {
      box.classList.remove('on');
      box.replaceChildren();
      return;
    }
    // Already up: leave it alone. The declined branch re-shows it on every
    // failed poll, and rebuilding the button under the cursor would eat the
    // very click it exists for.
    if (box.classList.contains('on')) return;
    setChildren(
      box,
      t('key.needed', 'This daemon needs its API key before the dashboard can show anything. Settings > Security has it on the machine running nzbfast.'),
      ' ',
      el('button', { className: noticeButtonClass, on: { click: reenterKey } }, t('key.enter', 'Enter key')),
    );
    box.classList.add('on');
  }

  function reenterKey() {
    state.keyDeclined = false;
    sessionStorage.removeItem(sessionKey);
    keyNotice(false);
    ensureKey(state.key);
  }

  function ensureKey(failedKey) {
    if (state.key !== failedKey) return Promise.resolve(true);
    if (state.keyDeclined) {
      keyNotice(true);
      return Promise.resolve(false);
    }
    if (!state.keyPrompt) {
      state.keyPrompt = new Promise(resolve => {
        state.keyResolve = resolve;
        const why = document.getElementById('keywhy');
        why.dataset.i18n = failedKey ? 'key.why.wrong' : 'key.why.missing';
        why.textContent = failedKey
          ? t('key.why.wrong', 'The key saved in this browser was refused - the daemon has a different one now (it was changed, or this address now serves a different nzbfast).')
          : t('key.why.missing', 'This browser has not connected to this nzbfast before. Its API key proves you are allowed in.');
        document.getElementById('keyerr').textContent = '';
        const inp = document.getElementById('keyin');
        inp.value = '';
        document.getElementById('keyov').classList.add('on');
        modalOpen(document.getElementById('keymodal'), inp);
      });
    }
    return state.keyPrompt;
  }

  function keyFinish(ok) {
    document.getElementById('keyov').classList.remove('on');
    modalClose(document.getElementById('keymodal'));
    const r = state.keyResolve;
    state.keyResolve = null;
    state.keyPrompt = null;
    if (ok && onAccepted) onAccepted();
    if (r) r(ok);
  }

  function keyCancel() {
    if (!state.keyPrompt) return;
    state.keyDeclined = true;
    sessionStorage[sessionKey] = '1';
    keyNotice(true);
    keyFinish(false);
  }

  function keyToggleShow() {
    const inp = document.getElementById('keyin');
    const btn = document.getElementById('keyshow');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.textContent = show ? t('set.sec.apikey.hide', 'Hide') : t('set.sec.apikey.show', 'Show');
    inp.focus();
  }

  async function keySubmit() {
    const inp = document.getElementById('keyin');
    const err = document.getElementById('keyerr');
    const go = document.getElementById('keygo');
    const v = (inp.value || '').trim();
    if (!v) {
      err.textContent = t('key.err.empty', 'Paste or type the key first.');
      inp.focus();
      return;
    }
    const probe = async () => {
      let j;
      try { j = await api('queue', probeExtra, v); } catch (_) { j = null; }
      if (j == null || j.error === unreachable || HTTP_GATEWAY.has(j.error)) {
        err.textContent = t('key.err.unreachable', 'The daemon did not answer - is nzbfast still running at this address?');
        return;
      }
      if (authFail(j)) {
        err.textContent = t('key.err.wrong', 'That key was refused. Settings > Security on the machine running nzbfast shows the current one.');
        inp.select();
        return;
      }
      if (j.status === false) {
        err.textContent = tErr(j.error) || String(j.error);
        return;
      }
      adoptKey(v);
      state.keyDeclined = false;
      sessionStorage.removeItem(sessionKey);
      keyNotice(false);
      keyFinish(true);
    };
    if (busy) {
      await busy(go, t('key.checking', 'Checking…'), probe);
      return;
    }
    go.disabled = true;
    const lbl = go.textContent;
    go.textContent = t('key.checking', 'Checking…');
    try {
      await probe();
    } finally {
      go.disabled = false;
      go.textContent = lbl;
    }
  }

  return { keyNotice, reenterKey, ensureKey, keyFinish, keyCancel, keyToggleShow, keySubmit };
}
