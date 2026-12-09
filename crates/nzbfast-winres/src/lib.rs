//! Embed an app icon, a VERSIONINFO block and an application manifest into a
//! Windows executable, and find the resource compiler that does it.
//!
//! This is the shared half of `crates/nzbfast/build.rs` and
//! `crates/nzbtray/build.rs`. They were TWIN FILES carrying the same
//! `rc_path` / `find_rc_exe` / `compile_rc_*` helpers, and they diverged
//! once (§172 fixed the tray for MSVC and left the daemon on windres), which
//! cost the first ARM64 release build an LNK1112 on an x86_64 windres
//! object. One implementation is the fix.
//!
//! TWO COMPILER ARMS, and the difference is not cosmetic:
//!
//!   - mingw: `windres` straight to a COFF object, link-arg'd in. The COFF
//!     object has a machine type baked in and `windres` stamps its own; the
//!     mingw we ship is x86_64, so its output is a hard LNK1112 under an
//!     ARM64 `link.exe`. gnu targets only.
//!   - MSVC: `rc.exe` to a `.res`, which `link.exe` takes as an ordinary
//!     input. A `.res` is architecture-neutral - the linker places it - so
//!     the same x64-host rc.exe serves the ARM64 cross-build.
//!
//! Nothing here links, so `cargo check` and `cargo clippy --target` can
//! compile this file but cannot catch a bad resource object. The release
//! jobs' real links do, and the unit tests below pin the .rc text so a
//! template edit is caught on the host.
//!
//! EVERY `CARGO_*` VALUE IS READ AT RUNTIME. This crate is compiled as a
//! build-dependency of the package whose build script calls it, so `env!`
//! here would bake THIS crate's metadata: `env!("CARGO_PKG_VERSION")` would
//! stamp 0.1.0 into a shipped VERSIONINFO (which installer.iss reads as
//! "older than 1.0.9" and skips the tray's graceful quit), and
//! `env!("OUT_DIR")` is not even set when a lib target is compiled.
//! `std::env::var` sees the calling build script's values, which is what
//! the old per-crate copies meant.

use std::path::{Path, PathBuf};

/// The per-application constants in the generated `.rc`.
pub struct Spec<'a> {
    /// Resource file and object stem, InternalName, and the `<name>.exe`
    /// OriginalFilename: "nzbfast" or "nzbtray".
    pub name: &'a str,
    /// The VERSIONINFO FileDescription: "nzbfast download engine" for the
    /// daemon, "nzbfast tray" for the tray.
    pub description: &'a str,
}

/// Write and compile the resource script for `spec`.
///
/// Call from `build.rs` on EVERY target: the two rerun-if-changed lines are
/// printed before the Windows-only early return, so an icon or manifest
/// edit re-runs the build script on the hosts that package it too. On a
/// non-Windows target this does nothing else.
///
/// Both callers sit at `crates/<name>`, which is what makes `../..` the
/// repository root and the relative rerun paths below exact.
pub fn embed(spec: &Spec<'_>) {
    println!("cargo:rerun-if-changed=../../packaging/icon/nzbfast.ico");
    println!("cargo:rerun-if-changed=../../packaging/windows/nzbfast.manifest");

    if std::env::var("CARGO_CFG_WINDOWS").is_err() {
        return;
    }
    let manifest_dir = PathBuf::from(
        std::env::var("CARGO_MANIFEST_DIR")
            .expect("cargo sets CARGO_MANIFEST_DIR for build scripts"),
    );
    let root = manifest_dir.join("../..");
    let out =
        PathBuf::from(std::env::var("OUT_DIR").expect("cargo sets OUT_DIR for build scripts"));
    let Ok(ico) = root.join("packaging/icon/nzbfast.ico").canonicalize() else {
        println!("cargo:warning=nzbfast.ico missing - building without an embedded icon");
        return;
    };
    let ver =
        std::env::var("CARGO_PKG_VERSION").expect("cargo sets CARGO_PKG_VERSION for build scripts");

    // RT_MANIFEST (resource type 24, id 1) only for the gnu toolchain.
    // MSVC's linker embeds a default manifest of its own and a second one
    // is a hard link error, so leave that target alone.
    let gnu = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu");
    let manifest = root
        .join("packaging/windows/nzbfast.manifest")
        .canonicalize()
        .ok();

    let rc = out.join(format!("{}.rc", spec.name));
    std::fs::write(&rc, render_rc(spec, &ver, &ico, manifest.as_deref(), gnu)).unwrap();
    if gnu {
        compile_rc_windres(&rc, &out, spec.name);
    } else {
        compile_rc_msvc(&rc, &out, spec.name);
    }
}

