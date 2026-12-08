use std::io::{Read as _, Write as _};
use std::sync::{Arc, Mutex};

use super::*;

/// Compressed, validated delivery for the embedded pages (TODO §129
/// phase 0c, extended by R10 / review C9). The dashboard is ~1.2 MB of
/// HTML fetched on every visit: with no validator and no content
/// encoding it re-crossed the wire in full each time, which a LAN never
/// notices and a phone on a remote link always pays for. The validator
/// hashes the FINAL bytes, so any change that alters the served page
/// changes the ETag and a 304 can never pin a stale substitution.
/// Cache-Control stays no-cache on purpose - the browser may keep a copy
/// but must revalidate, so a daemon upgrade reaches the UI on the next
/// load as it always has, now as a 304-sized check instead of a full
/// transfer.
///
/// Three kinds of page arrive here, and the difference between them is
/// only ever WHEN the compression and the hash happen:
///
///   - `respond_static` - pages that cannot change between builds (the
///     i18n catalogues, the manuals). Compressed and hashed by build.rs;
///     nothing to do per request but pick an encoding.
///   - `respond_shell` - the dashboard and the wall, which are stamped
///     with daemon state before their first paint. Built once per
///     distinct set of inputs and kept compressed in a small cache, so a
///     revalidation answers from the ETag alone.
///   - `respond_page` - genuinely per-request bodies (the user's own
///     stylesheet, read from disk each time). Hash and deflate on the
///     spot, as all three used to.
///
/// The first two exist because the old comment here was wrong about its
/// own cost: a page load re-ran five 1.2 MB substitutions, an FNV over
/// the result and a deflate of it - about 11 ms - and a 304, the case
/// the ETag was added to make cheap, paid every bit of that before
/// discovering it had nothing to send.
pub fn respond_page(req: nzbfast_http::Request, body: String, ctype: &str) {
    let etag = fnv_etag(body.as_bytes());
    let (gzip_ok, unchanged) = negotiate(&req, &etag);
    if unchanged {
        return respond_304(req, &etag, NO_CACHE);
    }
    // Tiny bodies (an absent stylesheet, 404 fallbacks and the like) are
    // not worth a gzip member's overhead.
    match gzip_ok
        .then(|| {
            (body.len() >= GZIP_FLOOR)
                .then(|| gzip(body.as_bytes()))
                .flatten()
        })
        .flatten()
    {
        Some(gz) => send(req, gz, true, ctype, &etag),
        None => send(req, body.into_bytes(), false, ctype, &etag),
    }
}

/// An asset the binary carries ALREADY compressed, with its validator
/// computed at build time (`precompress_pages` in build.rs).
#[derive(Clone, Copy)]
// `pub` because `assets::MANUAL_EN`, `i18n_catalog` and `manual_i18n`
// are - `private_interfaces` refuses a `pub` item whose signature names
// a crate-private type, and http.rs in the bin is what names those
// three. The fields stay `pub(crate)`: only the TYPE crosses.
pub struct Precompressed {
    /// The gzip member. Its INFLATED bytes are what `etag` covers, and
    /// what an identity client is given.
    pub gz: &'static [u8],
    /// FNV-1a over those inflated bytes, already quoted.
    pub etag: &'static str,
}

/// The freshness every non-versioned page and asset carries: the browser
/// may keep a copy but must revalidate, so a daemon upgrade reaches the UI
/// on the next load as a 304-sized check.
const NO_CACHE: &str = "no-cache";

/// The freshness a content-addressed URL earns: the path names the bytes,
/// so a copy can never go stale under it.
const IMMUTABLE_CACHE: &str = "public, max-age=31536000, immutable";

/// Serve a build-time compressed asset with strict CSP.
///
/// The whole request is two header reads and a write: no substitution,
/// no hash, no deflate. A 304 does not even touch the body.
pub fn respond_static(req: nzbfast_http::Request, asset: Precompressed, ctype: &str) {
    respond_static_csp(req, asset, ctype, STRICT_CSP, NO_CACHE);
}

/// Serve a build-time compressed asset that arrived under its
/// content-hashed URL (`/assets/v/<ASSET_BUILD_HASH>/...`).
///
/// Same bytes, same strict CSP, same validator - only the freshness
/// differs. The URL names the bytes, so the answer is good for a year and
/// a browser must not ask again: that is the 36 revalidations a dashboard
/// load used to pay for, spent once per release instead.
pub fn respond_static_immutable(req: nzbfast_http::Request, asset: Precompressed, ctype: &str) {
    respond_static_csp(req, asset, ctype, STRICT_CSP, IMMUTABLE_CACHE);
}

/// Serve a build-time compressed standalone manual page with baseline CSP
/// (manuals still inline `ui-tokens.html` so the same files work offline in
/// DMG bundles and on GitHub Pages).
pub fn respond_manual(req: nzbfast_http::Request, asset: Precompressed, ctype: &str) {
    respond_static_csp(req, asset, ctype, MANUAL_CSP, NO_CACHE);
}

fn respond_static_csp(
    req: nzbfast_http::Request,
    asset: Precompressed,
    ctype: &str,
    csp: &str,
    cache: &str,
) {
    let (gzip_ok, unchanged) = negotiate(&req, asset.etag);
    if unchanged {
        return respond_304(req, asset.etag, cache);
    }
    let body = if gzip_ok {
        asset.gz.to_vec()
    } else {
        inflate(asset.gz)
    };
    send_csp(req, body, gzip_ok, ctype, asset.etag, csp, cache);
}

/// Which compiled-in shell page a request wants.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Shell {
    Dashboard,
    #[cfg(feature = "indexer")]
    Wall,
    /// TODO 19 (public request #4): the sign-in page. A shell like the
    /// other two rather than a `respond_page` string, so it gets the
    /// same design tokens, the same `__NZBFAST_LOCALE__` stamp and the
    /// same ETag-and-cache treatment - a login form that arrives
    /// untranslated and unthemed would be the one page in the product
    /// that looks like somebody else's.
    Login,
}

