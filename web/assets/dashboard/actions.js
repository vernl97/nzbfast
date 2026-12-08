// Dashboard module: actions (auto-modularized from web/dashboard.html)
import { authHeaders } from '../shared/auth.js';
import { appendMarkup, mountMarkup } from '../shared/dom.js';
import { actSnd, note } from '../shared/sound.js';
import { JF_FOLD, reportBtn, svgIc } from './appearance.js';
import { histSearch, pollIdxStats, qCount, tick } from './charts.js';
import { MOTION_OFF, _set_dragEndAt, _set_openDrawer, _set_qDragging, actArgs, api, busy, dragEndAt, esc, isTail, key, lastQ, mustOk, num, openDrawer, paused, reportRefusal, setHtml, t, tErr, tn } from './core.js';
import { IDX_COUNT, IDX_ON, LOCALE, SPOT_ON, WATCH_OK } from './env.js';
import { renderQueue } from './indexer-logs.js';
import { announce, say, sayShort, snd, toast } from './ladder-sounds.js';
import { askText } from './modals.js';
import { firstClause } from './queue-history.js';
import { apiPost, escA, setCfg, setView, shortWhen } from './settings.js';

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
  return `<button class="ghost mini" title="${escA(t('drawer.getnzb.title',"Save this job's .nzb file - nzbfast keeps its own copy even after the original is gone"))}" data-act="d_dlNzb_42" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('dl')} ${esc(t('drawer.getnzb','Download .nzb'))}</button>`;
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
  return `<button class="ghost mini danger${cls?' '+cls:''}" title="${escA(t('queue.delfiles.title','Remove this download from the queue AND delete what it has already written to disk. Asks first.'))}" data-snd="remove" data-act="d_qDelFiles_68" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('trash')} ${esc(t('menu.removefiles','Remove & delete files'))}</button>`;
}

export function qDelFilesBlock(s){
  return `<div class="u-fs-sm_mt-7px">${qDelFilesBtn(s)}</div>`;
}

