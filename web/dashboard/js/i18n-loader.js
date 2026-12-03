// ---- i18n loader: last, so every render helper above already exists.
// English needs no catalogue; other locales fetch theirs (embedded in
// the binary, so this is a local round-trip) and re-apply the static
// markup plus the one-shot renders that may have painted English first.
// The per-tick renders (queue, tiles, providers…) pick t() up on their
// next pass within a second or two.
injectHelp();
// §U9: the wall pill, named from live config rather than hardcoded.
// /wall is two surfaces in one - the poster grid over the local index,
// and the table you search and grab from, which asks your third-party
// indexer accounts and the spots your servers carry. Only the first
// goes away with the built-in indexer, so the pill goes away only when
// there is no second; and when it stays it has to stop saying "wall",
// because the wall is exactly the half that went. It is not merely that
// there is no local index to lay out - wall.html forces `view` to
// 'releases' whenever the built-in indexer is off, spots or no spots,
// so the poster grid is not on the page to be named.
//
// Spots used to buy the pill its old name back on the argument that
// they are promoted into the release index. They are, and that is why
// the pill survives on spots alone - but what they fill is the table,
// not the wall, so they get the same search-and-grab name the indexer
// accounts do.
//
// The stamped tokens this reads are the daemon's live answer at page
// render (ui_shell_state), and flipping the built-in indexer reloads
// the page, so there is no third state where the name and the config
// disagree. Runs before the catalogue fetch below, and again after, so
// a non-English page relabels too.
function idxNavPill(){
  const a=document.getElementById('navWall');
  if(!a || IDX_ON || !(IDX_COUNT||SPOT_ON)) return;
  const lbl=document.getElementById('navWallLbl');
  if(lbl){ lbl.textContent=t('hdr.find','find'); lbl.removeAttribute('data-i18n'); }
  const tip=t('hdr.find.title','Search for releases and grab them');
  a.title=tip; a.setAttribute('data-i18n-title','hdr.find.title');
}
idxNavPill();
if(LOCALE!=='en'){
  document.documentElement.lang=LOCALE;
  // RTL: stamped synchronously during initial script execution, so the
  // first paint is already mirrored (no LTR flash). Canvas charts stay
  // LTR by design - see the [dir=rtl] notes in the stylesheet.
  if(IS_RTL) document.documentElement.dir='rtl';
  fetch('/i18n/'+LOCALE+'.json').then(r=>r.ok?r.json():{}).then(d=>{
    I18N=d||{};
    applyI18n();
    // §6 layout tooltips + Hidden bar were built before the catalogue
    // arrived - rebuild the translated bits. Both attributes, not just
    // the tooltip: every one of these controls set aria-label from its
    // English title at creation, and a re-stamp that only touches .title
    // leaves a screen reader announcing English on a translated page.
    const restamp=(sel,txt)=>document.querySelectorAll(sel).forEach(el=>{ el.title=txt; el.setAttribute('aria-label',txt); });
    restamp('.draghandle', t('layout.drag.title','move this card: drag it, or press the up and down arrow keys'));
    restamp('.carddense', t('layout.dense.title','compact this card: same figures, less space'));
    restamp('.cardhide', t('layout.hide.title','hide this card: bring it back from the Hidden bar at the bottom, or Settings → Interface → Reset layout'));
    restamp('.chgrip', t('chart.resize','Drag to make this chart taller or shorter'));
    restamp('.cardgrip[data-wired]', t('card.grip','Drag to make this list shorter or taller'));
    // Every card ? that carries a compound tooltip (row hint + manual
    // line) has no data-i18n-title for applyI18n to follow, so each is
    // rebuilt the way injectHelp composed it, off the same map.
    for(const [card,hint] of Object.entries(helpHints()))
      restamp('#'+card+' h3 a.hlp', hint+'\n'+t('hlp.title','Open the manual for this section'));
    colRelabel();   // table headings were named before the catalogue landed
    // Both of these are built entirely in JS, so the data-i18n pass
    // above reaches nothing in them. A rebuild restamps every title AND
    // every aria-label at once, which is what the per-selector restamps
    // above have to do by hand for the card tools.
    layoutModeSync();   // §6d: the Settings toggle's label + tooltip are JS-stamped
    installSync();      // its Safari hint is JS-stamped for the same reason
    renderHiddenBar();
    renderCardMgr();
    renderSndEvents(); fillVoices(); checkWelcome(); idxNavPill();
    // (The 📖 pill + ? links are already locale-aware via injectHelp/manualUrl.)
    // refreshWatchStatus too, not just loadWatchlist: the "Given up on"
    // list is built inside it, so without this it sat in English until
    // the 15 s poll came round.
    pollIdxStats(); loadWatchlist(); refreshWatchStatus(); loadBenchHist(); refreshUsage(); loadSetup();
    if(inSettings) loadSettings();
    tick();
    // Last: if we got here from a language change, go back to the control.
    // After the catalogue has applied, so the row is already translated.
    restoreAfterLangChange();
  }).catch(()=>{});
}
// The i18n block above only runs when a catalogue is fetched; English is
// the inline source language and loads none, so switching TO English would
// otherwise never restore. Call it here too - the marker is one-shot, so
// whichever path runs first wins and the other is a no-op.
setTimeout(restoreAfterLangChange, 0);
