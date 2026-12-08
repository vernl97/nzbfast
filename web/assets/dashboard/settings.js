// Dashboard module: settings (auto-modularized from web/dashboard.html)
import { authHeaders, sessionLapsed } from '../shared/auth.js';
import { appendMarkup, mountMarkup, replaceWithMarkup } from '../shared/dom.js';
import { revealSignoutPill } from '../shared/signout.js';
import { note } from '../shared/sound.js';
import { _set_wlCats, initMovePace, loadInterests, loadWatchlist, wlCats } from './actions.js';
import { initAppearanceControls } from './appearance.js';
import { applyUnitMode, fmtBytes, fmtSize } from './charts.js';
import { MOTION_OFF, UNIT_BITS, _set_keyDeclined, _set_nzbkeyMem, _set_urlKey, actArgs, adoptKey, api, authFail, busy, durNotice, durNoticeSaved, ensureKey, esc, fetchFail, key, keyDeclined, keyEpoch, keyFinish, keyHandoff, keyNotice, keyPrompt, keyRotateEnd, keyRotateStart, keyRotating, lineHint, mustOk, num, nzbkeyMem, readJson, setHtml, signInIfAsked, t, tErr, tn, unit, urlKey } from './core.js';
import { IDX_ON, LOCALE } from './env.js';
import { idxLeftoverLine } from './indexer-logs.js';
import { _set_inSettings, _set_srvAutoConn, _set_srvList, _set_srvTuned, inSettings, paintLadderServers, snd, srvIndexOf, srvList, toast } from './ladder-sounds.js';
import { HIST_ROWS, _set_HIST_ROWS, applyChipColor, applyHistColor, setDashTab } from './layout.js';
import { renderHistory } from './queue-history.js';
import { EVICT_KIND_BOXES, SB_CAT_BOXES, checkWelcome, evictToggles, loadRemote, predbToggles, refreshCorrConfirm, refreshDbState, refreshPesto, refreshPredb, refreshPredbCorr, refreshProbe7z, refreshScoreboard, refreshSearchLog, renderPresetState, renderServers, renderSetup, saveServer } from './servers-diag.js';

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
export const setCards=()=>[...document.querySelectorAll('#setMain .card.set')]
  .filter(c=>IDX_ON||!c.classList.contains('idxon'));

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
    return `<button type="button" data-g="${g.k}" data-act="d_setGoGroup_117" data-args="${actArgs(g.k)}">`+
      `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#${g.ic}"/></svg>`+
      `<span>${esc(t(g.i,g.d))}</span></button>`;
  }).join('')+'<hr>'+
    `<button type="button" data-g="*" data-act="d_setGoGroup_118">`+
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
  if(initSetShell.done) return; initSetShell.done=true;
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
  document.getElementById('setEssential').checked=ess;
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
    if(!row.style.gridTemplateColumns && kids.length===2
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
  const q=document.getElementById('setQ');
  if(q && q.value && !keepQuery){ q.value=''; setSearch(''); return; }
  setCards().forEach(c=>c.classList.toggle('sghide', k!=='*' && c.dataset.sg!==k));
  [...document.querySelectorAll('#setRail button')]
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
      const m=r.style.display!=='none'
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
  const cb=document.getElementById('setEssential');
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
  const cb=document.getElementById('setEssential');
  if(cb){ cb.checked=!!on; cb.indeterminate=false; }
  setCards().forEach(c=>{
    c.classList.remove('shownadv');
    const old=c.querySelector('.setmore'); if(old) old.remove();
    const advs=[...c.querySelectorAll('.row[data-adv]')];
    if(!on || !advs.length) return;
    const b=document.createElement('button');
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
  const on=(document.getElementById('s_auto_rename')||{}).checked;
  document.querySelectorAll('.rename-sub input').forEach(el=>{el.disabled=!on;});
  renameExample();
}

export function renameExample(){
  const ex=document.getElementById('renameExample'); if(!ex) return;
  const ck=id=>(document.getElementById(id)||{}).checked;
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
    ctl.disabled=!enabled;
  });
}

export function syncDependentRows(){
  const heal=!!(document.getElementById('s_heal_auto')||{}).checked;
  setRowDep('s_heal_auto_interval_h', heal);
  setRowDep('s_heal_auto_max_jobs', heal);
  setRowDep('s_heal_auto_max_bytes', heal);
  const hasWatch=!!((document.getElementById('s_watch')||{}).value||'').trim();
  setRowDep('s_watch_interval_secs', hasWatch);
  setRowDep('s_watch_keep', hasWatch);
  setRowDep('s_watch_recursive', hasWatch);
  setRowDep('s_watch_move_rejected', hasWatch);
  const act=(document.getElementById('s_queue_finished_action')||{}).value||'none';
  setRowDep('s_queue_finished_script', act==='script');
  setRowDep('s_queue_finished_delay_secs', act==='sleep'||act==='shutdown');
  const snd=!!(document.getElementById('ui_sounds')||{}).checked;
  const tts=snd && !!(document.getElementById('ui_tts')||{}).checked;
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
  const g=id=>document.getElementById(id).value;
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
  const a=document.getElementById('s_hist_age'), c=document.getElementById('s_hist_count');
  if(a) a.value=0;
  if(c) c.value=0;
}

// Seconds is what the daemon stores (the unit `finished_unix` is in);
// the unit select is presentation only, so the multiply happens here.
export function setHistAge(){
  const n=document.getElementById('s_hist_age'), u=document.getElementById('s_hist_age_unit');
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

export function cfgEl(name){ return document.getElementById(CFG_EL_MAP[name]||('s_'+name)); }

export const LIST_SAVERS={
  notifyrows:(b)=>saveNotify(b),
  arrrows:(b)=>saveArr(b),
  smartrows:(b)=>saveSmart(b),
  catrows:(b)=>saveCats(b),
  catfilerows:(b)=>saveCatFiles(b),
  feedrows:(b)=>saveFeeds(b),
  idxrows:(b)=>saveIdx(b),
};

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
    const c=r.closest('.card.set'); if(c&&c.dataset.sg) dirtyGroups.add(c.dataset.sg);
  }
  if(SRV_DIRTY && srvFormOpen()) dirtyGroups.add('start');
  for(const id of DIRTY_LISTS){
    const c=document.getElementById(id)?.closest('.card.set');
    if(c&&c.dataset.sg) dirtyGroups.add(c.dataset.sg);
  }
  for(const b of rail.querySelectorAll('button[data-g]')){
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

export function schedValue(){
  const rows=[...document.querySelectorAll('#schedrows .schedrow')].map(r=>{
    const g=k=>r.querySelector(`[data-k=${k}]`).value.trim();
    const e={days:g('days')||'all', time:g('time'), action:g('action')};
    if(e.action==='speedlimit') e.value=g('value')||'0';
    else if(schedActValue(e.action)) e.value=g('value');
    return e;
  }).filter(e=>e.time);
  return rows.length?JSON.stringify(rows):'';
}

export function stageSchedule(){ stageCfg('schedule',schedValue()); }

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
          if(pe) pe.value=pq[f]||'';
        }
      }catch(_){}
      const row=cfgEl(k)?.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    if(k==='history_keep_secs'){
      const hAge=document.getElementById('s_hist_age'), hUnit=document.getElementById('s_hist_age_unit');
      const sec=Math.max(0,Number(v)||0);
      if(hAge&&hUnit){
        if(sec>0){
          const unit=sec%86400===0?86400:sec%3600===0?3600:60;
          hUnit.value=String(unit); hAge.value=Math.round(sec/unit);
        } else hAge.value=0;
      }
      const row=hAge&&hAge.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    if(k==='index_max_age_secs'){
      const el=cfgEl(k);
      if(el) el.value=Math.round((Number(v)||0)/86400);
      const row=el&&el.closest('.row');
      if(row){ row.classList.add('unsaved'); attachRowUndo(row,k); }
      continue;
    }
    const el=cfgEl(k); if(!el) continue;
    if(el.type==='checkbox') el.checked=(v==='1'||v==='true'); else el.value=v;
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
  if(el) el.value=v;
}

export function mintedClear(id){ mintedKey[id]=''; }

