//! Assemble `web/dashboard.html` from its parts.
//!
//! The dashboard's source is split: `web/dashboard.html` is the shell
//! (head, markup, the small pre-paint scripts) and its one stylesheet and
//! one script live in `web/dashboard/css/*.css` and `web/dashboard/js/*.js`.
//! Each part sits in the shell as a line of its own:
//!
//! ```text
//! <!--#include dashboard/js/core.js-->
//! ```
//!
//! and assembly replaces that whole line, newline included, with the
//! part's bytes. Nothing else changes, so the assembled page is exactly
//! the single-file page it was split from: one inline `<style>`, one
//! inline `<script>`, no extra request before first paint, and no change
//! to script semantics (a function declared in a later part is still
//! hoisted for an earlier one, because the browser still sees one script).
//!
//! ONE implementation, `include!`d / `#[path]`-moduled by every Rust
//! reader: `build.rs` (the embedded copy), `devweb` (the disk override)
//! and the tests in other crates that read the page. The Node and Python
//! readers use `web/dashboard/assemble.js` and `assemble.py`, which
//! implement the same three rules and are held to this one by
//! `assembled_page_is_identical_in_every_language` in
//! `crates/nzbfast-api/src/assets.rs`.
//!
//! The rules, all three refused loudly rather than worked around:
//! 1. A marker names a path under `dashboard/` made only of
//!    `[a-z0-9_-]` components and a `.css` or `.js` extension - so the
//!    dev override, which reads these names from a file on disk, can
//!    never be walked out of `web/`.
//! 2. A part is not empty and ends in a newline, so every part starts a
//!    line of its own in the result.
//! 3. A part contains no marker: one level, no nesting, no cycles.

/// The marker's fixed text around the path.
pub const INCLUDE_OPEN: &str = "<!--#include ";
/// See [`INCLUDE_OPEN`].
pub const INCLUDE_CLOSE: &str = "-->";

/// The part path a shell line names, if the line is a marker.
///
/// `Err` for a line that is shaped like a marker but names a path the
/// rules refuse - that is a typo in the shell, not ordinary markup.
pub fn include_target(line: &str) -> Result<Option<&str>, String> {
    let Some(rest) = line.strip_prefix(INCLUDE_OPEN) else {
        return Ok(None);
    };
    let Some(rel) = rest.strip_suffix(INCLUDE_CLOSE) else {
        return Err(format!("malformed include marker: {line:?}"));
    };
    let ok_ext = rel.ends_with(".css") || rel.ends_with(".js");
    let stem = rel.rsplit_once('.').map(|(s, _)| s).unwrap_or("");
    let mut comps = stem.split('/');
    let under_dashboard = comps.next() == Some("dashboard");
    let comps: Vec<&str> = comps.collect();
    let clean = !comps.is_empty()
        && comps.iter().all(|c| {
            !c.is_empty()
                && c.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
        });
    if ok_ext && under_dashboard && clean {
        Ok(Some(rel))
    } else {
        Err(format!("include path not allowed: {rel:?}"))
    }
}

/// Every part the shell names, in order.
pub fn include_parts(shell: &str) -> Result<Vec<&str>, String> {
    let mut out = Vec::new();
    for line in shell.lines() {
        if let Some(rel) = include_target(line)? {
            out.push(rel);
        }
    }
    Ok(out)
}

/// The assembled page. `read` returns a part's text by its path relative
/// to `web/` (`dashboard/js/core.js`).
pub fn assemble(
    shell: &str,
    mut read: impl FnMut(&str) -> Result<String, String>,
) -> Result<String, String> {
    let mut out = String::with_capacity(shell.len() * 12);
    for line in shell.split_inclusive('\n') {
        let bare = line.strip_suffix('\n').unwrap_or(line);
        let bare = bare.strip_suffix('\r').unwrap_or(bare);
        let Some(rel) = include_target(bare)? else {
            out.push_str(line);
            continue;
        };
        let part = read(rel)?;
        if part.is_empty() || !part.ends_with('\n') {
            return Err(format!(
                "{rel}: a part must be non-empty and end in a newline"
            ));
        }
        if part.lines().any(|l| l.starts_with(INCLUDE_OPEN)) {
            return Err(format!("{rel}: a part may not include another part"));
        }
        out.push_str(&part);
    }
    Ok(out)
}

/// Assemble from a `web/` directory on disk.
pub fn assemble_dir(web: &std::path::Path) -> Result<String, String> {
    let shell_path = web.join("dashboard.html");
    let shell = std::fs::read_to_string(&shell_path)
        .map_err(|e| format!("{}: {e}", shell_path.display()))?;
    assemble(&shell, |rel| {
        let p = web.join(rel);
        std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parts<'a>(p: &'a [(&'a str, &'a str)]) -> impl FnMut(&str) -> Result<String, String> + 'a {
        move |rel| {
            p.iter()
                .find(|(n, _)| *n == rel)
                .map(|(_, b)| b.to_string())
                .ok_or_else(|| format!("{rel} missing"))
        }
    }

    #[test]
    fn a_marker_line_becomes_the_part_and_nothing_else_moves() {
        let shell = "<style>\n<!--#include dashboard/css/a.css-->\n</style>\r\n<!--#include dashboard/js/b-c_1.js-->\r\nend";
        let got = assemble(
            shell,
            parts(&[
                ("dashboard/css/a.css", "a{}\n"),
                ("dashboard/js/b-c_1.js", "x();\n"),
            ]),
        )
        .unwrap();
        assert_eq!(got, "<style>\na{}\n</style>\r\nx();\nend");
        assert_eq!(
            include_parts(shell).unwrap(),
            ["dashboard/css/a.css", "dashboard/js/b-c_1.js"]
        );
    }

    #[test]
    fn the_three_rules_refuse_loudly() {
        for bad in [
            "<!--#include dashboard/js/a.js",
            "<!--#include ../config.json-->",
            "<!--#include dashboard/../x.js-->",
            "<!--#include dashboard/js/A.js-->",
            "<!--#include dashboard/js/a.html-->",
            "<!--#include dashboard/js//a.js-->",
            "<!--#include dashboard.js-->",
            "<!--#include other/a.js-->",
            "<!--#include /dashboard/a.js-->",
        ] {
            assert!(include_target(bad).is_err(), "{bad:?} must be refused");
        }
        let shell = "<!--#include dashboard/js/a.js-->\n";
        for part in ["", "x();", "<!--#include dashboard/js/b.js-->\n"] {
            assert!(
                assemble(shell, parts(&[("dashboard/js/a.js", part)])).is_err(),
                "part {part:?} must be refused"
            );
        }
        assert!(assemble(shell, parts(&[])).is_err(), "a missing part fails");
        // Indented, or not alone on its line: ordinary markup, untouched.
        let inert = " <!--#include dashboard/js/a.js-->\nx <!--#include dashboard/js/a.js-->\n";
        assert_eq!(assemble(inert, parts(&[])).unwrap(), inert);
    }
}
