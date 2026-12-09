// Dashboard module: charts (auto-modularized from web/dashboard.html)
import { authHeaders } from '../shared/auth.js';
import { el as domEl, mountMarkup, setChildren } from '../shared/dom.js';
import { signOut } from '../shared/signout.js';
import { getSndOn } from '../shared/sound.js';
import { deleteKeptRow, histUpgradedRow } from './queue-actions.js';
import { watchFailRow } from './watchlist.js';
import { IDX_PAUSED, LIMIT_PCTS, MOTION_OFF, NMAX, PC, PERIOD, _set_IDX_PAUSED, _set_UNIT_BITS, _set_idxQuick, _set_jobBase, _set_lastMbps, _set_lastQ, _set_lastStats, _set_lineHint, _set_linkPeak, _set_linkPeakSrc, _set_offline, _set_openDrawer, _set_paused, actArgs, api, authFail, css, esc, finishChip, finishNotice, fmtRate, idxQuick, isTail, jobBase, key, keyHandoff, keyPrompt, lastQ, lineHint, linkPeak, linkPeakSrc, manualUrl, num, offline, openApiNotice, openDrawer, openHelp, paintNet, paintPauseBtn, pauseFor, pauseNow, paused, pfHist, poolEvents, portLockNotice, provHist, rowKeys, sampleT, setHtml, speedHist, syncLimitPresets, t, tStatus, tn, toggleOffline, togglePause, unit, visFit } from './core.js';
import { IDX_ON, LOCALE } from './env.js';
import { renderIdxStatus, renderQueue, setIdxPaused } from './indexer-logs.js';
import { _set_eatVolMode, _set_previewMode, _set_pwPromptMode, _set_updAttnFor, _set_updVersion, _set_wasOffline, handleLifeEvents, pwAskDrain, pwAskQueue, pwLiveAsked, pwPromptMode, say, sayShort, snd, speedSounds, toggleSounds, updAttnFor, wasOffline } from './upload.js';
import { displayTitle, histExpanded, histRows, isSysCardId, openCardMgr, redrawCanvases, setDashTab, speedPos, syncHeroActive, uiCompact } from './layout.js';
import { _set_menuOpener, closeMenu, cuOpen, fuOpen, menuKey, placeMenu } from './modals.js';
import { histFilter, histRowSpace, histSpaceHtml, lastHistSlots, renderHistory } from './history.js';
import { forceChip, mediaLabel, mediaWhy, pipeline } from './queue.js';
import { _set_chartFrac, _set_lastSample, _set_speedSuffix, _set_targetSpeed, chartFrac, renderPrefetchNow, renderSpeedNumber } from './servers.js';
import { checkWelcome, goSetting, watchPresetState } from './setup.js';
import { escA, goDash, renderTuneHint, setCfg, setView } from './settings.js';

// Literal-key shape labels. One t() call per token, with its English
// fallback written beside it, so extract.js can see every catalogue key.
// Building the key as `'shape.'+tok` made the whole family invisible to
// extraction and left these labels English in all 27 locales.
const SHAPE_LABEL={
  'rar5':()=>t('shape.rar5','RAR5'),
  'rar4':()=>t('shape.rar4','RAR4'),
  '7z':()=>t('shape.7z','7z'),
  'zip':()=>t('shape.zip','zip'),
  'store':()=>t('shape.store','stored'),
  'compressed':()=>t('shape.compressed','compressed'),
  'mixed':()=>t('shape.mixed','mixed'),
  'encrypted':()=>t('shape.encrypted','encrypted'),
  'one-pass':()=>t('shape.one-pass','one-pass'),
  'unlock-at-end':()=>t('shape.unlock-at-end','unlocked at the end'),
  'on-disk':()=>t('shape.on-disk','unpacked after download'),
  'mixed-pass':()=>t('shape.mixed-pass','partly on disk'),
  'inner-7z':()=>t('shape.inner-7z','7z inside'),
  'inner-rar':()=>t('shape.inner-rar','RAR inside'),
};

export async function pollIdxStats(){
  // With the indexer switched off both consumers have nothing to say
  // and the CSS has already taken them off the page. Stop the poll
  // rather than run a database query into hidden elements.
  if(!IDX_ON) return;
  clearTimeout(idxQuick); _set_idxQuick(null);
  let s;
  try{ s=await api('index_stats'); }
  catch(e){
    const el=document.getElementById('idxPill');
    if(el) el.style.display='none';
    return;
  }
  // AIU-25: api() resolves a blip as {status:false} rather than throwing,
  // and that answer has no `groups` - which renderIdxStatus reads as
  // "Indexing is off". Leave the last good figures on screen; the next
  // poll repaints.
  if(!s || s.status===false) return;
  try{ renderIdxPill(s); }catch(e){}
  try{ renderIdxStatus(s); }catch(e){}
  // Poll fast while a scan runs so the header count visibly moves - and
  // while the stats are cold, so "still reading" resolves into real
  // figures as soon as the daemon can answer. Not while hidden: the
  // visibilitychange catch-up restarts the chain on return.
  if(s.scanning||s.stats_cold)
    _set_idxQuick(setTimeout(()=>{ if(!document.hidden) pollIdxStats(); }, 2000));
}

export function renderIdxPill(s){
  const el=document.getElementById('idxPill'); if(!el) return;
  try{
    const groups=(s.groups||[]).length;
    if(!groups){ el.style.display='none'; return; }   // indexing not set up
    _set_IDX_PAUSED(!!s.paused);
    // Only states that SAY something get header space. "indexing idle"
    // sat beside the engine's own "Idle" pill and the pair read as a
    // stutter; the quiet state stays off the header (the Browse index
    // card still reports it). SCANNING is no longer this pill's job
    // either - the busy chip strip reports every running subsystem now,
    // and this pill was printing the same word beside it. What is left
    // is the state the pill was written for: indexing switched OFF,
    // which is a warning, not activity.
    el.style.display=IDX_PAUSED?'':'none';
    el.textContent = t('hdr.idx.paused','indexing off');
    // OFF = red, the on/off standard (ruled 30 Aug 2026). `danger` is the
    // existing red button style; the pill only ever shows while OFF, so it
    // is red whenever it is on screen. (Not `warn`/amber - that read as a
    // caution rather than an off switch.)
    el.classList.remove('warn');
    el.classList.toggle('danger', IDX_PAUSED);
    el.title = t('hdr.idx.paused.title','Indexing is OFF. Anything posted while it is off is not picked up later - click to resume.');
  }catch(e){ el.style.display='none'; }
}

export async function toggleIdxPaused(){
  const el=document.getElementById('idxPill');
  await setIdxPaused(el, !IDX_PAUSED);
  pollIdxStats();
}


export function relabelLimitOptions(){
  document.querySelectorAll('#limitSel option').forEach(o=>{
    const bps=+(/** @type {HTMLOptionElement} */(o)).value;
    if(bps>0) o.textContent=fmtRate(bps/1e6);   // bytes/sec → MB/s → display
  });
}

// Apply a unit choice live: flip the flag, relabel presets, repaint the hero
// now, and kick a fresh tick() so the text stats (tiles, providers, resources)
// and the histogram redraw. The scrolling charts pick it up on the next frame.
export function applyUnitMode(bits){
  _set_UNIT_BITS(!!bits);
  relabelLimitOptions();
  if(typeof renderSpeedNumber==='function') renderSpeedNumber();
  if(typeof tick==='function') tick();
}

// Settings control flipped: apply immediately, then persist to the daemon so
// every device viewing it shows the same unit.
export function setUnitMode(mode){ applyUnitMode(mode==='bits'); setCfg('unit_bits', mode==='bits'?1:0); }

export function fmtEta(sec){
  if(!isFinite(sec)||sec<=0) return '-';
  // Round the TOTAL once, then split it. Rounding a remainder on its own
  // prints the rollover it should have carried: 1319.7s came out "21m
  // 60s", and the hour arm had the same "1h 60m" edge.
  // A real, positive wait never reads "0s": a row with 33 MiB left did
  // for minutes, which is a countdown claiming to have finished. The
  // floor is one second.
  // The smaller unit is zero-padded ("6h 04m", "12m 05s") so a countdown
  // keeps its width while it ticks: "6h 10m" -> "6h 9m" -> "5h 59m"
  // changed length every few polls, and everything after it on the line
  // jumped with it. Only an hour or minute rollover changes the width.
  const p2=n=>(n<10?'0':'')+n;
  const s=Math.max(1,Math.round(sec));
  if(s<60) return s+'s';
  if(s<3600) return Math.floor(s/60)+'m '+p2(s%60)+'s';
  const m=Math.round(s/60);
  return Math.floor(m/60)+'h '+p2(m%60)+'m';
}

// How long THIS row has left, or why it cannot say. One place, so the row
// cell and the hero card cannot disagree, and a pure function of the slot
// so `web/eta_test.js` can lift it and run it.
//
// A download's ETA is its OWN bytes over its OWN rate (`job_bps`, the
// bytes/sec the daemon measures off that job's counter) - never over the
// line's. The line's rate adds the successor's bytes to a job still
// draining behind it, so a job crawling at 1.7 MB/s beside a successor at
// 110 MB/s read "3 seconds left" and then "0s" with 33 MiB to go, for
// minutes. A job whose own rate is nothing is STALLED, and says so.
//
// A row that is not downloading has no rate of its own; what it waits on
// is everything ahead of it draining the line, so its estimate is
// `aheadMb` (that backlog, MiB, itself included) over the LINE's rate
// `lineMbps` - the one place the whole-line figure is the right divisor.
//
// {kind:'eta',secs} | {kind:'stalled'} | {kind:'unknown'}. `unknown` is a
// row with no honest number yet: a job still connecting, a payload from a
// daemon that predates `job_bps`, or no line rate to divide by.
// The heading's "N items · X left". With one job running and nothing
// queued behind it, that IS the row's ETA, and it is read off the same
// function so the two can never disagree; past that it is the runnable
// backlog over the line rate, in the same units jobEta uses.
export function queueEtaSecs(q,runLeftMb,lineMbps){
  const slots=(q&&q.slots)||[];
  const dl=slots.filter(s=>s.status==='Downloading');
  if(dl.length===1){
    const e=jobEta(dl[0],lineMbps,null);
    const own=parseFloat(dl[0].mbleft)||0;
    if(e.kind==='eta' && Math.abs(own-runLeftMb)<1) return e.secs;
  }
  return runLeftMb*1048576/(lineMbps*1e6);
}

export function jobEta(s,lineMbps,aheadMb){
  if(s&&s.status==='Downloading'){
    const bps=s.job_bps;
    if(typeof bps!=='number') return {kind:'unknown'};
    // mbleft arrives in MiB (the API's MB); job_bps is bytes per second.
    if(bps>1) return {kind:'eta',secs:(parseFloat(s.mbleft)||0)*1048576/bps};
    // Nothing moved on this job's own counter. Still setting up is not
    // yet a stall - the row's activity line says so.
    return ['preflight','connecting','reconnecting'].includes(s.activity)
      ?{kind:'unknown'}:{kind:'stalled'};
  }
  // aheadMb is the API's MB, which is MiB; the line rate is decimal MB/s.
  // Dividing one by the other read ~5% short, which is why the queue
  // heading said "4m 15s left" over a row saying "4m 25s".
  return lineMbps>0&&aheadMb!=null?{kind:'eta',secs:aheadMb*1048576/(lineMbps*1e6)}:{kind:'unknown'};
}

// A unix stamp as a wall clock in the reader's own locale - 12- or
// 24-hour is the locale's call, not ours. Used where the daemon has
// promised a TIME rather than a countdown ("until 08:00"): a duration
// re-read as "in 9 hours" is the same fact stated in the way nobody
// checks against a schedule they wrote in clock time.
export const CLOCK_FMT=new Intl.DateTimeFormat(LOCALE,{hour:'numeric',minute:'2-digit'});

export function fmtClock(unix){
  const t=+unix;
  if(!isFinite(t)||t<=0) return '';
  try{ return CLOCK_FMT.format(new Date(t*1000)); }catch(_){ return ''; }
}

export function fmtBytes(n){
  if(n>=1e12) return num(n/1e12,2)+' '+unit('TB');
  if(n>=1e9) return num(n/1e9,1)+' '+unit('GB');
  return num(n/1e6,0)+' '+unit('MB');
}

// A job's own size, as opposed to fmtBytes' machine readouts (RAM, disk
// free). Two deliberate differences from fmtBytes:
//
// - 1024, not 1000. This is the number someone checks against what their
//   indexer said and against the same release in SABnzbd, and both of
//   those are binary - the same measured convention API_MB pins the `mb`
//   field to in serve.rs. Scaling it decimally would show a 42.2 GiB
//   release as 45.31 GB, which reads as nzbfast getting the size wrong.
// - Two decimals at GiB/TiB, where fmtBytes' whole-MB rounding would turn
//   a 700 MiB file into "700 MiB" and a 3.4 MiB par2 into "3 MiB".
export function fmtSize(n){ return isFinite(n) ? fmtMB(n/1048576) : '-'; }

