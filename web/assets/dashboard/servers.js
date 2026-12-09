// Dashboard module: servers.js (split from the oversized dashboard modules)
// Source modules: servers-diag.js
import { appendMarkup, applySafeCssDecl, mountMarkup } from '../shared/dom.js';
import { drawRes, drawSpeed, drawStacked, fmtBytes, fmtMB, provLive, resLive } from './charts.js';
import { UNIT_BITS, actArgs, api, bitsEquivalent, busy, esc, fmtRate, gb, lastQ, num, pfHist, rateParts, rowOrder, t, tErr, tn, unit } from './core.js';
import { anchorSrcLbl } from './indexer-logs.js';
import { _set_srvDrawn, _set_srvEditIdx, _set_srvEditKey, srvAutoConn, srvDrawn, srvEditIdx, srvEditKey, srvKey, srvList, srvTuned } from './ladder.js';
import { connText, updateSysSummary } from './layout.js';
import { askImport, askText } from './modals.js';
import { _set_remoteLoaded, apiPost, escA, loadSettings, remoteLoaded, setSmooth, srvAsked, srvNowIndex, tuneAgeChip, tuneAgeDays, tuneApplies, tuneExpired } from './settings.js';
import { toast } from './upload.js';


export async function loadRemote(){
  if(remoteLoaded) return; _set_remoteLoaded(true);
  try{
    const r=await api('remote_info');
    const box=document.getElementById('remoteUrls');
    box.replaceChildren();
    for(const u of (r.urls||[])){
      const j=await api('qr',`&value=${encodeURIComponent(u.url)}`);
      const d=document.createElement('div');
      applySafeCssDecl(d, 'text-align:center;max-width:170px');
      mountMarkup(d, `<div data-s="width:150px;height:150px;color:var(--fg);background:var(--surface-2);border-radius:var(--radius);padding:10px">${j.svg||''}</div>
        <div class="u-fs-sm_mt-6px">${esc(u.label)}</div>
        <a href="${escA(u.url)}" class="dim" data-s="font-size:var(--fs-sm);word-break:break-all">${esc(u.url)}</a>`);
      box.appendChild(d);
    }
    if(!(r.urls||[]).length) mountMarkup(box, `<span class="dim">${t('set.remote.none','no network addresses detected')}</span>`);
  }catch(e){}
}


// Main-page Setup strip - read-only "at a glance" of the key config, so
// you don't have to open Settings to see how things are set.

export function capChip(cl, conns, today){
  const allDays=(cl&&cl.days)||[];
  // The ledger retains the last 30 EVENTS, not 30 days, so a refusal
  // 100 days ago plus one today rendered as "2 of the last 30 days".
  // Drop what the sentence is not about before counting it.
  //
  // The LOW has to come from the same days the count does. The ledger
  // keeps `granted_lo` as a lifetime minimum and nothing raises it when
  // old days drain, so a refusal at 10 a hundred days ago and one at 38
  // today rendered as "capped at 10 today" - the oldest number in the
  // file, presented as this morning's observation (review sweep 6, N7).
  // `day_lo` is index-for-index with `days`. A ledger from before it
  // existed has none, and the days it recorded carry conntune's
  // DAY_LO_UNKNOWN once the column is aligned: those days are real and
  // the count still counts them, but no number was ever observed for
  // them, so the sentence drops the figure rather than borrowing the
  // lifetime one (review sweep 7, H1b).
  const allLo=(cl&&cl.day_lo)||[], perDay=allLo.length===allDays.length;
  const UNKNOWN_LO=Number.MAX_SAFE_INTEGER;
  const kept=allDays.map((d,i)=>[d, perDay?allLo[i]:UNKNOWN_LO]).filter(p=>p[0]>today-30);
  const cdays=kept.map(p=>p[0]);
  // Nothing to say, and - the part that mattered - nothing to read off
  // a ledger that is not there. A server that has never been refused
  // has none, which is nearly every provider, nearly always. Reaching
  // into it for a fallback nothing would have read threw on the FIRST
  // row, so the whole list went unassigned and Settings showed no
  // servers at all; loadSettings died there too, leaving the schedule,
  // feed, indexer, category and notify rows empty behind it (hit live
  // on a six-server install, 19 Aug; review sweep 7, H1).
  if(!cdays.length) return '';
  const lows=kept.map(p=>p[1]).filter(v=>v<UNKNOWN_LO);
  const capLo=lows.length?Math.min(...lows):null;
  // The window is however long we have been watching, up to the 30 days
  // the ledger keeps - "14 of the last 20 days" must not read as 14 of
  // 30 when the record is 20 days old.
  const span=Math.max(cdays.length,Math.min(30,today-cdays[0]+1));
  // A record one day old has no window to be a fraction of: "1 of the
  // last 1 days" is arithmetically true and reads like a bug.
  const capTitle = capLo!==null
    ? t('set.srv.capped.title','on these days this provider refused another connection while it was already serving {g}, out of the {m} set here. Nothing is wrong with the account. If it does not match what you pay for, this is the record to send them.',{g:capLo,m:conns})
    : t('set.srv.capped.title.nolo','on these days this provider refused another connection while it was already serving fewer than the {m} set here. These days were recorded before nzbfast kept the figure for each one, so how many it allowed is not known for them. Nothing is wrong with the account. If it does not match what you pay for, this is the record to send them.',{m:conns});
  const capText = capLo!==null
    ? (span>1 ? t('set.srv.capped','capped at {g} on {n} of the last {d} days',{g:capLo,n:cdays.length,d:span})
              : t('set.srv.capped.today','capped at {g} today',{g:capLo}))
    : (span>1 ? t('set.srv.capped.nolo','capped on {n} of the last {d} days',{n:cdays.length,d:span})
              : t('set.srv.capped.today.nolo','capped today'));
  return ` · <span class="warn" title="${escA(capTitle)}">${capText}</span>`;
}

