// Dashboard module: upload.js (split from the oversized dashboard modules)
// Source modules: ladder-sounds.js
import { authHeaders, sessionLapsed } from '../shared/auth.js';
import { el as domEl, mountMarkup, setChildren } from '../shared/dom.js';
import { ACT, actSnd, getSndOn, note, popupErr, saveSndPrefs, setSndOn, sndPrefs } from '../shared/sound.js';
import { _set_dashEHave, _set_dashESeq, emaHist, tick } from './charts.js';
import { MOTION_OFF, _set_urlKey, adoptKey, api, authFail, ensureKey, esc, key, lastMbps, lastQ, num, paused, signInIfAsked, t, tErr, tn, urlKey } from './core.js';
import { firstClause, toggleHistRow } from './history.js';
import { askCtx, modalClose, modalOpen } from './modals.js';
import { m3uHandoff } from './preview.js';
import { _set_selCats, selCats, unlockJob } from './queue-actions.js';
import { apiPost, escA, setView, showSettings, syncDependentRows } from './settings.js';

// getElementById is an HTMLElement to the type checker, while these call
// sites read form fields. Narrow at the boundary once, so a read that
// needs `.checked` or `.value` is the control it claims to be, and the
// runtime contract (the element exists) is unchanged.

/** @typedef {HTMLInputElement|HTMLSelectElement} FormField */
/** @param {string} id @returns {FormField} */
function fieldEl(id){ return /** @type {FormField} */(document.getElementById(id)); }
/** @param {string} id @returns {HTMLInputElement} */
function uploadInputEl(id){ return /** @type {HTMLInputElement} */(document.getElementById(id)); }

export let notifyOn=localStorage.nzbfastNotify==='on';

// Prompt-behavior mode (password_prompt: now|done|never), refreshed off
// every queue poll; and the running jobs already asked mid-download, so
// a Cancel is never re-prompted.

export let pwPromptMode='done', pwLiveAsked=new Set();

export function _set_pwPromptMode(__v){ return (pwPromptMode = __v); }


// B187: the "ask at once" prompts wait their turn. askText answers any
// dialog already up as cancelled, so two jobs raising password_needed in
// one poll cancelled the first job's prompt (never asked again: it is in
// pwLiveAsked) under an identical second one, and a prompt firing while
// someone typed a speed limit or a folder name took that dialog over and
// posted the rest of their typing as a password. An automatic ask now
// opens only when no dialog is up, one at a time, and names its job.

export const pwAskQueue=[];

export function pwAskDrain(){
  if(askCtx) return;
  while(pwAskQueue.length){
    const a=pwAskQueue.shift();
    // A job that waited may have been answered from its own row since,
    // or have left the queue: the latest poll says whether to still ask.
    const s=((lastQ||{}).slots||[]).find(x=>x.nzo_id===a.id);
    if(!s || !s.password_needed) continue;
    unlockJob(a.id, a.name).finally(()=>setTimeout(pwAskDrain, 0));
    return;
  }
}

// §129 1b(b): ids this page has ALREADY chimed for itself. The two
// doors that add from this page (the .nzb drop/picker and the NZBLNK
// box) sound "added" off their own API answer, because that answer is
// in hand a whole poll before the daemon's `job.added` reaches the
// ring, and waiting for it would make a drag-and-drop feel dead. This
// is what stops the event then chiming the same add a second time - the
// same job seeding the previous-poll id set did while the cue was a
// queue diff. Named by description rather than by its old identifier on
// purpose: `the_queue_snapshot_diff_does_not_narrate_switches` in
// assets.rs greps this page for those names, and a comment must
// not be what makes that pin fail.
//
// Consumed on first sight rather than kept, so a genuine RE-add of the
// same id (a retry of a job this page added) is announced normally. An
// entry whose event never arrives - an add the daemon answered and then
// refused - is a few bytes held for the life of the page, the same
// bound `pwLiveAsked` above lives with.

export const addedSaid=new Set();

// TODO 101: off | low_disk | always, off the queue poll. Only
// low_disk asks per download, so only low_disk draws the button.

export let eatVolMode='off';

export function _set_eatVolMode(__v){ return (eatVolMode = __v); }


// §73 phase 2: off | metadata-only | full, off the queue poll for the
// same reason as the two above. "off" hides the panel (the endpoint
// refuses too); "full" is the only mode that puts a player in the page.

export let previewMode='metadata-only';

export function _set_previewMode(__v){ return (previewMode = __v); }

export function maybeNotify(title, body){
  if(!notifyOn || typeof Notification==='undefined' || Notification.permission!=='granted') return;
  try{ new Notification(title, {body}); }catch(e){}
}

