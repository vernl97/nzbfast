// Per-download controls (SAB-compatible queue/history ops).
// Hands the daemon's answer BACK. It used to return nothing, and
// `stopJob` below then toasted its own green "Download stopped." over
// the red refusal this function had just drawn - toast() replaces the
// message, so a delete the daemon refused (job finishing, delete
// locked, a stale key) read as a stop that happened. Every caller that
// wants to say something more must branch on `j.status` (the
// api-contract rule this page follows everywhere else).
// ---- TODO 309(b): what pausing costs, said BEFORE the click.
//
// A COMPRESSED set writes DECODED bytes, so no fragment of any article
// it fetched can be described as sitting on disk: its journal shields
// nothing and a rerun fetches the whole set again (measured 27 Aug 2026,
// RESUME-ONEPASS-EDGES section 7.5 - a 2.1 GB set left a 72-byte journal
// and refetched 100%). The daemon prices that on the queue row as
// `pause_cost`, and this is the half that turns it into a question.
//
// TWO MECHANISMS, and the second is not a belt for the first. The
// warning was ruled on 28 Aug 2026 to belong at hover time, BEFORE the
// click rather than after it, and that is right and cannot be the whole
// answer: this page runs on phones (its own `pointer:coarse` branches
// say so) where there is no hover at all, keyboard use has none either,
// and a pointer crossing the queue fires it constantly, so nothing at
// hover can be made prominent enough to stop somebody without being
// unbearable during ordinary mousing. So the hover hint is the warning
// and the confirm is the STOP, on the one case that destroys work.
//
// THERE IS NO TIME WINDOW and no copy here may imply one. The journal is
// a file in the job's own out_dir, its only production deletion is on a
// verified finish, and nothing time-based touches a paused job - so a
// paused download resumes as well a month later as a minute later. What
// the click reveals is that THIS job never had a resumable state, not
// that one is expiring.
//
// THE WORST AFFECTED ROW, NEVER THE FIRST ONE. This took the first row
// with a cost until 28 Aug 2026, on a premise written out here in as
// many words - "at most one job is on the wire, so at most one row can
// carry a cost" - which the cross-job hand-over ended: the successor
// claims the wire while the predecessor is still downloading behind it
// (`PauseCostState::owners` daemon-side), and every door that reaches
// this stops BOTH. So the question is not which row has a cost, it is
// what the worst thing this click can destroy is. A `refetch` outranks
// a `disk` however many bytes each is - one loses work and the other
// only time - and within a kind the bigger figure wins, so the sentence
// the user reads names the largest loss rather than whichever row the
// payload happened to list first.
function pauseCostWorse(a,b){
  const ar=a.kind==='refetch'?1:0, br=b.kind==='refetch'?1:0;
  return ar!==br ? ar>br : ((a.bytes||0)>(b.bytes||0));
}
function pauseCostOf(ids){
  const slots=(lastQ&&lastQ.slots)||[];
  // No ids means a whole-queue pause (the header button, the space key,
  // pause-now, pause-for), which reaches every row; a list means the
  // rows that door names. Either way the answer is the worst of them.
  let worst=null;
  for(const s of slots){
    const pc=s&&s.pause_cost;
    if(!pc) continue;
    if(ids && ids.length && ids.indexOf(s.nzo_id)<0) continue;
    if(!worst || pauseCostWorse(pc,worst)) worst=pc;
  }
  return worst;
}
// GB, the unit every figure of this size on this page is already in.
function pauseCostGB(pc){ return (((pc&&pc.bytes)||0)/1e9).toFixed(1); }
// A download that unpacks as it arrives has nothing on disk for a resume
// to pick up, so pausing it re-fetches the bytes already fetched when it
// resumes. Worth SAYING, but NOT worth a modal in front of it. TODO 309(b)
// gated the pause on a blocking confirm(): Cancel returns false and the
// pause then silently did nothing - no toast, no word for it. The mac app
// puts up a native NSAlert for confirm() (its WKUIDelegate), so there the
// silent no-op is the Cancel / scary-modal path; an embedded webview with
// no confirm panel (the iOS harness WKWebView, a bare WKWebView) returns
// false without even showing a dialog. Either way plain Pause could do
// nothing, and Pause now had grown the same guard (Gary, 30 Aug 2026).
// Non-blocking note instead, and the pause ALWAYS acts. Only the `refetch`
// kind is worth a word; `disk` costs time not data, and the header tooltip
// (paintPauseHint) already carries it. Reuses the button's own cost string
// so no new i18n key is minted.
function notePauseCost(ids){
  const pc=pauseCostOf(ids);
  if(pc && pc.kind==='refetch')
    toast(t('hdr.pause.cost','Pausing costs this download the {gb} GB it has already fetched: it unpacks as it arrives, so nothing on disk can be picked up again and it starts over. Waiting does not make that worse.',{gb:pauseCostGB(pc)}));
}
// The hover half, on the header Pause button, repainted from the queue
// poll. It DROPS data-i18n-title while a live hint is up - applyI18n
// rewrites titles from that attribute on every locale change, and would
// otherwise put the generic sentence back over the specific one - and
// puts it back the moment the cost goes away. Same move paintNet()
// makes, and for the same reason.
function paintPauseHint(){
  const b=document.getElementById('pauseBtn')||document.getElementById('statusPill'); if(!b) return;
  const pc=paused?null:pauseCostOf(null);
  if(!pc){
    if(b.id==='pauseBtn' || !paused){
      b.dataset.i18nTitle='hdr.pause.title';
      b.title=t('hdr.pause.title','Pause - lets in-flight article downloads finish, then stops. Whatever is already on disk is kept, and a paused download keeps its place for as long as you like.');
    }
    return;
  }
  delete b.dataset.i18nTitle;
  b.title = pc.kind==='refetch'
    ? t('hdr.pause.cost','Pausing costs this download the {gb} GB it has already fetched: it unpacks as it arrives, so nothing on disk can be picked up again and it starts over. Waiting does not make that worse.',{gb:pauseCostGB(pc)})
    : t('hdr.pause.cost.disk','Pausing does not lose any of this download. It has {gb} GB on disk, which is more than can be replayed in one pass, so it will unpack from the parts on disk when it resumes and that is slower.',{gb:pauseCostGB(pc)});
}
async function qOp(name,id){
  // TODO 309(b): the one op here that can cost the user work says so - a
  // non-blocking note, never a modal that can silently swallow the click.
  // The PAGE does not decide which rows those are - `pause_cost` on the
  // row does - so this stays right if a queued row ever grows one.
  if(name==='pause') notePauseCost([id]);
  const j=await api('queue',`&name=${name}&value=${id}`);
  // The daemon's own reason first, as qBulk does: api() answers an
  // unreached daemon as 'could not reach nzbfast' and an HTTP failure
  // as 'HTTP <n>', and the fixed sentence stated a guess about the job
  // over both (sweep front-misc-4, 20 Nov 2026). It stays the fallback
  // for a refusal that carries no reason.
  if(!j.status) toast(tErr(j.error)||t('toast.nochange','Nothing to change. The item may have just finished.'), true);
  // GH #86: the row's own ✕ has no confirm in front of it and never did.
  // What it gains is the way back, on the sentence that says what it
  // did - which is also why stopJob below could drop its dialog: the
  // same delete, the same token.
  else if(name==='delete') toast(t('toast.qRemoved','Removed from the queue.'), false, qUndoAct(j));
  tick();
  return j;
}
// GH #86: the way back from a cancel, as the `{fn,label}` a toast
// carries.
//
// The reporter's objection was to dialogs you have to stop and read, and
// their example was cancelling a download. The answer is not to delete
// the dialog - a cancel with neither a confirm nor an undo is an
// irreversible silent action, which is strictly worse - it is to make
// the action reversible. The daemon now keeps a cancelled row's spooled
// .nzb for a grace window and hands back a token; this spends it.
//
// ABSENT `undo` MEANS THERE IS NO WINDOW and this returns null, so the
// toast is a plain announcement. That is not a detail: the daemon
// withholds the token when the files half was asked for (the removal can
// still be deferred to park(), so "the files are still there" is not yet
// true), and when any one row's copy could not be held - because an Undo
// that puts nine of ten rows back looks exactly like one that puts all
// ten back. Never synthesise a token this side.
function qUndoAct(j){
  const u = j && j.undo;
  if(!u || !u.token) return null;
  return {label: t('toast.undo','Undo'), fn: async()=>{
    const r = await api('queue',`&name=undelete&value=${encodeURIComponent(u.token)}`);
    // reportRefusal, not `r.status===false && r.error`: the daemon sends
    // a sentence for both of its refusals (a window that closed, and one
    // that could not deliver) and apiErr falls back if a future one does
    // not, so a failed undo is never a green toast.
    if(!reportRefusal(r)){ tick(); return; }
    // A PARTIAL restore says so. `failed` is per-row and the daemon
    // fills it whenever a retained copy was unreadable, which is the one
    // case where "it worked" and "your queue is back" come apart.
    const lost = (r.failed||[]).length;
    toast(t('toast.qUndone','Put {n} back in the queue.',{n:num(r.restored||0,0)})
      + (lost ? ' · '+tn('sel.fail',lost,'{n} failed','{n} failed') : ''), lost>0);
    tick();
  }};
}
// GH #86: the way back from a history delete, as the `{fn,label}` a
// toast carries. qUndoAct's twin for the other list.
//
// Deliberately NOT one function over both: the two arms are on different
// modes and hold different stores, and a shared helper would need the
// mode passed in - which is one argument away from spending a queue
// token on the history door. The daemon's prefixes make that miss rather
// than half-match, and this keeps the page from ever posing the question.
//
// ABSENT `undo` MEANS THERE IS NO WINDOW, exactly as it does next door,
// and here there is one more way to get it: a row whose early-published
// copies at the destination are about to be taken back cannot be given
// back, so the daemon withholds the token for its whole batch. Never
// synthesise a token this side.
function hUndoAct(j){
  const u = j && j.undo;
  if(!u || !u.token) return null;
  return {label: t('toast.undo','Undo'), fn: async()=>{
    const r = await api('history',`&name=undelete&value=${encodeURIComponent(u.token)}`);
    // reportRefusal for the reason qUndoAct gives: the daemon sends a
    // sentence for both of its refusals, so a failed undo is never a
    // green toast.
    if(!reportRefusal(r)){ tick(); return; }
    const lost = (r.failed||[]).length;
    toast(t('toast.hUndone','Put {n} back in the list.',{n:num(r.restored||0,0)})
      + (lost ? ' · '+tn('sel.fail',lost,'{n} failed','{n} failed') : ''), lost>0);
    tick();
  }};
}
async function stopJob(id){
  // GH #86: THE PLAIN CONFIRM IS GONE AND THE REFETCH ONE STAYS, and the
  // divider is whether an undo can actually give back what the click
  // cost - not how destructive the sentence sounds.
  //
  // For an ordinary row it can. The daemon keeps the spooled .nzb for a
  // grace window now (`cancelundo.rs`), so the row comes back with its
  // NZB, its id, its category, its priority and its paused flag, and the
  // partial data was never touched: the state after Undo is the state
  // before the click. A dialog in front of that is asking the user to
  // read a paragraph to avoid something one click reverses - and it is
  // a second way for the action to silently not happen, which is the
  // argument already written down at `notePauseCost`.
  //
  // For a set that unpacks as it arrives it CANNOT. Those GB are gone
  // the moment the download stops, whatever happens to the row, so the
  // undo gives back a job that starts from zero. That is the same
  // asymmetry `toggleOffline` already ships (audit rows 1 and 2): the
  // arm whose cost survives the undo keeps its dialog, and the figure is
  // the whole point of it. `confirm.stop.refetch` and its 27
  // translations are untouched.
  const spc=pauseCostOf([id]);
  if(spc && spc.kind==='refetch'
     && !confirm(t('confirm.stop.refetch','Stop this download?\n\nIt leaves the queue and history entirely. It also unpacks as it arrives, so nothing it has on disk can be picked up again: the {gb} GB already fetched would be fetched from the start.',{gb:pauseCostGB(spc)}))) return;
  // Only over a delete the daemon actually took: qOp has already said
  // the refusal in the daemon's own words, and this line replaced it.
  const j = await qOp('delete', id);
  // qOp's own toast already carried the undo; this one replaces it, so
  // it has to carry it too or the affordance dies on the way past.
  if(j && j.status) toast(t('toast.stopped','Download stopped.'), false, qUndoAct(j));
}
// History's "Clear completed", for the queue - and a blunter thing than
// that one, because what it discards has not finished. So it says the
// whole consequence before it acts, and it says the surprising half
// first: "the queue" as the user sees it includes the row on the wire
// and the one being repaired or unpacked, and those stop too.
//
// It is the SAME delete the per-row ✕ calls (`value=all` is the
// daemon's own wildcard, already honoured by that arm), which is what
// makes the promise in the confirm true rather than aspirational: no
// del_files, so nothing on disk is touched, and every trash-aware
// nicety of that path - the deferred removal, the kept-files notice -
// is inherited rather than reimplemented beside it.
//
// The daemon picks the rows, not this list. Posting the ids the page
// happens to be holding would silently spare anything queued between
// paint and click (a watchlist grab, an *arr push, a drop) and leave
// the user reading "cleared" over a queue with rows still in it.
async function clearQueue(btn){
  const slots=(lastQ&&lastQ.slots)||[];
  if(!qCount(lastQ)) return;
  // Live rows ride every page (`pin_live`), so this reads true off a
  // paged queue exactly as it did off a whole one.
  const busyRow=slots.some(s=>s.status==='Downloading'||isTail(s));
  // TODO 309(b) [copy]: same exception as pauseCostOf() everywhere else
  // on this page - a set that unpacks as it arrives has nothing on disk
  // for a re-add to pick up.
  const qpc=pauseCostOf(null);
  // GH #86: the same split as stopJob, for the same reason. `confirm.qclear`
  // said "the queue's copy goes with the row" and "this cannot be undone",
  // and both sentences are now false: the daemon holds every removed
  // row's .nzb for a grace window and the toast carries an Undo that puts
  // the whole sweep back at once. So the plain arm acts, and the refetch
  // arm - where the GB really are gone whatever the row does - still
  // asks, with the figure that is the point of asking. The `active`
  // preamble rides the refetch arm only, because it is the only arm left
  // that puts up a dialog; the fact it carried ("this stops the download
  // in progress") is a thing Undo reverses.
  if(qpc && qpc.kind==='refetch'
     && !confirm((busyRow?t('confirm.qclear.active','This stops the download in progress, and anything still repairing or unpacking.')+'\n\n':'')
      +t('confirm.qclear.refetch','Remove everything from the queue?\n\nNo files are deleted, but one of these downloads unpacks as it arrives, so nothing it has on disk can be picked up again: the {gb} GB it has already fetched would be fetched from the start if you add it back.\n\nNothing is filed to history, and this cannot be undone.',{gb:pauseCostGB(qpc)}))) return;
  await busy(btn, t('busy.clearing','Clearing…'), async()=>{
    // mustOk, not a bare await: a refused clear used to fall through to
    // the toast below and report "Removed 0 from the queue." in the
    // daemon's own green, which is the F-18 failure mode exactly - a
    // green screen describing a write that never happened. Inside a
    // busy(), so the throw lands there and says the daemon's reason.
    const j=mustOk(await api('queue','&name=delete&value=all'));
    // Counted from the daemon's own sweep, and worded without a plural
    // noun so one string covers 0, 1 and 20 in every locale.
    // GH #86: and it carries the way back, which is what let the dialog
    // above narrow to the one arm an undo cannot answer.
    toast(t('toast.qCleared','Removed {n} from the queue.',{n:num(j.removed||0,0)}), false, qUndoAct(j));
    tick();
  });
}
async function forceJob(id){
  const j=await api('queue',`&name=priority&value=${id}&value2=2`);
  // ⏫ promises "starts even while paused", and priority alone does not
  // deliver that: the daemon's scheduler skips any job carrying the
  // per-job paused flag, whatever its priority. A dedupe-held row is
  // added paused, so forcing one moved it to the front of a queue it
  // was still barred from - and the hold's own tooltip told people to
  // do exactly that. Resume is what frees it; the button does both.
  // The API keeps SAB's semantics, where priority is only priority.
  // Both halves have to land before the toast: a resume the daemon
  // refused leaves the job at the front of a queue it is still barred
  // from, which is exactly the state "Downloads next" denies.
  if(!reportRefusal(j)){ tick(); return; }
  if(!reportRefusal(await api('queue',`&name=resume&value=${id}`))){ tick(); return; }
  toast(t('toast.forced','Moved to the front. Downloads next.'));
  tick();
}
async function retryJob(id){
  const j=await api('retry',`&value=${id}`);
  if(j.status) toast(t('toast.retried','Requeued: resuming from what already arrived.'));
  // The daemon's reason when it gives one (front-misc-4): a daemon that
  // could not be reached is not an item that was not found.
  else toast(tErr(j.error)||t('toast.retryfail','Retry failed: item not found.'), true);
  tick();
}
// C: the "File moves" pacing setting - one value, three modes:
// "yield", "full", or an integer MB/s. The select and the number box
// compose it; only the fixed mode shows the box.
function initMovePace(v){
  const sel=document.getElementById('s_move_pace_mode');
  const num=document.getElementById('s_move_pace_mbs');
  if(!sel||!num) return;
  // Same focus guard as loadSettings' put() and its sibling checkboxes,
  // and for the same reason: setCfg calls loadSettings() after every
  // successful write, so a save from ANOTHER control repaints this pair
  // - and a half-made choice here (the mode picked, the MB/s not typed
  // yet) snapped back to whatever the daemon last stored, under the
  // cursor. Both controls compose ONE value, so either one focused
  // means the user is mid-choice and neither may be rewritten.
  const a=document.activeElement;
  if(a===sel||a===num) return;
  if(v==='yield'||v==='full'){ sel.value=v; num.style.display='none'; }
  else { sel.value='fixed'; num.value=parseInt(v,10)||50; num.style.display=''; }
}
async function movePaceChanged(){
  const sel=document.getElementById('s_move_pace_mode');
  const num=document.getElementById('s_move_pace_mbs');
  if(sel.value==='fixed'){
    num.style.display='';
    if(!num.value) { num.value=50; }
    await setCfg('move_pace', String(parseInt(num.value,10)||50));
  } else {
    num.style.display='none';
    await setCfg('move_pace', sel.value);
  }
}
// Files-only retry for a completed job whose move to the completed
// folder failed (the drawer's "Not moved" row). Nothing is downloaded.
async function retryMove(id){
  const j=await api('retry_move',`&value=${encodeURIComponent(id)}`);
  if(j.status) toast(t('toast.moveretry','Moving the files again…'));
  else toast(tErr(j.error)||t('toast.moveretryfail','The move could not start: the files may already be moving.'), true);
  tick();
}
// M24: passworded archive - send the password, daemon unpacks the
// verified volumes in the background (badge clears on the next poll).
async function unlockJob(id, name){
  // `password:true` so it is not shoulder-read and not offered to a
  // browser's autofill - the field this replaces was a plain prompt().
  // `name` comes from the automatic ask (B187), which is the one caller
  // not standing on the job's own row.
  const pw=await askText({text:name?t('prompt.password.job','Archive password for {name}:',{name}):t('prompt.password','Archive password:'), password:true});
  if(!pw) return;
  // The password travels in a POST body, never on the request line: a
  // query string lands in reverse-proxy logs, browser history and any
  // Referer that follows - the SECRET_CFG reasoning, for archives.
  const j=await apiPost('set_password',{value:id, password:pw});
  if(j.status) toast(j.unpacking?t('toast.unpacking','Unpacking with the password…'):t('toast.pwsaved','Password saved.'));
  else toast(tErr(j.error)||t('toast.pwfail','Failed to set password.'), true);
  if(j.status&&j.unpacking) watchUnlock(id);
  tick();
}
// The unlock runs async and used to end in SILENCE either way: a wrong
// password's last word was the optimistic "Unpacking…" toast, and a
// right one just quietly dropped the 🔑 minutes later - the tester who
// hit it went to the folder to find out which had happened. Poll the
// job until the daemon has an answer and SAY it. The failure test is
// the exact fail_message the daemon writes; password_required flipping
// false is the success signal (set before the record is saved).
async function watchUnlock(id){
  for(let i=0;i<90;i++){
    await new Promise(r=>setTimeout(r,2000));
    const h=await api('history','&start=0&limit=200').catch(()=>null);
    const s=((h||{}).history||{}).slots?.find(x=>x.nzo_id===id);
    if(!s) return;                       // row deleted - nothing to report
    if(s.fail_message==='password did not unlock the archive'){
      toast(t('toast.pwwrong','That password did not open the archive - the downloaded files are untouched, try another.'), true);
      return;
    }
    // diag::UNLOCK_LAYER_LEFT: the password worked on the outer layer
    // and the archive it exposed is locked too. Not "wrong".
    if(s.fail_message==='the password opened the archive, but another archive inside it needs a password'){
      toast(t('toast.pwlayer','That password opened the archive, but another locked archive was inside it - enter the password for that one.'), true);
      return;
    }
    // The password opened it and the payload was then REFUSED (an
    // executable in a media release, exerefuse): the row is Failed with
    // the refusal's sentence, and "the password worked" is not the news.
    if(!s.password_required&&s.status==='Failed'){
      toast(t('toast.failed','Failed: {name} - {err}',{name:s.name, err:firstClause(s.fail_message)||t('err.unknown','unknown error')}), true);
      tick();
      return;
    }
    if(!s.password_required){
      toast(t('toast.pwunlocked','Unpacked - the password worked.'));
      tick();
      return;
    }
  }
}
// One line per file still sitting in the watch folder.
//
// The daemon distinguishes six states here and the strip used to print
// one sentence for all of them: "couldn't be read". FOUR of the six are
// successes - the release is queued, or downloaded weeks ago, and only
// the file on disk is unfinished business - so the warning was wrong,
// the truncated 90-character reason was cut mid-sentence, and the same
// Delete button was offered whether it removed a redundant copy or the
// only copy of an incomplete download.
function watchFailRow(f){
  const kind=f.kind||'rejected', name=esc(f.name);
  // data-n is the daemon's opaque row id, not the file name: two watch
  // folders can each hold a rejected file of the SAME name, and the
  // name then picks whichever the daemon's map happened to iterate
  // first. Falls back to the name for a daemon too old to send an id.
  const del=`<button class="ghost mini" title="${escA(t('queue.wf.del.title','Delete this file from the watch folder'))}" data-n="${escA(f.id||f.name)}" data-snd="remove" onclick="delWatchFailed(this.dataset.n)">✕ ${esc(t('queue.wf.del','delete'))}</button>`;
  // `ingested` is the daemon's own answer to "is the release in hand?",
  // which is exactly the question that decides the icon AND whether
  // deleting the file is safe.
  const info=f.ingested;
  let msg, btn=del;
  switch(kind){
    case 'queued':
      msg=t('queue.wf.queued','<b>{name}</b> is already in the queue, so it was not added a second time. Your file is untouched.',{name});
      btn=`<button class="ghost mini" onclick="openQueueRow(${jsArg(f.nzo_id||'')})">${esc(t('queue.wf.show','show it'))}</button> `+del;
      break;
    case 'done':
      msg=t('queue.wf.done','<b>{name}</b> has already been downloaded, so it was not fetched again. To download it once more, remove its History entry first.',{name});
      btn=f.nzo_id
        ? `<button class="ghost mini" onclick="delHist(${jsArg(f.nzo_id)})">${esc(t('queue.wf.forget','remove the History entry'))}</button> `+del
        : del;
      break;
    case 'unsaved':
      msg=t('queue.wf.unsaved','<b>{name}</b> is downloading, but the queue could not be written to disk - your file was kept as the only copy to recover from.',{name});
      btn=`<button class="ghost mini" onclick="saveQueueNow(this)">${esc(t('queue.wf.savenow','save the queue now'))}</button>`;
      break;
    case 'kept':
      msg=t('queue.wf.kept','<b>{name}</b> is downloading. Its file could not be removed from the watch folder, so it stays listed here until you delete it.',{name});
      break;
    case 'truncated':
      msg=t('queue.wf.trunc','<b>{name}</b> is incomplete - it has no closing tag and has stopped growing, so nothing was queued from it. Save it again to retry.',{name});
      break;
    default:
      msg=t('queue.wf','<b>{name}</b> in the watch folder couldn’t be read',{name});
  }
  // The raw reason rides along ONLY where it adds something the sentence
  // above does not already say - and in full, never sliced mid-word. For
  // `kept` that is the OS error alone: the daemon's string opens with the
  // very sentence printed above it, so the whole thing read twice.
  const extra=kind==='kept' ? String(f.error||'').split(': ').slice(1).join(': ') : f.error;
  const raw=(kind==='kept'||kind==='rejected')&&extra
    ? ` <span class="dim">${esc(extra)}</span>` : '';
  // U8: a real failure joins the hold-banner family - warn colour, not
  // the dim footnote it was. The four success shapes stay dim: they are
  // housekeeping notes, and painting them amber would teach the eye to
  // ignore this strip exactly when it matters.
  return `<div class="${info?'dim':'warn'}" style="margin:2px 0">${info?'ℹ':'⚠'} ${msg}${raw} ${btn}</div>`;
}
// One "the record went, the files did not" notice. The PATH is the point
// of the row: the user asked to delete a download, the list stopped
// showing it, and the folder is still sitting there - so the one thing
// this has to hand back is where to find it. <bdi> because a path is not
// the paragraph's direction (RTL locales).
//
// Dismiss, and - when the daemon still has the NZB - "download it again".
//
// That second button is the whole point of the row now. The refused
// delete is usually followed by the user wanting the release once more
// (they deleted it to re-download it, or to reclaim the space and try
// again), and the loop for that was: read this notice, leave, find the
// release, add it by hand, then get past a duplicate hold. It closes
// here instead, on the notice that named the release in the first place.
//
// There is still no "delete it anyway" button, on purpose: that is the
// permanent delete the daemon deliberately stopped making on the user's
// behalf, and offering it as the obvious way to clear a warning would
// walk it straight back in. The reason text says what to change if
// permanent deletes are what they want.
function deleteKeptRow(f){
  // "look in", not "they are still in": a REFUSED Trash is one atomic
  // call and moved nothing, but a permanent delete that hit an error can
  // have taken some of the folder before it stopped. The folder is the
  // answer either way, and promising every file is still in it is a
  // promise this cannot keep.
  // `pending` (F15): the Trash call TIMED OUT, and the move it started can
  // still finish after the daemon stopped waiting. "Could not be removed"
  // told a user on a slow volume the files were staying, and then they
  // were gone - so this one says where they may have gone as well.
  const msg=f.pending
    ? t('hist.kept.pending','<b>{name}</b> was deleted from the list, but the Trash did not answer in time. Its files may still be on their way to the Trash - look there and in <bdi>{path}</bdi>.',
      {name:esc(f.name), path:esc(f.path)})
    : t('hist.kept','<b>{name}</b> was deleted from the list, but its files could not be removed - look in <bdi>{path}</bdi>.',
      {name:esc(f.name), path:esc(f.path)});
  // The daemon's sentence, in full and unsliced - it names the reason the
  // Trash gave and the setting that changes it, neither of which the line
  // above says.
  const why=f.why?` <span class="dim">${esc(f.why)}</span>`:'';
  const btn=`<button class="ghost mini" title="${escA(t('hist.kept.dismiss.title','Stop showing this note. The files are not touched either way'))}" data-p="${escA(f.path)}" onclick="dismissDeleteKept(this.dataset.p)">✕ ${esc(t('hist.kept.dismiss','dismiss'))}</button>`;
  // Only when the daemon kept a copy of the NZB. Offered first, because
  // it is the thing the user is most likely to want next - and it is
  // additive (it adds a download), where dismiss ends the row.
  const again=f.retry?`<button class="ghost mini" title="${escA(t('hist.kept.again.title','Add this release to the queue again, from the copy of the NZB kept when the delete could not remove the files. Nothing already on disk is touched.'))}" data-p="${escA(f.path)}" onclick="retryDeleteKept(this,this.dataset.p)">${svgIc('dl')} ${esc(t('hist.kept.again','download it again'))}</button> `:'';
  return `<div class="u-m-2px-0">⚠ ${msg}${why} ${again}${btn}</div>`;
}
// The note itself. Two sentences at most, and the second one only when
// it is true: some rows could NOT be re-checked, and saying "your
// history was updated" without saying that would imply a completeness
// this pass cannot deliver. A download whose files are gone has nothing
// left to read, so its label stays exactly as it was written - which is
// the honest answer, and worth one clause to say out loud.
function histUpgradedRow(h){
  const n=h.corrected||0, k=h.kept||0;
  // tn(), not a hand-rolled ternary: the count decides the sentence, and
  // an English one/many split picks the wrong catalogue form in every
  // language with more than two (see the hist.vh.bad note above).
  const main=t('hist.upg.lead','The history display was updated.')+' '
    +tn('hist.upg', n,
      '{n} download now shows the quality read from the file itself.',
      '{n} downloads now show the quality read from the file itself.');
  const kept=!k ? '' : ' '+tn('hist.upg.kept', k,
    '{n} download whose files are no longer on disk keeps the label it was saved with.',
    '{n} downloads whose files are no longer on disk keep the labels they were saved with.');
  const btn=`<button class="ghost mini" title="${escA(t('hist.upg.dismiss.title','Stop showing this note. Nothing in your history changes either way'))}" onclick="dismissHistUpgraded()">✕ ${esc(t('hist.upg.dismiss','dismiss'))}</button>`;
  return `<div class="u-m-2px-0">${esc(main)}${esc(kept)} ${btn}</div>`;
}
// A refused dismissal is worth a word: tick() draws the notice straight
// back, and a ✕ that visibly does nothing reads as a broken button.
async function dismissHistUpgraded(){
  reportRefusal(await api('hist_upgraded_dismiss',''));
  tick();
}
async function dismissDeleteKept(path){
  reportRefusal(await api('delete_kept_dismiss','&value='+encodeURIComponent(path)));
  tick();
}
// The notice's own re-add. The daemon holds the NZB and the release
// name; the page sends the path, which is the notice's identity.
async function retryDeleteKept(btn,path){
  await busy(btn, t('busy.adding','Adding…'), async()=>{
    const j=await api('delete_kept_retry','&value='+encodeURIComponent(path));
    if(j && j.status) toast(t('toast.keptRetried','{name} is back in the queue.',{name:j.name||''}));
    else toast(tErr(j&&j.error)||t('toast.keptRetryFail','It could not be added again - find the release and add it as usual.'), true);
    tick();
  });
}
// Re-attempt the queue write for the `unsaved` state above.
async function saveQueueNow(btn){
  await busy(btn, t('busy.saving','Saving…'), async()=>{
    const j=await api('queue_save');
    if(j && j.status) toast(t('toast.queueSaved','Queue written to disk.'));
    else toast(tErr(j&&j.error)||t('toast.queueSaveFail','It still could not be written.'), true);
    tick();
  });
}
// Open a QUEUE row's drawer by id - the history twin of openHistDrawer.
// Sets the state and re-renders rather than synthesising a click: the
// click handler toggles, so a row that was already open would shut.
function openQueueRow(id){
  if(!id) return false;
  setView('dash');
  openDrawer=id;
  renderQueue();
  const tr=document.querySelector(`#queue tbody tr.qrow[data-id="${CSS.escape(id)}"]`);
  if(!tr) return false;
  tr.scrollIntoView({block:'center',behavior:MOTION_OFF?'auto':'smooth'});
  return true;
}
// The verdict chip on a downloading row: open that row and land on the
// evidence, not merely at the top of a drawer whose first screen is the
// per-file progress list. A frame of slack: openQueueRow has just
// re-rendered the tbody, and the panel is in the markup it wrote.
function openWhySlow(id){
  JF_FOLD.why.add(id);
  if(!openQueueRow(id)) return;
  requestAnimationFrame(()=>{
    const b=document.getElementById('whyslowBlk');
    if(b) b.scrollIntoView({block:'center',behavior:MOTION_OFF?'auto':'smooth'});
  });
}
// The same contract for the benched-job chip on a QUEUED row: open the
// row and land on the daemon's own sentence, rather than at the top of
// a drawer whose first screen is the file list. Deliberately a twin of
// the function above rather than a shared helper taking a block id -
// the two silence rules are different (whyslow stands down on layers
// `line` and `unknown`, this one stands down on the active row) and
// folding them together would put both rules in one place where a
// change meant for one silently reaches the other.
function openDefer(id){
  if(!openQueueRow(id)) return;
  requestAnimationFrame(()=>{
    const b=document.getElementById('deferBlk');
    if(b) b.scrollIntoView({block:'center',behavior:MOTION_OFF?'auto':'smooth'});
  });
}
// `ref` is the row's opaque id (the daemon matches it against the full
// tracked path); on an older daemon it is still the file name.
async function delWatchFailed(ref){
  const j=await api('watch_failed_delete','&value='+encodeURIComponent(ref));
  if(j && j.status===false) toast(tErr(j.error)||t('toast.wfDelFail',"couldn't delete it"));
  else { toast(t('toast.wfDeleted','Deleted from the watch folder.')); tick(); }
}
// "Create report" (Gary, 19 Aug): everything about ONE download as
// shareable text - its facts, its providers, the NZB's shape and its own
// log lines, without handing over the daemon's whole log. Assembled by
// the daemon (report.rs), which is the only place that can slice a
// job's own span out of the log ring.
//
// Straight to the clipboard: the point is pasting it somewhere. The
// fallback matters more than usual here - plain-HTTP origins and
// embedded webviews refuse clipboard writes, and this is exactly the
// user who is already having a bad time - so a refusal opens the text
// selected instead of failing.
// Text the user needs and the clipboard would not take. Selectable, and
// selected on open, so "copy it by hand" is one keystroke rather than a
// drag across a scroller.
function showTextBox(title, text, note){
  document.getElementById('textbox')?.remove();
  const box=document.createElement('div');
  box.id='textbox'; box.setAttribute('role','dialog'); box.setAttribute('aria-label',title);
  const pre=document.createElement('pre'); pre.textContent=text;
  const head=document.createElement('div');
  head.innerHTML=`<strong>${esc(title)}</strong><div class="dim">${esc(note||'')}</div>`;
  const close=document.createElement('button');
  close.className='ghost'; close.type='button';
  close.textContent=t('rep.close','Close');
  close.onclick=()=>box.remove();
  box.append(head, pre, close);
  document.body.appendChild(box);
  getSelection()?.selectAllChildren(pre);
  close.focus();
}

