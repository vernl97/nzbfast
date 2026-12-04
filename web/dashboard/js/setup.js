// Main-page Setup strip - read-only "at a glance" of the key config, so
// you don't have to open Settings to see how things are set.
function renderSetup(c){
  const g=document.getElementById('setupGrid'); if(!g||!c) return;
  const cell=(k,v)=>`<div><div style="color:var(--dim);font-size:var(--fs-sm)">${k}</div><div style="margin-top:3px;word-break:break-word">${v}</div></div>`;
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
  g.innerHTML=[
    cell(t('setup.k.conns','Connections'),conns),
    cell(t('setup.k.providers','Providers'),tn('setup.providersN',(c.servers||[]).length,'{n} server','{n} servers')),
    cell(t('setup.k.out','Downloads'),esc(c.out_dir||'-')),
    cell(t('setup.k.watch','Watch folder'),esc(c.watch||'-')),
    cell(t('setup.k.api','Remote API'),c.has_apikey?t('setup.api.on','key set'):t('setup.api.off','open on LAN')),
    cell(t('setup.k.index','Indexing'),
      `<a href="#" onclick="return goSetting('indexing')">${esc(idxState)}</a>`),
    cell(t('setup.k.updchecks','Update notices'),c.update_checks?t('setup.on','On'):t('setup.off','Off')),
  ].join('');
}
// Fetch config once for the main-page strip (config rarely changes; a
// settings edit re-renders it via loadSettings).
async function loadSetup(){
  const c=((await api('get_config')).config||{}).nzbfast;
  // Also the main page's only source for the auto-tune state: the
  // Providers card explains a capped connection count, and a user who
  // never opens Settings must still get that explanation.
  if(c){ noteServerConfig(c); renderSetup(c); }
}
// Boot call, like every other one-shot loader on this page. Without it
// the strip was populated only by the non-English i18n re-render and by
// opening Settings, so an English dashboard showed the card empty until
// you happened to visit Settings. (Invisible until now: renderSetup was
// shadowed by the first-run checklist's renderer, so the strip's own
// callers were rendering the wrong thing anyway.)
loadSetup();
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
function capChip(cl, conns, today){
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
function renderServers(){
  srvDrawn=srvList.slice();
  const on=srvList.filter(s=>s.enabled!==false).length;
  document.getElementById('srvcount').textContent=srvList.length?` · ${t('set.srv.count','{on} of {n} active',{on,n:srvList.length})}`:'';
  // Busiest server's lifetime article tries - the baseline for telling a
  // primary (asked for ~everything) from a fill (asked only for the gaps).
  const maxTried=Math.max(0,...srvList.map(s=>s.tried||0));
  document.getElementById('srvlist').innerHTML=srvList.map((s,i)=>{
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
    <div class="srvrow" id="srvrow${i}"${en?'':' style="opacity:.45"'}>
      <span>${esc(s.host)}:${s.port}${s.tls?` <span class="dim" title="${escA(t('set.srv.tls.title','Encrypted connection to this server'))}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lock"/></svg></span>`:''}${en?'':` <span class="warn">· ${t('set.srv.disabled','disabled')}</span>`}${kill}${s.level>0?` <span class="dim">· ${t('set.srv.fill','fill level {n}',{n:s.level})}</span>`:''}${s.block_account?` <span class="dim" title="${escA(t('set.srv.paid.chip.title','every byte from this server is billed, so nzbfast never sends it traffic of its own: no automatic connection tests, no benchmark traffic, no header scans'))}">· ${t('set.srv.paid.chip','billed per byte')}</span>`:''}${s.group?` <span class="dim">· ${esc(s.group)}</span>`:''}${block}${comp}
        <span class="hint">${esc(connsLabel)}${tuneNote}${capNote}${s.username?' · '+esc(s.username):''}${s.retention_days>0?' · '+t('set.srv.retention','{n}d retention',{n:s.retention_days}):''}</span><span class="hint" id="srvtest${i}"></span></span>
      <label class="srvon" title="${escA(en?t('set.srv.disable.title','Take this server out of the pool without removing it'):t('set.srv.enable.title','Put this server back in the pool'))}"><input type="checkbox"${en?' checked':''} aria-label="${escA(t('set.srv.enable','Enable'))}" onchange="toggleServer(${i},this.checked?1:0,this)"></label>
      <button class="ghost" title="${escA(t('set.srv.test.title','Connect and authenticate to check this server is reachable'))}" onclick="testServerRow(${i},this)">${t('set.srv.test','Test')}</button>
      <button class="ghost" onclick="editServer(${i})">${t('set.srv.edit','Edit')}</button>
      <button class="ghost" onclick="delServer(${i},this)">${t('set.srv.remove','Remove')}</button>
    </div>`;}).join('')||`<div class="dim">${t('set.srv.none','no servers configured: add your provider below')}</div>`;
  document.getElementById('srvlist').insertAdjacentHTML('beforeend', backboneHints());
}
// Zero-network duplication advice: two enabled servers whose hosts
// resolve to the same backbone (the daemon computes it from the oracle's
// alias map) are one network under two brands. A 430 on one means the
// others almost never have the article, so they do not back each other
// up - say so at render time instead of waiting for the click-to-run
// diversity probe to prove it with traffic. Skipped when the user has
// already told us ("Provider network" group set the same on all of
// them), and passive: a dim note, no badge, no toast.
function backboneHints(){
  const by={};
  srvList.filter(s=>s.enabled!==false&&s.backbone).forEach(s=>{(by[s.backbone]=by[s.backbone]||[]).push(s);});
  return Object.entries(by).filter(([,l])=>{
    if(l.length<2) return false;
    const g=l[0].group;
    return !(g&&l.every(s=>s.group===g));
  }).map(([bb,l])=>{
    const hosts=l.map(s=>esc(s.host)).join(', ');
    return `<div class="hint" style="margin-top:8px;display:block">💡 ${
      t('set.srv.samebb','{hosts} look like the same network under different brands ({bb}). When one of them is missing an article, the others almost never have it, so they do not back each other up.',{hosts,bb:esc(bb)})} ${
      t('set.srv.samebb.group','If that is what you want, give them the same Provider network name so they are treated as one source.')} ${
      t('set.srv.samebb.cover','For real coverage, add a server on a different backbone: a subscription or a small block account both work.')} <a href="#" onclick="return goSetting('diversity')">${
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
async function _testSrv(i, remedy){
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
async function testServerRow(i,btn){ await busy(btn,t('busy.testing','Testing…'), ()=>_testSrv(i,true)); }
async function testAllServers(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  // srvDrawn, so `i` is the row it names: _testSrv reads srvDrawn[i] and
  // writes #srvtest<i>.
  await Promise.all((srvDrawn.length?srvDrawn:srvList).map((s,i)=>_testSrv(i)));
}); }
// The tick is the control AND the state readout, so a failed call has to
// put it back where it was - busy()'s label swap doesn't apply here.
async function toggleServer(i,on,box){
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
async function importServers(btn){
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
function editServer(i){
  srvEditIdx=i;
  srvEditKey=i>=0?srvKey(srvDrawn[i]||srvList[i]):'';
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
function paidSuggest(){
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
let grpSug=null;    // the daemon's answer: {backbone, suggest, same_as}
let grpSugHost='';  // the hostname that answer belongs to
async function groupSuggest(){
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
function groupSuggestRender(){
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
function showIdleEffective(e){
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
async function blockRefilled(btn){ await busy(btn,t('busy.saving','Saving…'), async()=>{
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
async function revealServerPass(){
  if(srvEditIdx<0) return;
  const now=await srvNowIndex(srvEditKey,srvEditIdx); if(now<0) return;
  const j=await api('server_secret',`&value=${now}`);
  if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
  const el=document.getElementById('sv_pass');
  el.value=j.password||''; el.type='text';
  document.getElementById('sv_reveal').style.display='none';
}
function srvFormData(){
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
function intOrBlank(v){ return v===''||isNaN(+v) ? '' : Math.max(0,Math.floor(+v)); }
async function saveServer(btn){ await busy(btn,t('busy.saving','Saving…'), async()=>{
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
async function testServer(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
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
async function measureCarry(btn,withOff){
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
      if(j.server_off){ out.innerHTML=carryOffNote(j.host||host); return; }
      // Not escapable, unlike the switch: the daemon refuses this one
      // outright, because an opt-in here would be an opt-in to making
      // the running job slower. And it does NOT promise "when the
      // download finishes" - the daemon's signal is raised by the
      // post-processing ticket as well as by the runner, so unpacking
      // and repair keep it up and that promise would come due early.
      if(j.downloading){
        out.innerHTML=`<span>${esc(t('set.srv.carry.busy','Not tested: a download is running. This test opens its own connections, so running it now would take capacity from the job. Unpacking and repair count as running too - try again when nothing is left in the queue.'))}</span>`;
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
function carryOffNote(host){
  return `<span>${esc(t('set.srv.carry.off','Switched off, so not tested: {host}.',{host}))} <a href="#" onclick="return carryWithOff(this)">${
    esc(t('set.srv.carry.includeoff','Include it in the check'))}</a></span>`;
}
function carryWithOff(a){ measureCarry(a,true); return false; }
// The sentence under the Measure button. Split out from the handler so
// the wording is one thing to read, and so the three cases it has to
// tell apart stay visible: no sockets granted, a carry that scales, and
// a carry that does not.
function carryText(j){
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
async function benchWarm(btn){ await busy(btn,t('busy.measuring','Measuring…'), async()=>{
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
async function delServer(i,btn){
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
async function refreshAllMeta(btn){ await busy(btn,t('busy.clearing','Clearing…'), async()=>{
  const j=await api('wall_refresh','&value=all');
  if(j.status) toast(tn('toast.metaCleared',j.reset,'Cleared metadata for {n} title - re-downloading in the background.','Cleared metadata for {n} titles - re-downloading in the background.'));
  else toast(tErr(j.error)||t('err.failed','failed'), true);
}); }
// OMDb free-key signup: the daemon submits the form (it only needs an
// email); the key arrives in the user's inbox with an activation link.
async function omdbSignup(btn){
  const email=document.getElementById('s_omdb_email').value.trim();
  if(!email||!email.includes('@')){ toast(t('toast.emailfirst','Enter your email address first.'), true); return; }
  await busy(btn,t('busy.requesting','Requesting…'), async()=>{
    const j=await apiPost('omdb_signup',{email});
    if(j.status) toast(t('toast.omdbReq','Requested! Check your inbox: activate via the link, then paste the key into the OMDb key field.'));
    else toast((tErr(j.error)||t('toast.omdbFail','signup failed'))+' - '+t('toast.omdbManual','you can request one manually at omdbapi.com/apikey.aspx'), true);
  });
}
async function compactIndex(btn){ await busy(btn,t('busy.compacting','Compacting…'), async()=>{
  const j=await api('index_compact','');
  if(j.status){
    const mb=Math.round((j.freed_bytes||0)/1048576);
    toast(mb>0?t('toast.compacted','Index compacted: {n} MB reclaimed.',{n:mb})
              :t('toast.compactedNone','Index compacted: already tight, nothing to reclaim.'));
  } else toast(tErr(j.error)||t('err.failed','failed'), true);
  refreshDbState();
}); }
async function wipeIndex(btn){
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
function predbToggles(){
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
async function refreshPredb(){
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
async function refreshProbe7z(){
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
async function refreshPesto(){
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
async function refreshPredbCorr(){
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
async function refreshCorrConfirm(){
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
async function startPredbSeed(){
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
const SB_CAT_BOXES=[['movies','s_sb_c_movies'],['tv','s_sb_c_tv'],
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
function saveScoreboardCats(src){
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
function sbCatCost(){
  const el=document.getElementById('sbCatCost'); if(!el) return;
  const n=SB_CAT_BOXES.filter(([,id])=>(document.getElementById(id)||{}).checked).length;
  const parts=[tn('sb.perday',n,'{n} request a day','{n} requests a day')];
  // The spot-check spends metered NZB downloads on top of the searches,
  // so a cost line that left it out would be understating the day.
  if((document.getElementById('s_scoreboard_calibrate')||{}).checked)
    parts.push(t('sb.perday.cal','plus up to {n} downloads for the spot-check',{n:5}));
  setHtml(el, parts.join(', '));
}
function sbToggles(){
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
async function refreshScoreboard(){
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
async function refreshSearchLog(){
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
async function clearSearchLog(btn){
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
function evictToggles(){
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
const EVICT_KIND_BOXES=[['movie','s_evict_k_movie'],['tv','s_evict_k_tv'],
                        ['software','s_evict_k_software'],['other','s_evict_k_other']];
function saveEvictKinds(src){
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
function dbCapOf(s){ return s.max_bytes ?? s.index_max_bytes ?? s.cap_bytes ?? 0; }
function dbCapText(v){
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
async function refreshDbState(){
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
function shrinkShortfall(j){
  return +(j.protected_keys||0) > 0
    ? t('toast.short.protected','The rest is protected: releases you have watchlisted, queued, downloaded or opened recently are never deleted to save space.')
    : t('toast.short.floor','That is as small as this database gets: what is left is its own structure, not releases.');
}
// One eviction pass now, against the saved limit, instead of waiting for
// the index to grow into it.
async function evictNow(btn){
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
async function shrinkIndex(btn){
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
async function previewEvict(btn){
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
let HEAL={};
// The read. Costs one full read of the folder's payload - that is the
// price of knowing whether the bytes are still the bytes - and nothing
// else at all.
async function healCheck(btn){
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
function healSay(html){
  const out=document.getElementById('healOut');
  if(!out) return;
  out.style.display='';
  setHtml('healOut', html);
}
// What the folder says, grouped by the download each damaged file would
// come back from - which is the daemon's own grouping and not a
// rearrangement here: one season folder legitimately holds files from
// several posts, and each episode is repaired from its own.
function healReport(){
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
      +(can?`<div style="margin-top:3px"><button class="ghost mini" data-sha="${escA(x.nzb_sha)}" onclick="healStart(this,this.dataset.sha)">${
          t('set.chk.repair','Repair this one')}</button></div>`:'')
      +`</div>`);
  }
  // Named apart from the loop's own `can` above: same question, whole
  // list rather than one row, and one shadowed name here would read as
  // the other one leaking out of the loop.
  const repairable=tg.filter(x=>x.source!=='none').length;
  if(repairable>1) parts.push(`<div class="u-mt-10px"><button class="ghost" onclick="healStart(this,'')">${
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
async function healStart(btn, sha){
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

document.getElementById('ui_sounds').checked=sndOn;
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
sndSpdUI(); renderSndEvents();
document.getElementById('ui_notify').checked=notifyOn && typeof Notification!=='undefined' && Notification.permission==='granted';
document.getElementById('ui_prov_sort').value=provSortSecs();
document.getElementById('ui_herohist').checked=heroHist();
document.getElementById('ui_footsys').checked=footSys();
loadLookControls();
document.getElementById('ui_addask').checked=adEnabled();
const ctEl=document.getElementById('ui_cleantitle'); if(ctEl) ctEl.checked=cleanTitleEnabled();
document.getElementById('ui_droplayout').value=localStorage.nzbfastDropLayout||'lr';
document.getElementById('ui_dropem').value=localStorage.nzbfastDropEmphasis||'eq';
document.getElementById('ui_lang').value=LOCALES.includes(localStorage.nzbfastLocale)?localStorage.nzbfastLocale:'auto';
// Version never changes while the page is open - fetch it once, not per tick.
// Show OUR version, not the SABnzbd-compatibility string in `version`
// (that one exists so Sonarr/Radarr feature-gate correctly).
// "beta N" marks a between-releases build (local deploy or tester
// bundle); a published release comes back with beta:"" and shows bare.
api('version').then(v=>{ document.getElementById('ver').textContent='v'+(v.nzbfast||v.version)+(v.beta?' beta '+v.beta:''); }).catch(()=>{});
// First-run welcome card: shown until a Usenet server is configured.
// Re-checked when the user comes back from Settings (where servers are
// added), so it disappears the moment setup is done.
// §Stage3: jump to one settings card from anywhere (the setup steps, and
// anything else that wants to point at a specific setting rather than at
// "Settings").
function goSetting(sk){ setView('settings'); setGoCard(sk); return false; }
// Escape hatch from the first-run view. Deliberately session-only, not a
// stored preference: once a server exists the class never comes back, so
// there is nothing to remember.
function showAllCards(){ showAllCards.used=true; document.body.classList.remove('firstrun'); }

