// A web address taken apart as text: what of it may be shown in a message, and whether a redirect may
// be followed with a key. The rule for a message: no part of a user name or password is ever shown, and
// where it is in doubt what is one, nothing after the scheme is. The page reads addresses in the same
// way (src/web-error.ts); the cases both are tested with are in tests/web-address-cases.txt. Nothing
// here needs another crate, so its tests also run on their own (rustc --test src/address.rs).

/// An address taken apart (the parts as they are in its text).
struct Address<'a> {
    /// Without its "://".
    scheme: &'a str,
    /// With its port.
    host: &'a str,
    /// What may be shown after the scheme; None for nothing.
    shown: Option<String>,
}

/// The schemes a browser reads an address after however many slashes follow, or none.
const WEB: [&str; 8] = ["http", "https", "ws", "wss", "ftp", "ftps", "sftp", "sftps"];

/// A host and its port, if it names one: a name of letters, digits, dots, hyphens and underscores,
/// or an IPv6 address in brackets. None for a text that can't be a host.
fn host_and_port(s: &str) -> Option<(&str, Option<u16>)> {
    let split = if s.starts_with('[') { s.find(']').map(|i| i + 1)? } else { s.find(':').unwrap_or(s.len()) };
    let (name, rest) = s.split_at(split);
    let named = match name.strip_prefix('[') {
        Some(ip) => ip.len() > 1 && ip.trim_end_matches(']').chars().all(|c| c.is_ascii_hexdigit() || c == ':' || c == '.'),
        None => !name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_')),
    };
    let port = match rest.strip_prefix(':') {
        Some(p) if !p.is_empty() && p.len() <= 5 && p.chars().all(|c| c.is_ascii_digit()) => Some(p.parse().ok()?),
        None if rest.is_empty() => None,
        _ => return None,
    };
    named.then_some((name, port))
}

/// Whether a host is no user name with the start of a password (`jdoe:12`): this computer, or a name
/// with a dot in it and no port.
fn plain_host(host: &str) -> bool {
    host.split(':').next().is_some_and(|h| h.eq_ignore_ascii_case("localhost")) || (host.contains('.') && !host.contains(':'))
}

/// An address taken apart; None for a text that isn't one.
fn read_address(url: &str) -> Option<Address<'_>> {
    let (scheme, tail) = url.trim_start().split_once(':')?;
    let named = scheme.starts_with(|c: char| c.is_ascii_alphabetic()) && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'));
    let rest = tail.trim_start_matches(['/', '\\']);
    let slashes = &tail[..tail.len() - rest.len()];
    if !named || (slashes.len() < 2 && !WEB.iter().any(|w| w.eq_ignore_ascii_case(scheme))) {
        return None;
    }
    // (a file's path, with no host before it)
    if scheme.eq_ignore_ascii_case("file") && slashes == "///" {
        return Some(Address { scheme, host: "", shown: Some(tail[2..].to_string()) });
    }
    let (place, after) = rest.split_at(rest.find(['/', '?', '#', '\\']).unwrap_or(rest.len()));
    let (user, host) = place.rsplit_once('@').map_or((false, place), |(_, h)| (true, h));
    // The host is one, and what comes after it is no part of a password: a password typed with a `/`,
    // `?`, `#` or backslash in it (`jdoe:12/ab@host`) looks like a host with a path, but for the `@`
    // further on.
    let sure = rest.is_empty() || (host_and_port(host).is_some() && (!after.contains('@') || (!user && plain_host(host))));
    let shown = if sure {
        Some(format!("{host}{after}"))
    } else if host_and_port(host).is_none() {
        // (what comes before the first `/` can't be a host, so that `/` is part of a password, which
        // ends at the last `@` or before it)
        after.rsplit_once('@').map(|(_, t)| t).filter(|t| host_and_port(&t[..t.find(['/', '?', '#', '\\']).unwrap_or(t.len())]).is_some()).map(str::to_string)
    } else {
        None
    };
    Some(Address { scheme, host, shown })
}