// The key exists from the first run, but until now nothing could show
// it: get_config masks every credential, so anyone setting up Sonarr a
// week later had to dig it out of the data folder or the URL bar. Both
// buttons need the API key itself - the daemon refuses them to the
// add-only NZB key, which is the whole reason that key exists.
export async function showApiKey(btn){
  const el=document.getElementById('s_apikey');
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
  const el=document.getElementById('s_apikey');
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
  const el=document.getElementById('s_nzbkey');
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
  const el=document.getElementById('s_nzbkey');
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
export const RULEWARN=new Set(['smart_folders','custom_categories']);


// TODO 60a: "unpack with external unrar" is on, and the daemon found no
// unrar to hand the volumes to. The daemon probes at SAVE time only (a
// settings read does not shell out, and PATH at save time is not PATH at
// unpack time), so this note appears the moment the box is ticked and
// goes when it is unticked or the tool turns up. It does NOT survive a
// reload: nothing re-probes on a settings read, and the alternative -
// gating the save on the probe - would make a container that mounts
// unrar later unsettable. Returns the message it showed, so the save's
// toast can be the same sentence rather than the daemon's English one.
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
  const put=(id,v)=>{ const el=document.getElementById(id); if(el&&document.activeElement!==el) el.value=v; };
  put('s_speedlimit', sizeStr(c.speedlimit));
  put('s_line_speed', sizeStr(c.line_speed));
  // The tuner's line-speed verdict: server-built text, shown only when
  // the measured providers fall well short of the stated line. The
  // units note can outrank it (renderTuneHint), so remember it apart.
  serverTuneHint=(c.tune_hint||'').trim();
  renderTuneHint();
  const asp=document.getElementById('s_auto_speed');
  if(document.activeElement!==asp) asp.checked=!!c.auto_speed;
  const adf=document.getElementById('s_auto_defer');
  if(document.activeElement!==adf) adf.checked=!!c.auto_defer;
  const apf=document.getElementById('s_auto_prefetch');
  if(document.activeElement!==apf) apf.checked=!!c.auto_prefetch;
  const rsg=document.getElementById('s_race_stragglers');
  if(rsg&&document.activeElement!==rsg) rsg.checked=!!c.race_stragglers;
  const adt=document.getElementById('s_adaptive_timeouts');
  if(adt&&document.activeElement!==adt) adt.checked=!!c.adaptive_timeouts;
  const orr=document.getElementById('s_oracle_route');
  if(orr&&document.activeElement!==orr) orr.checked=!!c.oracle_route;
  put('s_oracle_sample', c.oracle_sample??300);
  const phc=document.getElementById('s_post_health');
  if(phc&&document.activeElement!==phc) phc.checked=!!c.post_health;
  const phd=document.getElementById('s_post_health_defer');
  if(phd&&document.activeElement!==phd) phd.checked=!!c.post_health_defer;
  const phf=document.getElementById('s_post_health_fail');
  if(phf&&document.activeElement!==phf) phf.checked=!!c.post_health_fail;
  // §282 item 13. Same activeElement guard as every control above: a
  // poll landing while the user is mid-edit must not overwrite what
  // they are typing.
  for(const [id,key] of [['s_alt_hold_count','alt_hold_count'],
                         ['s_alt_max_copies','alt_max_copies'],
                         ['s_alt_max_extra_bytes','alt_max_extra_bytes']]){
    const el=document.getElementById(id);
    if(el&&document.activeElement!==el) el.value=c[key]!=null?c[key]:'';
  }
  for(const [id,key] of [['s_alt_auto_switch','alt_auto_switch'],
                         ['s_alt_auto_search','alt_auto_search']]){
    const el=document.getElementById(id);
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
    .forEach(([id,v])=>{const el=document.getElementById(id);if(el&&document.activeElement!==el)el.checked=!!v;});
  renameToggles();
  const acn=document.getElementById('s_auto_conn');
  if(document.activeElement!==acn) acn.checked=!!c.auto_connections;
  const tst=document.getElementById('tuneState');
  // Only hosts a ladder actually measured. `note_capped` creates an
  // entry for a provider that has never been probed, carrying
  // connections 0, and listing it here read as "Auto-tuned: host -> 0".
  if(tst){const m=c.conntune||{};const hs=Object.keys(m).filter(h=>m[h].connections>0).sort();
    tst.textContent=hs.length?t('ladder.tuned','Auto-tuned:')+' '+hs.map(h=>`${h} → ${m[h].connections}`).join(' · '):'';}
  const aup=document.getElementById('s_update_checks');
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
  const ffc=document.getElementById('s_fast_final_check');
  if(document.activeElement!==ffc) ffc.checked=c.fast_final_check===true||c.fast_final_check===1;
  const fpp=document.getElementById('s_fast_par');
  if(document.activeElement!==fpp) fpp.checked=c.fast_par===true||c.fast_par===1;
  const peu=document.getElementById('s_prefer_external_unrar');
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
  const wtg=document.getElementById('s_write_through');
  if(document.activeElement!==wtg) wtg.checked=c.write_through===true||c.write_through===1;
  // TODO 310 stage 2. Same focus guard again, and the same shape: this
  // one is the on-switch for the whole check-and-repair road, so a poll
  // landing mid-click must not put it back.
  const wmf=document.getElementById('s_write_manifest');
  if(document.activeElement!==wmf) wmf.checked=c.write_manifest===true||c.write_manifest===1;
  // TODO 310 stage 2, the scheduled sweep. Same focus guard again for
  // the switch; the three ceilings go through `put`, which already
  // carries it. The byte one reads back through sizeStr for the reason
  // min_free does: the daemon stores bytes and the field takes "20G".
  const hau=document.getElementById('s_heal_auto');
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
  const pcl=document.getElementById('s_par_cleanup');
  if(document.activeElement!==pcl) pcl.checked = c.par_cleanup!==false;
  const wkn=document.getElementById('s_watch_keep');
  if(wkn && document.activeElement!==wkn) wkn.checked = c.watch_keep_nzb===true;
  const rfd=document.getElementById('s_refeed_nzb');
  if(rfd && document.activeElement!==rfd) rfd.checked = c.refeed_nzb===true;
  // Defaults ON in the daemon, so an absent key must not read as off.
  const scf=document.getElementById('s_script_confined');
  if(scf && document.activeElement!==scf) scf.checked = c.script_confined!==false;
  const wrc=document.getElementById('s_watch_recursive');
  if(wrc && document.activeElement!==wrc) wrc.checked = c.watch_recursive===true;
  const wmr=document.getElementById('s_watch_move_rejected');
  if(wmr && document.activeElement!==wmr) wmr.checked = c.watch_move_rejected===true;
  // §129 3e. Defaults ON in the daemon, so an absent key must not read
  // as off - !==false, like par_cleanup above.
  const ssp=document.getElementById('s_slow_storage_pause');
  if(ssp && document.activeElement!==ssp) ssp.checked = c.slow_storage_pause!==false;
  // No default assumed: the daemon's default is per platform (off on
  // Linux), and get_config always reports the live value.
  const dtt=document.getElementById('s_delete_to_trash');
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
  const iEn=document.getElementById('s_index_enabled');
  if(iEn&&document.activeElement!==iEn) iEn.checked=!!c.index_enabled;
  put('s_index_groups', (c.index_groups||[]).join(', '));
  // Spotnet: its own switch, same focus guard.
  const spEn=document.getElementById('s_spot_enabled');
  if(spEn&&document.activeElement!==spEn) spEn.checked=!!c.spot_enabled;
  put('s_spot_groups', (c.spot_groups||[]).join(', '));
  put('s_spot_backfill', c.spot_backfill);
  put('s_spot_deepen', c.spot_deepen??20000);
  put('s_spot_resolve', c.spot_resolve??40);
  if(!document.querySelector('#interestRows :focus')) loadInterests();
  // Same focus guard as the other checkboxes: a poll must not yank a
  // control out from under someone mid-click.
  const isc=document.getElementById('s_group_desc_isc');
  if(isc&&document.activeElement!==isc) isc.checked=!!c.group_desc_isc;
  put('s_index_interval_secs', c.index_interval_secs); put('s_index_backfill', c.index_backfill);
  put('s_index_tip_secs', c.index_tip_secs??20);
  put('s_index_scan_par', c.index_scan_par??3);
  put('s_index_deepen', c.index_deepen??200000);
  const cov=document.getElementById('s_index_coverage');
  if(cov&&document.activeElement!==cov) cov.checked=c.index_coverage!==false;
  put('s_index_gapfill', c.index_gapfill??4);
  const p7z=document.getElementById('s_index_probe7z');
  if(p7z&&document.activeElement!==p7z) p7z.checked=c.index_probe7z!==false;
  put('s_index_probe7z_budget', c.index_probe7z_budget??150);
  const pst=document.getElementById('s_index_pesto');
  if(pst&&document.activeElement!==pst) pst.checked=c.index_pesto!==false;
  put('s_index_pesto_budget', c.index_pesto_budget??120);
  const nzi=document.getElementById('s_index_nzbimport');
  if(nzi&&document.activeElement!==nzi) nzi.checked=c.index_nzbimport!==false;
  put('s_index_nzbimport_budget', c.index_nzbimport_budget??300);
  put('s_index_max_age', Math.round((c.index_max_age_secs||0)/86400));
  const ret=document.getElementById('s_index_retention');
  if(ret&&document.activeElement!==ret) ret.checked=c.index_retention!==false;
  const pdl=document.getElementById('s_index_pause_dl');
  if(pdl&&document.activeElement!==pdl) pdl.checked=c.index_pause_on_download!==false;
  // Opt-IN pause, so === true: an absent value must read as "running".
  const enp=document.getElementById('s_enrich_paused');
  if(enp&&document.activeElement!==enp) enp.checked=c.enrich_paused===true;
  // M35 phase 2: opt-IN, so === true (an absent value must read as off).
  const wex=document.getElementById('s_watchlist_external');
  if(wex&&document.activeElement!==wex) wex.checked=c.watchlist_external===true;
  // §74: on by default, so !== false - and inert anyway without the
  // built-in indexer, which is where the arrivals come from.
  const win=document.getElementById('s_watchlist_instant');
  if(win&&document.activeElement!==win) win.checked=c.watchlist_instant!==false;
  put('s_watchlist_instant_max', c.watchlist_instant_max??6);
  // TODO 304 stage 2. Opt-IN, so === true: an absent value must read as
  // off - the daemon's own default for both of these is off, and a
  // checkbox that renders on for a feature that is not running is the
  // worst of the three states.
  const wdf=document.getElementById('s_watchlist_deferred');
  if(wdf&&document.activeElement!==wdf) wdf.checked=c.watchlist_deferred===true;
  put('s_insurance_cap_gb', c.insurance_cap_gb??0);
  put('s_index_gates', c.index_gates||'');
  // Pre feed. Opt-IN, so === true: an absent value must read as off.
  const pdb=document.getElementById('s_predb_enabled');
  if(pdb&&document.activeElement!==pdb) pdb.checked=c.predb_enabled===true;
  put('s_predb_server', c.predb_server||'');
  put('s_predb_channels', c.predb_channels||'');
  put('s_predb_nick', c.predb_nick||'');
  put('s_predb_max_rows', c.predb_max_rows??250000);
  put('s_predb_seed_days', c.predb_seed_days??180);
  for(const [el,key] of [['s_predb_corr_enabled','predb_corr_enabled'],
                         ['s_predb_corr_auto','predb_corr_auto']]){
    const n=document.getElementById(el);
    if(n&&document.activeElement!==n) n.checked=c[key]===true;
  }
  // Parity scoreboard. Opt-IN, so === true; the key is never echoed,
  // only has_scoreboard_key - the box stays blank and the placeholder
  // says whether one is stored.
  const sbe=document.getElementById('s_scoreboard_enabled');
  if(sbe&&document.activeElement!==sbe) sbe.checked=c.scoreboard_enabled===true;
  // The reference picker: the user's enabled indexer accounts by name,
  // plus the manual another-account option as value "". A stored pick
  // whose account has vanished stays listed so the box shows the truth
  // instead of silently reading as the manual option.
  const sbs=document.getElementById('s_scoreboard_source');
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
  const ccf=document.getElementById('s_corr_confirm_enabled');
  if(ccf&&document.activeElement!==ccf) ccf.checked=c.corr_confirm_enabled===true;
  const ccs=document.getElementById('s_corr_confirm_source');
  if(ccs&&document.activeElement!==ccs){
    const names=(Array.isArray(c.indexers)?c.indexers:[]).filter(i=>i.enabled).map(i=>String(i.name));
    const cur=c.corr_confirm_source||'';
    if(cur&&!names.includes(cur)) names.push(cur);
    mountMarkup(ccs, '<option value=""></option>'+names.map(nm=>`<option>${esc(nm)}</option>`).join(''));
    ccs.options[0].textContent=t('ccf.src.none','no account picked');
    ccs.value=cur;
  }
  put('s_scoreboard_url', c.scoreboard_url||'');
  const sbk=document.getElementById('s_scoreboard_key');
  if(sbk&&document.activeElement!==sbk){ sbk.value=''; sbk.placeholder=c.has_scoreboard_key?t('ph.keyset','set: paste a new key to replace'):t('ph.unset','not set'); }
  const sbc=document.getElementById('s_scoreboard_calibrate');
  if(sbc&&document.activeElement!==sbc) sbc.checked=c.scoreboard_calibrate===true;
  // Empty = every category, same convention as the eviction kinds list.
  const sbcats=(Array.isArray(c.scoreboard_cats)?c.scoreboard_cats
    :String(c.scoreboard_cats??'').split(',')).map(s=>String(s).trim()).filter(Boolean);
  SB_CAT_BOXES
    .forEach(([k,id])=>{ const el=document.getElementById(id);
      if(el&&document.activeElement!==el) el.checked=!sbcats.length||sbcats.includes(k); });
  const ok=document.getElementById('s_omdb_key');
  if(document.activeElement!==ok){ ok.value=''; ok.placeholder=c.has_omdb?t('ph.keyset','set: paste a new key to replace'):t('ph.omdbunset','not set: paste your key here'); }
  // §193 d: write-only, exactly like the two keys above - the box stays
  // blank and the placeholder is the only thing that says one is stored.
  const tk=document.getElementById('s_tmdb_key');
  if(tk&&document.activeElement!==tk){ tk.value=''; tk.placeholder=c.has_tmdb?t('ph.keyset','set: paste a new key to replace'):t('ph.unset','not set'); }
  // §193 a and b. Both ship ON, so an absent value must read as ON -
  // !==false, not ===true, or an older daemon's silence would show the
  // filter and the recording as off while they are running.
  const adl=document.getElementById('s_wall_hide_adult');
  if(adl&&document.activeElement!==adl) adl.checked=c.wall_hide_adult!==false;
  const slg=document.getElementById('s_index_search_log');
  if(slg&&document.activeElement!==slg) slg.checked=c.index_search_log!==false;
  put('s_index_db', c.index_db);
  // Index size cap. The daemon takes a SAB-style size string and hands
  // back bytes, exactly like mem_limit/min_free; tolerate either, so a
  // config that echoes "20G" straight back still shows "20G".
  put('s_index_max_bytes', typeof c.index_max_bytes==='string'?c.index_max_bytes:sizeStr(c.index_max_bytes));
  const evc=document.getElementById('s_index_evict');
  if(evc&&document.activeElement!==evc) evc.checked=!!c.index_evict;   // ships OFF
  put('s_index_evict_order', c.index_evict_order||'ladder');
  put('s_index_evict_scope', c.index_evict_scope||'all');
  put('s_index_evict_headroom', c.index_evict_headroom ?? 10);
  const ekinds=(Array.isArray(c.index_evict_kinds)?c.index_evict_kinds
    :String(c.index_evict_kinds??'').split(',')).map(s=>String(s).trim()).filter(Boolean);
  EVICT_KIND_BOXES
    .forEach(([k,id])=>{ const el=document.getElementById(id);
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
  const hr=document.getElementById('s_history_rows');
  if(hr && document.activeElement!==hr && c.history_rows) hr.value=c.history_rows;
  if(typeof c.history_rows==='number' && c.history_rows!==HIST_ROWS){ _set_HIST_ROWS(c.history_rows); renderHistory(); }
  // Issue #45 History cleanup. Every read is guarded and every value is
  // coerced: loadSettings has no try/catch, so one throw here would
  // leave every card BELOW this one unpopulated (which is how a blank
  // Settings page shipped in the 1.1.5 betas). An older daemon reports
  // neither key, and Number(undefined)||0 is the right answer for both.
  const hSecs=Math.max(0,Number(c.history_keep_secs)||0);
  const hCount=Math.max(0,Number(c.history_keep_count)||0);
  const hAge=document.getElementById('s_hist_age');
  const hUnit=document.getElementById('s_hist_age_unit');
  if(hAge&&hUnit&&document.activeElement!==hAge&&document.activeElement!==hUnit){
    // Show the largest unit the stored seconds divide into evenly, so
    // 30 days reads as "30 days" and 20 minutes as "20 minutes". A
    // stored 0 leaves the unit alone - there is no unit to infer, and
    // snapping the select back to minutes under someone who had just
    // picked days would look like the page fighting them.
    if(hSecs>0){
      const unit=hSecs%86400===0?86400:hSecs%3600===0?3600:60;
      hUnit.value=String(unit);
      hAge.value=Math.round(hSecs/unit);
    } else hAge.value=0;
  }
  const hCnt=document.getElementById('s_hist_count');
  if(hCnt&&document.activeElement!==hCnt) hCnt.value=hCount;
  const hClean=document.getElementById('s_hist_clean');
  let hStick=false;
  try{ hStick=localStorage.nzbfastHistClean==='1'; }catch(e){}
  const hOn=hSecs>0||hCount>0||hStick;
  if(hClean&&document.activeElement!==hClean) hClean.checked=hOn;
  histCleanRows(hOn);
  // Same activeElement guard as every other checkbox here: a slower
  // sibling save's loadSettings must not write the box back (or repaint
  // the page via applyHistColor/applyChipColor) under the user's click.
  const hc=document.getElementById('s_history_color_names');
  if(hc && document.activeElement!==hc){
    hc.checked=c.history_color_names!==false;
    applyHistColor(c.history_color_names!==false);
  }
  const mc=document.getElementById('s_media_chip_color');
  if(mc && document.activeElement!==mc) mc.checked=c.media_chip_color!==false;
  const sc=document.getElementById('s_shape_chip_color');
  if(sc && document.activeElement!==sc) sc.checked=c.shape_chip_color!==false;
  if(document.activeElement!==mc && document.activeElement!==sc)
    applyChipColor(c.media_chip_color!==false, c.shape_chip_color!==false);
  const ub=document.getElementById('s_unit_bits');
  if(ub && document.activeElement!==ub) ub.value=c.unit_bits?'bits':'bytes';
  if(!!c.unit_bits!==UNIT_BITS) applyUnitMode(!!c.unit_bits);
  const ak=document.getElementById('s_apikey'), nk=document.getElementById('s_nzbkey');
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
  const wu=document.getElementById('s_web_username');
  if(wu && document.activeElement!==wu) wu.value=c.web_username||'';
  const wp=document.getElementById('s_web_password');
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
  const card=row.closest('.card.set');
  if(card){
    if(card.classList.contains('sghide')) setGoGroup(card.dataset.sg, true);
    if(row.matches('[data-adv]') && !card.classList.contains('shownadv')){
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
export function parseSchedText(t){
  try{ const a=JSON.parse(t||'[]'); return Array.isArray(a)?a:[]; }catch(e){ return []; }
}

// Which schedule actions carry a value, and what to suggest in it.
// speedlimit takes a rate; the server toggles take the server's host,
// exactly as the server card shows it.
export function schedValuePh(act){
  return act==='speedlimit' ? t('sched.value.ph','e.g. 4M · 0') : 'news.example.com';
}

export function schedActValue(act){ return act==='speedlimit'||act==='server_enable'||act==='server_disable'; }

export function schedActChanged(sel){
  const v=sel.closest('.schedrow').querySelector('[data-k=value]');
  v.style.visibility=schedActValue(sel.value)?'visible':'hidden';
  v.placeholder=schedValuePh(sel.value);
}

export function schedRowHtml(e){
  const act=e.action||'pause';
  const opt=(v,l)=>`<option value="${v}"${act===v?' selected':''}>${esc(l)}</option>`;
  return `<div class="schedrow">
    <input class="txt" data-k="days" value="${escA(e.days||'all')}" placeholder="${escA(t('sched.days.ph','all · mon-fri · sat,sun'))}" title="${escA(t('sched.days.title','days'))}">
    <input class="txt" data-k="time" type="time" value="${escA(e.time||'08:00')}" title="${escA(t('sched.time.title','time (local)'))}">
    <select class="sel" data-k="action" data-ev-change="d_schedActChanged_119">
      ${opt('pause',t('sched.pause','pause'))}${opt('resume',t('sched.resume','resume'))}${opt('speedlimit',t('sched.limit','speed limit'))}${opt('server_enable',t('sched.srvon','enable a server'))}${opt('server_disable',t('sched.srvoff','disable a server'))}${opt('quota_reset',t('sched.quotareset','reset the quota'))}</select>
    <input class="txt" data-k="value" value="${e.value!=null?escA(String(e.value)):''}" placeholder="${escA(schedValuePh(act))}" data-s="visibility:${schedActValue(act)?'visible':'hidden'}" title="${escA(t('sched.value.title','value'))}">
    <button class="ghost" data-act="d_dyn_120" title="${escA(t('sched.remove.title','Delete this scheduled action'))}" aria-label="${escA(t('sched.remove.title','Delete this scheduled action'))}">×</button></div>`;
}

export function renderSched(list){ mountMarkup(document.getElementById('schedrows'), list.map(schedRowHtml).join('')); }

export function addSchedRow(){ appendMarkup(document.getElementById('schedrows'), schedRowHtml({})); }

export async function saveSchedule(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  PEND.delete('schedule'); await setCfg('schedule', schedValue());
}); }

// A unix-seconds stamp as a short local time: the clock alone for
// today, day + month otherwise. Same shape as histWhen, for the health
// lines that report when something last ran. 0 = never, which must show
// as nothing rather than as 1970.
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
export function feedHealthHtml(f){
  const test=`<button class="ghost mini" data-act="d_testFeed_121" title="${escA(t('feed.test.title','Fetch this feed now and report what came back'))}">${t('feed.test','Test')}</button>`
    +`<button class="ghost mini" data-act="d_previewFeed_122" title="${escA(t('feed.prev.title','Fetch this feed now and show, item by item, what the rules in the editor would grab or skip - without downloading anything'))}">${t('feed.prev','Preview')}</button>`;
  let s;
  if(f.last_error) s=`<span class="bad">${t('feed.h.failed','last check failed: {e}',{e:esc(f.last_error)})}</span>`;
  else if(!f.last_poll) s=`<span class="dim">${t('feed.h.never','not checked yet')}</span>`;
  else s=`<span class="dim">${t('feed.h.ok','checked {when}',{when:esc(shortWhen(f.last_poll))})} · ${tn('feed.h.items',f.items_seen||0,'{n} item in the feed','{n} items in the feed')}</span>`;
  return `<div class="fhealth">${test}<span class="fhstat">${s}</span></div>`;
}

// RSS feeds editor: rows ↔ the daemon's feeds JSON (M14k FeedConfig).
// The health fields ride along on each entry from get_config and are
// read-only: saveFeeds rebuilds the list from the inputs below, so
// nothing here is ever written back.
//
// §20c: the url in this box is MASKED - a feed url carries the
// indexer's API key, so get_config replaces the key with *** and the
// real address never reaches this page. What makes the row still
// editable is `id`, carried on the row and sent back with every save,
// test and preview: the daemon matches on it, sees the url came back
// exactly as it was handed out, and keeps the stored one. Typing a new
// url over the top replaces it as it always did. A row with no id is a
// feed the user just added, which has no stored url to keep.
export function feedRowHtml(f){
  // A saved row's url arrives with its key masked, so the box does not
  // hold the whole address and the box has to say so: the card hint
  // states the rule once, this title repeats it where the editing
  // happens. Only on a row that IS masked - a freshly added row has no
  // stored key to keep, and telling it that would be a lie.
  const masked=(f.url||'').includes('***');
  const urlTitle=masked
    ? t('feed.url.masked.title','The API key in this address is hidden as ***. Leave the address as it is and the saved key is kept; to change it, paste the whole new address in, key included.')
    : t('feed.url.title','feed URL');
  return `<div class="feedrow" data-id="${escA(f.id||'')}">
    <input class="txt" data-k="url" value="${escA(f.url||'')}" placeholder="https://indexer/rss?apikey=…" title="${escA(urlTitle)}">
    <input class="txt" data-k="interval" type="number" min="1" value="${Math.max(1,Math.round((f.interval_secs||900)/60))}" title="${escA(t('feed.interval.title','poll every N minutes'))}">
    <input class="txt" data-k="category" value="${escA(f.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}" title="${escA(t('feed.cat.title','category for grabbed items'))}">
    <button class="ghost" data-act="d_dyn_123" title="${escA(t('feed.remove.title','Stop following this feed'))}" aria-label="${escA(t('feed.remove.title','Stop following this feed'))}">×</button>
    <textarea class="txt" data-k="rules" placeholder="Require: size>200M&#10;Reject: *480p*&#10;Accept: *1080p*" title="${escA(t('feed.rules.title','one rule per line; empty = grab everything'))}">${esc((f.rules||[]).join('\n'))}</textarea>
    ${feedHealthHtml(f)}</div>`;
}

// Fetch one feed NOW and say what came back. The poller runs on the
// feed's own interval - a quarter of an hour by default - so without
// this the only way to find out whether a url works was to save it and
// wait. POST, never GET: the url carries the indexer's apikey.
export async function testFeed(btn){
  const row=btn.closest('.feedrow'), out=row.querySelector('.fhstat');
  const url=row.querySelector('[data-k=url]').value.trim();
  if(!url){ toast(t('feed.test.nourl','add the feed URL first'), true); return; }
  await busy(btn, t('busy.testing','Testing…'), async()=>{
    const j=await apiPost('feed_test',{id:row.dataset.id||'',url});
    if(!out) return;
    mountMarkup(out, j.status
      ? `<span class="ok">✓ ${tn('feed.h.items',j.items||0,'{n} item in the feed','{n} items in the feed')}</span>`
      : `<span class="bad">✗ ${esc(tErr(j.error)||t('err.failed','failed'))}</span>`);
  });
}

// §129 2d: dry-run the rules currently IN THE EDITOR against the live
// feed - unsaved edits included, so rules can be tuned before applying.
// Nothing is grabbed; "seen" mirrors the poller's own memory.
// The preview's per-item "why" is written by rules_judge in rss.rs and,
// like every other daemon string, crosses the wire in English (§5: the
// API contract is English; only the display edge translates). Two of the
// four are stock phrases; the other two quote the deciding rule VERBATIM
// - the rule is what the user typed, so only the verb around it is
// translatable. Anything unrecognised passes through unchanged.
export function tWhy(w){
  if(w==null) return w;
  if(w==='no Accept rule matched') return t('feed.why.norule','no Accept rule matched');
  if(w==='accepted (no Accept rules)') return t('feed.why.noaccept','accepted (no Accept rules)');
  if(w.startsWith('matched ')) return t('feed.why.matched','matched {r}',{r:w.slice(8)});
  if(w.startsWith('did not satisfy ')) return t('feed.why.notsat','did not satisfy {r}',{r:w.slice(16)});
  return w;
}

export async function previewFeed(btn){
  const row=btn.closest('.feedrow'), out=row.querySelector('.fhstat');
  const url=row.querySelector('[data-k=url]').value.trim();
  if(!url){ toast(t('feed.test.nourl','add the feed URL first'), true); return; }
  const rules=row.querySelector('[data-k=rules]').value.split('\n').map(s=>s.trim()).filter(Boolean);
  const category=row.querySelector('[data-k=category]').value.trim();
  await busy(btn, t('busy.testing','Testing…'), async()=>{
    const j=await apiPost('feed_preview',{id:row.dataset.id||'',url,rules,category});
    if(!out) return;
    if(!j.status){ mountMarkup(out, `<span class="bad">✗ ${esc(tErr(j.error)||t('err.failed','failed'))}</span>`); return; }
    const items=j.items||[];
    const mark={grab:'✓',skip:'✗',seen:'·'};
    const lines=items.slice(0,60).map(i=>
      `<div>${mark[i.verdict]||'?'} ${esc(i.title)} <span class="dim">${i.size?esc(fmtSize(i.size)):''} · ${esc(i.verdict==='seen'?t('feed.prev.seen','already seen, would not grab again'):tWhy(i.why))}${i.verdict==='grab'&&i.category?` → ${esc(i.category)}`:''}</span></div>`).join('');
    const n=items.filter(i=>i.verdict==='grab').length;
    mountMarkup(out, `<span class="ok">${t('feed.prev.head','{n} of {m} would be grabbed',{n,m:j.total||0})}</span>`
      +`<div data-s="max-height:220px;overflow:auto;font-size:var(--fs-sm);margin-top:4px">${lines}${items.length>60?`<div class="dim">…</div>`:''}</div>`);
  });
}

export function renderFeeds(list){ setHtml('feedrows', list.map(feedRowHtml).join('')||`<div class="dim">${t('feed.none','no feeds: add your indexer’s RSS URL below')}</div>`); }

export function addFeedRow(){
  const fr=document.getElementById('feedrows');
  if(fr.firstElementChild&&!fr.firstElementChild.classList.contains('feedrow')) fr.replaceChildren();
  fr.__h=null; appendMarkup(fr, feedRowHtml({}));
  markListDirty('feedrows');
}

// §20c: the mask edited in the middle, refused HERE rather than by the
// daemon. set_feeds rejects a url that still carries *** after its merge
// (the user changed one parameter of a masked address and left the mask
// sitting in it, which nothing can reconstruct), and that refusal is
// English on the wire like every other daemon string - §5 puts the
// translation at the display edge. tErr() cannot reach it: it keys on
// the exact sentence, so the key would BE the sentence, would need a
// hand entry in extract.js's dynamic err.* family, and rewording the
// daemon message would silently un-translate 27 locales with every gate
// green. The display edge already knows everything the check needs, so
// it makes the judgement itself and the daemon sentence is never what
// this user reads: an ordinary t() key the extractor scrapes, and the
// offending box is named by putting the cursor in it, which no toast of
// a generic sentence could do.
//
// The predicate is set_feeds' own, one step earlier. defaultValue is
// exactly the masked url get_config handed out, so a box still equal to
// it is the untouched mask the merge keeps; anything else still
// carrying the marker is the edit. This is a pre-check and NOT a
// replacement - the daemon refusal stays for every other API client,
// and it is still what answers the one case this cannot see (a row
// whose feed was deleted elsewhere between load and save, so the merge
// finds no id to keep a url from).
export function feedMaskEdited(){
  for(const r of document.querySelectorAll('#feedrows .feedrow')){
    const inp=r.querySelector('[data-k=url]'), u=inp.value.trim();
    if(u.includes('***') && u!==inp.defaultValue.trim()) return inp;
  }
  return null;
}

export async function saveFeeds(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const bad=feedMaskEdited();
  if(bad){
    toast(t('feed.url.mask.edited','This address still shows ***, which is where the saved API key goes. Paste the whole new address in, key included.'), true);
    bad.scrollIntoView({block:'center',behavior:setSmooth()}); bad.focus(); bad.select();
    return;
  }
  const rows=[...document.querySelectorAll('#feedrows .feedrow')].map(r=>{
    const g=k=>r.querySelector(`[data-k=${k}]`).value.trim();
    return { id:r.dataset.id||'', url:g('url'), interval_secs:(+g('interval')||15)*60, category:g('category'),
      rules:g('rules').split('\n').map(s=>s.trim()).filter(Boolean) };
  }).filter(f=>f.url);
  if(await setCfg('feeds', rows.length?JSON.stringify(rows):'')) clearListDirty('feedrows');
}); }

// M35 pull-search indexers editor: rows ↔ the daemon's indexers JSON.
// get_config never echoes an apikey (has_key only); a blank key field on
// save keeps the stored one, so a round-trip cannot erase it - while the
// URL stays on the same site (Q5, 30 Nov 2026: scheme, host and port).
export function idxRowHtml(x){
  // TODO 297: `kind` decides which protocol this entry speaks. Absent on
  // every entry saved before it landed, and absent means Newznab - the
  // daemon defaults it the same way, so the page and the setting agree
  // without either having to guess.
  const kind = x.kind==='nzbindex' ? 'nzbindex' : 'newznab';
  const o = x.nzbindex||{};
  // complete_only defaults ON, matching the daemon's own default: an
  // undefined here is a NEW row, not a user who turned it off.
  const compOn = o.complete_only!==false;
  const num=(v)=>(+v>0?+v:'');
  return `<div class="idxrow" data-haskey="${x.has_key?1:''}" data-kind="${kind}">
    <select class="txt" data-k="kind" data-ev-change="d_idxKindChanged_124" title="${escA(t('nnab.kind.title','which kind of search source this is. Newznab is what an indexer account speaks (NZBGeek, DrunkenSlug, Prowlarr, NZBHydra). nzbindex searches nzbindex.com directly over its own API'))}">
      <option value="newznab"${kind==='newznab'?' selected':''} data-i18n-skip>Newznab</option>
      <option value="nzbindex"${kind==='nzbindex'?' selected':''} data-i18n-skip>nzbindex</option>
    </select>
    <input class="txt" data-k="name" value="${escA(x.name||'')}" placeholder="${escA(t('nnab.name.ph','name'))}" title="${escA(t('nnab.name.title','a label for this account; renaming makes it a new entry, so re-enter the key'))}">
    <input class="txt" data-k="url" value="${escA(x.url||'')}" placeholder="${escA(kind==='nzbindex'?'https://nzbindex.com':'https://api.indexer.example')}" title="${escA(t('nnab.url.title','the indexer API URL. The site address works; a Prowlarr entry looks like http://host:9696/1/api'))}">
    <input class="txt" data-k="apikey" type="password" value="" autocomplete="new-password" placeholder="${escA(x.has_key?t('nnab.key.saved','key saved - blank keeps it'):(kind==='nzbindex'?t('nnab.key.opt','API key (optional)'):t('nnab.key.ph','API key')))}">
    <input class="txt" data-k="hits" type="number" min="0" value="${+x.hits_per_day||0}" title="${escA(t('nnab.hits.title','searches per day this entry may spend (API hits); 0 = unlimited'))}">
    <input class="txt" data-k="grabs" type="number" min="0" value="${+x.grabs_per_day||0}" title="${escA(t('nnab.grabs.title','downloads per day this entry may spend (grabs); 0 = unlimited'))}">
    <label class="mtog" data-i18n-skip title="${escA(t('nnab.enabled.title','searched only while enabled'))}"><input type="checkbox" data-k="enabled"${x.enabled===false?'':' checked'}> <span>${t('nnab.enabled','on')}</span></label>
    <button class="ghost" data-act="d_testIdx_125" data-i18n-skip title="${escA(t('nnab.test.title','Ask this indexer what it supports - proves the URL and key work'))}">${t('nnab.test','Test')}</button>
    <button class="ghost" data-act="d_dyn_126" title="${escA(t('nnab.remove.title','Remove this indexer'))}" aria-label="${escA(t('nnab.remove.title','Remove this indexer'))}">×</button>
    <div class="nzbopts">
      <span class="rawnote">${t('nnab.nzbi.raw','nzbindex lists what was actually posted, so many results are scrambled names rather than titles. Downloads still work - names get sorted out on the way in.')}</span>
      <label class="mtog" data-i18n-skip title="${escA(t('nnab.nzbi.complete.title','leave this on unless you are hunting something rare. Off, the results include posts that are missing parts and can never finish'))}"><input type="checkbox" data-k="complete"${compOn?' checked':''}> <span>${t('nnab.nzbi.complete','complete only')}</span></label>
      <input class="txt" data-k="minsize" type="number" min="0" value="${num(o.min_size_mb)}" placeholder="${escA(t('nnab.nzbi.minsize','min MB'))}" title="${escA(t('nnab.nzbi.minsize.title','smallest result to show, in MB. Blank for no limit'))}">
      <input class="txt" data-k="maxsize" type="number" min="0" value="${num(o.max_size_mb)}" placeholder="${escA(t('nnab.nzbi.maxsize','max MB'))}" title="${escA(t('nnab.nzbi.maxsize.title','largest result to show, in MB. Blank for no limit'))}">
      <input class="txt" data-k="minage" type="number" min="0" value="${num(o.min_age_days)}" placeholder="${escA(t('nnab.nzbi.minage','min days'))}" title="${escA(t('nnab.nzbi.minage.title','skip anything posted more recently than this many days ago. Blank for no limit'))}">
      <input class="txt" data-k="maxage" type="number" min="0" value="${num(o.max_age_days)}" placeholder="${escA(t('nnab.nzbi.maxage','max days'))}" title="${escA(t('nnab.nzbi.maxage.title','skip anything older than this many days - your provider keeps posts only so long. Blank for no limit'))}">
      <input class="txt grp" data-k="groups" value="${escA((o.groups||[]).join(', '))}" placeholder="${escA(t('nnab.nzbi.groups','newsgroups, comma separated (all of them if blank)'))}" title="${escA(t('nnab.nzbi.groups.title','search only these newsgroups. Leave blank to search all of them'))}">
    </div>
    <div class="dim" data-k="result"></div></div>`;
}

// The kind decides which fields make sense, so the row re-reads itself
// on every change. Only the ATTRIBUTE moves: the knobs stay in the DOM
// with whatever the user typed, so flipping to Newznab and back does not
// silently discard a filter they had set.
export function idxKindChanged(sel){
  const row=sel.closest('.idxrow'), kind=sel.value==='nzbindex'?'nzbindex':'newznab';
  row.dataset.kind=kind;
  const url=row.querySelector('[data-k=url]');
  // Only ever fills a BLANK box. Overwriting a URL the user typed would
  // lose it, and the kind is the likelier thing to have been a misclick.
  if(kind==='nzbindex'&&!url.value.trim()) url.value='https://nzbindex.com';
  url.placeholder=kind==='nzbindex'?'https://nzbindex.com':'https://api.indexer.example';
  const name=row.querySelector('[data-k=name]');
  if(kind==='nzbindex'&&!name.value.trim()) name.value='nzbindex';
}

export function renderIdx(list){ setHtml('idxrows', list.map(idxRowHtml).join('')||`<div class="dim">${t('nnab.none','no indexers: add your indexer account below to search it from the wall')}</div>`); }

export function addIdxRow(){
  const fr=document.getElementById('idxrows');
  if(fr.firstElementChild&&!fr.firstElementChild.classList.contains('idxrow')) fr.replaceChildren();
  appendMarkup(fr, idxRowHtml({}));
  markListDirty('idxrows');
}

export function idxRowData(r){
  const g=k=>r.querySelector(`[data-k=${k}]`).value.trim();
  const kind=g('kind')==='nzbindex'?'nzbindex':'newznab';
  return { name:g('name'), url:g('url'), apikey:g('apikey'), kind,
    enabled:r.querySelector('[data-k=enabled]').checked,
    hits_per_day:Math.max(0,+g('hits')||0), grabs_per_day:Math.max(0,+g('grabs')||0),
    // TODO 297: NESTED, in exactly the shape get_config hands back and
    // the daemon's `NzbIndexOpts` parses - so the editor round-trips
    // what it was given instead of translating between two spellings.
    // Sent for a Newznab row too, where the daemon ignores it: the
    // fields keep whatever the user typed while they flip the kind, and
    // dropping them here would make that a silent loss on save.
    nzbindex: {
      complete_only:r.querySelector('[data-k=complete]').checked,
      // MB and DAYS, which is what the far end takes. Blank is 0, which
      // the daemon reads as "no bound" and never sends.
      min_size_mb:Math.max(0,+g('minsize')||0), max_size_mb:Math.max(0,+g('maxsize')||0),
      min_age_days:Math.max(0,+g('minage')||0), max_age_days:Math.max(0,+g('maxage')||0),
      groups:g('groups').split(',').map(x=>x.trim()).filter(Boolean) } };
}

export async function saveIdx(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const els=[...document.querySelectorAll('#idxrows .idxrow')];
  const rows=els.map(idxRowData);
  // Q5 (30 Nov 2026): rows that HAD a saved key and were sent with the
  // box blank. The daemon keeps the key only while the URL stays on the
  // same site; it decides, and the fresh read below reports any of these
  // that came back keyless, rather than this page re-deriving the rule.
  const blanked=new Set(rows.filter((x,k)=>els[k].dataset.haskey&&!x.apikey&&x.name).map(x=>x.name));
  const sent=rows.filter(x=>x.name||x.url);
  if(!await setCfg('indexers', sent.length?JSON.stringify(sent):'')) return;
  clearListDirty('idxrows');
  if(!blanked.size) return;
  const now=(((await api('get_config')).config||{}).nzbfast||{}).indexers;
  const lost=(Array.isArray(now)?now:[]).filter(i=>blanked.has(i.name)&&!i.has_key).map(i=>i.name);
  if(lost.length) toast(t('nnab.keyNotKept','Saved, but the saved API key was not kept for {names}: the address moved to another site or the entry was renamed. Type the key again.',{names:lost.join(', ')}), true);
}); }

