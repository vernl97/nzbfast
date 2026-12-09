// Dashboard module: setup.js (split from the oversized dashboard modules)
// Source modules: servers-diag.js
import { el as domEl, mountMarkup, setChildren } from '../shared/dom.js';
import { getSndOn, sndPrefs } from '../shared/sound.js';
import { LOOK_KEYS, loadLookControls, setTheme } from './appearance.js';
import { heroHist } from './charts.js';
import { actArgs, api, busy, esc, fmtRate, manualUrl, provSortSecs, t, tErr, tn } from './core.js';
import { IDX_ON, LOCALES } from './env.js';
import { cardLabel, cleanTitleEnabled, footSys, hideCard, layoutPrefs, renderLayoutTip, setDashTab, setDense } from './layout.js';
import { _set_navReady, _set_navRouting, apiPost, escA, loadSettings, navReady, noteServerConfig, renderSignoutPill, setCfg, setGoCard, setGoGroup, setView, syncDependentRows } from './settings.js';
import { adEnabled, fillVoices, notifyOn, paintSndBtn, renderSndEvents, sndSpdUI, toast } from './upload.js';

/**
 * @typedef {Object} NzbfastConfig
 * @property {boolean} [auto_connections]
 * @property {number} [connections]
 * @property {Array<unknown>} [index_groups]
 * @property {Array<unknown>} [servers]
 * @property {string} [out_dir]
 * @property {string} [watch]
 * @property {boolean} [has_apikey]
 * @property {boolean} [update_checks]
 * @property {boolean} [servers_configured]
 * @property {string} [index_interests]
 * @property {string|number} [line_speed]
 * @property {boolean} [index_enabled]
 * @property {boolean} [spot_enabled]
 * @property {boolean} [jobs_ever]
 */

// Form controls reached by id in the boot one-shot. The id names the
// control; this keeps the value/checked reads precise without pretending
// every one of them is the same element class.
/** @typedef {HTMLElement & { value: string, checked: boolean }} FormControl */
const ctl=id=>/** @type {FormControl} */ (document.getElementById(id));

/** @type {Window & { _lastCfg?: NzbfastConfig }} */
const win=window;

export function renderSetup(c){
  const g=document.getElementById('setupGrid'); if(!g||!c) return;
  const cell=(k,v)=>`<div><div data-s="color:var(--dim);font-size:var(--fs-sm)">${k}</div><div data-s="margin-top:3px;word-break:break-word">${v}</div></div>`;
  const conns=c.auto_connections
    ? t('setup.conns.auto','Auto-tuned per provider')
    : t('setup.conns.manual','Manual · up to {n}/provider',{n:c.connections||'-'});
  // Indexing is the one optional subsystem that is OFF on a new install
  // AND takes its own name off the page when it is: body.noidx hides the
  // Browse card, the wall pill and the wall, so a dashboard with it off
  // holds no word for the feature anywhere. §183 item 2 - a tester on
  // 1.1.5 found the switch only by going looking in Settings, which is
  // the state most new installs are in.
  //
  // This strip is where that belongs, and the header is not. A config
  // summary states facts, so "Off" reads here exactly like the "Update
  // notices · Off" cell beside it: one row in a list of rows, no colour,
  // nothing to act on and nothing to dismiss. Switched off is not a
  // fault, and a header pill saying so on every page load for someone
  // who chose off is furniture inside a day - the same rule the
  // provider row's drops/held chips are written to, where a healthy run
  // stays quiet.
  //
  // The value is a link and the other cells' are not, for a reason that
  // holds only here: every other fact names something the reader
  // already understands - a folder, a count, an API key. Someone who
  // does not know what indexing IS has nowhere else on this page to
  // find out, so the one row that says the word also opens the card
  // that explains it (and that card is an explanation ending in a
  // switch, not a switch on its own).
  const idxN=(c.index_groups||[]).length;
  const idxState=!IDX_ON ? t('setup.off','Off')
    : idxN ? tn('setup.idx.groups',idxN,'On · {n} newsgroup','On · {n} newsgroups')
           : t('setup.idx.nogroups','On · nothing chosen yet');
  mountMarkup(g, [
    cell(t('setup.k.conns','Connections'),conns),
    cell(t('setup.k.providers','Providers'),tn('setup.providersN',(c.servers||[]).length,'{n} server','{n} servers')),
    cell(t('setup.k.out','Downloads'),esc(c.out_dir||'-')),
    cell(t('setup.k.watch','Watch folder'),esc(c.watch||'-')),
    cell(t('setup.k.api','Remote API'),c.has_apikey?t('setup.api.on','key set'):t('setup.api.off','open on LAN')),
    cell(t('setup.k.index','Indexing'),
      `<a href="#" data-act="go-indexing-settings-link">${esc(idxState)}</a>`),
    cell(t('setup.k.updchecks','Update notices'),c.update_checks?t('setup.on','On'):t('setup.off','Off')),
  ].join(''));
}

// Fetch config once for the main-page strip (config rarely changes; a
// settings edit re-renders it via loadSettings).

export async function loadSetup(){
  const c=((await api('get_config')).config||{}).nzbfast;
  // Also the main page's only source for the auto-tune state: the
  // Providers card explains a capped connection count, and a user who
  // never opens Settings must still get that explanation.
  if(c){ noteServerConfig(c); renderSetup(c); }
}

// Server editor.
// The LIFETIME cap ledger, which is a different job from the Providers
// row's: that one answers "what is happening now" and takes a session
// window, so a cap the provider lifts next week stops haunting it. This
// one is evidence for a support ticket - "capped on 14 of the last 20
// days" is the sentence that gets a provider to look - and it belongs
// where somebody has come looking for it, not on the card everybody
// sees. Written only off capacity-classified refusals
// (conntune::note_capped).
//
// A function of (ledger, connections, today) so it can be exercised
// without a browser: `web/capchip_test.js` runs it over the ledger
// shapes below, which is how a page that throws on the commonest one of
// them stops shipping.

