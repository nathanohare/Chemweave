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
/// (letters, digits, '.', '_' and '-'), so a key can never point outside it. On Windows none may be
/// a device's name (CON, nul.json) either: a copy written there would go to the device and be lost.
fn ok_part(p: &str) -> bool {
    ok_part_on(p, cfg!(windows))
}
fn ok_part_on(p: &str, windows: bool) -> bool {
    !(windows && crate::windows_device_path(p)) && !p.is_empty() && p != "." && p != ".." && p.len() <= 120 && p.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
}

/// A `temp_beside` file (`.~saving.<part>.<pid>-<n>.saving`) left beside a `Kept/` file if a save
/// was cut short, so cleanup (`keep_remove`, e.g. `restart.ts`) can delete it alongside older
/// `<part>.<pid>-<n>.saving` leftovers.
fn ok_temp_part(p: &str) -> bool {
    let Some(rest) = p.strip_prefix(".~saving.") else { return false };
    let Some(stem) = rest.strip_suffix(".saving") else { return false };
    let Some((base, tail)) = stem.rsplit_once('.') else { return false };
    let Some((pid, n)) = tail.split_once('-') else { return false };
    ok_part(base) && !pid.is_empty() && !n.is_empty() && pid.bytes().all(|b| b.is_ascii_digit()) && n.bytes().all(|b| b.is_ascii_digit())
}

fn key_path_in(root: &Path, key: &str, allow_temp: bool) -> Result<PathBuf, String> {
    let parts: Vec<&str> = key.split('/').collect();
    let valid = |i: usize, p: &&str| ok_part(p) || (allow_temp && i + 1 == parts.len() && ok_temp_part(p));
    if parts.is_empty() || parts.len() > 4 || !parts.iter().enumerate().all(|(i, p)| valid(i, p)) || !matches!(parts[0], "recovery" | "versions" | "restart" | "kb" | "diagnostics" | "library" | "si-recovery") {
        return Err(format!("not a place for kept copies: {key}"));
    }
    let mut path = root.to_path_buf();
    for p in parts {
        path.push(p);
    }
    Ok(path)
}

fn key_path(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    key_path_in(&root(app)?, key, false)
}

#[tauri::command(async)]
pub fn keep_folder(app: tauri::AppHandle) -> Result<String, String> {
    Ok(root(&app)?.to_string_lossy().into_owned())
}

// (The commands below that read or write files run off the main thread, `async`: a slow disk, or a
// network share that has gone away, would otherwise freeze the window until the system gives up. The
// page keeps those for one kept copy in the order it asked for them: src/keep/store.ts, inOrder.)

/// Keep bytes under a key (sent raw, with the key in a "key" header), making folders as needed.
#[tauri::command(async)]
pub fn keep_put(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let bytes = crate::payload::bytes(request.body(), "expected the copy's bytes")?;
    let key = request.headers().get("key").and_then(|v| v.to_str().ok()).ok_or("no key given")?;
    let path = key_path(&app, key)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    }
    crate::write_bytes(&path.to_string_lossy(), &bytes)
}

#[tauri::command(async)]
pub fn keep_get(app: tauri::AppHandle, key: String) -> Result<tauri::ipc::Response, String> {
    let path = key_path(&app, &key)?;
    std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| read_error(&key, &e))
}

/// Why a kept copy couldn't be read: one that isn't there starts with "not kept: " (the app's store
/// reads that as nothing kept, and any other failure as a copy there that couldn't be read).
fn read_error(key: &str, e: &std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound { format!("not kept: {key}") } else { format!("Could not read {key}: {e}") }
}

/// What a folder of kept copies holds (nothing when it isn't there). Any other failure to read it
/// (no permission, a network folder gone) is an error, never an empty list: the app deletes kept
/// copies only when a folder lists none, so a folder it couldn't read must not look empty.
#[tauri::command(async)]
pub fn keep_list(app: tauri::AppHandle, key: String) -> Result<Vec<serde_json::Value>, String> {
    // (one of the first things a page does)
    #[cfg(desktop)]
    crate::stopped::page_back();
    let path = key_path(&app, &key)?;
    list_kept(&path).map_err(|e| format!("Could not list {key}: {e}"))
}

