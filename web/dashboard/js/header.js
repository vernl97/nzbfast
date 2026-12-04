let ticking=false;
// Idle auto-compaction state (see the .idlecompact CSS). Sixty seconds of
// nothing downloading squashes the two chart cards; the first live sample
// restores them instantly. The user's own density choices win: a global
// compact mode or a per-card ▤ means we keep our hands off that card.
let idleSince=0;
function updateIdleCompact(downloading){
  if(downloading) idleSince=0;
  else if(!idleSince) idleSince=Date.now();
  const resOn = !downloading && (Date.now()-idleSince>=60_000);
  let changed=false;
  const dens=layoutPrefs().density;
  for(const id of ['heroCard','rescard']){
    const c=document.getElementById(id); if(!c) continue;
    // Compact the top hero immediately when idle so Queue rises above the fold;
    // keep the 60s hysteresis for Resources.
    const want = (id==='heroCard' ? !downloading : resOn) && !uiCompact() && dens[id]!=='compact';
    if(c.classList.contains('idlecompact')!==want){
      c.classList.toggle('idlecompact', want); changed=true;
    }
  }
  if(changed) redrawCanvases();
}
// §129 1b: the revision handles the poll rides on. Zero = "send me
// everything"; the server's answer updates them, and anything that
// changes the history WINDOW this client wants (filter, search, page
// size) zeroes dashHRev so the next tick refetches. lastQFull/lastHist
// are the cached copies repainted on unchanged ticks - setHtml's
// memoization makes that repaint nearly free.
let dashQRev=0, dashHRev=0, dashESeq=0, dashEHave=false, lastQFull=null, lastHist=null;
let histSearch='', histLimitOverride=0, histFull={};
// The window `lastHist` was fetched FOR. When the wanted window
// differs (filter click, search, expand - even one landing while a
// poll was already in flight), the next tick sends rev 0 and refetches
// regardless of what revision the in-flight poll adopted.
let histAppliedWin=null;
// Same for the QUEUE window, and for the same reason: qShowMore zeroes
// dashQRev, but tick() returns early on the `ticking` guard when a poll
// is already in flight, and that poll's answer overwrites dashQRev - so
// without this the next poll would send a live revision with the bigger
// limit, be answered "unchanged" (queue=null), and the click would do
// nothing at all.
let qAppliedWin=null;
// The QUEUE is paged too, the same way and for a sharper reason.
// The daemon builds only the rows inside this window - `queue_json`
// used to render every slot in the queue and then throw all but the
// page away, with the queue lock held for the whole of it, once a
// second. At 15,000 jobs that was ~430 ms of held lock per poll
// against ~4 ms paged, so this number is a real cost on the daemon,
// not just a render budget here.
//
// `pin_live=1` is what makes paging safe: the picker runs Force and
// High ahead of queue order and never MOVES the row, so the job
// actually on the wire can sit past the end of the window - and the
// hero card, the burn-down and the status pill all read "what is
// running" off the rows. With the flag, live rows ride the page
// wherever they sit.
//
// Everything the page says about the WHOLE queue - its count, its
// remaining bytes, its ETA, its disk forecast - comes off the header
// now (noofslots / mbleft / mbleft_runnable / space_need_bytes),
// because a page cannot answer a question about the queue.
const QUEUE_PAGE=250;
let qLimitOverride=0;
// GitHub #97: the queue search, sent as SAB's own `search=` and matched
// by the daemon over the whole queue. A live row the search misses
// still rides the page (`pin_live`) so the hero card keeps its job, but
// marked `search_miss` - the table leaves those out (qTableSlots).
let qSearch='';
function queueWindowExtra(){
  return '&limit='+(qLimitOverride||QUEUE_PAGE)+'&pin_live=1'
    +(qSearch?'&search='+encodeURIComponent(qSearch):'');
}
let qSearchT=0;
function setQSearch(v){
  clearTimeout(qSearchT);
  qSearchT=setTimeout(()=>{
    const q=(v||'').trim();
    if(q===qSearch) return;
    // A new search starts from the first page again: the window a
    // "show more" grew was a window over the OLD match set.
    qSearch=q; qLimitOverride=0; dashQRev=0; tick();
  },300);
}
// Same shape as histShowMore: raise the window, zero the revision so
// the next tick cannot be answered "unchanged", and refetch.
function qShowMore(){
  qLimitOverride=(qLimitOverride||QUEUE_PAGE)+QUEUE_PAGE;
  dashQRev=0; tick();
}
// The whole queue's row count, which is NOT the number of rows on this
// page. `noofslots` is the daemon's own filtered count, taken before
// its window; the fallback keeps an older daemon (or a payload that
// predates the header) rendering off what it did send.
//
// While a search is active `noofslots` counts the MATCHES, so the whole
// queue's count is `noofslots_total` - and every caller of this one
// (the header count, the title, the burn-down, Clear queue) means the
// whole queue. The pager means the matches: that is qMatched.
function qCount(q){
  const n=q&&(qSearch?q.noofslots_total:q.noofslots);
  return typeof n==='number' ? n : qMatched(q);
}
// Rows the caller's search matched, before the window.
function qMatched(q){
  const n=q&&q.noofslots;
  return typeof n==='number' ? n : qTableSlots(q).length;
}
// The rows the queue TABLE lists: the page, less any live row that only
// rides it for the hero card (see qSearch).
function qTableSlots(q){ return ((q&&q.slots)||[]).filter(s=>!s.search_miss); }
// True while the queue holds rows this page was not sent. Guards the
// two places that treat "not in the payload" as "gone from the queue" -
// a selection and an open drawer.
//
// It guarded a THIRD until §129 1b(b) (25 Aug 2026): the arrival and
// "all done" cues, which compared this poll's slot ids with the last
// one's and had to sit out entirely while the page was short of the
// queue - "show more" would otherwise have announced 250 new downloads,
// and a row falling off the end of the window is not a row that left
// the queue. Those cues are daemon events now and have no such blind
// spot, which was the whole prize for moving them.
// A search is truncation too: every row it did not match is in the
// queue and not in the payload.
function qTruncated(q){ return !!qSearch || qMatched(q) > qTableSlots(q).length; }
function histWindowExtra(){
  const cur=histFilter();
  const lim=histExpanded()?Math.max(200,histLimitOverride):histRows();
  let x='&hist_limit='+lim;
  if(cur!=='all') x+='&hist_filter='+cur;
  if(histSearch) x+='&hist_search='+encodeURIComponent(histSearch);
  return x;
}
// Header status chip strip: one chip per active BACKGROUND subsystem
// (stats.busy tokens). The statusPill next to it stays the queue's
// authority; a token missing from this map still renders (dim, raw
// token) so a newer daemon never hides work from an older page.
// Label is ONE or TWO words: this strip shares the header with the nav
// and the Pause/Online controls, and full phrases ("fetching metadata",
// "measuring connections") wrapped the header onto a second line and
// shoved those controls down the moment two subsystems ran at once.
// The sentence moved to the tooltip, which is where the explanation
// belongs anyway.
const BUSY_META={
  indexing:  ['chip.indexing','indexing','chip.indexing.hint','indexing','b-meta'],
  enriching: ['chip.enriching','metadata','chip.enriching.hint','fetching metadata','b-meta'],
  predb:     ['chip.predb','release feed','chip.predb.hint','syncing release feed','b-meta'],
  watchlist: ['chip.watchlist','watchlist','chip.watchlist.hint','checking watchlist','b-meta'],
  moving:    ['chip.moving','moving','chip.moving.hint','moving files','b-net'],
  maintenance:['chip.maintenance','upkeep','chip.maintenance.hint','database upkeep',''],
  measuring: ['chip.measuring','measuring','chip.measuring.hint','measuring connections',''],
  // Held by the list-source poller (Plex, Trakt, an external watchlist).
  // The token has existed since §151 and was never added here, so it
  // rendered as the raw English words `list sync` in all 27 locales -
  // the fallback path doing exactly what it promises, unnoticed because
  // nothing goes wrong when it fires.
  'list sync':['chip.listsync','lists','chip.listsync.hint','syncing your lists','b-meta'],
};
// How many chips fit is a question about THIS window, not a constant:
// the header's fixed furniture (logo, nav, both selects, the pill, and
// the Pause/Online controls) leaves ~180px at a 1280px viewport - two
// chips - and far more on a wide display. A hard cap would waste that
// room on the big screen and still wrap the header on the laptop,
// dropping Pause and Online onto a second row. So render everything,
// then fold from the end until the header is one row again, and show
// the remainder as a "+N" chip that names them in its tooltip. Nothing
// is hidden, only folded.
let busyShown='', busyAll=[], busyFolded=[], busyFoldPending=false;
function busyLabel(tok){
  const [k,fb]=BUSY_META[tok]||['',tok];
  return k?t(k,fb):fb;
}
function busyChipHtml(shown,rest){
  busyFolded=rest;                    // what the "+N" menu has to reach
  let html=shown.map(tok=>{
    const [k,fb,hk,hfb,cls]=BUSY_META[tok]||['',tok,'','',''];
    const lbl=k?t(k,fb):fb, hint=hk?t(hk,hfb):'';
    // The tooltip keeps the sentence AND now says the chip is operable:
    // a pill that has never been clickable is not one people try.
    const tip=(hint?hint+' ':'')+t('chip.clickfor','· click for what to do about it');
    return `<button type="button" class="pill bchip ${cls}" aria-haspopup="menu"`+
      ` title="${escA(tip)}" onclick="busyMenu(event,${jsArg(tok)})">${esc(lbl)}</button>`;
  }).join('');
  if(rest.length)
    html+=`<button type="button" class="pill bchip" aria-haspopup="menu"`+
      ` title="${escA(rest.map(busyLabel).join(', '))}" onclick="busyMoreMenu(event)">+${rest.length}</button>`;
  return html;
}

