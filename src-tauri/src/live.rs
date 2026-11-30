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
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// The largest request read (a drawing sent in as CDXML is well under this).
const MAX_BODY: usize = 16 * 1024 * 1024;
/// The longest request line or header line, and all the headers together.
const MAX_LINE: u64 = 8 * 1024;
const MAX_HEAD: usize = 64 * 1024;
/// The most connections served at once (the MCP server sends one request at a time).
const MAX_OPEN: usize = 8;
/// How long the page has to answer one request (a picture of a big drawing takes a few seconds).
const ANSWER_WAIT: Duration = Duration::from_secs(120);

/// Requests waiting for the page's answer, by id.
static WAITING: Mutex<Option<HashMap<u64, Sender<String>>>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);
/// Bumped each time the link is turned off or on again, so an old listener stops.
static GENERATION: AtomicU64 = AtomicU64::new(0);
static ON: AtomicBool = AtomicBool::new(false);
/// Connections being served now.
static OPEN: AtomicUsize = AtomicUsize::new(0);

/// The file that tells the MCP server where the app listens.
fn link_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    if let Some(dir) = crate::portable::settings_folder() {
        return Ok(dir.join("live-link.json"));
    }
    let dir = app.path().app_config_dir().map_err(|e| format!("No settings folder: {e}"))?;
    Ok(dir.join("live-link.json"))
}

/// Write a file only this user can read (on Windows the settings folder in AppData is already the
/// user's own; a portable copy's folder is as private as the place it is kept). Written beside it
/// first and then renamed, so the MCP server never reads half a file.
fn write_private(path: &PathBuf, text: &str) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let part = path.with_extension("json.part");
    let _ = std::fs::remove_file(&part);
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    let written = o.open(&part).and_then(|mut f| f.write_all(text.as_bytes())).and_then(|_| std::fs::rename(&part, path));
    if let Err(e) = written {
        let _ = std::fs::remove_file(&part);
        return Err(e.to_string());
    }
    Ok(())
}

