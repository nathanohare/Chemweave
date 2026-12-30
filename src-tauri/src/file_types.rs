// Opening files from outside the app (double-click in Explorer or Finder, "Open with", or a file
// dropped on the app's icon), and on Windows the file types it offers to open.
//
// On Windows the app adds itself to each chosen type's "Open with" list, for the person only
// (HKEY_CURRENT_USER, no administrator), and lists itself under Default apps so the person can
// make it the default there. It never makes itself the default: Windows keeps that choice for the
// person, and asks them to confirm it. Written from Microsoft's documentation on file types
// ("Registering an Application for Use with File Types", "Default Programs").
// On macOS and Linux the installer lists the types (tauri.macos.conf.json, tauri.linux.conf.json).

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// The types the Settings page offers, with what Windows calls them.
pub const TYPES: &[(&str, &str)] = &[
    ("cdxml", "ChemDraw XML drawing"),
    ("cdx", "ChemDraw drawing"),
    ("cds", "ChemDraw style sheet"),
    ("mol", "MDL Molfile"),
    ("sdf", "Structure-data file"),
    ("rxn", "MDL reaction file"),
    ("mrv", "Marvin document"),
    ("ket", "Ketcher drawing"),
    ("cml", "Chemical Markup Language file"),
    ("docx", "Word document"),
    ("pptx", "PowerPoint presentation"),
    ("xlsx", "Excel workbook"),
    ("chemsi", "Chemweave SI project"),
];

/// Types with their own icon (made by scripts/make-file-icons.mjs): the file name it is written
/// under and its bytes. The others show the app's icon. The icon is carried inside the app and
/// written out by the app itself, so every copy has it: the installers, the portable zip, and a
/// portable copy that updated only its .exe.
#[cfg_attr(not(windows), allow(dead_code))]
pub const OWN_ICONS: &[(&str, &str, &[u8])] = &[("chemsi", "chemsi.ico", include_bytes!("../icons/chemsi.ico"))];

/// The app's id (tauri.conf.json `identifier`), which names its folder in %LOCALAPPDATA%.
#[cfg_attr(not(windows), allow(dead_code))]
pub const IDENTIFIER: &str = "io.github.nathanohare.chemillustrator";

/// Where the types' icons are written: the "Chemweave Data" folder of a portable copy, otherwise
/// the app's folder in %LOCALAPPDATA% (the same folder Tauri's app_local_data_dir names).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn icon_folder() -> Option<std::path::PathBuf> {
    if let Some(dir) = crate::portable::settings_folder() {
        return Some(dir.to_path_buf());
    }
    std::env::var_os("LOCALAPPDATA").map(|d| std::path::PathBuf::from(d).join(IDENTIFIER))
}

/// What Windows shows for a type (its DefaultIcon): the type's own icon, written into `folder`
/// when it isn't there already (or is out of date), otherwise the app's icon. If the icon can't
/// be written, the app's icon is used.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn default_icon(ext: &str, exe: &std::path::Path, folder: Option<&std::path::Path>) -> String {
    default_icon_written(ext, exe, folder).0
}

/// As `default_icon`, and whether the icon file had to be written (it was missing or out of date).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn default_icon_written(ext: &str, exe: &std::path::Path, folder: Option<&std::path::Path>) -> (String, bool) {
    let app = format!("\"{}\",0", exe.to_string_lossy());
    let (Some((_, file, bytes)), Some(folder)) = (OWN_ICONS.iter().find(|(e, _, _)| *e == ext), folder) else {
        return (app, false);
    };
    let icon = folder.join(file);
    let current = std::fs::read(&icon).map(|b| b == *bytes).unwrap_or(false);
    if current {
        (format!("\"{}\",0", icon.to_string_lossy()), false)
    } else if std::fs::create_dir_all(folder).is_ok() && std::fs::write(&icon, bytes).is_ok() {
        (format!("\"{}\",0", icon.to_string_lossy()), true)
    } else {
        (app, false)
    }
}

/// Files to open, kept until the page asks for them (it may still be loading). Once it has
/// asked, it is listening, and later files go straight to it.
#[derive(Default)]
pub struct Waiting(Mutex<(bool, Vec<String>)>);