/// The `.rc` body. Resource id 1 is the contract: the tray loads its icon
/// with `MAKEINTRESOURCE(1)`, and ICON and RT_MANIFEST are different resource
/// types so both may be id 1.
fn render_rc(
    spec: &Spec<'_>,
    version: &str,
    ico: &Path,
    manifest: Option<&Path>,
    gnu: bool,
) -> String {
    let ver_commas = version.replace('.', ",");
    let manifest_line = match (manifest, gnu) {
        (Some(m), true) => format!("1 24 \"{}\"\n", rc_path(m)),
        _ => String::new(),
    };
    format!(
        r#"1 ICON "{ico}"
{manifest_line}1 VERSIONINFO
FILEVERSION {ver_commas},0
PRODUCTVERSION {ver_commas},0
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904b0"
    BEGIN
      VALUE "CompanyName", "nzbfast"
      VALUE "ProductName", "nzbfast"
      VALUE "FileDescription", "{description}"
      VALUE "InternalName", "{name}"
      VALUE "OriginalFilename", "{name}.exe"
      VALUE "FileVersion", "{version}"
      VALUE "ProductVersion", "{version}"
      VALUE "LegalCopyright", "GPL-3.0-or-later"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
"#,
        ico = rc_path(ico),
        description = spec.description,
        name = spec.name,
    )
}

/// Spell a path the way an .rc file wants it.
///
///   - `canonicalize()` returns a VERBATIM path (`\\?\C:\...`) on Windows.
///     Neither `rc.exe` nor `windres` accepts that prefix.
///   - a backslash inside an .rc string literal is an ESCAPE character,
///     so `"C:\Users\..."` is read as `C:Users...`. Both compilers take
///     forward slashes, which need no escaping.
fn rc_path(p: &Path) -> String {
    let s = p.display().to_string();
    let s = s.strip_prefix(r"\\?\").unwrap_or(&s);
    s.replace('\\', "/")
}

/// mingw: `windres` straight to a COFF object, link-arg'd in.
///
/// gnu only, and that restriction is the whole point. See the module docs
/// for the LNK1112 this prevents.
fn compile_rc_windres(rc: &Path, out: &Path, name: &str) {
    let windres =
        std::env::var("WINDRES").unwrap_or_else(|_| "x86_64-w64-mingw32-windres".to_string());
    let res = out.join(format!("{name}.res.o"));
    match std::process::Command::new(&windres)
        .args([
            rc.to_str().unwrap(),
            "-O",
            "coff",
            "-o",
            res.to_str().unwrap(),
        ])
        .status()
    {
        Ok(s) if s.success() => println!("cargo:rustc-link-arg={}", res.display()),
        _ => println!("cargo:warning={windres} unavailable - no embedded icon/version resource"),
    }
}

/// MSVC: `rc.exe` to a .res, which `link.exe` takes as an ordinary input.
///
/// Architecture-neutral, so the x64-host rc.exe serves the ARM64
/// cross-build. A failure here is not fatal: the exe ships without an
/// embedded resource and installer.iss treats the missing VERSIONINFO as
/// "older than 1.0.9".
fn compile_rc_msvc(rc: &Path, out: &Path, name: &str) {
    let Some(rc_exe) = find_rc_exe() else {
        println!("cargo:warning=rc.exe not found - no embedded icon/version resource");
        return;
    };
    let res = out.join(format!("{name}.res"));
    match std::process::Command::new(&rc_exe)
        .args([
            "/nologo",
            "/fo",
            res.to_str().unwrap(),
            rc.to_str().unwrap(),
        ])
        .status()
    {
        Ok(s) if s.success() => println!("cargo:rustc-link-arg={}", res.display()),
        _ => println!(
            "cargo:warning={} failed - no embedded icon/version resource",
            rc_exe.display()
        ),
    }
}

/// Locate `rc.exe`: the `RC` override, then PATH, then the Windows SDK.
///
/// The SDK sweep is what makes this work unattended. rc.exe ships with the
/// Windows Kits, and nothing puts it on PATH outside a Visual Studio
/// developer prompt - a plain `cargo build` on a Windows box, and a GitHub
/// `windows-latest` runner, both have the SDK installed and rc.exe
/// unreachable. Highest SDK version wins; the host-x64 binary is the one to
/// run whatever the target is.
fn find_rc_exe() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("RC") {
        return Some(PathBuf::from(explicit));
    }
    if std::process::Command::new("rc.exe")
        .arg("/?")
        .output()
        .is_ok()
    {
        return Some(PathBuf::from("rc.exe"));
    }
    let mut roots: Vec<PathBuf> = Vec::new();
    for var in ["ProgramFiles(x86)", "ProgramFiles"] {
        if let Ok(pf) = std::env::var(var) {
            roots.push(PathBuf::from(pf).join("Windows Kits/10/bin"));
        }
    }
    let mut found: Vec<PathBuf> = Vec::new();
    for root in roots {
        let Ok(entries) = std::fs::read_dir(&root) else {
            continue;
        };
        for e in entries.flatten() {
            // Both layouts exist: bin/<sdk-version>/x64/rc.exe on modern
            // kits, bin/x64/rc.exe on older ones.
            for cand in [e.path().join("x64/rc.exe"), e.path().join("rc.exe")] {
                if cand.is_file() {
                    found.push(cand);
                }
            }
        }
    }
    // read_dir order is unspecified, so sort rather than trust it. Lexical
    // order over `10.0.<build>.0` directory names is version order.
    found.sort();
    found.pop()
}

