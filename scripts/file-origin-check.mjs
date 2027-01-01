// Which program made each file: no drawing, Office file, PDF or metafile in the repository may be
// one that ChemDraw, Word, PowerPoint, Excel or another commercial program made (CONTRIBUTING.md,
// "What not to contribute"). Run it from the repository root: node scripts/file-origin-check.mjs
//
// It reads the name a program leaves in the files it saves, in every tracked file of those kinds
// and in every file packed inside one (a Word file's embedded drawings, the pictures drawn for them):
//   1. CDXML: the CreationProgram attribute; Marvin's name in its own XML files;
//   2. CDX, on its own or in an embedded object: the CreationProgram property;
//   3. Office files: Application in docProps/app.xml, OpenDocument's generator, RTF's generator;
//   4. molfiles, SD and reaction files: the program on each record's header line;
//   5. PDF, Illustrator and PostScript files: Creator and Producer, and the same in their XMP data;
//   6. PNG pictures: their text; and in the other binary files, a program's name with its version
//      (as metafiles carry it);
//   7. the drawing Chemweave keeps packed inside a picture it exports (PNG, SVG, PDF, EMF), and any
//      other packed text of a PNG or file attached to a PDF: read as the file it is;
//   8. pictures written out as hex in Rich Text and CDXML files, or as a data: address in an SVG.
// A file that names no program passes: it can't be told from one written by hand. The name an
// embedded object is opened with (ChemDraw.Document.6.0) says nothing about who made it and passes.
// Drawings typed out as text inside a test are not read: write those by hand. Nor are other
// pictures (JPEG, GIF), which rarely name a program.
//
// There is no list of exceptions. Draw the file again in Chemweave, or build it in the test.
// Exit code 1 and one line per problem when anything is found.

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gunzipSync, inflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { isMain } from './is-main.mjs';
import { insideOf, kindOf, pngText, textOf, unpack, unpackingLimit } from './inside-files.mjs';

/** Names commercial programs give themselves in the files they save. */
const COMMERCIAL = /chem(?:bio)?\s?draw|chem(?:bio)?\s?office|chem3d|cambridgesoft|perkin\s?elmer|revvity|marvin|chemaxon|isis[/ ]?draw|symyx|accelrys|biovia|mestrenova|mestrelab|topspin|microsoft|msftedit|adobe (?:acrobat|illustrator|indesign|photoshop|imageready|pdf library)|acrobat|coreldraw|keynote|acd\/labs/i;
/** The same on a molfile's header line, where names are cut to eight letters. */
const ON_HEADER = /chem(?:bio)?draw|marvin|mrv\d|-isis-|accldraw|smmxdraw|symyx|accelrys|biovia|chem3d|acd\/?labs/i;
/**
 * The same names as they stand in the middle of a binary file: with a version after them, or for
 * Office the whole of a text (the application's name in an .xls file's properties). "Microsoft Excel
 * 97-Tabelle" is the type LibreOffice gives every .xls file it writes, not a maker's name.
 */
const IN_BINARY = /(?:Chem(?:Bio)?Draw|Chem(?:Bio)?Office|Chem3D|MarvinSketch|ISIS\/Draw|BIOVIA Draw|MestReNova)(?: [A-Za-z]+){0,3} (?:v|version )?\d[\d.]*|Microsoft\u00ae? (?:Office )?(?:Word|Excel|PowerPoint|Visio)(?=\0| \d{1,4}(?![\d-]))(?: [\d.]+)?/;

