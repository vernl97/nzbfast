// Dashboard module: queue-history (auto-modularized from web/dashboard.html)
import { authHeaders } from '../shared/auth.js';
import { applySafeCssDecl, mountMarkup } from '../shared/dom.js';
import { note } from '../shared/sound.js';
import { hSel, retryJob, selActive, selCheckHtml, updateSelBar } from './actions.js';
import { JF_FOLD, originGlyph, originIconHtml, originLabel, svgIc } from './appearance.js';
import { _set_dashHRev, _set_histLimitOverride, _set_histSearch, _set_lastDiskW, _set_provLive, _set_resInfo, _set_resLive, drawRes, drawStacked, fmtEta, fmtSize, histFull, histLimitOverride, histSearch, lastDiskW, lastHist, push, renderEvTip, resHist, tick } from './charts.js';
import { MOTION_OFF, PC, _set_lastProvSort, _set_lastT, _set_poolEvents, _set_provOrder, actArgs, api, busy, esc, fmtRate, gb, key, lastProvSort, lastQ, lastServerBytes, lastT, mustOk, num, poolEvents, provHist, provOrder, provSortSecs, reportRefusal, rowHost, rowKeys, rowOrder, setHtml, speedHist, t, tErr, tStatus, tn, unit } from './core.js';
import { LOCALE } from './env.js';
import { paintProvNotice, refusalDetailHtml, renderQueue, whyPhrase } from './indexer-logs.js';
import { eatVolMode, previewMode, srvAutoConn, srvList, srvTuned, toast } from './ladder-sounds.js';
import { applyAllCardCaps, colPrefs, connText, displayTitle, histExpanded, histRows, provName, setHistExpanded, updateSysSummary } from './layout.js';
import { provColor, provUsageCell, restoreKbdFocus, usageByProv } from './modals.js';
import { _set_lastDiskHost, _set_lastSessionBytes, capChip, paintQueueFree, renderSpeedEquiv } from './servers-diag.js';
import { apiPost, escA, shortWhen, srvAsked, srvMax, tuneAgeChip, tuneApplies } from './settings.js';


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

export let lastHistSlots=[];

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
export const SHAPE_EN={
  'rar5':'RAR5','rar4':'RAR4','7z':'7z','zip':'zip',
  'store':'stored','compressed':'compressed','mixed':'mixed',
  'encrypted':'encrypted',
  'one-pass':'one-pass','unlock-at-end':'unlocked at the end',
  'on-disk':'unpacked after download','mixed-pass':'partly on disk',
  'inner-7z':'7z inside','inner-rar':'RAR inside'};

export function shapeBadge(tag){
  const toks=String(tag||'').split(/\s+/).filter(Boolean).slice(0,8);
  if(!toks.length) return '';
  const label=toks.map(k=>k in SHAPE_EN?t('shape.'+k,SHAPE_EN[k]):k).join(' · ');
  // What the badge is, then what it means for this particular set.
  let why='';
  if(toks.includes('mixed-pass')) why=t('shape.why.mixed','Part of this download was written straight out as it arrived; the rest landed on disk to be unpacked afterwards.');
  else if(toks.includes('on-disk')) why=t('shape.why.ondisk','The archive parts land on disk first and are unpacked once the download finishes.');
  else if(toks.includes('unlock-at-end')) why=t('shape.why.unlock','Password-protected: the archive downloads locked and is unlocked when the download finishes.');
  // UX §17: this used to promise the archive parts "never land on your
  // disk", full stop. That is true right up until a repair needs them:
  // rebuilding a damaged set materialises the volumes, and this is
  // exactly the shape the unpack-space forecast skips - so the one case
  // that takes disk space unexpectedly was the one with no warning
  // anywhere. Say what holds and name the exception instead.
  else if(toks.includes('one-pass')) why=toks.includes('encrypted')
    ? t('shape.why.enc','The files are written straight out as the archive downloads, and the password is applied to the bytes as they arrive - nothing is ever stored locked.')
    : t('shape.why.onepass','The files are written straight out as the archive downloads, so the archive parts normally never land on your disk. If the download turns out to need repairing, the parts it has to rebuild are written out first and that does take room.');
  return `<span class="qbadge shape${shapeTint(toks)}" title="${escA(t('shape.title','What this download turned out to be.')+(why?' '+why:''))}">${esc(label)}</span>`;
}

// §77 pre-flight verdict for a queued job: what a STAT sample of a few
// of its articles said, across every configured server, before a byte
// was spent. ADVISORY - the job downloads either way, whatever colour
// this is, because a post nobody carries yet and a post nobody carries
// any more are the same answer.
//
// The tooltip always names the SAMPLE SIZE. Eight articles out of nine
// thousand cannot measure how complete a release is, and a badge that
// let itself be read as a percentage would be the whole feature going
// wrong.
export function healthLabel(b){
  return b==='green' ? t('queue.health.green','Looks complete')
       : b==='amber' ? t('queue.health.amber','May still be propagating')
       : b==='red'   ? t('queue.health.red','May be incomplete')
       : '';
}

export function healthTip(h){
  return t('queue.health.title','Checked before downloading - sampled articles {sampled}, present on at least one server {present}, servers that answered {answered}, post age in days {age}. A sample this small cannot prove a post is bad, so this is a hint and the download runs either way.',
    {sampled:h.sampled, present:h.present, answered:h.answered, age:h.age_days});
}

// TODO §282: the repair data gets its own verdict, never folded into the
// one above. On 24 Aug 2026 two jobs failed with the payload 99.2% and
// 99.8% intact because the PAR2 set was the half the provider would not
// serve, and both badged green here - the sampler skipped the recovery
// volumes outright, so it checked the healthy half and said so.
//
// The row shows the WORSE of the two, so a clean payload can no longer
// carry a green dot over unusable repair data; the numbers stay
// separate, because "the payload is short" and "the repair data is
// short" call for completely different things.
export const HRANK={green:0,amber:1,red:2};

export function healthWorse(h){
  const r=h&&h.recovery;
  return (r&&r.bucket&&(HRANK[r.bucket]||0)>(HRANK[h.bucket]||0)) ? r : null;
}

export function recLabel(b){
  return b==='amber' ? t('queue.health.rec.amber','Repair data may be missing')
       : b==='red'   ? t('queue.health.rec.red','Repair data missing')
       : '';
}

export function recTip(r){
  return t('queue.health.rec.title','The post\'s repair data was checked too - sampled articles {sampled}, present on at least one server {present}, servers that answered {answered}. A post can be almost complete and still not be repairable when this is the half that is missing. Advisory like the rest: the download runs either way.',
    {sampled:r.sampled, present:r.present, answered:r.answered});
}

// The same verdict opened out in the queue drawer: the sentence, the
// per-server split (which is the part that separates "nobody has this"
// from "the cheap block account does not"), and the standing reminder
// that none of it can stop the download.
export function healthDetail(h, id){
  if(!h||!h.bucket) return '';
  const cls = h.bucket==='green' ? 'ok' : h.bucket==='red' ? 'bad' : 'warn';
  const per=(h.per_server||[]).map(x=>
    `<span>${esc(String(x.host).replace(/^(news|reader)\./,''))} <b>${x.have}</b>/${h.sampled}</span>`).join('');
  const w=healthWorse(h);
  const auto=h.bucket!=='green'||!!w;
  const open=id?(auto?!JF_FOLD.health.has(id):JF_FOLD.health.has(id)):auto;
  const summary=t('drawer.health.sum','{present}/{sampled} sampled · {days}d old',{present:h.present,sampled:h.sampled,days:h.age_days})
    +(h.answered>1?` · ${t('drawer.health.servers','{n} servers',{n:h.answered})}`:'');
  const tog=id?`<button class="ghost mini" data-s="margin:0;display:inline-flex;align-items:center;gap:4px" data-act="d_jfFold_12" data-stop="1" data-args="${actArgs(id)}">${svgIc('chevron-right','dchev'+(open?' open':''))} ${esc(t('hist.detail','Details'))}</button>`:'';
  return `<div class="dhealth">`+
    `<div class="dhealth-row">`+
      `<span class="dhealth-status ${cls}">${svgIc(h.bucket==='green'?'check-circle':'alert-circle')} ${esc(t('drawer.health','Pre-flight'))}: ${esc(healthLabel(h.bucket))}</span>`+
      `<span class="dim">${esc(summary)}</span>`+
      tog+
    `</div>`+
    (w?`<div class="${w.bucket==='red'?'bad':'warn'}" data-s="margin-top:4px">${esc(recLabel(w.bucket))} (${w.present}/${w.sampled} sampled)</div>`:'')+
    (h.sunk?`<div class="dim u-mt-4px">${esc(t('drawer.health.sunk','Queued behind healthier items of the same priority. Increase priority or reorder to run sooner.'))}</div>`:'')+
    (open?`<div class="dhealth-det">`+
      (per?`<div class="dsrv">${per}</div>`:'')+
      `<div>${esc(t('drawer.health.hint','Advisory sample only: downloads always proceed regardless of this result. Some providers return placeholder data for removed articles, which is only detected during download.'))}</div>`+
    `</div>`:'')+
  `</div>`;
}

