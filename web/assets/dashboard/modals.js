// Dashboard module: modals (auto-modularized from web/dashboard.html)
import { appendMarkup, mountMarkup } from '../shared/dom.js';
import { _set_kbdFocusId, hBulkDelete, hSel, kbdFocusId, qBulkDelete, qSel, selAnchor, selAnnounce, selIds, updateSelBar } from './queue-actions.js';
import { refreshWatchStatus } from './watchlist.js';
import { svgIc } from './appearance.js';
import { fit, fmtEta, pollIdxStats, tick } from './charts.js';
import { PC, actArgs, api, busy, css, esc, fmtRate, gbpsToMbps, keyCancel, lastQ, mustOk, num, paused, reportRefusal, rowHost, rowOrder, setHtml, t, tErr, tn, togglePause, unit } from './core.js';
import { LOCALE } from './env.js';
import { inSettings } from './ladder.js';
import { adCancel, announce, nzbModalClose, toast, updVersion } from './upload.js';
import { LAYOUT_MODE, cardLabel, denseFull, dismissLayoutTip, layoutPrefs, moveCard, orderedVisibleCards, provName, uiDense } from './layout.js';
import { pvClose } from './preview.js';
import { escA, loadSettings, setCfg } from './settings.js';
       // row j/k parked on - refocused after a re-render
/** @returns {HTMLTableRowElement[]} */
export function shortcutRows(){
  return /** @type {HTMLTableRowElement[]} */ ([...document.querySelectorAll('#queue tbody tr.qrow, #hist tbody tr.item')]);
}

// A 1 Hz tbody re-render replaces the row the keyboard was standing on;
// focus falls to <body>. Both render paths call this at the end to put
// it back on the same id - and only then, so a click elsewhere wins.
export function restoreKbdFocus(){
  if(kbdFocusId==null||document.activeElement!==document.body) return;
  const r=shortcutRows().find(x=>x.dataset.id===kbdFocusId);
  if(r) r.focus({preventScroll:true});
}

export function kbdMove(dir){
  const rows=shortcutRows(); if(!rows.length) return;
  const cur=/** @type {HTMLTableRowElement|null} */ (document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null);
  let i=rows.indexOf(cur);
  i = i<0 ? (dir>0?0:rows.length-1) : Math.min(rows.length-1,Math.max(0,i+dir));
  rows[i].focus(); _set_kbdFocusId(rows[i].dataset.id);
}

export function kbdToggleSel(){
  const cur=/** @type {HTMLElement|null} */ (document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null);
  if(!cur) return;
  const list=cur.classList.contains('qrow')?'q':'h';
  const s=selIds(list), id=cur.dataset.id, on=!s.has(id);
  if(on) s.add(id); else s.delete(id);
  selAnchor[list]=id; _set_kbdFocusId(id);
  updateSelBar(list); selAnnounce(list);
}

export function kbdDelete(){
  const cur=document.activeElement&&document.activeElement.closest
    ? document.activeElement.closest('#queue tbody tr.qrow, #hist tbody tr.item'):null;
  const list=cur?(cur.classList.contains('qrow')?'q':'h'):(qSel.size?'q':(hSel.size?'h':null));
  if(list==='q'&&qSel.size) qBulkDelete();
  else if(list==='h'&&hSel.size) hBulkDelete();
}

export function shOpenSheet(){
  const b=document.getElementById('shov'); if(!b) return;
  b.classList.add('on');
  modalOpen(document.getElementById('shmodal'));
}

export function shClose(){
  const b=document.getElementById('shov');
  if(!b||!b.classList.contains('on')) return;
  b.classList.remove('on');
  modalClose(document.getElementById('shmodal'));
}

// Space pauses the WHOLE queue, so it sits out a short cooloff after
// the page loads and after the window regains focus. The wrapper takes
// focus on launch and a relaunch lands the page under whatever the user
// is typing into: on 10 Sep 2026 one stray Space paused the queue 1.5 s
// after a deploy and it sat held for 13 h. Three seconds is longer than
// a keystroke that was already in flight and shorter than a person
// arriving to press it on purpose; the navigation keys below are
// harmless and stay unguarded. A keyboard pause also says so in a
// toast, because the keystroke itself leaves nothing on screen to
// explain the held queue.
export const KBD_COOLOFF_MS=3000;

export let kbdQuietUntil=Date.now()+KBD_COOLOFF_MS;

// Open on the machine running the daemon (the normal local setup):
// 'file' = largest media file in the OS player, 'folder' = the dir.
export async function openItem(id, what){
  const j=await api('history',`&name=open&value=${id}&value2=${what}`);
  if(j.status) toast(what==='file'?t('toast.playing','Opening in your player…'):t('toast.folder','Opening folder…'));
  else toast(tErr(j.error)||t('toast.openfail','Could not open.'), true);
}

// Reveal a configured folder (Settings 📂 buttons). The daemon resolves
// the key against its own config - we never send it a path. Opens on the
// machine running the daemon, which is a no-op you can't see if you're
// driving the dashboard from another device.
export async function openDir(key){
  const j=await api('open_dir',`&value=${encodeURIComponent(key)}`);
  if(j.status) toast(t('toast.opening','Opening {p}…',{p:j.path||t('toast.folderword','folder')}));
  else toast(tErr(j.error)||t('toast.dirfail','Could not open that folder.'), true);
}


// ---- Directory browser (Settings "Browse…" buttons) --------------------
// Lists folders on the daemon's machine so a download/watch location can be
// picked off any drive. 'dir' mode picks a folder; 'file' mode picks a file.
export let fsCtx={key:null,mode:'dir',path:'',parent:null};

export const FS_TITLES=()=>({out_dir:t('fs.t.out','Choose the download folder'),watch:t('fs.t.watch','Choose the watch folder'),
  script:t('fs.t.script','Choose the post-processing script'),
  queue_finished_script:t('fs.t.finishscript','Choose the script to run when the queue finishes'),index_db:t('fs.t.db','Choose the index database file'),
  move_completed:t('fs.t.move','Choose where completed downloads go'),
  password_file:t('fs.t.pwfile','Choose the archive passwords file')});

export function fsClose(){ document.getElementById('fsov').classList.remove('on');
  modalClose(document.getElementById('fsmodal')); }

export function fsUp(){ if(fsCtx.parent) fsGo(fsCtx.parent); }

// `key` is a SETTING name (the field is `s_<key>` and the pick is saved
// immediately), or an <input> element for a row in a table, where there
// is no single id and the value is applied by that table's own Apply.
// #19 needed the second form: one per-row folder button per category.
export async function browseDir(key,mode){
  const el = typeof key==='string' ? document.getElementById('s_'+key) : key;
  fsCtx={key:typeof key==='string'?key:null, el, mode:mode||'dir', path:'', parent:null};
  document.getElementById('fstitle').textContent=
    (typeof key==='string'&&FS_TITLES()[key])||t('fs.title','Choose a folder');
  document.getElementById('fschoose').style.display=fsCtx.mode==='file'?'none':'';
  document.getElementById('fsov').classList.add('on');
  modalOpen(document.getElementById('fsmodal'));
  await fsGo((el||{}).value||'');
}

// Join a directory with a child name using the OS separator we can infer
// from the current path (so Windows backslash paths stay backslash).
export function fsJoin(dir,name){ const sep=dir.includes('\\')&&!dir.includes('/')?'\\':'/';
  return dir.endsWith(sep)?dir+name:dir+sep+name; }

export async function fsGo(path){
  const j=await api('fs_list',`&path=${encodeURIComponent(path||'')}&fmode=${fsCtx.mode==='file'?'file':'dir'}`);
  // Roots (Home, drives, mounted volumes) come back even on a failure -
  // render them first so the picker NEVER dead-ends on an unmounted drive
  // or a stale path: the user must always be able to click over to another
  // drive to repoint their download folder.
  mountMarkup(document.getElementById('fsroots'), ((j&&j.roots)||[]).map(r=>
    `<button class="fsroot${r.drive?' drive':''}" data-p="${escA(r.path)}" data-act="fs-go" title="${escA(r.path)}">${r.drive?'💾':'📁'} ${esc(r.name)}</button>`).join(''));
  if(!j || !j.status){
    // Keep whatever navigation the daemon could still offer, and show the
    // reason in the list pane instead of only a transient toast.
    fsCtx.path=(j&&j.path)||fsCtx.path; fsCtx.parent=(j&&j.parent)||null;
    /** @type {HTMLInputElement} */ (document.getElementById('fspath')).value=(j&&j.path)||path||'';
    /** @type {HTMLButtonElement} */ (document.getElementById('fsup')).disabled=!(j&&j.parent);
    // The shown folder does not exist - "Choose this folder" would save a
    // path downloads can never write to. Navigation re-enables it.
    /** @type {HTMLButtonElement} */ (document.getElementById('fschoose')).disabled=true;
    const w=document.getElementById('fswrite'); w.textContent=''; w.className='';
    mountMarkup(document.getElementById('fslist'), `<div class="warn u-p-12px">${esc(tErr(j&&j.error)||t('toast.dirfail','Could not open that folder.'))}</div>`);
    return;
  }
  fsCtx.path=j.path; fsCtx.parent=j.parent;
  /** @type {HTMLInputElement} */ (document.getElementById('fspath')).value=j.path;
  /** @type {HTMLButtonElement} */ (document.getElementById('fsup')).disabled=!j.parent;
  /** @type {HTMLButtonElement} */ (document.getElementById('fschoose')).disabled=false;
  // The daemon fell back to a readable folder because the one we asked for
  // is gone (an unmounted drive, a stale config) - say so once.
  if(j.note) toast(j.note);
  const w=document.getElementById('fswrite');
  if(fsCtx.mode==='file'){ w.textContent=''; w.className=''; }
  else { w.textContent=j.writable?'✓ '+t('fs.writable','writable'):'⚠ '+t('fs.readonly','not writable: downloads would fail here');
    w.className=j.writable?'ok':'warn'; }
  const list=document.getElementById('fslist');
  if(!(j.entries||[]).length){ mountMarkup(list, `<div class="dim u-p-12px">${t('fs.empty','empty folder')}</div>`); return; }
  mountMarkup(list, j.entries.map(e=>{
    // data-* + dataset, NOT an inline JS string literal: attribute values are
    // HTML-entity-decoded BEFORE the handler is compiled as JS, so escA's
    // &#39; turns back into a real quote and a filename containing an
    // apostrophe broke out of the string and ran as code. Folder names come
    // from disk and a job's folder name comes from an attacker-supplied NZB.
    const child=escA(fsJoin(j.path,e.name));
    if(e.dir) return `<button class="fsentry" data-p="${child}" data-act="fs-go">📁 ${esc(e.name)}</button>`;
    return `<button class="fsentry file" data-p="${child}" data-act="fs-pick">📄 ${esc(e.name)}</button>`;
  }).join(''));
  list.scrollTop=0;
}

export async function fsNewFolder(){
  // Asked OVER the open directory browser - the one stacked case, and
  // why the Escape chain lets the ask stop it. See askText().
  const name=await askText({text:t('prompt.newfolder','New folder name (created inside the current folder):')});
  if(!name) return;
  const j=await api('fs_mkdir',`&path=${encodeURIComponent(fsCtx.path)}&value=${encodeURIComponent(name)}`);
  if(j.status){ toast(t('toast.created','Created {p}',{p:name})); fsGo(fsCtx.path); }
  else toast(tErr(j.error)||t('toast.mkdirfail','Could not create that folder.'),true);
}

export async function fsApply(path){
  const el=fsCtx.el||document.getElementById('s_'+fsCtx.key);
  // The post-processing setting holds an ordered CHAIN, comma-separated
  // (TODO 192), so browsing to a second script must ADD a link rather
  // than throw the first one away. Every other picker replaces, which is
  // what "choose this folder" means.
  const chain = fsCtx.key==='script' && el && el.value.trim();
  const val = chain ? el.value.trim().replace(/,\s*$/,'')+','+path : path;
  const prev = el ? el.value : '';
  const key = fsCtx.key;
  if(el) el.value=val;
  // The sheet closes BEFORE the save is awaited, deliberately: #fsov sits
  // at z-index 70 over a 55%-black blurred backdrop and #toast at 60, so a
  // refusal reported while the picker is still up would be unreadable
  // behind it - the one thing the person needs to read. fsCtx is captured
  // above because fsClose() leaves it for the next open.
  fsClose();
  // A row in a table has no setting of its own - its Apply writes the
  // whole list - so only the keyed form saves here.
  if(key){
    // setCfg answers false on a refused save and has already toasted the
    // daemon's reason. "Set to X" over the top of that would name a path
    // the daemon never took, and the field would keep showing it: a
    // control that failed must snap back, not lie (review finding F-18). The
    // restore is explicit rather than left to the refusal path's own
    // loadSettings(), which skips whichever field has focus.
    if(!await setCfg(key,val)){ if(el) el.value=prev; return; }
  }
  toast(t('toast.setto','Set to {p}',{p:val}));
}

export function fsChoose(){ if(fsCtx.mode!=='file') fsApply(fsCtx.path); }
  // pick current folder
export function fsPick(path){ fsApply(path); }
                              // pick a file

// ---- Find newsgroups: browse/search the server's full group list ----
// The daemon caches LIST ACTIVE (+ descriptions where the server has
// them) in groups.tsv; the first open kicks that fetch and we poll
// until it lands. Search matches names, descriptions and synonyms
// (typing "auto" also finds motorsports/cars groups), so discovery
// works without knowing usenet naming conventions.
export const GB_CATS=['all','_new','movies','tv','music','books','comics','games','software','anime','sports','adult','other'];

export const GB_CAT_EN={all:'All',movies:'Movies',tv:'TV',music:'Music',books:'Books',comics:'Comics',
  games:'Games',software:'Software',anime:'Anime',sports:'Sports & motors',adult:'Adult',other:'Other'};