const ZIP = /\.(doc[xm]|dot[xm]|xls[xmb]|xlt[xm]|ppt[xm]|pot[xm]|pps[xm]|vsdx|od[tspg]|chemsi|zip)$/i;
const GZIP = /\.(emz|wmz|svgz|gz)$/i;
const TEXT = /\.(cdxml|cml|mrv|ket|svg|rtf)$/i;
const MOLFILE = /\.(mol|sdf|sd|rxn|rdf)$/i;
/** Files read as text: those, and drawings kept as text in a packed project's JSON or in a slide's tags. */
const isMarkup = (name) => TEXT.test(name) || /!.*(?:\.json|\/tags\/[^/]*\.xml)$/i.test(name);
const PAGE = /\.(pdf|ai|eps|ps)$/i;
const BINARY = /\.(cdx|cds|skc|bin|ole|emf|wmf|doc|xls|ppt|mnova)$/i;
/** The kinds of file the check reads. */
export const isRead = (name) => [ZIP, GZIP, TEXT, MOLFILE, PAGE, BINARY, /\.png$/i].some((k) => k.test(name));

const DEPTH = 4;
const CDX_MAGIC = 'VjCD0100';

/** The CreationProgram property of each CDX document in `bytes` (the whole file, or inside an embedded object). */
export function cdxCreators(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  for (let at = b.indexOf(CDX_MAGIC); at >= 0; at = b.indexOf(CDX_MAGIC, at + 8)) {
    // the header (22 bytes), the document's tag and id, then its properties up to its first object
    let p = at + 22;
    if (p + 6 <= b.length && b.readUInt16LE(p) === 0x8000) p += 6;
    while (p + 4 <= b.length) {
      const tag = b.readUInt16LE(p);
      if (tag === 0 || tag >= 0x8000) break;
      let len = b.readUInt16LE(p + 2);
      p += 4;
      if (len === 0xffff) { if (p + 4 > b.length) break; len = b.readUInt32LE(p); p += 4; }
      if (tag === 0x0003) {
        // a string: a count of style runs, the runs (10 bytes each), the text
        const s = b.subarray(p, p + len), runs = s.length >= 2 ? s.readUInt16LE(0) : 0;
        out.push(s.subarray(Math.min(s.length, 2 + runs * 10)).toString('latin1'));
      }
      p += len;
    }
  }
  return out;
}

/** XML text with the letters and digits written as numbers (&#68;) as themselves. */
const plain = (s) => s.replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (m, h, d) => { const c = h ? parseInt(h, 16) : Number(d); return c > 32 && c < 127 && c !== 34 && c !== 39 ? String.fromCharCode(c) : m; });

/** The PDF string that starts at `at` in `s`: (text) with its escapes and inner brackets, or <hex>. */
function pdfString(s, at) {
  let raw = '';
  if (s[at] === '<') raw = Buffer.from((/^<([0-9a-fA-F\s]{0,2000})/.exec(s.slice(at, at + 2002))?.[1] ?? '').replace(/\s/g, ''), 'hex').toString('latin1');
  else if (s[at] === '(') {
    for (let i = at + 1, open = 1; i < s.length && i < at + 2000; i++) {
      if (s[i] === '\\') {
        const o = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4));
        raw += o ? String.fromCharCode(parseInt(o[0], 8) & 255) : s[i + 1] ?? '';
        i += o ? o[0].length : 1;
        continue;
      }
      if (s[i] === '(') open++;
      if (s[i] === ')' && !--open) break;
      raw += s[i];
    }
  }
  // (UTF-16 text says so with its first two bytes)
  return /^(?:\xfe\xff|\xff\xfe)/.test(raw) ? textOf(Buffer.from(raw, 'latin1')).slice(1) : raw;
}

