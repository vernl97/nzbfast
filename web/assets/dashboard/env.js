// Dashboard module: env (auto-modularized from web/dashboard.html)
// ---- i18n (§5 phase 1). English is the source language and lives INLINE
// in this file - element text under data-i18n attributes, and t()
// call-site defaults for JS-built strings. Non-English locales fetch a
// key→string catalogue (/i18n/<lang>.json, embedded in the binary) that
// overrides those defaults; the catalogue loader sits at the very end of
// this script. Locale resolution: this browser's saved choice → the
// daemon's default (injected at serve time, for embedded webviews) →
// navigator.language.
export const DAEMON_LOCALE=document.documentElement.dataset.locale||'';
   // serve.rs replaces this token
// The built-in indexer's master switch, and how many third-party Newznab
// accounts are configured. Both are stamped in by serve.rs (see
// ui_shell_state) rather than fetched, because they decide what the page
// SHOWS: waiting for the first API response would render the wall pill,
// the Browse card and the watchlist and then take them away again.
// A page opened straight from disk keeps the untouched token, and an
// unreplaced token must mean "on" - that is the state where nothing is
// hidden, so the fallback can never hide a working feature.
// The casts are load-bearing for tools/checkjs-gate.py and say something
// true: webasset.rs rewrites these tokens before the page goes out,
// so what is compared is a string whose value is not known here - without
// them a checker reads every one of these comparisons as impossible.
export const IDX_ON=(document.documentElement.dataset.index||'')!=='0';

export const IDX_COUNT=+(document.documentElement.dataset.indexers||0)||0;

// Spotnet spots are promoted into the release index as named wall
// cards, so while they are on the wall exists and the watchlist has
// arrivals to match - even with the header indexer off, which is the
// default install.
export const SPOT_ON=(document.documentElement.dataset.spots||'')==='1';

// This script runs after the markup but DURING parsing, so <body> and
// the nav already exist and nothing has painted yet: the class lands on
// body (what the stylesheet keys on) with no flash of the hidden UI.
// The wall pill is decided here too, for the same no-flash reason - it
// only disappears when there is no third-party indexer to search
// either. Relabelling it waits for t(); see idxNavPill().
// The watchlist survives the built-in indexer being off as long as some
// indexer account remains for it to ask.
export const WATCH_OK = IDX_ON || IDX_COUNT>0 || SPOT_ON;

export const LOCALES=['en','fr','de','it','es','nl','pt','sv','da','nb','fi','tr','ro','ru','pl','cs','uk','el','ja','he','ar','fa','hu','sk','hr','sr','bg','sl'];

// [native name, English name] for every tag in LOCALES - the single source
// for both Settings → Interface language selects, which are populated below
// (adding a locale = one line here, no hand-edited <option> lists). Labels
// render as "native - English" ("Deutsch - German") and are deliberately
// untranslated - each language must be findable in its own script whatever
// UI locale is active - so they carry no data-i18n keys.
export const LOCALE_NAMES={
  en:['English'],
  fr:['Français','French'],       de:['Deutsch','German'],
  it:['Italiano','Italian'],      es:['Español','Spanish'],
  nl:['Nederlands','Dutch'],      pt:['Português (BR)','Portuguese (BR)'],
  sv:['Svenska','Swedish'],       da:['Dansk','Danish'],
  nb:['Norsk (Bokmål)','Norwegian (Bokmål)'], fi:['Suomi','Finnish'],
  tr:['Türkçe','Turkish'],        ro:['Română','Romanian'],
  ru:['Русский','Russian'],       pl:['Polski','Polish'],
  cs:['Čeština','Czech'],         uk:['Українська','Ukrainian'],
  el:['Ελληνικά','Greek'],        ja:['日本語','Japanese'],
  he:['עברית','Hebrew'],          ar:['العربية','Arabic'],
  fa:['فارسی','Persian'],         hu:['Magyar','Hungarian'],
  sk:['Slovenčina','Slovak'],     hr:['Hrvatski','Croatian'],
  sr:['Srpski','Serbian'],        bg:['Български','Bulgarian'],
  sl:['Slovenščina','Slovenian'],
};

// §5 2b: right-to-left locales - the loader stamps dir="rtl" on <html>
// and the logical-property CSS mirrors the layout. Hebrew, Arabic and
// Persian all ship on this machinery (Arabic uses six CLDR plural forms).
export const RTL_LOCALES=['he','ar','fa'];

export const LOCALE=(()=>{
  // Norwegian reports as nb/nn/no depending on OS - all map to our Bokmål
  // catalogue. (pt-BR, en-GB… already reduce to their primary subtag.)
  const ALIAS={no:'nb',nn:'nb',sh:'sr'};
  const norm=v=>{ const p=String(v||'').toLowerCase().split(/[-_]/)[0]; return ALIAS[p]||p; };
  for(const c of [localStorage.nzbfastLocale,
                  DAEMON_LOCALE.startsWith('__')?'':DAEMON_LOCALE,
                  navigator.language])
    { const p=norm(c); if(LOCALES.includes(p)) return p; }
  return 'en';
})();
export function init_env(){

// The manual is a static page and cannot ask the daemon; it reads this to
// leave the wall out of its nav exactly when the app does.
try{ localStorage.setItem('nzbfast.wallNav', (IDX_ON||IDX_COUNT>0||SPOT_ON)?'1':'0'); }catch(_){}

if(!IDX_ON){
  document.body.classList.add('noidx');
  if(!IDX_COUNT&&!SPOT_ON){
    document.getElementById('navWall').style.display='none';
    document.body.classList.add('nowatch');
  }
}

// Same no-flash reasoning, for the mac wrapper's merged title bar. The
// wrapper window is .fullSizeContentView with a transparent title bar, so
// this page paints under the traffic lights and has to inset itself (see
// html.macapp in the stylesheet). The user-agent marker is the signal:
// macapp sets applicationNameForUserAgent, which is the one thing a
// WKWebView can say about itself that Safari does not also say.
//
// This is the SAME test as `IN_APP_WRAPPER` further down, deliberately
// spelled twice rather than shared. That one is a `const` in this script,
// so it is in its temporal dead zone up here - and up here is where this
// has to be, because a class that decides the page's top inset must land
// before the first paint or the whole page visibly jumps 34px on load.
// Same regex byte for byte, leading space and trailing slash included, so
// the two can never disagree about what counts as the wrapper.
if(/ NzbFastApp\//.test(navigator.userAgent)) document.documentElement.classList.add('macapp');
}

