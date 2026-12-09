// Dashboard module: queue-actions.js (split from the oversized dashboard modules)
// Source modules: actions.js
import { authHeaders } from '../shared/auth.js';
import { mountMarkup } from '../shared/dom.js';
import { actSnd } from '../shared/sound.js';
import { JF_FOLD, reportBtn, svgIc } from './appearance.js';
import { histSearch, qCount, tick } from './charts.js';
import { MOTION_OFF, _set_dragEndAt, _set_openDrawer, _set_qDragging, actArgs, api, busy, dragEndAt, esc, isTail, key, lastQ, mustOk, num, openDrawer, paused, reportRefusal, setHtml, t, tErr, tn } from './core.js';
import { renderQueue } from './indexer-logs.js';
import { askText } from './modals.js';
import { apiPost, escA, setCfg, setView } from './settings.js';
import { announce, toast } from './upload.js';
import { loadListSrc, loadWatchlist, refreshWatchStatus, watchUnlock } from './watchlist.js';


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
export async function dlNzb(id){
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

export function nzbBlock(s){
  return `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" data-act="download-nzb" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('dl')} ${esc(t('drawer.getnzb','Download .nzb'))}</button>`;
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

export function qDelFilesBtn(s, cls){
  return `<button class="ghost mini danger${cls?' '+cls:''}" title="${escA(t('queue.delfiles.title','Remove this download from the queue AND delete what it has already written to disk. Asks first.'))}" data-snd="remove" data-act="delete-job-files" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button>`;
}

export function qDelFilesBlock(s){
  return `<div class="u-fs-sm_mt-7px">${qDelFilesBtn(s)}</div>`;
}

export function pwBtn(s){
  return `<button class="ghost mini" title="${escA(t('drawer.pw.title','Attach the archive password now: the download unpacks with it the moment it needs one, instead of parking as password-required'))}" data-act="unlock-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')} ${esc(t('drawer.pw.set','Set password'))}</button>`+
    (s.has_password?`<span class="dfoot-note">${esc(t('drawer.pw.stored','Password saved'))}</span>`:'');
}

export function pwBlock(s){
  return `<div class="u-fs-sm_mt-7px">${pwBtn(s)}</div>`;
}

export function drawerFooter(s, showPw){
  return `<div class="dfoot">`+
    nzbBlock(s)+
    (showPw?pwBtn(s):'')+
    reportBtn(s)+
    qDelFilesBtn(s, 'dfoot-end')+
  `</div>`;
}

export async function setPrio(id,v){
  if(document.activeElement) /** @type {HTMLElement} */ (document.activeElement).blur();   // release the :focus render guard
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

export async function qMove(id, delta){
  const s=((lastQ&&lastQ.slots)||[]).find(x=>x.nzo_id===id); if(!s) return;
  const to=Math.max(0,(s.index||0)+delta);
  if(to===s.index) return;
  const j=await api('queue',`&name=switch&value=${id}&value2=${to}`);
  if(!j.status) toast(tErr(j.error)||t('toast.movefail','Could not move the item.'), true);
  tick();
}

// M23 watchlist: editor rows ↔ the daemon's watchlist JSON, with a live
// per-item status line fed by mode=watchlist_status.

export function pauseCostWorse(a,b){
  const ar=a.kind==='refetch'?1:0, br=b.kind==='refetch'?1:0;
  return ar!==br ? ar>br : ((a.bytes||0)>(b.bytes||0));
}

export function pauseCostOf(ids){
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

export function pauseCostGB(pc){ return (((pc&&pc.bytes)||0)/1e9).toFixed(1); }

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

export function notePauseCost(ids){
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

export function paintPauseHint(){
  const b=document.getElementById('pauseBtn'); if(!b) return;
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

export async function qOp(name,id){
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

export function qUndoAct(j){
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

export function hUndoAct(j){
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

export async function stopJob(id){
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

export async function clearQueue(btn){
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

export async function forceJob(id){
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

export async function retryJob(id){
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

export function initMovePace(v){
  const sel=/** @type {HTMLSelectElement|null} */ (document.getElementById('s_move_pace_mode'));
  const num=/** @type {HTMLInputElement|null} */ (document.getElementById('s_move_pace_mbs'));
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
  else { sel.value='fixed'; num.value=String(parseInt(v,10)||50); num.style.display=''; }
}

export async function movePaceChanged(){
  const sel=/** @type {HTMLSelectElement} */ (document.getElementById('s_move_pace_mode'));
  const num=/** @type {HTMLInputElement} */ (document.getElementById('s_move_pace_mbs'));
  if(sel.value==='fixed'){
    num.style.display='';
    if(!num.value) { num.value='50'; }
    await setCfg('move_pace', String(parseInt(num.value,10)||50));
  } else {
    num.style.display='none';
    await setCfg('move_pace', sel.value);
  }
}

// Files-only retry for a completed job whose move to the completed
// folder failed (the drawer's "Not moved" row). Nothing is downloaded.

export async function retryMove(id){
  const j=await api('retry_move',`&value=${encodeURIComponent(id)}`);
  if(j.status) toast(t('toast.moveretry','Moving the files again…'));
  else toast(tErr(j.error)||t('toast.moveretryfail','The move could not start: the files may already be moving.'), true);
  tick();
}

// M24: passworded archive - send the password, daemon unpacks the
// verified volumes in the background (badge clears on the next poll).

export async function unlockJob(id, name){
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

export function deleteKeptRow(f){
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
  const btn=`<button class="ghost mini" title="${escA(t('hist.kept.dismiss.title','Stop showing this note. The files are not touched either way'))}" data-p="${escA(f.path)}" data-act="dismiss-delete-kept">✕ ${esc(t('hist.kept.dismiss','dismiss'))}</button>`;
  // Only when the daemon kept a copy of the NZB. Offered first, because
  // it is the thing the user is most likely to want next - and it is
  // additive (it adds a download), where dismiss ends the row.
  const again=f.retry?`<button class="ghost mini" title="${escA(t('hist.kept.again.title','Add this release to the queue again, from the copy of the NZB kept when the delete could not remove the files. Nothing already on disk is touched.'))}" data-p="${escA(f.path)}" data-act="retry-delete-kept">${svgIc('dl')} ${esc(t('hist.kept.again','download it again'))}</button> `:'';
  return `<div class="u-m-2px-0">⚠ ${msg}${why} ${again}${btn}</div>`;
}

// The note itself. Two sentences at most, and the second one only when
// it is true: some rows could NOT be re-checked, and saying "your
// history was updated" without saying that would imply a completeness
// this pass cannot deliver. A download whose files are gone has nothing
// left to read, so its label stays exactly as it was written - which is
// the honest answer, and worth one clause to say out loud.

export function histUpgradedRow(h){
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
  const btn=`<button class="ghost mini" title="${escA(t('hist.upg.dismiss.title','Stop showing this note. Nothing in your history changes either way'))}" data-act="dismiss-history-upgraded">✕ ${esc(t('hist.upg.dismiss','dismiss'))}</button>`;
  return `<div class="u-m-2px-0">${esc(main)}${esc(kept)} ${btn}</div>`;
}

// A refused dismissal is worth a word: tick() draws the notice straight
// back, and a ✕ that visibly does nothing reads as a broken button.

export async function dismissHistUpgraded(){
  reportRefusal(await api('hist_upgraded_dismiss',''));
  tick();
}

export async function dismissDeleteKept(path){
  reportRefusal(await api('delete_kept_dismiss','&value='+encodeURIComponent(path)));
  tick();
}

// The notice's own re-add. The daemon holds the NZB and the release
// name; the page sends the path, which is the notice's identity.

export async function retryDeleteKept(btn,path){
  await busy(btn, t('busy.adding','Adding…'), async()=>{
    const j=await api('delete_kept_retry','&value='+encodeURIComponent(path));
    if(j && j.status) toast(t('toast.keptRetried','{name} is back in the queue.',{name:j.name||''}));
    else toast(tErr(j&&j.error)||t('toast.keptRetryFail','It could not be added again - find the release and add it as usual.'), true);
    tick();
  });
}

// Re-attempt the queue write for the `unsaved` state above.

export async function saveQueueNow(btn){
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

export function openQueueRow(id){
  if(!id) return false;
  setView('dash');
  _set_openDrawer(id);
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

export function openWhySlow(id){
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

export function openDefer(id){
  if(!openQueueRow(id)) return;
  requestAnimationFrame(()=>{
    const b=document.getElementById('deferBlk');
    if(b) b.scrollIntoView({block:'center',behavior:MOTION_OFF?'auto':'smooth'});
  });
}

// `ref` is the row's opaque id (the daemon matches it against the full
// tracked path); on an older daemon it is still the file name.

export function showTextBox(title, text, note){
  document.getElementById('textbox')?.remove();
  const box=document.createElement('div');
  box.id='textbox'; box.setAttribute('role','dialog'); box.setAttribute('aria-label',title);
  const pre=document.createElement('pre'); pre.textContent=text;
  const head=document.createElement('div');
  mountMarkup(head, `<strong>${esc(title)}</strong><div class="dim">${esc(note||'')}</div>`);
  const close=document.createElement('button');
  close.className='ghost'; close.type='button';
  close.textContent=t('rep.close','Close');
  close.onclick=()=>box.remove();
  box.append(head, pre, close);
  document.body.appendChild(box);
  getSelection()?.selectAllChildren(pre);
  close.focus();
}

export async function jobReport(id){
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

export async function delHist(id){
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

export function histClearSearch(){ return histSearch?'&search='+encodeURIComponent(histSearch):''; }

export async function clearHistDone(btn){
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

export async function clearHistFailed(btn){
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

export async function delHistFiles(id){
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

export const qSel=new Set(), hSel=new Set();

export const selAnchor={q:null,h:null};
        // last-toggled id, for shift ranges

export const selMode={q:false,h:false};
        // Select pressed with nothing picked yet

export const SEL={
  q:{card:'queueCard', tb:'#queue tbody', row:'tr.qrow', btn:'qSelBtn', all:'qSelAll'},
  h:{card:'histCard',  tb:'#hist tbody',  row:'tr.item', btn:'hSelBtn', all:'hSelAll'},
};

export function selIds(list){ return list==='q'?qSel:hSel; }

export function selRows(list){
  return /** @type {HTMLElement[]} */ ([...document.querySelectorAll(SEL[list].tb+' '+SEL[list].row)]);
}

export function selActive(list){ return selMode[list]||selIds(list).size>0; }

export function selCount(n){ return tn('sel.n',n,'{n} selected','{n} selected'); }

export function selAnnounce(list){
  const n=selIds(list).size;
  announce(n?selCount(n):t('sel.none','Selection cleared.'));
}

// The bar's two selects re-fill on every show (skipped while focused,
// so an open dropdown is never rebuilt under the pointer): that keeps
// them in the current locale, and the category list fresh.

export let selCats=null;

export function _set_selCats(__v){ return (selCats = __v); }

export function qselFillSelects(){
  const pr=document.getElementById('qselPrio');
  if(pr&&document.activeElement!==pr){
    mountMarkup(pr, `<option value="" selected disabled>${esc(t('sel.prio','Priority…'))}</option>`
      +[[2,t('prio.force','Force')],[1,t('prio.high','High')],[0,t('prio.normal','Normal')],[-1,t('prio.low','Low')]]
        .map(([v,l])=>`<option value="${v}">${esc(l)}</option>`).join(''));
  }
  const cs=document.getElementById('qselCat');
  if(cs&&document.activeElement!==cs){
    mountMarkup(cs, `<option value="" selected disabled>${esc(t('sel.cat','Category…'))}</option>`
      +`<option value="//none">${esc(t('drawer.nocat','none'))}</option>`
      +(selCats||[]).map(c=>`<option value="${escA(c)}">${esc(c)}</option>`).join(''));
    if(selCats===null){
      selCats=[];
      api('get_cats').then(j=>{ selCats=(j.categories||[]).filter(c=>c!=='*'); qselFillSelects(); })
        .catch(()=>{ selCats=null; });
    }
  }
}

export function updateSelBar(list){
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

export function selPaint(list){
  const sel=selIds(list), on=selActive(list), rows=selRows(list);
  const card=document.getElementById(SEL[list].card);
  if(card) card.classList.toggle('selmode', on);
  let n=0;
  for(const tr of rows){
    const picked=sel.has(tr.dataset.id); if(picked) n++;
    tr.classList.toggle('is-sel', picked);
    const c=tr.querySelector('.selcheck'); if(c) c.setAttribute('aria-pressed', String(picked));
  }
  const h=document.getElementById(SEL[list].all);
  if(h) h.setAttribute('aria-pressed', rows.length&&n===rows.length?'true':n?'mixed':'false');
  const b=document.getElementById(SEL[list].btn);
  if(b) b.setAttribute('aria-pressed', on);
}

// One row: toggle it, or with Shift select everything from the anchor to
// it (in the order on screen - a range is what the eye sees).

export function selToggle(e,list,id){
  const s=selIds(list), rows=selRows(list).map(r=>r.dataset.id), i=rows.indexOf(id);
  const a=selAnchor[list]!=null?rows.indexOf(selAnchor[list]):-1;
  if(e&&e.shiftKey&&a>=0&&i>=0){
    const lo=Math.min(a,i), hi=Math.max(a,i);
    for(let k=lo;k<=hi;k++) s.add(rows[k]);
  } else if(s.has(id)) s.delete(id); else s.add(id);
  selAnchor[list]=id;
  updateSelBar(list); selAnnounce(list);
}

export function selModeToggle(list){
  if(selActive(list)){ selClear(list); return; }
  selMode[list]=true; updateSelBar(list);
  announce(selCount(0));
}

// Header check: every listed row (the queue is served whole; for history
// that is the rendered window - exactly what the eye can check).

export function selAllToggle(list){
  const s=selIds(list), rows=selRows(list).map(r=>r.dataset.id);
  const all=rows.length>0&&rows.every(id=>s.has(id));
  rows.forEach(id=>{ if(all) s.delete(id); else s.add(id); });
  updateSelBar(list); selAnnounce(list);
}

export function selClear(list){
  selMode[list]=false;
  selIds(list).clear();
  updateSelBar(list); selAnnounce(list);
}

// The lead cell's check, the same for both lists.

export function selCheckHtml(list,id,name){
  const lbl=escA(t('sel.row','Select {name}',{name}));
  return `<button type="button" class="selcheck" aria-pressed="${selIds(list).has(id)}" title="${lbl}" aria-label="${lbl}" data-act="toggle-selection" data-stop="1" data-args="${actArgs(list,id)}"></button>`;
}

// Pointer and keyboard, wired once per list on its tbody, in the CAPTURE
// phase so they run before the rows' own handlers (the queue's drawer
// toggle in drawer.js, history's inline onclick/ondblclick/onkeydown) and
// can keep them from firing when the gesture was a selection.

export let selLongPressAt=-1e9;
        // the click a long press ends in is not a click

export function selWire(list){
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

// Bulk pause/resume: ONE call - the daemon's queue arms already honour
// SAB's comma-separated value= convention.

export async function qBulk(op){
  // renderQueue stops repainting while anything in this bar has focus,
  // and pause/resume KEEP the selection - so the bar stays up with the
  // pressed button still focused and the live queue froze for good.
  // (The other bulk actions release by accident: they clear the
  // selection, which hides the bar and so drops its focus.) Same
  // release qBulkPrio/qBulkCat do on their selects; keyed on the bar
  // rather than on the button so it holds however the op was fired.
  const f=document.querySelector('#qselbar :focus'); if(f) /** @type {HTMLElement} */ (f).blur();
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

export async function qBulkPrio(sel){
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

export async function qBulkCat(sel){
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

export async function qBulkDelete(){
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

export async function qDelFiles(id){
  if(!confirm(t('confirm.qdelfiles','Remove this download from the queue AND delete what it has already written to disk?\n\nIt stops if it is running, and it is not filed to history. This cannot be undone.'))) return;
  const j=await api('queue',`&name=delete&value=${encodeURIComponent(id)}&del_files=1`);
  if(!reportRefusal(j)){ tick(); return; }
  qFilesToast(j);
  tick();
}

// The bulk twin, on the selection bar beside ✕ Remove - the same
// comma-separated arm the daemon already honours, one call.

export async function qBulkDeleteFiles(){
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

export function qFilesToast(j){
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

export async function hBulkDelete(){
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

export async function hBulkDeleteFiles(){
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

export async function hBulkRetry(){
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

export let kbdFocusId=null;

export function _set_kbdFocusId(__v){ return (kbdFocusId = __v); }

export async function plexLink(btn){
  const r=btn.closest('.lsrcrow'), out=r.querySelector('.lshealth'), id=+r.dataset.id;
  if(!id){ toast(t('lsrc.saveFirst','Apply the sources first, then link the account.'), true); return; }
  btn.disabled=true;
  try{
    const j=await api('plex_link_start',`&value=${id}`);
    if(!j.status){ toast(tErr(j.error)||j.error||'', true); return; }
    setHtml(out, `<b data-s="font-size:var(--fs-lg);letter-spacing:2px">${esc(j.code)}</b> `
      +`<span class="dim">${t('lsrc.linkhow','enter this code on the Plex page that just opened, then come back - this waits for you.')}</span>`);
    window.open(j.url,'_blank','noopener');
    // A plex.tv/link code lasts a quarter of an hour; stop well inside it.
    for(let i=0;i<100;i++){
      await new Promise(go=>setTimeout(go,3000));
      const p=await api('plex_link_poll',`&value=${encodeURIComponent(j.id)}`);
      if(!p.status){ setHtml(out, `<span class="bad">${esc(tErr(p.error)||p.error||'')}</span>`); return; }
      if(p.linked){
        toast(t('toast.plexLinked','Plex account linked. Reading your watchlist now.'));
        await loadListSrc();
        return;
      }
    }
    setHtml(out, `<span class="dim">${t('lsrc.linkgaveup','that code was not used in time - try Link Plex account again.')}</span>`);
  }finally{ btn.disabled=false; }
}
export async function plexForget(btn){
  const r=btn.closest('.lsrcrow'), id=+r.dataset.id;
  if(!id) return;
  if(!confirm(t('lsrc.forget.ask','Forget what is stored for this source? It stops syncing. Nothing already downloaded is touched.'))) return;
  const j=await api('plex_forget',`&value=${id}`);
  if(!j.status){ toast(tErr(j.error)||j.error||'', true); return; }
  toast(t('toast.plexForgot','Forgotten. This source is no longer reading anything.'));
  loadListSrc();
}
export async function giveupReset(btn){
  const key=btn.dataset.k, label=btn.closest('.gurow').querySelector('.t').textContent;
  await busy(btn, '…', async()=>{
    const j=await api('giveup_reset',`&value=${encodeURIComponent(key)}`);
    if(!j.status){ toast(tErr(j.error)||t('watch.gu.failtoast','Could not clear that.'), true); return; }
    toast(t('watch.gu.done','Chasing {name} again. Re-monitor it in Sonarr or Radarr if that is where it came from.',{name:label}));
    refreshWatchStatus();
  });
}

export function init_actions(){

// Queue interactions: click a row (not a control) to toggle its drawer;
// drag a queued row to a new position (HTML5 DnD on the rows, persisted
// via the SAB-compatible queue&name=switch op).
{
  const tb=/** @type {HTMLTableSectionElement & {__h?: unknown}} */ (document.querySelector('#queue tbody'));
  tb.addEventListener('click', e=>{
    if(performance.now()-dragEndAt<350) return;        // ghost click after a drop
    const target=/** @type {Element} */ (e.target);
    if(target.closest('button,select,input,a,label')) return;
    const tr=/** @type {HTMLElement|null} */ (target.closest('tr.qrow')); if(!tr) return;
    // Selection gestures (Ctrl/⌘/Shift-click, any click in select mode,
    // the click a long press ends in) never get here: selWire catches
    // them on this tbody in the capture phase.
    _set_openDrawer(openDrawer===tr.dataset.id ? null : tr.dataset.id);
    actSnd(openDrawer?'open':'close');
    renderQueue();
  });
  // The same toggle from the keyboard: the rows are focusable
  // (tabindex on tr.qrow) and this was the only way into the drawer -
  // and through it the priority select - without a mouse.
  tb.addEventListener('keydown', e=>{
    if(e.key!=='Enter'&&e.key!==' ') return;
    const target=/** @type {Element} */ (e.target);
    if(target.closest('button,select,input,a,label')) return;
    const tr=/** @type {HTMLElement|null} */ (target.closest('tr.qrow')); if(!tr) return;
    e.preventDefault();
    _set_openDrawer(openDrawer===tr.dataset.id ? null : tr.dataset.id);
    // The same cue the pointer path plays: this IS the same toggle, and
    // a keyboard user pressing Enter got silence where a click sounded.
    actSnd(openDrawer?'open':'close');
    renderQueue();
    // The re-render replaced the row the user was standing on.
    const again=/** @type {HTMLElement|null} */ (tb.querySelector(`tr.qrow[data-id="${tr.dataset.id}"]`));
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
    const target=/** @type {Element} */ (e.target);
    if(target.closest('button,select,input,a,label,td.selcol')) return;
    const tr=/** @type {HTMLElement|null} */ (target.closest('tr.qrow'));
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
    _set_openDrawer(null);
    tb.querySelectorAll('tr.drawer').forEach(d=>d.remove());
    tb.querySelectorAll('tr.open').forEach(d=>d.classList.remove('open'));
    _set_qDragging(tr);                     // renderQueue holds its repaint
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
    _set_qDragging(null); _set_dragEndAt(performance.now());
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

// N7: hidden tabs skip the poll; the shared visibilitychange catch-up
// (beside refreshUsage) fires the moment the tab is looked at again.
loadWatchlist();
 refreshWatchStatus();

setInterval(()=>{ if(!document.hidden) refreshWatchStatus(); }, 15_000);

selWire('q');
 selWire('h');

addEventListener('keydown', e=>{
  if(e.key!=='Escape'||document.getElementById('ctxmenu')) return;
  const el=/** @type {Element|null} */ (e.target);
  if(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  for(const l of ['q','h']) if(selActive(l)) selClear(l);
});
}