export function renderServers(){
  _set_srvDrawn(srvList.slice());
  const on=srvList.filter(s=>s.enabled!==false).length;
  document.getElementById('srvcount').textContent=srvList.length?` · ${t('set.srv.count','{on} of {n} active',{on,n:srvList.length})}`:'';
  // Busiest server's lifetime article tries - the baseline for telling a
  // primary (asked for ~everything) from a fill (asked only for the gaps).
  const maxTried=Math.max(0,...srvList.map(s=>s.tried||0));
  mountMarkup(document.getElementById('srvlist'), srvList.map((s,i)=>{
    const en=s.enabled!==false;
    let block='';
    if(s.block_bytes>0){
      // The BAND is the daemon's answer (`BlockStanding::band_word`),
      // not a threshold spelled a second time here: 85% used to be a
      // literal in this line and in Rust, and two readings of one
      // question is the shape the block-account design's F1 was.
      const used=s.block_used||0, spent=s.block_band==='spent';
      const cls=spent?'bad':s.block_band==='low'?'warn':'dim';
      block=` <span class="${cls}">· ${t('set.srv.blockused','block {used} of {total} GB used',{used:num(used/1e9,1),total:(s.block_bytes/1e9).toFixed(0)})}${spent?' - '+t('set.srv.exhausted','EXHAUSTED, not in the pool'):' - '+t('set.srv.blockleft','{left} GB left',{left:num((s.block_left||0)/1e9,1)})}</span>`;
    }
    // Reliability. completion_pct is "of the articles this server was
    // ASKED for, how many it had" - but a fill server is only ever queried
    // for gaps earlier servers 430'd (the hardest articles), so its low
    // completion is BY DESIGN, not a reason to replace it. Use the article-
    // try share to tell a primary from a fill, judge only the primary, and
    // only after a real sample.
    let comp='';
    if(s.completion_pct!=null){
      const c=s.completion_pct, n=c>=99.95?'100':num(c,1);
      const share=maxTried>0?(s.tried||0)/maxTried:1;
      if(share<0.5){
        // Fill server: reframe positively, never flag it for removal.
        comp=` <span class="dim" title="${escA(t('set.srv.fills.title','only queried for articles the primaries could not find: filling those gaps is its whole job, so a lower number here is expected'))}">· ${t('set.srv.fills','fills {n}% of gaps',{n})}</span>`;
      }else{
        // Primary-load server: completion is a fair reliability signal -
        // but wait for a real sample before recommending anything.
        // Tiered, not binary: 85% and 69% used to get the same red
        // "replace it" verdict, and a settings page with three red rows
        // teaches people to ignore red. Only a genuinely bad primary
        // (<75%) gets the replacement advice; 75-89 is flagged amber
        // without a prescription; 90+ is just a number.
        const enough=(s.tried||0)>=2000, poor=enough&&c<75, low=enough&&!poor&&c<90;
        const cls=poor?'bad':(low?'warn':'dim');
        const note=poor?' - '+t('set.srv.comp.poor','poor completion, consider replacing')
                  :(low?' - '+t('set.srv.comp.low','below par'):'');
        comp=` <span class="${cls}" title="${escA(t('set.srv.comp.title','of all articles requested from this server over its lifetime, how many it actually had'))}">· ${t('set.srv.comp','{n}% completion',{n})}${note}</span>`;
      }
    }
    // Effective connections: auto-connections may cap below the configured
    // count (the measured knee - over-asking a provider was slower).
    // A SUSPECT knee is recorded state, not applied state - jobs ignore
    // it until a second probe agrees. Showing it as "auto-tuned to 6"
    // told the user their downloads were capped when they were not.
    //
    // "Auto-tuned" is only an honest label when the tuner MEASURED a
    // knee below what a job would otherwise ask for - and jobs ask for
    // min(global Connections setting, this server's count), not the
    // server's count. A knee sitting AT that ceiling means the ladder
    // ran out of headroom, not that more was slower: a 100-connection
    // xsnews account under a global setting of 32 got a knee of 32 and
    // a row claiming auto-tune had measured 32 as fastest (10 Aug).
    // That case is the global setting's doing, and the row must send
    // the user to the right knob.
    // EXPIRY (conntune::EXPIRE_SECS) is the third exclusion, beside
    // suspect and pinned, and the only one whose cause is the calendar:
    // a knee nothing has re-measured in four re-probe intervals stops
    // capping jobs, so "auto-tuned to 6" would be describing a cap that
    // is no longer in force. This row is the tuner's state surface, so
    // it says what the number WAS instead of going silent.
    const kn0=srvTuned[s.host];
    const tv=(srvAutoConn&&tuneApplies(kn0))?kn0.connections:0;
    const asked0=srvAsked[s.host]||0;
    // dim, not warn: a measured optimum is a fact, not a problem to fix.
    // A pinned server never has its knee applied (the pin is a statement
    // from the person watching the link), so "auto-tuned" would be a lie
    // there - same exclusion the CLI's cap note makes. The global
    // Connections setting still caps a pinned server, so that branch stays.
    let tuneNote='';
    if(tv&&!s.pin_connections&&tv<asked0){
      tuneNote=` · <span class="dim" title="${escA(t('set.srv.tuned.title','auto-connections measured this provider is fastest at {n} sockets: more were slower. Turn off auto-connections (Connection tuning) to use your set value.',{n:tv}))}">${t('set.srv.tuned.short','auto-tuned')}</span>${tuneAgeChip(kn0)}`;
    }else if(srvAutoConn&&kn0&&kn0.connections>0&&!kn0.suspect&&!s.pin_connections
             &&kn0.connections<asked0&&tuneExpired(kn0)&&tuneAgeDays(kn0)!==null){
      tuneNote=` · <span class="dim">${t('set.srv.tuned.old','last measured {n} connections {d}d ago, too old to apply',{n:kn0.connections,d:Math.floor(tuneAgeDays(kn0))})}</span>`;
    }else if(asked0&&asked0<s.connections){
      tuneNote=` · <span class="dim" title="${escA(t('set.srv.capset.title','downloads use at most {n} connections per server, from the Connections setting in Settings; this account allows {m}. Raise Connections to use more of its allowance.',{n:asked0,m:s.connections}))}">${t('set.srv.capset.short','set by Connections')}</span>`;
    }
    const effLimit=(tv&&!s.pin_connections&&tv<asked0)?tv:((asked0&&asked0<s.connections)?asked0:0);
    const connsLabel=effLimit?connText(null,effLimit,s.connections):tn('set.srv.connsN',s.connections,'{n} connection','{n} connections');
    const capNote=capChip(kn0&&kn0.capped, s.connections, Math.floor(Date.now()/864e5));
    // TODO 358 item 14: the kill switch's verdict, read by the daemon
    // from this machine's interface table when the list was fetched (the
    // field carries the dial's own English sentence; the chip is the
    // translated reading of it). Not on a disabled row, which is not
    // dialled anyway.
    const kill=(en&&s.bind_ip_down)?` <span class="bad" title="${escA(t('set.srv.killswitch.title','this server is set to go out from {addr}, and nothing on this machine has that address right now, which usually means the VPN is off. Nothing is sent over your normal connection instead. It starts again by itself once the address is back',{addr:s.bind_ip}))}">· ${t('set.srv.killswitch','kill switch: {addr} is not up, this server is paused',{addr:esc(s.bind_ip)})}</span>`:'';
    return `
    <div class="srvrow" id="srvrow${i}"${en?'':' data-s="opacity:.45"'}>
      <span>${esc(s.host)}:${s.port}${s.tls?` <span class="dim" title="${escA(t('set.srv.tls.title','Encrypted connection to this server'))}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lock"/></svg></span>`:''}${en?'':` <span class="warn">· ${t('set.srv.disabled','disabled')}</span>`}${kill}${s.level>0?` <span class="dim">· ${t('set.srv.fill','fill level {n}',{n:s.level})}</span>`:''}${s.block_account?` <span class="dim" title="${escA(t('set.srv.paid.chip.title','every byte from this server is billed, so nzbfast never sends it traffic of its own: no automatic connection tests, no benchmark traffic, no header scans'))}">· ${t('set.srv.paid.chip','billed per byte')}</span>`:''}${s.group?` <span class="dim">· ${esc(s.group)}</span>`:''}${block}${comp}
        <span class="hint">${esc(connsLabel)}${tuneNote}${capNote}${s.username?' · '+esc(s.username):''}${s.retention_days>0?' · '+t('set.srv.retention','{n}d retention',{n:s.retention_days}):''}</span><span class="hint" id="srvtest${i}"></span></span>
      <label class="srvon" title="${escA(en?t('set.srv.disable.title','Take this server out of the pool without removing it'):t('set.srv.enable.title','Put this server back in the pool'))}"><input type="checkbox"${en?' checked':''} aria-label="${escA(t('set.srv.enable','Enable'))}" data-ev-change="toggle-server" data-change-args="${actArgs(i)}"></label>
      <button class="ghost" title="${escA(t('set.srv.test.title','Connect and authenticate to check this server is reachable'))}" data-act="test-server-row" data-args="${actArgs(i)}">${t('set.srv.test','Test')}</button>
      <button class="ghost" data-act="edit-server" data-args="${actArgs(i)}">${t('set.srv.edit','Edit')}</button>
      <button class="ghost" data-act="delete-server" data-args="${actArgs(i)}">${t('set.srv.remove','Remove')}</button>
    </div>`;}).join('')||`<div class="dim">${t('set.srv.none','no servers configured: add your provider below')}</div>`);
  appendMarkup(document.getElementById('srvlist'), backboneHints());
}

