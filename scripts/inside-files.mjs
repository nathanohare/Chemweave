// The files and texts kept inside others, for the privacy check and the file origin check: a PNG's
// text, the drawing Chemweave keeps in a picture it exports, files attached to a PDF, and pictures
// written out as hex in Rich Text and CDXML files or as a data: address in an SVG.

import { inflateRawSync, inflateSync } from 'node:zlib';

/** The text chunks of a PNG (tEXt, iTXt, zTXt keys and uncompressed values). */
export function pngText(bytes) {
  const out = [];
  if (bytes.length < 8 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) return '';
  let p = 8;
  while (p + 8 <= bytes.length) {
    const len = (bytes[p] << 24 | bytes[p + 1] << 16 | bytes[p + 2] << 8 | bytes[p + 3]) >>> 0;
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') out.push(Buffer.from(bytes.subarray(p + 8, p + 8 + len)).toString('latin1').replace(/\0+/g, ' '));
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return out.join('\n');
}

/** A text file's text, whichever way it is encoded. */
export function textOf(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le');
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(0, b.length & ~1)).swap16().toString('utf16le');
  return b.toString('utf8');
}

/** The packed texts of a PNG (compressed iTXt and zTXt chunks), still packed. */
function* packedInPng(b) {
  if (b.length < 8 || b.readUInt32BE(0) !== 0x89504e47) return;
  for (let p = 8; p + 12 <= b.length;) {
    const type = b.toString('latin1', p + 4, p + 8), data = b.subarray(p + 8, p + 8 + b.readUInt32BE(p));
    p += 12 + b.readUInt32BE(p);
    if (type === 'IEND') break;
    let at = data.indexOf(0) + 1;
    if (!at) continue;
    // after the keyword: zTXt has the method; iTXt whether it is packed, the method, a language and a translated keyword
    if (type === 'zTXt') at++;
    else if (type === 'iTXt' && data[at] === 1) {
      const language = data.indexOf(0, at + 2), keyword = language < 0 ? -1 : data.indexOf(0, language + 1);
      if (keyword < 0) continue;
      at = keyword + 1;
    } else continue;
    yield data.subarray(at);
  }
}

/** The objects a PDF's file entries (/EF) name as attached files, by number: an attached file need not say itself that it is one. */
function attachedObjects(b, limit) {
  const out = new Set(), parts = [b];
  // (objects packed together in one stream, PDF 1.5)
  for (let at = b.indexOf('/ObjStm', 0, 'latin1'); at >= 0; at = b.indexOf('/ObjStm', at + 7, 'latin1')) {
    const from = b.indexOf('stream', at, 'latin1');
    if (from < 0 || from > at + 2000) continue;
    const data = unpack(b.subarray(from + (b[from + 6] === 13 ? 8 : 7)), inflateSync, limit, 8 << 20);
    if (data && data !== 'large') parts.push(data);
  }
  for (const part of parts) for (let at = part.indexOf('/EF', 0, 'latin1'); at >= 0; at = part.indexOf('/EF', at + 3, 'latin1')) {
    const entry = /^\/EF\s{0,5}<<([^>]{0,300})>>/.exec(part.toString('latin1', at, at + 320));
    if (entry) for (const m of entry[1].matchAll(/\/(?:F|UF|DOS|Mac|Unix)\s{1,5}(\d{1,10})\s{1,5}\d{1,5}\s{1,5}R/g)) out.add(Number(m[1]));
  }
  return out;
}

/** The number that object `n` of a PDF is, or null. */
function numberIn(b, n) {
  const head = `${n} `;
  for (let at = b.indexOf(head, 0, 'latin1'); at >= 0; at = b.indexOf(head, at + 1, 'latin1')) {
    const m = /^\d{1,10}\s{1,5}\d{1,5}\s{1,5}obj\s{1,5}(\d{1,10})\s/.exec(b.toString('latin1', at, at + 60));
    if (m && !(b[at - 1] >= 48 && b[at - 1] <= 57)) return Number(m[1]);
  }
  return null;
}

