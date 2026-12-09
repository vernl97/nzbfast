// Dashboard module: ladder.js (split from the oversized dashboard modules)
// Source modules: ladder-sounds.js
import { el as domEl, mountMarkup } from '../shared/dom.js';
import { EVENT_CLASS, EVENT_STYLE, fmtBytes, pctOfPeak, resHist } from './charts.js';
import { PERIOD, actArgs, api, busy, css, esc, fmtRate, gbpsToMbps, linkPeak, num, pfHist, poolEvents, sampleT, speedHist, t, tErr, tn, visFit } from './core.js';
import { LOCALE } from './env.js';
import { speedPos } from './layout.js';
import { _set_ladderState, drawLadderChart, ladderPhaseText, lineReading, startLadderLive, stopLadderLive } from './modals.js';
import { apiPost, escA, loadSettings, srvNowRecord } from './settings.js';
import { toast } from './upload.js';

// The daemon names one of three subsystems as the benchmark's limit. The
// catalogue keys are built from that name, so each known name has to be a
// literal t() call (the extraction tool cannot see a concatenated key);
// anything else falls back to the daemon's own word.
/** @type {Record<string, () => string>} */
const BENCH_BN = {
  network: () => t('bench.bn.network','network'),
  compute: () => t('bench.bn.compute','compute'),
  disk: () => t('bench.bn.disk','disk'),
};

/** @param {string} k @param {string} fallback @returns {string} */
function benchBn(k, fallback){ const f=BENCH_BN[k]; return f?f():fallback; }



