// Data > Get Data > From Web: a page, CSV or JSON file read from the internet for a query. The
// page itself can't fetch from other sites (they don't allow it), so the app does, and hands
// back the bytes for the page to read the tables in. Only http and https addresses are read.

use std::time::Duration;

/// The largest answer read (a web table or data file, not a download of anything else).
const MAX_BYTES: usize = 50 * 1024 * 1024;

/// Where an address's user name and password (if any) end and its host begins, where the host
/// (with its port) ends, and where its path begins, as byte offsets into the text after "://". The
/// host part ends at the first `/`, `?`, `#` or backslash; a user name and password end at the last
/// `@` before it. Text that only looks like a host with a password in it (`user:pa?ss@host`,
/// `user:pa/ss@host`: a colon followed by no port number) is taken to run to the last `@` of the
/// address, so none of it shows; with no `@` at all, only what comes before the colon is kept.
fn authority(rest: &str) -> (usize, usize, usize) {
    let stop = |s: &str| s.find(['/', '?', '#', '\\']).unwrap_or(s.len());
    let end = stop(rest);
    let cand = &rest[..end];
    let port = |s: &str| s.split_once(':').is_none_or(|(_, p)| p.chars().all(|c| c.is_ascii_digit()));
    let plain = if cand.starts_with('[') { port(cand.rsplit_once(']').map_or("", |(_, p)| p)) } else { port(cand) };
    let at = if cand.contains('@') { cand.rfind('@') } else if plain { None } else { rest.rfind('@') };
    match at {
        Some(at) => {
            let to = at + 1 + stop(&rest[at + 1..]);
            (at + 1, to, to)
        }
        None if plain => (0, end, end),
        None => (0, cand.find(':').unwrap_or(end), rest.len()),
    }
}

/// An address as said in a message: without its query, fragment or user name and password, which
/// can hold a key (`?key=...`) that must not be shown or written to a log.
fn shown_url(url: &str) -> String {
    let Some(i) = url.find("://") else {
        return url[..url.find(['?', '#']).unwrap_or(url.len())].to_string();
    };
    let rest = &url[i + 3..];
    let (from, to, path) = authority(rest);
    let after = &rest[path..];
    format!("{}{}{}", &url[..i + 3], &rest[from..to], &after[..after.find(['?', '#']).unwrap_or(after.len())])
}

/// The host of an address (lower case, without its port), or None.
fn host_of(url: &str) -> Option<String> {
    let i = url.find("://")?;
    let rest = &url[i + 3..];
    let (from, to, _) = authority(rest);
    let host = &rest[from..to];
    let host = if host.starts_with('[') { host.split_inclusive(']').next().unwrap_or(host) } else { host.split(':').next().unwrap_or(host) };
    if host.is_empty() { None } else { Some(host.to_ascii_lowercase()) }
}

/// The port of an address: the one it names, else its scheme's (443 for https, 80 for http), or None.
fn port_of(url: &str) -> Option<u16> {
    let i = url.find("://")?;
    let scheme = url[..i].to_ascii_lowercase();
    let rest = &url[i + 3..];
    let (from, to, _) = authority(rest);
    let host = &rest[from..to];
    // (after an IPv6 address's "]", else after the host's first ":"; nothing: the scheme's own)
    let named = if host.starts_with('[') {
        host.split_once(']').map_or("", |(_, p)| p).strip_prefix(':').unwrap_or("")
    } else {
        host.split_once(':').map_or("", |(_, p)| p)
    };
    if !named.is_empty() {
        return named.parse().ok();
    }
    match scheme.as_str() {
        "https" => Some(443),
        "http" => Some(80),
        _ => None,
    }
}

