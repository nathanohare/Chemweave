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
//   - it uses no folder of the person's own copy: a portable copy otherwise also looks after the SI
//     Project working copies an earlier version left in the computer's own folder (si_file.rs);
//   - the clipboard, printers, file types, the Word registration, Zotero, updates, the inspector and
//     every program it could start (xtb, Windows Settings) are refused;
//   - the plugins that show Windows' own windows or open the browser (dialog, opener, updater,
//     process) aren't there, so asking them is an error;
//   - test_copy.js runs before the page and stops what the page could do by itself: the system
//     clipboard, printing, other windows, full screen, coming to the front.
// It opens no way in from outside: the script does that itself, through WebView2's own settings.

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
    fn opens_behind_without_the_keyboard() {
        let mut w = [tauri::utils::config::WindowConfig::default()];
        assert!(w[0].focus && !w[0].always_on_bottom);
        keep_behind(&mut w);
        assert!(!w[0].focus && w[0].always_on_bottom);
    }
}
