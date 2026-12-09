// Declarative event dispatcher for static & dynamic dashboard controls (strict CSP).
import { signOut } from '../shared/signout.js';
import { saveSndPrefs, sndPrefs } from '../shared/sound.js';
import { clearHistDone, clearHistFailed, clearQueue, delHist, delHistFiles, dismissDeleteKept, dismissHistUpgraded, dlNzb, forceJob, giveupReset, hBulkDelete, hBulkDeleteFiles, hBulkRetry, jobReport, movePaceChanged, openDefer, openQueueRow, openWhySlow, plexForget, plexLink, qBulk, qBulkCat, qBulkDelete, qBulkDeleteFiles, qBulkPrio, qDelFiles, qMove, qOp, retryDeleteKept, retryJob, retryMove, saveQueueNow, selAllToggle, selClear, selModeToggle, selToggle, setPrio, stopJob, unlockJob } from './queue-actions.js';
import { addListSrc, addWatchRow, delWatchFailed, listSyncNow, lsrcMode, saveInterests, saveListSrc, saveWatchlist, watchCheckNow, watchFrom, wlKind } from './watchlist.js';
import { clearLookColors, exportLook, importLook, jfFold, promoteFile, resetAppearance, restartDaemon, setAccent, setFontScale, setLook, setLookColor, setTheme, stopDaemon } from './appearance.js';
import { busyMenu, busyMoreMenu, moreMenu, navMenu, qShowMore, queueMenu, setHeroHist, setQSearch, setUnitMode, tick, toggleIdxPaused } from './charts.js';
import { _set_lastProvSort, api, appOpenHref, cancelFinish, closeHelp, dismissAppNotice, durNoticeClear, keyCancel, keySubmit, keyToggleShow, openApiCopy, openApiDone, openApiFix, openApiHush, reenterKey, setLimit, t, tErr, toggleOffline, togglePause } from './core.js';
import { doSearch, grab, landOnServer, renderSearch, scanNow, setBrowseArt, setIdxPaused, setIndexEnabled } from './indexer-logs.js';
import { applyConns, divWithOff, loadBenchHist, runBench, runDiv, runLadder, runLadderAll, sortServersBySpeed } from './ladder.js';
import { adCancel, adDest, adOk, applyDropLayout, nzbModalClose, nzbModalPick, nzbModalSubmit, previewDrop, previewSnd, setErrPopup, setNotify, setSounds, setSpeedMode, toast, toggleSounds, ttsTest } from './upload.js';
import { applyChipColor, applyHistColor, cardStack, doInstall, hdrSpeedMenu, hideCard, resetLayout, setCleanTitle, setDenseBalance, setFootSys, setHistExpanded, setLayoutEdit, setSpeedPos, toggleLayoutEdit, toggleSparkPeek, toggleSpeedPos } from './layout.js';
import { askCancel, askOk, browseDir, cancelLadder, cardMove, cardResize, changeCat, closeMenu, cuClose, cuCopy, dismissSysAlert, dismissSysNote, exportLog, fsChoose, fsClose, fsGo, fsNewFolder, fsPick, fsUp, fuClose, fuCopy, gbAddMatching, gbCat, gbClose, gbDetail, gbJump, gbLoad, gbRefresh, gbResample, gbSortBy, gbToggle, gbTyped, histMenu, impCancel, impOk, openGroupBrowser, openItem, openQualityDetails, qPrioMenu, qRowMenu, queueCat, refreshLog, renderLog, shClose } from './modals.js';
import { altHunt, altPick, altSwitch, copyFailDetail, dismissDivNudge, eatUnpack, findAnother, histShowMore, insureJob, setHistFilter, setHistSearch, toggleHistRow } from './history.js';
import { pvClose, pvError, pvHandoff, pvOpen, pvSeeking } from './preview.js';
import { reholdJob, togglePipeCard, unforceJobs } from './queue.js';
import { clearSearchLog, compactIndex, evictNow, evictToggles, healCheck, healStart, previewEvict, refreshAllMeta, refreshCorrConfirm, refreshPredb, refreshPredbCorr, refreshScoreboard, refreshSearchLog, saveEvictKinds, saveScoreboardCats, sbCatCost, sbToggles, shrinkIndex, startPredbSeed, wipeIndex } from './diagnostics.js';
import { benchWarm, blockRefilled, carryWithOff, delServer, editServer, groupSuggest, groupSuggestRender, importServers, measureCarry, paidSuggest, revealServerPass, testAllServers, testServer, testServerRow, toggleServer } from './servers.js';
import { applyPreset, applyRole, copyStartUrl, goSetting, omdbSignup, pickRole, roleTick, saveSetupLine, showAllCards, skipSetupLine } from './setup.js';
import { addArrRow, addCatFileRow, addCatRow, addFeedRow, addIdxRow, addNotifyRow, addSchedRow, addSmartRow, arrKindChanged, catFileCheck, catSlugEcho, idxKindChanged, notifyKindChanged, previewFeed, saveArr, saveCatFiles, saveCats, saveFeeds, saveIdx, saveNotify, saveSmart, schedActChanged, stageSchedule, testFeed, testIdx, testNotify } from './settings-lists.js';
import { _set_SRV_DIRTY, backupDownload, backupRestore, checkUpdateNow, discardAll, goDash, histCleanToggle, jumpToUpdates, landOnRow, markListDirty, newApiKey, newNzbKey, renameExample, renameToggles, renderSaveBar, saveAll, saveKey, savePrefQuality, saveWebPassword, setCfg, setEssentialMode, setGoGroup, setHistAge, setLang, setSearch, setView, showApiKey, showNzbKey, signOutEverywhere } from './settings.js';
/** @type {Record<string, Record<string, Function>>} */
const STATIC_HANDLERS = {};
function regStatic(ev, id, fn){ (STATIC_HANDLERS[ev] ||= Object.create(null))[id] = fn; }
regStatic("click", "nav-menu", function(event){ return navMenu(event) });
regStatic("click", "nav-downloads", function(event){ return goDash('overview') });
regStatic("click", "nav-system", function(event){ return goDash('system') });
regStatic("click", "nav-settings", function(event){ return setView('settings') });
regStatic("click", "sign-out", function(event){ return signOut() });
regStatic("change", "set-speed-limit", function(event){ setLimit(this.value) });
regStatic("click", "toggle-indexer-paused", function(event){ toggleIdxPaused() });
regStatic("contextmenu", "speed-menu", function(event){ return hdrSpeedMenu(event) });
regStatic("click", "toggle-spark-peek", function(event){ toggleSparkPeek() });
regStatic("keydown", "toggle-spark-peek-key", function(event){ if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleSparkPeek();} });
regStatic("click", "toggle-pause", function(event){ togglePause() });
regStatic("click", "queue-menu", function(event){ queueMenu(event) });
regStatic("click", "layout-edit-on", function(event){ setLayoutEdit(true) });
regStatic("click", "toggle-sounds", function(event){ toggleSounds() });
regStatic("click", "more-menu", function(event){ return moreMenu(event) });
regStatic("click", "toggle-offline", function(event){ toggleOffline() });
regStatic("click", "app-open", function(event){ return appOpenHref(this) });
regStatic("click", "dismiss-app-notice", function(event){ dismissAppNotice() });
regStatic("click", "preset-classic", function(event){ applyPreset('classic') });
regStatic("click", "preset-full", function(event){ applyPreset('full') });
regStatic("click", "preset-dense", function(event){ applyPreset('dense') });
regStatic("click", "show-all-cards", function(event){ showAllCards() });
regStatic("click", "toggle-speed-pos", function(event){ toggleSpeedPos() });
regStatic("click", "reset-layout", function(event){ resetLayout() });
regStatic("click", "layout-edit-off", function(event){ setLayoutEdit(false) });
regStatic("input", "queue-search", function(event){ setQSearch(this.value) });
regStatic("keydown", "queue-search-clear", function(event){ if(event.key==='Escape'){this.value='';setQSearch('')} });
regStatic("click", "queue-select-mode", function(event){ selModeToggle('q') });
regStatic("click", "clear-queue", function(event){ clearQueue(this) });
regStatic("click", "queue-bulk-pause", function(event){ qBulk('pause') });
regStatic("click", "queue-bulk-resume", function(event){ qBulk('resume') });
regStatic("change", "queue-bulk-priority", function(event){ qBulkPrio(this) });
regStatic("change", "queue-bulk-category", function(event){ qBulkCat(this) });
regStatic("click", "queue-bulk-delete", function(event){ qBulkDelete() });
regStatic("click", "queue-bulk-delete-files", function(event){ qBulkDeleteFiles() });
regStatic("click", "queue-select-none", function(event){ selClear('q') });
regStatic("click", "queue-select-all", function(event){ selAllToggle('q') });
regStatic("input", "history-search", function(event){ setHistSearch(this.value) });
regStatic("keydown", "history-search-clear", function(event){ if(event.key==='Escape'){this.value='';setHistSearch('')} });
regStatic("click", "history-select-mode", function(event){ selModeToggle('h') });
regStatic("click", "history-clear-done", function(event){ clearHistDone(this) });
regStatic("click", "history-clear-failed", function(event){ clearHistFailed(this) });
regStatic("click", "history-bulk-retry", function(event){ hBulkRetry() });
regStatic("click", "history-bulk-delete", function(event){ hBulkDelete() });
regStatic("click", "history-bulk-delete-files", function(event){ hBulkDeleteFiles() });
regStatic("click", "history-select-none", function(event){ selClear('h') });
regStatic("click", "history-select-all", function(event){ selAllToggle('h') });
regStatic("keydown", "search-enter", function(event){ if(event.key==='Enter')doSearch() });
regStatic("change", "search-change", function(event){ renderSearch() });
regStatic("click", "search-submit", function(event){ doSearch(this) });
regStatic("change", "browse-art", function(event){ setBrowseArt(this.checked) });
regStatic("click", "watch-check-now", function(event){ watchCheckNow(this) });
regStatic("click", "add-list-rss", function(event){ addListSrc('rss') });
regStatic("click", "add-list-account", function(event){ addListSrc('account') });
regStatic("click", "list-sync-now", function(event){ listSyncNow(this) });
regStatic("click", "save-list-source", function(event){ saveListSrc(this) });
regStatic("click", "add-watch-tv", function(event){ addWatchRow('tv') });
regStatic("click", "add-watch-movie", function(event){ addWatchRow('movie') });
regStatic("click", "save-watchlist", function(event){ saveWatchlist(this) });
regStatic("change", "cfg-watchlist-external", function(event){ setCfg('watchlist_external',this.checked?1:0) });
regStatic("change", "cfg-watchlist-instant", function(event){ setCfg('watchlist_instant',this.checked?1:0) });
regStatic("change", "cfg-watchlist-instant-max", function(event){ setCfg('watchlist_instant_max',this.value) });
regStatic("change", "cfg-bench-interval", function(event){ const s=this;api('config',`&name=bench_interval&value=${s.value}`).then(j=>{toast(j.error?tErr(j.error):t('bench.schedSaved','Benchmark schedule saved.'),!!j.error);if(j.error){s.blur();}loadBenchHist();}) });
regStatic("click", "run-bench", function(event){ runBench(this) });
regStatic("click", "discard-all", function(event){ discardAll() });
regStatic("click", "save-all", function(event){ saveAll(this) });
regStatic("input", "settings-search", function(event){ setSearch(this.value) });
regStatic("keydown", "settings-search-clear", function(event){ if(event.key==='Escape'){this.value='';setSearch('')} });
regStatic("click", "settings-search-reset", function(event){ const q=/** @type {HTMLInputElement} */ (document.getElementById('setQ'));q.value='';setSearch('');q.focus() });
regStatic("change", "cfg-essential-mode", function(event){ setEssentialMode(this.checked) });
regStatic("change", "cfg-theme", function(event){ setTheme(this.value) });
regStatic("input", "cfg-accent", function(event){ setAccent(this.value) });
regStatic("click", "cfg-accent-reset", function(event){ setAccent('') });
regStatic("input", "cfg-font-scale", function(event){ setFontScale(this.value) });
regStatic("click", "cfg-font-scale-reset", function(event){ setFontScale(100) });
regStatic("change", "cfg-look-density", function(event){ setLook('Density',this.value) });
regStatic("change", "cfg-speed-pos", function(event){ setSpeedPos(this.value) });
regStatic("change", "cfg-dense-balance", function(event){ setDenseBalance(this.checked) });
regStatic("change", "cfg-look-corners", function(event){ setLook('Corners',this.value) });
regStatic("change", "cfg-look-border", function(event){ setLook('Border',this.value) });
regStatic("change", "cfg-look-palette", function(event){ setLook('Palette',this.value) });
regStatic("change", "cfg-look-motion", function(event){ setLook('Motion',this.value) });
regStatic("change", "cfg-look-font", function(event){ setLook('Font',this.value) });
regStatic("input", "cfg-look-color-bg", function(event){ setLookColor('userbg',this.value) });
regStatic("input", "cfg-look-color-surface", function(event){ setLookColor('usersurface',this.value) });
regStatic("input", "cfg-look-color-fg", function(event){ setLookColor('userfg',this.value) });
regStatic("click", "cfg-look-colors-reset", function(event){ clearLookColors() });
regStatic("click", "look-export", function(event){ exportLook() });
regStatic("click", "look-import", function(event){ document.getElementById('lookFile').click() });
regStatic("change", "look-import-file", function(event){ importLook(this) });
regStatic("click", "reset-appearance", function(event){ resetAppearance() });
regStatic("click", "server-add", function(event){ editServer(-1) });
regStatic("click", "servers-import", function(event){ importServers(this) });
regStatic("click", "servers-test-all", function(event){ testAllServers(this) });
regStatic("click", "server-test-form", function(event){ testServer(this) });
regStatic("click", "server-form-cancel", function(event){ document.getElementById('srvform').style.display='none';_set_SRV_DIRTY(false);renderSaveBar() });
regStatic("change", "server-group-suggest", function(event){ groupSuggest() });
regStatic("click", "server-reveal-password", function(event){ revealServerPass();return false });
regStatic("input", "server-paid-suggest", function(event){ paidSuggest() });
regStatic("input", "server-group-render", function(event){ groupSuggestRender() });
regStatic("click", "server-block-refilled", function(event){ blockRefilled(this) });
regStatic("change", "server-paid-suggest-change", function(event){ paidSuggest() });
regStatic("click", "server-bench-warm", function(event){ benchWarm(this) });
regStatic("click", "server-measure-carry", function(event){ measureCarry(this) });
regStatic("click", "ladder-run", function(event){ runLadder(this) });
regStatic("click", "ladder-run-all", function(event){ runLadderAll(this) });
regStatic("click", "ladder-cancel", function(event){ cancelLadder(this) });
regStatic("click", "diversity-run", function(event){ runDiv(this) });
regStatic("change", "cfg-speedlimit", function(event){ setCfg('speedlimit',this.value) });
regStatic("change", "cfg-auto-speed", function(event){ setCfg('auto_speed',this.checked?1:0) });
regStatic("change", "cfg-auto-defer", function(event){ setCfg('auto_defer',this.checked?1:0) });
regStatic("change", "cfg-auto-prefetch", function(event){ setCfg('auto_prefetch',this.checked?1:0) });
regStatic("change", "cfg-race-stragglers", function(event){ setCfg('race_stragglers',this.checked?1:0) });
regStatic("change", "cfg-adaptive-timeouts", function(event){ setCfg('adaptive_timeouts',this.checked?1:0) });
regStatic("change", "cfg-line-speed", function(event){ setCfg('line_speed',this.value) });
regStatic("click", "add-schedule-row", function(event){ addSchedRow() });
regStatic("change", "cfg-connections", function(event){ setCfg('connections',this.value) });
regStatic("change", "cfg-line-cap-fleet", function(event){ setCfg('line_cap_fleet',this.value) });
regStatic("change", "cfg-auto-connections", function(event){ setCfg('auto_connections',this.checked?1:0) });
regStatic("change", "cfg-window", function(event){ setCfg('window',this.value) });
regStatic("change", "cfg-decoders", function(event){ setCfg('decoders',this.value) });
regStatic("change", "cfg-verify-mode", function(event){ setCfg('verify_mode',this.value) });
regStatic("change", "cfg-fast-final-check", function(event){ setCfg('fast_final_check',this.checked?1:0) });
regStatic("change", "cfg-fast-par", function(event){ setCfg('fast_par',this.checked?1:0) });
regStatic("change", "cfg-mem-limit", function(event){ setCfg('mem_limit',this.value) });
regStatic("change", "cfg-post-health", function(event){ setCfg('post_health',this.checked?1:0) });
regStatic("change", "cfg-post-health-defer", function(event){ setCfg('post_health_defer',this.checked?1:0) });
regStatic("change", "cfg-post-health-fail", function(event){ setCfg('post_health_fail',this.checked?1:0) });
regStatic("change", "cfg-alt-hold-count", function(event){ setCfg('alt_hold_count',this.value) });
regStatic("change", "cfg-alt-auto-switch", function(event){ setCfg('alt_auto_switch',this.checked?1:0) });
regStatic("change", "cfg-alt-auto-search", function(event){ setCfg('alt_auto_search',this.checked?1:0) });
regStatic("change", "cfg-alt-max-copies", function(event){ setCfg('alt_max_copies',this.value) });
regStatic("change", "cfg-alt-max-extra-bytes", function(event){ setCfg('alt_max_extra_bytes',this.value) });
regStatic("change", "cfg-dupe-action", function(event){ setCfg('dupe_action',this.value) });
regStatic("change", "cfg-dupe-scope", function(event){ setCfg('dupe_scope',this.value) });
regStatic("change", "cfg-failure-link", function(event){ setCfg('failure_link',this.value) });
regStatic("change", "cfg-auto-retry-mins", function(event){ setCfg('auto_retry_mins',this.value) });
regStatic("change", "cfg-server-outage-mins", function(event){ setCfg('server_outage_mins',this.value) });
regStatic("change", "cfg-oracle-route", function(event){ setCfg('oracle_route',this.checked?1:0) });
regStatic("change", "cfg-oracle-sample", function(event){ setCfg('oracle_sample',this.value) });
regStatic("change", "cfg-arr-giveup-threshold", function(event){ setCfg('arr_giveup_threshold',this.value) });
regStatic("click", "add-arr-row", function(event){ addArrRow() });
regStatic("click", "save-arr", function(event){ saveArr(this) });
regStatic("change", "cfg-insurance-cap-gb", function(event){ setCfg('insurance_cap_gb',this.value) });
regStatic("change", "cfg-watchlist-deferred", function(event){ setCfg('watchlist_deferred',this.checked?1:0) });
regStatic("change", "cfg-out-dir", function(event){ setCfg('out_dir',this.value) });
regStatic("click", "browse-out-dir", function(event){ browseDir('out_dir','dir') });
regStatic("change", "cfg-move-completed", function(event){ setCfg('move_completed',this.value) });
regStatic("click", "browse-move-completed", function(event){ browseDir('move_completed','dir') });
regStatic("change", "cfg-write-through", function(event){ setCfg('write_through',this.checked?1:0) });
regStatic("change", "move-pace-change", function(event){ movePaceChanged() });
regStatic("change", "cfg-out-umask", function(event){ setCfg('out_umask',this.value) });
regStatic("change", "cfg-min-free", function(event){ setCfg('min_free',this.value) });
regStatic("change", "cfg-slow-storage-pause", function(event){ setCfg('slow_storage_pause',this.checked?1:0) });
regStatic("change", "cfg-quota", function(event){ setCfg('quota',this.value) });
regStatic("change", "cfg-quota-period", function(event){ setCfg('quota_period',this.value) });
regStatic("change", "cfg-nested-max-depth", function(event){ setCfg('nested_max_depth',this.value) });
regStatic("change", "cfg-watch", function(event){ setCfg('watch',this.value) });
regStatic("click", "browse-watch", function(event){ browseDir('watch','dir') });
regStatic("change", "cfg-watch-interval-secs", function(event){ setCfg('watch_interval_secs',this.value) });
regStatic("change", "cfg-watch-keep-nzb", function(event){ setCfg('watch_keep_nzb',this.checked?1:0) });
regStatic("change", "cfg-watch-recursive", function(event){ setCfg('watch_recursive',this.checked?1:0) });
regStatic("change", "cfg-watch-move-rejected", function(event){ setCfg('watch_move_rejected',this.checked?1:0) });
regStatic("change", "cfg-refeed-nzb", function(event){ setCfg('refeed_nzb',this.checked?1:0) });
regStatic("change", "cfg-script", function(event){ setCfg('script',this.value) });
regStatic("click", "browse-script", function(event){ browseDir('script','file') });
regStatic("change", "cfg-script-timeout-secs", function(event){ setCfg('script_timeout_secs',this.value) });
regStatic("change", "cfg-script-confined", function(event){ setCfg('script_confined',this.checked?1:0) });
regStatic("change", "cfg-pre-queue-script", function(event){ setCfg('pre_queue_script',this.value) });
regStatic("click", "browse-pre-queue-script", function(event){ browseDir('pre_queue_script','file') });
regStatic("change", "cfg-pre-queue-timeout-secs", function(event){ setCfg('pre_queue_timeout_secs',this.value) });
regStatic("change", "cfg-queue-finished-action", function(event){ setCfg('queue_finished_action',this.value) });
regStatic("change", "cfg-queue-finished-script", function(event){ setCfg('queue_finished_script',this.value) });
regStatic("click", "browse-queue-finished-script", function(event){ browseDir('queue_finished_script','file') });
regStatic("change", "cfg-queue-finished-delay-secs", function(event){ setCfg('queue_finished_delay_secs',this.value) });
regStatic("change", "cfg-par-cleanup", function(event){ setCfg('par_cleanup',this.checked?1:0) });
regStatic("change", "cfg-repair-defer-long", function(event){ setCfg('repair_defer_long',this.checked?1:0) });
regStatic("change", "cfg-failed-delete-files", function(event){ setCfg('failed_delete_files',this.checked?1:0) });
regStatic("change", "cfg-skip-samples", function(event){ setCfg('skip_samples',this.checked?1:0) });
regStatic("change", "cfg-rename-junk", function(event){ setCfg('rename_junk',this.checked?1:0) });
regStatic("change", "cfg-rename-media-only", function(event){ setCfg('rename_media_only',this.checked?1:0) });
regStatic("change", "cfg-cleanup-exts", function(event){ setCfg('cleanup_exts',this.value) });
regStatic("change", "cfg-refuse-exts", function(event){ setCfg('refuse_exts',this.value) });
regStatic("change", "cfg-password-prompt", function(event){ setCfg('password_prompt',this.value) });
regStatic("change", "cfg-password-file", function(event){ setCfg('password_file',this.value) });
regStatic("click", "browse-password-file", function(event){ browseDir('password_file','file') });
regStatic("change", "cfg-delete-to-trash", function(event){ setCfg('delete_to_trash',this.checked?1:0) });
regStatic("change", "cfg-cleanup-delete-mode", function(event){ setCfg('cleanup_delete_mode',this.value) });
regStatic("change", "cfg-prefer-external-unrar", function(event){ setCfg('prefer_external_unrar',this.checked?1:0) });
regStatic("change", "cfg-unpack-eat-volumes", function(event){ setCfg('unpack_eat_volumes',this.value) });
regStatic("change", "cfg-auto-rename", function(event){ setCfg('auto_rename',this.checked?1:0);renameToggles() });
regStatic("change", "cfg-rename-resolution", function(event){ setCfg('rename_resolution',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-vcodec", function(event){ setCfg('rename_vcodec',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-acodec", function(event){ setCfg('rename_acodec',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-source", function(event){ setCfg('rename_source',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-group", function(event){ setCfg('rename_group',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-year-parens", function(event){ setCfg('rename_year_parens',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-quality-brackets", function(event){ setCfg('rename_quality_brackets',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-extra-words", function(event){ setCfg('rename_extra_words',this.checked?1:0);renameExample() });
regStatic("change", "cfg-rename-identify", function(event){ setCfg('rename_identify',this.checked?1:0) });
regStatic("change", "cfg-rename-episode-titles", function(event){ setCfg('rename_episode_titles',this.checked?1:0);renameExample() });
regStatic("change", "cfg-identity-lookup", function(event){ setCfg('identity_lookup',this.checked?1:0) });
regStatic("change", "cfg-rename-from-nzb", function(event){ setCfg('rename_from_nzb',this.checked?1:0) });
regStatic("click", "add-cat-file-row", function(event){ addCatFileRow() });
regStatic("click", "save-cat-files", function(event){ saveCatFiles(this) });
regStatic("click", "add-cat-row", function(event){ addCatRow() });
regStatic("click", "save-cats", function(event){ saveCats(this) });
regStatic("click", "add-smart-row", function(event){ addSmartRow() });
regStatic("click", "save-smart", function(event){ saveSmart(this) });
regStatic("change", "cfg-write-manifest", function(event){ setCfg('write_manifest',this.checked?1:0) });
regStatic("click", "browse-heal-dir", function(event){ browseDir(document.getElementById('healDir'),'dir') });
regStatic("click", "heal-check", function(event){ healCheck(this) });
regStatic("change", "cfg-heal-auto", function(event){ setCfg('heal_auto',this.checked?1:0) });
regStatic("change", "cfg-heal-auto-interval-h", function(event){ setCfg('heal_auto_interval_h',this.value) });
regStatic("change", "cfg-heal-auto-max-jobs", function(event){ setCfg('heal_auto_max_jobs',this.value) });
regStatic("change", "cfg-heal-auto-max-bytes", function(event){ setCfg('heal_auto_max_bytes',this.value) });
regStatic("click", "add-indexer-row", function(event){ addIdxRow() });
regStatic("click", "save-indexers", function(event){ saveIdx(this) });
regStatic("click", "add-feed-row", function(event){ addFeedRow() });
regStatic("click", "save-feeds", function(event){ saveFeeds(this) });
regStatic("change", "cfg-index-enabled", function(event){ setIndexEnabled(this) });
regStatic("change", "cfg-index-groups", function(event){ setCfg('index_groups',this.value) });
regStatic("click", "open-group-browser", function(event){ openGroupBrowser() });
regStatic("change", "cfg-group-desc-isc", function(event){ setCfg('group_desc_isc',this.checked?'1':'0') });
regStatic("change", "cfg-index-interval-secs", function(event){ setCfg('index_interval_secs',this.value) });
regStatic("change", "cfg-index-tip-secs", function(event){ setCfg('index_tip_secs',this.value) });
regStatic("change", "cfg-index-scan-par", function(event){ setCfg('index_scan_par',this.value) });
regStatic("change", "cfg-index-backfill", function(event){ setCfg('index_backfill',this.value) });
regStatic("change", "cfg-index-deepen", function(event){ setCfg('index_deepen',this.value) });
regStatic("change", "cfg-index-coverage", function(event){ setCfg('index_coverage',this.checked?1:0) });
regStatic("change", "cfg-index-gapfill", function(event){ setCfg('index_gapfill',this.value) });
regStatic("change", "cfg-index-probe7z", function(event){ setCfg('index_probe7z',this.checked?1:0) });
regStatic("change", "cfg-index-probe7z-budget", function(event){ setCfg('index_probe7z_budget',this.value) });
regStatic("change", "cfg-index-pesto", function(event){ setCfg('index_pesto',this.checked?1:0) });
regStatic("change", "cfg-index-pesto-budget", function(event){ setCfg('index_pesto_budget',this.value) });
regStatic("change", "cfg-index-nzbimport", function(event){ setCfg('index_nzbimport',this.checked?1:0) });
regStatic("change", "cfg-index-nzbimport-budget", function(event){ setCfg('index_nzbimport_budget',this.value) });
regStatic("click", "index-scan-now", function(event){ const d=/** @type {HTMLInputElement} */ (document.getElementById('s_scan_depth'));scanNow(this, +d.value||0) });
regStatic("change", "cfg-index-max-age-secs", function(event){ setCfg('index_max_age_secs',(+this.value||0)*86400) });
regStatic("change", "cfg-index-retention", function(event){ setCfg('index_retention',this.checked?1:0) });
regStatic("change", "cfg-index-pause-on-download", function(event){ setCfg('index_pause_on_download',this.checked?1:0) });
regStatic("change", "cfg-enrich-paused", function(event){ setCfg('enrich_paused',this.checked?1:0) });
regStatic("change", "cfg-index-gates", function(event){ setCfg('index_gates',this.value) });
regStatic("change", "cfg-predb-enabled", function(event){ setCfg('predb_enabled',this.checked?1:0);setTimeout(refreshPredb,400) });
regStatic("change", "cfg-predb-server", function(event){ setCfg('predb_server',this.value) });
regStatic("change", "cfg-predb-channels", function(event){ setCfg('predb_channels',this.value) });
regStatic("change", "cfg-predb-nick", function(event){ setCfg('predb_nick',this.value) });
regStatic("change", "cfg-predb-max-rows", function(event){ setCfg('predb_max_rows',this.value) });
regStatic("change", "cfg-predb-corr-enabled", function(event){ setCfg('predb_corr_enabled',this.checked?1:0);setTimeout(()=>{refreshPredb();refreshPredbCorr()},400) });
regStatic("change", "cfg-predb-corr-auto", function(event){ setCfg('predb_corr_auto',this.checked?1:0) });
regStatic("change", "cfg-predb-seed-days", function(event){ setCfg('predb_seed_days',this.value) });
regStatic("click", "start-predb-seed", function(event){ startPredbSeed() });
regStatic("change", "cfg-corr-confirm-enabled", function(event){ setCfg('corr_confirm_enabled',this.checked?1:0);setTimeout(refreshCorrConfirm,400) });
regStatic("change", "cfg-corr-confirm-source", function(event){ setCfg('corr_confirm_source',this.value);setTimeout(refreshCorrConfirm,400) });
regStatic("change", "cfg-scoreboard-enabled", function(event){ setCfg('scoreboard_enabled',this.checked?1:0);setTimeout(refreshScoreboard,400) });
regStatic("change", "cfg-scoreboard-source", function(event){ setCfg('scoreboard_source',this.value);sbToggles();setTimeout(refreshScoreboard,400) });
regStatic("change", "cfg-scoreboard-url", function(event){ setCfg('scoreboard_url',this.value);setTimeout(refreshScoreboard,400) });
regStatic("change", "cfg-scoreboard-key", function(event){ setCfg('scoreboard_key',this.value);setTimeout(refreshScoreboard,400) });
regStatic("change", "save-scoreboard-cats", function(event){ saveScoreboardCats(this) });
regStatic("change", "cfg-scoreboard-calibrate", function(event){ setCfg('scoreboard_calibrate',this.checked?1:0);sbCatCost() });
regStatic("change", "cfg-omdb-key", function(event){ setCfg('omdb_key',this.value) });
regStatic("click", "omdb-signup", function(event){ omdbSignup(this) });
regStatic("change", "cfg-wall-hide-adult", function(event){ setCfg('wall_hide_adult',this.checked?1:0) });
regStatic("change", "cfg-tmdb-key", function(event){ setCfg('tmdb_key',this.value) });
regStatic("click", "refresh-all-meta", function(event){ refreshAllMeta(this) });
regStatic("change", "save-pref-quality", function(event){ savePrefQuality() });
regStatic("change", "cfg-index-search-log", function(event){ setCfg('index_search_log',this.checked?1:0);setTimeout(refreshSearchLog,400) });
regStatic("click", "clear-search-log", function(event){ clearSearchLog(this) });
regStatic("click", "wipe-index", function(event){ wipeIndex(this) });
regStatic("change", "cfg-spot-enabled", function(event){ setCfg('spot_enabled',this.checked?1:0) });
regStatic("change", "cfg-spot-groups", function(event){ setCfg('spot_groups',this.value) });
regStatic("change", "cfg-spot-backfill", function(event){ setCfg('spot_backfill',this.value) });
regStatic("change", "cfg-spot-deepen", function(event){ setCfg('spot_deepen',this.value) });
regStatic("change", "cfg-spot-resolve", function(event){ setCfg('spot_resolve',this.value) });
regStatic("change", "cfg-index-db", function(event){ setCfg('index_db',this.value) });
regStatic("click", "browse-index-db", function(event){ browseDir('index_db','file') });
regStatic("change", "cfg-index-max-bytes", function(event){ setCfg('index_max_bytes',this.value) });
regStatic("change", "cfg-index-evict", function(event){ setCfg('index_evict',this.checked?1:0);evictToggles() });
regStatic("change", "cfg-index-evict-order", function(event){ setCfg('index_evict_order',this.value) });
regStatic("change", "cfg-index-evict-scope", function(event){ setCfg('index_evict_scope',this.value) });
regStatic("change", "save-evict-kinds", function(event){ saveEvictKinds(this) });
regStatic("change", "cfg-index-evict-headroom", function(event){ setCfg('index_evict_headroom',this.value) });
regStatic("click", "evict-now", function(event){ evictNow(this) });
regStatic("click", "preview-evict", function(event){ previewEvict(this) });
regStatic("click", "shrink-index", function(event){ shrinkIndex(this) });
regStatic("click", "compact-index", function(event){ compactIndex(this) });
regStatic("change", "cfg-library-cats", function(event){ setCfg('library_cats',this.value) });
regStatic("change", "cfg-library-recheck-secs", function(event){ setCfg('library_recheck_secs',this.value) });
regStatic("click", "do-install", function(event){ doInstall(this) });
regStatic("change", "cfg-lang", function(event){ setLang(this.value) });
regStatic("change", "cfg-ui-locale", function(event){ setCfg('ui_locale',this.value) });
regStatic("change", "cfg-unit-mode", function(event){ setUnitMode(this.value) });
regStatic("change", "cfg-history-rows", function(event){ setCfg('history_rows',this.value) });
regStatic("change", "cfg-history-color-names", function(event){ setCfg('history_color_names',this.checked?1:0);applyHistColor(this.checked) });
regStatic("change", "cfg-clean-title", function(event){ setCleanTitle(this.checked) });
regStatic("change", "cfg-media-chip-color", function(event){ setCfg('media_chip_color',this.checked?1:0);applyChipColor() });
regStatic("change", "cfg-shape-chip-color", function(event){ setCfg('shape_chip_color',this.checked?1:0);applyChipColor() });
regStatic("change", "cfg-preview", function(event){ setCfg('preview',this.value) });
regStatic("change", "cfg-prov-sort", function(event){ localStorage.provSortSecs=this.value; _set_lastProvSort(0); toast(t('toast.savedBrowser','Saved for this browser.')) });
regStatic("change", "cfg-add-ask", function(event){ localStorage.nzbfastAddAsk=this.checked?'1':'0'; toast(t('toast.savedBrowser','Saved for this browser.')) });
regStatic("change", "cfg-drop-layout", function(event){ localStorage.nzbfastDropLayout=this.value; applyDropLayout(); previewDrop() });
regStatic("change", "cfg-drop-emphasis", function(event){ localStorage.nzbfastDropEmphasis=this.value; applyDropLayout(); previewDrop() });
regStatic("click", "preview-drop", function(event){ previewDrop() });
regStatic("change", "cfg-hero-history", function(event){ setHeroHist(this.checked) });
regStatic("change", "cfg-foot-system", function(event){ setFootSys(this.checked) });
regStatic("click", "toggle-layout-edit", function(event){ toggleLayoutEdit(true) });
regStatic("change", "cfg-notify", function(event){ setNotify(this) });
regStatic("click", "add-notify-row", function(event){ addNotifyRow() });
regStatic("click", "save-notify", function(event){ saveNotify(this) });
regStatic("change", "cfg-sounds", function(event){ setSounds(this.checked) });
regStatic("change", "cfg-error-popup", function(event){ setErrPopup(this) });
regStatic("input", "cfg-sound-volume", function(event){ sndPrefs.vol=this.value/100; saveSndPrefs() });
regStatic("change", "sound-preview", function(event){ previewSnd('complete') });
regStatic("change", "cfg-tts", function(event){ sndPrefs.tts=this.checked; saveSndPrefs(); if(this.checked)ttsTest() });
regStatic("change", "cfg-tts-voice", function(event){ sndPrefs.ttsVoice=this.value; saveSndPrefs(); ttsTest() });
regStatic("change", "cfg-tts-length", function(event){ sndPrefs.sayLen=this.value; saveSndPrefs(); ttsTest() });
regStatic("input", "cfg-tts-rate", function(event){ sndPrefs.ttsRate=this.value/100; saveSndPrefs() });
regStatic("change", "tts-test", function(event){ ttsTest() });
regStatic("input", "cfg-tts-volume", function(event){ sndPrefs.ttsVol=this.value/100; saveSndPrefs() });
regStatic("click", "tts-test-click", function(event){ ttsTest() });
regStatic("change", "cfg-speed-mode", function(event){ setSpeedMode(this.value) });
regStatic("change", "cfg-tick-mb", function(event){ sndPrefs.tickMB=Math.max(1,parseFloat(this.value)||100); this.value=sndPrefs.tickMB; saveSndPrefs() });
regStatic("change", "cfg-tone-secs", function(event){ sndPrefs.toneSecs=Math.max(1,parseFloat(this.value)||2); this.value=sndPrefs.toneSecs; saveSndPrefs() });
regStatic("change", "save-api-key", function(event){ saveKey('apikey',this) });
regStatic("click", "show-api-key", function(event){ showApiKey(this) });
regStatic("click", "new-api-key", function(event){ newApiKey() });
regStatic("change", "save-nzb-key", function(event){ saveKey('nzbkey',this) });
regStatic("click", "show-nzb-key", function(event){ showNzbKey(this) });
regStatic("click", "new-nzb-key", function(event){ newNzbKey() });
regStatic("change", "cfg-web-username", function(event){ setCfg('web_username',this.value) });
regStatic("change", "save-web-password", function(event){ saveWebPassword(this) });
regStatic("click", "sign-out-everywhere", function(event){ signOutEverywhere(this) });
regStatic("change", "cfg-cors-origin", function(event){ setCfg('cors_origin',this.value) });
regStatic("click", "copy-start-url", function(event){ copyStartUrl(this) });
regStatic("change", "cfg-port", function(event){ setCfg('port',this.value) });
regStatic("change", "cfg-bind", function(event){ setCfg('bind',this.value) });
regStatic("change", "cfg-tls-cert", function(event){ setCfg('tls_cert',this.value) });
regStatic("change", "cfg-tls-key", function(event){ setCfg('tls_key',this.value) });
regStatic("change", "cfg-update-checks", function(event){ setCfg('update_checks',this.checked?1:0) });
regStatic("change", "cfg-update-url", function(event){ setCfg('update_url',this.value) });
regStatic("click", "check-update-now", function(event){ checkUpdateNow(this) });
regStatic("click", "backup-download", function(event){ backupDownload() });
regStatic("click", "backup-import", function(event){ document.getElementById('backupFile').click() });
regStatic("change", "backup-restore", function(event){ backupRestore(this) });
regStatic("change", "cfg-hist-clean", function(event){ histCleanToggle(this.checked) });
regStatic("change", "cfg-hist-age", function(event){ setHistAge() });
regStatic("change", "cfg-history-keep-count", function(event){ setCfg('history_keep_count',String(Math.max(0,Math.floor(Number(this.value)||0)))) });
regStatic("change", "log-render", function(event){ renderLog() });
regStatic("click", "log-export", function(event){ exportLog() });
regStatic("click", "log-refresh", function(event){ refreshLog(this) });
regStatic("change", "cfg-log-detail", function(event){ setCfg('log_detail',this.value) });
regStatic("toggle", "log-open", function(event){ if(this.open)refreshLog() });
regStatic("click", "restart-daemon", function(event){ restartDaemon(this) });
regStatic("click", "stop-daemon", function(event){ stopDaemon(this) });
regStatic("click", "go-system", function(event){ goDash('system') });
regStatic("click", "jump-to-updates", function(event){ jumpToUpdates() });
regStatic("keydown", "jump-to-updates-key", function(event){ if(event.key==='Enter'||event.key===' '){event.preventDefault();jumpToUpdates()} });
regStatic("click", "fs-close-backdrop", function(event){ if(event.target===this)fsClose() });
regStatic("click", "fs-close", function(event){ fsClose() });
regStatic("click", "fs-up", function(event){ fsUp() });
regStatic("keydown", "fs-go-input", function(event){ if(event.key==='Enter'){event.preventDefault();fsGo(this.value)} });
regStatic("click", "fs-new-folder", function(event){ fsNewFolder() });
regStatic("click", "fs-choose", function(event){ fsChoose() });
regStatic("click", "ad-cancel-backdrop", function(event){ if(event.target===this)adCancel() });
regStatic("click", "ad-cancel", function(event){ adCancel() });
regStatic("change", "ad-dest", function(event){ adDest() });
regStatic("keydown", "ad-ok-key", function(event){ if(event.key==='Enter'){event.preventDefault();adOk()} });
regStatic("click", "ad-ok", function(event){ adOk() });
regStatic("click", "nzb-close-backdrop", function(event){ if(event.target===this)nzbModalClose() });
regStatic("click", "nzb-close", function(event){ nzbModalClose() });
regStatic("click", "nzb-pick", function(event){ nzbModalPick() });
regStatic("keydown", "nzb-submit-key", function(event){ if(event.key==='Enter'){event.preventDefault();nzbModalSubmit()} });
regStatic("click", "nzb-submit", function(event){ nzbModalSubmit() });
regStatic("click", "key-cancel-backdrop", function(event){ if(event.target===this)keyCancel() });
regStatic("keydown", "key-submit-key", function(event){ if(event.key==='Enter'){event.preventDefault();keySubmit()}else if(event.key==='Escape'){event.preventDefault();keyCancel()} });
regStatic("click", "key-toggle-show", function(event){ keyToggleShow() });
regStatic("click", "key-cancel", function(event){ keyCancel() });
regStatic("click", "key-submit", function(event){ keySubmit() });
regStatic("click", "ask-cancel-backdrop", function(event){ if(event.target===this)askCancel() });
regStatic("keydown", "ask-ok-key", function(event){ if(event.key==='Enter'){event.preventDefault();askOk()} });
regStatic("click", "ask-cancel", function(event){ askCancel() });
regStatic("click", "ask-ok", function(event){ askOk() });
regStatic("click", "import-cancel-backdrop", function(event){ if(event.target===this)impCancel() });
regStatic("click", "import-cancel", function(event){ impCancel() });
regStatic("click", "import-ok", function(event){ impOk() });
regStatic("click", "preview-close-backdrop", function(event){ if(event.target===this)pvClose() });
regStatic("click", "preview-close", function(event){ pvClose() });
regStatic("error", "preview-error", function(event){ pvError() });
regStatic("seeking", "preview-seeking", function(event){ pvSeeking() });
regStatic("click", "preview-handoff", function(event){ pvHandoff() });
regStatic("click", "sheet-close-backdrop", function(event){ if(event.target===this)shClose() });
regStatic("click", "sheet-close", function(event){ shClose() });
regStatic("click", "context-close-backdrop", function(event){ if(event.target===this)cuClose() });
regStatic("click", "context-close", function(event){ cuClose() });
regStatic("click", "context-copy", function(event){ cuCopy() });
regStatic("click", "file-close-backdrop", function(event){ if(event.target===this)fuClose() });
regStatic("click", "file-close", function(event){ fuClose() });
regStatic("click", "file-copy", function(event){ fuCopy() });
regStatic("click", "group-close-backdrop", function(event){ if(event.target===this)gbClose() });
regStatic("click", "group-close", function(event){ gbClose() });
regStatic("input", "group-typed", function(event){ gbTyped() });
regStatic("change", "group-load", function(event){ gbLoad(0) });
regStatic("click", "group-add-matching", function(event){ gbAddMatching(this) });
regStatic("click", "group-refresh", function(event){ gbRefresh(this) });
regStatic("click", "close-help", function(event){ closeHelp() });
regStatic("click", "reload-page", function(event){ location.reload() });

const DYN_ACTIONS = Object.create(null);
DYN_ACTIONS["reenter-key"] = function(event, a){ reenterKey() };
DYN_ACTIONS["retry-config-save"] = function(event, a){ setCfg(this.dataset.n, this.dataset.v) };
DYN_ACTIONS["dismiss-duration-notice"] = function(event, a){ durNoticeClear() };
DYN_ACTIONS["api-key-create"] = function(event, a){ openApiFix(this) };
DYN_ACTIONS["api-key-dismiss"] = function(event, a){ openApiHush() };
DYN_ACTIONS["cancel-finish"] = function(event, a){ cancelFinish(this) };
DYN_ACTIONS["api-copy"] = function(event, a){ openApiCopy() };
DYN_ACTIONS["api-done"] = function(event, a){ openApiDone() };
DYN_ACTIONS["busy-menu"] = function(event, a){ busyMenu(event,a[0]) };
DYN_ACTIONS["busy-more-menu"] = function(event, a){ busyMoreMenu(event) };
DYN_ACTIONS["go-watch-settings"] = function(event, a){ landOnRow('s_watch') };
DYN_ACTIONS["refresh-status"] = function(event, a){ tick() };
DYN_ACTIONS["fold-health"] = function(event, a){ jfFold('health',a[0]) };
DYN_ACTIONS["alt-switch"] = function(event, a){ altSwitch(a[0],a[1]) };
DYN_ACTIONS["alt-hunt"] = function(event, a){ altHunt(a[0]) };
DYN_ACTIONS["alt-pick"] = function(event, a){ altPick(a[0],a[1]) };
DYN_ACTIONS["unforce-job"] = function(event, a){ unforceJobs([a[0]]) };
DYN_ACTIONS["rehold-job"] = function(event, a){ reholdJob(a[0]) };
DYN_ACTIONS["insure-job-off"] = function(event, a){ insureJob(this,a[0],0) };
DYN_ACTIONS["insure-job-on"] = function(event, a){ insureJob(this,a[0],1) };
DYN_ACTIONS["go-setting-diversity"] = function(event, a){ return goSetting('diversity') };
DYN_ACTIONS["dismiss-diversity-nudge"] = function(event, a){ return dismissDivNudge() };
DYN_ACTIONS["set-history-filter"] = function(event, a){ setHistFilter(a[0]) };
DYN_ACTIONS["unlock-job"] = function(event, a){ unlockJob(a[0]) };
DYN_ACTIONS["find-another"] = function(event, a){ findAnother(a[0]) };
DYN_ACTIONS["go-setting-servers"] = function(event, a){ goSetting('servers') };
DYN_ACTIONS["open-item-folder"] = function(event, a){ openItem(a[0],'folder') };
DYN_ACTIONS["retry-job"] = function(event, a){ retryJob(a[0]) };
DYN_ACTIONS["history-menu"] = function(event, a){ histMenu(event,a[0],a[1]) };
DYN_ACTIONS["delete-history"] = function(event, a){ delHist(a[0]) };
DYN_ACTIONS["toggle-history-row"] = function(event, a){ toggleHistRow(this) };
DYN_ACTIONS["toggle-history-row-key"] = function(event, a){ if((event.key==='Enter'||event.key===' ')&&event.target===this){event.preventDefault();toggleHistRow(this);} };
DYN_ACTIONS["open-item-file"] = function(event, a){ openItem(a[0],'file') };
DYN_ACTIONS["history-menu-context"] = function(event, a){ return histMenu(event,a[0],a[1]) };
DYN_ACTIONS["history-show-more"] = function(event, a){ histShowMore() };
DYN_ACTIONS["history-show-less"] = function(event, a){ setHistExpanded(false) };
DYN_ACTIONS["preview-open"] = function(event, a){ pvOpen(a[0],a[1],a[2],a[3]) };
DYN_ACTIONS["extract-in-place"] = function(event, a){ eatUnpack(a[0]) };
DYN_ACTIONS["change-category"] = function(event, a){ changeCat(a[0]) };
DYN_ACTIONS["copy-fail-detail"] = function(event, a){ copyFailDetail(this) };
DYN_ACTIONS["delete-history-files"] = function(event, a){ delHistFiles(a[0]) };
DYN_ACTIONS["retry-move"] = function(event, a){ retryMove(a[0]) };
DYN_ACTIONS["download-nzb"] = function(event, a){ dlNzb(a[0]) };
DYN_ACTIONS["create-report"] = function(event, a){ jobReport(a[0]) };
DYN_ACTIONS["go-server-settings"] = function(event, a){ landOnServer(a[0]);return false };
DYN_ACTIONS["go-server-settings-fix"] = function(event, a){ landOnServer(a[0]) };
DYN_ACTIONS["watch-from"] = function(event, a){ watchFrom(this.dataset.kind,this.dataset.title,this.dataset.year,this) };
DYN_ACTIONS["grab-result"] = function(event, a){ grab(a[0],this) };
DYN_ACTIONS["go-indexing-settings"] = function(event, a){ goSetting('indexing') };
DYN_ACTIONS["resume-indexing"] = function(event, a){ setIdxPaused(this,0) };
DYN_ACTIONS["scan-now"] = function(event, a){ scanNow(this) };
DYN_ACTIONS["pause-indexing"] = function(event, a){ setIdxPaused(this,1) };
DYN_ACTIONS["open-why-slow"] = function(event, a){ openWhySlow(a[0]) };
DYN_ACTIONS["fold-why"] = function(event, a){ jfFold('why',a[0]) };
DYN_ACTIONS["go-line-cap-settings"] = function(event, a){ landOnRow('s_line_cap_fleet') };
DYN_ACTIONS["go-ladder-card"] = function(event, a){ landOnRow('ladderCard') };
DYN_ACTIONS["pause-job"] = function(event, a){ qOp('pause',a[0]) };
DYN_ACTIONS["toggle-job"] = function(event, a){ qOp(a[0],a[1]) };
DYN_ACTIONS["stop-job"] = function(event, a){ stopJob(a[0]) };
DYN_ACTIONS["delete-job"] = function(event, a){ qOp('delete',a[0]) };
DYN_ACTIONS["force-job"] = function(event, a){ forceJob(a[0]) };
DYN_ACTIONS["open-defer"] = function(event, a){ openDefer(a[0]) };
DYN_ACTIONS["toggle-pipe-card"] = function(event, a){ togglePipeCard() };
DYN_ACTIONS["queue-show-more"] = function(event, a){ qShowMore() };
DYN_ACTIONS["promote-file"] = function(event, a){ promoteFile(a[0],a[1],this) };
DYN_ACTIONS["fold-all"] = function(event, a){ jfFold('all',a[0]) };
DYN_ACTIONS["fold-rec"] = function(event, a){ jfFold('rec',a[0]) };
DYN_ACTIONS["set-priority"] = function(event, a){ setPrio(a[0],this.value) };
DYN_ACTIONS["delete-job-files"] = function(event, a){ qDelFiles(a[0]) };
DYN_ACTIONS["watch-kind"] = function(event, a){ wlKind(this) };
DYN_ACTIONS["remove-watch-row"] = function(event, a){ this.closest('.wlrow').remove() };
DYN_ACTIONS["list-source-mode"] = function(event, a){ lsrcMode(this) };
DYN_ACTIONS["plex-link"] = function(event, a){ plexLink(this) };
DYN_ACTIONS["plex-forget"] = function(event, a){ plexForget(this) };
DYN_ACTIONS["remove-list-source"] = function(event, a){ this.closest('.lsrcrow').remove() };
DYN_ACTIONS["reset-giveup"] = function(event, a){ giveupReset(this) };
DYN_ACTIONS["save-interests"] = function(event, a){ saveInterests(this) };
DYN_ACTIONS["delete-watch-file"] = function(event, a){ delWatchFailed(this.dataset.n) };
DYN_ACTIONS["open-queue-row"] = function(event, a){ openQueueRow(a[0]) };
DYN_ACTIONS["save-queue-now"] = function(event, a){ saveQueueNow(this) };
DYN_ACTIONS["dismiss-delete-kept"] = function(event, a){ dismissDeleteKept(this.dataset.p) };
DYN_ACTIONS["retry-delete-kept"] = function(event, a){ retryDeleteKept(this,this.dataset.p) };
DYN_ACTIONS["dismiss-history-upgraded"] = function(event, a){ dismissHistUpgraded() };
DYN_ACTIONS["toggle-selection"] = function(event, a){ selToggle(event,a[0],a[1]) };
DYN_ACTIONS["fs-go"] = function(event, a){ fsGo(this.dataset.p) };
DYN_ACTIONS["fs-pick"] = function(event, a){ fsPick(this.dataset.p) };
DYN_ACTIONS["group-jump"] = function(event, a){ gbJump(this.dataset.q) };
DYN_ACTIONS["group-category"] = function(event, a){ gbCat(this.dataset.c) };
DYN_ACTIONS["group-detail"] = function(event, a){ gbDetail(this.dataset.g) };
DYN_ACTIONS["group-detail-key"] = function(event, a){ if(event.key==='Enter'||event.key===' '){event.preventDefault();gbDetail(this.dataset.g)} };
DYN_ACTIONS["group-toggle"] = function(event, a){ gbToggle(this) };
DYN_ACTIONS["group-sort"] = function(event, a){ gbSortBy(this.dataset.s) };
DYN_ACTIONS["group-resample"] = function(event, a){ gbResample(this.dataset.g,this) };
DYN_ACTIONS["group-load-more"] = function(event, a){ gbLoad(a[0]) };
DYN_ACTIONS["force-job-menu"] = function(event, a){ closeMenu();forceJob(a[0]) };
DYN_ACTIONS["move-job-up"] = function(event, a){ closeMenu();qMove(a[0],-1) };
DYN_ACTIONS["move-job-down"] = function(event, a){ closeMenu();qMove(a[0],1) };
DYN_ACTIONS["priority-menu"] = function(event, a){ qPrioMenu(event,a[0]) };
DYN_ACTIONS["queue-category-menu"] = function(event, a){ closeMenu();queueCat(a[0]) };
DYN_ACTIONS["unlock-job-menu"] = function(event, a){ closeMenu();unlockJob(a[0]) };
DYN_ACTIONS["download-nzb-menu"] = function(event, a){ closeMenu();dlNzb(a[0]) };
DYN_ACTIONS["create-report-menu"] = function(event, a){ closeMenu();jobReport(a[0]) };
DYN_ACTIONS["delete-job-files-menu"] = function(event, a){ closeMenu();qDelFiles(a[0]) };
DYN_ACTIONS["set-priority-menu"] = function(event, a){ closeMenu();setPrio(a[0],a[1]) };
DYN_ACTIONS["unstack-card"] = function(event, a){ cardStack(a[0],'') };
DYN_ACTIONS["stack-card"] = function(event, a){ cardStack(a[0],a[1]) };
DYN_ACTIONS["move-card-up"] = function(event, a){ cardMove(a[0],-1) };
DYN_ACTIONS["move-card-down"] = function(event, a){ cardMove(a[0],1) };
DYN_ACTIONS["resize-card"] = function(event, a){ cardResize(a[0]) };
DYN_ACTIONS["hide-card"] = function(event, a){ hideCard(a[0],true) };
DYN_ACTIONS["customise-layout"] = function(event, a){ setLayoutEdit(true) };
DYN_ACTIONS["dismiss-system-note"] = function(event, a){ dismissSysNote(this,a[0],a[1]) };
DYN_ACTIONS["open-quality-details"] = function(event, a){ openQualityDetails() };
DYN_ACTIONS["dismiss-system-alert"] = function(event, a){ dismissSysAlert() };
DYN_ACTIONS["apply-conns"] = function(event, a){ applyConns(a[0],a[1],this,a[2]) };
DYN_ACTIONS["sort-servers-by-speed"] = function(event, a){ sortServersBySpeed(this) };
DYN_ACTIONS["show-diversity-off"] = function(event, a){ return divWithOff(this) };
DYN_ACTIONS["go-group"] = function(event, a){ setGoGroup(a[0]) };
DYN_ACTIONS["go-group-all"] = function(event, a){ setGoGroup('*') };
DYN_ACTIONS["schedule-action-change"] = function(event, a){ schedActChanged(this) };
DYN_ACTIONS["remove-schedule-row"] = function(event, a){ this.closest('.schedrow').remove();stageSchedule() };
DYN_ACTIONS["test-feed"] = function(event, a){ testFeed(this) };
DYN_ACTIONS["preview-feed"] = function(event, a){ previewFeed(this) };
DYN_ACTIONS["remove-feed-row"] = function(event, a){ this.closest('.feedrow').remove();markListDirty('feedrows') };
DYN_ACTIONS["indexer-kind-change"] = function(event, a){ idxKindChanged(this) };
DYN_ACTIONS["test-indexer"] = function(event, a){ testIdx(this) };
DYN_ACTIONS["remove-indexer-row"] = function(event, a){ this.closest('.idxrow').remove();markListDirty('idxrows') };
DYN_ACTIONS["category-file-check"] = function(event, a){ catFileCheck(this) };
DYN_ACTIONS["browse-category-dir"] = function(event, a){ browseDir(this.previousElementSibling,'dir') };
DYN_ACTIONS["remove-category-file-row"] = function(event, a){ this.closest('.catfilerow').remove();markListDirty('catfilerows') };
DYN_ACTIONS["remove-smart-row"] = function(event, a){ this.closest('.smartrow').remove();markListDirty('smartrows') };
DYN_ACTIONS["category-slug-echo"] = function(event, a){ catSlugEcho(this) };
DYN_ACTIONS["remove-category-row"] = function(event, a){ this.closest('.catrow').remove();markListDirty('catrows') };
DYN_ACTIONS["notify-kind-change"] = function(event, a){ notifyKindChanged(this) };
DYN_ACTIONS["test-notify"] = function(event, a){ testNotify(this) };
DYN_ACTIONS["remove-notify-row"] = function(event, a){ this.closest('.notifyrow').remove();markListDirty('notifyrows') };
DYN_ACTIONS["arr-kind-change"] = function(event, a){ arrKindChanged(this) };
DYN_ACTIONS["remove-arr-row"] = function(event, a){ this.closest('.arrrow').remove();markListDirty('arrrows') };
DYN_ACTIONS["go-indexing-settings-link"] = function(event, a){ return goSetting('indexing') };
DYN_ACTIONS["toggle-server"] = function(event, a){ toggleServer(a[0],this.checked?1:0,this) };
DYN_ACTIONS["test-server-row"] = function(event, a){ testServerRow(a[0],this) };
DYN_ACTIONS["edit-server"] = function(event, a){ editServer(a[0]) };
DYN_ACTIONS["delete-server"] = function(event, a){ delServer(a[0],this) };
DYN_ACTIONS["server-carry-off"] = function(event, a){ return carryWithOff(this) };
DYN_ACTIONS["heal-start-sha"] = function(event, a){ healStart(this,this.dataset.sha) };
DYN_ACTIONS["heal-start-all"] = function(event, a){ healStart(this,'') };
DYN_ACTIONS["save-setup-line"] = function(event, a){ saveSetupLine() };
DYN_ACTIONS["skip-setup-line"] = function(event, a){ skipSetupLine() };
DYN_ACTIONS["go-setting-watch"] = function(event, a){ goSetting('watch') };
DYN_ACTIONS["copy-start-url"] = function(event, a){ copyStartUrl(this) };
DYN_ACTIONS["go-setting-security"] = function(event, a){ goSetting('security') };
DYN_ACTIONS["pick-role"] = function(event, a){ pickRole(a[0]) };
DYN_ACTIONS["import-servers"] = function(event, a){ importServers(this) };
DYN_ACTIONS["role-tick"] = function(event, a){ roleTick(a[0],this.checked) };
DYN_ACTIONS["apply-role"] = function(event, a){ applyRole(this) };
DYN_ACTIONS["go-setting-by-key"] = function(event, a){ return goSetting(a[0]) };

DYN_ACTIONS.findAnother = function(event, a){ return findAnother(a[0]); };
DYN_ACTIONS.goSetting = function(event, a){ return goSetting(a[0]); };
DYN_ACTIONS.openItem = function(event, a){ return openItem(a[0], a[1]); };
DYN_ACTIONS.unlockJob = function(event, a){ return unlockJob(a[0]); };
DYN_ACTIONS.retryJob = function(event, a){ return retryJob(a[0]); };
DYN_ACTIONS.qRowMenu = function(event, a){ return qRowMenu(event, a[0], a[1], a[2], a[3], a[4]); };

const BUBBLE_MAP = [
  ['click',       'shClick',       'act',        'args'],
  ['change',      'shChange',      'evChange',   'changeArgs'],
  ['input',       'shInput',       'evInput',    'inputArgs'],
  ['keydown',     'shKeydown',     'evKeydown',  'keydownArgs'],
  ['dblclick',    'shDblclick',    'evDblclick', 'dblclickArgs'],
  ['contextmenu', 'shContextmenu', 'ctx',        'ctxArgs'],
];

/**
 * @param {string} evName
 * @returns {string}
 */
function dynAttrFor(evName){
  return evName === 'click' ? 'data-act'
    : evName === 'contextmenu' ? 'data-ctx'
    : 'data-ev-' + evName;
}

/**
 * @typedef {Element & {dataset: DOMStringMap}} DataElement
 */

/**
 * @param {EventTarget|null} node
 * @returns {node is DataElement}
 */
function isElement(node){
  return !!node && /** @type {Node} */ (node).nodeType === 1;
}

/**
 * @param {DataElement} el
 * @param {string} attr
 * @returns {unknown[]}
 */
export function parseArgs(el, attr){
  const raw = el && el.dataset ? el.dataset[attr] : '';
  if(!raw) return [];
  try{ return JSON.parse(raw); }catch(_){ return []; }
}

/**
 * Run the delegated bubble handlers for one event: the dynamic handler
 * (data-act / data-ev-*) runs before the static handler (data-sh-*) on the
 * same element, then the walk continues to the parent. data-stop ends the
 * walk after the current element; event.cancelBubble ends it as well.
 * A handler returning false prevents the browser default.
 * @param {Event} event
 * @param {string} evName
 * @param {Record<string, Function>} [dynActions]
 * @param {Record<string, Record<string, Function>>} [staticHandlers]
 */
export function dispatchBubbleEvent(event, evName, dynActions = DYN_ACTIONS, staticHandlers = STATIC_HANDLERS){
  const row = BUBBLE_MAP.find(r => r[0] === evName);
  if(!row) return;
  const [, shKey, dynKey, argsKey] = row;
  const shAttr = 'data-sh-' + evName;
  const dynAttr = dynAttrFor(evName);
  const target = event.target;
  if(!isElement(target)) return;
  let cur = target;
  while(cur){
    const hasDyn = cur.hasAttribute(dynAttr);
    const hasSh = cur.hasAttribute(shAttr);
    if(hasDyn){
      // Legacy contract: data-stop is only honoured on elements that carry a
      // dynamic attribute, and it returns after the dynamic handler, before
      // the same element's static handler. Truthiness is on the dataset value.
      if(cur.dataset.stop) event.stopPropagation();
      const fn = dynActions[cur.dataset[dynKey]];
      if(fn){
        const ret = fn.call(cur, event, parseArgs(cur, argsKey));
        if(ret === false) event.preventDefault();
      }
      if(cur.dataset.stop) return;
    }
    if(hasSh){
      const map = staticHandlers[evName];
      const fn = map && map[cur.dataset[shKey]];
      if(fn){
        const ret = fn.call(cur, event);
        if(ret === false) event.preventDefault();
      }
    }
    if(event.cancelBubble) return;
    cur = cur.parentElement;
  }
}

export function init_events(){
  // Capture-phase broken-image handler for browse thumbnails (replaces inline onerror=)
  document.addEventListener('error', e => {
    const img = e.target;
    if(isElement(img) && img.tagName === 'IMG' && img.classList.contains('rowart')) img.classList.add('gone');
  }, true);

  // Delegated bubbling events for both static (data-sh-*) and dynamic (data-act / data-ev-*) controls
  for(const [evName] of BUBBLE_MAP){
    document.addEventListener(evName, event => dispatchBubbleEvent(event, evName));
  }

  // Non-bubbling static events (toggle, error, seeking) bound directly to their elements
  for(const evName of ['toggle', 'error', 'seeking']){
    const map = STATIC_HANDLERS[evName];
    if(!map) continue;
    const attr = 'data-sh-' + evName;
    const key = 'sh' + evName[0].toUpperCase() + evName.slice(1);
    const nodes = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[' + attr + ']'));
    nodes.forEach(node => {
      const fn = map[node.dataset[key]];
      if(fn) node.addEventListener(evName, event => {
        const ret = fn.call(node, event);
        if(ret === false) event.preventDefault();
      });
    });
  }
}

