// Dashboard module: core (auto-modularized from web/dashboard.html)
import { authHeaders, csrfToken, sessionLapsed } from '../shared/auth.js';
import { mountMarkup, renderSafeHtml, setChildren, svgIcon } from '../shared/dom.js';
import { notePauseCost, pauseCostGB, pauseCostOf } from './queue-actions.js';
import { _set_busyShown, _set_liveRetryAt, tick } from './charts.js';
import { LOCALE, LOCALES, LOCALE_NAMES, RTL_LOCALES } from './env.js';
import { toast } from './upload.js';
import { startGlide } from './layout.js';
import { askText, modalClose, modalOpen } from './modals.js';
import { unforceJobs } from './queue.js';
import { _set_chartFrac, _set_shownSpeed, drawAllCharts, renderSpeedNumber, shownSpeed, targetSpeed } from './servers.js';
import { buildSetRail, escA, initSetShell, loadSettings, setCards, setGoCard } from './settings.js';
export function actArgs(...args){ return esc(JSON.stringify(args)); }


// ---- Movement (Appearance -> Movement, GH #87). ONE live answer to "is
// motion off right now?", mirroring the CSS cascade in ui-tokens.html
// exactly: an explicit None wins, an explicit Full deliberately opts back
// in over the OS preference, and with neither chosen the OS preference
// decides. Two copies of that cascade would be two settings.
//
// It has to be LIVE, and it was a load-time constant down beside the chart
// loop. The branch that starts the requestAnimationFrame glide was
// therefore taken once at script init, so choosing Movement -> None in
// Settings killed the CSS transitions instantly and left the headline
// speed number still tweening to every new value for the life of the page
// - which is the motion GH #87 was reported against ("the download speed
// indicator spinning to the next value"), and why the setting read as
// doing nothing at all. Refreshed from setLook and from the media query's
// own change event, so both halves land without a reload.
export function motionState(){
  const m = document.documentElement.dataset.motion;
  if(m==='none') return true;
  if(m==='full') return false;
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export let MOTION_OFF = motionState();

// Everything on this page that moves reads MOTION_OFF - the rAF glide and
// the speed tween, the queue drag slides, the provider FLIP reorder and
// every smooth scroll. Before GH #87 they were split three ways: some read
// the stale load-time flag, some read the media query directly (so the
// in-app setting never reached them at all), and two hard-coded
// behavior:'smooth' and honoured neither.
export function applyMotion(){
  const was = MOTION_OFF;
  MOTION_OFF = motionState();
  if(MOTION_OFF===was) return;
  if(MOTION_OFF){
    // Land what is mid-flight on its final value rather than freezing a
    // chart part way through a glide or the number short of the truth.
    _set_chartFrac(0);
    if(shownSpeed!==targetSpeed){ _set_shownSpeed(targetSpeed); renderSpeedNumber(); }
    drawAllCharts(0);
  } else startGlide();
}

export const IS_RTL=RTL_LOCALES.includes(LOCALE);

// Locale-aware manual: English lives at /manual, translations at /manual/<lang>.
export const MANUAL_BASE = LOCALE==='en' ? '/manual' : '/manual/'+LOCALE;

export function manualUrl(a){ return MANUAL_BASE + (a?'#'+a:''); }

export let I18N={};

export function _set_I18N(__v){ return (I18N = __v); }

                          // active catalogue ({} = English)
// t(key, englishDefault, params) - {name} tokens are substituted.
export function t(k,en,p){
  let s=I18N[k]??en;
  if(p) for(const [a,b] of Object.entries(p)) s=s.split('{'+a+'}').join(b);
  return s;
}

// Plural selection via CLDR categories (Intl.PluralRules). English yields
// one|other; the Slavic locales (ru/pl/cs/uk/sk/hr/sr) yield one|few|many;
// Slovenian adds a dual, one|two|few|many. The lookup is category-generic -
// a catalogue supplies whatever categories its grammar needs (.one/.two/
// .few/.many) - and ".many" is the general plural bucket, so any category
// with no stored key (Latin 'other', Czech 'other' at 0/5+, a fractional
// 'other') falls back to .many. The English defaults distinguish only one
// vs many, so the call sites keep their (base,n,one,many) signature.
export const _pr=new Intl.PluralRules(LOCALE);

export function tn(base,n,enOne,enMany,extra){
  const cat=_pr.select(n);                        // one | few | many | other
  const suf=I18N[base+'.'+cat]!=null?cat:'many';  // unmatched category → .many
  return t(base+'.'+suf, cat==='one'?enOne:enMany, {n, ...(extra||{})});
}

// The daemon's error/status strings are an API CONTRACT - SAB-compatible
// clients (and this page's own `=== 'API Key Incorrect'` check) match on
// the English text, so the wire stays English and translation happens
// here, at the display edge. Unknown strings pass through untranslated.
export function tErr(m){ return m==null?m:(I18N['err.'+m]??m); }

export function tStatus(s){ return s==null?s:(I18N['status.'+s]??s); }

// The post-network tail. There is no download state for any of this - the
// bytes are all in and the daemon reports the pipeline's own phase as the
// row's status instead - so these rows are neither downloading (nothing
// of theirs is on the wire) nor queued (they are long past being
// reordered, paused or prioritised). They are working, and every part of
// this page that used to divide the world into those two had them on the
// wrong side of the line.
export const TAIL_STATUS=['Verifying','Repairing','Extracting','Moving'];

export function isTail(s){ return TAIL_STATUS.includes(s&&s.status); }

// Locale-aware decimal formatting (comma locales) - grouping off so
// English output is byte-identical to the old toFixed and fixed-width
// readouts never gain separators. Formatters are cached: this runs in
// the rAF chart loop.
export const _nf={};

export function num(v,d){
  (_nf[d]??=new Intl.NumberFormat(LOCALE,{minimumFractionDigits:d,
    maximumFractionDigits:d,useGrouping:false}));
  return _nf[d].format(v);
}

// Swap the static English markup to the loaded catalogue. Mixed-content
// elements (the card h3s) translate only their FIRST text node, so
// cardLabel() - which reads that node for the Hidden bar - always sees
// the translated title, and inner spans/buttons keep their own keys.
// Phone row labels live in CSS ::before (no element to carry data-i18n);
// hand them over as custom properties, so they follow the locale.
export function setRowLabelVars(){
  const st=document.documentElement.style;
  // Literal t() calls, not a loop over keys: extract.js scrapes call sites.
  const L={size:t('queue.lbl.size','size'),left:t('queue.lbl.left','left'),
    eta:t('queue.lbl.eta','eta'),files:t('idx.lbl.files','files')};
  for(const k in L) st.setProperty('--lbl-'+k, JSON.stringify(L[k]+' '));
}

export function applyI18n(){
  setRowLabelVars();
  document.querySelectorAll('[data-i18n]').forEach(/** @param {HTMLElement} el */ el=>{
    const tr=I18N[el.dataset.i18n]; if(tr==null) return;
    const n=el.firstChild;
    if(n && n.nodeType===3 && el.children.length)
      n.nodeValue=n.nodeValue.replace(/\S(?:[\s\S]*\S)?/, tr);
    else el.textContent=tr;
  });
  // Rich-text keys (inline <b>/<a> markup travels WITH the translation;
  // catalogues ship inside the binary, so this HTML is trusted).
  document.querySelectorAll('[data-i18n-html]').forEach(/** @param {HTMLElement} el */ el=>{
    const tr=I18N[el.dataset.i18nHtml]; if(tr!=null) renderSafeHtml(el, tr);
  });
  // A STATIC aria-label with no visible twin and no tooltip to hang a
  // `data-i18n-title` on: a landmark's name, a dialog's name. Those were
  // announced in English on every locale, because the title pass below
  // only restamps an aria-label that is already beside a title, and
  // `extract.js` has no aria scrape at all. The key names an EXISTING
  // string - this attribute adds no reference entry and no translation
  // work, which is why it is a separate pass and not a new key.
  document.querySelectorAll('[data-i18n-aria]').forEach(/** @param {HTMLElement} el */ el=>{
    const tr=I18N[el.dataset.i18nAria]; if(tr!=null) el.setAttribute('aria-label',tr);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(/** @param {HTMLElement} el */ el=>{
    const tr=I18N[el.dataset.i18nTitle]; if(tr==null) return;
    el.title=tr;
    // Icon-only controls carry the same sentence as their accessible
    // name; keep the two in step so a screen reader doesn't keep reading
    // the English one after a locale switch.
    if(el.hasAttribute('aria-label')) el.setAttribute('aria-label',tr);
  });
  // The busy chips are JS-built, so the data-i18n pass above cannot
  // reach them: drop the memo and let the next poll repaint them in
  // the new language.
  _set_busyShown('\0');
  document.querySelectorAll('[data-i18n-placeholder]').forEach(/** @param {HTMLInputElement} el */ el=>{
    const tr=I18N[el.dataset.i18nPlaceholder]; if(tr!=null) el.placeholder=tr;
    // Same rule as the titles above. A placeholder is not a name - it is
    // gone the moment you type - so the few fields with no visible label
    // carry an aria-label saying the same thing, and it has to follow the
    // locale like everything else.
    if(tr!=null && el.hasAttribute('aria-label')) el.setAttribute('aria-label',tr);
  });
  // Strips built in JS carry no data-i18n attributes, so nothing above
  // reaches them. They are drawn from a poll that starts BEFORE the
  // catalogue finishes loading, so without this they keep the English
  // they were first drawn in - on every non-English dashboard, for the
  // whole session. Clearing the cached state makes the next poll redraw.
  if(typeof openBarShown!=='undefined' && openBarShown!==null && !openBarLatched){
    const was=openBarShown; openBarShown=null; openApiNotice(was);
  }
  stripKbdHint();   // the catalogue just restored the "( / )" hint
  labelRows();      // re-derive control names in the new language
  // The settings rail is built from JS strings, not data-i18n markup, so
  // the sweep above cannot reach it. Re-render it if the shell exists.
  const setShell=/** @type {(() => void) & {done?: boolean}} */ (initSetShell);
  if(typeof initSetShell!=='undefined' && setShell.done){
    buildSetRail();
    setCards().forEach(c=>{
      const b=/** @type {(HTMLElement & {_label?: () => void}) | null} */ (c.querySelector('.setmore'));
      if(b && typeof b._label==='function') b._label();
    });
  }
}

// Programmatic names for the settings-style rows (TODO §129 phase 0d).
// Every row is "<label>Name<span class=hint>…</span></label><control>",
// but the label was never wired to its control - no for=, no wrapping -
// so a screen reader announced ~150 settings as unnamed edit fields.
// One walk names them all, current and future rows alike, from the
// label's own leading text (not the hint - a name is a name, not a
// paragraph). Runs at boot and again after every locale switch so the
// names follow the language. Controls that already carry an explicit
// name (aria-label, or a wrapping <label> like the group-browser
// checkboxes) are left alone.
export function labelRows(){
  document.querySelectorAll('.row').forEach(row=>{
    const lab=row.querySelector('label'); if(!lab || lab.querySelector('input,select,textarea')) return;
    const n=lab.firstChild;
    const name=((n && n.nodeType===3) ? n.nodeValue : lab.textContent).trim();
    if(!name) return;
    row.querySelectorAll('input,select,textarea').forEach(/** @param {HTMLInputElement} el */ el=>{
      if(el.type==='hidden' || el.closest('label')) return;
      if(el.hasAttribute('aria-labelledby')) return;
      // Overwrite only names WE stamped (data-lr): a hand-written
      // aria-label is someone's deliberate choice and stays.
      if(el.hasAttribute('aria-label') && !el.dataset.lr) return;
      el.dataset.lr='1';
      el.setAttribute('aria-label', name);
    });
  });
}

// The "/" shortcut had no visible affordance at all - the wall says so in
// its own search placeholder, and this is the same pattern: name the key
// in the placeholder, and drop it on a touch device, where there is no
// keyboard to press it on and the hint is just noise.
export function phq(s){ return matchMedia('(pointer:coarse)').matches ? s.replace(/\s*\( \/ \)\s*$/,'') : s; }

export function stripKbdHint(){
  const q=/** @type {HTMLInputElement|null} */ (document.getElementById('q'));
  if(!q) return;
  q.placeholder=phq(q.placeholder);
  // ...and the accessible name follows it, always without the hint: a
  // screen reader announcing "open paren slash close paren" is noise,
  // and the key it names is not one AT users reach the field with.
  q.setAttribute('aria-label', q.placeholder.replace(/\s*\( \/ \)\s*$/,''));
}

// Contextual help: drop a quiet ? on each card header (and each settings
// section) that deep-links into the embedded manual (/manual) at the
// matching anchor. The manual ships inside the binary, so this is a local,
// version-matched, offline-safe help - no round-trip to GitHub Pages.
// Runs once at boot; data-i18n-title lets the tooltip localise like the rest.
// The one line of "how do I drive this card" that hangs off a card's ?
// link. Kept in its own function because these compose a tooltip out of
// TWO strings, which leaves no `data-i18n-title` for applyI18n to
// follow: the catalogue arrives after injectHelp has already run, so
// each one has to be rebuilt afterwards. Restamping them by hand meant
// History was left announcing English on all 27 translated locales
// while Queue was fine (review sweep 7, L4). Both sides now read the
// same map, so a third card cannot be half-wired.
export function helpHints(){
  return {
    queueCard:t('queue.hint','click a row for detail · drag to reorder; Force/High still download first'),
    histCard:t('hist.hint','click a row for detail · ⋯ opens the rest · double-click plays, right-click opens the same menu'),
  };
}

export function injectHelp(){
  const HELP={
    // dashboard cards → manual anchor
    heroCard:'dashboard', rescard:'dash-resources', pipecard:'dash-pipeline',
    provcard:'dash-providers', queueCard:'dash-queue', browseCard:'dash-browse',
    watchCard:'automation', histCard:'dash-history', usageCard:'dash-usage', qualCard:'dash-usage',
    logCard:'performance', benchCard:'perf-benchmark', ladderCard:'perf-tuning',
    divCard:'perf-diversity',
    // settings sections, keyed by their h3's data-i18n title key
    'set.srv.title':'servers', 'set.speed.title':'settings',
    'set.perf.title':'settings', 'set.disk.title':'settings',
    'set.watchdir.title':'settings', 'set.smart.title':'auto-smart',
    'set.rss.title':'auto-rss', 'set.idx.title':'settings',
    'set.db.title':'settings',
    'set.lib.title':'settings', 'set.remote.title':'remotes',
    'set.ui.title':'settings', 'set.snd.title':'settings',
    // TODO 19 follow-up: the manual grew a Security chapter (#security)
    // on 20 Sep 2026, and the card's own HTTPS hint already promises it.
    'set.sec.title':'security',
  };
  const title=t('hlp.title','Open the manual for this section');
  // Card hints: the one line of "how do I drive this card" that used to
  // sit in the header full-time (queue) or on every ROW (history, where
  // §186d found the browser drawing it over the hover card's own data).
  // Here it is one hover away, on demand, on a header that has nothing
  // under it to cover - and a screen reader announces it ONCE for the
  // card rather than once per download.
  const HINT=helpHints();
  for(const [k,anchor] of Object.entries(HELP)){
    let h3;
    if(k.includes('.')) h3=document.querySelector(`#settingsview h3[data-i18n="${k}"]`);
    else { const c=document.getElementById(k); h3=c&&c.querySelector('h3'); }
    if(!h3 || h3.querySelector('.hlp')) continue;
    const a=document.createElement('a');
    // Real locale-aware href (so ⌘/ctrl-click still opens a proper tab);
    // a plain click opens the in-page drawer instead.
    a.className='hlp'; a.href=manualUrl(anchor); a.rel='noopener';
    a.textContent='?'; a.title=title; a.setAttribute('aria-label',title);
    if(HINT[k]){
      a.title=HINT[k]+'\n'+title;
      a.setAttribute('aria-label',a.title);
    } else a.dataset.i18nTitle='hlp.title';
    a.onclick=e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.button) return;
      e.preventDefault(); openHelp(anchor); };
    if(k==='histCard'){
      // History's tools (Clear completed / failed) come and go; keep the ?
      // pinned at the card's right edge like every other card by floating
      // it straight in the h3, ahead of the tools in DOM order.
      const tools=h3.querySelector('.h3tools');
      h3.insertBefore(a,tools||null);
    } else (h3.querySelector('.h3tools,.qstats')||h3).appendChild(a);
  }
  injectCardLinks();
  // The header 📖 pill opens the drawer at the manual's top, too.
  const man=/** @type {HTMLAnchorElement|null} */ (document.querySelector('header a[href="/manual"], header a[data-manual]'));
  if(man){ man.setAttribute('data-manual','1'); man.href=manualUrl(''); man.removeAttribute('target');
    man.onclick=e=>{ if(e.metaKey||e.ctrlKey||e.shiftKey||e.button) return;
      e.preventDefault(); openHelp(''); }; }
}

// Every settings card already HAS a deep link - #settings/<sk>, which
// setGoCard has routed since the manual's help links needed it - and no
// way to get hold of one. The manual can link a section; a user telling
// someone else where a setting lives could only say "scroll". A quiet 🔗
// beside the ? copies the card's own URL.
export function injectCardLinks(){
  const title=t('set.cardlink.title','Copy a link straight to this section');
  for(const c of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#settingsview .card.set[data-sk]'))){
    const h3=c.querySelector('h3');
    if(!h3 || h3.querySelector('.cardlink')) continue;
    const b=document.createElement('button');
    b.type='button'; b.className='hlp cardlink'; setChildren(b, svgIcon('i-link'));
    b.title=title; b.setAttribute('aria-label',title);
    b.dataset.i18nTitle='set.cardlink.title';
    b.onclick=()=>copyCardLink(c.dataset.sk);
    (h3.querySelector('.h3tools')||h3).appendChild(b);
  }
}

export async function copyCardLink(sk){
  const url=location.origin+location.pathname+'#settings/'+sk;
  try{ await navigator.clipboard.writeText(url); toast(t('set.cardlink.copied','Link to this section copied.')); }
  catch(e){
    // No clipboard permission (or an insecure origin): at least put the
    // link in the address bar so it can be copied from there by hand.
    setGoCard(sk);
    toast(t('set.cardlink.manual','Could not reach the clipboard - the link is in the address bar now.'), true);
  }
}

// ── Chip C: in-page manual drawer ──────────────────────────────────────
// Slides in from the right with the manual in a same-origin iframe, scrolled
// to the requested anchor. On a narrow screen it just opens a tab instead -
// a full-height drawer would swallow the viewport. Esc / backdrop / ✕ close.
export function openHelp(anchor){
  if(matchMedia('(max-width:640px)').matches){
    window.open(manualUrl(anchor),'_blank','noopener'); return; }
  const d=document.getElementById('helpDrawer'), f=/** @type {HTMLIFrameElement|null} */ (document.getElementById('hdFrame'));
  const url=manualUrl(anchor);
  /** @type {HTMLAnchorElement} */ (document.getElementById('hdFull')).href=url;
  // Same page, new anchor: nudge the hash so it re-scrolls (src assignment
  // alone won't reload when only the fragment differs). Check the live
  // iframe location pathname rather than the attribute, so if the frame
  // ever navigated away from /manual, re-opening reloads the manual.
  let same=false;
  try{ same = !!(f.contentWindow && f.contentWindow.location.pathname === url.split('#')[0]); }catch(_){}
  if(same){
    f.contentWindow.location.hash = anchor||'';
  } else {
    try{
      if(f.contentWindow && f.contentWindow.location) f.contentWindow.location.replace(url);
      else f.src=url;
    }catch(_){ f.src=url; }
  }
  d.classList.add('open'); d.setAttribute('aria-hidden','false');
  document.addEventListener('keydown',helpEsc);
  modalOpen(d.querySelector('.hd-panel'));
}

export function closeHelp(){
  const d=document.getElementById('helpDrawer');
  d.classList.remove('open'); d.setAttribute('aria-hidden','true');
  document.removeEventListener('keydown',helpEsc);
  modalClose(d.querySelector('.hd-panel'));
}

export function helpEsc(e){ if(e.key==='Escape') closeHelp(); }

// Identity palette (providers, servers): --id*, not --p*. The chart set
// doubles as ok/warn/bad, and PC used to hand the error red to whichever
// provider happened to be fourth in the list.
//
// Read once here and never rebound: charts.js, queue.js and modals.js
// imported THIS array and index it, so a theme, accent or palette change
// has to move the colours inside it (refreshPalette), not replace it.
function paletteNow(){
  const vars=['--id0','--id1','--id2','--id3','--id4','--id5'];
  // The Node unit tests lift these functions into a sandbox with no DOM.
  if(typeof document==='undefined'||!document||typeof getComputedStyle!=='function')
    return vars.map(()=> '');
  const root=document.documentElement;
  if(!root) return vars.map(()=> '');
  const cs=getComputedStyle(root);
  return vars.map(v=>cs.getPropertyValue(v).trim());
}

export const PC = paletteNow();

// Re-read the identity tokens after a theme, accent or palette change, so
// an idle dashboard's charts do not keep the previous colours (the rAF
// loop only covers them while a download is running). In place on
// purpose - see PC above.
export function refreshPalette(){
  PC.splice(0, PC.length, ...paletteNow());
  // Every css() token is a property lookup that this repaint invalidates.
  // Guarded like the name check in css(): the Node unit tests lift this
  // function into a sandbox that has no _cssCache/clearCssCache in scope.
  if(typeof clearCssCache==='function') clearCssCache();
}

// TODO 19 (public request #4): the dashboard session's CSRF token, read
// from the readable companion cookie the daemon sets beside the HttpOnly
// session. Its presence is also how this page knows a session EXISTS -
// the session cookie itself is HttpOnly and deliberately invisible here.
//
// Read per call rather than latched: a sign-out in another tab, or an
// expiry, clears the cookie, and a page holding a stale token would keep
// sending it instead of falling back to the key.
//
// The name carries the daemon's PORT, because cookies are scoped by host
// and path and NOT by port: two daemons on one hostname each set their
// own `nzbfast_csrf_<port>` at Path=/, and this browser sends both to
// both. So the page reads ONLY the one name the daemon that served it
// stamped in (webasset.rs, `ShellKey::csrf_cookie`, from the same
// `d.port` its own session lookup uses). It used to take the FIRST
// cookie matching the prefix, which could be the OTHER daemon's: the
// page then sent a token this daemon never issued, and because a token
// suppresses the key in authHeaders below, every call was refused even
// with a valid key in hand. Not derived from `location.port` either -
// behind a reverse proxy that is the proxy's port, not the daemon's. A
// page served without the stamp (opened from disk) finds no valid name
// and falls back to the key. web/csrf_cookie_test.js pins all of this.
// CSRF token and auth headers imported from ../shared/auth.js
export let key = localStorage.nzbfastKey || '';

export function _set_key(__v){ return (key = __v); }


// Every adoption of a different key goes through here, and every one of
// them bumps the epoch. A 403 is only ever news about the key the
// request CARRIED: if the page has moved on since it went out, the
// refusal says nothing about the key the page holds now, and asking the
// user for one would be asking about a credential that no longer exists.
// api() compares the epoch it sent under against this one for exactly
// that reason.
export let keyEpoch = 0;

// TODO 19: with a session in force the key is NOT written to
// localStorage. That is the leak this item is about - a credential
// sitting in browser storage on a machine that is now reachable from the
// internet - and once a login form exists the page has no need of one:
// the cookie authenticates every call. A key stored BEFORE the login was
// set up is left alone rather than deleted, because deleting it would
// strand a user who then turns the login off again.
export function adoptKey(v){
  key = v;
  if(!csrfToken()) localStorage.nzbfastKey = v;
  keyEpoch++;
}

// A rotation THIS page is performing (Create new, or typing your own key
// into Settings). Between the request going out and its answer being
// adopted, the daemon's key and this page's key genuinely disagree, so
// every poll already in flight comes back refused - the 1 Hz loop
// guarantees at least one. Those refusals must wait for the mint rather
// than open the key modal: this is the window the "keeps asking for a
// key and nothing stops it" report came from, and the key it asked for
// did not exist when the request was sent. Held as a promise so the
// waiters resume the moment the new key is adopted.
export let keyRotating = null, keyRotateDone = null;

export function keyRotateStart(){ if(!keyRotating) keyRotating = new Promise(r => { keyRotateDone = r; }); }

export function keyRotateEnd(){ const r = keyRotateDone; keyRotating = null; keyRotateDone = null; if(r) r(); }

// First run: the daemon mints an API key and the launcher opens this page
// with ?apikey=<it>, so a double-click user isn't met by a prompt for a
// credential they have never seen (it was printed to a log the .app and
// installer users never look at). Adopt it, then strip it from the URL so
// it doesn't sit in history or travel in a copied link.
// The launcher's copy can also be STALE: it caches the key it minted at
// first run and never re-reads, so a "Create new" pressed since then has
// rotated the daemon away from it - and unconditional adoption meant
// every app launch clobbered a working stored key with the stale one and
// locked the page out. A URL key therefore never displaces a stored key
// up front: it is kept aside, and api() adopts it only after the stored
// key is actually refused.
export let urlKey = '';

export function _set_urlKey(__v){ return (urlKey = __v); }



// ---- "this is also a web page" ----------------------------------------
// The mac app is a WKWebView over this exact page. That is a good deal
// for the person who wants an icon in the Dock, and it silently takes
// away the three things a browser was giving them - a URL, a bookmark,
// and a tab that outlives the window - without ever saying that they are
// still available. So say it, once.
//
// ONLY inside the wrapper. In a browser the reader is already where this
// strip would send them, and a notice telling you to do what you are
// doing is furniture on the first read. The wrapper identifies itself
// with an `NzbFastApp/<version>` suffix on the User-Agent, appended by
// `applicationNameForUserAgent` in DashboardWindow.swift; the token is
// matched with its leading space and trailing slash so it cannot be hit
// by a UA that merely contains the word.
//
// Dismissal is per browser profile and permanent (localStorage, not
// sessionStorage): this is an offer, and an offer repeated at someone
// every launch has become a nag by the third one. Nothing is lost by
// dismissing it - the address has a permanent row in Settings > Remote
// access, and View > Open in Browser (Cmd-B) is always in the menu bar.
export const IN_APP_WRAPPER = / NzbFastApp\//.test(navigator.userAgent);

export function dismissAppNotice(){
  try{ localStorage.nzbfastAppNoticeSeen = '1'; }catch(_){}
  const el = document.getElementById('appnotice');
  if(el) el.classList.remove('on');
}

// The one sanctioned key-in-a-URL: a launch key, which the page it lands
// on adopts and then scrubs out of the address bar with replaceState
// (§61d). Without it the browser meets a prompt for a credential it has
// never seen, which is the whole reason the launcher hands one over on
// first run. Omitted on a keyless install, where there is nothing to
// hand over.
//
// Built at CLICK time as well as at show time. `key` can still change
// after this runs - a stored key that turns out to be refused is
// replaced by the one that arrived in our own URL - and the href a
// browser follows is whatever it holds at the moment of the click.
//
// TODO 19: and omitted with a login form in force, where it is not
// sanctioned at all - the browser it opens will be met by the form and
// will authenticate with a cookie, so the key in that URL would buy
// nothing and travel for no reason.
export function appOpenHref(a){
  a.href = location.origin + '/'
    + ((key && !csrfToken()) ? '?apikey=' + encodeURIComponent(key) : '');
  return true;
}


// ...and the same first run when the daemon opened the browser ITSELF.
// There the URL is a child process's argv, which on Linux is a
// world-readable /proc/<pid>/cmdline, so what arrives is not the key but
// a one-time handoff token that only this origin can trade for it (see
// open_dashboard). Strip it first, exactly as above - it is single-use,
// but a spent token in the address bar is still noise in a copied link.
//
// The trade is a round trip, and the page's opening burst is a dozen
// requests. Without a hold every one of them goes out keyless, is
// refused, and is retried: a dozen entries in the daemon's auth-failure
// log and a dozen red lines in the console, on the one run a first-time
// user is most likely to be looking at both. So api() waits on this
// promise BEFORE it sends, and keyRotating - the "a key is on its way,
// wait for it rather than asking" promise refusals already honour - is
// the belt for anything that got out anyway. A failed or refused trade
// just resolves both, and the key modal is next, which is the behaviour
// of a page that was handed nothing at all.
export let keyHandoff = null;

export let nzbkeyMem = '';

export function _set_nzbkeyMem(__v){ return (nzbkeyMem = __v); }

                   // NZB key typed this session (never persisted) - authorizes the first apikey bootstrap
export let paused = false;

export function _set_paused(__v){ return (paused = __v); }


export const PERIOD = 1;
                     // poll/sample period, seconds
export const N = 180;
                        // minimum VISIBLE samples (~3 min)
// Ring buffers hold up to an hour; how much is DRAWN scales with the
// canvas width at a fixed px-per-sample density (the density the old
// fixed-180 look had at a ~1200px window). A wider window therefore
// shows a longer time period instead of stretching the same 3 minutes.
export const NMAX = 3600, PXS = 1200/(N-1);

export function visN(w){ return Math.max(N, Math.min(NMAX, Math.floor(w/PXS)+1)); }

// Fixed 60-second scrolling window (`FIT_MIN`): charts fill across the
// first minute and then immediately scroll older samples off the left
// edge instead of zooming out over several minutes. Every chart and
// every hover mapping uses this one function, so a tooltip lands on the
// sample drawn under the cursor.
export const FIT_MIN = 60;

export function visFit(w, n, frac=0){ return FIT_MIN; }

export const speedHist = [];
                 // MB/s aggregate
// The idle-server early start's OWN rate (MB/s), pushed in lockstep with
// speedHist so one index means one moment in both. A second pipeline is
// running whenever this is non-zero, and until it was drawn its work was
// invisible: on the live daemon on 29 Aug 2026 the early start pulled
// 29.5 GB in 9.4 minutes at up to 68.8 MB/s while the chart showed only
// the active job crawling, so the fastest thing on the line read as a
// stalled queue. Kept SEPARATE from speedHist rather than added into it:
// `kbpersec` is the rate every SAB client reads for the job it asked
// about, and folding a second job's bytes into it would move that number
// for everyone.
export const pfHist = [];

// §125: the link's learned peak (MB/s) - the throughput chart's 100%
// anchor, served on the queue poll. 0 until the daemon knows one; the
// chart then falls back to scale-to-window. src is "measured" (best
// sustained rate observed) or "line" (the Settings line speed, seeding
// until measurement settles it).
export let linkPeak = 0, linkPeakSrc = '', lineHint = false;

export function _set_linkPeak(__v){ return (linkPeak = __v); }


export function _set_linkPeakSrc(__v){ return (linkPeakSrc = __v); }


export function _set_lineHint(__v){ return (lineHint = __v); }


// Wall-clock ms per throughput sample, kept in lockstep with speedHist.
// The chart's x axis is an INDEX, and pool events arrive stamped with a
// moment, so without this there is no way to put a marker where the dip
// is - the two live in different coordinate systems. Pushed by the same
// call that pushes the sample, or they drift apart silently.
export const sampleT = [];

// Pool events (reconnect / cap / blocked), newest first, straight from
// the daemon's ring. Keyed on their moment so re-polling the same event
// - which happens on every tick, since the ring holds minutes - does not
// draw it twice.
export let poolEvents = [];

export function _set_poolEvents(__v){ return (poolEvents = __v); }


export let lastServerBytes = {}, lastT = 0;

export function _set_lastT(__v){ return (lastT = __v); }

  // for per-provider rate derivation
export const provHist = {};
                  // row key -> [MB/s samples]
export let rowOrder = [];
                    // color identity: first-seen order, never resorted
// A HOSTNAME IS NOT A ROW IDENTITY, and every structure above is keyed
// by what this returns because of it. Two accounts on the same provider
// are two configured servers, two fleet rows and two independent byte
// counters, and the engine has minted a per-row key for exactly that
// reason since the fleet build was written - `row_keys` in
// crates/nzbkit/src/pool/livestats.rs, whose header carries the whole
// argument, including why the ordinal is counted WITHIN a host (a bare
// list index is a different number in the two places that mint it the
// moment any server is switched off). That key is deliberately kept out
// of every API body, so the rule is re-derived here from the payload's
// own order, which IS the fleet order it was minted from.
//
// Keyed by host, one bucket held two rows' counters: `lastServerBytes`
// was overwritten by the first row, so the second row's delta came out
// negative and clamped to 0, and the one shared history took two pushes
// a tick - [rate, 0, rate, 0, ...]. That is a sawtooth, drawn TWICE
// because rowOrder held the host twice (in two different colours, one
// stacked on the other), over a series growing at double every other
// series' rate - which, since drawStacked right-aligns by INDEX and
// takes its length from the longest, left the whole visible window
// holding that one duplicated trace and everybody else at zero. So a
// nine-backbone fleet pulling 448 MB/s drew as a bare sawtooth with no
// floor under it, and both rows printed the same rate. Reported 5 Sep
// 2026 off a fleet with vipernews.com configured twice.
export function rowKeys(servers){
  const seen={};
  return (servers||[]).map(sv=>{
    const n=seen[sv.host]||0; seen[sv.host]=n+1;
    // Ordinal FIRST, one '#', then the host verbatim - the engine's
    // encoding, and injective for the same reason its header gives: a
    // host may itself contain a '#', and spelled the other way round
    // two keys could collide.
    return n+'#'+sv.host;
  });
}

export const rowHost=k=>k.slice(k.indexOf('#')+1);

// Provider DISPLAY order: re-sorted by performance every provSortSecs
// seconds (browser-local setting; 0 = keep server order), FLIP-animated.
export let provOrder = [], lastProvSort = 0;

export function _set_provOrder(__v){ return (provOrder = __v); }


export function _set_lastProvSort(__v){ return (lastProvSort = __v); }


export function provSortSecs(){
  const v = parseInt(localStorage.provSortSecs, 10);
  return Number.isFinite(v) && v >= 0 ? v : 10;
}

// Queue UI state: last poll payloads (the detail drawer re-renders from
// them each tick), which row's drawer is open, the row mid-drag, and the
// per-job server-bytes baseline (stats bytes are session-cumulative; the
// delta since the job went active is its contribution).
export let lastQ=null, lastStats=null, lastMbps=0;

export function _set_lastQ(__v){ return (lastQ = __v); }


export function _set_lastStats(__v){ return (lastStats = __v); }


export function _set_lastMbps(__v){ return (lastMbps = __v); }


// dragEndAt starts at -Infinity, not 0: performance.now() counts from page
// load too, so a 0 here made the ghost-click guard swallow every row click
// in the page's first 350 ms, before any drag had happened.
export let openDrawer=null, qDragging=null, dragEndAt=-Infinity;

export function _set_openDrawer(__v){ return (openDrawer = __v); }


export function _set_qDragging(__v){ return (qDragging = __v); }


export function _set_dragEndAt(__v){ return (dragEndAt = __v); }


export let jobBase={id:null,bytes:{}};

export function _set_jobBase(__v){ return (jobBase = __v); }



// One shared API-key prompt across ALL concurrent calls. The dashboard fires
// many /api requests per tick, so a wrong/blank key used to pop a separate
// prompt() for each in-flight call (the "12 dialogs to get in" bug). ensureKey
// opens at most one prompt per wrong-key round; every other caller awaits it.
export let keyPrompt = null;

// Cancelling the key prompt has to STICK. Without this the poll loop
// re-entered ensureKey a second later, found keyPrompt back at null and
// put the same modal up again - forever, with Cancel doing nothing but
// buy one second. Anyone whose daemon needs a key they do not have (the
// .app attaching to a daemon whose keyfile is not in its own data dir,
// most often) had no way out of the page at all. Declining now silences
// the prompt for the session and leaves a strip that offers the way back
// in, so the choice is reversible without being repeated at anyone.
// Persisted for the tab (sessionStorage): page-lifetime state meant every
// reload re-opened the modal, which after a key rotation the user cannot
// satisfy reads as "it keeps reminding me and nothing stops it". A new
// tab or a browser restart still asks afresh.
export let keyDeclined = sessionStorage.nzbfastKeyDeclined === '1';

export function _set_keyDeclined(__v){ return (keyDeclined = __v); }


export function authFail(j){ return !!j && (j.error === 'API Key Incorrect' || j.error === 'API Key Required'); }

// A keyless install whose dashboard login is switched on answers "Login
// Required" (AIU-01): there is no key to ask for, so the way in is the
// sign-in form, never the key prompt. True when it has sent us there.
export function signInIfAsked(j){
  if(!(j && j.error === 'Login Required')) return false;
  location.assign('/login');
  return true;
}

export function keyNotice(on){
  const el = document.getElementById('keynotice');
  if (!el) return;
  if (!on){ el.classList.remove('on'); el.replaceChildren(); return; }
  // Already up: leave it alone. The declined branch re-shows it on every
  // failed poll (1 Hz), and rebuilding the button under the cursor would
  // eat the very click it exists for.
  if (el.classList.contains('on')) return;
  mountMarkup(el, esc(t('key.needed', 'This daemon needs its API key before the dashboard can show anything. Settings > Security has it on the machine running nzbfast.'))
    + ' <button class="ghost mini" data-act="reenter-key">' + esc(t('key.enter', 'Enter key')) + '</button>');
  el.classList.add('on');
}

export function reenterKey(){ keyDeclined = false; sessionStorage.removeItem('nzbfastKeyDeclined'); keyNotice(false); ensureKey(key); }


// ---- Durability notice -------------------------------------------------
// `saved:false` from the daemon means the value is LIVE but settings.json
// could not be written - a full disk, or a read-only settings folder. The
// daemon says so on stdout, which on a NAS is nobody, and the page used to
// answer with a flat "Saved." For a credential the cost is a key pasted
// into Sonarr that stops working at the next restart, so this is a strip
// rather than a toast: it has to still be on screen when they walk over to
// their other apps. Cleared by the next write that does persist.
// Which setting it is up for, so only a write of THAT setting takes it
// down again: another setting saving fine says nothing about the key that
// never reached the file, and clearing on any success would hide a warning
// that is still true.
export let durFor = null;

// `path` and `value` arrive from the daemon's own answer: "could not
// write it to its settings file" is not actionable without knowing WHICH
// file (a container's bind mount, a NAS share, a folder that moved), and
// the write is worth simply re-attempting once the user has fixed it.
export function durNotice(name, label, path, value){
  const el = document.getElementById('durnotice');
  if (!el) return;
  durFor = name;
  mountMarkup(el, esc(t('dur.notice','“{n}” is in use now, but nzbfast could not write it to its settings file - the disk may be full, or the settings folder read-only. It goes back to the old value the next time nzbfast restarts.',{n:label||name}))
    + (path ? ' <code>' + esc(path) + '</code>' : '')
    + (value===undefined ? '' :
        ' <button class="ghost mini" data-n="' + escA(name) + '" data-v="' + escA(value)
        + '" data-act="retry-config-save">' + esc(t('dur.again','Try again')) + '</button>')
    + ' <button class="ghost mini" data-act="dismiss-duration-notice">' + esc(t('dur.dismiss','Dismiss')) + '</button>');
  el.classList.add('on');
}

export function durNoticeSaved(name){ if (durFor === name) durNoticeClear(); }

export function durNoticeClear(){
  const el = document.getElementById('durnotice');
  if (!el || durFor === null) return;
  durFor = null; el.classList.remove('on'); el.replaceChildren();
}


// ---- Open-API notice ---------------------------------------------------
// A daemon with no API key authorizes every request it receives, and the
// listener is 0.0.0.0 by default. The daemon has always said so on stdout,
// which nobody reads on a NAS. This says it where the owner is, and offers
// the one-click fix - which matters because the alternative, refusing to
// start until a key exists, is what bricked every keyless container on the
// 1.0.10 update. Fix it where someone can also go and update Sonarr, not
// by taking the box away.
//
// NOT shown when the operator opted in with NZBFAST_OPEN=1: a warning that
// cannot be satisfied is a warning everyone learns to scroll past.
export let openBarShown = null;

// Latched while the freshly minted key is on screen: the very act of
// creating it flips open_api false, and the next poll (a second later)
// would otherwise wipe the one copy of the key the user has ever seen.
export let openBarLatched = false;

export function openApiNotice(open){
  const el = document.getElementById('opennotice');
  if (!el || openBarLatched) return;
  if (sessionStorage.nzbfastOpenHushed === '1') open = false;
  if (open === openBarShown) return;   // poll runs every second; only touch the DOM on a change
  openBarShown = open;
  if (!open){ el.classList.remove('on'); el.replaceChildren(); return; }
  mountMarkup(el, esc(t('open.notice','No API key is set. The key is how apps like Sonarr and Radarr connect to hand nzbfast their downloads, and it also keeps everyone else out - right now anything on your network can control nzbfast.'))
    + ' <button class="ghost mini" data-act="api-key-create">' + esc(t('open.generate','Create a key')) + '</button>'
    + ' <button class="ghost mini" data-act="api-key-dismiss">' + esc(t('open.later','Not now')) + '</button>');
  el.classList.add('on');
}

// §Queue-finished countdown. The daemon has ANNOUNCED a sleep or shutdown
// and is counting down; this is the only place a user can stop it, so it
// sits above every other strip and stays put until the countdown ends one
// way or the other.
//
// Redrawn on every poll rather than change-gated like the two strips
// below it: the seconds are the whole point, and they move each tick. The
// button is rebuilt with them, which is fine - it is not focusable
// furniture anyone can be mid-interaction with, and a stale onclick
// closure over an old countdown would be worse.
export let finishBarOn = false;

// The armed-but-not-yet-counting-down half of the same state.
export let finChipFor = '';

export function finishChip(fa){
  const el = document.getElementById('finChip');
  if(!el) return;
  // While the banner is up it IS the notice, with a live countdown and a
  // stop button - a second badge saying the same thing quieter is noise.
  const armed = (fa && !(fa.in_secs>0) && (fa.armed==='sleep'||fa.armed==='shutdown')) ? fa.armed : '';
  if(armed===finChipFor) return;   // the poll runs every second
  finChipFor = armed;
  if(!armed){ el.style.display='none'; el.textContent=''; return; }
  el.style.display='';
  el.textContent = '⏻ '+(armed==='sleep'
    ? t('finish.chip.sleep','sleeps when the queue finishes')
    : t('finish.chip.shutdown','shuts down when the queue finishes'));
  el.title = t('finish.chip.title','Click to switch this off.');
  el.onclick = ()=>cancelFinish();
}

export function finishNotice(fa){
  const el = document.getElementById('finishbar');
  if(!el) return;
  const secs = fa && fa.in_secs;
  if(!(secs>0)){
    if(finishBarOn){ finishBarOn=false; el.classList.remove('on'); el.replaceChildren(); }
    return;
  }
  finishBarOn = true;
  const what = fa.armed==='sleep'
    ? t('finish.bar.sleep','The queue has finished. This machine goes to sleep in')
    : t('finish.bar.shutdown','The queue has finished. This machine shuts down in');
  mountMarkup(el, '⏻ '+esc(what)+' <span class="cd">'+esc(t('finish.bar.secs','{n}s',{n:secs}))+'</span>. '
    + '<button class="ghost mini" data-act="cancel-finish" title="'
    + escA(t('finish.bar.stop.title','Stop this, and switch the finish action back to "nothing". Arm it again from Settings when you want it.'))
    + '">' + esc(t('finish.bar.stop','Stop')) + '</button>');
  el.classList.add('on');
}

export async function cancelFinish(btn){
  if(btn) btn.disabled = true;
  const j = await api('config','&name=queue_finished_cancel&value=1');
  // Hide it here rather than waiting for the next poll: the user pressed
  // stop and a banner still counting down for another second reads as the
  // button not having worked.
  finishNotice(null);
  // A write the daemon never took is not "already switched off", and
  // that is what the arm below would have called it - a red toast whose
  // words say the click was unnecessary rather than that it failed. Say
  // what the daemon said; the next poll puts the banner back.
  if(!reportRefusal(j)){ loadSettings(); return; }
  // Two facts, two sentences: the banner's user stopped a countdown, the
  // header chip's user switched off an arm that had not fired. Telling
  // the second one their countdown had already ended, over a click that
  // did exactly what they asked, is how a control loses trust.
  const did = j && (j.cancelled || j.disarmed);
  toast(j && j.cancelled
    ? t('toast.finishStopped','Stopped. The finish action is switched off.')
    : did ? t('toast.finishDisarmed','Switched off. nzbfast leaves this machine alone when the queue finishes.')
    : t('toast.finishGone','That was already switched off.'), !did);
  loadSettings();
}

// The launcher owns the port on a container, a compose service or the
// Synology package: the mapping, the healthcheck and DSM's Open button all
// name it, and nothing in here can move those. The field would otherwise
// accept a number this installation will never bind - the API refuses it,
// so this is the half that says WHY before anyone types one.
//
// The i18n key moves with the text: applyI18n() re-reads data-i18n on every
// locale change and would otherwise put the wrong badge back.
export let portLockShown = null;

export function portLockNotice(locked){
  locked = !!locked;
  if (locked === portLockShown) return;   // poll runs every second
  portLockShown = locked;
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('s_port')), b = document.getElementById('s_portbadge');
  if (!inp || !b) return;
  inp.disabled = locked;
  b.dataset.i18n = locked ? 'badge.portlocked' : 'badge.restart';
  b.textContent = locked
    ? t('badge.portlocked','set where this was started')
    : t('badge.restart','applies after restart');
  b.title = locked
    ? t('badge.portlocked.title','This installation was started with its port fixed - by a container’s published port, or by the Synology package. Change it there, not here.')
    : '';
}

