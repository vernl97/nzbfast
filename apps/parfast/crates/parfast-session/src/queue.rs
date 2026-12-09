//! The session: the job table, the scheduler, and what happens when
//! the last job finishes.
//!
//! # Serial by default, and the reason is not caution
//!
//! Every job here is already parallel inside - the verify hashes
//! members across lanes, the fold is a thread pool, the create writes
//! its volumes in parallel - so two jobs at once do not add throughput,
//! they contend for the same disk and the same
//! [`crate::runner::KnobLock`]. Concurrency above 1 exists because a
//! user with two spindles asked for it, and the Settings pane says what
//! it costs.
//!
//! # The exception: two large single-file creates
//!
//! One create over one large file is NOT parallel inside where it counts:
//! it is bound by a serial whole-file MD5 chain, and the fold beside it
//! is paced down to a few workers. So a second such create is started
//! beside a running one, at any concurrency, when [`crate::pairing`]'s
//! rule says the machine has the cores and the memory for both - and a
//! create that fails the rule stays queued. It makes no job faster; it
//! makes a queue of them finish sooner.
//!
//! # The post-queue action is REPORTED, never performed
//!
//! Sleeping or shutting down a machine is a platform call and a
//! decision a human has to be able to stop. This crate runs in a
//! library with no window and no way to ask; the host has both. So the
//! queue snapshot carries `post_action` and a `post_action_due` flag,
//! and the host is what puts a confirmation on screen and calls the
//! platform.
//!
//! # Persistence
//!
//! The queue is written to a path the HOST names - it knows where an
//! app's data directory is on its own platform and this crate does not.
//! A job that was RUNNING when the file was written comes back
//! `interrupted` rather than `running`: the process that was running it
//! is gone, and re-running is the human's call.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Condvar, Mutex};

use serde::{Deserialize, Serialize};

use crate::job::{JobKind, JobSnapshot, JobSpec, JobState};
use crate::pairing::{self, PairShape};
use crate::runner::{self, Control, Job, KnobLock, Publisher};
use crate::settings::{PostQueueAction, Settings};

/// One entry of the table.
struct Entry {
    spec: JobSpec,
    control: Arc<Control>,
    publisher: Arc<Publisher>,
    /// Live while a worker holds this job.
    running: bool,
    /// The pairing shape this job was STARTED with, when it could pair
    /// ([`pairing::shape_of`]); such a job holds the knob lock shared, and
    /// a second create is judged against this. `None` while queued and for
    /// every job that cannot pair.
    pair: Option<PairShape>,
    /// Why pairing last left this job queued, as far as its log has been
    /// told ([`PairWait`]). Reset when the job starts.
    pair_wait: PairWait,
    /// Section 5.5's "Run now": take this job before anything else
    /// queued, whatever its id. Cleared when it starts.
    ///
    /// A FLAG AND NOT A REORDERED TABLE. The table is a `BTreeMap` on
    /// the id, so iteration IS submission order and the display and the
    /// scheduler read one ordering rather than two that can disagree.
    /// The Windows lane's workaround for the missing verb - raise the
    /// concurrency, or resume the selected job and let the scheduler
    /// reach it next - starts everything queued ahead of it too, which
    /// is a different thing from running one job now.
    run_next: bool,
}

/// Why a create with a pairing shape was left queued beside a running
/// one, kept on its entry so the log hears each reason ONCE.
///
/// The scheduler comes round at least every 100 ms and asks the rule
/// again each time, so a line per refusal is a log that fills with the
/// same sentence. A line is written when the reason CHANGES: a different
/// running job, or a different clause of [`pairing::Refusal`]. The numbers
/// inside a clause are not part of the comparison, because the pacer's
/// width moves by a worker or two while it settles (20 to 22 on the
/// rotational Synology, research/PARFAST-SINGLE-FILE-MD5-HEADROOM-2026-09-13.md
/// addendum 7), and a line per wobble is the per-tick log again.
///
/// `NotSettled` IS NOT LOGGED WHEN IT IS SEEN. It is the normal state for
/// the first moments of every create - the pacer has not published a
/// width yet - so a line for it would stand on nearly every job that later
/// pairs. It is logged only if it is STILL the reason when the running
/// create finishes: that is the case where it was never transient (a
/// running create that never paces, such as a file under the fused
/// route's size floor, keeps it for its whole run), and without the line
/// that wait would carry no reason at all. And only if nothing else was
/// said beside that job: a paced create drops its published width before
/// its worker returns (the cap is released when the hashing ends, and the
/// volumes are still being written), so an unsettled pacer is the last
/// thing seen before almost every finish, and a line for it after a
/// "needs N cores" line would contradict the true one.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct PairWait {
    /// The refusal the log was last told, and the running job it named.
    said: Option<(i64, pairing::Refusal)>,
    /// The running job the latest attempt found unsettled, when that was
    /// the latest attempt's reason.
    unsettled_beside: Option<i64>,
}

impl PairWait {
    /// A pair attempt beside `first` was refused: the line to log, when
    /// this is a reason the log has not been told.
    fn refused(&mut self, first: i64, why: pairing::Refusal) -> Option<String> {
        if let pairing::Refusal::NotSettled { .. } = why {
            self.unsettled_beside = Some(first);
            return None;
        }
        self.unsettled_beside = None;
        let same = |(id, said): (i64, pairing::Refusal)| {
            id == first && std::mem::discriminant(&said) == std::mem::discriminant(&why)
        };
        if self.said.is_some_and(same) {
            return None;
        }
        self.said = Some((first, why));
        Some(refusal_line(first, why))
    }

    /// Job `first` finished: the line to log, when the latest attempt beside
    /// it was refused for want of a settled pacer.
    fn beside_finished(&mut self, first: i64) -> Option<String> {
        if self.unsettled_beside != Some(first) {
            return None;
        }
        self.unsettled_beside = None;
        if self.said.is_some_and(|(id, _)| id == first) {
            return None;
        }
        Some(refusal_line(
            first,
            pairing::Refusal::NotSettled { paced_creates: 0 },
        ))
    }
}

/// The log line for one refusal, in the "Started beside" line's voice.
/// Hard-coded English like that line: the log tail is not catalogued.
fn refusal_line(first: i64, why: pairing::Refusal) -> String {
    use pairing::Refusal;
    let reason = match why {
        Refusal::Knobs => "the two jobs set different threads, memory or solver settings, \
                           and the engine has one of each"
            .to_string(),
        Refusal::Floor { cores } => format!(
            "this computer has {cores} cores, too few to give two large single-file creates \
             room each"
        ),
        Refusal::NotSettled { .. } => format!(
            "job {first} finished without settling on how many cores it needed, so there \
             was nothing to judge a second create against"
        ),
        Refusal::Cores { need, have } => {
            format!("two creates at once would need {need} cores and this computer has {have}")
        }
        Refusal::Route => "the memory left beside it is too little for this create to run \
                           the way two at once need"
            .to_string(),
    };
    format!("Not started beside job {first}: {reason}. It runs when a slot is free.")
}