export function pwBtn(s){
  return `<button class="ghost mini" title="${escA(t('drawer.pw.title','Attach the archive password now: the download unpacks with it the moment it needs one, instead of parking as password-required'))}" data-act="d_unlockJob_23" data-stop="1" data-args="${actArgs(s.nzo_id)}">${svgIc('key')} ${esc(t('drawer.pw.set','Set password'))}</button>`+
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
  if(document.activeElement) document.activeElement.blur();   // release the :focus render guard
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
export const WL_QUALS=['any','480p','576p','720p','1080p','2160p','remux'];

export function wlQualSel(k,v,dflt,title){
  return `<select class="sel" data-k="${k}" title="${escA(title)}">`+WL_QUALS.map(q=>
    `<option value="${q}"${q===(v||dflt)?' selected':''}>${q==='any'?t('watch.qual.any','any'):q}</option>`).join('')+'</select>';
}

// 24D: the kind select carries the built-ins plus every user category,
// so a watch item can target one. A category the user has since deleted
// still names some item's kind, so it stays selectable - otherwise
// editing any other field would silently re-file that item as a TV show.
export let wlCats=[];

export function _set_wlCats(__v){ return (wlCats = __v); }


export function wlKindSel(w){
  const cur=w.kind||'tv';
  const opt=(v,l)=>`<option value="${escA(v)}"${cur===v?' selected':''}>${esc(l)}</option>`;
  let html=opt('tv',t('watch.kind.tv','TV show'))+opt('movie',t('watch.kind.movie','movie'));
  const cats=wlCats.filter(c=>c.slug);
  if(cur!=='tv'&&cur!=='movie'&&!cats.some(c=>c.slug===cur)) cats.push({slug:cur,name:cur});
  if(cats.length) html+=`<optgroup label="${escA(t('watch.kind.custom','your categories'))}">`
    +cats.map(c=>opt(c.slug,c.name||c.slug)).join('')+'</optgroup>';
  return `<select class="sel" data-k="kind" data-ev-change="d_wlKind_69">${html}</select>`;
}

export function watchRowHtml(w){
  const kind=w.kind||'tv', tv=kind==='tv', mv=kind==='movie';
  return `<div class="wlrow" data-id="${w.id||''}">
    <input class="txt" data-k="title" value="${escA(w.title||'')}" placeholder="${escA(t('watch.title.ph','exact show / film title'))}">
    ${wlKindSel(w)}
    <input class="txt" data-k="year" type="number" value="${w.year||''}" placeholder="${escA(t('watch.year.ph','year'))}" title="${escA(t('watch.year.title','movies: pin the year to disambiguate remakes'))}" data-s="${tv?'visibility:hidden':''}">
    <input class="txt" data-k="seasons" value="${escA(w.seasons||'')}" placeholder="${escA(t('watch.seasons.ph','series'))}" title="${escA(t('watch.seasons.title','series/seasons to grab: 3 · 1-4 · 2,4 · blank = all'))}" data-s="${mv?'visibility:hidden':''}">
    <input class="txt" data-k="episodes" value="${escA(w.episodes||'')}" placeholder="${escA(t('watch.eps.ph','episodes'))}" title="${escA(t('watch.eps.title','episodes within those series: 1-13 · 1,3,5-7 · blank = all'))}" data-s="${mv?'visibility:hidden':''}">
    ${wlQualSel('min',w.min_quality,'any',t('watch.min.title','minimum quality worth grabbing'))}
    ${wlQualSel('target',w.target_quality,'1080p',t('watch.target.title','stop upgrading once a grab reaches this'))}
    <label class="dim" title="${escA(t('watch.upgrade.title','keep grabbing better versions until the target quality is reached'))}"><input type="checkbox" data-k="upgrade"${w.upgrade!==false?' checked':''}>${t('watch.upgrade','upgrade')}</label>
    <label class="dim" title="${escA(t('watch.replace.title','after an upgrade finishes downloading, delete the older version'))}"><input type="checkbox" data-k="delete"${w.delete_old?' checked':''}>${t('watch.replace','replace old')}</label>
    <input class="txt" data-k="category" value="${escA(w.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}" title="${escA(t('watch.cat.title','category folder for grabs'))}">
    <button class="ghost" data-act="d_dyn_70" title="${escA(t('watch.remove.title','Remove this from the watchlist'))}" aria-label="${escA(t('watch.remove.title','Remove this from the watchlist'))}">×</button>
    <div class="wlst dim" data-st></div></div>`;
}

// TV rows scope by series/episodes; movie rows pin a year. A category
// row is either shape (a sport season is episodic, an event post pins
// its year) so it shows both. Same grid cells, so swap by visibility to
// keep the columns aligned.
export function wlKind(sel){
  const k=sel.value, r=sel.closest('.wlrow'), v=(f,on)=>
    r.querySelector(`[data-k=${f}]`).style.visibility=on?'visible':'hidden';
  v('year',k!=='tv'); v('seasons',k!=='movie'); v('episodes',k!=='movie');
}

// §151: the rows a list source owns. Drawn read-only, and carrying a
// `data-src` the save path filters OUT - the editor rebuilds the whole
// `watchlist` setting from what it finds, so a synced row that got
// caught in that selector would be written into the user's own array and
// the two writers would start destroying each other's rows.
export function syncedRowHtml(s){
  const w=s.item||{}, kind=w.kind||'tv', tv=kind==='tv', mv=kind==='movie';
  const q=(v,d)=>`<select class="sel" disabled><option>${esc(v||d)}</option></select>`;
  const box=(on,label,tip)=>`<label class="dim" title="${escA(tip)}"><input type="checkbox" disabled${on?' checked':''}>${label}</label>`;
  return `<div class="wlrow synced" data-id="${w.id||''}" data-src="${escA(String(s.src||''))}">
    <input class="txt" value="${escA(w.title||'')}" disabled>
    <select class="sel" disabled><option>${esc(kind==='tv'?t('watch.kind.tv','TV show'):kind==='movie'?t('watch.kind.movie','movie'):kind)}</option></select>
    <input class="txt" value="${w.year||''}" disabled data-s="${tv?'visibility:hidden':''}">
    <input class="txt" value="${escA(w.seasons||'')}" disabled data-s="${mv?'visibility:hidden':''}">
    <input class="txt" value="${escA(w.episodes||'')}" disabled data-s="${mv?'visibility:hidden':''}">
    ${q(w.min_quality==='any'?t('watch.qual.any','any'):w.min_quality,t('watch.qual.any','any'))}
    ${q(w.target_quality,'1080p')}
    ${box(w.upgrade!==false,t('watch.upgrade','upgrade'),t('watch.upgrade.title','keep grabbing better versions until the target quality is reached'))}
    ${box(!!w.delete_old,t('watch.replace','replace old'),t('watch.replace.title','after an upgrade finishes downloading, delete the older version'))}
    <input class="txt" value="${escA(w.category||'')}" disabled>
    <span class="dim" title="${escA(t('watch.src.title','added by a list source. Change it on the list itself, or in the source’s settings above.'))}" aria-hidden="true">⇄</span>
    <div class="wlst dim" data-st></div></div>`;
}

export let wlStatusById={}, wlSlotCounts=null, wlSynced=[], wlOwn=[];

export function renderWatchlist(list){
  setHtml('wlrows', list.map(watchRowHtml).join('')+wlSynced.map(syncedRowHtml).join('')||
    // "a scanned group" was the built-in indexer's framing, printed
    // whether or not anything was scanning. Worded for both legs now:
    // the card cannot know which one will find it first.
    `<div class="dim" title="${escA(t('watch.none.tip','even one that hasn’t aired yet works; it’s grabbed automatically the moment a matching post turns up.'))}">${t('watch.none2','nothing watched yet: add a show or film below.')}</div>`);
  paintWatchStatus();
}

// What to call one grabbed slot in the status line: an episode reads as
// "S02E03", a whole-season pack as "S02", a film needs no label at all,
// a daily show's slot is the night it aired ("d:20260721" → 2026-07-21,
// which is how the post itself names it), and a category slot is the
// identity key the watcher tracks on ("c:formula-1:formula1:2026:round11
// hungary qualifying") - its last segment is the part that tells two
// grabs of one category apart.
export function slotLabel(slot){
  const s=String(slot||'');
  if(!s||s==='movie') return '';
  if(s.startsWith('c:')) return s.split(':').pop()+' ';
  const d=/^d:(\d{4})(\d{2})(\d{2})$/.exec(s);
  if(d) return `${d[1]}-${d[2]}-${d[3]} `;
  return s.toUpperCase()+' ';
}

// §74: what the row says about its last grab off the arrival path.
// Only ever shown when one has happened - "nothing yet" is what the rest
// of the line already says, and a promise of speed with nothing behind it
// is worse than silence. The lag is the honest number: grab time minus
// the post's own date, so a post that went up while the daemon was off
// reads as hours, not as a failure.
export function instantLine(st){
  const i=st&&st.instant;
  if(!i||!i.stem) return '';
  const secs=Number(i.lag)||0;
  return ' · ⚡ '+(secs>0&&secs<3600
    ?t('watch.st.instant','{name}, {n}s after it was posted',{name:i.stem,n:secs})
    :t('watch.st.instantnow','{name}, grabbed as it arrived',{name:i.stem}));
}

// Bundle D: why the last pass declined a candidate for this item. Each
// of these was a bare `continue` in the pass, so "we looked and said no"
// and "nothing has ever been posted" read identically - as silence. The
// token may carry a ":" detail naming the indexer accounts involved.
export function skipLine(st){
  const raw=st&&st.skipped_reason; if(!raw) return '';
  const i=String(raw).indexOf(':'), tok=i<0?String(raw):raw.slice(0,i), names=i<0?'':raw.slice(i+1);
  const s=tok==='giveup'?t('watch.skip.giveup','given up on: nothing more is grabbed for it')
    :tok==='age'?t('watch.skip.age','a matching post was passed over by the age window')
    :tok==='indexer_budget'?t('watch.skip.budget','today’s search allowance is used up ({names})',{names})
    :tok==='indexer_backoff'?t('watch.skip.backoff','an indexer asked us to slow down ({names})',{names})
    :tok==='indexer_error'?t('watch.skip.error','your indexer accounts did not answer ({names})',{names})
    :'';
  return s?' · '+s:'';
}

// A slot the watcher emptied after its grabs failed keeps its dead
// stems, so it knows the difference between "three copies were tried and
// all died" and "nothing was ever posted". Both used to render as the
// second one.
export function failedParts(slots){
  return slots.filter(s=>!s.stem&&s.failed>0).map(s=>{
    const lbl=slotLabel(s.slot).trim();
    const n=tn('watch.st.failed',s.failed,'{n} release tried and failed','{n} releases tried and failed');
    return lbl?`${lbl}: ${n}`:n;
  });
}

export function paintWatchStatus(){
  for(const r of document.querySelectorAll('#wlrows .wlrow')){
    const st=wlStatusById[r.dataset.id], d=r.querySelector('[data-st]');
    if(!d) continue;
    const slots=(st&&st.slots)||[], got=slots.filter(s=>s.stem), dead=failedParts(slots);
    // §151: say which list put this row here, so a title nobody typed
    // is never a mystery.
    const src=r.dataset.src&&(lsrcList.find(x=>String(x.id)===r.dataset.src)||{}).name;
    const head=r.dataset.src?t('watch.st.from','from {name}',{name:src||t('watch.src.unknown','a list')})+' · ':'';
    const tail=(dead.length?' · '+dead.join(' · '):'')+instantLine(st)+skipLine(st);
    if(!got.length){ d.textContent=head+t('watch.st.none','nothing grabbed yet: watching for a matching post')+tail; continue; }
    const parts=got.slice(0,4).map(s=>
      `${slotLabel(s.slot)}${s.quality||'?'}${s.upgrading?' ⬆ '+t('watch.st.upgrading','upgrading'):''}`);
    d.textContent=`${head}${t('watch.st.have','have:')} ${parts.join(' · ')}${got.length>4?` · ${t('watch.st.more','+{n} more',{n:got.length-4})}`:''}${tail}`;
  }
}

// §151 (issue #36): list sources. A source is an address, a refresh
// interval and the defaults it stamps on what it adds - not a second
// watchlist and not a second grab path. Everything it creates is an
// ordinary watched item, decided by the same pass as the rows above.
//
// Both credentials (a Plex watchlist address and a linked account's
// token) are masked exactly like an indexer apikey: get_config never
// echoes either, only has_url / has_token, and a blank field on save
// keeps the stored one. That is also why "Forget" exists as its own
// button - with blank-means-keep there is no other way to erase one.
export let lsrcList=[];

// The per-mode default for "stop watching when it leaves the list".
// MIRRORS `ListSource::remove_missing_default` in
// crates/nzbfast/src/listsrc.rs, which is where the decision lives: OFF
// for an address, because a Plex watchlist feed carries only the most
// recent 50 titles and falling off the end of it looks exactly like
// being removed; ON for a linked account, which returns the whole list.
export const LSRC_RM_DEFAULT=m=>m==='account';

export function lsrcRowHtml(s){
  const mode=s.mode||'rss', acct=mode==='account';
  const mins=Math.max(15,Math.round((+s.interval_secs||21600)/60));
  const rm=s.remove_missing===undefined?LSRC_RM_DEFAULT(mode):!!s.remove_missing;
  const scope=s.series_scope||'new';
  const opt=(v,cur,l)=>`<option value="${escA(v)}"${v===cur?' selected':''}>${esc(l)}</option>`;
  return `<div class="lsrcrow" data-id="${s.id||''}">
    <input class="txt" data-k="name" value="${escA(s.name||'')}" placeholder="${escA(t('lsrc.name.ph','name'))}" title="${escA(t('lsrc.name.title','what you call this list; renaming it keeps everything it added'))}">
    <select class="sel" data-k="mode" data-ev-change="d_lsrcMode_71" title="${escA(t('lsrc.mode.title','how this list is reached'))}">
      ${opt('rss',mode,t('lsrc.mode.rss','Watchlist address'))}${opt('account',mode,t('lsrc.mode.acct','Plex account'))}</select>
    <span data-k="addr" data-s="display:flex;gap:7px;align-items:center;min-width:0">
      <input class="txt" data-k="url" type="password" autocomplete="new-password" value="" data-s="flex:1;min-width:0;${acct?'display:none':''}"
        placeholder="${escA(s.has_url?t('lsrc.url.saved','address saved - leave blank to keep it'):t('lsrc.url.ph','your Plex watchlist address'))}"
        title="${escA(t('lsrc.url.title','Plex gives you this address under Settings, Manage, Watchlist. Treat it like a password: anyone who has it can read your watchlist.'))}">
      <button class="ghost" data-k="link" data-act="d_plexLink_72" data-s="${acct?'':'display:none'}"
        title="${escA(t('lsrc.link.title','Plex shows you a code, you approve it on Plex’s own page, and no password ever reaches us.'))}">${s.has_token?t('lsrc.relink','Link again'):t('lsrc.link','Link Plex account')}</button>
      <button class="ghost" data-k="forget" data-act="d_plexForget_73" data-s="${(acct?s.has_token:s.has_url)?'':'display:none'}"
        title="${escA(t('lsrc.forget.title','Erase what is stored for this source. It stops syncing; nothing already downloaded is touched.'))}">${t('lsrc.forget','Forget')}</button></span>
    <label class="dim" title="${escA(t('lsrc.every.title','how often to re-read the list. A watchlist does not change by the minute, and the cost of asking harder is borne by somebody else - use Sync now when you are impatient.'))}">${t('lsrc.every','every')}
      <input class="txt sm" data-k="interval" type="number" min="15" value="${mins}" data-s="width:70px;max-width:70px"> ${t('lsrc.mins','min')}</label>
    <label class="dim" title="${escA(t('lsrc.on.title','synced only while this is on'))}"><input type="checkbox" data-k="enabled"${s.enabled===false?'':' checked'}>${t('lsrc.on','on')}</label>
    <button class="ghost" data-act="d_dyn_74" title="${escA(t('lsrc.remove.title','Remove this source. It stops watching what it added; nothing already downloaded is touched.'))}" aria-label="${escA(t('lsrc.remove.title','Remove this source. It stops watching what it added; nothing already downloaded is touched.'))}">×</button>
    <div class="lsdef"><span class="dim">${t('lsrc.def','it adds:')}</span>
      ${wlQualSel('min',s.min_quality,'any',t('watch.min.title','minimum quality worth grabbing'))}
      ${wlQualSel('target',s.target_quality,'1080p',t('watch.target.title','stop upgrading once a grab reaches this'))}
      <input class="txt" data-k="category" value="${escA(s.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}" title="${escA(t('watch.cat.title','category folder for grabs'))}" data-s="width:112px">
      <label class="dim" title="${escA(t('watch.upgrade.title','keep grabbing better versions until the target quality is reached'))}"><input type="checkbox" data-k="upgrade"${s.upgrade===false?'':' checked'}>${t('watch.upgrade','upgrade')}</label>
      <select class="sel" data-k="scope" title="${escA(t('lsrc.scope.title','a list entry for a series says nothing about which episodes you meant, so this does'))}">
        ${opt('new',scope,t('lsrc.scope.new','new episodes from now on'))}${opt('all',scope,t('lsrc.scope.all','everything on the list that is posted'))}</select>
      <label class="dim" title="${escA(t('lsrc.rm.title','when a title leaves the list, stop watching it. It never deletes a download - it only stops grabbing more.'))}"><input type="checkbox" data-k="rm"${rm?' checked':''}>${t('lsrc.rm','stop watching when it leaves the list')}</label></div>
    <div class="lshealth">${lsrcHealthHtml(s)}</div></div>`;
}

// What this source's last sync did. Four states, kept apart on purpose:
// unfinished (no address yet - not broken, just not done), never synced,
// parked with a visible error, and working. A broken source must never
// go quiet: the whole point of the split is that a failed fetch changes
// nothing, so the row is the only place the trouble can show.
export function lsrcHealthHtml(s){
  const acct=(s.mode||'rss')==='account';
  if(!s.id) return `<span class="dim">${t('lsrc.st.new','apply the sources to save this one, then link or paste the address.')}</span>`;
  if(acct?!s.has_token:!s.has_url)
    return `<span class="dim">${acct?t('lsrc.st.unlinked','not linked yet - nothing is being read.')
                                   :t('lsrc.st.noaddr','no address yet - nothing is being read.')}</span>`;
  if(s.last_error) return `<span class="bad">${t('lsrc.st.failed','last sync failed: {e}',{e:esc(s.last_error)})}</span> `
    +`<span class="dim">${s.last_ok?t('lsrc.st.lastok','it last worked {when}, and nothing has been unwatched.',{when:esc(shortWhen(s.last_ok))})
                                   :t('lsrc.st.neverok','it has not worked yet.')}</span>`;
  if(!s.last_sync) return `<span class="dim">${t('lsrc.st.pending','not synced yet.')}</span>`;
  return `<span class="dim">${t('lsrc.st.ok','synced {when}',{when:esc(shortWhen(s.last_sync))})} · `
    +`${tn('lsrc.st.seen',s.items_seen||0,'{n} title on the list','{n} titles on the list')} · `
    +`${tn('lsrc.st.watching',s.watching||0,'{n} title watched from here','{n} titles watched from here')}</span>`;
}

export function renderListSrc(list){
  lsrcList=list||[];
  setHtml('lsrcrows', lsrcList.map(lsrcRowHtml).join('')||
    `<div class="dim" title="${escA(t('lsrc.none.tip','everything on a connected list is watched here too.'))}">${t('lsrc.none2','no list sources: add your Plex watchlist.')}</div>`);
}

// An address row and an account row are the same source in two shapes,
// so the mode select swaps which control is showing - and resets the
// delete-sync checkbox to the new mode's default, because that default
// is the whole reason the two modes differ (see LSRC_RM_DEFAULT).
export function lsrcMode(sel){
  const acct=sel.value==='account', r=sel.closest('.lsrcrow'),
        show=(k,on)=>{const el=r.querySelector(`[data-k=${k}]`); if(el) el.style.display=on?'':'none';};
  const saved=lsrcList.find(s=>String(s.id)===r.dataset.id)||{};
  show('url',!acct); show('link',acct);
  // Forget is offered for either shape: with blank-means-keep on the
  // address as well as the token, deleting the row is otherwise the
  // only way to erase one.
  show('forget',acct?!!saved.has_token:!!saved.has_url);
  r.querySelector('[data-k=rm]').checked=LSRC_RM_DEFAULT(sel.value);
}

export function addListSrc(mode){
  const el=document.getElementById('lsrcrows');
  if(el.firstElementChild&&!el.firstElementChild.classList.contains('lsrcrow')) el.replaceChildren();
  appendMarkup(el, lsrcRowHtml({mode, name:'Plex'}));
  el.lastElementChild.querySelector('[data-k=name]').focus();
}

export function lsrcRowData(r,i){
  const g=k=>{const el=r.querySelector(`[data-k=${k}]`); return !el?'':el.type==='checkbox'?el.checked:el.value.trim();};
  if(!r.dataset.id) r.dataset.id=Date.now()+i;
  return { id:+r.dataset.id, name:g('name'), kind:'plex', mode:g('mode'),
    // Blank means keep, on both credentials. The token is never in the
    // page at all, so it is always blank from here - it is written by
    // the link flow and erased by Forget, and by nothing else.
    url:g('url'), token:'',
    enabled:g('enabled'),
    interval_secs:Math.max(15,+g('interval')||360)*60,
    min_quality:g('min'), target_quality:g('target'), category:g('category'),
    upgrade:g('upgrade'), series_scope:g('scope'), remove_missing:g('rm') };
}

export async function saveListSrc(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#lsrcrows .lsrcrow')].map(lsrcRowData);
  // setCfg toasts its own outcome, including a refusal.
  if(await setCfg('list_sources', rows.length?JSON.stringify(rows):'')) setTimeout(loadListSrc, 1200);
}); }

