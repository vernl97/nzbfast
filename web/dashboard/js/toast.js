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
let toastH, toastRunQ=[], toastMore=0;
// A single message keeps the lifetime it has always had. A RUN trades
// some of it for the second and third sentence: three boxes at
// TOAST_RUN_MS plus two gaps is about eight and a half seconds, which
// is the ceiling on how stale the last line of a run can be.
const TOAST_MS=3500, TOAST_RUN_MS=2600, TOAST_GAP=260, TOAST_RUN_MAX=3;
// An UNDO gets longer than an announcement does. 3.5 s is the right
// lifetime for news the user only has to read; it is the wrong one for
// the only way back from something they just did, because reading the
// sentence and deciding to reverse it both have to fit inside it. Only
// the labelled `{fn,label}` form takes this - a bare `go` is still the
// "- details" affordance and keeps the lifetime it has always had.
const TOAST_ACT_MS=8000;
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
function toast(msg, bad, go){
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
function toastGoFn(go){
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
function toastInert(el){
  el.onclick=null; el.onkeydown=null; el.classList.remove('clickable');
  el.removeAttribute('role'); el.removeAttribute('tabindex');
}
// The renderer. Everything that puts words in the box goes through here
// so that the two NODES below cannot be lost by a caller that only
// wanted a different lifetime.
function toastShow(msg, bad, go, ms){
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
function toastNext(){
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
function toastRun(list){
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
function openHistDrawer(id){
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
let adResolve=null, adCfg=null;
function adEnabled(){ return localStorage.nzbfastAddAsk!=='0'; }

