// The desktop shell. All drawing and chemistry happen in the web page (../src);
// this opens the window, reads and writes the files the user picks, and runs a
// self-test used by the automatic Windows build.

mod address;
mod ai;
mod clipboard;
mod file_types;
mod folders;
mod keep;
mod live;
#[cfg(target_os = "macos")]
mod mac_quit;
mod network;
mod ole;
mod ole_pres;
mod on_path;
mod open_dialog;
mod package_update;
mod payload;
mod portable;
mod print;
mod recognise;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod recognise_model;
mod recognise_native;
mod si_file;
mod si_share;
mod stopped;
mod test_copy;
mod web;
mod xtb;
mod zotero;

use std::path::PathBuf;
use std::time::Duration;

/// Starting the app with CHEM_ILLUSTRATOR_SELFTEST set to a file path makes the page check
/// that drawing and the chemistry engine work, write a report to that file, and close.
fn selftest_path() -> Option<PathBuf> {
    std::env::var_os("CHEM_ILLUSTRATOR_SELFTEST").map(PathBuf::from)
}

#[tauri::command]
fn selftest_requested() -> bool {
    selftest_path().is_some()
}

#[tauri::command]
fn selftest_report(app: tauri::AppHandle, report: String, ok: bool) {
    if let Some(path) = selftest_path() {
        let _ = std::fs::write(path, report);
    }
    app.exit(if ok { 0 } else { 1 });
}

/// Read a file the user chose in an Open dialog. (The file commands here run off the main
/// thread, `async`: a big file, a slow or network disk or a sync program holding the file up
/// would otherwise freeze the whole window until it is done.)
#[tauri::command(async)]
fn read_text_file(app: tauri::AppHandle, path: String) -> Result<String, String> {
    ai::guard_key_file(&app, &path)?;
    String::from_utf8(read_user_file(std::path::Path::new(&path), MAX_READ)?).map_err(|_| format!("Could not read {path}: it is not text (UTF-8)."))
}

/// Save a file the user chose. The text goes to a temporary file next to it first, so a
/// failed save (full disk, lost network drive) never leaves a half-written drawing. `chosen`: the
/// person chose this file (Save, Save As, an export); without it, it is one the app names itself.
#[tauri::command(async)]
fn write_text_file(app: tauri::AppHandle, path: String, contents: String, chosen: Option<bool>, create_new: Option<bool>, root: Option<String>) -> Result<(), String> {
    test_copy::may_change(&path)?;
    ai::guard_key_file(&app, &path)?;
    save_file(&path, contents.as_bytes(), chosen.unwrap_or(false), create_new == Some(true), root.as_deref())
}

/// What the two saves (write_text_file, write_binary_file) do once the keys file is ruled out.
/// `chosen`: the person chose this file; `root` is the SI project's folder when the file is one of
/// its own, else None. `create_new`: only as a new file, never over one that is there.
fn save_file(path: &str, bytes: &[u8], chosen: bool, create_new: bool, root: Option<&str>) -> Result<(), String> {
    folders::not_through_project_link(std::path::Path::new(path))?;
    folders::not_over_project_link(root.map(std::path::Path::new), std::path::Path::new(path))?;
    if create_new {
        write_bytes_new(path, bytes)
    } else {
        write_file(path, bytes, chosen)
    }
}

/// Whether a file is there already (File > Save Workspace, so it doesn't write over one).
#[tauri::command(async)]
fn path_exists(path: String) -> bool {
    // (on Windows a device's name, "aux.cdxml", is "there" in every folder: it is no file, and saving
    // under it fails, so it is not there; an SI project renamed as it was unpacked asks too)
    !(cfg!(windows) && windows_device_path(&path)) && std::path::Path::new(&path).exists()
}

/// Whether a file is there, as path_exists, but a place that can't be looked at (a network
/// share gone, a folder it may not read) is an error, not "not there": Library Location copies
/// a library's PDFs, and must not take one it can't reach for one that was never there.
#[tauri::command(async)]
fn path_found(path: String) -> Result<bool, String> {
    found(std::path::Path::new(&path))
}

fn found(path: &std::path::Path) -> Result<bool, String> {
    path.try_exists().map_err(|e| format!("{} could not be looked at: {e}", path.display()))
}

/// Whether another program holds a file open for changing it (Windows): Word keeps the file it
/// edits open that way, and writes no "~$" owner file for one in OneDrive with AutoSave on.
/// Asking to read it while letting nobody else write fails then, with a sharing violation; the
/// file itself is never changed. Asked twice, so OneDrive syncing it for a moment doesn't count.
#[tauri::command(async)]
fn file_held(path: String) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;
        const ERROR_SHARING_VIOLATION: i32 = 32;
        let held = || {
            std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(&path).err().and_then(|e| e.raw_os_error()) == Some(ERROR_SHARING_VIOLATION)
        };
        if !held() {
            return false;
        }
        std::thread::sleep(Duration::from_millis(400));
        held()
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        false
    }
}

/// Read a file the user chose, as bytes (PowerPoint files, CDX drawings, pictures). `max`: only so many bytes from its start (a lock file).
#[tauri::command(async)]
fn read_binary_file(app: tauri::AppHandle, path: String, max: Option<u64>) -> Result<tauri::ipc::Response, String> {
    ai::guard_key_file(&app, &path)?;
    let path = std::path::Path::new(&path);
    match max {
        Some(max) => read_start(path, max.min(MAX_READ)),
        None => read_user_file(path, MAX_READ),
    }
    .map(tauri::ipc::Response::new)
}

/// Read a file of an SI project (`root` is its folder), as read_binary_file does, unless the way to
/// it goes through a link (or a junction) below the project folder, its own name included: what a
/// link reaches is not the project's own, and a planted link would read a file from elsewhere into
/// a copy, a snapshot or a document. (coordinators #808)
#[tauri::command(async)]
fn si_read_file(app: tauri::AppHandle, root: String, path: String) -> Result<tauri::ipc::Response, String> {
    if folders::through_link(std::path::Path::new(&root), std::path::Path::new(&path)) {
        return Err(format!("{path} is reached through a link to another place, so it isn't read as part of the project (through a link)."));
    }
    read_binary_file(app, path, None)
}

/// The size of a file dropped on the page, for a drop zone to judge before it reads it (as it does
/// a page drop's files), refused as `read_user_file` would refuse it: a folder, a pipe, a device,
/// or a file too large to read.
#[tauri::command(async)]
fn dropped_file_size(app: tauri::AppHandle, path: String) -> Result<u64, String> {
    ai::guard_key_file(&app, &path)?;
    user_file_size(std::path::Path::new(&path), MAX_READ)
}

