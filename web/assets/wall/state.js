// Shared mutable state, constants, and pure filter/cache helpers for /wall.

const ds = (typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset) || {};

export const DAEMON_LOCALE = ds.locale || '';
export const IDX_ON = (ds.index || '') !== '0';
export const IDX_COUNT = +(ds.indexers || 0) || 0;
export const SPOT_ON = (ds.spots || '') === '1';
export const WEB_LOGIN = (ds.weblogin || '') === '1';

export const DENS = { s: 108, m: 152, l: 210 };
export const LPAGE = 50;
export const WPAGE = 60;
export const ZOOM_MIN = 84;
export const ZOOM_MAX = 320;
export const REL_PAGE = 200;
export const REL_MAX = 2000;
export const REL_CACHE_MAX = 200;
export const REL_LIMIT_MAX = 500;
export const HOV_CACHE_MAX = 300;
export const WALL_DOM_CAP = 600;
export const ERR_UNREACHABLE = 'could not reach nzbfast';

export const KINDLBL = {
  tv: ['wall.cat.tv', 'TV shows'],
  movie: ['wall.cat.movies', 'Movies'],
  music: ['wall.tab.music', 'Music'],
  book: ['wall.tab.books', 'Books'],
  software: ['wall.cat.apps', 'Apps'],
  other: ['wall.cat.other', 'Other'],
};

export const GENRES = [
  ['Action', 'Action'], ['Animation', 'Animation'], ['Comedy', 'Comedy'],
  ['Crime', 'Crime'], ['Documentary', 'Documentary'], ['Drama', 'Drama'],
  ['Family', 'Family'], ['Fantasy', 'Fantasy'], ['Horror', 'Horror'],
  ['Music', 'Music'], ['Mystery', 'Mystery'], ['Romance', 'Romance'],
  ['Sci-Fi', 'Sci'], ['Thriller', 'Thriller'], ['War', 'War'], ['Western', 'Western'],
];

export const GRP_SORT = {
  posted: 'latest', seen: 'arrived', size: 'size', name: 'title',
  files: 'releases', kind: 'latest', completeness: 'latest',
};
export const GRP_REAL = new Set(['posted', 'seen', 'size', 'name', 'files']);

export const PHONE_MQ = typeof matchMedia === 'function'
  ? matchMedia('(max-width:640px)')
  : { matches: false, addEventListener() {} };
export const FINE = typeof matchMedia === 'function'
  ? matchMedia('(hover:hover) and (pointer:fine)')
  : { matches: true };

const storage = typeof localStorage !== 'undefined' ? localStorage : {};
const sess = typeof sessionStorage !== 'undefined' ? sessionStorage : {};

let initSort = storage.nzbfastWallSort || 'latest';
if (initSort === 'year') {
  initSort = 'aired';
  try { storage.nzbfastWallSort = initSort; } catch (_) {}
}
if (initSort === 'arrived' && storage.nzbfastWallSortChosen !== '1') {
  initSort = 'latest';
  try { storage.nzbfastWallSort = 'latest'; } catch (_) {}
}

let initView, initDensity, initZoomPx;
{
  const v2 = storage.nzbfastWallView2;
  const old = storage.nzbfastWallView;
  initView = (v2 === 'wall' || v2 === 'releases') ? v2 : (old === 'list' ? 'releases' : 'wall');
  if (!IDX_ON) initView = 'releases';
  const d2 = storage.nzbfastWallDensity2;
  initDensity = DENS[d2] ? d2 : (old === 'dense' ? 's' : 'm');
  if (storage.nzbfastWallZoom2 == null) {
    try {
      storage.nzbfastWallZoom2 =
        (+(old === 'dense' ? storage.nzbfastWallZoomDense : storage.nzbfastWallZoomGrid) || '');
    } catch (_) {}
  }
  initZoomPx = +storage.nzbfastWallZoom2 || 0;
}

