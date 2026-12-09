// Releases table, view popover, density/zoom, group-by-title, bulk selection,
// external/spot search rows, and hover preview popup for /wall.
// Zero .innerHTML / inline event handlers / inline style= attributes.
import { el, setChildren } from '../shared/dom.js';
import {
  DENS, FINE, GRP_REAL, GRP_SORT, HOV_CACHE_MAX, IDX_ON, LPAGE, PHONE_MQ,
  REL_CACHE_MAX, REL_PAGE, SPOT_ON, ZOOM_MAX, ZOOM_MIN,
  capMap, curDesc, curScope, dropExt, effTile, grpOn, phoneUi,
  relCacheKeep, relKey, st,
} from './state.js';
import {
  age, customName, fixCase, gb, num, rotName, t, tErr, tn,
} from './i18n-fmt.js';
import {
  announce, api, dlRelNzb, grab, modalClose, modalOpen, press, toast,
} from './api.js';
import {
  grpQS, renderAffNote, renderChips, sayResult, updateCats, wallFetch,
} from './grid.js';
import { openCard, openPreCand, rarName } from './sheet.js';

export function artImgNode(a) {
  if (!a) return null;
  return el('img', {
    className: 'rowart',
    loading: 'lazy',
    decoding: 'async',
    alt: '',
    src: a,
    on: { error: e => e.currentTarget.classList.add('gone') },
  });
}

export function toggleViewMenu(want) {
  const m = document.getElementById('viewMenu');
  const b = document.getElementById('viewBtn');
  const open = want === undefined ? m.hidden : want;
  m.hidden = !open;
  b.setAttribute('aria-expanded', open ? 'true' : 'false');
  document.getElementById('vpBack').classList.toggle('on', open);
  if (open) {
    if (PHONE_MQ.matches) {
      m.style.top = m.style.left = m.style.right = '';
    } else {
      const r = b.getBoundingClientRect();
      m.style.top = (r.bottom + 9) + 'px';
      m.style.left = 'auto';
      m.style.right = Math.max(8, innerWidth - r.right) + 'px';
      const mr = m.getBoundingClientRect();
      if (mr.left < 8) m.style.right = Math.max(8, innerWidth - mr.width - 8) + 'px';
    }
    modalOpen(m);
  } else {
    modalClose(m);
  }
  return false;
}

export function viewBadge() {
  const n = [
    /** @type {HTMLInputElement} */ (document.getElementById('catGroup')).checked,
    !/** @type {HTMLInputElement} */ (document.getElementById('matchedOnly')).checked,
    st.view === 'releases' && !/** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked,
    st.density !== 'm',
  ].filter(Boolean).length;
  const b = document.getElementById('viewBtn');
  b.classList.toggle('on', n > 0);
  const old = b.querySelector('.vpn');
  if (old) old.remove();
  if (n) b.appendChild(el('span', { className: 'vpn' }, String(n)));
}

export function reflowBar() {
  const phone = PHONE_MQ.matches;
  const body = document.getElementById('viewBody');
  const bar = document.querySelector('.bar');
  const MOVE = ['tabs', 'views', 'sortwrap', 'count'];
  if (phone) {
    const at = body.firstChild;
    for (const id of MOVE) {
      const node = document.getElementById(id);
      if (node && node.parentElement !== body) body.insertBefore(node, at);
    }
  } else {
    const q = document.getElementById('q');
    for (const id of ['views', 'tabs']) {
      const node = document.getElementById(id);
      if (node && node.parentElement === body) bar.insertBefore(node, q);
    }
    const sw = document.getElementById('sortwrap');
    if (sw && sw.parentElement === body) bar.insertBefore(sw, document.getElementById('viewPop'));
    const cnt = document.getElementById('count');
    if (cnt && cnt.parentElement === body) bar.insertBefore(cnt, document.getElementById('viewPop'));
    toggleViewMenu(false);
  }
}

export function chipFades() {
  const box = document.getElementById('chips');
  if (!box) return;
  const max = box.scrollWidth - box.clientWidth;
  box.classList.toggle('fadeL', box.scrollLeft > 4);
  box.classList.toggle('fadeR', max > 4 && box.scrollLeft < max - 4);
}

export function applyZoom() {
  const w = document.getElementById('wall');
  const z = st.zoomPx || (phoneUi() ? 0 : DENS[st.density]);
  if (z) w.style.setProperty('--tile', z + 'px');
  else w.style.removeProperty('--tile');
  w.classList.toggle('small', effTile() < 120);
  /** @type {HTMLInputElement} */ (document.getElementById('zoom')).value = String(effTile());
  document.querySelectorAll('#densctl button').forEach(b => {
    const btn = /** @type {HTMLElement} */ (b);
    press(btn, !st.zoomPx && btn.dataset.d === st.density);
  });
  const grid = st.view === 'wall';
  document.getElementById('zoomwrap').style.display = grid ? '' : 'none';
  document.getElementById('densctl').style.display = grid ? '' : 'none';
}

export function setDensity(d) {
  st.density = d;
  st.zoomPx = 0;
  localStorage.nzbfastWallDensity2 = d;
  localStorage.nzbfastWallZoom2 = '';
  applyZoom();
}

export function setZoom(px) {
  st.zoomPx = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(px)));
  localStorage.nzbfastWallZoom2 = st.zoomPx;
  applyZoom();
}