// §282 item 12: the engine has concluded this download cannot finish,
// and the row says so and offers the way out. The two halves are
// deliberately separate - the notice is worth having on its own, and it
// is the half that was missing from the incident this was designed
// against ("it never told me up front that it could not finish").
//
// The REASON arrives as a token plus the daemon's own sentence for it.
// Render the token when we know it, fall back to the sentence when we do
// not: a verdict added on the daemon side then reads in English for the
// one release before its catalogue key exists, instead of not at all.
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
export const ALTHUNT={};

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
  return head+sp.map(a=>`<div class="u-mt-6px"><button class="ghost mini" data-act="d_altSwitch_13" data-args="${actArgs(s.nzo_id,a.nzo_id)}">${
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
  h+=`<div class="u-mt-6px"><button class="ghost mini" ${st.busy?'disabled':''} data-act="d_altHunt_14" data-args="${actArgs(s.nzo_id)}">${
    st.busy?t('drawer.alt.searching','Looking...'):t('drawer.alt.search','Look for another copy')}</button></div>`;
  if(st.err) return h+`<div class="dim u-mt-4px">${esc(st.err)}</div>`;
  if(!st.rows) return h;
  if(!st.rows.length) return h+`<div class="dim u-mt-4px">${
    t('drawer.alt.nores','Your indexers offered no other copy of this release.')}</div>`;
  return h+st.rows.map(c=>`<div class="u-mt-6px"><button class="ghost mini" data-act="d_altPick_15" data-args="${actArgs(s.nzo_id,c.key)}">${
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
  return sp.map(a=>`<div data-s="margin-top:2px"><button class="ghost mini" data-act="d_altSwitch_13" data-args="${actArgs(s.nzo_id,a.nzo_id)}">${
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
export function dupHeld(s){
  const l=s&&s.labels;
  return Array.isArray(l)&&(l.indexOf('DUPLICATE')>=0||l.indexOf('ALTERNATIVE')>=0);
}

// ---- Force priority: show it, and let the user take it back --------------
//
// Force (SAB priority 2) runs even while the queue is paused. That is the
// documented semantic and it stays; what was missing was any sign of it on
// the row. A user pressed Pause, the download kept going at line rate, and
// the row said nothing (reported 21 Sep 2026) - they had never chosen Force:
// the download-anyway button on a held duplicate writes it. So the row says
// "forced", the pause pill names the jobs it did not stop, and stopping the
// force is one click that leaves the job in the queue.
//
// `priority` is the SAB word and is enough on its own; a held duplicate
// reports Normal, and a released one reports Force.
export function isForced(s){ return !!s && s.priority==='Force'; }

// One place, one literal: the badge, the row button and the drawer all say
// this sentence, and the i18n extractor reads the default off the call.
export function forcedTip(){
  return t('queue.forced.title','Force priority: this download runs even while the queue is paused. Stop forcing it to make a pause apply to it - it stays in the queue at Normal priority.');
}

export function forceChip(s){
  if(!isForced(s)) return '';
  return ` <button type="button" class="qbadge force" title="${escA(forcedTip())}" data-act="d_unforceJobs_16" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('force')} ${esc(t('queue.forced','forced'))}</button>`;
}

// The row's one-click control: replaces the force button on a forced queued
// row (which has nothing left to do there) and rides beside stop on the
// downloading one.
export function unforceBtn(s){
  return `<button class="ghost mini" title="${escA(forcedTip())}" aria-label="${escA(t('queue.unforce','stop forcing'))}" data-snd="down" data-act="d_unforceJobs_16" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('unforce')}</button>`;
}

// The drawer's version: the sentence, and the words on the buttons - plus
// the way back to the hold for a copy that was a held duplicate.
export function forceBlock(s){
  if(!isForced(s)) return '';
  // Raw: jsArg does the escaping. An escA here first was a second layer the
  // browser never undoes, so the handler got `&amp;` for `&`.
  const id=s.nzo_id;
  const dn='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-arrow-down"/></svg>';
  return `<div class="dforce" title="${escA(forcedTip())}">`
    +`<b>${esc(t('queue.forced.label','Force priority'))}</b>`
    +`<span class="dim">${esc(t('queue.forced.short','Runs even while queue is paused'))}</span>`
    +`<button class="ghost mini" data-act="d_unforceJobs_16" data-stop="1" data-args="${actArgs(id)}">${dn} ${esc(t('queue.unforce','stop forcing'))}</button>`
    +(s.held_for?`<button class="ghost mini" title="${escA(t('queue.rehold.title','Put this copy back on hold as a duplicate, the way it was before you pressed download anyway. It stays in the queue, stopped.'))}" data-act="d_reholdJob_17" data-stop="1" data-args="${actArgs(id)}">${esc(t('queue.rehold','put back on hold'))}</button>`:'')
    +`</div>`;
}

// Back to Normal - the job stays in the queue, and is neither restarted
// nor deleted. Under a queue pause the daemon winds a running job down
// (it resumes from the journal), so the toast is the same sentence either
// way. `ids` so the pause toast can take the whole exempt list at once.
export async function unforceJobs(ids){
  if(!ids||!ids.length) return;
  const j=await apiPost('queue',{name:'priority', value:ids.join(','), value2:'0'});
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.unforced','No longer forced: back to Normal priority. It stays in the queue, and a pause now applies to it.'));
  tick();
}

// A released duplicate back to the hold it came from (Duplicate priority
// on a row that was held for another is the hold again, daemon-side).
export async function reholdJob(id){
  const j=await api('queue',`&name=priority&value=${encodeURIComponent(id)}&value2=-3`);
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.reheld','Back on hold. It stays in the queue.'));
  tick();
}

export function insChip(s){
  const q=s&&s.insurance; if(!q) return '';
  // Two of the four states are claims about a row that is WAITING, and a
  // promotion clears `paused` without clearing `insurance` - so on a row
  // the user has just started they would read "saved when the line is
  // free" and "could not be saved" over a download that is running. The
  // other two stand on any row: `fetching` is paused by construction,
  // and `banked` is still true (and still the answer to "why is this
  // finishing so fast") on the row resuming from what was banked.
  const waiting=s.status==='Paused';
  if(q.retired) return !waiting?'':` <span class="bad" title="${escA(t('queue.ins.stalled.title','Tried {n} times to fetch this download\'s files early and could not. That usually means the post itself is going: start it now if you still want it.',{n:q.attempts}))}">· ${t('queue.ins.stalled','could not be saved')}</span>`;
  if(q.banked) return ` <span class="ok" title="${escA(t('queue.ins.saved.title','Every file is on disk already, fetched while the post was still whole. Starting this unpacks what is here instead of downloading it again.'))}">· ${t('queue.ins.saved','saved')}</span>`;
  if(q.fetching) return ` <span class="ok" title="${escA(t('queue.ins.saving.title','Fetching this download\'s files in the background, while the post is still whole. It runs only while nothing else is downloading and stops within seconds when something is.'))}">· ${t('queue.ins.saving','saving this now')}</span>`;
  return !waiting?'':` <span class="dim" title="${escA(t('queue.ins.wait.title','This download\'s files will be fetched in the background while the post is still whole, whenever nothing else is downloading.'))}">· ${t('queue.ins.wait','saved when the line is free')}</span>`;
}

// ...and the same four states as a sentence, with the control under it.
//
// The state sentences are the chip's own tooltips rather than a second
// set of strings: the chip is the short form of exactly this, and two
// vocabularies for one state is how the deferred badge and its drawer
// panel drifted apart before U1.
export function insBlock(s){
  const q=s&&s.insurance;
  const cap=(lastQ&&lastQ.insurance_cap_gb)||0;
  // Nothing to say on an ordinary queue: no feature, no row in it.
  if(!q&&!cap) return '';
  const on=!!q;
  // Same reading as insChip's: the retired and waiting sentences are
  // claims about a row that has not been started, and a promotion clears
  // `paused` without clearing `insurance`. The CONTROL below stays on
  // either way - un-marking a row you have just started is a perfectly
  // ordinary thing to want.
  const waiting=s.status==='Paused';
  const line = !on || (!waiting && !q.banked && !q.fetching)
    ? ''
    : q.retired
    ? t('queue.ins.stalled.title','Tried {n} times to fetch this download\'s files early and could not. That usually means the post itself is going: start it now if you still want it.',{n:q.attempts})
    : q.banked
    ? t('queue.ins.saved.title','Every file is on disk already, fetched while the post was still whole. Starting this unpacks what is here instead of downloading it again.')
    : q.fetching
    ? t('queue.ins.saving.title','Fetching this download\'s files in the background, while the post is still whole. It runs only while nothing else is downloading and stops within seconds when something is.')
    : t('queue.ins.wait.title','This download\'s files will be fetched in the background while the post is still whole, whenever nothing else is downloading.');
  // The daemon's own sentence for the last failure, verbatim, exactly as
  // the benched panel carries `defer_reason`: "three tries failed" is a
  // count, and only this says whether the articles are gone or the
  // provider was simply down.
  // ...and only under the sentence it is evidence FOR: a stale reason on
  // a row the user has since started reads as a failure of the download
  // that is running.
  const note = on&&q.note&&line
    ? `<br><span class="dim">${t('drawer.ins.note','Last attempt:')} ${esc(q.note)}</span>`
    : '';
  // A row already insured can always be un-insured; insuring one needs
  // the budget AND a paused row - the daemon's insure_refusal refuses a
  // running or in-line row outright, so on those the button's only
  // possible outcome would be its own red refusal toast, and a control
  // that can never succeed is the defect the whole api contract exists
  // to stop.
  const btn = on
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.off.title','Stop fetching this in the background. Anything already on disk stays, and the download picks up from it whenever you start it.'))}" data-act="d_insureJob_18" data-args="${actArgs(s.nzo_id)}">${t('drawer.ins.off','Stop saving this one')}</button>`
    : cap&&waiting
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.on.title','Fetch this download\'s files in the background now, while the post is still whole, and unpack them only when you start it.'))}" data-act="d_insureJob_19" data-args="${actArgs(s.nzo_id)}">${t('drawer.ins.on','Save this one early')}</button>`
    : '';
  const off = on&&!cap
    ? `<br><span class="warn">${t('drawer.ins.capoff','Saving downloads early is switched off: this one is marked for it but nothing will be fetched until a disk budget is set in Settings, under Downloading.')}</span>`
    : '';
  // With the ON button gated on `waiting`, an ordinary unpaused row on
  // a queue with a budget set now has nothing to say - no empty strip.
  if(!line&&!note&&!off&&!btn) return '';
  return `<div class="dim" data-s="font-size:var(--fs-sm);margin-top:7px;padding-top:7px;border-top:1px dashed var(--line)">${line}${note}${off}${line||off?'<br>':''}${btn}</div>`;
}

