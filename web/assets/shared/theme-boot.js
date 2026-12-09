"use strict";
// Appearance, applied BEFORE first paint. This has to be an inline script
// in <head>: running it from the page's main script at the end of <body>
// means the page paints with the default dark palette first, and a
// light-theme user sees a dark flash on every load.
//
// Deliberately tiny and defensive - it runs before anything else exists,
// so it cannot call helpers, and a corrupt localStorage value must not
// stop the page loading.
/**
 * Classic-script global this file installs for the page modules.
 * @typedef {Window & typeof globalThis & {nzbfastSyncThemeColor: () => void}} NzbThemeWindow
 */
(function(){
  try{
    var r=document.documentElement;
    var m=localStorage.getItem('nzbfastTheme');
    // "auto" (or absent) means no attribute, leaving prefers-color-scheme
    // in charge.
    if(m&&m!=='auto') r.setAttribute('data-theme',m);
    var a=localStorage.getItem('nzbfastAccent');
    // Only a literal #rrggbb is honoured: this value reaches a CSS custom
    // property, so anything else stays out of the stylesheet.
    if(a&&/^#[0-9a-f]{6}$/i.test(a)){
      r.style.setProperty('--user-acc',a);
      r.setAttribute('data-accent','1');
    }
    // Interface scale. This drives `zoom` (see --ui-zoom below), NOT the
    // root font-size: every size on these pages is in px, so scaling the
    // root scaled nothing at all and the slider had never once moved a
    // pixel - it wrote its value, redrew its own "140%" label, and the
    // page stayed exactly as it was (reported by a tester 2 Aug 2026,
    // who reasonably read it as a container quirk). Keep the stored key
    // and its 0.8-1.4 range so an existing setting starts working rather
    // than resetting.
    var f=parseFloat(localStorage.getItem('nzbfastFontScale'));
    if(f>=0.8&&f<=1.4) r.style.setProperty('--ui-zoom',String(f));
    // §Stage6 appearance layers. Same reasoning as the theme: applied
    // before first paint, so nobody watches the page change shape after
    // it has already drawn. Each value is checked against a fixed list,
    // because it reaches a CSS attribute selector.
    var L={corners:['square','round'],border:['faint','strong'],
           palette:['cb','warm'],motion:['full','none'],font:['readable','mono']};
    for(var k in L){
      var v=localStorage.getItem('nzbfast'+k[0].toUpperCase()+k.slice(1));
      if(v&&L[k].indexOf(v)>=0) r.setAttribute('data-'+k,v);
    }
    // Custom colours, literal #rrggbb only - these reach custom properties.
    var C={userbg:'--user-bg',usersurface:'--user-surface',userfg:'--user-fg'};
    for(var a in C){
      var cv=localStorage.getItem('nzbfast'+a);
      if(cv&&/^#[0-9a-f]{6}$/i.test(cv)){ r.style.setProperty(C[a],cv); r.setAttribute('data-'+a,'1'); }
    }
    var d=localStorage.getItem('nzbfastDensity');
    // "compact" was a choice once; it is gone, so a stored one reads as the default.
    if(d==='spacious') r.setAttribute('data-density',d);
  }catch(e){/* private mode, or a corrupt value: keep the defaults */}
})();

// The browser paints its OWN chrome from <meta name="theme-color">: the
// title bar of an installed window, the strip a window-controls-overlay
// install leaves beside the buttons, the address bar on Android, the
// status bar on iOS. Each page carries a media-scoped PAIR of those tags,
// which follows the OS preference and nothing else - right for "Auto",
// wrong for everybody who chose. A light-theme user on a dark OS got a
// near-black bar welded to the top of a near-white page, which is the
// exact seam those tags exist to remove.
//
// A meta tag takes no custom property and no media variant beyond the one
// query it already uses, so the fix is to OVERWRITE both tags with the
// colour the page is actually about to paint, stashing what was there so
// going back to Auto restores the pair exactly. Nothing is removed: with
// JS off, or on a page that never calls this, the media pair is still the
// markup, still correct for Auto, and still better than white.
//
// Lives here rather than in either page because the wall carries the same
// pair for the same reason. The 16 manuals share this snippet too and
// declare no such tag; there the query matches nothing and this is a
// no-op.
//
// The colours are literals for the same reason the tags are: this runs
// before the <style> below has been parsed, so there is no computed --bg
// to read yet. They ARE the palette's --bg - move them when it moves.
/** @type {NzbThemeWindow} */ (window).nzbfastSyncThemeColor = function(){
  var THEME_BG = {light:'#eef0f5', dark:'#0e1014', contrast:'#000000'};
  var tags = document.querySelectorAll('meta[name="theme-color"]');
  if(!tags.length) return;
  var c = null;
  try{
    // A user's own background outranks the theme's, exactly as the
    // [data-userbg] rule below outranks the theme's --bg. Same literal
    // #rrggbb test as everywhere else: this value reaches a colour.
    var ub = localStorage.getItem('nzbfastuserbg');
    if(ub && /^#[0-9a-f]{6}$/i.test(ub)) c = ub;
  }catch(e){/* private mode: fall through to the theme */}
  if(!c) c = THEME_BG[document.documentElement.getAttribute('data-theme')] || null;
  for(var i=0;i<tags.length;i++){
    var t = /** @type {HTMLMetaElement} */ (tags[i]);
    if(c){ if(t.dataset.auto===undefined) t.dataset.auto = t.content; t.content = c; }
    else if(t.dataset.auto!==undefined){ t.content = t.dataset.auto; delete t.dataset.auto; }
  }
};
/** @type {NzbThemeWindow} */ (window).nzbfastSyncThemeColor();
