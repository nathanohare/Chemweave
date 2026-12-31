// Structures in Word, PowerPoint and Excel that open here when double-clicked (Windows).
//
// The app registers its own kind of embedded object with Windows, for the person only
// (HKEY_CURRENT_USER, no administrator), the way any program's objects appear in Word's
// Insert > Object list. Written from Microsoft's published OLE documentation ("Compound
// Documents", IOleObject, IPersistStorage, IDataObject): nothing here comes from another program.
//
// - A drawing copied here goes on the clipboard as one of these objects ("Embed Source") as well
//   as the picture, so Word pastes an object that keeps the drawing (CDXML, in a "CDXML" stream)
//   and its picture (a presentation stream, ole_pres.rs: Word and PowerPoint draw the object from
//   it, and refuse an object without one; coordinators #1434).
// - Double-clicking it in Word starts this app (or reaches the running one) with the drawing,
//   which opens in a tab of its own. Saving that tab puts the drawing and a fresh picture back in
//   the Word document; closing the tab ends the editing.
//
// All the objects live on one thread of their own with its own message loop, as COM wants, so
// Word's calls never run inside the window's event loop. They are not agile (`Agile = false`):
// the windows crate makes objects agile by default, and COM then hands Word's calls to its
// multithreaded apartment instead, off this thread, where the open drawings (kept per thread) are
// not found and their state is shared between threads unguarded (coordinators #1435).

use serde::Serialize;
use std::sync::Mutex;

/// A drawing Word (or another program) asked to edit here.
#[derive(Clone, Serialize)]
pub struct Edit {
    pub id: u32,
    pub cdxml: String,
    /// The program and document it lives in ("Microsoft Word", "Report.docx"), when they said.
    pub app: String,
    pub doc: String,
    /// Saved here, but the other program didn't take it: the page opens it as unsaved.
    pub unsaved: bool,
}

/// Edits asked for before the page was listening (the app was started by Word), and whether it
/// is listening now.
static WAITING: Mutex<(bool, Vec<Edit>)> = Mutex::new((false, Vec::new()));

/// Edits waiting for the page. It asks once, after it starts listening for more.
#[tauri::command]
pub fn ole_pending() -> Vec<Edit> {
    let mut w = WAITING.lock().unwrap();
    w.0 = true;
    std::mem::take(&mut w.1)
}

/// The page is being loaded again: the drawings open for other programs are handed to the new one, as
/// they were last saved. (A thread of its own: a dialog of Word's can hold the object thread a while.)
#[cfg(desktop)]
pub(crate) fn page_gone() {
    *WAITING.lock().unwrap_or_else(|e| e.into_inner()) = (false, Vec::new());
    #[cfg(windows)]
    std::thread::spawn(|| win::call(win::hand_over_again));
}

/// A drawing closed before the page asked for it.
#[cfg_attr(not(windows), allow(dead_code))]
fn forget_waiting(id: u32) {
    WAITING.lock().unwrap_or_else(|e| e.into_inner()).1.retain(|e| e.id != id);
}

/// The page saved a drawing being edited for Word: the CDXML and its picture (an EMF), packed
/// as the clipboard commands pack formats, with the object's number in an "ole-id" header.
#[tauri::command(async)]
pub fn ole_save(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let block = crate::payload::bytes(request.body(), "expected the drawing")?;
    let id: u32 = request
        .headers()
        .get("ole-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("no object given")?;
    let items = crate::clipboard::unpack(&block)?;
    let get = |name: &str| items.iter().find(|(n, _)| n == name).map(|(_, d)| d.clone()).unwrap_or_default();
    let cdxml = String::from_utf8(get("CDXML")).map_err(|_| "the drawing is not text")?;
    let emf = get("EMF");
    #[cfg(windows)]
    return win::call(move || win::save(id, cdxml, emf));
    #[cfg(not(windows))]
    {
        let _ = (id, cdxml, emf);
        Err("Only the Windows app edits drawings in other programs.".into())
    }
}

/// The page closed the tab of a drawing being edited for Word.
#[tauri::command(async)]
pub fn ole_close(id: u32) -> Result<(), String> {
    #[cfg(windows)]
    return win::call(move || win::close(id, false));
    #[cfg(not(windows))]
    {
        let _ = id;
        Ok(())
    }
}

/// A new, empty folder for the file of an object embedded in a document, to open in its own
/// program (Insert > Object): a folder of its own in the system's temporary folder, so the
/// file keeps its name.
#[tauri::command]
pub fn ole_object_folder() -> Result<String, String> {
    crate::test_copy::refuse("Word and PowerPoint")?;
    let dir = object_folder_in(&std::env::temp_dir(), &objects_name()).map_err(|e| format!("Could not make a folder for the object: {e}"))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// Remove a folder `ole_object_folder` made, with the object's file in it, once the document's tab
/// is closed. Nothing else can be removed: only a real folder with a name object_folder_in gives.
#[tauri::command]
pub fn ole_object_folder_remove(dir: String) -> Result<(), String> {
    let dir = std::path::Path::new(&dir);
    if !is_object_folder(&std::env::temp_dir(), &objects_name(), dir) || !std::fs::symlink_metadata(dir).map_err(|e| e.to_string())?.file_type().is_dir() {
        return Err("Not a folder of an embedded object".into());
    }
    std::fs::remove_dir_all(dir).map_err(|e| e.to_string())
}

/// Kept in an object's folder whose file has changes the document could not take: tidying leaves it for longer.
const KEEP: &str = ".chemweave-keep";

/// The document could not take what was saved in the object's file, and the person was told it is in
/// this folder: it stays long enough to be fetched (KEPT_OBJECT).
#[tauri::command(async)]
pub fn ole_object_folder_keep(dir: String) -> Result<(), String> {
    keep_object_folder(&std::env::temp_dir(), &objects_name(), std::path::Path::new(&dir))
}

fn keep_object_folder(temp: &std::path::Path, name: &str, dir: &std::path::Path) -> Result<(), String> {
    if !is_object_folder(temp, name, dir) || !std::fs::symlink_metadata(dir).map_err(|e| e.to_string())?.file_type().is_dir() {
        return Err("Not a folder of an embedded object".into());
    }
    std::fs::write(dir.join(KEEP), b"").map_err(|e| e.to_string())
}

/// How long a copy of an embedded object's file that was left behind is kept once nothing has written to it.
const OLD_OBJECT: std::time::Duration = std::time::Duration::from_secs(7 * 24 * 3600);
/// How long one with changes the document could not take is (the file may be private, so not for ever).
const KEPT_OBJECT: std::time::Duration = std::time::Duration::from_secs(90 * 24 * 3600);

/// Remove the copies of embedded objects' files that were left when the app was quit with one still open:
/// they may be private. One written to in the last week stays, as its program may still have it open.
pub fn tidy_objects() {
    if !crate::test_copy::on() {
        remove_old_objects(&std::env::temp_dir(), &objects_name(), std::time::SystemTime::now());
    }
}

fn remove_old_objects(temp: &std::path::Path, name: &str, now: std::time::SystemTime) {
    let real_folder = |p: &std::path::Path| std::fs::symlink_metadata(p).is_ok_and(|m| m.file_type().is_dir());
    let all = temp.join(name);
    // (never through a link found under that name, nor a folder another user of this computer made)
    #[cfg(unix)]
    let mine = |p: &std::path::Path| {
        use std::os::unix::fs::MetadataExt;
        // (SAFETY: getuid has no preconditions and cannot fail)
        std::fs::symlink_metadata(p).is_ok_and(|m| m.uid() == unsafe { libc::getuid() })
    };
    #[cfg(not(unix))]
    let mine = |_: &std::path::Path| true;
    let places = [if real_folder(&all) && mine(&all) { std::fs::read_dir(&all).ok() } else { None }, std::fs::read_dir(temp).ok()];
    for entry in places.into_iter().flatten().flatten().flatten() {
        let dir = entry.path();
        if !is_object_folder(temp, name, &dir) || !real_folder(&dir) || !mine(&dir) {
            continue;
        }
        let keep = if std::fs::symlink_metadata(dir.join(KEEP)).is_ok() { KEPT_OBJECT } else { OLD_OBJECT };
        // (one that can't be looked at stays)
        if last_written(&dir, 8).is_ok_and(|t| now.duration_since(t).is_ok_and(|age| age > keep)) {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

/// When anything in a file or folder was last written to, looking `deep` folders down and through no links.
fn last_written(at: &std::path::Path, deep: usize) -> std::io::Result<std::time::SystemTime> {
    let m = std::fs::symlink_metadata(at)?;
    let mut newest = m.modified()?;
    if m.file_type().is_dir() {
        if deep == 0 {
            return Err(std::io::Error::other("too many folders in folders"));
        }
        for f in std::fs::read_dir(at)? {
            newest = newest.max(last_written(&f?.path(), deep - 1)?);
        }
    }
    Ok(newest)
}

/// Whether `dir` is a place object_folder_in puts an object in: a folder directly inside `name`, or,
/// where something else had that name, one in `temp` itself named `name` and 32 random digits.
fn is_object_folder(temp: &std::path::Path, name: &str, dir: &std::path::Path) -> bool {
    let hex = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit());
    let Some(own) = dir.file_name().and_then(|n| n.to_str()) else { return false };
    if dir.parent() == Some(temp.join(name).as_path()) {
        return hex(own);
    }
    dir.parent() == Some(temp) && own.strip_prefix(name).and_then(|r| r.strip_prefix(' ')).is_some_and(|r| r.len() == 32 && hex(r))
}

/// The name of the folder the objects' folders are made in. On Linux and other Unix systems the
/// temporary folder is shared by every user, so each user has their own ("Chemweave objects 1000").
fn objects_name() -> String {
    #[cfg(unix)]
    {
        // (SAFETY: getuid has no preconditions and cannot fail)
        let me = unsafe { libc::getuid() };
        format!("Chemweave objects {me}")
    }
    #[cfg(not(unix))]
    {
        "Chemweave objects".into()
    }
}

/// A new folder for one object in the folder `name` of the temporary folder `temp`. That name is the
/// same every time, so something else can be there already (a folder of another user's, a link, a
/// file): private_dir refuses it, and the object goes in a new folder with a random name instead,
/// just as private. A random name that is taken is refused too, and another one tried.
fn object_folder_in(temp: &std::path::Path, name: &str) -> std::io::Result<std::path::PathBuf> {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let dir = temp.join(name).join(format!("{stamp:x}"));
    let mut failed = match private_dir(&dir) {
        Ok(()) => return Ok(dir),
        Err(e) => e,
    };
    for _ in 0..4 {
        // (made in `temp` itself, never through a folder found there)
        let dir = temp.join(format!("{name} {:016x}{:016x}", random_part(), random_part()));
        match new_private_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) => failed = e,
        }
    }
    Err(failed)
}

/// A number no other program can guess: the standard library seeds each thread's hash keys from the
/// system's random numbers (and moves on one for each new set of keys).
fn random_part() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    std::collections::hash_map::RandomState::new().build_hasher().finish()
}

/// A new folder that only this user can open: on Linux the system's temporary folder is shared by
/// every user, so the object's file is not left readable by the others, and another user can't
/// swap the folder for one of theirs. The folder above it must be a real folder of this user's
/// (not a link, not another user's), made 0700 if this program made it earlier with a looser mode;
/// the object's own folder must not be there already. Windows and macOS give each user a temporary
/// folder of their own.
fn private_dir(dir: &std::path::Path) -> std::io::Result<()> {
    if let Some(parent) = dir.parent() {
        let mut b = std::fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            b.mode(0o700);
        }
        b.recursive(true);
        b.create(parent)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::{MetadataExt, PermissionsExt};
            let m = std::fs::symlink_metadata(parent)?;
            // (SAFETY: getuid has no preconditions and cannot fail)
            let me = unsafe { libc::getuid() };
            if !m.file_type().is_dir() || m.uid() != me {
                return Err(std::io::Error::new(std::io::ErrorKind::PermissionDenied, format!("{} belongs to another user", parent.display())));
            }
            std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))?;
        }
    }
    new_private_dir(dir)
}

