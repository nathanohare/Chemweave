// A program given by its bare name ("hostname"), looked up in the folders of PATH and nowhere else, so that
// what is started is always one full path. (Left to itself, Windows looks in other places first, such
// as the running app's own folder.) Nothing here needs another crate, so its tests also run on their
// own (rustc --test src/on_path.rs).

use std::path::{Path, PathBuf};

/// The endings of a program itself on Windows.
const PROGRAMS: [&str; 2] = [".com", ".exe"];

/// The endings a program's name may have on Windows, in the order PATHEXT gives them, of those that
/// are programs themselves (.com and .exe: a script such as .bat runs in another program, which could
/// be stopped without stopping what it started). Both, when PATHEXT is not set or names neither.
#[cfg_attr(not(windows), allow(dead_code))]
fn endings(pathext: Option<&str>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for e in pathext.unwrap_or("").split(';').map(|e| e.trim().to_ascii_lowercase()) {
        if PROGRAMS.contains(&e.as_str()) && !out.contains(&e) {
            out.push(e);
        }
    }
    if out.is_empty() { PROGRAMS.map(String::from).to_vec() } else { out }
}

/// Whether a file is there that the person running the app can start (on Unix the system says: a file
/// can be someone else's own).
fn can_start(path: &Path) -> bool {
    if !std::fs::metadata(path).is_ok_and(|m| m.is_file()) {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        // (declared here, as the C library is there without another crate)
        extern "C" {
            fn access(path: *const std::ffi::c_char, mode: std::ffi::c_int) -> std::ffi::c_int;
        }
        const X_OK: std::ffi::c_int = 1;
        std::ffi::CString::new(path.as_os_str().as_bytes()).is_ok_and(|p| unsafe { access(p.as_ptr(), X_OK) } == 0)
    }
    #[cfg(not(unix))]
    true
}

/// The first program called `name` in these folders, as a full path. A folder that is empty or
/// relative is left out: it would mean whatever folder the app happens to be in. `endings` are those
/// tried after a name that has no program's ending (Windows); with none given, the name is taken as it is.
fn find_in(name: &str, folders: impl IntoIterator<Item = PathBuf>, endings: &[String]) -> Option<PathBuf> {
    // (only ever a bare name: no folder, drive or stream in it)
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', ':']) {
        return None;
    }
    let lower = name.to_ascii_lowercase();
    let names: Vec<String> = if endings.is_empty() || PROGRAMS.iter().any(|e| lower.ends_with(e)) {
        vec![name.to_string()]
    } else {
        endings.iter().map(|e| format!("{name}{e}")).collect()
    };
    folders.into_iter().filter(|f| f.is_absolute()).find_map(|f| names.iter().map(|n| f.join(n)).find(|p| can_start(p)))
}

/// The program called `name` in `first` (a folder it belongs in, if one is known), else in PATH's folders.
pub(crate) fn find_from(first: Option<PathBuf>, name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    #[cfg(windows)]
    let ends = endings(std::env::var("PATHEXT").ok().as_deref());
    #[cfg(not(windows))]
    let ends: Vec<String> = Vec::new();
    find_in(name, first.into_iter().chain(std::env::split_paths(&path)), &ends)
}

