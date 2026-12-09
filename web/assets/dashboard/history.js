// Dashboard module: history.js (split from the oversized dashboard modules)
// Source modules: queue-history.js
import { applySafeCssDecl, mountMarkup, reconcileRows } from '../shared/dom.js';
import { note } from '../shared/sound.js';
import { originGlyph, originIconHtml, originLabel, svgIc } from './appearance.js';
import { _set_dashHRev, _set_histLimitOverride, _set_histSearch, fmtEta, fmtSize, histFull, histLimitOverride, histSearch, lastHist, tick } from './charts.js';
import { actArgs, api, busy, esc, fmtRate, key, lastQ, mustOk, num, setHtml, t, tErr, tStatus, tn } from './core.js';
import { LOCALE } from './env.js';
import { renderQueue, whyPhrase } from './indexer-logs.js';
import { applyAllCardCaps, colPrefs, displayTitle, histExpanded, histRows, setHistExpanded } from './layout.js';
import { restoreKbdFocus } from './modals.js';
import { PROBE, probeHtml } from './preview.js';
import { clearHistDone, clearHistFailed, dlNzb, hSel, histClearSearch, retryJob, selActive, selCheckHtml, unlockJob, updateSelBar } from './queue-actions.js';
import { catBadge, identName, identSource, lane, mediaBadge, mediaWarnBlock, pipeline, shapeBadge } from './queue.js';
import { escA } from './settings.js';
import { goSetting } from './setup.js';
import { eatVolMode, previewMode, say, snd, toast } from './upload.js';
import { ALTHUNT, _set_lastHistSlots, lastHistSlots, live } from './state.js';
import { runtime } from './runtime.js';

// §12b: filter the History list by status. The daemon's terminal states
// are exactly Completed and Failed (history_json), plus the actionable
// password_required flag - so the buckets are those three and All rather
// than a guessed-at longer list. Browser-local like the other list prefs.
// Filtering runs over the WHOLE history payload and slices to 20 after,
// so "Failed" can surface a failure older than the newest 20 rows.
// A history row still travelling to its completed folder reports the
// SAB stage word `Moving` (issue #59) - done downloading, not failed.
// Every "is this row red" test goes through here, or the first mover
// window after a download turns the whole row's furniture red.
export function histFailed(s){ return s.status!=='Completed'&&s.status!=='Moving'; }

export const HIST_BUCKETS=[
  ['all',    ()=>true],
  ['done',   s=>!histFailed(s)&&!s.password_required],
  ['failed', s=>histFailed(s)],
  ['locked', s=>!!s.password_required],
];

// Keyed reconciliation (shared/dom.js `reconcileRows`) keeps an open drawer's
// DOM node across ticks, and that is where a `<details>` the reader opened
// inside it lives. The drawer's markup is built once, on demand, in
// toggleHistRow - so its string is kept here for the row render to re-emit as
// its own keyed item, between this row and the next.
const histDrawerHtml=new Map();

export function histFilter(){
  const v=localStorage.histFilter;
  return HIST_BUCKETS.some(([k])=>k===v) ? v : 'all';
}

export function setHistFilter(v){
  localStorage.histFilter=v;
  // §129 1a: the buckets filter at the STORE now - refetch the window.
  _set_dashHRev(0); renderHistory(); tick();
}

// The history search box (new with server-side paging): a debounced
// substring query the daemon applies at the store, so it reaches rows
// far past whatever page is showing.

export let histSearchT=0;

export function setHistSearch(v){
  clearTimeout(histSearchT);
  histSearchT=setTimeout(()=>{
    const q=(v||'').trim();
    if(q===histSearch) return;
    _set_histSearch(q); _set_dashHRev(0); tick();
  },300);
}

// ---- Archive shape badge -------------------------------------------
//
// The extractor works out what a set actually is the moment the first
// volume's headers parse - RAR version, stored or compressed, encrypted,
// and whether the files are coming out as the bytes arrive or the volumes
// are landing on disk to be unpacked afterwards. The daemon publishes
// that as a space-separated token list (live on a downloading job, then
// latched onto the history entry), and this turns it into the pill.
//
// Tokens are translated one by one rather than sent as a sentence, so the
// badge reads in the user's own language. An unrecognized token (an older
// queue.json, a newer daemon) still prints - just untranslated.

export function altReason(o){
  return o.reason==='recovery'
    ? t('queue.alt.why.recovery','the repair data for this post cannot be fetched from your provider')
    : o.reason==='gone'
    ? t('queue.alt.why.gone','no server you have set up still carries this post')
    : o.reason==='short'
    ? t('queue.alt.why.short','this post is damaged beyond what its repair data can rebuild')
    : (o.detail||'');
}

// §282 item 20: the pick list this row has asked for, keyed by nzo_id.
//
// The drawer body is rebuilt from scratch on every tick, so a result list
// injected into the DOM would be wiped a second after it arrived. Same
// answer as JOBFILES above: the render reads a cache, and only the CLICK
// writes to it. That also keeps the cost honest - a search spends a hit
// of the user's daily indexer allowance, so nothing here may start one
// off a render.

// Nothing here starts, stops or fails anything by itself. With a spare
// held the button switches to it; with none held the button SEARCHES,
// and even then nothing is fetched or queued until a second click picks
// one of the answers.

export function altOfferBlock(s){
  const o=s&&s.alt_offer;
  if(!o) return '';
  const sp=o.spares||[];
  // The short translated line, then the daemon's own evidence sentence
  // under it in the dim tier. The evidence is English until a locale
  // grows the numbers into its own grammar, and it is the half a user
  // checking the claim actually reads - the counts, the server tally
  // and the age.
  const head=`<div class="bad u-fs-sm_mt-7px">${t('drawer.alt.title','This download cannot finish:')} ${esc(altReason(o))}`
    +(o.detail&&o.detail!==altReason(o)?`<div class="dim u-mt-4px">${esc(o.detail)}</div>`:'');
  if(!sp.length) return head+altHuntBlock(s,o)+`</div>`;
  return head+sp.map(a=>`<div class="u-mt-6px"><button class="ghost mini" data-act="alt-switch" data-args="${actArgs(s.nzo_id,a.nzo_id)}">${
      t('drawer.alt.switch','Switch to this copy')}</button> <span class="mono u-fs-sm">${esc(a.name)}</span></div>`).join('')
    +`<div class="dim u-mt-4px">${
      t('drawer.alt.hint','Switching ends this download - it moves to history with the reason above - and starts the copy you picked instead. Nothing happens until you click.')}</div></div>`;
}

// The nothing-held half. Three states in one place because they are one
// sentence to the reader: what is being held (nothing), what will happen
// on its own (a search, or not), and what they can do now.
//
// `done` is §284: the same three states on the history row of a job that
// has ALREADY failed. It changes the pick hint and nothing else, because
// nothing else about these rules changes with the store the row is in -
// the *arr refusal, the nothing-is-held sentence and the ranked list are
// one account here and not two. (`o.auto` is absent on that road by
// design: it says what will happen when the job finally fails, and this
// one has, so the expression below falls to the honest half on its own.)