/// A command line's arguments as text. One that isn't valid Unicode is left out: the page can only be
/// given names as text, and `std::env::args` would stop the app at one (a file name stored in
/// Latin-1, from an old zip, on Linux). The program itself, the first, always keeps its place.
pub fn readable_args(args: impl IntoIterator<Item = std::ffi::OsString>) -> Vec<String> {
    args.into_iter().enumerate().filter_map(|(i, a)| if i == 0 { Some(a.to_string_lossy().into_owned()) } else { a.into_string().ok() }).collect()
}

/// `path` with "." taken out, and each ".." stepping back over the folder before it, so a file given as
/// "../a.cdxml" matches the tab it is open in. A ".." after a link stays: the system follows the link
/// before it steps back, so taking both out could name another file.
fn tidy_path(path: &std::path::Path) -> PathBuf {
    use std::path::Component;
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir if matches!(out.components().next_back(), Some(Component::Normal(_))) && std::fs::symlink_metadata(&out).is_ok_and(|m| m.is_dir()) => {
                out.pop();
            }
            c => out.push(c),
        }
    }
    out
}

/// The files named on a command line (the first item is the program itself; options are skipped).
pub fn files_in(args: impl IntoIterator<Item = String>, cwd: Option<&std::path::Path>) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            match cwd {
                Some(c) if p.is_relative() => tidy_path(&c.join(p)).to_string_lossy().into_owned(),
                _ => a,
            }
        })
        .filter(|p| std::path::Path::new(p).is_file())
        .collect()
}

/// Bring the main window to the front, out of the taskbar if it is minimized.
pub fn show_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        #[cfg(desktop)]
        let _ = w.unminimize();
        // (a test copy stays behind the other windows)
        if !crate::test_copy::on() {
            let _ = w.set_focus();
        }
    }
}

/// Open the files the app was started with, looked for beside the window: one on a drive that doesn't
/// answer would hold it up. An ordinary disk answers at once, and the page then finds them waiting as it starts.
#[cfg(desktop)]
pub fn open_first(app: &tauri::AppHandle) {
    let (args, cwd) = (readable_args(std::env::args_os()), std::env::current_dir().ok());
    let (send, found) = std::sync::mpsc::channel();
    // (whether the start still waits for them: asked and answered under the lock, so none fall between)
    let waits = std::sync::Arc::new(std::sync::Mutex::new(true));
    let (late, still) = (app.clone(), waits.clone());
    std::thread::spawn(move || {
        let files = files_in(args, cwd.as_deref());
        let waits = still.lock().unwrap_or_else(|e| e.into_inner());
        if *waits {
            let _ = send.send(files);
        } else {
            open_files(&late, files);
        }
    });
    let files = found.recv_timeout(std::time::Duration::from_secs(1)).ok().or_else(|| {
        *waits.lock().unwrap_or_else(|e| e.into_inner()) = false;
        found.try_recv().ok()
    });
    if let Some(files) = files {
        open_files(app, files);
    }
}

/// Files to open: to the page now if it is listening, or kept for it while it is still loading.
pub fn open_files(app: &tauri::AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    show_window(app);
    let Some(waiting) = app.try_state::<Waiting>() else { return };
    let mut w = waiting.0.lock().unwrap();
    if w.0 {
        drop(w);
        let _ = app.emit("open-files", files);
    } else {
        w.1.extend(files);
    }
}

/// The page is being loaded again: files opened meanwhile wait until it asks.
#[cfg(desktop)]
pub fn page_gone(app: &tauri::AppHandle) {
    if let Some(waiting) = app.try_state::<Waiting>() {
        waiting.0.lock().unwrap_or_else(|e| e.into_inner()).0 = false;
    }
}

/// The files waiting to be opened. The page asks once, after it starts listening for more.
#[tauri::command]
pub fn launch_files(waiting: tauri::State<'_, Waiting>) -> Vec<String> {
    let mut w = waiting.0.lock().unwrap();
    w.0 = true;
    std::mem::take(&mut w.1)
}

