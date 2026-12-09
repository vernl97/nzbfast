// Dashboard module: boot (auto-modularized from web/dashboard.html)
import { loadWatchlist, refreshWatchStatus } from './watchlist.js';
import { applyUnitMode, pollIdxStats, relabelLimitOptions, tick } from './charts.js';
import { IS_RTL, UNIT_BITS, _set_I18N, api, applyI18n, helpHints, injectHelp, t } from './core.js';
import { IDX_COUNT, IDX_ON, LOCALE, SPOT_ON } from './env.js';
import { inSettings, loadBenchHist } from './ladder.js';
import { fillVoices, renderSndEvents } from './upload.js';
import { applyChipColor, applyHistColor, colRelabel, installSync, layoutModeSync, renderCardMgr, renderHiddenBar } from './layout.js';
import { refreshUsage } from './modals.js';
import { renderHistory } from './history.js';
import { checkWelcome, loadSetup } from './setup.js';
import { loadSettings, restoreAfterLangChange } from './settings.js';
import { HIST_ROWS, _set_HIST_ROWS } from './state.js';

// (The layout coach is not rendered here: it must not fight the first-run
// or nothing-downloaded-yet flows, and only checkWelcome knows whether
// either is on, so it calls renderLayoutTip when it has decided.)
// Apply the saved bits/bytes preference on first paint, before Settings is
// ever opened - a lone get_config fetch (cheap; loadSettings does the rest
// when the panel opens). Default (bytes) just relabels the limit presets.
export async function initUnitMode(){
  try{
    const c=((await api('get_config')).config||{}).nzbfast;
    // Same one fetch carries the other daemon-side display preferences:
    // History has to know its row count on FIRST paint, not whenever
    // someone happens to open Settings.
    if(c){
      applyHistColor(c.history_color_names!==false);
      applyChipColor(c.media_chip_color!==false, c.shape_chip_color!==false);
      if(typeof c.history_rows==='number' && c.history_rows!==HIST_ROWS){
        _set_HIST_ROWS(c.history_rows);
        renderHistory();
      }
    }
    if(c && !!c.unit_bits!==UNIT_BITS) applyUnitMode(!!c.unit_bits);
    else relabelLimitOptions();
  }catch(e){ relabelLimitOptions(); }
}

// §U9: the wall pill, named from live config rather than hardcoded.
// /wall is two surfaces in one - the poster grid over the local index,
// and the table you search and grab from, which asks your third-party
// indexer accounts and the spots your servers carry. Only the first
// goes away with the built-in indexer, so the pill goes away only when
// there is no second; and when it stays it has to stop saying "wall",
// because the wall is exactly the half that went. It is not merely that
// there is no local index to lay out - wall.html forces `view` to
// 'releases' whenever the built-in indexer is off, spots or no spots,
// so the poster grid is not on the page to be named.
//
// Spots used to buy the pill its old name back on the argument that
// they are promoted into the release index. They are, and that is why
// the pill survives on spots alone - but what they fill is the table,
// not the wall, so they get the same search-and-grab name the indexer
// accounts do.
//
// The stamped tokens this reads are the daemon's live answer at page
// render (ui_shell_state), and flipping the built-in indexer reloads
// the page, so there is no third state where the name and the config
// disagree. Runs before the catalogue fetch below, and again after, so
// a non-English page relabels too.
export function idxNavPill(){
  const a=document.getElementById('navWall');
  if(!a || IDX_ON || !(IDX_COUNT||SPOT_ON)) return;
  const lbl=document.getElementById('navWallLbl');
  if(lbl){ lbl.textContent=t('hdr.find','find'); lbl.removeAttribute('data-i18n'); }
  const tip=t('hdr.find.title','Search for releases and grab them');
  a.title=tip; a.setAttribute('data-i18n-title','hdr.find.title');
}
// How long a non-English page waits for its catalogue before booting in
// English. The catalogue is embedded in the binary, so it normally wins
// this race by a wide margin.
const CATALOGUE_WAIT_MS=500;

