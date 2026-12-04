// High-DPI canvas sizing.
function fit(cv){
  const r = cv.getBoundingClientRect(), dpr = devicePixelRatio||1;
  if(cv.width!==r.width*dpr||cv.height!==r.height*dpr){ cv.width=r.width*dpr; cv.height=r.height*dpr; }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0);
  return {ctx,w:r.width,h:r.height};
}
// §12a level of detail, read off the chart's own measured height - the
// §6 resize grabber IS the control, so there is nothing extra to learn.
// Dragged small, a chart collapses toward a summary trace (no grid, no
// ticks, no watermarks - the shape plus the numbers the axes would have
// told you); dragged large it earns finer gridlines. Width already
// scales the visible history window through visN().
function chartDetail(cv){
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
function drawArea(cv, data, color, frac=0, floorMax=0){
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const inBar=!!cv.closest('.hdr-spark');
  const pad=inBar?2:4;
  const n=data.length;
  if(inBar){ const hs=cv.closest('.hdr-speed'); if(hs) hs.classList.toggle('idle',!data.some(v=>v>0.005)); }
  if(n<2){
    if(inBar){
      ctx.beginPath(); ctx.moveTo(0,h-pad); ctx.lineTo(w,h-pad);
      ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.stroke();
    }
    return null;
  }
  const vis=visFit(w,n), s0=Math.max(0,n-vis);    // draw the last `vis` samples
  const target=Math.max(...data.slice(s0),floorMax,0.001);
  let max=target;
  if(!MOTION_OFF){
    const d0=cv._dispMax;
    if(d0==null || target>=d0) max=target;
    else { max=d0+(target-d0)*0.06; if((max-target)/target<0.002) max=target; }
    cv._dispMax=max;
  }
  const step=w/(vis-1);
  const x=i=>w-((n-1-i)+frac)*step, y=v=>h-pad-(v/max)*(h-pad*2);
  if(inBar){
    ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(0,h-pad+0.5); ctx.lineTo(w,h-pad+0.5); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(x(s0),h);
  for(let i=s0;i<n;i++) ctx.lineTo(x(i),y(data[i]));
  ctx.lineTo(x(n-1),h); ctx.closePath();
  const g=ctx.createLinearGradient(0,0,0,h);
  g.addColorStop(0,color+(inBar?'68':'55')); g.addColorStop(1,color+(inBar?'20':'05'));
  ctx.fillStyle=g; ctx.fill();
  ctx.beginPath();
  const padLeft=inBar && x(s0)>0;
  if(padLeft){ ctx.moveTo(0,y(0)); ctx.lineTo(x(s0),y(0)); }
  for(let i=s0;i<n;i++) (i>s0||padLeft)?ctx.lineTo(x(i),y(data[i])):ctx.moveTo(x(i),y(data[i]));
  ctx.strokeStyle=color; ctx.lineWidth=inBar?1.6:2; ctx.lineJoin='round'; ctx.stroke();
  return {ctx,x,y,w,h,s0};
}
// Throughput chart wrapper: area + moving average + high/low watermarks.
const emaHist=[];
// Percent of the link's learned peak, for labels. '' when unanchored.
function pctOfPeak(mbps){
  return linkPeak>0 ? Math.round(mbps/linkPeak*100)+'%' : '';
}
function drawSpeed(frac=0){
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
  const pfVis=pfHist.slice(Math.max(0,pfHist.length-visN(cv.getBoundingClientRect().width)));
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
    const max=peak?peak:(cv._dispMax||Math.max(...speedHist.slice(s0),0.001));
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
const EVENT_CLASS={fault:'--bad',tuning:'--warn',recovery:'--ok',phase:'--acc2',user:'--acc'};
const EVENT_STYLE = {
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
function drawEventMarks(m){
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
function dismissEvTip(){
  const el=document.getElementById('evTip');
  if(!el) return;
  el.style.display='none'; el.replaceChildren(); delete el.dataset.on;
  syncHeroActive();
}
function renderEvTip(){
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
function drawStacked(cv, rows, frac=0){
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const len=Math.max(...rows.map(k=>provHist[k]?.length||0),0);
  if(len<2) return;
  const vis=visFit(w,len), s0=Math.max(0,len-vis);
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
      ctx.fillText(tt===0?window.t('chart.now','now'):`-${m}:${String(sc).padStart(2,'0')}`, Math.min(px,w-14), h-3);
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
function drawLines(cv, series, frac=0){
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const n=Math.max(...series.map(s=>s.data.length),0);
  if(n<2) return;
  // §12a: the axis furniture scales with the box. Summary reclaims the
  // 15px reserved for the time axis and spends it on the traces - at
  // that height the labels were unreadable anyway; rich earns a 10%
  // grid instead of a 25% one.
  const det=chartDetail(cv);
  const padT=6, padB=det==='summary'?2:15, plotH=h-padT-padB;
  const vis=visFit(w,n);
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
  if(det!=='summary') for(let t=0;t<=(vis-1)*PERIOD;t+=tickStep){
    const px=w-t*pxSec; if(px<14) break;
    ctx.strokeStyle=css('--line');
    ctx.beginPath(); ctx.moveTo(px,h-padB); ctx.lineTo(px,h-padB+3); ctx.stroke();
    const m=Math.floor(t/60), s=t%60;
    ctx.fillText(t===0?window.t('chart.now','now'):`-${m}:${String(s).padStart(2,'0')}`, Math.min(px,w-14), h-3);
  }
  // Series lines (only the visible tail of each buffer).
  series.forEach(s=>{
    const len=s.data.length, s0=Math.max(0,len-vis);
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

function push(arr,v){ arr.push(v); while(arr.length>NMAX) arr.shift(); }

// Host-resource ring buffers (raw values; normalized at draw time so the
// whole history rescales when a new session peak appears). All four are
// UTILIZATION series - everything falls to the baseline when idle.
const resHist={cpu:[],ram:[],dw:[],net:[]};
// Did this tick feed them? See the note on burnLive: a history that
// skips a tick must not be slid by the shared glide, or it saws back
// and forth forever.
let resLive=false, provLive=false;
let resInfo=null, lastDiskW=null;
function drawRes(frac=0){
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
  const ramBar=H.rss_budget>0?`<span class="resbar" aria-hidden="true"><i style="width:${ramPct}%;background:${ramPct>=90?css('--bad'):ramPct>=75?css('--warn'):css('--p1')}"></i></span>`:'';
  const stat=(c,k,v,sub,extra='')=>`<div><span class="k"><i aria-hidden="true" style="background:${c}"></i>${k}</span>`+
    `<span class="v">${v}</span>${sub?` <span class="dim">${sub}</span>`:''}${extra}</div>`;
  setHtml('resLegend',
    stat(css('--p5'),'CPU',`${(H.cpu_pct||0).toFixed(0)}%`,'')+
    stat(css('--p1'),'RAM',fmtBytes(H.rss_bytes||0),H.rss_budget?'/ '+fmtBytes(H.rss_budget)+' '+t('res.budget','budget'):'',ramBar)+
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
function heroHist(){ return localStorage.nzbfastHeroHist==='1'; }
function setHeroHist(on){
  localStorage.nzbfastHeroHist = on?'1':'0';
  drawHistogram();
}
function drawHistogram(){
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

// Queue burn-down: GB remaining across the whole queue, sampled per tick
// while something is downloading - the glide to zero (steps up when new
// jobs arrive). Cleared when the queue drains so the next run starts fresh.
//
// The glide is only honest while the series is GROWING. burnHist is the
// one history that skips ticks (no sample unless something is actually
// downloading), and the shared phase slid it forward a slot each frame
// and snapped it back on every rebase - a sawtooth that ran forever
// whenever the queue held a stalled row: not empty, so never cleared;
// nothing downloading, so never extended. `burnLive` says whether this
// tick fed it, and a frozen series is drawn at phase 0.
const burnHist=[];
let burnLive=false;
// The whole queue's declared size in MiB (the header's `mb`), refreshed
// every poll: the burn-down's 100%.
let burnTotal=0;
function isBurnOpen(){ try{ return localStorage.nzbfastBurnOpen==='1'; }catch(_){ return false; } }
function syncBurnToggle(){
  const ql=document.getElementById('qleft');
  if(!ql) return;
  const open=isBurnOpen();
  ql.setAttribute('aria-expanded', open?'true':'false');
  ql.classList.toggle('burn-on', open);
}
function toggleBurnChart(){
  const next=!isBurnOpen();
  try{ localStorage.nzbfastBurnOpen=next?'1':'0'; }catch(_){}
  syncBurnToggle();
  drawBurn(burnLive?chartFrac:0);
  if(typeof applyDenseMasonry==='function') applyDenseMasonry();
}
function drawBurn(frac=0){
  const cv=document.getElementById('burnChart');
  if(!cv) return;
  if(!isBurnOpen() || burnHist.length<3){ cv.parentElement.style.display='none'; return; }
  cv.parentElement.style.display='';
  // WHAT THE HEIGHT MEANS. drawArea scales to the tallest sample in view
  // when nothing tells it otherwise, and a burn-down has a natural scale
  // that is not that: the queue's size, with zero (done) at the floor.
  // Scaled to the window a 213 GiB queue that had shed a few percent drew
  // as a full-height flat block - "full" while it was half way across the
  // section - and nothing marked where the end was. So the top of the
  // chart is the queue's own total (or the biggest the backlog has been
  // in this run, since finished jobs leave the queue and take their
  // share of `mb` with them) and the floor is zero, both ruled and named
  // below: height is the fraction left, and the line reaches the floor
  // exactly when the queue is done.
  const top=Math.max(burnTotal,...burnHist);
  // The scale runs a fifth past the total, so the "all of it" rule sits
  // below the top edge with the captions in the clear strip above it
  // instead of on the trace, which rides that rule while the queue is
  // barely started.
  const m=drawArea(cv, burnHist, css('--acc2'), frac, top*1.2);
  if(!m) return;
  m.ctx.font='9px -apple-system,system-ui,sans-serif'; m.ctx.fillStyle=css('--dim');
  // Baseline of both captions: just above the total's rule.
  const ly=Math.max(9,m.y(top)-2);
  {
    const {ctx,y,w}=m, y0=y(0), yt=y(top);
    ctx.save(); ctx.lineWidth=1;
    // The top of the scale: faint and dashed, it says "this is all of
    // it".
    ctx.strokeStyle=css('--line'); ctx.setLineDash([3,3]);
    ctx.beginPath(); ctx.moveTo(0,yt+0.5); ctx.lineTo(w,yt+0.5); ctx.stroke();
    // The floor: solid, in the label colour. THIS is where the end is.
    ctx.setLineDash([]); ctx.strokeStyle=css('--dim');
    ctx.beginPath(); ctx.moveTo(0,y0+0.5); ctx.lineTo(w,y0+0.5); ctx.stroke();
    ctx.restore();
    ctx.textAlign='left';
    ctx.fillText('0 · '+t('chart.burn.done','done'), 4, y0-3);
    // The total, on the right of the caption's line; skipped when a
    // long locale would run the two together.
    const of=t('chart.burn.of','of {n}',{n:fmtMB(top)});
    const cap=t('chart.left','{n} left',{n:fmtMB(burnHist[burnHist.length-1])});
    if(ctx.measureText(cap).width+ctx.measureText(of).width+16<w){
      ctx.textAlign='right'; ctx.fillText(of, w-4, ly); ctx.textAlign='left';
    }
  }
  // burnHist samples are MiB, the unit `mbleft` arrives in, and fmtMB is
  // the one thing that turns those into a size a human reads. The caption
  // used to divide them by 1000 and call the result GB, which is neither
  // base: 1024 MiB of queue read "1.0 GB left" beside a queue row calling
  // the same bytes 1.00 GiB. Keeping the unit out of the string and
  // letting the formatter supply it is the standing rule for every
  // stat-bearing caption here.
  m.ctx.fillText(t('chart.left','{n} left',{n:fmtMB(burnHist[burnHist.length-1])}), 4, ly);
}

// Verify-health timeline: bad PAR2 blocks per download over recent
// history, right-anchored fixed-step (newest at the right edge). Clean
// downloads are low green ticks; damage rises in warn/bad color.
const VH_SLOTS=40;
let vhLast=null;
function drawVerifyHealth(slots){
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