// Sizes reach the dashboard through the SAB-shaped API as an MB string
// (MiB - see API_MB in serve.rs), and the queue used to print it
// verbatim: a 1.8 GiB job read "1727.39 MB". The field itself has to stay
// MB for Sonarr/Radarr, so the scaling belongs here.
//
// It says MiB/GiB/TiB because that is what it computes. It used to divide
// by 1024 and print "GB", so a 100 GiB job read "100.00 GB" in its own
// row while contributing "107.4 GB" to the decimal disk-space banner
// directly above it - the same download, two numbers, both called GB.
// The base is the right one and stays; the label was the bug.
export function fmtMB(mb){
  const v=typeof mb==='number'?mb:parseFloat(mb);
  if(!isFinite(v)) return '-';
  if(v>=1048576) return num(v/1048576,2)+' '+unit('TiB');
  if(v>=1024) return num(v/1024,2)+' '+unit('GiB');
  // Below 10 MiB the second decimal is the difference between "0.35 MiB"
  // and a par2 volume that reads as "0 MiB".
  return num(v, v>=10?1:2)+' '+unit('MiB');
}


// High-DPI canvas sizing.
export function fit(cv){
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio||1;
  const pw=Math.round(r.width*dpr), ph=Math.round(r.height*dpr);
  if(cv.width!==pw||cv.height!==ph){ cv.width=pw; cv.height=ph; }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0);
  return {ctx,w:r.width,h:r.height};
}

// §12a level of detail, read off the chart's own measured height - the
// §6 resize grabber IS the control, so there is nothing extra to learn.
// Dragged small, a chart collapses toward a summary trace (no grid, no
// ticks, no watermarks - the shape plus the numbers the axes would have
// told you); dragged large it earns finer gridlines. Width already
// scales the visible history window through visN().
export function chartDetail(cv){
  // Same degenerate-viewport guard persistChartH needs: a hidden tab or
  // an embedded webview that paints before layout reports innerHeight 0,
  // which clamps every wrapper (max-height:70vh) to its 34px min-height.
  // Measuring THAT would put every chart in summary form and hold it
  // there until the tab is revealed. Unknown height keeps the shipped
  // look, so a bad measurement can never remove detail.
  if(document.hidden || innerHeight<300) return 'normal';
  const h=(cv.parentElement||cv).offsetHeight;
  return h<58 ? 'summary' : (h>=150 ? 'rich' : 'normal');
}