/// `read_user_file`'s checks without the reading: the file's size.
pub(crate) fn user_file_size(path: &std::path::Path, max: u64) -> Result<u64, String> {
    if cfg!(windows) && windows_device_path(&path.to_string_lossy()) {
        return Err(not_ordinary(path));
    }
    let meta = std::fs::metadata(path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    ordinary_file(&meta, path, max)?;
    Ok(meta.len())
}

/// The most a file the user chose is read whole to hand to the page: 1 GB. (An answer of nearly 2 GB,
/// the most WebView2 can hold in one piece, fails on its way, and Tauri then sends every later message
/// the slow way: payload.rs.)
pub(crate) const MAX_READ: u64 = 1 << 30;

/// Read a whole file the user chose, dropped, or that a workspace or project lists, refusing (with
/// a plain message, and before reading any of it) anything that is not an ordinary file once links
/// are followed: a pipe would wait for a writer for ever, a link to a device such as /dev/zero
/// never ends, and a folder only gives the system's own error. A file over `max` bytes is refused too.
pub(crate) fn read_user_file(path: &std::path::Path, max: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let shown = path.display();
    if cfg!(windows) && windows_device_path(&path.to_string_lossy()) {
        return Err(not_ordinary(path));
    }
    let meta = std::fs::metadata(path).map_err(|e| format!("Could not read {shown}: {e}"))?;
    ordinary_file(&meta, path, max)?;
    let f = open_without_waiting(path).map_err(|e| format!("Could not read {shown}: {e}"))?;
    // (looked at again as opened: the name may have been given to something else in between)
    let meta = f.metadata().map_err(|e| format!("Could not read {shown}: {e}"))?;
    ordinary_file(&meta, path, max)?;
    let mut out = Vec::with_capacity(meta.len() as usize);
    // (no more than the limit, even from a file that grows while it is read)
    f.take(max + 1).read_to_end(&mut out).map_err(|e| format!("Could not read {shown}: {e}"))?;
    if out.len() as u64 > max {
        return Err(too_large(path, max));
    }
    Ok(out)
}

/// The first `most` bytes of an ordinary file, whatever its size.
fn read_start(path: &std::path::Path, most: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if cfg!(windows) && windows_device_path(&path.to_string_lossy()) {
        return Err(not_ordinary(path));
    }
    let could_not = |e: std::io::Error| format!("Could not read {}: {e}", path.display());
    ordinary_file(&std::fs::metadata(path).map_err(could_not)?, path, u64::MAX)?;
    let f = open_without_waiting(path).map_err(could_not)?;
    ordinary_file(&f.metadata().map_err(could_not)?, path, u64::MAX)?;
    let mut out = Vec::new();
    f.take(most).read_to_end(&mut out).map_err(could_not)?;
    Ok(out)
}

/// Why `meta` (of `path`) is not a file that can be read whole, if it isn't.
fn ordinary_file(meta: &std::fs::Metadata, path: &std::path::Path, max: u64) -> Result<(), String> {
    if meta.is_dir() {
        return Err(format!("{} is a folder, not a file.", path.display()));
    }
    if !meta.is_file() {
        return Err(not_ordinary(path));
    }
    if meta.len() > max {
        return Err(too_large(path, max));
    }
    Ok(())
}

pub(crate) fn not_ordinary(path: &std::path::Path) -> String {
    format!("{} is not an ordinary file (it may be a pipe or a device), so it was not read.", path.display())
}

/// Whether a Windows path names a device or a pipe rather than a file on a disk, which Windows
/// reports as a file: a path in the device namespace ("\\.\pipe\x", "\\.\COM1"), a verbatim
/// path other than to a drive, a share or a volume ("\\?\GLOBALROOT\Device\..."), or a reserved
/// device name as the file's name, with any extension ("CON", "nul.txt", "COM1", "conin$").
pub(crate) fn windows_device_path(path: &str) -> bool {
    let p = path.replace('/', "\\");
    let upper = p.to_ascii_uppercase();
    if upper.starts_with("\\\\.\\") {
        return true;
    }
    if let Some(rest) = upper.strip_prefix("\\\\?\\") {
        let drive = rest.len() >= 3 && rest.as_bytes()[0].is_ascii_alphabetic() && rest.as_bytes()[1..3] == *b":\\";
        if !(drive || rest.starts_with("UNC\\") || rest.starts_with("VOLUME{")) {
            return true;
        }
    }
    // (a verbatim path is used as it is written: a device name in it is an ordinary file's name)
    if upper.starts_with("\\\\?\\") {
        return false;
    }
    let mut name = upper.rsplit('\\').next().unwrap_or("");
    // (a drive-relative path, "C:CON")
    if name.len() >= 2 && name.as_bytes()[0].is_ascii_alphabetic() && name.as_bytes()[1] == b':' {
        name = &name[2..];
    }
    // (the name before its first dot, without the spaces and the colon Windows drops at its end: "NUL:", "COM1 ")
    let stem = name.split('.').next().unwrap_or("").trim_end_matches([' ', ':']);
    const RESERVED: &[&str] = &["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$", "CLOCK$"];
    let numbered = |s: &str, base: &str| s.strip_prefix(base).is_some_and(|n| matches!(n, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "\u{b9}" | "\u{b2}" | "\u{b3}"));
    RESERVED.contains(&stem) || numbered(stem, "COM") || numbered(stem, "LPT")
}

/// Whether any folder or the file a path names is a Windows device's name ("C:\\x\\NUL\\a.txt"), as
/// `windows_device_path` asks of the last name only: a folder made or moved there would be refused,
/// or reach the device. A verbatim path ("\\\\?\\C:\\NUL") is used as it is written, as there.
pub(crate) fn windows_device_part(path: &str) -> bool {
    let p = path.replace('/', "\\");
    if windows_device_path(&p) {
        return true;
    }
    !p.starts_with("\\\\?\\") && p.split('\\').any(|part| !part.is_empty() && windows_device_path(part))
}

fn too_large(path: &std::path::Path, max: u64) -> String {
    format!("{} is too large to open here (the most is {} GB).", path.display(), max as f64 / (1u64 << 30) as f64)
}

/// Open a file to read it without waiting: a pipe put in a file's place after it was looked at
/// opens at once rather than waiting for a writer (on Windows nothing waits to open).
pub(crate) fn open_without_waiting(path: &std::path::Path) -> std::io::Result<std::fs::File> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK).open(path)
    }
    #[cfg(not(unix))]
    {
        std::fs::File::open(path)
    }
}

/// Save bytes to a file the user chose. The page sends the bytes as they are, with the path
/// in a "path" header (percent-encoded, since headers only carry plain ASCII). A "chosen" header
/// says the person chose the file, as in write_text_file.
#[tauri::command(async)]
fn write_binary_file(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let bytes = crate::payload::bytes(request.body(), "expected the file's bytes")?;
    let raw = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .ok_or("no file name given")?;
    let path = percent_decode(raw)?;
    test_copy::may_change(&path)?;
    ai::guard_key_file(&app, &path)?;
    // (an SI project's folder, when the file is one of its own)
    let root = request.headers().get("root").map(|v| v.to_str().map_err(|_| "the project folder's name can't be read".to_string()).and_then(percent_decode)).transpose()?;
    let create_new = request.headers().get("create-new").is_some_and(|v| v.as_bytes() == b"1");
    save_file(&path, &bytes, request.headers().contains_key("chosen"), create_new, root.as_deref())
}

fn percent_decode(s: &str) -> Result<String, String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = b.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).ok_or("bad file name")?;
            out.push(u8::from_str_radix(hex, 16).map_err(|_| "bad file name")?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| "bad file name".into())
}

/// Write a file: one the person chose where save_target says (a link's own file), one the app names
/// itself in its own place.
fn write_file(path: &str, bytes: &[u8], chosen: bool) -> Result<(), String> {
    if !chosen {
        return write_bytes(path, bytes);
    }
    refuse_device(path, cfg!(windows))?;
    write_at(path, &folders::save_target(std::path::Path::new(path))?, bytes)
}

/// Write a file in its own place: what is at `path`, a link too, is replaced by it.
/// It goes through a temporary file next to the target, so a failed save never leaves half a file.
/// The temporary file's name is its own for each save (saves run on several threads now, and two to
/// one path must not write the same file).
fn write_bytes(path: &str, bytes: &[u8]) -> Result<(), String> {
    write_bytes_checked(path, bytes, cfg!(windows))
}

/// What a create-new save's error starts with when a file of that name is there already
/// (src/io/files.ts FILE_THERE_ALREADY reads it, and the page picks another name).
const FILE_THERE_ALREADY: &str = "A file of that name is there already: ";

/// As write_bytes, but only as a new file: the file system's own test of the name, so a folder
/// reached by two paths (a mapped drive and its network path, or a symbolic link), or another window
/// saving into it at the same moment, can't both have it. Batch Convert's files into a folder.
fn write_bytes_new(path: &str, bytes: &[u8]) -> Result<(), String> {
    write_bytes_new_checked(path, bytes, cfg!(windows))
}

fn write_bytes_new_checked(path: &str, bytes: &[u8], refuse_devices: bool) -> Result<(), String> {
    refuse_device(path, refuse_devices)?;
    let target = PathBuf::from(path);
    write_temp(&target, bytes)
        .and_then(|tmp| put_in_place_new(&tmp, &target, link_or_rename_new, folders::rename_retrying))
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => format!("{FILE_THERE_ALREADY}{path}"),
            _ => format!("Could not save {path}: {e}"),
        })
}

