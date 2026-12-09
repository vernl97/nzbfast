// Dashboard module: indexer-logs (auto-modularized from web/dashboard.html)
import { mountMarkup, reconcileRows } from '../shared/dom.js';
import { paintPauseHint, pauseCostGB, qSel, selActive, selCheckHtml, updateSelBar } from './queue-actions.js';
import { JF_FOLD, drawerHtml, originGlyph, svgIc } from './appearance.js';
import { QUEUE_PAGE, fmtEta, fmtMB, jobEta, pollIdxStats, qCount, qMatched, qSearch, qTableSlots, qTruncated, tick } from './charts.js';
import { actArgs, api, busy, esc, fmtRate, gb, isTail, lastMbps, lastQ, lastStats, mustOk, num, openDrawer, paused, qDragging, setHtml, t, tErr, tStatus, tn, unit } from './core.js';
import { IDX_ON, LOCALE } from './env.js';
import { inSettings, srvList } from './ladder.js';
import { toast } from './upload.js';
import { displayTitle } from './layout.js';
import { fmtGB, restoreKbdFocus } from './modals.js';
import { catBadge, dupHeld, forceChip, healthBadge, identName, insChip, isForced, mediaBadge, pipeCardOn, pipeDetailHtml, ruleBadge, shapeBadge, storageEvidence, unforceBtn } from './queue.js';
import { paintQueueFree } from './servers.js';
import { goSetting } from './setup.js';
import { escA, landOnRow, loadSettings, setGoCard, showSettings, sizeStr } from './settings.js';
import { live } from './state.js';
import { runtime } from './runtime.js';

// §G: one refused provider's own sentence, INLINE - it used to be a
// title= and nothing else, which is invisible on every touch device -
// with the remedy named and a link to the settings row that carries it.
// The provider's wording is quoted verbatim: "max simultaneous IP
// addresses reached" tells the user what to do, and a paraphrase of it
// would not.
// `sourceIps` is a capacity refusal about WHERE the account is used
// from, not how many sockets it grants. Same back-off behaviour, and a
// completely different remedy: lowering the connection count need not
// help at all, so saying so would send the user at the wrong fix.
export function refusalDetailHtml(host, line, permanent, sourceIps){
  const fix=permanent
    ? t('prov.refused.fix.perm','Check the username and password for this server.')
    : sourceIps
    ? t('prov.refused.fix.ips','This account is in use from more addresses than your plan allows. That is about WHERE it is used, not how many connections - check for another device using it, or a router sending your traffic out by more than one route.')
    : t('prov.refused.fix.cap','Your plan will not give this many connections at once. Lower the connection count.');
  return `<div class="srvwhy ${permanent?'bad':'warn'}">${esc(line||'')}
    <span class="dim">${esc(fix)}</span>
    <a href="#settings/servers" data-act="go-server-settings" data-args="${actArgs(host)}">${
      t('prov.refused.open','Open this server’s settings')}</a></div>`;
}

// Put one server's settings row on screen, highlighted. Matched by host
// against the loaded list; if Settings has not been opened yet there is
// no list to search, so open it and try again once it has loaded.
// The strip across the top of the page while a provider is refusing the
// account. The row in the Providers card already says so, but that card
// sits below the queue and folds away; a dead login costs every download
// until it is fixed, so it is said where the eye lands first. Keyed on
// the host list so the 1 Hz poll does not rebuild a focused button.
export let provNoticeKey='';

export function paintProvNotice(servers){
  const el=document.getElementById('provnotice'); if(!el) return;
  const bad=(servers||[]).filter(sv=>sv&&sv.refused&&sv.refused.permanent);
  const k=bad.map(sv=>sv.host).join('\n');
  if(k===provNoticeKey) return;
  provNoticeKey=k;
  if(!bad.length){ el.classList.remove('on'); el.replaceChildren(); return; }
  // {host} inside the sentence, not bolded in front of it: word order is
  // the catalogue's to choose.
  mountMarkup(el, bad.map(sv=>`<div>${esc(t('prov.notice.rejected',
    '{host} is rejecting the username and password, so nothing downloads from it until they are fixed.',{host:sv.host}))}`+
    `<button class="ghost mini" data-act="go-server-settings-fix" data-args="${actArgs(sv.host)}">${esc(t('prov.notice.fix','Fix sign-in'))}</button></div>`).join(''));
  el.classList.add('on');
}

export function landOnServer(host){
  const go=()=>{
    const i=(srvList||[]).findIndex(s=>s.host===host);
    return i>=0 && landOnRow('srvrow'+i);
  };
  if(go()) return;
  if(!inSettings) showSettings();
  loadSettings().then(()=>{ if(!go()) setGoCard('servers'); });
}

export let searchResults=[];

// Poster thumbnails on the Browse results. Shares one preference with
// the wall's Releases table (`nzbfastRowArt`) - "show me posters in
// release lists" is one wish, and both surfaces carry their own
// visible control for it, so neither changes behind the user's back.
// Default ON: showing them is what was asked for; the toggle is there
// for whoever wants the tighter rows back.
export let browseArt = localStorage.nzbfastRowArt !== 'off';

// The <img> for a result, or ''. `art` is a URL the daemon only hands
// out when the file is really in its art cache; `onerror` covers the
// window between that check and this fetch, since art eviction runs on
// a timer. alt="" on purpose: the release name is spelled out in the
// very same cell, so a name here would be read out twice.
export function artImg(a){
  return a ? `<img class="rowart" loading="lazy" decoding="async" alt=""
    src="${esc(a)}">` : '';
}

// A REPAINT and never a re-search: `art` rides on the results already
// held, so flipping this asks the daemon nothing and cannot lose the
// results the user is looking at.
export function setBrowseArt(on){
  browseArt=!!on;
  localStorage.nzbfastRowArt=browseArt?'on':'off';
  renderSearch();
}

export async function doSearch(btn){ await busy(btn,t('busy.searching','Searching…'), async()=>{
  const q=document.getElementById('q').value;
  const j=await api('index_search',`&q=${encodeURIComponent(q)}`);
  // A busy index is not an empty answer: keep whatever is on screen,
  // toast the transient state, and let the next search try again.
  if(j && j.status===false){ toast(tErr(j.error)||j.error||t('err.rejected','rejected'),true); return; }
  searchResults=j.results||[];
  renderSearch();
}); }

export function renderSearch(){
  const qf=document.getElementById('qfilter').value;
  const list=qf?searchResults.filter(r=>(r.quality||'').includes(qf)):searchResults;
  mountMarkup(document.querySelector('#idx tbody'), list.map(r=>{
    // Software and unparsed rows have nothing stable to watch. A user
    // category does: it is a kind like any other here.
    const wkind=r.kind&&r.kind!=='software'&&r.kind!=='other'?r.kind:'';
    const wtip=wkind==='tv'?t('browse.watch.tv','add to the watchlist: auto-grab new episodes from now on')
      :wkind==='movie'?t('browse.watch.movie','add to the watchlist: auto-grab better versions from now on')
      :t('browse.watch.cat','add to the watchlist: auto-grab new posts in this category from now on');
    const watch=wkind
      ?`<button class="ghost" data-kind="${escA(wkind)}" data-title="${escA(r.title)}" data-year="${r.year||''}"
          data-act="watch-from"
          title="${escA(wtip)}" aria-label="${escA(wtip)}">☆</button>`
      :'';
    return `<tr><td>${browseArt?artImg(r.art):''}${esc(r.name)}${r.quality?`<span class="qbadge">${esc(r.quality)}</span>`:''}</td>
      <td class="nowrap">${fmtGB(r.size)}</td><td>${r.files}</td>
      <td class="${r.complete?'ok':'dim'}">${r.complete?t('browse.complete','complete'):t('browse.partial','partial')}${r.par2?' <span class="dim">+par2</span>':''}</td>
      <td class="u-ws-nowrap">${watch} <button data-act="grab-result" data-args="${actArgs(r.id)}" ${r.complete?'':'disabled'}>${t('browse.get','Get')}</button></td></tr>`;
  }).join('')
    ||`<tr><td colspan="5" class="dim">${searchResults.length?t('browse.nomatchq','no matches at that quality: clear the quality filter to see the rest'):t('browse.nomatch','no matches in the index yet: it grows as background scanning continues (status above)')}</td></tr>`);
}

// Browse-card status: what the index holds and whether it's growing.
// N7: a renderer now - the fetch (and the quick re-poll while a scan
// runs) lives in pollIdxStats, shared with the header pill.
export function renderIdxStatus(s){
  {
    const el=document.getElementById('idxStatus');
    if(!(s.groups||[]).length){
      mountMarkup(el, t('idx.off','Indexing is <b>off</b>. Nothing is being scanned.')+' '+
        `<button class="ghost mini" data-act="go-indexing-settings">${t('idx.choose','Choose what to index')}</button>`+
        `<span> ${t('idx.orpick','or pick your own newsgroups in ⚙ settings → Indexing.')}</span>`+
        (s.releases?` <span>${t('idx.leftover','({n} releases from an earlier scan remain searchable.)',{n:s.releases})}</span>`:''));
    } else {
      const kf=n=>n>=1000?Math.round(n/1000)+'k':''+n;
      // stats_cold: the daemon could not read the database yet (restart
      // window, every read path busy). "0 releases indexed" there is the
      // dashboard lying about a populated index - say it is still
      // reading instead, and ask again shortly.
      mountMarkup(el, (s.stats_cold
          ?t('idx.cold','Still reading the index; figures appear in a moment.')
          // The scanned-group list is read-once detail: the count stays
          // on screen, the names ride in the tooltip.
          :`<span title="${escA(s.groups.join(', '))}">`
            +t('idx.status2','{n} releases indexed ({c} complete) · scanning {g} newsgroups every {min} min; grows in the background.',
            {n:s.releases, c:s.complete, g:s.groups.length, min:Math.max(1,Math.round(s.interval_secs/60))})+'</span>')+' '+
        (s.paused==='paused'
          ?`<b>${t('idx.paused','paused')}</b> <button class="ghost mini" data-act="resume-indexing">${t('idx.resume','Resume indexing')}</button>`
        :s.paused==='downloading'
          // Not an error and not a stall: the user asked for this, and it
          // ends by itself. Say so, rather than looking stuck.
          ?`<b>${t('idx.pausedl','paused while downloading')}</b> <span>${t('idx.pausedl.hint','resumes on its own when the queue drains.')}</span>`
        // Pause stays reachable DURING a scan - that is precisely when
        // someone wants it, and the scan branch used to offer no button
        // at all, so the control vanished exactly when it was needed.
        :`${s.scanning
            ?`<b>${t('idx.scanning','scanning {g}, {n} headers…',{g:esc(s.group), n:kf(s.headers_done)})}</b>`
            :`<button class="ghost mini" data-act="scan-now">${t('set.idx.scannow.btn','Scan now')}</button>`
          } <button class="ghost mini" data-act="pause-indexing">${t('idx.pause','Pause indexing')}</button>`));
    }
  }
}

