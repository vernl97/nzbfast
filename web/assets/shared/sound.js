// ONE press/warning/error sound engine for every page nzbfast serves that
// has controls on it: the dashboard and the wall.

let _sndOn = typeof localStorage !== 'undefined' ? localStorage.nzbfastSounds !== 'off' : true;
let AC = null;
let sndMaster = null;

/**
 * Legacy Safari exposes only the prefixed AudioContext constructor.
 * @typedef {Window & typeof globalThis & {webkitAudioContext: typeof AudioContext}} SoundWindow
 */
/**
 * Any allowlisted press target may expose `disabled` (button, input, select).
 * @typedef {HTMLElement & {disabled?: boolean}} SoundTarget
 */

export const sndPrefs = (() => {
  try {
    return (typeof localStorage !== 'undefined' && JSON.parse(localStorage.nzbfastSnd)) || {};
  } catch (_) {
    return {};
  }
})();

sndPrefs.ev = sndPrefs.ev || {};
if (!(sndPrefs.vol >= 0)) sndPrefs.vol = 0.5;
if (!sndPrefs.speedMode) sndPrefs.speedMode = 'off';
if (!(sndPrefs.toneSecs > 0)) sndPrefs.toneSecs = 2;

export function getSndOn() { return _sndOn; }
export function setSndOn(v) { _sndOn = Boolean(v); }
export function getSndMaster() { return sndMaster; }

export function saveSndPrefs() {
  try { localStorage.nzbfastSnd = JSON.stringify(sndPrefs); } catch (_) {}
}

export function actx() {
  AC = AC || new (window.AudioContext
    || /** @type {SoundWindow} */ (window).webkitAudioContext)();
  if (AC.state === 'suspended') AC.resume();
  if (!sndMaster) {
    sndMaster = AC.createGain();
    sndMaster.connect(AC.destination);
  }
  // Perceptual volume: square the slider so 50% sounds like half.
  sndMaster.gain.value = sndPrefs.vol * sndPrefs.vol;
  return AC;
}

const SND_Q_MAX = 8;
const SND_Q_STALE_MS = 400;
let sndQ = [];
let sndQArmed = false;

function queueNote(ac, freq, opts) {
  if (sndQ.length >= SND_Q_MAX) return;
  sndQ.push({ freq, opts, at: Date.now() });
  if (sndQArmed) return;
  sndQArmed = true;
  const flush = () => {
    sndQArmed = false;
    const q = sndQ;
    sndQ = [];
    if (ac.state !== 'running') return;
    const now = Date.now();
    for (const n of q) {
      if (now - n.at <= SND_Q_STALE_MS) note(n.freq, n.opts);
    }
  };
  try { ac.resume().then(flush, flush); } catch (_) { sndQArmed = false; sndQ = []; }
}

export function note(freq, { at = 0, dur = 0.3, type = 'sine', gain = 0.09, to = null } = {}) {
  const ac = actx();
  if (ac.state !== 'running') {
    queueNote(ac, freq, { at, dur, type, gain, to });
    return;
  }
  const t = ac.currentTime + at + 0.005;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g);
  g.connect(sndMaster);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const ACT = {
  click:  () => note(1750, { dur: 0.07, gain: 0.14, to: 650 }),
  up:     () => { note(587.33, { dur: 0.06, gain: 0.12 }); note(880, { at: 0.05, dur: 0.1, gain: 0.12 }); },
  down:   () => { note(880, { dur: 0.06, gain: 0.12 }); note(587.33, { at: 0.05, dur: 0.1, gain: 0.12 }); },
  top:    () => [659.26, 987.77, 1318.5].forEach((f, i) => note(f, { at: i * 0.045, dur: 0.1, gain: 0.1 })),
  remove: () => { note(392, { dur: 0.07, gain: 0.13, type: 'triangle', to: 196 }); note(147, { at: 0.06, dur: 0.15, gain: 0.11, type: 'triangle' }); },
  drop:   () => { note(330, { dur: 0.05, gain: 0.1, type: 'triangle' }); note(220, { at: 0.04, dur: 0.13, gain: 0.12, type: 'triangle' }); },
  on:     () => { note(523.25, { dur: 0.05, gain: 0.11, type: 'square' }); note(1046.5, { at: 0.045, dur: 0.09, gain: 0.06, type: 'square' }); },
  off:    () => { note(1046.5, { dur: 0.05, gain: 0.06, type: 'square' }); note(523.25, { at: 0.045, dur: 0.09, gain: 0.11, type: 'square' }); },
  bottom: () => [1318.5, 987.77, 659.26].forEach((f, i) => note(f, { at: i * 0.045, dur: 0.1, gain: 0.1 })),
  open:   () => note(740, { dur: 0.07, gain: 0.08, to: 1245 }),
  close:  () => note(1245, { dur: 0.07, gain: 0.08, to: 740 }),
  tab:    () => note(1046.5, { dur: 0.05, gain: 0.07, type: 'square' }),
  select: () => note(1568, { dur: 0.045, gain: 0.055 }),
  nav:    () => { note(880, { dur: 0.06, gain: 0.09 }); note(1174.7, { at: 0.055, dur: 0.11, gain: 0.07 }); },
  warn:   () => { note(466.16, { dur: 0.1, gain: 0.12, type: 'triangle' }); note(466.16, { at: 0.16, dur: 0.14, gain: 0.12, type: 'triangle' }); },
  refuse: () => { note(196, { dur: 0.11, gain: 0.11, type: 'sawtooth' }); note(174.61, { at: 0.1, dur: 0.18, gain: 0.11, type: 'sawtooth' }); },
};

