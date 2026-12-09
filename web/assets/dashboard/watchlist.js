// Dashboard module: watchlist.js (split from the oversized dashboard modules)
// Source modules: actions.js
import { appendMarkup, mountMarkup } from '../shared/dom.js';
import { note } from '../shared/sound.js';
import { pollIdxStats, tick } from './charts.js';
import { actArgs, api, busy, esc, key, mustOk, paused, setHtml, t, tErr, tn } from './core.js';
import { IDX_COUNT, IDX_ON, LOCALE, SPOT_ON, WATCH_OK } from './env.js';

import { say, sayShort, snd, toast } from './upload.js';
import { escA, firstClause, loadSettings, setCfg, shortWhen, stopJob } from './services.js';
import { runtime } from './runtime.js';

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
  return `<select class="sel" data-k="kind" data-ev-change="watch-kind">${html}</select>`;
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
    <button class="ghost" data-act="remove-watch-row" title="${escA(t('watch.remove.title','Remove this from the watchlist'))}" aria-label="${escA(t('watch.remove.title','Remove this from the watchlist'))}">×</button>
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
    <select class="sel" data-k="mode" data-ev-change="list-source-mode" title="${escA(t('lsrc.mode.title','how this list is reached'))}">
      ${opt('rss',mode,t('lsrc.mode.rss','Watchlist address'))}${opt('account',mode,t('lsrc.mode.acct','Plex account'))}</select>
    <span data-k="addr" data-s="display:flex;gap:7px;align-items:center;min-width:0">
      <input class="txt" data-k="url" type="password" autocomplete="new-password" value="" data-s="flex:1;min-width:0;${acct?'display:none':''}"
        placeholder="${escA(s.has_url?t('lsrc.url.saved','address saved - leave blank to keep it'):t('lsrc.url.ph','your Plex watchlist address'))}"
        title="${escA(t('lsrc.url.title','Plex gives you this address under Settings, Manage, Watchlist. Treat it like a password: anyone who has it can read your watchlist.'))}">
      <button class="ghost" data-k="link" data-act="plex-link" data-s="${acct?'':'display:none'}"
        title="${escA(t('lsrc.link.title','Plex shows you a code, you approve it on Plex’s own page, and no password ever reaches us.'))}">${s.has_token?t('lsrc.relink','Link again'):t('lsrc.link','Link Plex account')}</button>
      <button class="ghost" data-k="forget" data-act="plex-forget" data-s="${(acct?s.has_token:s.has_url)?'':'display:none'}"
        title="${escA(t('lsrc.forget.title','Erase what is stored for this source. It stops syncing; nothing already downloaded is touched.'))}">${t('lsrc.forget','Forget')}</button></span>
    <label class="dim" title="${escA(t('lsrc.every.title','how often to re-read the list. A watchlist does not change by the minute, and the cost of asking harder is borne by somebody else - use Sync now when you are impatient.'))}">${t('lsrc.every','every')}
      <input class="txt sm" data-k="interval" type="number" min="15" value="${mins}" data-s="width:70px;max-width:70px"> ${t('lsrc.mins','min')}</label>
    <label class="dim" title="${escA(t('lsrc.on.title','synced only while this is on'))}"><input type="checkbox" data-k="enabled"${s.enabled===false?'':' checked'}>${t('lsrc.on','on')}</label>
    <button class="ghost" data-act="remove-list-source" title="${escA(t('lsrc.remove.title','Remove this source. It stops watching what it added; nothing already downloaded is touched.'))}" aria-label="${escA(t('lsrc.remove.title','Remove this source. It stops watching what it added; nothing already downloaded is touched.'))}">×</button>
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
        +`<button class="ghost mini" data-k="${escA(r.key)}" data-act="reset-giveup"`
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
      :`⚠ ${t('watch.idxoff','indexing is off, so the watchlist has nothing to match against.')} <button class="ghost mini" data-act="go-indexing-settings">${t('idx.choose','Choose what to index')}</button> ${t('watch.idxoff2','or pick newsgroups in ⚙ settings → Indexing.')}`);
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
        data-ev-change="save-interests"><span><b>${esc(interestLabel(o.key))}</b>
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
  const del=`<button class="ghost mini" title="${escA(t('queue.wf.del.title','Delete this file from the watch folder'))}" data-n="${escA(f.id||f.name)}" data-snd="remove" data-act="delete-watch-file">✕ ${esc(t('queue.wf.del','delete'))}</button>`;
  // `ingested` is the daemon's own answer to "is the release in hand?",
  // which is exactly the question that decides the icon AND whether
  // deleting the file is safe.
  const info=f.ingested;
  let msg, btn=del;
  switch(kind){
    case 'queued':
      msg=t('queue.wf.queued','<b>{name}</b> is already in the queue, so it was not added a second time. Your file is untouched.',{name});
      btn=`<button class="ghost mini" data-act="open-queue-row" data-args="${actArgs(f.nzo_id||'')}">${esc(t('queue.wf.show','show it'))}</button> `+del;
      break;
    case 'done':
      msg=t('queue.wf.done','<b>{name}</b> has already been downloaded, so it was not fetched again. To download it once more, remove its History entry first.',{name});
      btn=f.nzo_id
        ? `<button class="ghost mini" data-act="delete-history" data-args="${actArgs(f.nzo_id)}">${esc(t('queue.wf.forget','remove the History entry'))}</button> `+del
        : del;
      break;
    case 'unsaved':
      msg=t('queue.wf.unsaved','<b>{name}</b> is downloading, but the queue could not be written to disk - your file was kept as the only copy to recover from.',{name});
      btn=`<button class="ghost mini" data-act="save-queue-now">${esc(t('queue.wf.savenow','save the queue now'))}</button>`;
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

// Published for modules that must call this domain without importing it
// back (see runtime.js): keeps this module graph acyclic.
Object.assign(runtime, { watchFailRow });
