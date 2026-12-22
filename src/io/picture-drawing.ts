// The drawing a picture shows, kept inside the picture file, so Chemweave can open or paste the
// picture again as an editable drawing. Each format keeps it where its own specification lets a
// program put private data that viewers skip:
// - PNG: an iTXt chunk (PNG 3rd edition, section 11.3.3.4), keyword PNG_KEYWORD, zlib-compressed.
// - SVG: a <metadata> element (SVG 1.1, section 5.11) holding the zlib-compressed text in base64.
// - PDF: an attached file (ISO 32000-1, section 7.11.4, embedded file streams), see pdf.ts `attachments`.
// - EMF: a private comment record (withDrawing in src/render/emf.ts, already used for copies).
// The drawing is our own CDXML, the same text File ▸ Save writes, so a picture opened again keeps
// what a saved .cdxml keeps.

import { startsAsCdxml, startsAsSvg } from './cdxml-sniff';
import { zlibSync } from 'fflate';
import { MOST_UNPACKED, inflateCapped, inflateHead } from './inflate-capped';
import { crc32 } from '../render/emf-read';
import { isBmp, looksLikeMolfile } from '../render/images';
import { drawingInEmf, withDrawing } from '../render/emf';
import { LatinText, pdfAttachments } from './pdf-attached';
import { pushAll } from './min-max';

/** Whether a drawing is small enough to go inside a picture (and be read back: inflate-capped.ts). */
export const fitsInside = (cdxml: string) => cdxml.length * 3 <= MOST_UNPACKED || new TextEncoder().encode(cdxml).length <= MOST_UNPACKED;

/** The PNG text chunk's keyword (1 to 79 Latin-1 characters). */
export const PNG_KEYWORD = 'Chemweave CDXML';
/** The SVG element's id, and the namespace of its element. */
export const SVG_ID = 'chemweave-drawing';
export const SVG_NS = 'urn:x-chemweave:drawing';
/** The PDF attachment's file name. */
export const PDF_FILE_NAME = 'Chemweave drawing.cdxml';

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** zlib data unpacked, or null when it is damaged or would unpack to more than `most` bytes (inflate-capped.ts). */
export const unzlibCapped = (data: Uint8Array, most?: number) => inflateCapped(data, most === undefined ? {} : { most });

const looksLikeCdxml = startsAsCdxml;

// ---------------------------------------------------------------- PNG

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b: Uint8Array) => b.length >= 8 && PNG_SIGNATURE.every((x, i) => b[i] === x);

/** The PNG with the drawing in an iTXt chunk just before IEND (any old one of ours left out). */
export function pngWithDrawing(png: Uint8Array, cdxml: string): Uint8Array {
  if (!isPng(png)) return png;
  const chunks = pngChunks(png);
  const end = chunks.findIndex((c) => c.type === 'IEND');
  if (end < 0) return png;
  // keyword, 0, compressed (1), method (0: zlib), language "", 0, translated keyword "", 0, text
  // (the translated keyword holds the picture's size in pixels, so a picture changed in another
  // program, which may keep the chunk, isn't taken for the drawing it no longer shows)
  const head = latin1(`${PNG_KEYWORD}\0\x01\x00\0${pngSize(png)}\0`);
  const text = zlibSync(new TextEncoder().encode(cdxml), { level: 6 });
  const data = new Uint8Array(head.length + text.length);
  data.set(head, 0);
  data.set(text, head.length);
  const chunk = new Uint8Array(12 + data.length);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, data.length);
  chunk.set(latin1('iTXt'), 4);
  chunk.set(data, 8);
  v.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  chunks.forEach((c, i) => {
    if (i === end) parts.push(chunk);
    if (!(c.type === 'iTXt' && isOwnPngChunk(png, c))) parts.push(png.subarray(c.at, c.at + 12 + c.length));
  });
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** A PNG's size in pixels, as "640x480" (from its header). */
function pngSize(png: Uint8Array): string {
  if (png.length < 24) return '';
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return `${v.getUint32(16)}x${v.getUint32(20)}`;
}

