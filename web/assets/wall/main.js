// Entry point for /wall: wires shared sound/signout, DOM listeners, hash boot,
// periodic refresh, and i18n catalogue loading.
import { setChildren } from '../shared/dom.js';
import { revealSignoutPill, signOut } from '../shared/signout.js';
import { initSoundHooks, SND_PRESS_SEL } from '../shared/sound.js';
import {
  FINE, IDX_ON, PHONE_MQ, REL_LIMIT_MAX, REL_MAX, SPOT_ON, WEB_LOGIN,
  capMap, cardByKey, effTile, grpOn, relKey, st,
} from './state.js';
import {
  LOCALE, RTL_LOCALES, applyI18n, fixCase, setI18n, stripKbdHint, t, tn,
} from './i18n-fmt.js';
import {
  adoptKey, announce, api, dupeClose, grabExt, grabSpot, initUrlKey,
  keyCancel, keyFinish, keyNotice, keySubmit, keyToggleShow, toast,
} from './api.js';
import {
  idxOffPage, loadGrpNames, makePh, maybeMore, navPillName, refresh, render,
  renderAffNote, renderChips, renderGrpBar, renderPeopleBar, setGrpFilter,
  showUnmatched, wallFetch,
} from './grid.js';
import {
  applyZoom, browseFetch, chipFades, grpCtl, grpSelState, grpSelect,
  hovFetch, hovHide, hovOn, hovPlace, hovShow, listInfo, reflowBar,
  renderDir, renderGroups, renderList, setDensity, setSortDir, setView,
  setZoom, spotCtl, syncTabs, syncViews, toggleExp, toggleViewMenu,
  updateSelBar, viewBadge,
} from './releases.js';
import {
  closeOvl, fetchSuggest, hideKey, loadHidCount, nameControls, openCard,
  openHidden, unhideKey,
} from './sheet.js';
import { initArrivals, periodicRefresh, showArrivals, tipPoll } from './arrivals.js';

// Hydrate initial [data-hide] markers into CSSOM display:none before first render
// so existing `el.style.display = ''` show-paths work identically under strict CSP.
document.querySelectorAll('[data-hide]').forEach(node => {
  const el = /** @type {HTMLElement} */ (node);
  el.style.display = 'none';
  el.removeAttribute('data-hide');
});

if (!IDX_ON && !SPOT_ON) document.body.classList.add('noidx');
if (SPOT_ON) document.body.classList.add('hasspots');

initSoundHooks();
SND_PRESS_SEL.push('.card');
initUrlKey();

// Cross-tab API key sync.
addEventListener('storage', e => {
  if (e.key !== 'nzbfastKey' || !e.newValue || e.newValue === st.key) return;
  adoptKey(e.newValue);
  st.keyDeclined = false;
  sessionStorage.removeItem('nzbfastKeyDeclined');
  keyNotice(false);
  if (st.keyPrompt) keyFinish(true);
});

// Capture-phase broken-image replacement (poster 404 -> styled placeholder).
document.addEventListener('error', e => {
  const img = /** @type {Element} */ (e.target);
  if (!img || img.tagName !== 'IMG') return;
  const holder = img.closest('.poster,.pst');
  if (holder) {
    const card = /** @type {HTMLElement} */ (img.closest('.card'));
    const k = card && card.dataset.key;
    const c = k ? cardByKey(k) : null;
    const title = fixCase((c && c.title)
      || (card && card.querySelector('.cap .ttl')?.textContent)
      || document.querySelector('#sheet h2')?.childNodes[0]?.textContent?.trim() || '');
    setChildren(holder, makePh(title, 0, true));
    return;
  }
  if (img.closest('#sheet,#fixres,#ovl')) {
    const hero = img.closest('.hero');
    if (hero) hero.classList.add('nobd');
    img.remove();
  }
}, true);

stripKbdHint();
nameControls();