export function handleLifeEvents(r){
  const evs=r.events||[];
  // NOTHING IN THIS FUNCTION TOASTS DIRECTLY. The batch is "everything
  // since this page's cursor", so it is routinely more than one event -
  // two jobs failing into held spares in one poll is two `job.switched`,
  // a completion racing a failover is a `job.completed` and a
  // `job.switched` - and the toast element holds ONE message, so every
  // arm below used to destroy the one above it without its ever having
  // been painted. The arms collect instead, and `toastRun` at the end
  // plays the batch (the policy, and why it is a bounded run rather
  // than a collapse, is written out at that function).
  const notices=[];
  // IMPORTANCE, NOT ARRIVAL, decides which sentences survive a crowded
  // batch. 2 = something is wrong, or is sitting there waiting for the
  // user to do something about it. 1 = the engine took an action of its
  // own that nobody asked for, which is the class where an unexplained
  // change in the queue is the alternative. 0 = good news that three
  // other surfaces already carry - the chime, the desktop notification,
  // and the row arriving in History.
  const P_ACT=2, P_ENGINE=1, P_GOOD=0;
  const notice=(msg,prio,bad,go)=>notices.push({msg,prio,bad:!!bad,go:typeof go==='function'?go:null});
  // A bulk delete can refuse several folders at once, and this one is
  // collapsed to a COUNT rather than played as several notices: the
  // sentence points at a strip that is still on the page and will stay
  // there until dismissed, so N of them would spend the whole run
  // saying the same thing about the same strip. That collapse needs the
  // whole batch, which is why it cannot just be another arm in the loop
  // below however the loop reports.
  const kept=[];
  // §129 1b(b): the ARRIVAL cue, and it is collected for the same
  // reason `kept` is - one poll can carry several arrivals and the
  // spoken line collapses to a count rather than reading four release
  // names in a row. Three kinds feed it, which is exactly why the
  // snapshot diff this replaced could not be moved onto one of them:
  // `job.added` is an add or a hunt's replacement, `job.requeued` is a
  // record coming back out of history (a retry of either door, or a
  // library play), and the promote arm below plays it by hand because
  // the spare it promotes was already in the queue and emits neither.
  //
  // NOT toasted, deliberately. A row appearing in the queue is a thing
  // the user can see, and the two arrivals that genuinely need
  // explaining - an automatic retry, a switch - have their own arms
  // with their own sentences. This is the chime and the spoken line.
  const arrived=[];
  // §282 item 18's dashboard half. A switch announces itself with its
  // own kind, and the row it replaces is failed by a SECOND event in
  // the same batch: both doors that promote a copy already held emit
  // the pair back to back (`Daemon::promote_held_alternative` runs
  // after `life_emit_parked` in the same park; `altcand::alt_switch`
  // emits the two on consecutive lines). So the failure reaching this
  // loop first is not a verdict - a replacement is already running -
  // and the arm below has to know that before it decides to alarm.
  // Collected up front for exactly that reason.
  //
  // The HUNT (`job.replaced`) is deliberately not in the same batch: it
  // runs on a worker some minutes after the failure, so that job's
  // `job.failed` already fired as the verdict it genuinely was at the
  // time, and this map never bites on it. That asymmetry is a property
  // of the daemon, not an assumption made here - if a poll happens to
  // land between a promote's two emits, the failure toast simply
  // narrates alone and the switch arrives next tick, which is the
  // behaviour that shipped before this existed.
  const switchedFor=new Map();
  for(const e of evs){
    if(e.kind==='job.switched'||e.kind==='job.replaced') switchedFor.set(e.replaces, e);
  }
  for(const e of evs){
    if(e.kind==='job.completed'){
      // A locked archive is not a success to celebrate: the chime and
      // the green "complete" notification told sound-off users the
      // folder was ready when it holds a packed archive. Silent in
      // "never ask" mode, and the audible ask is skipped when the live
      // mid-download prompt already covered this job.
      if(e.locked){
        if(pwPromptMode!=='never'){
          if(!pwLiveAsked.has(e.nzo_id)){
            snd('password');
            say('password', t('say.password','Password needed for {name}.',{name:sayShort(e.name)}));
          }
          notice(t('toast.needpw','Downloaded, but locked: {name} needs a password to unpack.',{name:e.name}), P_ACT, true);
          maybeNotify(t('notify.needpw','Needs a password to unpack'), e.name);
        }
      } else {
        // Truth-audit I: `move_completed` can put the payload somewhere
        // the download folder does not contain - a NAS share, usually -
        // and the completion toast announced a finished download without
        // a word about where the files had gone. `moved_to` is empty for
        // everything still under the download root, so the suffix
        // appears only when there is somewhere else to name.
        notice(e.moved_to
          ? t('toast.completedMoved','Completed: {name} - moved to {dest}',{name:e.name,dest:e.moved_to})
          : t('toast.completed','Completed: {name}',{name:e.name}), P_GOOD);
        lastCompleteAt=performance.now();
        playChime();
        say('complete', t('say.complete','Download complete: {name}.',{name:sayShort(e.name)}));
        maybeNotify(t('notify.done','Download complete'), e.name);
      }
    } else if(e.kind==='job.delete_kept'){
      // The record went and the files did not. §129 1b(b): the strip
      // this points at still rides the queue payload (it describes a
      // folder that is still there, not a moment), but the nudge is a
      // moment, and it used to be recovered by diffing that array
      // against a seen-set. Collected, not toasted here - see `kept`.
      kept.push({name:e.name, pending:!!e.pending});
    } else if(e.kind==='watchlist.upgraded'){
      // The upgrade deletes a COMPLETED download and drops its history
      // row, and until this existed the only narration was two daemon
      // log lines. `fate` picks the honest sentence - the toast must
      // not promise a Trash the delete did not use (Linux default, or a
      // Trash that stopped answering), nor a delete that did not
      // happen.
      //
      // NO POINTER TO A SURFACE on the 'kept' arm, and that is
      // deliberate rather than an omission (TODO 290 F-05c). It read
      // "see History" and sent the user to a row that is already gone:
      // `settle_pending_upgrades` runs its `d.history...retain(...)`
      // UNCONDITIONALLY on that branch, this arm included, so the
      // record has left history by the time the toast is read. And
      // 'kept' now arrives two ways, which no single pointer fits -
      // the removal was REFUSED (a Trash that would not answer, a
      // permission), so the superseded copy really is on disk and the
      // kept-files strip on the queue payload names it; or the
      // directory has another CLAIMANT (TODO 290 F-05a), so an A6
      // re-download published over the canonical path, the bytes there
      // are a different job's payload, and settlement deliberately
      // files no strip for it. What is true of both is only that
      // nothing was deleted and the folder is still there, so that is
      // all the sentence claims.
      //
      // `oldq` falls back to the superseded stem for slots grabbed
      // before qualities were stamped. §129 1b(b): was a
      // `watch_upgraded` array on the queue payload diffed against a
      // seen-set - and a LATE one, since the upgrade's deletes move no
      // queue revision to carry it.
      const up={name:e.name,q:e.oldq||e.old};
      notice(e.fate==='kept' ? t('toast.upgraded.kept','Upgraded to {name} - the {q} copy was not deleted, its folder is still on disk.',up)
        : e.fate==='trash' ? t('toast.upgraded.trash','Upgraded to {name} - the {q} copy went to the Trash.',up)
        : t('toast.upgraded.gone','Upgraded to {name} - the {q} copy was deleted.',up), P_ENGINE);
    } else if(e.kind==='job.retried'){
      // M32 / §129 1b(b): the automatic retry has just re-queued a
      // failed job. Without a sentence here the row the user was told
      // had FAILED vanishes from History and a download nobody asked
      // for appears in the queue - which reads as the record being
      // lost. Was an `auto_retried` array on the queue payload diffed
      // against a seen-set.
      notice(t('toast.autoretried','Trying {name} again now - only the missing pieces are fetched.',{name:e.name}), P_ENGINE);
    } else if(e.kind==='job.switched'||e.kind==='job.replaced'){
      // §282 item 18: the switch MOMENT. Item 14 already renders what
      // replaced what on both rows (`altcand::switch_lines`), but that
      // is a STATE - present whenever the user looks, and absent at the
      // instant it happens, which is the instant a release name they
      // never clicked starts downloading. Until this arm existed a
      // webhook subscriber was told and an open tab was not.
      //
      // TWO SENTENCES, because the kinds are two different events for
      // the user and not just for a webhook filter. `job.switched`
      // promotes a copy nzbfast was ALREADY holding for this release -
      // nothing new was spent, and the reassuring half is that the
      // spare the setting kept is what it was kept for. `job.replaced`
      // is the hunt: new bytes and an indexer grab on a release the
      // user never queued and never asked for, so the sentence has to
      // say a DIFFERENT release was found, or the name in the queue is
      // unexplained. Folding them into one sentence would lose exactly
      // the distinction the daemon split the kinds to keep (the
      // argument is at the emit in serve/hunt.rs).
      //
      // NOT `bad`. This is a recovery, not a failure: the failure was
      // the other event, and the arm below now stays silent when this
      // one is in the batch. Explaining beats alarming - a red box on
      // the moment the engine fixed something is what sent users off to
      // grab a replacement that was already downloading.
      //
      // `by==='user'` SAYS NOTHING. That door is item 12's "Switch to
      // this copy" button: the user just performed this deliberately,
      // `altSwitch()` toasts the confirmation off the API response, and
      // its own `tick()` pulls this event within the same breath - so a
      // second box here does not inform, it CLOBBERS the one the click
      // earned (the toast element holds exactly one message). What that
      // door needed was the failure alarm suppressed, and it now is.
      //
      // The reason is deliberately not in the box. `reason` is the raw
      // `fail_message`, build stamp and all, and two release names plus
      // a diagnostic does not fit in three and a half seconds - so the
      // verdict goes here and the click opens the abandoned row's
      // drawer, which holds the whole of it. Same split as `job.failed`
      // one arm down, and the same destination.
      if(e.by!=='user'){
        const a={old:e.replaces_name||'', name:e.name};
        const line=e.kind==='job.replaced'
          ? t('toast.hunted','{old} could not finish, so a different release was found and started instead: {name}',a)
          : t('toast.switched','{old} could not finish, so a copy already being held is downloading instead: {name}',a);
        notice(line, P_ENGINE, false, ()=>openHistDrawer(e.replaces));
        // Sound on the PROMOTE door only, and §129 1b(b) did not change
        // the reasoning, only what carries it. A hunted replacement is
        // an ENQUEUE, so its own `job.added` is in this very batch and
        // the arrival collection above already chimes for it - a second
        // one here would double it. A promoted spare was enqueued when
        // it was HELD, days ago perhaps, and emits nothing now, so this
        // is the only cue a sound-on user gets for it. Reusing `added` rather than growing the
        // registry: something did start downloading, and a new key
        // would be a new toggle row and 27 more catalogue entries for a
        // note nobody asked for.
        if(e.kind==='job.switched') snd('added');
        maybeNotify(e.kind==='job.replaced'
          ? t('notify.hunted','Started a different release')
          : t('notify.switched','Switched to a copy already held'), line);
      }
    } else if(e.kind==='job.added'||e.kind==='job.requeued'){
      // The queue gained a row. `job.added` is an enqueue - a user add,
      // a watch-folder pickup, an *arr grab, or the hunt's replacement;
      // `job.requeued` is `commit_to_queue`, the one place a record
      // leaves history and re-enters the queue, whose `why` says which
      // door (`retry` or `play`).
      if(addedSaid.has(e.nzo_id)) addedSaid.delete(e.nzo_id);
      else arrived.push(e.name||'');
    } else if(e.kind==='queue.idle'){
      // "All done" - and the guard is what keeps it from firing when
      // the user simply deleted the last row. `lastCompleteAt` is set
      // by the `job.completed` arm above, and the daemon emits the
      // completion BEFORE the drain edge, so a completion in this same
      // batch has already been seen by the time this arm runs.
      //
      // ONE DIFFERENCE from the queue-diff this replaces, and it is an
      // improvement rather than a slip: that version required the queue
      // to be literally empty (`noofslots===0`), so a held duplicate
      // spare left sitting in the queue suppressed it. `queue.idle` is
      // the daemon's own answer to "is there anything left that can
      // RUN", and a spare held against a release that just completed
      // cannot.
      if(performance.now()-lastCompleteAt<5000){
        snd('alldone'); say('alldone',t('say.alldone','All downloads finished.'));
      }
    } else if(e.kind==='queue.paused'||e.kind==='queue.resumed'){
      // The pause flag has NINE writers in the daemon and the page used
      // to find this cue by diffing `q.paused` against the last poll.
      // `announce_pause` computes the edge once, daemon-side, and the
      // queue poll calls it as a belt - so a tenth writer costs a poll
      // of lateness rather than the cue.
      const paused=e.kind==='queue.paused';
      snd('pause', !paused);
      say('pause', paused?t('say.paused','Downloads paused.'):t('say.resumed','Downloads resumed.'));
    } else if(e.kind==='update.available'){
      // Once per DISCOVERY now, not once per page. The old cue
      // remembered the last version it had announced in a page-local
      // variable, so every reload re-announced an update the user had
      // already been told about; the ring's cursor belongs to the
      // daemon. The banner itself is untouched and still rides the
      // queue payload - it is a state, true whenever the user looks,
      // and a page opening after the check has to be able to draw it.
      snd('update');
      say('update', t('say.update','nzbfast version {v} is available.',{v:e.version}));
    } else if(e.kind==='watch.picked'){
      // The daemon consumed the user's file (a browser then lists its
      // download as "Removed"), so the moment needs its own sentence
      // naming the folder - without it, "nzbfast deleted my download"
      // is the natural reading. §129 1b(b): this was a `watch_picked`
      // array on the queue payload diffed against a seen-set, which
      // needed a key of at+name because two files ingested in the same
      // second must both toast. A sequence number is that key, and the
      // daemon owns it.
      notice(t('toast.watchpicked','Picked up {name} from {dir} - added to the queue.',{name:e.name,dir:e.folder}), P_GOOD);
    } else if(e.kind==='nzb.refeed'){
      // TODO 280: a queue row nobody added. The download that just
      // finished turned out to be a container post, and its inner .nzb
      // is now sitting in the queue PAUSED - so the sentence has to say
      // both where it came from and that it is waiting on the user,
      // or a paused row appearing out of nowhere reads as a bug.
      notice(t('toast.refeed','{name} came out of {parent} - it is in the queue, paused, waiting for you to start it.',{name:e.name,parent:e.parent}), P_ACT);
    } else if(e.kind==='giveup.tripped'){
      // §96.3 / §129 1b(b): the breaker deciding to stop chasing
      // something is the one moment it takes an action of its own (it
      // unmonitors the item inside Sonarr or Radarr), and it happened
      // silently. This used to ride a bounded `giveup_tripped` array on
      // the queue payload that the page diffed against a seen-set -
      // which only arrived when the queue REVISION moved, and a trip
      // moves nothing, so on an idle daemon the toast waited for an
      // unrelated mutation. `threshold` is the count the daemon has
      // always sent under that name on this ring.
      notice(t('toast.giveup','Stopped chasing {name}: {n} different releases failed. Try again from the Watchlist card.',
        {name:e.name,n:e.threshold}), P_ACT);
    } else if(e.kind==='server.block_low'||e.kind==='server.block_spent'){
      // A prepaid block crossing 85% or running out. Both are MOMENTS
      // and not states, which is why they are here rather than in the
      // warnings pane: the pane carries the exhausted CONDITION for as
      // long as it is true (and is what an *arr reads), and the daemon
      // fires each of these once, on the crossing, re-arming only when
      // the user tops the account up. Design:
      // research/BLOCK-ACCOUNT-ECONOMICS-2026-08-27.md § 5.3.
      //
      // The action tier on both: there is nothing the engine can do
      // about either one, and the remedy is a purchase followed by a
      // button (and a tier named in a COMMENT is counted by the arm
      // census next door, so this one says the word instead). The
      // spent one is the alarming one - that account has left the pool
      // - and the low one is the whole point of the pair, because the
      // useful moment to be told is before it bites.
      // Same shape as the Settings list and the usage card: what is
      // left to one decimal, the block SIZE whole, because a block is
      // bought in round numbers.
      const gb=b=>num((b||0)/1e9,1);
      // The remedy is on the Servers card, so the notice takes you
      // there rather than just to Settings.
      const go=()=>{ showSettings(); setTimeout(()=>{
        const c=document.querySelector('.card.set[data-sk="servers"]');
        if(c) c.scrollIntoView({block:'start',behavior:MOTION_OFF?'auto':'smooth'});
      },60); };
      if(e.kind==='server.block_spent'){
        notice(t('toast.blockspent','{host} has used all of its prepaid block, so it is not being used for downloads. Top it up, then press Block refilled in Settings.',
          {host:e.host}), P_ACT, true, go);
      } else {
        notice(t('toast.blocklow','{host} has {left} GB left of its {total} GB block.',
          {host:e.host,left:gb(e.left_bytes),total:((e.block_bytes||0)/1e9).toFixed(0)}), P_ACT, false, go);
      }
    } else if(e.kind==='job.failed'){
      // A Failed row can be asking for a password too (the in-stream
      // probe saw an encrypted set) - the audible ask keeps its old
      // suppression rules.
      if(e.locked && pwPromptMode!=='never' && !pwLiveAsked.has(e.nzo_id)){
        snd('password');
        say('password', t('say.password','Password needed for {name}.',{name:sayShort(e.name)}));
      }
      // When the daemon has already armed its own retry, this is not a
      // verdict - announcing "FAILED" with the failure sound for
      // something the engine plans to fix itself sent users to grab a
      // replacement that was never needed.
      if(switchedFor.has(e.nzo_id)){
        // Nothing at all, on purpose. A replacement for this job is in
        // this very batch, and the switch arm above narrates the pair
        // in one sentence that names both halves - so an alarm here
        // would be a red box the switch immediately overwrites, plus a
        // sound and a desktop notification it cannot overwrite at all.
        // The NOTIFICATION is the reason this branch exists rather than
        // being left to the clobber: it is the one that reaches the
        // user who is not looking, and it said "Download FAILED" about
        // a download that had already been replaced.
        //
        // Same reading as the armed-retry branch below, and a stronger
        // case for it: a retry is a promise about the next twenty
        // minutes, a switch is something already downloading. The
        // password ask above is untouched - an encrypted set is still
        // encrypted whatever replaced the row.
      } else if(e.locked&&e.fail_message==='password required to unpack'){
        // TODO 358: an encrypted set with no password now files FAILED
        // (diag::PASSWORD_REQUIRED), which is what an *arr has to read to
        // grab another release. On this page it is still the ask it was
        // as a locked completion - the password notice and no failure
        // alarm - and in "never ask" mode it is silent, as it always was.
        if(pwPromptMode!=='never'){
          notice(t('toast.needpw','Downloaded, but locked: {name} needs a password to unpack.',{name:e.name}), P_ACT, true);
          maybeNotify(t('notify.needpw','Needs a password to unpack'), e.name);
        }
      } else if(e.auto_retry_at&&e.auto_retry_at*1000>Date.now()){
        notice(t('toast.willretry','{name} hit missing pieces - retrying automatically in {m} min.',{name:e.name,m:Math.max(1,Math.ceil((e.auto_retry_at*1000-Date.now())/60000))}), P_ENGINE);
      } else {
        // The FIRST clause only. The engine's diagnostic is 250-400
        // characters with every cause appended after a semicolon, and a
        // 3.5 s box was the worst possible place to read it - so the
        // verdict goes here and the box opens the drawer that holds the
        // rest.
        notice(t('toast.failed','Failed: {name} - {err}',{name:e.name, err:firstClause(e.fail_message)||t('err.unknown','unknown error')}),
          P_ACT, true, ()=>openHistDrawer(e.nzo_id));
        snd('failed');
        say('failed', t('say.failed','Download failed: {name}.',{name:sayShort(e.name)}));
        maybeNotify(t('notify.failed','Download FAILED'), `${e.name}\n${e.fail_message||''}`);
      }
    }
  }
  // The kept-files nudge, one message however many landed. The STRIP
  // itself is rendered from the queue payload every tick and stays
  // until dismissed - this only points at it.
  if(arrived.length){
    snd('added');
    say('added', arrived.length===1?t('say.added','Download added: {name}.',{name:sayShort(arrived[0])})
      :t('say.addedMany','{n} downloads added.',{n:arrived.length}));
  }
  // F15: a TIMED-OUT Trash call may still move the files, so "still on
  // disk" is not a claim this can make about it. One pending entry in a
  // batch is enough to soften the plural sentence for the whole batch.
  const keptPending=kept.some(k=>k.pending);
  if(kept.length===1) notice(keptPending
    ? t('toast.deleteKept.pending','{name} was removed from the list, but the Trash did not answer in time - its files may still be on their way there.',{name:kept[0].name})
    : t('toast.deleteKept','{name} was removed from the list, but its files are still on disk - see History.',{name:kept[0].name}), P_ACT, true);
  else if(kept.length) notice(keptPending
    ? t('toast.deleteKept.pending.n','{n} deleted downloads may still have their files on disk - the Trash did not answer in time for some of them.',{n:kept.length})
    : t('toast.deleteKept.n','{n} deleted downloads still have their files on disk - see History.',{n:kept.length}), P_ACT, true);
  // Sort is STABLE (ES2019), so within a tier the daemon's own order -
  // which is the order the things actually happened in - survives, and
  // a batch that is all one tier plays exactly as it arrived.
  notices.sort((a,b)=>b.prio-a.prio);
  toastRun(notices);
  // Adopt the cursor last, whatever arrived - including the reseed
  // signal (events_reset) after this tab slept past the ring's tail.
  if(typeof r.events_seq==='number'){ _set_dashESeq(r.events_seq); _set_dashEHave(true); }
}