export async function insureJob(btn,id,on){
  await busy(btn, on?t('busy.saving','Saving…'):t('busy.stopping','Stopping…'), async()=>{
    mustOk(await api('queue',`&name=insure&value=${encodeURIComponent(id)}&value2=${on}`));
    toast(on?t('toast.ins.on','This one will be saved in the background.')
            :t('toast.ins.off','No longer saving this one early.'));
    tick();
  });
}

export function healthBadge(h){
  if(!h||!h.bucket) return '';
  const w=healthWorse(h), b=w?w.bucket:h.bucket;
  // Healthy posts stay quiet on the queue row; full health details live in
  // the expandable drawer so warning/degraded posts stand out immediately.
  if(b==='green') return '';
  const cls = b==='red' ? 'bad' : 'warn';
  const dot=`<span class="hdot" aria-hidden="true"></span>`;
  const body = `${dot}${esc(w?recLabel(b):healthLabel(b))}`;
  return ` <span class="hbadge ${cls}" title="${escA(w?recTip(w):healthTip(h))}">${body}</span>`;
}


// §76 quality chip: what the file's own header says it is, read while it
// downloads. "2160p HEVC HDR10 · DDP 5.1".
//
// The tokens are deliberately NOT translated, for the same reason
// identSource is not: they are format names that read the same in every
// language, and they are the exact tokens the release name uses - which
// is the whole point of putting the two side by side.
export function mediaLabel(m){
  const head=[m.res,m.vcodec,m.hdr].filter(Boolean).join(' ');
  return [head,m.audio].filter(Boolean).join(' · ');
}

// One sentence per contradiction, in the reader's language, with the two
// technical tokens dropped in.
export function mediaWhy(m){
  return (m.mismatch||[]).map(x=>t('media.mismatch.line',
    'The name says {claimed}, but the file is {actual}.',{claimed:x.claimed,actual:x.actual}));
}

// The contradiction, spelled out. The row chip is glanceable and easy to
// miss; a user who opens the drawer is asking "should I keep this?" and
// deserves the sentences rather than a tooltip they have to hover for.
// §129 3e: the measurement behind a storage pause, as one sentence.
//
// The daemon also sends `evidence`, the same sentence pre-composed - but
// it builds that one in English for the log and the notification, and a
// formatted sentence cannot be translated at the display edge the way a
// bare status word can (the API-strings-stay-English rule). So the
// numbers ride the payload too and the sentence is composed here, in the
// reader's language and with their number formatting. The daemon's
// string is the fallback for a payload from an older build.
export function storageEvidence(sp){
  if(!sp) return '';
  if(sp.window_secs==null) return sp.evidence||'';
  return t('queue.storage.evidence','Write stalls: {a} s out of the last {b} s on {path}.',
    {a:num(sp.stalled_secs||0,0),b:num(sp.window_secs,0),path:sp.path||''});
}

// The drawer's account of the same pause, shown only on the job it
// actually stopped.
//
// The recovery line is the load-bearing half. A paused row with an
// unexplained stop is exactly what has users deleting a job whose
// journal is intact - so the block says what was measured, which folder
// it was measured on, that nothing has been lost, and that the queue
// starts itself again.
export function storagePauseBlock(s){
  const sp=lastQ&&lastQ.storage_pause;
  if(!sp||sp.nzo_id!==s.nzo_id) return '';
  const n=sp.healthy_probes|0, need=sp.probes_needed|0;
  // The probe tally is a ratio, not a counted noun, so it needs no
  // plural forms in any of the 27 catalogues - and it reads as progress,
  // which is the point of showing it at all.
  return `<div class="warn u-fs-sm_mt-7px">${
      esc(t('drawer.storage.head','Paused: output storage is not keeping up.'))}<br>
    <span class="dim">${esc(storageEvidence(sp))}<br>
    ${esc(t('drawer.storage.kept','Everything downloaded so far is kept.'))}
    ${esc(t('drawer.storage.recheck','nzbfast is re-checking the folder and starts the queue again by itself once it answers normally.'))}
    ${need?esc(t('drawer.storage.probes','Clean write checks in a row: {n} of {need}.',{n:num(n,0),need:num(need,0)})):''}
    ${sp.probe_ms?esc(t('drawer.storage.last','Last check took {s} s.',{s:num(sp.probe_ms/1000,1)})):''}</span></div>`;
}

export function mediaWarnBlock(m){
  const why=m?mediaWhy(m):[];
  if(!why.length) return '';
  return `<div class="warn u-fs-sm_mt-7px">${
    esc(t('media.mismatch','This file does not match its name.'))}<br>
    <span class="dim">${why.map(esc).join('<br>')}</span></div>`;
}

// Codec → tint class. Two vocabularies reach this: the probe's spelling
// ("HEVC", "H.264") and the release-name parser's ("x265", "x264"), and
// the chip is fed by both depending on whether the file has been read
// yet - so match on both rather than on whichever one was in front of us
// while writing this.
//
// Violet = the modern efficient codecs, blue = the H.264 workhorse,
// nothing = everything older. The split is what a user actually wants
// off a glance ("will this play on the thing I own, and is it worth the
// bytes"), and the old formats earning no colour is the point: a row
// with no tint has nothing notable in it.
export function codecTint(v){
  const c=String(v||'').toLowerCase().replace(/[.\-_ ]/g,'');
  if(!c) return '';
  if(c==='av1'||c==='hevc'||c==='h265'||c==='x265'||c==='vp9') return ' t-hi';
  if(c==='h264'||c==='x264'||c==='avc') return ' t-mid';
  return '';
}

// Shape → tint class, on the same two-hue budget.
//
// Violet for encrypted because it is the one shape that changes what the
// user has to DO (find the password). Blue for the two cheap shapes, and
// they are cheap for different reasons: `store` means the archive holds
// no compression to undo, `one-pass` means it was written straight out
// and never landed on disk. A set can be either without being both -
// "stored · partly on disk" is a real combination - so both tokens earn
// the tint on their own. Ordinary compressed sets stay grey: they are
// the baseline the other two are worth noticing against.
export function shapeTint(toks){
  if(toks.includes('encrypted')) return ' t-hi';
  if(toks.includes('store')||toks.includes('one-pass')) return ' t-mid';
  return '';
}

export function mediaBadge(m){
  if(!m) return '';
  const label=mediaLabel(m);
  if(!label) return '';
  const why=mediaWhy(m);
  // Partial reads are normal for the first seconds of a download and are
  // not worth saying on the row itself; the tooltip mentions it. Its own
  // sentence, not the panel's `probe.partial` fragment - that one is
  // written to sit under a heading, and reads as a fault mid-tooltip.
  const note=m.complete?'':' '+t('media.partial','This is what has arrived so far; more may follow as the download continues.');
  const tip=why.length
    ? t('media.mismatch','This file does not match its name.')+' '+why.join(' ')
    : t('media.title','What this file actually is, read from the file itself rather than its name.')+note;
  // No codec tint when the bytes deny the name: `.bad` would win the
  // cascade anyway, but a chip carrying both classes claims the file is
  // two things at once for anyone reading the DOM.
  return `<span class="qbadge media${why.length?' bad':codecTint(m.vcodec)}" title="${escA(tip)}">${
    why.length?'⚠ ':''}${esc(label)}</span>`;
}

// Which oracle named a release, as a label. Deliberately NOT translated
// and deliberately not the internal token: these are a service name and
// two file formats, which read the same in every language, and "the
// par-hash said so" is not a sentence anybody should have to meet.
export const IDENT_SRC={srrdb:'srrdb', xrel:'xREL', 'par-hash':'PAR2', 'mkv-title':'MKV'};