export async function testIdx(btn){
  const row=btn.closest('.idxrow'), out=row.querySelector('[data-k=result]');
  out.textContent='…';
  const d=idxRowData(row);
  const j=await apiPost('indexer_test',{indexer:d});
  // TODO 297: an nzbindex entry has no categories to count - that API
  // publishes none - so "0 categories" would read as a broken account
  // rather than as a working one. The Test it DOES run is a real search,
  // so what it proves is that results will parse.
  out.textContent=j.status
    ? (d.kind==='nzbindex'
        ? `✓ ${t('nnab.nzbi.ok','nzbindex answered - search works')}`
        : `✓ ${j.server||'?'} · ${tn('nnab.cats',j.categories||0,'{n} category','{n} categories')}`)
    : `✗ ${tErr(j.error)||j.error||''}`;
  out.style.color=j.status?'var(--ok)':'var(--bad)';
}

// #18: what the daemon says this rule's pattern will actually do.
// `match_verdict` / `not_verdict` ride beside each rule in get_config and
// are absent when there is nothing to say, so the common row is unchanged.
// The verdict is computed by the SAME Rust function that does the
// matching (nzbkit::categories::pat_verdict) rather than re-implemented
// in JS - a JS RegExp and Rust's regex_lite do not accept the same
// syntax, and a warning that disagreed with the engine would be worse
// than none.
export function patWarn(v, which){
  if(v==='literal') return which==='not'
    ? t('rule.warn.not.literal','This "but not" did not compile, so it is being searched for as plain text and will almost never match.')
    : t('rule.warn.literal','This did not compile as a pattern, so it is being searched for as plain text - which usually means the rule never matches anything.');
  if(v==='matches_everything') return which==='not'
    ? t('rule.warn.not.all','This "but not" matches every release, so the rule is switched off.')
    : t('rule.warn.all','This matches EVERY release. Rules run top to bottom and the first match wins, so this one claims the whole queue - including downloads Sonarr or Radarr asked to file elsewhere.');
  return '';
}

