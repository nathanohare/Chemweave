// Helpers for Office files (PowerPoint, and later Word and Excel). An Office file is a zip
// of XML parts, described in the published Office Open XML standard (ECMA-376).

import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { cfbPeek, isCfb } from './cfb';
import { odfMimetype } from './odf-mime';
import { ODF_PASSWORD_NOTE } from './sheet-sniff';
import { withoutDoctype, nestedDeeperThan, partNestingLimit, partTooDeep, PartRefused, PartTooDeep } from './xml';
import { cxStereoGroups, stereoAtoms } from '../chem/namer';
import { colorChannels } from '../render/css-color';

/** Points to English Metric Units, Office's measure (12,700 to the point). */
export const EMU = 12700;
export const emu = (pt: number): number => Math.round(pt * EMU);
export const fromEmu = (v: string | number | null | undefined): number => emuOf(v) / EMU;
/** Points from a length in EMU, or `dflt` when it isn't a length (text, or past ST_Coordinate's range: emuOf's NaN), so it never carries NaN into a position or size. */
export const fromEmuOr = (v: string | number | null | undefined, dflt = 0): number => { const n = fromEmu(v); return Number.isFinite(n) ? n : dflt; };

/** The largest coordinate or length (ST_Coordinate's and ST_PositiveCoordinate's limit, ECMA-376 Part 1, 20.1.10.16 and 20.1.10.42): past it a number is not a length. */
export const MAX_COORD = 27273042316900;

/**
 * The largest left margin or first-line indent PowerPoint reads for a paragraph: 51,206,400 EMU, 56
 * inches (ECMA-376 Part 1, 20.1.10.72 ST_TextMargin, which starts at 0, and 20.1.10.70 ST_TextIndent,
 * which runs from minus that to it).
 */
export const MAX_TEXT_MARGIN = 51206400;
/** A paragraph's left margin in EMU, within ST_TextMargin; 0 for a length that is no number. */
export const marginEmu = (pt: number): number => Math.min(MAX_TEXT_MARGIN, Math.max(0, emu(pt) || 0));
/** A paragraph's first-line indent in EMU, within ST_TextIndent; 0 for a length that is no number. */
export const indentEmu = (pt: number): number => Math.min(MAX_TEXT_MARGIN, Math.max(-MAX_TEXT_MARGIN, emu(pt) || 0));
/**
 * How solid a color is, in hundredths of a percent, as `a:alpha` takes it: 0 to 100,000
 * (ECMA-376 Part 1, 20.1.2.3.1 alpha, whose value is a ST_PositiveFixedPercentage, 20.1.10.45).
 * `a:alphaModFix`'s amt (20.1.8.6) is a ST_PositivePercentage, which has no top, so this is within it.
 */
export const alphaPct = (solid: number): number => Math.min(100000, Math.max(0, Math.round(solid * 100000) || 0));

/** EMU per unit of a universal measure (ECMA-376 Part 1, 22.9.2.15 ST_UniversalMeasure). */
const PER_UNIT: Record<string, number> = { mm: 36000, cm: 360000, in: 914400, pt: 12700, pc: 152400, pi: 152400 };

/**
 * A coordinate or length in EMU: a whole number of them, or a universal measure ("2.5in",
 * "12pt"), as ECMA-376's Strict schema allows for ST_Coordinate (Part 1, 20.1.10.16; other
 * programs may write it in any file), though PowerPoint writes EMU. NaN for anything else.
 */
export function emuOf(v: string | number | null | undefined): number {
  // (a number too big to be one, hundreds of digits in a damaged or hostile file, is no length: NaN, as any other text that isn't one,
  // not Infinity, which would carry into group offsets and sizes; callers place such a one as none, fromEmuOr)
  // (and one past ST_Coordinate's range is none either: MAX_COORD)
  const fin = (n: number): number => (Number.isFinite(n) && Math.abs(n) <= MAX_COORD ? n : NaN);
  if (typeof v === 'number') return fin(v);
  const t = (v ?? '0').trim();
  // (a leading plus is allowed: xsd:long and xsd:decimal, which these lengths are of, take one)
  const m = /^([+-]?\d+(?:\.\d+)?)(mm|cm|in|pt|pc|pi)$/.exec(t);
  if (m) return fin(Math.round(Number(m[1]) * PER_UNIT[m[2]]));
  // (not every way JavaScript writes a number: 0x1F and 1e5 are no xsd:long; a decimal one, which some programs write, is still read)
  return t === '' || /^[+-]?\d+(?:\.\d+)?$/.test(t) ? fin(Number(t)) : NaN;
}

/** A coordinate or length in pixels at 96 to the inch, as sheets are measured in; 0 for one that is none. */
export const emuPx = (v: string | null | undefined): number => { const n = emuOf(v); return Number.isFinite(n) ? n / 9525 : 0; };

export const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  rels: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  inkml: 'http://www.w3.org/2003/InkML',
};

/** Relationship types. */
export const REL = {
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  officeDocument: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  coreProps: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  extendedProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  customProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties',
  slide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide',
  slideLayout: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
  slideMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
  notesMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster',
  handoutMaster: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/handoutMaster',
  notesSlide: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  tags: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tags',
  presProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps',
  viewProps: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps',
  tableStyles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles',
  font: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font',
  /** Macros (VBA), in .docm, .pptm and .xlsm files and their templates. */
  vbaProject: 'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
};