async function jobReport(id){
  const j = await api('report',`&value=${encodeURIComponent(id)}`);
  if(!j||!j.status||!j.report){ toast(t('rep.none','That download is no longer in the queue or history.'), true); return; }
  try{
    await navigator.clipboard.writeText(j.report);
    toast(t('rep.copied','Report copied. Paste it into your bug report.'));
  }catch{
    showTextBox(t('rep.title','Download report'), j.report,
      t('rep.manual','Could not reach the clipboard - select the text and copy it by hand.'));
  }
}

// No busy() around these two, so a throw would land in the onclick's
// dropped promise: test the answer and report it here instead. tick()
// runs either way - it is what puts a row the daemon kept back on the
// list, rather than leaving it deleted on screen only.
//
// Every refusal this arm can produce now carries the daemon's own
// sentence, including the plain per-id miss (a second tab, or a job
// that finished between paint and click), so reportRefusal has
// something to print and the `err.rejected` fallback is the backstop it
// was meant to be rather than the usual answer. `bbc5b0f84` said this
// sentence HERE, on the page, in these two functions only - which left
// the bulk pair two controls away with no way to reach it and a green
// false "cleared" over the same refusal. It moved into the daemon with
// the fix for that; do not put a copy back on this side.
async function delHist(id){
  const j=await api('history',`&name=delete&value=${id}`);
  if(!reportRefusal(j)){ tick(); return; }
  // GH #86: this ✕ has no confirm in front of it and never did. What it
  // gains is the way back, on the sentence that says what it did - and
  // that is also what let the three bulk dialogs below go, because they
  // are all the same delete and all carry the same token.
  toast(t('toast.histRemoved','History entry removed.'), false, hUndoAct(j));
  tick();
}
// One click to tidy the list once a batch has finished. Deliberately
// NOT "clear history": what failed is what you retry from, and a
// password-locked row carries the only 🔑 that unpacks its download, so
// both stay and the button is only ever a housekeeping action. No
// del_files either - same as the per-row ✕, so the download itself
// stays in its own folder. NOT "no files are deleted", which is what
// this said and what the retired dialog promised: a job whose move
// never settled has early-published copies at the DESTINATION, and
// `early_take` takes those back on a plain delete too (audit section 5).
// That is also the one case the daemon refuses an undo token for.
//
// The daemon picks the records (value=completed), not this list: history
// is served unpaginated today, but a UI that posted the ids it happens
// to be holding would quietly clear only the visible page the day that
// changes - and would race any job finishing between paint and click.
// ...but the daemon must be told which list. Both header sweeps are
// offered ON a searched list - their confirmations SAID "out of this
// list" until GH #86 retired them, and the narrowing is why that
// mattered - and until 1 Sep 2026 they sent no filter at all: 39 failures
// the user had narrowed away with "Alpha" went with the one row on
// screen, silently, and the toast reported all 40 (bug sweep F26).
// `search=` is the daemon's own SAB narrowing on the class sweeps
// (plan_history_delete + sab_search_matches, landed 31 Aug 2026), so
// the fix is to send the search box.
//
// It matches the job NAME only, where the list's `hist_search=` also
// matches category / identity_name / filed_base - so a row visible on
// one of those three can survive its own sweep. That direction is the
// deliberate one: the sweep can only ever take rows the user can see,
// and an under-clear is visible (the row stays, the toast prints the
// daemon's real count) where an over-delete was not.
function histClearSearch(){ return histSearch?'&search='+encodeURIComponent(histSearch):''; }
async function clearHistDone(btn){
  // GH #86: THE CONFIRM IS GONE, because the daemon now keeps what this
  // throws away. `confirm.histclear` asked the user to read a paragraph
  // to avoid something one click reverses - and, worse, its paragraph
  // was not quite true: it promised "no files are deleted" while the
  // early-published destination copies of an unsettled move went with
  // the record. The sentence is not missed, because the toast now
  // carries an Undo instead of a claim, and a row whose early copies
  // really are about to go gets no token at all rather than a promise.
  await busy(btn, t('busy.clearing','Clearing…'), async()=>{
    // mustOk for the reason clearQueue above carries: a refusal used to
    // reach the count toast and say "Cleared 0 from the list." over a
    // list nothing was cleared from.
    const j=mustOk(await api('history','&name=delete&value=completed'+histClearSearch()));
    // Counted, not just acknowledged: "Cleared." over a list that still
    // has rows in it (the failures, which is the whole point) reads as a
    // button that did not work. Worded without a plural noun so one
    // string covers 0, 1 and 20 in every locale.
    toast(t('toast.histCleared','Cleared {n} from the list.',{n:num(j.removed||0,0)}), false, hUndoAct(j));
    tick();
  });
}
// clearHistDone's sibling for the Failed bucket. Same shape and the same
// two things it must never do: no del_files (the per-row ✕ is what
// deletes files, and this stays a list-housekeeping action), and no
// posted id list (the daemon picks the records itself, off value=failed,
// so a job that finishes between paint and click is never raced). A
// password-locked failure carries the only 🔑 that unpacks it once the
// user supplies one, so it stays exactly as a locked Completed row does.
// And the same search scoping, for the same reason - see
// histClearSearch above.
async function clearHistFailed(btn){
  // The confirm is gone here too, and for the same reason - see
  // clearHistDone. The failed bucket is the one where the undo earns
  // most: a failed row carries the retry door, and the spooled .nzb the
  // daemon now holds for ten minutes is exactly what that door reads.
  await busy(btn, t('busy.clearing','Clearing…'), async()=>{
    const j=mustOk(await api('history','&name=delete&value=failed'+histClearSearch()));
    toast(t('toast.histCleared','Cleared {n} from the list.',{n:num(j.removed||0,0)}), false, hUndoAct(j));
    tick();
  });
}
async function delHistFiles(id){
  if(!confirm(t('confirm.delfiles','Remove this entry AND delete its downloaded files from disk?\nThis cannot be undone.'))) return;
  const j=await api('history',`&name=delete&value=${id}&del_files=1`);
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.delfiles','Removed: files deleted.'));
  tick();
}