export function renderDir() {
  const b = document.getElementById('dir');
  b.classList.toggle('up', !curDesc());
  press(b, st.dirFlip);
}

export function setSortDir(flip) {
  st.dirFlip = flip;
  localStorage.nzbfastWallDirFlip = flip ? 'on' : 'off';
  renderDir();
  if (st.view === 'releases') { st.lpage = 0; browseFetch(); }
  else wallFetch(true);
}

export function syncTabs() {
  document.querySelectorAll('#tabs button').forEach(x => {
    const btn = /** @type {HTMLElement} */ (x);
    press(btn, btn.dataset.k === st.tab);
  });
}

export function syncViews() {
  document.querySelectorAll('#views button').forEach(b => {
    const btn = /** @type {HTMLElement} */ (b);
    press(btn, btn.dataset.v === st.view);
  });
}

export function setView(v) {
  st.view = v;
  if (IDX_ON) localStorage.nzbfastWallView2 = v;
  syncViews();
  const rel = v === 'releases';
  document.getElementById('wall').style.display = rel ? 'none' : '';
  document.getElementById('more').style.display = rel ? 'none' : '';
  document.getElementById('strips').style.display = rel ? 'none' : '';
  document.getElementById('list').style.display = rel ? '' : 'none';
  document.getElementById('sort').style.display = rel ? 'none' : '';
  document.getElementById('lsort').style.display = rel ? '' : 'none';
  applyZoom();
  renderDir();
  document.getElementById('matchedOnly').parentElement.style.display = rel ? 'none' : '';
  document.getElementById('catGroup').parentElement.style.display = rel ? 'none' : '';
  document.querySelectorAll('.listonly').forEach(node => {
    /** @type {HTMLElement} */ (node).style.display = rel ? '' : 'none';
  });
  spotCtl();
  viewBadge();
  renderChips();
  renderAffNote();
  if (rel) { st.lpage = 0; browseFetch(); }
  else wallFetch(true);
}

export function catChipNode(r) {
  const custom = customName(r.kind);
  const label = custom !== null ? custom
    : r.kind === 'movie' ? t('wall.tab.movies', 'Movies')
    : r.kind === 'tv' ? 'TV'
    : r.kind === 'music' ? t('wall.tab.music', 'Music')
    : r.kind === 'book' ? t('wall.tab.books', 'Books')
    : r.kind === 'software' ? t('wall.cat.apps', 'Apps')
    : t('wall.tab.other', 'Other');
  const cls = r.kind === 'movie' || r.kind === 'tv' ? `catchip ${r.kind}` : 'catchip';
  const q = r.quality || r.res || '';
  return el('span', { className: cls },
    label,
    q ? [' ', el('span', { className: 'qsep' }, '›'), ' ', q] : null);
}

export function relTagsNodes(r) {
  const hit = r.prefhit || [];
  return [['hdr', r.hdr], ['acodec', r.acodec], ['vcodec', r.vcodec]]
    .filter(([, v]) => v)
    .map(([f, v]) => el('span', {
      className: hit.includes(f) ? 'tag on' : 'tag',
      title: hit.includes(f) ? t('wall.tag.wanted', 'You asked for this') : null,
    }, v));
}

export function healthCellNode(r) {
  const pct = r.need_parts ? 100 * r.have_parts / r.need_parts : 0;
  const cls = r.complete ? 'u-ok' : pct >= 95 ? 'u-warn' : 'u-bad';
  const txt = r.complete ? '✓ 100%' : num(Math.min(pct, 99.9), 1) + '%';
  const tip = t('wall.health.tip', '{have}/{need} parts{par2}', {
    have: r.have_parts,
    need: r.need_parts,
    par2: r.par2 ? ' · par2 ' + t('wall.health.repair', 'present, repairable') : '',
  });
  return el('span', { className: `hlth ${cls}`, title: tip }, txt);
}

export function grpCtl() {
  const box = /** @type {HTMLInputElement} */ (document.getElementById('grpTitle'));
  const lab = /** @type {HTMLElement} */ (document.getElementById('grptog'));
  if (!box || !lab) return;
  const ok = curScope() === 'mine';
  box.disabled = !ok;
  lab.classList.toggle('off', !ok);
  const key = ok ? 'wall.grpby.title' : 'wall.grpby.off';
  lab.dataset.i18nTitle = key;
  lab.title = ok
    ? t('wall.grpby.title', 'One row per title, its releases nested underneath')
    : t('wall.grpby.off', 'Grouping works on this index only - the search scope you picked returns a flat list');
}

