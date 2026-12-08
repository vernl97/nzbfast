// Dashboard module: servers-diag (auto-modularized from web/dashboard.html)
import { appendMarkup, applySafeCssDecl, el as domEl, mountMarkup, setChildren } from '../shared/dom.js';
import { getSndOn, note, sndPrefs } from '../shared/sound.js';
import { LOOK_KEYS, loadLookControls, setTheme } from './appearance.js';
import { drawRes, drawSpeed, drawStacked, fmtBytes, fmtClock, fmtEta, fmtMB, heroHist, live, pollIdxStats, provLive, resLive, tick } from './charts.js';
import { UNIT_BITS, actArgs, api, bitsEquivalent, busy, esc, fmtRate, gb, lastQ, manualUrl, mustOk, num, pfHist, provSortSecs, rateParts, rowOrder, setHtml, t, tErr, tn, unit } from './core.js';
import { IDX_ON, LOCALE, LOCALES } from './env.js';
import { anchorSrcLbl } from './indexer-logs.js';
import { _set_srvDrawn, _set_srvEditIdx, _set_srvEditKey, adEnabled, fillVoices, notifyOn, paintSndBtn, renderSndEvents, sndSpdUI, srvAutoConn, srvDrawn, srvEditIdx, srvEditKey, srvKey, srvList, srvTuned, toast } from './ladder-sounds.js';
import { cardLabel, cleanTitleEnabled, connText, footSys, hideCard, layoutPrefs, renderLayoutTip, setDashTab, setDense, updateSysSummary } from './layout.js';
import { askImport, askText } from './modals.js';
import { _set_navReady, _set_navRouting, _set_remoteLoaded, apiPost, escA, loadSettings, navReady, noteServerConfig, remoteLoaded, renderSignoutPill, setCfg, setGoCard, setGoGroup, setSmooth, setView, srvAsked, srvNowIndex, syncDependentRows, tuneAgeChip, tuneAgeDays, tuneApplies, tuneExpired } from './settings.js';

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
export function renderSetup(c){
  const g=document.getElementById('setupGrid'); if(!g||!c) return;
  const cell=(k,v)=>`<div><div data-s="color:var(--dim);font-size:var(--fs-sm)">${k}</div><div data-s="margin-top:3px;word-break:break-word">${v}</div></div>`;
  const conns=c.auto_connections
    ? t('setup.conns.auto','Auto-tuned per provider')
    : t('setup.conns.manual','Manual · up to {n}/provider',{n:c.connections||'-'});
  // Indexing is the one optional subsystem that is OFF on a new install
  // AND takes its own name off the page when it is: body.noidx hides the
  // Browse card, the wall pill and the wall, so a dashboard with it off
  // holds no word for the feature anywhere. §183 item 2 - a tester on
  // 1.1.5 found the switch only by going looking in Settings, which is
  // the state most new installs are in.
  //
  // This strip is where that belongs, and the header is not. A config
  // summary states facts, so "Off" reads here exactly like the "Update
  // notices · Off" cell beside it: one row in a list of rows, no colour,
  // nothing to act on and nothing to dismiss. Switched off is not a
  // fault, and a header pill saying so on every page load for someone
  // who chose off is furniture inside a day - the same rule the
  // provider row's drops/held chips are written to, where a healthy run
  // stays quiet.
  //
  // The value is a link and the other cells' are not, for a reason that
  // holds only here: every other fact names something the reader
  // already understands - a folder, a count, an API key. Someone who
  // does not know what indexing IS has nowhere else on this page to
  // find out, so the one row that says the word also opens the card
  // that explains it (and that card is an explanation ending in a
  // switch, not a switch on its own).
  const idxN=(c.index_groups||[]).length;
  const idxState=!IDX_ON ? t('setup.off','Off')
    : idxN ? tn('setup.idx.groups',idxN,'On · {n} newsgroup','On · {n} newsgroups')
           : t('setup.idx.nogroups','On · nothing chosen yet');
  mountMarkup(g, [
    cell(t('setup.k.conns','Connections'),conns),
    cell(t('setup.k.providers','Providers'),tn('setup.providersN',(c.servers||[]).length,'{n} server','{n} servers')),
    cell(t('setup.k.out','Downloads'),esc(c.out_dir||'-')),
    cell(t('setup.k.watch','Watch folder'),esc(c.watch||'-')),
    cell(t('setup.k.api','Remote API'),c.has_apikey?t('setup.api.on','key set'):t('setup.api.off','open on LAN')),
    cell(t('setup.k.index','Indexing'),
      `<a href="#" data-act="d_goSetting_138">${esc(idxState)}</a>`),
    cell(t('setup.k.updchecks','Update notices'),c.update_checks?t('setup.on','On'):t('setup.off','Off')),
  ].join(''));
}

// Fetch config once for the main-page strip (config rarely changes; a
// settings edit re-renders it via loadSettings).
export async function loadSetup(){
  const c=((await api('get_config')).config||{}).nzbfast;
  // Also the main page's only source for the auto-tune state: the
  // Providers card explains a capped connection count, and a user who
  // never opens Settings must still get that explanation.
  if(c){ noteServerConfig(c); renderSetup(c); }
}

// Server editor.
// The LIFETIME cap ledger, which is a different job from the Providers
// row's: that one answers "what is happening now" and takes a session
// window, so a cap the provider lifts next week stops haunting it. This
// one is evidence for a support ticket - "capped on 14 of the last 20
// days" is the sentence that gets a provider to look - and it belongs
// where somebody has come looking for it, not on the card everybody
// sees. Written only off capacity-classified refusals
// (conntune::note_capped).
//
// A function of (ledger, connections, today) so it can be exercised
// without a browser: `web/capchip_test.js` runs it over the ledger
// shapes below, which is how a page that throws on the commonest one of
// them stops shipping.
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
      <label class="srvon" title="${escA(en?t('set.srv.disable.title','Take this server out of the pool without removing it'):t('set.srv.enable.title','Put this server back in the pool'))}"><input type="checkbox"${en?' checked':''} aria-label="${escA(t('set.srv.enable','Enable'))}" data-ev-change="d_toggleServer_139" data-change-args="${actArgs(i)}"></label>
      <button class="ghost" title="${escA(t('set.srv.test.title','Connect and authenticate to check this server is reachable'))}" data-act="d_testServerRow_140" data-args="${actArgs(i)}">${t('set.srv.test','Test')}</button>
      <button class="ghost" data-act="d_editServer_141" data-args="${actArgs(i)}">${t('set.srv.edit','Edit')}</button>
      <button class="ghost" data-act="d_delServer_142" data-args="${actArgs(i)}">${t('set.srv.remove','Remove')}</button>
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
      t('set.srv.samebb.cover','For real coverage, add a server on a different backbone: a subscription or a small block account both work.')} <a href="#" data-act="d_goSetting_20">${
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
    const c=document.getElementById('sv_conns');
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
  const put=(id,v)=>document.getElementById(id).value=v;
  put('sv_host',s.host||''); put('sv_port',s.port||563);
  document.getElementById('sv_tls').checked=s.tls!==false;
  put('sv_user',s.username||''); put('sv_pass','');
  document.getElementById('sv_pass').type='password';
  document.getElementById('sv_passhint').textContent=
    i>=0&&s.has_password?t('set.srv.pass.keepHost','stored: leave blank to keep, unless you change the host or port'):t('set.srv.pass.hint',"from your provider's welcome email");
  document.getElementById('sv_reveal').style.display=(i>=0&&s.has_password)?'':'none';
  put('sv_conns',s.connections||100); put('sv_level',s.level||0);
  document.getElementById('sv_pin').checked=!!s.pin_connections;
  put('sv_group',s.group||''); put('sv_ret',s.retention_days||0);
  // Ask what network this hostname is on, for the ghost in the group
  // box. Reset first: the answer depends on WHICH server is being
  // edited (its own name is not suggested back to it), so the previous
  // form's answer never carries over.
  grpSug=null; grpSugHost='';
  document.getElementById('sv_group').placeholder='';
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
  document.getElementById('sv_paid').checked=!!s.block_account;
  paidSuggest();
  document.getElementById('sv_warm').checked=!!s.warm_pool;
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
  const lvl=+document.getElementById('sv_level').value||0;
  const on=document.getElementById('sv_paid').checked;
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
  const hostEl=document.getElementById('sv_host');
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
  const box=document.getElementById('sv_group'), el=document.getElementById('sv_groupsug');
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
  const el=document.getElementById('sv_pass');
  el.value=j.password||''; el.type='text';
  document.getElementById('sv_reveal').style.display='none';
}

