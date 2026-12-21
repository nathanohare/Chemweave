// Files in shared folders (OneDrive, SharePoint, a lab drive): noticing that a file was changed
// by someone or something else, that it is open somewhere else, and OneDrive's conflict copies.
//
// Lock files: while a file is open here, a small hidden ".~lock.<name>#" file sits beside it,
// in LibreOffice's format, so LibreOffice and other copies of this app (on this computer or,
// through OneDrive, on someone else's) can tell. Word, Excel and PowerPoint make "~$<name>"
// owner files of their own; those are read too, never written.

import type { FileStamp } from './recovery';
import { splitPath, windowsPath } from '../io/path-name';

export function sameStamp(a: FileStamp | null, b: FileStamp | null): boolean {
  if (!a || !b) return a === b;
  // some network drives round times to the second or two
  return a.size === b.size && Math.abs(a.modified - b.modified) < 1000;
}

/**
 * Before saving over a file: was it changed since it was opened or saved here? `changed` when its
 * stamp differs; `unknown` when no stamp was taken (`stampUnknown`) while the file is there, or
 * `now` is null while `missing` is explicitly `false` (the file is not confirmed gone, so its
 * stamp could not be read); `missing` when `now` is null and `missing` is `true` (the file is
 * gone) while it had a stamp or `stampUnknown`; null when it is safe to save over (or when `now`
 * is null and `missing` was not passed, preserving the 3-argument behavior).
 */
export function savedOverCheck(kept: FileStamp | null, stampUnknown: boolean, now: FileStamp | null, missing?: boolean): 'changed' | 'unknown' | 'missing' | null {
  if (!kept && !stampUnknown) return null;
  if (!now) return missing === undefined ? null : missing ? 'missing' : 'unknown';
  if (!kept) return 'unknown';
  return sameStamp(kept, now) ? null : 'changed';
}

// (splitPath: a path's folder, with its separator, and file name; a backslash splits only a Windows path)
export { splitPath };

/** The lock file this app (and LibreOffice) puts beside a file. */
export function lockPath(path: string): string {
  const { folder, name } = splitPath(path);
  return `${folder}.~lock.${name}#`;
}

/** The owner files Word, Excel and PowerPoint might put beside a file (Word shortens longer names). */
export function officeOwnerPaths(path: string): string[] {
  const { folder, name } = splitPath(path);
  if (!/\.(docx?|docm|xlsx?|xlsm|pptx?|pptm)$/i.test(name)) return [];
  const stem = name.replace(/\.[^.]*$/, '');
  const out = new Set([`${folder}~$${name}`]);
  if (/\.doc/i.test(name)) {
    if (stem.length >= 8) out.add(`${folder}~$${name.slice(2)}`);
    else if (stem.length === 7) out.add(`${folder}~$${name.slice(1)}`);
  }
  return [...out];
}

export interface Holder {
  user: string;
  host: string;
  /** As written in the lock file. */
  since: string;
  /**
   * Which program: 'app' (another copy of this one), 'libreoffice' or 'office'; 'unknown' for a
   * lock file that is there but can't be read (no permission, or open in another program), which
   * says that someone holds the file but not who.
   */
  by: 'app' | 'libreoffice' | 'office' | 'unknown';
  /** This app's session that wrote it. */
  session?: string;
}

const MARK = 'chem-illustrator:';

function two(n: number): string {
  return String(n).padStart(2, '0');
}

/** A lock file's text: "name,user,host,DD.MM.YYYY HH:MM,url;" as LibreOffice writes it. */
export function lockText(me: { user: string; host: string }, session: string, at = new Date()): string {
  const clean = (s: string) => s.replace(/[,;\r\n]/g, ' ').trim();
  const when = `${two(at.getDate())}.${two(at.getMonth() + 1)}.${at.getFullYear()} ${two(at.getHours())}:${two(at.getMinutes())}`;
  return `${clean(me.user)},${clean(me.user)},${clean(me.host)},${when},${MARK}${clean(session)};`;
}

/**
 * What write_lock_file said when the lock file was already there: the holder it names, or null
 * when the answer is any other failure. A lock file this app's own session wrote (another tab
 * of the same file) is the app's own, so it counts as taken: `mine` is then true.
 */
