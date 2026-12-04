// In-UI log viewer (stdout/stderr ring captured daemon-side).
// Every line's [tag] prefix is its tracing target, and these targets are
// the indexer's lanes: the view select keys off membership in this set.
// A tag missing from the list lands in the "app" view, which is the safe
// side for HIDING a download line but the unsafe side for the export:
// "app, without the indexer" is a promise, and exportLog() hands the
// filtered lines to whoever asked for them. `scan` and `probe7z` were
// missing and leaked provider hostnames, group names and release names
// into a log a user had asked to have the indexer removed from.
// Tags that both sides emit (oracle, watch, smart, nzbimport, cats)
// stay out on purpose. tests/log_lanes.rs walks the indexer sources for
// `target: "..."` and fails if a new lane is missing from here.
const LOG_INDEX_TAGS=new Set(['index','indexer','scan','probe7z','spots','predb','claims','identity','confirm','scoreboard','wall','enrich','groups','gapfill','tip','pesto']);
let logLines=[], logCapturing=true;
function logFiltered(){
  const v=(document.getElementById('logView')||{}).value||'all';
  if(v==='all') return logLines;
  return logLines.filter(l=>{
    // First bracketed token = the tag (the prefix precedes any brackets
    // in the message). Untagged lines (panic backtrace continuations)
    // belong to the app view.
    const m=/\[([a-z0-9_]+)\]/.exec(l);
    const ix=!!(m&&LOG_INDEX_TAGS.has(m[1]));
    return v==='indexer' ? ix : !ix;
  });
}
function renderLog(jump){
  const o=document.getElementById('logOut');
  const ls=logFiltered();
  if(!ls.length){
    o.textContent=!logCapturing
      ? t('log.unavailable','log capture is not available on this platform')
      : logLines.length ? t('log.viewempty','nothing in this view')
      : t('log.empty','nothing logged yet');
  } else {
    const atEnd=o.scrollTop+o.clientHeight>=o.scrollHeight-20;
    o.textContent=ls.join('\n');
    if(atEnd||jump) o.scrollTop=o.scrollHeight;
  }
}
async function refreshLog(btn){
  const j=await api('log','&value=400');
  logLines=j.lines||[]; logCapturing=j.capturing!==false;
  renderLog(!!btn);
  document.getElementById('logBox').open=true;
}
// Export what the view SHOWS. The point of the filter is that a user can
// hand us a log with the lanes they'd rather keep private already
// removed, so the file must match the pane exactly - filter the same
// array through the same predicate, never re-fetch between pane and file.
async function exportLog(){
  if(!logLines.length) await refreshLog();
  const ls=logFiltered();
  if(!ls.length){ renderLog(); return; }
  const v=(document.getElementById('logView')||{}).value||'all';
  const stamp=new Date().toISOString().slice(0,19).replace(/[T:]/g,'-');
  const url=URL.createObjectURL(new Blob([ls.join('\n')+'\n'],{type:'text/plain'}));
  const a=document.createElement('a');
  a.href=url; a.download=`nzbfast-log-${v}-${stamp}.txt`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}