/// EVERY input that can change a served shell page.
///
/// This type is both the cache key and the only thing `render` may
/// read, and that is the entire safety argument: a substitution whose
/// input is not a field here cannot reach the page, so a cached page
/// cannot be pinned by an input the key does not know about. A
/// `__NZBFAST_*` token added to either page without a field added here
/// reddens `every_shell_substitution_is_a_key_field` below.
///
/// The shared design tokens are not a field: they are another
/// compiled-in file, constant for the life of the binary.
#[derive(PartialEq, Eq)]
struct ShellKey {
    page: Shell,
    /// §5 i18n: the daemon-default locale, stamped in so an embedded
    /// webview localizes with no saved browser pref.
    locale: String,
    /// The built-in indexer's master switch. Both pages hide whole
    /// regions when it is off, and an answer arriving with the first API
    /// response is too late: the nav, the cards and the wall's poster
    /// grid would all render, then disappear.
    index_on: bool,
    /// Spots are a third thing /wall can search, switched on
    /// independently - same reason, same timing.
    spots: bool,
    /// How many third-party Newznab accounts are configured and enabled.
    /// With the built-in indexer off, that count is what decides whether
    /// /wall is still worth a nav pill: it is the pull-search surface
    /// too, and hiding it would take the commercial indexers with it.
    indexers: usize,
    /// TODO 19: is there a login form in front of this daemon?
    ///
    /// Read by the WALL alone, which is behind the same redirect as `/`
    /// and had no sign-out control at all until 21 Sep 2026. It is
    /// stamped rather than fetched because that page has no Settings
    /// panel: the answer can only change somewhere else, which is a
    /// reload away, so a per-load request would buy nothing and a pill
    /// that appears after the first paint is worse than one that does
    /// not move. The DASHBOARD keeps reading it from the `get_config`
    /// it already makes, so switching the login on there reveals its
    /// own pill without a reload.
    web_login: bool,
    /// The exact name of this daemon's readable CSRF cookie,
    /// `nzbfast_csrf_<port>`, from the same `d.port` the session lookup
    /// in http.rs uses (`websession::csrf_cookie`, the one source).
    ///
    /// Cookies are scoped by host and path, not by port, so two daemons
    /// on one hostname each see the OTHER's cookie too. The pages used
    /// to take the first `nzbfast_csrf_*` they found, which could be the
    /// neighbour's token: sent instead of the key, it was refused (bug
    /// F4, 27 Oct 2026). Stamped rather than derived from
    /// `location.port` in the page, because behind a reverse proxy that
    /// is the proxy's port. A key field and not a constant because the
    /// cache is a process static: two daemons in one process (the test
    /// suites run several) must not share a page built for the other.
    csrf_cookie: String,
}

impl ShellKey {
    /// Read the daemon once, up front.
    ///
    /// The locale is CLONED out of its mutex HERE rather than borrowed
    /// into the response. As a temporary in the argument expression the
    /// guard lived until the `;`, so the lock was held across the gzip
    /// and the whole socket write - up to the HTTP server's 30 s write timeout
    /// on a slow reader, with every other locale reader and writer
    /// queued behind it.
    fn of(d: &Daemon, page: Shell) -> Self {
        Self {
            page,
            locale: d.ui_locale.lock_ok().clone(),
            index_on: !d.indexer_off(),
            spots: d.spot.enabled.load(Ordering::Relaxed),
            indexers: d.enabled_indexers(),
            web_login: nzbfast_daemon::websession::login_on(d),
            csrf_cookie: nzbfast_daemon::websession::csrf_cookie(d.port),
        }
    }

    /// The page this key describes, substitutions and all.
    fn render(&self) -> String {
        let (rel, embedded) = match self.page {
            Shell::Dashboard => ("dashboard.html", DASHBOARD_HTML),
            #[cfg(feature = "indexer")]
            Shell::Wall => ("wall.html", WALL_HTML),
            Shell::Login => ("login.html", LOGIN_HTML),
        };
        // DEV-ONLY: with NZBFAST_DEV_WEB_DIR exported this re-reads the
        // page from disk on every request, so an edit is a reload. Unset
        // it borrows the compiled-in `&'static str` and costs nothing.
        let src = devweb::text_or(rel, embedded);
        let bit = |on: bool| if on { "1" } else { "0" };
        let page = ui_themed(&src)
            .replace("__NZBFAST_INDEX__", bit(self.index_on))
            .replace("__NZBFAST_SPOTS__", bit(self.spots))
            .replace("__NZBFAST_INDEXERS__", &self.indexers.to_string())
            .replace("__NZBFAST_WEBLOGIN__", bit(self.web_login))
            .replace("__NZBFAST_LOCALE__", &self.locale)
            .replace("__NZBFAST_CSRF_COOKIE__", &self.csrf_cookie);
        // The content-hashed asset prefix, in the shipped build only.
        //
        // A native ES module resolves every relative import against its
        // OWN URL, so moving the shell's <link>/<script> hrefs under
        // `/assets/v/<hash>/` moves the entire module graph with them:
        // no JS changes, one module instance each, and every one of those
        // URLs is immutable. Dev mode keeps the plain prefix on purpose -
        // an edited file behind a year-long cache is exactly what the
        // override exists to avoid.
        if devweb::dev_web_dir().is_some() {
            return page;
        }
        page.replace(
            "\"/assets/",
            &format!("\"/assets/v/{}/", crate::assets::ASSET_BUILD_HASH),
        )
    }
}

/// A built shell page, kept only in the form the wire wants.
struct ShellPage {
    key: ShellKey,
    etag: String,
    body: Vec<u8>,
    /// False only if the deflate failed, which writing to a `Vec`
    /// cannot do - it is here so that impossible case degrades to an
    /// identity body instead of an empty one.
    gzipped: bool,
}

