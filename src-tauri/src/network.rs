//! Whether a file is on another computer, told without reading anything from that computer: a link
//! in a file, or a workspace opened from one, may point there, and reading it may sign this computer
//! in to a computer its writer chose, so the person is asked first (src/io/network-place.ts).

use std::path::{Component, Path, PathBuf};

/// The most links followed one after another (more is a loop).
const MAX_LINKS: usize = 40;

/// Whether `path` is on a mapped network drive (Windows), or reached through a link or a junction to
/// another computer's share. True also when that can't be told, so the person is asked.
#[tauri::command(async)]
pub fn path_on_network(path: String) -> bool {
    // (a share's path as written is one whatever it is made into)
    if is_share(&path) {
        return true;
    }
    // (in full, as Windows itself makes a path before opening it: \folder and C:folder are on a drive too)
    #[cfg(windows)]
    let path = match std::path::absolute(&path) {
        Ok(p) => p,
        Err(_) => return true,
    };
    on_network(Path::new(&path), cfg!(windows), remote_drive)
}

/// `windows`: Windows takes ".." away with the name before it as written, before any link is followed
/// (link\..\a is a beside the link); macOS and Linux follow the link first.
fn on_network(path: &Path, windows: bool, remote_drive: fn(&str) -> bool) -> bool {
    let mut at = path.to_path_buf();
    for _ in 0..MAX_LINKS {
        let written = at.to_string_lossy().into_owned();
        if is_share(&written) || drive_letter(&written).is_some_and(|d| remote_drive(&d)) {
            return true;
        }
        if windows {
            at = without_dots(&at);
        }
        match first_link(&at, windows) {
            Ok(Some(next)) => at = next,
            Ok(None) => return false,
            // (nothing there: nothing to read)
            Err(e) => return e.kind() != std::io::ErrorKind::NotFound,
        }
    }
    true
}

/// Whether a path is a share's as written: \\server\share, \\?\UNC\server\share, and any other
/// \\?\, \\.\ or \??\ path that is not a drive's or a volume's.
fn is_share(path: &str) -> bool {
    let p = path.replace('/', "\\");
    let Some(rest) = [r"\\?\", r"\\.\", r"\??\"].iter().find_map(|x| p.strip_prefix(x)) else {
        return p.starts_with(r"\\");
    };
    !(drive_letter(rest).is_some() || rest.get(..7).is_some_and(|v| v.eq_ignore_ascii_case("Volume{")))
}

/// The drive of a Windows path as GetDriveTypeW takes it ("Z:\"), when it has one.
fn drive_letter(path: &str) -> Option<String> {
    let p = [r"\\?\", r"\\.\", r"\??\"].iter().find_map(|x| path.strip_prefix(x)).unwrap_or(path);
    let b = p.as_bytes();
    (b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':').then(|| format!("{}:\\", b[0] as char))
}

/// `path` with each ".." taken away together with the name before it, as written.
fn without_dots(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir if matches!(out.components().next_back(), Some(Component::Normal(_))) => {
                out.pop();
            }
            // (nothing is above the root)
            Component::ParentDir if out.has_root() => {}
            _ => out.push(c),
        }
    }
    out
}

/// A link's target as Windows may keep it, \??\C:\folder or \??\UNC\server\share, in the form programs
/// use (\\?\…): joined to a folder as it is, it would be taken for a folder of this drive.
fn target_as_path(target: &str) -> String {
    match target.strip_prefix(r"\??\") {
        Some(rest) => format!(r"\\?\{rest}"),
        None => target.to_string(),
    }
}

/// `path` with the first link (or junction) on the way to it replaced by where that leads; None when
/// there is none. The link itself is read, never what it leads to.
fn first_link(path: &Path, windows: bool) -> std::io::Result<Option<PathBuf>> {
    let mut at = PathBuf::new();
    let mut parts = path.components();
    while let Some(c) = parts.next() {
        match c {
            Component::CurDir => continue,
            Component::ParentDir => {
                at.pop();
                continue;
            }
            Component::Prefix(_) | Component::RootDir => {
                at.push(c);
                continue;
            }
            Component::Normal(n) => at.push(n),
        }
        if std::fs::symlink_metadata(&at)?.file_type().is_symlink() {
            let mut to = std::fs::read_link(&at)?;
            if windows {
                if let Some(t) = to.to_str() {
                    to = PathBuf::from(target_as_path(t));
                }
            }
            // (a target written from the link's own folder; a full one takes its place)
            let mut next = at.parent().map(Path::to_path_buf).unwrap_or_default();
            next.push(to);
            next.push(parts.as_path());
            return Ok(Some(next));
        }
    }
    Ok(None)
}