export function identSource(src){ return IDENT_SRC[src]||''; }


// The canonical name beside the posted one, in the history row itself.
// This is the whole payoff for an obfuscated post: the row reads
// "8a7f2c1b… · Example.Movie.2019.1080p-GRP" instead of a hash alone.
// No label - a second name after a separator needs no explaining, and
// the drawer says where it came from.
export function identName(s){
  // The second name on the row was bare dim text: it looks like part of
  // the release name, and nothing said where it came from or why it
  // disagrees with what is beside it. The drawer names the source that
  // answered; this says what KIND of thing it is, which is the question
  // asked in passing.
  return s.identity_name
    ? ` <span class="dim" title="${escA(t('hist.identity.tip','What an identity check says this release actually is. It is a second opinion beside the name you submitted, never a replacement - open the row to see which source answered.'))}">· ${esc(s.identity_name)}</span>`
    : '';
}

// Truth-audit I: which Smart Folder rule chose this job's category. A
// rule can move a download into a folder the user did not pick, and
// nothing said so - the category simply was not what they expected. A
// quiet glyph with the rule's name in its tooltip, on the row where the
// question gets asked.
export function ruleBadge(s){
  return s.smart_rule
    ? ` <span class="qbadge" title="${escA(t('queue.byrule','Category set by your Smart Folder rule "{name}".',{name:s.smart_rule}))}">▦</span>`
    : '';
}

// §139 (issue #30): the job's category on the row itself, instead of
// only behind a click. The four built-ins get fixed, well-spaced hues;
// any user category hashes its lowercased name, so the colour is
// stable across the queue, history and every browser without anyone
// assigning it. '*' is SAB's "no category" and shows nothing - in a
// one-category setup a pill on every row would just be noise.
export const CAT_HUES={tv:210,movies:285,music:150,books:35};

export function catBadge(c){
  if(!c||c==='*') return '';
  const k=String(c).toLowerCase();
  let hue=CAT_HUES[k];
  if(hue==null){ let h=0; for(let i=0;i<k.length;i++) h=(h*31+k.charCodeAt(i))>>>0; hue=h%360; }
  return ` <span class="qbadge cat" data-s="--catc:oklch(62% 0.13 ${hue})" title="${escA(t('row.cat.title',"This download's category. Finished downloads are filed in its folder."))}">${esc(c)}</span>`;
}

// When the job finished, kept short in the row - time alone for today,
// day+month this year, day+month+year beyond - with the full stamp on
// hover; the drawer spells it out. `completed` is unix seconds and 0
// means the daemon does not know (a spool entry from before the field
// existed), which must show as nothing, never as 1970.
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
    } <a href="#" data-act="d_goSetting_20">${t('hist.divnudge.check','Check server diversity')}</a> · <a href="#" data-act="d_dismissDivNudge_21">${t('hist.divnudge.dismiss','dismiss')}</a>`);
}

export function dismissDivNudge(){
  const miss=(lastHistSlots||[]).filter(s=>histFailed(s)&&s.fail_kind==='missing');
  localStorage.divNudgeUpto=String(Math.max(+localStorage.divNudgeUpto||0,
    Math.floor(Date.now()/1000), ...miss.map(s=>s.completed||0)));
  document.getElementById('divNudge').style.display='none';
  return false;
}

export function renderHistory(slots){
  if(slots) lastHistSlots=slots;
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
      +` data-act="d_setHistFilter_22" data-args="${actArgs(k)}">${labels[k]} <span class="dim">${count(k)}</span></button>`).join(''));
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
  if(!selGuard)
  setHtml(document.querySelector('#hist tbody'), rows.map(s=>{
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
      const ctl=(s.password_required?`<button class="ghost mini" aria-label="${escA(t('hist.unlock','unlock'))}" title="${escA(t('hist.unlock.title','Archive is password-protected: enter the password to unpack the verified volumes'))}" data-act="d_unlockJob_23" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')}</button>`:'')+
        ((leadSearch||rotted)?`<button class="ghost mini" aria-label="${escA(t('hist.find','find another'))}" title="${escA(t('hist.find.title','Search the wall and your indexers for another release of this title'))}" data-act="d_findAnother_24" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('search')}</button>`:'')+
        // U8: when the daemon's one useful move is a settings row or
        // the output folder, put that control ON the row - the same
        // verbs the drawer's histFixBtn offers, so the row and drawer
        // stay one action system. The dimmed Retry beside it keeps its
        // "fix the cause first" title; now the fix is one click left.
        ((act==='servers'||act==='retention')?`<button class="ghost mini" aria-label="${escA(t('hist.act.servers','Server settings'))}" title="${escA(t('hist.act.servers.title','Open the server list - this failure was decided by your own server setup'))}" data-act="d_goSetting_25" data-stop="1">${svgIc('settings')}</button>`:'')+
        (act==='path'?`<button class="ghost mini" aria-label="${escA(t('hist.act.folder','Show the folder'))}" title="${escA(t('hist.act.folder.title','Open this job’s output folder, where the evidence is'))}" data-act="d_openItem_26" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('folder')}</button>`:'')+
        (retryable?`<button class="ghost mini${retryDim?' dimbtn':''}" aria-label="${escA(t('hist.retry','retry'))}" title="${escA(retryTip)}" data-act="d_retryJob_27" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('retry')}</button>`:'')+
        // The same menu the right-click opens - as a visible button,
        // because touch has no right-click and four of these actions
        // (play, show in folder, change category, delete files) had no
        // other route at all.
        `<button class="ghost mini" aria-haspopup="menu" title="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" aria-label="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" data-act="d_histMenu_28" data-stop="1" data-args="${actArgs(s.nzo_id,retryable)}">⋯</button>`+
        `<button class="ghost mini" title="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" aria-label="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" data-snd="remove" data-act="d_delHist_29" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('close')}</button>`;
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
      return `<tr class="item ${cls}${hSel.has(s.nzo_id)?' is-sel':''}" data-id="${escA(s.nzo_id)}" data-act="d_toggleHistRow_30" tabindex="0"
        data-ev-keydown="d_if_31"
        data-ev-dblclick="d_openItem_32" data-dblclick-args="${actArgs(s.nzo_id)}" data-ctx="d_histMenu_33" data-ctx-args="${actArgs(s.nzo_id,retryable)}">
        <td class="selcol"><span class="sdot" role="img" title="${escA(dotLabel)}" aria-label="${escA(dotLabel)}"></span>${selCheckHtml('h',s.nzo_id,s.name)}</td>
        <td class="hname"><span class="nm"><span class="hnamecol"><span class="nmtxt" data-full="${escA(s.name)}">${esc(displayTitle(s.name, s.identity_name, s.arr_title))}</span><span class="hbadges">${identName(s)}${catBadge(s.category)}${mediaBadge(s.media)}${shapeBadge(s.archive_shape)}${originGlyph(s.origin)}${split?` <span class="warn">· ${t('hist.split','part of it did not move')}</span>`:''}${moveFail?` <span class="warn">· ${t('hist.movefail','not moved to its destination')}</span>`:''}${movingNow?` <span class="dim">· ${t('hist.moving','moving to its destination…')}</span>`:''}${notes}</span></span></span></td>
        <td class="hprog">${bar}</td>
        <td class="hacts u-ta-end">${ctl}</td></tr>`;
    }).join('')
      ||`<tr><td colspan="4" class="dim">${(count('all')||histSearch||cur!=='all')
          ? t('hist.noneFilter','nothing with this status')
          : t('hist.none.empty','Nothing has finished yet. Completed downloads show up here, newest first.')}</td></tr>`);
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
    ? `<button class="ghost mini" data-act="d_histShowMore_34">${esc(
        histExpanded()
          ? t('hist.morepage','show {n} more of {total}',{n:Math.min(200,more),total})
          : t('hist.more','show all {n}',{n:total}))}</button>`
    : (histExpanded()&&total>histRows()
        ? `<button class="ghost mini" data-act="d_setHistExpanded_35">${esc(t('hist.less','show fewer'))}</button>`:''));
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
export const PROBE={};
                                   // nzo_id -> {at, j, busy}
