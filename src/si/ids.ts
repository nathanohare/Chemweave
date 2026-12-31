// Permanent internal IDs and folder names in an SI project, made the way Chem SI Assistant
// makes them (core/ids.py), so folders made here and there look alike.
// Internal IDs never change, unlike the compound IDs printed in the SI ("3g"): folder names
// and cross-references (mentions, citations) are built from them.

import { trimChars, trimEndChars, trimEndWhere } from '../text/space-runs';

/** A new internal ID such as "s-7f3a2c91": a letter for the kind, then eight hex digits. */
export function newId(prefix: string): string {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return `${prefix}-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Windows' device names (CON, aux.png, com1, clock$…): Windows may refuse a file or folder called that (kept in step with src-tauri/src/lib.rs windows_device_path). COM1 to COM9 and LPT1 to LPT9 only, as Microsoft lists them: https://learn.microsoft.com/windows/win32/fileio/naming-a-file */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|(com|lpt)[1-9¹²³])$/i;

export function isDeviceName(name: string): boolean {
  return DEVICE.test(trimEndChars(name.split('.', 1)[0], ' :'));
}

/** The names the project's own file names have always avoided (COM0 and LPT0 too, CLOCK$ not): kept,
 *  so a field's text file, com0_.txt, is found where earlier versions put it. */
const KEPT_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])$/i;

/** "aux.png" becomes "aux_.png", "con" becomes "con_"; any other name is left as it is. */
export function avoidDeviceName(name: string): string {
  const base = trimEndChars(name.split('.', 1)[0], ' :');
  if (!KEPT_DEVICE.test(base) && !isDeviceName(name)) return name;
  return base + '_' + name.slice(base.length);
}

/** One folder or file name as Windows can make it (as the desktop app: src-tauri/src/si_file.rs windows_safe_name). */
export function windowsSafeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  let s = name.replace(/[<>:"|?*\x00-\x1f\x7f-\x9f]/g, '_');
  if (s.endsWith('.') || s.endsWith(' ')) s += '_';
  if (isDeviceName(s)) s = '_' + s;
  return s;
}

/** A name cut to fit Windows' 255 UTF-16 units, keeping its extension (as src-tauri/src/si_file.rs fit_name). */
export function fitName(s: string): string {
  const MOST = 255;
  if (s.length <= MOST) return s;
  const i = s.lastIndexOf('.');
  const hasExt = i > 0 && s.length - i <= 16;
  const stem = hasExt ? s.slice(0, i) : s;
  const ext = hasExt ? s.slice(i) : '';
  const room = Math.max(0, MOST - ext.length);
  let cut = Math.min(stem.length, room);
  if (cut > 0 && cut < stem.length && stem.charCodeAt(cut - 1) >= 0xd800 && stem.charCodeAt(cut - 1) <= 0xdbff) cut--;
  return stem.slice(0, cut) + ext;
}

/** `base` told apart from a name already there, the `n`th try: `n` "_" in front, cut to fit again; or, once one more
 *  "_" no longer changes the cut name (all "_" by then), the count in front, "_1___…" (as src-tauri/src/si_file.rs bumped_name). */
export function bumpedName(base: string, n: number): string {
  if (!n) return base;
  const more = fitName('_'.repeat(n) + base);
  return more === fitName('_'.repeat(n - 1) + base) ? fitName(`_${n}${base}`) : more;
}

/** A short folder-safe name from a display name: "1-(4-Methoxyphenyl)ethan-1-ol" → "1-4-methoxyphenyl-ethan-1-ol". */
export function slugify(name: string, maxLen = 40): string {
  // accents are dropped (é → e); any other character outside A–Z and 0–9 (β, –) separates
  const text = trimChars(name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-'), '-').toLowerCase();
  return avoidDeviceName(trimEndChars(text.slice(0, maxLen), '-') || 'untitled');
}

/** A file name the person typed, made legal on Windows, macOS and Linux and kept readable. */
export function safeFilename(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = trimChars(name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'), ' .');
  // (a name that starts with "~$" is an Office owner file's, which no save and no snapshot takes in: "_$")
  return avoidDeviceName(cleaned.replace(/^~\$/, '_$') || 'file');
}

/** What a note of a rename puts between the two paths: no name can hold it, so the two are always told apart. */
export const RENAME_MARK = '\u0000';

/** The note for a file or folder renamed, moved or merged as a project opened: the two paths, told apart by a mark no name can hold. */
export function renameNote(from: string, to: string): string {
  return `${from}${RENAME_MARK}${to}`;
}

/** A rename note as it is shown: "NUL/a.txt → _NUL/a.txt". */
export function shownRename(note: string): string {
  const paths = splitRename(note);
  return paths ? `${paths[0]} → ${paths[1]}` : note;
}

/** The paths in a note of what was renamed as a project opened, or null for another text. Notes
 *  made here hold the mark; one from an older version is split at its arrow instead, and since a
 *  name may hold " → " itself, the arrow taken is the one with as many folders on each side (a
 *  rename never changes how deep a file is), the middle one first. A move, which does change it,
 *  can only be told apart by the mark. */
export function splitRename(note: string): [from: string, to: string] | null {
  const marked = note.split(RENAME_MARK);
  if (marked.length === 2) return [marked[0], marked[1]];
  const ARROW = ' → ';
  const parts = note.split(ARROW);
  if (parts.length === 2) return [parts[0], parts[1]];
  const slashes = parts.map((x) => x.split('/').length - 1);
  const all = slashes.reduce((a, b) => a + b, 0);
  const mid = parts.length / 2;
  let best = 0, before = 0;
  for (let i = 1; i < parts.length; i++) {
    before += slashes[i - 1];
    if (before * 2 === all && (!best || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best ? [parts.slice(0, best).join(ARROW), parts.slice(best).join(ARROW)] : null;
}

/** The longest name a new file is given, in UTF-8 bytes: what Linux can hold (si_file.rs fit_disk). Windows counts 255 UTF-16 units, never more than the bytes. */
const MOST_BYTES = 255;
const byteLength = (s: string): number => new TextEncoder().encode(s).length;

/** The start of `s` in at most `room` bytes, whole characters only, with no space or dot left at its end. */
export function cutBytes(s: string, room: number): string {
  let cut = '';
  for (const ch of s) {
    room -= byteLength(ch);
    if (room < 0) break;
    cut += ch;
  }
  return trimEndWhere(cut, (c) => c === ' ' || c === '.') || 'file';
}

/** The start of `stem` that still fits in a file's name with `tail` after it (an extension, " (2)"); all of it when it does. */
export function fitStem(stem: string, tail: string): string {
  const room = MOST_BYTES - byteLength(tail);
  if (byteLength(stem) <= room) return stem;
  // (a cut can leave a device name, "aux    …": made safe again, which makes it one longer, so cut once more)
  const safe = avoidDeviceName(cutBytes(stem, room));
  return byteLength(safe) <= room ? safe : cutBytes(safe, room);
}

/**
 * The name a new file is written under, from its name made safe (`clean`), as what is before its
 * extension and the extension: the `n`th try has " (n)" after the stem. Cut to a length every
 * system can make, " (n)" and extension kept (`others`: the extensions, ".cdxml", of files written
 * beside it under the same stem). A name that fits is not changed.
 */
export function newFilename(clean: string, n = 1, others: readonly string[] = []): { stem: string; ext: string } {
  const dot = clean.lastIndexOf('.');
  // (an "extension" too long to keep whole is part of the name)
  const has = dot > 0 && (clean.length - dot <= 16 || byteLength(clean) <= MOST_BYTES - 16);
  const stem = has ? clean.slice(0, dot) : clean, ext = has ? clean.slice(dot) : '';
  const after = n > 1 ? ` (${n})` : '';
  const longest = [ext, ...others].reduce((a, b) => (byteLength(b) > byteLength(a) ? b : a));
  return { stem: fitStem(stem, after + longest) + after, ext };
}

/** What the rows and columns of an SI table are called, in the table itself (table-ids.ts). */
export const IDS_KEY = 'chemweave_ids';
export interface TableIds { rows: string[]; cols: string[] }
/** As they are in the file: `of`, the table they were written for; `from`, the table without any that was numbered by place (table-ids.ts). */
export interface FiledIds extends TableIds { of?: unknown; from?: unknown }

const isIds = (v: unknown, n: number): v is string[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'string' && /^[0-9A-Za-z]{1,40}$/.test(x)) && new Set(v).size === n;
/** The IDs a table of so many rows and columns has (null: none, or not one for each). */
export function idsIn(t: Record<string, unknown>, rows: number, cols: number): TableIds | null {
  const v = t[IDS_KEY] as Partial<TableIds> | null | undefined;
  return !!v && typeof v === 'object' && isIds(v.rows, rows) && isIds(v.cols, cols) ? { rows: v.rows, cols: v.cols } : null;
}
/** Whether they only say the place, as those of a table without any do. */
export const isByPlace = (ids: TableIds): boolean => ids.rows.every((x, i) => x === String(i)) && ids.cols.every((x, i) => x === String(i));