/// Give the written temporary file `tmp` the name `target`, only when nothing has that name
/// (AlreadyExists otherwise); `tmp` is gone afterwards either way. A hard link does it in one step:
/// it never replaces a file, and a program watching the folder (OneDrive, an antivirus) never sees
/// an empty one or holds the target up. Where the disk has no hard links (exFAT, some network
/// shares), a rename that replaces nothing does it in one step too (`link_or_rename_new`). Only where
/// the disk has neither is the name taken with a create-new open and the temporary file renamed over
/// it: a file another program puts under that name between the two would be replaced.
/// (`link` and `rename` are given, so the tests can make each fail.)
fn put_in_place_new(
    tmp: &std::path::Path,
    target: &std::path::Path,
    link: impl Fn(&std::path::Path, &std::path::Path) -> std::io::Result<()>,
    rename: impl Fn(&std::path::Path, &std::path::Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let put = match link(tmp, target) {
        Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => rename_onto_held_name(tmp, target, rename),
        linked => linked,
    };
    // (after the rename it is gone already; the save is made, or has failed, whatever comes of this)
    let _ = folders::remove_retrying(tmp);
    put
}

/// The last way of `put_in_place_new`: the name is taken with a create-new open, and `from` renamed over it. Where the
/// rename fails, `from` is still there.
fn rename_onto_held_name(
    from: &std::path::Path,
    target: &std::path::Path,
    rename: impl Fn(&std::path::Path, &std::path::Path) -> std::io::Result<()>,
) -> std::io::Result<()> {
    std::fs::OpenOptions::new().write(true).create_new(true).open(target).map(drop)?;
    rename(from, target).map_err(|e| {
        // (the empty file that held the name goes again, tried again while another program holds it, so a
        // failed save leaves nothing behind; where it won't go, that is said)
        if std::fs::metadata(target).is_ok_and(|m| m.len() == 0) && folders::remove_retrying(target).is_err() {
            return std::io::Error::new(e.kind(), format!("{e} (an empty file of that name was left there)"));
        }
        e
    })
}

/// The first two ways of `put_in_place_new`, each in one step that never replaces a file: a hard
/// link, or, on a disk without them, a rename that fails when the name is taken.
fn link_or_rename_new(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    std::fs::hard_link(from, to).or_else(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { Err(e) } else { folders::rename_new_retrying(from, to) })
}

fn write_bytes_checked(path: &str, bytes: &[u8], refuse_devices: bool) -> Result<(), String> {
    refuse_device(path, refuse_devices)?;
    write_at(path, std::path::Path::new(path), bytes)
}

/// An error for a path that is a Windows pipe or device.
fn refuse_device(path: &str, refuse_devices: bool) -> Result<(), String> {
    if refuse_devices && windows_device_path(path) {
        return Err(format!("Could not save {path}: it is not an ordinary file (it may be a pipe or a device)."));
    }
    Ok(())
}

/// The write itself, at `target`; `path` is the name a failure is said with.
fn write_at(path: &str, target: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    // (a rename a sync program or antivirus holds up for a moment is tried again, while the file is still as it was)
    let was = folders::size_and_time(target);
    write_temp(target, bytes)
        .and_then(|tmp| {
            folders::rename_over_unchanged(&tmp, target, was).inspect_err(|_| {
                let _ = std::fs::remove_file(&tmp);
            })
        })
        .map_err(|e| format!("Could not save {path}: {e}"))
}

/// Have what was written reach the disk before the file takes the old one's place: without it a power
/// cut just after a save could leave an empty file. A disk that can't be asked to (some shared and
/// virtual ones) saves as before; one that fails says so while the old file is still there.
pub(crate) fn flushed(f: &std::fs::File) -> std::io::Result<()> {
    use std::io::ErrorKind::{InvalidInput, Unsupported};
    match f.sync_all() {
        // (Windows' "incorrect function", "not supported" and "incorrect parameter"; a Mac's "inappropriate ioctl" and "not supported")
        Err(e) if matches!(e.kind(), InvalidInput | Unsupported) || (cfg!(windows) && matches!(e.raw_os_error(), Some(1 | 50 | 87))) || (cfg!(target_os = "macos") && matches!(e.raw_os_error(), Some(25 | 45))) => Ok(()),
        other => other,
    }
}

/// Write a save's temporary file, next to its target; none is left when writing fails.
/// (made with the target's permissions, so a private file stays private)
fn write_temp(target: &std::path::Path, bytes: &[u8]) -> std::io::Result<PathBuf> {
    use std::sync::atomic::{AtomicU32, Ordering};
    static NEXT: AtomicU32 = AtomicU32::new(1);
    let tmp = temp_beside(target, NEXT.fetch_add(1, Ordering::Relaxed));
    match folders::create_replacing(&tmp, target).and_then(|mut f| std::io::Write::write_all(&mut f, bytes).and_then(|()| flushed(&f))) {
        Ok(()) => Ok(tmp),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// The temporary file a save writes first: next to the target, under a hidden name of this app's
/// own (".~saving.<name>.<process>-<n>.saving"), so it never looks like a file of the person's.
/// A long name is cut in it (temp_stem).
fn temp_beside(target: &std::path::Path, n: u32) -> PathBuf {
    let mut name = std::ffi::OsString::from(".~saving.");
    let own = target.file_name().unwrap_or_default();
    let shown = own.to_string_lossy();
    let stem = temp_stem(&shown);
    name.push(if stem.len() < shown.len() { std::ffi::OsStr::new(stem) } else { own });
    name.push(format!(".{}-{n}.saving", std::process::id()));
    target.with_file_name(name)
}

/// The part of a file's name its temporary file's name holds: at most 200 bytes, as that name is
/// longer than the file's own and a disk holds 255 (a file with a name near that couldn't be saved).
pub(crate) fn temp_stem(name: &str) -> &str {
    let mut end = name.len().min(200);
    while !name.is_char_boundary(end) {
        end -= 1;
    }
    &name[..end]
}

/// The person's settings file (key map and preferences): settings.json in the app's
/// settings folder, e.g. %APPDATA%\io.github.nathanohare.chemillustrator on Windows, or in the
/// "Chemweave Data" folder next to a portable copy.
pub(crate) fn settings_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = portable::settings_folder() {
        return Ok(dir.join("settings.json"));
    }
    let dir = app.path().app_config_dir().map_err(|e| format!("No settings folder: {e}"))?;
    Ok(dir.join("settings.json"))
}

/// Whether this is a portable copy: its folder, whether it can be written to, and whether it
/// updates itself in place (Windows) rather than with the installer.
#[tauri::command]
fn portable_info() -> serde_json::Value {
    match portable::get() {
        Some(p) => serde_json::json!({
            "folder": p.folder.to_string_lossy(),
            "writable": p.writable,
            "updatesInPlace": cfg!(windows),
        }),
        None => serde_json::Value::Null,
    }
}

/// The Stable channel's list of installers: a copy of the latest.json of a build that has been
/// tried on a real computer, put on the "stable" release by the Mark Stable workflow
/// (.github/workflows/stable.yml).
const STABLE_FEED: &str = "https://github.com/nathanohare/Chemweave/releases/download/stable/stable.json";

/// The Latest channel's: the newest version that has an installer for this system, put on the
/// "latest-installers" release as soon as that installer is built, however late the other systems'
/// are (.github/workflows/desktop-publish.yml). When it can't be read, the updater asks the
/// endpoint in tauri.conf.json, the newest version complete for every system.
#[cfg(windows)]
const LATEST_FEED: &str = "https://github.com/nathanohare/Chemweave/releases/download/latest-installers/windows.json";
#[cfg(target_os = "macos")]
const LATEST_FEED: &str = "https://github.com/nathanohare/Chemweave/releases/download/latest-installers/macos.json";
#[cfg(all(desktop, not(windows), not(target_os = "macos")))]
const LATEST_FEED: &str = "https://github.com/nathanohare/Chemweave/releases/download/latest-installers/linux.json";
/// The endpoint in tauri.conf.json (tests/release.test.ts checks they are the same).
#[cfg(desktop)]
const COMPLETE_FEED: &str = "https://github.com/nathanohare/Chemweave/releases/latest/download/latest.json";

#[cfg(desktop)]
/// An updater that reads the chosen channel ("stable" or "latest").
fn updater_for(app: &tauri::AppHandle, channel: &str, target: Option<&str>) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let mut b = app.updater_builder();
    let feeds: &[&str] = if channel == "stable" { &[STABLE_FEED] } else { &[LATEST_FEED, COMPLETE_FEED] };
    let urls = feeds.iter().map(|f| tauri::Url::parse(f)).collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    b = b.endpoints(urls).map_err(|e| e.to_string())?;
    if let Some(t) = target {
        b = b.target(t);
    }
    b.build().map_err(|e| e.to_string())
}

/// A newer version found by update_check, in the shape the updater's own JavaScript (Update)
/// takes, so downloading and installing it goes through the updater as before.
#[cfg(desktop)]
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateFound {
    rid: tauri::ResourceId,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

#[cfg(desktop)]
/// Help > Check for Updates, and the check when the app starts: ask the chosen channel for a
/// newer version. Nothing when this is the newest.
#[tauri::command]
async fn update_check(webview: tauri::Webview, channel: String, target: Option<String>) -> Result<Option<UpdateFound>, String> {
    use tauri::Manager;
    if test_copy::on() {
        return Ok(None);
    }
    let Some(update) = updater_for(webview.app_handle(), &channel, target.as_deref())?
        .check()
        .await
        .map_err(|e| e.to_string())?
    else {
        return Ok(None);
    };
    let date = update.raw_json.get("pub_date").and_then(|d| d.as_str()).map(str::to_owned);
    Ok(Some(UpdateFound {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        date,
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    }))
}

#[cfg(desktop)]
/// The new portable app (or the new .rpm or .deb: src/package_update.rs), downloaded and checked by
/// portable_download_update, waiting for portable_install_update to put it in place.
static PORTABLE_DOWNLOADED: std::sync::Mutex<Option<Vec<u8>>> = std::sync::Mutex::new(None);

#[cfg(desktop)]
/// Help > Check for Updates in a portable copy on Windows, first step: download the newer
/// portable app and check its signature, reporting how far the download has got (0 to 1, or -1
/// when the size isn't known). Nothing is changed yet: if this fails, the app carries on as it is.
/// (A copy installed from a Linux package takes the same two steps: src/package_update.rs.)
#[tauri::command]
async fn portable_download_update(app: tauri::AppHandle, channel: Option<String>, on_progress: tauri::ipc::Channel<f64>) -> Result<(), String> {
    test_copy::refuse("updates")?;
    let package = package_update::updates_as_package();
    if !package && (!cfg!(windows) || portable::get().is_none()) {
        return Err("Only portable copies on Windows and copies installed from a Linux package update this way.".into());
    }
    if package {
        package_update::can_install()?;
    }
    let update = updater_for(&app, channel.as_deref().unwrap_or("latest"), if package { None } else { Some(portable::UPDATE_TARGET) })?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("There is no newer version.")?;
    let mut got = 0usize;
    // (the updater checks the signature as it downloads)
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk;
                let _ = on_progress.send(total.map_or(-1.0, |t| (got as f64 / t as f64).min(1.0)));
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    *PORTABLE_DOWNLOADED.lock().map_err(|_| "The download could not be kept.".to_string())? = Some(bytes);
    Ok(())
}

#[cfg(desktop)]
/// The update was given up after it was downloaded (the app could not tidy up for closing): the
/// downloaded app is dropped from memory, so a later attempt starts afresh.
#[tauri::command]
fn portable_forget_download() {
    if let Ok(mut held) = PORTABLE_DOWNLOADED.lock() {
        *held = None;
    }
}

#[cfg(desktop)]
/// Second step, once the app has tidied up for closing: put the downloaded app in place of this
/// one and start it. A Linux package goes to the system's package manager instead, before the app
/// tidies up (src/updates.ts).
#[tauri::command]
async fn portable_install_update(app: tauri::AppHandle) -> Result<(), String> {
    test_copy::refuse("updates")?;
    let package = package_update::updates_as_package();
    if !package && (!cfg!(windows) || portable::get().is_none()) {
        return Err("Only portable copies on Windows and copies installed from a Linux package update this way.".into());
    }
    let bytes = PORTABLE_DOWNLOADED
        .lock()
        .map_err(|_| "The download could not be read.".to_string())?
        .take()
        .ok_or("The new version hasn't been downloaded.")?;
    if package {
        // (the page tidies up and starts the new version once this is done)
        return tauri::async_runtime::spawn_blocking(move || package_update::install(&bytes)).await.map_err(|e| e.to_string())?;
    }
    let exe = std::env::current_exe().map_err(|e| format!("Could not find the running app: {e}"))?;
    // (off the async threads: the renames wait and try again when another program holds a file)
    let swap_exe = exe.clone();
    tauri::async_runtime::spawn_blocking(move || portable::swap_in(&swap_exe, &bytes))
        .await
        .map_err(|e| e.to_string())??;
    // let go of the single-instance lock first: the new copy would otherwise find this one still
    // holding it, hand its start over to it and quit, and this one then exits too. (On the main
    // thread, which made it: the lock's window and mutex belong to that thread.)
    let (done, released) = std::sync::mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        tauri_plugin_single_instance::destroy(&handle);
        let _ = done.send(());
    })
    .map_err(|e| format!("The new version is in place but could not be started ({e}); open it again."))?;
    let _ = released.recv_timeout(Duration::from_secs(5));
    // (if it can't start, this copy goes on without the lock: a second copy opened by hand would not find it)
    std::process::Command::new(&exe)
        .spawn()
        .map_err(|e| format!("The new version is in place but didn't start ({e}); open it again."))?;
    app.exit(0);
    Ok(())
}

