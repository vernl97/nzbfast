/* Grow-only widths: why nothing next to a live readout moves.
 *
 * THE LOGIC OF THE SHIFTS. A container that sizes itself to its content
 * (an inline-flex pill, a flex item, a table column) is exactly as wide as
 * its current text. The text is live - a speed, a count, a clock, a status
 * word - so every time it gets longer or shorter ("9" -> "10", "Pause" ->
 * "Resume", "stalled" -> "17m 0s") the container resizes and everything
 * after it in the row is shoved sideways. CSS cannot say "as wide as the
 * widest value I will ever show" because it cannot know the values; the
 * per-site min-widths elsewhere in the sheet are guesses at it, and every
 * new readout needs its own guess.
 *
 * THE FIX, ONCE. Watch for text that changes and remember the widest
 * width each affected element has reached; never let it shrink below that
 * (min-width, in px). A readout then settles at its widest value and stays
 * put. It can still GROW (a value longer than any seen so far), once, and
 * then it never moves again.
 *
 * What it deliberately leaves alone:
 *  - block-level text that fills its line (nothing beside it to shove);
 *  - anything with overflow clipping / ellipsis (its width is its parent's);
 *  - flex-grow items (they absorb the slack by design);
 *  - long prose (> MAXLEN chars): sentences reflow, they are not readouts;
 *  - fixed/absolute overlays, form fields, canvases.
 * The memory is dropped when the layout genuinely changes (window resize,
 * zoom/density/language class flips), so a narrower viewport can shrink
 * things again.
 */
(function(){
  if(typeof document==='undefined'||typeof MutationObserver==='undefined') return;
  var MAXLEN=28, CAP=250;
  var tracked=new Map();            // element -> widest width seen (px)
  var pending=new Set(), raf=0;

  function pick(n){
    var e=n&&n.nodeType===3?n.parentElement:n;
    while(e&&e!==document.body&&e.nodeType===1){
      if(getComputedStyle(e).display==='inline'){ e=e.parentElement; continue; }
      return e;
    }
    return null;
  }
  function eligible(e,cs){
    if(!e||e===document.body||e===document.documentElement) return false;
    if(e.textContent.length>MAXLEN||!e.textContent.trim()) return false;
    if(e.closest('input,textarea,select,canvas,svg,[contenteditable],#toast,#tip,#ctxmenu,[hidden]')) return false;
    var pos=cs.position;
    if(pos==='fixed'||pos==='absolute') return false;
    if(cs.overflowX!=='visible'||cs.textOverflow==='ellipsis') return false;
    if(parseFloat(cs.flexGrow)>0) return false;
    var d=cs.display;
    if(d==='none'||d==='contents') return false;
    if(d.indexOf('inline')===0||d==='table-cell') return true;
    // A block is only a readout when it is an item in a flex/grid row.
    var p=e.parentElement; if(!p) return false;
    var pd=getComputedStyle(p).display;
    return pd.indexOf('flex')>=0||pd.indexOf('grid')>=0;
  }
  function flush(){
    raf=0;
    var n=0, list=Array.from(pending); pending.clear();
    for(var i=0;i<list.length&&n<CAP;i++){
      var e=list[i];
      if(!e.isConnected) continue;
      var cs=getComputedStyle(e);
      if(!eligible(e,cs)) continue;
      n++;
      var w=e.getBoundingClientRect().width;
      if(!(w>0)) continue;
      var seen=tracked.get(e)||0;
      if(w>seen+0.5){ tracked.set(e,w); e.style.minWidth=Math.ceil(w)+'px'; }
    }
  }
  function queue(n){
    var e=pick(n); if(!e) return;
    pending.add(e);
    if(!raf) raf=requestAnimationFrame(flush);
  }
  function reset(){
    tracked.forEach(function(_,e){ if(e.isConnected) e.style.minWidth=''; });
    tracked.clear();
  }

  var mo=new MutationObserver(function(muts){
    for(var i=0;i<muts.length;i++){
      var m=muts[i];
      if(m.type==='characterData') queue(m.target);
      else if(m.type==='childList'){
        // a node replaced inside a container: the container is the readout
        if(m.target.nodeType===1) queue(m.target);
      }
    }
  });
  function start(){
    mo.observe(document.body,{subtree:true,childList:true,characterData:true});
    // Layout genuinely changed: forget what we remembered.
    var t=0;
    window.addEventListener('resize',function(){ clearTimeout(t); t=setTimeout(reset,250); });
    new MutationObserver(reset).observe(document.documentElement,{attributes:true,attributeFilter:['lang','dir']});
    // Density flips change every font size; other body classes (paused,
    // speed-in-bar...) are state, not layout, and must NOT reset anything.
    var dense=document.body.classList.contains('dense');
    new MutationObserver(function(){
      var d=document.body.classList.contains('dense');
      if(d!==dense){ dense=d; reset(); }
    }).observe(document.body,{attributes:true,attributeFilter:['class']});
  }
  if(document.body) start(); else document.addEventListener('DOMContentLoaded',start);
})();
