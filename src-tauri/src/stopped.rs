//! How the app stopped, when it didn't close: small notes written to "diagnostics/" in the kept
//! folder at the time, which the page reads on the next start (src/diagnostics.ts) and offers as
//! part of a problem report. Nothing is sent anywhere, and no note holds a file's name, a path or
//! anything from a document: only what kind of stop it was, and numbers.
//!
//! - "stop-<time>-<n>.txt": the page's process ended or stopped answering, Windows was closing, or
//!   the app's own code hit a fault (the exception's number, and where in which module).
//! - "shell.txt": when the app itself (not the page) was last running, every half minute, and when it
//!   started. The page keeps a time of its own, so the two together tell a frozen page from an app that ended.
//!
//! A Rust panic has a file of its own (catch_panics in lib.rs).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
#[cfg(desktop)]
use std::sync::atomic::AtomicUsize;
use std::sync::{Mutex, OnceLock};
#[cfg(desktop)]
use std::time::Instant;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The diagnostics folder, set once at the start.
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// How often the page was loaded again, and the last of those that started (page_back): a wait for
/// one load must not take a later one, still loading, for its own that failed.
#[cfg(desktop)]
static LOADS: Loads = Loads { asked: AtomicUsize::new(0), back: AtomicUsize::new(0) };

#[cfg(desktop)]
struct Loads {
    asked: AtomicUsize,
    back: AtomicUsize,
}

#[cfg(desktop)]
impl Loads {
    fn begin(&self) -> usize {
        self.asked.fetch_add(1, Ordering::SeqCst) + 1
    }
    fn started(&self) {
        self.back.store(self.asked.load(Ordering::SeqCst), Ordering::SeqCst);
    }
    /// Whether load `n` is still the last one asked for, and has not started.
    fn stuck(&self, n: usize) -> bool {
        self.asked.load(Ordering::SeqCst) == n && self.back.load(Ordering::SeqCst) < n
    }
}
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

/// Whether a note is to be written: each only once in a run (a page that stops answering is told of
/// again and again), and past the most, only the two that say how the app itself ended.
fn wanted(said: &mut Vec<String>, text: &str) -> bool {
    let last = text == CLOSING || text.starts_with("app fault");
    // (each page that ended counts: the notes are read, and gone, once the page is loaded again. So
    // they have a limit of their own, which other notes don't use up)
    let of_page = |t: &str| t.starts_with("page ended") || t.starts_with("browser ended");
    let page = of_page(text);
    let again = !text.starts_with("page ended") && said.iter().any(|t| t == text);
    let most = if page { 5 * MOST } else { MOST };
    if again || (said.iter().filter(|t| of_page(t) == page).count() >= most && !last) {
        return false;
    }
    said.push(text.to_owned());
    true
}

/// The notes written in this run.
static SAID: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// Windows is shutting down or signing out.
#[cfg_attr(not(windows), allow(dead_code))]
const CLOSING: &str = "windows closing";

/// Note something that ended the app or its page.
#[cfg_attr(not(any(windows, target_os = "linux", target_os = "macos")), allow(dead_code))]
pub(crate) fn note(text: &str) {
    let Some(dir) = DIR.get() else { return };
    let mut said = SAID.lock().unwrap_or_else(|e| e.into_inner());
    if wanted(&mut said, text) {
        let _ = write_note(dir, now_ms(), said.len(), text);
    }
}

