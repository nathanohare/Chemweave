// SI projects kept as one file (.chemsi): a zip of the project folder, as a .docx is a zip of
// Word's parts. Inside is exactly the folder Chem SI Assistant uses (project.json, sections/ and
// so on), so renaming the file to .zip and unzipping it gives that folder back.
//
// While a project file is open, Chemweave works in a copy of its folder unpacked into the app's
// own data folder (si-working/<id>/), so editing is as quick as in a folder project, and saving
// packs that folder back into the file. The copy stays after a crash, so its changes can be
// recovered; it is deleted when the project closes.
//
// Packing writes a new file beside the old one and then puts it in the old one's place, so a
// failure (a full disk, the computer turned off) never leaves half a project file.

use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipArchive, ZipWriter};

use crate::folders::{rename_retrying, rename_retrying_unless};

/// The project's own file, by which a project folder is known.
const PROJECT_FILE: &str = "project.json";
/// The most files a project file may hold (one with more is not an SI project).
const MAX_ENTRIES: usize = 200_000;
/// The most a project file may unpack to: 64 GB (a "zip bomb" stops here rather than filling the disk).
const MAX_UNPACKED: u64 = 64 << 30;
/// Files that are compressed already are stored as they are: compressing them again only takes time.
const STORED: &[&str] = &["pdf", "png", "jpg", "jpeg", "gif", "zip", "docx", "xlsx", "pptx", "7z", "gz", "mp4", "tif", "tiff", "webp", "chemsi", "cdx"];

/// Where unpacked project files are worked on: the "Chemweave Data" folder of a portable copy
/// (the work, which can be unpublished, stays on the stick and not on the computer it is plugged
/// into), otherwise the app's own data folder.
fn working_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = working_root_in(crate::portable::settings_folder(), None) {
        return Ok(dir);
    }
    let dir = app.path().app_local_data_dir().map_err(|e| format!("No data folder: {e}"))?;
    working_root_in(None, Some(&dir)).ok_or_else(|| "No data folder.".to_string())
}

/// Every place working copies may be: where new ones go, and, for a portable copy, the computer's
/// own folder where an earlier version put them (crash copies left there can still be offered back
/// and deleted). A test copy keeps to its own: the ones in the computer's folder are the person's.
fn working_roots(app: &tauri::AppHandle) -> Result<Vec<PathBuf>, String> {
    use tauri::Manager;
    let first = working_root(app)?;
    if crate::test_copy::on() {
        return Ok(vec![first]);
    }
    let local = app.path().app_local_data_dir().ok();
    let mut roots = vec![first];
    for old in working_roots_in(None, local.as_deref()) {
        if !roots.contains(&old) {
            roots.push(old);
        }
    }
    Ok(roots)
}

/// Every working root for a portable copy's data folder and the computer's own data folder
/// (without repeats when both are the same).
fn working_roots_in(portable: Option<&Path>, local: Option<&Path>) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(dir) = working_root_in(portable, None) {
        roots.push(dir);
    }
    if let Some(old) = working_root_in(None, local) {
        if !roots.contains(&old) {
            roots.push(old);
        }
    }
    roots
}

/// The working root for a portable copy's data folder if it has one, else inside the app's data folder.
fn working_root_in(portable: Option<&Path>, local: Option<&Path>) -> Option<PathBuf> {
    portable.or(local).map(|d| d.join("si-working"))
}

/// Whether a path has no "." or ".." in it.
fn plain(p: &Path) -> bool {
    !p.components().any(|c| matches!(c, Component::ParentDir | Component::CurDir))
}

/// Whether a path in a zip has a Windows device name ("NUL", "COM1", "aux.cdxml") as one of its
/// folders or its file name: on Windows such a file can't be made (File::create would open the
/// device), so `unpack` renames it there (windows_safe_name).
#[cfg(test)]
fn has_device_name(rel: &Path) -> bool {
    rel.components().any(|c| matches!(c, Component::Normal(n) if crate::windows_device_path(&n.to_string_lossy())))
}

/// A name for a new working folder: when, and which run of the app, so two never meet.
pub(crate) fn fresh_id() -> String {
    let t = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    format!("{}-{}-{}", t.as_secs(), t.subsec_nanos(), std::process::id())
}

/// A file name that is safe on every system, for the folder the project is unpacked into
/// (its name is the project's name where project.json gives no title).
fn safe_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c }).collect();
    // (no space or dot at either end, also after the cut to 120 characters)
    let tidy = |s: &str| s.trim_end_matches(|c: char| c == '.' || c.is_whitespace()).trim_start().to_string();
    let cut: String = tidy(&s).chars().take(120).collect();
    let s = tidy(&cut);
    if s.is_empty() {
        return "SI Project".to_string();
    }
    // (a Windows device name, "CON" or "aux.data", can't be a folder's name there, on any system
    // the project was made on: it gets a "_" in front)
    if crate::windows_device_path(&s) { format!("_{s}") } else { s }
}

/// A zipped name as the file it is unpacked to, for telling names apart: folders split at "/" or
/// "\\", empty and "." parts dropped, in lower case ("sections//AUX.cdxml" is "sections/aux.cdxml").
#[cfg(test)]
fn name_key(name: &str) -> String {
    name.split(['/', '\\']).filter(|p| !p.is_empty() && *p != ".").collect::<Vec<_>>().join("/").to_lowercase()
}

/// The most folders and file a zipped name may have: an SI project nests only a few deep.
const MAX_NAME_PARTS: usize = 64;
/// The folder paths planning an unpack may hold, all files together, in bytes (as unpack-memory.ts).
const MAX_PLAN_CHARS: usize = 24_000_000;

/// Whether `dir` treats upper- and lower-case names as the same file (Windows, and most macOS volumes).
/// Read from the nearest folder name with letters in `dir`'s path, its case turned round, so
/// nothing is written: a probe file made in `dir` and not removed would be unpacked into the project.
/// (Unix only, where folders are told apart by device and inode; on Windows `unpack` takes every
/// folder as case-insensitive without asking.)
fn dir_is_case_insensitive(dir: &Path) -> bool {
    for d in dir.ancestors() {
        let Some(name) = d.file_name().and_then(|n| n.to_str()) else { continue };
        let flipped: String = name.chars().map(|c| if c.is_ascii_lowercase() { c.to_ascii_uppercase() } else { c.to_ascii_lowercase() }).collect();
        if flipped == name {
            continue;
        }
        let (Ok(a), Ok(b)) = (std::fs::metadata(d), std::fs::metadata(d.with_file_name(&flipped))) else { return false };
        return same_file(&a, &b);
    }
    false
}

/// A zipped name as the names of its folders and file, split at "/" or "\\" with empty and "."
/// parts dropped; None when it would leave the folder (a ".." in it) or is nothing.
fn zipped_names(raw: &str) -> Option<Vec<String>> {
    let mut out = Vec::new();
    for part in raw.split(['/', '\\']) {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return None;
        }
        out.push(part.to_string());
    }
    (!out.is_empty()).then_some(out)
}

/// One folder or file name as Windows can make it: the characters it refuses (<>:"|?* and
/// control characters, a ":" also being a drive or a file's hidden stream there) as "_", a dot or
/// space at the end (which Windows drops) with "_" after it, and a device name ("NUL", "aux.cdxml")
/// with "_" in front. A name Windows can make as it is comes back unchanged.
fn windows_safe_name(n: &str) -> String {
    let mut s: String = n.chars().map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c }).collect();
    if s.ends_with('.') || s.ends_with(' ') {
        s.push('_');
    }
    if crate::windows_device_path(&s) {
        s = format!("_{s}");
    }
    s
}

/// A name cut to fit Windows' 255 characters (UTF-16 units) for a folder or file name, keeping its
/// extension: a name made longer by renaming ("_" in front) still fits.
fn fit_name(s: String) -> String {
    fit_to(s, char::len_utf16)
}

/// A name as this system's disks can hold it, so a long name in another alphabet, or one from a zip
/// made elsewhere, doesn't stop the whole file from opening: cut to 255 UTF-16 units on Windows
/// (fit_name) and to 255 bytes elsewhere. 255 bytes is Linux's limit (NAME_MAX). Apple gives no one
/// limit for macOS, as it differs by the disk's format (https://developer.apple.com/forums/thread/726970),
/// so the shorter count is used there too: a name of 255 UTF-8 bytes is never over 255 UTF-16 units.
fn fit_disk(s: String) -> String {
    if cfg!(windows) { fit_name(s) } else { fit_to(s, char::len_utf8) }
}

/// A name cut to 255 of what `size` counts, keeping its extension.
fn fit_to(s: String, size: fn(char) -> usize) -> String {
    const MOST: usize = 255;
    let count = |t: &str| t.chars().map(size).sum::<usize>();
    if count(&s) <= MOST {
        return s;
    }
    let (stem, ext) = match s.rfind('.') {
        // (16 UTF-16 units at most, as unpack-memory.ts counts them)
        Some(i) if i > 0 && count(&s[i..]) <= 16 => (&s[..i], &s[i..]),
        _ => (s.as_str(), ""),
    };
    let room = MOST.saturating_sub(count(ext));
    let mut out = String::new();
    let mut used = 0;
    for c in stem.chars() {
        if used + size(c) > room {
            break;
        }
        used += size(c);
        out.push(c);
    }
    out.push_str(ext);
    // (a name cut to end in a space or a dot again, which Windows drops, ends in "_" instead, as
    // windows_safe_name's own)
    if out.ends_with(['.', ' ']) {
        out.pop();
        out.push('_');
    }
    out
}

/// `base` told apart from a name already there, the `n`th try: `n` "_" in front, cut to fit again; or,
/// once one more "_" no longer changes the cut name (all "_" by then), the count in front ("_1___…").
/// (as ids.ts bumpedName)
fn bumped_name(base: &str, n: usize, fit: fn(String) -> String) -> String {
    if n == 0 {
        return base.to_string();
    }
    let more = fit(format!("{}{base}", "_".repeat(n)));
    if more == fit(format!("{}{base}", "_".repeat(n - 1))) { fit(format!("_{n}{base}")) } else { more }
}

/// One folder or file name as it is unpacked on Windows: made safe (windows_safe_name) and cut to
/// Windows' 255 characters (fit_name), as a name too long for Windows can't be made there either
/// (as unpack-memory.ts safeSegment).
fn seg_name(n: &str) -> String {
    let safe = windows_safe_name(n);
    let cut = fit_name(safe.clone());
    if cut == safe {
        return safe;
    }
    // (a cut can end in a space or dot, which Windows drops, or leave a device name, "aux    .x": made safe again)
    let tidy = |t: &str| -> String {
        let t = t.trim_end_matches([' ', '.']);
        if t.is_empty() { "_".to_string() } else { t.to_string() }
    };
    let t = tidy(&cut);
    if crate::windows_device_path(&t) { tidy(&fit_name(format!("_{t}"))) } else { t }
}

/// The folders at the project's top that Chemweave puts its own files in, and leaves out of its
/// copies by those very names (build/ from a saved file, snapshots/ from a snapshot).
const OWN_FOLDERS: &[&str] = &["build", "snapshots"];

/// What a rename note puts between the two paths: no file name can hold it, so the paths are
/// always told apart, however a name is spelled (src/si/ids.ts RENAME_MARK).
pub const RENAME_MARK: &str = "\u{0}";

/// The names a project keeps its own things under at its top, whether or not the project holds
/// them yet: a file moved in from beside the project's folder is never given one of these, or it
/// would stand where the project's own front matter, sections or settings go (unpack-memory.ts
/// PROJECT_TOPS).
const PROJECT_TOPS: &[&str] = &[
    "project.json",
    "references.json",
    "dictionary.txt",
    "chemweave-custom-text.json",
    "chemweave-flags.json",
    "chemweave-preview-format.json",
    "chemweave-styles.json",
    "chemweave-history.json",
    "chemweave-history",
    "agents.md",
    "sections",
    "front",
    "manuscript",
    "trash",
];

/// The tail of a Word snapshot's name (snapshot-docx.ts SNAPSHOT_TAIL), which a project file leaves out.
const SNAPSHOT_TAIL: &str = " (Snapshot).docx";
/// The name a Word snapshot is given where the project's title gives none (snapshot-docx.ts SNAPSHOT_FALLBACK).
const SNAPSHOT_FALLBACK: &str = "SI Snapshot.docx";

/// Whether the project file would leave a name out at the project's top: another project file, or
/// a Word snapshot, which is made again from the project. Moving such a file into the project
/// would promise to keep it where the next save would drop it.
fn packing_drops(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".chemsi") || name == SNAPSHOT_FALLBACK || name.ends_with(SNAPSHOT_TAIL)
}

/// Which of OWN_FOLDERS a zip holds at its project's top, and how deep that top is (0, or 1 for a zip
/// of the folder), from its entries as names and whether each is a folder. On a disk that doesn't
/// tell case apart, a Build/ of the person's own beside build/ would be unpacked into it and lost
/// with it at the next save, so `unpack` gives it a name of its own (own_folder_name).
fn own_folders_in<'a>(entries: impl Iterator<Item = (&'a [String], bool)> + Clone) -> (Vec<String>, Vec<&'static str>) {
    let project = |n: &String| n.eq_ignore_ascii_case(PROJECT_FILE);
    let mut tops: std::collections::BTreeMap<String, &'a String> = std::collections::BTreeMap::new();
    let mut at_top = false;
    for (parts, is_dir) in entries.clone() {
        match parts {
            [f] if !is_dir && project(f) => at_top = true,
            [top, f] if !is_dir && project(f) => {
                tops.entry(top.to_lowercase()).or_insert(top);
            }
            _ => {}
        }
    }
    let root: Vec<String> = if !at_top && tops.len() == 1 { tops.into_keys().collect() } else { Vec::new() };
    let own = OWN_FOLDERS
        .iter()
        .copied()
        .filter(|own| {
            entries.clone().any(|(parts, is_dir)| {
                parts.get(root.len()).is_some_and(|n| n == own) && (is_dir || parts.len() > root.len() + 1) && under_root(parts, &root)
            })
        })
        .collect();
    (root, own)
}

/// Whether a zipped path starts with the project's own folder `root` (in lower case).
fn under_root(parts: &[String], root: &[String]) -> bool {
    parts.len() >= root.len() && root.iter().zip(parts).all(|(r, p)| p.to_lowercase() == *r)
}

/// The name a folder at the project's top gets when it is one of `own` in other letter case (Build/
/// beside build/): with "_" in front, as other names that can't be kept get. None for any other folder.
fn own_folder_name(parts: &[String], depth: usize, root: &[String], own: &[&str]) -> Option<String> {
    let name = &parts[depth];
    (depth == root.len() && under_root(parts, root) && own.iter().any(|o| name != o && name.eq_ignore_ascii_case(o))).then(|| format!("_{name}"))
}

