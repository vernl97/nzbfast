// Dashboard module: appearance (auto-modularized from web/dashboard.html)
import { authHeaders } from '../shared/auth.js';
import { applySafeCssDecl, mountMarkup } from '../shared/dom.js';
import { drawerFooter } from './queue-actions.js';
import { slotLabel } from './watchlist.js';
import { fmtBytes, fmtEta, fmtMB, fmtSize } from './charts.js';
import { actArgs, api, applyMotion, busy, clearCssCache, css, esc, fetchFail, isTail, jobBase, key, lastStats, refreshPalette, rowKeys, setHtml, t, tErr, tStatus } from './core.js';
import { renderQueue, whyslowBlock } from './indexer-logs.js';
import { previewMode, toast } from './upload.js';
import { applyDensity, layoutPrefs, redrawCanvases, renderCardMgr, speedPos } from './layout.js';
import { modalOpen } from './modals.js';
import { altOfferBlock, altSwitchBlock } from './history.js';
import { probeHtml } from './preview.js';
import { dupHeld, forceBlock, healthDetail, insBlock, mediaWarnBlock, storagePauseBlock } from './queue.js';
import { drawAllCharts } from './servers.js';
import { renderPresetState } from './setup.js';
import { escA, syncDependentRows } from './settings.js';

// Detail drawer body: live per-file progress + verify + per-server
// contribution for the ACTIVE download; identity + priority control for
// queued items. Rebuilt from lastStats each tick while open.
// ---- Run state: stop and restart -----------------------------------
//
// The settings above have said "applies after restart" for a long time
// while offering no way to restart, which meant a terminal. Both actions
// POST (see api()'s note): stopping the engine from a link prefetch would
// be a poor joke.
export function showStopped(title, body){
  document.getElementById('stoppedTitle').textContent=title;
  mountMarkup(document.getElementById('stoppedBody'), body);
  document.getElementById('stopped').classList.add('on');
  // Terminal: the daemon is gone and the page behind this is now a
  // museum piece, so the keyboard stays in here with the only button
  // that does anything.
  modalOpen(document.querySelector('#stopped .box'));
}

export async function stopDaemon(btn){
  if(!confirm(t('stop.confirm','Stop nzbfast?\n\nAnything downloading stops and picks up where it left off next time you start it.'))) return;
  await busy(btn,t('busy.stopping','Stopping…'), async()=>{
    const j=await api('shutdown','',undefined,true);
    if(j && j.status===false){ toast(tErr(j.error)||j.error||t('err.rejected','rejected'),true); return; }
    showStopped(t('stop.done.title','nzbfast has stopped'),
      esc(t('stop.done.body','Start it the way you normally do and this page will work again. If it runs under Docker or as a service, it has probably restarted already.')));
  });
}

export async function restartDaemon(btn){
  if(!confirm(t('restart.confirm','Restart nzbfast?\n\nAnything downloading stops and picks up where it left off.'))) return;
  await busy(btn,t('busy.restarting','Restarting…'), async()=>{
    const j=await api('restart_daemon','',undefined,true);
    if(j && j.status===false){
      // The one platform that cannot do this in place.
      if(j.error==='restart-unsupported'){
        document.getElementById('restartNote').textContent=
          t('restart.windows','Not available on Windows - use the nzbfast icon in the system tray.');
        return;
      }
      toast(tErr(j.error)||j.error||t('err.rejected','rejected'),true);
      return;
    }
    showStopped(t('restart.wait.title','Restarting…'),
      esc(t('restart.wait.body','This page reloads by itself once nzbfast is back.')));
    // Poll until it answers again, then reload. Bounded: if it does not
    // come back, say so rather than spinning forever.
    for(let i=0;i<40;i++){
      await new Promise(r=>setTimeout(r,1000));
      try{
        const r=await fetch(`/api?mode=version&output=json`, {headers: authHeaders(key, false)});
        if(r.ok){ location.reload(); return; }
      }catch(e){/* still down */}
    }
    showStopped(t('restart.slow.title','nzbfast has not come back'),
      esc(t('restart.slow.body','It did not answer within 40 seconds. Check the terminal or log it was started from.')));
  });
}


// ---- Appearance (browser-local; the pre-paint script in <head> applies
// these on load, this half is the live editing).
//
// The contrast readout is the point of the whole card, not decoration.
// The light theme shipped with status colours at 1.8-3.0:1 against white
// for months without anyone noticing, and a free-form accent picker is a
// loaded gun for exactly that mistake. So every pick is measured against
// WCAG 2.1 and said out loud.

// sRGB relative luminance, per WCAG 2.1. The /12.92 vs gamma split is
// the specified curve, not an approximation of it.
export function relLum(hex){
  const c=[1,3,5].map(i=>parseInt(hex.substr(i,2),16)/255)
    .map(v=>v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4));
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];
}

export function contrastRatio(a,b){
  const l1=relLum(a),l2=relLum(b);
  return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
}

// Resolve a CSS custom property to #rrggbb.
//
// getComputedStyle returns custom properties AS AUTHORED - it does not
// normalise them the way it does real colour properties. So `--bg:#000`
// comes back as the string "#000" and a color-mix() comes back as the
// whole color-mix() expression. Parsing that by hand meant the
// high-contrast theme (which is written in 3-digit hex) returned null and
// threw the readability report.
//
// Instead, let the engine do it: assign the value to a real element's
// `color` and read it back, which IS normalised to rgb().
export let _probeEl=null;

export function cssColor(name){
  const raw=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if(!raw) return null;
  if(!_probeEl){
    _probeEl=document.createElement('span');
    applySafeCssDecl(_probeEl, 'position:absolute;left:-9999px;top:-9999px');
    document.body.appendChild(_probeEl);
  }
  _probeEl.style.color='';
  _probeEl.style.color=raw;
  // An invalid value leaves the property untouched, so an unparseable
  // colour reads back as whatever was there before - guard by clearing
  // first and treating an empty result as failure.
  const v=getComputedStyle(_probeEl).color;
  const m=v&&v.match(/rgba?\(([^)]+)\)/);
  if(!m) return null;
  const p=m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
  if(p.length<3||p.some(isNaN)) return null;
  return '#'+p.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
}

export function setTheme(v){
  const r=document.documentElement;
  if(v==='auto'){ r.removeAttribute('data-theme'); localStorage.removeItem('nzbfastTheme'); }
  else { r.setAttribute('data-theme',v); localStorage.setItem('nzbfastTheme',v); }
  // ...and the browser's own chrome around the page. The pre-paint script
  // set it from what was stored; this is the same call for the choice
  // made just now, so the title bar of an installed window changes with
  // the page rather than at the next load.
  syncThemeColor();
  // The theme changes what the accent is measured against, and repaints
  // the charts' palette - which is read from the tokens at draw time, so
  // they need both a fresh palette and a redraw to show it.
  refreshPalette(); drawAllCharts(0);
  updateContrastReport();
}