export async function omdbSignup(btn){
  const email=ctl('s_omdb_email').value.trim();
  if(!email||!email.includes('@')){ toast(t('toast.emailfirst','Enter your email address first.'), true); return; }
  await busy(btn,t('busy.requesting','Requesting…'), async()=>{
    const j=await apiPost('omdb_signup',{email});
    if(j.status) toast(t('toast.omdbReq','Requested! Check your inbox: activate via the link, then paste the key into the OMDb key field.'));
    else toast((tErr(j.error)||t('toast.omdbFail','signup failed'))+' - '+t('toast.omdbManual','you can request one manually at omdbapi.com/apikey.aspx'), true);
  });
}

export const ctEl=/** @type {HTMLInputElement|null} */ (document.getElementById('ui_cleantitle'));

// First-run welcome card: shown until a Usenet server is configured.
// Re-checked when the user comes back from Settings (where servers are
// added), so it disappears the moment setup is done.
// §Stage3: jump to one settings card from anywhere (the setup steps, and
// anything else that wants to point at a specific setting rather than at
// "Settings").

export function goSetting(sk){ setView('settings'); setGoCard(sk); return false; }

// Escape hatch from the first-run view. Deliberately session-only, not a
// stored preference: once a server exists the class never comes back, so
// there is nothing to remember.

export function showAllCards(){ showAllCards.used=true; document.body.classList.remove('firstrun'); }
showAllCards.used=false;


// The first-run checklist, built from the daemon's real config so a step
// that is already satisfied reads as done instead of nagging.
//
// NOT renderSetup: that name is already taken by the "Setup at a glance"
// strip further up, and two function declarations of one name means the
// later wins - so every caller of the strip's renderer was silently
// running this one, and #setupGrid rendered blank.
// Line speed from the setup checklist. The unit rides WITH the number
// into `line_speed`, so the daemon's parser does the conversion and the
// dashboard never has to know what a megabit is - one place to be right
// about it, and it is the same place the Settings box goes through.

export function saveSetupLine(){
  const v=/** @type {HTMLInputElement|null} */ (document.getElementById('setupLine'));
  const u=/** @type {HTMLInputElement} */ (document.getElementById('setupLineUnit'));
  const n=parseFloat(v&&v.value);
  if(!(n>0)){ toast(t('setup.s4.need','Enter your line speed, or choose "I don\'t know".'), true); if(v) v.focus(); return; }
  // setCfg RESOLVES false on a refused save (it never rejects), so a
  // bare .then() ran the success arm over the top of the daemon's own
  // red toast and left "Line speed saved." as the last thing on screen.
  // The checklist step would then read as done next render, describing a
  // line speed the daemon never took (review finding F-18).
  setCfg('line_speed', n+u.value).then(ok=>{
    if(!ok) return;
    // NOT `loadStatus&&loadStatus()`, which is what stood here and threw:
    // `loadStatus` is declared nowhere, and a bare read of an undeclared
    // name is a ReferenceError, so the guard that reads as "call it if it
    // exists" took this toast and the re-render down with it. That idiom is
    // only safe on a name that IS declared (`loadSettings&&loadSettings()`
    // in applyRole is), or through `typeof`. checkWelcome() re-reads the
    // config and re-renders the checklist, which is what this step wants.
    checkWelcome();
    toast(t('setup.s4.saved','Line speed saved.'));
  });
}

// "I don't know" is a real answer and has to stick, or the checklist
// nags forever about something optional. Browser-local, like the other
// "stop showing me this" preferences: it is a statement about this
// person's screen, not about the daemon.

export function lineSkipped(){ return localStorage.nzbfastLineSkip==='1'; }

export function skipSetupLine(){
  localStorage.nzbfastLineSkip='1';
  const c=win._lastCfg; if(c) renderSetupSteps(c);
}

