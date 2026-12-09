// Dashboard module: layout (auto-modularized from web/dashboard.html)
import { mountMarkup, setChildren, svgIcon } from '../shared/dom.js';
import { _set_dashHRev, _set_histLimitOverride, activePollAbort, activePollAt, drawHistogram, drawRes, drawSpeed, drawStacked, drawVerifyHealth, fmtBytes, liveFresh, liveStop, openPillMenu, tick, ticking } from './charts.js';
import { IN_APP_WRAPPER, MOTION_OFF, PERIOD, esc, fmtRate, keyPrompt, num, rowOrder, setHtml, speedHist, t, tn } from './core.js';
import { renderQueue } from './indexer-logs.js';
import { inSettings, loadBenchHist } from './ladder.js';
import { announce, toast } from './upload.js';
import { cardMenu, drawLadderChart, ladderChartHover, ladderState, redrawUsage, refreshUsage } from './modals.js';
import { renderHistory } from './history.js';
import { _set_chartFrac, _set_lastSysArgs, _set_redrawQ, _set_shownSpeed, chartFrac, drawAllCharts, lastFreeHtml, lastSample, lastSysArgs, redrawQ, renderSpeedNumber, shownSpeed, targetSpeed } from './servers.js';
import { checkWelcome, renderPresetState, showAllCards } from './setup.js';
import { goDash, navWrite, setCards, setGoGroup, setView, showSettings, srvMax, syncNavPills } from './settings.js';

/** @typedef {{ prompt: () => void, userChoice: Promise<{ outcome: string }> }} NzbInstallEvent */

// A REPAINT, not a re-evaluation. The draw functions each decide whether
// their chart should be on screen at all - drawHistogram hides itself
// under ten samples, drawVerifyHealth under two runs - and calling them
// from here ran that decision on every frame of a drag. Hiding a chart
// changes page layout, so the card being dragged moved out from under the
// cursor; on an idle daemon that show/hide logic had never run during a
// drag before, because nothing redrew at all. Skipping wrappers that are
// already hidden keeps this path to what it is for: refitting the bitmaps
// of charts the user can actually see.
export function visibleWrap(id){
  const cv=document.getElementById(id);
  return cv && cv.parentElement && getComputedStyle(cv.parentElement).display!=='none';
}

// Repaint ONE canvas, synchronously, in the same turn that changed its
// height. Coalescing a drag's redraw onto the next animation frame - which
// is what this used to do - guarantees the bitmap is a frame or more behind
// the box the whole time you are dragging, and the browser stretches the
// stale one to fill the new size. Measured in Chrome: five pointermoves
// produced two redraws, and the box read 134 and 182 px while the bitmap
// was still 110. That is the smear, and it is worse in Safari only because
// its frames arrive further apart.
export function redrawOne(cv){
  if(!cv || !cv.parentElement || getComputedStyle(cv.parentElement).display==='none') return;
  switch(cv.id){
    case 'speedChart': drawSpeed(chartFrac); break;
    case 'resChart':   drawRes(chartFrac); break;
    case 'provChart':  if(rowOrder.length) drawStacked(cv, rowOrder, chartFrac); break;
    case 'histChart':  drawHistogram(); break;
    case 'vhChart':    drawVerifyHealth(); break;
    case 'usageChart': redrawUsage(); break;
  }
}

export function redrawCanvases(){
  if(redrawQ) return;
  _set_redrawQ(requestAnimationFrame(()=>{
    _set_redrawQ(0);
    if(visibleWrap('speedChart')||visibleWrap('resChart')||visibleWrap('provChart')) drawAllCharts(chartFrac);
    if(visibleWrap('histChart')) drawHistogram();
    if(visibleWrap('vhChart')) drawVerifyHealth();
    if(visibleWrap('usageChart')) redrawUsage();
  }));
}

// The glide loop. Self-stopping rather than chosen once at load: it exits
// the moment Movement goes to None (or the OS preference comes on), and
// applyMotion starts it again on the way back, so neither direction needs
// a reload. `glideOn` is what keeps a quick flip back and forth from
// starting a second loop alongside the first.
export let glideOn=false;

export function startGlide(){
  if(glideOn||MOTION_OFF) return;
  glideOn=true;
  (function anim(){
    if(MOTION_OFF){ glideOn=false; return; }
    requestAnimationFrame(anim);
    if(!document.hidden && speedHist.length>1){
      try{
        const raw=Math.min(1,(performance.now()-lastSample)/(PERIOD*1000));
        const nextFrac = chartFrac + ((raw - chartFrac) * 0.18);
        // Once the glide has settled (raw===1 after a stopped download)
        // the step shrinks below half a pixel of chart: redrawing the
        // three canvases at 60 fps to move a line that cannot be seen is
        // pure waste, so only repaint while the fraction still moves.
        if(Math.abs(nextFrac - chartFrac) >= 0.0005){
          _set_chartFrac(nextFrac);
          drawAllCharts(nextFrac);
        }
        // Tween the headline number toward the live value - reads like a
        // real meter instead of a once-a-second flip.
        const next = shownSpeed + (targetSpeed - shownSpeed) * 0.12;
        if(Math.abs(next-shownSpeed)>0.005){ _set_shownSpeed(next); renderSpeedNumber(); }
      }catch(_){}
    }
  })();
}


// Background tabs drop to a 5 s trickle (not zero - embedded webviews can
// report hidden while actually shown); foregrounding catches up instantly.
export let slowTick=0;


// ---- §6 make-the-dashboard-mine: resizable charts, reorderable cards,
// hideable cards. All browser-local (localStorage.layoutPrefs, versioned
// blob) - no daemon involvement. Desktop-only: phones keep the stacked
// column.
// innerWidth can be 0 in an embedded webview that loads before layout -
// treat that as "unknown", not "phone"; pointer:coarse still guards.
export const LAYOUT_EDIT = !(matchMedia('(pointer:coarse)').matches
  || (innerWidth>0 && innerWidth<=640));

// Queue and history are the tables with a leading selection checkbox;
// browse has none, so its saved indexes already mean what they say. The
// checkbox's own entry drops out - it is not a column any more.
export function colShiftV4(cols){
  for(const id of ['queue','hist']){
    const c=cols[id]; if(!c||typeof c!=='object') continue;
    if(Array.isArray(c.ord)) c.ord=c.ord.filter(ci=>Number.isInteger(ci)&&ci>0).map(ci=>ci-1);
    if(c.w&&typeof c.w==='object'){
      const w={};
      // >1, not >0: what was column 1 becomes the flexible column 0,
      // which carries no width at all - keeping it would be dead data.
      for(const [k,v] of Object.entries(c.w)) if(+k>1) w[+k-1]=v;
      c.w=w;
    }
  }
  return cols;
}

// The queue went from Name | Size | Left | ETA | Progress | actions to
// Name | Progress | ETA | actions. A saved arrangement is a permutation
// of the OLD indexes, so it is carried across by name of column: Size
// and Left are gone, and their widths with them. Additive (a flag, no
// version bump), like the stack pins.
export function colQueueV4(cols){
  const c=cols&&cols.queue; if(!c||typeof c!=='object') return cols||{};
  const map={0:0,4:1,3:2,5:3};
  if(Array.isArray(c.ord)) c.ord=c.ord.filter(ci=>ci in map).map(ci=>map[ci]);
  if(c.w&&typeof c.w==='object'){
    const w={};
    for(const [k,v] of Object.entries(c.w)) if(+k in map && map[+k]>0) w[map[+k]]=v;
    c.w=w;
  }
  return cols;
}

// The queue's ETA column went away (every row says its time inside its
// bar), so Name | Progress | ETA | actions became Name | Progress |
// actions. Same carry-by-name as colQueueV4: ETA's place and width drop
// out, the actions column moves from index 3 to 2.
export function colQueueV5(cols){
  const c=cols&&cols.queue; if(!c||typeof c!=='object') return cols||{};
  const map={0:0,1:1,3:2};
  if(Array.isArray(c.ord)) c.ord=c.ord.filter(ci=>ci in map).map(ci=>map[ci]);
  if(c.w&&typeof c.w==='object'){
    const w={};
    for(const [k,v] of Object.entries(c.w)) if(+k in map && map[+k]>0) w[map[+k]]=v;
    c.w=w;
  }
  return cols;
}

export function layoutPrefs(){
  try{
    const p=JSON.parse(localStorage.layoutPrefs);
    // v1 → v2 adds §12a per-card density. MIGRATE rather than discard:
    // throwing away a layout someone arranged by hand is a worse failure
    // than carrying an old blob forward with one field defaulted.
    if(p && p.v===1){ p.v=2; p.density={}; saveLayoutPrefs(p); }
    // v2 → v3 adds per-table column order/widths. Same migrate-don't-
    // discard rule as v1 → v2.
    if(p && p.v===2){ p.v=3; p.cols={}; saveLayoutPrefs(p); }
    // v3 → v4: the selection checkbox left the column model, so every
    // saved index on the two tables that carry one shifts down by one.
    // Migrate, don't discard - an arrangement someone made by hand would
    // otherwise come back one column out.
    if(p && p.v===3){ p.v=4; p.cols=colShiftV4(p.cols||{}); saveLayoutPrefs(p); }
    // §6e stack pins and the Fill-gaps flag are additive: an old v4 blob
    // gets the defaults, and a blob that carries them is still readable
    // by older code, which just ignores the extra fields. No bump.
    if(p && p.v===4){ p.density=p.density||{}; p.cols=p.cols||{};
      p.stack=(p.stack&&typeof p.stack==='object')?p.stack:{}; p.balance=p.balance===true;
      p.speedPos=p.speedPos==='card'?'card':'bar';
      if(!p.qcols4){ p.cols=colQueueV4(p.cols); p.qcols4=true; saveLayoutPrefs(p); }
      if(!p.qcols5){ p.cols=colQueueV5(p.cols); p.qcols5=true; saveLayoutPrefs(p); }
      return p; }
  }catch(e){}
  return {v:4, order:[], hidden:[], chartH:{}, density:{}, cols:{}, stack:{}, balance:false, speedPos:'bar', qcols4:true, qcols5:true};
}

export function speedPos(){ return layoutPrefs().speedPos==='card'?'card':'bar'; }

export function syncHeroActive(){
  const hc=document.getElementById('heroCard'); if(!hc) return;
  const act=document.getElementById('active');
  const tip=document.getElementById('evTip');
  const hist=document.getElementById('histChart');
  const histShown=!!(hist&&hist.parentElement&&hist.parentElement.style.display!=='none');
  const qHidden=!!document.getElementById('queueCard')?.classList.contains('userhidden');
  const has=speedPos()==='bar'
    ? !!(histShown || (qHidden && act && act.childNodes.length))
    : !!((act&&act.childNodes.length)||(tip&&tip.style.display!=='none')||histShown);
  hc.classList.toggle('has-active', has);
}

// The header sparkline is a 148px strip. A click brings back the full
// chart where it always lived - #heroChartWrap on the Downloads page,
// with its bands, average line and event ticks - by moving the SAME
// canvas there, exactly as applySpeedPos does for the card layout; a
// second click (or Esc) puts it back in the strip. One chart, one set
// of hover readings. Not remembered: the menu bar stays the layout.
export let sparkPeek=false;

export function sparkPeekKey(e){ if(e.key==='Escape' && sparkPeek) toggleSparkPeek(false); }

export function sparkPeekAway(){ return (document.getElementById('dashview')?.dataset.dashtab)!=='overview' || inSettings; }

export function toggleSparkPeek(on){
  // Open but out of sight (another tab): the click means "show me", not "close".
  if(on===undefined && sparkPeek && sparkPeekAway()){ goDash('overview'); return; }
  const want=on===undefined?!sparkPeek:!!on;
  if(want && speedPos()!=='bar') return;
  const cv=document.getElementById('speedChart'), sp=document.getElementById('hdrSpark'),
        wrap=document.getElementById('heroChartWrap');
  if(!cv||!sp||!wrap) return;
  sparkPeek=want;
  document.body.classList.toggle('speed-peek', want);
  sp.setAttribute('aria-expanded', want?'true':'false');
  const dst=want?wrap:sp;
  if(cv.parentElement!==dst) dst.insertBefore(cv, dst.firstChild);
  const tip=document.getElementById('tip'); if(tip) tip.style.opacity='0';
  if(want){
    document.addEventListener('keydown', sparkPeekKey);
    if(sparkPeekAway()) goDash('overview');
  } else document.removeEventListener('keydown', sparkPeekKey);
  requestAnimationFrame(()=>{ redrawCanvases(); applyDenseMasonry(); });
}

export function applySpeedPos(){
  if(sparkPeek) toggleSparkPeek(false);
  const inBar=speedPos()==='bar';
  document.body.classList.toggle('speed-in-bar', inBar);
  const spd=document.getElementById('speed'), cv=document.getElementById('speedChart'), ls=document.getElementById('limitSel');
  const spdDst=document.getElementById(inBar?'hdrSpeedSlot':'heroSpeedSlot');
  if(spd && spdDst && spd.parentElement!==spdDst) spdDst.appendChild(spd);
  const cvDst=document.getElementById(inBar?'hdrSpark':'heroChartWrap');
  if(cv && cvDst && cv.parentElement!==cvDst) cvDst.insertBefore(cv, cvDst.firstChild);
  const lsDst=document.getElementById(inBar?'spdPill':'hdrLimitWrap');
  if(ls && lsDst && ls.parentElement!==lsDst) lsDst.appendChild(ls);
  if(ls && !inBar) ls.title=t('hdr.limit.title','Speed limit');
  syncHeroActive();
  if(lastSysArgs) updateSysSummary(...lastSysArgs);
  const sel=/** @type {HTMLSelectElement|null} */ (document.getElementById('s_speedpos'));
  if(sel) sel.value=inBar?'bar':'card';
  const btn=document.getElementById('layoutSpeedBtn');
  if(btn){
    const lbl=t('hero.throughput','Throughput')+': '+(inBar?t('layout.speed.bar','Menu bar'):t('layout.speed.card','Separate card'));
    btn.textContent=lbl;
    btn.title=t('layout.speed.title','Switch throughput display between the top menu bar and a separate dashboard card');
    btn.setAttribute('aria-label',btn.title);
  }
  requestAnimationFrame(()=>{ redrawCanvases(); applyDenseMasonry(); });
}