// ---- §129 2f: multi-select + bulk operations ---------------------------
// A Set of ids is the one source of truth and every row paints its state
// FROM it, so selection survives every setHtml tbody re-render by
// construction. 'q' = queue, 'h' = history throughout.
//
// Neither list has checkboxes. A checkbox on every row was a column of
// furniture for an action most visits never take, so both select the way
// a file manager does: Ctrl/⌘-click toggles a row, Shift-click extends
// from the last one, a long press starts it on touch, and each heading's
// Select button turns it on for anyone who finds none of those. While
// anything is selected (or Select is on) the list is in select mode: a
// plain click toggles instead of opening the row, and the lead cell shows
// a round check in place of what it normally holds (the queue's Pause,
// history's status dot), so which rows are picked is never a guess.
// Escape, Clear selection or Select again leaves it; x toggles the
// focused row from the keyboard.
const qSel=new Set(), hSel=new Set();
const selAnchor={q:null,h:null};        // last-toggled id, for shift ranges
const selMode={q:false,h:false};        // Select pressed with nothing picked yet
const SEL={
  q:{card:'queueCard', tb:'#queue tbody', row:'tr.qrow', btn:'qSelBtn', all:'qSelAll'},
  h:{card:'histCard',  tb:'#hist tbody',  row:'tr.item', btn:'hSelBtn', all:'hSelAll'},
};
function selIds(list){ return list==='q'?qSel:hSel; }
function selRows(list){ return [...document.querySelectorAll(SEL[list].tb+' '+SEL[list].row)]; }
function selActive(list){ return selMode[list]||selIds(list).size>0; }
function selCount(n){ return tn('sel.n',n,'{n} selected','{n} selected'); }
function selAnnounce(list){
  const n=selIds(list).size;
  announce(n?selCount(n):t('sel.none','Selection cleared.'));
}
// The bar's two selects re-fill on every show (skipped while focused,
// so an open dropdown is never rebuilt under the pointer): that keeps
// them in the current locale, and the category list fresh.
let selCats=null;
function qselFillSelects(){
  const pr=document.getElementById('qselPrio');
  if(pr&&document.activeElement!==pr){
    pr.innerHTML=`<option value="" selected disabled>${esc(t('sel.prio','Priority…'))}</option>`
      +[[2,t('prio.force','Force')],[1,t('prio.high','High')],[0,t('prio.normal','Normal')],[-1,t('prio.low','Low')]]
        .map(([v,l])=>`<option value="${v}">${esc(l)}</option>`).join('');
  }
  const cs=document.getElementById('qselCat');
  if(cs&&document.activeElement!==cs){
    cs.innerHTML=`<option value="" selected disabled>${esc(t('sel.cat','Category…'))}</option>`
      +`<option value="//none">${esc(t('drawer.nocat','none'))}</option>`
      +(selCats||[]).map(c=>`<option value="${escA(c)}">${esc(c)}</option>`).join('');
    if(selCats===null){
      selCats=[];
      api('get_cats').then(j=>{ selCats=(j.categories||[]).filter(c=>c!=='*'); qselFillSelects(); })
        .catch(()=>{ selCats=null; });
    }
  }
}
function updateSelBar(list){
  const sel=selIds(list), n=sel.size;
  const bar=document.getElementById(list==='q'?'qselbar':'hselbar');
  if(bar) bar.classList.toggle('on', n>0);
  const c=document.getElementById(list==='q'?'qselcount':'hselcount');
  if(c) c.textContent=n?selCount(n):'';
  if(list==='q'&&n>0) qselFillSelects();
  selPaint(list);
}
// Repaint from the Set: card mode, row tint, each check, the header's
// select-all (mixed when some), the Select button's pressed state.
function selPaint(list){
  const sel=selIds(list), on=selActive(list), rows=selRows(list);
  const card=document.getElementById(SEL[list].card);
  if(card) card.classList.toggle('selmode', on);
  let n=0;
  for(const tr of rows){
    const picked=sel.has(tr.dataset.id); if(picked) n++;
    tr.classList.toggle('is-sel', picked);
    const c=tr.querySelector('.selcheck'); if(c) c.setAttribute('aria-pressed', picked);
  }
  const h=document.getElementById(SEL[list].all);
  if(h) h.setAttribute('aria-pressed', rows.length&&n===rows.length?'true':n?'mixed':'false');
  const b=document.getElementById(SEL[list].btn);
  if(b) b.setAttribute('aria-pressed', on);
}
// One row: toggle it, or with Shift select everything from the anchor to
// it (in the order on screen - a range is what the eye sees).
function selToggle(e,list,id){
  const s=selIds(list), rows=selRows(list).map(r=>r.dataset.id), i=rows.indexOf(id);
  const a=selAnchor[list]!=null?rows.indexOf(selAnchor[list]):-1;
  if(e&&e.shiftKey&&a>=0&&i>=0){
    const lo=Math.min(a,i), hi=Math.max(a,i);
    for(let k=lo;k<=hi;k++) s.add(rows[k]);
  } else if(s.has(id)) s.delete(id); else s.add(id);
  selAnchor[list]=id;
  updateSelBar(list); selAnnounce(list);
}
function selModeToggle(list){
  if(selActive(list)){ selClear(list); return; }
  selMode[list]=true; updateSelBar(list);
  announce(selCount(0));
}
// Header check: every listed row (the queue is served whole; for history
// that is the rendered window - exactly what the eye can check).
function selAllToggle(list){
  const s=selIds(list), rows=selRows(list).map(r=>r.dataset.id);
  const all=rows.length>0&&rows.every(id=>s.has(id));
  rows.forEach(id=>{ if(all) s.delete(id); else s.add(id); });
  updateSelBar(list); selAnnounce(list);
}
function selClear(list){
  selMode[list]=false;
  selIds(list).clear();
  updateSelBar(list); selAnnounce(list);
}
// The lead cell's check, the same for both lists.
function selCheckHtml(list,id,name){
  const lbl=escA(t('sel.row','Select {name}',{name}));
  return `<button type="button" class="selcheck" aria-pressed="${selIds(list).has(id)}" title="${lbl}" aria-label="${lbl}" onclick="event.stopPropagation();selToggle(event,${jsArg(list)},${jsArg(id)})"></button>`;
}
// Pointer and keyboard, wired once per list on its tbody, in the CAPTURE
// phase so they run before the rows' own handlers (the queue's drawer
// toggle in drawer.js, history's inline onclick/ondblclick/onkeydown) and
// can keep them from firing when the gesture was a selection.
let selLongPressAt=-1e9;        // the click a long press ends in is not a click
function selWire(list){
  const tb=document.querySelector(SEL[list].tb); if(!tb) return;
  const ctrl=t=>t.closest('button,select,input,a,label');
  const rowOf=t=>t.closest(SEL[list].row);
  tb.addEventListener('click', e=>{
    if(ctrl(e.target)) return;
    const tr=rowOf(e.target); if(!tr) return;
    if(performance.now()-selLongPressAt<700){ e.stopPropagation(); return; }
    if(selActive(list)||e.ctrlKey||e.metaKey||e.shiftKey){
      e.stopPropagation(); selToggle(e,list,tr.dataset.id);
    }
  }, true);
  // History opens a row's file on double-click: never while selecting,
  // where two quick clicks are two toggles.
  tb.addEventListener('dblclick', e=>{ if(selActive(list)) e.stopPropagation(); }, true);
  tb.addEventListener('keydown', e=>{
    if((e.key!=='Enter'&&e.key!==' ')||!selActive(list)) return;
    const tr=rowOf(e.target); if(!tr||e.target!==tr) return;
    e.preventDefault(); e.stopPropagation(); selToggle(e,list,tr.dataset.id);
  }, true);
  // Shift-click: keep the browser from painting a text selection across
  // the rows in between.
  tb.addEventListener('pointerdown', e=>{
    if(e.shiftKey&&e.pointerType==='mouse'&&rowOf(e.target)&&!ctrl(e.target)) e.preventDefault();
  }, true);
  // Touch has no modifier keys: a long press selects the row and turns
  // select mode on, the convention every phone gallery uses. It also
  // swallows the contextmenu the same press raises on Android, which
  // would otherwise open the row menu over the selection.
  let lp=null;
  const lpCancel=()=>{ if(lp){ clearTimeout(lp.timer); lp=null; } };
  tb.addEventListener('pointerdown', e=>{
    if(e.pointerType!=='touch'||ctrl(e.target)) return;
    const tr=rowOf(e.target); if(!tr) return;
    lpCancel();
    lp={x:e.clientX, y:e.clientY, timer:setTimeout(()=>{
      lp=null; selLongPressAt=performance.now();
      if(!selIds(list).has(tr.dataset.id)) selToggle(null,list,tr.dataset.id);
      if(navigator.vibrate) try{ navigator.vibrate(10); }catch(_){}
    },500)};
  });
  tb.addEventListener('pointermove', e=>{
    if(lp&&Math.hypot(e.clientX-lp.x,e.clientY-lp.y)>10) lpCancel();
  });
  tb.addEventListener('pointerup', lpCancel);
  tb.addEventListener('pointercancel', lpCancel);
  tb.addEventListener('contextmenu', e=>{
    if(performance.now()-selLongPressAt<1000){ e.preventDefault(); e.stopPropagation(); }
  }, true);
}
selWire('q'); selWire('h');
addEventListener('keydown', e=>{
  if(e.key!=='Escape'||document.getElementById('ctxmenu')) return;
  const el=e.target;
  if(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  for(const l of ['q','h']) if(selActive(l)) selClear(l);
});
// Bulk pause/resume: ONE call - the daemon's queue arms already honour
// SAB's comma-separated value= convention.
async function qBulk(op){
  // renderQueue stops repainting while anything in this bar has focus,
  // and pause/resume KEEP the selection - so the bar stays up with the
  // pressed button still focused and the live queue froze for good.
  // (The other bulk actions release by accident: they clear the
  // selection, which hides the bar and so drops its focus.) Same
  // release qBulkPrio/qBulkCat do on their selects; keyed on the bar
  // rather than on the button so it holds however the op was fired.
  const f=document.querySelector('#qselbar :focus'); if(f) f.blur();
  const ids=[...qSel]; if(!ids.length) return;
  // TODO 309(b): one of the selected rows may be the one on the wire -
  // note the cost, non-blocking, then pause regardless.
  if(op==='pause') notePauseCost(ids);
  // The id list rides a JSON POST body (the m_config door): 250 ids is
  // ~7 KB, and one Show more page past that 414s on the request line.
  const j=await apiPost('queue',{name:op, value:ids.join(',')});
  if(!j.status) toast(tErr(j.error)||t('toast.nochange','Nothing to change. The item may have just finished.'), true);
  else toast(op==='pause'?tn('sel.paused',ids.length,'{n} download paused.','{n} downloads paused.')
                         :tn('sel.resumed',ids.length,'{n} download resumed.','{n} downloads resumed.'));
  tick();
}
async function qBulkPrio(sel){
  const v=sel.value; sel.value='';
  if(v==='') return;
  sel.blur();                       // release the :focus render guard
  const ids=[...qSel]; if(!ids.length) return;
  // Same POST-body id list as qBulk: the selection can outgrow the line.
  const j=await apiPost('queue',{name:'priority', value:ids.join(','), value2:String(v)});
  if(j.status) toast(t('toast.prio','Priority updated.'));
  else toast(tErr(j.error)||t('toast.nochange','Nothing to change. The item may have just finished.'), true);
  tick();
}
// Category has no comma-separated arm (mode=change_cat is single-id),
// so it loops the same per-row op the drawer uses - same path, same
// protections - and counts what it managed.
async function qBulkCat(sel){
  const v=sel.value; sel.value='';
  if(v==='') return;
  sel.blur();
  const cat=v==='//none'?'':v;
  const ids=[...qSel]; if(!ids.length) return;
  let ok=0, fail=0;
  for(const id of ids){
    try{ const j=await api('change_cat',`&value=${encodeURIComponent(id)}&value2=${encodeURIComponent(cat)}`);
      if(j.status) ok++; else fail++;
    }catch(_){ fail++; }
  }
  toast(tn('sel.cated',ok,'Category changed on {n} download.','Category changed on {n} downloads.')
    +(fail?' · '+tn('sel.fail',fail,'{n} failed','{n} failed'):''), fail>0&&!ok);
  tick();
}
// Bulk removes go through the SAME daemon delete arms as the per-row ✕
// (no del_files) - so the trash setting, the deferred removal and the
// kept-files notice are all inherited, never reimplemented (UI truth
// audit bundle A: a delete path that skips them is a correctness bug).
async function qBulkDelete(){
  const ids=[...qSel]; if(!ids.length) return;
  // GH #86: the third of the three, on the same rule as stopJob and
  // clearQueue. `confirm.sel.qdel` ended "this cannot be undone" and that
  // is no longer true, so the plain selection just acts and offers the
  // way back. A selection HOLDING a row that unpacks as it arrives still
  // asks, because that row's fetched GB do not come back with it -
  // `pauseCostOf` answers the worst row in the set, which is the right
  // question for a bulk control. Its own key rather than a reworded
  // `confirm.sel.qdel`: that string and its 27 translations still serve
  // the plural the count-free wording could not.
  const bpc=pauseCostOf(ids);
  if(bpc && bpc.kind==='refetch'
     && !confirm(t('confirm.sel.qdel.refetch','Remove the selected downloads from the queue?\n\nNo files are deleted, but one of them unpacks as it arrives, so nothing it has on disk can be picked up again: the {gb} GB it has already fetched would be fetched from the start.',{gb:pauseCostGB(bpc)}))) return;
  // Same POST-body id list as qBulk: the selection can outgrow the line.
  const j=await apiPost('queue',{name:'delete', value:ids.join(',')});
  // `reportRefusal`, not `j.status===false && j.error`. That guard was
  // only ever as good as the daemon's manners: this arm sent no `error`
  // on a plain miss, so the guard read false and the handler ran on into
  // the SUCCESS branch below - a GREEN "Removed 0 from the queue." over
  // a write that was refused. The daemon carries a sentence now, and
  // this side no longer depends on it having one: `apiErr` falls back to
  // `err.rejected`, so the worst case is a thin red toast rather than a
  // confident green one.
  //
  // And the selection SURVIVES a refusal, which is why the clear moved
  // below the guard. It buys the most on hBulkDelete, whose arm refuses
  // a whole batch when one row is mid-move and leaves every one of them
  // on screen: wiping the ticks there makes the user re-tick all of them
  // to try again. Here it is the same rule rather than a live case - the
  // queue arm's only refusal is a batch that matched nothing, and the
  // render tick() fires prunes those ids out of qSel anyway - but a
  // handler that clears a selection on a write it was told no to is the
  // wrong shape whether or not today's daemon can hit it.
  if(!reportRefusal(j)){ tick(); return; }
  // GH #86: with the way back on it. The selection is cleared either
  // way - an Undo restores the ROWS, and re-ticking them is not part of
  // what the user asked to take back.
  toast(t('toast.qCleared','Removed {n} from the queue.',{n:num(j.removed||0,0)}), false, qUndoAct(j));
  qSel.clear(); updateSelBar('q');
  tick();
}
// GH #86, second half: "If cancelling, I'd like to be able to delete the
// files (it seems it defaults to keep)."
//
// KEEP IS STILL THE DEFAULT AND NOTHING ABOVE CHANGED. The row's ✕ /
// stop, the bulk ✕ Remove and Clear queue all still post no del_files,
// so every route a user takes by reflex leaves the partial download
// exactly where it was. This is the deliberate second control - its own
// button, its own confirm, the `danger` class - and it is NOT folded
// into the stop confirm: a stop is a thing you can change your mind
// about by re-adding the NZB, and a delete is not, so bundling them
// would make the quick route the destructive one.
//
// Nothing new on the daemon either. `mode=queue&name=delete&del_files=1`
// is an arm that has always been there - it is what *arr's own cancel
// reaches through JSON-RPC GroupFinalDelete - so the custody
// transaction, the reservation, the trash-aware removal, the deferral
// to park() while the pipeline is still writing and the kept-files
// notice are all inherited. A second delete here would have been a
// second copy of every one of those rules.
async function qDelFiles(id){
  if(!confirm(t('confirm.qdelfiles','Remove this download from the queue AND delete what it has already written to disk?\n\nIt stops if it is running, and it is not filed to history. This cannot be undone.'))) return;
  const j=await api('queue',`&name=delete&value=${encodeURIComponent(id)}&del_files=1`);
  if(!reportRefusal(j)){ tick(); return; }
  qFilesToast(j);
  tick();
}
// The bulk twin, on the selection bar beside ✕ Remove - the same
// comma-separated arm the daemon already honours, one call.
async function qBulkDeleteFiles(){
  const ids=[...qSel]; if(!ids.length) return;
  // Count-free wording, like toast.qCleared and the daemon's own refusal
  // sentence: one string covers 1 and 250 in every locale, and this one
  // carries {n} as a fact rather than as a plural the catalogue has to
  // agree with.
  if(!confirm(t('confirm.sel.qdelfiles','Remove the selected downloads from the queue AND delete what they have already written to disk?\n\n{n} selected. Anything running stops, nothing is filed to history, and this cannot be undone.',{n:num(ids.length,0)}))) return;
  // Same POST-body id list as qBulk: a selection outgrows the request line.
  const j=await apiPost('queue',{name:'delete', value:ids.join(','), del_files:'1'});
  if(!reportRefusal(j)){ tick(); return; }
  qFilesToast(j);
  qSel.clear(); updateSelBar('q');
  tick();
}
// What to SAY about the files half - and the reason this is not just
// `toast(t('toast.delfiles'))` the way History's pair still is.
//
// `status: true` only ever described the RECORD. The files can be
// refused (no Trash would take the folder, and the daemon now leaves the
// download alone rather than destroying it), or not attempted yet (a
// running job's directory still has live writers, so the removal is
// deferred to park()). GH #71 is what a green "files deleted" over
// either of those costs: the outcome was final, nothing retried, and the
// user found out hours later. The daemon answers all three now
// (`files` on the queue delete), so this says which one happened.
//
// An OLD daemon behind a new page sends no `files` key at all. That is
// not "deleted": it is unknown, and the honest line is the one that
// claims only what this page can see, which is the record.
function qFilesToast(j){
  const f=j&&j.files;
  if(!f){ toast(t('toast.qRemoved','Removed from the queue.')); return; }
  if(f.kept&&f.kept.length){
    // Red, and carrying the daemon's own sentence - it names the reason
    // and the setting that changes it. The strip above the queue has the
    // folder itself and stays until dismissed; this is the moment.
    toast(t('toast.qdelfiles.kept','Removed from the queue, but the files could not be deleted: {why} The note above the queue has the folder.',{why:f.kept[0]||''}), true);
    return;
  }
  if(f.pending>0){
    toast(t('toast.qdelfiles.pending','Stopping. The files are removed once the download winds down - if that cannot be done, a note appears above the queue.'));
    return;
  }
  toast(t('toast.delfiles','Removed: files deleted.'));
}
async function hBulkDelete(){
  const ids=[...hSel]; if(!ids.length) return;
  // GH #86: no confirm, an Undo instead - clearHistDone above carries
  // the argument, and the `del_files` sibling below keeps its dialog
  // because no undo can answer it.
  // Same POST-body id list as qBulk: two Show more pages outgrow the line.
  const j=await apiPost('history',{name:'delete', value:ids.join(',')});
  // The daemon refuses the WHOLE batch when one row is mid-move, and
  // answers a batch that matched nothing with a sentence of its own -
  // say either rather than a false "cleared". See qBulkDelete for why
  // this is `reportRefusal` and not a test for `j.error`.
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.histCleared','Cleared {n} from the list.',{n:num(j.removed||0,0)}), false, hUndoAct(j));
  hSel.clear(); updateSelBar('h');
  tick();
}
// Remove + delete files: same comma-separated arm with del_files=1 -
// the daemon's own trash-aware removal, per id, nothing reimplemented.
async function hBulkDeleteFiles(){
  const ids=[...hSel]; if(!ids.length) return;
  if(!confirm(tn('confirm.sel.hfiles',ids.length,
      'Remove the selected entry AND delete its downloaded files from disk?\nThis cannot be undone.',
      'Remove {n} selected entries AND delete their downloaded files from disk?\nThis cannot be undone.'))) return;
  // Same POST-body id list as qBulk: two Show more pages outgrow the line.
  const j=await apiPost('history',{name:'delete', value:ids.join(','), del_files:'1'});
  // Same guard as hBulkDelete, and it matters more here: this is the
  // control that promises files off the disk, so a green toast over a
  // refusal tells the user their disk space came back when it did not.
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.delfiles','Removed: files deleted.'));
  hSel.clear(); updateSelBar('h');
  tick();
}
// Retry has no multi-id arm (mode=retry is single-id) - loop it.
async function hBulkRetry(){
  const ids=[...hSel]; if(!ids.length) return;
  let ok=0, fail=0;
  for(const id of ids){
    try{ const j=await api('retry',`&value=${encodeURIComponent(id)}`);
      if(j.status) ok++; else fail++;
    }catch(_){ fail++; }
  }
  toast(tn('sel.retried',ok,'{n} download requeued.','{n} downloads requeued.')
    +(fail?' · '+tn('sel.fail',fail,'{n} failed','{n} failed'):''), fail>0&&!ok);
  hSel.clear(); updateSelBar('h');
  tick();
}

// ---- §129 2f: keyboard shortcuts ---------------------------------------
// j/k walk the queue + history rows as one list; x toggles the focused
// row's checkbox; Space pauses/resumes everything; Delete removes the
// selection (behind the same confirms as the buttons); ? is the sheet.
// None of it fires while typing, while a modal is up, or in Settings.
let kbdFocusId=null;       // row j/k parked on - refocused after a re-render
function shortcutRows(){
  return [...document.querySelectorAll('#queue tbody tr.qrow, #hist tbody tr.item')];
}
// A 1 Hz tbody re-render replaces the row the keyboard was standing on;
// focus falls to <body>. Both render paths call this at the end to put
// it back on the same id - and only then, so a click elsewhere wins.
function restoreKbdFocus(){
  if(kbdFocusId==null||document.activeElement!==document.body) return;
  const r=shortcutRows().find(x=>x.dataset.id===kbdFocusId);
  if(r) r.focus({preventScroll:true});
}
function kbdMove(dir){
  const rows=shortcutRows(); if(!rows.length) return;
  const cur=document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null;
  let i=rows.indexOf(cur);
  i = i<0 ? (dir>0?0:rows.length-1) : Math.min(rows.length-1,Math.max(0,i+dir));
  rows[i].focus(); kbdFocusId=rows[i].dataset.id;
}
function kbdToggleSel(){
  const cur=document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null;
  if(!cur) return;
  const list=cur.classList.contains('qrow')?'q':'h';
  const s=selIds(list), id=cur.dataset.id, on=!s.has(id);
  if(on) s.add(id); else s.delete(id);
  selAnchor[list]=id; kbdFocusId=id;
  updateSelBar(list); selAnnounce(list);
}
function kbdDelete(){
  const cur=document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null;
  const list=cur?(cur.classList.contains('qrow')?'q':'h'):(qSel.size?'q':(hSel.size?'h':null));
  if(list==='q'&&qSel.size) qBulkDelete();
  else if(list==='h'&&hSel.size) hBulkDelete();
}
function shOpenSheet(){
  const b=document.getElementById('shov'); if(!b) return;
  b.classList.add('on');
  modalOpen(document.getElementById('shmodal'));
}
function shClose(){
  const b=document.getElementById('shov');
  if(!b||!b.classList.contains('on')) return;
  b.classList.remove('on');
  modalClose(document.getElementById('shmodal'));
}
// Space pauses the WHOLE queue, so it sits out a short cooloff after
// the page loads and after the window regains focus. The wrapper takes
// focus on launch and a relaunch lands the page under whatever the user
// is typing into: on 10 Sep 2026 one stray Space paused the queue 1.5 s
// after a deploy and it sat held for 13 h. Three seconds is longer than
// a keystroke that was already in flight and shorter than a person
// arriving to press it on purpose; the navigation keys below are
// harmless and stay unguarded. A keyboard pause also says so in a
// toast, because the keystroke itself leaves nothing on screen to
// explain the held queue.
const KBD_COOLOFF_MS=3000;
let kbdQuietUntil=Date.now()+KBD_COOLOFF_MS;
addEventListener('focus', ()=>{ kbdQuietUntil=Date.now()+KBD_COOLOFF_MS; });
addEventListener('keydown', e=>{
  if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey) return;
  const el=e.target;
  // Never inside a field or on a control: Space belongs to the button
  // under focus, letters belong to the text being typed.
  if(el&&(el.isContentEditable||/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName))) return;
  const sh=document.getElementById('shov');
  if(sh&&sh.classList.contains('on')){
    if(e.key==='?'||e.key==='Escape'){ e.preventDefault(); shClose(); }
    return;
  }
  const hd=document.getElementById('helpDrawer');
  // #pvov is the in-page preview player. It was missing from this list
  // until 20 Nov 2026 (sweep front-misc-2): with the video focused,
  // Space reached the switch below, which swallowed the video's own
  // play/pause and paused the whole queue - including the download
  // feeding the preview - while Delete/x/j/k acted on rows hidden
  // behind the player. The list is hand-kept, so a modal added to the
  // page needs its id here too (layoutModeEsc below detects modals
  // structurally instead, and says why).
  if(inSettings
    ||document.querySelector('#fsov.on,#adov.on,#keyov.on,#gbov.on,#cuov.on,#fuov.on,#askov.on,#impov.on,#pvov.on,#stopped.on')
    ||(hd&&hd.classList.contains('open'))
    ||document.getElementById('ctxmenu')) return;
  switch(e.key){
    case '?': e.preventDefault(); shOpenSheet(); break;
    case ' ':
      e.preventDefault();
      if(Date.now()<kbdQuietUntil) break;
      togglePause();
      toast(paused
        ? t('kbd.paused','Paused with the Space key - press Space again, or Resume, to carry on.')
        : t('say.resumed','Downloads resumed.'));
      break;
    case 'j': kbdMove(1); break;
    case 'k': kbdMove(-1); break;
    case 'x': kbdToggleSel(); break;
    case 'Delete': kbdDelete(); break;
  }
});
// Open on the machine running the daemon (the normal local setup):
// 'file' = largest media file in the OS player, 'folder' = the dir.
async function openItem(id, what){
  const j=await api('history',`&name=open&value=${id}&value2=${what}`);
  if(j.status) toast(what==='file'?t('toast.playing','Opening in your player…'):t('toast.folder','Opening folder…'));
  else toast(tErr(j.error)||t('toast.openfail','Could not open.'), true);
}
// Reveal a configured folder (Settings 📂 buttons). The daemon resolves
// the key against its own config - we never send it a path. Opens on the
// machine running the daemon, which is a no-op you can't see if you're
// driving the dashboard from another device.
async function openDir(key){
  const j=await api('open_dir',`&value=${encodeURIComponent(key)}`);
  if(j.status) toast(t('toast.opening','Opening {p}…',{p:j.path||t('toast.folderword','folder')}));
  else toast(tErr(j.error)||t('toast.dirfail','Could not open that folder.'), true);
}