/// Unpack the zip at `file` into `into` (which must not hold anything yet). Gives where the
/// project's own folder is in it: `into` itself, or the one folder inside that holds the
/// project.json (a zip of the folder, as Chem SI Assistant's snapshots are).
/// Also gives the zipped names that were renamed as they were unpacked, each the two paths with
/// RENAME_MARK between them (shown as "sections/aux.cdxml → sections/_aux.cdxml"). With `rename_devices` (on Windows), a file or folder named like a
/// Windows device, or with a name Windows can't make ("Scheme 1: overview.cdxml"), is unpacked
/// under a name it can (windows_safe_name): writing it as it is would write to the device, or
/// fail, and leaving it out would lose it at the next save, which packs the folder again. (The
/// zip library's own check of names leaves all of these out on Windows, so its names are read
/// here instead, with the same "..", root and drive checks.) Where names in any letter case are one
/// file, a Build/ or Snapshots/ beside the build/ or snapshots/ in the zip is renamed too
/// (own_folder_name).
pub(crate) fn unpack(file: &Path, into: &Path, rename_devices: bool) -> Result<(PathBuf, Vec<String>, Vec<String>), String> {
    let mut renamed: Vec<String> = Vec::new();
    // (only an ordinary file, links followed: a pipe or a device dropped or opened in its place is refused, not waited on)
    if cfg!(windows) && crate::windows_device_path(&file.to_string_lossy()) {
        return Err(format!("{} is not an SI project file (it is not an ordinary file).", file.display()));
    }
    let meta = std::fs::metadata(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
    if !meta.is_file() {
        return Err(format!("{} is not an SI project file (it is {}).", file.display(), if meta.is_dir() { "a folder" } else { "not an ordinary file" }));
    }
    let f = crate::open_without_waiting(file).map_err(|e| format!("Could not open {}: {e}", file.display()))?;
    if !f.metadata().is_ok_and(|m| m.is_file()) {
        return Err(format!("{} is not an SI project file (it is not an ordinary file).", file.display()));
    }
    let mut zip = ZipArchive::new(std::io::BufReader::new(f)).map_err(|e| format!("{} is not an SI project file (it could not be read as a zip: {e}).", file.display()))?;
    if zip.len() > MAX_ENTRIES {
        return Err(format!("{} holds too many files ({}) to be an SI project.", file.display(), zip.len()));
    }
    std::fs::create_dir_all(into).map_err(|e| format!("Could not make the folder {}: {e}", into.display()))?;
    let mut total: u64 = 0;
    let mut buf = vec![0u8; 1 << 20];
    let case_insensitive = rename_devices || dir_is_case_insensitive(into);
    struct PlannedEntry {
        index: usize,
        parts: Vec<String>,
        is_dir: bool,
        mapped_dirs: Vec<String>,
        mapped_key: String,
        skipped: bool,
        /// Written as it is kept (no "./" or "//" in its zipped name).
        plain: bool,
        /// Whether its name in the zip starts at the top of a disk ("/x").
        from_top: bool,
    }
    let key_of = |s: &str| if case_insensitive { s.to_lowercase() } else { s.to_string() };
    let join_key = |parent: &str, seg: &str| -> String {
        let k = key_of(seg);
        if parent.is_empty() { k } else { format!("{parent}/{k}") }
    };
    let mut planned: Vec<PlannedEntry> = Vec::with_capacity(zip.len());
    let mut plan_chars: usize = 0;
    let mut plan_dirs: std::collections::HashSet<String> = std::collections::HashSet::new();
    for i in 0..zip.len() {
        let e = zip.by_index_raw(i).map_err(|e| format!("{} could not be read (file {} of it: {e}).", file.display(), i + 1))?;
        if e.is_symlink() {
            continue;
        }
        let is_dir = e.is_dir();
        let parts: Vec<String> = if rename_devices {
            let Ok(raw) = e.name().map(|n| n.into_owned()) else { continue };
            let Some(parts) = zipped_names(&raw) else { continue };
            parts
        } else {
            let Some(rel) = e.enclosed_name() else { continue };
            if !plain(&rel) || rel.as_os_str().is_empty() {
                continue;
            }
            let mut parts = Vec::new();
            let mut ok = true;
            for c in rel.components() {
                match c {
                    Component::Normal(s) => parts.push(s.to_string_lossy().into_owned()),
                    _ => {
                        ok = false;
                        break;
                    }
                }
            }
            if !ok || parts.is_empty() {
                continue;
            }
            parts
        };
        // (no SI project nests folders this deep; a zip that does is refused rather than planned, which
        // would hold every one of its folder paths)
        if parts.len() > MAX_NAME_PARTS {
            return Err(format!("{} could not be opened: a file in it is nested {MAX_NAME_PARTS} or more folders deep; SI projects are never nested that deep.", file.display()));
        }
        // (and the folder paths planning holds, all files together: many deep trees side by side,
        // each under the depth limit, would still hold millions of them)
        // (each folder counted once, as planning keeps it, so a big shallow project is never refused)
        let mut key = String::new();
        for (d, p) in parts.iter().enumerate() {
            if d > 0 {
                key.push('/');
            }
            key.push_str(&p.to_lowercase());
            if d + 1 == parts.len() {
                plan_chars += key.len();
            } else if plan_dirs.insert(key.clone()) {
                plan_chars += key.len();
            }
        }
        if plan_chars > MAX_PLAN_CHARS {
            return Err(format!("{} could not be opened: it holds too many deeply nested folders; SI projects are never nested that deep.", file.display()));
        }
        let plain = e.name().map(|n| n.replace('\\', "/") == parts.join("/")).unwrap_or(false);
        let from_top = e.name().map(|n| n.starts_with(['/', '\\'])).unwrap_or(false);
        planned.push(PlannedEntry { index: i, parts, is_dir, mapped_dirs: Vec::new(), mapped_key: String::new(), skipped: false, plain, from_top });
    }
    // (the project's own file by its exact name first, so a PROJECT.JSON beside it is the one renamed;
    // and of two such, the one written plainly, so "project.json" is kept and "./project.json" is
    // the one renamed)
    // (other files keep the zip's order, but one named from the top of a disk, "/sections/a/text.md", comes last,
    // so it never takes the name of the project's own sections/a/text.md)
    planned.sort_by_key(|p| {
        let project = p.parts.last().map(|n| n.as_str()) == Some(PROJECT_FILE);
        (!project, !(project && p.plain), p.from_top)
    });
    // (resolve folders one level at a time against mapped paths so every unmodified folder or file
    // under a mapped parent reserves its name before renamed folders at that level are allocated,
    // e.g. "NUL/AUX/1.txt" and "NUL/_AUX/2.txt" never merge into "_NUL/_AUX/")
    let mut reserved: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut mapped_dirs: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut dir_map: std::collections::HashMap<(String, String), String> = std::collections::HashMap::new();
    // (how many "_" a renamed name last needed: the next of the same name starts there, so many
    // spellings of one name, "x/aux.txt", "x//aux.txt" ..., don't each try every count again)
    let mut bumps: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let fit: fn(String) -> String = if rename_devices { fit_name } else { fit_disk };
    // (a name as it is unpacked: made safe on Windows; elsewhere only cut when the disk can't hold it)
    let seg = |n: &str| if rename_devices { seg_name(n) } else { fit_disk(n.to_string()) };
    let (root_key, own) = if case_insensitive { own_folders_in(planned.iter().map(|p| (p.parts.as_slice(), p.is_dir))) } else { (Vec::new(), Vec::new()) };
    // (a folder's or a file's name as it is unpacked, before it is told apart from the others there)
    let want = |parts: &[String], depth: usize, is_seg_dir: bool| -> String {
        let raw = &parts[depth];
        if let Some(n) = is_seg_dir.then(|| own_folder_name(parts, depth, &root_key, &own)).flatten() {
            return n;
        }
        seg(raw)
    };
    let mut active: Vec<usize> = (0..planned.len()).collect();
    let mut depth = 0usize;
    while !active.is_empty() {
        for &idx in &active {
            let p = &planned[idx];
            let raw = &p.parts[depth];
            let is_seg_dir = p.is_dir || depth + 1 < p.parts.len();
            let unchanged = want(&p.parts, depth, is_seg_dir) == *raw;
            if unchanged {
                let child_key = join_key(&p.mapped_key, raw);
                reserved.insert(child_key.clone());
                if is_seg_dir {
                    mapped_dirs.insert(child_key);
                }
            }
        }
        for &idx in &active {
            let is_seg_dir = planned[idx].is_dir || depth + 1 < planned[idx].parts.len();
            if !is_seg_dir {
                continue;
            }
            let raw = planned[idx].parts[depth].clone();
            let parent_key = planned[idx].mapped_key.clone();
            let n = want(&planned[idx].parts, depth, true);
            let chosen = if n == raw {
                n
            } else {
                // (by the name's key, as unchanged folders merge: on Windows "NUL/" and "nul/" are one folder)
                let map_key = (parent_key.clone(), key_of(&raw));
                if let Some(existing) = dir_map.get(&map_key) {
                    existing.clone()
                } else {
                    let base = n;
                    let start_key = join_key(&parent_key, &base);
                    let mut bump = bumps.get(&start_key).copied().unwrap_or(0);
                    let mut found_dir: Option<(String, String)> = None;
                    while bump <= 1000 {
                        let cand = bumped_name(&base, bump, fit);
                        let cand_key = join_key(&parent_key, &cand);
                        let cand_path: PathBuf = planned[idx].mapped_dirs.iter().chain(std::iter::once(&cand)).collect();
                        if !(into.join(&cand_path).exists() || reserved.contains(&cand_key)) {
                            found_dir = Some((cand, cand_key));
                            break;
                        }
                        bump += 1;
                    }
                    if let Some((cand, cand_key)) = found_dir {
                        bumps.insert(start_key, bump);
                        reserved.insert(cand_key.clone());
                        mapped_dirs.insert(cand_key);
                        dir_map.insert(map_key, cand.clone());
                        cand
                    } else {
                        // (refused rather than left out, so a later save never loses the folder)
                        return Err(format!("{} could not be opened: no name was left for its folder \"{raw}\".", file.display()));
                    }
                }
            };
            let next_key = join_key(&parent_key, &chosen);
            planned[idx].mapped_dirs.push(chosen);
            planned[idx].mapped_key = next_key;
        }
        depth += 1;
        active.retain(|&idx| !planned[idx].skipped && depth < planned[idx].parts.len());
    }
    let mut noted: std::collections::HashSet<String> = std::collections::HashSet::new();
    // (the files made so far in this unpack, keyed by mapped path: none is made twice, so a
    // second entry for the same file is renamed rather than written over it)
    let mut written: std::collections::HashSet<String> = std::collections::HashSet::new();
    // (renamed folder entries: noted at the end when no file in them was, so an empty "NUL/" isn't renamed unsaid)
    let mut folder_notes: Vec<(String, String)> = Vec::new();
    for p in planned {
        if p.skipped {
            continue;
        }
        let mut entry = zip.by_index(p.index).map_err(|e| format!("{} could not be read (file {} of it: {e}).", file.display(), p.index + 1))?;
        if entry.is_symlink() {
            continue;
        }
        let rel: PathBuf = if p.is_dir {
            let rel: PathBuf = p.mapped_dirs.iter().collect();
            let orig_path = p.parts.join("/");
            let final_path = rel.to_string_lossy().replace('\\', "/");
            if final_path != orig_path {
                folder_notes.push((orig_path, final_path));
            }
            rel
        } else {
            let orig_last = p.parts.last().unwrap();
            let safe_last = seg(orig_last);
            let file_changed = safe_last != *orig_last;
            let mut rel: PathBuf = p.mapped_dirs.iter().collect();
            rel.push(&safe_last);
            let rel_key = join_key(&p.mapped_key, &safe_last);
            let mut chosen_key = rel_key.clone();
            if file_changed || written.contains(&rel_key) || mapped_dirs.contains(&rel_key) || into.join(&rel).exists() {
                let mut n = bumps.get(&rel_key).copied().unwrap_or(0);
                if !file_changed && n == 0 {
                    n = 1;
                }
                loop {
                    let cand_last = bumped_name(&safe_last, n, fit);
                    rel.set_file_name(&cand_last);
                    chosen_key = join_key(&p.mapped_key, &cand_last);
                    if !(into.join(&rel).exists() || reserved.contains(&chosen_key) || written.contains(&chosen_key) || mapped_dirs.contains(&chosen_key)) {
                        break;
                    }
                    n += 1;
                    // (a zip made to use up every name: refused rather than left out, so a later save
                    // never loses the file)
                    if n > 1000 {
                        return Err(format!("{} could not be opened: no name was left for its file \"{}\".", file.display(), p.parts.join("/")));
                    }
                }
                bumps.insert(rel_key, n);
            }
            written.insert(chosen_key);
            let orig_path = p.parts.join("/");
            let final_path = rel.to_string_lossy().replace('\\', "/");
            if final_path != orig_path {
                let note = format!("{orig_path}{RENAME_MARK}{final_path}");
                if noted.insert(note.clone()) {
                    renamed.push(note);
                }
            }
            rel
        };
        // (only names, so the file is made inside the folder whatever the zip's names were)
        if !rel.components().all(|c| matches!(c, Component::Normal(_))) {
            continue;
        }
        let out = into.join(&rel);
        if !out.starts_with(into) {
            continue;
        }
        if p.is_dir {
            std::fs::create_dir_all(&out).map_err(|e| format!("Could not make the folder {}: {e}", out.display()))?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Could not make the folder {}: {e}", parent.display()))?;
        }
        let mut w = std::fs::File::create(&out).map_err(|e| format!("Could not write {}: {e}", out.display()))?;
        loop {
            let n = entry.read(&mut buf).map_err(|e| format!("{} could not be read ({}: {e}).", file.display(), rel.display()))?;
            if n == 0 {
                break;
            }
            total += n as u64;
            if total > MAX_UNPACKED {
                return Err(format!("{} unpacks to more than 64 GB, so it was not opened.", file.display()));
            }
            w.write_all(&buf[..n]).map_err(|e| format!("Could not write {}: {e}", out.display()))?;
        }
        // (when it last changed, as the zip says, so the project's files keep their times)
        if let Some(t) = entry.last_modified().and_then(system_time) {
            let _ = w.set_modified(t);
        }
    }
    // (looked up in the notes in order, so many renamed folders beside many renamed files take no time to speak of)
    let mut in_order: Vec<String> = renamed.clone();
    in_order.sort_unstable();
    for (orig_path, final_path) in folder_notes {
        let under = format!("{orig_path}/");
        let at = in_order.partition_point(|n| n.as_str() < under.as_str());
        if !in_order.get(at).is_some_and(|n| n.starts_with(&under)) {
            let note = format!("{orig_path}/{RENAME_MARK}{final_path}/");
            if noted.insert(note.clone()) {
                renamed.push(note);
            }
        }
    }
    let project = project_in(into).ok_or_else(|| format!("{} is not an SI project file: it has no {PROJECT_FILE}.", file.display()))?;
    // (what sat beside the project's folder that a project keeps nothing of: left where it is, and said)
    let mut left: Vec<String> = Vec::new();
    // (anything the file held beside the project's own folder is moved into it: a save packs the
    // project's folder, so a file left out here would be dropped from the file the next time it is
    // saved. The person is told where each went, as they are told about a renamed file.)
    if project != into {
        let (moved_in, left_beside) = beside_project(into, &project)?;
        left = left_beside;
        for moved in moved_in {
            let from = into.join(&moved);
            let mut to_name = moved.clone();
            let mut n = 0;
            while taken_in_project(&project, &to_name) {
                n += 1;
                if n > 1000 {
                    return Err(format!("{} could not be opened: no name was left for its file \"{moved}\".", file.display()));
                }
                to_name = bumped_name(&moved, n, fit);
            }
            let to = project.join(&to_name);
            std::fs::rename(&from, &to).map_err(|e| format!("Could not move {} into {}: {e}", from.display(), project.display()))?;
            let under = project.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let note = format!("{moved}{RENAME_MARK}{under}/{to_name}");
            if noted.insert(note.clone()) {
                renamed.push(note);
            }
        }
    }
    // (the hidden files the project file had, other than the app's own: only these are saved back,
    // never one made in the working copy since, as an editor's swap file or a .env)
    // (a list that came in the file is not the app's: it is replaced, so a file can't say what is kept)
    // (nor is a folder of either name: it would make every save fail)
    for own in [KEPT_HIDDEN, KEPT_HIDDEN_MOVED] {
        let at = project.join(own);
        if at.is_dir() {
            std::fs::remove_dir_all(&at).map_err(|e| format!("Could not remove {}: {e}", at.display()))?;
        }
    }
    let kept: Vec<String> = files_of(&project, &[], Some(&ALL_HIDDEN))?.into_iter().map(|(rel, _)| rel).filter(|rel| is_hidden(rel)).collect();
    write_kept_hidden(&project, &kept)?;
    Ok((project, renamed, left))
}

/// Whether a path is itself a link, wherever it leads.
fn is_link(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

/// Write one of the app's own hidden files in a project folder (`path`): to a new file beside it,
/// renamed over it. A pack reading it meanwhile sees the old one or the new one, never a half-written
/// one that would drop every kept file; and a link of its name is replaced, never written through.
fn write_own(project: &Path, path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let temp = project.join(format!("{KEPT_HIDDEN}.{}-{n}.writing", std::process::id()));
    // (one left by a run that was cut off, whose process number has come round again)
    let _ = std::fs::remove_file(&temp);
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&temp)?;
    let written = file.write_all(bytes);
    drop(file);
    // (tried again for a moment when a virus scanner or a sync tool holds the file: rename_retrying)
    written.and_then(|()| rename_retrying(&temp, path)).inspect_err(|_| {
        let _ = std::fs::remove_file(&temp);
    })
}

/// Write a working copy's list of the hidden files to keep (empty for a new project): a working
/// copy without one was made by an earlier version, and keeps every hidden file (`pack_working`).
/// Non-empty lists terminate each path with a NUL byte so names containing line breaks stay whole.
fn write_kept_hidden(project: &Path, kept: &[String]) -> Result<(), String> {
    let list = project.join(KEPT_HIDDEN);
    let mut bytes = Vec::new();
    for rel in kept {
        bytes.extend_from_slice(rel.as_bytes());
        bytes.push(0);
    }
    // (the list is right again: a save keeps the files it names, not every hidden file)
    let done = write_own(project, &list, &bytes).map_err(|e| format!("Could not write {}: {e}", list.display()));
    // (the list holds them now: whoever wrote it read the moves over the old list, kept_hidden_of)
    if done.is_ok() {
        let _ = std::fs::remove_file(project.join(KEPT_HIDDEN_MOVED));
    }
    done
}

/// Held while a project's files are listed for a pack, and while one is moved, with the change to its
/// `.~hidden-kept` list. Both run off the main thread, and a move in the middle of a listing could put
/// the item where the listing had been already: it would be left out of the saved file. Two changes of
/// the list at once would lose one of them too.
pub(crate) fn hold_files() -> std::sync::MutexGuard<'static, ()> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ONE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Parse a `.~hidden-kept` list (NUL-terminated, or one path per line as written by earlier versions).
fn parse_kept_hidden(text: &str) -> Vec<String> {
    if text.is_empty() {
        return Vec::new();
    }
    if text.contains('\0') {
        text.split('\0').filter(|l| !l.is_empty() && *l != "*").map(str::to_string).collect()
    } else {
        text.lines().filter(|l| !l.is_empty() && *l != "*").map(str::to_string).collect()
    }
}

/// A path inside `root` with "/" between folders; None when it is not strictly inside `root`.
fn rel_slash(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    (!parts.is_empty()).then(|| parts.join("/"))
}

/// Update a working copy's `.~hidden-kept` after a file or folder inside `project` moved from
/// `from` to `to`, so kept hidden files inside a moved folder are not dropped on the next save. The
/// caller holds `hold_files` from before the move, so no pack lists the files in between.
pub(crate) fn move_kept_hidden(project: &Path, from: &Path, to: &Path) -> Result<(), String> {
    let list = project.join(KEPT_HIDDEN);
    if !list.is_file() {
        return Ok(());
    }
    let (Some(from_rel), Some(to_rel)) = (rel_slash(project, from), rel_slash(project, to)) else {
        return Ok(());
    };
    // (with the moves kept beside it, so one that could not be written is written now)
    let Some(kept) = kept_hidden_of(project)? else { return Ok(()) };
    let updated = moved_in_kept(kept.clone(), &from_rel, &to_rel, false);
    if updated != kept || !kept_hidden_moves(project)?.is_empty() {
        write_kept_hidden(project, &updated)?;
    }
    Ok(())
}

/// Record copies under `to` in a working copy's `.~hidden-kept` whenever `from` (or a file
/// inside it) is already listed there, so duplicating a scheme keeps its hidden files on save.
pub(crate) fn copy_kept_hidden(project: &Path, from: &Path, to: &Path) -> Result<(), String> {
    let _one = hold_files();
    let list = project.join(KEPT_HIDDEN);
    if !list.is_file() {
        return Ok(());
    }
    let (Some(from_rel), Some(to_rel)) = (rel_slash(project, from), rel_slash(project, to)) else {
        return Ok(());
    };
    if to_rel.split('/').any(app_file) {
        return Ok(());
    }
    // (with the moves kept beside it: a file copied from one that moved is listed where it is now)
    let Some(mut kept) = kept_hidden_of(project)? else { return Ok(()) };
    let prefix = format!("{from_rel}/");
    let mut added = Vec::new();
    for k in &kept {
        let next = if k == &from_rel {
            Some(to_rel.clone())
        } else {
            k.strip_prefix(&prefix).map(|rest| format!("{to_rel}/{rest}"))
        };
        if let Some(n) = next {
            if !n.split('/').any(app_file) && !kept.contains(&n) && !added.contains(&n) {
                added.push(n);
            }
        }
    }
    if !added.is_empty() || !kept_hidden_moves(project)?.is_empty() {
        kept.extend(added);
        write_kept_hidden(project, &kept)?;
    }
    Ok(())
}

/// Drop entries under `removed` from a working copy's `.~hidden-kept` after a Trash folder is deleted. The
/// caller holds `hold_files` from before the delete, so no pack lists files that are going.
pub(crate) fn remove_kept_hidden(project: &Path, removed: &Path) {
    // (with the moves kept beside the list, so a file deleted where it moved to is taken off it)
    let Ok(Some(before)) = kept_hidden_of(project) else { return };
    let Some(rel) = rel_slash(project, removed) else { return };
    let prefix = format!("{rel}/");
    let after: Vec<String> = before.iter().filter(|k| **k != rel && !k.starts_with(&prefix)).cloned().collect();
    if after.len() != before.len() || kept_hidden_moves(project).is_ok_and(|m| !m.is_empty()) {
        let _ = write_kept_hidden(project, &after);
    }
}

/// Where a working copy lists the hidden files its project file had (see `unpack`), NUL-terminated.
const KEPT_HIDDEN: &str = ".~hidden-kept";

/// Beside the list (KEPT_HIDDEN): the moves inside the project that could not be written into the
/// list (a virus scanner or a sync tool holding it), as NUL-terminated pairs of paths, old then new.
/// Without them the list would name hidden files where they no longer are, and the next save would
/// leave them out of the project file for good. Everything that reads the list reads these over it
/// (`kept_hidden_of`), and they go as soon as a list holding them is written.
const KEPT_HIDDEN_MOVED: &str = ".~hidden-kept.moved";

/// Keep a change inside the project that could not be written into the list of hidden files to keep
/// (`KEPT_HIDDEN_MOVED`), so that everything reading the list reads it with the change applied.
/// `copied`: the file was copied, so the one it came from stays on the list as well. Nothing is
/// kept when this file can't be written either: the save then goes by the list, as it did before.
pub(crate) fn kept_hidden_moved(project: &Path, from: &Path, to: &Path, copied: bool) {
    let (Some(from_rel), Some(to_rel)) = (rel_slash(project, from), rel_slash(project, to)) else {
        return;
    };
    let path = project.join(KEPT_HIDDEN_MOVED);
    // (written whole each time, never added to: a write cut short (a full disk) would otherwise
    // leave half a path that the next one joins onto, and every change after it would be read wrong)
    // (a link, in a folder from someone else, leads to a file that is not the app's: not read,
    // and the file written below takes the link's place, so nothing is written through it)
    let read = if is_link(&path) { Ok(String::new()) } else { std::fs::read_to_string(&path) };
    let mut text = match read {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => {
            eprintln!("SI project: the moves kept beside the list of hidden files could not be read: {e}");
            return;
        }
    };
    // (a tail that is not a whole change, from a write cut short, is left out rather than joined onto)
    if let Some(end) = text.rfind('\0') { text.truncate(end + 1) } else { text.clear() }
    text.push_str(&format!("{}\0{from_rel}\0{to_rel}\0", if copied { 'c' } else { 'm' }));
    if let Err(e) = write_own(project, &path, text.as_bytes()) {
        eprintln!("SI project: the move of {from_rel} could not be kept beside the list of hidden files: {e}");
    }
}

/// The changes kept beside the list, oldest first: whether the file was copied, and its old and new paths.
fn kept_hidden_moves(project: &Path) -> Result<Vec<(bool, String, String)>, String> {
    let path = project.join(KEPT_HIDDEN_MOVED);
    // (a link is none of the app's: nothing was kept in it, kept_hidden_moved)
    if is_link(&path) {
        return Ok(Vec::new());
    }
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        // (never read as "nothing was kept": the save stops, as it does for a list it can't read)
        Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
    };
    let parts: Vec<&str> = text.split('\0').collect();
    Ok(parts
        .chunks(3)
        // (only whole changes: a tail from a write cut short is no change)
        .filter(|c| c.len() == 3 && (c[0] == "m" || c[0] == "c") && !c[1].is_empty() && !c[2].is_empty())
        .map(|c| (c[0] == "c", c[1].to_string(), c[2].to_string()))
        .collect())
}

