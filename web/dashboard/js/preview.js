// ---------------------------------------------------------------------
// §73 phase 2: can THIS browser open the file, and if so, open it here
// ---------------------------------------------------------------------
// The daemon says what the file IS; only the browser knows what it can
// do with it, and they differ per browser and per machine (HEVC decodes
// where the platform has it and nowhere else; AC-3 and E-AC-3 decode
// almost nowhere). So the verdict is computed here, from the codec
// strings the container itself spelled out, and it is allowed to say "I
// do not know" - which beats a <video> that shows a black rectangle and
// no reason.

// One element, reused: canPlayType is a pure question and the answers
// never change within a page load.
const _pvEl=document.createElement('video'), _pvAsk={};
function pvAsk(mime){
  if(_pvAsk[mime]!==undefined) return _pvAsk[mime];
  let r='';
  try{ r=_pvEl.canPlayType(mime)||''; }catch(e){ r=''; }
  // The second opinion, and the reason it is worth asking: a browser
  // that will not commit through canPlayType often still answers
  // isTypeSupported, which is the same decoder question asked of the
  // Media Source API.
  if(!r&&typeof MediaSource!=='undefined'&&MediaSource.isTypeSupported){
    try{ if(MediaSource.isTypeSupported(mime)) r='maybe'; }catch(e){}
  }
  return _pvAsk[mime]=r;
}
// What a file of this container is served as. Matroska is the one that
// matters and the one browsers disagree about - Chromium answers
// "probably" for it, others say nothing at all and play it anyway -
// which is why an unproven container is answered by trying, below.
const PV_MIME={mkv:'video/x-matroska',webm:'video/webm',mp4:'video/mp4',avi:'video/x-msvideo'};
// The fallback codec strings, for a container that carried no
// configuration record to spell an exact one out of (AVI always).
const PV_VFALL={h264:'avc1.42E01E',hevc:'hvc1.1.6.L93.B0',av1:'av01.0.05M.08',
  vp9:'vp09.00.10.08',vp8:'vp8'};
const PV_AFALL={aac:'mp4a.40.2',mp3:'mp4a.40.34',opus:'opus',flac:'flac',
  vorbis:'vorbis',ac3:'ac-3',eac3:'ec-3',dts:'dtsc',truehd:'mlpa'};
function pvVideoCodec(v){
  if(!v) return '';
  if(v.codec_rfc6381) return v.codec_rfc6381;
  // No exact string, and one guess here would be a lie: browsers decode
  // 8-bit H.264 and refuse High 10, so a deep track without a
  // configuration record answers "unknown" rather than "fine".
  if((v.bit_depth||8)>8) return '';
  return PV_VFALL[v.codec]||'';
}
function pvAudioCodec(a){ return a?(a.codec_rfc6381||PV_AFALL[a.codec]||''):''; }
// How a codec is SPELLED in a sentence. Format names, deliberately
// untranslated (same rule as the row chip): they read the same
// everywhere and they are the tokens a release name uses. Without this
// the honest sentence about sound said "EAC3".
const PV_NAME={h264:'H.264',hevc:'HEVC',av1:'AV1',vp9:'VP9',vp8:'VP8',mpeg2:'MPEG-2',
  mpeg4:'MPEG-4',vc1:'VC-1',mjpeg:'MJPEG',aac:'AAC',ac3:'AC-3',eac3:'E-AC-3',dts:'DTS',
  truehd:'TrueHD',mp3:'MP3',mp2:'MP2',opus:'Opus',flac:'FLAC',vorbis:'Vorbis',pcm:'PCM',wma:'WMA'};