export function grpAvailNodes(c) {
  return [
    el('span', { className: c.complete ? 'ok' : 'warn' },
      c.complete ? '✓ ' + t('wall.complete', 'complete') : t('wall.partial', 'partial')),
    c.verdict === 'gone'
      ? [' ', el('span', { className: 'u-bad', title: t('wall.vd.gone', 'Probably taken down: the availability check keeps missing its parts') }, '✗')]
      : c.verdict === 'maybe'
        ? [' ', el('span', { className: 'u-warn', title: t('wall.vd.maybe', 'Availability uncertain on your providers') }, '?')]
        : null,
    c.reaped
      ? [' ', el('span', {
          className: 'w-reaped-tag',
          'data-i18n-skip': '',
          title: t('wall.reaped', 'This group is being reaped - fresh posts are already being taken down'),
        }, t('wall.reaped.tag', 'REAPED'))]
      : null,
  ];
}

export function grpLoaded(c) {
  return st.relCache.get(relKey(c.key)) || [];
}

export function grpShown(c) {
  return grpLoaded(c).slice(0, st.relLimit.get(c.key) || REL_PAGE);
}

export function grpSelState(c) {
  const rows = grpShown(c);
  return rows.length > 0 && rows.every(r => st.lsel.has(r.id));
}

export async function grpSelect(k, on) {
  const c = (st.lgroups || []).find(x => x.key === k);
  if (!c) return;
  if (!st.gexp.has(k)) await toggleExp(k);
  for (const r of grpShown(c)) {
    if (on) st.lsel.add(r.id);
    else st.lsel.delete(r.id);
  }
  renderGroups();
}

export function grpRowNode(c) {
  const open = st.gexp.has(c.key);
  const expTitle = t('wall.exp.title', "Show this title's releases");
  const selTitle = t('wall.gsel.title', "Select this title's releases");
  const infoTitle = t('wall.info.title', 'Show details and every release of this title');
  return el(
    'tr',
    { className: 'grp', dataset: { key: c.key, exp: c.key } },
    el('td', { className: 'selcol' },
      el('button', {
        className: 'exp',
        'data-i18n-skip': '',
        'aria-expanded': String(open),
        title: expTitle,
        'aria-label': expTitle,
      }, open ? '▾' : '▸')),
    el('td', { className: 'name' },
      st.rowArt ? artImgNode(c.poster) : null,
      el('input', {
        type: 'checkbox',
        className: 'gsel',
        dataset: { gsel: c.key },
        checked: grpSelState(c),
        title: selTitle,
        'aria-label': selTitle,
      }),
      el('span', { className: 'stem' }, fixCase(c.title)),
      c.year ? [' ', el('span', { className: 'dim' }, `(${c.year})`)] : null),
    el('td', null, catChipNode({ kind: c.kind, quality: c.res || '' })),
    el('td', { className: 'mono dim' }, age(c.latest)),
    el('td', { className: 'mono' }, gb(c.size || 0)),
    el('td', { className: 'mono dim' }, String(c.n || 0)),
    el('td', null, grpAvailNodes(c)),
    el('td', { className: 'w-act-cell' },
      el('button', {
        className: 'act ghost',
        dataset: { infoKey: c.key },
        'data-i18n-skip': '',
        title: infoTitle,
        'aria-label': infoTitle,
      }, 'ⓘ')),
  );
}

export function emptyRowNode() {
  const scopeEl = /** @type {HTMLSelectElement} */ (document.getElementById('scope'));
  const scope = scopeEl ? scopeEl.value : 'mine';
  const parts = [t('wall.nomatch', 'No matches.')];
  if (scope !== 'spots' && /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked) {
    parts.push(
      ' ',
      t('wall.empty.inc', 'Incomplete releases are hidden.'),
      ' ',
      el('a', { href: '#', dataset: { showInc: '' } }, t('wall.empty.showinc', 'Show incomplete')),
    );
  }
  return el('tr', null, el('td', { colSpan: 8, className: 'dim' }, parts));
}

export function moreRowNode(c, lim) {
  return el('tr', { className: 'sub' },
    el('td', { className: 'selcol' }),
    el('td', { className: 'name', colSpan: 7 },
      el('span', { className: 'dim' }, t('wall.grp.cut', 'Not every release is shown here.')),
      ' ',
      lim < 2000
        ? el('a', { href: '#', dataset: { more: c.key } }, t('wall.grp.showall', 'Show them all'))
        : el('span', { className: 'dim' }, t('wall.grp.refine', 'Narrow the search to see the rest'))));
}

export function renderGroups() {
  const body = document.getElementById('lbody');
  hovHide();
  document.getElementById('lhFiles').firstChild.nodeValue = t('wall.lcol.rels', 'Releases');
  document.getElementById('count').textContent =
    st.ltotal ? tn('wall.count', st.ltotal, '{n} title', '{n} titles') : '';
  if (!st.lgroups || !st.lgroups.length) {
    setChildren(body, emptyRowNode());
  } else {
    const rowsOut = [];
    for (const c of st.lgroups) {
      rowsOut.push(grpRowNode(c));
      const all = st.gexp.has(c.key) ? st.relCache.get(relKey(c.key)) : null;
      if (all) {
        const lim = st.relLimit.get(c.key) || REL_PAGE;
        for (const r of all.slice(0, lim)) rowsOut.push(relRowNode(r, true));
        if (all.length > lim) rowsOut.push(moreRowNode(c, lim));
      }
    }
    setChildren(body, rowsOut);
  }
  markSortHeads();
  updateSelBar();
  pageFoot();
}