export function altHuntBlock(s,o,done){
  // `auto` changes what "nothing is held" MEANS, and the old copy named
  // only the hold setting - which read as "nothing else can happen" from
  // the day the automatic search landed. It is not a second feature, it
  // is the same sentence told truthfully in the other configuration.
  //
  // AND IT IS GATED ON `search`, not on `auto` alone. On an *arr-origin
  // row the setting can be on and still nothing will be searched for -
  // the *arr owns the retry - so claiming a search here would be the
  // same staleness this line was rewritten to fix, arriving by the other
  // road. When we will not search, do not say we will.
  const none=(o.auto&&o.search)
    ? t('drawer.alt.noneauto','No alternate copy is being held for this release. "Look for a replacement when none is held" is on, so one will be searched for if this download finally fails - or you can look now.')
    : t('drawer.alt.none','No alternate copy is being held for this release. Set "Alternate copies to hold" in Settings and future grabs keep a spare NZB or two ready for exactly this - they are a few kilobytes each and nothing downloads them.');
  let h=`<div class="dim u-mt-4px">${none}</div>`;
  // An *arr-origin row gets no button at all, and is told why rather than
  // left to press one that answers with a refusal. Sonarr and Radarr own
  // the retry for what they sent: they blocklist the release and search
  // again themselves, and a copy found here is one they never asked for.
  if(!o.search) return h+`<div class="dim u-mt-4px">${
    t('drawer.alt.arr','Sonarr or Radarr sent this download and looks for a replacement itself, so nzbfast does not search for one as well. Pick a different release from its own search if you want to choose by hand.')}</div>`;
  const st=ALTHUNT[s.nzo_id]||{};
  h+=`<div class="u-mt-6px"><button class="ghost mini" ${st.busy?'disabled':''} data-act="alt-hunt" data-args="${actArgs(s.nzo_id)}">${
    st.busy?t('drawer.alt.searching','Looking...'):t('drawer.alt.search','Look for another copy')}</button></div>`;
  if(st.err) return h+`<div class="dim u-mt-4px">${esc(st.err)}</div>`;
  if(!st.rows) return h;
  if(!st.rows.length) return h+`<div class="dim u-mt-4px">${
    t('drawer.alt.nores','Your indexers offered no other copy of this release.')}</div>`;
  return h+st.rows.map(c=>`<div class="u-mt-6px"><button class="ghost mini" data-act="alt-pick" data-args="${actArgs(s.nzo_id,c.key)}">${
      t('drawer.alt.pick','Use this copy')}</button> <span class="mono u-fs-sm">${esc(c.name)}</span> <span class="dim u-fs-sm">${
      esc(fmtSize(c.size||0))}${c.source?' · '+esc(c.source):''}</span></div>`).join('')
    +`<div class="dim u-mt-4px">${done
      ? t('drawer.alt.pickhint.done','Best first. Picking one starts that copy now. This download has already failed and its record stays in history exactly as it is, with a note saying what replaced it. Nothing is fetched until you pick.')
      : t('drawer.alt.pickhint','Best first. Picking one ends this download - it moves to history with the reason above - and starts the copy you picked. Nothing is fetched until you pick.')}</div>`;
}

// §284: §282 section D's two affordances, on the history row of a job
// that has already failed.
//
// Everything under the label is item 20's own renderer - the search, the
// ranked pick list and every refusal sentence come from `altHuntBlock`,
// and the spare's button calls the same `altSwitch()` the queue drawer
// calls - so these rules have one account and not two. What differs is
// the TENSE, and only the tense: the queue copy says switching "ends
// this download", and this one ended hours ago.
//
// The daemon deliberately sends no `reason` or `detail` on this road.
// The queue row has nowhere else to say why it cannot finish; this
// drawer has already printed the record's own Reason line, its
// per-kind guidance and its full attempt log above this block, and a
// fourth paraphrase of one failure is not what the reader needs.

export function histAltBlock(s){
  const o=s&&s.alt_offer;
  if(!o) return '';
  const sp=o.spares||[];
  if(!sp.length) return altHuntBlock(s,o,true);
  return sp.map(a=>`<div data-s="margin-top:2px"><button class="ghost mini" data-act="alt-switch" data-args="${actArgs(s.nzo_id,a.nzo_id)}">${
      t('drawer.alt.switch','Switch to this copy')}</button> <span class="mono u-fs-sm">${esc(a.name)}</span></div>`).join('')
    +`<div class="dim u-mt-4px">${
      t('drawer.alt.hint.done','Starting the copy being held for this one costs no new search and no new bytes: its NZB is already here. This download has already failed and its record stays in history exactly as it is, with a note saying what replaced it. Nothing happens until you click.')}</div>`;
}

// Redraw whichever surface this row's buttons are on.
//
// The queue drawer is rebuilt from ALTHUNT on every render, so
// `renderQueue` is the whole of it there. The HISTORY drawer is built
// once when the row is opened and is not touched by a tick, so §284's
// block is re-rendered in place by id - which also leaves the rest of
// that drawer, and any <details> the reader has open in it, alone.
//
// When the offer has been WITHDRAWN - a pick just landed, so item 14
// stamped `alt_to_name` and `parked_replaceable` now says no - the block
// becomes that clause rather than going blank, which is the one thing
// the reader wants to see there next and costs no new copy.

export function altRedraw(id){
  renderQueue();
  const el=document.getElementById('histalt-'+id);
  if(el) setHtml(el, histAltBlock(histFull[id])||altSwitchBlock(histFull[id]));
}

// The search. Costs one query across your indexers and no grab: nothing
// is fetched, queued or downloaded until altPick below.

export async function altHunt(id){
  ALTHUNT[id]={busy:true};
  altRedraw(id);
  const j=await api('alt_hunt',`&value=${encodeURIComponent(id)}`);
  ALTHUNT[id]=j.status?{rows:j.candidates||[]}:{err:tErr(j.error)||j.error||''};
  altRedraw(id);
}

// The pick. This one spends: one .nzb fetch against the indexer's daily
// grab budget, then the same switch the held-spare button takes.

export async function altPick(id,key){
  ALTHUNT[id]={busy:true};
  altRedraw(id);
  const j=await api('alt_hunt_pick',`&value=${encodeURIComponent(id)}&alt=${encodeURIComponent(key)}`);
  if(j.status){ delete ALTHUNT[id]; toast(t('toast.altswitched','Switched to the alternate copy.')); }
  else { ALTHUNT[id]={err:tErr(j.error)||j.error||''}; toast(tErr(j.error)||t('toast.altfail','That switch is no longer possible.'), true); }
  await altReread(id);
  tick();
}

export async function altSwitch(id,alt){
  const j=await api('alt_switch',`&value=${encodeURIComponent(id)}&alt=${encodeURIComponent(alt)}`);
  if(j.status) toast(t('toast.altswitched','Switched to the alternate copy.'));
  else toast(tErr(j.error)||t('toast.altfail','That switch is no longer possible.'), true);
  await altReread(id);
  tick();
}

// A switch just landed (or was refused) on a row whose history drawer is
// open. Both outcomes change what that block should say and neither is
// derivable from the cached copy - the offer is withdrawn by a field the
// daemon stamped after this page last read the record - so the row is
// re-fetched rather than re-rendered. Only when the block is actually on
// screen: on the queue road there is nothing here to refresh and a fetch
// would be a round trip for nobody.

export async function altReread(id){
  if(!document.getElementById('histalt-'+id)) return;
  delete histFull[id];
  await histFullRow(id);
  altRedraw(id);
}

// §282 item 14: what this row replaced, why, and what replaced it. Shown
// on BOTH rows of a switch, because either one can be the one the user
// opens - and the reader this exists for is the one looking at a file
// whose release name they never clicked.

export function altSwitchBlock(s){
  if(!s) return '';
  const out=[];
  if(s.alt_from_name) out.push(t('drawer.altfrom','Downloaded instead of {name}, which was abandoned: {why}',
    {name:esc(s.alt_from_name), why:esc(s.alt_why||'')}));
  if(s.alt_to_name) out.push(t('drawer.altto','Replaced by {name}, which was downloaded instead.',{name:esc(s.alt_to_name)}));
  return out.length?`<div class="dim u-fs-sm_mt-7px">${out.join('<br>')}</div>`:'';
}