// Literal full-key t() calls, one per category, read at render time. The
// keys used to be assembled (`grp.cat.`+c), which i18n's extractor cannot
// see; keeping the English defaults here in step with GB_CAT_EN means a
// chip renders the same words whether the catalogue has the locale or not.
const GB_CAT_LABEL={
  all:()=>t('grp.cat.all','All'),
  _new:()=>t('grp.chip.new','Newly added'),
  movies:()=>t('grp.cat.movies','Movies'),
  tv:()=>t('grp.cat.tv','TV'),
  music:()=>t('grp.cat.music','Music'),
  books:()=>t('grp.cat.books','Books'),
  comics:()=>t('grp.cat.comics','Comics'),
  games:()=>t('grp.cat.games','Games'),
  software:()=>t('grp.cat.software','Software'),
  anime:()=>t('grp.cat.anime','Anime'),
  sports:()=>t('grp.cat.sports','Sports & motors'),
  adult:()=>t('grp.cat.adult','Adult'),
  other:()=>t('grp.cat.other','Other'),
};

// '_new' is a filter chip, not a server category: first_seen within 30
// days (daily refetches diff the server's list, so newly created groups
// surface here and via the remembered-search notices below).
export let gbSt={cat:'all',offset:0,total:0,timer:null,poll:null,
  // Active column ordering, shared by the sort select and the clickable
  // column headers so the two never disagree.
  sortKey:'posts',dir:'desc',detPoll:null};

export function gbCatLabel(c){ const f=GB_CAT_LABEL[c]; return f?f():(GB_CAT_EN[c]||c); }

// Remembered searches (browser-local): every text you search here is
// kept (deduped, capped) and re-checked against the newly-added set on
// each open - the notice strip says which of your searches new groups
// match. Clear a term by clicking it and emptying the box.
export function gbPast(){ try{ return JSON.parse(localStorage.nzbfastGbSearches||'[]'); }catch(_){ return []; } }

export function gbRemember(q){
  if(!q || q.length<2) return;
  const l=[q, ...gbPast().filter(x=>x!==q)].slice(0,15);
  localStorage.nzbfastGbSearches=JSON.stringify(l);
}

export async function gbNotices(){
  const el=document.getElementById('gbnotice');
  el.classList.remove('on'); el.replaceChildren();
  const past=gbPast(); if(!past.length) return;
  const probe=await api('groups','&new=1&limit=1');
  if(!probe.status || !(probe.new_total>0)) return;
  const hits=[];
  for(const q of past.slice(0,10)){
    const j=await api('groups',`&new=1&q=${encodeURIComponent(q)}&limit=1`);
    if(j.status && j.total>0) hits.push([q,j.total]);
  }
  if(!hits.length) return;
  mountMarkup(el, esc(t('grp.notice','New groups match your earlier searches:'))+' '+
    hits.map(([q,n])=>`<button class="mini ghost" data-q="${escA(q)}" data-act="group-jump">${esc(q)} (${n})</button>`).join(' '));
  el.classList.add('on');
}

export function gbJump(q){
  /** @type {HTMLInputElement} */ (document.getElementById('gbq')).value=q;
  gbCat('_new');
}

export function openGroupBrowser(){
  document.getElementById('gbov').classList.add('on');
  mountMarkup(document.getElementById('gbcats'), GB_CATS.map(c=>
    `<button class="gbcat${gbSt.cat===c?' on':''}" data-c="${c}" data-act="group-category">${esc(gbCatLabel(c))}</button>`).join(''));
  modalOpen(document.getElementById('gbmodal'), document.getElementById('gbq'));
  gbLoad(0);
  gbNotices();
}

export function gbClose(){ document.getElementById('gbov').classList.remove('on');
  modalClose(document.getElementById('gbmodal'));
  clearTimeout(gbSt.poll); gbSt.poll=null; }

export function gbCat(c){ gbSt.cat=c;
  /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.gbcat')]).forEach(b=>b.classList.toggle('on',b.dataset.c===c));
  gbLoad(0); }

export function gbTyped(){ clearTimeout(gbSt.timer); gbSt.timer=setTimeout(()=>gbLoad(0),250); }

export const gbLang=()=>document.documentElement.lang||'en';

export const gbFmt=n=>new Intl.NumberFormat(gbLang(),
  {notation:'compact',maximumFractionDigits:1}).format(n);

export const gbNum=n=>new Intl.NumberFormat(gbLang()).format(n);

export function gbSubs(){ const el=/** @type {HTMLInputElement|null} */ (document.getElementById('s_index_groups'));
  return ((el&&el.value)||'')
  .split(',').map(s=>s.trim()).filter(Boolean); }

export function gbAgo(secs){
  if(secs<90*60) return t('grp.age.recent','just now');
  if(secs<48*3600) return t('grp.age.hours','{n} h ago',{n:Math.round(secs/3600)});
  return t('grp.age.days','{n} d ago',{n:Math.round(secs/86400)});
}

// Byte sizes never follow the bits/bytes toggle - that setting is about
// SPEEDS. Sizes are always bytes (see rateParts/fmtRate for the split).
// fmtGB, not fmtRate: these are byte SIZES, which never follow the
// bits/bytes display toggle - that setting is about speeds.
export const gbBytes=n=>(n===null||n===undefined||n===0)?null:fmtGB(n);

// "3 d ago" style age from a unix timestamp, or null when we have none.
export function gbAge(ts){
  if(!ts) return null;
  const s=Math.max(0,Date.now()/1000-ts);
  if(s<3600) return t('grp.age.recent','just now');
  if(s<48*3600) return t('grp.age.hours','{n} h ago',{n:Math.round(s/3600)});
  if(s<365*86400) return t('grp.age.days','{n} d ago',{n:Math.round(s/86400)});
  return t('grp.age.years','{n} y ago',{n:(s/(365*86400)).toFixed(1)});
}

export function gbRate(v){
  if(v===null||v===undefined||v<=0) return null;
  return v>=1 ? t('grp.perday','{n}/day',{n:gbFmt(Math.round(v))})
              : t('grp.perweek','{n}/week',{n:gbFmt(Math.round(v*7))});
}

// Short labels for the row chip; the filter dropdown keeps the longer,
// more explanatory wording.
export const GB_KIND_LABEL=()=>({video:t('grp.k.video','Video'),audio:t('grp.kk.audio','Audio'),
  books:t('grp.k.books','Books'),images:t('grp.k.images','Pictures'),
  packed:t('grp.kk.packed','Packed'),other:t('grp.kk.other','Scrambled')});

// How much data a group actually carries, per day: two measured
// quantities multiplied. This replaced an "estimated total held" column
// that multiplied the average article size by the server's high-low
// article range - that range counts long-expired article NUMBERS, not
// articles that still exist, so it read 62,000 TB for a single group and
// was not defensible. Volume per day is honest and is what you actually
// compare groups on.
export const gbVol=g=>(g.per_day&&g.avg_bytes)?fmtGB(g.per_day*g.avg_bytes):null;

// A measured cell we do not have yet: a dash, dimmed. Showing 0 would be
// a lie, and sorting already keeps unsampled groups off the top.
export const gbCell=(cls,val,title)=>`<span class="gbnum ${cls}${val===null?' none':''}"${
  title&&val!==null?` title="${escA(title)}"`:''}>${val===null?'-':esc(val)}</span>`;

export function gbRow(g){
  const sub=gbSubs().includes(g.name);
  const kind=g.kind?`<span class="gbkind ${esc(g.kind)}">${esc(GB_KIND_LABEL()[g.kind]||g.kind)}</span>`
    :`<span class="gbcatlbl">${esc(gbCatLabel(g.cat))}</span>`;
  return `<div class="gbrow" id="gbr-${gbId(g.name)}">
    <div data-s="min-width:0" role="button" tabindex="0" data-g="${escA(g.name)}"
      data-act="group-detail" data-ev-keydown="group-detail-key">
      <div class="gbname">${esc(g.name)}${g.new?`<span class="gbnew">${t('grp.new','NEW')}</span>`:''}${
    g.status==='m'?`<span class="gbstat" title="${escA(t('grp.moderated.title','Moderated: posts are approved by a moderator'))}">${t('grp.moderated','moderated')}</span>`
    :g.status==='n'?`<span class="gbstat" title="${escA(t('grp.readonly.title','Read-only: this server does not accept posts here'))}">${t('grp.readonly','read-only')}</span>`:''}</div>${g.desc?`<div class="gbdesc">${esc(g.desc)}</div>`:''}</div>
    <span class="col-cat">${kind}</span>
    ${gbCell('col-size',gbVol(g)?t('grp.perday.vol','{s}/day',{s:gbVol(g)}):null,
      t('grp.vol.title','Average post size multiplied by the measured posting rate'))}
    ${gbCell('col-avg',gbBytes(g.avg_bytes))}
    ${gbCell('col-act',gbRate(g.per_day))}
    ${gbCell('col-posts',gbAge(g.last_post))}
    <button class="mini${sub?'':' ghost'}" data-g="${escA(g.name)}" data-act="group-toggle">${sub?t('grp.scanning','✓ Scanning'):t('grp.add','+ Add')}</button></div>`;
}

// Element ids from group names: names contain dots and plenty else that
// is not id-safe, so index by position in the rendered page instead.
export const gbIds=new Map();

export function gbId(name){
  if(!gbIds.has(name)) gbIds.set(name,gbIds.size);
  return gbIds.get(name);
}

// The column header. Clicking a heading sorts by it; clicking the active
// one flips direction.
export function gbHead(){
  const col=(cls,key,def,sort)=>sort
    ? `<span class="${cls}"><button class="${gbSt.sortKey===sort?'on':''}" data-s="${sort}"
        data-act="group-sort">${esc(t(key,def))}${gbSt.sortKey===sort?(gbSt.dir==='desc'?' ↓':' ↑'):''}</button></span>`
    : `<span class="${cls}">${esc(t(key,def))}</span>`;
  return `<div class="gbhead">
    <span class="lead">${esc(t('grp.h.group','Group'))}</span>
    ${col('col-cat','grp.h.kind','Content','')}
    ${col('col-size','grp.h.vol','Volume','size')}
    ${col('col-avg','grp.h.avg','Post size','avgsize')}
    ${col('col-act','grp.h.act','Rate','activity')}
    ${col('col-posts','grp.h.last','Last post','fresh')}
    <span></span></div>`;
}

export function gbSortBy(s){
  if(!s) return;
  if(gbSt.sortKey===s) gbSt.dir=gbSt.dir==='desc'?'asc':'desc';
  else { gbSt.sortKey=s; gbSt.dir='desc'; }
  // Keep the select in step when the click maps onto one of its options.
  const sel=/** @type {HTMLSelectElement} */ (document.getElementById('gbsort'));
  const want=s==='posts'?(gbSt.dir==='desc'?'posts':'posts_asc'):s;
  if([...sel.options].some(o=>o.value===want)) sel.value=want;
  gbLoad(0);
}

// Expand one group: show what a sample of its newest articles says it
// carries. Requests a sample if we have none, and polls while it runs.
export async function gbDetail(name){
  const row=document.getElementById('gbr-'+gbId(name));
  if(!row) return;
  const open=row.querySelector('.gbdet');
  if(open){ open.remove(); row.classList.remove('open'); clearTimeout(gbSt.detPoll); return; }
  document.querySelectorAll('.gbdet').forEach(e=>e.remove());
  document.querySelectorAll('.gbrow.open').forEach(e=>e.classList.remove('open'));
  row.classList.add('open');
  const box=document.createElement('div');
  box.className='gbdet';
  mountMarkup(box, `<span class="dim">${esc(t('grp.det.sampling','Looking at this group’s newest posts…'))}</span>`);
  row.appendChild(box);
  gbDetailPoll(name,box,0);
}

export async function gbDetailPoll(name,box,tries){
  clearTimeout(gbSt.detPoll);
  const j=await api('group_sample',`&group=${encodeURIComponent(name)}`);
  if(!box.isConnected) return;
  if(!j.status){
    mountMarkup(box, `<span class="bad">${esc(tErr(j.error)||j.error||t('err.rejected','rejected'))}</span>`);
    return;
  }
  if(j.sample_n===undefined){
    // Still sampling. Give up politely rather than polling forever.
    if(tries>20){
      mountMarkup(box, `<span class="dim">${esc(t('grp.det.slow','That is taking a while. The server may be busy - try again shortly.'))}</span>`);
      return;
    }
    gbSt.detPoll=setTimeout(()=>gbDetailPoll(name,box,tries+1),1500);
    return;
  }
  if(!j.sample_n){
    mountMarkup(box, `<span class="dim">${esc(t('grp.det.empty','Your server carries no articles for this group.'))}</span>`);
    return;
  }
  const L=GB_KIND_LABEL();
  const total=(j.mix||[]).reduce((a,m)=>a+m.n,0)||1;
  const mix=(j.mix||[]).filter(m=>m.n>0);
  const dl=(k,d,v)=>`<div><dt>${esc(k)}</dt><dd title="${escA(d||'')}">${esc(v)}</dd></div>`;
  mountMarkup(box, `<dl>
      ${dl(t('grp.h.vol','Volume'),t('grp.vol.title','Average post size multiplied by the measured posting rate'),(j.per_day&&j.avg_bytes)?t('grp.perday.vol','{s}/day',{s:fmtGB(j.per_day*j.avg_bytes)}):'-')}
      ${dl(t('grp.h.avg','Post size'),'',gbBytes(j.avg_bytes)||'-')}
      ${dl(t('grp.h.act','Rate'),'',gbRate(j.per_day)||t('grp.det.norate','not enough data'))}
      ${dl(t('grp.h.last','Last post'),'',gbAge(j.last_post)||'-')}
      ${dl(t('grp.det.sample','Sampled'),'',t('grp.det.samplen','{n} newest posts',{n:gbNum(j.sample_n)}))}
    </dl>
    <div class="gbmix">${mix.map(m=>`<i class="${esc(m.kind)}" data-s="width:${(m.n/total*100).toFixed(1)}%"></i>`).join('')}</div>
    <div class="gbmixkey">${mix.map(m=>`<span><b>${esc(L[m.kind]||m.kind)}</b> ${Math.round(m.n/total*100)}%</span>`).join('')}</div>
    ${(j.samples||[]).length?`<div data-s="margin-top:9px">
      <div data-s="font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:.04em;opacity:.75">${esc(t('grp.det.newest','Newest posts'))}</div>
      <div class="gbname" data-s="margin-top:3px;opacity:.85;line-height:1.7">${
        j.samples.map(s=>esc(s)).join('<br>')}</div></div>`:''}
    <div class="u-mt-8px"><button class="ghost mini" data-g="${escA(name)}"
      data-act="group-resample">${esc(t('grp.det.resample','Look again'))}</button>
      <!-- GH #76: the hand-off. Everything above is what the SERVER
           holds for this group; this is what WE indexed out of it, and
           until now there was no way from one to the other but typing
           the name into the wall's search box, where it is not even a
           filter. The wall reads the name off the hash (#group=) and
           lands with the filter already on.

           Only for a group on the scan list, and that is not tidiness:
           a group we have never scanned has nothing indexed BY
           CONSTRUCTION, so the link would land every time on an empty
           wall that reads as a broken filter rather than as "you do not
           scan this group". The + Add button on the row is the honest
           next step there, and it is already sitting beside it. -->
      ${gbSubs().includes(name)?`<a class="ghost mini" data-s="text-decoration:none;margin-inline-start:6px"
        href="/wall#group=${escA(encodeURIComponent(name))}"
        title="${escA(t('grp.det.browse.title','Open the wall showing only the releases we have indexed from this group'))}"
        >${esc(t('grp.det.browse','Indexed releases'))}</a>`:''}</div>`);
}

