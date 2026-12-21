// What a web request that a server refused says, in the browser as in the desktop app
// (src-tauri/src/web.rs names the address it asked, as shownUrl gives it): "pubmed.ncbi.nlm.nih.gov
// answered with an error (503)." Only the host is named: an address's query can hold a key.

/** An address's host ("pubmed.ncbi.nlm.nih.gov"), without its path and query; '' for an address that can't be read. */
export function webHost(url: string): string {
  try { return new URL(url).host; } catch { return ''; }
}

/** "<host> answered with an error (<status>).", or "The server …" for an address that can't be read. */
export function answeredWithError(url: string, status: number): string {
  return `${webHost(url) || 'The server'} answered with an error (${status}).`;
}

/** Whether a text can be a host with its port, if it names one: not empty, nothing but digits after the colon. */
const isHost = (s: string): boolean => (s.startsWith('[') ? /^\[[^\]]*\](:\d*)?$/.test(s) : /^[^:]+(:\d*)?$/.test(s));

/** Where the host part of an address's text ends, from `from` on. */
const hostEnd = (rest: string, from: number): number => {
  const i = rest.slice(from).search(/[/?#\\]/);
  return i < 0 ? rest.length : from + i;
};

/**
 * An address without its user name and password, for a list or a tooltip. The same rules as
 * shown_url in src-tauri/src/address.rs: a password can hold a character it should not (user:pa/ss@host),
 * and then runs to the last @ of the address; with no host after it either, only what comes before a
 * colon is kept, and where a second @ leaves in doubt where the password ends, only the host.
 */
export function withoutPassword(url: string): string {
  const i = url.indexOf('://');
  if (i < 0) return url;
  const scheme = url.slice(0, i + 3);
  const rest = url.slice(i + 3).replace(/^[/\\]+/, '');
  let end = hostEnd(rest, 0);
  let from = rest.slice(0, end).lastIndexOf('@') + 1;
  if (!isHost(rest.slice(from, end))) {
    from = rest.lastIndexOf('@') + 1;
    end = hostEnd(rest, from);
    if (!isHost(rest.slice(from, end))) return scheme + rest.slice(from, end).replace(/:.*$/, '');
  }
  const host = rest.slice(from, end);
  const after = rest.slice(end);
  const path = after.replace(/[?#].*$/s, '');
  const doubt = from > 0 ? after.includes('@') : /[^\]]:/.test(host.replace(/^\[.*\]/, 'x')) && path.includes('@');
  return scheme + host + (doubt ? '' : after);
}

/** An address as said in a message: without its user name and password, and without its query and fragment, which can hold a key. */
export function shownUrl(url: string): string {
  return withoutPassword(url).replace(/[?#].*$/s, '');
}

/**
 * A text (a log line, a stack trace) with every web address in it that has a user name and password
 * shown without them. Any other address stays as it is, a script's place in a stack trace too.
 */
export function withoutPasswords(text: string): string {
  return text.replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (url) => {
    const host = /^[^/]*:\/\/([^/?#\\]*)/.exec(url)![1];
    return host.includes('@') || !isHost(host) ? withoutPassword(url) : url;
  });
}
