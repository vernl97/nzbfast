// Poster wall grid, discovery strips, filter chips, newsgroup bar, and people
// type-ahead bar for /wall. Zero .innerHTML / insertAdjacentHTML / inline handlers.
import { el, frag, renderSafeHtml, setChildren } from '../shared/dom.js';
import {
  GENRES, IDX_COUNT, IDX_ON, KINDLBL, SPOT_ON, WALL_DOM_CAP, WPAGE,
  curDesc, narrowsResults, narrowsView, st,
} from './state.js';
import {
  bestQuality, customName, fixCase, phBg, phq, t, tErr, tn,
} from './i18n-fmt.js';
import { announce, api, toast } from './api.js';
import { browseFetch, chipFades, syncTabs, viewBadge } from './releases.js';
import { faceContent, openCard, openPerson } from './sheet.js';

export function makePh(title, year, fullHeight) {
  return el(
    'div',
    {
      className: fullHeight ? 'ph w-ph-full' : 'ph',
      style: { background: phBg(title) },
    },
    el('div', { className: 't' }, fixCase(title)),
    year ? el('div', { className: 'y' }, String(year)) : null,
  );
}

export function filtered() {
  return st.cards;
}

export function updateCats(list) {
  const cats = Array.isArray(list) ? list : [];
  const sig = JSON.stringify(cats);
  if (sig === st.catsSig) return;
  st.catsSig = sig;
  st.customCats = cats;
  document.querySelectorAll('#tabs button.custom').forEach(b => b.remove());
  const other = document.querySelector('#tabs button[data-k="other"]');
  for (const c of cats) {
    const b = document.createElement('button');
    b.className = 'custom';
    b.dataset.k = c.slug;
    b.setAttribute('data-i18n-skip', '');
    b.textContent = c.name || c.slug;
    other.parentNode.insertBefore(b, other);
  }
  if (st.tab && !document.querySelector(`#tabs button[data-k="${CSS.escape(st.tab)}"]`)) {
    st.tab = '';
    localStorage.nzbfastWallCat = '';
    syncTabs();
  } else {
    syncTabs();
  }
}

export function kindHeadNode(k) {
  const custom = customName(k);
  if (custom !== null) return el('div', { className: 'wallhead' }, custom);
  const [key, en] = KINDLBL[k] || KINDLBL.other;
  return el('div', { className: 'wallhead' }, t(key, en));
}