/// Make one folder, only this user's to open, in a folder that is there. It fails if something is
/// there already, so a folder or link made beforehand is never used.
fn new_private_dir(dir: &std::path::Path) -> std::io::Result<()> {
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut b = std::fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        b.mode(0o700);
    }
    b.create(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

#[cfg(all(test, unix))]
mod private_dir_tests {
    use std::os::unix::fs::PermissionsExt;
    #[test]
    fn object_folder_is_only_this_users() {
        let d = super::ole_object_folder().unwrap();
        let mode = std::fs::metadata(&d).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o700);
        let parent = std::path::Path::new(&d).parent().unwrap();
        assert_eq!(std::fs::metadata(parent).unwrap().permissions().mode() & 0o777, 0o700);
        let _ = std::fs::remove_dir(&d);
    }

    #[test]
    fn copies_left_for_over_a_week_are_removed_and_nothing_else_is() {
        let temp = std::env::temp_dir().join(format!("old objects {:x}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        let day = std::time::Duration::from_secs(24 * 3600);
        for d in ["Objects/1a2b", "Objects/not one", &format!("Objects {}", "0f".repeat(16)), "Other/1a2b"] {
            std::fs::create_dir_all(temp.join(d)).unwrap();
            std::fs::write(temp.join(d).join("notes.txt"), "x").unwrap();
        }
        std::os::unix::fs::symlink(temp.join("Other/1a2b"), temp.join("Objects/3c4d")).unwrap();
        // (one with a file written lately, however far down, is still in use)
        std::fs::create_dir_all(temp.join("Objects/7a8b/parts")).unwrap();
        let late = std::fs::File::create(temp.join("Objects/7a8b/parts/notes.txt")).unwrap();
        late.set_modified(std::time::SystemTime::now() + 5 * day).unwrap();
        let left = |p: &str| temp.join(p).join("notes.txt").exists();
        let now = std::time::SystemTime::now();
        super::remove_old_objects(&temp, "Objects", now + 6 * day);
        assert!(left("Objects/1a2b"));
        // (one whose changes the document couldn't take, and the person was told are there)
        std::fs::create_dir_all(temp.join("Objects/9c0d")).unwrap();
        std::fs::write(temp.join("Objects/9c0d/notes.txt"), "x").unwrap();
        super::keep_object_folder(&temp, "Objects", &temp.join("Objects/9c0d")).unwrap();
        assert!(super::keep_object_folder(&temp, "Objects", &temp.join("Other/1a2b")).is_err());
        super::remove_old_objects(&temp, "Objects", now + 8 * day);
        assert!(left("Objects/9c0d"));
        assert!(!temp.join("Objects/1a2b").exists());
        assert!(!temp.join(format!("Objects {}", "0f".repeat(16))).exists());
        assert!(temp.join("Objects/7a8b/parts/notes.txt").exists());
        assert!(left("Objects/not one") && left("Other/1a2b"));
        super::remove_old_objects(&temp, "Objects", now + 89 * day);
        assert!(left("Objects/9c0d"));
        super::remove_old_objects(&temp, "Objects", now + 92 * day);
        assert!(!temp.join("Objects/9c0d").exists());
        // (a folder of that name that is a link is not looked in)
        std::fs::create_dir_all(temp.join("Far/5e6f")).unwrap();
        std::os::unix::fs::symlink(temp.join("Far"), temp.join("Linked")).unwrap();
        super::remove_old_objects(&temp, "Linked", now + 8 * day);
        assert!(temp.join("Far/5e6f").exists());
        std::fs::remove_dir_all(&temp).unwrap();
    }

    #[test]
    fn an_object_folder_is_removed_and_nothing_else_is() {
        let d = super::ole_object_folder().unwrap();
        let p = std::path::Path::new(&d);
        std::fs::write(p.join("notes.txt"), "x").unwrap();
        super::ole_object_folder_remove(d.clone()).unwrap();
        assert!(!p.exists());
        // not the folder they are all in, one outside it, or a way back out of it
        let parent = p.parent().unwrap();
        let other = std::env::temp_dir().join(format!("abc{:x}", std::process::id()));
        std::fs::create_dir_all(&other).unwrap();
        for bad in [parent.to_path_buf(), other.clone(), parent.join(".."), parent.join("abc").join("..")] {
            assert!(super::ole_object_folder_remove(bad.to_string_lossy().into_owned()).is_err());
        }
        assert!(other.exists() && parent.exists());
        let _ = std::fs::remove_dir(&other);
    }

    #[test]
    fn each_user_has_a_folder_of_their_own_for_objects() {
        // (SAFETY: getuid has no preconditions and cannot fail)
        let me = unsafe { libc::getuid() };
        let d = super::ole_object_folder().unwrap();
        let parent = std::path::Path::new(&d).parent().unwrap();
        assert_eq!(parent.file_name().unwrap().to_string_lossy(), format!("Chemweave objects {me}"));
        let _ = std::fs::remove_dir(&d);
    }

    /// An empty folder standing in for the shared temporary folder.
    fn shared(name: &str) -> std::path::PathBuf {
        let base = std::env::temp_dir().join(format!("chemweave-objects-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();
        base
    }

    #[test]
    fn an_object_still_opens_when_its_usual_folder_is_taken() {
        use std::os::unix::fs::MetadataExt;
        let base = shared("taken");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        // what can be at that name: a link to a folder, a link to nothing, a file, and another
        // user's folder (which only root can make here, so elsewhere that part is skipped)
        std::os::unix::fs::symlink(&elsewhere, base.join("link")).unwrap();
        std::os::unix::fs::symlink(base.join("nothing"), base.join("dangling")).unwrap();
        std::fs::write(base.join("file"), b"x").unwrap();
        let mut names = vec!["link", "dangling", "file"];
        let theirs = base.join("theirs");
        std::fs::create_dir(&theirs).unwrap();
        if std::os::unix::fs::chown(&theirs, Some(12345), None).is_ok() {
            names.push("theirs");
        }
        // (SAFETY: getuid has no preconditions and cannot fail)
        let me = unsafe { libc::getuid() };
        for name in names {
            let a = super::object_folder_in(&base, name).unwrap();
            let b = super::object_folder_in(&base, name).unwrap();
            assert_ne!(a, b, "{name}");
            for d in [&a, &b] {
                // a real folder of this user's, straight in the temporary folder and closed to the others
                assert_eq!(d.parent().unwrap(), base, "{name}");
                assert!(!d.starts_with(base.join(name)), "{name}");
                let m = std::fs::symlink_metadata(d).unwrap();
                assert!(m.file_type().is_dir(), "{name}");
                assert_eq!(m.uid(), me, "{name}");
                assert_eq!(m.permissions().mode() & 0o777, 0o700, "{name}");
                // closing the document's tab may remove it, and nothing else named much like it
                assert!(super::is_object_folder(&base, name, d), "{name}");
                assert!(!super::is_object_folder(&base, "other", d), "{name}");
            }
            for no in [base.join(name), base.join(format!("{name} notes")), base.join(format!("{name} abc"))] {
                assert!(!super::is_object_folder(&base, name, &no), "{name}");
            }
        }
        // nothing was put in what was there
        assert_eq!(std::fs::read_dir(&elsewhere).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(&theirs).unwrap().count(), 0);
        assert!(!base.join("nothing").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn the_usual_folder_is_used_when_it_is_this_users() {
        let base = shared("own");
        let usual = base.join("usual");
        std::fs::create_dir(&usual).unwrap();
        std::fs::set_permissions(&usual, std::fs::Permissions::from_mode(0o755)).unwrap();
        let d = super::object_folder_in(&base, "usual").unwrap();
        assert_eq!(d.parent().unwrap(), usual);
        assert!(super::is_object_folder(&base, "usual", &d));
        // (a looser mode from an earlier version is put right)
        assert_eq!(std::fs::metadata(&usual).unwrap().permissions().mode() & 0o777, 0o700);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_folder_that_cannot_be_made_anywhere_is_an_error() {
        let base = shared("none");
        std::fs::write(base.join("not a folder"), b"x").unwrap();
        assert!(super::object_folder_in(&base.join("not a folder"), "usual").is_err());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_new_folder_never_takes_over_what_is_there() {
        let base = shared("new");
        let real = base.join("real");
        std::fs::create_dir(&real).unwrap();
        std::os::unix::fs::symlink(&real, base.join("link")).unwrap();
        for name in ["real", "link"] {
            assert!(super::new_private_dir(&base.join(name)).is_err(), "{name}");
        }
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn a_folder_made_beforehand_is_not_used() {
        let base = std::env::temp_dir().join(format!("chemweave-private-dir-test-{}", std::process::id()));
        let leaf = base.join("x");
        std::fs::create_dir_all(&leaf).unwrap();
        assert!(super::private_dir(&leaf).is_err());
        // nor a link in the place of the folder above
        let real = base.join("real");
        std::fs::create_dir_all(&real).unwrap();
        let link = base.join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        assert!(super::private_dir(&link.join("y")).is_err());
        assert!(!real.join("y").exists());
        let _ = std::fs::remove_dir_all(&base);
    }
}

/// Whether the object type is registered (Windows); always false elsewhere.
/// The program name Windows has for ChemDraw's objects (ChemDraw_x64.Document.6.0 for 64-bit
/// ChemDraw 25, ChemDraw.Document.6.0 for older and 32-bit ones), so a ChemDraw object saved here
/// names the ChemDraw this computer has: PowerPoint looks an object's program up by that name, and
/// with one it doesn't know it can't open the object (Edit greyed out). None when ChemDraw isn't installed.
#[tauri::command]
pub fn chemdraw_prog_id() -> Option<String> {
    #[cfg(windows)]
    {
        win_prog::chemdraw()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(windows)]
mod win_prog {
    use std::ffi::c_void;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, RRF_RT_REG_SZ};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// The default value of a key under HKEY_CLASSES_ROOT.
    fn default_of(key: &str) -> Option<String> {
        let k = wide(key);
        let mut buf = vec![0u16; 260];
        let mut size = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(HKEY_CLASSES_ROOT, k.as_ptr(), std::ptr::null(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as *mut c_void, &mut size) };
        if r != ERROR_SUCCESS {
            return None;
        }
        let n = (size as usize / 2).saturating_sub(1).min(buf.len());
        let s = String::from_utf16_lossy(&buf[..n]).trim_end_matches('\0').trim().to_string();
        if s.is_empty() { None } else { Some(s) }
    }

    pub fn chemdraw() -> Option<String> {
        // the names a ChemDraw that is installed answers to, 64-bit first
        for prog in ["ChemDraw_x64.Document.6.0", "ChemDraw.Document.6.0"] {
            if default_of(&format!(r"{prog}\CLSID")).is_some() {
                return Some(prog.to_string());
            }
        }
        // else the name its class says
        default_of(r"CLSID\{41BA6D21-A02E-11CE-8FD9-0020AFD1F20C}\ProgID")
    }
}

#[tauri::command]
pub fn ole_registered() -> bool {
    #[cfg(windows)]
    {
        win::registered()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Register the object type with Windows, pointing at this copy of the app, or take it away.
#[tauri::command]
pub fn ole_register(on: bool) -> Result<(), String> {
    crate::test_copy::refuse("Word")?;
    #[cfg(windows)]
    {
        if on {
            win::register()
        } else {
            win::unregister();
            Ok(())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = on;
        Err("Only the Windows app puts editable drawings in other programs.".into())
    }
}

/// At start, when the object type is registered: point it at this copy of the app again (an update
/// or a move may have changed where it is), unless it is another copy's to keep (`takes_registration`).
#[tauri::command]
pub fn ole_refresh() -> Result<(), String> {
    crate::test_copy::refuse("Word")?;
    #[cfg(windows)]
    {
        win::refresh()
    }
    #[cfg(not(windows))]
    {
        Ok(())
    }
}

/// The program a LocalServer32 command line starts (`"C:\...\Chemweave.exe" /x`): what is in the
/// quotes, or, when it has none, all up to the ".exe" that ends a word (`C:\...\Chemweave.exe -Embedding`).
#[cfg_attr(not(windows), allow(dead_code))]
fn server_exe(command: &str) -> &str {
    let c = command.trim();
    match c.strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or(rest),
        None => {
            // (capitals changed in ASCII only, so the places are the same in both)
            let lower = c.to_ascii_lowercase();
            let end = lower.match_indices(".exe").map(|(i, m)| i + m.len()).find(|&i| c[i..].chars().next().is_none_or(char::is_whitespace));
            &c[..end.unwrap_or(c.len())]
        }
    }
}

/// Whether the copy of the app at `exe` writes itself into the registration at start. An installed
/// copy always does. A portable copy leaves the computer as it is: it does so only when the
/// registration (`command`, its LocalServer32) is its own already, or names a program that is no
/// longer there (this copy before its folder was moved, or an app since removed), never when it is
/// the installed app's: Word could not open a drawing once the portable copy's drive was unplugged.
#[cfg_attr(not(windows), allow(dead_code))]
fn takes_registration(portable: bool, command: Option<&str>, exe: &str, is_there: impl Fn(&str) -> bool) -> bool {
    if !portable {
        return true;
    }
    let Some(theirs) = command.map(server_exe).filter(|t| !t.is_empty()) else { return false };
    // (Windows reads a path the same in capitals, and with either slash)
    let same = |p: &str| p.replace('/', "\\").to_lowercase();
    same(theirs) == same(exe) || !is_there(theirs)
}

/// At start (Windows): run the object server, so Word can reach this app whether or not it
/// started the app itself.
pub fn start(app: &tauri::AppHandle) {
    #[cfg(windows)]
    win::start(app.clone());
    #[cfg(not(windows))]
    let _ = app;
}

/// Hand an edit to the page now if it is listening, or keep it until it asks.
#[cfg_attr(not(windows), allow(dead_code))]
fn hand_over(app: &tauri::AppHandle, edit: Edit) {
    use tauri::{Emitter, Manager};
    if let Some(w) = app.get_webview_window("main") {
        #[cfg(desktop)]
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let mut w = WAITING.lock().unwrap();
    if w.0 {
        drop(w);
        let _ = app.emit("ole-edit", edit);
    } else {
        w.1.push(edit);
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::{hand_over, Edit};
    use crate::ole_pres;
    use crate::file_types::win::{delete_tree, exists, read_string, set_string};
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;
    use std::mem::ManuallyDrop;
    use std::sync::mpsc::{channel, Receiver, Sender};
    use std::sync::{Mutex, OnceLock};
    use tauri::Emitter;
    use windows::core::{implement, w, ComObject, IUnknown, IUnknownImpl, Interface, Ref, BOOL, GUID, HRESULT, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{
        GlobalFree, CLASS_E_NOAGGREGATION, DV_E_DVASPECT, DV_E_FORMATETC, E_FAIL, E_NOTIMPL, E_OUTOFMEMORY, HGLOBAL, HWND, LPARAM, LRESULT, OLE_E_BLANK,
        OLE_E_NOCONNECTION, POINTL, RECT, SIZE, S_FALSE, S_OK, WPARAM,
    };
    use windows::Win32::Graphics::Gdi::{DeleteEnhMetaFile, DeleteMetaFile, GetDC, GetEnhMetaFileBits, GetWinMetaFileBits, ReleaseDC, SetEnhMetaFileBits, SetMetaFileBitsEx, LOGPALETTE, MM_ANISOTROPIC};
    use windows::Win32::System::Com::StructuredStorage::{
        CreateILockBytesOnHGlobal, GetHGlobalFromILockBytes, IPersistStorage, IPersistStorage_Impl, IStorage, ReadClassStg,
        StgCreateDocfileOnILockBytes, StgOpenStorageOnILockBytes, WriteClassStg, WriteFmtUserTypeStg,
    };
    use windows::Win32::System::Com::{
        CoDisconnectObject, CoRegisterClassObject, CreateDataAdviseHolder, IAdviseSink, IClassFactory, IClassFactory_Impl, IDataAdviseHolder,
        IDataObject, IDataObject_Impl, IEnumFORMATETC, IEnumSTATDATA, IMoniker, IPersist_Impl, IStream, CLSCTX_LOCAL_SERVER, DVASPECT,
        DVASPECT_CONTENT, FORMATETC, REGCLS_MULTIPLEUSE, STGMEDIUM, STGMEDIUM_0, STGM_CREATE, STGM_DIRECT, STGM_READ, STGM_READWRITE,
        STGM_SHARE_EXCLUSIVE, STGM_WRITE, TYMED_ENHMF, TYMED_HGLOBAL, TYMED_MFPICT,
    };
    use windows::Win32::System::DataExchange::{RegisterClipboardFormatW, SetWinMetaFileBits, METAFILEPICT};
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::System::Ole::{
        CreateOleAdviseHolder, IEnumOLEVERB, IOleAdviseHolder, IOleClientSite, IOleObject, IOleObject_Impl, OleInitialize, OleRegEnumFormatEtc,
        OleRegEnumVerbs, OleRegGetMiscStatus, OleRegGetUserType, CF_ENHMETAFILE, CF_METAFILEPICT, OBJECTDESCRIPTOR, OLECLOSE,
        OLECLOSE_NOSAVE, OLEGETMONIKER, OLEIVERB_HIDE, OLEMISC, OLEWHICHMK, USERCLASSTYPE,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, PostMessageW, RegisterClassW, TranslateMessage, HWND_MESSAGE, MSG, WINDOW_EX_STYLE,
        WINDOW_STYLE, WM_APP, WNDCLASSW,
    };

    /// The object type's class id: made for this app, used nowhere else.
    pub const CLSID: GUID = GUID::from_u128(0x171931c4_e8b6_4d52_a649_5d43133b5231);
    const CLSID_TEXT: &str = "{171931C4-E8B6-4D52-A649-5D43133B5231}";
    const PROG_ID: &str = "ChemIllustrator.Drawing";
    const NAME: &str = "Chemweave Drawing";
    /// The clipboard format (and stream) the drawing travels in.
    const CDXML_FORMAT: &str = "Chem Illustrator CDXML";
    const STREAM: PCWSTR = w!("CDXML");

    fn cf_cdxml() -> u16 {
        unsafe { RegisterClipboardFormatW(w!("Chem Illustrator CDXML")) as u16 }
    }

    // ---- registration ----

    fn class_key() -> String {
        format!(r"Software\Classes\CLSID\{CLSID_TEXT}")
    }

    pub fn registered() -> bool {
        exists(&format!(r"{}\LocalServer32", class_key()), None)
    }

    pub fn refresh() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| format!("Could not find the app: {e}"))?;
        let command = read_string(&format!(r"{}\LocalServer32", class_key()), None);
        // (one that can't be looked at, not merely missing, is left alone)
        let there = |p: &str| std::path::Path::new(p).try_exists().unwrap_or(true);
        if super::takes_registration(crate::portable::is_portable(), command.as_deref(), &exe.to_string_lossy(), there) {
            register()?;
        }
        Ok(())
    }

    pub fn register() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| format!("Could not find the app: {e}"))?;
        let exe = exe.to_string_lossy();
        let c = class_key();
        let versioned = format!("{PROG_ID}.1");
        set_string(&c, None, NAME)?;
        set_string(&format!(r"{c}\LocalServer32"), None, &format!("\"{exe}\""))?;
        // Windows' own handler draws the object from its saved picture while the app isn't running
        set_string(&format!(r"{c}\InprocHandler32"), None, "ole32.dll")?;
        set_string(&format!(r"{c}\ProgID"), None, &versioned)?;
        set_string(&format!(r"{c}\VersionIndependentProgID"), None, PROG_ID)?;
        set_string(&format!(r"{c}\Insertable"), None, "")?;
        set_string(&format!(r"{c}\DefaultIcon"), None, &format!("\"{exe}\",0"))?;
        set_string(&format!(r"{c}\AuxUserType\2"), None, "Chemweave")?;
        set_string(&format!(r"{c}\AuxUserType\3"), None, "Chemweave")?;
        // 16: no links into part of a drawing; 512: draws the same on any printer or screen
        set_string(&format!(r"{c}\MiscStatus"), None, "528")?;
        // menu text, menu flags, verb flags (2: shown on the container's menu)
        set_string(&format!(r"{c}\Verb\0"), None, "&Edit,0,2")?;
        set_string(&format!(r"{c}\Verb\1"), None, "&Open,0,2")?;
        // format, aspect (1: content), medium (1 memory, 32 metafile, 64 enhanced metafile), direction (1 get, 3 get and set)
        set_string(&format!(r"{c}\DataFormats\DefaultFile"), None, CDXML_FORMAT)?;
        set_string(&format!(r"{c}\DataFormats\GetSet\0"), None, &format!("{CDXML_FORMAT},1,1,1"))?;
        set_string(&format!(r"{c}\DataFormats\GetSet\1"), None, "14,1,64,1")?;
        set_string(&format!(r"{c}\DataFormats\GetSet\2"), None, "3,1,32,1")?;
        for id in [PROG_ID, versioned.as_str()] {
            let k = format!(r"Software\Classes\{id}");
            set_string(&k, None, NAME)?;
            set_string(&format!(r"{k}\CLSID"), None, CLSID_TEXT)?;
            set_string(&format!(r"{k}\Insertable"), None, "")?;
        }
        set_string(&format!(r"Software\Classes\{PROG_ID}\CurVer"), None, &versioned)?;
        Ok(())
    }

    pub fn unregister() {
        delete_tree(&class_key());
        delete_tree(&format!(r"Software\Classes\{PROG_ID}"));
        delete_tree(&format!(r"Software\Classes\{PROG_ID}.1"));
    }

    // ---- the object thread ----

    type Job = Box<dyn FnOnce() + Send>;
    const WAKE: u32 = WM_APP + 0x31;
    /// The object thread's message-only window (as a number: a window handle can't cross threads in
    /// Rust's types) and the queue of jobs for it.
    static THREAD: OnceLock<(isize, Mutex<Sender<Job>>)> = OnceLock::new();
    static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

    thread_local! {
        /// The object thread's end of the job queue, read by its window when woken.
        static JOBS: RefCell<Option<Receiver<Job>>> = const { RefCell::new(None) };
        /// Whether a job is running on the object thread now.
        static RUNNING: Cell<bool> = const { Cell::new(false) };
    }

    /// The object thread's window: a wake runs the jobs waiting. A message to a window, unlike a thread
    /// message, is still delivered while COM or a dialog runs its own message loop on the thread (one
    /// with no window is dropped there, and the caller waited its full minute; coordinators #180).
    unsafe extern "system" fn wake_proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        if msg == WAKE {
            // A wake that arrives while a job waits in COM's or a dialog's own message loop leaves the
            // queue alone: the running job's loop below takes the next jobs once it is done, so jobs
            // never run inside one another (they share the open drawings).
            if RUNNING.with(|r| r.replace(true)) {
                return LRESULT(0);
            }
            while let Some(job) = JOBS.with(|j| j.borrow().as_ref().and_then(|rx| rx.try_recv().ok())) {
                // (a panic must not unwind into Windows, which calls this window procedure)
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job));
            }
            RUNNING.with(|r| r.set(false));
            return LRESULT(0);
        }
        unsafe { DefWindowProcW(hwnd, msg, w, l) }
    }

    pub fn start(app: tauri::AppHandle) {
        let _ = APP.set(app);
        let (tx, rx) = channel::<Job>();
        let (ready_tx, ready_rx) = channel::<isize>();
        std::thread::Builder::new()
            .name("embedded drawings".into())
            .spawn(move || unsafe {
                let _ = OleInitialize(None);
                JOBS.with(|j| *j.borrow_mut() = Some(rx));
                let instance = GetModuleHandleW(None).map(|m| m.into()).unwrap_or_default();
                let class = w!("ChemweaveEmbeddedDrawings");
                let wc = WNDCLASSW { lpfnWndProc: Some(wake_proc), hInstance: instance, lpszClassName: class, ..Default::default() };
                let _ = RegisterClassW(&wc);
                let hwnd = CreateWindowExW(WINDOW_EX_STYLE(0), class, PCWSTR::null(), WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, Some(instance), None);
                let Ok(hwnd) = hwnd else {
                    let _ = ready_tx.send(0);
                    return;
                };
                let factory: IClassFactory = Factory.into();
                let registered = CoRegisterClassObject(&CLSID, &factory, CLSCTX_LOCAL_SERVER, REGCLS_MULTIPLEUSE).is_ok();
                let _ = ready_tx.send(if registered { hwnd.0 as isize } else { 0 });
                if !registered {
                    return;
                }
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            })
            .ok();
        if let Ok(hwnd) = ready_rx.recv() {
            if hwnd != 0 {
                let _ = THREAD.set((hwnd, Mutex::new(tx)));
            }
        }
    }

    /// Run `job` on the object thread and wait for its answer.
    pub fn call(job: impl FnOnce() -> Result<(), String> + Send + 'static) -> Result<(), String> {
        let (hwnd, tx) = THREAD.get().ok_or("Editing drawings for other programs isn't running.")?;
        let (done_tx, done_rx) = channel();
        // A job still runs when its caller stopped waiting (the other program was busy past the
        // minute): the only jobs are a save and a close, and both must still happen (a close
        // skipped would leave the drawing open in the other program with its tab already gone).
        tx.lock()
            .unwrap_or_else(|e| e.into_inner())
            .send(Box::new(move || {
                let answer = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job))
                    .unwrap_or_else(|_| Err("Editing the drawing failed.".to_string()));
                let _ = done_tx.send(answer);
            }))
            .map_err(|_| "Editing drawings for other programs has stopped.")?;
        unsafe { PostMessageW(Some(HWND(*hwnd as *mut core::ffi::c_void)), WAKE, WPARAM(0), LPARAM(0)) }.map_err(|e| e.to_string())?;
        done_rx
            .recv_timeout(std::time::Duration::from_secs(60))
            .map_err(|_| "The other program did not answer.".to_string())?
    }

    thread_local! {
        /// Drawings open for editing, by number.
        static OPEN: RefCell<HashMap<u32, ComObject<Embedded>>> = RefCell::new(HashMap::new());
        static NEXT: Cell<u32> = const { Cell::new(1) };
    }

    // ---- the class factory ----

    // (not agile: Word's calls come through this thread's message loop, see the top of the file)
    #[implement(IClassFactory, Agile = false)]
    struct Factory;

    impl IClassFactory_Impl for Factory_Impl {
        fn CreateInstance(&self, outer: Ref<IUnknown>, riid: *const GUID, ppv: *mut *mut core::ffi::c_void) -> windows::core::Result<()> {
            unsafe { *ppv = std::ptr::null_mut() };
            if outer.is_some() {
                return Err(CLASS_E_NOAGGREGATION.into());
            }
            let obj = ComObject::new(Embedded::default());
            let unk: IUnknown = obj.to_interface();
            unsafe { unk.query(riid, ppv).ok() }
        }

        fn LockServer(&self, _lock: BOOL) -> windows::core::Result<()> {
            Ok(())
        }
    }

    // ---- one embedded drawing ----

    #[derive(Default)]
    struct State {
        cdxml: String,
        emf: Vec<u8>,
        /// the size saved with the picture, for a picture that could not be read back
        size: Option<SIZE>,
        site: Option<IOleClientSite>,
        advise: Option<IOleAdviseHolder>,
        data_advise: Option<IDataAdviseHolder>,
        app: String,
        doc: String,
        /// its number while it is open in a tab
        open: Option<u32>,
        dirty: bool,
    }

    // (not agile, as Factory: every call runs on the object thread, which keeps OPEN, so `s` is
    // never touched from two threads)
    #[implement(IOleObject, IDataObject, IPersistStorage, Agile = false)]
    #[derive(Default)]
    struct Embedded {
        s: RefCell<State>,
    }

    fn text(p: &PCWSTR) -> String {
        if p.is_null() {
            String::new()
        } else {
            unsafe { p.to_string() }.unwrap_or_default()
        }
    }

    /// The picture's size in hundredths of a millimetre, from the EMF header's frame.
    fn extent(emf: &[u8]) -> Option<SIZE> {
        ole_pres::emf_size(emf).map(|(cx, cy)| SIZE { cx, cy })
    }

    /// The size a new, empty drawing answers with until it is saved (Insert > Object): 5 cm by
    /// 2.5 cm, in hundredths of a millimetre. A container asks before it shows the object and
    /// gives up on one with no size; the first save sends the drawing's own.
    const NEW_SIZE: SIZE = SIZE { cx: 5000, cy: 2500 };

    /// A new, empty drawing's picture: blank, NEW_SIZE, so GetExtent, GetData and the picture the
    /// document saves with it all agree until the first save here sends the drawing's own.
    fn blank_picture() -> Vec<u8> {
        ole_pres::blank_emf(NEW_SIZE.cx, NEW_SIZE.cy)
    }

    /// An old-style metafile (WMF) made by Windows from the EMF, for programs that want one and
    /// for the picture saved with the object. Windows keeps the EMF itself inside it as comments,
    /// so it comes back whole (`emf_of`). It needs a reference device, the screen's: with none
    /// the conversion can fail (coordinators #180).
    fn wmf_of(emf: &[u8]) -> Option<Vec<u8>> {
        unsafe {
            let h = SetEnhMetaFileBits(emf);
            if h.is_invalid() {
                return None;
            }
            let screen = GetDC(None);
            if screen.is_invalid() {
                let _ = DeleteEnhMetaFile(Some(h));
                return None;
            }
            let n = GetWinMetaFileBits(h, None, MM_ANISOTROPIC.0, screen);
            let mut bits = vec![0u8; n as usize];
            let got = if n > 0 { GetWinMetaFileBits(h, Some(&mut bits), MM_ANISOTROPIC.0, screen) } else { 0 };
            let _ = ReleaseDC(None, screen);
            let _ = DeleteEnhMetaFile(Some(h));
            (got > 0).then(|| {
                bits.truncate(got as usize);
                bits
            })
        }
    }

    /// The EMF back from a picture saved with an object: an EMF as it is, or one Windows makes from
    /// a WMF (the original, when the WMF was made from one).
    fn emf_of(data: &[u8], size: SIZE) -> Option<Vec<u8>> {
        if ole_pres::is_emf(data) {
            return Some(data.to_vec());
        }
        unsafe {
            let pict = METAFILEPICT { mm: MM_ANISOTROPIC.0, xExt: size.cx, yExt: size.cy, hMF: Default::default() };
            let screen = GetDC(None);
            let h = SetWinMetaFileBits(data, (!screen.is_invalid()).then_some(screen), Some(&pict));
            if !screen.is_invalid() {
                let _ = ReleaseDC(None, screen);
            }
            if h.is_invalid() {
                return None;
            }
            let n = GetEnhMetaFileBits(h, None);
            let mut bits = vec![0u8; n as usize];
            let got = if n > 0 { GetEnhMetaFileBits(h, Some(&mut bits)) } else { 0 };
            let _ = DeleteEnhMetaFile(Some(h));
            (got > 0).then(|| {
                bits.truncate(got as usize);
                bits
            })
        }
    }

    /// The picture saved with an object (its first presentation stream), and its size.
    fn read_picture(stg: &IStorage) -> Option<(Vec<u8>, SIZE)> {
        let name = wide(ole_pres::PRES_STREAM);
        let stream: IStream = unsafe { stg.OpenStream(PCWSTR(name.as_ptr()), None, STGM_READ | STGM_SHARE_EXCLUSIVE, 0) }.ok()?;
        let bytes = read_all(&stream).ok()?;
        let p = ole_pres::read_presentation(&bytes)?;
        let size = SIZE { cx: p.width, cy: p.height };
        if ![ole_pres::CF_METAFILEPICT, ole_pres::CF_ENHMETAFILE].contains(&p.format) {
            return None;
        }
        Some((emf_of(p.data, size).unwrap_or_default(), size))
    }

    fn global(bytes: &[u8]) -> windows::core::Result<HGLOBAL> {
        unsafe {
            let h = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1))?;
            let p = GlobalLock(h) as *mut u8;
            if p.is_null() {
                return Err(E_OUTOFMEMORY.into());
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
            let _ = GlobalUnlock(h);
            Ok(h)
        }
    }

    fn read_stream(stg: &IStorage) -> windows::core::Result<String> {
        let stream: IStream = unsafe { stg.OpenStream(STREAM, None, STGM_READ | STGM_SHARE_EXCLUSIVE, 0)? };
        Ok(String::from_utf8_lossy(&read_all(&stream)?).into_owned())
    }

    fn read_all(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        let mut out = Vec::new();
        let mut buf = vec![0u8; 65536];
        loop {
            let mut got = 0u32;
            unsafe { stream.Read(buf.as_mut_ptr() as _, buf.len() as u32, Some(&mut got)).ok()? };
            if got == 0 {
                break;
            }
            out.extend_from_slice(&buf[..got as usize]);
            // (a document's bytes: a stream longer than any drawing is not read on without end)
            if out.len() > ole_pres::MAX_STREAM {
                return Err(E_OUTOFMEMORY.into());
            }
        }
        Ok(out)
    }

    /// The drawing (and the size of its picture, when it has one) in an object's storage. The size
    /// is only a help for opening it before its picture is read (Load), so a size that can't be
    /// written does not stop the drawing being saved.
    fn write_storage(stg: &IStorage, cdxml: &str, size: Option<SIZE>) -> windows::core::Result<()> {
        unsafe {
            let stream = stg.CreateStream(STREAM, STGM_CREATE | STGM_WRITE | STGM_SHARE_EXCLUSIVE, 0, 0)?;
            write_all(&stream, cdxml.as_bytes())?;
            if let Some(size) = size {
                let name = wide(ole_pres::SIZE_STREAM);
                let _ = stg
                    .CreateStream(PCWSTR(name.as_ptr()), STGM_CREATE | STGM_WRITE | STGM_SHARE_EXCLUSIVE, 0, 0)
                    .and_then(|stream| write_all(&stream, &ole_pres::size_bytes(size.cx, size.cy)));
            }
            WriteClassStg(stg, &CLSID)?;
            let name: Vec<u16> = NAME.encode_utf16().chain(std::iter::once(0)).collect();
            WriteFmtUserTypeStg(stg, cf_cdxml(), PCWSTR(name.as_ptr()))?;
        }
        Ok(())
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// The size kept beside the drawing (ole_pres::SIZE_STREAM), if any.
    fn read_size(stg: &IStorage) -> Option<SIZE> {
        let name = wide(ole_pres::SIZE_STREAM);
        let stream: IStream = unsafe { stg.OpenStream(PCWSTR(name.as_ptr()), None, STGM_READ | STGM_SHARE_EXCLUSIVE, 0) }.ok()?;
        // (eight bytes are all it holds: no more is read of it)
        ole_pres::read_size(&read_at_most(&stream, 8).ok()?).map(|(cx, cy)| SIZE { cx, cy })
    }

    /// Up to `max` bytes from the start of a stream (fewer when it is shorter).
    fn read_at_most(stream: &IStream, max: usize) -> windows::core::Result<Vec<u8>> {
        let mut out = vec![0u8; max];
        let mut have = 0usize;
        while have < max {
            let mut got = 0u32;
            unsafe { stream.Read(out[have..].as_mut_ptr() as _, (max - have) as u32, Some(&mut got)).ok()? };
            if got == 0 {
                break;
            }
            have += got as usize;
        }
        out.truncate(have);
        Ok(out)
    }

    fn write_all(stream: &IStream, bytes: &[u8]) -> windows::core::Result<()> {
        // (no more than Load reads back: a drawing saved that could not be opened again is refused)
        if !ole_pres::fits_in_stream(bytes.len()) {
            return Err(E_OUTOFMEMORY.into());
        }
        let mut put = 0u32;
        unsafe { stream.Write(bytes.as_ptr() as _, bytes.len() as u32, Some(&mut put)).ok()? };
        if put as usize != bytes.len() {
            return Err(E_FAIL.into());
        }
        Ok(())
    }

    /// The picture saved with an object, as an old-style metafile (the presentation every
    /// container reads, [MS-OLEDS] 2.3.4), in the first presentation stream. Only for an object
    /// this app writes whole (the clipboard's): in a document, Windows' own handler keeps the
    /// presentation streams itself and writes them after the drawing, from the picture this
    /// object hands it.
    fn write_picture(stg: &IStorage, emf: &[u8]) -> windows::core::Result<()> {
        let size = extent(emf).ok_or_else(|| windows::core::Error::from(OLE_E_BLANK))?;
        let wmf = wmf_of(emf).ok_or_else(|| windows::core::Error::from(E_FAIL))?;
        let name = wide(ole_pres::PRES_STREAM);
        unsafe {
            let stream = stg.CreateStream(PCWSTR(name.as_ptr()), STGM_CREATE | STGM_WRITE | STGM_SHARE_EXCLUSIVE, 0, 0)?;
            write_all(&stream, &ole_pres::presentation(ole_pres::CF_METAFILEPICT, size.cx, size.cy, &wmf))
        }
    }

    impl Embedded_Impl {
        fn advise_holder(&self) -> windows::core::Result<IOleAdviseHolder> {
            let mut s = self.s.borrow_mut();
            if s.advise.is_none() {
                s.advise = Some(unsafe { CreateOleAdviseHolder()? });
            }
            Ok(s.advise.clone().unwrap())
        }

        fn data_holder(&self) -> windows::core::Result<IDataAdviseHolder> {
            let mut s = self.s.borrow_mut();
            if s.data_advise.is_none() {
                s.data_advise = Some(unsafe { CreateDataAdviseHolder()? });
            }
            Ok(s.data_advise.clone().unwrap())
        }

        /// Open the drawing in a tab (or bring its tab forward).
        fn show(&self) -> windows::core::Result<()> {
            let (id, edit) = {
                let mut s = self.s.borrow_mut();
                match s.open {
                    Some(id) => (id, None),
                    None => {
                        let id = NEXT.with(|n| {
                            let id = n.get();
                            n.set(id + 1);
                            id
                        });
                        s.open = Some(id);
                        (id, Some(Edit { id, cdxml: s.cdxml.clone(), app: s.app.clone(), doc: s.doc.clone(), unsaved: false }))
                    }
                }
            };
            if let Some(edit) = edit {
                OPEN.with(|o| o.borrow_mut().insert(id, self.to_object()));
                if let Some(app) = APP.get() {
                    hand_over(app, edit);
                }
            } else if let Some(app) = APP.get() {
                let _ = app.emit("ole-show", id);
            }
            let site = self.s.borrow().site.clone();
            if let Some(site) = site {
                unsafe {
                    let _ = site.ShowObject();
                    let _ = site.OnShowWindow(true);
                }
            }
            Ok(())
        }
    }

    /// Put a saved drawing back in its document.
    pub fn save(id: u32, cdxml: String, emf: Vec<u8>) -> Result<(), String> {
        let obj = OPEN.with(|o| o.borrow().get(&id).cloned()).ok_or("This drawing is no longer open in the other program.")?;
        // (one too large for the document to give back when it is opened again is not put in it)
        if !ole_pres::fits_in_stream(cdxml.len()) {
            return Err(ole_pres::TOO_LARGE.into());
        }
        {
            let mut s = obj.s.borrow_mut();
            s.cdxml = cdxml;
            // (a drawing emptied before its save has no picture: a blank one, not the picture from before)
            s.emf = ole_pres::saved_picture(emf, blank_picture);
            s.dirty = true;
        }
        let (site, data, advise) = {
            let s = obj.s.borrow();
            (s.site.clone(), s.data_advise.clone(), s.advise.clone())
        };
        let me: IDataObject = obj.to_interface();
        unsafe {
            // the document's picture first, then the drawing itself
            if let Some(d) = data {
                let _ = d.SendOnDataChange(&me, None, 0);
            }
            let site = site.ok_or("The other program has let go of this drawing.")?;
            site.SaveObject().map_err(|e| format!("The other program did not take the drawing: {}", e.message()))?;
            if let Some(a) = advise {
                let _ = a.SendOnSave();
            }
        }
        Ok(())
    }

    /// Hand every open drawing to the page once more (a new page, which has none of them).
    pub fn hand_over_again() -> Result<(), String> {
        let open: Vec<Edit> = OPEN.with(|o| {
            o.borrow().iter().map(|(&id, obj)| {
                let s = obj.s.borrow();
                Edit { id, cdxml: s.cdxml.clone(), app: s.app.clone(), doc: s.doc.clone(), unsaved: s.dirty }
            }).collect()
        });
        if let Some(app) = APP.get() {
            for edit in open {
                hand_over(app, edit);
            }
        }
        Ok(())
    }

    /// The drawing's tab closed (`from_container`: the other program closed it).
    pub fn close(id: u32, from_container: bool) -> Result<(), String> {
        // (closed while the page was being loaded again: the new page isn't given it)
        super::forget_waiting(id);
        let Some(obj) = OPEN.with(|o| o.borrow_mut().remove(&id)) else { return Ok(()) };
        let (site, advise) = {
            let mut s = obj.s.borrow_mut();
            s.open = None;
            (s.site.clone(), s.advise.clone())
        };
        if from_container {
            if let Some(app) = APP.get() {
                let _ = app.emit("ole-closed", id);
            }
        }
        unsafe {
            if let Some(site) = site {
                let _ = site.OnShowWindow(false);
            }
            if let Some(a) = advise {
                let _ = a.SendOnClose();
            }
            // closed here: cut Word's link to it (Word lets go of it itself when it closes it)
            if !from_container {
                let unk: IUnknown = obj.to_interface();
                let _ = CoDisconnectObject(&unk, None);
            }
        }
        Ok(())
    }

    impl IOleObject_Impl for Embedded_Impl {
        fn SetClientSite(&self, site: Ref<IOleClientSite>) -> windows::core::Result<()> {
            self.s.borrow_mut().site = site.cloned();
            Ok(())
        }
        fn GetClientSite(&self) -> windows::core::Result<IOleClientSite> {
            self.s.borrow().site.clone().ok_or_else(|| E_FAIL.into())
        }
        fn SetHostNames(&self, app: &PCWSTR, doc: &PCWSTR) -> windows::core::Result<()> {
            let mut s = self.s.borrow_mut();
            s.app = text(app);
            // (Word names the document by its full path, PowerPoint by its name: the tab shows the name)
            s.doc = ole_pres::document_name(&text(doc));
            Ok(())
        }
        fn Close(&self, option: &OLECLOSE) -> windows::core::Result<()> {
            let (id, dirty, site) = {
                let s = self.s.borrow();
                (s.open, s.dirty, s.site.clone())
            };
            if dirty && *option != OLECLOSE_NOSAVE {
                if let Some(site) = site {
                    let _ = unsafe { site.SaveObject() };
                }
            }
            if let Some(id) = id {
                let _ = close(id, true);
            }
            Ok(())
        }
        fn SetMoniker(&self, _which: &OLEWHICHMK, _mk: Ref<IMoniker>) -> windows::core::Result<()> {
            Ok(())
        }
        fn GetMoniker(&self, _assign: &OLEGETMONIKER, _which: &OLEWHICHMK) -> windows::core::Result<IMoniker> {
            Err(E_NOTIMPL.into())
        }
        fn InitFromData(&self, _data: Ref<IDataObject>, _creation: BOOL, _reserved: u32) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn GetClipboardData(&self, _reserved: u32) -> windows::core::Result<IDataObject> {
            Err(E_NOTIMPL.into())
        }
        fn DoVerb(&self, verb: i32, _msg: *const MSG, _site: Ref<IOleClientSite>, _lindex: i32, _parent: HWND, _rect: *const RECT) -> windows::core::Result<()> {
            if verb == OLEIVERB_HIDE.0 {
                return Ok(());
            }
            // Edit, Open, Show and the primary verb all open the drawing here
            self.show()
        }
        fn EnumVerbs(&self) -> windows::core::Result<IEnumOLEVERB> {
            unsafe { OleRegEnumVerbs(&CLSID) }
        }
        fn Update(&self) -> windows::core::Result<()> {
            Ok(())
        }
        fn IsUpToDate(&self) -> windows::core::Result<()> {
            Ok(())
        }
        fn GetUserClassID(&self) -> windows::core::Result<GUID> {
            Ok(CLSID)
        }
        fn GetUserType(&self, form: &USERCLASSTYPE) -> windows::core::Result<PWSTR> {
            unsafe { OleRegGetUserType(&CLSID, *form) }
        }
        fn SetExtent(&self, _aspect: DVASPECT, _size: *const SIZE) -> windows::core::Result<()> {
            // the drawing keeps its own size; the document scales the picture
            Err(E_FAIL.into())
        }
        fn GetExtent(&self, aspect: DVASPECT) -> windows::core::Result<SIZE> {
            if aspect != DVASPECT_CONTENT {
                return Err(DV_E_DVASPECT.into());
            }
            let s = self.s.borrow();
            // the picture's own size, else the size saved with it, else a new drawing's
            match extent(&s.emf).or(s.size) {
                Some(size) => Ok(size),
                None if s.cdxml.trim().is_empty() => Ok(NEW_SIZE),
                None => Err(OLE_E_BLANK.into()),
            }
        }
        fn Advise(&self, sink: Ref<IAdviseSink>) -> windows::core::Result<u32> {
            let h = self.advise_holder()?;
            unsafe { h.Advise(sink.as_ref()) }
        }
        fn Unadvise(&self, connection: u32) -> windows::core::Result<()> {
            let h = self.s.borrow().advise.clone().ok_or_else(|| windows::core::Error::from(OLE_E_NOCONNECTION))?;
            unsafe { h.Unadvise(connection) }
        }
        fn EnumAdvise(&self) -> windows::core::Result<IEnumSTATDATA> {
            let h = self.advise_holder()?;
            unsafe { h.EnumAdvise() }
        }
        fn GetMiscStatus(&self, aspect: DVASPECT) -> windows::core::Result<OLEMISC> {
            unsafe { OleRegGetMiscStatus(&CLSID, aspect.0) }.map(|m| OLEMISC(m as i32))
        }
        fn SetColorScheme(&self, _palette: *const LOGPALETTE) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }
    }

    impl IDataObject_Impl for Embedded_Impl {
        fn GetData(&self, f: *const FORMATETC) -> windows::core::Result<STGMEDIUM> {
            let f = unsafe { f.as_ref() }.ok_or_else(|| windows::core::Error::from(DV_E_FORMATETC))?;
            if f.dwAspect != DVASPECT_CONTENT.0 {
                return Err(DV_E_DVASPECT.into());
            }
            let s = self.s.borrow();
            let medium = |tymed: i32, u: STGMEDIUM_0| STGMEDIUM { tymed: tymed as u32, u, pUnkForRelease: ManuallyDrop::new(None) };
            if f.cfFormat == cf_cdxml() && f.tymed & TYMED_HGLOBAL.0 as u32 != 0 {
                return Ok(medium(TYMED_HGLOBAL.0, STGMEDIUM_0 { hGlobal: global(s.cdxml.as_bytes())? }));
            }
            if s.emf.is_empty() {
                return Err(OLE_E_BLANK.into());
            }
            if f.cfFormat == CF_ENHMETAFILE.0 && f.tymed & TYMED_ENHMF.0 as u32 != 0 {
                let h = unsafe { SetEnhMetaFileBits(&s.emf) };
                if h.is_invalid() {
                    return Err(E_OUTOFMEMORY.into());
                }
                return Ok(medium(TYMED_ENHMF.0, STGMEDIUM_0 { hEnhMetaFile: h }));
            }
            if f.cfFormat == CF_METAFILEPICT.0 && f.tymed & TYMED_MFPICT.0 as u32 != 0 {
                // an old-style metafile for programs that want one, made by Windows from the EMF
                let size = extent(&s.emf).ok_or_else(|| windows::core::Error::from(OLE_E_BLANK))?;
                let bits = wmf_of(&s.emf).ok_or_else(|| windows::core::Error::from(E_FAIL))?;
                unsafe {
                    let wmf = SetMetaFileBitsEx(&bits);
                    if wmf.is_invalid() {
                        return Err(E_OUTOFMEMORY.into());
                    }
                    let pict = METAFILEPICT { mm: MM_ANISOTROPIC.0, xExt: size.cx, yExt: size.cy, hMF: wmf };
                    let bytes = std::slice::from_raw_parts(&pict as *const _ as *const u8, std::mem::size_of::<METAFILEPICT>());
                    let h = match global(bytes) {
                        Ok(h) => h,
                        Err(e) => {
                            let _ = DeleteMetaFile(wmf);
                            return Err(e);
                        }
                    };
                    return Ok(medium(TYMED_MFPICT.0, STGMEDIUM_0 { hMetaFilePict: h.0 }));
                }
            }
            Err(DV_E_FORMATETC.into())
        }
        fn GetDataHere(&self, _f: *const FORMATETC, _m: *mut STGMEDIUM) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn QueryGetData(&self, f: *const FORMATETC) -> HRESULT {
            let Some(f) = (unsafe { f.as_ref() }) else { return DV_E_FORMATETC };
            if f.dwAspect != DVASPECT_CONTENT.0 {
                return DV_E_DVASPECT;
            }
            let ok = (f.cfFormat == cf_cdxml() && f.tymed & TYMED_HGLOBAL.0 as u32 != 0)
                || (f.cfFormat == CF_ENHMETAFILE.0 && f.tymed & TYMED_ENHMF.0 as u32 != 0)
                || (f.cfFormat == CF_METAFILEPICT.0 && f.tymed & TYMED_MFPICT.0 as u32 != 0);
            if ok {
                S_OK
            } else {
                DV_E_FORMATETC
            }
        }
        fn GetCanonicalFormatEtc(&self, _in: *const FORMATETC, out: *mut FORMATETC) -> HRESULT {
            if let Some(out) = unsafe { out.as_mut() } {
                out.ptd = std::ptr::null_mut();
            }
            windows::Win32::Foundation::DATA_S_SAMEFORMATETC
        }
        fn SetData(&self, _f: *const FORMATETC, _m: *const STGMEDIUM, _release: BOOL) -> windows::core::Result<()> {
            Err(E_NOTIMPL.into())
        }
        fn EnumFormatEtc(&self, direction: u32) -> windows::core::Result<IEnumFORMATETC> {
            unsafe { OleRegEnumFormatEtc(&CLSID, direction) }
        }
        fn DAdvise(&self, f: *const FORMATETC, advf: u32, sink: Ref<IAdviseSink>) -> windows::core::Result<u32> {
            let h = self.data_holder()?;
            let me: IDataObject = self.to_interface();
            unsafe { h.Advise(&me, f, advf, sink.as_ref()) }
        }
        fn DUnadvise(&self, connection: u32) -> windows::core::Result<()> {
            let h = self.s.borrow().data_advise.clone().ok_or_else(|| windows::core::Error::from(OLE_E_NOCONNECTION))?;
            unsafe { h.Unadvise(connection) }
        }
        fn EnumDAdvise(&self) -> windows::core::Result<IEnumSTATDATA> {
            let h = self.data_holder()?;
            unsafe { h.EnumAdvise() }
        }
    }

    impl IPersist_Impl for Embedded_Impl {
        fn GetClassID(&self) -> windows::core::Result<GUID> {
            Ok(CLSID)
        }
    }

    impl IPersistStorage_Impl for Embedded_Impl {
        fn IsDirty(&self) -> HRESULT {
            if self.s.borrow().dirty {
                S_OK
            } else {
                S_FALSE
            }
        }
        fn InitNew(&self, _stg: Ref<IStorage>) -> windows::core::Result<()> {
            // a new, empty drawing (Insert > Object in Word), with a blank picture of its size
            let mut s = self.s.borrow_mut();
            s.cdxml.clear();
            s.emf = blank_picture();
            Ok(())
        }
        fn Load(&self, stg: Ref<IStorage>) -> windows::core::Result<()> {
            let stg = stg.ok()?;
            let cdxml = read_stream(stg)?;
            // and the picture saved with it, so the object has a size and a picture to hand out
            // before it is first saved here (without it Word refused the pasted object; coordinators #1434)
            let picture = read_picture(stg);
            let size = read_size(stg);
            let mut s = self.s.borrow_mut();
            s.cdxml = cdxml;
            s.size = size.or(picture.as_ref().map(|p| p.1));
            if let Some((emf, _)) = picture {
                s.emf = emf;
            }
            // (an empty drawing saved before it was drawn in, with no picture of its own: a blank one)
            if s.emf.is_empty() && s.cdxml.trim().is_empty() {
                s.emf = blank_picture();
            }
            Ok(())
        }
        fn Save(&self, stg: Ref<IStorage>, _same: BOOL) -> windows::core::Result<()> {
            let stg = stg.ok()?;
            let (cdxml, size) = {
                let s = self.s.borrow();
                (s.cdxml.clone(), extent(&s.emf).or(s.size))
            };
            // (the picture itself is the handler's to save, from GetData: see write_picture)
            write_storage(stg, &cdxml, size)
        }
        fn SaveCompleted(&self, _stg: Ref<IStorage>) -> windows::core::Result<()> {
            self.s.borrow_mut().dirty = false;
            let advise = self.s.borrow().advise.clone();
            if let Some(a) = advise {
                let _ = unsafe { a.SendOnSave() };
            }
            Ok(())
        }
        fn HandsOffStorage(&self) -> windows::core::Result<()> {
            Ok(())
        }
    }

    // ---- the clipboard ----

    /// "Embed Source": an object holding this drawing and its picture (`emf`), as a compound file in
    /// memory, which Word pastes as one of our objects. Word and PowerPoint draw the pasted object
    /// from the picture without starting this app, and refuse one without it (coordinators #1434).
    pub fn embed_source(cdxml: &[u8], emf: &[u8]) -> Result<HGLOBAL, String> {
        // (the reason alone, as Windows words it: the page says what was left out around it)
        let fail = |e: windows::core::Error| e.message().trim().to_string();
        unsafe {
            let bytes = CreateILockBytesOnHGlobal(None, false).map_err(fail)?;
            let made = (|| {
                let stg = StgCreateDocfileOnILockBytes(&bytes, STGM_CREATE | STGM_READWRITE | STGM_SHARE_EXCLUSIVE | STGM_DIRECT, 0)?;
                write_storage(&stg, &String::from_utf8_lossy(cdxml), extent(emf))?;
                write_picture(&stg, emf)?;
                stg.Commit(0)
            })();
            let h = GetHGlobalFromILockBytes(&bytes).map_err(fail)?;
            if let Err(e) = made {
                // (the memory is not let go of with the bytes: freed here, as the clipboard would)
                drop(bytes);
                let _ = GlobalFree(Some(h));
                return Err(fail(e));
            }
            Ok(h)
        }
    }

    /// "Object Descriptor": what the object is and how big (`size`: hundredths of a millimetre).
    pub fn object_descriptor(size: SIZE) -> Vec<u8> {
        let name: Vec<u16> = NAME.encode_utf16().chain(std::iter::once(0)).collect();
        let source: Vec<u16> = "Chemweave".encode_utf16().chain(std::iter::once(0)).collect();
        let head = std::mem::size_of::<OBJECTDESCRIPTOR>();
        let d = OBJECTDESCRIPTOR {
            cbSize: (head + 2 * (name.len() + source.len())) as u32,
            clsid: CLSID,
            dwDrawAspect: DVASPECT_CONTENT.0,
            sizel: size,
            pointl: POINTL::default(),
            dwStatus: 528,
            dwFullUserTypeName: head as u32,
            dwSrcOfCopy: (head + 2 * name.len()) as u32,
        };
        let mut out = unsafe { std::slice::from_raw_parts(&d as *const _ as *const u8, head) }.to_vec();
        out.extend(name.iter().flat_map(|u| u.to_le_bytes()));
        out.extend(source.iter().flat_map(|u| u.to_le_bytes()));
        out
    }

    /// The drawing inside "Embed Source" from the clipboard, if it is one of ours.
    pub fn drawing_in(h: HGLOBAL) -> Option<Vec<u8>> {
        unsafe {
            // a copy, so the clipboard's own memory is left alone
            let p = GlobalLock(h) as *const u8;
            if p.is_null() {
                return None;
            }
            let data = std::slice::from_raw_parts(p, GlobalSize(h)).to_vec();
            let _ = GlobalUnlock(h);
            let copy = global(&data).ok()?;
            let bytes = CreateILockBytesOnHGlobal(Some(copy), true).ok()?;
            let stg: IStorage = StgOpenStorageOnILockBytes(&bytes, None, STGM_READ | STGM_SHARE_EXCLUSIVE, None, None).ok()?;
            if ReadClassStg(&stg).ok()? != CLSID {
                return None;
            }
            read_stream(&stg).ok().map(String::into_bytes)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{server_exe, takes_registration};

    #[test]
    fn a_drawing_closed_before_the_page_asks_is_not_given_to_it() {
        let edit = |id| super::Edit { id, cdxml: String::new(), app: String::new(), doc: String::new(), unsaved: false };
        super::WAITING.lock().unwrap().1.extend([edit(900_001), edit(900_002)]);
        super::forget_waiting(900_001);
        let left: Vec<u32> = super::ole_pending().iter().map(|e| e.id).collect();
        assert!(!left.contains(&900_001) && left.contains(&900_002));
    }

    #[test]
    fn reads_the_program_out_of_a_registration() {
        assert_eq!(server_exe(r#""C:\Program Files\Chemweave\Chemweave.exe""#), r"C:\Program Files\Chemweave\Chemweave.exe");
        assert_eq!(server_exe(r#" "C:\a b\Chemweave.exe" -Embedding"#), r"C:\a b\Chemweave.exe");
        assert_eq!(server_exe(r"C:\Apps\Chemweave.exe"), r"C:\Apps\Chemweave.exe");
        assert_eq!(server_exe(""), "");
        // unquoted, with arguments (and a folder with .exe in its name)
        assert_eq!(server_exe(r"C:\Program Files\Chemweave\Chemweave.EXE -Embedding"), r"C:\Program Files\Chemweave\Chemweave.EXE");
        assert_eq!(server_exe(r"C:\my.exe.files\Chemweave.exe /x"), r"C:\my.exe.files\Chemweave.exe");
        assert_eq!(server_exe(r"C:\Apps\Chemweave /x"), r"C:\Apps\Chemweave /x");
    }

    #[test]
    fn a_portable_copy_leaves_the_installed_apps_registration_alone() {
        let installed = r#""C:\Program Files\Chemweave\Chemweave.exe""#;
        let own = r"E:\Chemweave\Chemweave.exe";
        let there = |_: &str| true;
        let gone = |_: &str| false;
        // an installed copy points it at itself, whatever it says
        assert!(takes_registration(false, Some(r#""E:\Chemweave\Chemweave.exe""#), r"C:\Program Files\Chemweave\Chemweave.exe", there));
        // a portable one: not the installed app's
        assert!(!takes_registration(true, Some(installed), own, there));
        assert!(!takes_registration(true, Some(r"C:\Program Files\Chemweave\Chemweave.exe -Embedding"), own, |p| p == r"C:\Program Files\Chemweave\Chemweave.exe"));
        // its own, however it is written
        assert!(takes_registration(true, Some(r#""e:/chemweave/CHEMWEAVE.EXE""#), own, there));
        // one whose program has gone (this copy, from before its folder was moved)
        assert!(takes_registration(true, Some(r#""F:\Chemweave\Chemweave.exe""#), own, gone));
        // nothing it can read: left alone
        assert!(!takes_registration(true, None, own, gone));
        assert!(!takes_registration(true, Some("\"\""), own, gone));
    }
}
