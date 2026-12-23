// Another program's file kept whole inside a document (Insert > Document > Object, or an object in a Word
// file), as Word keeps it: an Office file as a part of its own (Excel.Sheet.12 and the like),
// anything else wrapped in an OLE package (a compound file holding the file, which Windows opens
// in the file's own program when the object is double-clicked). Written from Microsoft's
// published descriptions ([MS-CFB], [MS-OLEDS]) and the Office Open XML standard.

import { trimEndChars } from '../text/space-runs';
import { cfbAllStreams, cfbClass, cfbStreams, isCfb, writeCfb } from './cfb';
import { isCdx } from './cdx';
import { zipHas } from './ooxml';
import { dataUrl, fromDataUrl } from '../render/images';
import type { Embedded } from '../document/document';
import { pushAll } from './min-max';

export type { Embedded };

const OCTET = 'application/octet-stream';
/** The relationship types from the document to an embedded object's part. */
export const OLE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject';
export const PACKAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';
/** The content type of an OLE object's part (embeddings/oleObject1.bin). */
export const OLE_TYPE = 'application/vnd.openxmlformats-officedocument.oleObject';

/**
 * A table looked up by a name from a file (an extension, a program's name, a class id): with no
 * prototype, so "constructor" or "toString" finds nothing.
 */
const fileKeyed = <T>(o: Record<string, T>): Record<string, T> => Object.assign(Object.create(null) as Record<string, T>, o);