/// Built shell pages, most recently served first.
///
/// Bounded at six because a key only moves when a SETTING moves: THREE
/// pages (TODO 19 added the login form) times the handful of (locale,
/// indexer state) combinations one daemon ever serves, and a seventh
/// entry would mean someone is flipping settings while the browser
/// reloads. Only the COMPRESSED form is
/// kept - 380 KB for the dashboard rather than the 1.2 MB of the page
/// itself - because the identity client that has to pay a
/// decompression for that is rare, and the resident bytes are paid by
/// everyone.
static SHELL_CACHE: Mutex<Vec<Arc<ShellPage>>> = Mutex::new(Vec::new());
const SHELL_CACHE_MAX: usize = 6;

/// Serve the dashboard or the wall.
pub fn respond_shell(req: nzbfast_http::Request, d: &Daemon, page: Shell) {
    let entry = shell_page(ShellKey::of(d, page));
    let (gzip_ok, unchanged) = negotiate(&req, &entry.etag);
    if unchanged {
        // The point of the cache: a revalidation compares two headers.
        // It used to re-substitute and re-hash 1.2 MB to answer "you
        // already have this".
        return respond_304(req, &entry.etag, NO_CACHE);
    }
    let (body, gzipped) = match (entry.gzipped, gzip_ok) {
        (true, true) => (entry.body.clone(), true),
        (true, false) => (inflate(&entry.body), false),
        (false, _) => (entry.body.clone(), false),
    };
    send(req, body, gzipped, "text/html", &entry.etag);
}

/// The cached page for this key, built if nobody has built it yet.
///
/// DEV-ONLY caveat: the cache is keyed on daemon SETTINGS, and saving
/// `web/dashboard.html` moves none of them - so under
/// NZBFAST_DEV_WEB_DIR a cached page would be served forever and the
/// override would appear to do nothing after the first load. Dev mode
/// therefore neither reads nor writes the cache. The ETag is hashed
/// over the rendered bytes either way, so a disk edit changes the
/// validator and no browser holds a stale copy.
fn shell_page(key: ShellKey) -> Arc<ShellPage> {
    let dev = devweb::dev_web_dir().is_some();
    if !dev && let Some(hit) = promote(&key) {
        return hit;
    }
    // Built OUTSIDE the lock. This is the ~11 ms of substitution, hash
    // and deflate the whole change exists to stop repeating, and two
    // browsers arriving together must not queue behind each other for
    // it; a racing thread's copy is simply dropped at the insert below.
    let body = key.render();
    let etag = fnv_etag(body.as_bytes());
    let (body, gzipped) = match gzip(body.as_bytes()) {
        Some(gz) => (gz, true),
        None => (body.into_bytes(), false),
    };
    let built = Arc::new(ShellPage {
        key,
        etag,
        body,
        gzipped,
    });
    if dev {
        return built;
    }

    let mut cache = SHELL_CACHE.lock_ok();
    if let Some(i) = cache.iter().position(|e| e.key == built.key) {
        return cache[i].clone();
    }
    cache.insert(0, built.clone());
    cache.truncate(SHELL_CACHE_MAX);
    built
}

/// Find this key's entry and move it to the front, so the oldest
/// UNUSED page is the one a fifth key evicts.
fn promote(key: &ShellKey) -> Option<Arc<ShellPage>> {
    let mut cache = SHELL_CACHE.lock_ok();
    let at = cache.iter().position(|e| e.key == *key)?;
    let hit = cache.remove(at);
    cache.insert(0, hit.clone());
    Some(hit)
}

/// Bodies below this are not worth a gzip member's overhead.
const GZIP_FLOOR: usize = 1024;

/// FNV-1a over the served bytes, quoted as an ETag.
///
/// Not cryptographic and does not need to be: the tag only has to
/// change when the body changes. build.rs computes the same function
/// over the assets it compresses, so both kinds of page carry the same
/// shape of validator.
fn fnv_etag(body: &[u8]) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for &b in body {
        h = (h ^ b as u64).wrapping_mul(0x100000001b3);
    }
    format!("\"{h:016x}\"")
}

/// Deflate a body at the request path's level 6. `None` only if flate2
/// fails, which writing to a `Vec` does not.
fn gzip(body: &[u8]) -> Option<Vec<u8>> {
    let mut enc = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::new(6));
    enc.write_all(body).ok().and_then(|()| enc.finish().ok())
}

/// Inflate a gzip member back to the bytes its ETag covers.
///
/// Only an identity client reaches this - every browser sends
/// Accept-Encoding, `curl` does not - so the daemon pays a rare
/// decompression instead of keeping a second, larger copy of every page
/// resident for everyone.
pub(super) fn inflate(gz: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let _ = flate2::read::GzDecoder::new(gz).read_to_end(&mut out);
    out
}

/// The two request headers that decide the answer: may the body be
/// compressed, and does the client already hold this exact one?
fn negotiate(req: &nzbfast_http::Request, etag: &str) -> (bool, bool) {
    let (mut gzip_ok, mut unchanged) = (false, false);
    for hdr in req.headers() {
        if hdr.field.equiv("Accept-Encoding") {
            gzip_ok |= gzip_accepted(hdr.value.as_str());
        } else if hdr.field.equiv("If-None-Match") {
            // May carry a list; substring match is exact enough because
            // our tags are fixed-width hex in quotes.
            unchanged |= hdr.value.as_str().contains(etag);
        }
    }
    (gzip_ok, unchanged)
}

/// Attach one header, or leave the response untouched if the name/value is
/// not a legal header field.
///
/// The values here are all ASCII literals and a hex ETag, so `from_bytes`
/// cannot fail in practice - but a request path must never panic over a
/// response header, and a silently-dropped optional header is the cheapest
/// way to keep that promise.
fn with_hdr<R: std::io::Read>(
    resp: nzbfast_http::Response<R>,
    k: &str,
    v: &str,
) -> nzbfast_http::Response<R> {
    match nzbfast_http::Header::from_bytes(k.as_bytes(), v.as_bytes()) {
        Ok(h) => resp.with_header(h),
        Err(()) => resp,
    }
}