export function cardNode(c) {
  const complete = c.releases ? c.releases.some(r => r.complete) : !!c.complete;
  const q = c.releases ? bestQuality(c) : (c.res || '');
  const img = c.poster
    ? el('img', { loading: 'lazy', decoding: 'async', src: c.poster, alt: '' })
    : makePh(c.title, c.year, false);
  const sub = c.kind === 'tv'
    ? (c.seasons && c.seasons.length
      ? (c.seasons.length > 1
        ? t('wall.seasons', '{n} seasons', { n: c.seasons.length })
        : t('wall.season', 'Season {n}', { n: c.seasons[0] ?? 1 }))
      : tn('wall.lcount', c.n || 1, '{n} release', '{n} releases'))
    : (c.year || '');
  const fresh = st.freshKeys.has(c.key);
  const cardName = [fixCase(c.title), String(sub || ''), c.rating ? `★ ${c.rating.toFixed(1)}` : '']
    .filter(Boolean).join(' · ');

  const customLbl = customName(c.kind);
  const hideLbl = t('wall.hide', 'Not interested: hide this title');

  const dotRow = el(
    'span',
    { className: 'dotrow' },
    c.have ? el('span', { className: 'havechip', title: t('wall.have', 'In your library') }, '✓') : null,
    el('span', {
      className: complete ? 'dot' : 'dot part',
      title: complete ? t('wall.complete', 'complete') : t('wall.partial', 'partial'),
    }),
    c.verdict === 'gone'
      ? el('span', {
          className: 'dot w-dot-gone',
          title: t('wall.vd.gone', 'Probably taken down: the availability check keeps missing its parts'),
        })
      : c.verdict === 'maybe'
        ? el('span', {
            className: 'dot part',
            title: t('wall.vd.maybe', 'Availability uncertain on your providers'),
          })
        : null,
  );

  return el(
    'div',
    {
      className: fresh ? 'card fresh' : 'card',
      tabIndex: 0,
      role: 'button',
      'aria-label': cardName,
      dataset: { key: c.key },
    },
    el(
      'div',
      { className: 'poster' },
      img,
      fresh ? el('span', { className: 'badge new', 'data-i18n-skip': '' }, t('wall.new.badge', 'NEW')) : null,
      q ? el('span', { className: 'badge' }, q) : null,
      c.kind === 'tv' ? el('span', { className: 'badge tv' }, 'TV') : null,
      c.kind === 'software' ? el('span', { className: 'badge tv w-badge-app' }, 'APP') : null,
      c.kind === 'music' ? el('span', { className: 'badge tv w-badge-music', 'data-i18n-skip': '' }, t('wall.badge.music', 'MUSIC')) : null,
      c.kind === 'book' ? el('span', { className: 'badge tv w-badge-book', 'data-i18n-skip': '' }, t('wall.badge.book', 'BOOK')) : null,
      customLbl !== null ? el('span', { className: 'badge tv w-badge-custom' }, customLbl.toUpperCase()) : null,
      c.reaped
        ? el('span', {
            className: 'badge w-badge-reaped',
            'data-i18n-skip': '',
            title: t('wall.reaped', 'This group is being reaped - fresh posts are already being taken down'),
          }, t('wall.reaped.tag', 'REAPED'))
        : null,
      dotRow,
      el('button', {
        className: 'hidebtn',
        dataset: { hideKey: c.key },
        'data-i18n-skip': '',
        title: hideLbl,
        'aria-label': hideLbl,
      }, '✕'),
    ),
    el(
      'div',
      { className: 'cap' },
      el('div', { className: 'ttl' }, fixCase(c.title)),
      el('div', { className: 'sub' }, String(sub) + (c.rating ? ` · ★ ${c.rating.toFixed(1)}` : '')),
    ),
  );
}

export function cardsNodes(list) {
  if (!st.catGroup) return list.map(cardNode);
  const out = [];
  for (const c of list) {
    const k = (KINDLBL[c.kind] || customName(c.kind) !== null) ? c.kind : 'other';
    if (k !== st.lastKind) {
      out.push(kindHeadNode(k));
      st.lastKind = k;
    }
    out.push(cardNode(c));
  }
  return out;
}

export function sayResult(text) {
  const s = (text || '').trim().replace(/\s+/g, ' ');
  if (!s || s === st.resultSaid) return;
  st.resultSaid = s;
  announce(s);
}

export function render() {
  const list = filtered();
  const wall = document.getElementById('wall');
  document.getElementById('count').textContent =
    st.wtotal ? tn('wall.count', st.wtotal, '{n} title', '{n} titles') : '';
  /** @type {HTMLInputElement} */ (document.getElementById('matchedOnly')).checked = st.matchedOnly;
  st.lastKind = null;
  if (!list.length) {
    let emptyBox;
    if (narrowsResults()) {
      emptyBox = el('div', { className: 'empty' }, t('wall.nomatch', 'No matches.'));
    } else if (st.matchedOnly && st.unmBusy) {
      emptyBox = el('div', { className: 'empty' }, t('wall.empty.unmbusy', 'The index is busy right now, so it could not say whether Matched only is hiding anything. Wait a moment and try again.'));
    } else if (st.matchedOnly && st.unmTotal > 0) {
      emptyBox = el(
        'div',
        { className: 'empty' },
        t('wall.empty.filtered', 'Everything indexed so far is unmatched, and Matched only hides it.'),
        el('div', { className: 'w-empty-cta' },
          el('button', {
            className: 'chip w-empty-btn',
            id: 'emptyUnm',
            on: { click: showUnmatched },
          }, t('wall.empty.showunm', 'Show unmatched'))),
      );
    } else if (st.idxGroups > 0 && st.idxPaused) {
      emptyBox = el('div', { className: 'empty' }, t('wall.empty.paused', 'Indexing is not running just now. Posters appear here once it starts again.'));
    } else if (st.idxGroups > 0) {
      emptyBox = el('div', { className: 'empty' }, t('wall.empty.scanning', 'Scanning your newsgroups. Posters appear here as releases match.'));
    } else {
      emptyBox = el(
        'div',
        { className: 'empty' },
        t('wall.empty.none', 'Nothing indexed yet. Choose which newsgroups to index and the wall fills itself.'),
        el('div', { className: 'w-empty-cta' },
          el('a', { className: 'chip w-empty-btn', href: '/#settings/indexing' }, t('wall.empty.cta', 'Choose newsgroups'))),
      );
    }
    setChildren(wall, emptyBox);
    sayResult(wall.textContent);
    return;
  }
  setChildren(wall, cardsNodes(list));
  sayResult(document.getElementById('count').textContent);
}