export function renderSetupSteps(c){
  win._lastCfg=c;
  const groups=(c.index_groups||[]).length;
  /** @type {Array<Record<string,any>>} */
  const steps=[
    {done:!!c.servers_configured,
     t:t('welcome.add','Add your Usenet server'),
     h:t('setup.s1.hint',"the host, username and password are in your provider's welcome email"),
     cta:t('setup.s1.cta','Add a server'), go:'servers'},
    // `keepCta` because this step's `done` can never be false: --out
    // carries a clap default and the container always passes one, so
    // out_dir is always a path. Without the flag the step rendered
    // ticked with its button suppressed on every install, which made
    // the one moment it is shown - before the first server exists -
    // the one moment it could not be acted on. It was a label, not a
    // question (issue #21). Ticking is still right, since a real
    // folder really is set; unlike "Add a server", "Change the
    // folder" is worth offering whether or not it is done.
    {done:!!c.out_dir, keepCta:true,
     t:t('setup.s2','Choose where downloads land'),
     h:c.out_dir ? t('setup.s2.at','Finished downloads go to {p}.',{p:c.out_dir})
                 : t('setup.s2.hint','finished downloads are moved here, one folder per category'),
     cta:t('setup.s2.cta','Change the folder'), go:'disk'},
    // Asked, never assumed: the index stays empty unless this is
    // answered, and "nothing" is a legitimate answer that marks the step
    // done. The step is satisfied by EITHER an interest chosen or groups
    // picked by hand, so neither route nags the other.
    {done:groups>0||(c.index_interests||'').length>0,
     t:t('setup.s3','Choose what to index'),
     h:groups ? tn('setup.s3.on',groups,'Indexing {n} newsgroup.','Indexing {n} newsgroups.')
              : t('setup.s3.hint','optional: pick the kinds of thing you want indexed and they fill a browsable wall of posters, the way a media library does. Nothing is indexed until you choose.'),
     cta:t('setup.s3.cta','Choose'), go:'indexing'},
  // Step 3 exists only while the built-in indexer does. It is off by
  // default now, so on a fresh install this checklist is two steps -
  // server, folder - and nothing on it asks about a feature the user has
  // not switched on. Turning the indexer on brings the step back, still
  // unanswered, which is when it is a real next action.
  ];
  // Line speed, ASKED rather than assumed - and optional, because
  // nothing needs it to work. It is the yardstick the connection tuner
  // scores against and the base for percentage speed limits, so without
  // it a perfectly good result gets reported against nothing.
  //
  // The unit is the whole point of asking: an ISP sells a line in
  // megaBITS and this field stores bytes, so a user typing the number
  // from their bill was eight times out and their tuning verdict read
  // as "4% of your line". A unit next to the box removes the trap
  // rather than documenting it.
  if(!lineSkipped()){
    const known=+((c.line_speed)||0)>0;
    steps.splice(2,0,{
      done:known,
      t:t('setup.s4','Tell nzbfast your line speed'),
      h:known ? t('setup.s4.at','Scoring against {n}.',{n:fmtRate((+c.line_speed)/1e6)})
              : t('setup.s4.hint','optional, and everything works without it: it is what connection tuning scores against, and what percentage speed limits are a percentage OF. Your provider quotes it in megabits.'),
      ctl:`<span class="lsrow">`
        +`<input type="number" min="1" step="1" id="setupLine" placeholder="900" aria-label="${escA(t('setup.s4','Tell nzbfast your line speed'))}">`
        +`<select id="setupLineUnit" aria-label="${escA(t('setup.s4.unit','Line speed unit'))}"><option value="Mbps">Mbps</option><option value="Gbps">Gbps</option><option value="MB/s">MB/s</option></select>`
        +`<button class="ghost act" data-act="save-setup-line">${esc(t('setup.s4.save','Save'))}</button>`
        +`<button class="ghost act" data-act="skip-setup-line">${esc(t('setup.s4.skip',"I don't know"))}</button>`
        +`</span>`,
      cta:'', go:''});
  }
  steps.length; // keep the indexer filter reading against the ORIGINAL
  // three-step shape: splice above inserted at 2, so the indexer step is
  // now at 3.
  const idxStep=steps.findIndex(x=>x.t===t('setup.s3','Choose what to index'));
  if(idxStep>=0 && !IDX_ON) steps.splice(idxStep,1);
  mountMarkup(document.getElementById('setupSteps'), steps.map((s,i)=>
    `<li class="${s.done?'done':''}"><span class="n">${s.done?'✓':i+1}</span><span class="b">`+
    `<span class="t">${esc(s.t)}</span>`+
    `<span class="h">${esc(s.h)}</span>`+
    // `ctl` is raw markup on purpose and is written only here, never
    // from anything the daemon or a provider sent - the text fields
    // above stay escaped.
    (s.ctl||'')+
    ((s.done&&!s.keepCta)||s.ctl?'':`<button class="ghost act" data-act="goSetting" data-args="${actArgs(s.go)}">${esc(s.cta)}</button>`)+
    `</span></li>`).join(''));
}


// The first-run look chooser. The list is the optional cards themselves
// and the boxes drive the same hideCard() the ✕ buttons do - one
// preference system with two doors. Labels come straight from each
// card's (translated) h3, so a card renamed or added later shows up
// here by existing, with no second list to keep in sync.

export const LOOK_CARDS=['rescard','provcard','watchCard','browseCard'];

export function welcomeLookIds(){
  return LOOK_CARDS.filter(id=>document.getElementById(id))
    // Cards a body class already suppresses (indexer off) stay out of
    // the list: a tick that visibly does nothing reads as broken.
    .filter(id=>!(id==='browseCard'&&document.body.classList.contains('noidx')))
    .filter(id=>!(id==='watchCard'&&document.body.classList.contains('nowatch')));
}

export function renderWelcomeLook(){
  const host=document.getElementById('welcomeLookBoxes');
  if(!host) return;
  const p=layoutPrefs(), ids=welcomeLookIds();
  const box=(on,onChange,lbl)=>domEl('label',{className:'u-inline-row u-ptr'},
    domEl('input',{type:'checkbox',checked:on,on:{change:e=>onChange(e.currentTarget.checked)}}),
    ' ', lbl);
  setChildren(host,
    box(ids.every(id=>!p.hidden.includes(id)), welcomeLookAll, t('welcome.look.all','Show everything')),
    domEl('span',{style:{flexBasis:'100%'}}),
    ids.map(id=>box(!p.hidden.includes(id), v=>welcomeLookOne(id, v), cardLabel(document.getElementById(id)))));
}

export function welcomeLookOne(id,on){ hideCard(id,!on); renderWelcomeLook(); }

export function welcomeLookAll(on){ welcomeLookIds().forEach(id=>hideCard(id,!on)); renderWelcomeLook(); }


// The look presets. Classic: a plain, light, compact dashboard - queue,
// history and the headline only - for people who want a downloader that
// looks like a downloader. Dense: everything Full shows at a fraction of
// the space - compact spacing, cards packed several to a row, sparkline
// graphs - for big screens and glance-at-everything monitoring. Full is
// the shipped default spelled out: auto theme, regular spacing,
// everything shown. Each composes the same knobs (theme, density,
// hidden cards, plus the one dense layout flag), so pressing a button
// is exactly ticking those settings by hand, and every part can be
// changed back individually afterwards. Dense parks Setup and Benchmark
// via the ordinary hideCard - they are reference cards, not monitoring,
// and the Hidden bar brings either back with one click.
// What the look is, reduced to one string: every appearance key this
// page stores, plus the compact flag and the card layout. Compared
// against the fingerprint taken when a preset was applied, so ANY later
// change - theme, accent, text size, hiding a card, moving one - is
// enough to stop claiming the user is still on that preset.
//
// `uiDense` is deliberately NOT in here, unlike in LOOK_ALL. Its only
// writer is applyPreset, which moves uiCompact and the card layout in
// the same breath and re-stamps the fingerprint straight afterwards, so
// it cannot move on its own; and any string added here invalidates every
// fingerprint already in a browser, which is the "Dense (modified)"
// falsehood N10 existed to end. A future writer that moves density
// alone has to be added here, and to LOOK_ALL, at the same time.

export function presetSig(){
  const g=k=>{ try{ return localStorage.getItem(k)||'' }catch(e){ return '' } };
  return [...LOOK_KEYS.map(g), g('uiCompact'), g('layoutPrefs')].join('\u0001');
}