// Session-scoped on purpose. Dismissing it forever would be a setting, and
// this is a state that ought to nag a little.
export function openApiHush(){
  sessionStorage.nzbfastOpenHushed = '1';
  openBarShown = null;
  openApiNotice(false);
}

export async function openApiFix(btn){ await busy(btn, t('busy.working','Working…'), async()=>{
  // POST: a key rotation must never be reachable by navigation - see
  // `credential_mutation_allowed`.
  // Gated like newApiKey: this daemon was keyless a moment ago, so every
  // poll in flight is about to be told a key is Required, and none of
  // them may put a modal in front of the strip that is about to show the
  // one key that answers it.
  keyRotateStart();
  let j;
  try{
    j = await api('apikey_new', undefined, undefined, true);
    // This page authenticates with the key too from the next request on.
    if (j && j.status !== false && j.apikey) adoptKey(j.apikey);
  } finally { keyRotateEnd(); }
  if (!j || j.status === false || !j.apikey){
    toast(tErr(j && j.error) || t('open.fail','Could not create a key.'), true); return;
  }
  const el = document.getElementById('opennotice');
  openBarLatched = true;
  mountMarkup(el, esc(t('open.done','Key created. Paste it into Sonarr, Radarr and any phone app, and they will connect again.'))
    + ' ' + esc(t('key.repair','Other browsers and devices that open this dashboard will ask for the new key.'))
    + ' <span class="k" id="openkey"></span>'
    + ' <button class="ghost mini" data-act="api-copy">' + esc(t('open.copy','Copy')) + '</button>'
    + ' <button class="ghost mini" data-act="api-done">' + esc(t('open.dismiss','Done')) + '</button>');
  document.getElementById('openkey').textContent = j.apikey;
  el.classList.add('on');
  // Its own strip, not this one: #opennotice is latched and holds the only
  // copy of the key on screen, and the warning must not push it away.
  if (j.saved === false) durNotice('apikey', t('set.sec.apikey','API key'));
  loadSettings();
}); }