// Smooth area chart of a single series. Time is anchored right ("now" at
// the right edge, one fixed step per sample); `frac` slides everything
// left by a fraction of a step - the rAF loop feeds it wall-clock time
// since the last sample, so the chart scrolls continuously instead of
// jumping once a second. Returns the mapping for overlay drawing.
export function drawArea(cv, data, color, frac=0, floorMax=0){
  if(!cv) return null;
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const inBar=!!cv.closest('.hdr-spark');
  const pad=inBar?2:4, topPad=inBar?6:pad, botPad=pad;
  const n=data.length;
  if(inBar){ const hs=cv.closest('.hdr-speed'); if(hs) hs.classList.toggle('idle',!data.some(v=>v>0.005)); }
  if(n<2){
    if(inBar){
      ctx.beginPath(); ctx.moveTo(0,h-botPad); ctx.lineTo(w,h-botPad);
      ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.stroke();
    }
    return null;
  }
  const vis=visFit(w,n,frac), s0=Math.max(0,Math.floor(n-vis+Math.min(0,frac)));    // draw the last `vis` samples
  const safeFloor=Number.isFinite(floorMax)?floorMax:0;
  const target=Math.max(...data.slice(s0),safeFloor,0.001);
  let max=target;
  if(!MOTION_OFF){
    const d0=/** @type {{_dispMax?:number}} */(cv)._dispMax;
    if(!Number.isFinite(d0) || target>=d0) max=target;
    else { max=d0+(target-d0)*0.06; if((max-target)/target<0.002) max=target; }
    /** @type {{_dispMax?:number}} */(cv)._dispMax=max;
  }
  const step=w/(vis-1);
  const x=i=>w-((n-1-i)+frac)*step, y=v=>h-botPad-(v/max)*(h-topPad-botPad);
  if(inBar){
    ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(0,h-botPad+0.5); ctx.lineTo(w,h-botPad+0.5); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(x(s0),h);
  for(let i=s0;i<n;i++) ctx.lineTo(x(i),y(data[i]));
  ctx.lineTo(x(n-1),h); ctx.closePath();
  const g=ctx.createLinearGradient(0,0,0,h);
  const hex=/^#[0-9a-f]{6}$/i.test(color);
  g.addColorStop(0,hex?color+(inBar?'38':'55'):(color||'#4da3ff55'));
  g.addColorStop(1,hex?color+(inBar?'05':'05'):'transparent');
  ctx.fillStyle=g; ctx.fill();
  ctx.beginPath();
  const padLeft=inBar && x(s0)>0;
  if(padLeft){ ctx.moveTo(0,y(0)); ctx.lineTo(x(s0),y(0)); }
  for(let i=s0;i<n;i++) (i>s0||padLeft)?ctx.lineTo(x(i),y(data[i])):ctx.moveTo(x(i),y(data[i]));
  ctx.strokeStyle=color; ctx.lineWidth=inBar?1.5:2; ctx.lineJoin='round'; ctx.stroke();
  return {ctx,x,y,w,h,s0};
}

// Throughput chart wrapper: area + moving average + high/low watermarks.
export const emaHist=[];

// Percent of the link's learned peak, for labels. '' when unanchored.
export function pctOfPeak(mbps){
  return linkPeak>0 ? Math.round(mbps/linkPeak*100)+'%' : '';
}

export function drawSpeed(frac=0){
  const cv=document.getElementById('speedChart');
  const inBar=!!cv.closest('.hdr-spark');
  const det=inBar?'summary':chartDetail(cv);
  // §125: with a known link peak the chart is anchored - the peak is
  // 100%, drawn as a rule with ~4% of air above it so the rule reads as
  // a line, not the ceiling. Working well is a band riding the rule;
  // a blip past it pokes above and the scale settles back. Without an
  // anchor the old scale-to-window behaviour stands.
  const peak=linkPeak>0?linkPeak:0;
  // The early start rides the SAME axis as the active job's trace, so
  // its own visible max has to enter the scale - otherwise a prefetch
  // running faster than the active job (68.8 MB/s against a crawling
  // job, live daemon 29 Aug 2026) draws clipped flat along the top,
  // which is exactly the case that makes the second trace worth having.
  // Visible slice, not the whole ring: a spike that has scrolled off
  // must not go on holding the scale down.
  const pfVis=pfHist.slice(Math.max(0,pfHist.length-visFit(cv.getBoundingClientRect().width,pfHist.length)));
  const pfMax=pfVis.length?Math.max(...pfVis):0;
  const m=drawArea(cv, speedHist, css('--acc'), frac, Math.max(peak,pfMax)*1.04);
  if(!m||speedHist.length<3) return;
  const {ctx,x,y,w,s0}=m;
  // The early start as its own trace: same x mapping (pfHist is pushed
  // in lockstep with speedHist, so one index is one moment in both), a
  // LINE and not a filled area, and drawn before the overlays so the
  // active job's area stays the loudest thing on the canvas. Not
  // stacked, deliberately - these are two pipelines on one line, and a
  // stack would read as one total that neither number is.
  //
  // Drawn at every detail level, the summary form included: the trace
  // IS the summary, and a card dragged small is not a reason to hide
  // that a second download is running.
  if(pfMax>0){
    ctx.beginPath();
    for(let i=s0;i<pfHist.length;i++) i>s0?ctx.lineTo(x(i),y(pfHist[i])):ctx.moveTo(x(i),y(pfHist[i]));
    ctx.strokeStyle=css('--ok'); ctx.lineWidth=1.6; ctx.lineJoin='round'; ctx.stroke();
  }
  ctx.font='9px -apple-system,system-ui,sans-serif';
  if(det==='summary'){
    if(!inBar){
      const last=speedHist[speedHist.length-1]||0;
      ctx.fillStyle=css('--dim'); ctx.textAlign='right';
      ctx.fillText(peak
        ? `${fmtRate(last)} · ${pctOfPeak(last)}`
        : `${fmtRate(last)} · ${t('chart.peak','peak')} `+fmtRate(Math.max(...speedHist.slice(s0))), w-4, 10);
      ctx.textAlign='left';
    }
    drawEventMarks(m);
    return;
  }
  if(det==='rich'){
    // Earned by height: a real y-axis behind the trace. Anchored, the
    // gridlines sit at fixed fractions of the PEAK, so they hold still
    // while the line moves - the axis is the link, not the window.
    const max=peak?peak:(/** @type {{_dispMax?:number}} */(cv)._dispMax||Math.max(...speedHist.slice(s0),0.001));
    ctx.strokeStyle=css('--line'); ctx.lineWidth=1; ctx.fillStyle=css('--dim');
    [.25,.5,.75].forEach(f=>{
      const gy=y(max*f);
      const lbl=peak ? `${Math.round(f*100)}% · ${fmtRate(max*f)}` : fmtRate(max*f);
      ctx.beginPath(); ctx.moveTo(0,gy); ctx.lineTo(w,gy); ctx.stroke();
      ctx.fillText(lbl, w-4-ctx.measureText(lbl).width, gy-2);
    });
  }
  // Moving average (EMA) as a calmer read over the spiky series.
  ctx.beginPath();
  for(let i=s0;i<emaHist.length;i++) i>s0?ctx.lineTo(x(i),y(emaHist[i])):ctx.moveTo(x(i),y(emaHist[i]));
  ctx.globalAlpha=.4; ctx.strokeStyle=css('--fg'); ctx.lineWidth=1.2; ctx.stroke();
  ctx.globalAlpha=1;
  ctx.font='9px -apple-system,system-ui,sans-serif';
  if(peak){
    // The 100% rule: what this link has actually sustained. Accent at
    // half strength - it is the reference the whole chart answers to,
    // but the live trace stays the loudest thing on the canvas.
    const py=y(peak);
    ctx.setLineDash([6,4]); ctx.strokeStyle=css('--acc'); ctx.globalAlpha=.55; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(0,py); ctx.lineTo(w,py); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha=1;
    ctx.fillStyle=css('--dim');
    // Reuses the Settings label's catalogue key: same concept, no new
    // string for the 27 catalogues to chase.
    ctx.fillText(`100% · ${fmtRate(peak)}`+(linkPeakSrc==='line'
      ? ' · '+t('set.speed.line','Line speed')+(lineHint?' · '+t('chart.linebits','looks 8x high, check units'):'')
      : ''), 4, py+10);
  }else{
    // Unanchored: the old visible-window high/low watermarks.
    const hi=Math.max(...speedHist.slice(s0)), lo=Math.min(...speedHist.slice(s0));
    ctx.setLineDash([3,5]); ctx.strokeStyle=css('--dim'); ctx.lineWidth=1;
    ctx.fillStyle=css('--dim');
    ctx.beginPath(); ctx.moveTo(0,y(hi)); ctx.lineTo(w,y(hi)); ctx.stroke();
    ctx.fillText(`${t('chart.high','high')} ${fmtRate(hi)}`, 4, y(hi)+10);
    if(hi-lo>0.5){
      ctx.beginPath(); ctx.moveTo(0,y(lo)); ctx.lineTo(w,y(lo)); ctx.stroke();
      ctx.fillText(`${t('chart.low','low')} ${fmtRate(lo)}`, 4, y(lo)-3);
    }
    ctx.setLineDash([]);
  }
  drawEventMarks(m);
}

// What each kind of event looks like on the graph. Colour now names the
// severity CLASS, not the kind - the taxonomy outgrew one-colour-per-kind
// when it went from three kinds to twenty. Red says something denied
// throughput, green says the system was winning it back, slate marks an
// expected phase boundary (the biggest clarity win: the natural
// end-of-job taper used to read as a fault), accent marks the user's own
// hand. The per-kind distinction the first three colours carried
// (network vs write side) moved into the hover text, which names the
// kind and quotes the detail sentence.
//
// 'tuning' (amber, hollow marker) is the daemon's OWN deliberate moves:
// sessions it rotated on purpose (pre-byte budget, rebalancing, slow-
// session recycles). Red is reserved for things that are actually wrong
// and may need the user's hand - a flawless 3.3 Gbps run once showed 38
// red dots that were all our own rotations, and read as an incident.
export const EVENT_CLASS={fault:'--bad',tuning:'--warn',recovery:'--ok',phase:'--acc2',user:'--acc'};

export const EVENT_STYLE = {
  reconnect: {cls:'fault',    label:()=>t('ev.reconnect','reconnected')},
  rotate:    {cls:'tuning',   label:()=>t('ev.rotate','connection rotated')},
  cap:       {cls:'fault',    label:()=>t('ev.cap','connection cap')},
  blocked:   {cls:'fault',    label:()=>t('ev.blocked','waiting on the write side')},
  retired:   {cls:'fault',    label:()=>t('ev.retired','server out of the run')},
  missing:   {cls:'fault',    label:()=>t('ev.missing','articles missing')},
  timeout:   {cls:'fault',    label:()=>t('ev.timeout','response timed out')},
  wire:      {cls:'fault',    label:()=>t('ev.wire','memory ceiling reached')},
  disk:      {cls:'fault',    label:()=>t('ev.disk','low disk space')},
  quota:     {cls:'fault',    label:()=>t('ev.quota','quota spent')},
  block:     {cls:'fault',    label:()=>t('ev.block','prepaid block spent')},
  late:      {cls:'fault',    label:()=>t('ev.late','slow to start')},
  racing:    {cls:'recovery', label:()=>t('ev.racing','racing slow articles')},
  sidecar:   {cls:'recovery', label:()=>t('ev.sidecar','early start')},
  clear:     {cls:'recovery', label:()=>t('ev.clear','guards cleared')},
  tail:      {cls:'phase',    label:()=>t('ev.tail','queue dry')},
  drained:   {cls:'phase',    label:()=>t('ev.drained','all data in')},
  settle:    {cls:'phase',    label:()=>t('ev.settle','checking files')},
  finished:  {cls:'phase',    label:()=>t('ev.finished','finished')},
  indexer:   {cls:'phase',    label:()=>t('ev.indexer','indexing yields')},
  pause:     {cls:'user',     label:()=>t('ev.pause','paused')},
  resume:    {cls:'user',     label:()=>t('ev.resume','resumed')},
  limit:     {cls:'user',     label:()=>t('ev.limit','speed limit')},
  finish:    {cls:'user',     label:()=>t('ev.finish','queue-finished action')},
};

// Lay the pool's events over the throughput trace at the moment they
// happened. A dip with a red tick under it is a provider dropping
// sessions; the same dip with a violet tick is the disk not keeping up;
// a dip with NO tick is neither, which is the answer that used to be
// unobtainable and is often the most useful one.
export function drawEventMarks(m){
  if(!poolEvents.length || sampleT.length<2) return;
  const {ctx,x,h,s0}=m;
  const t0=sampleT[s0], t1=sampleT[sampleT.length-1];
  // One sample's worth of slack at each end so an event that landed
  // between two polls still lands on the chart rather than vanishing.
  const slack=(t1-t0)/Math.max(1,sampleT.length-1);
  // Nearest sample by time, not by index arithmetic: polls are not
  // evenly spaced (API latency jitters them), so interpolating on
  // index would slide markers away from the dip they explain.
  const nearestX=ms=>{
    let best=s0, bd=Infinity;
    for(let i=s0;i<sampleT.length;i++){
      const d=Math.abs(sampleT[i]-ms);
      if(d<bd){ bd=d; best=i; }
    }
    return x(best);
  };
  ctx.save();
  // Phase shading FIRST, under the tick lines: the stretch from a phase
  // boundary to whatever ends it is tinted, so the whole tail or
  // checking period reads as one deliberate region rather than a
  // mystery sag. The tail runs to the drain (or the settle marker, when
  // the drain fell between polls); the checking phase runs until the
  // next queue-dry latch (the next job) or the live right edge.
  const asc=poolEvents.slice().sort((a,b)=>a.at_ms-b.at_ms);
  const rightX=x(sampleT.length-1);
  asc.forEach(p=>{
    if(p.kind!=='tail' && p.kind!=='settle') return;
    if(p.at_ms>t1+slack) return;
    const enders=p.kind==='tail'?['drained','settle']:['tail','finished'];
    const end=asc.find(e=>e.at_ms>p.at_ms && enders.includes(e.kind));
    const endMs=end?end.at_ms:t1+slack;
    if(endMs<t0-slack) return;
    const x1=p.at_ms<t0?0:nearestX(p.at_ms);
    const x2=end?nearestX(endMs):rightX;
    if(x2<=x1) return;
    ctx.globalAlpha=.07; ctx.fillStyle=css(EVENT_CLASS.phase);
    ctx.fillRect(x1,0,x2-x1,h);
  });
  ctx.globalAlpha=1;
  poolEvents.forEach(e=>{
    if(e.at_ms<t0-slack || e.at_ms>t1+slack) return;
    const st=EVENT_STYLE[e.kind]; if(!st) return;
    const col=css(EVENT_CLASS[st.cls]||'--dim'), px=nearestX(e.at_ms);
    // Tuning marks are visually quieter on purpose: a fainter line and
    // a hollow ring instead of the filled dot, so a run full of our own
    // rotations cannot read as a run full of faults.
    const tune=st.cls==='tuning';
    ctx.globalAlpha=tune?.3:.55; ctx.strokeStyle=col; ctx.lineWidth=1;
    // The line starts under a hollow ring so it cannot fill it in.
    ctx.beginPath(); ctx.moveTo(px,tune?7:0); ctx.lineTo(px,h); ctx.stroke();
    ctx.globalAlpha=1;
    ctx.beginPath(); ctx.arc(px,4,tune?2:2.5,0,Math.PI*2);
    if(tune){ ctx.lineWidth=1.2; ctx.stroke(); }
    else { ctx.fillStyle=col; ctx.fill(); }
  });
  ctx.restore();
}

// §U7 first-event callout. The persistent key above the ticks is 10px,
// right-aligned, hidden until the first event, and its meaning is
// hover-only - and the Dense preset hides it outright
// (`body.dense #evLegend`), so a dense dashboard draws coloured ticks
// with no key at all. So the first time a tick ever appears in this
// browser, say once, at reading size, what the colours mean.
//
// It is a callout, NOT a second legend:
//   - it fires once per browser (evKeySeen) and never returns, so it
//     cannot become furniture the way a permanent second key would.
//   - it sits below the chart in the card's flow, so it takes none of
//     the chart's height. Growing the legend into the trace was the
//     other obvious fix and is the one that costs the thing the legend
//     is explaining.
//   - the five colour/word pairs are CLONED from #evLegend, not written
//     out again. One source for the taxonomy means the callout cannot
//     name a colour the chart stopped drawing, and the clones keep their
//     data-i18n attributes so applyI18n reaches them on a locale switch
//     exactly as it reaches the original.
//   - Dense is left alone. What Dense suppresses is the PERSISTENT key,
//     to keep the card small for good; a callout that appears once and
//     never again does not fight that, and dense is precisely where
//     nothing else ever explains the ticks.
//
// The flag is written when it is SHOWN, not when it is dismissed: "once
// per browser" has to mean once, and a nudge that returns on every load
// until someone clicks it is the nag this is trying not to be. Whoever
// ignores it still has the legend and the hover text.
export function dismissEvTip(){
  const el=document.getElementById('evTip');
  if(!el) return;
  el.style.display='none'; el.replaceChildren(); delete el.dataset.on;
  syncHeroActive();
}

export function renderEvTip(){
  const el=document.getElementById('evTip');
  if(!el || el.dataset.on || localStorage.evKeySeen || speedPos()==='bar') return;
  // Onboarding owns the screen while it is up, and the hero is not what
  // it is asking about. Same guard the layout nudge uses.
  const b=document.body.classList;
  if(b.contains('firstrun') || b.contains('nojobs')) return;
  const lg=document.getElementById('evLegend');
  if(!lg || !lg.childNodes.length) return;
  localStorage.evKeySeen='1';
  const lead=document.createElement('span');
  lead.className='lead'; lead.dataset.i18n='ev.tip.lead';
  lead.textContent=t('ev.tip.lead',
    'Those ticks on the chart mark what shaped the speed line. Hover the chart for what happened, in plain words.');
  const key=document.createElement('span');
  key.className='evkey';
  for(const n of lg.childNodes) key.appendChild(n.cloneNode(true));
  const ok=document.createElement('button');
  ok.className='ok';
  // Deliberately the layout nudge's key, not a second one: it is the
  // same one-word dismissal, and two keys for "Got it" is two strings
  // that some catalogue eventually translates differently.
  ok.dataset.i18n='layout.tip.ok';
  ok.textContent=t('layout.tip.ok','Got it');
  ok.onclick=dismissEvTip;
  el.replaceChildren(lead, key, ok);
  el.style.display='';
  el.dataset.on='1';
  // Hovering the chart IS what the callout is teaching, so doing it
  // retires the sentence that asked for it.
  const cv=document.getElementById('speedChart');
  if(cv) cv.addEventListener('mouseenter', dismissEvTip, {once:true});
  syncHeroActive();
}

// Stacked area of per-provider rates (same right-anchored scroll).
export function drawStacked(cv, rows, frac=0){
  if(!cv) return;
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const len=Math.max(...rows.map(k=>provHist[k]?.length||0),0);
  if(len<2) return;
  const vis=visFit(w,len,frac), s0=Math.max(0,Math.floor(len-vis+Math.min(0,frac)));
  const totals=Array.from({length:len},(_, i)=>rows.reduce((a,k)=>a+((provHist[k]||[])[i]||0),0));
  const max=Math.max(...totals.slice(s0),0.001), pad=3, step=w/(vis-1);
  // Same furniture as the Resources chart beside it: a floor, a mid rule,
  // the peak, and time ticks when the box is tall enough to spare the room.
  const padB=h>=56?13:0, plotB=h-padB;
  const x=i=>w-((len-1-i)+frac)*step, y=v=>plotB-pad-(v/max)*(plotB-pad*2);
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1; ctx.fillStyle=css('--dim');
  ctx.font='9px -apple-system,system-ui,sans-serif';
  [plotB-pad, plotB/2].forEach(gy=>{ ctx.beginPath(); ctx.moveTo(0,gy+.5); ctx.lineTo(w,gy+.5); ctx.stroke(); });
  ctx.textAlign='left'; ctx.fillText(fmtRate(max), 3, pad+8);
  if(padB){
    ctx.textAlign='center';
    const pxSec=step/PERIOD, tickStep=Math.max(30, Math.ceil((vis-1)*PERIOD/12/30)*30);
    for(let tt=0;tt<=(vis-1)*PERIOD;tt+=tickStep){
      const px=w-tt*pxSec; if(px<14) break;
      ctx.beginPath(); ctx.moveTo(px,plotB); ctx.lineTo(px,plotB+3); ctx.stroke();
      const m=Math.floor(tt/60), sc=tt%60;
      ctx.fillText(tt===0?t('chart.now','now'):`-${m}:${String(sc).padStart(2,'0')}`, Math.min(px,w-14), h-3);
    }
    ctx.textAlign='left';
  }
  const base=new Array(len).fill(0);
  rows.forEach((k,hi)=>{
    const s=provHist[k]||[], col=PC[hi%PC.length];
    ctx.beginPath();
    for(let i=s0;i<len;i++) i>s0?ctx.lineTo(x(i),y(base[i]+(s[i]||0))):ctx.moveTo(x(i),y(base[i]+(s[i]||0)));
    for(let i=len-1;i>=s0;i--) ctx.lineTo(x(i),y(base[i]));
    ctx.closePath(); ctx.fillStyle=col+'cc'; ctx.fill();
    for(let i=0;i<len;i++) base[i]+=(s[i]||0);
  });
}


// Multi-series utilization chart on a shared 0-100% axis (the resource
// monitor). Each series is pre-normalized to its own ceiling; the real
// full-scale value per series is printed color-coded at the top right so
// the shared axis stays readable. Time flows left→right with "now"
// pinned to the right edge; dim x-ticks every 30 s, y-grid at 25/50/75%.
export function drawLines(cv, series, frac=0){
  if(!cv) return;
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const n=Math.max(...series.map(s=>s.data.length),0);
  if(n<2) return;
  // §12a: the axis furniture scales with the box. Summary reclaims the
  // 15px reserved for the time axis and spends it on the traces - at
  // that height the labels were unreadable anyway; rich earns a 10%
  // grid instead of a 25% one.
  const det=chartDetail(cv);
  const padT=6, padB=det==='summary'?2:15, plotH=h-padT-padB;
  const vis=visFit(w,n,frac);
  const pxSec=w/((vis-1)*PERIOD);                // fixed px/second: chart fills right→left
  const xAt=(i,len)=>w-(((len-1-i)+frac)*PERIOD)*pxSec;
  const y=v=>padT+plotH-(Math.max(0,Math.min(100,v))/100)*plotH;
  ctx.font='9px -apple-system,system-ui,sans-serif';
  // Y grid + % labels.
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1; ctx.fillStyle=css('--dim');
  const grid=det==='summary'?[]:(det==='rich'?[10,20,30,40,50,60,70,80,90]:[25,50,75]);
  grid.forEach(g=>{
    ctx.beginPath(); ctx.moveTo(0,y(g)); ctx.lineTo(w,y(g)); ctx.stroke();
    // A 10% grid would stack ten labels into a stripe - label the
    // quarters and let the rest be silent rules.
    if(det!=='rich'||g%25===0||g===50) ctx.fillText(g+'%', 3, y(g)-2);
  });
  // X time ticks (30 s steps, spread out on long windows), "now" at the
  // right edge. Dropped entirely in summary: no room below the plot.
  ctx.textAlign='center';
  const tickStep=Math.max(30, Math.ceil((vis-1)*PERIOD/12/30)*30);
  if(det!=='summary') for(let tt=0;tt<=(vis-1)*PERIOD;tt+=tickStep){
    const px=w-tt*pxSec; if(px<14) break;
    ctx.strokeStyle=css('--line');
    ctx.beginPath(); ctx.moveTo(px,h-padB); ctx.lineTo(px,h-padB+3); ctx.stroke();
    const m=Math.floor(tt/60), s=tt%60;
    ctx.fillText(tt===0?t('chart.now','now'):`-${m}:${String(s).padStart(2,'0')}`, Math.min(px,w-14), h-3);
  }
  // Series lines (only the visible tail of each buffer).
  series.forEach(s=>{
    const len=s.data.length, s0=Math.max(0,Math.floor(len-vis+Math.min(0,frac)));
    ctx.beginPath();
    for(let i=s0;i<len;i++)
      i>s0?ctx.lineTo(xAt(i,len),y(s.data[i])):ctx.moveTo(xAt(i,len),y(s.data[i]));
    ctx.strokeStyle=s.color; ctx.lineWidth=1.8; ctx.lineJoin='round'; ctx.stroke();
  });
  // Color-coded full-scale labels, right-aligned along the top: what
  // "100%" means for each line. Summary drops them - they would sit on
  // top of the traces at that height, and the legend above the chart
  // already carries each series' live value.
  ctx.textAlign='right'; ctx.font='10px -apple-system,system-ui,sans-serif';
  let rx=w-4;
  if(det!=='summary') [...series].reverse().forEach(s=>{
    if(!s.cap) return;
    ctx.fillStyle=s.color; ctx.fillText(s.cap, rx, padT+9);
    rx-=ctx.measureText(s.cap).width+14;
  });
  ctx.textAlign='left';
}


export function push(arr,v){ arr.push(v); while(arr.length>NMAX) arr.shift(); }


// Host-resource ring buffers (raw values; normalized at draw time so the
// whole history rescales when a new session peak appears). All four are
// UTILIZATION series - everything falls to the baseline when idle.
export const resHist={cpu:[],ram:[],dw:[],net:[]};

// Did this tick feed them? A history that
// skips a tick must not be slid by the shared glide, or it saws back
// and forth forever.
export let resLive=false, provLive=false;

export function _set_resLive(__v){ return (resLive = __v); }


export function _set_provLive(__v){ return (provLive = __v); }


export let resInfo=null, lastDiskW=null;

export function _set_resInfo(__v){ return (resInfo = __v); }


export function _set_lastDiskW(__v){ return (lastDiskW = __v); }


export function drawRes(frac=0){
  const H=resInfo; if(!H) return;
  // Nothing on the wire or the disk in the whole window: the legend
  // above says CPU / RAM / 0 MB/s already, and four flat lines under it
  // only take room. The chart comes back with the first real traffic.
  const rc=document.getElementById('rescard');
  // Over the last minute, not the whole session: see `moved` in the tick.
  if(rc) rc.classList.toggle('is-idle', !resHist.net.slice(-60).some(v=>v>0.05) && !resHist.dw.slice(-60).some(v=>v>0.05));
  const ramScale=Math.max(H.rss_budget||0, ...resHist.ram, 1);
  const netScale=Math.max(...resHist.net, 1);
  const dwScale=Math.max(...resHist.dw, 1);
  // Series colours are picked by ROLE, not palette order: --p2/--p3 are
  // also the warn/error hues, and drawing Disk in amber and Net in red
  // made the busiest lines on a DOWNLOADER read as trouble. Net is the
  // hero metric here, so it takes --p0 (the accent family, and the slot a
  // user's custom accent recolours first).
  drawLines(document.getElementById('resChart'),[
    {data:resHist.cpu, color:css('--p5')},
    {data:resHist.ram.map(v=>100*v/ramScale), color:css('--p1')},
    {data:resHist.dw.map(v=>100*v/dwScale), color:css('--p4')},
    {data:resHist.net.map(v=>100*v/netScale), color:css('--p0')},
  ], frac);
  // Four readings, label over value. The swatch is the chart key, so it
  // only shows while the chart does.
  const ramPct=H.rss_budget>0?Math.min(100,Math.round(100*(H.rss_bytes||0)/H.rss_budget)):0;
  const ramBar=H.rss_budget>0?`<span class="resbar" aria-hidden="true"><i data-s="width:${ramPct}%;background:${ramPct>=90?css('--bad'):ramPct>=75?css('--warn'):css('--p1')}"></i></span>`:'';
  const stat=(c,k,v,sub,extra='')=>`<div><span class="k"><i aria-hidden="true" data-s="background:${c}"></i>${k}</span>`+
    `<span class="v">${v}</span>${sub?` <span class="dim">${sub}</span>`:''}${extra}</div>`;
  setHtml('resLegend',
    stat(css('--p5'),'CPU',`${(H.cpu_pct||0).toFixed(0)}%`,'')+
    stat(css('--p1'),'RAM',fmtBytes(H.rss_bytes||0),H.rss_budget?'/ '+fmtBytes(H.rss_budget)+' '+t('res.budget','budget'):'',ramBar)+
    (H.disk_total_bytes?stat(css('--p3'),t('res.diskfree','Disk free'),fmtMB((H.disk_free_bytes||0)/1048576),
      t('queue.free.of','free of')+' '+fmtMB(H.disk_total_bytes/1048576)):'')+
    stat(css('--p4'),t('res.diskwrite','Disk write'),fmtRate(resHist.dw[resHist.dw.length-1]||0),`${t('res.peak','peak')} ${fmtRate(dwScale)}`)+
    stat(css('--p0'),t('res.net','Net'),fmtRate(resHist.net[resHist.net.length-1]||0),`${t('res.peak','peak')} ${fmtRate(netScale)}`));
}


// Speed histogram: how the session's speed samples distribute across 16
// buckets from 0 to peak. Height = time spent at that speed, so the tall
// accent bar is "typical" and the right edge is "peak". A caret marks the
// typical bar and its caption sits in whichever top corner is clearer, so
// label and bar always line up (the old version pinned "typical" to the
// centre, far from the bar it named). Idle samples are excluded so the
// shape reflects downloading, not idle time.
// Whether the hero's speed-distribution bars are wanted at all. Some
// people read the shape; some find it noise next to the live line. Browser
// -local, like the other Interface preferences.
// Default OFF (`=== '1'`, not `!== '0'`): most people watching a download
// want the live rate, and a second chart under it reads as noise. Someone
// who turned it ON has '1' stored and keeps it; only the people who never
// touched the switch - the ones it was guessing about - lose the bars.
export function heroHist(){ return localStorage.nzbfastHeroHist==='1'; }

export function setHeroHist(on){
  localStorage.nzbfastHeroHist = on?'1':'0';
  drawHistogram();
}

export function drawHistogram(){
  const cv=document.getElementById('histChart');
  if(!heroHist()){ cv.parentElement.style.display='none'; syncHeroActive(); return; }
  const s=speedHist.filter(v=>v>0.5);
  if(s.length<10){ cv.parentElement.style.display='none'; syncHeroActive(); return; }
  cv.parentElement.style.display='';
  syncHeroActive();
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const B=16, peak=Math.max(...s), axisH=12, topPad=11, bw=w/B;
  const buckets=new Array(B).fill(0);
  s.forEach(v=>buckets[Math.min(B-1,Math.floor(v/peak*B))]++);
  const bmax=Math.max(...buckets), mode=buckets.indexOf(bmax);
  const base=h-axisH, plotH=base-topPad;
  // faint baseline the bars stand on
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,base+.5); ctx.lineTo(w,base+.5); ctx.stroke();
  // bars: one colour, rounded tops, only the typical bar at full strength
  buckets.forEach((c,i)=>{
    if(!c) return;
    const bh=Math.max(2,(c/bmax)*plotH), x=i*bw+1.5, bwid=Math.max(2,bw-3), y=base-bh, r=Math.min(2.5,bwid/2);
    ctx.fillStyle=css('--acc')+(i===mode?'ff':'55');
    if(ctx.roundRect){ ctx.beginPath(); ctx.roundRect(x,y,bwid,bh,[r,r,0,0]); ctx.fill(); }
    else ctx.fillRect(x,y,bwid,bh);
  });
  // caret pointing up at the typical bar
  const cx=mode*bw+bw/2;
  ctx.fillStyle=css('--acc');
  ctx.beginPath(); ctx.moveTo(cx,base+1.5); ctx.lineTo(cx-3.5,base+6); ctx.lineTo(cx+3.5,base+6); ctx.closePath(); ctx.fill();
  ctx.font='9px -apple-system,system-ui,sans-serif';
  // Caption - in the emptier top corner, away from the tall bar.
  //
  // Both numbers, because on their own each one misleads. "Typical" is
  // the MODE: the centre of the bucket the run spent most time in, so it
  // ignores the slow start, the tail and any stall - which is what makes
  // it the honest answer to "what does this line actually run at", and
  // also what makes it flattering. The mean counts every slow second,
  // so the gap between the two IS the interruption: equal numbers mean a
  // flat run, and a mean well under typical means it spent real time not
  // at speed. Neither is "the" speed, and showing one invited the
  // question of which it was.
  ctx.fillStyle=css('--acc');
  const mean=s.reduce((a,b)=>a+b,0)/s.length;
  const short=t('chart.typical','typical')+' '+fmtRate((mode+.5)/B*peak);
  const both=short+' · '+t('chart.mean','avg')+' '+fmtRate(mean);
  // This canvas is narrow and the caption shares its row with the tallest
  // bar. Two figures in a long-worded locale would run into it, so the
  // pair is only drawn when it measurably fits in half the width.
  const typ=ctx.measureText(both).width<=w/2 ? both : short;
  if(mode<B/2){ ctx.textAlign='right'; ctx.fillText(typ, w-3, 9); }
  else        { ctx.textAlign='left';  ctx.fillText(typ, 3, 9); }
  // speed axis: 0 … peak
  ctx.fillStyle=css('--dim');
  ctx.textAlign='left';  ctx.fillText('0', 2, h-2);
  ctx.textAlign='right'; ctx.fillText(t('chart.peak','peak')+' '+fmtRate(peak), w-2, h-2);
  ctx.textAlign='left';
}