/// A revalidation that succeeded: the validator and nothing else.
///
/// `Vary: Accept-Encoding` rides along because a 304 is still negotiated
/// against the encoding: a cache that stored the gzip body must not answer
/// an identity-only client from it just because the ETag matched. The
/// freshness is the CALLER's, not a constant: a 304 has to leave a cache
/// holding the same lifetime the 200 did, or an immutable asset would be
/// revalidated on every load anyway.
fn respond_304(req: nzbfast_http::Request, etag: &str, cache: &str) {
    let _ = req.respond(revalidated(etag, cache));
}

fn revalidated(etag: &str, cache: &str) -> nzbfast_http::Response<std::io::Empty> {
    let resp = nzbfast_http::Response::empty(304);
    let resp = with_hdr(resp, "ETag", etag);
    let resp = with_hdr(resp, "Cache-Control", cache);
    with_hdr(resp, "Vary", "Accept-Encoding")
}

/// Strict CSP for all modularized app shells (`/`, `/wall`, `/login`) and
/// static assets (`/assets/*`, `/i18n/*`, `/custom.css`): no `'unsafe-inline'`,
/// no `'unsafe-eval'`, no `object-src`, no `base-uri`, self-only `form-action`.
/// Frame headers (`frame-ancestors` / `X-Frame-Options`) remain omitted per the
/// framing policy on `asset_response` (dashboard iframes `/manual` and users
/// embed the UI in Organizr).
pub const STRICT_CSP: &str = concat!(
    "default-src 'self'; ",
    "script-src 'self'; ",
    "style-src 'self'; ",
    "img-src 'self' data: blob:; ",
    "media-src 'self' blob:; ",
    "font-src 'self'; ",
    "connect-src 'self'; ",
    "object-src 'none'; ",
    "base-uri 'none'; ",
    "form-action 'self'"
);

/// Baseline CSP for standalone offline-capable manuals (`/manual*`), which
/// inline `ui-tokens.html` so the same HTML ships on GitHub Pages and in DMGs.
pub const MANUAL_CSP: &str = concat!(
    "default-src 'self'; ",
    "script-src 'self' 'unsafe-inline'; ",
    "style-src 'self' 'unsafe-inline'; ",
    "img-src 'self' data:; ",
    "font-src 'self'; ",
    "connect-src 'self'; ",
    "object-src 'none'; ",
    "base-uri 'none'; ",
    "form-action 'self'"
);

/// A 200 with the house headers and strict CSP.
fn send(req: nzbfast_http::Request, body: Vec<u8>, gzipped: bool, ctype: &str, etag: &str) {
    send_csp(req, body, gzipped, ctype, etag, STRICT_CSP, NO_CACHE);
}

fn send_csp(
    req: nzbfast_http::Request,
    body: Vec<u8>,
    gzipped: bool,
    ctype: &str,
    etag: &str,
    csp: &str,
    cache: &str,
) {
    let _ = req.respond(asset_response_with_csp(
        body, gzipped, ctype, etag, csp, cache,
    ));
}

/// The response every page and asset above goes out as.
///
/// `nosniff` because every caller names its type exactly and none wants
/// a browser second-guessing it (bug sweep 9 Nov 2026, section C: no
/// response carried it). Frame headers are deliberately NOT here: the
/// dashboard frames its own manual, and dashboards such as Organizr
/// embed SABnzbd-style UIs from a sibling origin, so which framers to
/// allow is a setting for the owner to decide, not a default to impose.
#[cfg(test)]
fn asset_response(
    body: Vec<u8>,
    gzipped: bool,
    ctype: &str,
    etag: &str,
) -> nzbfast_http::Response<std::io::Cursor<Vec<u8>>> {
    asset_response_with_csp(body, gzipped, ctype, etag, STRICT_CSP, NO_CACHE)
}

fn asset_response_with_csp(
    body: Vec<u8>,
    gzipped: bool,
    ctype: &str,
    etag: &str,
    csp: &str,
    cache: &str,
) -> nzbfast_http::Response<std::io::Cursor<Vec<u8>>> {
    let resp = nzbfast_http::Response::from_data(body);
    let resp = match gzipped {
        true => with_hdr(resp, "Content-Encoding", "gzip"),
        false => resp,
    };
    let resp = with_hdr(resp, "Content-Type", ctype);
    let resp = with_hdr(resp, "Cache-Control", cache);
    let resp = with_hdr(resp, "Vary", "Accept-Encoding");
    let resp = with_hdr(resp, "ETag", etag);
    let resp = with_hdr(resp, "X-Content-Type-Options", "nosniff");
    let resp = with_hdr(resp, "Referrer-Policy", "no-referrer");
    with_hdr(resp, "Content-Security-Policy", csp)
}