export function init_boot(){

if(LOCALE==='en'){
  // English is the inline source language: nothing to fetch, so the page
  // boots straight away, before the first frame.
  bootShell();
  startupPass();
  setTimeout(restoreAfterLangChange, 0);
  return;
}

// ---- i18n loader: non-English locales fetch their catalogue (embedded
// in the binary, so this is a local round-trip) and re-apply the static
// markup before the one-shot renders paint. It is started FIRST and
// awaited behind a short race, so the fast path renders translated text
// on the first pass - no English flash and no second startup API burst.
//
// RTL is stamped synchronously here, during initial script execution, so
// the first paint is already mirrored (no LTR flash). Canvas charts stay
// LTR by design - see the [dir=rtl] notes in the stylesheet.
document.documentElement.lang=LOCALE;
if(IS_RTL) document.documentElement.dir='rtl';

const cat=fetch('/i18n/'+LOCALE+'.json')
  .then(r=>r.ok?r.json():null)
  .catch(()=>null);
// A stalled fetch (proxy, flaky disk) must not hold the page hostage:
// past 500ms boot in English, and translate whatever is on screen when
// the catalogue finally lands.
const slow=new Promise(res=>setTimeout(()=>res(null), CATALOGUE_WAIT_MS));

Promise.race([cat, slow]).then(d=>{
  if(d){
    applyCatalogue(d);
    bootShell();
    startupPass();
    setTimeout(restoreAfterLangChange, 0);
    return;
  }
  // Fallback English boot right away. A late catalogue still applies
  // cleanly; the per-tick renders (queue, tiles, providers…) pick t() up
  // on their next pass, so this must NOT run the startup calls again.
  bootShell();
  startupPass();
  setTimeout(restoreAfterLangChange, 0);
  cat.then(late=>{ if(late) applyCatalogue(late); });
});
}

// Everything that paints in the source language and must see a catalogue
// that already landed - both boot paths call this after applyCatalogue().
function bootShell(){
  initUnitMode();
  injectHelp();
  idxNavPill();
}

// The one startup pass. It used to run twice for non-English locales (an
// English burst, then the same burst again once the catalogue arrived),
// doubling the daemon's first-load query load for no visible gain.
function startupPass(){
  // refreshWatchStatus too, not just loadWatchlist: the "Given up on"
  // list is built inside it, so without this it sat in English until
  // the 15 s poll came round.
  pollIdxStats(); loadWatchlist(); refreshWatchStatus(); loadBenchHist(); refreshUsage(); loadSetup();
  if(inSettings) loadSettings();
  tick();
}

// The catalogue, applied on top of a page that may already be painted:
// the static data-i18n text, then the bits that were built before it
// landed.
function applyCatalogue(d){
  _set_I18N(d||{});
  applyI18n();
  // §6 layout tooltips + Hidden bar were built before the catalogue
  // arrived - rebuild the translated bits. Both attributes, not just
  // the tooltip: every one of these controls set aria-label from its
  // English title at creation, and a re-stamp that only touches .title
  // leaves a screen reader announcing English on a translated page.
  const restamp=(sel,txt)=>document.querySelectorAll(sel).forEach(el=>{ el.title=txt; el.setAttribute('aria-label',txt); });
  restamp('.draghandle', t('layout.drag.title','move this card: drag it, or press the up and down arrow keys'));
  restamp('.cardhide', t('layout.hide.title','hide this card: bring it back from the Hidden bar at the bottom, or Settings → Interface → Reset layout'));
  restamp('.chgrip', t('chart.resize','Drag to make this chart taller or shorter'));
  restamp('.cardgrip[data-wired]', t('card.grip','Drag to make this list shorter or taller'));
  // Every card ? that carries a compound tooltip (row hint + manual
  // line) has no data-i18n-title for applyI18n to follow, so each is
  // rebuilt the way injectHelp composed it, off the same map.
  for(const [card,hint] of Object.entries(helpHints()))
    restamp('#'+card+' h3 a.hlp', hint+'\n'+t('hlp.title','Open the manual for this section'));
  colRelabel();   // table headings were named before the catalogue landed
  // Both of these are built entirely in JS, so the data-i18n pass
  // above reaches nothing in them. A rebuild restamps every title AND
  // every aria-label at once, which is what the per-selector restamps
  // above have to do by hand for the card tools.
  layoutModeSync();   // §6d: the Settings toggle's label + tooltip are JS-stamped
  installSync();      // its Safari hint is JS-stamped for the same reason
  renderHiddenBar();
  renderCardMgr();
  renderSndEvents(); fillVoices(); checkWelcome(); idxNavPill();
  // (The 📖 pill + ? links are already locale-aware via injectHelp/manualUrl.)
}

// The i18n loader above only fetches a catalogue for non-English locales;
// English is the inline source language. Both paths call
// restoreAfterLangChange themselves (see above) - the marker is one-shot,
// so whichever path runs first wins and a second call is a no-op.

