//! `/api?mode=dashboard&stream=1`: the dashboard poll, pushed.
//!
//! The same payload as the poll, as server-sent events once a second, with
//! the server carrying the cursors the page would have sent back. It is a
//! `fetch` stream and not an `EventSource` on the page's side, so the key
//! and the CSRF token stay in headers.
//!
//! N open tabs used to mean N independent `dashboard_payload` builds every
//! second - N queue lock walks, N history pages, N statvfs - for tabs that
//! asked the identical question. The snapshot is now shared for one tick
//! ([`SNAPSHOT_TTL`]) and keyed on the daemon plus every parameter that
//! shapes the answer; only the events cursor stays per stream, because each
//! tab genuinely has its own. Streams are also phase-offset after their
//! first (immediate) frame, so the sharing window actually catches them
//! instead of N tabs waking in the same millisecond.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;

use super::*;

const PERIOD: Duration = Duration::from_secs(1);

/// How long one built snapshot serves every tab asking the same question.
/// Under one PERIOD, so each stream still gets a fresh `stats` block every
/// second, and comfortably over the stagger below, so the tabs that woke
/// together share one build.
const SNAPSHOT_TTL: Duration = Duration::from_millis(750);

/// Distinct questions kept at once. A handful of window/search combinations
/// is all an installation ever has open; past that the oldest is dropped.
const SNAPSHOT_ENTRIES: usize = 8;

/// One frame of this size would abort the page's reader (its own buffer cap
/// is 4 MiB), so a larger one is refused rather than half-written.
const MAX_FRAME_BYTES: usize = 4 * 1024 * 1024;

/// Spreads the first TICK of each new stream across this many steps of
/// [`STAGGER_STEP`], so N tabs opening at once do not recompute in lockstep.
const STAGGER_STEPS: u64 = 5;
const STAGGER_STEP: Duration = Duration::from_millis(50);

struct CachedSnap {
    /// `Arc::as_ptr` of the daemon the snapshot was built from: two daemons
    /// (a test harness, a restart) must never share one.
    daemon: usize,
    /// Every parameter that shaped the payload except `events`, sorted, so
    /// two tabs with the same window compare equal and exact.
    key: Vec<(String, String)>,
    at: Instant,
    payload: Value,
}

static SNAPSHOT_CACHE: Mutex<Vec<CachedSnap>> = Mutex::new(Vec::new());
static STREAM_SEQ: AtomicU64 = AtomicU64::new(0);

/// Answer `req` with the stream and return at once.
///
/// `authorised` is asked before every event, so a rotated key or a signed-out
/// session ends the stream within a second of the change.
pub(super) fn stream_dashboard(
    req: nzbfast_http::Request,
    d: &Arc<Daemon>,
    cfg_path: PathBuf,
    mut params: HashMap<String, String>,
    cors: Vec<nzbfast_http::Header>,
    authorised: impl Fn(&Daemon) -> bool + Send + 'static,
) {
    let headers = [
        ("Content-Type", "text/event-stream"),
        ("Cache-Control", "no-cache"),
        // nginx buffers a response by default, which would hold every event.
        ("X-Accel-Buffering", "no"),
    ]
    .into_iter()
    .filter_map(|(k, v)| nzbfast_http::Header::from_bytes(k, v).ok())
    .chain(cors)
    .collect();
    // Weak: an open tab must not keep a stopped daemon alive.
    let weak = Arc::downgrade(d);
    let mut tick = 0u64;
    let mut stagger = Duration::from_millis(
        (STREAM_SEQ.fetch_add(1, Ordering::Relaxed) % STAGGER_STEPS)
            * STAGGER_STEP.as_millis() as u64,
    );
    req.respond_events(headers, PERIOD, move || {
        let d = weak.upgrade()?;
        if !authorised(&d) {
            return None;
        }
        // The first frame is immediate - the page is waiting on it - and the
        // offset that spreads N tabs over the period rides on the second.
        tick += 1;
        if tick == 2 && !stagger.is_zero() {
            std::thread::sleep(std::mem::take(&mut stagger));
        }
        // Shared with every tab that asked the same question; the events
        // block is then overwritten from THIS stream's own cursor.
        let mut payload = shared_snapshot(&d, &params, &cfg_path);
        overlay_events(&mut payload, &d, &params);
        advance(&mut params, &payload);
        frame(&payload)
    });
}