export async function setNotify(cb){
  if(cb.checked){
    const p = typeof Notification!=='undefined' ? await Notification.requestPermission() : 'denied';
    if(p!=='granted'){ cb.checked=false; toast(t('toast.notifyBlocked','Notifications are blocked by the browser.'), true); return; }
  }
  notifyOn=cb.checked; localStorage.nzbfastNotify=cb.checked?'on':'off';
  if(cb.checked) toast(t('toast.notifyOn','Desktop notifications on.'));
}


// The event registry: key → toggle label + recipe. `dual` recipes take a
// direction argument (paused/resumed, lost/restored) and preview both.

export const SND={
  click:    {label:'Button press', play:()=>ACT.click()},
  added:    {label:'Download added', say:1, play:()=>{note(523.25,{dur:.09}); note(783.99,{at:.07,dur:.12});}},
  watchlist:{label:'Watchlist grab', say:1, play:()=>{note(659.26,{dur:.09}); note(880,{at:.08,dur:.09}); note(1318.5,{at:.16,dur:.16,gain:.06});}},
  complete: {label:'Download complete', say:1, play:()=>{note(523.25,{dur:.3}); note(783.99,{at:.13,dur:.3});}},
  alldone:  {label:'Queue finished', say:1, play:()=>[523.25,659.26,783.99,1046.5].forEach((f,i)=>
              note(f,{at:.5+i*.12,dur:i===3?.5:.22}))},           // delayed so it follows the completion chime
  failed:   {label:'Download failed', say:1, play:()=>[392,329.63,261.63].forEach((f,i)=>
              note(f,{at:i*.14,dur:.28,type:'triangle',gain:.08}))},
  password: {label:'Password needed', say:1, play:()=>{note(659.26,{dur:.35}); note(523.25,{at:.3,dur:.4});}},
  pause:    {label:'Paused / resumed', say:1, dual:true, play:up=>{
              note(up?329.63:440,{dur:.12}); note(up?440:329.63,{at:.1,dur:.16});}},
  conn:     {label:'Connection lost / restored', say:1, dual:true, play:up=>{
              if(up){ note(440,{dur:.14}); note(880,{at:.11,dur:.22,gain:.07}); }
              else { note(165,{dur:.18,type:'sawtooth',gain:.055}); note(165,{at:.26,dur:.18,type:'sawtooth',gain:.055}); }}},
  update:   {label:'Update available', say:1, play:()=>{note(987.77,{dur:.3,gain:.06}); note(1318.5,{at:.05,dur:.35,gain:.03});}},
  warn:     {label:'Warning', play:()=>ACT.warn()},
  refuse:   {label:'Error or refused action', play:()=>ACT.refuse()},
};

// Settings-card labels, keyed by the same event names. Each key is a
// literal here so the i18n extractor sees a real catalogue key, and each
// value is a function so t() runs at RENDER time - the catalogue lands
// after this module is evaluated, and the SND registry's English is only
// the fallback.

/** @type {Record<keyof typeof SND, () => string>} */
const SND_EV_LABEL={
  click:()=>t('snd.ev.click','Button press'),
  added:()=>t('snd.ev.added','Download added'),
  watchlist:()=>t('snd.ev.watchlist','Watchlist grab'),
  complete:()=>t('snd.ev.complete','Download complete'),
  alldone:()=>t('snd.ev.alldone','Queue finished'),
  failed:()=>t('snd.ev.failed','Download failed'),
  password:()=>t('snd.ev.password','Password needed'),
  pause:()=>t('snd.ev.pause','Paused / resumed'),
  conn:()=>t('snd.ev.conn','Connection lost / restored'),
  update:()=>t('snd.ev.update','Update available'),
  warn:()=>t('snd.ev.warn','Warning'),
  refuse:()=>t('snd.ev.refuse','Error or refused action'),
};

// Release names are dot-glued for machines - space them out for a voice.

export function sayName(s){
  return String(s||'').replace(/\.nzb$/i,'').replace(/[._]+/g,' ')
    .replace(/\s+/g,' ').trim().slice(0,90);
}

// Spoken-name length (Settings → Sounds): a full release name is painful
// to sit through, so "short" (the default) speaks just the title - stop
// before the year or the first quality/codec token, and read an SxxEyy
// tag as "season x episode y".

export function sayShort(s){
  s=sayName(s);
  const mode=sndPrefs.sayLen||'short';
  if(mode==='full') return s;
  const w=s.split(' ');
  if(mode==='words2') return w.slice(0,2).join(' ');
  const stop=/^(19|20)\d\d$|^\d{3,4}p$|^(bluray|blu-ray|webrip|web-dl|web|hdtv|dvdrip|bdrip|brrip|remux|hdr|hdr10|dv|uhd|sdr|x26[45]|h26[45]|hevc|avc|xvid|aac|ac3|dts|dd5|ddp5|atmos|proper|repack|internal|limited|extended|unrated|remastered|complete|multi|dubbed|subbed|vostfr)$/i;
  const out=[];
  for(const tok of w){
    const ep=tok.match(/^s0?(\d{1,2})e0?(\d{1,3})$/i);
    if(ep){ out.push(t('say.episode','season {s} episode {e}',{s:ep[1],e:ep[2]})); break; }
    if(stop.test(tok)) break;
    out.push(tok);
    if(out.length>=8) break;
  }
  return out.join(' ')||w.slice(0,2).join(' ');
}

export function speakNow(text){
  if(typeof speechSynthesis==='undefined') return;
  const u=new SpeechSynthesisUtterance(text);
  const v=speechSynthesis.getVoices().find(v=>v.name===sndPrefs.ttsVoice);
  if(v) u.voice=v;
  u.rate=sndPrefs.ttsRate; u.volume=sndPrefs.ttsVol;
  speechSynthesis.speak(u);
}

// The five state changes worth interrupting someone for: connection
// lost/restored, everything finished, paused/resumed, an update. They are
// spoken by the browser's own voice when the sound settings ask for it -
// and announced to a screen reader ALWAYS, because that is a different
// channel with its own volume control, and someone running one has not
// opted out of it by leaving nzbfast's sounds off.

export function announce(text){
  const el=document.getElementById('live'); if(!el) return;
  // Same string twice is not a second announcement in most screen
  // readers; clearing first makes the repeat land.
  el.textContent='';
  setTimeout(()=>{ el.textContent=text; }, 60);
}

export function say(ev,text){
  announce(text);
  if(!getSndOn() || !sndPrefs.tts || sndPrefs.sv[ev]===false) return;
  setTimeout(()=>{ try{ speakNow(text); }catch(e){} }, 400);
}

// The test line runs a realistic release name through the shortener, so
// changing the spoken-name length is audible immediately.

export function ttsTest(){ try{ speakNow(t('say.complete','Download complete: {name}.',{name:sayShort('Example.Movie.Name.2024.2160p.WEB-DL.x265-DEMO')})); }catch(e){} }

