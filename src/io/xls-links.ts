// Links in old Excel workbooks (.xls): the HLINK record ([MS-XLS] 2.4.140), a block of cells and a Hyperlink Object
// ([MS-OSHARED] 2.3.7.1): what it shows, a target frame, where it goes (a web address, or a file) and the place there.

import { linkFromTarget } from '../links';

/** The monikers a link can have, by their class id as stored: a web address, and a file. */
const URL_MONIKER = 'e0c9ea79f9bace118c8200aa004ba90b', FILE_MONIKER = '0303000000000000c000000000000046';

const u16 = (d: Uint8Array, i: number): number => d[i] | (d[i + 1] << 8);
const u32 = (d: Uint8Array, i: number): number => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
const utf16 = (d: Uint8Array, from: number, to: number): string => {
  const text = new TextDecoder('utf-16le').decode(d.subarray(from, to)), end = text.indexOf('\0');
  return end < 0 ? text : text.slice(0, end);
};

/** A file's name on a disk as an address: its % and # are its own. */
const asFile = (name: string): string => name.replaceAll('%', '%25').replaceAll('#', '%23');

/** Where the link of an HLINK record goes, as a cell's link has it, or null for one that is damaged or of a kind not known here. `ansi` reads text of the file's code page. */
export function linkOfRecord(d: Uint8Array, ansi: (bytes: Uint8Array) => string): string | null {
  // (past the cells, 8 bytes, and the class id of a link, 16)
  let i = 24;
  /** The next bytes, or an error where the record ends before them. */
  const take = (n: number): number => { const at = i; i += n; if (i > d.length) throw new RangeError('link'); return at; };
  const text = (): string => { const n = u32(d, take(4)), at = take(2 * n); return utf16(d, at, i); };
  try {
    if (u32(d, take(4)) !== 2) return null;
    const flags = u32(d, take(4));
    if (flags & 0x10) text(); // what it shows: the cell's own text says it
    if (flags & 0x80) text(); // the frame it opens in
    let target = '', named = false;
    if (flags & 1) {
      if (flags & 0x100) {
        target = text();
        if (/^(?:\\\\|[a-z]:)/i.test(target)) { target = asFile(target); named = true; }
      }
      else {
        const id = Array.from(d.subarray(take(16), i), (b) => b.toString(16).padStart(2, '0')).join('');
        if (id === URL_MONIKER) { const n = u32(d, take(4)), at = take(n); target = utf16(d, at, i - (n % 2)); }
        else if (id === FILE_MONIKER) {
          const up = u16(d, take(2)), n = u32(d, take(4)), at = take(n), short = d.subarray(at, i), end = short.indexOf(0);
          take(24);
          const more = u32(d, take(4)), whole = more ? take(more) : 0;
          // (a file more folders up than a path can hold is from a damaged file)
          if (up > 255) return null;
          // (its long form: how many bytes it has, a number that is always 3, and the bytes; none where there are none)
          const long = more > 6 ? Math.min(u32(d, whole), more - 6) : 0;
          const name = long > 1 ? utf16(d, whole + 6, whole + 6 + long - (long % 2)) : ansi(end < 0 ? short : short.subarray(0, end));
          // budget: 255 folders up at most (above); a full path, or one that says them itself, has none before it
          target = asFile((/^(?:\.\.(?:[\\/]|$)|[a-z]:|\\\\)/i.test(name) ? '' : '..\\'.repeat(up)) + name);
          named = true;
        } else return null;
      }
    }
    const place = flags & 8 ? text() : '';
    return target.trim() ? linkFromTarget(target, place, named) : place ? `#${place}` : null;
  } catch {
    return null;
  }
}