export async function loadListSrc(){
  try{
    const c=(await api('get_config')).config.nzbfast;
    if(!document.querySelector('#lsrcrows :focus')) renderListSrc(c.list_sources||[]);
  }catch(e){}
}

export async function listSyncNow(btn){ await busy(btn,t('busy.checking','Checking…'), async()=>{
  mustOk(await api('list_sync_now'));
  toast(t('toast.lsrcSync','Reading your lists now.'));
  setTimeout(loadListSrc, 3000);
}); }

// The plex.tv PIN flow. Plex shows the user a code, the user approves it
// on Plex's own page, and we poll until a token appears. No password
// ever reaches us, and the token never reaches this page either - the
// daemon writes it onto the source and answers with a boolean.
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

// §96.3 bundle D: the targets the give-up breaker has stopped chasing.
// It unmonitors things inside the user's Sonarr and declines the target
// in every later watchlist pass, and all of that used to happen on a
// warn! line - the show simply stopped arriving, with no endpoint that
// would even name it. Listed here with the one action that undoes it.
//
// Only the given-up targets get a row: every *arr grab that ever failed
// once is being counted, and a list of those would be noise around the
// handful that matter. The rest are summarised.
export function renderGiveup(j){
  const box=document.getElementById('wlGiveup'), card=document.getElementById('watchCard');
  const all=(j&&j.on&&j.targets)||[], rows=all.filter(r=>r.tripped);
  if(card) card.classList.toggle('hasgu', rows.length>0);
  if(!rows.length){ box.style.display='none'; setHtml(box,''); return; }
  const counting=all.length-rows.length;
  setHtml(box, `<h4>${t('watch.gu.title','Given up on')}</h4>`
    +`<div class="dim" data-s="font-size:var(--fs-sm);margin-bottom:5px">${t('watch.gu.hint','Too many different releases failed for these, so nothing more is grabbed for them. Try again to start over.')}</div>`
    +rows.map(r=>{
      const why=[tn('watch.gu.failed',r.stems,'{n} release failed','{n} releases failed'),
                 r.actioned?t('watch.gu.arr','your Sonarr or Radarr was asked to stop monitoring it'):'',
                 r.last_stem?t('watch.gu.last','last: {name}',{name:r.last_stem}):''].filter(Boolean).join(' · ');
      return `<div class="gurow"><span class="t">${esc(r.label||r.key)}</span>`
        +`<span class="w" title="${escA(why)}">${esc(why)}</span>`
        +`<button class="ghost mini" data-k="${escA(r.key)}" data-act="d_giveupReset_75"`
        +` title="${escA(t('watch.gu.again.title','Forget the failures counted against this and let it be grabbed again'))}">${t('watch.gu.again','try again')}</button></div>`;
    }).join('')
    +(counting>0?`<div class="dim u-fs-sm_mt-5px">${
      t('watch.gu.counting','other items with failures counted so far: {n}',{n:counting})}</div>`:''));
  box.style.display='';
}