export function renderChips() {
  setTimeout(chipFades, 0);
  const box = document.getElementById('chips');
  if (st.view === 'releases') { box.style.display = 'none'; return; }
  box.style.display = 'flex';
  const DECADES = [
    ['2020s', '2020-2029'], ['2010s', '2010-2019'], ['2000s', '2000-2009'],
    ['90s', '1990-1999'], ['80s', '1980-1989'], [t('wall.dec.older', 'Older'), '0-1979'],
  ];
  setChildren(
    box,
    GENRES.map(([lab, val]) => el('button', {
      className: st.genreSel === val ? 'chip on' : 'chip',
      'aria-pressed': String(st.genreSel === val),
      dataset: { genre: val },
    }, lab)),
    el('span', { className: 'gsep' }),
    ['2160p', '1080p', '720p'].map(r => el('button', {
      className: st.resSel === r ? 'chip on' : 'chip',
      'aria-pressed': String(st.resSel === r),
      dataset: { res: r },
    }, r)),
    el('span', { className: 'gsep' }),
    DECADES.map(([lab, val]) => el('button', {
      className: st.decSel === val ? 'chip on' : 'chip',
      'aria-pressed': String(st.decSel === val),
      dataset: { dec: val },
    }, lab)),
  );
}

export function grpQS() {
  return st.grpSel ? `&group=${encodeURIComponent(st.grpSel)}` : '';
}

export function renderGrpBar() {
  const box = document.getElementById('grpbar');
  const names = st.grpNames.includes(st.grpSel) || !st.grpSel
    ? st.grpNames
    : [st.grpSel].concat(st.grpNames);
  box.classList.toggle('on', !!(names.length || st.grpSel));
  if (!names.length && !st.grpSel) {
    box.replaceChildren();
    return;
  }
  const sel = el(
    'select',
    {
      id: 'grpsel',
      className: st.grpSel ? 'on' : '',
      title: st.grpSel
        ? t('wall.grp.only', 'Newsgroup: {g}', { g: st.grpSel })
        : t('wall.grp.pick.title', 'Show only the releases posted to one newsgroup'),
    },
    el('option', { value: '', selected: !st.grpSel }, t('wall.grp.every', 'Every newsgroup')),
    names.map(n => el('option', { dir: 'ltr', value: n, selected: n === st.grpSel }, n)),
  );
  setChildren(
    box,
    el('label', { htmlFor: 'grpsel' }, t('wall.grp.pick', 'Newsgroup')),
    sel,
    st.grpSel
      ? el('button', {
          className: 'chip',
          id: 'grpclear',
          title: t('wall.grp.clear', 'Show every newsgroup again'),
        }, '✕')
      : null,
  );
}

export async function loadGrpNames() {
  const j = await api('index_stats');
  if (j.error) return;
  st.grpNames = (j.groups || []).filter(Boolean);
  renderGrpBar();
}

export function setGrpFilter(name) {
  const next = (name || '').trim();
  if (next === st.grpSel) return;
  st.grpSel = next;
  st.lpage = 0;
  try {
    history.replaceState(
      null, '',
      location.pathname + location.search + (st.grpSel ? '#group=' + encodeURIComponent(st.grpSel) : ''),
    );
  } catch (_) {}
  renderGrpBar();
  if (st.view === 'releases') browseFetch();
  else wallFetch(true);
}

