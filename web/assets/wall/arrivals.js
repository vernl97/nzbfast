// Arrivals tip polling and periodic background refresh for /wall.
import { REDUCED, st } from './state.js';
import { tn } from './i18n-fmt.js';
import { announce, api } from './api.js';
import { refresh, renderAffNote } from './grid.js';
import { browseFetch } from './releases.js';

const ovlOpen = () => document.getElementById('ovl').classList.contains('open');

export async function tipPoll() {
  try {
    const j = await api('wall_tip', `&since=${st.tipMark}`);
    if (typeof j.latest !== 'number' || j.latest < 0) return;
    if (st.tipMark < 0) { st.tipMark = j.latest; return; }
    if (!j.new) return;
    st.pendNew = j.new;
    st.pendKeys = j.keys || [];
    st.pendLatest = j.latest;
    if (scrollY < 400 && !ovlOpen()) showArrivals(false);
    else renderPill();
  } catch (_) {}
}

export function renderPill() {
  const p = document.getElementById('newpill');
  if (!st.pendNew) {
    p.classList.remove('show');
    p.hidden = true;
    st.pillSaid = 0;
    return;
  }
  p.textContent = tn('wall.new.pill', st.pendNew, '↑ {n} new arrival', '↑ {n} new arrivals');
  p.hidden = false;
  p.classList.add('show');
  if (st.pendNew !== st.pillSaid) {
    st.pillSaid = st.pendNew;
    announce(p.textContent);
  }
}

export function showArrivals(explicit) {
  if (explicit === undefined) explicit = true;
  if (!st.pendNew) return;
  // B178: hold back automatic catch-up while a foreground search is in flight.
  if (!explicit && st.view === 'releases' && st.lfgPending > 0) { renderPill(); return; }
  // B185: never page someone reading page 2+ back to page 1 automatically.
  if (!explicit && st.view === 'releases' && st.lpage > 0) { renderPill(); return; }
  st.freshKeys = new Set(st.pendKeys);
  st.tipMark = st.pendLatest || st.tipMark;
  st.pendNew = 0;
  st.pendKeys = [];
  renderPill();
  clearTimeout(st.freshTimer);
  st.freshTimer = setTimeout(() => { st.freshKeys = new Set(); }, 60000);
  if (explicit && st.sortBy !== 'arrived') {
    st.sortBy = 'arrived';
    localStorage.nzbfastWallSort = st.sortBy;
    localStorage.nzbfastWallSortChosen = '1';
    /** @type {HTMLSelectElement} */ (document.getElementById('sort')).value = st.sortBy;
    renderAffNote();
  }
  if (st.view === 'releases') {
    const firstPage = st.lpage === 0;
    st.lpage = 0;
    browseFetch({ bg: !explicit && firstPage });
  } else {
    st.wsig = '';
    refresh();
  }
  if (explicit) scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
}

export function initArrivals() {
  tipPoll();
  setInterval(() => { if (!document.hidden) tipPoll(); }, 5000);
}

export function periodicRefresh() {
  // B178: background refresh never asks external indexers.
  if (st.view === 'releases') { browseFetch({ bg: true }); return; }
  if (scrollY < 400 && !document.getElementById('ovl').classList.contains('open')) refresh();
}