/** The chunks of a PNG file (stops at the first one cut short). */
function pngChunks(png: Uint8Array): { type: string; at: number; length: number }[] {
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: { type: string; at: number; length: number }[] = [];
  for (let at = 8; at + 12 <= png.length;) {
    const length = v.getUint32(at);
    if (at + 12 + length > png.length) break;
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    out.push({ type, at, length });
    if (type === 'IEND') break;
    at += 12 + length;
  }
  return out;
}

/** Whether an iTXt chunk is one of ours (by its keyword only, without unpacking it). */
function isOwnPngChunk(png: Uint8Array, c: { at: number; length: number }): boolean {
  const data = png.subarray(c.at + 8, c.at + 8 + c.length);
  const key = latin1(PNG_KEYWORD);
  return data.length > key.length && data[key.length] === 0 && key.every((b, i) => data[i] === b);
}

/** The text of one of our iTXt chunks, '' when it is ours but can't be read, null when it isn't ours. */
function ownPngText(png: Uint8Array, c: { at: number; length: number }): string | null {
  const data = png.subarray(c.at + 8, c.at + 8 + c.length);
  const key = latin1(PNG_KEYWORD);
  if (data.length < key.length + 5 || data[key.length] !== 0 || !key.every((b, i) => data[i] === b)) return null;
  const compressed = data[key.length + 1] === 1;
  // past the language tag and the translated keyword (the size the picture had when it was made)
  let at = key.length + 3;
  let size = '';
  for (let n = 0; n < 2; n++) {
    const z = data.indexOf(0, at);
    if (z < 0) return '';
    if (n === 1) size = String.fromCharCode(...data.subarray(at, Math.min(z, at + 32)));
    at = z + 1;
  }
  if (/^\d+x\d+$/.test(size) && size !== pngSize(png)) return '';
  const body = data.subarray(at);
  // (the same cap whether packed or not: unpacked text is held to what packed text may unpack to)
  const bytes = compressed ? unzlibCapped(body) : body.length <= MOST_UNPACKED ? body : null;
  return bytes ? new TextDecoder().decode(bytes) : '';
}

/** The drawing in a PNG made by pngWithDrawing (as CDXML text), or null when there is none. */
export function drawingInPng(png: Uint8Array): string | null {
  if (!isPng(png)) return null;
  // (only the first chunk of ours is read, whether it can be or not)
  const c = pngChunks(png).find((k) => k.type === 'iTXt' && isOwnPngChunk(png, k));
  const t = c ? ownPngText(png, c) : null;
  return t && looksLikeCdxml(t) ? t : null;
}

// ---------------------------------------------------------------- SVG

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The SVG with the drawing in a <metadata> element just inside its root element. */
export function svgWithDrawing(svg: string, cdxml: string): string {
  if (!/<svg\b/.test(svg)) return svg;
  // (a picture that already holds one, as when an exported SVG is exported again, keeps only the new one)
  svg = withoutDrawing(svg);
  // the root's start tag, with any ">" inside quoted attribute values skipped
  const root = svgStartTag(svg);
  if (!root) return svg;
  const data = base64(zlibSync(new TextEncoder().encode(cdxml), { level: 6 }));
  // (wrapped at 76 characters, as MIME's base64 is, so editors that show the text stay quick)
  const lines = data.match(/.{1,76}/g) ?? [];
  const meta = `<metadata><cw:drawing xmlns:cw="${SVG_NS}" id="${SVG_ID}" encoding="zlib-base64">\n${lines.join('\n')}\n</cw:drawing></metadata>`;
  const at = root.end;
  // an empty root written <svg …/>: opened and closed around the metadata
  if (svg[at - 2] === '/') return `${svg.slice(0, at - 2)}>${meta}</svg>${svg.slice(at)}`;
  return svg.slice(0, at) + meta + svg.slice(at);
}