// The tokens snippet owns the meta tags (it is shared with the wall and
// the manuals); this is the one call site on this page's side, wrapped so
// an older cached tokens block cannot throw here.
export function syncThemeColor(){
  const w=/** @type {Window & {nzbfastSyncThemeColor?: () => void}} */(window);
  try{ if(w.nzbfastSyncThemeColor) w.nzbfastSyncThemeColor(); }catch(_){}
}

// "Auto" follows the OS through a prefers-color-scheme media query, which
// mutates no attribute: without this the css() token cache would keep the
// previous mode's colours in the charts until a reload.
try{
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', ()=>{
    clearCssCache();
    refreshPalette();
    redrawCanvases();
  });
}catch(_){}

export function setAccent(v){
  const r=document.documentElement;
  if(!v){
    r.removeAttribute('data-accent'); r.style.removeProperty('--user-acc');
    localStorage.removeItem('nzbfastAccent');
  } else if(/^#[0-9a-f]{6}$/i.test(v)){
    r.style.setProperty('--user-acc',v); r.setAttribute('data-accent','1');
    localStorage.setItem('nzbfastAccent',v);
  }
  const el=/** @type {HTMLInputElement} */(document.getElementById('s_accent'));
  if(el&&v) el.value=v;
  // The accent can be one of the identity tokens' source, so the charts'
  // palette moves with it too.
  refreshPalette(); drawAllCharts(0);
  updateContrastReport();
}

// Interface scale. Drives `zoom` through --ui-zoom (the rule lives with
// the shared tokens, so the wall scales too); the root font-size this
// used to set moved nothing, because every size on this page is px.
export function setFontScale(v){
  const n=Math.min(140,Math.max(80,parseInt(v,10)||100));
  if(n===100) document.documentElement.style.removeProperty('--ui-zoom');
  else document.documentElement.style.setProperty('--ui-zoom',(n/100).toFixed(2));
  if(n===100) localStorage.removeItem('nzbfastFontScale');
  else localStorage.setItem('nzbfastFontScale',(n/100).toFixed(2));
  const s=/** @type {HTMLInputElement} */(document.getElementById('s_fontscale')); if(s) s.value=String(n);
  const p=document.getElementById('fontPct'); if(p) p.textContent=n+'%';
}

// ---- §Stage6 appearance studio -------------------------------------
// Every option here is a LAYER over the chosen theme: an attribute on
// <html> that the shared token file styles. Changing theme therefore
// keeps your shape, spacing, palette and typeface, which is the whole
// point of separating them.
//
// The keys are listed once, here, and everything else - apply, export,
// import, reset - is driven off that list, so adding an option later
// means adding one entry rather than touching four functions.
export const LOOK_ATTRS = {Corners:'corners', Border:'border', Palette:'palette',
                    Motion:'motion', Font:'font'};

export const LOOK_COLORS = {userbg:'--user-bg', usersurface:'--user-surface', userfg:'--user-fg'};

export const LOOK_KEYS = ['nzbfastTheme','nzbfastAccent','nzbfastFontScale','nzbfastDensity',
  ...Object.keys(LOOK_ATTRS).map(k=>'nzbfast'+k), ...Object.keys(LOOK_COLORS).map(k=>'nzbfast'+k)];

// The two older boolean flags spell the same thing under different
// names, and they are what `applyDensity` actually reads to put
// `compact` and `dense` on the body. Left out of the list above, Reset
// Appearance cleared `uiCompact` and not `uiDense`, so factory defaults
// came back as the dense grid without the compact spacing it is built
// to sit on, and an exported Dense look arrived somewhere else as
// neither (review sweep 7, M8). Everything that owns the whole look -
// export, import, reset - drives off LOOK_ALL.
export const LOOK_FLAGS = ['uiCompact','uiDense'];

export const LOOK_ALL = LOOK_KEYS.concat(LOOK_FLAGS);


export function setLook(key, value){
  // Any look write can move the user off a preset, so the indicator is
  // refreshed from here rather than from each individual control.
  setTimeout(renderPresetState, 0);
  const r=document.documentElement, attr=LOOK_ATTRS[key];
  if(key==='Density'){
    if(value==='comfortable'){ localStorage.removeItem('nzbfastDensity'); r.removeAttribute('data-density'); }
    else { localStorage.setItem('nzbfastDensity', value); r.setAttribute('data-density', value); }
    applyDensity();
  } else if(value){ localStorage.setItem('nzbfast'+key, value); r.setAttribute('data-'+attr, value); }
  else { localStorage.removeItem('nzbfast'+key); r.removeAttribute('data-'+attr); }
  if(key==='Palette'){ refreshPalette(); paletteSwatch(); }
  // Any look write can move the tokens css() caches (palette, spacing,
  // font scale): drop them so the next canvas frame reads the new theme
  // instead of the previous one's colours.
  clearCssCache();
  // The CSS half of Movement is the attribute set just above; this is the
  // other half, and without it the glide and the speed tween carried on
  // until the page was reloaded (GH #87).
  if(key==='Motion') applyMotion();
  // Charts read their colours through css(), so they must be redrawn to
  // pick up a new palette - and a shape or spacing change resizes them.
  // Via redrawCanvases so the usage chart is included; it used to be left
  // on the old palette here.
  redrawCanvases();
  updateContrastReport();
}

export function setLookColor(which, value){
  const r=document.documentElement;
  if(!/^#[0-9a-f]{6}$/i.test(value||'')) return;
  localStorage.setItem('nzbfast'+which, value);
  r.style.setProperty(LOOK_COLORS[which], value);
  r.setAttribute('data-'+which,'1');
  // A custom background is what the page now paints, so it is what the
  // chrome around it must paint too.
  if(which==='userbg') syncThemeColor();
  updateContrastReport(); refreshPalette(); drawAllCharts(0);
}

export function clearLookColors(){
  const r=document.documentElement;
  for(const k of Object.keys(LOOK_COLORS)){
    localStorage.removeItem('nzbfast'+k);
    r.style.removeProperty(LOOK_COLORS[k]);
    r.removeAttribute('data-'+k);
  }
  syncThemeColor();
  loadLookControls(); updateContrastReport(); refreshPalette(); drawAllCharts(0);
}

export function paletteSwatch(){
  const el=document.getElementById('paletteSwatch'); if(!el) return;
  el.replaceChildren();
  // Pure preview of the colours the charts will use: the select beside it
  // already names the palette, so these are decoration and stay out of
  // the accessibility tree rather than reading as six blank items.
  el.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){
    const d=document.createElement('i');
    applySafeCssDecl(d, 'width:14px;height:14px;border-radius:var(--radius-sm);display:inline-block;background:'+css('--p'+i));
    el.appendChild(d);
  }
}