/// Whether a redirect from one address to another may be followed when the request carries
/// headers of the caller's (a key): only from https to https on the same host and port, so the key
/// is never sent elsewhere, to another service on the same host, or unencrypted.
fn may_follow_keyed(from: &str, to: &str) -> bool {
    let https = |u: &str| u.get(..8).is_some_and(|s| s.eq_ignore_ascii_case("https://"));
    https(from)
        && https(to)
        && matches!((host_of(from), host_of(to)), (Some(a), Some(b)) if a == b)
        && matches!((port_of(from), port_of(to)), (Some(a), Some(b)) if a == b)
}

/// `headers`: sent with the request (Zotero's API key goes in one, never in the address).
#[tauri::command]
pub async fn web_get(url: String, headers: Option<std::collections::HashMap<String, String>>) -> Result<tauri::ipc::Response, String> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("Only http:// and https:// addresses can be read.".into());
    }
    let shown = shown_url(&url);
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    // headers of the caller's (Zotero's API key) go only to the host asked: a redirect to another
    // host is not followed (reqwest takes off only its own sensitive headers, not these)
    let keyed = headers.as_ref().is_some_and(|h| !h.is_empty());
    let redirects = if keyed {
        reqwest::redirect::Policy::custom(|attempt| {
            let first = attempt.previous().first().map(|u| u.as_str().to_string()).unwrap_or_default();
            if attempt.previous().len() >= 10 {
                attempt.error("too many redirects")
            } else if may_follow_keyed(&first, attempt.url().as_str()) {
                attempt.follow()
            } else {
                attempt.stop()
            }
        })
    } else {
        reqwest::redirect::Policy::default()
    };
    let client = reqwest::Client::builder()
        .user_agent(concat!("Chemweave/", env!("CARGO_PKG_VERSION")))
        .redirect(redirects)
        // (only a transfer that stalls is cut off, however long a big file takes to arrive)
        .connect_timeout(Duration::from_secs(30))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("Could not get ready to read the address: {e}"))?;
    let mut req = client.get(&url);
    for (k, v) in headers.unwrap_or_default() {
        req = req.header(k, v);
    }
    // (reqwest's own message names the whole address, key and all: it is left out)
    let res = req
        .send()
        .await
        .map_err(|e| format!("Could not read {shown}: {}", e.without_url()))?;
    if !res.status().is_success() {
        return Err(format!("{shown} answered with an error ({}).", res.status()));
    }
    if res.content_length().is_some_and(|n| n as usize > MAX_BYTES) {
        return Err("The answer is larger than 50 MB.".into());
    }
    let bytes = read_capped(res, MAX_BYTES)
        .await
        .map_err(|e| format!("Could not read {shown}: {}", e.without_url()))?
        .ok_or("The answer is larger than 50 MB.")?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// The body of an answer, read piece by piece and given up on (None) as soon as it passes `max`
