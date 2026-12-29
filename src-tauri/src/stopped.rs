//! How the app stopped, when it didn't close: small notes written to "diagnostics/" in the kept
//! folder at the time, which the page reads on the next start (src/diagnostics.ts) and offers as
//! part of a problem report. Nothing is sent anywhere, and no note holds a file's name, a path or
//! anything from a document: only what kind of stop it was, and numbers.
//!
//! - "stop-<time>.txt": the page's process ended or stopped answering, Windows was closing, or
//!   the app's own code hit a fault (the exception's number, and where in which module).
//! - "shell.txt": when the app itself (not the page) was last running, every half minute. The page
//!   keeps a time of its own, so the two together tell a frozen page from an app that ended.
//!
//! A Rust panic has a file of its own (catch_panics in lib.rs).

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The diagnostics folder, set once at the start.
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// How often the app says it is running (BEAT_MS in src/diagnostics.ts).
const BEAT: Duration = Duration::from_secs(30);
/// At most this many notes in a run: a page that keeps failing must not fill the folder.
const MOST: usize = 10;

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis())
}

/// Write one note into `dir`, `n` telling apart two in the same millisecond.
fn write_note(dir: &Path, ms: u128, n: usize, text: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    std::fs::write(dir.join(format!("stop-{ms}-{n}.txt")), text)
}

/// Note something that ended the app or its page.
#[cfg_attr(not(any(windows, target_os = "linux", target_os = "macos")), allow(dead_code))]
pub(crate) fn note(text: &str) {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NOTES: AtomicUsize = AtomicUsize::new(0);
    let n = NOTES.fetch_add(1, Ordering::Relaxed);
    if n >= MOST {
        return;
    }
    if let Some(dir) = DIR.get() {
        let _ = write_note(dir, now_ms(), n, text);
    }
}

/// The last run's "shell.txt" is put aside for the page to read (it starts after this run's first
/// one is written).
fn keep_last(dir: &Path) {
    let last = dir.join("shell-last.txt");
    let _ = std::fs::remove_file(&last);
    let _ = std::fs::rename(dir.join("shell.txt"), last);
}

/// Start watching, from the app's setup.
pub(crate) fn watch(app: &tauri::AppHandle) {
    let Ok(dir) = crate::keep::root(app).map(|r| r.join("diagnostics")) else { return };
    if DIR.set(dir.clone()).is_err() {
        return;
    }
    keep_last(&dir);
    std::thread::spawn(move || {
        let _ = std::fs::create_dir_all(&dir);
        loop {
            let _ = std::fs::write(dir.join("shell.txt"), now_ms().to_string());
            std::thread::sleep(BEAT);
        }
    });
    #[cfg(windows)]
    imp::catch_faults();
    #[cfg(any(windows, target_os = "linux"))]
    if let Some(w) = tauri::Manager::get_webview_window(app, "main") {
        imp::watch_page(&w);
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    pub fn watch_page(window: &tauri::WebviewWindow) {
        let _ = window.with_webview(|wv| {
            wv.inner().connect_web_process_terminated(|_, why| {
                super::note(match why {
                    WebProcessTerminationReason::Crashed => "page ended: crashed",
                    WebProcessTerminationReason::ExceededMemoryLimit => "page ended: out of memory",
                    _ => "page ended: stopped by the app",
                });
            });
        });
    }
}

/// What WebView2 calls the process that failed (COREWEBVIEW2_PROCESS_FAILED_KIND).
#[cfg_attr(not(windows), allow(dead_code))]
fn failed_kind(kind: i32) -> &'static str {
    match kind {
        0 => "browser ended",
        1 => "page ended",
        2 => "page not answering",
        3 => "frame ended",
        4 => "utility process ended",
        5 => "sandbox helper ended",
        6 => "graphics process ended",
        _ => "another process ended",
    }
}

/// Why (COREWEBVIEW2_PROCESS_FAILED_REASON).
#[cfg_attr(not(windows), allow(dead_code))]
fn failed_reason(reason: i32) -> &'static str {
    match reason {
        1 => "not answering",
        2 => "terminated",
        3 => "crashed",
        4 => "failed to start",
        5 => "out of memory",
        6 => "profile deleted",
        _ => "unexpected",
    }
}