/// What `pf_queue_snapshot` answers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QueueSnapshot {
    pub paused: bool,
    pub concurrency: u32,
    pub post_action: String,
    /// The queue has drained and the action above has not been carried
    /// out yet. An ADDITION to section 4.5, because the action is the
    /// HOST's to perform and it needs to be told when.
    pub post_action_due: bool,
    pub jobs: Vec<JobSnapshot>,
}

/// The [`Persisted::version`] this build writes, and the newest it reads.
const PERSISTED_VERSION: u32 = 1;

/// The job ids a restored queue may keep: positive, and far enough below
/// `i64::MAX` that `+ 1` never overflows (and inside the 2^53 a JSON double
/// holds exactly). Any other id is re-issued on load (PF-20).
const RESTORED_ID_RANGE: std::ops::RangeInclusive<i64> = 1..=(1 << 53);

/// What the persisted file holds. A version field so a later shape can
/// be read or discarded on purpose rather than by a parse error.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Persisted {
    version: u32,
    settings: Settings,
    jobs: Vec<PersistedJob>,
    /// The QUEUE's pause (`Session::set_queue_paused`). Here and not in
    /// `Settings`, so a `set_settings` cannot clobber it. It was not
    /// stored at all: a user who paused the queue to hold a batch (a
    /// repair with purge, a posting set with overwrite) and quit found
    /// the whole batch running at the next launch (18 Nov 2026 Mythos
    /// sweep B196). Defaulted, so a store older than the field reads as
    /// it always did.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    queue_paused: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedJob {
    spec: JobSpec,
    snapshot: JobSnapshot,
    /// Paused while queued (`Session::set_job_paused`): restored HELD.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    held: bool,
}

/// The session a host holds one of.
pub struct Session {
    inner: Arc<Inner>,
}

struct Inner {
    jobs: Mutex<BTreeMap<i64, Entry>>,
    next_id: AtomicI64,
    settings: Mutex<Settings>,
    paused: AtomicBool,
    /// Set when the queue drains with an action pending; cleared when
    /// the host says it has dealt with it, or when a new job arrives.
    post_action_due: AtomicBool,
    /// The LATCH behind that flag. Clearing `post_action_due` says the
    /// host has dealt with this drain; without a second bit the queue
    /// is still drained on the next tick and the action falls due again
    /// immediately, which is a machine that will not stay awake. Only a
    /// new job lowers this.
    post_action_fired: AtomicBool,
    knobs: Arc<KnobLock>,
    wake: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
    /// Where the table is written, if the host asked for persistence.
    store: Mutex<Option<PathBuf>>,
    /// Held across a whole `persist` - the snapshot AND its publication.
    /// See [`Inner::persist`].
    persist_lock: Mutex<()>,
    /// The scheduler's own wake, so a submit or a resume does not wait
    /// for a poll interval.
    tick: Condvar,
    tick_lock: Mutex<()>,
    stopping: AtomicBool,
    /// Test-only: hold `maybe_post_action` off, so a test can stand in
    /// the gap between the last job finishing and the scheduler's next
    /// pass, which is otherwise at most 100 ms wide and not raceable.
    #[cfg(test)]
    post_action_held: AtomicBool,
    /// Test-only: park `start_due` between its first reads (the pause and
    /// the settings) and its look at the table, the window `open_store`
    /// raced (F04). `start_due_parked` says a pass is standing in it.
    #[cfg(test)]
    start_due_held: AtomicBool,
    #[cfg(test)]
    start_due_parked: AtomicBool,
    /// Test-only: park `submit` after it has read the host's wake for
    /// the new job and before the job is in the table, the window a
    /// `set_wake` on another thread lost the new job through (30 Nov
    /// 2026 sweep, item 64). `submit_parked` says a submit is in it.
    #[cfg(test)]
    submit_held: AtomicBool,
    #[cfg(test)]
    submit_parked: AtomicBool,
}

impl Session {
    /// A fresh session. `settings` is `None` for the defaults, which is
    /// what `pf_session_new(NULL)` means.
    pub fn new(settings: Option<Settings>) -> Session {
        // The per-block verify verdict, which parfast 1.5.0-beta.3 made
        // its default (d89e1027da): the engine's tier is process-global
        // and OFF until a surface chooses, and until 13 Sep 2026 no
        // surface in this app did, so every check here ran the
        // whole-file MD5 chain on one thread - 11 s against 0.5 s on an
        // 8.86 GB member. The CLI's `--slow` has no counterpart in the
        // app yet; when it gets one it lands as a Settings field and
        // this call reads it.
        nzbkit::par2::set_fast_check(true);
        let inner = Arc::new(Inner {
            jobs: Mutex::new(BTreeMap::new()),
            next_id: AtomicI64::new(1),
            settings: Mutex::new(settings.unwrap_or_default()),
            paused: AtomicBool::new(false),
            post_action_due: AtomicBool::new(false),
            post_action_fired: AtomicBool::new(false),
            knobs: KnobLock::new(),
            wake: Mutex::new(None),
            store: Mutex::new(None),
            persist_lock: Mutex::new(()),
            tick: Condvar::new(),
            tick_lock: Mutex::new(()),
            stopping: AtomicBool::new(false),
            #[cfg(test)]
            post_action_held: AtomicBool::new(false),
            #[cfg(test)]
            start_due_held: AtomicBool::new(false),
            #[cfg(test)]
            start_due_parked: AtomicBool::new(false),
            #[cfg(test)]
            submit_held: AtomicBool::new(false),
            #[cfg(test)]
            submit_parked: AtomicBool::new(false),
        });
        let scheduler = Arc::clone(&inner);
        // ONE scheduler thread, which starts workers. It is the only
        // thing that decides what runs, so "concurrency" has exactly
        // one reader and a change to it cannot race two starts.
        std::thread::Builder::new()
            .name("parfast-queue".to_string())
            .spawn(move || scheduler_loop(scheduler))
            .expect("the queue scheduler thread");
        Session { inner }
    }

    /// Install the host's wake. It carries no data, may be called from
    /// ANY thread, and fires whenever a snapshot would differ from the
    /// last one handed out.
    ///
    /// THE TABLE LOCK IS TAKEN FIRST AND HELD ACROSS THE WHOLE INSTALL,
    /// and [`Session::submit`] reads the wake for a new job under that
    /// same lock. With the wake written before the table was locked, and
    /// `submit` reading it before it locked the table to insert, a submit
    /// on another thread could read the OLD wake, this call could then
    /// write the new one and walk a table the job was not in yet, and the
    /// job went in carrying the old wake - so a host that installed its
    /// wake while a job was being queued was never woken for that job
    /// (30 Nov 2026 sweep, item 64). Holding the table across the write
    /// also orders two racing `set_wake` calls: whichever writes last is
    /// the wake every publisher ends up with. Lock order is table, then
    /// wake, which is `open_store`'s order too. Nothing is rung here, so
    /// no host code runs under the lock.
    pub fn set_wake(&self, f: Option<Arc<dyn Fn() + Send + Sync>>) {
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        *self.inner.wake.lock().unwrap_or_else(|p| p.into_inner()) = f.clone();
        for e in jobs.values() {
            e.publisher.set_wake(wake_box(f.clone()));
        }
    }