// The master switch. Unlike every other setting on the page this one
// changes what the page IS - which nav pills exist, which cards exist,
// which settings cards exist - and all of that is decided once at load
// from a server-stamped token. So save, then reload: re-deriving the
// whole shell in place would mean a second implementation of the boot
// path, kept in sync by hand, for a control that gets used once.
// The hash survives a reload, so settings stays open on this card.
export async function setIndexEnabled(el){
  const on=el.checked;
  el.disabled=true;
  try{
    mustOk(await api('config',`&name=index_enabled&value=${on?1:0}`));
  }catch(e){
    // This catch was dead until mustOk: api() resolves its failures, so
    // a refused save fell straight through to the toast and the reload
    // below, and the switch stayed where the click left it while the
    // daemon's answer said the opposite. Put the switch back and say
    // WHY, in the daemon's words - a bare "did not accept it" is the
    // one thing the person cannot act on.
    el.disabled=false; el.checked=!on;
    toast(e.refused?e.message:t('toast.idxfail','Could not change that. The daemon did not accept it.'), true);
    return;
  }
  toast(on?t('toast.idxon','Indexer on. Choose what to index below.')
          :t('toast.idxoff','Indexer off. Nothing is scanned, fetched or stored.'));
  // Long enough to read the toast, short enough not to feel broken.
  setTimeout(()=>location.reload(), 900);
}

// Off-state footnote: how much disk the kept database is still using.
// Only asked for when it is the answer to a question the user can see
// (the delete button sits right under it).
export async function idxLeftoverLine(){
  if(IDX_ON) return;
  const el=document.getElementById('idxLeftover'); if(!el) return;
  try{
    const s=await api('index_stats');
    // Cold stats (restart window, database busy): the release count is
    // a placeholder zero, and "{size}, 0 releases" would be a lie about
    // a kept database. Leave the line for the retry to fill in.
    if(s.stats_cold&&s.file_bytes){ setTimeout(idxLeftoverLine, 2000); return; }
    mountMarkup(el, s.file_bytes
      ? t('set.idx.leftover','An index from earlier scanning is still on disk: <b>{size}</b>, {n} releases. It is not being read or added to.',
          {size:sizeStr(s.file_bytes), n:num(s.releases||0,0)})
      : t('set.idx.noleftover','Nothing is stored: this indexer has never run here.'));
  }catch(e){}
}

export async function setIdxPaused(btn,on){
  await busy(btn, on?t('busy.pausing','Pausing…'):t('busy.resuming','Resuming…'), async()=>{
    mustOk(await api('config',`&name=index_paused&value=${on?1:0}`));
    toast(on?t('toast.idxpaused','Indexing paused. It stays off until you resume it.')
            :t('toast.idxresumed','Indexing resumed.'));
    setTimeout(pollIdxStats, 400);
  });
}

export async function scanNow(btn,depth){ await busy(btn,t('busy.starting','Starting…'), async()=>{
  mustOk(await api('index_scan_now', depth?`&value=${depth}`:''));
  toast(depth?t('toast.deepscan','Deep scan of the last {n} headers started.',{n:(+depth).toLocaleString(LOCALE)}):t('toast.scan','Scan started.'));
  setTimeout(pollIdxStats, 700);
}); }

// There used to be a one-click "Start indexing TV & movies" here, which
// subscribed two groups the user never named. Whatever gets indexed is
// now chosen in ⚙ settings → Indexing and nowhere else, so there is no
// path where nzbfast picks a topic on someone's behalf.
// mustOk, not a bare await: index_get answers busy, not-found and a
// failed enqueue as {status:false}, and this used to say "Added to the
// queue" over every one of them. web/wall.html's grab is the same
// contract written out longhand.
//
// `held` is the addfile contract (the upload path below reads it the
// same way): a release the daemon parked as a paused duplicate has not
// joined the queue to run, and "Added to the queue" said it had (sweep
// front-misc-3, 20 Nov 2026). THIS IS ONLY THE PAGE HALF: as of 20 Nov
// 2026 the daemon's index_get (m_index_get in
// crates/nzbfast-api/src/api/index.rs) does NOT send `held` yet, so this
// branch never fires and a held grab still toasts as queued. The finding
// stays open until index_get returns `held` the way addfile does. An
// answer without the field reads as not held.
export async function grab(id,btn){ await busy(btn,t('busy.getting','Getting…'), async()=>{
  const j=mustOk(await api('index_get',`&id=${id}`)); tick();
  toast((j.held||[]).length
    ? t('toast.addedHeld','Added, but held as a duplicate of something you already have: it waits, paused, until that copy fails. Use ⏫ on the row to download it anyway.')
    : t('toast.queued','Added to the queue.'));
}); }

// The progress bar's word for a download that is not moving, or null.
// One message, in the bar, instead of a grey "no data for 58s" in the
// middle plus a "stalled" in the ETA column that said the same thing
// twice and neither loudly. Three cases, because they have different
// causes and different fixes:
//  - the daemon named a cause (a server down, full, or refusing the
//    sign-in): that sentence, always a warning - it is actionable;
//  - bytes arrived earlier and then stopped: "stalled";
//  - nothing has arrived yet: "waiting for first data" - "stalled" is
//    the wrong word for a job that never moved. It stays neutral for
//    the first STALL_WARN_SECS, the time an ordinary first dial and
//    first article take, then turns amber.
// `kind` is jobEta's verdict, so a row still connecting is not caught.
export const STALL_WARN_SECS=30;

export function stallMsg(s,kind){
  if(!s||s.status!=='Downloading') return null;
  const a=s.activity||'';
  if(a==='server_unreachable'||a==='server_capacity'||a==='server_refused')
    return {warn:true,text:actLine(s)};
  if(kind!=='stalled') return null;
  const secs=+s.activity_secs||0;
  const got=(+s.mb||0)-(+s.mbleft||0)>0;
  const dur=secs>0?fmtEta(secs):'';
  if(got) return {warn:true,text:dur
    ?t('queue.stall.stopped','Stalled · no data for {d}',{d:dur})
    :t('queue.stall.stoppedbare','Stalled')};
  return {warn:secs>=STALL_WARN_SECS,text:dur
    ?t('queue.stall.first','Waiting for first data · {d}',{d:dur})
    :t('queue.stall.firstbare','Waiting for first data')};
}

// "What is happening right now" sub-line under the active row's progress
// bar (Gary, 2 Aug: a 30-40 s flatline had no explanation anywhere).
// `activity` is a daemon token; the phrase is composed here so it is
// translatable. `activity_detail` is a server name (or "host +N"),
// language-neutral.
export function actLine(s){
  if(s.status!=='Downloading'&&!isTail(s)) return '';
  const d=esc(s.activity_detail||'');
  switch(s.activity){
    case 'preflight':return t('queue.act.preflight','checking availability');
    case 'connecting':return t('queue.act.connecting','connecting to {s}',{s:d});
    case 'reconnecting':return t('queue.act.reconnecting','reconnecting to {s}',{s:d});
    case 'waiting':return t('queue.act.waiting','no data for {n}s',{n:s.activity_secs||0});
    // A flatline WITH a named cause. The plain 'waiting' above says how
    // long; these say who and why, which is the difference between a row
    // the user can act on and a row that just sits there (soak, 12 Aug:
    // 25 minutes at zero bytes behind a capped account, and the only
    // place that named the provider was a report the wedged job never
    // reached).
    case 'server_unreachable':return t('queue.act.srvdown','{s} has not answered for {n}s - waiting for it to come back',{s:d,n:s.activity_secs||0});
    case 'server_capacity':return t('queue.act.srvcap','{s} is at its connection limit ({n}s) - waiting for a slot',{s:d,n:s.activity_secs||0});
    case 'server_refused':return t('queue.act.srvrefused','{s} rejected the sign-in ({n}s) - check its username and password',{s:d,n:s.activity_secs||0});
    case 'fetching':return d?t('queue.act.fetching','downloading from {s}',{s:d}):t('queue.act.downloading','downloading');
    case 'verifying':return t('queue.act.verifying','verifying');
    // The four phases of an engine repair, since 12 Sep 2026, and the
    // same failure `extracting` below it answers: a set with real
    // damage folds for minutes (half an hour at the sizes the daemon
    // used to refuse outright) and this said one static word for all
    // of it, which reads as a hang. `pct` is the WHOLE repair banded
    // across the four phases by the daemon, so it rises once through
    // them rather than resetting four times; the phase word says which
    // part of the work is running, because their costs are unrelated
    // and a bar with no label cannot say why it slowed down. Absent -
    // no `s.repair` - for the stretches of a repairing section that are
    // not an engine repair at all, chiefly the recovery-volume
    // side-fetches, where the bare word is still the true answer.
    case 'repairing':{
      const r=s.repair;
      if(r){
        const n=Math.round(r.pct||0);
        switch(r.phase){
          case 'verify':return t('queue.act.rep.verify','repairing: checking the files, {n}%',{n});
          case 'fold':return t('queue.act.rep.fold','repairing: reading the good blocks, {n}%',{n});
          case 'solve':return t('queue.act.rep.solve','repairing: rebuilding the missing blocks, {n}%',{n});
          case 'write':return t('queue.act.rep.write','repairing: writing the repaired files, {n}%',{n});
        }
      }
      return t('queue.act.repairing','repairing');
    }
    // TODO 205: the DISK unpack ladder, with numbers when it has them.
    // It runs for minutes on a big obfuscated set (issue #47: 130
    // volumes on a NAS), and until now it printed this one word for
    // every one of them - which reads as a hang, exactly as the bare
    // "Moving · moving files" did before U1. `unpack` is present only
    // while that ladder is running; the in-stream path has its own
    // lane on the pipeline card and never sends it. Front-loaded like
    // the rest: the bytes are the part that moves.
    case 'extracting':{
      const u=s.unpack;
      const vols=u&&u.volumes>1?u.volumes:0;
      // TODO 101: the volume-eating mode is a choice with a consequence
      // the user has to be able to see WHILE it runs - once the parts
      // are gone a failure means fetching the download again, and until
      // this clause the only places that said so were the drawer that
      // asked and a report afterwards. Deliberately the disk-full
      // drawer's OWN button label, not a sentence of its own: the row
      // and the drawer then name the choice with one vocabulary, and it
      // is a string all 27 catalogues already carry, so the row says it
      // in the user's language on the day it ships.
      const eat=u&&u.eating?' \u00b7 '+t('hist.space.eat','extract in place'):'';
      if(u&&u.total>0){
        const p={a:gb(u.done),b:gb(u.total),u:unit('GB'),n:vols};
        return (vols?t('queue.act.unpackvols','unpacking {a} of {b} {u} across {n} volumes',p)
                    :t('queue.act.unpackbytes','unpacking {a} of {b} {u}',p))+eat;
      }
      // The count lands before the first volume set is parsed, so this
      // is the shape a just-started ladder shows.
      if(vols) return t('queue.act.unpackcount','unpacking {n} volumes',{n:vols})+eat;
      return t('queue.act.extracting','unpacking')+eat;
    }
    // U1: the write-out tail in plain words. A row at 100% saying
    // nothing but "Moving · moving files" read as a hang; the sentence
    // says the download itself is over. Front-loaded so the actline's
    // ellipsis keeps the part that matters.
    case 'finalizing':return t('queue.act.tailwrite','writing the last files to your folder - the download itself is done');
    // The daemon's own tail, stage by stage (serve/daemon.rs
    // note_tail_stage). These used to be indistinguishable from
    // unpacking, because the pipeline's last token was "extracting" and
    // nothing overwrote it before the row left the queue - so a tail
    // that took minutes read as an unpack that never ended. Each
    // sentence is front-loaded: the line ellipsizes to the column.
    case 'unlocking':return t('queue.act.unlocking','trying saved passwords to unpack this');
    case 'identifying':return t('queue.act.identifying','looking up what this release is');
    case 'renaming':return t('queue.act.renaming','tidying up and naming the files');
    case 'scripting':return t('queue.act.scripting','running your post-processing script');
    // TODO 200: the tail parked behind the index write mutex. Gary's
    // two 20 Aug rows said "unpacking" for 14 and 27 minutes of
    // exactly this, and a bare status word that runs for minutes reads
    // as a hang. Front-loaded like the others: the first clause is the
    // one the ellipsis keeps.
    case 'indexwait':return t('queue.act.indexwait','waiting for index maintenance to let go - the download and unpack are done');
  }
  return '';
}