// The look has more writers than `setLook`: theme, accent, text size,
// the custom colour pickers, the compact checkbox, hiding a card and
// moving one all move `presetSig` without passing through it. Teaching
// each of them to refresh the indicator is how three were missed - Dense
// stayed lit and still read "Dense" after the theme had been changed
// under it - so the signature is WATCHED instead, from the poll loop,
// and the row is redrawn only when it has actually moved (review sweep 6,
// N10).

export let lastPresetSig=null;

export function watchPresetState(){
  const sig=presetSig();
  if(sig===lastPresetSig) return;
  lastPresetSig=sig;
  renderPresetState();
}


// Light the preset the user is on, and say when they have moved off it.
// Runs over BOTH button sets (Settings and the welcome card) - they are
// the same choice shown twice, and one going stale is how a user ends up
// trusting the wrong one.

export function renderPresetState(){
  let now='', modified=false;
  try{
    now=localStorage.getItem('nzbfastPreset')||'';
    modified = !!now && localStorage.getItem('nzbfastPresetSig') !== presetSig();
  }catch(e){}
  document.querySelectorAll('button[data-preset]').forEach(el=>{
    const b=/** @type {HTMLButtonElement} */ (el);
    const on = b.dataset.preset===now && !modified;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on?'true':'false');
  });
  const lbl=document.getElementById('presetNow');
  if(lbl){
    lbl.textContent = !now ? ''
      : modified ? t('set.look.preset.modified','{p} (modified)',{p:presetName(now)})
                 : presetName(now);
  }
}

export const presetName=w=> w==='classic'?t('set.look.classic','Classic')
                   : w==='dense'?t('set.look.dense','Dense')
                   : t('set.look.full','Full');

export function applyPreset(which){
  const classic = which==='classic', dense = which==='dense';
  setTheme(classic?'light':'auto');
  setDense(dense);
  // The settings control exists whether or not Settings is open; keep
  // it honest so flipping views never shows a stale value.
  const st=/** @type {HTMLSelectElement|null} */ (document.getElementById('s_theme')); if(st) st.value=classic?'light':'auto';
  LOOK_CARDS.filter(id=>document.getElementById(id))
    .forEach(id=>hideCard(id, classic));
  // The hero is deliberately NOT in LOOK_CARDS - Classic's promise is
  // "queue, history and the headline", so a wholesale hide there would
  // take the headline with it. Every preset shows it: a user who hid
  // the throughput card and then asks for a canned look gets the look
  // as designed, hero included, and can hide it again afterwards.
  hideCard('heroCard', false);
  // Remember WHICH preset, and a fingerprint of the state it produced.
  // The fingerprint is what lets the row say "(modified)" honestly: a
  // preset only SETS the controls, so the moment one is changed the user
  // is no longer on it, and a button that stayed lit would be claiming
  // otherwise.
  try{
    localStorage.setItem('nzbfastPreset', which);
    localStorage.setItem('nzbfastPresetSig', presetSig());
  }catch(e){}
  renderPresetState();
  renderWelcomeLook();
  if(typeof syncDependentRows==='function') syncDependentRows();
  toast(classic?t('preset.classic.done','Classic look applied: light, compact, queue and history only.')
       :dense?t('preset.dense.done','Dense look applied: small cards, short graphs, the whole picture on one screen.')
             :t('preset.full.done','Full dashboard restored: graphs and extra cards are back.'));
}


// ======================================================== §129 4c ========
// The second empty state, and the role presets.
//
// State A (no server yet) is the .firstrun checklist above, shipped in
// Stage 3. State B is a configured server with nothing ever downloaded:
// the checklist is answered by then, and what replaces it - "how do I
// actually start a download?" - was answered nowhere on the page, which
// was a dashboard of cards that could only read zero. See the .nojobs
// CSS block for which of them are hidden and why the rest stay.

// A route is offered only when it can be taken, so nothing here points
// at a feature the install does not have.