/// Windows was asked not to close after all: the note goes again.
#[cfg_attr(not(windows), allow(dead_code))]
fn called_off(dir: &Path) {
    SAID.lock().unwrap_or_else(|e| e.into_inner()).retain(|t| t != CLOSING);
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let ours = e.file_name().to_string_lossy().starts_with("stop-");
        if ours && std::fs::read_to_string(e.path()).is_ok_and(|t| t == CLOSING) {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// The last run's "shell.txt" is put aside for the page to read (it starts after this run's first
/// one is written).
fn keep_last(dir: &Path) {
    let last = dir.join("shell-last.txt");
    let _ = std::fs::remove_file(&last);
    let _ = std::fs::rename(dir.join("shell.txt"), last);
}

/// How often the page may be loaded again before the person is asked: a page that ends each time it
/// is loaded must not go round for ever.
#[cfg(desktop)]
const TRIES: usize = 2;
#[cfg(desktop)]
const TRIES_IN: Duration = Duration::from_secs(5 * 60);

/// Whether to try once more, given when it was tried before (`now` joins them).
#[cfg(desktop)]
fn again(tried: &mut Vec<Instant>, now: Instant) -> bool {
    tried.retain(|t| now.duration_since(*t) < TRIES_IN);
    tried.push(now);
    tried.len() <= TRIES
}

/// The page's process ended: the window shows nothing that works, and its closing question can't be
/// asked, so not even the X closes it. The page is loaded again, and offers the recovery copies as it
/// does after any stop. (From a thread of its own: this is called from inside the page's own event.
/// Not on an iPad, where nothing says that the page ended.)
#[cfg(desktop)]
pub(crate) fn page_ended(app: &tauri::AppHandle) {
    static TRIED: Mutex<Vec<Instant>> = Mutex::new(Vec::new());
    let more = again(&mut TRIED.lock().unwrap_or_else(|e| e.into_inner()), Instant::now());
    let app = app.clone();
    std::thread::spawn(move || {
        // what the page that ended had open, or had asked to be told of, is the new page's to ask for
        // (at once: a file opened from here on waits for that page)
        crate::file_types::page_gone(&app);
        crate::ole::page_gone();
        crate::si_file::page_gone();
        std::thread::sleep(Duration::from_millis(300));
        let Some(page) = still_open(&app) else { return };
        if !more {
            ask(&app);
            return;
        }
        #[cfg(target_os = "macos")]
        let _ = app.run_on_main_thread(crate::mac_quit::cancelled);
        // (a slide show's audience window has lost the show it follows)
        for (label, other) in tauri::Manager::webview_windows(&app) {
            if label != "main" {
                let _ = other.destroy();
            }
        }
        let load = LOADS.begin();
        // (a reload that fails says so only in the log, so the new page's first question is waited for)
        let failed = page.reload().is_err();
        if !failed {
            std::thread::sleep(BACK_IN);
        }
        if (failed || LOADS.stuck(load)) && tauri::Manager::get_webview_window(&app, "main").is_some() {
            ask(&app);
        }
    });
}

/// How long a page loaded again may take to start.
#[cfg(desktop)]
const BACK_IN: Duration = Duration::from_secs(90);

/// The page has started (keep_list).
pub(crate) fn page_back() {
    #[cfg(desktop)]
    LOADS.started();
}

/// The app's window, unless the app or Windows is closing: then its page ends too, which is no reason to do anything.
fn still_open(app: &tauri::AppHandle) -> Option<tauri::WebviewWindow> {
    if SAID.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|t| t == CLOSING) {
        return None;
    }
    tauri::Manager::get_webview_window(app, "main")
}

/// WebView2's browser process ended, and the page's view with it: only a new start brings it back.
#[cfg_attr(not(windows), allow(dead_code))]
fn browser_ended(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        if still_open(&app).is_some() {
            ask(&app);
        }
    });
}

/// The window can't be brought back by itself: a message of the system's own says so.
fn ask(app: &tauri::AppHandle) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
    // (a test copy has no dialogs: nobody is there to answer)
    if crate::test_copy::on() {
        app.exit(1);
        return;
    }
    static ASKED: AtomicBool = AtomicBool::new(false);
    if ASKED.swap(true, Ordering::SeqCst) {
        return;
    }
    let restart = app
        .dialog()
        .message("Chemweave’s window stopped working and couldn’t be shown again. Unsaved work that has a recovery copy is offered when Chemweave next starts.")
        .title("Chemweave Stopped Working")
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCancelCustom("Restart".to_string(), "Close".to_string()))
        .blocking_show();
    if restart {
        app.restart();
    } else {
        app.exit(1);
    }
}

