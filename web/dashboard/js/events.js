// What happened at (or within a sample of) the hovered moment, named and
// attributed. The tick on the graph says SOMETHING occurred; this is the
// part that says what, to which provider, in the provider's own words
// where there are any - which for a connection cap is the sentence that
// actually tells the user what to fix.
function eventsNearSample(i){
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
    return `<span style="color:${col}">${glyph}</span> ${host?host+' · ':''}${what}`
      +(e.detail?`<br><span class="dim" style="font-size:var(--fs-xs)">${esc(e.detail)}</span>`:'');
  }).join('<br>');
}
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
    const evKeyHtml=lg?`<div style="display:flex;flex-wrap:wrap;gap:2px 8px;border-top:1px solid var(--line);margin-top:5px;padding-top:4px;font-size:var(--fs-xs);color:var(--dim)">${lg.innerHTML}</div>`:'';
    tip.innerHTML=`${fmtRate(v)}${pk}${pfLine}<br><span class="dim">${ago===0?t('chart.now','now'):t('chart.ago','{n}s ago',{n:ago})}</span>`
      +near+evKeyHtml;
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
    tip.innerHTML=`CPU ${(resHist.cpu[i]||0).toFixed(0)}% · RAM ${fmtBytes(resHist.ram[i]||0)}<br>`+
      `${t('res.diskwrite.lc','disk write')} ${fmtRate(resHist.dw[i]||0)} · ${t('res.net.lc','net')} ${fmtRate(resHist.net[i]||0)}`+
      `<br><span class="dim">${ago===0?t('chart.now','now'):t('chart.ago','{n}s ago',{n:ago})}</span>`;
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
// Completion/failure alerts: a toast the moment a job lands in history
// (red with the failure reason on errors), plus an opt-in desktop
// notification (Settings → Interface). §129 1b: driven by the daemon's
// own lifecycle events (job.completed / job.failed with a seq cursor)
// instead of diffing history snapshots - the server sends nothing
// before our cursor, so a page load never replays old history.
let notifyOn=localStorage.nzbfastNotify==='on';
// Prompt-behavior mode (password_prompt: now|done|never), refreshed off
// every queue poll; and the running jobs already asked mid-download, so
// a Cancel is never re-prompted.
let pwPromptMode='done', pwLiveAsked=new Set();
// B187: the "ask at once" prompts wait their turn. askText answers any
// dialog already up as cancelled, so two jobs raising password_needed in
// one poll cancelled the first job's prompt (never asked again: it is in
// pwLiveAsked) under an identical second one, and a prompt firing while
// someone typed a speed limit or a folder name took that dialog over and
// posted the rest of their typing as a password. An automatic ask now
// opens only when no dialog is up, one at a time, and names its job.
const pwAskQueue=[];
function pwAskDrain(){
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
const addedSaid=new Set();
// TODO 101: off | low_disk | always, off the queue poll. Only
// low_disk asks per download, so only low_disk draws the button.
let eatVolMode='off';
// §73 phase 2: off | metadata-only | full, off the queue poll for the
// same reason as the two above. "off" hides the panel (the endpoint
// refuses too); "full" is the only mode that puts a player in the page.
let previewMode='metadata-only';
function maybeNotify(title, body){
  if(!notifyOn || typeof Notification==='undefined' || Notification.permission!=='granted') return;
  try{ new Notification(title, {body}); }catch(e){}
}
function handleLifeEvents(r){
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
  if(typeof r.events_seq==='number'){ dashESeq=r.events_seq; dashEHave=true; }
}
async function setNotify(cb){
  if(cb.checked){
    const p = typeof Notification!=='undefined' ? await Notification.requestPermission() : 'denied';
    if(p!=='granted'){ cb.checked=false; toast(t('toast.notifyBlocked','Notifications are blocked by the browser.'), true); return; }
  }
  notifyOn=cb.checked; localStorage.nzbfastNotify=cb.checked?'on':'off';
  if(cb.checked) toast(t('toast.notifyOn','Desktop notifications on.'));
}

// The event registry: key → toggle label + recipe. `dual` recipes take a
// direction argument (paused/resumed, lost/restored) and preview both.
const SND={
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
// ---- Voice announcements: the browser's built-in speech synthesis reads
// events aloud, naming the file ("Download complete: …"). Entirely local -
// the OS voices, no network. Gated by the master switch, its own toggle,
// and per-event 🗣 boxes; utterances trail the event's sound by a beat.
sndPrefs.sv=sndPrefs.sv||{};
if(!(sndPrefs.ttsRate>0)) sndPrefs.ttsRate=1;
if(!(sndPrefs.ttsVol>=0)) sndPrefs.ttsVol=1;
// Release names are dot-glued for machines - space them out for a voice.
function sayName(s){
  return String(s||'').replace(/\.nzb$/i,'').replace(/[._]+/g,' ')
    .replace(/\s+/g,' ').trim().slice(0,90);
}
// Spoken-name length (Settings → Sounds): a full release name is painful
// to sit through, so "short" (the default) speaks just the title - stop
// before the year or the first quality/codec token, and read an SxxEyy
// tag as "season x episode y".
function sayShort(s){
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
function speakNow(text){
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
function announce(text){
  const el=document.getElementById('live'); if(!el) return;
  // Same string twice is not a second announcement in most screen
  // readers; clearing first makes the repeat land.
  el.textContent='';
  setTimeout(()=>{ el.textContent=text; }, 60);
}
function say(ev,text){
  announce(text);
  if(!sndOn || !sndPrefs.tts || sndPrefs.sv[ev]===false) return;
  setTimeout(()=>{ try{ speakNow(text); }catch(e){} }, 400);
}
// The test line runs a realistic release name through the shortener, so
// changing the spoken-name length is audible immediately.
function ttsTest(){ try{ speakNow(t('say.complete','Download complete: {name}.',{name:sayShort('Example.Movie.Name.2024.2160p.WEB-DL.x265-DEMO')})); }catch(e){} }
function fillVoices(){
  if(typeof speechSynthesis==='undefined') return;
  const sel=document.getElementById('ui_ttsvoice');
  const vs=speechSynthesis.getVoices();
  sel.innerHTML=`<option value="">${t('set.snd.defaultvoice','default voice')}</option>`+vs.map(v=>
    `<option value="${escA(v.name)}"${v.name===sndPrefs.ttsVoice?' selected':''}>${esc(v.name)}${v.lang?' ('+esc(v.lang)+')':''}</option>`).join('');
}
function snd(name,arg){
  if(!sndOn || sndPrefs.ev[name]===false) return;
  try{ SND[name].play(arg); }catch(e){}
}
// One writer for the master switch, so the header button and the
// Settings checkbox cannot drift apart - either surface can flip it and
// both repaint. Turning sounds ON answers with the sound that MEANS on;
// turning them off answers with silence, which says it better.
function paintSndBtn(){
  const b=document.getElementById('sndBtn'); if(!b) return;
  b.setAttribute('aria-pressed', sndOn?'true':'false');
  b.classList.toggle('muted', !sndOn);
  const u=b.querySelector('#sndIcon use');
  if(u) u.setAttribute('href', sndOn?'#i-vol-on':'#i-vol-off');
}
function setSounds(on){
  sndOn=!!on; localStorage.nzbfastSounds=sndOn?'on':'off';
  const cb=document.getElementById('ui_sounds'); if(cb) cb.checked=sndOn;
  paintSndBtn();
  if(sndOn) actSnd('on');
  if(typeof syncDependentRows==='function') syncDependentRows();
}
function toggleSounds(){ setSounds(!sndOn); }
// ▶ preview: bypasses the master switch and per-event toggle (the click
// that pressed ▶ is the user gesture WebAudio needs).
function previewSnd(k){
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
function renderSndEvents(){
  // Labels translate at render time (snd.ev.<key>) - the SND registry is
  // built before the catalogue arrives, so the English there is only the
  // t() fallback; the i18n loader re-calls this once the catalogue lands.
  document.getElementById('sndEvents').innerHTML=Object.entries(SND).map(([k,v])=>
    `<div class="sndev"><label><input type="checkbox" ${sndPrefs.ev[k]===false?'':'checked'}
       onchange="sndPrefs.ev[${jsArg(k)}]=this.checked; saveSndPrefs()">${t('snd.ev.'+k, v.label)}</label>
     <button class="ghost mini" data-noblip onclick="previewSnd(${jsArg(k)})" title="${escA(t('snd.preview.title','Play this sound'))}" aria-label="${escA(t('snd.preview.title','Play this sound'))}">▶</button>
     ${v.say?`<label class="mic" title="${escA(t('snd.ev.mic.title','also announce this event by voice (needs Voice announcements on)'))}"><input type="checkbox" ${sndPrefs.sv[k]===false?'':'checked'}
       onchange="sndPrefs.sv[${jsArg(k)}]=this.checked; saveSndPrefs()">🗣</label>`:''}</div>`).join('');
}
// Audible speed: "ticks" clicks every N MB downloaded (a geiger counter
// for your line - pace IS the speed), "tone" pips every few seconds with
// pitch log-mapped to the rate (~1 MB/s low … ~1 GB/s high). Fed once per
// poll from tick(); tick bursts are spread over the poll gap on the audio
// clock so the rhythm stays even. Silent while paused or idle.
let mbAcc=0, toneAcc=0, lastSndT=0;
function speedSounds(mbps){
  const now=performance.now()/1000, dt=lastSndT?Math.min(now-lastSndT,5):0; lastSndT=now;
  if(!sndOn || paused || sndPrefs.speedMode==='off' || !dt || !(mbps>0)){ mbAcc=toneAcc=0; return; }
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
function niceTickMB(){
  const v=Math.max(1,lastMbps||(emaHist.length?emaHist[emaHist.length-1]:0)||100);
  const p=Math.pow(10,Math.floor(Math.log10(v))), m=v/p;
  return (m<1.5?1:m<3.5?2:m<7.5?5:10)*p;
}
function setSpeedMode(v){
  sndPrefs.speedMode=v;
  if(v==='ticks'&&!(sndPrefs.tickMB>0)){
    sndPrefs.tickMB=niceTickMB();
    document.getElementById('ui_tickmb').value=sndPrefs.tickMB;
  }
  saveSndPrefs(); sndSpdUI();
}
function sndSpdUI(){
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
let wasOffline=false, lastCompleteAt=0;
// The visual attention ring on the update chip, which is a different
// question from the CHIME and is why the two were never one variable:
// the sound is gated on the sound setting, the ring must fire
// regardless. It stays a page-local memory off the queue payload
// because it is drawn from a STATE - an update IS available - where the
// chime is the MOMENT one was discovered, and that moment is
// `update.available` on the event ring since §129 1b(b).
let updAttnFor='';
// The version the chip is currently advertising, so the container recipe
// can title itself with it without re-reading the queue.
let updVersion='';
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
async function setErrPopup(cb){
  if(cb.checked){
    const p = typeof Notification!=='undefined' ? await Notification.requestPermission() : 'denied';
    if(p!=='granted'){ cb.checked=false; toast(t('toast.notifyBlocked','Notifications are blocked by the browser.'), true); return; }
  }
  sndPrefs.popupErr=cb.checked; saveSndPrefs();
}
function playChime(){ snd('complete'); }