export function renderStartRoutes(c){
  const host=document.getElementById('startHere'); if(!host) return;
  const row=(lbl,hint,act)=>`<div class="orow"><span class="ob">`
    +`<span class="ol">${esc(lbl)}</span>`
    +`<span class="oh">${esc(hint)}</span>`
    +(act?`<span class="oa">${act}</span>`:'')+`</span></div>`;
  const out=[];
  // 1. The file picker. Deliberately the same .idlepick class the
  //    queue's own empty row uses - one delegated handler, one label
  //    for "choose a .nzb", no second way to open the picker.
  out.push(row(
    t('start.drop','Drop an .nzb file on this page'),
    t('start.drop.hint','A folder of them works, and so does a zip. An nzblnk link works too: paste it anywhere on this page.'),
    `<button type="button" class="ghost idlepick">${esc(t('start.drop.cta','Choose a file'))}</button>`));
  // 2. The watch folder. Named when set, offered when not - the same
  //    setting either way, so there is one place it is edited.
  out.push(c.watch
    ? row(t('start.watch','Save .nzb files to your watch folder'),
          t('start.watch.at','Anything that lands in {p} is queued within seconds.',{p:c.watch}),
          `<button class="ghost" data-act="go-setting-watch">${esc(t('start.watch.change','Change the folder'))}</button>`)
    : row(t('start.watch.none','Set a watch folder'),
          t('start.watch.hint','Pick a folder and every .nzb saved into it is queued automatically - which is how a browser download, a phone app or a script hands work over.'),
          `<button class="ghost" data-act="go-setting-watch">${esc(t('start.watch.set','Set one up'))}</button>`));
  // 3. The *arr route. The address, never the key: a credential in a
  //    query string is a credential in somebody's proxy log, so the key
  //    keeps its own row with its own reveal and copy controls.
  out.push(row(
    t('start.arr','Let Sonarr, Radarr or an app add downloads'),
    t('start.arr.hint','They already speak this: add nzbfast as a SABnzbd download client, at the address below, with your API key.'),
    `<code>${esc(location.origin)}</code>`
    +`<button class="ghost mini" data-act="copy-start-url">${esc(t('start.arr.copy','Copy the address'))}</button>`
    +`<button class="ghost mini" data-act="go-setting-security">${esc(t('start.arr.key','Where the API key is'))}</button>`
    +`<a class="ghost mini" data-s="text-decoration:none" target="_blank" rel="noopener" href="${escA(manualUrl('arr'))}">${esc(t('start.arr.manual','How to set it up ↗'))}</a>`));
  // 4. The wall. On, this points at it. Off, it points at the switch.
  //
  //    Off used to mean no row at all - an empty wall is a dead end -
  //    and that omission is most of why the feature is invisible to
  //    anyone who never turned it on (§183 item 2). The switch is not a
  //    dead end, and this list is the right place to offer it: its whole
  //    job is telling a new user what this thing can do, the server is
  //    already configured so the answer is actually usable, and the
  //    whole surface retires itself for good the moment a first job
  //    exists (`jobs_ever`, §129 4c). So the feature is named ONCE, at
  //    the moment it is useful, and can never become the standing nag a
  //    permanent header pill would be - with no dismissal state to
  //    store and nothing to remember not to say twice.
  //
  //    The checklist above (state A) is deliberately left alone: it runs
  //    before any server exists, and indexing with no provider to scan
  //    would be a question asked in the wrong order.
  out.push(IDX_ON
    ? row(t('start.wall','Browse what your servers carry'),
          t('start.wall.hint','The wall fills from the groups you chose to index; click a poster to download it.'),
          `<a class="ghost mini u-td-none" href="/wall">${esc(t('start.wall.cta','Open the wall'))}</a>`)
    : row(t('start.wall.off','Search and browse Usenet from here, with no indexer account'),
          t('start.wall.off.hint','Optional, and off until you turn it on: nzbfast can scan newsgroups you choose, straight from your own provider, and fill a browsable wall from what it finds. It reads posts uploaded under a real name, so it works alongside an indexer account rather than replacing one.'),
          `<button class="ghost mini" data-act="go-indexing-settings">${esc(t('start.wall.off.cta','See what it does'))}</button>`));
  mountMarkup(host, `<p class="u-m-0-0-4px"><b>${esc(t('start.title','Start your first download'))}</b><br>`
    +`<span class="dim">${esc(t('start.hint','Your server is set up. Any of these puts a download in the queue - the graphs and totals appear with it.'))}</span></p>`
    +out.join(''));
}

export async function copyStartUrl(btn){
  try{ await navigator.clipboard.writeText(location.origin); toast(t('start.arr.copied','Address copied.')); }
  catch(_){ toast(t('start.arr.copyfail','Could not reach the clipboard - select the address and copy it by hand.'), true); }
}


// ---- Role presets -------------------------------------------------------
// Who actually arrives, from the competitive audit's switcher list:
// people moving from SABnzbd, people moving from NZBGet, and people who
// never open this page because Sonarr and Radarr drive everything.
//
// NOTHING is applied by choosing a role. A role renders a review list -
// each recommendation with the setting's own label, its current value,
// the recommended value, one line of why, and a tick - and an explicit
// Apply runs only the ticked rows, through the SAME setCfg() the
// settings row itself uses. There is no second write path to keep
// honest (a setting lives in the settings table, its apply arm and the
// startup restore block, and a bulk writer that misses one leaves the
// daemon disagreeing with its own settings page), and no role is
// stored anywhere: applying one equals ticking those rows by hand, and
// every part can be changed back individually afterwards. Same contract
// as applyPreset above, which stores no "current look".

export let roleSel='', roleTicks={};

// Both value columns are read out of the settings control itself, so a
// select's options give their own translated words and there is no
// second table of labels to keep in step with the rows.

export function roleValueText(id,v){
  const el=document.getElementById(id);
  if(el && el.tagName==='SELECT'){
    const sel=/** @type {HTMLSelectElement} */ (el);
    const o=[...sel.options].find(o=>o.value===String(v));
    if(o) return o.textContent.trim();
  }
  if(el && /** @type {HTMLInputElement} */ (el).type==='checkbox') return (v===1||v===true||v==='1')
    ? t('role.on','on') : t('role.off','off');
  const s=(v===null||v===undefined)?'':String(v);
  return s===''? t('role.unset','not set') : s;
}

// The row's own label, which labelRows() has already derived and stamped
// onto the control as its accessible name - in the active locale, and
// re-derived on every locale switch. One source, no third copy.

export function roleRowLabel(id,fallback){
  const el=document.getElementById(id);
  const n=el&&el.getAttribute('aria-label');
  return (n&&n.trim())||fallback;
}

// Current value as get_config reports it, normalised to the shape the
// control writes: a checkbox row compares as 0/1, everything else as a
// string, so "already set" is never decided by 1 !== "1".

export function roleCurrent(c,r){
  const el=/** @type {HTMLInputElement} */ (document.getElementById(r.id));
  const raw=c[r.k];
  if(el && el.type==='checkbox') return (raw===1||raw===true||raw==='1')?1:0;
  return raw===null||raw===undefined?'':String(raw);
}

export function roleWant(r){
  const el=/** @type {HTMLInputElement} */ (document.getElementById(r.id));
  if(el && el.type==='checkbox') return r.v?1:0;
  return String(r.v);
}

// Only real settings, and only claims the setting's own hint already
// makes. `when` lets a row stay out of the list when it would be noise -
// telling somebody to switch off an indexer they never switched on is
// not a recommendation.