// The mark on the offending field, and one plain sentence under the row.
// Spans the whole row grid like .fhealth, so the sentence can be a
// sentence rather than a truncated cell.
export function ruleWarnRow(r){
  const out=[];
  for(const [v,which] of [[r.match_verdict,'match'],[r.not_verdict,'not']]){
    const msg=patWarn(v,which); if(msg) out.push(msg);
  }
  return out.length ? `<div class="rulewarn">⚠ ${out.map(esc).join(' ')}</div>` : '';
}

export const patCls = v => v ? ' patbad' : '';


// #19: the filing categories as a table, one row per category, instead
// of two hand-synced comma strings ("tv, movies" in one field and
// "tv=/NAS/TV, movies=/NAS/Movies" in another, with nothing pairing them
// visually). Storage is unchanged: the rows serialise straight back into
// the same two settings, exactly as saveCats does for custom_categories.
//
// No drag handle, deliberately, unlike SAB's version of this table.
// There, row order IS match precedence; here `Daemon::cats` is a
// BTreeSet rendered alphabetically, so rows would re-sort themselves the
// moment they were saved. A handle that did not survive Apply would be a
// lie about what the setting can hold, so the card says the order is
// alphabetical instead of implying it is yours to choose.
// The four the daemon floors the list with. `apply_setting`'s categories
// arm seeds every save from DEFAULT_CATS - "the built-ins are a floor,
// not a starting point: a client already configured against one must not
// stop resolving because the list was edited" - so deleting or renaming
// one here would silently come back on Apply. The row says so instead of
// letting someone discover it: name read-only, delete disabled, folder
// still editable, because WHERE a built-in lands is genuinely yours.
export const BUILTIN_CATS = ['tv', 'movies', 'music', 'books'];