#[cfg(test)]
mod tests {
    use super::*;

    const BIN: Spec<'static> = Spec {
        name: "nzbfast",
        description: "nzbfast download engine",
    };
    const TRAY: Spec<'static> = Spec {
        name: "nzbtray",
        description: "nzbfast tray",
    };

    #[test]
    fn rc_path_strips_verbatim_and_uses_forward_slashes() {
        assert_eq!(
            rc_path(Path::new(r"\\?\C:\Users\me\packaging\icon\nzbfast.ico")),
            "C:/Users/me/packaging/icon/nzbfast.ico"
        );
        assert_eq!(
            rc_path(Path::new("/opt/icon/nzbfast.ico")),
            "/opt/icon/nzbfast.ico"
        );
    }

    #[test]
    fn bin_spec_carries_the_daemon_identity() {
        let rc = render_rc(
            &BIN,
            "1.11.0",
            Path::new("C:/repo/packaging/icon/nzbfast.ico"),
            None,
            false,
        );
        assert!(rc.starts_with("1 ICON \"C:/repo/packaging/icon/nzbfast.ico\"\n"));
        assert!(rc.contains("FILEVERSION 1,11,0,0\n"));
        assert!(rc.contains("PRODUCTVERSION 1,11,0,0\n"));
        assert!(rc.contains("VALUE \"FileDescription\", \"nzbfast download engine\"\n"));
        assert!(rc.contains("VALUE \"InternalName\", \"nzbfast\"\n"));
        assert!(rc.contains("VALUE \"OriginalFilename\", \"nzbfast.exe\"\n"));
        assert!(rc.contains("VALUE \"FileVersion\", \"1.11.0\"\n"));
        assert!(rc.contains("VALUE \"ProductVersion\", \"1.11.0\"\n"));
        assert!(rc.contains("VALUE \"CompanyName\", \"nzbfast\"\n"));
        assert!(rc.contains("VALUE \"ProductName\", \"nzbfast\"\n"));
    }

    #[test]
    fn tray_spec_carries_the_tray_identity() {
        let rc = render_rc(
            &TRAY,
            "1.11.0",
            Path::new("C:/repo/packaging/icon/nzbfast.ico"),
            None,
            false,
        );
        assert!(rc.contains("VALUE \"FileDescription\", \"nzbfast tray\"\n"));
        assert!(rc.contains("VALUE \"InternalName\", \"nzbtray\"\n"));
        assert!(rc.contains("VALUE \"OriginalFilename\", \"nzbtray.exe\"\n"));
        // CompanyName/ProductName stay nzbfast for both apps.
        assert!(rc.contains("VALUE \"CompanyName\", \"nzbfast\"\n"));
        assert!(rc.contains("VALUE \"ProductName\", \"nzbfast\"\n"));
    }

    #[test]
    fn version_is_comma_separated_for_the_resource_header() {
        let rc = render_rc(&TRAY, "2.3.4", Path::new("C:/n.ico"), None, false);
        assert!(rc.contains("FILEVERSION 2,3,4,0\n"));
        assert!(rc.contains("VALUE \"FileVersion\", \"2.3.4\"\n"));
    }

    #[test]
    fn manifest_line_is_gnu_only() {
        let manifest = Path::new(r"\\?\C:\repo\packaging\windows\nzbfast.manifest");
        let gnu = render_rc(&TRAY, "1.11.0", Path::new("C:/n.ico"), Some(manifest), true);
        assert!(gnu.contains("1 24 \"C:/repo/packaging/windows/nzbfast.manifest\"\n"));

        let msvc = render_rc(
            &TRAY,
            "1.11.0",
            Path::new("C:/n.ico"),
            Some(manifest),
            false,
        );
        assert!(!msvc.contains("1 24 "));
    }

    #[test]
    fn manifest_absent_leaves_no_manifest_line_even_on_gnu() {
        let rc = render_rc(&TRAY, "1.11.0", Path::new("C:/n.ico"), None, true);
        assert!(!rc.contains("1 24 "));
        assert!(rc.contains("1 VERSIONINFO\n"));
    }
}