// Clear one target's counters. Re-arms the breaker for it too (a later
// storm may act again), exactly as a completed download would - see
// GiveupState::clear_target. Re-monitoring inside Sonarr or Radarr stays
// the user's own act: we unmonitor on evidence, we never monitor back.
export async function giveupReset(btn){
  const key=btn.dataset.k, label=btn.closest('.gurow').querySelector('.t').textContent;
  await busy(btn, '…', async()=>{
    const j=await api('giveup_reset',`&value=${encodeURIComponent(key)}`);
    if(!j.status){ toast(tErr(j.error)||t('watch.gu.failtoast','Could not clear that.'), true); return; }
    toast(t('watch.gu.done','Chasing {name} again. Re-monitor it in Sonarr or Radarr if that is where it came from.',{name:label}));
    refreshWatchStatus();
  });
}

export async function refreshWatchStatus(){
  // The give-up list comes first and is NOT behind WATCH_OK: the
  // breaker's other client is the *arrs, and an *arr user commonly runs
  // neither the built-in index nor an indexer account of their own, so
  // the watchlist half below has nothing to show them while the list
  // does (the card is unhidden for it - see .hasgu).
  try{ renderGiveup(await api('giveup_status')); }catch(e){}
  if(!WATCH_OK) return;   // see loadWatchlist
  try{
    const j=await api('watchlist_status');
    // AIU-25: api() never throws, so a blip arrives as {status:false} with
    // no items. Read as "nothing is watched" it reset every slot count to
    // zero, and the NEXT good poll then chimed "Watchlist grabbed" for
    // every title that already had a grab. Keep the last good state.
    if(!j || j.status===false) return;
    wlStatusById=Object.fromEntries((j.items||[]).map(i=>[String(i.id),i]));
    // §151: the rows the list sources own arrive here, not in the
    // `watchlist` setting - that one is the editor's own array. Redraw
    // only when the set actually changed, so a poll every fifteen
    // seconds does not fight whatever the user is typing.
    const syn=(j.items||[]).filter(i=>i.src&&i.item);
    const key=a=>a.map(i=>i.id).join(',');
    if(key(syn)!==key(wlSynced)){
      wlSynced=syn;
      if(!document.querySelector('#wlrows :focus')) renderWatchlist(wlOwn);
    }else wlSynced=syn;
    // A watched title gaining a slot = the watchlist grabbed something.
    // First poll primes, so a page load stays quiet.
    const counts=Object.fromEntries((j.items||[]).map(i=>[String(i.id),(i.slots||[]).length]));
    if(wlSlotCounts!==null){
      const grew=(j.items||[]).find(i=>(i.slots||[]).length>(wlSlotCounts[String(i.id)]||0));
      if(grew){
        snd('watchlist');
        const g=grew.slots[0]||{};  // newest first
        say('watchlist', t('say.watchlist','Watchlist grabbed {name}.',{name:sayShort(g.stem)||t('say.anewdl','a new download')}));
      }
    }
    wlSlotCounts=counts;
    paintWatchStatus();
    const cal=await api('watch_calendar');
    if(cal && cal.status!==false) renderCalendar(cal);
  }catch(e){}
}

