// Dashboard module: diagnostics.js (split from the oversized dashboard modules)
// Source modules: servers-diag.js
import { fmtBytes, fmtClock, fmtEta, pollIdxStats, tick } from './charts.js';
import { api, busy, esc, mustOk, num, setHtml, t, tErr, tn } from './core.js';
import { IDX_ON, LOCALE } from './env.js';
import { escA, setCfg } from './settings.js';
import { toast } from './upload.js';

// The page's form controls are looked up by id and read through the
// element type their markup assigns. `||{}` keeps the old "missing id
// reads as an unticked/unset control" behaviour at every call site.
/** @param {string} id @returns {HTMLInputElement} */
function inputEl(id){ return /** @type {HTMLInputElement} */(document.getElementById(id)||{}); }

/** @param {string} id @returns {HTMLSelectElement} */
function selectEl(id){ return /** @type {HTMLSelectElement} */(document.getElementById(id)||{}); }

export async function refreshAllMeta(btn){ await busy(btn,t('busy.clearing','Clearing…'), async()=>{
  const j=await api('wall_refresh','&value=all');
  if(j.status) toast(tn('toast.metaCleared',j.reset,'Cleared metadata for {n} title - re-downloading in the background.','Cleared metadata for {n} titles - re-downloading in the background.'));
  else toast(tErr(j.error)||t('err.failed','failed'), true);
}); }

// OMDb free-key signup: the daemon submits the form (it only needs an
// email); the key arrives in the user's inbox with an activation link.

export async function compactIndex(btn){ await busy(btn,t('busy.compacting','Compacting…'), async()=>{
  const j=await api('index_compact','');
  if(j.status){
    const mb=Math.round((j.freed_bytes||0)/1048576);
    toast(mb>0?t('toast.compacted','Index compacted: {n} MB reclaimed.',{n:mb})
              :t('toast.compactedNone','Index compacted: already tight, nothing to reclaim.'));
  } else toast(tErr(j.error)||t('err.failed','failed'), true);
  refreshDbState();
}); }

export async function wipeIndex(btn){
  if(!confirm(t('confirm.wipe','Delete the ENTIRE index database: all indexed releases, titles and artwork? A full rescan of your index groups starts from scratch. This cannot be undone.'))) return;
  await busy(btn,t('busy.wiping','Wiping…'), async()=>{
    const j=await api('index_wipe','&value=wipe');
    if(j.status) toast(t('toast.wiped','Index wiped: rescanning starts on the next cycle.'));
    else toast(tErr(j.error)||t('err.failed','failed'), true);
    refreshDbState();
  });
}

// The relay settings only mean anything while the feed is on - greyed
// rather than hidden, so the reason the card looks inert is visible.

export function predbToggles(){
  const on=inputEl('s_predb_enabled').checked;
  /** @type {NodeListOf<HTMLInputElement>} */(document.querySelectorAll('.predb-sub input')).forEach(el=>{ el.disabled=!on; });
  // Correlation gates its own children, NOT on the feed switch: the
  // imported history matches fine with the live connection off.
  const corr=inputEl('s_predb_corr_enabled').checked;
  /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>} */(document.querySelectorAll('.corr-sub input,.corr-sub select,.corr-sub button')).forEach(el=>{ el.disabled=!corr; });
}

// A feed that has quietly stopped working looks exactly like one with
// nothing to announce, so report BOTH what it is doing and what it has
// collected. Numbers are the honest part: "listening" alone would read
// as success on a channel that has been renamed out from under us.

