// Dashboard module: settings-lists.js (split from the oversized dashboard modules)
// Source modules: settings.js
import { appendMarkup, mountMarkup, replaceWithMarkup } from '../shared/dom.js';
import { fmtSize } from './charts.js';
import { api, busy, esc, setHtml, t, tErr, tn } from './core.js';
import { PEND, apiPost, clearListDirty, escA, markListDirty, setCfg, setSmooth, shortWhen, sizeStr, stageCfg } from './settings.js';
import { toast } from './upload.js';
import { _set_wlCats, loadWatchlist } from './watchlist.js';

/** @typedef {HTMLElement & { __h?: string|null }} CacheableElement */

export const LIST_SAVERS={
  notifyrows:(b)=>saveNotify(b),
  arrrows:(b)=>saveArr(b),
  smartrows:(b)=>saveSmart(b),
  catrows:(b)=>saveCats(b),
  catfilerows:(b)=>saveCatFiles(b),
  feedrows:(b)=>saveFeeds(b),
  idxrows:(b)=>saveIdx(b),
};

export function schedValue(){
  const rows=[...document.querySelectorAll('#schedrows .schedrow')].map(r=>{
    const g=k=>(/** @type {HTMLInputElement} */ (r.querySelector(`[data-k=${k}]`))).value.trim();
    const e={days:g('days')||'all', time:g('time'), action:g('action')};
    if(e.action==='speedlimit') e.value=g('value')||'0';
    else if(schedActValue(e.action)) e.value=g('value');
    return e;
  }).filter(e=>e.time);
  return rows.length?JSON.stringify(rows):'';
}