/// Whether a drive ("Z:\") is a network one, or one Windows can't tell the kind of (a mapped drive
/// not connected now, say). Asks this computer only.
#[cfg(windows)]
fn remote_drive(root: &str) -> bool {
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    // (GetDriveTypeW's answers, winbase.h: 0 unknown, 1 no such root, 4 remote)
    let wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
    matches!(unsafe { GetDriveTypeW(wide.as_ptr()) }, 0 | 1 | 4)
}

#[cfg(not(windows))]
fn remote_drive(_root: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::{drive_letter, is_share, on_network, target_as_path, without_dots};
    use std::path::Path;

    #[test]
    fn knows_a_share_and_a_drive_as_written() {
        for p in [r"\\server\share\a.cdxml", "//server/share/a.cdxml", r"\\?\UNC\server\share\a", r"\\.\UNC\server\share\a", r"\??\UNC\server\share", r"\\?\GLOBALROOT\Device\Mup\server\share"] {
            assert!(is_share(p), "{p}");
        }
        for p in [r"C:\Work\a.cdxml", r"\\?\C:\Work\a.cdxml", r"\\?\Volume{0a1b}\a.cdxml", "/home/jdoe/a.cdxml"] {
            assert!(!is_share(p), "{p}");
        }
        assert_eq!(drive_letter(r"z:\a.cdxml").as_deref(), Some(r"z:\"));
        assert_eq!(drive_letter(r"\\?\Z:\a.cdxml").as_deref(), Some(r"Z:\"));
        assert_eq!(drive_letter("/home/jdoe/a.cdxml"), None);
    }

    #[test]
    fn a_mapped_drive_is_on_another_computer() {
        assert!(on_network(Path::new(r"Z:\a.cdxml"), false, |d| d == r"Z:\"));
        assert!(!on_network(Path::new(r"Q:\no such folder\a.cdxml"), false, |d| d == r"Z:\"));
    }

    #[test]
    fn a_link_target_as_windows_keeps_it_is_still_known() {
        assert_eq!(target_as_path(r"\??\UNC\server\share\a"), r"\\?\UNC\server\share\a");
        assert!(is_share(&target_as_path(r"\??\UNC\server\share\a")));
        assert_eq!(target_as_path(r"\??\Z:\a"), r"\\?\Z:\a");
        assert_eq!(drive_letter(&target_as_path(r"\??\Z:\a")).as_deref(), Some(r"Z:\"));
        for p in [r"\\server\share", r"C:\Work", r"..\real", "../real"] {
            assert_eq!(target_as_path(p), p);
        }
    }

    #[test]
    fn dots_are_taken_away_as_written() {
        for (p, to) in [("/a/b/../c", "/a/c"), ("/../../a", "/a"), ("/a/./b/..", "/a"), ("../a", "../a"), ("a/../../b", "../b")] {
            assert_eq!(without_dots(Path::new(p)), Path::new(to), "{p}");
        }
    }

    /// Windows drops "near\.." before following any link, so near\..\far is far beside near; the
    /// other systems go up from where near leads.
    #[cfg(unix)]
    #[test]
    fn goes_up_from_a_link_as_each_system_does() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().canonicalize().unwrap().join(format!("chemweave-network-dots-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real/deep")).unwrap();
        std::fs::write(dir.join("real/a.cdxml"), b"x").unwrap();
        symlink("//server/share", dir.join("far")).unwrap();
        symlink("real/deep", dir.join("near")).unwrap();
        assert!(on_network(&dir.join("near/../far/a.cdxml"), true, |_| false));
        assert!(!on_network(&dir.join("near/../far/a.cdxml"), false, |_| false));
        assert!(!on_network(&dir.join("far/../real/a.cdxml"), true, |_| false));
        assert!(!on_network(&dir.join("near/../a.cdxml"), false, |_| false));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// (a link to a share's path: only the link is read, so no share is needed)
    #[cfg(unix)]
    #[test]
    fn follows_links_until_one_leads_to_a_share() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().canonicalize().unwrap().join(format!("chemweave-network-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        std::fs::write(dir.join("real/a.cdxml"), b"x").unwrap();
        symlink("//server/share", dir.join("far")).unwrap();
        symlink("far/sub", dir.join("chain")).unwrap();
        symlink("real", dir.join("near")).unwrap();
        symlink("loop", dir.join("loop")).unwrap();
        let far = |p: &str| on_network(&dir.join(p), false, |_| false);
        assert!(far("far/a.cdxml"));
        assert!(far("chain/a.cdxml"));
        assert!(far("near/../far/a.cdxml"));
        assert!(far("loop/a.cdxml"));
        assert!(!far("near/a.cdxml"));
        assert!(!far("real/a.cdxml"));
        assert!(!far("gone/a.cdxml"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