export async function openApiCopy(){
  const k = document.getElementById('openkey');
  if (!k) return;
  try{ await navigator.clipboard.writeText(k.textContent); toast(t('open.copied','Copied.')); }
  catch(e){
    // Plain-HTTP origins and embedded webviews refuse clipboard writes,
    // which is exactly where a NAS dashboard lives. Select it instead so
    // the manual copy is one keystroke.
    try{ const r=document.createRange(); r.selectNodeContents(k);
         const s=getSelection(); s.removeAllRanges(); s.addRange(r); }catch(_){}
    toast(t('open.copyfail','Could not reach the clipboard - the key is selected, copy it by hand.'), true);
  }
}

export function openApiDone(){
  openBarLatched = false; openBarShown = null;
  openApiNotice(false);
}

// The key modal (TODO §129 phase 0b). One modal serves every concurrent
// auth-failed call: the first opener creates keyPrompt, everyone else
// awaits the same promise (the old prompt() popped one dialog PER
// in-flight call - the "12 dialogs to get in" bug - and embedded
// webviews refuse prompt() entirely, which left the page permanently
// "connecting" with no way in at all).
export let keyResolve = null;

export function ensureKey(failedKey){
  if (key !== failedKey) return Promise.resolve(true);   // another call already rotated it - just retry
  // Asked once, told no - the strip is the way back. Re-shown here (not
  // at load) so a persisted decline against a daemon that no longer wants
  // a key leaves no stale strip: it only appears when a call still fails.
  if (keyDeclined){ keyNotice(true); return Promise.resolve(false); }
  if (!keyPrompt){
    keyPrompt = new Promise(resolve => {
      keyResolve = resolve;
      // Missing and wrong are different situations and say so: a fresh
      // browser has never had the key; a refused one means the daemon's
      // key CHANGED (rotated, or the .app attached to a different
      // daemon) and "enter it again" is the wrong instruction without
      // saying why the saved one stopped working.
      // Stamp the KEY as well as the text: the first 403 can beat the
      // catalogue fetch, and a t() call that ran too early leaves this
      // one paragraph English inside an otherwise-translated modal.
      // With data-i18n set, applyI18n retranslates it when the
      // catalogue lands (and again on a locale switch).
      const why = document.getElementById('keywhy');
      why.dataset.i18n = failedKey ? 'key.why.wrong' : 'key.why.missing';
      why.textContent = failedKey
        ? t('key.why.wrong','The key saved in this browser was refused - the daemon has a different one now (it was changed, or this address now serves a different nzbfast).')
        : t('key.why.missing','This browser has not connected to this nzbfast before. Its API key proves you are allowed in.');
      document.getElementById('keyerr').textContent = '';
      const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin'));
      inp.value = '';
      document.getElementById('keyov').classList.add('on');
      modalOpen(document.getElementById('keymodal'), inp);
    });
  }
  return keyPrompt;
}

