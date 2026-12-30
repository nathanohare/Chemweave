// Folders the person picks: File > Find Structure in Files lists the drawings, documents,
// presentations and workbooks in one (and the folders inside it), and the library can be kept
// in one (OneDrive, a lab drive), which needs its Attachments folder made. Nothing here reads
// or changes a file; listing only says which files are there, how big, and when they changed.

use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// The most files one listing gives (a whole drive picked by mistake stops here).
const MAX_FILES: usize = 20_000;
/// The most entries (files and folders, wanted or not) one listing looks at, so a huge tree with
/// few drawings in it (a backup drive, a node_modules) stops too, and says the list is partial.
const MAX_SEEN: usize = 500_000;
/// How deep into folders inside folders a listing goes.
const MAX_DEPTH: usize = 12;

/// Office's owner files (~$…), LibreOffice's and our lock files (.~lock.…#), and hidden files.
fn skipped(name: &str) -> bool {
    name.starts_with("~$") || name.starts_with('.')
}

fn wanted(path: &Path, extensions: &[String]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| extensions.iter().any(|x| x.eq_ignore_ascii_case(e)))
        .unwrap_or(false)
}

/// One listing in progress: what it looks for, what it has found, and whether it is whole.
struct Walk<'a> {
    extensions: &'a [String],
    sub: bool,
    max_files: usize,
    max_seen: usize,
    max_depth: usize,
    seen: usize,
    out: Vec<serde_json::Value>,
    /// Why something was left out, each cause once (empty: the list is whole): "files" and "entries" (too
    /// many), "depth" (folders below the depth limit), "unreadable", "device" (a Windows device's name), "link"
    /// (a link, to a wanted file or, with `sub`, to a folder: not followed).
    left_out: Vec<&'static str>,
    skip_devices: bool,
}

impl<'a> Walk<'a> {
    fn new(extensions: &'a [String], sub: bool) -> Self {
        Walk { extensions, sub, max_files: MAX_FILES, max_seen: MAX_SEEN, max_depth: MAX_DEPTH, seen: 0, out: Vec::new(), left_out: Vec::new(), skip_devices: cfg!(windows) }
    }

    fn leave_out(&mut self, why: &'static str) {
        if !self.left_out.contains(&why) {
            self.left_out.push(why);
        }
    }

    #[cfg(test)]
    fn complete(&self) -> bool {
        self.left_out.is_empty()
    }

    /// List one folder, then (with `sub`) those inside it. False means stop everything (a limit was reached).
    fn run(&mut self, dir: &Path, depth: usize) -> bool {
        let Ok(entries) = std::fs::read_dir(dir) else {
            // a folder that can't be read is left out, so the list is not the whole story
            self.leave_out("unreadable");
            return true;
        };
        let mut dirs: Vec<PathBuf> = Vec::new();
        let mut files: Vec<(PathBuf, std::fs::Metadata)> = Vec::new();
        for e in entries {
            let Ok(e) = e else {
                self.leave_out("unreadable");
                continue;
            };
            self.seen += 1;
            if self.seen > self.max_seen {
                self.leave_out("entries");
                return false;
            }
            let name = e.file_name().to_string_lossy().into_owned();
            if skipped(&name) {
                continue;
            }
            // (Windows opens the device, not the file or folder: left out, and the list is not the whole story)
            if self.skip_devices && crate::windows_device_path(&name) {
                if wanted(&e.path(), self.extensions) || (self.sub && e.file_type().is_ok_and(|t| t.is_dir())) {
                    self.leave_out("device");
                }
                continue;
            }
            // (a link to a folder is not followed, so a folder that holds itself can't loop)
            let Ok(kind) = e.file_type() else {
                self.leave_out("unreadable");
                continue;
            };
            if kind.is_symlink() && (wanted(&e.path(), self.extensions) || (self.sub && links_to_folder(&e.path(), kind))) {
                self.leave_out("link");
            } else if kind.is_dir() {
                dirs.push(e.path());
            } else if kind.is_file() && wanted(&e.path(), self.extensions) {
                match e.metadata() {
                    Ok(meta) => files.push((e.path(), meta)),
                    Err(_) => self.leave_out("unreadable"),
                }
            }
        }
        files.sort_by(|a, b| a.0.cmp(&b.0));
        for (p, meta) in files {
            if self.out.len() >= self.max_files {
                self.leave_out("files");
                return false;
            }
            let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as f64).unwrap_or(0.0);
            self.out.push(serde_json::json!({ "path": p.to_string_lossy(), "size": meta.len(), "modified": modified }));
        }
        if self.sub && !dirs.is_empty() {
            if depth >= self.max_depth {
                // folders below the limit are not looked into: the list is not the whole story
                self.leave_out("depth");
                return true;
            }
            dirs.sort();
            for d in dirs {
                if !self.run(&d, depth + 1) {
                    return false;
                }
            }
        }
        true
    }
}

/// The files in a folder (and, with `sub`, the folders inside it) whose extension is one of
/// `extensions`, with their sizes and when they were last changed; `complete` is false when
/// something was left out, and `leftOut` says why (Walk's left_out).
#[tauri::command(async)]
pub fn list_folder(path: String, extensions: Vec<String>, sub: bool) -> Result<serde_json::Value, String> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err(format!("{path} is not a folder (or can't be reached)."));
    }
    let mut walk = Walk::new(&extensions, sub);
    walk.run(&dir, 0);
    Ok(serde_json::json!({ "files": walk.out, "complete": walk.left_out.is_empty(), "leftOut": walk.left_out }))
}

/// An absolute Windows path written so that Windows takes each name as it is ("\\?\C:\x\aux"):
/// asked about as "C:\x\aux", Windows may answer for the device. None for a path that can't be
/// written so (a relative one, or one with "." or ".." in it).
#[cfg_attr(not(windows), allow(dead_code))]
fn as_verbatim(path: &str) -> Option<String> {
    let p = path.replace('/', "\\");
    if p.starts_with("\\\\?\\") {
        return Some(p);
    }
    let (prefix, rest) = match p.strip_prefix("\\\\") {
        Some(share) => ("\\\\?\\UNC\\", share),
        None if p.len() >= 3 && p.as_bytes()[0].is_ascii_alphabetic() && p.as_bytes()[1..3] == *b":\\" => ("\\\\?\\", p.as_str()),
        None => return None,
    };
    let names: Vec<&str> = rest.split('\\').filter(|n| !n.is_empty()).collect();
    if names.iter().any(|n| matches!(*n, "." | "..")) {
        return None;
    }
    // (a drive by itself keeps its "\")
    Some(format!("{prefix}{}{}", names.join("\\"), if names.len() == 1 { "\\" } else { "" }))
}

/// Whether a folder is there, one with a device's name in its path too.
fn folder_there(path: &Path) -> bool {
    #[cfg(windows)]
    {
        let whole = path.to_string_lossy();
        if crate::windows_device_part(&whole) {
            return as_verbatim(&whole).is_some_and(|p| Path::new(&p).is_dir());
        }
    }
    path.is_dir()
}

/// Whether making the folder `path` would make one with a Windows device's name. Only the folders
/// not there yet are looked at: one that is there can have such a name (made through a verbatim
/// path, by WSL or on a share), and what is in it is reached as in any other.
fn makes_device_folder(path: &Path) -> bool {
    let whole = path.to_string_lossy().replace('/', "\\");
    if whole.starts_with("\\\\.\\") || whole.starts_with("\\\\?\\") {
        // (the device namespace, or a verbatim path, each name of which is used as it is written)
        return crate::windows_device_path(&whole);
    }
    let there = path.ancestors().find(|a| folder_there(a));
    let new = there.and_then(|a| path.strip_prefix(a).ok()).unwrap_or(path);
    crate::windows_device_part(&new.to_string_lossy())
}

/// Make a folder (and those it sits in) if it isn't there.
#[tauri::command(async)]
pub fn make_folder(path: String) -> Result<(), String> {
    crate::test_copy::may_change(&path)?;
    if cfg!(windows) && makes_device_folder(Path::new(&path)) {
        return Err(format!("Could not make the folder {path}: a name in it is one Windows keeps for a device (such as CON, NUL or AUX)."));
    }
    not_through_project_link(Path::new(&path))?;
    // (one that is there is not asked for again: by a device's name, Windows would answer for the device)
    if folder_there(Path::new(&path)) {
        return Ok(());
    }
    std::fs::create_dir_all(&path).map_err(|e| format!("Could not make the folder {path}: {e}"))
}

/// Whether `path`, below an SI project's folder `root`, goes through a link anywhere below the root,
/// its last part included (a Windows junction counts: the standard library reads one as a link). A
/// ".." below the root counts too. A path not under the root is not looked at. (coordinators #808)
pub(crate) fn through_link(root: &Path, path: &Path) -> bool {
    let Ok(rest) = path.strip_prefix(root) else { return false };
    let mut at = root.to_path_buf();
    for c in rest.components() {
        match c {
            std::path::Component::Normal(n) => at.push(n),
            std::path::Component::ParentDir => return true,
            _ => continue,
        }
        if std::fs::symlink_metadata(&at).is_ok_and(|m| m.file_type().is_symlink()) {
            return true;
        }
    }
    false
}