export function probeFetch(id){
  const e=PROBE[id]||(PROBE[id]={});
  // One header read per poll, and the file does not change shape often.
  // A settled answer is never re-fetched; an unfinished one is, slowly.
  if(e.busy) return;
  if(e.at&&(performance.now()-e.at<6000||!probeUnsettled(e.j))) return;
  e.busy=true;
  // A refusal (no such job, nothing playable in it, a key the page does
  // not have) is a settled answer, not a pending one: without a body to
  // stand in for it the box would sit on "reading the file…" forever.
  // The refusal bodies are JSON too, so they are parsed rather than
  // thrown away - one of them (503 `moving`: the payload is in flight
  // to its final folder, so the daemon looked in a folder the bytes
  // have left) is the ONE refusal that is not settled, and the box has
  // to keep asking or it would say "no video file" about a file that is
  // whole and lands seconds later.
  //
  // B188: a request that never got an answer is NOT one of those. A
  // rejected fetch (the daemon restarting, the link dropping) and a body
  // that is not JSON from anything but a 4xx (a proxy's 502 page) were
  // filed as the settled "no video file to read here", and the box never
  // asked again for the life of the page. They are `transient` now, which
  // keeps asking on the same slow clock. A non-JSON 4xx (the plaintext
  // auth refusals) stays settled, as above.
  const TRANSIENT={media:null,pending:false,transient:true};
  fetch('/preview/probe/'+encodeURIComponent(id), {headers: authHeaders(key, false)})
    .then(r=>r.json().catch(()=>(r.status>=400&&r.status<500?{media:null,pending:false}:TRANSIENT)))
    .catch(()=>TRANSIENT)
    .then(j=>{
      e.busy=false; e.at=performance.now(); e.j=j;
      const box=document.getElementById('pv-'+id);
      if(box){
        if(box.dataset.quiet==='1'&&j&&!j.media&&!probeUnsettled(j)){
          box.remove();
        } else {
          mountMarkup(box, probeBody(id));
          // The history drawer does not re-render on a tick the way the
          // queue one does, so a still-arriving file needs its own nudge.
          if(probeUnsettled(j)) setTimeout(()=>{ if(document.getElementById('pv-'+id)) probeFetch(id); },6000);
        }
      }
    });
}

// Worth asking again: more of the file is still landing, or the payload
// is being moved to its final folder. Everything else - an answer, or a
// refusal about a job that will not change - is settled.
export function probeUnsettled(j){ return !!(j&&(j.pending||j.moving||j.transient)); }

// Language names come from the browser, in the reader's own language:
// "German" in English, "Deutsch" in German. No catalogue key needed.
export const _langName={};

export function probeLang(c){
  if(!c||c==='und') return t('probe.lang.unknown','language not stated');
  try{ return (_langName[LOCALE]??=new Intl.DisplayNames([LOCALE],{type:'language'})).of(c)||c; }
  catch(e){ return c; }
}

export function probeDur(ms){
  const s=Math.round(ms/1000), h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60;
  return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(x).padStart(2,'0');
}

export function probeBody(id){
  const e=PROBE[id]||{}, j=e.j;
  if(!j) return `<span class="dim">${esc(t('probe.checking','reading the file…'))}</span>`;
  const m=j.media;
  if(!m) return `<span class="dim">${esc(j.moving
    ? t('probe.moving','the files are being moved to their final folder - this reads again when the move lands')
    : j.transient
    ? t('probe.retry','could not reach nzbfast just now - trying again')
    : j.pending
    ? t('probe.pending','not enough of the file has arrived yet')
    : t('probe.none','no video file to read here'))}</span>`;
  const v=(m.video||[])[0];
  const head=[esc((m.container||'').toUpperCase())];
  if(m.duration_ms) head.push(probeDur(m.duration_ms));
  if(v&&v.width) head.push(v.width+'&times;'+v.height);
  if(v&&v.fps) head.push(esc(String(v.fps))+' fps');
  if(v&&v.hdr&&v.hdr.format&&v.hdr.format!=='SDR') head.push(`<b>${esc(v.hdr.format)}</b>`);
  const line=(label,items)=>items.length
    ? `<div><span class="dim">${esc(label)}</span> ${items.join(' <span class="dim">·</span> ')}</div>` : '';
  // One descriptor per track, so tracks that describe identically print
  // identically - and a release carrying forty subtitle tracks that all
  // decline to state a language printed that same phrase forty times,
  // which is what the reader actually sees rather than "forty tracks"
  // (reported 24 Aug 2026). Collapse RUNS of equal descriptors, not every
  // equal descriptor in the list: "eng · fre · eng" is three tracks in
  // that order and must not read as "eng ×2 · fre". A run of one is left
  // exactly as it was, so a normal file's line does not change at all.
  // The bare &times;N carries no catalogue key, following the resolution
  // in `head` above rather than inventing a phrase to translate.
  const runs=a=>{
    const o=[];
    for(const s of a){
      const last=o[o.length-1];
      if(last&&last.s===s) last.n++; else o.push({s,n:1});
    }
    return o.map(r=>r.n>1?`${r.s} <span class="dim">&times;${r.n}</span>`:r.s);
  };
  const vids=runs((m.video||[]).map(x=>esc([x.codec, x.profile, x.level&&('L'+x.level),
      x.bit_depth&&(x.bit_depth+'-bit')].filter(Boolean).join(' '))));
  const auds=runs((m.audio||[]).map(x=>esc([x.codec, x.channel_layout, probeLang(x.lang)]
      .filter(Boolean).join(' '))));
  const subs=runs((m.subtitles||[]).map(x=>esc([x.codec, probeLang(x.lang),
      x.forced?t('probe.forced','forced'):'',
      x.kind==='bitmap'?t('probe.picture','picture'):''].filter(Boolean).join(' '))));
  return `<div data-s="font-size:var(--fs-sm);line-height:1.6">
    <div>${head.join(' <span class="dim">·</span> ')}</div>
    ${line(t('probe.video','Video'),vids)}
    ${line(t('probe.audio','Audio'),auds)}
    ${line(t('probe.subs','Subtitles'),subs)}
    ${(m.chapters||[]).length?`<div><span class="dim">${esc(t('probe.chapters','Chapters'))}</span> ${m.chapters.length}</div>`:''}
    ${m.title?`<div><span class="dim">${esc(t('probe.name','Title'))}</span> ${esc(m.title)}</div>`:''}
    ${m.complete?'':`<div class="dim">${esc(t('probe.partial','read from what has downloaded so far'))}</div>`}
    ${pvBlock(id,j)}
  </div>`;
}

// The box renders from the cache, so a re-render (the queue drawer
// rebuilds every tick) restores whatever the last answer was instead of
// flashing back to "reading…".
export function probeHtml(id, quiet){
  const j=(PROBE[id]||{}).j;
  if(quiet&&j&&!j.media&&!probeUnsettled(j)) return '';
  probeFetch(id);
  return `<div id="pv-${escA(id)}"${quiet?' data-quiet="1"':''} data-s="margin-top:7px">${probeBody(id)}</div>`;
}


// ---------------------------------------------------------------------
// §73 phase 2: can THIS browser open the file, and if so, open it here
// ---------------------------------------------------------------------
// The daemon says what the file IS; only the browser knows what it can
// do with it, and they differ per browser and per machine (HEVC decodes
// where the platform has it and nowhere else; AC-3 and E-AC-3 decode
// almost nowhere). So the verdict is computed here, from the codec
// strings the container itself spelled out, and it is allowed to say "I
// do not know" - which beats a <video> that shows a black rectangle and
// no reason.

// One element, reused: canPlayType is a pure question and the answers
// never change within a page load.
export const _pvEl=document.createElement('video'), _pvAsk={};

export function pvAsk(mime){
  if(_pvAsk[mime]!==undefined) return _pvAsk[mime];
  let r='';
  try{ r=_pvEl.canPlayType(mime)||''; }catch(e){ r=''; }
  // The second opinion, and the reason it is worth asking: a browser
  // that will not commit through canPlayType often still answers
  // isTypeSupported, which is the same decoder question asked of the
  // Media Source API.
  if(!r&&typeof MediaSource!=='undefined'&&MediaSource.isTypeSupported){
    try{ if(MediaSource.isTypeSupported(mime)) r='maybe'; }catch(e){}
  }
  return _pvAsk[mime]=r;
}

// What a file of this container is served as. Matroska is the one that
// matters and the one browsers disagree about - Chromium answers
// "probably" for it, others say nothing at all and play it anyway -
// which is why an unproven container is answered by trying, below.
export const PV_MIME={mkv:'video/x-matroska',webm:'video/webm',mp4:'video/mp4',avi:'video/x-msvideo'};

// The fallback codec strings, for a container that carried no
// configuration record to spell an exact one out of (AVI always).
export const PV_VFALL={h264:'avc1.42E01E',hevc:'hvc1.1.6.L93.B0',av1:'av01.0.05M.08',
  vp9:'vp09.00.10.08',vp8:'vp8'};

export const PV_AFALL={aac:'mp4a.40.2',mp3:'mp4a.40.34',opus:'opus',flac:'flac',
  vorbis:'vorbis',ac3:'ac-3',eac3:'ec-3',dts:'dtsc',truehd:'mlpa'};

export function pvVideoCodec(v){
  if(!v) return '';
  if(v.codec_rfc6381) return v.codec_rfc6381;
  // No exact string, and one guess here would be a lie: browsers decode
  // 8-bit H.264 and refuse High 10, so a deep track without a
  // configuration record answers "unknown" rather than "fine".
  if((v.bit_depth||8)>8) return '';
  return PV_VFALL[v.codec]||'';
}

export function pvAudioCodec(a){ return a?(a.codec_rfc6381||PV_AFALL[a.codec]||''):''; }