export async function toggleExp(k) {
  if (st.gexp.has(k)) { st.gexp.delete(k); renderGroups(); return; }
  st.gexp.add(k);
  const complete = /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked ? 1 : 0;
  const ck = relKey(k);
  if (!st.relCache.has(ck)) {
    try {
      const j = await api(
        'index_browse',
        `&title_key=${encodeURIComponent(k)}&all=1&complete=${complete}` + grpQS() +
        `&limit=${(st.relLimit.get(k) || REL_PAGE) + 1}`,
      );
      if (!j || j.status === false) throw new Error(j && j.error);
      st.relCache.set(ck, j.results || []);
      capMap(st.relCache, REL_CACHE_MAX, relCacheKeep);
    } catch (_) {
      st.relCache.delete(ck);
      st.gexp.delete(k);
      renderGroups();
      return;
    }
  }
  renderGroups();
}

export async function groupFetch(seq) {
  try {
    const q = /** @type {HTMLInputElement} */ (document.getElementById('q')).value.trim();
    const sort = GRP_SORT[/** @type {HTMLSelectElement} */ (document.getElementById('lsort')).value] || 'latest';
    const complete = /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked ? 1 : 0;
    const j = await api(
      'wall2',
      `&cat=${encodeURIComponent(st.tab || 'all')}&q=${encodeURIComponent(q)}` +
      `&sort=${sort}&dir=${curDesc() ? 'desc' : 'asc'}&complete=${complete}` +
      `&limit=${LPAGE}&offset=${st.lpage * LPAGE}&matched=0&all=0` + grpQS(),
    );
    if (seq !== st.lseq) return;
    if (j.error) { toast(tErr(j.error), true); return; }
    updateCats(j.cats);
    st.ltotal = j.total || 0;
    st.lgroups = j.cards || [];
    renderGroups();
  } catch (_) {
    if (seq !== st.lseq) return;
    setChildren(document.getElementById('lbody'),
      el('tr', null, el('td', { colSpan: 8, className: 'dim' }, t('status.daemonDown', 'daemon unreachable'))));
  }
}

export async function browseFetch(opts) {
  const bg = !!(opts && opts.bg);
  if (bg && st.lfgPending > 0) return;
  const seq = ++st.lseq;
  if (!bg) st.lfgPending++;
  try {
    const q = /** @type {HTMLInputElement} */ (document.getElementById('q')).value.trim();
    const sort = /** @type {HTMLSelectElement} */ (document.getElementById('lsort')).value;
    const complete = /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked ? 1 : 0;
    const dir = curDesc() ? 'desc' : 'asc';
    const scope = curScope();
    if (scope === 'spots') { dropExt(); return spotFetch(seq, q); }
    if (grpOn()) { dropExt(); return groupFetch(seq); }
    const wantLocal = scope !== 'idx';
    const wantExt = !bg && scope !== 'mine' && !!q && st.lpage === 0 && !st.extPinned;
    const kindMap = { movie: 'movie', tv: 'tv', other: 'other' };
    const [j, xj] = await Promise.all([
      wantLocal
        ? api(
            'index_browse',
            `&cat=${encodeURIComponent(st.tab || 'all')}&q=${encodeURIComponent(q)}` +
            `&sort=${sort}&dir=${dir}&complete=${complete}&limit=${LPAGE}&offset=${st.lpage * LPAGE}` +
            grpQS(),
          )
        : Promise.resolve({ results: [], total: 0 }),
      wantExt
        ? api('indexer_search', `&q=${encodeURIComponent(q)}&kind=${encodeURIComponent(kindMap[st.tab] || '')}`)
            .catch(e => ({ status: false, error: String(e) }))
        : Promise.resolve(null),
    ]);
    if (seq !== st.lseq) return;
    if (j.error) { if (!bg) dropExt(); toast(tErr(j.error), true); return; }
    if (wantLocal) updateCats(j.cats);
    st.ltotal = j.total || 0;
    st.lrows = j.results || [];
    st.spotRows = [];
    if (bg) {
      renderList(st.lrows);
      return;
    }
    if (st.extPinned) {
      st.extPinned = false;
      renderList(st.lrows);
      return;
    }
    st.extNotes = [];
    st.extRows = [];
    st.xexp.clear();
    if (xj) {
      if (!xj.status) {
        st.extNotes = [{ error: xj.error || '?' }];
      } else {
        const have = new Set(st.lrows.map(r => (r.name || '').toLowerCase()));
        st.extRows = (xj.results || []).filter(x => !have.has((x.title || '').toLowerCase()));
        st.extNotes = xj.notes || [];
      }
    } else if (scope !== 'mine' && !q && st.lpage === 0) {
      st.extNotes = [{ hint: t('wall.ext.typeq', 'Type a search to ask your indexers - browsing them would spend your daily API allowance.') }];
    }
    renderList(st.lrows);
  } catch (_) {
    if (seq !== st.lseq) return;
    if (!bg) dropExt();
    setChildren(document.getElementById('lbody'),
      el('tr', null, el('td', { colSpan: 8, className: 'dim' }, t('status.daemonDown', 'daemon unreachable'))));
  } finally {
    if (!bg) st.lfgPending--;
  }
}