// Static header/modal controls (replacing inline onclick/onkeydown attributes).
document.getElementById('navSignout')?.addEventListener('click', e => {
  e.preventDefault();
  signOut();
});
document.getElementById('viewBtn')?.addEventListener('click', () => toggleViewMenu());
document.getElementById('viewClose')?.addEventListener('click', () => toggleViewMenu(false));
document.getElementById('vpBack')?.addEventListener('click', () => toggleViewMenu(false));
document.getElementById('newpill')?.addEventListener('click', () => showArrivals());
document.getElementById('keyov')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) keyCancel();
});
document.getElementById('keyin')?.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); keySubmit(); }
  else if (e.key === 'Escape') { e.preventDefault(); keyCancel(); }
});
document.getElementById('keyshow')?.addEventListener('click', keyToggleShow);
document.getElementById('keycancel')?.addEventListener('click', keyCancel);
document.getElementById('keygo')?.addEventListener('click', keySubmit);

// Move View popover onto <body> so .bar backdrop-filter cannot trap position:fixed.
document.body.appendChild(document.getElementById('viewMenu'));

addEventListener('resize', () => {
  if (!document.getElementById('viewMenu').hidden) toggleViewMenu(true);
  chipFades();
});
addEventListener('click', e => {
  const m = document.getElementById('viewMenu');
  if (m.hidden) return;
  const target = /** @type {Element} */ (e.target);
  if (!target.closest('#viewPop') && !target.closest('#viewMenu')) toggleViewMenu(false);
});
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('viewMenu').hidden) toggleViewMenu(false);
});
PHONE_MQ.addEventListener('change', () => { applyZoom(); reflowBar(); });

document.getElementById('chips')?.addEventListener('scroll', chipFades, { passive: true });
document.getElementById('grpbar').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  if (target.closest('#grpclear')) setGrpFilter('');
});
document.getElementById('grpbar').addEventListener('change', e => {
  const target = /** @type {Element} */ (e.target);
  const sel = /** @type {HTMLSelectElement} */ (target.closest('#grpsel'));
  if (sel) setGrpFilter(sel.value);
});
document.getElementById('chips').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('button'));
  if (!b) return;
  if (b.dataset.genre != null) {
    st.genreSel = st.genreSel === b.dataset.genre ? '' : b.dataset.genre;
    localStorage.nzbfastWallGenre = st.genreSel;
  }
  if (b.dataset.res != null) st.resSel = st.resSel === b.dataset.res ? '' : b.dataset.res;
  if (b.dataset.dec != null) st.decSel = st.decSel === b.dataset.dec ? '' : b.dataset.dec;
  renderChips();
  wallFetch(true);
});
document.getElementById('catGroup').addEventListener('change', e => {
  viewBadge();
  st.catGroup = /** @type {HTMLInputElement} */ (e.target).checked;
  localStorage.nzbfastWallGroup = st.catGroup ? 'on' : 'off';
  wallFetch(true);
});

document.getElementById('dupeActs').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('button[data-v]'));
  if (!b) return;
  dupeClose(b.dataset.v || null);
});
document.getElementById('dupeovl').addEventListener('click', e => {
  if (/** @type {Element} */ (e.target).id === 'dupeovl') dupeClose(null);
});

document.getElementById('lbody').addEventListener('change', e => {
  const target = /** @type {Element} */ (e.target);
  const g = /** @type {HTMLInputElement} */ (target.closest('[data-gsel]'));
  if (g) { grpSelect(g.dataset.gsel, g.checked); return; }
  const c = /** @type {HTMLInputElement} */ (target.closest('[data-sel]'));
  if (!c) return;
  const id = +c.dataset.sel;
  if (c.checked) st.lsel.add(id);
  else st.lsel.delete(id);
  const row = c.closest('tr');
  if (row && row.classList.contains('sub')) {
    let p = row.previousElementSibling;
    while (p && !p.classList.contains('grp')) p = p.previousElementSibling;
    const gk = p && /** @type {HTMLInputElement} */ (p.querySelector('[data-gsel]'));
    if (gk) {
      const grp = (st.lgroups || []).find(x => x.key === gk.dataset.gsel);
      if (grp) gk.checked = grpSelState(grp);
    }
  }
  updateSelBar();
});