// TODO 304 stage 2: what retention insurance is doing to THIS row.
//
// Stage 1 shipped the machinery with no surface at all, and the four
// states it can leave a row in were indistinguishable on the page: a
// banked row was "Paused" at 100% exactly like a row nothing had
// touched, and a background fetch read "Downloading" like an ordinary
// one. `s.insurance` is null on every row of an ordinary queue, so this
// is silent unless the feature is on AND this row is in it.
//
// The retired state is the one worth the width. The picker gives a post
// up after three failed background fetches and until now said so only in
// the log - and a post the fetch cannot get is precisely the post whose
// articles are going, which is the news the whole feature exists to
// deliver EARLY, while starting it by hand can still save it.
// Is this queue row held behind another copy? The daemon says so in
// SAB's own `labels` list - "DUPLICATE" for an ordinary duplicate hold,
// "ALTERNATIVE" for a spare parked behind a named job and promoted if
// that job fails.
//
// This read the SAB-named `priority` field for `"Duplicate"` until
// 31 Aug 2026, and the daemon published a sixth word there to make that
// possible. It cannot: `INTERFACE_PRIORITIES` in real SAB is Force,
// Repair, High, Normal and Low, and SAB deliberately clears a
// state-setting priority back to a stateless one so a client can be
// written against those five. Both halves moved in one commit - see
// `sab_priority_name` in sabcompat.rs. The page's own sentences
// are unchanged; only the field they are decided from is.

export async function insureJob(btn,id,on){
  await busy(btn, on?t('busy.saving','Saving…'):t('busy.stopping','Stopping…'), async()=>{
    mustOk(await api('queue',`&name=insure&value=${encodeURIComponent(id)}&value2=${on}`));
    toast(on?t('toast.ins.on','This one will be saved in the background.')
            :t('toast.ins.off','No longer saving this one early.'));
    tick();
  });
}

export function histWhen(s, full){
  if(!s.completed) return '';
  const d=new Date(s.completed*1000);
  if(full) return d.toLocaleString(LOCALE,{dateStyle:'full',timeStyle:'short'});
  const now=new Date();
  const o=/** @type {Intl.DateTimeFormatOptions} */(
    d.toDateString()===now.toDateString()
    ? {timeStyle:'short'}
    : (d.getFullYear()===now.getFullYear()
        ? {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}
        : {day:'numeric',month:'short',year:'numeric'}));
  return d.toLocaleString(LOCALE,o);
}

// Failure-driven diversity nudge (see the #divNudge comment in the
// markup). "missing" is the daemon's own fail_kind classification:
// every server that has the post said 430, which is exactly the failure
// a second backbone would have rescued. Judged over the last 10 failed
// rows: 3 of them missing is a pattern, one is weather. A dismissal
// stamps the newest such failure's time, and the threshold then only
// counts failures NEWER than the stamp - so the note stays gone until
// the pattern genuinely repeats. Only recomputed when the current
// filter actually lists failed rows; a view filtered to Completed says
// nothing either way, so the note keeps its last state there.

export function renderDivNudge(){
  const el=document.getElementById('divNudge'); if(!el) return;
  const f=histFilter();
  if(f!=='all'&&f!=='failed') return;
  const failed=(lastHistSlots||[]).filter(s=>histFailed(s)&&s.fail_kind).slice(0,10);
  const upto=+localStorage.divNudgeUpto||0;
  const miss=failed.filter(s=>s.fail_kind==='missing'&&(s.completed||0)>upto);
  const show=miss.length>=3;
  el.style.display=show?'':'none';
  if(!show){ el.replaceChildren(); return; }
  setHtml(el,`💡 ${
    t('hist.divnudge','{n} of your last {m} failed downloads were missing articles on every server you have. Servers on the same backbone miss the same articles: the server diversity check shows whether yours overlap, and a server on a different backbone fills the gap.',{n:miss.length,m:failed.length})
    } <a href="#" data-act="go-setting-diversity">${t('hist.divnudge.check','Check server diversity')}</a> · <a href="#" data-act="dismiss-diversity-nudge">${t('hist.divnudge.dismiss','dismiss')}</a>`);
}

export function dismissDivNudge(){
  const miss=(lastHistSlots||[]).filter(s=>histFailed(s)&&s.fail_kind==='missing');
  localStorage.divNudgeUpto=String(Math.max(+localStorage.divNudgeUpto||0,
    Math.floor(Date.now()/1000), ...miss.map(s=>s.completed||0)));
  document.getElementById('divNudge').style.display='none';
  return false;
}