export function catFileRowHtml(name, dir, meta, wt){
  const fixed = BUILTIN_CATS.includes((name||'').toLowerCase());
  const m = meta||{};
  const why = escA(t('set.disk.cats.builtin.title','always available, so it cannot be renamed or removed - its folder is still yours to set'));
  const prio = m.priority==null ? '' : String(m.priority);
  const popt=(v,l)=>`<option value="${v}"${prio===v?' selected':''}>${esc(l)}</option>`;
  // Three states, not a checkbox: "no answer" is the useful default and
  // means "follow the global switch", which a tick cannot say.
  const nzb = m.nzb_name==null ? '' : (m.nzb_name ? 'on' : 'off');
  const nopt=(v,l)=>`<option value="${v}"${nzb===v?' selected':''}>${esc(l)}</option>`;
  return `<div class="catfilerow">
    <input class="txt" data-k="name" value="${escA(name||'')}"${fixed?` readonly title="${why}"`:''} placeholder="${escA(t('set.disk.cats.name.ph','category'))}" ${fixed?'':`title="${escA(t('set.disk.cats.name.title','the name Sonarr, Radarr or your app is configured with'))}"`} data-ev-input="d_catFileCheck_127">
    <div class="pathrow"><input class="txt" data-k="dir" value="${escA(dir||m.dir||'')}" placeholder="${escA(t('set.disk.cats.dir.ph','a subfolder of the download root'))}" title="${escA(t('set.disk.cats.dir.title','where this category lands. Blank = its own subfolder of the download root; a plain name = that subfolder instead; a full path = downloads land in the root as usual and finished jobs move there'))}" data-ev-input="d_catFileCheck_127"><button class="mini" data-act="d_browseDir_128" data-i18n-title="btn.browse.title" title="Browse for a folder - including other drives" data-i18n="btn.browse">Browse…</button></div>
    <label class="wtick" title="${escA(t('set.disk.cats.wt.title','download straight into the full path on the left instead of moving there when the job finishes. Only does anything for a full path - a plain subfolder name is already on the download drive. Leave it off if that path is a network share'))}"><input type="checkbox" data-k="wt"${wt?' checked':''}><span data-i18n="set.disk.cats.wt">write there</span></label>
    <select class="sel" data-k="prio" title="${escA(t('set.disk.cats.prio.title','default priority for downloads added in this category; an add that names its own priority wins'))}">
      ${popt('',t('set.disk.cats.prio.def','priority: default'))}${popt('2',t('set.disk.cats.prio.force','force'))}${popt('1',t('set.disk.cats.prio.high','high'))}${popt('0',t('set.disk.cats.prio.normal','normal'))}${popt('-1',t('set.disk.cats.prio.low','low'))}${popt('-2',t('set.disk.cats.prio.paused','add paused'))}</select>
    <input class="txt" data-k="groups" value="${escA(m.groups||'')}" placeholder="${escA(t('set.disk.cats.groups.ph','auto-assign: groups / indexer category'))}" title="${escA(t('set.disk.cats.groups.title','pick this category for downloads added without one: comma-separated keywords or regexes matched against the NZB\'s own category tag and its newsgroups, e.g. alt.binaries.teevee. An NZB whose category tag equals this name matches with nothing here'))}">
    <input class="txt" data-k="script" value="${escA(m.script||'')}" placeholder="${escA(t('set.disk.cats.script.ph','script'))}" title="${escA(t('set.disk.cats.script.title','post-processing script for this category, instead of the global one (several, comma-separated, run in that order); blank = the global script'))}">
    <select class="sel" data-k="nzb" title="${escA(t('set.disk.cats.nzbname.title','name finished downloads in this category after their .nzb file. "default" follows the switch in Auto-rename & cleanup, so a category is how you allow or disallow it for one kind of download'))}">
      ${nopt('',t('set.disk.cats.nzbname.def','.nzb name: default'))}${nopt('on',t('set.disk.cats.nzbname.on','.nzb name: on'))}${nopt('off',t('set.disk.cats.nzbname.off','.nzb name: off'))}</select>
    <button class="ghost" data-act="d_dyn_129"${fixed?' disabled':''} title="${fixed?why:escA(t('set.disk.cats.remove.title','Delete this category'))}" aria-label="${fixed?why:escA(t('set.disk.cats.remove.title','Delete this category'))}">×</button>
    <div class="rulewarn" data-s="display:none"></div></div>`;
}