export function availCellNodes(r) {
  return [
    healthCellNode(r),
    r.verdict === 'gone'
      ? [' ', el('span', { className: 'u-bad', title: t('wall.vd.gone', 'Probably taken down: the availability check keeps missing its parts') }, '✗')]
      : r.verdict === 'maybe'
        ? [' ', el('span', { className: 'u-warn', title: t('wall.vd.maybe', 'Availability uncertain on your providers') }, '?')]
        : null,
    r.reaped
      ? [' ', el('span', {
          className: 'w-reaped-tag',
          'data-i18n-skip': '',
          title: t('wall.reaped', 'This group is being reaped - fresh posts are already being taken down'),
        }, t('wall.reaped.tag', 'REAPED'))]
      : null,
  ];
}

export function nameBadgesNode(r) {
  const b = [];
  if (r.par2) {
    b.push(el('span', {
      className: 'nbadge',
      'data-i18n-skip': '',
      title: t('wall.badge.par2.title', 'Repair data posted alongside: damaged parts can be rebuilt'),
    }, 'PAR2'));
  }
  if (r.rescued) {
    b.push(el('span', { className: 'nbadge' }, t('wall.rot.decoded', 'decoded')));
  }
  if (r.pre === 'spot' || r.pre === 'proven:msgid-set:spot') {
    b.push(el('span', {
      className: 'nbadge',
      'data-i18n-skip': '',
      title: t('wall.badge.spot.title', 'Named by a Spotnet announcement: the person who posted this release published its title and signed it.'),
    }, t('wall.badge.spot', 'spot')));
  } else if (r.pre) {
    const corr = /^predb\/(corr:|manual\+corr:)/.test(r.pre);
    const body = /^body\//.test(r.pre) || /^proven:body-probe\b/.test(r.pre);
    const proven = !body && /^proven:/.test(r.pre);
    b.push(el('span', {
      className: 'nbadge',
      title: body
        ? t('wall.badge.body.title', 'Named from the post itself: the real filename was read from inside the posted archive.')
        : proven
          ? t('wall.badge.verified.title', 'This name is proven: it was confirmed from the download or repair data of the release itself, not announced by a relay.')
          : corr
            ? t('wall.badge.corr.title', 'This name was inferred: a pre announcement matched this post on timing and size. It only changes how the release is shown, and it is taken back off if a download proves it wrong.')
            : t('wall.badge.pre.title', 'Named by the pre feed: a relay announced this posted filename together with its real title.'),
    }, body ? t('wall.badge.body', 'archive')
      : proven ? t('wall.badge.verified', 'verified')
      : corr ? t('wall.badge.corr', 'correlated')
      : t('wall.badge.pre', 'pre')));
  }
  if (!r.pre && r.pre_hint && r.pre_hint.status === 'suggested') {
    b.push(el('span', {
      className: 'nbadge sugg',
      title: t('wall.sugg.tip', 'A pre announcement matches this post on timing and size. Click to review the candidates: pick the right name or dismiss them.'),
      on: { click: e => { e.stopPropagation(); openPreCand(r.id); } },
    }, `≈ ${r.pre_hint.name}`));
  }
  if (!r.pre && r.nameable) {
    b.push(el('button', {
      className: 'nbadge sugg',
      title: t('wall.rarname.title', 'Reads one to three articles of this post and looks for the real file name inside the archive. Nothing is downloaded and nothing is renamed on disk.'),
      on: { click: e => { e.stopPropagation(); rarName(r.id, e.currentTarget); } },
    }, t('wall.rarname', 'name this')));
  }
  if (r.group) {
    b.push(el('button', {
      className: 'nbadge',
      dir: 'ltr',
      dataset: { grpfilter: r.group },
      title: t('wall.grp.badge', 'Show only releases posted to {g}', { g: r.group }),
    }, r.group));
  }
  return b.length ? el('div', { className: 'brow' }, b) : null;
}

export function actCellNode(r) {
  const infoTitle = t('wall.info.title', 'Show details and every release of this title');
  const canDl = r.complete || !/** @type {HTMLInputElement} */ (document.getElementById('onlyComplete')).checked;
  return el('td', { className: 'w-act-cell' },
    el('button', {
      className: 'act ghost',
      dataset: { infoKey: r.key },
      'data-i18n-skip': '',
      title: infoTitle,
      'aria-label': infoTitle,
    }, 'ⓘ'),
    ' ',
    el('button', {
      className: 'act ghost',
      title: t('wall.getnzb.title', 'Download the .nzb file'),
      on: { click: () => dlRelNzb(r.id) },
    }, '⬇ .nzb'),
    ' ',
    el('button', {
      className: 'act quiet',
      disabled: !canDl,
      on: { click: () => grab(r.id, false) },
    }, t('wall.download', 'Download')));
}