/** Office files Word embeds as parts of their own: their program's name for them, Word's name for the part, and the content type. */
const OFFICE: Record<string, { prog: string; part: string; type: string; kind: string }> = fileKeyed({
  xlsx: { prog: 'Excel.Sheet.12', part: 'Microsoft_Excel_Worksheet', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'Excel worksheet' },
  xlsm: { prog: 'Excel.SheetMacroEnabled.12', part: 'Microsoft_Excel_Macro-Enabled_Worksheet', type: 'application/vnd.ms-excel.sheet.macroEnabled.12', kind: 'Excel worksheet' },
  docx: { prog: 'Word.Document.12', part: 'Microsoft_Word_Document', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'Word document' },
  docm: { prog: 'Word.DocumentMacroEnabled.12', part: 'Microsoft_Word_Macro-Enabled_Document', type: 'application/vnd.ms-word.document.macroEnabled.12', kind: 'Word document' },
  pptx: { prog: 'PowerPoint.Show.12', part: 'Microsoft_PowerPoint_Presentation', type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'PowerPoint presentation' },
  pptm: { prog: 'PowerPoint.ShowMacroEnabled.12', part: 'Microsoft_PowerPoint_Macro-Enabled_Presentation', type: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12', kind: 'PowerPoint presentation' },
});
/** Older Office objects whose whole compound file is the program's own file (an .xls, .doc or .ppt). */
const BINARY: Record<string, string> = fileKeyed({ 'Excel.Sheet.8': 'xls', 'Excel.Sheet.5': 'xls', 'Word.Document.8': 'doc', 'Word.Document.6': 'doc', 'PowerPoint.Show.8': 'ppt' });
/** Class ids of common objects, for compound files that don't name their program. */
const CLASSES: Record<string, string> = fileKeyed({
  '{0003000C-0000-0000-C000-000000000046}': 'Package',
  '{00020830-0000-0000-C000-000000000046}': 'Excel.Sheet.12',
  '{00020820-0000-0000-C000-000000000046}': 'Excel.Sheet.8',
  '{F4754C9B-64F5-4B40-8AF4-679732AC0607}': 'Word.Document.12',
  '{00020906-0000-0000-C000-000000000046}': 'Word.Document.8',
  '{CF4F55F4-8F87-4D47-80BB-5808164BB3F8}': 'PowerPoint.Show.12',
  '{64818D10-4F9B-11CF-86EA-00AA00B929E8}': 'PowerPoint.Show.8',
});
const PACKAGE_CLASS = '{0003000C-0000-0000-C000-000000000046}';

/** The extension of a file name, in lower case ("" if none). */
function extOf(name: string): string {
  const m = /\.([^.\\/]+)$/.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** A file to embed: an Office file as Word embeds it, anything else in an OLE package. */
export function embedFile(name: string, bytes: Uint8Array, icon = false): Embedded {
  const ext = extOf(name);
  const office = OFFICE[ext];
  const base: Embedded = office
    ? { prog: office.prog, part: 'package', ext, data: dataUrl(bytes, office.type), name }
    : { prog: 'Package', part: 'ole', ext: 'bin', data: dataUrl(packageObject(name, bytes), OCTET), name };
  return icon ? { ...base, icon: true } : base;
}

/**
 * An object as found in a Word or PowerPoint file: its part's bytes, extension and relationship type. `read` keeps what
 * each part of the file holds, so an object shown in many places is one piece of data and not one each.
 */
export function readEmbedded(prog: string, bytes: Uint8Array, path: string, relType: string, icon: boolean, read?: Map<string, Embedded>): Embedded {
  const ext = extOf(path) || 'bin';
  const pkg = /\/package$/.test(relType), key = `${pkg}|${path}`;
  let held = read?.get(key);
  if (!held) {
    held = { prog: (pkg ? OFFICE[ext]?.prog : progIdOf(bytes)) ?? '', part: pkg ? 'package' : 'ole', ext, data: dataUrl(bytes, pkg ? OFFICE[ext]?.type ?? OCTET : OCTET) };
    const inside = pkg ? null : fileInside({ ...held, prog: 'Package' });
    if (inside) held.name = inside.name;
    read?.set(key, held);
  }
  const { name, ...rest } = held, e: Embedded = { ...rest, prog: prog || held.prog };
  if (name !== undefined && e.prog === 'Package') e.name = name;
  return icon ? { ...e, icon: true } : e;
}

/** Whether an object is ChemDraw's (by the program name Word keeps with it). */
export function isChemDraw(e: Pick<Embedded, 'prog'> | string): boolean {
  return /^ChemDraw/i.test(typeof e === 'string' ? e : e.prog);
}

/** The CDX drawing inside a ChemDraw object's part (the CDX itself, or a compound file holding it); null when there is none. */
export function chemdrawCdx(bin: Uint8Array): Uint8Array | null {
  try {
    if (isCdx(bin)) return bin;
    if (!isCfb(bin)) return null;
    // (a CDX stream wherever it is kept; otherwise the top folder's CONTENTS)
    return [...cfbAllStreams(bin).values()].find(isCdx) ?? cfbStreams(bin).get('CONTENTS') ?? null;
  } catch {
    return null;
  }
}

/** The part to write in a Word file: its bytes, the relationship type and content type. */
export function embeddedPart(e: Embedded): { bytes: Uint8Array; ext: string; rel: string; type: string; base: string } {
  const bytes = fromDataUrl(e.data).bytes;
  // (the extension goes into the part's name in the zip: only a short plain one, whatever pasted or
  // damaged data says, so it can't add folders or characters a part name may not have)
  const ext = safeExt(e.ext);
  if (e.part === 'package') {
    const office = OFFICE[ext];
    return { bytes, ext: ext || 'bin', rel: PACKAGE_REL, type: office?.type ?? OCTET, base: office?.part ?? 'Package' };
  }
  return { bytes, ext: ext || 'bin', rel: OLE_REL, type: OLE_TYPE, base: 'oleObject' };
}

/** The most bytes of a saved file that may be copies of objects it has already. */
const MOST_COPIED = 50_000_000;

/**
 * The parts one save has written for embedded objects. Each place an object is shown gets a part of its own, as Office
 * gives it, so opening one there changes no other; once the copies come to MOST_COPIED, the places after share a part.
 */
export class WrittenObjects {
  private made = new Map<string, Map<string, { part: ReturnType<typeof embeddedPart>; path?: string }>>();
  private copied = 0;

  /** An object's part, its bytes read once, and the path of one already written that this place is to share (else null: `wrote` is told where it went). */
  of(e: Embedded): { part: ReturnType<typeof embeddedPart>; share: string | null; wrote: (path: string) => void } {
    let same = this.made.get(e.data);
    if (!same) this.made.set(e.data, (same = new Map()));
    const kind = `${e.part}|${e.ext}`;
    let had = same.get(kind);
    if (!had) same.set(kind, (had = { part: embeddedPart(e) }));
    const it = had;
    if (it.path !== undefined && this.copied + it.part.bytes.length > MOST_COPIED) return { part: it.part, share: it.path, wrote: () => undefined };
    return { part: it.part, share: null, wrote: (path) => { if (it.path === undefined) it.path = path; else this.copied += it.part.bytes.length; } };
  }
}

/** An embedded object's extension when it is a short plain one (letters and digits), else ''. */
export const safeExt = (ext: unknown): string => (typeof ext === 'string' && /^[A-Za-z0-9]{1,10}$/.test(ext) ? ext : '');

/** What kind of thing it is, for menus and messages ("Excel worksheet", "PDF file"). */
export function objectKind(e: Embedded): string {
  if (e.part === 'package') return OFFICE[e.ext]?.kind ?? 'Office file';
  const f = fileInside(e);
  const ext = f ? extOf(f.name) : '';
  if (ext && OFFICE[ext]) return OFFICE[ext].kind;
  if (ext) return `${ext.toUpperCase()} file`;
  return e.prog || 'object';
}

/**
 * The file inside an object, to open in its own program: an Office part as it is, the file in
 * an OLE package, an Office file in an object's "Package" stream, an older Office object's own
 * file, or a file of a kind we know in one of its streams (a PDF in Acrobat's). Null when the
 * object holds nothing we can take out (Word still opens it).
 */
export function fileInside(e: Embedded): { name: string; bytes: Uint8Array } | null {
  let bytes: Uint8Array;
  try { bytes = fromDataUrl(e.data).bytes; } catch { return null; }
  const stem = (e.name ?? '').replace(/\.[^.\\/]+$/, '') || 'Embedded ' + (OFFICE[e.ext]?.kind ?? 'object');
  if (e.part === 'package') return { name: `${stem}.${safeExt(e.ext) || 'bin'}`, bytes };
  if (!isCfb(bytes)) return null;
  let streams: Map<string, Uint8Array>;
  try { streams = cfbStreams(bytes); } catch { return null; }
  const native = streams.get('\u0001Ole10Native');
  // (a damaged native stream: the other ways of finding the file are tried)
  if (native) { const got = readNative(native); if (got) return got; }
  const prog = e.prog || progIdOf(bytes) || '';
  const pkg = streams.get('Package');
  if (pkg && isZip(pkg)) {
    const ext = Object.keys(OFFICE).find((k) => OFFICE[k].prog === prog) ?? zipKind(pkg);
    if (ext) return { name: `${stem}.${ext}`, bytes: pkg };
  }
  const old = BINARY[prog];
  if (old) return { name: `${stem}.${old}`, bytes };
  for (const s of streams.values()) {
    if (startsWith(s, '%PDF')) return { name: `${stem}.pdf`, bytes: s };
    if (isZip(s)) { const ext = zipKind(s); if (ext) return { name: `${stem}.${ext}`, bytes: s }; }
  }
  return null;
}

/**
 * The object after its file was changed in its own program: an Office part replaced, a package
 * made again round the new file, an Office file in a "Package" stream kept as Word's own part.
 * Null when the object can't take the file back.
 */
export function withFile(e: Embedded, file: { name: string; bytes: Uint8Array }): Embedded | null {
  const keep = e.icon ? { icon: true } : {};
  if (e.part === 'package') return { ...e, data: dataUrl(file.bytes, OFFICE[e.ext]?.type ?? OCTET) };
  const ext = extOf(file.name);
  if (e.prog === 'Package') return { ...e, data: dataUrl(packageObject(e.name ?? file.name, file.bytes), OCTET) };
  if (OFFICE[ext]) return { ...embedFile(file.name, file.bytes), name: e.name, ...keep };
  if (BINARY[e.prog] === ext && isCfb(file.bytes)) return { ...e, data: dataUrl(file.bytes, OCTET) };
  return null;
}

/**
 * An object copied in another program (Windows' "Embed Source": a compound file), as Word
 * would keep it: an Office file inside becomes a part of its own, anything else stays as it is.
 */
export function fromEmbedSource(cfb: Uint8Array): Embedded | null {
  if (!isCfb(cfb)) return null;
  let streams: Map<string, Uint8Array>;
  try { streams = cfbStreams(cfb); } catch { return null; }
  const prog = progIdOf(cfb) || '';
  const pkg = streams.get('Package');
  const ext = Object.keys(OFFICE).find((k) => OFFICE[k].prog === prog) ?? (pkg && isZip(pkg) ? zipKind(pkg) : null);
  if (pkg && isZip(pkg) && ext) return { prog: OFFICE[ext].prog, part: 'package', ext, data: dataUrl(pkg, OFFICE[ext].type) };
  if (!prog) return null;
  const e: Embedded = { prog, part: 'ole', ext: 'bin', data: dataUrl(cfb, OCTET) };
  const inside = prog === 'Package' ? fileInside(e) : null;
  return inside ? { ...e, name: inside.name } : e;
}

// ---------------------------------------------------------------- OLE packages

/** Text as single bytes ending in a zero (names in a package are in the Windows code page; others become "_"). */
function ansi(s: string): number[] {
  return [...s].map((c) => { const n = c.charCodeAt(0); return n < 256 ? n : 0x5f; }).concat(0);
}

/**
 * A file wrapped in an OLE package: a compound file of the Package class whose "Ole10Native"
 * stream holds the file's name and bytes, as the Windows Object Packager makes them.
 */
export function packageObject(name: string, bytes: Uint8Array): Uint8Array {
  const label = ansi(name), temp = ansi(name);
  const head = [2, 0, ...label, ...label, 0, 0, 3, 0];
  const body = new Uint8Array(head.length + 4 + temp.length + 4 + bytes.length);
  const dv = new DataView(body.buffer);
  let at = 0;
  body.set(head, at); at += head.length;
  dv.setUint32(at, temp.length, true); at += 4;
  body.set(temp, at); at += temp.length;
  dv.setUint32(at, bytes.length, true); at += 4;
  body.set(bytes, at);
  const native = new Uint8Array(4 + body.length);
  new DataView(native.buffer).setUint32(0, body.length, true);
  native.set(body, 4);
  return writeCfb([
    ['\u0001Ole10Native', native],
    ['\u0001CompObj', compObj('OLE Package', 'Package')],
    ['\u0001Ole', OLE_STREAM],
  ], PACKAGE_CLASS);
}

/** The file in an "Ole10Native" stream (a package's), or null. */
function readNative(s: Uint8Array): { name: string; bytes: Uint8Array } | null {
  const dv = new DataView(s.buffer, s.byteOffset, s.byteLength);
  let at = 4;
  const zstr = (): string | null => {
    const end = s.indexOf(0, at);
    if (end < 0) return null;
    // (in pieces: a name of hundreds of thousands of bytes, as a damaged or made-up file may have,
    // is too many arguments for one call)
    let t = '';
    for (let i = at; i < end; i += 0x8000) t += String.fromCharCode(...s.subarray(i, Math.min(end, i + 0x8000)));
    at = end + 1;
    return t;
  };
  if (at + 2 > s.length) return null;
  at += 2;
  const label = zstr();
  const path = zstr();
  if (label === null || path === null || at + 8 > s.length) return null;
  at += 4;
  const tempLen = dv.getUint32(at, true);
  at += 4 + tempLen;
  if (at + 4 > s.length) return null;
  const size = dv.getUint32(at, true);
  at += 4;
  if (at + size > s.length) return null;
  // (the label is what the icon shows, which may be a caption with no file type: the path's file
  // name then, which has one)
  const base = (t: string) => t.split(/[\\/]/).pop() ?? '';
  const typed = (t: string) => /\.[A-Za-z0-9]{1,10}$/.test(base(t));
  // (control characters taken out: a line break in a made-up name could make the question asked
  // before the file is opened say something else)
  // eslint-disable-next-line no-control-regex
  const [shown, from] = [label, path].map((t) => t.replace(/[\u0000-\u001f\u007f-\u009f]/g, ''));
  const name = base([shown, from].find(typed) ?? (shown || from)).trim() || 'Embedded file';
  return { name, bytes: s.slice(at, at + size) };
}

/** The "\u0001Ole" stream of an embedded (not linked) object: [MS-OLEDS] 2.3.3, version 0x02000001 with nothing set. */
const OLE_STREAM = Uint8Array.from([1, 0, 0, 2, ...new Array(16).fill(0)]);

/**
 * A "\u0001CompObj" stream ([MS-OLEDS] 2.3.8): the object's type for people, the clipboard format
 * its data is in (none when not given) and its program's name.
 */
function compObj(userType: string, prog: string, clsid = PACKAGE_CLASS, format?: string): Uint8Array {
  const out: number[] = [];
  const u32 = (n: number) => out.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  const str = (t: string) => { const b = ansi(t); u32(b.length); pushAll(out, b); };
  u32(0xfffe0001); u32(0x00000a03); u32(0xffffffff);
  // the class id again, as programs write it
  pushAll(out, clsidBytes(clsid));
  str(userType);
  if (format) str(format); else u32(0);
  str(prog);
  u32(0x71b239f4);
  u32(0); u32(0); u32(0);
  return Uint8Array.from(out);
}

/** The program's name for an object (its ProgID) from its CompObj stream, else from its class id. */
export function progIdOf(cfb: Uint8Array): string | null {
  let streams: Map<string, Uint8Array>;
  try { streams = cfbStreams(cfb); } catch { return null; }
  const c = streams.get('\u0001CompObj');
  if (c && c.length > 32) {
    const dv = new DataView(c.buffer, c.byteOffset, c.byteLength);
    let at = 28;
    const skipStr = (): boolean => {
      if (at + 4 > c.length) return false;
      const n = dv.getUint32(at, true);
      at += 4;
      if (n === 0xffffffff || n === 0xfffffffe) { at += 4; return true; }
      at += n;
      return at <= c.length;
    };
    if (skipStr() && skipStr() && at + 4 <= c.length) {
      const n = dv.getUint32(at, true);
      if (n > 1 && n < 256 && at + 4 + n <= c.length) {
        const prog = trimEndChars(String.fromCharCode(...c.subarray(at + 4, at + 4 + n - 1)), '\0');
        if (/^[A-Za-z][\w.-]*$/.test(prog)) return prog;
      }
    }
  }
  try {
    const id = cfbClass(cfb);
    return id ? CLASSES[id] ?? null : null;
  } catch {
    return null;
  }
}

/** A class id ("{XXXXXXXX-XXXX-...}") as the 16 bytes compound files store ([MS-DTYP] GUID: the first three parts little-endian). */
function clsidBytes(id: string): number[] {
  const h = id.replace(/[{}-]/g, '');
  const at = (i: number, n: number) => { const v: number[] = []; for (let k = 0; k < n; k++) v.push(parseInt(h.slice(i + 2 * k, i + 2 * k + 2), 16)); return v; };
  return [...at(0, 4).reverse(), ...at(8, 2).reverse(), ...at(12, 2).reverse(), ...at(16, 8)];
}

// ---------------------------------------------------------------- ChemDraw objects

/** ChemDraw's document class (the same for 32- and 64-bit ChemDraw), which Windows starts when the object is opened. */
export const CHEMDRAW_CLASS = '{41BA6D21-A02E-11CE-8FD9-0020AFD1F20C}';
/** The program name older and 32-bit ChemDraw give its objects; 64-bit ChemDraw writes ChemDraw_x64.Document.6.0. */
export const CHEMDRAW_PROG = 'ChemDraw.Document.6.0';

let installedProg: string | null = null;

/**
 * The program name new ChemDraw objects get: the one this computer's ChemDraw is registered under
 * (desktop app, set at start), else ChemDraw.Document.6.0. PowerPoint finds the program to open an
 * object by this name, so one it doesn't know leaves the object with Edit greyed out.
 */
export function chemdrawProg(): string {
  return installedProg ?? CHEMDRAW_PROG;
}

/** Record the program name this computer's ChemDraw is registered under (null: none found). */
export function setInstalledChemdrawProg(prog: string | null | undefined): void {
  installedProg = prog && isChemDraw(prog) ? prog : null;
}

/**
 * The CDX in another program's object (a compound file, as PowerPoint copies it and keeps it in
 * its files), when the object is ChemDraw's; null for anything else. The object is ChemDraw's when
 * the part is CDX itself, or the compound file's class or program name (or `prog`, the name the
 * file gives the object) is ChemDraw's. A Word or Excel object can hold a ChemDraw drawing among
 * its own objects (in a folder of its own: every stream of every folder is looked at), or a
 * stream named CONTENTS of its own, and is still a Word or Excel object.
 */
export function chemdrawInObject(cfb: Uint8Array, prog = ''): Uint8Array | null {
  if (isCdx(cfb)) return cfb;
  if (!isCfb(cfb)) return null;
  try {
    if (!isChemDraw(prog) && !isChemDraw(progIdOf(cfb) ?? '') && cfbClass(cfb) !== CHEMDRAW_CLASS) return null;
    // (the top folder's CONTENTS first; else a CDX stream wherever it is kept; else that CONTENTS)
    const contents = cfbStreams(cfb).get('CONTENTS');
    return contents && isCdx(contents) ? contents : [...cfbAllStreams(cfb).values()].find(isCdx) ?? contents ?? null;
  } catch {
    return null;
  }
}

/** A picture an object shows until it is opened: an EMF, and its size in points. */
export interface ObjectPicture { emf: Uint8Array; w: number; h: number }

/**
 * The "\u0002OlePres000" stream ([MS-OLEDS] 2.3.4): the object's picture and its size, as
 * ChemDraw writes it (an EMF, for the content, any target device). PowerPoint sizes the object
 * by it when it is opened in place; without it the frame opened empty and Edit was greyed out.
 */
export function olePresStream(pic: ObjectPicture): Uint8Array {
  const himetric = (pt: number) => Math.max(1, Math.round((pt * 2540) / 72));
  const head = new DataView(new ArrayBuffer(40));
  // a standard clipboard format (-1), CF_ENHMETAFILE (14), no target device (4), DVASPECT_CONTENT, lindex -1, ADVF_NODATA… 2, reserved
  [0xffffffff, 14, 4, 1, 0xffffffff, 2, 0, himetric(pic.w), himetric(pic.h), pic.emf.length].forEach((v, i) => head.setUint32(4 * i, v >>> 0, true));
  const out = new Uint8Array(40 + pic.emf.length);
  out.set(new Uint8Array(head.buffer), 0);
  out.set(pic.emf, 40);
  return out;
}

/**
 * A ChemDraw object holding a drawing (its CDX), as PowerPoint keeps one: double-clicked in
 * PowerPoint, it opens in ChemDraw. `pic` is its picture until then, as ChemDraw keeps it.
 */
export function chemdrawObject(cdx: Uint8Array, prog = chemdrawProg(), pic?: ObjectPicture | null, more: [string, Uint8Array][] = []): Uint8Array {
  return writeCfb([
    ['\u0001CompObj', compObj(chemdrawObjectName(prog), prog, CHEMDRAW_CLASS, 'ChemDraw Interchange Format')],
    ['\u0001Ole', OLE_STREAM],
    ...(pic?.emf.length ? [['\u0002OlePres000', olePresStream(pic)] as [string, Uint8Array]] : []),
    ['CONTENTS', cdx],
    ...more,
  ], CHEMDRAW_CLASS);
}

/**
 * The stream naming the cell a structure saved here as an object was saved over, inside the object's
 * own data: Excel keeps an object's data as it is when it saves the workbook again.
 */
export const OLE_CELL_STREAM = 'ChemweaveCell';

/** The cell named in an object's data by OLE_CELL_STREAM ("B2"), or null. */
export function oleCellTag(bin: Uint8Array): string | null {
  try {
    if (!isCfb(bin)) return null;
    const t = cfbStreams(bin).get(OLE_CELL_STREAM);
    const ref = t ? new TextDecoder().decode(t).trim() : '';
    return /^[A-Z]{1,3}\d{1,7}$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

/** The name PowerPoint shows for a ChemDraw object (its oleObj's name). */
export function chemdrawObjectName(prog: string): string {
  return /x64/i.test(prog) ? 'CS ChemDraw 64-bit Drawing' : 'CS ChemDraw Drawing';
}

// ---------------------------------------------------------------- telling files apart

function startsWith(b: Uint8Array, s: string): boolean {
  return b.length >= s.length && [...s].every((c, i) => b[i] === c.charCodeAt(0));
}

function isZip(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
}

/** Which Office file a zip is, from the names of its parts (read straight from the zip's headers). */
function zipKind(b: Uint8Array): string | null {
  // (the zip's own list of contents, at its end, names every part wherever its data is: a file whose
  // pictures come first has its workbook or document part far past the start)
  // (read from that list alone, nothing unpacked; a damaged one: its first part read below)
  if (zipHas(b, 'xl/workbook.xml')) return 'xlsx';
  if (zipHas(b, 'word/document.xml')) return 'docx';
  if (zipHas(b, 'ppt/presentation.xml')) return 'pptx';
  const text = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 1 << 20)));
  if (text.includes('xl/workbook.xml')) return 'xlsx';
  if (text.includes('word/document.xml')) return 'docx';
  if (text.includes('ppt/presentation.xml')) return 'pptx';
  return null;
}
