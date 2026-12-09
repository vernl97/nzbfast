//! The `sweep_nov_tests` half of `create.rs`, moved to a
//! whole-file test target so the production file keeps its size-gate headroom.
//! Test bodies are unchanged.

use super::*;

/// A scratch directory for one test, named by process and thread so
/// two runs of this binary cannot remove each other's.
fn scratch(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "parfast-sweep-{tag}-{}-{:?}",
        std::process::id(),
        std::thread::current().id()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn member_names(index: &Path) -> Vec<String> {
    let set = nzbkit::par2::Par2Set::parse(&[&std::fs::read(index).unwrap()])
        .expect("our own set parses");
    let mut names: Vec<String> = set.files.iter().map(|f| f.name.clone()).collect();
    names.sort();
    names
}

/// A STAGING LEFTOVER of this set - what an overwriting create killed
/// with `kill -9` leaves (`par2gen::control::CreateTrail`) - is the
/// set's own file to the `-R` walk, never a member of the next set.
/// The walk takes dot-files (the reference's unix half does too), so
/// without `is_own_output`'s staging arm this run described the dead
/// run's half-written volume as a source.
#[test]
fn a_staging_leftover_of_the_set_is_never_taken_as_a_source() {
    let dir = scratch("staging-leftover");
    std::fs::write(dir.join("a.bin"), vec![7u8; 4096]).unwrap();
    let leftovers = [".set.vol0+1.par2.99999-0.tmp", ".set.par2.99999-1.tmp"];
    for n in leftovers {
        std::fs::write(dir.join(n), vec![9u8; 1000]).unwrap();
    }
    let index = dir.join("set.par2");
    for n in leftovers {
        assert!(is_own_output(&dir.join(n), Some(&index), "set"), "{n}");
    }
    // Only that exact shape: not another set's, not a bare `.tmp`, not
    // a dot-file that merely starts with the base.
    for n in [
        ".other.par2.1-2.tmp",
        ".set.par2.tmp",
        ".set.par2.x-1.tmp",
        ".set.notes.1-2.tmp",
        ".set.vol0+1.par2",
    ] {
        assert!(!is_own_output(&dir.join(n), Some(&index), "set"), "{n}");
    }
    let opts = Options {
        par2: Some(index.clone()),
        files: vec![dir.clone()],
        recurse: true,
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut Sink::buffered()), crate::EXIT_SUCCESS);
    assert_eq!(member_names(&index), vec!["a.bin".to_string()]);
    for n in leftovers {
        assert_eq!(std::fs::read(dir.join(n)).unwrap(), vec![9u8; 1000], "{n}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// A5: under `-R -a` the first bare argument is a DIRECTORY to walk
/// like any other, not a file pushed past the walk and then dropped
/// at the `is_dir` skip without a line.
#[test]
fn recurse_with_an_archive_name_walks_the_first_directory_too() {
    let dir = scratch("a5");
    for (sub, name) in [("dirA", "a.bin"), ("dirB", "b.bin")] {
        std::fs::create_dir_all(dir.join(sub)).unwrap();
        std::fs::write(dir.join(sub).join(name), vec![7u8; 4096]).unwrap();
    }
    let opts = Options {
        archive: Some(dir.join("out.par2")),
        par2: Some(dir.join("dirA")),
        files: vec![dir.join("dirB")],
        recurse: true,
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut Sink::buffered()), crate::EXIT_SUCCESS);
    assert_eq!(
        member_names(&dir.join("out.par2")),
        vec!["dirA/a.bin".to_string(), "dirB/b.bin".to_string()]
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// Gemini 4 sweep PF-09: one file under two spellings is one member,
/// not a refused create.
#[test]
fn one_file_named_twice_is_one_member() {
    let dir = scratch("pf09");
    std::fs::create_dir_all(dir.join("sub")).unwrap();
    std::fs::write(dir.join("a.bin"), vec![3u8; 4096]).unwrap();
    // `Path` equality already folds an interior `.`, so the second
    // spelling has to differ by more than that to reach the defect.
    let opts = Options {
        par2: Some(dir.join("set.par2")),
        files: vec![dir.join("a.bin"), dir.join("sub").join("..").join("a.bin")],
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut Sink::buffered()), crate::EXIT_SUCCESS);
    assert_eq!(
        member_names(&dir.join("set.par2")),
        vec!["a.bin".to_string()]
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// 19 Nov 2026 parfast sweep F31 part 2: one directory, spelt
/// through a symlinked alias on one side only (macOS `/tmp` ->
/// `/private/tmp`). An absolute `-B` and its members agree once both
/// are resolved, in either direction, and the stored name is the
/// member's place below the base.
#[cfg(unix)]
#[test]
fn an_absolute_basepath_and_its_members_agree_through_an_alias() {
    let dir = scratch("f31-alias");
    let real = std::fs::canonicalize(&dir).unwrap().join("real");
    std::fs::create_dir_all(real.join("sub")).unwrap();
    std::fs::write(real.join("sub").join("a.bin"), vec![3u8; 4096]).unwrap();
    let alias = dir.join("alias");
    std::os::unix::fs::symlink(&real, &alias).unwrap();
    for (tag, base, member) in [
        ("alias-base", alias.clone(), real.join("sub").join("a.bin")),
        ("real-base", real.clone(), alias.join("sub").join("a.bin")),
    ] {
        let out = real.join(format!("{tag}.par2"));
        let mut sink = Sink::buffered();
        let opts = Options {
            par2: Some(out.clone()),
            files: vec![member],
            basepath: Some(base),
            block_size: Some(512),
            recovery_count: Some(1),
            ..Default::default()
        };
        let code = run(&opts, &mut sink);
        let (o, e) = sink.take();
        assert_eq!(code, crate::EXIT_SUCCESS, "{tag}:\n{o}{e}");
        assert_eq!(member_names(&out), vec!["sub/a.bin".to_string()], "{tag}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// Gemini 4 sweep PF-04: `within` is the reference's SUBSTRING test,
/// so under `-B` it accepts a path that strips to a name climbing out
/// of the basepath (here `../outer/a.bin`, spelt through the basepath
/// so the substring is there). That name used to be stored at exit 0;
/// it is ignored with the reference's line, as the no-`-B` arm does.
#[test]
fn a_basepath_source_that_strips_to_a_climbing_name_is_ignored() {
    let dir = scratch("pf04");
    let job = dir.join("job");
    std::fs::create_dir_all(&job).unwrap();
    std::fs::create_dir_all(dir.join("outer")).unwrap();
    std::fs::write(dir.join("outer").join("a.bin"), vec![1u8; 4096]).unwrap();
    std::fs::write(job.join("b.bin"), vec![2u8; 4096]).unwrap();
    let climbing = job.join("..").join("outer").join("a.bin");

    let mut sink = Sink::buffered();
    let opts = Options {
        par2: Some(job.join("set.par2")),
        files: vec![climbing, job.join("b.bin")],
        basepath: Some(job.clone()),
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut sink), crate::EXIT_SUCCESS);
    let (out, _) = sink.take();
    assert!(
        out.contains("Ignoring out of basepath source file"),
        "{out}"
    );
    assert_eq!(
        member_names(&job.join("set.par2")),
        vec!["b.bin".to_string()]
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// A6: with no `-B`, a source outside the recovery file's directory is
/// IGNORED with the reference's line, not stored under its raw path
/// (`/abs/a.bin` became `//abs/a.bin`). A create left with nothing
/// fails on the reference's door.
#[test]
fn a_source_outside_the_set_directory_is_ignored_without_a_basepath() {
    let dir = scratch("a6");
    std::fs::create_dir_all(dir.join("out")).unwrap();
    std::fs::create_dir_all(dir.join("src")).unwrap();
    let outside = dir.join("src").join("a.bin");
    std::fs::write(&outside, vec![1u8; 4096]).unwrap();
    std::fs::write(dir.join("out").join("b.bin"), vec![2u8; 4096]).unwrap();

    let mut sink = Sink::buffered();
    let opts = Options {
        par2: Some(dir.join("out").join("set.par2")),
        files: vec![outside.clone(), dir.join("out").join("b.bin")],
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut sink), crate::EXIT_SUCCESS);
    let (out, _) = sink.take();
    assert!(
        out.contains(&format!(
            "Ignoring out of basepath source file: {}",
            outside.display()
        )),
        "{out}"
    );
    assert_eq!(
        member_names(&dir.join("out").join("set.par2")),
        vec!["b.bin".to_string()]
    );

    let mut sink = Sink::buffered();
    let opts = Options {
        par2: Some(dir.join("out").join("only.par2")),
        files: vec![outside],
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut sink), crate::EXIT_INVALID_ARGS);
    assert!(!dir.join("out").join("only.par2").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// Create CLI B1: the own-output guard judges the index the ENGINE
/// writes, `<base>.par2`, not the name typed. Typed `Movie`, the
/// create writes `Movie.par2`: a source of that name is the set's own
/// file and must be skipped, not opened and then truncated.
#[test]
fn the_own_output_guard_reads_the_index_actually_written() {
    let dir = scratch("b1");
    std::fs::write(dir.join("Movie.par2"), vec![3u8; 4096]).unwrap();
    std::fs::write(dir.join("a.bin"), vec![4u8; 4096]).unwrap();
    let mut sink = Sink::buffered();
    let opts = Options {
        par2: Some(dir.join("Movie")),
        files: vec![dir.join("Movie.par2"), dir.join("a.bin")],
        block_size: Some(512),
        recovery_count: Some(1),
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut sink), crate::EXIT_SUCCESS);
    let (out, _) = sink.take();
    assert!(
        out.contains("Skipping the recovery set's own file"),
        "{out}"
    );
    assert_eq!(
        member_names(&dir.join("Movie.par2")),
        vec!["a.bin".to_string()]
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// A6 review: a SYMLINK on either side of the comparison does not make
/// an inside file look outside. The set is named through a link to the
/// real directory and the member by its real path, which no lexical
/// comparison can match up - and the old fallthrough stored that member
/// under its whole absolute path, so this is a case A6 must not turn
/// into a skip. (`a_relative_member_beside_a_set_named_through_a_link`
/// in the integration target is the reviewer's exact command line.)
#[cfg(unix)]
#[test]
fn a_set_named_through_a_symlink_still_owns_its_directory() {
    let root = scratch("a6-link");
    std::fs::create_dir_all(root.join("real")).unwrap();
    std::os::unix::fs::symlink(root.join("real"), root.join("link")).unwrap();
    let member = root.join("real").join("a.bin");
    std::fs::write(&member, vec![6u8; 4096]).unwrap();
    assert_eq!(
        default_basepath_rel(&member, &root.join("link")),
        Some(PathBuf::from("a.bin"))
    );
    assert_eq!(
        default_basepath_rel(&root.join("link").join("a.bin"), &root.join("real")),
        Some(PathBuf::from("a.bin"))
    );
    // And outside is still outside, through the link or not.
    std::fs::write(root.join("b.bin"), vec![6u8; 4096]).unwrap();
    assert_eq!(
        default_basepath_rel(&root.join("b.bin"), &root.join("link")),
        None
    );
    let _ = std::fs::remove_dir_all(&root);
}

/// A6 review: a name that is not UTF-8 keeps the pre-A6 answer and is
/// never stored EMPTY. `canonical_pathname` reads such a path as "",
/// which is the cwd, so with the set in the cwd the member came out
/// nameless. The parent here does not exist, so the disk cannot answer
/// and only the name rule stands between it and that empty name.
#[cfg(unix)]
#[test]
fn a_name_that_is_not_utf8_is_never_stored_empty() {
    use std::os::unix::ffi::OsStrExt;
    let raw = Path::new(std::ffi::OsStr::from_bytes(b"no-such-dir/caf\xe9.bin"));
    assert_eq!(
        default_basepath_rel(raw, Path::new(".")),
        Some(raw.to_path_buf())
    );
    assert!(!spec_member_name(raw).is_empty());
}

/// A15: `-s` within 3 of `u64::MAX` must not wrap to a 4-byte request.
#[test]
fn a_block_size_near_the_top_of_u64_does_not_wrap() {
    let opts = Options {
        block_size: Some(u64::MAX),
        ..Default::default()
    };
    let (bs, raised) = block_size(&opts, &[4096]);
    assert_eq!(bs, u64::MAX - 3);
    assert_eq!(raised, None);
}

/// The pre-A29 multiplier scan, kept as the oracle the bisection must
/// agree with.
fn linear_raise(lengths: &[u64], asked: u64) -> Option<u64> {
    let cap = par2gen::MAX_INPUT_SLICES as u64;
    let total: u64 = lengths.iter().sum();
    let step = asked.max(4);
    let mut mult = 2u64;
    while let Some(bs) = step.checked_mul(mult) {
        if bs > total.max(4) {
            return None;
        }
        if slice_total(lengths, bs) <= cap {
            return Some(bs);
        }
        mult += 1;
    }
    None
}

/// A29: the raise finds exactly the multiple the old scan found, on
/// every shape small enough for the scan to finish.
#[test]
fn the_bisected_raise_answers_exactly_what_the_scan_did() {
    let cap = par2gen::MAX_INPUT_SLICES as u64;
    let mut x = 0x9e37_79b9_7f4a_7c15u64;
    let mut next = move || {
        x = x
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        x >> 11
    };
    let check = |lengths: &[u64], asked: u64, what: &str| -> u64 {
        assert!(slice_total(lengths, asked) > cap, "{what}: legal as asked");
        let got = legal_block_size(lengths, asked);
        match linear_raise(lengths, asked) {
            Some(want) => assert_eq!(got, want, "{what}: at {asked}"),
            None => assert!(got.is_multiple_of(4), "{what}: fell back to {got}"),
        }
        got
    };
    let mut compared = 0;
    for round in 0..300 {
        // A third of the rounds are MANY-member sets - hundreds - where
        // the per-file grid differs most from a pooled division.
        let n = if round % 3 == 0 {
            200 + (next() % 400) as usize
        } else {
            1 + (next() % 16) as usize
        };
        let lengths: Vec<u64> = (0..n).map(|_| (next() % (cap * 64)) + 1).collect();
        let asked = 4 * (1 + next() % 16);
        if slice_total(&lengths, asked) <= cap {
            continue;
        }
        if linear_raise(&lengths, asked).is_some() {
            compared += 1;
        }
        check(&lengths, asked, &format!("round {round} ({n} members)"));
    }
    assert!(
        compared > 100,
        "only {compared} rounds reached the scan's answer"
    );

    // The EXACT-CAP boundary: `cap * 8` bytes at 8 is `cap` slices on
    // the nose, which is legal, so the first multiple is the answer; one
    // byte more is `cap + 1` at 8, and the answer moves to 12.
    assert_eq!(check(&[cap * 8], 4, "exactly cap"), 8);
    assert_eq!(check(&[cap * 8 + 1], 4, "cap plus one"), 12);
    let half = vec![16u64; (cap / 2) as usize];
    assert_eq!(check(&half, 4, "many members, exactly cap"), 8);

    // `hi < 2`: no multiple of the request fits under the payload, so the
    // raise falls back to the finest legal size without bisecting at all.
    let ones = vec![1u64; 40_000];
    let total: u64 = ones.iter().sum();
    let asked = (total / 2 + 4).next_multiple_of(4);
    assert_eq!(total.max(4) / asked, 1, "the fixture is the hi < 2 shape");
    assert_eq!(linear_raise(&ones, asked), None);
    let got = check(&ones, asked, "hi below 2");
    assert!(got >= asked, "fell below the request: {got}");
    assert!(
        got <= total,
        "the fallback never goes past the payload, and a multiple of {asked} would: {got}"
    );
}

/// A29: past `MAX_INPUT_SLICES` non-empty members no size can fit, and
/// the raise must say so at once rather than walk `total / asked`
/// multiples of 40,000 sums each.
///
/// NEGATIVE CONTROL, run: with the linear scan back this never
/// returns (it was stopped after 60 s), which is why it asserts a
/// wall clock.
#[test]
fn more_members_than_the_slice_ceiling_answers_at_once() {
    let lengths = vec![1_000_000u64; 40_000];
    let t0 = std::time::Instant::now();
    let bs = legal_block_size(&lengths, 4);
    let took = t0.elapsed();
    assert!(
        took < std::time::Duration::from_secs(10),
        "the raise walked the payload: {took:?}"
    );
    assert!(
        bs >= 1_000_000,
        "no size below a member's length can help: {bs}"
    );
}

/// A14: an exponent sum that OVERFLOWS is past 65535, not in range.
#[test]
fn an_overflowing_exponent_end_is_refused_not_passed() {
    assert_eq!(par2gen::spec_exponent_end(65_534, Some(1)), None);
    assert_eq!(
        par2gen::spec_exponent_end(65_535, Some(1)),
        Some((65_535, 65_536))
    );
    assert_eq!(
        par2gen::spec_exponent_end(usize::MAX, Some(1)),
        Some((usize::MAX, usize::MAX))
    );
    assert_eq!(
        par2gen::spec_exponent_end(usize::MAX - 1, Some(5)),
        Some((usize::MAX - 1, usize::MAX))
    );
}

/// A14 through the command: `-f` at the top of `u64` is refused and
/// writes no set.
///
/// Refused BEFORE the header since the Mythos sweep (M38), at exit 3
/// with the reference's own line, where it used to reach the engine's
/// exponent check ("run past the PAR2 limit", exit 6) after the
/// header had laid the volumes out - which is where `-f<u64 max>`
/// overflowed in a debug build. The parser refuses `-f` past 32768
/// outright, so only an `Options` built by hand (as here, or by a
/// host) reaches this check at all.
#[test]
fn a_first_block_at_the_top_of_u64_writes_nothing() {
    let dir = scratch("a14");
    std::fs::write(dir.join("a.bin"), vec![5u8; 4096]).unwrap();
    let mut sink = Sink::buffered();
    let opts = Options {
        par2: Some(dir.join("set.par2")),
        files: vec![dir.join("a.bin")],
        block_size: Some(512),
        recovery_count: Some(1),
        first_block: u64::MAX,
        ..Default::default()
    };
    assert_eq!(run(&opts, &mut sink), crate::EXIT_INVALID_ARGS);
    let (out, err) = sink.take();
    assert_eq!(err, "First recovery block number is too high.\n");
    assert!(
        !out.contains("Recovery file count"),
        "header printed: {out}"
    );
    let vols: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().contains(".vol"))
        .collect();
    assert!(vols.is_empty(), "volumes were written: {vols:?}");
    let _ = std::fs::remove_dir_all(&dir);
}