export function keyFinish(ok){
  modalClose(document.getElementById('keymodal'));
  document.getElementById('keyov').classList.remove('on');
  if (ok) _set_liveRetryAt(0);
  const r = keyResolve; keyResolve = null; keyPrompt = null;
  if (r) r(ok);
}

export function keyCancel(){
  if (!keyPrompt) return;
  keyDeclined = true; sessionStorage.nzbfastKeyDeclined = '1';
  keyNotice(true);   // reversible via the strip
  keyFinish(false);
}

export function keyToggleShow(){
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin')), btn = document.getElementById('keyshow');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.setAttribute('aria-pressed', String(show));
  setHtml(btn, show ? t('set.sec.apikey.hide','Hide') : t('set.sec.apikey.show','Show'));
  inp.focus();
}

export async function keySubmit(){
  const inp = /** @type {HTMLInputElement} */ (document.getElementById('keyin')), err = document.getElementById('keyerr');
  const v = (inp.value || '').trim();
  if (!v){ err.textContent = t('key.err.empty','Paste or type the key first.'); inp.focus(); return; }
  await busy(document.getElementById('keygo'), t('key.checking','Checking…'), async () => {
    // Prove the key against a mode that REQUIRES it before adopting it -
    // mode=version answers without auth, so it proves nothing. Passing
    // it as the explicit one-shot credential means a wrong guess can
    // never recurse back into this modal. `limit=1` because only the
    // ANSWER matters here, never the rows: the daemon builds only what
    // the window asks for, so a wrong guess against a 15k queue
    // no longer costs a full queue body to be refused.
    let j;
    try { j = await api('queue', '&limit=1&output=json', v); }
    catch(e){ j = null; }
    if (j == null || j.error === ERR_UNREACHABLE
        || j.error === 'HTTP 502' || j.error === 'HTTP 503' || j.error === 'HTTP 504'){
      err.textContent = t('key.err.unreachable','The daemon did not answer - is nzbfast still running at this address?');
      return;
    }
    if (authFail(j)){
      err.textContent = t('key.err.wrong','That key was refused. Settings > Security on the machine running nzbfast shows the current one.');
      inp.select();
      return;
    }
    if (j.status === false){ err.textContent = tErr(j.error) || String(j.error); return; }
    adoptKey(v);
    keyDeclined = false; sessionStorage.removeItem('nzbfastKeyDeclined');
    keyNotice(false);
    keyFinish(true);
  });
}