/// On an iPad the App Store keeps the app up to date: there is never an update to offer here.
#[cfg(mobile)]
#[tauri::command]
fn update_check() -> Option<()> {
    None
}

#[cfg(mobile)]
#[tauri::command]
fn portable_install_update() -> Result<(), String> {
    Err("Updates come from the App Store.".into())
}

#[cfg(mobile)]
#[tauri::command]
fn portable_download_update() -> Result<(), String> {
    Err("Updates come from the App Store.".into())
}

#[cfg(mobile)]
#[tauri::command]
fn portable_forget_download() {}

#[tauri::command(async)]
fn settings_path(app: tauri::AppHandle) -> Result<String, String> {
    Ok(settings_file(&app)?.to_string_lossy().into_owned())
}

/// The saved settings, or nothing before the first change.
#[tauri::command(async)]
fn settings_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_file(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

/// The last settings file that was read whole, kept as settings.bak beside it, so a damaged
/// settings.json never costs the person their templates, nicknames and keys.
fn settings_backup_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(settings_file(app)?.with_extension("bak"))
}

#[tauri::command(async)]
fn settings_backup_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = settings_backup_file(&app)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}

#[tauri::command(async)]
fn settings_backup_write(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    write_bytes(&settings_backup_file(&app)?.to_string_lossy(), contents.as_bytes())
}

/// A settings.json that can't be read is moved aside (settings.damaged-<seconds>.json), never
/// written over, so it can still be looked at. Returns where it went.
#[tauri::command(async)]
fn settings_set_aside(app: tauri::AppHandle) -> Result<String, String> {
    let path = settings_file(&app)?;
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let aside = path.with_file_name(format!("settings.damaged-{secs}.json"));
    folders::rename_retrying(&path, &aside).map_err(|e| format!("Could not move {} aside: {e}", path.display()))?;
    Ok(aside.to_string_lossy().into_owned())
}

#[tauri::command(async)]
fn settings_write(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let path = settings_file(&app)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    }
    write_bytes(&path.to_string_lossy(), contents.as_bytes())
}

