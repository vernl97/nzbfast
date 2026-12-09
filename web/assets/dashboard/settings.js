// Dashboard module: settings.js (split from the oversized dashboard modules)
// Source modules: settings.js
import { authHeaders, sessionLapsed } from '../shared/auth.js';
import { mountMarkup } from '../shared/dom.js';
import { revealSignoutPill } from '../shared/signout.js';
import { initAppearanceControls } from './appearance.js';
import { applyUnitMode, fmtBytes } from './charts.js';
import { MOTION_OFF, UNIT_BITS, _set_keyDeclined, _set_nzbkeyMem, _set_urlKey, actArgs, adoptKey, api, authFail, busy, durNotice, durNoticeSaved, ensureKey, esc, fetchFail, key, keyDeclined, keyEpoch, keyFinish, keyHandoff, keyNotice, keyPrompt, keyRotateEnd, keyRotateStart, keyRotating, lineHint, mustOk, nzbkeyMem, readJson, setHtml, signInIfAsked, t, tErr, tn, urlKey } from './core.js';
import { EVICT_KIND_BOXES, SB_CAT_BOXES, evictToggles, predbToggles, refreshCorrConfirm, refreshDbState, refreshPesto, refreshPredb, refreshPredbCorr, refreshProbe7z, refreshScoreboard, refreshSearchLog } from './diagnostics.js';
import { IDX_ON, LOCALE } from './env.js';
import { renderHistory } from './history.js';
import { idxLeftoverLine } from './indexer-logs.js';
import { _set_inSettings, _set_srvAutoConn, _set_srvList, _set_srvTuned, inSettings, paintLadderServers, srvIndexOf, srvList } from './ladder.js';
import { HIST_ROWS, _set_HIST_ROWS, applyChipColor, applyHistColor, setDashTab } from './layout.js';
import { initMovePace } from './queue-actions.js';
import { loadRemote, renderServers, saveServer } from './servers.js';
import { LIST_SAVERS, RULEWARN, parseSchedText, renderArr, renderCatFiles, renderCats, renderFeeds, renderIdx, renderNotify, renderSched, renderSmart, stageSchedule } from './settings-lists.js';
import { checkWelcome, renderPresetState, renderSetup } from './setup.js';
import { toast } from './upload.js';
import { _set_wlCats, loadInterests, wlCats } from './watchlist.js';


export async function srvNowIndex(key,hint){ return (await srvNowRecord(key,hint)).i; }

// srvNowIndex plus the server's CURRENT record, for a caller that has to
// judge the server itself (the ladder's paid-block confirm) and not only
// address it. `s` is null whenever `i` is -1.

export async function srvNowRecord(key,hint){
  const cfg=await api('get_config');
  const cur=((cfg&&cfg.config||{}).nzbfast||{}).servers;
  if(!cur){ toast(tErr(cfg&&cfg.error)||t('err.failed','failed'), true); return {i:-1, s:null}; }
  const i=srvIndexOf(cur,key,hint);
  if(i<0){ toast(t('srv.listchanged','The server list has changed since this was shown. Check it and try again.'), true); loadSettings(); }
  return {i, s:i>=0?cur[i]:null};
}

// Mirrors conntune::STALE_SECS / EXPIRE_SECS / knee_applies
// (crates/nzbfast-core/src/conntune.rs). A stored knee past its re-probe
// appointment still caps jobs and every surface says how old it is; one
// past FOUR appointments is not applied at all, so a row that goes on
// saying "auto-tuned from 24" is announcing a cap that no longer exists
// - the same lie the suspect and pinned exclusions below are for. An
// entry with no probe time (checked 0) cannot be vouched for as fresh
// and counts as expired, exactly as it does in Rust.

export const TUNE_STALE_D=7, TUNE_EXPIRE_D=TUNE_STALE_D*4;

export function tuneAgeDays(kn){return kn&&kn.checked>0?Math.max(0,(Date.now()/1000-kn.checked)/86400):null;}

export function tuneStale(kn){const d=tuneAgeDays(kn);return d===null||d>TUNE_STALE_D;}

export function tuneExpired(kn){const d=tuneAgeDays(kn);return d===null||d>TUNE_EXPIRE_D;}

export function tuneApplies(kn){return !!kn&&kn.connections>0&&!kn.suspect&&!tuneExpired(kn);}

// The chip that says how old the measurement behind a cap is. Only
// past the appointment: TODO 184's rule is that a healthy row is
// unchanged and the clause appears when there is something to say.

export function tuneAgeChip(kn){
  return tuneStale(kn)&&tuneAgeDays(kn)!==null
    ? ` · <span class="dim">${t('prov.tuned.age','measured {d}d ago',{d:Math.floor(tuneAgeDays(kn))})}</span>`
    : '';
}

// host → the connection count a job would ask this server for if nothing
// capped it: the smaller of the global Connections setting and the
// server's own configured count. The Providers card needs it to say
// "auto-tuned from 24" instead of an unexplained "6/6".

export let srvAsked={};

// host → the server's own configured connection count, untouched by the
// global setting: the provider-account fact the "using M of N" row
// reports as N.

export let srvMax={};

export function noteServerConfig(c){
  _set_srvList(c.servers||[]); _set_srvTuned(c.conntune||{}); _set_srvAutoConn(!!c.auto_connections);
  paintLadderServers(srvList);
  const g=+c.connections||0;
  srvAsked={}; srvMax={};
  for(const s of srvList){
    srvAsked[s.host]=Math.min(g||s.connections||0, s.connections||0)||0;
    srvMax[s.host]=+s.connections||0;
  }
}

// Back/Forward support: moving between views (queue / usage / settings
// groups) is a history ENTRY once the page has finished its first route;
// everything before that, and the hash writes applyRoute() makes while it
// is obeying the address bar, only rewrite the current entry.

export let navReady=false, navRouting=false;

export function _set_navReady(__v){ return (navReady = __v); }

export function _set_navRouting(__v){ return (navRouting = __v); }

export function navWrite(hash, replace){
  if(location.hash===hash) return;
  const url=location.pathname+location.search+hash;
  if(navReady && !navRouting && !replace) history.pushState(null,'',url);
  else history.replaceState(null,'',url);
}

// Switch between the two views this page owns. Takes an explicit
// destination rather than toggling, so the same call always lands in the
// same place - the nav pills are destinations now, not a switch.

export function setView(which){
  const want = which==='settings';
  if(!want && inSettings && hasPendingSettings()){
    if(!confirm(t('save.leave.confirm','You have unsaved settings changes. Leave without saving?'))) return false;
  }
  const changed = want!==inSettings;
  _set_inSettings(want);
  document.getElementById('dashview').style.display=want?'none':'';
  document.getElementById('settingsview').style.display=want?'':'none';
  // Mark where you are; never rename or remove a nav item.
  document.body.classList.toggle('in-settings',want);
  syncNavPills();
  // Deep-linkable, which is what lets the wall link straight to settings.
  // A sub-path (#settings/g/<group> or #settings/<card>) is preserved:
  // setGoGroup owns it from here.
  const sub = want && location.hash.startsWith('#settings/');
  const sysTab = document.getElementById('dashview').dataset.dashtab==='system';
  const hash = want?(sub?location.hash:'#settings'):(sysTab?'#usage':'');
  navWrite(hash);
  // Arriving from a nav pill (no sub-path) lands on the first group.
  if(want){ initSetShell(); if(!setGroup) setGoGroup('start', true); }
  if(changed){
    // Native-feel view transition: fade+rise the incoming view.
    const v=document.getElementById(want?'settingsview':'dashview');
    v.classList.remove('viewanim'); void v.offsetWidth; v.classList.add('viewanim');
  }
  if(want){ loadSettings(); loadRemote(); idxLeftoverLine(); }
  else checkWelcome(); // back to dashboard - a server may have been added
  return false;
}

// One nav, three places: the dashboard's two pages and Settings. The
// pill marked .on is the page you are looking at (aria-current too).

