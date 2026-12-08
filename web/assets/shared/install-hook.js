"use strict";
// Installing the dashboard as an app. Chromium fires beforeinstallprompt
// ONCE, and the event object it hands over is the only thing that can open
// the install dialog afterwards - so it is caught here in <head> rather
// than in the page module, which does not run until the whole body has
// parsed. preventDefault() suppresses the browser's own mini-infobar; the
// row in Settings > Interface is our version of it.
window.__nzbInstallEvent = null;
addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  window.__nzbInstallEvent = e;
  if (window.installSync) {
    try { window.installSync(); } catch (_) {}
  }
});
addEventListener('appinstalled', function () {
  window.__nzbInstallEvent = null;
  if (window.installSync) {
    try { window.installSync(); } catch (_) {}
  }
});