/// A window's outer rectangle (x, y, width, height) moved and, if need be, shrunk to lie inside
/// a screen's work area (the part the taskbar leaves), or None when it is inside already.
/// `slack` pixels may hang over each edge (Windows counts its invisible resize borders in).
fn kept_inside(rect: (i32, i32, u32, u32), area: (i32, i32, u32, u32), slack: i32) -> Option<(i32, i32, u32, u32)> {
    let (x, y, w, h) = rect;
    let (ax, ay, aw, ah) = area;
    let inside = x >= ax - slack && y >= ay - slack && x + w as i32 <= ax + aw as i32 + slack && y + h as i32 <= ay + ah as i32 + slack;
    if inside {
        return None;
    }
    let (w, h) = (w.min(aw), h.min(ah));
    let x = x.clamp(ax, ax + (aw - w) as i32);
    let y = y.clamp(ay, ay + (ah - h) as i32);
    Some((x, y, w, h))
}

/// Keep the window on a screen: the window as first opened (1400 × 900) can be taller than a
/// laptop screen, and one restored from maximised could come back where a screen no longer is
/// (a second monitor unplugged), its menus off the left edge and its status bar under the
/// taskbar (laptop bench). Moved inside the screen's work area, and made smaller if it must be.
#[cfg(desktop)]
fn keep_on_screen(w: &tauri::WebviewWindow) {
    let (Ok(pos), Ok(outer), Ok(inner)) = (w.outer_position(), w.outer_size(), w.inner_size()) else { return };
    // the screen it is on, else the main one
    let Some(m) = w.current_monitor().ok().flatten().or_else(|| w.primary_monitor().ok().flatten()) else { return };
    let a = m.work_area();
    let area = (a.position.x, a.position.y, a.size.width, a.size.height);
    let Some((x, y, width, height)) = kept_inside((pos.x, pos.y, outer.width, outer.height), area, 16) else { return };
    if width != outer.width || height != outer.height {
        // the frame (title bar and borders) around the page, in pixels
        let (fw, fh) = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
        let _ = w.set_size(tauri::PhysicalSize::new(width.saturating_sub(fw), height.saturating_sub(fh)));
    }
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
}

/// Whether a window's size changes are watched for being restored from maximised: only the main
/// window, not the slide show's full screen audience window (which covers its whole screen).
#[cfg(any(desktop, test))]
fn watches_maximised(label: &str) -> bool {
    label == "main"
}

/// Whether the main window was maximised when last resized (a restore is a resize from maximised).
#[cfg(desktop)]
static WAS_MAXIMISED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(test)]
mod tests {
    use super::{found, kept_inside, percent_decode, temp_beside, watches_maximised, windows_device_part, windows_device_path};
    // (their tests make pipes and links, which only Unix has)
    #[cfg(unix)]
    use super::{read_user_file, user_file_size};

