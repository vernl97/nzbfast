"use strict";
// Installing the dashboard as an app. Chromium fires beforeinstallprompt
// ONCE, and the event object it hands over is the only thing that can open
// the install dialog afterwards - so it is caught here in <head> rather
// than in the page module, which does not run until the whole body has
// parsed. preventDefault() suppresses the browser's own mini-infobar; the
// row in Settings > Interface is our version of it.
/**
 * Cross-script install state and the page-module callback that reads it.
 * @typedef {Window & typeof globalThis & {
 *   __nzbInstallEvent?: Event | null,
 *   installSync?: () => void,
 * }} NzbInstallWindow
 */
/** @type {NzbInstallWindow} */ (window).__nzbInstallEvent = null;
addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  const w = /** @type {NzbInstallWindow} */ (window);
  w.__nzbInstallEvent = e;
  if (w.installSync) {
    try { w.installSync(); } catch (_) {}
  }
});
addEventListener('appinstalled', function () {
  const w = /** @type {NzbInstallWindow} */ (window);
  w.__nzbInstallEvent = null;
  if (w.installSync) {
    try { w.installSync(); } catch (_) {}
  }
});