export async function renderAffNote() {
  const box = document.getElementById('affnote');
  const hide = () => { box.style.display = 'none'; box.replaceChildren(); };
  if (st.sortBy !== 'affinity' || st.view === 'releases') { hide(); return; }
  try {
    const j = await api('taste', '');
    const gs = (j.genres || []).slice(0, 3).map(g => g.name).filter(Boolean);
    if (!(j.n_signals > 0) || !gs.length) { hide(); return; }
    const tpl = t('wall.affinity.because', 'Because you watch {genres}');
    const parts = tpl.split('{genres}');
    const nodes = [];
    parts.forEach((part, idx) => {
      if (part) nodes.push(part);
      if (idx < parts.length - 1) {
        gs.forEach((g, gi) => {
          if (gi > 0) nodes.push(', ');
          nodes.push(el('b', null, g));
        });
      }
    });
    setChildren(box, nodes);
    box.style.display = 'block';
  } catch (_) {
    hide();
  }
}

export async function renderStrips() {
  const box = document.getElementById('strips');
  if (narrowsView()) { box.replaceChildren(); return; }
  const cat = `&cat=${encodeURIComponent(st.tab || 'all')}`;
  const seq = ++st.stripSeq;
  const toCard = c => ({
    key: c.key, kind: c.kind, title: c.title, year: c.year || 0, aired: c.aired || '',
    poster: c.poster, complete: c.complete, res: c.res, n: c.n,
    rating: c.rating, verdict: c.verdict, have: c.have, reaped: c.reaped, seasons: [],
  });
  try {
    const out = [];
    const seen = new Set();
    const fresh = list => list.filter(c => !seen.has(c.key) && seen.add(c.key));
    let busy = false;
    const taste = await api('taste', '').catch(() => ({}));
    if (seq !== st.stripSeq) return;
    if ((taste.n_signals > 0) && (taste.genres || []).length) {
      const ja = await api('wall2', `&sort=affinity&limit=14&matched=1&all=0${cat}`);
      if (seq !== st.stripSeq) return;
      if (ja.status === false) busy = true;
      const recs = fresh((ja.cards || []).map(toCard));
      if (recs.length) {
        out.push(el('div', { className: 'strip' },
          el('h2', null, t('wall.strip.foryou', 'Recommended for you')),
          el('div', { className: 'striprow' }, recs.map(cardNode))));
      }
    }
    const jn = await api('wall2', `&sort=aired&limit=14&matched=1&all=0${cat}`);
    if (seq !== st.stripSeq) return;
    if (jn.status === false) busy = true;
    const neu = fresh((jn.cards || []).map(toCard));
    if (neu.length) {
      out.push(el('div', { className: 'strip' },
        el('h2', null, st.tab === 'movie'
          ? t('wall.strip.newfilms', 'New films · recently released')
          : t('wall.strip.new', 'New releases · recently released')),
        el('div', { className: 'striprow' }, neu.map(cardNode))));
    }
    const j = await api('wall2', `&sort=releases&limit=14&matched=1&all=0${cat}`);
    if (seq !== st.stripSeq) return;
    if (j.status === false) busy = true;
    const hot = fresh((j.cards || []).filter(c => (c.n || 0) >= 3).map(toCard));
    if (hot.length) {
      out.push(el('div', { className: 'strip' },
        el('h2', null, t('wall.strip.hot', 'Hot right now · most posted')),
        el('div', { className: 'striprow' }, hot.map(cardNode))));
    }
    if (busy) {
      out.push(el('div', { className: 'strip' },
        el('div', { className: 'dim w-strip-busy' },
          t('wall.strip.busy', 'The index is busy right now. These suggestions fill in once it catches up.'))));
    }
    setChildren(box, out);
  } catch (_) {
    if (seq === st.stripSeq) box.replaceChildren();
  }
}

