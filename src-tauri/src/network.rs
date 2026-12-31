//! Whether a file is on another computer, told without reading anything from that computer: a link
//! in a file, or a workspace opened from one, may point there, and reading it may sign this computer
//! in to a computer its writer chose, so the person is asked first (src/io/network-place.ts).

use std::path::{Component, Path, PathBuf};

/// The most links followed one after another (more is a loop).
const MAX_LINKS: usize = 40;

/// Whether `path` is on a mapped network drive (Windows) or in a folder a share is mounted on (macOS
/// and Linux), or reached through a link or a junction to another computer's share. True also when
/// that can't be told, so the person is asked.
#[tauri::command(async)]
pub fn path_on_network(path: String) -> bool {
    // (a share's path as written is one whatever it is made into)
    if is_share(&path) {
        return true;
    }
    // (in full, as it is made before it is opened: on Windows \folder and C:folder are on a drive too, and on
    // macOS and Linux a path with no "/" before it is from the folder the app works in)
    let path = match std::path::absolute(&path) {
        Ok(p) => p,
        Err(_) => return true,
    };
    let mounts = mounted();
    // (the list of what is mounted can't be read: it can't be told)
    let shared = |p: &Path| mounts.as_ref().is_none_or(|m| on_share(p, m, cfg!(target_os = "macos")));
    on_network(Path::new(&path), cfg!(windows), remote_drive, &shared)
}