/** How many "<svg" with no end are passed over in looking for the root's start tag (one in a comment before it, say). */
const MOST_STARTS = 16;

/** Where the root's start tag starts and ends (past its ">"), any ">" inside quoted attribute values skipped; null when there is none. */
export function svgStartTag(svg: string): { start: number; end: number } | null {
  const start = /<svg\b/g;
  for (let n = 0; n < MOST_STARTS; n++) {
    const m = start.exec(svg);
    if (!m) return null;
    for (let i = start.lastIndex; i < svg.length; i++) {
      const c = svg[i];
      if (c === '>') return { start: m.index, end: i + 1 };
      if (c !== '"' && c !== "'") continue;
      i = svg.indexOf(c, i + 1);
      if (i < 0) break;
    }
  }
  return null;
}

/** A metadata element's text without the drawing elements of ours in it. Reads it once, whatever it holds. */
function withoutOurs(inner: string): string {
  const name = /<(?:[\w.-]+:)?drawing\b/y, end = /<\/(?:[\w.-]+:)?drawing>/y;
  let out = '', from = 0;
  // the last "<" and ">" before the id looked at, brought forward from id to id (never looked back for twice)
  let lt = -1, gt = -1, seen = 0, named = false;
  for (let at = inner.indexOf(SVG_ID); at >= 0; at = inner.indexOf(SVG_ID, at)) {
    const since = inner.slice(seen, at), l = since.lastIndexOf('<'), g = since.lastIndexOf('>');
    if (g >= 0) gt = seen + g;
    if (l >= 0) {
      lt = name.lastIndex = seen + l;
      named = name.test(inner);
    }
    seen = at;
    const q = inner[at - 1], after = at + SVG_ID.length;
    const isId = (q === '"' || q === "'") && inner[after] === q && /(?:^|\W)id=$/.test(inner.slice(Math.max(0, at - 5), at - 1));
    at = after;
    if (!isId || !named || gt > lt) continue;
    const tagEnd = inner.indexOf('>', after);
    const close = tagEnd < 0 ? -1 : inner.indexOf('<', tagEnd);
    if (close < 0) break;
    end.lastIndex = close;
    if (end.test(inner)) {
      out += inner.slice(from, lt);
      from = end.lastIndex;
      at = from;
    } else at = tagEnd;
  }
  return out + inner.slice(from);
}

/** The SVG without the drawing element of ours, wherever it sits in a <metadata> element (the other things in it stay; one left empty goes). */
export function withoutDrawing(svg: string): string {
  if (!svg.includes(SVG_ID)) return svg;
  // (each <metadata> or <svg:metadata> found once, and the end tags all found in one pass: the text is read
  // through once however many openings it has with no end, and however many prefixes, as a hostile file could)
  const ends = new Map<string, number[]>();
  const lastGt = svg.lastIndexOf('>');
  for (const m of svg.matchAll(/<\/([\w.-]+:)?metadata/g)) {
    if (m.index > lastGt) break;
    const list = ends.get(m[1] ?? '');
    if (list) list.push(m.index); else ends.set(m[1] ?? '', [m.index]);
  }
  // (how many of each prefix's ends are behind the opening looked at)
  const passed = new Map<string, number>();
  const opening = /<([\w.-]+:)?metadata(?=[\s>/])/g;
  let out = '', from = 0, openEnd = -1;
  for (let m = opening.exec(svg); m; m = opening.exec(svg)) {
    const prefix = m[1] ?? '';
    if (openEnd < m.index) openEnd = svg.indexOf('>', m.index);
    if (openEnd < 0) break;
    // (<metadata/> holds nothing)
    if (svg[openEnd - 1] === '/') { opening.lastIndex = openEnd + 1; continue; }
    const list = ends.get(prefix);
    if (!list) continue;
    let i = passed.get(prefix) ?? 0;
    while (i < list.length && list[i] < openEnd) i++;
    passed.set(prefix, i);
    if (i === list.length) continue;
    const close = list[i], closeEnd = svg.indexOf('>', close);
    opening.lastIndex = closeEnd + 1;
    const inner = svg.slice(openEnd + 1, close);
    if (!inner.includes(SVG_ID)) continue;
    const left = withoutOurs(inner);
    out += svg.slice(from, m.index) + (left.trim() ? svg.slice(m.index, openEnd + 1) + left + svg.slice(close, closeEnd + 1) : '');
    from = closeEnd + 1;
  }
  return out + svg.slice(from);
}