/// Does this `Accept-Encoding` value permit a gzip body?
///
/// A token scan with the ONE quality value that changes the answer:
/// `q=0` means "not acceptable", so a client that spells out
/// `gzip;q=0` (or `*;q=0` with no gzip token of its own) must get
/// identity. Plain `contains("gzip")` handed it a gzip body it had just
/// said it would not take (L11, 10 Aug sweep). Any other q is a
/// preference between encodings we do not have, and reads as plain
/// acceptance.
fn gzip_accepted(value: &str) -> bool {
    let mut wildcard: Option<bool> = None;
    for tok in value.split(',') {
        let mut parts = tok.split(';').map(str::trim);
        let name = parts.next().unwrap_or("");
        if !name.eq_ignore_ascii_case("gzip") && name != "*" {
            continue;
        }
        let ok = !parts.any(|p| {
            p.strip_prefix("q=")
                .or_else(|| p.strip_prefix("Q="))
                .and_then(|q| q.trim().parse::<f32>().ok())
                .is_some_and(|q| q <= 0.0)
        });
        // A gzip token of its own is the answer; `*` only decides when
        // gzip is not named at all.
        if name == "*" {
            wildcard = Some(ok);
        } else {
            return ok;
        }
    }
    wildcard.unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The header `name` on a built response, if present.
    fn header_value<R: std::io::Read>(r: &nzbfast_http::Response<R>, name: &str) -> Option<String> {
        r.headers()
            .iter()
            .find(|h| h.field.equiv(name))
            .map(|h| h.value.as_str().to_string())
    }

    /// Pages and assets carry `X-Content-Type-Options: nosniff` (bug
    /// sweep 9 Nov 2026, section C).
    #[test]
    fn every_page_and_asset_says_nosniff() {
        let r = asset_response(b"x".to_vec(), false, "text/html", "\"e\"");
        assert_eq!(
            header_value(&r, "X-Content-Type-Options").as_deref(),
            Some("nosniff")
        );
    }

    /// `with_hdr` is the panic-free header setter: a legal pair lands, an
    /// illegal one is dropped rather than panicking the worker thread (the
    /// old `header()` helper unwrapped `from_bytes` and could take a
    /// request down over a response header).
    #[test]
    fn with_hdr_sets_legal_headers_and_drops_illegal_ones() {
        let r = with_hdr(nzbfast_http::Response::empty(304), "ETag", "\"e\"");
        assert_eq!(
            header_value(&r, "ETag").as_deref(),
            Some("\"e\""),
            "a legal header must land"
        );
        let r = with_hdr(r, "X-Not-A-Header", "caf\u{e9}");
        assert_eq!(
            header_value(&r, "X-Not-A-Header"),
            None,
            "a non-ASCII value must be dropped, not panic"
        );
    }

    /// Every 200 asset answer varies on `Accept-Encoding`, and the 304 path
    /// says so too: a cache that stored the gzip body must not answer an
    /// identity-only client from it just because the ETag matched.
    #[test]
    fn the_asset_response_and_the_304_both_vary_on_accept_encoding() {
        let r = asset_response(b"x".to_vec(), false, "text/html", "\"e\"");
        assert_eq!(header_value(&r, "Vary").as_deref(), Some("Accept-Encoding"));
        let r = with_hdr(
            nzbfast_http::Response::empty(304),
            "Vary",
            "Accept-Encoding",
        );
        assert_eq!(
            header_value(&r, "Vary").as_deref(),
            Some("Accept-Encoding"),
            "the 304 must carry the same Vary as the 200 it revalidates"
        );
    }

    /// The served app runs under a CSP that permits nothing inline and no
    /// eval: the shells and assets carry no `on*=` handler, no `style=`
    /// attribute and no inline script, so there is nothing to whitelist.
    #[test]
    fn the_strict_csp_allows_only_self_and_bans_inline_and_eval() {
        for must in [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self'",
        ] {
            assert!(
                STRICT_CSP.contains(must),
                "strict CSP lost `{must}`: {STRICT_CSP}"
            );
        }
        assert!(
            !STRICT_CSP.contains("'unsafe-inline'"),
            "strict CSP permits inline script/style again"
        );
        assert!(
            !STRICT_CSP.contains("'unsafe-eval'"),
            "strict CSP permits eval again"
        );
    }

    /// `respond_static` (and every app page: `send`) answers with the strict
    /// CSP, and every response says `Referrer-Policy: no-referrer`.
    #[test]
    fn app_responses_carry_the_strict_csp_and_no_referrer() {
        let r = asset_response_with_csp(
            b"x".to_vec(),
            false,
            "text/html",
            "\"e\"",
            STRICT_CSP,
            NO_CACHE,
        );
        assert_eq!(
            header_value(&r, "Content-Security-Policy").as_deref(),
            Some(STRICT_CSP),
            "respond_static/send must emit the strict CSP"
        );
        assert_eq!(
            header_value(&r, "Referrer-Policy").as_deref(),
            Some("no-referrer"),
            "a served page may not leak its origin to an outbound link"
        );
    }

    /// `respond_manual` carries the manual CSP instead: the translated
    /// manuals still inline `ui-tokens.html` so they work offline, and
    /// `default-src 'self'` alone would strip that stylesheet.
    #[test]
    fn manuals_carry_the_manual_csp_and_no_referrer() {
        let r = asset_response_with_csp(
            b"x".to_vec(),
            false,
            "text/html",
            "\"e\"",
            MANUAL_CSP,
            NO_CACHE,
        );
        assert_eq!(
            header_value(&r, "Content-Security-Policy").as_deref(),
            Some(MANUAL_CSP),
            "respond_manual must emit the manual CSP"
        );
        assert!(
            MANUAL_CSP.contains("'unsafe-inline'"),
            "a manual with inlined tokens needs style-src 'unsafe-inline'"
        );
        assert_eq!(
            header_value(&r, "Referrer-Policy").as_deref(),
            Some("no-referrer")
        );
    }

    /// Every path build.rs precompressed resolves through the runtime table,
    /// inflates back to the UTF-8 source it was built from, and carries the
    /// same FNV validator the request path would compute. A missing arm here
    /// is a page asset that 404s only once a browser asks for it.
    #[test]
    fn every_web_asset_resolves_and_round_trips() {
        assert!(
            crate::assets::WEB_ASSET_PATHS.len() >= 20,
            "the generated asset table looks empty"
        );
        for (url, dev_rel) in crate::assets::WEB_ASSET_PATHS {
            let (rel, asset, ctype) = crate::assets::web_asset(url)
                .unwrap_or_else(|| panic!("{url} is in WEB_ASSET_PATHS but web_asset refuses it"));
            assert_eq!(rel, *dev_rel, "{url}: dev path drifted from the table");
            assert!(!ctype.is_empty(), "{url}: no content type");
            let plain = inflate(asset.gz);
            std::str::from_utf8(&plain)
                .unwrap_or_else(|e| panic!("{url} does not inflate to UTF-8: {e}"));
            assert_eq!(
                asset.etag,
                fnv_etag(&plain),
                "{url}: ETag covers other bytes"
            );
        }
    }

    /// The version prefix the shells link under is a 16-lowercase-hex
    /// content hash, and the shipped shells use it for EVERY asset URL.
    ///
    /// Both halves matter. A wrong-looking hash still works as a URL but
    /// stops being a validator-shaped token; and a shell that kept a bare
    /// `/assets/...` href would drag that one file (and, for a module, its
    /// whole import subgraph) back onto the no-cache path.
    #[test]
    fn embedded_shells_link_the_content_hashed_asset_prefix() {
        let hash = crate::assets::ASSET_BUILD_HASH;
        assert_eq!(hash.len(), 16, "{hash:?} is not a 16-digit hash");
        assert!(
            hash.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
            "{hash:?} is not lowercase hex"
        );
        let body = key(Shell::Dashboard).render();
        let versioned = format!("/assets/v/{hash}/dashboard/main.js");
        match devweb::dev_web_dir() {
            // Hot reload: the plain prefix stays, because a versioned URL
            // would pin a file the developer just edited.
            Some(_) => assert!(
                body.contains("src=\"/assets/dashboard/main.js\""),
                "dev mode must keep unversioned asset URLs"
            ),
            None => {
                assert!(
                    body.contains(&format!("src=\"{versioned}\"")),
                    "the shell does not link its module entry under the content hash"
                );
                assert!(
                    !body.contains("src=\"/assets/dashboard/main.js\""),
                    "the shell still links the unversioned entry point"
                );
                // Every `/assets/` URL in the page, not just the entry
                // point: one bare href would put that file (and, for a
                // module, its whole import subgraph) back on no-cache.
                let bare = format!("\"/assets/v/{hash}/");
                for (at, _) in body.match_indices("\"/assets/") {
                    assert!(
                        body[at..].starts_with(&bare),
                        "a bare /assets/ URL survived: {}",
                        &body[at..(at + 80).min(body.len())]
                    );
                }
            }
        }
    }

    /// `/assets/v/<hash>/<tail>` is the SAME asset as `/assets/<tail>`, but
    /// only the current hash may be served as immutable: a stale or bogus
    /// prefix must 404 rather than answer with today's bytes under a URL
    /// that claims to describe them.
    #[test]
    fn resolve_web_asset_serves_only_the_current_hash_immutably() {
        let hash = crate::assets::ASSET_BUILD_HASH;
        let (rel, asset, ctype, immutable) =
            crate::assets::resolve_web_asset("/assets/dashboard/main.js")
                .expect("the unversioned entry resolves");
        assert_eq!(rel, "assets/dashboard/main.js");
        assert!(!immutable, "an unversioned URL must keep revalidating");

        let url = format!("/assets/v/{hash}/dashboard/main.js");
        let (v_rel, v_asset, v_ctype, v_immutable) =
            crate::assets::resolve_web_asset(&url).expect("the versioned entry resolves");
        assert_eq!(v_rel, rel, "the version prefix changed the file");
        assert_eq!(v_ctype, ctype);
        assert_eq!(
            v_asset.etag, asset.etag,
            "the version prefix changed the bytes"
        );
        assert!(v_immutable, "a content-hashed URL must be immutable");

        let stale = match hash {
            "ffffffffffffffff" => "0000000000000000",
            _ => "ffffffffffffffff",
        };
        assert!(
            crate::assets::resolve_web_asset(&format!("/assets/v/{stale}/dashboard/main.js"))
                .is_none(),
            "a stale hash served today's bytes as immutable"
        );
        assert!(
            crate::assets::resolve_web_asset(&format!("/assets/v/{hash}/dashboard/nope.js"))
                .is_none(),
            "an unknown file under a valid hash must stay unknown"
        );
        assert!(
            crate::assets::resolve_web_asset(&format!("/assets/v/{hash}")).is_none(),
            "a version prefix with no tail names no file"
        );

        // The auth gate's own view: the tail is the same file either way.
        assert_eq!(
            crate::assets::asset_tail(&url),
            Some("dashboard/main.js"),
            "the login gate must see the unversioned tail"
        );
        assert_eq!(
            crate::assets::asset_tail("/assets/dashboard/main.js"),
            Some("dashboard/main.js")
        );
        assert_eq!(crate::assets::asset_tail("/manual"), None);
        let stale_url = format!("/assets/v/{stale}/shared/dom.js");
        assert_eq!(
            crate::assets::asset_tail(&stale_url),
            Some(format!("v/{stale}/shared/dom.js").as_str()),
            "a stale hash is not quietly treated as its unversioned twin"
        );
    }

    /// A content-addressed asset answer - 200 or 304 - is cacheable for a
    /// year, and it says so on both: a 304 that answered `no-cache` would
    /// make the browser ask again on every load anyway. Everything else
    /// keeps `no-cache`, the property that lets a daemon upgrade reach the
    /// UI on the next load.
    #[test]
    fn an_immutable_asset_is_cacheable_for_a_year_on_both_answers() {
        let r = asset_response_with_csp(
            b"x".to_vec(),
            false,
            "text/javascript; charset=utf-8",
            "\"e\"",
            STRICT_CSP,
            IMMUTABLE_CACHE,
        );
        assert_eq!(
            header_value(&r, "Cache-Control").as_deref(),
            Some("public, max-age=31536000, immutable")
        );
        for (name, want) in [
            ("Vary", "Accept-Encoding"),
            ("X-Content-Type-Options", "nosniff"),
            ("Referrer-Policy", "no-referrer"),
            ("Content-Security-Policy", STRICT_CSP),
        ] {
            assert_eq!(
                header_value(&r, name).as_deref(),
                Some(want),
                "the immutable answer dropped {name}"
            );
        }
        let re = revalidated("\"e\"", IMMUTABLE_CACHE);
        assert_eq!(
            header_value(&re, "Cache-Control").as_deref(),
            Some("public, max-age=31536000, immutable"),
            "the 304 must keep the 200's year"
        );
        assert_eq!(
            header_value(&re, "Vary").as_deref(),
            Some("Accept-Encoding")
        );
        // ...and the ordinary paths are untouched.
        let plain = asset_response(b"x".to_vec(), false, "text/html", "\"e\"");
        assert_eq!(
            header_value(&plain, "Cache-Control").as_deref(),
            Some("no-cache")
        );
        assert_eq!(
            header_value(&revalidated("\"e\"", NO_CACHE), "Cache-Control").as_deref(),
            Some("no-cache")
        );
    }

    /// `q=0` is a refusal, not a preference. The old substring scan
    /// compressed for a client that had explicitly said it could not
    /// take a compressed body (L11, 10 Aug sweep).
    #[test]
    fn a_zero_quality_gzip_is_a_refusal() {
        assert!(gzip_accepted("gzip, deflate, br"));
        assert!(gzip_accepted("gzip;q=1.0, identity;q=0.5"));
        assert!(gzip_accepted("GZIP"));
        assert!(gzip_accepted("*"));
        assert!(!gzip_accepted("gzip;q=0"));
        assert!(!gzip_accepted("deflate, gzip;q=0.0"));
        assert!(!gzip_accepted("identity"));
        assert!(!gzip_accepted(""));
        assert!(!gzip_accepted("*;q=0"));
        // A named gzip decides even when a wildcard disagrees.
        assert!(gzip_accepted("*;q=0, gzip"));
        assert!(!gzip_accepted("*, gzip;q=0"));
    }

    fn key(page: Shell) -> ShellKey {
        ShellKey {
            page,
            locale: "en".to_string(),
            index_on: true,
            spots: true,
            indexers: 2,
            web_login: true,
            csrf_cookie: nzbfast_daemon::websession::csrf_cookie(6789),
        }
    }

    /// THE risk in caching a built page: a substitution input the key
    /// does not carry pins a page built from someone else's state.
    ///
    /// So the placeholders in the pages are enumerated from the pages
    /// themselves and checked against the ones `render` actually
    /// substitutes. Adding `__NZBFAST_ANYTHING__` to dashboard.html
    /// without adding a `ShellKey` field fails here, at `cargo test`,
    /// rather than by serving one visitor another visitor's daemon.
    #[test]
    fn every_shell_substitution_is_a_key_field() {
        // The icon and token placeholders are substituted from
        // compiled-in files, so they are constant for the life of the
        // binary and need no key field; the other six are `ShellKey`'s
        // state fields.
        const KEYED: [&str; 8] = [
            "__NZBFAST_UI_ICONS__",
            "__NZBFAST_UI_TOKENS__",
            "__NZBFAST_INDEX__",
            "__NZBFAST_SPOTS__",
            "__NZBFAST_INDEXERS__",
            "__NZBFAST_LOCALE__",
            "__NZBFAST_WEBLOGIN__",
            "__NZBFAST_CSRF_COOKIE__",
        ];
        #[cfg_attr(not(feature = "indexer"), expect(unused_mut))]
        let mut pages: Vec<(&str, &str)> =
            vec![("dashboard", DASHBOARD_HTML), ("login", LOGIN_HTML)];
        #[cfg(feature = "indexer")]
        pages.push(("wall", WALL_HTML));
        for (name, src) in pages {
            for (at, _) in src.match_indices("__NZBFAST_") {
                let rest = &src[at + "__NZBFAST_".len()..];
                let end = rest
                    .find("__")
                    .unwrap_or_else(|| panic!("{name}: unterminated placeholder"));
                let found = &src[at..at + "__NZBFAST_".len() + end + 2];
                assert!(
                    KEYED.contains(&found),
                    "{name} substitutes {found}, which is not an input ShellKey carries - \
                     add a field for it, or the page cache will serve it stale"
                );
            }
        }
        // ...and nothing is left behind once they are all applied.
        assert!(
            !key(Shell::Dashboard).render().contains("__NZBFAST_"),
            "a placeholder survived rendering"
        );
    }

    /// Every field of the key has to MATTER, or it is not really an
    /// input and the enumeration above proves nothing. Flip each one in
    /// turn: each must move the bytes, and therefore the validator.
    #[test]
    fn each_key_field_changes_the_page() {
        let base = key(Shell::Dashboard);
        let rendered = base.render();
        let variants = [
            (
                "locale",
                ShellKey {
                    locale: "de".to_string(),
                    ..key(Shell::Dashboard)
                },
            ),
            (
                "index_on",
                ShellKey {
                    index_on: false,
                    ..key(Shell::Dashboard)
                },
            ),
            (
                "spots",
                ShellKey {
                    spots: false,
                    ..key(Shell::Dashboard)
                },
            ),
            (
                "indexers",
                ShellKey {
                    indexers: 0,
                    ..key(Shell::Dashboard)
                },
            ),
            (
                "csrf_cookie",
                ShellKey {
                    csrf_cookie: nzbfast_daemon::websession::csrf_cookie(6790),
                    ..key(Shell::Dashboard)
                },
            ),
        ];
        for (name, v) in variants {
            assert_ne!(v.render(), rendered, "{name} does not change the page");
            assert_ne!(
                fnv_etag(v.render().as_bytes()),
                fnv_etag(rendered.as_bytes()),
                "{name} does not change the validator"
            );
        }
        // `web_login` is NOT in that list, and leaving it out silently
        // would be exactly the hole this test exists to close: it is
        // read by the WALL alone (TODO 19), so flipping it against a
        // DASHBOARD render moves nothing and the assertion above would
        // fail for the right reason on the wrong page. Checked here
        // against its own page instead, so the field still has to
        // matter.
        #[cfg(feature = "indexer")]
        {
            let wall = key(Shell::Wall).render();
            let off = ShellKey {
                web_login: false,
                ..key(Shell::Wall)
            }
            .render();
            assert_ne!(off, wall, "web_login does not change the wall");
            assert_ne!(
                fnv_etag(off.as_bytes()),
                fnv_etag(wall.as_bytes()),
                "web_login does not change the validator"
            );
        }
    }

    /// The cache answers per key, keeps the entry stable while the
    /// inputs are, and stays bounded.
    #[test]
    fn the_cache_is_keyed_bounded_and_stable() {
        let en = shell_page(key(Shell::Dashboard));
        let de = shell_page(ShellKey {
            locale: "de".to_string(),
            ..key(Shell::Dashboard)
        });
        assert_ne!(en.etag, de.etag, "two locales, two pages");
        // The same inputs come back as the SAME entry, not a rebuild.
        let again = shell_page(key(Shell::Dashboard));
        assert_eq!(again.etag, en.etag);
        assert!(Arc::ptr_eq(&again, &en), "a hit rebuilt the page");
        // And the store never grows past its bound, however many
        // distinct keys walk through it.
        for i in 0..12 {
            let _ = shell_page(ShellKey {
                indexers: i,
                ..key(Shell::Dashboard)
            });
        }
        assert!(SHELL_CACHE.lock_ok().len() <= SHELL_CACHE_MAX);
    }

    /// Bug F4: each daemon's pages name ITS OWN CSRF cookie, exactly,
    /// and nothing else.
    ///
    /// Two daemons on one hostname share every `Path=/` cookie, so a
    /// page that took the first `nzbfast_csrf_*` it saw could send the
    /// neighbour's token and be refused with a valid key in hand. The
    /// fix stamps the exact name in here; this pins that both shells get
    /// it, that two ports get two names (and so two cache entries), and
    /// that the prefix match is gone from both pages. The browser half -
    /// which cookie the page then actually reads - is
    /// web/csrf_cookie_test.js.
    #[test]
    fn each_shell_names_only_its_own_csrf_cookie() {
        #[cfg_attr(not(feature = "indexer"), expect(unused_mut))]
        let mut pages = vec![Shell::Dashboard];
        #[cfg(feature = "indexer")]
        pages.push(Shell::Wall);
        for page in pages {
            for port in [6789u16, 6790, 443] {
                let k = ShellKey {
                    csrf_cookie: nzbfast_daemon::websession::csrf_cookie(port),
                    ..key(page)
                };
                let body = k.render();
                let want = format!("data-csrf-cookie=\"nzbfast_csrf_{port}\"");
                assert_eq!(
                    body.matches(&want).count(),
                    1,
                    "port {port}: the page must carry its own cookie name once"
                );
                for other in [6789u16, 6790, 443].into_iter().filter(|&p| p != port) {
                    assert!(
                        !body.contains(&format!("nzbfast_csrf_{other}")),
                        "port {port}: the page names port {other}'s cookie"
                    );
                }
                assert!(
                    !body.contains("__NZBFAST_CSRF_COOKIE__"),
                    "the raw CSRF placeholder reached the wire"
                );
                assert!(
                    !body.contains(r"nzbfast_csrf_\d+="),
                    "the first-match prefix read is back"
                );
            }
        }
        // Two ports, two cache entries: a page built for one daemon is
        // never handed to the other in the same process.
        let a = shell_page(ShellKey {
            csrf_cookie: nzbfast_daemon::websession::csrf_cookie(16789),
            ..key(Shell::Dashboard)
        });
        let b = shell_page(ShellKey {
            csrf_cookie: nzbfast_daemon::websession::csrf_cookie(16790),
            ..key(Shell::Dashboard)
        });
        assert_ne!(a.etag, b.etag, "two daemons shared one cached page");
    }

    /// What is cached is what goes on the wire: the stored member
    /// inflates back to the page the key describes, and the ETag covers
    /// those inflated bytes.
    #[test]
    fn the_stored_member_inflates_back_to_the_page() {
        let k = key(Shell::Dashboard);
        let want = k.render();
        let page = shell_page(k);
        assert!(page.gzipped, "the dashboard is worth compressing");
        assert_eq!(String::from_utf8(inflate(&page.body)).unwrap(), want);
        assert_eq!(page.etag, fnv_etag(want.as_bytes()));
        // A floor that says gzip is on and working, not a target ratio:
        // the page sits close to 3x, and trimming repeated hint prose
        // (the most compressible text it had) moved it just under that
        // without the member growing. 2.5x still fails loudly if the
        // body went out stored or the level was dropped.
        assert!(
            page.body.len() * 5 < want.len() * 2,
            "gzip earned its keep: {} vs {}",
            page.body.len(),
            want.len()
        );
    }

    /// The build-time half: every asset build.rs compressed inflates,
    /// and its precomputed ETag is the same FNV the request path would
    /// have produced. A mismatch here is a browser that can never
    /// revalidate.
    #[test]
    fn precompressed_assets_carry_the_validator_of_their_own_bytes() {
        let mut seen = 0;
        for lang in UI_LOCALES {
            if let Some(cat) = i18n_catalog(lang) {
                let plain = inflate(cat.gz);
                assert!(
                    serde_json::from_slice::<serde_json::Value>(&plain).is_ok(),
                    "{lang} catalogue does not inflate to JSON"
                );
                assert_eq!(cat.etag, fnv_etag(&plain), "{lang} catalogue tag");
                seen += 1;
            }
        }
        assert_eq!(
            seen,
            UI_LOCALES.len() - 1,
            "one catalogue per locale but en"
        );
        for lang in UI_LOCALES {
            let Some(man) = manual_i18n(lang) else {
                continue;
            };
            let plain = inflate(man.gz);
            assert_eq!(man.etag, fnv_etag(&plain), "{lang} manual tag");
            let plain = String::from_utf8(plain).expect("a manual is UTF-8");
            // build.rs folded the design tokens in, so the placeholder is
            // gone and the tokens themselves are there.
            assert!(
                !plain.contains("__NZBFAST_"),
                "{lang} manual kept a placeholder"
            );
            assert!(
                plain.contains("--surface:"),
                "{lang} manual lost the tokens"
            );
        }
    }
}