document.getElementById('selAll').addEventListener('change', e => {
  const target = /** @type {HTMLInputElement} */ (e.target);
  const boxes = document.querySelectorAll('#lbody [data-sel]');
  if (!boxes.length && grpOn()) {
    target.checked = false;
    const msg = t('wall.selall.grouped', 'Open a title first - selecting works on releases, and a closed title has none on the page.');
    announce(msg);
    toast(msg, true);
    return;
  }
  boxes.forEach(c => {
    const cb = /** @type {HTMLInputElement} */ (c);
    cb.checked = target.checked;
    const id = +cb.dataset.sel;
    if (target.checked) st.lsel.add(id);
    else st.lsel.delete(id);
  });
  updateSelBar();
});

document.getElementById('selClear').addEventListener('click', () => {
  st.lsel.clear();
  document.querySelectorAll('#lbody [data-sel]').forEach(c => {
    /** @type {HTMLInputElement} */ (c).checked = false;
  });
  updateSelBar();
});

document.getElementById('selQueue').addEventListener('click', async e => {
  const btn = /** @type {HTMLButtonElement} */ (e.target);
  const ids = [...st.lsel];
  if (!ids.length) return;
  btn.disabled = true;
  let ok = 0, fail = 0, held = 0;
  try {
    for (const id of ids) {
      try {
        const j = await api('index_get', `&id=${id}&priority=1`);
        if (j.status) { ok++; held += (j.held || []).length; } else fail++;
      } catch (_) { fail++; }
    }
  } finally {
    btn.disabled = false;
  }
  toast(
    tn('wall.sel.queued', ok, '{n} release queued', '{n} releases queued') +
    (fail ? ' · ' + tn('wall.sel.fail', fail, '{n} failed', '{n} failed') : '') +
    (held ? ' · ' + tn('toast.addedHeldSome', held, '{n} of them is held as a duplicate.', '{n} of them are held as duplicates.') : ''),
    fail > 0 && ok === 0,
  );
  st.lsel.clear();
  document.querySelectorAll('#lbody [data-sel]').forEach(c => {
    /** @type {HTMLInputElement} */ (c).checked = false;
  });
  updateSelBar();
});

const ltHead = /** @type {HTMLElement} */ (document.querySelector('#ltable thead'));
ltHead.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const target = /** @type {Element} */ (e.target);
  const th = /** @type {HTMLElement} */ (target.closest('th.sortable'));
  if (!th || target !== th) return;
  e.preventDefault();
  th.click();
});
ltHead.addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  if (target.closest('#selAll')) return;
  const hc = /** @type {HTMLElement} */ (target.closest('th.selcol'));
  if (hc) {
    const c = /** @type {HTMLElement} */ (hc.querySelector('#selAll'));
    if (c) c.click();
    return;
  }
  const th = /** @type {HTMLElement} */ (target.closest('th.sortable'));
  if (!th) return;
  const sel = /** @type {HTMLSelectElement} */ (document.getElementById('lsort'));
  if (sel.value === th.dataset.lsort || (th.dataset.lsort === 'posted' && sel.value === 'seen')) {
    setSortDir(!st.dirFlip);
    return;
  }
  sel.value = th.dataset.lsort;
  st.dirFlip = false;
  localStorage.nzbfastWallDirFlip = 'off';
  renderDir();
  st.lpage = 0;
  browseFetch();
});

document.getElementById('hidChip').addEventListener('click', () => openHidden());
document.getElementById('sheet').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('[data-unhide]'));
  if (b) unhideKey(b.dataset.unhide);
});
document.getElementById('views').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('button'));
  if (b && b.dataset.v !== st.view) setView(b.dataset.v);
});
document.getElementById('tabs').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('button'));
  if (!b) return;
  st.tab = b.dataset.k;
  localStorage.nzbfastWallCat = st.tab;
  syncTabs();
  if (st.view === 'releases') { st.lpage = 0; browseFetch(); }
  else wallFetch(true);
});