// Verify-health timeline: bad PAR2 blocks per download over recent
// history, right-anchored fixed-step (newest at the right edge). Clean
// downloads are low green ticks; damage rises in warn/bad color.
export const VH_SLOTS=40;

export let vhLast=null;

export function drawVerifyHealth(slots){
  if(slots) vhLast=slots;
  const cv=document.getElementById('vhChart');
  // `bad_blocks` is NULL for a download nothing verified - a post with no
  // PAR2 in it, or a resume that mapped no block to a recovery set. Those
  // are not clean ticks and never were: the field used to be 0 for them,
  // so every unverifiable download drew as a green "verified clean" bar
  // and counted toward the summary's tally of verifications. The
  // !=null test that was already here does the whole job now that the
  // daemon distinguishes the two.
  const finished=(vhLast||[]).filter(s=>s.downloaded_bytes>0).slice(0,VH_SLOTS);
  const unverified=finished.filter(s=>s.bad_blocks==null).length;
  const runs=finished.filter(s=>s.bad_blocks!=null).reverse();
  const unvSum=unverified
    ? '· '+tn('hist.vh.unverified', unverified, '{n} not verified', '{n} not verified', {})
    : '';
  // Too few verified runs to draw a timeline. The count of downloads
  // nothing could verify still has something to say, and saying nothing
  // at all here is how a run of par2-less posts looked like a quiet,
  // healthy stretch.
  if(runs.length<2){
    cv.parentElement.style.display='none';
    setHtml('vhsum', unverified>=2 ? unvSum : '');
    return;
  }
  const totBad=runs.reduce((a,r)=>a+(r.bad_blocks||0),0);
  const rest=unverified ? ' '+unvSum : '';
  setHtml('vhsum', (totBad
    // tn() routes through Intl.PluralRules, so Slavic 'few' (2–4) and
    // Slovenian 'two' pick the correct catalogue form instead of the
    // English one/many split the hand-rolled ternary forced.
    ? '· '+tn('hist.vh.bad', totBad,
        '{n} bad block across the last {m}', '{n} bad blocks across the last {m}',
        {m:runs.length})
    : '· '+t('hist.vh.clean','last {n} downloads verified clean',{n:runs.length}))+rest);
  // Hide the bar chart when every verified run is clean: a row of 2px green
  // dashes on a 46px-tall empty canvas says nothing the summary line above it
  // does not already say.
  if(totBad===0){
    cv.parentElement.style.display='none';
    return;
  }
  cv.parentElement.style.display='';
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const bw=w/VH_SLOTS, padB=2, max=Math.max(...runs.map(r=>r.bad_blocks||0),1);
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,h-padB+.5); ctx.lineTo(w,h-padB+.5); ctx.stroke();
  runs.forEach((r,i)=>{
    const bad=r.bad_blocks||0;
    const bh=bad?Math.max(3,(bad/max)*(h-14)):2;
    ctx.fillStyle=bad?css(bad>=50?'--bad':'--warn'):css('--ok');
    ctx.globalAlpha=bad?1:.55;
    ctx.fillRect(w-(runs.length-i)*bw+1.5, h-padB-bh, Math.max(2,bw-3), bh);
  });
  ctx.globalAlpha=1;
}


export let ticking=false;

export let activePollAbort=null, activePollAt=0;

// Idle auto-compaction state (see the .idlecompact CSS). Sixty seconds of
// nothing downloading squashes the two chart cards; the first live sample
// restores them instantly. The Dense preset is already tight, so it is
// left alone.
export let idleSince=0;

export function updateIdleCompact(downloading){
  if(downloading) idleSince=0;
  else if(!idleSince) idleSince=Date.now();
  const resOn = !downloading && (Date.now()-idleSince>=60_000);
  let changed=false;
  for(const id of ['heroCard','rescard']){
    const c=document.getElementById(id); if(!c) continue;
    // Compact the top hero immediately when idle so Queue rises above the fold;
    // keep the 60s hysteresis for Resources.
    const want = (id==='heroCard' ? !downloading : resOn) && !uiCompact();
    if(c.classList.contains('idlecompact')!==want){
      c.classList.toggle('idlecompact', want); changed=true;
    }
  }
  if(changed) redrawCanvases();
}

// §129 1b: the revision handles the poll rides on. Zero = "send me
// everything"; the server's answer updates them, and anything that
// changes the history WINDOW this client wants (filter, search, page
// size) zeroes dashHRev so the next tick refetches. lastQFull/lastHist
// are the cached copies repainted on unchanged ticks - setHtml's
// memoization makes that repaint nearly free.
export let dashQRev=0, dashHRev=0, dashESeq=0, dashEHave=false, lastQFull=null, lastHist=null;

export function _set_dashHRev(__v){ return (dashHRev = __v); }


export function _set_dashESeq(__v){ return (dashESeq = __v); }


export function _set_dashEHave(__v){ return (dashEHave = __v); }