/**
 * What the dictionary of the PDF stream at `at` says: whether it is an attached file, and that one's length,
 * given there or in another object (an attached file that stands as it is can have the word endstream in it).
 */
function streamSays(b, at, named) {
  const before = b.toString('latin1', Math.max(0, at - 1000), at), head = [...before.matchAll(/(?<!\d)(\d{1,10})\s{1,5}\d{1,5}\s{1,5}obj\b/g)].pop(), number = head?.[1];
  const dictionary = head ? before.slice(head.index + head[0].length) : before;
  const attached = dictionary.includes('/EmbeddedFile') || (!!number && named.has(Number(number)));
  const all = [...dictionary.matchAll(/\/Length\s{1,5}(\d{1,10})(?!\d)(\s{1,5}\d{1,5}\s{1,5}R)?/g)], last = all[all.length - 1];
  // (looked up for an attached file only: a large PDF has thousands of streams)
  return { attached, said: !last ? null : !last[2] ? Number(last[1]) : attached ? numberIn(b, last[1]) : null };
}

/** The streams of a PDF, as they stand, each with whether it is an attached file. */
function* pdfStreams(b, limit) {
  const named = attachedObjects(b, limit);
  for (let at = b.indexOf('stream', 0, 'latin1'); at >= 0; at = b.indexOf('stream', at + 6, 'latin1')) {
    // (the keyword, after its dictionary and before a line end; not a word in a name or a text)
    if (!/>>\s{0,20}$/.test(b.toString('latin1', Math.max(0, at - 24), at)) || (b[at + 6] !== 10 && b[at + 6] !== 13)) continue;
    const start = at + (b[at + 6] === 13 && b[at + 7] === 10 ? 8 : 7), { attached, said } = streamSays(b, at, named);
    const end = said !== null && /^\s{0,2}endstream/.test(b.toString('latin1', start + said, start + said + 12)) ? start + said : b.indexOf('endstream', start, 'latin1');
    yield [b.subarray(start, end < 0 ? b.length : end), attached];
    if (end < 0) return;
    at = end + 3;
  }
}

/** What starts the drawing Chemweave keeps in an EMF (src/render/emf.ts); a format number and the packed length follow. */
const EMF_MARK = 'ChemIllustrator CDXML';
function* packedInEmf(b) {
  for (let at = b.indexOf(EMF_MARK, 0, 'latin1'); at >= 0; at = b.indexOf(EMF_MARK, at, 'latin1')) {
    at += EMF_MARK.length;
    if (at + 8 > b.length) return;
    const size = b.readUInt32LE(at + 4);
    yield b.subarray(at + 8, at + 8 + size);
    at += 8 + size;
  }
}

