// ---- Appearance (browser-local; the pre-paint script in <head> applies
// these on load, this half is the live editing).
//
// The contrast readout is the point of the whole card, not decoration.
// The light theme shipped with status colours at 1.8-3.0:1 against white
// for months without anyone noticing, and a free-form accent picker is a
// loaded gun for exactly that mistake. So every pick is measured against
// WCAG 2.1 and said out loud.

// sRGB relative luminance, per WCAG 2.1. The /12.92 vs gamma split is
// the specified curve, not an approximation of it.
function relLum(hex){
  const c=[1,3,5].map(i=>parseInt(hex.substr(i,2),16)/255)
    .map(v=>v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4));
  return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];
}
function contrastRatio(a,b){
  const l1=relLum(a),l2=relLum(b);
  return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
}
// Resolve a CSS custom property to #rrggbb.
//
// getComputedStyle returns custom properties AS AUTHORED - it does not
// normalise them the way it does real colour properties. So `--bg:#000`
// comes back as the string "#000" and a color-mix() comes back as the
// whole color-mix() expression. Parsing that by hand meant the
// high-contrast theme (which is written in 3-digit hex) returned null and
// threw the readability report.
//
// Instead, let the engine do it: assign the value to a real element's
// `color` and read it back, which IS normalised to rgb().
let _probeEl=null;
function cssColor(name){
  const raw=getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if(!raw) return null;
  if(!_probeEl){
    _probeEl=document.createElement('span');
    _probeEl.style.cssText='position:absolute;left:-9999px;top:-9999px';
    document.body.appendChild(_probeEl);
  }
  _probeEl.style.color='';
  _probeEl.style.color=raw;
  // An invalid value leaves the property untouched, so an unparseable
  // colour reads back as whatever was there before - guard by clearing
  // first and treating an empty result as failure.
  const v=getComputedStyle(_probeEl).color;
  const m=v&&v.match(/rgba?\(([^)]+)\)/);
  if(!m) return null;
  const p=m[1].split(/[,\s/]+/).filter(Boolean).map(parseFloat);
  if(p.length<3||p.some(isNaN)) return null;
  return '#'+p.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
}
function setTheme(v){
  const r=document.documentElement;
  if(v==='auto'){ r.removeAttribute('data-theme'); localStorage.removeItem('nzbfastTheme'); }
  else { r.setAttribute('data-theme',v); localStorage.setItem('nzbfastTheme',v); }
  // ...and the browser's own chrome around the page. The pre-paint script
  // set it from what was stored; this is the same call for the choice
  // made just now, so the title bar of an installed window changes with
  // the page rather than at the next load.
  syncThemeColor();
  // The theme changes what the accent is measured against, and repaints
  // the charts' palette.
  updateContrastReport();
}
// The tokens snippet owns the meta tags (it is shared with the wall and
// the manuals); this is the one call site on this page's side, wrapped so
// an older cached tokens block cannot throw here.
function syncThemeColor(){
  try{ if(window.nzbfastSyncThemeColor) window.nzbfastSyncThemeColor(); }catch(_){}
}
function setAccent(v){
  const r=document.documentElement;
  if(!v){
    r.removeAttribute('data-accent'); r.style.removeProperty('--user-acc');
    localStorage.removeItem('nzbfastAccent');
  } else if(/^#[0-9a-f]{6}$/i.test(v)){
    r.style.setProperty('--user-acc',v); r.setAttribute('data-accent','1');
    localStorage.setItem('nzbfastAccent',v);
  }
  const el=document.getElementById('s_accent');
  if(el&&v) el.value=v;
  updateContrastReport();
}
// Interface scale. Drives `zoom` through --ui-zoom (the rule lives with
// the shared tokens, so the wall scales too); the root font-size this
// used to set moved nothing, because every size on this page is px.
function setFontScale(v){
  const n=Math.min(140,Math.max(80,parseInt(v,10)||100));
  if(n===100) document.documentElement.style.removeProperty('--ui-zoom');
  else document.documentElement.style.setProperty('--ui-zoom',(n/100).toFixed(2));
  if(n===100) localStorage.removeItem('nzbfastFontScale');
  else localStorage.setItem('nzbfastFontScale',(n/100).toFixed(2));
  const s=document.getElementById('s_fontscale'); if(s) s.value=n;
  const p=document.getElementById('fontPct'); if(p) p.textContent=n+'%';
}
// ---- §Stage6 appearance studio -------------------------------------
// Every option here is a LAYER over the chosen theme: an attribute on
// <html> that the shared token file styles. Changing theme therefore
// keeps your shape, spacing, palette and typeface, which is the whole
// point of separating them.
//
// The keys are listed once, here, and everything else - apply, export,
// import, reset - is driven off that list, so adding an option later
// means adding one entry rather than touching four functions.
const LOOK_ATTRS = {Corners:'corners', Border:'border', Palette:'palette',
                    Motion:'motion', Font:'font'};