/// One change applied to a list of kept hidden paths: the file itself, and anything in it. A copy
/// puts the new paths beside the old ones; a move puts them in their place.
fn moved_in_kept(kept: Vec<String>, from_rel: &str, to_rel: &str, copied: bool) -> Vec<String> {
    let prefix = format!("{from_rel}/");
    let moved = |k: &String| -> Option<String> {
        if k == from_rel { Some(to_rel.to_string()) } else { k.strip_prefix(&prefix).map(|rest| format!("{to_rel}/{rest}")) }
    };
    if copied {
        let mut out = kept.clone();
        for k in &kept {
            if let Some(n) = moved(k) {
                if !out.contains(&n) {
                    out.push(n);
                }
            }
        }
        out
    } else {
        kept.iter().map(|k| moved(k).unwrap_or_else(|| k.clone())).collect()
    }
}

/// The hidden files a working copy keeps: the list it holds, with the changes that could not be
/// written into it applied over it (`KEPT_HIDDEN_MOVED`). Err when the list, or those changes, are
/// there and can't be read, so a save stops rather than writing a project file without them;
/// Ok(None) when there is no list.
fn kept_hidden_of(project: &Path) -> Result<Option<Vec<String>>, String> {
    let list = project.join(KEPT_HIDDEN);
    let kept = match std::fs::read_to_string(&list) {
        Ok(text) => parse_kept_hidden(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read {}: {e}", list.display())),
    };
    Ok(Some(kept_hidden_moves(project)?.into_iter().fold(kept, |k, (copied, from, to)| moved_in_kept(k, &from, &to, copied))))
}

/// The file in a working folder that says its project is still being unpacked (`unpack_working`).
const UNPACKING: &str = ".~unpacking";

/// The file in a working folder that says it is being deleted (`remove_working`).
const DELETING: &str = ".~deleting";

/// Every hidden file, for `files_of`: what `unpack` reads to list them.
static ALL_HIDDEN: std::sync::LazyLock<std::collections::HashSet<String>> = std::sync::LazyLock::new(|| std::collections::HashSet::from(["*".to_string()]));

/// Whether a path in the project ("/" between folders) has a hidden file or folder in it.
fn is_hidden(rel: &str) -> bool {
    rel.split('/').any(|part| part.starts_with('.'))
}

/// A file the app (or the system) keeps in a project folder for itself, never part of the
/// project: the .lock saying who has it open, the keeper's .~lock. and .~sweep. files, a save
/// being written (.~saving.…, .….saving-…), and macOS's .DS_Store.
fn app_file(name: &str) -> bool {
    name == ".lock" || name == ".DS_Store" || name == KEPT_HIDDEN || name == KEPT_HIDDEN_MOVED || (name.starts_with(".~hidden-kept.") && name.ends_with(".writing")) || name.starts_with(".~lock.") || name.starts_with(".~sweep.") || temp_save(name) || (name.starts_with('.') && name.contains(".saving-"))
}

/// SI project files Chemweave writes via `write_bytes`: a leftover `<base>.<pid>-<n>.saving` from
/// an earlier version (before `temp_beside` used the `.~saving.` prefix) is still ignored, while a
/// person's own visible file such as `x.1-2.saving` is kept.
const LEGACY_SI_TEMP_BASES: &[&str] = &[
    "project.json", "references.json", "section.json", "compound.json", "scheme.json",
    "front.json", "entry.json", "check.json", "dismissed.json",
    "chemweave-custom-text.json", "chemweave-flags.json", "chemweave-preview-format.json",
    "chemweave-styles.json", "dictionary.txt", "source.json",
];

/// A save's temporary file as the app names it beside its target (lib.rs temp_beside):
/// ".~saving.<name>.<process>-<n>.saving", plus leftover "<base>.<process>-<n>.saving" files from
/// earlier versions for Chemweave's own SI metadata files. A person's own file whose name ends in
/// ".saving" ("run.saving", "x.1-2.saving") is part of the project.
fn temp_save(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".saving") else { return false };
    let Some((base, tail)) = stem.rsplit_once('.') else { return false };
    let Some((pid, n)) = tail.split_once('-') else { return false };
    if pid.is_empty() || n.is_empty() || !pid.bytes().all(|b| b.is_ascii_digit()) || !n.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    (base.starts_with(".~saving.") && base.len() > ".~saving.".len())
        || LEGACY_SI_TEMP_BASES.iter().any(|known| base.eq_ignore_ascii_case(known))
}

/// The names in an unpacked folder that are not the project's own folder: what the project file
/// held beside it (a zip of the folder, with other files put in beside that folder). The app's own
/// files and what a zip made in the Finder or by Windows puts beside a folder are not the person's,
/// and are left where they are: the save leaves them out wherever they sit (files_of).
fn beside_project(into: &Path, project: &Path) -> Result<(Vec<String>, Vec<String>), String> {
    let mut names: Vec<String> = Vec::new();
    let mut left: Vec<String> = Vec::new();
    // (each entry read in turn: one that could not be read is an error, never a file passed over,
    // which would leave it outside the project and drop it at the next save)
    for entry in std::fs::read_dir(into).map_err(|e| format!("Could not read {}: {e}", into.display()))? {
        let path = entry.map_err(|e| format!("Could not read {}: {e}", into.display()))?.path();
        if path == project {
            continue;
        }
        let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else { continue };
        if app_file(&name) || name.starts_with("~$") || name.starts_with("._") || name.eq_ignore_ascii_case("__MACOSX") || name.eq_ignore_ascii_case("Thumbs.db") || name.eq_ignore_ascii_case("desktop.ini") || crate::ai::is_key_file_name(&name) {
            continue;
        }
        // (a file the project file itself leaves out at the project's top is left where it is, and said)
        if path.is_file() && packing_drops(&name) {
            left.push(name);
            continue;
        }
        names.push(name);
    }
    // (in one order, so what a file holds is moved the same way wherever it is opened)
    names.sort();
    left.sort();
    Ok((names, left))
}

/// Whether a name moved into the project would be taken there: something of that name is there
/// already, or it is one of the app's own folders, which the save leaves out (files_of, OWN_FOLDERS),
/// so a file moved under it would be dropped at the next save.
fn taken_in_project(project: &Path, name: &str) -> bool {
    project.join(name).exists()
        || OWN_FOLDERS.iter().any(|own| name.eq_ignore_ascii_case(own))
        || PROJECT_TOPS.iter().any(|own| name.eq_ignore_ascii_case(own))
}

/// Where the project's own folder is in a folder a project file was unpacked into: the folder
/// itself, or the one folder inside it that holds the project.json (a zip of the folder).
fn project_in(into: &Path) -> Option<PathBuf> {
    if into.join(PROJECT_FILE).is_file() {
        return Some(into.to_path_buf());
    }
    let mut found: Vec<PathBuf> = std::fs::read_dir(into).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir() && p.join(PROJECT_FILE).is_file()).collect();
    (found.len() == 1).then(|| found.remove(0))
}

/// The project's folder in a working folder (si-working/<id>/): the folder a project file was
/// unpacked into is the one folder in it, and the project is there or one folder further in, as
/// `unpack` finds it. None when there is none, or its files are not all there (an unpack or a delete cut short).
fn project_of_working(working: &Path) -> Option<PathBuf> {
    if working.join(UNPACKING).exists() || working.join(DELETING).exists() {
        return None;
    }
    std::fs::read_dir(working).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).find_map(|p| project_in(&p))
}

/// Why a project's files could not be listed, and the folder that was gone when it was to be read, if that is why.
#[derive(Debug)]
struct ListError {
    said: String,
    gone: Option<PathBuf>,
}

impl From<String> for ListError {
    fn from(said: String) -> Self {
        ListError { said, gone: None }
    }
}

impl From<ListError> for String {
    fn from(e: ListError) -> Self {
        e.said
    }
}

/// The project folder's files, as paths from it ("/" between folders), sorted, leaving out
/// the app's own hidden files (the .lock, files being written: app_file), Office's owner files
/// (~$…), and the top folders named in `skip` (build/, Chemweave's own working files, always).
/// Other hidden files are kept only when `hidden` lists them (or holds "*", every one): a working
/// copy keeps those its project file had (`unpack` lists them), and the save writes over that file.
/// A folder of the person's own leaves them all out, as a .git, .env or .venv there is no part of
/// the project to share. A hidden folder with a listed file in it that can't be read stops the
/// save, so the file isn't replaced by one without it.
fn files_of(root: &Path, skip: &[String], hidden: Option<&std::collections::HashSet<String>>) -> Result<Vec<(String, PathBuf)>, ListError> {
    // (a portable copy's own data folder, when the copy sits in the project: its settings, library
    // and the keys kept there, a Zotero key among them, are the app's, never the project's;
    // coordinators #808, from #686)
    let app_data = crate::portable::get().and_then(|p| p.folder.canonicalize().ok());
    files_of_but(root, skip, hidden, app_data.as_deref())
}

/// files_of, leaving out the folder `app_data` (canonical) wherever it is in the project.
fn files_of_but(root: &Path, skip: &[String], hidden: Option<&std::collections::HashSet<String>>, app_data: Option<&Path>) -> Result<Vec<(String, PathBuf)>, ListError> {
    files_of_on(root, skip, hidden, app_data, shared_build(root))
}

/// The folder by build's name in other letter case (Build/) that Chemweave's build/ files land in:
/// there is no build/ by that very name (read from the names, as a disk that doesn't tell case
/// apart finds root/build for a folder stored as Build too) and root/build is found all the same,
/// which only a disk that doesn't tell case apart does. Chemweave never makes a Build/, so it is the
/// person's own and is kept, all but Chemweave's undo holding folder in it (as src/si/folder.ts
/// sharedSpecialFolder). None on a disk that tells case apart.
fn shared_build(root: &Path) -> Option<String> {
    let names: Vec<String> = std::fs::read_dir(root).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    if names.iter().any(|n| n == "build") || !root.join("build").is_dir() {
        return None;
    }
    names.into_iter().find(|n| n.eq_ignore_ascii_case("build"))
}

/// files_of_but, given the folder build/'s files land in (shared_build), which only the disk tells.
fn files_of_on(root: &Path, skip: &[String], hidden: Option<&std::collections::HashSet<String>>, app_data: Option<&Path>, shared_build: Option<String>) -> Result<Vec<(String, PathBuf)>, ListError> {
    let every = hidden.is_some_and(|h| h.contains("*"));
    let listed = |path: &str| hidden.is_some_and(|h| every || h.contains(path));
    // (the folders the listed files are in, worked out once: a save looks each hidden folder up in it)
    let folders: std::collections::HashSet<&str> = hidden.into_iter().flatten().flat_map(|p| p.match_indices('/').map(move |(i, _)| &p[..i])).collect();
    let under = |dir: &str| hidden.is_some() && (every || folders.contains(dir));
    let mut out = Vec::new();
    let mut stack = vec![(root.to_path_buf(), String::new(), false)];
    while let Some((dir, rel, in_hidden)) = stack.pop() {
        // (a hidden folder kept only because every hidden file is, by a working copy with no list,
        // is left out when it can't be read; one the list names stops the save)
        let optional = in_hidden && !(hidden.is_some() && !every && under(&rel));
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(_) if optional => continue,
            // (gone since its own folder was listed: moved, so the pack lists the project again)
            Err(e) => return Err(ListError { said: format!("Could not read the folder {}: {e}", dir.display()), gone: (e.kind() == std::io::ErrorKind::NotFound).then_some(dir) }),
        };
        for e in entries {
            // (an entry that can't be read stops the save, so the file isn't replaced by one without it)
            let e = match e {
                Ok(e) => e,
                Err(_) if optional => continue,
                Err(err) => return Err(format!("Could not read an entry in {}: {err}", dir.display()).into()),
            };
            let name = e.file_name().to_string_lossy().into_owned();
            // (nor the AI keys, kept by the app itself: a portable copy's data folder may be in the project)
            if app_file(&name) || name.starts_with("~$") || crate::ai::is_key_file_name(&name) || (cfg!(windows) && crate::windows_device_path(&name)) {
                continue;
            }
            // (build/ by that very name only, on every disk: a Build/ is the person's own)
            if rel.is_empty() && (name == "build" || skip.iter().any(|s| s == &name)) {
                continue;
            }
            // (Chemweave's undo holding folder, build/chemweave-undo, where it lands in the person's Build/)
            if name == "chemweave-undo" && shared_build.as_deref() == Some(rel.as_str()) && e.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            let path = if rel.is_empty() { name.clone() } else { format!("{rel}/{name}") };
            let hid = in_hidden || name.starts_with('.');
            if hid && !listed(&path) && !under(&path) { continue; }
            // (a hidden file or folder kept only because every hidden one is, by a working copy with
            // no list, is left out when its type can't be checked, as a hidden folder is; one the list
            // names stops the save)
            let optional_here = optional || (hid && !(hidden.is_some() && !every));
            let kind = match e.file_type() {
                Ok(kind) => kind,
                // (gone since the folder was listed, say a temporary file of another program: not one the archive would lack)
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) if optional_here => continue,
                Err(err) => return Err(format!("Could not check {}: {err}", e.path().display()).into()),
            };
            // (links are not followed: a project's own files only)
            if kind.is_dir() {
                if crate::portable::looks_like_data_folder(&e.path()) || app_data.is_some_and(|d| e.path().canonicalize().is_ok_and(|p| p == d)) {
                    continue;
                }
                if !hid || under(&path) {
                    stack.push((e.path(), path, hid));
                }
            } else if kind.is_file() && (!hid || listed(&path)) {
                out.push((path, e.path()));
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Pack the project folder `root` into a zip at `file`: written beside it under a hidden name,
/// then put in its place. Gives the file's size in bytes.
/// Hidden files and folders are left out (see files_of); `pack_working` keeps them.
pub(crate) fn pack(root: &Path, file: &Path, skip: &[String]) -> Result<u64, String> {
    pack_within(root, file, skip, MAX_ENTRIES, MAX_UNPACKED, None)
}

/// How many times at most a project is listed and packed because files listed were gone when they were read.
const PACK_TRIES: usize = 5;

/// What was listed and gone when it was to be read, in one try of a pack.
type Gone = std::cell::RefCell<Option<PathBuf>>;

/// Run one try of a pack, and again from a fresh listing when a file or folder it listed was gone when
/// it was read: moved to the Trash, renamed or deleted while the project was packed. The same one gone
/// twice, though listed again (a name the system can't open), ends it, as does PACK_TRIES.
fn packing_again(once: impl Fn(&Gone) -> Result<u64, String>) -> Result<u64, String> {
    let mut before: Option<PathBuf> = None;
    for _ in 1..PACK_TRIES {
        let gone = Gone::default();
        let got = once(&gone);
        let gone = gone.into_inner();
        if got.is_ok() || gone.is_none() || gone == before || pack_cancelled() {
            return got;
        }
        before = gone;
    }
    once(&Gone::default())
}

/// `pack` for a working copy unpacked from a project file: its hidden files and folders, other
/// than the app's own, are kept, so a save gives back all the file had.
pub(crate) fn pack_working(root: &Path, file: &Path, skip: &[String]) -> Result<u64, String> {
    // (the list read again at each try: a hidden file moved meanwhile is listed where it is now)
    packing_again(|gone| pack_working_once(root, file, skip, gone))
}

fn pack_working_once(root: &Path, file: &Path, skip: &[String], gone: &Gone) -> Result<u64, String> {
    // (looked up on the file's drive before the files are held: one that doesn't answer would hold up every open project)
    let file = &pack_target(file)?;
    let held = hold_files();
    // (only those its project file had: see `unpack`; a new project's working copy has none. One
    // made by an earlier version has no list, and keeps every hidden file it has, as that version did.
    // A list that can't be read stops the save, so the file isn't replaced by one without them.)
    // (with the moves that could not be written into the list applied over it, so a hidden file
    // moved inside the project is saved where it is now rather than left out of the project file)
    let kept: std::collections::HashSet<String> = match kept_hidden_of(root)? {
        Some(kept) => kept.into_iter().collect(),
        None => return pack_once(root, file, skip, MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN), gone, held),
    };
    pack_once(root, file, skip, MAX_ENTRIES, MAX_UNPACKED, Some(&kept), gone, held)
}

/// `pack`, refusing (before anything is written, so the old file stays as it was) a project with
/// more than `max_entries` files or more than `max_bytes` in them: the limits `unpack` opens with,
/// so a save never replaces a project file that opens with one that won't.
fn pack_within(root: &Path, file: &Path, skip: &[String], max_entries: usize, max_bytes: u64, hidden: Option<&std::collections::HashSet<String>>) -> Result<u64, String> {
    packing_again(|gone| pack_once(root, &pack_target(file)?, skip, max_entries, max_bytes, hidden, gone, hold_files()))
}

#[cfg(test)]
thread_local! {
    /// Run once the project's files are listed, before any is read (tests: a file moved while a pack runs).
    static ON_LISTED: std::cell::RefCell<Option<Box<dyn FnMut()>>> = const { std::cell::RefCell::new(None) };
    /// Run as the place a pack goes to is looked up on its drive (tests: a drive that doesn't answer).
    static ON_TARGET: std::cell::RefCell<Option<Box<dyn FnMut()>>> = const { std::cell::RefCell::new(None) };
}

/// Where a pack to `file` goes: the file a symbolic link leads to, not the link (folders::save_target).
fn pack_target(file: &Path) -> Result<PathBuf, String> {
    if cfg!(windows) && crate::windows_device_path(&file.to_string_lossy()) {
        return Err(format!("Could not save {}: it is not an ordinary file (it may be a pipe or a device).", file.display()));
    }
    #[cfg(test)]
    ON_TARGET.with(|f| {
        if let Some(f) = f.borrow_mut().as_mut() {
            f();
        }
    });
    crate::folders::save_target(file)
}

/// One try of `pack_within`; `file`: where it really is (pack_target); `gone`: see `packing_again`; `held`: hold_files, let go once the files are listed.
fn pack_once(root: &Path, file: &Path, skip: &[String], max_entries: usize, max_bytes: u64, hidden: Option<&std::collections::HashSet<String>>, gone: &Gone, held: std::sync::MutexGuard<'static, ()>) -> Result<u64, String> {
    if !root.join(PROJECT_FILE).is_file() {
        return Err(format!("{} is not an SI project folder (it has no {PROJECT_FILE}).", root.display()));
    }
    // (never the file being written itself, when it is saved inside the folder it packs)
    let listed = files_of(root, skip, hidden).map_err(|e| {
        *gone.borrow_mut() = e.gone;
        e.said
    })?;
    drop(held);
    let files = leave_out(listed, file);
    #[cfg(test)]
    ON_LISTED.with(|f| {
        if let Some(f) = f.borrow_mut().as_mut() {
            f();
        }
    });
    let too_large = || format!("{} holds more than {} GB, too much to be saved as a project file that can be opened again, so {} was left as it was.", root.display(), (max_bytes as f64 / (1u64 << 30) as f64 * 10.0).round() / 10.0, file.display());
    if files.len() > max_entries {
        return Err(format!("{} holds too many files ({}, more than {max_entries}) to be saved as a project file that can be opened again, so {} was left as it was.", root.display(), files.len(), file.display()));
    }
    // (the depth and folder-path limits `unpack` opens with: a project it would refuse is not written)
    let mut plan_chars: usize = 0;
    let mut plan_dirs: std::collections::HashSet<String> = std::collections::HashSet::new();
    for (rel, _) in &files {
        let parts: Vec<&str> = rel.split(['/', '\\']).filter(|p| !p.is_empty() && *p != ".").collect();
        if parts.len() > MAX_NAME_PARTS {
            return Err(format!("{} has a file nested {MAX_NAME_PARTS} or more folders deep, too deep to be saved as a project file that can be opened again, so {} was left as it was.", root.display(), file.display()));
        }
        let mut key = String::new();
        for (d, p) in parts.iter().enumerate() {
            if d > 0 {
                key.push('/');
            }
            key.push_str(&p.to_lowercase());
            if d + 1 == parts.len() || plan_dirs.insert(key.clone()) {
                plan_chars += key.len();
            }
        }
        if plan_chars > MAX_PLAN_CHARS {
            return Err(format!("{} holds too many deeply nested folders to be saved as a project file that can be opened again, so {} was left as it was.", root.display(), file.display()));
        }
    }
    let mut planned: u64 = 0;
    for (_, path) in &files {
        planned = planned.saturating_add(std::fs::metadata(path).map(|m| m.len()).unwrap_or(0));
        if planned > max_bytes {
            return Err(too_large());
        }
    }
    let dir = file.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let base = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "project.chemsi".into());
    // (the temporary file's name is longer than the file's own, and must fit too)
    let cut = crate::temp_stem(&base);
    // (a temporary file left by a save that a crash cut short goes first; one another save is
    // writing now, so changed lately, is left to it)
    // (an earlier version kept a long name whole in its temporary file's)
    remove_stale_temps(dir, cut, SystemTime::now());
    if cut != base {
        remove_stale_temps(dir, &base, SystemTime::now());
    }
    let temp = dir.join(format!(".{cut}.saving-{}", fresh_id()));
    let result = (|| -> Result<u64, String> {
        // (with the old file's permissions, so a private project file stays private)
        let out = crate::folders::create_replacing(&temp, file).map_err(|e| format!("Could not write in {}: {e}", dir.display()))?;
        let mut zip = ZipWriter::new(std::io::BufWriter::with_capacity(1 << 20, out));
        let mut buf = vec![0u8; 1 << 20];
        let mut sizes: Vec<u64> = Vec::with_capacity(files.len());
        // (all that is packed, counted again as it is read: a file that grew since it was measured)
        let mut total: u64 = 0;
        for (rel, path) in &files {
            let unread = |e: std::io::Error| {
                if e.kind() == std::io::ErrorKind::NotFound {
                    *gone.borrow_mut() = Some(path.clone());
                }
                format!("Could not read {}: {e}", path.display())
            };
            let meta = std::fs::metadata(path).map_err(unread)?;
            let ext = Path::new(rel).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            let method = if STORED.contains(&ext.as_str()) { CompressionMethod::Stored } else { CompressionMethod::Deflated };
            let mut opts = SimpleFileOptions::default()
                .compression_method(method)
                .unix_permissions(0o644)
                .large_file(meta.len() >= u32::MAX as u64);
            if let Some(t) = meta.modified().ok().and_then(zip_time) {
                opts = opts.last_modified_time(t);
            }
            zip.start_file(rel.as_str(), opts).map_err(|e| format!("Could not pack {rel}: {e}"))?;
            let mut r = crate::open_without_waiting(path).map_err(unread)?;
            let mut written: u64 = 0;
            loop {
                let n = r.read(&mut buf).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
                if n == 0 {
                    break;
                }
                written += n as u64;
                total += n as u64;
                if pack_cancelled() {
                    return Err(format!("{PACK_STOPPED}, so {} was left as it was.", file.display()));
                }
                if total > max_bytes {
                    return Err(too_large());
                }
                zip.write_all(&buf[..n]).map_err(|e| format!("Could not write {}: {e}", file.display()))?;
            }
            sizes.push(written);
            if pack_cancelled() {
                return Err(format!("{PACK_STOPPED}, so {} was left as it was.", file.display()));
            }
        }
        let w = zip.finish().map_err(|e| format!("Could not write {}: {e}", file.display()))?;
        let out = w.into_inner().map_err(|e| format!("Could not write {}: {e}", file.display()))?;
        out.sync_all().map_err(|e| format!("Could not write {}: {e}", file.display()))?;
        let size = out.metadata().map(|m| m.len()).unwrap_or(0);
        drop(out);
        // (a check that what was written reads back as the project, before it replaces anything)
        let check = std::fs::File::open(&temp).map_err(|e| format!("Could not read back {}: {e}", temp.display()))?;
        let mut back = ZipArchive::new(std::io::BufReader::new(check)).map_err(|e| format!("The saved file did not read back ({e}), so {} was left as it was.", file.display()))?;
        if back.len() != files.len() {
            return Err(format!("The saved file did not read back whole, so {} was left as it was.", file.display()));
        }
        // (each file there by its name, as long as it was when it was packed)
        for (i, (rel, _)) in files.iter().enumerate() {
            let e = back.by_index_raw(i).map_err(|e| format!("The saved file did not read back ({e}), so {} was left as it was.", file.display()))?;
            if e.name().ok().as_deref() != Some(rel.as_str()) || e.size() != sizes[i] {
                return Err(format!("The saved file did not read back whole ({rel}), so {} was left as it was.", file.display()));
            }
        }
        Ok(size)
    })();
    match result {
        // (stopped while it was written or checked: never put in place of the file)
        Ok(size) => {
            let done = put_packed(&temp, file, PACK_OVER.with(|o| o.borrow().clone()));
            // (gone already where it was put in place)
            let _ = std::fs::remove_file(&temp);
            done.map(|()| size)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&temp);
            Err(e)
        }
    }
}

