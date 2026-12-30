//! A shared SI project on disk: what src/si/share reads and writes beside the project file, and
//! each person's own backups.
//!
//!   "Project.chemsi"                      the project
//!   "Project-LAPTOP.chemsi"               a second version, made by the synchronized folder
//!   "Project Changes/*.chemchanges"       everyone's change files
//!   "Project Changes/files/<SHA-256>"     pictures and spectra
//!   <app data>/si-backups/<key>/          this computer's own copies (backups.ts)
//!
//! The page names a file only by its own name, and only these are ever read, written or removed
//! here, so nothing it says can reach another file. A Changes folder that is a link is refused.

use std::path::{Path, PathBuf};

const EXT: &str = "chemsi";
const CHANGES: &str = ".chemchanges";
/// The most one of these files may hold: as a project file read whole in the page.
const MOST: u64 = 1 << 30;

fn stem_of(project: &Path) -> Result<String, String> {
    let ok = project.is_absolute() && project.extension().is_some_and(|e| e.eq_ignore_ascii_case(EXT));
    project.file_stem().and_then(|s| s.to_str()).filter(|_| ok).map(str::to_string).ok_or_else(|| format!("{} is not an SI project file.", project.display()))
}
fn folder_of(project: &Path) -> &Path {
    project.parent().unwrap_or(Path::new("."))
}
/// The Changes folder, never one that is a link to another place.
fn changes_of(project: &Path) -> Result<PathBuf, String> {
    let dir = folder_of(project).join(format!("{} Changes", stem_of(project)?));
    for d in [dir.clone(), dir.join("files")] {
        if std::fs::symlink_metadata(&d).is_ok_and(|m| m.file_type().is_symlink() || !m.is_dir()) {
            return Err(format!("{} is not an ordinary folder.", d.display()));
        }
    }
    Ok(dir)
}