// M23d "coming up": aired-or-airing episodes of watched shows over a
// -7d…+21d window, with the watcher's grab state per episode.
export function renderCalendar(j){
  const box=document.getElementById('wlCal'), es=j.entries||[];
  if(!es.length){ box.style.display='none'; return; }
  const day=d=>new Date(d+'T12:00:00').toLocaleDateString(LOCALE,{weekday:'short',day:'numeric',month:'short'});
  const today=j.today;
  const state=e=>{
    if(e.have) return `<span class="ok">✓ ${esc(e.have)}</span>`;
    if(!e.aired){
      const dl=Math.round((+new Date(e.airdate+'T12:00') - +new Date(today+'T12:00'))/864e5);
      return `<span class="dim">${dl===0?t('cal.today','airs today'):dl===1?t('cal.tomorrow','airs tomorrow'):t('cal.indays','airs in {n} days',{n:dl})}</span>`;
    }
    return `<span class="dim">${t('cal.aired','aired: watching for a post…')}</span>`;
  };
  // The synopsis rides in the row's tooltip rather than on the row: the
  // calendar is a scannable list of what is coming, and a paragraph per
  // line would bury that. Provider text, so it is escaped like any other.
  const tip=e=>[e.name, e.summary, e.runtime?t('cal.mins','{n} min',{n:e.runtime}):'']
    .filter(Boolean).join('\n\n');
  mountMarkup(box, `<h4>${t('cal.title','Coming up')}</h4>`+es.map(e=>
    `<div class="calrow" title="${escA(tip(e))}"><span class="d">${e.airdate===today?'<b>'+t('cal.todayword','today')+'</b>':day(e.airdate)}</span>
     <span class="t">${esc(e.title)} <span class="dim">S${String(e.season).padStart(2,'0')}E${String(e.episode).padStart(2,'0')}</span>${e.name?` <span class="dim">· ${esc(e.name)}</span>`:''}</span>
     <span class="st">${state(e)}</span></div>`).join(''));
  box.style.display='';
}