export function renderHistory(slots){
  if(slots) _set_lastHistSlots(slots);
  renderDivNudge();
  const cur=histFilter();
  // §129 1a: the daemon filters, searches and windows at the store, and
  // sends the facet counts with the page - the chips no longer need the
  // whole payload to count themselves (there is no whole payload).
  const counts=(lastHist&&lastHist.counts)||{};
  const total=lastHist?lastHist.noofslots:0;
  const hc=document.getElementById('histCard');
  if(hc) hc.classList.toggle('is-empty', !total && !histSearch && cur==='all');
  const count=k=>counts[k]||0;
  const labels={all:t('hist.f.all','All'), done:t('hist.f.done','Completed'),
    failed:t('hist.f.failed','Failed'), locked:t('hist.f.locked','Needs password')};
  // An empty bucket stays out of the way - but never hide the one in
  // force, or the active chip vanishes and the empty list reads as a bug.
  // The search box lives in the card header beside Select (static
  // markup), so rewriting the chips can no longer take its caret away.
  setHtml('histFilter', HIST_BUCKETS.filter(([k])=>k==='all'||k===cur||count(k)>0)
    .map(([k])=>`<button class="ghost${k===cur?' on':''}" aria-pressed="${k===cur}"`
      +` data-act="set-history-filter" data-args="${actArgs(k)}">${labels[k]} <span class="dim">${count(k)}</span></button>`).join(''));
  // The header's one-click clears appear only when they have work to do -
  // and each counts what its own sweep will take, which excludes
  // password-locked rows (see clearHistDone and clearHistFailed).
  // Both counters come from the daemon's SEARCH-FILTERED pass (see
  // `history_page`: the facets are taken after the search `continue`),
  // and since 1 Sep 2026 both sweeps carry that search too, so the two
  // halves agree on which list is being cleared.
  //
  // THE COUNT IS AN ESTIMATE IN BOTH DIRECTIONS, which an earlier
  // version of this note got wrong by claiming the sweep can only ever
  // take fewer. Two reasons, and they point opposite ways:
  //  - with a search active the count matches on four fields and the
  //    sweep on the name alone, so the sweep takes FEWER
  //    (histClearSearch);
  //  - the counts classify a §96 storage-deleted row under a FILESYSTEM
  //    PROBE BUDGET (HISTORY_STAT_BUDGET) while the delete classifies
  //    every row with an unbudgeted pass (published_failed_map), so a
  //    row whose folder is gone lying past the budget is counted under
  //    Completed and swept by "Clear failed" - MORE than its count -
  //    while "Clear completed" leaves it, fewer than its.
  // Neither can take a row the user cannot see, which is the property
  // that matters; the toast prints the daemon's real number.
  const clearable=count('clearable');
  const cb=document.getElementById('histClear');
  // ...and neither is OFFERED against a list it would sweep outside of.
  // The facets are counted before the bucket chip narrows anything and
  // plan_history_delete takes no bucket, so with "Failed" showing,
  // "Clear completed" was still on the header and removed rows that were
  // not in the list under it (bug sweep F26, 1 Sep 2026). A chip that
  // excludes what a sweep takes hides that sweep.
  if(cb) cb.style.display=(clearable&&cur!=='failed'&&cur!=='locked')?'':'none';
  const clearableFailed=count('clearable_failed');
  const cbf=document.getElementById('histClearFailed');
  if(cbf) cbf.style.display=(clearableFailed&&cur!=='done'&&cur!=='locked')?'':'none';
  // Select shows whenever there is a row to pick (see the queue's).
  const hsb=document.getElementById('hSelBtn');
  if(hsb) hsb.style.display=(((lastHistSlots||[]).length>0)||selActive('h'))?'':'none';
  // Already filtered and windowed by the daemon.
  const rows=lastHistSlots;
  // A drawer can only outlive its row while the row does: drop the cached
  // markup for anything that left the window, so a later row re-using an id
  // cannot inherit it.
  if(histDrawerHtml.size)
    for(const id of [...histDrawerHtml.keys()])
      if(!rows.some(s=>s.nzo_id===id)) histDrawerHtml.delete(id);
  // §129 2f: same shape of guard as the queue's - never yank a checkbox
  // (or the bulk bar) out from under the keyboard mid-use; and the
  // selection tracks the rendered window, so a bulk op can only touch
  // rows the user can see.
  const selGuard=document.querySelector('#hist tbody input:focus, #hselbar :focus');
  if(!selGuard) for(const id of [...hSel]) if(!rows.some(s=>s.nzo_id===id)) hSel.delete(id);
  // §186b One sample of each distinct button set, for fitHistActs below
  // to measure. Taken from the render itself rather than rebuilt beside
  // it, so the strip it measures is the strip that is on the row - a
  // second copy of the label logic would drift the first time one of
  // these buttons changes.
  const actSamples={};
  if(!selGuard){
  // Keyed rows, not one blob: a tick that changes one row re-parses that row
  // and nothing else, so the row under the pointer keeps its hover, its
  // focused control keeps the caret, and an open drawer (and any <details>
  // inside it) is not rebuilt from under the reader.
  const histItems=rows.flatMap(s=>{
      const failed=histFailed(s);
      // The daemon says what would actually help this row (fail_action).
      // "search" means the post itself is the problem, so another
      // release is the only move - lead with it.
      const act=failed?(s.fail_action||''):'';
      const leadSearch=act==='search';
      // A library-rot row never downloaded anything: the entry came from
      // the index and the post has since gone. Retry re-probes a post
      // three servers have already declared absent, so it is swapped for
      // the search rather than merely dimmed.
      const rotted=failed&&s.library&&s.fail_kind==='gone';
      // Demoted, not removed. Hiding ↻ outright left a user who believes
      // the verdict is wrong - a takedown that got reversed, a provider
      // that was down during the pre-flight - with no way to ask again
      // at all; the title says why it is dim.
      const retryDim=leadSearch||act==='path'||act==='servers'||act==='retention'||act==='password';
      const retryTip=leadSearch
        ? t('hist.retry.moot','Asking again cannot fix this one - the post is the problem, not the download. Search for another release instead.')
        : (retryDim?t('hist.retry.local','This failed on this machine. Fix the cause first, or the retry runs straight into it again.')
                   :t('hist.retry.title','Retry: the journal resumes from what already downloaded'));
      const retryable=failed&&!rotted;
      const actSig=(s.password_required?'k':'')+((leadSearch||rotted)?'f':'')+(retryable?'r':'');
      const ctl=(s.password_required?`<button class="ghost mini" aria-label="${escA(t('hist.unlock','unlock'))}" title="${escA(t('hist.unlock.title','Archive is password-protected: enter the password to unpack the verified volumes'))}" data-act="unlock-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')}</button>`:'')+
        ((leadSearch||rotted)?`<button class="ghost mini" aria-label="${escA(t('hist.find','find another'))}" title="${escA(t('hist.find.title','Search the wall and your indexers for another release of this title'))}" data-act="find-another" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('search')}</button>`:'')+
        // U8: when the daemon's one useful move is a settings row or
        // the output folder, put that control ON the row - the same
        // verbs the drawer's histFixBtn offers, so the row and drawer
        // stay one action system. The dimmed Retry beside it keeps its
        // "fix the cause first" title; now the fix is one click left.
        ((act==='servers'||act==='retention')?`<button class="ghost mini" aria-label="${escA(t('hist.act.servers','Server settings'))}" title="${escA(t('hist.act.servers.title','Open the server list - this failure was decided by your own server setup'))}" data-act="go-setting-servers" data-stop="1">${svgIc('settings')}</button>`:'')+
        (act==='path'?`<button class="ghost mini" aria-label="${escA(t('hist.act.folder','Show the folder'))}" title="${escA(t('hist.act.folder.title','Open this job’s output folder, where the evidence is'))}" data-act="open-item-folder" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('folder')}</button>`:'')+
        (retryable?`<button class="ghost mini${retryDim?' dimbtn':''}" aria-label="${escA(t('hist.retry','retry'))}" title="${escA(retryTip)}" data-act="retry-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('retry')}</button>`:'')+
        // The same menu the right-click opens - as a visible button,
        // because touch has no right-click and four of these actions
        // (play, show in folder, change category, delete files) had no
        // other route at all.
        `<button class="ghost mini" aria-haspopup="menu" title="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" aria-label="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" data-act="history-menu" data-stop="1" data-args="${actArgs(s.nzo_id,retryable)}">⋯</button>`+
        `<button class="ghost mini" title="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" aria-label="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" data-snd="remove" data-act="delete-history" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('close')}</button>`;
      if(actSamples[actSig]===undefined) actSamples[actSig]=ctl;
      // Notes under the name, beside the badges. The when / how long / how
      // fast of the download now live in the drawer.
      const sub=[];
      // TODO 200: the time AFTER the download, when it is the story.
      // Gary's card read "22s - 16 MB/s" for a job that took 27
      // wall-clock minutes: the figure above is the network leg only,
      // so the stuck tail - the exact thing reported - left no trace
      // in the record. Same nowrap-fact shape as the line above.
      const tailSpan=histTailSpan(s);
      if(tailSpan) sub.push(tailSpan);
      // M32: the daemon has already scheduled its own retry - without
      // this line the user sees a hard failure, then watches the row
      // silently vanish and re-queue minutes later.
      if(failed&&s.auto_retry_at&&s.auto_retry_at*1000>Date.now())
        sub.push(`<span class="warn">${esc(t('hist.autoretry','retrying automatically in {m} min',{m:Math.max(1,Math.ceil((s.auto_retry_at*1000-Date.now())/60000))}))}</span>`);
      // The same courtesy for a move that could not reach its
      // destination. That row is amber rather than red, so before this
      // the ONLY sign of a job the daemon was still retrying - or had
      // stopped retrying - was inside the drawer, and a job blocked on
      // an unmounted volume sat there for 15 hours (8 Aug 2026) saying
      // nothing at all on the row.
      else if(!failed&&s.move_failed){
        const nextTry=s.auto_retry_at&&s.auto_retry_at*1000>Date.now();
        sub.push(`<span class="warn">${esc(nextTry
          ?t('hist.moveretry','not moved yet - trying again in {m} min',{m:Math.max(1,Math.ceil((s.auto_retry_at*1000-Date.now())/60000))})
          :t('hist.movestopped','not moved - automatic retries have stopped'))}</span>`);
      }
      // §282 item 14: this row is one half of a switch. Said on the
      // LIST, not only in the drawer, because the reader it exists for
      // is somebody scanning history for the release name they clicked
      // and finding one they did not.
      if(s.alt_from_name)
        sub.push(`<span class="dim">${esc(t('hist.altfrom','instead of {name}',{name:s.alt_from_name}))}</span>`);
      if(s.alt_to_name)
        sub.push(`<span class="dim">${esc(t('hist.altto','replaced by {name}',{name:s.alt_to_name}))}</span>`);
      // U8: a disk-full failure gets its space verdict ON the row, not
      // just in the drawer - the ↻ beside it is the verb, this is
      // whether it can work yet. Live: the span re-renders every poll
      // (see the [data-rspace] loop in tick).
      if(failed&&s.fail_action==='space')
        sub.push(`<span data-rspace="${escA(s.nzo_id)}">${histRowSpace(s)}</span>`);
      // Same shape as a queue row: the figures sit in the bar (status left,
      // when/how long centred, size right) and every sentence goes under
      // the name with the badges, where the queue puts its own.
      const notes=sub.join('');
      // Completed, but something in it is still packed (no unpacker for
      // the format). Not a failure - every byte arrived - but the folder
      // does not hold what the user expects, so it is neither green nor
      // red: an amber dot, and the drawer says which file.
      const stillPacked=!failed&&s.unpack_blocked_by;
      // A password-locked download is NOT a green success: every byte
      // arrived, but the folder does not hold what the user expects
      // until the 🔑 is used - same amber as still-packed, and the bar
      // says why so users are not left with a green "Completed" they
      // cannot open.
      const needsPw=!failed&&s.password_required;
      // UX §18: the move to the completed folder stopped part way, so
      // the payload is in two directories at once and `Location` names
      // only one of them. Every byte arrived and nothing is lost, but a
      // plain green row sends the user to a folder holding half a
      // release - the same "succeeded with a caveat" the amber above is
      // for.
      const split=!failed&&s.move_split;
      // The move to the completed folder failed outright: every byte is
      // safe in the download folder, but a plain green row said the
      // opposite of the truth for hours on 7 Aug - five finished jobs
      // "in" a folder they never reached.
      const moveFail=!failed&&s.move_failed;
      // C: the move to the completed folder runs on its own worker
      // now, so a freshly finished row can be green while its files
      // are still travelling - say so instead of naming a folder the
      // payload has not reached yet.
      const movingNow=!failed&&!moveFail&&s.move_pending;
      const isWarn=stillPacked||needsPw||split||moveFail;
      const barCls=failed?'is-fail':isWarn?'is-warn':'is-done';
      const stTxt=failed?t('status.Failed','Failed'):needsPw?t('hist.f.locked','Needs password'):t('status.Completed','Completed');
      const sizeTxt=s.bytes!=null?fmtSize(s.bytes):esc(s.size||'');
      let barMeta='';
      const when=s.completed?histWhen(s,false):'';
      const whenFull=s.completed?histWhen(s,true):'';
      if(failed&&s.fail_message){
        const reason=firstClause(s.fail_message);
        const txt=when?`${when} \u00b7 ${reason}`:reason;
        const tip=whenFull?`${whenFull} \u00b7 ${s.fail_message}`:s.fail_message;
        barMeta=`<span class="hbar-meta" title="${escA(tip)}">${esc(txt)}</span>`;
      }else if(when){
        barMeta=`<span class="hbar-meta" title="${escA(whenFull)}">${esc(when)}</span>`;
      }
      const bar=`<div class="qbar hbar ${barCls}"><span class="qbar-txt">${barMeta}<span class="qbar-mid qbar-ctr hbar-st">${esc(stTxt)}</span><span class="qbar-size">${sizeTxt}</span></span></div>`;
      const cls=failed?'fail':(isWarn?'warnrow':'done');
      // role=img + aria-label on the dot: the pass/fail verdict was
      // colour alone (green/red/amber CSS on .sdot), invisible to a
      // screen reader and to colour-blind users' AT alike.
      // ...and it has to name the state it is actually in: every amber
      // row announced "needs a password", including the still-packed and
      // split-move ones, which is the colour-only problem again one
      // level down.
      const dotLabel=failed?t('status.Failed','Failed')
        :needsPw?t('hist.needpw','needs a password')
        :split?t('hist.split','part of it did not move')
        :moveFail?t('hist.movefail','not moved to its destination')
        :stillPacked?t('hist.packed','still packed: {name}',{name:s.unpack_blocked_by})
        :t('status.Completed','Completed');
      // §129 2f: keydown fires only when the row ITSELF is the target -
      // Space on the row's select check (or Enter on a row button) must not
      // also fold the details open with a preventDefault that swallows
      // the control's own activation.
      const trHtml=`<tr class="item ${cls}${hSel.has(s.nzo_id)?' is-sel':''}${histDrawerHtml.has(s.nzo_id)?' open':''}" data-id="${escA(s.nzo_id)}" data-act="toggle-history-row" tabindex="0"
        data-ev-keydown="toggle-history-row-key"
        data-ev-dblclick="open-item-file" data-dblclick-args="${actArgs(s.nzo_id)}" data-ctx="history-menu-context" data-ctx-args="${actArgs(s.nzo_id,retryable)}">
        <td class="selcol"><span class="sdot" role="img" title="${escA(dotLabel)}" aria-label="${escA(dotLabel)}"></span>${selCheckHtml('h',s.nzo_id,s.name)}</td>
        <td class="hname"><span class="nm"><span class="hnamecol"><span class="nmtxt" data-full="${escA(s.name)}">${esc(displayTitle(s.name, s.identity_name, s.arr_title))}</span><span class="hbadges">${identName(s)}${catBadge(s.category)}${mediaBadge(s.media)}${shapeBadge(s.archive_shape)}${originGlyph(s.origin)}${split?` <span class="warn">· ${t('hist.split','part of it did not move')}</span>`:''}${moveFail?` <span class="warn">· ${t('hist.movefail','not moved to its destination')}</span>`:''}${movingNow?` <span class="dim">· ${t('hist.moving','moving to its destination…')}</span>`:''}${notes}</span></span></span></td>
        <td class="hprog">${bar}</td>
        <td class="hacts u-ta-end">${ctl}</td></tr>`;
      const item={ key:'h:'+s.nzo_id, html:trHtml };
      // The open drawer is its own keyed row, right after this one. It is
      // rendered from the markup toggleHistRow stored, so reconcileRows
      // reuses that very node while the markup is unchanged.
      const dInner=histDrawerHtml.get(s.nzo_id);
      return dInner
        ? [item, { key:'hd:'+s.nzo_id, html:`<tr class="drawer">${dInner}</tr>` }]
        : [item];
    });
    if(!histItems.length) histItems.push({ key:'__empty', html:`<tr><td colspan="4" class="dim">${(count('all')||histSearch||cur!=='all')
          ? t('hist.noneFilter','nothing with this status')
          : t('hist.none.empty','Nothing has finished yet. Completed downloads show up here, newest first.')}</td></tr>` });
    reconcileRows(document.querySelector('#hist tbody'), histItems);
  }
  updateSelBar('h');
  fitHistActs(actSamples);
  histTitles();
  histHoverInit();
  // The card is built from the row it opened on: when that row is gone
  // from the list, so is the card. Only ever after a render that
  // actually changed something - setHtml is change-aware, so a card the
  // user is reading is not flickered away every second.
  if(hovId&&!rows.some(s=>s.nzo_id===hovId)) histHoverHide();
  restoreKbdFocus();
  // Say what is being withheld rather than just stopping - a list that
  // ends silently at 10 of 17 reads as lost downloads. `total` is the
  // daemon's filtered count, so the pager reaches a history far past
  // what this page holds (the 200-row cliff is gone).
  const more=total-rows.length;
  setHtml('histMore', more>0
    ? `<button class="ghost mini" data-act="history-show-more">${esc(
        histExpanded()
          ? t('hist.morepage','show {n} more of {total}',{n:Math.min(200,more),total})
          : t('hist.more','show all {n}',{n:total}))}</button>`
    : (histExpanded()&&total>histRows()
        ? `<button class="ghost mini" data-act="history-show-less">${esc(t('hist.less','show fewer'))}</button>`:''));
  applyAllCardCaps();
}