fn is_hash(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
/// A name with nothing in it that is a folder, a drive or a stream.
fn is_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 255 && !s.starts_with('.') && !s.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c)) && !crate::windows_device_path(s)
}
fn is_change(s: &str) -> bool {
    is_name(s) && s.len() > CHANGES.len() && s.ends_with(CHANGES)
}
fn is_backup(s: &str) -> bool {
    is_name(s) && s.ends_with(".json") && s[..s.len() - 5].bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
/// `name` in `dir`: "files/<SHA-256>", or a name `own` says is one of these.
fn part(dir: &Path, name: &str, own: fn(&str) -> bool) -> Result<PathBuf, String> {
    match name.strip_prefix("files/") {
        Some(h) if is_hash(h) => Ok(dir.join("files").join(h)),
        None if own(name) => Ok(dir.join(name)),
        _ => Err(format!("{name} is not a file of a shared project.")),
    }
}

/// When a file was changed and its size, as one text (compared, never read).
fn stamp(m: &std::fs::Metadata) -> String {
    let t = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    format!("{t}:{}", m.len())
}
/// The stamp of what is there: None when nothing is; an error when that can't be told (offline).
fn stamp_at(path: &Path) -> Result<Option<String>, String> {
    match std::fs::metadata(path) {
        Ok(m) => Ok(Some(stamp(&m))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Could not read {}: {e}", path.display())),
    }
}
/// The ordinary files in a folder, with their stamps; none when it isn't there.
fn files_in(dir: &Path) -> Result<Vec<(String, String)>, String> {
    let unread = |e: std::io::Error| format!("Could not read {}: {e}", dir.display());
    let list = match std::fs::read_dir(dir) {
        Ok(l) => l,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(unread(e)),
    };
    let mut out = vec![];
    for x in list {
        let x = x.map_err(unread)?;
        // (one that goes while the folder is read, or a link, is not one of these)
        let m = match x.metadata() {
            Ok(m) => m,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(unread(e)),
        };
        if let (true, Ok(name)) = (m.is_file(), x.file_name().into_string()) {
            out.push((name, stamp(&m)));
        }
    }
    out.sort();
    Ok(out)
}

/// What is beside the project: `changes` [name, stamp], `files` (SHA-256), `copies` (what follows the project's name in the name of each other project file).
fn list(project: &Path) -> Result<serde_json::Value, String> {
    let dir = changes_of(project)?;
    let stem = stem_of(project)?;
    let own = project.file_name().and_then(|n| n.to_str()).unwrap_or_default().to_string();
    let mut copies: Vec<String> = files_in(folder_of(project))?
        .into_iter()
        .filter(|(n, _)| *n != own)
        .filter_map(|(n, _)| n.strip_prefix(&stem).and_then(|r| r.len().checked_sub(EXT.len() + 1).filter(|at| r.is_char_boundary(*at) && r[*at..].eq_ignore_ascii_case(".chemsi")).map(|at| &r[..at])).filter(|r| !r.is_empty()).map(str::to_string))
        .collect();
    // ("X.chemsi" and "X.CHEMSI", where those are two files: the first is read, the other once that one is put away)
    copies.sort();
    copies.dedup();
    let changes: Vec<(String, String)> = files_in(&dir)?.into_iter().filter(|(n, _)| is_change(n)).collect();
    let files: Vec<String> = files_in(&dir.join("files"))?.into_iter().map(|(n, _)| n).filter(|n| is_hash(n)).collect();
    Ok(serde_json::json!({ "changes": changes, "files": files, "copies": copies }))
}

fn copy_at(project: &Path, rest: &str) -> Result<PathBuf, String> {
    let name = format!("{}{rest}.{EXT}", stem_of(project)?);
    if rest.is_empty() || !is_name(&name) {
        return Err(format!("{name} is not a version of this project."));
    }
    let path = folder_of(project).join(&name);
    if std::fs::symlink_metadata(&path).is_ok() {
        return Ok(path);
    }
    // (its extension may be in capitals, which this disk may take for another name)
    let stem = &name[..name.len() - EXT.len()];
    let other = files_in(folder_of(project))?.into_iter().map(|(n, _)| n).find(|n| n.strip_prefix(stem).is_some_and(|e| e.eq_ignore_ascii_case(EXT)));
    Ok(other.map_or(path, |n| folder_of(project).join(n)))
}

/// A file's bytes, or None when it isn't there (a link is not one of these files).
fn read(path: &Path) -> Result<Option<Vec<u8>>, String> {
    match std::fs::symlink_metadata(path) {
        Ok(m) if m.is_file() => {}
        Ok(_) => return Err(format!("{} is not an ordinary file.", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
    }
    crate::read_user_file(path, MOST).map(Some)
}
fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| format!("Could not make the folder {}: {e}", d.display()))?;
    }
    crate::write_bytes(path.to_str().ok_or("This folder's name can't be used.")?, bytes)
}
fn remove(path: &Path) -> Result<(), String> {
    match crate::folders::remove_retrying(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("Could not remove {}: {e}", path.display())),
        _ => Ok(()),
    }
}

/// Whether what is there now is not the version with the stamp `over`, or can't be told to be.
pub(crate) fn is_another(target: &Path, over: Option<&str>) -> bool {
    !stamp_at(target).is_ok_and(|s| s.as_deref() == over)
}

/// Put the project file in the place of the one with the stamp `over` (None: there was none).
/// Gives its stamp, or None when another is there now: then nothing was changed. It is written
/// beside it first, and looked at again right before it takes its place.
fn replace(project: &Path, over: Option<&str>, bytes: &[u8], before: impl FnOnce()) -> Result<Option<String>, String> {
    stem_of(project)?;
    let target = crate::folders::save_target(project)?;
    if stamp_at(&target)?.as_deref() != over {
        return Ok(None);
    }
    let failed = |e: std::io::Error| format!("Could not save {}: {e}", project.display());
    let tmp = crate::write_temp(&target, bytes).map_err(failed)?;
    before();
    let done = (|| {
        let f = std::fs::OpenOptions::new().write(true).open(&tmp).map_err(failed)?;
        f.sync_all().map_err(failed)?;
        let made = stamp(&f.metadata().map_err(failed)?);
        drop(f);
        if stamp_at(&target)?.as_deref() != over {
            return Ok(None);
        }
        if over.is_some() {
            // (looked at again before each try: while the synchronized folder holds the file, it may be putting another's there)
            match crate::folders::rename_retrying_unless(&tmp, &target, || is_another(&target, over)) {
                None => return Ok(None),
                Some(done) => done.map_err(failed)?,
            }
        } else {
            match crate::put_in_place_new(&tmp, &target, crate::link_or_rename_new, crate::folders::rename_retrying) {
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => return Ok(None),
                done => done.map_err(failed)?,
            }
        }
        Ok(Some(made))
    })();
    let _ = std::fs::remove_file(&tmp);
    done
}