/** Escape text for XML (also the characters XML 1.0 can't hold at all, which are dropped). */
export function xml(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * A DrawingML run's text (its a:t) as PowerPoint shows it: a line break written as _x000B_ (a vertical tab, which
 * XML can't hold, in the _xHHHH_ escape Office uses for such characters, ECMA-376 Part 1, 22.9.2.19 ST_Xstring) is
 * a line break, and _x005F_ before an escape is a typed underscore ("_x005F_x000B_" is the text "_x000B_"). Only
 * these two are decoded: what else PowerPoint decodes in a:t isn't known here.
 */
export function runTextOf(t: string): string {
  return t.includes('_x') ? t.replace(/_x005[Ff]_(?=x[0-9A-Fa-f]{4}_)|_x000[Bb]_/g, (m) => (m.toLowerCase() === '_x005f_' ? '_' : '\n')) : t;
}

/** A run's text for its a:t: as xml(), with an underscore before x and four hex digits and an underscore written _x005F_, so runTextOf gives the text back. */
export function runTextXml(s: string): string {
  return xml(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_'));
}

/**
 * An on/off setting as Office writes it: ST_OnOff (ECMA-376 Part 1, 22.9.2.7: "1", "true", "on", and
 * "0", "false", "off") or xsd:boolean ("1", "true", "0", "false"). A missing or unreadable value
 * gives `dflt`. Readers each compared with "1" and "true" their own way, and several missed "on"
 * (tests/single-entry-point.test.ts counts the raw comparisons, which may only go down).
 */
export function onOff(v: string | null | undefined, dflt = false): boolean {
  if (v === '1' || v === 'true' || v === 'on') return true;
  if (v === '0' || v === 'false' || v === 'off') return false;
  return dflt;
}

/** Escape text for an XML attribute: as xml(), with tabs and line breaks kept (a parser turns bare ones into spaces). */
export function xmlAttr(s: string): string {
  return xml(s).replace(/\t/g, '&#9;').replace(/\n/g, '&#10;').replace(/\r/g, '&#13;');
}

/** A colour as six hex digits for Office ("#1a2b3c" → "1A2B3C"); black when unreadable. */
export function hex6(color: string | undefined): string {
  if (!color) return '000000';
  const c = color.trim();
  // (an opacity after the six, #rrggbbaa, is left off)
  let m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(c);
  if (m) return m[1].toUpperCase();
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  // (rgb(), hsl() or a color name, read as CSS reads one (css-color.ts colorChannels): each part
  // 0 to 255, as CSS clamps one, so rgb(999, 0, 0) is red, not seven digits; one written in a way
  // CSS doesn't take, or a name of no color ("constructor"), is black)
  const k = colorChannels(c);
  return k ? k.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase() : '000000';
}

/**
 * The time each zip entry carries: 1 January 1980 in local time, as the zip format has it (made at
 * each save, so a change of time zone since, as in a test, can't put it in 1979, which zip can't hold).
 */
const zipDate = (): Date => new Date(1980, 0, 1);

/** A package being written: parts by path, and the relationships of each part. */
export class Package {
  private parts = new Map<string, Uint8Array>();
  /** Each part's path by its name as OPC compares names, without case (ECMA-376 part 2, 6.3.5). */
  private byKey = new Map<string, string>();
  /** The parts relationships were made from, by the same key (a part may be added after it is related from). */
  private relFrom = new Map<string, string>();
  private types = new Map<string, string>();
  private defaults = new Map<string, string>([['rels', 'application/vnd.openxmlformats-package.relationships+xml'], ['xml', 'application/xml']]);
  private rels = new Map<string, { id: string; type: string; target: string; external?: boolean }[]>();
  /** The ids each part's relationships have, and the first by type and target. */
  private relIndex = new WeakMap<object, { ids: Set<string>; byTarget: Map<string, string> }>();

  /** Add a part. `type` is its content type (left out for pictures, which go by extension). */
  add(path: string, data: string | Uint8Array, type?: string): void {
    // (a name that differs only in case is the same part: it is replaced, not added twice)
    const key = partKey(path);
    path = this.byKey.get(key) ?? this.relFrom.get(key) ?? path;
    this.byKey.set(key, path);
    this.parts.set(path, typeof data === 'string' ? strToU8(data) : data);
    if (type) this.types.set(path, type);
  }

  /** The content type for every part with this extension (pictures). */
  defaultType(ext: string, type: string): void {
    this.defaults.set(ext, type);
  }

  /**
   * Add a picture part placed by picture-parts.ts picturePart: typed by its extension's default
   * (Office's usual kinds), or by a type of its own (any other kind, which so can't retype other parts).
   */
  addPicture(path: string, data: Uint8Array, place: { ext: string; type: string; byDefault: boolean }): void {
    if (place.byDefault) {
      this.defaultType(place.ext, place.type);
      this.add(path, data);
    } else this.add(path, data, place.type);
  }

  /**
   * Relate `from` (a part path, or '' for the package) to `target`; returns the relationship id.
   * `keepId` is the id a part kept from a file read uses for it (its XML refers to it).
   */
  relate(from: string, type: string, target: string, external = false, keepId?: string): string {
    // (one relationships part for a part however its name's case is written)
    from = this.byKey.get(partKey(from)) ?? this.relFrom.get(partKey(from)) ?? from;
    this.relFrom.set(partKey(from), from);
    const list = this.rels.get(from) ?? [];
    this.rels.set(from, list);
    // the same target and type share one relationship
    // (found by an index: a sheet may have a link of its own in every row)
    let index = this.relIndex.get(list);
    if (!index) this.relIndex.set(list, (index = { ids: new Set(), byTarget: new Map() }));
    const goes = `${type}\n${target}`, same = keepId ? undefined : index.byTarget.get(goes);
    if (same !== undefined) return same;
    let id = keepId && !index.ids.has(keepId) ? keepId : `rId${list.length + 1}`;
    for (let n = list.length + 2; index.ids.has(id); n++) id = `rId${n}`;
    list.push({ id, type, target, external });
    index.ids.add(id);
    if (!index.byTarget.has(goes)) index.byTarget.set(goes, id);
    return id;
  }

  /** Where relationship `id` of part `from` goes (as it was related), or undefined. */
  targetOf(from: string, id: string): string | undefined {
    from = this.byKey.get(partKey(from)) ?? this.relFrom.get(partKey(from)) ?? from;
    return this.rels.get(from)?.find((r) => r.id === id)?.target;
  }

  has(path: string): boolean {
    return this.byKey.has(partKey(path));
  }

  /** The XML parts' text (for finding which fonts they use). */
  *xmlTexts(): Generator<string> {
    for (const [path, data] of this.parts) if (path.endsWith('.xml')) yield strFromU8(data);
  }

  /** The zip file. */
  build(): Uint8Array {
    const files: Record<string, Uint8Array> = {};
    const ct = [`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`, `<Types xmlns="${NS.ct}">`];
    // a default type only for the extensions parts use, as Office writes them (rels and xml always)
    const used = new Set(['rels', 'xml']);
    for (const path of this.parts.keys()) if (!this.types.has(path)) used.add(/\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '');
    for (const [ext, type] of this.defaults) if (used.has(ext.toLowerCase())) ct.push(`<Default Extension="${xml(ext)}" ContentType="${xml(type)}"/>`);
    for (const [path, type] of this.types) ct.push(`<Override PartName="/${xml(path)}" ContentType="${xml(type)}"/>`);
    ct.push('</Types>');
    files['[Content_Types].xml'] = strToU8(ct.join(''));
    for (const [from, list] of this.rels) {
      const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
      const name = from ? `${dir}_rels/${from.slice(dir.length)}.rels` : '_rels/.rels';
      const out = [`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`, `<Relationships xmlns="${NS.rels}">`];
      for (const r of list) {
        out.push(`<Relationship Id="${xml(r.id)}" Type="${xml(r.type)}" Target="${xml(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`);
      }
      out.push('</Relationships>');
      files[name] = strToU8(out.join(''));
    }
    for (const [path, data] of this.parts) {
      // pictures are compressed already
      files[path] = data;
    }
    // (each entry dated 1 January 1980, as Office dates them, not when it was saved: the same file
    // saves the same bytes, which a workbook kept inside another, a chart's data, needs)
    const opts: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {};
    const mtime = zipDate();
    for (const [name, data] of Object.entries(files)) {
      // the zip library tells files from folders by their type, so bytes made elsewhere (a
      // text encoder in another window) are copied into this one's
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      opts[name] = [bytes, { level: /\.(png|jpe?g|gif|webp)$/i.test(name) ? 0 : 6, mtime }];
    }
    return zipSync(opts);
  }
}

/** Where a relationship from `from` points, as a path in the package ("../media/a.png" from "ppt/slides/slide1.xml"). */
/**
 * Pictures already put in a package, so the same picture used on many slides or pages is
 * stored once (each use still gets its own relationship to it).
 */
export class MediaFiles {
  private seen = new Map<string, { path: string; bytes: Uint8Array }[]>();

  /** The path the same bytes were stored at, or null. */
  find(bytes: Uint8Array, ext: string): string | null {
    for (const m of this.seen.get(MediaFiles.key(bytes, ext)) ?? []) if (sameBytes(m.bytes, bytes)) return m.path;
    return null;
  }

  note(bytes: Uint8Array, ext: string, path: string): void {
    const k = MediaFiles.key(bytes, ext);
    const list = this.seen.get(k) ?? [];
    list.push({ path, bytes });
    this.seen.set(k, list);
  }

  private static key(bytes: Uint8Array, ext: string): string {
    // a match is checked byte by byte
    return `${ext}|${bytesHash(bytes)}`;
  }
}

/** A short fingerprint of some bytes: their length and FNV-1a hash (quick, not for security). */
export function bytesHash(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193);
  return `${bytes.length}|${h >>> 0}`;
}

/** Whether two runs of bytes are the same. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function resolvePath(from: string, target: string): string {
  // some writers give a target with Windows backslashes (media\image1.png)
  target = target.replace(/\\/g, '/');
  // (a target from the package root, "/xl/../media/a.png", has its . and .. taken out too: ECMA-376
  // Part 2 §9.3.4 resolves a relative reference against the source part, and an absolute one
  // is a part name with no dot segments, so one is settled here)
  const root = target.startsWith('/');
  const parts = root ? [] : from.split('/');
  if (!root) parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/** Thrown when an Office or OpenDocument file can't be read, with a reason to show as it is. */
export class PackageError extends Error {}

/** Thrown for an Office or OpenDocument file whose parts would unpack to too much. */
export class ZipTooBigError extends PackageError {}

const MB = 1024 * 1024;
/** The most one part of an Office or OpenDocument file may unpack to, and all its parts together. */
const MAX_PART = 256 * MB, MAX_UNPACKED = 1024 * MB;

/**
 * The most bytes a zip entry unpacks to, as fflate unpacks it: a stored entry (method 0) is copied
 * at its packed size whatever its listed unpacked size says, and a deflated one into a buffer of its
 * listed unpacked size. Many listed entries can point at the same stored data, so the listed
 * unpacked size alone can be 0 for each of many large copies.
 */
export function zipEntryBytes(f: { size: number; originalSize: number }): number {
  return Math.max(f.size, f.originalSize);
}

export const PASSWORD_NOTE = 'This file is protected with a password. Open it in Word, Excel or PowerPoint, take the password off, and save it again.';

/** How much of an Excel file's stream is looked at for its FILEPASS record. */
const BIFF_LOOK = 64 * 1024;

/**
 * Is this an OpenDocument file of any kind saved with a password, whatever its name says? Its first file, `mimetype`, names
 * OpenDocument, and its manifest gives encryption data (ODF 1.3 Part 2, 4.8 encryption-data); only the manifest is unpacked.
 */
export function odfWithPassword(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return false;
  // (the first entry's media type, found past its name and any extra field; a file whose `mimetype` is not its first
  // entry, as a zip program may rewrite it, has it looked up by name below)
  const first = odfMimetype(bytes);
  if (first !== null && !first.startsWith('application/vnd.oasis.opendocument.')) return false;
  try {
    // (a manifest is a few kilobytes: one stated as more than 4 MB is not unpacked, nor a `mimetype` of more than 1 KB;
    // and only the first one listed of each, as a damaged zip can list the same name many times)
    let manifests = 0, mimetypes = 0;
    const files = unzipSync(bytes, { filter: (f) => {
      if (f.name === 'META-INF/manifest.xml') return ++manifests === 1 && zipEntryBytes(f) < 4 * MB;
      return f.name === 'mimetype' && first === null && ++mimetypes === 1 && zipEntryBytes(f) < 1024;
    } });
    if (first === null && !(files.mimetype && strFromU8(files.mimetype).startsWith('application/vnd.oasis.opendocument.'))) return false;
    const encrypted = (m: Uint8Array | undefined): boolean => !!m && strFromU8(m).includes('encryption-data');
    if (encrypted(files['META-INF/manifest.xml'])) return true;
    if (manifests < 2) return false;
    // (or the last one, which a reader that unpacks them all is left with: never all of a hostile zip's)
    let at = 0;
    return encrypted(unzipSync(bytes, { filter: (f) => f.name === 'META-INF/manifest.xml' && ++at === manifests && zipEntryBytes(f) < 4 * MB })['META-INF/manifest.xml']);
  } catch { return false; /* a damaged zip: its own reader says so */ }
}

/** What a file saved with a password to open is, by its markers: a new Office file ('ooxml'), a legacy Word file ('doc') or a legacy Excel file ('xls'); null when it is none. Only the start of the streams that hold the markers is read. */
export function passwordKind(bytes: Uint8Array): 'ooxml' | 'doc' | 'xls' | null {
  if (!isCfb(bytes)) return null;
  try {
    const s = cfbPeek(bytes, { WordDocument: 512, Workbook: BIFF_LOOK, Book: BIFF_LOOK });
    if (s.has('EncryptedPackage')) return 'ooxml';
    // (a Word file's FIB: its magic number, and fEncrypted among the flags at 0x0A; [MS-DOC] 2.5.1)
    // (Word 6 and Word 95 write the FIB with the magic number 0xA5DC, Word 97 and later 0xA5EC, the flags in the same place)
    const wd = s.get('WordDocument');
    if (wd && wd.length >= 12 && (wd[0] === 0xec || wd[0] === 0xdc) && wd[1] === 0xa5 && (wd[0x0b] & 0x01)) return 'doc';
    // (an Excel file's globals begin with a BOF and have a FILEPASS record when encrypted; [MS-XLS] 2.4.117)
    const wb = s.get('Workbook') ?? s.get('Book');
    if (wb && wb.length >= 4 && wb[0] === 0x09 && wb[1] === 0x08) {
      // (the records are walked as far as the part of the stream read: a FILEPASS follows the globals' first records, but a file can have many before it)
      for (let at = 0; at + 4 <= wb.length; ) {
        const id = wb[at] | (wb[at + 1] << 8);
        if (id === 0x002f) return 'xls';
        if (id === 0x000a) break;
        at += 4 + (wb[at + 2] | (wb[at + 3] << 8));
      }
    }
    return null;
  } catch { return null; /* a damaged compound file */ }
}

/** What the files embedded in another may still take together: the bytes they unpack to, and the letters of XML read in them. */
export interface EmbeddedRoom { unpacked: number; xml: number }

/** Whether a part starts as XML does, whatever its name: with "<", after a byte order mark or blanks. */
function startsAsXml(b: Uint8Array): boolean {
  // (a small zip can hold hundreds of megabytes of blanks: where the first "<" is, if there is one, is looked for only after a few of them, all at once)
  const few = Math.min(b.length, 64);
  let i = 0;
  while (i < few && BEFORE_XML[b[i]]) i++;
  if (i < few || few === b.length) return b[i] === 0x3c;
  const at = b.indexOf(0x3c, few);
  while (i < at && BEFORE_XML[b[i]]) i++;
  return at >= 0 && i === at;
}
/** The bytes that may stand before the "<" of XML. */
const BEFORE_XML = new Uint8Array(256);
for (const c of [0xef, 0xbb, 0xbf, 0xff, 0xfe, 0, 9, 10, 13, 32]) BEFORE_XML[c] = 1;

/**
 * Unpack an Office or OpenDocument file (a zip). A small hostile or damaged zip can hold parts that
 * unpack to gigabytes, so the sizes in the zip's own list of contents are checked first, and a
 * file over the limits is refused before anything is unpacked (no part is unpacked past its listed size).
 * `room`: for a file embedded in another, what is left for all of those together.
 */
export function unzipPackage(bytes: Uint8Array, room?: EmbeddedRoom): Record<string, Uint8Array> {
  // Office saves a file with a password to open as a compound file holding the encrypted zip
  // ([MS-OFFCRYPTO]: streams EncryptionInfo and EncryptedPackage)
  // (a legacy Word or Excel file with a password, whatever its name says, is a compound file too: no zip inside)
  if (passwordKind(bytes) !== null) throw new PackageError(PASSWORD_NOTE);
  let total = 0, largest = 0;
  try {
    unzipSync(bytes, { filter: (f) => { const n = zipEntryBytes(f); total += n; largest = Math.max(largest, n); return false; } });
  } catch {
    throw new Error('This file is damaged, or it is not an Office file (its contents can\'t be unpacked).');
  }
  if (largest > MAX_PART || total > MAX_UNPACKED) {
    const what = largest > MAX_PART ? `one of its parts unpacks to ${Math.round(largest / MB)} MB (at most ${MAX_PART / MB} MB is read)` : `it unpacks to ${Math.round(total / MB)} MB (at most ${MAX_UNPACKED / MB} MB is read)`;
    throw new ZipTooBigError(`This file is too big to open: ${what}. It may be damaged.`);
  }
  if (room) {
    if (total > room.unpacked) throw new ZipTooBigError('The files embedded in this one are too big to open.');
    room.unpacked -= total;
  }
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This file is damaged, or it is not an Office file (its contents can\'t be unpacked).');
  }
  // (its XML is what takes long to read; counted here, all of it, so that a file is read whole or not at all)
  if (room) {
    const xml = Object.values(files).reduce((n, f) => n + (startsAsXml(f) ? f.length : 0), 0);
    if (xml > room.xml) throw new ZipTooBigError('The files embedded in this one are too big to open.');
    room.xml -= xml;
  }
  return files;
}