// The two rules the row surfaces rather than letting someone discover on
// save. A name is ONE path component (enqueue and refile_out_dir both
// sanitize it, and sanitize_filename maps `/` to `_`, so `movies/anime`
// silently becomes the folder `movies_anime`), and parse_cat_dests
// splits the destination list on `,` and `;`, so neither can appear in a
// path.
export function catFileCheck(el){
  const row=el.closest('.catfilerow');
  const warn=row.querySelector('.rulewarn');
  const name=(row.querySelector('[data-k=name]')||{}).value||'';
  const dir=(row.querySelector('[data-k=dir]')||{}).value||'';
  const msgs=[];
  if(/[\/\\]/.test(name))
    msgs.push(t('set.disk.cats.warn.slash','A category is one folder name, so this will be saved as "{safe}".',
      {safe:name.replace(/[\/\\]/g,'_')}));
  if(/[,;]/.test(dir))
    msgs.push(t('set.disk.cats.warn.comma','A folder cannot contain a comma or a semicolon - those separate the list.'));
  row.querySelector('[data-k=name]').classList.toggle('patbad', /[\/\\]/.test(name));
  row.querySelector('[data-k=dir]').classList.toggle('patbad', /[,;]/.test(dir));
  warn.style.display=msgs.length?'':'none';
  warn.textContent=msgs.length?'⚠ '+msgs.join(' '):'';
}

// `categories` is a comma list; `move_completed_cats` is `name=path`
// pairs. Joined here into one row per category - which is the pairing
// the two strings never showed.
export function renderCatFiles(cats, dests, meta, wtcats){
  const dir={};
  for(const item of String(dests||'').split(/[,;]/)){
    const i=item.indexOf('='); if(i<0) continue;
    const k=item.slice(0,i).trim(); if(k) dir[k]=item.slice(i+1).trim();
  }
  const names=String(cats||'').split(',').map(s=>s.trim()).filter(Boolean);
  // A destination for a category that is not in the list would vanish on
  // the next Apply, so show it rather than silently drop it.
  for(const k of Object.keys(dir)) if(!names.includes(k)) names.push(k);
  // TODO 317: a bare NAME list, so the row's tick and the setting are
  // one fact rather than two.
  const wt=new Set(String(wtcats||'').split(/[,;]/).map(x=>x.trim()).filter(Boolean));
  setHtml('catfilerows', names.length
    ? names.map(n=>catFileRowHtml(n, dir[n], (meta||{})[n], wt.has(n))).join('')
    : `<div class="dim">${t('set.disk.cats.none','no categories yet')}</div>`);
}

export function addCatFileRow(){
  const cr=document.getElementById('catfilerows');
  if(cr.firstElementChild&&!cr.firstElementChild.classList.contains('catfilerow')) cr.replaceChildren();
  cr.__h=null;
  appendMarkup(cr, catFileRowHtml('','',null,false));
  markListDirty('catfilerows');
  cr.lastElementChild.querySelector('[data-k=name]').focus();
}

// An absolute path is a MOVE destination (the mover's contract needs
// one); a plain name is the category's subfolder under the download
// root (cat_meta.dir). Windows drives and UNC shares count as absolute.
export function catDirIsAbsolute(p){ return /^([\/\\]|[A-Za-z]:[\/\\])/.test(p); }

export async function saveCatFiles(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#catfilerows .catfilerow')];
  const names=[], dests=[], meta={}, wt=[];
  for(const r of rows){
    const g=k=>((r.querySelector(`[data-k=${k}]`)||{}).value||'').trim();
    const name=g('name'); if(!name) continue;
    names.push(name);
    const m={};
    const dir=g('dir');
    if(dir && catDirIsAbsolute(dir)) dests.push(`${name}=${dir}`);
    else if(dir) m.dir=dir;
    // TODO 317. Kept even when this row names no destination: the two
    // settings are edited in either order, and dropping the tick here
    // would silently undo it for anyone who ticked the box before
    // filling the path in.
    if((r.querySelector('[data-k=wt]')||{}).checked) wt.push(name);
    const prio=g('prio'); if(prio!=='') m.priority=+prio;
    const script=g('script'); if(script) m.script=script;
    const groups=g('groups'); if(groups) m.groups=groups;
    const nzb=g('nzb'); if(nzb==='on') m.nzb_name=true; else if(nzb==='off') m.nzb_name=false;
    if(Object.keys(m).length) meta[name]=m;
  }
  // Both settings, in this order: a destination naming a category the
  // list does not carry yet would be refused.
  if(await setCfg('categories', names.join(', ')) === false) return;
  if(await setCfg('move_completed_cats', dests.join(', ')) === false) return;
  if(await setCfg('write_through_cats', wt.join(', ')) === false) return;
  if(await setCfg('cat_meta', Object.keys(meta).length?JSON.stringify(meta):'') !== false) clearListDirty('catfilerows');
}); }


// M23 Smart Folders editor: rows ↔ the daemon's smart_folders JSON.
// Sizes round-trip as SAB-style strings ("200M"); the daemon stores bytes.
export function smartRowHtml(r){
  return `<div class="smartrow">
    <input class="txt" data-k="name" value="${escA(r.name||'')}" placeholder="${escA(t('smart.name.ph','name'))}" title="${escA(t('smart.name.title','rule name (for the log)'))}">
    <input class="txt${patCls(r.match_verdict)}" data-k="match" value="${escA(r.match||'')}" placeholder="${escA(t('smart.match.ph','match: regex or keyword'))}" title="${escA(t('smart.match.title','matched against the NZB name, case-insensitive'))}">
    <input class="txt${patCls(r.not_verdict)}" data-k="not_match" value="${escA(r.not_match||'')}" placeholder="${escA(t('smart.not.ph','but not…'))}" title="${escA(t('smart.not.title','skip this rule when this matches'))}">
    <input class="txt" data-k="min" value="${r.min_size?sizeStr(r.min_size):''}" placeholder="${escA(t('smart.min.ph','min'))}" title="${escA(t('smart.min.title','minimum size, e.g. 200M'))}">
    <input class="txt" data-k="max" value="${r.max_size?sizeStr(r.max_size):''}" placeholder="${escA(t('smart.max.ph','max'))}" title="${escA(t('smart.max.title','maximum size, e.g. 20G'))}">
    <input class="txt" data-k="category" value="${escA(r.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}" title="${escA(t('smart.cat.title','category → subfolder of the download root'))}">
    <label data-s="display:flex;gap:4px;align-items:center;font-size:var(--fs-sm);cursor:pointer" title="${escA(t('smart.tv.title','file the finished job as [Show]/Season NN/ and rename the video to "Show - S01E02"'))}"><input type="checkbox" data-k="tv"${r.tv_sort?' checked':''}>TV</label>
    <button class="ghost" data-act="d_dyn_130" title="${escA(t('smart.remove.title','Delete this filing rule'))}" aria-label="${escA(t('smart.remove.title','Delete this filing rule'))}">×</button>
    ${ruleWarnRow(r)}</div>`;
}