// Download, verify and unpack run AT THE SAME TIME on the active job, so
// the row draws one bar - the download - with a labelled lane under it
// for each of the other two. A lane that keeps pace with the bar is the
// healthy case; a lane well short of it is lag.
//
// The three figures have different denominators: download is bytes over
// the job's total, verify is par2 blocks over the set, unpack is bytes
// written over the extracted size. A screenshot read "35%" downloaded
// beside "verifying 36%", which is not a contradiction but looked like
// one. So a band is capped at the fill (it can never run ahead of it),
// the exact counts stay in the cell's tooltip, and a stage is only
// called "behind" past PIPE_LAG points - inside that the denominators
// alone explain the difference.
export const PIPE_LAG=10;

export function pipeStages(dlPct, st){
  const out={bands:[],behind:[],bad:0,active:[]};
  if(!st||!st.active) return out;
  const v=st.verify;
  if(v && v.blocks_total>0 && v.blocks_done>0){
    const p=Math.min(100, v.blocks_done*100/v.blocks_total);
    out.bands.push({k:'verify',pct:Math.min(p,dlPct)});
    out.active.push('verify');
    if(dlPct-p>PIPE_LAG) out.behind.push({k:'verify',n:Math.round(dlPct-p)});
    out.bad=v.blocks_bad||0;
  }
  const ew=(st.files||[]).reduce((a,f)=>a+(f.written||0),0);
  const es=(st.files||[]).reduce((a,f)=>a+(f.size||0),0);
  if(es>0 && ew>0){
    const p=Math.min(100, ew*100/es);
    out.bands.push({k:'extract',pct:Math.min(p,dlPct)});
    out.active.push('extract');
    if(dlPct-p>PIPE_LAG) out.behind.push({k:'extract',n:Math.round(dlPct-p)});
  }
  return out;
}

// "0.49 / 18.43 GiB": two sizes in one unit say the unit once. When the
// units differ ("850.0 MiB / 1.20 GiB") both keep theirs.
export function sizePair(aMB, bMB){
  const a=fmtMB(aMB), b=fmtMB(bMB), sp=a.lastIndexOf(' ');
  return (sp>0&&b.endsWith(a.slice(sp)))?a.slice(0,sp)+' / '+b:a+' / '+b;
}

export function pipeInlineHtml(s, dlPct){
  const st=lastStats;
  if(!st||!st.active) return {strips:'',cls:'',lag:'',lagTip:'',meta:'',tip:''};
  const parts=[`${t('lane.download','downloading')} ${gb(st.downloaded)} / ${gb(st.total)} ${unit('GB')}`];
  const v=st.verify;
  if(v && v.blocks_total>0)
    parts.push(`${t('lane.verify','verifying')} ${v.blocks_done}/${v.blocks_total} ${t('lane.blk','blk')}${v.blocks_bad?` · ${t('lane.bad','{n} bad',{n:v.blocks_bad})}`:''}`);
  const ew=(st.files||[]).reduce((a,f)=>a+(f.written||0),0);
  const es=(st.files||[]).reduce((a,f)=>a+(f.size||0),0);
  if(es>0) parts.push(`${t('lane.extract','unpacking')} ${gb(ew)} / ${gb(es)} ${unit('GB')}`);
  const g=pipeStages(dlPct, st);
  // One bar, not three. The fill is the download; verify and unpack are
  // two 3px strips along its bottom edge, verify above unpack, each on a
  // faint full-width track so it reads as a gauge (a bare 2px stripe once
  // passed for decoration). Same 0-100 scale as the fill and capped at it
  // (pipeStages), because their raw denominators differ from the
  // download's - so a strip ending short of the fill's edge is exactly
  // that stage's lag, and each stage can lag on its own. A stage past
  // PIPE_LAG behind turns its strip amber and is named in words in the
  // bar; a stage keeping up says nothing, since the strip already shows
  // it. The labelled per-stage detail is the card a click on the bar
  // opens as a row under this one (togglePipeCard).
  const vp=(v&&v.blocks_total>0)?Math.min(dlPct,100*v.blocks_done/v.blocks_total):null;
  const xp=es>0?Math.min(dlPct,100*ew/es):null;
  const lagOf=k=>g.behind.some(b=>b.k===k);
  const strip=(k,p)=>`<span class="qstrip ${k}${lagOf(k)?' lag':''}"><i data-s="width:${p}%"></i></span>`;
  const strips=(vp!==null||xp!==null)?`<span class="qstrips" aria-hidden="true">${
    vp!==null?strip('verify',vp):''}${xp!==null?strip('extract',xp):''}</span>`:'';
  const cls=strips?' has-strips'+(vp!==null&&xp!==null?' has-2strips':''):'';
  const word={verify:t('lane.verify','verifying'),extract:t('lane.extract','unpacking')};
  const pctOf={verify:vp,extract:xp};
  const lag=g.behind.map(b=>`${word[b.k]} ${Math.round(pctOf[b.k]||0)}%`).join(' \u00b7 ');
  const lagTip=g.behind.map(b=>t('lane.behind','{s} {n}% behind',{s:word[b.k],n:b.n})).join(' \u00b7 ');
  // Bad blocks are the one fact the layers cannot show, so they keep a word.
  const meta=g.bad?` <span class="bad pipemeta">${esc(t('lane.bad','{n} bad',{n:g.bad}))}</span>`:'';
  return {strips, cls, lag, lagTip, meta, tip:parts.join(' \u00b7 ')};
}

export function whyChip(s){
  // The verdict is about SPEED, so it sits in the middle of the bar, on
  // the same line as the MB/s it explains - not on a line of its own
  // under the name, where it read as a remark about the release. The
  // middle is free on a clean fetch (stall and setup text only fill it
  // when the row is not fetching, and then there is no verdict).
  if(isTail(s)) return '';
  // §129 4b: when the attribution engine has a shortfall verdict for
  // THIS job, say so in one clause right where the eye already is.
  // "line" and "unknown" stay silent here - a row running at line
  // speed needs no caveat, and a verdict still forming is not news.
  const w=lastQ&&lastQ.whyslow;
  const whyTxt=(s.status==='Downloading'&&w&&w.nzo_id===s.nzo_id
    // 'provider' is left to the drawer: "your providers are the limit"
    // is the verdict on most healthy setups (the line outruns the
    // Usenet servers) and nothing on this page changes it, so on the
    // row it read as a standing warning. The layers kept here each name
    // something on the user's side of the wire.
    &&['cpu','client','disk','limit','missing','fleet','knee','solecap'].includes(w.layer))
    ?whyPhrase(w):'';
  // ...and it is a CONTROL, not a remark. The panel that backs this
  // sentence up - what the line can do, what the providers delivered,
  // the per-provider rates, the disk write test - is in this row's
  // drawer, and nothing on the row said so. Clicking the verdict opens
  // it and scrolls to it. The silence rules above are unchanged: no
  // chip on a row running at line speed, and none on a verdict still
  // forming, so this cannot turn into a "still gathering evidence"
  // badge on every row in the queue.
  if(!whyTxt) return '';
  return `<button type="button" class="whychip" title="${
    escA(whyTxt+' \u00b7 '+t('diag.open','Why is this slow? Open the evidence behind this verdict.'))
  }" data-act="open-why-slow" data-stop="1" data-args="${actArgs(s.nzo_id)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-help"/></svg>${whyTxt}</button>`;
}

// A finishing row says what it is doing once, at the left of its bar,
// where the percentage sits on a downloading row - not beside the
// category, again under the name and a third time in the ETA column.
// `pct` says whether the bar's own percentage follows the message: a
// repair sentence carries its own, and a stage with no figure has none.
export function tailMsg(s){
  const u=s.unpack;
  switch(s.activity){
    case 'extracting':{
      const vols=u&&u.volumes>1?u.volumes:0;
      const eat=u&&u.eating?' \u00b7 '+esc(t('hist.space.eat','extract in place')):'';
      // Bytes with a total are already the bar's fill and its right-hand
      // figures; a bare volume count is the only figure there is.
      const m=(u&&u.total>0)||!vols?esc(tailPhase(s)):actLine(s);
      return {m:m+eat,pct:!!(u&&u.total>0)};
    }
    case 'repairing':return s.repair?{m:actLine(s),pct:false}:{m:esc(tailPhase(s)),pct:false};
    case 'verifying':return {m:esc(tailPhase(s)),pct:false};
  }
  return {m:actLine(s)||esc(tailPhase(s)),pct:false};
}

// The short word for a finishing row's stage: the stage itself when
// the daemon names one, "Finishing" otherwise.
export function tailPhase(s){
  const w={verifying:t('queue.act.verifying','verifying'),
    extracting:t('queue.act.extracting','unpacking'),
    repairing:t('queue.act.repairing','repairing'),
    finalizing:t('queue.act.finalizing','moving files'),
    indexwait:t('queue.act.indexwait.short','index busy')}[s.activity];
  if(!w) return s.finishing?t('queue.state.finishing','Finishing'):tStatus(s.status);
  return w.charAt(0).toLocaleUpperCase()+w.slice(1);
}

