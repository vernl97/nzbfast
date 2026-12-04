// The live body of the drawer's "Disk space" row for a disk-full unpack
// failure: needed vs free right now, and a Retry that appears only once
// it fits. Free space comes from the queue poll (diskspace1), so the
// number - and the button - update on every tick while the drawer is
// open. The extracted payload is approximated by the set size, same
// arithmetic as the daemon's fail_message clause.
function histSpaceHtml(s){
  // space_needed, not bytes: the volumes are already on the disk, so what
  // the retry owes is the extracted payload - twice over for an encrypted
  // set, whose decrypt writes a temp copy beside the ciphertext. Gating on
  // the set size alone offered Retry a whole payload too early. Falls back
  // to bytes for records written before the field existed.
  const needGB=(s.space_needed||s.bytes||0)/1e9, freeGB=parseFloat(lastQ&&lastQ.diskspace1)||0;
  const state=esc(t('hist.space.state','the unpack needs about {need} GB free; the disk has {free} GB right now',{need:needGB.toFixed(1),free:freeGB.toFixed(1)}));
  if(freeGB>=needGB)
    return `${state} · <span class="ok">${esc(t('hist.space.ok','enough space now - nothing is re-downloaded, Retry re-runs just the unpack'))}</span> `+
      `<button class="mini" onclick="event.stopPropagation();retryJob(${jsArg(s.nzo_id)})">↻ ${esc(t('hist.retry','retry'))}</button>`;
  // TODO 101: the other way out of a disk that will not fit. Offered
  // only in low_disk mode, which is the mode that asks per download -
  // off never eats and always needs no answer. The copy has to be blunt
  // about the trade: the archive parts are gone for good, and a failure
  // halfway means fetching the download again.
  const eat=eatVolMode==='low_disk'
    ? ` · <button class="mini" title="${escA(t('hist.space.eat.title','Unpack without freeing anything first: each archive part is deleted the moment the unpacker has finished reading it. The parts are not recoverable, and if the unpack stops halfway the download is fetched again.'))}" `+
      `onclick="event.stopPropagation();eatUnpack(${jsArg(s.nzo_id)})">${esc(t('hist.space.eat','extract in place'))}</button>`
    : '';
  return `${state} · <span class="warn">${esc(t('hist.space.wait','free about {short} GB more, then hit Retry',{short:(needGB-freeGB).toFixed(1)}))}</span>${eat}`;
}
// U8: the row's compact twin of histSpaceHtml. The drawer keeps the
// full arithmetic and the extract-in-place offer; the row says only
// which side of the line the disk is on right now, from the SAME
// recorded space_needed and the same live free-space number. The
// sentences are the drawer's own two, so the row and drawer never
// disagree about what Retry would do.
function histRowSpace(s){
  const needGB=(s.space_needed||s.bytes||0)/1e9, freeGB=parseFloat(lastQ&&lastQ.diskspace1)||0;
  return freeGB>=needGB
    ? `<span class="ok">${esc(t('hist.space.ok','enough space now - nothing is re-downloaded, Retry re-runs just the unpack'))}</span>`
    : `<span class="warn">${esc(t('hist.space.wait','free about {short} GB more, then hit Retry',{short:(needGB-freeGB).toFixed(1)}))}</span>`;
}
// TODO 101: record this download's consent, then retry it. Two calls
// and not one, because consent is durable and the retry is not: if the
// retry loses a race the answer is still on the record for the next one.
async function eatUnpack(id){
  if(!confirm(t('confirm.eatvols','Unpack this download by deleting each archive part as it is used up?\n\nThe parts are deleted for good, not moved to the Trash. If the unpack stops halfway, the download has to be fetched again.'))) return;
  const j=await api('eat_volumes',`&value=${encodeURIComponent(id)}`);
  if(!j.status){ toast(tErr(j.error)||t('toast.eatfail','Could not set that for this download.'), true); return; }
  toast(t('toast.eatarmed','Unpacking in place: archive parts go as they are used up.'));
  retryJob(id);
}
// Another release of the same title, on the wall (which also asks your
// indexer accounts). The oracle's name when one answered - it is the one
// a search engine will match - and the posted name otherwise.
function findAnother(id){
  const s=(lastHistSlots||[]).find(x=>x.nzo_id===id);
  if(!s) return;
  location.href='/wall#q='+encodeURIComponent(s.identity_name||s.name||'');
}
// One full history record, fetched on demand and cached until the
// history revision moves (tick clears histFull on every fresh page).
async function histFullRow(id){
  if(histFull[id]) return histFull[id];
  try{
    const r=await api('history','&nzo_ids='+encodeURIComponent(id));
    const s=r&&r.history&&r.history.slots&&r.history.slots[0];
    if(s) histFull[s.nzo_id]=s;
    return s||null;
  }catch(e){ return null; }
}
// The ONE action that can help this failure, chosen daemon-side
// (fail_action) so the rule is testable and the page only has to draw
// it. `space` is deliberately absent: a full disk has its own richer row
// with the live free-space number, right below this one.
function histFixBtn(s){
  const b=(label,fn,tip,ic)=>`<button class="mini" title="${escA(tip)}" onclick="event.stopPropagation();${fn}">${ic?ic+' ':''}${esc(label)}</button>`;
  switch(s.fail_action){
    case 'search': return b(t('hist.act.find','Find another release'),
      `findAnother(${jsArg(s.nzo_id)})`,
      t('hist.find.title','Search the wall and your indexers for another release of this title'),
      svgIc('search'));
    case 'servers': case 'retention': return b(t('hist.act.servers','Server settings'),
      `goSetting('servers')`,
      t('hist.act.servers.title','Open the server list - this failure was decided by your own server setup'),
      svgIc('settings'));
    case 'path': return b(t('hist.act.folder','Show the folder'),
      `openItem(${jsArg(s.nzo_id)},'folder')`,
      t('hist.act.folder.title','Open this job’s output folder, where the evidence is'),
      svgIc('folder'));
    case 'password': return b(t('hist.unlock','unlock'),
      `unlockJob(${jsArg(s.nzo_id)})`,
      t('hist.unlock.title','Archive is password-protected: enter the password to unpack the verified volumes'),
      svgIc('key'));
    case 'retry': return b(t('hist.act.retrynow','Retry now'),
      `retryJob(${jsArg(s.nzo_id)})`,
      t('hist.retry.title','Retry: the journal resumes from what already downloaded'),
      svgIc('retry'));
    default: return '';
  }
}
// The engine's diagnostic runs 250-400 characters with every cause
// appended after a semicolon. The OPENING is the verdict; the rest is
// evidence, and it belongs in the drawer rather than in a box that
// disappears after three and a half seconds.
function firstClause(msg){
  const s=String(msg||'').trim();
  if(!s) return '';
  let cut=s.length;
  // Whichever comes first: the first appended cause, or the end of the
  // first sentence. `\.\s` and not `.` alone - version tags and file
  // names are full of dots that end nothing.
  const semi=s.indexOf(';'), dot=s.search(/\.\s/);
  if(semi>0) cut=Math.min(cut,semi);
  if(dot>0) cut=Math.min(cut,dot+1);
  let out=s.slice(0,cut).trim();
  if(out.length>150) out=out.slice(0,149).trimEnd()+'…';
  return out||s;
}
// Row detail: status in words, the failure message in full, and the path
// - the three things the dropped columns used to carry.
async function toggleHistRow(tr){
  const next=tr.nextElementSibling;
  if(next&&next.classList.contains('drawer')){ next.remove(); tr.classList.remove('open'); return; }
  // §129 1a: the list rows are compact summaries; the drawer's detail
  // (fail hints, space math, cleanup lines, identify) is fetched per
  // row on demand and cached until the history revision moves.
  const s=await histFullRow(tr.dataset.id);
  if(!s) return;
  if(!tr.isConnected) return;         // the list re-rendered mid-fetch
  const failed=histFailed(s);
  const rows=[[t('col.status','Status'),
    `<span class="${failed?'bad':'ok'}">${esc(tStatus(s.status))}</span>`
    + (s.unpack_blocked_by&&!failed
        ? ` <span class="warn">· ${esc(t('hist.packed','still packed: {name}',{name:s.unpack_blocked_by}))}</span>`:'')]];
  if(s.completed) rows.push([t('hist.finished','Finished'), esc(histWhen(s,true))]);
  // How long the download leg took and how fast: the facts the row's bar
  // used to carry on its left, moved here so the bar reads like the queue's.
  if(s.elapsed_secs>0.5&&s.downloaded_bytes>0)
    rows.push([t('wall.download','Download'), esc(`${fmtEta(s.elapsed_secs)} · ${fmtRate(s.downloaded_bytes/1e6/s.elapsed_secs)}`)]);
  // TODO 200: the two legs side by side, whenever the tail ran at all.
  // The list row only speaks up when the tail dominates; the drawer is
  // the whole record, so here it is always.
  if(+s.postproc_secs>0) rows.push([t('hist.tail.head','After the download'),
    esc(t('hist.tail.detail','{t} of verify, unpack, naming, moving and index work, after a download of {d}',{t:fmtEta(+s.postproc_secs),d:fmtEta(+s.elapsed_secs||0)}))
    +(+s.postproc_secs>=120?` <span class="warn">· ${esc(t('hist.tail.slow','this is the slow part of this job'))}</span>`:'')]);
  // The category, changeable right here. The right-click menu has had
  // this for a while; the drawer is where people actually look for it.
  rows.push([t('col.category','Category'),
    esc(s.category||'*')
    // Truth-audit I: a Smart Folder rule can retarget the category at
    // add time, and the category then had no explanation anywhere - a
    // download the user expected in one folder was quietly in another.
    // The rule that decided it says everything in three words.
    +(s.smart_rule?` <span class="dim">${esc(t('hist.cat.byrule','set by rule {name}',{name:s.smart_rule}))}</span>`:'')
    +` <button class="ghost mini" onclick="event.stopPropagation();changeCat(${jsArg(s.nzo_id)})">${esc(t('hist.cat.change','change…'))}</button>`]);
  // §129 2d: the identity duplicate detection derived - the answer to
  // "why was this held / failed as a duplicate", inspectable instead
  // of inferred. Shown only when there is one.
  if(s.duplicate_key) rows.push([t('hist.dupekey','Duplicate identity'),
    `<span class="dim" title="${escA(t('hist.dupekey.title','Two downloads with the same identity are treated as copies of the same thing. Derived from the name (show, season and episode, or title and year).'))}">${esc(s.duplicate_key)}</span>`]);
  // Where the job came from (Gary's report: a watch-folder pickup left
  // no trace of WHY it downloaded). Empty for records that predate the
  // origin field, or carry a token this page does not know - no row then.
  const ol=s.origin?originLabel(s.origin):'';
  if(ol) rows.push([t('drawer.origin','added by'), originIconHtml(s.origin)+esc(ol)]);
  if(s.fail_message){
    // "attempt 3" beside the reason. `retry` counts RETRIES and has been
    // on the wire since M32 without ever being rendered, so a job that
    // had already been through this twice looked like a first failure.
    // `retries` is the count: `retry` is SABnzbd's boolean "this one
    // can be asked for again", which the facade row now answers with.
    const att=s.retries>0?` <span class="dim">${esc(t('hist.attempt','attempt {n}',{n:s.retries+1}))}</span>`:'';
    rows.push([t('hist.why','Reason'), esc(s.fail_message)+att]);
  }
  // §282 item 14, opened out: what was tried, why it was abandoned,
  // what replaced it. One row for whichever half of the switch this
  // record is - a job that replaced nothing and was replaced by nothing
  // gets neither, which is almost every job.
  if(s.alt_from_name) rows.push([t('hist.alt.head','Switched from'),
    esc(t('hist.alt.from','{name}, abandoned because: {why}',{name:s.alt_from_name,why:s.alt_why||''}))]);
  if(s.alt_to_name) rows.push([t('hist.alt.head2','Switched to'),
    esc(t('hist.alt.to','{name} was downloaded instead of this one.',{name:s.alt_to_name}))]);
  // M32: the daemon has already decided to try again, and it decided the
  // DELAY from the cause (auto_retry_why) - a stalled link waits two
  // minutes, a propagation gap waits twenty. Saying both is what turns a
  // red row the user was about to act on into one they can leave alone.
  const armed=failed&&s.auto_retry_at&&s.auto_retry_at*1000>Date.now();
  if(armed){
    const m=Math.max(1,Math.ceil((s.auto_retry_at*1000-Date.now())/60000));
    // `stale` is the daemon saying the post is at least a day old (see
    // `fail_hint`). The propagation line below is true of posts in
    // general and was plainly wrong about the one in front of Gary on
    // 16 Aug, whose Reason line said days. The retry still runs - a gap
    // can be backfilled later - it just stops being sold as the answer.
    const why=s.auto_retry_why==='transport'
      ? t('hist.autoretry.transport','This was the connection, not the post. nzbfast tries again in {m} min - the journal means only the gaps are fetched.',{m})
      : s.fail_hint==='stale'
      ? t('hist.autoretry.stale','Pieces were missing, and this post is more than a day old: propagation finishes in minutes to hours, so waiting is unlikely to be what fixes it. nzbfast tries again in {m} min anyway, and the journal means only the gaps are fetched.',{m})
      : t('hist.autoretry.propagation','Pieces were missing. Posts often finish landing on the servers within the hour, so nzbfast tries again in {m} min - the journal means only the gaps are fetched.',{m});
    rows.push([t('hist.autoretry.head','Automatic retry'),
      esc(why)
      +` <button class="mini" onclick="event.stopPropagation();retryJob(${jsArg(s.nzo_id)})">↻ ${esc(t('hist.act.retrynow','Retry now'))}</button>`]);
  }
  // What to DO about it, per failure kind - the Reason above is the
  // engine's diagnostic; this is the user's next move. disk_full has
  // its own richer block below, so it is not in this map. And when the
  // action IS "ask again" and a retry is already armed, the block above
  // has just said so with a live countdown: repeating it here put two
  // ↻ Retry now buttons and two paraphrases of one sentence in the same
  // drawer. The row still appears when the action is something else -
  // "a retry is coming, and here is the search for when it comes back
  // empty" is two different pieces of news.
  if(failed&&s.fail_kind&&!s.disk_full&&!(armed&&s.fail_action==='retry')){
    const FIX={
      missing:t('hist.fix.missing','Pieces are missing right now - posts often finish propagating within the hour, and a retry re-fetches only the gaps.'),
      transport:t('hist.fix.transport','This was a connection problem, not the post. Check the server connection and retry - only the missing pieces are re-fetched.'),
      unrepairable:t('hist.fix.unrepairable','The download arrived too damaged to repair. Retrying rarely helps here - grabbing another release of the same title usually does.'),
      gone:t('hist.fix.gone','The post has been removed from every server that answered. Retrying cannot help - grab another release of the same title.'),
      preflight:t('hist.fix.preflight','A sample taken before downloading says too much is already missing. A retry only re-proves it - grab another release of the same title.'),
      local:t('hist.fix.local','This went wrong on this machine rather than out on the servers - the post is fine. The folder below is where the evidence is.')
    };
    // Sub-causes the message named outrank the kind: the same "pieces are
    // missing" is a settings row away from fixed when a retention_days
    // setting excluded them, and hopeless when the post carries no
    // parity at all.
    const HINT={
      retention:t('hist.fix.retention','Some pieces were never even requested: they are older than the retention you have set for every server. Raise it (0 = unlimited) and try again.'),
      nopar2:t('hist.fix.nopar2','Pieces are missing and this post carries no repair data at all, so nothing can rebuild them. Another release is the only answer.'),
      servers:t('hist.fix.servers','No server was available to download from - every one you have set up is switched off, busy, or out of block data.'),
      deleted:t('hist.fix.deleted','This download finished, but its folder has since been deleted from disk. Retry downloads it again from the start.'),
      // The age-aware twin of hist.fix.missing. Same failure, but the
      // post is old enough that "it may still be arriving" is not the
      // explanation, so the advice cannot rest on waiting.
      stale:t('hist.fix.stale','Pieces are missing, and this post is more than a day old: propagation finishes in minutes to hours, so these gaps are unlikely to fill on their own. A retry re-fetches only them, but another release is the more reliable answer.')
    };
    // A library row never wrote a byte: the entry came out of the index
    // and the post has since gone. The generic "gone" copy talks about a
    // download that never happened.
    const txt=(failed&&s.library&&s.fail_kind==='gone')
      ? t('hist.fix.rot','This came from the index, and the post has since been taken down. Nothing was ever downloaded, so there is nothing on disk - find another release of the title.')
      : (HINT[s.fail_hint]||FIX[s.fail_kind]||'');
    const btn=histFixBtn(s);
    if(txt||btn) rows.push([t('hist.fix','What to do'),
      (txt?esc(txt):'')+(txt&&btn?' ':'')+btn]);
  }
  // §284, immediately under "What to do" because it is the same move
  // made concrete: that row's `find another` hands the user off to a
  // manual search of the wall, and this one offers the copy already
  // being held for this release, or a ranked list of copies of it, on a
  // click. The daemon draws the offer on exactly the rows whose Retry
  // that row has already dimmed with "the post is the problem, not the
  // download" - see `altcand::parked_replaceable` - so the two never
  // disagree about which failures another copy answers.
  //
  // Its own container id: this drawer is built once when the row opens
  // and no tick redraws it, so `altRedraw` re-renders this block in
  // place after a search or a pick. nzo ids are daemon-minted
  // (`SABnzbd_nzo_...`), so the attribute and the getElementById lookup
  // are the same string.
  const altHtml=histAltBlock(s);
  if(altHtml) rows.push([t('hist.alt.head3','Another copy'),
    `<div id="histalt-${escA(s.nzo_id)}">${altHtml}</div>`]);
  // A disk-full unpack failure is the one failure the user can finish
  // from this drawer: the volumes are kept, Retry re-runs just the
  // unpack, and the only question is "is there room yet?". So pair the
  // needed size with the disk's CURRENT free space - the span re-renders
  // on every poll (see tick) - and offer Retry the moment it fits.
  if(s.disk_full) rows.push([t('hist.space','Disk space'),
    `<span data-dspace="${escA(s.nzo_id)}">${histSpaceHtml(s)}</span>`]);
  // The console block behind that one-line reason: the per-file segment
  // tally, the per-server table, the first transport error. It used to
  // live only in the daemon's memory-only log ring, so by the time
  // anyone opened this drawer a restart had usually taken it. Escaped,
  // never innerHTML'd raw - the lines carry filenames from the NZB.
  if(s.fail_detail){
    rows.push([t('hist.detail','Details'),
      `<details class="faildet"><summary>${esc(t('hist.detail.show','log from this attempt'))}</summary>`
      +`<pre>${esc(s.fail_detail)}</pre>`
      +`<button class="ghost mini" onclick="event.stopPropagation();copyFailDetail(this)">${esc(t('hist.detail.copy','copy'))}</button>`
      +`</details>`]);
  }
  if(s.unpack_blocked_by&&!failed)
    rows.push([t('hist.why','Reason'),
      // Two different causes share this field, and only one of them is
      // "we cannot": a password-locked archive unpacks right here the
      // moment the password arrives. The old copy sent locked-archive
      // users to an external unpacker for a format we handle fine.
      s.password_required
        ? esc(t('hist.packed.pw','{name} is password-protected. Enter the password and it unpacks right here - the download itself is complete.',{name:s.unpack_blocked_by}))
        : esc(t('hist.packed.title','{name} could not be unpacked - this format is not built in. The verified archive is in the output folder; unpack it with your own tool.',{name:s.unpack_blocked_by}))]);
  // The drawer said nothing at all about a waiting password - the only
  // affordance was the small 🔑 in the row controls. One sentence and
  // the same unlock, where the user is already looking for answers.
  if(s.password_required&&!failed)
    rows.push([t('hist.pw.head','Password'),
      esc(t('hist.pw.body','This archive is waiting for its password. Nothing is missing and nothing re-downloads: the password only unlocks the unpack.'))
      +` <button class="mini" onclick="event.stopPropagation();unlockJob(${jsArg(s.nzo_id)})">${svgIc('key')} ${esc(t('hist.unlock','unlock'))}</button>`]);
  // UX §16: what verification actually found, and - the case that had no
  // words at all - that it never ran. `bad_blocks` is null for a post
  // that carried no PAR2 and for a resume that mapped no block, and both
  // used to arrive as 0 and read as a clean bill of health. Nothing
  // checked this download is not the same statement as nothing was wrong
  // with it, and only one of the two is something we know.
  if(!failed){
    rows.push([t('hist.verify.head','Verification'), s.bad_blocks==null
      ? `<span class="dim">${esc(t('hist.verify.none','Not verified: this post carried no recovery data to check the download against.'))}</span>`
      : (s.bad_blocks>0
        // Truth-audit I: damage that WAS repaired is the pipeline's best
        // moment and it went by without a word. The job completed, so
        // the blocks were rebuilt from the recovery data.
        ? `<span class="ok">${esc(tn('hist.verify.repaired', s.bad_blocks,
            'Repaired: {n} damaged block, rebuilt from the recovery data.',
            'Repaired: {n} damaged blocks, rebuilt from the recovery data.',
            {}))}</span>`
        : `<span class="ok">${esc(s.verify_blocks
            // toLocaleString, not num(): num() deliberately has grouping
            // off so fixed-width readouts never gain separators, and a
            // five-digit block count in a sentence wants them.
            ? t('hist.verify.clean','No damage found, in {n} checked blocks.',{n:(+s.verify_blocks).toLocaleString(LOCALE)})
            : t('hist.verify.clean0','No damage found.'))}</span>`)]);
  }
  // TODO 207: ...and why it was slow, for jobs where that question has
  // an answer. The verdict is captured at network-drain and persisted
  // on the record (serve/whyslow.rs), so this is the same claim the
  // queue row makes while the job is on the wire - rendered through the
  // same whyPhrase(), which already speaks every layer token in every
  // language we ship. No new copy, and none needed.
  //
  // Same silence rule as the row chip, for the same reason: a download
  // that ran at line speed needs no caveat, and a verdict that never
  // formed is not news. A record written before the field existed
  // carries no verdict at all and renders no row - absence is absence,
  // never "unknown" and never "line".
  const wv=s.whyslow;
  if(wv&&['provider','cpu','client','disk','limit','missing','fleet','knee','solecap'].includes(wv.layer))
    rows.push([t('diag.title','Why is this slow?'),
      whyPhrase(wv)+(wv.held_secs>5
        ? ` <span class="dim">(${esc(t('diag.held','for {n}s',{n:wv.held_secs}))})</span>`:'')]);
  // The Location row printed a path and nothing else, while the one
  // control that opens it lived behind a right-click - which does not
  // exist on touch. Same for the only destructive-cleanup path in the
  // app: "Remove and delete files" was reachable from the context menu
  // alone. Both are buttons here now, beside the path they act on.
  rows.push([t('col.location','Location'),
    esc(s.storage||s.path||'')
    +` <button class="ghost mini" title="${escA(t('hist.showfolder.title',"Open this download's folder on the machine running nzbfast"))}" onclick="event.stopPropagation();openItem(${jsArg(s.nzo_id)},'folder')">📂 ${esc(t('menu.showfolder','Show in folder'))}</button>`
    +`<div class="u-mt-6px"><button class="ghost mini danger" title="${escA(t('hist.delfiles.title','Remove this entry AND delete the downloaded files from disk. Asks first.'))}" data-snd="remove" onclick="event.stopPropagation();delHistFiles(${jsArg(s.nzo_id)})">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button></div>`]);
  // UX §18: ...and the OTHER location, when the move stopped part way.
  // Immediately under Location on purpose - that row is the half-truth
  // this one corrects, and a user about to delete "the download folder"
  // has to read them together.
  if(!failed&&s.move_split)
    rows.push([t('hist.split.head','Also here'),
      `<span class="warn">${esc(t('hist.split.body','Moving this download to its destination failed part way, so the files are in two places. Check both before deleting either.'))}</span><br>`
      +`<span class="mono u-wb-break-all">${esc(s.move_split)}</span>`]);
  // The nothing-moved sibling of the split row above, same placement
  // logic: it corrects Location, so it sits beside it. Names the
  // destination and the OS error (only this record still has them once
  // the log line rolls out), and offers the files-only retry - the
  // ordinary retry button re-downloads, which is exactly wrong here.
  if(!failed&&s.move_failed){
    // Armed or given up. The daemon backs the retry off and stops after
    // a day of failures, so "the move is retried on its own" stopped
    // being true for every case and the drawer has to say WHICH - a
    // job nobody is going to move is exactly the one the user has to
    // hear about.
    const nextTry=s.auto_retry_at&&s.auto_retry_at*1000>Date.now();
    const tries=s.move_attempts||0;
    rows.push([t('hist.movefail.head','Not moved'),
      `<span class="warn">${esc(nextTry
        ?t('hist.movefail.body','Moving this download to its destination failed. The files are safe in the download folder, and the move is retried on its own.')
        :t('hist.movefail.gaveup','Moving this download to its destination failed {n} times, so nzbfast has stopped trying. The files are safe in the download folder. Fix the destination, then use the button below.',{n:tries}))}</span><br>`
      +`<span class="mono u-wb-break-all">${esc(s.move_failed)}</span>`
      +(nextTry&&tries>1
        ?`<br><span class="dim">${esc(t('hist.movefail.tries','Tried {n} times; next try in {m} min.',{n:tries,m:Math.max(1,Math.ceil((s.auto_retry_at*1000-Date.now())/60000))}))}</span>`
        :'')
      +`<div class="u-mt-6px"><button class="ghost mini" onclick="event.stopPropagation();retryMove(${jsArg(s.nzo_id)})">↻ ${esc(t('hist.movefail.retry','Try the move now'))}</button></div>`]);
  }

  // Truth-audit I: a de-obfuscation rename left history saying "a4f9c2e1"
  // and the disk saying "Example.Movie.2019.1080p-GRP", with nothing
  // anywhere connecting the two - so the user could not tell which folder
  // was their download. Only present when the two names really differ.
  if(s.filed_as)
    rows.push([t('hist.filedas','Filed as'),
      esc(t('hist.filedas.body','{now} - renamed from {was}',{now:s.filed_as,was:s.name}))]);
  // What post-processing's sweeps removed from this folder. The counts
  // existed and were dropped, so files vanished from a finished
  // download with no line anywhere saying so - and the wording follows
  // cleaned_trash, because "to the Trash" must not be claimed about a
  // delete that was permanent (Linux default, or the opt-out).
  if(s.cleaned_files>0){
    const par2=s.cleaned_par2>0
      ? ' ('+tn('hist.cleanup.par2',s.cleaned_par2,'{n} par2 recovery file','{n} par2 recovery files')+')':'';
    rows.push([t('hist.cleanup','Cleanup'),
      esc((s.cleaned_trash
        ? tn('hist.cleanup.trash',s.cleaned_files,'{n} file moved to the Trash','{n} files moved to the Trash')
        : tn('hist.cleanup.gone',s.cleaned_files,'{n} file removed','{n} files removed'))+par2)]);
  }
  // The spooled .nzb back out - stopPropagation like every other drawer
  // control here, or the click folds the row shut. A record whose spool
  // was cleared answers 404 and dlNzb says so in a toast.
  rows.push([t('drawer.nzbfile','NZB file'),
    `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" onclick="event.stopPropagation();dlNzb(${jsArg(s.nzo_id)})">${svgIc('dl')} ${t('drawer.getnzb','Download .nzb')}</button>`]);
  // The report, beside the .nzb - the two "take this away with you"
  // actions of the drawer, and the only two that produce something to
  // paste or attach. It is still in the ⋯ menu; this is the copy that
  // makes anyone reach for it, and the drawer is where a user who is
  // trying to work out what went wrong already is.
  rows.push([t('rep.title','Download report'),
    `<button class="ghost mini" style="margin-inline-start:0" onclick="event.stopPropagation();jobReport(${jsArg(s.nzo_id)})">${svgIc('report')} ${esc(t('menu.report','Create report'))}</button>`
    +`<div class="dim u-mt-4px">${esc(t('rep.what','Copies a diagnostic summary (job details, server usage, NZB contents, and logs) to the clipboard. Credentials and API keys are redacted, and home paths are shortened to ~.'))}</div>`]);
  // What the container itself says it holds. Only for a job that
  // finished with files on disk - a failed one has nothing to read.
  // ...and a button to actually play it. The block spelled out codecs,
  // audio tracks and subtitles and then offered no way to open the file:
  // that was a double-click on the row, or a right-click menu entry, and
  // neither exists on touch.
  // §73 phase 2: with preview off the daemon will not read the file, so
  // the row keeps its handoff button and drops the panel above it.
  if(!failed) rows.push([t('probe.head','Inside the file'),
    mediaWarnBlock(s.media)+(previewMode==='off'?'':probeHtml(s.nzo_id))
    +`<div class="u-mt-6px"><button class="ghost mini" title="${escA(t('hist.play.title','Open the largest video file in the default player on the machine running nzbfast'))}" onclick="event.stopPropagation();openItem(${jsArg(s.nzo_id)},'file')">▶ ${esc(t('menu.play2','Play'))}</button></div>`]);
  // What an identity oracle said this release is. Only present when one
  // answered, and always attributed - "srrdb says" and "the video file
  // says" are different degrees of confidence.
  if(s.identity_name||s.identity_imdb){
    const src=identSource(s.identity_src);
    const bits=[];
    if(s.identity_name) bits.push(esc(s.identity_name));
    if(s.identity_imdb) bits.push(`<a href="https://www.imdb.com/title/${escA(s.identity_imdb)}/" target="_blank" rel="noopener noreferrer">${esc(s.identity_imdb)}</a>`);
    if(src) bits.push(`<span class="dim">${esc(src)}</span>`);
    rows.push([t('hist.identity','Identified as'), bits.join(' · ')]);
  }
  // ...and when no oracle could name it, what the file itself said plus
  // the films it might be. The two are complementary: the row above is a
  // NAME, this one is why we could not commit to one. Escaped then
  // line-broken, never innerHTML'd raw - the film titles in it come from
  // a public database, so they are somebody else's text.
  if(s.identify){
    const lines=String(s.identify).split('\n').filter(x=>x.trim());
    rows.push([t('hist.identify','What this looks like'),
      lines.map(l=>esc(l)).join('<br>')]);
  }
  const d=document.createElement('tr');
  d.className='drawer';
  d.innerHTML=`<td colspan="4"><dl class="histdet">${
    rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></td>`;
  tr.classList.add('open');
  tr.after(d);
}