// Every failure the daemon can answer with is a JSON {status:false,error}
// body, so callers all test j.status. A failure it CANNOT answer that way -
// a 414 on an over-long request line, a 502 from a reverse proxy, a
// truncated body - used to reject the promise instead, and since the
// onclick handlers drop the promise, the save simply vanished with no
// toast.
// Turning it into the same shape means the existing !j.status branch
// reports it, for all ~60 callers at once.
export function httpFail(r){ return {status:false, error:'HTTP '+r.status}; }

// The other half of that hole: a request that never gets an answer at
// all - the daemon restarting, the machine asleep, the network gone -
// REJECTS the fetch, and the same dropped promises swallowed it. So
// during the seconds a restart takes, most buttons visibly did nothing:
// no toast, no error, no clue. Same failure shape as httpFail, reported
// by the same !j.status branch the callers already have. tErr() turns
// the phrase into the reader's language at the display edge.
export const ERR_UNREACHABLE='could not reach nzbfast';

export function fetchFail(){ return {status:false, error:ERR_UNREACHABLE}; }

export async function readJson(r){
  // Auth refusals are 403 with the same JSON error body (SAB parity);
  // authFail() needs the phrase from that body, not a bare HTTP code.
  try { const j = await r.json(); if(r.ok || (j && j.error)) return j; } catch(e) {}
  return httpFail(r);
}