/// Put a packed file in its place. `over`: see `PACK_OVER`.
fn put_packed(temp: &Path, file: &Path, over: Option<Option<String>>) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("Could not save {}: {e}", file.display());
    let stopped = || format!("{PACK_STOPPED}, so {} was left as it was.", file.display());
    let taken = || format!("{PACK_TAKEN}, so {} was left as it was.", file.display());
    if let Some(None) = over {
        if pack_cancelled() {
            return Err(stopped());
        }
        // (nothing was there: a file that comes meanwhile is never replaced)
        return crate::put_in_place_new(temp, file, crate::link_or_rename_new, rename_retrying).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { taken() } else { failed(e) });
    }
    let is_taken = || over.as_ref().is_some_and(|o| crate::si_share::is_another(file, o.as_deref()));
    // (asked again before each try: one waiting for another program to let go of the file isn't made after a stop, nor over another version)
    match rename_retrying_unless(temp, file, || pack_cancelled() || is_taken()) {
        Some(done) => done.map_err(failed),
        None => Err(if pack_cancelled() { stopped() } else { taken() }),
    }
}

/// How long a save's temporary file goes unchanged before it is taken to be left by a save that
/// was cut short: an hour (a save writes to it all the time it packs, and checks it at once after).
const STALE_TEMP: Duration = Duration::from_secs(60 * 60);

/// Remove the temporary files (".<base>.saving-…") in `dir` that saves cut short left behind: only
/// ordinary files, not links, unchanged for `STALE_TEMP` before `now`. One being written by another
/// save (this app's or another copy's) is newer, and stays.
fn remove_stale_temps(dir: &Path, base: &str, now: SystemTime) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    let prefix = format!(".{base}.saving-");
    for e in entries.flatten() {
        if !e.file_name().to_string_lossy().starts_with(&prefix) {
            continue;
        }
        let Ok(meta) = std::fs::symlink_metadata(e.path()) else { continue };
        let old = meta.modified().ok().and_then(|t| now.duration_since(t).ok()).is_some_and(|age| age >= STALE_TEMP);
        if meta.is_file() && old {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

/// The project's files without project files (.chemsi) at the top of the folder, and without `file`
/// (the project file being saved) wherever it is in it. A project file saved inside its own folder
/// would otherwise be packed into the next save of it, and so would an earlier one saved there
/// under another name, each save holding all the ones before. `file` is found by where it really
/// is, so another spelling of its path (case, a short name, a link to the folder) doesn't hide it;
/// only files of its size are looked at that closely.
fn leave_out(files: Vec<(String, PathBuf)>, file: &Path) -> Vec<(String, PathBuf)> {
    let target = std::fs::metadata(file).ok().and_then(|m| Some((std::fs::canonicalize(file).ok()?, m)));
    files
        .into_iter()
        .filter(|(rel, p)| {
            if !rel.contains('/') && rel.to_ascii_lowercase().ends_with(".chemsi") {
                return false;
            }
            let Some((path, meta)) = &target else { return true };
            let Ok(m) = std::fs::metadata(p) else { return true };
            !(m.len() == meta.len() && (std::fs::canonicalize(p).is_ok_and(|c| &c == path) || same_file(&m, meta)))
        })
        .collect()
}

/// Whether two files' details are of the one file on disk (a hard link to it under another name).
#[cfg(unix)]
fn same_file(a: &std::fs::Metadata, b: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    a.dev() == b.dev() && a.ino() == b.ino()
}

#[cfg(not(unix))]
fn same_file(_: &std::fs::Metadata, _: &std::fs::Metadata) -> bool {
    false
}

/// When a zip entry last changed, read as UTC (as it was written).
fn system_time(t: DateTime) -> Option<SystemTime> {
    let days = days_from_civil(t.year() as i64, t.month() as i64, t.day() as i64);
    let secs = days * 86_400 + t.hour() as i64 * 3600 + t.minute() as i64 * 60 + t.second() as i64;
    (secs >= 0).then(|| UNIX_EPOCH + Duration::from_secs(secs as u64))
}

/// A file's time as a zip entry's (UTC; zips can't hold times before 1980).
fn zip_time(t: SystemTime) -> Option<DateTime> {
    let secs = t.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64;
    let (y, m, d) = civil_from_days(secs.div_euclid(86_400));
    let s = secs.rem_euclid(86_400);
    DateTime::from_date_and_time(y as u16, m as u8, d as u8, (s / 3600) as u8, (s % 3600 / 60) as u8, (s % 60) as u8).ok()
}

/// Days since 1970-01-01 of a date (H. Hinnant's algorithm, proleptic Gregorian).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The date of a day counted from 1970-01-01 (the inverse of `days_from_civil`).
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { yoe + era * 400 + 1 } else { yoe + era * 400 }, m, d)
}

/// Whether `dir` is one working folder directly inside the working root.
fn is_working(root: &Path, dir: &Path) -> bool {
    plain(dir) && dir.parent() == Some(root) && dir.file_name().is_some()
}

/// `unpack` into the working folder `working`, marked as being unpacked until everything is there. An
/// unpack cut short (the app closed or stopped) then leaves a folder with no project in it as far as
/// recovery goes: offered back, it would be a project with files missing, which a save would lose.
fn unpack_working(file: &Path, working: &Path, into: &Path, rename_devices: bool) -> Result<(PathBuf, Vec<String>, Vec<String>), String> {
    let mark = working.join(UNPACKING);
    std::fs::create_dir_all(working).map_err(|e| format!("Could not make the folder {}: {e}", working.display()))?;
    std::fs::write(&mark, b"").map_err(|e| format!("Could not write in {}: {e}", working.display()))?;
    let got = unpack(file, into, rename_devices)?;
    std::fs::remove_file(&mark).map_err(|e| format!("Could not write in {}: {e}", working.display()))?;
    Ok(got)
}

/// Delete a working folder, marked first (DELETING): a delete cut short, or stopped by a file another
/// program has open, then leaves no project with files missing to be offered back, and is finished at the next start.
fn remove_working(dir: &Path) -> std::io::Result<()> {
    remove_working_by(dir, |x| std::fs::remove_dir_all(x))
}

/// `remove_working`, each folder deleted by `remove`.
fn remove_working_by(dir: &Path, remove: impl Fn(&Path) -> std::io::Result<()>) -> std::io::Result<()> {
    // (a link in its place is taken away itself, never what it leads to)
    if dir.symlink_metadata()?.is_dir() {
        // (a mark that can't be written, on a full disk say, doesn't stop the delete)
        let _ = std::fs::write(dir.join(DELETING), b"");
        // (the project's folder first, so the mark goes after it)
        for e in std::fs::read_dir(dir)? {
            let e = e?;
            if e.file_type()?.is_dir() {
                remove(&e.path())?;
            }
        }
    }
    remove(dir)
}

/// Open an SI project file: unpack it into a new working folder. Gives the working folder (to
/// discard when the project closes) and the project's own folder in it.
#[tauri::command]
pub async fn si_unpack(app: tauri::AppHandle, file: String, name: Option<String>) -> Result<serde_json::Value, String> {
    crate::ai::guard_key_file(&app, &file)?;
    let root = working_root(&app)?;
    let shown = file.clone();
    // (off the main thread: a large project takes a moment)
    tauri::async_runtime::spawn_blocking(move || {
        let working = root.join(working_id());
        // (the project's folder is named as the file is, so a project with no title is called that)
        let stem = name.unwrap_or_else(|| Path::new(&file).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default());
        let into = working.join(safe_name(&stem));
        match unpack_working(Path::new(&file), &working, &into, cfg!(windows)) {
            // (with the files renamed as they were unpacked, for the person to be told)
            Ok((project, renamed, left)) => Ok(serde_json::json!({ "working": working.to_string_lossy(), "root": project.to_string_lossy(), "renamed": renamed, "leftBeside": left })),
            Err(e) => {
                let _ = remove_working(&working);
                Err(e)
            }
        }
    })
    .await
    .map_err(|e| format!("Could not open {shown}: {e}"))?
}

/// Make a new, empty working folder for a project not saved as a file yet (File ▸ New SI
/// Project): gives the working folder and the project's folder in it (made, empty). (Off the main
/// thread: the app's folder can be on a slow or network disk.)
#[tauri::command(async)]
pub fn si_new_working(app: tauri::AppHandle, name: String) -> Result<serde_json::Value, String> {
    let working = working_root(&app)?.join(working_id());
    let project = working.join(safe_name(&name));
    std::fs::create_dir_all(&project).map_err(|e| format!("Could not make the folder {}: {e}", project.display()))?;
    // (a new project keeps no hidden file: none came with it)
    write_kept_hidden(&project, &[])?;
    Ok(serde_json::json!({ "working": working.to_string_lossy(), "root": project.to_string_lossy() }))
}

/// Whether `root` sits inside one of the app's working roots (`si_pack` then keeps the hidden
/// files listed in its `.~hidden-kept`, rather than dropping every hidden file as for a folder
/// of the person's own).
fn in_working_roots(root: &Path, roots: &[PathBuf]) -> bool {
    let working: Vec<PathBuf> = roots.iter().filter_map(|w| crate::folders::real_path(w).ok()).collect();
    crate::folders::real_path(root).is_ok_and(|r| working.iter().any(|w| r.starts_with(w)))
}

/// Pack `root` into `file`, using `pack_working` when `root` sits inside one of `roots`, else `pack`.
fn pack_for_roots(root: &Path, file: &Path, skip: &[String], roots: &[PathBuf]) -> Result<u64, String> {
    if in_working_roots(root, roots) {
        pack_working(root, file, skip)
    } else {
        pack(root, file, skip)
    }
}

/// Save an SI project folder (a working folder, or a folder project for Save As) as one file.
/// `skip`: more top folders of the project to leave out. Gives the file's size in bytes.
/// `over`: the stamp (si_share_stamp) of the file this one may replace, "" when none was there; not given, any.
#[tauri::command]
pub async fn si_pack(app: tauri::AppHandle, root: String, file: String, skip: Option<Vec<String>>, token: Option<String>, over: Option<String>) -> Result<u64, String> {
    crate::test_copy::may_change(&file)?;
    crate::ai::guard_key_file(&app, &file)?;
    let skip = skip.unwrap_or_default();
    let shown = file.clone();
    // (off the main thread: a large project takes a moment)
    // (a working copy, inside the app's working folder, keeps the hidden files its project file had)
    // (any place working copies may be, an earlier version's folder of a portable copy too)
    let roots = working_roots(&app).unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        // (put back however the pack ends, a panic too: the token stops nothing more, and is forgotten)
        struct Done(Option<String>);
        impl Drop for Done {
            fn drop(&mut self) {
                PACK_TOKEN.with(|t| *t.borrow_mut() = None);
                PACK_OVER.with(|o| *o.borrow_mut() = None);
                if let Some(t) = &self.0 {
                    packs().cancelled.remove(t);
                }
            }
        }
        let _done = Done(token.clone());
        PACK_TOKEN.with(|t| *t.borrow_mut() = token);
        PACK_OVER.with(|o| *o.borrow_mut() = over.map(|s| Some(s).filter(|s| !s.is_empty())));
        pack_for_roots(Path::new(&root), Path::new(&file), &skip, &roots)
    })
    .await
    .map_err(|e| format!("Could not save {shown}: {e}"))?
}

/// Stop the save `si_pack` is making under `token` before it replaces the file (Don't Save chosen
/// while an AutoSave was packing): what it wrote so far is deleted and the file is left as it was.
#[tauri::command]
pub fn si_pack_cancel(token: String) {
    // (kept even when it comes before its pack has started; stops for packs that never come, or
    // came after the pack was done, are forgotten after a while)
    let mut p = packs();
    let now = std::time::Instant::now();
    p.cancelled.retain(|_, at| now.duration_since(*at) < STALE_STOP);
    p.cancelled.insert(token, now);
}

/// How long a stop is kept for a pack that hasn't come or has gone already.
const STALE_STOP: Duration = Duration::from_secs(10 * 60);

/// The packs stopped (see `si_pack_cancel`), with when.
#[derive(Default)]
struct Packs {
    cancelled: std::collections::HashMap<String, std::time::Instant>,
}

thread_local! {
    /// The token of the save this thread is making (see `si_pack_cancel`).
    static PACK_TOKEN: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
    /// The stamp of the file the save this thread is making may replace (Some(None): none was there; None: any).
    static PACK_OVER: std::cell::RefCell<Option<Option<String>>> = const { std::cell::RefCell::new(None) };
}

fn packs() -> std::sync::MutexGuard<'static, Packs> {
    static PACKS: std::sync::LazyLock<std::sync::Mutex<Packs>> = std::sync::LazyLock::new(Default::default);
    PACKS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether the save this thread is making was stopped (`si_pack_cancel`).
fn pack_cancelled() -> bool {
    PACK_TOKEN.with(|t| t.borrow().as_ref().is_some_and(|t| packs().cancelled.contains_key(t)))
}

/// The message of a save stopped by `si_pack_cancel` (the app knows it by this start).
pub(crate) const PACK_STOPPED: &str = "The save was stopped";
/// The message of a save whose place has another file now than the one it was to replace (src/si/packed.ts knows it by this start).
pub(crate) const PACK_TAKEN: &str = "Another program saved a file there";

/// Delete a working folder (the project closed, or its recovered changes were saved or
/// discarded). Only a folder directly inside Chemweave's own si-working folder is deleted here.
#[tauri::command]
pub async fn si_discard_working(app: tauri::AppHandle, working: String) -> Result<(), String> {
    let roots = working_roots(&app)?;
    let dir = PathBuf::from(&working);
    if crate::folders::ends_in_separator(&working) || !roots.iter().any(|root| is_working(root, &dir)) {
        return Err(format!("not an SI working folder: {working}"));
    }
    // (off the main thread: a large project takes a moment to delete)
    tauri::async_runtime::spawn_blocking(move || match remove_working(&dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not delete {working}: {e}")),
    })
    .await
    .map_err(|e| format!("Could not delete the working copy: {e}"))?
}