// Zero-network duplication advice: two enabled servers whose hosts
// resolve to the same backbone (the daemon computes it from the oracle's
// alias map) are one network under two brands. A 430 on one means the
// others almost never have the article, so they do not back each other
// up - say so at render time instead of waiting for the click-to-run
// diversity probe to prove it with traffic. Skipped when the user has
// already told us ("Provider network" group set the same on all of
// them), and passive: a dim note, no badge, no toast.

export function backboneHints(){
  const by={};
  srvList.filter(s=>s.enabled!==false&&s.backbone).forEach(s=>{(by[s.backbone]=by[s.backbone]||[]).push(s);});
  return Object.entries(by).filter(([,l])=>{
    if(l.length<2) return false;
    const g=l[0].group;
    return !(g&&l.every(s=>s.group===g));
  }).map(([bb,l])=>{
    const hosts=l.map(s=>esc(s.host)).join(', ');
    return `<div class="hint" data-s="margin-top:8px;display:block">💡 ${
      t('set.srv.samebb','{hosts} look like the same network under different brands ({bb}). When one of them is missing an article, the others almost never have it, so they do not back each other up.',{hosts,bb:esc(bb)})} ${
      t('set.srv.samebb.group','If that is what you want, give them the same Provider network name so they are treated as one source.')} ${
      t('set.srv.samebb.cover','For real coverage, add a server on a different backbone: a subscription or a small block account both work.')} <a href="#" data-act="go-setting-diversity">${
      t('set.srv.samebb.link','Check server diversity')}</a></div>`;
  }).join('');
}

// Per-row connectivity test: connect + authenticate to a saved server and
// show latency + the server's greeting. _testSrv is shared so "Test all"
// reuses it. Password is sent blank - the daemon borrows the stored one,
// so it never leaves the server.
// `remedy` = this was one row's own Test, so the fix may take over the
// screen (open the editor, put the cursor in the field to change). "Test
// all" passes false: five servers each grabbing focus would be chaos.

export async function _testSrv(i, remedy){
  // N-API-03: the row as it was DRAWN, resolved against a fresh read. The
  // daemon borrows the stored password of whatever sits at `index`, so a
  // stale index sent this row's host another provider's password.
  const s=srvDrawn[i]||srvList[i]; if(!s) return {};
  const out=document.getElementById('srvtest'+i);
  if(out){ out.style.color=''; out.textContent=' · '+t('set.srv.test.running','testing…'); }
  const now=await srvNowIndex(srvKey(s),i);
  if(now<0){ if(out) out.textContent=''; return {}; }
  const j=await apiPost('server_test',{index:now, server:{host:s.host,port:s.port,tls:s.tls,
    username:s.username,password:'',connections:s.connections,level:s.level,group:s.group,
    retention_days:s.retention_days}});
  if(out){
    out.style.color=j.status?'var(--ok)':'var(--bad)';
    out.textContent=j.status
      ? ' · ✓ '+(j.latency_ms!=null?t('set.srv.test.ms','{ms} ms',{ms:j.latency_ms})+' · ':'')+(j.greeting||'OK')
      // §G: the daemon now says WHICH kind of refusal this was, and the
      // two have opposite remedies. A capacity cap is not a wrong
      // password: the account is fine and the ask is too big, so
      // sending the user off to re-check credentials was worse than
      // saying nothing.
      : ' · ✗ '+(tErr(j.error)||t('err.failed','failed'))
        +(j.refusal==='capacity' ? ' - '+t('set.srv.test.capacity','your plan will not give this many connections at once. Lower the connection count.')
        : j.refusal==='permanent' ? ' - '+t('set.srv.test.permanent','the server rejected the sign-in. Check the username and password.')
        : '');
  }
  // Capacity is the one refusal with a control to change, so put it on
  // screen with the cursor already in it.
  if(remedy && j.refusal==='capacity'){
    editServer(i);
    const c=/** @type {HTMLInputElement|null} */ (document.getElementById('sv_conns'));
    if(c){ c.scrollIntoView({block:'center',behavior:setSmooth()}); c.focus(); c.select(); }
  }
  return j;
}

export async function testServerRow(i,btn){ await busy(btn,t('busy.testing','Testing…'), ()=>_testSrv(i,true)); }

export async function testAllServers(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  // srvDrawn, so `i` is the row it names: _testSrv reads srvDrawn[i] and
  // writes #srvtest<i>.
  await Promise.all((srvDrawn.length?srvDrawn:srvList).map((s,i)=>_testSrv(i)));
}); }

// The tick is the control AND the state readout, so a failed call has to
// put it back where it was - busy()'s label swap doesn't apply here.