let _qT = null;
document.getElementById('q').addEventListener('input', () => {
  clearTimeout(_qT);
  _qT = setTimeout(() => {
    renderPeopleBar();
    if (st.view === 'releases') { st.lpage = 0; browseFetch(); }
    else wallFetch(true);
  }, 250);
});

document.getElementById('lsort').addEventListener('change', () => {
  st.dirFlip = false;
  localStorage.nzbfastWallDirFlip = 'off';
  renderDir();
  st.lpage = 0;
  browseFetch();
});
document.getElementById('dir').addEventListener('click', () => setSortDir(!st.dirFlip));
document.getElementById('zoom').addEventListener('input', e => setZoom(+(/** @type {HTMLInputElement} */ (e.target)).value));
document.getElementById('densctl').addEventListener('click', e => {
  setTimeout(viewBadge, 0);
  const target = /** @type {Element} */ (e.target);
  const b = /** @type {HTMLElement} */ (target.closest('button'));
  if (b) setDensity(b.dataset.d);
});
document.getElementById('onlyComplete').addEventListener('change', () => {
  st.relCache.clear();
  viewBadge();
  st.lpage = 0;
  browseFetch();
});

{
  const ra = /** @type {HTMLInputElement} */ (document.getElementById('rowArt'));
  ra.checked = st.rowArt;
  ra.addEventListener('change', () => {
    st.rowArt = ra.checked;
    localStorage.nzbfastRowArt = st.rowArt ? 'on' : 'off';
    if (grpOn() && st.lgroups) renderGroups();
    else if (st.lrows) renderList(st.lrows);
  });
}

{
  const sc = /** @type {HTMLSelectElement} */ (document.getElementById('scope'));
  const saved = localStorage.nzbfastWallScope;
  if (saved === 'idx' || saved === 'both' || (saved === 'spots' && SPOT_ON)) sc.value = saved;
  if (!IDX_ON && !SPOT_ON) sc.value = 'idx';
  sc.addEventListener('change', () => {
    localStorage.nzbfastWallScope = sc.value;
    spotCtl();
    grpCtl();
    st.lpage = 0;
    browseFetch();
  });
  document.getElementById('spotAdult').addEventListener('change', () => {
    st.lpage = 0;
    browseFetch();
  });
  spotCtl();
  grpCtl();
}

navPillName();
idxOffPage();
revealSignoutPill(WEB_LOGIN);

document.getElementById('lprev').addEventListener('click', () => { if (st.lpage > 0) { st.lpage--; browseFetch(); } });
document.getElementById('lnext').addEventListener('click', () => { st.lpage++; browseFetch(); });
document.getElementById('matchedOnly').addEventListener('change', e => {
  viewBadge();
  st.matchedOnly = /** @type {HTMLInputElement} */ (e.target).checked;
  localStorage.nzbfastWallMatched = st.matchedOnly ? 'on' : 'off';
  wallFetch(true);
});
document.getElementById('unmChip').addEventListener('click', showUnmatched);
document.getElementById('sort').addEventListener('change', e => {
  st.sortBy = /** @type {HTMLSelectElement} */ (e.target).value;
  localStorage.nzbfastWallSort = st.sortBy;
  localStorage.nzbfastWallSortChosen = '1';
  st.dirFlip = false;
  localStorage.nzbfastWallDirFlip = 'off';
  renderDir();
  renderAffNote();
  wallFetch(true);
});