export function setSpeedPos(pos){
  const p=layoutPrefs();
  p.speedPos=pos==='card'?'card':'bar';
  saveLayoutPrefs(p);
  applySpeedPos();
  renderPresetState();
}

export function toggleSpeedPos(){ setSpeedPos(speedPos()==='bar'?'card':'bar'); }

export function hdrSpeedMenu(e){
  return openPillMenu(e, t('hero.throughput','Throughput'), [
    [null, t('hero.throughput','Throughput'), ''],
    [null, 'Show as separate card', ()=>setSpeedPos('card')],
  ]);
}

// The cards that live on the Usage & System page rather than Downloads.
export function isSysCardId(id){
  return id==='rescard'||id==='provcard';
}

// One provider has one name and one connection figure everywhere.
// provName drops a port and the news./reader. prefix, so
// "news.newshosting.com:563" and "newshosting.com" read the same.
// connText is "45 of 60 (account allows 100)"; the reasons (auto-tune,
// the Connections setting, a refusal cap) live in the tooltip beside it.
export function provName(h){ return String(h||'').replace(/:\d+$/,'').replace(/^(news|reader|nntp|usenet|secure)\./,''); }

export function connText(use, limit, account){
  const base=(use==null)?t('conn.upto','up to {n}',{n:limit}):t('conn.of','{m} of {n}',{m:use,n:limit});
  return (account&&account>limit)?base+' '+t('conn.acct','(account allows {a})',{a:account}):base;
}

export function effectiveServerMax(sv){
  const cfgN=srvMax[sv.host]||sv.budget||0;
  const cap=sv.capped;
  return (cap&&cap.granted_hi>0&&cap.granted_hi<cfgN)?cap.granted_hi:cfgN;
}

// Footer CPU / RAM / free-space readout. On by default; browser-local like
// the other Interface preferences.
export function footSys(){ return localStorage.nzbfastFootSys!=='0'; }

export function setFootSys(on){
  localStorage.nzbfastFootSys = on?'1':'0';
  if(lastSysArgs) updateSysSummary(...lastSysArgs);
}

export function updateSysSummary(H, servers, srefs, agg){
  _set_lastSysArgs([H, servers, srefs, agg]);
  const bar=document.getElementById('sysBar'), sum=document.getElementById('sysSummary');
  if(!bar||!sum) return;
  if(!footSys()){ bar.style.display='none'; return; }
  const rc=document.getElementById('rescard'), pc=document.getElementById('provcard');
  const rHidden=rc&&rc.classList.contains('userhidden'), pHidden=pc&&pc.classList.contains('userhidden');
  const hasHost=!!H && !rHidden;
  const hasProv=!!((servers&&servers.length)||(srefs&&srefs.length)) && !pHidden;
  if(!hasHost && !hasProv){ bar.style.display='none'; return; }
  bar.style.display='';
  const parts=[];
  if(hasHost){
    parts.push(`CPU ${(H.cpu_pct||0).toFixed(0)}%`);
    parts.push(`RAM ${fmtBytes(H.rss_bytes||0)}`);
    if(lastFreeHtml) parts.push(lastFreeHtml);
  }
  if(hasProv && servers && servers.length){
    if(servers.length===1){
      const sv=servers[0];
      const host=provName(sv.host);
      const pct=sv.completion_pct!=null?` · ${esc(t('prov.completion','{pct} complete',{pct:(sv.completion_pct>=99.95?'100':num(sv.completion_pct,1))+'%'}))}`:'';
      const mx=effectiveServerMax(sv);
      const detail=connText(sv.idle?0:sv.connected, mx, srvMax[sv.host]||0);
      parts.push(`${host} (${detail}${pct})`);
    } else {
      parts.push(tn('prov.backbones',servers.length,'{n} backbone','{n} backbones')+(agg>0?` ${fmtRate(agg)}`:''));
    }
  }
  if(srefs && srefs.length){
    parts.push(`<span class="bad">${esc(t('prov.stat.rejected','sign-in rejected'))}</span>`);
  }
  setHtml(sum, parts.map((p,i)=>i===0?p:`<span class="syssep"></span>${p}`).join(''));
}

export function setDashTab(tab){
  const dash=document.getElementById('dashview');
  if(!dash) return;
  const next=tab==='system'?'system':'overview';
  dash.dataset.dashtab=next;
  document.body.classList.toggle('tab-system', next==='system');
  syncNavPills();
  // #usage is the system page's address; the queue page has none.
  if(!inSettings){
    const hash=next==='system'?'#usage':'';
    navWrite(hash);
  }
  if(typeof renderHiddenBar==='function') renderHiddenBar();
  if(next==='system'){
    if(LAYOUT_MODE) setLayoutEdit(false);
    if(typeof refreshUsage==='function') refreshUsage();
    if(typeof loadBenchHist==='function') loadBenchHist();
    requestAnimationFrame(()=>{ redrawCanvases(); applyDenseMasonry(); if(typeof redrawUsage==='function') redrawUsage(); });
  } else {
    requestAnimationFrame(()=>{ redrawCanvases(); applyDenseMasonry(); });
  }
}


export function saveLayoutPrefs(p){ localStorage.layoutPrefs=JSON.stringify(p); }

export function resetLayout(){ delete localStorage.layoutPrefs; try{ localStorage.removeItem('nzbfastSysOpen'); }catch(_){} toast(t('toast.layoutReset','Layout reset.')); setTimeout(()=>location.reload(), 300); }


// §12a density. There is no compact setting any more - neither the
// global "Compact mode" nor the per-card ▤. Without card boxes it only
// shrank one section's text and spacing against its neighbours, which
// read as a misalignment rather than a choice. The tight spacing lives
// on as part of the Dense preset alone (body.compact is still what the
// dense stylesheet sits on); a stored uiCompact or per-card density from
// before is ignored.
export function uiCompact(){ return uiDense(); }

// The Dense preset's one flag (see body.dense in the stylesheet).
export function uiDense(){ return localStorage.uiDense==='1'; }

export function setDense(on){ localStorage.uiDense=on?'1':'0'; applyDensity(); }

// One-time pointer at the card controls. Shown only to someone who has
// not arranged anything yet: a saved card order, a hidden card or a
// compacted one is proof its owner already found the handles. chartH
// deliberately does NOT count - the ResizeObserver writes it on first
// load, so treating it as customisation would suppress the tip for
// everyone, which is the bug that made §6 invisible in the first place.
export function layoutTipDue(){
  if(!LAYOUT_EDIT || localStorage.layoutTipSeen) return false;
  const p=layoutPrefs();
  return !(p.order.length || p.hidden.length || Object.keys(p.density).length);
}

export function dismissLayoutTip(){
  localStorage.layoutTipSeen='1';
  const el=document.getElementById('layoutTip');
  if(el){ el.style.display='none'; el.replaceChildren(); delete el.dataset.on; }
  // The ring lives on someone else's element, so dismissing has to reach
  // it there: a link still wearing an accent outline after the notice
  // explaining it has gone is the nudge refusing to stop.
  const open=document.getElementById('layoutOpen');
  if(open) open.classList.remove('coachtarget');
  if(el) el.style.removeProperty('--caret-end');
}

// §Stage5 retired the banner, and the reasoning was half right: it
// explained three controls nobody could see, by the emoji they were drawn
// with, and both halves of that are gone. Where it went wrong was
// concluding that visible controls need no introduction. Being able to
// see a × on a heading is not the same as knowing the dashboard is yours
// to rearrange, and the second is the thing nobody was ever told - which
// is what the reports say. So this is not the banner again:
//
//   - it names no control and describes no glyph. One sentence says what
//     a card can do, and every operation is taught by Customise layout,
//     which carries its own in-mode help.
//   - it points at a REAL control that is still there tomorrow: the
//     caret and the ring land on #layoutOpen, the permanent door in the
//     #layoutBar immediately below. Teaching a one-time affordance would
//     have been the same mistake in a new coat.
//   - it goes for good on Got it, on opening the mode by either route,
//     or the moment the user moves, compacts, hides, resizes or
//     re-columns anything without help.
//
// Put the caret under the middle of the link, measured, and keep it
// there. Clamped inside the tip so a bar laid out somewhere unexpected
// (or a viewport too narrow to hold both on one row) parks the caret at
// the edge rather than off the box. Cheap enough to run on resize: two
// getBoundingClientRect calls, and only while the tip is actually up.
export function aimLayoutCaret(){
  const el=document.getElementById('layoutTip');
  if(!el || !el.dataset.on) return;
  const open=document.getElementById('layoutOpen');
  if(!open) return;
  const r=el.getBoundingClientRect(), l=open.getBoundingClientRect();
  if(!l.width || !r.width) return;
  const mid=l.left+l.width/2;
  // Measured from the INLINE end, so the same arithmetic serves RTL.
  const end=getComputedStyle(el).direction==='rtl' ? mid-r.left : r.right-mid;
  el.style.setProperty('--caret-end', Math.max(12, Math.min(r.width-22, end-5))+'px');
}

// With no door to point at there is nothing honest to say, so a page
// without #layoutOpen renders nothing rather than reverting to prose.
export function renderLayoutTip(){
  const el=document.getElementById('layoutTip');
  if(!el || el.dataset.on) return;      // already up; every caller re-enters
  if(!layoutTipDue()) return;
  // Both onboarding states own the screen while they are up, and both ask
  // for one specific next action. checkWelcome decides which is on, and
  // does it asynchronously, so until it has answered once there is no
  // honest way to know - it calls back here when it has.
  const b=document.body.classList;
  if(!/** @type {{settled?: boolean}} */ (checkWelcome).settled || b.contains('firstrun') || b.contains('nojobs')) return;
  const open=document.getElementById('layoutOpen');
  if(!open || open.offsetParent===null) return;
  // The door's label is read off the door, not translated a second time
  // under a key of our own. The sentence has to read as a pointer at THAT
  // link in all 28 locales, and a second copy of the label is a standing
  // guarantee that some catalogue eventually disagrees with the link it
  // is pointing at. Empty means there is no name to point at, and a
  // sentence with a hole in it is worse than no sentence.
  const mode=(open.textContent||'').trim();
  if(!mode) return;
  const lead=document.createElement('span');
  lead.className='lead'; lead.dataset.i18n='layout.tip.lead';
  lead.textContent=t('layout.tip.lead',
    'Cards can be moved, resized, compacted or hidden. {mode} turns the controls on.',
    {mode});
  const ok=document.createElement('button');
  ok.className='ok'; ok.dataset.i18n='layout.tip.ok';
  ok.textContent=t('layout.tip.ok','Got it');
  ok.onclick=dismissLayoutTip;
  el.replaceChildren(lead, ok);
  el.style.display='';
  el.dataset.on='1';
  open.classList.add('coachtarget');
  aimLayoutCaret();
  // Opening the mode answers the question the nudge was asking, by
  // either route. The mode does not retire the nudge itself - that state
  // is ours - so the listeners are ours too, and `once` keeps them from
  // outliving the thing they dismiss.
  open.addEventListener('click', dismissLayoutTip, {once:true});
  const setToggle=document.getElementById('setLayoutMode');
  if(setToggle) setToggle.addEventListener('click', dismissLayoutTip, {once:true});
}


// ---- §6d "Customise layout" mode -------------------------------------
// The other half of the coach above. The nudge's job is to say the
// dashboard is yours to rearrange and name the door; this is what is
// behind the door, and it teaches by TURNING THE CONTROLS UP rather than
// describing them - outline every movable card, put the word beside each
// tool icon, draw both resize bars as controls, and say plainly which
// cards have no bar and why. Having a name is the other half again: it is
// findable in Settings by someone who never noticed the glyphs at all.
//
// LAYOUT_MODE is a plain variable on purpose. It is a UI state like "the
// settings panel is open", not a layout preference, and it must NOT reach
// layoutPrefs: a saved flag there would make layoutTipDue() conclude the
// layout had been arranged by hand, and would give Reset layout a mode to
// forget on top of the order/hidden/sizes it exists to clear. So the mode
// is off on every load, and nothing about it survives a reload.
export let LAYOUT_MODE=false;