/// Move a second version of the project into the Changes folder, under a name that is free there.
fn put_away(project: &Path, rest: &str) -> Result<(), String> {
    put_away_by(project, rest, crate::folders::rename_new_retrying)
}

/// Whether a rename that replaces nothing failed because this disk has none: EINVAL, ENOSYS or ENOTSUP (45 on macOS, 95 on Linux).
fn cannot_refuse(e: &std::io::Error) -> bool {
    matches!(e.kind(), std::io::ErrorKind::InvalidInput | std::io::ErrorKind::Unsupported) || (cfg!(unix) && matches!(e.raw_os_error(), Some(22 | 38 | 45 | 95)))
}

/// `put_away` with the rename that replaces nothing given, so the tests can make it fail.
fn put_away_by(project: &Path, rest: &str, rename_new: impl Fn(&Path, &Path) -> std::io::Result<()>) -> Result<(), String> {
    let (from, dir) = (copy_at(project, rest)?, changes_of(project)?);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make the folder {}: {e}", dir.display()))?;
    let stem = format!("{}{rest}", stem_of(project)?);
    for n in 1..1000 {
        let to = dir.join(if n == 1 { format!("{stem}.{EXT}") } else { format!("{stem} ({n}).{EXT}") });
        if std::fs::symlink_metadata(&to).is_ok() {
            continue;
        }
        // (a disk without such a rename, as some network folders are: the name is taken first, then renamed over)
        let moved = rename_new(&from, &to).or_else(|e| {
            if cannot_refuse(&e) { crate::rename_onto_held_name(&from, &to, crate::folders::rename_retrying) } else { Err(e) }
        });
        match moved {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Could not move {}: {e}", from.display())),
        }
    }
    Err(format!("Could not move {}: too many versions are there already.", from.display()))
}

fn backup_dir(root: &Path, key: &str) -> Result<PathBuf, String> {
    let ok = !key.is_empty() && key.len() <= 64 && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    if ok { Ok(root.join(key)) } else { Err("That is not a project's backup folder.".into()) }
}
fn backup_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = match crate::portable::settings_folder() {
        Some(d) => d.to_path_buf(),
        None => app.path().app_local_data_dir().map_err(|e| format!("No data folder: {e}"))?,
    };
    Ok(dir.join("si-backups"))
}

/// Which file a request is about: `backup` (a project's backup key) or `project` (its file).
fn asked(app: &tauri::AppHandle, project: Option<&str>, backup: Option<&str>, name: &str) -> Result<PathBuf, String> {
    match (project, backup) {
        (Some(p), None) => part(&changes_of(Path::new(p))?, name, is_change),
        (None, Some(k)) => part(&backup_dir(&backup_root(app)?, k)?, name, is_backup),
        _ => Err("No project given.".into()),
    }
}

/// Bytes, or null when there is no such file.
fn answer(b: Option<Vec<u8>>) -> tauri::ipc::Response {
    // (an empty file and none are told apart by the first byte)
    let mut out = vec![u8::from(b.is_some())];
    out.extend(b.unwrap_or_default());
    tauri::ipc::Response::new(out)
}
fn header(request: &tauri::ipc::Request<'_>, name: &str) -> Result<Option<String>, String> {
    request.headers().get(name).map(|v| v.to_str().map_err(|_| "a name can't be read".to_string()).and_then(crate::percent_decode)).transpose()
}
fn body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<std::borrow::Cow<'a, [u8]>, String> {
    crate::payload::bytes(request.body(), "expected the file's bytes")
}