export async function toggleServer(i,on,box){
  box.disabled=true;
  try{
    const now=await srvNowIndex(srvKey(srvDrawn[i]),i);
    if(now<0){ box.checked=!on; return; }
    const j=await api('server_enable',`&value=${now}&value2=${on}`);
    if(!j.status){ box.checked=!on; toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    toast(on?t('toast.srvOn','Server enabled. Back in the pool from the next download.'):t('toast.srvOff','Server disabled: kept in the list, out of the pool from the next download. A download already running keeps the connections it has.'));
    loadSettings();
  } finally { box.disabled=false; }
}

// M19: import servers from SABnzbd / NZBGet configs found on this machine.
//
// THE FOCUS HAND-BACK IS THIS FUNCTION'S AND NOT modalOpen's, and the
// reason is `busy()` two lines down: it DISABLES the button for the
// length of the run, and a disabled element cannot hold focus, so the
// browser has already moved focus to <body> by the time either overlay
// this run can raise (the typed-path askText, the preview panel) records
// where to give it back. `modalClose` then has nothing to hand over -
// it skips <body> on purpose, because that is the top of the document.
// So the hand-back happens HERE, after `busy` has re-enabled the
// control, and only if nothing else has since claimed the keyboard.

export async function importServers(btn){
  await busy(btn,t('busy.scanning','Scanning…'), async()=>{
  let j=await api('import_probe');
  let cands=j.candidates||[];
  if(!cands.length){
    // #46: the scan only knows the stock install locations. When it comes
    // up empty the config may still exist somewhere else (Docker volume,
    // portable install), so offer a typed path before giving up - the
    // probe endpoint has taken one all along.
    const p=await askText({text:t('prompt.importpath','No SABnzbd or NZBGet configuration found in the usual places.\n\nIf yours is somewhere else, paste the full path to the sabnzbd.ini or nzbget.conf file:')});
    if(p===null||!p.trim()) return;
    j=await api('import_probe',`&value=${encodeURIComponent(p.trim())}`);
    cands=j.candidates||[];
    if(!cands.length){
      toast(j.miss==='no_servers'
        ? t('toast.import.noservers','Read that file, but there are no servers in it.')
        : t('toast.import.nofile','No readable file at that path.'), true);
      return;
    }
  }
  let imported=0, declined=0;
  for(const c of cands){
    // GH #86 row 19: an in-page preview panel, not a confirm(). What it
    // shows and why each half of it is there is at askImport().
    if(!await askImport(c)){ declined++; continue; }
    const r=await api('import_apply',`&value=${encodeURIComponent(c.path)}&value2=${c.kind}`);
    if(r.error){ toast(tErr(r.error), true); continue; }
    if(r.warning) toast(r.warning,true);
    imported+=r.added||0;
    toast(t('toast.imported','Imported {n} server(s){skipped}.',
      {n:r.added, skipped:r.skipped?' '+t('toast.imported.skipped','({n} already present)',{n:r.skipped}):''}));
    if(r.speedlimit_kbps){
      imported++;
      toast(t('toast.imported.speedlimit','Imported the speed limit: {kbps} KB/s.',{kbps:r.speedlimit_kbps}));
    }
    // What the categories half did, and what it could not do. Reported
    // separately because the two halves fail independently: a folder the
    // SAB machine had may simply not exist on this one, which is the
    // normal case for a migration between hosts.
    const rc=r.categories||{};
    if(rc.added||rc.folders){
      imported++;
      toast(t('toast.imported.cats','Imported {n} categor(ies) and {f} folder(s).',
        {n:rc.added||0, f:rc.folders||0}));
    }
    for(const f of (rc.folders_failed||[]))
      toast(t('toast.import.catdir','Could not set the folder for "{name}": {err}',
        {name:f.name, err:f.error}), true);
    if((rc.dropped||[]).length)
      toast(t('toast.import.dropped','Not imported from {kind}: {what}',
        {kind:c.kind==='sabnzbd'?'SABnzbd':'NZBGet', what:rc.dropped.join('; ')}));
  }
  if(imported) loadSettings();
  // A declined preview must not be a click that quietly did nothing -
  // that is the failure notePauseCost() records for the old Pause
  // confirm, and with the panel gone from the screen there is otherwise
  // no trace that anything was asked. Say what happened and name the way
  // back: the ⤵ Import button is still there, behind where the panel
  // was, which is this panel's equivalent of #keymodal's keynotice strip.
  else if(declined) toast(t('toast.import.none','Nothing imported. The Import button is still there when you want it.'));
  });
  // Only when the keyboard has nowhere better to be: <body> (the top of
  // the document), or still inside one of the two overlays this run
  // raises. That second case is the usual one and is not obvious -
  // hiding an overlay does not blur its focused child synchronously, so
  // by the time this line runs after the awaits, `activeElement` can
  // still be a button inside a panel that is already display:none.
  const a=document.activeElement;
  const stranded=!a||a===document.body
    ||document.getElementById('impov').contains(a)
    ||document.getElementById('askov').contains(a);
  if(btn && stranded && document.contains(btn)) btn.focus();
}

export function editServer(i){
  _set_srvEditIdx(i);
  _set_srvEditKey(i>=0?srvKey(srvDrawn[i]||srvList[i]):'');
  // connections: 100 is the allowance most providers sell; the grant
  // probe and auto-tune knee trim a provider that grants less, so a big
  // default is free where a small one quietly caps every fast server.
  const s=i>=0?(srvDrawn[i]||srvList[i]):{port:563,tls:true,connections:100,level:0,retention_days:0};
  const put=(id,v)=>/** @type {HTMLInputElement} */ (document.getElementById(id)).value=v;
  put('sv_host',s.host||''); put('sv_port',s.port||563);
  /** @type {HTMLInputElement} */ (document.getElementById('sv_tls')).checked=s.tls!==false;
  put('sv_user',s.username||''); put('sv_pass','');
  /** @type {HTMLInputElement} */ (document.getElementById('sv_pass')).type='password';
  document.getElementById('sv_passhint').textContent=
    i>=0&&s.has_password?t('set.srv.pass.keepHost','stored: leave blank to keep, unless you change the host or port'):t('set.srv.pass.hint',"from your provider's welcome email");
  document.getElementById('sv_reveal').style.display=(i>=0&&s.has_password)?'':'none';
  put('sv_conns',s.connections||100); put('sv_level',s.level||0);
  /** @type {HTMLInputElement} */ (document.getElementById('sv_pin')).checked=!!s.pin_connections;
  put('sv_group',s.group||''); put('sv_ret',s.retention_days||0);
  // Ask what network this hostname is on, for the ghost in the group
  // box. Reset first: the answer depends on WHICH server is being
  // edited (its own name is not suggested back to it), so the previous
  // form's answer never carries over.
  grpSug=null; grpSugHost='';
  /** @type {HTMLInputElement} */ (document.getElementById('sv_group')).placeholder='';
  document.getElementById('sv_groupsug').textContent='';
  groupSuggest();
  put('sv_block',Math.round((s.block_bytes||0)/1e9));
  // The refill affordance only makes sense on a SAVED server with a
  // block configured and bytes already counted against it - a fresh
  // form has no counter to restart.
  const refRow=document.getElementById('sv_blockrefrow');
  if(i>=0&&s.block_bytes>0&&(s.block_used||0)>0){
    refRow.style.display='';
    document.getElementById('sv_blockused').textContent=
      t('set.srv.blockused','block {used} of {total} GB used',
        {used:num((s.block_used||0)/1e9,1),total:(s.block_bytes/1e9).toFixed(0)})
      +' - '+t('set.srv.blockleft','{left} GB left',{left:num((s.block_left||0)/1e9,1)});
  } else refRow.style.display='none';
  /** @type {HTMLInputElement} */ (document.getElementById('sv_paid')).checked=!!s.block_account;
  paidSuggest();
  /** @type {HTMLInputElement} */ (document.getElementById('sv_warm')).checked=!!s.warm_pool;
  document.getElementById('sv_warmres').textContent='';
  // All three are optional and blank means "derive it". Careful with
  // ??: 0 is a REAL answer on two of them ("no limit", "never hang up"),
  // so only null/undefined may become an empty box.
  const opt=v=>v===null||v===undefined?'':String(v);
  put('sv_maxips', opt(s.max_source_ips));
  put('sv_idlerel', opt(s.idle_release_secs));
  put('sv_idlekeep', opt(s.idle_keep));
  showIdleEffective(s.idle_release_effective);
  // M32 route controls. The proxy password never round-trips - the
  // daemon echoes only whether one is stored, same contract as the
  // server password above.
  // §291: the daemon always echoes one of the three names, so there is
  // no blank state to guard - but fall back anyway, or a response from a
  // daemon older than the field would leave the box on whatever the last
  // server showed and the next Save would write it.
  put('sv_family', s.address_family||'auto');
  put('sv_tlsname', s.tls_hostname||'');
  put('sv_bindip', s.bind_ip||''); put('sv_socks', s.socks5||'');
  // TODO 358 item 14: one sign-in pair serves whichever proxy is set,
  // so it loads from the HTTP proxy's echo when that is the one.
  put('sv_httpproxy', s.http_proxy||'');
  const viaHttp=!s.socks5&&!!s.http_proxy;
  put('sv_socksuser', (viaHttp?s.http_proxy_user:s.socks5_user)||''); put('sv_sockspass','');
  document.getElementById('sv_sockspasshint').textContent=
    (i>=0&&(viaHttp?s.has_http_proxy_pass:s.has_socks5_pass))?t('set.srv.proxypass.keep','stored: leave blank to keep, unless you change the proxy address'):'';
  document.getElementById('srvform').style.display='';
  document.getElementById('sv_host').focus();
}

// Suggest the block-account flag on a fill tier, never set it. Level > 0
// is the strongest signal in the config that a server is a paid block -
// that is what tiers are FOR - but it is only a signal: plenty of people
// run a second unlimited backbone at level 1 for completion, and ticking
// this for them would quietly stop nzbfast measuring a server it is free
// to measure. So the editor says what it suspects and leaves the answer
// to the person who reads the bill.

export function paidSuggest(){
  const el=document.getElementById('sv_paidsug');
  if(!el) return;
  const lvl=+/** @type {HTMLInputElement} */ (document.getElementById('sv_level')).value||0;
  const on=/** @type {HTMLInputElement} */ (document.getElementById('sv_paid')).checked;
  el.textContent=(lvl>0&&!on)
    ? t('set.srv.paid.sug','fill tiers are usually paid blocks: turn this on if you pay for this server by the byte')
    : '';
}

// Same shape for the mirror-group box: say what the hostname looks
// like, never fill it in. Servers sharing this name are treated as one
// source, so a 430 from one is taken as a 430 from all - which is a
// saving when they really are the same network and a lost article when
// they are not. The table that knows who resells whom is kept by hand
// and goes out of date on its own schedule, so the page ghosts what it
// thinks and waits to be told it is right.

export let grpSug=null;
    // the daemon's answer: {backbone, suggest, same_as}

export let grpSugHost='';
  // the hostname that answer belongs to

export async function groupSuggest(){
  const hostEl=/** @type {HTMLInputElement|null} */ (document.getElementById('sv_host'));
  if(!hostEl) return;
  const host=hostEl.value.trim();
  if(host!==grpSugHost){
    grpSug=null; grpSugHost=host;
    if(host){
      const j=await api('server_backbone',
        `&value=${encodeURIComponent(host)}&value2=${srvEditIdx}`);
      // The form may have moved on while that was in flight - another
      // server, or another hostname typed over this one. Only an answer
      // to what the box says NOW may be drawn.
      if(!j||!j.status||hostEl.value.trim()!==host) return;
      grpSug=j.suggest?j:null;
    }
  }
  groupSuggestRender();
}

// Draw (or clear) the ghost from the last answer. Split from the fetch
// above so typing in the group box re-renders without asking again.

export function groupSuggestRender(){
  const box=/** @type {HTMLInputElement|null} */ (document.getElementById('sv_group')), el=document.getElementById('sv_groupsug');
  if(!box||!el) return;
  const s=grpSug;
  el.textContent='';
  // Nothing to say, or the field is already answered: a suggestion over
  // the top of a value the user typed is just noise.
  if(!s||box.value.trim()){ box.placeholder=''; return; }
  box.placeholder=s.suggest;
  const line=document.createElement('span');
  line.textContent=s.same_as
    ? t('set.srv.group.sug.same','same network as {host}: brands on one network answer alike',{host:s.same_as})
    : t('set.srv.group.sug','looks like the {name} network: brands on one network answer alike',{name:s.backbone});
  const btn=document.createElement('button');
  btn.className='ghost sm'; btn.type='button';
  btn.textContent=t('set.srv.group.sug.use','Use {name}',{name:s.suggest});
  // The one place the value is ever written, and a person pressed it.
  btn.onclick=()=>{ box.value=s.suggest; groupSuggestRender(); };
  el.appendChild(line);
  el.appendChild(document.createTextNode(' '));
  el.appendChild(btn);
}

// What the blank ("choose for me") fields currently resolve to. Shown
// rather than pre-filled, so the boxes keep meaning "derive it" and a
// later change of provider or address limit re-derives instead of
// freezing today's answer into the config.

export function showIdleEffective(e){
  const el=document.getElementById('sv_idlereleff');
  if(!el) return;
  if(!e){ el.textContent=''; return; }
  if(e.secs===0){ el.textContent=t('set.srv.idlerel.off','never hangs up'); return; }
  let s=t('set.srv.idlerel.eff','now: hangs up after {s}s, keeping {k}',{s:e.secs,k:e.keep});
  // The one combination worth flagging: on an address-limited account,
  // keeping any connection at all leaves the account occupied, so a
  // non-zero floor quietly defeats the hang-up the user just asked for.
  if(e.tight_ips&&e.keep>0)
    s+=' · '+t('set.srv.idlerel.capwarn','this account limits addresses, so keeping any will not free it for your other machines');
  el.textContent=s;
}

// Advanced: reveal the stored cleartext password so it can be copied to
// another instance. The server list masks it; this is the explicit ask.
// §96.5: the user bought a new block - restart the used counter at
// zero. The counter belongs to the ACCOUNT, and one hostname may carry
// two, so the row index rides along with the host and the daemon
// refuses the pair if they disagree; the lifetime usage history is
// kept, only the block's baseline moves.

export async function blockRefilled(btn){ await busy(btn,t('busy.saving','Saving…'), async()=>{
  const s=srvEditIdx>=0?(srvDrawn[srvEditIdx]||srvList[srvEditIdx]):null;
  if(!s||!s.host) return;
  if(!confirm(t('set.srv.blockref.confirm','Restart the used counter for {host} at zero? Do this after buying a new block - the usage history is kept.',{host:s.host}))) return;
  // N-API-03: two block accounts may share one host, which is all the
  // daemon checks, so the index must be the account the editor shows.
  const now=await srvNowIndex(srvEditKey||srvKey(s),srvEditIdx); if(now<0) return;
  const j=await api('server_block_refilled',`&value=${encodeURIComponent(s.host)}&index=${now}`);
  if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
  toast(t('toast.blockref','Block counter restarted at zero.'));
  document.getElementById('sv_blockrefrow').style.display='none';
  loadSettings();
}); }

export async function revealServerPass(){
  if(srvEditIdx<0) return;
  const now=await srvNowIndex(srvEditKey,srvEditIdx); if(now<0) return;
  const j=await api('server_secret',`&value=${now}`);
  if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
  const el=/** @type {HTMLInputElement} */ (document.getElementById('sv_pass'));
  el.value=j.password||''; el.type='text';
  document.getElementById('sv_reveal').style.display='none';
}

export function srvFormData(){
  const g=id=>/** @type {HTMLInputElement} */ (document.getElementById(id)).value.trim();
  return { host:g('sv_host'), port:+g('sv_port')||563,
    tls:/** @type {HTMLInputElement} */ (document.getElementById('sv_tls')).checked,
    username:g('sv_user'), password:/** @type {HTMLInputElement} */ (document.getElementById('sv_pass')).value,
    connections:+g('sv_conns')||100, level:+g('sv_level')||0,
    pin_connections:/** @type {HTMLInputElement} */ (document.getElementById('sv_pin')).checked,
    group:g('sv_group'), retention_days:+g('sv_ret')||0,
    block_bytes:(+g('sv_block')||0)*1e9,
    block_account:/** @type {HTMLInputElement} */ (document.getElementById('sv_paid')).checked,
    warm_pool:/** @type {HTMLInputElement} */ (document.getElementById('sv_warm')).checked,
    // Send the empty box AS an empty string, which the daemon reads as
    // "unset, derive it". NOT `||0` like the fields above: on these,
    // zero is a deliberate answer ("no address limit", "never hang up")
    // and is not what a blank box means, so coercing would turn "choose
    // for me" into "hold connections open forever" the first time
    // anyone opened this form.
    max_source_ips:intOrBlank(g('sv_maxips')),
    idle_release_secs:intOrBlank(g('sv_idlerel')),
    idle_keep:intOrBlank(g('sv_idlekeep')),
    address_family:g('sv_family'),
    tls_hostname:g('sv_tlsname'),
    bind_ip:g('sv_bindip'), socks5:g('sv_socks'),
    socks5_user:g('sv_socksuser'),
    // Not trimmed: a proxy password may legitimately start or end with
    // a space, and blank means "keep the stored one" either way.
    socks5_pass:/** @type {HTMLInputElement} */ (document.getElementById('sv_sockspass')).value,
    // TODO 358 item 14. The same sign-in pair rides along under the HTTP
    // proxy's keys; the daemon stores it only on the proxy whose address
    // box is filled, and refuses a save that fills both.
    http_proxy:g('sv_httpproxy'),
    http_proxy_user:g('sv_socksuser'),
    http_proxy_pass:/** @type {HTMLInputElement} */ (document.getElementById('sv_sockspass')).value };
}

// '' for a blank or non-numeric box (the daemon clears the key), the
// number otherwise - including 0. NOT named num(): that is the page's
// locale-aware num(v,d) formatter, and a second top-level declaration
// hoists over it and strips the decimals off every size and speed.

export function intOrBlank(v){ return v===''||isNaN(+v) ? '' : Math.max(0,Math.floor(+v)); }

export async function saveServer(btn){ await busy(btn,t('busy.saving','Saving…'), async()=>{
  let index=srvEditIdx;
  if(index>=0){ index=await srvNowIndex(srvEditKey,srvEditIdx); if(index<0) return; }
  const j=await apiPost('server_save',{index, server:srvFormData()});
  if(!j.status){ toast(tErr(j.error)||t('err.rejected','rejected'), true); return; }
  // Q5 (30 Nov 2026): a blank password box keeps a stored secret only
  // for the destination it was saved for. The daemon names what it did
  // NOT carry over a moved host/port or proxy address, and the user is
  // told here, at the save, rather than by the next failed sign-in.
  const nk=Array.isArray(j.secrets_not_kept)?j.secrets_not_kept:[];
  toast([t('toast.srvSaved','Server saved: applies from the next download.'),
    ...(nk.includes('password')?[t('srv.pwNotKept','The host or port changed, so the saved password was not kept. Edit the server and type the password again.')]:[]),
    ...(nk.includes('proxy_password')?[t('srv.proxyPwNotKept','The proxy address changed, so the saved proxy password was not kept. Edit the server and type it again.')]:[])
  ].join(' '), nk.length>0);
  document.getElementById('srvform').style.display='none';
  loadSettings();
}); }

export async function testServer(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  // N-API-03: resolve the edited server first, as saveServer does - a
  // blank password borrows the stored one at `index`. -1 is a new server.
  let index=srvEditIdx;
  if(index>=0){ index=await srvNowIndex(srvEditKey,srvEditIdx); if(index<0) return; }
  const j=await apiPost('server_test',{index, server:srvFormData()});
  if(j.status) toast(t('toast.connected','Connected: {greeting}',{greeting:j.greeting||'OK'}));
  else toast(t('toast.connfail','Connection failed: {err}',{err:tErr(j.error)||t('err.unknown','unknown error')}), true);
}); }

