// How the clients that name themselves are spelt. Display only - the
// daemon classifies off the User-Agent's leading token, so a client
// missing from here is still named, just in lower case.
const API_CLIENT_NAMES={sonarr:'Sonarr',radarr:'Radarr',lidarr:'Lidarr',readarr:'Readarr',
  whisparr:'Whisparr',prowlarr:'Prowlarr',nzbhydra2:'NZBHydra2',sabnzbd:'SABnzbd',
  nzbget:'NZBGet',nzb360:'nzb360',lunasea:'LunaSea',nzbunity:'NZB Unity',curl:'curl'};
// Job origin as something a person would say. An RSS origin carries its
// feed URL after a colon, and an API origin the client that sent the
// job, so each is named rather than lumped in with every other one.
function originLabel(o){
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
const ORIGIN_ICON={watch:'i-o-folder',arr:'i-o-app',watchlist:'i-o-star',rss:'i-o-rss',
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
const ARR_ICON={sonarr:'i-o-tv',radarr:'i-o-film',lidarr:'i-o-music',readarr:'i-o-book',
  whisparr:'i-o-cam',prowlarr:'i-o-hub',nzbhydra2:'i-o-funnel',sabnzbd:'i-o-inbox',
  nzbget:'i-o-inbox',nzb360:'i-o-phone',lunasea:'i-o-phone',nzbunity:'i-o-window',
  curl:'i-o-term'};
function originIcon(o){
  if(!o||o==='dashboard') return '';
  if(o.startsWith('arr:')) return ARR_ICON[o.slice(4)]||ORIGIN_ICON.arr;
  return ORIGIN_ICON[o.split(':')[0]]||'';
}
// Reusable sprite icon helper (icons live in web/ui-tokens.html).
function svgIc(name, cls){
  return `<svg class="ic${cls?' '+cls:''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}
// The bare mark, for places that print the origin's name beside it - the
// drawers - so the row badge and the sentence teach each other.
function originIconHtml(o){
  const ic=originIcon(o);
  return ic?`<svg class="ic oic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${ic}"/></svg> `:'';
}
function originGlyph(o){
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
function reportBtn(s){
  return `<button class="ghost mini" title="${escA(t('rep.what','Copies a diagnostic summary (job details, server usage, NZB contents, and logs) to the clipboard. Credentials and API keys are redacted, and home paths are shortened to ~.'))}" onclick="event.stopPropagation();jobReport(${jsArg(s.nzo_id)})">${svgIc('report')} ${esc(t('menu.report','Create report'))}</button>`;
}
function reportBlock(s){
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
const JOBFILES={};                         // nzo_id -> {at, j, busy}
const JF_FOLD={rec:new Set(), all:new Set(), health:new Set(), why:new Set()}; // per-job: repair set, long list, pre-flight details, whyslow details
const JF_CAP=6;                            // payload rows before "show all"
function jfFetch(id, live, tail){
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
const JF_STATE={queued:['drawer.fs.queued','waiting'], active:['drawer.fs.active','downloading'],
  complete:['drawer.fs.complete','done'], deferred:['drawer.fs.deferred','skipped'],
  damaged:['drawer.fs.damaged','damaged'], recovery:['drawer.fs.recovery','repair data'],
  published:['drawer.fs.published','at destination']};
function jfState(w){ const e=JF_STATE[w]; return e?t(e[0],e[1]):(w||''); }
function jfRow(id,f,live,bare){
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
    <span class="dim mono nowrap" style="margin-inline-start:auto">${fmtSize(b)}</span></div>`;
  // Offer the promote only where the queue could honour it: the running
  // job, something still owed, and a row that HAS queued articles. A
  // row whose state is "recovery" has no slot at all - the plan never
  // queued it, and the API refuses it in those words - so a button there
  // would be a control that always fails.
  const can=live&&left>0&&st!=='recovery'&&st!=='deferred';
  return `<div class="drow${f.recovery?' jfrec':''}">
    <span class="dname" title="${escA(f.filename||'')}">${esc(f.filename||'')}</span>
    <div class="bar"><i style="width:${(b?100*got/b:0).toFixed(1)}%"></i></div>
    <span class="dim mono nowrap">${got>0&&left>0?fmtSize(got)+' / '+fmtSize(b):fmtSize(b)}</span>
    <span class="jfst dim">${esc(jfState(st))}</span>`+
    (can?`<button class="ghost mini jfpr" title="${escA(t('drawer.files.promote','Download this file next'))}" aria-label="${escA(t('drawer.files.promote','Download this file next'))}"
      onclick="event.stopPropagation();promoteFile(${jsArg(id)},${jsArg(f.nzf_id||f.id||'')},this)">${svgIc('arrow-up')}</button>`:'')+
  `</div>`;
}
function jfBody(id,live,tail){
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
      h+=`<button class="ghost mini jfmore" onclick="event.stopPropagation();jfFold('all',${jsArg(id)})">${
        clip?esc(t('drawer.files.more','Show all ({n})',{n:pay.length})):esc(t('drawer.files.less','Show fewer'))}</button>`;
    if(rec.length)
      h+=`<button class="ghost mini jfmore" onclick="event.stopPropagation();jfFold('rec',${jsArg(id)})">${
        svgIc('chevron-right','dchev'+(openRec?' open':''))} ${esc(t('drawer.files.rec','Repair files ({n})',{n:rec.length}))}</button>`;
    h+=`</div>`;
  }
  return h;
}
function jfFold(which,id){
  const set=JF_FOLD[which];
  if(set.has(id)) set.delete(id); else set.add(id);
  renderQueue();
}
// The list renders from the cache, so the 1 Hz rebuild restores whatever
// the last answer was instead of flashing back to "reading…" every tick.
// Jobs whose listing this page has already re-read on the phase change,
// so the one-shot below fires on the transition and not every tick.
const JF_TAILED=new Set();
function jfHtml(id,live,tail){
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
async function promoteFile(nzo,nzf,btn){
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
function drawerHtml(s){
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
        <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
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
      <span class="dmeta-item" title="${escA(prioTip)}"><span class="dmeta-lbl">${t('drawer.priority','Priority')}</span><select class="ctl" onchange="setPrio(${jsArg(s.nzo_id)},this.value)">${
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
// M24 queue-side password entry (Gary's report: the history 🔑 was the
// only way in, and it exists only AFTER a job has finished and parked
// itself as password-required). A password attached here is used the
// moment the volumes turn out to be encrypted - even on the job that is
// downloading right now, whose live run picks it up mid-run.
// Serve the job's spooled .nzb back out (every origin - the watch
// folder original may be long gone, nzbfast's own copy is not).
// fetch + blob rather than a location.href with ?apikey=: the key must
// not land in the browser history or a shared screenshot of the URL
// bar (see the grab-apikey leak).
async function dlNzb(id){
  try{
    const r=await fetch('/jobnzb/'+encodeURIComponent(id), {headers: authHeaders(key, false)});
    // Truth-audit I: say WHY it is gone. nzbfast keeps a job's spooled
    // .nzb only while the job is in the queue or history; an hourly
    // sweep clears the ones nothing refers to any more. A bare "it is
    // gone" reads as data loss rather than as housekeeping.
    if(!r.ok){ toast(t('drawer.getnzb.gone','The stored copy of this NZB is gone: nzbfast keeps the .nzb only while its job is in the queue or in History, and clears the rest about an hour after they are removed.'),true); return; }
    const m=(r.headers.get('Content-Disposition')||'').match(/filename="([^"]+)"/);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(await r.blob());
    a.download=m?m[1]:'download.nzb';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }catch(e){ toast(t('drawer.getnzb.gone','The stored copy of this NZB is gone: nzbfast keeps the .nzb only while its job is in the queue or in History, and clears the rest about an hour after they are removed.'),true); }
}
function nzbBlock(s){
  return `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" onclick="event.stopPropagation();dlNzb(${jsArg(s.nzo_id)})">${svgIc('dl')} ${esc(t('drawer.getnzb','Download .nzb'))}</button>`;
}
// GH #86: the per-row half of "let a cancel delete the files". It lives
// in the drawer rather than on the row, for the reason History's own
// copy of this button gives: the row's controls are the ones you reach
// for without reading, and this is the one that cannot be undone. One
// click opens the drawer; the deliberate action is behind it.
//
// On EVERY queue row, including the one downloading right now - that row
// IS the cancel the reporter was talking about, and its files are the
// ones they wanted gone. A running job's directory still has live
// writers, so the daemon defers the removal to park() rather than
// racing them; qFilesToast says so instead of claiming the disk space
// is already back.
function qDelFilesBtn(s, cls){
  return `<button class="ghost mini danger${cls?' '+cls:''}" title="${escA(t('queue.delfiles.title','Remove this download from the queue AND delete what it has already written to disk. Asks first.'))}" data-snd="remove" onclick="event.stopPropagation();qDelFiles(${jsArg(s.nzo_id)})">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button>`;
}
function qDelFilesBlock(s){
  return `<div class="u-fs-sm_mt-7px">${qDelFilesBtn(s)}</div>`;
}
function pwBtn(s){
  return `<button class="ghost mini" title="${escA(t('drawer.pw.title','Attach the archive password now: the download unpacks with it the moment it needs one, instead of parking as password-required'))}" onclick="event.stopPropagation();unlockJob(${jsArg(s.nzo_id)})">${svgIc('key')} ${esc(t('drawer.pw.set','Set password'))}</button>`+
    (s.has_password?`<span class="dfoot-note">${esc(t('drawer.pw.stored','Password saved'))}</span>`:'');
}
function pwBlock(s){
  return `<div class="u-fs-sm_mt-7px">${pwBtn(s)}</div>`;
}
function drawerFooter(s, showPw){
  return `<div class="dfoot">`+
    nzbBlock(s)+
    (showPw?pwBtn(s):'')+
    reportBtn(s)+
    qDelFilesBtn(s, 'dfoot-end')+
  `</div>`;
}
async function setPrio(id,v){
  if(document.activeElement) document.activeElement.blur();   // release the :focus render guard
  const j=await api('queue',`&name=priority&value=${id}&value2=${v}`);
  if(j.status) toast(t('toast.prio','Priority updated.'));
  // A refusal used to say nothing at all, so the select read as having
  // taken the new priority (front-misc-4, the same rule as qOp).
  else toast(tErr(j.error)||t('toast.nochange','Nothing to change. The item may have just finished.'), true);
  tick();
}
// One-step reorder from the row's ↑/↓ buttons - same SAB switch op the
// drag path lands on. `index` is the slot's absolute queue position
// (the daemon's own numbering), so a filtered or re-sorted view cannot
// send a wrong target.
async function qMove(id, delta){
  const s=((lastQ&&lastQ.slots)||[]).find(x=>x.nzo_id===id); if(!s) return;
  const to=Math.max(0,(s.index||0)+delta);
  if(to===s.index) return;
  const j=await api('queue',`&name=switch&value=${id}&value2=${to}`);
  if(!j.status) toast(tErr(j.error)||t('toast.movefail','Could not move the item.'), true);
  tick();
}
// Queue interactions: click a row (not a control) to toggle its drawer;
// drag a queued row to a new position (HTML5 DnD on the rows, persisted
// via the SAB-compatible queue&name=switch op).
{
  const tb=document.querySelector('#queue tbody');
  tb.addEventListener('click', e=>{
    if(performance.now()-dragEndAt<350) return;        // ghost click after a drop
    if(e.target.closest('button,select,input,a,label')) return;
    const tr=e.target.closest('tr.qrow'); if(!tr) return;
    // Selection gestures (Ctrl/⌘/Shift-click, any click in select mode,
    // the click a long press ends in) never get here: selWire catches
    // them on this tbody in the capture phase.
    openDrawer = openDrawer===tr.dataset.id ? null : tr.dataset.id;
    actSnd(openDrawer?'open':'close');
    renderQueue();
  });
  // The same toggle from the keyboard: the rows are focusable
  // (tabindex on tr.qrow) and this was the only way into the drawer -
  // and through it the priority select - without a mouse.
  tb.addEventListener('keydown', e=>{
    if(e.key!=='Enter'&&e.key!==' ') return;
    if(e.target.closest('button,select,input,a,label')) return;
    const tr=e.target.closest('tr.qrow'); if(!tr) return;
    e.preventDefault();
    openDrawer = openDrawer===tr.dataset.id ? null : tr.dataset.id;
    // The same cue the pointer path plays: this IS the same toggle, and
    // a keyboard user pressing Enter got silence where a click sounded.
    actSnd(openDrawer?'open':'close');
    renderQueue();
    // The re-render replaced the row the user was standing on.
    const again=tb.querySelector(`tr.qrow[data-id="${tr.dataset.id}"]`);
    if(again) again.focus();
  });
  // Pointer-driven drag-to-reorder. The HTML5 DnD path this replaces
  // moved a browser-rendered ghost while the rows snapped instantly, so
  // reordering read as fiddly and half the users never found it. Here
  // the REAL row rides under the cursor; when it crosses a neighbour's
  // midpoint the two trade places and the neighbour slides into its new
  // slot (a FLIP: the DOM swap is instant, the eye sees the glide), and
  // on release the row settles where it sits. Mouse and pen only: a
  // touch drag cannot be told from a scroll without stealing pan from
  // the whole table, so touch reorders from the row's ⋯ menu (Move up /
  // Move down). A 6px slack keeps plain clicks (drawer toggle) intact.
  let qdrag=null;   // armed/live drag: {tr, sy, adj, on, pid}
  const isQrow=el=>!!(el&&el.classList&&el.classList.contains('qrow'));
  tb.addEventListener('pointerdown', e=>{
    if(e.button!==0||qdrag) return;
    if(e.pointerType!=='mouse'&&e.pointerType!=='pen') return;
    // No drag while selecting: a click there toggles, and a slight
    // wobble must not turn it into a reorder.
    if(selActive('q')) return;
    if(e.target.closest('button,select,input,a,label,td.selcol')) return;
    const tr=e.target.closest('tr.qrow');
    if(!tr||tr.dataset.drag!=='1') return;
    qdrag={tr, sy:e.clientY, adj:0, on:false, pid:e.pointerId};
  });
  const qdragStart=()=>{
    // The repaint hold (qDragging) only engages here, so the 1 Hz tick
    // may have replaced the armed row during the 6px slack - re-find it
    // by id, and stand down if it left the queue entirely.
    if(!qdrag.tr.isConnected){
      const again=tb.querySelector(`tr.qrow[data-id="${qdrag.tr.dataset.id}"]`);
      if(!again){ qdrag=null; return; }
      qdrag.tr=again;
    }
    const {tr}=qdrag;
    // Drawers don't travel with a row - close any open one for the drag.
    openDrawer=null;
    tb.querySelectorAll('tr.drawer').forEach(d=>d.remove());
    tb.querySelectorAll('tr.open').forEach(d=>d.classList.remove('open'));
    qDragging=tr;                     // renderQueue holds its repaint
    tr.classList.add('dragging');
    document.body.classList.add('qdragsel');
    try{ tr.setPointerCapture(qdrag.pid); }catch(_){}
    qdrag.on=true;
  };
  // A displaced neighbour slides from where it WAS to where it now
  // sits; the dragged row's own transform is set every move, so only
  // the neighbour needs the animation.
  const qMakeWay=(row,fromDy)=>{
    if(MOTION_OFF) return;
    row.animate([{transform:`translateY(${fromDy}px)`},{transform:'translateY(0)'}],
      {duration:130,easing:'ease-out'});
  };
  window.addEventListener('pointermove', e=>{
    if(!qdrag||e.pointerId!==qdrag.pid) return;
    if(!qdrag.on){ if(Math.abs(e.clientY-qdrag.sy)<6) return; qdragStart(); if(!qdrag) return; }
    e.preventDefault();
    const {tr}=qdrag;
    // Cross a neighbour's midpoint and the rows trade places; `adj`
    // absorbs the flow shift so the dragged row stays pinned under the
    // pointer across the swap. Loops, because one fast sweep can cross
    // several rows between two pointer events.
    for(;;){
      const prev=tr.previousElementSibling, next=tr.nextElementSibling;
      if(isQrow(prev)&&e.clientY<prev.getBoundingClientRect().top+prev.offsetHeight/2){
        const h=tr.offsetHeight;
        tb.insertBefore(tr,prev);
        qdrag.adj+=prev.offsetHeight;
        qMakeWay(prev,-h);
        continue;
      }
      if(isQrow(next)&&e.clientY>next.getBoundingClientRect().top+next.offsetHeight/2){
        const h=tr.offsetHeight;
        tb.insertBefore(tr,next.nextSibling);
        qdrag.adj-=next.offsetHeight;
        qMakeWay(next,h);
        continue;
      }
      break;
    }
    tr.style.transform=`translateY(${e.clientY-qdrag.sy+qdrag.adj}px)`;
  },{passive:false});
  const qdragFinish=async commit=>{
    const st=qdrag; qdrag=null;
    if(!st||!st.on) return;           // armed but never left the slack: a click
    const {tr}=st;
    qDragging=null; dragEndAt=performance.now();
    tr.classList.remove('dragging');
    document.body.classList.remove('qdragsel');
    // Settle: slide from wherever the pointer let go into the slot the
    // row now owns.
    const dy=/-?[\d.]+/.exec(tr.style.transform||'');
    tr.style.transform='';
    if(dy&&!MOTION_OFF) tr.animate([{transform:`translateY(${dy[0]}px)`},{transform:'translateY(0)'}],
      {duration:140,easing:'ease-out'});
    const to=[...tb.querySelectorAll('tr.qrow')].indexOf(tr);
    tb.__h=null;                       // DOM was hand-mutated - force a redraw
    if(commit && to>=0 && to!==+tr.dataset.i){
      // AFTER the daemon takes it. `drop` is the success-shaped cue, and
      // playing it up front meant a refused move sounded like it landed
      // and was then contradicted by the refuse blip and the red toast.
      const j=await api('queue',`&name=switch&value=${tr.dataset.id}&value2=${to}`);
      if(j.status) actSnd('drop');
      else toast(tErr(j.error)||t('toast.movefail','Could not move the item.'), true);
    }
    tick();
  };
  window.addEventListener('pointerup', e=>{ if(qdrag&&e.pointerId===qdrag.pid) qdragFinish(true); });
  window.addEventListener('pointercancel', e=>{ if(qdrag&&e.pointerId===qdrag.pid) qdragFinish(false); });
}