// How a codec is SPELLED in a sentence. Format names, deliberately
// untranslated (same rule as the row chip): they read the same
// everywhere and they are the tokens a release name uses. Without this
// the honest sentence about sound said "EAC3".
export const PV_NAME={h264:'H.264',hevc:'HEVC',av1:'AV1',vp9:'VP9',vp8:'VP8',mpeg2:'MPEG-2',
  mpeg4:'MPEG-4',vc1:'VC-1',mjpeg:'MJPEG',aac:'AAC',ac3:'AC-3',eac3:'E-AC-3',dts:'DTS',
  truehd:'TrueHD',mp3:'MP3',mp2:'MP2',opus:'Opus',flac:'FLAC',vorbis:'Vorbis',pcm:'PCM',wma:'WMA'};

export function pvName(c){ return PV_NAME[c]||(c||'').toUpperCase(); }

// Does this browser have the DECODER, container aside? Asked in the two
// containers every browser does advertise, so the answer is about the
// codec alone.
export function pvDecodes(codec,audio){
  if(!codec) return false;
  const box=audio?['audio/mp4','audio/webm','audio/mpeg']:['video/mp4','video/webm'];
  return box.some(b=>pvAsk(b+'; codecs="'+codec+'"'));
}

// §73 phase 3: what the daemon's remuxer can rewrap into the one
// container every browser opens. It never re-encodes, so the question is
// only whether these bytes have a place in an MP4 - which is why the
// list is short and why "cannot decode this codec" stays a dead end no
// amount of rewrapping fixes.
export const PV_RX_IN=['mkv','webm','mp4'], PV_RX_V=['h264','hevc','av1','vp9'];

export function pvRemuxable(m,v){
  return PV_RX_IN.indexOf(m.container)>=0 && PV_RX_V.indexOf(v.codec)>=0;
}

// Containers this browser has been SEEN to refuse, remembered per
// browser. Chrome plays Matroska it will not admit to in canPlayType,
// so the honest first answer is "try it" - and the try teaches us.
export function pvRefused(c){
  try{ return (localStorage.nzbfastPvNo||'').split(',').indexOf(c)>=0; }catch(e){ return false; }
}

export function pvNoteRefusal(c){
  try{
    const l=(localStorage.nzbfastPvNo||'').split(',').filter(Boolean);
    if(l.indexOf(c)<0){ l.push(c); localStorage.nzbfastPvNo=l.join(','); }
  }catch(e){}
}

// The verdict. `kind` is a closed set the copy branches on:
//   nothing   nothing parsed yet
//   nocodec   this browser cannot decode the video - honest dead end
//   silent    video yes, THIS audio track no (every AC-3 release)
//   plays     both, and the container is one the browser admits to
//   try       both, but the container is one it will not commit on
// `remux` rides alongside: true when the daemon can rewrap this file as
// it plays, which is what turns the container answers from a dead end
// into playback. It never rescues `nocodec` on the CODEC - nothing but a
// transcoder does that, and this build has none.
export function pvVerdict(m){
  if(!m||!(m.video||[]).length) return {kind:'nothing'};
  const v=(m.video||[]).find(x=>x.enabled!==false)||m.video[0];
  // ENABLED tracks only, and the filter is load-bearing: this list's
  // indices are what `a=` means. samples::select_mkv / select_mp4 both
  // drop disabled tracks and THEN index, so a file with a disabled
  // track selects the wrong one if this counts the raw list.
  const auds=(m.audio||[]).filter(x=>x.enabled!==false);
  const a=auds.find(x=>x.default)||auds[0]||null;
  const vc=pvVideoCodec(v), ac=pvAudioCodec(a);
  const mime=PV_MIME[m.container]||'';
  if(!pvDecodes(vc,false)) return {kind:'nocodec',codec:v.codec,v:v,a:a,alt:-1};
  const rx=pvRemuxable(m,v);
  const audioOk=!a||pvDecodes(ac,true);
  // The rescue for a soundtrack this browser cannot decode: an AC-3 or
  // DTS release very often carries an AAC or Opus track beside it, and
  // the remuxer can be told to carry that one instead. Only the remux
  // path can choose - the raw bytes carry every track and the element
  // takes the first it finds.
  const alt=audioOk?-1:auds.findIndex(x=>pvDecodes(pvAudioCodec(x),true));
  const altCodec=alt>=0?auds[alt].codec:'';
  const container=(mime&&!pvRefused(m.container)&&(pvAsk(mime+(vc?'; codecs="'+vc+'"':''))||pvAsk(mime)))
    ? 'yes' : (pvRefused(m.container)?'no':'try');
  if(container==='no') return {kind:'nocodec',container:m.container,v:v,a:a,refused:true,remux:rx,alt:alt,altCodec:altCodec};
  if(!audioOk) return {kind:'silent',codec:a.codec,v:v,a:a,soft:container==='try',remux:rx,alt:alt,altCodec:altCodec};
  return {kind:container==='yes'?'plays':'try',v:v,a:a,remux:rx,alt:-1};
}

// The audio track the remuxer should be told to carry for this job, as
// an index into the ENABLED audio tracks - or -1 to let it choose. Read
// from the probe rather than passed around, because the two paths that
// switch to the remuxer mid-playback (the stall watchdog and the error
// handler) reach that decision without a verdict in hand.
export function pvAltAudio(id){
  const m=(PROBE[id]||{}).j;
  if(!m||!m.media) return -1;
  const vd=pvVerdict(m.media);
  return (vd.alt===undefined?-1:vd.alt);
}

// The panel's playback line, plus whatever action is honest for it.
// Never a <video> the browser cannot fill: a file this browser will not
// open still opens in the user's own player, which is what the ▶ button
// and the .m3u handoff have always done.
export function pvBlock(id,j){
  if(previewMode==='off'||!j||!j.media) return '';
  const vd=pvVerdict(j.media);
  if(vd.kind==='nothing') return '';
  const name=j.file||'';
  const full=previewMode==='full';
  // The token is fetched here, as the button is drawn - see pvToken.
  const btn=(rx,ai)=>full
    ? (pvToken(id),`<button class="ghost mini" data-act="d_pvOpen_36" data-stop="1" data-args="${actArgs(id,name,rx?1:0,(ai===undefined?-1:ai))}">▶ ${esc(t('probe.testhere','Test it here'))}</button>`)
    : '';
  const play=btn(false);
  const off=`<div class="dim">${esc(t('probe.playeroff','The player is off for this daemon; turn it on in Settings. Your own player opens the file either way.'))}</div>`;
  if(vd.kind==='nocodec'){
    // §73 phase 3: the browser refuses the CONTAINER but decodes what is
    // inside it, which is the commonest case there is - so the honest
    // sentence is no longer "your own player will". The daemon rewraps
    // the same bytes as they play, and the file plays here.
    if(vd.refused&&vd.remux&&full)
      // A refused container whose default soundtrack this browser also
      // cannot decode would rewrap into silence. Say so, and point the
      // remuxer at the track that does decode.
      return `<div class="u-mt-6px"><span class="ok">${esc(vd.alt>=0
        ? t('probe.altaudio','This browser has no {c} sound, so the {c2} track plays instead.',
            {c:pvName(vd.a&&vd.a.codec),c2:pvName(vd.altCodec)})
        : t('probe.plays','This browser can play this file.'))}</span> ${btn(true,vd.alt)}</div>`;
    return `<div class="warn u-mt-6px">${esc(vd.refused
      ? t('probe.no.container','This browser will not open {c} files. Your own player will.',{c:(vd.container||'').toUpperCase()})
      // Bit depth belongs in the sentence when it is the reason: a
      // browser that plays H.264 all day still refuses High 10, and
      // "cannot decode H.264" would read as a lie to the user watching
      // another H.264 file play in the next row.
      : t('probe.no.codec','This browser cannot decode {c}, so check it in your own player.',
          {c:((vd.v&&vd.v.bit_depth>8)?vd.v.bit_depth+'-bit ':'')+pvName(vd.codec)}))}</div>`
      +((vd.refused&&vd.remux)?off:'');
  }
  if(vd.kind==='silent'){
    // Sound, where before there was only a picture: the file's other
    // track is one this browser decodes, and the remuxer carries that
    // one instead. Needs the remux path - the raw bytes carry every
    // track and the element takes the first.
    if(vd.alt>=0&&vd.remux&&full)
      return `<div class="u-mt-6px"><span class="ok">${esc(t('probe.altaudio',
        'This browser has no {c} sound, so the {c2} track plays instead.',
        {c:pvName(vd.codec),c2:pvName(vd.altCodec)}))}</span> ${btn(true,vd.alt)}</div>`;
    return `<div class="u-mt-6px"><span class="warn">${esc(t('probe.silent',
      'This browser has no {c} sound: the picture plays here, the audio does not.',{c:pvName(vd.codec)}))}</span>`
      +(full?' '+play:'')+`</div>`+(full?'':off);
  }
  const line=vd.kind==='plays'
    ? t('probe.plays','This browser can play this file.')
    : t('probe.maybe','This browser plays these codecs. Whether it opens a {c} file at all, only trying will tell.',{c:(j.media.container||'').toUpperCase()});
  return `<div class="u-mt-6px"><span class="ok">${esc(line)}</span>`+(full?' '+play:'')+`</div>`+(full?'':off);
}

// The player itself: a modal, deliberately NOT inside the row drawer.
// The queue drawer is rebuilt on every poll, and a <video> rebuilt
// every second is a <video> that restarts every second.
export let pvJob='';

