// Which program made each file: no drawing, Office file, PDF or metafile in the repository may be
// one that ChemDraw, Word, PowerPoint, Excel or another commercial program made (CONTRIBUTING.md,
// "What not to contribute"). Run it from the repository root: node scripts/file-origin-check.mjs
//
// It reads the name a program leaves in the files it saves, in every tracked file of those kinds
// and in every file packed inside one (a Word file's embedded drawings, the pictures drawn for them):
//   1. CDXML: the CreationProgram attribute;
//   2. CDX, on its own or in an embedded object: the CreationProgram property;
//   3. Office files: Application in docProps/app.xml, and OpenDocument's generator;
//   4. molfiles, SD and reaction files: the program name on the header line;
//   5. PDF: Creator and Producer; and in any of the binary files, a program's name with its version
//      (as metafiles carry it).
// A file that names no program passes: it can't be told from one written by hand. The name an
// embedded object is opened with (ChemDraw.Document.6.0) says nothing about who made it and passes.
// Drawings typed out as text inside a test are not read: write those by hand.
//
// There is no list of exceptions. Draw the file again in Chemweave, or build it in the test.
// Exit code 1 and one line per problem when anything is found.

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { unzipSync } from 'fflate';
import { isMain } from './is-main.mjs';

/** Names commercial programs give themselves in the files they save. */
const COMMERCIAL = /chem(?:bio)?\s?draw|chem(?:bio)?\s?office|chem3d|marvin|chemaxon|isis[/ ]?draw|symyx|accelrys|biovia|mestrenova|topspin|microsoft|adobe (?:acrobat|illustrator|indesign|photoshop|pdf library)|acrobat|coreldraw|keynote|quartz pdfcontext/i;
/**
 * The same names as they stand in the middle of a binary file: with a version after them, or for
 * Office the whole of a text (the application's name in an .xls file's properties). "Microsoft Excel
 * 97-Tabelle" is the type LibreOffice gives every .xls file it writes, not a maker's name.
 */
const IN_BINARY = /(?:Chem(?:Bio)?Draw|Chem(?:Bio)?Office|Chem3D|MarvinSketch|ISIS\/Draw|BIOVIA Draw|MestReNova)(?: [A-Za-z]+){0,3} (?:v|version )?\d[\d.]*|Microsoft\u00ae? (?:Office )?(?:Word|Excel|PowerPoint|Visio)(?=\0| (?:for )?(?:\d{2,4}(?![\d-])|[A-Z]))[^\0]{0,20}/;

const ZIP = /\.(docx|dotx|docm|xlsx|xltx|xlsm|pptx|potx|ppsx|pptm|odt|ods|odp|odg|chemsi|zip)$/i;
const TEXT = /\.(cdxml|cml|mrv|ket|svg|mol|sdf|rxn|rdf)$/i;
const BINARY = /\.(cdx|cds|skc|bin|ole|emf|wmf|doc|xls|ppt|pdf|ai|eps|mnova)$/i;
/** The kinds of file the check reads. */
export const isRead = (name) => ZIP.test(name) || TEXT.test(name) || BINARY.test(name);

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

/** The programs a file names as its maker, as [where in it, name]. */
function creators(bytes, name) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  if (/(?:^|[/!])docProps\/app\.xml$/i.test(name)) for (const m of b.toString('utf8').matchAll(/<(?:\w+:)?Application>([^<]*)</g)) out.push(['Application', m[1]]);
  else if (/(?:^|[/!])meta\.xml$/i.test(name)) for (const m of b.toString('utf8').matchAll(/<meta:generator>([^<]*)</g)) out.push(['generator', m[1]]);
  else if (/\.(mol|sdf|rxn|rdf)$/i.test(name)) {
    // a molfile's second line, a reaction file's third: initials, program, date
    b.toString('latin1').split(/\r\n?|\n/).forEach((l, i) => { if (COMMERCIAL.test(l) && !/^[>$]/.test(l)) out.push([`line ${i + 1}`, l.trim()]); });
  } else if (TEXT.test(name)) {
    const text = (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8'));
    for (const m of text.matchAll(/\bCreationProgram\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out.push(['CreationProgram', m[1] ?? m[2]]);
    for (const m of text.matchAll(/<!--\s*(?:Generator|Creator):\s*([^>]*?)-->/gi)) out.push(['generator', m[1]]);
  } else if (BINARY.test(name)) {
    for (const c of cdxCreators(bytes)) out.push(['CreationProgram', c]);
    const latin = b.toString('latin1');
    if (/\.pdf$/i.test(name)) for (const m of latin.matchAll(/\/(Creator|Producer)\s*\(((?:[^()\\]|\\.)*)\)/g)) out.push([m[1], m[2].replace(/\0/g, '')]);
    // UTF-16 text starts on an even or an odd byte
    for (const t of [latin, b.toString('utf16le'), b.subarray(1).toString('utf16le')]) { const m = IN_BINARY.exec(t); if (m) out.push(['text', m[0]]); }
  }
  return out;
}

/** One line for each commercial program a file, or a file packed inside it, says it was made by. */
export function originProblems(bytes, name, depth = DEPTH) {
  if (ZIP.test(name)) {
    let files;
    try { files = unzipSync(bytes); } catch { return []; }
    return depth <= 0 ? [] : Object.entries(files).flatMap(([part, data]) => originProblems(data, `${name}!${part}`, depth - 1));
  }
  const seen = new Set();
  return creators(bytes, name).filter(([, v]) => COMMERCIAL.test(v)).map(([at, v]) => `${name}: made by "${v.slice(0, 60)}" (${at})`)
    .filter((l) => !seen.has(l) && seen.add(l));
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