export function stageSchedule(){ stageCfg('schedule',schedValue()); }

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
    <select class="sel" data-k="action" data-ev-change="schedule-action-change">
      ${opt('pause',t('sched.pause','pause'))}${opt('resume',t('sched.resume','resume'))}${opt('speedlimit',t('sched.limit','speed limit'))}${opt('server_enable',t('sched.srvon','enable a server'))}${opt('server_disable',t('sched.srvoff','disable a server'))}${opt('quota_reset',t('sched.quotareset','reset the quota'))}</select>
    <input class="txt" data-k="value" value="${e.value!=null?escA(String(e.value)):''}" placeholder="${escA(schedValuePh(act))}" data-s="visibility:${schedActValue(act)?'visible':'hidden'}" title="${escA(t('sched.value.title','value'))}">
    <button class="ghost" data-act="remove-schedule-row" title="${escA(t('sched.remove.title','Delete this scheduled action'))}" aria-label="${escA(t('sched.remove.title','Delete this scheduled action'))}">×</button></div>`;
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

export function feedHealthHtml(f){
  const test=`<button class="ghost mini" data-act="test-feed" title="${escA(t('feed.test.title','Fetch this feed now and report what came back'))}">${t('feed.test','Test')}</button>`
    +`<button class="ghost mini" data-act="preview-feed" title="${escA(t('feed.prev.title','Fetch this feed now and show, item by item, what the rules in the editor would grab or skip - without downloading anything'))}">${t('feed.prev','Preview')}</button>`;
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
    <button class="ghost" data-act="remove-feed-row" title="${escA(t('feed.remove.title','Stop following this feed'))}" aria-label="${escA(t('feed.remove.title','Stop following this feed'))}">×</button>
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
  const fr=/** @type {CacheableElement} */ (document.getElementById('feedrows'));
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
    const inp=/** @type {HTMLInputElement} */ (r.querySelector('[data-k=url]')), u=inp.value.trim();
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
    const g=k=>(/** @type {HTMLInputElement} */ (r.querySelector(`[data-k=${k}]`))).value.trim();
    return { id:(/** @type {HTMLElement} */ (r)).dataset.id||'', url:g('url'), interval_secs:(+g('interval')||15)*60, category:g('category'),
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
    <select class="txt" data-k="kind" data-ev-change="indexer-kind-change" title="${escA(t('nnab.kind.title','which kind of search source this is. Newznab is what an indexer account speaks (NZBGeek, DrunkenSlug, Prowlarr, NZBHydra). nzbindex searches nzbindex.com directly over its own API'))}">
      <option value="newznab"${kind==='newznab'?' selected':''} data-i18n-skip>Newznab</option>
      <option value="nzbindex"${kind==='nzbindex'?' selected':''} data-i18n-skip>nzbindex</option>
    </select>
    <input class="txt" data-k="name" value="${escA(x.name||'')}" placeholder="${escA(t('nnab.name.ph','name'))}" title="${escA(t('nnab.name.title','a label for this account; renaming makes it a new entry, so re-enter the key'))}">
    <input class="txt" data-k="url" value="${escA(x.url||'')}" placeholder="${escA(kind==='nzbindex'?'https://nzbindex.com':'https://api.indexer.example')}" title="${escA(t('nnab.url.title','the indexer API URL. The site address works; a Prowlarr entry looks like http://host:9696/1/api'))}">
    <input class="txt" data-k="apikey" type="password" value="" autocomplete="new-password" placeholder="${escA(x.has_key?t('nnab.key.saved','key saved - blank keeps it'):(kind==='nzbindex'?t('nnab.key.opt','API key (optional)'):t('nnab.key.ph','API key')))}">
    <input class="txt" data-k="hits" type="number" min="0" value="${+x.hits_per_day||0}" title="${escA(t('nnab.hits.title','searches per day this entry may spend (API hits); 0 = unlimited'))}">
    <input class="txt" data-k="grabs" type="number" min="0" value="${+x.grabs_per_day||0}" title="${escA(t('nnab.grabs.title','downloads per day this entry may spend (grabs); 0 = unlimited'))}">
    <label class="mtog" data-i18n-skip title="${escA(t('nnab.enabled.title','searched only while enabled'))}"><input type="checkbox" data-k="enabled"${x.enabled===false?'':' checked'}> <span>${t('nnab.enabled','on')}</span></label>
    <button class="ghost" data-act="test-indexer" data-i18n-skip title="${escA(t('nnab.test.title','Ask this indexer what it supports - proves the URL and key work'))}">${t('nnab.test','Test')}</button>
    <button class="ghost" data-act="remove-indexer-row" title="${escA(t('nnab.remove.title','Remove this indexer'))}" aria-label="${escA(t('nnab.remove.title','Remove this indexer'))}">×</button>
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
  const blanked=new Set(rows.filter((x,k)=>(/** @type {HTMLElement} */ (els[k])).dataset.haskey&&!x.apikey&&x.name).map(x=>x.name));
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
    <input class="txt" data-k="name" value="${escA(name||'')}"${fixed?` readonly title="${why}"`:''} placeholder="${escA(t('set.disk.cats.name.ph','category'))}" ${fixed?'':`title="${escA(t('set.disk.cats.name.title','the name Sonarr, Radarr or your app is configured with'))}"`} data-ev-input="category-file-check">
    <div class="pathrow"><input class="txt" data-k="dir" value="${escA(dir||m.dir||'')}" placeholder="${escA(t('set.disk.cats.dir.ph','a subfolder of the download root'))}" title="${escA(t('set.disk.cats.dir.title','where this category lands. Blank = its own subfolder of the download root; a plain name = that subfolder instead; a full path = downloads land in the root as usual and finished jobs move there'))}" data-ev-input="category-file-check"><button class="mini" data-act="browse-category-dir" data-i18n-title="btn.browse.title" title="Browse for a folder - including other drives" data-i18n="btn.browse">Browse…</button></div>
    <label class="wtick" title="${escA(t('set.disk.cats.wt.title','download straight into the full path on the left instead of moving there when the job finishes. Only does anything for a full path - a plain subfolder name is already on the download drive. Leave it off if that path is a network share'))}"><input type="checkbox" data-k="wt"${wt?' checked':''}><span data-i18n="set.disk.cats.wt">write there</span></label>
    <select class="sel" data-k="prio" title="${escA(t('set.disk.cats.prio.title','default priority for downloads added in this category; an add that names its own priority wins'))}">
      ${popt('',t('set.disk.cats.prio.def','priority: default'))}${popt('2',t('set.disk.cats.prio.force','force'))}${popt('1',t('set.disk.cats.prio.high','high'))}${popt('0',t('set.disk.cats.prio.normal','normal'))}${popt('-1',t('set.disk.cats.prio.low','low'))}${popt('-2',t('set.disk.cats.prio.paused','add paused'))}</select>
    <input class="txt" data-k="groups" value="${escA(m.groups||'')}" placeholder="${escA(t('set.disk.cats.groups.ph','auto-assign: groups / indexer category'))}" title="${escA(t('set.disk.cats.groups.title','pick this category for downloads added without one: comma-separated keywords or regexes matched against the NZB\'s own category tag and its newsgroups, e.g. alt.binaries.teevee. An NZB whose category tag equals this name matches with nothing here'))}">
    <input class="txt" data-k="script" value="${escA(m.script||'')}" placeholder="${escA(t('set.disk.cats.script.ph','script'))}" title="${escA(t('set.disk.cats.script.title','post-processing script for this category, instead of the global one (several, comma-separated, run in that order); blank = the global script'))}">
    <select class="sel" data-k="nzb" title="${escA(t('set.disk.cats.nzbname.title','name finished downloads in this category after their .nzb file. "default" follows the switch in Auto-rename & cleanup, so a category is how you allow or disallow it for one kind of download'))}">
      ${nopt('',t('set.disk.cats.nzbname.def','.nzb name: default'))}${nopt('on',t('set.disk.cats.nzbname.on','.nzb name: on'))}${nopt('off',t('set.disk.cats.nzbname.off','.nzb name: off'))}</select>
    <button class="ghost" data-act="remove-category-file-row"${fixed?' disabled':''} title="${fixed?why:escA(t('set.disk.cats.remove.title','Delete this category'))}" aria-label="${fixed?why:escA(t('set.disk.cats.remove.title','Delete this category'))}">×</button>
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
  const cr=/** @type {CacheableElement} */ (document.getElementById('catfilerows'));
  if(cr.firstElementChild&&!cr.firstElementChild.classList.contains('catfilerow')) cr.replaceChildren();
  cr.__h=null;
  appendMarkup(cr, catFileRowHtml('','',null,false));
  markListDirty('catfilerows');
  (/** @type {HTMLInputElement} */ (cr.lastElementChild.querySelector('[data-k=name]'))).focus();
}

// An absolute path is a MOVE destination (the mover's contract needs
// one); a plain name is the category's subfolder under the download
// root (cat_meta.dir). Windows drives and UNC shares count as absolute.

export function catDirIsAbsolute(p){ return /^([\/\\]|[A-Za-z]:[\/\\])/.test(p); }

export async function saveCatFiles(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#catfilerows .catfilerow')];
  const names=[], dests=[], meta={}, wt=[];
  for(const r of rows){
    const g=k=>{ const el=r.querySelector(`[data-k=${k}]`); return el?(/** @type {HTMLInputElement} */ (el).value||'').trim():''; };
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
    const wtEl=r.querySelector('[data-k=wt]');
    if(wtEl && /** @type {HTMLInputElement} */ (wtEl).checked) wt.push(name);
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
    <button class="ghost" data-act="remove-smart-row" title="${escA(t('smart.remove.title','Delete this filing rule'))}" aria-label="${escA(t('smart.remove.title','Delete this filing rule'))}">×</button>
    ${ruleWarnRow(r)}</div>`;
}