// M18b data usage: per-provider GB over today / 7 / 30 days.
function fmtGB(b){ return b>=1e12 ? num(b/1e12,2)+' '+unit('TB') : b>=1e9 ? num(b/1e9,2)+' '+unit('GB') : num(b/1e6,1)+' '+unit('MB'); }
// Sizes on Usage & System read to three figures: 172 GB, 1.36 TB. Two
// decimals on a figure in the hundreds was precision nobody reads.
function fmtUse(b){
  const sig=v=>num(v, v>=100?0:v>=10?1:2);
  return b>=1e12 ? sig(b/1e12)+' '+unit('TB') : b>=1e9 ? sig(b/1e9)+' '+unit('GB') : sig(b/1e6)+' '+unit('MB');
}
// Per provider (by provName), what the usage ledger says it delivered:
// t = today, w = 7 days, m = 30 days. Filled by refreshUsage and read by
// the provider rows, which are drawn on every tick.
const usageByProv={};
// A provider's colour is its live row's swatch, so the usage bars and
// the rows agree; a host with no live row falls back to its rank.
function provColor(host, i){
  const n=provName(host);
  const k=(typeof rowOrder!=='undefined'?rowOrder:[]).findIndex(r=>provName(rowHost(r))===n);
  return PC[(k>=0?k:i)%PC.length];
}
// The right-hand cell of a provider row: what it delivered in the last
// 30 days, from the ledger. The session figure the row used to carry
// moves to the tooltip, and stands in until the first usage poll lands.
function provUsageCell(host, session){
  const u=usageByProv[provName(host)];
  const sessTitle=t('prov.session.title','Data this provider has delivered since nzbfast started');
  if(!u || !u.m){
    return session!=null
      ? `<span class="gb" title="${escA(sessTitle)}">${esc(fmtUse(session))} <small>${esc(t('prov.session','session'))}</small></span>`
      : '<span></span>';
  }
  const tip=session!=null?` title="${escA(sessTitle+': '+fmtUse(session))}"`:'';
  return `<span class="gb"${tip}>${esc(fmtUse(u.m))} <small>${esc(t('usage.30d','30 days'))}</small></span>`;
}
// What is LEFT of each prepaid block, under the day columns.
//
// The BAND is the daemon's (`BlockStanding::band_word`) and the 85% mark
// is nowhere in this file: one reading of one question, which is the
// discipline the block-account design's F1 exists to enforce. Rows are
// reported for a DISABLED server too - its ledger is still true, and
// saying nothing about a server somebody switched off mid-block is how
// the balance goes missing at the moment it is asked for - but a
// disabled server is downloading nothing, so it says so.
function renderBlocks(blocks){
  const el=document.getElementById('usageBlocks');
  if(!el) return;
  const rows=(blocks||[]).filter(b=>b && b.block_bytes>0);
  el.style.display=rows.length?'':'none';
  if(!rows.length){ setHtml(el,''); return; }
  setHtml(el, `<div class="pqtitle">${esc(t('usage.blocks','Prepaid blocks'))}</div>`+
    rows.map(b=>{
      const spent=b.band==='spent', cls=spent?'bad':b.band==='low'?'warn':'dim';
      const used=t('set.srv.blockused','block {used} of {total} GB used',
        {used:num((b.block_used||0)/1e9,1),total:(b.block_bytes/1e9).toFixed(0)});
      const tail=spent?t('set.srv.exhausted','EXHAUSTED, not in the pool')
                      :t('set.srv.blockleft','{left} GB left',{left:num((b.block_left||0)/1e9,1)});
      return `<div style="font-size:var(--fs-sm);margin-top:2px">${esc(b.host)} <span class="${cls}">· ${esc(used)} - ${esc(tail)}</span>`+
        (b.enabled===false?` <span class="warn">· ${esc(t('set.srv.disabled','disabled'))}</span>`:'')+`</div>`;
    }).join(''));
}
// Provider quality over the rolling window the daemon keeps (30 days
// today; the payload carries the number, so this never spells it).
//
// The FIGURES are unconditional and the SENTENCES are not: every advice
// line arrives from the daemon already gated on how much evidence sits
// behind it (`provquality::ADVICE_MIN_TRIED` and the thresholds beside
// it), and this function renders what it is sent rather than deciding
// again here. Two readings of one threshold is the shape the block
// account design's F1 exists to refuse, and it would be worse here -
// the page cannot see the article counts the gate is about.
//
// A miss rate is NOT a league table and the copy must never invite one:
// a provider the pool asks last is asked only for what the one in front
// of it did not have, so its rate is partly something we did to it. The
// per-age split is the reading that survives that, which is why it is
// the row and the overall figure is the lead-in.
// The seven post-age buckets, by the daemon's own key.
//
// The daemon sends `label` too and this deliberately does not use it:
// `nzbkit::oracle::bucket_label` is one English string per bucket, and
// the section reads it INSIDE a translated sentence ("at 90-365d old"),
// which is the mixed-language shape the house copy rules refuse. The
// BOUNDARIES stay the daemon's - this is a lookup by key, never a
// second table of day ranges, because a second table is how two
// surfaces come to disagree about what "a month old" means. The
// daemon's label is the fallback for a bucket this map has not learned
// about yet, which is the only thing an eighth bucket could safely do.
//
// The keys are computed (`pq.age.b`+key), so they cannot be scraped
// from here: they are declared in web/i18n/extract.js's dynamic-key
// family block, beside shape.* and unit.*, which is the documented
// route for exactly this shape.
const AGE_EN={'0':'0-1d','1':'1-7d','2':'7-30d','3':'30-90d','4':'90-365d','5':'1-3y','6':'3y+'};
function ageLabel(key, fallback){
  if(key==='?') return t('pq.age.unknown','undated');
  return AGE_EN[key]?t('pq.age.b'+key, AGE_EN[key]):(fallback||key);
}
// The fault the alert line is showing now, so × can remember exactly it.
let lastAlertSig=null;
function dismissSysAlert(){
  if(lastAlertSig) try{ localStorage.sysAlertDismissed=JSON.stringify(lastAlertSig); }catch(_){}
  const el=document.getElementById('sysAlert');
  if(el) el.style.display='none';
}
// Advice notes under the providers that the user has closed, by key,
// each with the state it was closed at.
function noteDismissed(key){
  try{ return (JSON.parse(localStorage.sysNotesDismissed||'{}'))[key]||null; }catch(_){ return null; }
}
function dismissSysNote(btn, key, val){
  try{
    const all=JSON.parse(localStorage.sysNotesDismissed||'{}');
    all[key]=JSON.parse(val);
    localStorage.sysNotesDismissed=JSON.stringify(all);
  }catch(_){}
  const row=btn.closest('.pqadv'); if(row) row.remove();
}
function openQualityDetails(){
  const d=document.getElementById('qualCard');
  if(!d) return;
  d.open=true;
  d.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function renderQuality(q){
  const el=document.getElementById('usageQuality'), more=document.getElementById('qualCard');
  const notes=document.getElementById('qualNotes'), alertEl=document.getElementById('sysAlert');
  if(!el||!more) return;
  const rows=(q&&q.providers)||[], adv=(q&&q.advice)||[];
  const jobs=(q&&q.jobs)||{};
  if(!rows.length && !jobs.total){
    more.style.display='none'; setHtml(el,'');
    if(notes) setHtml(notes,'');
    if(alertEl){ alertEl.style.display='none'; setHtml(alertEl,''); }
    return;
  }
  more.style.display='';
  const pct=v=>v==null?'-':num(v,v<10?2:1)+'%';
  const totTried=rows.reduce((a,p)=>a+(p.tried||0),0);
  const totMissing=rows.reduce((a,p)=>a+(p.missing||0),0);
  const validRates=rows.map(p=>p.miss_pct).filter(v=>v!=null);
  const overallMiss=totTried>0?(100*totMissing/totTried):(validRates.length?validRates.reduce((a,b)=>a+b,0)/validRates.length:null);
  const win=document.getElementById('qualWindow');
  if(win) win.textContent=t('pq.window','· last {n} days',{n:q.days})+(overallMiss!=null?' · '+t('pq.missrate','{pct} of articles missing',{pct:pct(overallMiss)}):'');
  // The age ladder as a strip: each bucket's miss rate is a bar scaled
  // to the worst bucket, so the shape - flat, or climbing with age - is
  // read before any figure is. A bucket with nothing missing is faded
  // and says "0%", not "0.00%": seven of those in a row were the noise
  // that hid the one bucket that mattered.
  const body=rows.map(p=>{
    const seen=(p.age||[]).filter(a=>a.tried>0);
    const worst=Math.max(0,...seen.map(a=>+a.miss_pct||0));
    const ages=seen.length?`<div class="pqages">${seen.map(a=>{
      const v=+a.miss_pct||0, zero=v===0;
      return `<span class="pqage${zero?' z':''}"><span>${esc(ageLabel(a.key,a.label))}</span>`+
        `<span class="v">${zero?'0%':esc(pct(v))}</span><i style="width:${worst>0?Math.round(100*v/worst):0}%"></i></span>`;
    }).join('')}</div>`:'';
    const caps=p.cap_hours?` <span class="warn">· ${esc(tn('pq.caphours',p.cap_hours,
      'connection limit reached in {n} hour','connection limit reached in {n} hours'))}</span>`:'';
    return `<div class="pqprov">${esc(provName(p.host))} <span class="dim">· `+
      `${esc(t('pq.missrate','{pct} of articles missing',{pct:pct(p.miss_pct)}))}`+
      `</span>${caps}${ages||`<div class="dim" style="font-size:var(--fs-xs);margin-top:1px">${esc(t('pq.noage','no post dates recorded'))}</div>`}</div>`;
  }).join('');
  // Every sentence is spelled at its own `t()` / `tn()` call with its
  // English inline, and never through a helper that takes the key as an
  // argument: `web/i18n/extract.js` scrapes the literal, so a key
  // reached through a variable is one no catalogue ever learns about and
  // one that renders English in all 27 locales with every gate green.
  // A refusal is the one sentence here that can describe a fault that is
  // still live, and it is in the window for thirty days after the fix.
  // So it carries its date, and it is coloured as a fault only while it
  // is recent (today or yesterday, UTC - the ledger's own day keys).
  const yest=new Date(Date.now()-86400e3).toISOString().slice(0,10);
  const refusedLine=(a,x)=>{
    const row=rows.find(p=>p.host===a.host)||{}, last=row.refused_last||'';
    const live=last && last>=yest;
    const when=last?` <span class="dim">${esc(t('pq.adv.refused.last','Last refused on {date}.',
      {date:new Date(last+'T12:00:00').toLocaleDateString(LOCALE,{day:'numeric',month:'short'})}))}</span>`:'';
    const open=live?` <a href="#settings/servers" onclick="landOnServer(${jsArg(a.host)});return false">${
      esc(t('prov.refused.open','Open this server’s settings'))}</a>`:'';
    // Dismissed as it stood: a refusal on a later day, or on more
    // downloads, is new and shows again.
    const seen=noteDismissed('ref:'+a.host);
    if(seen && seen.day===last && (a.n||0)<=(seen.n||0)) return '';
    const x2=`<button type="button" class="sa-x" onclick="dismissSysNote(this,${jsArg('ref:'+a.host)},${jsArg(JSON.stringify({day:last,n:a.n||0}))})" aria-label="${escA(t('dur.dismiss','Dismiss'))}" title="${escA(t('dur.dismiss','Dismiss'))}">×</button>`;
    return `<div class="hint pqadv pqnote${live?' bad':''}"><span>${esc(x)}${when}${open}</span>${x2}</div>`;
  };
  const lineFor=a=>{
    const wrap=x=>`<div class="hint pqadv">${esc(x)}</div>`;
    switch(a.code){
      case 'miss_high': return wrap(t('pq.adv.misshigh','{host} did not have {pct} of the articles it was asked for. A provider on a different network is what fills a gap like that.',{host:a.host,pct:pct(a.pct)}));
      case 'miss_old': return wrap(t('pq.adv.missold','{host} is much shorter on older posts: {pct} of what it was asked for at {bucket} old was not there. That is its real retention, whatever the plan says.',{host:a.host,pct:pct(a.pct),bucket:ageLabel(a.bucket,a.bucket_label)}));
      case 'capped': return wrap(tn('pq.adv.capped',a.n,'{host} turned down extra connections for {n} hour in this window. Lower its connection count so nothing is wasted asking, or move to a plan that grants more.','{host} turned down extra connections for {n} hours in this window. Lower its connection count so nothing is wasted asking, or move to a plan that grants more.',{host:a.host}));
      case 'refused': return refusedLine(a, tn('pq.adv.refused',a.n,'{host} refused the account outright on {n} download. Check its username and password in Settings.','{host} refused the account outright on {n} downloads. Check its username and password in Settings.',{host:a.host}));
      case 'one_backbone': return wrap(tn('pq.adv.onebackbone',a.n,'{n} download needed repair or failed while every provider you use was on one network. A post that network has dropped is gone from all of them at once, so a second, unrelated provider is what rescues it.','{n} downloads needed repair or failed while every provider you use was on one network. A post that network has dropped is gone from all of them at once, so a second, unrelated provider is what rescues it.'));
      case 'second_earned': return wrap(tn('pq.adv.secondearned',a.n,'On {n} download one of your providers was missing articles and another, on a different network, had them. That is the second account paying for itself.','On {n} downloads one of your providers was missing articles and another, on a different network, had them. That is the second account paying for itself.'));
      default: return '';
    }
  };
  const done=(jobs.completed||0)+(jobs.rescued||0)+(jobs.repaired||0);
  const head=t('pq.jobs','{done} of {total} downloads finished, {repaired} needed repair, {failed} failed',
    {done, total:jobs.total||0, repaired:jobs.repaired||0, failed:jobs.failed||0});
  const failShare=(jobs.total||0)?(jobs.failed||0)/jobs.total:0;
  // A fault is the one thing on this page that asks for action, so it
  // is said ONCE, above everything, with its fix as the only button:
  // the refused sign-in while it is recent (a refusal stays in the
  // thirty-day window long after the password was fixed, and then it is
  // a dated note under the providers, not an alarm), or a window where
  // a tenth of the downloads failed. The "one backbone" advice is
  // dropped beside a refusal - it blames the network for failures the
  // login caused.
  const ref=adv.find(a=>a.code==='refused');
  const refLast=ref?((rows.find(p=>p.host===ref.host)||{}).refused_last||''):'';
  const refLive=!!ref && (!refLast || refLast>=yest);
  const fault=refLive || failShare>=0.1;
  // Dismissable, but only for the fault as it stood: a refusal on a later
  // day, or one more failed download, is news and brings the line back.
  const sig=refLive?{k:'ref',host:ref.host,day:refLast}:{k:'fail',n:jobs.failed||0};
  let gone=null; try{ gone=JSON.parse(localStorage.sysAlertDismissed||'null'); }catch(_){}
  const dismissed=!!gone && gone.k===sig.k && (sig.k==='ref'
    ? gone.host===sig.host && gone.day===sig.day
    : sig.n<=gone.n);
  lastAlertSig=sig;
  if(alertEl){
    let html='';
    if(dismissed){
      // nothing: the user has seen this one
    } else if(refLive){
      const lead=tn('pq.head.refused',ref.n,'Sign-in refused on {n} download','Sign-in refused on {n} downloads',{host:ref.host});
      html=`<div class="sa-txt"><b>${esc(provName(ref.host))} · ${esc(lead)}</b><span>${esc(head)}</span></div>`+
        `<button class="ghost" onclick="landOnServer(${jsArg(ref.host)})">${esc(t('prov.refused.open','Open this server’s settings'))}</button>`;
    } else if(fault){
      const winTxt=q&&q.days?t('pq.window','· last {n} days',{n:q.days}).replace(/^\s*·\s*/,''):'';
      html=`<div class="sa-txt"><b>${esc(head)}</b>${winTxt?`<span>${esc(winTxt)}</span>`:''}</div>`+
        `<button class="ghost" onclick="openQualityDetails()">${esc(t('pq.inspect','Inspect provider quality'))}</button>`;
    }
    if(html) html+=`<button type="button" class="sa-x" onclick="dismissSysAlert()" aria-label="${escA(t('dur.dismiss','Dismiss'))}" title="${escA(t('dur.dismiss','Dismiss'))}">×</button>`;
    setHtml(alertEl, html);
    alertEl.style.display=fault&&!dismissed?'':'none';
  }
  if(notes) setHtml(notes, adv.filter(a=>!(refLive&&a.code==='refused') && !(ref&&a.code==='one_backbone')).map(lineFor).join(''));
  // The outcome line leads the fold unless the alert already says it.
  setHtml(el, (fault?'':`<div class="pqhead">${esc(head)}</div>`)+body);
}
async function refreshUsage(){
  try{
    const u=await api('usage');
    renderBlocks(u.blocks);
    renderQuality(u.quality);
    const days=u.days||{};
    const today=new Date().toISOString().slice(0,10);
    const cut=n=>{ const d=new Date(Date.now()-n*86400e3); return d.toISOString().slice(0,10); };
    const c7=cut(7), c30=cut(30);
    const per={};
    for(const [day,hosts] of Object.entries(days)){
      // Only date buckets: "lifetime" (whose totals would double the 7/30
      // day columns) and "reliability" (article counters) are not days.
      if(!/^\d/.test(day)) continue;
      for(const [h,b] of Object.entries(hosts)){
        const p=per[h]=per[h]||{t:0,w:0,m:0};
        if(day===today) p.t+=b;
        if(day>=c7) p.w+=b;
        if(day>=c30) p.m+=b;
      }
    }
    const rows=Object.entries(per).sort((a,b)=>b[1].m-a[1].m);
    // Each provider row reads its own 30-day figure from here.
    for(const k of Object.keys(usageByProv)) delete usageByProv[k];
    rows.forEach(([h,p])=>{
      const o=usageByProv[provName(h)]=usageByProv[provName(h)]||{t:0,w:0,m:0};
      o.t+=p.t; o.w+=p.w; o.m+=p.m;
    });
    const top=document.getElementById('usageTop');
    if(!rows.length){ if(top) top.style.display='none'; return; }
    if(top) top.style.display='';
    const sum=k=>rows.reduce((a,[,p])=>a+p[k],0);
    setHtml('usageTotals', [[t('usage.today','Today'),sum('t')],[t('usage.7d','7 days'),sum('w')],[t('usage.30d','30 days'),sum('m')]]
      .map(([k,v])=>`<div class="ut"><span class="k">${esc(k)}</span><span class="v">${v?esc(fmtUse(v)):'-'}</span></div>`).join(''));
    // The ledger alone is reason to show the card: a tick with no server
    // reported leaves it hidden until it has rows to draw from here.
    const pc=document.getElementById('provcard');
    if(pc && pc.style.display==='none') pc.style.display='';
    drawUsageBars(days, rows.map(([h])=>h));
  }catch(e){}
}
// 14-day stacked bars, one color per provider (matches the row swatches).
//
// Its data arrives as arguments rather than off a module-level cache like
// the other charts, so until now NOTHING could redraw it: it is absent
// from the window-resize handler and from the ResizeObserver debounce, and
// was left stretched after any resize at all, not just a grip drag.
// Remembering the last arguments is what makes redrawUsage() possible.
let lastUsageArgs=null;
function redrawUsage(){
  if(lastUsageArgs) drawUsageBars(lastUsageArgs.days, lastUsageArgs.hosts);
}
function drawUsageBars(days, hosts){
  lastUsageArgs={days, hosts};
  const cv=document.getElementById('usageChart');
  const keys=[...Array(14)].map((_,i)=>new Date(Date.now()-(13-i)*86400e3).toISOString().slice(0,10));
  const totals=keys.map(k=>hosts.reduce((a,hn)=>a+((days[k]||{})[hn]||0),0));
  // Fourteen empty bars say nothing the table does not: no chart then.
  if(!totals.some(v=>v>0)){ cv.parentElement.style.display='none'; return; }
  cv.parentElement.style.display='';
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const max=Math.max(...totals,1), bw=w/14;
  // Room permitting, every day gets its date and every bar its amount.
  // Dates on alternate days only made a bar on an unlabelled day look
  // as if it sat between two labels, and with no axis the bars' heights
  // were the only reading of how much - the tallest had no figure at all.
  const roomy=bw>=44, topPad=roomy?13:4;
  ctx.font='8.5px -apple-system,system-ui,sans-serif'; ctx.textAlign='center';
  keys.forEach((k,i)=>{
    let y=h-11;
    hosts.forEach((hn,hi)=>{
      const b=(days[k]||{})[hn]||0; if(!b) return;
      const bh=Math.max(1,(b/max)*(h-11-topPad));
      ctx.fillStyle=provColor(hn,hi);
      ctx.fillRect(i*bw+2, y-bh, Math.max(2,bw-4), bh);
      y-=bh;
    });
    ctx.fillStyle=css('--dim');
    if(roomy && totals[i]>0){
      const v=totals[i];
      ctx.fillText(v>=1e12?num(v/1e12,1)+' '+unit('TB'):v>=1e9?num(v/1e9,v>=100e9?0:1)+' '+unit('GB'):num(v/1e6,0)+' '+unit('MB'), i*bw+bw/2, y-3);
    }
    if(roomy||i%2===1) ctx.fillText(k.slice(5).replace('-','/'), i*bw+bw/2, h-2);
  });
  ctx.textAlign='left';
}
refreshUsage(); setInterval(()=>{ if(!document.hidden) refreshUsage(); }, 60_000);
// N7: the side-pollers above (index stats, watchlist status, usage) all
// skip their ticks while the tab is hidden - a forgotten background tab
// used to keep every one of them running forever. One catch-up brings
// them all current the moment the tab is visible again (the main tick
// has its own identical listener).
addEventListener('visibilitychange', ()=>{
  if(document.hidden) return;
  pollIdxStats(); refreshWatchStatus(); refreshUsage();
});

// Score a measured peak against the configured Line speed. The ladder
// deliberately measures PAST it (a link is often faster than the number
// in settings), so this only reads the result - it never caps it. What
// to DO about a gap is update_tune_hint's job, shown under Line speed;
// this is the reading alone, so the page never says it twice.
// peakMbps is MB/s, lineBps bytes/sec; '' when no Line speed is set.
function lineReading(peakMbps, lineBps){
  if(!lineBps || !(peakMbps>0)) return '';
  const pct=Math.round(100*peakMbps*1e6/lineBps);
  return ' '+t('ladder.line.pct','That is <b>{pct}%</b> of your {line} line.',
    {pct, line:fmtRate(lineBps/1e6)});
}

// ---- live connection ladder ----------------------------------------
// A ladder now takes minutes (climb, re-race, bisect, ceiling check, a
// best-of-three run-off), and the number it prints caps every download.
// Watching it derived is how a user comes to trust it - or spots that it
// measured a bad evening. So: what it is doing now, and the curve as it
// appears.
//
// Phase tokens come from the prober; the sentences belong here.
// Phase tokens come from the prober; the sentences belong here. Written
// as literal t() calls rather than a lookup table because the extractor
// only finds literal call sites - in a table these read as untranslated
// English forever, and this is the most-looked-at new text in the app.
function ladderPhaseText(p,n){
  switch(p){
    case 'recheck': return t('ladder.ph.recheck','Re-racing {n} connections - one slow sample must not end the climb',{n});
    case 'refine':  return t('ladder.ph.refine','Narrowing in - trying {n} connections',{n});
    case 'ceiling': return t('ladder.ph.ceiling','Checking your account ceiling - {n} connections',{n});
    case 'runoff':  return t('ladder.ph.runoff','Run-off - re-timing {n} connections',{n});
    case 'runoff2': return t('ladder.ph.runoff2','Run-off, second pass - {n} connections',{n});
    case 'done':    return t('ladder.ph.done','Finished');
    default:        return t('ladder.ph.climb','Climbing - measuring {n} connections',{n});
  }
}
let ladderPoll=null, ladderState=null, ladderHover=null;
// The `started` stamp of the run that was already finished when this one
// began. Everything the endpoint says while it still reports THAT run is
// the previous ladder's corpse, and must not be mistaken for this one.
let ladderStale=null;
// Poll while a run is in flight. 900 ms: fast enough that a rung landing
// feels immediate, slow enough that a minutes-long run is not thousands
// of requests.
function startLadderLive(){
  stopLadderLive();
  // Forget the last run entirely. Left in place, its curve sat there
  // looking like this run's progress until the real one replaced it.
  ladderState=null; ladderStale=null;
  const ph=document.querySelector('#ladderLive .lphase');
  if(ph) ph.classList.remove('done');
  const pt=document.getElementById('lphaseTxt');
  if(pt) pt.textContent=t('ladder.ph.first','opening the first connections…');
  const pe=document.getElementById('lphaseEl');
  if(pe) pe.textContent='';
  const cv=document.getElementById('ladderChart');
  if(cv){ const c=cv.getContext('2d'); c.clearRect(0,0,cv.width,cv.height); }
  document.getElementById('ladderLive').style.display='';
  const cb=document.getElementById('ladderCancel');
  if(cb){ cb.style.display=''; cb.disabled=false; cb.textContent=t('ladder.cancel','Cancel'); }
  ladderPoll=setInterval(pollLadderLive, 900);
  pollLadderLive();
}
function stopLadderLive(){
  if(ladderPoll){ clearInterval(ladderPoll); ladderPoll=null; }
  const cb=document.getElementById('ladderCancel'); if(cb) cb.style.display='none';
}
// A ladder is minutes of real, billed provider traffic. Changing your
// mind has to be answerable, and the daemon notices at its next rung
// boundary - so this says "stopping…" rather than pretending it is
// instant, which would look broken for the 5-10 s a rung takes.
async function cancelLadder(btn){
  if(btn){ btn.disabled=true; btn.textContent=t('ladder.cancelling','Stopping…'); }
  // reportRefusal rather than a bare await: this handler has no busy()
  // to catch a throw, and the button is ALREADY disabled reading
  // "Stopping…" by the time the call goes out - so a swallowed refusal
  // (a dead daemon, a key the page has lost) leaves a ladder running
  // under a control that says it stopped.
  // ...and its BOOLEAN is what decides whether the panel may say so.
  // Reporting the refusal and then painting "stopping…" anyway leaves
  // exactly the state the paragraph above refuses: a ladder still
  // burning provider traffic under a control that says it stopped. On a
  // refusal put the button back, so the user can try again.
  let ok=false;
  try{ ok=reportRefusal(await api('connladder_cancel')); }catch(e){ ok=false; }
  if(!ok){
    if(btn){ btn.disabled=false; btn.textContent=t('ladder.cancel','Cancel'); }
    return;
  }
  const pt=document.getElementById('lphaseTxt');
  if(pt) pt.textContent=t('ladder.ph.cancelling','stopping after this connection count…');
}
async function pollLadderLive(){
  let j; try{ j=await api('connladder_live'); }catch(e){ return; }
  if(!j||!j.status||j.host===undefined) return;
  // THE bug this poller shipped with: the first poll after pressing Test
  // arrives before the prober has published anything, so the endpoint is
  // still describing the PREVIOUS run - finished, running:false - and the
  // `if(!j.running) stopLadderLive()` at the bottom promptly killed the
  // interval. Nothing polled again for the rest of the ladder, and the
  // panel only moved when the request itself returned minutes later.
  // Reported as "it isn't dynamic, it only updates at the end", which is
  // exactly what it was.
  //
  // It hid on a first-ever run, where there is no previous state to
  // mistake for this one - which is the only way it had been tested.
  //
  // Stamps rather than clocks: `started` is the daemon's epoch seconds
  // and this is a browser, so the two are only comparable to themselves.
  // Waiting for the value to CHANGE needs no shared clock at all.
  if(ladderStale===null && !j.running){ ladderStale=j.started||0; return; }
  if(!j.running && (j.started||0)===ladderStale) return;
  ladderState=j;
  const box=document.getElementById('ladderLive');
  box.style.display='';
  const ph=box.querySelector('.lphase');
  ph.classList.toggle('done', !j.running);
  // Host first: during Test all this panel changes provider under you,
  // and a phase line that does not say whose ladder it is describes the
  // wrong server for a minute at a time.
  document.getElementById('lphaseTxt').textContent=
    (j.host ? j.host+' · ' : '')
    + (j.running ? ladderPhaseText(j.phase, j.at) : ladderPhaseText('done'));
  const el=document.getElementById('lphaseEl');
  const secs=Math.max(0, Math.round(Date.now()/1000 - (j.started||0)));
  // The last rung to land, in numbers. The curve shows the shape, but a
  // shape with no figures on it is not a progress report - and for the
  // first thirty seconds there is barely a shape to read.
  const steps=(j.steps||[]);
  const last=steps.length ? steps[steps.length-1] : null;
  const rate=last ? ' · '+t('ladder.ph.last','{c}c gave {r}',
      {c:last.connections, r:fmtRate(gbpsToMbps(last.gbps))}) : '';
  el.textContent=(secs>0 ? ' · '+fmtEta(secs) : '')+rate;
  drawLadderChart();
  if(!j.running) stopLadderLive();
}
// The curve. One series, so no legend - the phase line above names it
// and the table below is the value view.
//
// x is the RUNG INDEX, not the socket count: rungs are 2,4,8,16,32 and a
// linear axis would crush the whole interesting early half against the
// left edge, while a log axis would ask a user to read one. Evenly
// spaced rungs with their own labels say the same thing and need no
// explaining.
function drawLadderChart(){
  const cv=document.getElementById('ladderChart');
  if(!cv||!ladderState) return;
  const steps=[...(ladderState.steps||[])].sort((a,b)=>a.connections-b.connections);
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  if(!steps.length){
    ctx.fillStyle=css('--dim'); ctx.font='11px -apple-system,system-ui,sans-serif';
    ctx.textAlign='center';
    ctx.fillText(t('ladder.ph.first','opening the first connections…'), w/2, h/2);
    return;
  }
  // padR clears the marker radius plus its ring: at 8 the last rung was
  // sliced by the canvas edge.
  const padL=10, padR=16, padT=14, padB=20;
  const peak=Math.max(...steps.map(s=>s.gbps), 1e-9);
  const n=steps.length;
  // A rung being measured that has not landed yet gets its OWN slot on
  // the axis, so the "next one" marker has somewhere to be. Drawn past
  // the last point it fell off the canvas, which is where it spent this
  // feature's entire first version.
  const pending = !!(ladderState.running && ladderState.at
    && !steps.some(s=>s.connections===ladderState.at));
  const slots = Math.max(1, n - 1 + (pending?1:0));
  const x=i=> (n===1&&!pending) ? w/2 : padL + (w-padL-padR)*(i/slots);
  const y=g=> padT + (h-padT-padB)*(1 - g/peak);
  // Recessive baseline only - no grid. At 150px tall a grid is noise,
  // and the two numbers that matter are drawn directly.
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,h-padB+.5); ctx.lineTo(w,h-padB+.5); ctx.stroke();
  // The curve: 2px, joined, with a soft fill under it for shape.
  const grad=ctx.createLinearGradient(0,padT,0,h-padB);
  grad.addColorStop(0, 'color-mix(in srgb, '+css('--acc')+' 26%, transparent)');
  grad.addColorStop(1, 'color-mix(in srgb, '+css('--acc')+' 2%, transparent)');
  ctx.beginPath();
  steps.forEach((s,i)=>{ const px=x(i), py=y(s.gbps); i?ctx.lineTo(px,py):ctx.moveTo(px,py); });
  ctx.strokeStyle=css('--acc'); ctx.lineWidth=2; ctx.lineJoin='round'; ctx.stroke();
  ctx.lineTo(x(n-1), h-padB); ctx.lineTo(x(0), h-padB); ctx.closePath();
  ctx.fillStyle=grad; ctx.fill();
  // Markers. The peak wears the accent at full strength; everything else
  // is a quiet ring, so the eye lands on the fastest rung without a
  // legend telling it to.
  const peakI=steps.reduce((b,s,i)=>s.gbps>steps[b].gbps?i:b,0);
  // The KNEE is the answer, so it gets the emphasis once there is one -
  // a chart that highlights only the fastest rung shows the evidence and
  // hides the verdict, which is the wrong way round for the one number
  // that caps every download.
  const kneeI = ladderState.asked!=null
    ? steps.findIndex(s=>s.connections===ladderState.asked) : -1;
  steps.forEach((s,i)=>{
    const px=x(i), py=y(s.gbps), top=i===peakI, knee=i===kneeI;
    if(knee){
      ctx.beginPath(); ctx.moveTo(px, py-9); ctx.lineTo(px, h-padB);
      ctx.strokeStyle=css('--acc2'); ctx.lineWidth=1; ctx.setLineDash([3,3]);
      ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.beginPath(); ctx.arc(px,py, knee?6:(top?5:4), 0, 7);
    ctx.fillStyle= knee?css('--acc2'):(top?css('--acc'):css('--surface'));
    ctx.fill();
    ctx.lineWidth=2; ctx.strokeStyle= knee?css('--acc2'):css('--acc'); ctx.stroke();
  });
  if(kneeI>=0){
    ctx.font='10px -apple-system,system-ui,sans-serif';
    ctx.fillStyle=css('--acc2'); ctx.textAlign= kneeI>steps.length/2?'right':'left';
    // Above the marker normally, BELOW it when the marker is near the
    // top - which is the common case, since the knee is usually at or
    // near the peak, and there the label was drawn at y≈5 with half of
    // it off the canvas.
    const ky=y(steps[kneeI].gbps);
    ctx.fillText(t('ladder.ch.use','use {n}',{n:ladderState.recommended!=null?ladderState.recommended:steps[kneeI].connections}),
      kneeI>steps.length/2 ? x(kneeI)-9 : x(kneeI)+9, ky-9 < 10 ? ky+13 : ky-9);
  }
  // The rung being measured right now: a hollow ring waiting to be
  // filled, so "working on it" is visible in the data rather than only
  // in the sentence above.
  if(pending){
    const px=x(n);
    ctx.beginPath(); ctx.arc(px, h-padB-7, 5, 0, 7);
    ctx.strokeStyle=css('--acc2'); ctx.lineWidth=2; ctx.setLineDash([2,2]); ctx.stroke();
    ctx.setLineDash([]);
    // Label it, so the empty slot reads as "this one next" rather than
    // as a rung that measured zero.
    ctx.font='10px -apple-system,system-ui,sans-serif';
    ctx.fillStyle=css('--acc2'); ctx.textAlign='center';
    ctx.fillText(String(ladderState.at), px, h-6);
  }
  // Axis: the rung labels, thinned so they never collide, plus the peak
  // rate. Values in ink, never in the series colour.
  ctx.font='10px -apple-system,system-ui,sans-serif';
  ctx.fillStyle=css('--dim'); ctx.textAlign='center';
  const every=Math.max(1, Math.ceil(n/6));
  steps.forEach((s,i)=>{ if(i%every===0||i===n-1) ctx.fillText(String(s.connections), x(i), h-6); });
  ctx.textAlign='left';
  ctx.fillText(fmtRate(gbpsToMbps(peak)), 2, 10);
}
// Hover: exact figures for one rung, which the shape deliberately does
// not try to carry.
function ladderChartHover(ev){
  const cv=document.getElementById('ladderChart'), tip=document.getElementById('ladderTip');
  if(!cv||!ladderState||!tip) return;
  const steps=[...(ladderState.steps||[])].sort((a,b)=>a.connections-b.connections);
  if(!steps.length){ tip.hidden=true; return; }
  const r=cv.getBoundingClientRect(), padL=8, padR=8, n=steps.length;
  const rel=ev.clientX-r.left;
  const i = n===1 ? 0 : Math.round(((rel-padL)/(r.width-padL-padR))*(n-1));
  const s=steps[Math.max(0,Math.min(n-1,i))];
  if(!s){ tip.hidden=true; return; }
  const gr = s.granted&&s.granted<s.connections
    ? ' · '+t('ladder.granted','({n} granted)',{n:s.granted}) : '';
  tip.textContent=`${s.connections}c · ${fmtRate(gbpsToMbps(s.gbps))}${gr}`;
  tip.hidden=false;
  const px = n===1 ? r.width/2 : padL+(r.width-padL-padR)*((Math.max(0,Math.min(n-1,i)))/(n-1));
  tip.style.left=px+'px';
  tip.style.top=(14 + (150-34)*(1-s.gbps/Math.max(...steps.map(v=>v.gbps),1e-9)))+'px';
}

// M18 connection tuning: ladder one server through rising socket counts.
async function runLadder(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  const lsel=document.getElementById('ladderSrv');
  // B181: the result is applied to this server by what it IS, so a
  // reorder or delete between the test and the apply cannot land the
  // recommendation on whichever server moved into this slot.
  const lopt=lsel.options[lsel.selectedIndex];
  const shown=srvList[+(lsel.value||0)]||{};
  const bkey=(lopt&&lopt.dataset.key)||srvKey(shown), bhost=(lopt&&lopt.textContent)||shown.host;
  // N-API-03: and the test itself runs on the server the <select> names,
  // resolved against a fresh read - a stale index ran it (and spent a
  // paid block's bytes) on whichever server had moved into that slot.
  const now=await srvNowRecord(bkey,+(lsel.value||0)); if(now.i<0) return;
  const idx=now.i;
  // A block account pays per byte, and this test downloads real
  // articles on purpose. The auto prober never touches such a server;
  // the manual button stays available because it is the user choosing
  // to spend - but it has to say so before it does. Judged on the
  // server's CURRENT record, the one the test will actually dial.
  const bs=now.s||{};
  if((bs.block_account||bs.block_bytes) &&
     !confirm(t('ladder.blockconfirm','{host} is an account you paid for up front, so this test will spend data you bought. The test downloads real articles for up to a few minutes. Run it anyway?',{host:bs.host||''}))) return;
  const fixed=parseInt(document.getElementById('ladderN').value)||0;
  const o=document.getElementById('ladderOut'), tbl=document.getElementById('ladderTbl');
  o.textContent=fixed?t('ladder.fixed','Testing exactly {n} connections…',{n:fixed}):t('ladder.running','Downloading test articles at each connection count…');
  // Watch it happen rather than staring at a button. The request below
  // does not resolve for minutes; the poller fills the panel meanwhile.
  if(!fixed) startLadderLive();
  const j=await api('connladder',`&value=${idx}`+(fixed?`&value2=${fixed}`:''));
  stopLadderLive();
  // Same refusal the carry probe draws, and for the same reason: this
  // test opens its own connections against a job the runner is already
  // holding open, so the daemon refuses rather than starving it.
  if(j.downloading){ o.innerHTML=`<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`; return; }
  // A fresh install has nothing representative to measure with, and a
  // wrong ladder is worse than none - say what to do, not just "error".
  if(j.no_real_articles){ o.innerHTML=`<span class="bad">${esc(t('ladder.noarticles','Nothing has been downloaded on this install yet, so there are no real articles to measure this server with. Complete a download first, then test again.'))}</span>`; return; }
  if(j.error){ o.innerHTML=`<span class="bad">${esc(tErr(j.error))}</span>`; return; }
  if(srvHostDiffers(j.host,bhost)){ o.innerHTML=`<span class="bad">${esc(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'))}</span>`; return; }
  // Cancelled: say what was measured and that nothing was applied. A
  // truncated climb has no knee in it, so printing a recommendation
  // here would be inventing one from wherever the user lost patience.
  if(j.cancelled){
    o.innerHTML=esc(t('ladder.cancelled','Test stopped. {n} connection counts were measured; nothing was applied.',
      {n:(j.steps||[]).length}));
    if(!fixed){ ladderState={steps:j.steps||[], running:false, phase:'done', at:0, started:0};
      document.querySelector('#ladderLive .lphase').classList.add('done');
      document.getElementById('lphaseTxt').textContent=t('ladder.ph.cancelled','Stopped');
      document.getElementById('lphaseEl').textContent='';
      drawLadderChart(); }
    return;
  }
  // One last poll's worth of truth, so the curve on screen is the curve
  // the verdict was read off - not the second-to-last frame.
  if(!fixed){ ladderState={steps:j.steps||[], running:false, phase:'done', at:0, started:0,
      asked:j.asked, recommended:j.recommended};
    document.getElementById('ladderLive').style.display='';
    document.querySelector('#ladderLive .lphase').classList.add('done');
    document.getElementById('lphaseTxt').textContent=ladderPhaseText('done');
    document.getElementById('lphaseEl').textContent='';
    drawLadderChart(); }
  const peak=j.peak_gbps||0, steps=j.steps||[];
  tbl.style.display='';
  tbl.querySelector('tbody').innerHTML=steps.map(s=>{
    // Star the rung the knee was read OFF (`asked`): once the knee is
    // clamped to the sockets the provider granted, the recommended
    // number matches no rung in the table at all.
    const rec=s.connections===(j.asked!=null?j.asked:j.recommended);
    const gr=s.granted&&s.granted<s.connections?` <span class="dim">${t('ladder.granted','({n} granted)',{n:s.granted})}</span>`:'';
    return `<tr${rec?' style="font-weight:600"':''}><td>${tn('ladder.conns',s.connections,'{n} connection','{n} connections')}${gr}${rec?' ★':''}</td>
      <td class="mono">${fmtRate(gbpsToMbps(s.gbps))}</td>
      <td><div class="bar u-mw-220px"><i style="width:${peak>0?Math.round(100*s.gbps/peak):0}%"></i></div></td></tr>`;
  }).join('');
  const last=steps[steps.length-1], prev=steps[steps.length-2];
  let extra='';
  if(last&&last.granted&&last.granted+2<last.connections)
    extra=' '+t('ladder.ceiling',"The provider only allowed about {n} connections - that is the account's real limit.",{n:last.granted});
  else if(last&&prev&&last.gbps>prev.gbps*1.12)
    extra=' '+t('ladder.gaining','Still gaining at the top step: the best number may be higher (your line was probably the limit today).');
  // A jagged run measured the SAME line at wildly different rates, so no
  // single rung on it means much. Say so rather than dressing one of the
  // samples up as a verdict - and it caps nothing until a re-probe on
  // the short clock agrees.
  const verdict=j.jagged
    ? t('ladder.verdictnoisy','<b>{host}</b>: these readings disagree with each other - the rate fell well below the best step and then came back. Best guess is ~<b>{n}</b> connections, but nothing has been applied. Re-run this when nothing else is using the line.',{host:esc(j.host),n:j.recommended})
    : t('ladder.verdict','<b>{host}</b>: use ~<b>{n}</b> connections; beyond that this provider/line stopped gaining.',{host:esc(j.host),n:j.recommended});
  o.innerHTML=verdict+
    (j.account_limit?` <span class="dim">${t('ladder.configured','Configured limit {n}.',{n:j.account_limit})}</span>`:'')+esc(extra)+
    lineReading(gbpsToMbps(peak), j.line_speed)+
    ` <button class="ghost mini" onclick="applyConns(${jsArg(bkey)},${j.recommended},this,${+idx})">${t('ladder.apply','Apply {n} to this server',{n:j.recommended})}</button>`;
}); }
// Remember a benchmark result: write the knee into the server's own
// connection setting (per-server, overrides the global for this host -
// the global Connections still caps per download).
//
// B181: `key` is srvKey() of the server that was measured, resolved to
// its index in the list as it is NOW. The index the test ran at is
// stale the moment anything reorders or deletes a server - "Sort
// servers fastest-first" just below is one such thing - and writing it
// saved one provider's limit onto another.
async function applyConns(key,n,btn,hint){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const c=((await api('get_config')).config||{}).nzbfast||{};
  const idx=srvIndexOf(c.servers||[], key, hint);
  const s=(c.servers||[])[idx];
  if(!s){ toast(t('toast.nosrv','Server not found.')+' '+t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'), true); return; }
  const j=await apiPost('server_save',{index:+idx, server:{host:s.host,port:s.port,tls:s.tls,
    username:s.username,password:'',connections:n,level:s.level,group:s.group,
    retention_days:s.retention_days,block_bytes:s.block_bytes||0}});
  if(j.status) toast(t('toast.connsSaved','Saved. {host} now allows up to {n} connections.',{host:s.host,n}));
  else toast(tErr(j.error)||t('toast.savefail','Save failed.'), true);
}); }
async function sortServersBySpeed(btn){ await busy(btn,t('busy.sorting','Sorting…'), async()=>{
  const all=window._ladderAll||[];
  if(all.length<2){ toast(t('toast.testfirst','Run Test all first.'), true); return; }
  // B181: map each tested server to where it sits NOW. The indexes the
  // test ran at go stale with the first reorder, so a second click sent
  // the old permutation against the new order and scrambled it.
  const cfg=await api('get_config');
  const cur=((cfg&&cfg.config||{}).nzbfast||{}).servers;
  if(!cur){ toast(tErr(cfg&&cfg.error)||t('toast.reorderfail','Reorder failed.'), true); return; }
  const order=[...all].sort((a,b)=>b.peak-a.peak).map(r=>srvIndexOf(cur, r.key, r.idx));
  if(order.length!==cur.length||order.some(i=>i<0)||new Set(order).size!==order.length){
    toast(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'), true); return;
  }
  const j=await apiPost('server_reorder',{order});
  if(j.status){ toast(t('toast.reordered','Servers reordered fastest-first.')); fillLadderServers(); loadSettings(); }
  else toast(tErr(j.error)||t('toast.reorderfail','Reorder failed.'), true);
}); }
// Test all: ladder every provider (progressive rows), then burst the
// whole pool together at the current Connections setting.
async function runLadderAll(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  // B182: the list as it is now, not as the <select> was filled at page
  // load - after an add or delete those labels named the wrong servers
  // and a new one was never tested.
  const cfg0=await api('get_config');
  const cur0=((cfg0&&cfg0.config||{}).nzbfast||{}).servers;
  if(!cur0){ toast(tErr(cfg0&&cfg0.error)||t('err.failed','failed'), true); return; }
  const hosts=cur0.map(s=>s.host), keys=cur0.map(srvKey);
  if(!hosts.length){ toast(t('toast.nosrvs','No servers configured.'), true); return; }
  // Same warning the single Test gives: paid bytes are paid bytes.
  const flagged=cur0.filter(s=>s.block_account||s.block_bytes).map(s=>s.host);
  if(flagged.length &&
     !confirm(t('ladder.blockconfirm.all','{hosts}: you paid for these up front, so testing them will spend data you bought. The tests download real articles for up to a few minutes per server. Run them anyway?',{hosts:flagged.join(', ')}))) return;
  const o=document.getElementById('ladderOut'), tbl=document.getElementById('ladderTbl');
  const ALL=t('ladder.all','ALL TOGETHER'), WAIT=t('ladder.waiting','waiting…');
  tbl.style.display='';
  tbl.querySelector('tbody').innerHTML=
    `<tr><th class="u-ta-start">${t('usage.provider','Provider')}</th><th class="u-ta-start">${t('ladder.best','Best conns')}</th><th class="u-ta-start">${t('chart.peak.cap','Peak')}</th><th></th></tr>`+
    hosts.map((h,i)=>`<tr id="lad${i}"><td>${esc(h)}</td><td class="dim" colspan="3">${WAIT}</td></tr>`).join('')+
    `<tr class="u-fw-600" id="ladPool"><td>${ALL}</td><td class="dim" colspan="3">${WAIT}</td></tr>`;
  let peakBest=0, peakHost='';
  window._ladderAll=[];
  for(let i=0;i<hosts.length;i++){
    o.textContent=t('ladder.progress','Testing {i}/{n}: {host}…',{i:i+1,n:hosts.length,host:hosts[i]});
    // Test all watches too. Wiring only the single Test left the button
    // that takes LONGEST - one full ladder per provider - as the one
    // showing least, which is exactly backwards and is what a user with
    // six providers actually presses.
    startLadderLive();
    const j=await api('connladder',`&value=${i}`);
    stopLadderLive();
    // Every remaining provider will be refused for the same reason, so
    // continuing the sweep would spend the rest of it on a loop that
    // cannot succeed - abort here rather than printing this sentence
    // into every row that follows. Rows already filled stay as they are.
    if(j.downloading){ o.innerHTML=`<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`; return; }
    const row=document.getElementById('lad'+i);
    if(j.error){ row.innerHTML=`<td>${esc(hosts[i])}</td><td class="bad" colspan="3">${esc(j.no_real_articles?t('ladder.noarticles.short','no downloaded articles to measure with yet'):tErr(j.error))}</td>`; window._ladderAll.push({idx:i,key:keys[i],peak:0}); continue; }
    // The test runs by index, so a list changed mid-sweep would measure
    // a different server under this row's name: stop rather than file it.
    if(srvHostDiffers(j.host,hosts[i])){ o.innerHTML=`<span class="bad">${esc(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'))}</span>`; window._ladderAll=[]; return; }
    const peak=j.peak_gbps*1000/8;
    window._ladderAll.push({idx:i,key:keys[i],peak});
    if(peak>peakBest){ peakBest=peak; peakHost=hosts[i]; }
    row.innerHTML=`<td>${esc(hosts[i])}</td><td class="mono">${j.recommended}
        <button class="ghost mini" onclick="applyConns(${jsArg(keys[i])},${j.recommended},this,${i})" title="${escA(t('ladder.applyone.title',"Save this as {host}'s connection limit",{host:hosts[i]}))}">${t('ladder.applyone','apply')}</button></td>
      <td class="mono">${fmtRate(peak)}</td>
      <td><div class="bar u-mw-180px"><i style="width:0%"></i></div></td>`;
  }
  // Scale the bars against the best single server.
  hosts.forEach((h,i)=>{
    const row=document.getElementById('lad'+i);
    const mbps=(window._ladderAll.find(e=>e.idx===i)||{}).peak||0;
    const bar=row.querySelector('.bar i'); if(bar&&peakBest>0) bar.style.width=Math.round(100*mbps/peakBest)+'%';
  });
  o.textContent=t('ladder.pooling','Now bursting ALL providers together (8 s)…');
  const p=await api('pooltest');
  const poolRow=document.getElementById('ladPool');
  if(p.error){ poolRow.innerHTML=`<td>${ALL}</td><td class="bad" colspan="3">${esc(tErr(p.error))}</td>`; }
  else{
    const agg=p.gbps*1000/8;
    poolRow.innerHTML=`<td>${ALL}</td><td class="mono">${p.connections_per_server}/${t('ladder.persrv','server')}</td>
      <td class="mono">${fmtRate(agg)}</td>
      <td class="dim">${(p.servers||[]).filter(s=>s.share_pct>=5).map(s=>`${esc(s.host.replace(/^(news|reader)\./,''))} ${s.share_pct}%`).join(' · ')}</td>`;
    // Both legacy strings END on a guess about the line ("your line is
    // the limit" / "already saturates this line") inferred from
    // pool-vs-single alone. With a Line speed set we can measure that
    // instead, so drop the guess and state the reading.
    const wins=agg>peakBest*1.15, lr=lineReading(agg, p.line_speed);
    o.innerHTML=t('ladder.poolverdict','<b>All together: {agg}</b> vs best single ({host}) {peak} -',{agg:fmtRate(agg),host:esc(peakHost),peak:fmtRate(peakBest)})+' '+
      (lr?(wins?t('ladder.poolwins.plain','the pool beats any single provider.')
              :t('ladder.poolflat.plain','barely above the best single provider.'))
         :(wins?t('ladder.poolwins','the pool beats any single provider; your line is the limit.')
              :t('ladder.poolflat','barely above the best single provider: one fast provider already fills this line.')))+lr+
      ` <button class="ghost mini" onclick="sortServersBySpeed(this)" title="${escA(t('ladder.sort.title','Persist a fastest-first server order from these results'))}">${t('ladder.sort','Sort servers fastest-first')}</button>`;
  }
}); }