// §129 4b: the verdict phrase for a whyslow payload. Tokens and
// numbers come from the daemon (serve/whyslow.rs); every sentence is
// composed here so it is translatable. The detail is only ever a
// server name, language-neutral by construction.
export function whyPhrase(w){
  const d=w.detail?esc(String(w.detail).replace(/^(news|reader)\./,'')):'';
  switch(w.layer){
    case 'limit':return t('diag.layer.limit','held at your speed limit');
    case 'line':return t('diag.layer.line','running at line speed');
    case 'disk':return t('diag.layer.disk','storage is not keeping up');
    case 'cpu':return t('diag.layer.cpu','this machine is at its CPU limit');
    case 'client':return t('diag.layer.client','held up inside nzbfast (decode, verify or disk writes)');
    case 'provider':return d?t('diag.layer.provider.host','{s} is the limit',{s:d})
      :t('diag.layer.provider','your providers are the limit');
    // TODO 312 item 3: OUR OWN cap, and the one verdict on this list
    // whose remedy is a control on this page. Deliberately numberless,
    // like every other arm here: the timeline replays past verdicts
    // carrying only a layer and a token, so a sentence built out of
    // this second's figures would be false the moment it was replayed.
    // The numbers ride in the panel's receipts line, where they belong
    // by the module's own rule.
    case 'fleet':return t('diag.layer.fleet','held by the connection budget nzbfast set for itself, not by your providers');
    // TODO 312 item 7: our own MEASUREMENT, which is neither the
    // provider refusing nor the budget above taking. Detail is the host,
    // exactly as the provider arm's is, and the sentence names it -
    // "one of your providers" sends nobody anywhere, and on a
    // multi-provider install it is the difference between a verdict a
    // reader can act on and one they cannot. Numberless like every
    // other arm here: the timeline replays past verdicts carrying only
    // a layer and a token, so this second's figures would be false the
    // moment they were replayed. They ride in the receipts line.
    case 'knee':return d?t('diag.layer.knee.host','{s} is held at a connection limit nzbfast measured itself, not one your provider set',{s:d})
      :t('diag.layer.knee','held at a connection limit nzbfast measured itself, not one your provider set');
    // TODO 318: ONE server has this post and its PROVIDER caps it. Not
    // the provider arm above, whose sentence invites switching away
    // from the named host - here that host is the only one with the
    // content, so switching away finishes nothing. Not the fleet or
    // knee arms either: those are our own number and are fixed on this
    // page, and no setting here lifts a provider's ceiling. Numberless
    // like every other arm, for this list's standing reason - the
    // timeline replays past verdicts carrying only a layer and a token,
    // so this second's figures would be false the moment they were
    // replayed. They ride in the receipts line.
    case 'solecap':return d?t('diag.layer.solecap.host','{s} is the only one of your providers that still has this post, and it will not give any more connections right now',{s:d})
      :t('diag.layer.solecap','only one of your providers still has this post, and it will not give any more connections right now');
    // Not a layer of the stack at all: the run is asking for articles
    // that are not there, and a miss costs a round trip and returns no
    // bytes. Without this the same evidence read as a shaped provider,
    // and the verdict named a host that was doing nothing wrong.
    // ...and WHICH of the two situations that produce this identical
    // picture, when the evidence licenses saying. A release grabbed the
    // hour it pre'd 430s everywhere while the backbones fill in, and a
    // taken-down one 430s everywhere forever; the reader's move is
    // opposite in the two cases, and one sentence covering both told
    // Gary neither. The daemon decides (serve/whyslow.rs missing_case)
    // and only ever sends a token, so the claim and its bar live in one
    // place and this stays a sentence.
    case 'missing':{
      const age=+w.post_unix>0?Math.max(0,Date.now()/1000-w.post_unix):0;
      // The timeline replays past verdicts and carries no date with
      // them, so each arm has a dateless form of the same claim.
      if(d==='young') return age
        ?t('diag.layer.missing.young.age','much of this post has not reached your providers yet - it was posted only {a} ago, so waiting may still finish it',{a:postAge(age)})
        :t('diag.layer.missing.young','much of this post has not reached your providers yet - it was posted very recently, so waiting may still finish it');
      if(d==='gone') return t('diag.layer.missing.gone','much of this post is missing on more than one provider and is too old to still be arriving - waiting will not help');
      return t('diag.layer.missing','much of this post is missing, so the requests come back empty');
    }
  }
  return t('diag.layer.unknown','still gathering evidence');
}

// A post's age for the sentences above. Coarse on purpose: the claim it
// supports is "hours, not days" or the reverse, and a figure that
// churned every second would read as precision this does not have.
export function postAge(secs){
  // The counts are hoisted, not inlined: extract.js scrapes tn() with a
  // COMMA-FREE count expression, so `Math.max(1,...)` inline would have
  // dropped diag.age.min.one/.many out of every catalogue silently.
  const mins=Math.max(1,Math.floor(secs/60));
  if(secs<3600) return tn('diag.age.min',mins,'{n} minute','{n} minutes');
  const hours=Math.round(secs/3600);
  if(secs<48*3600) return tn('diag.age.hour',hours,'{n} hour','{n} hours');
  const days=Math.round(secs/86400);
  return tn('diag.age.day',days,'{n} day','{n} days');
}

// The label for wherever a line ceiling's provenance needs to travel
// into a sentence - `fleet_bound`'s own doc states the limit plainly:
// the fleet arithmetic is only ever as good as this anchor, and it may
// be a figure the user TYPED rather than one anything measured. Shared
// by the panel's bar and its receipts line, and by the server editor's
// carry probe (`carryText` below), so the three cannot drift apart on
// what "measured" versus "your line speed setting" means.
export function anchorSrcLbl(src){
  return {measured:t('diag.src.measured','measured'),
    line:t('diag.src.line','your line speed setting'),
    // §210 (d): the mark is this machine's own link, not the line.
    link:t('diag.src.link',"this machine's network link")}[src]||'';
}