/** The drawing in an SVG made by svgWithDrawing (as CDXML text), or null when there is none. */
export function drawingInSvg(svg: string): string | null {
  // (in double or single quotes, as an editor saving the SVG again may write it)
  let id = svg.indexOf(`"${SVG_ID}"`);
  if (id < 0) id = svg.indexOf(`'${SVG_ID}'`);
  if (id < 0) return null;
  const start = svg.indexOf('>', id), end = start < 0 ? -1 : svg.indexOf('<', start);
  if (end < 0) return null;
  const text = svg.slice(start + 1, end).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || !text) return null;
  try {
    const bin = atob(text);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const out = unzlibCapped(bytes);
    const t = out ? new TextDecoder().decode(out) : '';
    return looksLikeCdxml(t) ? t : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- PDF

/**
 * The latest CDXML file attached to a PDF (ours, or one another program attached), or null: the one
 * furthest into the file, as a PDF saved again incrementally appends a replaced one. When the PDF's
 * cross-reference chain and catalog can be read (pdf-attached.ts), only the files the current
 * catalog lists are tried, so one removed in a later incremental save is not read. Otherwise (a
 * damaged file) the embedded file streams (ISO 32000-1, 7.11.4) are looked for in its bytes: stream
 * objects are never inside object streams, so this finds them in files other programs saved again,
 * unless the file is encrypted. Only a stream whose start reads as CDXML is unpacked whole, and only
 * a few of those that fail; whatever the file holds, this gives a drawing or null, never an error.
 * (When the catalog can't be followed, a newest catalog that names no file still ends the search:
 * catalogHasNoAttachments.)
 */
export function drawingInPdf(pdf: Uint8Array): string | null {
  try {
    return pdfDrawing(pdf);
  } catch {
    // (whatever a damaged or hostile file brings about, it gives no drawing rather than an error)
    return null;
  }
}

/**
 * Whether a PDF's bytes could name an attached file: a name EmbeddedFile or EmbeddedFiles, a file
 * specification's EF, or an ObjStm (objects packed in a stream, whose names can't be seen here), or
 * such a name with some of its letters written as #xx (ISO 32000-1, 7.3.5). Only the bytes after
 * each "/" are looked at, so a file of hundreds of megabytes takes a moment.
 */
export function mayHoldAttachment(pdf: Uint8Array): boolean {
  const names = ['EmbeddedFile', 'EF', 'ObjStm'].map((n) => [...n].map((c) => c.charCodeAt(0)));
  // (what may follow a whole name: white space or a delimiter)
  const ends = (c: number | undefined) => c === undefined || c <= 0x20 || c === 0x3c || c === 0x28 || c === 0x5b || c === 0x2f || c === 0x25 || c === 0x3e;
  const hex = (c: number) => (c >= 0x30 && c <= 0x39 ? c - 0x30 : (c | 0x20) >= 0x61 && (c | 0x20) <= 0x66 ? (c | 0x20) - 0x57 : -1);
  for (let i = pdf.indexOf(0x2f); i >= 0; i = pdf.indexOf(0x2f, i + 1)) {
    for (const name of names) {
      let at = i + 1, k = 0;
      for (; k < name.length; k++) {
        let c = pdf[at++];
        if (c === 0x23 && hex(pdf[at]) >= 0 && hex(pdf[at + 1]) >= 0) { c = hex(pdf[at]) * 16 + hex(pdf[at + 1]); at += 2; }
        if (c !== name[k]) break;
      }
      // (EmbeddedFiles too, the name tree)
      if (k === name.length && (name.length === 12 || ends(pdf[at]))) return true;
    }
  }
  return false;
}

/** Past this many bytes a PDF's list of attached files is read before the file is made into text. */
const BIG_PDF = 8 * 1024 * 1024;

function pdfDrawing(pdf: Uint8Array): string | null {
  if (!isPdf(pdf)) return null;
  // (a PDF over 256 MB is a scan or a book, not a drawing exported from here)
  if (pdf.length > 256 * 1024 * 1024) return null;
  // (a large scan or article, dropped or opened as a picture, holds no drawing: told from its bytes, before all of it is made text)
  if (!mayHoldAttachment(pdf)) return null;
  // (most PDFs now pack objects in streams, so their bytes can't tell: a big one whose own list of attached files can be
  // read, and is empty, holds none either, also known without all of it made text)
  if (pdf.length > BIG_PDF) {
    const lazy = new LatinText(pdf);
    if (!/\/Encrypt\b/.test(lazy.slice(pdf.length - 4096)) && pdfAttachments(pdf, lazy)?.length === 0) return null;
  }
  // (Latin-1, one character for each byte, so places in the text are places in the file)
  const text = new TextDecoder('latin1').decode(pdf);
  if (/\/Encrypt\b/.test(text.slice(Math.max(0, text.length - 4096)))) return null;
  // (streams that start as CDXML but can't be unpacked whole, damaged or larger than a drawing may
  // be, each cost up to MOST_UNPACKED: after a few, no more are tried)
  const failed = { left: MOST_FAILED };
  // the files the current catalog lists, when it can be read; else (a damaged file) its bytes are
  // looked through: where the attached files' streams start: objects marked /Type /EmbeddedFile, then the objects
  // the file specifications' /EF entries name (/Type is optional on the stream, ISO 32000-1 table 44)
  const listed = pdfAttachments(pdf, text);
  // (an attachment removed by a later save: when the chain can't be followed, the latest catalog
  // found that names none means none of the older ones count)
  if (!listed && catalogHasNoAttachments(text)) return null;
  const starts: number[] = listed ?? [];
  // (from the end: a PDF saved again incrementally appends a changed attachment after the old one,
  // and the candidates are capped, so the latest must be among those looked at)
  for (let i = listed ? -1 : text.lastIndexOf('/EmbeddedFile'), k = 0; i >= 0 && k < MOST_CANDIDATES * 4; i = i > 0 ? text.lastIndexOf('/EmbeddedFile', i - 1) : -1, k++) {
    // (not /EmbeddedFiles, the name tree in the catalog)
    if (/[A-Za-z0-9]/.test(text[i + 13] ?? '')) continue;
    // (" obj" looked for only just before the name)
    const near = text.slice(Math.max(0, i - WINDOW), i).lastIndexOf(' obj');
    if (near >= 0) starts.push(Math.max(0, i - WINDOW) + near);
    if (starts.length >= MOST_CANDIDATES) break;
  }
  const ef = /\/EF\s*<<[^>]{0,200}?\/U?F\s+(\d{1,10})\s+(\d{1,5})\s+R/g;
  // (the objects named, then where each is defined, found in one pass: a reference is then looked
  // up, not searched for)
  const wanted: string[] = [];
  for (let m = listed ? null : ef.exec(text), n = 0; m && n < MOST_CANDIDATES * 32; m = ef.exec(text), n++) wanted.push(`${Number(m[1])} ${Number(m[2])}`);
  if (wanted.length && !listed) {
    const objects = objectsIn(text, new Set(wanted));
    for (const key of new Set(wanted)) pushAll(starts, objects.get(key) ?? []);
  }
  // (the latest first: a PDF saved again incrementally appends a changed attachment after the old
  // one; and the earliest few too, so one in the original file is still tried behind many others)
  const all = [...new Set(starts)].sort((a, b) => b - a);
  const tried = all.length <= MOST_CANDIDATES + EARLIEST ? all : [...all.slice(0, MOST_CANDIDATES), ...all.slice(-EARLIEST)];
  for (const objAt of tried) {
    if (!failed.left) break;
    const t = streamText(pdf, text, objAt, failed);
    if (t && looksLikeCdxml(t)) return t;
  }
  return null;
}

/** How much of a stream is unpacked first, to tell whether it is CDXML; and how much when that is all prolog (a prolog this long included). */
const FIRST_HEAD = 64 * 1024;
const HEAD = 1024 * 1024;
/** How many streams that start as CDXML may fail to unpack whole before no more are tried. */
const MOST_FAILED = 4;

/**
 * Whether the file's latest catalog (the last /Root named, as its latest definition) shows that no
 * file is attached: a plain dictionary with no /AF and no /EmbeddedFiles, and no /Names holding
 * one. A PDF saved again incrementally keeps the old attachment's bytes in the file; the catalog
 * of the newest save is what says whether it still counts (ISO 32000-1, 7.5.6). False whenever
 * the catalog can't be read here (in an object stream, say): the attachments found are then used.
 */
function catalogHasNoAttachments(text: string): boolean {
  const dictOf = (n: string, g: string): string | null => {
    const at = objectAt(text, n, g);
    if (at < 0) return null;
    const end = text.indexOf('endobj', at);
    return end < 0 || end - at > 8192 ? null : text.slice(at, end);
  };
  // the last /Root named (in the last 64 KiB), else the last /Type /Catalog object going back from
  // the end (a bounded number of tries: a file with much after its last trailer)
  const roots = [...text.slice(Math.max(0, text.length - 65536)).matchAll(/\/Root\s+(\d{1,10})\s+(\d{1,5})\s+R/g)];
  const root = roots[roots.length - 1];
  let cat: string | null = root ? dictOf(root[1], root[2]) : null;
  if (!root) {
    let k = 0;
    for (let i = text.lastIndexOf('/Catalog'); i >= 0 && k < 16 && !cat; i = i > 0 ? text.lastIndexOf('/Catalog', i - 1) : -1, k++) {
      const from = text.slice(Math.max(0, i - 256), i).lastIndexOf(' obj');
      if (from < 0) continue;
      const start = Math.max(0, i - 256) + from;
      const end = text.indexOf('endobj', start);
      const d = end < 0 || end - start > 8192 ? null : text.slice(start, end);
      if (d && /\/Type\s*\/Catalog\b/.test(d)) cat = d;
    }
  }
  if (!cat || !/\/Type\s*\/Catalog\b/.test(cat)) return false;
  // (an empty /AF array and an empty EmbeddedFiles name tree name no file)
  const bare = (d: string) => d.replace(/\/AF\s*\[\s*\]/g, '').replace(/\/EmbeddedFiles\s*<<\s*(?:\/Names\s*\[\s*\]|\/Kids\s*\[\s*\])\s*>>/g, '');
  const mine = bare(cat);
  if (/\/AF\b|\/EmbeddedFiles\b/.test(mine)) return false;
  const names = /\/Names\s+(\d{1,10})\s+(\d{1,5})\s+R/.exec(mine);
  if (names) {
    const d = dictOf(names[1], names[2]);
    return !!d && !/\/EmbeddedFiles\b/.test(bare(d));
  }
  return !/\/Names\s*<<[^]*?\/EmbeddedFiles/.test(mine);
}

/** At most this many attached-file streams are tried, each looked for this far around where it is named (so a hostile file can't make the search take long). */
const MOST_CANDIDATES = 32;
const WINDOW = 64 * 1024;

/** Where object `n g` is last defined in the file (at " obj"), or -1 (for one stream's length). */
function objectAt(text: string, n: string, g: string): number {
  const name = `${n} ${g} obj`;
  for (let at = text.lastIndexOf(name), k = 0; at >= 0 && k < 8; at = at > 0 ? text.lastIndexOf(name, at - 1) : -1, k++) {
    if (at === 0 || /\s/.test(text[at - 1])) return at + n.length + g.length + 1;
  }
  return -1;
}

/** And this many more: the file's earliest attachments, behind its latest. */
const EARLIEST = 8;
/** The definitions of one object number kept: its first and its latest (an unpacked attachment can hold text that looks like one). */
const MOST_DEFINITIONS = 4;

/**
 * Where each wanted object "n g" is defined in the file (at its " obj"), its last few definitions:
 * a PDF saved again incrementally appends a changed object under the same number (ISO 32000-1,
 * 7.5.6), and an attachment stored unpacked can have "5 0 obj" in its own text, so when the last
 * isn't a drawing the ones before it are tried.
 */
function objectsIn(text: string, wanted: Set<string>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  const digit = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
  // (each " obj" found by index, then its two numbers read backwards from it, each a few digits at
  // most: a regular expression over a long run of digits is tried again at every one of them)
  for (let at = text.indexOf(' obj'); at >= 0; at = text.indexOf(' obj', at + 4)) {
    if (/[A-Za-z0-9_]/.test(text[at + 4] ?? '')) continue;
    let i = at;
    while (i > 0 && at - i < 5 && digit(text[i - 1])) i--;
    const g = text.slice(i, at);
    if (!g || digit(text[i - 1]) || text[i - 1] !== ' ') continue;
    let j = i - 1;
    while (j > 0 && i - 1 - j < 10 && digit(text[j - 1])) j--;
    const n = text.slice(j, i - 1);
    if (!n || digit(text[j - 1]) || (j > 0 && !/\s/.test(text[j - 1]))) continue;
    const key = `${Number(n)} ${Number(g)}`;
    if (!wanted.has(key)) continue;
    const list = out.get(key) ?? [];
    // (the first definition and the last few: an attachment's own text with many copies of
    // "5 0 obj" can't push out the real object, which comes first unless it was replaced)
    list.push(at);
    if (list.length > MOST_DEFINITIONS) list.splice(1, 1);
    out.set(key, list);
  }
  return out;
}

/** The stream of the object starting at `objAt` (at its " obj"), unpacked, as text; null when it has none or can't be read. */
function streamText(pdf: Uint8Array, text: string, objAt: number, failed: { left: number }): string | null {
  // (the keyword after the dictionary's closing >>, not the word "stream" inside a name or a string in it)
  // (looked for in the window only, not on to the end of a big file)
  const found = />>\s*stream(?:\r\n|\n|\r)/.exec(text.slice(objAt, objAt + WINDOW + 32));
  if (!found) return null;
  found.index += objAt;
  const streamAt = found.index + found[0].indexOf('stream');
  if (streamAt - objAt > WINDOW) return null;
  const dict = text.slice(objAt, streamAt);
  if (dict.includes('endobj')) return null;
  const dataAt = found.index + found[0].length;
  const length = streamLength(text, dict);
  const endAt = length !== null && text.startsWith('endstream', skipSpace(text, dataAt + length)) ? dataAt + length : text.indexOf('endstream', dataAt);
  if (endAt < 0) return null;
  const raw = pdf.subarray(dataAt, endAt);
  const filter = /\/Filter\s*(\[\s*)?\/(\w+)/.exec(dict)?.[2];
  if (filter && filter !== 'FlateDecode') return null;
  // (only a stream that starts as CDXML is unpacked whole: others, however large, cost a little)
  // (64 KB first; up to HEAD when that much is still prolog: <?xml…?>, a comment or a DOCTYPE)
  const headOf = (n: number) => (filter ? inflateHead(raw, n) : raw.subarray(0, n));
  let head = headOf(FIRST_HEAD);
  if (!head) return null;
  let start = new TextDecoder().decode(head);
  if (!looksLikeCdxml(start) && head.length >= FIRST_HEAD && /^\s*<[?!]/.test(start.slice(0, 256))) {
    head = headOf(HEAD);
    start = head ? new TextDecoder().decode(head) : '';
  }
  if (!looksLikeCdxml(start)) return null;
  const bytes = filter ? inflateCapped(raw) : raw.length <= MOST_UNPACKED ? raw : null;
  if (!bytes) failed.left--;
  return bytes ? new TextDecoder().decode(bytes) : null;
}

const skipSpace = (t: string, at: number) => { while (at < t.length && /\s/.test(t[at])) at++; return at; };

/** A stream's /Length, written in its dictionary or as an object of its own (null when it can't be found). */
function streamLength(text: string, dict: string): number | null {
  const m = /\/Length\s+(\d+)(?:\s+(\d+)\s+R)?/.exec(dict);
  if (!m) return null;
  if (!m[2]) return Number(m[1]);
  const at = objectAt(text, m[1], m[2]);
  const n = at < 0 ? null : /^\s*obj\s*(\d+)/.exec(text.slice(at, at + 64));
  return n ? Number(n[1]) : null;
}

// ---------------------------------------------------------------- any picture

/** The drawing inside a picture or PDF file exported from Chemweave (as CDXML text), or null. */
export function drawingInPicture(bytes: Uint8Array): string | null {
  if (isPng(bytes)) return drawingInPng(bytes);
  if (isPdf(bytes)) return drawingInPdf(bytes);
  // EMF: record type 1, " EMF" at 40
  if (isEmf(bytes)) return drawingInEmf(bytes);
  // SVG (text; TextDecoder drops a byte-order mark): the start decides, unless it is a long XML preamble
  const head = new TextDecoder().decode(bytes.subarray(0, 2048));
  if (/<svg\b/i.test(head)) return drawingInSvg(new TextDecoder().decode(bytes));
  if (/^\s*<(\?xml|!DOCTYPE|!--)/.test(head)) {
    const all = new TextDecoder().decode(bytes);
    return /<svg\b/i.test(all) ? drawingInSvg(all) : null;
  }
  return null;
}

/**
 * Whether a file is a picture or a PDF rather than a drawing (by its first bytes, or an .svg name):
 * PNG, JPEG, GIF, BMP, WebP, TIFF, EMF, SVG or PDF.
 */
export function isPictureFile(b: Uint8Array, ext = ''): boolean {
  if (isPng(b) || isPdf(b) || isEmf(b)) return true;
  const at = (s: string, i = 0) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if ((b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (at('GIF8') && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61 && !looksLikeMolfile(b)) || (isBmp(b) && b.length > 26 && !looksLikeMolfile(b)) || (at('RIFF') && at('WEBP', 8)) || at('II*\0') || at('MM\0*')) return true;
  if (ext === 'svg') return true;
  // the XML declaration, comments and a DOCTYPE skipped one by one (no pattern that can backtrack), then <svg
  return startsAsSvg(new TextDecoder().decode(b.subarray(0, 65536)));
}

export const isPdf = (b: Uint8Array) => b.length >= 5 && String.fromCharCode(...b.subarray(0, 5)) === '%PDF-';
const isEmf = (b: Uint8Array) => b.length >= 44 && b[0] === 1 && b[1] === 0 && b[2] === 0 && b[3] === 0 && b[40] === 0x20 && b[41] === 0x45 && b[42] === 0x4d && b[43] === 0x46;

/** The EMF with the drawing inside (a private comment record: src/render/emf.ts). */
export const emfWithDrawing = withDrawing;

/** Picture types File ▸ Open takes, for the drawings exported in them (it opens them as drawings). */
export const PICTURE_OPEN_ONLY = ['png', 'svg', 'emf', 'pdf'];
