// Safety copies and shared folders: the recovery copies of unsaved work and the earlier
// versions of saved files (kept in the app's own data folder, under names the page chooses
// but can't use to reach anywhere else), when a file was last changed, and the small lock
// files that tell other people (and Word, LibreOffice or another copy of this app) that a
// file is open.

use std::path::{Path, PathBuf};

/// The folder recovery copies and versions go in: "Kept" in the app's local data folder
/// (on Windows %LOCALAPPDATA%\io.github.nathanohare.chemillustrator\Kept), or in the
/// "Chemweave Data" folder of a portable copy.
pub(crate) fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = crate::portable::settings_folder() {
        return Ok(dir.join("Kept"));
    }
    let dir = app.path().app_local_data_dir().map_err(|e| format!("No data folder: {e}"))?;
    Ok(dir.join("Kept"))
}

/// A place inside the kept folder: "recovery/…", "versions/…", "restart/…" (the tabs kept over
/// an update's restart, src/keep/restart.ts), "kb/…" (the Knowledge Base's imported tables),
/// "diagnostics/…" (the error
/// log, src/diagnostics.ts) or "library/…" (your compound and reference library, its PDFs and
/// the index of structures found in folders, src/library), one to four plain names
/// (letters, digits, '.', '_' and '-'), so a key can never point outside it.
fn key_path(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    let parts: Vec<&str> = key.split('/').collect();
    let ok_part = |p: &&str| {
        !p.is_empty() && *p != "." && *p != ".." && p.len() <= 120 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
    };
    if parts.is_empty() || parts.len() > 4 || !parts.iter().all(ok_part) || !matches!(parts[0], "recovery" | "versions" | "restart" | "kb" | "diagnostics" | "library" | "si-recovery") {
        return Err(format!("not a place for kept copies: {key}"));
    }
    let mut path = root(app)?;
    for p in parts {
        path.push(p);
    }
    Ok(path)
}

#[tauri::command]
pub fn keep_folder(app: tauri::AppHandle) -> Result<String, String> {
    Ok(root(&app)?.to_string_lossy().into_owned())
}

/// Keep bytes under a key (sent raw, with the key in a "key" header), making folders as needed.
#[tauri::command]
pub fn keep_put(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the copy's bytes".into());
    };
    let key = request.headers().get("key").and_then(|v| v.to_str().ok()).ok_or("no key given")?;
    let path = key_path(&app, key)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    }
    crate::write_bytes(&path.to_string_lossy(), bytes)
}

#[tauri::command]
pub fn keep_get(app: tauri::AppHandle, key: String) -> Result<tauri::ipc::Response, String> {
    let path = key_path(&app, &key)?;
    std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| format!("Could not read {key}: {e}"))
}

/// What a folder of kept copies holds (nothing when it isn't there).
#[tauri::command]
pub fn keep_list(app: tauri::AppHandle, key: String) -> Result<Vec<serde_json::Value>, String> {
    let path = key_path(&app, &key)?;
    let Ok(entries) = std::fs::read_dir(&path) else { return Ok(vec![]) };
    Ok(entries
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            Some(serde_json::json!({
                "name": e.file_name().to_string_lossy(),
                "size": meta.len(),
                "modified": modified_ms(&meta),
                "folder": meta.is_dir(),
            }))
        })
        .collect())
}

/// Delete a kept copy, or a folder of them.
#[tauri::command]
pub fn keep_remove(app: tauri::AppHandle, key: String) -> Result<(), String> {
    let path = key_path(&app, &key)?;
    let r = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
    match r {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {key}: {e}")),
    }
}

fn modified_ms(meta: &std::fs::Metadata) -> f64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0.0, |d| d.as_millis() as f64)
}

/// When a file was last changed and its size, to notice changes made elsewhere (null when it isn't there).
#[tauri::command]
pub fn file_stamp(path: String) -> Option<serde_json::Value> {
    let meta = std::fs::metadata(&path).ok()?;
    Some(serde_json::json!({ "modified": modified_ms(&meta), "size": meta.len() }))
}