const LOOK_COLORS = {userbg:'--user-bg', usersurface:'--user-surface', userfg:'--user-fg'};
const LOOK_KEYS = ['nzbfastTheme','nzbfastAccent','nzbfastFontScale','nzbfastDensity',
  ...Object.keys(LOOK_ATTRS).map(k=>'nzbfast'+k), ...Object.keys(LOOK_COLORS).map(k=>'nzbfast'+k)];
// The two older boolean flags spell the same thing under different
// names, and they are what `applyDensity` actually reads to put
// `compact` and `dense` on the body. Left out of the list above, Reset
// Appearance cleared `uiCompact` and not `uiDense`, so factory defaults
// came back as the dense grid without the compact spacing it is built
// to sit on, and an exported Dense look arrived somewhere else as
// neither (review sweep 7, M8). Everything that owns the whole look -
// export, import, reset - drives off LOOK_ALL.
const LOOK_FLAGS = ['uiCompact','uiDense'];
const LOOK_ALL = LOOK_KEYS.concat(LOOK_FLAGS);

function setLook(key, value){
  // Any look write can move the user off a preset, so the indicator is
  // refreshed from here rather than from each individual control.
  setTimeout(renderPresetState, 0);
  const r=document.documentElement, attr=LOOK_ATTRS[key];
  if(key==='Density'){
    if(value==='comfortable'){ localStorage.removeItem('nzbfastDensity'); r.removeAttribute('data-density'); }
    else { localStorage.setItem('nzbfastDensity', value); r.setAttribute('data-density', value); }
    // Keep the older boolean in step: the per-card ▤ override reads it.
    localStorage.uiCompact = value==='compact' ? '1' : '0';
    applyDensity();
  } else if(value){ localStorage.setItem('nzbfast'+key, value); r.setAttribute('data-'+attr, value); }
  else { localStorage.removeItem('nzbfast'+key); r.removeAttribute('data-'+attr); }
  if(key==='Palette') paletteSwatch();
  // The CSS half of Movement is the attribute set just above; this is the
  // other half, and without it the glide and the speed tween carried on
  // until the page was reloaded (GH #87).
  if(key==='Motion') applyMotion();
  // Charts read their colours through css(), so they must be redrawn to
  // pick up a new palette - and a shape or spacing change resizes them.
  // Via redrawCanvases so the usage chart is included; it used to be left
  // on the old palette here.
  redrawCanvases();
  updateContrastReport();
}
function setLookColor(which, value){
  const r=document.documentElement;
  if(!/^#[0-9a-f]{6}$/i.test(value||'')) return;
  localStorage.setItem('nzbfast'+which, value);
  r.style.setProperty(LOOK_COLORS[which], value);
  r.setAttribute('data-'+which,'1');
  // A custom background is what the page now paints, so it is what the
  // chrome around it must paint too.
  if(which==='userbg') syncThemeColor();
  updateContrastReport(); drawAllCharts(0);
}
function clearLookColors(){
  const r=document.documentElement;
  for(const k of Object.keys(LOOK_COLORS)){
    localStorage.removeItem('nzbfast'+k);
    r.style.removeProperty(LOOK_COLORS[k]);
    r.removeAttribute('data-'+k);
  }
  syncThemeColor();
  loadLookControls(); updateContrastReport(); drawAllCharts(0);
}
function paletteSwatch(){
  const el=document.getElementById('paletteSwatch'); if(!el) return;
  el.replaceChildren();
  // Pure preview of the colours the charts will use: the select beside it
  // already names the palette, so these are decoration and stay out of
  // the accessibility tree rather than reading as six blank items.
  el.setAttribute('aria-hidden','true');
  for(let i=0;i<6;i++){
    const d=document.createElement('i');
    d.style.cssText='width:14px;height:14px;border-radius:var(--radius-sm);display:inline-block;background:'+css('--p'+i);
    el.appendChild(d);
  }
}
// Reflect what is stored, so the card always shows the truth.
function loadLookControls(){
  const g=id=>document.getElementById(id);
  if(g('s_density')) g('s_density').value=localStorage.nzbfastDensity||'comfortable';
  if(g('s_speedpos')) g('s_speedpos').value=speedPos();
  if(g('s_fillgaps')) g('s_fillgaps').checked=layoutPrefs().balance===true;
  for(const [key,attr] of Object.entries(LOOK_ATTRS)){
    const el=g('s_'+attr); if(el) el.value=localStorage.getItem('nzbfast'+key)||'';
  }
  for(const k of Object.keys(LOOK_COLORS)){
    const el=g('s_'+k); if(!el) continue;
    const v=localStorage.getItem('nzbfast'+k);
    // A colour input cannot show "unset", so an untouched one shows what
    // the theme is currently using - which is what it would set anyway.
    el.value = v || cssColor(k==='userbg'?'--bg':k==='usersurface'?'--surface':'--fg') || '#000000';
  }
  paletteSwatch();
}
function exportLook(){
  const look={};
  for(const k of LOOK_ALL) if(localStorage.getItem(k)!==null) look[k]=localStorage.getItem(k);
  // v2 carries the density flags. A v1 file could not describe them, so
  // it imports as the shipped spacing rather than as whatever the
  // receiving browser happened to be set to.
  const blob={nzbfast:'appearance', v:2, look, layout:localStorage.layoutPrefs||null};
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(blob,null,1)],{type:'application/json'}));
  a.download='nzbfast-appearance.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 5000);
}
async function importLook(input){
  const f=input.files&&input.files[0]; input.value='';
  if(!f) return;
  try{
    const j=JSON.parse(await f.text());
    if(j.nzbfast!=='appearance') throw new Error('shape');
    // Only keys we own are written back: an imported file must not be
    // able to set arbitrary localStorage on this origin.
    for(const k of LOOK_ALL) localStorage.removeItem(k);
    // An imported look is not one of our presets. Left behind, the two
    // keys make Settings claim a preset the file never named.
    localStorage.removeItem('nzbfastPreset'); localStorage.removeItem('nzbfastPresetSig');
    for(const [k,v] of Object.entries(j.look||{}))
      if(LOOK_ALL.includes(k) && typeof v==='string' && v.length<64) localStorage.setItem(k,v);
    // A file that names no layout describes the shipped one, so the
    // receiving browser's own arrangement goes with it. Skipping the
    // write instead left the recipient's cards under the sender's
    // palette - a hybrid the file never described (review sweep 7, M8).
    if(typeof j.layout==='string') localStorage.layoutPrefs=j.layout;
    else localStorage.removeItem('layoutPrefs');
    toast(t2('toast.lookimported','Appearance loaded. Reloading…'));
    setTimeout(()=>location.reload(), 600);
  }catch(_){ toast(t2('toast.looknotours',"That file isn't an nzbfast appearance file."), true); }
}
function resetAppearance(){
  setTheme('auto'); setAccent(''); setFontScale(100);
  for(const k of LOOK_ALL) localStorage.removeItem(k);
  localStorage.removeItem('layoutPrefs');
  // The preset identity goes with the look it named. Left behind, the
  // fingerprint no longer matches anything and factory defaults read
  // back as "Dense (modified)" (review sweep 6, N10).
  localStorage.removeItem('nzbfastPreset'); localStorage.removeItem('nzbfastPresetSig');
  toast(t2('toast.lookreset','Appearance reset to defaults.'));
  setTimeout(()=>location.reload(), 500);
}
// `t` is taken as a local in places above; this alias keeps the helper
// reachable from them without shadowing surprises.
const t2=(k,d,v)=>t(k,d,v);
// Measure the pairs a reader actually has to read, and say which fail.
function updateContrastReport(){
  const box=document.getElementById('contrastReport');
  if(!box) return;
  const bg=cssColor('--bg'), card=cssColor('--surface');
  const pairs=[
    ['--fg',bg,t('set.look.p.body','body text')],
    ['--dim',bg,t('set.look.p.dim','secondary text')],
    ['--acc',card,t('set.look.p.acc','links and buttons')],
    ['--ok',card,t('set.look.p.ok','success text')],
    ['--warn',card,t('set.look.p.warn','warning text')],
    ['--bad',card,t('set.look.p.bad','error text')],
  ];
  const rows=pairs.map(([v,against,label])=>{
    const c=cssColor(v);
    if(!c||!against) return '';
    const r=contrastRatio(c,against);
    // 4.5:1 is the WCAG AA floor for body-size text; 7:1 is AAA.
    const cls=r>=4.5?'ok':(r>=3?'warn':'bad');
    const verdict=r>=7?t('set.look.aaa','excellent'):r>=4.5?t('set.look.aa','fine')
      :r>=3?t('set.look.large','only readable at large sizes'):t('set.look.fail','too low to read');
    return `<div style="display:flex;gap:8px;align-items:center;margin:2px 0">
      <span aria-hidden="true" style="display:inline-block;width:11px;height:11px;border-radius:var(--radius-sm);background:${c};border:1px solid var(--line)"></span>
      <span style="min-width:150px">${esc(label)}</span>
      <span class="${cls}" style="font-variant-numeric:tabular-nums">${r.toFixed(1)}:1</span>
      <span class="dim">${esc(verdict)}</span></div>`;
  }).join('');
  const worst=Math.min(...pairs.map(([v,against])=>{
    const c=cssColor(v); return (c&&against)?contrastRatio(c,against):99;
  }));
  const warn=document.getElementById('accentWarn');
  if(warn){
    const a=cssColor('--acc');
    const ar=(a&&card)?contrastRatio(a,card):99;
    warn.textContent=ar<4.5?t('set.look.accent.warn','hard to read on this background'):'';
    warn.className=ar<4.5?'bad':'';
  }
  box.innerHTML=rows+(worst<4.5
    ? `<div class="warn u-mt-6px">${esc(t('set.look.somefail','Some text on this setting falls below the readable minimum. Pick a different accent, or switch theme.'))}</div>`
    : `<div class="ok u-mt-6px">${esc(t('set.look.allpass','Every pair clears the readable minimum.'))}</div>`);
}
// Reflect the stored values into the controls when Settings first opens.
function initAppearanceControls(){
  const th=localStorage.getItem('nzbfastTheme')||'auto';
  const t1=document.getElementById('s_theme'); if(t1) t1.value=th;
  const acc=localStorage.getItem('nzbfastAccent');
  const ai=document.getElementById('s_accent');
  if(ai) ai.value=(acc&&/^#[0-9a-f]{6}$/i.test(acc))?acc:(cssColor('--acc')||'#4da3ff');
  const f=Math.round((parseFloat(localStorage.getItem('nzbfastFontScale'))||1)*100);
  const fs=document.getElementById('s_fontscale'); if(fs) fs.value=f;
  const fp=document.getElementById('fontPct'); if(fp) fp.textContent=f+'%';
  updateContrastReport();
  // Opening Settings is the manager's cue to redraw: a card may have
  // been hidden or compacted from the dashboard since it was last built.
  renderCardMgr();
}