export async function refreshPredb(){
  const el=document.getElementById('predbState'); if(!el) return;
  predbToggles();
  try{
    const s=await api('predb_stats');
    if(!s.index_enabled){ setHtml('predbState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled){ setHtml('predbState', t('predb.off','not connected.')); return; }
    const parts=[];
    if(s.status) parts.push(esc(s.status));
    if(s.lines!=null) parts.push(t('predb.held','{lines} announcements held, {nameable} of them naming a posted filename',
                                   {lines:(+s.lines).toLocaleString(LOCALE),nameable:(+s.nameable).toLocaleString(LOCALE)}));
    if(s.named!=null) parts.push(t('predb.named','{n} indexed releases named from the feed',
                                   {n:(+s.named).toLocaleString(LOCALE)}));
    setHtml('predbState', parts.join(' · '));
  }catch(e){}
}

// The byte-peek lane's daily readout. The numbers are the point: this
// band of posts is effectively one uploader's output, so a sudden zero
// or the first locked header IS the news, and it must be visible the
// day it happens rather than buried in a log.

export async function refreshProbe7z(){
  const el=document.getElementById('probe7zState'); if(!el) return;
  try{
    const s=await api('probe7z_stats');
    if(!s.index_enabled){ setHtml('probe7zState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled||!(+s.budget)){ setHtml('probe7zState', t('probe7z.off','off.')); return; }
    const st=s.stats||{}, td=st.today||{}, yd=st.yesterday||{};
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    const parts=[
      t('probe7z.today','today {p} peeked, {named} named',{p:n(td.attempts),named:n(td.named)}),
      t('probe7z.yday','yesterday {p} peeked, {named} named',{p:n(yd.attempts),named:n(yd.named)})
    ];
    if(st.eligible!=null) parts.push(t('probe7z.behind','{n} posts waiting',{n:n(st.eligible)}));
    const locked=(+(td.encrypted||0))+(+(yd.encrypted||0));
    if(locked) parts.push('<span class="u-c-warn">'+t('probe7z.locked','{n} locked headers seen',{n:n(locked)})+'</span>');
    const clash=(+(td.conflict||0))+(+(yd.conflict||0));
    if(clash) parts.push('<span class="u-c-warn">'+t('probe7z.conflict','{n} disagreed with an existing name',{n:n(clash)})+'</span>');
    setHtml('probe7zState', parts.join(' · '));
  }catch(e){}
}

// The tiny-PAR2 naming lane's daily readout. Same logic as probe7z:
// one poster tool's output, so `named` falling to zero or `parsefail`
// appearing IS the news, and it must be visible the day it happens.

export async function refreshPesto(){
  const el=document.getElementById('pestoState'); if(!el) return;
  try{
    const s=await api('pesto_stats');
    if(!s.index_enabled){ setHtml('pestoState', t('predb.idxoff','the indexer is off, so there is nothing to name.')); return; }
    if(!s.enabled||!(+s.budget)){ setHtml('pestoState', t('pesto.off','off.')); return; }
    const st=s.stats||{}, td=st.today||{}, yd=st.yesterday||{};
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    const parts=[
      t('pesto.today','today {p} checked, {named} named',{p:n(td.attempts),named:n(td.named)}),
      t('pesto.yday','yesterday {p} checked, {named} named',{p:n(yd.attempts),named:n(yd.named)})
    ];
    if(st.sets_pending!=null) parts.push(t('pesto.behind','{n} sets waiting',{n:n(st.sets_pending)}));
    const pf=(+(td.parsefail||0))+(+(yd.parsefail||0));
    if(pf) parts.push('<span class="u-c-warn">'+t('pesto.parsefail','{n} PAR2 files would not parse',{n:n(pf)})+'</span>');
    const clash=(+(td.conflict||0))+(+(yd.conflict||0));
    if(clash) parts.push('<span class="u-c-warn">'+t('pesto.conflict','{n} disagreed with an existing name',{n:n(clash)})+'</span>');
    setHtml('pestoState', parts.join(' · '));
  }catch(e){}
}

// The correlation half of the card: the status-by-status counters ARE
// the precision meter (confirmed against rejected is the number that
// earns keeping auto-apply on), and the seed importer reports here.

export async function refreshPredbCorr(){
  const el=document.getElementById('predbSeedState'); if(!el) return;
  try{
    const s=await api('predb_stats');
    const c=s.corr||{};
    const n=k=>(+(c[k]||0)).toLocaleString(LOCALE);
    const line=s.corr_enabled
      ? t('predb.corr.state','{s} suggested · {a} applied · {c} confirmed · {r} rejected',
          {s:n('suggested'),a:n('applied'),c:n('confirmed'),r:n('rejected')})
      : '';
    const seed=s.seed_running
      ? t('predb.seed.running','importing: {msg}',{msg:esc(s.seed_status||'…')})
      : (s.seed_status?esc(s.seed_status):'');
    setHtml('predbSeedState', [line,seed].filter(Boolean).join('<br>'));
    const btn=/** @type {HTMLButtonElement|null} */(document.getElementById('predbSeedBtn'));
    if(btn) btn.disabled=s.seed_running===true
      || !inputEl('s_predb_corr_enabled').checked;
  }catch(e){}
}

// §161: the fold census and the indexer-confirm lane share one mode
// because the second is gated on the first - a scattered fragment has
// no believable size, so a suggestion strong enough to check can only
// exist once the fold has made its post whole again.

export async function refreshCorrConfirm(){
  const el=document.getElementById('corrConfirmState'); if(!el) return;
  try{
    const s=await api('corr_confirm_stats');
    const n=v=>(+(v||0)).toLocaleString(LOCALE);
    if(!s.index_enabled){
      setHtml('foldState', t('predb.idxoff','the indexer is off, so there is nothing to name.'));
      setHtml('corrConfirmState', t('predb.idxoff','the indexer is off, so there is nothing to name.'));
      return;
    }
    // A saturated read pool (busy) or an unreadable index has no
    // numbers to give; keep the last real ones on screen rather than
    // paint exact zeroes - same shape as the catch below when the
    // daemon itself is briefly unreachable.
    if(s.busy||!s.fold) return;
    const f=s.fold;
    // A database upgraded across the release that added the counters
    // merged rows nothing ever counted, so its totals are since the
    // upgrade, never lifetime.
    const parts=[ f.lifetime_known===false
      ? t('fold.partial','{rows} fragments merged into {posts} posts since the update that added counting; earlier merges are not included',
          {rows:n(f.rows_folded),posts:n(f.postings)})
      : t('fold.total','{rows} fragments merged into {posts} posts so far',
          {rows:n(f.rows_folded),posts:n(f.postings)})];
    const top=+(f.top||0), cur=+(f.cursor||0);
    const pct=top>0?Math.min(100,Math.floor(cur/top*100)):0;
    // The first sweep of a grown index takes days by design (one
    // short slice per scan pass), so say where it is rather than
    // look stuck; after that the cursor just chases new posts.
    if(!f.first_lap_done) parts.push(t('fold.first','first sweep of the index {pct}% done',{pct}));
    else parts.push(pct>=100?t('fold.caught','caught up with new posts')
                           :t('fold.sweep','sweeping new posts, {pct}% covered',{pct}));
    setHtml('foldState', parts.join(' · '));
    if(!s.enabled){ setHtml('corrConfirmState', t('ccf.off','off.')); return; }
    const cparts=[t('ccf.today','today {u} of {cap} checks used',{u:n(s.spent_today),cap:n(s.per_day)})];
    // The picker keeps a vanished account listed on purpose, so the
    // warning must come from the daemon's live verdict: a deleted or
    // turned-off account means every check is refused, and "0 of 24
    // used" alone would read as healthy.
    const st=s.source_state||(s.source?'ok':'none');
    if(st!=='ok'){
      const msg= st==='missing'  ? t('ccf.srcgone','the picked account is no longer in your indexer list, so nothing is checked')
               : st==='disabled' ? t('ccf.srcoff','the picked account is turned off in your indexer list, so nothing is checked')
               : t('ccf.nosrc','no account picked, so nothing is checked');
      cparts.push('<span class="u-c-warn">'+msg+'</span>');
    }
    setHtml('corrConfirmState', cparts.join(' · '));
  }catch(e){}
}

export async function startPredbSeed(){
  // No &days: the daemon then uses predb_seed_days, which is the control
  // sitting directly above this button. Passing 180 here was what made
  // that setting look like it did nothing from the dashboard.
  const j=await api('predb_seed_start').catch(()=>({status:false}));
  if(j&&j.status===false&&j.seed_status) setHtml('predbSeedState', esc(j.seed_status));
  setTimeout(refreshPredbCorr,600);
}

// ---- Parity scoreboard ----
// The scoreboard rows only mean anything while the switch is on -
// greyed rather than hidden, like the relay settings above them.
// The scoreboard's whole cost, per category, in the daemon's own order.
// One request a day each - so the number of ticked boxes IS the
// requests-per-day figure the card quotes.

export const SB_CAT_BOXES=[['movies','s_sb_c_movies'],['tv','s_sb_c_tv'],
                    ['audio','s_sb_c_audio'],['books','s_sb_c_books']];

// Untick to spend less. This control can only ever REDUCE the day's
// requests: the four boxes are the whole menu the daemon knows, and it
// refuses any name outside it, so there is no way to tick your way to a
// fifth request.
//
// Same empty-means-all trap as the eviction kinds list: an all-unticked
// save would store "" and read back as "measure everything". Refuse it
// (put the box back) and send "" only when all four are ticked, which
// is the same thing said the safe way.

export function saveScoreboardCats(src){
  const on=SB_CAT_BOXES.filter(([,id])=>inputEl(id).checked);
  if(!on.length){
    if(src) src.checked=true;
    toast(t('toast.sbcatone','Keep at least one category ticked, or turn the scoreboard off.'), true);
    sbCatCost();
    return;
  }
  sbCatCost();
  setCfg('scoreboard_cats', on.length===SB_CAT_BOXES.length?'':on.map(([c])=>c).join(','));
}

// The price tag, updated from the boxes themselves rather than from the
// daemon, so it answers the moment a box is clicked instead of after
// the round trip.

export function sbCatCost(){
  const el=document.getElementById('sbCatCost'); if(!el) return;
  const n=SB_CAT_BOXES.filter(([,id])=>inputEl(id).checked).length;
  const parts=[tn('sb.perday',n,'{n} request a day','{n} requests a day')];
  // The spot-check spends metered NZB downloads on top of the searches,
  // so a cost line that left it out would be understating the day.
  if(inputEl('s_scoreboard_calibrate').checked)
    parts.push(t('sb.perday.cal','plus up to {n} downloads for the spot-check',{n:5}));
  setHtml(el, parts.join(', '));
}

export function sbToggles(){
  const on=inputEl('s_scoreboard_enabled').checked;
  /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement>} */(document.querySelectorAll('.sb-sub input,.sb-sub select')).forEach(el=>{ el.disabled=!on; });
  sbCatCost();
  // With an account picked from the list, the manual address and key
  // boxes are not in use - greyed so nobody edits a field that does
  // nothing, exactly like the whole block when the switch is off.
  const src=selectEl('s_scoreboard_source').value;
  if(on&&src) ['s_scoreboard_url','s_scoreboard_key'].forEach(id=>{
    const el=/** @type {HTMLInputElement|null} */(document.getElementById(id)); if(el) el.disabled=true;
  });
}

// The readout keeps the numbers' honesty markers: "named" is an exact
// name-for-name comparison, "have" leans on a size-and-timing guess and
// wears a ~ for it, and the note under the table is that guess's
// measured error bar (or an admission that nothing has measured it).

export async function refreshScoreboard(){
  const el=document.getElementById('sbState'); if(!el) return;
  sbToggles();
  const row=document.getElementById('sbTblRow');
  const showTbl=v=>{ if(row) row.style.display=v?'':'none'; };
  try{
    const s=await api('scoreboard');
    if(!s.index_enabled){ setHtml('sbState', t('sb.idxoff','the indexer is off, so there is nothing to measure.')); showTbl(false); return; }
    if(!s.enabled){ setHtml('sbState', t('sb.off','off.')); showTbl(false); return; }
    // Two ways to have a reference: an account picked from the indexer
    // list (source, checked live by the daemon), or the manual pair.
    if(s.source){ if(!s.source_ok){ setHtml('sbState', t('sb.badsrc','the account picked as the reference is no longer in your indexer list, or is turned off there. Pick another one.')); showTbl(false); return; } }
    else if(!s.url||!s.has_key){ setHtml('sbState', t('sb.noidx','enter a reference indexer address and your API key first: the sample is drawn from your own account.')); showTbl(false); return; }
    const parts=[];
    if(s.status) parts.push(esc(s.status));
    const now=Math.floor(Date.now()/1000);
    if(s.last_run) parts.push(t('sb.last','last sample {ago} ago',{ago:fmtEta(Math.max(1,now-s.last_run))}));
    else if(!s.status) parts.push(t('sb.waiting','waiting for the first daily sample.'));
    if(s.cooling_until) parts.push(t('sb.cooling','asked to slow down; next try after {time}',{time:fmtClock(s.cooling_until)}));
    setHtml('sbState', parts.join(' · '));
    const cats=s.categories||[];
    if(!cats.length){ showTbl(false); return; }
    const NAMES={movies:t('sb.cat.movies','Films'),tv:t('sb.cat.tv','TV shows'),
                 audio:t('sb.cat.audio','Music'),books:t('sb.cat.books','Books')};
    // Every category the daemon knows gets a row, ticked or not, and an
    // unticked one says NOT MEASURED across the whole row. It must never
    // fall through to the 0% / 0% / - a missing stats row would print:
    // "we did not look" and "we have none of it" are opposite claims,
    // and confusing them is the one thing that would make this table
    // worth less than nothing.
    const all=(Array.isArray(s.all_cats)&&s.all_cats.length)?s.all_cats:Object.keys(NAMES);
    const measured=Array.isArray(s.cats)?s.cats:all;
    const byCat={}; cats.forEach(c=>{ byCat[c.category]=c; });
    setHtml(document.querySelector('#sbTbl tbody'), all.map(k=>{
      const name=`<td>${esc(NAMES[k]||k)}</td>`;
      const c=measured.includes(k)?byCat[k]:null;
      if(!c) return `<tr>${name}<td colspan="3" class="dim">`+
        `${esc(t('sb.notmeasured','not measured'))}</td></tr>`;
      // A category where nothing was found has no lag to report - a
      // "0s" there would read as "instant", which is the opposite of
      // the truth.
      const present=(c.have_named||0)+(c.have_unnamed||0);
      const lag=(!present||c.lag_median_secs==null)?'-'
        :(c.lag_median_secs<=0?'0s':fmtEta(c.lag_median_secs));
      return `<tr>${name}`+
        `<td>${num(c.named_pct||0,0)}%</td>`+
        `<td>~${num(c.coverage_pct||0,0)}%</td>`+
        `<td>${esc(lag)}</td></tr>`;
    }).join(''));
    const cal=s.calibration||{};
    const note=(+cal.checked>0)
      ? t('sb.cal.done','"have" is partly an estimate from size and timing. Spot-checked {n} times so far, and the guess was right {ok} times ({pct}%).',
          {n:num(+cal.checked,0),ok:num(+cal.band_agreed||0,0),pct:num((+cal.band_agreed||0)*100/+cal.checked,0)})
      : t('sb.cal.none','"have" is partly an estimate from size and timing, and nothing has measured that guess yet. The spot-check switch above puts an error bar on it.');
    setHtml('sbCalNote', note);
    showTbl(true);
  }catch(e){}
}

// ---- §193 b / §131 D3: the search log's readout ----
// `mode=search_misses` has computed all of this since 11 Aug and had no
// caller in either page. It is an AGGREGATE, not an event stream (one row
// per distinct query), which is what makes a table of it small enough to
// belong on a settings card at all. Read-only: nothing here starts a
// scan, deepens anything or changes a group list - deciding what to do
// about a hole is a person's job, and auto-deepen was out of scope by
// design.

export async function refreshSearchLog(){
  const el=document.getElementById('slogState'); if(!el) return;
  const row=document.getElementById('slogTblRow');
  const showTbl=v=>{ if(row) row.style.display=v?'':'none'; };
  try{
    const s=await api('search_misses','&days=30&limit=25');
    if(!s.index_enabled){ setHtml('slogState', t('slog.idxoff','the indexer is off, so nothing is being searched here.')); showTbl(false); return; }
    if(!s.enabled){ setHtml('slogState', t('slog.off','off: nothing is being recorded.')); showTbl(false); return; }
    const parts=[t('slog.sum','{n} searches in the last {d} days, {z} of them answered with nothing ({p}%).',
      {n:num(+s.searches||0,0),d:num(+s.window_days||30,0),z:num(+s.zero_searches||0,0),p:num(+s.miss_pct||0,1)})];
    // The second number is the one that says whether deepening works: a
    // query that used to miss and now answers has left the list above
    // and been counted here instead.
    parts.push(t('slog.state','{m} still unanswered, {r} since filled',
      {m:num(+s.missing||0,0),r:num(+s.resolved||0,0)}));
    parts.push(t('slog.keep','kept for {d} days or {r} queries, whichever comes first',
      {d:num(+s.keep_days||0,0),r:num(+s.keep_rows||0,0)}));
    setHtml('slogState', parts.join(' \u00b7 '));
    const rows=Array.isArray(s.misses)?s.misses:[];
    // Emptied as well as hidden: "Forget them" must not leave the last
    // list sitting in a hidden tbody for the next render to flash.
    if(!rows.length){ setHtml(document.querySelector('#slogTbl tbody'), ''); showTbl(false); return; }
    const now=Math.floor(Date.now()/1000);
    const WHERE={wall:t('slog.where.wall','here'),newznab:t('slog.where.nnab','Sonarr/Radarr')};
    setHtml(document.querySelector('#slogTbl tbody'), rows.map(m=>
      `<tr><td>${esc(m.q||'')}</td>`+
      `<td>${esc(WHERE[m.surface]||m.surface||'')}</td>`+
      `<td>${num(+m.n||0,0)}</td>`+
      `<td>${m.last_at?esc(t('slog.ago','{t} ago',{t:fmtEta(Math.max(1,now-m.last_at))})):'-'}</td></tr>`).join(''));
    showTbl(true);
  }catch(e){}
}

// The "clear it but keep recording" half. Turning the switch OFF also
// clears, daemon-side; this is for someone who wants the recording to
// carry on from empty.

export async function clearSearchLog(btn){
  await busy(btn, t('busy.working','Working…'), async()=>{
    const r=await api('search_log_clear');
    // TODO 166: prefer the daemon's own reason. A busy index answers
    // "try again in a moment", and the generic line below reads as a
    // permanent failure - which would talk the user out of the retry
    // that works. Same fix preAssign got on the wall page.
    // Painted red on the refusal arm: the daemon's reason is still a
    // failure, and a green "try again in a moment" reads as done.
    toast(r&&r.status!==false
      ? t('toast.slogcleared','Recorded searches forgotten.')
      : ((r&&r.error)||t('toast.slogfail','Could not clear the recorded searches.')),
      !(r&&r.status!==false));
    await refreshSearchLog();
  });
}

// ---- Index database size: the cap, the eviction pass, the file itself ----
// The size limit is a setting; deleting to honour it is a SEPARATE switch
// that ships off, so nothing is ever removed until someone asks for it.

export function evictToggles(){
  const on=inputEl('s_index_evict').checked;
  /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>} */(document.querySelectorAll('.evict-sub input,.evict-sub select,.evict-sub button'))
    .forEach(el=>{ el.disabled=!on; });
}

// The kinds filter is stored as a comma list where EMPTY means "every
// kind" - so unticking the last box would save the opposite of what it
// looks like. Refuse the empty state (put the box back), and send "" only
// when every box is ticked, which is the same thing said the safe way.
//
// This list must match the daemon's EVICT_KINDS exactly. It once omitted
// "software", which is a real kind rows carry: those releases could then
// never be reached by any filter the UI could express.

export const EVICT_KIND_BOXES=[['movie','s_evict_k_movie'],['tv','s_evict_k_tv'],
                        ['software','s_evict_k_software'],['other','s_evict_k_other']];

export function saveEvictKinds(src){
  const boxes=EVICT_KIND_BOXES;
  const on=boxes.filter(([,id])=>inputEl(id).checked);
  if(!on.length){
    if(src) src.checked=true;
    toast(t('toast.kindsone','Keep at least one kind ticked, or turn the delete switch off.'), true);
    return;
  }
  setCfg('index_evict_kinds', on.length===boxes.length?'':on.map(([k])=>k).join(','));
}

// Size readout. The daemon names its size fields on the index_stats
// response; a couple of spellings are accepted so a rename on that side
// degrades to "no limit shown" instead of a wrong number.

export function dbCapOf(s){ return s.max_bytes ?? s.index_max_bytes ?? s.cap_bytes ?? 0; }

export function dbCapText(v){
  if(v==null||v===''||v===0||v==='0') return null;
  return typeof v==='number' ? fmtBytes(v) : esc(String(v));
}

// The headline number is the FILE, `db_bytes` - what Finder shows and what
// the user is worried about filling their disk with, and the thing the
// note under this card is already about.
//
// The size limit is not held against that number, though: it is held
// against `live_bytes`, the size the file would be once compacted, because
// deleting rows cannot shrink a SQLite file on its own. The two differ by
// exactly the space a compact would hand back. Showing only the file would
// make a perfectly-obeyed limit look broken; showing only the live size
// would deny the disk space actually in use. So show the file, and name
// the gap whenever there is one.

// One retry chain for the cold-stats readout, shared by every caller.
let dbColdT=0;

export async function refreshDbState(){
  if(!IDX_ON) return;   // the Database card is hidden with the indexer off
  const el=document.getElementById('dbState'); if(!el) return;
  try{
    const s=await api('index_stats');
    // Cold stats (restart window, database busy): the size figures are
    // placeholder zeros, so claiming "Database file: 0 B" would be the
    // lie this card exists to avoid. Say it is still reading and retry.
    const cold=!!s.stats_cold;
    // Debounced: several sites call this on card open, and each cold
    // answer must extend one retry chain, not start its own.
    clearTimeout(dbColdT);
    if(cold) dbColdT=setTimeout(refreshDbState, 2000);
    const used=cold?NaN:+s.db_bytes;
    const live=cold?NaN:+s.live_bytes;
    const cap=dbCapText(dbCapOf(s));
    const parts=[];
    if(cold) parts.push(t('idx.cold','Still reading the index; figures appear in a moment.'));
    // Only claim a size when the daemon actually reported one - a missing
    // field must not render as "0 MB".
    if(Number.isFinite(used)) parts.push(t('set.db.stat.size','Database file: {size}',{size:fmtBytes(used)}));
    parts.push(cap ? t('set.db.stat.cap','size limit {cap}',{cap})
                   : t('set.db.stat.nocap','no size limit set'));
    const notes=[];
    if(Number.isFinite(used)&&Number.isFinite(live)&&live<used)
      notes.push(t('set.db.stat.free','{free} of that is already free inside the file: it drops to about {live} once a compact rewrites it.',
                   {free:fmtBytes(used-live),live:fmtBytes(live)}));
    if(s.over_cap) notes.push(t('set.db.stat.over','This is over the size limit.'));
    // Truth-audit I: the manual Trim button reports exactly what it
    // removed; the hourly pass that does the same work said nothing at
    // all, so a user could watch releases disappear from their index
    // with no explanation offered anywhere in the UI. Null until this
    // daemon run has actually trimmed something.
    if(s.last_auto_trim&&s.last_auto_trim.removed>0)
      notes.push(tn('set.db.stat.trim', +s.last_auto_trim.removed,
        'Last automatic trim: {n} release removed, {when}.',
        'Last automatic trim: {n} releases removed, {when}.',
        {when:new Date(s.last_auto_trim.at*1000).toLocaleString(LOCALE,{dateStyle:'medium',timeStyle:'short'})}));
    // Has the reclaim ever actually run? The free-space note above says
    // what a compact WOULD hand back; without this the user has no way
    // to tell a database that compacts nightly from one where the pass
    // has never fired. Persisted daemon-side, so it survives a restart.
    const when=at=>new Date(at*1000).toLocaleString(LOCALE,{dateStyle:'medium',timeStyle:'short'});
    if(s.last_compact&&s.last_compact.at){
      // A compaction that reclaimed nothing is not a failure and must
      // not render as "returning 0 B", which reads like one.
      notes.push(+s.last_compact.freed_bytes>0
        ? t('set.db.stat.compact','Last compacted {when}, returning {freed} to the disk.',
            {when:when(+s.last_compact.at),freed:fmtBytes(+s.last_compact.freed_bytes)})
        : t('set.db.stat.compact0','Last compacted {when}; there was nothing to reclaim.',
            {when:when(+s.last_compact.at)}));
    }else if(!s.ledger_cold&&Number.isFinite(used)&&Number.isFinite(live)&&live<used){
      // Only worth saying where there is something waiting to be
      // reclaimed. On a fresh index with no gap it would be a line that
      // never goes away and never means anything - and never while
      // `ledger_cold`, because a null last_compact means "not read back
      // yet" in that window, not "never". This is the only one of the
      // three that ASSERTS something; the other two just stay quiet.
      notes.push(t('set.db.stat.nevercompact','It has not been compacted yet; that happens at an idle moment.'));
    }
    // What the size limit has cost so far, over the life of this
    // database rather than of this daemon run. Null until the first
    // eviction, because "0 releases removed" and "nothing has ever
    // needed removing" read very differently beside a size limit.
    if(s.evicted&&+s.evicted.rows>0)
      notes.push(tn('set.db.stat.evicted', +s.evicted.rows,
        'The size limit has removed {n} release so far, freeing {size}.',
        'The size limit has removed {n} releases so far, freeing {size}.',
        {size:fmtBytes(+s.evicted.live_bytes||0)}));
    setHtml('dbState', parts.join(' · ')
      + notes.map(n=>`<div class="u-mt-4px">${n}</div>`).join(''));
  }catch(e){}
}

// Both delete buttons can come back having removed rows and still not be
// under the size asked for - the protected releases are never touched, and
// a database has a floor of its own below which no amount of deleting
// helps. Saying "done" there is how a user decides the feature is broken.

export function shrinkShortfall(j){
  return +(j.protected_keys||0) > 0
    ? t('toast.short.protected','The rest is protected: releases you have watchlisted, queued, downloaded or opened recently are never deleted to save space.')
    : t('toast.short.floor','That is as small as this database gets: what is left is its own structure, not releases.');
}

// One eviction pass now, against the saved limit, instead of waiting for
// the index to grow into it.

export async function evictNow(btn){
  const cap=inputEl('s_index_max_bytes').value.trim();
  if(!cap||cap==='0'){ toast(t('toast.needcap','Set a size limit first.'), true); return; }
  if(!confirm(t('confirm.evictnow','Delete indexed releases now, until the index is under {size}?\n\nThey are gone from the index: only a later scan can find them again. This cannot be undone.',{size:cap}))) return;
  await busy(btn,t('busy.deleting','Deleting…'), async()=>{
    const j=await api('index_evict_now','');
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const n=+(j.removed ?? j.deleted ?? 0);
    if(j.reached===false)
      toast(t('toast.evictShort','Deleted what it could, but the index is still over the size limit.')
            +' '+shrinkShortfall(j), true);
    else toast(n>0?tn('toast.evicted',n,'{n} release deleted. The file gets smaller when the compact runs.','{n} releases deleted. The file gets smaller when the compact runs.')
             :t('toast.evictNone','Nothing to delete: the index is already under the limit.'));
    refreshDbState(); pollIdxStats();
  });
}

// Shrink to a size typed here and now. Like the limit, this PRUNES and
// leaves the compact to the idle loop - the daemon will not sit on the
// connection rewriting a 40 GB file while an HTTP request waits. So the
// file size on screen does not move until that runs, and the copy must
// not promise otherwise.

export async function shrinkIndex(btn){
  const to=inputEl('s_shrink_to').value.trim();
  if(!to||to==='0'){ toast(t('toast.needsize','Type a size to shrink to, e.g. 10G.'), true); return; }
  if(!confirm(t('confirm.shrink','Delete indexed releases until the index is under {size}?\n\nThey are gone from the index: only a later scan can find them again. This cannot be undone.',{size:to}))) return;
  await busy(btn,t('busy.shrinking','Shrinking…'), async()=>{
    const j=await api('index_shrink_to',`&value=${encodeURIComponent(to)}`);
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const n=+(j.removed ?? j.deleted ?? 0);
    if(j.reached===false)
      toast(t('toast.shrinkShort','Deleted what it could, but the index is still bigger than that.')
            +' '+shrinkShortfall(j), true);
    else toast(n>0?tn('toast.shrunk',n,'{n} release deleted. The file gives the space back when it is compacted.','{n} releases deleted. The file gives the space back when it is compacted.')
             :t('toast.shrinkNone','Already under that size: nothing was deleted.'));
    refreshDbState(); pollIdxStats();
  });
}

// The dry run behind both delete buttons: the daemon walks the same
// candidate order a real cleanup would and deletes nothing. The answer
// renders inline rather than as a toast - it is a figure to read against
// the controls above it, not an event.

export async function previewEvict(btn){
  const to=inputEl('s_shrink_to').value.trim();
  const cap=inputEl('s_index_max_bytes').value.trim();
  if(!to&&(!cap||cap==='0')){ toast(t('toast.needcappv','Set a size limit, or type a size in the Shrink box, to preview against.'), true); return; }
  const out=document.getElementById('evictPreviewOut');
  await busy(btn,t('busy.counting','Counting…'), async()=>{
    const j=await api('index_evict_preview', to?`&value=${encodeURIComponent(to)}`:'');
    if(!j.status){ toast(tErr(j.error)||t('err.failed','failed'), true); return; }
    const parts=[];
    if(!(+j.rows)){
      parts.push(t('set.db.pv.none','Nothing would be deleted: the index is already under {size}.',{size:fmtBytes(+j.target_bytes)}));
    }else{
      parts.push(tn('set.db.pv.head', +j.rows,
        'A cleanup to {size} would delete about {n} release ({bytes} of index data).',
        'A cleanup to {size} would delete about {n} releases ({bytes} of index data).',
        {size:fmtBytes(+j.target_bytes), bytes:fmtBytes(+j.est_bytes)}));
      // Same labels as the tick boxes above, so the breakdown and the
      // controls speak one vocabulary. '' is a row that never classified.
      const kn={movie:t('set.db.kinds.movie','Movies'),tv:t('set.db.kinds.tv','TV'),
                software:t('set.db.kinds.software','Software'),other:t('set.db.kinds.other','Everything else'),
                '':t('set.db.pv.unsorted','Unsorted')};
      const bk=(j.by_kind||[]).map(e=>`${kn[e.kind]??esc(String(e.kind))} ${(+e.rows).toLocaleString(LOCALE)}`).join(' · ');
      if(bk) parts.push(bk);
    }
    if(j.reachable===false&&!j.truncated)
      parts.push(t('set.db.pv.short','Even deleting all of that would not reach that size.')+' '+shrinkShortfall(j));
    if(j.truncated)
      parts.push(t('set.db.pv.more','It stopped counting there: a real cleanup would delete more than this.'));
    if(out){ out.style.display=''; setHtml('evictPreviewOut', parts.map(p=>`<div>${p}</div>`).join('')); }
  });
}


// ---- TODO 310 stage 2: check a finished folder, then repair it ------
//
// TWO CLICKS, and the split is the feature rather than a nicety. The
// first reads the folder's check file, re-reads the payload and reports
// what no longer matches; it asks no indexer, queues nothing and
// downloads nothing. The second starts real downloads and spends real
// bytes, possibly metered ones, on files the reader believes they
// already have. That is the shape §282 item 20's alt-hunt road already
// established on the queue drawer, and this is deliberately the same
// one rather than a third idiom for "show me the options, then spend".
//
// So there is no confirm() in front of the second click: the report IS
// the confirmation step, it is on screen while the button is pressed,
// and it names every download the click would start before it starts
// any of them.

export let HEAL={};

// The read. Costs one full read of the folder's payload - that is the
// price of knowing whether the bytes are still the bytes - and nothing
// else at all.

export async function healCheck(btn){
  const dir=inputEl('healDir').value.trim();
  if(!dir){ toast(t('toast.needdir','Type or pick a folder to check.'), true); return; }
  await busy(btn,t('busy.checking','Checking…'), async()=>{
    const j=await api('heal_offer',`&value=${encodeURIComponent(dir)}`);
    // Every refusal here is a sentence the reader can act on - the wrong
    // folder, a folder with no check file in it - so it renders IN the
    // report pane rather than in a toast that scrolls away while they
    // are still reading the path they typed.
    if(!j.status){ HEAL={}; healSay(`<div class="warn">${esc(tErr(j.error)||j.error||t('err.failed','failed'))}</div>`); return; }
    HEAL={dir, targets:j.targets||[], unidentified:j.unidentified||[], max:+j.max_jobs||0};
    healReport();
  });
}

export function healSay(html){
  const out=document.getElementById('healOut');
  if(!out) return;
  out.style.display='';
  setHtml('healOut', html);
}

// What the folder says, grouped by the download each damaged file would
// come back from - which is the daemon's own grouping and not a
// rearrangement here: one season folder legitimately holds files from
// several posts, and each episode is repaired from its own.

export function healReport(){
  const tg=HEAL.targets||[], un=HEAL.unidentified||[];
  if(!tg.length && !un.length){
    healSay(`<div class="ok">${t('set.chk.clean','Everything in that folder still matches what the download proved.')}</div>`);
    return;
  }
  // The three answers `heal_offer` gives for where a replacement would
  // come from. Said here, at the first click, rather than discovered at
  // the second: "this one cannot be repaired" is the reader's answer,
  // not an error to meet after pressing a button.
  const SRC={
    recorded:t('set.chk.src.recorded','The download it came from is still on record here, so nothing has to be searched for.'),
    search:t('set.chk.src.search','That download is no longer on record here, so another copy of it would be searched for by name.'),
    none:t('set.chk.src.none','That download is no longer on record here, and the name is not one a search can be aimed with, so this cannot be repaired.')};
  const n=tg.reduce((a,x)=>a+(x.files||[]).length,0)+un.length;
  const parts=[`<div>${tn('set.chk.head',n,
    '{n} file in that folder no longer matches what the download proved.',
    '{n} files in that folder no longer match what the download proved.')}</div>`];
  for(const x of tg){
    // data-* + dataset rather than an inline JS string literal: a
    // release name comes from an NZB somebody else wrote, and an
    // attribute value is HTML-entity-decoded BEFORE the handler is
    // compiled as JS (the trap fsGo's own renderer documents).
    const can=x.source!=='none';
    parts.push(`<div class="u-mt-8px">`
      +`<div class="mono">${esc(x.name)}</div>`
      +`<div class="dim">${(x.files||[]).map(esc).join(', ')}</div>`
      +`<div class="dim">${SRC[x.source]||''}</div>`
      +(can?`<div data-s="margin-top:3px"><button class="ghost mini" data-sha="${escA(x.nzb_sha)}" data-act="heal-start-sha">${
          t('set.chk.repair','Repair this one')}</button></div>`:'')
      +`</div>`);
  }
  // Named apart from the loop's own `can` above: same question, whole
  // list rather than one row, and one shadowed name here would read as
  // the other one leaking out of the loop.
  const repairable=tg.filter(x=>x.source!=='none').length;
  if(repairable>1) parts.push(`<div class="u-mt-10px"><button class="ghost" data-act="heal-start-all">${
      t('set.chk.repairall','Repair all of it')}</button></div>`);
  // Against every target and not just the repairable ones: the cap the
  // daemon truncates at counts them all, so a warning drawn off the
  // repairable subset would under-report by exactly the ones it cannot
  // repair anyway.
  if(HEAL.max && tg.length>HEAL.max)
    parts.push(`<div class="dim">${t('set.chk.cap','{n} downloads are started at a time. Check the folder again afterwards to start the rest.',{n:HEAL.max})}</div>`);
  if(un.length)
    parts.push(`<div class="warn u-mt-10px">${
      t('set.chk.unident','These no longer match either, and cannot be repaired: the check file does not record which download they came from.')
      } ${un.map(esc).join(', ')}</div>`);
  parts.push(`<div class="dim u-mt-10px">${t('set.chk.foot',
    'Repairing fetches only the damaged part. Everything in the folder that is still intact is read straight off the disk, so a single bad file does not cost you the whole download again.')}</div>`);
  healSay(parts.join(''));
}

// The click that SPENDS: one download per damaged post, each carrying
// this folder so the intact bytes are adopted off the disk and only the
// damaged remainder comes off the wire. `sha` names one post from the
// report; empty means every one it listed.

export async function healStart(btn, sha){
  const dir=HEAL.dir||'';
  if(!dir) return;
  await busy(btn,t('busy.starting','Starting…'), async()=>{
    const j=mustOk(await api('heal_start',
      `&value=${encodeURIComponent(dir)}${sha?`&alt=${encodeURIComponent(sha)}`:''}`));
    const st=(j.started||[]).length, ref=j.refused||[], over=+j.not_started||0;
    // The report is REPLACED by the outcome rather than left standing:
    // its Repair buttons are now answers to a question that has been
    // asked, and clicking one again is how the same post gets started
    // twice in a reader's mind (the daemon refuses it, but a button
    // that has to be refused should not still be there).
    HEAL={};
    // The pane cannot end up shown and empty, so this line is
    // conditional: `heal_start` refuses a folder with nothing damaged
    // in it outright, and every target it did accept ends as a start, a
    // refusal or one of the `not_started` over the cap - so at least one
    // of the three lines below always renders. A leading "0 repairs are
    // on the queue" above the refusal that explains why is noise in
    // front of the sentence the reader actually needs.
    const parts=[];
    if(st) parts.push(`<div class="ok">${tn('set.chk.started',st,
      '{n} repair is on the queue now.','{n} repairs are on the queue now.')}</div>`);
    if(over) parts.push(`<div class="dim">${t('set.chk.rest',
      '{n} were not started this time. Check the folder again to start them.',{n:over})}</div>`);
    for(const r of ref)
      parts.push(`<div class="warn">${esc(r.name)}: ${esc(tErr(r.error)||r.error||'')}</div>`);
    healSay(parts.join(''));
    if(st) toast(t('toast.healstarted','Repairing. Watch it on the dashboard.'));
    tick();
  });
}