export async function loadWatchlist(){
  // Hidden only when the watchlist has nothing to ask: since M35 phase 2
  // it has a second leg over your indexer accounts, so the built-in
  // indexer being off is not on its own a reason to take it away.
  if(!WATCH_OK) return;
  try{
    const c=(await api('get_config')).config.nzbfast;
    wlCats=c.custom_categories||[];
    renderListSrc(c.list_sources||[]);
    // wlOwn is what the rows on screen were drawn from, and saveWatchlist
    // reads "loaded here, not on screen" as "removed here" (B179) - so it
    // moves only with a repaint. Skipped while someone is typing in a row,
    // an item this load brought stays "added elsewhere" and survives.
    if(!document.querySelector('#wlrows :focus')){ wlOwn=c.watchlist||[]; renderWatchlist(wlOwn); }
    const s=await api('index_stats');
    // Three states, not two: matching locally, matching only through
    // your indexer accounts (the built-in indexer is off, which is now
    // the default and NOT a warning), or nothing to match against.
    //
    // The groups list is NOT on its own the local state: index_groups
    // survives the master switch being turned off (turning it back on
    // must not lose the user's choice), so a card that keyed on the
    // groups alone told someone with the indexer off that it "matches
    // everything indexed from alt.binaries.moovee, ..." - newsgroups
    // nothing is scanning. IDX_ON leads, and it is a page-load token
    // rather than s.enabled on purpose: flipping the switch reloads
    // (see setIndexEnabled), and every other card decides on the token.
    // §74: the local line says how QUICKLY as well as from where, but
    // only when the instant path is actually armed - it needs the
    // built-in indexer, so on the external-only legs below there is
    // nothing to promise.
    const fast=IDX_ON&&c.watchlist_instant!==false
      ?' · '+t('watch.instant.on','checked the moment a match is posted')
      :'';
    // One short line on screen; the read-once detail (which groups,
    // where to edit them, what min/upgrade-to mean) rides in the title.
    const mm=t('watch.minmax.tip','min = quality floor, upgrade-to = ceiling.');
    setHtml('wlStatus', IDX_ON&&(s.groups||[]).length
      ?`<span title="${escA(s.groups.join(', ')+' - '+t('watch.status.tip','the watched newsgroups; edit them in ⚙ settings → Indexing.')+' '+mm)}">`
        +t('watch.status2','matches everything indexed from {n} watched newsgroups',{n:s.groups.length})+fast+'</span>'
      :!IDX_ON&&IDX_COUNT
      ?(c.watchlist_external
        ?`<span title="${escA(t('watch.extonly.tip','about twice a day, and only for things not found here; your daily limits still apply.')+' '+mm)}">`
          +t('watch.extonly2','asks your indexer accounts about wanted items')+'</span>'
        // The switch that fixes this is the checkbox at the bottom of
        // this very card, so point at it rather than send anyone away.
        :t('watch.extoff','the built-in indexer is off, so there is no local index to match against. Tick “Also search my indexer accounts” below and this watchlist works off your indexer accounts instead.'))
      :!IDX_ON&&SPOT_ON
      // Spot promotions land as arrivals, so the watchlist has real
      // matter to match even with the header indexer off.
      ?`<span title="${escA(mm)}">`+t('watch.spotsonly2','matches new Spotnet spots as they are announced')+'</span>'
      :`⚠ ${t('watch.idxoff','indexing is off, so the watchlist has nothing to match against.')} <button class="ghost mini" data-act="d_goSetting_48">${t('idx.choose','Choose what to index')}</button> ${t('watch.idxoff2','or pick newsgroups in ⚙ settings → Indexing.')}`);
  }catch(e){}
}

export function addWatchRow(kind){
  const el=document.getElementById('wlrows');
  if(el.firstElementChild&&!el.firstElementChild.classList.contains('wlrow')) el.replaceChildren();
  appendMarkup(el, watchRowHtml({kind}));
  el.lastElementChild.querySelector('[data-k=title]').focus();
}