/// An address as said in a message: without its query, fragment or user name and password, which can
/// hold a key (`?key=...`) that must not be shown or written to a log. Where it is in doubt what is
/// part of a password, nothing after the scheme is said.
pub(crate) fn shown_url(url: &str) -> String {
    let cut = |s: &str| s[..s.find(['?', '#']).unwrap_or(s.len())].to_string();
    if let Some(a) = read_address(url) {
        return format!("{}://{}", a.scheme, a.shown.map_or("…".to_string(), |s| cut(&s)));
    }
    // (not an address, but "jdoe:password@host" typed without its https:// may be one; a file's path and an email address are not)
    let b = url.as_bytes();
    let path = b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'/' | b'\\');
    let mail = url.get(..7).is_some_and(|s| s.eq_ignore_ascii_case("mailto:"));
    if !path && !mail && url.split_once(':').is_some_and(|(_, r)| r.contains('@')) {
        return "…".to_string();
    }
    cut(url)
}

/// Where an address leads: its host (lower case) and its port, the one it names, else its scheme's
/// (443 for https, 80 for http). None when it can't be told.
fn leads_to(url: &str) -> Option<(String, u16)> {
    let a = read_address(url)?;
    let (name, port) = host_and_port(a.host)?;
    let port = port.or(match a.scheme.to_ascii_lowercase().as_str() {
        "https" => Some(443),
        "http" => Some(80),
        _ => None,
    })?;
    Some((name.to_ascii_lowercase(), port))
}

/// Whether a redirect from one address to another may be followed when the request carries
/// headers of the caller's (a key): only from https to https on the same host and port, so the key
/// is never sent elsewhere, to another service on the same host, or unencrypted.
pub(crate) fn may_follow_keyed(from: &str, to: &str) -> bool {
    let https = |u: &str| u.get(..8).is_some_and(|s| s.eq_ignore_ascii_case("https://"));
    https(from)
        && https(to)
        && matches!((leads_to(from), leads_to(to)), (Some(a), Some(b)) if a == b)
}

/// Whether two addresses lead to the same site as a question names it: the same host, and the same port
/// where one is named that isn't the scheme's own (so from http to https of one host is the same).
pub(crate) fn same_site(a: &str, b: &str) -> bool {
    let site = |u: &str| {
        let own = if u.get(..6).is_some_and(|s| s.eq_ignore_ascii_case("https:")) { 443 } else { 80 };
        leads_to(u).map(|(name, port)| (name, Some(port).filter(|p| *p != own)))
    };
    matches!((site(a), site(b)), (Some(x), Some(y)) if x == y)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The cases the page's shownUrl is tested with too (tests/shell-1556.test.ts).
    const CASES: &str = include_str!("../../tests/web-address-cases.txt");

    #[test]
    fn a_message_never_shows_a_key_or_a_password_in_the_address() {
        let mut n = 0;
        for line in CASES.lines().filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let (url, shown) = line.split_once(" => ").unwrap();
            assert_eq!(shown_url(url), shown, "{url}");
            assert!(!shown.contains("SEC") && !shown.contains("RET"), "{line}");
            n += 1;
        }
        assert!(n > 50);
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
    fn a_site_is_the_same_as_a_question_names_it() {
        for (a, b, same) in [
            ("http://example.org/a", "https://EXAMPLE.org/b", true),
            ("https://example.org:443/a", "https://example.org/b", true),
            ("https://example.org:8443/a", "http://example.org:8443/b", true),
            ("https://example.org/a", "https://example.org:8443/b", false),
            ("https://example.org/a", "https://www.example.org/b", false),
            ("https://example.org/a", "https://example.org@example.net/b", false),
            ("https://example.org/a", "not an address", false),
        ] {
            assert_eq!(same_site(a, b), same, "{a} {b}");
        }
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