// `post` sends the same query-string request as a POST. Modes that reach
// out to an address the caller picked (notify_test) or that are
// irreversible (shutdown) require it, so a page you merely visit cannot
// fire them with an <img> or a link prefetch.
export async function api(mode, extra, authKey, post, signal){
  // A launch handoff still in flight: the key is one round trip away, so
  // hold rather than send a request that is certain to be refused.
  if (authKey == null && keyHandoff) await keyHandoff;
  // While the key modal is up, later callers (the 1 Hz poll keeps
  // ticking) wait on its outcome instead of racing more 403s past it -
  // the daemon rate-limits bad keys per IP, and a minute of open modal
  // must not spend that budget. Explicit one-shot credentials (the
  // modal's own probe, the apikey bootstrap) go straight through.
  if (authKey == null && keyPrompt && !(await keyPrompt))
    return {status:false, error:'API Key Required'};
  const sent = authKey != null ? authKey : key;
  // Which key generation this request goes out under - read BEFORE the
  // fetch, compared after (see keyEpoch).
  const epoch = keyEpoch;
  // Issue #4: the key rides the X-Api-Key header, not the query string,
  // so it stays out of reverse-proxy access logs, browser history and
  // Referer headers. The /m3u player handoff fetches with the header
  // too (m3uHandoff, §61d); the only key still in a URL is the per-job
  // ?t= stream token inside the playlist itself.
  // TODO 19: which credential this call carries. An explicit one-shot
  // key (the key modal's own probe, the apikey bootstrap) always wins -
  // it is asking a question ABOUT that key. Otherwise a live session
  // takes precedence over the stored key, and the key is not sent at
  // all: the point of the session is that the key stops travelling.
  //
  // `X-CSRF-Token` is REQUIRED by the daemon on every cookie-authenticated
  // call, mutating or not - see the session block in `handle_api` for why
  // the rule is not narrowed to a list of modes.
  const hdrs = authHeaders(sent, authKey != null);
  if (signal && signal.aborted) return fetchFail();
  let r;
  try {
    r = await fetch(`/api?mode=${mode}${extra||''}`,
      {method: post?'POST':'GET', headers: hdrs, signal});
  } catch(e) { return fetchFail(); }
  const j = await readJson(r);
  // authKey set = an explicit one-shot credential (the apikey bootstrap):
  // never prompt for it, surface the error instead.
  if (authKey == null && signInIfAsked(j)) return j;
  if (authFail(j) && authKey == null){
    // A dead session's token was refused: retry under the key first.
    if (sessionLapsed(hdrs)) return api(mode, extra, undefined, post, signal);
    // A rotation started in this page after this request went out: the
    // refusal is about the key it carried, and the replacement is
    // already on its way. Wait for it rather than putting a modal in
    // front of the person who is pressing the button.
    if (keyRotating) await keyRotating;
    // The key moved on while this was in flight (the rotation above, a
    // silent re-pair, another call's modal): retry under the current one
    // before deciding anybody needs to be asked for anything.
    if (keyEpoch !== epoch && key !== sent) return api(mode, extra, undefined, post, signal);
    // Another surface on this origin already re-paired. localStorage is
    // shared between the dashboard and the wall, but each caches its own
    // copy at load, so a key entered (or minted) in one tab leaves the
    // other holding a stale one it can simply pick up.
    const stored = localStorage.nzbfastKey || '';
    if (stored && stored !== sent && stored !== key){
      adoptKey(stored);
      return api(mode, extra, undefined, post, signal);
    }
    // Stored key refused and a different one arrived on the launch URL:
    // adopt that one and retry before involving the user. This is the
    // silent re-pair after a rotation (stored key stale, launcher fresh);
    // if the URL key is the stale one instead it burns this one retry and
    // the modal is next.
    if (urlKey && urlKey !== sent){
      const uk = urlKey; urlKey = '';
      adoptKey(uk);
      return api(mode, extra, undefined, post, signal);
    }
    if (await ensureKey(sent)) return api(mode, extra, undefined, post, signal);
  }
  return j;
}

// The mutation contract, and the other half of the httpFail/fetchFail
// decision above. Answering every failure as a RESOLVED {status:false}
// is right for the ~60 read callers, but it also means `await api(...)`
// on its own cannot tell a refused write from an accepted one - and a
// try/catch around one is dead code, because there is nothing left to
// reject. That is how a rejected save came to toast success and reload
// the page, and how a grab the daemon never took said "Added to the
// queue" (review finding F-18).
//
// So a write goes through mustOk: it hands back the answer when the
// daemon took it, and THROWS the daemon's own reason otherwise, which
// skips every step after the call - the success toast, the reload, the
// re-poll - and leaves busy() below to report it. Reads stay on plain
// api(). Outside busy(), wrap it in the try/catch that puts the control
// back where it was; a control that failed must snap back, not lie.
export function apiErr(j){
  return t('toast.refused','Failed: {err}',
           {err: tErr(j&&j.error) || t('err.rejected','rejected')});
}

export function mustOk(j){
  if(j && j.status) return j;
  const e = /** @type {Error & {refused?: boolean}} */ (new Error(apiErr(j)));
  e.refused = true;   // a reported refusal, not a fault - see busy()
  throw e;
}

// The non-throwing half, for a handler that has no busy() around it and
// no try/catch of its own: an onclick drops the promise, so a throw
// there would vanish into an unhandled rejection nobody ever sees. Says
// the same thing and answers whether to carry on.
export function reportRefusal(j){
  if(j && j.status) return true;
  toast(apiErr(j), true);
  return false;
}

// Instant click feedback: disable the button and show a status label while
// its (often multi-second) action runs, then restore it - so a click always
// visibly "does something", even before results arrive.
export async function busy(btn, label, fn){
  const iconOnly = btn && btn.classList.contains('iconbtn');
  if(btn){
    btn.disabled = true;
    if(!iconOnly){ btn.dataset.lbl = btn.textContent; btn._lblNodes = btn.querySelector('svg') ? [...btn.childNodes].map(n => n.cloneNode(true)) : null; btn.textContent = label; }
  }
  try { return await fn(); }
  catch(e){
    // A refusal from mustOk() has already said everything there is to
    // say, in the daemon's own words, and the steps it was protecting
    // were inside fn and are already skipped. Report it once and stop:
    // re-throwing it would only land in the dropped promise of the
    // onclick that started this, as an unhandled rejection nobody sees.
    if(e && e.refused){ toast(e.message, true); return; }
    // Last resort: onclick handlers drop this promise, so anything the
    // action throws used to disappear and the click just looked
    // ignored. api() answers its own failures now, so what lands here
    // is a real fault - say so, keep the detail for a bug report, and
    // re-throw so the caller's remaining steps stay skipped exactly as
    // before.
    console.error(e);
    toast(e&&e.message?e.message:tErr('unknown'), true);
    throw e;
  }
  finally { if(btn){ btn.disabled = false; if(!iconOnly){ if(btn._lblNodes!=null) btn.replaceChildren(...btn._lblNodes); else btn.textContent = btn.dataset.lbl; } } }
}

// Single place that paints the header Pause control and the page's paused
// class from the `paused` global, so the optimistic flips below and the
// queue poll cannot disagree about it - paintNet()'s shape, same reason.
// The three pause entry points (header buttons, queue-pill menu, space
// key) all flip `paused` and call this; nothing rewrites the button text
// or toggles body.paused on its own any more.
export function paintPauseBtn(){
  const b=document.getElementById('pauseBtn');
  if(b){
    const u=b.querySelector('use');
    if(u) u.setAttribute('href',paused?'#i-play':'#i-pause');
    b.setAttribute('aria-label',paused?t('hdr.resume','Resume'):t('hdr.pause','Pause'));
    b.title = paused?t('hdr.resume.tip','Click to resume'):t('hdr.pause.title','Pause - lets in-flight article downloads finish, then stops. Whatever is already on disk is kept, and a paused download keeps its place for as long as you like.');
  }
  document.body.classList.toggle('paused', paused);
}

export async function togglePause(){
  // Optimistic: flip the UI immediately, then confirm on the next tick.
  // Plain pause is graceful (finish in-flight, keep the queue for resume).
  paused=!paused;
  if(paused) notePauseCost(null);   // heads-up only, never a modal - see notePauseCost
  paintPauseBtn();
  // The optimistic flip is its own rollback: tick() re-derives `paused`
  // from the daemon's own answer (see the poll), so a refused pause puts
  // the button back within the second, and reportRefusal says why.
  const r=await api(paused ? 'pause' : 'resume');
  if(reportRefusal(r) && paused) notePauseExempt(r);
  tick();
}

// Force priority runs through a queue pause (SAB semantics), so a pause
// pressed while a forced download runs leaves it running - and a header
// that flips to "paused" over a transfer at line rate reads as a pause
// that did nothing (reported 21 Sep 2026, over a duplicate released with
// the row's download-anyway button, which sets Force). The daemon names
// what it did not stop in `pause_exempt`; this is the one place that says
// so at the moment of the click. The header pill says it for as long as
// it stays true (see the poll).
//
// The toast carries the answer to it, because a toast is where the user is
// looking when they find out: "stop forcing" takes the Force off every job
// the pause left running (they stay in the queue), and the pause then
// applies to them. Which jobs, and the same button, stay on their rows.
export function notePauseExempt(r){
  if(r && Array.isArray(r.pause_exempt) && r.pause_exempt.length){
    const ids=r.pause_exempt.slice();
    toast(t('status.paused.force.title','Force priority runs even while the queue is paused, so a forced download keeps going. Pause that download itself to stop it.'),
      false, {label:t('queue.unforce','stop forcing'), fn:()=>unforceJobs(ids)});
  }
}

