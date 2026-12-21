// Standing rule R8: chemistry values in tests come from a cited outside source, never from running
// the code under test. Until now only the pull request template asked for it (B12), and hand-written
// expected SMILES kept coming back wrong (#795, coordinators #701/#393/#180; #1138's 256 wrong
// Kekulé forms). This check reads the lines a branch adds to test files and, on each line that
// expects a SMILES or a mass (an expect, a toBe/toEqual, an expected or want value), asks for a
// source within the eight lines above it or on the line itself: a PubChem CID, a DOI, a book, a
// web page, "Source:"/"Ref:", or "no source needed: <why>" (for a value that is no chemistry fact,
// such as the code's own output read back). It checks only added lines, so older tests stay as
// they are until someone changes them.
//   node scripts/smiles-citation-check.mjs [<base>]      (base: origin/staging)
// Run by npm run precheck and on every pull request (.github/workflows/ci.yml, job "test sources").
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

/** A comment that cites a source (or says why none is needed); only comments are read for it, so code such as `source: x` or an XML namespace's http:// isn't taken for one. */
export const CITES = /\b(Pub[Cc]hem|CID[\s:#]*\d|CAS\b|ChemSpider|ChEBI|NIST|IUPAC|CRC Handbook|CRC\b|Merck Index|Reaxys|doi\b|DOI|ISBN|Miessler|Clayden|March's|Pretsch|Silverstein|[Tt]extbook|Wikipedia|[Ss]ources?:|[Rr]ef(?:erence)?s?[.:]|https?:\/\/|[Nn]o source needed:)/;

/** A line that states what a test expects. */
const EXPECTS = /\b(expect|toBe|toEqual|toStrictEqual|toContain|toMatch|toBeCloseTo|expected|want|wants)\b/;

/** A line about a mass. */
const MASS_WORD = /mass|m\/z|\bmz\b|\bmw\b|monoisotopic|molecular ?weight|formulaWeight/i;

/** Element symbols a SMILES may write outside brackets (the organic subset) and aromatic ones. */
const ORGANIC = /^(Cl|Br|B|C|N|O|P|S|F|I|b|c|n|o|p|s|\*)/;

/**
 * Whether `s` reads as a SMILES of at least three atoms: organic-subset atoms, bracket atoms, ring
 * digits, bonds, branches and dots, with an upper-case or bracket atom or a ring digit (so "noon"
 * and "cocoon" are words), and something only SMILES writes (a bond, branch, bracket, ring digit)
 * or six or more atoms.
 */
export function looksLikeSmiles(s) {
  if (s.length < 3 || s.length > 400 || !/^[A-Za-z0-9@+\-[\]()=#$\\/%.:*]+$/.test(s)) return false;
  // (one bond written as - or :, or a charge alone, doesn't make a word a SMILES: NO-OP, INFO:, I-II;
  // two or more - bonds do (C-C-C-C), and so does a dot between two parts that each have an
  // upper-case atom (CCC.O, CCN.Cl))
  let atoms = 0, i = 0, upper = false, special = false, dashes = 0, partUpper = false, dotParts = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    if (rest[0] === '[') {
      const end = rest.indexOf(']');
      if (end < 2 || !/^\[\d*[A-Z][a-z]?|^\[\d*[bcnops]|^\[\d*se|^\[\d*as/.test(rest)) return false;
      atoms++; upper = partUpper = true; special = true; i += end + 1; continue;
    }
    const m = ORGANIC.exec(rest);
    if (m) { atoms++; if (/[A-Z*]/.test(m[0][0])) upper = partUpper = true; i += m[0].length; continue; }
    if (/^%\d\d/.test(rest)) { special = upper = true; i += 3; continue; }
    if (/^\d/.test(rest)) { if (!atoms) return false; special = upper = true; i++; continue; }
    if (/^[-=#$\\/().:@+]/.test(rest)) {
      if (!atoms && rest[0] !== '(') return false;
      if (/[=#$\\/()@]/.test(rest[0])) special = true;
      if (rest[0] === '-' && ++dashes >= 2) special = true;
      if (rest[0] === '.') { if (partUpper) dotParts++; partUpper = false; }
      i++; continue;
    }
    return false;
  }
  if (dotParts && partUpper) special = true;
  return atoms >= 3 && upper && (special || atoms >= 6);
}

/** The string literals on a line ('…', "…" and `…` with nothing interpolated). */
export function literals(line) {
  const out = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\$]|\\.)*)`/g;
  let m;
  while ((m = re.exec(line))) out.push((m[1] ?? m[2] ?? m[3]).replace(/\\\\/g, '\\'));
  return out;
}

/** A line split into its code and its comment (a // outside any string, or a block comment's line). */
export function split(line) {
  // (a block comment that ends on its own line leaves code after it: /* note */ expect(…))
  const lead = /^\s*\/\*.*?\*\//.exec(line);
  if (lead) { const rest = split(line.slice(lead[0].length)); return { code: rest.code, comment: `${lead[0]} ${rest.comment}` }; }
  if (/^\s*(\/\*|\*)/.test(line)) return { code: '', comment: line };
  const re = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\/\/|\/\*/g;
  let m;
  while ((m = re.exec(line))) if (m[0] === '//' || m[0] === '/*') return { code: line.slice(0, m.index), comment: line.slice(m.index) };
  return { code: line, comment: '' };
}

/** A six- or eight-digit color written in upper-case hex: FFC000 or C0C0C0, or CCCCCC on a line about a color (alone it is hexane). */
const HEX_COLOR = /^[0-9A-F]{6}([0-9A-F]{2})?$/;
// (as words or parts of camelCase names, so fillColor and hexValue count but hexane and cyclohexane don't)
const COLOR_WORD = /(?<![a-z])(?:[Cc]olou?r|[Ff]ill|[Ss]troke|rgba?|RGBA?|[Hh]ex|HEX|[Ss]hade|[Ff]ont|bg|BG|[Bb]ackground|[Bb]order)(?![a-z])/;

/** A line that is a row of data (an array or object item), as in a table of cases a test checks. */
const ROW = /^\s*[[{'"`]/;
/** What a block of cases says it is for: a table checked by it.each or a loop of expects. */
const TABLE = /\b(it|test|describe)\.each\b|\b(cases|expected|want|wants|table)\b/;

/**
 * Whether the rows just above belong to a table of cases: walking up from the nearest line, the
 * first line that names a table says yes, and the end of a statement (a line ending in ;) or the
 * start of a test says no, so every row of a long it.each table counts, not just the first few.
 */
export function inTable(above) {
  for (let k = above.length - 1; k >= 0; k--) {
    const c = split(above[k]).code;
    if (/;\s*$/.test(c) || /^\s*(it|test|describe)\s*\(/.test(c)) return false;
    if (TABLE.test(c)) return true;
  }
  return false;
}

/** Whether an expect's argument is a value written out (a literal, number or array of them) rather than the code under test: no call in it once its strings are left out. */
function writtenOut(arg) {
  return !/[\w$\])]\s*\(/.test(arg.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''"));
}

/**
 * What a line expects that needs a source: a SMILES, or a mass with three or more decimals.
 * `above` is the lines before it (nearest last): a data row counts when it is in a table of cases
 * (inTable), and a mass when a mass word is on the line or two above.
 */
export function chemistryValue(line, above = []) {
  let { code } = split(line);
  const near = (n) => above.slice(-n).map((l) => split(l).code).join('\n');
  if (!EXPECTS.test(code) && !(ROW.test(code) && inTable(above))) return null;
  const color = COLOR_WORD.test(code), massy = MASS_WORD.test(code);
  // in expect(f(input)).toBe(value) only the value is expected: what is passed in is the input.
  // But expect('CC(=O)O').toBe(writeSmiles(doc)) writes the expected value inside expect(), so an
  // expect() argument with no call in it counts too.
  const open = /\bexpect\s*\(/.exec(code);
  const matcher = /\)\s*(?:\.\s*(?:not|resolves|rejects)\s*)*\.\s*to[A-Z]\w*\s*\(/.exec(code);
  if (open && matcher && matcher.index > open.index && !writtenOut(code.slice(open.index + open[0].length, matcher.index))) code = code.slice(matcher.index);
  const smi = literals(code).find((l) => looksLikeSmiles(l) && !(HEX_COLOR.test(l) && (color || /[ADE0]/.test(l))));
  if (smi) return `the SMILES ${smi}`;
  if (massy || MASS_WORD.test(near(2))) { const m = /(?<![\w.])\d{1,4}\.\d{3,}(?![\w.])/.exec(code); if (m) return `the mass ${m[0]}`; }
  return null;
}

/** Where the code that works out chemistry values lives: a test's expected value made by calling it is the code checking itself. */
const CHEM_SOURCE = /^(?:\.\.\/)+src\/(?:chem\/|kb\/|si\/(?:chem|ms-|nmr)|text\/chemtext|sheet\/isotopes)/;

/** The names a test file imports from the chemistry code (CHEM_SOURCE); a namespace import `* as c` adds "c.*". */
export function chemImports(text) {
  const out = new Set();
  const re = /^import\s+(type\s+)?(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\}|\*\s*as\s+([A-Za-z_$][\w$]*))?\s*from\s*['"]([^'"]+)['"]/gm;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] || !CHEM_SOURCE.test(m[5])) continue;
    if (m[2]) out.add(m[2]);
    if (m[4]) out.add(`${m[4]}.*`);
    for (const part of (m[3] ?? '').split(',')) { const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop(); if (name && !/^type\s/.test(part.trim())) out.add(name); }
  }
  return out;
}

const STRINGS = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\$]|\\.)*`/g;
const isChem = (name, names) => names.has(name) || (name.includes('.') && names.has(`${name.split('.')[0]}.*`));

/**
 * The chemistry function `text` starts by calling on inputs that are all written out (literals, an
 * object of literals, and calls of the chemistry code on such inputs), past a wrapper that only
 * reshapes the value ([…], +, Math.round(…), Number(…)); or null.
 */
export function writtenOutCall(text, names) {
  const t = text.replace(/^\s*(?:await\s+)?(?:\[\s*|[+-]\s*|(?:Math\.\w+|Number|String|BigInt)\s*\(\s*)*/, '');
  const call = /^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?)\s*\(/.exec(t);
  if (!call || !isChem(call[1], names)) return null;
  // (the call's inputs, up to its closing parenthesis)
  let depth = 0, end = -1;
  const start = call[0].length - 1;
  for (let k = start; k < t.length; k++) { const ch = t[k]; if (ch === '(') depth++; else if (ch === ')' && --depth === 0) { end = k; break; } }
  const args = t.slice(start + 1, end < 0 ? undefined : end).replace(STRINGS, "''");
  const bare = args.replace(/\b(?:true|false|null|undefined)\b/g, '')
    .replace(/[A-Za-z_$][\w$]*\s*:(?!:)/g, '') // (an option's name: { charge: 1 })
    .replace(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?(?=\s*\()/g, (n) => (isChem(n, names) ? '' : n));
  return /[A-Za-z_$]/.test(bare.replace(/''/g, '')) ? null : call[1];
}

/**
 * Whether a line's expected value is made by the chemistry code itself from a fixed input:
 * expect(x).toBe(exactMass('C6H6')) or const expected = writeSmiles(parse('CCO')). Comparing two
 * spellings the code reads alike (expect(f('P 2_1/c')).toBe(f('P 21/c'))) is a test that it treats
 * them the same, and comparing results for inputs that aren't written out (mass(turned), mass(drawn))
 * a test that it doesn't change; neither is counted.
 */
export function selfReference(line, names) {
  if (!names.size) return null;
  const { code: raw } = split(line);
  // (found with the strings blanked, the same length, so text inside a string isn't read as code)
  const code = raw.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (q) => q[0] + ' '.repeat(q.length - 2) + q[0]);
  let value = null;
  const matcher = /\)\s*(?:\.\s*(?:not|resolves|rejects)\s*)*\.\s*to(?:Be|Equal|StrictEqual|BeCloseTo|Contain|Match)\s*\(/.exec(code);
  const open = /\bexpect\s*\(/.exec(code);
  if (matcher && open) {
    if (writtenOutCall(raw.slice(open.index + open[0].length, matcher.index + 1), names)) return null;
    value = raw.slice(matcher.index + matcher[0].length);
  }
  const decl = /\b(?:const|let)\s+(?:expected|want|wants|expect\w*)\s*(?::[^=]+)?=\s*(.*)$/.exec(code);
  if (!value && decl) value = raw.slice(decl.index + decl[0].length - decl[1].length);
  if (!value) return null;
  const name = writtenOutCall(value, names);
  return name ? `an expected value made by ${name}() itself` : null;
}

/** Whether line `i` (0-based) of `lines` has a source on it or within the eight lines above. */
export function cited(lines, i) {
  for (let k = i; k >= Math.max(0, i - 8); k--) if (CITES.test(split(lines[k]).comment)) return true;
  return false;
}

/** The problems in one file's new text, for the line numbers (1-based) the branch added. */
export function problems(path, text, added) {
  const lines = text.split('\n');
  const names = chemImports(text);
  const out = [];
  for (const n of added) {
    const what = selfReference(lines[n - 1] ?? '', names) ?? chemistryValue(lines[n - 1] ?? '', lines.slice(Math.max(0, n - 301), n - 1));
    if (what && !cited(lines, n - 1)) out.push(`${path}:${n}: ${what} has no source within eight lines above it (R8: a PubChem CID, DOI, book or "no source needed: <why>"; a value the code under test works out is not a source)`);
  }
  return out;
}

/** The added line numbers of each file in a unified diff with no context (git diff -U0). */
export function addedLines(diff) {
  const files = new Map();
  let cur = null;
  for (const line of diff.split('\n')) {
    let m;
    if ((m = /^\+\+\+ b\/(.*)$/.exec(line))) { cur = m[1]; files.set(cur, files.get(cur) ?? []); continue; }
    if (line.startsWith('+++ ')) { cur = null; continue; }
    if (cur && (m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line))) {
      const start = Number(m[1]), count = m[2] === undefined ? 1 : Number(m[2]);
      for (let k = 0; k < count; k++) files.get(cur).push(start + k);
    }
  }
  return files;
}

const TEST_FILE = /^tests\/.*\.(ts|tsx|mts|js|mjs)$/;

export function main(argv = process.argv.slice(2)) {
  const base = argv[0] ?? 'origin/staging';
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 256 << 20 });
  try { git('rev-parse', '--verify', '-q', base); } catch { console.error(`No ${base} here: run git fetch origin staging (or name the base).`); return 2; }
  // (the branch's own changes against where it left the base, committed or not)
  const from = git('merge-base', base, 'HEAD').trim();
  // (a test file renamed or split keeps its old lines: only what is new in it counts)
  const diff = git('diff', '-U0', '-M', '--diff-filter=AMR', from, '--', 'tests/');
  const files = addedLines(diff);
  // (a new test file git doesn't know yet: every line of it)
  for (const path of git('ls-files', '--others', '--exclude-standard', '--', 'tests/').split('\n').filter(Boolean)) {
    if (TEST_FILE.test(path) && !files.has(path)) files.set(path, readFileSync(path, 'utf8').split('\n').map((_, i) => i + 1));
  }
  const out = [];
  for (const [path, added] of files) {
    if (!TEST_FILE.test(path) || !added.length) continue;
    if (!existsSync(path)) continue;
    out.push(...problems(path, readFileSync(path, 'utf8'), added));
  }
  if (out.length) {
    console.log(`R8: ${out.length} expected chemistry value${out.length === 1 ? '' : 's'} without a source:\n  ${out.join('\n  ')}`);
    return 1;
  }
  console.log('R8: every expected SMILES and mass this branch adds to the tests has a source.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