// M18 connection tuning: ladder one server through rising socket counts.
export async function runLadder(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  const lsel=/** @type {HTMLSelectElement} */(document.getElementById('ladderSrv'));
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
  const fixed=parseInt(/** @type {HTMLInputElement} */(document.getElementById('ladderN')).value)||0;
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
  if(j.downloading){ mountMarkup(o, `<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`); return; }
  // A fresh install has nothing representative to measure with, and a
  // wrong ladder is worse than none - say what to do, not just "error".
  if(j.no_real_articles){ mountMarkup(o, `<span class="bad">${esc(t('ladder.noarticles','Nothing has been downloaded on this install yet, so there are no real articles to measure this server with. Complete a download first, then test again.'))}</span>`); return; }
  if(j.error){ mountMarkup(o, `<span class="bad">${esc(tErr(j.error))}</span>`); return; }
  if(srvHostDiffers(j.host,bhost)){ mountMarkup(o, `<span class="bad">${esc(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'))}</span>`); return; }
  // Cancelled: say what was measured and that nothing was applied. A
  // truncated climb has no knee in it, so printing a recommendation
  // here would be inventing one from wherever the user lost patience.
  if(j.cancelled){
    mountMarkup(o, esc(t('ladder.cancelled','Test stopped. {n} connection counts were measured; nothing was applied.',
      {n:(j.steps||[]).length})));
    if(!fixed){ _set_ladderState({steps:j.steps||[], running:false, phase:'done', at:0, started:0});
      document.querySelector('#ladderLive .lphase').classList.add('done');
      document.getElementById('lphaseTxt').textContent=t('ladder.ph.cancelled','Stopped');
      document.getElementById('lphaseEl').textContent='';
      drawLadderChart(); }
    return;
  }
  // One last poll's worth of truth, so the curve on screen is the curve
  // the verdict was read off - not the second-to-last frame.
  if(!fixed){ _set_ladderState({steps:j.steps||[], running:false, phase:'done', at:0, started:0,
      asked:j.asked, recommended:j.recommended});
    document.getElementById('ladderLive').style.display='';
    document.querySelector('#ladderLive .lphase').classList.add('done');
    document.getElementById('lphaseTxt').textContent=ladderPhaseText('done');
    document.getElementById('lphaseEl').textContent='';
    drawLadderChart(); }
  const peak=j.peak_gbps||0, steps=j.steps||[];
  tbl.style.display='';
  mountMarkup(tbl.querySelector('tbody'), steps.map(s=>{
    // Star the rung the knee was read OFF (`asked`): once the knee is
    // clamped to the sockets the provider granted, the recommended
    // number matches no rung in the table at all.
    const rec=s.connections===(j.asked!=null?j.asked:j.recommended);
    const gr=s.granted&&s.granted<s.connections?` <span class="dim">${t('ladder.granted','({n} granted)',{n:s.granted})}</span>`:'';
    return `<tr${rec?' data-s="font-weight:600"':''}><td>${tn('ladder.conns',s.connections,'{n} connection','{n} connections')}${gr}${rec?' ★':''}</td>
      <td class="mono">${fmtRate(gbpsToMbps(s.gbps))}</td>
      <td><div class="bar u-mw-220px"><i data-s="width:${peak>0?Math.round(100*s.gbps/peak):0}%"></i></div></td></tr>`;
  }).join(''));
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
  mountMarkup(o, verdict+
    (j.account_limit?` <span class="dim">${t('ladder.configured','Configured limit {n}.',{n:j.account_limit})}</span>`:'')+esc(extra)+
    lineReading(gbpsToMbps(peak), j.line_speed)+
    ` <button class="ghost mini" data-act="apply-conns" data-args="${actArgs(bkey,j.recommended,+idx)}">${t('ladder.apply','Apply {n} to this server',{n:j.recommended})}</button>`);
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

export async function applyConns(key,n,btn,hint){ await busy(btn,t('busy.applying','Applying…'), async()=>{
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

export async function sortServersBySpeed(btn){ await busy(btn,t('busy.sorting','Sorting…'), async()=>{
  const all=/** @type {Window & {_ladderAll?: Array<{idx:number,key:string,peak:number}>}} */(window)._ladderAll||[];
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

export async function runLadderAll(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  const win=/** @type {Window & {_ladderAll?: Array<{idx:number,key:string,peak:number}>}} */(window);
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
  mountMarkup(tbl.querySelector('tbody'), `<tr><th class="u-ta-start">${t('usage.provider','Provider')}</th><th class="u-ta-start">${t('ladder.best','Best conns')}</th><th class="u-ta-start">${t('chart.peak.cap','Peak')}</th><th></th></tr>`+
    hosts.map((h,i)=>`<tr id="lad${i}"><td>${esc(h)}</td><td class="dim" colspan="3">${WAIT}</td></tr>`).join('')+
    `<tr class="u-fw-600" id="ladPool"><td>${ALL}</td><td class="dim" colspan="3">${WAIT}</td></tr>`);
  let peakBest=0, peakHost='';
  win._ladderAll=[];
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
    if(j.downloading){ mountMarkup(o, `<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`); return; }
    const row=document.getElementById('lad'+i);
    if(j.error){ mountMarkup(row, `<td>${esc(hosts[i])}</td><td class="bad" colspan="3">${esc(j.no_real_articles?t('ladder.noarticles.short','no downloaded articles to measure with yet'):tErr(j.error))}</td>`); win._ladderAll.push({idx:i,key:keys[i],peak:0}); continue; }
    // The test runs by index, so a list changed mid-sweep would measure
    // a different server under this row's name: stop rather than file it.
    if(srvHostDiffers(j.host,hosts[i])){ mountMarkup(o, `<span class="bad">${esc(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'))}</span>`); win._ladderAll=[]; return; }
    const peak=j.peak_gbps*1000/8;
    win._ladderAll.push({idx:i,key:keys[i],peak});
    if(peak>peakBest){ peakBest=peak; peakHost=hosts[i]; }
    mountMarkup(row, `<td>${esc(hosts[i])}</td><td class="mono">${j.recommended}
        <button class="ghost mini" data-act="apply-conns" data-args="${actArgs(keys[i],j.recommended,i)}" title="${escA(t('ladder.applyone.title',"Save this as {host}'s connection limit",{host:hosts[i]}))}">${t('ladder.applyone','apply')}</button></td>
      <td class="mono">${fmtRate(peak)}</td>
      <td><div class="bar u-mw-180px"><i data-s="width:0%"></i></div></td>`);
  }
  // Scale the bars against the best single server.
  hosts.forEach((h,i)=>{
    const row=document.getElementById('lad'+i);
    const mbps=(win._ladderAll.find(e=>e.idx===i)||{}).peak||0;
    const bar=/** @type {HTMLElement|null} */(row.querySelector('.bar i')); if(bar&&peakBest>0) bar.style.width=Math.round(100*mbps/peakBest)+'%';
  });
  o.textContent=t('ladder.pooling','Now bursting ALL providers together (8 s)…');
  const p=await api('pooltest');
  const poolRow=document.getElementById('ladPool');
  if(p.error){ mountMarkup(poolRow, `<td>${ALL}</td><td class="bad" colspan="3">${esc(tErr(p.error))}</td>`); }
  else{
    const agg=p.gbps*1000/8;
    mountMarkup(poolRow, `<td>${ALL}</td><td class="mono">${p.connections_per_server}/${t('ladder.persrv','server')}</td>
      <td class="mono">${fmtRate(agg)}</td>
      <td class="dim">${(p.servers||[]).filter(s=>s.share_pct>=5).map(s=>`${esc(s.host.replace(/^(news|reader)\./,''))} ${s.share_pct}%`).join(' · ')}</td>`);
    // Both legacy strings END on a guess about the line ("your line is
    // the limit" / "already saturates this line") inferred from
    // pool-vs-single alone. With a Line speed set we can measure that
    // instead, so drop the guess and state the reading.
    const wins=agg>peakBest*1.15, lr=lineReading(agg, p.line_speed);
    mountMarkup(o, t('ladder.poolverdict','<b>All together: {agg}</b> vs best single ({host}) {peak} -',{agg:fmtRate(agg),host:esc(peakHost),peak:fmtRate(peakBest)})+' '+
      (lr?(wins?t('ladder.poolwins.plain','the pool beats any single provider.')
              :t('ladder.poolflat.plain','barely above the best single provider.'))
         :(wins?t('ladder.poolwins','the pool beats any single provider; your line is the limit.')
              :t('ladder.poolflat','barely above the best single provider: one fast provider already fills this line.')))+lr+
      ` <button class="ghost mini" data-act="sort-servers-by-speed" title="${escA(t('ladder.sort.title','Persist a fastest-first server order from these results'))}">${t('ladder.sort','Sort servers fastest-first')}</button>`);
  }
}); }


// B181-B183: a server's identity, for the paths that act on a server
// some time after a list was drawn. Its index is only where it sat then.
// Host, port and account together, because two accounts on one host are
// two servers (TODO 208's same-host rule).

export function srvKey(s){ return s?[String(s.host||'').toLowerCase(),+s.port||0,String(s.username||'')].join('|'):''; }

// The index `key` names in `list` now, or -1 when it is gone. Two
// entries can share a key (the daemon does not refuse a duplicate
// host+port+account), and those are the same server to every question
// this asks - so `hint`, the index the caller drew the row at, wins when
// it is one of them. Without it a duplicate pair refused Remove on both
// rows forever, and could not be cleaned up from this page. A key that
// names several servers and none at the hint is still -1.

export function srvIndexOf(list,key,hint){
  const hits=[]; (list||[]).forEach((s,i)=>{ if(key&&srvKey(s)===key) hits.push(i); });
  if(hits.length===1) return hits[0];
  return hits.includes(+hint)?+hint:-1;
}

// A daemon answer naming a different host from the one this page meant.
// Silent when the answer names none, so an older daemon keeps working.

export function srvHostDiffers(got,want){ return !!got&&String(got).toLowerCase()!==String(want||'').toLowerCase(); }

// Populate the tuning server list from a server list. B182: it is
// refilled every time the page learns the servers (noteServerConfig), not
// once at load, so an add, delete or reorder is reflected without a
// reload; the selection follows its server, not its slot.

export function paintLadderServers(list){
  const sel=/** @type {HTMLSelectElement} */(document.getElementById('ladderSrv')); if(!sel) return;
  const o=sel.options[sel.selectedIndex], was=o?o.dataset.key:'';
  mountMarkup(sel, (list||[]).map((s,i)=>`<option value="${i}" data-key="${escA(srvKey(s))}">${esc(s.host)}</option>`).join(''));
  const k=[...sel.options].findIndex(x=>x.dataset.key===was);
  if(k>=0) sel.selectedIndex=k;
}

export async function fillLadderServers(){
  try{
    const cfg=await api('get_config');
    // AIU-25: a failed read is not "no servers" - keep what is listed.
    if(!cfg || cfg.status===false || !cfg.config) return;
    paintLadderServers((cfg.config.nzbfast||{}).servers||[]);
  }catch(e){}
}


// One-shot diagnostics (M15 sysbench + server-diversity detector).

export async function runBench(btn){ await busy(btn,t('busy.running','Running…'), async()=>{
  const o=document.getElementById('benchOut'), tbl=document.getElementById('benchTbl');
  o.dataset.ran='1'; o.style.display='';
  o.textContent=t('bench.running','Running… measuring network (~8 s), then CPU and disk.');
  const j=await api('sysbench');
  if(j.error){ mountMarkup(o, `<span class="bad">${esc(tErr(j.error))}</span>`); return; }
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
  mountMarkup(o, `
    <div data-s="font-size:var(--fs-xl);font-weight:700;line-height:1.2">${g(j.expected_gbps)}
      <span class="dim" data-s="font-size:var(--fs-md);font-weight:400">${t('bench.expected','expected max download, limited by')} <span class="warn">${esc(benchBn(j.bottleneck,j.bottleneck))}</span></span></div>
    <div data-s="margin:8px 0 8px">${rows.map(([k,key,v])=>{
      const lim=key===j.bottleneck;
      const w=Math.max(100*v/mx,2.5);
      return `<div data-s="display:grid;grid-template-columns:118px 1fr 168px;gap:8px;align-items:center;margin:4px 0">
        <span class="${lim?'warn':'dim'}"${lim?' data-s="font-weight:600"':''}>${k}</span>
        <span class="bar"><i data-s="width:${w}%;background:var(--${lim?'warn':'ok'})"></i></span>
        <span class="mono ${lim?'warn':'dim'}">${g(v)}${lim
          ?' ⟵ '+t('bench.yourlimit','your limit')
          :' · ×'+num(v/(j.expected_gbps||1),(v/(j.expected_gbps||1))>=10?0:1)+' '+t('bench.headroom','headroom')}</span></div>`;
    }).join('')}</div>
    ${netNote}${linkNote}
    <span class="dim">${esc(tErr(j.advice))}</span>`);
  tbl.style.display='none';
  loadBenchHist();
}); }

// Benchmark history + schedule (mode=bench_history): scheduled runs land
// here too, so the card shows a trend without anyone clicking Run.

export async function loadBenchHist(){
  try{
    const j=await api('bench_history');
    const sel=/** @type {HTMLSelectElement} */(document.getElementById('benchSched'));
    if(sel && document.activeElement!==sel) sel.value=String(j.interval||0);
    const h=(j.history||[]).slice(-10).reverse();
    const el=document.getElementById('benchHist');
    // With past runs the section shows them and drops the how-it-works
    // blurb; before the first run the blurb is all there is to say.
    const blurb=document.getElementById('benchOut');
    if(blurb && !blurb.dataset.ran) blurb.style.display=h.length?'none':'';
    if(!h.length){ el.replaceChildren(); return; }
    const whenFmt=new Intl.DateTimeFormat(LOCALE,{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    const whenOf=e=>whenFmt.format(new Date((e.ts||0)*1000));
    // The latest run is the answer and gets one line. The schedule is the
    // select beside Run, so it is not spelled out again here. Skipped
    // right after a manual run, whose fuller verdict is already above.
    const last=h[0];
    const lastLine=blurb&&blurb.dataset.ran?'':`<div class="benchlast">${last.error
      ? `<span class="bad">${esc(tErr(last.error))}</span>`
      : `<b>${fmtRate(gbpsToMbps(last.expected_gbps))}</b> <span class="dim">${t('bench.expected','expected max download, limited by')}</span> <span class="warn">${esc(benchBn(last.bottleneck,last.bottleneck||''))}</span>`
    }<span class="dim"> · ${esc(whenOf(last))}</span></div>`;
    mountMarkup(el, lastLine+`<details class="benchmore"><summary>${t('bench.history','History')} <span class="dim">· ${esc(tn('bench.history.count',h.length,'{n} run','{n} runs'))}</span></summary><table><tbody>`+h.map(e=>{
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
          <td class="mono"><b>${fmtRate(gbpsToMbps(e.expected_gbps))}</b> <span class="warn">${e.bottleneck?'· '+esc(t('bench.bottleneck','bottleneck')+': '+benchBn(e.bottleneck,e.bottleneck)):''}</span></td>
          <td class="dim mono" title="${esc(e.network_host||'')}">net ${fmtRate(gbpsToMbps(e.network_gbps))}${esc(cn)} · cpu ${fmtRate(gbpsToMbps(e.compute_gbps))} · disk ${fmtRate(gbpsToMbps(e.disk_gbps))}</td></tr>`;
      }).join('')+'</tbody></table></details>');
  }catch(e){}
}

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

export async function runDiv(btn,withOff){ await busy(btn,t('busy.analysing','Analyzing…'), async()=>{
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
    mountMarkup(o, `<div>${esc(t('div.alloff','Every server you have is switched off, so there is nothing to compare.'))}</div>`
      +offerOff(j.servers_off||[],false));
    return;
  }
  if(j.error){ mountMarkup(o, `<span class="bad">${esc(tErr(j.error))}</span>`); return; }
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
  mountMarkup(o, html);
}); }

// Name the servers this run did not test, and offer to test them. A
// report that quietly shows fewer providers than the user configured is
// the same defect as dialling one it should not have: in both cases the
// page knows something about the user's servers and does not say it.

export function offerOff(off,included){
  if(!off.length || included) return '';
  return `<div class="dim u-mt-8px">${
    esc(t('div.offnote','Switched off, so not tested: {hosts}.',{hosts:off.join(', ')}))
  } <a href="#" data-act="show-diversity-off">${
    esc(t('div.includeoff','Include in the check'))}</a></div>`;
}

export function divWithOff(a){ runDiv(a,true); return false; }


// What happened at (or within a sample of) the hovered moment, named and
// attributed. The tick on the graph says SOMETHING occurred; this is the
// part that says what, to which provider, in the provider's own words
// where there are any - which for a connection cap is the sentence that
// actually tells the user what to fix.

export function eventsNearSample(i){
  if(!poolEvents.length || !sampleT[i]) return '';
  const span=PERIOD*1000;
  const near=poolEvents.filter(e=>Math.abs(e.at_ms-sampleT[i])<=span).slice(0,4);
  if(!near.length) return '';
  return '<br>'+near.map(e=>{
    const st=EVENT_STYLE[e.kind];
    // Run-level events (phase boundaries, user actions, guard pauses)
    // carry no host on purpose - they belong to the whole daemon.
    const host=esc((e.host||'').replace(/^(news|reader)\./,''));
    const what=st?esc(st.label()):esc(e.kind);
    const col=st?css(EVENT_CLASS[st.cls]||'--dim'):'inherit';
    const glyph=st&&st.cls==='tuning'?'○':'●';
    return `<span data-s="color:${col}">${glyph}</span> ${host?host+' · ':''}${what}`
      +(e.detail?`<br><span class="dim" data-s="font-size:var(--fs-xs)">${esc(e.detail)}</span>`:'');
  }).join('<br>');
}

// Completion/failure alerts: a toast the moment a job lands in history
// (red with the failure reason on errors), plus an opt-in desktop
// notification (Settings → Interface). §129 1b: driven by the daemon's
// own lifecycle events (job.completed / job.failed with a seq cursor)
// instead of diffing history snapshots - the server sends nothing
// before our cursor, so a page load never replays old history.

export let inSettings=false, srvList=[], srvEditIdx=-1, srvTuned={}, srvAutoConn=false;

export function _set_inSettings(__v){ return (inSettings = __v); }

export function _set_srvList(__v){ return (srvList = __v); }

export function _set_srvEditIdx(__v){ return (srvEditIdx = __v); }

export function _set_srvTuned(__v){ return (srvTuned = __v); }

export function _set_srvAutoConn(__v){ return (srvAutoConn = __v); }


// B183: the list the Settings rows were last DRAWN from, and the server
// the editor was opened on. srvList is refreshed without a redraw (any
// setCfg, loadSetup), and the daemon's server doors act on an index
// alone - so a Remove, Save, Enable or reveal from a row drawn before
// another window deleted or reordered a server landed on whichever
// server had moved into that slot. Each of them now names the server
// it means and resolves it against a fresh read (srvNowIndex).

export let srvDrawn=[], srvEditKey='';

export function _set_srvDrawn(__v){ return (srvDrawn = __v); }

export function _set_srvEditKey(__v){ return (srvEditKey = __v); }

export function init_ladder(){

fillLadderServers();

loadBenchHist();

// Hover tooltip on the throughput chart: read the sample under the cursor.
(function(){
  const cv=document.getElementById('speedChart'), tip=document.getElementById('tip');
  cv.addEventListener('mousemove', e=>{
    if(speedHist.length<2){ tip.style.opacity='0'; return; }
    const r=cv.getBoundingClientRect();
    // Mirror drawArea's right-anchored mapping (last visN samples).
    const n=speedHist.length, step=r.width/(visFit(r.width,n)-1);
    const i=Math.round((n-1)-(r.width-(e.clientX-r.left))/step);
    if(i<0||i>=n){ tip.style.opacity='0'; return; }
    const v=speedHist[i];
    const ago=(n-1-i)*PERIOD;
    // §125: with a link-peak anchor, name the sample as % of it too.
    const pk=linkPeak>0?` · ${pctOfPeak(v)}`:'';
    // The early start at the SAME sample, when there was one. Named
    // rather than left as an unexplained second line, and given as its
    // own figure plus the total: the two traces are two pipelines on one
    // line, so the sum is the only number that describes the line.
    const pf=pfHist[i]||0;
    const pfLine = pf>0
      ? `<br><span class="u-c-ok">\u25cf</span> ${esc(t('chart.prefetch','early start {r}',{r:fmtRate(pf)}))}`
        +` <span class="dim">${esc(t('chart.prefetch.total','· {r} on the line',{r:fmtRate(v+pf)}))}</span>`
      : '';
    // The colour key only when the hovered moment HAS a tick: every line
    // under it already names its event in words, and a key under a tip
    // with no events in it explained colours that were not there.
    const near=eventsNearSample(i);
    const lg=(near&&speedPos()==='bar')?document.getElementById('evLegend'):null;
    mountMarkup(tip, `${fmtRate(v)}${pk}${pfLine}<br><span class="dim">${ago===0?t('chart.now','now'):t('chart.ago','{n}s ago',{n:ago})}</span>`+near);
    if(lg){
      const evKey=domEl('div',{style:{display:'flex',flexWrap:'wrap',gap:'2px 8px',borderTop:'1px solid var(--line)',marginTop:'5px',paddingTop:'4px',fontSize:'var(--fs-xs)',color:'var(--dim)'}});
      for(const ch of lg.childNodes) evKey.appendChild(ch.cloneNode(true));
      tip.appendChild(evKey);
    }
    tip.style.opacity='1';
    const tw=tip.offsetWidth||180, th=tip.offsetHeight||40;
    // In the header the chart is a thin strip at the top of the window:
    // a tip beside the cursor lands on the header's own buttons. Hang it
    // below the strip instead, centred on the cursor.
    const inBar=!!cv.closest('header');
    const tx=inBar
      ? Math.min(Math.max(8, e.clientX-tw/2), Math.max(8, window.innerWidth-tw-8))
      : Math.min(e.clientX+12, Math.max(8, window.innerWidth-tw-8));
    const ty=inBar
      ? r.bottom+8
      : Math.min(Math.max(8, e.clientY-8), Math.max(8, window.innerHeight-th-8));
    tip.style.left=tx+'px'; tip.style.top=ty+'px';
  });
  cv.addEventListener('mouseleave', ()=>tip.style.opacity='0');
})();

// Hover tooltip on the resource chart: all four real values at the cursor.
// X is anchored right ("now" at the right edge, fixed px/second) - mirror
// drawLines' mapping when converting the cursor back to a sample.
(function(){
  const cv=document.getElementById('resChart'), tip=document.getElementById('tip');
  cv.addEventListener('mousemove', e=>{
    const n=resHist.cpu.length;
    if(n<2){ tip.style.opacity='0'; return; }
    const r=cv.getBoundingClientRect();
    const ago=Math.round((r.width-(e.clientX-r.left))/(r.width/((visFit(r.width,n)-1)*PERIOD)));
    const i=n-1-Math.round(ago/PERIOD);
    if(i<0||i>=n){ tip.style.opacity='0'; return; }
    mountMarkup(tip, `CPU ${(resHist.cpu[i]||0).toFixed(0)}% · RAM ${fmtBytes(resHist.ram[i]||0)}<br>`+
      `${t('res.diskwrite.lc','disk write')} ${fmtRate(resHist.dw[i]||0)} · ${t('res.net.lc','net')} ${fmtRate(resHist.net[i]||0)}`+
      `<br><span class="dim">${ago===0?t('chart.now','now'):t('chart.ago','{n}s ago',{n:ago})}</span>`);
    tip.style.left=(e.clientX+12)+'px'; tip.style.top=(e.clientY-8)+'px'; tip.style.opacity='1';
  });
  cv.addEventListener('mouseleave', ()=>tip.style.opacity='0');
})();

// "/" focuses search (unless already typing).
addEventListener('keydown', e=>{
  if(e.key==='/' && !inSettings && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)){
    e.preventDefault(); document.getElementById('q').focus();
  }
});

}