/* Grow-only widths: why nothing next to a live readout moves.
 *
 * THE LOGIC OF THE SHIFTS. A container that sizes itself to its content
 * (an inline-flex pill, a flex item, a table column) is exactly as wide as
 * its current text. The text is live - a speed, a count, a clock, a status
 * word - so every time it gets longer or shorter ("9" -> "10", "Pause" ->
 * "Resume", "stalled" -> "17m 0s") the container resizes and everything
 * after it in the row is shoved sideways. CSS cannot say "as wide as the
 * widest value I will ever show" because it cannot know the values; the
 * per-site min-widths elsewhere in the sheet are guesses at it, and every
 * new readout needs its own guess.
 *
 * THE FIX, ONCE. Watch for text that changes and remember the widest
 * width each affected element has reached; never let it shrink below that
 * (min-width, in px). A readout then settles at its widest value and stays
 * put. It can still GROW (a value longer than any seen so far), once, and
 * then it never moves again.
 *
 * What it deliberately leaves alone:
 *  - block-level text that fills its line (nothing beside it to shove);
 *  - anything with overflow clipping / ellipsis (its width is its parent's);
 *  - flex-grow items (they absorb the slack by design);
 *  - long prose (> MAXLEN chars): sentences reflow, they are not readouts;
 *  - fixed/absolute overlays, form fields, canvases.
 * The memory is dropped when the layout genuinely changes (window resize,
 * zoom/density/language class flips), so a narrower viewport can shrink
 * things again.
 */
(function(){
  if(typeof document==='undefined'||typeof MutationObserver==='undefined') return;
  var MAXLEN=28, CAP=250;
  var tracked=new Map();            // element -> widest width seen (px)
  var pending=new Set(), raf=0;

  function pick(n){
    var e=n&&n.nodeType===3?n.parentElement:n;
    while(e&&e!==document.body&&e.nodeType===1){
      if(getComputedStyle(e).display==='inline'){ e=e.parentElement; continue; }
      return e;
    }
    return null;
  }
  function eligible(e,cs){
    if(!e||e===document.body||e===document.documentElement) return false;
    if(e.textContent.length>MAXLEN||!e.textContent.trim()) return false;
    if(e.closest('input,textarea,select,canvas,svg,[contenteditable],#toast,#tip,#ctxmenu,[hidden]')) return false;
    var pos=cs.position;
    if(pos==='fixed'||pos==='absolute') return false;
    if(cs.overflowX!=='visible'||cs.textOverflow==='ellipsis') return false;
    if(parseFloat(cs.flexGrow)>0) return false;
    var d=cs.display;
    if(d==='none'||d==='contents') return false;
    if(d.indexOf('inline')===0||d==='table-cell') return true;
    // A block is only a readout when it is an item in a flex/grid row.
    var p=e.parentElement; if(!p) return false;
    var pd=getComputedStyle(p).display;
    return pd.indexOf('flex')>=0||pd.indexOf('grid')>=0;
  }
  function flush(){
    raf=0;
    var n=0, list=Array.from(pending); pending.clear();
    for(var i=0;i<list.length&&n<CAP;i++){
      var e=list[i];
      if(!e.isConnected) continue;
      var cs=getComputedStyle(e);
      if(!eligible(e,cs)) continue;
      n++;
      var w=e.getBoundingClientRect().width;
      if(!(w>0)) continue;
      var seen=tracked.get(e)||0;
      if(w>seen+0.5){ tracked.set(e,w); e.style.minWidth=Math.ceil(w)+'px'; }
    }
  }
  function queue(n){
    var e=pick(n); if(!e) return;
    pending.add(e);
    if(!raf) raf=requestAnimationFrame(flush);
  }
  function reset(){
    tracked.forEach(function(_,e){ if(e.isConnected) e.style.minWidth=''; });
    tracked.clear();
  }

  var mo=new MutationObserver(function(muts){
    for(var i=0;i<muts.length;i++){
      var m=muts[i];
      if(m.type==='characterData') queue(m.target);
      else if(m.type==='childList'){
        // a node replaced inside a container: the container is the readout
        if(m.target.nodeType===1) queue(m.target);
      }
    }
  });
  function start(){
    mo.observe(document.body,{subtree:true,childList:true,characterData:true});
    // Layout genuinely changed: forget what we remembered.
    var t=0;
    window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(reset,250); });
    new MutationObserver(reset).observe(document.documentElement,{attributes:true,attributeFilter:['lang','dir']});
    // Density flips change every font size; other body classes (paused,
    // speed-in-bar...) are state, not layout, and must NOT reset anything.
    var dense=document.body.classList.contains('dense');
    new MutationObserver(function(){
      var d=document.body.classList.contains('dense');
      if(d!==dense){ dense=d; reset(); }
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
  }
  if(document.body) start(); else document.addEventListener('DOMContentLoaded',start);
})();