export function fillVoices(){
  if(typeof speechSynthesis==='undefined') return;
  const sel=document.getElementById('ui_ttsvoice');
  const vs=speechSynthesis.getVoices();
  mountMarkup(sel, `<option value="">${t('set.snd.defaultvoice','default voice')}</option>`+vs.map(v=>
    `<option value="${escA(v.name)}"${v.name===sndPrefs.ttsVoice?' selected':''}>${esc(v.name)}${v.lang?' ('+esc(v.lang)+')':''}</option>`).join(''));
}

export function snd(name,arg){
  if(!getSndOn() || sndPrefs.ev[name]===false) return;
  try{ SND[name].play(arg); }catch(e){}
}

// One writer for the master switch, so the header button and the
// Settings checkbox cannot drift apart - either surface can flip it and
// both repaint. Turning sounds ON answers with the sound that MEANS on;
// turning them off answers with silence, which says it better.

export function paintSndBtn(){
  const b=document.getElementById('sndBtn'); if(!b) return;
  b.setAttribute('aria-pressed', getSndOn()?'true':'false');
  b.classList.toggle('muted', !getSndOn());
  const u=b.querySelector('#sndIcon use');
  if(u) u.setAttribute('href', getSndOn()?'#i-vol-on':'#i-vol-off');
}

export function setSounds(on){
  setSndOn(on); localStorage.nzbfastSounds=getSndOn()?'on':'off';
  const cb=uploadInputEl('ui_sounds'); if(cb) cb.checked=getSndOn();
  paintSndBtn();
  if(getSndOn()) actSnd('on');
  if(typeof syncDependentRows==='function') syncDependentRows();
}

export function toggleSounds(){ setSounds(!getSndOn()); }

// ▶ preview: bypasses the master switch and per-event toggle (the click
// that pressed ▶ is the user gesture WebAudio needs).

export function previewSnd(k){
  // "Button press" is now a FAMILY - the press blip plus one shape per
  // thing you can press - so its preview walks the family rather than
  // playing the plain blip and leaving the rest undiscoverable. Order is
  // the order you meet them: press, up, down, remove.
  if(k==='click'){
    ['click','up','down','remove'].forEach((a,i)=>setTimeout(()=>{
      try{ ACT[a](); }catch(e){} }, i*420));
    return;
  }
  try{ const s=SND[k]; s.play(false); if(s.dual) setTimeout(()=>s.play(true),650); }catch(e){}
}

export function renderSndEvents(){
  // Labels translate at render time (SND_EV_LABEL) - the SND registry is
  // built before the catalogue arrives, so the English there is only the
  // t() fallback; the i18n loader re-calls this once the catalogue lands.
  setChildren(document.getElementById('sndEvents'), Object.entries(SND).map(([k,v])=>
    domEl('div',{className:'sndev'},
      domEl('label',null,
        domEl('input',{type:'checkbox',checked:sndPrefs.ev[k]!==false,on:{change:e=>{ sndPrefs.ev[k]=e.currentTarget.checked; saveSndPrefs(); }}}),
        SND_EV_LABEL[k] ? SND_EV_LABEL[k]() : v.label),
      domEl('button',{className:'ghost mini','data-noblip':'',title:t('snd.preview.title','Play this sound'),'aria-label':t('snd.preview.title','Play this sound'),on:{click:()=>previewSnd(k)}},'▶'),
      v.say?domEl('label',{className:'mic',title:t('snd.ev.mic.title','also announce this event by voice (needs Voice announcements on)')},
        domEl('input',{type:'checkbox',checked:sndPrefs.sv[k]!==false,on:{change:e=>{ sndPrefs.sv[k]=e.currentTarget.checked; saveSndPrefs(); }}}),
        '🗣'):null)));
}

// Audible speed: "ticks" clicks every N MB downloaded (a geiger counter
// for your line - pace IS the speed), "tone" pips every few seconds with
// pitch log-mapped to the rate (~1 MB/s low … ~1 GB/s high). Fed once per
// poll from tick(); tick bursts are spread over the poll gap on the audio
// clock so the rhythm stays even. Silent while paused or idle.

export let mbAcc=0, toneAcc=0, lastSndT=0;

export function speedSounds(mbps){
  const now=performance.now()/1000, dt=lastSndT?Math.min(now-lastSndT,5):0; lastSndT=now;
  if(!getSndOn() || paused || sndPrefs.speedMode==='off' || !dt || !(mbps>0)){ mbAcc=toneAcc=0; return; }
  if(sndPrefs.speedMode==='ticks'){
    const per=sndPrefs.tickMB>0?sndPrefs.tickMB:100;
    mbAcc+=mbps*dt;
    const n=Math.min(Math.floor(mbAcc/per),12);   // cap the audible burst
    mbAcc=Math.min(mbAcc%per,per);                // …and drop the backlog with it
    for(let i=0;i<n;i++) note(2100,{at:i*dt/n,dur:.03,type:'square',gain:.035});
  } else {
    toneAcc+=dt;
    if(toneAcc>=sndPrefs.toneSecs){ toneAcc=0;
      const l=Math.max(0,Math.min(1,Math.log10(Math.max(mbps,.5))/3));
      note(200*Math.pow(2,l*2.5),{dur:.12,gain:.05});
    }
  }
}

// "tick every N MB" default: about one tick per second at the speed on
// screen when the mode is switched on, rounded to a tidy 1/2/5 step.

export function niceTickMB(){
  const v=Math.max(1,lastMbps||(emaHist.length?emaHist[emaHist.length-1]:0)||100);
  const p=Math.pow(10,Math.floor(Math.log10(v))), m=v/p;
  return (m<1.5?1:m<3.5?2:m<7.5?5:10)*p;
}

export function setSpeedMode(v){
  sndPrefs.speedMode=v;
  if(v==='ticks'&&!(sndPrefs.tickMB>0)){
    sndPrefs.tickMB=niceTickMB();
    uploadInputEl('ui_tickmb').value=String(sndPrefs.tickMB);
  }
  saveSndPrefs(); sndSpdUI();
}

export function sndSpdUI(){
  document.getElementById('ui_tickwrap').style.display=sndPrefs.speedMode==='ticks'?'':'none';
  document.getElementById('ui_tonewrap').style.display=sndPrefs.speedMode==='tone'?'':'none';
}

// SND QUEUE EVENTS IS GONE (§129 1b(b), 25 Aug 2026), and this is the
// last of that item: five cues recovered by diffing the QUEUE PAYLOAD
// against the previous poll. Arrival, "all done", pause/resume and
// update-available are arms in `handleLifeEvents` now, off
// `job.added` / `job.requeued`, `queue.idle`, `queue.paused` /
// `queue.resumed` and `update.available`; the duplicate-promotion cue
// went first (§282 item 18) and its own note is below.
//
// THREE OF THE FIVE HAD NO DAEMON EVENT AT ALL and this was blocked on
// building them, which is why it outlived the other five seen-sets by
// two days. `commit_to_queue` in particular emitted nothing, so moving
// arrival onto `job.added` alone would have SILENCED the chime a manual
// retry gets - a retry never goes near `enqueue`. Do not move a cue
// here onto an event that covers only some of its doors: losing a chime
// is exactly the failure this item was about.
//
// WHAT IT BOUGHT, beyond one mechanism instead of two: the arrival and
// "all done" cues used to sit out ENTIRELY while the queue was windowed
// (`partial` -> `added=[]`), because a row falling off the end of a
// page is not a row that left the queue. A sequence ring has no such
// blind spot, and a page showing 50 of 300 rows now hears every one.
// The update chime also stopped re-announcing itself on every reload:
// its "already told them" memory was per-PAGE, and the ring's cursor is
// the daemon's.
//
// What is left here is poll-driven because it is genuinely about the
// POLL: `wasOffline` is whether the last fetch reached the daemon,
// which no daemon event could ever carry.

export let wasOffline=false, lastCompleteAt=0;

export function _set_wasOffline(__v){ return (wasOffline = __v); }


// The visual attention ring on the update chip, which is a different
// question from the CHIME and is why the two were never one variable:
// the sound is gated on the sound setting, the ring must fire
// regardless. It stays a page-local memory off the queue payload
// because it is drawn from a STATE - an update IS available - where the
// chime is the MOMENT one was discovered, and that moment is
// `update.available` on the event ring since §129 1b(b).

export let updAttnFor='';

export function _set_updAttnFor(__v){ return (updAttnFor = __v); }


// The version the chip is currently advertising, so the container recipe
// can title itself with it without re-reading the queue.

export let updVersion='';

export function _set_updVersion(__v){ return (updVersion = __v); }


// THE DUPLICATE-PROMOTION CUE USED TO LIVE HERE and does not any more
// (§282 item 18, 24 Aug 2026). It was Truth-audit I's: remember which
// rows sat at Duplicate priority last poll, and toast when one stopped
// doing so, because a held alternative is auto-promoted the moment the
// original fails and the queue silently gained a running download the
// user never asked to start.
//
// It is now `job.switched` in `handleLifeEvents`, which is the same
// migration §129 1b(b) made for `delete_kept`, `watch_picked`,
// `auto_retried`, `giveup_tripped` and `watch_upgraded` - this was the
// last cue in that family still recovered by diffing a queue snapshot,
// and every reason those moved applies here harder:
//
//   * IT COULD NOT NAME WHAT WAS ABANDONED. The diff sees one row
//     changing priority, so the sentence could only say "the copy it
//     was held behind failed" - never WHICH release, and never why.
//     The event carries `replaces_name` and `reason`, which is the
//     whole of what item 18 was asked for.
//   * IT NEEDED TO HAVE SEEN THE ROW HELD. A page that loaded after
//     the promotion, or one whose spare sat below the queue window,
//     has no previous set to diff and says nothing at all.
//   * IT COULD NOT SEE THE HUNT. §282 section C's replacement is a row
//     that was never in the queue, let alone held at Duplicate, so the
//     one switch the user did least to ask for was structurally
//     invisible to this cue.
//   * IT COULD NOT TELL THE DOORS APART. A user who clicks "Switch to
//     this copy" got this same sentence a second after their own
//     confirmation, clobbering it; `by` answers that and a diff cannot.
//   * IT FIRED ON THINGS THAT WERE NOT SWITCHES. Any hand-edit of a
//     held row's priority in the queue UI leaves Duplicate, and was
//     told "the copy it was held behind failed" about a copy that had
//     not.
//
// And it ran AFTER `handleLifeEvents` in the tick (see the call order
// where the poll lands), so leaving it in place would have overwritten
// the event's own sentence on the two doors it could see. Do not
// reintroduce a snapshot diff beside the event: the toast element holds
// one message, and the later writer wins.
// Same permission dance as setNotify above: switching this on without
// asking the browser leaves a preference that can never fire.

export async function setErrPopup(cb){
  if(cb.checked){
    const p = typeof Notification!=='undefined' ? await Notification.requestPermission() : 'denied';
    if(p!=='granted'){ cb.checked=false; toast(t('toast.notifyBlocked','Notifications are blocked by the browser.'), true); return; }
  }
  sndPrefs.popupErr=cb.checked; saveSndPrefs();
}