// ---- what a chip lets you DO ------------------------------------------
// A status you can see and not act on is a status that sends people
// hunting through twenty settings cards for the switch. Every chip in
// the strip opens this menu, and the first item is always the thing
// someone who just noticed the work running actually wants.
//
// Each entry is [i18n key, English, javascript]. `null` is a separator,
// so the way OUT to the settings card sits in its own group below the
// direct actions rather than competing with them for the first slot.
// Nothing here reads live state: a chip is only ON SCREEN while its
// subsystem is running, so the useful direction is always "stop".
//
// Three subsystems get no off switch, on purpose rather than for want of
// a config key. `moving` is the tail of a download - stopping it midway
// leaves files in two places; `maintenance` is a few seconds of database
// upkeep that a restart would only run again; `list sync` is per-source
// and belongs on the source's own row. Those say so with `chip.nostop`
// and offer the place the work can be seen instead.
const BUSY_ACTS={
  indexing:[
    ['idx.pause','Pause indexing',"busyCfg('index_paused',1)"],
    ['chip.act.idxoff','Turn indexing off',"busyCfg('index_enabled',0)"],
    null,
    ['chip.act.settings','Open its settings',"goSetting('indexing')"],
  ],
  enriching:[
    ['chip.act.metapause','Pause metadata lookups',"busyCfg('enrich_paused',1)"],
    null,
    ['chip.act.settings','Open its settings',"goSetting('indexing')"],
  ],
  predb:[
    ['chip.act.predboff','Turn the release feed off',"busyCfg('predb_enabled',0)"],
    null,
    ['chip.act.settings','Open its settings',"goSetting('indexing')"],
  ],
  watchlist:[
    ['chip.act.watch','Open the watchlist',"busyGoCard('watchCard')"],
  ],
  measuring:[
    ['chip.act.tuneoff','Stop measuring connections',"busyCfg('auto_connections',0)"],
    null,
    ['chip.act.settings','Open its settings',"goSetting('speed')"],
  ],
  moving:[
    ['chip.act.queue','Show the queue',"busyGoCard('queueCard')"],
  ],
  maintenance:[
    ['chip.act.settings','Open its settings',"goSetting('database')"],
  ],
  'list sync':[
    ['chip.act.lists','Open list sources',"busyGoCard('watchCard')"],
  ],
};
// Which chips have nothing to switch off - see the note above. Kept
// beside BUSY_ACTS rather than folded into it so the menu can SAY it,
// which is the difference between a short menu and a menu that looks
// unfinished.
const BUSY_NOSTOP=new Set(['moving','maintenance','list sync']);