// Reflect what is stored, so the card always shows the truth.
export function loadLookControls(){
  const g=id=>document.getElementById(id);
  const den=/** @type {HTMLSelectElement} */(g('s_density'));
  if(den) den.value=localStorage.nzbfastDensity==='spacious'?'spacious':'comfortable';
  const sp=/** @type {HTMLSelectElement} */(g('s_speedpos'));
  if(sp) sp.value=speedPos();
  const fg=/** @type {HTMLInputElement} */(g('s_fillgaps'));
  if(fg) fg.checked=layoutPrefs().balance===true;
  for(const [key,attr] of Object.entries(LOOK_ATTRS)){
    const el=/** @type {HTMLSelectElement} */(g('s_'+attr)); if(el) el.value=localStorage.getItem('nzbfast'+key)||'';
  }
  for(const k of Object.keys(LOOK_COLORS)){
    const el=/** @type {HTMLInputElement} */(g('s_'+k)); if(!el) continue;
    const v=localStorage.getItem('nzbfast'+k);
    // A colour input cannot show "unset", so an untouched one shows what
    // the theme is currently using - which is what it would set anyway.
    el.value = v || cssColor(k==='userbg'?'--bg':k==='usersurface'?'--surface':'--fg') || '#000000';
  }
  paletteSwatch();
}

export function exportLook(){
  const look={};
  for(const k of LOOK_ALL) if(localStorage.getItem(k)!==null) look[k]=localStorage.getItem(k);
  // v2 carries the density flags. A v1 file could not describe them, so
  // it imports as the shipped spacing rather than as whatever the
  // receiving browser happened to be set to.
  const blob={nzbfast:'appearance', v:2, look, layout:localStorage.layoutPrefs||null};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(blob,null,1)],{type:'application/json'}));
  a.download='nzbfast-appearance.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
}

export async function importLook(input){
  const f=input.files&&input.files[0]; input.value='';
  if(!f) return;
  try{
    const j=JSON.parse(await f.text());
    if(j.nzbfast!=='appearance') throw new Error('shape');
    // Only keys we own are written back: an imported file must not be
    // able to set arbitrary localStorage on this origin.
    for(const k of LOOK_ALL) localStorage.removeItem(k);
    // An imported look is not one of our presets. Left behind, the two
    // keys make Settings claim a preset the file never named.
    localStorage.removeItem('nzbfastPreset'); localStorage.removeItem('nzbfastPresetSig');
    for(const [k,v] of Object.entries(j.look||{}))
      if(LOOK_ALL.includes(k) && typeof v==='string' && v.length<64) localStorage.setItem(k,v);
    // A file that names no layout describes the shipped one, so the
    // receiving browser's own arrangement goes with it. Skipping the
    // write instead left the recipient's cards under the sender's
    // palette - a hybrid the file never described (review sweep 7, M8).
    if(typeof j.layout==='string') localStorage.layoutPrefs=j.layout;
    else localStorage.removeItem('layoutPrefs');
    toast(t2('toast.lookimported','Appearance loaded. Reloading…'));
    setTimeout(()=>location.reload(), 600);
  }catch(_){ toast(t2('toast.looknotours',"That file isn't an nzbfast appearance file."), true); }
}

export function resetAppearance(){
  setTheme('auto'); setAccent(''); setFontScale(100);
  for(const k of LOOK_ALL) localStorage.removeItem(k);
  localStorage.removeItem('layoutPrefs');
  // The preset identity goes with the look it named. Left behind, the
  // fingerprint no longer matches anything and factory defaults read
  // back as "Dense (modified)" (review sweep 6, N10).
  localStorage.removeItem('nzbfastPreset'); localStorage.removeItem('nzbfastPresetSig');
  toast(t2('toast.lookreset','Appearance reset to defaults.'));
  setTimeout(()=>location.reload(), 500);
}

// `t` is taken as a local in places above; this alias keeps the helper
// reachable from them without shadowing surprises.
export const t2=(k,d,v)=>t(k,d,v);

// Measure the pairs a reader actually has to read, and say which fail.
export function updateContrastReport(){
  const box=document.getElementById('contrastReport');
  if(!box) return;
  const bg=cssColor('--bg'), card=cssColor('--surface');
  const pairs=[
    ['--fg',bg,t('set.look.p.body','body text')],
    ['--dim',bg,t('set.look.p.dim','secondary text')],
    ['--acc',card,t('set.look.p.acc','links and buttons')],
    ['--ok',card,t('set.look.p.ok','success text')],
    ['--warn',card,t('set.look.p.warn','warning text')],
    ['--bad',card,t('set.look.p.bad','error text')],
  ];
  const rows=pairs.map(([v,against,label])=>{
    const c=cssColor(v);
    if(!c||!against) return '';
    const r=contrastRatio(c,against);
    // 4.5:1 is the WCAG AA floor for body-size text; 7:1 is AAA.
    const cls=r>=4.5?'ok':(r>=3?'warn':'bad');
    const verdict=r>=7?t('set.look.aaa','excellent'):r>=4.5?t('set.look.aa','fine')
      :r>=3?t('set.look.large','only readable at large sizes'):t('set.look.fail','too low to read');
    return `<div data-s="display:flex;gap:8px;align-items:center;margin:2px 0">
      <span aria-hidden="true" data-s="display:inline-block;width:11px;height:11px;border-radius:var(--radius-sm);background:${c};border:1px solid var(--line)"></span>
      <span data-s="min-width:150px">${esc(label)}</span>
      <span class="${cls}" data-s="font-variant-numeric:tabular-nums">${r.toFixed(1)}:1</span>
      <span class="dim">${esc(verdict)}</span></div>`;
  }).join('');
  const worst=Math.min(...pairs.map(([v,against])=>{
    const c=cssColor(v); return (c&&against)?contrastRatio(c,against):99;
  }));
  const warn=document.getElementById('accentWarn');
  if(warn){
    const a=cssColor('--acc');
    const ar=(a&&card)?contrastRatio(a,card):99;
    warn.textContent=ar<4.5?t('set.look.accent.warn','hard to read on this background'):'';
    warn.className=ar<4.5?'bad':'';
  }
  mountMarkup(box, rows+(worst<4.5
    ? `<div class="warn u-mt-6px">${esc(t('set.look.somefail','Some text on this setting falls below the readable minimum. Pick a different accent, or switch theme.'))}</div>`
    : `<div class="ok u-mt-6px">${esc(t('set.look.allpass','Every pair clears the readable minimum.'))}</div>`));
}