    /// Queue a job and answer its id.
    pub fn submit(&self, spec: JobSpec) -> i64 {
        let id = self.inner.next_id.fetch_add(1, Ordering::SeqCst);
        let low = matches!(&spec, JobSpec::Create { create } if create.perf.low_priority)
            || matches!(&spec, JobSpec::PostingSet { posting_set } if posting_set.perf.low_priority)
            || self
                .inner
                .settings
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .performance
                .low_priority;
        let mut snap = JobSnapshot::queued(id, spec.kind(), now_rfc3339(), low);
        snap.title = spec.subject();
        let publisher = Publisher::new(snap);
        // The wake is read UNDER the table lock, so a `set_wake` racing
        // this submit either lands before the read or walks a table that
        // already holds the job - see [`Session::set_wake`].
        let mut jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        publisher.set_wake(wake_box(
            self.inner
                .wake
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .clone(),
        ));
        #[cfg(test)]
        while self.inner.submit_held.load(Ordering::SeqCst) {
            self.inner.submit_parked.store(true, Ordering::SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
        jobs.insert(
            id,
            Entry {
                spec,
                control: Control::new(),
                publisher,
                running: false,
                pair: None,
                pair_wait: PairWait::default(),
                run_next: false,
            },
        );
        // Lowered UNDER the table lock, which `maybe_post_action` also
        // holds from its "is the queue drained?" read through its raising
        // of these two flags. With either half outside the lock, a drain
        // judged an instant before this insert raised `post_action_due`
        // an instant after this lowered it: the host was told to sleep
        // the machine with a job sitting queued, and the latch then
        // stayed up through the whole of the new batch.
        self.inner.post_action_due.store(false, Ordering::SeqCst);
        self.inner.post_action_fired.store(false, Ordering::SeqCst);
        drop(jobs);
        self.inner.kick();
        self.inner.persist();
        id
    }

    /// One job's snapshot, or `None` for an id nothing answers.
    pub fn job(&self, id: i64) -> Option<JobSnapshot> {
        self.inner
            .jobs
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .get(&id)
            .map(|e| e.publisher.get())
    }

    /// The whole table.
    pub fn snapshot(&self) -> QueueSnapshot {
        let s = self
            .inner
            .settings
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        QueueSnapshot {
            paused: self.inner.paused.load(Ordering::SeqCst),
            concurrency: s.concurrency,
            post_action: s.post_queue_action.as_str().to_string(),
            post_action_due: self.inner.post_action_due.load(Ordering::SeqCst),
            jobs: jobs.values().map(|e| e.publisher.get()).collect(),
        }
    }

    /// Cancel a job. A queued job is cancelled at once; a running one
    /// at its next honouring point (see [`crate::runner`]).
    ///
    /// A QUEUED job's cancellation is PERSISTED here and not left to the
    /// worker that would otherwise have saved it. There is no such
    /// worker: the scheduler never selects a cancelled entry, so on a
    /// paused queue - or on any queue the process leaves before the
    /// entry would have been reached - nothing ever wrote the terminal
    /// state down, and the job came back `Queued` after a relaunch and
    /// ran. Terminal states are the queue's own to record.
    ///
    /// A FINISHED job is refused, as `set_job_paused` and `remove`
    /// refuse one. `settled` below is "no worker holds it", which is
    /// true of a finished job too, so a Cancel pressed on a Done repair
    /// (or one that landed between the worker publishing Done and
    /// letting go of `running`) rewrote it to Cancelled with its result
    /// still attached - a finished job reporting that it never finished.
    pub fn cancel(&self, id: i64) -> bool {
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(e) = jobs.get(&id) else {
            return false;
        };
        if e.publisher.get().state.finished() {
            return false;
        }
        e.control.cancel();
        let settled = !e.running;
        if settled {
            // `update_quiet`, because this lock is still held: see
            // [`crate::runner::Publisher::update_quiet`].
            e.publisher.update_quiet(|s| {
                s.state = JobState::Cancelled;
                s.phase_text = "Cancelled".to_string();
            });
        }
        drop(jobs);
        if settled {
            self.inner.persist();
        }
        self.inner.kick();
        self.inner.ring();
        true
    }

    pub fn set_job_paused(&self, id: i64, paused: bool) -> bool {
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(e) = jobs.get(&id) else {
            return false;
        };
        if e.publisher.get().state.finished() {
            return false;
        }
        e.control.set_paused(paused);
        // A job with no worker is HELD: it shows `paused` and `pick` skips
        // it until it is resumed back to `queued`. It used to stay `queued`
        // and be started anyway, parking in a slot (Mythos sweep 18 Nov
        // 2026, G-F9). Written through, and restored HELD (`PersistedJob::
        // held`), so a relaunch neither runs it nor calls it finished.
        let idle = !e.running;
        e.publisher.update_quiet(|s| {
            s.state = match (s.state, paused) {
                (JobState::Running, true) => JobState::Paused,
                (JobState::Queued, true) if idle => JobState::Paused,
                (JobState::Paused, false) if idle => JobState::Queued,
                (JobState::Paused, false) => JobState::Running,
                (other, _) => other,
            };
        });
        drop(jobs);
        if idle {
            self.inner.persist();
        }
        self.inner.kick();
        self.inner.ring();
        true
    }

    /// Remove a FINISHED job. A running or queued one is refused: a
    /// host that wants it gone cancels it first, and a remove that
    /// silently cancelled would lose work on a misclick.
    pub fn remove(&self, id: i64) -> bool {
        let mut jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(e) = jobs.get(&id) else {
            return false;
        };
        if !e.publisher.get().state.finished() {
            return false;
        }
        jobs.remove(&id);
        drop(jobs);
        self.inner.persist();
        self.inner.ring();
        true
    }

    /// Section 5.5's "Run now": take this job before anything else
    /// queued. Refused for a job that is already running or finished -
    /// there is nothing to bring forward.
    ///
    /// It does NOT interrupt what is running, and it does not raise the
    /// concurrency: on a serial queue the effect is that this job is
    /// the next one started. Marking a second job while the first is
    /// still waiting leaves both marked, and they start in submission
    /// order among themselves.
    pub fn run_next(&self, id: i64) -> bool {
        let mut jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(e) = jobs.get_mut(&id) else {
            return false;
        };
        if e.running || e.publisher.get().state != JobState::Queued {
            return false;
        }
        e.run_next = true;
        drop(jobs);
        self.inner.kick();
        self.inner.ring();
        true
    }

    pub fn set_low_priority(&self, id: i64, on: bool) -> bool {
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(e) = jobs.get(&id) else {
            return false;
        };
        e.publisher.update_quiet(|s| s.low_priority = on);
        drop(jobs);
        self.inner.ring();
        true
    }

    pub fn set_queue_paused(&self, paused: bool) {
        self.inner.paused.store(paused, Ordering::SeqCst);
        // Written through, as `set_concurrency` is, so a relaunch keeps
        // the queue held (`Persisted::queue_paused`, B196).
        self.inner.persist();
        self.inner.kick();
        self.inner.ring();
    }

    /// Both of these are `Settings` fields, and `Settings` is what the
    /// store carries - so both are PERSISTED, as `set_settings` is. They
    /// were not: a concurrency or a power action chosen through these
    /// two doors reached the file only if some later submit, cancel or
    /// worker happened to write it, and was otherwise gone at relaunch.
    pub fn set_concurrency(&self, n: u32) {
        self.inner
            .settings
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .concurrency = n.max(1);
        self.inner.kick();
        self.inner.persist();
        self.inner.ring();
    }

    pub fn set_post_action(&self, action: PostQueueAction) {
        self.inner.write_settings(|s| s.post_queue_action = action);
        self.inner.persist();
        self.inner.ring();
    }

    /// The host has carried out (or declined) the post-queue action.
    pub fn clear_post_action_due(&self) {
        self.inner.post_action_due.store(false, Ordering::SeqCst);
        self.inner.ring();
    }

    pub fn settings(&self) -> Settings {
        self.inner
            .settings
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    pub fn set_settings(&self, s: Settings) {
        // The whole struct carries `post_queue_action`, so this is a
        // door to choosing the action as much as `set_post_action` is.
        self.inner.write_settings(|held| *held = s);
        self.inner.kick();
        self.inner.persist();
        self.inner.ring();
    }

    /// "Clear remembered checksums": delete every record in the per-user
    /// digest store (`nzbkit::digest_cache`) that creates and full checks
    /// consult while `performance.digest_cache` is on, and answer how many
    /// files went. The store the runner opens is the one at the default
    /// location, so that is the one cleared. A platform that names no
    /// per-user cache folder, and a store never created, both answer 0.
    ///
    /// Safe beside a running job, which is why it is not refused while
    /// one runs: a record removed after a lookup read it changes nothing,
    /// one removed before is a miss, and a writer whose temp file went has
    /// its rename fail, which the store counts and the job does not see.
    pub fn clear_digest_cache(&self) -> Result<usize, String> {
        clear_digest_store(nzbkit::digest_cache::DigestCache::at_default_location())
    }

    /// Persist the table to `path` from now on, and load whatever is
    /// already there. A file that cannot be read is REPORTED and never
    /// deleted: a host that silently dropped a queue it could not read
    /// would lose a night's work to a one-character bug.
    ///
    /// # What happens to a store this build cannot use
    ///
    /// It used to stay where it was with the path ARMED, so the very next
    /// submit, cancel or settings write renamed a fresh table over the
    /// file the paragraph above promises to keep - and both hosts drop the
    /// error. Two cases now, decided by reading `version` ALONE first:
    ///
    /// * **Written by a NEWER build** (`version` above this build's): the
    ///   file is left exactly where it is and the store is NOT armed, so
    ///   this session persists nothing and the newer build finds its queue
    ///   intact on its next launch. The error says so.
    /// * **Unreadable for any other reason** - zero length, torn by a
    ///   crash, hand-edited, a shape this build does not know: the file is
    ///   moved aside to `<name>.unreadable-<seconds>-<pid>` (never deleted),
    ///   the path IS armed, and the error names where the file went. Not
    ///   arming here made a single torn write permanent and invisible:
    ///   nothing was persisted ever again until someone found the file
    ///   and deleted it by hand. If the move itself fails, nothing is
    ///   armed, for the newer-build reason.
    ///
    /// # Ids already handed out are kept
    ///
    /// A host that submits before it opens its store already holds ids
    /// for those jobs. The counter only moves FORWARD here, and a
    /// restored job whose id is already in the table takes a fresh one
    /// rather than replacing the live entry under it.
    pub fn open_store(&self, path: &Path) -> Result<usize, String> {
        let text = match std::fs::read(path) {
            Ok(t) => t,
            // Nothing there yet is the ordinary first run.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                *self.inner.store.lock().unwrap_or_else(|p| p.into_inner()) =
                    Some(path.to_path_buf());
                return Ok(0);
            }
            Err(e) => return self.set_aside(path, &e.to_string()),
        };
        // `version` exists so a later shape is "read or discarded on
        // purpose rather than by a parse error" - and it is read on its
        // OWN, so a newer shape this build cannot parse is still known to
        // be newer, and left for the build that can.
        #[derive(Deserialize)]
        struct VersionOnly {
            version: u32,
        }
        if let Ok(v) = serde_json::from_slice::<VersionOnly>(&text)
            && v.version > PERSISTED_VERSION
        {
            return Err(format!(
                "{}: written by a newer parfast (queue format {}, this build reads {}); \
                 left untouched, and this session's queue is not saved",
                path.display(),
                v.version,
                PERSISTED_VERSION
            ));
        }
        let loaded: Persisted = match serde_json::from_slice(&text) {
            Ok(l) => l,
            Err(e) => return self.set_aside(path, &e.to_string()),
        };
        *self.inner.store.lock().unwrap_or_else(|p| p.into_inner()) = Some(path.to_path_buf());
        // THE SETTINGS AND THE PAUSE FIRST, before one restored job is in
        // the table. They were restored after it, so a scheduler pass in
        // between - the scheduler starts with the session and ticks every
        // 100 ms, and a host opens its store a window or two later - found
        // a held job, an unpaused queue and the default settings, and
        // started it (19 Nov 2026 sweep F04). `start_due` reads both again
        // under the table lock, so a pass that read them before this sees
        // either no restored job or these values.
        *self
            .inner
            .settings
            .lock()
            .unwrap_or_else(|p| p.into_inner()) = loaded.settings;
        // A STORED PAUSE HOLDS, so not one restored job starts on the way
        // in (B196). Only ever towards paused: a host that paused the queue
        // before opening its store keeps it paused whatever the store says,
        // and resuming is the human's call.
        if loaded.queue_paused {
            self.inner.paused.store(true, Ordering::SeqCst);
        }
        let mut jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let wake = self
            .inner
            .wake
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        // Past every restored id FIRST, so an id taken for a collision
        // below cannot land on a restored job further down the file.
        //
        // Only ids in [`RESTORED_ID_RANGE`] count: the file is wire data,
        // and an id at `i64::MAX` made `max + 1` overflow (a panic in debug,
        // a wrap to `i64::MIN` in release and every later id colliding).
        // An id outside the range is re-issued below, as a collision is
        // (Gemini 4 sweep PF-20).
        let restored_max = loaded
            .jobs
            .iter()
            .map(|j| j.snapshot.id)
            .filter(|id| RESTORED_ID_RANGE.contains(id))
            .max()
            .unwrap_or(0);
        self.inner
            .next_id
            .fetch_max(restored_max + 1, Ordering::SeqCst);
        let mut max = 0i64;
        for pj in loaded.jobs {
            let mut snap = pj.snapshot;
            // The process that was running this is gone; a job HELD while
            // queued never had one, and comes back held and resumable.
            let held = pj.held && snap.state == JobState::Paused;
            if !held && matches!(snap.state, JobState::Running | JobState::Paused) {
                snap.state = JobState::Interrupted;
                snap.phase_text = "Interrupted".to_string();
            }
            // From the spec, not the file: a store older than the field
            // has none, and the spec is what the name is OF.
            snap.title = pj.spec.subject();
            // An id this session already handed out (see the doc above).
            if jobs.contains_key(&snap.id) || !RESTORED_ID_RANGE.contains(&snap.id) {
                snap.id = self.inner.next_id.fetch_add(1, Ordering::SeqCst);
            }
            max = max.max(snap.id);
            let publisher = Publisher::new(snap.clone());
            publisher.set_wake(wake_box(wake.clone()));
            let control = Control::new();
            control.set_paused(held);
            jobs.insert(
                snap.id,
                Entry {
                    spec: pj.spec,
                    control,
                    publisher,
                    running: false,
                    pair: None,
                    pair_wait: PairWait::default(),
                    run_next: false,
                },
            );
        }
        let n = jobs.len();
        // A RESTORED batch has already had whatever post-queue action it
        // was going to have. The action is armed by the queue DRAINING,
        // and the drain happened in the session that ran these jobs -
        // but `post_action_fired` was never persisted, so a fresh
        // session that restored a finished table plus a saved "Sleep"
        // found a drained queue on its first scheduler tick and armed it
        // again. The host reads the flag and sleeps the machine, on a
        // launch during which nothing ran. So the latch is raised HERE,
        // over the restored jobs, and lowered again by the next `submit`
        // exactly as it always was: a new batch legitimately re-arms the
        // action, a relaunch never does.
        //
        // The flag is raised only when there is something finished to
        // have finished: an empty store leaves a fresh session alone,
        // and so does one holding work still to do - that queue has not
        // drained yet and its drain is the host's to act on.
        if n > 0 && jobs.values().all(|e| e.publisher.get().state.finished()) {
            self.inner.post_action_fired.store(true, Ordering::SeqCst);
        }
        drop(jobs);
        self.inner
            .next_id
            .fetch_max(max.saturating_add(1), Ordering::SeqCst);
        self.inner.kick();
        Ok(n)
    }
}

impl Session {
    /// [`Session::open_store`]'s answer to a store it cannot read: move it
    /// aside, arm the path, and say both. See there.
    fn set_aside(&self, path: &Path, why: &str) -> Result<usize, String> {
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let mut aside = path.as_os_str().to_owned();
        aside.push(format!(".unreadable-{secs}-{}", std::process::id()));
        let aside = PathBuf::from(aside);
        if let Err(e) = std::fs::rename(path, &aside) {
            return Err(format!(
                "{}: {why}; it could not be moved aside ({e}), so it is left as it is and \
                 this session's queue is not saved",
                path.display()
            ));
        }
        *self.inner.store.lock().unwrap_or_else(|p| p.into_inner()) = Some(path.to_path_buf());
        Err(format!(
            "{}: {why}; the file was kept as {} and a new queue is saved in its place",
            path.display(),
            aside.display()
        ))
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.inner.stopping.store(true, Ordering::SeqCst);
        // Every job is cancelled: the scheduler is about to stop
        // starting work, and a worker still hashing a 200 GiB set would
        // otherwise outlive the session that owns its snapshot.
        //
        // AND THE WAKE GOES WITH THEM. A worker holds an `Arc` of its
        // publisher, so it outlives this `Session` and keeps publishing
        // until it reaches its next honouring point - and the wake it
        // rings is the host's function pointer over the host's own
        // context. `pf_session_free` does not wait for workers (it says
        // so), so a direct C caller that frees that context as soon as
        // free returns was being called back through it. Dropping the
        // wakes here closes all of it but the callback that is already
        // running, which no amount of locking can close and which
        // `parfast-ffi/API.md` now states as the host's obligation.
        //
        // AND THE STORE IS WRITTEN ONCE MORE AND THEN DISARMED, before
        // a single cancel goes out. The cancels below are the SESSION
        // ending, not a user's choice, but each worker they reach
        // finishes Cancelled and persisted that on its way out - so a
        // job that was running when the app quit came back `cancelled`,
        // and not `interrupted` as the module doc promises, whenever the
        // process outlived its session by long enough for the worker to
        // unwind. Written here it is saved as running (which a reload
        // reads as interrupted); disarmed, nothing a winding-down worker
        // does can write over that.
        self.inner.persist();
        *self.inner.store.lock().unwrap_or_else(|p| p.into_inner()) = None;
        let jobs = self.inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        for e in jobs.values() {
            e.control.cancel();
            e.publisher.set_wake(None);
        }
        drop(jobs);
        *self.inner.wake.lock().unwrap_or_else(|p| p.into_inner()) = None;
        self.inner.kick();
    }
}

impl Inner {
    /// Change the settings, and raise the post-action latch when this
    /// change CHOSE an action - from None to anything else - over a queue
    /// that has ALREADY drained: what finished before the action existed
    /// has had its drain (see [`maybe_post_action`]).
    ///
    /// Only that change. An action that was already chosen when the queue
    /// drained is ARMED for that drain, and must stay armed however often
    /// it is written back - the Windows host writes the whole settings
    /// struct on every toggle, and the mac host re-sends it when Settings
    /// opens, so a latch raised on any write over a drained queue
    /// swallowed a "Shut down when done" chosen before the batch whenever
    /// a save landed between the last job finishing and the scheduler's
    /// next pass. Switching one action for another keeps it armed too.
    ///
    /// The write and the latch decision are made under ONE hold of the
    /// settings lock, and the latch under the table lock, where
    /// `maybe_post_action` reads it. With the action written first and the
    /// latch raised after, a scheduler pass in between saw the new action
    /// on a drained, unlatched queue and fired it.
    fn write_settings(&self, write: impl FnOnce(&mut Settings)) {
        let mut held = self.settings.lock().unwrap_or_else(|p| p.into_inner());
        let before = held.post_queue_action;
        write(&mut held);
        if before == PostQueueAction::None && held.post_queue_action != PostQueueAction::None {
            let jobs = self.jobs.lock().unwrap_or_else(|p| p.into_inner());
            if drained(&jobs) {
                self.post_action_fired.store(true, Ordering::SeqCst);
            }
        }
    }

    fn kick(&self) {
        let _g = self.tick_lock.lock().unwrap_or_else(|p| p.into_inner());
        self.tick.notify_all();
    }

    /// Ring the host's wake, holding NOTHING while it runs.
    ///
    /// The handle is cloned out and the mutex released first: API.md
    /// promises a wake handler may call straight back in, and
    /// `Session::set_wake` is one of the doors it may use.
    fn ring(&self) {
        let held = self
            .wake
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .as_ref()
            .map(Arc::clone);
        if let Some(w) = held {
            w();
        }
    }

    /// Write the table, if a store was opened. Best effort by design:
    /// a queue file that cannot be written must not stop the job that
    /// is running.
    ///
    /// # Why the whole transaction is under one lock
    ///
    /// Every mutating door calls this - submit, cancel, remove,
    /// set_settings, and a worker finishing - and the GUI's thread and
    /// the job threads reach them at once. This used to take its
    /// snapshot, drop every lock, and then write ONE fixed
    /// `<store>.json.tmp`, with no ordering anywhere: an older snapshot
    /// that got delayed between those two steps replaced a newer one, two
    /// writers truncated and wrote the SAME temporary inode, and one
    /// could rename that half-written inode into place while the other
    /// was still writing it - which is precisely the atomic replacement
    /// the temporary file exists to provide. The guard below spans
    /// snapshot generation through publication, so the writer that
    /// publishes last is the one that read the table last; the unique
    /// temporary name is the second belt, for a second PROCESS pointed at
    /// the same store, which no lock in here can reach.
    fn persist(&self) {
        let _txn = self.persist_lock.lock().unwrap_or_else(|p| p.into_inner());
        let store = self.store.lock().unwrap_or_else(|p| p.into_inner()).clone();
        let Some(path) = store else { return };
        let settings = self
            .settings
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        let jobs = self.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let out = Persisted {
            version: PERSISTED_VERSION,
            queue_paused: self.paused.load(Ordering::SeqCst),
            settings,
            jobs: jobs
                .values()
                .map(|e| PersistedJob {
                    spec: e.spec.clone(),
                    // A job the scheduler has STARTED is stored running
                    // even in the instant before its worker publishes
                    // that: what the store must say is "a process owned
                    // this", so a kill or a quit from here on restores it
                    // `interrupted` and nobody re-runs it unasked (18 Nov
                    // 2026 Mythos sweep B189; `start_due` persists there).
                    snapshot: {
                        let mut snap = e.publisher.get();
                        if e.running && snap.state == JobState::Queued {
                            snap.state = JobState::Running;
                        }
                        snap
                    },
                    held: !e.running && e.control.is_paused(),
                })
                .collect(),
        };
        drop(jobs);
        let Ok(text) = serde_json::to_string_pretty(&out) else {
            return;
        };
        // The seam the transaction is PROVED through - see
        // [`persist_seam`]. It is the gap between "this writer has read
        // the table" and "this writer has published it", which is
        // exactly the gap the lock above exists to make uncrossable, and
        // there is no way to observe that from outside. Compiled out of
        // every non-test build.
        #[cfg(test)]
        persist_seam(&path);
        // Written beside and renamed over: a crash mid-write must not
        // leave a half a queue, which parses as an empty one. And SYNCED
        // before the rename, or the rename can reach the disk ahead of
        // the bytes it names: a power cut then leaves a zero-length or
        // torn store at the real path, which `open_store` refuses - the
        // very outcome the rename exists to rule out. A failed rename is
        // still dropped, deliberately: see "Best effort" above.
        let tmp = persist_tmp_path(&path);
        if write_synced(&tmp, text.as_bytes()).is_ok() {
            if std::fs::rename(&tmp, &path).is_err() {
                let _ = std::fs::remove_file(&tmp);
            }
        } else {
            let _ = std::fs::remove_file(&tmp);
        }
    }
}

/// `std::fs::write` plus `sync_all`, for [`Inner::persist`].
///
/// One full sync per persist, on whichever thread called the door - the
/// host's UI thread for a submit. Left that way deliberately (9 Nov 2026
/// review): a host adds a batch as SEQUENTIAL submits, so there is no
/// burst inside one persist to coalesce, and moving the write to a
/// background thread would make every door return before its change is
/// on disk, which the store's readers (and this crate's tests) rely on.
/// Not measured on a batch add; if it shows up, a coalescing writer
/// thread with a synchronous flush in `Drop` is the shape to build.
fn write_synced(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write as _;
    let mut f = std::fs::File::create(path)?;
    f.write_all(bytes)?;
    f.sync_all()
}

/// Distinguishes one `persist` temp file from the next. See there.
static PERSIST_SEQ: AtomicI64 = AtomicI64::new(0);

/// What a test installs to stand INSIDE one `persist` transaction, in
/// the window between reading the table and publishing it.
///
/// The ordering half of the persist defect cannot be seen from outside
/// the function: two writers racing is a property of a window no caller
/// can reach, and a test that merely runs a lot of writers at once and
/// hopes measures the scheduler rather than the code. So the window is
/// given a name, `#[cfg(test)]` only, and
/// `no_two_persists_are_ever_inside_the_transaction_at_once` uses it to
/// assert mutual exclusion directly.
/// It is handed the STORE being written, and a hook that does not
/// recognise it must return at once. The static is process-global while
/// the tests around it are not: `cargo test` runs this crate's whole lib
/// in ONE process, several of these tests own a Session with a store of
/// its own, and every one of them persists - so an unfiltered hook fires
/// for other tests' writes and the mutual-exclusion count reads 2 for a
/// reason that has nothing to do with the lock. Measured, on the first
/// spelling of this seam.
#[cfg(test)]
static PERSIST_SEAM: Mutex<Option<Arc<dyn Fn(&Path) + Send + Sync>>> = Mutex::new(None);

#[cfg(test)]
fn persist_seam(store: &Path) {
    // Cloned out and the lock released before the call, for the reason
    // `Inner::ring` gives: the hook may do anything, including reach
    // back into the session.
    let f = PERSIST_SEAM
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .as_ref()
        .map(Arc::clone);
    if let Some(f) = f {
        f(store);
    }
}

#[cfg(test)]
fn set_persist_seam(f: Option<Arc<dyn Fn(&Path) + Send + Sync>>) {
    *PERSIST_SEAM.lock().unwrap_or_else(|p| p.into_inner()) = f;
}

/// The scratch file ONE `persist` writes before renaming it over the
/// store. Never the same path twice: two writers that share a temporary
/// file truncate and write the same inode, and either may rename that
/// half-written inode into place while the other is still filling it -
/// which is the one thing the write-then-rename shape exists to prevent.
/// Pid as well as sequence, because a second process pointed at the same
/// store is outside every lock this file holds.
fn persist_tmp_path(store: &Path) -> PathBuf {
    store.with_extension(format!(
        "json.{}.{}.tmp",
        std::process::id(),
        PERSIST_SEQ.fetch_add(1, Ordering::SeqCst)
    ))
}

/// The scheduler. It starts jobs and never runs one itself, so a job
/// that wedges cannot stop the next cancel from being noticed.
fn scheduler_loop(inner: Arc<Inner>) {
    loop {
        if inner.stopping.load(Ordering::SeqCst) {
            return;
        }
        let started = start_due(&inner);
        if started {
            continue;
        }
        maybe_post_action(&inner);
        let guard = inner.tick_lock.lock().unwrap_or_else(|p| p.into_inner());
        // A timeout as well as the condvar: a worker finishing is the
        // event that frees a slot and it does not take this lock, so
        // the loop must come round on its own too. 100 ms is under the
        // ~20 Hz the wake contract promises and costs nothing measurable.
        let _ = inner
            .tick
            .wait_timeout(guard, std::time::Duration::from_millis(100))
            .unwrap_or_else(|p| p.into_inner());
    }
}

/// Start at most ONE job, and answer whether it started one - so the
/// caller comes straight round and fills the next slot rather than
/// waiting a tick per job.
fn start_due(inner: &Arc<Inner>) -> bool {
    if inner.paused.load(Ordering::SeqCst) || inner.stopping.load(Ordering::SeqCst) {
        return false;
    }
    let settings = inner
        .settings
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone();
    #[cfg(test)]
    while inner.start_due_held.load(Ordering::SeqCst) {
        inner.start_due_parked.store(true, Ordering::SeqCst);
        std::thread::sleep(std::time::Duration::from_millis(1));
    }
    let limit = settings.concurrency.max(1) as usize;
    // The pick's pairing shape WALKS the create's whole source list (a
    // full `planner::expand_sources`, then `planner::preview`, which walks
    // again - not "one stat"), and on a network volume that can take
    // seconds, which under the table lock is seconds of a host's polls
    // hanging. So it is read with NO lock held, between two looks at the
    // table, and the second look starts over if the pick moved in between.
    //
    // And only when it can change the answer. With every slot taken and
    // nothing running that a create could pair beside, the answer is "not
    // yet" whatever the shape is, and this loop comes round every 100 ms:
    // a create over a 200,000-file folder queued behind a running job was
    // walked ten times a second for that job's whole run, on the disk the
    // running job was reading (Mythos sweep 18 Nov 2026, G-F7).
    let (candidate, full) = {
        let jobs = inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        let Some(id) = pick(&jobs) else {
            return false;
        };
        let live = jobs.values().filter(|e| e.running);
        let full = live.clone().count() >= limit;
        if full && live.clone().all(|e| e.pair.is_none()) {
            return false;
        }
        let spec = &jobs.get(&id).expect("the id just picked").spec;
        let pairable = settings.performance.pair_large_creates && spec.kind() == JobKind::Create;
        (pairable.then(|| (id, spec.clone())), full)
    };
    // Full, a create can start only by PAIRING, and only a single-file
    // create pairs, so one that cannot be is not walked (`could_pair`).
    let shape = candidate
        .as_ref()
        .filter(|(_, spec)| !full || pairing::could_pair(spec))
        .and_then(|(_, spec)| pairing::shape_of(spec, &settings));
    // The pause and the settings AGAIN, now under the table lock, taken in
    // the settings-then-table order `Inner::write_settings` uses: both were
    // read before the table, and `open_store` restores a held queue's
    // pause and its settings and then fills the table, so a pass that
    // straddled it would start a restored held job under the defaults
    // (F04). Changed settings send the pass round again, as a moved pick
    // does.
    let (mut jobs, now) = {
        let held = inner.settings.lock().unwrap_or_else(|p| p.into_inner());
        let jobs = inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
        (jobs, held.clone())
    };
    if inner.paused.load(Ordering::SeqCst) || inner.stopping.load(Ordering::SeqCst) {
        return false;
    }
    // `==` first; the Debug spelling as well so a NaN in a float field
    // (nothing refuses one from a Rust caller) cannot read as a change on
    // every pass and spin this loop.
    if now != settings && format!("{now:?}") != format!("{settings:?}") {
        return true;
    }
    let Some(id) = pick(&jobs) else {
        return false;
    };
    if candidate
        .as_ref()
        .is_some_and(|(read_for, _)| *read_for != id)
    {
        return true;
    }
    let running: Vec<(i64, Option<&PairShape>)> = jobs
        .iter()
        .filter(|(_, e)| e.running)
        .map(|(k, e)| (*k, e.pair.as_ref()))
        .collect();
    let beside_shared = running.iter().any(|(_, p)| p.is_some());
    // A create that could pair, beside a create that was started able to:
    // the pairing rule decides, and the concurrency does not - a pass
    // starts it however low the limit, a refusal leaves it QUEUED however
    // high (rather than started only to wait on the knob lock). Everything
    // else is the limit, as it always was.
    let paired_with = match (&shape, beside_shared) {
        (Some(next), true) => {
            let [(first_id, Some(first))] = running.as_slice() else {
                return false;
            };
            let paces = nzbkit::par2gen::single_file_create_paces(
                next.length,
                next.block_size,
                next.recovery_blocks,
            );
            match pairing::admit_second(pairing::Machine::now(), first, next, paces) {
                Ok(()) => Ok(Some(*first_id)),
                Err(why) => Err((*first_id, why)),
            }
        }
        _ => {
            if running.len() >= limit {
                return false;
            }
            Ok(None)
        }
    };
    let entry = jobs
        .get_mut(&id)
        .expect("the id just selected is in the table");
    let paired_with = match paired_with {
        Ok(p) => p,
        Err((first, why)) => {
            let rang = entry.pair_wait.refused(first, why).inspect(|line| {
                entry
                    .publisher
                    .update_quiet(|s| s.log_tail.push(line.clone()));
            });
            drop(jobs);
            if rang.is_some() {
                inner.ring();
            }
            return false;
        }
    };
    entry.pair_wait = PairWait::default();
    entry.run_next = false;
    if entry.control.is_cancelled() {
        entry
            .publisher
            .update_quiet(|s| s.state = JobState::Cancelled);
        drop(jobs);
        // The scheduler thread rings too, and it holds the table while
        // it decides - so the wake goes out from here, with the lock
        // gone, for the reason `Publisher::update_quiet` gives.
        inner.persist();
        inner.ring();
        return true;
    }
    entry.running = true;
    entry.pair = shape;
    if let Some(first) = paired_with {
        entry.publisher.update_quiet(|s| {
            s.log_tail.push(format!(
                "Started beside job {first}: this machine has the cores and memory for two \
                 large single-file creates at once. Neither runs faster than it would alone; \
                 the queue finishes sooner."
            ))
        });
    }
    let job = Job {
        spec: entry.spec.clone(),
        control: Arc::clone(&entry.control),
        publisher: Arc::clone(&entry.publisher),
        knobs: Arc::clone(&inner.knobs),
        settings,
        shared: entry.pair.is_some(),
    };
    drop(jobs);
    // WRITTEN THROUGH AT THE START, so the store says this job is running
    // for as long as it is. Nothing else persisted it until the worker
    // FINISHED: the store kept the `queued` the submit wrote, and a quit
    // (the mac host has no terminate hook), a crash, a kill or a power
    // cut mid-job restored it QUEUED and the scheduler re-ran it at the
    // next launch with nobody asking - where a job that took the process
    // down with it would take every later launch down too. Stored running,
    // `open_store` restores it `interrupted`, which leaves re-running it
    // to the human (18 Nov 2026 Mythos sweep B189). With the table lock
    // gone, for the reason `persist` takes its own.
    inner.persist();
    // The pairing note and the Running transition, rung now the table is
    // free: the two `update_quiet` calls above are silent by
    // construction, and the worker's first publish is a tick away.
    inner.ring();
    let back = Arc::clone(inner);
    std::thread::Builder::new()
        .name(format!("parfast-job-{id}"))
        .spawn(move || {
            // A PANIC IS CONTAINED HERE and turned into a failed job.
            // Uncaught, it unwound this thread past the bookkeeping below,
            // so `running` stayed true forever: at concurrency 1 nothing
            // ever started again until the app was relaunched, and the job
            // itself sat at `running` with a bar that never moved. The
            // knob lock it may have held is a `RwLock` every taker reads
            // through `into_inner`, so its poisoning stops nobody.
            if let Err(payload) =
                std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| runner::run(&job)))
            {
                job.publisher.update(|s| {
                    s.state = JobState::Failed;
                    (s.eta_ms, s.rate_bytes_per_s) = (None, None);
                    s.phase_text = "Failed".to_string();
                    s.error = Some(crate::job::JobError::new(
                        "internal",
                        format!(
                            "this job stopped on an internal error: {}",
                            panic_text(payload.as_ref())
                        ),
                    ));
                });
            }
            let mut jobs = back.jobs.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(e) = jobs.get_mut(&id) {
                e.running = false;
                e.pair = None;
            }
            for e in jobs.values_mut() {
                if let Some(line) = e.pair_wait.beside_finished(id) {
                    e.publisher.update_quiet(|s| s.log_tail.push(line));
                }
            }
            drop(jobs);
            back.persist();
            back.kick();
            back.ring();
        })
        .expect("a job worker thread");
    true
}