export function playChime(){ snd('complete'); }


// Drag-and-drop / file-picker NZB upload → mode=addfile (multipart).
// THE BOX HOLDS ONE MESSAGE, AND THE LAST WRITER USED TO WIN OUTRIGHT.
// Every call cleared the element and reset one timer, so two toasts in
// the same tick meant the first was destroyed without ever having been
// painted - not shortened, never shown at all.
//
// That is the RIGHT answer for a caller answering a click: the newest
// thing the user did is the news, and `toast()` below still behaves
// exactly that way for the couple of hundred callers of that shape. It
// is the wrong answer for `handleLifeEvents`, which walks a whole batch
// of daemon events and can legitimately have several sentences to say -
// two jobs failing into held spares in one poll interval is two
// `job.switched` and one visible box, a completion racing a failover is
// two more, and a tab that slept past a busy stretch drains its entire
// backlog into whichever line happened to be last. Those are the
// batches `toastRun()` exists for; its policy is at its own definition.

export let toastH, toastRunQ=[], toastMore=0;

// A single message keeps the lifetime it has always had. A RUN trades
// some of it for the second and third sentence: three boxes at
// TOAST_RUN_MS plus two gaps is about eight and a half seconds, which
// is the ceiling on how stale the last line of a run can be.

export const TOAST_MS=3500, TOAST_RUN_MS=2600, TOAST_GAP=260, TOAST_RUN_MAX=3;

// An UNDO gets longer than an announcement does. 3.5 s is the right
// lifetime for news the user only has to read; it is the wrong one for
// the only way back from something they just did, because reading the
// sentence and deciding to reverse it both have to fit inside it. Only
// the labelled `{fn,label}` form takes this - a bare `go` is still the
// "- details" affordance and keeps the lifetime it has always had.

export const TOAST_ACT_MS=8000;

// `go` makes the box a way IN rather than just an announcement: a
// failure toast that says one clause has to be able to hand the user the
// drawer holding the rest, or the full diagnostic is only reachable by
// hunting the row down afterwards. Optional - most toasts have nowhere
// to go, and those stay exactly as inert as before.
//
// GH #86: it is also where an UNDO lives. A confirm() only earns its
// block when the action behind it cannot be taken back; the answer for
// the ones that can is to act, say so, and offer the way back on the
// sentence that says so. So `go` takes `{fn, label}` as well as a bare
// function - same one action reached the same two ways, its own word on
// it instead of "- details", and the longer TOAST_ACT_MS lifetime. The
// bare-function form is untouched down to the millisecond, which is what
// keeps the couple of hundred existing callers out of this diff.

export function toast(msg, bad, go){
  // A direct toast is the user's own news and outranks a batch that is
  // still playing: drop the remainder rather than making them sit
  // through it to see the answer to what they just clicked.
  //
  // And a REFUSED click sounds refused. This is the direct-click path
  // only - toastRun's batched daemon news goes through toastShow below
  // and keeps its own event sounds - so one hook here covers every
  // "could not move the item" and "nothing to change" on the page,
  // without a second buzz landing on top of the `failed` chime.
  if(bad){ actSnd('refuse'); popupErr(msg); }
  toastRunQ=[]; toastMore=0;
  toastShow(msg, bad, go, toastGoFn(go)&&go.label?TOAST_ACT_MS:TOAST_MS);
}

// The one place that reads either shape of `go`, so every caller below
// asks it rather than testing for a function itself.

export function toastGoFn(go){
  if(typeof go==='function') return go;
  return (go && typeof go.fn==='function') ? go.fn : null;
}

// Strip the click-through affordance. Run before every render, and again
// the moment the box goes dark - `role="button"` and a tab stop on an
// INVISIBLE element is a stop that leads nowhere, and the attributes
// used to outlive the box they belonged to: they came off only when the
// NEXT toast rendered, which on a quiet page is never, so the last
// failure of the session left a permanent invisible tab stop over the
// dashboard.

export function toastInert(el){
  el.onclick=null; el.onkeydown=null; el.classList.remove('clickable');
  el.removeAttribute('role'); el.removeAttribute('tabindex');
}

// The renderer. Everything that puts words in the box goes through here
// so that the two NODES below cannot be lost by a caller that only
// wanted a different lifetime.

export function toastShow(msg, bad, go, ms){
  // Error-vs-info was border colour alone; the hidden prefix makes it
  // real for screen readers (the live region reads it) without changing
  // the visible text.
  const el=document.getElementById('toast');
  el.textContent='';
  if(bad){
    const sr=document.createElement('span');
    sr.className='sr-only'; sr.textContent=t('a11y.error','Error:')+' ';
    el.appendChild(sr);
  }
  el.appendChild(document.createTextNode(msg));
  // textContent for the message, always: these carry release names and
  // server errors from outside. The affordance is a separate node.
  toastInert(el);
  const gofn=toastGoFn(go);
  if(gofn){
    const more=document.createElement('span');
    // The WORDS on the affordance, named rather than inlined so that the
    // two things about them can be asserted apart: a caller's own label
    // when it gave one, the details wording otherwise. Inlined into the
    // assignment below, a reflection test could not tell "the label
    // stopped reaching the text" from "the space went missing" - it read
    // `go.label` off the className line and passed over the first
    // (`every_toast_goes_through_the_one_renderer`, negative control 3).
    const word=(go&&go.label)||t('toast.details','- details');
    // A labelled action brings its own word and looks like a control:
    // the default reads as a continuation of the sentence ("- details"),
    // where "Undo" is something to press.
    more.className=(go&&go.label)?'toastact':'dim';
    more.style.marginInlineStart='6px';
    // Leading space in the NODE, not just the margin: the live region
    // reads textContent, and without it a screen reader hears the last
    // word of the message run into the affordance ("errors- details").
    more.textContent=' '+word;
    el.appendChild(more);
    el.classList.add('clickable'); el.setAttribute('role','button'); el.setAttribute('tabindex','0');
    // Following the box ENDS the run. The user has just left for a
    // history drawer, and the rest of the batch popping up over it
    // seconds later is a box talking past whatever they went to read.
    const follow=()=>{ el.classList.remove('on'); toastInert(el); clearTimeout(toastH); toastRunQ=[]; toastMore=0; gofn(); };
    el.onclick=follow;
    // ONE action, reached two ways. A box that claims `role="button"`
    // and takes a tab stop has to answer Enter and Space, or the stop
    // leads nowhere - which is worse than not being focusable at all.
    // That argument is already written down at the layout drag handle
    // in `renderCards`, and this was the last `role="button"` in either
    // page still relying on a click alone: every other one is either
    // handled on the element or by a delegated Enter/Space listener
    // (the queue tbody's, and the wall's over `#wall`/`#strips`).
    el.onkeydown=e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); follow(); } };
  }
  el.classList.toggle('toastbad', !!bad);
  el.classList.add('on'); clearTimeout(toastH); toastH=setTimeout(toastNext, ms);
}

// End of one message. With nothing pending this is exactly the old
// behaviour - the box fades and that is that.
//
// With a run pending it fades FIRST and brings the next message up after
// a short dark gap, rather than swapping the words under the reader. The
// gap is the fade the CSS already has and it earns its place twice: a
// run reads as several notices instead of as one box that keeps changing
// its mind, and a click that lands during the swap goes to the page
// underneath (the box is click-through whenever it is off) instead of to
// a destination that has just been replaced by a different one.

export function toastNext(){
  const el=document.getElementById('toast');
  el.classList.remove('on'); toastInert(el);
  if(!toastRunQ.length && !toastMore) return;
  toastH=setTimeout(()=>{
    const n=toastRunQ.shift();
    if(n){ toastShow(n.msg, n.bad, n.go, TOAST_RUN_MS); return; }
    const k=toastMore; toastMore=0;
    // No destination on this one, deliberately: it stands for several
    // messages with several different rows behind them, and a box that
    // picks one of them at random is worse than a box that picks none.
    toastShow(tn('toast.more',k,'and {n} more notice','and {n} more notices'), false, null, TOAST_RUN_MS);
  }, TOAST_GAP);
}

// Play a whole batch of notices. `handleLifeEvents` is the caller.
//
// THE POLICY, AND WHY IT IS THIS ONE. Three shapes were on the table: a
// plain queue that shows everything in turn, a per-kind collapse ("3
// downloads completed", the `kept[]` pattern generalised), and a cap
// with an overflow count. This is the third with the first inside it,
// and the reasons are properties of these particular messages:
//
//   * THE NAMES ARE MOST OF THE VALUE. Nearly every sentence here
//     carries a release name, and "2 downloads switched to another
//     copy" throws away the only part of it anyone can act on. For the
//     case this is actually about - two or three events landing in one
//     poll - there is no reason to lose them, so they are played whole.
//   * A DESTINATION CANNOT BE MERGED. `job.failed` and the switch arm
//     hand the box a `go` that opens one specific history row. A
//     collapsed sentence stands for N rows and can only offer one of
//     them or none, so collapsing would quietly disarm the
//     click-through on exactly the two kinds that have one. Playing the
//     messages separately keeps every destination on its own sentence,
//     which is why click-bearing toasts need no exemption from any of
//     this - nothing is ever merged.
//   * A DRAINED BACKLOG MUST NOT BECOME A SLIDESHOW. The daemon's event
//     ring holds 512, so a tab that slept can come back to dozens at
//     once, and a queue that played all of them would still be
//     narrating something that happened four minutes ago. Hence the
//     cap, and hence the last slot going to a count of what was not
//     shown rather than to more of the same.
//
// IMPORTANCE, NOT ARRIVAL, decides which sentences get the slots. The
// caller sorts before calling: a red failure and "picked up a file from
// the watch folder" are not equally worth the one box there is.

export function toastRun(list){
  if(!list.length) return;
  // A run still in flight is not thrown away when the next poll brings
  // news: its unplayed remainder is COUNTED into the overflow. The newer
  // batch takes the box, because it is newer news - but the page never
  // goes on to claim that was all that happened.
  let more=toastRunQ.length+toastMore;
  toastRunQ=[]; toastMore=0;
  // Leave a slot for the overflow line itself whenever there is going
  // to be one, so a run is never longer than TOAST_RUN_MAX boxes.
  const room=(more||list.length>TOAST_RUN_MAX)?TOAST_RUN_MAX-1:TOAST_RUN_MAX;
  const show=list.slice(0,room);
  more+=list.length-show.length;
  toastRunQ=show.slice(1); toastMore=more;
  // One notice and nothing carried over is the old single-toast case,
  // down to the lifetime.
  if(!toastRunQ.length && !more){ toast(show[0].msg, show[0].bad, show[0].go); return; }
  toastShow(show[0].msg, show[0].bad, show[0].go, TOAST_RUN_MS);
}

// Open a history row's drawer from anywhere - the toast click-through,
// and the watch-folder strip. Scrolls it into view: the row is usually
// below the fold on a page with a busy queue.

export function openHistDrawer(id){
  setView('dash');
  const tr=document.querySelector(`#hist tbody tr.item[data-id="${CSS.escape(id)}"]`);
  if(!tr) return false;
  if(!tr.classList.contains('open')) toggleHistRow(tr);
  tr.scrollIntoView({block:'center',behavior:MOTION_OFF?'auto':'smooth'});
  return true;
}

