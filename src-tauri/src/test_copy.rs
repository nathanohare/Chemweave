// A test copy: a second copy of the app that a test script starts and drives in the background
// (scripts/test-copy.mjs) while the person goes on using their own copy and the computer. It is
// on when CHEMWEAVE_TEST_COPY is 1, and only for a copy with a "Chemweave Data" folder beside it
// (portable.rs), so its settings and kept files are never the person's own.
//
// All it does is keep to itself:
//   - it doesn't join the one-copy-at-a-time rule, so it starts beside an open Chemweave and never
//     takes a file the person double-clicks;
//   - it doesn't offer itself to Word and PowerPoint for editing drawings in their documents;
//   - it opens behind the other windows without taking the keyboard;
//   - it writes, moves and deletes files only inside its own folder (the one the app sits in), so a
//     workspace or project that names files elsewhere can be opened but never changes them;
//   - it uses no folder of the person's own copy: a portable copy otherwise also looks after the SI
//     Project working copies an earlier version left in the computer's own folder (si_file.rs);
//   - the clipboard, printers, file types, the Word registration, Zotero, updates, the inspector and
//     every program it could start (xtb, Windows Settings) are refused;
//   - the plugins that show Windows' own windows or open the browser (dialog, opener, updater,
//     process) aren't there, so asking them is an error;
//   - test_copy.js runs before the page and stops what the page could do by itself: the system
//     clipboard, printing, other windows, full screen, coming to the front.
// It opens no way in from outside: the script does that itself, through WebView2's own settings.

use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

pub const VAR: &str = "CHEMWEAVE_TEST_COPY";

/// Runs before the page's own scripts, in every window.
pub const PAGE_SCRIPT: &str = include_str!("test_copy.js");

/// Whether the variable asks for a test copy.
fn asked(value: Option<&std::ffi::OsStr>) -> bool {
    value.is_some_and(|v| v == "1")
}

/// Whether this is a test copy.
pub fn on() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| asked(std::env::var_os(VAR).as_deref()) && crate::portable::settings_folder().is_some())
}

/// A test copy was asked for but this copy has no settings of its own: it must not start, as it
/// would use the person's.
pub fn misplaced() -> bool {
    asked(std::env::var_os(VAR).as_deref()) && !on()
}

/// An error, in a test copy, for something that reaches past it to the rest of the computer.
pub fn refuse(what: &str) -> Result<(), String> {
    refuse_if(on(), what)
}

fn refuse_if(test_copy: bool, what: &str) -> Result<(), String> {
    if test_copy { Err(format!("This is a test copy of Chemweave, which leaves {what} alone.")) } else { Ok(()) }
}

/// An error, in a test copy, for writing, moving or deleting `path` outside its own folder. Every
/// command that is given a path to change asks this first.
pub fn may_change(path: &str) -> Result<(), String> {
    if !on() {
        return Ok(());
    }
    let own = crate::portable::settings_folder().and_then(Path::parent);
    if own.is_some_and(|own| within(own, Path::new(path))) { Ok(()) } else { Err(format!("This is a test copy of Chemweave, which changes no files outside its own folder: {path}")) }
}

/// Whether `path`, once its links are followed, is inside `own`. The part of it that isn't there yet
/// is taken as named. Not sure means no.
fn within(own: &Path, path: &Path) -> bool {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return false;
    }
    let Ok(own) = own.canonicalize() else { return false };
    let inside = |p: &Path| {
        // the nearest part that is there (a link counts as there, even to nothing: it can't be followed, so no)
        let there: Option<PathBuf> = p.ancestors().find(|a| a.symlink_metadata().is_ok()).and_then(|a| a.canonicalize().ok());
        there.is_some_and(|t| t.starts_with(&own))
    };
    // (the folder it is in too: a link from outside into the test copy would itself be replaced)
    inside(path) && path.parent().is_some_and(inside)
}

/// The windows open behind the others, without taking the keyboard.
#[cfg_attr(mobile, allow(dead_code))]
pub fn keep_behind(windows: &mut [tauri::utils::config::WindowConfig]) {
    for w in windows {
        w.focus = false;
        w.always_on_bottom = true;
        w.title = "Chemweave (Test Copy)".into();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_when_asked_for() {
        assert!(asked(Some("1".as_ref())));
        for v in ["", "0", "true", "11"] {
            assert!(!asked(Some(v.as_ref())), "{v}");
        }
        assert!(!asked(None));
        // (the tests themselves aren't a test copy)
        assert!(!on());
    }

    #[test]
    fn refuses_only_in_a_test_copy() {
        assert!(refuse_if(false, "the clipboard").is_ok());
        assert_eq!(refuse_if(true, "the clipboard").unwrap_err(), "This is a test copy of Chemweave, which leaves the clipboard alone.");
    }

    #[test]
    fn changes_files_only_in_its_own_folder() {
        let base = std::env::temp_dir().join(format!("ci-test-copy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let own = base.join("app");
        std::fs::create_dir_all(own.join("files")).unwrap();
        std::fs::create_dir_all(base.join("app-other")).unwrap();
        std::fs::write(base.join("theirs.cdxml"), "").unwrap();
        for p in ["files/a.cdxml", "new.cdxml", "new/deep/a.cdxml"] {
            assert!(within(&own, &own.join(p)), "{p}");
        }
        for p in [base.join("theirs.cdxml"), base.join("new.cdxml"), base.join("app-other/a.cdxml"), own.clone(), own.join("../theirs.cdxml"), own.join("none/../../theirs.cdxml"), PathBuf::from("a.cdxml")] {
            assert!(!within(&own, &p), "{}", p.display());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&base, own.join("out")).unwrap();
            std::os::unix::fs::symlink(base.join("gone.cdxml"), own.join("dangling.cdxml")).unwrap();
            assert!(!within(&own, &own.join("out/theirs.cdxml")));
            assert!(!within(&own, &own.join("out/new.cdxml")));
            assert!(!within(&own, &own.join("dangling.cdxml")));
            std::os::unix::fs::symlink(own.join("files"), base.join("in")).unwrap();
            assert!(!within(&own, &base.join("in")));
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn opens_behind_without_the_keyboard() {
        let mut w = [tauri::utils::config::WindowConfig::default()];
        assert!(w[0].focus && !w[0].always_on_bottom);
        keep_behind(&mut w);
        assert!(!w[0].focus && w[0].always_on_bottom);
    }
}