// Reflect the stored values into the controls when Settings first opens.
export function initAppearanceControls(){
  const th=localStorage.getItem('nzbfastTheme')||'auto';
  const t1=/** @type {HTMLSelectElement} */(document.getElementById('s_theme')); if(t1) t1.value=th;
  const acc=localStorage.getItem('nzbfastAccent');
  const ai=/** @type {HTMLInputElement} */(document.getElementById('s_accent'));
  if(ai) ai.value=(acc&&/^#[0-9a-f]{6}$/i.test(acc))?acc:(cssColor('--acc')||'#4da3ff');
  const f=Math.round((parseFloat(localStorage.getItem('nzbfastFontScale'))||1)*100);
  const fs=/** @type {HTMLInputElement} */(document.getElementById('s_fontscale')); if(fs) fs.value=String(f);
  const fp=document.getElementById('fontPct'); if(fp) fp.textContent=f+'%';
  updateContrastReport();
  // Opening Settings is the manager's cue to redraw: a card may have
  // been hidden or compacted from the dashboard since it was last built.
  renderCardMgr();
  if(typeof syncDependentRows==='function') syncDependentRows();
}

// How the clients that name themselves are spelt. Display only - the
// daemon classifies off the User-Agent's leading token, so a client
// missing from here is still named, just in lower case.
export const API_CLIENT_NAMES={sonarr:'Sonarr',radarr:'Radarr',lidarr:'Lidarr',readarr:'Readarr',
  whisparr:'Whisparr',prowlarr:'Prowlarr',nzbhydra2:'NZBHydra2',sabnzbd:'SABnzbd',
  nzbget:'NZBGet',nzb360:'nzb360',lunasea:'LunaSea',nzbunity:'NZB Unity',curl:'curl'};

// Job origin as something a person would say. An RSS origin carries its
// feed URL after a colon, and an API origin the client that sent the
// job, so each is named rather than lumped in with every other one.
export function originLabel(o){
  if(o.startsWith('arr:')){
    // A proper noun, so it is returned verbatim rather than through a
    // catalogue - no translation, and none of the 28 need touching. The
    // token is attacker-controlled, but the daemon has already reduced
    // it to [a-z0-9-] and the caller escapes.
    const c=o.slice(4);
    return API_CLIENT_NAMES[c]||c.charAt(0).toUpperCase()+c.slice(1);
  }
  if(o.startsWith('rss:')){
    const u=o.slice(4);
    let host=u;
    try{ host=new URL(u).hostname.replace(/^www\./,''); }catch(e){}
    return t('origin.rss','RSS feed ({h})',{h:host});
  }
  // A watchlist grab names WHICH of your items matched, and for which
  // slot and quality - three fields after the colon, in the order the
  // daemon writes them (slot, quality, title) and rendered title-first
  // because that is the one a person recognises. The daemon strips the
  // separator out of all three, so the split cannot be fooled by a show
  // called "A|B". slotLabel is the watchlist panel's own renderer, so
  // "S02E03", a daily's air date and a category key's last segment all
  // read in the drawer exactly as they do there, and a film's slot
  // renders as nothing - "movie" beside a film's own name is noise. A
  // record from before this landed carries the bare `watchlist` and
  // falls through to the map below, which is why nothing migrated.
  if(o.startsWith('watchlist:')){
    const p=o.slice(10).split('|');
    const d=[p.slice(2).join('|'),slotLabel(p[0]).trim(),p[1]||''].filter(Boolean).join(' · ');
    return d?t('origin.watchlistdetail','your watchlist ({d})',{d:d})
      :t('origin.watchlist','your watchlist');
  }
  // An unknown token renders as NOTHING rather than as itself: a record
  // from before the field existed, or from a newer daemon, must not put
  // an internal word in front of the user. Callers skip the empty label.
  return {dashboard:t('origin.dashboard','this dashboard'),
    watch:t('origin.watch','watched folder'),
    arr:t('origin.arr','Sonarr, Radarr or similar'),
    url:t('origin.url','a link you opened'),
    wall:t('origin.wall','the wall'),
    nzblnk:t('origin.nzblnk','an nzblnk link you pasted'),
    watchlist:t('origin.watchlist','your watchlist'),
    spot:t('origin.spot','a Spotnet post'),
    indexer:t('origin.indexer','an indexer search'),
    // TODO 280: the container post's child. No entry in ORIGIN_ICON, so
    // it gets the drawer line and no row glyph - the fact is worth a
    // sentence and does not need a mark of its own.
    refeed:t('origin.refeed','a download that contained it'),
    'failure-link':t('origin.failurelink','automatic replacement for a failed download')}[o]||'';
}

// The row's glance-size version of the same fact: one glyph, with the
// sentence in the tooltip. Same idiom as the media/shape chips beside
// it, but dim and tiny - it must never compete with the name. Jobs
// added from this dashboard get no glyph at all: that is the normal
// case, and marking it would just be noise.
// These are sprite icons rather than the emoji they replaced, for the
// reason the sprite itself was built: an emoji renders differently on
// every OS, cannot take the page's colour, and several of these had to
// carry meaning at 11 px.
export const ORIGIN_ICON={watch:'i-o-folder',arr:'i-o-app',watchlist:'i-o-star',rss:'i-o-rss',
  url:'i-o-link',nzblnk:'i-o-link',wall:'i-wall',spot:'i-o-pin',indexer:'i-search',
  'failure-link':'i-o-retry'};

// Per-sender glyphs for API-added jobs (issue #31). Every app that posts
// over the API used to land on one robot, so a Sonarr grab and a Radarr
// grab were indistinguishable in history - which is the whole reason to
// have the badge. Neutral shapes for the KIND of library each app keeps,
// deliberately NOT the projects' own logos: we do not ship anyone else's
// mark, and the tooltip already names them. A sender with no shape of its
// own falls back to the generic API glyph rather than to nothing, so a
// self-named client is still visibly "some app", not "the dashboard".
export const ARR_ICON={sonarr:'i-o-tv',radarr:'i-o-film',lidarr:'i-o-music',readarr:'i-o-book',
  whisparr:'i-o-cam',prowlarr:'i-o-hub',nzbhydra2:'i-o-funnel',sabnzbd:'i-o-inbox',
  nzbget:'i-o-inbox',nzb360:'i-o-phone',lunasea:'i-o-phone',nzbunity:'i-o-window',
  curl:'i-o-term'};

export function originIcon(o){
  if(!o||o==='dashboard') return '';
  if(o.startsWith('arr:')) return ARR_ICON[o.slice(4)]||ORIGIN_ICON.arr;
  return ORIGIN_ICON[o.split(':')[0]]||'';
}

// Reusable sprite icon helper (icons live in web/ui-tokens.html).
export function svgIc(name, cls){
  return `<svg class="ic${cls?' '+cls:''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

// The bare mark, for places that print the origin's name beside it - the
// drawers - so the row badge and the sentence teach each other.
export function originIconHtml(o){
  const ic=originIcon(o);
  return ic?`<svg class="ic oic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${ic}"/></svg> `:'';
}

export function originGlyph(o){
  const ic=originIcon(o);
  const l=o?originLabel(o):'';
  if(!ic||!l) return '';
  return ` <span class="obadge" title="${escA(t('drawer.source','Source')+' '+l)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${ic}"/></svg></span>`;
}

// "Create report" lived in history's ⋯ menu and nowhere else. A menu
// item is found by people already looking for it, and this is the one
// thing worth sending when a download goes wrong - so it was the least
// discoverable feature we have.
//
// The daemon's job_report reads the queue store as well as history, so
// this works on a job that is still downloading - which is when the
// report is worth most, and the state history could never offer.
export function reportBtn(s){
  return `<button class="ghost mini" title="${escA(t('rep.what','Copies a diagnostic summary (job details, server usage, NZB contents, and logs) to the clipboard. Credentials and API keys are redacted, and home paths are shortened to ~.'))}" data-act="create-report" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('report')} ${esc(t('menu.report','Create report'))}</button>`;
}

export function reportBlock(s){
  return `<div class="dsec">${reportBtn(s)}</div>`;
}

// ---------------------------------------------------------------------
// TODO 274: the drawer's file list, read from the per-file API
// ---------------------------------------------------------------------
// `mode=get_files` lists what the POST CONTAINS - one row per file the
// NZB declares, in NZB order, with a stable opaque handle each. That is
// the question the drawer is opened to ask ("what is in this download,
// and how much of each do I have"), and it is the only listing of the
// two that can answer a job which has not started yet. The extractor's
// writer list underneath answers a different question - how far through
// writing each OUTPUT file the unpack is, which for a RAR set is the
// payload names and not the volumes - so both are kept and each one
// says which it is. They were one unlabelled list before, and it was
// the second question wearing the first one's heading.
//
// Cadence. The ACTIVE job's table is built once at job start and read
// without taking a lock, so re-asking on a slow tick costs nothing. A
// QUEUED job is answered by PARSING its spooled .nzb on the request
// thread, so that one is fetched exactly once and never re-polled - and
// it does not need to be, since an NZB's contents do not change. The
// moment the job starts, `live` flips and the fetch above takes over
// with a table to read instead of a file to parse.
export const JOBFILES={};
                         // nzo_id -> {at, j, busy}
export const JF_FOLD={rec:new Set(), all:new Set(), health:new Set(), why:new Set()};
 // per-job: repair set, long list, pre-flight details, whyslow details
export const JF_CAP=6;
                            // payload rows before "show all"
export function jfFetch(id, live, tail){
  const e=JOBFILES[id]||(JOBFILES[id]={});
  if(e.busy) return;
  if(e.at&&(!live||performance.now()-e.at<2500)) return;
  e.busy=true;
  // The catch is load-bearing rather than tidy: `busy` is what stops a
  // second request going out, so a rejection that skipped the clear
  // would leave this job's listing stuck on "reading…" for the life of
  // the page with nothing to say why. api() answers a dead daemon with
  // a body rather than a throw, so this arm is for the auth handoff it
  // awaits ahead of the request.
  api('get_files',`&value=${encodeURIComponent(id)}`)
    .catch(()=>fetchFail())
    .then(j=>{
      e.busy=false; e.j=j;
      // Stamped only on an answer that CARRIES a listing. A body with no
      // `files` key at all never reached a working daemon (the daemon's
      // own "unknown nzo_id" refusal carries an empty one), and stamping
      // that would freeze a queued job's drawer on "reading…" for good,
      // since that side is fetched exactly once.
      if(j&&j.files) e.at=performance.now();
      // The queue re-renders on the 1 Hz tick, which repaints a live row
      // for free; a queued one is never re-fetched, so it needs the nudge.
      const box=document.getElementById('jf-'+id);
      if(box) setHtml(box, jfBody(id, live, tail));
    });
}

// The engine's own word for the row, which is the precise one - `status`
// beside it is held to SAB's three words for clients and says less.
// "deferred" is a CHOICE rather than damage (a skipped sample, a volume
// identified as recovery data while it arrived), so it must not read as
// a fault; "damaged" is the one that does.
// "at destination" is §296's, and it is a LATER stage than "done"
// rather than a rival to it: the file is finished AND already copied to
// the completed folder, so it is usable now while the rest of the pack
// is still arriving - which is the only question a user watching a slow
// season pack is actually asking. Not "moved": the download folder
// still holds the original until the job settles (PAR2 repair reads
// every file of the set), and a word that sent someone looking in the
// wrong folder would be worse than no word.
export const JF_STATE={queued:['drawer.fs.queued','waiting'], active:['drawer.fs.active','downloading'],
  complete:['drawer.fs.complete','done'], deferred:['drawer.fs.deferred','skipped'],
  damaged:['drawer.fs.damaged','damaged'], recovery:['drawer.fs.recovery','repair data'],
  published:['drawer.fs.published','at destination']};

export function jfState(w){ const e=JF_STATE[w]; return e?t(e[0],e[1]):(w||''); }

export function jfRow(id,f,live,bare){
  // `bytes_total` and not `bytes`: get_files answers SAB's spelling with
  // SAB's TYPE, which is a "%.2f" string, so the numeric reading has a
  // key of its own beside it (the same split `mbleft`/`bytes_left`
  // already has). `+f.bytes` still coerces correctly and is kept as the
  // fallback for a daemon older than 31 Aug 2026.
  const b=+f.bytes_total||+f.bytes||0, left=Math.max(0,Math.min(b,+f.bytes_left||0)), got=b-left;
  const st=f.state||f.status||'';
  // A tail job the daemon can no longer describe (see jfBody): the name
  // and the declared size are the only two things in this row that are
  // still true. Everything else would be the NZB's "nothing has started
  // yet" reading of a job that has finished downloading - an empty bar
  // and the word "waiting" against a file that is already on the disk -
  // so the row says less rather than something false.
  if(bare) return `<div class="drow${f.recovery?' jfrec':''}">
    <span class="dname" title="${escA(f.filename||'')}">${esc(f.filename||'')}</span>
    <span class="dim mono nowrap" data-s="margin-inline-start:auto">${fmtSize(b)}</span></div>`;
  // Offer the promote only where the queue could honour it: the running
  // job, something still owed, and a row that HAS queued articles. A
  // row whose state is "recovery" has no slot at all - the plan never
  // queued it, and the API refuses it in those words - so a button there
  // would be a control that always fails.
  const can=live&&left>0&&st!=='recovery'&&st!=='deferred';
  return `<div class="drow${f.recovery?' jfrec':''}">
    <span class="dname" title="${escA(f.filename||'')}">${esc(f.filename||'')}</span>
    <div class="bar"><i data-s="width:${(b?100*got/b:0).toFixed(1)}%"></i></div>
    <span class="dim mono nowrap">${got>0&&left>0?fmtSize(got)+' / '+fmtSize(b):fmtSize(b)}</span>
    <span class="jfst dim">${esc(jfState(st))}</span>`+
    (can?`<button class="ghost mini jfpr" title="${escA(t('drawer.files.promote','Download this file next'))}" aria-label="${escA(t('drawer.files.promote','Download this file next'))}"
      data-act="promote-file" data-stop="1" data-args="${actArgs(id,f.nzf_id||f.id||'')}">${svgIc('arrow-up')}</button>`:'')+
  `</div>`;
}

export function jfBody(id,live,tail){
  const head=`<div class="jfhead">${esc(t('drawer.files.head','Files'))}`;
  const j=(JOBFILES[id]||{}).j;
  // No answer yet, or an answer with no listing in it (the daemon was
  // unreachable): the same "still reading" line either way, because a
  // one-second network hiccup must not read as "this post is empty".
  if(!j||!j.files) return `${head}</div><div class="dim u-fs-sm">${esc(t('drawer.readingfiles','reading file list…'))}</div>`;
  if(!j.files.length) return `${head}</div><div class="dim u-fs-sm">${esc(t('drawer.files.empty','No files are listed for this download.'))}</div>`;
  // The repair set can be half the rows of a post and is not what
  // anyone opened the drawer to read, so it folds - counted rather than
  // hidden, because a listing that silently omits it does not describe
  // the post.
  const rec=j.files.filter(f=>f.recovery), pay=j.files.filter(f=>!f.recovery);
  // Which of the two answers this is. A job with a plan - running, or
  // one whose tail the daemon still holds the counters for - reports
  // per-segment figures on every row; a job answered from its spooled
  // .nzb reports names, sizes and nothing else, and its rows all read
  // "queued". That is the truth for a job waiting to start and a lie
  // for one that is repairing, so in the TAIL the rows go bare instead.
  // Rare by construction - the daemon retires a run's table into the
  // tail rather than dropping it - and this is what it looks like when
  // it happens anyway, a daemon restarted mid-tail being the case to
  // picture.
  const bare=!!tail&&!j.files.some(f=>'segments_remaining' in f);
  const done=bare?0:pay.filter(f=>{
    const b=+f.bytes_total||+f.bytes||0, left=Math.max(0,Math.min(b,+f.bytes_left||0));
    const st=f.state||f.status||'';
    return st==='complete'||st==='published'||(b>0&&left===0);
  }).length;
  // Summary first, so a pack of twenty "waiting" rows reads as one fact.
  const totB=pay.reduce((a,f)=>a+(+f.bytes_total||+f.bytes||0),0);
  const waiting=bare?0:pay.filter(f=>{
    const b=+f.bytes_total||+f.bytes||0, left=Math.max(0,Math.min(b,+f.bytes_left||0));
    return (f.state||f.status||'')==='queued' && left>=b;
  }).length;
  const sum=pay.length?` · ${pay.length}`+(bare?'':
    (done>0?` · ${done} ${esc(jfState('complete'))}`:'')+
    (waiting>0?` · ${waiting} ${esc(jfState('queued'))}`:''))+` · ${fmtSize(totB)}`:'';
  const clip=!JF_FOLD.all.has(id)&&pay.length>JF_CAP;
  const openRec=rec.length&&JF_FOLD.rec.has(id);
  const expanded=(!clip&&pay.length>JF_CAP)||openRec;
  let h=`${head}${sum}</div>`;
  h+=`<div class="jflist${expanded?' expanded':''}">`+(clip?pay.slice(0,JF_CAP):pay).map(f=>jfRow(id,f,live,bare)).join('')
    +(openRec?rec.map(f=>jfRow(id,f,live,bare)).join(''):'')+`</div>`;
  if(pay.length>JF_CAP||rec.length){
    h+=`<div class="jfactions">`;
    if(pay.length>JF_CAP)
      h+=`<button class="ghost mini jfmore" data-act="fold-all" data-stop="1" data-args="${actArgs(id)}">${
        clip?esc(t('drawer.files.more','Show all ({n})',{n:pay.length})):esc(t('drawer.files.less','Show fewer'))}</button>`;
    if(rec.length)
      h+=`<button class="ghost mini jfmore" data-act="fold-rec" data-stop="1" data-args="${actArgs(id)}">${
        svgIc('chevron-right','dchev'+(openRec?' open':''))} ${esc(t('drawer.files.rec','Repair files ({n})',{n:rec.length}))}</button>`;
    h+=`</div>`;
  }
  return h;
}

export function jfFold(which,id){
  const set=JF_FOLD[which];
  if(set.has(id)) set.delete(id); else set.add(id);
  renderQueue();
}

// The list renders from the cache, so the 1 Hz rebuild restores whatever
// the last answer was instead of flashing back to "reading…" every tick.
// Jobs whose listing this page has already re-read on the phase change,
// so the one-shot below fires on the transition and not every tick.
export const JF_TAILED=new Set();

export function jfHtml(id,live,tail){
  // A non-live listing is fetched exactly ONCE (see jfFetch), which is
  // right for both of its cases - an NZB's contents do not change, and
  // neither do the figures of a job that has stopped downloading. The
  // seam between them is the phase change: a job that entered its tail
  // with the drawer already open is holding rows read while articles
  // were still in flight, and would go on showing them for as long as
  // the drawer stayed open. Re-read once, here, rather than putting the
  // tail on a poll for an answer that cannot move again.
  //
  // It also makes the tail drawer say the same thing however you got to
  // it. Without this, a drawer opened DURING the tail and one left open
  // ACROSS the transition show different listings of the same job,
  // which is worse than either of them being a little behind.
  if(tail&&!JF_TAILED.has(id)){ JF_TAILED.add(id); if(JOBFILES[id]) JOBFILES[id].at=0; }
  jfFetch(id,live,tail);
  return `<div id="jf-${escA(id)}">${jfBody(id,live,tail)}</div>`;
}

// "Download this file next", to the extent the queue can honour it.
export async function promoteFile(nzo,nzf,btn){
  if(btn) btn.disabled=true;
  const e=JOBFILES[nzo]||{};
  const row=((e.j&&e.j.files)||[]).find(f=>(f.nzf_id||f.id)===nzf)||{};
  const name=row.filename||'';
  const j=await api('queue',`&name=promote_file&value=${encodeURIComponent(nzo)}&value2=${encodeURIComponent(nzf)}`);
  if(btn) btn.disabled=false;
  if(j.status){
    // moved:0 IS NOT A FAILURE and must not read as one. It means every
    // article of this file has already been handed to a connection:
    // there is nothing left in the pending queue to move ahead of
    // anything, so the file is already as early as the queue can put it.
    toast(j.moved>0
      ? t('toast.promote.ok','Moved {name} to the front of the queue.',{name})
      : t('toast.promote.none','Nothing left to move: every part of {name} has already been asked for.',{name}));
    // The reorder changes what arrives next; re-read rather than sitting
    // on a listing the button just made stale.
    if(JOBFILES[nzo]) JOBFILES[nzo].at=0;
    return;
  }
  // The daemon's three refusals, each said in words a reader can act on.
  // They are different answers, not one failure: two of them mean the
  // button should not have been offered, and the third is a statement
  // about how repair data is fetched.
  const say={'not the active job':t('toast.promote.notactive','Only the download that is running now can be reordered.'),
    'unknown file id':t('toast.promote.unknown','That file is no longer part of this download.'),
    'file has no queued articles':t('toast.promote.norepair','Repair files are fetched only if they turn out to be needed, so there is nothing to move.')};
  toast(say[j.error]||tErr(j.error)||t('err.rejected','rejected'), true);
}

export function drawerHtml(s){
  const st=lastStats||{};
  // Where this job came from - empty when the record predates the field
  // or carries a token this page does not know, and then no line at all.
  const dol=s.origin?originLabel(s.origin):'';
  if(s.status==='Downloading'&&st.active){
    // The per-file readouts go through fmtSize, the same 1024 base and
    // MiB/GiB labels as the job's own "size" line further down. They are
    // the same quantity - file sizes of this download - and printing one
    // of them decimally next to the other put a 1.00 GiB file and a
    // "1.07 GB" tally of it in one panel. The per-server split below
    // stays decimal SI: that is network volume, and it matches the
    // Providers card that totals the same bytes.
    //
    // Two lists, because they are two facts. jfHtml is the POST - every
    // file the NZB declares, with a promote on the ones the queue can
    // still reorder. The block under it is the extractor's writers,
    // which exist only while an unpack is running and are the OUTPUT
    // files it is writing; that list used to be the whole drawer and
    // wore no label, so a RAR set showed the payload names under a
    // heading a reader took to mean the volumes.
    const wr=(st.files||[]).map(f=>{
      const pct=f.size?Math.min(100,100*f.written/f.size):0;
      return `<div class="drow"><span class="dname" title="${escA(f.name)}">${esc(f.name)}</span>
        <div class="bar"><i data-s="width:${pct.toFixed(1)}%"></i></div>
        <span class="dim mono nowrap">${fmtSize(f.written)} / ${fmtSize(f.size)}</span></div>`;
    }).join('');
    const files=jfHtml(s.nzo_id,true)+
      (wr?`<div class="jfhead two">${esc(t('drawer.files.unpack','Unpacking'))}</div>${wr}`:'');
    const v=st.verify||{};
    const bkeys=rowKeys(st.servers);
    const srv=(st.servers||[]).map((x,i)=>({host:x.host,
      b:Math.max(0,(x.bytes||0)-(jobBase.bytes[bkeys[i]]||0))})).filter(x=>x.b>0);
    const tot=srv.reduce((a,x)=>a+x.b,0);
    // Consolidate provider volume, source origin, and verify count into one
    // horizontal metadata strip instead of stacking separate lines.
    const meta=[];
    for(const x of srv) meta.push(`<span class="dmeta-item">${esc(x.host.replace(/^(news|reader)\./,''))} <b>${fmtBytes(x.b)}</b> <span class="dim">· ${(100*x.b/tot).toFixed(0)}%</span></span>`);
    if(dol) meta.push(`<span class="dmeta-item"><span class="dmeta-lbl">${t('drawer.source','Source')}</span><span>${originIconHtml(s.origin)}${esc(dol)}</span></span>`);
    if(v.blocks_total>0) meta.push(`<span class="dmeta-item"><span class="dmeta-lbl">${t('lane.verify','verifying')}</span><span>${v.blocks_done}/${v.blocks_total} ${t('drawer.blocks','blocks')}${v.blocks_bad?` · <span class="bad">${t('lane.bad','{n} bad',{n:v.blocks_bad})}</span>`:' · '+t('tile.clean','clean')}</span></span>`);
    const mline=meta.length?`<div class="dsec dmeta">${meta.join('')}</div>`:'';
    // TODO 304 stage 2: this branch is where a BACKGROUND fetch lands -
    // an insurance run is `Downloading` and is the active job while it
    // runs - so the row that most needs to say it is not an ordinary
    // download is exactly the one that would have missed the block.
    return files+mline+forceBlock(s)+whyslowBlock(s)+mediaWarnBlock(s.media)+insBlock(s)+altSwitchBlock(s)
      +(previewMode==='off'?'':probeHtml(s.nzo_id,true))
      +drawerFooter(s,true);
  }
  // Finishing: neither of the two branches around this one fits. The
  // live-download block above reads the ACTIVE job's per-file and
  // per-server stats, which by now belong to whatever started next; the
  // queued block below offers a priority control for a job that has
  // nothing left to be prioritised for. What is worth saying is which
  // phase it is in and, if the verifier left a count, what it found.
  if(isTail(s)){
    const v=(lastStats||{}).verify||{};
    const vline=(s.status!=='Moving'&&v.blocks_total>0)?`<div class="dim u-fs-sm_mt-7px">${t('lane.verify','verifying')} ${v.blocks_done}/${v.blocks_total} ${t('drawer.blocks','blocks')}${v.blocks_bad?` · <span class="bad">${t('lane.bad','{n} bad',{n:v.blocks_bad})}</span>`:' · '+t('tile.clean','clean')}</div>`:'';
    // TODO 274 (e): and WHAT arrived, which is the live question in the
    // tail and the one the sentence above cannot answer. The per-file
    // state word separates "damaged" - articles that never came - from
    // "skipped", a choice that is not damage, from "done"; a block count
    // says none of that, and a user watching Repairing is asking exactly
    // it. The daemon keeps the run's own counters for the length of the
    // tail, so these are the download's own figures and not a re-reading
    // of the NZB.
    //
    // live:false, and not because the tail is cheap to poll: `live` is
    // what offers the promote button (jfRow), and there is nothing left
    // to reorder - every article of this job has been issued, so
    // promote_file would answer "moved 0" on every row it appeared on.
    // The third argument is what the fetch cadence and the stale-row
    // guards key off (jfHtml).
    return `<div class="u-fs-sm">${t('drawer.finishing','Downloaded: {phase}.',{phase:esc(tStatus(s.status))})}</div>`
      +vline
      +`<div class="dsec">${jfHtml(s.nzo_id,false,true)}</div>`
      +(dol?`<div class="dim u-fs-sm_mt-7px">${t('drawer.source','Source')} ${originIconHtml(s.origin)}${esc(dol)}</div>`:'')
      +mediaWarnBlock(s.media)+altSwitchBlock(s)+healthDetail(s.health, s.nzo_id)
      +drawerFooter(s,false);
  }
  const prios=[[2,'Force',t('prio.force','Force')],[1,'High',t('prio.high','High')],[0,'Normal',t('prio.normal','Normal')],[-1,'Low',t('prio.low','Low')]];
  const prioTip=t('drawer.tiebreak','Higher priorities (Force, High) download first; queue order breaks ties within the same priority. Drag rows or use ↑/↓ to reorder.');
  const nzbName=s.nzb_path?s.nzb_path.split(/[/\\]/).pop():'';
  return `<div class="dmeta">
      <span class="dmeta-item" title="${escA(prioTip)}"><span class="dmeta-lbl">${t('drawer.priority','Priority')}</span><select class="ctl" data-ev-change="set-priority" data-change-args="${actArgs(s.nzo_id)}">${
        // A duplicate-held row's priority (-3) is not in the list, and
        // an unmatched <select> silently rendered its first option -
        // "Force" - as if selected. Show the truth as a disabled entry;
        // picking a real priority still works (and ⏫ is the actual
        // release).
        (prios.some(([,n])=>s.priority===n)?'':`<option selected disabled>${t('queue.dup','held (duplicate)')}</option>`)+
        prios.map(([v,n,l])=>`<option value="${v}"${s.priority===n?' selected':''}>${l}</option>`).join('')}</select></span>
      <span class="dmeta-item"><span class="dmeta-lbl">${t('drawer.size','Size')}</span><span class="mono">${fmtMB(s.mb)}</span></span>
      <span class="dmeta-item"><span class="dmeta-lbl">${t('drawer.category','Category')}</span><span>${esc(s.cat==='*'?t('drawer.nocat','none'):s.cat)}</span></span>
      ${dol?`<span class="dmeta-item"><span class="dmeta-lbl">${t('drawer.source','Source')}</span><span>${originIconHtml(s.origin)}${esc(dol)}</span></span>`:''}
      ${nzbName?`<span class="dmeta-item" title="${escA(s.nzb_path)}"><span class="dmeta-lbl">${t('drawer.nzbfile','NZB file')}</span><span class="mono dmeta-nzb">${esc(nzbName)}</span></span>`:''}
    </div>`+
    (dupHeld(s)?`<div class="dim u-fs-sm_mt-5px">${t('drawer.dup.hint','Picking a priority downloads this copy anyway: it releases the hold as well as setting the priority. ⏫ does both in one click.')}</div>`:'')+
    (s.sab_pp!=null?`<div class="dim u-fs-sm_mt-5px"><span class="dmeta-lbl">${t('drawer.pp','Post-processing')}:</span> ${esc(s.sab_pp<=1
      ?t('drawer.pp.skip','pp={n} was requested (skip repair or unpack). Repair and unpack are part of the one-pass download itself, so the request is recorded here and the download runs normally.',{n:s.sab_pp})
      :t('drawer.pp.normal','pp={n} was requested, which matches normal behavior: repair and unpack happen during the download, and sample cleanup follows your cleanup settings.',{n:s.sab_pp}))}</div>`:'')+
    (s.script_override?`<div class="dim u-fs-sm_mt-5px"><span class="dmeta-lbl">${t('drawer.script','Script')}:</span> <span class="mono u-fs-sm">${esc(s.script_override)}</span></div>`:'')+
    forceBlock(s)+
    // The same listing the running job gets, which this branch had none
    // of: get_files answers a queued job from its own spooled .nzb, so
    // "what did I actually queue" is answerable before it starts - which
    // is the moment it is worth most, since it is still cheap to remove.
    // No promote here: the daemon downloads one job at a time, so there
    // is no pending queue of this job's to reorder yet.
    `<div class="dsec">${jfHtml(s.nzo_id,false)}</div>`+
    // A stopped or paused job keeps whatever its download already read,
    // and that is exactly when the warning matters most: this is the
    // moment the user decides whether to resume it at all.
    mediaWarnBlock(s.media)+
    // The id is the scroll target for the row's chip (openDefer), the
    // same contract `#whyslowBlk` has with openWhySlow.
    //
    // `dim` and not `warn`: a benched job is a scheduling decision the
    // engine made and will unmake on its own, not an error state. The
    // sentence is the DAEMON's, verbatim off `defer_reason`, so this
    // panel and the `[defer]` line in the log say the same thing in the
    // same words - the count and the clock are the only text added
    // here, and both are facts rather than a second verdict.
    (s.deferred?`<div id="deferBlk" class="dim dsec u-fs-sm">
      <b>${t('drawer.benched','Tried, and moved to the back of the queue:')}</b> ${esc(s.defer_reason||'')}<br>
      ${s.defer_at>0?`${t('drawer.benched.at','Last set aside {t} ago.',{t:fmtEta(Math.max(1,Math.round(Date.now()/1000-s.defer_at)))})} `:''}${
        s.defer_count>1?t('drawer.benched.tries','Tried and set aside {n} times.',{n:s.defer_count}):''}<br>
      ${t('drawer.deferred.hint','Runs when nothing faster is queued; change its priority or drag it up to override.')}</div>`:'')+
    // §129 3e: the evidence behind the pause, where a user who wants to
    // check the claim will look for it. Nothing here is a button - the
    // queue comes back on its own, and saying so is what stops someone
    // deleting a job whose data is entirely intact.
    storagePauseBlock(s)+
    // TODO 304 stage 2: the four insurance states as a sentence, the
    // daemon's own reason when a fetch has been giving up, and the
    // per-row control. Above the alt offer, which is a verdict about
    // whether this download can finish at all.
    insBlock(s)+
    altOfferBlock(s)+
    altSwitchBlock(s)+
    healthDetail(s.health, s.nzo_id)+
    (s.prefetching?`<div class="ok u-fs-sm_mt-7px">${t('drawer.prefetch2','Prefetching on idle servers: {s} landed while the active download runs.',{s:fmtMB(s.prefetched_mb||0)})}
      <span class="dim">${t('drawer.prefetch.hint',"If it can't finish there, the progress is kept and the normal download resumes from it.")}</span></div>`:'')+
    drawerFooter(s,true);
}
export function init_appearance(){}