// ---- Add-NZB options (TODO §181) --------------------------------------
// The ask was "a pop up like sab so that i can direct the files to any
// folder i wish". The folder IS the category here: `move_dest_root`
// resolves a destination from the category and from nothing else, and
// there is no per-job destination field to send. So this picks the
// category - and NAMES the folder that category resolves to, because a
// bare category select would not have answered the question that was
// asked.
//
// Everything it collects is a parameter `m_addfile` already accepted and
// this page simply never sent: cat, priority, password.

export let adResolve=null, adCfg=null;

export function adEnabled(){ return localStorage.nzbfastAddAsk!=='0'; }


// The destination map, read once per page load. Only the dialog needs
// it, so it is fetched on first open rather than on every poll.

export async function adLoadCfg(){
  if(adCfg) return adCfg;
  const empty={dests:new Map(), move:'', out:''};
  try{
    const c=((await api('get_config')).config||{}).nzbfast||{};
    // `move_completed_cats` is a `name=path` list, split on , and ; -
    // the same separators parse_cat_dests uses, which is why catFileCheck
    // refuses either character inside a folder.
    const dests=new Map();
    String(c.move_completed_cats||'').split(/[,;]/).forEach(pair=>{
      const i=pair.indexOf('=');
      if(i<0) return;
      const n=pair.slice(0,i).trim(), v=pair.slice(i+1).trim();
      if(n&&v) dests.set(n, v);
    });
    adCfg={dests, move:c.move_completed||'', out:c.out_dir||''};
  }catch(_){ adCfg=empty; }
  return adCfg;
}

// The same five-way resolution `history.rs` does for a completed job.
// Kept in that order deliberately: a per-category override IS that
// category's root, so the category component is NOT repeated inside it.

export function adDestPath(cat){
  const c=adCfg||{dests:new Map(), move:'', out:''};
  const over=cat?c.dests.get(cat):null;
  if(over) return over;
  if(c.move) return cat?adJoin(c.move,cat):c.move;
  if(c.out) return cat?adJoin(c.out,cat):c.out;
  return '';
}

// fsJoin's rule, on a path we did not navigate to: infer the separator
// from the path itself so a Windows destination stays backslashed.

export function adJoin(dir,name){
  const sep=dir.includes('\\')&&!dir.includes('/')?'\\':'/';
  return dir.endsWith(sep)?dir+name:dir+sep+name;
}

export function adDest(){
  const el=document.getElementById('addest');
  if(!el) return;
  const path=adDestPath(fieldEl('adcat').value);
  // No download folder configured yet is a real state on a fresh
  // install: say nothing rather than pointing at an empty string.
  mountMarkup(el, path
    ? t('add.dest','Finished files land in {path}',{path:`<b>${esc(path)}</b>`})
    : '');
}

// Opens the dialog and resolves to {cat, prio, pw}, or to null if the
// user backed out - a cancel adds NOTHING, which is the only reading of
// Cancel that is safe when the whole point was choosing a destination.

export function adAsk(nzbs){
  const cat=document.getElementById('adcat'), prio=document.getElementById('adprio');
  mountMarkup(document.getElementById('adfiles'), nzbs.map((f,i)=>`<div title="${escA(f.name)}">${esc(f.name)}<div class="dim" id="adchk${i}" data-s="font-size:var(--fs-sm);margin:1px 0 5px"></div></div>`).join(''));
  // The last pick is offered again: someone filing a run of episodes
  // should not re-choose "tv" twenty times. Safe to remember because the
  // dialog SHOWS it and waits - nothing is filed without a confirmation.
  const want=localStorage.nzbfastAddCat||'';
  mountMarkup(cat, `<option value="">${esc(t('drawer.nocat','none'))}</option>`
    +(selCats||[]).map(c=>`<option value="${escA(c)}"${c===want?' selected':''}>${esc(c)}</option>`).join(''));
  mountMarkup(prio, [['',t('add.prio.def','Default')],['2',t('prio.force','Force')],
      ['1',t('prio.high','High')],['0',t('prio.normal','Normal')],['-1',t('prio.low','Low')],
      ['-2',t('set.disk.cats.prio.paused','add paused')]]
    .map(([v,l])=>`<option value="${v}">${esc(l)}</option>`).join(''));
  uploadInputEl('adpw').value='';
  uploadInputEl('adskip').checked=false;
  document.getElementById('adtitle').textContent=
    nzbs.length>1 ? tn('add.title.n',nzbs.length,'Where should this download go?',
                       'Where should these {n} downloads go?')
                  : t('add.title','Where should this go?');
  document.getElementById('addest').textContent='';
  document.getElementById('adov').classList.add('on');
  modalOpen(document.getElementById('admodal'), cat);
  // The category list and the destination map both arrive late; the
  // dialog is usable from the first frame and fills in behind.
  if(selCats===null){
    _set_selCats([]);
    api('get_cats').then(j=>{
      _set_selCats((j.categories||[]).filter(c=>c!=='*'));
      if(adResolve) adAskRefill(want);
    }).catch(()=>{ _set_selCats(null); });
  }
  adLoadCfg().then(()=>{ if(adResolve) adDest(); });
  const p=new Promise(res=>{ adResolve=res; });
  // §303: the availability check fills in behind, like the category
  // list and the destination - the dialog never waits on it and the
  // answer never gates the Add button.
  adPreview(nzbs);
  return p;
}

// §303: ask the daemon what the post looks like out there BEFORE the
// grab - the same verdict the queue row's pre-flight badge carries,
// with nothing enqueued (mode=nzb_preview is a dry run). ALTHUNT's
// cache rule holds here too: a render reads this cache, and only the
// user's own drop ever starts a probe - a probe spends provider round
// trips, so nothing here may fire off a re-render. Keyed by the file's
// own identity; the daemon holds its own cache keyed by post identity,
// so a re-ask that does slip through costs one HTTP round trip and no
// provider traffic.

export const ADPREV=new Map();

export async function adPreview(nzbs){
  for(let i=0;i<nzbs.length&&i<5;i++){
    // Dialog closed: the answer has nowhere to go, so stop spending.
    if(!adResolve) return;
    const f=nzbs[i], ck=f.name+'\0'+f.size+'\0'+f.lastModified;
    const hit=ADPREV.get(ck);
    if(hit){ adChkShow(i, hit); continue; }
    adChkShow(i, {wait:true});
    let v=/** @type {{reason?:string,health?:any}} */({reason:'unknown'});
    try{
      const fd=new FormData(); fd.append('nzbfile', f, f.name);
      const r=await fetch('/api?mode=nzb_preview',
        {method:'POST', body:fd, headers: authHeaders(key, false)});
      const j=await r.json().catch(()=>({}));
      if(j.status&&j.checked&&j.health) v={health:j.health};
      else if(j.status&&!j.checked) v={reason:j.reason||'unknown'};
    }catch(_){}
    // Only a real verdict is worth remembering: a daemon that was busy
    // or offline may well answer by the next open.
    if(v.health){ if(ADPREV.size>64) ADPREV.clear(); ADPREV.set(ck, v); }
    adChkShow(i, v);
  }
}

export function adChkShow(i, v){
  const el=document.getElementById('adchk'+i);
  if(!el) return;
  const r=adChkText(v);
  el.className=r.c;
  el.textContent=r.s;
}

// The verdict as one compact sentence. Counts, never percentages - the
// same honesty rule every health surface follows - and the two bad
// answers both say adding still works, because this check is advisory
// exactly like the queue badge it mirrors.
//
// The hard "no" sentence additionally requires the RED bucket - the
// daemon's own age gate, GONE_MIN_AGE_DAYS on the wire as the bucket
// colour. `completable` is deliberately age-blind (an honest projection
// of the sample at any age; release-eve sweep S4, settled arm-level in
// altcand::terminal_reason), so every surface whose COPY asserts loss
// waits out propagation itself: a "no" on an amber bucket is a post
// that may simply still be settling in, and it gets the soft sentence.

export function adChkText(v){
  if(v.wait) return {c:'dim', s:t('add.check.wait','Checking availability…')};
  const h=v.health;
  if(!h){
    return v.reason==='downloading'
      ? {c:'dim', s:t('add.check.busy','Availability not checked - your connections are busy with a download.')}
      : {c:'dim', s:t('add.check.unavail','Availability could not be checked right now.')};
  }
  const n={sampled:h.sampled, absent:h.absent};
  return h.completable==='yes'
    ? {c:'ok', s:t('add.check.yes','Looks complete: all {sampled} sampled articles answered.',n)}
    : h.completable==='with-recovery'
    ? {c:'ok', s:t('add.check.rec','Repairable: {absent} of {sampled} sampled articles are missing, within what its repair data covers.',n)}
    : (h.completable==='no'&&h.bucket==='red')
    ? {c:'bad', s:t('add.check.no','Unlikely to finish: {absent} of {sampled} sampled articles are gone - more than its repair data can rebuild. You can still add it.',n)}
    : {c:'warn', s:t('add.check.doubt','Not sure yet: {absent} of {sampled} sampled articles are missing. A post still settling in looks like this - nzbfast keeps checking after you add it.',n)};
}

// The category list landed after the dialog opened: re-render the select
// without disturbing a choice the user has already made in it.

export function adAskRefill(want){
  const cat=fieldEl('adcat');
  const cur=cat.value||want;
  mountMarkup(cat, `<option value="">${esc(t('drawer.nocat','none'))}</option>`
    +(selCats||[]).map(c=>`<option value="${escA(c)}"${c===cur?' selected':''}>${esc(c)}</option>`).join(''));
  adDest();
}

export function adFinish(val){
  const r=adResolve; adResolve=null;
  document.getElementById('adov').classList.remove('on');
  modalClose(document.getElementById('admodal'));
  if(r) r(val);
}

export function adCancel(){ adFinish(null); }

export function adOk(){
  const cat=fieldEl('adcat').value;
  const prio=fieldEl('adprio').value;
  const pw=uploadInputEl('adpw').value;
  localStorage.nzbfastAddCat=cat;
  // "Stop asking" is per-browser, like the drop-zone layout, and the
  // Settings row that turns it back on is kept in step here so the two
  // can never disagree.
  if(uploadInputEl('adskip').checked){
    localStorage.nzbfastAddAsk='0';
    const sw=uploadInputEl('ui_addask');
    if(sw) sw.checked=false;
    toast(t('toast.addask.off','Downloads will go to their usual folder from now on. Settings › Interface turns the question back on.'));
  }
  adFinish({cat, prio, pw});
}

export async function uploadNzbs(files, stream){
  const nzbs=[...files].filter(f=>/\.nzb$/i.test(f.name));
  if(!nzbs.length){ toast(t('toast.onlynzb','Only .nzb files can be added.'), true); return; }
  // §181: ask before adding. Not for the player hand-off - that drop is
  // a "watch this now" gesture whose priority is already decided.
  let opt={cat:'',prio:'',pw:''};
  if(!stream && adEnabled()){
    const got=await adAsk(nzbs);
    if(!got) return;
    opt=got;
  }
  return uploadNzbsWith(nzbs, stream, opt);
}