// §186b The action strip is the one column a stylesheet cannot size. A
// fixed-layout column takes a LENGTH, and the length this one needs is
// whatever the buttons on the widest row come to: three on a finished
// row, four on a failed one, five with a password on top - each spelled
// out in the reader's own language, where "retry" alone runs from 132px
// of strip in English to 202px in Croatian. A flat width therefore
// wrapped the failed row onto a second line at EVERY window size, on a
// 2560px screen as surely as on a laptop, which is not what a budget
// should do with room to spare.
//
// So it is measured: one hidden probe per distinct button set - there
// are at most a handful on screen, and each answer is cached until the
// locale, the text size or the density moves it - and the column is set
// to the widest of them through --hactw. The NAME pays for it, which is
// the order of loss this whole card is built on, and it keeps a floor
// of NAME_FLOOR px. Past that the width is capped and the strip wraps
// again, exactly as it did before: a taller row is the one honest
// outcome left when the width genuinely is not there.

export const HACT_W={};
                                  // font+locale+set -> px

export let histActNeed=0;
                                // last measured widest

export function fitHistActs(samples){
  const tb=document.getElementById('hist');
  const cell=tb&&tb.querySelector('tbody td.hacts');
  // Nothing rendered, or the card is not on screen to be measured
  // against (a hidden card measures 0 and would pin an absurd width).
  if(!tb||!cell||tb.clientWidth<200) return;
  // A width the user dragged for themselves outranks any measurement:
  // applyCols writes it into a colgroup that wins over the th anyway,
  // so setting one here would only make the two disagree.
  const actsTh=tb.querySelector('thead th.hacts');
  const actsCi=actsTh && actsTh.dataset.ci!=null ? +actsTh.dataset.ci : 3;
  if(colPrefs('hist').w[actsCi]!=null){ document.documentElement.style.removeProperty('--actcolw'); return; }
  const cs=getComputedStyle(cell);
  const key=LOCALE+'|'+cs.font+'|';
  let p=document.getElementById('hactprobe');
  if(!p){
    p=document.createElement('div');
    p.id='hactprobe'; p.setAttribute('aria-hidden','true');
    document.body.appendChild(p);
  }
  applySafeCssDecl(p, 'position:absolute;left:-9999px;top:0;white-space:nowrap;visibility:hidden;pointer-events:none'); p.style.font=cs.font;
  let need=0;
  for(const sig in samples){
    if(HACT_W[key+sig]==null){
      mountMarkup(p, samples[sig]);
      HACT_W[key+sig]=p.getBoundingClientRect().width;
    }
    need=Math.max(need, HACT_W[key+sig]);
  }
  // A tick that skipped the re-render (a focused checkbox) brings no
  // samples with it - keep the width the rows on screen were measured
  // for, and still redo the cap below, which is what a resize moves.
  if(!need) need=histActNeed;
  if(!need){ document.documentElement.style.removeProperty('--actcolw'); return; }
  histActNeed=need;
  const NAME_FLOOR=72;                            // dot, a few characters
  let lead=0;
  for(const th of tb.tHead.rows[0].cells)
    if(th.classList.contains('selcol')) lead+=th.getBoundingClientRect().width;
  const sizeTh=tb.querySelector('thead th.hprogcol');
  const metaTh=null;
  const room=tb.clientWidth-lead-(sizeTh?sizeTh.getBoundingClientRect().width:0)-NAME_FLOOR;
  const want=Math.ceil(need+parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight));
  // Take the width only where taking it BUYS the single line. Where it
  // does not - a dense 360px column with a failed row in it - the strip
  // is going to wrap whichever number goes here, and then the name may
  // as well keep the room: the stylesheet's own value stands and this
  // hands nothing over for nothing. (It is also how the column gets
  // SMALLER than the stylesheet: a history of finished rows carries two
  // buttons, wants 77px, and gives the name the other 73.)
  // The width is shared with the queue (--actcolw) so both bars line
  // up; a row needing more than that takes the wider value for both.
  if(want<=room) document.documentElement.style.setProperty('--actcolw', Math.max(120,want)+'px');
  else document.documentElement.style.removeProperty('--actcolw');
}