    #[test]
    fn file_commands_that_never_end_leave_threads_for_the_others() {
        let rt = super::many_workers().unwrap();
        // (more of them than most computers have processors, each held as by a share that doesn't answer)
        let (hold, held) = (std::sync::Arc::new(std::sync::Barrier::new(41)), std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0)));
        for _ in 0..40 {
            let (hold, held) = (hold.clone(), held.clone());
            rt.spawn(async move {
                held.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                hold.wait();
            });
        }
        let (send, answer) = std::sync::mpsc::channel();
        std::thread::sleep(std::time::Duration::from_millis(500));
        rt.spawn(async move {
            let _ = send.send(());
        });
        let answered = answer.recv_timeout(std::time::Duration::from_secs(10)).is_ok();
        assert_eq!(held.load(std::sync::atomic::Ordering::SeqCst), 40);
        hold.wait();
        assert!(answered);
    }

    /// Windows reports pipes and devices as files: they are known by their paths and names instead.
    #[test]
    fn knows_windows_device_and_pipe_paths() {
        for p in [r"\\.\pipe\x", r"\\.\COM1", r"\\?\GLOBALROOT\Device\NamedPipe\x", r"C:\Users\jdoe\CON", r"C:\Users\jdoe\nul.txt", r"D:\data\com3.cdx", r"D:\data\LPT1 .cdxml", "//./pipe/x", r"C:\x\conin$", "NUL:", r"C:\x\COM1:", "C:CON"] {
            assert!(windows_device_path(p), "{p}");
        }
        for p in [r"C:\Users\jdoe\Scheme 1.cdxml", r"\\?\C:\Users\jdoe\a.cdx", r"\\?\UNC\server\share\a.cdx", r"\\server\share\a.cdx", r"C:\x\console.txt", r"C:\x\COM10.cdx", r"C:\x\aux-data.csv", r"\\?\C:\x\CON", r"\\?\C:\x\nul.txt", "C:CONTENTS.cdx"] {
            assert!(!windows_device_path(p), "{p}");
        }
    }

    /// A folder made or moved to: a device's name anywhere in the path counts, not only the last name (coordinators #1243).
    #[test]
    fn knows_a_device_name_anywhere_in_a_path() {
        for p in [r"C:\Users\jdoe\NUL\a.txt", r"C:\x\aux\b", "proj/CLOCK$/x.md", "proj\\com\u{b9}", r"\\.\pipe\x", r"C:\x\CON"] {
            assert!(windows_device_part(p), "{p}");
        }
        for p in [r"C:\Users\jdoe\_NUL\a.txt", r"\\?\C:\NUL\a.txt", r"C:\x\console\b", "proj/sections/s-1_aux-data", r"\\server\share\a"] {
            assert!(!windows_device_part(p), "{p}");
        }
    }

    /// A dropped or chosen path that is not an ordinary file is refused at once, with a plain
    /// message: a pipe (which would wait for a writer for ever), a link to an endless device, a
    /// folder; and a file over the limit is refused before it is read.
    #[cfg(unix)]
    #[test]
    fn reads_only_ordinary_files_and_not_too_much() {
        let dir = std::env::temp_dir().join(format!("chemweave-read-user-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.cdxml");
        std::fs::write(&file, b"<CDXML/>").unwrap();
        assert_eq!(read_user_file(&file, 100).unwrap(), b"<CDXML/>");
        // a link to a file is read as the file
        let link = dir.join("link.cdxml");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert_eq!(read_user_file(&link, 100).unwrap(), b"<CDXML/>");
        // a pipe: refused, not waited on (the test would hang here before the fix)
        let pipe = dir.join("x.pipe");
        let c = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0);
        let e = read_user_file(&pipe, 100).unwrap_err();
        assert!(e.contains("not an ordinary file"), "{e}");
        // a link to a device that never ends
        let zero = dir.join("zero.cdx");
        std::os::unix::fs::symlink("/dev/zero", &zero).unwrap();
        let e = read_user_file(&zero, 100).unwrap_err();
        assert!(e.contains("not an ordinary file"), "{e}");
        // a folder
        let e = read_user_file(&dir, 100).unwrap_err();
        assert!(e.ends_with("is a folder, not a file."), "{e}");
        // over the limit
        let e = read_user_file(&file, 4).unwrap_err();
        assert!(e.contains("too large"), "{e}");
        // and a dropped file's size is given only for a file that would be read
        assert_eq!(user_file_size(&link, 100), Ok(8));
        assert!(user_file_size(&pipe, 100).unwrap_err().contains("not an ordinary file"));
        assert!(user_file_size(&zero, 100).unwrap_err().contains("not an ordinary file"));
        assert!(user_file_size(&dir, 100).unwrap_err().ends_with("is a folder, not a file."));
        assert!(user_file_size(&file, 4).unwrap_err().contains("too large"));
        assert!(user_file_size(&dir.join("gone.cdx"), 100).unwrap_err().contains("os error 2"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tells_a_file_not_there_from_one_that_cant_be_looked_at() {
        let dir = std::env::temp_dir().join(format!("chemweave-found-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.pdf");
        std::fs::write(&file, b"%PDF").unwrap();
        assert_eq!(found(&file), Ok(true));
        assert_eq!(found(&dir.join("b.pdf")), Ok(false));
        // a path through a file can't be looked at: an error, never "not there"
        #[cfg(unix)]
        assert!(found(&file.join("c.pdf")).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn keeps_a_window_on_its_screen() {
        let area = (0, 0, 1389, 820);
        // inside (or hanging over by the resize borders): left alone
        assert_eq!(kept_inside((100, 50, 1000, 700), area, 16), None);
        assert_eq!(kept_inside((-7, 0, 1403, 827), area, 16), None);
        // off the left edge and under the taskbar (where an unplugged screen was): moved in, made shorter
        assert_eq!(kept_inside((-1700, 100, 1400, 900), area, 16), Some((0, 0, 1389, 820)));
        assert_eq!(kept_inside((-300, 200, 1000, 700), area, 16), Some((0, 120, 1000, 700)));
        // a screen that starts to the right of another
        assert_eq!(kept_inside((100, 100, 800, 600), (1920, 0, 1389, 820), 16), Some((1920, 100, 800, 600)));
    }

    #[test]
    fn only_the_main_window_is_kept_on_screen_when_restored() {
        assert!(watches_maximised("main"));
        // the slide show's audience window is full screen, outside the work area by the taskbar's height
        assert!(!watches_maximised("audience"));
        assert!(!watches_maximised(""));
    }

    #[test]
    fn saves_to_one_file_use_their_own_temporary_files() {
        let target = std::path::Path::new("/data/Scheme 1.cdxml");
        let (a, b) = (temp_beside(target, 1), temp_beside(target, 2));
        assert_ne!(a, b);
        assert_eq!(a.parent(), target.parent());
        assert!(a.to_string_lossy().ends_with(".saving"));
        assert!(a.file_name().unwrap().to_string_lossy().starts_with(".~saving."));
        // two saves at once to one file both land, whole, and leave nothing behind
        let dir = std::env::temp_dir().join(format!("ci-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("a.txt").to_string_lossy().into_owned();
        let threads: Vec<_> = (0..8).map(|i| {
            let path = path.clone();
            std::thread::spawn(move || super::write_bytes(&path, format!("{i}").repeat(100_000).as_bytes()))
        }).collect();
        for t in threads {
            t.join().unwrap().unwrap();
        }
        let text = std::fs::read_to_string(&path).unwrap();
        assert_eq!(text.len(), 100_000);
        assert!(text.chars().all(|c| c == text.chars().next().unwrap()));
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn saves_a_file_with_a_name_as_long_as_the_disk_holds() {
        let dir = std::env::temp_dir().join(format!("ci-save-long-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in [format!("{}.txt", "a".repeat(251)), format!("{}.txt", "β".repeat(125))] {
            let path = dir.join(&name).to_string_lossy().into_owned();
            super::write_bytes(&path, b"x").unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), b"x");
        }
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_create_new_save_never_writes_over_a_file() {
        let dir = std::env::temp_dir().join(format!("ci-save-new-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("aspirin.cdxml").to_string_lossy().into_owned();
        super::write_bytes_new(&path, b"first").unwrap();
        let e = super::write_bytes_new(&path, b"second").unwrap_err();
        assert!(e.starts_with(super::FILE_THERE_ALREADY), "{e}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "first");
        // (the same folder by a second path: a symbolic link to it, as a mapped drive and its network path are)
        #[cfg(unix)]
        {
            let link = std::env::temp_dir().join(format!("ci-save-new-link-{}", std::process::id()));
            let _ = std::fs::remove_file(&link);
            std::os::unix::fs::symlink(&dir, &link).unwrap();
            let e = super::write_bytes_new(&link.join("aspirin.cdxml").to_string_lossy(), b"third").unwrap_err();
            assert!(e.starts_with(super::FILE_THERE_ALREADY), "{e}");
            assert_eq!(std::fs::read_to_string(&path).unwrap(), "first");
            std::fs::remove_file(&link).unwrap();
        }
        // only the file written, no temporary file or name-holder left
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_create_new_save_without_hard_links_is_exclusive_and_cleans_up() {
        use std::io::{Error, ErrorKind};
        let dir = std::env::temp_dir().join(format!("ci-save-new-fallback-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (tmp, target) = (dir.join("a.saving"), dir.join("aspirin.cdxml"));
        let names = || {
            let mut n: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|f| f.unwrap().file_name().into_string().unwrap()).collect();
            n.sort();
            n
        };
        // (a disk without hard links, as exFAT)
        let no_links = |_: &std::path::Path, _: &std::path::Path| Err(Error::from(ErrorKind::Unsupported));
        // the rename over the held name fails (another program has it open): no empty file, no temporary file
        std::fs::write(&tmp, "first").unwrap();
        let held = |_: &std::path::Path, to: &std::path::Path| {
            assert_eq!(std::fs::metadata(to).unwrap().len(), 0);
            Err(Error::from(ErrorKind::PermissionDenied))
        };
        let e = super::put_in_place_new(&tmp, &target, no_links, held).unwrap_err();
        assert_eq!(e.kind(), ErrorKind::PermissionDenied);
        assert!(names().is_empty(), "{:?}", names());
        // the rename works: the file is written
        std::fs::write(&tmp, "first").unwrap();
        super::put_in_place_new(&tmp, &target, no_links, crate::folders::rename_retrying).unwrap();
        assert_eq!(names(), ["aspirin.cdxml"]);
        // a file is there: it stays as it is, and the temporary file goes
        std::fs::write(&tmp, "second").unwrap();
        let e = super::put_in_place_new(&tmp, &target, no_links, crate::folders::rename_retrying).unwrap_err();
        assert_eq!(e.kind(), ErrorKind::AlreadyExists);
        assert_eq!(names(), ["aspirin.cdxml"]);
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "first");
        // a rename that replaces nothing, where the system has one: never over a file that is there
        #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
        {
            std::fs::write(&tmp, "second").unwrap();
            let e = super::put_in_place_new(&tmp, &target, crate::folders::rename_new_retrying, |_, _| panic!("renamed over")).unwrap_err();
            assert_eq!(e.kind(), ErrorKind::AlreadyExists);
            assert_eq!(names(), ["aspirin.cdxml"]);
            assert_eq!(std::fs::read_to_string(&target).unwrap(), "first");
            let free = dir.join("benzene.cdxml");
            std::fs::write(&tmp, "new").unwrap();
            super::put_in_place_new(&tmp, &free, crate::folders::rename_new_retrying, |_, _| panic!("renamed over")).unwrap();
            assert_eq!(names(), ["aspirin.cdxml", "benzene.cdxml"]);
            assert_eq!(std::fs::read_to_string(&free).unwrap(), "new");
            std::fs::remove_file(&free).unwrap();
        }
        // with hard links, nothing is renamed and no empty file is ever made
        let other = dir.join("ethanol.cdxml");
        std::fs::write(&tmp, "third").unwrap();
        super::put_in_place_new(&tmp, &other, |a, b| std::fs::hard_link(a, b), |_, _| panic!("renamed")).unwrap();
        assert_eq!(names(), ["aspirin.cdxml", "ethanol.cdxml"]);
        assert_eq!(std::fs::read_to_string(&other).unwrap(), "third");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn saving_keeps_a_private_file_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("ci-save-mode-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("private.cdxml");
        std::fs::write(&path, "before").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        super::write_bytes(&path.to_string_lossy(), b"after").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "after");
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        // (and a file shared with the group stays so)
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o664)).unwrap();
        super::write_bytes(&path.to_string_lossy(), b"again").unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o664);
        // an SI project file too
        let project = dir.join("NaBH4 SI");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join("project.json"), "{}").unwrap();
        let file = dir.join("NaBH4 SI.chemsi");
        std::fs::write(&file, "old").unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
        super::si_file::pack(&project, &file, &[]).unwrap();
        assert_eq!(std::fs::metadata(&file).unwrap().permissions().mode() & 0o777, 0o600);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_save_keeps_a_linked_file_of_an_si_project_and_an_ordinary_save_is_as_before() {
        let dir = std::env::temp_dir().join(format!("ci-save-project-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let project = dir.join("project");
        std::fs::create_dir_all(project.join("notes")).unwrap();
        std::fs::write(project.join("project.json"), "{}").unwrap();
        std::fs::write(dir.join("elsewhere.txt"), "elsewhere").unwrap();
        let linked = project.join("notes").join("linked.txt");
        std::os::unix::fs::symlink(dir.join("elsewhere.txt"), &linked).unwrap();
        let (path, root) = (linked.to_string_lossy().into_owned(), project.to_string_lossy().into_owned());
        // the project's own file: refused, with the link, and what it leads to, as they were
        for p in [path.clone(), format!("{path}/")] {
            assert!(super::save_file(&p, b"new", false, false, Some(&root)).unwrap_err().contains("is a link to another file"));
        }
        assert!(std::fs::symlink_metadata(&linked).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_to_string(dir.join("elsewhere.txt")).unwrap(), "elsewhere");
        assert_eq!(std::fs::read_dir(project.join("notes")).unwrap().count(), 1);
        super::save_file(&project.join("notes").join("own.txt").to_string_lossy(), b"own", false, false, Some(&root)).unwrap();
        // a save that names no project (a drawing in another program's folder, which may have a
        // project.json of its own) is not refused
        super::save_file(&path, b"new", true, false, None).unwrap();
        assert_eq!(std::fs::read_to_string(&linked).unwrap(), "new");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn saving_to_a_link_changes_the_file_it_leads_to() {
        let dir = std::env::temp_dir().join(format!("ci-save-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        let (file, link) = (dir.join("real").join("a.cdxml"), dir.join("a.cdxml"));
        std::fs::write(&file, "before").unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        super::write_file(&link.to_string_lossy(), b"after", true).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "after");
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_dir(dir.join("real")).unwrap().count(), 1);
        // a link in an SI project is replaced, and what it led to is left alone
        let project = dir.join("NaBH4 SI");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(project.join("project.json"), "{}").unwrap();
        std::os::unix::fs::symlink(&file, project.join("scheme.cdxml")).unwrap();
        super::write_file(&project.join("scheme.cdxml").to_string_lossy(), b"project", true).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "after");
        assert_eq!(std::fs::read_to_string(project.join("scheme.cdxml")).unwrap(), "project");
        assert!(!std::fs::symlink_metadata(project.join("scheme.cdxml")).unwrap().file_type().is_symlink());
        // a project file saved to a link too
        let (packed, by_link) = (dir.join("real").join("x.chemsi"), dir.join("x.chemsi"));
        std::fs::write(&packed, "old").unwrap();
        std::os::unix::fs::symlink(&packed, &by_link).unwrap();
        super::si_file::pack(&project, &by_link, &[]).unwrap();
        assert!(std::fs::read(&packed).unwrap().starts_with(b"PK"));
        assert!(std::fs::symlink_metadata(&by_link).unwrap().file_type().is_symlink());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn files_the_app_names_itself_are_written_in_their_own_place() {
        let dir = std::env::temp_dir().join(format!("ci-save-own-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        let (other, own) = (dir.join("real").join("other.pdf"), dir.join("ref-1.pdf"));
        std::fs::write(&other, "other").unwrap();
        std::os::unix::fs::symlink(&other, &own).unwrap();
        super::write_file(&own.to_string_lossy(), b"own", false).unwrap();
        assert_eq!(std::fs::read_to_string(&own).unwrap(), "own");
        assert!(!std::fs::symlink_metadata(&own).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_to_string(&other).unwrap(), "other");
        // a library in a folder reached through a link stays in that folder, first save and later ones
        std::os::unix::fs::symlink(dir.join("real"), dir.join("shared")).unwrap();
        for text in ["one", "two"] {
            super::write_file(&dir.join("shared").join("Library.json").to_string_lossy(), text.as_bytes(), false).unwrap();
            assert_eq!(std::fs::read_to_string(dir.join("real").join("Library.json")).unwrap(), text);
        }
        assert!(std::fs::symlink_metadata(dir.join("shared")).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_dir(dir.join("real")).unwrap().count(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn decodes_file_names() {
        assert_eq!(percent_decode("C%3A%5CUsers%5Cn%C3%BC%5CTalk%201.pptx").unwrap(), "C:\\Users\\nü\\Talk 1.pptx");
        assert_eq!(percent_decode("plain.pptx").unwrap(), "plain.pptx");
        assert!(percent_decode("bad%zz").is_err());
    }

    #[test]
    fn refuses_writing_to_windows_device_paths() {
        for p in ["CON", r"C:\Users\jdoe\NUL.txt", r"\\.\pipe\x", r"C:\x\CLOCK$", "COM1:"] {
            let e = super::write_bytes_checked(p, b"x", true).unwrap_err();
            assert!(e.contains("not an ordinary file"), "{p}: {e}");
        }
    }
}

/// A panic is written to "diagnostics/panic-<time>.txt" in the kept folder before the app goes
/// on (or stops), and the page reads it on the next start to offer a problem report
/// (src/diagnostics.ts). Nothing is sent anywhere.
fn catch_panics(app: &tauri::AppHandle) {
    let Ok(dir) = keep::root(app).map(|r| r.join("diagnostics")) else { return };
    let earlier = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
        let thread = std::thread::current().name().unwrap_or("unnamed").to_owned();
        let text = format!("Version {}, thread '{thread}' {info}\n", env!("CARGO_PKG_VERSION"));
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(dir.join(format!("panic-{ms}.txt")), text);
        earlier(info);
    }));
}

/// The window was not closed after all (Cancel when asked about unsaved work): on a Mac a quit
/// that was waiting for that answer is called off (src/mac_quit.rs).
#[tauri::command]
fn quit_cancelled() {
    #[cfg(target_os = "macos")]
    mac_quit::cancelled();
}

/// View > Window and Colors > Title Bar in Menu Bar on a Mac: the window keeps the system's own
/// red, yellow and green buttons at the top left, over the menu bar (the page leaves room for them),
/// and its title is hidden there; off, the system's title bar comes back. (Other systems take the
/// title bar away and the page draws its own buttons: src/ui/title-bar.ts.)
#[tauri::command]
fn mac_title_bar(window: tauri::WebviewWindow, own: bool) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use tauri::TitleBarStyle;
        window
            .set_title_bar_style(if own { TitleBarStyle::Overlay } else { TitleBarStyle::Visible })
            .map_err(|e| e.to_string())?;
        // (the window is asked for its NSWindow on the main thread, where it is used: a pointer taken
        // here could be left dangling if the window closed before the main thread got to it)
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                let Ok(ns) = w.ns_window() else { return };
                // NSWindowTitleVisibility: 0 visible, 1 hidden
                let visibility: isize = if own { 1 } else { 0 };
                // SAFETY: the window's own NSWindow, just asked for on the main thread, which is where AppKit is touched.
                unsafe {
                    let ns = ns as *mut objc2::runtime::AnyObject;
                    let _: () = objc2::msg_send![ns, setTitleVisibility: visibility];
                }
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, own);
    Ok(())
}

/// The page's own title bar on Linux under Wayland (after setDecorations(false) from the page).
/// KDE Plasma's KWin still draws its title bar around a GTK 3 window that has only been made
/// undecorated, so the window showed two. An empty title-bar widget turns the window over to
/// GTK's client-side decorations, which KWin leaves alone; taking it away (the system's title bar
/// in View > Window and Colors) brings KWin's back. X11 and other systems need nothing.
#[tauri::command]
fn linux_title_bar(window: tauri::WebviewWindow, own: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || {
                use gtk::prelude::*;
                let gw = match w.gtk_window() {
                    Ok(gw) => gw,
                    Err(e) => return eprintln!("linux_title_bar: no GTK window: {e}"),
                };
                if gw.display().type_().name() != "GdkWaylandDisplay" {
                    return;
                }
                // (only when it changes: GTK hides and shows a realized window to swap its title bar)
                if own != gw.titlebar().is_some() {
                    if own {
                        gw.set_titlebar(Some(&gtk::Box::new(gtk::Orientation::Horizontal, 0)));
                    } else {
                        gw.set_titlebar(None::<&gtk::Widget>);
                    }
                }
                gw.set_decorated(!own);
            })
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (window, own);
    Ok(())
}

/// View > Developer Tools > Inspector: the web inspector, built into the Windows and Linux apps
/// (the "devtools" feature in Cargo.toml). Apple doesn't allow it in App Store apps.
#[tauri::command]
fn open_inspector(window: tauri::WebviewWindow) -> Result<(), String> {
    test_copy::refuse("the screen")?;
    #[cfg(any(debug_assertions, windows, target_os = "linux"))]
    {
        window.open_devtools();
        Ok(())
    }
    #[cfg(not(any(debug_assertions, windows, target_os = "linux")))]
    {
        let _ = window;
        Err("The inspector isn't built into this version of the app.".into())
    }
}

/// The file commands run on Tauri's worker threads, as many as the computer has processors, and one
/// asking a share that has stopped answering keeps its thread until the system gives up, or for ever:
/// a few of those (each open tab's file is looked at every few seconds) and no command is answered any
/// more, saving to another drive too. So there are many more (a thread with nothing to do costs next to nothing).
fn many_workers() -> std::io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_multi_thread().worker_threads(64).enable_all().build()
}

/// Have Tauri use them; before anything else asks it for a thread.
fn more_workers() {
    // (where they can't be made, Tauri makes its own)
    let Ok(rt) = many_workers() else { return };
    tauri::async_runtime::set(rt.handle().clone());
    // (it is there until the app ends)
    std::mem::forget(rt);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if test_copy::misplaced() {
        eprintln!("{} needs a writable \"{}\" folder beside the app.", test_copy::VAR, portable::FOLDER);
        std::process::exit(3);
    }
    more_workers();
    let mut context = tauri::generate_context!();
    if test_copy::on() {
        test_copy::keep_behind(&mut context.config_mut().app.windows);
    }
    let builder = tauri::Builder::default();
    let builder = if test_copy::on() { builder.append_invoke_initialization_script(test_copy::PAGE_SCRIPT) } else { builder };
    // a file opened (double-clicked) while the app is running goes to this window, not a second app
    // (a test copy stays out of this: it runs beside the person's copy and takes none of its files)
    #[cfg(desktop)]
    let builder = if test_copy::on() {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // (started again with no file, from the Start menu say: the window still comes forward)
            file_types::show_window(app);
            // (looked for beside the window: one on a drive that doesn't answer would hold it up)
            let app = app.clone();
            std::thread::spawn(move || file_types::open_files(&app, file_types::files_in(args, Some(std::path::Path::new(&cwd)))));
        }))
    };
    // Help > Check for Updates: fetches the newest release from GitHub, checks its signature
    // against the public key in tauri.conf.json, installs it and restarts the app (on an iPad
    // the App Store does this)
    #[cfg(desktop)]
    let builder = if test_copy::on() {
        builder
    } else {
        builder.plugin(tauri_plugin_updater::Builder::new().build()).plugin(tauri_plugin_process::init())
    };
    let builder = if test_copy::on() {
        builder
    } else {
        builder.plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init())
    };
    #[cfg(target_os = "macos")]
    let builder = builder.on_web_content_process_terminate(|w| {
        // (a slide show's audience window is only loaded again: the main one is well)
        if w.label() != "main" {
            let _ = w.reload();
            return;
        }
        stopped::note("page ended");
        stopped::page_ended(tauri::Manager::app_handle(w));
    });
    builder
        .manage(file_types::Waiting::default())
        .setup(|app| {
            catch_panics(app.handle());
            // (the iPad's page doesn't read these: the system ends apps there whenever it likes)
            #[cfg(desktop)]
            stopped::watch(app.handle());
            // quitting asks about unsaved work, as closing the window does
            #[cfg(target_os = "macos")]
            mac_quit::install(app.handle());
            portable::tidy();
            std::thread::spawn(ole::tidy_objects);
            // the files the app was opened with (double-clicked, or "Open with")
            // (a name given relative to the folder it was started in is made whole, as for a second start)
            #[cfg(desktop)]
            file_types::open_first(app.handle());
            file_types::refresh();
            // Word and PowerPoint reach the app here to edit drawings embedded in their documents
            if !test_copy::on() {
                ole::start(app.handle());
            }
            #[cfg(desktop)]
            if let Some(w) = tauri::Manager::get_webview_window(app, "main") {
                keep_on_screen(&w);
            }
            // A self-test that never reports (the page failed to load) still ends.
            if let Some(path) = selftest_path() {
                let handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(90));
                    let _ = std::fs::write(path, "{\"error\": \"timed out: the page never reported\"}");
                    handle.exit(2);
                });
            }
            Ok(())
        })
        .on_window_event(|_window, _event| {
            // restored from maximised: kept on a screen
            #[cfg(desktop)]
            if let tauri::WindowEvent::Resized(_) = _event {
                use std::sync::atomic::Ordering;
                if !watches_maximised(_window.label()) {
                    return;
                }
                let Some(w) = tauri::Manager::get_webview_window(_window, _window.label()) else { return };
                let max = w.is_maximized().unwrap_or(false);
                let was = WAS_MAXIMISED.swap(max, Ordering::Relaxed);
                if was && !max && !w.is_minimized().unwrap_or(false) {
                    keep_on_screen(&w);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            selftest_requested,
            open_inspector,
            quit_cancelled,
            mac_title_bar,
            linux_title_bar,
            selftest_report,
            read_text_file,
            write_text_file,
            read_binary_file,
            si_read_file,
            dropped_file_size,
            write_binary_file,
            path_exists,
            path_found,
            network::path_on_network,
            folders::file_real_path,
            file_held,
            settings_path,
            settings_read,
            settings_write,
            settings_backup_read,
            settings_backup_write,
            settings_set_aside,
            portable_info,
            package_update::updates_as_package,
            update_check,
            portable_download_update,
            portable_forget_download,
            portable_install_update,
            live::live_set,
            live::live_reply,
            keep::keep_folder,
            keep::keep_put,
            keep::keep_get,
            keep::keep_list,
            keep::keep_remove,
            keep::file_stamp,
            keep::who_am_i,
            keep::write_lock_file,
            keep::remove_lock_file,
            clipboard::clipboard_write,
            clipboard::clipboard_read,
            clipboard::clipboard_formats,
            open_dialog::open_shared_dialog,
            folders::list_folder,
            folders::make_folder,
            folders::si_move,
            folders::si_copy_kept_hidden,
            folders::si_remove_lock,
            folders::si_list_dir,
            si_file::si_unpack,
            si_file::si_new_working,
            si_file::si_pack,
            si_file::si_pack_cancel,
            si_file::si_discard_working,
            si_file::si_list_working,
            si_share::si_share_stamp,
            si_share::si_share_list,
            si_share::si_share_project,
            si_share::si_share_replace,
            si_share::si_share_put_away,
            si_share::si_share_read,
            si_share::si_share_write,
            si_share::si_share_remove,
            si_share::si_backup_list,
            folders::si_remove_trash,
            file_types::launch_files,
            file_types::file_types_get,
            file_types::file_types_set,
            file_types::file_types_defaults,
            ole::ole_pending,
            ole::ole_save,
            ole::ole_close,
            ole::ole_registered,
            ole::ole_register,
            ole::ole_refresh,
            ole::ole_object_folder,
            ole::ole_object_folder_remove,
            ole::ole_object_folder_keep,
            ole::chemdraw_prog_id,
            web::web_get,
            zotero::zotero_post,
            zotero::zotero_activate,
            ai::ai_key_set,
            ai::ai_key_has,
            ai::ai_request,
            recognise::pack_ready,
            recognise::pack_download,
            recognise::pack_cancel,
            recognise::pack_read,
            recognise_native::recognise_native_ready,
            recognise_native::recognise_decode,
            recognise_native::recognise_native_runtime,
            recognise_native::recognise_native_release,
            print::printers,
            print::print_page,
            xtb::xtb_version,
            xtb::xtb_run,
            xtb::xtb_stop
        ])
        .build(context)
        .expect("error while running Chemweave")
        .run(|_app, _event| {
            if matches!(_event, tauri::RunEvent::Exit) {
                live::stop(_app);
                xtb::close();
            }
            // macOS hands over files opened from Finder as an event, not on the command line
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let files = urls.into_iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
                file_types::open_files(_app, files);
            }
        });
}