export function lockAlreadyHeld(err: unknown, session: string): { holder: Holder | null; mine: boolean } | null {
  const text = String(err instanceof Error ? err.message : err);
  if (!text.startsWith('held:')) return null;
  const holder = parseLock(text.slice('held:'.length));
  return { holder, mine: !!holder && holder.by === 'app' && holder.session === session };
}

/**
 * The session of this app that wrote a lock file (its fifth field after "chem-illustrator:"), or
 * null for anyone else's; read whether or not it names a user or computer, as the desktop shell's
 * remove_lock_file does (src-tauri/src/keep.rs, lock_session).
 */
export function lockSession(text: string): string | null {
  const f = text.replace(/[\s\uFEFF]+$/, '').replace(/;$/, '').split(',');
  if (f.length < 5) return null;
  // (trim() takes off what \s matches, a byte-order mark among it)
  const url = f.slice(4).join(',').trim();
  return url.startsWith(MARK) ? url.slice(MARK.length) : null;
}

export function parseLock(text: string): Holder | null {
  const f = text.replace(/;\s*$/, '').split(',');
  if (f.length < 4) return null;
  const url = f.slice(4).join(',').trim();
  const user = (f[1] || f[0]).trim(), host = f[2].trim();
  if (!user && !host) return null;
  const ours = url.startsWith(MARK);
  return { user, host, since: f[3].trim(), by: ours ? 'app' : 'libreoffice', ...(ours ? { session: url.slice(MARK.length) } : {}) };
}

/**
 * An Office owner file: the user name's length in the first byte, then the name (in the
 * computer's code page) padded, to 54 bytes in all in Word's 162-byte file and 55 in Excel's and
 * PowerPoint's 165-byte ones; then the length again in two bytes and the name in UTF-16, which
 * fill the rest (162 = 54 + 2 + 53 x 2, 165 = 55 + 2 + 54 x 2).
 */
export function parseOfficeOwner(bytes: Uint8Array): Holder | null {
  if (bytes.length < 2) return null;
  const n = bytes[0];
  let user = '';
  for (const at of bytes.length >= 165 ? [55, 54] : [54, 55]) {
    if (bytes.length < at + 2) continue;
    // (as long as the first name or, in a code page of two-byte characters, shorter; anything else isn't the length)
    const long = bytes[at] | (bytes[at + 1] << 8);
    if (!long || long > n || bytes.length < at + 2 + 2 * long) continue;
    const u16 = new Uint16Array(long);
    for (let i = 0; i < long; i++) u16[i] = bytes[at + 2 + 2 * i] | (bytes[at + 3 + 2 * i] << 8);
    user = String.fromCharCode(...u16);
    break;
  }
  if (!/^[\p{L}\p{M}\p{N} ._'’@-]+$/u.test(user) && n > 0 && n < 54) user = new TextDecoder('latin1').decode(bytes.slice(1, 1 + n));
  user = user.replace(/[\0-\x1f]/g, '').trim();
  return { user: user || 'someone', host: '', since: '', by: 'office' };
}

/** Who has it open, in words: "Sam on LAB-PC (in LibreOffice)". */
export function holderText(h: Holder): string {
  if (h.by === 'unknown') return 'someone unknown (its lock file can\'t be read)';
  const where = h.host ? ` on ${h.host}` : '';
  const app = h.by === 'office' ? ' (in Word, Excel or PowerPoint)' : h.by === 'libreoffice' ? ' (in LibreOffice)' : ' (in Chemweave)';
  return `${h.user || 'someone'}${where}${app}${h.since ? `, since ${h.since}` : ''}`;
}

/**
 * The copy OneDrive makes when a file changed in two places at once: the file's name with this
 * computer's name added ("Scheme 1-LAB-PC.cdxml"), holding the changes that couldn't be merged.
 */
export function oneDriveConflictPath(path: string, host: string): string | null {
  if (!host) return null;
  const { folder, name } = splitPath(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${folder}${name.slice(0, dot)}-${host}${name.slice(dot)}` : `${folder}${name}-${host}`;
}

/** Whether a path is in a OneDrive or SharePoint folder (where the conflict copies come from). */
export function inOneDrive(path: string): boolean {
  return (windowsPath(path) ? /[\\/](OneDrive|SharePoint)( - [^\\/]+)?[\\/]/i : /\/(OneDrive|SharePoint)( - [^/]+)?\//i).test(path);
}