// §186c Tooltips, only where they are earned. A `title` on text you can
// already read is noise that also delays the one that matters, so the
// name and the timing line under the size carry theirs only while the
// text is actually cut off - re-checked after every render, and after a
// resize by the next one (this runs at 1 Hz).

export function histTitles(){
  const tb=document.getElementById('hist'); if(!tb) return;
  // The name's native tooltip is the fallback for the pointers that
  // never get the hover card below; where the card runs it carries the
  // whole name already, and two tooltips for one name is one too many.
  for(const n of tb.querySelectorAll('tbody .nmtxt')){
    const full=n.dataset.full||n.textContent.trim();
    if(HOVER_FINE.matches||(n.scrollWidth<=n.clientWidth+1&&n.textContent.trim()===full)) n.removeAttribute('title');
    else n.title=full;
  }
  // §186d ...and one level up, the same rule for the ROW's own title.
  // It taught the row's actions on every row, which meant the browser
  // drew it AT THE CURSOR, over the hover card, covering the title and
  // the status and reason lines the card exists to show - a native
  // tooltip's timing, position and z-order are the browser's, so the
  // only lever we have is whether the attribute is there at all. Where
  // the card runs it is also redundant: the card's foot already says the
  // row opens. The rest of what it taught is on the card header's `?`.
  // Coarse pointers get no card, so there it stays as the fallback.
  for(const tr of tb.querySelectorAll('tbody tr.item')){
    if(HOVER_FINE.matches) tr.removeAttribute('title');
    else tr.title=t('hist.row.title3','Click the row for details. Every action is on the row itself: ⋯ opens the rest. Double-click plays, right-click opens the same menu.');
  }
}

// §186c The hover card: the drawer's headline facts, without the click.
// The row summary already holds every one of them, so this costs no
// request - and it deliberately stops at what the summary knows. The
// drawer stays the place for the whole record, which is why the card
// ends by saying the row opens.

export const HOVER_FINE=matchMedia('(pointer:fine)');

export let hovTimer=null, hovId='', hovX=0, hovY=0;

export function histHoverHide(){
  clearTimeout(hovTimer); hovTimer=null; hovId='';
  const el=document.getElementById('histhov'); if(el) el.remove();
}

// TODO 200: the post-download tail on a history row, when it is worth
// a line. `postproc_secs` (the slow-tail oracle: lane custody to park)
// is shown once it is the dominant figure - at least as long as the
// download, or past half a minute outright - and coloured warn from
// two minutes, which is where the daemon logs the same tail as slow
// (TAIL_SLOW_SECS). Under that it stays off the row: a two-second
// tail on a ten-second download is furniture.