export function relRowNode(r, sub) {
  return el(
    'tr',
    { className: sub ? 'sub' : null, dataset: { key: r.key } },
    el('td', { className: 'selcol' },
      el('input', {
        type: 'checkbox',
        dataset: { sel: r.id },
        checked: st.lsel.has(r.id),
        'aria-label': t('wall.sel.row', 'Select this release'),
      })),
    el('td', {
      className: 'name',
      title: r.rescued ? t('wall.rot.tip', 'Obfuscated post (decoded name shown); raw: {raw}', { raw: r.name }) : r.name,
    },
      st.rowArt && !sub ? artImgNode(r.art) : null,
      r.have ? [el('span', { className: 'hv', title: t('wall.have', 'In your library') }, '✓'), ' '] : null,
      el('span', { className: 'stem' }, r.rescued ? rotName(r) : r.name),
      nameBadgesNode(r)),
    el('td', null, catChipNode(r), relTagsNodes(r)),
    el('td', { className: 'mono dim' }, age(r.first_posted)),
    el('td', { className: 'mono' }, gb(r.size || 0)),
    el('td', { className: 'mono dim' }, String(r.files || 0)),
    el('td', null, availCellNodes(r)),
    actCellNode(r),
  );
}

export function toggleXsrc(gi) {
  const open = st.xexp.has(gi);
  if (open) st.xexp.delete(gi);
  else st.xexp.add(gi);
  document.querySelectorAll(`#lbody tr[data-xsrc="${gi}"]`).forEach(tr => {
    /** @type {HTMLElement} */ (tr).style.display = open ? 'none' : '';
  });
  document.querySelectorAll(`#lbody [data-xexp="${gi}"]`).forEach(b => {
    b.setAttribute('aria-expanded', open ? 'false' : 'true');
    if (b.classList.contains('exp')) b.textContent = open ? '▸' : '▾';
  });
}

export function extSrcRowNode(s, gi, headTitle) {
  const ts = s.age_days == null ? 0 : Math.floor(Date.now() / 1e3) - s.age_days * 86400;
  const nm = s.title || headTitle || '';
  return el(
    'tr',
    {
      className: 'ext sub',
      dataset: { xsrc: gi },
      style: st.xexp.has(gi) ? null : { display: 'none' },
    },
    el('td', { className: 'selcol' }),
    el('td', { className: 'name', title: nm },
      el('span', { className: 'nbadge', 'data-i18n-skip': '', title: t('wall.ext.src', 'Found on your indexer account') }, s.indexer || ''),
      ' ',
      el('span', { className: nm === headTitle ? 'dim' : 'stem' }, nm)),
    el('td'),
    el('td', { className: 'mono dim' }, age(ts)),
    el('td', { className: 'mono' }, gb(s.size || 0)),
    el('td', { className: 'mono dim' }, '–'),
    el('td', { className: 'mono dim', title: t('wall.ext.grabs', 'How often this indexer’s users grabbed it') }, s.grabs ? s.grabs + '↓' : ''),
    el('td', { className: 'w-act-cell' },
      el('button', { className: 'act quiet', dataset: { grabExt: s.token } }, t('wall.download', 'Download'))),
  );
}

export function extRowNodes(x, gi) {
  const ts = x.age_days == null ? 0 : Math.floor(Date.now() / 1e3) - x.age_days * 86400;
  const srcs = Array.isArray(x.sources) ? x.sources : [];
  const many = srcs.length > 1;
  const open = st.xexp.has(gi);
  const tip = t('wall.ext.exp', 'Show every indexer that has this release');
  const mainRow = el(
    'tr',
    { className: 'ext' },
    el('td', { className: 'selcol' },
      many
        ? el('button', {
            className: 'exp',
            'data-i18n-skip': '',
            dataset: { xexp: gi },
            'aria-expanded': String(open),
            title: tip,
            'aria-label': tip,
            on: { click: () => toggleXsrc(gi) },
          }, open ? '▾' : '▸')
        : null),
    el('td', { className: 'name', title: x.title },
      el('span', { className: 'stem' }, x.title),
      el('div', { className: 'brow' },
        el('span', { className: 'nbadge', 'data-i18n-skip': '', title: t('wall.ext.src', 'Found on your indexer account') }, x.indexer),
        many
          ? el('button', {
              className: 'nbadge',
              'data-i18n-skip': '',
              dataset: { xexp: gi },
              'aria-hidden': 'true',
              tabIndex: -1,
              title: tip,
              on: { click: () => toggleXsrc(gi) },
            }, tn('wall.ext.srcn', srcs.length, '{n} indexer', '{n} indexers'))
          : null,
        x.imdb
          ? el('a', {
              className: 'nbadge',
              'data-i18n-skip': '',
              href: `https://www.imdb.com/title/${encodeURIComponent(x.imdb)}/`,
              target: '_blank',
              rel: 'noopener noreferrer',
            }, x.imdb)
          : null)),
    el('td', null, x.kind || ''),
    el('td', { className: 'mono dim' }, age(ts)),
    el('td', { className: 'mono' }, gb(x.size || 0)),
    el('td', { className: 'mono dim' }, '–'),
    el('td', { className: 'mono dim', title: t('wall.ext.grabs', 'How often this indexer’s users grabbed it') }, x.grabs ? x.grabs + '↓' : ''),
    el('td', { className: 'w-act-cell' },
      el('button', { className: 'act quiet', dataset: { grabExt: x.token } }, t('wall.download', 'Download'))),
  );
  return many ? [mainRow, ...srcs.slice(1).map(s => extSrcRowNode(s, gi, x.title || ''))] : [mainRow];
}