export function srvFormData(){
  const g=id=>document.getElementById(id).value.trim();
  return { host:g('sv_host'), port:+g('sv_port')||563,
    tls:document.getElementById('sv_tls').checked,
    username:g('sv_user'), password:document.getElementById('sv_pass').value,
    connections:+g('sv_conns')||100, level:+g('sv_level')||0,
    pin_connections:document.getElementById('sv_pin').checked,
    group:g('sv_group'), retention_days:+g('sv_ret')||0,
    block_bytes:(+g('sv_block')||0)*1e9,
    block_account:document.getElementById('sv_paid').checked,
    warm_pool:document.getElementById('sv_warm').checked,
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
    socks5_pass:document.getElementById('sv_sockspass').value,
    // TODO 358 item 14. The same sign-in pair rides along under the HTTP
    // proxy's keys; the daemon stores it only on the proxy whose address
    // box is filled, and refuses a save that fills both.
    http_proxy:g('sv_httpproxy'),
    http_proxy_user:g('sv_socksuser'),
    http_proxy_pass:document.getElementById('sv_sockspass').value };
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
  const host=document.getElementById('sv_host').value.trim();
  if(!host){ toast(t('toast.carrynohost','Enter the server address first.'), true); return; }
  const metered=document.getElementById('sv_paid').checked;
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
  return `<span>${esc(t('set.srv.carry.off','Switched off, so not tested: {host}.',{host}))} <a href="#" data-act="d_carryWithOff_143">${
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
  const host=document.getElementById('sv_host').value.trim();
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
    document.getElementById('sv_warm').checked=true;
    toast(t('toast.warmOn','Worth keeping open: ticked it for you. Save to apply.'));
  }else{
    document.getElementById('sv_warm').checked=false;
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
export async function refreshAllMeta(btn){ await busy(btn,t('busy.clearing','Clearing…'), async()=>{
  const j=await api('wall_refresh','&value=all');
  if(j.status) toast(tn('toast.metaCleared',j.reset,'Cleared metadata for {n} title - re-downloading in the background.','Cleared metadata for {n} titles - re-downloading in the background.'));
  else toast(tErr(j.error)||t('err.failed','failed'), true);
}); }

// OMDb free-key signup: the daemon submits the form (it only needs an
// email); the key arrives in the user's inbox with an activation link.
export async function omdbSignup(btn){
  const email=document.getElementById('s_omdb_email').value.trim();
  if(!email||!email.includes('@')){ toast(t('toast.emailfirst','Enter your email address first.'), true); return; }
  await busy(btn,t('busy.requesting','Requesting…'), async()=>{
    const j=await apiPost('omdb_signup',{email});
    if(j.status) toast(t('toast.omdbReq','Requested! Check your inbox: activate via the link, then paste the key into the OMDb key field.'));
    else toast((tErr(j.error)||t('toast.omdbFail','signup failed'))+' - '+t('toast.omdbManual','you can request one manually at omdbapi.com/apikey.aspx'), true);
  });
}

export async function compactIndex(btn){ await busy(btn,t('busy.compacting','Compacting…'), async()=>{
  const j=await api('index_compact','');
  if(j.status){
    const mb=Math.round((j.freed_bytes||0)/1048576);
    toast(mb>0?t('toast.compacted','Index compacted: {n} MB reclaimed.',{n:mb})
              :t('toast.compactedNone','Index compacted: already tight, nothing to reclaim.'));
  } else toast(tErr(j.error)||t('err.failed','failed'), true);
  refreshDbState();
}); }

export async function wipeIndex(btn){
  if(!confirm(t('confirm.wipe','Delete the ENTIRE index database: all indexed releases, titles and artwork? A full rescan of your index groups starts from scratch. This cannot be undone.'))) return;
  await busy(btn,t('busy.wiping','Wiping…'), async()=>{
    const j=await api('index_wipe','&value=wipe');
    if(j.status) toast(t('toast.wiped','Index wiped: rescanning starts on the next cycle.'));
    else toast(tErr(j.error)||t('err.failed','failed'), true);
    refreshDbState();
  });
}

// The relay settings only mean anything while the feed is on - greyed
// rather than hidden, so the reason the card looks inert is visible.
export function predbToggles(){
  const on=(document.getElementById('s_predb_enabled')||{}).checked;
  document.querySelectorAll('.predb-sub input').forEach(el=>{ el.disabled=!on; });
  // Correlation gates its own children, NOT on the feed switch: the
  // imported history matches fine with the live connection off.
  const corr=(document.getElementById('s_predb_corr_enabled')||{}).checked;
  document.querySelectorAll('.corr-sub input,.corr-sub select,.corr-sub button').forEach(el=>{ el.disabled=!corr; });
}

// A feed that has quietly stopped working looks exactly like one with
// nothing to announce, so report BOTH what it is doing and what it has
// collected. Numbers are the honest part: "listening" alone would read
// as success on a channel that has been renamed out from under us.
export async function refreshPredb(){
  const el=document.getElementById('predbState'); if(!el) return;
  predbToggles();
  try{
    const s=await api('predb_stats');
    if(!s.index_enabled){ setHtml('predbState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled){ setHtml('predbState', t('predb.off','not connected.')); return; }
    const parts=[];
    if(s.status) parts.push(esc(s.status));
    if(s.lines!=null) parts.push(t('predb.held','{lines} announcements held, {nameable} of them naming a posted filename',
                                   {lines:(+s.lines).toLocaleString(LOCALE),nameable:(+s.nameable).toLocaleString(LOCALE)}));
    if(s.named!=null) parts.push(t('predb.named','{n} indexed releases named from the feed',
                                   {n:(+s.named).toLocaleString(LOCALE)}));
    setHtml('predbState', parts.join(' · '));
  }catch(e){}
}

// The byte-peek lane's daily readout. The numbers are the point: this
// band of posts is effectively one uploader's output, so a sudden zero
// or the first locked header IS the news, and it must be visible the
// day it happens rather than buried in a log.
export async function refreshProbe7z(){
  const el=document.getElementById('probe7zState'); if(!el) return;
  try{
    const s=await api('probe7z_stats');
    if(!s.index_enabled){ setHtml('probe7zState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled||!(+s.budget)){ setHtml('probe7zState', t('probe7z.off','off.')); return; }
    const st=s.stats||{}, td=st.today||{}, yd=st.yesterday||{};
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    const parts=[
      t('probe7z.today','today {p} peeked, {named} named',{p:n(td.attempts),named:n(td.named)}),
      t('probe7z.yday','yesterday {p} peeked, {named} named',{p:n(yd.attempts),named:n(yd.named)})
    ];
    if(st.eligible!=null) parts.push(t('probe7z.behind','{n} posts waiting',{n:n(st.eligible)}));
    const locked=(+(td.encrypted||0))+(+(yd.encrypted||0));
    if(locked) parts.push('<span class="u-c-warn">'+t('probe7z.locked','{n} locked headers seen',{n:n(locked)})+'</span>');
    const clash=(+(td.conflict||0))+(+(yd.conflict||0));
    if(clash) parts.push('<span class="u-c-warn">'+t('probe7z.conflict','{n} disagreed with an existing name',{n:n(clash)})+'</span>');
    setHtml('probe7zState', parts.join(' · '));
  }catch(e){}
}

// The tiny-PAR2 naming lane's daily readout. Same logic as probe7z:
// one poster tool's output, so `named` falling to zero or `parsefail`
// appearing IS the news, and it must be visible the day it happens.
export async function refreshPesto(){
  const el=document.getElementById('pestoState'); if(!el) return;
  try{
    const s=await api('pesto_stats');
    if(!s.index_enabled){ setHtml('pestoState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled||!(+s.budget)){ setHtml('pestoState', t('pesto.off','off.')); return; }
    const st=s.stats||{}, td=st.today||{}, yd=st.yesterday||{};
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    const parts=[
      t('pesto.today','today {p} checked, {named} named',{p:n(td.attempts),named:n(td.named)}),
      t('pesto.yday','yesterday {p} checked, {named} named',{p:n(yd.attempts),named:n(yd.named)})
    ];
    if(st.sets_pending!=null) parts.push(t('pesto.behind','{n} sets waiting',{n:n(st.sets_pending)}));
    const pf=(+(td.parsefail||0))+(+(yd.parsefail||0));
    if(pf) parts.push('<span class="u-c-warn">'+t('pesto.parsefail','{n} PAR2 files would not parse',{n:n(pf)})+'</span>');
    const clash=(+(td.conflict||0))+(+(yd.conflict||0));
    if(clash) parts.push('<span class="u-c-warn">'+t('pesto.conflict','{n} disagreed with an existing name',{n:n(clash)})+'</span>');
    setHtml('pestoState', parts.join(' · '));
  }catch(e){}
}

// The correlation half of the card: the status-by-status counters ARE
// the precision meter (confirmed against rejected is the number that
// earns keeping auto-apply on), and the seed importer reports here.
export async function refreshPredbCorr(){
  const el=document.getElementById('predbSeedState'); if(!el) return;
  try{
    const s=await api('predb_stats');
    const c=s.corr||{};
    const n=k=>(+(c[k]||0)).toLocaleString(LOCALE);
    const line=s.corr_enabled
      ? t('predb.corr.state','{s} suggested · {a} applied · {c} confirmed · {r} rejected',
          {s:n('suggested'),a:n('applied'),c:n('confirmed'),r:n('rejected')})
      : '';
    const seed=s.seed_running
      ? t('predb.seed.running','importing: {msg}',{msg:esc(s.seed_status||'…')})
      : (s.seed_status?esc(s.seed_status):'');
    setHtml('predbSeedState', [line,seed].filter(Boolean).join('<br>'));
    const btn=document.getElementById('predbSeedBtn');
    if(btn) btn.disabled=s.seed_running===true
      || !(document.getElementById('s_predb_corr_enabled')||{}).checked;
  }catch(e){}
}

// §161: the fold census and the indexer-confirm lane share one mode
// because the second is gated on the first - a scattered fragment has
// no believable size, so a suggestion strong enough to check can only
// exist once the fold has made its post whole again.
export async function refreshCorrConfirm(){
  const el=document.getElementById('corrConfirmState'); if(!el) return;
  try{
    const s=await api('corr_confirm_stats');
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    if(!s.index_enabled){
      setHtml('foldState', t('predb.idxoff','the indexer is off, so there is nothing to name.'));
      setHtml('corrConfirmState', t('predb.idxoff','the indexer is off, so there is nothing to name.'));
      return;
    }
    // A saturated read pool (busy) or an unreadable index has no
    // numbers to give; keep the last real ones on screen rather than
    // paint exact zeroes - same shape as the catch below when the
    // daemon itself is briefly unreachable.
    if(s.busy||!s.fold) return;
    const f=s.fold;
    // A database upgraded across the release that added the counters
    // merged rows nothing ever counted, so its totals are since the
    // upgrade, never lifetime.
    const parts=[ f.lifetime_known===false
      ? t('fold.partial','{rows} fragments merged into {posts} posts since the update that added counting; earlier merges are not included',
          {rows:n(f.rows_folded),posts:n(f.postings)})
      : t('fold.total','{rows} fragments merged into {posts} posts so far',
          {rows:n(f.rows_folded),posts:n(f.postings)})];
    const top=+(f.top||0), cur=+(f.cursor||0);
    const pct=top>0?Math.min(100,Math.floor(cur/top*100)):0;
    // The first sweep of a grown index takes days by design (one
    // short slice per scan pass), so say where it is rather than
    // look stuck; after that the cursor just chases new posts.
    if(!f.first_lap_done) parts.push(t('fold.first','first sweep of the index {pct}% done',{pct}));
    else parts.push(pct>=100?t('fold.caught','caught up with new posts')
                           :t('fold.sweep','sweeping new posts, {pct}% covered',{pct}));
    setHtml('foldState', parts.join(' · '));
    if(!s.enabled){ setHtml('corrConfirmState', t('ccf.off','off.')); return; }
    const cparts=[t('ccf.today','today {u} of {cap} checks used',{u:n(s.spent_today),cap:n(s.per_day)})];
    // The picker keeps a vanished account listed on purpose, so the
    // warning must come from the daemon's live verdict: a deleted or
    // turned-off account means every check is refused, and "0 of 24
    // used" alone would read as healthy.
    const st=s.source_state||(s.source?'ok':'none');
    if(st!=='ok'){
      const msg= st==='missing'  ? t('ccf.srcgone','the picked account is no longer in your indexer list, so nothing is checked')
               : st==='disabled' ? t('ccf.srcoff','the picked account is turned off in your indexer list, so nothing is checked')
               : t('ccf.nosrc','no account picked, so nothing is checked');
      cparts.push('<span class="u-c-warn">'+msg+'</span>');
    }
    setHtml('corrConfirmState', cparts.join(' · '));
  }catch(e){}
}

export async function startPredbSeed(){
  // No &days: the daemon then uses predb_seed_days, which is the control
  // sitting directly above this button. Passing 180 here was what made
  // that setting look like it did nothing from the dashboard.
  const j=await api('predb_seed_start').catch(()=>({status:false}));
  if(j&&j.status===false&&j.seed_status) setHtml('predbSeedState', esc(j.seed_status));
  setTimeout(refreshPredbCorr,600);
}

// ---- Parity scoreboard ----
// The scoreboard rows only mean anything while the switch is on -
// greyed rather than hidden, like the relay settings above them.
// The scoreboard's whole cost, per category, in the daemon's own order.
// One request a day each - so the number of ticked boxes IS the
// requests-per-day figure the card quotes.
export const SB_CAT_BOXES=[['movies','s_sb_c_movies'],['tv','s_sb_c_tv'],
                    ['audio','s_sb_c_audio'],['books','s_sb_c_books']];

// Untick to spend less. This control can only ever REDUCE the day's
// requests: the four boxes are the whole menu the daemon knows, and it
// refuses any name outside it, so there is no way to tick your way to a
// fifth request.
//
// Same empty-means-all trap as the eviction kinds list: an all-unticked
// save would store "" and read back as "measure everything". Refuse it
// (put the box back) and send "" only when all four are ticked, which
// is the same thing said the safe way.
export function saveScoreboardCats(src){
  const on=SB_CAT_BOXES.filter(([,id])=>(document.getElementById(id)||{}).checked);
  if(!on.length){
    if(src) src.checked=true;
    toast(t('toast.sbcatone','Keep at least one category ticked, or turn the scoreboard off.'), true);
    sbCatCost();
    return;
  }
  sbCatCost();
  setCfg('scoreboard_cats', on.length===SB_CAT_BOXES.length?'':on.map(([c])=>c).join(','));
}

// The price tag, updated from the boxes themselves rather than from the
// daemon, so it answers the moment a box is clicked instead of after
// the round trip.
export function sbCatCost(){
  const el=document.getElementById('sbCatCost'); if(!el) return;
  const n=SB_CAT_BOXES.filter(([,id])=>(document.getElementById(id)||{}).checked).length;
  const parts=[tn('sb.perday',n,'{n} request a day','{n} requests a day')];
  // The spot-check spends metered NZB downloads on top of the searches,
  // so a cost line that left it out would be understating the day.
  if((document.getElementById('s_scoreboard_calibrate')||{}).checked)
    parts.push(t('sb.perday.cal','plus up to {n} downloads for the spot-check',{n:5}));
  setHtml(el, parts.join(', '));
}

export function sbToggles(){
  const on=(document.getElementById('s_scoreboard_enabled')||{}).checked;
  document.querySelectorAll('.sb-sub input,.sb-sub select').forEach(el=>{ el.disabled=!on; });
  sbCatCost();
  // With an account picked from the list, the manual address and key
  // boxes are not in use - greyed so nobody edits a field that does
  // nothing, exactly like the whole block when the switch is off.
  const src=(document.getElementById('s_scoreboard_source')||{}).value;
  if(on&&src) ['s_scoreboard_url','s_scoreboard_key'].forEach(id=>{
    const el=document.getElementById(id); if(el) el.disabled=true;
  });
}

// The readout keeps the numbers' honesty markers: "named" is an exact
// name-for-name comparison, "have" leans on a size-and-timing guess and
// wears a ~ for it, and the note under the table is that guess's
// measured error bar (or an admission that nothing has measured it).
export async function refreshScoreboard(){
  const el=document.getElementById('sbState'); if(!el) return;
  sbToggles();
  const row=document.getElementById('sbTblRow');
  const showTbl=v=>{ if(row) row.style.display=v?'':'none'; };
  try{
    const s=await api('scoreboard');
    if(!s.index_enabled){ setHtml('sbState', t('sb.idxoff','the indexer is off, so there is nothing to measure.')); showTbl(false); return; }
    if(!s.enabled){ setHtml('sbState', t('sb.off','off.')); showTbl(false); return; }
    // Two ways to have a reference: an account picked from the indexer
    // list (source, checked live by the daemon), or the manual pair.
    if(s.source){ if(!s.source_ok){ setHtml('sbState', t('sb.badsrc','the account picked as the reference is no longer in your indexer list, or is turned off there. Pick another one.')); showTbl(false); return; } }
    else if(!s.url||!s.has_key){ setHtml('sbState', t('sb.noidx','enter a reference indexer address and your API key first: the sample is drawn from your own account.')); showTbl(false); return; }
    const parts=[];
    if(s.status) parts.push(esc(s.status));
    const now=Math.floor(Date.now()/1000);
    if(s.last_run) parts.push(t('sb.last','last sample {ago} ago',{ago:fmtEta(Math.max(1,now-s.last_run))}));
    else if(!s.status) parts.push(t('sb.waiting','waiting for the first daily sample.'));
    if(s.cooling_until) parts.push(t('sb.cooling','asked to slow down; next try after {time}',{time:fmtClock(s.cooling_until)}));
    setHtml('sbState', parts.join(' · '));
    const cats=s.categories||[];
    if(!cats.length){ showTbl(false); return; }
    const NAMES={movies:t('sb.cat.movies','Films'),tv:t('sb.cat.tv','TV shows'),
                 audio:t('sb.cat.audio','Music'),books:t('sb.cat.books','Books')};
    // Every category the daemon knows gets a row, ticked or not, and an
    // unticked one says NOT MEASURED across the whole row. It must never
    // fall through to the 0% / 0% / - a missing stats row would print:
    // "we did not look" and "we have none of it" are opposite claims,
    // and confusing them is the one thing that would make this table
    // worth less than nothing.
    const all=(Array.isArray(s.all_cats)&&s.all_cats.length)?s.all_cats:Object.keys(NAMES);
    const measured=Array.isArray(s.cats)?s.cats:all;
    const byCat={}; cats.forEach(c=>{ byCat[c.category]=c; });
    setHtml(document.querySelector('#sbTbl tbody'), all.map(k=>{
      const name=`<td>${esc(NAMES[k]||k)}</td>`;
      const c=measured.includes(k)?byCat[k]:null;
      if(!c) return `<tr>${name}<td colspan="3" class="dim">`+
        `${esc(t('sb.notmeasured','not measured'))}</td></tr>`;
      // A category where nothing was found has no lag to report - a
      // "0s" there would read as "instant", which is the opposite of
      // the truth.
      const present=(c.have_named||0)+(c.have_unnamed||0);
      const lag=(!present||c.lag_median_secs==null)?'-'
        :(c.lag_median_secs<=0?'0s':fmtEta(c.lag_median_secs));
      return `<tr>${name}`+
        `<td>${num(c.named_pct||0,0)}%</td>`+
        `<td>~${num(c.coverage_pct||0,0)}%</td>`+
        `<td>${esc(lag)}</td></tr>`;
    }).join(''));
    const cal=s.calibration||{};
    const note=(+cal.checked>0)
      ? t('sb.cal.done','"have" is partly an estimate from size and timing. Spot-checked {n} times so far, and the guess was right {ok} times ({pct}%).',
          {n:num(+cal.checked,0),ok:num(+cal.band_agreed||0,0),pct:num((+cal.band_agreed||0)*100/+cal.checked,0)})
      : t('sb.cal.none','"have" is partly an estimate from size and timing, and nothing has measured that guess yet. The spot-check switch above puts an error bar on it.');
    setHtml('sbCalNote', note);
    showTbl(true);
  }catch(e){}
}

// ---- §193 b / §131 D3: the search log's readout ----
// `mode=search_misses` has computed all of this since 11 Aug and had no
// caller in either page. It is an AGGREGATE, not an event stream (one row
// per distinct query), which is what makes a table of it small enough to
// belong on a settings card at all. Read-only: nothing here starts a
// scan, deepens anything or changes a group list - deciding what to do
// about a hole is a person's job, and auto-deepen was out of scope by
// design.
export async function refreshSearchLog(){
  const el=document.getElementById('slogState'); if(!el) return;
  const row=document.getElementById('slogTblRow');
  const showTbl=v=>{ if(row) row.style.display=v?'':'none'; };
  try{
    const s=await api('search_misses','&days=30&limit=25');
    if(!s.index_enabled){ setHtml('slogState', t('slog.idxoff','the indexer is off, so nothing is being searched here.')); showTbl(false); return; }
    if(!s.enabled){ setHtml('slogState', t('slog.off','off: nothing is being recorded.')); showTbl(false); return; }
    const parts=[t('slog.sum','{n} searches in the last {d} days, {z} of them answered with nothing ({p}%).',
      {n:num(+s.searches||0,0),d:num(+s.window_days||30,0),z:num(+s.zero_searches||0,0),p:num(+s.miss_pct||0,1)})];
    // The second number is the one that says whether deepening works: a
    // query that used to miss and now answers has left the list above
    // and been counted here instead.
    parts.push(t('slog.state','{m} still unanswered, {r} since filled',
      {m:num(+s.missing||0,0),r:num(+s.resolved||0,0)}));
    parts.push(t('slog.keep','kept for {d} days or {r} queries, whichever comes first',
      {d:num(+s.keep_days||0,0),r:num(+s.keep_rows||0,0)}));
    setHtml('slogState', parts.join(' \u00b7 '));
    const rows=Array.isArray(s.misses)?s.misses:[];
    // Emptied as well as hidden: "Forget them" must not leave the last
    // list sitting in a hidden tbody for the next render to flash.
    if(!rows.length){ setHtml(document.querySelector('#slogTbl tbody'), ''); showTbl(false); return; }
    const now=Math.floor(Date.now()/1000);
    const WHERE={wall:t('slog.where.wall','here'),newznab:t('slog.where.nnab','Sonarr/Radarr')};
    setHtml(document.querySelector('#slogTbl tbody'), rows.map(m=>
      `<tr><td>${esc(m.q||'')}</td>`+
      `<td>${esc(WHERE[m.surface]||m.surface||'')}</td>`+
      `<td>${num(+m.n||0,0)}</td>`+
      `<td>${m.last_at?esc(t('slog.ago','{t} ago',{t:fmtEta(Math.max(1,now-m.last_at))})):'-'}</td></tr>`).join(''));
    showTbl(true);
  }catch(e){}
}

// The "clear it but keep recording" half. Turning the switch OFF also
// clears, daemon-side; this is for someone who wants the recording to
// carry on from empty.
export async function clearSearchLog(btn){
  await busy(btn, t('busy.working','Working…'), async()=>{
    const r=await api('search_log_clear');
    // TODO 166: prefer the daemon's own reason. A busy index answers
    // "try again in a moment", and the generic line below reads as a
    // permanent failure - which would talk the user out of the retry
    // that works. Same fix preAssign got on the wall page.
    // Painted red on the refusal arm: the daemon's reason is still a
    // failure, and a green "try again in a moment" reads as done.
    toast(r&&r.status!==false
      ? t('toast.slogcleared','Recorded searches forgotten.')
      : ((r&&r.error)||t('toast.slogfail','Could not clear the recorded searches.')),
      !(r&&r.status!==false));
    await refreshSearchLog();
  });
}

// ---- Index database size: the cap, the eviction pass, the file itself ----
// The size limit is a setting; deleting to honour it is a SEPARATE switch
// that ships off, so nothing is ever removed until someone asks for it.
export function evictToggles(){
  const on=(document.getElementById('s_index_evict')||{}).checked;
  document.querySelectorAll('.evict-sub input,.evict-sub select,.evict-sub button')
    .forEach(el=>{ el.disabled=!on; });
}

// The kinds filter is stored as a comma list where EMPTY means "every
// kind" - so unticking the last box would save the opposite of what it
// looks like. Refuse the empty state (put the box back), and send "" only
// when every box is ticked, which is the same thing said the safe way.
//
// This list must match the daemon's EVICT_KINDS exactly. It once omitted
// "software", which is a real kind rows carry: those releases could then
// never be reached by any filter the UI could express.
export const EVICT_KIND_BOXES=[['movie','s_evict_k_movie'],['tv','s_evict_k_tv'],
                        ['software','s_evict_k_software'],['other','s_evict_k_other']];

export function saveEvictKinds(src){
  const boxes=EVICT_KIND_BOXES;
  const on=boxes.filter(([,id])=>(document.getElementById(id)||{}).checked);
  if(!on.length){
    if(src) src.checked=true;
    toast(t('toast.kindsone','Keep at least one kind ticked, or turn the delete switch off.'), true);
    return;
  }
  setCfg('index_evict_kinds', on.length===boxes.length?'':on.map(([k])=>k).join(','));
}

// Size readout. The daemon names its size fields on the index_stats
// response; a couple of spellings are accepted so a rename on that side
// degrades to "no limit shown" instead of a wrong number.
export function dbCapOf(s){ return s.max_bytes ?? s.index_max_bytes ?? s.cap_bytes ?? 0; }

export function dbCapText(v){
  if(v==null||v===''||v===0||v==='0') return null;
  return typeof v==='number' ? fmtBytes(v) : esc(String(v));
}

// The headline number is the FILE, `db_bytes` - what Finder shows and what
// the user is worried about filling their disk with, and the thing the
// note under this card is already about.
//
// The size limit is not held against that number, though: it is held
// against `live_bytes`, the size the file would be once compacted, because
// deleting rows cannot shrink a SQLite file on its own. The two differ by
// exactly the space a compact would hand back. Showing only the file would
// make a perfectly-obeyed limit look broken; showing only the live size
// would deny the disk space actually in use. So show the file, and name
// the gap whenever there is one.
export async function refreshDbState(){
  if(!IDX_ON) return;   // the Database card is hidden with the indexer off
  const el=document.getElementById('dbState'); if(!el) return;
  try{
    const s=await api('index_stats');
    // Cold stats (restart window, database busy): the size figures are
    // placeholder zeros, so claiming "Database file: 0 B" would be the
    // lie this card exists to avoid. Say it is still reading and retry.
    const cold=!!s.stats_cold;
    // Debounced: several sites call this on card open, and each cold
    // answer must extend one retry chain, not start its own.
    clearTimeout(refreshDbState.coldT);
    if(cold) refreshDbState.coldT=setTimeout(refreshDbState, 2000);
    const used=cold?NaN:+s.db_bytes;
    const live=cold?NaN:+s.live_bytes;
    const cap=dbCapText(dbCapOf(s));
    const parts=[];
    if(cold) parts.push(t('idx.cold','Still reading the index; figures appear in a moment.'));
    // Only claim a size when the daemon actually reported one - a missing
    // field must not render as "0 MB".
    if(Number.isFinite(used)) parts.push(t('set.db.stat.size','Database file: {size}',{size:fmtBytes(used)}));
    parts.push(cap ? t('set.db.stat.cap','size limit {cap}',{cap})
                   : t('set.db.stat.nocap','no size limit set'));
    const notes=[];
    if(Number.isFinite(used)&&Number.isFinite(live)&&live<used)
      notes.push(t('set.db.stat.free','{free} of that is already free inside the file: it drops to about {live} once a compact rewrites it.',
                   {free:fmtBytes(used-live),live:fmtBytes(live)}));
    if(s.over_cap) notes.push(t('set.db.stat.over','This is over the size limit.'));
    // Truth-audit I: the manual Trim button reports exactly what it
    // removed; the hourly pass that does the same work said nothing at
    // all, so a user could watch releases disappear from their index
    // with no explanation offered anywhere in the UI. Null until this
    // daemon run has actually trimmed something.
    if(s.last_auto_trim&&s.last_auto_trim.removed>0)
      notes.push(tn('set.db.stat.trim', +s.last_auto_trim.removed,
        'Last automatic trim: {n} release removed, {when}.',
        'Last automatic trim: {n} releases removed, {when}.',
        {when:new Date(s.last_auto_trim.at*1000).toLocaleString(LOCALE,{dateStyle:'medium',timeStyle:'short'})}));
    // Has the reclaim ever actually run? The free-space note above says
    // what a compact WOULD hand back; without this the user has no way
    // to tell a database that compacts nightly from one where the pass
    // has never fired. Persisted daemon-side, so it survives a restart.
    const when=at=>new Date(at*1000).toLocaleString(LOCALE,{dateStyle:'medium',timeStyle:'short'});
    if(s.last_compact&&s.last_compact.at){
      // A compaction that reclaimed nothing is not a failure and must
      // not render as "returning 0 B", which reads like one.
      notes.push(+s.last_compact.freed_bytes>0
        ? t('set.db.stat.compact','Last compacted {when}, returning {freed} to the disk.',
            {when:when(+s.last_compact.at),freed:fmtBytes(+s.last_compact.freed_bytes)})
        : t('set.db.stat.compact0','Last compacted {when}; there was nothing to reclaim.',
            {when:when(+s.last_compact.at)}));
    }else if(!s.ledger_cold&&Number.isFinite(used)&&Number.isFinite(live)&&live<used){
      // Only worth saying where there is something waiting to be
      // reclaimed. On a fresh index with no gap it would be a line that
      // never goes away and never means anything - and never while
      // `ledger_cold`, because a null last_compact means "not read back
      // yet" in that window, not "never". This is the only one of the
      // three that ASSERTS something; the other two just stay quiet.
      notes.push(t('set.db.stat.nevercompact','It has not been compacted yet; that happens at an idle moment.'));
    }
    // What the size limit has cost so far, over the life of this
    // database rather than of this daemon run. Null until the first
    // eviction, because "0 releases removed" and "nothing has ever
    // needed removing" read very differently beside a size limit.
    if(s.evicted&&+s.evicted.rows>0)
      notes.push(tn('set.db.stat.evicted', +s.evicted.rows,
        'The size limit has removed {n} release so far, freeing {size}.',
        'The size limit has removed {n} releases so far, freeing {size}.',
        {size:fmtBytes(+s.evicted.live_bytes||0)}));
    setHtml('dbState', parts.join(' · ')
      + notes.map(n=>`<div class="u-mt-4px">${n}</div>`).join(''));
  }catch(e){}
}

// Both delete buttons can come back having removed rows and still not be
// under the size asked for - the protected releases are never touched, and
// a database has a floor of its own below which no amount of deleting
// helps. Saying "done" there is how a user decides the feature is broken.
export function shrinkShortfall(j){
  return +(j.protected_keys||0) > 0
    ? t('toast.short.protected','The rest is protected: releases you have watchlisted, queued, downloaded or opened recently are never deleted to save space.')
    : t('toast.short.floor','That is as small as this database gets: what is left is its own structure, not releases.');
}

// One eviction pass now, against the saved limit, instead of waiting for
// the index to grow into it.
export async function evictNow(btn){
  const cap=(document.getElementById('s_index_max_bytes')||{}).value.trim();
  if(!cap||cap==='0'){ toast(t('toast.needcap','Set a size limit first.'), true); return; }
  if(!confirm(t('confirm.evictnow','Delete indexed releases now, until the index is under {size}?\n\nThey are gone from the index: only a later scan can find them again. This cannot be undone.',{size:cap}))) return;
  await busy(btn,t('busy.deleting','Deleting…'), async()=>{
    const j=await api('index_evict_now','');
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const n=+(j.removed ?? j.deleted ?? 0);
    if(j.reached===false)
      toast(t('toast.evictShort','Deleted what it could, but the index is still over the size limit.')
            +' '+shrinkShortfall(j), true);
    else toast(n>0?tn('toast.evicted',n,'{n} release deleted. The file gets smaller when the compact runs.','{n} releases deleted. The file gets smaller when the compact runs.')
             :t('toast.evictNone','Nothing to delete: the index is already under the limit.'));
    refreshDbState(); pollIdxStats();
  });
}

// Shrink to a size typed here and now. Like the limit, this PRUNES and
// leaves the compact to the idle loop - the daemon will not sit on the
// connection rewriting a 40 GB file while an HTTP request waits. So the
// file size on screen does not move until that runs, and the copy must
// not promise otherwise.
export async function shrinkIndex(btn){
  const to=(document.getElementById('s_shrink_to')||{}).value.trim();
  if(!to||to==='0'){ toast(t('toast.needsize','Type a size to shrink to, e.g. 10G.'), true); return; }
  if(!confirm(t('confirm.shrink','Delete indexed releases until the index is under {size}?\n\nThey are gone from the index: only a later scan can find them again. This cannot be undone.',{size:to}))) return;
  await busy(btn,t('busy.shrinking','Shrinking…'), async()=>{
    const j=await api('index_shrink_to',`&value=${encodeURIComponent(to)}`);
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const n=+(j.removed ?? j.deleted ?? 0);
    if(j.reached===false)
      toast(t('toast.shrinkShort','Deleted what it could, but the index is still bigger than that.')
            +' '+shrinkShortfall(j), true);
    else toast(n>0?tn('toast.shrunk',n,'{n} release deleted. The file gives the space back when it is compacted.','{n} releases deleted. The file gives the space back when it is compacted.')
             :t('toast.shrinkNone','Already under that size: nothing was deleted.'));
    refreshDbState(); pollIdxStats();
  });
}

// The dry run behind both delete buttons: the daemon walks the same
// candidate order a real cleanup would and deletes nothing. The answer
// renders inline rather than as a toast - it is a figure to read against
// the controls above it, not an event.
export async function previewEvict(btn){
  const to=(document.getElementById('s_shrink_to')||{}).value.trim();
  const cap=(document.getElementById('s_index_max_bytes')||{}).value.trim();
  if(!to&&(!cap||cap==='0')){ toast(t('toast.needcappv','Set a size limit, or type a size in the Shrink box, to preview against.'), true); return; }
  const out=document.getElementById('evictPreviewOut');
  await busy(btn,t('busy.counting','Counting…'), async()=>{
    const j=await api('index_evict_preview', to?`&value=${encodeURIComponent(to)}`:'');
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const parts=[];
    if(!(+j.rows)){
      parts.push(t('set.db.pv.none','Nothing would be deleted: the index is already under {size}.',{size:fmtBytes(+j.target_bytes)}));
    }else{
      parts.push(tn('set.db.pv.head', +j.rows,
        'A cleanup to {size} would delete about {n} release ({bytes} of index data).',
        'A cleanup to {size} would delete about {n} releases ({bytes} of index data).',
        {size:fmtBytes(+j.target_bytes), bytes:fmtBytes(+j.est_bytes)}));
      // Same labels as the tick boxes above, so the breakdown and the
      // controls speak one vocabulary. '' is a row that never classified.
      const kn={movie:t('set.db.kinds.movie','Movies'),tv:t('set.db.kinds.tv','TV'),
                software:t('set.db.kinds.software','Software'),other:t('set.db.kinds.other','Everything else'),
                '':t('set.db.pv.unsorted','Unsorted')};
      const bk=(j.by_kind||[]).map(e=>`${kn[e.kind]??esc(String(e.kind))} ${(+e.rows).toLocaleString(LOCALE)}`).join(' · ');
      if(bk) parts.push(bk);
    }
    if(j.reachable===false&&!j.truncated)
      parts.push(t('set.db.pv.short','Even deleting all of that would not reach that size.')+' '+shrinkShortfall(j));
    if(j.truncated)
      parts.push(t('set.db.pv.more','It stopped counting there: a real cleanup would delete more than this.'));
    if(out){ out.style.display=''; setHtml('evictPreviewOut', parts.map(p=>`<div>${p}</div>`).join('')); }
  });
}


// ---- TODO 310 stage 2: check a finished folder, then repair it ------
//
// TWO CLICKS, and the split is the feature rather than a nicety. The
// first reads the folder's check file, re-reads the payload and reports
// what no longer matches; it asks no indexer, queues nothing and
// downloads nothing. The second starts real downloads and spends real
// bytes, possibly metered ones, on files the reader believes they
// already have. That is the shape §282 item 20's alt-hunt road already
// established on the queue drawer, and this is deliberately the same
// one rather than a third idiom for "show me the options, then spend".
//
// So there is no confirm() in front of the second click: the report IS
// the confirmation step, it is on screen while the button is pressed,
// and it names every download the click would start before it starts
// any of them.
export let HEAL={};

// The read. Costs one full read of the folder's payload - that is the
// price of knowing whether the bytes are still the bytes - and nothing
// else at all.
export async function healCheck(btn){
  const dir=(document.getElementById('healDir')||{}).value.trim();
  if(!dir){ toast(t('toast.needdir','Type or pick a folder to check.'), true); return; }
  await busy(btn,t('busy.checking','Checking…'), async()=>{
    const j=await api('heal_offer',`&value=${encodeURIComponent(dir)}`);
    // Every refusal here is a sentence the reader can act on - the wrong
    // folder, a folder with no check file in it - so it renders IN the
    // report pane rather than in a toast that scrolls away while they
    // are still reading the path they typed.
    if(!j.status){ HEAL={}; healSay(`<div class="warn">${esc(tErr(j.error)||j.error||t('err.failed','failed'))}</div>`); return; }
    HEAL={dir, targets:j.targets||[], unidentified:j.unidentified||[], max:+j.max_jobs||0};
    healReport();
  });
}

export function healSay(html){
  const out=document.getElementById('healOut');
  if(!out) return;
  out.style.display='';
  setHtml('healOut', html);
}

// What the folder says, grouped by the download each damaged file would
// come back from - which is the daemon's own grouping and not a
// rearrangement here: one season folder legitimately holds files from
// several posts, and each episode is repaired from its own.
export function healReport(){
  const tg=HEAL.targets||[], un=HEAL.unidentified||[];
  if(!tg.length && !un.length){
    healSay(`<div class="ok">${t('set.chk.clean','Everything in that folder still matches what the download proved.')}</div>`);
    return;
  }
  // The three answers `heal_offer` gives for where a replacement would
  // come from. Said here, at the first click, rather than discovered at
  // the second: "this one cannot be repaired" is the reader's answer,
  // not an error to meet after pressing a button.
  const SRC={
    recorded:t('set.chk.src.recorded','The download it came from is still on record here, so nothing has to be searched for.'),
    search:t('set.chk.src.search','That download is no longer on record here, so another copy of it would be searched for by name.'),
    none:t('set.chk.src.none','That download is no longer on record here, and the name is not one a search can be aimed with, so this cannot be repaired.')};
  const n=tg.reduce((a,x)=>a+(x.files||[]).length,0)+un.length;
  const parts=[`<div>${tn('set.chk.head',n,
    '{n} file in that folder no longer matches what the download proved.',
    '{n} files in that folder no longer match what the download proved.')}</div>`];
  for(const x of tg){
    // data-* + dataset rather than an inline JS string literal: a
    // release name comes from an NZB somebody else wrote, and an
    // attribute value is HTML-entity-decoded BEFORE the handler is
    // compiled as JS (the trap fsGo's own renderer documents).
    const can=x.source!=='none';
    parts.push(`<div class="u-mt-8px">`
      +`<div class="mono">${esc(x.name)}</div>`
      +`<div class="dim">${(x.files||[]).map(esc).join(', ')}</div>`
      +`<div class="dim">${SRC[x.source]||''}</div>`
      +(can?`<div data-s="margin-top:3px"><button class="ghost mini" data-sha="${escA(x.nzb_sha)}" data-act="d_healStart_144">${
          t('set.chk.repair','Repair this one')}</button></div>`:'')
      +`</div>`);
  }
  // Named apart from the loop's own `can` above: same question, whole
  // list rather than one row, and one shadowed name here would read as
  // the other one leaking out of the loop.
  const repairable=tg.filter(x=>x.source!=='none').length;
  if(repairable>1) parts.push(`<div class="u-mt-10px"><button class="ghost" data-act="d_healStart_145">${
      t('set.chk.repairall','Repair all of it')}</button></div>`);
  // Against every target and not just the repairable ones: the cap the
  // daemon truncates at counts them all, so a warning drawn off the
  // repairable subset would under-report by exactly the ones it cannot
  // repair anyway.
  if(HEAL.max && tg.length>HEAL.max)
    parts.push(`<div class="dim">${t('set.chk.cap','{n} downloads are started at a time. Check the folder again afterwards to start the rest.',{n:HEAL.max})}</div>`);
  if(un.length)
    parts.push(`<div class="warn u-mt-10px">${
      t('set.chk.unident','These no longer match either, and cannot be repaired: the check file does not record which download they came from.')
      } ${un.map(esc).join(', ')}</div>`);
  parts.push(`<div class="dim u-mt-10px">${t('set.chk.foot',
    'Repairing fetches only the damaged part. Everything in the folder that is still intact is read straight off the disk, so a single bad file does not cost you the whole download again.')}</div>`);
  healSay(parts.join(''));
}

// The click that SPENDS: one download per damaged post, each carrying
// this folder so the intact bytes are adopted off the disk and only the
// damaged remainder comes off the wire. `sha` names one post from the
// report; empty means every one it listed.
export async function healStart(btn, sha){
  const dir=HEAL.dir||'';
  if(!dir) return;
  await busy(btn,t('busy.starting','Starting…'), async()=>{
    const j=mustOk(await api('heal_start',
      `&value=${encodeURIComponent(dir)}${sha?`&alt=${encodeURIComponent(sha)}`:''}`));
    const st=(j.started||[]).length, ref=j.refused||[], over=+j.not_started||0;
    // The report is REPLACED by the outcome rather than left standing:
    // its Repair buttons are now answers to a question that has been
    // asked, and clicking one again is how the same post gets started
    // twice in a reader's mind (the daemon refuses it, but a button
    // that has to be refused should not still be there).
    HEAL={};
    // The pane cannot end up shown and empty, so this line is
    // conditional: `heal_start` refuses a folder with nothing damaged
    // in it outright, and every target it did accept ends as a start, a
    // refusal or one of the `not_started` over the cap - so at least one
    // of the three lines below always renders. A leading "0 repairs are
    // on the queue" above the refusal that explains why is noise in
    // front of the sentence the reader actually needs.
    const parts=[];
    if(st) parts.push(`<div class="ok">${tn('set.chk.started',st,
      '{n} repair is on the queue now.','{n} repairs are on the queue now.')}</div>`);
    if(over) parts.push(`<div class="dim">${t('set.chk.rest',
      '{n} were not started this time. Check the folder again to start them.',{n:over})}</div>`);
    for(const r of ref)
      parts.push(`<div class="warn">${esc(r.name)}: ${esc(tErr(r.error)||r.error||'')}</div>`);
    healSay(parts.join(''));
    if(st) toast(t('toast.healstarted','Repairing. Watch it on the dashboard.'));
    tick();
  });
}

export const ctEl=document.getElementById('ui_cleantitle');

// First-run welcome card: shown until a Usenet server is configured.
// Re-checked when the user comes back from Settings (where servers are
// added), so it disappears the moment setup is done.
// §Stage3: jump to one settings card from anywhere (the setup steps, and
// anything else that wants to point at a specific setting rather than at
// "Settings").
export function goSetting(sk){ setView('settings'); setGoCard(sk); return false; }

// Escape hatch from the first-run view. Deliberately session-only, not a
// stored preference: once a server exists the class never comes back, so
// there is nothing to remember.
export function showAllCards(){ showAllCards.used=true; document.body.classList.remove('firstrun'); }


// The first-run checklist, built from the daemon's real config so a step
// that is already satisfied reads as done instead of nagging.
//
// NOT renderSetup: that name is already taken by the "Setup at a glance"
// strip further up, and two function declarations of one name means the
// later wins - so every caller of the strip's renderer was silently
// running this one, and #setupGrid rendered blank.
// Line speed from the setup checklist. The unit rides WITH the number
// into `line_speed`, so the daemon's parser does the conversion and the
// dashboard never has to know what a megabit is - one place to be right
// about it, and it is the same place the Settings box goes through.
export function saveSetupLine(){
  const v=document.getElementById('setupLine'), u=document.getElementById('setupLineUnit');
  const n=parseFloat(v&&v.value);
  if(!(n>0)){ toast(t('setup.s4.need','Enter your line speed, or choose "I don\'t know".'), true); if(v) v.focus(); return; }
  // setCfg RESOLVES false on a refused save (it never rejects), so a
  // bare .then() ran the success arm over the top of the daemon's own
  // red toast and left "Line speed saved." as the last thing on screen.
  // The checklist step would then read as done next render, describing a
  // line speed the daemon never took (review finding F-18).
  setCfg('line_speed', n+u.value).then(ok=>{
    if(!ok) return;
    // NOT `loadStatus&&loadStatus()`, which is what stood here and threw:
    // `loadStatus` is declared nowhere, and a bare read of an undeclared
    // name is a ReferenceError, so the guard that reads as "call it if it
    // exists" took this toast and the re-render down with it. That idiom is
    // only safe on a name that IS declared (`loadSettings&&loadSettings()`
    // in applyRole is), or through `typeof`. checkWelcome() re-reads the
    // config and re-renders the checklist, which is what this step wants.
    checkWelcome();
    toast(t('setup.s4.saved','Line speed saved.'));
  });
}

// "I don't know" is a real answer and has to stick, or the checklist
// nags forever about something optional. Browser-local, like the other
// "stop showing me this" preferences: it is a statement about this
// person's screen, not about the daemon.
export function lineSkipped(){ return localStorage.nzbfastLineSkip==='1'; }

export function skipSetupLine(){
  localStorage.nzbfastLineSkip='1';
  const c=window._lastCfg; if(c) renderSetupSteps(c);
}

export function renderSetupSteps(c){
  window._lastCfg=c;
  const groups=(c.index_groups||[]).length;
  /** @type {Array<Record<string,any>>} */
  const steps=[
    {done:!!c.servers_configured,
     t:t('welcome.add','Add your Usenet server'),
     h:t('setup.s1.hint',"the host, username and password are in your provider's welcome email"),
     cta:t('setup.s1.cta','Add a server'), go:'servers'},
    // `keepCta` because this step's `done` can never be false: --out
    // carries a clap default and the container always passes one, so
    // out_dir is always a path. Without the flag the step rendered
    // ticked with its button suppressed on every install, which made
    // the one moment it is shown - before the first server exists -
    // the one moment it could not be acted on. It was a label, not a
    // question (issue #21). Ticking is still right, since a real
    // folder really is set; unlike "Add a server", "Change the
    // folder" is worth offering whether or not it is done.
    {done:!!c.out_dir, keepCta:true,
     t:t('setup.s2','Choose where downloads land'),
     h:c.out_dir ? t('setup.s2.at','Finished downloads go to {p}.',{p:c.out_dir})
                 : t('setup.s2.hint','finished downloads are moved here, one folder per category'),
     cta:t('setup.s2.cta','Change the folder'), go:'disk'},
    // Asked, never assumed: the index stays empty unless this is
    // answered, and "nothing" is a legitimate answer that marks the step
    // done. The step is satisfied by EITHER an interest chosen or groups
    // picked by hand, so neither route nags the other.
    {done:groups>0||(c.index_interests||'').length>0,
     t:t('setup.s3','Choose what to index'),
     h:groups ? tn('setup.s3.on',groups,'Indexing {n} newsgroup.','Indexing {n} newsgroups.')
              : t('setup.s3.hint','optional: pick the kinds of thing you want indexed and they fill a browsable wall of posters, the way a media library does. Nothing is indexed until you choose.'),
     cta:t('setup.s3.cta','Choose'), go:'indexing'},
  // Step 3 exists only while the built-in indexer does. It is off by
  // default now, so on a fresh install this checklist is two steps -
  // server, folder - and nothing on it asks about a feature the user has
  // not switched on. Turning the indexer on brings the step back, still
  // unanswered, which is when it is a real next action.
  ];
  // Line speed, ASKED rather than assumed - and optional, because
  // nothing needs it to work. It is the yardstick the connection tuner
  // scores against and the base for percentage speed limits, so without
  // it a perfectly good result gets reported against nothing.
  //
  // The unit is the whole point of asking: an ISP sells a line in
  // megaBITS and this field stores bytes, so a user typing the number
  // from their bill was eight times out and their tuning verdict read
  // as "4% of your line". A unit next to the box removes the trap
  // rather than documenting it.
  if(!lineSkipped()){
    const known=+((c.line_speed)||0)>0;
    steps.splice(2,0,{
      done:known,
      t:t('setup.s4','Tell nzbfast your line speed'),
      h:known ? t('setup.s4.at','Scoring against {n}.',{n:fmtRate((+c.line_speed)/1e6)})
              : t('setup.s4.hint','optional, and everything works without it: it is what connection tuning scores against, and what percentage speed limits are a percentage OF. Your provider quotes it in megabits.'),
      ctl:`<span class="lsrow">`
        +`<input type="number" min="1" step="1" id="setupLine" placeholder="900" aria-label="${escA(t('setup.s4','Tell nzbfast your line speed'))}">`
        +`<select id="setupLineUnit" aria-label="${escA(t('setup.s4.unit','Line speed unit'))}"><option value="Mbps">Mbps</option><option value="Gbps">Gbps</option><option value="MB/s">MB/s</option></select>`
        +`<button class="ghost act" data-act="d_saveSetupLine_146">${esc(t('setup.s4.save','Save'))}</button>`
        +`<button class="ghost act" data-act="d_skipSetupLine_147">${esc(t('setup.s4.skip',"I don't know"))}</button>`
        +`</span>`,
      cta:'', go:''});
  }
  steps.length; // keep the indexer filter reading against the ORIGINAL
  // three-step shape: splice above inserted at 2, so the indexer step is
  // now at 3.
  const idxStep=steps.findIndex(x=>x.t===t('setup.s3','Choose what to index'));
  if(idxStep>=0 && !IDX_ON) steps.splice(idxStep,1);
  mountMarkup(document.getElementById('setupSteps'), steps.map((s,i)=>
    `<li class="${s.done?'done':''}"><span class="n">${s.done?'✓':i+1}</span><span class="b">`+
    `<span class="t">${esc(s.t)}</span>`+
    `<span class="h">${esc(s.h)}</span>`+
    // `ctl` is raw markup on purpose and is written only here, never
    // from anything the daemon or a provider sent - the text fields
    // above stay escaped.
    (s.ctl||'')+
    ((s.done&&!s.keepCta)||s.ctl?'':`<button class="ghost act" data-act="goSetting" data-args="${actArgs(s.go)}">${esc(s.cta)}</button>`)+
    `</span></li>`).join(''));
}


// The first-run look chooser. The list is the optional cards themselves
// and the boxes drive the same hideCard() the ✕ buttons do - one
// preference system with two doors. Labels come straight from each
// card's (translated) h3, so a card renamed or added later shows up
// here by existing, with no second list to keep in sync.
export const LOOK_CARDS=['rescard','provcard','watchCard','browseCard'];

export function welcomeLookIds(){
  return LOOK_CARDS.filter(id=>document.getElementById(id))
    // Cards a body class already suppresses (indexer off) stay out of
    // the list: a tick that visibly does nothing reads as broken.
    .filter(id=>!(id==='browseCard'&&document.body.classList.contains('noidx')))
    .filter(id=>!(id==='watchCard'&&document.body.classList.contains('nowatch')));
}

export function renderWelcomeLook(){
  const host=document.getElementById('welcomeLookBoxes');
  if(!host) return;
  const p=layoutPrefs(), ids=welcomeLookIds();
  const box=(on,onChange,lbl)=>domEl('label',{className:'u-inline-row u-ptr'},
    domEl('input',{type:'checkbox',checked:on,on:{change:e=>onChange(e.currentTarget.checked)}}),
    ' ', lbl);
  setChildren(host,
    box(ids.every(id=>!p.hidden.includes(id)), welcomeLookAll, t('welcome.look.all','Show everything')),
    domEl('span',{style:{flexBasis:'100%'}}),
    ids.map(id=>box(!p.hidden.includes(id), v=>welcomeLookOne(id, v), cardLabel(document.getElementById(id)))));
}

export function welcomeLookOne(id,on){ hideCard(id,!on); renderWelcomeLook(); }

export function welcomeLookAll(on){ welcomeLookIds().forEach(id=>hideCard(id,!on)); renderWelcomeLook(); }


// The look presets. Classic: a plain, light, compact dashboard - queue,
// history and the headline only - for people who want a downloader that
// looks like a downloader. Dense: everything Full shows at a fraction of
// the space - compact spacing, cards packed several to a row, sparkline
// graphs - for big screens and glance-at-everything monitoring. Full is
// the shipped default spelled out: auto theme, regular spacing,
// everything shown. Each composes the same knobs (theme, density,
// hidden cards, plus the one dense layout flag), so pressing a button
// is exactly ticking those settings by hand, and every part can be
// changed back individually afterwards. Dense parks Setup and Benchmark
// via the ordinary hideCard - they are reference cards, not monitoring,
// and the Hidden bar brings either back with one click.
// What the look is, reduced to one string: every appearance key this
// page stores, plus the compact flag and the card layout. Compared
// against the fingerprint taken when a preset was applied, so ANY later
// change - theme, accent, text size, hiding a card, moving one - is
// enough to stop claiming the user is still on that preset.
//
// `uiDense` is deliberately NOT in here, unlike in LOOK_ALL. Its only
// writer is applyPreset, which moves uiCompact and the card layout in
// the same breath and re-stamps the fingerprint straight afterwards, so
// it cannot move on its own; and any string added here invalidates every
// fingerprint already in a browser, which is the "Dense (modified)"
// falsehood N10 existed to end. A future writer that moves density
// alone has to be added here, and to LOOK_ALL, at the same time.
export function presetSig(){
  const g=k=>{ try{ return localStorage.getItem(k)||'' }catch(e){ return '' } };
  return [...LOOK_KEYS.map(g), g('uiCompact'), g('layoutPrefs')].join('\u0001');
}


// The look has more writers than `setLook`: theme, accent, text size,
// the custom colour pickers, the compact checkbox, hiding a card and
// moving one all move `presetSig` without passing through it. Teaching
// each of them to refresh the indicator is how three were missed - Dense
// stayed lit and still read "Dense" after the theme had been changed
// under it - so the signature is WATCHED instead, from the poll loop,
// and the row is redrawn only when it has actually moved (review sweep 6,
// N10).
export let lastPresetSig=null;

export function watchPresetState(){
  const sig=presetSig();
  if(sig===lastPresetSig) return;
  lastPresetSig=sig;
  renderPresetState();
}


// Light the preset the user is on, and say when they have moved off it.
// Runs over BOTH button sets (Settings and the welcome card) - they are
// the same choice shown twice, and one going stale is how a user ends up
// trusting the wrong one.
export function renderPresetState(){
  let now='', modified=false;
  try{
    now=localStorage.getItem('nzbfastPreset')||'';
    modified = !!now && localStorage.getItem('nzbfastPresetSig') !== presetSig();
  }catch(e){}
  document.querySelectorAll('button[data-preset]').forEach(b=>{
    const on = b.dataset.preset===now && !modified;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on?'true':'false');
  });
  const lbl=document.getElementById('presetNow');
  if(lbl){
    lbl.textContent = !now ? ''
      : modified ? t('set.look.preset.modified','{p} (modified)',{p:presetName(now)})
                 : presetName(now);
  }
}

export const presetName=w=> w==='classic'?t('set.look.classic','Classic')
                   : w==='dense'?t('set.look.dense','Dense')
                   : t('set.look.full','Full');


export function applyPreset(which){
  const classic = which==='classic', dense = which==='dense';
  setTheme(classic?'light':'auto');
  setDense(dense);
  // The settings control exists whether or not Settings is open; keep
  // it honest so flipping views never shows a stale value.
  const st=document.getElementById('s_theme'); if(st) st.value=classic?'light':'auto';
  LOOK_CARDS.filter(id=>document.getElementById(id))
    .forEach(id=>hideCard(id, classic));
  // The hero is deliberately NOT in LOOK_CARDS - Classic's promise is
  // "queue, history and the headline", so a wholesale hide there would
  // take the headline with it. Every preset shows it: a user who hid
  // the throughput card and then asks for a canned look gets the look
  // as designed, hero included, and can hide it again afterwards.
  hideCard('heroCard', false);
  // Remember WHICH preset, and a fingerprint of the state it produced.
  // The fingerprint is what lets the row say "(modified)" honestly: a
  // preset only SETS the controls, so the moment one is changed the user
  // is no longer on it, and a button that stayed lit would be claiming
  // otherwise.
  try{
    localStorage.setItem('nzbfastPreset', which);
    localStorage.setItem('nzbfastPresetSig', presetSig());
  }catch(e){}
  renderPresetState();
  renderWelcomeLook();
  if(typeof syncDependentRows==='function') syncDependentRows();
  toast(classic?t('preset.classic.done','Classic look applied: light, compact, queue and history only.')
       :dense?t('preset.dense.done','Dense look applied: small cards, short graphs, the whole picture on one screen.')
             :t('preset.full.done','Full dashboard restored: graphs and extra cards are back.'));
}


// ======================================================== §129 4c ========
// The second empty state, and the role presets.
//
// State A (no server yet) is the .firstrun checklist above, shipped in
// Stage 3. State B is a configured server with nothing ever downloaded:
// the checklist is answered by then, and what replaces it - "how do I
// actually start a download?" - was answered nowhere on the page, which
// was a dashboard of cards that could only read zero. See the .nojobs
// CSS block for which of them are hidden and why the rest stay.

// A route is offered only when it can be taken, so nothing here points
// at a feature the install does not have.
export function renderStartRoutes(c){
  const host=document.getElementById('startHere'); if(!host) return;
  const row=(lbl,hint,act)=>`<div class="orow"><span class="ob">`
    +`<span class="ol">${esc(lbl)}</span>`
    +`<span class="oh">${esc(hint)}</span>`
    +(act?`<span class="oa">${act}</span>`:'')+`</span></div>`;
  const out=[];
  // 1. The file picker. Deliberately the same .idlepick class the
  //    queue's own empty row uses - one delegated handler, one label
  //    for "choose a .nzb", no second way to open the picker.
  out.push(row(
    t('start.drop','Drop an .nzb file on this page'),
    t('start.drop.hint','A folder of them works, and so does a zip. An nzblnk link works too: paste it anywhere on this page.'),
    `<button type="button" class="ghost idlepick">${esc(t('start.drop.cta','Choose a file'))}</button>`));
  // 2. The watch folder. Named when set, offered when not - the same
  //    setting either way, so there is one place it is edited.
  out.push(c.watch
    ? row(t('start.watch','Save .nzb files to your watch folder'),
          t('start.watch.at','Anything that lands in {p} is queued within seconds.',{p:c.watch}),
          `<button class="ghost" data-act="d_goSetting_148">${esc(t('start.watch.change','Change the folder'))}</button>`)
    : row(t('start.watch.none','Set a watch folder'),
          t('start.watch.hint','Pick a folder and every .nzb saved into it is queued automatically - which is how a browser download, a phone app or a script hands work over.'),
          `<button class="ghost" data-act="d_goSetting_148">${esc(t('start.watch.set','Set one up'))}</button>`));
  // 3. The *arr route. The address, never the key: a credential in a
  //    query string is a credential in somebody's proxy log, so the key
  //    keeps its own row with its own reveal and copy controls.
  out.push(row(
    t('start.arr','Let Sonarr, Radarr or an app add downloads'),
    t('start.arr.hint','They already speak this: add nzbfast as a SABnzbd download client, at the address below, with your API key.'),
    `<code>${esc(location.origin)}</code>`
    +`<button class="ghost mini" data-act="d_copyStartUrl_149">${esc(t('start.arr.copy','Copy the address'))}</button>`
    +`<button class="ghost mini" data-act="d_goSetting_150">${esc(t('start.arr.key','Where the API key is'))}</button>`
    +`<a class="ghost mini" data-s="text-decoration:none" target="_blank" rel="noopener" href="${escA(manualUrl('arr'))}">${esc(t('start.arr.manual','How to set it up ↗'))}</a>`));
  // 4. The wall. On, this points at it. Off, it points at the switch.
  //
  //    Off used to mean no row at all - an empty wall is a dead end -
  //    and that omission is most of why the feature is invisible to
  //    anyone who never turned it on (§183 item 2). The switch is not a
  //    dead end, and this list is the right place to offer it: its whole
  //    job is telling a new user what this thing can do, the server is
  //    already configured so the answer is actually usable, and the
  //    whole surface retires itself for good the moment a first job
  //    exists (`jobs_ever`, §129 4c). So the feature is named ONCE, at
  //    the moment it is useful, and can never become the standing nag a
  //    permanent header pill would be - with no dismissal state to
  //    store and nothing to remember not to say twice.
  //
  //    The checklist above (state A) is deliberately left alone: it runs
  //    before any server exists, and indexing with no provider to scan
  //    would be a question asked in the wrong order.
  out.push(IDX_ON
    ? row(t('start.wall','Browse what your servers carry'),
          t('start.wall.hint','The wall fills from the groups you chose to index; click a poster to download it.'),
          `<a class="ghost mini u-td-none" href="/wall">${esc(t('start.wall.cta','Open the wall'))}</a>`)
    : row(t('start.wall.off','Search and browse Usenet from here, with no indexer account'),
          t('start.wall.off.hint','Optional, and off until you turn it on: nzbfast can scan newsgroups you choose, straight from your own provider, and fill a browsable wall from what it finds. It reads posts uploaded under a real name, so it works alongside an indexer account rather than replacing one.'),
          `<button class="ghost mini" data-act="d_goSetting_48">${esc(t('start.wall.off.cta','See what it does'))}</button>`));
  mountMarkup(host, `<p class="u-m-0-0-4px"><b>${esc(t('start.title','Start your first download'))}</b><br>`
    +`<span class="dim">${esc(t('start.hint','Your server is set up. Any of these puts a download in the queue - the graphs and totals appear with it.'))}</span></p>`
    +out.join(''));
}

export async function copyStartUrl(btn){
  try{ await navigator.clipboard.writeText(location.origin); toast(t('start.arr.copied','Address copied.')); }
  catch(_){ toast(t('start.arr.copyfail','Could not reach the clipboard - select the address and copy it by hand.'), true); }
}


// ---- Role presets -------------------------------------------------------
// Who actually arrives, from the competitive audit's switcher list:
// people moving from SABnzbd, people moving from NZBGet, and people who
// never open this page because Sonarr and Radarr drive everything.
//
// NOTHING is applied by choosing a role. A role renders a review list -
// each recommendation with the setting's own label, its current value,
// the recommended value, one line of why, and a tick - and an explicit
// Apply runs only the ticked rows, through the SAME setCfg() the
// settings row itself uses. There is no second write path to keep
// honest (a setting lives in the settings table, its apply arm and the
// startup restore block, and a bulk writer that misses one leaves the
// daemon disagreeing with its own settings page), and no role is
// stored anywhere: applying one equals ticking those rows by hand, and
// every part can be changed back individually afterwards. Same contract
// as applyPreset above, which stores no "current look".
export let roleSel='', roleTicks={};

// Both value columns are read out of the settings control itself, so a
// select's options give their own translated words and there is no
// second table of labels to keep in step with the rows.
export function roleValueText(id,v){
  const el=document.getElementById(id);
  if(el && el.tagName==='SELECT'){
    const o=[...el.options].find(o=>o.value===String(v));
    if(o) return o.textContent.trim();
  }
  if(el && el.type==='checkbox') return (v===1||v===true||v==='1')
    ? t('role.on','on') : t('role.off','off');
  const s=(v===null||v===undefined)?'':String(v);
  return s===''? t('role.unset','not set') : s;
}

// The row's own label, which labelRows() has already derived and stamped
// onto the control as its accessible name - in the active locale, and
// re-derived on every locale switch. One source, no third copy.
export function roleRowLabel(id,fallback){
  const el=document.getElementById(id);
  const n=el&&el.getAttribute('aria-label');
  return (n&&n.trim())||fallback;
}

// Current value as get_config reports it, normalised to the shape the
// control writes: a checkbox row compares as 0/1, everything else as a
// string, so "already set" is never decided by 1 !== "1".
export function roleCurrent(c,r){
  const el=document.getElementById(r.id);
  const raw=c[r.k];
  if(el && el.type==='checkbox') return (raw===1||raw===true||raw==='1')?1:0;
  return raw===null||raw===undefined?'':String(raw);
}

export function roleWant(r){
  const el=document.getElementById(r.id);
  if(el && el.type==='checkbox') return r.v?1:0;
  return String(r.v);
}

// Only real settings, and only claims the setting's own hint already
// makes. `when` lets a row stay out of the list when it would be noise -
// telling somebody to switch off an indexer they never switched on is
// not a recommendation.
export function roleDefs(){ return [
  {id:'arr', label:t('role.arr','Sonarr, Radarr or another app drives it'),
   blurb:t('role.arr.blurb','Downloads arrive over the API and the results are handed to something else. These make that handover behave the way those apps expect, and leave each finished download for the app to name, file and clean up.'),
   recs:[
     {k:'dupe_action', id:'s_dupe_action', v:'fail',
      why:t('role.arr.dupe','Failing a duplicate straight into History is what Sonarr and Radarr expect: it lets them pick a different release themselves instead of waiting on a copy that is being held for them.')},
     {k:'out_umask', id:'s_out_umask', v:'002',
      why:t('role.arr.umask','Finished files are left group-readable, so an app running as a different user in the same group can import them. Without it a systemd install keeps everything owner-only and the import silently finds nothing.')},
     {k:'arr_giveup_threshold', id:'s_arr_giveup_threshold', v:'3',
      why:t('role.arr.giveup','After three different releases of the same episode have all failed, the item is unmonitored instead of a fourth dead copy being fetched.')},
     {k:'index_enabled', id:'s_index_enabled', v:0,
      when:c=>!!c.index_enabled,
      why:t('role.arr.index','The built-in index feeds the wall, which is a browsing surface an app-driven install never opens. Switching it off stops the scanning and the disk it uses.')},
     // GitHub #100: Spotnet scans with the index off, so switching the
     // index off alone left an app-driven install scanning free.pt.
     {k:'spot_enabled', id:'s_spot_enabled', v:0,
      when:c=>!!c.spot_enabled,
      why:t('role.arr.spots','Spotnet spots are scanned separately from the built-in index and keep running with it off. They feed the same wall, so switching them off stops that scanning too.')},
     // GitHub #102: the three below are the "leave finished downloads
     // alone" half. Each is the setting's own switch, nothing more.
     {k:'auto_rename', id:'s_auto_rename', v:0,
      why:t('role.arr.rename','Sonarr and Radarr rename what they import, and they read the release name to match a download to what they grabbed. Renaming it here first drops the source, codec and release group they look for.')},
     {k:'delete_to_trash', id:'s_delete_to_trash', v:0,
      why:t('role.arr.trash','Files removed from a finished download go to the Trash, and nobody empties the Trash on a machine an app drives. On a network share they pile up in a hidden folder on the share instead. Off, those deletes are permanent.')},
   ],
   links:[['categories',t('role.link.cats','Categories')],
          ['giveup',t('role.link.arr','Sonarr and Radarr instances')],
          ['rename',t('role.link.rename','Auto-rename')],
          ['security',t('role.link.key','Your API key')]]},
  {id:'sab', label:t('role.sab','Moving from SABnzbd'), imp:'sab',
   blurb:t('role.sab.blurb','The move itself is one button: nzbfast reads the configuration already on this machine and brings over the servers, the categories and their folders, and the passwords file. Nothing you have here is replaced - servers already present are skipped.'),
   recs:[],
   links:[['servers',t('role.link.srv','Usenet servers')],
          ['categories',t('role.link.cats','Categories')],
          ['watch',t('role.link.watch','Watch folder, post-processing script and passwords file')]]},
  {id:'nzbget', label:t('role.nzbget','Moving from NZBGet'), imp:'nzbget',
   blurb:t('role.nzbget.blurb','The same one button: nzbfast reads the nzbget.conf already on this machine and brings over the servers, the categories and their folders, and the passwords file. Post-processing scripts keep working - they are given the NZBPP_, NZBOP_ and NZBPR_ variables and the 93/94/95 exit codes they expect, and a comma-separated list of them runs in order.'),
   recs:[],
   links:[['servers',t('role.link.srv','Usenet servers')],
          ['categories',t('role.link.cats','Categories')],
          ['watch',t('role.link.watch','Watch folder, post-processing script and passwords file')]]},
  {id:'solo', label:t('role.solo','Just me, from this dashboard'),
   blurb:t('role.solo.blurb','Nothing needs changing - this is what a fresh install already does. The one thing worth switching on is the part of it that is off by default.'),
   recs:[
     {k:'index_enabled', id:'s_index_enabled', v:1,
      when:c=>!c.index_enabled,
      why:t('role.solo.index','Indexing the groups you choose fills a browsable wall of posters, the way a media library does, and it is what the watchlist matches against. Nothing is scanned until you pick what to index.')},
   ],
   links:[['watch',t('role.link.watch2','Watch folder')],
          ['indexing',t('role.link.idx','What to index')],
          ['rename',t('role.link.rename','Auto-rename')]]},
]; }

export function pickRole(id){
  roleSel = roleSel===id ? '' : id;
  roleTicks={};
  renderRoles();
}

export function roleTick(k,on){ roleTicks[k]=!!on; }

// Both hosts get the same markup from the same call, so the welcome card
// and the settings card can never show different answers. Nothing inside
// carries an id - two copies of one id is a broken document.
export function renderRoles(){
  const hosts=['roleWelcome','roleSettings'].map(id=>document.getElementById(id)).filter(Boolean);
  if(!hosts.length) return;
  const c=window._lastCfg||{};
  const defs=roleDefs();
  const head=`<p class="u-m-0-0-4px"><b>${esc(t('role.title','How do you plan to use nzbfast?'))}</b><br>`
    +`<span class="dim">${esc(t('role.hint','Each answer is a short list of recommendations with the reason for each one. Nothing changes until you press Apply, and every row is an ordinary setting you can change back on its own afterwards.'))}</span></p>`
    +`<div class="rolepick">`+defs.map(d=>
      `<button class="ghost${d.id===roleSel?' on':''}" aria-pressed="${d.id===roleSel}" data-act="d_pickRole_151" data-args="${actArgs(d.id)}">${esc(d.label)}</button>`).join('')
    +`</div>`;
  let body='';
  const d=defs.find(x=>x.id===roleSel);
  if(d){
    const rows=d.recs.filter(r=>!r.when||r.when(c));
    const open=rows.filter(r=>roleCurrent(c,r)!==roleWant(r));
    body='<div class="rolerecs">'
      +`<p class="dim" data-s="margin:8px 0 2px;font-size:var(--fs-sm)">${esc(d.blurb)}</p>`;
    // The importer is the real migration for a switcher, and it already
    // exists - this puts it in front of the person it is for instead of
    // leaving it a button inside the server list.
    if(d.imp) body+=`<div class="orow"><span class="ob"><span class="ol">${
        esc(t('role.import','Bring your settings across'))}</span><span class="oh">${
        esc(t('role.import.hint','Scans this machine for the configuration, shows you what it found, and asks before writing anything.'))
      }</span><span class="oa"><button class="ghost" data-act="d_importServers_152">${
        esc(t('role.import.cta','Look for it now'))}</button></span></span></div>`;
    body+=open.map(r=>{
      const cur=roleValueText(r.id, c[r.k]), want=roleValueText(r.id, r.v);
      if(!(r.k in roleTicks)) roleTicks[r.k]=true;
      return `<label class="orow"><input type="checkbox" ${roleTicks[r.k]?'checked':''} `
        +`data-ev-change="d_roleTick_153" data-change-args="${actArgs(r.k)}"><span class="ob">`
        +`<span class="ol">${esc(roleRowLabel(r.id,r.k))}</span>`
        +`<span class="oh">${esc(r.why)}</span>`
        +`<span class="ov">${t('role.change','now <b>{a}</b>, recommended <b>{b}</b>',
            {a:esc(cur), b:esc(want)})}</span></span></label>`;
    }).join('');
    if(open.length) body+=`<p class="oa u-mt-12px"><button data-act="d_applyRole_154">${
      esc(t('role.apply','Apply the ticked settings'))}</button></p>`;
    else if(rows.length) body+=`<p class="roledone">${esc(t('role.allset','Every recommendation for this is already how you have it.'))}</p>`;
    if(d.links.length) body+='<div class="rolelinks"><span class="dim">'
      +esc(t('role.where','Where these live:'))+'</span>'
      +d.links.map(([sk,lbl])=>`<a href="#" data-act="d_goSetting_155" data-args="${actArgs(sk)}">${esc(lbl)}</a>`).join('')
      +'</div>';
    body+='</div>';
  }
  hosts.forEach(h=>{ mountMarkup(h, head+body); });
}

export async function applyRole(btn){
  const c=window._lastCfg||{};
  const d=roleDefs().find(x=>x.id===roleSel); if(!d) return;
  const rows=d.recs.filter(r=>(!r.when||r.when(c))
    && roleCurrent(c,r)!==roleWant(r) && roleTicks[r.k]!==false);
  if(!rows.length){ toast(t('role.none','Nothing ticked.'), true); return; }
  await busy(btn, t('role.applying','Applying…'), async()=>{
    let n=0, bad=0;
    // One at a time and in order: these go through the settings
    // allowlist exactly as the rows themselves do, and a refusal must
    // be reported rather than swallowed by a parallel batch.
    for(const r of rows){
      try{
        const j=await api('config',`&name=${encodeURIComponent(r.k)}&value=${encodeURIComponent(r.v)}`);
        if(j && j.error){ bad++; toast(tErr(j.error), true); } else n++;
      }catch(_){ bad++; }
    }
    if(bad) toast(t('role.partial','{n} applied, {b} refused by the daemon.',{n,b:bad}), true);
    else toast(tn('role.done',n,'{n} setting applied.','{n} settings applied.'));
    // IDX_ON is decided at page boot and half the UI hangs off it, which
    // is why setIndexEnabled reloads too. Anything else just re-reads.
    if(n && rows.some(r=>r.k==='index_enabled')){ setTimeout(()=>location.reload(), 900); return; }
    if(n){ loadSettings&&loadSettings(); checkWelcome(); }
  });
}


export async function checkWelcome(){
  try{
    const cfg=await api('get_config');
    // AIU-25: a failed read is not an empty config. Taken as one it hid the
    // welcome card and published `{}` as `window._lastCfg` to the role
    // presets and the setup checklist. The next load asks again.
    if(!cfg || cfg.status===false || !cfg.config) return;
    const c=cfg.config.nzbfast||{};
    // Shared with the role presets and the setup checklist, which both
    // read the live config rather than being handed a copy of it.
    window._lastCfg=c;
    // TODO 19: the sign-out pill, on the ONE call every dashboard load
    // already makes. See `renderSignoutPill`.
    renderSignoutPill(c);
    const first = c.servers_configured===false;
    // §129 4c: state B - a server exists, nothing has ever downloaded.
    // `jobs_ever` is a STICKY daemon fact (queue, history, or a nonzero
    // lifetime usage bucket), not "is the queue empty right now", so
    // clearing history cannot drop a working install back into
    // onboarding. Older daemons do not send it; undefined must read as
    // "has run" so a dashboard served by one never hides cards it
    // cannot bring back.
    const ready = !first && c.jobs_ever===false;
    document.getElementById('welcomeCard').style.display = (first||ready) ? '' : 'none';
    // The checklist and the start routes are the two halves of one card:
    // one asks the setup questions, the other answers the question that
    // replaces them. Exactly one is on screen at a time.
    document.getElementById('setupSteps').style.display = first ? '' : 'none';
    document.getElementById('startHere').style.display = ready ? '' : 'none';
    if(first) renderSetupSteps(c);
    if(ready) renderStartRoutes(c);
    if(first||ready) renderWelcomeLook();
    // Unconditional: the role presets' other host is a settings card that
    // outlives onboarding, and somebody who moves to running everything
    // from Sonarr six months in should still be able to ask what that
    // shape is. Both hosts are written by this one call.
    renderRoles();
    // Only ADD the class here. showAllCards() removes it for the session,
    // and a re-poll must not undo that while the user is looking around.
    if(!first) document.body.classList.remove('firstrun');
    else if(!showAllCards.used) document.body.classList.add('firstrun');
    // Same rule for .nojobs, and one more on top: once a job exists the
    // class is gone for good. TODO §129 4c's contract is that telemetry,
    // once it has appeared, is never taken away again - so this may only
    // ever run in the removing direction after the first time.
    if(!ready){ document.body.classList.remove('nojobs'); checkWelcome.ran=true; }
    else if(!showAllCards.used && !checkWelcome.ran) document.body.classList.add('nojobs');
    // Show where things happen, from the daemon's real config - so the
    // first thing a new user learns is "save .nzb files there, finished
    // files appear here".
    const wd=document.getElementById('welcomeDirs');
    if(c.watch){
      const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
      // <bdi> keeps the LTR path atomic inside RTL prose (no-op under LTR).
      // Step 2 already names the downloads folder, so only the watch
      // folder is left to say here.
      mountMarkup(wd, c.watch?t('welcome.watch','Any <b>.nzb</b> file saved in <b>{p}</b> is picked up and downloaded automatically.',{p:'<bdi>'+esc(c.watch)+'</bdi>'}):'');
      wd.style.display=c.watch?'':'none';
    }
  }catch(_){}
  // The layout coach is gated on the two onboarding states this function
  // owns, so it cannot render until this has answered once - including
  // when the answer is "the fetch failed", which is not a first run.
  checkWelcome.settled=true;
  renderLayoutTip();
}

// #settings deep link: the wall's Settings pill points here, and it also
// makes "the settings screen" a URL you can bookmark or send to someone.
// Runs before checkWelcome so the welcome banner does not fight it.
// §Stage2: also #settings/g/<group> for a section and #settings/<card> for
// one card, so a help link can land on the row it is talking about.
export function applyRoute(){
  const initial=!navReady;
  _set_navRouting(true);
  try{
    const h=location.hash;
    if(h.startsWith('#settings')){
      // Read the sub-path BEFORE setView: with no group chosen yet it selects
      // the first one, which rewrites the hash - so reading it afterwards
      // always came back empty and every card link landed on Getting started.
      const sub=h.slice('#settings'.length).replace(/^\//,'');
      setView('settings');
      if(sub.startsWith('g/')) setGoGroup(sub.slice(2), true);
      else if(sub) { if(!setGoCard(sub)) setGoGroup('start', true); }
      else setGoGroup('start', true);
    } else {
      // #usage (the manual's Usage & System link): mark the page first so the
      // right cards paint and setView keeps the address; setDashTab's data
      // work waits for the end of this script on first load (its later
      // declarations, LAYOUT_EDIT, are read there).
      const wantSys=h==='#usage';
      const dash=document.getElementById('dashview');
      dash.dataset.dashtab=wantSys?'system':'overview';
      document.body.classList.toggle('tab-system', wantSys);
      setView('dash');
      if(initial){ if(wantSys) setTimeout(()=>setDashTab('system')); }
      else setDashTab(wantSys?'system':'overview');
    }
  } finally { _set_navRouting(false); }
}

// Silky charts: data arrives once per PERIOD, but a requestAnimationFrame
// loop redraws with a fractional scroll offset so the graphs glide at the
// display's refresh rate instead of stepping. Costs <1 ms/frame of canvas
// work, no extra network. Honors prefers-reduced-motion (falls back to
// the per-tick redraws).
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

export function drawAllCharts(frac){
  try{ drawSpeed(frac); }catch(_){}
  try{ if(rowOrder.length) drawStacked(document.getElementById('provChart'),rowOrder,provLive?frac:0); }catch(_){}
  try{ drawRes(resLive?frac:0); }catch(_){}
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

export function init_servers_diag(){

// Boot call, like every other one-shot loader on this page. Without it
// the strip was populated only by the non-English i18n re-render and by
// opening Settings, so an English dashboard showed the card empty until
// you happened to visit Settings. (Invisible until now: renderSetup was
// shadowed by the first-run checklist's renderer, so the strip's own
// callers were rendering the wrong thing anyway.)
loadSetup();


document.getElementById('ui_sounds').checked=getSndOn();

document.getElementById('ui_errpopup').checked=!!sndPrefs.popupErr;

paintSndBtn();

document.getElementById('ui_vol').value=Math.round(sndPrefs.vol*100);

document.getElementById('ui_spdmode').value=sndPrefs.speedMode;

document.getElementById('ui_tickmb').value=sndPrefs.tickMB>0?sndPrefs.tickMB:'';

document.getElementById('ui_tonesecs').value=sndPrefs.toneSecs;

document.getElementById('ui_tts').checked=!!sndPrefs.tts;

document.getElementById('ui_ttsrate').value=Math.round(sndPrefs.ttsRate*100);

document.getElementById('ui_ttsvol').value=Math.round(sndPrefs.ttsVol*100);

document.getElementById('ui_saylen').value=sndPrefs.sayLen||'short';

// Voice lists load asynchronously in most browsers - fill now and again
// when the browser announces them.
fillVoices();

if(typeof speechSynthesis!=='undefined') speechSynthesis.onvoiceschanged=fillVoices;

sndSpdUI();
 renderSndEvents();

document.getElementById('ui_notify').checked=notifyOn && typeof Notification!=='undefined' && Notification.permission==='granted';

document.getElementById('ui_prov_sort').value=provSortSecs();

document.getElementById('ui_herohist').checked=heroHist();

document.getElementById('ui_footsys').checked=footSys();

loadLookControls();

document.getElementById('ui_addask').checked=adEnabled();
 if(ctEl) ctEl.checked=cleanTitleEnabled();

document.getElementById('ui_droplayout').value=localStorage.nzbfastDropLayout||'lr';

document.getElementById('ui_dropem').value=localStorage.nzbfastDropEmphasis||'eq';

document.getElementById('ui_lang').value=LOCALES.includes(localStorage.nzbfastLocale)?localStorage.nzbfastLocale:'auto';

// Version never changes while the page is open - fetch it once, not per tick.
// Show OUR version, not the SABnzbd-compatibility string in `version`
// (that one exists so Sonarr/Radarr feature-gate correctly).
// "beta N" marks a between-releases build (local deploy or tester
// bundle); a published release comes back with beta:"" and shows bare.
api('version').then(v=>{ document.getElementById('ver').textContent='v'+(v.nzbfast||v.version)+(v.beta?' beta '+v.beta:''); }).catch(()=>{});

applyRoute();

_set_navReady(true);

// Publish the header's height so sticky things under it (the settings rail)
// know where it ends.
(function(){
  const h=document.querySelector('header'); if(!h) return;
  const set=()=>document.documentElement.style.setProperty('--hdrh', (getComputedStyle(h).position==='sticky'?h.offsetHeight:0)+'px');
  set();
  if(window.ResizeObserver) new ResizeObserver(set).observe(h); else addEventListener('resize',set);
})();

// Back/Forward and hand-typed or linked #usage / #settings/... addresses
// change only the hash; nothing used to listen, so they worked on a full
// page load alone.
window.addEventListener('hashchange', applyRoute);

checkWelcome();
}