// The panel itself: the verdict WITH its receipts. The three-layer gap
// (line ceiling / what the providers delivered / right now), the
// per-provider table where shaping is visible by inspection, and the
// verdict timeline for this job. A bar is only drawn when its number
// exists - absence renders as absence, never as a guess.
export function whyslowBlock(s){
  const w=lastQ&&lastQ.whyslow;
  if(!w||w.nzo_id!==s.nzo_id) return '';
  // `hardware_src` can additionally be "bench" (a probe that beat the
  // anchor), which `anchorSrcLbl` does not carry - `anchor_src` never
  // is one, see whyslow.rs's `anchor()`.
  const srcLbl=w.hardware_src==='bench'?t('diag.src.bench','probed'):anchorSrcLbl(w.hardware_src);
  const bars=[
    [t('diag.bar.now','right now'), +w.achieved_bps||0, ''],
    [t('diag.bar.envelope','providers delivered'), +w.envelope_bps||0, ''],
    [t('diag.bar.hardware','line ceiling'), +w.hardware_bps||0, srcLbl],
  ].filter(b=>b[1]>0);
  const mx=bars.reduce((a,b)=>Math.max(a,b[1]),1);
  const barHtml=bars.length>=2?bars.map(([lbl,v,src])=>
    `<div class="drow"><span class="dname dim" data-s="flex:0 0 150px">${lbl}</span>
      <div class="bar"><i data-s="width:${(100*v/mx).toFixed(1)}%"></i></div>
      <span class="dim mono nowrap">${fmtRate(v/1e6)}${src?` <span data-s="opacity:.7">(${src})</span>`:''}</span></div>`).join(''):'';
  // Per-provider evidence: the per-connection rate is the column that
  // makes shaping visible (one host at 2 MB/s per connection beside
  // another at 40 needs no further argument).
  const srv=(w.servers||[]).filter(x=>(x.budget||0)>0||(x.conns||0)>0);
  const srvHtml=srv.length?`<div class="dsrv u-mt-6px">`+srv.map(x=>{
    const marks=[];
    if(x.refused) marks.push(t('diag.srv.refused','refused'));
    if((x.missing_pct||0)>=0.5) marks.push(t('diag.srv.missing','{p}% missing',{p:(+x.missing_pct).toFixed(1)}));
    if((x.reconnects||0)>0) marks.push(t('diag.srv.reconnects','{n} reconnects',{n:x.reconnects}));
    return `<span>${esc(String(x.host).replace(/^(news|reader)\./,''))} <b>${x.conns}/${x.budget}</b> · ${
      t('diag.srv.perconn','{r} per connection',{r:fmtRate((+x.per_conn_bps||0)/1e6)})}${
      marks.length?` · <span class="bad">${marks.join(' · ')}</span>`:''}</span>`;
  }).join('')+`</div>`:'';
  const tl=(w.timeline||[]).slice(0,5);
  const tlHtml=tl.length>1?`<div class="dim u-fs-sm_mt-5px">${
    tl.map(e=>`${new Date(e.at_ms).toLocaleTimeString()} ${whyPhrase(e)}`).join(' · ')}</div>`:'';
  // The id is the scroll target for the row's verdict chip (openWhySlow):
  // one panel is open at a time by construction - the drawer only ever
  // renders for openDrawer - so a fixed id cannot collide.
  const open=JF_FOLD.why.has(s.nzo_id);
  const tog=`<button class="ghost mini" data-s="margin:0;display:inline-flex;align-items:center;gap:4px" data-act="fold-why" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('chevron-right','dchev'+(open?' open':''))} ${esc(t('hist.detail','Details'))}</button>`;
  return `<div id="whyslowBlk" class="dsec u-fs-sm">
    <div class="dhealth-row"><b>${t('diag.title','Why is this slow?')}</b> <span class="dim">${whyPhrase(w)}${
      w.secs>5?` <span data-s="opacity:.7">(${t('diag.held','for {n}s',{n:w.secs})})</span>`:''}</span>${tog}</div>`+
    (open?`<div class="dhealth-det">
    ${barHtml}${srvHtml}${tlHtml}
    <div class="dim" data-s="font-size:var(--fs-xs);margin-top:4px;opacity:.8">${
      t('diag.receipts','waiting on decode or disk {b}% of the time · CPU {c}%',{b:(+w.blocked_pct||0).toFixed(0),c:(+w.cpu_pct||0).toFixed(0)})}${
      // §108 option 2: the disk named without a pause in force. This
      // verdict is a claim about the reader's hardware, so it carries
      // the write test that produced it - and says plainly that nothing
      // has stopped, which is the difference between this and the pause.
      +w.storage_probe_ms>0?` · ${esc(t('diag.receipts.disk',
        'a test write to the download folder took {s} s; the queue is still running',
        {s:num(w.storage_probe_ms/1000,1)}))}`:''}${
      // Same rule for the post verdict, and it matters more here: the
      // "gone" sentence invites the reader to abandon a job. It ships
      // the miss rate that opened the case, the post's own date, and
      // how many UNRELATED upstreams are seeing the same gaps - five
      // resellers of one backbone being one opinion, never five.
      // TODO 312 item 3: the working behind a `fleet` verdict, and the
      // module's rule that an asserted verdict travels with its
      // evidence bites hardest here - this one asks the reader to
      // change a setting, so it has to show why. Four numbers: what we
      // opened, what their accounts allow, what one of those sockets
      // measured, and what this line would want at that rate. The last
      // is arithmetic and NOT a recommendation: it is only as good as
      // the line ceiling in the bar above it, which is the same anchor
      // and may be a figure the user typed - so the receipts line SAYS
      // SO, in the same sentence, rather than leaving the reader to
      // notice the bar's own label. Requiring a measured anchor instead
      // was considered and rejected in `fleet_bound`'s own doc: a fleet
      // the cap holds down measures its own cap, so a typed line is the
      // only independent evidence such an install has at all.
      w.layer==='fleet'?` · ${esc(t('diag.receipts.fleet',
        'using {m} of the {n} connections your servers allow',
        {m:+w.fleet_cap||0,n:+w.fleet_configured||0}))}${
        +w.fleet_carry_bps>0?` · ${esc(t('diag.receipts.fleet.carry',
          'each one carrying {r}, so this line would want about {i} of them',
          {r:fmtRate((+w.fleet_carry_bps||0)/1e6),i:+w.fleet_implied||0}))}${
          anchorSrcLbl(w.anchor_src)?` · ${esc(t('diag.receipts.fleet.anchor',
            'line ceiling: {src}',
            {src:anchorSrcLbl(w.anchor_src)}))}`:''}`:''}${
        // TODO 275 item 7: and WHY the budget stopped where it did,
        // when the answer is a provider rather than the rule. The
        // governor holds the fleet at its first ceiling for the rest of
        // a run in which any account refused it for capacity, and the
        // four numbers above cannot say so - a budget of 50 on servers
        // allowing 50 and one stood down from 100 read identically.
        // Inside the `fleet` block and a SIBLING of the carry clause
        // rather than nested in it. Inside, because this sentence
        // qualifies the budget the fleet verdict just named and would
        // be a non-sequitur under any other layer. A sibling, because
        // the refusal explains the hold whether or not a carry has been
        // measured yet, and the carry clause is gated on having one.
        +w.fleet_refused?` · ${esc(t('diag.receipts.fleet.refused',
          'a server refused more connections earlier in this download, so nzbfast is holding here instead of asking that account for more'))}`:''}`:''}${
      // TODO 312 item 7: the working behind a `knee` verdict, on the
      // same rule as the block above - this one also asks the reader to
      // change something, so it has to show why. Four numbers: what our
      // own auto-tune settled on, how many connections that is costing
      // right now, how old the measurement is, and what one socket
      // measured against what this line would want. The AGE is the
      // receipt that matters most and the one the verdict's own bar is
      // about: a knee inside its re-probe appointment never gets here.
      // `postAge` and `diag.receipts.fleet.carry` are REUSED rather than
      // re-spelled - the carry sentence is the identical claim, and 27
      // catalogues already carry both.
      w.layer==='knee'?` · ${esc(t('diag.receipts.knee',
        'nzbfast measured {n} connections here {a} ago, and is opening {m} fewer than it otherwise would',
        {n:+w.knee_at||0,a:postAge(Math.max(0,+w.knee_age_secs||0)),m:+w.knee_takes||0}))}${
        +w.fleet_cap>0?` · ${esc(t('diag.receipts.knee.cap',
          'your connection budget of {n} is not what is holding this back, so changing it will not help',
          {n:+w.fleet_cap||0}))}`:''}${
        +w.knee_carry_bps>0?` · ${esc(t('diag.receipts.fleet.carry',
          'each one carrying {r}, so this line would want about {i} of them',
          {r:fmtRate((+w.knee_carry_bps||0)/1e6),i:+w.knee_implied||0}))}${
          anchorSrcLbl(w.anchor_src)?` · ${esc(t('diag.receipts.fleet.anchor',
            'line ceiling: {src}',
            {src:anchorSrcLbl(w.anchor_src)}))}`:''}`:''}`:''}${
      w.layer==='missing'?` · ${esc(t('diag.receipts.missing',
        '{p}% of the articles asked for came back empty',
        {p:num(+w.missing_pct||0,1)}))}${
        +w.post_unix>0?` · ${esc(t('diag.receipts.posted','posted {a} ago',
          {a:postAge(Math.max(0,Date.now()/1000-w.post_unix))}))}`:''}${
        +w.missing_backbones>1?` · ${esc(t('diag.receipts.backbones',
          '{n} unrelated providers report the same gaps',{n:w.missing_backbones}))}`:''}${
        // TODO 318 item 1: the fleet-wide rate above is an AVERAGE over
        // servers that do not all hold the same spool, so on its own it
        // reads as a post nobody has - 98%, 47% and 0.1% average to
        // 85.1%. This clause is the number that says the post is
        // completable, and it is the reason the daemon declines to say
        // "waiting will not help" on the very evidence that used to
        // license it. `missing_completable` is the DAEMON's decision,
        // not a comparison made here: the bar for "most of it" lives in
        // serve/whyslow.rs and this page must not grow a second one.
        w.missing_completable&&w.missing_best_host?` · ${esc(t('diag.receipts.missing.best',
          '{s} still has nearly all of it - only {p}% missing there',
          {s:String(w.missing_best_host).replace(/^(news|reader)\./,''),p:num(+w.missing_best_pct||0,1)}))}`:''}`:''}${
      // TODO 318: the working behind a `solecap` verdict, on the same
      // always-shipped rule as the blocks above - and it matters as
      // much here as it does for `gone`, because this sentence
      // contradicts the miss rate sitting next to it. Four facts: how
      // little of the post that one server is actually missing, how
      // much of it the others have lost, what its provider granted
      // against what was asked, and the provider's own words.
      // GATED ON THE LIVE EVIDENCE, not on the layer alone (30 Aug 2026
      // sweep). The verdict is majority-held and sticky for up to ~20 s
      // after `sole_capped()` stops holding, while these numbers are
      // recomputed fresh on every payload - so between the two the
      // clause rendered the payload's zero defaults and told the user
      // "only 0.0% of this post is missing there, against 85.1% across
      // your providers", which is not a rounding artefact but a
      // sentence asserting the opposite of the verdict carrying it. The
      // two clauses beside it are already gated this way, and so is the
      // remedy button for this same layer a dozen lines below; this one
      // was the only member of the group left on the bare layer test.
      w.layer==='solecap'&&w.sole_host?` · ${esc(t('diag.receipts.solecap',
        'only {p}% of this post is missing there, against {f}% across your providers as a whole',
        {p:num(+w.sole_missing_pct||0,1),f:num(+w.missing_pct||0,1)}))}${
        +w.sole_asked>0?` · ${esc(t('diag.receipts.solecap.cap',
          'it granted {g} of the {n} connections asked for',
          {g:+w.sole_granted||0,n:+w.sole_asked||0}))}`:''}${
        // The provider's own sentence, verbatim and untranslated - the
        // same treatment the Providers card already gives a refusal
        // line, and for the same reason: it is the thing the user can
        // quote at their provider.
        w.sole_said?` · ${esc(String(w.sole_said))}`:''}`:''}${
      // TODO 313: some of this download's connections are working on
      // the jobs behind it. Gated on the RECEIPT (`spill_lent`) and
      // never on the layer, like every clause above it - a spill is
      // live or it is not, and which layer whyslow currently blames
      // says nothing about that. Off by default and always 0 until the
      // `queue_spill` setting is turned on, so this clause simply never
      // renders on an install that has not asked for it.
      +w.spill_lent>0?` · ${esc(t('diag.receipts.spill',
        '{n} of its connections are working on the jobs behind it while it waits',
        {n:+w.spill_lent||0}))}`:''}</div>
    ${
    // TODO 275 item 7: no remedy button on a run a provider refused.
    // The offer is "change the connection budget", and on this install
    // raising it dials straight back into an account that has already
    // said no - which is the one outcome worse than offering nothing.
    // The sentence above still explains the hold, exactly as the
    // `solecap` and `knee` blocks below still name their host on a tick
    // whose own receipt has emptied.
    w.layer==='fleet'&&!w.fleet_refused?`<div class="u-mt-6px"><button type="button" class="ghost" data-act="go-line-cap-settings">${
      esc(t('diag.fleet.setting','Change the connection budget'))}</button> <span class="dim">${
      esc(t('diag.fleet.setting.note','the new number applies from the next download; a per-server "Use exactly this many" in the server editor lifts it for that server alone'))}</span></div>`:''}
    ${w.layer==='solecap'&&w.sole_host?`<div class="u-mt-6px"><button type="button" class="ghost" data-act="go-server-settings-fix" data-args="${actArgs(w.sole_host)}">${
      esc(t('prov.refused.open','Open this server’s settings'))}</button> <span class="dim">${
      esc(t('diag.solecap.note','This provider will not give more connections at once, and it is the only one of yours that still has this post - so switching to another provider will not finish it. A second connection slot on that account, or fewer of its connections spent elsewhere, is what would.'))}</span></div>`:''}
    ${w.layer==='knee'&&w.knee_host?`<div class="u-mt-6px"><button type="button" class="ghost" data-act="go-ladder-card">${
      esc(t('diag.knee.remeasure','Measure this provider again'))}</button> <button type="button" class="ghost" data-act="go-server-settings-fix" data-args="${actArgs(w.knee_host)}">${
      esc(t('prov.refused.open','Open this server’s settings'))}</button> <span class="dim">${
      esc(t('diag.knee.note','Connection tuning measured this provider once and has capped downloads at what it found ever since. Measure it again, or set "Use exactly this many" in the server editor to use your own number instead.'))}</span></div>`:''}
  </div>`:'')+`</div>`;
}

// §156 8(d): which scheduler hold is worth drawing. The banner answers
// "why is nothing MOVING right now", a question the user only has when
// there is something to move - and the daemon publishes the no-servers
// hold whenever zero servers are enabled, queue or no queue. On a fresh
// install that meant "Queue held" over an EMPTY queue, shouting past
// the first-run checklist whose "Add a server" points at the very same
// card. So noservers is suppressed while the queue is empty, and ONLY
// noservers: disk and quota exist only once the user has set a limit
// (never a fresh install) and carry live figures worth seeing before
// the next job is queued, and a postproc hold with an empty visible
// queue is a real state - jobs are finishing. Shared by the banner and
// the header pill, so "held" never shows without the sentence that
// explains it.
export function visibleHold(q){
  const h=q&&q.hold;
  if(h&&h.kind==='noservers'&&!qCount(q)) return null;
  return h||null;
}

