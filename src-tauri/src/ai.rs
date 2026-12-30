// Edit ▸ Settings ▸ AI and Online: the API key for the person's own AI model, and the requests that
// carry it. The key stays out of settings.json (so Export Settings never carries it) in a file of
// its own beside it, readable only by this user where the system allows. The page never gets the
// key back: it asks this side to send a request, and the key is added here, only ever to the
// address the key was saved for.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

/// The largest answer read (a model's answer is text; this is far more than one).
const MAX_BYTES: usize = 20 * 1024 * 1024;

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
struct Saved {
    key: String,
    /// The address the key may go to (for a service of the person's choosing).
    base: String,
}

fn keys_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = crate::portable::settings_folder() {
        return Ok(dir.join("ai-keys.json"));
    }
    let dir = app.path().app_config_dir().map_err(|e| format!("No settings folder: {e}"))?;
    Ok(dir.join("ai-keys.json"))
}

/// Whether a path's name is the keys file's (or a damaged one moved aside), in any case, on any
/// system: such a file is never read, written, moved or packed into a project file for the page.
pub fn is_key_file_name(path: &str) -> bool {
    let name = std::path::Path::new(path.trim_end_matches(['/', '\\', '.', ' '])).file_name();
    let name = name.and_then(|n| n.to_str()).unwrap_or("");
    // (the last part of a Windows path, which Path on another system doesn't split)
    let name = name.rsplit(['\\', '/']).next().unwrap_or(name);
    let name = name.to_ascii_lowercase();
    // (a file of the person's own with a longer name, "ai-keys.jsonl", is theirs: it is saved with their project)
    name.strip_prefix("ai-keys.json").is_some_and(|rest| !rest.starts_with(|c: char| c.is_ascii_alphanumeric()))
}

/// The page's own file commands (Open, Save) never read or write the keys file, so a page that
/// was tricked into running someone else's script still can't take the keys from it.
pub fn guard_key_file(app: &tauri::AppHandle, path: &str) -> Result<(), String> {
    let refuse = || Err("That file holds the AI keys and is kept by the app itself.".to_string());
    if is_key_file_name(path) {
        return refuse();
    }
    // the same file by another name (a link, a short Windows name)
    if let (Ok(keys), Ok(asked)) = (keys_file(app).and_then(|k| std::fs::canonicalize(k).map_err(|e| e.to_string())), std::fs::canonicalize(path)) {
        if keys == asked {
            return refuse();
        }
    }
    // (a link to a damaged keys file moved aside, or to one being written)
    if std::fs::canonicalize(path).is_ok_and(|p| is_key_file_name(&p.to_string_lossy())) {
        return refuse();
    }
    Ok(())
}

fn read_keys(app: &tauri::AppHandle) -> HashMap<String, Saved> {
    keys_file(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

/// The keys in a file, for saving a change to them: none when there is no file yet. A file that is
/// there but can't be read at all (another program holds it, no permission) is an error, and one
/// that can't be read as keys is moved aside (ai-keys.json.damaged-<seconds>, which the page can't
/// open either) and is an error too, saying so: neither is written over, so the keys in it are never lost.
fn keys_to_change(path: &std::path::Path) -> Result<HashMap<String, Saved>, String> {
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(e) => return Err(format!("Could not read the saved keys, so nothing was changed ({e}). Try again in a moment.")),
    };
    match std::str::from_utf8(&bytes).ok().and_then(|t| serde_json::from_str(t).ok()) {
        Some(keys) => Ok(keys),
        None => {
            let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            // (under the app's own name for it wherever the file is, which the page can't open: is_key_file_name)
            let aside = path.with_file_name(format!("ai-keys.json.damaged-{secs}"));
            match crate::folders::rename_retrying(path, &aside) {
                Ok(()) => Err(format!("The saved keys file could not be read, so it was kept as {} and the keys are gone from the app. Enter them again.", aside.display())),
                Err(e) => Err(format!("The saved keys file could not be read and could not be moved aside ({e}), so nothing was changed.")),
            }
        }
    }
}

/// Write the keys file through a temporary file next to it that only this user can read from the
/// start (so the keys are never readable by others, even for a moment, and a full disk or a crash
/// never leaves a half-written file where the keys were). `path`: the file itself (real_keys_file).
/// The temporary file has the app's own name for it, which the page can't open (is_key_file_name).
fn write_private(path: &std::path::Path, text: &str) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_file_name("ai-keys.json.saving");
    let _ = std::fs::remove_file(&tmp);
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open.mode(0o600);
    }
    let done = open
        .open(&tmp)
        .and_then(|mut f| f.write_all(text.as_bytes()).and_then(|_| f.sync_all()))
        .and_then(|_| crate::folders::rename_retrying(&tmp, path));
    if done.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    done
}