export function renderSmart(list){ setHtml('smartrows', list.map(smartRowHtml).join('')||`<div class="dim">${t('smart.none','no rules: downloads go straight to their category folder')}</div>`); }

export function addSmartRow(){
  const sr=/** @type {CacheableElement} */ (document.getElementById('smartrows'));
  if(sr.firstElementChild&&!sr.firstElementChild.classList.contains('smartrow')) sr.replaceChildren();
  sr.__h=null; appendMarkup(sr, smartRowHtml({}));
  markListDirty('smartrows');
}

export async function saveSmart(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#smartrows .smartrow')].map(r=>{
    const g=k=>{const el=/** @type {HTMLInputElement} */ (r.querySelector(`[data-k=${k}]`)); return el.type==='checkbox'?el.checked:el.value.trim();};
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
    <input class="txt" data-k="name" value="${escA(c.name||'')}" placeholder="${escA(t('set.cats.name.ph','name, e.g. Formula 1'))}" title="${escA(t('set.cats.name.title','shown on the wall tabs and cards'))}" data-ev-input="category-slug-echo">
    <input class="txt${patCls(c.match_verdict)}" data-k="match" value="${escA(c.match||'')}" placeholder="${escA(t('smart.match.ph','match: regex or keyword'))}" title="${escA(t('set.cats.match.title','matched against the release name, case-insensitive'))}">
    <input class="txt${patCls(c.not_verdict)}" data-k="not_match" value="${escA(c.not_match||'')}" placeholder="${escA(t('smart.not.ph','but not…'))}" title="${escA(t('smart.not.title','skip this rule when this matches'))}">
    <select class="sel" data-k="base" title="${escA(t('set.cats.base.title','what happens when a download in this category finishes'))}">${catBaseOpts(c.base||'none')}</select>
    <span class="dim nowrap catslug" title="${escA(catOfferedTitle(slug))}">${esc(slug)}</span>
    <button class="ghost" data-act="remove-category-row" title="${escA(t('set.cats.remove.title','Delete this category'))}" aria-label="${escA(t('set.cats.remove.title','Delete this category'))}">×</button>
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
    const g=k=>(/** @type {HTMLInputElement} */ (r.querySelector(`[data-k=${k}]`))).value.trim();
    return { slug:(/** @type {HTMLElement} */ (r)).dataset.slug||catSlug(g('name')), name:g('name'),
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
    <select class="sel" data-k="kind" data-ev-change="notify-kind-change">${NOTIFY_KINDS.map(([v,l])=>`<option value="${v}"${kind===v?' selected':''}>${esc(l)}</option>`).join('')}</select>
    <input class="txt" data-k="name" value="${escA(n.name||'')}" placeholder="${escA(t('smart.name.ph','name'))}" title="${escA(t('set.notify.name.title','label for the log line'))}">
    <input class="txt" data-k="url" value="${escA(n.url||'')}" placeholder="${escA(ph[0])}">
    <input class="txt" type="password" autocomplete="new-password" data-k="token"${n.has_token?' data-stored="1"':''} value="" placeholder="${escA(n.has_token?t('set.srv.pass.keep','stored: leave blank to keep'):ph[1])}">
    <input class="txt" data-k="category" value="${escA(n.category||'')}" placeholder="${escA(t('watch.cat.ph','category'))}">
    <label title="${escA(t('set.notify.fail.title','also send when a download fails - useful for a chat webhook, noise for a library scan'))}"><input type="checkbox" data-k="on_failure"${n.on_failure?' checked':''}><span data-i18n="set.notify.fail">fails</span></label>
    <button class="ghost" data-act="test-notify" data-i18n="set.notify.test">Test</button>
    <button class="ghost" data-act="remove-notify-row" title="${escA(t('set.notify.remove.title','Stop notifying this target'))}" aria-label="${escA(t('set.notify.remove.title','Stop notifying this target'))}">×</button>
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
  const nr=/** @type {CacheableElement} */ (document.getElementById('notifyrows'));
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
    <select class="sel" data-k="kind" data-ev-change="arr-kind-change">${ARR_KINDS.map(([v,l])=>`<option value="${v}"${kind===v?' selected':''}>${esc(l)}</option>`).join('')}</select>
    <input class="txt" data-k="name" value="${escA(a.name||'')}" placeholder="${escA(t('smart.name.ph','name'))}" title="${escA(t('set.giveup.name.title','label for the log line'))}">
    <input class="txt" data-k="url" value="${escA(a.url||'')}" placeholder="${escA(arrUrlHint(kind))}">
    <input class="txt" type="password" autocomplete="new-password" data-k="apikey" value="" placeholder="${escA(a.has_key?t('set.srv.pass.keep','stored: leave blank to keep'):t('set.giveup.key.ph','API key'))}">
    <label title="${escA(t('set.giveup.on.title','off pauses this instance without forgetting its stored key'))}"><input type="checkbox" data-k="enabled"${a.enabled===false?'':' checked'}><span data-i18n="set.giveup.on">on</span></label>
    <button class="ghost" data-act="remove-arr-row" title="${escA(t('set.giveup.remove.title','Forget this instance and its stored key'))}" aria-label="${escA(t('set.giveup.remove.title','Forget this instance and its stored key'))}">×</button>
  </div>`;
}

export function arrKindChanged(sel){
  sel.closest('.arrrow').querySelector('[data-k=url]').placeholder=arrUrlHint(sel.value);
}

export function renderArr(list){ setHtml('arrrows', list.map(arrRowHtml).join('')||`<div class="dim">${t('set.giveup.none','no instances: only watchlist items can be given up')}</div>`); }

export function addArrRow(){
  const ar=/** @type {CacheableElement} */ (document.getElementById('arrrows'));
  if(ar.firstElementChild&&!ar.firstElementChild.classList.contains('arrrow')) ar.replaceChildren();
  ar.__h=null; appendMarkup(ar, arrRowHtml({}));
  markListDirty('arrrows');
}

export async function saveArr(btn){ await busy(btn,t('busy.applying','Applying…'), async()=>{
  const rows=[...document.querySelectorAll('#arrrows .arrrow')].map(r=>{
    const g=k=>{const el=/** @type {HTMLInputElement} */ (r.querySelector(`[data-k=${k}]`)); return el.type==='checkbox'?el.checked:el.value.trim();};
    return { name:g('name'), kind:g('kind'), url:g('url'), apikey:g('apikey'), enabled:g('enabled') };
  }).filter(a=>a.url);
  if(await setCfg('arr_instances', rows.length?JSON.stringify(rows):'')) clearListDirty('arrrows');
}); }

// M22 remote access: URLs + QR codes for this daemon.