// Reflects the state into the DOM. Separate from setLayoutEdit because the
// Settings button's label is stamped here rather than from data-i18n (it
// swaps with the state, so applyI18n cannot own it) - the i18n loader
// calls this to re-stamp after a catalogue lands.
export function layoutModeSync(){
  document.body.classList.toggle('layoutedit', LAYOUT_MODE);
  const d=document.getElementById('layoutOpen');
  if(d) d.setAttribute('aria-pressed', LAYOUT_MODE?'true':'false');
  const s=document.getElementById('setLayoutMode');
  if(s){
    // Hidden where there is nothing to explain: the card tools are
    // desktop-only (see LAYOUT_EDIT), so on a phone this button would
    // name a mode with no controls in it.
    s.style.display = LAYOUT_EDIT ? '' : 'none';
    const lbl = LAYOUT_MODE ? t('layout.mode.off','Stop customising layout')
                            : t('layout.mode.open','Customise layout');
    s.textContent=lbl;
    // Both attributes, like every other control here: a title-only stamp
    // leaves a screen reader reading the English one after a locale
    // switch. The tooltip is the long sentence, the name is the label.
    s.title=t('layout.mode.open.title','Show the controls for moving, resizing, compacting and hiding dashboard cards');
    s.setAttribute('aria-label', lbl);
    s.setAttribute('aria-pressed', LAYOUT_MODE?'true':'false');
  }
}

// §Stage2: install the dashboard as an app. Three surfaces answer this
// three different ways, and the row has to say only what is true here.
//  - Chromium (Chrome, Edge, Brave) fires beforeinstallprompt on a secure
//    context and hands over the only object that can open the dialog. It
//    is stashed by the <head> script, because it fires before this one runs.
//  - Safari has no such event and no API at all: the user does it from the
//    File menu, so the honest offer is the sentence naming that menu item.
//  - Firefox desktop cannot install a web app, so the row stays hidden
//    rather than describing a button that is not there.
// 127.0.0.1 is a secure context by definition, so a local dashboard is
// installable; reaching this daemon over plain http from another machine on
// the network is NOT, and there Chromium fires nothing and the row is
// correctly silent.

// Is this page already running as an installed app? Every mode except
// "browser" counts: an installed window can be launched minimal-ui or with
// the window-controls overlay, and offering to install it again from inside
// itself is the confusing case worth spending four extra strings on.
export function inStandalone(){
  return ['standalone', 'minimal-ui', 'window-controls-overlay', 'fullscreen']
      .some(m => matchMedia('(display-mode: ' + m + ')').matches)
    // iOS Safari never reported display-mode until 16.4 and still sets this.
    || /** @type {{standalone?: boolean}} */ (navigator).standalone === true;
}

export function installSync(){
  const row = document.getElementById('rowInstall');
  if(!row) return;
  const btn = /** @type {HTMLButtonElement} */ (document.getElementById('btnInstall'));
  const hint = document.getElementById('installHint');
  // IN_APP_WRAPPER, not a second sniff of our own: the mac wrapper's window
  // already IS the thing this row offers, and its engine is Safari's, so
  // without that test the Safari arm below would tell somebody looking at
  // the native window to open a File menu it does not have.
  if(inStandalone() || IN_APP_WRAPPER){ row.style.display = 'none'; return; }
  if(/** @type {{__nzbInstallEvent?: NzbInstallEvent|null}} */ (window).__nzbInstallEvent){
    row.style.display = ''; btn.style.display = ''; btn.disabled = false;
    hint.textContent = '';
    return;
  }
  const ua = navigator.userAgent;
  // Every Chromium browser also says "Safari" in its UA, so the exclusions
  // are what make this test mean Safari. It runs only after the Chromium
  // arm above missed, which is the real guard.
  if(/Safari/.test(ua) && !/Chrome|Chromium|Edg\/|OPR\/|Android/.test(ua)){
    row.style.display = ''; btn.style.display = 'none';
    // iPadOS reports itself as a Mac, so the touch count is what tells the
    // two menus apart.
    const touch = /iPhone|iPod|iPad/.test(ua)
      || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    hint.textContent = touch
      ? t('set.ui.install.ios', 'Tap the Share button, then "Add to Home Screen".')
      : t('set.ui.install.safari', 'In Safari, choose File, then "Add to Dock".');
    return;
  }
  row.style.display = 'none';
}

export async function doInstall(btn){
  const ev = /** @type {{__nzbInstallEvent?: NzbInstallEvent|null}} */ (window).__nzbInstallEvent;
  if(!ev){ installSync(); return; }
  btn.disabled = true;
  // Single use, accepted or dismissed: a second prompt() on the same event
  // throws. Chromium fires a fresh one on a later visit if it was dismissed.
  /** @type {{__nzbInstallEvent?: NzbInstallEvent|null}} */ (window).__nzbInstallEvent = null;
  try{
    ev.prompt();
    const r = await ev.userChoice;
    toast(r && r.outcome === 'accepted'
      ? t('toast.installed', 'Installed. Look for nzbfast in your dock or taskbar.')
      : t('toast.installNo', 'Not installed. Your browser will offer again later.'));
  }catch(_){ /* the dialog was already open, or the event went stale */ }
  installSync();
}

export function setLayoutEdit(on, fromSettings){
  if(!LAYOUT_EDIT) return;
  LAYOUT_MODE=!!on;
  layoutModeSync();
  if(LAYOUT_MODE){
    // body.firstrun hides every movable card, so without this the mode
    // arrives with its outlines, its labelled controls and its Done
    // button over an empty dashboard - on a NEW INSTALL, which is
    // exactly the user this mode exists for. Reveal them the way the
    // "Show the full dashboard anyway" button does: session only, so
    // nothing is written into the saved layout.
    // Intended side effect, and it is the same one #showAll has: the
    // dashboard stays revealed after Done for the rest of the session,
    // because showAllCards() marks itself used and checkWelcome only
    // re-adds .firstrun while that mark is absent.
    // BEFORE setView below, not after: setView('dash') calls
    // checkWelcome(), and until showAllCards.used is set that call would
    // put .firstrun straight back when its fetch lands.
    if(document.body.classList.contains('firstrun')){
      showAllCards();
      // Dropping .firstrun clears BOTH of renderLayoutTip's onboarding
      // gates at once: .nojobs is not set during a first run either (no
      // server means checkWelcome's `ready` is false, and that branch
      // REMOVES nojobs). So the next checkWelcome - setView back to the
      // dashboard, say - would coach someone who has not added a server
      // yet, which is the noise those gates exist to suppress. Retire
      // the coach here instead: it only ever existed to point at this
      // door, the user has just walked through it, and every other route
      // into the mode already dismisses it (the #layoutOpen and
      // #setLayoutMode listeners, and the card context menu).
      dismissLayoutTip();
    }
    // Switching the mode on from Settings has to show the thing being
    // customised, or the click looks like it did nothing.
    if(fromSettings && inSettings) setView('dash');
    const p=document.getElementById('layoutPanel');
    if(p) p.scrollIntoView({block:'nearest'});
    // Keyboard entry lands on Done, so the way out is the first thing in
    // the tab order rather than eleven cards away.
    const done=document.getElementById('layoutDone'); if(done) done.focus();
    announce(t('layout.mode.a11y.on','Customising layout. Every card that can be rearranged now shows labelled controls to move, resize, compact or hide it. Press Escape when you have finished.'));
  }else{
    // Back to the quiet resting state: the body class is the only thing
    // the mode ever set, so dropping it restores every control at once.
    const d=document.getElementById('layoutOpen');
    if(d && !inSettings) d.focus();
    announce(t('layout.mode.a11y.off','Finished customising layout.'));
  }
  // Card widths never change, but the labels can wrap a heading onto a
  // second line - which changes a card's measured height, and the dense
  // preset reserves its grid rows from exactly that measurement.
  applyDenseMasonry();
  redrawCanvases();
}

export function toggleLayoutEdit(fromSettings){ setLayoutEdit(!LAYOUT_MODE, fromSettings); }