/// An error when `path` goes through an SI project's trash or build folder and, once links (and
/// junctions) are followed, leaves the project: what the app writes there (a trash entry, a built
/// document) would land outside it. A link anywhere on the way counts (the trash folder itself, or
/// an entry in it), as for si_move. Other paths are fine. (coordinators #808, from #585)
pub(crate) fn not_through_project_link(path: &Path) -> Result<(), String> {
    // (read with "." taken out, and ".." stepping back, as the system will, except after a trash or
    // build folder: the system follows a linked one before it steps back, so trash/../x through a
    // link lands beside the link's target, not in the project. The app's own paths never hold one.)
    // (only a project's: a trash or build folder beside a project.json)
    let projects = |p: &Path| p.ancestors().any(|d| d.file_name().and_then(|n| n.to_str()).map(|n| n.trim_end_matches(['.', ' '])).is_some_and(|n| n.eq_ignore_ascii_case("trash") || n.eq_ignore_ascii_case("build")) && d.parent().is_some_and(|r| r.join("project.json").is_file()));
    let mut norm = PathBuf::new();
    for c in path.components() {
        match c {
            std::path::Component::CurDir => {}
            std::path::Component::ParentDir => {
                if projects(&norm) {
                    return Err(format!("The path {} steps back (\"..\") out of a trash or build folder, which the app doesn't write through.", path.display()));
                }
                norm.pop();
            }
            c => norm.push(c),
        }
    }
    for dir in norm.ancestors().skip(1) {
        // (Windows reads "trash." and "trash " as trash)
        let Some(name) = dir.file_name().and_then(|n| n.to_str()).map(|n| n.trim_end_matches(['.', ' '])) else { continue };
        if !name.eq_ignore_ascii_case("trash") && !name.eq_ignore_ascii_case("build") {
            continue;
        }
        let Some(root) = dir.parent() else { continue };
        if !root.join("project.json").is_file() {
            continue;
        }
        if !really_inside(root, &norm) {
            return Err(format!("The project's {name} folder ({}) leads through a link to a place outside the project, so nothing is written there.", dir.display()));
        }
        return Ok(());
    }
    Ok(())
}

/// An error when `path` is a file of the open SI project `root` (the project's folder, which the page
/// names when it writes a project's own file) and is itself a link: a save puts its temporary file
/// in the link's place, so the link would be lost and the file it leads to left as it was, and Undo
/// could not put the link back. Such a file is read as absent (si_read_file), so it is not written
/// over either. A save that names no project (a drawing, a document), a folder that holds no
/// project.json (where a snapshot goes), and a file in a linked folder, are not looked at.
pub(crate) fn not_over_project_link(root: Option<&Path>, path: &Path) -> Result<(), String> {
    let Some(root) = root else { return Ok(()) };
    // (the file itself, by its plain path)
    let file: PathBuf = path.components().collect();
    let below = file.strip_prefix(root).is_ok_and(|rest| rest.components().next().is_some());
    if below && root.join("project.json").symlink_metadata().is_ok() && std::fs::symlink_metadata(&file).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(format!("{} is a link to another file, inside an SI project's folder, so the app doesn't write over it.", file.display()));
    }
    Ok(())
}

/// Whether the folder `dir` is an SI project's: it has a project.json, and that isn't another
/// program's file of the same name (which would switch links off in every folder below it, the home
/// folder say). Another program's is an object with none of the keys an SI project's has, in a folder
/// with nothing else of a project's, read past a byte order mark and comments, which other programs
/// write and an SI project's never has. One that still can't be read counts as an SI project's (the
/// safer way: a damaged project's links are then replaced, never followed out of it).
fn is_si_project(dir: &Path) -> bool {
    let file = dir.join("project.json");
    if !file.is_file() {
        return false;
    }
    if dir.join("sections").is_dir() || dir.join("references.json").is_file() {
        return true;
    }
    // (an SI project's is small: its settings and the list of its sections)
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > 20_000_000) {
        return true;
    }
    let Ok(bytes) = std::fs::read(&file) else { return true };
    match serde_json::from_slice::<serde_json::Value>(&without_comments(&bytes)) {
        Ok(serde_json::Value::Object(o)) => o.is_empty() || ["section_tree", "format_version", "saved_by_version"].iter().any(|k| o.contains_key(*k)),
        Ok(_) => false,
        Err(_) => true,
    }
}

/// JSON text without a byte order mark at its start and without // and /* */ comments (each a space
/// instead). A comment never closed is left in, so the text stays unreadable.
fn without_comments(text: &[u8]) -> Vec<u8> {
    let b = text.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(text);
    let mut out = Vec::with_capacity(b.len());
    let (mut i, mut quoted) = (0, false);
    while i < b.len() {
        let rest = &b[i..];
        if quoted && b[i] == b'\\' {
            let n = rest.len().min(2);
            out.extend_from_slice(&rest[..n]);
            i += n;
            continue;
        }
        if b[i] == b'"' {
            quoted = !quoted;
        }
        let comment = if quoted {
            None
        } else if rest.starts_with(b"//") {
            Some(rest.iter().position(|c| *c == b'\n').unwrap_or(rest.len()))
        } else if rest.starts_with(b"/*") {
            let Some(n) = rest[2..].windows(2).position(|w| w == b"*/") else {
                // (nothing after it can close another one either: not looked for again at each)
                out.extend_from_slice(rest);
                break;
            };
            Some(n + 4)
        } else {
            None
        };
        match comment {
            Some(n) => {
                out.push(b' ');
                i += n;
            }
            None => {
                out.push(b[i]);
                i += 1;
            }
        }
    }
    out
}

/// Where the link at `path` leads, read link by link: for one whose file isn't there, and for a
/// drive on which the whole path can't be asked for (some memory and network drives).
pub(crate) fn read_links(path: &Path) -> std::io::Result<PathBuf> {
    let mut at = path.to_path_buf();
    for _ in 0..40 {
        if !std::fs::symlink_metadata(&at).is_ok_and(|m| m.file_type().is_symlink()) {
            return Ok(at);
        }
        let to = std::fs::read_link(&at)?;
        at = at.parent().unwrap_or(Path::new("")).join(to);
    }
    Err(std::io::Error::other("it leads round in circles"))
}

/// Whether a link leads to a folder. Windows marks a link to a folder as one, so what it leads to (a share on
/// another computer, perhaps) isn't asked; elsewhere only what it leads to can tell.
#[cfg(windows)]
fn links_to_folder(_link: &Path, kind: std::fs::FileType) -> bool {
    use std::os::windows::fs::FileTypeExt;
    kind.is_symlink_dir()
}
#[cfg(not(windows))]
fn links_to_folder(link: &Path, _kind: std::fs::FileType) -> bool {
    link.is_dir()
}

/// Where a file the person chose, or has open, really is, its links and those of its folders followed, so that
/// two names of one file are known as one. None when it isn't there or can't be told.
#[tauri::command(async)]
pub fn file_real_path(path: String) -> Option<String> {
    real_path(Path::new(&path)).ok().map(|p| p.to_string_lossy().into_owned())
}

/// Where a save of `path` writes. A save puts a new file in the old one's place, so for a symbolic
/// link it goes to the file the link leads to: put in the link's place, the link would become a file
/// of its own and the one it led to would keep the old drawing. Others:
/// - one inside an SI project's folder is replaced by the file, never followed: what a link there
///   leads to is not the project's own (`through_link`), and may lie outside it;
/// - one to a file that isn't there is an error: the folder of a share that is away is often still
///   there, empty, and a file made in it would be on this computer, not on the share. The link stays
///   as it is, and so does the unsaved work;
/// - one to a file with another extension is an error: a drawing in an unpacked archive may be a link
///   to a file that has nothing to do with it, such as a start-up script;
/// - one to anything but an ordinary file, or to a file the app keeps from the page (the AI keys),
///   is an error.
pub(crate) fn save_target(path: &Path) -> Result<PathBuf, String> {
    if !std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        return Ok(path.to_path_buf());
    }
    // (looked for from where the link really is too: its folder may itself be reached through a link)
    let in_project = |p: &Path| p.ancestors().skip(1).any(is_si_project);
    let folder = path.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    // (a drive that can't say where a folder really is: the folder as it was given)
    let really = std::fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
    if in_project(path) || in_project(&really.join("link")) {
        return Ok(path.to_path_buf());
    }
    let refused = |why: String| Err(format!("Could not save {}: {why}", path.display()));
    let to = match std::fs::canonicalize(path) {
        Ok(to) => to,
        Err(_) => match read_links(path) {
            Ok(to) => to,
            Err(e) => return refused(format!("it is a link that can't be followed ({e}).")),
        },
    };
    let text = to.to_string_lossy();
    if cfg!(windows) && crate::windows_device_path(&text) {
        return refused(format!("it is a link to {}, which is not an ordinary file.", to.display()));
    }
    let mut there = true;
    match std::fs::metadata(&to) {
        Ok(m) if m.is_file() => {}
        Ok(_) => return refused(format!("it is a link to {}, which is not an ordinary file.", to.display())),
        Err(_) => there = false,
    }
    if crate::ai::is_key_file_name(&text) {
        return Err("That file holds the AI keys and is kept by the app itself.".into());
    }
    let same_kind = match (path.extension(), to.extension()) {
        (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
        _ => false,
    };
    if !same_kind {
        return refused(format!("it is a link to {}, a different kind of file. Use Save As to save somewhere else.", to.display()));
    }
    if !there {
        return refused(format!("it is a link to {}, which isn't there or can't be reached now. If it is on a drive or share, connect it and save again, or use Save As to save somewhere else.", to.display()));
    }
    not_through_project_link(&to)?;
    Ok(to)
}

