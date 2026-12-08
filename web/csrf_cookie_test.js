// Unit tests for the CSRF cookie read (`node web/csrf_cookie_test.js`).
//
// Imports the shipped shared auth module (`web/assets/shared/auth.js`)
// directly and verifies both `web/dashboard.html` and `web/wall.html`
// stamp `data-csrf-cookie="__NZBFAST_CSRF_COOKIE__"` on `<html>` while
// their JS bundles import the shared auth helper.
//
// What it pins (bug F4, 27 Oct 2026): cookies are scoped by host and
// path, not by port, so two nzbfast daemons on one hostname each see the
// other's `nzbfast_csrf_<port>` cookie. The pages used to read the FIRST
// cookie matching the prefix, so the page served by one daemon could
// send the other's token - and a token suppresses the key, so every call
// was refused with a valid key in hand. The daemon stamps the exact name
// into `data-csrf-cookie` on `<html>` (`__NZBFAST_CSRF_COOKIE__`,
// webasset.rs) and `shared/auth.js` reads only that one.
const fs = require('fs');

const STAMP = '__NZBFAST_CSRF_COOKIE__';

let failed = 0;
function eq(a, b, what) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x === y) return;
  failed++;
  console.error('FAIL: ' + what + '\n  got  ' + x + '\n  want ' + y);
}

const viaKey = k => ({ ['X-Api' + '-Key']: k });
const KEY = viaKey('key-6790');

(async () => {
  // Stub global `document` before calling auth helpers.
  const doc = {
    cookie: '',
    documentElement: { dataset: { csrfCookie: '' } },
  };
  globalThis.document = doc;

  const auth = await import('./assets/shared/auth.js');
  const authSrc = fs.readFileSync(__dirname + '/assets/shared/auth.js', 'utf8');
  // Comments may NAME the old approaches; only the code must be free of them.
  const authCode = authSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

  eq(/nzbfast_csrf_\\d\+=/.test(authCode), false, 'shared/auth.js: the first-match prefix read is gone');
  eq(/location/.test(authCode), false, 'shared/auth.js: csrfToken does not consult location');

  for (const [name, jsFile] of [
    ['dashboard.html', 'assets/dashboard/core.js'],
    ['wall.html', 'assets/wall/api.js'],
  ]) {
    const html = fs.readFileSync(__dirname + '/' + name, 'utf8');
    const js = fs.readFileSync(__dirname + '/' + jsFile, 'utf8');
    eq(html.includes(`data-csrf-cookie="${STAMP}"`), true,
      name + ': stamps data-csrf-cookie on <html>');
    eq(html.split(STAMP).length - 1, 1,
      name + ': carries the CSRF cookie stamp exactly once');
    eq(js.includes("from '../shared/auth.js'"), true,
      name + ': delegates CSRF/auth headers to shared/auth.js');
  }

  function withStamp(stamp) {
    auth.resetLapsedCsrf();
    doc.documentElement.dataset.csrfCookie = stamp === null ? STAMP : stamp;
    return {
      auth(cookie, key, oneShot) {
        doc.cookie = cookie;
        return auth.authHeaders(key, !!oneShot);
      },
      lapsed(h) {
        return auth.sessionLapsed(h);
      },
    };
  }

  const p = withStamp('nzbfast_csrf_6790');
  const A = 'nzbfast_csrf_6789=csrfA', B = 'nzbfast_csrf_6790=csrfB';

  eq(p.auth(A, 'key-6790'), KEY,
    'foreign session only -> the key, never the neighbour\'s token');
  eq(p.auth(A + '; ' + B, 'key-6790'), { 'X-CSRF-Token': 'csrfB' },
    'both signed in, foreign first -> this daemon\'s token');
  eq(p.auth(B + '; ' + A, 'key-6790'), { 'X-CSRF-Token': 'csrfB' },
    'both signed in, ours first -> this daemon\'s token');
  eq(p.auth(B, 'key-6790'), { 'X-CSRF-Token': 'csrfB' },
    'own session only -> its token');
  eq(p.auth('other=1; ' + B + '; x=y', 'key-6790'), { 'X-CSRF-Token': 'csrfB' },
    'own session among unrelated cookies -> its token');
  eq(p.auth('nzbfast_csrf_7000=stale; ' + A, 'key-6790'), KEY,
    'stale foreign cookies only -> the key');
  eq(p.auth('nzbfast_csrf_67901=long; nzbfast_csrf_679=short', 'key-6790'), KEY,
    'a longer or shorter port is a different cookie');
  eq(p.auth('nzbfast_csrf_6790=', 'key-6790'), KEY,
    'an empty own cookie -> the key');
  eq(p.auth(A, ''), {}, 'foreign session and no key -> no credential');
  eq(p.auth(A + '; ' + B, 'probe-key', true), viaKey('probe-key'),
    'a one-shot key wins over any session');
  eq(p.auth('nzbfast_csrf_6790=a%2Bb', 'k'), { 'X-CSRF-Token': 'a+b' },
    'the value is URI-decoded');
  eq(p.auth('nzbfast_csrf_443=proxyport; ' + B, 'key-6790'), { 'X-CSRF-Token': 'csrfB' },
    'behind a proxy on :443, the daemon port\'s cookie is read');

  const q = withStamp('nzbfast_csrf_6789');
  eq(q.auth(B + '; ' + A, 'key-6789'), { 'X-CSRF-Token': 'csrfA' },
    'daemon :6789 reads its own cookie, not :6790\'s');
  eq(q.auth(B, 'key-6789'), viaKey('key-6789'),
    'daemon :6789 with only :6790 signed in -> its key');

  const s = withStamp('nzbfast_csrf_6790');
  const dead = s.auth(B, 'key-6790');
  eq(dead, { 'X-CSRF-Token': 'csrfB' }, 'before any refusal the token goes');
  eq(s.lapsed(dead), true, 'a refused token is marked lapsed, worth one retry');
  eq(s.auth(B, 'key-6790'), KEY, 'a lapsed token stops suppressing the key');
  eq(s.lapsed(KEY), false, 'a refused KEY is not a lapsed session');
  eq(s.lapsed({ 'X-CSRF-Token': 'csrfB' }), false, 'the same token never retries twice');
  eq(s.auth('nzbfast_csrf_6790=csrfC', 'key-6790'), { 'X-CSRF-Token': 'csrfC' },
    'a fresh sign-in\'s token is used again');
  eq(s.auth(B, ''), {}, 'lapsed token and no key -> no credential');

  const raw = withStamp(null);
  eq(raw.auth(A + '; ' + B, 'key-x'), viaKey('key-x'),
    'an unstamped page never reads a session cookie');

  if (failed) {
    console.error(failed + ' failure(s)');
    process.exit(1);
  }
  console.log('csrf_cookie_test: ok');
})();