// The per-job token, never the API key: this string ends up in a <video
// src>, which is the one place in the page a URL is visible to anything
// that can read the DOM. It starts and serves this job only.
//
// Fetched when the button is DRAWN rather than when it is clicked, and
// that is not an optimisation: a browser only autoplays inside the user
// gesture that asked for it, and an await between the click and the
// play() spends the gesture. With the token already in hand the whole
// of pvOpen runs inside the click.
export const pvTok={};

export function pvToken(id){
  if(pvTok[id]) return pvTok[id];
  return pvTok[id]=api('stream_token','&value='+encodeURIComponent(id))
    .then(j=>(j&&j.status)?j.token:null)
    .catch(()=>null);
}

// §73 phase 3 state. `pvRemux` picks which endpoint the element is
// pointed at: the raw bytes, or the same bytes rewrapped as they are
// read. `pvTokVal` is kept because the remux path has to build a fresh
// URL for every seek - a produced stream has no byte ranges to ask for.
export let pvRemux=false, pvTokVal='', pvStart=0, pvSeekBusy=false, pvRetry=0, pvWatch=0;

// Which audio track the remuxer carries, as an index into the ENABLED
// audio tracks (-1 lets it choose). It rides every URL the remux path
// builds, seeks included: a reopen that dropped it would swap the
// soundtrack halfway through.
export let pvAudio=-1;

// How long a native attempt gets to understand the container before it
// is treated as a refusal.
//
// Not every browser says no out loud. Some open the socket, read the
// bytes and simply never reach HAVE_METADATA - no error event, no
// message, a still frame forever - and until there was a remuxer there
// was nothing to do about it anyway. There is now, so the silence gets a
// deadline. Twelve seconds is long enough that a slow first article is
// not mistaken for a refusal, and a false positive costs only a rewrap
// of a file that would have played.
export const PV_STALL_MS=12000;

export function pvArmStall(){
  clearTimeout(pvWatch);
  if(pvRemux) return;
  const job=pvJob;
  pvWatch=setTimeout(()=>{
    const v=document.getElementById('pvvid');
    if(job!==pvJob||pvRemux||!v||v.error) return;
    if(v.readyState>=1) return;                  // it understood the container
    const m=(PROBE[pvJob]||{}).j, c=m&&m.media?m.media.container:'';
    if(!c||!m.media||!pvRemuxable(m.media,(m.media.video||[])[0]||{})) return;
    // Only NETWORK_LOADING earns a permanent note: bytes were arriving
    // and none of them became media. Anything else may just be a slow
    // download, and a wrong entry in the store follows the user around.
    if(v.networkState===2) pvNoteRefusal(c);
    pvRemux=true;
    // Now that the remuxer is choosing tracks, it can be told to skip a
    // soundtrack this browser cannot decode.
    pvAudio=pvAltAudio(pvJob);
    setHtml('pvnote', esc(t('probe.checking','reading the file…')));
    pvReopen(0);
  }, PV_STALL_MS);
}

export function pvSrc(startMs){
  const base=pvRemux?'/preview/media/':'/stream/';
  return base+encodeURIComponent(pvJob)+'?t='+encodeURIComponent(pvTokVal)
    +(pvRemux&&startMs?'&start_ms='+Math.max(0,Math.round(startMs)):'')
    +(pvRemux&&pvAudio>=0?'&a='+pvAudio:'');
}

export async function pvOpen(id,name,remux,audio){
  const v=document.getElementById('pvvid');
  if(!v) return;
  const tok=await pvToken(id);
  if(!tok){ delete pvTok[id]; toast(t('toast.pvfail','Could not open this file here.'),true); return; }
  pvJob=id; pvTokVal=tok; pvRemux=!!remux; pvStart=0; pvRetry=0;
  pvAudio=(audio===undefined?-1:audio);
  setHtml('pvtitle', esc(name||t('probe.head','Inside the file')));
  setHtml('pvnote','');
  v.src=pvSrc(0);
  document.getElementById('pvov').classList.add('on');
  v.load();
  const p=v.play(); if(p&&p.catch) p.catch(()=>{});
  pvArmStall();
}

// Point the element at the same file from a different moment. Only the
// remux path needs this: the raw one has byte ranges and the element
// seeks by itself.
export function pvReopen(startMs){
  const v=document.getElementById('pvvid');
  if(!v||!pvJob) return;
  pvStart=Math.max(0,Math.round(startMs||0));
  pvSeekBusy=true;
  v.src=pvSrc(pvStart);
  v.load();
  const p=v.play(); if(p&&p.catch) p.catch(()=>{});
  // The element fires `seeking` again while it settles on the new
  // source; without this latch that would reopen the source forever.
  setTimeout(()=>{ pvSeekBusy=false; }, 1200);
}

// A remuxed response is produced as it is read, so it carries no byte
// ranges and the element can only seek inside what it has already
// buffered. Anything past that is answered by asking the daemon to
// start muxing from there instead - which is a new request, and the
// reason the endpoint takes a start time at all.
export function pvSeeking(){
  const v=document.getElementById('pvvid');
  if(!pvRemux||!pvJob||!v||pvSeekBusy) return;
  const t0=v.currentTime;
  for(let i=0;i<v.buffered.length;i++)
    if(t0>=v.buffered.start(i)-0.25&&t0<=v.buffered.end(i)+0.25) return;
  pvReopen(t0*1000);
}

export function pvClose(){
  const v=document.getElementById('pvvid');
  document.getElementById('pvov').classList.remove('on');
  if(v){
    // Dropping the source is what closes the socket. A left-open
    // request holds a reader on the download, and the reader is what
    // steers which articles are fetched next.
    v.pause();
    v.removeAttribute('src');
    try{ v.load(); }catch(e){}
  }
  clearTimeout(pvWatch); pvWatch=0;
  pvJob=''; pvRemux=false; pvTokVal=''; pvRetry=0; pvSeekBusy=false; pvAudio=-1;
}

// The element found out what canPlayType would not say. Remember it, so
// the next verdict for this container is honest from the start - and,
// now that there is a remuxer, ACT on it: the same file rewrapped is
// exactly what this browser was refusing to open.
export function pvError(){
  const v=document.getElementById('pvvid');
  clearTimeout(pvWatch); pvWatch=0;
  const m=(PROBE[pvJob]||{}).j;
  const c=m&&m.media?m.media.container:'';
  const unsupported=v&&v.error&&v.error.code===4;   // MEDIA_ERR_SRC_NOT_SUPPORTED
  if(unsupported&&!pvRemux){
    if(c) pvNoteRefusal(c);
    // The codecs were already checked before the button was drawn, so a
    // refusal here is the container's. Rewrap and carry on: the viewer
    // sees a pause, not a dead end.
    if(c&&m&&m.media&&pvRemuxable(m.media,(m.media.video||[])[0]||{})){
      pvRemux=true;
      pvAudio=pvAltAudio(pvJob);
      setHtml('pvnote', esc(t('probe.checking','reading the file…')));
      pvReopen(v?v.currentTime*1000:0);
      return;
    }
  }
  if(pvRemux&&unsupported){ pvWhyRemuxFailed(); return; }
  setHtml('pvnote', esc(unsupported
    ? t('probe.err.open','This browser could not open the file. Use the button below to open it in your own player.')
    : t('probe.err.read','The file stopped arriving. It carries on downloading; try again in a moment.')));
}

// A remuxed response that the element rejected could be a file we cannot
// rewrap - or it could be a 425, which is the daemon saying "that part
// has not downloaded yet". The element cannot tell them apart (both
// arrive as "unsupported source"), so ask the endpoint the same question
// in a form that has a status code on it. The init segment is a few
// hundred bytes and needs only the container header, so this is cheap
// and it is exactly the readiness question.
export async function pvWhyRemuxFailed(){
  const job=pvJob;
  try{
    const r=await fetch(pvSrc(pvStart)+'&init_only=1');
    if(job!==pvJob) return;                       // closed while we asked
    if(r.status===425&&pvRetry<60){
      pvRetry++;
      setHtml('pvnote', esc(t('probe.pending','not enough of the file has arrived yet')));
      setTimeout(()=>{ if(job===pvJob) pvReopen(pvStart); }, 2000);
      return;
    }
    // 503 is the other "not yet": a finished payload in flight to its
    // final folder, which the daemon looked for in the folder the bytes
    // have left. Whole, and readable again when the move lands - so
    // wait on its Retry-After rather than calling the file unopenable.
    if(r.status===503&&pvRetry<60){
      pvRetry++;
      setHtml('pvnote', esc(t('probe.moving','the files are being moved to their final folder - this reads again when the move lands')));
      setTimeout(()=>{ if(job===pvJob) pvReopen(pvStart); }, 5000);
      return;
    }
  }catch(e){ if(job!==pvJob) return; }
  setHtml('pvnote', esc(t('probe.err.open','This browser could not open the file. Use the button below to open it in your own player.')));
}

