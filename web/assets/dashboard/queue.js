// Dashboard module: queue.js (split from the oversized dashboard modules)
// Source modules: queue-history.js
import { JF_FOLD, svgIc } from './appearance.js';
import { _set_lastDiskW, _set_provLive, _set_resInfo, _set_resLive, drawRes, drawStacked, lastDiskW, push, renderEvTip, resHist, tick } from './charts.js';
import { MOTION_OFF, PC, _set_lastProvSort, _set_lastT, _set_poolEvents, _set_provOrder, actArgs, api, esc, fmtRate, gb, lastProvSort, lastQ, lastServerBytes, lastT, num, poolEvents, provHist, provOrder, provSortSecs, reportRefusal, rowHost, rowKeys, rowOrder, setHtml, speedHist, t, tn, unit } from './core.js';
import { paintProvNotice, refusalDetailHtml, renderQueue } from './indexer-logs.js';
import { srvAutoConn, srvList, srvTuned } from './ladder.js';
import { connText, provName, updateSysSummary } from './layout.js';
import { provColor, provUsageCell, usageByProv } from './modals.js';
import { _set_lastDiskHost, _set_lastSessionBytes, paintQueueFree, renderSpeedEquiv } from './servers.js';
import { apiPost, escA, shortWhen, srvAsked, srvMax, tuneAgeChip, tuneApplies } from './settings.js';
import { toast } from './upload.js';

export const SHAPE_EN={
  'rar5':'RAR5','rar4':'RAR4','7z':'7z','zip':'zip',
  'store':'stored','compressed':'compressed','mixed':'mixed',
  'encrypted':'encrypted',
  'one-pass':'one-pass','unlock-at-end':'unlocked at the end',
  'on-disk':'unpacked after download','mixed-pass':'partly on disk',
  'inner-7z':'7z inside','inner-rar':'RAR inside'};

// Literal t() calls, not a loop over keys: extract.js scrapes call sites and
// the catalogue lookup happens when the badge is drawn, not at load time.
const SHAPE_T={
  'rar5':()=>t('shape.rar5','RAR5'), 'rar4':()=>t('shape.rar4','RAR4'),
  '7z':()=>t('shape.7z','7z'), 'zip':()=>t('shape.zip','zip'),
  'store':()=>t('shape.store','stored'), 'compressed':()=>t('shape.compressed','compressed'),
  'mixed':()=>t('shape.mixed','mixed'), 'encrypted':()=>t('shape.encrypted','encrypted'),
  'one-pass':()=>t('shape.one-pass','one-pass'),
  'unlock-at-end':()=>t('shape.unlock-at-end','unlocked at the end'),
  'on-disk':()=>t('shape.on-disk','unpacked after download'),
  'mixed-pass':()=>t('shape.mixed-pass','partly on disk'),
  'inner-7z':()=>t('shape.inner-7z','7z inside'),
  'inner-rar':()=>t('shape.inner-rar','RAR inside'),
};

export function shapeBadge(tag){
  const toks=String(tag||'').split(/\s+/).filter(Boolean).slice(0,8);
  if(!toks.length) return '';
  const label=toks.map(k=>SHAPE_T[k]?SHAPE_T[k]():k).join(' · ');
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
  const tog=id?`<button class="ghost mini" data-s="margin:0;display:inline-flex;align-items:center;gap:4px" data-act="fold-health" data-stop="1" data-args="${actArgs(id)}">${svgIc('chevron-right','dchev'+(open?' open':''))} ${esc(t('hist.detail','Details'))}</button>`:'';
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
  return ` <button type="button" class="qbadge force" title="${escA(forcedTip())}" data-act="unforce-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('force')} ${esc(t('queue.forced','forced'))}</button>`;
}

// The row's one-click control: replaces the force button on a forced queued
// row (which has nothing left to do there) and rides beside stop on the
// downloading one.

export function unforceBtn(s){
  return `<button class="ghost mini" title="${escA(forcedTip())}" aria-label="${escA(t('queue.unforce','stop forcing'))}" data-snd="down" data-act="unforce-job" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('unforce')}</button>`;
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
    +`<button class="ghost mini" data-act="unforce-job" data-stop="1" data-args="${actArgs(id)}">${dn} ${esc(t('queue.unforce','stop forcing'))}</button>`
    +(s.held_for?`<button class="ghost mini" title="${escA(t('queue.rehold.title','Put this copy back on hold as a duplicate, the way it was before you pressed download anyway. It stays in the queue, stopped.'))}" data-act="rehold-job" data-stop="1" data-args="${actArgs(id)}">${esc(t('queue.rehold','put back on hold'))}</button>`:'')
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
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.off.title','Stop fetching this in the background. Anything already on disk stays, and the download picks up from it whenever you start it.'))}" data-act="insure-job-off" data-args="${actArgs(s.nzo_id)}">${t('drawer.ins.off','Stop saving this one')}</button>`
    : cap&&waiting
    ? `<button class="ghost mini" title="${escA(t('drawer.ins.on.title','Fetch this download\'s files in the background now, while the post is still whole, and unpack them only when you start it.'))}" data-act="insure-job-on" data-args="${actArgs(s.nzo_id)}">${t('drawer.ins.on','Save this one early')}</button>`
    : '';
  const off = on&&!cap
    ? `<br><span class="warn">${t('drawer.ins.capoff','Saving downloads early is switched off: this one is marked for it but nothing will be fetched until a disk budget is set in Settings, under Downloading.')}</span>`
    : '';
  // With the ON button gated on `waiting`, an ordinary unpaused row on
  // a queue with a budget set now has nothing to say - no empty strip.
  if(!line&&!note&&!off&&!btn) return '';
  return `<div class="dim" data-s="font-size:var(--fs-sm);margin-top:7px;padding-top:7px;border-top:1px dashed var(--line)">${line}${note}${off}${line||off?'<br>':''}${btn}</div>`;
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
    /** @type {Record<string, {x:number,y:number}>|null} */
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
        document.querySelectorAll('#servers .srv').forEach(/** @param {HTMLElement} el */ el=>{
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
    <a href="#settings/servers" data-act="go-server-settings" data-args="${actArgs(sv.host)}">${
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
      document.querySelectorAll('#servers .srv').forEach(/** @param {HTMLElement} el */ el=>{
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