export async function saveWatchlist(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  // §151: `:not([data-src])` is load-bearing. The synced rows are drawn
  // in this same list so their status is visible, and this save rewrites
  // the WHOLE `watchlist` setting - so including them would copy a
  // source's rows into the user's own array, where the next sync could
  // no longer find or update them.
  //
  // B179: these rows are what this page LOADED, and the wall (or another
  // tab) can have added watches since. Writing the rows alone replaced
  // the server's list with that snapshot and silently dropped them, so
  // re-read the list first: an id this page never loaded was added
  // elsewhere and is kept; an id it loaded and no longer shows was
  // removed here and stays removed. A refused re-read refuses the save -
  // reading it as "no watchlist" is how wall.html once wiped one (AIU-22).
  const fresh=await api('get_config');
  const cur=fresh&&fresh.config&&fresh.config.nzbfast;
  if(!cur){ toast(t('err.wlReread','Could not re-read the watchlist, so nothing was saved. Try again.'), true); return; }
  const loaded=new Set(wlOwn.map(w=>String(w.id)));
  const curList=cur.watchlist||[];
  const byId=new Map(curList.map(w=>[String(w.id),w]));
  const elsewhere=curList.filter(w=>!loaded.has(String(w.id)));
  // B180: the editor has controls for only some of a WatchItem's fields
  // (no min_age, max_age or enabled), so each row starts from the stored
  // item and overlays what the row shows - rebuilding it from a fixed
  // field list dropped the age window and re-enabled a disabled watch.
  const rows=[...document.querySelectorAll('#wlrows .wlrow:not([data-src])')].map((r,i)=>{
    const g=k=>{const el=r.querySelector(`[data-k=${k}]`);return el.type==='checkbox'?el.checked:el.value.trim();};
    if(!r.dataset.id) r.dataset.id=Date.now()+i;
    const kind=g('kind'), mv=kind==='movie';
    const orig=byId.get(String(r.dataset.id))||wlOwn.find(w=>String(w.id)===String(r.dataset.id))||{enabled:true};
    const w={ ...orig, id:+r.dataset.id, kind, title:g('title'),
      seasons:mv?'':g('seasons'), episodes:mv?'':g('episodes'),
      min_quality:g('min'), target_quality:g('target'), upgrade:g('upgrade'),
      delete_old:g('delete'), category:g('category') };
    delete w.year;
    const y=+g('year'); if(y&&kind!=='tv') w.year=y;
    return w;
  }).filter(w=>w.title).concat(elsewhere);
  // setCfg answers false on a refused save and has already toasted the
  // daemon's reason; claiming "applied" over the top of it would leave
  // the person believing a list the daemon never took (review finding F-18).
  if(!await setCfg('watchlist', rows.length?JSON.stringify(rows):'')) return;
  wlOwn=rows;
  if(elsewhere.length) renderWatchlist(wlOwn);
  toast(t('toast.wlApplied','Watchlist applied. Checking now.'));
  setTimeout(refreshWatchStatus, 1500);
}); }

// Opt-in indexing (the "what should I index for you?" question the
// setup wizard asks, in settings form). The daemon owns the list of
// offered interests AND the groups each one stands for, so the UI can
// print them: an opt-in nobody can read is not much of an opt-in.
// Nothing is ticked by default and nothing is indexed until something
// is - there is no fallback list behind this.
export const INTEREST_LABELS={
  linux:   ['idx.want.linux','Linux and other freely distributable software'],
  movies:  ['idx.want.movies','Films'],
  tv:      ['idx.want.tv','TV shows'],
  sports:  ['idx.want.sports','Sport'],
  music:   ['idx.want.music','Music'],
  books:   ['idx.want.books','Books and audiobooks'],
  comics:  ['idx.want.comics','Comics'],
  anime:   ['idx.want.anime','Anime'],
  games:   ['idx.want.games','Games'],
  apps:    ['idx.want.apps','Applications'],
};

export let interestState=null;

export function interestLabel(k){ const e=INTEREST_LABELS[k]; return e?t(e[0],e[1]):k; }

export async function loadInterests(){
  try{
    const j=await api('interests');
    interestState=j;
    const chosen=new Set(j.chosen||[]);
    const el=document.getElementById('interestRows');
    if(!el) return;
    mountMarkup(el, (j.options||[]).map(o=>{
      // `carried` is what THIS provider has; absent until the group list
      // has been fetched, in which case we promise nothing and say so.
      const groups=o.carried||o.groups||[];
      const note=o.carried
        ? (o.carried.length?esc(o.carried.join(', '))
                           :`<i>${t('idx.want.none','your provider carries none of these')}</i>`)
        : esc((o.groups||[]).join(', '));
      return `<label class="wantrow"><input type="checkbox" data-want="${escA(o.key)}"${chosen.has(o.key)?' checked':''}
        data-ev-change="d_saveInterests_76"><span><b>${esc(interestLabel(o.key))}</b>
        <span class="dim">${note}</span></span></label>`;
    }).join(''));
  }catch(e){}
}

export async function saveInterests(box){
  const keys=[...document.querySelectorAll('#interestRows [data-want]')]
    .filter(b=>b.checked).map(b=>b.dataset.want);
  box.disabled=true;
  try{
    // A refused save leaves the tick where the click put it, describing
    // an opt-in the daemon never recorded, and setCfg has already said
    // why - so put the box back and stop rather than toasting "Saved"
    // over it (review finding F-18).
    if(!await setCfg('index_interests', keys.join(','))){ box.checked=!box.checked; return; }
    // The daemon rewrites the scan list, so re-read both rather than
    // guessing what it did.
    await loadInterests();
    const c=(await api('get_config')).config.nzbfast;
    // NOT put(): every put in this file is a const local to some other
    // function, so this line has thrown ReferenceError on the SUCCESS
    // path for as long as it has existed - taking the poll and the
    // "Saved" toast below with it, which is how a save that worked came
    // to look like one that did nothing. Separate from F-18 (that is
    // about the refusal path) and found while testing it.
    const gi=document.getElementById('s_index_groups');
    if(gi) gi.value=(c.index_groups||[]).join(', ');
    pollIdxStats();
    toast(keys.length?t('toast.wantSaved','Saved. Indexing what you picked.')
                     :t('toast.wantNone','Saved. Nothing is being indexed.'));
  }finally{ box.disabled=false; }
}


// One-click watchlisting from search results (and anywhere else): merge
// into the saved list, skipping items already watched.
export async function watchFrom(kind,title,year,btn){ await busy(btn,'…', async()=>{
  const c=(await api('get_config')).config.nzbfast;
  const list=c.watchlist||[];
  const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  if(list.some(w=>w.kind===kind&&norm(w.title)===norm(title))){
    toast(t('toast.wlAlready','Already watching {title}.',{title})); return;
  }
  const w={id:Date.now(), kind, title, seasons:'', episodes:'', min_quality:'any',
    target_quality:'1080p', upgrade:true, delete_old:false, category:'', enabled:true};
  if(kind==='movie'&&+year) w.year=+year;
  list.push(w);
  // setCfg answers false on a refused save and has already toasted the
  // daemon's reason. A star and "Watching X" over the top of that would
  // promise a watch the daemon never recorded - and the refusal path's
  // loadSettings() repaints the SETTINGS page, not these rows, so the
  // title would sit there under a green promise nothing reloads away
  // (review finding F-18, the same guard saveWatchlist takes over this setting).
  if(!await setCfg('watchlist', JSON.stringify(list))) return;
  // Same rule as loadWatchlist (B179): wlOwn moves only with a repaint.
  if(!document.querySelector('#wlrows :focus')){ wlOwn=list; renderWatchlist(list); }
  refreshWatchStatus();
  toast('☆ '+(kind==='tv'?t('toast.wlAddedTv','Watching {title}. New episodes grab automatically.',{title})
             :kind==='movie'?t('toast.wlAddedMovie','Watching {title}. Better versions grab automatically.',{title})
             :t('toast.wlAddedCat','Watching {title}. New posts in this category grab automatically.',{title})));
}); }

