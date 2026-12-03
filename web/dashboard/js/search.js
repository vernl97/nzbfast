let searchResults=[];
// Poster thumbnails on the Browse results. Shares one preference with
// the wall's Releases table (`nzbfastRowArt`) - "show me posters in
// release lists" is one wish, and both surfaces carry their own
// visible control for it, so neither changes behind the user's back.
// Default ON: showing them is what was asked for; the toggle is there
// for whoever wants the tighter rows back.
let browseArt = localStorage.nzbfastRowArt !== 'off';
// The <img> for a result, or ''. `art` is a URL the daemon only hands
// out when the file is really in its art cache; `onerror` covers the
// window between that check and this fetch, since art eviction runs on
// a timer. alt="" on purpose: the release name is spelled out in the
// very same cell, so a name here would be read out twice.
function artImg(a){
  return a ? `<img class="rowart" loading="lazy" decoding="async" alt=""
    src="${esc(a)}" onerror="this.classList.add('gone')">` : '';
}
// A REPAINT and never a re-search: `art` rides on the results already
// held, so flipping this asks the daemon nothing and cannot lose the
// results the user is looking at.
function setBrowseArt(on){
  browseArt=!!on;
  localStorage.nzbfastRowArt=browseArt?'on':'off';
  renderSearch();
}
{
  // This script block sits below the card's markup, so the checkbox is
  // already there to be synced to the stored preference.
  const b=document.getElementById('browseArt');
  if(b) b.checked=browseArt;
}
async function doSearch(btn){ await busy(btn,t('busy.searching','Searching…'), async()=>{
  const q=document.getElementById('q').value;
  const j=await api('index_search',`&q=${encodeURIComponent(q)}`);
  // A busy index is not an empty answer: keep whatever is on screen,
  // toast the transient state, and let the next search try again.
  if(j && j.status===false){ toast(tErr(j.error)||j.error||t('err.rejected','rejected'),true); return; }
  searchResults=j.results||[];
  renderSearch();
}); }
function renderSearch(){
  const qf=document.getElementById('qfilter').value;
  const list=qf?searchResults.filter(r=>(r.quality||'').includes(qf)):searchResults;
  document.querySelector('#idx tbody').innerHTML=list.map(r=>{
    // Software and unparsed rows have nothing stable to watch. A user
    // category does: it is a kind like any other here.
    const wkind=r.kind&&r.kind!=='software'&&r.kind!=='other'?r.kind:'';
    const wtip=wkind==='tv'?t('browse.watch.tv','add to the watchlist: auto-grab new episodes from now on')
      :wkind==='movie'?t('browse.watch.movie','add to the watchlist: auto-grab better versions from now on')
      :t('browse.watch.cat','add to the watchlist: auto-grab new posts in this category from now on');
    const watch=wkind
      ?`<button class="ghost" data-kind="${escA(wkind)}" data-title="${escA(r.title)}" data-year="${r.year||''}"
          onclick="watchFrom(this.dataset.kind,this.dataset.title,this.dataset.year,this)"
          title="${escA(wtip)}" aria-label="${escA(wtip)}">☆</button>`
      :'';
    return `<tr><td>${browseArt?artImg(r.art):''}${esc(r.name)}${r.quality?`<span class="qbadge">${esc(r.quality)}</span>`:''}</td>
      <td class="nowrap">${fmtGB(r.size)}</td><td>${r.files}</td>
      <td class="${r.complete?'ok':'dim'}">${r.complete?t('browse.complete','complete'):t('browse.partial','partial')}${r.par2?' <span class="dim">+par2</span>':''}</td>
      <td class="u-ws-nowrap">${watch} <button onclick="grab(${r.id},this)" ${r.complete?'':'disabled'}>${t('browse.get','Get')}</button></td></tr>`;
  }).join('')
    ||`<tr><td colspan="5" class="dim">${searchResults.length?t('browse.nomatchq','no matches at that quality: clear the quality filter to see the rest'):t('browse.nomatch','no matches in the index yet: it grows as background scanning continues (status above)')}</td></tr>`;
}
// Browse-card status: what the index holds and whether it's growing.
// N7: a renderer now - the fetch (and the quick re-poll while a scan
// runs) lives in pollIdxStats, shared with the header pill.
function renderIdxStatus(s){
  {
    const el=document.getElementById('idxStatus');
    if(!(s.groups||[]).length){
      el.innerHTML=t('idx.off','Indexing is <b>off</b>. Nothing is being scanned.')+' '+
        `<button class="ghost mini" onclick="goSetting('indexing')">${t('idx.choose','Choose what to index')}</button>`+
        `<span> ${t('idx.orpick','or pick your own newsgroups in ⚙ settings → Indexing.')}</span>`+
        (s.releases?` <span>${t('idx.leftover','({n} releases from an earlier scan remain searchable.)',{n:s.releases})}</span>`:'');
    } else {
      const kf=n=>n>=1000?Math.round(n/1000)+'k':''+n;
      // stats_cold: the daemon could not read the database yet (restart
      // window, every read path busy). "0 releases indexed" there is the
      // dashboard lying about a populated index - say it is still
      // reading instead, and ask again shortly.
      el.innerHTML=(s.stats_cold
          ?t('idx.cold','Still reading the index; figures appear in a moment.')
          // The scanned-group list is read-once detail: the count stays
          // on screen, the names ride in the tooltip.
          :`<span title="${escA(s.groups.join(', '))}">`
            +t('idx.status2','{n} releases indexed ({c} complete) · scanning {g} newsgroups every {min} min; grows in the background.',
            {n:s.releases, c:s.complete, g:s.groups.length, min:Math.max(1,Math.round(s.interval_secs/60))})+'</span>')+' '+
        (s.paused==='paused'
          ?`<b>${t('idx.paused','paused')}</b> <button class="ghost mini" onclick="setIdxPaused(this,0)">${t('idx.resume','Resume indexing')}</button>`
        :s.paused==='downloading'
          // Not an error and not a stall: the user asked for this, and it
          // ends by itself. Say so, rather than looking stuck.
          ?`<b>${t('idx.pausedl','paused while downloading')}</b> <span>${t('idx.pausedl.hint','resumes on its own when the queue drains.')}</span>`
        // Pause stays reachable DURING a scan - that is precisely when
        // someone wants it, and the scan branch used to offer no button
        // at all, so the control vanished exactly when it was needed.
        :`${s.scanning
            ?`<b>${t('idx.scanning','scanning {g}, {n} headers…',{g:esc(s.group), n:kf(s.headers_done)})}</b>`
            :`<button class="ghost mini" onclick="scanNow(this)">${t('set.idx.scannow.btn','Scan now')}</button>`
          } <button class="ghost mini" onclick="setIdxPaused(this,1)">${t('idx.pause','Pause indexing')}</button>`);
    }
  }
}
// The master switch. Unlike every other setting on the page this one
// changes what the page IS - which nav pills exist, which cards exist,
// which settings cards exist - and all of that is decided once at load
// from a server-stamped token. So save, then reload: re-deriving the
// whole shell in place would mean a second implementation of the boot
// path, kept in sync by hand, for a control that gets used once.
// The hash survives a reload, so settings stays open on this card.
async function setIndexEnabled(el){
  const on=el.checked;
  el.disabled=true;
  try{
    mustOk(await api('config',`&name=index_enabled&value=${on?1:0}`));
  }catch(e){
    // This catch was dead until mustOk: api() resolves its failures, so
    // a refused save fell straight through to the toast and the reload
    // below, and the switch stayed where the click left it while the
    // daemon's answer said the opposite. Put the switch back and say
    // WHY, in the daemon's words - a bare "did not accept it" is the
    // one thing the person cannot act on.
    el.disabled=false; el.checked=!on;
    toast(e.refused?e.message:t('toast.idxfail','Could not change that. The daemon did not accept it.'), true);
    return;
  }
  toast(on?t('toast.idxon','Indexer on. Choose what to index below.')
          :t('toast.idxoff','Indexer off. Nothing is scanned, fetched or stored.'));
  // Long enough to read the toast, short enough not to feel broken.
  setTimeout(()=>location.reload(), 900);
}
// Off-state footnote: how much disk the kept database is still using.
// Only asked for when it is the answer to a question the user can see
// (the delete button sits right under it).
async function idxLeftoverLine(){
  if(IDX_ON) return;
  const el=document.getElementById('idxLeftover'); if(!el) return;
  try{
    const s=await api('index_stats');
    // Cold stats (restart window, database busy): the release count is
    // a placeholder zero, and "{size}, 0 releases" would be a lie about
    // a kept database. Leave the line for the retry to fill in.
    if(s.stats_cold&&s.file_bytes){ setTimeout(idxLeftoverLine, 2000); return; }
    el.innerHTML=s.file_bytes
      ? t('set.idx.leftover','An index from earlier scanning is still on disk: <b>{size}</b>, {n} releases. It is not being read or added to.',
          {size:sizeStr(s.file_bytes), n:num(s.releases||0,0)})
      : t('set.idx.noleftover','Nothing is stored: this indexer has never run here.');
  }catch(e){}
}
async function setIdxPaused(btn,on){
  await busy(btn, on?t('busy.pausing','Pausing…'):t('busy.resuming','Resuming…'), async()=>{
    mustOk(await api('config',`&name=index_paused&value=${on?1:0}`));
    toast(on?t('toast.idxpaused','Indexing paused. It stays off until you resume it.')
            :t('toast.idxresumed','Indexing resumed.'));
    setTimeout(pollIdxStats, 400);
  });
}
async function scanNow(btn,depth){ await busy(btn,t('busy.starting','Starting…'), async()=>{
  mustOk(await api('index_scan_now', depth?`&value=${depth}`:''));
  toast(depth?t('toast.deepscan','Deep scan of the last {n} headers started.',{n:(+depth).toLocaleString(LOCALE)}):t('toast.scan','Scan started.'));
  setTimeout(pollIdxStats, 700);
}); }
// There used to be a one-click "Start indexing TV & movies" here, which
// subscribed two groups the user never named. Whatever gets indexed is
// now chosen in ⚙ settings → Indexing and nowhere else, so there is no
// path where nzbfast picks a topic on someone's behalf.
// mustOk, not a bare await: index_get answers busy, not-found and a
// failed enqueue as {status:false}, and this used to say "Added to the
// queue" over every one of them. web/wall.html's grab is the same
// contract written out longhand.
//
// `held` is the addfile contract (the upload path below reads it the
// same way): a release the daemon parked as a paused duplicate has not
// joined the queue to run, and "Added to the queue" said it had (sweep
// front-misc-3, 20 Nov 2026). THIS IS ONLY THE PAGE HALF: as of 20 Nov
// 2026 the daemon's index_get (m_index_get in
// crates/nzbfast-api/src/api/index.rs) does NOT send `held` yet, so this
// branch never fires and a held grab still toasts as queued. The finding
// stays open until index_get returns `held` the way addfile does. An
// answer without the field reads as not held.
async function grab(id,btn){ await busy(btn,t('busy.getting','Getting…'), async()=>{
  const j=mustOk(await api('index_get',`&id=${id}`)); tick();
  toast((j.held||[]).length
    ? t('toast.addedHeld','Added, but held as a duplicate of something you already have: it waits, paused, until that copy fails. Use ⏫ on the row to download it anyway.')
    : t('toast.queued','Added to the queue.'));
}); }