/// Another program (OneDrive, an antivirus, an indexer) may hold a file for a moment; on Windows
/// that makes a rename fail (access denied, or a sharing or lock violation). Such a failure is
/// tried again for about a second, as Chem SI Assistant does; any other failure is given at once.
pub(crate) fn rename_retrying(from: &Path, to: &Path) -> std::io::Result<()> {
    rename_retrying_unless(from, to, || false).unwrap_or(Ok(()))
}

/// `rename_retrying`, asking `stopped` before each try: None, with nothing renamed, once it says
/// so. A save stopped (Don't Save) while another program holds the file is then not put in place
/// by any try made after the stop; a try already under way when the stop comes (one rename, not the
/// wait between tries) can still finish.
pub(crate) fn rename_retrying_unless(from: &Path, to: &Path, stopped: impl Fn() -> bool) -> Option<std::io::Result<()>> {
    retrying_unless(|| std::fs::rename(from, to), stopped)
}

/// (`rename` is given, so the tests can make it fail.)
fn retrying_unless(rename: impl Fn() -> std::io::Result<()>, stopped: impl Fn() -> bool) -> Option<std::io::Result<()>> {
    const ATTEMPTS: u32 = 10;
    let mut attempt = 1;
    loop {
        if stopped() {
            return None;
        }
        match rename() {
            Ok(()) => return Some(Ok(())),
            Err(e) if attempt < ATTEMPTS && held_for_a_moment(&e) => {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err(e) => return Some(Err(e)),
        }
    }
}

/// A file's size and time, to tell whether it changed; None when it isn't there or can't be read.
pub(crate) fn size_and_time(p: &Path) -> Option<(u64, std::time::SystemTime)> {
    let m = std::fs::metadata(p).ok()?;
    Some((m.len(), m.modified().ok()?))
}

/// `rename_retrying`, for a save over `to`, whose size and time were `was` as the save began. A file
/// another program holds is often one it is writing: each try after the first is made only while the
/// file is as it was, so what that program just wrote is not replaced unasked.
pub(crate) fn rename_over_unchanged(from: &Path, to: &Path, was: Option<(u64, std::time::SystemTime)>) -> std::io::Result<()> {
    over_unchanged(to, was, || std::fs::rename(from, to))
}

fn over_unchanged(to: &Path, was: Option<(u64, std::time::SystemTime)>, rename: impl Fn() -> std::io::Result<()>) -> std::io::Result<()> {
    let first = std::cell::Cell::new(true);
    retrying_unless(rename, || !first.replace(false) && matches!((was, size_and_time(to)), (Some(a), Some(b)) if a != b))
        .unwrap_or_else(|| Err(std::io::Error::other("another program changed the file while it was being saved, so it was left as it is. Save again to choose what to do")))
}

/// Where a file or folder really is, links followed. Some virtual and encrypted drives can't say:
/// there, the path as it is given (made whole, its "." and ".." taken out), but only when nothing on
/// the way is a link, or can't be looked at.
pub(crate) fn real_path(p: &Path) -> std::io::Result<PathBuf> {
    std::fs::canonicalize(p).or_else(|e| plain_path(p).ok_or(e))
}

/// `real_path`'s second way, for something that is there.
fn plain_path(p: &Path) -> Option<PathBuf> {
    let whole = std::path::absolute(p).ok()?;
    if whole.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return None;
    }
    // (the top of a disk or share isn't a link, and may not be looked at by itself)
    let clear = whole.ancestors().filter(|a| a.parent().is_some()).all(|a| std::fs::symlink_metadata(a).is_ok_and(|m| !m.file_type().is_symlink()));
    clear.then_some(whole)
}

/// Give `from` the name `to` only when nothing has that name (AlreadyExists otherwise), in one step
/// of the system's own, so a file that comes to be there meanwhile is never replaced; tried again as
/// `rename_retrying` tries. Not every disk or share can: any other error means it was not done.
pub(crate) fn rename_new_retrying(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut tries = 1;
    loop {
        match rename_new(from, to) {
            Err(e) if tries < 10 && held_for_a_moment(&e) => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            done => return done,
        }
    }
}

#[cfg(windows)]
fn rename_new(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| -> Vec<u16> { p.as_os_str().encode_wide().chain(Some(0)).collect() };
    let (from, to) = (wide(from), wide(to));
    // (no flags: MOVEFILE_REPLACE_EXISTING left out, so a file of that name makes it fail)
    // SAFETY: both are paths ending in a zero, alive for the call
    let done = unsafe { windows_sys::Win32::Storage::FileSystem::MoveFileExW(from.as_ptr(), to.as_ptr(), 0) };
    if done == 0 { Err(std::io::Error::last_os_error()) } else { Ok(()) }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
fn rename_new(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let (from, to) = (std::ffi::CString::new(from.as_os_str().as_bytes())?, std::ffi::CString::new(to.as_os_str().as_bytes())?);
    // (rename(2) with RENAME_NOREPLACE, 1; on a Mac renamex_np with RENAME_EXCL, 4)
    // SAFETY: both are paths ending in a zero, alive for the call
    #[cfg(target_os = "linux")]
    let done = unsafe { libc::syscall(libc::SYS_renameat2, libc::AT_FDCWD, from.as_ptr(), libc::AT_FDCWD, to.as_ptr(), 1 as libc::c_uint) } == 0;
    #[cfg(target_os = "macos")]
    let done = {
        unsafe extern "C" {
            fn renamex_np(from: *const libc::c_char, to: *const libc::c_char, flags: libc::c_uint) -> libc::c_int;
        }
        unsafe { renamex_np(from.as_ptr(), to.as_ptr(), 4) == 0 }
    };
    if done { Ok(()) } else { Err(std::io::Error::last_os_error()) }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn rename_new(_from: &Path, _to: &Path) -> std::io::Result<()> {
    Err(std::io::ErrorKind::Unsupported.into())
}

/// Remove a file, tried again as `rename_retrying` tries while another program holds it for a moment.
pub(crate) fn remove_retrying(path: &Path) -> std::io::Result<()> {
    let mut tries = 1;
    loop {
        match std::fs::remove_file(path) {
            Err(e) if tries < 10 && held_for_a_moment(&e) => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            done => return done,
        }
    }
}

/// Make (or empty) the temporary file `tmp` that will replace `target`, with the target's
/// permissions where the system has them (Unix): a file only its owner could read stays so after
/// a save, and is never readable by others even while it is written. A new target gets the usual ones.
pub(crate) fn create_replacing(tmp: &Path, target: &Path) -> std::io::Result<std::fs::File> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mode = std::fs::metadata(target).ok().map(|m| m.permissions().mode() & 0o7777);
        let f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(mode.map(|m| m & 0o777).unwrap_or(0o666)).open(tmp)?;
        // (exactly the target's, whatever the umask, and a leftover file of that name too)
        if let Some(m) = mode {
            f.set_permissions(std::fs::Permissions::from_mode(m))?;
        }
        Ok(f)
    }
    #[cfg(not(unix))]
    {
        let _ = target;
        std::fs::File::create(tmp)
    }
}

fn held_for_a_moment(e: &std::io::Error) -> bool {
    // Windows: 5 access denied, 32 sharing violation, 33 lock violation
    e.kind() == std::io::ErrorKind::PermissionDenied || (cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33)))
}

/// Whether a path has no "." or ".." in it (so it is where it says it is).
fn plain(p: &Path) -> bool {
    !p.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::CurDir))
}

/// Whether `from` and `to` are both inside one SI project's folder (a folder with a project.json):
/// `root` when the page names it, else any folder above `from`.
fn in_one_project(from: &Path, to: &Path, root: Option<&Path>) -> bool {
    project_of_move(from, to, root).is_some()
}

/// The project folder `in_one_project` finds both paths in, if any.
fn project_of_move<'a>(from: &'a Path, to: &Path, root: Option<&'a Path>) -> Option<&'a Path> {
    if !plain(from) || !plain(to) {
        return None;
    }
    let holds = |dir: &Path| dir.join("project.json").is_file() && from != dir && to != dir && from.starts_with(dir) && to.starts_with(dir);
    match root {
        Some(r) => (plain(r) && holds(r)).then_some(r),
        None => from.ancestors().skip(1).find(|d| holds(d)),
    }
}

/// Whether the folder `p` (or, while it is not made yet, the deepest folder above it that is
/// there) is really inside `project` once links are followed: a link or junction inside the
/// project (a trash folder linked elsewhere) does not take a move out of it.
fn really_inside(project: &Path, p: &Path) -> bool {
    let Ok(top) = real_path(project) else { return false };
    p.ancestors().find(|a| a.symlink_metadata().is_ok()).and_then(|a| real_path(a).ok()).is_some_and(|a| a.starts_with(&top))
}

/// SI projects (Chem SI Assistant's folders): move a file or folder, such as a deleted compound
/// into the project's trash folder. Never writes over anything: `to` must not be there yet. Both
/// must be inside the same project folder: nothing is ever moved into or out of a project here.
/// (Off the main thread, `async`, as the file commands in lib.rs are: a rename tried again on a
/// slow or network disk would freeze the window. Moves are made one at a time: si_file.rs hold_files.)
#[tauri::command(async)]
pub fn si_move(app: tauri::AppHandle, from: String, to: String, root: Option<String>) -> Result<(), String> {
    crate::test_copy::may_change(&from)?;
    crate::test_copy::may_change(&to)?;
    // (the AI keys are never moved, as they are never read or written, for the page: by any name)
    crate::ai::guard_key_file(&app, &from)?;
    crate::ai::guard_key_file(&app, &to)?;
    move_in_project(from, to, root)
}