export async function gbResample(name,btn){
  await busy(btn,t('busy.checking','Checking…'),async()=>{
    mustOk(await api('group_sample',`&group=${encodeURIComponent(name)}&refresh=1`));
    const row=document.getElementById('gbr-'+gbId(name));
    const box=row&&row.querySelector('.gbdet');
    if(box) gbDetailPoll(name,box,0);
  });
}

// The filter/search state as a query string - one builder so the list and
// the bulk-add act on exactly the same set (a mismatch there would add
// groups the user never saw).
export function gbQS(){
  const q=/** @type {HTMLInputElement} */ (document.getElementById('gbq')).value.trim();
  const ck=id=>/** @type {HTMLInputElement|null} */ (document.getElementById(id))?.checked;
  const val=id=>{ const e=/** @type {HTMLInputElement|null} */ (document.getElementById(id)); return (e&&e.value)||''; };
  const cat=(gbSt.cat==='all'||gbSt.cat==='_new')?'':gbSt.cat;
  return `&q=${encodeURIComponent(q)}${gbSt.cat==='_new'?'&new=1':''}&cat=${cat}`
    +(ck('gbBin')?'&bin=1':'')+(ck('gbBig')?'&minposts=1000':'')+(ck('gbMine')?'&sub=1':'')
    +(ck('gbLive')?'&activedays=90':'')
    +(val('gbKind')?`&kind=${encodeURIComponent(val('gbKind'))}`:'');
}

export async function gbLoad(offset){
  clearTimeout(gbSt.poll); gbSt.poll=null;
  gbSt.offset=offset;
  const q=/** @type {HTMLInputElement} */ (document.getElementById('gbq')).value.trim();
  const sv=/** @type {HTMLSelectElement} */ (document.getElementById('gbsort')).value;
  // The select carries direction inside its value for the two orderings
  // that read better as a pair ("most posts" / "fewest posts"); the rest
  // take their direction from the column header state.
  let sort,dir;
  if(sv==='posts'){ sort='posts'; dir='desc'; }
  else if(sv==='posts_asc'){ sort='posts'; dir='asc'; }
  else if(sv==='name'){ sort='name'; dir='asc'; }
  else if(sv==='name_desc'){ sort='name'; dir='desc'; }
  else { sort=sv; dir=(gbSt.sortKey===sv?gbSt.dir:'desc'); }
  gbSt.sortKey=sort; gbSt.dir=dir;
  const j=await api('groups',gbQS()+`&sort=${sort}&dir=${dir}&offset=${offset}&limit=60`);
  if(offset===0) gbRemember(q);
  const list=document.getElementById('gblist'), info=document.getElementById('gbinfo');
  if(!j.status){ toast(tErr(j.error)||t('err.rejected','rejected'),true); return; }
  gbSt.total=j.total||0;
  if(!j.count){
    // No catalogue yet: the daemon is fetching it (or the fetch died).
    if(j.fetching){
      mountMarkup(list, `<div class="dim u-p-18px">${t('grp.fetching','Fetching the group list from your server… the first time takes a few seconds.')}</div>`);
      info.textContent='';
      gbSt.poll=setTimeout(()=>gbLoad(0),1500);
    } else {
      mountMarkup(list, `<div class="dim u-p-18px">${j.error?esc(tErr(j.error)||j.error):t('grp.none','No groups match.')}</div>`);
      info.textContent='';
    }
    return;
  }
  const rows=(j.groups||[]).map(gbRow).join('');
  const more=offset+ (j.groups||[]).length < gbSt.total
    ? `<div data-s="padding:8px;text-align:center"><button class="ghost" data-act="group-load-more" data-args="${actArgs(offset+(j.groups||[]).length)}">${t('grp.more','Show more')}</button></div>`:'';
  // The content and "still active" filters can only see groups we have
  // profiled, so a short list needs explaining or it reads as a bug.
  const kindEl=/** @type {HTMLSelectElement|null} */ (document.getElementById('gbKind'));
  const liveEl=/** @type {HTMLInputElement|null} */ (document.getElementById('gbLive'));
  const filtered=(kindEl&&kindEl.value)||(liveEl&&liveEl.checked);
  const none=filtered
    ? `<div class="dim u-p-18px">${t('grp.none.unprofiled',
        'No matches among the {n} groups profiled so far. These filters only see groups whose posts we have looked at, and more are profiled in the background while the app is idle.',
        {n:gbNum(j.sampled||0)})}</div>`
    : `<div class="dim u-p-18px">${t('grp.none','No groups match.')}</div>`;
  if(offset===0){ mountMarkup(list, gbHead()+(rows||none)+more); list.scrollTop=0; }
  else {
    // "Show more" appends: replace the old button with the new rows.
    list.lastElementChild?.remove();
    appendMarkup(list,rows+more);
  }
  const age=j.fetched_at?gbAgo(Math.max(0,Date.now()/1000-j.fetched_at)):'';
  info.textContent=t('grp.info','{n} matching · {c} groups on your server',{n:gbNum(gbSt.total),c:gbNum(j.count||0)})
    +(age?` · ${t('grp.fetched','list fetched {t}',{t:age})}`:'')
    +(j.sampled?` · ${t('grp.profiled','{n} profiled',{n:gbNum(j.sampled)})}`:'')
    +(j.fetching?` · ${t('grp.refreshing','refreshing…')}`:'');
}

export async function gbToggle(btn){
  const name=btn.dataset.g;
  let subs=gbSubs();
  const adding=!subs.includes(name);
  subs=adding?subs.concat([name]):subs.filter(g=>g!==name);
  const el=/** @type {HTMLInputElement|null} */ (document.getElementById('s_index_groups'));
  if(el) el.value=subs.join(', ');
  if(await setCfg('index_groups',subs.join(', '))){
    btn.classList.toggle('ghost',!adding);
    btn.textContent=adding?t('grp.scanning','✓ Scanning'):t('grp.add','+ Add');
  }
}

// Bulk subscribe everything matching the current query. The daemon caps
// it and refuses an unfiltered add, so a stray "*" cannot enqueue the
// whole server; we still confirm, because this rewrites the scan list.
export async function gbAddMatching(btn){
  const n=gbSt.total;
  if(!n){ toast(t('grp.none','No groups match.')); return; }
  // GH #86: it used to confirm, "because this rewrites the scan list".
  // Rewriting the scan list is precisely what makes it undoable: the
  // list is ONE config string, so the whole of the previous state fits
  // in a local, and putting it back is one setCfg. So this acts and
  // hands the way back to the toast instead of asking first.
  //
  // Captured BEFORE the add and off the same field gbToggle writes, so
  // the undo restores what the user had rather than what the daemon
  // ended up with (it caps, and it refuses an unfiltered add, so those
  // are not the same list). If the field is not on the page there is
  // nothing trustworthy to put back and no undo is offered - writing a
  // guessed-at empty string over someone's scan list would be the
  // irreversible silent action this whole exercise exists to avoid.
  const el=/** @type {HTMLInputElement|null} */ (document.getElementById('s_index_groups'));
  const before=el?gbSubs().join(', '):null;
  await busy(btn,t('busy.saving','Saving…'), async()=>{
    const j=await api('groups_add_matching',gbQS());
    if(!j.status){ toast(tErr(j.error)||j.error||t('err.rejected','rejected'),true); return; }
    if(j.warning) toast(j.warning,true);
    // A capped add still has an undo, and wants it more: it is the case
    // where what landed is least like what was asked for.
    const undo=(before===null||!j.added) ? null : {
      label:t('toast.undo','Undo'),
      fn:async()=>{
        const e2=/** @type {HTMLInputElement|null} */ (document.getElementById('s_index_groups'));
        if(e2) e2.value=before;
        // setCfg reloads Settings and toasts "Saved." itself; this line
        // lands after it and is the one the user needs to read.
        if(await setCfg('index_groups',before)){
          toast(t('toast.grpundone','Scan list put back the way it was.'));
          gbLoad(0);
        }
      }};
    toast(j.capped
      ? t('grp.addall.capped','Added {n} groups (capped; narrow the search and repeat for the rest).',{n:gbNum(j.added)})
      : t('grp.addall.done','Added {n} groups.',{n:gbNum(j.added)}), false, undo);
    loadSettings(); gbLoad(0);
  });
}

export async function gbRefresh(btn){ await busy(btn,t('busy.checking','Checking…'), async()=>{
  mustOk(await api('groups_refresh'));
  gbLoad(0);
}); }


// Queue-row counterpart of changeCat: same prompt, but the per-row
// change_cat arm that the bulk selector already uses.
export async function queueCat(id){
  const cats=((await api('get_cats')).categories||[]).filter(c=>c!=='*');
  const cat=await askText({text:t('prompt.cat',"Move to category - the files move to that category's folder.\nExisting: {cats}\n(leave empty for no category)",{cats:cats.join(', ')||t('drawer.nocat','none')}), options:cats});
  if(cat===null) return;
  const j=await api('change_cat',`&value=${encodeURIComponent(id)}&value2=${encodeURIComponent(cat.trim())}`);
  if(j.status){ toast(t('toast.catchanged','Category changed.')); tick(); }
  else toast(tErr(j.error)||t('toast.catfail','Move failed.'), true);
}

export async function changeCat(id){
  const cats=((await api('get_cats')).categories||[]).filter(c=>c!=='*');
  // The list goes to the field as well as into the sentence: the
  // sentence already had to name the existing categories, and a
  // suggestion list is the same fact where it can be acted on rather
  // than retyped. `null` alone is the cancel here - "" is a real answer
  // meaning no category at all - which is why askText keeps prompt()'s
  // two outcomes rather than collapsing them to a falsy test.
  const cat=await askText({text:t('prompt.cat',"Move to category - the files move to that category's folder.\nExisting: {cats}\n(leave empty for no category)",{cats:cats.join(', ')||t('drawer.nocat','none')}), options:cats});
  if(cat===null) return;
  const j=await api('history',`&name=set_cat&value=${id}&value2=${encodeURIComponent(cat.trim())}`);
  // A TV-filed job relabels without moving (its files share a season
  // folder); the daemon says so in `note`, and the toast must not claim
  // a move that never happened.
  if(j.status){
    // `moved` is null on the two no-op paths - the category was already the
    // requested one, or the destination resolved to the current folder. The
    // note covers the TV-filed case; otherwise only claim a move when one
    // actually happened, since "Moved to its new folder" over an unchanged
    // folder is the kind of small lie that costs someone a search.
    toast(j.note ? t('toast.catlabeled','Category changed - the files stayed in their shared TV folder.')
        : j.moved ? t('toast.movedto','Moved to {p}.',{p:j.path||t('toast.newfolderword','its new folder')})
                  : t('toast.catchanged','Category changed.'));
    tick();
  }
  else toast(tErr(j.error)||t('toast.catfail','Move failed.'), true);
}

// ---- Modal focus: trap while open, hand it back on close ---------------
// Four overlays sit on top of the page (folder browser, container update,
// group browser, manual) plus the terminal "stopped" box. They already
// take the mouse's attention with a backdrop; without this they took none
// of the keyboard's - Tab walked straight out into the dashboard behind
// them, and closing one left focus on <body>, which is the start of the
// document, so a keyboard user was returned to the top of the page every
// time they cancelled a Browse.
export const FOCUSABLE='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';

export const _modalPrev=new WeakMap(), _modalTrap=new WeakMap();

export function modalFocusables(box){
  return [...box.querySelectorAll(FOCUSABLE)].filter(el=>el.offsetParent!==null||el.tagName==='IFRAME');
}

export function modalOpen(box, first){
  if(!box || _modalTrap.has(box)) return;
  _modalPrev.set(box, document.activeElement);
  const trap=e=>{
    if(e.key!=='Tab') return;
    const f=modalFocusables(box); if(!f.length) return;
    const a=f[0], z=f[f.length-1];
    if(e.shiftKey && (document.activeElement===a||!box.contains(document.activeElement))){
      e.preventDefault(); z.focus();
    } else if(!e.shiftKey && document.activeElement===z){ e.preventDefault(); a.focus(); }
  };
  _modalTrap.set(box, trap);
  box.addEventListener('keydown', trap);
  const to=first||modalFocusables(box)[0]||box;
  if(to===box && !box.hasAttribute('tabindex')) box.tabIndex=-1;
  try{ to.focus(); }catch(_){}
}

