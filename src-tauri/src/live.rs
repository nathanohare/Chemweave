// The live link (Edit > Settings): AI assistants on this computer reach the open window through
// the command line's MCP server (`chemweave mcp`, src/cli/live.ts). Off until the person turns it
// on. While on, the app listens on this computer only (127.0.0.1, a port the system picks) and
// writes where and a secret key to a file only this user can read (live-link.json in the settings
// folder); the MCP server reads it and sends each request with the key. Each request goes to the
// page (the "live-request" event), which answers it (live_reply), so everything the link can do
// is decided there (src/live/).
//
// Refused: a request without the key, one that says it comes from a web page (an Origin header:
// browsers add it, and a page must never reach this), one naming another host (a DNS rebinding
// page), and anything over MAX_BODY. Plain HTTP/1.1, one request per connection.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::time::Duration;

/// The largest request read (a drawing sent in as CDXML is well under this).
const MAX_BODY: usize = 16 * 1024 * 1024;
/// How long the page has to answer one request (a picture of a big drawing takes a few seconds).
const ANSWER_WAIT: Duration = Duration::from_secs(120);

/// Requests waiting for the page's answer, by id.
static WAITING: Mutex<Option<HashMap<u64, Sender<String>>>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);
/// Bumped each time the link is turned off or on again, so an old listener stops.
static GENERATION: AtomicU64 = AtomicU64::new(0);
static ON: AtomicBool = AtomicBool::new(false);

/// The file that tells the MCP server where the app listens.
fn link_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = crate::portable::settings_folder() {
        return Ok(dir.join("live-link.json"));
    }
    let dir = app.path().app_config_dir().map_err(|e| format!("No settings folder: {e}"))?;
    Ok(dir.join("live-link.json"))
}

/// Write a file only this user can read (on Windows the settings folder is already the user's own).
fn write_private(path: &PathBuf, text: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::remove_file(path);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    let mut f = o.open(path).map_err(|e| e.to_string())?;
    f.write_all(text.as_bytes()).map_err(|e| e.to_string())
}

/// Turn the link on with this key (made by the page, 32 random bytes as hex), or off with none.
/// Returns the port while on.
#[tauri::command]
pub fn live_set(app: tauri::AppHandle, key: Option<String>) -> Result<Option<u16>, String> {
    let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let file = link_file(&app)?;
    let Some(key) = key else {
        ON.store(false, Ordering::SeqCst);
        let _ = std::fs::remove_file(&file);
        return Ok(None);
    };
    if key.len() < 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("The key must be at least 32 hex digits".into());
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Couldn't listen: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    write_private(&file, &serde_json::json!({ "port": port, "key": key, "pid": std::process::id() }).to_string())?;
    ON.store(true, Ordering::SeqCst);
    // (accept with a short timeout, so turning the link off stops this thread soon)
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        while GENERATION.load(Ordering::SeqCst) == gen {
            match listener.accept() {
                Ok((stream, _)) => {
                    let app = app.clone();
                    let key = key.clone();
                    std::thread::spawn(move || serve(app, stream, &key, port));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(100)),
                Err(_) => std::thread::sleep(Duration::from_millis(100)),
            }
        }
    });
    Ok(Some(port))
}

/// The page's answer to a request.
#[tauri::command]
pub fn live_reply(id: u64, answer: String) {
    if let Some(tx) = WAITING.lock().unwrap().as_mut().and_then(|w| w.remove(&id)) {
        let _ = tx.send(answer);
    }
}

/// The link file is removed when the app ends, so the MCP server doesn't try a closed port.
pub fn stop(app: &tauri::AppHandle) {
    if ON.swap(false, Ordering::SeqCst) {
        if let Ok(f) = link_file(app) {
            let _ = std::fs::remove_file(f);
        }
    }
}

/// A request, as far as the link needs it.
#[derive(Debug, PartialEq)]
pub(crate) struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

/// Read one HTTP/1.1 request (headers, then a body of Content-Length bytes).
pub(crate) fn read_request(r: &mut impl BufRead) -> Result<Request, String> {
    let mut line = String::new();
    r.read_line(&mut line).map_err(|e| e.to_string())?;
    let mut parts = line.split_whitespace();
    let method = parts.next().ok_or("empty request")?.to_string();
    let path = parts.next().ok_or("no path")?.to_string();
    let mut headers = Vec::new();
    let mut size = 0usize;
    loop {
        let mut h = String::new();
        let n = r.read_line(&mut h).map_err(|e| e.to_string())?;
        size += n;
        if n == 0 || size > 64 * 1024 {
            return Err("bad headers".into());
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        let (k, v) = h.split_once(':').ok_or("bad header")?;
        headers.push((k.trim().to_string(), v.trim().to_string()));
    }
    let len: usize = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).map(|(_, v)| v.parse().unwrap_or(usize::MAX)).unwrap_or(0);
    if len > MAX_BODY {
        return Err("too big".into());
    }
    let mut body = vec![0; len];
    r.read_exact(&mut body).map_err(|e| e.to_string())?;
    Ok(Request { method, path, headers, body })
}