export function syncNavPills(){
  const sys=document.getElementById('dashview').dataset.dashtab==='system';
  const mark=(id,on)=>{ const el=document.getElementById(id); if(!el) return;
    el.classList.toggle('on',on); if(on) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current'); };
  mark('setPill', inSettings);
  mark('navDash', !inSettings && !sys);
  mark('navSystem', !inSettings && sys);
}

// Nav pill for either dashboard page: leave Settings if needed, then pick the page.

export function goDash(tab){
  if(inSettings) setView('dash');
  setDashTab(tab);
  return false;
}

// Kept because other call sites (and the welcome banner) say "show me
// settings"; it is now unambiguous rather than a toggle.

export function showSettings(){ return setView('settings'); }


// The logo steps to the next screen: dashboard, settings, then the wall
// when its pill is visible (the wall's own logo links back home, closing
// the loop). An extra affordance only - the nav pills stay the canonical
// way around, so this never has to be discovered.

export function logoCycle(){
  if(!inSettings) return setView('settings');
  const w=document.getElementById('navWall');
  if(w && w.style.display!=='none'){ location.href='/wall'; return false; }
  return setView('dash');
}


// ---- §Stage2: getting around Settings -------------------------------
// Twenty cards, 88 rows and 100 controls used to be one flat scroll with
// no way into it (measured 8,813 px at 1440x1000). The cards are
// unchanged; these three things are new: a rail that shows one group at a
// time, a search that reads every label AND every hint across all groups
// at once, and an Essential switch for the tuning knobs.
//
// Group membership lives on the cards themselves (data-sg/data-sk), so a
// new settings card joins the rail by being written, with no list to keep
// in sync here.

export const SETGROUPS=[
  {k:'start',   i:'set.g.start',    d:'Servers',    ic:'i-bolt'},
  {k:'download',i:'set.g.download', d:'Downloads',  ic:'i-dl'},
  {k:'organise',i:'set.g.organise', d:'Files',      ic:'i-folder'},
  {k:'discover',i:'set.g.discover', d:'Sources',    ic:'i-search'},
  {k:'alerts',  i:'set.g.alerts',   d:'Alerts',     ic:'i-vol-on'},
  {k:'look',    i:'set.g.look',     d:'Appearance', ic:'i-grid'},
  {k:'system',  i:'set.g.system',   d:'System',     ic:'i-settings'},
];

export let setGroup=null;

// Cards the rail can show. A card hidden by the indexer switch is
// filtered out here rather than at each call site, so the per-group
// counts in the rail match what is actually on screen - a rail reading
// "8" over six visible cards is the kind of small wrongness that makes
// people hunt for a card that is not there.

/** @type {() => HTMLElement[]} */
export const setCards=()=>/** @type {HTMLElement[]} */([...document.querySelectorAll('#setMain .card.set')]
  .filter(c=>IDX_ON||!c.classList.contains('idxon')));

export const setSmooth=()=>MOTION_OFF?'auto':'smooth';


// The rail is the ONE part of the settings shell that carries translated
// text, and initSetShell runs once - it used to render the rail inline, so
// whenever the shell was built before the catalogue fetch resolved (a load
// straight into the settings view, every time) the seven group names stuck
// on English in all 27 locales for the life of the page, and a locale
// switch did not shift them either. Split out so applyI18n can re-render it.

export function buildSetRail(){
  const rail=document.getElementById('setRail');
  if(!rail) return;
  mountMarkup(rail, SETGROUPS.map(g=>{
    return `<button type="button" data-g="${g.k}" data-act="go-group" data-args="${actArgs(g.k)}">`+
      `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${g.ic}"/></svg>`+
      `<span>${esc(t(g.i,g.d))}</span></button>`;
  }).join('')+'<hr>'+
    `<button type="button" data-g="*" data-act="go-group-all">`+
    `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-list"/></svg>`+
    `<span>${esc(t('set.g.all','All settings'))}</span></button>`);
  // setGoGroup marks the active button; re-rendering dropped that class.
  if(typeof setGroup!=='undefined' && setGroup){
    const b=rail.querySelector(`button[data-g="${setGroup}"]`);
    if(b) b.classList.add('on');
  }
  syncRailUnsaved();
}

export function cardTitleText(c){
  const h=c&&c.querySelector('h3'); if(!h) return '';
  return [...h.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()
    || (h.textContent||'').trim();
}

export function renderSetJumps(){
  const box=document.getElementById('setJumps'); if(!box) return;
  if(document.body.classList.contains('setsearching') || setGroup==='*'){
    box.style.display='none'; box.replaceChildren(); return;
  }
  const vis=setCards().filter(c=>!c.classList.contains('sghide'));
  if(vis.length<3){ box.style.display='none'; box.replaceChildren(); return; }
  box.replaceChildren();
  vis.forEach(c=>{
    const b=document.createElement('button');
    b.type='button';
    b.textContent=cardTitleText(c);
    b.onclick=()=>{
      c.scrollIntoView({block:'start',behavior:setSmooth()});
      c.classList.remove('clickflash'); void c.offsetWidth; c.classList.add('clickflash');
    };
    box.appendChild(b);
  });
  box.style.display='';
}

export function initSetShell(){
  const self=/** @type {typeof initSetShell & {done?: boolean}} */(initSetShell);
  if(self.done) return; self.done=true;
  setRowHints();
  const main=document.getElementById('setMain');
  // Document order followed implementation history - Appearance first,
  // Security and Run state last - so reorder once to match the rail.
  // #setpaths is a footer, not a card, and stays last.
  const paths=document.getElementById('setpaths');
  SETGROUPS.forEach(g=>setCards().filter(c=>c.dataset.sg===g.k).forEach(c=>main.appendChild(c)));
  if(paths) main.appendChild(paths);
  buildSetRail();
  // Essential mode is remembered per browser and defaults OFF: hiding a
  // control someone was looking for is worse than a longer page.
  const ess=localStorage.nzbfastSetEssential==='1';
  /** @type {HTMLInputElement} */(document.getElementById('setEssential')).checked=ess;
  setEssentialMode(ess);
  renderSetJumps();
}


// Lift each row's hint out of its <label> so it can occupy a third grid
// column. Done in the DOM, not by rewriting the markup: rows contain
// nested divs (pathrow, contrastReport, the colour swatches), so there is
// no reliable regex for a row's end.
//
// This also fixes an accessibility flaw that predates the layout. The hint
// sat INSIDE the label, so every control's accessible name was the label
// plus a whole paragraph - screen readers read the lot before saying what
// the control was. Out here it becomes a description instead, referenced
// by aria-describedby, which is what it always was.

export let _hintSeq=0;

export function setRowHints(){
  for(const row of document.querySelectorAll('#settingsview .set .row')){
    const kids=[...row.children];
    const label=kids[0];
    if(!label || label.tagName!=='LABEL') continue;
    let hint=label.querySelector(':scope > .hint');
    // --- the layout half: lift the hint into a third grid column.
    // Strict on purpose. A row that states its own columns is full-width,
    // and a row with more than label+control has something in the middle
    // the third column would land on top of, so those keep their hint
    // where it is. This guard used to wrap the NAMING below as well,
    // which is why ~20 controls stayed anonymous: a row is skipped here
    // for reasons that have nothing to do with whether it has a name.
    if(!/** @type {HTMLElement} */(row).style.gridTemplateColumns && kids.length===2
       && hint && hint===label.lastElementChild){
      if(!hint.id) hint.id='hint-'+(++_hintSeq);
      row.appendChild(hint);
    }
    // --- the naming half: runs on EVERY label-led row, whatever shape.
    // The label is a sibling, not an ancestor, so without this every
    // settings control announced as a bare "combo box" and voice control
    // had nothing to match.
    for(const kid of kids.slice(1)){
      const ctls=kid.matches('input,select,textarea')
        ? [kid] : [...kid.querySelectorAll('input,select,textarea')];
      for(const ctl of ctls){
        if(ctl.closest('label')) continue;   // wrapped in its own label
        // The description goes on regardless of where the name came
        // from: a control carrying its own aria-label still wants the
        // row's hint read after it.
        if(hint && !ctl.getAttribute('aria-describedby')){
          if(!hint.id) hint.id='hint-'+(++_hintSeq);
          ctl.setAttribute('aria-describedby', hint.id);
          // A hint we could not lift is still INSIDE the label, so the
          // name would otherwise be the label plus a whole paragraph.
          // aria-hidden drops it from the name computation; the
          // aria-describedby above references it directly, which is
          // exempt from that rule, so it is still read as the description.
          if(label.contains(hint)) hint.setAttribute('aria-hidden','true');
        }
        if(ctl.getAttribute('aria-labelledby')||ctl.getAttribute('aria-label')) continue;
        if(!label.id) label.id='lbl-'+(++_hintSeq);
        // One cell can hold several controls under one label - speed and
        // volume beside the voice picker, the "every N MB" box. Where the
        // markup puts a word immediately before the control, that word is
        // what tells them apart on screen, so it joins the name after the
        // row's label rather than leaving three identical "Voice" sliders.
        // ...but when the control sits directly beside the label, that
        // "word before it" IS the label, and naming it twice reads as
        // "Theme Theme".
        const own=ctl.previousElementSibling;
        let ids=label.id;
        if(own && own!==label && own.tagName!=='LABEL'
           && !own.matches('input,select,textarea,button') && own.textContent.trim()){
          if(!own.id) own.id='lbl-'+(++_hintSeq);
          ids+=' '+own.id;
        }
        ctl.setAttribute('aria-labelledby', ids);
      }
    }
  }
}

export function syncSetSubs(card){
  const essActive=document.body.classList.contains('setess')
    && !document.body.classList.contains('setsearching');
  for(const c of (card?[card]:setCards())){
    const cardEss=essActive && !c.classList.contains('shownadv');
    for(const sub of c.querySelectorAll('.setsub')){
      let any=false;
      for(let el=sub.nextElementSibling; el && !el.classList.contains('setsub'); el=el.nextElementSibling){
        if(!el.classList.contains('row')) continue;
        if(el.classList.contains('sqhide') || el.style.display==='none') continue;
        if(cardEss && el.hasAttribute('data-adv')) continue;
        any=true; break;
      }
      sub.classList.toggle('subhide', !any);
    }
  }
}

export function setGoGroup(k, keepQuery){
  setGroup=k;
  const q=/** @type {HTMLInputElement|null} */(document.getElementById('setQ'));
  if(q && q.value && !keepQuery){ q.value=''; setSearch(''); return; }
  setCards().forEach(c=>c.classList.toggle('sghide', k!=='*' && c.dataset.sg!==k));
  /** @type {HTMLButtonElement[]} */([...document.querySelectorAll('#setRail button')])
    .forEach(b=>b.classList.toggle('on', b.dataset.g===k));
  const hash='#settings'+(k==='start'?'':'/g/'+k);
  navWrite(hash);
  renderSetJumps();
  return false;
}


// Deep link straight to one card: #settings/<key>. The manual's help
// links and the card "?" buttons can point at a row instead of dumping
// you at the top of everything.

export function setGoCard(sk){
  const c=setCards().find(x=>x.dataset.sk===sk);
  if(!c) return false;
  setGoGroup(c.dataset.sg, true);
  // setGoGroup just wrote the GROUP's hash; put the card's back, so the
  // URL you landed on is the URL you can send to someone.
  const hash='#settings/'+sk;
  navWrite(hash, true);
  /** @type {HTMLDetailsElement|null} */
  const rb=c.querySelector('#roleBox');
  if(rb) rb.open=true;
  c.scrollIntoView({block:'start',behavior:setSmooth()});
  c.classList.remove('clickflash'); void c.offsetWidth; c.classList.add('clickflash');
  return true;
}


// Search runs across every group, not just the visible one - otherwise it
// would only find what you could already see.

export function rowSearchKeys(r){
  const keys=[];
  for(const ctl of r.querySelectorAll('input,select,textarea')){
    if(ctl.id) keys.push(ctl.id.replace(/^(s_|ui_)/,''));
    const h=ctl.getAttribute('onchange')||'';
    const m=h.match(/setCfg\(\s*'([^']+)'/);
    if(m) keys.push(m[1]);
  }
  return keys.join(' ').toLowerCase();
}

export function setSearch(q){
  q=(q||'').trim().toLowerCase();
  const none=document.getElementById('setNoHits');
  const clr=document.getElementById('setQClear');
  const cnt=document.getElementById('setQCount');
  if(clr) clr.style.display=q?'':'none';
  document.querySelectorAll('#setMain .setgcrumb').forEach(b=>b.remove());
  document.body.classList.toggle('setsearching', !!q);
  if(!q){
    setCards().forEach(c=>{
      c.classList.remove('sqhide');
      c.querySelectorAll('.row').forEach(r=>r.classList.remove('sqhide','hit'));
    });
    none.style.display='none';
    if(cnt) cnt.style.display='none';
    syncSetSubs();
    setGoGroup(setGroup||'start', true);
    renderSetJumps();
    return;
  }
  const gNames=Object.fromEntries(SETGROUPS.map(g=>[g.k, t(g.i,g.d)]));
  let shown=0, rows=0;
  setCards().forEach(c=>{
    c.classList.remove('sghide');
    const gLabel=gNames[c.dataset.sg]||'';
    const title=(cardTitleText(c)+' '+gLabel).toLowerCase();
    const titleHit=title.includes(q);
    let hit=0;
    c.querySelectorAll('.row').forEach(r=>{
      // textContent covers the label, the hint and any option labels, so
      // "megabit" finds Speed units and "8080" finds the port. A row that
      // JS has closed outright is skipped: #rowInstall carries its copy in
      // the DOM on every browser but is only displayed where an install is
      // actually on offer, and counting it would open the Interface card
      // on a search whose only match is invisible.
      const m=/** @type {HTMLElement} */(r).style.display!=='none'
        && ((r.textContent||'').toLowerCase().includes(q) || rowSearchKeys(r).includes(q));
      r.classList.toggle('sqhide', !m && !titleHit);
      r.classList.toggle('hit', m);
      if(m) hit++;
    });
    rows+=hit;
    const show=titleHit||hit>0;
    c.classList.toggle('sqhide', !show);
    if(show){
      shown++;
      const h3=c.querySelector('h3');
      if(h3 && gLabel){
        const b=document.createElement('span');
        b.className='badge scope setgcrumb';
        b.textContent=gLabel;
        const tools=h3.querySelector('.h3tools, .hlp');
        h3.insertBefore(b, tools||null);
      }
    }
  });
  [...document.querySelectorAll('#setRail button')].forEach(b=>b.classList.remove('on'));
  if(cnt){
    if(shown){
      cnt.textContent=rows
        ? t('set.search.count','{rows} matches · {cards} sections',{rows,cards:shown})
        : tn('set.search.cards',shown,'{n} section','{n} sections');
      cnt.style.display='';
    } else cnt.style.display='none';
  }
  none.style.display=shown?'none':'';
  if(!shown) none.textContent=t('set.search.none','Nothing matches that. Try a word from the setting itself, like "quota", "folder" or "key".');
  else none.style.display='none';
  syncSetSubs();
  renderSetJumps();
}

export function syncEssentialCheckbox(){
  const cb=/** @type {HTMLInputElement|null} */(document.getElementById('setEssential'));
  if(!cb) return;
  if(!document.body.classList.contains('setess')){
    cb.checked=false; cb.indeterminate=false; return;
  }
  const advCards=setCards().filter(c=>c.querySelector('.row[data-adv]'));
  const open=advCards.filter(c=>c.classList.contains('shownadv')).length;
  if(advCards.length && open===advCards.length){
    setEssentialMode(false);
    return;
  }
  cb.checked=true;
  cb.indeterminate=open>0;
}


// Essential hides the tuning knobs (data-adv rows). Every card that hides
// something grows a "+N advanced" / "− Hide advanced" toggle, so the way
// back is right where you noticed the gap. Insert it in the shared container
// of those rows and before any trailing footer .savebar: a foot savebar
// pulls itself flush to the card's bottom with margin-bottom:-16px and
// z-index:4, so anything appended after it gets tucked halfway underneath
// the bar.

export function setEssentialMode(on){
  document.body.classList.toggle('setess', !!on);
  localStorage.nzbfastSetEssential = on?'1':'0';
  const cb=/** @type {HTMLInputElement|null} */(document.getElementById('setEssential'));
  if(cb){ cb.checked=!!on; cb.indeterminate=false; }
  setCards().forEach(c=>{
    c.classList.remove('shownadv');
    const old=c.querySelector('.setmore'); if(old) old.remove();
    const advs=[...c.querySelectorAll('.row[data-adv]')];
    if(!on || !advs.length) return;
    const b=/** @type {HTMLButtonElement & {_label?: () => void}} */(document.createElement('button'));
    b.type='button'; b.className='setmore';
    const labelBtn=()=>{
      const shown=c.classList.contains('shownadv');
      b.textContent=shown?('− '+t('set.adv.less','Hide advanced')):('+ '+advs.length+' '+t('set.adv.more','advanced'));
      b.setAttribute('aria-expanded', shown?'true':'false');
    };
    b._label=labelBtn;
    labelBtn();
    b.onclick=()=>{
      c.classList.toggle('shownadv');
      labelBtn();
      syncSetSubs(c);
      syncEssentialCheckbox();
    };
    const p0=advs[0].parentElement;
    const host=(p0 && advs.every(r=>r.parentElement===p0)) ? p0 : c;
    const foot=host.lastElementChild && host.lastElementChild.matches('.savebar:not(.top):not(.mid)')
      ? host.lastElementChild : null;
    if(foot) host.insertBefore(b, foot);
    else host.appendChild(b);
  });
  syncSetSubs();
}

// esc() for attribute contexts (quotes too).

export function escA(s){ return esc(s).replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

// Bytes → the shortest exact size string parse_size() round-trips
// ("500M", "10G"); non-multiples fall back to raw bytes.

export function sizeStr(b){
  b=+b||0;
  if(!b) return '0';
  for(const [m,s] of /** @type {[number,string][]} */(
      [[1e12,'T'],[1e9,'G'],[1e6,'M'],[1e3,'K']]))
    if(b%m===0) return (b/m)+s;
  // Not a whole decimal multiple (1073741824 = 1 GiB): show it as "1.073741824G"
  // rather than raw bytes, but only when the daemon's parser (v*mult, truncated)
  // reads it back to the same number - the field must round-trip.
  for(const [m,s] of /** @type {[number,string][]} */([[1e12,'T'],[1e9,'G'],[1e6,'M']]))
    if(b>=m){
      const txt=String(b/m);
      if(!/e/i.test(txt) && Math.floor(parseFloat(txt)*m)===b) return txt+s;
      break;
    }
  return String(b);
}

// `authKey` is an explicit one-shot credential (the apikey bootstrap,
// which authorizes with the NZB key). Passing it here rather than only
// on the GET path is what lets the FIRST full key be sent in a body
// instead of a query string - see setCfg.

export async function apiPost(mode, body, authKey){
  // Same hold as api(): a handoff in flight is a key on its way.
  if (authKey == null && keyHandoff) await keyHandoff;
  // ...and the same wait on an open key modal (AIU-24), rather than racing
  // more refusals past it.
  if (authKey == null && keyPrompt && !(await keyPrompt))
    return {status:false, error:'API Key Required'};
  const sent = authKey != null ? authKey : key;
  const epoch = keyEpoch;
  // TODO 19: same credential choice api() makes, for the same reasons.
  const hdrs = authHeaders(sent, authKey != null);
  // AIU-24: a fetch that REJECTS (daemon restarting, network gone) is the
  // same resolved {status:false} api() answers, not an unhandled rejection
  // that leaves the caller's control stuck mid-action.
  let r;
  try {
    r=await fetch(`/api?mode=${mode}`,
      {method:'POST', body:JSON.stringify(body), headers: hdrs});
  } catch(e) { return fetchFail(); }
  const j=await readJson(r);
  // Never prompt for a one-shot credential: surface the error instead,
  // exactly as `api` does.
  if(authKey == null && signInIfAsked(j)) return j;
  if(authFail(j) && authKey == null){
    // Same stale-refusal rules as api(): a rotation in flight, a key
    // that moved on, or a sibling tab that already re-paired all mean
    // "retry", not "ask".
    if (sessionLapsed(hdrs)) return apiPost(mode, body);
    if (keyRotating) await keyRotating;
    if (keyEpoch !== epoch && key !== sent) return apiPost(mode, body);
    const stored = localStorage.nzbfastKey || '';
    if (stored && stored !== sent && stored !== key){ adoptKey(stored); return apiPost(mode, body); }
    // The silent re-pair api() makes off a fresh launch-URL key (AIU-24).
    if (urlKey && urlKey !== sent){
      const uk = urlKey; _set_urlKey('');
      adoptKey(uk);
      return apiPost(mode, body);
    }
    if (await ensureKey(sent)) return apiPost(mode, body);
  }
  return j;
}

// Config names whose VALUE is a credential. These always travel in a
// request body, however short they are.
//
// A query string is not a private channel: it lands in reverse-proxy
// access logs, in the browser's own network panel and history, and in
// any Referer that follows. `setCfg` sent every value under ~1500 chars
// as `&value=...`, and an API key, an NZB key or an OMDb key is well
// under that - so the one class of setting that must never be logged
// was the class that always was. This is distinct from the older
// special-character bug: those requests worked perfectly and disclosed
// the secret anyway.

export const SECRET_CFG = new Set(['apikey','nzbkey','omdb_key','tmdb_key','notify_targets',
  // TODO 19: the dashboard password, for exactly the reason this set
  // exists - and the username with it, which is half a credential.
  'web_password','web_username',
  'arr_instances','indexers','feeds','unraid_key','scoreboard_key',
  // §151: a Plex watchlist address is a bearer capability, not an
  // address - anyone holding it can read the list. One source is well
  // under the length rule, so without this the commonest case would be
  // the one that put it in an access log.
  'list_sources']);

// Auto-rename settings group: grey out the "include …" sub-toggles when
// the master switch is off, and keep the live example in sync.

export function renameToggles(){
  const on=/** @type {HTMLInputElement} */(document.getElementById('s_auto_rename')||{}).checked;
  document.querySelectorAll('.rename-sub input').forEach(el=>{/** @type {HTMLInputElement} */(el).disabled=!on;});
  renameExample();
}

export function renameExample(){
  const ex=document.getElementById('renameExample'); if(!ex) return;
  const ck=id=>/** @type {HTMLInputElement} */(document.getElementById(id)||{}).checked;
  if(!ck('s_auto_rename')){ ex.textContent=t('set.rename.eg.off','Off: files keep their original names'); return; }
  const parts=[];
  if(ck('s_rename_resolution')) parts.push('1080p');
  if(ck('s_rename_source')) parts.push('BluRay');
  if(ck('s_rename_vcodec')) parts.push('x265');
  if(ck('s_rename_acodec')) parts.push('DTS-HD');
  const br=ck('s_rename_quality_brackets');
  let s=parts.length?(br?` [${parts.join(' ')}]`:` ${parts.join(' ')}`):'';
  if(ck('s_rename_group')) s+='-FGT';
  const year=ck('s_rename_year_parens')?'(2024)':'2024';
  // Two examples when extra words are on: the film shape is unchanged by
  // the option, so showing only that would suggest it does nothing.
  let line=`${t('set.rename.eg','e.g.')} Example Movie ${year}${s}.mkv`;
  if(ck('s_rename_extra_words'))
    line+=` ${t('set.rename.eg.event','and an event keeps its own words:')} Example Race ${year} Round11 Hungary Practice${s}.mkv`;
  // TV is a different shape from the film example above, so it only
  // appears when the option that changes it is on.
  if(ck('s_rename_episode_titles'))
    line+=` ${t('set.rename.eg.eptitle','and an episode carries its own title:')} Example Show - S01E02 - The Ceremony${s}.mkv`;
  ex.textContent=line;
}

export function setRowDep(id, enabled){
  const el=document.getElementById(id), row=el&&el.closest('.row');
  if(!row) return;
  row.classList.toggle('dep-off', !enabled);
  row.querySelectorAll('input,select,textarea,button').forEach(ctl=>{
    if(ctl.classList.contains('hq')||ctl.classList.contains('row-undo')) return;
    /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|HTMLButtonElement} */(ctl).disabled=!enabled;
  });
}

export function syncDependentRows(){
  const heal=!!/** @type {HTMLInputElement} */(document.getElementById('s_heal_auto')||{}).checked;
  setRowDep('s_heal_auto_interval_h', heal);
  setRowDep('s_heal_auto_max_jobs', heal);
  setRowDep('s_heal_auto_max_bytes', heal);
  const hasWatch=!!(/** @type {HTMLInputElement} */(document.getElementById('s_watch')||{}).value||'').trim();
  setRowDep('s_watch_interval_secs', hasWatch);
  setRowDep('s_watch_keep', hasWatch);
  setRowDep('s_watch_recursive', hasWatch);
  setRowDep('s_watch_move_rejected', hasWatch);
  const act=/** @type {HTMLSelectElement} */(document.getElementById('s_queue_finished_action')||{}).value||'none';
  setRowDep('s_queue_finished_script', act==='script');
  setRowDep('s_queue_finished_delay_secs', act==='sleep'||act==='shutdown');
  const snd=!!/** @type {HTMLInputElement} */(document.getElementById('ui_sounds')||{}).checked;
  const tts=snd && !!/** @type {HTMLInputElement} */(document.getElementById('ui_tts')||{}).checked;
  setRowDep('ui_vol', snd);
  setRowDep('ui_tts', snd);
  setRowDep('ui_spdmode', snd);
  setRowDep('sndEvents', snd);
  setRowDep('ui_ttsvoice', tts);
  setRowDep('s_fillgaps', document.body.classList.contains('dense'));
}


// The preferred-version pickers travel together: the daemon validates
// the four as one object, so sending them one at a time would let a
// half-applied preference exist between requests.

export function savePrefQuality(){
  const g=id=>/** @type {HTMLSelectElement} */(document.getElementById(id)).value;
  setCfg('prefer_quality', JSON.stringify({
    res:g('s_pq_res'), hdr:g('s_pq_hdr'),
    acodec:g('s_pq_acodec'), vcodec:g('s_pq_vcodec'),
  }));
}

// Issue #45: the History cleanup card.
//
// The daemon has two independent retention rules - `history_keep_secs`
// (age, from `finished_unix`) and `history_keep_count` - and 0 means
// "this rule is off" in both. That makes "cleanup is off" a state with
// no control of its own, which is why the checkbox is here: it is a
// disclosure plus a big red OFF, not a third setting. Checking it
// reveals the rules and writes NOTHING - a box that started deleting
// history the moment it was ticked would be a nasty surprise on a
// control whose effect cannot be undone. Unchecking it writes 0 to both,
// which is the safe direction and needs no confirmation.
//
// Its state is remembered per browser so the rows stay open while the
// user is still deciding what to type into them; the daemon's own values
// re-derive it on any other device.

export function histCleanRows(on){
  ['histAgeRow','histCountRow'].forEach(id=>{
    const r=document.getElementById(id);
    if(r) r.style.display=on?'':'none';
  });
}

export function histCleanToggle(on){
  try{ localStorage.nzbfastHistClean=on?'1':'0'; }catch(e){}
  histCleanRows(on);
  if(on) return;
  setCfg('history_keep_secs','0'); setCfg('history_keep_count','0');
  const a=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_age'));
  const c=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_count'));
  if(a) a.value='0';
  if(c) c.value='0';
}

// Seconds is what the daemon stores (the unit `finished_unix` is in);
// the unit select is presentation only, so the multiply happens here.

export function setHistAge(){
  const n=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_age'));
  const u=/** @type {HTMLSelectElement|null} */(document.getElementById('s_hist_age_unit'));
  if(!n||!u) return;
  const v=Math.max(0,Math.floor(Number(n.value)||0));
  setCfg('history_keep_secs',String(v*(Number(u.value)||60)));
}


// ONE save path for Settings. A change to a daemon setting is STAGED
// (see the capture-phase listener below) and written together by the
// save bar; the server editor and the weekly schedule feed the same
// bar. Browser-local preferences (theme, language, sounds) stay instant
// - they never touch the daemon. Secrets stay immediate too.

export const PEND=new Map();
          // setting name -> value, awaiting the save bar

export let STAGING=false, BATCH=false, SRV_DIRTY=false, SAVED_CFG=null;

export function _set_SRV_DIRTY(__v){ return (SRV_DIRTY = __v); }

export const IMMEDIATE_CFG=new Set(['apikey','nzbkey']);

export const CFG_EL_MAP={
  move_pace:'s_move_pace_mode',
  prefer_quality:'s_pq_res',
  history_keep_secs:'s_hist_age',
  history_keep_count:'s_hist_count',
  watch_keep_nzb:'s_watch_keep',
  index_max_age_secs:'s_index_max_age',
  index_pause_on_download:'s_index_pause_dl',
};

/** @param {string} name @returns {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} */
export function cfgEl(name){ return /** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} */(document.getElementById(CFG_EL_MAP[name]||('s_'+name))); }

export const DIRTY_LISTS=new Set();

export function markListDirty(id){
  if(!LIST_SAVERS[id]) return;
  DIRTY_LISTS.add(id);
  renderSaveBar();
}

export function clearListDirty(id){
  if(DIRTY_LISTS.delete(id)) renderSaveBar();
}

export function hasPendingSettings(){
  return PEND.size>0 || (SRV_DIRTY&&srvFormOpen()) || DIRTY_LISTS.size>0;
}

export function syncRailUnsaved(){
  const rail=document.getElementById('setRail'); if(!rail) return;
  const dirtyGroups=new Set();
  for(const r of document.querySelectorAll('#settingsview .row.unsaved')){
    const c=/** @type {HTMLElement|null} */(r.closest('.card.set')); if(c&&c.dataset.sg) dirtyGroups.add(c.dataset.sg);
  }
  if(SRV_DIRTY && srvFormOpen()) dirtyGroups.add('start');
  for(const id of DIRTY_LISTS){
    const c=/** @type {HTMLElement|null} */(document.getElementById(id)?.closest('.card.set'));
    if(c&&c.dataset.sg) dirtyGroups.add(c.dataset.sg);
  }
  for(const b of /** @type {HTMLButtonElement[]} */([...rail.querySelectorAll('button[data-g]')])){
    const g=b.dataset.g;
    b.classList.toggle('has-unsaved', g==='*'?dirtyGroups.size>0:dirtyGroups.has(g));
  }
}

export function attachRowUndo(row, name){
  const lbl=row&&row.querySelector(':scope > label');
  if(!lbl) return;
  if(lbl.querySelector(`.row-undo[data-cfg="${name}"]`)) return;
  const btn=document.createElement('button');
  btn.type='button'; btn.className='row-undo'; btn.dataset.cfg=name;
  btn.textContent='↺';
  btn.title=btn.ariaLabel=t('save.row.undo','Revert change');
  btn.onclick=ev=>{ ev.preventDefault(); ev.stopPropagation(); undoCfgRow(name, row); };
  const hintInLbl=lbl.querySelector(':scope > .hint');
  lbl.insertBefore(btn, hintInLbl||null);
}

export async function undoCfgRow(name, row){
  PEND.delete(name);
  const btn=row&&row.querySelector(`.row-undo[data-cfg="${name}"]`);
  if(btn) btn.remove();
  if(row && !row.querySelector('.row-undo')) row.classList.remove('unsaved');
  renderSaveBar();
  await loadSettings();
}

export function stageCfg(name,value){
  PEND.set(name,String(value));
  const el=cfgEl(name), row=el&&el.closest('.row');
  if(row){
    row.classList.add('unsaved');
    attachRowUndo(row, name);
  }
  renderSaveBar();
}

export function srvFormOpen(){ const f=document.getElementById('srvform'); return !!f && f.style.display!=='none'; }

export function renderSaveBar(){
  const bar=document.getElementById('saveAllBar'); if(!bar) return;
  const n=PEND.size+((SRV_DIRTY&&srvFormOpen())?1:0)+DIRTY_LISTS.size;
  bar.style.display=n?'':'none';
  const m=document.getElementById('saveAllMsg');
  if(m) m.textContent=tn('save.pending',n,'{n} unsaved change','{n} unsaved changes');
  syncRailUnsaved();
}

export function reapplyPending(){
  for(const [k,v] of PEND){
    if(k==='schedule') continue;
    if(k==='move_pace'){
      initMovePace(v);
      const row=cfgEl(k)?.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    if(k==='prefer_quality'){
      try{
        const pq=JSON.parse(v||'{}');
        for(const f of ['res','hdr','acodec','vcodec']){
          const pe=document.getElementById('s_pq_'+f);
          if(pe) /** @type {HTMLSelectElement} */(pe).value=pq[f]||'';
        }
      }catch(_){}
      const row=cfgEl(k)?.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    if(k==='history_keep_secs'){
      const hAge=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_age'));
      const hUnit=/** @type {HTMLSelectElement|null} */(document.getElementById('s_hist_age_unit'));
      const sec=Math.max(0,Number(v)||0);
      if(hAge&&hUnit){
        if(sec>0){
          const unit=sec%86400===0?86400:sec%3600===0?3600:60;
          hUnit.value=String(unit); hAge.value=String(Math.round(sec/unit));
        } else hAge.value='0';
      }
      const row=hAge&&hAge.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    if(k==='index_max_age_secs'){
      const el=cfgEl(k);
      if(el) el.value=String(Math.round((Number(v)||0)/86400));
      const row=el&&el.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    const el=cfgEl(k); if(!el) continue;
    if(el.type==='checkbox') /** @type {HTMLInputElement} */(el).checked=(v==='1'||v==='true'); else el.value=v;
    const row=el.closest('.row');
    if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
  }
}

export async function saveAll(btn){
  await busy(btn,t('busy.saving','Saving…'),async()=>{
    BATCH=true; let bad=0, n=0;
    try{
      for(const [k,v] of [...PEND]){ PEND.delete(k); n++; if(!(await setCfg(k,v))) bad++; }
      if(SRV_DIRTY&&srvFormOpen()){ n++; await saveServer(document.createElement('button')); SRV_DIRTY=false; }
      for(const id of [...DIRTY_LISTS]){
        const fn=LIST_SAVERS[id]; if(!fn) continue;
        n++;
        await fn(document.createElement('button'));
        if(DIRTY_LISTS.has(id)) bad++;
      }
    } finally { BATCH=false; }
    document.querySelectorAll('.row.unsaved').forEach(r=>r.classList.remove('unsaved'));
    document.querySelectorAll('#settingsview .row-undo').forEach(b=>b.remove());
    renderSaveBar();
    await loadSettings();
    if(!bad) toast(tn('save.done',n,'Saved {n} change.','Saved {n} changes.'));
  });
}

export function discardAll(){
  PEND.clear(); SRV_DIRTY=false; DIRTY_LISTS.clear();
  document.querySelectorAll('.row.unsaved').forEach(r=>r.classList.remove('unsaved'));
  document.querySelectorAll('#settingsview .row-undo').forEach(b=>b.remove());
  const f=document.getElementById('srvform'); if(f) f.style.display='none';
  renderSaveBar(); loadSettings();
}

export const LIST_IDS_SEL='#notifyrows,#arrrows,#smartrows,#catrows,#catfilerows,#feedrows,#idxrows';

// Help text over ~100 characters: first line only, "?" opens the rest.
// Only static, translated help (data-i18n) is touched; live status lines
// and warnings are never folded away.

export function enhanceHints(){
  document.querySelectorAll('#settingsview .set .hint[data-i18n]:not(.hclamp)').forEach(h=>{
    if((h.textContent||'').length<=100) return;
    h.classList.add('hclamp');
    const b=document.createElement('button');
    b.type='button'; b.className='hq'; b.textContent='?';
    b.title=b.ariaLabel=t('help.more','Show the full help text');
    b.setAttribute('aria-expanded','false');
    b.onclick=ev=>{ ev.preventDefault(); ev.stopPropagation();
      const o=h.classList.toggle('open'); b.setAttribute('aria-expanded',o?'true':'false'); };
    const lbl=h.closest('.row')&&h.closest('.row').querySelector(':scope > label');
    const hintInLbl=lbl&&lbl.querySelector(':scope > .hint');
    if(lbl) lbl.insertBefore(b, hintInLbl||null);
    else h.insertAdjacentElement('afterend',b);
  });
}

export async function setCfg(name, value){
  if(STAGING && !IMMEDIATE_CFG.has(name)){ stageCfg(name,value); return true; }
  // Bootstrapping the first API key while only the NZB key is set: the config
  // write is authorized by the NZB key (or loopback) via the daemon's
  // bootstrap_apikey path. Present this session's NZB key so a remote or
  // reverse-proxied admin isn't locked out.
  const auth=(name==='apikey' && !key && nzbkeyMem) ? nzbkeyMem : undefined;
  // A settings value that is a JSON blob (watchlist, feeds, notify
  // targets, smart folders, the per-category maps) grows past the 8 KB
  // request line long before it grows past anything else - around 25
  // watched shows - and the daemon then correctly answers 414. Send those
  // in a POST body instead. GET stays the path for everything small...
  //
  // ...EXCEPT a secret, which goes in a body whatever its length. Keys
  // are short, so the length rule was exactly backwards for them: the
  // one value that must not reach an access log was the one that always
  // did. The apikey bootstrap rides the body too now - `apiPost` takes
  // the same one-shot NZB-key credential the GET path did, and it stays
  // in the X-Api-Key header either way (a URL credential swapped for a
  // URL credential would be no fix at all).
  const j = (value.length > 1500 || SECRET_CFG.has(name))
    ? await apiPost('config', {name, value}, auth)
    : await api('config',`&name=${encodeURIComponent(name)}&value=${encodeURIComponent(value)}`, auth);
  if(!j.status){ toast(`${name}: ${tErr(j.error)||t('err.rejected','rejected')}`, true); if(!BATCH) loadSettings(); return false; }
  // Strict === false: a daemon too old to report durability says nothing,
  // and must keep the old behaviour rather than warn on every save.
  if(j.saved === false){
    durNotice(name, name, j.path, value);
    toast(t('toast.savedNotDurable','“{n}” is live now, but it could not be written to disk - it reverts when nzbfast restarts.',{n:name}), true);
  } else {
    durNoticeSaved(name);
    // #18: the daemon accepted the save but one of the rules carries a
    // pattern that will not compile. The warning arrives composed, with
    // the rule's name and the engine's own error - the daemon is the
    // only party that knows regex_lite's opinion, so it is not
    // re-derived here. Shown as the toast for THIS save, in place of a
    // "Saved." the broken rule would hide behind; the amber row mark
    // appears with the loadSettings() below.
    // TODO 60a: the same field carries the unrar probe's verdict, and
    // that setting answers with its own note under the control - in the
    // reader's language, and still there after the toast has gone. The
    // daemon's sentence is the trigger and the log's record; toasting
    // it as well would say one thing twice, once in English.
    const inline = name==='prefer_external_unrar' ? extUnrarNote(!!j.warning) : '';
    // Only the two rules settings are promised a RULE. Anything else
    // that grows a warning later gets the daemon's own sentence rather
    // than copy about rules it has none of.
    if(j.warning) toast(inline || (RULEWARN.has(name)
        ? t('toast.savedWarn','Saved, but a rule needs a look - {w}',{w:j.warning})
        : j.warning), true);
    else if(!BATCH) toast(j.live===false?t('toast.savedRestart','Saved: applies after restart.'):t('toast.saved','Saved.'));
  }
  if(name!=='apikey'&&name!=='nzbkey'&&!BATCH) loadSettings();
  return true;
}

export async function checkUpdateNow(btn){ await busy(btn,t('busy.checking','Checking…'), async()=>{
  const j=await api('update_check');
  if(!j.status){ toast(tErr(j.error)||t('toast.checkfail','check failed'), true); return; }
  toast(j.available?t('toast.updAvail','v{v} is available. See the banner up top.',{v:j.available})
                   :t('toast.upToDate','Up to date (v{v}).',{v:j.current}));
}); }

// A key this page just minted, held on screen until the user puts it
// away. get_config masks every credential and loadSettings therefore
// treats both key boxes as write-only and blanks them - and loadSettings
// can run at any moment (another call that was parked on the key modal,
// a save elsewhere in Settings, a locale switch). On a LAN http origin
// navigator.clipboard does not exist, so the box IS the delivery: blank
// it at the wrong moment and the only copy of the key the user has ever
// seen is gone, from a daemon that now demands it. Latched here so a
// concurrent reload cannot take it away; cleared by Hide, by typing a
// key by hand, or by minting another.

export const mintedKey={s_apikey:'', s_nzbkey:''};

export function mintedShow(id, v){
  mintedKey[id]=v;
  const el=document.getElementById(id);
  if(el) /** @type {HTMLInputElement} */(el).value=v;
}

export function mintedClear(id){ mintedKey[id]=''; }

// The key exists from the first run, but until now nothing could show
// it: get_config masks every credential, so anyone setting up Sonarr a
// week later had to dig it out of the data folder or the URL bar. Both
// buttons need the API key itself - the daemon refuses them to the
// add-only NZB key, which is the whole reason that key exists.

export async function showApiKey(btn){
  const el=/** @type {HTMLInputElement|null} */(document.getElementById('s_apikey'));
  // Second press hides it again: this is a credential on a screen that
  // may be shared, and leaving it up until a reload is worse. This is
  // also the dismissal for a freshly minted key - the button already
  // reads "Hide" after a mint, so putting it away is the same gesture.
  if(btn.dataset.shown){
    mintedClear('s_apikey');
    el.value=''; el.type='text';
    el.placeholder=t('ph.rotate','set: type a new key to rotate');
    delete btn.dataset.shown; setHtml(btn, t('set.sec.apikey.show','Show'));
    return;
  }
  const j=await api('apikey_show');
  if(!j || j.status===false){ toast(tErr(j&&j.error)||t('set.sec.apikey.err','Could not read the key.'), true); return; }
  if(!j.apikey){ toast(t('set.sec.apikey.none','No key is set: this daemon is open to anyone who can reach it.'), true); return; }
  el.value=j.apikey;
  el.select && el.select();
  try{ await navigator.clipboard.writeText(j.apikey); toast(t('set.sec.apikey.copied','API key copied to the clipboard.')); }
  catch(e){ toast(t('set.sec.apikey.shown','API key shown - copy it from the box.')); }
  btn.dataset.shown='1'; setHtml(btn, t('set.sec.apikey.hide','Hide'));
}

export async function newApiKey(){
  if(!confirm(t('set.sec.apikey.confirm','Create a new API key?\n\nThe old one stops working immediately, so anything already connected (Sonarr, Radarr, NZB360) has to be given the new key.')))
    return;
  // The rotation gate covers the window this request is open for: the
  // daemon swaps its key the moment it answers, so every poll already in
  // flight is refused, and without the gate one of them opens the key
  // modal over the very screen that is about to show the new key.
  keyRotateStart();
  let j;
  try{
    j=await api('apikey_new', undefined, undefined, true);
    // Adopt INSIDE the gate: waiters resume the instant it lifts and
    // must find the new key already in place, or they retry with the old
    // one and land right back here.
    if(j && j.status!==false && j.apikey) adoptKey(j.apikey);
  } finally { keyRotateEnd(); }
  if(!j || j.status===false || !j.apikey){ toast(tErr(j&&j.error)||t('set.sec.apikey.err','Could not read the key.'), true); return; }
  // Belt for a modal or strip that was already up before the rotation
  // (a page that had been locked out, fixed from another surface): this
  // page now holds a key the daemon has just accepted, so there is
  // nothing left to ask anyone - the reported "keeps asking for a key
  // and nothing stops it" loop.
  if(keyPrompt) keyFinish(true);
  if(keyDeclined){ _set_keyDeclined(false); sessionStorage.removeItem('nzbfastKeyDeclined'); }
  keyNotice(false);
  const el=/** @type {HTMLInputElement|null} */(document.getElementById('s_apikey'));
  mintedShow('s_apikey', j.apikey);
  // The write failed, so this key is memory-only: say that instead of
  // "paste it into Sonarr", which is exactly the advice that hurts here.
  const lost = j.saved === false;
  if(lost) durNotice('apikey', t('set.sec.apikey','API key')); else durNoticeSaved('apikey');
  // The re-pair note rides every success variant: the rotation just
  // invalidated the key EVERY OTHER browser and webview has stored, and
  // each of them is about to ask for this value - say so while it is on
  // screen and on the clipboard, not after the lockout reports come in.
  const repair = ' ' + t('key.repair','Other browsers and devices that open this dashboard will ask for the new key.');
  const ok = lost ? t('toast.savedNotDurable','“{n}” is live now, but it could not be written to disk - it reverts when nzbfast restarts.',{n:t('set.sec.apikey','API key')})
                  : t('set.sec.apikey.new.ok','New API key created. Paste it into Sonarr, Radarr or anything else that connects to nzbfast.') + repair;
  try{ await navigator.clipboard.writeText(j.apikey); toast(lost?ok:t('set.sec.apikey.newcopied','New API key created and copied. Paste it into Sonarr, Radarr or anything else that connects to nzbfast.') + repair, lost); }
  catch(e){
    // No clipboard: a plain-http LAN origin (exactly the address the
    // Remote access QR codes hand out) does not have the API at all, and
    // the toast used to claim nothing about it. Select the box so the
    // manual copy is one keystroke, and say that is what happened.
    el.select && el.select();
    toast(ok + ' ' + t('open.copyfail','Could not reach the clipboard - the key is selected, copy it by hand.'), true);
  }
  const b=document.getElementById('s_apikey_show');
  if(b){ b.dataset.shown='1'; setHtml(b, t('set.sec.apikey.hide','Hide')); }
  // loadSettings blanks the key box (it treats the field as write-only),
  // which on a LAN http origin - where the clipboard API does not exist -
  // wiped the ONLY copy of the fresh key before the user could read it.
  // The latch above is what makes that safe against a CONCURRENT
  // loadSettings too (one parked on the key modal resumes whenever it
  // pleases); this one is simply ours, awaited so the box is settled
  // before the function returns.
  await loadSettings();
}



// ---- TODO 19 (public request #4): the optional dashboard login -------
// The daemon owns every rule here; these three are the controls.

// Save the password box. Not `setCfg`, because this field's EMPTY state
// means "leave the stored one alone" rather than "clear it" - a
// write-only box that wiped the password every time the settings panel
// re-rendered would be a lockout waiting to happen. Removing it is a
// deliberate act: a single space, which the daemon's setter reads as
// non-empty and the 8-character floor then refuses... so it is handled
// here instead, with a confirm, and sends the true empty string.

export async function saveWebPassword(el){
  const v = el.value;
  el.value = '';
  if(v === '') return;                       // keep what is stored
  if(v.trim() === ''){
    if(!confirm(t('set.sec.webpass.remove','Remove the dashboard password?\n\nThe login form goes away and the dashboard opens with the API key again, as it did before. Every signed-in browser is signed out.')))
      return;
    await setCfg('web_password', '');
    return;
  }
  await setCfg('web_password', v);
}


// `signOut()` is NOT here. It is web/ui-signout.html, shared with the
// wall, which is behind the same login gate and had no way out of it
// until 21 Sep 2026. `assets.rs` substitutes the partial into this
// page's <head>, so the pill's `onclick` resolves it as before.

// Sign EVERY browser out, including this one. The daemon drops the whole
// session table, so the reload that follows lands on the form.

export async function signOutEverywhere(btn){
  if(!confirm(t('set.sec.logoutall.confirm','Sign every browser out of the dashboard?\n\nThis one included - you will be asked for the password again. Sonarr, Radarr and phone apps are not affected.')))
    return;
  await busy(btn, t('set.sec.logoutall.working','Signing out…'), async () => {
    mustOk(await api('config', '&name=web_logout_all&value=1', undefined, true));
    location.href = '/';
  });
}


// Same two buttons for the add-only NZB key (a Reddit ask: NZB Donkey
// wants this key, and there was no way to see or mint one). Reveal
// rides apikey_show, which returns both keys; both buttons still need
// the full API key, so the NZB key can never read or rotate itself.

export async function showNzbKey(btn){
  const el=/** @type {HTMLInputElement|null} */(document.getElementById('s_nzbkey'));
  if(btn.dataset.shown){
    mintedClear('s_nzbkey');
    el.value='';
    el.placeholder=t('ph.rotate','set: type a new key to rotate');
    delete btn.dataset.shown; setHtml(btn, t('set.sec.apikey.show','Show'));
    return;
  }
  const j=await api('apikey_show');
  if(!j || j.status===false){ toast(tErr(j&&j.error)||t('set.sec.apikey.err','Could not read the key.'), true); return; }
  if(!j.nzbkey){ toast(t('set.sec.nzbkey.none','No NZB key is set. Create one, or type your own in the box.'), true); return; }
  el.value=j.nzbkey;
  el.select && el.select();
  try{ await navigator.clipboard.writeText(j.nzbkey); toast(t('set.sec.nzbkey.copied','NZB key copied to the clipboard.')); }
  catch(e){ toast(t('set.sec.nzbkey.shown','NZB key shown - copy it from the box.')); }
  btn.dataset.shown='1'; setHtml(btn, t('set.sec.apikey.hide','Hide'));
}

export async function newNzbKey(){
  if(!confirm(t('set.sec.nzbkey.confirm','Create a new NZB key?\n\nThe old one stops working immediately, so anything already submitting NZBs with it (NZB Donkey, scripts) has to be given the new key.')))
    return;
  const j=await api('nzbkey_new', undefined, undefined, true);
  if(!j || j.status===false || !j.nzbkey){ toast(tErr(j&&j.error)||t('set.sec.apikey.err','Could not read the key.'), true); return; }
  _set_nzbkeyMem(j.nzbkey);  // authorizes an apikey bootstrap this session, same as typing one
  // Same modal-resolve as newApiKey: a rotation must never leave an
  // open key prompt awaiting a value the page already holds.
  if(keyPrompt) keyFinish(true);
  const el=/** @type {HTMLInputElement|null} */(document.getElementById('s_nzbkey'));
  mintedShow('s_nzbkey', j.nzbkey);
  const lost = j.saved === false;
  if(lost) durNotice('nzbkey', t('set.sec.nzbkey','NZB key')); else durNoticeSaved('nzbkey');
  const ok = lost ? t('toast.savedNotDurable','“{n}” is live now, but it could not be written to disk - it reverts when nzbfast restarts.',{n:t('set.sec.nzbkey','NZB key')})
                  : t('set.sec.nzbkey.new.ok','New NZB key created. Paste it into anything that submits NZBs with the add-only key.');
  try{ await navigator.clipboard.writeText(j.nzbkey); toast(lost?ok:t('set.sec.nzbkey.newcopied','New NZB key created and copied. Paste it into anything that submits NZBs with the add-only key.'), lost); }
  catch(e){
    // Same no-clipboard LAN origin as newApiKey.
    el.select && el.select();
    toast(ok + ' ' + t('open.copyfail','Could not reach the clipboard - the key is selected, copy it by hand.'), true);
  }
  const b=document.getElementById('s_nzbkey_show');
  if(b){ b.dataset.shown='1'; setHtml(b, t('set.sec.apikey.hide','Hide')); }
  // Same as newApiKey: the latch keeps the minted value on screen across
  // this reload and any concurrent one - the clipboard write is not
  // guaranteed to have worked.
  await loadSettings();
}


// Settings backup: one JSON file with everything a lost /config takes
// (settings, servers with their passwords, both keys). The server side
// is backup_export / backup_import in api/config.rs, both behind
// the full API key.

export async function backupDownload(){
  const j=await api('backup_export');
  if(!j || j.status===false || !j.backup){ toast(tErr(j&&j.error)||t('set.sec.backup.err','Could not make the backup.'), true); return; }
  const blob=new Blob([JSON.stringify(j.backup,null,2)],{type:'application/json'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download='nzbfast-backup-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
  toast(t('set.sec.backup.done','Backup downloaded. It holds passwords and keys - keep the file private.'));
}

export async function backupRestore(input){
  const f=input.files&&input.files[0]; input.value='';
  if(!f) return;
  let bundle;
  try{ bundle=JSON.parse(await f.text()); }
  catch(e){ toast(t('set.sec.backup.notone','That file is not an nzbfast backup.'), true); return; }
  if(!confirm(t('set.sec.backup.confirm','Restore this backup?\n\nEvery setting, server and key on this install is replaced by what the backup holds, and nzbfast restarts to apply it.')))
    return;
  const j=await apiPost('backup_import', bundle);
  if(!j || j.status===false){ toast(tErr(j&&j.error)||t('set.sec.backup.notone','That file is not an nzbfast backup.'), true); return; }
  toast(t('set.sec.backup.restored','Backup restored - restarting nzbfast to apply it.'));
  // The user already confirmed the restart in the prompt above, so go
  // straight to the API rather than through restartDaemon()'s own
  // confirm. The one platform that cannot restart in place is told
  // what to do instead.
  const rj=await api('restart_daemon','',undefined,true);
  if(rj && rj.status===false){
    toast(rj.error==='restart-unsupported'
      ? t('set.sec.backup.winrestart','Restored. Restart nzbfast from the system tray to apply it.')
      : (tErr(rj.error)||rj.error||t('err.rejected','rejected')), true);
  }
}

export async function saveKey(name, el){
  const v=el.value.trim();
  if(!v) return; // blank = keep (never clear auth by accident)
  // Typing your own key rotates the daemon exactly as Create new does,
  // so it takes the same gate: the polls already in flight are about to
  // be refused for a key this page is in the middle of setting, and they
  // must wait for it rather than ask for one.
  const rotating = name==='apikey';
  let ok=false;
  if(rotating) keyRotateStart();
  try{
    ok=await setCfg(name, v);
    if(ok && rotating) adoptKey(v);
  } finally { if(rotating) keyRotateEnd(); }
  if(ok){
    // Typed by hand, so it is not a minted value the page is holding on
    // screen for them - drop any latch so loadSettings can go back to
    // treating the box as write-only.
    mintedClear(name==='apikey'?'s_apikey':'s_nzbkey');
    if(name==='nzbkey'){ _set_nzbkeyMem(v); }   // remember to authorize an apikey bootstrap this session
    loadSettings();
  }
}

// What the note under Line speed says. Two candidates share the slot:
// the ladder's provider verdict (server-built, from get_config), and the
// learner's units note (link_line_hint on the queue poll) for a line
// speed that reads as bytes when the plan was quoted in megabits - the
// classic "1G" typed for a 1 Gbps line, anchoring the graph 8x high.
// The units note wins the slot: with the yardstick itself wrong, any
// verdict scored against it is noise.
// Settings whose save-time warning is always about a rule (#18). The
// wrapper copy names one, so a setting that is not in here must not
// borrow it - see setCfg.

export function extUnrarNote(missing){
  const row=document.getElementById('extUnrarRow');
  if(!row) return '';
  const msg=missing?t('set.watchdir.extunrar.missing','unrar is not installed, so nzbfast keeps unpacking with its built-in extractor. Install unrar, or put it beside the nzbfast program, and this setting takes effect on the very next unpack.'):'';
  row.style.display=msg?'':'none';
  document.getElementById('extUnrarNote').textContent=msg?('⚠ '+msg):'';
  return msg;
}

export let serverTuneHint='';

export function renderTuneHint(){
  const thr=document.getElementById('tuneHintRow');
  if(!thr) return;
  const msg=lineHint
    ? t('set.speed.line.bits','Your measured peak is about an eighth of this Line speed. Providers quote megabits: if your line is 1 Gbps, enter 1Gbps, not 1G or 1GB.')
    : serverTuneHint;
  thr.style.display=msg?'':'none';
  document.getElementById('tuneHint').textContent=msg?('⚠ '+msg):'';
}

// The sign-out pill in the nav. `web_login` is the daemon's own answer
// to "is there a login form", so the page does not re-derive the
// both-halves rule that `websession::login_on` owns.
//
// ONE function with TWO callers, and the second one is why it exists.
// This used to be two lines inside loadSettings(), which runs only when
// somebody OPENS Settings - so on a protected install the only control
// that signs a browser out was invisible until the user had been to a
// page they had no reason to visit. Found 21 Sep 2026 by
// journeys/tests/login.spec.ts, which is what that suite is for.
// checkWelcome() already reads the same `get_config` at boot, so the fix
// is a second call and not a second fetch.

export function renderSignoutPill(c){
  // The reveal itself is the wall's too, so it lives in the shared
  // partial; what stays here is the dashboard's own SOURCE for it - the
  // `get_config` answer, which the wall does not fetch.
  revealSignoutPill(!!(c&&c.web_login));
}

export async function loadSettings(){
  // Appearance is browser-local, so it does not wait on the daemon and
  // must still populate if the config call fails below.
  initAppearanceControls();
  const j=await api('get_config');
  const c=(j.config||{}).nzbfast;
  if(!c){ toast(t('toast.oldDaemon','This daemon predates the settings API. Rebuild it.'), true); return; }
  SAVED_CFG=c;
  if(SRV_DIRTY && !srvFormOpen()){ SRV_DIRTY=false; renderSaveBar(); }
  // Never clobber the field the user is typing in.
  const put=(id,v)=>{ const el=/** @type {HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement|null} */(document.getElementById(id)); if(el&&document.activeElement!==el) el.value=v; };
  put('s_speedlimit', sizeStr(c.speedlimit));
  put('s_line_speed', sizeStr(c.line_speed));
  // The tuner's line-speed verdict: server-built text, shown only when
  // the measured providers fall well short of the stated line. The
  // units note can outrank it (renderTuneHint), so remember it apart.
  serverTuneHint=(c.tune_hint||'').trim();
  renderTuneHint();
  const asp=/** @type {HTMLInputElement|null} */(document.getElementById('s_auto_speed'));
  if(document.activeElement!==asp) asp.checked=!!c.auto_speed;
  const adf=/** @type {HTMLInputElement|null} */(document.getElementById('s_auto_defer'));
  if(document.activeElement!==adf) adf.checked=!!c.auto_defer;
  const apf=/** @type {HTMLInputElement|null} */(document.getElementById('s_auto_prefetch'));
  if(document.activeElement!==apf) apf.checked=!!c.auto_prefetch;
  const rsg=/** @type {HTMLInputElement|null} */(document.getElementById('s_race_stragglers'));
  if(rsg&&document.activeElement!==rsg) rsg.checked=!!c.race_stragglers;
  const adt=/** @type {HTMLInputElement|null} */(document.getElementById('s_adaptive_timeouts'));
  if(adt&&document.activeElement!==adt) adt.checked=!!c.adaptive_timeouts;
  const orr=/** @type {HTMLInputElement|null} */(document.getElementById('s_oracle_route'));
  if(orr&&document.activeElement!==orr) orr.checked=!!c.oracle_route;
  put('s_oracle_sample', c.oracle_sample??300);
  const phc=/** @type {HTMLInputElement|null} */(document.getElementById('s_post_health'));
  if(phc&&document.activeElement!==phc) phc.checked=!!c.post_health;
  const phd=/** @type {HTMLInputElement|null} */(document.getElementById('s_post_health_defer'));
  if(phd&&document.activeElement!==phd) phd.checked=!!c.post_health_defer;
  const phf=/** @type {HTMLInputElement|null} */(document.getElementById('s_post_health_fail'));
  if(phf&&document.activeElement!==phf) phf.checked=!!c.post_health_fail;
  // §282 item 13. Same activeElement guard as every control above: a
  // poll landing while the user is mid-edit must not overwrite what
  // they are typing.
  for(const [id,key] of [['s_alt_hold_count','alt_hold_count'],
                         ['s_alt_max_copies','alt_max_copies'],
                         ['s_alt_max_extra_bytes','alt_max_extra_bytes']]){
    const el=/** @type {HTMLInputElement|null} */(document.getElementById(id));
    if(el&&document.activeElement!==el) el.value=c[key]!=null?c[key]:'';
  }
  for(const [id,key] of [['s_alt_auto_switch','alt_auto_switch'],
                         ['s_alt_auto_search','alt_auto_search']]){
    const el=/** @type {HTMLInputElement|null} */(document.getElementById(id));
    if(el&&document.activeElement!==el) el.checked=!!c[key];
  }
  [['s_auto_rename',c.auto_rename],['s_rename_resolution',c.rename_resolution],
   ['s_rename_vcodec',c.rename_vcodec],['s_rename_acodec',c.rename_acodec],
   ['s_rename_source',c.rename_source],['s_rename_group',c.rename_group],
   ['s_rename_year_parens',c.rename_year_parens],['s_rename_quality_brackets',c.rename_quality_brackets],
   ['s_rename_extra_words',c.rename_extra_words],['s_rename_identify',c.rename_identify],
   ['s_rename_episode_titles',c.rename_episode_titles],
   ['s_skip_samples',c.skip_samples],
   ['s_repair_defer_long',c.repair_defer_long],
   ['s_failed_delete_files',c.failed_delete_files],
   ['s_rename_junk',c.rename_junk],['s_rename_media_only',c.rename_media_only],
   // Not a rename-sub either: it is the OTHER answer to what a finished
   // download is called, so it stays readable with auto-rename off.
   ['s_rename_from_nzb',c.rename_from_nzb],
   // Not a rename-sub: the lookup runs whether or not files are renamed,
   // and what it finds reaches History either way.
   ['s_identity_lookup',c.identity_lookup]]
    .forEach(([id,v])=>{const el=/** @type {HTMLInputElement|null} */(document.getElementById(id));if(el&&document.activeElement!==el)el.checked=!!v;});
  renameToggles();
  const acn=/** @type {HTMLInputElement|null} */(document.getElementById('s_auto_conn'));
  if(document.activeElement!==acn) acn.checked=!!c.auto_connections;
  const tst=document.getElementById('tuneState');
  // Only hosts a ladder actually measured. `note_capped` creates an
  // entry for a provider that has never been probed, carrying
  // connections 0, and listing it here read as "Auto-tuned: host -> 0".
  if(tst){const m=c.conntune||{};const hs=Object.keys(m).filter(h=>m[h].connections>0).sort();
    tst.textContent=hs.length?t('ladder.tuned','Auto-tuned:')+' '+hs.map(h=>`${h} → ${m[h].connections}`).join(' · '):'';}
  const aup=/** @type {HTMLInputElement|null} */(document.getElementById('s_update_checks'));
  if(document.activeElement!==aup) aup.checked=!!c.update_checks;
  put('s_update_url', c.update_url??'');
  put('s_connections', c.connections); put('s_window', c.window); put('s_decoders', c.decoders);
  // TODO 312 item 1: null is the automatic curve, and the field has to
  // read EMPTY for it - `??''` rather than `||''` on purpose, because 0
  // is a real value here (the rule turned off) and must survive.
  put('s_line_cap_fleet', c.line_cap_fleet ?? '');
  // One select over the fast_verify/verify_lean pair. The daemon derives
  // verify_mode from both, so this reads it rather than the bool - and
  // the fast_verify setting stays writable for anything already scripted
  // against it.
  put('s_verify_mode', c.verify_mode||(c.fast_verify===false||c.fast_verify===0?'full':'fast'));
  // get_config always reports the live value, so no default is assumed
  // here - the daemon's FAST_PAR_DEFAULT is the authority.
  // Reported by get_config as the value actually in effect, which
  // includes one that came from NZBFAST_VERIFY_IFSC_ONLY - so read it
  // straight rather than assuming the off default.
  const ffc=/** @type {HTMLInputElement|null} */(document.getElementById('s_fast_final_check'));
  if(document.activeElement!==ffc) ffc.checked=c.fast_final_check===true||c.fast_final_check===1;
  const fpp=/** @type {HTMLInputElement|null} */(document.getElementById('s_fast_par'));
  if(document.activeElement!==fpp) fpp.checked=c.fast_par===true||c.fast_par===1;
  const peu=/** @type {HTMLInputElement|null} */(document.getElementById('s_prefer_external_unrar'));
  if(document.activeElement!==peu) peu.checked=c.prefer_external_unrar===true||c.prefer_external_unrar===1;
  // A note about a setting that is off is a note about nothing: clear it
  // for whoever turned it off somewhere else (another tab, the CLI). The
  // other direction is not symmetric - only a SAVE probes, so a settings
  // read can never raise this note, only retire it.
  if(!peu.checked) extUnrarNote(false);
  put('s_mem_limit', sizeStr(c.mem_limit));
  // The field above shows the SAVED figure, not the running one: the
  // `pending` block in api/config.rs deliberately leaves mem_limit out
  // ("mem_limit already surfaces its saved value directly"), because
  // `mem_limit` and `mem_budget_total` are different quantities rather
  // than one quantity in two states - 0 means "size it from this
  // machine's RAM", which has no figure to show in the field at all.
  // The consequence, until 17 Sep 2026, was that the budget the daemon
  // is actually working to appeared on NO surface: typing a new number
  // made the number change and nothing else, while the row's restart
  // badge was the only hint that it had not taken effect. Reproduced on
  // a scratch daemon (claim `daemon-memlimit-published-once-at-boot`):
  // write 3G, mem_limit echoes 3000000000, mem_budget_total and
  // /metrics' nzbfast_memory_budget_bytes both stay on the boot figure;
  // restart and all three agree. So show the resolved figure beside the
  // field. Why the daemon does not simply republish on the write is
  // censused at the "mem_limit" arm of settings_apply.rs.
  const mif=document.getElementById('s_mem_inforce');
  if(mif) mif.textContent = c.mem_budget_total
    ? t('set.perf.mem.inforce','in force now: {n}',{n:fmtBytes(c.mem_budget_total)})
    : '';
  put('s_out_dir', c.out_dir); put('s_move_completed', c.move_completed||'');
  // TODO 317. Same focus guard as the two ticks above: a settings
  // poll landing while the box is being clicked must not fight it.
  const wtg=/** @type {HTMLInputElement|null} */(document.getElementById('s_write_through'));
  if(document.activeElement!==wtg) wtg.checked=c.write_through===true||c.write_through===1;
  // TODO 310 stage 2. Same focus guard again, and the same shape: this
  // one is the on-switch for the whole check-and-repair road, so a poll
  // landing mid-click must not put it back.
  const wmf=/** @type {HTMLInputElement|null} */(document.getElementById('s_write_manifest'));
  if(document.activeElement!==wmf) wmf.checked=c.write_manifest===true||c.write_manifest===1;
  // TODO 310 stage 2, the scheduled sweep. Same focus guard again for
  // the switch; the three ceilings go through `put`, which already
  // carries it. The byte one reads back through sizeStr for the reason
  // min_free does: the daemon stores bytes and the field takes "20G".
  const hau=/** @type {HTMLInputElement|null} */(document.getElementById('s_heal_auto'));
  if(document.activeElement!==hau) hau.checked=c.heal_auto===true||c.heal_auto===1;
  put('s_heal_auto_interval_h', c.heal_auto_interval_h??168);
  put('s_heal_auto_max_jobs', c.heal_auto_max_jobs??4);
  put('s_heal_auto_max_bytes', sizeStr(c.heal_auto_max_bytes));
  initMovePace(c.move_pace||'yield');
  // Same guard as #smartrows / #catrows below: register_cat adds a
  // category the moment a job arrives carrying one, and rebuilding the
  // table under the user would discard a half-typed row.
  if(!document.querySelector('#catfilerows :focus')&&!DIRTY_LISTS.has('catfilerows')) renderCatFiles(c.categories||'', c.move_completed_cats||'', c.cat_meta||{}, c.write_through_cats||'');
  put('s_out_umask', c.out_umask||''); put('s_min_free', sizeStr(c.min_free)); put('s_quota', sizeStr(c.quota));
  put('s_quota_period', c.quota_period||'d');
  put('s_log_detail', c.log_detail||'normal');
  put('s_dupe_action', c.dupe_action||'pause');
  put('s_dupe_scope', c.dupe_scope||'smart');
  put('s_nested_max_depth', c.nested_max_depth??5);
  put('s_watch', c.watch); put('s_script', c.script);
  put('s_queue_finished_action', c.queue_finished_action||'none');
  put('s_queue_finished_script', c.queue_finished_script);
  put('s_queue_finished_delay_secs', c.queue_finished_delay_secs??60);
  put('s_watch_interval_secs', c.watch_interval_secs??5);
  put('s_script_timeout_secs', c.script_timeout_secs??3600);
  put('s_pre_queue_script', c.pre_queue_script);
  // Read-only: the daemon's own sentence about which mechanism is in
  // force, or why none is. Not translated - it names a binary.
  const sbx=document.getElementById('s_sandbox');
  if(sbx) sbx.textContent = (c.sandbox&&c.sandbox.detail)||'';
  put('s_pre_queue_timeout_secs', c.pre_queue_timeout_secs??30);
  put('s_cleanup_exts', (c.cleanup_exts||[]).join(', '));
  put('s_refuse_exts', (c.refuse_exts||[]).join(', '));
  put('s_password_prompt', c.password_prompt||'done');
  put('s_unpack_eat_volumes', c.unpack_eat_volumes||'off');
  put('s_preview', c.preview||'metadata-only');
  put('s_password_file', c.password_file||'');
  document.getElementById('s_pwfile_count').textContent=
    t('set.watchdir.pwfile.count','stored: {n}',{n:c.password_file_count??0});
  // Same focus guard as every sibling checkbox: setCfg calls loadSettings()
  // after each successful write, so a save triggered by another control can
  // resolve against a pre-write snapshot and flip this back under the
  // cursor - the daemon keeps the right value while the UI shows the
  // opposite.
  const pcl=/** @type {HTMLInputElement|null} */(document.getElementById('s_par_cleanup'));
  if(document.activeElement!==pcl) pcl.checked = c.par_cleanup!==false;
  const wkn=/** @type {HTMLInputElement|null} */(document.getElementById('s_watch_keep'));
  if(wkn && document.activeElement!==wkn) wkn.checked = c.watch_keep_nzb===true;
  const rfd=/** @type {HTMLInputElement|null} */(document.getElementById('s_refeed_nzb'));
  if(rfd && document.activeElement!==rfd) rfd.checked = c.refeed_nzb===true;
  // Defaults ON in the daemon, so an absent key must not read as off.
  const scf=/** @type {HTMLInputElement|null} */(document.getElementById('s_script_confined'));
  if(scf && document.activeElement!==scf) scf.checked = c.script_confined!==false;
  const wrc=/** @type {HTMLInputElement|null} */(document.getElementById('s_watch_recursive'));
  if(wrc && document.activeElement!==wrc) wrc.checked = c.watch_recursive===true;
  const wmr=/** @type {HTMLInputElement|null} */(document.getElementById('s_watch_move_rejected'));
  if(wmr && document.activeElement!==wmr) wmr.checked = c.watch_move_rejected===true;
  // §129 3e. Defaults ON in the daemon, so an absent key must not read
  // as off - !==false, like par_cleanup above.
  const ssp=/** @type {HTMLInputElement|null} */(document.getElementById('s_slow_storage_pause'));
  if(ssp && document.activeElement!==ssp) ssp.checked = c.slow_storage_pause!==false;
  // No default assumed: the daemon's default is per platform (off on
  // Linux), and get_config always reports the live value.
  const dtt=/** @type {HTMLInputElement|null} */(document.getElementById('s_delete_to_trash'));
  if(document.activeElement!==dtt) dtt.checked = c.delete_to_trash===true||c.delete_to_trash===1;
  put('s_cleanup_delete_mode', c.cleanup_delete_mode||'follow');
  put('s_failure_link', c.failure_link||'off');
  put('s_auto_retry_mins', c.auto_retry_mins??20);
  put('s_server_outage_mins', c.server_outage_mins??15);
  {
    // The four preferred-version pickers are one setting; the daemon
    // stores and validates them together.
    const pq=c.prefer_quality||{};
    for(const f of ['res','hdr','acodec','vcodec']) put('s_pq_'+f, pq[f]||'');
  }
  // The master switch. Defaults OFF on a config that predates it, which
  // matches the daemon's own default; the daemon is the authority and
  // sends a real boolean, so this only covers a stale cached page.
  const iEn=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_enabled'));
  if(iEn&&document.activeElement!==iEn) iEn.checked=!!c.index_enabled;
  put('s_index_groups', (c.index_groups||[]).join(', '));
  // Spotnet: its own switch, same focus guard.
  const spEn=/** @type {HTMLInputElement|null} */(document.getElementById('s_spot_enabled'));
  if(spEn&&document.activeElement!==spEn) spEn.checked=!!c.spot_enabled;
  put('s_spot_groups', (c.spot_groups||[]).join(', '));
  put('s_spot_backfill', c.spot_backfill);
  put('s_spot_deepen', c.spot_deepen??20000);
  put('s_spot_resolve', c.spot_resolve??40);
  if(!document.querySelector('#interestRows :focus')) loadInterests();
  // Same focus guard as the other checkboxes: a poll must not yank a
  // control out from under someone mid-click.
  const isc=/** @type {HTMLInputElement|null} */(document.getElementById('s_group_desc_isc'));
  if(isc&&document.activeElement!==isc) isc.checked=!!c.group_desc_isc;
  put('s_index_interval_secs', c.index_interval_secs); put('s_index_backfill', c.index_backfill);
  put('s_index_tip_secs', c.index_tip_secs??20);
  put('s_index_scan_par', c.index_scan_par??3);
  put('s_index_deepen', c.index_deepen??200000);
  const cov=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_coverage'));
  if(cov&&document.activeElement!==cov) cov.checked=c.index_coverage!==false;
  put('s_index_gapfill', c.index_gapfill??4);
  const p7z=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_probe7z'));
  if(p7z&&document.activeElement!==p7z) p7z.checked=c.index_probe7z!==false;
  put('s_index_probe7z_budget', c.index_probe7z_budget??150);
  const pst=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_pesto'));
  if(pst&&document.activeElement!==pst) pst.checked=c.index_pesto!==false;
  put('s_index_pesto_budget', c.index_pesto_budget??120);
  const nzi=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_nzbimport'));
  if(nzi&&document.activeElement!==nzi) nzi.checked=c.index_nzbimport!==false;
  put('s_index_nzbimport_budget', c.index_nzbimport_budget??300);
  put('s_index_max_age', Math.round((c.index_max_age_secs||0)/86400));
  const ret=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_retention'));
  if(ret&&document.activeElement!==ret) ret.checked=c.index_retention!==false;
  const pdl=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_pause_dl'));
  if(pdl&&document.activeElement!==pdl) pdl.checked=c.index_pause_on_download!==false;
  // Opt-IN pause, so === true: an absent value must read as "running".
  const enp=/** @type {HTMLInputElement|null} */(document.getElementById('s_enrich_paused'));
  if(enp&&document.activeElement!==enp) enp.checked=c.enrich_paused===true;
  // M35 phase 2: opt-IN, so === true (an absent value must read as off).
  const wex=/** @type {HTMLInputElement|null} */(document.getElementById('s_watchlist_external'));
  if(wex&&document.activeElement!==wex) wex.checked=c.watchlist_external===true;
  // §74: on by default, so !== false - and inert anyway without the
  // built-in indexer, which is where the arrivals come from.
  const win=/** @type {HTMLInputElement|null} */(document.getElementById('s_watchlist_instant'));
  if(win&&document.activeElement!==win) win.checked=c.watchlist_instant!==false;
  put('s_watchlist_instant_max', c.watchlist_instant_max??6);
  // TODO 304 stage 2. Opt-IN, so === true: an absent value must read as
  // off - the daemon's own default for both of these is off, and a
  // checkbox that renders on for a feature that is not running is the
  // worst of the three states.
  const wdf=/** @type {HTMLInputElement|null} */(document.getElementById('s_watchlist_deferred'));
  if(wdf&&document.activeElement!==wdf) wdf.checked=c.watchlist_deferred===true;
  put('s_insurance_cap_gb', c.insurance_cap_gb??0);
  put('s_index_gates', c.index_gates||'');
  // Pre feed. Opt-IN, so === true: an absent value must read as off.
  const pdb=/** @type {HTMLInputElement|null} */(document.getElementById('s_predb_enabled'));
  if(pdb&&document.activeElement!==pdb) pdb.checked=c.predb_enabled===true;
  put('s_predb_server', c.predb_server||'');
  put('s_predb_channels', c.predb_channels||'');
  put('s_predb_nick', c.predb_nick||'');
  put('s_predb_max_rows', c.predb_max_rows??250000);
  put('s_predb_seed_days', c.predb_seed_days??180);
  for(const [el,key] of [['s_predb_corr_enabled','predb_corr_enabled'],
                         ['s_predb_corr_auto','predb_corr_auto']]){
    const n=/** @type {HTMLInputElement|null} */(document.getElementById(el));
    if(n&&document.activeElement!==n) n.checked=c[key]===true;
  }
  // Parity scoreboard. Opt-IN, so === true; the key is never echoed,
  // only has_scoreboard_key - the box stays blank and the placeholder
  // says whether one is stored.
  const sbe=/** @type {HTMLInputElement|null} */(document.getElementById('s_scoreboard_enabled'));
  if(sbe&&document.activeElement!==sbe) sbe.checked=c.scoreboard_enabled===true;
  // The reference picker: the user's enabled indexer accounts by name,
  // plus the manual another-account option as value "". A stored pick
  // whose account has vanished stays listed so the box shows the truth
  // instead of silently reading as the manual option.
  const sbs=/** @type {HTMLSelectElement|null} */(document.getElementById('s_scoreboard_source'));
  if(sbs&&document.activeElement!==sbs){
    const names=(Array.isArray(c.indexers)?c.indexers:[]).filter(i=>i.enabled).map(i=>String(i.name));
    const cur=c.scoreboard_source||'';
    if(cur&&!names.includes(cur)) names.push(cur);
    mountMarkup(sbs, '<option value=""></option>'+names.map(n=>`<option>${esc(n)}</option>`).join(''));
    sbs.options[0].textContent=t('sb.src.other','another account, entered below');
    sbs.value=cur;
  }
  // Indexer-confirm (§161). Opt-IN like the scoreboard; the picker
  // offers the enabled indexer accounts only - no manual URL+key on
  // purpose, the lane's NZB grabs are metered per account. A stored
  // pick whose account has vanished stays listed so the box shows the
  // truth instead of silently reading as "no account picked".
  const ccf=/** @type {HTMLInputElement|null} */(document.getElementById('s_corr_confirm_enabled'));
  if(ccf&&document.activeElement!==ccf) ccf.checked=c.corr_confirm_enabled===true;
  const ccs=/** @type {HTMLSelectElement|null} */(document.getElementById('s_corr_confirm_source'));
  if(ccs&&document.activeElement!==ccs){
    const names=(Array.isArray(c.indexers)?c.indexers:[]).filter(i=>i.enabled).map(i=>String(i.name));
    const cur=c.corr_confirm_source||'';
    if(cur&&!names.includes(cur)) names.push(cur);
    mountMarkup(ccs, '<option value=""></option>'+names.map(nm=>`<option>${esc(nm)}</option>`).join(''));
    ccs.options[0].textContent=t('ccf.src.none','no account picked');
    ccs.value=cur;
  }
  put('s_scoreboard_url', c.scoreboard_url||'');
  const sbk=/** @type {HTMLInputElement|null} */(document.getElementById('s_scoreboard_key'));
  if(sbk&&document.activeElement!==sbk){ sbk.value=''; sbk.placeholder=c.has_scoreboard_key?t('ph.keyset','set: paste a new key to replace'):t('ph.unset','not set'); }
  const sbc=/** @type {HTMLInputElement|null} */(document.getElementById('s_scoreboard_calibrate'));
  if(sbc&&document.activeElement!==sbc) sbc.checked=c.scoreboard_calibrate===true;
  // Empty = every category, same convention as the eviction kinds list.
  const sbcats=(Array.isArray(c.scoreboard_cats)?c.scoreboard_cats
    :String(c.scoreboard_cats??'').split(',')).map(s=>String(s).trim()).filter(Boolean);
  SB_CAT_BOXES
    .forEach(([k,id])=>{ const el=/** @type {HTMLInputElement|null} */(document.getElementById(id));
      if(el&&document.activeElement!==el) el.checked=!sbcats.length||sbcats.includes(k); });
  const ok=/** @type {HTMLInputElement|null} */(document.getElementById('s_omdb_key'));
  if(document.activeElement!==ok){ ok.value=''; ok.placeholder=c.has_omdb?t('ph.keyset','set: paste a new key to replace'):t('ph.omdbunset','not set: paste your key here'); }
  // §193 d: write-only, exactly like the two keys above - the box stays
  // blank and the placeholder is the only thing that says one is stored.
  const tk=/** @type {HTMLInputElement|null} */(document.getElementById('s_tmdb_key'));
  if(tk&&document.activeElement!==tk){ tk.value=''; tk.placeholder=c.has_tmdb?t('ph.keyset','set: paste a new key to replace'):t('ph.unset','not set'); }
  // §193 a and b. Both ship ON, so an absent value must read as ON -
  // !==false, not ===true, or an older daemon's silence would show the
  // filter and the recording as off while they are running.
  const adl=/** @type {HTMLInputElement|null} */(document.getElementById('s_wall_hide_adult'));
  if(adl&&document.activeElement!==adl) adl.checked=c.wall_hide_adult!==false;
  const slg=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_search_log'));
  if(slg&&document.activeElement!==slg) slg.checked=c.index_search_log!==false;
  put('s_index_db', c.index_db);
  // Index size cap. The daemon takes a SAB-style size string and hands
  // back bytes, exactly like mem_limit/min_free; tolerate either, so a
  // config that echoes "20G" straight back still shows "20G".
  put('s_index_max_bytes', typeof c.index_max_bytes==='string'?c.index_max_bytes:sizeStr(c.index_max_bytes));
  const evc=/** @type {HTMLInputElement|null} */(document.getElementById('s_index_evict'));
  if(evc&&document.activeElement!==evc) evc.checked=!!c.index_evict;   // ships OFF
  put('s_index_evict_order', c.index_evict_order||'ladder');
  put('s_index_evict_scope', c.index_evict_scope||'all');
  put('s_index_evict_headroom', c.index_evict_headroom ?? 10);
  const ekinds=(Array.isArray(c.index_evict_kinds)?c.index_evict_kinds
    :String(c.index_evict_kinds??'').split(',')).map(s=>String(s).trim()).filter(Boolean);
  EVICT_KIND_BOXES
    .forEach(([k,id])=>{ const el=/** @type {HTMLInputElement|null} */(document.getElementById(id));
      if(el&&document.activeElement!==el) el.checked=!ekinds.length||ekinds.includes(k); });
  evictToggles(); refreshDbState(); predbToggles(); refreshPredb(); refreshPredbCorr(); refreshCorrConfirm(); refreshProbe7z(); refreshPesto(); refreshScoreboard(); refreshSearchLog();
  put('s_library_cats', (c.library_cats||[]).join(', '));
  put('s_library_recheck_secs', c.library_recheck_secs);
  put('s_port', c.port);
  put('s_bind', c.bind||'');
  put('s_tls_cert', c.tls_cert||'');
  put('s_tls_key', c.tls_key||'');
  // §141: an empty cors_origin is a real setting ("send no header"), not
  // a missing one, so the ?? keeps it distinct from an older daemon that
  // does not report the row at all.
  put('s_cors_origin', c.cors_origin ?? '*');
  put('s_ui_locale', c.ui_locale||'');
  const hr=/** @type {HTMLInputElement|null} */(document.getElementById('s_history_rows'));
  if(hr && document.activeElement!==hr && c.history_rows) hr.value=c.history_rows;
  if(typeof c.history_rows==='number' && c.history_rows!==HIST_ROWS){ _set_HIST_ROWS(c.history_rows); renderHistory(); }
  // Issue #45 History cleanup. Every read is guarded and every value is
  // coerced: loadSettings has no try/catch, so one throw here would
  // leave every card BELOW this one unpopulated (which is how a blank
  // Settings page shipped in the 1.1.5 betas). An older daemon reports
  // neither key, and Number(undefined)||0 is the right answer for both.
  const hSecs=Math.max(0,Number(c.history_keep_secs)||0);
  const hCount=Math.max(0,Number(c.history_keep_count)||0);
  const hAge=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_age'));
  const hUnit=/** @type {HTMLSelectElement|null} */(document.getElementById('s_hist_age_unit'));
  if(hAge&&hUnit&&document.activeElement!==hAge&&document.activeElement!==hUnit){
    // Show the largest unit the stored seconds divide into evenly, so
    // 30 days reads as "30 days" and 20 minutes as "20 minutes". A
    // stored 0 leaves the unit alone - there is no unit to infer, and
    // snapping the select back to minutes under someone who had just
    // picked days would look like the page fighting them.
    if(hSecs>0){
      const unit=hSecs%86400===0?86400:hSecs%3600===0?3600:60;
      hUnit.value=String(unit);
      hAge.value=String(Math.round(hSecs/unit));
    } else hAge.value='0';
  }
  const hCnt=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_count'));
  if(hCnt&&document.activeElement!==hCnt) hCnt.value=String(hCount);
  const hClean=/** @type {HTMLInputElement|null} */(document.getElementById('s_hist_clean'));
  let hStick=false;
  try{ hStick=localStorage.nzbfastHistClean==='1'; }catch(e){}
  const hOn=hSecs>0||hCount>0||hStick;
  if(hClean&&document.activeElement!==hClean) hClean.checked=hOn;
  histCleanRows(hOn);
  // Same activeElement guard as every other checkbox here: a slower
  // sibling save's loadSettings must not write the box back (or repaint
  // the page via applyHistColor/applyChipColor) under the user's click.
  const hc=/** @type {HTMLInputElement|null} */(document.getElementById('s_history_color_names'));
  if(hc && document.activeElement!==hc){
    hc.checked=c.history_color_names!==false;
    applyHistColor(c.history_color_names!==false);
  }
  const mc=/** @type {HTMLInputElement|null} */(document.getElementById('s_media_chip_color'));
  if(mc && document.activeElement!==mc) mc.checked=c.media_chip_color!==false;
  const sc=/** @type {HTMLInputElement|null} */(document.getElementById('s_shape_chip_color'));
  if(sc && document.activeElement!==sc) sc.checked=c.shape_chip_color!==false;
  if(document.activeElement!==mc && document.activeElement!==sc)
    applyChipColor(c.media_chip_color!==false, c.shape_chip_color!==false);
  const ub=/** @type {HTMLSelectElement|null} */(document.getElementById('s_unit_bits'));
  if(ub && document.activeElement!==ub) ub.value=c.unit_bits?'bits':'bytes';
  if(!!c.unit_bits!==UNIT_BITS) applyUnitMode(!!c.unit_bits);
  const ak=/** @type {HTMLInputElement|null} */(document.getElementById('s_apikey'));
  const nk=/** @type {HTMLInputElement|null} */(document.getElementById('s_nzbkey'));
  // Write-only fields - EXCEPT while a just-minted key is latched into
  // one of them (mintedShow). This function is not only called by the
  // panel: a concurrent one, or one that was parked on the key modal
  // through the rotation, used to resume and wipe the single copy of a
  // fresh key off the screen.
  if(document.activeElement!==ak){ ak.value=mintedKey.s_apikey; ak.placeholder=c.has_apikey?t('ph.rotate','set: type a new key to rotate'):t('ph.apiunset','not set: type a key to require auth'); }
  if(document.activeElement!==nk){ nk.value=mintedKey.s_nzbkey; nk.placeholder=c.has_nzbkey?t('ph.rotate','set: type a new key to rotate'):t('ph.unset','not set'); }
  // The terminal shouts about an open API; until now the page whispered
  // (an empty input) while the Remote access card above it handed out
  // LAN URLs and QR codes. Same fact, same volume, in both places.
  const ob=document.getElementById('secOpenBadge'); if(ob) ob.style.display=c.has_apikey?'none':'';
  const on=document.getElementById('remoteOpenNote'); if(on) on.style.display=c.has_apikey?'none':'';
  // TODO 19: the dashboard login. The username box echoes the stored
  // name (it is not a secret); the password box is write-only like the
  // two keys above it, and says only whether one is stored.
  const wu=/** @type {HTMLInputElement|null} */(document.getElementById('s_web_username'));
  if(wu && document.activeElement!==wu) wu.value=c.web_username||'';
  const wp=/** @type {HTMLInputElement|null} */(document.getElementById('s_web_password'));
  if(wp && document.activeElement!==wp) wp.value='';
  const wps=document.getElementById('s_web_password_state');
  // Deliberately NOT a plural family. "signed in" counts browsers rather
  // than agreeing with one, so a `.one/.many` pair here would cost every
  // Slavic catalogue a `.few` and Arabic four extra forms to say the same
  // thing in every one of them.
  if(wps) wps.textContent = (c.has_web_password
    ? t('set.sec.webpass.on','stored · {n} signed in',{n:c.web_sessions||0})
    : t('set.sec.webpass.off','not set'));
  renderSignoutPill(c);
  noteServerConfig(c); renderServers(); renderSetup(c); renderPresetState();
  if(!document.querySelector('#schedrows :focus')&&!PEND.has('schedule')) renderSched(parseSchedText(c.schedule));
  if(!document.querySelector('#feedrows :focus')&&!DIRTY_LISTS.has('feedrows')) renderFeeds(c.feeds||[]);
  if(!document.querySelector('#idxrows :focus')&&!DIRTY_LISTS.has('idxrows')) renderIdx(c.indexers||[]);
  if(!document.querySelector('#smartrows :focus')&&!DIRTY_LISTS.has('smartrows')) renderSmart(c.smart_folders||[]);
  _set_wlCats(c.custom_categories||[]);   // the watchlist kind select reads this
  if(!document.querySelector('#catrows :focus')&&!DIRTY_LISTS.has('catrows')) renderCats(wlCats);
  if(!document.querySelector('#notifyrows :focus')&&!DIRTY_LISTS.has('notifyrows')) renderNotify(c.notify_targets||[]);
  put('s_arr_giveup_threshold', c.arr_giveup_threshold??0);
  if(!document.querySelector('#arrrows :focus')&&!DIRTY_LISTS.has('arrrows')) renderArr(c.arr_instances||[]);
  // Issue #31: the user stylesheet is a fixed name beside the config, so
  // the folder is the only part that varies - derive it from the path we
  // already publish rather than adding a field for it.
  const cssp=document.getElementById('cssPath');
  if(cssp&&c.config_path) cssp.textContent=c.config_path.replace(/[^/\\]+$/,'')+'custom.css';
  document.getElementById('setpaths').textContent=
    `${t('set.paths.servers','servers')} → ${c.config_path} · ${t('set.paths.saved','saved settings')} → ${c.settings_path}`+
    (c.password_file?` · ${t('set.paths.pwfile','archive passwords')} → ${c.password_file}`:'');
  renderPending(c.pending);
  reapplyPending();
  if(typeof syncDependentRows==='function') syncDependentRows();
}

// Browser-local language choice: persists like the other UI prefs, then
// reloads so every render path picks the new catalogue up cleanly.

export function setLang(v){
  if(v==='auto') delete localStorage.nzbfastLocale;
  else localStorage.nzbfastLocale=v;
  toast(t('toast.savedBrowser','Saved for this browser.'));
  // Applying a language needs a reload (every rendered string changes),
  // but landing back at the top of the dashboard is a trap: pick a script
  // you cannot read and you then have to find the language row again in a
  // UI you cannot read. Come back to Settings, scrolled to this control,
  // with it highlighted - so undoing the choice is always one glance away.
  try{ sessionStorage.nzbfastReturnTo='ui_lang'; }catch(_){}
  setTimeout(()=>location.reload(), 300);
}

// Honour the marker setLang leaves behind. Runs after the settings view
// exists; the marker is one-shot so a later manual reload lands normally.
// Open Settings and put a given row on screen, highlighted. Shared by the
// post-language-change landing and the version-number shortcut. Timers,
// not requestAnimationFrame - see the note in landOnRow's callers.

export function landOnRow(id){
  const el=document.getElementById(id);
  if(!el) return false;
  if(!inSettings) showSettings();
  const row=el.closest('.row')||el;
  // Reveal what may be hiding the row before scrolling to it: the
  // grouped rail shows one section at a time, and scrollIntoView on a
  // display:none row silently does nothing - which left this landing at
  // the TOP of Settings whenever the row's group was not the one on
  // screen (Gary hit it: the version-number shortcut opened Settings on
  // Getting started and never reached the update row). Essential mode
  // folds data-adv rows behind "+N advanced", so unfold that too.
  /** @type {HTMLElement|null} */
  const card=row.closest('.card.set');
  if(card){
    if(card.classList.contains('sghide')) setGoGroup(card.dataset.sg, true);
    if(row.matches('[data-adv]') && !card.classList.contains('shownadv')){
      /** @type {HTMLElement|null} */
      const more=card.querySelector('.setmore');
      if(more) more.click();
    }
  }
  const land=()=>{
    row.scrollIntoView({block:'center',behavior:'auto'});
    row.classList.add('langflash');
    setTimeout(()=>row.classList.remove('langflash'), 2200);
  };
  setTimeout(land, 0);
  setTimeout(land, 250);
  return true;
}

// Gary's shortcut: the version number in the header is the most natural
// thing to click when you wonder whether you are up to date.

export function jumpToUpdates(){ landOnRow('updRow'); }

export function restoreAfterLangChange(){
  let key=null;
  try{ key=sessionStorage.nzbfastReturnTo; }catch(_){}
  if(key!=='ui_lang') return;
  const el=document.getElementById('ui_lang');
  if(!el) return;                     // too early - a later caller retries
  if(!inSettings) showSettings();
  // Consume only now that we know we can finish the job. Deleting it up
  // front meant an early caller could burn the marker and then fail,
  // leaving the real (post-catalogue) caller with nothing to do.
  try{ delete sessionStorage.nzbfastReturnTo; }catch(_){}
  // Deliberately setTimeout inside landOnRow, NOT requestAnimationFrame:
  // rAF is throttled to nothing while the tab is backgrounded, so an
  // rAF-gated restore silently never happens. It also scrolls INSTANTLY -
  // a smooth scroll is dropped under reduced motion and while
  // backgrounded, exactly when landing in the right place matters most.
  landOnRow('ui_lang');
  setTimeout(()=>el.focus({preventScroll:true}), 260);
}

// Restart-required settings keep showing the LIVE value in their field, so a
// saved-but-not-yet-applied change would otherwise be invisible. The daemon
// reports what's staged in settings.json (c.pending); show it as a note next
// to the field so you can see current AND what it becomes after a restart.

export function renderPending(pending){
  document.querySelectorAll('.pendnote').forEach(e=>e.remove());
  for(const [k,v] of Object.entries(pending||{})){
    const inp=document.getElementById('s_'+k);
    const label=inp&&inp.closest('.row')&&inp.closest('.row').querySelector('label');
    if(!label) continue;
    const note=document.createElement('span');
    note.className='pendnote';
    note.textContent=t('set.pending','saved: {v}; applies after restart',{v});
    label.appendChild(note);
  }
}

// Schedule editor: rows ↔ the daemon's JSON schedule format.

export function shortWhen(sec){
  if(!sec) return '';
  const d=new Date(sec*1000), now=new Date();
  return d.toLocaleString(LOCALE, d.toDateString()===now.toDateString()
    ? {timeStyle:'short'}
    : {day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
}

// §G: what this feed's last poll actually did. The poller used to fold
// every failure into an empty item list, so a revoked apikey, a dead
// host and a feed with nothing new all rendered as this row, unchanged,
// forever. Three states, deliberately distinct: never polled, polled and
// failed, polled and saw N items (N may be 0, which is a rules question,
// not a broken feed).

export let remoteLoaded=false;

export function _set_remoteLoaded(__v){ return (remoteLoaded = __v); }

export function init_settings(){

document.addEventListener('change',ev=>{
  const el=/** @type {HTMLElement} */(ev.target);
  if(!el||!el.closest||!el.closest('#settingsview')) return;
  if(el.closest('#srvform')){ SRV_DIRTY=true; renderSaveBar(); return; }
  if(el.closest('#schedrows')){ stageSchedule(); return; }
  const lst=el.closest(LIST_IDS_SEL);
  if(lst){ markListDirty(lst.id); return; }
  const h=el.getAttribute&&el.getAttribute('onchange');
  if(!h||!/^\s*(setCfg|movePaceChanged|savePrefQuality|histCleanToggle|setHistAge)\(/.test(h)){
    if(typeof syncDependentRows==='function') setTimeout(syncDependentRows,0);
    return;
  }
  ev.stopImmediatePropagation();
  STAGING=true; try{ el.onchange(ev); } finally { STAGING=false; }
  if(typeof syncDependentRows==='function') syncDependentRows();
},true);

document.addEventListener('input',ev=>{
  const el=/** @type {HTMLElement} */(ev.target);
  if(!el||!el.closest||!el.closest('#settingsview')) return;
  if(el.closest('#srvform')){ SRV_DIRTY=true; renderSaveBar(); }
  else if(el.closest('#schedrows')){ stageSchedule(); }
  else {
    const lst=el.closest(LIST_IDS_SEL);
    if(lst) markListDirty(lst.id);
    if(el.id==='s_watch' && typeof syncDependentRows==='function') syncDependentRows();
  }
},true);

{ let ht=0; const sv=document.getElementById('settingsview');
  if(sv) new MutationObserver(()=>{ clearTimeout(ht); ht=setTimeout(enhanceHints,60); }).observe(sv,{childList:true,subtree:true,characterData:true}); }

window.addEventListener('beforeunload',e=>{ if(hasPendingSettings()){ e.preventDefault(); e.returnValue=''; } });

document.addEventListener('keydown',e=>{
  if(!inSettings) return;
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='s'){
    e.preventDefault();
    if(hasPendingSettings()){
      const btn=document.querySelector('#saveAllBar button:not(.ghost)');
      saveAll(btn||document.createElement('button'));
    }
    return;
  }
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k'){
    e.preventDefault();
    const q=/** @type {HTMLInputElement|null} */(document.getElementById('setQ'));
    if(q){ q.focus(); q.select(); }
    return;
  }
  if(e.key==='/' && !e.ctrlKey && !e.metaKey && !e.altKey){
    const a=document.activeElement;
    if(a && (a.matches('input,textarea,select') || /** @type {HTMLElement} */(a).isContentEditable)) return;
    e.preventDefault();
    const q=/** @type {HTMLInputElement|null} */(document.getElementById('setQ'));
    if(q){ q.focus(); q.select(); }
  }
});
}