// Escape leaves the mode, from the shared global chain. But the mode is
// NOT the same kind of thing as the nine handlers beside it there: every
// one of those closes a transient overlay and no-ops when its overlay is
// shut, whereas this exits a persistent page state. Left unconditional it
// collapsed two layers on one keypress - right-click a card while
// customising, change your mind, press Escape to dismiss the menu, and
// you were thrown out of the mode as well. Escape dismisses the TOPMOST
// layer only, so the mode, being the bottom one, yields to anything above
// it.
//
// Detected structurally rather than from a list of overlay ids. There is
// a hardcoded list of exactly this kind further up (the shortcut-key
// guard), and it has already gone out of date twice - #shov and #pvov
// were each missing from it until someone found the hole (#shov got its
// own branch there, #pvov was added to the list on 20 Nov 2026) - which
// is the whole argument against writing a second one. Any modal here carries role=dialog because a screen reader needs
// it to, and getClientRects() is empty when it is not on screen
// (offsetParent would be wrong: these overlays are fixed-position, so it
// reads null even when they are up). A lane that adds a modal tomorrow is
// covered without knowing this exists.
export function layoutModeEsc(e){
  if(!LAYOUT_MODE) return;
  if(document.getElementById('ctxmenu')) return;              // the card menu
  for(const b of document.querySelectorAll('[role=dialog]'))
    if(b.getClientRects().length) return;                     // any open modal
  // A field's own Escape means "clear this", not "leave the mode". The
  // real case is the settings search box (#setQ, whose inline onkeydown
  // clears it): the mode survives setView, so you can be customising and
  // typing in Settings at the same time. Same test the shortcut-key
  // handler applies to its own target.
  const el=e && e.target;
  if(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
  setLayoutEdit(false);
}

// Dense masonry spans (see body.dense #dashview in the stylesheet):
// each dashboard child reserves as many 8px grid rows as its measured
// height (plus its 10px bottom margin) occupies. The observer keeps a
// span honest when content changes height - queue rows arriving, a
// card collapsing - and setting the span never changes the element's
// own height (align-items:start), so it cannot re-trigger itself.
export let denseRO=null;

export function denseSpan(c){
  if(!document.body.classList.contains('dense')||!c.offsetHeight){ c.style.gridRowEnd=''; return; }
  c.style.gridRowEnd='span '+Math.max(1,Math.ceil((c.offsetHeight+10)/8));
}

// ---- §6e stack pins and Fill gaps, both OFF by default ----------------
// Two opt-ins change WHO places the cards: a stack pin ("Stack under X"
// on the card menu) glues one card into another card's column, and the
// Fill-gaps toggle (Settings → Appearance) lets the packer drop to fewer,
// wider columns when that strands less space under short cards. While
// neither is set, placement stays the stylesheet's own auto-flow and none
// of the code below runs - the default view cannot drift from what
// shipped. Both live in layoutPrefs, so Reset layout clears them and the
// appearance export carries them with the card order.
export const DENSE_FULL=['welcomeCard','heroTiles','queueCard','sysBar','layoutTip','layoutBar','hiddenBar'];

export function denseFull(el){ return DENSE_FULL.includes(el.id) || !el.classList.contains('card'); }

// The saved pins, sanitised per read. A pin whose anchor is hidden stays
// SAVED (the pack pass ignores it until the anchor returns), but a pin
// onto a card that no longer exists, onto a full-width strip or onto
// itself is meaningless and is dropped here.
export function denseStackMap(){
  const s=layoutPrefs().stack, out={};
  for(const id in s){
    const c=document.getElementById(id), an=document.getElementById(s[id]);
    if(c&&an&&id!==s[id]&&!denseFull(c)&&!denseFull(an)) out[id]=s[id];
  }
  return out;
}

// One packing pass over the visible children, in 8px grid rows: first
// fit, row-major scan - the same order the stylesheet's `row dense`
// auto-placement uses, so with no pins and the natural column count this
// reproduces the browser's own layout. A full-width strip starts below
// every column; the space it strands stays on the per-column free lists,
// so a later card can still rise into a hole above the strip, which is
// what the auto-flow does too. A pinned card goes into its anchor's
// column at the first free row past the anchor; a pin whose anchor sits
// later in DOM order waits, and the waiting set is drained repeatedly
// until a round places nothing, so a chain of any depth resolves in any
// DOM order. Only a genuine cycle degrades to auto placement.
export function densePack(items,K,pins){
  const free=Array.from({length:K},()=>[]), tail=new Array(K).fill(0);
  const placed={}; let cells=0;
  const fit=(col,s,min)=>{
    for(const g of free[col]){ const r=Math.max(g[0],min); if(r+s<=g[1]) return r; }
    return Math.max(tail[col],min);
  };
  const take=(col,r,s)=>{
    for(let i=0;i<free[col].length;i++){
      const g=free[col][i];
      if(r>=g[0]&&r+s<=g[1]){
        const keep=[];
        if(r>g[0]) keep.push([g[0],r]);
        if(r+s<g[1]) keep.push([r+s,g[1]]);
        free[col].splice(i,1,...keep);
        return;
      }
    }
    // Gaps are created strictly below the old tail, so appending keeps
    // each free list sorted - fit() relies on that.
    if(r>tail[col]) free[col].push([tail[col],r]);
    tail[col]=Math.max(tail[col],r+s);
  };
  const put=(it,col,min)=>{ const r=fit(col,it.span,min); take(col,r,it.span);
    placed[it.id]={row:r,col,end:r+it.span}; cells+=it.span; };
  const auto=it=>{ let col=0,best=Infinity;
    for(let c2=0;c2<K;c2++){ const r=fit(c2,it.span,0); if(r<best){ best=r; col=c2; } }
    put(it,col,0); };
  const wait=[];
  for(const it of items){
    if(it.full){
      const r=Math.max(0,...tail);
      for(let c2=0;c2<K;c2++){ if(r>tail[c2]) free[c2].push([tail[c2],r]); tail[c2]=r+it.span; }
      placed[it.id]={row:r,col:0,end:r+it.span,full:true}; cells+=it.span*K;
      continue;
    }
    const a=pins[it.id], ap=a&&placed[a];
    if(ap&&!ap.full) put(it,ap.col,ap.end);
    else if(a&&items.some(x=>x.id===a&&!x.full)) wait.push(it);
    else auto(it);
  }
  // Drain the deferred set to a fixpoint, not once. One pass resolves
  // one level of the chain, and the drain keeps DOM order, so a chain
  // whose links run backwards through the page - C under B, B under A,
  // with the DOM reading C, B, A, which three Move down presses
  // produce - met C while B was still unplaced and auto-placed it. The
  // card then sat somewhere else entirely while its menu still offered
  // Unstack and the announcement had already said it sits under B
  // (review sweep 7, M9). A round that places nothing is the real cycle,
  // and only that falls back to auto.
  let pend=wait;
  while(pend.length){
    const again=[]; let moved=false;
    for(const it of pend){
      const ap=placed[pins[it.id]];
      if(ap&&!ap.full){ put(it,ap.col,ap.end); moved=true; } else again.push(it);
    }
    if(!moved){ again.forEach(auto); break; }
    pend=again;
  }
  const H=Math.max(0,...tail);
  // Hc = the rows the COLUMN cards stand in, excluding the full-width
  // strips, which cost the same rows at every K. The tolerance test in
  // denseColumns must compare Hc, not H: measured against H, a page
  // whose full strips dominate lets the one-column packing (waste 0 by
  // definition) inside the band, and Fill gaps collapses the whole
  // dashboard to a single column - found live on a near-empty install.
  const fullRows=items.reduce((a,it)=>a+(it.full?it.span:0),0);
  return {placed,H,Hc:H-fullRows,waste:K*H-cells};
}

// Fill gaps: how many columns. Fewer, wider columns can strand less space
// under short cards at the price of a somewhat taller page, so a count
// only qualifies while its packing stays within 15% of the shortest one;
// among those the least-waste count wins, ties to the wider spread. The
// choice is cached against everything that should legitimately move it -
// width, the visible cards and their order, the pins - and deliberately
// NOT against card heights: heights change on every tick, and a count
// re-derived from them could flap forever, because column width feeds
// card height feeds the count. A stale count self-corrects on the next
// resize or rearrangement.
export let balK=0, balSig='';

export function denseColumns(items,W,N,pins,balance){
  if(!balance||N<2||items.length<2) return N;
  const sig=W+'|'+items.map(i=>i.id).join(',')+'|'+JSON.stringify(pins);
  if(sig===balSig) return balK;
  const packs=[]; let floor=Infinity;
  for(let k=1;k<=N;k++){ packs[k]=densePack(items,k,pins); floor=Math.min(floor,packs[k].Hc); }
  let best=N, bw=Infinity;
  for(let k=N;k>=1;k--){
    if(packs[k].Hc>Math.ceil(floor*1.15)) continue;
    if(packs[k].waste<bw){ bw=packs[k].waste; best=k; }
  }
  balSig=sig; balK=best;
  return best;
}

export let denseCustom=false, densePackRAF=0;

export function scheduleDensePack(){
  if(densePackRAF) return;
  densePackRAF=requestAnimationFrame(()=>{ densePackRAF=0; applyDenseMasonry(); });
}

export function applyDenseMasonry(){
  const dash=document.getElementById('dashview');
  const kids=/** @type {HTMLElement[]} */ ([...dash.children]);
  const clearPlace=()=>{ kids.forEach(c=>{ c.style.gridRowStart=''; c.style.gridColumnStart=''; });
    dash.style.gridTemplateColumns=''; };
  if(!document.body.classList.contains('dense')){
    kids.forEach(c=>{ c.style.gridRowEnd=''; });
    clearPlace();
    if(denseRO){ denseRO.disconnect(); denseRO=null; }
    denseCustom=false;
    return;
  }
  const pins=denseStackMap(), balance=layoutPrefs().balance===true;
  denseCustom=balance||Object.keys(pins).length>0;
  // One observer for both modes: a height change re-spans that card
  // alone in auto mode, and re-packs everything (coalesced to a frame)
  // in custom mode - placement there is global, one card growing can
  // move its neighbours.
  if(!denseRO) denseRO=new ResizeObserver(es=>{
    if(denseCustom) scheduleDensePack();
    else es.forEach(e=>denseSpan(e.target));
  });
  kids.forEach(c=>denseRO.observe(c));
  if(!denseCustom){ clearPlace(); kids.forEach(denseSpan); return; }
  // All reads before any write, so this is one layout pass. Writing the
  // placement never changes an element's own size (every column is the
  // same 1fr width), so the observer cannot re-trigger this - except
  // once, when the column COUNT changes width, and that settles because
  // the count is cached above.
  const items=[]; let idx=0;
  for(const c of kids){
    if(!c.offsetHeight) continue;
    items.push({ id:c.id||('i'+idx), el:c, full:denseFull(c),
      span:Math.max(1,Math.ceil((c.offsetHeight+10)/8)) });
    idx++;
  }
  kids.forEach(c=>{ if(!c.offsetHeight){ c.style.gridRowStart=''; c.style.gridRowEnd=''; c.style.gridColumnStart=''; } });
  // The natural track count, the same arithmetic as the stylesheet's
  // repeat(auto-fill,minmax(360px,1fr)) with its 10px column gap. The
  // explicit template below always replaces the auto-fill while custom
  // placement is on, so the two counts never have to agree to the pixel.
  const W=dash.clientWidth, N=Math.max(1,Math.floor((W+10)/370));
  const K=denseColumns(items,W,N,pins,balance);
  const pack=densePack(items,K,pins);
  dash.style.gridTemplateColumns='repeat('+K+',minmax(0,1fr))';
  for(const it of items){
    const p2=pack.placed[it.id];
    it.el.style.gridRowStart=String(p2.row+1);
    it.el.style.gridRowEnd='span '+it.span;
    // Full-width strips keep their stylesheet grid-column:1/-1.
    it.el.style.gridColumnStart = p2.full ? '' : String(p2.col+1);
  }
}

// §6e the pin itself, from the card menu. By id, not position, so the
// pinned card follows its anchor wherever the anchor is moved. An empty
// anchorId clears the pin.
export function cardStack(id, anchorId){
  const p=layoutPrefs();
  if(anchorId) p.stack[id]=anchorId; else delete p.stack[id];
  saveLayoutPrefs(p);
  applyDenseMasonry();
  dismissLayoutTip();
  const c=document.getElementById(id);
  announce(anchorId
    ? t('layout.stacked','{card} now sits under {anchor}',
        {card:cardLabel(c), anchor:cardLabel(document.getElementById(anchorId))})
    : t('layout.unstacked','{card} is placed automatically again',{card:cardLabel(c)}));
}

// The Fill-gaps toggle (Settings → Appearance).
export function setDenseBalance(on){
  const p=layoutPrefs();
  p.balance=on===true;
  saveLayoutPrefs(p);
  applyDenseMasonry();
}

export function applyDensity(){
  document.body.classList.toggle('compact', uiCompact());
  document.body.classList.toggle('dense', uiDense());
  applyDenseMasonry();
  // Padding changes the box the canvases live in, so redraw AFTER the
  // browser has laid the new sizes out - fit() re-measures every frame.
  // redrawCanvases already defers to a frame of its own.
  redrawCanvases();
}

/** @returns {HTMLElement[]} */
export function movableCards(){
  // Everything but the welcome banner and the throughput hero: the hero
  // stays the headline, pinned above the tiles, so it never enters the
  // order or the drag set. Hide and compact still reach it - through
  // manageableCards, applyDensity and applyCardArrangement, each of
  // which folds it in by id - so "not movable" is exactly what this
  // exclusion means, and no more.
  return /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#dashview>.card')])
    .filter(c=>c.id && c.id!=='welcomeCard' && c.id!=='heroCard');
}

// A card can be off the dashboard for reasons that are nothing to do
// with the user's own layout: a body class the app sets, or an inline
// display the stats tick owns. That is a different question from "may
// the user hide this?" (see manageableCards), and every consumer of card
// ORDER has to ask this one - the arrows, the context menu and the
// position announcement must all walk the same sequence, or Up/Down
// steps past something nobody can see and reads as a dead key while the
// announcement counts cards that are not on screen.
//
// Derived from classes and state, NEVER measured. setView() sets
// `#dashview{display:none}` while Settings is open, so from the card
// manager - which lives in Settings - every dashboard card measures as
// invisible, and an offsetParent/getClientRects test would refuse every
// press. That is the whole touch-primary route, gone.
//
// Deliberately NOT listed below: .firstrun, which hides every movable
// card at once. There is nothing to step past then, so the answer would
// be the same for all of them and the manager's arrows would go
// uniformly dead during setup - and the layout mode now clears .firstrun
// on the way in anyway (see setLayoutEdit).
export function systemHidden(c){
  if(!c) return true;
  const b=document.body.classList;
  const tab=(document.getElementById('dashview')?.dataset.dashtab)||'overview';
  const isSysCard=isSysCardId(c.id);
  if(tab==='overview' && isSysCard) return true;
  if(tab==='system' && !isSysCard) return true;
  // Indexer off: Browse is a view onto an index this install does not have.
  if(c.id==='browseCard' && b.contains('noidx')) return true;
  // No indexer of either kind - EXCEPT while the card carries the give-up
  // list. That list is the one route back out of give-up state, so the
  // stylesheet deliberately shows the card through .nowatch for it (the
  // `#watchCard.hasgu` rule), and treating it as hidden here would drop
  // an on-screen card out of the arrows: the inverse bug.
  if(c.id==='watchCard' && b.contains('nowatch') && !c.classList.contains('hasgu')) return true;
  // And the cards that ship display:none and are turned on by a tick
  // with something to put in them - #rescard, #provcard. The
  // inline style IS the state here (the tick writes it), so reading it
  // back is not a layout probe.
  return c.style.display==='none';
}

// The sequence a card actually moves through, in screen order: what the
// user can see, minus what they have hidden themselves. One definition,
// shared by moveCard, the context menu's first/last state and the card
// manager's arrows, so a press moves a card exactly as far as the
// announcement says it did.
export function orderedVisibleCards(){
  return movableCards().filter(c=>!c.classList.contains('userhidden') && !systemHidden(c));
}

// Why a card has no bottom-edge grip, in words, translated. A string
// rather than a data- attribute so it does not sit in the markup in
// English on 27 other locales. Returns '' for the cards that DO resize,
// so a caller can just ask every card and render what comes back.
export function cardFixedReason(c){
  const k=c && c.dataset ? c.dataset.fixedh : '';
  if(k==='chart') return t('card.fixed.chart','Drag the bottom of the chart to resize this card.');
  if(k) return t('card.fixed','This card is always the same size: it shows a fixed set of things, so there is nothing to scroll.');
  return '';
}

export function cardLabel(c){
  // The hero has no h3; its "Throughput" .sub line is the heading, and
  // it is already translated in place, so reading it here keeps every
  // label on one rule (the card's own visible title, whatever language).
  const h=c.querySelector('h3, .hero .sub');
  const t=h && h.childNodes.length ? h.childNodes[0].textContent.trim() : '';
  return t || c.id;
}

export function hideCard(id, on){
  const p=layoutPrefs();
  p.hidden=p.hidden.filter(x=>x!==id);
  if(on) p.hidden.push(id);
  saveLayoutPrefs(p);
  const c=document.getElementById(id);
  if(c) c.classList.toggle('userhidden', on);
  if(id==='queueCard') syncHeroActive();
  renderHiddenBar();
  renderCardMgr();
  dismissLayoutTip();
  // The first-hide reassurance lives HERE, not in the ✕'s onclick:
  // hideCard has several doors (card ✕, context menu, Settings card
  // list) and the promise must hold through all of them. Not during
  // first-run - the welcome look chooser narrates itself and the bar
  // is display:none under body.firstrun anyway.
  if(on && !document.body.classList.contains('firstrun')) hiddenBarNudge();
}

// A word that acts like a button. These were <a> with an onclick and
// nothing else, which no keyboard can reach - and the bar is the ONLY
// way back for a card you hid, so "hide" was a one-way door for anyone
// not using a mouse.
export function barLink(text, title, fn){
  const a=document.createElement('a');
  a.textContent=text; a.title=title; a.setAttribute('aria-label', title);
  a.setAttribute('role','button'); a.tabIndex=0;
  a.onclick=fn;
  a.addEventListener('keydown', e=>{
    if(e.key!=='Enter' && e.key!==' ') return;
    e.preventDefault(); fn();
  });
  return a;
}

export function renderHiddenBar(){
  const bar=document.getElementById('hiddenBar'), p=layoutPrefs();
  const tab=(document.getElementById('dashview')?.dataset.dashtab)||'overview';
  const isSysCard=isSysCardId;
  const hid=p.hidden.filter(id=>document.getElementById(id)&&(tab==='system'?isSysCard(id):!isSysCard(id)));
  bar.classList.toggle('empty', !hid.length);
  // Nothing hidden. Three outcomes, and which one you get turns on
  // whether this device has card tools at all.
  if(!hid.length){
    // Empty state: until this user has hidden a card once, the bar still
    // renders one dim line saying what would land here. The hide button's
    // only promise of reversibility used to live in its hover tooltip,
    // which is invisible at the moment someone hesitates over the ✕.
    // After the first real hide (cardHideSeen) an empty bar disappears
    // for good - reassurance, not furniture.
    if(LAYOUT_EDIT && !hid.length && !localStorage.cardHideSeen){
      bar.style.display='';
      bar.textContent=t('layout.hiddenEmpty','Hidden cards land here. Click a name to bring it back.');
      return;
    }
    // A fine pointer with nothing to restore and the reassurance already
    // seen: the bar is furniture, as it always was.
    if(LAYOUT_EDIT){ bar.style.display='none'; return; }
    // Without a fine pointer there are no card tools at all, so this line
    // is the only thing on the dashboard that can say the cards are
    // arrangeable. Fall through and render it: with nothing hidden that
    // leaves just the door to the manager.
  }
  bar.style.display='';
  bar.replaceChildren();
  if(hid.length){
    bar.appendChild(document.createTextNode(t('layout.hidden','Hidden:')+' '));
    hid.forEach((id,i)=>{
      if(i) bar.appendChild(document.createTextNode(' · '));
      bar.appendChild(barLink(cardLabel(document.getElementById(id)),
        t('layout.show.title','show this card again'), ()=>hideCard(id, false)));
    });
  }
  if(!LAYOUT_EDIT){
    if(hid.length) bar.appendChild(document.createTextNode(' · '));
    bar.appendChild(barLink(t('layout.arrange','Arrange cards'),
      t('layout.arrange.title','choose which cards to show, compact them and change their order'),
      openCardMgr));
  }
}

// The dashboard's pointer at the manager: the Hidden bar's "Arrange
// cards" and the header's ⋯ > Customise layout. Settings is a separate
// view, so this both switches to it and lands on the list rather than
// the top of the Interface card.
// Not through setGoCard: its smooth scroll to the card top raced the one
// below and won, so this landed a screen short. And the jump is instant
// and done twice: the settings sections above the list render lazily
// (content-visibility), so the first jump paints them at their real
// height and moves the list; the second lands where it really is.
export function openCardMgr(){
  if(!inSettings) showSettings();
  const c=/** @type {HTMLElement[]} */ (setCards()).find(x=>x.dataset.sk==='interface');
  if(c) setGoGroup(c.dataset.sg, true);
  const go=()=>{
    const row=document.getElementById('rowCardMgr'); if(!row) return null;
    const hh=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hdrh'))||0;
    scrollTo({top:Math.max(0,row.getBoundingClientRect().top+scrollY-hh-16),behavior:'instant'});
    return row;
  };
  requestAnimationFrame(()=>{ go(); requestAnimationFrame(()=>{
    const row=go(); if(!row) return;
    row.classList.remove('clickflash'); void row.offsetWidth; row.classList.add('clickflash');
    const first=/** @type {HTMLElement|null} */ (document.querySelector('#cardMgr input,#cardMgr button:not([disabled])'));
    if(first) first.focus({preventScroll:true});
  }); });
  return false;
}


// ---- §6b the card manager -------------------------------------------
// Same three operations as the card tools, as form controls. It owns no
// state of its own: every row reads the live DOM and layoutPrefs, and
// every control calls the function the desktop control calls.
export function manageableCards(){
  // Same exclusions as the first-run look chooser: a card a body class
  // already suppresses must not be listed, because a tick that visibly
  // does nothing reads as broken.
  // The hero leads the list: it is hideable and compactable like any
  // other card (the Reddit ask), just never movable - so its row's
  // arrows come out disabled through the ordinary i===-1 path in
  // renderCardMgr, the same state a system-hidden card gets.
  const hero=document.getElementById('heroCard');
  const mcards=movableCards()
    .filter(c=>!(c.id==='browseCard'&&document.body.classList.contains('noidx')))
    .filter(c=>!(c.id==='watchCard'&&document.body.classList.contains('nowatch')));
  if(hero) mcards.unshift(hero);
  return mcards;
}

export function cmBtn(card, dir){
  const b=document.createElement('button');
  b.className='ghost mini '+(dir<0?'cmup':'cmdn');
  setChildren(b, svgIcon('i-arrow-down'));
  const lbl=dir<0 ? t('set.ui.cards.up','Move {card} up',{card:cardLabel(card)})
                  : t('set.ui.cards.down','Move {card} down',{card:cardLabel(card)});
  b.title=lbl; b.setAttribute('aria-label',lbl);
  b.dataset.cm=card.id; b.dataset.k=dir<0?'up':'down';
  // No renderCardMgr here: persistOrder does it, and a second render
  // would run with the pressed button already detached, losing focus.
  b.onclick=()=>moveCard(card, dir);
  return b;
}

export function cmBox(card, kind, on, text, aria, fn){
  const l=document.createElement('label');
  const i=document.createElement('input');
  i.type='checkbox'; i.checked=on;
  i.setAttribute('aria-label', aria);
  i.dataset.cm=card.id; i.dataset.k=kind;
  i.onchange=()=>fn(i.checked);   // the op re-renders - see cmBtn
  l.append(i, document.createTextNode(' '+text));
  return l;
}

export function renderCardMgr(){
  const host=document.getElementById('cardMgr'); if(!host) return;
  // Every control is rebuilt on every change, so focus has to be put
  // back by identity or the keyboard lands at the top of the page after
  // one press. Moving a card to an end DISABLES the arrow that moved it,
  // which is exactly when focus would be lost: fall back to the arrow
  // pointing the other way, the convention a disabled end-stop needs.
  const a=/** @type {HTMLElement|null} */ (document.activeElement);
  const keep=(a&&host.contains(a)&&a.dataset.cm)?{cm:a.dataset.cm,k:a.dataset.k}:null;
  const p=layoutPrefs(), cards=manageableCards();
  // moveCard walks the VISIBLE cards only (stepping past something
  // invisible reads as a dead key), so a hidden card cannot be moved -
  // its arrows say so rather than doing nothing.
  // The ROWS and the SEQUENCE are two different sets on purpose:
  // hideability is what a row offers, rendered-ness is what an arrow
  // steps through. Rows come from manageableCards(); positions come from
  // the same orderedVisibleCards() moveCard walks, so the arrows here
  // enable and disable exactly as the presses will behave. A card that
  // is on screen but has no row (the give-up watchlist under .nowatch)
  // still occupies its place in the sequence, and a row whose card the
  // app has hidden gets i===-1 and both arrows disabled.
  const seq=orderedVisibleCards();
  host.replaceChildren(...cards.map(c=>{
    const hidden=p.hidden.includes(c.id), i=seq.indexOf(c);
    const row=document.createElement('div');
    row.className='cmrow'+(hidden?' cmoff':'');
    const nm=document.createElement('span');
    nm.className='cmname'; nm.textContent=cardLabel(c);
    const ctl=document.createElement('span'); ctl.className='cmctl';
    ctl.append(
      cmBox(c,'show',!hidden,t('set.ui.cards.show','Show'),
        t('set.ui.cards.showcard','Show {card}',{card:cardLabel(c)}),
        on=>hideCard(c.id,!on)));
    const up=cmBtn(c,-1), dn=cmBtn(c,1);
    up.disabled = hidden || i<=0;
    dn.disabled = hidden || i<0 || i>=seq.length-1;
    ctl.append(up, dn);
    row.append(nm, ctl);
    return row;
  }));
  if(!keep) return;
  const pick=k=>/** @type {HTMLButtonElement|HTMLInputElement|null} */ (host.querySelector('[data-cm="'+keep.cm+'"][data-k="'+k+'"]'));
  let el=pick(keep.k);
  if(!el || el.disabled){
    const alt=keep.k==='up'?'down':keep.k==='down'?'up':null;
    if(alt) el=pick(alt);
  }
  if(el && !el.disabled) el.focus({preventScroll:true});
}

// First hide ever: flash the bar and say where the card went. Fires
// once per browser (cardHideSeen), from hideCard so every hide door is
// covered. Marking cardHideSeen also retires the empty-state line above.
export function hiddenBarNudge(){
  if(localStorage.cardHideSeen) return;
  localStorage.cardHideSeen='1';
  const bar=document.getElementById('hiddenBar');
  bar.classList.remove('flash'); void bar.offsetWidth; bar.classList.add('flash');
  toast(t('layout.hiddenFirst','Card hidden. Click its name in the Hidden bar at the bottom to bring it back.'));
}

export let dragCard=null, chartHT=0;

// Set .draggable for the life of one press and no longer. Disarming on
// mouseup as well as dragend matters now: a press that never became a drag
// used to leave the card draggable for good, which went unnoticed while
// only a 24px glyph could arm it and would not while a whole heading can -
// a stuck flag turns every later click on the card into a card drag.
// A real drag swallows the mouseup, so dragend is what clears that one.
export function armDrag(c){
  c.draggable=true;
  document.addEventListener('mouseup', ()=>{ if(dragCard!==c) c.draggable=false; }, {once:true});
}


// A real grip on the bottom edge of every chart. Replaces the browser's
// native resize:vertical, whose grabber sits in the bottom-right corner
// and reads as decoration - the one person who asked for resizable charts
// could not find it. Persistence is unchanged: the ResizeObserver above
// watches the wrapper and does not care what changed its height.
export function addChartGrips(){
  for(const w of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.chartwrap'))){
    const hostCard=w.closest('.card');
    if(hostCard && hostCard.querySelector(':scope > .cardgrip')) continue;
    if(w.querySelector(':scope > .chgrip')) continue;
    const g=document.createElement('div');
    g.className='chgrip'; g.tabIndex=0;
    g.setAttribute('role','separator'); g.setAttribute('aria-orientation','horizontal');
    const lbl=t('chart.resize','Drag to make this chart taller or shorter');
    g.setAttribute('aria-label',lbl); g.title=lbl;
    // The JS ceiling has to be the CSS one. `.chartwrap` caps at 70vh;
    // clamping to a flat 800 here meant that between 70vh and 800 the grip
    // kept following the cursor while the chart stayed put - the drag
    // reads as broken - and persistChartH then stored the CLAMPED height,
    // so the size silently snapped back on the next load. innerHeight can
    // be 0 in an embedded webview, which would otherwise cap every chart
    // at nothing.
    const capH=()=>Math.min(800, Math.round((innerHeight||1000)*0.7));
    const setH=h=>{
      w.style.height=Math.max(34,Math.min(capH(),h))+'px';
      // SYNCHRONOUS, and only this chart: the one whose box just changed.
      // Deferring to a frame is what made the drag smear.
      redrawOne(w.querySelector('canvas'));
    };
    let pid=null, y0=0, h0=0;
    g.addEventListener('pointerdown', e=>{
      pid=e.pointerId; y0=e.clientY; h0=w.getBoundingClientRect().height;
      g.setPointerCapture(pid); g.classList.add('on');
      e.preventDefault();          // don't start a text selection or a card drag
    });
    g.addEventListener('pointermove', e=>{ if(pid!==null) setH(h0+(e.clientY-y0)); });
    const end=()=>{ if(pid===null) return;
      try{ g.releasePointerCapture(pid); }catch(_){}
      pid=null; g.classList.remove('on'); dismissLayoutTip(); };
    g.addEventListener('pointerup', end);
    g.addEventListener('pointercancel', end);
    // Keyboard: the charts are resizable for people who need them bigger,
    // so it cannot be drag-only.
    g.addEventListener('keydown', e=>{
      if(e.key!=='ArrowUp' && e.key!=='ArrowDown') return;
      e.preventDefault();
      setH(w.getBoundingClientRect().height + (e.key==='ArrowDown'?1:-1)*(e.shiftKey?24:8));
      dismissLayoutTip();
    });
    w.appendChild(g);
  }
}

// ---- History card sizing ------------------------------------------
// HIST_ROWS/HIST_COLOR come from the daemon (like unit_bits) so every
// browser pointed at it agrees; expanded-ness and the dragged height are
// this browser's business and live in layoutPrefs beside the chart
// heights.
export let HIST_ROWS=10, HIST_COLOR=true;

export function _set_HIST_ROWS(__v){ return (HIST_ROWS = __v); }


export function histRows(){ return HIST_ROWS; }

export function histExpanded(){ return !!layoutPrefs().histExpanded; }

export function setHistExpanded(on){
  const p=layoutPrefs(); p.histExpanded=!!on; saveLayoutPrefs(p);
  // The window size changed - refetch it from the store.
  _set_histLimitOverride(0);
  _set_dashHRev(0); renderHistory(); tick();
  renderCardMgr();
  dismissLayoutTip();
}

export function applyHistColor(on){
  HIST_COLOR=!!on;
  document.body.classList.toggle('histcolor', HIST_COLOR);
}

export function cleanTitleEnabled(){ return localStorage.nzbfastCleanTitle==='1'; }

export function setCleanTitle(on){
  localStorage.nzbfastCleanTitle=on?'1':'0';
  renderQueue();
  renderHistory();
  toast(t('toast.savedBrowser','Saved for this browser.'));
}

// Format noisy Usenet release stems into "Movie Name (Year)" or "Show · S01E02"
// when the user enables "Clean release titles". Falls back to raw if nothing matches.
export function cleanTitle(raw){
  if(!raw) return '';
  const s=String(raw).trim().replace(/\.nzb$/i,'').trim();
  const norm=x=>x.replace(/[._]+/g,' ').replace(/[\s\-(\[]+$/,'').replace(/\s+/g,' ').trim();
  let m=s.match(/^(.+?)[\s._-]+(S\d{1,2}E\d{1,3}(?:[-–]?E\d{1,3})*)(?=[\s._-]|$)/i);
  if(m){
    let show=norm(m[1]);
    const ym=show.match(/^(.+?)\s+(?:\(?(19\d\d|20\d\d)\)?)$/);
    if(ym&&ym[1].trim()) show=`${ym[1].trim()} (${ym[2]})`;
    return `${show} \u00b7 ${m[2].toUpperCase()}`;
  }
  m=s.match(/^(.+?)[\s._-]+(19\d\d|20\d\d)[.\s_-](\d{2})[.\s_-](\d{2})(?=[\s._-]|$)/);
  if(m){
    const show=norm(m[1]);
    if(show) return `${show} \u00b7 ${m[2]}-${m[3]}-${m[4]}`;
  }
  m=s.match(/^(.+?)[\s._-]+S(\d{1,2})(?=[\s._-]+(?:2160p|1080p|720p|480p|WEB|BluRay|HDTV|DVDRip|REMUX|COMPLETE|x264|x265|H\.?264|H\.?265|HEVC|AV1|PROPER|REPACK|MULTI)|$)/i);
  if(m){
    const show=norm(m[1]);
    if(show) return `${show} \u00b7 S${m[2]}`;
  }
  m=s.match(/^(.+?)\s*\((19\d\d|20\d\d)\)/);
  if(m){
    const title=norm(m[1]);
    if(title) return `${title} (${m[2]})`;
  }
  const techRe=/^(?:2160p|1080p|720p|480p|4K|UHD|WEB|BluRay|BDRip|BRRip|HDTV|DVDRip|REMUX|MULTI|x264|x265|H\.?264|H\.?265|HEVC|AV1|AAC|AC3|DDP|DTS|Atmos|TrueHD|HDR|DV|PROPER|REPACK|INTERNAL|EXTENDED|DIRECTORS|UNRATED|HYBRID|MA|IMAX)/i;
  const yrs=[];
  const yre=/[\s._-]+(19\d\d|20\d\d)(?=[\s._-]|$)/g;
  let ym;
  while((ym=yre.exec(s))!==null){
    const before=norm(s.slice(0,ym.index));
    if(!before) continue;
    const after=s.slice(ym.index+ym[0].length).replace(/^[\s._-]+/,'');
    yrs.push({before,year:ym[1],tech:techRe.test(after),hasAfter:!!after});
  }
  const pick=yrs.filter(y=>y.tech).pop()||yrs.filter(y=>y.hasAfter).pop()||yrs.pop();
  if(pick) return `${pick.before} (${pick.year})`;
  return raw;
}

export function displayTitle(raw, ident, arrTitle){
  const r=raw||'';
  if(!cleanTitleEnabled()) return r;
  if(arrTitle) return arrTitle;
  const c=cleanTitle(r);
  if(c!==r) return c;
  if(ident){
    const ci=cleanTitle(ident);
    if(ci!==ident) return ci;
  }
  return r;
}

// Chip tints, one switch each. Body classes rather than a re-render: the
// tint classes are already on every chip in the queue AND the history,
// so flipping a class on <body> recolours both instantly and cannot fall
// out of step with rows that happen not to have re-rendered yet.
export let MEDIA_CHIP_COLOR=true, SHAPE_CHIP_COLOR=true;

export function applyChipColor(media, shape){
  if(media!==undefined) MEDIA_CHIP_COLOR=!!media;
  if(shape!==undefined) SHAPE_CHIP_COLOR=!!shape;
  // Called with no arguments straight from the checkboxes, which are the
  // truth the user just set.
  if(media===undefined){
    const m=/** @type {HTMLInputElement|null} */ (document.getElementById('s_media_chip_color'));
    if(m) MEDIA_CHIP_COLOR=m.checked;
  }
  if(shape===undefined){
    const s=/** @type {HTMLInputElement|null} */ (document.getElementById('s_shape_chip_color'));
    if(s) SHAPE_CHIP_COLOR=s.checked;
  }
  document.body.classList.toggle('chipcolor-media', MEDIA_CHIP_COLOR);
  document.body.classList.toggle('chipcolor-shape', SHAPE_CHIP_COLOR);
}

// A dragged height becomes a MAX height with the rows scrolling inside,
// not a fixed one: capping a card that only has three rows in it would
// leave a box of empty space.
// ---- resizable cards -------------------------------------------------
// Any card that grows with the number of things in it: the queue, the
// browse results, the watchlist, the history. All of them behave the
// same, so none of this is per-card any more - a card opts in by having
// a .cardgrip with data-card, and its growable part in a .cardscroll.
//
// Takes the prefs to apply, so a drag can size from an in-memory object
// without touching localStorage on every pointermove.
export function applyCardCap(cardId, p){
  const c=document.getElementById(cardId); if(!c) return;
  const h=((p||layoutPrefs()).cardH||{})[cardId];
  if(!h){ c.classList.remove('capped'); c.style.height=''; c.style.maxHeight=''; return; }
  c.classList.add('capped');
  // A CEILING, not a size. A dragged height used to be the card's fixed
  // height so it could be opened beyond the list it held, but that left
  // a one-row queue sitting on a block of empty card. Now a short list
  // shrinks the card to fit, and the dragged height is where a long
  // list stops growing and starts scrolling.
  c.style.height='';
  c.style.maxHeight=h+'px';
  // No arithmetic for the inner scroller: the card is a flex column and
  // .cardscroll is flex:1, so it takes whatever is left after the heading
  // and controls. Working that out by summing offsetHeight of the
  // siblings forced a layout on every move and got it wrong whenever a
  // control wrapped.
}

export function applyAllCardCaps(p){
  /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.cardgrip[data-card]')).forEach(g=>applyCardCap(g.dataset.card, p));
}

export function addCardGrips(){
  /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.cardgrip[data-card]')).forEach(g=>{
    if(g.dataset.wired) return;
    const c=document.getElementById(g.dataset.card);
    if(!c) return;
    g.dataset.wired='1';
    const id=g.dataset.card;
    const lbl=t('card.grip','Drag to make this list shorter or taller');
    g.setAttribute('aria-label',lbl); g.title=lbl;
    // A move only sizes the card, off an in-memory prefs object; the
    // write happens once, when the drag ends. Doing both on every move
    // meant three localStorage reads with a JSON.parse each, a stringify,
    // a synchronous write and a forced reflow, 60+ times a second.
    let pend=null;
    const size=(h,persist)=>{
      const p=layoutPrefs();
      p.cardH=p.cardH||{};
      // Always stored. The old rule deleted the size once a drag reached
      // the content height - which, back when this was a max-height, was
      // the only thing above it that could be expressed. It is what made
      // a card spring back to full the instant you let go. Clamped to the
      // viewport so a card can never be taller than the screen.
      p.cardH[id]=Math.max(140, Math.min(Math.round(h), Math.round((innerHeight||900)*0.9)));
      if(persist){ saveLayoutPrefs(p); pend=null; } else { pend=h; }
      applyCardCap(id, p);
      // Resizing a card squashes any canvas inside it - History's
      // verify-health strip goes from 46px to its 34px floor - and
      // nothing redrew them, so the drag showed a stretched bitmap until
      // the ResizeObserver debounce fired 250ms after you stopped.
      // Synchronous for the same reason the chart grips are: deferring a
      // frame is what makes it smear.
      c.querySelectorAll('.chartwrap>canvas[id]').forEach(redrawOne);
    };
    let pid=null,y0=0,h0=0;
    g.addEventListener('pointerdown',e=>{
      pid=e.pointerId; y0=e.clientY; h0=c.getBoundingClientRect().height;
      g.setPointerCapture(pid); g.classList.add('on'); e.preventDefault();
    });
    g.addEventListener('pointermove',e=>{ if(pid!==null) size(h0+(e.clientY-y0), false); });
    const end=()=>{ if(pid===null) return; try{g.releasePointerCapture(pid);}catch(_){} pid=null;
      g.classList.remove('on'); if(pend!==null){ size(pend, true); dismissLayoutTip(); } };
    g.addEventListener('pointerup',end); g.addEventListener('pointercancel',end);
    g.addEventListener('keydown',e=>{
      if(e.key!=='ArrowUp'&&e.key!=='ArrowDown') return;
      e.preventDefault();
      size(c.getBoundingClientRect().height+(e.key==='ArrowDown'?1:-1)*(e.shiftKey?48:16), true);
      dismissLayoutTip();
    });
  });
}


// Keyboard equivalent of dragging a card past its neighbour. Hidden cards
// are skipped: stepping "past" something invisible looks like the key did
// nothing, and then the next press moves two places at once. That is true
// of a card the APP has hidden as well as one the user has, which is why
// the sequence comes from orderedVisibleCards() and not from the user's
// hide class alone - see systemHidden().
export function moveCard(c, dir){
  const seq=orderedVisibleCards();
  const i=seq.indexOf(c), j=i+dir;
  if(i<0 || j<0 || j>=seq.length) return false;
  const dash=c.parentNode;
  dash.insertBefore(c, dir<0 ? seq[j] : seq[j].nextSibling);
  persistOrder();
  announce(t('layout.moved','{card} moved to position {n} of {total}',
    {card:cardLabel(c), n:j+1, total:seq.length}));
  return true;
}

export function placeSysBar(){
  return;   // the line lives in the page footer now, not among the cards
  const dash=document.getElementById('dashview'), sysBar=document.getElementById('sysBar'), bar=document.getElementById('hiddenBar');
  if(!dash||!sysBar) return;
  const anchor=[...dash.children].find(c=>c.id==='rescard'||c.id==='provcard')||bar;
  if(anchor) dash.insertBefore(sysBar, anchor);
}

export function persistOrder(){
  const p=layoutPrefs();
  p.order=movableCards().map(c=>c.id);
  saveLayoutPrefs(p);
  placeSysBar();
  renderCardMgr();   // a drag and a manager press are the same change
  dismissLayoutTip();
  // §6e: with explicit placement on, moving a card in the DOM changes
  // nothing on screen by itself - the inline grid positions pin every
  // card where it was. Re-pack, or the move looks like it did nothing.
  if(denseCustom) scheduleDensePack();
}

export function persistChartH(){
  // Never measure a degenerate viewport (hidden embedded webviews report
  // innerHeight 0, which collapses every wrapper to its min-height -
  // persisting that would flatten the charts on the next real load).
  if(document.hidden || innerHeight<300) return;
  const p=layoutPrefs();
  document.querySelectorAll('.chartwrap>canvas[id]').forEach(cv=>{
    // Idle auto-compaction squashes wrappers temporarily; persisting that
    // height would turn a transient state into the user's saved size.
    // The hero's per-card compact pins its wraps at the same 38px with
    // the same !important, so it is the same trap: un-compacting must
    // give the chart its dragged height back, not the squashed one.
    if(cv.closest('.idlecompact') || cv.closest('#heroCard.compact')) return;
    const h=cv.parentElement.offsetHeight;
    if(h>=34) p.chartH[cv.id]=Math.min(h, 800);
  });
  saveLayoutPrefs(p);
}

// ---- movable columns on the entry lists ------------------------------
// The queue, history and browse tables: drag a heading to move the
// column, drag its trailing edge to resize it, and the arrangement
// persists in layoutPrefs beside the card order - so export, import and
// Reset layout carry it for free. The renderers keep emitting cells in
// their natural order; a MutationObserver re-applies the saved
// permutation to whatever a render just produced, so none of the three
// renderers know any of this exists. Name (the first REAL column, ci 0:
// the selection checkbox sitting ahead of it is not part of the model at
// all, see colTable) stays the flexible column - once the user resizes
// anything every OTHER column is pinned in pixels and Name absorbs the
// remainder, which keeps the
// table exactly as wide as its card (the capped-card wrapper clips
// overflow-x, so a wider table would lose its action buttons).
// The ≤640px stacked layout labels cells by nth-child and has no
// headers, so the permutation is UNDONE while that media query holds.
export const COL_TABLES=['queue','hist','idx'];

export const COL_STACKED=matchMedia('(max-width:640px)');

export function colPrefs(id){
  const c=layoutPrefs().cols[id]||{};
  return {ord:Array.isArray(c.ord)?c.ord.slice():[], w:(c.w&&typeof c.w==='object')?Object.assign({},c.w):{}};
}

export function saveColPrefs(id, cp){
  const p=layoutPrefs();
  if(!cp.ord.length && !Object.keys(cp.w).length) delete p.cols[id];
  else p.cols[id]=cp;
  saveLayoutPrefs(p);
  dismissLayoutTip();
}

// The saved order is a permutation of ORIGINAL indexes (data-ci, stamped
// at init). Sanitised on every read: a column added in a later version
// keeps its natural spot rather than vanishing, and a corrupt blob
// degrades to the natural order.
export function colOrder(id, n){
  const seen=new Set();
  const ord=colPrefs(id).ord.filter(ci=>Number.isInteger(ci)&&ci>=0&&ci<n&&!seen.has(ci)&&seen.add(ci));
  for(let i=0;i<n;i++) if(!seen.has(i)) ord.push(i);
  return ord;
}

// The leading selection checkbox (§129 2f) is NOT a user column: it is a
// fixed 26px control strip with no heading, nothing to reorder and
// nothing to resize. It is excluded from the whole subsystem - including
// the data-ci stamping - so `ci` 0 is the first REAL column (Name, the
// flexible one). Leaving it in made the 26px checkbox the flexible
// column that absorbs the table's remainder, made it draggable, and
// gave its empty heading Name's accessible label.
export function colReal(row){ return [...row.cells].filter(c=>!c.classList.contains('selcol')); }

export function colTable(id){
  const tb=/** @type {HTMLTableElement|null} */ (document.getElementById(id));
  const hr=tb&&tb.tHead&&tb.tHead.rows[0];
  if(!hr) return null;
  const cells=colReal(hr);
  // `lead` = the fixed cells ahead of the model. They never move, so
  // they stay at the front of the row and of the colgroup.
  return {tb, hr, cells, lead:hr.cells.length-cells.length, n:cells.length};
}

// Paint order + widths. `wOver` lets a live drag paint straight from an
// in-memory object so localStorage is written once, on release - the
// same rule the card-cap drag follows.
export function applyCols(id, wOver){
  const s=colTable(id); if(!s) return;
  const ord=colOrder(id, s.n), w=wOver||colPrefs(id).w;
  const stacked=COL_STACKED.matches;
  // Headers travel physically (they are display:none while stacked, so
  // they can stay permuted); handles and listeners move with them.
  const ths=s.cells;
  for(const ci of ord) s.hr.appendChild(ths.find(th=>+th.dataset.ci===ci));
  // Widths ride a colgroup in VISUAL order. fixed layout starts only
  // once a width exists: until then the table keeps the auto layout it
  // shipped with, untouched.
  let cg=/** @type {HTMLElement|null} */ (s.tb.querySelector(':scope>colgroup.usercols'));
  if(Object.keys(w).length && !stacked){
    if(!cg){ cg=document.createElement('colgroup'); cg.className='usercols'; s.tb.insertBefore(cg, s.tb.firstChild); }
    // The lead cells get a <col> each so the model's columns line up,
    // but never a width: their own CSS width (26px) rides through the
    // fixed layout from the header cell, exactly as it does today.
    while(cg.children.length>s.n+s.lead) cg.lastChild.remove();
    while(cg.children.length<s.n+s.lead) cg.appendChild(document.createElement('col'));
    ord.forEach((ci,vi)=>{ /** @type {HTMLElement} */ (cg.children[vi+s.lead]).style.width = (ci!==0&&w[ci]) ? Math.round(w[ci])+'px' : ''; });
    s.tb.style.tableLayout='fixed';
    // §186 A stored width is the user's and it wins over the stylesheet
    // - but the flexible first column may not vanish behind it. Widths
    // stored at one window size outlive a narrowing, and the leftover
    // they leave the name is what runs to zero first. So the table
    // keeps a floor of every fixed column plus a readable 120px, and
    // the card scrolls sideways past that (.cardscroll is
    // overflow-x:auto) rather than showing a nameless row.
    let fixed=0;
    for(const ci of ord) if(ci!==0&&w[ci]) fixed+=w[ci];
    for(const th of s.hr.cells)
      if(th.classList.contains('selcol')) fixed+=th.getBoundingClientRect().width;
    s.tb.style.minWidth=Math.round(fixed+120)+'px';
  } else { if(cg) cg.remove(); s.tb.style.tableLayout=''; s.tb.style.minWidth=''; }
  colApplyRows(id);
}

// Re-apply the permutation to the body rows. Runs from the observer
// after every render; a row is touched once per arrangement (__cord),
// so the steady state costs a string compare per row per tick.
export function colApplyRows(id){
  const s=colTable(id); if(!s||!s.tb.tBodies[0]) return;
  const ord=colOrder(id, s.n);
  const ident=ord.every((ci,i)=>ci===i);
  const key=(COL_STACKED.matches||ident)?'':ord.join(',');
  for(const tr of /** @type {HTMLCollectionOf<HTMLTableRowElement & {__cord?: string, __c0?: HTMLTableCellElement[]}>} */ (s.tb.tBodies[0].rows)){
    if(tr.__cord===key) continue;
    if(!tr.__c0){
      if(!key) { tr.__cord=key; continue; }        // natural order already
      // The selection cell is not in the model and never moves, so it is
      // filtered out here too - the permutation is over real cells only.
      const cells=colReal(tr);
      // Drawer and empty-state rows span the full width: leave them be.
      if(cells.length!==s.n||cells.some(td=>td.colSpan>1)) continue;
      tr.__c0=cells;
    }
    for(const ci of (key?ord:tr.__c0.map((_,i)=>i))) tr.appendChild(tr.__c0[ci]);
    tr.__cord=key;
  }
}

export function colReorder(id, from, ins){
  const s=colTable(id); if(!s) return;
  const ord=colOrder(id, s.n);
  if(from<0||from>=ord.length||ins<0||ins>ord.length) return;
  const [ci]=ord.splice(from,1);
  ord.splice(ins>from?ins-1:ins, 0, ci);
  const cp=colPrefs(id);
  cp.ord=ord.every((c,i)=>c===i)?[]:ord;
  saveColPrefs(id, cp);
  applyCols(id);
}

// First resize pins EVERY fixed column at its currently rendered width,
// so the switch to fixed layout moves nothing on screen.
export function colSnapshotW(id){
  const s=colTable(id), cp=colPrefs(id);
  if(!Object.keys(cp.w).length)
    for(const th of s.cells){
      const ci=+th.dataset.ci;
      // The 36 floor also covers a header measured while it is not
      // rendered (width 0), which would otherwise pin real columns at
      // nothing.
      if(ci!==0) cp.w[ci]=Math.max(36, Math.round(th.getBoundingClientRect().width));
    }
  return cp;
}

// Clamp a candidate width: the column keeps a usable minimum, and the
// flexible Name column keeps at least 80px of the table, so no drag can
// push the action buttons out of the clipped wrapper.
export function colClampW(id, cp, ci, px){
  const s=colTable(id);
  let others=0;
  for(const [k,v] of Object.entries(cp.w)) if(+k!==ci) others+=v;
  // The lead cells carry no entry in cp.w but do eat table width, so
  // without them the 80px Name keeps is 80 minus the checkbox strip.
  for(const th of s.hr.cells)
    if(th.classList.contains('selcol')) others+=th.getBoundingClientRect().width;
  return Math.max(36, Math.min(px, s.tb.clientWidth-80-others));
}

// Which column a resize handle actually drives: its own for a fixed
// column; for the flexible Name column the next visual one, inverted -
// widening Name IS shrinking its neighbour.
export function colResizeTarget(id, th){
  const ci=+th.dataset.ci;
  if(ci!==0) return {ci, inv:1};
  const nx=th.nextElementSibling;
  return nx?{ci:+nx.dataset.ci, inv:-1}:null;
}

// Naming a heading: its own text, and for the headings that carry only
// per-row buttons (queue, history, browse all end in one) the word for
// what they hold. This used to fall back to Name, so those blank
// headings announced themselves as a second "Name" column.
export function colHeadLabel(th){
  const lbl=t('cols.move.title','Drag this heading to move the column. Arrow keys move it too; Shift with an arrow resizes it.');
  // A heading with a tooltip of its own keeps it; ours is re-stamped on
  // a locale switch, so it is marked rather than sniffed.
  if(!th.title||th.dataset.colTip){ th.title=lbl; th.dataset.colTip='1'; }
  th.setAttribute('aria-label',(th.textContent.trim()||t('col.actions','Actions'))+': '+lbl);
  const h=th.querySelector(':scope>.colrs');
  if(h) h.title=t('cols.resize.title','Drag to resize this column. Double-click puts the widths back.');
}

// Every heading in one table, named. Called again after the locale
// catalogue lands (initCols runs before that fetch resolves, so the
// first stamp is always English).
export function colLabelAll(id){
  const s=colTable(id); if(!s) return;
  for(const th of s.cells) colHeadLabel(th);
  // The fixed lead cell is not in the model, but its heading still needs
  // a name of its own: the <th> around the select-all box holds no text,
  // so it announced as a second "Name" column.
  for(const th of s.hr.cells)
    if(th.classList.contains('selcol')) th.setAttribute('aria-label', t('col.select','Select'));
}

// Nothing to restamp where the subsystem never ran (initCols is behind
// LAYOUT_EDIT), or the headings would advertise a drag they do not have.
export function colRelabel(){ if(LAYOUT_EDIT) COL_TABLES.forEach(colLabelAll); }

export function colHeadCtl(id, th){
  th.classList.add('colgrab');
  th.tabIndex=0;
  const rtl=()=>document.documentElement.dir==='rtl';
  // Move: pointer capture so the drag survives leaving the header, and
  // a 6px threshold so a plain click still just focuses.
  let pid=null, x0=0, moved=false;
  const clearMarks=()=>{ for(const c of th.parentElement.cells) c.classList.remove('coldrop','coldropend'); };
  // Insertion point = how many columns the pointer has logically
  // passed. Counting midpoints is direction-agnostic and behaves at
  // both ends of the row, where the pointer is over no cell at all.
  const insAt=x=>{
    let ins=0;
    for(const c of colReal(th.parentElement)){
      const r=c.getBoundingClientRect();
      if(rtl() ? x<(r.left+r.right)/2 : x>(r.left+r.right)/2) ins++;
    }
    return ins;
  };
  th.addEventListener('pointerdown',e=>{
    if(e.button!==0||e.target.closest('.colrs')||COL_STACKED.matches) return;
    pid=e.pointerId; x0=e.clientX; moved=false;
    th.setPointerCapture(pid);
  });
  th.addEventListener('pointermove',e=>{
    if(pid===null) return;
    if(!moved){ if(Math.abs(e.clientX-x0)<6) return; moved=true; th.classList.add('coldrag'); }
    clearMarks();
    const cells=colReal(th.parentElement), ins=insAt(e.clientX);
    if(ins>=cells.length) cells[cells.length-1].classList.add('coldropend');
    else cells[ins].classList.add('coldrop');
  });
  const up=()=>{
    if(pid===null) return;
    try{ th.releasePointerCapture(pid); }catch(_){}
    pid=null;
    if(!moved) return;
    th.classList.remove('coldrag');
    const cells=colReal(th.parentElement);
    let ins=-1;
    cells.forEach((c,vi)=>{
      if(c.classList.contains('coldrop')) ins=vi;
      if(c.classList.contains('coldropend')) ins=cells.length;
    });
    clearMarks();
    if(ins>=0) colReorder(id, cells.indexOf(th), ins);
  };
  th.addEventListener('pointerup',up);
  th.addEventListener('pointercancel',()=>{
    if(pid!==null){ try{ th.releasePointerCapture(pid); }catch(_){} pid=null; }
    th.classList.remove('coldrag'); clearMarks();
  });
  // Keyboard: same convention as the card and chart grips - the
  // affordance cannot be drag-only.
  th.addEventListener('keydown',e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight') return;
    e.preventDefault();
    const dir=(e.key==='ArrowRight')!==rtl()?1:-1;
    if(e.shiftKey){
      const tgt=colResizeTarget(id, th); if(!tgt) return;
      const cp=colSnapshotW(id);
      cp.w[tgt.ci]=colClampW(id, cp, tgt.ci, cp.w[tgt.ci]+dir*16*tgt.inv);
      saveColPrefs(id, cp); applyCols(id);
      return;
    }
    const cells=colReal(th.parentElement);
    const vi=cells.indexOf(th);
    const ins=dir>0?vi+2:vi-1;
    if(ins<0||ins>cells.length) return;
    colReorder(id, vi, ins);
    th.focus();
  });
  // Resize: the strip on the trailing edge. Double-click puts every
  // width in this table back to automatic.
  const h=document.createElement('span');
  h.className='colrs';
  h.title=t('cols.resize.title','Drag to resize this column. Double-click puts the widths back.');
  let rid=null, rx=0, rcp=null, rt=null, rw0=0;
  h.addEventListener('pointerdown',e=>{
    if(e.button!==0) return;
    e.preventDefault(); e.stopPropagation();
    rt=colResizeTarget(id, th); if(!rt) return;
    rcp=colSnapshotW(id); rw0=rcp.w[rt.ci]; rx=e.clientX;
    rid=e.pointerId; h.setPointerCapture(rid); h.classList.add('on');
  });
  h.addEventListener('pointermove',e=>{
    if(rid===null) return;
    const dx=(e.clientX-rx)*(rtl()?-1:1)*rt.inv;
    rcp.w[rt.ci]=colClampW(id, rcp, rt.ci, rw0+dx);
    applyCols(id, rcp.w);
  });
  const rend=()=>{
    if(rid===null) return;
    try{ h.releasePointerCapture(rid); }catch(_){}
    rid=null; h.classList.remove('on');
    saveColPrefs(id, rcp); applyCols(id);
  };
  h.addEventListener('pointerup',rend);
  h.addEventListener('pointercancel',rend);
  h.addEventListener('dblclick',e=>{
    e.stopPropagation();
    const cp=colPrefs(id); cp.w={};
    saveColPrefs(id, cp); applyCols(id);
  });
  th.appendChild(h);
}