/// The names of the working folders this run of the app made (working_id).
static MADE_HERE: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// A name for a new working folder (fresh_id), noted as this run's own (made_by_me).
fn working_id() -> String {
    let id = fresh_id();
    MADE_HERE.lock().unwrap_or_else(|e| e.into_inner()).push(id.clone());
    id
}

/// The page that opened this run's working folders has gone: they are left over now, and offered back.
#[cfg(desktop)]
pub(crate) fn page_gone() {
    MADE_HERE.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// Whether this run of the app made a working folder, by its name. The process id at the end of the
/// name is not enough: a copy left by a crash whose process id the system has given to this run since
/// would be taken for this run's own, and never offered back.
fn made_by_me(name: &str) -> bool {
    MADE_HERE.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|n| n == name)
}

/// The working folders there are (for recovery): each folder's path, when it last changed (ms
/// since 1970), whether this run of the app made it (never offered back: it may be opening
/// now), the project folder in it (the one with a project.json; "" when there is none), and
/// whether its delete was cut short.
#[tauri::command(async)]
pub fn si_list_working(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let mut out = Vec::new();
    for root in working_roots(&app)? {
        let Ok(entries) = std::fs::read_dir(&root) else { continue };
        for e in entries.flatten() {
            if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let modified = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
            let project = project_of_working(&e.path()).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
            let mine = made_by_me(&e.file_name().to_string_lossy());
            let deleting = e.path().join(DELETING).exists();
            out.push(serde_json::json!({ "working": e.path().to_string_lossy(), "modified": modified, "mine": mine, "root": project, "deleting": deleting }));
        }
    }
    Ok(serde_json::Value::Array(out))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ci-si-file-{tag}-{}", fresh_id()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_portable_copys_working_copies_stay_in_its_data_folder() {
        let stick = Path::new("/media/stick/Chemweave Data");
        let local = Path::new("/home/me/.local/share/app");
        assert_eq!(working_root_in(Some(stick), Some(local)), Some(stick.join("si-working")));
        assert_eq!(working_root_in(None, Some(local)), Some(local.join("si-working")));
        assert_eq!(working_root_in(None, None), None);
        // the folder a portable copy is found by is what decides it
        let dir = tmp("portable");
        assert_eq!(working_root_in(crate::portable::settings_folder_of(crate::portable::find(&dir).as_ref()), Some(local)), Some(local.join("si-working")));
        std::fs::create_dir(dir.join(crate::portable::FOLDER)).unwrap();
        let found = crate::portable::find(&dir);
        assert_eq!(working_root_in(crate::portable::settings_folder_of(found.as_ref()), Some(local)), Some(dir.join(crate::portable::FOLDER).join("si-working")));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn dates_round_trip() {
        // 2026-11-24 21:57:32 UTC is 1795557452 seconds after 1970 (date -u -d @1795557452)
        let t = UNIX_EPOCH + Duration::from_secs(1_795_557_452);
        let z = zip_time(t).unwrap();
        assert_eq!((z.year(), z.month(), z.day(), z.hour(), z.minute(), z.second()), (2026, 11, 24, 21, 57, 32));
        assert_eq!(system_time(z), Some(t));
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(days_from_civil(2000, 2, 29)), (2000, 2, 29));
    }

    /// Make `path` look last changed `secs` seconds ago.
    fn aged(path: &Path, secs: u64) {
        let f = std::fs::File::options().write(true).open(path).unwrap();
        f.set_modified(SystemTime::now() - Duration::from_secs(secs)).unwrap();
    }

    /// A save removes only temporary files left by saves cut short long ago: another save's, being
    /// written now, stays (and so do links and folders of the same name).
    #[test]
    fn a_save_leaves_another_saves_temporary_file_alone() {
        let base = tmp("temps");
        let p = base.join("SI");
        std::fs::create_dir_all(&p).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        let file = base.join("SI.chemsi");
        let busy = base.join(".SI.chemsi.saving-1-2-3");
        std::fs::write(&busy, "being written").unwrap();
        let stale = base.join(".SI.chemsi.saving-4-5-6");
        std::fs::write(&stale, "half").unwrap();
        aged(&stale, 2 * 60 * 60);
        let other = base.join(".Other.chemsi.saving-7-8-9");
        std::fs::write(&other, "another project's").unwrap();
        aged(&other, 2 * 60 * 60);
        pack(&p, &file, &[]).unwrap();
        assert!(busy.is_file(), "a temporary file written lately is another save's");
        assert!(!stale.exists(), "one unchanged for hours was left by a save cut short");
        assert!(other.is_file(), "another project file's are not this save's to remove");
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// A project file saved inside the folder it packs is never packed into the next save of it.
    #[test]
    fn a_project_file_inside_its_folder_is_not_packed_into_itself() {
        let base = tmp("inside");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/a.md"), b"a").unwrap();
        let file = p.join("SI.chemsi");
        pack(&p, &file, &[]).unwrap();
        pack(&p, &file, &[]).unwrap();
        // (and by another spelling of its path)
        pack(&p, &p.join("sections").join("..").join("SI.chemsi"), &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["project.json", "sections/a.md"]);
        // another .chemsi in a folder of the project is the project's own file, and is packed
        std::fs::write(p.join("sections/old.chemsi"), b"kept").unwrap();
        pack(&p, &file, &[]).unwrap();
        assert_eq!(ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap().len(), 3);
        // saved again inside the folder under another name: neither project file is packed into it
        let copy = p.join("copy.chemsi");
        pack(&p, &copy, &[]).unwrap();
        pack(&p, &copy, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&copy).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["project.json", "sections/a.md", "sections/old.chemsi"]);
        // nor is the file being saved when it is in a folder of the project, by any spelling of its path
        let deep = p.join("sections/deep.chemsi");
        pack(&p, &deep, &[]).unwrap();
        pack(&p, &p.join("sections/../sections/deep.chemsi"), &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&deep).unwrap()).unwrap();
        assert!((0..zip.len()).all(|i| zip.by_index(i).unwrap().name().unwrap() != "sections/deep.chemsi"));
        // nor through a hard link to it under another name
        #[cfg(unix)]
        {
            std::fs::hard_link(&deep, p.join("sections/linked.chemsi")).unwrap();
            pack(&p, &deep, &[]).unwrap();
            let mut zip = ZipArchive::new(std::fs::File::open(&deep).unwrap()).unwrap();
            let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
            assert!(!names.iter().any(|n| n == "sections/linked.chemsi" || n == "sections/deep.chemsi"), "{names:?}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// The names in a project file, sorted.
    fn names_in(file: &Path) -> Vec<String> {
        let mut zip = ZipArchive::new(std::fs::File::open(file).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        names
    }

    /// Run `f` each time a pack on this thread has listed its files, until dropped.
    struct OnListed;
    impl OnListed {
        fn run(f: impl FnMut() + 'static) -> OnListed {
            ON_LISTED.with(|x| *x.borrow_mut() = Some(Box::new(f)));
            OnListed
        }
    }
    impl Drop for OnListed {
        fn drop(&mut self) {
            ON_LISTED.with(|x| *x.borrow_mut() = None);
        }
    }

    #[test]
    fn a_save_goes_on_when_an_item_is_moved_to_the_trash_meanwhile() {
        let base = tmp("moved");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections/s-1/.keep")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/s-1/text.md"), b"text").unwrap();
        std::fs::write(p.join("sections/s-1/.keep/note"), b"hidden").unwrap();
        write_kept_hidden(&p, &["sections/s-1/.keep/note".to_string()]).unwrap();
        let file = base.join("SI.chemsi");
        let (root, tries) = (p.clone(), std::rc::Rc::new(std::cell::Cell::new(0)));
        let count = tries.clone();
        {
            let _on = OnListed::run(move || {
                count.set(count.get() + 1);
                if count.get() == 1 {
                    let (from, to) = (root.join("sections/s-1"), root.join("trash/s-1"));
                    std::fs::create_dir_all(root.join("trash")).unwrap();
                    std::fs::rename(&from, &to).unwrap();
                    move_kept_hidden(&root, &from, &to).unwrap();
                }
            });
            pack_working(&p, &file, &[]).unwrap();
        }
        assert_eq!(tries.get(), 2);
        assert_eq!(names_in(&file), vec!["project.json", "trash/s-1/.keep/note", "trash/s-1/text.md"]);
        // and when the Trash is emptied meanwhile, which leaves nothing of it in the project's folder
        let (root, times) = (p.clone(), std::rc::Rc::new(std::cell::Cell::new(0)));
        let count = times.clone();
        {
            let _on = OnListed::run(move || {
                count.set(count.get() + 1);
                if count.get() == 1 {
                    crate::folders::si_remove_trash(root.join("trash").to_string_lossy().into_owned()).unwrap();
                }
            });
            pack_working(&p, &file, &[]).unwrap();
        }
        assert_eq!(times.get(), 2);
        assert_eq!(names_in(&file), vec!["project.json"]);
        assert!(!p.join("trash").exists());
        assert_eq!(std::fs::read_dir(p.join("build/chemweave-undo")).unwrap().count(), 0);
        // files that keep going: given up after a few tries, the file left as it was and nothing left beside it
        let was = std::fs::read(&file).unwrap();
        for i in 0..20 {
            std::fs::write(p.join(format!("sections/f-{i:02}")), b"x").unwrap();
        }
        let (root, count) = (p.clone(), tries.clone());
        tries.set(0);
        {
            let _on = OnListed::run(move || {
                std::fs::remove_file(root.join(format!("sections/f-{:02}", count.get()))).unwrap();
                count.set(count.get() + 1);
            });
            assert!(pack(&p, &file, &[]).unwrap_err().starts_with("Could not read "));
        }
        assert_eq!(tries.get(), PACK_TRIES);
        assert_eq!(std::fs::read(&file).unwrap(), was);
        assert_eq!(std::fs::read_dir(&base).unwrap().count(), 2);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_pack_waiting_for_its_drive_holds_up_no_other_project() {
        let base = tmp("drive-waits");
        let p = base.join("SI");
        std::fs::create_dir_all(&p).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        let free = std::rc::Rc::new(std::cell::Cell::new(0));
        let seen = free.clone();
        ON_TARGET.with(|f| {
            *f.borrow_mut() = Some(Box::new(move || {
                // (as another project's file is moved meanwhile)
                let (tx, rx) = std::sync::mpsc::channel();
                std::thread::spawn(move || {
                    let _held = hold_files();
                    let _ = tx.send(());
                });
                if rx.recv_timeout(Duration::from_secs(5)).is_ok() {
                    seen.set(seen.get() + 1);
                }
            }))
        });
        pack_working(&p, &base.join("One.chemsi"), &[]).unwrap();
        pack(&p, &base.join("Two.chemsi"), &[]).unwrap();
        ON_TARGET.with(|f| *f.borrow_mut() = None);
        assert!(free.get() >= 2 && base.join("One.chemsi").is_file() && base.join("Two.chemsi").is_file());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_move_waits_until_a_packs_files_are_listed() {
        let base = tmp("held");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/a.md"), b"a").unwrap();
        let held = hold_files();
        let (from, to) = (p.join("sections/a.md"), p.join("trash/a.md"));
        let (f, t) = (from.to_string_lossy().into_owned(), to.to_string_lossy().into_owned());
        let moving = std::thread::spawn(move || crate::folders::move_in_project(f, t, None));
        std::thread::sleep(Duration::from_millis(100));
        assert!(from.is_file() && !to.exists());
        drop(held);
        moving.join().unwrap().unwrap();
        assert!(!from.exists() && to.is_file());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_folder_gone_since_it_was_listed_is_told_from_one_that_cant_be_read() {
        let base = tmp("gone-folder");
        let e = files_of_on(&base.join("not-there"), &[], None, None, None).unwrap_err();
        assert_eq!(e.gone, Some(base.join("not-there")));
        std::fs::write(base.join("a-file"), b"").unwrap();
        assert_eq!(files_of_on(&base.join("a-file"), &[], None, None, None).unwrap_err().gone, None);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_zip_with_backslashes_between_its_folders_opens_everywhere() {
        let base = tmp("backslashes");
        let file = base.join("a.zip");
        zip_of(&file, &["Example SI\\project.json", "Example SI\\sections\\s-1\\text.md"]);
        assert!(names_in(&file).iter().all(|n| n.contains('\\') && !n.contains('/')));
        let (project, renamed, _left) = unpack(&file, &base.join("a"), false).unwrap();
        assert_eq!(project, base.join("a").join("Example SI"));
        assert!(project.join("sections").join("s-1").join("text.md").is_file());
        assert!(renamed.is_empty(), "{renamed:?}");
        // never out of the folder
        zip_of(&file, &["project.json", "..\\out.txt", "a\\..\\..\\out.txt"]);
        unpack(&file, &base.join("b"), false).unwrap();
        assert!(!base.join("out.txt").exists());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn an_unpack_cut_short_leaves_no_project_to_offer_back() {
        let base = tmp("cut-short");
        let file = base.join("a.chemsi");
        zip_of(&file, &["project.json", "sections/s-1/text.md", "sections/s-1/project.json"]);
        // (cut short: a file in it that can't be unpacked, its data damaged)
        let mut bytes = std::fs::read(&file).unwrap();
        let at = bytes.windows(20).rposition(|w| w == b"sections/s-1/text.md" ).unwrap();
        let data = bytes[..at].windows(20).rposition(|w| w == b"sections/s-1/text.md").unwrap() + 20;
        bytes[data] ^= 0xff;
        bytes[data + 1] ^= 0xff;
        let broken = base.join("broken.chemsi");
        std::fs::write(&broken, bytes).unwrap();
        let into = base.join("w").join("a");
        assert!(unpack_working(&broken, &base.join("w"), &into, false).is_err());
        assert!(into.join("project.json").is_file());
        assert_eq!(project_of_working(&base.join("w")), None);
        // whole: found, with every file
        let (project, _, _) = unpack_working(&file, &base.join("ok"), &base.join("ok").join("a"), false).unwrap();
        assert_eq!(project_of_working(&base.join("ok")), Some(project.clone()));
        let got: Vec<String> = files_of(&project, &[], Some(&ALL_HIDDEN)).unwrap().into_iter().map(|(rel, _)| rel).collect();
        assert_eq!(got, vec!["project.json", "sections/s-1/project.json", "sections/s-1/text.md"]);
        assert_eq!(std::fs::read(project.join("project.json")).unwrap(), b"project.json");
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_working_folder_only_partly_deleted_is_no_project_to_offer_back() {
        let base = tmp("part-deleted");
        let w = base.join("w");
        std::fs::create_dir_all(w.join("SI").join("sections")).unwrap();
        std::fs::write(w.join("SI").join("project.json"), b"{}").unwrap();
        assert!(project_of_working(&w).is_some());
        // (stopped after one folder of it, as by a file another program has open)
        let stopped = remove_working_by(&w, |x| {
            std::fs::remove_dir(x.join("sections"))?;
            Err(std::io::Error::other("in use"))
        });
        assert!(stopped.is_err());
        assert!(w.join("SI").join("project.json").is_file());
        assert_eq!(project_of_working(&w), None);
        remove_working(&w).unwrap();
        assert!(!w.exists());
        assert_eq!(remove_working(&w).unwrap_err().kind(), std::io::ErrorKind::NotFound);
        // a link in its place goes, and what it leads to stays
        let away = base.join("away");
        std::fs::create_dir_all(away.join("SI")).unwrap();
        std::os::unix::fs::symlink(&away, &w).unwrap();
        remove_working(&w).unwrap();
        assert!(w.symlink_metadata().is_err() && away.join("SI").is_dir() && !away.join(DELETING).exists());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_save_through_a_link_writes_the_file_it_leads_to() {
        let base = tmp("through-link");
        let p = base.join("SI");
        std::fs::create_dir_all(&p).unwrap();
        std::fs::create_dir_all(base.join("real")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        let (real, link) = (base.join("real").join("SI.chemsi"), base.join("SI.chemsi"));
        std::fs::write(&real, b"old").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        pack(&p, &link, &[]).unwrap();
        assert!(link.symlink_metadata().unwrap().is_symlink());
        assert_eq!(names_in(&real), vec!["project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// A pipe or a folder given as a project file is refused at once, not waited on.
    #[cfg(unix)]
    #[test]
    fn opens_only_an_ordinary_file_as_a_project_file() {
        let base = tmp("not-a-file");
        let pipe = base.join("x.chemsi");
        let c = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0);
        let e = unpack(&pipe, &base.join("out"), cfg!(windows)).unwrap_err();
        assert!(e.contains("not an ordinary file"), "{e}");
        let e = unpack(&base, &base.join("out2"), cfg!(windows)).unwrap_err();
        assert!(e.contains("a folder"), "{e}");
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn finds_a_windows_device_name_anywhere_in_a_zipped_path() {
        for p in ["NUL", "sections/COM1", "sections/aux.cdxml", "con/text.md", "a/Lpt3.txt/b.md", "nul "] {
            assert!(has_device_name(Path::new(p)), "{p}");
        }
        for p in ["project.json", "sections/01_general/text.md", "console/a.md", "auxiliary.cdxml", "COM0", "sections/com10.md"] {
            assert!(!has_device_name(Path::new(p)), "{p}");
        }
    }

    /// A zip entry named like a Windows device is unpacked there with a "_" in front, and named,
    /// so the next save keeps it (coordinators #1088); elsewhere it is unpacked as it is.
    #[test]
    fn unpacks_a_project_renaming_device_names() {
        let base = tmp("devices");
        let file = base.join("SI.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json", "sections/aux.cdxml", "sections/_aux.cdxml", "NUL", "sections/text.md"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let out = base.join("open");
        let (root, renamed, _left) = unpack(&file, &out, true).unwrap();
        assert!(root.join("sections/text.md").is_file());
        // (the "_" name already taken by another entry: one more "_")
        assert_eq!(std::fs::read(root.join("sections/__aux.cdxml")).unwrap(), b"sections/aux.cdxml");
        assert_eq!(std::fs::read(root.join("sections/_aux.cdxml")).unwrap(), b"sections/_aux.cdxml");
        assert_eq!(std::fs::read(root.join("_NUL")).unwrap(), b"NUL");
        assert_eq!(renamed, vec!["sections/aux.cdxml\u{0}sections/__aux.cdxml".to_string(), "NUL\u{0}_NUL".to_string()]);
        if !cfg!(windows) {
            let (root, renamed, _left) = unpack(&file, &base.join("open2"), false).unwrap();
            assert!(root.join("sections/aux.cdxml").is_file());
            assert!(renamed.is_empty());
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn unpacks_renamed_device_names_inside_the_folder_without_overwriting() {
        let base = tmp("devices2");
        let file = base.join("SI.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            // (a doubled slash names the same file as "sections/_aux.cdxml" once unpacked; a folder
            // named like a device with a drive-like name after it stays in the folder, renamed)
            for name in ["project.json", "sections/aux.cdxml", "sections//_aux.cdxml", "AUX/C:notes.txt", "NUL/x.txt"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let out = base.join("open");
        let (root, renamed, _left) = unpack(&file, &out, true).unwrap();
        assert_eq!(std::fs::read(root.join("sections/_aux.cdxml")).unwrap(), b"sections//_aux.cdxml");
        assert_eq!(std::fs::read(root.join("sections/__aux.cdxml")).unwrap(), b"sections/aux.cdxml");
        assert_eq!(std::fs::read(root.join("_NUL/x.txt")).unwrap(), b"NUL/x.txt");
        // (the name with a ":" is renamed too, inside the folder, and listed)
        assert_eq!(std::fs::read(root.join("_AUX/C_notes.txt")).unwrap(), b"AUX/C:notes.txt");
        assert_eq!(renamed, vec!["sections/aux.cdxml\u{0}sections/__aux.cdxml".to_string(), "AUX/C:notes.txt\u{0}_AUX/C_notes.txt".to_string(), "NUL/x.txt\u{0}_NUL/x.txt".to_string()]);
        assert_eq!(name_key("Sections\\\\./_AUX.cdxml"), "sections/_aux.cdxml");
        assert_eq!(zipped_names("a//./b\\c.txt"), Some(vec!["a".to_string(), "b".to_string(), "c.txt".to_string()]));
        assert_eq!(zipped_names("a/../b"), None);
        assert_eq!(zipped_names("/"), None);
        assert_eq!(windows_safe_name("C:notes.txt"), "C_notes.txt");
        assert_eq!(windows_safe_name("aux.cdxml"), "_aux.cdxml");
        assert_eq!(windows_safe_name("draft. "), "draft. _");
        assert_eq!(windows_safe_name("Scheme 1.cdxml"), "Scheme 1.cdxml");
        // (255 characters on a Linux-made project; one more with the "_" in front)
        let long = format!("aux.{}.cdxml", "x".repeat(245));
        assert_eq!(long.len(), 255);
        let fitted = fit_name(windows_safe_name(&long));
        assert_eq!(fitted.encode_utf16().count(), 255);
        assert!(fitted.starts_with("_aux") && fitted.ends_with(".cdxml"));
        assert_eq!(fit_name("short.md".to_string()), "short.md");
        // (255 characters ending in a space: the "_" windows_safe_name adds is not cut off again)
        let spaced = format!("{} ", "x".repeat(254));
        let fitted = fit_name(windows_safe_name(&spaced));
        assert_eq!(fitted.encode_utf16().count(), 255);
        assert!(fitted.ends_with('_'));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn unpacks_a_second_entry_for_a_file_and_a_folder_name_without_losing_either() {
        let base = tmp("devices3");
        let file = base.join("SI.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            // (a rooted name for a file already there, and a renamed file whose new name a later entry's folder takes)
            for name in ["project.json", "sections/a.md", "/sections/a.md", "sections/plot:.cdxml", "sections/plot_.cdxml/data.txt"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let (root, mut renamed, _left) = unpack(&file, &base.join("open"), true).unwrap();
        assert_eq!(std::fs::read(root.join("sections/a.md")).unwrap(), b"sections/a.md");
        assert_eq!(std::fs::read(root.join("sections/_a.md")).unwrap(), b"/sections/a.md");
        assert_eq!(std::fs::read(root.join("sections/_plot_.cdxml")).unwrap(), b"sections/plot:.cdxml");
        assert_eq!(std::fs::read(root.join("sections/plot_.cdxml/data.txt")).unwrap(), b"sections/plot_.cdxml/data.txt");
        // (in any order: the rooted name is unpacked last)
        renamed.sort();
        assert_eq!(renamed, vec!["sections/a.md\u{0}sections/_a.md".to_string(), "sections/plot:.cdxml\u{0}sections/_plot_.cdxml".to_string()]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_the_plainly_written_project_json_of_two() {
        let base = tmp("plain-project");
        let file = base.join("SI.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["./project.json", "sections/a.md", "project.json"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        for (to, windows) in [("win", true), ("unix", false)] {
            let (root, renamed, _left) = unpack(&file, &base.join(to), windows).unwrap();
            assert_eq!(std::fs::read(root.join("project.json")).unwrap(), b"project.json");
            assert_eq!(std::fs::read(root.join("_project.json")).unwrap(), b"./project.json");
            assert_eq!(renamed, vec!["project.json\u{0}_project.json".to_string()]);
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_file_named_from_the_top_of_a_disk_never_takes_the_projects_own_name() {
        let base = tmp("plain-file");
        let file = base.join("SI.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json", "/sections/a/text.md", "sections/a/text.md"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        for (to, windows) in [("win", true), ("unix", false)] {
            let (root, renamed, _left) = unpack(&file, &base.join(to), windows).unwrap();
            assert_eq!(std::fs::read(root.join("sections/a/text.md")).unwrap(), b"sections/a/text.md");
            assert_eq!(renamed.len(), 1, "{renamed:?}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn refuses_a_zip_nested_too_deep_or_with_no_name_left() {
        let base = tmp("refuse-deep");
        let deep = base.join("deep.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&deep).unwrap());
            z.start_file("project.json", SimpleFileOptions::default()).unwrap();
            z.write_all(b"{}").unwrap();
            let name = format!("{}a.txt", "d/".repeat(MAX_NAME_PARTS));
            z.start_file(name.as_str(), SimpleFileOptions::default()).unwrap();
            z.write_all(b"x").unwrap();
            z.finish().unwrap();
        }
        let err = unpack(&deep, &base.join("open-deep"), true).unwrap_err();
        assert!(err.contains("64 or more folders deep"), "{err}");
        // (one name spelled 1100 ways, a//x, a///x ...: more than are tried)
        let many = base.join("many.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&many).unwrap());
            z.start_file("project.json", SimpleFileOptions::default()).unwrap();
            z.write_all(b"{}").unwrap();
            let long = format!("{}.txt", "x".repeat(250));
            for k in 1..=1100 {
                let name = format!("a{}{long}", "/".repeat(k));
                z.start_file(name.as_str(), SimpleFileOptions::default()).unwrap();
                z.write_all(b"x").unwrap();
            }
            z.finish().unwrap();
        }
        let err = unpack(&many, &base.join("open-many"), true).unwrap_err();
        assert!(err.contains("no name was left"), "{err}");
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn unpacks_renamed_folder_without_merging_or_failing_on_file_collision() {
        let base = tmp("dir-collisions");
        // (a renamed folder NUL/ must not merge into a real _NUL/ folder)
        let merged = base.join("merge.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&merged).unwrap());
            for name in ["project.json", "_NUL/a.txt", "NUL/b.txt", "NUL/c.txt"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let (root, renamed, _left) = unpack(&merged, &base.join("open-merge"), true).unwrap();
        assert_eq!(std::fs::read(root.join("_NUL/a.txt")).unwrap(), b"_NUL/a.txt");
        assert_eq!(std::fs::read(root.join("__NUL/b.txt")).unwrap(), b"NUL/b.txt");
        assert_eq!(std::fs::read(root.join("__NUL/c.txt")).unwrap(), b"NUL/c.txt");
        assert_eq!(renamed, vec!["NUL/b.txt\u{0}__NUL/b.txt".to_string(), "NUL/c.txt\u{0}__NUL/c.txt".to_string()]);
        // (nested renamed folders: NUL/AUX/1.txt and NUL/_AUX/2.txt must not merge into _NUL/_AUX/, in either order)
        for (tag, order) in [("aux-first", ["project.json", "NUL/AUX/1.txt", "NUL/_AUX/2.txt"]), ("under-first", ["project.json", "NUL/_AUX/2.txt", "NUL/AUX/1.txt"])] {
            let nested = base.join(format!("{tag}.chemsi"));
            let mut z = ZipWriter::new(std::fs::File::create(&nested).unwrap());
            for name in order {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
            let (r, _, _left) = unpack(&nested, &base.join(format!("open-{tag}")), true).unwrap();
            assert_eq!(std::fs::read(r.join("_NUL/__AUX/1.txt")).unwrap(), b"NUL/AUX/1.txt");
            assert_eq!(std::fs::read(r.join("_NUL/_AUX/2.txt")).unwrap(), b"NUL/_AUX/2.txt");
            assert!(!r.join("_NUL/_AUX/1.txt").exists());
        }
        // (nested file and folder collisions inside a renamed folder)
        let deep = base.join("deep.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&deep).unwrap());
            for name in ["project.json", "NUL/aux.txt", "NUL/_aux.txt", "NUL/CON/a.txt", "NUL/_CON"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let (r, _, _left) = unpack(&deep, &base.join("open-deep"), true).unwrap();
        assert_eq!(std::fs::read(r.join("_NUL/__aux.txt")).unwrap(), b"NUL/aux.txt");
        assert_eq!(std::fs::read(r.join("_NUL/_aux.txt")).unwrap(), b"NUL/_aux.txt");
        assert_eq!(std::fs::read(r.join("_NUL/__CON/a.txt")).unwrap(), b"NUL/CON/a.txt");
        assert_eq!(std::fs::read(r.join("_NUL/_CON")).unwrap(), b"NUL/_CON");
        // (a file _aux beside a folder aux/, in either order, keeps both without failing)
        for (tag, order) in [("file-first", ["project.json", "_aux", "aux/x.txt"]), ("dir-first", ["project.json", "aux/x.txt", "_aux"])] {
            let file = base.join(format!("{tag}.chemsi"));
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in order {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
            let (r, _, _left) = unpack(&file, &base.join(format!("open-{tag}")), true).unwrap();
            assert_eq!(std::fs::read(r.join("_aux")).unwrap(), b"_aux");
            assert_eq!(std::fs::read(r.join("__aux/x.txt")).unwrap(), b"aux/x.txt");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn unpacks_a_long_name_a_case_variant_of_a_renamed_folder_and_an_empty_renamed_folder() {
        let base = tmp("batch-50");
        let file = base.join("p.chemsi");
        let long = format!("{}.txt", "a".repeat(300));
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json", long.as_str(), "NUL/a.txt", "nul/b.txt"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(b"x").unwrap();
            }
            z.add_directory("AUX/", SimpleFileOptions::default()).unwrap();
            z.finish().unwrap();
        }
        let (root, renamed, _left) = unpack(&file, &base.join("win"), true).unwrap();
        // (a name over Windows' 255 characters is cut to fit, keeping its extension, as a renamed one is)
        let cut = format!("{}.txt", "a".repeat(251));
        assert!(root.join(&cut).is_file());
        assert!(renamed.contains(&format!("{long}\u{0}{cut}")), "{renamed:?}");
        // (a cut that ends in a space ends in "_" instead, as fit_name's own, and one that leaves a
        // device name is made safe again)
        assert_eq!(seg_name(&format!("{} {}", "a".repeat(254), "b".repeat(10))), format!("{}_", "a".repeat(254)));
        let dev = seg_name(&format!("aux{}z.x", " ".repeat(300)));
        assert!(!crate::windows_device_path(&dev) && dev.starts_with("_aux") && dev.ends_with(".x"), "{dev}");
        // (on Windows "NUL/" and "nul/" are one folder, as "A/" and "a/" are)
        assert!(root.join("_NUL/a.txt").is_file());
        assert!(root.join("_NUL/b.txt").is_file());
        assert!(renamed.contains(&"nul/b.txt\u{0}_NUL/b.txt".to_string()), "{renamed:?}");
        // (an empty folder entry renamed is said too)
        assert!(root.join("_AUX").is_dir());
        assert!(renamed.contains(&"AUX/\u{0}_AUX/".to_string()), "{renamed:?}");
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// A project file of these files (each holding its own name) and folder entries (ending in "/").
    fn zip_of(file: &Path, names: &[&str]) {
        let mut z = ZipWriter::new(std::fs::File::create(file).unwrap());
        for name in names {
            if name.ends_with('/') {
                z.add_directory(*name, SimpleFileOptions::default()).unwrap();
            } else {
                z.start_file(*name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
        }
        z.finish().unwrap();
    }

    #[test]
    fn a_build_folder_of_the_persons_own_beside_build_is_kept_through_open_and_save() {
        // (as Windows opens it, where Build/ and build/ are one folder: Build/'s files, unpacked into
        // build/, were left out with it at the next save)
        let base = tmp("own-build");
        let cases: [(&str, &[&str], &str); 4] = [
            ("files", &["project.json", "build/undo.json", "Build/notes.txt"], "Build/notes.txt\u{0}_Build/notes.txt"),
            ("theirs-first", &["Build/notes.txt", "build/undo.json", "project.json"], "Build/notes.txt\u{0}_Build/notes.txt"),
            // (a zip tool's entry for an empty build/ makes the folder too)
            ("empty", &["project.json", "build/", "Build/", "Build/notes.txt"], "Build/notes.txt\u{0}_Build/notes.txt"),
            // (a zip of the project's folder)
            ("nested", &["My SI/project.json", "My SI/build/undo.json", "My SI/Build/notes.txt"], "My SI/Build/notes.txt\u{0}My SI/_Build/notes.txt"),
        ];
        for (tag, names, note) in cases {
            let file = base.join(format!("{tag}.chemsi"));
            zip_of(&file, names);
            let (root, renamed, _left) = unpack(&file, &base.join(tag), true).unwrap();
            assert_eq!(renamed, vec![note.to_string()], "{tag}");
            let saved = base.join(format!("{tag} saved.chemsi"));
            pack_working(&root, &saved, &[]).unwrap();
            let mut zip = ZipArchive::new(std::fs::File::open(&saved).unwrap()).unwrap();
            let got: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
            assert_eq!(got, vec!["_Build/notes.txt", "project.json"], "{tag}");
        }
        // (two of the person's own, and a _Build/ there already: none merged with another's files lost)
        let file = base.join("three.chemsi");
        zip_of(&file, &["project.json", "build/undo.json", "Build/a.txt", "BUILD/a.txt", "_build/a.txt", "Snapshots/mine.zip", "snapshots/x.zip"]);
        let (root, _, _left) = unpack(&file, &base.join("three"), true).unwrap();
        let mut held: Vec<Vec<u8>> = files_of(&root, &[], None).unwrap().into_iter().map(|(_, p)| std::fs::read(p).unwrap()).collect();
        held.sort();
        assert_eq!(held, [&b"BUILD/a.txt"[..], b"Build/a.txt", b"Snapshots/mine.zip", b"_build/a.txt", b"project.json", b"snapshots/x.zip"]);
        assert!(root.join("_Snapshots/mine.zip").is_file());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_build_folder_alone_or_deeper_in_the_project_keeps_its_name() {
        let base = tmp("own-build-alone");
        let file = base.join("p.chemsi");
        zip_of(&file, &["project.json", "Build/notes.txt", "sections/build/a.txt", "sections/Build/b.txt", "Snapshots/mine.zip"]);
        let (root, renamed, _left) = unpack(&file, &base.join("open"), true).unwrap();
        assert_eq!(renamed, Vec::<String>::new());
        assert!(root.join("Build/notes.txt").is_file() && root.join("sections/Build/b.txt").is_file());
        // (a disk that tells case apart keeps both by their own names)
        let file = base.join("both.chemsi");
        zip_of(&file, &["project.json", "build/undo.json", "Build/notes.txt"]);
        if !dir_is_case_insensitive(&base) {
            let (root, renamed, _left) = unpack(&file, &base.join("both"), false).unwrap();
            assert_eq!(renamed, Vec::<String>::new());
            assert!(root.join("Build/notes.txt").is_file());
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn tells_apart_two_names_of_underscores_cut_to_one() {
        let base = tmp("underscores");
        let file = base.join("p.chemsi");
        let long = |n: usize, ext: &str| format!("{}{ext}", "_".repeat(n));
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json".to_string(), long(300, ".txt"), long(301, ".txt"), long(255, ""), format!("{}  ", long(254, "")), format!("{}/a.txt", long(300, "")), format!("{}/a.txt", long(301, ""))] {
                z.start_file(name.as_str(), SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        for (to, windows) in [("win", true), ("unix", false)] {
            let (root, _, _left) = unpack(&file, &base.join(to), windows).unwrap();
            let files = files_of(&root, &[], None).unwrap();
            assert_eq!(files.len(), 7, "{to}");
            let held: std::collections::HashSet<Vec<u8>> = files.iter().map(|(_, p)| std::fs::read(p).unwrap()).collect();
            assert_eq!(held.len(), 7, "{to}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn cuts_a_name_too_long_for_this_systems_disk() {
        let base = tmp("long-name");
        let file = base.join("p.chemsi");
        // (100 Greek letters fit; 200 are 400 bytes, over Linux's 255; and 300 Latin ones fit nowhere)
        let (short, greek, latin) = (format!("{}.txt", "β".repeat(100)), format!("{}.txt", "β".repeat(200)), format!("{}/a.txt", "a".repeat(300)));
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json", short.as_str(), greek.as_str(), latin.as_str()] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(name.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let (root, renamed, _left) = unpack(&file, &base.join("open"), false).unwrap();
        assert_eq!(std::fs::read(root.join(&short)).unwrap(), short.as_bytes());
        assert_eq!(std::fs::read(root.join("a".repeat(255)).join("a.txt")).unwrap(), latin.as_bytes());
        assert!(renamed.contains(&format!("{latin}\u{0}{}/a.txt", "a".repeat(255))), "{renamed:?}");
        if cfg!(not(windows)) {
            let cut = format!("{}.txt", "β".repeat(125));
            assert_eq!(std::fs::read(root.join(&cut)).unwrap(), greek.as_bytes());
            assert!(renamed.contains(&format!("{greek}\u{0}{cut}")), "{renamed:?}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Names alike in all but what is cut off, or in letter case, each keep their own files, folder by folder.
    #[test]
    fn keeps_apart_folders_and_files_alike_once_cut() {
        let base = tmp("alike-cut");
        let (a, g, u) = ("a".repeat(260), "β".repeat(200), "_".repeat(254));
        let dirs = [format!("{a}-run1"), format!("{a}-run2"), format!("{g}1"), format!("{g}2"), format!("{u}a"), format!("{u}A"), "_".repeat(255), "a".repeat(255), format!("{a}-run1/{g}1"), format!("{a}-run1/{g}2")];
        for (tag, windows) in [("win", true), ("unix", false)] {
            for flat in [false, true] {
                let file = base.join(format!("{tag}-{flat}.chemsi"));
                // (Windows counts UTF-16 units, so its names in Greek don't fit a Linux disk this runs on;
                // and a name can't be a file and a folder at once, so the files alone leave out the nested ones)
                let dirs: Vec<&String> = dirs.iter().filter(|d| !(windows && cfg!(not(windows)) && d.contains('β')) && !(flat && d.contains('/'))).collect();
                let names: Vec<String> = dirs.iter().flat_map(|d| if flat { [format!("private/{d}.txt"), format!("private/{d}")] } else { [format!("private/{d}/data.txt"), format!("private/{d}/other.txt")] }).collect();
                {
                    let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
                    z.start_file("project.json", SimpleFileOptions::default()).unwrap();
                    z.write_all(b"{}").unwrap();
                    for n in &names {
                        z.start_file(n.as_str(), SimpleFileOptions::default()).unwrap();
                        z.write_all(n.as_bytes()).unwrap();
                    }
                    z.finish().unwrap();
                }
                let (root, renamed, _left) = unpack(&file, &base.join(format!("{tag}-{flat}")), windows).unwrap();
                let files = files_of(&root, &[], None).unwrap();
                assert_eq!(files.len(), names.len() + 1, "{tag} {flat}");
                // (which folder in the zip each folder on the disk holds the files of: one each)
                let mut from: std::collections::HashMap<String, String> = std::collections::HashMap::new();
                for (rel, path) in &files {
                    if rel == "project.json" {
                        continue;
                    }
                    let was = std::fs::read_to_string(path).unwrap();
                    assert!(rel == &was || renamed.contains(&format!("{was}\u{0}{rel}")), "{was} is not said to be {rel}");
                    let (now, old) = (rel.rsplit_once('/').unwrap().0, was.rsplit_once('/').unwrap().0);
                    assert_eq!(from.entry(now.to_string()).or_insert_with(|| old.to_string()), old, "two folders in one");
                }
                assert_eq!(from.len(), if flat { 1 } else { dirs.len() });
            }
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_save_removes_an_earlier_versions_temporary_file_with_a_long_name() {
        let base = tmp("long-stale");
        let root = base.join("SI");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        let name = format!("{}.chemsi", "a".repeat(205));
        let stale = base.join(format!(".{name}.saving-4-5-6"));
        std::fs::write(&stale, "half").unwrap();
        aged(&stale, 2 * 60 * 60);
        pack(&root, &base.join(&name), &[]).unwrap();
        assert!(!stale.exists());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn saves_a_project_file_with_a_name_as_long_as_the_disk_holds() {
        let base = tmp("long-save");
        let root = base.join("SI");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("project.json"), "{}").unwrap();
        let file = base.join(format!("{}.chemsi", "a".repeat(248)));
        pack(&root, &file, &[]).unwrap();
        assert!(file.is_file());
        assert_eq!(std::fs::read_dir(&base).unwrap().count(), 2);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn telling_whether_a_folder_is_case_insensitive_writes_nothing_into_it() {
        let base = tmp("batch-50-case");
        let dir = base.join("Project Folder");
        std::fs::create_dir_all(&dir).unwrap();
        let insensitive = dir_is_case_insensitive(&dir);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        // (where "project folder" can be made beside it, the two are different folders: case-sensitive)
        if std::fs::create_dir(base.join("project folder")).is_ok() {
            assert!(!insensitive);
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn unpacks_duplicate_and_case_variant_entries_without_overwriting() {
        let base = tmp("dups");
        let file = base.join("dups.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for (name, body) in [("project.json", b"{}" as &[u8]), ("a//b.txt", b"first"), ("a/b.txt", b"second"), ("a/Note.txt", b"upper"), ("a/note.txt", b"lower")] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(body).unwrap();
            }
            z.finish().unwrap();
        }
        let (win_root, win_renamed, _left) = unpack(&file, &base.join("win"), true).unwrap();
        assert_eq!(std::fs::read(win_root.join("a/b.txt")).unwrap(), b"first");
        assert_eq!(std::fs::read(win_root.join("a/_b.txt")).unwrap(), b"second");
        assert_eq!(std::fs::read(win_root.join("a/Note.txt")).unwrap(), b"upper");
        assert_eq!(std::fs::read(win_root.join("a/_note.txt")).unwrap(), b"lower");
        assert_eq!(win_renamed.len(), 2);
        // (on non-Windows, case variants stay distinct on a case-sensitive filesystem while exact duplicates are still kept)
        let (unix_root, unix_renamed, _left) = unpack(&file, &base.join("unix"), false).unwrap();
        assert_eq!(std::fs::read(unix_root.join("a/b.txt")).unwrap(), b"first");
        assert_eq!(std::fs::read(unix_root.join("a/_b.txt")).unwrap(), b"second");
        if !dir_is_case_insensitive(&base) {
            assert_eq!(std::fs::read(unix_root.join("a/Note.txt")).unwrap(), b"upper");
            assert_eq!(std::fs::read(unix_root.join("a/note.txt")).unwrap(), b"lower");
            assert!(!unix_root.join("a/_note.txt").exists());
            assert_eq!(unix_renamed, vec!["a/b.txt\u{0}a/_b.txt".to_string()]);
        } else {
            assert_eq!(std::fs::read(unix_root.join("a/Note.txt")).unwrap(), b"upper");
            assert_eq!(std::fs::read(unix_root.join("a/_note.txt")).unwrap(), b"lower");
            assert_eq!(unix_renamed.len(), 2);
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_a_build_folder_in_other_letter_case_on_every_disk() {
        // (Chemweave makes build/ by that very name only, so a Build/ is the person's own, kept on a
        // disk that doesn't tell case apart too, where build/'s files land in it; only Chemweave's
        // undo holding folder there is left out)
        let base = tmp("pack-build-case");
        let p = base.join("P");
        std::fs::create_dir_all(p.join("Build")).unwrap();
        std::fs::write(p.join("project.json"), br#"{"title":"P"}"#).unwrap();
        std::fs::write(p.join("Build/notes.txt"), "own").unwrap();
        std::fs::create_dir_all(p.join("Build/chemweave-undo/u1")).unwrap();
        std::fs::write(p.join("Build/chemweave-undo/u1/a.txt"), "held").unwrap();
        let file = base.join("P.chemsi");
        pack(&p, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        let wanted: Vec<&str> = if p.join("build").is_dir() { vec!["Build/notes.txt", "project.json"] } else { vec!["Build/chemweave-undo/u1/a.txt", "Build/notes.txt", "project.json"] };
        assert_eq!(names, wanted);
        // (as a disk that doesn't tell case apart reads it, where build/'s files land in Build/:
        // the person's files there are kept, Chemweave's undo holding folder is not)
        let names: Vec<String> = files_of_on(&p, &[], None, None, Some("Build".into())).unwrap().into_iter().map(|(rel, _)| rel).collect();
        assert_eq!(names, vec!["Build/notes.txt", "project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_build_folders_in_other_letter_case_with_no_build_on_a_disk_that_tells_case_apart() {
        let base = tmp("pack-build-two");
        let p = base.join("P");
        std::fs::create_dir_all(p.join("BUILD")).unwrap();
        // (a disk that tells case apart only, asked of the disk itself: on one that doesn't, the
        // second folder is the first)
        if p.join("Build").exists() {
            std::fs::remove_dir_all(&base).unwrap();
            return;
        }
        std::fs::create_dir_all(p.join("Build")).unwrap();
        std::fs::write(p.join("project.json"), br#"{"title":"P"}"#).unwrap();
        std::fs::write(p.join("BUILD/a.txt"), "own").unwrap();
        std::fs::write(p.join("Build/b.txt"), "own").unwrap();
        let file = base.join("P.chemsi");
        pack(&p, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["BUILD/a.txt", "Build/b.txt", "project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_a_build_folder_in_other_letter_case_beside_build() {
        // (a disk that tells case apart only, asked of the disk itself: on one that doesn't, Build
        // and build are one folder)
        let base = tmp("pack-build-beside");
        let p = base.join("P");
        std::fs::create_dir_all(p.join("build")).unwrap();
        if p.join("BUILD").exists() {
            std::fs::remove_dir_all(&base).unwrap();
            return;
        }
        std::fs::create_dir_all(p.join("Build")).unwrap();
        std::fs::write(p.join("project.json"), br#"{"title":"P"}"#).unwrap();
        std::fs::write(p.join("build/undo.json"), "{}").unwrap();
        std::fs::write(p.join("Build/notes.txt"), "own").unwrap();
        let file = base.join("P.chemsi");
        pack(&p, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let mut names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, vec!["Build/notes.txt", "project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn packs_and_unpacks_a_project() {
        let base = tmp("pack");
        let p = base.join("NaBH4 SI");
        std::fs::create_dir_all(p.join("sections/01_general")).unwrap();
        std::fs::create_dir_all(p.join("build/chemweave-undo")).unwrap();
        std::fs::write(p.join("project.json"), br#"{"title":"NaBH4 SI"}"#).unwrap();
        std::fs::write(p.join("sections/01_general/text.md"), "Reactions were run under N\u{2082}.").unwrap();
        std::fs::write(p.join("sections/01_general/spectrum.pdf"), vec![7u8; 300_000]).unwrap();
        std::fs::write(p.join(".lock"), "someone").unwrap();
        std::fs::write(p.join("build/out.docx"), "built").unwrap();
        std::fs::write(p.join("~$draft.docx"), "owner").unwrap();
        std::fs::create_dir_all(p.join("snapshots")).unwrap();
        std::fs::write(p.join("snapshots/a.zip"), "zip").unwrap();
        let file = base.join("NaBH4 SI.chemsi");
        // (left by a save a crash cut short, two hours ago)
        let left_over = base.join(".NaBH4 SI.chemsi.saving-1-2-3");
        std::fs::write(&left_over, "half").unwrap();
        aged(&left_over, 2 * 60 * 60);
        pack(&p, &file, &["snapshots".to_string()]).unwrap();
        // nothing of the temporary file is left
        let left: Vec<_> = std::fs::read_dir(&base).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        assert!(left.iter().all(|n| !n.contains("saving")), "{left:?}");
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec!["project.json", "sections/01_general/spectrum.pdf", "sections/01_general/text.md"]);
        assert_eq!(zip.by_name("sections/01_general/spectrum.pdf").unwrap().compression(), CompressionMethod::Stored);
        assert_eq!(zip.by_name("project.json").unwrap().compression(), CompressionMethod::Deflated);
        let out = base.join("open");
        let (root, _, _left) = unpack(&file, &out, cfg!(windows)).unwrap();
        assert_eq!(root, out);
        assert_eq!(std::fs::read_to_string(root.join("sections/01_general/text.md")).unwrap(), "Reactions were run under N\u{2082}.");
        assert_eq!(std::fs::read(root.join("sections/01_general/spectrum.pdf")).unwrap().len(), 300_000);
        // saving again over the file replaces it
        std::fs::write(p.join("project.json"), br#"{"title":"Changed"}"#).unwrap();
        pack(&p, &file, &[]).unwrap();
        let out2 = base.join("open2");
        unpack(&file, &out2, cfg!(windows)).unwrap();
        assert_eq!(std::fs::read_to_string(out2.join("project.json")).unwrap(), r#"{"title":"Changed"}"#);
        assert!(out2.join("snapshots/a.zip").is_file());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_hidden_files_that_are_not_the_apps() {
        let base = tmp("hidden");
        let p = base.join("Example SI");
        std::fs::create_dir_all(p.join(".notes")).unwrap();
        std::fs::create_dir_all(p.join("run.saving")).unwrap();
        std::fs::write(p.join("project.json"), br#"{"title":"Example SI"}"#).unwrap();
        // (a hand-made project's hidden file and folder: kept)
        std::fs::write(p.join(".settings"), "kept").unwrap();
        std::fs::write(p.join(".notes/a.txt"), "kept").unwrap();
        // (a folder of the person's own whose name ends in .saving: kept)
        std::fs::write(p.join("run.saving/log.txt"), "kept").unwrap();
        // (the app's own: left out)
        std::fs::write(p.join(".lock"), "someone").unwrap();
        std::fs::write(p.join(".DS_Store"), "finder").unwrap();
        std::fs::write(p.join("project.json.12-3.saving"), "half").unwrap();
        std::fs::write(p.join(".~saving.structure.mol.12-3.saving"), "half").unwrap();
        let file = base.join("Example SI.chemsi");
        // (a project file with hidden files, as another program or a hand-made zip has them)
        pack_within(&p, &file, &[], MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN)).unwrap();
        let names_in = |file: &Path| -> Vec<String> {
            let mut zip = ZipArchive::new(std::fs::File::open(file).unwrap()).unwrap();
            (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect()
        };
        let all = vec![".notes/a.txt", ".settings", "project.json", "run.saving/log.txt"];
        assert_eq!(names_in(&file), all);
        // (opened as a working copy, a hidden file made there since, an editor's swap file, is not saved)
        let (w, _, _left) = unpack(&file, &base.join("w"), false).unwrap();
        std::fs::write(w.join(".swap"), "new").unwrap();
        pack_working(&w, &file, &[]).unwrap();
        assert_eq!(names_in(&file), all);
        // (a folder of the person's own, saved as a file: no hidden files at all, as before)
        pack(&p, &file, &[]).unwrap();
        assert_eq!(names_in(&file), vec!["project.json", "run.saving/log.txt"]);
        // (a new project's working copy, with an empty list: none)
        std::fs::write(w.join(KEPT_HIDDEN), "").unwrap();
        pack_working(&w, &file, &[]).unwrap();
        assert_eq!(names_in(&file), vec!["project.json", "run.saving/log.txt"]);
        // (one an earlier version made, with no list: every hidden file it has, as that version kept them)
        std::fs::remove_file(w.join(KEPT_HIDDEN)).unwrap();
        pack_working(&w, &file, &[]).unwrap();
        assert_eq!(names_in(&file), vec![".notes/a.txt", ".settings", ".swap", "project.json", "run.saving/log.txt"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn a_list_inside_the_project_file_is_not_trusted() {
        let base = tmp("planted");
        std::fs::create_dir_all(&base).unwrap();
        // (a project file that says every hidden file, and one named in it, are to be kept)
        let file = base.join("Example SI.chemsi");
        {
            use std::io::Write;
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for (name, text) in [("project.json", r#"{"title":"Example SI"}"#), (KEPT_HIDDEN, "*\n.env")] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                z.write_all(text.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let (w, _, _left) = unpack(&file, &base.join("w"), false).unwrap();
        assert_eq!(std::fs::read_to_string(w.join(KEPT_HIDDEN)).unwrap(), "");
        // (files made in the working copy since are not saved)
        std::fs::write(w.join(".env"), "secret").unwrap();
        std::fs::write(w.join(".swap"), "new").unwrap();
        pack_working(&w, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec!["project.json"]);
        // (nor are folders of the lists' names, which would make every save fail)
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            for name in ["project.json", ".~hidden-kept/a.txt", ".~hidden-kept.moved/a.txt"] {
                z.start_file(name, SimpleFileOptions::default()).unwrap();
                std::io::Write::write_all(&mut z, b"{}").unwrap();
            }
            z.finish().unwrap();
        }
        let (w, _, _left) = unpack(&file, &base.join("w2"), false).unwrap();
        assert!(w.join(KEPT_HIDDEN).is_file() && !w.join(KEPT_HIDDEN_MOVED).exists());
        pack_working(&w, &file, &[]).unwrap();
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn temp_save_names() {
        assert!(temp_save("project.json.12-3.saving"));
        assert!(temp_save(".~saving.project.json.12-3.saving"));
        assert!(temp_save(".~saving.x.1-2.saving"));
        assert!(!temp_save("x.1-2.saving"));
        assert!(!temp_save("run.saving"));
        assert!(!temp_save("notes.v2.saving"));
        assert!(!temp_save(".saving"));
    }

    /// A save over the limits `unpack` opens with is refused and leaves the old file as it was
    /// (coordinators #162); at the limits it saves and opens again.
    #[test]
    fn a_save_over_the_open_limits_is_refused() {
        let base = tmp("limits");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/a.md"), vec![b'a'; 40]).unwrap();
        std::fs::write(p.join("sections/b.md"), vec![b'b'; 40]).unwrap();
        let file = base.join("SI.chemsi");
        // 3 files, 82 bytes: at the limits it saves
        pack_within(&p, &file, &[], 3, 82, None).unwrap();
        let before = std::fs::read(&file).unwrap();
        std::fs::write(p.join("sections/c.md"), b"c").unwrap();
        let err = pack_within(&p, &file, &[], 3, 1 << 20, None).unwrap_err();
        assert!(err.contains("too many files"), "{err}");
        assert_eq!(std::fs::read(&file).unwrap(), before);
        std::fs::remove_file(p.join("sections/c.md")).unwrap();
        std::fs::write(p.join("sections/b.md"), vec![b'b'; 41]).unwrap();
        let err = pack_within(&p, &file, &[], 3, 82, None).unwrap_err();
        assert!(err.contains("too much"), "{err}");
        assert_eq!(std::fs::read(&file).unwrap(), before);
        let left: Vec<_> = std::fs::read_dir(&base).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        assert!(left.iter().all(|n| !n.contains("saving")), "{left:?}");
        // the real limits are the ones unpack opens with
        pack(&p, &file, &[]).unwrap();
        unpack(&file, &base.join("open"), cfg!(windows)).unwrap();
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn opens_a_zip_of_the_folder_and_refuses_others() {
        let base = tmp("wrap");
        let file = base.join("snap.zip");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            let o = SimpleFileOptions::default();
            z.start_file("My SI/project.json", o).unwrap();
            z.write_all(b"{}").unwrap();
            z.start_file("../escape.txt", o).unwrap();
            z.write_all(b"x").unwrap();
            z.finish().unwrap();
        }
        let (root, _, _left) = unpack(&file, &base.join("w"), cfg!(windows)).unwrap();
        assert_eq!(root, base.join("w").join("My SI"));
        assert!(!base.join("escape.txt").exists());
        let other = base.join("other.zip");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&other).unwrap());
            z.start_file("readme.txt", SimpleFileOptions::default()).unwrap();
            z.write_all(b"hi").unwrap();
            z.finish().unwrap();
        }
        assert!(unpack(&other, &base.join("w2"), cfg!(windows)).unwrap_err().contains("not an SI project file"));
        assert!(unpack(&base.join("missing.chemsi"), &base.join("w3"), cfg!(windows)).is_err());
        // a folder that isn't a project is not packed
        assert!(pack(&base.join("w2"), &base.join("x.chemsi"), &[]).is_err());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_a_hidden_file_moved_while_the_list_of_them_could_not_be_written() {
        let base = tmp("moved-kept");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections/s-1")).unwrap();
        std::fs::create_dir_all(p.join("sections/s-2")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/s-1/.data"), b"hidden, and the project file had it").unwrap();
        write_kept_hidden(&p, &["sections/s-1/.data".to_string()]).unwrap();
        // (moved inside the project, with the list not written again: here, as when a scanner holds it)
        std::fs::rename(p.join("sections/s-1/.data"), p.join("sections/s-2/.data")).unwrap();
        let saved = base.join("si.chemsi");
        pack_working(&p, &saved, &[]).unwrap();
        // (the list names it where it was, so the save would leave it out of the project file for good)
        assert!(!names_in(&saved).iter().any(|n| n == "sections/s-2/.data"), "{:?}", names_in(&saved));
        kept_hidden_moved(&p, &p.join("sections/s-1/.data"), &p.join("sections/s-2/.data"), false);
        let kept = base.join("kept.chemsi");
        pack_working(&p, &kept, &[]).unwrap();
        let names = names_in(&kept);
        assert!(names.iter().any(|n| n == "sections/s-2/.data"), "{names:?}");
        // (only the files the project file had, still: one made in the working copy since is not the person's)
        std::fs::write(p.join("sections/.swap"), b"an editor's own, made since").unwrap();
        let more = base.join("more.chemsi");
        pack_working(&p, &more, &[]).unwrap();
        assert!(!names_in(&more).iter().any(|n| n == "sections/.swap"), "{:?}", names_in(&more));
        // (nor the file the move was kept in, which goes as soon as a list holding the move is written)
        assert!(!names_in(&more).iter().any(|n| n.contains(KEPT_HIDDEN_MOVED)), "{:?}", names_in(&more));
        std::fs::rename(p.join("sections/s-2/.data"), p.join("sections/s-1/.data")).unwrap();
        move_kept_hidden(&p, &p.join("sections/s-2/.data"), &p.join("sections/s-1/.data")).unwrap();
        assert!(!p.join(KEPT_HIDDEN_MOVED).exists());
        let back = base.join("back.chemsi");
        pack_working(&p, &back, &[]).unwrap();
        assert!(names_in(&back).iter().any(|n| n == "sections/s-1/.data"), "{:?}", names_in(&back));
        // (a list that can't be read still stops the save, so a project file is never written without them)
        std::fs::remove_file(p.join(KEPT_HIDDEN)).unwrap();
        std::fs::create_dir(p.join(KEPT_HIDDEN)).unwrap();
        assert!(pack_working(&p, &base.join("unread.chemsi"), &[]).is_err());
        std::fs::remove_dir(p.join(KEPT_HIDDEN)).unwrap();
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn keeps_a_move_in_its_own_file_never_through_a_link_of_that_name() {
        let base = tmp("moved-link");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("sections/s-1")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("sections/.data"), b"hidden, and the project file had it").unwrap();
        write_kept_hidden(&p, &["sections/s-1/.data".to_string()]).unwrap();
        // (a file outside the project that its folder, from someone else, has a link to: it even reads as a list of moves)
        let outside = base.join("outside.txt");
        std::fs::write(&outside, "m\0sections/s-1/.data\0sections/elsewhere\0").unwrap();
        std::os::unix::fs::symlink(&outside, p.join(KEPT_HIDDEN_MOVED)).unwrap();
        assert!(kept_hidden_moves(&p).unwrap().is_empty());
        kept_hidden_moved(&p, &p.join("sections/s-1/.data"), &p.join("sections/.data"), false);
        assert_eq!(std::fs::read_to_string(&outside).unwrap(), "m\0sections/s-1/.data\0sections/elsewhere\0");
        // (and the move is kept all the same)
        assert!(!is_link(&p.join(KEPT_HIDDEN_MOVED)));
        assert_eq!(kept_hidden_moves(&p).unwrap(), vec![(false, "sections/s-1/.data".to_string(), "sections/.data".to_string())]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_a_hidden_file_copied_while_the_list_of_them_could_not_be_written() {
        let base = tmp("copied-kept");
        let p = base.join("SI");
        std::fs::create_dir_all(p.join("schemes/k-1")).unwrap();
        std::fs::create_dir_all(p.join("schemes/k-2")).unwrap();
        std::fs::write(p.join("project.json"), b"{}").unwrap();
        std::fs::write(p.join("schemes/k-1/.data"), b"hidden, and the project file had it").unwrap();
        std::fs::write(p.join("schemes/k-2/.data"), b"the copy of it").unwrap();
        write_kept_hidden(&p, &["schemes/k-1/.data".to_string()]).unwrap();
        // (duplicating a scheme copies it, and the list could not be written: kept beside it)
        kept_hidden_moved(&p, &p.join("schemes/k-1/.data"), &p.join("schemes/k-2/.data"), true);
        let saved = base.join("si.chemsi");
        pack_working(&p, &saved, &[]).unwrap();
        let names = names_in(&saved);
        // (both are kept: a copy leaves the file it came from where it is)
        assert!(names.iter().any(|n| n == "schemes/k-1/.data") && names.iter().any(|n| n == "schemes/k-2/.data"), "{names:?}");
        // (a tail from a write cut short is no change, and does not take the one before it with it)
        std::fs::write(p.join(KEPT_HIDDEN_MOVED), "c\0schemes/k-1/.data\0schemes/k-2/.data\0m\0schemes/k-1/.da").unwrap();
        let again = base.join("again.chemsi");
        pack_working(&p, &again, &[]).unwrap();
        let names = names_in(&again);
        assert!(names.iter().any(|n| n == "schemes/k-1/.data") && names.iter().any(|n| n == "schemes/k-2/.data"), "{names:?}");
        // (and changes that can't be read stop the save, rather than writing a file without them)
        std::fs::write(p.join(KEPT_HIDDEN_MOVED), [0xffu8, 0xfe, 0x00]).unwrap();
        assert!(pack_working(&p, &base.join("unread.chemsi"), &[]).is_err());
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn keeps_what_a_project_file_held_beside_the_project_s_own_folder() {
        let base = tmp("beside");
        // (a zip of the project's folder, with other files put into the file beside that folder)
        let file = base.join("si.chemsi");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            let o = SimpleFileOptions::default();
            for (name, text) in [("My SI/project.json", "{}"), ("My SI/notes.md", "notes"), ("readme.txt", "read me"), ("extra/data.csv", "a,b"), ("notes.md", "beside"), ("build/left.txt", "dropped at every save"), ("__MACOSX/My SI/._project.json", "finder"), (".DS_Store", "finder"), ("chemweave-flags.json", "beside"), ("SI Snapshot.docx", "word")] {
                z.start_file(name, o).unwrap();
                z.write_all(text.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let into = base.join("w").join("My SI");
        let (root, renamed, left) = unpack(&file, &into, cfg!(windows)).unwrap();
        assert_eq!(root, into.join("My SI"));
        // (each one moved into the project's own folder, a name already there told apart)
        assert_eq!(std::fs::read_to_string(root.join("readme.txt")).unwrap(), "read me");
        assert_eq!(std::fs::read_to_string(root.join("extra/data.csv")).unwrap(), "a,b");
        assert_eq!(std::fs::read_to_string(root.join("notes.md")).unwrap(), "notes");
        assert_eq!(std::fs::read_to_string(root.join("_notes.md")).unwrap(), "beside");
        assert!(!into.join("readme.txt").exists() && !into.join("extra").exists());
        // (and the person is told where they went)
        assert!(renamed.iter().any(|n| n == "readme.txt\u{0}My SI/readme.txt"), "{renamed:?}");
        assert!(renamed.iter().any(|n| n == "notes.md\u{0}My SI/_notes.md"), "{renamed:?}");
        // (a name the project keeps its own things under is told apart, though the project has none yet)
        assert_eq!(std::fs::read_to_string(root.join("_chemweave-flags.json")).unwrap(), "beside");
        // (and a Word snapshot of a project with no title, which the save would drop, is left there and said)
        assert_eq!(left, ["SI Snapshot.docx"]);
        // (a folder of the app's own name is told apart, since the save leaves that name out)
        assert_eq!(std::fs::read_to_string(root.join("_build/left.txt")).unwrap(), "dropped at every save");
        // (what a zip made in the Finder puts beside the folder is not the person's, and is left where it is)
        assert!(!root.join("__MACOSX").exists() && !root.join(".DS_Store").exists(), "{renamed:?}");
        assert!(!renamed.iter().any(|n| n.contains("MACOSX") || n.contains("DS_Store")), "{renamed:?}");
        // (so a save gives back everything the file held)
        let saved = base.join("again.chemsi");
        pack_working(&root, &saved, &[]).unwrap();
        let names = names_in(&saved);
        for want in ["project.json", "notes.md", "_notes.md", "readme.txt", "extra/data.csv", "_build/left.txt"] {
            assert!(names.iter().any(|n| n == want), "{want} in {names:?}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn finds_the_project_in_a_working_folder_as_deep_as_it_was_unpacked() {
        let base = tmp("recover");
        // a zip of the project's folder ("My SI/project.json") unpacks one folder further in
        let file = base.join("snap.zip");
        {
            let mut z = ZipWriter::new(std::fs::File::create(&file).unwrap());
            z.start_file("My SI/project.json", SimpleFileOptions::default()).unwrap();
            z.write_all(b"{}").unwrap();
            z.finish().unwrap();
        }
        let wrapped = base.join("1-2-3");
        let (root, _, _left) = unpack(&file, &wrapped.join("snap"), cfg!(windows)).unwrap();
        assert_eq!(project_of_working(&wrapped), Some(root));
        // a project file of the folder's contents, and a new project's folder
        let flat = base.join("4-5-6");
        std::fs::create_dir_all(flat.join("NaBH4 SI")).unwrap();
        std::fs::write(flat.join("NaBH4 SI/project.json"), "{}").unwrap();
        std::fs::write(flat.join("source.json"), "{}").unwrap();
        assert_eq!(project_of_working(&flat), Some(flat.join("NaBH4 SI")));
        // an unpack cut short: no project
        let cut = base.join("7-8-9");
        std::fs::create_dir_all(cut.join("snap/My SI")).unwrap();
        assert_eq!(project_of_working(&cut), None);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn never_packs_the_ai_keys() {
        let base = tmp("keys");
        let p = base.join("NaBH4 SI");
        // (a portable copy kept inside the project's folder: its data folder holds the keys)
        std::fs::create_dir_all(p.join("Chemweave Data")).unwrap();
        std::fs::write(p.join("project.json"), "{}").unwrap();
        std::fs::write(p.join("Chemweave Data/ai-keys.json"), r#"{"k":{"key":"secret","base":""}}"#).unwrap();
        std::fs::write(p.join("Chemweave Data/AI-Keys.json.damaged-1"), "secret").unwrap();
        std::fs::write(p.join("Chemweave Data/settings.json"), "{}").unwrap();
        let file = base.join("NaBH4 SI.chemsi");
        pack(&p, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        // (nor the rest of the data folder: the app's settings, never the project's; coordinators #808)
        assert_eq!(names, vec!["project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn never_packs_a_portable_copys_own_data_folder() {
        // (its library keeps a Zotero link, key and all: coordinators #808, from #686)
        let base = tmp("appdata");
        let p = base.join("Example SI");
        std::fs::create_dir_all(p.join("Chemweave Data/Kept/library")).unwrap();
        std::fs::create_dir_all(p.join("notes/Chemweave Data")).unwrap();
        std::fs::write(p.join("project.json"), "{}").unwrap();
        std::fs::write(p.join("Chemweave Data/Kept/library/zotero.json"), r#"{"key":"secret"}"#).unwrap();
        std::fs::write(p.join("notes/Chemweave Data/mine.txt"), "x").unwrap();
        let data = p.join("Chemweave Data").canonicalize().unwrap();
        let names: Vec<String> = files_of_but(&p, &[], None, Some(&data)).unwrap().into_iter().map(|(rel, _)| rel).collect();
        // (a folder of the person's own with the same name, elsewhere, is part of the project)
        assert_eq!(names, vec!["notes/Chemweave Data/mine.txt", "project.json"]);
        // another portable copy's data folder (any copy's, by its shape), with the old name too
        std::fs::create_dir_all(p.join("tools/Chem Illustrator Data/Kept/library")).unwrap();
        std::fs::write(p.join("tools/Chem Illustrator Data/Kept/library/zotero.json"), r#"{"key":"secret"}"#).unwrap();
        let names: Vec<String> = files_of_but(&p, &[], None, None).unwrap().into_iter().map(|(rel, _)| rel).collect();
        assert_eq!(names, vec!["notes/Chemweave Data/mine.txt", "project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn knows_its_own_working_folders() {
        let made = working_id();
        assert!(made_by_me(&made));
        assert!(!made_by_me("1795557452-12-1"));
        assert!(!made_by_me("x"));
        // (a copy left by an earlier run whose process id this run was given: not this run's own)
        assert!(!made_by_me(&format!("1795557452-12-{}", std::process::id())));
        assert!(!made_by_me(&fresh_id()));
        // the page crashed and was loaded again: its projects are left over, as after a crash of the app
        page_gone();
        assert!(!made_by_me(&made));
    }

    #[test]
    fn only_working_folders_are_discarded() {
        let root = PathBuf::from("/data/si-working");
        assert!(is_working(&root, &root.join("123-4-5")));
        assert!(!is_working(&root, &root));
        assert!(!is_working(&root, &root.join("123/x")));
        assert!(!is_working(&root, &root.join("..")));
        assert!(!is_working(&root, Path::new("/home/me/Documents")));
    }

    #[test]
    fn safe_names_avoid_windows_device_names() {
        for (name, want) in [("CON", "_CON"), ("aux", "_aux"), ("nul.data", "_nul.data"), ("COM1", "_COM1"), ("lpt9 ", "_lpt9"), ("Console", "Console"), ("COM10", "COM10"), ("Example Lab", "Example Lab")] {
            assert_eq!(safe_name(name), want, "{name}");
        }
        assert_eq!(safe_name(" . "), "SI Project");
        assert_eq!(safe_name("a. ."), "a");
        // (cut at 120 characters, then no space or dot left at its end)
        let long = format!("{}. x", "a".repeat(118));
        let s = safe_name(&long);
        assert_eq!(s, "a".repeat(118));
        assert!(!s.ends_with('.') && !s.ends_with(' '));
    }

    #[test]
    fn a_pack_replaces_only_the_file_it_was_made_for() {
        let base = tmp("pack-over");
        let seed = base.join("seed");
        std::fs::create_dir_all(&seed).unwrap();
        std::fs::write(seed.join("project.json"), "{}").unwrap();
        let file = base.join("p.chemsi");
        let stamp = || crate::si_share::si_share_stamp(file.to_string_lossy().into_owned()).unwrap();
        // (`theirs`: what another program saves there once the project's files are listed)
        let packed = |over: Option<String>, theirs: Option<&'static str>| {
            let at = file.clone();
            ON_LISTED.with(|f| *f.borrow_mut() = theirs.map(|t| Box::new(move || std::fs::write(&at, t).unwrap()) as Box<dyn FnMut()>));
            PACK_OVER.with(|o| *o.borrow_mut() = Some(over));
            let got = pack_within(&seed, &file, &[], MAX_ENTRIES, MAX_UNPACKED, None);
            PACK_OVER.with(|o| *o.borrow_mut() = None);
            ON_LISTED.with(|f| *f.borrow_mut() = None);
            got
        };
        // (none was there, and one came)
        assert!(packed(None, Some("came")).unwrap_err().starts_with(PACK_TAKEN));
        assert_eq!(std::fs::read(&file).unwrap(), b"came");
        // (one was there, and another version came)
        assert!(packed(stamp(), Some("another version")).unwrap_err().starts_with(PACK_TAKEN));
        assert_eq!(std::fs::read(&file).unwrap(), b"another version");
        let left: Vec<_> = std::fs::read_dir(&base).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).filter(|n| n.contains(".saving")).collect();
        assert!(left.is_empty(), "{left:?}");
        // (the one it was made for, and an empty place)
        packed(stamp(), None).unwrap();
        assert_ne!(std::fs::read(&file).unwrap(), b"another version");
        std::fs::remove_file(&file).unwrap();
        packed(None, None).unwrap();
        assert!(file.is_file());
    }

    #[test]
    fn a_stopped_pack_leaves_the_file_as_it_was() {
        let base = tmp("pack-stopped");
        let seed = base.join("seed");
        std::fs::create_dir_all(&seed).unwrap();
        std::fs::write(seed.join("project.json"), "{}").unwrap();
        let file = base.join("p.chemsi");
        std::fs::write(&file, b"before").unwrap();
        // (a stop sent before its pack has started is kept for it)
        si_pack_cancel("stop-me".into());
        PACK_TOKEN.with(|t| *t.borrow_mut() = Some("stop-me".into()));
        let got = pack_within(&seed, &file, &[], MAX_ENTRIES, MAX_UNPACKED, None);
        PACK_TOKEN.with(|t| *t.borrow_mut() = None);
        packs().cancelled.remove("stop-me");
        assert!(got.unwrap_err().starts_with(PACK_STOPPED));
        assert_eq!(std::fs::read(&file).unwrap(), b"before");
        // (nothing half written is left beside it)
        let left: Vec<_> = std::fs::read_dir(&base).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).filter(|n| n.contains(".saving")).collect();
        assert!(left.is_empty(), "{left:?}");
        // (a pack under no stopped token goes on as before)
        pack_within(&seed, &file, &[], MAX_ENTRIES, MAX_UNPACKED, None).unwrap();
        assert_ne!(std::fs::read(&file).unwrap(), b"before");
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn si_pack_checks_all_working_roots() {
        let base = tmp("working-roots");
        let stick = base.join("stick");
        let local = base.join("local");
        let roots = working_roots_in(Some(&stick), Some(&local));
        assert_eq!(roots, vec![stick.join("si-working"), local.join("si-working")]);
        assert_eq!(working_roots_in(Some(&local), Some(&local)), vec![local.join("si-working")]);
        for r in &roots {
            std::fs::create_dir_all(r).unwrap();
        }
        let seed = base.join("seed");
        std::fs::create_dir_all(seed.join(".notes")).unwrap();
        std::fs::write(seed.join("project.json"), "{}").unwrap();
        std::fs::write(seed.join(".notes/a.txt"), "kept").unwrap();
        std::fs::write(seed.join("x.1-2.saving"), "user").unwrap();
        let src = base.join("src.chemsi");
        pack_within(&seed, &src, &[], MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN)).unwrap();
        let names_in = |file: &Path| -> Vec<String> {
            let mut zip = ZipArchive::new(std::fs::File::open(file).unwrap()).unwrap();
            (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect()
        };
        // working copies in either the portable root or the local root keep their listed hidden files
        let (w_stick, _, _left) = unpack(&src, &roots[0].join("w1"), false).unwrap();
        let (w_local, _, _left) = unpack(&src, &roots[1].join("w2"), false).unwrap();
        let (outside, _, _left) = unpack(&src, &base.join("outside"), false).unwrap();
        let out_stick = base.join("out-stick.chemsi");
        let out_local = base.join("out-local.chemsi");
        let out_other = base.join("out-other.chemsi");
        pack_for_roots(&w_stick, &out_stick, &[], &roots).unwrap();
        pack_for_roots(&w_local, &out_local, &[], &roots).unwrap();
        pack_for_roots(&outside, &out_other, &[], &roots).unwrap();
        assert_eq!(names_in(&out_stick), vec![".notes/a.txt", "project.json", "x.1-2.saving"]);
        assert_eq!(names_in(&out_local), vec![".notes/a.txt", "project.json", "x.1-2.saving"]);
        assert_eq!(names_in(&out_other), vec!["project.json", "x.1-2.saving"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn moving_a_folder_keeps_its_listed_hidden_files() {
        let base = tmp("move-hidden");
        let p = base.join("Example SI");
        std::fs::create_dir_all(p.join("sections/s1")).unwrap();
        std::fs::write(p.join("project.json"), "{}").unwrap();
        std::fs::write(p.join("sections/s1/.meta"), "kept").unwrap();
        let file = base.join("Example SI.chemsi");
        pack_within(&p, &file, &[], MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN)).unwrap();
        let (w, _, _left) = unpack(&file, &base.join("w"), false).unwrap();
        let from = w.join("sections/s1");
        let to = w.join("trash/t1/s1");
        std::fs::create_dir_all(to.parent().unwrap()).unwrap();
        std::fs::rename(&from, &to).unwrap();
        move_kept_hidden(&w, &from, &to).unwrap();
        pack_working(&w, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec!["project.json", "trash/t1/s1/.meta"]);
        // permanently removing the Trash entry drops it from the kept list too
        std::fs::remove_dir_all(w.join("trash/t1")).unwrap();
        remove_kept_hidden(&w, &w.join("trash/t1"));
        std::fs::create_dir_all(w.join("trash/t1/s1")).unwrap();
        std::fs::write(w.join("trash/t1/s1/.meta"), "new").unwrap();
        pack_working(&w, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec!["project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn duplicating_a_hidden_file_keeps_its_copy_in_kept_hidden() {
        let base = tmp("copy-hidden");
        let p = base.join("Example SI");
        std::fs::create_dir_all(p.join("sections/s1/compounds/k1/editor")).unwrap();
        std::fs::write(p.join("project.json"), "{}").unwrap();
        std::fs::write(p.join("sections/s1/compounds/k1/editor/.note"), "kept").unwrap();
        let file = base.join("Example SI.chemsi");
        pack_within(&p, &file, &[], MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN)).unwrap();
        let (w, _, _left) = unpack(&file, &base.join("w"), false).unwrap();
        // an unkept hidden file added after opening stays unkept even when copied
        std::fs::write(w.join("sections/s1/compounds/k1/editor/.swap"), "new").unwrap();
        let to_dir = w.join("sections/s1/compounds/k2/editor");
        std::fs::create_dir_all(&to_dir).unwrap();
        for name in [".note", ".swap"] {
            let from = w.join("sections/s1/compounds/k1/editor").join(name);
            let to = to_dir.join(name);
            std::fs::copy(&from, &to).unwrap();
            copy_kept_hidden(&w, &from, &to).unwrap();
        }
        pack_working(&w, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec!["project.json", "sections/s1/compounds/k1/editor/.note", "sections/s1/compounds/k2/editor/.note"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn keeps_a_hidden_file_with_a_line_break_in_its_name() {
        let base = tmp("nl-hidden");
        let p = base.join("Example SI");
        std::fs::create_dir_all(p.join(".notes")).unwrap();
        std::fs::write(p.join("project.json"), "{}").unwrap();
        std::fs::write(p.join(".notes/a\nb.txt"), "kept").unwrap();
        let file = base.join("Example SI.chemsi");
        pack_within(&p, &file, &[], MAX_ENTRIES, MAX_UNPACKED, Some(&ALL_HIDDEN)).unwrap();
        let (w, _, _left) = unpack(&file, &base.join("w"), false).unwrap();
        pack_working(&w, &file, &[]).unwrap();
        let mut zip = ZipArchive::new(std::fs::File::open(&file).unwrap()).unwrap();
        let names: Vec<String> = (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect();
        assert_eq!(names, vec![".notes/a\nb.txt", "project.json"]);
        std::fs::remove_dir_all(&base).unwrap();
    }
}
