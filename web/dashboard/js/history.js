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
function histFailed(s){ return s.status!=='Completed'&&s.status!=='Moving'; }
const HIST_BUCKETS=[
  ['all',    ()=>true],
  ['done',   s=>!histFailed(s)],
  ['failed', s=>histFailed(s)],
  ['locked', s=>!!s.password_required],
];
let lastHistSlots=[];
function histFilter(){
  const v=localStorage.histFilter;
  return HIST_BUCKETS.some(([k])=>k===v) ? v : 'all';
}
function setHistFilter(v){
  localStorage.histFilter=v;
  // §129 1a: the buckets filter at the STORE now - refetch the window.
  dashHRev=0; renderHistory(); tick();
}
// The history search box (new with server-side paging): a debounced
// substring query the daemon applies at the store, so it reaches rows
// far past whatever page is showing.
let histSearchT=0;
function setHistSearch(v){
  clearTimeout(histSearchT);
  histSearchT=setTimeout(()=>{
    const q=(v||'').trim();
    if(q===histSearch) return;
    histSearch=q; dashHRev=0; tick();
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
const SHAPE_EN={
  'rar5':'RAR5','rar4':'RAR4','7z':'7z','zip':'zip',
  'store':'stored','compressed':'compressed','mixed':'mixed',
  'encrypted':'encrypted',
  'one-pass':'one-pass','unlock-at-end':'unlocked at the end',
  'on-disk':'unpacked after download','mixed-pass':'partly on disk',
  'inner-7z':'7z inside','inner-rar':'RAR inside'};
function shapeBadge(tag){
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
function healthLabel(b){
  return b==='green' ? t('queue.health.green','Looks complete')
       : b==='amber' ? t('queue.health.amber','May still be propagating')
       : b==='red'   ? t('queue.health.red','May be incomplete')
       : '';
}
function healthTip(h){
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
const HRANK={green:0,amber:1,red:2};
function healthWorse(h){
  const r=h&&h.recovery;
  return (r&&r.bucket&&(HRANK[r.bucket]||0)>(HRANK[h.bucket]||0)) ? r : null;
}
function recLabel(b){
  return b==='amber' ? t('queue.health.rec.amber','Repair data may be missing')
       : b==='red'   ? t('queue.health.rec.red','Repair data missing')
       : '';
}
function recTip(r){
  return t('queue.health.rec.title','The post\'s repair data was checked too - sampled articles {sampled}, present on at least one server {present}, servers that answered {answered}. A post can be almost complete and still not be repairable when this is the half that is missing. Advisory like the rest: the download runs either way.',
    {sampled:r.sampled, present:r.present, answered:r.answered});
}
// The same verdict opened out in the queue drawer: the sentence, the
// per-server split (which is the part that separates "nobody has this"
// from "the cheap block account does not"), and the standing reminder
// that none of it can stop the download.
function healthDetail(h, id){
  if(!h||!h.bucket) return '';
  const cls = h.bucket==='green' ? 'ok' : h.bucket==='red' ? 'bad' : 'warn';
  const per=(h.per_server||[]).map(x=>
    `<span>${esc(String(x.host).replace(/^(news|reader)\./,''))} <b>${x.have}</b>/${h.sampled}</span>`).join('');
  const w=healthWorse(h);
  const auto=h.bucket!=='green'||!!w;
  const open=id?(auto?!JF_FOLD.health.has(id):JF_FOLD.health.has(id)):auto;
  const summary=t('drawer.health.sum','{present}/{sampled} sampled · {days}d old',{present:h.present,sampled:h.sampled,days:h.age_days})
    +(h.answered>1?` · ${t('drawer.health.servers','{n} servers',{n:h.answered})}`:'');
  const tog=id?`<button class="ghost mini" style="margin:0;display:inline-flex;align-items:center;gap:4px" onclick="event.stopPropagation();jfFold('health',${jsArg(id)})">${svgIc('chevron-right','dchev'+(open?' open':''))} ${esc(t('hist.detail','Details'))}</button>`:'';
  return `<div class="dhealth">`+
    `<div class="dhealth-row">`+
      `<span class="dhealth-status ${cls}">${svgIc(h.bucket==='green'?'check-circle':'alert-circle')} ${esc(t('drawer.health','Pre-flight'))}: ${esc(healthLabel(h.bucket))}</span>`+
      `<span class="dim">${esc(summary)}</span>`+
      tog+
    `</div>`+
    (w?`<div class="${w.bucket==='red'?'bad':'warn'}" style="margin-top:4px">${esc(recLabel(w.bucket))} (${w.present}/${w.sampled} sampled)</div>`:'')+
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
function altReason(o){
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
const ALTHUNT={};
// Nothing here starts, stops or fails anything by itself. With a spare
// held the button switches to it; with none held the button SEARCHES,
// and even then nothing is fetched or queued until a second click picks
// one of the answers.
function altOfferBlock(s){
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
  return head+sp.map(a=>`<div class="u-mt-6px"><button class="ghost mini" onclick="altSwitch(${jsArg(s.nzo_id)},${jsArg(a.nzo_id)})">${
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
function altHuntBlock(s,o,done){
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
  h+=`<div class="u-mt-6px"><button class="ghost mini" ${st.busy?'disabled':''} onclick="altHunt(${jsArg(s.nzo_id)})">${
    st.busy?t('drawer.alt.searching','Looking...'):t('drawer.alt.search','Look for another copy')}</button></div>`;
  if(st.err) return h+`<div class="dim u-mt-4px">${esc(st.err)}</div>`;
  if(!st.rows) return h;
  if(!st.rows.length) return h+`<div class="dim u-mt-4px">${
    t('drawer.alt.nores','Your indexers offered no other copy of this release.')}</div>`;
  return h+st.rows.map(c=>`<div class="u-mt-6px"><button class="ghost mini" onclick="altPick(${jsArg(s.nzo_id)},${jsArg(c.key)})">${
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
function histAltBlock(s){
  const o=s&&s.alt_offer;
  if(!o) return '';
  const sp=o.spares||[];
  if(!sp.length) return altHuntBlock(s,o,true);
  return sp.map(a=>`<div style="margin-top:2px"><button class="ghost mini" onclick="altSwitch(${jsArg(s.nzo_id)},${jsArg(a.nzo_id)})">${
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
function altRedraw(id){
  renderQueue();
  const el=document.getElementById('histalt-'+id);
  if(el) setHtml(el, histAltBlock(histFull[id])||altSwitchBlock(histFull[id]));
}
// The search. Costs one query across your indexers and no grab: nothing
// is fetched, queued or downloaded until altPick below.
async function altHunt(id){
  ALTHUNT[id]={busy:true};
  altRedraw(id);
  const j=await api('alt_hunt',`&value=${encodeURIComponent(id)}`);
  ALTHUNT[id]=j.status?{rows:j.candidates||[]}:{err:tErr(j.error)||j.error||''};
  altRedraw(id);
}
// The pick. This one spends: one .nzb fetch against the indexer's daily
// grab budget, then the same switch the held-spare button takes.
async function altPick(id,key){
  ALTHUNT[id]={busy:true};
  altRedraw(id);
  const j=await api('alt_hunt_pick',`&value=${encodeURIComponent(id)}&alt=${encodeURIComponent(key)}`);
  if(j.status){ delete ALTHUNT[id]; toast(t('toast.altswitched','Switched to the alternate copy.')); }
  else { ALTHUNT[id]={err:tErr(j.error)||j.error||''}; toast(tErr(j.error)||t('toast.altfail','That switch is no longer possible.'), true); }
  await altReread(id);
  tick();
}
async function altSwitch(id,alt){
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
async function altReread(id){
  if(!document.getElementById('histalt-'+id)) return;
  delete histFull[id];
  await histFullRow(id);
  altRedraw(id);
}
// §282 item 14: what this row replaced, why, and what replaced it. Shown
// on BOTH rows of a switch, because either one can be the one the user
// opens - and the reader this exists for is the one looking at a file
// whose release name they never clicked.
function altSwitchBlock(s){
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
function dupHeld(s){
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
function isForced(s){ return !!s && s.priority==='Force'; }
// The display names of the jobs a queue pause is NOT stopping, for the
// pill's tooltip. `ids` is the daemon's `pause_exempt`, `slots` the queue
// rows on this page; an id whose row is past the window still counts, in
// `more`, because the list is a statement about the daemon and not about
// the page. Names are clipped so a release name cannot make a tooltip a
// paragraph. Pure: the caller words it.
function exemptNames(slots, ids, max, clip){
  const list=Array.isArray(ids)?ids:[], rows=Array.isArray(slots)?slots:[];
  const names=[]; let more=0;
  for(const id of list){
    const s=rows.find(x=>x&&x.nzo_id===id);
    const n=s?String(s.filename||s.name||''):'';
    if(!n||names.length>=max){ more++; continue; }
    names.push(n.length>clip?n.slice(0,clip-1)+'…':n);
  }
  return {names,more};
}
// The tooltip the pill wears while a pause is standing aside for a forced
// job: WHICH job, why, and how to stop it.
function forcePillTitle(q){
  const ex=exemptNames(q&&q.slots,q&&q.pause_exempt,2,48);
  if(!ex.names.length) return t('status.paused.force.title','Force priority runs even while the queue is paused, so a forced download keeps going. Pause that download itself to stop it.');
  const list=ex.names.join(', ')+(ex.more?' '+t('status.paused.force.more','and {n} more',{n:ex.more}):'');
  return t('status.paused.force.named','Still downloading because it is forced: {names}. Force priority runs even while the queue is paused. Stop forcing it from its row to make the pause apply.',{names:list});
}
// One place, one literal: the badge, the row button and the drawer all say
// this sentence, and the i18n extractor reads the default off the call.
function forcedTip(){
  return t('queue.forced.title','Force priority: this download runs even while the queue is paused. Stop forcing it to make a pause apply to it - it stays in the queue at Normal priority.');
}
function forceChip(s){
  if(!isForced(s)) return '';
  return ` <button type="button" class="qbadge force" title="${escA(forcedTip())}" onclick="event.stopPropagation();unforceJobs([${jsArg(s.nzo_id)}])">${svgIc('force')} ${esc(t('queue.forced','forced'))}</button>`;
}
// The row's one-click control: replaces the force button on a forced queued
// row (which has nothing left to do there) and rides beside stop on the
// downloading one.
function unforceBtn(s){
  return `<button class="ghost mini" title="${escA(forcedTip())}" aria-label="${escA(t('queue.unforce','stop forcing'))}" data-snd="down" onclick="event.stopPropagation();unforceJobs([${jsArg(s.nzo_id)}])">${svgIc('unforce')}</button>`;
}
// The drawer's version: the sentence, and the words on the buttons - plus
// the way back to the hold for a copy that was a held duplicate.
function forceBlock(s){
  if(!isForced(s)) return '';
  // Raw: jsArg does the escaping. An escA here first was a second layer the
  // browser never undoes, so the handler got `&amp;` for `&`.
  const id=s.nzo_id;
  const dn='<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-arrow-down"/></svg>';
  return `<div class="dforce" title="${escA(forcedTip())}">`
    +`<b>${esc(t('queue.forced.label','Force priority'))}</b>`
    +`<span class="dim">${esc(t('queue.forced.short','Runs even while queue is paused'))}</span>`
    +`<button class="ghost mini" onclick="event.stopPropagation();unforceJobs([${jsArg(id)}])">${dn} ${esc(t('queue.unforce','stop forcing'))}</button>`
    +(s.held_for?`<button class="ghost mini" title="${escA(t('queue.rehold.title','Put this copy back on hold as a duplicate, the way it was before you pressed download anyway. It stays in the queue, stopped.'))}" onclick="event.stopPropagation();reholdJob(${jsArg(id)})">${esc(t('queue.rehold','put back on hold'))}</button>`:'')
    +`</div>`;
}
// Back to Normal - the job stays in the queue, and is neither restarted
// nor deleted. Under a queue pause the daemon winds a running job down
// (it resumes from the journal), so the toast is the same sentence either
// way. `ids` so the pause toast can take the whole exempt list at once.
async function unforceJobs(ids){
  if(!ids||!ids.length) return;
  const j=await apiPost('queue',{name:'priority', value:ids.join(','), value2:'0'});
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.unforced','No longer forced: back to Normal priority. It stays in the queue, and a pause now applies to it.'));
  tick();
}
// A released duplicate back to the hold it came from (Duplicate priority
// on a row that was held for another is the hold again, daemon-side).
async function reholdJob(id){
  const j=await api('queue',`&name=priority&value=${encodeURIComponent(id)}&value2=-3`);
  if(!reportRefusal(j)){ tick(); return; }
  toast(t('toast.reheld','Back on hold. It stays in the queue.'));
  tick();
}
function insChip(s){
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
function insBlock(s){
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
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.off.title','Stop fetching this in the background. Anything already on disk stays, and the download picks up from it whenever you start it.'))}" onclick="insureJob(this,${jsArg(s.nzo_id)},0)">${t('drawer.ins.off','Stop saving this one')}</button>`
    : cap&&waiting
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.on.title','Fetch this download\'s files in the background now, while the post is still whole, and unpack them only when you start it.'))}" onclick="insureJob(this,${jsArg(s.nzo_id)},1)">${t('drawer.ins.on','Save this one early')}</button>`
    : '';
  const off = on&&!cap
    ? `<br><span class="warn">${t('drawer.ins.capoff','Saving downloads early is switched off: this one is marked for it but nothing will be fetched until a disk budget is set in Settings, under Downloading.')}</span>`
    : '';
  // With the ON button gated on `waiting`, an ordinary unpaused row on
  // a queue with a budget set now has nothing to say - no empty strip.
  if(!line&&!note&&!off&&!btn) return '';
  return `<div class="dim" style="font-size:var(--fs-sm);margin-top:7px;padding-top:7px;border-top:1px dashed var(--line)">${line}${note}${off}${line||off?'<br>':''}${btn}</div>`;
}
async function insureJob(btn,id,on){
  await busy(btn, on?t('busy.saving','Saving…'):t('busy.stopping','Stopping…'), async()=>{
    mustOk(await api('queue',`&name=insure&value=${encodeURIComponent(id)}&value2=${on}`));
    toast(on?t('toast.ins.on','This one will be saved in the background.')
            :t('toast.ins.off','No longer saving this one early.'));
    tick();
  });
}
function healthBadge(h){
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
function mediaLabel(m){
  const head=[m.res,m.vcodec,m.hdr].filter(Boolean).join(' ');
  return [head,m.audio].filter(Boolean).join(' · ');
}
// One sentence per contradiction, in the reader's language, with the two
// technical tokens dropped in.
function mediaWhy(m){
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
function storageEvidence(sp){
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
function storagePauseBlock(s){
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
function mediaWarnBlock(m){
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
function codecTint(v){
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
function shapeTint(toks){
  if(toks.includes('encrypted')) return ' t-hi';
  if(toks.includes('store')||toks.includes('one-pass')) return ' t-mid';
  return '';
}
function mediaBadge(m){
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
const IDENT_SRC={srrdb:'srrdb', xrel:'xREL', 'par-hash':'PAR2', 'mkv-title':'MKV'};
function identSource(src){ return IDENT_SRC[src]||''; }

// The canonical name beside the posted one, in the history row itself.
// This is the whole payoff for an obfuscated post: the row reads
// "8a7f2c1b… · Example.Movie.2019.1080p-GRP" instead of a hash alone.
// No label - a second name after a separator needs no explaining, and
// the drawer says where it came from.
function identName(s){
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
function ruleBadge(s){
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
const CAT_HUES={tv:210,movies:285,music:150,books:35};
function catBadge(c){
  if(!c||c==='*') return '';
  const k=String(c).toLowerCase();
  let hue=CAT_HUES[k];
  if(hue==null){ let h=0; for(let i=0;i<k.length;i++) h=(h*31+k.charCodeAt(i))>>>0; hue=h%360; }
  return ` <span class="qbadge cat" style="--catc:oklch(62% 0.13 ${hue})" title="${escA(t('row.cat.title',"This download's category. Finished downloads are filed in its folder."))}">${esc(c)}</span>`;
}
// When the job finished, kept short in the row - time alone for today,
// day+month this year, day+month+year beyond - with the full stamp on
// hover; the drawer spells it out. `completed` is unix seconds and 0
// means the daemon does not know (a spool entry from before the field
// existed), which must show as nothing, never as 1970.
function histWhen(s, full){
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
function renderDivNudge(){
  const el=document.getElementById('divNudge'); if(!el) return;
  const f=histFilter();
  if(f!=='all'&&f!=='failed') return;
  const failed=(lastHistSlots||[]).filter(s=>histFailed(s)&&s.fail_kind).slice(0,10);
  const upto=+localStorage.divNudgeUpto||0;
  const miss=failed.filter(s=>s.fail_kind==='missing'&&(s.completed||0)>upto);
  const show=miss.length>=3;
  el.style.display=show?'':'none';
  if(!show){ el.innerHTML=''; return; }
  setHtml(el,`💡 ${
    t('hist.divnudge','{n} of your last {m} failed downloads were missing articles on every server you have. Servers on the same backbone miss the same articles: the server diversity check shows whether yours overlap, and a server on a different backbone fills the gap.',{n:miss.length,m:failed.length})
    } <a href="#" onclick="return goSetting('diversity')">${t('hist.divnudge.check','Check server diversity')}</a> · <a href="#" onclick="return dismissDivNudge()">${t('hist.divnudge.dismiss','dismiss')}</a>`);
}
function dismissDivNudge(){
  const miss=(lastHistSlots||[]).filter(s=>histFailed(s)&&s.fail_kind==='missing');
  localStorage.divNudgeUpto=String(Math.max(+localStorage.divNudgeUpto||0,
    Math.floor(Date.now()/1000), ...miss.map(s=>s.completed||0)));
  document.getElementById('divNudge').style.display='none';
  return false;
}
function renderHistory(slots){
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
  // Never while the search box has focus: rewriting the bar recreates
  // the input and takes the caret with it (same guard the queue uses
  // for its focused controls).
  const hsFocused=document.activeElement&&document.activeElement.id==='histSearch';
  if(!hsFocused)
  setHtml('histFilter', HIST_BUCKETS.filter(([k])=>k==='all'||k===cur||count(k)>0)
    .map(([k])=>`<button class="ghost${k===cur?' on':''}" aria-pressed="${k===cur}"`
      +` onclick="setHistFilter(${jsArg(k)})">${labels[k]} <span class="dim">${count(k)}</span></button>`).join('')
    +`<input id="histSearch" class="mini" type="search" value="${escA(histSearch)}"`
    +` placeholder="${escA(t('hist.search','search history…'))}"`
    +` aria-label="${escA(t('hist.search','search history…'))}"`
    +` oninput="setHistSearch(this.value)" style="margin-inline-start:auto;max-width:180px">`);
  // The header's one-click clears appear only when they have work to do -
  // and each counts what its own sweep will take, which is NOT its
  // chip's count: the Completed and Failed chips both include the
  // password-locked rows, and those stay either way (see clearHistDone
  // and clearHistFailed).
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
      const ctl=(s.password_required?`<button class="ghost mini" title="${escA(t('hist.unlock.title','Archive is password-protected: enter the password to unpack the verified volumes'))}" onclick="event.stopPropagation();unlockJob(${jsArg(s.nzo_id)})">${svgIc('key')} ${t('hist.unlock','unlock')}</button>`:'')+
        ((leadSearch||rotted)?`<button class="ghost mini" title="${escA(t('hist.find.title','Search the wall and your indexers for another release of this title'))}" onclick="event.stopPropagation();findAnother(${jsArg(s.nzo_id)})">${svgIc('search')} ${t('hist.find','find another')}</button>`:'')+
        // U8: when the daemon's one useful move is a settings row or
        // the output folder, put that control ON the row - the same
        // verbs the drawer's histFixBtn offers, so the row and drawer
        // stay one action system. The dimmed Retry beside it keeps its
        // "fix the cause first" title; now the fix is one click left.
        ((act==='servers'||act==='retention')?`<button class="ghost mini" title="${escA(t('hist.act.servers.title','Open the server list - this failure was decided by your own server setup'))}" onclick="event.stopPropagation();goSetting('servers')">${svgIc('settings')} ${t('hist.act.servers','Server settings')}</button>`:'')+
        (act==='path'?`<button class="ghost mini" title="${escA(t('hist.act.folder.title','Open this job’s output folder, where the evidence is'))}" onclick="event.stopPropagation();openItem(${jsArg(s.nzo_id)},'folder')">${svgIc('folder')} ${t('hist.act.folder','Show the folder')}</button>`:'')+
        (retryable?`<button class="ghost mini${retryDim?' dimbtn':''}" title="${escA(retryTip)}" onclick="event.stopPropagation();retryJob(${jsArg(s.nzo_id)})">${svgIc('retry')} ${t('hist.retry','retry')}</button>`:'')+
        `<button class="ghost mini" title="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" aria-label="${escA(t('hist.del.title','Remove this entry from history. The download itself stays in its own folder.'))}" data-snd="remove" onclick="event.stopPropagation();delHist(${jsArg(s.nzo_id)})">${svgIc('close')}</button>`+
        // The same menu the right-click opens - as a visible button,
        // because touch has no right-click and four of these actions
        // (play, show in folder, change category, delete files) had no
        // other route at all.
        `<button class="ghost mini" aria-haspopup="menu" title="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" aria-label="${escA(t('hist.more.title','More: play, show in folder, change category, create report, remove with files'))}" onclick="event.stopPropagation();histMenu(event,${jsArg(s.nzo_id)},${retryable})">⋯</button>`;
      if(actSamples[actSig]===undefined) actSamples[actSig]=ctl;
      // The sub-line under the size: when it finished, then how long it
      // took and how fast. The when carries its full stamp on hover -
      // the row has no room for a spelled-out date.
      const sub=[];
      const when=histWhen(s);
      // §186 The cell is a fixed width now, so this line wraps rather
      // than widening the row: each fact is nowrap, the break goes
      // between them. The sentences below are left to wrap normally.
      // Each fact carries a glyph, so "10:45 · 11m 10s · 36 MB/s" stops
      // being three bare figures to decode: the clock is when it
      // finished, the arrow is the download leg (how long, how fast).
      if(when) sub.push(`<span class="nowrap hfact" title="${escA(histWhen(s,true))}">${svgIc('clock')}${esc(when)}</span>`);
      if(s.elapsed_secs>0.5&&s.downloaded_bytes>0)
        sub.push(`<span class="nowrap hfact">${svgIc('dl')}${esc(`${fmtEta(s.elapsed_secs)} · ${fmtRate(s.downloaded_bytes/1e6/s.elapsed_secs)}`)}</span>`);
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
      const st=sub.length?`<span class="dim histsub">${sub.join(' · ')}</span>`:'';
      // Completed, but something in it is still packed (no unpacker for
      // the format). Not a failure - every byte arrived - but the folder
      // does not hold what the user expects, so it is neither green nor
      // red: an amber dot, and the drawer says which file.
      const stillPacked=!failed&&s.unpack_blocked_by;
      // A password-locked download is NOT a green success: every byte
      // arrived, but the folder does not hold what the user expects
      // until the 🔑 is used - same amber as still-packed, and the name
      // row says why so sound-off users are not left with a green
      // "Completed" they cannot open.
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
      const cls=failed?'fail':((stillPacked||needsPw||split||moveFail)?'warnrow':'done');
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
      return `<tr class="item ${cls}${hSel.has(s.nzo_id)?' is-sel':''}" data-id="${escA(s.nzo_id)}" onclick="toggleHistRow(this)" tabindex="0"
        onkeydown="if((event.key==='Enter'||event.key===' ')&&event.target===this){event.preventDefault();toggleHistRow(this);}"
        ondblclick="openItem(${jsArg(s.nzo_id)},'file')" oncontextmenu="return histMenu(event,${jsArg(s.nzo_id)},${retryable})">
        <td class="selcol"><span class="sdot" role="img" title="${escA(dotLabel)}" aria-label="${escA(dotLabel)}"></span>${selCheckHtml('h',s.nzo_id,s.name)}</td>
        <td class="hname"><span class="nm"><span class="caret">▶</span><span class="nmtxt" data-full="${escA(s.name)}">${esc(s.name)}${identName(s)}${mediaBadge(s.media)}${shapeBadge(s.archive_shape)}${catBadge(s.category)}${originGlyph(s.origin)}${needsPw?` <span class="warn">· ${t('hist.needpw','needs a password')}</span>`:''}${split?` <span class="warn">· ${t('hist.split','part of it did not move')}</span>`:''}${moveFail?` <span class="warn">· ${t('hist.movefail','not moved to its destination')}</span>`:''}${movingNow?` <span class="dim">· ${t('hist.moving','moving to its destination…')}</span>`:''}</span></span></td>
        <td class="hsize numcol nowrap">${s.bytes!=null?fmtSize(s.bytes):esc(s.size||'')}</td>
        <td class="hmeta">${st}</td>
        <td class="hacts u-ta-end">${ctl}</td></tr>`;
    }).join('')
      ||`<tr><td colspan="5" class="dim">${(count('all')||histSearch||cur!=='all')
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
    ? `<button class="ghost mini" onclick="histShowMore()">${esc(
        histExpanded()
          ? t('hist.morepage','show {n} more of {total}',{n:Math.min(200,more),total})
          : t('hist.more','show all {n}',{n:total}))}</button>`
    : (histExpanded()&&total>histRows()
        ? `<button class="ghost mini" onclick="setHistExpanded(false)">${esc(t('hist.less','show fewer'))}</button>`:''));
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
const HACT_W={};                                  // font+locale+set -> px
let histActNeed=0;                                // last measured widest
function fitHistActs(samples){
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
  if(colPrefs('hist').w[actsCi]!=null){ tb.style.removeProperty('--hactw'); return; }
  const cs=getComputedStyle(cell);
  const key=LOCALE+'|'+cs.font+'|';
  let p=document.getElementById('hactprobe');
  if(!p){
    p=document.createElement('div');
    p.id='hactprobe'; p.setAttribute('aria-hidden','true');
    document.body.appendChild(p);
  }
  p.style.cssText='position:absolute;left:-9999px;top:0;white-space:nowrap;'
    +'visibility:hidden;pointer-events:none;font:'+cs.font;
  let need=0;
  for(const sig in samples){
    if(HACT_W[key+sig]==null){
      p.innerHTML=samples[sig];
      HACT_W[key+sig]=p.getBoundingClientRect().width;
    }
    need=Math.max(need, HACT_W[key+sig]);
  }
  // A tick that skipped the re-render (a focused checkbox) brings no
  // samples with it - keep the width the rows on screen were measured
  // for, and still redo the cap below, which is what a resize moves.
  if(!need) need=histActNeed;
  if(!need){ tb.style.removeProperty('--hactw'); return; }
  histActNeed=need;
  const NAME_FLOOR=72;                            // caret, dot, a few characters
  let lead=0;
  for(const th of tb.tHead.rows[0].cells)
    if(th.classList.contains('selcol')) lead+=th.getBoundingClientRect().width;
  const sizeTh=tb.querySelector('thead th.hsize');
  const metaTh=tb.querySelector('thead th.hmeta');
  const room=tb.clientWidth-lead-(sizeTh?sizeTh.getBoundingClientRect().width:0)-(metaTh?metaTh.getBoundingClientRect().width:0)-NAME_FLOOR;
  const want=Math.ceil(need+parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight));
  // Take the width only where taking it BUYS the single line. Where it
  // does not - a dense 360px column with a failed row in it - the strip
  // is going to wrap whichever number goes here, and then the name may
  // as well keep the room: the stylesheet's own value stands and this
  // hands nothing over for nothing. (It is also how the column gets
  // SMALLER than the stylesheet: a history of finished rows carries two
  // buttons, wants 77px, and gives the name the other 73.)
  if(want<=room) tb.style.setProperty('--hactw', want+'px');
  else tb.style.removeProperty('--hactw');
}
// §186c Tooltips, only where they are earned. A `title` on text you can
// already read is noise that also delays the one that matters, so the
// name and the timing line under the size carry theirs only while the
// text is actually cut off - re-checked after every render, and after a
// resize by the next one (this runs at 1 Hz).
function histTitles(){
  const tb=document.getElementById('hist'); if(!tb) return;
  // The name's native tooltip is the fallback for the pointers that
  // never get the hover card below; where the card runs it carries the
  // whole name already, and two tooltips for one name is one too many.
  for(const n of tb.querySelectorAll('tbody .nmtxt')){
    if(HOVER_FINE.matches||n.scrollWidth<=n.clientWidth+1) n.removeAttribute('title');
    else n.title=n.dataset.full||n.textContent.trim();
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
  // The timing line is an inline span: it does not clip ITSELF, the cell
  // does (dense puts every history cell on one line), so the cell is
  // what has to be asked whether anything was lost. Measure the span
  // instead and the answer is always no.
  for(const td of tb.querySelectorAll('tbody td.hsize')){
    const sub=td.querySelector('.histsub'); if(!sub) continue;
    if(td.scrollWidth>td.clientWidth+1) sub.title=sub.textContent.trim();
    else sub.removeAttribute('title');
  }
}

// §186c The hover card: the drawer's headline facts, without the click.
// The row summary already holds every one of them, so this costs no
// request - and it deliberately stops at what the summary knows. The
// drawer stays the place for the whole record, which is why the card
// ends by saying the row opens.
const HOVER_FINE=matchMedia('(pointer:fine)');
let hovTimer=null, hovId='', hovX=0, hovY=0;
function histHoverHide(){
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
function histTailSpan(s){
  const tail=+s.postproc_secs||0, dl=+s.elapsed_secs||0;
  if(!(tail>=30||(tail>=2&&tail>=dl))) return '';
  return `<span class="nowrap${tail>=120?' warn':''}" title="${escA(t('hist.tail.title','Time spent after the download itself: verify, repair, unpack, naming, moving and index work. A large figure here is the thing to look at when a download seemed stuck at 100%.'))}">${esc(t('hist.tail','then {t} finishing',{t:fmtEta(tail)}))}</span>`;
}
function histHoverHtml(s){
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
function histHoverShow(tr){
  // A menu the user opened owns the pointer; so does a drawer that is
  // already showing everything this card would say.
  if(document.getElementById('ctxmenu')||tr.classList.contains('open')) return;
  const s=(lastHistSlots||[]).find(x=>x.nzo_id===tr.dataset.id);
  if(!s||!tr.isConnected) return;
  const el=document.createElement('div');
  el.id='histhov'; el.setAttribute('aria-hidden','true');
  el.innerHTML=histHoverHtml(s);
  document.body.appendChild(el);
  // Beside the pointer, flipped above it rather than off the bottom, and
  // clamped either way - the same shape as placeMenu, and the clamp is
  // what stops a card being placed where nobody can read it.
  const top=hovY+20+el.offsetHeight>innerHeight ? hovY-el.offsetHeight-14 : hovY+20;
  el.style.left=Math.max(8,Math.min(hovX+16, innerWidth-el.offsetWidth-8))+'px';
  el.style.top=Math.max(8,Math.min(top, innerHeight-el.offsetHeight-8))+'px';
}
function histHoverInit(){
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
function histShowMore(){
  if(!histExpanded()){ setHistExpanded(true); return; }
  histLimitOverride=Math.max(200,histLimitOverride)+200;
  dashHRev=0; tick();
}

// §73 phase 1: what the file actually IS, read out of the container
// itself rather than out of the name a poster chose. The daemon parses
// whatever bytes have landed, so this answers mid-download - which is
// the whole point: a release that turns out to be HEVC, or German-only,
// is worth knowing about before the rest of it arrives.
const PROBE={};                                   // nzo_id -> {at, j, busy}
function probeFetch(id){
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
          box.innerHTML=probeBody(id);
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
function probeUnsettled(j){ return !!(j&&(j.pending||j.moving||j.transient)); }
// Language names come from the browser, in the reader's own language:
// "German" in English, "Deutsch" in German. No catalogue key needed.
const _langName={};
function probeLang(c){
  if(!c||c==='und') return t('probe.lang.unknown','language not stated');
  try{ return (_langName[LOCALE]??=new Intl.DisplayNames([LOCALE],{type:'language'})).of(c)||c; }
  catch(e){ return c; }
}
function probeDur(ms){
  const s=Math.round(ms/1000), h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60;
  return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(x).padStart(2,'0');
}
function probeBody(id){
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
  return `<div style="font-size:var(--fs-sm);line-height:1.6">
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
function probeHtml(id, quiet){
  const j=(PROBE[id]||{}).j;
  if(quiet&&j&&!j.media&&!probeUnsettled(j)) return '';
  probeFetch(id);
  return `<div id="pv-${escA(id)}"${quiet?' data-quiet="1"':''} style="margin-top:7px">${probeBody(id)}</div>`;
}