/// The stamp of a project file: null when it isn't there.
#[tauri::command(async)]
pub fn si_share_stamp(project: String) -> Result<Option<String>, String> {
    stem_of(Path::new(&project))?;
    stamp_at(Path::new(&project))
}
#[tauri::command(async)]
pub fn si_share_list(project: String) -> Result<serde_json::Value, String> {
    list(Path::new(&project))
}
/// The project file (no `copy`), or a second version of it.
#[tauri::command(async)]
pub fn si_share_project(app: tauri::AppHandle, project: String, copy: Option<String>) -> Result<tauri::ipc::Response, String> {
    let p = Path::new(&project);
    stem_of(p)?;
    // (a project file may be a link, and one to the AI keys is not read; a second version that is a link is never read: `read`)
    crate::ai::guard_key_file(&app, &project)?;
    let bytes = match copy {
        Some(rest) => read(&copy_at(p, &rest)?)?,
        None if stamp_at(p)?.is_none() => None,
        None => Some(crate::read_user_file(p, MOST)?),
    };
    Ok(answer(bytes))
}
#[tauri::command(async)]
pub fn si_share_replace(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<String>, String> {
    let project = header(&request, "project")?.ok_or("No project given.")?;
    crate::test_copy::may_change(&project)?;
    crate::ai::guard_key_file(&app, &project)?;
    replace(Path::new(&project), header(&request, "over")?.as_deref(), &body(&request)?, || {})
}
#[tauri::command(async)]
pub fn si_share_put_away(project: String, copy: String) -> Result<(), String> {
    crate::test_copy::may_change(&project)?;
    put_away(Path::new(&project), &copy)
}
#[tauri::command(async)]
pub fn si_share_read(app: tauri::AppHandle, project: Option<String>, backup: Option<String>, name: String) -> Result<tauri::ipc::Response, String> {
    read(&asked(&app, project.as_deref(), backup.as_deref(), &name)?).map(answer)
}
#[tauri::command(async)]
pub fn si_share_write(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let (project, backup) = (header(&request, "project")?, header(&request, "backup")?);
    if let Some(p) = &project {
        crate::test_copy::may_change(p)?;
    }
    write(&asked(&app, project.as_deref(), backup.as_deref(), &header(&request, "name")?.ok_or("no file name given")?)?, &body(&request)?)
}
#[tauri::command(async)]
pub fn si_share_remove(app: tauri::AppHandle, project: Option<String>, backup: Option<String>, name: String) -> Result<(), String> {
    if let Some(p) = &project {
        crate::test_copy::may_change(p)?;
    }
    remove(&asked(&app, project.as_deref(), backup.as_deref(), &name)?)
}
/// The names of a project's backups and their files ("files/<SHA-256>").
#[tauri::command(async)]
pub fn si_backup_list(app: tauri::AppHandle, backup: String) -> Result<Vec<String>, String> {
    backups_in(&backup_dir(&backup_root(&app)?, &backup)?)
}
fn backups_in(dir: &Path) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = files_in(dir)?.into_iter().map(|(n, _)| n).filter(|n| is_backup(n)).collect();
    out.extend(files_in(&dir.join("files"))?.into_iter().map(|(n, _)| n).filter(|n| is_hash(n)).map(|n| format!("files/{n}")));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Dir(PathBuf);
    impl Dir {
        fn new(name: &str) -> Dir {
            let d = std::env::temp_dir().join(format!("ci-si-share-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&d);
            std::fs::create_dir_all(&d).unwrap();
            Dir(d)
        }
        fn project(&self) -> PathBuf {
            self.0.join("My SI.chemsi")
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn replaces_only_the_version_it_was_made_from() {
        let d = Dir::new("replace");
        let p = d.project();
        let one = replace(&p, None, b"one", || {}).unwrap().unwrap();
        assert_eq!(stamp_at(&p).unwrap().as_ref(), Some(&one));
        assert_eq!(replace(&p, None, b"two", || {}).unwrap(), None);
        assert_eq!(replace(&p, Some("1:3"), b"two", || {}).unwrap(), None);
        // (another's arrives while this one is written)
        assert_eq!(replace(&p, Some(&one), b"two", || std::fs::write(&p, b"theirs").unwrap()).unwrap(), None);
        assert_eq!(std::fs::read(&p).unwrap(), b"theirs");
        let theirs = stamp_at(&p).unwrap().unwrap();
        assert!(replace(&p, Some(&theirs), b"three", || {}).unwrap().is_some());
        assert_eq!(std::fs::read(&p).unwrap(), b"three");
        // (one gone meanwhile, and one that came)
        let three = stamp_at(&p).unwrap().unwrap();
        assert_eq!(replace(&p, Some(&three), b"four", || std::fs::remove_file(&p).unwrap()).unwrap(), None);
        assert_eq!(replace(&p, None, b"four", || std::fs::write(&p, b"came").unwrap()).unwrap(), None);
        assert_eq!(std::fs::read(&p).unwrap(), b"came");
        assert_eq!(std::fs::read_dir(&d.0).unwrap().count(), 1, "no temporary file is left");
    }

    #[test]
    fn knows_another_version_before_each_try() {
        let d = Dir::new("another");
        let p = d.project();
        assert!(!is_another(&p, None));
        std::fs::write(&p, b"one").unwrap();
        let one = stamp_at(&p).unwrap().unwrap();
        assert!(!is_another(&p, Some(&one)));
        assert!(is_another(&p, None));
        std::fs::write(&p, b"theirs").unwrap();
        assert!(is_another(&p, Some(&one)));
        // (asked before a try, it leaves theirs there)
        let tmp = d.0.join("tmp");
        std::fs::write(&tmp, b"mine").unwrap();
        assert!(crate::folders::rename_retrying_unless(&tmp, &p, || is_another(&p, Some(&one))).is_none());
        assert_eq!(std::fs::read(&p).unwrap(), b"theirs");
    }

    #[test]
    fn reads_a_copy_whose_extension_is_in_capitals() {
        let d = Dir::new("capitals");
        let p = d.project();
        std::fs::write(d.0.join("My SI-LAPTOP.CHEMSI"), b"one").unwrap();
        assert_eq!(list(&p).unwrap()["copies"], serde_json::json!(["-LAPTOP"]));
        assert_eq!(read(&copy_at(&p, "-LAPTOP").unwrap()).unwrap().unwrap(), b"one");
        put_away(&p, "-LAPTOP").unwrap();
        assert_eq!(list(&p).unwrap()["copies"], serde_json::json!([]));
        assert_eq!(std::fs::read(changes_of(&p).unwrap().join("My SI-LAPTOP.chemsi")).unwrap(), b"one");
    }

    #[test]
    fn lists_what_is_beside_the_project() {
        let d = Dir::new("list");
        let p = d.project();
        assert_eq!(list(&p).unwrap(), serde_json::json!({ "changes": [], "files": [], "copies": [] }));
        for n in ["My SI.chemsi", "My SI-LAPTOP.chemsi", "My SI 2.chemsi", "Other.chemsi", "My SI-LAPTOP.txt"] {
            std::fs::write(d.0.join(n), b"x").unwrap();
        }
        let c = changes_of(&p).unwrap();
        let hash = "a".repeat(64);
        for n in ["A 1 (LAPTOP).chemchanges".to_string(), format!("files/{hash}")] {
            write(&part(&c, &n, is_change).unwrap(), b"x").unwrap();
        }
        std::fs::write(c.join("notes.txt"), b"x").unwrap();
        std::fs::write(c.join("files/other"), b"x").unwrap();
        let got = list(&p).unwrap();
        assert_eq!(got["changes"][0][0], "A 1 (LAPTOP).chemchanges");
        assert_eq!(got["changes"].as_array().unwrap().len(), 1);
        assert_eq!(got["files"], serde_json::json!([hash]));
        assert_eq!(got["copies"], serde_json::json!([" 2", "-LAPTOP"]));
    }

    #[test]
    fn a_version_put_away_replaces_none_there() {
        let d = Dir::new("away");
        let p = d.project();
        for text in ["one", "two"] {
            std::fs::write(d.0.join("My SI-LAPTOP.chemsi"), text).unwrap();
            put_away(&p, "-LAPTOP").unwrap();
        }
        let c = changes_of(&p).unwrap();
        assert_eq!(std::fs::read(c.join("My SI-LAPTOP.chemsi")).unwrap(), b"one");
        assert_eq!(std::fs::read(c.join("My SI-LAPTOP (2).chemsi")).unwrap(), b"two");
        assert!(put_away(&p, "-LAPTOP").is_err());
        assert!(put_away(&p, "").is_err());
        assert!(put_away(&p, "/../x").is_err());
    }

    #[test]
    fn a_version_is_put_away_on_a_disk_that_cannot_refuse_a_taken_name() {
        let d = Dir::new("away-any-disk");
        let p = d.project();
        // (what such a disk answers: renameat2's EINVAL, or ENOTSUP)
        let no_flag = |_: &Path, _: &Path| -> std::io::Result<()> { Err(std::io::Error::from(std::io::ErrorKind::InvalidInput)) };
        for text in ["one", "two"] {
            std::fs::write(d.0.join("My SI-LAPTOP.chemsi"), text).unwrap();
            put_away_by(&p, "-LAPTOP", no_flag).unwrap();
            assert!(!d.0.join("My SI-LAPTOP.chemsi").exists());
        }
        let c = changes_of(&p).unwrap();
        assert_eq!(std::fs::read(c.join("My SI-LAPTOP.chemsi")).unwrap(), b"one");
        assert_eq!(std::fs::read(c.join("My SI-LAPTOP (2).chemsi")).unwrap(), b"two");
        // (nothing there to move: no empty file is left)
        assert!(put_away_by(&p, "-LAPTOP", no_flag).is_err());
        assert!(!c.join("My SI-LAPTOP (3).chemsi").exists());
    }

    #[test]
    fn reaches_no_other_file() {
        let d = Dir::new("names");
        let c = changes_of(&d.project()).unwrap();
        let up = format!("files/../{}", "a".repeat(64));
        for n in ["../x.chemchanges", "a/b.chemchanges", "a\\b.chemchanges", "C:x.chemchanges", ".chemchanges", "x.txt", "files/x", "files/", up.as_str(), "NUL.chemchanges", ""] {
            assert!(part(&c, n, is_change).is_err(), "{n}");
        }
        for n in ["2026-01-31T09-05-10-123Z-4f2a.json", &format!("files/{}", "0".repeat(64))] {
            assert!(part(&c, n, is_backup).is_ok(), "{n}");
        }
        assert!(part(&c, "../settings.json", is_backup).is_err());
        for k in ["", "..", "a/b", "a\\b", "C:"] {
            assert!(backup_dir(&d.0, k).is_err(), "{k}");
        }
        for p in ["My SI.chemsi", "/etc/passwd"] {
            assert!(stem_of(Path::new(p)).is_err(), "{p}");
        }
    }

    #[test]
    fn reads_what_is_there_and_removes_it_once_or_twice() {
        let d = Dir::new("read");
        let f = d.0.join("b/files").join("0".repeat(64));
        assert_eq!(read(&f).unwrap(), None);
        write(&f, b"").unwrap();
        assert_eq!(read(&f).unwrap(), Some(vec![]));
        assert_eq!(backups_in(&d.0.join("b")).unwrap(), vec![format!("files/{}", "0".repeat(64))]);
        remove(&f).unwrap();
        remove(&f).unwrap();
        assert!(backups_in(&d.0.join("none")).unwrap().is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_changes_folder_that_is_a_link_is_refused() {
        let d = Dir::new("link");
        std::fs::create_dir(d.0.join("else")).unwrap();
        std::os::unix::fs::symlink(d.0.join("else"), d.0.join("My SI Changes")).unwrap();
        assert!(list(&d.project()).is_err());
        assert!(changes_of(&d.project()).is_err());
    }
}