// TODO 312 item 2: measure what ONE connection to this server carries,
// and say what fleet that carry implies for this line.
//
// It REPORTS. Nothing here applies anything, and the daemon side keeps
// nothing either - the panel exists so a user on a slow-per-connection
// route can SEE the gap between what their line wants and what the cap
// allows, which until now was visible only in the source. What we then
// spend on the strength of it is a separate decision (TODO 275 item 1
// part 3).
//
// Confirmed before it runs, always. It is the one control in this
// editor that spends the user's bandwidth and occupies real provider
// connections, so it must never be reachable by accident - and on an
// account that bills every byte the confirm says so in those words
// rather than leaving them to infer it.
// `withOff` is the opt-in for a switched-off row, offered by
// `carryOffNote` below in the panel rather than sitting on the card, so
// it only appears when there is something to opt into. It rides in the
// request BODY and not as a query parameter, because this door is
// reached through `apiPost`, which builds exactly `/api?mode=<mode>`
// and has no query string to add a flag to; `carry_refusal` in
// `api/servers.rs` says the same at its own end.
//
// The confirm is asked again on that second run, and deliberately: the
// first one was refused before anything was dialled, so the run that
// actually spends the user's allowance is this one, and on a metered
// account it is the one the billing sentence is about.

export async function measureCarry(btn,withOff){
  const host=/** @type {HTMLInputElement} */ (document.getElementById('sv_host')).value.trim();
  if(!host){ toast(t('toast.carrynohost','Enter the server address first.'), true); return; }
  const metered=/** @type {HTMLInputElement} */ (document.getElementById('sv_paid')).checked;
  const ask=metered
    ? t('confirm.carry.metered','Measure the speed of one connection to {host}?\n\nThis downloads for a few seconds using real connections. You have marked this account as one where every byte is billed, so the test will be charged to it.',{host})
    : t('confirm.carry','Measure the speed of one connection to {host}?\n\nThis downloads for a few seconds using real connections, so it uses a little of your allowance. Nothing is changed by it.',{host});
  if(!confirm(ask)) return;
  await busy(btn,t('busy.measuring','Measuring…'), async()=>{
    const out=document.getElementById('sv_carryres');
    out.textContent=t('set.srv.carry.running','Measuring - this takes about a quarter of a minute.');
    // N-API-03: same resolve as testServer, for the same borrowed password.
    let index=srvEditIdx;
    if(index>=0){ index=await srvNowIndex(srvEditKey,srvEditIdx); if(index<0){ out.textContent=''; return; } }
    const j=await apiPost('server_carry',{index, server:srvFormData(), include_off:!!withOff});
    if(!j.status){
      // Two of the daemon's answers are REFUSALS and not failures, and
      // each names itself on the response so this panel can say what
      // happens next instead of red-toasting a sentence the user cannot
      // act on. Both are drawn IN the panel: a toast that names a fix
      // and then disappears is the wrong shape for either, and the
      // switched-off one carries a control that has to stay put to be
      // clicked.
      if(j.server_off){ mountMarkup(out, carryOffNote(j.host||host)); return; }
      // Not escapable, unlike the switch: the daemon refuses this one
      // outright, because an opt-in here would be an opt-in to making
      // the running job slower. And it does NOT promise "when the
      // download finishes" - the daemon's signal is raised by the
      // post-processing ticket as well as by the runner, so unpacking
      // and repair keep it up and that promise would come due early.
      if(j.downloading){
        mountMarkup(out, `<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`);
        return;
      }
      // Every other refusal is worth reading here, and the commonest is
      // not an error at all: an install with no finished downloads has
      // no articles this server can be measured with, and the daemon
      // says so in those words rather than inventing a probe population.
      out.textContent='';
      toast(tErr(j.error)||t('err.failed','failed'), true);
      return;
    }
    out.textContent=carryText(j);
  });
}