// A setting written from the header. setCfg already toasts and reloads
// the settings page's controls, so the chip's own feedback is the chip
// leaving the strip on the next poll - which is the honest signal, since
// a lane mid-batch keeps its token until the batch ends.
function busyCfg(name,val){ setCfg(name,val); }
// Jump to a card on the dashboard itself. Deliberately NOT goSetting:
// the watchlist and the queue are not settings, and sending someone to
// the settings view to look at their own watchlist is the round trip
// this whole change exists to remove.
function busyGoCard(id){
  setView('dash');
  setDashTab(isSysCardId(id)?'system':'overview');
  const c=document.getElementById(id); if(!c) return;
  c.scrollIntoView({block:'start',behavior:MOTION_OFF?'auto':'smooth'});
  c.classList.remove('clickflash'); void c.offsetWidth; c.classList.add('clickflash');
}
// Shared by both chip menus and the queue pill's: same #ctxmenu element,
// same closeMenu lifetime, same arrow-key walk. `rows` is a list of
// [key, English, js] with nulls for separators.
function openPillMenu(e,label,rows){
  e.preventDefault(); e.stopPropagation(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',label);
  // null row = separator; a row whose KEY is null is a heading, which
  // renders as a disabled item so menuKey's arrow walk steps over it.
  // null row = separator. A row with no javascript is TEXT - a heading,
  // or the sentence that says this one cannot be switched off - and
  // renders disabled, which both greys it and takes it out of menuKey's
  // arrow walk (that walk is `:not([disabled])` for exactly this).
  m.innerHTML=rows.map(r=>{
    if(!r) return '<hr>';
    if(!r[2]) return `<button type="button" disabled>${esc(r[0]?t(r[0],r[1]):r[1])}</button>`;
    return `<button type="button" role="menuitem" onclick="${escA(r[2])}">${esc(t(r[0],r[1]))}</button>`;
  }).join('');
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.target.closest && e.target.closest('button');
  placeMenu(m, e, btn);
  // Keyboard-opened menus take focus; a mouse click leaves the pointer
  // in charge. Same rule as histMenu.
  if(btn && e.detail===0){ menuOpener=btn; const f=m.querySelector('button:not([disabled])'); if(f) f.focus(); }
  return false;
}
// The queue pill's menu. Two paused-from-here states because they are
// genuinely different: plain Pause lets the articles already in flight
// land, "now" drops them and frees the line, and they re-download on
// resume. The wording is the Pause button's own tooltip, shortened.
//
// Only ever offers the direction the queue is not already in - `paused`
// is the daemon's own value, overwritten by every poll, so this cannot
// disagree with the pill it hangs off. An unreachable daemon gets no
// menu at all: every item would be a request that cannot be made.
// The header's "..." menu: the two controls that are not about the
// download in front of you. Items are read from the live buttons, so the
// menu can never disagree with them.
function moreMenu(e){
  const rows=[];
  // Customising lives in Settings now: the card list there moves, hides
  // and compacts every section with plain buttons, works on touch, and
  // needs no mode. The in-page mode (outlines, drag handles, height
  // grips) is still one click from that same row for resizing.
  if(!document.body.classList.contains('in-settings'))
    rows.push(['layout.mode.open','Customise layout',"openCardMgr()"]);
  rows.push(sndOn?['hdr.menu.mute','Mute sounds',"toggleSounds()"]:['hdr.menu.unmute','Unmute sounds',"toggleSounds()"]);
  return openPillMenu(e,t('hdr.more','More'),rows);
}
// Phones: the nav collapses into this menu, same destinations and order.
function navMenu(e){
  const rows=[['dash.tab.downloads','Downloads',"goDash('overview')"],['dash.tab.system','Usage & System',"goDash('system')"]];
  const w=document.getElementById('navWall');
  if(w && w.style.display!=='none'){
    const l=document.getElementById('navWallLbl'), k=l&&l.getAttribute('data-i18n');
    rows.push([k||'hdr.find',k?'Wall':'Find',"location.href='/wall'"]);
  }
  rows.push(['hdr.settings','Settings',"setView('settings')"],['hdr.manual','Manual',"openHelp('')"]);
  const so=document.getElementById('navSignout');
  if(so && so.style.display!=='none') rows.push(['hdr.signout','Sign out',"signOut()"]);
  const r=openPillMenu(e,t('hdr.navmenu','Menu'),rows);
  document.querySelectorAll('#ctxmenu button').forEach(b=>b.style.textTransform='capitalize');
  return r;
}
function queueMenu(e){
  const pill=document.getElementById('statusPill');
  if(pill && pill.classList.contains('down')) return false;
  const dlNow=!!(lastQ && lastQ.slots && lastQ.slots.some(s=>s.status==='Downloading'));
  const rows=[];
  if(paused){
    rows.push(['hdr.resume','Resume',"togglePause()"]);
  } else {
    rows.push(['hdr.pause','Pause',"togglePause()"]);
    if(dlNow) rows.push(['chip.q.pausenow','Pause now',"pauseNow()"]);
    rows.push(null,
      // Spelled as t() calls, not bare [key, English] pairs: extract.js
      // only scrapes t() calls, so these five were in no catalogue and
      // showed English in every locale.
      ['hdr.pausefor',t('hdr.pausefor','Pause for…'),''],
      ['hdr.pausefor.15',t('hdr.pausefor.15','15 min'),"pauseFor(15)"],
      ['hdr.pausefor.30',t('hdr.pausefor.30','30 min'),"pauseFor(30)"],
      ['hdr.pausefor.60',t('hdr.pausefor.60','1 hour'),"pauseFor(60)"],
      ['hdr.pausefor.180',t('hdr.pausefor.180','3 hours'),"pauseFor(180)"]);
  }
  rows.push(null, [offline?'hdr.menu.reconnect':'hdr.menu.disconnect',
    offline?'Reconnect to providers':'Disconnect from providers', "toggleOffline()"]);
  return openPillMenu(e, t('chip.q.label','Queue controls'), rows);
}
function busyMenu(e,tok){
  const rows=(BUSY_ACTS[tok]||[]).slice();
  if(BUSY_NOSTOP.has(tok)) rows.unshift(['chip.nostop','Finishes on its own - nothing to switch off',''],null);
  if(!rows.length) return false;                 // an unknown token from a newer daemon
  return openPillMenu(e, t('chip.menu.label','What to do about {what}',{what:busyLabel(tok)}), rows);
}
// The "+N" chip. Folding is a layout accident - the window was narrow,
// not the work unimportant - so the menu behind it must reach the same
// actions rather than being a list of names. Every folded subsystem's
// menu is inlined under a disabled heading row bearing its name.
//
// NOT a submenu, and that is a fix rather than a simplification: a nested
// open would anchor the second menu on the item that was just clicked,
// and closeMenu has already detached it, so every rect reads zero and
// the menu lands in the top-left corner of the window.
function busyMoreMenu(e){
  const rows=[];
  for(const tok of busyFolded){
    if(rows.length) rows.push(null);
    rows.push([null,busyLabel(tok),null]);                 // heading, rendered disabled
    // Same order as the chip's own menu: the sentence explaining why
    // there is no off switch comes BEFORE what there is instead, or it
    // reads as a footnote on the action above it.
    if(BUSY_NOSTOP.has(tok)) rows.push(['chip.nostop','Finishes on its own - nothing to switch off','']);
    for(const r of (BUSY_ACTS[tok]||[])) if(r) rows.push(r);
  }
  if(!rows.length) return false;
  return openPillMenu(e, t('chip.more.label','Other background work'), rows);
}
// Has the header spilled onto a second row? Compared against the logo,
// which is always on the first one.
//
// The sentinel is the LAST control in the header, not Pause. Pause was
// wrong by one element: Online/disconnect comes after it, so a strip
// wide enough to push only THAT onto a second row reported a header
// that fits, the fold stopped folding, and the control this whole
// mechanism exists to protect was the one left hanging - measured at
// 1440px with four chips up, netBtn on row two while headerWrapped()
// said false. Read off the DOM rather than by id so a control appended
// after this one inherits the job instead of silently taking the
// sentinel's place behind it.
function headerWrapped(){
  const h=document.querySelector('header');
  const l=h && [...h.children].reverse().find(el=>el.offsetParent!==null);
  if(!h||!l) return false;
  return Math.round(l.getBoundingClientRect().y) > Math.round(h.firstElementChild.getBoundingClientRect().y);
}
function foldBusyChips(){
  const box=document.getElementById('busyChips'), h=document.querySelector('header');
  if(!box||!h) return;
  // A page rendered while HIDDEN (loaded in a background tab, or the
  // app's own pane while another view is up) has no resolved layout:
  // every width reads 0, so every fit test says "wrapped" and the fold
  // below would fold the strip away against geometry that does not
  // exist - and stay that way, because the poll memo sees no change.
  // Show everything and re-fold when the page is actually visible.
  if(!h.getBoundingClientRect().width){
    box.innerHTML=busyChipHtml(busyAll,[]);
    busyFoldPending=true;
    return;
  }
  busyFoldPending=false;
  box.innerHTML='';
  // A narrow window wraps this header on its own, with no chips at all
  // (the phone layout). Folding cannot fix that and would only fold
  // everything away, so leave the chips alone and wrap with the rest.
  if(headerWrapped()){ box.innerHTML=busyChipHtml(busyAll,[]); return; }
  for(let n=busyAll.length;n>=0;n--){
    box.innerHTML=busyChipHtml(busyAll.slice(0,n),busyAll.slice(n));
    if(!headerWrapped()) return;
  }
}
function renderBusyChips(list){
  const key=(list||[]).join(',');
  if(key===busyShown) return;         // no DOM churn on unchanged polls
  busyShown=key; busyAll=list||[];
  foldBusyChips();
}
// The fit changes with the window, and the chip set may not - re-fold
// on resize (debounced; the poll would otherwise never revisit it).
addEventListener('resize',()=>{
  clearTimeout(window.__busyFoldT);
  window.__busyFoldT=setTimeout(foldBusyChips,150);
});
// ...and once the page is actually on screen, if the fold above had to
// give up on an unlaid-out header.
addEventListener('visibilitychange',()=>{
  if(!document.hidden && busyFoldPending) foldBusyChips();
});
async function tick(){
  if(ticking) return;                 // never stack overlapping polls
  ticking=true;
  // Cheap: a handful of localStorage reads and a string compare, and it
  // repaints only on a change. See `watchPresetState`.
  try{ watchPresetState(); }catch(_){}
  try{
    // One revisioned round-trip for everything the page shows: an
    // unchanged queue/history comes back null (stats always ride), and
    // discrete lifecycle events replace the old snapshot diffing - so
    // an idle refresh costs the same however large history grows.
    const win=histWindowExtra();
    const qwin=queueWindowExtra();
    const hrevSent=(win===histAppliedWin)?dashHRev:0;
    const qrevSent=(qwin===qAppliedWin)?dashQRev:0;
    // The events param is OMITTED on the very first poll: that primes
    // the cursor server-side (no replay of old toasts). From then on
    // the adopted cursor - zero included - is always sent, so a
    // daemon's first-ever event still reaches a page already watching.
    const r=await api('dashboard',
      `&queue_rev=${qrevSent}&history_rev=${hrevSent}`
      +(dashEHave?`&events=${dashESeq}`:'')+qwin+win);
    // A declined key is not an outage. While key entry is turned down
    // the daemon answers every poll with a 403 body, but the payload
    // fields are missing, the throw below fires, and the catch painted
    // "daemon unreachable" - and rang the connection-lost sound - for a
    // daemon that is up. Say what is actually missing, and offer the
    // same way back in as the strip. The daemon answering also settles
    // any earlier real outage.
    if(authFail(r)){
      const kp=document.getElementById('statusPill');
      kp.textContent=t('status.keyneeded','API key needed');
      kp.className='pill stale';
      setHtml('active',
        `<span class="bad">${esc(t('status.keyneeded','API key needed'))}</span> `
        +`<span class="dim">${esc(t('key.needed','This daemon needs its API key before the dashboard can show anything. Settings > Security has it on the machine running nzbfast.'))}</span> `
        +`<button class="ghost mini" onclick="reenterKey()">${esc(t('key.enter','Enter key'))}</button>`);
      syncHeroActive();
      if(wasOffline){ wasOffline=false; snd('conn', true); say('conn',t('say.connBack','Connection restored.')); }
      return;
    }
    if(r.queue){ lastQFull=r.queue; qAppliedWin=qwin; }
    if(r.history){ lastHist=r.history; histFull={}; histAppliedWin=win; }
    dashQRev=r.queue_revision||0;
    dashHRev=r.history_revision||0;
    const st=r.stats;
    const q=lastQFull;
    if(!q||!st) throw new Error('empty dashboard payload');
    renderBusyChips(st.busy);
    paused=q.paused;
    // Server state wins. The daemon persists offline across restarts and
    // a second browser tab can flip it, so the optimistic paint in
    // toggleOffline is only ever a head start on this line.
    offline=!!q.offline;
    paintNet();
    const pill=document.getElementById('statusPill');
    // `pause_int` is SAB's "minutes:seconds" since 31 Aug 2026 (it was
    // bare whole minutes before, which is not SAB's shape - see
    // sabcompat/units.rs). `parseInt` stops at the colon and so
    // still yields the MINUTES this name is about; it is spelled out
    // here because the field looks like a plain number and is not.
    const pmin=parseInt(q.pause_int)||0;
    // §129 4c: the first job ends the second empty state, and it ends it
    // HERE - the poll is what sees it arrive. checkWelcome re-reads the
    // daemon's own sticky `jobs_ever` rather than this page guessing
    // from one payload, and it can only ever remove .nojobs, so this
    // fires once and never puts anything back.
    if(document.body.classList.contains('nojobs')
       && ((q.slots||[]).length || (q.noofslots|0))) checkWelcome();
    // The queue's own `status` is the SABnzbd-compat field, and there a
    // non-empty queue reads "Downloading" whether or not anything is
    // moving - so a single paused or dedupe-held row left this pill
    // claiming a live download, pulsing green, with the speed at zero.
    // The *arrs keep that field as SAB defines it; the pill answers the
    // question it actually asks, off the slots.
    const downloading = !!(q.slots && q.slots.some(s=>s.status==='Downloading'));
    // The last job of a queue spends its whole tail with nothing on the
    // wire, and a pill reading "idle" over a job that is repairing or
    // unpacking is the same untruth as a row reading "downloading" over
    // it. Only consulted when nothing is actually downloading: while a
    // tail overlaps the next job's fetch, the download is the headline.
    const tailNow = (!downloading && q.slots) ? q.slots.find(isTail) : null;
    // The same untruth one layer earlier: a job can spend minutes in a
    // pipeline phase while its STATUS still reads Downloading (activity
    // carries the truth), and the pill said "downloading" over a wire
    // with nothing on it. When the one active job is in such a phase,
    // borrow the tail vocabulary - the status.* words the pill already
    // speaks - rather than minting new ones. Only when it is alone:
    // beside a second job that is fetching, the download is the
    // headline, same rule as the tail above.
    const dlNow = downloading ? q.slots.filter(s=>s.status==='Downloading') : [];
    const postWord = dlNow.length===1
      ? {verifying:'Verifying',repairing:'Repairing',extracting:'Extracting',finalizing:'Moving'}[dlNow[0].activity]||'' : '';
    const busy = downloading || !!tailNow;
    // A held queue is not "idle": the scheduler is refusing to start
    // (low disk / spent quota) and saying so beats a pill that reads
    // like nothing is wrong. The strip in the queue card carries the
    // numbers; the pill carries the word.
    // A pause nobody in the room made needs to say so: a schedule entry
    // fired and the queue stopped, which looks exactly like a deliberate
    // pause and sent people hunting for a fault. The daemon names the
    // source and, when it can promise one, the time it comes back.
    const psched = paused && q.pause_source==='schedule';
    const pwhen = psched && q.resume_at ? fmtClock(q.resume_at) : '';
    // §129 3e: the same reasoning as the schedule case, for the pause
    // nobody made at all. A queue that stopped because the output drive
    // stopped keeping up looks exactly like a deliberate pause, and the
    // one thing the user needs is the sentence that sends them to the
    // drive instead of to their ISP. The evidence hangs off the tooltip
    // and the drawer; the pill carries the claim.
    const pstore = paused && q.pause_source==='storage' && q.storage_pause;
    // The other pause that is not the whole story: Force priority runs
    // through a queue pause, so while a forced download is on the wire the
    // pill must not claim a queue that is standing still. The daemon names
    // the jobs (`pause_exempt`); the tooltip says why and how to stop one.
    const pforce = paused && Array.isArray(q.pause_exempt) && q.pause_exempt.length>0;
    pill.title = pstore ? storageEvidence(q.storage_pause)
      : pforce ? forcePillTitle(q)
      : '';
    pill.textContent = paused? t('status.paused','paused')+(
        pstore? ` · ${t('queue.storage.reason','output storage is not keeping up')}`
        : pwhen? ` · ${t('status.paused.sched','by your schedule until {t}',{t:pwhen})}`
        : psched? ` · ${t('status.paused.sched.open','by your schedule')}`
        : pmin? ` · ${t('status.minleft','{n}m left',{n:pmin})}` : '')
        + (pforce? ` · ${t('status.paused.force','forced downloads keep running')}` : '')
      : (visibleHold(q) && !busy ? t('status.held','held')
      : tailNow ? tStatus(tailNow.status)
      : postWord ? tStatus(postWord)
      : tStatus(downloading?'Downloading':'Idle'));
    // Dot colour is the on/off/neutral story (ruled 30 Aug 2026): green
    // while work is on the wire, red when the queue is paused (off - a
    // schedule or storage pause is off too, and red doubly fits a drive
    // that cannot keep up), dim when merely idle or held (nothing wrong,
    // just nothing running). An unreachable daemon is painted `down` (red)
    // in the catch below. Work in progress gets the pulsing dot; a still
    // green one beside "Extracting" would read as an unpack that stopped.
    pill.className = 'pill' + (paused?' off':busy?' live':' stale');
    paintPauseBtn();
    const pnb=document.getElementById('pauseNowBtn');
    if(pnb) pnb.style.display = (downloading && !paused) ? '' : 'none';
    // `busy`, not `downloading`: collapsing the hero to its idle layout
    // while a job repairs or unpacks hides the one card that says so.
    updateIdleCompact(busy);
    // Update banner: rides the queue poll. Notify-only - the chip just
    // links to the download page; nzbfast never installs updates itself.
    const uc=document.getElementById('updChip');
    if(q.update_version){
      uc.style.display='';
      // classList, not className: a poll landing mid-ring must not wipe
      // the .attn class and cut the animation short.
      uc.classList.add('upd');
      if(updAttnFor!==q.update_version){
        updAttnFor=q.update_version;
        uc.classList.remove('attn'); void uc.offsetWidth; uc.classList.add('attn');
      }
      updVersion=q.update_version;
      // In a container the download page is a dead end: nzbfast cannot
      // replace its own files there, and the image is the update channel.
      // Same chip, different destination - the recipe that applies.
      if(q.container){
        uc.textContent='⬆ '+t('upd.container','v{v} available - how to update',{v:q.update_version});
        uc.title=t('hdr.upd.container.title','Show how to update the container');
        uc.onclick=cuOpen;
      }else if(q.flatpak){
        // Same dead end as a container, different channel: a Flatpak is
        // updated by Flatpak, and the release page's tarballs would put
        // a second, unmanaged copy on the machine.
        uc.textContent='⬆ '+t('upd.flatpak','v{v} available - how to update',{v:q.update_version});
        uc.title=t('hdr.upd.flatpak.title','Show how to update the Flatpak');
        uc.onclick=fuOpen;
      }else{
        uc.textContent='⬆ '+t('upd.download','v{v} available - download',{v:q.update_version});
        uc.title=t('hdr.upd.title','Open the download page for the new version');
        uc.onclick=()=>window.open('https://github.com/nzbfast/nzbfast/releases/latest','_blank');
      }
    } else { uc.style.display='none'; updVersion=''; }
    // Rides the same poll as the update chip: no key set, and not the
    // operator's deliberate choice.
    openApiNotice(!!q.open_api && !q.open_optin);
    portLockNotice(q.port_locked);
    finishNotice(q.finish_action);
    finishChip(q.finish_action);
    // Reflect the daemon's limit state unless the user has the menu open.
    // A custom limit (e.g. set via the settings page or API) gets its own
    // option instead of a silently blank select.
    const ls=document.getElementById('limitSel');
    if(document.activeElement!==ls){
      // Inside the same guard as the value sync: rebuilding a select's
      // options while its menu is open is how a pick gets eaten.
      syncLimitPresets(ls, +q.line_speed||0);
      let want = q.auto_speed ? 'auto' : String(q.speedlimit_abs||0);
      // A percentage preset is stored as an ABSOLUTE limit - the daemon
      // resolves it against the line speed on the way in - so match it
      // back to the preset that produced it, or every 25% pick would come
      // back labelled "(custom)" on the very next poll.
      if(!q.auto_speed && (+q.line_speed||0)>0 && (+q.speedlimit_abs||0)>0){
        const line=+q.line_speed, abs=+q.speedlimit_abs;
        const p=LIMIT_PCTS.find(p=>Math.floor(line*p/100)===abs);
        if(p) want='pct:'+p;
      }
      if(![...ls.options].some(o=>o.value===want)){
        let c=document.getElementById('limitCustom');
        if(!c){ c=document.createElement('option'); c.id='limitCustom'; ls.appendChild(c); }
        c.value=want; c.textContent=fmtRate((q.speedlimit_abs||0)/1e6)+' '+t('hdr.limit.custom','(custom)');
      }
      ls.value = want;
      // The auto governor picks a real number every second and the
      // select said only "auto", which reads as "no limit" - the one
      // thing it is not. speedlimit_abs IS that live number while auto
      // is on, so the option can say what auto currently means.
      const ao=[...ls.options].find(o=>o.value==='auto');
      if(ao){
        const now=(q.speedlimit_abs||0)/1e6;
        ao.textContent = (q.auto_speed && now>0)
          ? t('hdr.limit.autonow','auto · {r} now',{r:fmtRate(now)})
          : t('hdr.limit.auto','auto · yield to LAN');
      }
      // Whose cap this is. A limit a schedule entry applied looked
      // exactly like one the operator typed, so an unexpected 4 MB/s
      // read as a broken limiter rather than the schedule working.
      const lsrc=document.getElementById('limitSrc');
      if(lsrc){
        const sched = q.limit_source==='schedule' && !q.auto_speed && (q.speedlimit_abs||0)>0;
        lsrc.style.display = sched?'':'none';
        if(sched){
          lsrc.textContent=t('hdr.limit.sched','your schedule');
          lsrc.title=t('hdr.limit.sched.title','A schedule entry set this limit. Change it here to override it until the next entry fires.');
        }
      }
      const cap=document.getElementById('spdCap');
      if(cap){
        const lim=(+q.speedlimit_abs||0);
        if(q.auto_speed){ cap.style.display=''; cap.textContent='auto'; }
        else if(lim>0){ cap.style.display=''; cap.textContent=fmtRate(lim/1e6); }
        else cap.style.display='none';
      }
    }
    linkPeak=(+q.link_peak||0)/1e6; linkPeakSrc=q.link_peak_src||'';
    // The units verdict rides the same poll as the anchor it explains.
    const lh=!!q.link_line_hint;
    if(lh!==lineHint){ lineHint=lh; renderTuneHint(); }
    // `kbpersec` is SAB's field and SAB's units: KiB/s, two decimals
    // (`"%.2f" % (bps / KIBI)`). It divided by 1e3 and printed none
    // until 31 Aug 2026, so this line took it as decimal kB/s; both
    // halves moved together, and the chart's own axis stays decimal
    // MB/s like `prefetch_bps` and `link_peak` beside it.
    let mbps=(parseFloat(q.kbpersec)||0)*1024/1e6;
    // Guard against the daemon's end-of-job rate spike (kbpersec computed
    // over ~zero elapsed): anything past ~40 Gbps isn't a real line, so
    // fall back to the last good sample instead of polluting the chart.
    if(mbps>5000) mbps = speedHist.length? speedHist[speedHist.length-1] : 0;
    push(speedHist,mbps);
    // Lockstep with speedHist - same guard, same push, every tick. Drift
    // between the two would slide the second trace away from the moment
    // it belongs to, which is exactly what sampleT exists to prevent for
    // the event marks.
    let pfmbps=(+q.prefetch_bps||0)/1e6;
    if(pfmbps>5000) pfmbps = pfHist.length? pfHist[pfHist.length-1] : 0;
    push(pfHist,pfmbps);
    // Driven from the POLL and not from renderSpeedNumber, which only
    // fires when the shown speed moves: the whole case this exists for
    // is an early start running while the active job sits flat, and
    // there the hero number never changes at all.
    renderPrefetchNow();
    push(sampleT, Date.now());
    push(emaHist, emaHist.length? emaHist[emaHist.length-1]*0.85+mbps*0.15 : mbps);
    lastSample=performance.now();
    // The history just shifted one slot left; shift the smoothed scroll
    // phase with it so the glide stays continuous no matter how early or
    // late this sample landed (API latency jitters arrival times - a
    // hard reset here is what made the chart judder back and forth).
    chartFrac=Math.max(-1.5, chartFrac-1);
    targetSpeed=mbps; speedSuffix=paused?' · '+t('status.paused','paused'):'';
    speedSounds(mbps);
    if(MOTION_OFF) drawSpeed(0);
    drawHistogram();

    // Whole-queue remaining + ETA in the tab title (useful when backgrounded).
    // Both come off the header, not out of the rows: the queue is paged
    // now, and a sum over the page is not a fact about the queue. The
    // daemon accumulates both on the walk that visits every job.
    const totLeft=parseFloat(q.mbleft)||0;
    // Bytes the current rate will actually work through. A paused item -
    // and a duplicate held at Duplicate priority is paused - contributes
    // size but never time, so counting it inflated the header ETA past
    // the last row's own figure. renderQueue() already filters this way
    // for the per-row ETAs; the two must not disagree - which is why
    // `mbleft_runnable` is summed with exactly that filter daemon-side.
    const runLeft=parseFloat(q.mbleft_runnable)||0;
    // Burn-down samples only while downloading; a drained queue resets it.
    burnLive = q.slots.some(s=>s.status==='Downloading');
    // MiB, as `mbleft` arrives; the caption formats them. The chart's
    // scale is the queue's own total (`mb`, same unit, whole queue), kept
    // in burnTotal - see drawBurn for why the top is not the window max.
    // TODO 200: a queue holding only finishing rows is not a frozen
    // download - "0.00 MiB left" over a flat line read as download
    // trouble on a job whose download was over. Drop the series, as an
    // empty queue does; a paused or held queue keeps its frozen chart.
    burnTotal=parseFloat(q.mb)||0;
    if(burnLive) push(burnHist, totLeft);
    else if(!qCount(q)||(totLeft<=0&&q.slots.length&&q.slots.every(isTail))) burnHist.length=0;
    if(MOTION_OFF) drawBurn(0);
    document.title = (mbps>0 && !paused) ? `${fmtRate(mbps)} · nzbfast`
      : (qCount(q)? 'nzbfast · '+(paused?t('status.paused','paused')
        : tailNow?tStatus(tailNow.status):t('status.idle','idle')) : 'nzbfast');

    // The job this card is ABOUT: whatever is downloading, else whatever
    // is in its post-network tail, else the next row that could actually
    // start.
    //
    // It used to fall back to `q.slots[0]` - the first row, whatever it
    // was. A queue whose head is held or paused therefore named, under a
    // live speed trace, a job that was not running and would not start
    // on its own; a tester watched a held duplicate sit there for days
    // reading "0% · - left", which is what this panel prints when there
    // is no rate to divide by. The header's own `runLeft` a few lines up
    // already draws exactly this line ("a paused item - and a duplicate
    // held at Duplicate priority is paused - contributes size but never
    // time"), and the two must not disagree. The queue card still lists
    // the row, with the ⏫ that releases it; this card is about work in
    // progress.
    const act=q.slots.find(s=>s.status==='Downloading')
      ||q.slots.find(s=>isTail(s))
      ||q.slots.find(s=>s.status==='Queued');
    if(act){
      // This card is about ONE job, so its time left is that job's own
      // (jobEta): the line's rate would add a successor's bytes to a job
      // draining behind it. A card pinned to a queued row falls back to
      // its own bytes over the line.
      const left=parseFloat(act.mbleft)||0, est=jobEta(act,mbps,left);
      setHtml('active',
        `<div style="display:flex;justify-content:space-between;font-size:var(--fs-md)">
           <span style="min-width:0">${esc(act.filename||act.name)}${isTail(act)?'':forceChip(act)}</span>
           <span class="dim mono">${isTail(act)
             // Pinned to a finishing job (nothing is downloading behind
             // it): "100% · 0:00:00 left" beside a full bar is the
             // reading that could not be told from a stalled one.
             ? esc(tStatus(act.status))
             : `${act.percentage}% · ${est.kind==='stalled'
                 ? `<span class="warn">${t('queue.eta.stalled','stalled')}</span>`
                 : t('queue.timeleft','{t} left',{t:fmtEta(est.kind==='eta'?est.secs:Infinity)})}`}</span></div>
         <div class="bar u-mt-6px"><i style="width:${act.percentage}%"></i></div>
         ${(()=>{
           // What the bytes say this download IS, spelled out where the
           // eye already rests (testers asked where to find it).
           // Nothing renders until the probe has an answer.
           //
           // This is now the ONLY place the active panel says it. The
           // media and shape chips used to ride the name line directly
           // above, carrying exactly these two facts - so the panel
           // printed each one twice, once at glance size and once in
           // full, a few pixels apart. The chips still ride every queue
           // and history row, where the name line is all there is.
           const why=act.media?mediaWhy(act.media):[];
           const facts=[act.media?mediaLabel(act.media):'',
             String(act.archive_shape||'').split(/\s+/).filter(Boolean).slice(0,8)
               .map(k=>k in SHAPE_EN?t('shape.'+k,SHAPE_EN[k]):k).join(' · ')]
             .filter(Boolean).join('   ·   ');
           if(!facts) return '';
           // The one thing the chip carried that a plain line does not:
           // the bytes DENYING the name. Losing the chip must not lose
           // that, so the warning moves onto this line - same ⚠, same
           // sentences, same colour it had as a chip.
           const tip=why.length
             ? t('media.mismatch','This file does not match its name.')+' '+why.join(' ')
             : t('shape.title','What this download turned out to be.');
           return `<div class="${why.length?'warn':'dim'}" style="margin-top:5px;font-size:var(--fs-sm)" title="${escA(tip)}">${why.length?'⚠ ':''}${esc(facts)}</div>`;
         })()}`);
    } else if(qCount(q)){
      // Items, but not one of them can start. "idle · drop a .nzb here"
      // over three held rows is the same untruth from the other side,
      // and it hides the one thing worth saying: the queue is not
      // empty, it is blocked, and the rows below say on what.
      setHtml('active',`<span class="dim">${
        tn('queue.nonerunning',qCount(q),
           'nothing running · {n} item held or paused',
           'nothing running · {n} items held or paused')}</span>`);
    } else setHtml('active','');
    syncHeroActive();

    document.getElementById('qcount').textContent=qCount(q)
      ?`${tn('queue.count',qCount(q),'{n} item','{n} items')}${runLeft>0&&mbps>0?` · ${t('queue.timeleft','{t} left',{t:fmtEta(queueEtaSecs(q,runLeft,mbps))})}`:''}`:'';
    // SABnzbd's third cell: the queue's time left as h:mm:ss while the line
    // is working through it. Any other state keeps its word (paused, idle,
    // verifying...), which the cell's aria-label carries when the clock
    // is up so a screen reader still hears what the queue is doing.
    { const pe=document.getElementById('statusPill');
      const secs = (!paused && downloading && !tailNow && !postWord && runLeft>0 && mbps>0)
        ? queueEtaSecs(q,runLeft,mbps) : 0;
      if(pe) pe.classList.toggle('eta', !!(isFinite(secs) && secs>0));
      if(pe && isFinite(secs) && secs>0){
        pe.setAttribute('aria-label',pe.textContent);
        const n=Math.round(secs), h=Math.floor(n/3600), m=Math.floor(n%3600/60), x=n%60;
        pe.textContent=h+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0');
      } else if(pe) pe.removeAttribute('aria-label'); }
    lastQ=q; lastStats=st; lastMbps=mbps;
    // Per-job server contribution baseline: snapshot the cumulative
    // per-server byte counters when a job goes active; the drawer shows
    // the delta. (A page opened mid-job baselines from its first tick.)
    const actDl=q.slots.find(s=>s.status==='Downloading');
    if(actDl && jobBase.id!==actDl.nzo_id)
      jobBase={id:actDl.nzo_id, bytes:Object.fromEntries(
        rowKeys(st.servers).map((k,i)=>[k,st.servers[i].bytes||0]))};
    if(!actDl) jobBase={id:null,bytes:{}};
    // A row missing from a PAGE has not left the queue - only close the
    // drawer when the payload could have contained it.
    if(openDrawer && !qTruncated(q) && !q.slots.some(s=>s.nzo_id===openDrawer))
      openDrawer=null;
    renderQueue();
    // Open history drawers on disk-full failures show LIVE free space:
    // re-render just those spans from the fresh diskspace1 so the
    // number moves - and the Retry button appears - without the user
    // reopening the drawer.
    for(const el of document.querySelectorAll('[data-dspace]')){
      // The drawer that rendered this span cached the row's full record
      // (summaries no longer carry the space fields).
      const hs=histFull[el.dataset.dspace];
      if(hs) setHtml(el, histSpaceHtml(hs));
    }
    // ...and the row-level twins, off the summary the list rendered
    // from - the list only re-renders when the history revision moves,
    // and free space moves without it.
    for(const el of document.querySelectorAll('[data-rspace]')){
      const hs=(lastHistSlots||[]).find(x=>x.nzo_id===el.dataset.rspace);
      if(hs) setHtml(el, histRowSpace(hs));
    }
    // "Ask at once" (password_prompt=now): the moment a running
    // download raises password_needed, prompt - once per job, so a
    // Cancel is respected and the 🔑 row badge and drawer button carry
    // on from there. Other modes get the badge only; "done" asks at
    // completion (handleLifeEvents), "never" not at all.
    pwPromptMode=q.password_prompt||'done';
    eatVolMode=q.unpack_eat_volumes||'off';
    previewMode=q.preview||'metadata-only';
    if(pwPromptMode==='now') for(const s of q.slots){
      if(s.password_needed && !pwLiveAsked.has(s.nzo_id)){
        pwLiveAsked.add(s.nzo_id);
        snd('password');
        say('password', t('say.password','Password needed for {name}.',{name:sayShort(s.filename||s.name)}));
        pwAskQueue.push({id:s.nzo_id, name:s.filename||s.name||''});
      }
    }
    // Drained by every poll, so an ask that had to wait opens on the next.
    if(pwAskQueue.length) setTimeout(pwAskDrain, 100);
    // Watch-folder files still sitting in the folder, one line each.
    const wf=q.watch_failed||[];
    const wfEl=document.getElementById('watchFailed');
    wfEl.style.display=wf.length?'':'none';
    // U8: same contract as the hold banner - the control that answers
    // the sentence, beside the sentence. Only when a REAL failure is
    // on the strip (`ingested` rows are housekeeping, their files are
    // in hand); the responsible settings live on the Watch folder card.
    if(wf.length) setHtml(wfEl, wf.map(watchFailRow).join('')
      +(wf.some(f=>!f.ingested)
        ? `<div class="u-m-2px-0"><button class="ghost mini" title="${escA(t('queue.wf.settings.title','Open the Watch folder settings.'))}" onclick="landOnRow('s_watch')">⚙ ${esc(t('queue.wf.settings','Watch folder settings'))}</button></div>`
        : ''));
    // Deletes that took the record and left the files. Not a moment that
    // scrolls past: the folder is still there, so the strip stays until
    // the user dismisses it, and it is rendered from the payload every
    // tick, seeded or not. §129 1b(b): the once-each TOAST that nudges
    // towards this strip is a moment, and it comes off the event ring
    // now (`job.delete_kept` in handleLifeEvents) - this array is no
    // longer diffed against anything.
    const dk=q.delete_kept||[];
    const dkEl=document.getElementById('deleteKept');
    dkEl.style.display=dk.length?'':'none';
    if(dk.length) setHtml(dkEl, dk.map(deleteKeptRow).join(''));

    // §188: the history re-derivation's one-time note. Kept until
    // dismissed rather than toasted, because the pass that raises it
    // runs at startup - after an auto-update, that is a daemon nobody
    // is watching, and a toast into an empty room is not telling
    // anyone anything.
    const hu=q.hist_upgraded, huEl=document.getElementById('histUpgraded');
    huEl.style.display=hu?'':'none';
    if(hu) setHtml(huEl, histUpgradedRow(hu));

    const h=lastHist||{slots:[],noofslots:0,counts:{}};
    // §129 1b: toasts/sounds/notifications come from the daemon's own
    // lifecycle events now (seq-cursored, no replay on a fresh page) -
    // watchHistory's snapshot diffing is gone.
    handleLifeEvents(r);
    if(wasOffline){ wasOffline=false; snd('conn', true); say('conn',t('say.connBack','Connection restored.')); }
    drawVerifyHealth(h.slots);
    const c=h.counts||{};
    const done=c.done||0;
    const failed=c.failed||0;
    renderHistory(h.slots);

    pipeline(st,mbps,qCount(q),done,failed);
  }catch(e){
    // An unreachable daemon's last-known chips would be a claim about
    // work nobody can verify - clear them with the pill.
    renderBusyChips([]);
    // `down` gives the pill its red dot (off = red, and unreachable is the
    // hardest off there is) AND is what queueMenu checks before offering a
    // menu of requests that cannot be made - the class was referenced there
    // but never actually set, so both had been dead until now.
    { const dp=document.getElementById('statusPill');
      dp.textContent=t('status.unreachable','unreachable'); dp.className='pill down'; }
    // "daemon unreachable" and then nothing: the page IS still polling
    // (every PERIOD seconds, and it recovers by itself the moment the
    // daemon answers), but it never said so, and a stopped-looking page
    // is what makes someone restart a daemon that was only mid-update.
    setHtml('active',
      `<span class="bad">${esc(t('status.daemonDown','daemon unreachable'))}</span> `
      +`<span class="dim">${esc(t('status.daemonDown.retry','still trying, every {s} s',{s:PERIOD}))}</span> `
      +`<button class="ghost mini" onclick="tick()">${esc(t('status.daemonDown.now','try now'))}</button>`);
    syncHeroActive();
    if(!wasOffline){ wasOffline=true; snd('conn', false); say('conn',t('say.connLost','Connection to nzbfast lost.')); }
  }finally{ ticking=false; }
}