export function initCols(){
  for(const id of COL_TABLES){
    const s=colTable(id); if(!s) continue;
    s.cells.forEach((th,i)=>{ th.dataset.ci=i; colHeadCtl(id, th); });
    colLabelAll(id);
    // Every render rewrites the tbody in natural order; re-permute what
    // just appeared. Moving tds does not touch the tbody's OWN child
    // list, so the observer cannot feed itself.
    new MutationObserver(()=>colApplyRows(id)).observe(s.tb.tBodies[0],{childList:true});
    applyCols(id);
  }
  COL_STACKED.addEventListener('change',()=>COL_TABLES.forEach(id=>applyCols(id)));
}

// §6b. Which cards are shown and what order they run in is the user's
// ARRANGEMENT, not an editing affordance, so it has to hold on every
// device. This used to live inside initLayout behind LAYOUT_EDIT, which
// meant the whole of §6 was skipped on a coarse pointer or at 640px and
// under: a card hidden on the desktop came BACK on the phone, and a
// dashboard someone had re-ordered reverted to source order there.
// Sizes deliberately stay behind LAYOUT_EDIT below - a chart height
// dragged for a 27" window is not a phone's chart height - so only the
// two things the card manager writes are applied here.
export function applyCardArrangement(){
  const p=layoutPrefs(), dash=document.getElementById('dashview');
  const cards=movableCards(), bar=document.getElementById('hiddenBar');
  const byId={}; cards.forEach(c=>byId[c.id]=c);
  // Apply the saved order (unknown/new cards keep their natural spot at
  // the end); every movable card sits between the tiles and #hiddenBar,
  // so re-inserting before the bar preserves the fixed top section.
  const seq=p.order.filter(id=>byId[id])
    .concat(cards.map(c=>c.id).filter(id=>!p.order.includes(id)));
  seq.forEach(id=>dash.insertBefore(byId[id], bar));
  placeSysBar();
  for(const c of cards) c.classList.toggle('userhidden', p.hidden.includes(c.id));
  // The hero is outside movableCards (never re-ordered - it stays the
  // headline inside #heroTiles), but a saved hide is applied to it the
  // same as everyone else, or hiding it would not survive a reload.
  const hero=document.getElementById('heroCard');
  if(hero) hero.classList.toggle('userhidden', p.hidden.includes('heroCard'));
  renderHiddenBar();
}