// Name the server this run did not test, and offer to test it - the
// same job `offerOff` does for the diversity card, and the daemon
// deliberately reused that door's `include_off` spelling so the two
// read as one question. Its own key and not `div.offnote` /
// `div.includeoff`: those are about a LIST and their translations are
// plural (French answers "Les inclure"), which is wrong over one row.

export function carryOffNote(host){
  return `<span>${esc(t('set.srv.carry.off','Switched off, so not tested: {host}.',{host}))} <a href="#" data-act="server-carry-off">${
    esc(t('set.srv.carry.includeoff','Include it in the check'))}</a></span>`;
}

export function carryWithOff(a){ measureCarry(a,true); return false; }

// The sentence under the Measure button. Split out from the handler so
// the wording is one thing to read, and so the three cases it has to
// tell apart stay visible: no sockets granted, a carry that scales, and
// a carry that does not.

export function carryText(j){
  // A provider that granted nothing is a finding, not a failure - the
  // account is full from somewhere else, or the plan allows fewer
  // connections than this row claims. It is also the one case with no
  // carry to divide, so it is answered first and on its own.
  if(j.granted_none) return t('set.srv.carry.none','This server accepted no connections at all, so there was nothing to measure. That usually means the account is already in use somewhere else, or your plan allows fewer connections than the box above asks for.');
  const per=fmtRate((j.carry_bps||0)/1e6);
  const parts=[t('set.srv.carry.per','About {rate} per connection.',{rate:per})];
  // What the fleet arithmetic would make of it - only ever shown with
  // a line reading to divide, and only when the two numbers actually
  // differ. `implied_fleet` comes back 0 when the carry is meeting the
  // plan the sizing already makes, which is the case where there is
  // nothing to report and a number would read as a complaint.
  if(j.implied_fleet>0 && j.fleet_now>0){
    parts.push(t('set.srv.carry.fleet','At that speed your line would want about {want} connections in total to fill it. nzbfast is using {now}.',{want:j.implied_fleet,now:j.fleet_now}));
    // Same rule as the whyslow fleet receipts (`anchorSrcLbl` above):
    // this arithmetic divides by a line ceiling that may be a figure
    // the user typed rather than one anything measured, so it says so
    // rather than leaving that to the API response nobody reads.
    const carryAnchorLbl=anchorSrcLbl(j.anchor_src);
    if(carryAnchorLbl) parts.push(t('set.srv.carry.anchor','Line ceiling: {src}.',{src:carryAnchorLbl}));
    // TODO 312 item 1 put the fleet cap in Settings, so this sentence
    // no longer sends the reader to the env var that field replaced -
    // which a NAS, Docker or installer user may have no practical way
    // to set, and which is exactly the regime this panel was built for
    // (GH #62). "Total connections across all servers" applies from the
    // NEXT download with no restart; the per-server pin is the designed
    // escape for one route, and `get/fleet.rs` names both in its own
    // log line. The env var is not mentioned: it needs a restart, it
    // does nothing this field cannot, and naming it here is what put
    // the reader in the wrong place to begin with.
    if(j.implied_fleet>j.fleet_max)
      parts.push(t('set.srv.carry.capped','It will not go above {max} on its own. To go higher, set "Total connections across all servers" in Settings to the number you want - the new number applies from the next download, with no restart. To lift it for this server alone, turn on "Use exactly this many" in this editor.',{max:j.fleet_max}));
  }
  // The half a single number cannot tell you, and the half that decides
  // whether the figure above is worth acting on: doubling the
  // connections either doubled the total or did nothing.
  if(j.scaling==='per_connection') parts.push(t('set.srv.carry.scales','Twice as many connections carried twice as much, so more connections here would go faster.'));
  else if(j.scaling==='line') parts.push(t('set.srv.carry.flat','Twice as many connections carried no more in total, so your line or the route to this server is already full and extra connections would not help.'));
  else if(j.scaling==='mixed') parts.push(t('set.srv.carry.partly','Twice as many connections carried somewhat more, so there is a little left to gain here but not a lot.'));
  // Option (c) of the single-server rung decision: when only one rung
  // could run - an account allowing so few connections that a halved
  // rung would collide with the two-socket floor - the silence is made
  // explicit rather than left to be read as a verdict.
  else if(j.scaling==='unknown' && (j.rungs||[]).length<2) parts.push(t('set.srv.carry.onerung','Whether more connections would help could not be tested, because this account allows too few connections to compare two sizes.'));
  // TODO 312 item 6(e): the same quantity as it was actually lived,
  // beside the one this test just measured. `live_carry_bps` is what a
  // socket carried during the last real download - the persisted form
  // of whyslow's `fleet_carry_bps`, same division by the sockets that
  // were dialling - and the two were only ever visible on separate
  // screens, one of which (the whyslow panel) cannot be on screen while
  // this reading exists at all, because the probe refuses to run while
  // a download is going.
  //
  // NAMING THE HOST IS THE WHOLE POINT AND NOT DECORATION. The live
  // figure is a property of the LINE, averaged over every socket every
  // server had open; this test drove ONE server under better
  // conditions. On a multi-server install they are not the same
  // quantity, and a sentence that put two bare numbers together would
  // quietly claim they were. Naming the scope of each is what makes the
  // comparison honest, and it is why this cannot reuse
  // `diag.receipts.fleet.carry`: that key is the whyslow panel's, it
  // names no host, and its placeholders are a rate and an implied
  // fleet.
  //
  // "at their best" is not hedging either: the banked number is a MAX
  // over the run (`pool::linecap`'s tick takes `fetch_max`), so a test
  // reading BELOW it is the interesting case and the reader cannot see
  // that without knowing which end of the run they are being shown.
  //
  // No implied fleet for the live number. That sentence is whyslow's,
  // it is already printed on the download it belongs to, and a second
  // "your line would want N" here would read as a rival recommendation
  // from the same panel.
  if(j.live_carry_bps>0) parts.push(t('set.srv.carry.live','Your last download\'s connections carried about {live} each at their best, counting every server together. This test measured {host} on its own.',{live:fmtRate(j.live_carry_bps/1e6),host:j.host||''}));
  // Say what it cost, every time. This is the one control in Settings
  // that spends the user's allowance.
  if(j.bytes>0) parts.push(t('set.srv.carry.used','Used {size}.',{size:fmtBytes(j.bytes)}));
  return parts.join(' ');
}