#[cfg(windows)]
mod imp {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_REASON};
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::Interface;
    use windows::Win32::Foundation::{HMODULE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Diagnostics::Debug::{SetUnhandledExceptionFilter, EXCEPTION_POINTERS};
    use windows::Win32::System::LibraryLoader::{GetModuleFileNameW, GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS, GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::WM_ENDSESSION;

    /// The app's window tells us that Windows is closing, and WebView2 that one of its processes failed.
    pub fn watch_page(window: &tauri::WebviewWindow) {
        if let Ok(hwnd) = window.hwnd() {
            // (set after the window's own handler, so it is asked first: that one ends the app at once)
            let _ = unsafe { SetWindowSubclass(HWND(hwnd.0 as _), Some(session_end), 1, 0) };
        }
        let _ = window.with_webview(|wv| {
            let handler = ProcessFailedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                unsafe { args.ProcessFailedKind(&mut kind)? };
                let mut text = super::failed_kind(kind.0).to_owned();
                // (an older runtime doesn't say why)
                if let Ok(more) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() {
                    let mut why = COREWEBVIEW2_PROCESS_FAILED_REASON::default();
                    let mut code = 0i32;
                    if unsafe { more.Reason(&mut why) }.is_ok() {
                        text += &format!(": {}", super::failed_reason(why.0));
                    }
                    if unsafe { more.ExitCode(&mut code) }.is_ok() {
                        text += &format!(" (0x{:08X})", code as u32);
                    }
                }
                super::note(&text);
                Ok(())
            }));
            if let Ok(core) = unsafe { wv.controller().CoreWebView2() } {
                let mut token = 0i64;
                let _ = unsafe { core.add_ProcessFailed(&handler, &mut token) };
            }
        });
    }

    unsafe extern "system" fn session_end(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        // (wParam 0: the shutdown was called off)
        if msg == WM_ENDSESSION && wp.0 != 0 {
            super::note("windows closing");
        }
        unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
    }

    /// A fault in native code (not a Rust panic) ends the app with no word of its own.
    pub fn catch_faults() {
        unsafe { SetUnhandledExceptionFilter(Some(fault)) };
    }

    /// The exception's number, and the module it was in with the distance from its start: enough to
    /// find the place in the build, with nothing of what was in memory. Windows' own handling follows.
    unsafe extern "system" fn fault(info: *const EXCEPTION_POINTERS) -> i32 {
        const EXCEPTION_CONTINUE_SEARCH: i32 = 0;
        static ONCE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        // (a fault while this one is being written goes straight on)
        if ONCE.swap(true, std::sync::atomic::Ordering::SeqCst) {
            return EXCEPTION_CONTINUE_SEARCH;
        }
        let record = unsafe { info.as_ref().and_then(|i| i.ExceptionRecord.as_ref()) };
        if let Some(r) = record {
            let at = r.ExceptionAddress as usize;
            let (name, start) = module_at(at);
            super::note(&format!("app fault: 0x{:08X} in {name}+0x{:X}", r.ExceptionCode.0 as u32, at.wrapping_sub(start)));
        }
        EXCEPTION_CONTINUE_SEARCH
    }

    /// The file name (never the folder) of the module holding an address, and where it starts.
    fn module_at(at: usize) -> (String, usize) {
        let mut m = HMODULE::default();
        let flags = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
        if unsafe { GetModuleHandleExW(flags, windows::core::PCWSTR(at as *const u16), &mut m) }.is_err() {
            return ("unknown".into(), 0);
        }
        let mut buf = [0u16; 520];
        let n = unsafe { GetModuleFileNameW(Some(m), &mut buf) } as usize;
        let path = String::from_utf16_lossy(&buf[..n.min(buf.len())]);
        (path.rsplit(['\\', '/']).next().unwrap_or("unknown").to_owned(), m.0 as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_runs_time_is_put_aside_and_notes_are_kept_apart() {
        let dir = std::env::temp_dir().join(format!("chemweave-stopped-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // the first start has none to put aside
        keep_last(&dir);
        assert!(!dir.join("shell-last.txt").exists());
        std::fs::write(dir.join("shell.txt"), "1000").unwrap();
        std::fs::write(dir.join("shell-last.txt"), "500").unwrap();
        keep_last(&dir);
        assert_eq!(std::fs::read_to_string(dir.join("shell-last.txt")).unwrap(), "1000");
        assert!(!dir.join("shell.txt").exists());
        // a start after one with none leaves no older time behind
        keep_last(&dir);
        assert!(!dir.join("shell-last.txt").exists());
        write_note(&dir, 7, 0, "page ended").unwrap();
        write_note(&dir, 7, 1, "windows closing").unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("stop-7-0.txt")).unwrap(), "page ended");
        assert_eq!(std::fs::read_to_string(dir.join("stop-7-1.txt")).unwrap(), "windows closing");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn webview2s_numbers_are_put_into_words() {
        // (the values of WebView2's COREWEBVIEW2_PROCESS_FAILED_KIND and _REASON)
        assert_eq!(failed_kind(1), "page ended");
        assert_eq!(failed_kind(2), "page not answering");
        assert_eq!(failed_reason(5), "out of memory");
        assert_eq!(failed_reason(99), "unexpected");
    }
}