export async function renderPeopleBar() {
  const bar = document.getElementById('peoplebar');
  const q = /** @type {HTMLInputElement} */ (document.getElementById('q')).value.trim();
  if (q.length < 2) { bar.className = ''; bar.replaceChildren(); return; }
  const seq = ++st.peopleSeq;
  const j = await api('people_search', `&q=${encodeURIComponent(q)}`).catch(() => ({}));
  if (seq !== st.peopleSeq) return;
  const people = j.people || [];
  if (!people.length) { bar.className = ''; bar.replaceChildren(); return; }
  bar.className = 'show';
  setChildren(
    bar,
    people.map(p => el(
      'button',
      {
        className: 'person',
        title: `${p.name} - ${tn('wall.person.n', p.n, '{n} title in your index', '{n} titles in your index')}`,
        on: { click: () => openPerson(p.id) },
      },
      el('div', { className: 'face' }, faceContent(p.name, p.photo)),
      el('b', null, p.name),
      el('span', null, String(p.n)),
    )),
  );
}

export function showSkeleton(seq) {
  const wall = document.getElementById('wall');
  if (st.cards.length || st.view === 'releases' || wall.querySelector('.card,.skel')) return;
  setChildren(wall, Array.from({ length: 18 }, () => el('div', { className: 'skel' })));
  clearTimeout(st.skelTimer);
  st.skelTimer = setTimeout(() => {
    if (seq !== st.wseq || !document.querySelector('#wall .skel')) return;
    const n = el('div', { id: 'slowNote', className: 'dim w-slow-note' },
      t('wall.slow', 'The index is busy - this can take a minute right after a restart.'));
    wall.prepend(n);
  }, 8000);
}

export function clearSkeleton() {
  clearTimeout(st.skelTimer);
  st.skelTimer = 0;
  document.querySelectorAll('#wall .skel, #slowNote').forEach(e => e.remove());
}

export function evictCards() {
  const wall = document.getElementById('wall');
  let live = wall.querySelectorAll('.card').length;
  if (live <= WALL_DOM_CAP) return;
  const before = wall.scrollHeight;
  let spacer = document.getElementById('wspacer');
  let node = spacer ? spacer.nextElementSibling : wall.firstElementChild;
  while (live > WALL_DOM_CAP && node) {
    const next = node.nextElementSibling;
    if (node.classList.contains('card')) live--;
    node.remove();
    node = next;
  }
  const delta = before - wall.scrollHeight;
  if (delta > 0) {
    if (!spacer) {
      spacer = document.createElement('div');
      spacer.id = 'wspacer';
      spacer.style.gridColumn = '1/-1';
      wall.prepend(spacer);
    }
    spacer.style.height = ((parseFloat(spacer.style.height) || 0) + delta) + 'px';
  }
}

export function appendCards(page) {
  document.getElementById('wall').appendChild(frag(...cardsNodes(page)));
  document.getElementById('count').textContent =
    st.wtotal ? tn('wall.count', st.wtotal, '{n} title', '{n} titles') : '';
  evictCards();
}