/// `si_move` once the keys file is ruled out: the move itself.
pub(crate) fn move_in_project(from: String, to: String, root: Option<String>) -> Result<(), String> {
    if crate::ai::is_key_file_name(&from) || crate::ai::is_key_file_name(&to) {
        return Err("That file holds the AI keys and is kept by the app itself.".to_string());
    }
    if ends_in_separator(&from) || ends_in_separator(&to) {
        return Err(format!("{from} was not moved: a name ends in a folder separator."));
    }
    let (f, t) = (PathBuf::from(&from), PathBuf::from(&to));
    let Some(project) = project_of_move(&f, &t, root.as_deref().map(Path::new)) else {
        return Err(format!("{from} was not moved: it and {to} are not both inside one SI project's folder."));
    };
    // (the folders it leaves and goes to, with links followed: a trash folder that is a link to
    // somewhere else would otherwise take the project's files out of it)
    let inside = |x: &Path| x.parent().is_some_and(|d| really_inside(project, d));
    if !inside(&f) || !inside(&t) {
        return Err(format!("{from} was not moved: a folder on the way is a link to somewhere outside the SI project's folder."));
    }
    // (a name below the project Windows keeps for a device: the move would be refused, or reach the device)
    if cfg!(windows) && t.strip_prefix(project).is_ok_and(|rest| crate::windows_device_part(&rest.to_string_lossy())) {
        return Err(format!("{from} was not moved: a name in {to} is one Windows keeps for a device (such as CON, NUL or AUX)."));
    }
    // (nothing else is moved, and no pack lists the files, until the move and its note in the list are done)
    let _held = crate::si_file::hold_files();
    if !f.exists() {
        return Err(format!("{from} is not there (it may have been moved or deleted)."));
    }
    // (symlink_metadata: a link that points nowhere is still something in the way)
    if t.symlink_metadata().is_ok() {
        return Err(format!("{to} is already there."));
    }
    if let Some(parent) = t.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Could not make the folder {}: {e}", parent.display()))?;
    }
    rename_retrying(&f, &t).map_err(|e| format!("Could not move {from}: {e}"))?;
    // (the move is done: a list that can't be updated must not make it look failed, as the page and
    // its Undo would then take a moved file as still where it was)
    if let Err(e) = crate::si_file::move_kept_hidden(project, &f, &t) {
        eprintln!("SI project: the kept hidden files list was not updated after moving {from}: {e}");
        // (the move is kept beside the list instead: everything that reads the list reads it over
        // the list, so the file is saved where it is now rather than left out of the project file)
        crate::si_file::kept_hidden_moved(project, &f, &t, false);
    }
    Ok(())
}

/// SI projects: record a copied kept hidden file in the working copy's `.~hidden-kept` list
/// (mirroring `si_move`'s update) when `from` and `to` are both inside one SI project folder.
#[tauri::command(async)]
pub fn si_copy_kept_hidden(app: tauri::AppHandle, from: String, to: String, root: Option<String>) -> Result<(), String> {
    crate::test_copy::may_change(&to)?;
    crate::ai::guard_key_file(&app, &from)?;
    crate::ai::guard_key_file(&app, &to)?;
    copy_kept_hidden_in_project(from, to, root)
}

/// `si_copy_kept_hidden` once the keys file is ruled out.
fn copy_kept_hidden_in_project(from: String, to: String, root: Option<String>) -> Result<(), String> {
    if crate::ai::is_key_file_name(&from) || crate::ai::is_key_file_name(&to) {
        return Err("That file holds the AI keys and is kept by the app itself.".to_string());
    }
    if ends_in_separator(&from) || ends_in_separator(&to) {
        return Ok(());
    }
    let (f, t) = (PathBuf::from(&from), PathBuf::from(&to));
    let Some(project) = project_of_move(&f, &t, root.as_deref().map(Path::new)) else {
        return Err(format!("{from} and {to} are not both inside one SI project's folder."));
    };
    let inside = |x: &Path| x.parent().is_some_and(|d| really_inside(project, d));
    if !inside(&f) || !inside(&t) {
        return Err(format!("{from} or {to} is outside the SI project's folder."));
    }
    // (a list that could not be written leaves the copy unlisted, and the next save would leave it
    // out of the project file: kept beside the list instead, as a move is)
    crate::si_file::copy_kept_hidden(project, &f, &t).inspect_err(|_| crate::si_file::kept_hidden_moved(project, &f, &t, true))
}

/// SI projects: take away the project's ".lock" (who has it open) when it is closed. Only a
/// file called .lock beside a project.json is ever deleted here. (Off the main thread, as si_move.)
#[tauri::command(async)]
pub fn si_remove_lock(path: String) -> Result<(), String> {
    crate::test_copy::may_change(&path)?;
    let p = PathBuf::from(&path);
    let is_lock = p.file_name().and_then(|n| n.to_str()) == Some(".lock") && p.parent().is_some_and(|d| d.join("project.json").is_file());
    if !is_lock {
        return Err(format!("not an SI project's lock: {path}"));
    }
    match std::fs::remove_file(&p) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {path}: {e}")),
    }
}

/// SI projects: the files and folders directly inside a folder of a project (its Trash, listed
/// in the Trash window), by name, each marked as a folder or not, with its size in bytes and
/// when it was last changed (milliseconds since 1970; 0 when not known), so a file need not be
/// read to know whether it changed or is too large. (Off the main thread, as si_move.)
#[tauri::command(async)]
pub fn si_list_dir(path: String) -> Result<serde_json::Value, String> {
    si_list_dir_entries(Path::new(&path), cfg!(windows))
}

fn si_list_dir_entries(dir: &Path, skip_devices: bool) -> Result<serde_json::Value, String> {
    let entries = std::fs::read_dir(dir).map_err(|e| format!("Could not read the folder {}: {e}", dir.display()))?;
    let mut out = Vec::new();
    for e in entries {
        // (a folder read in part is not taken for all of it: what isn't in the list may be tidied away)
        let e = e.map_err(|e| format!("Could not read the folder {}: {e}", dir.display()))?;
        let name = e.file_name().to_string_lossy().into_owned();
        if skip_devices && crate::windows_device_path(&name) {
            continue;
        }
        // (a link to a folder is a folder, said to be a link: the project's own copies don't follow it;
        // coordinators #808, from #585)
        let link = e.file_type().map(|t| t.is_symlink()).unwrap_or(false);
        let meta = std::fs::metadata(e.path()).ok();
        let folder = e.file_type().map(|t| t.is_dir()).unwrap_or(false) || (link && meta.as_ref().is_some_and(|m| m.is_dir()));
        let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let modified = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let mut entry = serde_json::json!({ "name": name, "folder": folder, "size": size, "modified": modified });
        if link {
            entry["link"] = serde_json::Value::Bool(true);
        }
        // (a portable copy's data folder, which a snapshot leaves out as packing does; coordinators #808)
        if folder && (crate::portable::looks_like_data_folder(&e.path()) || crate::portable::get().is_some_and(|p| p.folder.canonicalize().is_ok_and(|d| e.path().canonicalize().is_ok_and(|x| x == d)))) {
            entry["appData"] = serde_json::Value::Bool(true);
        }
        out.push(entry);
    }
    Ok(serde_json::Value::Array(out))
}

/// Whether `p` is an SI project's trash folder, or one entry directly inside it, or Chemweave's
/// undo holding folder (build/chemweave-undo) or one entry inside that (a project folder is one
/// with a project.json).
/// Gives the project it is in.
fn si_trash_project(p: &Path) -> Option<&Path> {
    si_trash_project_by(p, in_place)
}

/// `si_trash_project` by names, with `in_place` asked of each folder on the way down.
fn si_trash_project_by(p: &Path, in_place: fn(&Path) -> bool) -> Option<&Path> {
    let named = |x: &Path, n: &str| x.file_name().and_then(|f| f.to_str()) == Some(n);
    let project = |x: Option<&Path>| x.is_some_and(|d| d.join("project.json").is_file());
    if p.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::CurDir)) {
        return None;
    }
    // (each folder on the way down from the project is the real folder of that name in its parent,
    // not a link or junction to somewhere else, so deleting inside it stays inside the project)
    let trash = |x: &Path| named(x, "trash") && project(x.parent()) && in_place(x);
    let holding = |x: &Path| named(x, "chemweave-undo") && in_place(x) && x.parent().is_some_and(|b| named(b, "build") && in_place(b) && project(b.parent()));
    // (its folder first: an item of the Trash may be named "trash" itself)
    [p.parent(), Some(p)].into_iter().flatten().find_map(|t| if trash(t) { t.parent() } else if holding(t) { t.parent()?.parent() } else { None })
}

/// Whether a path the page sent ends in a folder separator ("a/b/"): the last name in it is then
/// followed if it is a link, where without the separator the link itself is what is meant.
pub(crate) fn ends_in_separator(path: &str) -> bool {
    path.ends_with('/') || (cfg!(windows) && path.ends_with('\\'))
}