/** The Creator and Producer of a PDF, Illustrator or PostScript file, in its own fields, its XMP data and its packed objects. */
function pageCreators(b, limit) {
  const out = [];
  const file = b.toString('latin1');
  const parts = [file];
  // objects packed together in a compressed stream (PDF 1.5)
  let last = -1;
  for (let at = file.indexOf('/ObjStm'); at >= 0; at = file.indexOf('/ObjStm', at + 7)) {
    const from = file.indexOf('stream', at), start = from + (file[from + 6] === '\r' ? 8 : 7);
    if (from < 0 || from > at + 2000) continue;
    if (start === last) continue;
    last = start;
    const data = unpack(b.subarray(start), inflateSync, limit, 8 << 20);
    if (data && data !== 'large') parts.push(data.toString('latin1'));
  }
  for (const s of parts) {
    for (const m of s.matchAll(/\/(Creator|Producer)\s{0,20}(?:(\d{1,9}) \d{1,5} R|(?=[(<]))/g)) {
      const at = m.index + m[0].length;
      if (m[2]) {
        // the object it points at: "12 0 obj" at the start of a line
        const head = `${m[2]} `;
        for (let i = file.indexOf(head); i >= 0; i = file.indexOf(head, i + 1)) {
          const obj = /^\d{1,9} \d{1,5} obj\s{0,20}/.exec(file.slice(i, i + 60));
          if (obj && !/\d/.test(file[i - 1] ?? '')) { out.push([m[1], pdfString(file, i + obj[0].length)]); break; }
        }
      } else out.push([m[1], pdfString(s, at)]);
    }
    for (const m of s.matchAll(/(?:xmp:CreatorTool|pdf:Producer)(?:>|=["'])([^<"']{1,200})/g)) out.push(['XMP', m[1]]);
    for (const m of s.matchAll(/^%%Creator:([^\r\n]{1,200})/gm)) out.push(['Creator', m[1].trim()]);
  }
  return out;
}

/** The header lines of a molfile, or of each record of an SD or reaction file: [line number, text]. */
function headerLines(text) {
  const lines = text.split(/\r\n?|\n/), out = [];
  const add = (i) => { if (lines[i] !== undefined) out.push([i + 1, lines[i]]); };
  if (!/^\$/.test(lines[0])) add(1);
  // a record starts after $$$$, a molecule after $MOL, a reaction at $RXN: its program is two lines on
  lines.forEach((l, i) => { if (/^\$(?:\$\$\$|MOL|RXN|MFMT|RFMT)/.test(l)) add(i + 2); });
  return out;
}

/** The programs a file names as its maker, as [where in it, name]. */
function creators(bytes, name, limit) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  const all = (text, re, what) => { for (const m of text.matchAll(re)) out.push([what, m[1] ?? m[2]]); };
  if (/(?:^|[/!])docProps\/app\.xml$/i.test(name)) all(textOf(b), /<(?:\w{1,20}:)?Application(?:\s[^>]{0,200})?>([^<]{0,200})/g, 'Application');
  else if (/(?:^|[/!])meta\.xml$/i.test(name)) all(textOf(b), /<meta:generator>([^<]{0,200})/g, 'generator');
  else if (MOLFILE.test(name)) for (const [n, l] of headerLines(b.toString('latin1'))) { if (ON_HEADER.test(l)) out.push([`line ${n}`, l.trim()]); }
  if (isMarkup(name)) {
    const text = plain(textOf(b));
    all(text, /\bCreationProgram\s{0,20}=\s{0,20}(?:(?:\\?"|&quot;)([^"\\&]{0,200})|'([^']{0,200}))/g, 'CreationProgram');
    all(text, /xmp:CreatorTool(?:>|=\\?["'])([^<"'\\]{1,200})/g, 'XMP');
    all(text, /<!--\s{0,20}(?:Generator|Creator):([^>]{0,200})/gi, 'generator');
    all(text, /\{\\\*\\generator ([^;}]{0,200})/g, 'generator');
    // (Chemweave's Marvin files name the format's version, which other programs look for, and then themselves)
    for (const m of text.slice(0, 5000).matchAll(/<(?:cml|MDocument)\b[^>]{0,500}?\sversion\s{0,20}=\s{0,20}\\?["'](ChemAxon[^"'>\\]{0,100})/g)) if (!m[1].endsWith(', generated by Chemweave')) out.push(['version', m[1]]);
  } else if (PAGE.test(name)) out.push(...pageCreators(b, limit));
  else if (/\.png$/i.test(name)) { const m = COMMERCIAL.exec(String(pngText(b))); if (m) out.push(['text', m[0]]); }
  else if (BINARY.test(name)) {
    for (const c of cdxCreators(bytes)) out.push(['CreationProgram', c]);
    // (UTF-16 text starts on an even or an odd byte)
    for (const t of [b.toString('latin1'), b.toString('utf16le'), b.subarray(1).toString('utf16le')]) { const m = IN_BINARY.exec(t); if (m) out.push(['text', m[0]]); }
  }
  return out;
}

/** The problems of the files and texts kept inside a picture, a PDF, an object with a picture in it or a text file. */
function insideProblems(b, name, depth, limit) {
  const kind = /\.png$/i.test(name) ? 'png' : PAGE.test(name) ? 'page' : BINARY.test(name) ? 'binary' : isMarkup(name) ? 'text' : '';
  const out = [];
  if (kind) for (const { data, kind: is } of insideOf(b, kind, limit)) {
    if (data === 'large') out.push(`${name}: what is packed inside is too large to be read`);
    else if (is && depth <= 0) return [`${name}: packed inside too many other files to be read`];
    else if (is) out.push(...originProblems(data, `${name}!inside${is}`, depth - 1, limit));
    else if (kind === 'png') {
      const m = COMMERCIAL.exec(textOf(data));
      if (m) out.push(`${name}: made by "${m[0]}" (text)`);
    }
  }
  return out;
}

/** The files packed in a zip, or null when it can't be read as one. */
function unpacked(bytes) {
  try { return Object.entries(unzipSync(bytes)); } catch { return null; }
}

/** One line for each commercial program a file, or a file packed inside it, says it was made by. */
export function originProblems(bytes, name, depth = DEPTH, limit = unpackingLimit()) {
  if (GZIP.test(name)) {
    const data = unpack(bytes, gunzipSync, limit, 256 << 20);
    if (data === 'large') return [`${name}: what is packed inside is too large to be read`];
    if (!data) return [];
    const inner = name.replace(GZIP, (e) => ({ '.emz': '.emf', '.wmz': '.wmf', '.svgz': '.svg' })[e.toLowerCase()] ?? '');
    return originProblems(data, isRead(inner) ? inner : `${inner}${kindOf(data)}`, depth, limit);
  }
  if (ZIP.test(name)) {
    if (depth <= 0) return [`${name}: packed inside too many other files to be read`];
    return (unpacked(bytes) ?? []).flatMap(([part, data]) => originProblems(data, `${name}!${part}`, depth - 1, limit));
  }
  const out = creators(bytes, name, limit).filter(([at, v]) => at.startsWith('line ') || COMMERCIAL.test(v)).map(([at, v]) => `${name}: made by "${v.slice(0, 60)}" (${at})`);
  out.push(...insideProblems(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), name, depth, limit));
  if (BINARY.test(name) && depth > 0) {
    // an Office file kept whole inside an embedded object
    const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const from = b.indexOf('PK\x03\x04', 0, 'latin1'), end = b.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    if (from >= 0 && end > from) for (const [part, data] of unpacked(b.subarray(from, end + 22)) ?? []) out.push(...originProblems(data, `${name}!${part}`, depth - 1, limit));
  }
  return [...new Set(out)];
}

function main() {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0').filter(isRead);
  const problems = files.flatMap((f) => {
    let bytes;
    try { bytes = readFileSync(f); } catch { return []; }
    return originProblems(bytes, f);
  });
  for (const p of problems) console.log(p);
  console.log(problems.length ? `\n${problems.length} file(s) made by a commercial program. Draw the file again in Chemweave or build it in the test (CONTRIBUTING.md, What not to contribute).`
    : `File origin check: ${files.length} files, none made by a commercial program.`);
  return problems.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(main());