/** A part name as OPC compares names: ASCII letters without case (ECMA-376 Part 2 §6.3.5). */
export const asciiLower = (p: string): string => p.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** A part name as compared with another: ECMA-376 Part 2 §6.2.2.3 makes part names equal when they
 * differ only in ASCII case, and a target may be written as an IRI (é) or a URI (%C3%A9). */
export function partKey(path: string): string {
  // (an escaped / or \\ is not a segment break, §6.2.2.2: a%2Fb.png and a/b.png are two parts, so those stay escaped)
  return path.split(/(%2f|%5c)/i).map((seg, i) => {
    if (i % 2) return seg.toLowerCase();
    try { return asciiLower(decodeURIComponent(seg)); } catch { return asciiLower(seg); }
  }).join('');
}

/** A part's text: UTF-8, or UTF-16 when it starts with a byte order mark (Office reads both,
 * ECMA-376 Part 2 §6.2.5), with a UTF-16 declaration then made UTF-8, as the text is kept as it is
 * in a part saved again (which is UTF-8). */
export function partText(b: Uint8Array): string {
  if (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) {
    const t = new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(b);
    return t.replace(/^(<\?xml[^>]*?encoding\s*=\s*["'])utf-16(?:le|be)?(["'])/i, '$1UTF-8$2');
  }
  return strFromU8(b);
}

/** Where Strict Open XML's names live (after http://). */
const STRICT_HOST = 'purl.oclc.org/ooxml/';

/**
 * A Strict Office Open XML part's text with its namespaces and relationship types made the usual
 * (Transitional) ones, so the readers find their elements. Office saves Strict files (Excel's "Strict
 * Open XML Spreadsheet", Word's and PowerPoint's Strict options) under http://purl.oclc.org/ooxml/
 * (ECMA-376 Part 1 Annex A); the elements are mostly the same. Values Strict writes differently,
 * such as percentages ("50%" for 50000) in DrawingML, are not changed here.
 */
export function fromStrict(text: string): string {
  if (!text.includes(STRICT_HOST)) return text;
  const out: string[] = [];
  // only the markup is changed, never text between tags, a comment or CDATA: a cell or a hyperlink
  // that holds one of these addresses as its own words keeps them (and so does a relationship's
  // Target, where the address is a real link); namespace declarations, relationship types and
  // attributes that are wholly a Strict address (graphicData's uri) are where Strict writes its own
  // (a string scan with indexOf, not a pattern built from the text: the maintainer; only a tag that holds
  // an address is cut out and rewritten, so a part of millions of tags is scanned in one pass)
  let copied = 0, at = 0;
  // (where the next quote of each kind and the next address are, found again only once passed: no search repeats)
  let dq = -2, sq = -2, url = -2;
  for (let guard = 0; at < text.length && guard <= text.length; guard++) {
    const lt = text.indexOf('<', at);
    if (lt < 0) break;
    let end: number;
    let markup = false;
    if (text.startsWith('<!--', lt)) { end = text.indexOf('-->', lt + 4); end = end < 0 ? text.length : end + 3; }
    else if (text.startsWith('<![CDATA[', lt)) { end = text.indexOf(']]>', lt + 9); end = end < 0 ? text.length : end + 3; }
    else if (text.startsWith('<?', lt) || text.startsWith('<!', lt)) { end = text.indexOf('>', lt + 2); end = end < 0 ? text.length : end + 1; }
    else {
      markup = true;
      // the end of the tag, past quoted values
      let i = lt + 1;
      end = text.length;
      for (let hop = 0; hop <= text.length; hop++) {
        const gt = text.indexOf('>', i);
        if (gt < 0) break;
        if (dq !== -1 && dq < i) dq = text.indexOf('"', i);
        if (sq !== -1 && sq < i) sq = text.indexOf("'", i);
        const q = dq < 0 ? sq : sq < 0 ? dq : dq < sq ? dq : sq;
        if (q < 0 || q > gt) { end = gt + 1; break; }
        const close = text.indexOf(text[q], q + 1);
        if (close < 0) break;
        i = close + 1;
      }
    }
    if (markup) {
      if (url !== -1 && url < lt) url = text.indexOf(STRICT_HOST, lt);
      if (url >= 0 && url < end) {
        const was = text.slice(lt, end), now = strictTag(was);
        if (now !== was) { out.push(text.slice(copied, lt), now); copied = end; }
      }
    }
    at = end;
  }
  out.push(text.slice(copied));
  return out.join('');
}

/** The Strict names in one tag's xmlns declarations, relationship Type and attributes that are wholly a Strict address, made Transitional. */
function strictTag(tag: string): string {
  return tag.replace(/(\s)([\w.:-]+)(\s*=\s*)("[^"]*"|'[^']*')/g, (all, sp: string, name: string, eq: string, value: string) => {
    if (name === 'xmlns' || name.startsWith('xmlns:') || name === 'Type') return sp + name + eq + strictNames(value);
    // (an address as the whole value, such as graphicData's uri; a link's Target stays as it is)
    const inner = value.slice(1, -1);
    if (name !== 'Target' && inner.startsWith(`http://${STRICT_HOST}`) && !inner.includes(' ')) return sp + name + eq + strictNames(value);
    return all;
  });
}

function strictNames(text: string): string {
  return text.replace(/http:\/\/purl\.oclc\.org\/ooxml\/(?:officeDocument\/(\w+)(\/\w+)?|(drawingml|wordprocessingml|presentationml|spreadsheetml|schemaLibrary)\/(\w+))/g,
    (_all, doc?: string, rel?: string, family?: string, name?: string) => {
      const rename = (n: string) => (n === 'extendedProperties' ? 'extended-properties' : n === 'customProperties' ? 'custom-properties' : n);
      if (doc) return `http://schemas.openxmlformats.org/officeDocument/2006/${rename(doc)}${rel ? `/${rename(rel.slice(1))}` : ''}`;
      return `http://schemas.openxmlformats.org/${family}/2006/${name}`;
    });
}

/** A package being read. */
export class PackageReader {
  private files: Record<string, Uint8Array>;
  private byKey: Map<string, string> | null = null;
  private relCache = new Map<string, Map<string, { type: string; target: string; external: boolean }>>();
  /** What was wrong with those that can't be read. */
  private relFaults = new Map<string, unknown>();

  constructor(bytes: Uint8Array, room?: EmbeddedRoom) {
    // (an OpenDocument file with a password, renamed .pptx say: said so here, for every command that reads an Office file)
    if (odfWithPassword(bytes)) throw new PackageError(ODF_PASSWORD_NOTE);
    this.files = unzipPackage(bytes, room);
  }

  /** The zip entry of a part: its own name, else one equal to it ignoring case and percent-encoding. */
  private entry(path: string): string | undefined {
    if (Object.prototype.hasOwnProperty.call(this.files, path)) return path;
    if (!this.byKey) {
      this.byKey = new Map();
      for (const name of Object.keys(this.files)) if (!this.byKey.has(partKey(name))) this.byKey.set(partKey(name), name);
    }
    return this.byKey.get(partKey(path));
  }

  has(path: string): boolean {
    return this.entry(path) !== undefined;
  }

  /** Leave a part out of the package (a damaged optional one), so it reads as not there. */
  drop(path: string): void {
    const name = this.entry(path);
    if (name === undefined) return;
    delete this.files[name];
    this.byKey = null;
    // (damaged relationships taken out read as none)
    this.relFaults.clear();
  }

  /** Every part's path. */
  names(): string[] {
    return Object.keys(this.files);
  }

  bytes(path: string): Uint8Array | null {
    const name = this.entry(path);
    return name === undefined ? null : this.files[name];
  }

  text(path: string): string | null {
    const b = this.bytes(path);
    return b ? fromStrict(partText(b)) : null;
  }

  xml(path: string): Document | null {
    const t = this.text(path);
    if (t === null) return null;
    // (its DOCTYPE cut out, as for OpenDocument parts: entities it declares are never expanded;
    // coordinators #805)
    const text = withoutDoctype(t);
    // (a part nested very deep is refused before it is parsed: partNestingLimit(), MAX_PART_NESTING in the app)
    if (nestedDeeperThan(text, partNestingLimit())) throw partTooDeep(path);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new PartRefused(`${path} is not readable XML`);
    return doc;
  }

  /** Take a part's relationships, whose own list is damaged, to be these: each a type and the part, those that are in the file. */
  relsAre(from: string, parts: readonly (readonly [type: string, target: string])[]): void {
    this.relFaults.delete(from);
    // (ids that no text of a file names, so a link or a picture isn't taken for one of them)
    this.relCache.set(from, new Map(parts.filter(([, target]) => this.has(target)).map(([type, target], k) => [`(found ${k + 1})`, { type, target: this.named(target), external: false }])));
  }

  /** The relationships of a part, by id, with targets as package paths. */
  rels(from: string): Map<string, { type: string; target: string; external: boolean }> {
    let m = this.relCache.get(from);
    if (m) return m;
    // (a damaged one is parsed once too, however many places ask for it)
    if (this.relFaults.has(from)) throw this.relFaults.get(from);
    m = new Map();
    const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/') + 1) : '';
    let doc: Document | null;
    try {
      doc = this.xml(from ? `${dir}_rels/${from.slice(dir.length)}.rels` : '_rels/.rels');
    } catch (e) {
      this.relFaults.set(from, e);
      throw e;
    }
    if (doc) {
      // (the elements gone through one after another: the command line's page takes a time for a list of n of them that grows with n × n)
      for (const r of kids(doc.documentElement, 'Relationship')) {
        if (r.namespaceURI !== NS.rels) continue;
        const external = r.getAttribute('TargetMode') === 'External';
        const target = r.getAttribute('Target') ?? '';
        m.set(r.getAttribute('Id') ?? '', { type: r.getAttribute('Type') ?? '', target: external ? target : this.named(resolvePath(from || 'x', target)), external });
      }
    }
    this.relCache.set(from, m);
    return m;
  }

  /** A part's own name in the file, however a relationship spells it, so what is kept by name is kept once; one that isn't there as it is given. */
  private named(path: string): string {
    return this.entry(path) ?? path;
  }

  private hashes = new Map<string, string>();

  /** A part's print (bytesHash), worked out once however many places ask; null for one that isn't there. */
  hash(path: string): string | null {
    let h = this.hashes.get(path);
    if (h === undefined) {
      const b = this.bytes(path);
      if (!b) return null;
      this.hashes.set(path, (h = bytesHash(b)));
    }
    return h;
  }

  /** Was the list of the parts' types found damaged, or not there? */
  typesDamaged = false;
  /** Was it there but nested too deep to be read? */
  typesDeep = false;
  /** Whether the list of the parts' types can be read, for a reader that asks it for few parts or none. */
  typesSound(): boolean {
    this.contentType('');
    return !this.typesDamaged;
  }
  private types: { overrides: Map<string, string>; defaults: Map<string, string> } | null = null;

  /** A part's content type, from [Content_Types].xml (its own entry, else its extension's); null when none is given. */
  contentType(path: string): string | null {
    if (!this.types) {
      let doc: Document | null = null;
      // (damaged, or nested too deep and so never parsed: no part's type is known)
      try { doc = this.xml('[Content_Types].xml'); } catch (e) { this.typesDeep = e instanceof PartTooDeep; }
      this.typesDamaged = !doc;
      this.types = { overrides: new Map(), defaults: new Map() };
      for (const el of Array.from(doc?.documentElement.children ?? [])) {
        const type = el.getAttribute('ContentType') ?? '';
        if (el.localName === 'Override') this.types.overrides.set(partKey((el.getAttribute('PartName') ?? '').replace(/^\//, '')), type);
        else if (el.localName === 'Default') this.types.defaults.set((el.getAttribute('Extension') ?? '').toLowerCase(), type);
      }
    }
    const ext = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
    return this.types.overrides.get(partKey(path)) ?? this.types.defaults.get(ext) ?? null;
  }

  /** The part the first relationship of a type leads to from a part, not one to something outside the file. */
  relOfType(from: string, type: string): string | null {
    for (const r of this.rels(from).values()) if (r.type === type && !r.external) return r.target;
    return null;
  }
}

// ---------------------------------------------------------------- small DOM helpers

/** Child elements with a local name (any namespace). */
export function kids(el: Element | null | undefined, name?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) if (!name || c.localName === name) out.push(c);
  return out;
}

/** A formula's or reference's text in a file, without a leading = (Excel writes none; some other programs do: ECMA-376 part 1, 18.3.1.40). */
export const bareFormula = (text: string | null | undefined): string => (text ?? '').replace(/^\s*=/, '');

/** The first child element with a local name, following a path of names. */
export function kid(el: Element | null | undefined, ...path: string[]): Element | null {
  let cur: Element | null = el ?? null;
  for (const name of path) {
    if (!cur) return null;
    let next: Element | null = null;
    for (let c = cur.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) { next = c; break; }
    cur = next;
  }
  return cur;
}

/** An attribute in the relationships namespace (r:id, r:embed). */
export function rAttr(el: Element | null | undefined, name: string): string | null {
  return el?.getAttributeNS(NS.r, name) ?? null;
}

/**
 * Does a zip file have an entry with this name? Read from the zip's own list of contents (found
 * through the end-of-directory record), so a zip stored inside it, such as the workbook Word keeps
 * beside a chart, does not count.
 */
export function zipHas(bytes: Uint8Array, entry: string): boolean {
  const want = new TextEncoder().encode(entry);
  const u16 = (i: number) => bytes[i] | (bytes[i + 1] << 8);
  const u32 = (i: number) => (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) { end = i; break; }
  }
  if (end < 0) return false;
  let at = u32(end + 16);
  const count = u16(end + 10);
  // budget: each entry takes 46 bytes or more of the file
  for (let k = 0; k < count && at + 46 <= bytes.length; k++) {
    if (u32(at) !== 0x02014b50) return false;
    const n = u16(at + 28);
    if (n === want.length) {
      let same = true;
      // budget: n is the wanted name's own length here
      for (let j = 0; j < n && same; j++) if (bytes[at + 46 + j] !== want[j]) same = false;
      if (same) return true;
    }
    at += 46 + n + u16(at + 30) + u16(at + 32);
  }
  return false;
}

/**
 * Whether a description is one made for a structure (structureAltText), not a person's alt text: the whole of it, as one with words
 * added in Word or PowerPoint is a person's. (Files of before the stereo groups were said in words can have them as a CXSMILES does.)
 */
export const isMadeAlt = (t: string): boolean => /^\s*(?:$|Chemical structure (?:\(SMILES\): [^\s;,]*[^\s.,;](?: \|[^|]*\|)?(?:, (?:with some stereocenters racemic or relative|racemic|relative configuration))?(?:, (?:(?:with )?a polymer with each repeat unit written once|(?:including a )?polymer \(each repeat unit written once\)))?|or scheme)\s*$)/.test(t);
/**
 * Alt text for a picture of structures: their SMILES, so screen readers, search and other
 * programs can get the chemistry back. A CXSMILES's and/or stereo groups (|&1:1|, a racemate) are
 * said in words after the plain SMILES, so a screen reader doesn't read out bars and colons:
 * "racemic" or "relative configuration" when one group holds every stereocenter, otherwise
 * "with some stereocenters racemic or relative". A polymer's repeat groups (|Sg:n:1,2:n:ht|) are said too:
 * the plain SMILES has each unit once, and would be read as a small molecule ("including a polymer" beside other species).
 */
export function structureAltText(smiles: string | null): string {
  if (!smiles) return 'Chemical structure or scheme';
  const bar = smiles.indexOf(' |');
  if (bar < 0) return `Chemical structure (SMILES): ${smiles}`;
  const groups = cxStereoGroups(smiles);
  const kinds = new Set(groups.map((g) => g.kind));
  // ("racemic" or "relative configuration" only when one group holds every centre: two groups, or a
  // centre left out, is not one racemate)
  const whole = groups.length === 1 && stereoAtoms(smiles).every((i) => groups[0].atoms.includes(i));
  const words = !kinds.has('o') && !kinds.has('&') ? ''
    : !whole ? 'with some stereocenters racemic or relative'
    : kinds.has('&') ? 'racemic' : 'relative configuration';
  const units = /[|,]Sg:n:/.test(smiles.slice(bar)) ? `, ${smiles.slice(0, bar).includes('.') ? 'including a polymer' : 'polymer'} (each repeat unit written once)` : '';
  return `Chemical structure (SMILES): ${smiles.slice(0, bar)}${words ? `, ${words}` : ''}${units}`;
}

/** A text size (points) as PowerPoint and Excel take one in a drawing: hundredths of a point from 100 to 400000 (ST_TextFontSize, ECMA-376 Part 1, 20.1.10.68), 18 pt where it is no number. */
export const szOf = (pt: number): number => (Number.isFinite(pt) ? Math.max(100, Math.min(400_000, Math.round(pt * 100))) : 1800);