/// The person's user name and the computer's name, for lock files and OneDrive's conflict copies.
#[tauri::command]
pub fn who_am_i() -> serde_json::Value {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
    let user = env("USERNAME").or_else(|| env("USER")).unwrap_or_default();
    let host = env("COMPUTERNAME")
        .or_else(|| env("HOSTNAME"))
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .or_else(|| {
            std::process::Command::new("hostname")
                .output()
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_default();
    serde_json::json!({ "user": user, "host": host })
}

/// Lock files are named ".~lock.<file name>#", as LibreOffice names them, so it sees ours and we see its.
fn is_lock_file(path: &Path) -> bool {
    path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(".~lock.") && n.ends_with('#') && n.len() > 8)
}

/// Put a lock file beside an open file (hidden on Windows, as Office hides its own). The file is
/// made new: when there already is one (someone else took the file a moment before), nothing is
/// written over it and the answer begins "held:" followed by what that lock file says.
#[tauri::command]
pub fn write_lock_file(path: String, contents: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !is_lock_file(&p) {
        return Err(format!("not a lock file: {path}"));
    }
    new_lock_file(&p, &contents)
}

/// A lock file this old with nothing readable in it is debris (an interrupted write, a sync
/// tool's leftover), not a lock being written this moment.
const DEBRIS_AFTER: std::time::Duration = std::time::Duration::from_secs(10);

/// Whether lock file text names a holder, as the app reads one (src/keep/shared.ts parseLock):
/// at least four comma-separated fields, with a user name or computer name among them.
fn names_a_holder(text: &str) -> bool {
    let t = text.trim_end();
    let t = t.strip_suffix(';').unwrap_or(t);
    let f: Vec<&str> = t.split(',').collect();
    if f.len() < 4 {
        return false;
    }
    let user = if f[1].trim().is_empty() { f[0].trim() } else { f[1].trim() };
    !(user.is_empty() && f[2].trim().is_empty())
}

fn new_lock_file(p: &Path, contents: &str) -> Result<(), String> {
    new_lock_file_after(p, contents, DEBRIS_AFTER)
}

/// `debris_after`: how old a lock file that names no one must be to be replaced.
fn new_lock_file_after(p: &Path, contents: &str, debris_after: std::time::Duration) -> Result<(), String> {
    use std::io::Write;
    let create = || {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            opts.attributes(0x2); // FILE_ATTRIBUTE_HIDDEN
        }
        opts.open(p)
    };
    let write = |mut f: std::fs::File| {
        f.write_all(contents.as_bytes()).map_err(|e| {
            // (an empty file left behind would look like someone's lock to the next opener)
            drop(f);
            let _ = std::fs::remove_file(p);
            format!("Could not write {}: {e}", p.display())
        })
    };
    match create() {
        Ok(f) => write(f),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            let there = std::fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
            // a lock file that names no one and has sat there a while is debris: it goes, and the
            // file is made new once more (when someone else takes it in between, theirs stays)
            let old = std::fs::metadata(p)
                .and_then(|m| m.modified())
                .map_or(true, |t| t.elapsed().map_or(false, |age| age >= debris_after));
            if !names_a_holder(&there) && old && std::fs::remove_file(p).is_ok() {
                return match create() {
                    Ok(f) => write(f),
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                        let now = std::fs::read(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
                        Err(format!("held:{now}"))
                    }
                    Err(e) => Err(format!("Could not write {}: {e}", p.display())),
                };
            }
            Err(format!("held:{there}"))
        }
        Err(e) => Err(format!("Could not write {}: {e}", p.display())),
    }
}

/// Take a lock file away when the file is closed.
#[tauri::command]
pub fn remove_lock_file(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !is_lock_file(&p) {
        return Err(format!("not a lock file: {path}"));
    }
    match std::fs::remove_file(&p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {path}: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::{is_lock_file, names_a_holder, new_lock_file, new_lock_file_after};
    use std::path::Path;

    #[test]
    fn a_second_opener_does_not_take_the_lock() {
        let dir = std::env::temp_dir().join(format!("ci-lock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let lock = dir.join(".~lock.Scheme 1.cdxml#");
        new_lock_file(&lock, "Researcher,Researcher,Example Lab,30.11.2026 10:00,x;").unwrap();
        // the loser is told who holds it, and the holder's file is as it was
        let e = new_lock_file(&lock, "Other,Other,Other Lab,30.11.2026 10:00,y;").unwrap_err();
        assert_eq!(e, "held:Researcher,Researcher,Example Lab,30.11.2026 10:00,x;");
        assert_eq!(std::fs::read_to_string(&lock).unwrap(), "Researcher,Researcher,Example Lab,30.11.2026 10:00,x;");
        // once the holder lets go, it can be taken
        std::fs::remove_file(&lock).unwrap();
        new_lock_file(&lock, "Other,Other,Other Lab,30.11.2026 10:00,y;").unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_empty_or_unreadable_lock_file_is_replaced_but_a_real_one_never() {
        let dir = std::env::temp_dir().join(format!("ci-lock-debris-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let lock = dir.join(".~lock.Scheme 2.cdxml#");
        let mine = "Researcher,Researcher,Example Lab,30.11.2026 10:00,x;";
        let none = std::time::Duration::ZERO;
        for debris in ["", "  \n", "garbage", "a,b;"] {
            std::fs::write(&lock, debris).unwrap();
            // just made: it may be someone's write in progress, so it stays and is reported
            let e = new_lock_file_after(&lock, mine, std::time::Duration::from_secs(3600)).unwrap_err();
            assert_eq!(e, format!("held:{debris}"));
            // left a while: replaced
            new_lock_file_after(&lock, mine, none).unwrap();
            assert_eq!(std::fs::read_to_string(&lock).unwrap(), mine);
            std::fs::remove_file(&lock).unwrap();
        }
        // a lock that names its holder is never replaced, however old
        std::fs::write(&lock, mine).unwrap();
        let e = new_lock_file_after(&lock, "Other,Other,Other Lab,30.11.2026 10:00,y;", none).unwrap_err();
        assert_eq!(e, format!("held:{mine}"));
        assert_eq!(std::fs::read_to_string(&lock).unwrap(), mine);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_holder_is_read_as_the_app_reads_it() {
        assert!(names_a_holder("Researcher,Researcher,Example Lab,30.11.2026 10:00,x;"));
        assert!(names_a_holder("Researcher,,,30.11.2026 10:00;"));
        assert!(!names_a_holder(""));
        assert!(!names_a_holder(",,,;"));
        assert!(!names_a_holder("a,b,c"));
    }

    #[test]
    fn only_lock_files_count() {
        assert!(is_lock_file(Path::new("/a/.~lock.Scheme 1.cdxml#")));
        assert!(!is_lock_file(Path::new("/a/Scheme 1.cdxml")));
        assert!(!is_lock_file(Path::new("/a/.~lock.#")));
        assert!(!is_lock_file(Path::new("/a/.~lock.x")));
    }
}