/// The job the scheduler would start next: the first queued, in
/// submission order - the table is a BTreeMap on the id, so iteration IS
/// submission order and there is no second ordering rule to keep in step
/// with the display. A job marked `run_next` jumps that order and nothing
/// else does; among several marked ones, submission order again.
fn pick(jobs: &BTreeMap<i64, Entry>) -> Option<i64> {
    let ready = |e: &Entry| !e.running && e.publisher.get().state == JobState::Queued;
    jobs.iter()
        .find(|(_, e)| ready(e) && e.run_next)
        .map(|(k, _)| *k)
        .or_else(|| jobs.iter().find(|(_, e)| ready(e)).map(|(k, _)| *k))
}

/// Has the queue drained? Set the flag ONCE, so a host is asked to
/// sleep the machine once and not every tick.
///
/// # A drain under "None" is still a drain
///
/// The latch is raised for EVERY drain, and `post_action_due` only when
/// there was an action to fall due. It used to return early under None
/// without latching, so a queue that had drained with no action chosen
/// stayed unlatched - and picking "Shut down when done" afterwards, to
/// cover the batch the user was about to add, shut the machine down on
/// the next tick, over work that had finished before the action was
/// chosen. The same latch is raised from the doors that CHOOSE an action
/// ([`Inner::write_settings`], and only for a change from None), so the
/// tick between the drain and the next pass of this loop is not a window
/// either.
///
/// The drained read and both stores are under the table lock, which
/// `Session::submit` takes to insert AND to lower the flags: see there.
fn maybe_post_action(inner: &Arc<Inner>) {
    #[cfg(test)]
    if inner.post_action_held.load(Ordering::SeqCst) {
        return;
    }
    if inner.post_action_fired.load(Ordering::SeqCst) {
        return;
    }
    let action = inner
        .settings
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .post_queue_action;
    let jobs = inner.jobs.lock().unwrap_or_else(|p| p.into_inner());
    // Read AGAIN under the table lock: `Inner::write_settings` may have
    // latched between the read above and this one, for an action that
    // the read of `action` already saw.
    if inner.post_action_fired.load(Ordering::SeqCst) || !drained(&jobs) {
        return;
    }
    inner.post_action_fired.store(true, Ordering::SeqCst);
    let due = action != PostQueueAction::None;
    if due {
        inner.post_action_due.store(true, Ordering::SeqCst);
    }
    drop(jobs);
    if due {
        inner.ring();
    }
}