// Split out of uploadNzbs so the key-expired retry below re-sends the
// SAME choices instead of re-opening the dialog over them.

export async function uploadNzbsWith(nzbs, stream, opt){
  let ok=0, held=0;
  for(const [i, f] of nzbs.entries()){
    try{
      const fd=new FormData(); fd.append('nzbfile', f, f.name);
      // The archive password rides the multipart body (serve/http.rs
      // merges its fields into params), never the query string - the
      // same logs/history/Referer exposure set_password's fix closed.
      if(opt.pw) fd.append('password', opt.pw);
      // Stream mode (M11 hot box): first file jumps the queue at Force
      // priority and the response's .m3u hands off to the OS player -
      // same navigation the wall's ▶ Play uses. Any extra files in the
      // same drop are queued normally.
      const wantStream = stream && ok===0;
      toast(wantStream?t('toast.streaming','Testing {name}…',{name:f.name}):t('toast.uploading','Uploading {name}…',{name:f.name}));
      const sent=key;
      // Only what the user actually chose is sent: an omitted
      // `priority` is -100 daemon-side, which is "not specified" and
      // lets the category's own default priority stand.
      const q=`mode=addfile${wantStream?'&stream=1':''}`
        +(opt.cat?`&cat=${encodeURIComponent(opt.cat)}`:'')
        +(opt.prio!==''?`&priority=${encodeURIComponent(opt.prio)}`:'');
      const hdrs=authHeaders(sent, false);
      const r=await fetch(`/api?${q}`,
        {method:'POST',body:fd,headers: hdrs});
      const j=await r.json().catch(()=>({}));
      // AIU-24: a refusal retries from THIS file, not the first - the
      // files before it were already added, and re-sending them queued
      // duplicates. A dead session retries under the key first, and a
      // fresh launch-URL key is adopted silently, as api() does, before
      // anybody is asked for anything. A stream request only streams the
      // first file of the drop, so a retry past it is a plain add.
      if(signInIfAsked(j)) return;
      if(authFail(j)){
        const rest=nzbs.slice(i), again=stream&&ok===0;
        if(sessionLapsed(hdrs)) return uploadNzbsWith(rest, again, opt);
        if(urlKey && urlKey!==sent){
          const uk=urlKey; _set_urlKey('');
          adoptKey(uk);
          return uploadNzbsWith(rest, again, opt);
        }
        if(await ensureKey(sent)) return uploadNzbsWith(rest, again, opt);
        return;
      }
      if(j.status){
        ok++;
        // Truth-audit I: a job the daemon parked as a held ALTERNATIVE
        // has NOT joined the queue to run - it waits, paused, until the
        // copy already downloaded or queued fails. "Added to the queue"
        // was said either way, and the row then sat there doing nothing
        // with no explanation the user had asked for.
        held+=(j.held||[]).length;
        // Instant feedback for this page's own drops - the API answer
        // is here now and the poll that carries the daemon's own
        // `job.added` is up to a second away. Claim the ids so that
        // event does not chime a second time.
        snd('added'); say('added', t('say.added','Download added: {name}.',{name:sayShort(f.name)}));
        (j.nzo_ids||[]).forEach(id=>addedSaid.add(id));
        if(wantStream&&j.m3u){ toast(t('toast.handoff','Handing playback to your player…')); m3uHandoff(j.nzo_ids[0]); }
      }
      else toast(`${f.name}: ${tErr(j.error)||t('err.rejected','rejected')}`, true);
    }catch(e){ toast(`${f.name}: ${e.message}`, true); }
  }
  if(ok&&!stream){
    toast(held>=ok
      // Deliberately number-free, so it reads right for one drop or
      // twenty and needs no plural forms in 27 catalogues.
      ? t('toast.addedHeld','Added, but held as a duplicate of something you already have: it waits, paused, until that copy fails. Use ⏫ on the row to download it anyway.')
      : tn('toast.added',ok,'Added {n} download to the queue.','Added {n} downloads to the queue.')
        +(held?' '+tn('toast.addedHeldSome',held,
            '{n} of them is held as a duplicate.','{n} of them are held as duplicates.',{}):''));
  }
  if(ok) tick();
}

export const _dz=document.getElementById('drop');

export let _dragN=0;

// Which zone the cursor is over. Hit-tests the zones' real boxes rather
// than splitting the window at the midpoint: that made "stream" mean the
// right half, which needed an RTL special case and would need two more
// for the top/bottom and lopsided layouts. Geometry needs none of them.
// A drop in the gap between the two counts as Add, the safe one.

export function _dzSide(e){
  const r=document.getElementById('dzStream').getBoundingClientRect();
  return e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom;
}

export function _dzHot(streamSide){
  document.getElementById('dzAdd').classList.toggle('hot', !streamSide);
  document.getElementById('dzStream').classList.toggle('hot', streamSide);
}

// Per-browser drop-zone layout (Settings → Interface).

export function applyDropLayout(){
  const lay=localStorage.nzbfastDropLayout||'lr', em=localStorage.nzbfastDropEmphasis||'eq';
  _dz.classList.remove('lay-lr','lay-tb','em-eq','em-add','em-test');
  _dz.classList.add('lay-'+(lay==='tb'?'tb':'lr'), 'em-'+(['add','test'].includes(em)?em:'eq'));
}

// The overlay only ever appears mid-drag, so choosing a layout in Settings
// would otherwise be guesswork: flash it for a moment instead.

export let _dzPreviewH;

export function previewDrop(){
  _dz.classList.add('on');
  clearTimeout(_dzPreviewH);
  _dzPreviewH=setTimeout(()=>{ if(!_dragN) _dz.classList.remove('on'); }, 1400);
}


// A dropped FOLDER arrives as one directory entry, not as its contents, so
// the old handler saw a name with no .nzb on it and said "Only .nzb files
// can be added". Walk it instead. webkitGetAsEntry() must be called while
// the drop event is still live - the items list is emptied the moment we
// await - so the caller collects entries synchronously and hands them here.

export async function _walkEntries(entries){
  const out=[];
  const walk=async(entry, depth)=>{
    if(!entry || depth>8) return;              // a symlink loop is not our problem to solve twice
    if(entry.isFile){
      const f=await new Promise(res=>entry.file(res,()=>res(null)));
      if(f) out.push(f);
    }else if(entry.isDirectory){
      const rd=entry.createReader();
      // readEntries hands back a batch at a time (typically 100) and
      // signals the end with an empty one; a single call silently
      // truncates a folder of 150 NZBs to 100.
      for(;;){
        const batch=await new Promise(res=>rd.readEntries(res,()=>res([])));
        if(!batch.length) break;
        for(const c of batch) await walk(c, depth+1);
      }
    }
  };
  for(const e of entries) await walk(e, 0);
  return out;
}


// Expand a .zip of NZBs in the browser. No library: the page ships with no
// external dependencies, and the platform already has the hard part -
// DecompressionStream('deflate-raw') is the same inflate the browser uses
// for gzip. Reads the central directory rather than scanning for local
// headers, so entry names and sizes come from the authoritative copy.