export function spotCtl() {
  const opt = document.getElementById('scopeSpots');
  if (opt && !SPOT_ON) opt.remove();
  const sc = /** @type {HTMLSelectElement} */ (document.getElementById('scope'));
  const on = SPOT_ON && sc && sc.value === 'spots' &&
    document.getElementById('list').style.display !== 'none';
  document.querySelectorAll('.spotonly').forEach(node => {
    /** @type {HTMLElement} */ (node).style.display = on ? '' : 'none';
  });
}

export async function spotFetch(seq, q) {
  const adult = /** @type {HTMLInputElement} */ (document.getElementById('spotAdult')).checked ? 1 : 0;
  const kindMap = { movie: '0', tv: '0', music: '1', other: '' };
  const cat = kindMap[st.tab] != null ? kindMap[st.tab] : '';
  const j = await api(
    'spot_search',
    `&q=${encodeURIComponent(q)}&adult=${adult}&cat=${encodeURIComponent(cat)}` +
    `&limit=${LPAGE}&offset=${st.lpage * LPAGE}`,
  ).catch(e => ({ status: false, error: String(e) }));
  if (seq !== st.lseq) return;
  if (!j.status) { toast(tErr(j.error), true); return; }
  st.ltotal = j.total || 0;
  st.lrows = [];
  st.extRows = [];
  st.extNotes = [];
  st.xexp.clear();
  st.spotRows = j.results || [];
  renderList([]);
}

export function spotRowNode(x) {
  const ts = x.age_days == null ? 0 : Math.floor(Date.now() / 1e3) - x.age_days * 86400;
  return el(
    'tr',
    { className: 'ext' },
    el('td', { className: 'selcol' }),
    el('td', { className: 'name', title: x.title },
      el('span', { className: 'stem' }, x.title),
      el('div', { className: 'brow' },
        el('span', {
          className: 'nbadge',
          'data-i18n-skip': '',
          title: t('wall.spot.src', 'Posted by {who}, who signed this spot', { who: x.spotter }),
        }, t('wall.spot.tag', 'spot')),
        x.adult ? el('span', { className: 'nbadge', 'data-i18n-skip': '' }, t('wall.spot.adulttag', 'adult')) : null,
        x.hashcash_ok ? null : el('span', {
          className: 'nbadge',
          'data-i18n-skip': '',
          title: t('wall.spot.pow.title', 'Signed, but the proof-of-work stamp does not check out'),
        }, t('wall.spot.pow', 'odd stamp')))),
    el('td', null, x.kind || ''),
    el('td', { className: 'mono dim' }, age(ts)),
    el('td', { className: 'mono' }, gb(x.size || 0)),
    el('td', { className: 'mono dim' }, '–'),
    el('td', { className: 'mono dim' }, '–'),
    el('td', { className: 'w-act-cell' },
      el('button', { className: 'act', dataset: { grabSpot: x.msgid } }, t('wall.download', 'Download'))),
  );
}

export function pageFoot() {
  const last = Math.min((st.lpage + 1) * LPAGE, st.ltotal);
  document.getElementById('lrange').textContent =
    st.ltotal ? `${st.ltotal ? st.lpage * LPAGE + 1 : 0}–${last} / ${st.ltotal}` : '';
  /** @type {HTMLButtonElement} */ (document.getElementById('lprev')).disabled = st.lpage === 0;
  /** @type {HTMLButtonElement} */ (document.getElementById('lnext')).disabled = last >= st.ltotal;
  const c = document.getElementById('count').textContent.trim();
  const r = document.getElementById('lrange').textContent.trim();
  sayResult(st.ltotal ? [c, r].filter(Boolean).join(' · ') : t('wall.nomatch', 'No matches.'));
}

export function extSorted() {
  const s = /** @type {HTMLSelectElement} */ (document.getElementById('lsort')).value;
  const key =
    s === 'name' ? x => (x.title || '').toLowerCase() :
    s === 'kind' ? x => (x.kind || '').toLowerCase() :
    s === 'size' ? x => x.size || 0 :
    (s === 'posted' || s === 'seen') ? x => (x.age_days == null ? null : -x.age_days) :
    null;
  if (!key || st.extRows.length < 2) return st.extRows;
  const dir = curDesc() ? -1 : 1;
  return st.extRows.map((x, i) => [key(x), i, x]).sort((a, b) => {
    if (a[0] == null || b[0] == null) {
      return a[0] == null && b[0] == null ? a[1] - b[1] : (a[0] == null ? 1 : -1);
    }
    const c = a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
    return c ? c * dir : a[1] - b[1];
  }).map(e => e[2]);
}

