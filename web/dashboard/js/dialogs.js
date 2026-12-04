// ---- Directory browser (Settings "Browse…" buttons) --------------------
// Lists folders on the daemon's machine so a download/watch location can be
// picked off any drive. 'dir' mode picks a folder; 'file' mode picks a file.
let fsCtx={key:null,mode:'dir',path:'',parent:null};
const FS_TITLES=()=>({out_dir:t('fs.t.out','Choose the download folder'),watch:t('fs.t.watch','Choose the watch folder'),
  script:t('fs.t.script','Choose the post-processing script'),
  queue_finished_script:t('fs.t.finishscript','Choose the script to run when the queue finishes'),index_db:t('fs.t.db','Choose the index database file'),
  move_completed:t('fs.t.move','Choose where completed downloads go'),
  password_file:t('fs.t.pwfile','Choose the archive passwords file')});
function fsClose(){ document.getElementById('fsov').classList.remove('on');
  modalClose(document.getElementById('fsmodal')); }
function fsUp(){ if(fsCtx.parent) fsGo(fsCtx.parent); }
// `key` is a SETTING name (the field is `s_<key>` and the pick is saved
// immediately), or an <input> element for a row in a table, where there
// is no single id and the value is applied by that table's own Apply.
// #19 needed the second form: one per-row folder button per category.
async function browseDir(key,mode){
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
function fsJoin(dir,name){ const sep=dir.includes('\\')&&!dir.includes('/')?'\\':'/';
  return dir.endsWith(sep)?dir+name:dir+sep+name; }
async function fsGo(path){
  const j=await api('fs_list',`&path=${encodeURIComponent(path||'')}&fmode=${fsCtx.mode==='file'?'file':'dir'}`);
  // Roots (Home, drives, mounted volumes) come back even on a failure -
  // render them first so the picker NEVER dead-ends on an unmounted drive
  // or a stale path: the user must always be able to click over to another
  // drive to repoint their download folder.
  document.getElementById('fsroots').innerHTML=((j&&j.roots)||[]).map(r=>
    `<button class="fsroot${r.drive?' drive':''}" data-p="${escA(r.path)}" onclick="fsGo(this.dataset.p)" title="${escA(r.path)}">${r.drive?'💾':'📁'} ${esc(r.name)}</button>`).join('');
  if(!j || !j.status){
    // Keep whatever navigation the daemon could still offer, and show the
    // reason in the list pane instead of only a transient toast.
    fsCtx.path=(j&&j.path)||fsCtx.path; fsCtx.parent=(j&&j.parent)||null;
    document.getElementById('fspath').value=(j&&j.path)||path||'';
    document.getElementById('fsup').disabled=!(j&&j.parent);
    // The shown folder does not exist - "Choose this folder" would save a
    // path downloads can never write to. Navigation re-enables it.
    document.getElementById('fschoose').disabled=true;
    const w=document.getElementById('fswrite'); w.textContent=''; w.className='';
    document.getElementById('fslist').innerHTML=
      `<div class="warn u-p-12px">${esc(tErr(j&&j.error)||t('toast.dirfail','Could not open that folder.'))}</div>`;
    return;
  }
  fsCtx.path=j.path; fsCtx.parent=j.parent;
  document.getElementById('fspath').value=j.path;
  document.getElementById('fsup').disabled=!j.parent;
  document.getElementById('fschoose').disabled=false;
  // The daemon fell back to a readable folder because the one we asked for
  // is gone (an unmounted drive, a stale config) - say so once.
  if(j.note) toast(j.note);
  const w=document.getElementById('fswrite');
  if(fsCtx.mode==='file'){ w.textContent=''; w.className=''; }
  else { w.textContent=j.writable?'✓ '+t('fs.writable','writable'):'⚠ '+t('fs.readonly','not writable: downloads would fail here');
    w.className=j.writable?'ok':'warn'; }
  const list=document.getElementById('fslist');
  if(!(j.entries||[]).length){ list.innerHTML=`<div class="dim u-p-12px">${t('fs.empty','empty folder')}</div>`; return; }
  list.innerHTML=j.entries.map(e=>{
    // data-* + dataset, NOT an inline JS string literal: attribute values are
    // HTML-entity-decoded BEFORE the handler is compiled as JS, so escA's
    // &#39; turns back into a real quote and a filename containing an
    // apostrophe broke out of the string and ran as code. Folder names come
    // from disk and a job's folder name comes from an attacker-supplied NZB.
    const child=escA(fsJoin(j.path,e.name));
    if(e.dir) return `<button class="fsentry" data-p="${child}" onclick="fsGo(this.dataset.p)">📁 ${esc(e.name)}</button>`;
    return `<button class="fsentry file" data-p="${child}" onclick="fsPick(this.dataset.p)">📄 ${esc(e.name)}</button>`;
  }).join('');
  list.scrollTop=0;
}
async function fsNewFolder(){
  // Asked OVER the open directory browser - the one stacked case, and
  // why the Escape chain lets the ask stop it. See askText().
  const name=await askText({text:t('prompt.newfolder','New folder name (created inside the current folder):')});
  if(!name) return;
  const j=await api('fs_mkdir',`&path=${encodeURIComponent(fsCtx.path)}&value=${encodeURIComponent(name)}`);
  if(j.status){ toast(t('toast.created','Created {p}',{p:name})); fsGo(fsCtx.path); }
  else toast(tErr(j.error)||t('toast.mkdirfail','Could not create that folder.'),true);
}
async function fsApply(path){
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
function fsChoose(){ if(fsCtx.mode!=='file') fsApply(fsCtx.path); }  // pick current folder
function fsPick(path){ fsApply(path); }                              // pick a file

// ---- Find newsgroups: browse/search the server's full group list ----
// The daemon caches LIST ACTIVE (+ descriptions where the server has
// them) in groups.tsv; the first open kicks that fetch and we poll
// until it lands. Search matches names, descriptions and synonyms
// (typing "auto" also finds motorsports/cars groups), so discovery
// works without knowing usenet naming conventions.
const GB_CATS=['all','_new','movies','tv','music','books','comics','games','software','anime','sports','adult','other'];
const GB_CAT_EN={all:'All',movies:'Movies',tv:'TV',music:'Music',books:'Books',comics:'Comics',
  games:'Games',software:'Software',anime:'Anime',sports:'Sports & motors',adult:'Adult',other:'Other'};
// '_new' is a filter chip, not a server category: first_seen within 30
// days (daily refetches diff the server's list, so newly created groups
// surface here and via the remembered-search notices below).
let gbSt={cat:'all',offset:0,total:0,timer:null,poll:null,
  // Active column ordering, shared by the sort select and the clickable
  // column headers so the two never disagree.
  sortKey:'posts',dir:'desc',detPoll:null};
function gbCatLabel(c){ return c==='_new'?t('grp.chip.new','Newly added'):t('grp.cat.'+c, GB_CAT_EN[c]||c); }
// Remembered searches (browser-local): every text you search here is
// kept (deduped, capped) and re-checked against the newly-added set on
// each open - the notice strip says which of your searches new groups
// match. Clear a term by clicking it and emptying the box.
function gbPast(){ try{ return JSON.parse(localStorage.nzbfastGbSearches||'[]'); }catch(_){ return []; } }
function gbRemember(q){
  if(!q || q.length<2) return;
  const l=[q, ...gbPast().filter(x=>x!==q)].slice(0,15);
  localStorage.nzbfastGbSearches=JSON.stringify(l);
}
async function gbNotices(){
  const el=document.getElementById('gbnotice');
  el.classList.remove('on'); el.innerHTML='';
  const past=gbPast(); if(!past.length) return;
  const probe=await api('groups','&new=1&limit=1');
  if(!probe.status || !(probe.new_total>0)) return;
  const hits=[];
  for(const q of past.slice(0,10)){
    const j=await api('groups',`&new=1&q=${encodeURIComponent(q)}&limit=1`);
    if(j.status && j.total>0) hits.push([q,j.total]);
  }
  if(!hits.length) return;
  el.innerHTML=esc(t('grp.notice','New groups match your earlier searches:'))+' '+
    hits.map(([q,n])=>`<button class="mini ghost" data-q="${escA(q)}" onclick="gbJump(this.dataset.q)">${esc(q)} (${n})</button>`).join(' ');
  el.classList.add('on');
}
function gbJump(q){
  document.getElementById('gbq').value=q;
  gbCat('_new');
}
function openGroupBrowser(){
  document.getElementById('gbov').classList.add('on');
  document.getElementById('gbcats').innerHTML=GB_CATS.map(c=>
    `<button class="gbcat${gbSt.cat===c?' on':''}" data-c="${c}" onclick="gbCat(this.dataset.c)">${esc(gbCatLabel(c))}</button>`).join('');
  modalOpen(document.getElementById('gbmodal'), document.getElementById('gbq'));
  gbLoad(0);
  gbNotices();
}
function gbClose(){ document.getElementById('gbov').classList.remove('on');
  modalClose(document.getElementById('gbmodal'));
  clearTimeout(gbSt.poll); gbSt.poll=null; }
function gbCat(c){ gbSt.cat=c;
  document.querySelectorAll('.gbcat').forEach(b=>b.classList.toggle('on',b.dataset.c===c));
  gbLoad(0); }
function gbTyped(){ clearTimeout(gbSt.timer); gbSt.timer=setTimeout(()=>gbLoad(0),250); }
const gbLang=()=>document.documentElement.lang||'en';
const gbFmt=n=>new Intl.NumberFormat(gbLang(),
  {notation:'compact',maximumFractionDigits:1}).format(n);
const gbNum=n=>new Intl.NumberFormat(gbLang()).format(n);
function gbSubs(){ return ((document.getElementById('s_index_groups')||{}).value||'')
  .split(',').map(s=>s.trim()).filter(Boolean); }
function gbAgo(secs){
  if(secs<90*60) return t('grp.age.recent','just now');
  if(secs<48*3600) return t('grp.age.hours','{n} h ago',{n:Math.round(secs/3600)});
  return t('grp.age.days','{n} d ago',{n:Math.round(secs/86400)});
}
// Byte sizes never follow the bits/bytes toggle - that setting is about
// SPEEDS. Sizes are always bytes (see rateParts/fmtRate for the split).
// fmtGB, not fmtRate: these are byte SIZES, which never follow the
// bits/bytes display toggle - that setting is about speeds.
const gbBytes=n=>(n===null||n===undefined||n===0)?null:fmtGB(n);
// "3 d ago" style age from a unix timestamp, or null when we have none.
function gbAge(ts){
  if(!ts) return null;
  const s=Math.max(0,Date.now()/1000-ts);
  if(s<3600) return t('grp.age.recent','just now');
  if(s<48*3600) return t('grp.age.hours','{n} h ago',{n:Math.round(s/3600)});
  if(s<365*86400) return t('grp.age.days','{n} d ago',{n:Math.round(s/86400)});
  return t('grp.age.years','{n} y ago',{n:(s/(365*86400)).toFixed(1)});
}
function gbRate(v){
  if(v===null||v===undefined||v<=0) return null;
  return v>=1 ? t('grp.perday','{n}/day',{n:gbFmt(Math.round(v))})
              : t('grp.perweek','{n}/week',{n:gbFmt(Math.round(v*7))});
}
// Short labels for the row chip; the filter dropdown keeps the longer,
// more explanatory wording.
const GB_KIND_LABEL=()=>({video:t('grp.k.video','Video'),audio:t('grp.kk.audio','Audio'),
  books:t('grp.k.books','Books'),images:t('grp.k.images','Pictures'),
  packed:t('grp.kk.packed','Packed'),other:t('grp.kk.other','Scrambled')});
// How much data a group actually carries, per day: two measured
// quantities multiplied. This replaced an "estimated total held" column
// that multiplied the average article size by the server's high-low
// article range - that range counts long-expired article NUMBERS, not
// articles that still exist, so it read 62,000 TB for a single group and
// was not defensible. Volume per day is honest and is what you actually
// compare groups on.
const gbVol=g=>(g.per_day&&g.avg_bytes)?fmtGB(g.per_day*g.avg_bytes):null;
// A measured cell we do not have yet: a dash, dimmed. Showing 0 would be
// a lie, and sorting already keeps unsampled groups off the top.
const gbCell=(cls,val,title)=>`<span class="gbnum ${cls}${val===null?' none':''}"${
  title&&val!==null?` title="${escA(title)}"`:''}>${val===null?'-':esc(val)}</span>`;
function gbRow(g){
  const sub=gbSubs().includes(g.name);
  const kind=g.kind?`<span class="gbkind ${esc(g.kind)}">${esc(GB_KIND_LABEL()[g.kind]||g.kind)}</span>`
    :`<span class="gbcatlbl">${esc(gbCatLabel(g.cat))}</span>`;
  return `<div class="gbrow" id="gbr-${gbId(g.name)}">
    <div style="min-width:0" role="button" tabindex="0" data-g="${escA(g.name)}"
      onclick="gbDetail(this.dataset.g)" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();gbDetail(this.dataset.g)}">
      <div class="gbname">${esc(g.name)}${g.new?`<span class="gbnew">${t('grp.new','NEW')}</span>`:''}${
    g.status==='m'?`<span class="gbstat" title="${escA(t('grp.moderated.title','Moderated: posts are approved by a moderator'))}">${t('grp.moderated','moderated')}</span>`
    :g.status==='n'?`<span class="gbstat" title="${escA(t('grp.readonly.title','Read-only: this server does not accept posts here'))}">${t('grp.readonly','read-only')}</span>`:''}</div>${g.desc?`<div class="gbdesc">${esc(g.desc)}</div>`:''}</div>
    <span class="col-cat">${kind}</span>
    ${gbCell('col-size',gbVol(g)?t('grp.perday.vol','{s}/day',{s:gbVol(g)}):null,
      t('grp.vol.title','Average post size multiplied by the measured posting rate'))}
    ${gbCell('col-avg',gbBytes(g.avg_bytes))}
    ${gbCell('col-act',gbRate(g.per_day))}
    ${gbCell('col-posts',gbAge(g.last_post))}
    <button class="mini${sub?'':' ghost'}" data-g="${escA(g.name)}" onclick="gbToggle(this)">${sub?t('grp.scanning','✓ Scanning'):t('grp.add','+ Add')}</button></div>`;
}
// Element ids from group names: names contain dots and plenty else that
// is not id-safe, so index by position in the rendered page instead.
const gbIds=new Map();
function gbId(name){
  if(!gbIds.has(name)) gbIds.set(name,gbIds.size);
  return gbIds.get(name);
}
// The column header. Clicking a heading sorts by it; clicking the active
// one flips direction.
function gbHead(){
  const col=(cls,key,def,sort)=>sort
    ? `<span class="${cls}"><button class="${gbSt.sortKey===sort?'on':''}" data-s="${sort}"
        onclick="gbSortBy(this.dataset.s)">${esc(t(key,def))}${gbSt.sortKey===sort?(gbSt.dir==='desc'?' ↓':' ↑'):''}</button></span>`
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
function gbSortBy(s){
  if(!s) return;
  if(gbSt.sortKey===s) gbSt.dir=gbSt.dir==='desc'?'asc':'desc';
  else { gbSt.sortKey=s; gbSt.dir='desc'; }
  // Keep the select in step when the click maps onto one of its options.
  const sel=document.getElementById('gbsort');
  const want=s==='posts'?(gbSt.dir==='desc'?'posts':'posts_asc'):s;
  if([...sel.options].some(o=>o.value===want)) sel.value=want;
  gbLoad(0);
}
// Expand one group: show what a sample of its newest articles says it
// carries. Requests a sample if we have none, and polls while it runs.
async function gbDetail(name){
  const row=document.getElementById('gbr-'+gbId(name));
  if(!row) return;
  const open=row.querySelector('.gbdet');
  if(open){ open.remove(); row.classList.remove('open'); clearTimeout(gbSt.detPoll); return; }
  document.querySelectorAll('.gbdet').forEach(e=>e.remove());
  document.querySelectorAll('.gbrow.open').forEach(e=>e.classList.remove('open'));
  row.classList.add('open');
  const box=document.createElement('div');
  box.className='gbdet';
  box.innerHTML=`<span class="dim">${esc(t('grp.det.sampling','Looking at this group’s newest posts…'))}</span>`;
  row.appendChild(box);
  gbDetailPoll(name,box,0);
}
async function gbDetailPoll(name,box,tries){
  clearTimeout(gbSt.detPoll);
  const j=await api('group_sample',`&group=${encodeURIComponent(name)}`);
  if(!box.isConnected) return;
  if(!j.status){
    box.innerHTML=`<span class="bad">${esc(tErr(j.error)||j.error||t('err.rejected','rejected'))}</span>`;
    return;
  }
  if(j.sample_n===undefined){
    // Still sampling. Give up politely rather than polling forever.
    if(tries>20){
      box.innerHTML=`<span class="dim">${esc(t('grp.det.slow','That is taking a while. The server may be busy - try again shortly.'))}</span>`;
      return;
    }
    gbSt.detPoll=setTimeout(()=>gbDetailPoll(name,box,tries+1),1500);
    return;
  }
  if(!j.sample_n){
    box.innerHTML=`<span class="dim">${esc(t('grp.det.empty','Your server carries no articles for this group.'))}</span>`;
    return;
  }
  const L=GB_KIND_LABEL();
  const total=(j.mix||[]).reduce((a,m)=>a+m.n,0)||1;
  const mix=(j.mix||[]).filter(m=>m.n>0);
  const dl=(k,d,v)=>`<div><dt>${esc(k)}</dt><dd title="${escA(d||'')}">${esc(v)}</dd></div>`;
  box.innerHTML=
    `<dl>
      ${dl(t('grp.h.vol','Volume'),t('grp.vol.title','Average post size multiplied by the measured posting rate'),(j.per_day&&j.avg_bytes)?t('grp.perday.vol','{s}/day',{s:fmtGB(j.per_day*j.avg_bytes)}):'-')}
      ${dl(t('grp.h.avg','Post size'),'',gbBytes(j.avg_bytes)||'-')}
      ${dl(t('grp.h.act','Rate'),'',gbRate(j.per_day)||t('grp.det.norate','not enough data'))}
      ${dl(t('grp.h.last','Last post'),'',gbAge(j.last_post)||'-')}
      ${dl(t('grp.det.sample','Sampled'),'',t('grp.det.samplen','{n} newest posts',{n:gbNum(j.sample_n)}))}
    </dl>
    <div class="gbmix">${mix.map(m=>`<i class="${esc(m.kind)}" style="width:${(m.n/total*100).toFixed(1)}%"></i>`).join('')}</div>
    <div class="gbmixkey">${mix.map(m=>`<span><b>${esc(L[m.kind]||m.kind)}</b> ${Math.round(m.n/total*100)}%</span>`).join('')}</div>
    ${(j.samples||[]).length?`<div style="margin-top:9px">
      <div style="font-size:var(--fs-xs);text-transform:uppercase;letter-spacing:.04em;opacity:.75">${esc(t('grp.det.newest','Newest posts'))}</div>
      <div class="gbname" style="margin-top:3px;opacity:.85;line-height:1.7">${
        j.samples.map(s=>esc(s)).join('<br>')}</div></div>`:''}
    <div class="u-mt-8px"><button class="ghost mini" data-g="${escA(name)}"
      onclick="gbResample(this.dataset.g,this)">${esc(t('grp.det.resample','Look again'))}</button>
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
      ${gbSubs().includes(name)?`<a class="ghost mini" style="text-decoration:none;margin-inline-start:6px"
        href="/wall#group=${escA(encodeURIComponent(name))}"
        title="${escA(t('grp.det.browse.title','Open the wall showing only the releases we have indexed from this group'))}"
        >${esc(t('grp.det.browse','Indexed releases'))}</a>`:''}</div>`;
}
async function gbResample(name,btn){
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
function gbQS(){
  const q=document.getElementById('gbq').value.trim();
  const ck=id=>(document.getElementById(id)||{}).checked;
  const val=id=>((document.getElementById(id)||{}).value||'');
  const cat=(gbSt.cat==='all'||gbSt.cat==='_new')?'':gbSt.cat;
  return `&q=${encodeURIComponent(q)}${gbSt.cat==='_new'?'&new=1':''}&cat=${cat}`
    +(ck('gbBin')?'&bin=1':'')+(ck('gbBig')?'&minposts=1000':'')+(ck('gbMine')?'&sub=1':'')
    +(ck('gbLive')?'&activedays=90':'')
    +(val('gbKind')?`&kind=${encodeURIComponent(val('gbKind'))}`:'');
}
async function gbLoad(offset){
  clearTimeout(gbSt.poll); gbSt.poll=null;
  gbSt.offset=offset;
  const q=document.getElementById('gbq').value.trim();
  const sv=document.getElementById('gbsort').value;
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
      list.innerHTML=`<div class="dim u-p-18px">${t('grp.fetching','Fetching the group list from your server… the first time takes a few seconds.')}</div>`;
      info.textContent='';
      gbSt.poll=setTimeout(()=>gbLoad(0),1500);
    } else {
      list.innerHTML=`<div class="dim u-p-18px">${j.error?esc(tErr(j.error)||j.error):t('grp.none','No groups match.')}</div>`;
      info.textContent='';
    }
    return;
  }
  const rows=(j.groups||[]).map(gbRow).join('');
  const more=offset+ (j.groups||[]).length < gbSt.total
    ? `<div style="padding:8px;text-align:center"><button class="ghost" onclick="gbLoad(${offset+(j.groups||[]).length})">${t('grp.more','Show more')}</button></div>`:'';
  // The content and "still active" filters can only see groups we have
  // profiled, so a short list needs explaining or it reads as a bug.
  const filtered=(document.getElementById('gbKind')||{}).value||(document.getElementById('gbLive')||{}).checked;
  const none=filtered
    ? `<div class="dim u-p-18px">${t('grp.none.unprofiled',
        'No matches among the {n} groups profiled so far. These filters only see groups whose posts we have looked at, and more are profiled in the background while the app is idle.',
        {n:gbNum(j.sampled||0)})}</div>`
    : `<div class="dim u-p-18px">${t('grp.none','No groups match.')}</div>`;
  if(offset===0){ list.innerHTML=gbHead()+(rows||none)+more; list.scrollTop=0; }
  else {
    // "Show more" appends: replace the old button with the new rows.
    list.lastElementChild?.remove();
    list.insertAdjacentHTML('beforeend',rows+more);
  }
  const age=j.fetched_at?gbAgo(Math.max(0,Date.now()/1000-j.fetched_at)):'';
  info.textContent=t('grp.info','{n} matching · {c} groups on your server',{n:gbNum(gbSt.total),c:gbNum(j.count||0)})
    +(age?` · ${t('grp.fetched','list fetched {t}',{t:age})}`:'')
    +(j.sampled?` · ${t('grp.profiled','{n} profiled',{n:gbNum(j.sampled)})}`:'')
    +(j.fetching?` · ${t('grp.refreshing','refreshing…')}`:'');
}
async function gbToggle(btn){
  const name=btn.dataset.g;
  let subs=gbSubs();
  const adding=!subs.includes(name);
  subs=adding?subs.concat([name]):subs.filter(g=>g!==name);
  const el=document.getElementById('s_index_groups');
  if(el) el.value=subs.join(', ');
  if(await setCfg('index_groups',subs.join(', '))){
    btn.classList.toggle('ghost',!adding);
    btn.textContent=adding?t('grp.scanning','✓ Scanning'):t('grp.add','+ Add');
  }
}
// Bulk subscribe everything matching the current query. The daemon caps
// it and refuses an unfiltered add, so a stray "*" cannot enqueue the
// whole server; we still confirm, because this rewrites the scan list.
async function gbAddMatching(btn){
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
  const el=document.getElementById('s_index_groups');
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
        const e2=document.getElementById('s_index_groups');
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
async function gbRefresh(btn){ await busy(btn,t('busy.checking','Checking…'), async()=>{
  mustOk(await api('groups_refresh'));
  gbLoad(0);
}); }

// Queue-row counterpart of changeCat: same prompt, but the per-row
// change_cat arm that the bulk selector already uses.
async function queueCat(id){
  const cats=((await api('get_cats')).categories||[]).filter(c=>c!=='*');
  const cat=await askText({text:t('prompt.cat',"Move to category - the files move to that category's folder.\nExisting: {cats}\n(leave empty for no category)",{cats:cats.join(', ')||t('drawer.nocat','none')}), options:cats});
  if(cat===null) return;
  const j=await api('change_cat',`&value=${encodeURIComponent(id)}&value2=${encodeURIComponent(cat.trim())}`);
  if(j.status){ toast(t('toast.catchanged','Category changed.')); tick(); }
  else toast(tErr(j.error)||t('toast.catfail','Move failed.'), true);
}
async function changeCat(id){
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
const FOCUSABLE='a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';
const _modalPrev=new WeakMap(), _modalTrap=new WeakMap();
function modalFocusables(box){
  return [...box.querySelectorAll(FOCUSABLE)].filter(el=>el.offsetParent!==null||el.tagName==='IFRAME');
}
function modalOpen(box, first){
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
function modalClose(box){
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
let askCtx=null;
function askText(opt){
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
    const inp=document.getElementById('askin');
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
function askSettle(v){
  const c=askCtx; askCtx=null;
  if(!c) return false;
  document.getElementById('askov').classList.remove('on');
  modalClose(document.getElementById('askmodal'));
  // Blanked on the way out, for the archive-password caller: a secret
  // left in the DOM outlives the dialog it was typed into, and the next
  // question would open showing it.
  document.getElementById('askin').value='';
  c.resolve(v);
  return true;
}
function askOk(){ askSettle(document.getElementById('askin').value); }
function askCancel(){ return askSettle(null); }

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
let impCtx=null;
function askImport(c){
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
function impSettle(v){
  const c=impCtx; impCtx=null;
  if(!c) return false;
  document.getElementById('impov').classList.remove('on');
  modalClose(document.getElementById('impmodal'));
  c.resolve(v);
  return true;
}
function impOk(){ impSettle(true); }
function impCancel(){ return impSettle(false); }

// Right-click menu on history rows.
// Also the ⋯ button's menu, which means it has to work from the keyboard:
// opened with Enter, walked with the arrows, closed with Escape, and the
// focus put back on the button that opened it.
let menuOpener=null;
function closeMenu(restore){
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
// Arrow-walk the open menu. Wraps at both ends, the way a menu should.
function menuKey(e){
  const m=document.getElementById('ctxmenu'); if(!m) return;
  // :not([disabled]) - the card menu greys out Move up on the first card
  // and Move down on the last, and focus() on a disabled button does
  // nothing at all, so walking onto one is a dead arrow key.
  const items=[...m.querySelectorAll('button:not([disabled])')];
  if(!items.length) return;
  const i=items.indexOf(document.activeElement);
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
function cuOpen(){
  const ov=document.getElementById('cuov');
  document.getElementById('cutitle').textContent =
    updVersion ? t('cu.title.v','Update to v{v}',{v:updVersion}) : t('cu.title','Update nzbfast');
  ov.classList.add('on');
  modalOpen(document.getElementById('cumodal'));
}
function cuClose(){ document.getElementById('cuov').classList.remove('on');
  modalClose(document.getElementById('cumodal')); }
function fuOpen(){
  const ov=document.getElementById('fuov');
  document.getElementById('futitle').textContent =
    updVersion ? t('fu.title.v','Update to v{v}',{v:updVersion}) : t('fu.title','Update nzbfast');
  ov.classList.add('on');
  modalOpen(document.getElementById('fumodal'));
}
function fuClose(){ document.getElementById('fuov').classList.remove('on');
  modalClose(document.getElementById('fumodal')); }
async function fuCopy(){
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
async function cuCopy(){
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
function histMenu(e, id, failed){
  e.preventDefault(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',t('hist.more.title','More: play, show in folder, change category, create report, remove with files'));
  const it=(attrs,body)=>`<button type="button" role="menuitem" ${attrs}>${body}</button>`;
  m.innerHTML=
    // "Test" for what is plainly Play: one action had two names across
    // the menu, the drawer button and the row's own tooltip.
    it(`onclick="openItem(${jsArg(id)},'file')"`,`▶&nbsp; ${t('menu.play2','Play')}`)+
    it(`onclick="openItem(${jsArg(id)},'folder')"`,`📂&nbsp; ${t('menu.showfolder','Show in folder')}`)+
    it(`onclick="changeCat(${jsArg(id)})"`,`🗂&nbsp; ${t('menu.changecat','Change category…')}`)+
    (failed?it(`data-snd="top" onclick="retryJob(${jsArg(id)})"`,`↻&nbsp; ${t('menu.retry','Retry download')}`):'')+
    it(`onclick="jobReport(${jsArg(id)})"`,`${svgIc('report')}&nbsp; ${t('menu.report','Create report')}`)+
    `<hr>`+it(`data-snd="remove" onclick="delHist(${jsArg(id)})"`,`✕&nbsp; ${t('menu.remove','Remove from history')}`)+
    it(`class="danger" data-snd="remove" onclick="delHistFiles(${jsArg(id)})"`,`${svgIc('trash')}&nbsp; ${t('menu.removefiles','Remove & delete files')}`);
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.detail===0 ? (e.target.closest&&e.target.closest('button')) : null;
  placeMenu(m, e, btn);
  // Only take focus when the keyboard opened it - a right-click should
  // not move the caret out from under a mouse user.
  if(btn){ menuOpener=btn; m.querySelector('button:not([disabled])').focus(); }
  return false;
}

// The queue row's ⋯ menu (and its right-click): what does not earn an
// always-on button. Same machinery as histMenu.
function qRowMenu(e, id, canForce, canUp, canDown, isActive){
  e.preventDefault(); closeMenu();
  const m=document.createElement('div'); m.id='ctxmenu';
  m.setAttribute('role','menu');
  m.setAttribute('aria-label',t('hdr.more','More'));
  const it=(attrs,body)=>`<button type="button" role="menuitem" ${attrs}>${body}</button>`;
  const parts=[];
  if(!isActive){
    if(canForce) parts.push(it(`data-snd="top" onclick="closeMenu();forceJob(${jsArg(id)})"`,`${svgIc('force')}&nbsp; ${t('queue.force.title','Download this next (force: starts even while paused)')}`));
    if(canUp||canDown){
      parts.push(it(`${canUp?'':'disabled '}data-snd="up" onclick="closeMenu();qMove(${jsArg(id)},-1)"`,`↑&nbsp; ${t('layout.menu.up','Move up')}`));
      parts.push(it(`${canDown?'':'disabled '}data-snd="down" onclick="closeMenu();qMove(${jsArg(id)},1)"`,`↓&nbsp; ${t('layout.menu.down','Move down')}`));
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
    it(`onclick="event.stopPropagation();qPrioMenu(event,${jsArg(id)})"`,`${svgIc('bolt')}&nbsp; ${esc(t('drawer.priority','Priority'))}${prioNow}&nbsp;${svgIc('chevron-right')}`),
    it(`onclick="closeMenu();queueCat(${jsArg(id)})"`,`${svgIc('folder')}&nbsp; ${t('menu.changecat','Change category…')}`),
    it(`onclick="closeMenu();unlockJob(${jsArg(id)})"`,`${svgIc('key')}&nbsp; ${t('drawer.pw.set','Set password')}`),
    it(`onclick="closeMenu();dlNzb(${jsArg(id)})"`,`${svgIc('dl')}&nbsp; ${t('drawer.getnzb','Download .nzb')}`),
    it(`onclick="closeMenu();jobReport(${jsArg(id)})"`,`${svgIc('report')}&nbsp; ${t('menu.report','Create report')}`),
    '<hr>',
    it(`class="danger" data-snd="remove" onclick="closeMenu();qDelFiles(${jsArg(id)})"`,`${svgIc('trash')}&nbsp; ${t('menu.removefiles','Remove & delete files')}`)
  );
  m.innerHTML=parts.join('');
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  const btn=e.detail===0 ? (e.target.closest&&e.target.closest('button')) : null;
  placeMenu(m, e, btn);
  if(btn){ menuOpener=btn; m.querySelector('button:not([disabled])')?.focus(); }
  return false;
}

function qPrioMenu(e, id){
  const m=document.getElementById('ctxmenu'); if(!m) return;
  const cur=((lastQ&&lastQ.slots)||[]).find(x=>x.nzo_id===id)?.priority||'';
  const prios=[
    [2,'Force',t('prio.force','Force')],
    [1,'High',t('prio.high','High')],
    [0,'Normal',t('prio.normal','Normal')],
    [-1,'Low',t('prio.low','Low')],
  ];
  m.innerHTML=`<button type="button" disabled>${esc(t('drawer.priority','Priority'))}</button>`
    +prios.map(([v,n,l])=>`<button type="button" role="menuitemradio" aria-checked="${cur===n?'true':'false'}" onclick="closeMenu();setPrio(${jsArg(id)},${v})">${cur===n?'✓':'\u2007'}&nbsp; ${esc(l)}</button>`).join('');
  const vw=document.documentElement.clientWidth || innerWidth;
  const vh=document.documentElement.clientHeight || innerHeight;
  const x=parseFloat(m.style.left)||8, y=parseFloat(m.style.top)||8;
  m.style.left=Math.max(8,Math.min(x, vw-m.offsetWidth-8))+'px';
  m.style.top=Math.max(8,Math.min(y, vh-m.offsetHeight-8))+'px';
  if(e.detail===0 || menuOpener){
    (m.querySelector('[aria-checked="true"]') || m.querySelector('button:not([disabled])'))?.focus();
  }
}

// Where a menu lands. A keyboard-fired open carries no pointer position:
// clientX/clientY are 0, which used to pin the menu to the top-left
// corner of the window, nowhere near the control it belongs to. Given an
// anchor element it sits under that instead, which is also where a mouse
// user expects it. Always kept inside the viewport.
function placeMenu(m, e, anchor){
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
function cardMenu(e, id, anchor){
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
      stackIt=it(`onclick="cardStack(${jsArg(id)},'')"`,`⤴&nbsp; ${t('layout.menu.unstack','Unstack')}`);
    }else{
      let an=null;
      for(let k=i-1;k>=0;k--) if(!denseFull(seq[k])){ an=seq[k]; break; }
      if(an) stackIt=it(`onclick="cardStack(${jsArg(id)},${jsArg(an.id)})"`,
        `⤵&nbsp; ${t('layout.menu.stack','Stack under {card}',{card:esc(cardLabel(an))})}`);
    }
  }
  m.innerHTML=
    it(`${noUp?'disabled ':''}onclick="cardMove(${jsArg(id)},-1)"`,`↑&nbsp; ${t('layout.menu.up','Move up')}`)+
    it(`${noDown?'disabled ':''}onclick="cardMove(${jsArg(id)},1)"`,`↓&nbsp; ${t('layout.menu.down','Move down')}`)+
    (grip?it(`onclick="cardResize(${jsArg(id)})"`,`↕&nbsp; ${t('layout.menu.resize','Resize')}`):'')+
    stackIt+
    `<hr>`+it(`onclick="hideCard(${jsArg(id)},true)"`,`✕&nbsp; ${t('layout.menu.hide','Hide')}`)+
    // The way out to §6c's mode, last and in its own group: the four
    // items above are what someone who right-clicked came for, and
    // leading with a mode switch would push Move up out of the default
    // keyboard focus. Omitted while the mode is already on - it would be
    // an item that does nothing, the same rule cardGrip() applies to
    // Resize. setLayoutEdit is a no-op when LAYOUT_EDIT is false, but
    // this menu only exists under LAYOUT_EDIT anyway.
    (LAYOUT_MODE?'':`<hr>`+it(`onclick="setLayoutEdit(true)"`,`⊞&nbsp; ${t('layout.mode.open','Customise layout')}`));
  document.body.appendChild(m);
  m.addEventListener('keydown', menuKey);
  // The context-menu KEY fires a contextmenu event of its own, and some
  // browsers give it 0,0 - treat a cornered event as keyboard-opened and
  // hang the menu off the heading rather than the corner of the window.
  placeMenu(m, e, anchor || ((!e.clientX && !e.clientY) ? h : null));
  // Focus only on the keyboard path, and only onto something that can
  // take it back afterwards: a right-click must not move the caret out
  // from under a mouse user, and a heading is not focusable.
  if(anchor){ menuOpener=anchor; m.querySelector('button:not([disabled])').focus(); }
  return false;
}
function cardMove(id, dir){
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
function cardGrip(id){
  const g=document.querySelector('.cardgrip[data-card="'+id+'"]');
  return (g && g.dataset.wired && g.offsetParent) ? g : null;
}
function cardResize(id){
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