for (const id of ['wall', 'strips']) {
  document.getElementById(id).addEventListener('click', e => {
    const target = /** @type {Element} */ (e.target);
    const hb = /** @type {HTMLElement} */ (target.closest('[data-hide-key]'));
    if (hb) { e.stopPropagation(); hideKey(hb.dataset.hideKey); return; }
    const c = /** @type {HTMLElement} */ (target.closest('.card'));
    if (c) openCard(c.dataset.key);
  });
  document.getElementById(id).addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = /** @type {Element} */ (e.target);
    const c = /** @type {HTMLElement} */ (target.closest('.card'));
    if (!c || target !== c) return;
    e.preventDefault();
    openCard(c.dataset.key);
  });
}

document.getElementById('lbody').addEventListener('click', e => {
  const target = /** @type {Element} */ (e.target);
  const sc = target.closest('td.selcol');
  if (sc && target.tagName !== 'INPUT') {
    const c = /** @type {HTMLInputElement} */ (sc.querySelector('input[type=checkbox]'));
    if (c) { c.click(); return; }
  }
  const a = target.closest('[data-show-inc]');
  if (a) {
    e.preventDefault();
    const c = /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete'));
    c.checked = false;
    c.dispatchEvent(new Event('change'));
    return;
  }
  const b = /** @type {HTMLElement} */ (target.closest('[data-info-key]'));
  if (b) { listInfo(b.dataset.infoKey); return; }
  const gf = /** @type {HTMLElement} */ (target.closest('[data-grpfilter]'));
  if (gf) { e.stopPropagation(); setGrpFilter(gf.dataset.grpfilter); return; }
  const gs = /** @type {HTMLElement} */ (target.closest('[data-grab-spot]'));
  if (gs) { grabSpot(gs.dataset.grabSpot, gs); return; }
  const gx = /** @type {HTMLElement} */ (target.closest('[data-grab-ext]'));
  if (gx) { grabExt(gx.dataset.grabExt, gx); return; }
  const x = target.closest('.exp');
  if (x && x.closest('[data-exp]')) {
    toggleExp(/** @type {HTMLElement} */ (x.closest('[data-exp]')).dataset.exp);
    return;
  }
  const m = /** @type {HTMLElement} */ (target.closest('[data-more]'));
  if (m) {
    e.preventDefault();
    const k = m.dataset.more;
    st.relLimit.set(k, REL_MAX);
    capMap(st.relLimit, REL_LIMIT_MAX, kk => st.gexp.has(kk));
    st.relCache.delete(relKey(k));
    st.gexp.delete(k);
    toggleExp(k);
    return;
  }
  if (target.closest('button,a,input')) return;
  const g = /** @type {HTMLElement} */ (target.closest('tr[data-exp]'));
  if (g) toggleExp(g.dataset.exp);
});

document.getElementById('lbody').addEventListener('pointerover', e => {
  if (!hovOn()) return;
  st.hovXY = [e.clientX, e.clientY];
  const target = /** @type {Element} */ (e.target);
  const tr = /** @type {HTMLElement} */ (target.closest('tr[data-key]'));
  const k = tr ? tr.dataset.key : null;
  if (!k) { hovHide(); return; }
  if (k === st.hovKey) return;
  st.hovKey = k;
  st.hovShown = false;
  document.getElementById('hovpop').style.display = 'none';
  clearTimeout(st.hovT);
  st.hovT = setTimeout(async () => {
    let c = null;
    try { c = await hovFetch(k); } catch (_) { hovHide(); return; }
    if (st.hovKey !== k || !hovOn()) return;
    if (c) hovShow(c);
    else hovHide();
  }, 140);
});
document.getElementById('lbody').addEventListener('pointermove', e => {
  st.hovXY = [e.clientX, e.clientY];
  if (st.hovShown) hovPlace();
});
document.getElementById('list').addEventListener('pointerleave', () => hovHide());
addEventListener('scroll', () => {
  if (st.hovShown) hovHide();
  maybeMore();
}, { passive: true });