/// bytes, so an answer with no length given (sent in chunks) is never held whole before being refused.
pub(crate) async fn read_capped(mut res: reqwest::Response, max: usize) -> Result<Option<Vec<u8>>, reqwest::Error> {
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        if body.len() + chunk.len() > max {
            return Ok(None);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(Some(body))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    fn local_client() -> reqwest::Client {
        if rustls::crypto::CryptoProvider::get_default().is_none() {
            let _ = rustls::crypto::ring::default_provider().install_default();
        }
        reqwest::Client::builder().no_proxy().build().unwrap()
    }

    /// A server that answers in chunks (no length given) until the other side hangs up or it has
    /// sent `limit` bytes; says how many it sent.
    fn chunked_server(limit: usize) -> (u16, Arc<AtomicUsize>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let sent = Arc::new(AtomicUsize::new(0));
        let count = sent.clone();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = s.read(&mut buf);
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n");
            let piece = vec![b'x'; 64 * 1024];
            while count.load(Ordering::SeqCst) < limit {
                let mut chunk = format!("{:x}\r\n", piece.len()).into_bytes();
                chunk.extend_from_slice(&piece);
                chunk.extend_from_slice(b"\r\n");
                if s.write_all(&chunk).is_err() {
                    break;
                }
                count.fetch_add(piece.len(), Ordering::SeqCst);
            }
            let _ = s.write_all(b"0\r\n\r\n");
        });
        (port, sent)
    }

    #[test]
    fn an_answer_over_the_limit_is_refused_without_reading_all_of_it() {
        let (port, sent) = chunked_server(2_000_000_000);
        let got = tauri::async_runtime::block_on(async {
            let res = local_client().get(format!("http://127.0.0.1:{port}/")).send().await.unwrap();
            read_capped(res, 1_000_000).await.unwrap()
        });
        assert!(got.is_none());
        // only a little more than the limit was taken (the socket buffers hold the rest)
        assert!(sent.load(Ordering::SeqCst) < 200_000_000, "{}", sent.load(Ordering::SeqCst));
    }

    #[test]
    fn a_message_never_shows_a_key_in_the_address() {
        assert_eq!(shown_url("https://api.zotero.org/users/1/items?format=json&key=SECRET"), "https://api.zotero.org/users/1/items");
        assert_eq!(shown_url("https://example.org/a#key=SECRET"), "https://example.org/a");
        assert_eq!(shown_url("https://jdoe:SECRET@example.org/data.csv"), "https://example.org/data.csv");
        assert_eq!(shown_url("https://example.org/a@b"), "https://example.org/a@b");
        // a password with ? or / in it (not allowed there unencoded, but typed so): none of it shows
        assert_eq!(shown_url("https://jdoe:pa?ss@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe:pa/ss@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe:pa#ss@example.org/x"), "https://example.org/x");
        assert!(!shown_url("https://jdoe:pa?ss").contains("pa"));
        // a port, and an IPv6 address with one, are not taken for a password
        assert_eq!(shown_url("http://localhost:8080/a?key=SECRET"), "http://localhost:8080/a");
        assert_eq!(shown_url("http://[::1]:8080/a"), "http://[::1]:8080/a");
    }

    #[test]
    fn a_key_is_never_sent_on_to_another_host() {
        assert!(may_follow_keyed("https://api.zotero.org/users/1/items", "https://api.zotero.org/users/1/items?start=50"));
        assert!(may_follow_keyed("https://API.zotero.org/a", "https://api.zotero.org:443/b"));
        assert!(!may_follow_keyed("https://api.zotero.org/a", "https://example.org/b"));
        assert!(!may_follow_keyed("https://api.zotero.org/a", "https://api.zotero.org@example.org/b"));
        assert!(!may_follow_keyed("https://api.zotero.org/a", "https://api.zotero.org.example.org/b"));
    }

    #[test]
    fn a_key_is_never_sent_unencrypted_or_to_another_port() {
        // the same host, but over plain http (a downgrade), or another service on another port
        assert!(!may_follow_keyed("https://api.zotero.org/a", "http://api.zotero.org/b"));
        assert!(!may_follow_keyed("https://api.zotero.org/a", "https://api.zotero.org:8443/b"));
        assert!(!may_follow_keyed("https://api.zotero.org:8443/a", "https://api.zotero.org/b"));
        assert!(!may_follow_keyed("http://api.zotero.org/a", "http://api.zotero.org/b"));
        // the same port named or left to the scheme, and IPv6 hosts with ports
        assert!(may_follow_keyed("https://api.zotero.org:8443/a", "https://api.zotero.org:8443/b"));
        assert!(may_follow_keyed("HTTPS://api.zotero.org/a", "https://api.zotero.org:443/b"));
        assert!(may_follow_keyed("https://[::1]:8443/a", "https://[::1]:8443/b"));
        assert!(!may_follow_keyed("https://[::1]:8443/a", "https://[::1]/b"));
    }

    #[test]
    fn an_answer_within_the_limit_is_read_whole() {
        let (port, _) = chunked_server(300_000);
        let got = tauri::async_runtime::block_on(async {
            let res = local_client().get(format!("http://127.0.0.1:{port}/")).send().await.unwrap();
            read_capped(res, 10_000_000).await.unwrap()
        });
        assert!(got.unwrap().len() >= 300_000);
    }
}