export let histSearch='', histLimitOverride=0, histFull={};

export function _set_histSearch(__v){ return (histSearch = __v); }


export function _set_histLimitOverride(__v){ return (histLimitOverride = __v); }


// The window `lastHist` was fetched FOR. When the wanted window
// differs (filter click, search, expand - even one landing while a
// poll was already in flight), the next tick sends rev 0 and refetches
// regardless of what revision the in-flight poll adopted.
export let histAppliedWin=null;

// Same for the QUEUE window, and for the same reason: qShowMore zeroes
// dashQRev, but tick() returns early on the `ticking` guard when a poll
// is already in flight, and that poll's answer overwrites dashQRev - so
// without this the next poll would send a live revision with the bigger
// limit, be answered "unchanged" (queue=null), and the click would do
// nothing at all.
export let qAppliedWin=null;

// The QUEUE is paged too, the same way and for a sharper reason.
// The daemon builds only the rows inside this window - `queue_json`
// used to render every slot in the queue and then throw all but the
// page away, with the queue lock held for the whole of it, once a
// second. At 15,000 jobs that was ~430 ms of held lock per poll
// against ~4 ms paged, so this number is a real cost on the daemon,
// not just a render budget here.
//
// `pin_live=1` is what makes paging safe: the picker runs Force and
// High ahead of queue order and never MOVES the row, so the job
// actually on the wire can sit past the end of the window - and the
// hero card, the burn-down and the status pill all read "what is
// running" off the rows. With the flag, live rows ride the page
// wherever they sit.
//
// Everything the page says about the WHOLE queue - its count, its
// remaining bytes, its ETA, its disk forecast - comes off the header
// now (noofslots / mbleft / mbleft_runnable / space_need_bytes),
// because a page cannot answer a question about the queue.
export const QUEUE_PAGE=250;

export let qLimitOverride=0;

// GitHub #97: the queue search, sent as SAB's own `search=` and matched
// by the daemon over the whole queue. A live row the search misses
// still rides the page (`pin_live`) so the hero card keeps its job, but
// marked `search_miss` - the table leaves those out (qTableSlots).
export let qSearch='';

export function queueWindowExtra(){
  return '&limit='+(qLimitOverride||QUEUE_PAGE)+'&pin_live=1'
    +(qSearch?'&search='+encodeURIComponent(qSearch):'');
}

export let qSearchT=0;

export function setQSearch(v){
  clearTimeout(qSearchT);
  qSearchT=setTimeout(()=>{
    const q=(v||'').trim();
    if(q===qSearch) return;
    // A new search starts from the first page again: the window a
    // "show more" grew was a window over the OLD match set.
    qSearch=q; qLimitOverride=0; dashQRev=0; tick();
  },300);
}

// Same shape as histShowMore: raise the window, zero the revision so
// the next tick cannot be answered "unchanged", and refetch.
export function qShowMore(){
  qLimitOverride=(qLimitOverride||QUEUE_PAGE)+QUEUE_PAGE;
  dashQRev=0; tick();
}

// The whole queue's row count, which is NOT the number of rows on this
// page. `noofslots` is the daemon's own filtered count, taken before
// its window; the fallback keeps an older daemon (or a payload that
// predates the header) rendering off what it did send.
//
// While a search is active `noofslots` counts the MATCHES, so the whole
// queue's count is `noofslots_total` - and every caller of this one
// (the header count, the title, the burn-down, Clear queue) means the
// whole queue. The pager means the matches: that is qMatched.
export function qCount(q){
  const n=q&&(qSearch?q.noofslots_total:q.noofslots);
  if(typeof n==='number') return qSearch?n:Math.max(n,qTableSlots(q).length);
  return qMatched(q);
}

// Rows the caller's search matched, before the window.
export function qMatched(q){
  const n=q&&q.noofslots;
  return typeof n==='number' ? n : qTableSlots(q).length;
}

// The rows the queue TABLE lists: the page, less any live row that only
// rides it for the hero card (see qSearch).
export function qTableSlots(q){ return ((q&&q.slots)||[]).filter(s=>!s.search_miss); }

// True while the queue holds rows this page was not sent. Guards the
// two places that treat "not in the payload" as "gone from the queue" -
// a selection and an open drawer.
//
// It guarded a THIRD until §129 1b(b) (25 Aug 2026): the arrival and
// "all done" cues, which compared this poll's slot ids with the last
// one's and had to sit out entirely while the page was short of the
// queue - "show more" would otherwise have announced 250 new downloads,
// and a row falling off the end of the window is not a row that left
// the queue. Those cues are daemon events now and have no such blind
// spot, which was the whole prize for moving them.
// A search is truncation too: every row it did not match is in the
// queue and not in the payload.
export function qTruncated(q){ return !!qSearch || qMatched(q) > qTableSlots(q).length; }

export function histWindowExtra(){
  const cur=histFilter();
  const lim=histExpanded()?Math.max(200,histLimitOverride):histRows();
  let x='&hist_limit='+lim;
  if(cur!=='all') x+='&hist_filter='+cur;
  if(histSearch) x+='&hist_search='+encodeURIComponent(histSearch);
  return x;
}

// Header status chip strip: one chip per active BACKGROUND subsystem
// (stats.busy tokens). The queue controls next to it stay the queue's
// authority; a token missing from this map still renders (dim, raw
// token) so a newer daemon never hides work from an older page.
// Label is ONE or TWO words: this strip shares the header with the nav
// and the Pause/Online controls, and full phrases ("fetching metadata",
// "measuring connections") wrapped the header onto a second line and
// shoved those controls down the moment two subsystems ran at once.
// The sentence moved to the tooltip, which is where the explanation
// belongs anyway.
export const BUSY_META={
  indexing:  ['chip.indexing','indexing','chip.indexing.hint','indexing','b-meta'],
  enriching: ['chip.enriching','metadata','chip.enriching.hint','fetching metadata','b-meta'],
  predb:     ['chip.predb','release feed','chip.predb.hint','syncing release feed','b-meta'],
  watchlist: ['chip.watchlist','watchlist','chip.watchlist.hint','checking watchlist','b-meta'],
  moving:    ['chip.moving','moving','chip.moving.hint','moving files','b-net'],
  maintenance:['chip.maintenance','upkeep','chip.maintenance.hint','database upkeep',''],
  measuring: ['chip.measuring','measuring','chip.measuring.hint','measuring connections',''],
  // Held by the list-source poller (Plex, Trakt, an external watchlist).
  // The token has existed since §151 and was never added here, so it
  // rendered as the raw English words `list sync` in all 27 locales -
  // the fallback path doing exactly what it promises, unnoticed because
  // nothing goes wrong when it fires.
  'list sync':['chip.listsync','lists','chip.listsync.hint','syncing your lists','b-meta'],
};

// How many chips fit is a question about THIS window, not a constant:
// the header's fixed furniture (logo, nav, both selects, the pill, and
// the Pause/Online controls) leaves ~180px at a 1280px viewport - two
// chips - and far more on a wide display. A hard cap would waste that
// room on the big screen and still wrap the header on the laptop,
// dropping Pause and Online onto a second row. So render everything,
// then fold from the end until the header is one row again, and show
// the remainder as a "+N" chip that names them in its tooltip. Nothing
// is hidden, only folded.
export let busyShown='', busyAll=[], busyFolded=[], busyFoldPending=false;

export function _set_busyShown(__v){ return (busyShown = __v); }

// Last chip set / header width the fold actually measured. `busyShown`
// goes to '\0' on any layout reset (core.js), so a reset still folds.
let lastFoldKey=null, lastFoldHeaderW=-1;


export function busyLabel(tok){
  const [k,fb]=BUSY_META[tok]||['',tok];
  return k?t(k,fb):fb;
}

export function busyChipHtml(shown,rest){
  busyFolded=rest;                    // what the "+N" menu has to reach
  let html=shown.map(tok=>{
    const [k,fb,hk,hfb,cls]=BUSY_META[tok]||['',tok,'','',''];
    const lbl=k?t(k,fb):fb, hint=hk?t(hk,hfb):'';
    // The tooltip keeps the sentence AND now says the chip is operable:
    // a pill that has never been clickable is not one people try.
    const tip=(hint?hint+' ':'')+t('chip.clickfor','· click for what to do about it');
    return `<button type="button" class="pill bchip ${cls}" aria-haspopup="menu"`+
      ` title="${escA(tip)}" data-act="busy-menu" data-args="${actArgs(tok)}">${esc(lbl)}</button>`;
  }).join('');
  if(rest.length)
    html+=`<button type="button" class="pill bchip" aria-haspopup="menu"`+
      ` title="${escA(rest.map(busyLabel).join(', '))}" data-act="busy-more-menu">+${rest.length}</button>`;
  return html;
}


// ---- what a chip lets you DO ------------------------------------------
// A status you can see and not act on is a status that sends people
// hunting through twenty settings cards for the switch. Every chip in
// the strip opens this menu, and the first item is always the thing
// someone who just noticed the work running actually wants.
//
// Each entry is [i18n key, English, javascript]. `null` is a separator,
// so the way OUT to the settings card sits in its own group below the
// direct actions rather than competing with them for the first slot.
// Nothing here reads live state: a chip is only ON SCREEN while its
// subsystem is running, so the useful direction is always "stop".
//
// Three subsystems get no off switch, on purpose rather than for want of
// a config key. `moving` is the tail of a download - stopping it midway
// leaves files in two places; `maintenance` is a few seconds of database
// upkeep that a restart would only run again; `list sync` is per-source
// and belongs on the source's own row. Those say so with `chip.nostop`
// and offer the place the work can be seen instead.
export const BUSY_ACTS={
  indexing:[
    ['idx.pause','Pause indexing',()=>busyCfg('index_paused',1)],
    ['chip.act.idxoff','Turn indexing off',()=>busyCfg('index_enabled',0)],
    null,
    ['chip.act.settings','Open its settings',()=>goSetting('indexing')],
  ],
  enriching:[
    ['chip.act.metapause','Pause metadata lookups',()=>busyCfg('enrich_paused',1)],
    null,
    ['chip.act.settings','Open its settings',()=>goSetting('indexing')],
  ],
  predb:[
    ['chip.act.predboff','Turn the release feed off',()=>busyCfg('predb_enabled',0)],
    null,
    ['chip.act.settings','Open its settings',()=>goSetting('indexing')],
  ],
  watchlist:[
    ['chip.act.watch','Open the watchlist',()=>busyGoCard('watchCard')],
  ],
  measuring:[
    ['chip.act.tuneoff','Stop measuring connections',()=>busyCfg('auto_connections',0)],
    null,
    ['chip.act.settings','Open its settings',()=>goSetting('speed')],
  ],
  moving:[
    ['chip.act.queue','Show the queue',()=>busyGoCard('queueCard')],
  ],
  maintenance:[
    ['chip.act.settings','Open its settings',()=>goSetting('database')],
  ],
  'list sync':[
    ['chip.act.lists','Open list sources',()=>busyGoCard('watchCard')],
  ],
};

// Which chips have nothing to switch off - see the note above. Kept
// beside BUSY_ACTS rather than folded into it so the menu can SAY it,
// which is the difference between a short menu and a menu that looks
// unfinished.
export const BUSY_NOSTOP=new Set(['moving','maintenance','list sync']);


// A setting written from the header. setCfg already toasts and reloads
// the settings page's controls, so the chip's own feedback is the chip
// leaving the strip on the next poll - which is the honest signal, since
// a lane mid-batch keeps its token until the batch ends.
export function busyCfg(name,val){ setCfg(name,val); }

// Jump to a card on the dashboard itself. Deliberately NOT goSetting:
// the watchlist and the queue are not settings, and sending someone to
// the settings view to look at their own watchlist is the round trip
// this whole change exists to remove.
export function busyGoCard(id){
  setView('dash');
  setDashTab(isSysCardId(id)?'system':'overview');
  const c=document.getElementById(id); if(!c) return;
  c.scrollIntoView({block:'start',behavior:MOTION_OFF?'auto':'smooth'});
  c.classList.remove('clickflash'); void c.offsetWidth; c.classList.add('clickflash');
}

// Shared by both chip menus and the queue pill's: same #ctxmenu element,
// same closeMenu lifetime, same arrow-key walk. `rows` is a list of
// [key, English, js] with nulls for separators.
/**
 * @param {string} label
 * @param {Array<Array<unknown>|null>} rows
 */