export function histTailSpan(s){
  const tail=+s.postproc_secs||0, dl=+s.elapsed_secs||0;
  if(!(tail>=30||(tail>=2&&tail>=dl))) return '';
  return `<span class="nowrap${tail>=120?' warn':''}" title="${escA(t('hist.tail.title','Time spent after the download itself: verify, repair, unpack, naming, moving and index work. A large figure here is the thing to look at when a download seemed stuck at 100%.'))}">${esc(t('hist.tail','then {t} finishing',{t:fmtEta(tail)}))}</span>`;
}

export function histHoverHtml(s){
  const failed=histFailed(s);
  const rows=[];
  // The verdict first, with the caveat that makes an amber row amber -
  // a green "Completed" over a folder that is still packed, or still
  // locked, is the row lying by omission.
  const caveat=s.password_required?t('hist.needpw','needs a password')
    :s.unpack_blocked_by?t('hist.packed','still packed: {name}',{name:s.unpack_blocked_by})
    :s.move_split?t('hist.split','part of it did not move')
    :s.move_failed?t('hist.movefail','not moved to its destination')
    :s.move_pending?t('hist.moving','moving to its destination…'):'';
  rows.push([t('col.status','Status'),
    `<span class="${failed?'bad':'ok'}">${esc(tStatus(s.status))}</span>`
    +(caveat?` <span class="warn">· ${esc(caveat)}</span>`:'')]);
  // Somebody else's text, and a failure message can be a paragraph:
  // escaped, and cut at a length that keeps the card a card.
  if(failed&&s.fail_message){
    const m=String(s.fail_message);
    rows.push([t('hist.why','Reason'), esc(m.length>240?m.slice(0,240)+'…':m)]);
  }
  if(s.bytes!=null||s.size) rows.push([t('col.size','Size'),
    esc(s.bytes!=null?fmtSize(s.bytes):s.size)]);
  if(s.completed){
    const rate=(s.elapsed_secs>0.5&&s.downloaded_bytes>0)
      ? ` <span class="dim">· ${esc(fmtEta(s.elapsed_secs))} · ${esc(fmtRate(s.downloaded_bytes/1e6/s.elapsed_secs))}</span>`:'';
    const tailSpan=histTailSpan(s);
    rows.push([t('hist.finished','Finished'), esc(histWhen(s,true))+rate+(tailSpan?` <span class="dim">· </span>${tailSpan}`:'')]);
  }
  rows.push([t('col.category','Category'), esc(s.category||'*')]);
  if(s.identity_name) rows.push([t('hist.identity','Identified as'), esc(s.identity_name)]);
  const where=s.moved_to||s.storage;
  if(where) rows.push([t('col.location','Location'), esc(where)]);
  return `<div class="hn">${esc(s.name)}</div><dl>`
    +rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')
    +`</dl><div class="foot">${esc(t('hist.hover.more','Click the row for the whole record.'))}</div>`;
}

export function histHoverShow(tr){
  // A menu the user opened owns the pointer; so does a drawer that is
  // already showing everything this card would say.
  if(document.getElementById('ctxmenu')||tr.classList.contains('open')) return;
  const s=(lastHistSlots||[]).find(x=>x.nzo_id===tr.dataset.id);
  if(!s||!tr.isConnected) return;
  const el=document.createElement('div');
  el.id='histhov'; el.setAttribute('aria-hidden','true');
  mountMarkup(el, histHoverHtml(s));
  document.body.appendChild(el);
  // Beside the pointer, flipped above it rather than off the bottom, and
  // clamped either way - the same shape as placeMenu, and the clamp is
  // what stops a card being placed where nobody can read it.
  const top=hovY+20+el.offsetHeight>innerHeight ? hovY-el.offsetHeight-14 : hovY+20;
  el.style.left=Math.max(8,Math.min(hovX+16, innerWidth-el.offsetWidth-8))+'px';
  el.style.top=Math.max(8,Math.min(top, innerHeight-el.offsetHeight-8))+'px';
}

export function histHoverInit(){
  const tb=document.querySelector('#hist tbody');
  if(!tb||tb.dataset.hov) return;
  tb.dataset.hov='1';                              // the tbody outlives every render
  tb.addEventListener('mousemove',e=>{ hovX=e.clientX; hovY=e.clientY; });
  tb.addEventListener('mouseover',e=>{
    if(!HOVER_FINE.matches) return;
    const td=e.target.closest&&e.target.closest('td.hname');
    const tr=td&&td.closest('tr.item');
    if(!tr) return histHoverHide();
    // Anything carrying a tooltip of its own keeps it: the media chip
    // and the shape badge say more about themselves than this could.
    for(let n=e.target; n&&n!==td; n=n.parentElement)
      if(n.hasAttribute&&n.hasAttribute('title')) return histHoverHide();
    if(tr.dataset.id===hovId) return;              // already armed or shown
    histHoverHide();
    hovId=tr.dataset.id; hovX=e.clientX; hovY=e.clientY;
    hovTimer=setTimeout(()=>histHoverShow(tr),420);
  });
  tb.addEventListener('mouseout',e=>{
    const to=e.relatedTarget;
    if(!to||!to.closest||!to.closest('td.hname')) histHoverHide();
  });
  // Anything that moves the page out from under the card closes it.
  addEventListener('scroll',histHoverHide,true);
  addEventListener('click',histHoverHide,true);
  addEventListener('keydown',e=>{ if(e.key==='Escape') histHoverHide(); });
}

// Expand first; every press after that raises the window by 200 rows -
// real paging against the store, not a slice of a capped payload.

export function histShowMore(){
  if(!histExpanded()){ setHistExpanded(true); return; }
  _set_histLimitOverride(Math.max(200,histLimitOverride)+200);
  _set_dashHRev(0); tick();
}

// §73 phase 1: what the file actually IS, read out of the container
// itself rather than out of the name a poster chose. The daemon parses
// whatever bytes have landed, so this answers mid-download - which is
// the whole point: a release that turns out to be HEVC, or German-only,
// is worth knowing about before the rest of it arrives.

export function histSpaceHtml(s){
  // space_needed, not bytes: the volumes are already on the disk, so what
  // the retry owes is the extracted payload - twice over for an encrypted
  // set, whose decrypt writes a temp copy beside the ciphertext. Gating on
  // the set size alone offered Retry a whole payload too early. Falls back
  // to bytes for records written before the field existed.
  const needGB=(s.space_needed||s.bytes||0)/1e9, freeGB=parseFloat(lastQ&&lastQ.diskspace1)||0;
  const state=esc(t('hist.space.state','the unpack needs about {need} GB free; the disk has {free} GB right now',{need:needGB.toFixed(1),free:freeGB.toFixed(1)}));
  if(freeGB>=needGB)
    return `${state} · <span class="ok">${esc(t('hist.space.ok','enough space now - nothing is re-downloaded, Retry re-runs just the unpack'))}</span> `+
      `<button class="mini" data-act="retry-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.retry','retry'))}</button>`;
  // TODO 101: the other way out of a disk that will not fit. Offered
  // only in low_disk mode, which is the mode that asks per download -
  // off never eats and always needs no answer. The copy has to be blunt
  // about the trade: the archive parts are gone for good, and a failure
  // halfway means fetching the download again.
  const eat=eatVolMode==='low_disk'
    ? ` · <button class="mini" title="${escA(t('hist.space.eat.title','Unpack without freeing anything first: each archive part is deleted the moment the unpacker has finished reading it. The parts are not recoverable, and if the unpack stops halfway the download is fetched again.'))}" `+
      `data-act="extract-in-place" data-stop="1" data-args="${actArgs(s.nzo_id)}">${esc(t('hist.space.eat','extract in place'))}</button>`
    : '';
  return `${state} · <span class="warn">${esc(t('hist.space.wait','free about {short} GB more, then hit Retry',{short:(needGB-freeGB).toFixed(1)}))}</span>${eat}`;
}