/// Whether a saved key would be sent for this address: a service with a fixed address always uses
/// its key, "Other" only for the address it was saved for (ai_request). An older page that gives
/// no address is answered as before.
fn key_usable(provider: &str, saved: &Saved, base: Option<&str>) -> bool {
    if saved.key.is_empty() {
        return false;
    }
    match (provider, base) {
        ("compatible", Some(b)) => saved.base == b.trim_end_matches('/'),
        _ => true,
    }
}

/// The fixed address of each named service; None for one the person typed in.
fn fixed_base(provider: &str) -> Option<&'static str> {
    match provider {
        "anthropic" => Some("https://api.anthropic.com"),
        "openai" => Some("https://api.openai.com/v1"),
        "gemini" => Some("https://generativelanguage.googleapis.com/v1beta"),
        _ => None,
    }
}

fn known(provider: &str) -> bool {
    fixed_base(provider).is_some() || provider == "compatible"
}

/// Whether Local only is on in the saved settings (settings.json's `ai.localOnly`). Read here
/// too, so it holds even if the page leaves it out of a request.
fn local_only_in(settings: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(settings)
        .ok()
        .and_then(|v| v.get("ai")?.get("localOnly")?.as_bool())
        .unwrap_or(false)
}

fn local_only_saved(app: &tauri::AppHandle) -> bool {
    crate::settings_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).is_some_and(|s| local_only_in(&s))
}

/// Whether an address is this computer's own (localhost, 127.x.x.x or [::1]): Local only sends nowhere else.
fn local_address(base: &str) -> bool {
    let rest = base.splitn(2, "://").nth(1).unwrap_or("");
    let host_port = rest.split(['/', '?', '#']).next().unwrap_or("");
    // (no user name in the address: "user@host" could hide where it really goes)
    if host_port.contains('@') {
        return false;
    }
    let host = if let Some(h) = host_port.strip_prefix('[') { h.split(']').next().unwrap_or("") } else { host_port.split(':').next().unwrap_or("") };
    let host = host.to_ascii_lowercase();
    if host == "localhost" || host == "::1" {
        return true;
    }
    let parts: Vec<&str> = host.split('.').collect();
    parts.len() == 4 && parts[0] == "127" && parts.iter().all(|p| !p.is_empty() && p.len() <= 3 && p.chars().all(|c| c.is_ascii_digit()))
}

