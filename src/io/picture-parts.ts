// A picture's part in an Office file (PowerPoint, Excel): the extension it is saved with and its
// content type, one table for every writer and reader, so a picture of a kind the file came with
// is saved back and read again, and no picture's type can change another part's (coordinators #701).

import { pictureMime } from '../render/images';

/** Picture types Office's usual list has, each with the extension Office saves it with (no prototype: types come from files). */
export const PICTURE_EXT: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/bmp': 'bmp',
  'image/tiff': 'tiff', 'image/x-emf': 'emf', 'image/x-wmf': 'wmf', 'image/webp': 'webp',
});

/** Those types by extension, with the other names files give them. */
export const EXT_PICTURE: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif',
  svg: 'image/svg+xml', bmp: 'image/bmp', dib: 'image/bmp', tiff: 'image/tiff', tif: 'image/tiff',
  emf: 'image/x-emf', wmf: 'image/x-wmf', webp: 'image/webp',
});

/** Other names for the usual types (image/jpg is no registered type; x- names are old ones). */
const ALIAS: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png', 'image/x-bmp': 'image/bmp',
  'image/x-ms-bmp': 'image/bmp', 'image/x-tiff': 'image/tiff', 'image/emf': 'image/x-emf', 'image/wmf': 'image/x-wmf',
});

/** The usual extension of other picture types Office files hold. */
const OTHER_EXT: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  'image/vnd.ms-photo': 'wdp', 'image/jxr': 'jxr', 'image/vnd.microsoft.icon': 'ico', 'image/x-icon': 'ico',
  'image/heic': 'heic', 'image/heif': 'heif', 'image/heic-sequence': 'heics', 'image/heif-sequence': 'heifs', 'image/avif': 'avif',
});

/** Those other types by their usual extension (the first type named for one), for a picture whose type isn't given. */
const EXT_OTHER: Record<string, string> = Object.assign(Object.create(null) as Record<string, string>, {
  wdp: 'image/vnd.ms-photo', hdp: 'image/vnd.ms-photo', jxr: 'image/jxr', ico: 'image/vnd.microsoft.icon',
  heic: 'image/heic', heif: 'image/heif', heics: 'image/heic-sequence', heifs: 'image/heif-sequence', avif: 'image/avif',
});

/**
 * Extensions a picture never takes: the package's own and other parts' (relationships, XML, embedded
 * objects, fonts, workbooks, sound and video), whose default type a picture's would replace.
 */
const RESERVED = new Set(['rels', 'xml', 'bin', 'vml', 'xlsx', 'xlsm', 'xlsb', 'docx', 'docm', 'pptx', 'pptm', 'fntdata', 'odttf', 'ttf', 'otf', 'mp4', 'm4v', 'mov', 'wmv', 'avi', 'mp3', 'm4a', 'wav', 'wma', 'emz', 'wmz']);

/** A content type as OPC writes one (RFC 7231 tokens), lower case; null for anything else. */
const typeOk = (t: string): boolean => /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(t);

/** An extension safe to name a part with: letters and digits, not one of another part's. */
export function cleanExt(ext: string | undefined): string | undefined {
  const e = ext?.toLowerCase();
  return e && /^[a-z0-9]{1,12}$/.test(e) && !RESERVED.has(e) ? e : undefined;
}

/** A picture type by its usual name (image/jpg is image/jpeg), lower case. */
export function canonicalPicture(mime: string): string {
  const m = mime.trim().toLowerCase();
  return ALIAS[m] ?? m;
}

/**
 * Where a picture goes in a package: its extension and content type, and whether that type is the
 * extension's default for the whole file (Office's usual kinds) or the part's own (an Override: any
 * other kind, so it can't retype other parts). `sourceExt` is the extension it had in the file it
 * came from; `bytes` tell its kind when neither its type nor its name does. Null for no picture.
 */
export function picturePart(mime: string | undefined, sourceExt?: string, bytes?: Uint8Array): { ext: string; type: string; byDefault: boolean } | null {
  let m = canonicalPicture(mime ?? '');
  const se = sourceExt?.toLowerCase();
  if (!PICTURE_EXT[m] && !m.startsWith('image/')) {
    // (no picture type given: by its name, else by its first bytes, else by its name among the other
    // kinds Office files hold, as a preview read with its extension only is: HD Photo's .wdp)
    const known = (se && EXT_PICTURE[se]) || (bytes ? sniffPicture(bytes) : null) || (se && EXT_OTHER[se]);
    if (known) m = known;
  }
  if (PICTURE_EXT[m]) return { ext: PICTURE_EXT[m], type: m, byDefault: true };
  // (a picture of a kind nothing here knows comes from a file as application/octet-stream; anything
  // else that isn't a picture's type is none)
  if (!m || m === 'application/octet-stream') m = 'application/octet-stream';
  else if (!m.startsWith('image/') || !typeOk(m)) return null;
  const own = cleanExt(se);
  const fromType = m === 'application/octet-stream' ? undefined : cleanExt(OTHER_EXT[m] ?? m.slice(6).replace(/^x-/, '').split(/[.+]/).pop()!.replace(/[^a-z0-9]/g, '').slice(0, 12));
  // (its own extension, else one for its type, else a plain one; never one of a usual kind, which
  // would read back as that kind)
  const ext = own && !EXT_PICTURE[own] ? own : fromType && !EXT_PICTURE[fromType] ? fromType : 'img';
  return { ext, type: m, byDefault: false };
}