/// The payload for one tick, reused from [`SNAPSHOT_CACHE`] when an entry
/// for the same daemon and the same parameters is younger than the TTL.
///
/// The cached build carries no meaningful `events` block: it is built
/// without a cursor and the caller overlays its own. That keeps every
/// per-stream value - cursor included - out of the shared entry.
fn shared_snapshot(
    d: &Arc<Daemon>,
    params: &HashMap<String, String>,
    cfg_path: &std::path::Path,
) -> Value {
    let key = snapshot_key(d, params);
    let now = Instant::now();
    {
        let cache = SNAPSHOT_CACHE.lock_ok();
        if let Some(hit) = cache.iter().find(|c| {
            c.daemon == key.0 && c.key == key.1 && now.duration_since(c.at) < SNAPSHOT_TTL
        }) {
            return hit.payload.clone();
        }
    }
    let mut base = params.clone();
    base.remove("events");
    let payload = api::queue::dashboard_payload(d, &base, cfg_path);
    let mut cache = SNAPSHOT_CACHE.lock_ok();
    let oldest = if cache.len() >= SNAPSHOT_ENTRIES {
        cache
            .iter()
            .enumerate()
            .min_by_key(|(_, c)| c.at)
            .map(|(at, _)| at)
    } else {
        None
    };
    if let Some(oldest) = oldest {
        cache.remove(oldest);
    }
    cache.push(CachedSnap {
        daemon: key.0,
        key: key.1,
        at: now,
        payload: payload.clone(),
    });
    payload
}

/// `(daemon pointer, sorted parameters other than the events cursor)`.
fn snapshot_key(
    d: &Arc<Daemon>,
    params: &HashMap<String, String>,
) -> (usize, Vec<(String, String)>) {
    let mut key: Vec<(String, String)> = params
        .iter()
        .filter(|(k, _)| k.as_str() != "events")
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    key.sort_unstable();
    (Arc::as_ptr(d) as usize, key)
}

/// Replace the shared entry's cursor-free events block with this stream's
/// own: each tab has its own place in the ring, and adopting another's
/// cursor would either replay toasts twice or swallow them.
fn overlay_events(payload: &mut Value, d: &Arc<Daemon>, params: &HashMap<String, String>) {
    let since = params.get("events").and_then(|v| v.parse::<u64>().ok());
    let (events, reset, seq) = match since {
        None => (Vec::new(), false, d.life_cursor()),
        Some(n) => d.life_since(n),
    };
    if let Some(obj) = payload.as_object_mut() {
        obj.insert("events".to_string(), json!(events));
        obj.insert("events_seq".to_string(), json!(seq));
        obj.insert("events_reset".to_string(), json!(reset));
    }
}

/// One SSE frame, or `None` to end a stream whose single frame would be
/// larger than the page's own read buffer.
fn frame(payload: &Value) -> Option<Vec<u8>> {
    let frame = format!("data: {payload}\n\n");
    if frame.len() > MAX_FRAME_BYTES {
        warn!(
            target: "http",
            "dashboard stream: a {}-byte frame is past the {} cap; ending the stream",
            frame.len(),
            MAX_FRAME_BYTES
        );
        return None;
    }
    Some(frame.into_bytes())
}

/// What the page does with an answer before it asks again.
fn advance(params: &mut HashMap<String, String>, payload: &Value) {
    for (param, field) in [
        ("queue_rev", "queue_revision"),
        ("history_rev", "history_revision"),
        ("events", "events_seq"),
    ] {
        if let Some(n) = payload.get(field).and_then(Value::as_u64) {
            params.insert(param.to_string(), n.to_string());
        }
    }
}
