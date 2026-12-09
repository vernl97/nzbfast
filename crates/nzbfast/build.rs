// Embed the app icon, a VERSIONINFO block and an application manifest
// into nzbfast.exe on Windows builds.
//
// The daemon shipped without any of this until 1.0.9: a PE carrying no
// version resource, no icon and no manifest reads as hand-assembled
// rather than built by a toolchain, which is a (small) input to the
// reputation scoring that flagged us. nzbtray.exe has had a version
// resource all along, so this brings the daemon in line with it.
//
// IT USED TO HAVE A SECOND JOB and does not any more: `precompress_pages`
// gzipped the immutable embedded pages into OUT_DIR, and it moved to
// `crates/nzbfast-api/build.rs` with the `include_bytes!` sites that
// read its output (lane 3 of Option C). `env!("OUT_DIR")` names the
// OUT_DIR of the package being compiled, so the two halves cannot be
// apart - a member written here is unreachable from a file in another
// crate. Everything left below is about the EXE.
//
// The Windows half is shared now: `nzbfast_winres::embed` below is also
// what crates/nzbtray/build.rs calls. They were twin files until the
// §172 divergence (MSVC vs windres) cost an ARM64 release build an
// LNK1112; crates/nzbfast-winres owns the one implementation, including
// why windres must never serve an MSVC target.
//
// IT HAS A SECOND JOB AGAIN, and this one runs on EVERY target rather
// than only Windows: `emit_layout_tests` writes one nextest test per
// posting-layout profile in `crates/postfast/catalog/`. Its own header
// says why the tests are generated instead of looped over, and it runs
// BEFORE the call into `nzbfast_winres::embed`, whose Windows-only branch
// returns early - a step added after that branch would silently never run
// on this fleet.

fn main() {
    emit_layout_tests();
    // THE BETA SERIAL MOVED with `precompress_pages`, to
    // `crates/nzbfast-api/build.rs` (lane 3 of Option C). `env!` reads
    // the environment of the package being COMPILED, and its one reader
    // - the `beta` field of `mode=version` - is `api/system.rs`, which
    // is in that crate now. A `cargo:rustc-env` set here would simply
    // not be visible there.
    nzbfast_winres::embed(&nzbfast_winres::Spec {
        name: "nzbfast",
        description: "nzbfast download engine",
    });
}

/// Write one `#[tokio::test]` per profile in the posting-layout
/// catalog, each a one-line call into the shared runner.
///
/// ref-gate: the destination is `$OUT_DIR/layouts_gen.rs`, which no
/// tree path names because the build writes it - the includer is
/// `crates/nzbfast/tests/integration/layouts.rs`, and that file is
/// where a reader should start.
///
/// WHY ONE TEST PER PROFILE AND NOT A LOOP OVER THE DIRECTORY. A loop
/// inside one test gives one test NAME, so a failure says "layouts
/// failed" and a bisect runs the whole catalog to reach the one row it
/// cares about. Generated names make a failure self-describing, make
/// `-E 'test(layout_n2_opaque_c0_p0)'` a single row, and keep the test
/// file free of a case table that would walk it toward a size-gate
/// ceiling as the catalog grows. Spec section 9.2
/// (research/SPEC-POSTING-LAYOUT-TOOLKIT-2026-09-03.md) states the rule
/// and says a directory loop is refused by review.
///
/// FAILING TO FIND IS FAILING. A catalog this cannot read, or one that
/// yields no profile, is a build error rather than an empty file: an
/// empty `layouts_gen.rs` is a test target that passes over nothing,
/// which is the rubber stamp the whole toolkit exists to make
/// impossible.
fn emit_layout_tests() {
    let catalog = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../postfast/catalog");
    // The DIRECTORY, not each file: a profile ADDED tomorrow has to
    // re-run this script, and a per-file list only re-runs when a file
    // already known changes. Cargo watches the directory's mtime, which
    // moves on create and on delete.
    println!("cargo:rerun-if-changed={}", catalog.display());

    let entries = std::fs::read_dir(&catalog).unwrap_or_else(|e| {
        panic!(
            "the layout catalog at {} is unreadable: {e}",
            catalog.display()
        )
    });
    let mut stems: Vec<String> = Vec::new();
    for entry in entries {
        let path = entry.expect("a readable catalog directory entry").path();
        if path.extension().and_then(|e| e.to_str()) != Some("toml") {
            continue;
        }
        // A profile changing its own bytes must re-run this too, or a
        // renamed `[layout] name` leaves a stale generated file behind.
        println!("cargo:rerun-if-changed={}", path.display());
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or_else(|| panic!("{} has no usable file stem", path.display()))
            .to_string();
        stems.push(stem);
    }
    // read_dir order is unspecified, so sort rather than trust it: the
    // generated file is an input to the build fingerprint, and a set of
    // tests that reorders run to run rewrites it for no reason.
    stems.sort();
    assert!(
        !stems.is_empty(),
        "no .toml profiles under {} - the layouts target would pass over nothing",
        catalog.display()
    );

    let mut out = String::from(
        "// GENERATED by crates/nzbfast/build.rs from crates/postfast/catalog/*.toml.\n\
         // Do not edit: add a PROFILE, not a test.\n",
    );
    for stem in &stems {
        let ident = test_ident(stem);
        // `multi_thread`, because the mock server has to keep answering
        // while the blocking child process runs - the flavour every
        // `run_norar` caller in `e2e.rs` already dials, for that reason.
        out.push_str(&format!(
            "\n#[tokio::test(flavor = \"multi_thread\")]\nasync fn {ident}() {{\n    \
             runner::run(\"{stem}\").await;\n}}\n"
        ));
    }
    let dest = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("layouts_gen.rs");
    std::fs::write(&dest, out).unwrap_or_else(|e| panic!("writing {}: {e}", dest.display()));
}

/// `n2-opaque-c0-p0` to `layout_n2_opaque_c0_p0`.
///
/// Only the characters a catalog filename is allowed to carry are
/// mapped, and anything else is REFUSED rather than smoothed away: two
/// stems that folded onto one identifier would be a build error nobody
/// could read, and silently dropping a character is how a profile ends
/// up named after a different one.
fn test_ident(stem: &str) -> String {
    assert!(
        !stem.is_empty() && stem.starts_with(|c: char| c.is_ascii_lowercase()),
        "catalog profile {stem:?} must start with a lowercase ascii letter"
    );
    assert!(
        stem.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '_'),
        "catalog profile {stem:?} must be lowercase ascii, digits, '-' and '_' only - it \
         becomes a rust test name"
    );
    format!("layout_{}", stem.replace('-', "_"))
}