/// The program called `name` in PATH's folders.
pub(crate) fn find(name: &str) -> Option<PathBuf> {
    find_from(None, name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ci-on-path-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn program(dir: &Path, name: &str) -> PathBuf {
        std::fs::create_dir_all(dir).unwrap();
        let p = dir.join(name);
        std::fs::write(&p, b"x").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        p
    }

    fn ends(list: &[&str]) -> Vec<String> {
        list.iter().map(|e| e.to_string()).collect()
    }

    #[test]
    fn the_first_folder_that_has_the_program_gives_it() {
        let dir = temp("first");
        let (a, b, c) = (dir.join("a"), dir.join("b"), dir.join("c"));
        std::fs::create_dir_all(&a).unwrap();
        let want = program(&b, "xtb");
        program(&c, "xtb");
        assert_eq!(find_in("xtb", [a.clone(), b, c], &[]), Some(want));
        assert_eq!(find_in("xtb", [a, dir.join("gone")], &[]), None);
        assert_eq!(find_in("xtb", [], &[]), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn empty_and_relative_folders_are_left_out() {
        let here = std::env::current_dir().unwrap();
        // a folder made under the current one, so that its relative name does lead to the program
        let rel = PathBuf::from(format!("ci-on-path-relative-{}", std::process::id()));
        let full = program(&here.join(&rel), "xtb");
        assert!(rel.join("xtb").is_file());
        assert_eq!(find_in("xtb", [rel.clone(), PathBuf::from(".").join(&rel)], &[]), None);
        assert_eq!(find_in("xtb", [PathBuf::new(), PathBuf::from("."), rel.clone(), here.join(&rel)], &[]), Some(full));
        std::fs::remove_dir_all(here.join(&rel)).unwrap();
    }

    #[test]
    fn only_a_bare_name_is_looked_up() {
        let dir = temp("bare");
        program(&dir.join("sub"), "xtb");
        for name in ["", ".", "..", "sub/xtb", "sub\\xtb", "../xtb", "c:xtb"] {
            assert_eq!(find_in(name, [dir.clone()], &[]), None, "{name}");
        }
        // a folder with the program's name is not the program
        assert_eq!(find_in("sub", [dir.clone()], &[]), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_endings_of_windows_are_tried_in_order() {
        let dir = temp("endings");
        let (a, b) = (dir.join("a"), dir.join("b"));
        // a file with no ending is not a program there
        program(&a, "xtb");
        let exe = program(&b, "xtb.exe");
        let both = ends(&[".com", ".exe"]);
        assert_eq!(find_in("xtb", [a.clone(), b.clone()], &both), Some(exe.clone()));
        // a name that has its ending is taken as it is
        assert_eq!(find_in("xtb.exe", [a.clone(), b.clone()], &both), Some(exe.clone()));
        // (also when PATHEXT leaves that ending out)
        assert_eq!(find_in("xtb.exe", [a.clone(), b.clone()], &ends(&[".com"])), Some(exe.clone()));
        let com = program(&b, "xtb.com");
        assert_eq!(find_in("xtb", [a, b], &both), Some(com));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn pathext_gives_the_order_and_only_programs_count() {
        assert_eq!(endings(None), [".com", ".exe"]);
        assert_eq!(endings(Some("")), [".com", ".exe"]);
        assert_eq!(endings(Some(".COM;.EXE;.BAT;.CMD;.VBS;.JS")), [".com", ".exe"]);
        assert_eq!(endings(Some(".EXE; .COM;.exe")), [".exe", ".com"]);
        assert_eq!(endings(Some(".BAT;.PY")), [".com", ".exe"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_can_not_be_started_is_passed_over() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp("mode");
        let (a, b) = (dir.join("a"), dir.join("b"));
        let no = program(&a, "xtb");
        std::fs::set_permissions(&no, std::fs::Permissions::from_mode(0o644)).unwrap();
        let yes = program(&b, "xtb");
        assert_eq!(find_in("xtb", [a, b], &[]), Some(yes));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_file_only_others_can_start_is_passed_over() {
        use std::os::unix::fs::PermissionsExt;
        let dir = temp("others");
        let (a, b) = (dir.join("a"), dir.join("b"));
        let no = program(&a, "xtb");
        std::fs::set_permissions(&no, std::fs::Permissions::from_mode(0o011)).unwrap();
        let yes = program(&b, "xtb");
        // (the system's administrator can start it all the same: nothing to see then)
        let refused = std::process::Command::new(&no).status().is_err_and(|e| e.kind() == std::io::ErrorKind::PermissionDenied);
        if refused {
            assert_eq!(find_in("xtb", [a, b], &[]), Some(yes));
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_folder_a_program_belongs_in_comes_before_path() {
        let dir = temp("belongs");
        let name = if cfg!(windows) { "ci-on-path-only-here.exe" } else { "ci-on-path-only-here" };
        let p = program(&dir, name);
        assert_eq!(find(name), None);
        assert_eq!(find_from(Some(dir.clone()), name), Some(p));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