/// Is there something here, all of it finished? An empty queue on a
/// fresh launch has not "finished".
fn drained(jobs: &BTreeMap<i64, Entry>) -> bool {
    !jobs.is_empty() && jobs.values().all(|e| e.publisher.get().state.finished())
}

/// What a caught panic said, for the failed job's error.
pub(crate) fn panic_text(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "no message".to_string())
}

fn wake_box(f: Option<Arc<dyn Fn() + Send + Sync>>) -> Option<Box<dyn Fn() + Send + Sync>> {
    f.map(|w| Box::new(move || w()) as Box<dyn Fn() + Send + Sync>)
}

/// The `added_at` stamp, RFC 3339 in UTC, with no dependency on a date
/// crate for a field nothing arithmetics on.
fn now_rfc3339() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = secs / 86_400;
    let tod = secs % 86_400;
    let (y, m, d) = civil_from_days(days as i64);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        tod / 3600,
        (tod % 3600) / 60,
        tod % 60
    )
}

/// Howard Hinnant's `civil_from_days`, the standard one, because a
/// timestamp field is not worth a dependency and a hand-rolled leap
/// year rule is worth even less.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (y + i64::from(m <= 2), m, d)
}

/// A label for the queue table's Kind column, so both apps spell it
/// the same.
pub fn kind_label(kind: JobKind) -> &'static str {
    runner::kind_label(kind)
}

/// [`Session::clear_digest_cache`] with the store handed in, so a test can
/// point it at a scratch folder rather than at the user's real cache.
fn clear_digest_store(store: Option<nzbkit::digest_cache::DigestCache>) -> Result<usize, String> {
    let Some(store) = store else {
        return Ok(0);
    };
    store
        .clear()
        .map_err(|e| format!("{}: {e}", store.dir().display()))
}

#[cfg(test)]
mod tests;