function pvName(c){ return PV_NAME[c]||(c||'').toUpperCase(); }
// Does this browser have the DECODER, container aside? Asked in the two
// containers every browser does advertise, so the answer is about the
// codec alone.
function pvDecodes(codec,audio){
  if(!codec) return false;
  const box=audio?['audio/mp4','audio/webm','audio/mpeg']:['video/mp4','video/webm'];
  return box.some(b=>pvAsk(b+'; codecs="'+codec+'"'));
}
// §73 phase 3: what the daemon's remuxer can rewrap into the one
// container every browser opens. It never re-encodes, so the question is
// only whether these bytes have a place in an MP4 - which is why the
// list is short and why "cannot decode this codec" stays a dead end no
// amount of rewrapping fixes.
const PV_RX_IN=['mkv','webm','mp4'], PV_RX_V=['h264','hevc','av1','vp9'];
function pvRemuxable(m,v){
  return PV_RX_IN.indexOf(m.container)>=0 && PV_RX_V.indexOf(v.codec)>=0;
}
// Containers this browser has been SEEN to refuse, remembered per
// browser. Chrome plays Matroska it will not admit to in canPlayType,
// so the honest first answer is "try it" - and the try teaches us.
function pvRefused(c){
  try{ return (localStorage.nzbfastPvNo||'').split(',').indexOf(c)>=0; }catch(e){ return false; }
}
function pvNoteRefusal(c){
  try{
    const l=(localStorage.nzbfastPvNo||'').split(',').filter(Boolean);
    if(l.indexOf(c)<0){ l.push(c); localStorage.nzbfastPvNo=l.join(','); }
  }catch(e){}
}
// The verdict. `kind` is a closed set the copy branches on:
//   nothing   nothing parsed yet
//   nocodec   this browser cannot decode the video - honest dead end
//   silent    video yes, THIS audio track no (every AC-3 release)
//   plays     both, and the container is one the browser admits to
//   try       both, but the container is one it will not commit on
// `remux` rides alongside: true when the daemon can rewrap this file as
// it plays, which is what turns the container answers from a dead end
// into playback. It never rescues `nocodec` on the CODEC - nothing but a
// transcoder does that, and this build has none.
function pvVerdict(m){
  if(!m||!(m.video||[]).length) return {kind:'nothing'};
  const v=(m.video||[]).find(x=>x.enabled!==false)||m.video[0];
  // ENABLED tracks only, and the filter is load-bearing: this list's
  // indices are what `a=` means. samples::select_mkv / select_mp4 both
  // drop disabled tracks and THEN index, so a file with a disabled
  // track selects the wrong one if this counts the raw list.
  const auds=(m.audio||[]).filter(x=>x.enabled!==false);
  const a=auds.find(x=>x.default)||auds[0]||null;
  const vc=pvVideoCodec(v), ac=pvAudioCodec(a);
  const mime=PV_MIME[m.container]||'';
  if(!pvDecodes(vc,false)) return {kind:'nocodec',codec:v.codec,v:v,a:a,alt:-1};
  const rx=pvRemuxable(m,v);
  const audioOk=!a||pvDecodes(ac,true);
  // The rescue for a soundtrack this browser cannot decode: an AC-3 or
  // DTS release very often carries an AAC or Opus track beside it, and
  // the remuxer can be told to carry that one instead. Only the remux
  // path can choose - the raw bytes carry every track and the element
  // takes the first it finds.
  const alt=audioOk?-1:auds.findIndex(x=>pvDecodes(pvAudioCodec(x),true));
  const altCodec=alt>=0?auds[alt].codec:'';
  const container=(mime&&!pvRefused(m.container)&&(pvAsk(mime+(vc?'; codecs="'+vc+'"':''))||pvAsk(mime)))
    ? 'yes' : (pvRefused(m.container)?'no':'try');
  if(container==='no') return {kind:'nocodec',container:m.container,v:v,a:a,refused:true,remux:rx,alt:alt,altCodec:altCodec};
  if(!audioOk) return {kind:'silent',codec:a.codec,v:v,a:a,soft:container==='try',remux:rx,alt:alt,altCodec:altCodec};
  return {kind:container==='yes'?'plays':'try',v:v,a:a,remux:rx,alt:-1};
}
// The audio track the remuxer should be told to carry for this job, as
// an index into the ENABLED audio tracks - or -1 to let it choose. Read
// from the probe rather than passed around, because the two paths that
// switch to the remuxer mid-playback (the stall watchdog and the error
// handler) reach that decision without a verdict in hand.
function pvAltAudio(id){
  const m=(PROBE[id]||{}).j;
  if(!m||!m.media) return -1;
  const vd=pvVerdict(m.media);
  return (vd.alt===undefined?-1:vd.alt);
}
// The panel's playback line, plus whatever action is honest for it.
// Never a <video> the browser cannot fill: a file this browser will not
// open still opens in the user's own player, which is what the ▶ button
// and the .m3u handoff have always done.
function pvBlock(id,j){
  if(previewMode==='off'||!j||!j.media) return '';
  const vd=pvVerdict(j.media);
  if(vd.kind==='nothing') return '';
  const name=j.file||'';
  const full=previewMode==='full';
  // The token is fetched here, as the button is drawn - see pvToken.
  const btn=(rx,ai)=>full
    ? (pvToken(id),`<button class="ghost mini" onclick="event.stopPropagation();pvOpen(${jsArg(id)},${jsArg(name)},${rx?1:0},${(ai===undefined?-1:ai)})">▶ ${esc(t('probe.testhere','Test it here'))}</button>`)
    : '';
  const play=btn(false);
  const off=`<div class="dim">${esc(t('probe.playeroff','The player is off for this daemon; turn it on in Settings. Your own player opens the file either way.'))}</div>`;
  if(vd.kind==='nocodec'){
    // §73 phase 3: the browser refuses the CONTAINER but decodes what is
    // inside it, which is the commonest case there is - so the honest
    // sentence is no longer "your own player will". The daemon rewraps
    // the same bytes as they play, and the file plays here.
    if(vd.refused&&vd.remux&&full)
      // A refused container whose default soundtrack this browser also
      // cannot decode would rewrap into silence. Say so, and point the
      // remuxer at the track that does decode.
      return `<div class="u-mt-6px"><span class="ok">${esc(vd.alt>=0
        ? t('probe.altaudio','This browser has no {c} sound, so the {c2} track plays instead.',
            {c:pvName(vd.a&&vd.a.codec),c2:pvName(vd.altCodec)})
        : t('probe.plays','This browser can play this file.'))}</span> ${btn(true,vd.alt)}</div>`;
    return `<div class="warn u-mt-6px">${esc(vd.refused
      ? t('probe.no.container','This browser will not open {c} files. Your own player will.',{c:(vd.container||'').toUpperCase()})
      // Bit depth belongs in the sentence when it is the reason: a
      // browser that plays H.264 all day still refuses High 10, and
      // "cannot decode H.264" would read as a lie to the user watching
      // another H.264 file play in the next row.
      : t('probe.no.codec','This browser cannot decode {c}, so check it in your own player.',
          {c:((vd.v&&vd.v.bit_depth>8)?vd.v.bit_depth+'-bit ':'')+pvName(vd.codec)}))}</div>`
      +((vd.refused&&vd.remux)?off:'');
  }
  if(vd.kind==='silent'){
    // Sound, where before there was only a picture: the file's other
    // track is one this browser decodes, and the remuxer carries that
    // one instead. Needs the remux path - the raw bytes carry every
    // track and the element takes the first.
    if(vd.alt>=0&&vd.remux&&full)
      return `<div class="u-mt-6px"><span class="ok">${esc(t('probe.altaudio',
        'This browser has no {c} sound, so the {c2} track plays instead.',
        {c:pvName(vd.codec),c2:pvName(vd.altCodec)}))}</span> ${btn(true,vd.alt)}</div>`;
    return `<div class="u-mt-6px"><span class="warn">${esc(t('probe.silent',
      'This browser has no {c} sound: the picture plays here, the audio does not.',{c:pvName(vd.codec)}))}</span>`
      +(full?' '+play:'')+`</div>`+(full?'':off);
  }
  const line=vd.kind==='plays'
    ? t('probe.plays','This browser can play this file.')
    : t('probe.maybe','This browser plays these codecs. Whether it opens a {c} file at all, only trying will tell.',{c:(j.media.container||'').toUpperCase()});
  return `<div class="u-mt-6px"><span class="ok">${esc(line)}</span>`+(full?' '+play:'')+`</div>`+(full?'':off);
}
// The player itself: a modal, deliberately NOT inside the row drawer.
// The queue drawer is rebuilt on every poll, and a <video> rebuilt
// every second is a <video> that restarts every second.
let pvJob='';
// The per-job token, never the API key: this string ends up in a <video
// src>, which is the one place in the page a URL is visible to anything
// that can read the DOM. It starts and serves this job only.
//
// Fetched when the button is DRAWN rather than when it is clicked, and
// that is not an optimisation: a browser only autoplays inside the user
// gesture that asked for it, and an await between the click and the
// play() spends the gesture. With the token already in hand the whole
// of pvOpen runs inside the click.
const pvTok={};
function pvToken(id){
  if(pvTok[id]) return pvTok[id];
  return pvTok[id]=api('stream_token','&value='+encodeURIComponent(id))
    .then(j=>(j&&j.status)?j.token:null)
    .catch(()=>null);
}
// §73 phase 3 state. `pvRemux` picks which endpoint the element is
// pointed at: the raw bytes, or the same bytes rewrapped as they are
// read. `pvTokVal` is kept because the remux path has to build a fresh
// URL for every seek - a produced stream has no byte ranges to ask for.
let pvRemux=false, pvTokVal='', pvStart=0, pvSeekBusy=false, pvRetry=0, pvWatch=0;
// Which audio track the remuxer carries, as an index into the ENABLED
// audio tracks (-1 lets it choose). It rides every URL the remux path
// builds, seeks included: a reopen that dropped it would swap the
// soundtrack halfway through.
let pvAudio=-1;
// How long a native attempt gets to understand the container before it
// is treated as a refusal.
//
// Not every browser says no out loud. Some open the socket, read the
// bytes and simply never reach HAVE_METADATA - no error event, no
// message, a still frame forever - and until there was a remuxer there
// was nothing to do about it anyway. There is now, so the silence gets a
// deadline. Twelve seconds is long enough that a slow first article is
// not mistaken for a refusal, and a false positive costs only a rewrap
// of a file that would have played.
const PV_STALL_MS=12000;
function pvArmStall(){
  clearTimeout(pvWatch);
  if(pvRemux) return;
  const job=pvJob;
  pvWatch=setTimeout(()=>{
    const v=document.getElementById('pvvid');
    if(job!==pvJob||pvRemux||!v||v.error) return;
    if(v.readyState>=1) return;                  // it understood the container
    const m=(PROBE[pvJob]||{}).j, c=m&&m.media?m.media.container:'';
    if(!c||!m.media||!pvRemuxable(m.media,(m.media.video||[])[0]||{})) return;
    // Only NETWORK_LOADING earns a permanent note: bytes were arriving
    // and none of them became media. Anything else may just be a slow
    // download, and a wrong entry in the store follows the user around.
    if(v.networkState===2) pvNoteRefusal(c);
    pvRemux=true;
    // Now that the remuxer is choosing tracks, it can be told to skip a
    // soundtrack this browser cannot decode.
    pvAudio=pvAltAudio(pvJob);
    setHtml('pvnote', esc(t('probe.checking','reading the file…')));
    pvReopen(0);
  }, PV_STALL_MS);
}
function pvSrc(startMs){
  const base=pvRemux?'/preview/media/':'/stream/';
  return base+encodeURIComponent(pvJob)+'?t='+encodeURIComponent(pvTokVal)
    +(pvRemux&&startMs?'&start_ms='+Math.max(0,Math.round(startMs)):'')
    +(pvRemux&&pvAudio>=0?'&a='+pvAudio:'');
}
async function pvOpen(id,name,remux,audio){
  const v=document.getElementById('pvvid');
  if(!v) return;
  const tok=await pvToken(id);
  if(!tok){ delete pvTok[id]; toast(t('toast.pvfail','Could not open this file here.'),true); return; }
  pvJob=id; pvTokVal=tok; pvRemux=!!remux; pvStart=0; pvRetry=0;
  pvAudio=(audio===undefined?-1:audio);
  setHtml('pvtitle', esc(name||t('probe.head','Inside the file')));
  setHtml('pvnote','');
  v.src=pvSrc(0);
  document.getElementById('pvov').classList.add('on');
  v.load();
  const p=v.play(); if(p&&p.catch) p.catch(()=>{});
  pvArmStall();
}
// Point the element at the same file from a different moment. Only the
// remux path needs this: the raw one has byte ranges and the element
// seeks by itself.
function pvReopen(startMs){
  const v=document.getElementById('pvvid');
  if(!v||!pvJob) return;
  pvStart=Math.max(0,Math.round(startMs||0));
  pvSeekBusy=true;
  v.src=pvSrc(pvStart);
  v.load();
  const p=v.play(); if(p&&p.catch) p.catch(()=>{});
  // The element fires `seeking` again while it settles on the new
  // source; without this latch that would reopen the source forever.
  setTimeout(()=>{ pvSeekBusy=false; }, 1200);
}
// A remuxed response is produced as it is read, so it carries no byte
// ranges and the element can only seek inside what it has already
// buffered. Anything past that is answered by asking the daemon to
// start muxing from there instead - which is a new request, and the
// reason the endpoint takes a start time at all.
function pvSeeking(){
  const v=document.getElementById('pvvid');
  if(!pvRemux||!pvJob||!v||pvSeekBusy) return;
  const t0=v.currentTime;
  for(let i=0;i<v.buffered.length;i++)
    if(t0>=v.buffered.start(i)-0.25&&t0<=v.buffered.end(i)+0.25) return;
  pvReopen(t0*1000);
}
function pvClose(){
  const v=document.getElementById('pvvid');
  document.getElementById('pvov').classList.remove('on');
  if(v){
    // Dropping the source is what closes the socket. A left-open
    // request holds a reader on the download, and the reader is what
    // steers which articles are fetched next.
    v.pause();
    v.removeAttribute('src');
    try{ v.load(); }catch(e){}
  }
  clearTimeout(pvWatch); pvWatch=0;
  pvJob=''; pvRemux=false; pvTokVal=''; pvRetry=0; pvSeekBusy=false; pvAudio=-1;
}
// The element found out what canPlayType would not say. Remember it, so
// the next verdict for this container is honest from the start - and,
// now that there is a remuxer, ACT on it: the same file rewrapped is
// exactly what this browser was refusing to open.
function pvError(){
  const v=document.getElementById('pvvid');
  clearTimeout(pvWatch); pvWatch=0;
  const m=(PROBE[pvJob]||{}).j;
  const c=m&&m.media?m.media.container:'';
  const unsupported=v&&v.error&&v.error.code===4;   // MEDIA_ERR_SRC_NOT_SUPPORTED
  if(unsupported&&!pvRemux){
    if(c) pvNoteRefusal(c);
    // The codecs were already checked before the button was drawn, so a
    // refusal here is the container's. Rewrap and carry on: the viewer
    // sees a pause, not a dead end.
    if(c&&m&&m.media&&pvRemuxable(m.media,(m.media.video||[])[0]||{})){
      pvRemux=true;
      pvAudio=pvAltAudio(pvJob);
      setHtml('pvnote', esc(t('probe.checking','reading the file…')));
      pvReopen(v?v.currentTime*1000:0);
      return;
    }
  }
  if(pvRemux&&unsupported){ pvWhyRemuxFailed(); return; }
  setHtml('pvnote', esc(unsupported
    ? t('probe.err.open','This browser could not open the file. Use the button below to open it in your own player.')
    : t('probe.err.read','The file stopped arriving. It carries on downloading; try again in a moment.')));
}
// A remuxed response that the element rejected could be a file we cannot
// rewrap - or it could be a 425, which is the daemon saying "that part
// has not downloaded yet". The element cannot tell them apart (both
// arrive as "unsupported source"), so ask the endpoint the same question
// in a form that has a status code on it. The init segment is a few
// hundred bytes and needs only the container header, so this is cheap
// and it is exactly the readiness question.
async function pvWhyRemuxFailed(){
  const job=pvJob;
  try{
    const r=await fetch(pvSrc(pvStart)+'&init_only=1');
    if(job!==pvJob) return;                       // closed while we asked
    if(r.status===425&&pvRetry<60){
      pvRetry++;
      setHtml('pvnote', esc(t('probe.pending','not enough of the file has arrived yet')));
      setTimeout(()=>{ if(job===pvJob) pvReopen(pvStart); }, 2000);
      return;
    }
    // 503 is the other "not yet": a finished payload in flight to its
    // final folder, which the daemon looked for in the folder the bytes
    // have left. Whole, and readable again when the move lands - so
    // wait on its Retry-After rather than calling the file unopenable.
    if(r.status===503&&pvRetry<60){
      pvRetry++;
      setHtml('pvnote', esc(t('probe.moving','the files are being moved to their final folder - this reads again when the move lands')));
      setTimeout(()=>{ if(job===pvJob) pvReopen(pvStart); }, 5000);
      return;
    }
  }catch(e){ if(job!==pvJob) return; }
  setHtml('pvnote', esc(t('probe.err.open','This browser could not open the file. Use the button below to open it in your own player.')));
}
// The handoff that has always existed, from inside the player: the
// .m3u the user's own player follows.
// §61d: fetched with the X-Api-Key header and handed over as a blob
// download, not a location.href with ?apikey= - the key must stay out
// of browser history, proxy access logs and Referer headers. The saved
// playlist opens in the default player exactly as the navigation did;
// the /stream link inside it carries its own per-job ?t= token.
async function m3uHandoff(id){
  try{
    const r=await fetch('/m3u/'+encodeURIComponent(id), {headers: authHeaders(key, false)});
    if(!r.ok){ toast(tErr('failed'), true); return; }
    const a=document.createElement('a');
    a.href=URL.createObjectURL(await r.blob());
    a.download='nzbfast.m3u';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }catch(e){ toast(tErr('could not reach nzbfast'), true); }
}
function pvHandoff(){
  if(!pvJob) return;
  toast(t('toast.handoff','Handing playback to your player…'));
  m3uHandoff(pvJob);
}