/// `windows`: Windows takes ".." away with the name before it as written, before any link is followed
/// (link\..\a is a beside the link); macOS and Linux follow the link first.
/// `shared`: whether a path is in a folder a share is mounted on, told from its text alone.
fn on_network(path: &Path, windows: bool, remote_drive: fn(&str) -> bool, shared: &dyn Fn(&Path) -> bool) -> bool {
    let mut at = path.to_path_buf();
    for _ in 0..MAX_LINKS {
        let written = at.to_string_lossy().into_owned();
        if is_share(&written) || drive_letter(&written).is_some_and(|d| remote_drive(&d)) {
            return true;
        }
        if windows {
            at = without_dots(&at);
        }
        // (before any part of it is asked about: a share that is away may never answer. As written, and
        // with each ".." taken away, as either may name the folder)
        if shared(&at) || shared(&without_dots(&at)) {
            return true;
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

/// The kinds of file system that are another computer's, as macOS and Linux name them. autofs is a
/// folder whose shares are mounted as they are asked for (/net). A Windows disk seen from WSL (9p) is
/// this computer's own. macfuse, osxfuse and fuse alone don't say what is behind them (sshfs on macOS).
const SHARES: [&str; 24] = [
    "smbfs", "cifs", "smb3", "nfs", "nfs3", "nfs4", "afpfs", "webdav", "davfs", "ftp", "afs", "ceph", "ncpfs", "autofs", "gfs2", "lustre", "glusterfs", "beegfs", "gpfs", "ocfs2", "coda",
    "macfuse", "osxfuse", "fuse",
];

/// The kinds a program of this computer provides (fuse.<program>) that are this computer's own; any
/// other one may be anywhere (fuse.sshfs, fuse.rclone), so the person is asked.
const OWN_FUSE: [&str; 13] = [
    "fuse.portal", "fuse.lxcfs", "fuse.snapfuse", "fuse.squashfuse", "fuse.gocryptfs", "fuse.encfs", "fuse.cryfs", "fuse.veracrypt", "fuse.bindfs", "fuse.mergerfs", "fuse.unionfs", "fuse.ntfs-3g", "fuse.fuse-overlayfs",
];

fn far_kind(kind: &str) -> bool {
    SHARES.contains(&kind) || (kind.starts_with("fuse.") && !OWN_FUSE.contains(&kind))
}

/// Each folder something is mounted on, in the order mounted, and whether that is another computer's.
type Mounts = Vec<(PathBuf, bool)>;

/// What is mounted now; None when that can't be read. The system's own list: no share is asked.
#[cfg(target_os = "linux")]
fn mounted() -> Option<Mounts> {
    use std::os::unix::ffi::OsStringExt;
    let list = std::fs::read("/proc/self/mountinfo").ok()?;
    Some(mountinfo(&list, |b| PathBuf::from(std::ffi::OsString::from_vec(b))))
}

/// (kept for two seconds: a workspace asks about each file it lists at once, and this starts a program)
#[cfg(target_os = "macos")]
fn mounted() -> Option<Mounts> {
    use std::time::{Duration, Instant};
    static LAST: std::sync::Mutex<Option<(Instant, Mounts)>> = std::sync::Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, mounts)) = last.as_ref().filter(|(at, _)| at.elapsed() < Duration::from_secs(2)) {
        return Some(mounts.clone());
    }
    let out = std::process::Command::new("/sbin/mount").output().ok().filter(|o| o.status.success())?;
    let mounts = mount_lines(&String::from_utf8_lossy(&out.stdout));
    *last = Some((Instant::now(), mounts.clone()));
    Some(mounts)
}

/// (Windows' shares are known by their paths and drives; an iPad has none in a file's path)
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn mounted() -> Option<Mounts> {
    Some(Vec::new())
}

/// Linux's /proc/self/mountinfo (proc(5)): "36 35 98:0 / /mnt/data rw,noatime master:1 - ext4 /dev/sda1 rw",
/// the fifth field the folder, with a space in it written \040, and the kind after the lone dash.
#[cfg_attr(not(any(target_os = "linux", test)), allow(dead_code))]
fn mountinfo(list: &[u8], to_path: impl Fn(Vec<u8>) -> PathBuf) -> Mounts {
    list.split(|&b| b == b'\n')
        .filter_map(|line| {
            let mut parts = line.split(|&b| b == b' ');
            let folder = parts.nth(4)?;
            let kind = parts.skip_while(|p| *p != b"-").nth(1)?;
            Some((to_path(unescaped(folder)), std::str::from_utf8(kind).is_ok_and(far_kind)))
        })
        .collect()
}

/// A folder as mountinfo writes it, with each \ooo (three octal digits) made its byte again.
fn unescaped(text: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    let mut i = 0;
    while i < text.len() {
        let code = text.get(i + 1..i + 4).filter(|d| text[i] == b'\\' && d.iter().all(|c| (b'0'..=b'7').contains(c)));
        match code.map(|d| d.iter().fold(0u32, |n, c| n * 8 + u32::from(c - b'0'))).and_then(|n| u8::try_from(n).ok()) {
            Some(b) => {
                out.push(b);
                i += 4;
            }
            None => {
                out.push(text[i]);
                i += 1;
            }
        }
    }
    out
}

/// What macOS's mount says: "//jdoe@server/share on /Volumes/share (smbfs, nodev, nosuid)".
#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
fn mount_lines(text: &str) -> Mounts {
    let mut out = Mounts::new();
    for line in text.lines() {
        let Some((rest, kind)) = line.rsplit_once(" (") else { continue };
        let far = far_kind(kind.split([',', ')']).next().unwrap_or_default().trim());
        // (a share's own name can hold " on /" too, "//server/Data on /old on /Volumes/Data": each place
        // the folder may start is taken for it, as asking once too often is the safe side)
        for (at, _) in rest.match_indices(" on /").take(if far { usize::MAX } else { 1 }) {
            out.push((PathBuf::from(&rest[at + 4..]), far));
        }
    }
    out
}

/// A path as macOS compares names: capitals don't matter, nor whether an accent is one character with its
/// letter or written after it (each run of characters outside ASCII, with a letter an accent follows, is
/// one "?" here: enough to tell a share by). What is under / is in /System/Volumes/Data as well.
fn as_macos_compares(path: &Path) -> PathBuf {
    let mut out = String::new();
    for c in path.to_string_lossy().to_lowercase().chars() {
        if c.is_ascii() {
            out.push(c);
            continue;
        }
        if ('\u{300}'..='\u{36f}').contains(&c) && out.ends_with(|b: char| b.is_ascii_alphanumeric()) {
            out.pop();
        }
        if !out.ends_with('?') {
            out.push('?');
        }
    }
    match Path::new(&out).strip_prefix("/system/volumes/data") {
        Ok(rest) => Path::new("/").join(rest),
        Err(_) => PathBuf::from(out),
    }
}

/// Whether `path` is in a folder of another computer: the mount nearest to it decides (the last one
/// made, of two on one folder). `macos`: names are compared as macOS does; of two folders that can't be
/// told apart so, one of another computer decides.
fn on_share(path: &Path, mounts: &[(PathBuf, bool)], macos: bool) -> bool {
    let plain = |p: &Path| if macos { as_macos_compares(p) } else { p.to_path_buf() };
    let path = plain(path);
    let mut nearest: Option<(usize, bool, &Path)> = None;
    for (folder, far) in mounts {
        let as_compared = plain(folder);
        let depth = as_compared.components().count();
        if !path.starts_with(&as_compared) {
            continue;
        }
        nearest = match nearest {
            Some((d, ..)) if d > depth => nearest,
            Some((d, was, other)) if d == depth && other != folder => Some((depth, was || *far, folder)),
            _ => Some((depth, *far, folder)),
        };
    }
    nearest.is_some_and(|(_, far, _)| far)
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
    use super::{drive_letter, is_share, mount_lines, mountinfo, on_network, on_share, target_as_path, without_dots};
    use std::path::{Path, PathBuf};

    /// (nothing mounted from another computer)
    fn none(_: &Path) -> bool {
        false
    }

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
        assert!(on_network(Path::new(r"Z:\a.cdxml"), false, |d| d == r"Z:\", &none));
        assert!(!on_network(Path::new(r"Q:\no such folder\a.cdxml"), false, |d| d == r"Z:\", &none));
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
        assert!(on_network(&dir.join("near/../far/a.cdxml"), true, |_| false, &none));
        assert!(!on_network(&dir.join("near/../far/a.cdxml"), false, |_| false, &none));
        assert!(!on_network(&dir.join("far/../real/a.cdxml"), true, |_| false, &none));
        assert!(!on_network(&dir.join("near/../a.cdxml"), false, |_| false, &none));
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
        let far = |p: &str| on_network(&dir.join(p), false, |_| false, &none);
        assert!(far("far/a.cdxml"));
        assert!(far("chain/a.cdxml"));
        assert!(far("near/../far/a.cdxml"));
        assert!(far("loop/a.cdxml"));
        assert!(!far("near/a.cdxml"));
        assert!(!far("real/a.cdxml"));
        assert!(!far("gone/a.cdxml"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    // (the lines are made up in the form proc(5) gives)
    #[test]
    fn knows_a_share_mounted_on_linux() {
        let list = b"22 1 8:1 / / rw,relatime shared:1 - ext4 /dev/sda1 rw\n\
            40 22 0:50 / /mnt/lab\\040drive rw,relatime shared:2 - cifs //server/share rw\n\
            41 40 8:2 / /mnt/lab\\040drive/disk rw - ext4 /dev/sdb1 rw\n\
            42 22 0:51 / /home/jdoe/remote rw shared:3 master:4 - fuse.sshfs jdoe@server: rw\n\
            43 22 0:52 / /mnt/c rw - 9p C:\\134 rw\n\
            44 22 0:53 / /mnt/kept rw - fuse.gocryptfs /home/jdoe/kept rw\n\
            45 22 0:54 / /mnt/bucket rw - fuse.some-new-kind bucket rw\n\
            not a line\n";
        let m = mountinfo(list, |b| PathBuf::from(String::from_utf8(b).unwrap()));
        assert_eq!(m.len(), 7);
        for (p, far) in [("/mnt/lab drive/a.cdxml", true), ("/mnt/lab drive/disk/a.cdxml", false), ("/home/jdoe/remote/a.cdxml", true), ("/home/jdoe/a.cdxml", false), ("/mnt/lab drives/a.cdxml", false), ("/mnt/c/a.cdxml", false), ("/mnt/kept/a.cdxml", false), ("/mnt/bucket/a.cdxml", true)] {
            assert_eq!(on_share(Path::new(p), &m, false), far, "{p}");
        }
    }

    #[test]
    fn knows_a_share_mounted_on_macos() {
        let text = "/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)\n\
            //jdoe@server/share on /Volumes/Lab (old) (smbfs, nodev, nosuid, mounted by jdoe)\n\
            /dev/disk4s1 on /Volumes/Stick (msdos, local, nodev)\n\
            /dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled)\n\
            //jdoe@server/cafe on /Volumes/Caf\u{e9} (smbfs, nodev)\n\
            jdoe@server: on /Volumes/remote (macfuse, nodev)\n\
            map -hosts on /net (autofs, nosuid, automounted)\n";
        let m = mount_lines(text);
        assert_eq!(m.len(), 7);
        for (p, far) in [("/Volumes/Lab (old)/a.cdxml", true), ("/volumes/LAB (OLD)/a.cdxml", true), ("/Volumes/Stick/a.cdxml", false), ("/net/server/a.cdxml", true), ("/Users/jdoe/a.cdxml", false), ("/Volumes/Cafe\u{301}/a.cdxml", true), ("/Volumes/Cafe/a.cdxml", false), ("/Volumes/remote/a.cdxml", true), ("/System/Volumes/Data/Volumes/Lab (old)/a.cdxml", true), ("/System/Volumes/Data/Users/jdoe/a.cdxml", false)] {
            assert_eq!(on_share(Path::new(p), &m, true), far, "{p}");
        }
    }

    #[test]
    fn a_share_whose_name_holds_on_and_a_slash_is_known_on_macos() {
        let m = mount_lines("//jdoe@server/Data on /old on /Volumes/Data (smbfs, nodev, nosuid)\n/dev/disk3s1 on / (apfs, local, journaled)");
        assert!(on_share(Path::new("/Volumes/Data/a.cdxml"), &m, true));
        assert!(!on_share(Path::new("/Users/jdoe/a.cdxml"), &m, true));
    }

    #[cfg(unix)]
    #[test]
    fn a_path_from_the_folder_the_app_works_in_is_followed_from_there() {
        use std::os::unix::fs::symlink;
        let dir = std::env::temp_dir().canonicalize().unwrap().join(format!("chemweave-network-from-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("real")).unwrap();
        std::fs::write(dir.join("real/a.cdxml"), b"x").unwrap();
        symlink("//server/share", dir.join("far")).unwrap();
        let up = "../".repeat(std::env::current_dir().unwrap().canonicalize().unwrap().components().count() - 1);
        let from_here = |p: &str| format!("{up}{}", dir.join(p).strip_prefix("/").unwrap().display());
        assert!(super::path_on_network(from_here("far/a.cdxml")));
        assert!(!super::path_on_network(from_here("real/a.cdxml")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_path_that_goes_through_a_share_is_on_it() {
        let m = vec![(PathBuf::from("/"), false), (PathBuf::from("/no such mount"), true)];
        let shared = |p: &Path| on_share(p, &m, false);
        // (nothing is there: known without asking for it)
        assert!(on_network(Path::new("/no such mount/a.cdxml"), false, |_| false, &shared));
        assert!(on_network(Path::new("/tmp/../no such mount/a.cdxml"), false, |_| false, &shared));
        assert!(!on_network(Path::new("/no such folder/a.cdxml"), false, |_| false, &shared));
    }
}
