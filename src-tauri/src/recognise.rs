// The structure reader's model pack (File > Import > From PDF, From Picture): downloaded once,
// the first time it is used, from the release .github/workflows/recognition-model.yml publishes,
// into the app's data folder. Each file is checked against the pack's list (its size and
// SHA-256) before it is kept, so a broken or changed download is never used.

use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::SystemTime;
use std::time::Duration;
use tauri::Emitter;
use tokio::sync::Notify;

const RELEASES: &str = "https://github.com/nathanohare/Chemweave/releases/download";

#[derive(serde::Deserialize)]
struct PackFile {
    name: String,
    bytes: u64,
    sha256: String,
}

#[derive(serde::Deserialize)]
struct Manifest {
    files: Vec<PackFile>,
}

fn safe_name(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') && !s.starts_with('.')
}

pub(crate) fn pack_folder(app: &tauri::AppHandle, pack: &str) -> Result<PathBuf, String> {
    use tauri::Manager;
    if !safe_name(pack) {
        return Err("Not a model pack.".into());
    }
    let root = match crate::portable::settings_folder() {
        Some(dir) => dir.join("recognition"),
        None => app.path().app_local_data_dir().map_err(|e| format!("No data folder: {e}"))?.join("recognition"),
    };
    Ok(root.join(pack))
}

fn read_manifest(dir: &std::path::Path) -> Option<Manifest> {
    serde_json::from_str(&std::fs::read_to_string(dir.join("manifest.json")).ok()?).ok()
}