// U8: the row's compact twin of histSpaceHtml. The drawer keeps the
// full arithmetic and the extract-in-place offer; the row says only
// which side of the line the disk is on right now, from the SAME
// recorded space_needed and the same live free-space number. The
// sentences are the drawer's own two, so the row and drawer never
// disagree about what Retry would do.

export function histRowSpace(s){
  const needGB=(s.space_needed||s.bytes||0)/1e9, freeGB=parseFloat(lastQ&&lastQ.diskspace1)||0;
  return freeGB>=needGB
    ? `<span class="ok">${esc(t('hist.space.ok','enough space now - nothing is re-downloaded, Retry re-runs just the unpack'))}</span>`
    : `<span class="warn">${esc(t('hist.space.wait','free about {short} GB more, then hit Retry',{short:(needGB-freeGB).toFixed(1)}))}</span>`;
}

// TODO 101: record this download's consent, then retry it. Two calls
// and not one, because consent is durable and the retry is not: if the
// retry loses a race the answer is still on the record for the next one.

export async function eatUnpack(id){
  if(!confirm(t('confirm.eatvols','Unpack this download by deleting each archive part as it is used up?\n\nThe parts are deleted for good, not moved to the Trash. If the unpack stops halfway, the download has to be fetched again.'))) return;
  const j=await api('eat_volumes',`&value=${encodeURIComponent(id)}`);
  if(!j.status){ toast(tErr(j.error)||t('toast.eatfail','Could not set that for this download.'), true); return; }
  toast(t('toast.eatarmed','Unpacking in place: archive parts go as they are used up.'));
  retryJob(id);
}

// Another release of the same title, on the wall (which also asks your
// indexer accounts). The oracle's name when one answered - it is the one
// a search engine will match - and the posted name otherwise.

export function findAnother(id){
  const s=(lastHistSlots||[]).find(x=>x.nzo_id===id);
  if(!s) return;
  location.href='/wall#q='+encodeURIComponent(s.identity_name||s.name||'');
}

// One full history record, fetched on demand and cached until the
// history revision moves (tick clears histFull on every fresh page).

export async function histFullRow(id){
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

export function histFixBtn(s){
  const b=(label,act,args,tip,ic)=>`<button class="mini" title="${escA(tip)}" data-act="${act}" data-stop="1" data-args="${actArgs(...args)}">${ic?ic+' ':''}${esc(label)}</button>`;
  switch(s.fail_action){
    case 'search': return b(t('hist.act.find','Find another release'),
      'findAnother',[s.nzo_id],
      t('hist.find.title','Search the wall and your indexers for another release of this title'),
      svgIc('search'));
    case 'servers': case 'retention': return b(t('hist.act.servers','Server settings'),
      'goSetting',['servers'],
      t('hist.act.servers.title','Open the server list - this failure was decided by your own server setup'),
      svgIc('settings'));
    case 'path': return b(t('hist.act.folder','Show the folder'),
      'openItem',[s.nzo_id,'folder'],
      t('hist.act.folder.title','Open this job’s output folder, where the evidence is'),
      svgIc('folder'));
    case 'password': return b(t('hist.unlock','unlock'),
      'unlockJob',[s.nzo_id],
      t('hist.unlock.title','Archive is password-protected: enter the password to unpack the verified volumes'),
      svgIc('key'));
    case 'retry': return b(t('hist.act.retrynow','Retry now'),
      'retryJob',[s.nzo_id],
      t('hist.retry.title','Retry: the journal resumes from what already downloaded'),
      svgIc('retry'));
    default: return '';
  }
}

// The engine's diagnostic runs 250-400 characters with every cause
// appended after a semicolon. The OPENING is the verdict; the rest is
// evidence, and it belongs in the drawer rather than in a box that
// disappears after three and a half seconds.

export function firstClause(msg){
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

export async function toggleHistRow(tr){
  const next=tr.nextElementSibling;
  if(next&&next.classList.contains('drawer')){ next.remove(); histDrawerHtml.delete(tr.dataset.id); tr.classList.remove('open'); return; }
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
    +` <button class="ghost mini" data-act="change-category" data-stop="1" data-args="${actArgs(s.nzo_id)}">${esc(t('hist.cat.change','change…'))}</button>`]);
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
      +` <button class="mini" data-act="retry-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.act.retrynow','Retry now'))}</button>`]);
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
      +`<button class="ghost mini" data-act="copy-fail-detail" data-stop="1">${esc(t('hist.detail.copy','copy'))}</button>`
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
      +` <button class="mini" data-act="unlock-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')} ${esc(t('hist.unlock','unlock'))}</button>`]);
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
    +` <button class="ghost mini" title="${escA(t('hist.showfolder.title',"Open this download's folder on the machine running nzbfast"))}" data-act="open-item-folder" data-stop="1" data-args="${actArgs(s.nzo_id)}">📂 ${esc(t('menu.showfolder','Show in folder'))}</button>`
    +`<div class="u-mt-6px"><button class="ghost mini danger" title="${escA(t('hist.delfiles.title','Remove this entry AND delete the downloaded files from disk. Asks first.'))}" data-snd="remove" data-act="delete-history-files" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button></div>`]);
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
      +`<div class="u-mt-6px"><button class="ghost mini" data-act="retry-move" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.movefail.retry','Try the move now'))}</button></div>`]);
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
    `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" data-act="download-nzb" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('dl')} ${t('drawer.getnzb','Download .nzb')}</button>`]);
  // The report, beside the .nzb - the two "take this away with you"
  // actions of the drawer, and the only two that produce something to
  // paste or attach. It is still in the ⋯ menu; this is the copy that
  // makes anyone reach for it, and the drawer is where a user who is
  // trying to work out what went wrong already is.
  rows.push([t('rep.title','Download report'),
    `<button class="ghost mini" data-s="margin-inline-start:0" data-act="create-report" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('report')} ${esc(t('menu.report','Create report'))}</button>`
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
    +`<div class="u-mt-6px"><button class="ghost mini" title="${escA(t('hist.play.title','Open the largest video file in the default player on the machine running nzbfast'))}" data-act="open-item-file" data-stop="1" data-args="${actArgs(s.nzo_id)}">▶ ${esc(t('menu.play2','Play'))}</button></div>`]);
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
  const inner=`<td colspan="4"><dl class="histdet">${
    rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></td>`;
  // Kept as markup as well as a node: the list render re-emits this drawer as
  // its own keyed row, so a tick rebuilds it only when its words change - and
  // an open <details> inside it survives every tick that does not.
  histDrawerHtml.set(tr.dataset.id, inner);
  const d=document.createElement('tr');
  d.className='drawer';
  d.dataset.rk='hd:'+tr.dataset.id;
  d.__rkHtml=`<tr class="drawer">${inner}</tr>`;
  mountMarkup(d, inner);
  tr.classList.add('open');
  tr.after(d);
}

// Put a failed attempt's log on the clipboard - this block is exactly
// what a bug report wants, and selecting 160 lines out of a scroller by
// hand is how people end up pasting four of them. Read back off the
// <pre> rather than carried in an attribute: the text is somebody
// else's filenames, and it is already safely escaped in the DOM.

export function copyFailDetail(btn){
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

export function init_queue_history(){}

// Published for modules that must call this domain without importing it
// back (see runtime.js): keeps this module graph acyclic.
Object.assign(runtime, { altOfferBlock, altSwitch, altSwitchBlock, firstClause, histFilter, histRowSpace, histSpaceHtml, histWhen, renderHistory, toggleHistRow });