// The EDITING half: drag handles, the two icon buttons, the grips, the
// dnd listeners and the saved sizes. Fine-pointer only, and that gate is
// deliberate rather than an oversight - see the comment above
// LAYOUT_EDIT. Mouse-dragging a card inside a page that scrolls under
// your finger is a genuinely bad control on touch; the answer is the
// card manager in Settings, not this code running there.
// The hide tool every hideable card carries, shared between the
// movable-card loop below and the hero (which gets it and no drag
// handle). Its title is restamped when the catalogue arrives by the same
// `.cardhide` selector the i18n restamp already walks.
export function cardHideBtn(c){
  const x=document.createElement('button');
  x.className='cardhide'; mountMarkup(x, '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-close"/></svg><span class="ctlbl" data-i18n="layout.lbl.hide">Hide</span>');
  x.title=t('layout.hide.title','hide this card: bring it back from the Hidden bar at the bottom, or Settings → Interface → Reset layout');
  x.setAttribute('aria-label', x.title);
  x.onclick=()=>hideCard(c.id, true);
  return x;
}

export function initLayout(){
  if(!LAYOUT_EDIT) return;
  const p=layoutPrefs(), dash=document.getElementById('dashview');
  const cards=movableCards();
  const byId={}; cards.forEach(c=>byId[c.id]=c);
  // The hero: hide and compact like every other card, no Move (it is
  // the headline - movableCards says why). It has no h3, so the tools
  // sit as the first direct child of the card as a right-aligned row
  // in layoutedit mode instead of floating in a heading.
  const heroC=document.getElementById('heroCard');
  if(heroC && !heroC.querySelector('.cardtools')){
    const htools=document.createElement('span'); htools.className='cardtools';
    htools.append(cardHideBtn(heroC));
    heroC.insertBefore(htools, heroC.firstChild);
    heroC.addEventListener('contextmenu', e=>{
      if(speedPos()!=='card') return;
      if(/** @type {Element|null} */ (e.target)?.closest('button,a,input,select')) return;
      openPillMenu(e, t('hero.throughput','Throughput'), [
        [null, t('hero.throughput','Throughput'), ''],
        [null, 'Show in menu bar', ()=>setSpeedPos('bar')],
      ]);
    });
  }
  for(const c of cards){
    const h=c.querySelector('h3'); if(!h) continue;
    // Arm the drag from anywhere on the heading, not just the glyph built
    // below. e.target!==h is the same guard the dragstart handler uses one
    // level up: a press on the heading's OWN text or its empty space arms,
    // a press on any child does not. That keeps the .dim subtitle spans and
    // the end-floated hints (Queue, Providers) selectable, and leaves the ?
    // manual link, the card tools and the ghost buttons clicking normally.
    h.classList.add('draghead');
    h.addEventListener('mousedown', e=>{ if(e.button===0 && e.target===h) armDrag(c); });
    const tools=document.createElement('span'); tools.className='cardtools';
    const grab=document.createElement('span');
    // §6d: the word ships with the button and is revealed by
    // body.layoutedit, so the mode never has to rebuild the tool row -
    // and data-i18n on the span means applyI18n translates it without a
    // restamp entry. The aria-label stays the full sentence and contains
    // the visible word, so the accessible name is a superset of the label.
    grab.className='draghandle'; mountMarkup(grab, '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-drag"/></svg><span class="ctlbl" data-i18n="layout.lbl.move">Move</span>');
    grab.title=t('layout.drag.title','move this card: drag it, or press the up and down arrow keys');
    grab.setAttribute('aria-label', grab.title); grab.setAttribute('role','button'); grab.tabIndex=0;
    // draggable only while a press is live, so text selection and in-card
    // drags (queue rows, NZB drops) keep working the rest of the time.
    grab.onmousedown=()=>armDrag(c);
    // The handle advertised role=button and took a tab stop while doing
    // nothing at all for a key press - a stop that leads nowhere is worse
    // than not being focusable. Arrows move the card, the same convention
    // the card RESIZE grips already use.
    grab.addEventListener('keydown', e=>{
      if(e.key!=='ArrowUp'&&e.key!=='ArrowDown') return;
      e.preventDefault();
      if(moveCard(c, e.key==='ArrowUp'?-1:1)) grab.focus();
    });
    // Right-click anywhere on the heading for the same operations, plus
    // Resize. Scoped to the h3 on purpose: the queue and history ROWS
    // carry their own right-click menus and their own drag behaviour.
    h.addEventListener('contextmenu', e=>cardMenu(e, c.id));
    // ...and the keyboard equivalent, on the handle that already owns the
    // arrows, so this is a real path and not just a mouse shortcut.
    grab.addEventListener('keydown', e=>{
      if(e.key!=='ContextMenu' && !(e.key==='F10'&&e.shiftKey)) return;
      e.preventDefault();
      cardMenu(e, c.id, grab);
    });
    // §12a per-card density toggle, left of the hide button.
    tools.append(grab, cardHideBtn(c)); h.appendChild(tools);
    // §6d honesty: a card that can never grow says so, but only inside the
    // mode - at rest it would be a permanent apology on three cards. Built
    // here rather than on entry so the tool row is never rebuilt, and
    // carrying data-i18n so applyI18n translates it on a locale switch.
    const why=cardFixedReason(c);
    if(why){
      const n=document.createElement('p');
      n.className='cardfixed'; n.textContent=why;
      n.dataset.i18n = c.dataset.fixedh==='chart' ? 'card.fixed.chart' : 'card.fixed';
      c.appendChild(n);
    }
    c.addEventListener('dragstart', e=>{
      if(e.target!==c) return;           // a queue-row drag bubbling up
      dragCard=c; c.classList.add('dragging');
      e.dataTransfer.effectAllowed='move';
      try{ e.dataTransfer.setData('text/plain', c.id); }catch(_){}
    });
    c.addEventListener('dragend', e=>{
      if(e.target!==c) return;
      c.draggable=false; c.classList.remove('dragging');
      if(dragCard===c){ dragCard=null; persistOrder(); }
    });
  }
  dash.addEventListener('dragover', e=>{
    if(!dragCard) return;
    e.preventDefault(); e.dataTransfer.dropEffect='move';
    const over=/** @type {Element|null} */ (e.target)?.closest('#dashview>.card');
    if(!over || over===dragCard || !byId[over.id]) return;
    const r=over.getBoundingClientRect();
    dash.insertBefore(dragCard, e.clientY < r.top+r.height/2 ? over : over.nextSibling);
    // §6e: same reason as persistOrder - under explicit placement the
    // live drag preview only moves if each reorder re-packs.
    if(denseCustom) scheduleDensePack();
  });
  dash.addEventListener('drop', e=>{ if(dragCard) e.preventDefault(); });
  // Reveal the Customise layout trigger in the header once layout tools exist;
  // #layoutBar itself stays hidden until body.layoutedit is active.
  const lopen=document.getElementById('layoutOpen');
  if(lopen) lopen.style.display='';
  // Restore chart heights, then persist user resizes (debounced) and
  // re-kick the draws - same fan-out as a window resize, so the rAF
  // glide's smoothing state never snaps.
  for(const [id,hpx] of Object.entries(p.chartH)){
    const cv=document.getElementById(id);
    if(cv && cv.parentElement.classList.contains('chartwrap'))
      cv.parentElement.style.height=Math.min(Math.max(hpx,34),800)+'px';
  }
  addChartGrips();
  addCardGrips();
  initCols();
  applyAllCardCaps();
  const ro=new ResizeObserver(()=>{
    clearTimeout(chartHT);
    chartHT=setTimeout(()=>{ persistChartH(); redrawCanvases(); }, 250);
  });
  document.querySelectorAll('.chartwrap').forEach(w=>ro.observe(w));
}
export function init_layout(){

// A hidden tab never runs its rAF, so a redraw queued while hidden leaves
// the coalescing flag set and every later call returns early - the charts
// would then stay stretched even after coming back. Clear it and redraw on
// the way in, which is wanted anyway: a tab that was resized while in the
// background has stale bitmaps the moment it is looked at again.
addEventListener('visibilitychange', ()=>{
  if(!document.hidden){ _set_redrawQ(0); redrawCanvases(); if(!MOTION_OFF && !glideOn) startGlide(); }
});

startGlide();

// Movement off: the number steps once per poll instead of gliding. The
// timer runs unconditionally and reads the live flag, where it used to be
// the `else` arm of a branch taken at load - so a page that started with
// motion on had no instant-update path at all when the setting was turned
// off (GH #87). A hidden tab runs no rAF, so this keeps a backgrounded
// page's figure honest too.
setInterval(()=>{ if(MOTION_OFF && shownSpeed!==targetSpeed){ _set_shownSpeed(targetSpeed); renderSpeedNumber(); } }, PERIOD*1000);

// Microtask, not a direct call: tick() now touches history-window state
// (HIST_ROWS, layoutPrefs) SYNCHRONOUSLY before its fetch, and some of
// those declarations sit below this line - a direct first call dies on
// the temporal dead zone, and its catch paints "daemon unreachable"
// over a healthy daemon on every load. The microtask runs after the
// whole script has initialized.
queueMicrotask(()=>tick());
 setInterval(()=>{
  if(!document.hidden){ if(!liveFresh()) tick(); }
  else if(++slowTick>=5){ slowTick=0; tick(); }
}, PERIOD*1000);

// Hidden tabs drop the stream: HTTP/1.1 allows six connections per host.
addEventListener('visibilitychange', ()=>{
  if(document.hidden){ liveStop(); return; }
  if(ticking && activePollAbort && !keyPrompt && Date.now()-activePollAt>2000){
    activePollAbort.abort();
    setTimeout(()=>tick(), 0);
  } else tick();
});

// Same fan-out as a grip drag, so a resize cannot leave one chart
// fitted and another stretched. Includes the usage chart, which was
// missing here and stayed stretched after every window resize.
addEventListener('resize', redrawCanvases);

// The bar used to remember whether it was unfolded; nothing reads that now.
try{ localStorage.removeItem('nzbfastSysOpen'); }catch(_){}

addEventListener('resize', aimLayoutCaret);

// CAPTURE phase, and deliberately NOT a tenth entry in the shared Escape
// chain below. Two reasons, the second of which only showed up under test.
// One: the mode is not that chain's kind of thing, so it should not be
// wired like it - nine lanes' worth of overlay-closers stay theirs alone.
// Two: a guard that decides by looking at what is open has to look BEFORE
// anything closes it, and that is not a position in the chain. Last in the
// chain it read a menu closeMenu had removed a call earlier; first in the
// chain it still lost to the shortcut-key handler, which is a SEPARATE,
// earlier-registered listener that closes the shortcuts sheet and returns.
// Capture on window runs ahead of every bubble-phase listener whatever
// order they were registered in, so this is the only placement that sees
// the page as the user left it.
addEventListener('keydown', e=>{ if(e.key==='Escape') layoutModeEsc(e); }, true);

// The arrangement first, on every device; then the editing affordances,
// which only a fine pointer gets; then the manager, which is how every
// other device reaches the same three operations.
applyCardArrangement();

initLayout();

applySpeedPos();

// Not inside initLayout: on a touch pointer that returns early, and the
// Settings row still has to be hidden rather than left offering a mode
// with no controls behind it.
layoutModeSync();

// Same reasoning as the line above, one row down: the install row has to be
// hidden on a browser that cannot install, and beforeinstallprompt may
// already have fired and been stashed by the <head> script before this
// script existed.
installSync();

renderCardMgr();

// After initLayout, which is what builds the ▤ buttons applyDensity lights.
// NOT behind LAYOUT_EDIT: the per-card override is a desktop affordance,
// but global compact mode only changes padding, so it is just as useful
// on a phone and leaves the stacked column alone.
applyDensity();

applyHistColor(true);
   // daemon may turn it off a moment later; default-on avoids a flash
applyChipColor(true,true);
  // same reasoning: the tints ship on, so start on
{
  const lc=document.getElementById('ladderChart');
  if(lc){
    lc.addEventListener('mousemove', ladderChartHover);
    lc.addEventListener('mouseleave', ()=>{ const tp=document.getElementById('ladderTip'); if(tp) tp.hidden=true; });
    // The canvas is sized in CSS pixels by `fit`, so a theme or width
    // change has to redraw it rather than stretch the old bitmap.
    addEventListener('resize', ()=>{ if(ladderState) drawLadderChart(); });
  }
}
}