/// The entries of `path` (nothing when it isn't there); an entry gone while it is listed is left out.
fn list_kept(path: &std::path::Path) -> std::io::Result<Vec<serde_json::Value>> {
    let entries = match std::fs::read_dir(path) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e),
    };
    let mut out = Vec::new();
    for e in entries {
        let e = e?;
        let meta = match e.metadata() {
            Ok(meta) => meta,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => continue,
            Err(err) => return Err(err),
        };
        out.push(serde_json::json!({
            "name": e.file_name().to_string_lossy(),
            "size": meta.len(),
            "modified": modified_ms(&meta),
            "folder": meta.is_dir(),
        }));
    }
    Ok(out)
}

/// Delete a kept copy, or a folder of them.
#[tauri::command(async)]
pub fn keep_remove(app: tauri::AppHandle, key: String) -> Result<(), String> {
    let path = key_path_in(&root(&app)?, &key, true)?;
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

/// When a file was last changed and its size, to notice changes made elsewhere (null when it isn't there; an
/// error when it can't be told).
#[tauri::command(async)]
pub fn file_stamp(path: String) -> Result<Option<serde_json::Value>, String> {
    match std::fs::metadata(&path) {
        Ok(meta) => Ok(Some(serde_json::json!({ "modified": modified_ms(&meta), "size": meta.len() }))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not look at {path}: {e}")),
    }
}

/// The person's user name and the computer's name, for lock files and OneDrive's conflict copies.
#[tauri::command(async)]
pub fn who_am_i() -> serde_json::Value {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
    let user = env("USERNAME").or_else(|| env("USER")).unwrap_or_default();
    let host = env("COMPUTERNAME")
        .or_else(|| env("HOSTNAME"))
        .or_else(|| std::fs::read_to_string("/etc/hostname").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .or_else(|| {
            std::process::Command::new(crate::on_path::find("hostname")?)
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
#[tauri::command(async)]
pub fn write_lock_file(path: String, contents: String) -> Result<(), String> {
    crate::test_copy::may_change(&path)?;
    let p = PathBuf::from(&path);
    if !is_lock_file(&p) {
        return Err(format!("not a lock file: {path}"));
    }
    new_lock_file(&p, &contents)
}

/// A lock file this old with nothing readable in it is debris (an interrupted write, a sync
/// tool's leftover), not a lock being written this moment.
const DEBRIS_AFTER: std::time::Duration = std::time::Duration::from_secs(10);

/// Whether lock file text names a holder, exactly as the app reads one (src/keep/shared.ts
/// parseLock): a trailing ";" and the white space after it go, there must be at least four
/// comma-separated fields, and a user name (the second field when it is not empty, even if it
/// is only spaces, else the first) or a computer name (the third) must be left once trimmed.
/// Both sides share the cases in their tests (tests/native-fixes-xtb-lock.test.ts).
fn names_a_holder(text: &str) -> bool {
    let is_space = |c: char| c.is_whitespace() || c == '\u{feff}';
    let t = text.trim_end_matches(is_space);
    let t = t.strip_suffix(';').unwrap_or(t);
    let f: Vec<&str> = t.split(',').collect();
    if f.len() < 4 {
        return false;
    }
    let user = if f[1].is_empty() { f[0] } else { f[1] };
    !(user.trim_matches(is_space).is_empty() && f[2].trim_matches(is_space).is_empty())
}

fn new_lock_file(p: &Path, contents: &str) -> Result<(), String> {
    new_lock_file_after(p, contents, DEBRIS_AFTER)
}

/// Whether a file was last changed long enough ago (`after`) to be left over rather than being
/// written this moment. A change time that is ahead of this computer's clock (a share's clock
/// running fast) counts as old only when it is further ahead than `after`: a little ahead is
/// most likely a write in progress.
fn older_than(p: &Path, after: std::time::Duration) -> bool {
    match std::fs::metadata(p).and_then(|m| m.modified()) {
        Ok(t) => match t.elapsed() {
            Ok(age) => age >= after,
            Err(ahead) => ahead.duration() > after,
        },
        Err(_) => true,
    }
}

/// A lock file, as far as one can be long: another file of that name isn't read whole.
fn read_lock(p: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut out = Vec::new();
    std::fs::File::open(p)?.take(16 << 10).read_to_end(&mut out)?;
    Ok(out)
}

fn read_text(p: &Path) -> String {
    read_lock(p).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()
}

/// Whether a lock file read as `read` names no one, so it may be debris. A file that can't be
/// read (no permission, another program holding it open on Windows) may well be someone's lock:
/// it counts as naming its holder, so it is never removed. Only a file that is gone names no one.
fn names_no_one(read: std::io::Result<Vec<u8>>) -> bool {
    match read {
        Ok(b) => !names_a_holder(&String::from_utf8_lossy(&b)),
        Err(e) => e.kind() == std::io::ErrorKind::NotFound,
    }
}

/// `debris_after`: how old a lock file that names no one must be to be replaced.
///
/// Replacing debris must not delete a lock someone else has just made: two openers that both
/// saw the same debris would each remove "the" file, and the second would remove the first's
/// new lock. So only one opener at a time may replace debris: it makes a small guard file
/// (".~sweep.<name>") first, which fails for everyone else (they answer "held:"), looks at the
/// lock file again inside the guard, and removes it only when it still is debris. Nobody
/// else deletes a lock file, so what is found under the guard cannot change except by a new
/// opener making the file, which then stays.
fn new_lock_file_after(p: &Path, contents: &str, debris_after: std::time::Duration) -> Result<(), String> {
    use std::io::Write;
    let create_at = |path: &Path| {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            opts.attributes(0x2); // FILE_ATTRIBUTE_HIDDEN
        }
        opts.open(path)
    };
    // (Windows answers PermissionDenied while a file that was just deleted is still being
    // closed by another program; a moment later the name is free)
    let create_patiently = || {
        let mut tries = 0;
        loop {
            match create_at(p) {
                Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied && tries < 5 => {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(30));
                }
                other => return other,
            }
        }
    };
    let write = |mut f: std::fs::File| {
        f.write_all(contents.as_bytes()).map_err(|e| {
            // (an empty file left behind would look like someone's lock to the next opener)
            drop(f);
            let _ = std::fs::remove_file(p);
            format!("Could not write {}: {e}", p.display())
        })
    };
    let held = || Err(format!("held:{}", read_text(p)));
    let made = |r: std::io::Result<std::fs::File>| match r {
        Ok(f) => write(f),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => held(),
        Err(e) => Err(format!("Could not write {}: {e}", p.display())),
    };
    match create_patiently() {
        Ok(f) => write(f),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            // a lock file that names no one and has sat there a while is debris
            let debris = || names_no_one(read_lock(p)) && older_than(p, debris_after);
            if !debris() {
                return held();
            }
            let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let guard = p.with_file_name(format!(".~sweep.{}", name.trim_start_matches(".~lock.")));
            match create_at(&guard) {
                Ok(g) => {
                    drop(g);
                    // (looked at again now that nobody else can be replacing it)
                    let answer = if debris() && std::fs::remove_file(p).is_ok() { made(create_patiently()) } else { held() };
                    let _ = std::fs::remove_file(&guard);
                    answer
                }
                Err(e) => {
                    // a guard that has itself been left behind (the app was closed in the middle)
                    // is cleared, for the next opener
                    if e.kind() == std::io::ErrorKind::AlreadyExists && older_than(&guard, debris_after.max(std::time::Duration::from_secs(30))) {
                        let _ = std::fs::remove_file(&guard);
                    }
                    held()
                }
            }
        }
        Err(e) => Err(format!("Could not write {}: {e}", p.display())),
    }
}

/// Take a lock file away when the file is closed. With `session`, only a lock that this app's
/// session wrote is taken: a lock file swapped in meanwhile (a sync tool bringing a colleague's
/// lock) stays, as does one that can't be read.
#[tauri::command(async)]
pub fn remove_lock_file(path: String, session: Option<String>) -> Result<(), String> {
    crate::test_copy::may_change(&path)?;
    let p = PathBuf::from(&path);
    if !is_lock_file(&p) {
        return Err(format!("not a lock file: {path}"));
    }
    remove_own_lock(&p, session.as_deref())
}

/// The session a lock file of this app names (the text after "chem-illustrator:" in its fifth
/// field, as src/keep/shared.ts parseLock reads it), or None for anyone else's lock.
fn lock_session(text: &str) -> Option<&str> {
    let is_space = |c: char| c.is_whitespace() || c == '\u{feff}';
    let t = text.trim_end_matches(is_space);
    let t = t.strip_suffix(';').unwrap_or(t);
    let mut f = t.splitn(5, ',');
    for _ in 0..4 {
        f.next()?;
    }
    f.next()?.trim_matches(is_space).strip_prefix("chem-illustrator:")
}

/// Whether a folder can be looked through and has nothing in it.
fn is_empty(folder: &Path) -> bool {
    std::fs::read_dir(folder).is_ok_and(|mut d| d.next().is_none())
}

fn remove_own_lock(p: &Path, session: Option<&str>) -> Result<(), String> {
    if let Some(s) = session {
        match std::fs::read_to_string(p) {
            Ok(text) if lock_session(&text) == Some(s) => {}
            Ok(_) => return Ok(()),
            // (gone, when its folder can be seen: a share that is away also answers "not found" on Windows)
            // (on macOS and Linux a share that is away can leave the folder it was mounted on, with nothing in
            // it: whether the lock is gone isn't known then either)
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && p.parent().is_some_and(|d| d.is_dir() && !(cfg!(unix) && is_empty(d))) => return Ok(()),
            Err(e) => return Err(format!("Could not read {}: {e}", p.display())),
        }
    }
    match std::fs::remove_file(p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {}: {e}", p.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::{is_lock_file, key_path_in, list_kept, lock_session, ok_part_on, read_error, names_a_holder, names_no_one, new_lock_file, new_lock_file_after, remove_own_lock};
    use std::path::Path;

    #[test]
    fn a_lock_file_far_too_large_is_read_in_part() {
        let p = std::env::temp_dir().join(format!("large lock {:x}", std::process::id()));
        std::fs::write(&p, vec![b'x'; 1 << 20]).unwrap();
        assert_eq!(super::read_lock(&p).unwrap().len(), 16 << 10);
        std::fs::remove_file(&p).unwrap();
    }

    #[test]
    fn a_copy_not_there_is_told_from_one_that_could_not_be_read() {
        use std::io::{Error, ErrorKind};
        // (src/keep/store.ts reads the first as nothing kept, the second as a failure)
        assert_eq!(read_error("versions/a/index.json", &Error::from(ErrorKind::NotFound)), "not kept: versions/a/index.json");
        assert!(read_error("versions/a/index.json", &Error::from(ErrorKind::PermissionDenied)).starts_with("Could not read versions/a/index.json: "));
    }

    #[test]
    fn a_kept_copy_never_goes_to_a_windows_device() {
        for p in ["CON", "nul", "aux.json", "com1.cdxml"] {
            assert!(!ok_part_on(p, true), "{p}");
            assert!(ok_part_on(p, false), "{p}");
        }
        assert!(ok_part_on("console.json", true) && !ok_part_on("..", true) && !ok_part_on("a:b", true));
    }

    #[test]
    fn a_kept_folder_that_cannot_be_read_is_an_error_not_empty() {
        let dir = std::env::temp_dir().join(format!("ci-keep-list-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        // not there: nothing in it
        assert!(list_kept(&dir).unwrap().is_empty());
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("a.cdxml"), b"x").unwrap();
        let mut names: Vec<String> = list_kept(&dir).unwrap().iter().map(|v| v["name"].as_str().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["a.cdxml", "sub"]);
        // a file where the folder should be can't be listed: an error, not an empty folder
        // (Unix says so; Windows reports such a path as not found)
        #[cfg(unix)]
        assert!(list_kept(&dir.join("a.cdxml")).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_lock_is_removed_only_by_the_session_that_wrote_it() {
        let dir = std::env::temp_dir().join(format!("ci-lock-own-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("Scheme 3.cdxml"), b"x").unwrap();
        let lock = dir.join(".~lock.Scheme 3.cdxml#");
        assert_eq!(lock_session("Researcher,Researcher,Example Lab,30.11.2026 10:00,chem-illustrator:s1;\n"), Some("s1"));
        assert_eq!(lock_session("Researcher,Researcher,Example Lab,30.11.2026 10:00,file:///x;"), None);
        assert_eq!(lock_session("a,b;"), None);
        // a colleague's lock swapped in by a sync tool stays, as does a LibreOffice one
        let theirs = "Other,Other,Other Lab,30.11.2026 10:00,chem-illustrator:s2;";
        std::fs::write(&lock, theirs).unwrap();
        remove_own_lock(&lock, Some("s1")).unwrap();
        assert_eq!(std::fs::read_to_string(&lock).unwrap(), theirs);
        std::fs::write(&lock, "Other,Other,Other Lab,30.11.2026 10:00,file:///x;").unwrap();
        remove_own_lock(&lock, Some("s1")).unwrap();
        assert!(lock.exists());
        // this session's own goes
        std::fs::write(&lock, "Researcher,Researcher,Example Lab,30.11.2026 10:00,chem-illustrator:s1;").unwrap();
        remove_own_lock(&lock, Some("s1")).unwrap();
        assert!(!lock.exists());
        // gone already: nothing to do; no session given: removed as before
        remove_own_lock(&lock, Some("s1")).unwrap();
        std::fs::write(&lock, theirs).unwrap();
        remove_own_lock(&lock, None).unwrap();
        assert!(!lock.exists());
        // nothing in the folder, as where a share that is away was mounted: not known to be gone
        #[cfg(unix)]
        {
            std::fs::remove_file(dir.join("Scheme 3.cdxml")).unwrap();
            assert!(remove_own_lock(&lock, Some("s1")).is_err());
        }
        std::fs::remove_dir_all(&dir).unwrap();
        // the folder can't be seen (its share is away): not known to be gone
        assert!(remove_own_lock(&lock, Some("s1")).is_err());
    }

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
    fn a_lock_file_that_cannot_be_read_is_held_not_debris() {
        use std::io::{Error, ErrorKind};
        // (a read error such as no permission says nothing of who holds it: never removed)
        assert!(!names_no_one(Err(Error::from(ErrorKind::PermissionDenied))));
        assert!(!names_no_one(Err(Error::other("sharing violation"))));
        // (a file gone since names no one; empty or holder-less text is debris as before)
        assert!(names_no_one(Err(Error::from(ErrorKind::NotFound))));
        assert!(names_no_one(Ok(Vec::new())));
        assert!(!names_no_one(Ok(b"Researcher,Researcher,Example Lab,30.11.2026 10:00,x;".to_vec())));
    }

    // The same cases are in tests/native-fixes-xtb-lock.test.ts, against parseLock.
    #[test]
    fn the_holder_is_read_as_the_app_reads_it() {
        assert!(names_a_holder("Researcher,Researcher,Example Lab,30.11.2026 10:00,x;"));
        assert!(names_a_holder("Researcher,,,30.11.2026 10:00;"));
        assert!(names_a_holder(",,Example Lab,30.11.2026 10:00;"));
        assert!(names_a_holder("Researcher,,,30.11.2026 10:00;  \n"));
        assert!(!names_a_holder(""));
        assert!(!names_a_holder(",,,;"));
        assert!(!names_a_holder("a,b,c"));
        // a second field of only spaces is the user name (so: none), as in the app, even
        // though the first field has one
        assert!(!names_a_holder("Researcher, ,,30.11.2026 10:00;"));
        assert!(!names_a_holder(" ,\t, ,30.11.2026 10:00;"));
        assert!(names_a_holder(" , ,Example Lab,30.11.2026 10:00;"));
    }

    fn set_age(p: &Path, secs_ago: i64) {
        let now = std::time::SystemTime::now();
        let t = if secs_ago >= 0 {
            now - std::time::Duration::from_secs(secs_ago as u64)
        } else {
            now + std::time::Duration::from_secs((-secs_ago) as u64)
        };
        std::fs::File::options().write(true).open(p).unwrap().set_modified(t).unwrap();
    }

    #[test]
    fn many_openers_of_the_same_debris_make_one_lock() {
        let dir = std::env::temp_dir().join(format!("ci-lock-race-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let lock = dir.join(".~lock.Scheme 3.cdxml#");
        let hour = std::time::Duration::from_secs(3600);
        for round in 0..300 {
            std::fs::write(&lock, "").unwrap();
            set_age(&lock, 7200);
            let gate = std::sync::Arc::new(std::sync::Barrier::new(4));
            let handles: Vec<_> = (0..4)
                .map(|i| {
                    let (gate, lock) = (gate.clone(), lock.clone());
                    std::thread::spawn(move || {
                        let mine = format!("User{i},User{i},Example Lab,30.11.2026 10:00,x{i};");
                        gate.wait();
                        (i, new_lock_file_after(&lock, &mine, hour))
                    })
                })
                .collect();
            let results: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
            let won: Vec<_> = results.iter().filter(|(_, r)| r.is_ok()).collect();
            assert_eq!(won.len(), 1, "round {round}: {results:?}");
            let text = std::fs::read_to_string(&lock).unwrap();
            assert!(text.starts_with(&format!("User{},", won[0].0)), "round {round}: {text}");
            for (_, r) in &results {
                if let Err(e) = r {
                    assert!(e.starts_with("held:"), "round {round}: {e}");
                }
            }
            std::fs::remove_file(&lock).unwrap();
        }
        // nothing is left aside
        let left: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert!(left.is_empty(), "{left:?}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_change_time_ahead_of_the_clock() {
        let dir = std::env::temp_dir().join(format!("ci-lock-ahead-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let lock = dir.join(".~lock.Scheme 5.cdxml#");
        let mine = "Researcher,Researcher,Example Lab,30.11.2026 10:00,x;";
        let minute = std::time::Duration::from_secs(60);
        // a little ahead is taken for a write in progress
        std::fs::write(&lock, "").unwrap();
        set_age(&lock, -5);
        assert_eq!(new_lock_file_after(&lock, mine, minute).unwrap_err(), "held:");
        // far ahead (a share's clock running fast) is no reason to keep empty debris forever
        set_age(&lock, -7200);
        new_lock_file_after(&lock, mine, minute).unwrap();
        assert_eq!(std::fs::read_to_string(&lock).unwrap(), mine);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_lock_files_count() {
        assert!(is_lock_file(Path::new("/a/.~lock.Scheme 1.cdxml#")));
        assert!(!is_lock_file(Path::new("/a/Scheme 1.cdxml")));
        assert!(!is_lock_file(Path::new("/a/.~lock.#")));
        assert!(!is_lock_file(Path::new("/a/.~lock.x")));
    }

    #[test]
    fn keep_remove_allows_temp_saving_leftovers() {
        let r = Path::new("/kept");
        // old-format and new-format temp_beside files in restart/ are both removable by tidy/clear
        assert_eq!(key_path_in(r, "restart/list.json.12-3.saving", true).unwrap(), r.join("restart/list.json.12-3.saving"));
        assert_eq!(key_path_in(r, "restart/.~saving.list.json.12-3.saving", true).unwrap(), r.join("restart/.~saving.list.json.12-3.saving"));
        // read/write paths still refuse tilde names, and malformed tilde names are refused everywhere
        assert!(key_path_in(r, "restart/.~saving.list.json.12-3.saving", false).is_err());
        assert!(key_path_in(r, "restart/.~bad", true).is_err());
        assert!(key_path_in(r, "restart/.~saving.list.json.12-3.saving/sub", true).is_err());
        assert!(key_path_in(r, "restart/FOO~1.TXT", true).is_err());
    }
}
