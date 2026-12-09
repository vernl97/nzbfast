// API transport, auth modal, accessibility plumbing, toast, duplicate prompt,
// and release grab/download actions for /wall.
import { authHeaders, csrfToken, sessionLapsed } from '../shared/auth.js';
import { el, setChildren } from '../shared/dom.js';
import { actSnd, popupErr } from '../shared/sound.js';
import { ERR_UNREACHABLE, st } from './state.js';
import { t, tErr } from './i18n-fmt.js';

export function adoptKey(v) {
  st.key = v;
  if (!csrfToken()) localStorage.nzbfastKey = v;
  st.keyEpoch++;
}

export function initUrlKey() {
  const q = new URLSearchParams(location.search);
  const k = q.get('apikey');
  if (!k) return;
  if (!st.key) {
    adoptKey(k);
  } else if (k !== st.key) {
    st.urlKey = k;
  }
  q.delete('apikey');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
}

export function authFail(j) {
  return !!j && (j.error === 'API Key Incorrect' || j.error === 'API Key Required');
}

export function signInIfAsked(j) {
  if (!(j && j.error === 'Login Required')) return false;
  location.assign('/login');
  return true;
}

export function keyNotice(on) {
  const box = document.getElementById('keynotice');
  if (!box) return;
  if (!on) {
    box.classList.remove('on');
    box.replaceChildren();
    return;
  }
  if (box.classList.contains('on')) return;
  setChildren(
    box,
    t('key.needed', 'This daemon needs its API key before the dashboard can show anything. Settings > Security has it on the machine running nzbfast.'),
    ' ',
    el('button', { className: 'act ghost', on: { click: reenterKey } }, t('key.enter', 'Enter key')),
  );
  box.classList.add('on');
}

export function reenterKey() {
  st.keyDeclined = false;
  sessionStorage.removeItem('nzbfastKeyDeclined');
  keyNotice(false);
  ensureKey(st.key);
}

export function ensureKey(failedKey) {
  if (st.key !== failedKey) return Promise.resolve(true);
  if (st.keyDeclined) {
    keyNotice(true);
    return Promise.resolve(false);
  }
  if (!st.keyPrompt) {
    st.keyPrompt = new Promise(resolve => {
      st.keyResolve = resolve;
      const why = /** @type {HTMLElement} */ (document.getElementById('keywhy'));
      why.dataset.i18n = failedKey ? 'key.why.wrong' : 'key.why.missing';
      why.textContent = failedKey
        ? t('key.why.wrong', 'The key saved in this browser was refused - the daemon has a different one now (it was changed, or this address now serves a different nzbfast).')
        : t('key.why.missing', 'This browser has not connected to this nzbfast before. Its API key proves you are allowed in.');
      document.getElementById('keyerr').textContent = '';
      const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin'));
      inp.value = '';
      document.getElementById('keyov').classList.add('on');
      modalOpen(document.getElementById('keymodal'), inp);
    });
  }
  return st.keyPrompt;
}

export function keyFinish(ok) {
  document.getElementById('keyov').classList.remove('on');
  modalClose(document.getElementById('keymodal'));
  const r = st.keyResolve;
  st.keyResolve = null;
  st.keyPrompt = null;
  if (r) r(ok);
}

export function keyCancel() {
  if (!st.keyPrompt) return;
  st.keyDeclined = true;
  sessionStorage.nzbfastKeyDeclined = '1';
  keyNotice(true);
  keyFinish(false);
}

export function keyToggleShow() {
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin'));
  const btn = document.getElementById('keyshow');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', String(show));
  btn.textContent = show ? t('set.sec.apikey.hide', 'Hide') : t('set.sec.apikey.show', 'Show');
  inp.focus();
}