// Queue table renderer (runs each tick AND on drawer toggles). The
// re-render is suppressed while a row is mid-drag or a drawer control has
// focus - same guard idea as the schedule editor's :focus check.
export function renderQueue(){
  const tb=document.querySelector('#queue tbody');
  // `live` is every row the payload carried, the live ones a search
  // missed included; `slots` is what the table lists.
  const live=(lastQ&&lastQ.slots)||[], slots=qTableSlots(lastQ), mbps=lastMbps;
  const qcard=document.getElementById('queueCard');
  if(qcard) qcard.classList.toggle('is-empty', !qCount(lastQ) && !qSearch);
  const freeGB=parseFloat(lastQ&&lastQ.diskspace1)||0;
  // Same rule as History's clear button: it appears only when it has
  // work to do. Above the drag guard with the numbers - a row leaving
  // mid-drag must not leave a button offering to clear nothing.
  const qc=document.getElementById('qClear');
  if(qc) qc.style.display=qCount(lastQ)?'':'none';
  // Select shows whenever there is a row to pick: hiding it below two
  // rows made it come and go with the queue, and a control that is only
  // sometimes there is one nobody learns where to find.
  const qsm=document.getElementById('qSelBtn');
  if(qsm) qsm.style.display=(qCount(lastQ)>0||selActive('q'))?'':'none';
  // With fewer than five rows searching is pointless; the box returns at five, or while a filter is set.
  const qsi=document.getElementById('qSearchWrap')||document.getElementById('qSearch');
  if(qsi) qsi.style.display=(qCount(lastQ)<5&&!qSearch)?'none':'';
  paintPauseHint();
  paintQueueFree();
  // The queue-wide forecast comes off the header now. It used to be
  // summed here over every slot, which a PAGE cannot do - and the
  // banner below names a figure ("this queue needs about N GB"), so a
  // sum over 250 of 15,000 rows would have been a wrong number, not a
  // cautious one. The daemon sums it on its own walk, per row, with the
  // same arithmetic each row's amber space chip uses.
  const needBytes=(lastQ&&+lastQ.space_need_bytes)||0;
  const qs=document.getElementById('qspace');
  if(qs){
    const hold=visibleHold(lastQ);
    // A scheduler hold outranks the forecast: it is why nothing is
    // MOVING right now, with the live numbers, where the user is
    // already looking. The daemon composed only the facts; the sentence
    // is built here so it reads in the user's language.
    if(hold){
      qs.style.display='';
      qs.textContent='⚠ '+(hold.kind==='disk'
        ? t('queue.hold.disk','Queue held: {free} GB free is below your {min} GB minimum. Downloads start again as soon as space is freed.',{free:(+hold.a).toFixed(1),min:(+hold.b).toFixed(1)})
        : hold.kind==='postproc'
        ? t('queue.hold.postproc','Queue held: {n} download(s) are still finishing (verify, repair, unpack). The next download starts as soon as one completes.',{n:(+hold.a).toFixed(0)})
        // §154. Its own branch, not the fallthrough: the last arm is the
        // quota sentence, so a new kind that skipped this would tell the
        // user their quota was spent when they simply have no server.
        : hold.kind==='noservers'
        ? t('queue.hold.noservers','Queue held: no Usenet server is turned on. Downloads start as soon as you add one, or switch an existing one back on.')
        : t('queue.hold.quota','Quota spent: {used} of {cap} GB this period. Only Force items download until it rolls over.',{used:(+hold.a).toFixed(1),cap:(+hold.b).toFixed(1)}));
      // The control that answers the sentence, beside the sentence. The
      // setting that decided this is two cards deep in Settings, and a
      // banner that names a limit without offering to change it makes
      // the reader go hunting for the row we already know the id of.
      // Built as a node, not markup, so the sentence above stays
      // textContent.
      // A postproc hold has no setting behind it - it clears on its
      // own the moment a finishing job parks, so it gets no button.
      if(hold.kind!=='postproc'){
        const gb=document.createElement('button');
        gb.className='ghost mini'; gb.style.marginInlineStart='8px';
        if(hold.kind==='disk'){
          gb.textContent=t('queue.hold.disk.btn','Change the minimum');
          gb.title=t('queue.hold.disk.btn.title','Open the Minimum free space setting.');
          gb.onclick=()=>landOnRow('s_min_free');
        }else if(hold.kind==='noservers'){
          // The whole card, not a row: there is no server row to land
          // on yet, and this is the same target the first-run checklist
          // sends "Add a server" to.
          gb.textContent=t('queue.hold.noservers.btn','Add a server');
          gb.title=t('queue.hold.noservers.btn.title','Open the Servers settings.');
          gb.onclick=()=>goSetting('servers');
        }else{
          gb.textContent=t('queue.hold.quota.btn','Change the quota');
          gb.title=t('queue.hold.quota.btn.title','Open the Download quota setting.');
          gb.onclick=()=>landOnRow('s_quota');
        }
        qs.appendChild(gb);
      }
      // Force is the way past a spent quota (a full disk it cannot
      // help - the bytes have nowhere to land either way), and the row
      // button that does it is right there once you know to look.
      if(hold.kind==='quota' && slots.length){
        const fb=document.createElement('span');
        fb.className='dim'; fb.style.marginInlineStart='8px';
        fb.textContent=t('queue.hold.quota.force','Use ⏫ on a row to run it anyway.');
        qs.appendChild(fb);
      }
    } else {
      // A 100 MB floor so the banner cannot flap on a near-exact fit.
      const short=needBytes-freeGB*1e9>1e8;
      qs.style.display=short?'':'none';
      if(short) qs.textContent='⚠ '+t('queue.space.banner','This queue needs about {need} GB on the download disk, which has {free} GB free. Jobs that unpack after downloading will fail unless space is freed.',{need:(needBytes/1e9).toFixed(1),free:freeGB.toFixed(1)});
    }
  }
  // Guard only the controls a re-render would actually yank mid-use:
  // guarding ANY focus froze all live queue updates for keyboard users
  // whose focus naturally rests on a row or button between actions.
  if(qDragging||document.querySelector('#queue tbody select:focus, #queue tbody input:focus, #qselbar :focus')) return;
  // §129 2f: selection tracks the queue - a row that left (finished,
  // deleted elsewhere) leaves the Set too, so a later bulk op cannot
  // act on ids the user can no longer see. And only when this page
  // could have contained it - a row past the window has not left.
  if(!qTruncated(lastQ))
    for(const id of [...qSel]) if(!slots.some(s=>s.nzo_id===id)) qSel.delete(id);
  // Cumulative ETA: each item finishes once everything downloading BEFORE
  // it has drained the line. Download order is NOT visual row order -
  // pick_job runs Force/High first, then queue order within a priority,
  // and deferred (slow) jobs run only when nothing else can. Paused items
  // are skipped by the picker, so they neither wait nor make others wait.
  const prioRank={Force:2,High:1,Normal:0,Low:-1};
  // Over `live`, so a downloading row a search hides still heads the
  // line for the rows the search shows.
  const runnable=live
    .map((s,i)=>({s,i,left:parseFloat(s.mbleft)||0}))
    .filter(x=>x.s.status==='Downloading'||x.s.status==='Queued')
    .sort((a,b)=>{
      // Downloading is already the head of the line; then deferred last,
      // then higher priority, then original queue order.
      const ad=a.s.status==='Downloading', bd=b.s.status==='Downloading';
      if(ad!==bd) return ad?-1:1;
      if(!!a.s.deferred!==!!b.s.deferred) return a.s.deferred?1:-1;
      const pr=(prioRank[b.s.priority]??0)-(prioRank[a.s.priority]??0);
      return pr||a.i-b.i;
    });
  const finishMb={}; let acc=0;
  for(const x of runnable){ acc+=x.left; finishMb[x.s.nzo_id]=acc; } // inclusive of self
  const qIdxs=slots.filter(x=>x.status!=='Downloading'&&!isTail(x)).map(x=>x.index||0);
  const firstQ=qIdxs.length?Math.min(...qIdxs):0, lastIdx=qCount(lastQ)-1;
  const showReorder = qIdxs.length > 1 || (!!qSearch && qCount(lastQ) > 1);
  // Keyed rows, one item per <tr>: a tick re-parses only the rows whose
  // markup actually changed, so a row under the pointer keeps its hover, a
  // focused control keeps the caret, and an open drawer (and any <details>
  // inside it) is not rebuilt every second.
  const qItems=slots.flatMap((s,i)=>{
    // A downloading row's ETA is its OWN bytes over its OWN rate; only a
    // queued row is estimated from the line (everything ahead of it, over
    // the whole line's rate). See jobEta.
    // Under a search the rows it hid are still ahead of a queued one,
    // and this page cannot sum what it was not sent - so a queued row
    // says "-" rather than an estimate that leaves them out.
    const cum=qSearch?undefined:finishMb[s.nzo_id], est=jobEta(s,mbps,cum);
    const dl=s.status==='Downloading', pz=s.status==='Paused', tail=isTail(s), open=openDrawer===s.nzo_id;
    // U1: the write-out tail gets the plain "not stuck" ETA tooltip.
    const wtail=tail&&(s.finishing||s.status==='Moving');
    // Per-item controls: pause·stop (active) / remove only (finishing) /
    // pause·⋯·remove (queued, ⋯ = force and reorder).
    //
    // A finishing row gets the queued set until it is asked for by name,
    // and every one of those controls was a lie on it: pause and the
    // priority buttons act on a download that is over, and ⏫ promotes a
    // job that is already leaving the queue. Removal stays - stopping a
    // repair or an unpack is a legitimate thing to want, and now that
    // the row says which of the two it is, it is an informed choice.
    // TODO 309(b) [copy]: the row's own pause_cost tells this hover hint
    // the same thing stopJob()'s confirm already knows below - a set that
    // unpacks as it arrives leaves nothing on disk for a re-add to pick
    // up, so the generic "picks up from it" promise is false on exactly
    // the rows the confirm already carves its own wording out for.
    const stopTitle = (s.pause_cost && s.pause_cost.kind==='refetch')
      ? t('queue.stop.title.refetch','Stop this download: it unpacks as it arrives, so nothing on disk can be picked up again - the {gb} GB already fetched would be fetched from the start.',{gb:pauseCostGB(s.pause_cost)})
      : t('queue.stop.title','Stop this download: partial data stays on disk, and adding the same NZB again picks up from it');
    // A forced row gets the way OUT of Force beside its other controls: on
    // the downloading row next to stop, and on a queued one in place of the
    // up-arrow that would only write the priority it already has.
    // What this row's ⋯ menu can offer: Force unless it is forced or
    // held (both have their own button), and the reorder steps while
    // there is more than one queued row to move between.
    const canForce=!dl&&!tail&&!isForced(s)&&!dupHeld(s);
    const canUp=showReorder&&!(!qSearch&&(s.index||0)<=firstQ);
    const canDown=showReorder&&!(!qSearch&&(s.index||0)>=lastIdx);
    // !! on each flag: they print straight into an onclick, and showReorder
    // is '' (not false) when no search is active - which rendered
    // qRowMenu(event,"id",true,,) and made the button a syntax error.
    const menuArgs=dl
      ? actArgs(s.nzo_id,false,false,false,true)
      : (!tail?actArgs(s.nzo_id,!!canForce,!!canUp,!!canDown,false):'');
    // Pause / resume leads the row, where the checkbox was - it is the
    // one control every row has, so it gets the one fixed slot. The
    // downloading row has it too: the daemon's per-job pause winds the
    // live transfer down (queue/payload.rs), and qOp already says what a
    // pause costs a set that unpacks as it arrives - the same sentence
    // the header Pause hovers with, so the tooltip warns before the click.
    // A finishing row has nothing left to pause.
    const pauseCost=s.pause_cost&&s.pause_cost.kind==='refetch'
      ? t('hdr.pause.cost','Pausing costs this download the {gb} GB it has already fetched: it unpacks as it arrives, so nothing on disk can be picked up again and it starts over. Waiting does not make that worse.',{gb:pauseCostGB(s.pause_cost)})
      : t('queue.pause.title','Pause this item');
    const lead = tail ? ''
      : dl ? `<button class="ghost mini qact-primary" title="${escA(pauseCost)}" aria-label="${escA(t('queue.pause.title','Pause this item'))}" data-snd="off" data-act="pause-job" data-args="${actArgs(s.nzo_id)}">${svgIc('pause')}</button>`
      : `<button class="ghost mini qact-primary" title="${escA(pz?t('queue.resume.title','Resume this item'):t('queue.pause.title','Pause this item'))}" aria-label="${escA(pz?t('queue.resume.title','Resume this item'):t('queue.pause.title','Pause this item'))}" data-snd="${pz?'on':'off'}" data-act="toggle-job" data-args="${actArgs(pz?'resume':'pause',s.nzo_id)}">${svgIc(pz?'play':'pause')}</button>`;
    const ctl = dl
      ? (isForced(s)?unforceBtn(s):'')+`<button class="ghost mini" aria-haspopup="menu" title="${escA(t('hdr.more','More'))}" aria-label="${escA(t('hdr.more','More'))}" data-act="qRowMenu" data-stop="1" data-args="${menuArgs}">⋯</button><button class="ghost mini qact-del" title="${escA(stopTitle)}" data-snd="remove" aria-label="${escA(stopTitle)}" data-act="stop-job" data-args="${actArgs(s.nzo_id)}">${svgIc('close')}</button>`
      : tail
      ? `<button class="ghost mini qact-del" title="${escA(t('queue.remove.finishing.title','Remove this job. It has already downloaded - this stops the work it is finishing and drops it from the queue.'))}" aria-label="${escA(t('queue.remove.title','Remove from the queue'))}" data-snd="remove" data-act="delete-job" data-args="${actArgs(s.nzo_id)}">${svgIc('close')}</button>`
      : // A held duplicate gets the same button with its NAME on it.
        // Force is the whole escape hatch from a hold, and a user looking
        // at a row that says "held (duplicate)" and will not start has
        // no way to know that - one reported hunting for "that blue
        // icon". The label costs a little width on the rows that are
        // stuck and says nothing on the rows that are not.
        (isForced(s)
          ? unforceBtn(s)
          : dupHeld(s)
          ? `<button class="ghost mini" title="${escA(t('queue.dup.force.title','Download this copy anyway: it releases the duplicate hold and starts this job next.'))}" data-snd="top" data-act="force-job" data-args="${actArgs(s.nzo_id)}">${svgIc('force')} ${esc(t('queue.dup.force','download anyway'))}</button>`
          : '')+
        // Force and the reorder steps live behind ⋯, the history row's
        // pattern. Four always-on buttons (one of them disabled at each
        // end of the list) were most of the row's width; hiding them
        // until hover kept the width and lost the buttons. The menu is
        // also the keyboard's way to reorder - drag is pointer-only.
        (menuArgs?`<button class="ghost mini" aria-haspopup="menu" title="${escA(t('hdr.more','More'))}" aria-label="${escA(t('hdr.more','More'))}" data-act="qRowMenu" data-stop="1" data-args="${menuArgs}">⋯</button>`:'')+
        `<button class="ghost mini qact-del" title="${escA(t('queue.remove.title','Remove from the queue'))}" aria-label="${escA(t('queue.remove.title','Remove from the queue'))}" data-snd="remove" data-act="delete-job" data-args="${actArgs(s.nzo_id)}">${svgIc('close')}</button>`;
    // §129 3e: the live storage pause, if one is holding. Read off the
    // whole-queue payload rather than the slot, because the pause is the
    // queue's and only names the job it happened to.
    const sp=lastQ&&lastQ.storage_pause;
    // The 🔑 badge looked exactly like a button and was not one: the only
    // way in was to open the row and find "Set password" in the drawer.
    // It is the button it looks like now - same unlockJob the drawer and
    // the history row call, stopPropagation so it does not just fold the
    // row open instead.
    const defer=(s.password_needed?` <button class="ghost mini warn" title="${escA(t('queue.pwneeded.title2','This archive is password-protected. Enter the password here - the download keeps running, and with the password it unpacks in one pass.'))}" data-act="unlock-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')} ${t('queue.pwneeded','needs a password')}</button>`:'')+
      // The watchdog tried this job, got nowhere, and moved it to the
      // back of the queue - and until 26 Aug 2026 the row said so in a
      // dim `title=` tooltip that nothing invites you to hover and that
      // a touch device cannot show at all. Measured live 25 Aug: the
      // engine benched four jobs in twenty minutes, each with a precise
      // reason in the daemon log, and every one of them read on the
      // dashboard as an untouched "Queued 0%" ("i dont feel like its
      // trying"). It IS a control now, the whyslow row-clause treatment
      // exactly: a `button.whychip` that opens this row's drawer and
      // lands on the daemon's own sentence.
      //
      // The label carries the AGE and never a claim about speed. Two of
      // the three watchdog arms are not about slowness at all - one
      // fires when a server grants no connection, one when every answer
      // comes back missing - so the old "deferred (slow)" was a second
      // vocabulary drifting away from the daemon's words. The age is
      // what answers the actual question: `deferred` is scheduling
      // state that a later run does not clear, so the flag alone dates
      // itself and says nothing about it.
      //
      // Not on the ACTIVE row: whyslow owns that row's diagnostic, and
      // the flag is legitimately stale there - measured on the live
      // daemon 26 Aug 2026, a job sat Downloading with `deferred` still
      // true from a bench hours earlier, wearing the badge while it ran.
      (s.deferred&&!dl?` <span class="dim">· </span><button type="button" class="whychip" title="${
        escA(t('queue.benched.title','This job was tried and moved to the back of the queue. Open the row for the reason.'))
      }" data-act="open-defer" data-stop="1" data-args="${actArgs(s.nzo_id)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-help"/></svg>${
        s.defer_at>0
          ? t('queue.benched','tried {t} ago',{t:fmtEta(Math.max(1,Math.round(Date.now()/1000-s.defer_at)))})
          : t('queue.benched.plain','tried, set aside')
      }</button>`:'')+
      // §129 3e: this is the row the storage stall happened to. The
      // header pill says the queue is paused; only this line says which
      // download it stopped, and the tooltip carries the numbers behind
      // the claim.
      (sp&&sp.nzo_id===s.nzo_id?` <span class="warn" title="${escA(storageEvidence(sp))}">· ${t('queue.storage.row','paused: output storage is not keeping up')}</span>`:'')+
      // Spotted in the NZB's file list at add time: this post is packed
      // in a format we have no unpacker for, so it will arrive complete
      // and still packed. Better said now than after the download.
      (s.zip_packed?` <span class="warn" title="${escA(t('queue.zip.title','This post is zip-packed. Store and deflate zips are unpacked automatically, an encrypted one too when the job has a password; an unusual compression method is left in the output folder for you to unpack.'))}">· ${t('queue.zip','zip-packed')}</span>`:'')+
      (s.prefetching?` <span class="ok" title="${escA(t('queue.prefetch.title',"Servers the active download can't use are already fetching this job - it finishes here or hands its progress over via the journal"))}">· ${t('queue.prefetching','prefetching')}${s.prefetched_mb?' '+fmtMB(s.prefetched_mb):''}</span>`:'')+
      // Unpack-space preflight: this shape lands its archive parts on
      // disk and unpacks after the download, so it needs room for the
      // parts plus the extracted files - and the daemon says the output
      // disk is short. Said the moment the shape is known, not at 96%.
      (s.space_short>0?` <span class="warn" title="${escA(t('queue.space.title','This set unpacks after the download, so the disk must hold the archive parts plus the extracted files - about {gb} GB more than is free right now. Free some space before the download finishes, or the unpack will fail.',{gb:(s.space_short/1e9).toFixed(1)}))}">· ${t('queue.space','low disk for unpack')}</span>`:'')+
      // §282 item 12: something has CONCLUDED this download cannot
      // finish, which is a different claim from the advisory badge
      // below it and is the one the user was never told. The row says
      // so; opening the row is where the reason and the switch are.
      (s.alt_offer?` <span class="bad" title="${escA(t('queue.alt.title','This download cannot finish. Open the row for the reason, and to switch to another copy if one is being held.'))}">· ${t('queue.alt','cannot finish')}</span>`:'')+
      // What the servers said about this post before the download
      // started (§77). Advisory: it colours the row, it never holds
      // the job back on its own.
      healthBadge(s.health)+
      // TODO 304 stage 2: what retention insurance is doing to this row.
      // After the health dot deliberately - the health verdict is about
      // the POST and colours the row, this is about an errand of ours.
      insChip(s);
    // A held row says so in the middle of its bar, where a moving row
    // shows its time - the place the eye goes to learn when it will be
    // done. Under the name it read as one more badge about the release.
    const pzWord=dupHeld(s)?t('queue.dup','held (duplicate)'):t('status.Paused','Paused');
    const pzLabel=`<span class="qbar-mid qbar-ctr qbar-held"${dupHeld(s)?` title="${escA(t('queue.dup.title2','An equivalent release is already downloaded or queued: this copy is held, not stuck. Download it anyway with ⏫, or open the row and give it a priority - either one releases the hold.')+(s.duplicate_key?` [${s.duplicate_key}]`:''))}"`:''}>${esc(pzWord.charAt(0).toLocaleUpperCase()+pzWord.slice(1))}</span>`;
    // Truth-audit I: identName() and the Smart Folder rule badge on the
    // QUEUE row, not just in history. A retried obfuscated job already
    // knows its canonical name - it survived the retry on the record -
    // and still showed nothing but a hash for the whole of its second
    // download; a rule that moved the job to another category never said
    // so anywhere. Same helpers as the history row, so the two lists
    // read alike.
    // The phase word beside the name, and again in the ETA column in
    // place of a time. A finishing job has no bytes left to divide by a
    // rate, so the cumulative-ETA arithmetic above skips it entirely -
    // and "-" there said nothing about why a row at 100% was still on
    // the page.
    // §129: a lane row's word is "Finishing" - the activity sub-line
    // already carries the localized stage token, so the status chip
    // says what the ROW is rather than repeating the stage twice.
    const tm=tail?tailMsg(s):null;
    if(tm) tm.m=tm.m.charAt(0).toLocaleUpperCase()+tm.m.slice(1);
    const stall=tail?null:stallMsg(s,est.kind);
    // §129 2f: the checkbox renders its state straight from the Set, so
    // selection survives every reconcileRows() re-render by construction.
    // The lead cell: Pause normally; in select mode (queueCard.selmode,
    // CSS swaps the two) a round check that renders its state from qSel
    // (selCheckHtml).
    // Both are always in the cell so a selection change repaints without
    // a re-render. The cell keeps .selcol: the column system skips it.
    const selOn=qSel.has(s.nzo_id);
    const selBox=`<td class="selcol">${lead}${selCheckHtml('q',s.nzo_id,s.filename||s.name)}</td>`;
    const pipe0={strips:'',cls:'',lag:'',lagTip:'',meta:'',tip:''};
    const isPaused = pz || (paused && !dl && !tail && !isForced(s));
    // While the disk unpack ladder runs the download is over, so a bar
    // parked at 100% says nothing. Once the unpack has a byte total, the
    // bar and its label follow the unpack instead.
    const up=s.activity==='extracting'?s.unpack:null;
    const unpacking=!!(up&&up.total>0);
    // A repair follows its own banded percentage the same way.
    const rp=s.activity==='repairing'&&s.repair?+s.repair.pct:null;
    // A finishing stage with no figure (verify, rename, the move) has
    // nothing to fill: "100%" there read as done while the row stayed
    // on the page, so the bar runs indeterminate and drops the number.
    const indet=tail&&!unpacking&&rp===null;
    const pct = unpacking
      ? Math.max(0, Math.min(100, Math.floor(100*(+up.done||0)/up.total)))
      : rp!==null ? Math.max(0, Math.min(100, Math.floor(rp)))
      : Math.max(0, Math.min(100, Math.round(+s.percentage || 0)));
    const pipe=dl&&!unpacking?pipeInlineHtml(s,pct):pipe0;
    // One wide bar carries the whole progress story, figures inside it:
    // the percentage at its start, "done / total" at its end. It replaced
    // separate Size and Left columns that printed the same number on
    // every queued row, and a thin bar whose percentage floated above it.
    // Nothing fetched yet is just the total - "0.00 MiB / 16.92 GiB" says
    // less than "16.92 GiB" does.
    const doneMB=Math.max(0,(+s.mb||0)-(+s.mbleft||0));
    const sizeTxt=unpacking?sizePair(up.done/1048576, up.total/1048576)
      :(tail||doneMB<=0)?fmtMB(s.mb):sizePair(doneMB, s.mb);
    // There is no ETA column: every row says its time inside its bar. A
    // live row says "12m left" in the middle of its bar; a queued row
    // says when it will be READY - the cumulative estimate, after
    // everything ahead of it has drained the line (jobEta) - since its
    // own download time is not what anyone waits on. A stalled, paused
    // or finishing row has no honest time, and its bar says why instead.
    const qTime=s.status==='Queued'&&!isPaused&&est.kind==='eta'&&Number.isFinite(est.secs)
      ?`<span class="qbar-live" title="${escA(t('queue.eta.queued','estimated finish, once the items ahead complete'))}"> \u00b7 ${esc(t('queue.readyin','ready in {t}',{t:fmtEta(est.secs)}))}</span>`:'';
    const actBar=stall?stall.text:(!tail&&s.activity!=='fetching')?actLine(s):'';
    // A job that is moving shows its percentage at the START of its bar
    // and its time in the middle. No speed: one job downloads at a time,
    // so it is the header's line speed again on every live row.
    // The end of the bar keeps "done / total" on a live row too: the
    // job's size alone said how big it is but not how much had arrived,
    // which is the figure people look for there. Only for a clean fetch:
    // a stall, a setup step or a pipeline phase keeps its own message.
    const rowLeftMb=parseFloat(s.mbleft)||0;
    const rowEtaSecs=est.kind==='eta'?est.secs
      :(est.kind==='unknown'&&typeof s.job_bps!=='number'&&mbps>0&&rowLeftMb>0
        &&live.filter(x=>x.status==='Downloading').length===1
        ?rowLeftMb*1048576/(mbps*1e6):null);
    const liveRow=dl&&!tail&&!stall&&!actBar&&!isPaused&&!unpacking&&rowEtaSecs!=null;
    // Bare "2h 49m" - inside a bar that already reads as progress, a
    // trailing "left" was one word more than needed.
    const liveEta=liveRow
      ?`<span class="qbar-mid qbar-ctr qbar-eta" title="${escA(t('queue.timeleft','{t} left',{t:fmtEta(rowEtaSecs)}))}">${fmtEta(rowEtaSecs)}</span>`:'';
    // The bar holds the figures and nothing else: the whyslow verdict
    // and a lagging stage's words sit under the NAME, where the row has
    // width to spare. With them centred in the bar, a live row read as
    // three separate statements fighting for one 24px strip. Activity
    // text for a row that is not fetching still takes the bar's middle
    // (.qbar-mid), since that row has no figures to show there.
    const why=whyChip(s);
    // The lagging-lane text ("unpacking 16%") repeats the strip under the
    // bar, so the row no longer prints it; the strip's tooltip keeps the detail.
    const lagTxt='';
    // A queued job that has not fetched a byte is not "0%": an empty
    // track with a percentage looked exactly like a download stuck at its
    // start. It gets a dashed outline instead of a track - a slot not yet
    // taken - and says what is true: queued, and its place in line. A
    // queued job that already holds bytes (resumed, re-queued) keeps its
    // fill and figure, because that progress is real.
    const fresh=s.status==='Queued'&&!tail&&!isPaused&&!actBar&&pct===0&&doneMB<=0;
    const qPos=Number.isFinite(+s.index)?(qSearch?(+s.index)+1:Math.max((+s.index)+1,i+1)):null;
    const freshTxt=fresh?`${esc(t('status.Queued','Queued'))}${qPos!==null?' \u00b7 '+esc(t('queue.pos','#{n}',{n:qPos})):''}`:'';
    const lbl=tail
      ?`<span class="qbar-pct qbar-msg" title="${escA(tm.m.replace(/<[^>]*>/g,'')+(wtail?' \u00b7 '+t('queue.eta.tail','not stuck: downloading is finished, and anything packed has been unpacked - the row leaves the queue once the last files are written'):''))}">${tm.m}${tm.pct?' \u00b7 '+pct+'%':''}</span>`
      :fresh?`<span class="qbar-pct qbar-q">${freshTxt}${qTime}</span>`
      :`<span class="qbar-pct${pz?' qbar-pct-held':''}">${pct}%${qTime}</span>${pz?pzLabel:actBar?`<span class="qbar-mid" title="${escA(actBar)}">${actBar}</span>`:liveEta}`;
    // The size closes every bar, at its end: part of the label, so it
    // takes the fill's ink too once the fill reaches it.
    const lblAll=`${lbl}<span class="qbar-size">${sizeTxt}</span>`;
    // The label is drawn twice, stacked: once in the track's ink, and
    // once in the fill's ink clipped to the fill's width (--p, see
    // .qbar-txt.on-fill). Where the fill edge crosses a word, each half
    // stays readable in its own colour instead of the word reading as
    // cut. No second copy where there is no fill edge: a fresh row has
    // no fill, and an indeterminate one is a sweeping band.
    const onFill=fresh||indet?'':`<span class="qbar-txt on-fill" aria-hidden="true">${lblAll}</span>`;
    const row=`<tr class="qrow${open?' open':''}${dl?' is-active':''}${isPaused?' is-paused':''}${selOn?' is-sel':''}" data-id="${s.nzo_id}" data-sel="${s.nzo_id}" data-i="${i}" data-drag="${dl||tail||qSearch?'0':'1'}" tabindex="0" aria-expanded="${open}"${menuArgs?` data-ctx="qRowMenu" data-ctx-args="${menuArgs}"`:''}>${selBox}<td class="qname"><div class="qnameline" title="${escA(s.filename||s.name)}">${esc(displayTitle(s.filename||s.name, s.identity_name, s.arr_title))}</div><div class="qmeta">${tail?'':forceChip(s)}${identName(s)}${catBadge(s.cat)}${mediaBadge(s.media)}${shapeBadge(s.archive_shape)}${originGlyph(s.origin)}${ruleBadge(s)}${defer}${pipe.meta}${lagTxt}${why}</div></td>
      <td class="qprog"${pipe.tip?` title="${escA(pipe.tip+' \u00b7 '+t('pipe.open','click for the per-stage detail'))}"`:''}><div class="qbar${pipe.cls}${fresh?' is-fresh':''}${isPaused?' is-paused':''}${dl||tail?' is-active':''}${stall&&stall.warn?' is-stalled':''}${indet?' is-indet':''}${tail&&s.activity==='verifying'?' ph-verify':tail&&s.activity==='extracting'?' ph-extract':''}" data-s="--p:${indet?0:pct}%" role="progressbar" aria-valuemin="0" aria-valuemax="100"${indet?'':` aria-valuenow="${pct}"`}${pipe.cls?` data-act="toggle-pipe-card" data-stop="1"`:''}>${fresh?'':'<i></i>'}<span class="qbar-txt">${lblAll}</span>${onFill}${pipe.strips}</div></td>
      <td class="nowrap u-ta-end qacts">${ctl}</td></tr>`;
    const items=[{ key:'q:'+s.nzo_id, html:row }];
    // The bar's per-stage detail, right under the row whose bar opened it.
    if(pipeCardOn&&pipe.cls)
      items.push({ key:'qp:'+s.nzo_id, html:`<tr class="qpipe"><td colspan="4">${pipeDetailHtml(lastStats)}</td></tr>` });
    if(open)
      items.push({ key:'qd:'+s.nzo_id, html:`<tr class="drawer"><td colspan="4">${drawerHtml(s)}</td></tr>` });
    return items;
  });
  if(!qItems.length) qItems.push({ key:'__empty', html: qSearch
    ? `<tr><td colspan="4" class="dim">${esc(t('queue.search.none','No download in the queue matches "{q}".',{q:qSearch}))}</td></tr>`
    : `<tr><td colspan="4" class="dim"><button type="button" class="idlepick" title="${
      escA(t('queue.empty.nzblnk','An nzblnk link works too: paste it anywhere on this page.'))}">${
      t('queue.empty.drop','Nothing downloading. Drop a .nzb anywhere, or click here to choose one.')}</button></td></tr>` });
  reconcileRows(tb, qItems);
  updateSelBar('q');
  // Say what is being withheld rather than just stopping - a
  // queue that ends silently at 250 of 15,000 reads as lost downloads.
  // Same pager as history's, and for the same reason: the window is a
  // real request to the daemon, which builds only the rows inside it.
  // Under a search the pager pages the MATCHES, and says how many of
  // the queue matched even when they all fit.
  const qmore=qMatched(lastQ)-slots.length;
  setHtml('queueMore', (qmore>0
    ? `<button class="ghost mini" data-act="queue-show-more">${esc(
        t('queue.more','show {n} more of {total}',{n:Math.min(QUEUE_PAGE,qmore),total:qMatched(lastQ)}))}</button>`
    : '')+(qSearch&&qMatched(lastQ)
    ? `${qmore>0?' · ':''}<span class="dim">${esc(t('queue.search.count','{n} of {total} match',{n:qMatched(lastQ),total:qCount(lastQ)}))}</span>`
    : ''));
  restoreKbdFocus();
}
export function init_indexer_logs(){

{
  // This script block sits below the card's markup, so the checkbox is
  // already there to be synced to the stored preference.
  const b=document.getElementById('browseArt');
  if(b) b.checked=browseArt;
}
}

// Published for modules that must call this domain without importing it
// back (see runtime.js): keeps this module graph acyclic.
Object.assign(runtime, { anchorSrcLbl, grab, idxLeftoverLine, paintProvNotice, refusalDetailHtml, renderIdxStatus, renderQueue, setIdxPaused, whyslowBlock });
