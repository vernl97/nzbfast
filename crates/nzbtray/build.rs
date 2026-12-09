// Embed the app icon + version info. The release recipe cross-compiles
// from a Mac with x86_64-w64-mingw32-windres on PATH (brew mingw-w64);
// an MSVC build goes through rc.exe instead. If neither tool is found
// the tray ships without the embedded resource - it falls back to the
// stock application glyph, and installer.iss's TrayUnderstandsQuit
// reads the missing VERSIONINFO as "older than 1.0.9".
//
// The Windows half is shared: `nzbfast_winres::embed` below is also what
// crates/nzbfast/build.rs calls. They were twin files until the §172
// divergence (this one fixed for MSVC, the daemon left on windres) cost
// the first ARM64 release build an LNK1112 on an x86_64 windres object;
// crates/nzbfast-winres owns the one implementation now.
fn main() {
    // Beta serial, embedded exactly as the engine's build.rs embeds its
    // own (crates/nzbfast/build.rs): the §98 upgrade handshake compares
    // "what this tray ships" against "what the running engine serves",
    // and a deploy build ("1.0.14 beta 5") must outrank the release it
    // grew from ("1.0.14"). Before the cfg(windows) early-return - the
    // probe_body module that does the comparison compiles and tests on
    // every host.
    println!("cargo:rerun-if-changed=../../packaging/beta-serial.txt");
    let beta =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packaging/beta-serial.txt");
    let beta = std::fs::read_to_string(beta)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "0")
        .unwrap_or_default();
    println!("cargo:rustc-env=NZBTRAY_BETA={beta}");
    nzbfast_winres::embed(&nzbfast_winres::Spec {
        name: "nzbtray",
        description: "nzbfast tray",
    });
}
