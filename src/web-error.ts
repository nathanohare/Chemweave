// What a web request that a server refused says, in the browser as in the desktop app
// (src-tauri/src/web.rs names the address it asked, as shownUrl gives it): "pubmed.ncbi.nlm.nih.gov
// answered with an error (503)." Only the host is named: an address's query can hold a key.
//
// What of an address may be shown at all is worked out in one place, readAddress. The rule: no part of
// a user name or password is ever shown, and where it is in doubt what is one, nothing after the
// scheme is. (A password with a / in it ends at the last @ at the latest, so what follows that can be
// shown where the first / can't be the end of a host.) src-tauri/src/address.rs reads addresses in the
// same way; the cases both are tested with are in tests/web-address-cases.txt.

/** What is shown in place of what may be a user name or password. */
const HIDDEN = '…';

/** An address's host ("pubmed.ncbi.nlm.nih.gov"), without its path and query; '' for an address that can't be read, or may hold a password there. */
export function webHost(url: string): string {
  if (!readAddress(url)?.sure) return '';
  try { return new URL(url).host; } catch { return ''; }
}

/** "<host> answered with an error (<status>).", or "The server …" for an address that can't be read. */
export function answeredWithError(url: string, status: number): string {
  return `${webHost(url) || 'The server'} answered with an error (${status}).`;
}

/** The schemes a browser reads an address after however many slashes follow, or none. */
const WEB = /^(?:https?|wss?|s?ftps?)$/i;

/** A host, with its port if it names one: a name of letters, digits, dots, hyphens and underscores, or an IPv6 address in brackets. */
function isHost(s: string): boolean {
  const m = /^(?:\[[0-9a-f:.]+\]|[\p{Alphabetic}\p{N}._-]+)(?::(\d{1,5}))?$/iu.exec(s);
  return !!m && Number(m[1] ?? 0) <= 65535;
}

/** Whether a host is no user name with the start of a password ("jdoe:12"): this computer, or a name with a dot in it and no port. */
const plainHost = (host: string): boolean => /^localhost(?::\d+)?$/i.test(host) || (host.includes('.') && !host.includes(':'));

interface Address {
  /** With its "://". */
  scheme: string;
  /** With its port. */
  host: string;
  /** The path, query and fragment. */
  after: string;
  /** It has a user name (with or without a password) before its host. */
  user: boolean;
  /**
   * The host is one, and what comes after it is no part of a password: a password typed with a /, ?, # or
   * backslash in it (jdoe:12/ab@host) looks like a host with a path, but for the @ further on.
   */
  sure: boolean;
  /** What may be shown after the scheme. */
  shown: string;
}