export function renderList(rows) {
  const body = document.getElementById('lbody');
  hovHide();
  document.getElementById('lhFiles').firstChild.nodeValue = t('wall.col.files', 'Files');
  document.getElementById('count').textContent =
    !st.ltotal ? ''
    : st.spotRows.length ? tn('wall.spot.count', st.ltotal, '{n} spot', '{n} spots')
    : tn('wall.lcount', st.ltotal, '{n} release', '{n} releases');
  const out = [];
  for (const r of rows) out.push(relRowNode(r, false));
  for (const n of st.extNotes) {
    const msg = n.hint ? n.hint : (n.indexer ? n.indexer + ': ' : '') + (n.skipped || n.error || '');
    out.push(el('tr', null, el('td', { colSpan: 8, className: 'dim' }, msg)));
  }
  extSorted().forEach((x, gi) => out.push(...extRowNodes(x, gi)));
  for (const s of st.spotRows) out.push(spotRowNode(s));
  setChildren(body, out.length ? out : emptyRowNode());
  markSortHeads();
  updateSelBar();
  pageFoot();
}

export function markSortHeads() {
  let cur = /** @type {HTMLSelectElement} */ (document.getElementById('lsort')).value;
  if (grpOn() && !GRP_REAL.has(cur)) cur = 'posted';
  document.querySelectorAll('#ltable th.sortable').forEach(th => {
    const head = /** @type {HTMLElement} */ (th);
    const on = head.dataset.lsort === cur || (head.dataset.lsort === 'posted' && cur === 'seen');
    head.classList.toggle('on', on);
    head.classList.toggle('asc', !curDesc());
    head.setAttribute('aria-sort', on ? (curDesc() ? 'descending' : 'ascending') : 'none');
  });
}

export function updateSelBar() {
  const n = st.lsel.size;
  document.getElementById('selbar').style.display = n ? 'flex' : 'none';
  document.getElementById('selcount').textContent =
    n ? tn('wall.sel.n', n, '{n} selected', '{n} selected') : '';
  const boxes = [...document.querySelectorAll('#lbody [data-sel]')]
    .map(c => /** @type {HTMLInputElement} */ (c));
  const all = boxes.length > 0 && boxes.every(c => st.lsel.has(+c.dataset.sel));
  const some = boxes.some(c => st.lsel.has(+c.dataset.sel));
  const h = /** @type {HTMLInputElement} */ (document.getElementById('selAll'));
  h.checked = all;
  h.indeterminate = !all && some;
  if (n !== st.selSaid) {
    st.selSaid = n;
    announce(n ? document.getElementById('selcount').textContent : t('sel.none', 'Selection cleared.'));
  }
}

export function listInfo(k) {
  openCard(k);
}

export const hovOn = () => FINE.matches && st.hovPrev && st.view === 'releases';

export function hovFetch(k) {
  if (!st.hovCache.has(k)) {
    st.hovCache.set(
      k,
      api('wall2', `&key=${encodeURIComponent(k)}&matched=0&all=1&limit=1`)
        .then(j => {
          if (j && j.status === false) { st.hovCache.delete(k); return null; }
          return (j.cards || [])[0] || null;
        })
        .catch(e => { st.hovCache.delete(k); throw e; }),
    );
    capMap(st.hovCache, HOV_CACHE_MAX);
  }
  return st.hovCache.get(k);
}

export function hovHide() {
  st.hovKey = null;
  st.hovShown = false;
  clearTimeout(st.hovT);
  document.getElementById('hovpop').style.display = 'none';
}

export function hovPlace() {
  const box = document.getElementById('hovpop');
  const r = box.getBoundingClientRect();
  const [x, y] = st.hovXY;
  let px = x + 18;
  let py = y + 16;
  if (px + r.width > innerWidth - 8) px = x - r.width - 14;
  if (py + r.height > innerHeight - 8) py = Math.max(4, innerHeight - 8 - r.height);
  box.style.left = Math.max(4, px) + 'px';
  box.style.top = py + 'px';
}

export function hovShow(c) {
  const box = document.getElementById('hovpop');
  setChildren(
    box,
    c.poster ? el('img', { src: c.poster, alt: '' }) : null,
    el('div', { className: 'ht' },
      el('b', null, fixCase(c.title)),
      c.year ? [' ', el('span', { className: 'dim' }, `(${c.year})`)] : null,
      c.rating ? [' · ', el('span', { className: 'w-gold' }, '★'), ' ', num(c.rating, 1)] : null),
    c.overview ? el('div', { className: 'ho' }, c.overview) : null,
  );
  box.style.display = 'block';
  st.hovShown = true;
  hovPlace();
}
