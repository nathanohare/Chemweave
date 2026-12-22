// A web address taken apart as text: what of it may be shown in a message, and whether a redirect may
// be followed with a key. Nothing here needs another crate, so its tests also run on their own
// (rustc --test src/address.rs). The page has the same rules for what it shows: src/web-error.ts.

/// Whether a text can be a host with its port, if it names one: not empty, and nothing but digits
/// after the colon (after the "]" of an IPv6 address).
fn is_host(s: &str) -> bool {
    let digits = |p: &str| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit());
    if s.starts_with('[') {
        return s.split_once(']').is_some_and(|(_, p)| p.is_empty() || p.strip_prefix(':').is_some_and(digits));
    }
    !s.is_empty() && s.split_once(':').is_none_or(|(h, p)| !h.is_empty() && digits(p))
}

/// Where an address's user name and password (if any) end and its host begins, where the host
/// (with its port) ends, and where its path begins, as byte offsets into the text after "://". The
/// host part ends at the first `/`, `?`, `#` or backslash; a user name and password end at the last
/// `@` before it. When what follows can't be a host (`user:pa/ss@host`, and `user@mail:pa/ss@host`
/// for a user name that is an email address), the password is taken to run to the last `@` of the
/// address; when that leaves no host either, only what comes before a colon is kept.
fn authority(rest: &str) -> (usize, usize, usize) {
    // (extra slashes after "://" are passed over, as they are when the address is read)
    let start = rest.len() - rest.trim_start_matches(['/', '\\']).len();
    let stop = |from: usize| rest[from..].find(['/', '?', '#', '\\']).map_or(rest.len(), |i| from + i);
    let end = stop(start);
    let from = rest[start..end].rfind('@').map_or(start, |i| start + i + 1);
    if is_host(&rest[from..end]) {
        return (from, end, end);
    }
    let last = rest.rfind('@').map_or(start, |i| i + 1).max(start);
    let to = stop(last);
    if is_host(&rest[last..to]) {
        return (last, to, to);
    }
    (last, rest[last..to].find(':').map_or(to, |i| last + i), rest.len())
}

/// An address as said in a message: without its query, fragment or user name and password, which
/// can hold a key (`?key=...`) that must not be shown or written to a log. Where a second `@` leaves
/// in doubt where the password ends, only the host is said.
pub(crate) fn shown_url(url: &str) -> String {
    let Some(i) = url.find("://") else {
        return url[..url.find(['?', '#']).unwrap_or(url.len())].to_string();
    };
    let rest = &url[i + 3..];
    let (from, to, path) = authority(rest);
    let (host, after) = (&rest[from..to], &rest[path..]);
    let shown = &after[..after.find(['?', '#']).unwrap_or(after.len())];
    let user = rest[..from].contains('@');
    let name = host.split(':').next().unwrap_or(host);
    let port = !host.ends_with(']') && host.contains(':') && !name.eq_ignore_ascii_case("localhost");
    // ("jdoe:12/..." reads more like a user name and the start of a password than a host and its port)
    let maybe_user = port && !host.starts_with('[') && !name.contains('.');
    let doubt = ((user || port) && shown.contains('@')) || (maybe_user && after.contains('@'));
    format!("{}{host}{}", &url[..i + 3], if doubt { "" } else { shown })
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
pub(crate) fn may_follow_keyed(from: &str, to: &str) -> bool {
    let https = |u: &str| u.get(..8).is_some_and(|s| s.eq_ignore_ascii_case("https://"));
    https(from)
        && https(to)
        && matches!((host_of(from), host_of(to)), (Some(a), Some(b)) if a == b)
        && matches!((port_of(from), port_of(to)), (Some(a), Some(b)) if a == b)
}

#[cfg(test)]
mod tests {
    use super::*;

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
        // a user name that is an email address, with such a password
        assert_eq!(shown_url("https://jdoe@example.com:pa/ss@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe@example.com:pa?ss@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe@example.com:pa\\ss@example.org:8080/x"), "https://example.org:8080/x");
        assert_eq!(shown_url("https://jdoe@example.com:SECRET@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe:SECRET@/pa@example.org/x"), "https://example.org/x");
        // no host after the password at all: none of the password shows
        assert_eq!(shown_url("https://jdoe@example.com:pa/ss"), "https://example.com");
        assert_eq!(shown_url("https://jdoe@example.com:pa/ss@"), "https://");
        assert_eq!(shown_url("https://[::1]:pa/ss@example.org/x"), "https://example.org/x");
        // a second @ further on: the path could be the rest of a password, so it is left out
        assert_eq!(shown_url("https://jdoe@example.com:12/ss@example.org/x"), "https://example.com:12");
        assert_eq!(shown_url("https://jdoe:12/ss@example.org/x"), "https://jdoe:12");
        assert_eq!(shown_url("https://jdoe:12/s?s@example.org/x"), "https://jdoe:12");
        // a password that starts with / or ?, and one with digits before its #
        assert_eq!(shown_url("https://jdoe:/ss#@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe:?ss@example.org/x"), "https://example.org/x");
        assert_eq!(shown_url("https://jdoe:12#ss@example.org/x"), "https://jdoe:12");
        // an @ in the query is no password, and this computer's own name with a port is a host
        assert_eq!(shown_url("https://jdoe:SECRET@example.org/x?mail=a@b"), "https://example.org/x");
        assert_eq!(shown_url("http://localhost:8000/data/@a.csv"), "http://localhost:8000/data/@a.csv");
        // slashes too many after the scheme are passed over
        assert_eq!(shown_url("https:///jdoe:SECRET@example.org/x"), "https://example.org/x");
        // an address cut short, or with letters of more than one byte, is still read
        assert_eq!(shown_url("https://"), "https://");
        assert_eq!(shown_url("https://jdoe@example.com:pä/ß@exämple.org/é"), "https://exämple.org/é");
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
}