export function modalClose(box){
  if(!box) return;
  const trap=_modalTrap.get(box);
  if(!trap) return;
  box.removeEventListener('keydown', trap); _modalTrap.delete(box);
  const prev=_modalPrev.get(box); _modalPrev.delete(box);
  if(prev && document.contains(prev) && prev!==document.body){ try{ prev.focus(); }catch(_){} }
}


// ---- GH #86: askText(), the in-page replacement for window.prompt() ---
//
// WHY THIS EXISTS AT ALL, and why it is not a taste question. An embedded
// webview and a kiosk browser REFUSE `prompt()`: it returns null without
// drawing anything, so the handler behind it silently does nothing and
// the user is given no word for it. That is the same failure `#keymodal`
// was built for (its comment records the page sitting on "connecting"
// with twelve empty cards and no way in), and five callers here were
// still on the old road: the speed limit, an archive password, a new
// folder name, the category move and the SABnzbd/NZBGet import path.
//
// Same SHAPE as `prompt()` on purpose, so each call site keeps the test
// it already had: resolves to the typed string, or to `null` when the
// user backs out. The distinction is load-bearing at one of them -
// `changeCat` reads an empty string as "no category" and only `null` as
// "changed my mind" - so an "" that meant cancel would move files.
//
// No heading: the question is the label, exactly as it was in the dialog
// this replaces. That is what let all five shipped strings, and their 27
// translations, carry over untouched.
export let askCtx=null;

export function askText(opt){
  return new Promise(resolve=>{
    // A second ask while one is up answers the first as CANCELLED rather
    // than dropping its promise on the floor. An await that never
    // settles is a handler stopped halfway with nothing said, which is
    // the very failure this function exists to remove.
    askSettle(null);
    askCtx={resolve};
    const box=document.getElementById('asktext');
    box.textContent='';
    // One node per line, and textContent throughout: these questions
    // carry category names, filesystem paths and a daemon's own
    // sentences, none of which is ours.
    for(const line of String(opt.text||'').split('\n')){
      const d=document.createElement('div');
      d.className='askline'; d.textContent=line;
      box.appendChild(d);
    }
    const inp=/** @type {HTMLInputElement} */ (document.getElementById('askin'));
    inp.type=opt.password?'password':'text';
    inp.value=opt.value||'';
    const dl=document.getElementById('askopts');
    dl.textContent='';
    for(const o of opt.options||[]){
      const e=document.createElement('option'); e.value=o; dl.appendChild(e);
    }
    document.getElementById('askov').classList.add('on');
    modalOpen(document.getElementById('askmodal'), inp);
    inp.select();
  });
}

// The one exit. Every way out of the dialog - OK, Cancel, the backdrop,
// Escape - comes through here, so the promise cannot be left unsettled
// by a route somebody adds later. Returns whether there was anything to
// settle, which is what makes the Escape chain below able to stop.
export function askSettle(v){
  const c=askCtx; askCtx=null;
  if(!c) return false;
  document.getElementById('askov').classList.remove('on');
  modalClose(document.getElementById('askmodal'));
  // Blanked on the way out, for the archive-password caller: a secret
  // left in the DOM outlives the dialog it was typed into, and the next
  // question would open showing it.
  /** @type {HTMLInputElement} */ (document.getElementById('askin')).value='';
  c.resolve(v);
  return true;
}

export function askOk(){ askSettle(/** @type {HTMLInputElement} */ (document.getElementById('askin')).value); }

export function askCancel(){ return askSettle(null); }


// ---- GH #86 row 19: askImport(), the SABnzbd / NZBGet import preview --
//
// `confirm.import` was never a confirm. It is a PREVIEW - "found this
// file, it holds these servers and these categories, shall I" - and the
// modal audit's verdict was that the complaint applies to its SHAPE
// rather than to its existence: the import writes server rows into
// somebody's settings, so it still has to be agreed to and nothing here
// makes it happen with one fewer deliberate act.
//
// Two things were wrong with the shape and only one of them is taste.
// A native confirm() is REFUSED by embedded webviews and kiosk browsers:
// it returns false with nothing drawn, so on those clients the import
// silently never happened - the failure #keymodal and askText() above
// exist for, and the same argument notePauseCost() carries at its own
// site, that a confirm is a second way for the action to not happen.
// And the `\n` layout it was doing the panel's job with had already
// stopped working for most of the world: 21 of the 27 catalogues carry
// no newline at all in their translation of that string.
//
// Same two outcomes as the confirm it replaces, kept distinct: resolves
// TRUE for Import, FALSE for every way of saying not now (Cancel, ✕, the
// backdrop, Escape). False is per-candidate exactly as `continue` was, so
// a machine carrying both a SABnzbd and an NZBGet config is still asked
// about each one.
export let impCtx=null;

export function askImport(c){
  return new Promise(resolve=>{
    // A second preview while one is up answers the first as DECLINED
    // rather than dropping its promise on the floor. An await that never
    // settles stops the import loop halfway with nothing said, which is
    // the very failure this panel exists to remove. Same rule, and the
    // same reason, as askText().
    impSettle(false);
    impCtx={resolve};
    const kind=c.kind==='sabnzbd'?'SABnzbd':'NZBGet';
    document.getElementById('imptitle').textContent=t('imp.title','Found a {kind} configuration',{kind});
    // textContent throughout: the path, the hostnames and the category
    // names are the other program's, not ours.
    document.getElementById('imppath').textContent=c.path||'';
    const srvs=c.servers||[];
    document.getElementById('impsrvn').textContent=t('imp.servers','{n} server(s)',{n:srvs.length});
    const list=document.getElementById('impsrvs'); list.textContent='';
    for(const sv of srvs){
      const d=document.createElement('div');
      d.textContent=sv.host||''; d.title=sv.host||'';
      list.appendChild(d);
    }
    // #17: categories come over too, and they are the half that decides
    // whether Sonarr and Radarr will talk to us at all - they validate
    // their configured category against our list and refuse to connect
    // when it is missing. So the preview names them before anything is
    // written, rather than surprising the user afterwards.
    const cats=(c.categories||[]).map(x=>x.name);
    document.getElementById('impcatrow').style.display=cats.length?'':'none';
    document.getElementById('impcats').textContent=cats.length
      ? t('confirm.import.cats','{n} categor(ies): {names}',{n:cats.length,names:cats.join(', ')})
      : '';
    document.getElementById('impov').classList.add('on');
    // Focus the Import button rather than Cancel. confirm()'s default
    // button was OK and Enter took it, so this is the keyboard behaviour
    // the preview already had; the action is additive - existing servers
    // are kept, duplicates skipped - which is what makes the primary a
    // safe default to land on.
    modalOpen(document.getElementById('impmodal'), document.getElementById('impgo'));
  });
}

// The one exit, for the reason askSettle() gives: every way out of the
// panel comes through here, so a route somebody adds later cannot leave
// the import loop awaiting a promise nothing will ever settle.
export function impSettle(v){
  const c=impCtx; impCtx=null;
  if(!c) return false;
  document.getElementById('impov').classList.remove('on');
  modalClose(document.getElementById('impmodal'));
  c.resolve(v);
  return true;
}

export function impOk(){ impSettle(true); }

export function impCancel(){ return impSettle(false); }


// Right-click menu on history rows.
// Also the ⋯ button's menu, which means it has to work from the keyboard:
// opened with Enter, walked with the arrows, closed with Escape, and the
// focus put back on the button that opened it.
export let menuOpener=null;

export function _set_menuOpener(__v){ return (menuOpener = __v); }


export function closeMenu(restore){
  const m=document.getElementById('ctxmenu');
  if(!m) return;
  const inside=m.contains(document.activeElement);
  m.remove();
  const o=menuOpener; menuOpener=null;
  // Put focus back only when it was still in the menu (or Escape asked).
  // A click somewhere else in the page has already chosen its own target
  // and must not be yanked back to the row.
  if(o && (restore===true || inside) && document.contains(o)) o.focus();
}

// Arrow-walk the open menu. Wraps at both ends, the way a menu should.
export function menuKey(e){
  const m=document.getElementById('ctxmenu'); if(!m) return;
  // :not([disabled]) - the card menu greys out Move up on the first card
  // and Move down on the last, and focus() on a disabled button does
  // nothing at all, so walking onto one is a dead arrow key.
  const items=/** @type {HTMLButtonElement[]} */ ([...m.querySelectorAll('button:not([disabled])')]);
  if(!items.length) return;
  const i=items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();
    const n=e.key==='ArrowDown' ? (i+1)%items.length : (i<=0?items.length-1:i-1);
    items[n].focus();
  } else if(e.key==='Home'){ e.preventDefault(); items[0].focus(); }
  else if(e.key==='End'){ e.preventDefault(); items[items.length-1].focus(); }
  else if(e.key==='Tab'){ closeMenu(true); }   // Tab leaves rather than trapping
}


// ---- Container update recipe -------------------------------------------
// A container never swaps its own binary, so the generic "download the new
// version" line sends people to a page that cannot help them. When the
// daemon says it is in a container, the update chip opens this instead:
// the two clicks that actually update it, plus the sidecar that does it
// nightly, plus the two things that quietly stop either from working.
export function cuOpen(){
  const ov=document.getElementById('cuov');
  document.getElementById('cutitle').textContent =
    updVersion ? t('cu.title.v','Update to v{v}',{v:updVersion}) : t('cu.title','Update nzbfast');
  ov.classList.add('on');
  modalOpen(document.getElementById('cumodal'));
}

export function cuClose(){ document.getElementById('cuov').classList.remove('on');
  modalClose(document.getElementById('cumodal')); }

export function fuOpen(){
  const ov=document.getElementById('fuov');
  document.getElementById('futitle').textContent =
    updVersion ? t('fu.title.v','Update to v{v}',{v:updVersion}) : t('fu.title','Update nzbfast');
  ov.classList.add('on');
  modalOpen(document.getElementById('fumodal'));
}

export function fuClose(){ document.getElementById('fuov').classList.remove('on');
  modalClose(document.getElementById('fumodal')); }

export async function fuCopy(){
  const pre=document.getElementById('fucmd');
  try{ await navigator.clipboard.writeText(pre.textContent); toast(t('fu.copied','Copied. Paste it into a terminal.')); }
  catch(e){
    // Same clipboard denial as the compose block: plain-HTTP origins and
    // embedded webviews refuse the write, so select the line instead and
    // the manual copy is one keystroke.
    try{ const r=document.createRange(); r.selectNodeContents(pre);
         const s=getSelection(); s.removeAllRanges(); s.addRange(r); }catch(_){}
    toast(t('fu.copyfail','Could not reach the clipboard - select the command and copy it by hand.'), true);
  }
}

export async function cuCopy(){
  const pre=document.getElementById('cuyaml');
  try{ await navigator.clipboard.writeText(pre.textContent); toast(t('cu.copied','Copied. Paste it into your compose file.')); }
  catch(e){
    // Clipboard writes are denied outright in some embedded webviews and
    // on plain-HTTP origins, which is exactly where a NAS dashboard
    // lives. Select the block so the manual copy the toast asks for is
    // one keystroke rather than a careful drag over nine indented lines.
    try{ const r=document.createRange(); r.selectNodeContents(pre);
         const s=getSelection(); s.removeAllRanges(); s.addRange(r); }catch(_){}
    toast(t('cu.copyfail','Could not reach the clipboard - select the block and copy it by hand.'), true);
  }
}