/** @type {HTMLInputElement} */ (document.getElementById('hovPrev')).checked = st.hovPrev;
/** @type {HTMLInputElement} */ (document.getElementById('grpTitle')).checked = st.grpTitle;
if (!FINE.matches) document.getElementById('hovtog').style.display = 'none';
document.getElementById('hovPrev').addEventListener('change', e => {
  st.hovPrev = /** @type {HTMLInputElement} */ (e.target).checked;
  localStorage.nzbfastWallHovPrev = st.hovPrev ? 'on' : 'off';
  if (!st.hovPrev) hovHide();
});
document.getElementById('grpTitle').addEventListener('change', e => {
  st.grpTitle = /** @type {HTMLInputElement} */ (e.target).checked;
  localStorage.nzbfastWallGrpTitle = st.grpTitle ? 'on' : 'off';
  grpCtl();
  st.lpage = 0;
  browseFetch();
});

document.getElementById('ovl').addEventListener('click', e => {
  if (/** @type {Element} */ (e.target).id === 'ovl') closeOvl();
});

addEventListener('keydown', e => {
  if (e.key === 'Escape' && st.dupeResolve) { dupeClose(null); return; }
  if (e.key === 'Escape') closeOvl();
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  if (e.key === '/') { e.preventDefault(); document.getElementById('q').focus(); return; }
  if (st.view === 'wall' && ['+', '=', 'Add'].includes(e.key)) {
    e.preventDefault();
    setZoom(effTile() + 16);
  } else if (st.view === 'wall' && ['-', '_', 'Subtract'].includes(e.key)) {
    e.preventDefault();
    setZoom(effTile() - 16);
  }
});

new IntersectionObserver(() => maybeMore(), { rootMargin: '600px' })
  .observe(document.getElementById('more'));
setInterval(() => { if (!document.hidden) maybeMore(); }, 2000);

/** @type {HTMLInputElement} */ (document.getElementById('matchedOnly')).checked = st.matchedOnly;
/** @type {HTMLInputElement} */ (document.getElementById('catGroup')).checked = st.catGroup;
/** @type {HTMLSelectElement} */ (document.getElementById('sort')).value = st.sortBy;
syncTabs();
syncViews();
applyZoom();
renderDir();
renderChips();
reflowBar();
viewBadge();
initArrivals();

{
  const m = /^#q=(.*)$/.exec(location.hash || '');
  if (m) {
    let q = '';
    try { q = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (_) { q = m[1]; }
    q = q.trim();
    if (q) {
      /** @type {HTMLInputElement} */ (document.getElementById('q')).value = q;
      st.lpage = 0;
    }
  }
  const g = /^#group=(.*)$/.exec(location.hash || '');
  if (g) {
    let name = '';
    try { name = decodeURIComponent(g[1].replace(/\+/g, ' ')); } catch (_) { name = g[1]; }
    st.grpSel = name.trim();
    st.lpage = 0;
  }
  renderGrpBar();
}

if (st.view === 'releases') setView(st.view);
else refresh();
renderAffNote();

setInterval(() => { if (!document.hidden) periodicRefresh(); }, 45000);
addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  tipPoll();
  periodicRefresh();
  maybeMore();
});

loadHidCount();
fetchSuggest();
loadGrpNames();

if (LOCALE !== 'en') {
  const m = /** @type {HTMLAnchorElement} */ (document.querySelector('a[href^="/manual"]'));
  if (m) m.href = '/manual/' + LOCALE + '#wall';
  document.documentElement.lang = LOCALE;
  if (RTL_LOCALES.includes(LOCALE)) document.documentElement.dir = 'rtl';
  fetch('/i18n/' + LOCALE + '.json').then(r => (r.ok ? r.json() : {})).then(d => {
    setI18n(d || {});
    applyI18n();
    stripKbdHint();
    nameControls();
    renderChips();
    renderGrpBar();
    navPillName();
    idxOffPage();
    render();
    if (st.view === 'releases') {
      if (grpOn() && st.lgroups) renderGroups();
      else if (st.lrows) renderList(st.lrows);
    }
    if (st.openKey) openCard(st.openKey);
  }).catch(() => {});
}