export let offline=false;

export function _set_offline(__v){ return (offline = __v); }


// Going offline hangs up every provider connection at once. It also
// pauses, which is worth SAYING rather than letting the user discover:
// without it the queue spends the outage starting jobs that cannot
// connect and marking their articles missing, and they would come back
// to a screen of red that explains nothing.
export async function toggleOffline(){
  const going=!offline;
  // TODO 309(b) [copy]: same exception as pauseCostOf() everywhere else
  // on this page - a set that unpacks as it arrives has nothing on disk
  // for the reconnect to pick up.
  const opc=going?pauseCostOf(null):null;
  // GH #86: this one was a confirm in front of a TOGGLE. The button it
  // is on already says which way it goes in both states ("Online ·
  // disconnect" / "Offline · reconnect"), its tooltip already carries
  // every clause the dialog did, and the dialog's own copy ended
  // "nothing is lost, and they carry on where they left off when you
  // reconnect" - so it was guarding a one-click round trip, which is
  // habit rather than a decision.
  //
  // The half worth keeping is the half the button does NOT show: going
  // offline also pauses. That is now said after the fact instead of
  // asked before it, which is the move notePauseCost() already made for
  // Pause under TODO 309(b) - and for the second reason recorded there,
  // which matters more than the tidiness: Cancel returns false, and an
  // embedded webview with no confirm panel returns false without even
  // drawing a dialog, so the confirm was also a way for the click to
  // silently do nothing at all.
  //
  // The refetch arm still asks, and must. A set that unpacks as it
  // arrives has nothing on disk for the reconnect to pick up, so that
  // one really does cost the GB already fetched, and no toast undoes a
  // re-download.
  if(going && opc && opc.kind==='refetch'
     && !confirm(t('hdr.offline.confirm.refetch','Disconnect from your providers?\n\nEvery connection is closed, so you can use the account from another machine or another app. Downloads pause - but one of them unpacks as it arrives, so nothing on disk can be picked up again: the {gb} GB it has already fetched would be fetched again when you reconnect.',{gb:pauseCostGB(opc)})))
    return;
  offline=going;
  paintNet();
  // Only over a disconnect the daemon actually took: the optimistic flip
  // above is repainted by tick() either way, and a green "Disconnected."
  // over a refusal is the one thing worse than the dialog was.
  const ok=reportRefusal(await api(going ? 'offline' : 'online'));
  tick();
  if(going && ok)
    toast(t('toast.offline','Disconnected from your providers, and downloads are paused. They pick up where they left off when you reconnect.'));
}

// Single place that renders the state, so the optimistic flip above and
// the poll below cannot disagree about it.
export function paintNet(){
  const b=document.getElementById('netBtn'), x=document.getElementById('netTxt');
  if(!b||!x) return;
  document.body.classList.toggle('offline', offline);
  b.style.display = offline ? '' : 'none';
  x.dataset.i18n = offline?'hdr.offline':'hdr.online';
  b.dataset.i18nTitle = offline?'hdr.offline.title':'hdr.online.title';
  x.textContent = offline?t('hdr.offline','Offline · reconnect'):t('hdr.online','Online · disconnect');
  b.title = offline
    ? t('hdr.offline.title','Offline - not connected to any provider, so another machine or another app can use the account. Click to reconnect and resume.')
    : t('hdr.online.title','Online - connected to your providers. Disconnect hangs up every connection, so another machine or another app can use the account. Downloads pause and pick up where they left off.');
}

export async function pauseNow(){
  // Immediate abort - free the line at once; in-flight articles re-download.
  paused=true;
  notePauseCost(null);
  paintPauseBtn();
  const r=await api('pause','&value2=now');
  if(reportRefusal(r)) notePauseExempt(r);
  tick();
}

export async function pauseFor(mins){
  // A timed pause is a pause: same non-blocking heads-up. The select is
  // reset either way, so a refused one does not leave the menu stuck on a
  // duration that never took.
  if(mins){
    notePauseCost(null);
    const r=await api('pause','&value='+mins);
    if(reportRefusal(r)) notePauseExempt(r);
  }
  const ps=/** @type {HTMLSelectElement|null} */ (document.getElementById('pauseSel'));
  if(ps) ps.value='';
  tick();
}

export async function setLimit(v){
  if(v==='custom'){
    // The presets are round numbers for round lines; a 37 Mb/s uplink is
    // not one of them, and until now the header could not express it.
    // Accepts what the API accepts - 25M, 500K, a bare byte count.
    const typed=await askText({text:t('hdr.limit.ask','Speed limit - e.g. 25M, 500K, or 0 for no limit')});
    if(typed==null||typed.trim()===''){ tick(); return; }  // tick() re-syncs the select
    // THE LIMIT FIRST, and auto off only once it is accepted. The other
    // order shipped: `notanumber` disabled automatic control (which
    // persists, and hands the wheel straight back to the manual ceiling)
    // and THEN was refused, so the toast said the edit was rejected while
    // the governor had already changed under it. Setting the ceiling
    // while auto is still on is safe - `set_speedlimit` only moves the
    // ceiling, and `auto_speed=0` below is what makes the rate follow it.
    const r=await api('config','&name=speedlimit&value='+encodeURIComponent(typed.trim()));
    // tErr, not the raw phrase: this was the one site already testing the
    // status, and it printed the daemon's English straight at the reader.
    if(!r||!r.status){ toast(tErr(r&&r.error)||t('hdr.limit.bad','Could not set that limit.'), true); tick(); return; }
    reportRefusal(await api('config','&name=auto_speed&value=0'));
    tick(); return;
  }
  if(v==='auto') reportRefusal(await api('config','&name=auto_speed&value=1'));
  else{
    // "pct:25" is this page's marker for the daemon's OWN percentage
    // convention: a bare number of 100 or less means percent of the
    // configured line speed (settings.rs). The marker exists only so
    // relabelLimitOptions and the custom-option check can tell a
    // percentage apart from a byte count of 25.
    //
    // Same order as the custom branch above and for the same reason: a
    // bare percentage is REFUSED when no line speed is configured, and
    // being refused must not leave automatic control switched off.
    if(!reportRefusal(await api('config','&name=speedlimit&value='+(String(v).startsWith('pct:')?String(v).slice(4):v)))){ tick(); return; }
    reportRefusal(await api('config','&name=auto_speed&value=0'));
  }
  tick();
}

// The percentage presets. Rendered only once a line speed is configured,
// because the daemon REFUSES a bare percentage without one - a menu entry
// whose only possible outcome is an error is worse than no entry.
export const LIMIT_PCTS=[25,50,75];

export function syncLimitPresets(ls, line){
  const custom=ls.querySelector('option[value="custom"]');
  for(const p of LIMIT_PCTS){
    let o=ls.querySelector('option[value="pct:'+p+'"]');
    if(!(line>0)){ if(o) o.remove(); continue; }
    if(!o){ o=document.createElement('option'); o.value='pct:'+p; ls.insertBefore(o, custom); }
    // Re-labelled when it actually changed, so a locale switch, a unit
    // switch and a changed line speed all land without a reload - and an
    // unchanged poll writes nothing.
    const lbl=t('hdr.limit.pct','{p}% of your line speed',{p})+' · '+fmtRate(line*p/100/1e6);
    if(o.textContent!==lbl) o.textContent=lbl;
  }
}

// Escapes the quotes too, the way wall.html's esc does. innerHTML leaves
// " and ' intact, and esc() lands in double-quoted attributes (title=,
// src=, class=) as well as text, so a value carrying a " closed the
// attribute. &quot; and &#39; render as the characters in text context.
export function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

// A string safe to drop into a double-quoted on*= handler as a JS
// argument: ${jsArg(x)}, never '${escA(x)}'. HTML escaping inside a JS
// string is no defence - the HTML parser decodes &#39; back to ' before
// the handler is compiled, so a ' in a file name or nzo id closed the JS
// string (stored XSS through the preview button). JSON.stringify makes
// the JS literal; escA makes it survive the attribute, and the parser
// hands the handler exactly the literal. Same rule as wall.html's jsArg.
export function jsArg(v){ return escA(JSON.stringify(v==null?'':String(v))); }

// Change-aware innerHTML: skip the write (and the layout/paint it forces)
// when the markup is identical to what is already shown.
export function setHtml(id, html){
  const el = typeof id==='string' ? document.getElementById(id) : id;
  if(el && el.__h !== html){ el.__h = html; mountMarkup(el, html); }
}

// Theme tokens change when the user edits the look, but they are read on
// every canvas frame while a download runs (grid colours, fills), and a
// getComputedStyle read forces style recalc. Cache per token; palette
// refreshes clear it (refreshPalette below), as does setLook.
const _cssCache = new Map();

export function clearCssCache(){ _cssCache.clear(); }

export function css(v){
  // charts_render_test.js lifts this function into a sandbox with no
  // module scope, so a missing cache degrades to a plain read instead of
  // a ReferenceError.
  const cache = typeof _cssCache==='undefined' ? null : _cssCache;
  if(cache && cache.has(v)) return cache.get(v);
  let out='';
  if(typeof document!=='undefined' && document && typeof getComputedStyle==='function')
    out=getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  if(cache) cache.set(v,out);
  return out;
}

// Sizes/rates go through num() so decimal-comma locales read naturally
// (units and the h/m/s ETA shorthand stay universal).
export function gb(n){ return num(n/1e9,2); }