export function actSnd(kind) {
  if (!_sndOn) return;
  sndQ = [];
  const pref = kind === 'warn' ? 'warn' : kind === 'refuse' ? 'refuse' : 'click';
  if (sndPrefs.ev[pref] === false) return;
  try { (ACT[kind] || ACT.click)(); } catch (_) {}
}

export function clickBlip(kind) {
  actSnd(kind);
}

export function sndKindFor(el) {
  const explicit = el.getAttribute('data-snd');
  if (explicit) return explicit;
  const tag = el.tagName.toLowerCase();
  if (el.type === 'checkbox') return el.checked ? 'off' : 'on';
  const pressed = el.getAttribute('aria-pressed');
  if (pressed === 'true' || pressed === 'false') {
    const par = el.parentElement;
    const siblings = par ? par.querySelectorAll(':scope > [aria-pressed]').length : 1;
    return siblings > 1 ? 'tab' : (pressed === 'true' ? 'off' : 'on');
  }
  const expanded = el.getAttribute('aria-expanded');
  if (expanded === 'true' || expanded === 'false') return expanded === 'true' ? 'close' : 'open';
  if (tag === 'summary') return el.parentElement && el.parentElement.open ? 'close' : 'open';
  if (tag === 'select') return 'open';
  if (el.classList.contains('danger')) return 'remove';
  if (tag === 'a') {
    const h = el.getAttribute('href') || '';
    return (h && h.charAt(0) !== '#' && !/^javascript:/i.test(h)) ? 'nav' : 'click';
  }
  const first = Array.from((el.textContent || '').trim())[0] || '';
  return {
    '\u2715': 'remove', '\u2716': 'remove', '\u00d7': 'remove', '\u{1F5D1}': 'remove',
    '\u2191': 'up', '\u2193': 'down', '\u23eb': 'top', '\u23ec': 'bottom',
  }[first] || 'click';
}

export const SND_PRESS_SEL = ['button', 'select', 'a', '[data-act]', 'summary', 'input[type=checkbox]'];

let hooksInstalled = false;
export function initSoundHooks() {
  if (hooksInstalled || typeof window === 'undefined') return;
  hooksInstalled = true;

  addEventListener('pointerdown', e => {
    const el = e.target;
    const target = el instanceof Element
      ? /** @type {SoundTarget|null} */ (el.closest(SND_PRESS_SEL.join(',')))
      : null;
    if (!target || target.disabled) return;
    if (!target.hasAttribute('data-noblip')) clickBlip(sndKindFor(target));
    target.classList.remove('clickflash');
    void target.offsetWidth;
    target.classList.add('clickflash');
  }, true);

  const unlockAudio = () => { try { actx(); } catch (_) {} };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
    addEventListener(ev, unlockAudio, { capture: true, once: true });
  }

  addEventListener('change', e => {
    const el = e.target;
    if (!(el instanceof Element)) return;
    const tag = el.tagName.toLowerCase();
    const type = (/** @type {HTMLInputElement} */ (el).type || '').toLowerCase();
    if (type === 'checkbox' || type === 'radio' || type === 'file') return;
    if (tag === 'select' || tag === 'textarea' || (tag === 'input' &&
      ['text', 'number', 'password', 'email', 'search', 'url', 'tel', 'range', 'color', 'date'].indexOf(type) >= 0)) {
      actSnd('select');
    }
  }, true);

  const nativeConfirm = window.confirm.bind(window);
  const nativePrompt = window.prompt.bind(window);
  window.confirm = m => { actSnd('warn'); return nativeConfirm(m); };
  window.prompt = (m, d) => { actSnd('open'); return nativePrompt(m, d); };
}

export function popupErr(msg) {
  if (!sndPrefs.popupErr || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  try { new Notification('nzbfast', { body: String(msg || '').slice(0, 240) }); } catch (_) {}
}