export function renderSmart(list){ setHtml('smartrows', list.map(smartRowHtml).join('')||`<div class="dim">${t('smart.none','no rules: downloads go straight to their category folder')}</div>`); }

export function addSmartRow(){
  const sr=document.getElementById('smartrows');
  if(sr.firstElementChild&&!sr.firstElementChild.classList.contains('smartrow')) sr.replaceChildren();
  sr.__h=null; appendMarkup(sr, smartRowHtml({}));
  markListDirty('smartrows');
}

export async function saveSmart(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#smartrows .smartrow')].map(r=>{
    const g=k=>{const el=r.querySelector(`[data-k=${k}]`); return el.type==='checkbox'?el.checked:el.value.trim();};
    return { name:g('name'), match:g('match'), not_match:g('not_match'),
      min_size:g('min')||0, max_size:g('max')||0, category:g('category'), tv_sort:g('tv') };
  }).filter(r=>r.match||r.not_match||r.min_size||r.max_size);
  if(await setCfg('smart_folders', rows.length?JSON.stringify(rows):'')) clearListDirty('smartrows');
}); }

// 24D user categories editor: rows ↔ the daemon's custom_categories
// JSON. The slug (the stored kind value) is derived from the name on
// first save and then pinned in data-slug, so renaming the display name
// never re-keys already-indexed releases.
export function catBaseOpts(sel){
  const o=[['none',t('set.cats.base.none','leave as posted')],
    ['movie',t('set.cats.base.movie','movie-like')],
    ['tv',t('set.cats.base.tv','TV-like')]];
  return o.map(([v,l])=>`<option value="${v}"${sel===v?' selected':''}>${esc(l)}</option>`).join('');
}

export function catRowHtml(c){
  const slug=c.slug||catSlug(c.name||'');
  return `<div class="catrow" data-slug="${escA(c.slug||'')}">
    <input class="txt" data-k="name" value="${escA(c.name||'')}" placeholder="${escA(t('set.cats.name.ph','name, e.g. Formula 1'))}" title="${escA(t('set.cats.name.title','shown on the wall tabs and cards'))}" data-ev-input="d_catSlugEcho_131">
    <input class="txt${patCls(c.match_verdict)}" data-k="match" value="${escA(c.match||'')}" placeholder="${escA(t('smart.match.ph','match: regex or keyword'))}" title="${escA(t('set.cats.match.title','matched against the release name, case-insensitive'))}">
    <input class="txt${patCls(c.not_verdict)}" data-k="not_match" value="${escA(c.not_match||'')}" placeholder="${escA(t('smart.not.ph','but not…'))}" title="${escA(t('smart.not.title','skip this rule when this matches'))}">
    <select class="sel" data-k="base" title="${escA(t('set.cats.base.title','what happens when a download in this category finishes'))}">${catBaseOpts(c.base||'none')}</select>
    <span class="dim nowrap catslug" title="${escA(catOfferedTitle(slug))}">${esc(slug)}</span>
    <button class="ghost" data-act="d_dyn_132" title="${escA(t('set.cats.remove.title','Delete this category'))}" aria-label="${escA(t('set.cats.remove.title','Delete this category'))}">×</button>
    ${ruleWarnRow(c)}</div>`;
}

export function renderCats(list){ setHtml('catrows', list.map(catRowHtml).join('')||`<div class="dim">${t('set.cats.none','no custom categories: everything files under Movies, TV, Apps or Other')}</div>`); }

export function addCatRow(){
  const cr=document.getElementById('catrows');
  if(cr.firstElementChild&&!cr.firstElementChild.classList.contains('catrow')) cr.replaceChildren();
  appendMarkup(cr, catRowHtml({}));
  markListDirty('catrows');
}

// Mirror of the server's slugify: lowercase alnum runs joined by '-'.
export function catSlug(name){
  return (name||'').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join('-');
}

// TODO 46: the slug is also the name this category is offered to Sonarr,
// Radarr and the rest under (Daemon::client_cats), which is worth saying
// once per row - the display name beside it is NOT what they see.
export function catOfferedTitle(slug){
  return slug ? t('set.cats.offered','your apps are offered this category as "{slug}"',{slug})
              : t('set.cats.offered.none','type a name and this is the short name your apps will be offered');
}

// Live only until the row has been saved once: after that the slug is
// pinned in data-slug, because renaming the display name must never
// re-key releases already indexed under the old one.
export function catSlugEcho(el){
  const row=el.closest('.catrow'), out=row.querySelector('.catslug');
  if(!out || row.dataset.slug) return;
  const s=catSlug(el.value);
  out.textContent=s; out.title=catOfferedTitle(s);
}

export async function saveCats(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#catrows .catrow')].map(r=>{
    const g=k=>r.querySelector(`[data-k=${k}]`).value.trim();
    return { slug:r.dataset.slug||catSlug(g('name')), name:g('name'),
      match:g('match'), not_match:g('not_match'), base:g('base') };
  }).filter(c=>c.slug&&c.match);
  if(await setCfg('custom_categories', rows.length?JSON.stringify(rows):'')) clearListDirty('catrows');
  // The watchlist's kind select is built from this list, so a category
  // added here is targetable there without a reload.
  _set_wlCats(rows); loadWatchlist();
}); }

// Notification targets editor: rows ↔ the daemon's notify_targets JSON.
export const NOTIFY_KINDS=[['kodi','Kodi'],['plex','Plex'],['jellyfin','Jellyfin / Emby'],['webhook','Webhook'],
  ['discord','Discord'],['slack','Slack'],['telegram','Telegram'],['pushover','Pushover'],
  ['ntfy','ntfy'],['gotify','Gotify'],['apprise','Apprise API server'],['email','Email (SMTP)']];

// Kinds where the body field is the MESSAGE TEXT template (the preset
// wraps it in the service's own JSON); webhook keeps its raw-body
// meaning; the three media servers have no body at all.
export const NOTIFY_TEXT_KINDS=['discord','slack','telegram','pushover','ntfy','gotify','apprise','email'];

// Per-kind placeholders: the URL and token mean something different for
// each, and "http://host:port" alone leaves people guessing the port.
// Built per call, not once at load - the catalogue arrives after this
// script parses, so a module-level t() would freeze every locale to
// English.
export function notifyHints(kind){
  return {
    kodi:['http://192.168.1.40:8080', t('set.notify.tok.kodi','user:password (if set)')],
    plex:['http://192.168.1.40:32400', t('set.notify.tok.plex','X-Plex-Token')],
    jellyfin:['http://192.168.1.40:8096', t('set.notify.tok.jelly','API key')],
    webhook:['https://…', t('set.notify.tok.none','not used')],
    discord:['https://discord.com/api/webhooks/…', t('set.notify.tok.none','not used')],
    slack:['https://hooks.slack.com/services/…', t('set.notify.tok.none','not used')],
    telegram:[t('set.notify.url.tg','(empty = api.telegram.org)'), 'bot_token/chat_id'],
    pushover:[t('set.notify.url.po','(empty = api.pushover.net)'), 'app_token/user_key'],
    ntfy:['https://ntfy.sh/your-topic', t('set.notify.tok.ntfy','access token (if the topic needs one)')],
    gotify:['http://192.168.1.40:8070', t('set.notify.tok.gotify','application token')],
    apprise:['http://192.168.1.40:8000/notify/key', t('set.notify.tok.none','not used')],
    email:['smtps://smtp.example.com:465', t('set.notify.tok.email','user:password (empty for a local relay)')],
  }[kind]||['https://…', t('set.notify.tok.none','not used')];
}

// §G: how this target's last delivery went, under its row and beside
// the Test button that produced it. A failed notification was log-only,
// so a Plex token that expired three weeks ago stopped every library
// rescan and the only record was a line nobody reads. The stored error
// never contains the url - see the transport arm in notify.rs - because
// a webhook path IS its credential and this string is rendered here.
export function notifyHealthHtml(n){
  const s=n.last_send;
  if(!s) return `<div class="fhealth"><span class="fhstat dim">${t('set.notify.h.never','nothing sent to this target yet')}</span></div>`;
  const when=esc(shortWhen(s.at));
  let body;
  if(s.error){
    // A rejected credential is the one failure whose remedy is on this
    // very row, so it gets named. Everything else is reported as-is.
    const auth=/\b(401|403)\b/.test(s.error);
    body=`<span class="bad">${(s.test
      ? t('set.notify.h.testfail','last test failed {when}: {e}',{when,e:esc(s.error)})
      : t('set.notify.h.fail','last send failed {when}: {e}',{when,e:esc(s.error)}))}${
      auth?` - ${t('set.notify.h.authhint','the token was rejected; check it below')}`:''}</span>`;
  } else {
    body=`<span class="dim">${s.test
      ? t('set.notify.h.testok','test accepted {when} (HTTP {code})',{when,code:s.code})
      : t('set.notify.h.ok','last send accepted {when} (HTTP {code})',{when,code:s.code})}</span>`;
  }
  return `<div class="fhealth"><span class="fhstat">${body}</span></div>`;
}