/** The drawing Chemweave keeps in an SVG, found by its id as the app finds it (drawingInSvg). In a project's JSON its line ends are written \n. */
function* packedInSvg(b) {
  for (const m of textOf(b).matchAll(/chemweave-drawing\\?["'][^<>]{0,1000}>([^<]*)/g)) {
    const data = m[1].replace(/\\{1,8}[nrt]|&#(?:10|13|xa|xd);|\s/gi, '');
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(data)) yield Buffer.from(data, 'base64');
  }
}

/** The kind of file `b` is, by how it starts, as the end of a name ('' for any other). */
export function kindOf(b) {
  const start = b.toString('latin1', 0, 8);
  if (start.startsWith('PK\x03\x04')) return '.zip';
  if (start === 'VjCD0100') return '.cdx';
  if (start.startsWith('%PDF')) return '.pdf';
  if (start.startsWith('\x89PNG')) return '.png';
  if (start.startsWith('\x1f\x8b')) return '.gz';
  // (an old Office file, and an object as Rich Text writes it)
  if (/^(?:\xd0\xcf\x11\xe0|\x01\x05\0\0[\x01\x02]\0\0\0)/.test(start)) return '.bin';
  if (b.toString('latin1', 40, 44) === ' EMF') return '.emf';
  if (/^(?:\xd7\xcd\xc6\x9a|[\x01\x02]\0\t\0\0[\x01\x03])/.test(start)) return '.wmf';
  if (start.startsWith('{\\rtf')) return '.rtf';
  if (/^(?:%!|\xc5\xd0\xd3\xc6)/.test(start)) return '.ps';
  const text = textOf(b.subarray(0, 4000));
  if (/^[\s\ufeff]*<[?!a-z]/i.test(text)) return '.cdxml';
  return /^\$RXN|^.{0,60}V[23]000\s*$/m.test(text) ? '.sdf' : '';
}

/** The pictures written out in a text file: as hex in Rich Text and CDXML files (a Rich Text command and its number stand before the digits), as a data: address in an SVG. */
function* writtenOut(b) {
  // (a count with no end, {127,}, runs out of room on a picture of a few MB)
  const text = textOf(b);
  for (const m of text.matchAll(/\\[a-z]{1,32}-?\d{0,10}|([\da-f][\da-f\s]{127}[\da-f\s]*)/gi)) if (m[1]) yield Buffer.from(m[1].replace(/\s/g, ''), 'hex');
  // (an SVG in one may be written as it is, its signs as %3C)
  for (const m of text.matchAll(/\bdata:image\/svg\+xml(?:;(?!base64)[\w=-]{1,40}){0,3},(%3c[^<>\r\n]{1,})/gi)) yield Buffer.from(m[1].replace(/(?:%[\da-f]{2})+/gi, (h) => Buffer.from(h.replace(/%/g, ''), 'hex').toString('utf8')));
  for (const m of text.matchAll(/\bdata:[\w/+.;=-]{1,100};base64,([^"'<>)\\]{40}[^"'<>)\\]*)/g)) yield Buffer.from(m[1].replace(/&#(?:10|13|xa|xd);/gi, ''), 'base64');
}

/** The most one packed part may come to, unpacked (an app's own drawing is at most 32 MB), and all those of one file together. */
const MOST_UNPACKED = 64 << 20, MOST_TOGETHER = 512 << 20;
/** How much is left to unpack for one file and everything inside it (the parts of a zip are not counted). */
export const unpackingLimit = () => ({ left: MOST_TOGETHER });

/** `packed` unpacked with `inflate`: null when it is damaged or not packed, 'large' when it is over the limit. */
export function unpack(packed, inflate, limit, most = MOST_UNPACKED) {
  const size = Math.min(most, limit.left);
  if (size <= 0) return 'large';
  try {
    const data = inflate(packed, { maxOutputLength: size });
    limit.left -= data.length;
    return data;
  } catch (e) {
    if (e?.code !== 'ERR_BUFFER_TOO_LARGE') return null;
    limit.left -= size;
    return 'large';
  }
}

/**
 * The files and texts inside `b`, a file of the kind 'png', 'page' (PDF), 'binary' (metafile or object)
 * or 'text', each as its data, its kind (see kindOf) and whether it is attached to a PDF; data 'large' says that one is over the limit.
 */
export function* insideOf(b, kind, limit) {
  const parts = kind === 'png' ? packedInPng(b) : kind === 'page' ? pdfStreams(b, limit) : kind === 'binary' ? packedInEmf(b) : packedInSvg(b);
  for (const part of parts) {
    const [packed, attached] = kind === 'page' ? part : [part, false];
    let data = unpack(packed, kind === 'binary' ? inflateRawSync : inflateSync, limit);
    // (a PDF's own pages and pictures may be any size; they are passed over)
    if (data === 'large' && kind === 'page' && !attached && limit.left > 0) continue;
    if (data === 'large') { yield { data, kind: '', attached }; return; }
    // (a file attached to a PDF may stand as it is; other data that can't be unpacked is damaged)
    if (data === null && kind !== 'page') continue;
    data ??= packed;
    yield { data, kind: kindOf(data), attached };
  }
  if (kind !== 'text') return;
  for (const data of writtenOut(b)) {
    const is = kindOf(data);
    // (a metafile in a CDXML file may be packed)
    const inner = is ? data : unpack(data, inflateSync, limit);
    if (inner === 'large') { yield { data: inner, kind: '' }; return; }
    if (inner) yield { data: inner, kind: is || kindOf(inner) };
  }
}