export const st = {
  key: storage.nzbfastKey || '',
  keyEpoch: 0,
  urlKey: '',
  keyDeclined: sess.nzbfastKeyDeclined === '1',
  keyPrompt: null,
  keyResolve: null,

  // B184: off-page sheet stubs live apart from the paging array `cards`.
  stubs: new Map(),
  cards: [],
  tab: storage.nzbfastWallCat || '',
  sortBy: initSort,
  dirFlip: storage.nzbfastWallDirFlip === 'on',
  hasTmdb: false,
  openKey: null,
  openSeq: 0,

  wtotal: 0,
  wseq: 0,
  wloading: false,
  wsig: '',
  idxGroups: -1,
  unmTotal: 0,
  idxPaused: false,
  unmBusy: false,

  matchedOnly: storage.nzbfastWallMatched !== 'off',
  catGroup: storage.nzbfastWallGroup === 'on',
  genreSel: storage.nzbfastWallGenre || '',
  resSel: '',
  decSel: '',
  grpSel: '',
  grpNames: [],
  customCats: [],
  catsSig: '',
  lastKind: null,
  resultSaid: '',
  stripSeq: 0,
  sheetSaid: '',
  dupeResolve: null,

  view: initView,
  density: initDensity,
  zoomPx: initZoomPx,
  rowArt: storage.nzbfastRowArt !== 'off',

  lpage: 0,
  ltotal: 0,
  lseq: 0,
  lrows: null,
  lfgPending: 0,
  extRows: [],
  extNotes: [],
  spotRows: [],
  extPinned: false,

  grpTitle: storage.nzbfastWallGrpTitle === 'on',
  lgroups: null,
  gexp: new Set(),
  relCache: new Map(),
  relLimit: new Map(),
  xexp: new Set(),
  lsel: new Set(),
  selSaid: 0,

  sessRows: [],
  personBack: null,
  fixCands: [],
  mergeCands: [],
  skelTimer: 0,

  hidCount: 0,
  curSug: null,
  peopleSeq: 0,

  hovPrev: storage.nzbfastWallHovPrev !== 'off',
  hovCache: new Map(),
  hovKey: null,
  hovT: null,
  hovXY: [0, 0],
  hovShown: false,

  tipMark: -1,
  freshKeys: new Set(),
  pendKeys: [],
  pendNew: 0,
  pendLatest: 0,
  freshTimer: 0,
  pillSaid: 0,
};

export function cardByKey(k) {
  return k == null ? undefined : (st.stubs.get(k) || st.cards.find(x => x.key === k));
}

export function curScope() {
  const sc = /** @type {HTMLSelectElement} */ (document.getElementById('scope'));
  return sc ? sc.value : 'mine';
}

export function dropExt() {
  st.extPinned = false;
  st.extRows = [];
  st.extNotes = [];
}

export function grpOn() {
  return st.grpTitle && curScope() === 'mine';
}

export function naturalDesc(s) {
  return s !== 'title' && s !== 'name';
}

export function curSort() {
  return st.view === 'releases'
    ? /** @type {HTMLSelectElement} */ (document.getElementById('lsort')).value
    : st.sortBy;
}

export function curDesc() {
  return naturalDesc(curSort()) !== st.dirFlip;
}

export function phoneUi() {
  return PHONE_MQ.matches;
}

export function effTile() {
  return st.zoomPx || (phoneUi() ? 102 : DENS[st.density]);
}

export function relKey(k) {
  const onlyComplete = /** @type {HTMLInputElement} */ (document.getElementById('onlyComplete'));
  return `${k}|${onlyComplete.checked ? 1 : 0}|${st.grpSel}`;
}

export function relCacheKeep(k) {
  return st.gexp.has(k.slice(0, k.indexOf('|')));
}

export function capMap(m, cap, keep) {
  if (m.size <= cap) return;
  for (const k of [...m.keys()]) {
    if (m.size <= cap) break;
    if (keep && keep(k)) continue;
    m.delete(k);
  }
}

export const WALL_FILTERS = [
  {
    n: 'q', set: true, view: true, on: () => {
      const q = /** @type {HTMLInputElement} */ (document.getElementById('q'));
      return !!(q && q.value.trim());
    },
  },
  { n: 'tab', set: true, view: false, on: () => !!st.tab },
  { n: 'genreSel', set: true, view: true, on: () => !!st.genreSel },
  { n: 'resSel', set: true, view: true, on: () => !!st.resSel },
  { n: 'decSel', set: true, view: true, on: () => !!st.decSel },
  { n: 'grpSel', set: true, view: true, on: () => !!st.grpSel },
  { n: 'sortBy', set: false, view: true, on: () => st.sortBy !== 'latest' },
  { n: 'view', set: false, view: true, on: () => st.view === 'releases' },
  { n: 'catGroup', set: false, view: true, on: () => st.catGroup },
];

export const narrowsResults = () => WALL_FILTERS.some(f => f.set && f.on());
export const narrowsView = () => WALL_FILTERS.some(f => f.view && f.on());

export const REDUCED = (() => {
  if (typeof document === 'undefined') return false;
  const m = document.documentElement.dataset.motion;
  if (m === 'none') return true;
  if (m === 'full') return false;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
})();