// The handoff that has always existed, from inside the player: the
// .m3u the user's own player follows.
// §61d: fetched with the X-Api-Key header and handed over as a blob
// download, not a location.href with ?apikey= - the key must stay out
// of browser history, proxy access logs and Referer headers. The saved
// playlist opens in the default player exactly as the navigation did;
// the /stream link inside it carries its own per-job ?t= token.
export async function m3uHandoff(id){
  try{
    const r=await fetch('/m3u/'+encodeURIComponent(id), {headers: authHeaders(key, false)});
    if(!r.ok){ toast(tErr('failed'), true); return; }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(await r.blob());
    a.download='nzbfast.m3u';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }catch(e){ toast(tErr('could not reach nzbfast'), true); }
}

export function pvHandoff(){
  if(!pvJob) return;
  toast(t('toast.handoff','Handing playback to your player…'));
  m3uHandoff(pvJob);
}


// The live body of the drawer's "Disk space" row for a disk-full unpack
// failure: needed vs free right now, and a Retry that appears only once
// it fits. Free space comes from the queue poll (diskspace1), so the
// number - and the button - update on every tick while the drawer is
// open. The extracted payload is approximated by the set size, same
// arithmetic as the daemon's fail_message clause.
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
      `<button class="mini" data-act="d_retryJob_27" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.retry','retry'))}</button>`;
  // TODO 101: the other way out of a disk that will not fit. Offered
  // only in low_disk mode, which is the mode that asks per download -
  // off never eats and always needs no answer. The copy has to be blunt
  // about the trade: the archive parts are gone for good, and a failure
  // halfway means fetching the download again.
  const eat=eatVolMode==='low_disk'
    ? ` · <button class="mini" title="${escA(t('hist.space.eat.title','Unpack without freeing anything first: each archive part is deleted the moment the unpacker has finished reading it. The parts are not recoverable, and if the unpack stops halfway the download is fetched again.'))}" `+
      `data-act="d_eatUnpack_37" data-stop="1" data-args="${actArgs(s.nzo_id)}">${esc(t('hist.space.eat','extract in place'))}</button>`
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
    +` <button class="ghost mini" data-act="d_changeCat_38" data-stop="1" data-args="${actArgs(s.nzo_id)}">${esc(t('hist.cat.change','change…'))}</button>`]);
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
      +` <button class="mini" data-act="d_retryJob_27" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.act.retrynow','Retry now'))}</button>`]);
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
      +`<button class="ghost mini" data-act="d_copyFailDetail_39" data-stop="1">${esc(t('hist.detail.copy','copy'))}</button>`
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
      +` <button class="mini" data-act="d_unlockJob_23" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')} ${esc(t('hist.unlock','unlock'))}</button>`]);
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
    +` <button class="ghost mini" title="${escA(t('hist.showfolder.title',"Open this download's folder on the machine running nzbfast"))}" data-act="d_openItem_26" data-stop="1" data-args="${actArgs(s.nzo_id)}">📂 ${esc(t('menu.showfolder','Show in folder'))}</button>`
    +`<div class="u-mt-6px"><button class="ghost mini danger" title="${escA(t('hist.delfiles.title','Remove this entry AND delete the downloaded files from disk. Asks first.'))}" data-snd="remove" data-act="d_delHistFiles_40" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button></div>`]);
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
      +`<div class="u-mt-6px"><button class="ghost mini" data-act="d_retryMove_41" data-stop="1" data-args="${actArgs(s.nzo_id)}">↻ ${esc(t('hist.movefail.retry','Try the move now'))}</button></div>`]);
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
    `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" data-act="d_dlNzb_42" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('dl')} ${t('drawer.getnzb','Download .nzb')}</button>`]);
  // The report, beside the .nzb - the two "take this away with you"
  // actions of the drawer, and the only two that produce something to
  // paste or attach. It is still in the ⋯ menu; this is the copy that
  // makes anyone reach for it, and the drawer is where a user who is
  // trying to work out what went wrong already is.
  rows.push([t('rep.title','Download report'),
    `<button class="ghost mini" data-s="margin-inline-start:0" data-act="d_jobReport_43" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('report')} ${esc(t('menu.report','Create report'))}</button>`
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
    +`<div class="u-mt-6px"><button class="ghost mini" title="${escA(t('hist.play.title','Open the largest video file in the default player on the machine running nzbfast'))}" data-act="d_openItem_32" data-stop="1" data-args="${actArgs(s.nzo_id)}">▶ ${esc(t('menu.play2','Play'))}</button></div>`]);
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
  mountMarkup(d, `<td colspan="4"><dl class="histdet">${
    rows.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></td>`);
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


export function lane(cls,label,done,total,note){
  const pct=total?Math.min(100,done*100/total):0;
  return `<div class="lane ${cls}"><div class="top"><span class="lbl">${label}</span>
    <span class="note">${note}</span></div><div class="bar"><i data-s="width:${pct}%"></i></div></div>`;
}


// The per-stage detail of the active download: download, verify and
// unpack, each labelled with its exact figure. The queue row carries all
// three in one bar; this is that bar's detail, and it opens as a row
// directly under the download whose bar was clicked (renderQueue draws
// it), not as a card somewhere else on the page. It never opens by
// itself - on every tick it would only repeat the row - and a finished
// download closes it, so the next job does not start with it open.
export let pipeCardOn=false;

export function togglePipeCard(){
  pipeCardOn=!pipeCardOn;
  renderQueue();
  const r=pipeCardOn&&document.querySelector('#queue tbody tr.qpipe');
  if(r) r.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
}

export function pipeDetailHtml(s){
  if(!s||!s.active) return '';
  let L=lane('',t('lane.download','downloading'),s.downloaded,s.total,`${gb(s.downloaded)} / ${gb(s.total)} ${unit('GB')}`);
  if(s.verify && s.verify.blocks_total>0)
    L+=lane('verify',t('lane.verify','verifying'),s.verify.blocks_done,s.verify.blocks_total,
      `${s.verify.blocks_done}/${s.verify.blocks_total} ${t('lane.blk','blk')}${s.verify.blocks_bad?` · <span class="bad">${esc(t('lane.bad','{n} bad',{n:s.verify.blocks_bad}))}</span>`:''}`);
  const ew=(s.files||[]).reduce((a,f)=>a+(f.written||0),0), es=(s.files||[]).reduce((a,f)=>a+(f.size||0),0);
  if(es>0) L+=lane('extract',t('lane.extract','unpacking'),ew,es,`${gb(ew)} / ${gb(es)} ${unit('GB')}`);
  return `<div class="qpipe-h">${esc(t('pipe.title','In progress'))} <span class="dim">${esc(t('pipe.sub','· Running together'))}</span></div><div class="lanes">${L}</div>`;
}

export function pipeline(s,mbps,queued,done,failed){
  // Derive per-provider rates from byte deltas since the last poll.
  const now=performance.now()/1000, dt=lastT?now-lastT:0; _set_lastT(now);
  let health=null;
  if(s.verify && s.verify.blocks_total>0)
    health=100*(s.verify.blocks_total-s.verify.blocks_bad)/s.verify.blocks_total;

  // Session tiles: non-redundant figures only (Queue/History counts sit in
  // the cards right underneath, and Disk free lives here once).
  const totalBytes=(s.servers||[]).reduce((a,x)=>a+(x.bytes||0),0);
  _set_lastSessionBytes(totalBytes);
  _set_lastDiskHost(s.host||null);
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
  _set_resLive(!!s.host);
  // The card itself stays: it carries the benchmark too, which has
  // nothing to do with whether this tick reported the host.
  const rb=document.getElementById('resBody');
  if(s.host){
    if(rb) rb.style.display='';
    const H=s.host; _set_resInfo(H);
    push(resHist.cpu, H.cpu_pct||0);
    push(resHist.ram, H.rss_bytes||0);
    // Disk write rate from the cumulative process-write counter (resets
    // on daemon restart - clamp the negative delta to 0).
    const dwNow=H.disk_write_bytes||0;
    push(resHist.dw, (dt>0&&lastDiskW!=null&&dwNow>=lastDiskW)?(dwNow-lastDiskW)/1e6/dt:0);
    _set_lastDiskW(dwNow);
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
  _set_poolEvents((s.events||[]).filter(e=>e && e.at_ms));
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
  _set_provLive(anyLive);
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
    if(!provOrder.length) _set_provOrder(keys.slice());
    keys.forEach(k=>{ if(!provOrder.includes(k)) provOrder.push(k); });
    const sortSecs=provSortSecs();
    let firstRects=null;
    if(sortSecs>0 && now-lastProvSort>=sortSecs){
      _set_lastProvSort(now);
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
        _set_provOrder(sorted);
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
    <a href="#settings/servers" data-act="d_landOnServer_44" data-args="${actArgs(sv.host)}">${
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
        <span class="host" title="${escA(sv.host)}"><span class="sw" aria-hidden="true" data-s="background:${col}"></span>${esc(provName(sv.host))}</span>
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
        <span class="host"><span class="sw" aria-hidden="true" data-s="background:${provColor(h,i)}"></span>${esc(h)}</span><span></span><span></span>${provUsageCell(h)}</div>`).join(''));
    }
    updateSysSummary(s.host, servers, srefs, 0);
  }
}
export function init_queue_history(){}