export function roleDefs(){ return [
  {id:'arr', label:t('role.arr','Sonarr, Radarr or another app drives it'),
   blurb:t('role.arr.blurb','Downloads arrive over the API and the results are handed to something else. These make that handover behave the way those apps expect, and leave each finished download for the app to name, file and clean up.'),
   recs:[
     {k:'dupe_action', id:'s_dupe_action', v:'fail',
      why:t('role.arr.dupe','Failing a duplicate straight into History is what Sonarr and Radarr expect: it lets them pick a different release themselves instead of waiting on a copy that is being held for them.')},
     {k:'out_umask', id:'s_out_umask', v:'002',
      why:t('role.arr.umask','Finished files are left group-readable, so an app running as a different user in the same group can import them. Without it a systemd install keeps everything owner-only and the import silently finds nothing.')},
     {k:'arr_giveup_threshold', id:'s_arr_giveup_threshold', v:'3',
      why:t('role.arr.giveup','After three different releases of the same episode have all failed, the item is unmonitored instead of a fourth dead copy being fetched.')},
     {k:'index_enabled', id:'s_index_enabled', v:0,
      when:c=>!!c.index_enabled,
      why:t('role.arr.index','The built-in index feeds the wall, which is a browsing surface an app-driven install never opens. Switching it off stops the scanning and the disk it uses.')},
     // GitHub #100: Spotnet scans with the index off, so switching the
     // index off alone left an app-driven install scanning free.pt.
     {k:'spot_enabled', id:'s_spot_enabled', v:0,
      when:c=>!!c.spot_enabled,
      why:t('role.arr.spots','Spotnet spots are scanned separately from the built-in index and keep running with it off. They feed the same wall, so switching them off stops that scanning too.')},
     // GitHub #102: the three below are the "leave finished downloads
     // alone" half. Each is the setting's own switch, nothing more.
     {k:'auto_rename', id:'s_auto_rename', v:0,
      why:t('role.arr.rename','Sonarr and Radarr rename what they import, and they read the release name to match a download to what they grabbed. Renaming it here first drops the source, codec and release group they look for.')},
     {k:'delete_to_trash', id:'s_delete_to_trash', v:0,
      why:t('role.arr.trash','Files removed from a finished download go to the Trash, and nobody empties the Trash on a machine an app drives. On a network share they pile up in a hidden folder on the share instead. Off, those deletes are permanent.')},
   ],
   links:[['categories',t('role.link.cats','Categories')],
          ['giveup',t('role.link.arr','Sonarr and Radarr instances')],
          ['rename',t('role.link.rename','Auto-rename')],
          ['security',t('role.link.key','Your API key')]]},
  {id:'sab', label:t('role.sab','Moving from SABnzbd'), imp:'sab',
   blurb:t('role.sab.blurb','The move itself is one button: nzbfast reads the configuration already on this machine and brings over the servers, the categories and their folders, and the passwords file. Nothing you have here is replaced - servers already present are skipped.'),
   recs:[],
   links:[['servers',t('role.link.srv','Usenet servers')],
          ['categories',t('role.link.cats','Categories')],
          ['watch',t('role.link.watch','Watch folder, post-processing script and passwords file')]]},
  {id:'nzbget', label:t('role.nzbget','Moving from NZBGet'), imp:'nzbget',
   blurb:t('role.nzbget.blurb','The same one button: nzbfast reads the nzbget.conf already on this machine and brings over the servers, the categories and their folders, and the passwords file. Post-processing scripts keep working - they are given the NZBPP_, NZBOP_ and NZBPR_ variables and the 93/94/95 exit codes they expect, and a comma-separated list of them runs in order.'),
   recs:[],
   links:[['servers',t('role.link.srv','Usenet servers')],
          ['categories',t('role.link.cats','Categories')],
          ['watch',t('role.link.watch','Watch folder, post-processing script and passwords file')]]},
  {id:'solo', label:t('role.solo','Just me, from this dashboard'),
   blurb:t('role.solo.blurb','Nothing needs changing - this is what a fresh install already does. The one thing worth switching on is the part of it that is off by default.'),
   recs:[
     {k:'index_enabled', id:'s_index_enabled', v:1,
      when:c=>!c.index_enabled,
      why:t('role.solo.index','Indexing the groups you choose fills a browsable wall of posters, the way a media library does, and it is what the watchlist matches against. Nothing is scanned until you pick what to index.')},
   ],
   links:[['watch',t('role.link.watch2','Watch folder')],
          ['indexing',t('role.link.idx','What to index')],
          ['rename',t('role.link.rename','Auto-rename')]]},
]; }

export function pickRole(id){
  roleSel = roleSel===id ? '' : id;
  roleTicks={};
  renderRoles();
}

export function roleTick(k,on){ roleTicks[k]=!!on; }

// Both hosts get the same markup from the same call, so the welcome card
// and the settings card can never show different answers. Nothing inside
// carries an id - two copies of one id is a broken document.