// Put a failed attempt's log on the clipboard - this block is exactly
// what a bug report wants, and selecting 160 lines out of a scroller by
// hand is how people end up pasting four of them. Read back off the
// <pre> rather than carried in an attribute: the text is somebody
// else's filenames, and it is already safely escaped in the DOM.
function copyFailDetail(btn){
  const pre=btn.parentElement.querySelector('pre');
  if(!pre) return;
  // navigator.clipboard is undefined on a NON-SECURE origin, which is
  // exactly where this dashboard usually runs: http://<lan-ip>:6789.
  // Reading `.writeText` off undefined throws SYNCHRONOUSLY, before the
  // .catch below is attached, so the user got no feedback at all - not
  // even the failure toast written for this. The try is what makes the
  // catch reachable.
  try{
    navigator.clipboard.writeText(pre.textContent)
      .then(()=>toast(t('toast.copied','Copied to clipboard')))
      .catch(()=>toast(t('toast.copyfail','Could not copy'), true));
  }catch(e){
    toast(t('toast.copyfail','Could not copy'), true);
  }
}

function lane(cls,label,done,total,note){
  const pct=total?Math.min(100,done*100/total):0;
  return `<div class="lane ${cls}"><div class="top"><span class="lbl">${label}</span>
    <span class="note">${note}</span></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
}

// The per-stage detail of the active download: download, verify and
// unpack, each labelled with its exact figure. The queue row carries all
// three in one bar; this is that bar's detail, and it opens as a row
// directly under the download whose bar was clicked (renderQueue draws
// it), not as a card somewhere else on the page. It never opens by
// itself - on every tick it would only repeat the row - and a finished
// download closes it, so the next job does not start with it open.
let pipeCardOn=false;
function togglePipeCard(){
  pipeCardOn=!pipeCardOn;
  renderQueue();
  const r=pipeCardOn&&document.querySelector('#queue tbody tr.qpipe');
  if(r) r.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
}
function pipeDetailHtml(s){
  if(!s||!s.active) return '';
  let L=lane('',t('lane.download','downloading'),s.downloaded,s.total,`${gb(s.downloaded)} / ${gb(s.total)} ${unit('GB')}`);
  if(s.verify && s.verify.blocks_total>0)
    L+=lane('verify',t('lane.verify','verifying'),s.verify.blocks_done,s.verify.blocks_total,
      `${s.verify.blocks_done}/${s.verify.blocks_total} ${t('lane.blk','blk')}${s.verify.blocks_bad?` · <span class="bad">${esc(t('lane.bad','{n} bad',{n:s.verify.blocks_bad}))}</span>`:''}`);
  const ew=(s.files||[]).reduce((a,f)=>a+(f.written||0),0), es=(s.files||[]).reduce((a,f)=>a+(f.size||0),0);
  if(es>0) L+=lane('extract',t('lane.extract','unpacking'),ew,es,`${gb(ew)} / ${gb(es)} ${unit('GB')}`);
  return `<div class="qpipe-h">${esc(t('pipe.title','In progress'))} <span class="dim">${esc(t('pipe.sub','· Running together'))}</span></div><div class="lanes">${L}</div>`;
}
function pipeline(s,mbps,queued,done,failed){
  // Derive per-provider rates from byte deltas since the last poll.
  const now=performance.now()/1000, dt=lastT?now-lastT:0; lastT=now;
  let health=null;
  if(s.verify && s.verify.blocks_total>0)
    health=100*(s.verify.blocks_total-s.verify.blocks_bad)/s.verify.blocks_total;

  // Session tiles: non-redundant figures only (Queue/History counts sit in
  // the cards right underneath, and Disk free lives here once).
  const totalBytes=(s.servers||[]).reduce((a,x)=>a+(x.bytes||0),0);
  lastSessionBytes=totalBytes;
  lastDiskHost=s.host||null;
  paintQueueFree();
  renderSpeedEquiv();
  const peak=Math.max(...speedHist,0);
  const kpis=[
    [t('tile.downloaded','Downloaded'), gb(totalBytes)+" <small>"+unit('GB')+"</small>", t('tile.session','this session')],
  ];
  if(health!=null){
    kpis.push([t('tile.verify','Verify health'), num(s.verify.blocks_bad?Math.min(health,99.99):health,health>=100?0:2)+'<small>%</small>', (s.verify.blocks_bad?t('tile.badblocks','{n} bad blocks',{n:s.verify.blocks_bad}):t('tile.clean','clean'))]);
  } else if(peak>0.5){
    kpis.push([t('tile.peak','Peak speed'), fmtRate(peak), t('tile.sessionmax','session max')]);
  }
  setHtml('tiles', kpis.map(([k,val,sub])=>`<div class="tile"><span class="k">${k}</span><span class="val">${val}</span>${sub?`<span class="sub">${sub}</span>`:''}</div>`).join(''));

  // Host resources: CPU / RAM / disk / net on one chart. Net rides the
  // aggregate MB/s already computed; the rest come from the host block.
  const rc=document.getElementById('rescard');
  // Same sawtooth burnHist had, one card over: these series are fed only
  // when the stats block carries `host`, and this card - unlike the
  // pipeline and provider ones - had no else-branch, so it stayed up
  // with a frozen history sliding under a live glide. Hide it when there
  // is nothing to show, and freeze its phase when a tick skips it.
  resLive = !!s.host;
  // The card itself stays: it carries the benchmark too, which has
  // nothing to do with whether this tick reported the host.
  const rb=document.getElementById('resBody');
  if(s.host){
    if(rb) rb.style.display='';
    const H=s.host; resInfo=H;
    push(resHist.cpu, H.cpu_pct||0);
    push(resHist.ram, H.rss_bytes||0);
    // Disk write rate from the cumulative process-write counter (resets
    // on daemon restart - clamp the negative delta to 0).
    const dwNow=H.disk_write_bytes||0;
    push(resHist.dw, (dt>0&&lastDiskW!=null&&dwNow>=lastDiskW)?(dwNow-lastDiskW)/1e6/dt:0);
    lastDiskW=dwNow;
    push(resHist.net, mbps);
    drawRes();
  } else if(rb) rb.style.display='none';

  // The per-stage detail row closes with the download (pipeDetailHtml).
  if(!s.active) pipeCardOn=false;

  // Providers: live rate, utilization, share.
  const provc=document.getElementById('provcard'), servers=s.servers||[];
  paintProvNotice(servers);
  // The daemon's event list (its own ring merged with the running
  // pool's). Replaced wholesale rather than merged client-side: it IS
  // the daemon's window, so a run that ends and clears the pool half
  // clears those markers too instead of leaving last job's ticks
  // hanging over this job's trace - while daemon-owned moments (pauses,
  // guard holds, late picks) persist across jobs by design.
  poolEvents=(s.events||[]).filter(e=>e && e.at_ms);
  // The marker key appears with the first marker and then stays: a
  // toggle that tracked the visible window would blink as old events
  // scrolled off, which reads as the page glitching.
  if(poolEvents.length){
    const lg=document.getElementById('evLegend');
    if(lg && lg.style.display==='none') lg.style.display='';
    // §U7: outside the guard above, which fires only on the very first
    // reveal of the legend - the callout has its own once-per-browser
    // flag, and on a later visit the legend is already shown while the
    // callout has still never been seen.
    renderEvTip();
  }
  // §G: refusals kept by the daemon past the pool that saw them. The
  // live list above is empty whenever nothing is downloading, which used
  // to take this card - and the only sentence saying a provider had
  // rejected the sign-in - off the page at exactly the moment somebody
  // went looking for why nothing had downloaded.
  const srefs=s.server_refusals||[];
  // Fed only while servers are reported. This card DOES hide itself, so
  // it never showed the sawtooth - but rowOrder outlives the servers
  // list and keeps drawStacked running, so the phase is frozen here too
  // rather than left as the one series that still relies on being
  // invisible to be correct.
  // An idle payload now lists the PLAN (see planned_servers): same
  // shape, connected 0, budget = what the next download will open. That
  // keeps the only connection count in the product on screen when a user
  // has just turned auto-tune on and wants to know what it decided -
  // but it is not live data, so it must not drive the live chart or the
  // rate series, which would otherwise draw a flat zero forever.
  const anyLive = servers.some(x=>!x.idle);
  provLive = anyLive;
  // A connection held open between downloads is not idle to the daemon,
  // but a chart of it is a flat line at 0 MB/s. Show the chart only once
  // something in its window has actually moved.
  // The window is the whole session (it only scrolls once it is full),
  // so "anything ever moved" kept a finished download's burst on screen
  // as a dead picture until a reload. The last minute is the test: a
  // download that ended a minute ago takes the chart with it, and the
  // next one brings it back.
  const moved = speedHist.slice(-60).some(v=>v>0.005);
  document.getElementById('provChartWrap').style.display = anyLive&&moved?'':'none';
  if(servers.length){
    provc.style.display='';
    // Per ROW, never per host - see rowKeys, which carries why.
    const keys=rowKeys(servers), byRow=Object.fromEntries(keys.map((k,i)=>[k,servers[i]]));
    // Extended, not just seeded: a fleet that grows mid-session (a
    // server switched on, a job whose plan opens one the last job did
    // not) otherwise never enters this list at all, so it is missing
    // from the chart and `indexOf` hands its swatch PC[-1] - undefined,
    // an uncoloured square. provOrder below has always appended; this
    // was seeded once and left.
    keys.forEach(k=>{ if(!rowOrder.includes(k)) rowOrder.push(k); });
    const rates={};
    keys.forEach((k,i)=>{
      const sv=servers[i];
      const prev=lastServerBytes[k]; const r=(dt>0&&prev!=null)?Math.max(0,(sv.bytes-prev))/1e6/dt:0;
      rates[k]=r; lastServerBytes[k]=sv.bytes;
      // Seeded to the length the other series already have, so every
      // history stays index-aligned: drawStacked stacks by index, and a
      // series that joined late and started short would draw its
      // samples against the wrong moment of everyone else's.
      if(!provHist[k]) provHist[k]=new Array(speedHist.length-1).fill(0);
      push(provHist[k], r);
    });
    const agg=Object.values(rates).reduce((a,b)=>a+b,0);
    document.getElementById('provsum').textContent='· '+tn('prov.backbones',servers.length,'{n} backbone','{n} backbones')+(agg>0.005?' · '+fmtRate(agg):'');
    updateSysSummary(s.host, servers, srefs, agg);
    drawStacked(document.getElementById('provChart'), rowOrder);
    // Display order: re-sorted by performance every provSortSecs (0 =
    // keep server order). Colors stay pinned to rowOrder (first-seen),
    // so a row keeps its swatch wherever it moves. The reorder itself is
    // FLIP-animated below so rows visibly slide to their new spot.
    if(!provOrder.length) provOrder=keys.slice();
    keys.forEach(k=>{ if(!provOrder.includes(k)) provOrder.push(k); });
    const sortSecs=provSortSecs();
    let firstRects=null;
    if(sortSecs>0 && now-lastProvSort>=sortSecs){
      lastProvSort=now;
      // Rank: current rate, then session bytes, then name (stable idle order).
      const score=k=>(rates[k]||0)*1e15+((byRow[k]||{}).bytes||0);
      // Name, THEN key: the tiebreak is there to hold idle rows still,
      // and sorting the keys directly would order the whole card by
      // ordinal first - every second account in the fleet sinking below
      // every first one, which is not an alphabetical list of anything.
      const sorted=[...provOrder].sort((a,b)=>score(b)-score(a)
        ||rowHost(a).localeCompare(rowHost(b))||a.localeCompare(b));
      if(sorted.join('\n')!==provOrder.join('\n')){
        firstRects={};
        document.querySelectorAll('#servers .srv').forEach(el=>{
          const r=el.getBoundingClientRect();
          firstRects[el.dataset.rk]={x:r.left,y:r.top};
        });
        provOrder=sorted;
      }
    }
    setHtml('servers',provOrder.filter(k=>byRow[k]).map(k=>{
      const sv=byRow[k];
      const r=rates[k]||0, share=agg>0?100*r/agg:0, col=PC[rowOrder.indexOf(k)%PC.length];
      // The settings model (TODO 112): the server's configured
      // `connections` is a FACT about the account - the most the
      // provider offers, entered by the user, never written by any
      // automation. The number IN USE right now is runtime state
      // (ramp, tuner verdicts, capacity yields, flap clamps), so the
      // row reads "using M of N": M = live sockets, N = the account
      // fact. Falls back to the job budget until get_config lands.
      const cfgN=srvMax[sv.host]||sv.budget;
      // The provider's OWN ceiling, when it has refused us connections
      // (`sv.capped`, written only off a capacity-classified refusal -
      // never inferred from connected<configured, which is true of
      // every idle provider). Giganews granting 38 against a Diamond
      // account configured for 100 took a day to find because this row
      // said "using 0 of 100": the configured number and the live
      // number, and neither of the two that mattered.
      //
      // Worth saying only when it is BELOW the account fact - a
      // provider that grants everything configured has capped nothing -
      // and only when it granted us something: at 0 the row is already
      // carrying "sign-in refused" or "no connection for Ns", which say
      // it better.
      const cap=sv.capped, capped=(cap&&cap.granted_hi>0&&cap.granted_hi<cfgN)?cap:null;
      // Once capped, the ceiling in "using M of N" is the granted count,
      // not the configured one: 38 is the real limit for as long as the
      // provider holds it, and "using 31 of 100" would be a lie told on
      // every poll.
      const mx=capped?capped.granted_hi:cfgN;
      // The ask is only a third number when the tuner had already
      // lowered it below what the account allows; the usual case asks
      // for the configured count, which "of {n}" already carries.
      const capAsk=capped&&capped.capped_at>capped.granted_hi&&capped.capped_at<cfgN;
      // warn, not bad: a cap is a FACT about the account, not a fault.
      // bad is reserved for a cap that actually cost articles, which is
      // the "no connection for Ns" chip below - a ceiling we never
      // reached is nothing to alarm anyone about.
      const capChip=capped?` · <span class="warn" title="${escA(capAsk
        ? t('prov.capped.asked.title','{g} connections is the most this provider would give at once, out of the {n} set for it here. Downloads were asking for {a} at the time. Nothing is wrong with the account - the provider is holding it to a lower number than the plan suggests. Worth a support ticket if it does not match what you pay for.',{g:capped.granted_hi,a:capped.capped_at,n:cfgN})
        : t('prov.capped.title','{g} connections is the most this provider would give at once, out of the {n} set for it here. Nothing is wrong with the account - the provider is holding it to a lower number than the plan suggests. Worth a support ticket if it does not match what you pay for.',{g:capped.granted_hi,n:cfgN}))}">${capAsk
        ? t('prov.capped.asked','capped at {g}, asked {a} of {n}',{g:capped.granted_hi,a:capped.capped_at,n:cfgN})
        : t('prov.capped','capped at {g} of {n}',{g:capped.granted_hi,n:cfgN})}</span>`:'';
      // Lifetime article completion (reliability ledger), dim; colored
      // only once it drops below the warn/bad thresholds.
      const c=sv.completion_pct;
      // Named on the row, not only in the tooltip: a bare "98.7%" beside
      // "using 50 of 100" read as a share of the connections.
      const comp=c!=null?` · <span class="${c<95?'bad':c<98?'warn':''}" title="${escA(t('prov.completion.title','lifetime article completion'))}">${esc(t('prov.completion','{pct} complete',{pct:(c>=99.95?'100':num(c,1))+'%'}))}</span>`:'';
      // The two dip causes, on the row of the provider they belong to.
      // Shown only when non-zero: a healthy run must stay quiet, or the
      // numbers become furniture and stop being read. Both were
      // previously counted and never displayed anywhere.
      const rc=sv.reconnects||0, bms=sv.blocked_ms||0;
      const drops=rc?` · <span class="warn" title="${escA(t('prov.reconnects.title','sessions this provider lost and redialled during this download'))}">${tn('prov.reconnects',rc,'{n} drop','{n} drops')}</span>`:'';
      // Reported as time, not a count, because the question it answers
      // is "how much of the run went waiting" - and it belongs to the
      // write side, so it must not be coloured like a provider fault.
      const held=bms>=1000?` · <span class="dim" title="${escA(t('prov.blocked.title','time this provider spent waiting for decode and disk to keep up - the write side, not the network'))}">${t('prov.blocked','{s}s waiting on disk',{s:num(bms/1000,1)})}</span>`:'';
      // Why is a provider idle? 0 conns + it 430'd everything it was asked
      // = it doesn't have this content (not broken). Otherwise it just
      // hasn't been needed for this download yet.
      let stat='', detail='';
      // A provider that REFUSED to authenticate otherwise renders as
      // "standby": it never connected, so it never tried an article, so
      // tried===0 and the branch below calls it a healthy backup. That
      // is the silent double-cost - the user pays for a dead provider on
      // every download and is told nothing. Its own sentence is the
      // tooltip, verbatim, because "max simultaneous IP addresses
      // reached" tells them what to do and our paraphrase would not.
      //
      // §G: the tooltip is not enough. A hover reaches nobody on a
      // phone or a tablet, and it was the ONLY place the provider's own
      // sentence appeared - so the sentence that tells the user what to
      // do was, for most of them, not on the page at all. The badge
      // keeps its short label; the line itself renders under the row,
      // with a link to the settings row that owns the fix.
      if(sv.refused){
        const perm=!!sv.refused.permanent;
        stat=` · <span class="${perm?'bad':'warn'}">${
          perm?t('prov.stat.rejected','sign-in rejected')
              :sv.refused.source_ips?t('prov.stat.capped.ips','too many addresses')
              :t('prov.stat.capped','at its connection limit')}</span>`;
        detail=refusalDetailHtml(sv.host, sv.refused.line, perm, !!sv.refused.source_ips);
      } else if(sv.down){
        // The other half of the same silent double-cost: a server whose
        // DIAL fails leaves no refusal line to show, so it fell through
        // to "standby" below and read as a healthy backup the pool
        // simply had not needed. It is not - it is out, and any article
        // only it carries is waiting on it.
        stat=` · <span class="bad" title="${escA(sv.down.detail||'')}">${
          t('prov.stat.down','no connection for {n}s',{n:num(sv.down.secs,0)})}</span>`;
      } else if(sv.connected===0){
        const tried=sv.tried||0, miss=sv.missing||0;
        // TODO 200: a server at a fill level (SABnzbd's "priority",
        // NZBGet's "level") only ever takes articles every live
        // lower-level server has already missed - so while the
        // primary answers everything it moves nothing, however slowly
        // the primary crawls. That is correct steering, and Gary's
        // newsdemon sat at "standby" through two jobs at 3 MB/s with
        // no word of why. The level goes on the row, and when the
        // verdict for the running job is that the primary is the
        // limit, the reason lands under the row with the fix.
        const lvl=+((srvList||[]).find(x=>x.host===sv.host)||{}).level||0;
        if(tried>0&&miss>=tried) stat=` · <span class="warn" title="${escA(t('prov.stat.nothere.title','{n} articles not found here: this content is not on this backbone',{n:num(miss,0)}))}">${t('prov.stat.nothere','not here')}</span>`;
        else if(tried>0)         stat=` · <span class="dim" title="${escA(t('prov.stat.idle.title','has some of this content, but other backbones are serving the pool right now'))}">${t('prov.stat.idle','idle')}</span>`;
        else if(lvl>0){
          stat=` · <span class="dim" title="${escA(t('prov.stat.fill.title','a level-{n} fill server: it is only asked for articles every lower-level server has already missed, so it stays idle while they answer everything - even when they are slow. Set it to level 0 to download from it at the same time as your other servers.',{n:lvl}))}">${t('prov.stat.fill','fill, level {n}',{n:lvl})}</span>`;
          const w=lastQ&&lastQ.whyslow, lim=w&&w.layer==='provider'&&w.detail?String(w.detail):'';
          if(lim&&lim!==sv.host) detail=`<div class="srvwhy dim">${esc(t('prov.fill.starved','{p} is the limit right now and this server is not helping: at level {n} it only takes what the lower levels miss, and {p} is missing nothing. To download from both at once, give this server level 0.',{p:lim.replace(/^(news|reader)\./,''),n:lvl}))}
    <a href="#settings/servers" onclick="landOnServer(${jsArg(sv.host)});return false">${
      t('prov.refused.open','Open this server’s settings')}</a></div>`;
        }
        else                     stat=` · <span class="dim" title="${escA(t('prov.stat.standby.title','a backup backbone the pool has not had to call on for this download'))}">${t('prov.stat.standby','standby')}</span>`;
      }
      // Why is the budget lower than the number in Settings? Because
      // auto-tune measured a sweet spot and capped it. Without this the
      // pane reads a flat "6/6 conns" and a user who has typed 24 into
      // Settings has no way at all to connect the two - which is the
      // support thread this line closes (v1.0.14 field report: 6 of 24,
      // ~25 MB/s on a 900 Mbps line, every job). Shown only when a knee
      // is genuinely IN FORCE: toggle on, knee not suspect, and the
      // budget actually at or below it.
      // Through tuneApplies, which carries the EXPIRY term as well: a
      // knee nothing has re-measured for four re-probe intervals stops
      // capping jobs, and a row still crediting it would be explaining
      // a number with something that no longer sets it.
      const kn=srvAutoConn?srvTuned[sv.host]:null, asked=srvAsked[sv.host]||0;
      const tuned=(tuneApplies(kn)&&kn.connections<asked&&sv.budget<=kn.connections)
        ? ` · <span class="dim" title="${escA(t('prov.tuned.title','auto-tune measured this provider is fastest at {n} connections, so downloads use {n} rather than the {m} you set: asking a provider for more than it will grant is often several times slower. Turn it off in Settings, under Auto-tune connections.',{n:kn.connections,m:asked}))}">${t('prov.tuned','auto-tuned from {m}',{m:asked})}</span>${tuneAgeChip(kn)}`
        : '';
      return `<div class="srv" data-rk="${escA(k)}" data-host="${escA(sv.host)}">
        <span class="host" title="${escA(sv.host)}"><span class="sw" aria-hidden="true" style="background:${col}"></span>${esc(provName(sv.host))}</span>
        <span>${sv.idle
          ? `<span class="util" title="${escA(t('prov.willuse.title','The most connections the next download will open on this provider.'))}">${esc(connText(null,sv.budget,cfgN))}</span>${tuned}`
          : `${r>0.005?`<span class="rate">${fmtRate(r)}</span> `:''}<span class="util"><span title="${escA(capped
            ? t('prov.using.capped.title','{m} connections in use right now. {n} is the most this provider will actually give at once - your account here is set to {c}. The number in use varies during a download.',{m:sv.connected,n:mx,c:cfgN})
            : t('prov.using.title','{m} connections in use right now. {n} is the most your provider account allows, set per server in Settings. The number in use varies during a download.',{m:sv.connected,n:mx}))}">${t('prov.using','using {m} of {n}',{m:sv.connected,n:mx})}</span>${capChip}${comp}${tuned}${stat}${drops}${held}</span>`}</span>
        <span class="mono dim">${servers.length>1?share.toFixed(0)+'%':''}</span>
        ${provUsageCell(sv.host, sv.bytes)}${detail}</div>`;
    }).join(''));
    // FLIP: rows slide from their old spot to the new one (skipped when
    // Movement is off - the reorder still happens, instantly). This is the
    // "rows slide to their new spot" the provider re-sort row promises,
    // and until GH #87 it read the OS preference alone, so the in-app
    // Movement -> None left it sliding.
    if(firstRects && !MOTION_OFF){
      document.querySelectorAll('#servers .srv').forEach(el=>{
        const f=firstRects[el.dataset.rk]; if(!f) return;
        const r=el.getBoundingClientRect();
        const dx=f.x-r.left, dy=f.y-r.top;
        if(!dx&&!dy) return;
        el.style.transition='none';
        el.style.transform=`translate(${dx}px,${dy}px)`;
        requestAnimationFrame(()=>{
          el.style.transition='transform .7s cubic-bezier(.22,.61,.36,1)';
          el.style.transform='';
          setTimeout(()=>{ el.style.transition=''; }, 780);
        });
      });
    }
  } else if(srefs.length){
    // Nothing is downloading, but a provider refused the last time one
    // was. Keep the card, drop the chart and the legend (there is no
    // rate to draw), and show the refusals on their own - this is the
    // state a user is in when they come to ask why nothing downloaded.
    //
    // The badge takes the same `source_ips` branch as the live row. It
    // did not, so a "max simultaneous IP addresses reached" refusal
    // read "at its connection limit" at a glance while the sentence
    // directly beneath it correctly talked about addresses - the exact
    // misdirect the split was written to stop, on the card people
    // actually reach for when nothing is downloading (review sweep 6,
    // N5).
    provc.style.display='';
    document.getElementById('provsum').textContent='· '+t('prov.idle','not downloading right now');
    updateSysSummary(s.host, servers, srefs, 0);
    setHtml('servers', srefs.map(r=>`<div class="srv" data-host="${escA(r.host)}">
      <span class="host" title="${escA(r.host)}">${esc(r.host.replace(/^(news|reader)\./,''))}</span>
      <span><span class="${r.permanent?'bad':'warn'}">${r.permanent
        ? t('prov.stat.rejected','sign-in rejected')
        : r.source_ips
        ? t('prov.stat.capped.ips','too many addresses')
        : t('prov.stat.capped','at its connection limit')}</span>${
        r.at?` <span class="dim">· ${esc(shortWhen(r.at))}</span>`:''}</span>
      <span></span>${provUsageCell(r.host)}${refusalDetailHtml(r.host, r.line, r.permanent, !!r.source_ips)}</div>`).join(''));
  } else {
    // Nothing configured is reported live, but the ledger still knows
    // what each account delivered: the card stays for that, one row per
    // provider it has seen, rather than going blank with the usage in it.
    const known=Object.keys(usageByProv);
    provc.style.display=known.length?'':'none';
    if(known.length){
      document.getElementById('provsum').textContent='· '+t('prov.idle','not downloading right now');
      setHtml('servers', known.map((h,i)=>`<div class="srv" data-host="${escA(h)}">
        <span class="host"><span class="sw" aria-hidden="true" style="background:${provColor(h,i)}"></span>${esc(h)}</span><span></span><span></span>${provUsageCell(h)}</div>`).join(''));
    }
    updateSysSummary(s.host, servers, srefs, 0);
  }
}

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
function refusalDetailHtml(host, line, permanent, sourceIps){
  const fix=permanent
    ? t('prov.refused.fix.perm','Check the username and password for this server.')
    : sourceIps
    ? t('prov.refused.fix.ips','This account is in use from more addresses than your plan allows. That is about WHERE it is used, not how many connections - check for another device using it, or a router sending your traffic out by more than one route.')
    : t('prov.refused.fix.cap','Your plan will not give this many connections at once. Lower the connection count.');
  return `<div class="srvwhy ${permanent?'bad':'warn'}">${esc(line||'')}
    <span class="dim">${esc(fix)}</span>
    <a href="#settings/servers" onclick="landOnServer(${jsArg(host)});return false">${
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
let provNoticeKey='';
function paintProvNotice(servers){
  const el=document.getElementById('provnotice'); if(!el) return;
  const bad=(servers||[]).filter(sv=>sv&&sv.refused&&sv.refused.permanent);
  const k=bad.map(sv=>sv.host).join('\n');
  if(k===provNoticeKey) return;
  provNoticeKey=k;
  if(!bad.length){ el.classList.remove('on'); el.innerHTML=''; return; }
  // {host} inside the sentence, not bolded in front of it: word order is
  // the catalogue's to choose.
  el.innerHTML=bad.map(sv=>`<div>${esc(t('prov.notice.rejected',
    '{host} is rejecting the username and password, so nothing downloads from it until they are fixed.',{host:sv.host}))}`+
    `<button class="ghost mini" onclick="landOnServer(${jsArg(sv.host)})">${esc(t('prov.notice.fix','Fix sign-in'))}</button></div>`).join('');
  el.classList.add('on');
}
function landOnServer(host){
  const go=()=>{
    const i=(srvList||[]).findIndex(s=>s.host===host);
    return i>=0 && landOnRow('srvrow'+i);
  };
  if(go()) return;
  if(!inSettings) showSettings();
  loadSettings().then(()=>{ if(!go()) setGoCard('servers'); });
}