/// The types this app is in the "Open with" list for (Windows); empty elsewhere.
#[tauri::command]
pub fn file_types_get() -> Vec<String> {
    #[cfg(windows)]
    {
        win::registered()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Offer to open exactly these types (Windows): added to their "Open with" lists, and taken off
/// the others.
#[tauri::command]
pub fn file_types_set(types: Vec<String>) -> Result<(), String> {
    crate::test_copy::refuse("file types")?;
    #[cfg(windows)]
    {
        win::set(&types)
    }
    #[cfg(not(windows))]
    {
        let _ = types;
        Err("Only the Windows app sets its file types here.".into())
    }
}

/// Open Windows' Default apps page at this app, where the person can make it the default.
#[tauri::command]
pub fn file_types_defaults() -> Result<(), String> {
    crate::test_copy::refuse("Windows Settings")?;
    #[cfg(windows)]
    {
        win::open_default_apps()
    }
    #[cfg(not(windows))]
    {
        Err("Only Windows has a Default apps page.".into())
    }
}

/// What each registered type's "open" command is set to: this app, with the file.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn open_command(exe: &str) -> String {
    format!("\"{exe}\" \"%1\"")
}

/// What `refresh` should write at start, or None to leave the computer's file types alone.
/// A portable copy never touches them (it runs from a stick and its path would be left behind: the
/// person checks the types in Settings if they want them). Otherwise the types registered now are
/// written again only when one of them no longer points at this copy (`stale`), or when the own
/// types are being registered for the first time (`own_done` false), so a start that changes
/// nothing doesn't make Windows throw away its icon caches and repaint every folder window.
/// Gives the types to write and whether the own types are being registered now.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn refresh_plan(portable: bool, own_done: bool, registered: &[String], stale: impl Fn(&str) -> bool) -> Option<(Vec<String>, bool)> {
    if portable {
        return None;
    }
    let mut types = registered.to_vec();
    let first = !own_done;
    if first && !types.iter().any(|t| t == "chemsi") {
        types.push("chemsi".to_string());
    }
    if types.is_empty() || !(first || types.iter().any(|t| stale(t))) {
        return None;
    }
    Some((types, first))
}

/// At start: point registered types at this copy of the app (it may have moved or been updated).
/// SI project files (.chemsi) are Chemweave's own type, which no other program uses, so the first
/// start of a version that knows them registers them and makes Chemweave open them on a
/// double-click. Unticking them under File Types later is kept: they are registered only once.
pub fn refresh() {
    #[cfg(windows)]
    {
        let own_done = win::exists(win::OWN_DONE, Some("chemsi"));
        let Some((types, first)) = refresh_plan(crate::portable::is_portable(), own_done, &win::registered(), win::is_stale) else { return };
        if win::set(&types).is_ok() && first {
            let _ = win::set_string(win::OWN_DONE, Some("chemsi"), "1");
        }
    }
}

