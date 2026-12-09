// Dashboard leaf: mutable state shared by more than one domain module.
//
// Why a single leaf: charts, layout, settings and the queue all read the same
// live counters, and a `let` can only be reassigned by the module that
// defines it. Keeping those bindings here - with named `_set_*` writers, the
// same convention the dashboard already used - lets every reader import a
// live ESM binding without importing the domain that happens to render it.
// That is what removes the last of the dashboard's static import cycles: a
// setter call is a plain function call, not a deferred/TDZ bootstrap.
//
// Nothing in this file imports another dashboard module, so it can never take
// part in a cycle. Constants live here too when several domains need the same
// object (shape labels, the alternate-hunt registry, the save bar's pending
// map) so their owners do not become de-facto shared modules.

// Connection-ladder / hero readouts (servers).
export let targetSpeed = 0;
export let shownSpeed = 0;
export let chartFrac = 0;

// Bits/bytes display preference (Settings). Read by rateParts() in i18n.js.
export let UNIT_BITS = false;

export function _set_UNIT_BITS(__v) { return (UNIT_BITS = __v); }

export function _set_targetSpeed(__v) { return (targetSpeed = __v); }
export function _set_shownSpeed(__v) { return (shownSpeed = __v); }
export function _set_chartFrac(__v) { return (chartFrac = __v); }

// Live stream handle (charts). Readers use the live binding; writers go
// through the setter so the polling loop keeps ownership of the connection.
export let live = null;

export function _set_live(__v) { return (live = __v); }

// Throughput moving average (charts).
export const emaHist = [];

// History table paging + the alternate-release hunt (history).
export let lastHistSlots = [];
export const ALTHUNT = {};

export function _set_lastHistSlots(__v) { return (lastHistSlots = __v); }

// Modal text prompt context (modals).
export let askCtx = null;

export function _set_askCtx(__v) { return (askCtx = __v); }

// Ladder dialog state (modals).
export let ladderState = null;

export function _set_ladderState(__v) { return (ladderState = __v); }

// Queue selection (queue-actions).
export let selCats = null;

export function _set_selCats(__v) { return (selCats = __v); }

// History row count (layout / boot).
export let HIST_ROWS = 10;

export function _set_HIST_ROWS(__v) { return (HIST_ROWS = __v); }

// Settings save-bar pending map (settings).
export const PEND = new Map();

// Archive shape labels (queue).
export const SHAPE_EN = {
  'rar5': 'RAR5', 'rar4': 'RAR4', '7z': '7z', 'zip': 'zip',
  'store': 'stored', 'compressed': 'compressed', 'mixed': 'mixed',
  'encrypted': 'encrypted',
  'one-pass': 'one-pass', 'unlock-at-end': 'unlocked at the end',
  'on-disk': 'unpacked after download', 'mixed-pass': 'partly on disk',
  'inner-7z': '7z inside', 'inner-rar': 'RAR inside',
};