export function histMenu(e, id, failed){
  e.preventDefault(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',t('hist.more.title','More: play, show in folder, change category, create report, remove with files'));
  const it=(attrs,body)=>`<button type="button" role="menuitem" ${attrs}>${body}</button>`;
  mountMarkup(m, it(`data-act="open-item-file" data-args="${actArgs(id)}"`,`▶&nbsp; ${t('menu.play2','Play')}`)+
    it(`data-act="open-item-folder" data-args="${actArgs(id)}"`,`📂&nbsp; ${t('menu.showfolder','Show in folder')}`)+
    it(`data-act="change-category" data-args="${actArgs(id)}"`,`🗂&nbsp; ${t('menu.changecat','Change category…')}`)+
    (failed?it(`data-snd="top" data-act="retry-job" data-args="${actArgs(id)}"`,`↻&nbsp; ${t('menu.retry','Retry download')}`):'')+
    it(`data-act="create-report" data-args="${actArgs(id)}"`,`${svgIc('report')}&nbsp; ${t('menu.report','Create report')}`)+
    `<hr>`+it(`data-snd="remove" data-act="delete-history" data-args="${actArgs(id)}"`,`✕&nbsp; ${t('menu.remove','Remove from history')}`)+
    it(`class="danger" data-snd="remove" data-act="delete-history-files" data-args="${actArgs(id)}"`,`${svgIc('trash')}&nbsp; ${t('menu.removefiles','Remove & delete files')}`));
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.detail===0 ? (e.target.closest&&e.target.closest('button')) : null;
  placeMenu(m, e, btn);
  // Only take focus when the keyboard opened it - a right-click should
  // not move the caret out from under a mouse user.
  if(btn){ menuOpener=btn; /** @type {HTMLElement} */ (m.querySelector('button:not([disabled])')).focus(); }
  return false;
}


// The queue row's ⋯ menu (and its right-click): what does not earn an
// always-on button. Same machinery as histMenu.
export function qRowMenu(e, id, canForce, canUp, canDown, isActive){
  e.preventDefault(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',t('hdr.more','More'));
  const it=(attrs,body)=>`<button type="button" role="menuitem" ${attrs}>${body}</button>`;
  const parts=[];
  if(!isActive){
    if(canForce) parts.push(it(`data-snd="top" data-act="force-job-menu" data-args="${actArgs(id)}"`,`${svgIc('force')}&nbsp; ${t('queue.force.title','Download this next (force: starts even while paused)')}`));
    if(canUp||canDown){
      parts.push(it(`${canUp?'':'disabled '}data-snd="up" data-act="move-job-up" data-args="${actArgs(id)}"`,`↑&nbsp; ${t('layout.menu.up','Move up')}`));
      parts.push(it(`${canDown?'':'disabled '}data-snd="down" data-act="move-job-down" data-args="${actArgs(id)}"`,`↓&nbsp; ${t('layout.menu.down','Move down')}`));
    }
    if(parts.length) parts.push('<hr>');
  }
  const curPrio=((lastQ&&lastQ.slots)||[]).find(x=>x.nzo_id===id)?.priority||'';
  const prioMap={
    Force:t('prio.force','Force'),
    High:t('prio.high','High'),
    Normal:t('prio.normal','Normal'),
    Low:t('prio.low','Low'),
  };
  const prioNow=prioMap[curPrio]?`: ${esc(prioMap[curPrio])}`:'';
  parts.push(
    it(`data-act="priority-menu" data-stop="1" data-args="${actArgs(id)}"`,`${svgIc('bolt')}&nbsp; ${esc(t('drawer.priority','Priority'))}${prioNow}&nbsp;${svgIc('chevron-right')}`),
    it(`data-act="queue-category-menu" data-args="${actArgs(id)}"`,`${svgIc('folder')}&nbsp; ${t('menu.changecat','Change category…')}`),
    it(`data-act="unlock-job-menu" data-args="${actArgs(id)}"`,`${svgIc('key')}&nbsp; ${t('drawer.pw.set','Set password')}`),
    it(`data-act="download-nzb-menu" data-args="${actArgs(id)}"`,`${svgIc('dl')}&nbsp; ${t('drawer.getnzb','Download .nzb')}`),
    it(`data-act="create-report-menu" data-args="${actArgs(id)}"`,`${svgIc('report')}&nbsp; ${t('menu.report','Create report')}`),
    '<hr>',
    it(`class="danger" data-snd="remove" data-act="delete-job-files-menu" data-args="${actArgs(id)}"`,`${svgIc('trash')}&nbsp; ${t('menu.removefiles','Remove & delete files')}`)
  );
  mountMarkup(m, parts.join(''));
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.detail===0 ? (e.target.closest&&e.target.closest('button')) : null;
  placeMenu(m, e, btn);
  if(btn){ menuOpener=btn; /** @type {HTMLElement|null} */ (m.querySelector('button:not([disabled])'))?.focus(); }
  return false;
}


export function qPrioMenu(e, id){
  const m=document.getElementById('ctxmenu'); if(!m) return;
  const cur=((lastQ&&lastQ.slots)||[]).find(x=>x.nzo_id===id)?.priority||'';
  const prios=[
    [2,'Force',t('prio.force','Force')],
    [1,'High',t('prio.high','High')],
    [0,'Normal',t('prio.normal','Normal')],
    [-1,'Low',t('prio.low','Low')],
  ];
  mountMarkup(m, `<button type="button" disabled>${esc(t('drawer.priority','Priority'))}</button>`
    +prios.map(([v,n,l])=>`<button type="button" role="menuitemradio" aria-checked="${cur===n?'true':'false'}" data-act="set-priority-menu" data-args="${actArgs(id,v)}">${cur===n?'✓':'\u2007'}&nbsp; ${esc(l)}</button>`).join(''));
  const vw=document.documentElement.clientWidth || innerWidth;
  const vh=document.documentElement.clientHeight || innerHeight;
  const x=parseFloat(m.style.left)||8, y=parseFloat(m.style.top)||8;
  m.style.left=Math.max(8,Math.min(x, vw-m.offsetWidth-8))+'px';
  m.style.top=Math.max(8,Math.min(y, vh-m.offsetHeight-8))+'px';
  if(e.detail===0 || menuOpener){
    /** @type {HTMLElement|null} */ (m.querySelector('[aria-checked="true"]') || m.querySelector('button:not([disabled])'))?.focus();
  }
}


// Where a menu lands. A keyboard-fired open carries no pointer position:
// clientX/clientY are 0, which used to pin the menu to the top-left
// corner of the window, nowhere near the control it belongs to. Given an
// anchor element it sits under that instead, which is also where a mouse
// user expects it. Always kept inside the viewport.
export function placeMenu(m, e, anchor){
  const r=anchor && anchor.getBoundingClientRect();
  const x=r?r.left:e.clientX, y=r?r.bottom+4:e.clientY;
  // `innerWidth` can include the scrollbar area and does not consistently
  // match the CSS containing block in embedded browsers. Clamp against the
  // actual layout viewport, after limiting the menu itself to that width.
  const vw=document.documentElement.clientWidth || innerWidth;
  const vh=document.documentElement.clientHeight || innerHeight;
  m.style.maxWidth=Math.max(0,vw-16)+'px';
  m.style.left=Math.max(8,Math.min(x, vw-m.offsetWidth-8))+'px';
  m.style.top=Math.max(8,Math.min(y, vh-m.offsetHeight-8))+'px';
}


// Right-click menu on a card's heading (§6). Testers kept reporting that
// there is no obvious way to move, compact, resize or hide a card - the
// tools live in the heading at low opacity and the resize grip is on the
// bottom edge. A context menu is found instantly by everyone who
// right-clicks, and it is a non-drag path to reordering as well.
// Same machinery as the history rows: one #ctxmenu, closeMenu owns its
// lifetime, menuKey walks it.
export function cardMenu(e, id, anchor){
  const c=document.getElementById(id); if(!c) return true;
  // Never take a right-click that already means something. A link or a
  // field in the heading keeps the browser's own menu; the queue and
  // history ROWS have menus of their own and are not in a heading at all.
  if(e.target.closest && e.target.closest('a,input,select,textarea')) return true;
  const h=c.querySelector('h3');
  e.preventDefault(); e.stopPropagation();
  closeMenu();
  dismissLayoutTip();          // they found the controls; stop explaining them
  // Same sequence moveCard steps through, so first/last here means what
  // the arrow keys will actually refuse to do.
  const seq=orderedVisibleCards();
  const i=seq.indexOf(c);
  const noUp=i<=0, noDown=i<0||i>=seq.length-1;
  // A card is resizable exactly when it has an OPERABLE grip - see
  // cardGrip(). Same opt-in addCardGrips() reads, so a card that gains a
  // grip later gets the menu item for free, and one that cannot actually
  // be sized never offers a control that does nothing.
  const grip=cardGrip(id);
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  // Names the CARD, not the operations. A right-click menu has no visible
  // anchor, so which card it will act on is the one thing a screen reader
  // cannot infer - and listing the operations here promised Resize on the
  // six cards that have no grip.
  m.setAttribute('aria-label', t('layout.menu.label','Layout options for {card}',{card:cardLabel(c)}));
  const it=(attrs,body)=>`<button type="button" role="menuitem" ${attrs}>${body}</button>`;
  // §6e stacking exists only where columns do (the Dense preset), and a
  // full-width strip can neither stack nor be stacked under. The item
  // names the actual anchor - "Stack under Data usage" - because "the
  // previous card" is exactly the thing a menu with no visible anchor
  // cannot point at. The anchor is the nearest column card ABOVE this
  // one in the move sequence, skipping full-width strips like the queue.
  let stackIt='';
  if(uiDense() && !denseFull(c)){
    if(layoutPrefs().stack[id]){
      stackIt=it(`data-act="unstack-card" data-args="${actArgs(id)}"`,`⤴&nbsp; ${t('layout.menu.unstack','Unstack')}`);
    }else{
      let an=null;
      for(let k=i-1;k>=0;k--) if(!denseFull(seq[k])){ an=seq[k]; break; }
      if(an) stackIt=it(`data-act="stack-card" data-args="${actArgs(id,an.id)}"`,
        `⤵&nbsp; ${t('layout.menu.stack','Stack under {card}',{card:esc(cardLabel(an))})}`);
    }
  }
  mountMarkup(m, it(`${noUp?'disabled ':''}data-act="move-card-up" data-args="${actArgs(id)}"`,`↑&nbsp; ${t('layout.menu.up','Move up')}`)+
    it(`${noDown?'disabled ':''}data-act="move-card-down" data-args="${actArgs(id)}"`,`↓&nbsp; ${t('layout.menu.down','Move down')}`)+
    (grip?it(`data-act="resize-card" data-args="${actArgs(id)}"`,`↕&nbsp; ${t('layout.menu.resize','Resize')}`):'')+
    stackIt+
    `<hr>`+it(`data-act="hide-card" data-args="${actArgs(id)}"`,`✕&nbsp; ${t('layout.menu.hide','Hide')}`)+
    // The way out to §6c's mode, last and in its own group: the four
    // items above are what someone who right-clicked came for, and
    // leading with a mode switch would push Move up out of the default
    // keyboard focus. Omitted while the mode is already on - it would be
    // an item that does nothing, the same rule cardGrip() applies to
    // Resize. setLayoutEdit is a no-op when LAYOUT_EDIT is false, but
    // this menu only exists under LAYOUT_EDIT anyway.
    (LAYOUT_MODE?'':`<hr>`+it(`data-act="customise-layout"`,`⊞&nbsp; ${t('layout.mode.open','Customise layout')}`)));
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  // The context-menu KEY fires a contextmenu event of its own, and some
  // browsers give it 0,0 - treat a cornered event as keyboard-opened and
  // hang the menu off the heading rather than the corner of the window.
  placeMenu(m, e, anchor || ((!e.clientX && !e.clientY) ? h : null));
  // Focus only on the keyboard path, and only onto something that can
  // take it back afterwards: a right-click must not move the caret out
  // from under a mouse user, and a heading is not focusable.
  if(anchor){ menuOpener=anchor; /** @type {HTMLElement} */ (m.querySelector('button:not([disabled])')).focus(); }
  return false;
}

export function cardMove(id, dir){
  const c=document.getElementById(id);
  if(c) moveCard(c, dir);      // persists the order and announces the new one
}

// "Resize" hands the keyboard the grip the mouse would drag: the arrows
// size the card from there, Shift for a bigger step. Lit while it holds
// focus, because the grip is invisible until the card is hovered and a
// menu item that appeared to do nothing would be worse than no item.
// The grip for a card, but only when it can actually be driven. Present
// in the markup is not enough on two counts, and both are reachable with
// LAYOUT_EDIT true:
//   - `@media not (pointer:fine){.cardgrip{display:none}}` is NOT the
//     complement of the `(pointer:coarse)` that LAYOUT_EDIT excludes, so
//     a pointer:none environment (keyboard-only, some embedded webviews)
//     keeps the menu while hiding every grip. focus() on a display:none
//     element is a no-op, so Resize would light nothing, move focus
//     nowhere, and still announce that the arrows now size the card.
//   - addCardGrips() runs inside initLayout(), so an unwired grip has no
//     arrow handler to reach even once focused.
// Checked at menu-build time AND at action time, from one place, so the
// item offered and the action taken can never disagree.
/** @returns {HTMLElement|null} */
export function cardGrip(id){
  const g=/** @type {HTMLElement|null} */ (document.querySelector('.cardgrip[data-card="'+id+'"]'));
  return (g && g.dataset.wired && g.offsetParent) ? g : null;
}

export function cardResize(id){
  const g=cardGrip(id);
  if(!g) return;
  // Clear every other grip first rather than trusting the blur alone to
  // do it. A window that never had focus when the grip lost it (a
  // background tab, an embedded webview) fires no blur event at all, and
  // a lit grip that nothing turns off would accumulate until two cards
  // both looked like the one being sized.
  document.querySelectorAll('.cardgrip.on').forEach(o=>o.classList.remove('on'));
  g.scrollIntoView({block:'nearest'});
  g.classList.add('on');
  g.addEventListener('blur', ()=>g.classList.remove('on'), {once:true});
  try{ g.focus(); }catch(_){}
  const c=document.getElementById(id);
  announce(t('layout.menu.resizing','{card}: press the up and down arrow keys to resize it',
    {card:c?cardLabel(c):id}));
}


// In-UI log viewer (stdout/stderr ring captured daemon-side).
// Every line's [tag] prefix is its tracing target, and these targets are
// the indexer's lanes: the view select keys off membership in this set.
// A tag missing from the list lands in the "app" view, which is the safe
// side for HIDING a download line but the unsafe side for the export:
// "app, without the indexer" is a promise, and exportLog() hands the
// filtered lines to whoever asked for them. `scan` and `probe7z` were
// missing and leaked provider hostnames, group names and release names
// into a log a user had asked to have the indexer removed from.
// Tags that both sides emit (oracle, watch, smart, nzbimport, cats)
// stay out on purpose. tests/log_lanes.rs walks the indexer sources for
// `target: "..."` and fails if a new lane is missing from here.
export const LOG_INDEX_TAGS=new Set(['index','indexer','scan','probe7z','spots','predb','claims','identity','confirm','scoreboard','wall','enrich','groups','gapfill','tip','pesto']);

export let logLines=[], logCapturing=true;

export function logFiltered(){
  const v=/** @type {HTMLSelectElement|null} */ (document.getElementById('logView'))?.value||'all';
  if(v==='all') return logLines;
  return logLines.filter(l=>{
    // First bracketed token = the tag (the prefix precedes any brackets
    // in the message). Untagged lines (panic backtrace continuations)
    // belong to the app view.
    const m=/\[([a-z0-9_]+)\]/.exec(l);
    const ix=!!(m&&LOG_INDEX_TAGS.has(m[1]));
    return v==='indexer' ? ix : !ix;
  });
}

export function renderLog(jump){
  const o=document.getElementById('logOut');
  const ls=logFiltered();
  if(!ls.length){
    o.textContent=!logCapturing
      ? t('log.unavailable','log capture is not available on this platform')
      : logLines.length ? t('log.viewempty','nothing in this view')
      : t('log.empty','nothing logged yet');
  } else {
    const atEnd=o.scrollTop+o.clientHeight>=o.scrollHeight-20;
    o.textContent=ls.join('\n');
    if(atEnd||jump) o.scrollTop=o.scrollHeight;
  }
}

export async function refreshLog(btn){
  const j=await api('log','&value=400');
  logLines=j.lines||[]; logCapturing=j.capturing!==false;
  renderLog(!!btn);
  /** @type {HTMLDetailsElement} */ (document.getElementById('logBox')).open=true;
}

// Export what the view SHOWS. The point of the filter is that a user can
// hand us a log with the lanes they'd rather keep private already
// removed, so the file must match the pane exactly - filter the same
// array through the same predicate, never re-fetch between pane and file.
export async function exportLog(){
  if(!logLines.length) await refreshLog();
  const ls=logFiltered();
  if(!ls.length){ renderLog(); return; }
  const v=/** @type {HTMLSelectElement|null} */ (document.getElementById('logView'))?.value||'all';
  const stamp=new Date().toISOString().slice(0,19).replace(/[T:]/g,'-');
  const url=URL.createObjectURL(new Blob([ls.join('\n')+'\n'],{type:'text/plain'}));
  const a=document.createElement('a');
  a.href=url; a.download=`nzbfast-log-${v}-${stamp}.txt`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}


// M18b data usage: per-provider GB over today / 7 / 30 days.
export function fmtGB(b){ return b>=1e12 ? num(b/1e12,2)+' '+unit('TB') : b>=1e9 ? num(b/1e9,2)+' '+unit('GB') : num(b/1e6,1)+' '+unit('MB'); }

// Sizes on Usage & System read to three figures: 172 GB, 1.36 TB. Two
// decimals on a figure in the hundreds was precision nobody reads.
export function fmtUse(b){
  const sig=v=>num(v, v>=100?0:v>=10?1:2);
  return b>=1e12 ? sig(b/1e12)+' '+unit('TB') : b>=1e9 ? sig(b/1e9)+' '+unit('GB') : sig(b/1e6)+' '+unit('MB');
}

// Per provider (by provName), what the usage ledger says it delivered:
// t = today, w = 7 days, m = 30 days. Filled by refreshUsage and read by
// the provider rows, which are drawn on every tick.
export const usageByProv={};

// A provider's colour is its live row's swatch, so the usage bars and
// the rows agree; a host with no live row falls back to its rank.
export function provColor(host, i){
  const n=provName(host);
  const k=(typeof rowOrder!=='undefined'?rowOrder:[]).findIndex(r=>provName(rowHost(r))===n);
  return PC[(k>=0?k:i)%PC.length];
}

// The right-hand cell of a provider row: what it delivered in the last
// 30 days, from the ledger. The session figure the row used to carry
// moves to the tooltip, and stands in until the first usage poll lands.
export function provUsageCell(host, session){
  const u=usageByProv[provName(host)];
  const sessTitle=t('prov.session.title','Data this provider has delivered since nzbfast started');
  if(!u || !u.m){
    return session!=null
      ? `<span class="gb" title="${escA(sessTitle)}">${esc(fmtUse(session))} <small>${esc(t('prov.session','session'))}</small></span>`
      : '<span></span>';
  }
  const tip=session!=null?` title="${escA(sessTitle+': '+fmtUse(session))}"`:'';
  return `<span class="gb"${tip}>${esc(fmtUse(u.m))} <small>${esc(t('usage.30d','30 days'))}</small></span>`;
}

// What is LEFT of each prepaid block, under the day columns.
//
// The BAND is the daemon's (`BlockStanding::band_word`) and the 85% mark
// is nowhere in this file: one reading of one question, which is the
// discipline the block-account design's F1 exists to enforce. Rows are
// reported for a DISABLED server too - its ledger is still true, and
// saying nothing about a server somebody switched off mid-block is how
// the balance goes missing at the moment it is asked for - but a
// disabled server is downloading nothing, so it says so.
export function renderBlocks(blocks){
  const el=document.getElementById('usageBlocks');
  if(!el) return;
  const rows=(blocks||[]).filter(b=>b && b.block_bytes>0);
  el.style.display=rows.length?'':'none';
  if(!rows.length){ setHtml(el,''); return; }
  setHtml(el, `<div class="pqtitle">${esc(t('usage.blocks','Prepaid blocks'))}</div>`+
    rows.map(b=>{
      const spent=b.band==='spent', cls=spent?'bad':b.band==='low'?'warn':'dim';
      const used=t('set.srv.blockused','block {used} of {total} GB used',
        {used:num((b.block_used||0)/1e9,1),total:(b.block_bytes/1e9).toFixed(0)});
      const tail=spent?t('set.srv.exhausted','EXHAUSTED, not in the pool')
                      :t('set.srv.blockleft','{left} GB left',{left:num((b.block_left||0)/1e9,1)});
      return `<div data-s="font-size:var(--fs-sm);margin-top:2px">${esc(b.host)} <span class="${cls}">· ${esc(used)} - ${esc(tail)}</span>`+
        (b.enabled===false?` <span class="warn">· ${esc(t('set.srv.disabled','disabled'))}</span>`:'')+`</div>`;
    }).join(''));
}

// Provider quality over the rolling window the daemon keeps (30 days
// today; the payload carries the number, so this never spells it).
//
// The FIGURES are unconditional and the SENTENCES are not: every advice
// line arrives from the daemon already gated on how much evidence sits
// behind it (`provquality::ADVICE_MIN_TRIED` and the thresholds beside
// it), and this function renders what it is sent rather than deciding
// again here. Two readings of one threshold is the shape the block
// account design's F1 exists to refuse, and it would be worse here -
// the page cannot see the article counts the gate is about.
//
// A miss rate is NOT a league table and the copy must never invite one:
// a provider the pool asks last is asked only for what the one in front
// of it did not have, so its rate is partly something we did to it. The
// per-age split is the reading that survives that, which is why it is
// the row and the overall figure is the lead-in.
// The seven post-age buckets, by the daemon's own key.
//
// The daemon sends `label` too and this deliberately does not use it:
// `nzbkit::oracle::bucket_label` is one English string per bucket, and
// the section reads it INSIDE a translated sentence ("at 90-365d old"),
// which is the mixed-language shape the house copy rules refuse. The
// BOUNDARIES stay the daemon's - this is a lookup by key, never a
// second table of day ranges, because a second table is how two
// surfaces come to disagree about what "a month old" means. The
// daemon's label is the fallback for a bucket this map has not learned
// about yet, which is the only thing an eighth bucket could safely do.
//
// Literal full-key t() calls at render time, one per daemon bucket. The
// keys used to be assembled (`pq.age.b`+key), which the i18n extractor
// cannot scrape; the English defaults stay AGE_EN's values so a bucket
// reads the same whether the catalogue has the locale or not.
export const AGE_EN={'0':'0-1d','1':'1-7d','2':'7-30d','3':'30-90d','4':'90-365d','5':'1-3y','6':'3y+'};

const AGE_LABEL={
  '0':()=>t('pq.age.b0','0-1d'),
  '1':()=>t('pq.age.b1','1-7d'),
  '2':()=>t('pq.age.b2','7-30d'),
  '3':()=>t('pq.age.b3','30-90d'),
  '4':()=>t('pq.age.b4','90-365d'),
  '5':()=>t('pq.age.b5','1-3y'),
  '6':()=>t('pq.age.b6','3y+'),
};

export function ageLabel(key, fallback){
  if(key==='?') return t('pq.age.unknown','undated');
  const f=AGE_LABEL[key];
  return f?f():(fallback||key);
}

// The fault the alert line is showing now, so × can remember exactly it.
export let lastAlertSig=null;

export function dismissSysAlert(){
  if(lastAlertSig) try{ localStorage.sysAlertDismissed=JSON.stringify(lastAlertSig); }catch(_){}
  const el=document.getElementById('sysAlert');
  if(el) el.style.display='none';
}

// Advice notes under the providers that the user has closed, by key,
// each with the state it was closed at.
export function noteDismissed(key){
  try{ return (JSON.parse(localStorage.sysNotesDismissed||'{}'))[key]||null; }catch(_){ return null; }
}

export function dismissSysNote(btn, key, val){
  try{
    const all=JSON.parse(localStorage.sysNotesDismissed||'{}');
    all[key]=JSON.parse(val);
    localStorage.sysNotesDismissed=JSON.stringify(all);
  }catch(_){}
  const row=btn.closest('.pqadv'); if(row) row.remove();
}

export function openQualityDetails(){
  const d=document.getElementById('qualCard');
  if(!d) return;
  /** @type {HTMLDetailsElement} */ (d).open=true;
  d.scrollIntoView({behavior:'smooth',block:'nearest'});
}

export function renderQuality(q){
  const el=document.getElementById('usageQuality'), more=document.getElementById('qualCard');
  const notes=document.getElementById('qualNotes'), alertEl=document.getElementById('sysAlert');
  if(!el||!more) return;
  const rows=(q&&q.providers)||[], adv=(q&&q.advice)||[];
  const jobs=(q&&q.jobs)||{};
  if(!rows.length && !jobs.total){
    more.style.display='none'; setHtml(el,'');
    if(notes) setHtml(notes,'');
    if(alertEl){ alertEl.style.display='none'; setHtml(alertEl,''); }
    return;
  }
  more.style.display='';
  const pct=v=>v==null?'-':num(v,v<10?2:1)+'%';
  const totTried=rows.reduce((a,p)=>a+(p.tried||0),0);
  const totMissing=rows.reduce((a,p)=>a+(p.missing||0),0);
  const validRates=rows.map(p=>p.miss_pct).filter(v=>v!=null);
  const overallMiss=totTried>0?(100*totMissing/totTried):(validRates.length?validRates.reduce((a,b)=>a+b,0)/validRates.length:null);
  const win=document.getElementById('qualWindow');
  if(win) win.textContent=t('pq.window','· last {n} days',{n:q.days})+(overallMiss!=null?' · '+t('pq.missrate','{pct} of articles missing',{pct:pct(overallMiss)}):'');
  // The age ladder as a strip: each bucket's miss rate is a bar scaled
  // to the worst bucket, so the shape - flat, or climbing with age - is
  // read before any figure is. A bucket with nothing missing is faded
  // and says "0%", not "0.00%": seven of those in a row were the noise
  // that hid the one bucket that mattered.
  const body=rows.map(p=>{
    const seen=(p.age||[]).filter(a=>a.tried>0);
    const worst=Math.max(0,...seen.map(a=>+a.miss_pct||0));
    const ages=seen.length?`<div class="pqages">${seen.map(a=>{
      const v=+a.miss_pct||0, zero=v===0;
      return `<span class="pqage${zero?' z':''}"><span>${esc(ageLabel(a.key,a.label))}</span>`+
        `<span class="v">${zero?'0%':esc(pct(v))}</span><i data-s="width:${worst>0?Math.round(100*v/worst):0}%"></i></span>`;
    }).join('')}</div>`:'';
    const caps=p.cap_hours?` <span class="warn">· ${esc(tn('pq.caphours',p.cap_hours,
      'connection limit reached in {n} hour','connection limit reached in {n} hours'))}</span>`:'';
    return `<div class="pqprov">${esc(provName(p.host))} <span class="dim">· `+
      `${esc(t('pq.missrate','{pct} of articles missing',{pct:pct(p.miss_pct)}))}`+
      `</span>${caps}${ages||`<div class="dim" data-s="font-size:var(--fs-xs);margin-top:1px">${esc(t('pq.noage','no post dates recorded'))}</div>`}</div>`;
  }).join('');
  // Every sentence is spelled at its own `t()` / `tn()` call with its
  // English inline, and never through a helper that takes the key as an
  // argument: `web/i18n/extract.js` scrapes the literal, so a key
  // reached through a variable is one no catalogue ever learns about and
  // one that renders English in all 27 locales with every gate green.
  // A refusal is the one sentence here that can describe a fault that is
  // still live, and it is in the window for thirty days after the fix.
  // So it carries its date, and it is coloured as a fault only while it
  // is recent (today or yesterday, UTC - the ledger's own day keys).
  const yest=new Date(Date.now()-86400e3).toISOString().slice(0,10);
  const refusedLine=(a,x)=>{
    const row=rows.find(p=>p.host===a.host)||{}, last=row.refused_last||'';
    const live=last && last>=yest;
    const when=last?` <span class="dim">${esc(t('pq.adv.refused.last','Last refused on {date}.',
      {date:new Date(last+'T12:00:00').toLocaleDateString(LOCALE,{day:'numeric',month:'short'})}))}</span>`:'';
    const open=live?` <a href="#settings/servers" data-act="go-server-settings" data-args="${actArgs(a.host)}">${
      esc(t('prov.refused.open','Open this server’s settings'))}</a>`:'';
    // Dismissed as it stood: a refusal on a later day, or on more
    // downloads, is new and shows again.
    const seen=noteDismissed('ref:'+a.host);
    if(seen && seen.day===last && (a.n||0)<=(seen.n||0)) return '';
    const note=JSON.stringify({day:last,n:a.n||0});
    const x2=`<button type="button" class="sa-x" data-act="dismiss-system-note" data-args="${actArgs('ref:'+a.host,note)}" aria-label="${escA(t('dur.dismiss','Dismiss'))}" title="${escA(t('dur.dismiss','Dismiss'))}">×</button>`;
    return `<div class="hint pqadv pqnote${live?' bad':''}"><span>${esc(x)}${when}${open}</span>${x2}</div>`;
  };
  const lineFor=a=>{
    const wrap=x=>`<div class="hint pqadv">${esc(x)}</div>`;
    switch(a.code){
      case 'miss_high': return wrap(t('pq.adv.misshigh','{host} did not have {pct} of the articles it was asked for. A provider on a different network is what fills a gap like that.',{host:a.host,pct:pct(a.pct)}));
      case 'miss_old': return wrap(t('pq.adv.missold','{host} is much shorter on older posts: {pct} of what it was asked for at {bucket} old was not there. That is its real retention, whatever the plan says.',{host:a.host,pct:pct(a.pct),bucket:ageLabel(a.bucket,a.bucket_label)}));
      case 'capped': return wrap(tn('pq.adv.capped',a.n,'{host} turned down extra connections for {n} hour in this window. Lower its connection count so nothing is wasted asking, or move to a plan that grants more.','{host} turned down extra connections for {n} hours in this window. Lower its connection count so nothing is wasted asking, or move to a plan that grants more.',{host:a.host}));
      case 'refused': return refusedLine(a, tn('pq.adv.refused',a.n,'{host} refused the account outright on {n} download. Check its username and password in Settings.','{host} refused the account outright on {n} downloads. Check its username and password in Settings.',{host:a.host}));
      case 'one_backbone': return wrap(tn('pq.adv.onebackbone',a.n,'{n} download needed repair or failed while every provider you use was on one network. A post that network has dropped is gone from all of them at once, so a second, unrelated provider is what rescues it.','{n} downloads needed repair or failed while every provider you use was on one network. A post that network has dropped is gone from all of them at once, so a second, unrelated provider is what rescues it.'));
      case 'second_earned': return wrap(tn('pq.adv.secondearned',a.n,'On {n} download one of your providers was missing articles and another, on a different network, had them. That is the second account paying for itself.','On {n} downloads one of your providers was missing articles and another, on a different network, had them. That is the second account paying for itself.'));
      default: return '';
    }
  };
  const done=(jobs.completed||0)+(jobs.rescued||0)+(jobs.repaired||0);
  const head=t('pq.jobs','{done} of {total} downloads finished, {repaired} needed repair, {failed} failed',
    {done, total:jobs.total||0, repaired:jobs.repaired||0, failed:jobs.failed||0});
  const failShare=(jobs.total||0)?(jobs.failed||0)/jobs.total:0;
  // A fault is the one thing on this page that asks for action, so it
  // is said ONCE, above everything, with its fix as the only button:
  // the refused sign-in while it is recent (a refusal stays in the
  // thirty-day window long after the password was fixed, and then it is
  // a dated note under the providers, not an alarm), or a window where
  // a tenth of the downloads failed. The "one backbone" advice is
  // dropped beside a refusal - it blames the network for failures the
  // login caused.
  const ref=adv.find(a=>a.code==='refused');
  const refLast=ref?((rows.find(p=>p.host===ref.host)||{}).refused_last||''):'';
  const refLive=!!ref && (!refLast || refLast>=yest);
  const fault=refLive || failShare>=0.1;
  // Dismissable, but only for the fault as it stood: a refusal on a later
  // day, or one more failed download, is news and brings the line back.
  const sig=refLive?{k:'ref',host:ref.host,day:refLast}:{k:'fail',n:jobs.failed||0};
  let gone=null; try{ gone=JSON.parse(localStorage.sysAlertDismissed||'null'); }catch(_){}
  const dismissed=!!gone && gone.k===sig.k && (sig.k==='ref'
    ? gone.host===sig.host && gone.day===sig.day
    : sig.n<=gone.n);
  lastAlertSig=sig;
  if(alertEl){
    let html='';
    if(dismissed){
      // nothing: the user has seen this one
    } else if(refLive){
      const lead=tn('pq.head.refused',ref.n,'Sign-in refused on {n} download','Sign-in refused on {n} downloads',{host:ref.host});
      html=`<div class="sa-txt"><b>${esc(provName(ref.host))} · ${esc(lead)}</b><span>${esc(head)}</span></div>`+
        `<button class="ghost" data-act="go-server-settings-fix" data-args="${actArgs(ref.host)}">${esc(t('prov.refused.open','Open this server’s settings'))}</button>`;
    } else if(fault){
      const winTxt=q&&q.days?t('pq.window','· last {n} days',{n:q.days}).replace(/^\s*·\s*/,''):'';
      html=`<div class="sa-txt"><b>${esc(head)}</b>${winTxt?`<span>${esc(winTxt)}</span>`:''}</div>`+
        `<button class="ghost" data-act="open-quality-details">${esc(t('pq.inspect','Inspect provider quality'))}</button>`;
    }
    if(html) html+=`<button type="button" class="sa-x" data-act="dismiss-system-alert" aria-label="${escA(t('dur.dismiss','Dismiss'))}" title="${escA(t('dur.dismiss','Dismiss'))}">×</button>`;
    setHtml(alertEl, html);
    alertEl.style.display=fault&&!dismissed?'':'none';
  }
  if(notes) setHtml(notes, adv.filter(a=>!(refLive&&a.code==='refused') && !(ref&&a.code==='one_backbone')).map(lineFor).join(''));
  // The outcome line leads the fold unless the alert already says it.
  setHtml(el, (fault?'':`<div class="pqhead">${esc(head)}</div>`)+body);
}

export async function refreshUsage(){
  try{
    const u=await api('usage');
    renderBlocks(u.blocks);
    renderQuality(u.quality);
    const days=u.days||{};
    const today=new Date().toISOString().slice(0,10);
    const cut=n=>{ const d=new Date(Date.now()-n*86400e3); return d.toISOString().slice(0,10); };
    const c7=cut(7), c30=cut(30);
    const per={};
    for(const [day,hosts] of Object.entries(days)){
      // Only date buckets: "lifetime" (whose totals would double the 7/30
      // day columns) and "reliability" (article counters) are not days.
      if(!/^\d/.test(day)) continue;
      for(const [h,b] of Object.entries(hosts)){
        const p=per[h]=per[h]||{t:0,w:0,m:0};
        if(day===today) p.t+=b;
        if(day>=c7) p.w+=b;
        if(day>=c30) p.m+=b;
      }
    }
    const rows=Object.entries(per).sort((a,b)=>b[1].m-a[1].m);
    // Each provider row reads its own 30-day figure from here.
    for(const k of Object.keys(usageByProv)) delete usageByProv[k];
    rows.forEach(([h,p])=>{
      const o=usageByProv[provName(h)]=usageByProv[provName(h)]||{t:0,w:0,m:0};
      o.t+=p.t; o.w+=p.w; o.m+=p.m;
    });
    const top=document.getElementById('usageTop');
    if(!rows.length){ if(top) top.style.display='none'; return; }
    if(top) top.style.display='';
    const sum=k=>rows.reduce((a,[,p])=>a+p[k],0);
    setHtml('usageTotals', [[t('usage.today','Today'),sum('t')],[t('usage.7d','7 days'),sum('w')],[t('usage.30d','30 days'),sum('m')]]
      .map(([k,v])=>`<div class="ut"><span class="k">${esc(k)}</span><span class="v">${v?esc(fmtUse(v)):'-'}</span></div>`).join(''));
    // The ledger alone is reason to show the card: a tick with no server
    // reported leaves it hidden until it has rows to draw from here.
    const pc=document.getElementById('provcard');
    if(pc && pc.style.display==='none') pc.style.display='';
    drawUsageBars(days, rows.map(([h])=>h));
  }catch(e){}
}

// 14-day stacked bars, one color per provider (matches the row swatches).
//
// Its data arrives as arguments rather than off a module-level cache like
// the other charts, so until now NOTHING could redraw it: it is absent
// from the window-resize handler and from the ResizeObserver debounce, and
// was left stretched after any resize at all, not just a grip drag.
// Remembering the last arguments is what makes redrawUsage() possible.
export let lastUsageArgs=null;

export function redrawUsage(){
  if(lastUsageArgs) drawUsageBars(lastUsageArgs.days, lastUsageArgs.hosts);
}

export function drawUsageBars(days, hosts){
  lastUsageArgs={days, hosts};
  const cv=document.getElementById('usageChart');
  const keys=[...Array(14)].map((_,i)=>new Date(Date.now()-(13-i)*86400e3).toISOString().slice(0,10));
  const totals=keys.map(k=>hosts.reduce((a,hn)=>a+((days[k]||{})[hn]||0),0));
  // Fourteen empty bars say nothing the table does not: no chart then.
  if(!totals.some(v=>v>0)){ cv.parentElement.style.display='none'; return; }
  cv.parentElement.style.display='';
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  const max=Math.max(...totals,1), bw=w/14;
  // Room permitting, every day gets its date and every bar its amount.
  // Dates on alternate days only made a bar on an unlabelled day look
  // as if it sat between two labels, and with no axis the bars' heights
  // were the only reading of how much - the tallest had no figure at all.
  const roomy=bw>=44, topPad=roomy?13:4;
  ctx.font='8.5px -apple-system,system-ui,sans-serif'; ctx.textAlign='center';
  keys.forEach((k,i)=>{
    let y=h-11;
    hosts.forEach((hn,hi)=>{
      const b=(days[k]||{})[hn]||0; if(!b) return;
      const bh=Math.max(1,(b/max)*(h-11-topPad));
      ctx.fillStyle=provColor(hn,hi);
      ctx.fillRect(i*bw+2, y-bh, Math.max(2,bw-4), bh);
      y-=bh;
    });
    ctx.fillStyle=css('--dim');
    if(roomy && totals[i]>0){
      const v=totals[i];
      ctx.fillText(v>=1e12?num(v/1e12,1)+' '+unit('TB'):v>=1e9?num(v/1e9,v>=100e9?0:1)+' '+unit('GB'):num(v/1e6,0)+' '+unit('MB'), i*bw+bw/2, y-3);
    }
    if(roomy||i%2===1) ctx.fillText(k.slice(5).replace('-','/'), i*bw+bw/2, h-2);
  });
  ctx.textAlign='left';
}


// Score a measured peak against the configured Line speed. The ladder
// deliberately measures PAST it (a link is often faster than the number
// in settings), so this only reads the result - it never caps it. What
// to DO about a gap is update_tune_hint's job, shown under Line speed;
// this is the reading alone, so the page never says it twice.
// peakMbps is MB/s, lineBps bytes/sec; '' when no Line speed is set.
export function lineReading(peakMbps, lineBps){
  if(!lineBps || !(peakMbps>0)) return '';
  const pct=Math.round(100*peakMbps*1e6/lineBps);
  return ' '+t('ladder.line.pct','That is <b>{pct}%</b> of your {line} line.',
    {pct, line:fmtRate(lineBps/1e6)});
}


// ---- live connection ladder ----------------------------------------
// A ladder now takes minutes (climb, re-race, bisect, ceiling check, a
// best-of-three run-off), and the number it prints caps every download.
// Watching it derived is how a user comes to trust it - or spots that it
// measured a bad evening. So: what it is doing now, and the curve as it
// appears.
//
// Phase tokens come from the prober; the sentences belong here.
// Phase tokens come from the prober; the sentences belong here. Written
// as literal t() calls rather than a lookup table because the extractor
// only finds literal call sites - in a table these read as untranslated
// English forever, and this is the most-looked-at new text in the app.
export function ladderPhaseText(p,n){
  switch(p){
    case 'recheck': return t('ladder.ph.recheck','Re-racing {n} connections - one slow sample must not end the climb',{n});
    case 'refine':  return t('ladder.ph.refine','Narrowing in - trying {n} connections',{n});
    case 'ceiling': return t('ladder.ph.ceiling','Checking your account ceiling - {n} connections',{n});
    case 'runoff':  return t('ladder.ph.runoff','Run-off - re-timing {n} connections',{n});
    case 'runoff2': return t('ladder.ph.runoff2','Run-off, second pass - {n} connections',{n});
    case 'done':    return t('ladder.ph.done','Finished');
    default:        return t('ladder.ph.climb','Climbing - measuring {n} connections',{n});
  }
}

export let ladderPoll=null, ladderState=null, ladderHover=null;

export function _set_ladderState(__v){ return (ladderState = __v); }


// The `started` stamp of the run that was already finished when this one
// began. Everything the endpoint says while it still reports THAT run is
// the previous ladder's corpse, and must not be mistaken for this one.
export let ladderStale=null;

// Poll while a run is in flight. 900 ms: fast enough that a rung landing
// feels immediate, slow enough that a minutes-long run is not thousands
// of requests.
export function startLadderLive(){
  stopLadderLive();
  // Forget the last run entirely. Left in place, its curve sat there
  // looking like this run's progress until the real one replaced it.
  ladderState=null; ladderStale=null;
  const ph=document.querySelector('#ladderLive .lphase');
  if(ph) ph.classList.remove('done');
  const pt=document.getElementById('lphaseTxt');
  if(pt) pt.textContent=t('ladder.ph.first','opening the first connections…');
  const pe=document.getElementById('lphaseEl');
  if(pe) pe.textContent='';
  const cv=/** @type {HTMLCanvasElement|null} */ (document.getElementById('ladderChart'));
  if(cv){ const c=cv.getContext('2d'); c.clearRect(0,0,cv.width,cv.height); }
  document.getElementById('ladderLive').style.display='';
  const cb=/** @type {HTMLButtonElement|null} */ (document.getElementById('ladderCancel'));
  if(cb){ cb.style.display=''; cb.disabled=false; cb.textContent=t('ladder.cancel','Cancel'); }
  ladderPoll=setInterval(pollLadderLive, 900);
  pollLadderLive();
}

export function stopLadderLive(){
  if(ladderPoll){ clearInterval(ladderPoll); ladderPoll=null; }
  const cb=document.getElementById('ladderCancel'); if(cb) cb.style.display='none';
}

// A ladder is minutes of real, billed provider traffic. Changing your
// mind has to be answerable, and the daemon notices at its next rung
// boundary - so this says "stopping…" rather than pretending it is
// instant, which would look broken for the 5-10 s a rung takes.
export async function cancelLadder(btn){
  if(btn){ btn.disabled=true; btn.textContent=t('ladder.cancelling','Stopping…'); }
  // reportRefusal rather than a bare await: this handler has no busy()
  // to catch a throw, and the button is ALREADY disabled reading
  // "Stopping…" by the time the call goes out - so a swallowed refusal
  // (a dead daemon, a key the page has lost) leaves a ladder running
  // under a control that says it stopped.
  // ...and its BOOLEAN is what decides whether the panel may say so.
  // Reporting the refusal and then painting "stopping…" anyway leaves
  // exactly the state the paragraph above refuses: a ladder still
  // burning provider traffic under a control that says it stopped. On a
  // refusal put the button back, so the user can try again.
  let ok=false;
  try{ ok=reportRefusal(await api('connladder_cancel')); }catch(e){ ok=false; }
  if(!ok){
    if(btn){ btn.disabled=false; btn.textContent=t('ladder.cancel','Cancel'); }
    return;
  }
  const pt=document.getElementById('lphaseTxt');
  if(pt) pt.textContent=t('ladder.ph.cancelling','stopping after this connection count…');
}

export async function pollLadderLive(){
  let j; try{ j=await api('connladder_live'); }catch(e){ return; }
  if(!j||!j.status||j.host===undefined) return;
  // THE bug this poller shipped with: the first poll after pressing Test
  // arrives before the prober has published anything, so the endpoint is
  // still describing the PREVIOUS run - finished, running:false - and the
  // `if(!j.running) stopLadderLive()` at the bottom promptly killed the
  // interval. Nothing polled again for the rest of the ladder, and the
  // panel only moved when the request itself returned minutes later.
  // Reported as "it isn't dynamic, it only updates at the end", which is
  // exactly what it was.
  //
  // It hid on a first-ever run, where there is no previous state to
  // mistake for this one - which is the only way it had been tested.
  //
  // Stamps rather than clocks: `started` is the daemon's epoch seconds
  // and this is a browser, so the two are only comparable to themselves.
  // Waiting for the value to CHANGE needs no shared clock at all.
  if(ladderStale===null && !j.running){ ladderStale=j.started||0; return; }
  if(!j.running && (j.started||0)===ladderStale) return;
  ladderState=j;
  const box=document.getElementById('ladderLive');
  box.style.display='';
  const ph=box.querySelector('.lphase');
  ph.classList.toggle('done', !j.running);
  // Host first: during Test all this panel changes provider under you,
  // and a phase line that does not say whose ladder it is describes the
  // wrong server for a minute at a time.
  document.getElementById('lphaseTxt').textContent=
    (j.host ? j.host+' · ' : '')
    + (j.running ? ladderPhaseText(j.phase, j.at) : ladderPhaseText('done'));
  const el=document.getElementById('lphaseEl');
  const secs=Math.max(0, Math.round(Date.now()/1000 - (j.started||0)));
  // The last rung to land, in numbers. The curve shows the shape, but a
  // shape with no figures on it is not a progress report - and for the
  // first thirty seconds there is barely a shape to read.
  const steps=(j.steps||[]);
  const last=steps.length ? steps[steps.length-1] : null;
  const rate=last ? ' · '+t('ladder.ph.last','{c}c gave {r}',
      {c:last.connections, r:fmtRate(gbpsToMbps(last.gbps))}) : '';
  el.textContent=(secs>0 ? ' · '+fmtEta(secs) : '')+rate;
  drawLadderChart();
  if(!j.running) stopLadderLive();
}

// The curve. One series, so no legend - the phase line above names it
// and the table below is the value view.
//
// x is the RUNG INDEX, not the socket count: rungs are 2,4,8,16,32 and a
// linear axis would crush the whole interesting early half against the
// left edge, while a log axis would ask a user to read one. Evenly
// spaced rungs with their own labels say the same thing and need no
// explaining.
export function drawLadderChart(){
  const cv=document.getElementById('ladderChart');
  if(!cv||!ladderState) return;
  const steps=[...(ladderState.steps||[])].sort((a,b)=>a.connections-b.connections);
  const {ctx,w,h}=fit(cv); ctx.clearRect(0,0,w,h);
  if(!steps.length){
    ctx.fillStyle=css('--dim'); ctx.font='11px -apple-system,system-ui,sans-serif';
    ctx.textAlign='center';
    ctx.fillText(t('ladder.ph.first','opening the first connections…'), w/2, h/2);
    return;
  }
  // padR clears the marker radius plus its ring: at 8 the last rung was
  // sliced by the canvas edge.
  const padL=10, padR=16, padT=14, padB=20;
  const peak=Math.max(...steps.map(s=>s.gbps), 1e-9);
  const n=steps.length;
  // A rung being measured that has not landed yet gets its OWN slot on
  // the axis, so the "next one" marker has somewhere to be. Drawn past
  // the last point it fell off the canvas, which is where it spent this
  // feature's entire first version.
  const pending = !!(ladderState.running && ladderState.at
    && !steps.some(s=>s.connections===ladderState.at));
  const slots = Math.max(1, n - 1 + (pending?1:0));
  const x=i=> (n===1&&!pending) ? w/2 : padL + (w-padL-padR)*(i/slots);
  const y=g=> padT + (h-padT-padB)*(1 - g/peak);
  // Recessive baseline only - no grid. At 150px tall a grid is noise,
  // and the two numbers that matter are drawn directly.
  ctx.strokeStyle=css('--line'); ctx.lineWidth=1;
  ctx.beginPath(); ctx.moveTo(0,h-padB+.5); ctx.lineTo(w,h-padB+.5); ctx.stroke();
  // The curve: 2px, joined, with a soft fill under it for shape.
  const grad=ctx.createLinearGradient(0,padT,0,h-padB);
  grad.addColorStop(0, 'color-mix(in srgb, '+css('--acc')+' 26%, transparent)');
  grad.addColorStop(1, 'color-mix(in srgb, '+css('--acc')+' 2%, transparent)');
  ctx.beginPath();
  steps.forEach((s,i)=>{ const px=x(i), py=y(s.gbps); i?ctx.lineTo(px,py):ctx.moveTo(px,py); });
  ctx.strokeStyle=css('--acc'); ctx.lineWidth=2; ctx.lineJoin='round'; ctx.stroke();
  ctx.lineTo(x(n-1), h-padB); ctx.lineTo(x(0), h-padB); ctx.closePath();
  ctx.fillStyle=grad; ctx.fill();
  // Markers. The peak wears the accent at full strength; everything else
  // is a quiet ring, so the eye lands on the fastest rung without a
  // legend telling it to.
  const peakI=steps.reduce((b,s,i)=>s.gbps>steps[b].gbps?i:b,0);
  // The KNEE is the answer, so it gets the emphasis once there is one -
  // a chart that highlights only the fastest rung shows the evidence and
  // hides the verdict, which is the wrong way round for the one number
  // that caps every download.
  const kneeI = ladderState.asked!=null
    ? steps.findIndex(s=>s.connections===ladderState.asked) : -1;
  steps.forEach((s,i)=>{
    const px=x(i), py=y(s.gbps), top=i===peakI, knee=i===kneeI;
    if(knee){
      ctx.beginPath(); ctx.moveTo(px, py-9); ctx.lineTo(px, h-padB);
      ctx.strokeStyle=css('--acc2'); ctx.lineWidth=1; ctx.setLineDash([3,3]);
      ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.beginPath(); ctx.arc(px,py, knee?6:(top?5:4), 0, 7);
    ctx.fillStyle= knee?css('--acc2'):(top?css('--acc'):css('--surface'));
    ctx.fill();
    ctx.lineWidth=2; ctx.strokeStyle= knee?css('--acc2'):css('--acc'); ctx.stroke();
  });
  if(kneeI>=0){
    ctx.font='10px -apple-system,system-ui,sans-serif';
    ctx.fillStyle=css('--acc2'); ctx.textAlign= kneeI>steps.length/2?'right':'left';
    // Above the marker normally, BELOW it when the marker is near the
    // top - which is the common case, since the knee is usually at or
    // near the peak, and there the label was drawn at y≈5 with half of
    // it off the canvas.
    const ky=y(steps[kneeI].gbps);
    ctx.fillText(t('ladder.ch.use','use {n}',{n:ladderState.recommended!=null?ladderState.recommended:steps[kneeI].connections}),
      kneeI>steps.length/2 ? x(kneeI)-9 : x(kneeI)+9, ky-9 < 10 ? ky+13 : ky-9);
  }
  // The rung being measured right now: a hollow ring waiting to be
  // filled, so "working on it" is visible in the data rather than only
  // in the sentence above.
  if(pending){
    const px=x(n);
    ctx.beginPath(); ctx.arc(px, h-padB-7, 5, 0, 7);
    ctx.strokeStyle=css('--acc2'); ctx.lineWidth=2; ctx.setLineDash([2,2]); ctx.stroke();
    ctx.setLineDash([]);
    // Label it, so the empty slot reads as "this one next" rather than
    // as a rung that measured zero.
    ctx.font='10px -apple-system,system-ui,sans-serif';
    ctx.fillStyle=css('--acc2'); ctx.textAlign='center';
    ctx.fillText(String(ladderState.at), px, h-6);
  }
  // Axis: the rung labels, thinned so they never collide, plus the peak
  // rate. Values in ink, never in the series colour.
  ctx.font='10px -apple-system,system-ui,sans-serif';
  ctx.fillStyle=css('--dim'); ctx.textAlign='center';
  const every=Math.max(1, Math.ceil(n/6));
  steps.forEach((s,i)=>{ if(i%every===0||i===n-1) ctx.fillText(String(s.connections), x(i), h-6); });
  ctx.textAlign='left';
  ctx.fillText(fmtRate(gbpsToMbps(peak)), 2, 10);
}

// Hover: exact figures for one rung, which the shape deliberately does
// not try to carry.
export function ladderChartHover(ev){
  const cv=document.getElementById('ladderChart'), tip=document.getElementById('ladderTip');
  if(!cv||!ladderState||!tip) return;
  const steps=[...(ladderState.steps||[])].sort((a,b)=>a.connections-b.connections);
  if(!steps.length){ tip.hidden=true; return; }
  const r=cv.getBoundingClientRect(), padL=8, padR=8, n=steps.length;
  const rel=ev.clientX-r.left;
  const i = n===1 ? 0 : Math.round(((rel-padL)/(r.width-padL-padR))*(n-1));
  const s=steps[Math.max(0,Math.min(n-1,i))];
  if(!s){ tip.hidden=true; return; }
  const gr = s.granted&&s.granted<s.connections
    ? ' · '+t('ladder.granted','({n} granted)',{n:s.granted}) : '';
  tip.textContent=`${s.connections}c · ${fmtRate(gbpsToMbps(s.gbps))}${gr}`;
  tip.hidden=false;
  const px = n===1 ? r.width/2 : padL+(r.width-padL-padR)*((Math.max(0,Math.min(n-1,i)))/(n-1));
  tip.style.left=px+'px';
  tip.style.top=(14 + (150-34)*(1-s.gbps/Math.max(...steps.map(v=>v.gbps),1e-9)))+'px';
}
export function init_modals(){

addEventListener('focus', ()=>{ kbdQuietUntil=Date.now()+KBD_COOLOFF_MS; });

addEventListener('keydown', e=>{
  if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey) return;
  const el=/** @type {HTMLElement|null} */ (e.target);
  // Never inside a field or on a control: Space belongs to the button
  // under focus, letters belong to the text being typed.
  if(el&&(el.isContentEditable||/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(el.tagName))) return;
  const sh=document.getElementById('shov');
  if(sh&&sh.classList.contains('on')){
    if(e.key==='?'||e.key==='Escape'){ e.preventDefault(); shClose(); }
    return;
  }
  const hd=document.getElementById('helpDrawer');
  // #pvov is the in-page preview player. It was missing from this list
  // until 20 Nov 2026 (sweep front-misc-2): with the video focused,
  // Space reached the switch below, which swallowed the video's own
  // play/pause and paused the whole queue - including the download
  // feeding the preview - while Delete/x/j/k acted on rows hidden
  // behind the player. The list is hand-kept, so a modal added to the
  // page needs its id here too (layoutModeEsc below detects modals
  // structurally instead, and says why).
  if(inSettings
    ||document.querySelector('#fsov.on,#adov.on,#keyov.on,#gbov.on,#cuov.on,#fuov.on,#askov.on,#impov.on,#pvov.on,#stopped.on')
    ||(hd&&hd.classList.contains('open'))
    ||document.getElementById('ctxmenu')) return;
  switch(e.key){
    case '?': e.preventDefault(); shOpenSheet(); break;
    case ' ':
      e.preventDefault();
      if(Date.now()<kbdQuietUntil) break;
      togglePause();
      toast(paused
        ? t('kbd.paused','Paused with the Space key - press Space again, or Resume, to carry on.')
        : t('say.resumed','Downloads resumed.'));
      break;
    case 'j': kbdMove(1); break;
    case 'k': kbdMove(-1); break;
    case 'x': kbdToggleSel(); break;
    case 'Delete': kbdDelete(); break;
  }
});

addEventListener('click', ()=>closeMenu());

addEventListener('keydown', e=>{ if(e.key==='Escape'){
  // The ask is the one overlay here that can sit ON TOP of another -
  // `fsNewFolder` asks its question over the open directory browser - so
  // it takes Escape alone and stops. Running the rest of the chain under
  // it would close the browser the user is still standing in, on the
  // keypress they meant as "not that folder name after all". Every other
  // entry is mutually exclusive, which is why those can be called blind.
  // Deliberately NOT also handled on the input's own onkeydown: two
  // handlers for one key means the second sees a dialog the first has
  // already closed, and falls through to exactly the chain this guards.
  if(askCancel()) return;
  closeMenu(true); fsClose(); adCancel(); nzbModalClose(); gbClose(); cuClose(); fuClose(); keyCancel(); shClose(); pvClose(); impCancel(); } });

refreshUsage();
 setInterval(()=>{ if(!document.hidden) refreshUsage(); }, 60_000);

// N7: the side-pollers above (index stats, watchlist status, usage) all
// skip their ticks while the tab is hidden - a forgotten background tab
// used to keep every one of them running forever. One catch-up brings
// them all current the moment the tab is visible again (the main tick
// has its own identical listener).
addEventListener('visibilitychange', ()=>{
  if(document.hidden) return;
  pollIdxStats(); refreshWatchStatus(); refreshUsage();
});
}

