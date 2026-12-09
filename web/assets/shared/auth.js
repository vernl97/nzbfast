// Shared CSRF cookie and API auth header logic for both dashboard and wall.
//
// Bug F4 (27 Oct 2026): cookies are scoped by host and path, not by port, so
// two nzbfast daemons on one hostname each see the other's `nzbfast_csrf_<port>`
// cookie. The daemon stamps its exact cookie name into `<html data-csrf-cookie="...">`,
// and we read ONLY that exact name (never a prefix regex, never `location.port`).
//
// Codex sweep F3 (27 Oct 2026): a refused session token is marked lapsed so it
// stops suppressing a newly entered API key until a fresh sign-in rotates it.

let lapsedCsrf = '';

export function csrfCookieName() {
  try {
    const raw = document.documentElement && document.documentElement.dataset
      ? (document.documentElement.dataset.csrfCookie || '')
      : '';
    return raw;
  } catch (_) {
    return '';
  }
}

export function csrfToken(overrideName) {
  try {
    const want = overrideName !== undefined ? String(overrideName || '') : csrfCookieName();
    if (!/^nzbfast_csrf_\d+$/.test(want)) return '';
    for (const part of document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === want) {
        return decodeURIComponent(part.slice(eq + 1).trim());
      }
    }
    return '';
  } catch (_) {
    return '';
  }
}

export function authHeaders(sent, oneShot, overrideName) {
  const tok = oneShot ? '' : csrfToken(overrideName);
  if (tok && tok !== lapsedCsrf) return { 'X-CSRF-Token': tok };
  return sent ? { 'X-Api-Key': sent } : {};
}

export function sessionLapsed(h) {
  const tok = h && h['X-CSRF-Token'];
  if (!tok || tok === lapsedCsrf) return false;
  lapsedCsrf = tok;
  return true;
}

export function resetLapsedCsrf() {
  lapsedCsrf = '';
}

// Both surfaces answer auth refusals the same way: a JSON body names the
// refusal instead of an HTTP status, and a Login Required answer is a real
// redirect to the login page. Kept here so the dashboard and wall cannot
// drift on the accepted strings.
export function authFail(j) {
  return !!j && (j.error === 'API Key Incorrect' || j.error === 'API Key Required');
}
