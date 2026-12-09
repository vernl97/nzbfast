// Dashboard leaf: cross-domain function registry.
//
// The dashboard's domains form one tightly-coupled UI, but static imports in
// both directions would make that graph circular and put module evaluation
// order (and therefore TDZ) in charge of correctness. Instead each domain
// publishes the handful of functions other domains call into this one
// synchronous table (runtime.js); callers import a thin forwarder from
// services.js. No queueMicrotask, no dynamic import, no deferred bootstrap:
// registration happens during module evaluation, before main.js runs the
// initialisers, and every forwarder calls straight through.
//
// Keep this file a leaf: it imports runtime.js only.
import { runtime } from './runtime.js';

export const _set_busyShown = (...a) => runtime._set_busyShown(...a);
export const _set_dashEHave = (...a) => runtime._set_dashEHave(...a);
export const _set_dashESeq = (...a) => runtime._set_dashESeq(...a);
export const _set_lastSample = (...a) => runtime._set_lastSample(...a);
export const _set_liveRetryAt = (...a) => runtime._set_liveRetryAt(...a);
export const _set_menuOpener = (...a) => runtime._set_menuOpener(...a);
export const _set_speedSuffix = (...a) => runtime._set_speedSuffix(...a);
export const altOfferBlock = (...a) => runtime.altOfferBlock(...a);
export const altSwitch = (...a) => runtime.altSwitch(...a);
export const altSwitchBlock = (...a) => runtime.altSwitchBlock(...a);
export const anchorSrcLbl = (...a) => runtime.anchorSrcLbl(...a);
export const apiPost = (...a) => runtime.apiPost(...a);
export const applyChipColor = (...a) => runtime.applyChipColor(...a);
export const applyHistColor = (...a) => runtime.applyHistColor(...a);
export const applyRoute = (...a) => runtime.applyRoute(...a);
export const askImport = (...a) => runtime.askImport(...a);
export const askText = (...a) => runtime.askText(...a);
export const buildSetRail = (...a) => runtime.buildSetRail(...a);
export const cardMenu = (...a) => runtime.cardMenu(...a);
export const catFileCheck = (...a) => runtime.catFileCheck(...a);
export const checkWelcome = (...a) => runtime.checkWelcome(...a);
export const clearListDirty = (...a) => runtime.clearListDirty(...a);
export const closeMenu = (...a) => runtime.closeMenu(...a);
export const connText = (...a) => runtime.connText(...a);
export const cuOpen = (...a) => runtime.cuOpen(...a);
export const deleteKeptRow = (...a) => runtime.deleteKeptRow(...a);
export const displayTitle = (...a) => runtime.displayTitle(...a);
export const drawAllCharts = (...a) => runtime.drawAllCharts(...a);
export const drawLadderChart = (...a) => runtime.drawLadderChart(...a);
export const drawerFooter = (...a) => runtime.drawerFooter(...a);
export const dupHeld = (...a) => runtime.dupHeld(...a);
export const escA = (...a) => runtime.escA(...a);
export const firstClause = (...a) => runtime.firstClause(...a);
export const forceBlock = (...a) => runtime.forceBlock(...a);
export const forceChip = (...a) => runtime.forceChip(...a);
export const fuOpen = (...a) => runtime.fuOpen(...a);
export const goDash = (...a) => runtime.goDash(...a);
export const goSetting = (...a) => runtime.goSetting(...a);
export const grab = (...a) => runtime.grab(...a);
export const healthDetail = (...a) => runtime.healthDetail(...a);
export const histExpanded = (...a) => runtime.histExpanded(...a);
export const histFilter = (...a) => runtime.histFilter(...a);
export const histRowSpace = (...a) => runtime.histRowSpace(...a);
export const histRows = (...a) => runtime.histRows(...a);
export const histSpaceHtml = (...a) => runtime.histSpaceHtml(...a);
export const histUpgradedRow = (...a) => runtime.histUpgradedRow(...a);
export const histWhen = (...a) => runtime.histWhen(...a);
export const idxLeftoverLine = (...a) => runtime.idxLeftoverLine(...a);
export const initAppearanceControls = (...a) => runtime.initAppearanceControls(...a);
export const initMovePace = (...a) => runtime.initMovePace(...a);
export const initSetShell = (...a) => runtime.initSetShell(...a);
export const insBlock = (...a) => runtime.insBlock(...a);
export const isSysCardId = (...a) => runtime.isSysCardId(...a);
export const ladderChartHover = (...a) => runtime.ladderChartHover(...a);
export const ladderPhaseText = (...a) => runtime.ladderPhaseText(...a);
export const lane = (...a) => runtime.lane(...a);
export const lineReading = (...a) => runtime.lineReading(...a);
export const loadRemote = (...a) => runtime.loadRemote(...a);
export const loadSettings = (...a) => runtime.loadSettings(...a);
export const loadSetup = (...a) => runtime.loadSetup(...a);
export const m3uHandoff = (...a) => runtime.m3uHandoff(...a);
export const markListDirty = (...a) => runtime.markListDirty(...a);
export const mediaLabel = (...a) => runtime.mediaLabel(...a);
export const mediaWarnBlock = (...a) => runtime.mediaWarnBlock(...a);
export const mediaWhy = (...a) => runtime.mediaWhy(...a);
export const menuKey = (...a) => runtime.menuKey(...a);
export const modalClose = (...a) => runtime.modalClose(...a);
export const modalOpen = (...a) => runtime.modalOpen(...a);
export const movePaceChanged = (...a) => runtime.movePaceChanged(...a);
export const notePauseCost = (...a) => runtime.notePauseCost(...a);
export const noteServerConfig = (...a) => runtime.noteServerConfig(...a);
export const openCardMgr = (...a) => runtime.openCardMgr(...a);
export const paintProvNotice = (...a) => runtime.paintProvNotice(...a);
export const pauseCostGB = (...a) => runtime.pauseCostGB(...a);
export const pauseCostOf = (...a) => runtime.pauseCostOf(...a);
export const pipeline = (...a) => runtime.pipeline(...a);
export const placeMenu = (...a) => runtime.placeMenu(...a);
export const redrawCanvases = (...a) => runtime.redrawCanvases(...a);
export const redrawUsage = (...a) => runtime.redrawUsage(...a);
export const refreshUsage = (...a) => runtime.refreshUsage(...a);
export const refusalDetailHtml = (...a) => runtime.refusalDetailHtml(...a);
export const renderHistory = (...a) => runtime.renderHistory(...a);
export const renderIdxStatus = (...a) => runtime.renderIdxStatus(...a);
export const renderPrefetchNow = (...a) => runtime.renderPrefetchNow(...a);
export const renderPresetState = (...a) => runtime.renderPresetState(...a);
export const renderQueue = (...a) => runtime.renderQueue(...a);
export const renderServers = (...a) => runtime.renderServers(...a);
export const renderSetup = (...a) => runtime.renderSetup(...a);
export const renderSpeedNumber = (...a) => runtime.renderSpeedNumber(...a);
export const renderTuneHint = (...a) => runtime.renderTuneHint(...a);
export const saveServer = (...a) => runtime.saveServer(...a);
export const setCards = (...a) => runtime.setCards(...a);
export const setCfg = (...a) => runtime.setCfg(...a);
export const setDashTab = (...a) => runtime.setDashTab(...a);
export const setGoCard = (...a) => runtime.setGoCard(...a);
export const setIdxPaused = (...a) => runtime.setIdxPaused(...a);
export const setSmooth = (...a) => runtime.setSmooth(...a);
export const setView = (...a) => runtime.setView(...a);
export const shortWhen = (...a) => runtime.shortWhen(...a);
export const showAllCards = (...a) => runtime.showAllCards(...a);
export const showSettings = (...a) => runtime.showSettings(...a);
export const sizeStr = (...a) => runtime.sizeStr(...a);
export const speedPos = (...a) => runtime.speedPos(...a);
export const srvNowIndex = (...a) => runtime.srvNowIndex(...a);
export const srvNowRecord = (...a) => runtime.srvNowRecord(...a);
export const stageCfg = (...a) => runtime.stageCfg(...a);
export const startGlide = (...a) => runtime.startGlide(...a);
export const startLadderLive = (...a) => runtime.startLadderLive(...a);
export const stopJob = (...a) => runtime.stopJob(...a);
export const stopLadderLive = (...a) => runtime.stopLadderLive(...a);
export const storagePauseBlock = (...a) => runtime.storagePauseBlock(...a);
export const syncDependentRows = (...a) => runtime.syncDependentRows(...a);
export const syncHeroActive = (...a) => runtime.syncHeroActive(...a);
export const tick = (...a) => runtime.tick(...a);
export const toast = (...a) => runtime.toast(...a);
export const toggleHistRow = (...a) => runtime.toggleHistRow(...a);
export const uiCompact = (...a) => runtime.uiCompact(...a);
export const unforceJobs = (...a) => runtime.unforceJobs(...a);
export const unlockJob = (...a) => runtime.unlockJob(...a);
export const updateSysSummary = (...a) => runtime.updateSysSummary(...a);
export const watchFailRow = (...a) => runtime.watchFailRow(...a);
export const watchPresetState = (...a) => runtime.watchPresetState(...a);
export const whyslowBlock = (...a) => runtime.whyslowBlock(...a);