/// Start watching, from the app's setup.
pub(crate) fn watch(app: &tauri::AppHandle) {
    let Ok(dir) = crate::keep::root(app).map(|r| r.join("diagnostics")) else { return };
    if DIR.set(dir.clone()).is_err() {
        return;
    }
    keep_last(&dir);
    let from = now_ms();
    std::thread::spawn(move || {
        let _ = std::fs::create_dir_all(&dir);
        loop {
            let _ = std::fs::write(dir.join("shell.txt"), format!("{} {from}", now_ms()));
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
        let app = tauri::Manager::app_handle(window).clone();
        let _ = window.with_webview(move |wv| {
            wv.inner().connect_web_process_terminated(move |_, why| {
                super::note(match why {
                    WebProcessTerminationReason::Crashed => "page ended: crashed",
                    WebProcessTerminationReason::ExceededMemoryLimit => "page ended: out of memory",
                    _ => "page ended: stopped by the app",
                });
                super::page_ended(&app);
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
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering::SeqCst};
    use std::sync::OnceLock;
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2ProcessFailedEventArgs2, COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_REASON};
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::Interface;
    use windows::Win32::Foundation::{HMODULE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Diagnostics::Debug::{SetUnhandledExceptionFilter, EXCEPTION_POINTERS, LPTOP_LEVEL_EXCEPTION_FILTER};
    use windows::Win32::System::LibraryLoader::{GetModuleFileNameW, GetModuleHandleExW, GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS, GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT};
    use windows::Win32::System::Threading::Sleep;
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{WM_ENDSESSION, WM_QUERYENDSESSION};

    /// The app's window tells us that Windows is closing, and WebView2 that one of its processes failed.
    pub fn watch_page(window: &tauri::WebviewWindow) {
        if let Ok(hwnd) = window.hwnd() {
            let _ = unsafe { SetWindowSubclass(HWND(hwnd.0 as _), Some(session_end), 1, 0) };
        }
        let app = tauri::Manager::app_handle(window).clone();
        let _ = window.with_webview(move |wv| {
            let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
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
                match kind.0 {
                    0 => super::browser_ended(&app),
                    1 => super::page_ended(&app),
                    // (the others WebView2 starts again itself, and a page that doesn't answer may yet)
                    _ => {}
                }
                Ok(())
            }));
            if let Ok(core) = unsafe { wv.controller().CoreWebView2() } {
                let mut token = 0i64;
                let _ = unsafe { core.add_ProcessFailed(&handler, &mut token) };
            }
        });
    }

    /// Windows asks every window first (WM_QUERYENDSESSION), then says whether it closes
    /// (WM_ENDSESSION). The window library ends the app at the second, in a hidden window of its own
    /// that may be told before this one, so the note is written at the first and taken back if the
    /// shutdown is called off.
    unsafe extern "system" fn session_end(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if msg == WM_QUERYENDSESSION {
            super::note(super::CLOSING);
        } else if msg == WM_ENDSESSION && wp.0 == 0 {
            if let Some(dir) = super::DIR.get() {
                super::called_off(dir);
            }
        }
        unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
    }

    /// The fault: its number and address, for the thread that writes it down.
    static CODE: AtomicU32 = AtomicU32::new(0);
    static FAULTED: AtomicBool = AtomicBool::new(false);
    static AT: AtomicUsize = AtomicUsize::new(0);
    /// 0: none yet; 1: to be written; 2: written.
    static STAGE: AtomicU32 = AtomicU32::new(0);
    static WRITER: OnceLock<std::thread::Thread> = OnceLock::new();
    /// The filter that was there before (Windows' own error report, or a library's).
    static BEFORE: OnceLock<LPTOP_LEVEL_EXCEPTION_FILTER> = OnceLock::new();

    /// A fault in native code (not a Rust panic) ends the app with no word of its own. The note is
    /// written by a thread that waits for it: the one at fault may hold the memory allocator's lock
    /// or have no stack left, and asking it to write a file could leave the app hanging instead.
    pub fn catch_faults() {
        let writer = std::thread::spawn(|| loop {
            std::thread::park();
            if STAGE.load(SeqCst) == 1 {
                let at = AT.load(SeqCst);
                let (name, start) = module_at(at);
                super::note(&format!("app fault: 0x{:08X} in {name}+0x{:X}", CODE.load(SeqCst), at.wrapping_sub(start)));
                STAGE.store(2, SeqCst);
            }
        });
        let _ = WRITER.set(writer.thread().clone());
        let _ = BEFORE.set(unsafe { SetUnhandledExceptionFilter(Some(fault)) });
    }

    /// The exception's number, and the module it was in with the distance from its start: enough to
    /// find the place in the build, with nothing of what was in memory. Windows' own handling follows.
    unsafe extern "system" fn fault(info: *const EXCEPTION_POINTERS) -> i32 {
        const EXCEPTION_CONTINUE_SEARCH: i32 = 0;
        let record = unsafe { info.as_ref().and_then(|i| i.ExceptionRecord.as_ref()) };
        if let (Some(r), Some(writer)) = (record, WRITER.get()) {
            // (only the first fault: one while it is being written goes straight on)
            if !FAULTED.swap(true, SeqCst) {
                AT.store(r.ExceptionAddress as usize, SeqCst);
                CODE.store(r.ExceptionCode.0 as u32, SeqCst);
                STAGE.store(1, SeqCst);
                writer.unpark();
                // (at most a second: the writer may be stuck behind the same lock)
                for _ in 0..50 {
                    if STAGE.load(SeqCst) == 2 {
                        break;
                    }
                    unsafe { Sleep(20) };
                }
            }
        }
        match BEFORE.get() {
            Some(Some(before)) => unsafe { before(info) },
            _ => EXCEPTION_CONTINUE_SEARCH,
        }
    }

    /// The file name (never the folder) of the module holding an address, and where it starts.
    fn module_at(at: usize) -> (String, usize) {
        // (a call through nothing: Windows would take address 0 for the app itself)
        if at == 0 {
            return ("unknown".into(), 0);
        }
        let mut m = HMODULE::default();
        let flags = GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT;
        if unsafe { GetModuleHandleExW(flags, windows::core::PCWSTR(at as *const u16), &mut m) }.is_err() {
            return ("unknown".into(), 0);
        }
        let mut buf = [0u16; 520];
        let n = unsafe { GetModuleFileNameW(Some(m), &mut buf) } as usize;
        let path = String::from_utf16_lossy(&buf[..n.min(buf.len())]);
        let name = path.rsplit(['\\', '/']).next().filter(|n| !n.is_empty()).unwrap_or("unknown");
        (name.to_owned(), m.0 as usize)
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
    fn a_note_is_written_once_and_how_the_app_ended_always() {
        let mut said = Vec::new();
        assert!(wanted(&mut said, "page not answering"));
        assert!(!wanted(&mut said, "page not answering"));
        // a second crash alike is a crash of its own (its note is read when the page is loaded again)
        assert!(wanted(&mut vec!["page ended: crashed".to_string()], "page ended: crashed"));
        // a crash is noted however many other notes there are
        let mut many: Vec<String> = (0..MOST).map(|i| format!("graphics process ended (0x{i:08X})")).collect();
        assert!(wanted(&mut many, "page ended: out of memory"));
        for i in 0..20 {
            wanted(&mut said, &format!("graphics process ended (0x{i:08X})"));
        }
        assert_eq!(said.len(), MOST);
        assert!(!wanted(&mut said, "frame ended"));
        assert!(wanted(&mut said, CLOSING));
        assert!(wanted(&mut said, "app fault: 0xC0000005 in example.dll+0x10"));
    }

    #[test]
    fn a_shutdown_called_off_takes_its_note_back() {
        let dir = std::env::temp_dir().join(format!("chemweave-called-off-{}", std::process::id()));
        write_note(&dir, 7, 0, "page ended").unwrap();
        write_note(&dir, 8, 1, CLOSING).unwrap();
        called_off(&dir);
        assert!(dir.join("stop-7-0.txt").exists());
        assert!(!dir.join("stop-8-1.txt").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_page_that_keeps_ending_is_loaded_again_twice_then_asked_about() {
        let t = Instant::now();
        let mut tried = Vec::new();
        assert!(again(&mut tried, t));
        assert!(again(&mut tried, t + Duration::from_secs(10)));
        assert!(!again(&mut tried, t + Duration::from_secs(20)));
        // much later is a new trouble
        assert!(again(&mut tried, t + TRIES_IN * 3));
    }

    #[test]
    fn a_wait_for_one_load_does_not_take_a_later_one_for_its_own() {
        let loads = Loads { asked: AtomicUsize::new(0), back: AtomicUsize::new(0) };
        let first = loads.begin();
        assert!(loads.stuck(first));
        loads.started();
        assert!(!loads.stuck(first));
        // the page ends again before the first wait is over: that wait says nothing of the second load
        let second = loads.begin();
        assert!(!loads.stuck(first));
        assert!(loads.stuck(second));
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
