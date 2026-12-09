//! The queue payload's queue-lock lifetime.
//!
//! `queue_json` used to hold `d.queue` across the speed/rate/chart reads
//! and the whole slot walk. It now snapshots the membership and drops the
//! guard before any of that (see the lock order on `Daemon`). These are
//! lock-placement oracles in the same style as `durability_tests`' idle
//! latch route test: hold one later lock, run the payload on another
//! thread, and assert the queue lock can still be taken while that thread
//! is blocked. The pre-fix shape held the queue lock and fails.
//!
//! A child of `daemon_payload_tests`, out here for the size gate; the
//! module is named for its file so `size-gate.py`'s CFG_TEST_MOD resolver
//! still reads it as test code.

use nzbfast_daemon::MutexExt;
use nzbfast_daemon::daemon::Daemon;
use nzbfast_daemon::testutil::{jv, with_daemon};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn one_job(d: &Arc<Daemon>) -> Arc<std::sync::Mutex<nzbfast_daemon::job::Job>> {
    let job = jv(
        "SABnzbd_nzo_lock01",
        "Held.Release.1080p-GRP",
        serde_json::json!({
            "total_bytes": 1_000_000u64,
            "downloaded_bytes": 10_000u64,
        }),
    );
    d.queue.lock_ok().push_back(job.clone());
    // Warm the once-per-daemon reads (statvfs, first lazy caches) so the
    // fixed sleep below measures the payload, not first-call setup.
    let _ = super::super::sabcompat::queue_json(d, &Default::default());
    job
}

/// Run `queue_json` on another thread while `held` blocks one of its
/// later locks. Returns whether the queue lock was acquirable while the
/// poller was blocked. `held` is released here so the poller can finish;
/// the payload must still describe the one row.
fn queue_stays_free_while_blocked<G>(d: &Arc<Daemon>, held: G) -> bool {
    let (tx, rx) = std::sync::mpsc::channel();
    let d2 = d.clone();
    let poller = std::thread::spawn(move || {
        let v = super::super::sabcompat::queue_json(&d2, &Default::default());
        let _ = tx.send(v["queue"]["noofslots"].as_u64());
    });
    // No hook inside queue_json, so give it time to pass the pre-lock
    // reads and block on `held`. The oracle is the assertion after this:
    // while it waits, the queue must be free. The pre-fix shape held the
    // queue guard and parks here instead.
    std::thread::sleep(Duration::from_millis(250));
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut free = false;
    while Instant::now() < deadline {
        if let Ok(g) = d.queue.try_lock() {
            drop(g);
            free = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(2));
    }
    drop(held);
    poller.join().expect("queue_json thread");
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(10))
            .expect("queue_json must finish once its lock is released"),
        Some(1),
        "the payload must still describe the one held row"
    );
    free
}

/// The per-row walk must not hold the queue lock while it waits for a
/// job record. `queue_json` blocked on `job.lock_ok()` and the queue was
/// still free - which the pre-fix shape could not say.
#[test]
fn the_queue_payload_releases_the_queue_before_it_locks_a_job() {
    with_daemon("qjson-lock-job", |d| {
        let job = one_job(d);
        let held = job.lock_ok();
        assert!(
            queue_stays_free_while_blocked(d, held),
            "queue_json held the queue lock while waiting for a job record"
        );
    });
}

/// The same proof for the speed/rate tier: `job_rates` is sampled before
/// the snapshot, so holding its window blocks the payload with no queue
/// guard alive.
#[test]
fn the_queue_payload_samples_rate_locks_before_it_takes_the_queue() {
    with_daemon("qjson-lock-rate", |d| {
        let _ = one_job(d);
        let held = d.job_win.lock_ok();
        assert!(
            queue_stays_free_while_blocked(d, held),
            "queue_json held the queue lock while sampling job_win"
        );
    });
}