export function renderRoles(){
  const hosts=['roleWelcome','roleSettings'].map(id=>document.getElementById(id)).filter(Boolean);
  if(!hosts.length) return;
  const c=win._lastCfg||{};
  const defs=roleDefs();
  const head=`<p class="u-m-0-0-4px"><b>${esc(t('role.title','How do you plan to use nzbfast?'))}</b><br>`
    +`<span class="dim">${esc(t('role.hint','Each answer is a short list of recommendations with the reason for each one. Nothing changes until you press Apply, and every row is an ordinary setting you can change back on its own afterwards.'))}</span></p>`
    +`<div class="rolepick">`+defs.map(d=>
      `<button class="ghost${d.id===roleSel?' on':''}" aria-pressed="${d.id===roleSel}" data-act="pick-role" data-args="${actArgs(d.id)}">${esc(d.label)}</button>`).join('')
    +`</div>`;
  let body='';
  const d=defs.find(x=>x.id===roleSel);
  if(d){
    const rows=d.recs.filter(r=>!r.when||r.when(c));
    const open=rows.filter(r=>roleCurrent(c,r)!==roleWant(r));
    body='<div class="rolerecs">'
      +`<p class="dim" data-s="margin:8px 0 2px;font-size:var(--fs-sm)">${esc(d.blurb)}</p>`;
    // The importer is the real migration for a switcher, and it already
    // exists - this puts it in front of the person it is for instead of
    // leaving it a button inside the server list.
    if(d.imp) body+=`<div class="orow"><span class="ob"><span class="ol">${
        esc(t('role.import','Bring your settings across'))}</span><span class="oh">${
        esc(t('role.import.hint','Scans this machine for the configuration, shows you what it found, and asks before writing anything.'))
      }</span><span class="oa"><button class="ghost" data-act="import-servers">${
        esc(t('role.import.cta','Look for it now'))}</button></span></span></div>`;
    body+=open.map(r=>{
      const cur=roleValueText(r.id, c[r.k]), want=roleValueText(r.id, r.v);
      if(!(r.k in roleTicks)) roleTicks[r.k]=true;
      return `<label class="orow"><input type="checkbox" ${roleTicks[r.k]?'checked':''} `
        +`data-ev-change="role-tick" data-change-args="${actArgs(r.k)}"><span class="ob">`
        +`<span class="ol">${esc(roleRowLabel(r.id,r.k))}</span>`
        +`<span class="oh">${esc(r.why)}</span>`
        +`<span class="ov">${t('role.change','now <b>{a}</b>, recommended <b>{b}</b>',
            {a:esc(cur), b:esc(want)})}</span></span></label>`;
    }).join('');
    if(open.length) body+=`<p class="oa u-mt-12px"><button data-act="apply-role">${
      esc(t('role.apply','Apply the ticked settings'))}</button></p>`;
    else if(rows.length) body+=`<p class="roledone">${esc(t('role.allset','Every recommendation for this is already how you have it.'))}</p>`;
    if(d.links.length) body+='<div class="rolelinks"><span class="dim">'
      +esc(t('role.where','Where these live:'))+'</span>'
      +d.links.map(([sk,lbl])=>`<a href="#" data-act="go-setting-by-key" data-args="${actArgs(sk)}">${esc(lbl)}</a>`).join('')
      +'</div>';
    body+='</div>';
  }
  hosts.forEach(h=>{ mountMarkup(h, head+body); });
}

export async function applyRole(btn){
  const c=win._lastCfg||{};
  const d=roleDefs().find(x=>x.id===roleSel); if(!d) return;
  const rows=d.recs.filter(r=>(!r.when||r.when(c))
    && roleCurrent(c,r)!==roleWant(r) && roleTicks[r.k]!==false);
  if(!rows.length){ toast(t('role.none','Nothing ticked.'), true); return; }
  await busy(btn, t('role.applying','Applying…'), async()=>{
    let n=0, bad=0;
    // One at a time and in order: these go through the settings
    // allowlist exactly as the rows themselves do, and a refusal must
    // be reported rather than swallowed by a parallel batch.
    for(const r of rows){
      try{
        const j=await api('config',`&name=${encodeURIComponent(r.k)}&value=${encodeURIComponent(r.v)}`);
        if(j && j.error){ bad++; toast(tErr(j.error), true); } else n++;
      }catch(_){ bad++; }
    }
    if(bad) toast(t('role.partial','{n} applied, {b} refused by the daemon.',{n,b:bad}), true);
    else toast(tn('role.done',n,'{n} setting applied.','{n} settings applied.'));
    // IDX_ON is decided at page boot and half the UI hangs off it, which
    // is why setIndexEnabled reloads too. Anything else just re-reads.
    if(n && rows.some(r=>r.k==='index_enabled')){ setTimeout(()=>location.reload(), 900); return; }
    if(n){ loadSettings&&loadSettings(); checkWelcome(); }
  });
}

export async function checkWelcome(){
  try{
    const cfg=await api('get_config');
    // AIU-25: a failed read is not an empty config. Taken as one it hid the
    // welcome card and published `{}` as `window._lastCfg` to the role
    // presets and the setup checklist. The next load asks again.
    if(!cfg || cfg.status===false || !cfg.config) return;
    const c=cfg.config.nzbfast||{};
    // Shared with the role presets and the setup checklist, which both
    // read the live config rather than being handed a copy of it.
    win._lastCfg=c;
    // TODO 19: the sign-out pill, on the ONE call every dashboard load
    // already makes. See `renderSignoutPill`.
    renderSignoutPill(c);
    const first = c.servers_configured===false;
    // §129 4c: state B - a server exists, nothing has ever downloaded.
    // `jobs_ever` is a STICKY daemon fact (queue, history, or a nonzero
    // lifetime usage bucket), not "is the queue empty right now", so
    // clearing history cannot drop a working install back into
    // onboarding. Older daemons do not send it; undefined must read as
    // "has run" so a dashboard served by one never hides cards it
    // cannot bring back.
    const ready = !first && c.jobs_ever===false;
    document.getElementById('welcomeCard').style.display = (first||ready) ? '' : 'none';
    // The checklist and the start routes are the two halves of one card:
    // one asks the setup questions, the other answers the question that
    // replaces them. Exactly one is on screen at a time.
    document.getElementById('setupSteps').style.display = first ? '' : 'none';
    document.getElementById('startHere').style.display = ready ? '' : 'none';
    if(first) renderSetupSteps(c);
    if(ready) renderStartRoutes(c);
    if(first||ready) renderWelcomeLook();
    // Unconditional: the role presets' other host is a settings card that
    // outlives onboarding, and somebody who moves to running everything
    // from Sonarr six months in should still be able to ask what that
    // shape is. Both hosts are written by this one call.
    renderRoles();
    // Only ADD the class here. showAllCards() removes it for the session,
    // and a re-poll must not undo that while the user is looking around.
    if(!first) document.body.classList.remove('firstrun');
    else if(!showAllCards.used) document.body.classList.add('firstrun');
    // Same rule for .nojobs, and one more on top: once a job exists the
    // class is gone for good. TODO §129 4c's contract is that telemetry,
    // once it has appeared, is never taken away again - so this may only
    // ever run in the removing direction after the first time.
    if(!ready){ document.body.classList.remove('nojobs'); checkWelcome.ran=true; }
    else if(!showAllCards.used && !checkWelcome.ran) document.body.classList.add('nojobs');
    // Show where things happen, from the daemon's real config - so the
    // first thing a new user learns is "save .nzb files there, finished
    // files appear here".
    const wd=document.getElementById('welcomeDirs');
    if(c.watch){
      const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
      // <bdi> keeps the LTR path atomic inside RTL prose (no-op under LTR).
      // Step 2 already names the downloads folder, so only the watch
      // folder is left to say here.
      mountMarkup(wd, c.watch?t('welcome.watch','Any <b>.nzb</b> file saved in <b>{p}</b> is picked up and downloaded automatically.',{p:'<bdi>'+esc(c.watch)+'</bdi>'}):'');
      wd.style.display=c.watch?'':'none';
    }
  }catch(_){}
  // The layout coach is gated on the two onboarding states this function
  // owns, so it cannot render until this has answered once - including
  // when the answer is "the fetch failed", which is not a first run.
  checkWelcome.settled=true;
  renderLayoutTip();
}
checkWelcome.ran=false;
checkWelcome.settled=false;