/// Files already checked against their SHA-256: the size and time they had then, so a file is
/// read through once, not at every start of the reader (the encoder is about 140 MB).
static CHECKED: LazyLock<Mutex<HashMap<PathBuf, (u64, Option<SystemTime>, String)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn sha256_of(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Whether the file is the one the pack's list names: its size and its SHA-256 (a file of the
/// right size that was cut, damaged or swapped is not it).
fn intact(path: &Path, f: &PackFile) -> bool {
    let Ok(md) = std::fs::metadata(path) else { return false };
    if md.len() != f.bytes {
        return false;
    }
    let want = f.sha256.to_ascii_lowercase();
    let stamp = (md.len(), md.modified().ok());
    if let Ok(done) = CHECKED.lock() {
        if done.get(path).is_some_and(|(len, at, sum)| (*len, *at) == stamp && *sum == want) {
            return true;
        }
    }
    match sha256_of(path) {
        Ok(sum) if sum == want => {
            if let Ok(mut done) = CHECKED.lock() {
                done.insert(path.to_path_buf(), (stamp.0, stamp.1, sum));
            }
            true
        }
        _ => false,
    }
}

/// Whether every file the folder's list names is here and intact.
fn pack_whole(dir: &Path) -> bool {
    read_manifest(dir).is_some_and(|m| m.files.iter().all(|f| safe_name(&f.name) && intact(&dir.join(&f.name), f)))
}

/// Whether the pack is here and whole (every file the size and SHA-256 in its list). Reading a
/// big file through takes a moment the first time, so it runs off the main thread.
#[tauri::command(async)]
pub fn pack_ready(app: tauri::AppHandle, pack: String) -> Result<bool, String> {
    Ok(pack_whole(&pack_folder(&app, &pack)?))
}

/// How long a download waits for more of a file before it gives up (Wi-Fi gone, the laptop slept, a proxy holding on).
const READ_TIMEOUT: Duration = Duration::from_secs(60);

/// Told when the person presses Cancel in the download window.
static CANCEL: LazyLock<Notify> = LazyLock::new(Notify::new);

fn client(read: Duration) -> Result<reqwest::Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(concat!("Chemweave/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(read)
        .build()
        .map_err(|e| format!("Could not get ready to download: {e}"))
}

#[derive(serde::Serialize, Clone)]
struct Progress {
    done: u64,
    total: u64,
}

/// Download the pack (what isn't here already), telling the page how far it has got ("pack-progress").
/// Stops at once on pack_cancel: the request is dropped, and a file half downloaded is fetched again next time.
#[tauri::command]
pub async fn pack_download(app: tauri::AppHandle, pack: String) -> Result<(), String> {
    let cancelled = CANCEL.notified();
    tokio::select! {
        r = download(&app, &pack) => r,
        _ = cancelled => Err("Cancelled.".into()),
    }
}

/// The download window's Cancel (or Esc).
#[tauri::command]
pub fn pack_cancel() {
    CANCEL.notify_waiters();
}

async fn download(app: &tauri::AppHandle, pack: &str) -> Result<(), String> {
    let dir = pack_folder(app, pack)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    let http = client(READ_TIMEOUT)?;
    let base = format!("{RELEASES}/{pack}");
    let text = http
        .get(format!("{base}/manifest.json"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Could not download the structure reader: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Could not download the structure reader: {e}"))?;
    let m: Manifest = serde_json::from_str(&text).map_err(|_| "The structure reader's file list could not be read.".to_string())?;
    if !m.files.iter().all(|f| safe_name(&f.name)) {
        return Err("The structure reader's file list could not be read.".into());
    }
    let total: u64 = m.files.iter().map(|f| f.bytes).sum();
    let mut done = 0u64;
    for f in &m.files {
        let path = dir.join(&f.name);
        if intact(&path, f) {
            done += f.bytes;
            continue;
        }
        let part = dir.join(format!("{}.part", f.name));
        let mut out = std::fs::File::create(&part).map_err(|e| format!("Could not save {}: {e}", f.name))?;
        let mut res = http
            .get(format!("{base}/{}", f.name))
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map_err(|e| format!("Could not download {}: {e}", f.name))?;
        let mut hash = Sha256::new();
        let mut got = 0u64;
        let mut told = 0u64;
        while let Some(chunk) = res.chunk().await.map_err(|e| stopped(&f.name, &e))? {
            got += chunk.len() as u64;
            if got > f.bytes {
                break;
            }
            hash.update(&chunk);
            out.write_all(&chunk).map_err(|e| format!("Could not save {}: {e}", f.name))?;
            if got - told > 2 * 1024 * 1024 {
                told = got;
                let _ = app.emit("pack-progress", Progress { done: done + got, total });
            }
        }
        drop(out);
        let sum: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if got != f.bytes || sum != f.sha256.to_ascii_lowercase() {
            let _ = std::fs::remove_file(&part);
            return Err(format!("The download of {} was not complete or not what was expected. Try again.", f.name));
        }
        // (off the async threads: the rename waits and tries again when another program holds the file)
        let (from, to) = (part.clone(), path.clone());
        tauri::async_runtime::spawn_blocking(move || crate::folders::rename_retrying(&from, &to))
            .await
            .map_err(|e| format!("Could not save {}: {e}", f.name))?
            .map_err(|e| format!("Could not save {}: {e}", f.name))?;
        done += f.bytes;
        let _ = app.emit("pack-progress", Progress { done, total });
    }
    std::fs::write(dir.join("manifest.json"), text).map_err(|e| format!("Could not save the file list: {e}"))?;
    Ok(())
}

fn stopped(name: &str, e: &reqwest::Error) -> String {
    if e.is_timeout() {
        format!("The download of {name} stalled: nothing came for {} s. Check the connection and try again.", READ_TIMEOUT.as_secs())
    } else {
        format!("The download of {name} stopped: {e}")
    }
}

/// One file of the pack, for the reader to load (off the main thread: the encoder is about 140 MB).
#[tauri::command(async)]
pub fn pack_read(app: tauri::AppHandle, pack: String, name: String) -> Result<tauri::ipc::Response, String> {
    if !safe_name(&name) {
        return Err("Not a file of the pack.".into());
    }
    let path = pack_folder(&app, &pack)?.join(&name);
    let bytes = std::fs::read(&path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ci-pack-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    // SHA-256("abc") from FIPS 180-4's examples (NIST, "SHA-256 example").
    const ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    #[test]
    fn a_file_of_the_right_size_but_other_content_is_not_the_pack() {
        let dir = temp("same-size");
        std::fs::write(dir.join("a.bin"), "abc").unwrap();
        let manifest = format!(r#"{{"files":[{{"name":"a.bin","bytes":3,"sha256":"{}"}}]}}"#, ABC.to_uppercase());
        std::fs::write(dir.join("manifest.json"), manifest).unwrap();
        assert!(pack_whole(&dir));
        // damaged in place, still three bytes (and a later time, as a real change has)
        std::fs::write(dir.join("a.bin"), "abd").unwrap();
        let later = SystemTime::now() + Duration::from_secs(5);
        std::fs::File::options().write(true).open(dir.join("a.bin")).unwrap().set_modified(later).unwrap();
        assert!(!pack_whole(&dir), "the old check compared the length only");
        // the right content again
        std::fs::write(dir.join("a.bin"), "abc").unwrap();
        assert!(pack_whole(&dir));
        // a file that is missing, or of another size
        std::fs::write(dir.join("a.bin"), "ab").unwrap();
        assert!(!pack_whole(&dir));
        std::fs::remove_file(dir.join("a.bin")).unwrap();
        assert!(!pack_whole(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn no_file_list_is_not_a_pack() {
        let dir = temp("no-list");
        assert!(!pack_whole(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_stalled_download_gives_up() {
        // a server that sends 1 KB of a "140 MB" file, then nothing (the connection stays open)
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = s.read(&mut buf);
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 140000000\r\n\r\n");
            let _ = s.write_all(&[0u8; 1024]);
            std::thread::sleep(Duration::from_secs(30));
        });
        let started = std::time::Instant::now();
        let got = tauri::async_runtime::block_on(async {
            let http = client(Duration::from_secs(1)).unwrap();
            let mut res = http.get(format!("http://127.0.0.1:{port}/encoder.onnx")).send().await.map_err(|e| e.to_string())?;
            while let Some(_c) = res.chunk().await.map_err(|e| stopped("encoder.onnx", &e))? {}
            Ok::<(), String>(())
        });
        let e = got.expect_err("the download should stop");
        assert!(e.contains("stalled"), "{e}");
        assert!(started.elapsed() < Duration::from_secs(10));
    }
}