// B181-B183: a server's identity, for the paths that act on a server
// some time after a list was drawn. Its index is only where it sat then.
// Host, port and account together, because two accounts on one host are
// two servers (TODO 208's same-host rule).
function srvKey(s){ return s?[String(s.host||'').toLowerCase(),+s.port||0,String(s.username||'')].join('|'):''; }
// The index `key` names in `list` now, or -1 when it is gone. Two
// entries can share a key (the daemon does not refuse a duplicate
// host+port+account), and those are the same server to every question
// this asks - so `hint`, the index the caller drew the row at, wins when
// it is one of them. Without it a duplicate pair refused Remove on both
// rows forever, and could not be cleaned up from this page. A key that
// names several servers and none at the hint is still -1.
function srvIndexOf(list,key,hint){
  const hits=[]; (list||[]).forEach((s,i)=>{ if(key&&srvKey(s)===key) hits.push(i); });
  if(hits.length===1) return hits[0];
  return hits.includes(+hint)?+hint:-1;
}
// A daemon answer naming a different host from the one this page meant.
// Silent when the answer names none, so an older daemon keeps working.
function srvHostDiffers(got,want){ return !!got&&String(got).toLowerCase()!==String(want||'').toLowerCase(); }
// Populate the tuning server list from a server list. B182: it is
// refilled every time the page learns the servers (noteServerConfig), not
// once at load, so an add, delete or reorder is reflected without a
// reload; the selection follows its server, not its slot.
function paintLadderServers(list){
  const sel=document.getElementById('ladderSrv'); if(!sel) return;
  const o=sel.options[sel.selectedIndex], was=o?o.dataset.key:'';
  sel.innerHTML=(list||[]).map((s,i)=>`<option value="${i}" data-key="${escA(srvKey(s))}">${esc(s.host)}</option>`).join('');
  const k=[...sel.options].findIndex(x=>x.dataset.key===was);
  if(k>=0) sel.selectedIndex=k;
}
async function fillLadderServers(){
  try{
    const cfg=await api('get_config');
    // AIU-25: a failed read is not "no servers" - keep what is listed.
    if(!cfg || cfg.status===false || !cfg.config) return;
    paintLadderServers((cfg.config.nzbfast||{}).servers||[]);
  }catch(e){}
}
fillLadderServers();