/// Whether the folder `x` is really where its path says, inside its parent: its full path once
/// links are followed is its parent's full path and its own name. False for a link (or a Windows
/// junction) to a folder elsewhere, and for anything that is not a folder.
fn in_place(x: &Path) -> bool {
    let (Some(parent), Some(name)) = (x.parent(), x.file_name()) else { return false };
    let Ok(meta) = std::fs::symlink_metadata(x) else { return false };
    if !meta.file_type().is_dir() {
        return false;
    }
    // (the name compared without case: on Windows and macOS a folder made as "Trash" is "trash")
    match (real_path(x), real_path(parent)) {
        (Ok(full), Ok(up)) => full.parent() == Some(up.as_path()) && full.file_name().is_some_and(|n| n.eq_ignore_ascii_case(name)),
        _ => false,
    }
}

/// SI projects: Empty Trash, or remove one item from it, in the Trash window. Only the
/// project's trash folder or an entry directly inside it is ever deleted here. (Off the main
/// thread, as si_move: a large Trash takes a while to delete.)
#[tauri::command(async)]
pub fn si_remove_trash(path: String) -> Result<(), String> {
    crate::test_copy::may_change(&path)?;
    let p = PathBuf::from(&path);
    // ("trash/x/": the link x would be followed to the folder it points to and that emptied)
    if ends_in_separator(&path) {
        return Err(format!("not an SI project's Trash: {path}"));
    }
    // (no save lists the project's files, and nothing is moved, from the checks until it is out of the way: a save
    // would find another file missing each time it tried again, and give up)
    let mut held = Some(crate::si_file::hold_files());
    // (a trash item that is not there: nothing to delete, as before the folders were checked)
    if p.symlink_metadata().is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) && si_trash_project_by(&p, |_| true).is_some() {
        return Ok(());
    }
    // (the project whose Trash it is, not a folder in the Trash that has a project.json of its own)
    let Some(project) = si_trash_project(&p) else {
        return Err(format!("not an SI project's Trash: {path}"));
    };
    // (what is in the undo holding folder already is never saved: nothing waits for it to go)
    if p.starts_with(project.join(UNDO_HOLDING)) {
        held = None;
    } else if let Some(aside) = set_aside(project, &p) {
        crate::si_file::remove_kept_hidden(project, &p);
        // (deleting a large one takes a while: other moves and saves go on meanwhile. What can't be deleted
        // now goes when the project closes, or opens again, with the rest of the holding folder)
        drop(held);
        let _ = std::fs::remove_dir_all(&aside);
        return Ok(());
    }
    // (a plain file someone put there is an item of the Trash too)
    // (and so is a pipe or a socket, which is no folder to empty first)
    let file = p.symlink_metadata().is_ok_and(|m| !m.is_dir() && !m.is_symlink());
    match if file { std::fs::remove_file(&p) } else { std::fs::remove_dir_all(&p) } {
        Ok(()) => {
            // (the list is changed by moves too: one at a time)
            let _held = held.unwrap_or_else(crate::si_file::hold_files);
            crate::si_file::remove_kept_hidden(project, &p);
            Ok(())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {path}: {e}")),
    }
}

/// Chemweave's undo holding folder in a project (src/si/folder.ts UNDO_HOLDING): never saved, and emptied when the project closes.
const UNDO_HOLDING: &str = "build/chemweave-undo";