/// The client for one request. A model on this computer is reached directly: a system proxy
/// (HTTP_PROXY and the like) must never be handed what was meant to stay on this computer.
/// (`proxy` is a stand-in for a system proxy in tests; the app passes none and takes the system's.)
fn client_builder(base: &str, proxy: Option<reqwest::Proxy>) -> reqwest::ClientBuilder {
    let mut builder = reqwest::Client::builder()
        .user_agent(concat!("Chemweave/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(180))
        // a redirect could carry the key's header to another address
        .redirect(reqwest::redirect::Policy::none());
    if let Some(p) = proxy {
        builder = builder.proxy(p);
    }
    // (no_proxy drops every proxy set above it, the system's too)
    if local_address(base) {
        builder = builder.no_proxy();
    }
    builder
}

/// A key being saved needs a web address; one being cleared (empty) does not, so a key can be removed whatever the address box holds.
fn address_fits_key(key: &str, base: &str) -> bool {
    key.trim().is_empty() || web_address(base)
}

fn web_address(base: &str) -> bool {
    let b = base.to_ascii_lowercase();
    b.starts_with("https://") || b.starts_with("http://")
}

/// The file the keys are in, for changing it: when the keys file is a symbolic link (kept with the
/// person's other settings files, say), the one it leads to, so the link stays. An error when that one
/// isn't there and its folder is gone or empty, as a share's is while it is away: the keys in it aren't
/// known, and a file written there would not be the one meant.
fn real_keys_file(path: &std::path::Path) -> Result<PathBuf, String> {
    let real = crate::folders::read_links(path).map_err(|e| format!("The saved keys file is a link that can't be followed, so nothing was changed ({e})."))?;
    if real != path && !real.exists() && !real.parent().is_some_and(|d| std::fs::read_dir(d).is_ok_and(|mut d| d.next().is_some())) {
        return Err(format!("The saved keys file is a link to {}, which can't be reached now, so nothing was changed.", real.display()));
    }
    Ok(real)
}

/// One change to the keys file at a time: each reads it, changes it and writes it whole, so of two at
/// once the later would write back the file without the other's key.
static CHANGING_KEYS: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[tauri::command(async)]
pub fn ai_key_set(app: tauri::AppHandle, provider: String, key: String, base: String) -> Result<(), String> {
    if !known(&provider) {
        return Err("Unknown AI service.".into());
    }
    let base = fixed_base(&provider).map(str::to_string).unwrap_or(base);
    if !address_fits_key(&key, &base) {
        return Err("The address must start with http:// or https://.".into());
    }
    let _one = CHANGING_KEYS.lock().unwrap_or_else(|e| e.into_inner());
    let path = real_keys_file(&keys_file(&app)?)?;
    let mut keys = keys_to_change(&path)?;
    if key.trim().is_empty() {
        keys.remove(&provider);
    } else {
        keys.insert(provider, Saved { key: key.trim().to_string(), base: base.trim_end_matches('/').to_string() });
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("Could not make {}: {e}", dir.display()))?;
    }
    let text = serde_json::to_string_pretty(&keys).map_err(|e| e.to_string())?;
    write_private(&path, &text).map_err(|e| format!("Could not save the key: {e}"))
}

/// Whether a key is saved that would be sent: `base` is the address now chosen (for "Other", a key
/// saved for another address is not sent, so it isn't reported as saved).
#[tauri::command(async)]
pub fn ai_key_has(app: tauri::AppHandle, provider: String, base: Option<String>) -> bool {
    read_keys(&app).get(&provider).is_some_and(|s| key_usable(&provider, s, base.as_deref()))
}

#[derive(serde::Serialize)]
pub struct AiReply {
    status: u16,
    body: String,
}

/// Send one request to the linked service, with its key added here.
#[tauri::command]
pub async fn ai_request(
    app: tauri::AppHandle,
    provider: String,
    base: String,
    method: String,
    path: String,
    body: Option<String>,
    local_only: Option<bool>,
) -> Result<AiReply, String> {
    if !known(&provider) {
        return Err("Unknown AI service.".into());
    }
    let base = fixed_base(&provider).map(str::to_string).unwrap_or(base).trim_end_matches('/').to_string();
    if !web_address(&base) {
        return Err("The AI service's address must start with http:// or https://.".into());
    }
    if (local_only.unwrap_or(false) || local_only_saved(&app)) && !local_address(&base) {
        return Err("Local only is on, so nothing is sent off this computer. Link a model on this computer (Ollama or LM Studio) or turn Local only off in Edit ▸ Settings ▸ AI and Online.".into());
    }
    if !path.starts_with('/') || path.contains("..") || path.contains("://") {
        return Err("Not a request the app sends.".into());
    }
    let saved = read_keys(&app).remove(&provider).unwrap_or_default();
    // a key typed for one address never goes to another
    let key = if fixed_base(&provider).is_some() || saved.base == base { saved.key } else { String::new() };
    if key.is_empty() && provider != "compatible" {
        return Err("No API key is saved for this AI service. Add one in Edit ▸ Settings ▸ AI and Online.".into());
    }
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = client_builder(&base, None)
        .build()
        .map_err(|e| format!("Could not get ready to reach the AI service: {e}"))?;
    let url = format!("{base}{path}");
    let mut req = match method.as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        _ => return Err("Not a request the app sends.".into()),
    };
    req = match provider.as_str() {
        "anthropic" => req.header("x-api-key", &key).header("anthropic-version", "2023-06-01"),
        "gemini" => req.header("x-goog-api-key", &key),
        _ if key.is_empty() => req,
        _ => req.bearer_auth(&key),
    };
    if let Some(b) = body {
        req = req.header("content-type", "application/json").body(b);
    }
    // (reqwest's own message names the whole address, which can hold a password: it is left out)
    let res = req.send().await.map_err(|e| format!("Could not reach the AI service at {}: {}", crate::address::shown_url(&base), e.without_url()))?;
    let status = res.status().as_u16();
    let bytes = crate::web::read_capped(res, MAX_BYTES)
        .await
        .map_err(|e| format!("Could not read the AI service's answer: {}", e.without_url()))?
        .ok_or("The AI service's answer is too large.")?;
    Ok(AiReply { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod local_tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("ci-ai-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn knows_the_keys_file_by_its_name() {
        assert!(is_key_file_name("/data/Chemweave Data/ai-keys.json"));
        assert!(is_key_file_name("C:\\data\\AI-KEYS.JSON. "));
        assert!(is_key_file_name("/data/ai-keys.json.damaged-5"));
        assert!(is_key_file_name("/data/ai-keys.json/"));
        assert!(!is_key_file_name("/data/settings.json"));
        assert!(!is_key_file_name("/data/my-ai-keys.json"));
        // (Windows opens the same file by these)
        assert!(is_key_file_name("C:\\data\\ai-keys.json::$DATA"));
        assert!(is_key_file_name("C:\\data\\ai-keys.json "));
        // (another file, with a name of its own)
        assert!(!is_key_file_name("/data/ai-keys.jsonl"));
    }

    #[test]
    fn the_keys_file_is_private_from_the_start_and_replaced_whole() {
        let dir = temp("write");
        let path = dir.join("ai-keys.json");
        write_private(&path, "{\"a\":1}").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"a\":1}");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        // a second save replaces it, with nothing left beside it
        write_private(&path, "{\"b\":2}").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{\"b\":2}");
        let names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(names, vec!["ai-keys.json"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_keys_file_that_is_a_link_stays_one() {
        let dir = temp("link");
        std::fs::create_dir_all(dir.join("mine")).unwrap();
        std::fs::write(dir.join("mine/keys.json"), "{}").unwrap();
        let path = dir.join("ai-keys.json");
        std::os::unix::fs::symlink("mine/keys.json", &path).unwrap();
        let is_link = || std::fs::symlink_metadata(&path).unwrap().file_type().is_symlink();
        write_private(&real_keys_file(&path).unwrap(), "{\"a\":1}").unwrap();
        assert!(is_link());
        assert_eq!(std::fs::read_to_string(dir.join("mine/keys.json")).unwrap(), "{\"a\":1}");
        // damaged: what it leads to is moved aside, under a name the page can't open, and made again
        assert!(keys_to_change(&real_keys_file(&path).unwrap()).err().unwrap().contains("ai-keys.json.damaged-"));
        assert!(is_link());
        let kept: Vec<_> = std::fs::read_dir(dir.join("mine")).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert!(kept.len() == 1 && is_key_file_name(&kept[0]), "{kept:?}");
        write_private(&real_keys_file(&path).unwrap(), "{}").unwrap();
        assert!(is_link() && dir.join("mine/keys.json").exists());
        // away, as a share is that leaves the folder it was mounted on empty, or takes it along
        std::fs::remove_dir_all(dir.join("mine")).unwrap();
        assert!(real_keys_file(&path).is_err());
        std::fs::create_dir(dir.join("mine")).unwrap();
        assert!(real_keys_file(&path).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_damaged_keys_file_is_kept_not_written_over() {
        let dir = temp("damaged");
        let path = dir.join("ai-keys.json");
        assert_eq!(keys_to_change(&path).map(|k| k.len()), Ok(0)); // no file yet
        std::fs::write(&path, r#"{"openai":{"key":"sk-1","base":"https://api.openai.com/v1"}}"#).unwrap();
        assert_eq!(keys_to_change(&path).map(|k| k.len()), Ok(1));
        assert!(path.exists());
        std::fs::write(&path, "{\"openai\": {\"key\": \"sk-1\", ").unwrap(); // cut short
        let said = keys_to_change(&path).err().unwrap();
        assert!(said.contains("ai-keys.json.damaged-"), "{said}");
        assert!(!path.exists());
        let kept: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(kept.len(), 1);
        assert!(kept[0].starts_with("ai-keys.json.damaged-"), "{kept:?}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_keys_file_that_cannot_be_read_is_not_taken_for_none() {
        // (a folder where the file should be: reading it fails, but it is not "not found")
        let dir = temp("unreadable");
        let path = dir.join("ai-keys.json");
        std::fs::create_dir(&path).unwrap();
        assert!(keys_to_change(&path).is_err());
        assert!(path.is_dir());
        // not UTF-8: unreadable as keys, kept aside
        std::fs::remove_dir(&path).unwrap();
        std::fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert!(keys_to_change(&path).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_key_saved_for_another_address_is_not_reported_as_saved() {
        let other = Saved { key: "sk-x".into(), base: "http://localhost:1234/v1".into() };
        assert!(key_usable("compatible", &other, Some("http://localhost:1234/v1/")));
        assert!(!key_usable("compatible", &other, Some("http://localhost:9999/v1")));
        assert!(key_usable("compatible", &other, None)); // an older page that names no address
        // a named service has one address
        let named = Saved { key: "sk-y".into(), base: "https://api.openai.com/v1".into() };
        assert!(key_usable("openai", &named, Some("https://elsewhere.example")));
        assert!(!key_usable("openai", &Saved::default(), None));
    }

    #[test]
    fn local_addresses() {
        assert!(local_address("http://localhost:11434/v1"));
        assert!(local_address("http://127.0.0.1:1234/v1"));
        assert!(local_address("http://[::1]:8080/v1"));
        assert!(!local_address("https://api.openai.com/v1"));
        assert!(!local_address("http://localhost.evil.com/v1"));
        assert!(!local_address("http://user@evil.com/v1"));
        assert!(!local_address("http://127.0.0.1.evil.com/v1"));
    }

    #[test]
    fn a_local_model_is_reached_without_the_system_proxy() {
        use std::io::{Read, Write};
        use std::net::TcpListener;
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        // a listener that answers once and records that something reached it
        fn serve() -> (u16, Arc<AtomicBool>) {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            let hit = Arc::new(AtomicBool::new(false));
            let seen = hit.clone();
            std::thread::spawn(move || {
                if let Ok((mut s, _)) = listener.accept() {
                    seen.store(true, Ordering::SeqCst);
                    let mut buf = [0u8; 1024];
                    let _ = s.read(&mut buf);
                    let _ = s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok");
                }
            });
            (port, hit)
        }
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        let get = |base: &str, proxy_port: u16| {
            let proxy = reqwest::Proxy::all(format!("http://127.0.0.1:{proxy_port}")).unwrap();
            let builder = client_builder(base, Some(proxy)).timeout(Duration::from_secs(5));
            let url = format!("{base}/v1/models");
            let _ = tauri::async_runtime::block_on(async move { builder.build().unwrap().get(url).send().await });
        };
        // a model on this computer: straight to it, the proxy never sees the request
        let (proxy_port, proxy_hit) = serve();
        let (model_port, model_hit) = serve();
        get(&format!("http://localhost:{model_port}"), proxy_port);
        assert!(model_hit.load(Ordering::SeqCst), "the local model was reached directly");
        assert!(!proxy_hit.load(Ordering::SeqCst), "a local request went through the proxy");
        // the same proxy does carry a request to anywhere else (so the test would notice a proxy that was never in play)
        let (proxy_port, proxy_hit) = serve();
        get("http://models.example.invalid:1", proxy_port);
        assert!(proxy_hit.load(Ordering::SeqCst), "the stand-in proxy takes requests to other addresses");
    }

    #[test]
    fn a_key_can_be_cleared_with_an_empty_address() {
        assert!(address_fits_key("", ""));
        assert!(address_fits_key("  ", "not an address"));
        assert!(address_fits_key("sk-1", "http://localhost:1234/v1"));
        assert!(!address_fits_key("sk-1", ""));
        assert!(!address_fits_key("sk-1", "ftp://example.invalid"));
    }

    #[test]
    fn local_only_read_from_the_settings_file() {
        assert!(local_only_in(r#"{"app":"Chem Illustrator","version":1,"ai":{"provider":"openai","localOnly":true}}"#));
        assert!(!local_only_in(r#"{"ai":{"provider":"openai","localOnly":false}}"#));
        assert!(!local_only_in(r#"{"ai":{"provider":"openai"}}"#));
        assert!(!local_only_in("not json"));
    }
}