/**
 * A picture's type by its first bytes: those the program reads (render/images.ts pictureMime), and
 * those Office files hold that it only keeps (TIFF, WMF, HEIF and HEIC, AVIF). Null for none.
 */
export function sniffPicture(b: Uint8Array): string | null {
  const known = pictureMime('', b);
  if (known) return known;
  const at = (i: number, ...xs: number[]) => xs.every((x, k) => b[i + k] === x);
  // TIFF, little- or big-endian (TIFF 6.0, section 2: "II" 42 or "MM" 42)
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
  // a placeable Windows metafile (its key, 9AC6CDD7, MS-WMF 2.3.2.3)
  if (at(0, 0xd7, 0xcd, 0xc6, 0x9a)) return 'image/x-wmf';
  // HEIF and HEIC: an ISO media file whose ftyp box names a HEIF brand (ISO/IEC 23008-12, annex B)
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {
    const brand = String.fromCharCode(...b.subarray(8, 12));
    if (/^(heic|heix|heim|heis)$/.test(brand)) return 'image/heic';
    if (/^(hevc|hevx)$/.test(brand)) return 'image/heic-sequence';
    if (/^(mif1|msf1)$/.test(brand)) return brand === 'msf1' ? 'image/heif-sequence' : 'image/heif';
    if (brand === 'avif') return 'image/avif';
  }
  return null;
}

/**
 * A picture's type when read from a part named `name`: as the package's [Content_Types].xml gives it
 * when that is a picture type this table knows (`declared`: how PowerPoint's reader types a part),
 * else by its extension, else by its first bytes, else by its extension among the other kinds Office files
 * hold (ICO, HD Photo).
 */
export function pictureTypeOf(name: string, bytes: Uint8Array, declared?: string | null): string | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  // (the package's own content type for the part wins over its name, and only a kind this table knows counts: any image/* is not a picture)
  const type = declared ? canonicalPicture(declared) : '';
  const known = type && (PICTURE_EXT[type] || OTHER_EXT[type]) ? type : null;
  return known ?? EXT_PICTURE[ext] ?? sniffPicture(bytes) ?? EXT_OTHER[ext] ?? null;
}

/**
 * A packed DIB (a bitmap with its BITMAPINFOHEADER and no BITMAPFILEHEADER, as Windows holds one on
 * the clipboard and Office files save a .dib) as a BMP file: the 14-byte file header put in front, so a page
 * can show it (MS-WMF 2.2.2.3, 2.1.1.2 BitCount; the pixels start after the header, its color table and any masks).
 * Null for bytes that are not one.
 */
export function dibAsBmp(b: Uint8Array): Uint8Array | null {
  if (b.length < 16) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const size = dv.getUint32(0, true);
  // (the header's size says which kind it is: the 12 byte core header, or the info headers of 40 to 124 bytes)
  if (![12, 40, 52, 56, 64, 108, 124].includes(size) || size > b.length) return null;
  let colors = 0, bits: number, masks = 0;
  if (size === 12) {
    bits = dv.getUint16(10, true);
    colors = bits <= 8 ? 1 << bits : 0;
  } else {
    bits = dv.getUint16(14, true);
    const used = dv.getUint32(32, true), compression = dv.getUint32(16, true);
    colors = used || (bits <= 8 ? 1 << bits : 0);
    // (bit fields: three masks after a 40 byte header; larger headers hold them)
    if (size === 40 && compression === 3) masks = 12;
    else if (size === 40 && compression === 6) masks = 16;
  }
  const w = size === 12 ? dv.getUint16(4, true) : dv.getInt32(4, true);
  if (!(w > 0) || ![1, 4, 8, 16, 24, 32].includes(bits) || colors > 256) return null;
  const offset = 14 + size + masks + colors * (size === 12 ? 3 : 4);
  if (offset > b.length + 14) return null;
  const out = new Uint8Array(14 + b.length);
  out[0] = 0x42; out[1] = 0x4d;
  new DataView(out.buffer).setUint32(2, out.length, true);
  new DataView(out.buffer).setUint32(10, offset, true);
  out.set(b, 14);
  return out;
}