// Speeds are megaBYTES/sec internally everywhere. UNIT_BITS flips the
// DISPLAY to bits (Mb/s · Gb/s) - a per-daemon setting (unit_bits) so every
// device viewing this daemon agrees. rateParts() is the single source of
// truth: the hero number, fmtRate(), chart captions and the bench/tuning
// panel all pass through it, so nothing can drift to a rogue unit again.
// Byte SIZES (downloaded, RAM, disk) never toggle - storage is always bytes.
//
// THE PAGE IS NOT THE WHOLE PRODUCT ANY MORE, and this is the sentence a
// lane about to move a threshold has to read. Two native surfaces draw a
// live speed and neither can call into this file, so each carries a
// hand-written twin of rateParts' four thresholds:
//
//   macapp/Sources/NzbFast/StatusItem.swift   rateText()   (27cc66897)
//   crates/nzbtray/src/probe_body.rs                fmt_rate()   (c6a2f8ecd)
//
// Both landed on 24 Aug 2026, seven minutes apart, from lanes that could
// not see each other - so assume the next wrapper (Android, then iOS)
// writes a fourth without asking. This one is canonical and the others
// follow it: move a threshold here and move it there in the SAME commit,
// or a menu bar reads GB/s beside a dashboard reading MB/s, which is the
// bits/bytes mess this whole section exists to stop. Both twins name this
// function and each other in their own doc comments; there is no gate
// holding the three together, on purpose - three short functions do not
// earn a scanner that would have to parse Swift, Rust and this file for a
// pair of numbers - so the cross-references ARE the mechanism. Keep them
// pointing at each other.
//
// What does NOT cross to the twins is unit() below: both wrappers ship
// English-only native menus with no catalogue, so the localised symbols
// stay a dashboard concern.
export let UNIT_BITS = false;

export function _set_UNIT_BITS(__v){ return (UNIT_BITS = __v); }


// Unit SYMBOLS are localisable: a locale that writes data units differently
// (French octet → Mo/Go/To/Mbit/s; Cyrillic → МБ/ГБ/Мбит/с) overrides these
// keys in its catalogue; everyone else falls back to the SI English symbols.
// Decimals come from `d`, never from the symbol string - so a non-Latin unit
// like "ГБ/с" still formats with the right precision.
// MiB/GiB/TiB are the 1024-based trio. They exist because release sizes
// are quoted in powers of two everywhere in this world - by indexers, by
// SABnzbd, by the `mb` field of our own API - and printing a 42.2 GiB
// release as "45.31 GB" reads as nzbfast getting the size wrong. Keeping
// the number and fixing the LABEL is the only version of that with no lie
// in it: the disk-space readouts beside them are decimal SI, as the
// operating system reports them, and one screen carrying both is fine
// exactly as long as each says which it is.
export const UNIT_EN={MB:'MB',GB:'GB',TB:'TB',MiB:'MiB',GiB:'GiB',TiB:'TiB',MBs:'MB/s',GBs:'GB/s',Mbs:'Mb/s',Gbs:'Gb/s'};

// Literal t() calls, not a loop over keys: extract.js scrapes call sites and
// the catalogue lookup happens when the symbol is drawn, not at load time.
const UNIT_T={
  MB:()=>t('unit.MB','MB'), GB:()=>t('unit.GB','GB'), TB:()=>t('unit.TB','TB'),
  MiB:()=>t('unit.MiB','MiB'), GiB:()=>t('unit.GiB','GiB'), TiB:()=>t('unit.TiB','TiB'),
  MBs:()=>t('unit.MBs','MB/s'), GBs:()=>t('unit.GBs','GB/s'),
  Mbs:()=>t('unit.Mbs','Mb/s'), Gbs:()=>t('unit.Gbs','Gb/s'),
};

export function unit(k){ const f=UNIT_T[k]; return f?f():UNIT_EN[k]; }

// `bits` overrides the display choice for ONE call. It exists for the
// hero's Mb/s equivalence, which has to print the other unit while the
// page as a whole stays on the user's setting - and doing that here,
// rather than with a second formatter beside this one, is the whole
// point of this function being the only place a speed grows a unit.
// THIS RULE IS WRITTEN THREE TIMES, and this is the canonical one.
// Neither desktop wrapper can call into this page, so each carries a
// hand-written twin of the four thresholds below: `fmt_rate` in
// crates/nzbtray/src/main.rs (Windows tray) and `rateText` in
// macapp/Sources/NzbFast/StatusItem.swift (mac menu bar). The two of
// them landed SEVEN MINUTES apart on 24 Aug 2026, from lanes that could
// not see each other, each with a comment saying it was the second copy.
// Move a threshold here and move both of them IN THE SAME COMMIT, and do
// not grow a FOURTH: a menu bar reading GB/s beside this page reading
// MB/s is the bits/bytes mess the unit convention exists to stop, and it
// ships looking like a rounding difference. tools/rate-format-gate.py
// refuses a tree where the three disagree and refuses a fourth copy, so
// that is checked rather than remembered - but it pins these functions
// BY NAME, so a rename here moves the gate's SOURCES in the same commit.
export function rateParts(mbps, bits){
  mbps = mbps || 0;
  if(bits===undefined) bits = UNIT_BITS;
  if(bits){ const mb = mbps*8; return mb>=1000 ? {v:mb/1000, u:unit('Gbs'), d:2} : {v:mb, u:unit('Mbs'), d:0}; }
  return mbps>=1000 ? {v:mbps/1000, u:unit('GBs'), d:2} : {v:mbps, u:unit('MBs'), d:0};
}

export function fmtRate(mbps, bits){ const p=rateParts(mbps, bits); return num(p.v, p.d)+' '+p.u; }

// An ISP sells megaBITS. Someone on a 900 Mbps line watches the hero
// read 110 MB/s and concludes nzbfast is running at an eighth of what
// they pay for, because nothing on the page connects the two numbers -
// only the Line speed hint does, and that is three screens away in
// Settings. So while bytes are the displayed unit the hero carries the
// same figure in the units the line was sold in.
//
// Two significant figures, deliberately. This is a reassurance, not a
// second reading to hold the first one to: a jittering exact conversion
// would just be the same number twice, arguing with itself.
export function bitsEquivalent(mbps){
  const mb = (mbps||0)*8;
  if(!(mb>0)) return '';
  const step = Math.pow(10, Math.floor(Math.log10(mb))-1);
  const p = rateParts(Math.round(mb/step)*step/8, true);
  // The value carries two figures by the line above, so rateParts' own
  // two decimals would print zeros claiming a precision this reading
  // does not have - "about 32.00 Gb/s" off a number rounded to 32.
  // renderSpeedNumber() overrides `.d` for its own reasons too; the
  // unit and its localisation still come from rateParts, which is the
  // part that must never be written twice.
  return num(p.v, p.v<10 && p.v%1 ? 1 : 0)+' '+p.u;
}

// A value already in Gbps (bench/tuning report bits) → the shared MB/s space.
export function gbpsToMbps(g){ return (g||0)*125; }

// Relabel the speed-limit presets to the current unit - the option VALUES
// are fixed bytes/sec, only the visible text flips (e.g. "50 MB/s" ⇄
// "400 Mb/s"). Options without a positive value ("no limit", "auto") keep
// their translated labels.
// ---- indexer pill (header) ----------------------------------------
// Deliberately its own slow poll rather than riding tick(): index_stats
// measures the database (db/live/file bytes), which is far too much work
// to do every second for one word of text. N7: ONE fetch feeds this
// pill AND the Browse-card status (renderIdxStatus) - they used to
// poll the same query independently, so a single open tab paid for the
// stats twice over. Gated on document.hidden, with a visibilitychange
// catch-up beside the other side-pollers.
export let IDX_PAUSED=null, idxQuick=null;

export function _set_IDX_PAUSED(__v){ return (IDX_PAUSED = __v); }


export function _set_idxQuick(__v){ return (idxQuick = __v); }

export function init_core(){

// The OS preference can be flipped while the page is open too.
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyMotion);

// Fill both selects now, before boot/loadSettings assigns their values.
// LOCALES (a mirror of serve.rs UI_LOCALES) drives the order; the HTML
// keeps only the translated "auto" first row. A tag missing from
// LOCALE_NAMES still gets an option (bare tag) plus a console warning, so
// a future locale addition can't silently ship an unnamed language.
for(const tag of LOCALES){
  const n=LOCALE_NAMES[tag];
  if(!n) console.warn('LOCALE_NAMES is missing "'+tag+'" - language selects show the bare tag');
  for(const id of ['ui_lang','s_ui_locale']){
    const o=document.createElement('option');
    o.value=tag; o.textContent=n?(n[1]?n[0]+' - '+n[1]:n[0]):tag;
    document.getElementById(id).appendChild(o);
  }
}

labelRows();

stripKbdHint();

(function(){
  const q = new URLSearchParams(location.search), k = q.get('apikey');
  if(!k) return;
  if(!key){ adoptKey(k); }
  else if(k !== key) urlKey = k;
  q.delete('apikey');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
})();

(function(){
  // Settings > Remote access shows this in every browser, wrapper or not:
  // "what do I bookmark" is a fair question from a normal tab too.
  const d = document.getElementById('dashAddr');
  if(d) d.textContent = location.origin;
  if(!IN_APP_WRAPPER) return;
  let seen = false;
  try{ seen = localStorage.nzbfastAppNoticeSeen === '1'; }catch(_){}
  if(seen) return;
  const el = document.getElementById('appnotice'); if(!el) return;
  const a = document.getElementById('appOpenLink');
  if(a) appOpenHref(a);
  el.classList.add('on');
})();

(function(){
  const q = new URLSearchParams(location.search), h = q.get('handoff');
  if(!h) return;
  q.delete('handoff');
  const qs = q.toString();
  history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  keyRotateStart();
  const trade = fetch('/handoff', {method:'POST', body:h})
    .then(r => r.ok ? r.json() : null)
    .then(j => {
      const k = j && j.apikey;
      if(!k) return;
      // Same rule as a URL key: never displace a stored key up front. A
      // launcher can hand over a key this browser has already rotated
      // away from, and clobbering a working one locks the page out.
      if(!key) adoptKey(k);
      else if(k !== key) urlKey = k;
    })
    .catch(()=>{});
  // A hung exchange must never become a hung page. Both holds are only
  // an optimisation - they keep a dozen certain refusals out of the
  // auth-failure log - so they expire on their own, and the page carries
  // on into the modal, even if this daemon never answers. A trade that
  // lands after the timeout still adopts its key; nothing is wasted.
  keyHandoff = Promise.race([trade, new Promise(r => setTimeout(r, 10000))])
    .finally(() => { keyHandoff = null; keyRotateEnd(); });
})();

// Another tab on this origin paired or rotated. localStorage is shared
// between every dashboard and wall tab, but each cached its own copy at
// load, so without this the other surfaces sit refused - and ask, one
// modal each, for a key the user has already handed over next door. The
// event fires only in OTHER tabs, so it cannot loop back on the one that
// did the rotating. If the new value is wrong too, the retry refuses and
// the modal comes back on its own.
addEventListener('storage', e => {
  if (e.key !== 'nzbfastKey' || !e.newValue || e.newValue === key) return;
  adoptKey(e.newValue);
  keyDeclined = false; sessionStorage.removeItem('nzbfastKeyDeclined');
  keyNotice(false);
  if (keyPrompt) keyFinish(true);   // the open modal's question just got answered
});
}