// §36: measure whether keeping connections open helps THIS server, on
// this link. Only ever ticks the box on a result the samples support -
// an inconclusive answer leaves it off, because a link we cannot
// separate is one where pooling earns nothing.

export async function benchWarm(btn){ await busy(btn,t('busy.measuring','Measuring…'), async()=>{
  const host=/** @type {HTMLInputElement} */ (document.getElementById('sv_host')).value.trim();
  if(!host){ toast(t('toast.warmnohost','Enter the server address first.'), true); return; }
  const j=await api('warm_bench',`&host=${encodeURIComponent(host)}`);
  const out=document.getElementById('sv_warmres');
  if(!j.status){
    out.textContent='';
    toast(tErr(j.error)||t('err.failed','failed'), true);
    return;
  }
  out.textContent=j.detail||'';
  if(j.recommend_on){
    /** @type {HTMLInputElement} */ (document.getElementById('sv_warm')).checked=true;
    toast(t('toast.warmOn','Worth keeping open: ticked it for you. Save to apply.'));
  }else{
    /** @type {HTMLInputElement} */ (document.getElementById('sv_warm')).checked=false;
    toast(t('toast.warmOff','No measurable gain on this link: left it off.'));
  }
}); }

export async function delServer(i,btn){
  const s=srvDrawn[i]; if(!s) return;
  if(!confirm(t('confirm.delsrv','Remove {host}? Downloads stop using it from the next job.',{host:s.host}))) return;
  await busy(btn,'…', async()=>{
    const now=await srvNowIndex(srvKey(s),i); if(now<0) return;
    const j=await api('server_delete',`&value=${now}`);
    if(!j.status){ toast(tErr(j.error)||t('err.rejected','rejected'), true); return; }
    toast(t('toast.srvRemoved','Server removed.')); loadSettings();
  });
}

// Index maintenance (M16): metadata re-download / full db wipe.

export let lastSample=performance.now(), targetSpeed=0, shownSpeed=0, speedSuffix='';

export function _set_lastSample(__v){ return (lastSample = __v); }

export function _set_targetSpeed(__v){ return (targetSpeed = __v); }

export function _set_shownSpeed(__v){ return (shownSpeed = __v); }

export function _set_speedSuffix(__v){ return (speedSuffix = __v); }


// Smoothed fractional scroll offset shared by all scrolling charts.
// Chases the raw (now-lastSample)/PERIOD phase instead of tracking it
// directly: sample arrivals jitter with API latency, and each arrival
// shifts the history one slot - the -1 rebase in tick() plus this
// low-pass keep the glide continuous through early, late, and skipped
// samples alike.

export let chartFrac=0;

export function _set_chartFrac(__v){ return (chartFrac = __v); }

export function renderSpeedNumber(){
  const el=document.getElementById('speed');
  const inBar=document.body.classList.contains('speed-in-bar');
  const p=rateParts(shownSpeed);
  mountMarkup(el, `${num(p.v,1)} <small>${p.u}${inBar?'':speedSuffix}</small>`);
  document.getElementById('spdPill')?.classList.toggle('is-paused', !!speedSuffix);
  renderSpeedEquiv();
}

// Shown only while something is actually moving, and only when the hero
// is reading in bytes - with the page already set to bits this would be
// the headline number a second time, to two fewer figures.
// targetSpeed, not shownSpeed: the tween is still gliding down for a
// second after a job ends, and the line should go when the download
// does, not trail it.