/// Turn the link on with this key (made by the page, 32 random bytes as hex), or off with none.
/// Returns the port while on.
#[tauri::command]
pub fn live_set(app: tauri::AppHandle, key: Option<String>) -> Result<Option<u16>, String> {
    let file = link_file(&app)?;
    let Some(key) = key else {
        // (also run at start with the link off, so a file left by a crash is removed)
        GENERATION.fetch_add(1, Ordering::SeqCst);
        ON.store(false, Ordering::SeqCst);
        let _ = std::fs::remove_file(&file);
        return Ok(None);
    };
    if key.len() < 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("The key must be at least 32 hex digits".into());
    }
    // (everything that can fail is done before the old listener is stopped and the file replaced)
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| format!("Couldn't listen: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    // (accept with a short timeout, so turning the link off stops this thread soon)
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let gen = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    if let Err(e) = write_private(&file, &serde_json::json!({ "port": port, "key": key, "pid": std::process::id() }).to_string()) {
        ON.store(false, Ordering::SeqCst);
        let _ = std::fs::remove_file(&file);
        return Err(e);
    }
    ON.store(true, Ordering::SeqCst);
    std::thread::spawn(move || {
        while GENERATION.load(Ordering::SeqCst) == gen {
            match listener.accept() {
                Ok((stream, _)) => {
                    // (more at once than an MCP server sends are closed at once, so they can't use up threads)
                    if OPEN.fetch_add(1, Ordering::SeqCst) >= MAX_OPEN {
                        OPEN.fetch_sub(1, Ordering::SeqCst);
                        continue;
                    }
                    let app = app.clone();
                    let key = key.clone();
                    std::thread::spawn(move || {
                        serve(app, stream, &key, port);
                        OPEN.fetch_sub(1, Ordering::SeqCst);
                    });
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

/// One line, at most MAX_LINE bytes (a longer one is refused before it is all read).
fn read_line_capped(r: &mut impl BufRead, out: &mut String) -> Result<usize, String> {
    let n = r.by_ref().take(MAX_LINE).read_line(out).map_err(|e| e.to_string())?;
    if n as u64 == MAX_LINE && !out.ends_with('\n') {
        return Err("line too long".into());
    }
    Ok(n)
}

/// Read the request line and headers of one HTTP/1.1 request (the body is read after the key is checked).
pub(crate) fn read_head(r: &mut impl BufRead) -> Result<Request, String> {
    let mut line = String::new();
    read_line_capped(r, &mut line)?;
    let mut parts = line.split_whitespace();
    let method = parts.next().ok_or("empty request")?.to_string();
    let path = parts.next().ok_or("no path")?.to_string();
    let mut headers = Vec::new();
    let mut size = 0usize;
    loop {
        let mut h = String::new();
        let n = read_line_capped(r, &mut h)?;
        size += n;
        if n == 0 || size > MAX_HEAD {
            return Err("bad headers".into());
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        let (k, v) = h.split_once(':').ok_or("bad header")?;
        headers.push((k.trim().to_string(), v.trim().to_string()));
    }
    Ok(Request { method, path, headers, body: Vec::new() })
}

/// Read the body of a request whose head was read (Content-Length bytes, at most MAX_BODY).
pub(crate) fn read_body(r: &mut impl BufRead, q: &mut Request) -> Result<(), String> {
    let len: usize = q.header("content-length").map(|v| v.parse().unwrap_or(usize::MAX)).unwrap_or(0);
    if len > MAX_BODY {
        return Err("too big".into());
    }
    let mut body = vec![0; len];
    r.read_exact(&mut body).map_err(|e| e.to_string())?;
    q.body = body;
    Ok(())
}

#[cfg(test)]
fn read_request(r: &mut impl BufRead) -> Result<Request, String> {
    let mut q = read_head(r)?;
    read_body(r, &mut q)?;
    Ok(q)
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
    // (when the request came, for the page: one that waited too long before its turn is not carried out)
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let Ok(clone) = stream.try_clone() else { return };
    let mut reader = BufReader::new(clone);
    // (the key is checked from the headers before any body is read)
    let mut q = match read_head(&mut reader) {
        Ok(q) => q,
        Err(e) => return respond(&mut stream, 400, &serde_json::json!({ "error": e }).to_string()),
    };
    if let Some((status, why)) = refusal(&q, key, port) {
        return respond(&mut stream, status, &serde_json::json!({ "error": why }).to_string());
    }
    if let Err(e) = read_body(&mut reader, &mut q) {
        return respond(&mut stream, 400, &serde_json::json!({ "error": e }).to_string());
    }
    let Ok(call) = serde_json::from_slice::<serde_json::Value>(&q.body) else {
        return respond(&mut stream, 400, "{\"error\":\"not JSON\"}");
    };
    let id = NEXT.fetch_add(1, Ordering::SeqCst);
    let (tx, rx) = channel();
    WAITING.lock().unwrap().get_or_insert_with(HashMap::new).insert(id, tx);
    // (to the main window only: the audience window of a slide show has no business with it)
    let _ = app.emit_to("main", "live-request", serde_json::json!({ "id": id, "call": call, "at": at }));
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
    fn refuses_a_line_too_long_before_reading_it_all() {
        let long = format!("POST /{} HTTP/1.1\r\n\r\n", "a".repeat(MAX_LINE as usize * 4));
        assert!(read_head(&mut std::io::Cursor::new(long.into_bytes())).is_err());
        let header = format!("POST /call HTTP/1.1\r\nX: {}\r\n\r\n", "a".repeat(MAX_LINE as usize * 4));
        assert!(read_head(&mut std::io::Cursor::new(header.into_bytes())).is_err());
    }

    #[test]
    fn reads_no_body_before_the_head_is_checked() {
        let text = "POST /call HTTP/1.1\r\nHost: 127.0.0.1:5000\r\nContent-Length: 5\r\n\r\nhello";
        let mut c = std::io::Cursor::new(text.as_bytes().to_vec());
        let mut q = read_head(&mut c).unwrap();
        assert!(q.body.is_empty());
        assert_eq!(refusal(&q, &"ab".repeat(32), 5000).map(|r| r.0), Some(401));
        read_body(&mut c, &mut q).unwrap();
        assert_eq!(q.body, b"hello");
    }

    #[test]
    fn refuses_a_body_too_big() {
        let big = format!("POST /call HTTP/1.1\r\nContent-Length: {}\r\n\r\n", MAX_BODY + 1);
        assert!(read_request(&mut std::io::Cursor::new(big.into_bytes())).is_err());
    }
}
