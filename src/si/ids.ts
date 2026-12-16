// Permanent internal IDs and folder names in an SI project, made the way Chem SI Assistant
// makes them (core/ids.py), so folders made here and there look alike.
// Internal IDs never change, unlike the compound IDs printed in the SI ("3g"): folder names
// and cross-references (mentions, citations) are built from them.

/** A new internal ID such as "s-7f3a2c91": a letter for the kind, then eight hex digits. */
export function newId(prefix: string): string {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return `${prefix}-${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Windows' device names (CON, aux.png, com1, clock$…): Windows may refuse a file or folder called that (kept in step with src-tauri/src/lib.rs windows_device_path). COM1 to COM9 and LPT1 to LPT9 only, as Microsoft lists them: https://learn.microsoft.com/windows/win32/fileio/naming-a-file */
const DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|clock\$|(com|lpt)[1-9¹²³])$/i;

export function isDeviceName(name: string): boolean {
  return DEVICE.test(name.split('.', 1)[0].replace(/[ :]+$/, ''));
}

/** The names the project's own file names have always avoided (COM0 and LPT0 too, CLOCK$ not): kept,
 *  so a field's text file, com0_.txt, is found where earlier versions put it. */
const KEPT_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])$/i;

/** "aux.png" becomes "aux_.png", "con" becomes "con_"; any other name is left as it is. */
export function avoidDeviceName(name: string): string {
  const base = name.split('.', 1)[0].replace(/[ :]+$/, '');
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
  const out = stem.slice(0, cut) + ext;
  // (a name cut to end in a space or a dot again, which Windows drops, ends in "_" instead, as
  // windowsSafeName's own)
  return /[. ]$/.test(out) ? out.slice(0, -1) + '_' : out;
}

/** A short folder-safe name from a display name: "1-(4-Methoxyphenyl)ethan-1-ol" → "1-4-methoxyphenyl-ethan-1-ol". */
export function slugify(name: string, maxLen = 40): string {
  // accents are dropped (é → e); any other character outside A–Z and 0–9 (β, –) separates
  const text = name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return avoidDeviceName(text.slice(0, maxLen).replace(/-+$/, '') || 'untitled');
}

/** A file name the person typed, made legal on Windows, macOS and Linux and kept readable. */
export function safeFilename(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[ .]+|[ .]+$/g, '');
  return avoidDeviceName(cleaned || 'file');
}