/** An address taken apart; null for a text that isn't one. */
function readAddress(url: string): Address | null {
  const m = /^\s*([a-z][a-z0-9+.-]*):([/\\]*)/i.exec(url);
  if (!m || (!/^[/\\]{2}/.test(m[2]) && !WEB.test(m[1]))) return null;
  const scheme = `${m[1]}://`;
  const rest = url.slice(m[0].length);
  // (a file's path, with no host before it)
  if (/^file$/i.test(m[1]) && m[2] === '///') return { scheme, host: '', after: `/${rest}`, user: false, sure: true, shown: `/${rest}` };
  const end = rest.search(/[/?#\\]/);
  const place = end < 0 ? rest : rest.slice(0, end), after = end < 0 ? '' : rest.slice(end);
  const at = place.lastIndexOf('@');
  const host = place.slice(at + 1), user = at >= 0;
  const sure = rest === '' || (isHost(host) && (!after.includes('@') || (!user && plainHost(host))));
  if (sure) return { scheme, host, after, user, sure, shown: host + after };
  // (what comes before the first / can't be a host, so that / is part of a password, which ends at the last @ or before it)
  const tail = isHost(host) || !after.includes('@') ? '' : after.slice(after.lastIndexOf('@') + 1);
  return { scheme, host, after, user, sure, shown: isHost(tail.replace(/[/?#\\].*$/s, '')) ? tail : HIDDEN };
}

const withoutQuery = (s: string): string => s.replace(/[?#].*$/s, '');

/** An address without its user name and password, for a list, where its query tells two sources apart. */
export function withoutPassword(url: string): string {
  const a = readAddress(url);
  if (a) return a.scheme + a.shown;
  // (not an address, but "jdoe:password@host" typed without its https:// may be one; a file's path and an email address are not)
  return /:.*@/s.test(url) && !/^(?:[a-z]:[/\\]|mailto:)/i.test(url) ? HIDDEN : url;
}

/** An address as said in a message: without its user name and password, and without its query and fragment, which can hold a key. */
export function shownUrl(url: string): string {
  return withoutQuery(withoutPassword(url));
}

/** Where an address may start in a text, and where it ends: at a space, or at the next one right after it. */
const STARTS = /(?:https?|wss?|s?ftps?):(?=\S)[/\\]*|[a-z][a-z0-9+.-]{0,15}:[/\\]{2,}/gi;
const ENDS = /[\s<>]|(?:https?|wss?|s?ftp):\/\/|$/gi;

/** What ends a host's place in a text, where no @ follows that would make the quote or comma part of a password. */
const IN_TEXT = /[\s/?#\\"'`,;(){}|<>]/;

/** The start of `s` up to `stop`, without the sentence's own marks at its end ("http://localhost:8080," is a host and a comma). */
function hostText(s: string, stop: RegExp): string {
  const n = s.search(stop);
  let end = n < 0 ? s.length : n;
  while (end && '"\'.,:;)}'.includes(s[end - 1])) end--;
  return s.slice(0, end);
}

/** One line of withoutPasswords. */
function lineWithoutPasswords(line: string): string {
  const lastAt = line.lastIndexOf('@');
  let out = '', done = 0, end = 0;
  for (const m of line.matchAll(STARTS)) {
    const from = m.index + m[0].length;
    // (a word that ends like a scheme, "rows:3", is none)
    if (m.index < done || (!/[/\\]{2}/.test(m[0]) && m.index > 0 && /[a-z0-9]/i.test(line[m.index - 1]))) continue;
    // (worked out once for all that starts before it)
    if (end <= from) {
      ENDS.lastIndex = from;
      end = ENDS.exec(line)!.index;
      while (end > from && '"\'.,:;)]}'.includes(line[end - 1])) end--;
    }
    if (end <= from) continue;
    const rest = line.slice(from, end), later = lastAt >= from;
    const place = hostText(rest, later ? /[/?#\\]/ : IN_TEXT);
    const at = place.lastIndexOf('@'), host = place.slice(at + 1);
    // (a : with no port after it, "user.name:/...": the start of a password, as far as the @ further on goes)
    const noPort = later && /^:[/?#\\]/.test(rest.slice(place.length));
    if (/^file:\/{3}$/i.test(m[0]) || (at < 0 && isHost(host) && !noPort && (!later || plainHost(host)))) continue;
    out += line.slice(done, m.index) + m[0].slice(0, m[0].indexOf(':')) + '://';
    if (at >= 0 && from + at === lastAt && isHost(host)) done = lastAt + 1;
    // (what is a password may go on past a space: all up to the last @ of the line is left out, and what
    // comes after that too, up to the next space, when it doesn't start with a host)
    else {
      out += HIDDEN;
      done = !later ? end : isHost(hostText(line.slice(lastAt + 1), IN_TEXT)) ? lastAt : lastAt + 1 + line.slice(lastAt + 1).search(/\s|$/);
    }
  }
  return out + line.slice(done);
}

/**
 * A text (a log line, a stack trace) with every web address in it that has, or may have, a user name
 * and password shown without them. Any other address stays as it is, a script's place in a stack trace too.
 */
export function withoutPasswords(text: string): string {
  return text.includes(':') ? text.split(/(\r\n?|\n)/).map(lineWithoutPasswords).join('') : text;
}