export async function wallFetch(reset) {
  const seq = ++st.wseq;
  if (reset === undefined) reset = true;
  st.wloading = true;
  showSkeleton(seq);
  try {
    const q = /** @type {HTMLInputElement} */ (document.getElementById('q')).value.trim();
    const offset = reset ? 0 : st.cards.length;
    const qs =
      `&cat=${encodeURIComponent(st.tab || 'all')}&q=${encodeURIComponent(q)}` +
      `&sort=${st.sortBy}&dir=${curDesc() ? 'desc' : 'asc'}&limit=${WPAGE}&offset=${offset}` +
      `&matched=${st.matchedOnly ? 1 : 0}&all=${st.matchedOnly ? 0 : 1}` +
      `&catgroup=${st.catGroup ? 1 : 0}` +
      grpQS() +
      (st.genreSel ? `&genre=${encodeURIComponent(st.genreSel)}` : '') +
      (st.resSel ? `&res=${encodeURIComponent(st.resSel)}` : '') +
      (st.decSel ? `&year_min=${st.decSel.split('-')[0]}&year_max=${st.decSel.split('-')[1]}` : '');
    const j = await api('wall2', qs);
    if (seq !== st.wseq) return;
    if (j.error) { toast(tErr(j.error), true); return; }
    updateCats(j.cats);
    st.wtotal = j.total || 0;
    if (j.groups !== undefined) st.idxGroups = j.groups;
    if (j.idxpaused !== undefined) st.idxPaused = !!j.idxpaused;
    if (reset && !st.wtotal && st.matchedOnly && !narrowsResults()) {
      try {
        const p = await api('wall2', '&cat=all&q=&limit=1&offset=0&matched=0&all=1');
        if (seq !== st.wseq) return;
        st.unmBusy = (p.status === false);
        st.unmTotal = st.unmBusy ? 0 : (p.total || 0);
      } catch (_) {
        st.unmTotal = 0;
        st.unmBusy = false;
      }
    } else {
      st.unmTotal = 0;
      st.unmBusy = false;
    }
    const page = (j.cards || []).map(c => ({
      key: c.key, kind: c.kind, title: c.title, year: c.year || 0, aired: c.aired || '',
      genres: c.genres, overview: c.overview, rating: c.rating,
      actors: c.actors, poster: c.poster, poster_full: c.poster_full,
      backdrop: c.backdrop, n: c.n, newest: c.latest, complete: c.complete,
      res: c.res, size: c.size, stem: c.stem, releases: null, votes: 0,
      verdict: c.verdict, have: c.have, reaped: c.reaped,
    }));
    if (reset) {
      const sig = `${qs} ${st.unmTotal} ${st.unmBusy ? 1 : 0} ${st.idxGroups} ${st.idxPaused ? 1 : 0} ${JSON.stringify(page)}`;
      if (sig === st.wsig && st.cards.length >= page.length) {
        document.getElementById('count').textContent =
          st.wtotal ? tn('wall.count', st.wtotal, '{n} title', '{n} titles') : '';
        return;
      }
      st.wsig = sig;
      st.cards = page;
      st.stubs.clear();
      render();
      renderStrips();
    } else {
      st.cards.push(...page);
      appendCards(page);
    }
    const fp = document.getElementById('fixpanel');
    if (reset && st.openKey && (!fp || fp.style.display === 'none')) openCard(st.openKey);
  } catch (_) {
    if (seq !== st.wseq) return;
    setChildren(document.getElementById('wall'),
      el('div', { className: 'empty' }, t('status.daemonDown', 'daemon unreachable')));
  } finally {
    if (seq === st.wseq) {
      st.wloading = false;
      clearSkeleton();
    }
  }
  maybeMore();
}

export const refresh = () => wallFetch(true);

export function maybeMore() {
  if (st.view === 'releases' || st.wloading || st.cards.length >= st.wtotal) return;
  const vh = innerHeight || document.documentElement.clientHeight || 800;
  const r = document.getElementById('more').getBoundingClientRect();
  if (r.top < vh + 600) wallFetch(false);
}

export function navPillName() {
  if (IDX_ON) return;
  const pill = /** @type {HTMLElement} */ (document.querySelector('.nav a[href="/wall"]'));
  if (!pill || !(IDX_COUNT || SPOT_ON)) return;
  const lbl = /** @type {HTMLElement} */ (pill.querySelector('[data-i18n="hdr.wall"],[data-i18n="hdr.find"]'));
  if (lbl) {
    lbl.textContent = t('hdr.find', 'find');
    lbl.dataset.i18n = 'hdr.find';
  }
  pill.setAttribute('data-i18n-title', 'hdr.find.title');
  pill.title = t('hdr.find.title', 'Search for releases and grab them');
}

export function idxOffPage() {
  if (IDX_ON || SPOT_ON) return;
  const q = /** @type {HTMLInputElement} */ (document.getElementById('q'));
  if (q) q.placeholder = phq(t('wall.q.ph.ext', 'Search your indexers…  ( / )'));
  if (!IDX_COUNT) {
    document.body.classList.add('nosearch');
    const n = document.getElementById('noidxnote');
    n.style.display = '';
    renderSafeHtml(
      n,
      t('wall.nothing', '<b>Nothing to search yet.</b><br>The built-in indexer is off, and no indexer accounts are set up. Add an account under <a href="/#settings/pullsearch">Settings → Search indexers</a> to search from here, or switch the built-in indexer on under <a href="/#settings/indexing">Settings → Indexing</a> to scan newsgroups yourself.'),
    );
  }
}

export function showUnmatched() {
  st.matchedOnly = false;
  /** @type {HTMLInputElement} */ (document.getElementById('matchedOnly')).checked = false;
  localStorage.nzbfastWallMatched = 'off';
  viewBadge();
  wallFetch(true);
}