export let lastSessionBytes=0, lastDiskHost=null, lastSysArgs=null, lastFreeHtml='';

export function _set_lastSessionBytes(__v){ return (lastSessionBytes = __v); }

export function _set_lastDiskHost(__v){ return (lastDiskHost = __v); }

export function _set_lastSysArgs(__v){ return (lastSysArgs = __v); }

export function paintQueueFree(){
  const ql=document.getElementById('qleft'), qlt=document.getElementById('qleftTxt');
  if(ql && qlt){
    const totLeft=parseFloat(lastQ&&lastQ.mbleft)||0;
    const runLeft=lastQ&&lastQ.mbleft_runnable!=null?(parseFloat(lastQ.mbleft_runnable)||0):totLeft;
    const showLeft=runLeft>0?runLeft:totLeft;
    // GiB, like the Size and Left columns under it: the header used to
    // print the same bytes as "10.09 GB" above a row reading "9.40 GiB".
    qlt.textContent=lastQ?(showLeft>0?fmtMB(showLeft):'0 '+unit('GiB'))+' '+t('queue.left.sfx','left'):'';
    if(lastQ&&runLeft>0&&totLeft>runLeft+0.01){
      ql.title=`${fmtMB(totLeft)} ${t('queue.left.sfx','left')} (${fmtMB(totLeft-runLeft)} ${t('status.paused','paused')})`;
    } else {
      ql.removeAttribute('title');
    }
  }
  // Free space lives in the footer summary, right after RAM; this only
  // works out the text, tone and tooltip, then asks the summary to repaint.
  const H=lastDiskHost;
  let txt='', cls='', title='';
  if(H && H.disk_total_bytes){
    const fb=H.disk_free_bytes||0, pct=100*fb/H.disk_total_bytes;
    // bad when the disk cannot hold what is still queued (or is under
    // 25 GB). warn when it could not hold it twice over - room for the
    // archive and what unpacks out of it - or is under 50 GB. A low
    // PERCENTAGE alone says nothing: 70 GB free on a big array read
    // "low space" over a 10 GB queue it holds seven times. The tooltip
    // still gives the percentage.
    const leftBytes=(parseFloat(lastQ&&lastQ.mbleft)||0)*1048576;
    // With nothing queued, nothing is blocked yet: the same low figure is
    // a heads-up (amber), not a fault (red). The hold banner above the
    // list is what speaks when space actually stops a download.
    cls=(fb<25e9||(leftBytes>0&&fb<leftBytes))?'bad':(fb<Math.max(50e9,2*leftBytes)?'warn':'');
    if(cls==='bad' && !(leftBytes>0)) cls='warn';
    // GiB, the unit of every size in this card, so "left" and "free"
    // compare at a glance.
    const gib=b=>fmtMB(b/1048576);
    txt=gib(fb)+' '+t('queue.free.sfx','free')+(cls?' · '+t('res.lowspace','low space'):'');
    title=gib(fb)+' '+t('queue.free.of','free of')+' '+gib(H.disk_total_bytes)+' ('+pct.toFixed(1)+'%)'+(H.disk_path?' '+t('queue.free.on','on')+' '+H.disk_path:'');
  } else if(lastQ && lastQ.diskspace1!=null){
    const freeGB=parseFloat(lastQ.diskspace1)||0;
    cls=freeGB<25?'bad':'';
    txt=t('queue.free','{gb} GB free',{gb:freeGB.toFixed(1)})+(cls?' · '+t('res.lowspace','low space'):'');
    title=t('queue.free.title','Free space on the download disk.');
  }
  const html=txt?`<span class="sysfree${cls?' '+cls:''}" title="${escA(title)}">${esc(txt)}</span>`:'';
  if(html!==lastFreeHtml){ lastFreeHtml=html; if(lastSysArgs) updateSysSummary(...lastSysArgs); }
}

export function renderSpeedEquiv(){
  const el=document.getElementById('speedEquiv');
  const eq = (!UNIT_BITS && targetSpeed>0) ? bitsEquivalent(shownSpeed) : '';
  const s = eq ? t('hero.equiv','about {n}', {n:eq}) : '';
  if(el && el.textContent!==s) el.textContent=s;
  const sm=document.getElementById('spdMain');
  if(sm){
    const parts=[t('hero.throughput','Throughput')];
    if(s) parts.push(s);
    parts.push(`${t('tile.downloaded','Downloaded')} ${gb(lastSessionBytes)} ${unit('GB')}`);
    const tip=parts.join(' · ');
    sm.title=tip;
    if(document.body.classList.contains('speed-in-bar')){
      const ls=document.getElementById('limitSel');
      if(ls) ls.title=tip+' · '+t('hdr.limit.title','Speed limit');
    }
  }
}

// The early start's own live figure, and the key to its green trace on
// the chart. Both jobs are hidden behind one headline number otherwise:
// the hero reports the ACTIVE job's rate, and on the night this was
// built that number was ~1 MB/s while a second pipeline pulled 68.8.
//
// Off the last sample rather than off a tween of its own - it is a
// second reading of the same chart, and two glides on one card
// disagreeing by a frame is worse than a figure that steps once a
// second. Empty (its row reserved in CSS) whenever nothing is
// prefetching, which is most of the time.

export function renderPrefetchNow(){
  const el=document.getElementById('pfNow'); if(!el) return;
  const v=pfHist.length?pfHist[pfHist.length-1]:0;
  const s = v>0 ? t('hero.prefetch','early start · {r}', {r:fmtRate(v)}) : '';
  if(el.dataset.s===s) return;
  el.dataset.s=s;
  mountMarkup(el, s ? `<span class="u-c-ok">\u25cf</span> ${esc(s)}` : '');
  el.title = s ? t('hero.prefetch.title','A second download is running on servers the active job cannot use - the green line on the chart. Its progress is banked against the queued job it belongs to.') : '';
}

// A canvas inside a collapsed card, an inactive tab or a hidden pane has
// no layout box: drawing it is invisible work that also keeps the glide
// loop re-fitting a 0x0 bitmap every frame. offsetParent is null for
// `display:none` ancestry (and for fixed-position elements, which these
// are not).
function chartPainted(id){
  const el=document.getElementById(id);
  return !!(el && el.offsetParent!==null);
}

export function drawAllCharts(frac){
  // One broken chart must not block the other two, but silence is how a
  // permanently blank chart goes unnoticed, so each arm says what failed.
  if(chartPainted('speedChart')){
    try{ drawSpeed(frac); }catch(e){ console.error('[charts]', e); }
  }
  if(chartPainted('provChart') && rowOrder.length){
    try{ drawStacked(document.getElementById('provChart'),rowOrder,provLive?frac:0); }catch(e){ console.error('[charts]', e); }
  }
  if(chartPainted('resChart')){
    try{ drawRes(resLive?frac:0); }catch(e){ console.error('[charts]', e); }
  }
}

// A chart wrapper is sized in CSS, but a canvas BITMAP only catches up
// inside fit(), which runs in the draw functions. So anything that changes
// a wrapper's height must redraw, or the browser is left stretching the
// old bitmap into the new box.
//
// Dragging a grip did exactly that: pointermove set style.height and
// nothing redrew. With a download running the rAF loop happened to cover
// four of the charts, but it is gated on speedHist.length>1, so on an idle
// daemon NOTHING redrew for the whole drag and every chart smeared until
// the ResizeObserver debounce fired 250 ms after release.
//
// Coalesced to one frame, so a drag costs one redraw per frame rather than
// one per pointermove. `chartFrac` and not 0: the rAF loop is drawing with
// that phase, and a redraw at 0 fights it and jitters the line sideways.

export let redrawQ=0;

export function _set_redrawQ(__v){ return (redrawQ = __v); }