// #settings deep link: the wall's Settings pill points here, and it also
// makes "the settings screen" a URL you can bookmark or send to someone.
// Runs before checkWelcome so the welcome banner does not fight it.
// §Stage2: also #settings/g/<group> for a section and #settings/<card> for
// one card, so a help link can land on the row it is talking about.

export function applyRoute(){
  const initial=!navReady;
  _set_navRouting(true);
  try{
    const h=location.hash;
    if(h.startsWith('#settings')){
      // Read the sub-path BEFORE setView: with no group chosen yet it selects
      // the first one, which rewrites the hash - so reading it afterwards
      // always came back empty and every card link landed on Getting started.
      const sub=h.slice('#settings'.length).replace(/^\//,'');
      setView('settings');
      if(sub.startsWith('g/')) setGoGroup(sub.slice(2), true);
      else if(sub) { if(!setGoCard(sub)) setGoGroup('start', true); }
      else setGoGroup('start', true);
    } else {
      // #usage (the manual's Usage & System link): mark the page first so the
      // right cards paint and setView keeps the address; setDashTab's data
      // work waits for the end of this script on first load (its later
      // declarations, LAYOUT_EDIT, are read there).
      const wantSys=h==='#usage';
      const dash=document.getElementById('dashview');
      dash.dataset.dashtab=wantSys?'system':'overview';
      document.body.classList.toggle('tab-system', wantSys);
      setView('dash');
      if(initial){ if(wantSys) setTimeout(()=>setDashTab('system')); }
      else setDashTab(wantSys?'system':'overview');
    }
  } finally { _set_navRouting(false); }
}

// Silky charts: data arrives once per PERIOD, but a requestAnimationFrame
// loop redraws with a fractional scroll offset so the graphs glide at the
// display's refresh rate instead of stepping. Costs <1 ms/frame of canvas
// work, no extra network. Honors prefers-reduced-motion (falls back to
// the per-tick redraws).

export function init_servers_diag(){

// Boot call, like every other one-shot loader on this page. Without it
// the strip was populated only by the non-English i18n re-render and by
// opening Settings, so an English dashboard showed the card empty until
// you happened to visit Settings. (Invisible until now: renderSetup was
// shadowed by the first-run checklist's renderer, so the strip's own
// callers were rendering the wrong thing anyway.)
loadSetup();


ctl('ui_sounds').checked=getSndOn();

ctl('ui_errpopup').checked=!!sndPrefs.popupErr;

paintSndBtn();

ctl('ui_vol').value=String(Math.round(sndPrefs.vol*100));

ctl('ui_spdmode').value=sndPrefs.speedMode;

ctl('ui_tickmb').value=sndPrefs.tickMB>0?sndPrefs.tickMB:'';

ctl('ui_tonesecs').value=sndPrefs.toneSecs;

ctl('ui_tts').checked=!!sndPrefs.tts;

ctl('ui_ttsrate').value=String(Math.round(sndPrefs.ttsRate*100));

ctl('ui_ttsvol').value=String(Math.round(sndPrefs.ttsVol*100));

ctl('ui_saylen').value=sndPrefs.sayLen||'short';

// Voice lists load asynchronously in most browsers - fill now and again
// when the browser announces them.
fillVoices();

if(typeof speechSynthesis!=='undefined') speechSynthesis.onvoiceschanged=fillVoices;

sndSpdUI();
 renderSndEvents();

ctl('ui_notify').checked=notifyOn && typeof Notification!=='undefined' && Notification.permission==='granted';

ctl('ui_prov_sort').value=String(provSortSecs());

ctl('ui_herohist').checked=heroHist();

ctl('ui_footsys').checked=footSys();

loadLookControls();

ctl('ui_addask').checked=adEnabled();
 if(ctEl) ctEl.checked=cleanTitleEnabled();

ctl('ui_droplayout').value=localStorage.nzbfastDropLayout||'lr';

ctl('ui_dropem').value=localStorage.nzbfastDropEmphasis||'eq';

ctl('ui_lang').value=LOCALES.includes(localStorage.nzbfastLocale)?localStorage.nzbfastLocale:'auto';

// Version never changes while the page is open - fetch it once, not per tick.
// Show OUR version, not the SABnzbd-compatibility string in `version`
// (that one exists so Sonarr/Radarr feature-gate correctly).
// "beta N" marks a between-releases build (local deploy or tester
// bundle); a published release comes back with beta:"" and shows bare.
api('version').then(v=>{ document.getElementById('ver').textContent='v'+(v.nzbfast||v.version)+(v.beta?' beta '+v.beta:''); }).catch(()=>{});

applyRoute();

_set_navReady(true);

// Publish the header's height so sticky things under it (the settings rail)
// know where it ends.
(function(){
  const h=document.querySelector('header'); if(!h) return;
  const set=()=>document.documentElement.style.setProperty('--hdrh', (getComputedStyle(h).position==='sticky'?h.offsetHeight:0)+'px');
  set();
  if(window.ResizeObserver) new ResizeObserver(set).observe(h); else addEventListener('resize',set);
})();

// Back/Forward and hand-typed or linked #usage / #settings/... addresses
// change only the hash; nothing used to listen, so they worked on a full
// page load alone.
window.addEventListener('hashchange', applyRoute);

checkWelcome();
}