export async function _zipNzbs(file){
  const buf=await file.arrayBuffer();
  if(buf.byteLength<22) throw new Error('truncated');
  const dv=new DataView(buf), u8=new Uint8Array(buf);
  // End of central directory, scanned backwards over the comment field.
  let eo=-1;
  for(let i=buf.byteLength-22, stop=Math.max(0,buf.byteLength-22-65535); i>=stop; i--)
    if(dv.getUint32(i,true)===0x06054b50){ eo=i; break; }
  if(eo<0) throw new Error('no central directory');
  const count=dv.getUint16(eo+10,true);
  let off=dv.getUint32(eo+16,true);
  // Zip64 parks 0xFFFFFFFF here and puts the real offset in another record.
  // Say so rather than reading a wild offset.
  if(off===0xFFFFFFFF||count===0xFFFF) throw new Error('zip64');
  const out=[], dec=new TextDecoder();
  for(let k=0;k<count && off+46<=buf.byteLength;k++){
    if(dv.getUint32(off,true)!==0x02014b50) break;
    const method=dv.getUint16(off+10,true);
    const csize=dv.getUint32(off+20,true);
    const nlen=dv.getUint16(off+28,true), xlen=dv.getUint16(off+30,true), clen=dv.getUint16(off+32,true);
    const lho=dv.getUint32(off+42,true);
    const name=dec.decode(u8.subarray(off+46,off+46+nlen));
    off+=46+nlen+xlen+clen;
    if(!/\.nzb$/i.test(name) || name.endsWith('/')) continue;
    if(lho+30>buf.byteLength) continue;
    // The local header repeats the name and carries its OWN extra field,
    // which is routinely a different length from the central one.
    const lnlen=dv.getUint16(lho+26,true), lxlen=dv.getUint16(lho+28,true);
    const start=lho+30+lnlen+lxlen;
    if(start+csize>buf.byteLength) continue;
    const raw=u8.subarray(start,start+csize);
    let data;
    if(method===0) data=raw;
    else if(method===8) data=new Uint8Array(await new Response(
      new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;                              // not stored or deflated
    out.push(new File([data], name.split('/').pop(), {type:'application/x-nzb'}));
  }
  return out;
}


// One entry point for every source: a drop, the file picker, a folder, a
// zip. Returns the .nzb files to upload.

export async function _expandDropped(files){
  const out=[];
  for(const f of files){
    if(/\.zip$/i.test(f.name)){
      try{
        const inner=await _zipNzbs(f);
        if(!inner.length) toast(t('toast.zipempty','{name} has no .nzb files in it.',{name:f.name}), true);
        out.push(...inner);
      }catch(err){
        toast(t('toast.zipfail','Could not read {name} as a zip.',{name:f.name}), true);
      }
    } else out.push(f);
  }
  return out;
}

const pickNode=document.getElementById('nzbpick');

/** @type {HTMLInputElement|null} */
export const _pick=pickNode instanceof HTMLInputElement ? pickNode : null;


// ---- Installed-app extras ------------------------------------------
// Two Chromium-PWA features. Both are no-ops in a plain tab, in the mac
// wrapper, and in every browser that does not implement them: the media
// query below matches nowhere else, and the launch queue is feature
// tested. Neither adds a user-visible string.

// Window Controls Overlay: measure the two insets the stylesheet cannot.
// env(titlebar-area-x) is measured from the VIEWPORT's left edge, while
// the header lives inside a .wrap that is centred and padded, so the raw
// env over-indents the header by the .wrap's own left inset (and says
// nothing at all about the right-hand controls Windows puts there).
// getTitlebarAreaRect() is in the same coordinate space as
// getBoundingClientRect(), so the difference is the honest answer.

/**
 * @typedef {object} WcoGeometry
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 */

/**
 * @typedef {object} WindowControlsOverlay
 * @property {() => WcoGeometry} getTitlebarAreaRect
 * @property {(type: string, fn: () => void) => void} addEventListener
 */

/** @returns {{windowControlsOverlay?: WindowControlsOverlay}} */
function wcoNav(){ return /** @type {{windowControlsOverlay?: WindowControlsOverlay}} */(navigator); }

export const WCO_MQ=matchMedia('(display-mode: window-controls-overlay)');

export function wcoSync(){
  if(!WCO_MQ.matches) return;
  const r=wcoNav().windowControlsOverlay?.getTitlebarAreaRect?.();
  const wrap=document.querySelector('.wrap');
  // A zero-width rect is what Chromium reports while the overlay is off;
  // trusting it would pin the header's right margin to the full width.
  if(!r||!r.width||!wrap) return;
  const w=wrap.getBoundingClientRect(), cs=getComputedStyle(wrap);
  // The .wrap's CONTENT box, which is where the header's margins start
  // from. Reading the wrap rather than the header keeps this stable: the
  // header already carries the margins a previous pass set.
  const left=w.left+(parseFloat(cs.paddingLeft)||0);
  const right=w.right-(parseFloat(cs.paddingRight)||0);
  const st=document.documentElement.style;
  st.setProperty('--wcoL', Math.max(0, r.x-left)+'px');
  st.setProperty('--wcoR', Math.max(0, right-(r.x+r.width))+'px');
  st.setProperty('--wcoH', r.height+'px');
}


// NZBLNK links (nzblnk.info). Some boards hand out a "nzblnk:?h=..."
// link instead of an .nzb file, because the post's own names are
// scrambled and there is no file to link to yet. The link carries a
// header to look up; the daemon does the looking, in its own index
// first and then in the indexers you have set up.
//
// The same page that takes a dropped .nzb takes one of these, so there
// is nothing new to learn: paste it, or drag the link onto the window.

export function isNzblnk(s){ return /^\s*[<"']*nzblnk:/i.test(s||''); }

export async function addNzblnk(link){
  toast(t('toast.lnkLooking','Looking that link up…'));
  try{
    // The link rides a JSON POST body (the m_config door): a long
    // article-id list blows the 8 KB request line, and an nzblnk
    // password (p=) must stay out of access logs, history and any
    // Referer. apiPost carries the expired-key retry the bespoke
    // fetch here used to reimplement.
    const j=await apiPost('addnzblnk',{link:link.trim()});
    if(!j.status){
      const why = j.reason==='badlink' ? t('toast.lnkBad','That does not look like an nzblnk link.')
        : j.reason==='notfound' ? t('toast.lnkNone','Nothing found for that link. The post may be too new to have been indexed, or too old to still be on your server.')
        : j.reason==='toofast' ? t('toast.lnkFast','Too many links at once. Wait a moment and try again.')
        : (tErr(j.error)||t('err.rejected','rejected'));
      // What each indexer actually SAID. The daemon returns these and
      // the wall already renders them; here they were dropped, so an
      // expired account answering 401 was reported to the user as a post
      // that is too new or too old - a guess about someone else's server
      // standing in for the answer we were given.
      const notes=(j.notes||[]).map(n=>
        n.hint||((n.indexer?n.indexer+': ':'')+(n.skipped||n.error||''))).filter(Boolean);
      toast(notes.length?`${why} ${notes.join(' · ')}`:why, true);
      return;
    }
    (j.nzo_ids||[]).forEach(id=>addedSaid.add(id));
    snd('added'); say('added', t('say.added','Download added: {name}.',{name:sayShort(j.name||'')}));
    toast(j.partial ? t('toast.lnkPartial','Added, but parts are missing so it may not finish.')
      : t('toast.lnkAdded','Found it. Added to the queue.'));
    tick();
  }catch(e){ toast(e.message, true); }
}

// The visible link field in the Add NZB dialog plus direct paste/drop
// support across the page.

export function isHttpUrl(s){ return /^\s*https?:\/\/\S+/i.test(s||''); }

export async function addNzbUrl(url){
  const clean=url.trim();
  toast('Fetching NZB URL…');
  try{
    const j=await api('addurl', `&name=${encodeURIComponent(clean)}`, null, true);
    if(!j.status){
      toast(tErr(j.error)||t('err.rejected','rejected'), true);
      return;
    }
    const held=(j.held||[]).length;
    (j.nzo_ids||[]).forEach(id=>addedSaid.add(id));
    snd('added'); say('added', t('say.added','Download added: {name}.',{name:sayShort(clean)}));
    toast(held
      ? t('toast.addedHeld','Added, but held as a duplicate of something you already have: it waits, paused, until that copy fails. Use ⏫ on the row to download it anyway.')
      : tn('toast.added',1,'Added {n} download to the queue.','Added {n} downloads to the queue.'));
    tick();
  }catch(e){ toast(e.message, true); }
}

export function nzbModalOpen(){
  const ov=document.getElementById('nzbov'), box=document.getElementById('nzbmodal'), inp=document.getElementById('addLink');
  if(!ov||!box) return;
  if(inp instanceof HTMLInputElement) inp.value='';
  ov.classList.add('on');
  modalOpen(box, inp);
}

export function nzbModalClose(){
  const ov=document.getElementById('nzbov'), box=document.getElementById('nzbmodal'), inp=document.getElementById('addLink');
  if(ov) ov.classList.remove('on');
  if(box) modalClose(box);
  if(inp instanceof HTMLInputElement) inp.value='';
}

export function nzbModalPick(){
  nzbModalClose();
  if(_pick) _pick.click();
}

export function nzbModalSubmit(){
  const inp=document.getElementById('addLink');
  const v=(inp instanceof HTMLInputElement ? inp.value : '').trim();
  if(!v){ inp?.focus(); return; }
  if(isNzblnk(v)){ nzbModalClose(); addNzblnk(v); }
  else if(isHttpUrl(v)){ nzbModalClose(); addNzbUrl(v); }
  else{
    toast('Enter an http(s):// URL or nzblnk: link.', true);
    if(inp) inp.focus();
  }
}


// --- Settings view (M16): read get_config, write mode=config / server_* ---

export function init_upload(){
// ---- Voice announcements: the browser's built-in speech synthesis reads
// events aloud, naming the file ("Download complete: …"). Entirely local -
// the OS voices, no network. Gated by the master switch, its own toggle,
// and per-event 🗣 boxes; utterances trail the event's sound by a beat.
sndPrefs.sv=sndPrefs.sv||{};

if(!(sndPrefs.ttsRate>0)) sndPrefs.ttsRate=1;

if(!(sndPrefs.ttsVol>=0)) sndPrefs.ttsVol=1;

applyDropLayout();


addEventListener('dragenter', e=>{ if(!e.dataTransfer||![...e.dataTransfer.types].includes('Files'))return;
  e.preventDefault(); _dragN++; _dz.classList.add('on'); _dzHot(_dzSide(e)); });

addEventListener('dragover', e=>{ if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files')){ e.preventDefault(); if(_dz.classList.contains('on')) _dzHot(_dzSide(e)); } });

addEventListener('dragleave', ()=>{ if(--_dragN<=0){ _dragN=0; _dz.classList.remove('on'); } });

addEventListener('drop', e=>{
  if(!e.dataTransfer||![...e.dataTransfer.types].includes('Files'))return;
  e.preventDefault(); _dragN=0; _dz.classList.remove('on');
  const dt=e.dataTransfer, stream=_dzSide(e);
  // Both of these must be read NOW: dataTransfer is neutered after the
  // handler returns, so anything read post-await comes back empty.
  const entries=[...(dt.items||[])].map(it=>it.webkitGetAsEntry?it.webkitGetAsEntry():null).filter(Boolean);
  const flat=[...dt.files];
  (async()=>{
    const picked=entries.length ? await _walkEntries(entries) : flat;
    const files=await _expandDropped(picked);
    nzbModalClose();
    if(files.length) uploadNzbs(files, stream);
    else if(!picked.length) toast(t('toast.onlynzb','Only .nzb files can be added.'), true);
  })();
});

if(_pick) _pick.addEventListener('change', async ()=>{
  const pick=_pick;
  if(pick.files.length){ const f=await _expandDropped([...pick.files]); if(f.length) uploadNzbs(f); }
  pick.value='';
});

addEventListener('click', e=>{
  if(!(e.target instanceof Element)) return;
  if(e.target.closest('#addNzbBtn')) nzbModalOpen();
  else if(e.target.classList.contains('idlepick')) _pick?.click();
});

wcoSync();

WCO_MQ.addEventListener('change', wcoSync);

// Fires on every window resize and whenever the overlay is toggled - the
// controls keep their size, so their share of the strip changes with the
// width and the measurement above has to be redone.
wcoNav().windowControlsOverlay?.addEventListener?.('geometrychange', wcoSync);

// A resize that does not change the overlay geometry still moves the
// centred .wrap under it, so re-measure on the window too.
addEventListener('resize', wcoSync);


// .nzb file handling. The manifest registers the installed app for the
// type; Chromium then hands the opened files to this consumer instead of
// navigating to them. They go through the SAME uploadNzbs() the file
// picker and the drop target use, so the API key, the expired-key retry,
// the "ask where this goes" panel and every toast come along for free.
/**
 * @typedef {object} LaunchFileHandle
 * @property {() => Promise<File>} getFile
 */

/**
 * @typedef {object} LaunchParamsLike
 * @property {LaunchFileHandle[]} [files]
 */

/**
 * @typedef {object} LaunchQueueLike
 * @property {(consumer: (params: LaunchParamsLike) => void|Promise<void>) => void} setConsumer
 */

/**
 * @typedef {object} LaunchParamsConstructor
 * @property {{files?: unknown}} prototype
 */

const launchApi=/** @type {{launchQueue?: LaunchQueueLike, LaunchParams?: LaunchParamsConstructor}} */(window);

if(launchApi.launchQueue && launchApi.LaunchParams && 'files' in launchApi.LaunchParams.prototype){
  launchApi.launchQueue.setConsumer(async params=>{
    if(!params||!params.files||!params.files.length) return;
    const files=[];
    for(const h of params.files){
      // One unreadable handle must not take the rest of the launch with
      // it - a multi-select can be part stale.
      try{ files.push(await h.getFile()); }catch(e){}
    }
    if(files.length) uploadNzbs(files);
  });
}

// Paste anywhere that is not a field the user is typing into.
addEventListener('paste', e=>{
  const el=e.target;
  if(el instanceof Element && ((el instanceof HTMLElement && el.isContentEditable)
    || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName||''))) return;
  const fallbackClip=/** @type {{clipboardData?: DataTransfer}} */(window).clipboardData;
  const text=(e.clipboardData||fallbackClip)?.getData('text')||'';
  if(!isNzblnk(text)) return;
  e.preventDefault();
  addNzblnk(text);
});

// A link dragged off a board page arrives as text, not as a file, so
// the .nzb drop handler above never sees it.
addEventListener('dragover', e=>{ if(e.dataTransfer&&[...e.dataTransfer.types].includes('text/uri-list')) e.preventDefault(); });

addEventListener('drop', e=>{
  if(!e.dataTransfer||[...e.dataTransfer.types].includes('Files')) return;
  const text=e.dataTransfer.getData('text/uri-list')||e.dataTransfer.getData('text')||'';
  if(!isNzblnk(text)) return;
  e.preventDefault(); _dragN=0; _dz.classList.remove('on');
  nzbModalClose();
  addNzblnk(text);
});
}

