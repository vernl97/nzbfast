// Detail sheet, episode grid, cast/crew/person filmography, fix-match, merge,
// custom artwork, curation/hidden rules, and correlated-name candidates for /wall.
// Zero .innerHTML / inline event handlers / inline style= attributes.
import { authHeaders } from '../shared/auth.js';
import { el, parseRichNodes, setChildren } from '../shared/dom.js';
import { cardByKey, st } from './state.js';
import {
  age, candGap, canWatch, fixCase, fmtDate, fmtVotes, gb, num, phBg,
  roleLabel, rotName, sessDt, t, tErr, tn, watchTip,
} from './i18n-fmt.js';
import { announce, api, apiPost, grab, modalClose, modalOpen, toast } from './api.js';
import { makePh, refresh, wallFetch } from './grid.js';
import { browseFetch, grpCtl, relTagsNodes, setView, toggleViewMenu } from './releases.js';

export function nameControls(root) {
  const NAMED = {
    sort: () => t('wall.sort.aria', 'Sort order'),
    lsort: () => t('wall.sort.aria', 'Sort order'),
    fx_kind: () => t('wall.rule.kind', 'Category'),
    nr_field: () => t('wall.rule.field', 'Filter by'),
  };
  for (const [id, name] of Object.entries(NAMED)) {
    const node = (root || document).querySelector('#' + id);
    if (node) {
      node.dataset.lr = '1';
      node.setAttribute('aria-label', name());
    }
  }
  (root || document).querySelectorAll('input[placeholder],textarea[placeholder]').forEach(node => {
    if (node.type === 'hidden' || node.closest('label')) return;
    if (node.hasAttribute('aria-labelledby')) return;
    if (node.hasAttribute('aria-label') && !node.dataset.lr) return;
    const ph = (node.getAttribute('placeholder') || '').trim();
    if (!ph) return;
    node.dataset.lr = '1';
    node.setAttribute('aria-label', ph.replace(/\s*\( \/ \)\s*$/, ''));
  });
}