#[cfg(windows)]
pub(crate) mod win {
    use super::TYPES;
    use std::ffi::c_void;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegDeleteKeyValueW, RegDeleteTreeW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_ANY, RRF_RT_REG_SZ,
    };
    use windows_sys::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};

    // The registry names keep the app's first name (Chem Illustrator), so copies registered before the
    // rename are found and updated; Windows shows ApplicationName, which is the current name.
    const APP: &str = "Chem Illustrator";
    const CAPABILITIES: &str = r"Software\Chem Illustrator\Capabilities";
    const SHOWN_NAME: &str = "Chemweave";
    /// Types that are Chemweave's own: Chemweave is their default program (no other program
    /// opens them, so this takes nothing from the person's choices).
    const OWN: &[&str] = &["chemsi"];
    /// Where the own types registered once at first start are noted (outside the key that
    /// `set` deletes when no type is chosen, so a person's unticking is kept).
    pub(crate) const OWN_DONE: &str = r"Software\Chemweave\Registered";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn prog_id(ext: &str) -> String {
        format!("ChemIllustrator.{ext}")
    }

    pub(crate) fn set_string(key: &str, name: Option<&str>, value: &str) -> Result<(), String> {
        let k = wide(key);
        let n = name.map(wide);
        let v = wide(value);
        let r = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                k.as_ptr(),
                n.as_ref().map_or(std::ptr::null(), |n| n.as_ptr()),
                REG_SZ,
                v.as_ptr() as *const c_void,
                (v.len() * 2) as u32,
            )
        };
        if r == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(format!("Windows would not record {key} (error {r})."))
        }
    }

    pub(crate) fn exists(key: &str, name: Option<&str>) -> bool {
        let k = wide(key);
        let n = name.map(wide);
        let r = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                k.as_ptr(),
                n.as_ref().map_or(std::ptr::null(), |n| n.as_ptr()),
                RRF_RT_ANY,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        r == ERROR_SUCCESS
    }

    /// A text value from the registry, if it is there.
    pub(crate) fn read_string(key: &str, name: Option<&str>) -> Option<String> {
        let k = wide(key);
        let n = name.map(wide);
        let np = n.as_ref().map_or(std::ptr::null(), |n| n.as_ptr());
        let mut size: u32 = 0;
        let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, k.as_ptr(), np, RRF_RT_REG_SZ, std::ptr::null_mut(), std::ptr::null_mut(), &mut size) };
        if r != ERROR_SUCCESS {
            return None;
        }
        let mut buf = vec![0u16; size as usize / 2 + 1];
        let mut size = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, k.as_ptr(), np, RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as *mut c_void, &mut size) };
        if r != ERROR_SUCCESS {
            return None;
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..end]))
    }

    pub(crate) fn delete_tree(key: &str) {
        let k = wide(key);
        unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, k.as_ptr()) };
    }

    fn delete_value(key: &str, name: &str) {
        let k = wide(key);
        let n = wide(name);
        unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, k.as_ptr(), n.as_ptr()) };
    }

    pub fn registered() -> Vec<String> {
        TYPES
            .iter()
            .filter(|(ext, _)| exists(&format!(r"Software\Classes\.{ext}\OpenWithProgids"), Some(&prog_id(ext))))
            .map(|(ext, _)| ext.to_string())
            .collect()
    }

    /// A type's registration is not what this copy would write now: its open command, its icon (or the
    /// icon file itself changed, which Explorer has to be told about), its name, or the app's name.
    pub fn is_stale(ext: &str) -> bool {
        let Ok(exe_path) = std::env::current_exe() else { return true };
        let class = format!(r"Software\Classes\{}", prog_id(ext));
        let (icon, rewritten) = super::default_icon_written(ext, &exe_path, super::icon_folder().as_deref());
        let what = TYPES.iter().find(|(e, _)| *e == ext).map_or("", |(_, w)| *w);
        rewritten
            || read_string(&format!(r"{class}\shell\open\command"), None).as_deref() != Some(super::open_command(&exe_path.to_string_lossy()).as_str())
            || read_string(&format!(r"{class}\DefaultIcon"), None).as_deref() != Some(icon.as_str())
            || read_string(&class, None).as_deref() != Some(what)
            || read_string(CAPABILITIES, Some("ApplicationName")).as_deref() != Some(SHOWN_NAME)
    }

    pub fn set(types: &[String]) -> Result<(), String> {
        let exe_path = std::env::current_exe().map_err(|e| format!("Could not find the app: {e}"))?;
        let exe = exe_path.to_string_lossy();
        let icons = super::icon_folder();
        let mut any = false;
        for (ext, what) in TYPES {
            let id = prog_id(ext);
            let class = format!(r"Software\Classes\{id}");
            if types.iter().any(|t| t == ext) {
                any = true;
                set_string(&class, None, what)?;
                set_string(&format!(r"{class}\DefaultIcon"), None, &super::default_icon(ext, &exe_path, icons.as_deref()))?;
                set_string(&format!(r"{class}\shell\open\command"), None, &super::open_command(&exe))?;
                set_string(&format!(r"Software\Classes\.{ext}\OpenWithProgids"), Some(&id), "")?;
                set_string(&format!(r"{CAPABILITIES}\FileAssociations"), Some(&format!(".{ext}")), &id)?;
                if OWN.contains(ext) {
                    set_string(&format!(r"Software\Classes\.{ext}"), None, &id)?;
                }
            } else {
                if OWN.contains(ext) {
                    delete_value(&format!(r"Software\Classes\.{ext}"), "");
                }
                delete_value(&format!(r"Software\Classes\.{ext}\OpenWithProgids"), &id);
                delete_value(&format!(r"{CAPABILITIES}\FileAssociations"), &format!(".{ext}"));
                delete_tree(&class);
            }
        }
        if any {
            set_string(CAPABILITIES, Some("ApplicationName"), SHOWN_NAME)?;
            set_string(CAPABILITIES, Some("ApplicationDescription"), "Chemical structures, schemes, presentations, spreadsheets and documents")?;
            set_string(r"Software\RegisteredApplications", Some(APP), CAPABILITIES)?;
        } else {
            delete_value(r"Software\RegisteredApplications", APP);
            delete_tree(r"Software\Chem Illustrator");
        }
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED as _, SHCNF_IDLIST, std::ptr::null(), std::ptr::null()) };
        Ok(())
    }

    pub fn open_default_apps() -> Result<(), String> {
        // Windows 11 opens the app's own page; older versions open the Default apps list
        // (by its full path, from the Windows folder, where it belongs)
        let explorer = crate::on_path::find_from(std::env::var_os("SystemRoot").map(std::path::PathBuf::from), "explorer.exe")
            .ok_or("Could not open Windows Settings: explorer.exe was not found.")?;
        std::process::Command::new(explorer)
            .arg("ms-settings:defaultapps?registeredAppUser=Chem%20Illustrator")
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open Windows Settings: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::{default_icon, default_icon_written, files_in, open_command, refresh_plan, OWN_ICONS};
    use std::path::PathBuf;

    fn v(types: &[&str]) -> Vec<String> {
        types.iter().map(|t| t.to_string()).collect()
    }

    #[test]
    fn a_portable_copy_leaves_the_computers_file_types_alone() {
        // a folder with a "Chemweave Data" folder beside the app is what makes it portable (portable.rs)
        let dir = std::env::temp_dir().join(format!("ci-file-types-portable-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert!(crate::portable::find(&dir).is_none());
        // not portable: first start, chemsi not yet registered, one type registered and stale: written
        assert!(refresh_plan(crate::portable::find(&dir).is_some(), false, &v(&["cdxml"]), |_| true).is_some());
        std::fs::create_dir(dir.join(crate::portable::FOLDER)).unwrap();
        let portable = crate::portable::find(&dir).is_some();
        assert!(portable);
        // portable: still nothing, first start or not
        assert_eq!(refresh_plan(portable, false, &v(&["cdxml"]), |_| true), None);
        assert_eq!(refresh_plan(portable, true, &v(&["cdxml"]), |_| true), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn registered_types_are_written_again_only_when_something_changed() {
        // nothing moved: no write (and so no association change broadcast)
        assert_eq!(refresh_plan(false, true, &v(&["cdxml", "chemsi"]), |_| false), None);
        // the app moved: every registered type is pointed at it again
        assert_eq!(refresh_plan(false, true, &v(&["cdxml", "chemsi"]), |t| t == "cdxml"), Some((v(&["cdxml", "chemsi"]), false)));
        // nothing registered and nothing to add: nothing to do
        assert_eq!(refresh_plan(false, true, &[], |_| true), None);
        // the first start that knows .chemsi registers it, once, along with what was registered
        assert_eq!(refresh_plan(false, false, &v(&["docx"]), |_| false), Some((v(&["docx", "chemsi"]), true)));
        assert_eq!(refresh_plan(false, false, &v(&["chemsi"]), |_| false), Some((v(&["chemsi"]), true)));
    }

    #[test]
    fn the_open_command_quotes_the_app_and_the_file() {
        assert_eq!(open_command(r"C:\Program Files\Chemweave\Chemweave.exe"), "\"C:\\Program Files\\Chemweave\\Chemweave.exe\" \"%1\"");
    }

    #[test]
    fn a_type_with_its_own_icon_gets_it_written_out() {
        let dir = std::env::temp_dir().join(format!("ci-file-types-icon-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let exe = dir.join("Chemweave.exe");
        let folder = dir.join("data");
        let ico = folder.join("chemsi.ico");
        let app = format!("\"{}\",0", exe.to_string_lossy());
        assert_eq!(default_icon("chemsi", &exe, Some(&folder)), format!("\"{}\",0", ico.to_string_lossy()));
        assert_eq!(std::fs::read(&ico).unwrap(), OWN_ICONS[0].2);
        // a stale copy (an older icon) is replaced
        std::fs::write(&ico, [1u8, 2, 3]).unwrap();
        default_icon("chemsi", &exe, Some(&folder));
        assert_eq!(std::fs::read(&ico).unwrap(), OWN_ICONS[0].2);
        // other types, or nowhere to write it: the app's icon
        assert_eq!(default_icon("cdxml", &exe, Some(&folder)), app);
        assert_eq!(default_icon("chemsi", &exe, None), app);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn says_when_the_icon_file_had_to_be_written() {
        let dir = std::env::temp_dir().join(format!("ci-file-types-written-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let exe = dir.join("Chemweave.exe");
        let folder = dir.join("data");
        // first start: written; next start: there already (Explorer needs telling only the first time)
        assert!(default_icon_written("chemsi", &exe, Some(&folder)).1);
        assert!(!default_icon_written("chemsi", &exe, Some(&folder)).1);
        // an older icon in its place (an update changed it): written again
        std::fs::write(folder.join("chemsi.ico"), [1u8, 2, 3]).unwrap();
        assert!(default_icon_written("chemsi", &exe, Some(&folder)).1);
        // a type with no icon of its own never writes one
        assert!(!default_icon_written("cdxml", &exe, Some(&folder)).1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn an_argument_that_is_not_unicode_is_left_out() {
        use super::readable_args;
        use std::os::unix::ffi::OsStringExt;
        let os = |b: &[u8]| std::ffi::OsString::from_vec(b.to_vec());
        assert_eq!(readable_args([os(b"app"), os(b"n\xfc.cdxml"), os(b"b.cdxml")]), vec!["app", "b.cdxml"]);
        // the program's own path keeps its place, so the first file isn't taken for it
        assert_eq!(readable_args([os(b"/opt/\xfc/app"), os(b"b.cdxml")]).len(), 2);
    }

    #[test]
    fn takes_files_from_the_command_line() {
        let dir = std::env::temp_dir().join("ci-file-types-test");
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a b.cdxml");
        std::fs::write(&f, "<CDXML/>").unwrap();
        let args = vec!["app".to_string(), "--flag".to_string(), "a b.cdxml".to_string(), "missing.mol".to_string()];
        assert_eq!(files_in(args, Some(&dir)), vec![f.to_string_lossy().into_owned()]);
        let dotted = PathBuf::from(".").join("a b.cdxml").to_string_lossy().into_owned();
        assert_eq!(files_in(vec!["app".to_string(), dotted], Some(&dir)), vec![f.to_string_lossy().into_owned()]);
        // one a folder up, by its own name
        let sub = dir.join("sub");
        std::fs::create_dir_all(&sub).unwrap();
        let up = PathBuf::from("..").join("a b.cdxml").to_string_lossy().into_owned();
        assert_eq!(files_in(vec!["app".to_string(), up], Some(&sub)), vec![f.to_string_lossy().into_owned()]);
    }

    #[cfg(unix)]
    #[test]
    fn a_step_back_after_a_link_is_left_to_the_system() {
        let base = std::env::temp_dir().join(format!("ci-tidy-path-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("real").join("deep")).unwrap();
        std::os::unix::fs::symlink(base.join("real").join("deep"), base.join("way")).unwrap();
        std::fs::write(base.join("real").join("a.cdxml"), "real").unwrap();
        std::fs::write(base.join("a.cdxml"), "other").unwrap();
        let got = files_in(vec!["app".to_string(), "../a.cdxml".to_string()], Some(&base.join("way")));
        assert_eq!(std::fs::read_to_string(&got[0]).unwrap(), "real");
        std::fs::remove_dir_all(&base).unwrap();
    }
}