export async function keySubmit() {
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin'));
  const err = document.getElementById('keyerr');
  const go = /** @type {HTMLButtonElement} */ (document.getElementById('keygo'));
  const v = (inp.value || '').trim();
  if (!v) {
    err.textContent = t('key.err.empty', 'Paste or type the key first.');
    inp.focus();
    return;
  }
  go.disabled = true;
  const lbl = go.textContent;
  go.textContent = t('key.checking', 'Checking…');
  try {
    let j;
    try { j = await api('queue', '&output=json', v); } catch (_) { j = null; }
    if (j == null || j.error === ERR_UNREACHABLE
      || j.error === 'HTTP 502' || j.error === 'HTTP 503' || j.error === 'HTTP 504') {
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
    st.keyDeclined = false;
    sessionStorage.removeItem('nzbfastKeyDeclined');
    keyNotice(false);
    keyFinish(true);
  } finally {
    go.disabled = false;
    go.textContent = lbl;
  }
}

export function fetchFail() {
  return { status: false, error: ERR_UNREACHABLE };
}

export async function api(mode, extra, authKey) {
  if (authKey == null && st.keyPrompt && !(await st.keyPrompt)) {
    return { status: false, error: 'API Key Required' };
  }
  const sent = authKey != null ? authKey : st.key;
  const epoch = st.keyEpoch;
  const hdrs = authHeaders(sent, authKey != null);
  let r;
  try {
    r = await fetch(`/api?mode=${mode}${extra || ''}`, { headers: hdrs });
  } catch (_) {
    return fetchFail();
  }
  let j;
  try { j = await r.json(); } catch (_) { return { status: false, error: 'HTTP ' + r.status }; }
  if (authKey == null && signInIfAsked(j)) return j;
  if (authFail(j) && authKey == null) {
    if (sessionLapsed(hdrs)) return api(mode, extra);
    if (st.keyEpoch !== epoch && st.key !== sent) return api(mode, extra);
    const stored = localStorage.nzbfastKey || '';
    if (stored && stored !== sent && stored !== st.key) {
      adoptKey(stored);
      return api(mode, extra);
    }
    if (st.urlKey && st.urlKey !== sent) {
      const uk = st.urlKey;
      st.urlKey = '';
      adoptKey(uk);
      return api(mode, extra);
    }
    if (await ensureKey(sent)) return api(mode, extra);
  }
  return j;
}

export async function apiPost(mode, body) {
  if (st.keyPrompt && !(await st.keyPrompt)) {
    return { status: false, error: 'API Key Required' };
  }
  const sent = st.key;
  const epoch = st.keyEpoch;
  const hdrs = authHeaders(sent, false);
  let r;
  try {
    r = await fetch(`/api?mode=${mode}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: hdrs,
    });
  } catch (_) {
    return fetchFail();
  }
  let j;
  try { j = await r.json(); } catch (_) { return { status: false, error: 'HTTP ' + r.status }; }
  if (signInIfAsked(j)) return j;
  if (authFail(j)) {
    if (sessionLapsed(hdrs)) return apiPost(mode, body);
    if (st.keyEpoch !== epoch && st.key !== sent) return apiPost(mode, body);
    const stored = localStorage.nzbfastKey || '';
    if (stored && stored !== sent && stored !== st.key) {
      adoptKey(stored);
      return apiPost(mode, body);
    }
    if (await ensureKey(sent)) return apiPost(mode, body);
  }
  return j;
}

export function announce(text) {
  const live = document.getElementById('live');
  if (!live) return;
  live.textContent = '';
  setTimeout(() => { live.textContent = text; }, 60);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';
const _modalPrev = new WeakMap();
const _modalTrap = new WeakMap();

export function modalFocusables(box) {
  return [...box.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null || n.tagName === 'IFRAME');
}

export function modalOpen(box, first) {
  if (!box || _modalTrap.has(box)) return;
  _modalPrev.set(box, document.activeElement);
  const trap = e => {
    if (e.key !== 'Tab') return;
    const f = modalFocusables(box);
    if (!f.length) return;
    const a = f[0];
    const z = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === a || !box.contains(document.activeElement))) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      a.focus();
    }
  };
  _modalTrap.set(box, trap);
  box.addEventListener('keydown', trap);
  const to = first || modalFocusables(box)[0] || box;
  if (to === box && !box.hasAttribute('tabindex')) box.tabIndex = -1;
  try { to.focus(); } catch (_) {}
}

export function modalClose(box) {
  if (!box) return;
  const trap = _modalTrap.get(box);
  if (!trap) return;
  box.removeEventListener('keydown', trap);
  _modalTrap.delete(box);
  const prev = _modalPrev.get(box);
  _modalPrev.delete(box);
  if (prev && document.contains(prev) && prev !== document.body) {
    try { prev.focus(); } catch (_) {}
  }
}

export function press(node, on) {
  if (!node) return;
  node.classList.toggle('on', !!on);
  node.setAttribute('aria-pressed', on ? 'true' : 'false');
}

export function toast(msg, bad) {
  const box = /** @type {HTMLElement & { _h?: number }} */ (document.getElementById('toast'));
  if (bad) {
    actSnd('refuse');
    popupErr(msg);
  }
  box.textContent = msg;
  box.classList.toggle('toastbad', !!bad);
  box.classList.add('show');
  clearTimeout(box._h);
  box._h = setTimeout(() => box.classList.remove('show'), 2600);
}

export function dupeClose(v) {
  document.getElementById('dupeovl').classList.remove('open');
  modalClose(document.querySelector('#dupeovl .dlg'));
  const r = st.dupeResolve;
  st.dupeResolve = null;
  if (r) r(v);
}

export function askDupe(info, play) {
  const queued = info.where === 'queue';
  document.getElementById('dupeTitle').textContent = queued
    ? t('wall.dupe.title.queued', 'This is already in your queue')
    : t('wall.dupe.title.have', 'You already have this');
  document.getElementById('dupeBody').textContent = queued
    ? t('wall.dupe.body.queued', '{name} is already queued to download.', { name: info.name || '' })
    : t('wall.dupe.body.have', '{name} is already in your completed downloads.', { name: info.name || '' });
  const acts = [];
  if (!queued && play) acts.push([t('wall.dupe.playhave', 'Play the copy you have'), 'existing', 'act']);
  acts.push([t('wall.dupe.again', 'Download another copy'), 'again', 'act ghost']);
  acts.push([t('btn.cancel', 'Cancel'), '', 'act ghost']);
  setChildren(
    document.getElementById('dupeActs'),
    acts.map(([label, v, cls]) => el('button', { className: cls, dataset: { v } }, label)),
  );
  document.getElementById('dupeovl').classList.add('open');
  modalOpen(document.querySelector('#dupeovl .dlg'));
  return new Promise(res => { st.dupeResolve = res; });
}

export async function grab(id, play) {
  let dupeOk = '';
  const chk = await api('index_dupe', `&id=${id}`);
  if (chk.busy) {
    toast(t('wall.dupe.busy', 'The index is busy right now, so we could not check whether you already have this. Wait a moment and try again.'), true);
    return;
  }
  if (chk.status && chk.dupe) {
    const choice = await askDupe(chk, play);
    if (!choice) return;
    if (choice === 'existing') {
      toast(t('toast.handoff', 'Handing playback to your player…'));
      m3uHandoff(chk.nzo_id);
      return;
    }
    dupeOk = '&dupe_ok=1';
  }
  const j = await api('index_get', `&id=${id}&priority=${play ? 2 : 1}${dupeOk}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  const nzo = (j.nzo_ids || [])[0];
  toast(play ? t('wall.queuedPlay', 'Queued: opening player…') : t('wall.queued', 'Queued for download'));
  if (play && nzo) m3uHandoff(nzo);
}

export async function m3uHandoff(id) {
  try {
    const r = await fetch('/m3u/' + encodeURIComponent(id), { headers: authHeaders(st.key, false) });
    if (!r.ok) { toast(tErr('failed'), true); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = 'nzbfast.m3u';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (_) {
    toast(tErr('could not reach nzbfast'), true);
  }
}

export async function dlRelNzb(id) {
  try {
    const r = await fetch('/getnzb/' + encodeURIComponent(id) + '.nzb', { headers: authHeaders(st.key, false) });
    if (!r.ok) { toast(tErr('failed'), true); return; }
    const m = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob());
    a.download = m ? m[1] : id + '.nzb';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (_) {
    toast(tErr('could not reach nzbfast'), true);
  }
}

export async function grabSpot(msgid, btn) {
  if (btn) btn.disabled = true;
  const j = await api('spot_grab', `&msgid=${encodeURIComponent(msgid)}&priority=1`);
  if (!j.status) {
    if (btn) btn.disabled = false;
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.queued', 'Queued for download'));
}

export async function grabExt(token, btn) {
  if (btn) btn.disabled = true;
  const j = await api('indexer_grab', `&token=${encodeURIComponent(token)}&priority=1`);
  if (!j.status) {
    if (btn) btn.disabled = false;
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.queued', 'Queued for download'));
}