export function notifyRowHtml(n){
  const kind=n.kind||'kodi';
  const ph=notifyHints(kind);
  return `<div class="notifyrow" data-kind="${escA(kind)}">
    <select class="sel" data-k="kind" data-ev-change="d_notifyKindChanged_133">${NOTIFY_KINDS.map(([v,l])=>`<option value="${v}"${kind===v?' selected':''}>${esc(l)}</option>`).join('')}</select>
    <input class="txt" data-k="name" value="${escA(n.name||'')}" placeholder="${escA(t('smart.name.ph','name'))}" title="${escA(t('set.notify.name.title','label for the log line'))}">
    <input class="txt" data-k="url" value="${escA(n.url||'')}" placeholder="${escA(ph[0])}">
    <input class="txt" type="password" autocomplete="new-password" data-k="token"${n.has_token?' data-stored="1"':''} value="" placeholder="${escA(n.has_token?t('set.srv.pass.keep','stored: leave blank to keep'):ph[1])}">
    <input class="txt" data-k="category" value="${escA(n.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}">
    <label title="${escA(t('set.notify.fail.title','also send when a download fails - useful for a chat webhook, noise for a library scan'))}"><input type="checkbox" data-k="on_failure"${n.on_failure?' checked':''}><span data-i18n="set.notify.fail">fails</span></label>
    <button class="ghost" data-act="d_testNotify_134" data-i18n="set.notify.test">Test</button>
    <button class="ghost" data-act="d_dyn_135" title="${escA(t('set.notify.remove.title','Stop notifying this target'))}" aria-label="${escA(t('set.notify.remove.title','Stop notifying this target'))}">×</button>
    <input class="txt nbody" data-k="body" value="${escA(n.body||'')}" placeholder="${escA(notifyBodyPh(kind))}"${kind==='webhook'||NOTIFY_TEXT_KINDS.includes(kind)?'':' hidden'}>
    <input class="txt" data-k="email_to" value="${escA(n.email_to||'')}" placeholder="to@example.com"${kind==='email'?'':' hidden'}>
    <input class="txt" data-k="email_from" value="${escA(n.email_from||'')}" placeholder="${escA(t('set.notify.emailfrom.ph','from (empty = nzbfast@localhost)'))}"${kind==='email'?'':' hidden'}>
    <input class="txt" data-k="events" value="${escA((n.events||[]).join(', '))}" placeholder="${escA(t('set.notify.events.ph','events: completed, failed, repaired, disk, quota - empty = finished downloads (plus fails, if ticked)'))}" title="${escA(t('set.notify.events.title','route this target onto specific events. Leave empty for the classic behavior: every finished download, plus failures when the box is ticked. Naming events replaces both: only what is listed fires. repaired = a finished download that needed repair; disk / quota = the matching guard pausing the queue'))}">
    <input class="txt" type="password" autocomplete="new-password" data-k="secret"${n.has_secret?' data-stored="1"':''} value="" placeholder="${escA(n.has_secret?t('set.srv.pass.keep','stored: leave blank to keep'):t('set.notify.secret.ph','signing secret: requests carry X-NzbFast-Signature (HMAC-SHA256) when set'))}" title="${escA(t('set.notify.secret.title','optional shared secret. Every request to this webhook then carries X-NzbFast-Signature: sha256=<hex HMAC-SHA256 of the body>, so the receiver can verify the sender. Blank keeps the stored secret'))}"${kind==='webhook'?'':' hidden'}>
    ${notifyHealthHtml(n)}
  </div>`;
}

// The body field's meaning depends on the kind: raw JSON for a webhook,
// plain message text for the chat/push presets and email.
export function notifyBodyPh(kind){
  return kind==='webhook'
    ? t('set.notify.body.ph','webhook body, e.g. {"content":"{name} finished"} - empty sends our own JSON. Placeholders: {name} {status} {category} {dir} {bytes} {error} {id}')
    : t('set.notify.body.ph.text','message text, e.g. {name} is {status} - empty sends a stock line. Placeholders: {name} {status} {category} {dir} {bytes} {error} {id}');
}

export function notifyKindChanged(sel){
  const row=sel.closest('.notifyrow'), kind=sel.value, ph=notifyHints(kind);
  row.dataset.kind=kind;
  row.querySelector('[data-k=url]').placeholder=ph[0];
  // Keep the "stored: leave blank to keep" hint if there IS one - the
  // token is never sent back to this page, so overwriting the hint with a
  // format example would read as "this row has no token".
  const tok=row.querySelector('[data-k=token]');
  if(!tok.dataset.stored) tok.placeholder=ph[1];
  const body=row.querySelector('[data-k=body]');
  body.hidden = !(kind==='webhook'||NOTIFY_TEXT_KINDS.includes(kind));
  body.placeholder=notifyBodyPh(kind);
  row.querySelector('[data-k=email_to]').hidden = kind!=='email';
  row.querySelector('[data-k=email_from]').hidden = kind!=='email';
  row.querySelector('[data-k=secret]').hidden = kind!=='webhook';
}

export function renderNotify(list){ setHtml('notifyrows', list.map(notifyRowHtml).join('')||`<div class="dim">${t('set.notify.none','no targets: nothing is notified when a download finishes')}</div>`); }

export function addNotifyRow(){
  const nr=document.getElementById('notifyrows');
  if(nr.firstElementChild&&!nr.firstElementChild.classList.contains('notifyrow')) nr.replaceChildren();
  nr.__h=null; appendMarkup(nr, notifyRowHtml({}));
  markListDirty('notifyrows');
}

// Read one row back as the daemon's Target shape. `enabled` is not in the
// UI: an unwanted target gets removed with ×, and a checkbox for it would
// be a second, quieter way to have the same argument with yourself.
export function notifyRowData(r){
  const g=k=>{const el=r.querySelector(`[data-k=${k}]`); return el.type==='checkbox'?el.checked:el.value.trim();};
  return { name:g('name'), kind:g('kind'), url:g('url'), token:g('token'),
    body:g('body'), category:g('category'), on_failure:g('on_failure'), enabled:true,
    events:g('events').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean),
    email_to:g('email_to'), email_from:g('email_from'), secret:g('secret') };
}

export async function testNotify(btn){ await busy(btn,t('busy.testing','Testing…'), async()=>{
  const el=btn.closest('.notifyrow'), row=notifyRowData(el);
  if(!row.url){ toast(t('set.notify.nourl','add the server URL first'), true); return; }
  // Body, not `&value=` (review sweep 2, 3 Aug MH1). The row carries the
  // target's webhook token and its custom body template, and a POST
  // whose parameters sit in the query string discloses both to every
  // access log on the way - `method:'POST'` alone moves nothing.
  const j=await apiPost('notify_test', {target: row});
  if(j.status) toast(t('set.notify.ok','Sent - the target answered {code}.',{code:j.code}));
  else toast(`${t('set.notify.fail2','Test failed')}: ${j.error||''}`, true);
  // The daemon records a Test as a delivery, so put the answer on the
  // row now rather than leaving a stale line until the next poll of
  // get_config - the whole point of the line is that it is current.
  const h=el.querySelector('.fhealth');
  if(h) replaceWithMarkup(h, notifyHealthHtml({last_send:{at:Math.floor(Date.now()/1000),
    code:j.status?(j.code||0):0, error:j.status?'':(tErr(j.error)||t('err.failed','failed')), test:true}}));
}); }

export async function saveNotify(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#notifyrows .notifyrow')].map(notifyRowData).filter(n=>n.url);
  if(await setCfg('notify_targets', rows.length?JSON.stringify(rows):'')) clearListDirty('notifyrows');
}); }

// §96.3 give-up breaker: *arr instance rows ↔ the daemon's arr_instances
// JSON. Same credential contract as notify_targets: the apikey never
// comes back to this page, only has_key, and a blank key on save means
// "keep the stored one".
export const ARR_KINDS=[['sonarr','Sonarr'],['radarr','Radarr']];

// Default ports differ per app, and "http://host:port" alone leaves
// people guessing which one.
export const arrUrlHint=kind=>kind==='radarr'?'http://192.168.1.40:7878':'http://192.168.1.40:8989';

export function arrRowHtml(a){
  const kind=a.kind||'sonarr';
  return `<div class="arrrow">
    <select class="sel" data-k="kind" data-ev-change="d_arrKindChanged_136">${ARR_KINDS.map(([v,l])=>`<option value="${v}"${kind===v?' selected':''}>${esc(l)}</option>`).join('')}</select>
    <input class="txt" data-k="name" value="${escA(a.name||'')}" placeholder="${escA(t('smart.name.ph','name'))}" title="${escA(t('set.giveup.name.title','label for the log line'))}">
    <input class="txt" data-k="url" value="${escA(a.url||'')}" placeholder="${escA(arrUrlHint(kind))}">
    <input class="txt" type="password" autocomplete="new-password" data-k="apikey" value="" placeholder="${escA(a.has_key?t('set.srv.pass.keep','stored: leave blank to keep'):t('set.giveup.key.ph','API key'))}">
    <label title="${escA(t('set.giveup.on.title','off pauses this instance without forgetting its stored key'))}"><input type="checkbox" data-k="enabled"${a.enabled===false?'':' checked'}><span data-i18n="set.giveup.on">on</span></label>
    <button class="ghost" data-act="d_dyn_137" title="${escA(t('set.giveup.remove.title','Forget this instance and its stored key'))}" aria-label="${escA(t('set.giveup.remove.title','Forget this instance and its stored key'))}">×</button>
  </div>`;
}

export function arrKindChanged(sel){
  sel.closest('.arrrow').querySelector('[data-k=url]').placeholder=arrUrlHint(sel.value);
}

export function renderArr(list){ setHtml('arrrows', list.map(arrRowHtml).join('')||`<div class="dim">${t('set.giveup.none','no instances: only watchlist items can be given up')}</div>`); }

export function addArrRow(){
  const ar=document.getElementById('arrrows');
  if(ar.firstElementChild&&!ar.firstElementChild.classList.contains('arrrow')) ar.replaceChildren();
  ar.__h=null; appendMarkup(ar, arrRowHtml({}));
  markListDirty('arrrows');
}

export async function saveArr(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#arrrows .arrrow')].map(r=>{
    const g=k=>{const el=r.querySelector(`[data-k=${k}]`); return el.type==='checkbox'?el.checked:el.value.trim();};
    return { name:g('name'), kind:g('kind'), url:g('url'), apikey:g('apikey'), enabled:g('enabled') };
  }).filter(a=>a.url);
  if(await setCfg('arr_instances', rows.length?JSON.stringify(rows):'')) clearListDirty('arrrows');
}); }

// M22 remote access: URLs + QR codes for this daemon.
export let remoteLoaded=false;

export function _set_remoteLoaded(__v){ return (remoteLoaded = __v); }

export function init_settings(){

document.addEventListener('change',ev=>{
  const el=ev.target;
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
  const el=ev.target;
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
    const q=document.getElementById('setQ');
    if(q){ q.focus(); q.select(); }
    return;
  }
  if(e.key==='/' && !e.ctrlKey && !e.metaKey && !e.altKey){
    const a=document.activeElement;
    if(a && (a.matches('input,textarea,select') || a.isContentEditable)) return;
    e.preventDefault();
    const q=document.getElementById('setQ');
    if(q){ q.focus(); q.select(); }
  }
});
}