/// Why a request is refused (None: it may go to the page).
pub(crate) fn refusal(q: &Request, key: &str, port: u16) -> Option<(u16, &'static str)> {
    if q.header("origin").is_some() {
        return Some((403, "web pages may not use the live link"));
    }
    let host = q.header("host").unwrap_or("");
    if host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}") {
        return Some((403, "wrong host"));
    }
    if q.method != "POST" || q.path != "/call" {
        return Some((404, "not found"));
    }
    let given = q.header("authorization").and_then(|a| a.strip_prefix("Bearer ")).unwrap_or("");
    // (compared in full every time, so the time taken says nothing about the key)
    let same = given.len() == key.len() && given.bytes().zip(key.bytes()).fold(0u8, |d, (a, b)| d | (a ^ b)) == 0;
    if !same {
        return Some((401, "wrong key"));
    }
    None
}

fn respond(s: &mut TcpStream, status: u16, body: &str) {
    let reason = match status { 200 => "OK", 401 => "Unauthorized", 403 => "Forbidden", 404 => "Not Found", 503 => "Service Unavailable", _ => "Bad Request" };
    let _ = write!(s, "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
}

fn serve(app: tauri::AppHandle, mut stream: TcpStream, key: &str, port: u16) {
    use tauri::Emitter;
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let Ok(clone) = stream.try_clone() else { return };
    let q = match read_request(&mut BufReader::new(clone)) {
        Ok(q) => q,
        Err(e) => return respond(&mut stream, 400, &serde_json::json!({ "error": e }).to_string()),
    };
    if let Some((status, why)) = refusal(&q, key, port) {
        return respond(&mut stream, status, &serde_json::json!({ "error": why }).to_string());
    }
    let Ok(call) = serde_json::from_slice::<serde_json::Value>(&q.body) else {
        return respond(&mut stream, 400, "{\"error\":\"not JSON\"}");
    };
    let id = NEXT.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = channel();
    WAITING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, tx);
    let _ = app.emit("live-request", serde_json::json!({ "id": id, "call": call }));
    match rx.recv_timeout(ANSWER_WAIT) {
        Ok(answer) => respond(&mut stream, 200, &answer),
        Err(_) => {
            WAITING.lock().unwrap().as_mut().map(|w| w.remove(&id));
            respond(&mut stream, 503, "{\"error\":\"Chemweave didn't answer in time\"}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req(text: &str) -> Request {
        read_request(&mut std::io::Cursor::new(text.as_bytes().to_vec())).unwrap()
    }

    #[test]
    fn reads_a_request_with_its_body() {
        let q = req("POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nContent-Length: 2\r\n\r\n{}");
        assert_eq!(q.method, "POST");
        assert_eq!(q.path, "/call");
        assert_eq!(q.body, b"{}");
    }

    #[test]
    fn refuses_web_pages_other_hosts_and_wrong_keys() {
        let key = "ab".repeat(32);
        let ok = format!("POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nAuthorization: Bearer {key}\r\nContent-Length: 0\r\n\r\n");
        assert_eq!(refusal(&req(&ok), &key, 5000), None);
        let page = format!("POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nOrigin: https://example.com\r\nAuthorization: Bearer {key}\r\nContent-Length: 0\r\n\r\n");
        assert_eq!(refusal(&req(&page), &key, 5000).map(|r| r.0), Some(403));
        let rebound = format!("POST /call HTTP/1.1\r\nHost: evil.example:5000\r\nAuthorization: Bearer {key}\r\nContent-Length: 0\r\n\r\n");
        assert_eq!(refusal(&req(&rebound), &key, 5000).map(|r| r.0), Some(403));
        let wrong = "POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nAuthorization: Bearer nope\r\nContent-Length: 0\r\n\r\n";
        assert_eq!(refusal(&req(wrong), &key, 5000).map(|r| r.0), Some(401));
        let none = "POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nContent-Length: 0\r\n\r\n";
        assert_eq!(refusal(&req(none), &key, 5000).map(|r| r.0), Some(401));
    }

    #[test]
    fn refuses_a_body_too_big() {
        let big = format!("POST /call HTTP/1.1\r\nContent-Length: {}\r\n\r\n", MAX_BODY + 1);
        assert!(read_request(&mut std::io::Cursor::new(big.into_bytes())).is_err());
    }
}