// One-shot diagnostics (M15 sysbench + server-diversity detector).
async function runBench(btn){ await busy(btn,t('busy.running','Running…'), async()=>{
  const o=document.getElementById('benchOut'), tbl=document.getElementById('benchTbl');
  o.dataset.ran='1'; o.style.display='';
  o.textContent=t('bench.running','Running… measuring network (~8 s), then CPU and disk.');
  const j=await api('sysbench');
  if(j.error){ o.innerHTML=`<span class="bad">${esc(tErr(j.error))}</span>`; return; }
  const g=x=>fmtRate(gbpsToMbps(x));
  // The verdict leads: one big number (what the machine can sustain),
  // then a bar per subsystem - the SHORTEST bar is the limit and gets
  // the highlight; the others state their headroom multiple.
  const rows=[[t('bench.network','Network'),'network',j.network_gbps],
              [t('bench.compute','Compute (verify)'),'compute',j.compute_gbps],
              [t('bench.disk','Disk write'),'disk',j.disk_gbps]];
  // Issue #12: say what the network figure IS. It is a download from one
  // Usenet provider over that provider's connections, not a line-speed
  // test - and it was being read as one and compared against SABnzbd's,
  // which pulls from a CDN over HTTP.
  const netNote=j.network_host
    ? `<div class="dim u-fs-sm_m-2px-0-6px">${
        esc(t('bench.net.note','Network is a real Usenet download from {host} over {n} connections - not a line-speed test. Your ISP speed test measures a different thing.',
              {host:j.network_host,n:j.network_conns}))}</div>`
    : '';
  // §210 (b): WHICH network is short. The daemon names the machine's
  // own link when the figure ran into it, and only then - the row's
  // advice is to add connections or a provider, which cannot move a
  // number the LAN is holding down. Composed there (it carries the
  // link's own rates), like the advice line beside it.
  const linkNote=j.network_link
    ? `<div class="dim u-fs-sm_m-2px-0-6px">${esc(j.network_link)}</div>`
    : '';
  const mx=Math.max(...rows.map(r=>r[2]),0.01);
  o.innerHTML=`
    <div style="font-size:var(--fs-xl);font-weight:700;line-height:1.2">${g(j.expected_gbps)}
      <span class="dim" style="font-size:var(--fs-md);font-weight:400">${t('bench.expected','expected max download, limited by')} <span class="warn">${esc(t('bench.bn.'+j.bottleneck,j.bottleneck))}</span></span></div>
    <div style="margin:8px 0 8px">${rows.map(([k,key,v])=>{
      const lim=key===j.bottleneck;
      const w=Math.max(100*v/mx,2.5);
      return `<div style="display:grid;grid-template-columns:118px 1fr 168px;gap:8px;align-items:center;margin:4px 0">
        <span class="${lim?'warn':'dim'}"${lim?' style="font-weight:600"':''}>${k}</span>
        <span class="bar"><i style="width:${w}%;background:var(--${lim?'warn':'ok'})"></i></span>
        <span class="mono ${lim?'warn':'dim'}">${g(v)}${lim
          ?' ⟵ '+t('bench.yourlimit','your limit')
          :' · ×'+num(v/(j.expected_gbps||1),(v/(j.expected_gbps||1))>=10?0:1)+' '+t('bench.headroom','headroom')}</span></div>`;
    }).join('')}</div>
    ${netNote}${linkNote}
    <span class="dim">${esc(tErr(j.advice))}</span>`;
  tbl.style.display='none';
  loadBenchHist();
}); }
// Benchmark history + schedule (mode=bench_history): scheduled runs land
// here too, so the card shows a trend without anyone clicking Run.
async function loadBenchHist(){
  try{
    const j=await api('bench_history');
    const sel=document.getElementById('benchSched');
    if(sel && document.activeElement!==sel) sel.value=String(j.interval||0);
    const h=(j.history||[]).slice(-10).reverse();
    const el=document.getElementById('benchHist');
    // With past runs the section shows them and drops the how-it-works
    // blurb; before the first run the blurb is all there is to say.
    const blurb=document.getElementById('benchOut');
    if(blurb && !blurb.dataset.ran) blurb.style.display=h.length?'none':'';
    if(!h.length){ el.innerHTML=''; return; }
    const whenFmt=new Intl.DateTimeFormat(LOCALE,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    const whenOf=e=>whenFmt.format(new Date((e.ts||0)*1000));
    // The latest run is the answer and gets one line. The schedule is the
    // select beside Run, so it is not spelled out again here. Skipped
    // right after a manual run, whose fuller verdict is already above.
    const last=h[0];
    const lastLine=blurb&&blurb.dataset.ran?'':`<div class="benchlast">${last.error
      ? `<span class="bad">${esc(tErr(last.error))}</span>`
      : `<b>${fmtRate(gbpsToMbps(last.expected_gbps))}</b> <span class="dim">${t('bench.expected','expected max download, limited by')}</span> <span class="warn">${esc(t('bench.bn.'+last.bottleneck,last.bottleneck||''))}</span>`
    }<span class="dim"> · ${esc(whenOf(last))}</span></div>`;
    el.innerHTML=lastLine+`<details class="benchmore"><summary>${t('bench.history','History')} <span class="dim">· ${esc(tn('bench.history.count',h.length,'{n} run','{n} runs'))}</span></summary><table><tbody>`+h.map(e=>{
        const when=whenOf(e);
        const src=e.source==='scheduled'?'⏱':'';
        if(e.error) return `<tr><td class="dim mono">${when} ${src}</td><td colspan="2" class="bad">${esc(tErr(e.error))}</td></tr>`;
        // Rows measured on different server sets or connection counts are
        // not comparable (a tester read a probe-method change as a 30%
        // line regression), so say what the net figure was measured over.
        // Old rows predate the fields and stay bare - that absence IS the
        // "different method" marker.
        const cn=e.network_conns?` (${t('bench.hist.conns','{n} conn',{n:e.network_conns})})`:'';
        return `<tr><td class="dim mono">${when} ${src}</td>
          <td class="mono"><b>${fmtRate(gbpsToMbps(e.expected_gbps))}</b> <span class="warn">${e.bottleneck?'· '+esc(t('bench.bottleneck','bottleneck')+': '+t('bench.bn.'+e.bottleneck,e.bottleneck)):''}</span></td>
          <td class="dim mono" title="${esc(e.network_host||'')}">net ${fmtRate(gbpsToMbps(e.network_gbps))}${esc(cn)} · cpu ${fmtRate(gbpsToMbps(e.compute_gbps))} · disk ${fmtRate(gbpsToMbps(e.disk_gbps))}</td></tr>`;
      }).join('')+'</tbody></table></details>';
  }catch(e){}
}
loadBenchHist();
// The Analyze button. Two things it must say out loud before it runs,
// both of them costs the click does not otherwise disclose:
//
//  - it dials the DOWNLOAD POOL, so a server the user switched off is
//    not touched. `withOff` is the opt-in for "is this account worth
//    turning back on?", offered in the report rather than sitting on the
//    card, so it only appears when there is something to opt into.
//  - it downloads REAL ARTICLE BODIES from every server it tests, so on
//    a prepaid account it spends credit the user paid for. Same rule and
//    same wording as the connection ladder above (`ladder.blockconfirm`):
//    the automatic lanes never spend there, the manual button stays open,
//    and it asks first.
async function runDiv(btn,withOff){ await busy(btn,t('busy.analysing','Analyzing…'), async()=>{
  const o=document.getElementById('divOut');
  const willDial=(srvList||[]).filter(s=>withOff||s.enabled!==false);
  const flagged=willDial.filter(s=>s.block_account||s.block_bytes).map(s=>s.host);
  if(flagged.length &&
     !confirm(t('div.blockconfirm','{hosts}: you paid for these up front, so this check will spend data you bought. It downloads real articles from every server it tests. Run it anyway?',{hosts:flagged.join(', ')}))) return;
  o.textContent=withOff?t('div.running.off','Asking every server, including the ones switched off, about articles of several ages…')
                       :t('div.running','Asking every server about articles of several ages…');
  const j=await api('diversity',withOff?'&value=1':'');
  // Every server switched off is not an error, it is the one state where
  // the opt-in is the whole answer - so say that, and offer it.
  if(j.nothing_enabled){
    o.innerHTML=`<div>${esc(t('div.alloff','Every server you have is switched off, so there is nothing to compare.'))}</div>`
      +offerOff(j.servers_off||[],false);
    return;
  }
  if(j.error){ o.innerHTML=`<span class="bad">${esc(tErr(j.error))}</span>`; return; }
  const off=j.servers_off||[];
  let html='<table><tbody>';
  for(const s of (j.servers||[])){
    // On an opt-in run the switched-off rows are IN the table, so they
    // are labelled there. A row that looks like every other row would
    // read as a provider the user is downloading from.
    const tag=off.includes(s.host)?` <span class="dim">${esc(t('div.isoff','switched off'))}</span>`:'';
    html+=`<tr><td>${esc(s.host)}${tag}</td><td class="mono">${(s.availability*100).toFixed(0)}% ${t('div.avail','avail')}</td>
      <td class="mono">${fmtRate(gbpsToMbps(s.speed_gbps))}</td><td class="dim mono">${s.rtt_ms.toFixed(0)} ms</td></tr>`;
  }
  html+='</tbody></table>';
  if(j.pairs && j.pairs.length){
    html+=`<div class="dim u-mt-6px">${t('div.overlap','Providers that look like the same network:')}</div><table><tbody>`;
    for(const p of j.pairs){
      const cls=p.missing_jaccard>=0.8?'bad':(p.missing_jaccard>=0.4?'warn':'ok');
      html+=`<tr><td>${esc(p.a)} ↔ ${esc(p.b)}</td>
        <td class="${cls} mono">${t('div.sharedgaps','{n}% shared gaps',{n:(p.missing_jaccard*100).toFixed(0)})}</td>
        <td class="dim">${esc(tErr(p.verdict))}</td></tr>`;
    }
    html+='</tbody></table>';
  }
  html+=`<div class="u-mt-8px"><b>${esc(tErr(j.recommendation))}</b></div>`;
  html+=offerOff(off,!!j.included_off);
  o.innerHTML=html;
}); }
// Name the servers this run did not test, and offer to test them. A
// report that quietly shows fewer providers than the user configured is
// the same defect as dialling one it should not have: in both cases the
// page knows something about the user's servers and does not say it.
function offerOff(off,included){
  if(!off.length || included) return '';
  return `<div class="dim u-mt-8px">${
    esc(t('div.offnote','Switched off, so not tested: {hosts}.',{hosts:off.join(', ')}))
  } <a href="#" onclick="return divWithOff(this)">${
    esc(t('div.includeoff','Include in the check'))}</a></div>`;
}
function divWithOff(a){ runDiv(a,true); return false; }