export function sheetOpen() {
  const sheet = document.getElementById('sheet');
  toggleViewMenu(false);
  document.getElementById('ovl').classList.add('open');
  document.body.style.overflow = 'hidden';
  nameControls(sheet);
  modalOpen(sheet);
  if (!sheet.contains(document.activeElement)) {
    const f = [...sheet.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .map(n => /** @type {HTMLElement} */ (n))
      .filter(n => n.offsetParent !== null);
    try { (f[0] || sheet).focus(); } catch (_) {}
  }
  const h = document.getElementById('sheetTitle');
  const said = h ? h.textContent.trim().replace(/\s+/g, ' ') : '';
  if (said && said !== st.sheetSaid) {
    st.sheetSaid = said;
    announce(said);
  }
}

export function closeOvl() {
  st.openSeq++;
  st.openKey = null;
  st.sheetSaid = '';
  document.getElementById('ovl').classList.remove('open');
  document.body.style.overflow = '';
  modalClose(document.getElementById('sheet'));
}

export function faceContent(name, photo) {
  if (photo) return el('img', { loading: 'lazy', decoding: 'async', src: photo, alt: '' });
  const ini = (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  return ini || '?';
}

export function epGridNode(c) {
  const bySeason = {};
  for (const r of c.releases) {
    if (r.season == null) continue;
    const b = bySeason[r.season] = bySeason[r.season] || { packs: [], eps: {} };
    if (r.episode == null) { b.packs.push(r); continue; }
    const cur = b.eps[r.episode];
    if (!cur || (r.pref || 0) > (cur.pref || 0)
      || ((r.pref || 0) === (cur.pref || 0) && (r.size || 0) > (cur.size || 0))) {
      b.eps[r.episode] = r;
    }
  }
  const seasons = Object.keys(bySeason).map(Number).sort((a, b) => a - b);
  if (!seasons.length) return null;
  return el(
    'div',
    { className: 'epwrap' },
    el('h3', null, t('wall.eps.title', 'Episodes on Usenet')),
    seasons.map(s => {
      const b = bySeason[s];
      const eps = Object.keys(b.eps).map(Number).sort((x, y) => x - y);
      return el(
        'div',
        { className: 'season' },
        el('div', { className: 'shead' },
          t('wall.series', 'Series {n}', { n: s }),
          ' ',
          el('button', {
            className: 'act ghost mini',
            title: t('wall.watchseries.title', 'auto-grab every episode of series {n} as it appears, upgrading quality automatically', { n: s }),
            on: { click: () => watchThis(s) },
          }, '☆ ' + t('wall.watchseries', 'watch series {n}', { n: s }))),
        el('div', { className: 'epchips' },
          b.packs.map(p => el('button', {
            className: 'epchip pack',
            disabled: !p.complete,
            title: `${p.stem} - ${gb(p.size || 0)}${p.complete ? '' : ' - ' + t('wall.incomplete', 'incomplete')}`,
            on: { click: () => grab(p.id, false) },
          }, t('wall.pack', 'Season pack'), el('span', null, p.quality || '-'))),
          eps.map(e => {
            const r = b.eps[e];
            return el('button', {
              className: r.have ? 'epchip own' : 'epchip',
              disabled: !r.complete,
              title: `${r.stem} - ${gb(r.size || 0)}${r.have ? ' - ' + t('wall.have', 'In your library') : ''}${r.complete ? '' : ' - ' + t('wall.incomplete', 'incomplete')}`,
              on: { click: () => grab(r.id, false) },
            }, `${r.have ? '✓ ' : ''}E${String(e).padStart(2, '0')}`, el('span', null, r.quality || '-'));
          })),
      );
    }),
  );
}

export async function watchThis(season) {
  const c = cardByKey(st.openKey);
  if (!c) return;
  const cfg = await api('get_config');
  if (!cfg || cfg.status === false || !cfg.config || !cfg.config.nzbfast) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(cfg && cfg.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  const list = cfg.config.nzbfast.watchlist || [];
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const kind = c.kind || 'movie';
  const ex = list.find(w => w.kind === kind && norm(w.title) === norm(c.title));
  if (ex) {
    const covers = !ex.seasons || ex.seasons.toLowerCase() === 'all'
      || ex.seasons.split(',').some(x => x.trim() == String(season));
    if (season == null || covers) {
      toast(t('wall.already', 'Already watching {title}', { title: c.title }), true);
      return;
    }
    ex.seasons += `,${season}`;
  } else {
    const w = {
      id: Date.now(), kind, title: c.title, seasons: season != null ? String(season) : '',
      episodes: '', min_quality: 'any', target_quality: '1080p', upgrade: true,
      delete_old: false, category: '', enabled: true,
    };
    if (kind === 'movie' && c.year) w.year = c.year;
    list.push(w);
  }
  const j = await apiPost('config', { name: 'watchlist', value: JSON.stringify(list) });
  toast(
    j.status
      ? '☆ ' + t('wall.watching', 'Watching {title}{series}: grabs happen automatically', {
          title: c.title,
          series: season != null ? ' ' + t('wall.serieslc', 'series {n}', { n: season }) : '',
        })
      : t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.rejected', 'rejected') }),
    !j.status,
  );
}

export async function openCard(k) {
  const seq = ++st.openSeq;
  let c = cardByKey(k);
  if (!c) {
    const custom = k.match(/^c:([^:]+):/);
    c = {
      key: k, kind: k.startsWith('t:') ? 'tv' : custom ? custom[1] : 'movie', title: '', year: 0,
      genres: '', overview: '', rating: 0, actors: '', poster: '', poster_full: '',
      backdrop: '', releases: null, votes: 0,
    };
    st.stubs.set(k, c);
    api('wall2', `&key=${encodeURIComponent(k)}&limit=1`).then(j => {
      const m = j && j.cards && j.cards[0];
      if (!m || seq !== st.openSeq) return;
      for (const f of ['title', 'year', 'kind', 'genres', 'overview', 'rating',
        'actors', 'poster', 'poster_full', 'backdrop', 'aired']) {
        if (m[f] != null && m[f] !== '') c[f] = m[f];
      }
      if (st.openKey === k) openCard(k);
    }).catch(() => {});
  }
  if (!c.releases) {
    const j = await api('index_browse', `&title_key=${encodeURIComponent(k)}&all=1&limit=200&sort=size`);
    if (seq !== st.openSeq) return;
    c.releases = (j.results || []).map(r => ({
      id: r.id, stem: r.name, grp: r.group, size: r.size, complete: r.complete,
      posted: r.first_posted, seen: r.first_seen, quality: r.quality,
      season: r.season, episode: r.episode,
      vcodec: r.vcodec, acodec: r.acodec, hdr: r.hdr,
      pref: r.pref, prefhit: r.prefhit,
      have: r.have, rescued: r.rescued, rtitle: r.title, ryear: r.year,
      nameable: r.nameable,
    }));
    c.seasons = [...new Set(c.releases.map(r => r.season).filter(s => s != null))].sort((a, b) => a - b);
    if (c.releases.length) {
      c.kind = j.results[0].kind || c.kind;
      if (!c.title) {
        c.title = j.results[0].title || c.releases[0].stem;
        c.year = j.results[0].year || 0;
      }
    }
  }
  if (seq !== st.openSeq) return;
  st.openKey = k;

  const rels = [...c.releases].sort((a, b) =>
    (b.pref || 0) - (a.pref || 0) || (b.size || 0) - (a.size || 0));
  const closeTitle = t('btn.close.title', 'Close this panel');

  const metaParts = [];
  if (c.rating) {
    metaParts.push(el('span', { className: 'star' }, '★'), ' ', num(c.rating, 1));
    if (c.votes) {
      metaParts.push(' ', el('span', { className: 'u-op7' }, t('wall.votes', '({n} on IMDb)', { n: fmtVotes(c.votes) })));
    }
    metaParts.push(' · ');
  }
  if (c.genres) metaParts.push(c.genres);
  if (c.kind === 'tv' && c.seasons.length) {
    metaParts.push(el('span', null, ' · ' + (c.seasons.length > 1
      ? t('wall.seasons', '{n} seasons', { n: c.seasons.length })
      : t('wall.season', 'Season {n}', { n: c.seasons[0] }))));
  }

  const artFileInput = el('input', {
    type: 'file',
    id: 'fx_artfile',
    accept: 'image/*',
    style: { display: 'none' },
    on: { change: e => artFromFile(e.currentTarget) },
  });

  const fixPanel = el(
    'div',
    { id: 'fixpanel', style: { display: 'none' } },
    el('h4', null, t('wall.fx.title', 'Wrong match? Search again and pick the right one')),
    el('div', { className: 'frow' },
      el('select', { id: 'fx_kind' },
        el('option', { value: 'movie' }, t('wall.fx.movie', 'Movie')),
        el('option', { value: 'tv' }, t('watch.kind.tv', 'TV show'))),
      el('input', {
        id: 'fx_q',
        className: 'w-fix-q',
        placeholder: t('wall.fx.q.ph', 'Search title…'),
        on: { keydown: e => { if (e.key === 'Enter') fixSearch(document.getElementById('fx_go')); } },
      }),
      el('button', { className: 'act', id: 'fx_go', on: { click: e => fixSearch(e.currentTarget) } }, t('wall.fx.search', 'Search'))),
    el('div', { id: 'fixres' }),
    el('h4', { className: 'w-fix-h4' }, t('wall.fx.manual', '…or enter the details yourself')),
    el('div', { className: 'frow' },
      el('input', { id: 'fx_title', className: 'w-fix-title', placeholder: t('wall.fx.t.ph', 'Title') }),
      el('input', { id: 'fx_year', className: 'w-fix-year', placeholder: t('wall.fx.y.ph', 'Year') }),
      el('input', { id: 'fx_genres', className: 'w-fix-genres', placeholder: t('wall.fx.g.ph', 'Genres (comma-separated)') })),
    el('textarea', { id: 'fx_overview', placeholder: t('wall.fx.o.ph', 'Synopsis (optional)') }),
    el('div', { className: 'frow' },
      el('button', { className: 'act', on: { click: () => manualSave(false) } }, t('wall.fx.save', 'Save manual details')),
      el('button', {
        className: 'act ghost',
        title: t('wall.fx.refetch.title', 'Save the corrected name, wipe the cached metadata and let the enricher look it up fresh under the new name'),
        on: { click: () => manualSave(true) },
      }, t('wall.fx.refetch', 'Save name & re-fetch')),
      el('span', { className: 'dim u-sm' }, t('wall.fx.kept', "Manual details are kept: the enricher won't overwrite them."))),
    el('h4', { className: 'w-fix-h4' }, t('wall.fx.merge', '…or merge this card into another title')),
    el('div', { className: 'frow' },
      el('input', {
        id: 'fx_mq',
        className: 'w-fix-q',
        placeholder: t('wall.fx.mq.ph', 'Search your wall for the right card…'),
        on: { keydown: e => { if (e.key === 'Enter') mergeSearch(document.getElementById('fx_mgo')); } },
      }),
      el('button', { className: 'act', id: 'fx_mgo', on: { click: e => mergeSearch(e.currentTarget) } }, t('wall.fx.search', 'Search')),
      el('span', { className: 'dim u-sm' }, t('wall.fx.merge.hint', 'Fixes a split card: all releases move over.'))),
    el('div', { id: 'mergeres', className: 'w-mergeres' }),
    el('h4', { className: 'w-fix-h4' }, t('wall.fx.art', '…or set the artwork yourself')),
    el('div', { className: 'frow' },
      el('input', {
        id: 'fx_art',
        className: 'w-fix-art',
        placeholder: t('wall.fx.art.ph', 'Poster image URL (https://…)'),
        on: { keydown: e => { if (e.key === 'Enter') artFromUrl(document.getElementById('fx_artgo')); } },
      }),
      el('button', { className: 'act', id: 'fx_artgo', on: { click: e => artFromUrl(e.currentTarget) } }, t('wall.fx.setposter', 'Set poster')),
      artFileInput,
      el('button', { className: 'act ghost', on: { click: () => artFileInput.click() } }, t('wall.fx.upload', 'Upload file…')),
      el('span', { className: 'dim u-sm' }, t('wall.fx.artkept', 'Hand-picked art is kept too.'))),
  );

  const relTable = el(
    'div',
    { className: 'rels' },
    el('h3', null, tn('wall.rels', rels.length, '{n} release', '{n} releases')),
    el('table', null,
      el('thead', null, el('tr', null,
        el('th', null, t('wall.col.quality', 'Quality')),
        el('th', null, t('wall.col.release', 'Release')),
        el('th', null, t('wall.col.size', 'Size')),
        el('th', null, t('wall.col.age', 'Age')),
        el('th'),
        el('th', { className: 'u-end' }))),
      el('tbody', null, rels.map((r, idx) => el(
        'tr',
        null,
        el('td', { className: 'u-nowrap' },
          r.quality ? el('span', { className: 'q' }, r.quality) : el('span', { className: 'dim' }, '-'),
          relTagsNodes(r),
          idx === 0 && (r.prefhit || []).length
            ? el('span', { className: 'pick', title: t('wall.pick.title', 'Closest match to your quality preference (Settings)') }, t('wall.pick', 'best match'))
            : null),
        el('td', {
          className: 'dim w-rel-stem',
          title: r.rescued ? t('wall.rot.tip', 'Obfuscated post (decoded name shown); raw: {raw}', { raw: r.stem }) : r.stem,
        },
          r.have ? [el('span', { className: 'hv', title: t('wall.have', 'In your library') }, '✓'), ' '] : null,
          r.rescued ? rotName({ title: r.rtitle, name: r.stem, season: r.season, episode: r.episode, year: r.ryear }) : r.stem),
        el('td', { className: 'mono' }, gb(r.size || 0)),
        el('td', { className: 'mono dim' }, age(r.posted)),
        el('td', { className: r.complete ? 'ok' : 'warn' },
          r.complete ? '✓ ' + t('wall.complete', 'complete') : t('wall.partial', 'partial')),
        el('td', { className: 'w-act-cell' },
          r.nameable
            ? [el('button', {
                className: 'act ghost',
                title: t('wall.rarname.title', 'Reads one to three articles of this post and looks for the real file name inside the archive. Nothing is downloaded and nothing is renamed on disk.'),
                on: { click: e => rarName(r.id, e.currentTarget) },
              }, t('wall.rarname', 'name this')), ' ']
            : null,
          el('button', {
            className: 'act ghost',
            disabled: !r.complete,
            title: t('wall.play.title', 'Check it is the right file before downloading all of it'),
            on: { click: () => grab(r.id, true) },
          }, '▶ ' + t('wall.play', 'Test')),
          ' ',
          el('button', {
            className: 'act',
            disabled: !r.complete,
            on: { click: () => grab(r.id, false) },
          }, t('wall.download', 'Download'))),
      )))),
    rels.length ? null : el('div', { className: 'dim w-rel-empty' }, t('wall.norel', 'No releases indexed for this title yet.')),
  );

  setChildren(
    document.getElementById('sheet'),
    el('div', { className: c.backdrop ? 'hero' : 'hero nobd' },
      c.backdrop ? el('img', { src: c.backdrop, alt: '' }) : null,
      el('button', { className: 'x', title: closeTitle, 'aria-label': closeTitle, on: { click: closeOvl } }, '✕')),
    el('div', { className: 'body' },
      el('div', { className: 'pst' },
        c.poster ? el('img', { src: c.poster, alt: '' }) : makePh(c.title, 0, true)),
      el('div', { className: 'info' },
        el('h2', null,
          el('span', { id: 'sheetTitle' }, fixCase(c.title), c.year ? [' ', el('small', null, `(${c.year})`)] : null),
          canWatch(c.kind)
            ? [' ', el('button', {
                className: 'act ghost w-sheet-watch',
                title: watchTip(c.kind),
                on: { click: () => watchThis() },
              }, '☆ ' + t('wall.watch', 'Watch'))]
            : null),
        el('div', { className: 'meta' }, metaParts),
        fmtDate(c.aired) ? el('div', { className: 'meta w-sheet-meta-tight' }, t('wall.aired', 'Released {d}', { d: fmtDate(c.aired) })) : null,
        c.actors ? el('div', { className: 'meta w-sheet-meta-tight' }, c.actors) : null,
        el('div', { className: 'plot' }, c.overview || t('wall.nosynopsis', 'No synopsis available.')),
        el('div', { className: 'w-sheet-btns' },
          el('button', {
            className: 'act ghost',
            title: t('wall.ask.title', 'Ask your indexer accounts for this title - for films it matches on the IMDb id rather than the words in the name'),
            on: { click: e => askIndexers(e.currentTarget) },
          }, '⌕ ' + t('wall.ask', 'Search my indexers')),
          ' ',
          el('button', {
            className: 'act ghost',
            title: t('wall.trailer.title', 'Search YouTube for a trailer in a new tab - nothing is fetched or stored here'),
            on: { click: findTrailer },
          }, '▶ ' + t('wall.trailer', 'Find trailer')),
          ' ',
          el('button', { className: 'act ghost', on: { click: fixToggle } }, '✎ ' + t('wall.fix', 'Fix match')),
          ' ',
          el('button', {
            className: 'act ghost',
            title: t('wall.refresh.title', "Wipe this title's cached metadata and artwork and fetch it fresh - releases are untouched"),
            on: { click: e => metaRefresh(e.currentTarget) },
          }, '↻ ' + t('wall.refresh', 'Refresh metadata')),
          ' ',
          el('button', {
            className: 'act ghost',
            title: t('wall.hide.title', 'Hide this title from the wall; undo any time under “Hidden”'),
            on: { click: notInterested },
          }, '🚫 ' + t('wall.hide.btn', 'Not interested'))))),
    fixPanel,
    el('div', { className: 'castwrap', id: 'castwrap' }),
    c.kind === 'tv' ? epGridNode(c) : null,
    relTable,
    el('div', { className: 'sesswrap', id: 'sesswrap' }),
  );
  sheetOpen();
  loadCredits(k);
  loadSession(k);
}

export async function openPreCand(id) {
  const sheet = document.getElementById('sheet');
  setChildren(sheet,
    el('div', { className: 'pbody' },
      el('h2', { id: 'sheetTitle', className: 'sr-only' }, t('wall.person.loading', 'Loading…')),
      el('div', { className: 'dim' }, t('wall.person.loading', 'Loading…'))));
  sheetOpen();
  const j = await api('pre_candidates', `&id=${id}`).catch(() => null);
  const cands = (j && j.candidates) || [];
  const busy = !!(j && j.status === false);
  setChildren(
    sheet,
    el('div', { className: 'pbody' },
      el('h3', { id: 'sheetTitle', className: 'w-cand-title' }, t('wall.cand.title', 'Which release is this?')),
      el('div', { className: 'dim w-cand-sub' }, t('wall.cand.sub', 'Pre announcements whose timing and size fit this post, best first. Nothing is renamed on disk either way.')),
      busy
        ? el('div', { className: 'dim w-cand-pad' }, t('wall.cand.busy', 'The index is busy right now. Wait a moment and open this again.'))
        : cands.length
          ? cands.map(c => el('div', { className: 'w-cand-row' },
              el('div', { className: 'w-cand-main' },
                el('div', { dir: 'ltr', className: 'w-cand-name' }, c.name),
                el('div', { className: 'dim u-sm' },
                  t('wall.cand.meta', '{score} points · announced {gap} apart · size ×{ratio}', {
                    score: c.score,
                    gap: candGap(c.delta),
                    ratio: (c.ratio || 0).toFixed(2),
                  }),
                  c.nuked ? [' · ', el('span', { className: 'w-cand-nuked' }, t('wall.cand.nuked', 'nuked'))] : null)),
              el('button', { className: 'act quiet', on: { click: () => preAssign(id, c.predb_id) } }, t('wall.cand.use', 'Use this name'))))
          : el('div', { className: 'dim w-cand-pad' }, t('wall.cand.none', 'No announcement fits this post.')),
      el('div', { className: 'w-cand-foot' },
        el('button', { className: 'act ghost', on: { click: () => preReject(id) } }, t('wall.cand.notthese', 'None of these')),
        el('button', { className: 'act quiet', on: { click: closeOvl } }, t('wall.close', 'Close')))),
  );
  if (document.getElementById('ovl').classList.contains('open')) sheetOpen();
}

export async function preAssign(id, pid) {
  const j = await api('pre_assign', `&id=${id}&predb_id=${pid}`).catch(() => ({ status: false }));
  if (!j.status) {
    toast(tErr(j.error) || t('wall.cand.fail', 'That did not stick - the release may have been named meanwhile.'), true);
    return;
  }
  closeOvl();
  browseFetch();
}

export async function preReject(id) {
  const j = await api('pre_reject', `&id=${id}`).catch(() => ({ status: false }));
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  closeOvl();
  browseFetch();
}

export async function rarName(id, btn) {
  if (btn.disabled) return;
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('wall.busy.fetching', 'Fetching…');
  const j = await api('rar_name', `&id=${id}`).catch(() => ({ status: false }));
  btn.disabled = false;
  btn.textContent = was;
  if (j && j.status && j.name) {
    toast(t('wall.rarname.ok', 'Read from the archive: {name}', { name: j.name }));
    rarRefresh();
    return;
  }
  if (j && !j.outcome && j.error) {
    toast(tErr(j.error) || j.error, true);
    return;
  }
  const enc = j && j.outcome === 'encrypted';
  toast(enc
    ? t('wall.rarname.enc', 'That archive is password-protected, so no file name can be read out of it.')
    : t('wall.rarname.no', 'Nothing readable in that post: no file name came back.'));
  if (enc) rarRefresh();
}

export function rarRefresh() {
  if (st.openKey) {
    const c = cardByKey(st.openKey);
    if (c) c.releases = null;
    openCard(st.openKey);
    return;
  }
  browseFetch();
}

export async function loadCredits(k) {
  const box = document.getElementById('castwrap');
  if (!box) return;
  const j = await api('title_credits', `&key=${encodeURIComponent(k)}`);
  if (st.openKey !== k) return;
  const cur = document.getElementById('castwrap');
  if (!cur) return;
  const cr = j.credits || [];
  if (!cr.length) { cur.replaceChildren(); return; }
  setChildren(
    cur,
    el('h3', null, t('wall.cast', 'Cast & crew')),
    el('div', { className: 'castrow' },
      cr.map(p => el('button', {
        className: 'person',
        title: p.name + (p.character ? ' - ' + p.character : ''),
        on: { click: () => openPerson(p.id, k) },
      },
        el('div', { className: 'face' }, faceContent(p.name, p.photo)),
        el('b', null, p.name),
        el('span', null, p.character || roleLabel(p.role))))),
  );
}

export async function loadSession(k) {
  if (!document.getElementById('sesswrap')) return;
  const j = await api('wall_session', `&key=${encodeURIComponent(k)}`);
  if (st.openKey !== k) return;
  const box = document.getElementById('sesswrap');
  if (!box) return;
  st.sessRows = j.siblings || [];
  if (!st.sessRows.length) { box.replaceChildren(); return; }
  const why = {
    counter: t('wall.sess.link.counter', 'same counter sequence'),
    poster: t('wall.sess.link.poster', 'same poster'),
    tags: t('wall.sess.link.tags', 'same session tags'),
    time: t('wall.sess.link.time', 'posted together'),
  };
  setChildren(
    box,
    el('div', { className: 'rels' },
      el('h3', null, t('wall.sess.title', 'From the same upload run')),
      el('div', { className: 'dim w-sess-hint' }, t('wall.sess.hint', "These posts went up in the same run as this title's releases, so they are usually more of the same show under scrambled names. Nothing is renamed by this list; downloading one verifies its real name.")),
      el('table', null,
        el('thead', null, el('tr', null,
          el('th', null, t('wall.col.release', 'Release')),
          el('th', null, t('wall.col.size', 'Size')),
          el('th', null, t('wall.sess.why', 'Linked by')),
          el('th'),
          el('th', { className: 'u-end' }))),
        el('tbody', null, st.sessRows.map(r => el('tr', null,
          el('td', { className: 'dim w-sess-stem', title: r.posted ? r.posted : r.name }, r.name),
          el('td', { className: 'mono' }, gb(r.size || 0)),
          el('td', { className: 'dim u-nowrap' }, (why[r.link] || r.link) + ' ', el('span', { className: 'mono' }, sessDt(r.dt))),
          el('td', { className: r.complete ? 'ok' : 'warn' }, r.complete ? '✓ ' + t('wall.complete', 'complete') : t('wall.partial', 'partial')),
          el('td', { className: 'u-end' },
            el('button', { className: 'act', disabled: !r.complete, on: { click: () => grab(r.id, false) } }, t('wall.download', 'Download'))))))),
      el('div', { className: 'w-sess-foot' },
        el('button', { className: 'act', on: { click: e => sessGrabAll(e.currentTarget) } }, t('wall.sess.graball', 'Grab everything complete')))),
  );
}

export async function sessGrabAll(btn) {
  const ids = st.sessRows.filter(r => r.complete).map(r => r.id);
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
}

export async function openPerson(id, backKey) {
  const seq = ++st.openSeq;
  st.personBack = backKey || null;
  st.openKey = null;
  const sheet = document.getElementById('sheet');
  setChildren(sheet,
    el('div', { className: 'pbody' },
      el('h2', { id: 'sheetTitle', className: 'sr-only' }, t('wall.person.loading', 'Loading…')),
      el('div', { className: 'dim' }, t('wall.person.loading', 'Loading…'))));
  sheetOpen();
  document.getElementById('ovl').scrollTop = 0;
  const j = await api('person', `&value=${encodeURIComponent(id)}`);
  if (seq !== st.openSeq) return;
  if (!j.status) {
    setChildren(sheet,
      el('div', { className: 'pbody' },
        el('div', { className: 'dim' }, j.busy
          ? t('wall.cand.busy', 'The index is busy right now. Wait a moment and open this again.')
          : t('wall.person.gone', 'That person is no longer in the index.'))));
    return;
  }
  const yours = j.titles || [];
  const group = kind => yours.filter(x => (kind === 'tv' ? x.kind === 'tv' : x.kind !== 'tv'));
  const tile = x => el('button', { className: 'ptile', on: { click: () => openCard(x.key) } },
    x.poster
      ? el('img', { loading: 'lazy', decoding: 'async', src: x.poster, alt: '' })
      : el('div', { className: 'noimg', style: { background: phBg(x.title) } }),
    el('div', { className: 'u-min0' },
      el('b', null, x.title),
      el('span', null, [x.aired ? fmtDate(x.aired) : (x.year || ''), x.character, roleLabel(x.role)].filter(Boolean).join(' · '))));
  const section = (label, rows) => (rows.length
    ? [el('h3', { className: 'w-person-h3' }, label), el('div', { className: 'prow' }, rows.map(tile))]
    : null);
  const closeTitle = t('btn.close.title', 'Close this panel');

  setChildren(
    sheet,
    el('div', { className: 'hero phero' },
      el('button', { className: 'x', title: closeTitle, 'aria-label': closeTitle, on: { click: closeOvl } }, '✕')),
    el('div', { className: 'pbody' },
      el('div', { className: 'face' }, faceContent(j.name, j.photo)),
      el('div', { className: 'w-person-main' },
        el('h2', { id: 'sheetTitle', className: 'w-person-h2' }, j.name),
        el('div', { className: 'meta' },
          tn('wall.person.n', yours.length, '{n} title in your index', '{n} titles in your index') + (j.born ? ' · ' + j.born : '')),
        j.bio ? el('div', { className: 'plot' }, j.bio) : null,
        el('div', { className: 'w-person-btns' },
          st.personBack
            ? [el('button', { className: 'act ghost', on: { click: () => openCard(st.personBack) } }, '← ' + t('wall.person.back', 'Back to title')), ' ']
            : null,
          (j.tv_filmography || j.film_filmography)
            ? el('button', {
                className: 'act ghost',
                id: 'filmo_go',
                title: t('wall.person.more.title', 'Look up everything else they are in - this asks TVmaze and Wikidata now, so it takes a moment'),
                on: { click: e => loadFilmography(id, e.currentTarget) },
              }, t('wall.person.more', 'Show full filmography'))
            : null))),
    section(t('wall.person.films', 'Films in your index'), group('movie')),
    section(t('wall.person.tv', 'TV in your index'), group('tv')),
    yours.length ? null : el('div', { className: 'prow' }, el('span', { className: 'dim u-sm' }, t('wall.person.none', 'Nothing of theirs is in your index yet.'))),
    el('div', { id: 'filmo', className: 'prow' }),
  );
  sheetOpen();
}

export async function loadFilmography(id, btn) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = t('wall.busy.fetching', 'Fetching…');
  // B186: capture openSeq so a slow answer is dropped if the sheet changed.
  const seq = st.openSeq;
  try {
    const j = await api('person_more', `&value=${encodeURIComponent(id)}`);
    if (seq !== st.openSeq || !btn.isConnected) return;
    const box = document.getElementById('filmo');
    if (!box) return;
    if (j.busy) {
      setChildren(box, el('span', { className: 'dim u-sm' },
        t('wall.cand.busy', 'The index is busy right now. Wait a moment and open this again.')));
      return;
    }
    const rest = (j.credits || []).filter(c => !c.have);
    if (!rest.length) {
      setChildren(box, el('span', { className: 'dim u-sm' },
        j.complete === false
          ? t('wall.person.partial', 'Could not reach the filmography sources just now - try again in a moment.')
          : t('wall.person.allhave', 'Nothing else found - you already have everything these sources list.')));
      if (j.complete === false) return;
      btn.style.display = 'none';
      return;
    }
    setChildren(
      box,
      el('h3', { className: 'w-filmo-h3' },
        t('wall.person.notyours', 'Not in your index'),
        j.complete === false
          ? [' ', el('span', { className: 'w-filmo-note' }, t('wall.person.someonly', '(partial - one source did not answer)'))]
          : null),
      rest.map(c => el('div', { className: 'ptile off', title: c.title },
        el('div', { className: 'noimg', style: { background: phBg(c.title) } }),
        el('div', { className: 'u-min0' },
          el('b', null, c.title),
          el('span', null, [c.year || '', c.kind === 'tv' ? 'TV' : t('wall.fx.movie', 'Movie'), c.character || ''].filter(Boolean).join(' · '))))),
    );
    if (j.complete !== false) btn.style.display = 'none';
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

export function fixToggle() {
  const c = cardByKey(st.openKey);
  if (!c) return;
  const p = document.getElementById('fixpanel');
  const opening = p.style.display === 'none';
  p.style.display = opening ? '' : 'none';
  if (opening) {
    /** @type {HTMLSelectElement} */ (document.getElementById('fx_kind')).value = c.kind === 'tv' ? 'tv' : 'movie';
    /** @type {HTMLInputElement} */ (document.getElementById('fx_q')).value = c.title;
    /** @type {HTMLInputElement} */ (document.getElementById('fx_title')).value = c.title;
    /** @type {HTMLInputElement} */ (document.getElementById('fx_year')).value = String(c.year || '');
    /** @type {HTMLInputElement} */ (document.getElementById('fx_genres')).value = c.genres || '';
    /** @type {HTMLTextAreaElement} */ (document.getElementById('fx_overview')).value = c.overview || '';
    document.getElementById('fixres').replaceChildren();
    /** @type {HTMLInputElement} */ (document.getElementById('fx_q')).focus();
  }
}

export async function fixSearch(btn) {
  const q = /** @type {HTMLInputElement} */ (document.getElementById('fx_q')).value.trim();
  if (!q) return;
  const kind = /** @type {HTMLSelectElement} */ (document.getElementById('fx_kind')).value;
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = t('wall.busy.searching', 'Searching…');
  try {
    const j = await api('wall_search', `&q=${encodeURIComponent(q)}&kind=${kind}`);
    st.fixCands = j.candidates || [];
    const res = document.getElementById('fixres');
    if (!j.status) {
      setChildren(res, el('div', { className: 'dim w-fix-pad' },
        t('wall.fx.busy', 'The metadata provider is busy right now. Wait a moment and search again.')));
      return;
    }
    setChildren(
      res,
      st.fixCands.length
        ? st.fixCands.map((c, i) => el('div', {
            className: 'cand',
            title: t('wall.fx.use', 'Use this match'),
            on: { click: () => applyCand(i) },
          },
            c.poster_url ? el('img', { src: c.poster_url, loading: 'lazy', alt: '' }) : el('div', { className: 'cph' }),
            el('div', { className: 'ct' },
              el('b', null, c.title),
              c.year ? ` (${c.year})` : null,
              c.rating ? [' · ', el('span', { className: 'star' }, '★'), ' ', num(c.rating, 1)] : null,
              el('br'),
              el('span', { className: 'dim' },
                (c.genres || c.provider) + (c.overview ? ` - ${c.overview.slice(0, 110)}${c.overview.length > 110 ? '…' : ''}` : '')))))
        : el('div', { className: 'dim w-fix-pad' },
            t('wall.fx.nomatch', 'No matches: try another spelling or kind, or use manual entry below.')),
    );
  } catch (e) {
    toast(t('wall.searchfail', 'Search failed: {err}', { err: e.message }), true);
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

export async function applyCand(i) {
  const cand = st.fixCands[i];
  if (!cand || !st.openKey) return;
  toast(t('wall.applying', 'Applying match…'));
  const j = await apiPost('wall_fix', {
    key: st.openKey,
    kind: cand.kind,
    title: cand.title,
    year: cand.year,
    meta: {
      id: cand.id, provider: cand.provider || '', overview: cand.overview, rating: cand.rating,
      genres: cand.genres, poster_url: cand.poster_url, backdrop_url: cand.backdrop_url,
      imdb: cand.imdb || '', air_date: cand.air_date || '',
    },
  });
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.matchupdated', 'Match updated.'));
  st.wsig = '';
  await refresh();
}

export async function manualSave(refetch) {
  if (!st.openKey) return;
  const g = id => /** @type {HTMLInputElement} */ (document.getElementById(id)).value.trim();
  const body = {
    key: st.openKey,
    kind: /** @type {HTMLSelectElement} */ (document.getElementById('fx_kind')).value,
    title: g('fx_title'),
    year: parseInt(g('fx_year')) || 0,
  };
  if (refetch) body.refetch = true;
  else { body.overview = g('fx_overview'); body.genres = g('fx_genres'); }
  if (!body.title) { toast(t('wall.titlereq', 'A title is required.'), true); return; }
  const j = await apiPost('wall_fix', body);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(refetch ? t('wall.savedfetch', 'Saved: fresh metadata arrives within ~30 s.') : t('wall.saved', 'Saved.'));
  st.wsig = '';
  await refresh();
  if (refetch) setTimeout(() => { st.wsig = ''; refresh(); }, 25000);
}

export async function mergeSearch(btn) {
  const q = /** @type {HTMLInputElement} */ (document.getElementById('fx_mq')).value.trim();
  if (!q || !st.openKey) return;
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = t('wall.busy.searching', 'Searching…');
  try {
    const j = await api('wall2', `&q=${encodeURIComponent(q)}&limit=8&matched=0&all=1&sort=releases`);
    const res = document.getElementById('mergeres');
    if (j.status === false) {
      setChildren(res, el('div', { className: 'dim w-fix-pad' },
        t('wall.fx.merge.busy', 'The index is busy right now. Wait a moment and search again.')));
      return;
    }
    st.mergeCands = (j.cards || []).filter(c => c.key !== st.openKey);
    setChildren(
      res,
      st.mergeCands.length
        ? st.mergeCands.map((c, i) => el('div', {
            className: 'cand',
            title: t('wall.fx.merge.use', 'Move all releases into this card'),
            on: { click: () => applyMerge(i) },
          },
            c.poster ? el('img', { src: c.poster, loading: 'lazy', alt: '' }) : el('div', { className: 'cph' }),
            el('div', { className: 'ct' },
              el('b', null, c.title),
              c.year ? ` (${c.year})` : null,
              el('br'),
              el('span', { className: 'dim' }, `${c.kind} · ${tn('wall.lcount', c.n || 0, '{n} release', '{n} releases')}`))))
        : el('div', { className: 'dim w-fix-pad' }, t('wall.nomatch', 'No matches.')),
    );
  } catch (e) {
    toast(t('wall.searchfail', 'Search failed: {err}', { err: e.message }), true);
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

export async function applyMerge(i) {
  const c = st.mergeCands[i];
  if (!c || !st.openKey) return;
  const j = await api('wall_merge', `&value=${encodeURIComponent(st.openKey)}&value2=${encodeURIComponent(c.key)}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.merged', 'Merged: {n} releases moved.', { n: j.moved }));
  closeOvl();
  st.wsig = '';
  await wallFetch(true);
  openCard(c.key);
}

export async function artDone(j) {
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.posterupdated', 'Poster updated.'));
  st.wsig = '';
  await refresh();
  if (st.openKey) openCard(st.openKey);
}

export async function artFromUrl(btn) {
  const url = /** @type {HTMLInputElement} */ (document.getElementById('fx_art')).value.trim();
  if (!url || !st.openKey) return;
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = t('wall.busy.fetching', 'Fetching…');
  try {
    await artDone(await apiPost('wall_art', { key: st.openKey, url }));
  } catch (e) {
    toast(t('wall.failed', 'Failed: {err}', { err: e.message }), true);
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

export async function artFromFile(inp) {
  const f = inp.files[0];
  inp.value = '';
  if (!f || !st.openKey) return;
  toast(t('wall.uploading', 'Uploading…'));
  const fd = new FormData();
  fd.append('file', f, f.name || 'poster');
  try {
    const r = await fetch(`/api?mode=wall_art&key=${encodeURIComponent(st.openKey)}`, {
      method: 'POST',
      body: fd,
      headers: authHeaders(st.key, false),
    });
    await artDone(await r.json());
  } catch (e) {
    toast(t('wall.failed', 'Failed: {err}', { err: e.message }), true);
  }
}

export async function metaRefresh(btn) {
  if (!st.openKey) return;
  btn.disabled = true;
  try {
    const j = await api('wall_refresh', `&value=${encodeURIComponent(st.openKey)}`);
    if (!j.status) {
      toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
      return;
    }
    toast(t('wall.metacleared', 'Metadata cleared: fresh fetch within ~30 s.'));
    st.wsig = '';
    await refresh();
    setTimeout(() => { st.wsig = ''; refresh(); }, 25000);
  } finally {
    btn.disabled = false;
  }
}

export async function hideKey(k) {
  const j = await api('wall_hide', `&value=${encodeURIComponent(k)}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.hidden.done', 'Hidden: find it under “Hidden”.'));
  if (st.openKey === k) closeOvl();
  st.hidCount++;
  updateHidChip();
  st.wsig = '';
  wallFetch(true);
  fetchSuggest();
}

export function notInterested() {
  if (st.openKey) hideKey(st.openKey);
}

export function findTrailer() {
  const c = cardByKey(st.openKey);
  if (!c) return;
  const name = c.title || String(c.stem || '').replace(/[._]+/g, ' ').trim();
  if (!name) return;
  const q = [name, c.year || '', 'trailer'].filter(Boolean).join(' ');
  open('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), '_blank', 'noopener,noreferrer');
}

export async function askIndexers(btn) {
  const c = cardByKey(st.openKey);
  if (!c) return;
  const name = c.title || String(c.stem || '').replace(/[._]+/g, ' ').trim();
  if (!name) return;
  if (btn) btn.disabled = true;
  const j = await api(
    'indexer_search',
    `&q=${encodeURIComponent(name)}&kind=${encodeURIComponent(c.kind || '')}&title_key=${encodeURIComponent(c.key)}`,
  );
  if (btn) btn.disabled = false;
  if (!j.status) {
    toast(tErr(j.error) || t('wall.ask.none', 'No indexers configured - add one in Settings'), true);
    return;
  }
  st.extRows = j.results || [];
  st.extNotes = j.notes || [];
  st.xexp.clear();
  st.extPinned = true;
  closeOvl();
  const sc = /** @type {HTMLSelectElement} */ (document.getElementById('scope'));
  if (sc) {
    sc.value = 'idx';
    localStorage.nzbfastWallScope = 'idx';
  }
  grpCtl();
  /** @type {HTMLInputElement} */ (document.getElementById('q')).value = name;
  st.lpage = 0;
  if (st.view !== 'releases') setView('releases');
  else browseFetch();
  if (!st.extRows.length) toast(t('wall.ask.empty', 'Your indexers had nothing for this title'));
}

export async function unhideKey(k) {
  const j = await api('wall_unhide', `&value=${encodeURIComponent(k)}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  st.wsig = '';
  wallFetch(true);
  openHidden();
}

export function updateHidChip() {
  const c = document.getElementById('hidChip');
  c.style.display = '';
  c.textContent = st.hidCount > 0
    ? t('wall.hid.chip', 'Hidden ({n})', { n: st.hidCount })
    : t('wall.hid.chip0', 'Filters');
}

export async function loadHidCount() {
  try {
    const j = await api('wall_hidden');
    if (j.status !== false) st.hidCount = (j.hidden || []).length;
  } catch (_) {}
  updateHidChip();
}

export async function fetchSuggest() {
  try {
    const j = await api('wall_suggest');
    st.curSug = (j.suggestions || [])[0] || null;
    renderSuggest();
  } catch (_) {}
}

export function renderSuggest() {
  const box = document.getElementById('suggest');
  if (!st.curSug) { box.style.display = 'none'; box.replaceChildren(); return; }
  const s = st.curSug;
  const tpl = s.field === 'lang'
    ? t('wall.sug.lang', 'Hide all <b>{v}</b>-tagged releases from now on?')
    : s.field === 'word'
      ? t('wall.sug.word', 'Hide everything containing “<b>{v}</b>” from now on?')
      : s.field === 'genre'
        ? t('wall.sug.genre', 'Hide all <b>{v}</b> titles from now on?')
        : t('wall.sug.other', 'Hide all <b>{v}</b> entries from now on?');
  const safeFrag = parseRichNodes(tpl.replaceAll('{v}', '\u0000'));
  const walker = document.createTreeWalker(safeFrag, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  for (const tnNode of textNodes) {
    if (tnNode.nodeValue && tnNode.nodeValue.includes('\u0000')) {
      tnNode.nodeValue = tnNode.nodeValue.replaceAll('\u0000', String(s.value ?? ''));
    }
  }
  setChildren(
    box,
    el('div', { className: 'sgin' },
      el('div', { className: 'sgtxt' },
        safeFrag,
        el('br'),
        el('span', { className: 'dim' },
          t('wall.sug.why', 'You hid {n} matching titles: {list}', { n: s.n, list: (s.sample || []).join(' · ') }))),
      el('button', { className: 'act', on: { click: acceptSug } }, t('wall.sug.yes', 'Yes, hide them')),
      el('button', { className: 'act ghost', on: { click: dismissSug } }, t('wall.sug.no', 'No thanks'))),
  );
  box.style.display = 'block';
}

export async function acceptSug() {
  if (!st.curSug) return;
  const j = await api('wall_rule_add', `&name=${encodeURIComponent(st.curSug.field)}&value=${encodeURIComponent(st.curSug.value)}&value2=auto`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  toast(t('wall.sug.added', 'Filter added: manage it under “Hidden”.'));
  st.curSug = null;
  renderSuggest();
  st.wsig = '';
  wallFetch(true);
  fetchSuggest();
}

export async function dismissSug() {
  if (!st.curSug) return;
  const j = await api('wall_suggest_no', `&name=${encodeURIComponent(st.curSug.field)}&value=${encodeURIComponent(st.curSug.value)}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  st.curSug = null;
  renderSuggest();
  fetchSuggest();
}

export async function openHidden() {
  const seq = ++st.openSeq;
  st.openKey = null;
  const hj = await api('wall_hidden');
  const rj = await api('wall_rules');
  if (seq !== st.openSeq) return;
  if (hj.status === false || rj.status === false) {
    const bad = hj.status === false ? hj : rj;
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(bad.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  const hid = hj.hidden || [];
  const rules = rj.rules || [];
  st.hidCount = hid.length;
  updateHidChip();
  const fieldName = f => ({
    lang: t('wall.rule.lang', 'Language'),
    word: t('wall.rule.word', 'Word'),
    kind: t('wall.rule.kind', 'Category'),
    group: t('wall.rule.group', 'Group'),
    genre: t('wall.rule.genre', 'Genre'),
  }[f] || f);
  const closeTitle = t('btn.close.title', 'Close this panel');
  const delTitle = t('wall.rule.del', 'Remove this filter');

  setChildren(
    document.getElementById('sheet'),
    el('div', { className: 'hero' },
      el('div', { className: 'w-hero-sp' }),
      el('button', { className: 'x', title: closeTitle, 'aria-label': closeTitle, on: { click: closeOvl } }, '✕')),
    el('div', { className: 'w-hid-body' },
      el('h2', { id: 'sheetTitle', className: 'w-hid-h2' }, t('wall.hid.h', 'Hidden & filters')),
      el('div', { className: 'dim w-hid-sub' }, t('wall.hid.sub', 'Hide a few similar titles and the wall learns: it will suggest a filter you can accept with one click.')),
      el('h4', { className: 'w-hid-h4' }, t('wall.rule.h', 'Active filters')),
      el('div', null,
        rules.length
          ? rules.map(r => el('span', { className: 'rulechip' },
              `${fieldName(r.field)}: `,
              el('b', null, r.value),
              ' ',
              el('button', {
                title: delTitle,
                'aria-label': delTitle,
                on: { click: () => delRule(Number(r.id) || 0) },
              }, '✕')))
          : el('span', { className: 'dim u-sm' }, t('wall.rule.none', 'No filters yet.'))),
      el('div', { className: 'w-hid-row' },
        el('select', { id: 'nr_field' },
          el('option', { value: 'word' }, t('wall.rule.word', 'Word')),
          el('option', { value: 'lang' }, t('wall.rule.lang', 'Language')),
          el('option', { value: 'genre' }, t('wall.rule.genre', 'Genre')),
          el('option', { value: 'group' }, t('wall.rule.group', 'Group'))),
        el('input', {
          id: 'nr_val',
          className: 'w-hid-input',
          placeholder: t('wall.rule.ph', 'e.g. wwe, german, alt.binaries.…'),
          on: { keydown: e => { if (e.key === 'Enter') addRule(); } },
        }),
        el('button', { className: 'act', on: { click: addRule } }, t('wall.rule.add', 'Add filter'))),
      el('h4', { className: 'w-hid-h4' }, t('wall.hid.titles', 'Hidden titles')),
      hid.length
        ? hid.map(h => el('div', { className: 'hidrow' },
            h.poster ? el('img', { src: h.poster, loading: 'lazy', decoding: 'async', alt: '' }) : el('div', { className: 'hph' }),
            el('div', { className: 'ht' },
              h.title,
              ' ',
              el('span', { className: 'dim' }, `· ${h.kind} · ${tn('wall.lcount', h.n || 0, '{n} release', '{n} releases')}`)),
            el('button', { className: 'act ghost', dataset: { unhide: h.key } }, t('wall.unhide', 'Unhide'))))
        : el('div', { className: 'dim u-sm' }, t('wall.hid.none', 'Nothing hidden.'))),
  );
  sheetOpen();
}

export async function addRule() {
  const f = /** @type {HTMLSelectElement} */ (document.getElementById('nr_field')).value;
  const v = /** @type {HTMLInputElement} */ (document.getElementById('nr_val')).value.trim();
  if (!v) return;
  const j = await api('wall_rule_add', `&name=${encodeURIComponent(f)}&value=${encodeURIComponent(v)}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  st.wsig = '';
  wallFetch(true);
  openHidden();
}

export async function delRule(id) {
  const j = await api('wall_rule_del', `&value=${id}`);
  if (!j.status) {
    toast(t('wall.failed', 'Failed: {err}', { err: tErr(j.error) || t('wall.unknown', 'unknown') }), true);
    return;
  }
  st.wsig = '';
  wallFetch(true);
  openHidden();
}