export async function watchCheckNow(btn){ await busy(btn,t('busy.checking','Checking…'), async()=>{
  mustOk(await api('watchlist_check_now'));
  toast(t('toast.wlCheck','Watchlist check started.'));
  setTimeout(refreshWatchStatus, 2500);
}); }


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

export async function movePaceChanged(){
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
export async function watchUnlock(id){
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
export function watchFailRow(f){
  const kind=f.kind||'rejected', name=esc(f.name);
  // data-n is the daemon's opaque row id, not the file name: two watch
  // folders can each hold a rejected file of the SAME name, and the
  // name then picks whichever the daemon's map happened to iterate
  // first. Falls back to the name for a daemon too old to send an id.
  const del=`<button class="ghost mini" title="${escA(t('queue.wf.del.title','Delete this file from the watch folder'))}" data-n="${escA(f.id||f.name)}" data-snd="remove" data-act="d_delWatchFailed_77">✕ ${esc(t('queue.wf.del','delete'))}</button>`;
  // `ingested` is the daemon's own answer to "is the release in hand?",
  // which is exactly the question that decides the icon AND whether
  // deleting the file is safe.
  const info=f.ingested;
  let msg, btn=del;
  switch(kind){
    case 'queued':
      msg=t('queue.wf.queued','<b>{name}</b> is already in the queue, so it was not added a second time. Your file is untouched.',{name});
      btn=`<button class="ghost mini" data-act="d_openQueueRow_78" data-args="${actArgs(f.nzo_id||'')}">${esc(t('queue.wf.show','show it'))}</button> `+del;
      break;
    case 'done':
      msg=t('queue.wf.done','<b>{name}</b> has already been downloaded, so it was not fetched again. To download it once more, remove its History entry first.',{name});
      btn=f.nzo_id
        ? `<button class="ghost mini" data-act="d_delHist_29" data-args="${actArgs(f.nzo_id)}">${esc(t('queue.wf.forget','remove the History entry'))}</button> `+del
        : del;
      break;
    case 'unsaved':
      msg=t('queue.wf.unsaved','<b>{name}</b> is downloading, but the queue could not be written to disk - your file was kept as the only copy to recover from.',{name});
      btn=`<button class="ghost mini" data-act="d_saveQueueNow_79">${esc(t('queue.wf.savenow','save the queue now'))}</button>`;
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
  return `<div class="${info?'dim':'warn'}" data-s="margin:2px 0">${info?'ℹ':'⚠'} ${msg}${raw} ${btn}</div>`;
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
  const btn=`<button class="ghost mini" title="${escA(t('hist.kept.dismiss.title','Stop showing this note. The files are not touched either way'))}" data-p="${escA(f.path)}" data-act="d_dismissDeleteKept_80">✕ ${esc(t('hist.kept.dismiss','dismiss'))}</button>`;
  // Only when the daemon kept a copy of the NZB. Offered first, because
  // it is the thing the user is most likely to want next - and it is
  // additive (it adds a download), where dismiss ends the row.
  const again=f.retry?`<button class="ghost mini" title="${escA(t('hist.kept.again.title','Add this release to the queue again, from the copy of the NZB kept when the delete could not remove the files. Nothing already on disk is touched.'))}" data-p="${escA(f.path)}" data-act="d_retryDeleteKept_81">${svgIc('dl')} ${esc(t('hist.kept.again','download it again'))}</button> `:'';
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
  const btn=`<button class="ghost mini" title="${escA(t('hist.upg.dismiss.title','Stop showing this note. Nothing in your history changes either way'))}" data-act="d_dismissHistUpgraded_82">✕ ${esc(t('hist.upg.dismiss','dismiss'))}</button>`;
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
export async function delWatchFailed(ref){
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

export function selRows(list){ return [...document.querySelectorAll(SEL[list].tb+' '+SEL[list].row)]; }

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
    const c=tr.querySelector('.selcheck'); if(c) c.setAttribute('aria-pressed', picked);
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
  return `<button type="button" class="selcheck" aria-pressed="${selIds(list).has(id)}" title="${lbl}" aria-label="${lbl}" data-act="d_selToggle_83" data-stop="1" data-args="${actArgs(list,id)}"></button>`;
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

export function init_actions(){

// Queue interactions: click a row (not a control) to toggle its drawer;
// drag a queued row to a new position (HTML5 DnD on the rows, persisted
// via the SAB-compatible queue&name=switch op).
{
  const tb=document.querySelector('#queue tbody');
  tb.addEventListener('click', e=>{
    if(performance.now()-dragEndAt<350) return;        // ghost click after a drop
    if(e.target.closest('button,select,input,a,label')) return;
    const tr=e.target.closest('tr.qrow'); if(!tr) return;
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
    if(e.target.closest('button,select,input,a,label')) return;
    const tr=e.target.closest('tr.qrow'); if(!tr) return;
    e.preventDefault();
    _set_openDrawer(openDrawer===tr.dataset.id ? null : tr.dataset.id);
    // The same cue the pointer path plays: this IS the same toggle, and
    // a keyboard user pressing Enter got silence where a click sounded.
    actSnd(openDrawer?'open':'close');
    renderQueue();
    // The re-render replaced the row the user was standing on.
    const again=tb.querySelector(`tr.qrow[data-id="${tr.dataset.id}"]`);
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
    if(e.target.closest('button,select,input,a,label,td.selcol')) return;
    const tr=e.target.closest('tr.qrow');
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
  const el=e.target;
  if(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  for(const l of ['q','h']) if(selActive(l)) selClear(l);
});
}