export function openPillMenu(e,label,rows){
  e.preventDefault(); e.stopPropagation(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',label);
  // null row = separator; a row whose KEY is null is a heading, which
  // renders as a disabled item so menuKey's arrow walk steps over it.
  // null row = separator. A row with no javascript is TEXT - a heading,
  // or the sentence that says this one cannot be switched off - and
  // renders disabled, which both greys it and takes it out of menuKey's
  // arrow walk (that walk is `:not([disabled])` for exactly this).
  setChildren(m, rows.map(r=>{
    if(!r) return domEl('hr');
    const key=/** @type {string|null} */(r[0]);
    const label=/** @type {string} */(r[1]);
    const act=r[2];
    if(!act) return domEl('button',{type:'button',disabled:true},key?t(key,label):label);
    return domEl('button',{type:'button',role:'menuitem',on:{click:()=>{ closeMenu(); if(typeof act==='function') act(); }}},key?t(key,label):label);
  }));
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.target.closest && e.target.closest('button');
  placeMenu(m, e, btn);
  // Keyboard-opened menus take focus; a mouse click leaves the pointer
  // in charge. Same rule as histMenu.
  if(btn && e.detail===0){ _set_menuOpener(btn); const f=/** @type {HTMLElement|null} */(m.querySelector('button:not([disabled])')); if(f) f.focus(); }
  return false;
}

// The queue pill's menu. Two paused-from-here states because they are
// genuinely different: plain Pause lets the articles already in flight
// land, "now" drops them and frees the line, and they re-download on
// resume. The wording is the Pause button's own tooltip, shortened.
//
// Only ever offers the direction the queue is not already in - `paused`
// is the daemon's own value, overwritten by every poll, so this cannot
// disagree with the pill it hangs off. An unreachable daemon gets no
// menu at all: every item would be a request that cannot be made.
// The header's "..." menu: the two controls that are not about the
// download in front of you. Items are read from the live buttons, so the
// menu can never disagree with them.
export function moreMenu(e){
  const rows=[];
  // Customising lives in Settings now: the card list there moves, hides
  // and compacts every section with plain buttons, works on touch, and
  // needs no mode. The in-page mode (outlines, drag handles, height
  // grips) is still one click from that same row for resizing.
  if(!document.body.classList.contains('in-settings'))
    rows.push(['layout.mode.open','Customise layout',()=>openCardMgr()]);
  rows.push(getSndOn()?['hdr.menu.mute','Mute sounds',()=>toggleSounds()]:['hdr.menu.unmute','Unmute sounds',()=>toggleSounds()]);
  rows.push(null,['hdr.manual.title','User manual',()=>window.open(manualUrl(''),'_blank','noopener')]);
  return openPillMenu(e,t('hdr.more','More'),rows);
}

// Phones: the nav collapses into this menu, same destinations and order.
export function navMenu(e){
  /** @type {Array<Array<unknown>>} */
  const rows=[['dash.tab.downloads','Downloads',()=>goDash('overview')],['dash.tab.system','Usage & System',()=>goDash('system')]];
  const w=document.getElementById('navWall');
  if(w && w.style.display!=='none'){
    const l=document.getElementById('navWallLbl'), k=l&&l.getAttribute('data-i18n');
    rows.push([k||'hdr.find',k?'Wall':'Find',()=>{ location.href='/wall'; }]);
  }
  rows.push(['hdr.settings','Settings',()=>setView('settings')],['hdr.manual','Manual',()=>openHelp('')]);
  const so=document.getElementById('navSignout');
  if(so && so.style.display!=='none') rows.push(['hdr.signout','Sign out',()=>signOut()]);
  const r=openPillMenu(e,t('hdr.navmenu','Menu'),rows);
  document.querySelectorAll('#ctxmenu button').forEach(b=>(/** @type {HTMLElement} */(b)).style.textTransform='capitalize');
  return r;
}

export function queueMenu(e){
  // An unreachable daemon gets no menu of requests that cannot be made.
  if(wasOffline) return false;
  const dlNow=!!(lastQ && lastQ.slots && lastQ.slots.some(s=>s.status==='Downloading'));
  const rows=[];
  if(paused){
    rows.push(['hdr.resume','Resume',()=>togglePause()]);
  } else {
    rows.push(['hdr.pause','Pause',()=>togglePause()]);
    if(dlNow) rows.push(['chip.q.pausenow','Pause now',()=>pauseNow()]);
    rows.push(null,
      // Spelled as t() calls, not bare [key, English] pairs: extract.js
      // only scrapes t() calls, so these five were in no catalogue and
      // showed English in every locale.
      ['hdr.pausefor',t('hdr.pausefor','Pause for…'),''],
      ['hdr.pausefor.15',t('hdr.pausefor.15','15 min'),()=>pauseFor(15)],
      ['hdr.pausefor.30',t('hdr.pausefor.30','30 min'),()=>pauseFor(30)],
      ['hdr.pausefor.60',t('hdr.pausefor.60','1 hour'),()=>pauseFor(60)],
      ['hdr.pausefor.180',t('hdr.pausefor.180','3 hours'),()=>pauseFor(180)]);
  }
  rows.push(null, [offline?'hdr.menu.reconnect':'hdr.menu.disconnect',
    offline?'Reconnect to providers':'Disconnect from providers', ()=>toggleOffline()]);
  return openPillMenu(e, t('chip.q.label','Queue controls'), rows);
}

export function busyMenu(e,tok){
  const rows=(BUSY_ACTS[tok]||[]).slice();
  if(BUSY_NOSTOP.has(tok)) rows.unshift(['chip.nostop','Finishes on its own - nothing to switch off',''],null);
  if(!rows.length) return false;                 // an unknown token from a newer daemon
  return openPillMenu(e, t('chip.menu.label','What to do about {what}',{what:busyLabel(tok)}), rows);
}

// The "+N" chip. Folding is a layout accident - the window was narrow,
// not the work unimportant - so the menu behind it must reach the same
// actions rather than being a list of names. Every folded subsystem's
// menu is inlined under a disabled heading row bearing its name.
//
// NOT a submenu, and that is a fix rather than a simplification: a nested
// open would anchor the second menu on the item that was just clicked,
// and closeMenu has already detached it, so every rect reads zero and
// the menu lands in the top-left corner of the window.
export function busyMoreMenu(e){
  const rows=[];
  for(const tok of busyFolded){
    if(rows.length) rows.push(null);
    rows.push([null,busyLabel(tok),null]);                 // heading, rendered disabled
    // Same order as the chip's own menu: the sentence explaining why
    // there is no off switch comes BEFORE what there is instead, or it
    // reads as a footnote on the action above it.
    if(BUSY_NOSTOP.has(tok)) rows.push(['chip.nostop','Finishes on its own - nothing to switch off','']);
    for(const r of (BUSY_ACTS[tok]||[])) if(r) rows.push(r);
  }
  if(!rows.length) return false;
  return openPillMenu(e, t('chip.more.label','Other background work'), rows);
}

// Has the header spilled onto a second row? Compared against the logo,
// which is always on the first one.
//
// The sentinel is the LAST control in the header, not Pause. Pause was
// wrong by one element: Online/disconnect comes after it, so a strip
// wide enough to push only THAT onto a second row reported a header
// that fits, the fold stopped folding, and the control this whole
// mechanism exists to protect was the one left hanging - measured at
// 1440px with four chips up, netBtn on row two while headerWrapped()
// said false. Read off the DOM rather than by id so a control appended
// after this one inherits the job instead of silently taking the
// sentinel's place behind it.
export function headerWrapped(){
  const h=document.querySelector('header');
  const l=h && [...h.children].reverse().find(el=>(/** @type {HTMLElement} */(el)).offsetParent!==null);
  if(!h||!l) return false;
  return Math.round(l.getBoundingClientRect().y) > Math.round(h.firstElementChild.getBoundingClientRect().y);
}

export function foldBusyChips(force){
  const box=document.getElementById('busyChips'), h=document.querySelector('header');
  if(!box||!h) return;
  // A page rendered while HIDDEN (loaded in a background tab, or the
  // app's own pane while another view is up) has no resolved layout:
  // every width reads 0, so every fit test says "wrapped" and the fold
  // below would fold the strip away against geometry that does not
  // exist - and stay that way, because the poll memo sees no change.
  // Show everything and re-fold when the page is actually visible.
  const w=Math.round(h.getBoundingClientRect().width);
  if(!w){
    mountMarkup(box, busyChipHtml(busyAll,[]));
    busyFoldPending=true;
    return;
  }
  // Memo: this runs on every 1 s poll, and an unchanged chip set on an
  // unchanged header needs no teardown of the box, no re-measure of every
  // chip and no fit loop - just nothing.
  if(!force && !busyFoldPending && w===lastFoldHeaderW && busyShown===lastFoldKey) return;
  busyFoldPending=false;
  lastFoldHeaderW=w; lastFoldKey=busyShown;
  box.replaceChildren();
  // A narrow window wraps this header on its own, with no chips at all
  // (the phone layout). Folding cannot fix that and would only fold
  // everything away, so leave the chips alone and wrap with the rest.
  if(headerWrapped()){ mountMarkup(box, busyChipHtml(busyAll,[])); return; }
  for(let n=busyAll.length;n>=0;n--){
    mountMarkup(box, busyChipHtml(busyAll.slice(0,n),busyAll.slice(n)));
    if(!headerWrapped()) return;
  }
}

export function renderBusyChips(list){
  const key=(list||[]).join(',');
  if(key===busyShown) return;         // no DOM churn on unchanged polls
  busyShown=key; busyAll=list||[];
  foldBusyChips();
}

// The poll's payload, pushed once a second. `fetch`, not EventSource, to
// keep credentials in headers. Never runs beside a poll: both move the
// same cursors.
export let live=null, liveRetryAt=0, liveOk=false;

// Exponential retry for the dashboard stream. A logged-out tab answers
// 401/403 on every attempt and a proxy that closes streams early ends
// them on every attempt; retrying either at the poll's 1 Hz cadence
// hammered the daemon from every background tab. Ascend 2s → 4s → … 60s
// and reset only once a real `data:` frame arrives.
export const LIVE_BACKOFF_MIN=2000, LIVE_BACKOFF_MAX=60000;
export let liveBackoffMs=0;

export function bumpLiveBackoff(){
  liveBackoffMs = liveBackoffMs ? Math.min(liveBackoffMs*2, LIVE_BACKOFF_MAX) : LIVE_BACKOFF_MIN;
  liveRetryAt = Date.now()+liveBackoffMs;
  return liveBackoffMs;
}

export function resetLiveBackoff(){ return (liveBackoffMs = 0); }

// Append one decoded chunk to the stream buffer. CR/CRLF is normalised in
// the chunk just received, never in the whole buffer - re-scanning it per
// chunk made a long-lived stream quadratic. A trailing CR is kept raw for
// the seam, because its LF may be the first byte of the NEXT chunk.
export function sseAppend(buf, value){
  let v=String(value||'');
  if(buf.endsWith('\r')){
    buf=buf.slice(0,-1)+'\n';
    if(v.startsWith('\n')) v=v.slice(1);
  }
  v=v.replace(/\r\n/g,'\n');
  const seam=v.endsWith('\r');
  if(seam) v=v.slice(0,-1);
  v=v.replace(/\r/g,'\n');
  return buf+v+(seam?'\r':'');
}

// Split every complete \n\n-terminated frame off the stream buffer.
// Returns the `data:` payload strings (in order) and the unparsed
// remainder the caller keeps for the next chunk. Non-data frames are
// consumed but yield no payload; payloads are not JSON-parsed here, so a
// malformed frame is still returned for the caller to log and skip.
/**
 * @param {string} buf
 * @returns {{frames:string[], rest:string}}
 */
export function sseFrames(buf){
  let rest=String(buf||'');
  const frames=[];
  let end;
  while((end=rest.indexOf('\n\n'))>=0){
    const frame=rest.slice(0,end);
    rest=rest.slice(end+2);
    if(frame.startsWith('data: ')) frames.push(frame.slice(6));
  }
  return {frames,rest};
}

// Does this response owe the next attempt a backoff? A stream answer
// does not; anything else (401/403, 5xx, a proxy login page) does.
export function sseRefused(res){
  if(res && res.ok && (res.headers.get('Content-Type')||'').startsWith('text/event-stream')) return false;
  bumpLiveBackoff();
  return true;
}


export function _set_live(__v){ return (live = __v); }


export function _set_liveRetryAt(__v){ return (liveRetryAt = __v); }


/**
 * @typedef {{ctl:AbortController, win:string, got:number,
 *   opened:number, seen:number}} LiveStream
 * @typedef {{live:LiveStream|null, liveOk:boolean, hidden:boolean,
 *   keyPrompt:unknown, keyHandoff:unknown, now:number, retryAt:number,
 *   hasAbort:boolean}} LiveEligibility
 * @typedef {{qwin:string, win:string, qAppliedWin:string|null,
 *   histAppliedWin:string|null, dashQRev:number,
 *   dashHRev:number}} PollCursorState
 */

// May a new dashboard stream start? Pure over the gates liveStart used to
// read inline: no stream already up, the last poll succeeded, the tab is
// visible, key entry is not asking/handing off, the retry delay has
// expired, and the browser can abort the fetch.
/**
 * @param {LiveEligibility} s
 * @returns {boolean}
 */
export function liveEligible(s){
  return !s.live && s.liveOk && !s.hidden && !s.keyPrompt && !s.keyHandoff
    && s.now>=s.retryAt && s.hasAbort;
}

// How long to hold off the next stream after stopping this one. A stream
// that heard no data frame at all and stayed open past 3 s is a
// buffering proxy: wait a minute rather than reconnect on the poll's
// cadence. Everything else reconnects with no extra delay.
/**
 * @param {LiveStream|null} stream
 * @param {number} now
 * @returns {number}
 */
export function liveStopDelay(stream, now){
  return stream && !stream.got && now-stream.opened>3000 ? 60000 : 0;
}

// The revision cursors to send for this poll/stream. A saved revision is
// only meaningful for the window it was fetched for: when the wanted
// window moved (filter, search, page size), send 0 and refetch.
/**
 * @param {PollCursorState} s
 * @returns {{qrev:number, hrev:number}}
 */
export function pollCursor(s){
  return {
    qrev: s.qwin===s.qAppliedWin ? s.dashQRev : 0,
    hrev: s.win===s.histAppliedWin ? s.dashHRev : 0,
  };
}


export function liveStop(){
  if(!live) return;
  // Heard nothing at all: a buffering proxy.
  const delay=liveStopDelay(live, Date.now());
  if(delay) liveRetryAt=Date.now()+delay;
  live.ctl.abort();
  live=null;
}

export function liveWindow(){ return queueWindowExtra()+histWindowExtra(); }

export function liveFresh(){
  return !!live && live.win===liveWindow() && Date.now()-live.seen<3000;
}

export async function liveStart(){
  if(!liveEligible({live, liveOk, hidden:document.hidden, keyPrompt, keyHandoff,
    now:Date.now(), retryAt:liveRetryAt, hasAbort:!!window.AbortController})) return;
  const win=histWindowExtra(), qwin=queueWindowExtra();
  const cur=pollCursor({qwin, win, qAppliedWin, histAppliedWin, dashQRev, dashHRev});
  const me={ctl:new AbortController(), win:qwin+win, got:0,
            opened:Date.now(), seen:Date.now()};
  live=me;
  const extra=`&stream=1&queue_rev=${cur.qrev}`
    +`&history_rev=${cur.hrev}`
    +(dashEHave?`&events=${dashESeq}`:'')+qwin+win;
  try{
    const res=await fetch(`/api?mode=dashboard${extra}`,
      {headers:authHeaders(key,false), signal:me.ctl.signal});
    if(!sseRefused(res)){
      const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf='';
      while(live===me){
        const {value,done}=await reader.read();
        if(done) break;
        buf=sseAppend(buf,value);
        if(buf.length>4*1024*1024) break;
        const {frames,rest}=sseFrames(buf);
        buf=rest;
        for(const payloadText of frames){
          if(live!==me) break;
          me.got++;
          me.seen=Date.now();
          if(me.win!==liveWindow()){ liveStop(); break; }
          // A malformed frame or a UI render exception is a payload bug,
          // not the daemon going away: log it and keep the stream up, or
          // one bad frame silently turns into "unreachable" forever.
          let payload;
          try{ payload=JSON.parse(payloadText); }
          catch(err){ console.error('[sse]', err); continue; }
          resetLiveBackoff();
          try{ tick(payload, qwin, win); }
          catch(err){ console.error('[sse]', err); }
        }
      }
      // A stream that ended without one frame, or almost as soon as it
      // opened (a proxy closing every stream early), is not idle: back
      // off, or the reconnect becomes a 1 Hz loop.
      if(live===me && (!me.got || Date.now()-me.opened<3000)) bumpLiveBackoff();
    }
  }catch(_){}
  if(live===me) liveStop();
}

export async function tick(pushed, pushedQWin, pushedWin){
  if(ticking) return;                 // never stack overlapping polls
  ticking=true;
  if(!pushed) liveStop();
  // A poll that never answers (half-open socket after the tab or laptop
  // slept, a proxy dropping the connection) used to leave `ticking` set
  // for good: every later tick returned above and the graph froze until a
  // reload. Abort it so the finally below always runs.
  const pollAbort=new AbortController();
  activePollAbort=pollAbort; activePollAt=Date.now();
  const pollTimer=setTimeout(()=>pollAbort.abort(), 15000);
  // Cheap: a handful of localStorage reads and a string compare, and it
  // repaints only on a change. See `watchPresetState`.
  try{ watchPresetState(); }catch(_){}
  try{
    // One revisioned round-trip for everything the page shows: an
    // unchanged queue/history comes back null (stats always ride), and
    // discrete lifecycle events replace the old snapshot diffing - so
    // an idle refresh costs the same however large history grows.
    const win=pushed?pushedWin:histWindowExtra();
    const qwin=pushed?pushedQWin:queueWindowExtra();
    const {qrev:qrevSent, hrev:hrevSent}=pollCursor({qwin, win, qAppliedWin, histAppliedWin, dashQRev, dashHRev});
    // The events param is OMITTED on the very first poll: that primes
    // the cursor server-side (no replay of old toasts). From then on
    // the adopted cursor - zero included - is always sent, so a
    // daemon's first-ever event still reaches a page already watching.
    // No await when pushed, so the guard above never drops a push.
    const r=pushed || await api('dashboard',
      `&queue_rev=${qrevSent}&history_rev=${hrevSent}`
      +(dashEHave?`&events=${dashESeq}`:'')+qwin+win, undefined, false, pollAbort.signal);
    // A declined key is not an outage. While key entry is turned down
    // the daemon answers every poll with a 403 body, but the payload
    // fields are missing, the throw below fires, and the catch painted
    // "daemon unreachable" - and rang the connection-lost sound - for a
    // daemon that is up. Say what is actually missing, and offer the
    // same way back in as the strip. The daemon answering also settles
    // any earlier real outage.
    if(authFail(r)){
      setHtml('active',
        `<span class="bad">${esc(t('status.keyneeded','API key needed'))}</span> `
        +`<span class="dim">${esc(t('key.needed','This daemon needs its API key before the dashboard can show anything. Settings > Security has it on the machine running nzbfast.'))}</span> `
        +`<button class="ghost mini" data-act="reenter-key">${esc(t('key.enter','Enter key'))}</button>`);
      syncHeroActive();
      if(wasOffline){ _set_wasOffline(false); snd('conn', true); say('conn',t('say.connBack','Connection restored.')); }
      return;
    }
    if(r.queue){ lastQFull=r.queue; qAppliedWin=qwin; }
    if(r.history){ lastHist=r.history; histFull={}; histAppliedWin=win; }
    dashQRev=r.queue_revision||0;
    dashHRev=r.history_revision||0;
    const st=r.stats;
    const q=lastQFull;
    if(!q||!st) throw new Error('empty dashboard payload');
    renderBusyChips(st.busy);
    _set_paused(q.paused);
    // Server state wins. The daemon persists offline across restarts and
    // a second browser tab can flip it, so the optimistic paint in
    // toggleOffline is only ever a head start on this line.
    _set_offline(!!q.offline);
    paintNet();
    // §129 4c: the first job ends the second empty state, and it ends it
    // HERE - the poll is what sees it arrive. checkWelcome re-reads the
    // daemon's own sticky `jobs_ever` rather than this page guessing
    // from one payload, and it can only ever remove .nojobs, so this
    // fires once and never puts anything back.
    if(document.body.classList.contains('nojobs')
       && ((q.slots||[]).length || (q.noofslots|0))) checkWelcome();
    const downloading = !!(q.slots && q.slots.some(s=>s.status==='Downloading'));
    const tailNow = (!downloading && q.slots) ? q.slots.find(isTail) : null;
    const busy = downloading || !!tailNow;
    paintPauseBtn();
    const pnb=document.getElementById('pauseNowBtn');
    if(pnb) pnb.style.display = (downloading && !paused) ? '' : 'none';
    // `busy`, not `downloading`: collapsing the hero to its idle layout
    // while a job repairs or unpacks hides the one card that says so.
    updateIdleCompact(busy);
    // Update banner: rides the queue poll. Notify-only - the chip just
    // links to the download page; nzbfast never installs updates itself.
    const uc=document.getElementById('updChip');
    if(q.update_version){
      uc.style.display='';
      // classList, not className: a poll landing mid-ring must not wipe
      // the .attn class and cut the animation short.
      uc.classList.add('upd');
      if(updAttnFor!==q.update_version){
        _set_updAttnFor(q.update_version);
        uc.classList.remove('attn'); void uc.offsetWidth; uc.classList.add('attn');
      }
      _set_updVersion(q.update_version);
      // In a container the download page is a dead end: nzbfast cannot
      // replace its own files there, and the image is the update channel.
      // Same chip, different destination - the recipe that applies.
      if(q.container){
        uc.textContent='⬆ '+t('upd.container','v{v} available - how to update',{v:q.update_version});
        uc.title=t('hdr.upd.container.title','Show how to update the container');
        uc.onclick=cuOpen;
      }else if(q.flatpak){
        // Same dead end as a container, different channel: a Flatpak is
        // updated by Flatpak, and the release page's tarballs would put
        // a second, unmanaged copy on the machine.
        uc.textContent='⬆ '+t('upd.flatpak','v{v} available - how to update',{v:q.update_version});
        uc.title=t('hdr.upd.flatpak.title','Show how to update the Flatpak');
        uc.onclick=fuOpen;
      }else{
        uc.textContent='⬆ '+t('upd.download','v{v} available - download',{v:q.update_version});
        uc.title=t('hdr.upd.title','Open the download page for the new version');
        uc.onclick=()=>window.open('https://github.com/nzbfast/nzbfast/releases/latest','_blank');
      }
    } else { uc.style.display='none'; _set_updVersion(''); }
    // Rides the same poll as the update chip: no key set, and not the
    // operator's deliberate choice.
    openApiNotice(!!q.open_api && !q.open_optin);
    portLockNotice(q.port_locked);
    finishNotice(q.finish_action);
    finishChip(q.finish_action);
    // Reflect the daemon's limit state unless the user has the menu open.
    // A custom limit (e.g. set via the settings page or API) gets its own
    // option instead of a silently blank select.
    const ls=/** @type {HTMLSelectElement|null} */(document.getElementById('limitSel'));
    if(document.activeElement!==ls){
      // Inside the same guard as the value sync: rebuilding a select's
      // options while its menu is open is how a pick gets eaten.
      syncLimitPresets(ls, +q.line_speed||0);
      let want = q.auto_speed ? 'auto' : String(q.speedlimit_abs||0);
      // A percentage preset is stored as an ABSOLUTE limit - the daemon
      // resolves it against the line speed on the way in - so match it
      // back to the preset that produced it, or every 25% pick would come
      // back labelled "(custom)" on the very next poll.
      if(!q.auto_speed && (+q.line_speed||0)>0 && (+q.speedlimit_abs||0)>0){
        const line=+q.line_speed, abs=+q.speedlimit_abs;
        const p=LIMIT_PCTS.find(p=>Math.floor(line*p/100)===abs);
        if(p) want='pct:'+p;
      }
      if(![...ls.options].some(o=>o.value===want)){
        let c=/** @type {HTMLOptionElement|null} */(document.getElementById('limitCustom'));
        if(!c){ c=document.createElement('option'); c.id='limitCustom'; ls.appendChild(c); }
        c.value=want; c.textContent=fmtRate((q.speedlimit_abs||0)/1e6)+' '+t('hdr.limit.custom','(custom)');
      }
      ls.value = want;
      // The auto governor picks a real number every second and the
      // select said only "auto", which reads as "no limit" - the one
      // thing it is not. speedlimit_abs IS that live number while auto
      // is on, so the option can say what auto currently means.
      const ao=[...ls.options].find(o=>o.value==='auto');
      if(ao){
        const now=(q.speedlimit_abs||0)/1e6;
        ao.textContent = (q.auto_speed && now>0)
          ? t('hdr.limit.autonow','auto · {r} now',{r:fmtRate(now)})
          : t('hdr.limit.auto','auto · yield to LAN');
      }
      // Whose cap this is. A limit a schedule entry applied looked
      // exactly like one the operator typed, so an unexpected 4 MB/s
      // read as a broken limiter rather than the schedule working.
      const lsrc=document.getElementById('limitSrc');
      if(lsrc){
        const sched = q.limit_source==='schedule' && !q.auto_speed && (q.speedlimit_abs||0)>0;
        lsrc.style.display = sched?'':'none';
        if(sched){
          lsrc.textContent=t('hdr.limit.sched','your schedule');
          lsrc.title=t('hdr.limit.sched.title','A schedule entry set this limit. Change it here to override it until the next entry fires.');
        }
      }
      const cap=document.getElementById('spdCap');
      if(cap){
        const lim=(+q.speedlimit_abs||0);
        if(q.auto_speed){ cap.style.display=''; cap.textContent='auto'; }
        else if(lim>0){ cap.style.display=''; cap.textContent=fmtRate(lim/1e6); }
        else cap.style.display='none';
      }
    }
    _set_linkPeak((+q.link_peak||0)/1e6); _set_linkPeakSrc(q.link_peak_src||'');
    // The units verdict rides the same poll as the anchor it explains.
    const lh=!!q.link_line_hint;
    if(lh!==lineHint){ _set_lineHint(lh); renderTuneHint(); }
    // `kbpersec` is SAB's field and SAB's units: KiB/s, two decimals
    // (`"%.2f" % (bps / KIBI)`). It divided by 1e3 and printed none
    // until 31 Aug 2026, so this line took it as decimal kB/s; both
    // halves moved together, and the chart's own axis stays decimal
    // MB/s like `prefetch_bps` and `link_peak` beside it.
    let mbps=(parseFloat(q.kbpersec)||0)*1024/1e6;
    // Guard against the daemon's end-of-job rate spike (kbpersec computed
    // over ~zero elapsed): anything past ~40 Gbps isn't a real line, so
    // fall back to the last good sample instead of polluting the chart.
    if(mbps>5000) mbps = speedHist.length? speedHist[speedHist.length-1] : 0;
    push(speedHist,mbps);
    // Lockstep with speedHist - same guard, same push, every tick. Drift
    // between the two would slide the second trace away from the moment
    // it belongs to, which is exactly what sampleT exists to prevent for
    // the event marks.
    let pfmbps=(+q.prefetch_bps||0)/1e6;
    if(pfmbps>5000) pfmbps = pfHist.length? pfHist[pfHist.length-1] : 0;
    push(pfHist,pfmbps);
    // Driven from the POLL and not from renderSpeedNumber, which only
    // fires when the shown speed moves: the whole case this exists for
    // is an early start running while the active job sits flat, and
    // there the hero number never changes at all.
    renderPrefetchNow();
    push(sampleT, Date.now());
    push(emaHist, emaHist.length? emaHist[emaHist.length-1]*0.85+mbps*0.15 : mbps);
    _set_lastSample(performance.now());
    // The history just shifted one slot left; shift the smoothed scroll
    // phase with it so the glide stays continuous no matter how early or
    // late this sample landed (API latency jitters arrival times - a
    // hard reset here is what made the chart judder back and forth).
    _set_chartFrac(Math.max(-1.5, chartFrac-1));
    _set_targetSpeed(mbps); _set_speedSuffix(paused?' · '+t('status.paused','paused'):'');
    speedSounds(mbps);
    if(MOTION_OFF) drawSpeed(0);
    drawHistogram();

    // Whole-queue remaining + ETA in the tab title (useful when backgrounded).
    // Both come off the header, not out of the rows: the queue is paged
    // now, and a sum over the page is not a fact about the queue. The
    // daemon accumulates both on the walk that visits every job.
    // Bytes the current rate will actually work through. A paused item -
    // and a duplicate held at Duplicate priority is paused - contributes
    // size but never time, so counting it inflated the header ETA past
    // the last row's own figure. renderQueue() already filters this way
    // for the per-row ETAs; the two must not disagree - which is why
    // `mbleft_runnable` is summed with exactly that filter daemon-side.
    const runLeft=q.mbleft_runnable!=null
      ? (parseFloat(q.mbleft_runnable)||0)
      : (q.slots||[]).reduce((a,s)=>a+((s.status==='Downloading'||s.status==='Queued')?(parseFloat(s.mbleft)||0):0),0);
    document.title = (mbps>0 && !paused) ? `${fmtRate(mbps)} · nzbfast`
      : (qCount(q)? 'nzbfast · '+(paused?t('status.paused','paused')
        : tailNow?tStatus(tailNow.status):t('status.idle','idle')) : 'nzbfast');

    // The job this card is ABOUT: whatever is downloading, else whatever
    // is in its post-network tail, else the next row that could actually
    // start.
    //
    // It used to fall back to `q.slots[0]` - the first row, whatever it
    // was. A queue whose head is held or paused therefore named, under a
    // live speed trace, a job that was not running and would not start
    // on its own; a tester watched a held duplicate sit there for days
    // reading "0% · - left", which is what this panel prints when there
    // is no rate to divide by. The header's own `runLeft` a few lines up
    // already draws exactly this line ("a paused item - and a duplicate
    // held at Duplicate priority is paused - contributes size but never
    // time"), and the two must not disagree. The queue card still lists
    // the row, with the ⏫ that releases it; this card is about work in
    // progress.
    const act=q.slots.find(s=>s.status==='Downloading')
      ||q.slots.find(s=>isTail(s))
      ||q.slots.find(s=>s.status==='Queued');
    if(act){
      // This card is about ONE job, so its time left is that job's own
      // (jobEta): the line's rate would add a successor's bytes to a job
      // draining behind it. A card pinned to a queued row falls back to
      // its own bytes over the line.
      const left=parseFloat(act.mbleft)||0, est=jobEta(act,mbps,left);
      setHtml('active',
        `<div data-s="display:flex;justify-content:space-between;font-size:var(--fs-md)">
           <span data-s="min-width:0" title="${escA(act.filename||act.name)}">${esc(displayTitle(act.filename||act.name, act.identity_name, act.arr_title))}${isTail(act)?'':forceChip(act)}</span>
           <span class="dim mono">${isTail(act)
             // Pinned to a finishing job (nothing is downloading behind
             // it): "100% · 0:00:00 left" beside a full bar is the
             // reading that could not be told from a stalled one.
             ? esc(tStatus(act.status))
             : `${act.percentage}% · ${est.kind==='stalled'
                 ? `<span class="warn">${t('queue.eta.stalled','stalled')}</span>`
                 : t('queue.timeleft','{t} left',{t:fmtEta(est.kind==='eta'?est.secs:Infinity)})}`}</span></div>
         <div class="bar u-mt-6px"><i data-s="width:${act.percentage}%"></i></div>
         ${(()=>{
           // What the bytes say this download IS, spelled out where the
           // eye already rests (testers asked where to find it).
           // Nothing renders until the probe has an answer.
           //
           // This is now the ONLY place the active panel says it. The
           // media and shape chips used to ride the name line directly
           // above, carrying exactly these two facts - so the panel
           // printed each one twice, once at glance size and once in
           // full, a few pixels apart. The chips still ride every queue
           // and history row, where the name line is all there is.
           const why=act.media?mediaWhy(act.media):[];
           const facts=[act.media?mediaLabel(act.media):'',
             String(act.archive_shape||'').split(/\s+/).filter(Boolean).slice(0,8)
               .map(k=>Object.prototype.hasOwnProperty.call(SHAPE_LABEL,k)?SHAPE_LABEL[k]():k).join(' · ')]
             .filter(Boolean).join('   ·   ');
           if(!facts) return '';
           // The one thing the chip carried that a plain line does not:
           // the bytes DENYING the name. Losing the chip must not lose
           // that, so the warning moves onto this line - same ⚠, same
           // sentences, same colour it had as a chip.
           const tip=why.length
             ? t('media.mismatch','This file does not match its name.')+' '+why.join(' ')
             : t('shape.title','What this download turned out to be.');
           return `<div class="${why.length?'warn':'dim'}" data-s="margin-top:5px;font-size:var(--fs-sm)" title="${escA(tip)}">${why.length?'⚠ ':''}${esc(facts)}</div>`;
         })()}`);
    } else if(qCount(q)){
      // Items, but not one of them can start. "idle · drop a .nzb here"
      // over three held rows is the same untruth from the other side,
      // and it hides the one thing worth saying: the queue is not
      // empty, it is blocked, and the rows below say on what.
      setHtml('active',`<span class="dim">${
        tn('queue.nonerunning',qCount(q),
           'nothing running · {n} item held or paused',
           'nothing running · {n} items held or paused')}</span>`);
    } else setHtml('active','');
    syncHeroActive();

    const qTotal=qCount(q);
    const pausedN=(!paused&&!qTruncated(q))?(q.slots||[]).filter(s=>s.status==='Paused').length:0;
    document.getElementById('qcount').textContent=qTotal
      ?`${tn('queue.count',qTotal,'{n} item','{n} items')}${pausedN>0&&pausedN<qTotal?` \u00b7 ${pausedN} ${t('status.paused','paused')}`:''}${runLeft>0&&mbps>0?` \u00b7 ${t('queue.timeleft','{t} left',{t:fmtEta(queueEtaSecs(q,runLeft,mbps))})}`:''}`:'';
    _set_lastQ(q); _set_lastStats(st); _set_lastMbps(mbps);
    // Per-job server contribution baseline: snapshot the cumulative
    // per-server byte counters when a job goes active; the drawer shows
    // the delta. (A page opened mid-job baselines from its first tick.)
    const actDl=q.slots.find(s=>s.status==='Downloading');
    if(actDl && jobBase.id!==actDl.nzo_id)
      _set_jobBase({id:actDl.nzo_id, bytes:Object.fromEntries(
        rowKeys(st.servers).map((k,i)=>[k,st.servers[i].bytes||0]))});
    if(!actDl) _set_jobBase({id:null,bytes:{}});
    // A row missing from a PAGE has not left the queue - only close the
    // drawer when the payload could have contained it.
    if(openDrawer && !qTruncated(q) && !q.slots.some(s=>s.nzo_id===openDrawer))
      _set_openDrawer(null);
    renderQueue();
    // Open history drawers on disk-full failures show LIVE free space:
    // re-render just those spans from the fresh diskspace1 so the
    // number moves - and the Retry button appears - without the user
    // reopening the drawer.
    for(const el of /** @type {NodeListOf<HTMLElement>} */(document.querySelectorAll('[data-dspace]'))){
      // The drawer that rendered this span cached the row's full record
      // (summaries no longer carry the space fields).
      const hs=histFull[el.dataset.dspace];
      if(hs) setHtml(el, histSpaceHtml(hs));
    }
    // ...and the row-level twins, off the summary the list rendered
    // from - the list only re-renders when the history revision moves,
    // and free space moves without it.
    for(const el of /** @type {NodeListOf<HTMLElement>} */(document.querySelectorAll('[data-rspace]'))){
      const hs=(lastHistSlots||[]).find(x=>x.nzo_id===el.dataset.rspace);
      if(hs) setHtml(el, histRowSpace(hs));
    }
    // "Ask at once" (password_prompt=now): the moment a running
    // download raises password_needed, prompt - once per job, so a
    // Cancel is respected and the 🔑 row badge and drawer button carry
    // on from there. Other modes get the badge only; "done" asks at
    // completion (handleLifeEvents), "never" not at all.
    _set_pwPromptMode(q.password_prompt||'done');
    _set_eatVolMode(q.unpack_eat_volumes||'off');
    _set_previewMode(q.preview||'metadata-only');
    if(pwPromptMode==='now') for(const s of q.slots){
      if(s.password_needed && !pwLiveAsked.has(s.nzo_id)){
        pwLiveAsked.add(s.nzo_id);
        snd('password');
        say('password', t('say.password','Password needed for {name}.',{name:sayShort(s.filename||s.name)}));
        pwAskQueue.push({id:s.nzo_id, name:s.filename||s.name||''});
      }
    }
    // Drained by every poll, so an ask that had to wait opens on the next.
    if(pwAskQueue.length) setTimeout(pwAskDrain, 100);
    // Watch-folder files still sitting in the folder, one line each.
    const wf=q.watch_failed||[];
    const wfEl=document.getElementById('watchFailed');
    wfEl.style.display=wf.length?'':'none';
    // U8: same contract as the hold banner - the control that answers
    // the sentence, beside the sentence. Only when a REAL failure is
    // on the strip (`ingested` rows are housekeeping, their files are
    // in hand); the responsible settings live on the Watch folder card.
    if(wf.length) setHtml(wfEl, wf.map(watchFailRow).join('')
      +(wf.some(f=>!f.ingested)
        ? `<div class="u-m-2px-0"><button class="ghost mini" title="${escA(t('queue.wf.settings.title','Open the Watch folder settings.'))}" data-act="go-watch-settings">⚙ ${esc(t('queue.wf.settings','Watch folder settings'))}</button></div>`
        : ''));
    // Deletes that took the record and left the files. Not a moment that
    // scrolls past: the folder is still there, so the strip stays until
    // the user dismisses it, and it is rendered from the payload every
    // tick, seeded or not. §129 1b(b): the once-each TOAST that nudges
    // towards this strip is a moment, and it comes off the event ring
    // now (`job.delete_kept` in handleLifeEvents) - this array is no
    // longer diffed against anything.
    const dk=q.delete_kept||[];
    const dkEl=document.getElementById('deleteKept');
    dkEl.style.display=dk.length?'':'none';
    if(dk.length) setHtml(dkEl, dk.map(deleteKeptRow).join(''));

    // §188: the history re-derivation's one-time note. Kept until
    // dismissed rather than toasted, because the pass that raises it
    // runs at startup - after an auto-update, that is a daemon nobody
    // is watching, and a toast into an empty room is not telling
    // anyone anything.
    const hu=q.hist_upgraded, huEl=document.getElementById('histUpgraded');
    huEl.style.display=hu?'':'none';
    if(hu) setHtml(huEl, histUpgradedRow(hu));

    const h=lastHist||{slots:[],noofslots:0,counts:{}};
    // §129 1b: toasts/sounds/notifications come from the daemon's own
    // lifecycle events now (seq-cursored, no replay on a fresh page) -
    // watchHistory's snapshot diffing is gone.
    handleLifeEvents(r);
    if(wasOffline){ _set_wasOffline(false); snd('conn', true); say('conn',t('say.connBack','Connection restored.')); }
    drawVerifyHealth(h.slots);
    const c=h.counts||{};
    const done=c.done||0;
    const failed=c.failed||0;
    renderHistory(h.slots);

    pipeline(st,mbps,qCount(q),done,failed);
    liveOk=true;
  }catch(e){
    liveOk=false;
    liveStop();
    // An unreachable daemon's last-known chips would be a claim about
    // work nobody can verify - clear them.
    renderBusyChips([]);
    // "daemon unreachable" and then nothing: the page IS still polling
    // (every PERIOD seconds, and it recovers by itself the moment the
    // daemon answers), but it never said so, and a stopped-looking page
    // is what makes someone restart a daemon that was only mid-update.
    setHtml('active',
      `<span class="bad">${esc(t('status.daemonDown','daemon unreachable'))}</span> `
      +`<span class="dim">${esc(t('status.daemonDown.retry','still trying, every {s} s',{s:PERIOD}))}</span> `
      +`<button class="ghost mini" data-act="refresh-status">${esc(t('status.daemonDown.now','try now'))}</button>`);
    syncHeroActive();
    if(!wasOffline){ _set_wasOffline(true); snd('conn', false); say('conn',t('say.connLost','Connection to nzbfast lost.')); }
  }finally{
    clearTimeout(pollTimer); activePollAbort=null; ticking=false;
    if(!pushed) liveStart();
  }
}
export function init_charts(){

pollIdxStats();
 setInterval(()=>{ if(!document.hidden) pollIdxStats(); }, 15000);

// The fit changes with the window, and the chip set may not - re-fold
// on resize (debounced; the poll would otherwise never revisit it).
addEventListener('resize',()=>{
  const w=/** @type {Window & {__busyFoldT?:number}} */(window);
  clearTimeout(w.__busyFoldT);
  w.__busyFoldT=setTimeout(foldBusyChips,150);
});

// ...and once the page is actually on screen, if the fold above had to
// give up on an unlaid-out header.
addEventListener('visibilitychange',()=>{
  if(!document.hidden && busyFoldPending) foldBusyChips();
});
}