/// Move the project's trash folder, or an entry of it, into the undo holding folder; where it is then, or None when
/// it was left where it is (it is no folder, the holding folder is a link to somewhere else, a file in it is in use).
fn set_aside(project: &Path, p: &Path) -> Option<PathBuf> {
    let holding = project.join(UNDO_HOLDING);
    let build = holding.parent()?;
    if !p.symlink_metadata().is_ok_and(|m| m.is_dir()) || (build.symlink_metadata().is_ok() && !in_place(build)) {
        return None;
    }
    std::fs::create_dir_all(&holding).ok()?;
    if !in_place(&holding) {
        return None;
    }
    let aside = holding.join(format!("trash-{}", crate::si_file::fresh_id()));
    std::fs::rename(p, &aside).ok()?;
    Some(aside)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_comment_never_closed_is_looked_for_once() {
        let out = |t: &str| String::from_utf8(without_comments(t.as_bytes())).unwrap();
        assert_eq!(out("{/* a */\"b\": 1 // c\n}"), "{ \"b\": 1  \n}");
        assert_eq!(out("{\"b\": \"/*\"} /* c // d"), "{\"b\": \"/*\"} /* c // d");
        // (2 MB of them took minutes when the end of each was looked for)
        let many = "/* ".repeat(700_000);
        let start = std::time::Instant::now();
        assert_eq!(without_comments(many.as_bytes()).len(), many.len());
        assert!(start.elapsed().as_secs() < 5);
    }

    #[test]
    fn a_move_whose_list_of_hidden_files_cannot_be_written_keeps_the_move_beside_it() {
        let root = std::env::temp_dir().join(format!("ci-move-kept-{}", std::process::id()));
        let p = root.join("SI");
        std::fs::create_dir_all(p.join("sections/s-1")).unwrap();
        std::fs::create_dir_all(p.join("sections/s-2")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/s-1/.data"), b"hidden, and the project file had it").unwrap();
        // (a list that can't be read: here one whose bytes are no text, as a half-written one is)
        std::fs::write(p.join(".~hidden-kept"), [0xffu8, 0xfe, 0x00]).unwrap();
        let from = p.join("sections/s-1/.data");
        let to = p.join("sections/s-2/.data");
        move_in_project(from.to_string_lossy().into_owned(), to.to_string_lossy().into_owned(), Some(p.to_string_lossy().into_owned())).unwrap();
        // (the move itself is done, and is kept beside the list for whoever reads it next)
        assert!(to.is_file() && !from.exists());
        let kept = std::fs::read_to_string(p.join(".~hidden-kept.moved")).unwrap();
        assert!(kept.contains("sections/s-1/.data\0sections/s-2/.data\0"), "{kept:?}");
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_folder_is_made_below_one_named_like_a_device_but_never_one_named_so() {
        let root = std::env::temp_dir().join(format!("ci-make-device-{}", std::process::id()));
        // (made as it could be there on Windows: another system makes "aux" as any folder)
        #[cfg(not(windows))]
        {
            std::fs::create_dir_all(root.join("aux").join("Example")).unwrap();
            assert!(!makes_device_folder(&root.join("aux").join("Example").join("sections").join("s-1")));
            assert!(makes_device_folder(&root.join("aux").join("Example").join("nul").join("s-1")));
            // (the one there already is not made)
            assert!(!makes_device_folder(&root.join("aux")));
        }
        std::fs::create_dir_all(&root).unwrap();
        assert!(makes_device_folder(&root.join("CON")) && makes_device_folder(&root.join("CON").join("a")));
        assert!(!makes_device_folder(&root.join("console").join("a")) && !makes_device_folder(&root));
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_windows_path_is_written_so_each_name_is_taken_as_it_is() {
        let at = |p: &str| as_verbatim(p);
        assert_eq!(at(r"C:\Temp\aux").as_deref(), Some(r"\\?\C:\Temp\aux"));
        assert_eq!(at("C:/Temp//aux/").as_deref(), Some(r"\\?\C:\Temp\aux"));
        assert_eq!(at(r"C:\").as_deref(), Some(r"\\?\C:\"));
        assert_eq!(at(r"\\server\share\aux").as_deref(), Some(r"\\?\UNC\server\share\aux"));
        assert_eq!(at(r"\\?\C:\aux").as_deref(), Some(r"\\?\C:\aux"));
        for p in ["aux", r"C:aux", r"C:\a\..\aux", r"\aux", ""] {
            assert_eq!(at(p), None, "{p}");
        }
        assert!(makes_device_folder(Path::new(r"\\.\COM1")) && makes_device_folder(Path::new(r"\\?\GLOBALROOT\Device\x")));
        assert!(!makes_device_folder(Path::new(r"\\?\C:\aux\nul")));
    }

    #[test]
    fn rename_retrying_unless_stops_before_renaming() {
        let root = std::env::temp_dir().join(format!("ci-rename-stop-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let (from, to) = (root.join("a.tmp"), root.join("a.chemsi"));
        std::fs::write(&from, "new").unwrap();
        std::fs::write(&to, "old").unwrap();
        // stopped: nothing is put in place
        assert!(rename_retrying_unless(&from, &to, || true).is_none());
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "old");
        assert!(from.exists());
        // not stopped: renamed as rename_retrying does
        assert!(matches!(rename_retrying_unless(&from, &to, || false), Some(Ok(()))));
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "new");
        assert!(!from.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_save_tried_again_leaves_a_file_changed_meanwhile() {
        let root = std::env::temp_dir().join(format!("ci-over-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let (from, to) = (root.join("new"), root.join("a.cdxml"));
        let held = || std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        // held once, by a program that only reads it: saved at the next try
        std::fs::write(&from, "ours").unwrap();
        std::fs::write(&to, "old").unwrap();
        let tries = std::cell::Cell::new(0);
        let once = || { tries.set(tries.get() + 1); if tries.get() == 1 { Err(held()) } else { std::fs::rename(&from, &to) } };
        over_unchanged(&to, size_and_time(&to), once).unwrap();
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "ours");
        // held by one that writes it: its change stays, and the save says so
        std::fs::write(&from, "ours again").unwrap();
        let was = size_and_time(&to);
        tries.set(0);
        let writes = || { tries.set(tries.get() + 1); if tries.get() == 1 { std::fs::write(&to, "another program's").unwrap(); Err(held()) } else { std::fs::rename(&from, &to) } };
        assert!(over_unchanged(&to, was, writes).unwrap_err().to_string().contains("another program changed the file"));
        assert_eq!(std::fs::read_to_string(&to).unwrap(), "another program's");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_drive_that_cannot_say_where_a_folder_is_goes_by_its_path() {
        let root = std::fs::canonicalize(std::env::temp_dir()).unwrap().join(format!("ci-plain-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("project/trash")).unwrap();
        // (plain_path is what real_path uses there: the same place, when nothing on the way is a link)
        assert_eq!(plain_path(&root.join("project/./trash")).unwrap(), root.join("project/trash"));
        assert!(plain_path(&root.join("project/../project/trash")).is_none());
        assert!(plain_path(&root.join("not there")).is_none());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("project"), root.join("link")).unwrap();
            assert!(plain_path(&root.join("link/trash")).is_none());
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn lists_wanted_files_and_skips_owner_files() {
        let root = std::env::temp_dir().join(format!("ci-list-{}", std::process::id()));
        let inner = root.join("inner");
        std::fs::create_dir_all(&inner).unwrap();
        std::fs::write(root.join("a.cdxml"), "x").unwrap();
        std::fs::write(root.join("~$a.docx"), "x").unwrap();
        std::fs::write(root.join("b.txt"), "x").unwrap();
        std::fs::write(inner.join("c.DOCX"), "xy").unwrap();
        let exts = vec!["cdxml".to_string(), "docx".to_string()];
        let got = list_folder(root.to_string_lossy().into_owned(), exts.clone(), true).unwrap();
        let names: Vec<String> = got["files"].as_array().unwrap().iter().map(|f| Path::new(f["path"].as_str().unwrap()).file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, vec!["a.cdxml", "c.DOCX"]);
        assert_eq!(got["complete"], true);
        let top = list_folder(root.to_string_lossy().into_owned(), exts, false).unwrap();
        assert_eq!(top["files"].as_array().unwrap().len(), 1);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn says_so_when_the_listing_was_cut_short() {
        let root = std::env::temp_dir().join(format!("ci-list-cut-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        // a/b/c/deep.cdxml sits three folders down; top.cdxml at the top
        let deep = root.join("a").join("b").join("c");
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(root.join("top.cdxml"), "x").unwrap();
        std::fs::write(deep.join("deep.cdxml"), "x").unwrap();
        let exts = vec!["cdxml".to_string()];
        // deep enough: whole
        let mut w = Walk::new(&exts, true);
        w.max_depth = 3;
        w.run(&root, 0);
        assert_eq!(w.out.len(), 2);
        assert!(w.complete());
        // one level too shallow: the folder below the limit is skipped, and the list says so
        let mut w = Walk::new(&exts, true);
        w.max_depth = 2;
        w.run(&root, 0);
        assert_eq!(w.out.len(), 1);
        assert!(!w.complete());
        // a folder with no folders below the limit is still whole
        let mut w = Walk::new(&exts, true);
        w.max_depth = 0;
        w.run(&deep, 0);
        assert_eq!(w.out.len(), 1);
        assert!(w.complete());
        // too many entries looked at (none of them wanted): stops, and says so
        let busy = root.join("busy");
        std::fs::create_dir_all(&busy).unwrap();
        for i in 0..20 {
            std::fs::write(busy.join(format!("n{i}.txt")), "x").unwrap();
        }
        let mut w = Walk::new(&exts, true);
        w.max_seen = 10;
        w.run(&busy, 0);
        assert!(!w.complete());
        // too many wanted files: stops, and says so
        let mut w = Walk::new(&exts, true);
        w.max_files = 1;
        w.run(&root, 0);
        assert_eq!(w.out.len(), 1);
        assert!(!w.complete());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_folder_that_cannot_be_read_makes_the_list_incomplete() {
        let root = std::env::temp_dir().join(format!("ci-list-unreadable-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("top.cdxml"), "x").unwrap();
        let exts = vec!["cdxml".to_string()];
        let mut w = Walk::new(&exts, true);
        w.run(&root, 0);
        assert!(w.complete());
        // (a folder that is missing, or is really a file, can't be listed either way)
        let mut w = Walk::new(&exts, true);
        assert!(w.run(&root.join("gone"), 1));
        assert!(!w.complete());
        let mut w = Walk::new(&exts, true);
        assert!(w.run(&root.join("top.cdxml"), 1));
        assert!(!w.complete());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn moves_stay_inside_one_project() {
        let root = std::env::temp_dir().join(format!("ci-si-move-{}", std::process::id()));
        let outside = std::env::temp_dir().join(format!("ci-si-move-out-{}", std::process::id()));
        std::fs::create_dir_all(root.join("sections").join("a")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(root.join("sections").join("a").join("x.txt"), "x").unwrap();
        std::fs::write(outside.join("thesis.docx"), "t").unwrap();
        let s = |p: PathBuf| p.to_string_lossy().into_owned();
        let from = root.join("sections").join("a").join("x.txt");
        let to = root.join("trash").join("e").join("x.txt");
        assert!(move_in_project(s(from.clone()), s(to.clone()), Some(s(root.clone()))).is_err()); // no project.json yet
        std::fs::write(root.join("project.json"), "{}").unwrap();
        // a file outside the project never moves in, by ".." or by its own path
        let sneaky = root.join("sections").join("a").join("..").join("..").join("..").join(outside.file_name().unwrap()).join("thesis.docx");
        assert!(move_in_project(s(sneaky), s(root.join("trash").join("e").join("thesis.docx")), Some(s(root.clone()))).is_err());
        assert!(move_in_project(s(outside.join("thesis.docx")), s(root.join("trash").join("thesis.docx")), None).is_err());
        assert!(move_in_project(s(from.clone()), s(outside.join("x.txt")), Some(s(root.clone()))).is_err());
        assert!(outside.join("thesis.docx").exists() && from.exists());
        move_in_project(s(from.clone()), s(to.clone()), Some(s(root.clone()))).unwrap();
        assert!(to.exists() && !from.exists());
        move_in_project(s(to.clone()), s(from.clone()), None).unwrap(); // (an older page that names no root)
        assert!(from.exists());
        std::fs::write(&to, "y").unwrap();
        assert!(move_in_project(s(from.clone()), s(to), None).is_err()); // never writes over anything
        // the AI keys (a portable copy's data folder inside the project) are never moved, nor anything onto them
        let keys = root.join("Chemweave Data").join("ai-keys.json");
        std::fs::create_dir_all(keys.parent().unwrap()).unwrap();
        std::fs::write(&keys, "{}").unwrap();
        assert!(move_in_project(s(keys.clone()), s(root.join("sections").join("a").join("keys.txt")), Some(s(root.clone()))).is_err());
        assert!(keys.exists());
        assert!(move_in_project(s(from.clone()), s(root.join("trash").join("AI-Keys.json")), Some(s(root.clone()))).is_err());
        std::fs::remove_dir_all(&root).unwrap();
        std::fs::remove_dir_all(&outside).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_file_in_a_project_that_is_a_link_is_not_written_over() {
        let base = std::env::temp_dir().join(format!("ci-si-leaf-link-{}", std::process::id()));
        let root = base.join("project");
        let outside = base.join("outside");
        std::fs::create_dir_all(root.join("notes")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        std::fs::write(outside.join("notes.txt"), "elsewhere").unwrap();
        std::os::unix::fs::symlink(outside.join("notes.txt"), root.join("notes").join("linked.txt")).unwrap();
        std::os::unix::fs::symlink(outside.join("notes.txt"), outside.join("linked.txt")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("linked")).unwrap();
        std::fs::write(root.join("notes").join("own.txt"), "x").unwrap();
        let check = |p: &Path| not_over_project_link(Some(&root), p);
        assert!(check(&root.join("notes").join("linked.txt")).is_err());
        // (however its path is written)
        assert!(check(Path::new(&format!("{}/", root.join("notes").join("linked.txt").display()))).is_err());
        // a plain file, a new one, a file in a linked folder, and a link outside the project are written
        assert!(check(&root.join("notes").join("own.txt")).is_ok());
        assert!(check(&root.join("notes").join("new.txt")).is_ok());
        assert!(check(&root.join("linked").join("notes.txt")).is_ok());
        assert!(check(&outside.join("linked.txt")).is_ok());
        // so is a linked file in a folder that is no project (where a snapshot goes)
        assert!(not_over_project_link(Some(&outside), &outside.join("linked.txt")).is_ok());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_save_follows_a_link_to_its_file_but_not_out_of_a_project() {
        use std::os::unix::fs::symlink;
        // (canonical, as the answers are: the temporary folder is a link on a Mac)
        let base = std::env::temp_dir().join(format!("ci-save-target-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("real")).unwrap();
        let base = std::fs::canonicalize(&base).unwrap();
        let file = base.join("real").join("a.cdxml");
        std::fs::write(&file, "old").unwrap();
        // a plain file, and one not there yet: themselves
        assert_eq!(save_target(&file).unwrap(), file);
        let real = |p: &Path| file_real_path(p.to_string_lossy().into_owned());
        assert_eq!(real(&base.join("new.cdxml")), None);
        assert_eq!(save_target(&base.join("new.cdxml")).unwrap(), base.join("new.cdxml"));
        // a link, a relative one, and a link to a link: the file at the end
        symlink(&file, base.join("abs.cdxml")).unwrap();
        symlink("real/a.cdxml", base.join("rel.cdxml")).unwrap();
        symlink("rel.cdxml", base.join("twice.cdxml")).unwrap();
        for l in ["abs.cdxml", "rel.cdxml", "twice.cdxml"] {
            assert_eq!(save_target(&base.join(l)).unwrap(), file, "{l}");
            assert_eq!(real(&base.join(l)).as_deref(), file.to_str(), "{l}");
        }
        // one to a file that isn't there is refused, whether its folder is (a share's empty mount point) or not
        symlink("real/gone.cdxml", base.join("dangling.cdxml")).unwrap();
        let gone = save_target(&base.join("dangling.cdxml")).unwrap_err();
        assert!(gone.contains("isn't there") && gone.contains("gone.cdxml"), "{gone}");
        symlink(base.join("away").join("b.cdxml"), base.join("share.cdxml")).unwrap();
        let away = save_target(&base.join("share.cdxml")).unwrap_err();
        assert!(away.contains(&*base.join("away").join("b.cdxml").to_string_lossy()), "{away}");
        // one to another kind of file (an archive's drawing that is a link to a start-up script), there or not
        std::fs::write(base.join("real").join(".profile"), "PATH=/bin").unwrap();
        std::fs::write(base.join("real").join("start.sh"), "true").unwrap();
        for (n, t) in [("a1.cdxml", "real/.profile"), ("a2.cdxml", "real/start.sh"), ("a3.cdxml", "real/none.sh"), ("noext", "real/.profile")] {
            symlink(t, base.join(n)).unwrap();
            assert!(save_target(&base.join(n)).unwrap_err().contains("a different kind of file"), "{n}");
        }
        // (capitals make no other kind)
        symlink("real/a.cdxml", base.join("CAPS.CDXML")).unwrap();
        assert_eq!(save_target(&base.join("CAPS.CDXML")).unwrap(), file);
        // one that goes round in circles, or to a folder, a device or the AI keys, is refused
        symlink("loop.cdxml", base.join("loop.cdxml")).unwrap();
        assert!(save_target(&base.join("loop.cdxml")).is_err());
        symlink("real", base.join("folder.cdxml")).unwrap();
        assert!(save_target(&base.join("folder.cdxml")).is_err());
        symlink("/dev/null", base.join("null.cdxml")).unwrap();
        assert!(save_target(&base.join("null.cdxml")).is_err());
        std::fs::write(base.join("real").join("ai-keys.json"), "{}").unwrap();
        symlink("real/ai-keys.json", base.join("keys.cdxml")).unwrap();
        assert!(save_target(&base.join("keys.cdxml")).is_err());
        // inside an SI project no link is followed, by its own path or by a linked folder's
        let editor = base.join("project").join("editor");
        std::fs::create_dir_all(&editor).unwrap();
        std::fs::write(base.join("project").join("project.json"), "{}").unwrap();
        symlink(&file, editor.join("leaf.cdxml")).unwrap();
        assert_eq!(save_target(&editor.join("leaf.cdxml")).unwrap(), editor.join("leaf.cdxml"));
        symlink(&editor, base.join("way-in")).unwrap();
        assert_eq!(save_target(&base.join("way-in").join("leaf.cdxml")).unwrap(), base.join("way-in").join("leaf.cdxml"));
        // another program's project.json in a folder above is no SI project
        std::fs::write(base.join("project.json"), r#"{"name":"example","version":"1.0"}"#).unwrap();
        assert_eq!(save_target(&base.join("rel.cdxml")).unwrap(), file);
        // (nor with a byte order mark or comments)
        for text in ["\u{feff}{\"name\":\"example\"}", "// section_tree\n{ \"site\": \"https://example.org/*\", /* \"format_version\" */ \"name\": \"a \\\" // b\" } //"] {
            std::fs::write(base.join("project.json"), text).unwrap();
            assert_eq!(save_target(&base.join("rel.cdxml")).unwrap(), file, "{text}");
        }
        // an SI project's own is, with those too, and so is a damaged one
        for text in [r#"{"format_version":1,"section_tree":[]}"#, "\u{feff}{\"section_tree\":[]}", "{ // x\n\"section_tree\":[]}", "{\"title\":", "{\"name\":\"example\"} /* no end", "/", ""] {
            std::fs::write(base.join("project.json"), text).unwrap();
            assert_eq!(save_target(&base.join("rel.cdxml")).unwrap(), base.join("rel.cdxml"), "{text}");
        }
        // and one with a project's folders beside it, whatever it says
        std::fs::write(base.join("project.json"), r#"{"name":"example"}"#).unwrap();
        std::fs::create_dir(base.join("sections")).unwrap();
        assert_eq!(save_target(&base.join("rel.cdxml")).unwrap(), base.join("rel.cdxml"));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn nothing_is_written_through_a_project_trash_linked_outside() {
        // (coordinators #808, from #585)
        let base = std::env::temp_dir().join(format!("ci-si-link-{}", std::process::id()));
        let root = base.join("project");
        let outside = base.join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("trash")).unwrap();
        std::fs::create_dir_all(root.join("sections")).unwrap();
        std::os::unix::fs::symlink(root.join("sections"), root.join("build")).unwrap();
        assert!(not_through_project_link(&root.join("trash").join("e1").join("entry.json")).is_err());
        assert!(make_folder(root.join("trash").join("e1").to_string_lossy().into_owned()).is_err());
        assert!(!outside.join("e1").exists());
        assert!(not_through_project_link(&root.join("build").join("..").join("trash").join("x")).is_err());
        // ".." after a linked trash or build folder: the system follows the link first (coordinators #808)
        assert!(not_through_project_link(&root.join("trash").join("..").join("x")).is_err());
        assert!(not_through_project_link(&root.join("sections").join("..").join("x")).is_ok());
        // (a folder named trash outside any project is no project's)
        assert!(not_through_project_link(&outside.join("trash").join("..").join("x")).is_ok());
        // an entry inside a real trash folder linked outside
        std::fs::remove_file(root.join("trash")).unwrap();
        std::fs::create_dir_all(root.join("trash")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("trash").join("e2")).unwrap();
        assert!(not_through_project_link(&root.join("trash").join("e2").join("entry.json")).is_err());
        assert!(make_folder(root.join("trash").join("e2").join("sub").to_string_lossy().into_owned()).is_err());
        assert!(not_through_project_link(&root.join("trash").join("e3").join("entry.json")).is_ok());
        // a link that stays inside the project, a plain folder, and a folder of that name elsewhere are fine
        assert!(not_through_project_link(&root.join("build").join("x.docx")).is_ok());
        assert!(not_through_project_link(&outside.join("trash").join("x")).is_ok());
        assert!(not_through_project_link(&root.join("sections").join("a.txt")).is_ok());
        // reads: through a linked folder, a linked file, or "..", below the project folder only
        std::fs::write(outside.join("notes.txt"), "x").unwrap();
        std::fs::create_dir_all(root.join("editor")).unwrap();
        std::fs::write(root.join("editor").join("own.cdxml"), "x").unwrap();
        std::os::unix::fs::symlink(&outside, root.join("away")).unwrap();
        std::os::unix::fs::symlink(outside.join("notes.txt"), root.join("editor").join("leaf.txt")).unwrap();
        assert!(through_link(&root, &root.join("away").join("notes.txt")));
        assert!(through_link(&root, &root.join("editor").join("leaf.txt")));
        assert!(through_link(&root, &root.join("editor").join("..").join("away")));
        assert!(!through_link(&root, &root.join("editor").join("own.cdxml")));
        assert!(!through_link(&root, &outside.join("notes.txt")));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_trash_waits_for_a_save_that_is_listing_the_files() {
        let root = std::env::temp_dir().join(format!("ci-si-trash-held-{}", std::process::id()));
        let entry = root.join("trash").join("t1");
        std::fs::create_dir_all(&entry).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        let held = crate::si_file::hold_files();
        let path = entry.to_string_lossy().into_owned();
        let (said, done) = std::sync::mpsc::channel();
        let at = std::thread::spawn(move || {
            let got = si_remove_trash(path);
            said.send(()).unwrap();
            got
        });
        assert!(done.recv_timeout(std::time::Duration::from_millis(300)).is_err());
        assert!(entry.is_dir());
        drop(held);
        at.join().unwrap().unwrap();
        assert!(!entry.exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn only_a_projects_trash_is_removed() {
        let root = std::env::temp_dir().join(format!("ci-si-trash-{}", std::process::id()));
        let entry = root.join("trash").join("20261118-x");
        std::fs::create_dir_all(&entry).unwrap();
        std::fs::write(entry.join("entry.json"), "{}").unwrap();
        std::fs::create_dir_all(root.join("sections")).unwrap();
        assert!(si_remove_trash(entry.to_string_lossy().into_owned()).is_err()); // no project.json yet
        std::fs::write(root.join("project.json"), "{}").unwrap();
        assert!(si_remove_trash(root.join("sections").to_string_lossy().into_owned()).is_err());
        let listed = si_list_dir(root.join("trash").to_string_lossy().into_owned()).unwrap();
        assert_eq!(listed[0]["folder"], true);
        si_remove_trash(entry.to_string_lossy().into_owned()).unwrap();
        assert!(!entry.exists() && root.join("trash").exists());
        // (a plain file put there by hand)
        let loose = root.join("trash").join("notes.txt");
        std::fs::write(&loose, "x").unwrap();
        si_remove_trash(loose.to_string_lossy().into_owned()).unwrap();
        assert!(!loose.exists() && root.join("trash").exists());
        si_remove_trash(root.join("trash").to_string_lossy().into_owned()).unwrap();
        assert!(!root.join("trash").exists() && root.join("sections").exists());
        assert_eq!(std::fs::read_dir(root.join("build").join("chemweave-undo")).unwrap().count(), 0);
        let held = root.join("build").join("chemweave-undo").join("u1");
        std::fs::create_dir_all(&held).unwrap();
        assert!(si_remove_trash(root.join("build").to_string_lossy().into_owned()).is_err());
        si_remove_trash(held.to_string_lossy().into_owned()).unwrap();
        si_remove_trash(root.join("build").join("chemweave-undo").to_string_lossy().into_owned()).unwrap();
        assert!(root.join("build").exists() && !root.join("build").join("chemweave-undo").exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// A trash folder with a project.json of its own is still the project's trash: the hidden files kept for the
    /// item deleted are taken off the project's own list, and nothing is made inside the trash.
    #[test]
    fn a_project_file_in_the_trash_does_not_make_the_trash_a_project() {
        let root = std::env::temp_dir().join(format!("ci-si-trash-stray-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let entry = root.join("trash").join("t1");
        std::fs::create_dir_all(&entry).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        std::fs::write(root.join("trash").join("project.json"), "{}").unwrap();
        std::fs::write(root.join(".~hidden-kept"), "trash/t1/.a\0sections/.b\0").unwrap();
        si_remove_trash(entry.to_string_lossy().into_owned()).unwrap();
        assert!(!entry.exists() && !root.join("trash").join("build").exists());
        let kept = std::fs::read_to_string(root.join(".~hidden-kept")).unwrap();
        assert!(kept.contains("sections/.b") && !kept.contains("trash/t1/.a"));
        // (an item named "trash" too)
        let named = root.join("trash").join("trash");
        std::fs::create_dir_all(&named).unwrap();
        si_remove_trash(named.to_string_lossy().into_owned()).unwrap();
        assert!(!named.exists() && !root.join("trash").join("build").exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// A trash, build or undo folder that is a link to a folder elsewhere is not the project's
    /// own, so nothing is deleted through it (coordinators #161).
    #[cfg(unix)]
    #[test]
    fn nothing_is_removed_through_a_linked_trash() {
        use std::os::unix::fs::symlink;
        let base = std::env::temp_dir().join(format!("ci-si-trash-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("project");
        let outside = base.join("outside");
        std::fs::create_dir_all(outside.join("keep")).unwrap();
        std::fs::write(outside.join("keep").join("data.txt"), "x").unwrap();
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        let s = |p: &Path| p.to_string_lossy().into_owned();
        // trash -> outside
        symlink(&outside, root.join("trash")).unwrap();
        assert!(si_remove_trash(s(&root.join("trash").join("keep"))).is_err());
        assert!(si_remove_trash(s(&root.join("trash"))).is_err());
        assert!(outside.join("keep").join("data.txt").exists());
        // nor is a project's file moved out through it (deleting a compound moves it into the trash)
        std::fs::write(root.join("c1.json"), "{}").unwrap();
        assert!(move_in_project(s(&root.join("c1.json")), s(&root.join("trash").join("t9").join("c1.json")), Some(s(&root))).is_err());
        assert!(root.join("c1.json").exists() && !outside.join("t9").exists());
        // nor moved in from there
        assert!(move_in_project(s(&root.join("trash").join("keep").join("data.txt")), s(&root.join("d.txt")), Some(s(&root))).is_err());
        assert!(outside.join("keep").join("data.txt").exists());
        std::fs::remove_file(root.join("trash")).unwrap();
        // with a real trash the same move goes through
        move_in_project(s(&root.join("c1.json")), s(&root.join("trash").join("t9").join("c1.json")), Some(s(&root))).unwrap();
        assert!(root.join("trash").join("t9").join("c1.json").exists());
        std::fs::remove_dir_all(root.join("trash")).unwrap();
        // build -> outside, with outside/chemweave-undo/u1
        std::fs::create_dir_all(outside.join("chemweave-undo").join("u1")).unwrap();
        symlink(&outside, root.join("build")).unwrap();
        assert!(si_remove_trash(s(&root.join("build").join("chemweave-undo").join("u1"))).is_err());
        assert!(si_remove_trash(s(&root.join("build").join("chemweave-undo"))).is_err());
        assert!(outside.join("chemweave-undo").join("u1").exists());
        std::fs::remove_file(root.join("build")).unwrap();
        // build/chemweave-undo -> outside
        std::fs::create_dir_all(root.join("build")).unwrap();
        symlink(&outside, root.join("build").join("chemweave-undo")).unwrap();
        assert!(si_remove_trash(s(&root.join("build").join("chemweave-undo").join("keep"))).is_err());
        assert!(outside.join("keep").join("data.txt").exists());
        // a project reached through a link of its own is still its own: its real trash empties
        std::fs::remove_file(root.join("build").join("chemweave-undo")).unwrap();
        let alias = base.join("alias");
        symlink(&root, &alias).unwrap();
        std::fs::create_dir_all(root.join("trash").join("t1")).unwrap();
        si_remove_trash(s(&alias.join("trash").join("t1"))).unwrap();
        assert!(!root.join("trash").join("t1").exists());
        // an entry that is itself a link is removed as a link, leaving what it points to, and
        // is never followed by naming it with a separator after it
        symlink(outside.join("keep"), root.join("trash").join("t2")).unwrap();
        assert!(si_remove_trash(format!("{}/", s(&root.join("trash").join("t2")))).is_err());
        assert!(move_in_project(format!("{}/", s(&root.join("trash").join("t2"))), s(&root.join("t3")), Some(s(&root))).is_err());
        assert!(outside.join("keep").join("data.txt").exists());
        // a trash item already gone is nothing to delete; a missing path that is not trash is refused
        si_remove_trash(s(&root.join("trash").join("gone"))).unwrap();
        assert!(si_remove_trash(s(&root.join("sections").join("gone"))).is_err());
        si_remove_trash(s(&root.join("trash").join("t2"))).unwrap();
        assert!(outside.join("keep").join("data.txt").exists());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_makes_the_list_incomplete_and_is_not_followed() {
        use std::os::unix::fs::symlink;
        let base = std::env::temp_dir().join(format!("ci-list-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let (root, outside) = (base.join("root"), base.join("outside"));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("a.txt"), "x").unwrap();
        let exts = vec!["txt".to_string()];
        let listed = |sub: bool| {
            let mut w = Walk::new(&exts, sub);
            w.run(&root, 0);
            (w.out.len(), w.left_out)
        };
        symlink(outside.join("a.txt"), root.join("other.png")).unwrap();
        assert_eq!(listed(true), (0, vec![]));
        symlink(&outside, root.join("folder")).unwrap();
        assert_eq!(listed(true), (0, vec!["link"]));
        assert_eq!(listed(false), (0, vec![]));
        symlink(outside.join("a.txt"), root.join("b.txt")).unwrap();
        assert_eq!(listed(false), (0, vec!["link"]));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_socket_in_the_trash_is_deleted_like_a_file() {
        let root = std::env::temp_dir().join(format!("ci-trash-sock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("trash")).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        let sock = root.join("trash").join("s");
        let _open = std::os::unix::net::UnixListener::bind(&sock).unwrap();
        si_remove_trash(sock.to_string_lossy().into_owned()).unwrap();
        assert!(sock.symlink_metadata().is_err());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn skips_windows_device_names_when_listing() {
        let root = std::env::temp_dir().join(format!("ci-list-dev-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("NUL")).unwrap();
        std::fs::write(root.join("a.txt"), "ok").unwrap();
        std::fs::write(root.join("aux.txt"), "dev").unwrap();
        std::fs::write(root.join("CON"), "dev").unwrap();
        std::fs::write(root.join("NUL").join("b.txt"), "in-dev").unwrap();
        let filtered = si_list_dir_entries(&root, true).unwrap();
        let names: Vec<&str> = filtered.as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap()).collect();
        assert_eq!(names, vec!["a.txt"]);
        let all = si_list_dir_entries(&root, false).unwrap();
        assert_eq!(all.as_array().unwrap().len(), 4);
        let exts = vec!["txt".to_string()];
        let mut w = Walk::new(&exts, true);
        w.skip_devices = true;
        w.run(&root, 0);
        let walked: Vec<String> = w.out.iter().map(|f| Path::new(f["path"].as_str().unwrap()).file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(walked, vec!["a.txt"]);
        // (what was left out is said; a device name of a kind not looked for, or a folder when the
        // folders inside aren't looked in, is no gap)
        assert_eq!(w.left_out, ["device"]);
        std::fs::remove_file(root.join("aux.txt")).unwrap();
        let mut w = Walk::new(&exts, false);
        w.skip_devices = true;
        w.run(&root, 0);
        assert!(w.complete());
        std::fs::remove_dir_all(&root).unwrap();
    }
}
