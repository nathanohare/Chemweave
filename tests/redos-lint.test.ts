// Regular expressions that can take seconds on one bad line. A JavaScript regular expression tries
// every way a pattern can match before it gives up, so a repeat inside a repeat that can take the
// same text ((\w+\s?)+, (a|a)*), or two repeats side by side that can take the same characters
// (\s*,?\s*, \d+\d*), runs in a time that grows with the length of the line, exponentially for the
// first kind. A file with one long line (a pasted log, a minified XML part, a huge cell) then hangs
// the app. Each such pattern needs to be rewritten (one repeat, or repeats that can't take the same
// characters: \s*(?:,\s*)?) or to say why its input stays short, in a comment on its line or the
// line above: `// redos-ok: <why>`. KNOWN holds the patterns there were when the check began, per
// file; a file may not gain one, and a file that loses one must lower its number (the list only
// shrinks). See docs/developers.md, Checks for the standing rules.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

/** Patterns per file that could backtrack when the check began. */
export const KNOWN: Record<string, number> = {
  'src/chem/bench.ts': 7,
  'src/chem/cif.ts': 1,
  'src/chem/crystal.ts': 1,
  'src/chem/nmr/check.ts': 1,
  'src/chem/pubchem.ts': 1,
  'src/chem/qm-output.ts': 1,
  'src/chem/stereo.ts': 2,
  'src/chem/stoichiometry.ts': 3,
  'src/editor/guides.ts': 1,
  'src/io/docx-read.ts': 1,
  'src/io/picture-drawing.ts': 1,
  'src/io/sd-text.ts': 2,
  'src/io/table-clip.ts': 1,
  'src/io/xlsx-ole.ts': 1,
  'src/kb/compounds.ts': 6,
  'src/kb/tables.ts': 1,
  'src/library/online.ts': 1,
  'src/model.ts': 1,
  'src/render/images.ts': 3,
  'src/si/blocks.ts': 1,
  'src/si/checks.ts': 2,
  'src/si/chem.ts': 1,
  'src/si/chemtext.ts': 1,
  'src/si/manuscript.ts': 3,
  'src/si/ms-parse.ts': 1,
  'src/si/ms-reports.ts': 1,
  'src/si/picture-edit.ts': 1,
  'src/si/si-import.ts': 1,
  'src/text/chemtext.ts': 1,
  'src/ui/para-rows.ts': 1,
  'src/ui/rich-field.ts': 1,
};

// ------------------------------------------------------------------ a small regular-expression reader

/**
 * A set of characters: the 128 ASCII codes, then one bit for the spaces above them (no-break space,
 * the typographic spaces, the line and paragraph separators) and one for every other character above them.
 */
type CharSet = boolean[];
const HIGH_SPACE = 128, HIGH = 129;
const HIGH_SPACES = [0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff];
const none = (): CharSet => new Array(130).fill(false);
const all = (): CharSet => new Array(130).fill(true);
const of = (s: string): CharSet => { let c = none(); for (const ch of s) c = range(ch.codePointAt(0)!, ch.codePointAt(0)!, c); return c; };
function range(a: number, b: number, c = none()): CharSet {
  for (let i = a; i <= Math.min(b, 127); i++) c[i] = true;
  if (b > 127) {
    const spaces = HIGH_SPACES.filter((x) => x >= a && x <= b).length;
    if (spaces) c[HIGH_SPACE] = true;
    if (b - Math.max(a, 128) + 1 > spaces) c[HIGH] = true;
  }
  return c;
}
const union = (a: CharSet, b: CharSet): CharSet => a.map((x, i) => x || b[i]);
// (the opposite of a set holds the other characters above ASCII too, as no set names them all)
const not = (a: CharSet): CharSet => a.map((x, i) => (i === HIGH ? true : !x));
const overlaps = (a: CharSet, b: CharSet): boolean => a.some((x, i) => x && b[i]);
const DIGIT = range(48, 57);
const WORD = union(union(range(65, 90), range(97, 122)), union(DIGIT, of('_')));
const SPACE = (() => { const c = of(' \t\n\r\v\f'); c[HIGH_SPACE] = true; return c; })();
const LINE_END = of('\n\r');

function foldCase(c: CharSet): CharSet {
  const out = c.slice();
  for (let i = 65; i <= 90; i++) if (c[i] || c[i + 32]) { out[i] = true; out[i + 32] = true; }
  return out;
}

interface Quant { min: number; max: number }
type Item =
  | { kind: 'char'; set: CharSet; q: Quant }
  | { kind: 'group'; alts: Item[][]; q: Quant; look: boolean }
  | { kind: 'empty'; q: Quant };

const ONCE: Quant = { min: 1, max: 1 };

/** Reads a pattern's source (without its slashes) into items; throws on what it doesn't know. */
export function parsePattern(src: string, flags = ''): Item[][] {
  let i = 0;
  const fold = flags.includes('i');
  const dotAll = flags.includes('s');
  const set = (c: CharSet) => (fold ? foldCase(c) : c);
  const escapeSet = (inClass: boolean): CharSet | 'assert' | 'backref' => {
    const ch = src[i++];
    switch (ch) {
      case 'd': return DIGIT; case 'D': return not(DIGIT);
      case 'w': return WORD; case 'W': return not(WORD);
      case 's': return SPACE; case 'S': return not(SPACE);
      case 'b': return inClass ? of('\b') : 'assert';
      case 'B': return 'assert';
      case 'n': return of('\n'); case 'r': return of('\r'); case 't': return of('\t');
      case 'f': return of('\f'); case 'v': return of('\v'); case '0': return of('\0');
      case 'c': i++; return range(0, 31);
      case 'x': { const n = parseInt(src.slice(i, i + 2), 16); i += 2; return range(n, n); }
      case 'u': {
        if (src[i] === '{') { const end = src.indexOf('}', i); const n = parseInt(src.slice(i + 1, end), 16); i = end + 1; return range(n, n); }
        const n = parseInt(src.slice(i, i + 4), 16); i += 4; return range(n, n);
      }
      case 'p': case 'P': {
        const end = src.indexOf('}', i); i = end + 1;
        // a Unicode class: letters, marks and so on, roughly; anything for its opposite
        return ch === 'p' ? union(union(range(65, 90), range(97, 122)), range(128, 0x10ffff)) : all();
      }
      case 'k': { const end = src.indexOf('>', i); i = end + 1; return 'backref'; }
      default:
        if (/[1-9]/.test(ch) && !inClass) { while (/[0-9]/.test(src[i] ?? '')) i++; return 'backref'; }
        return of(ch);
    }
  };
  const readClass = (): CharSet => {
    let negate = false;
    if (src[i] === '^') { negate = true; i++; }
    let c = none();
    // (in JavaScript a ] right after [ or [^ closes the class: [] takes nothing, [^] anything)
    while (i < src.length && src[i] !== ']') {
      let lo: CharSet | number;
      if (src[i] === '\\') { i++; const e = escapeSet(true); lo = e === 'assert' || e === 'backref' ? none() : e; }
      else lo = src.charCodeAt(i++);
      if (typeof lo === 'number' && src[i] === '-' && src[i + 1] !== ']' && i + 1 < src.length) {
        i++;
        let hi: number;
        if (src[i] === '\\') { i++; const e = escapeSet(true); hi = Array.isArray(e) ? e.lastIndexOf(true) : lo; if (hi > 127) hi = 0x10ffff; }
        else hi = src.codePointAt(i++)!;
        c = range(lo, hi, c);
      } else c = typeof lo === 'number' ? range(lo, lo, c) : union(c, lo);
    }
    i++; // ]
    return set(negate ? not(c) : c);
  };
  const readQuant = (): Quant => {
    const ch = src[i];
    let q: Quant | null = null;
    if (ch === '*') { q = { min: 0, max: Infinity }; i++; }
    else if (ch === '+') { q = { min: 1, max: Infinity }; i++; }
    else if (ch === '?') { q = { min: 0, max: 1 }; i++; }
    else if (ch === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (m) { q = { min: +m[1], max: m[2] ? (m[3] ? +m[3] : Infinity) : +m[1] }; i += m[0].length; }
    }
    if (!q) return ONCE;
    if (src[i] === '?') i++; // lazy: it still tries every way before it fails
    return q;
  };
  const readAlts = (): Item[][] => {
    const alts: Item[][] = [[]];
    while (i < src.length && src[i] !== ')') {
      const ch = src[i];
      if (ch === '|') { i++; alts.push([]); continue; }
      let item: Item;
      if (ch === '(') {
        i++;
        let look = false;
        if (src[i] === '?') {
          if (src[i + 1] === ':') i += 2;
          else if (src[i + 1] === '=' || src[i + 1] === '!') { i += 2; look = true; }
          else if (src[i + 1] === '<' && (src[i + 2] === '=' || src[i + 2] === '!')) { i += 3; look = true; }
          else if (src[i + 1] === '<') { i = src.indexOf('>', i) + 1; }
          else throw new Error(`unknown group at ${i} in /${src}/`);
        }
        const inner = readAlts();
        if (src[i] !== ')') throw new Error(`unclosed group in /${src}/`);
        i++;
        item = { kind: 'group', alts: inner, q: ONCE, look };
      } else if (ch === '[') { i++; item = { kind: 'char', set: readClass(), q: ONCE }; }
      else if (ch === '\\') {
        i++;
        const e = escapeSet(false);
        item = e === 'assert' ? { kind: 'empty', q: ONCE } : e === 'backref' ? { kind: 'char', set: all(), q: { min: 0, max: Infinity } } : { kind: 'char', set: set(e), q: ONCE };
      } else if (ch === '^' || ch === '$') { i++; item = { kind: 'empty', q: ONCE }; }
      else if (ch === '.') { i++; item = { kind: 'char', set: dotAll ? all() : not(LINE_END), q: ONCE }; }
      else { const cp = src.codePointAt(i)!; i += cp > 0xffff ? 2 : 1; item = { kind: 'char', set: set(range(cp, cp)), q: ONCE }; }
      const q = readQuant();
      if (q !== ONCE) item = { ...item, q };
      alts[alts.length - 1].push(item);
    }
    return alts;
  };
  const out = readAlts();
  if (i < src.length) throw new Error(`unmatched ) in /${src}/`);
  return out;
}

/** Whether an item can match no characters. */
function canBeEmpty(it: Item): boolean {
  if (it.kind === 'empty' || it.q.min === 0) return true;
  if (it.kind === 'group') return it.look || it.alts.some((a) => a.every(canBeEmpty));
  return false;
}

/** Every character an item can take. */
function charsOf(it: Item): CharSet {
  if (it.kind === 'char') return it.set;
  if (it.kind === 'group' && !it.look) return it.alts.flat().reduce((c, x) => union(c, charsOf(x)), none());
  return none();
}

const unbounded = (it: Item) => it.q.max === Infinity;
/** A group repeated often enough that the ways to split its text multiply: without bound, or ten times or more ({1,20}). */
const repeated = (it: Item) => it.q.max >= 10;

/** The characters a sequence can start with. */
function firstOfSeq(seq: Item[]): CharSet {
  let c = none();
  for (const it of seq) {
    c = union(c, firstOf(it));
    if (!canBeEmpty(it)) break;
  }
  return c;
}

/** The characters an item can start with. */
function firstOf(it: Item): CharSet {
  if (it.kind === 'char') return it.set;
  if (it.kind === 'group' && !it.look) return it.alts.reduce((c, a) => union(c, firstOfSeq(a)), none());
  return none();
}

/**
 * Whether one pass of a repeated group can split its text between passes in more than one way: an
 * item in it (at any depth, through groups that aren't repeated) repeats without bound, and
 * everything else the pass must match can be empty or can start with a character that item takes.
 * `rest` is what the pass must match around the sequence.
 */
function ambiguousPass(seq: Item[], rest: Item[]): boolean {
  for (const it of seq) {
    const others = [...rest, ...seq.filter((x) => x !== it)];
    if (it.kind === 'group' && !it.look && !unbounded(it)) {
      if (it.alts.some((a) => ambiguousPass(a, others))) return true;
      continue;
    }
    if (!unbounded(it)) continue;
    const set = charsOf(it);
    if (others.every((x) => canBeEmpty(x) || overlaps(firstOf(x), set))) return true;
  }
  return false;
}

/**
 * Whether an item can still stop the match once a repeat before it has taken its text: a character
 * it needs, a $ or \b, a lookahead.
 */
const fails = (it: Item): boolean => !canBeEmpty(it) || it.kind === 'empty' || (it.kind === 'group' && it.look);

/** A group whose own items stand beside its neighbours': (\s*)\s* is \s*\s* with brackets. (A lookahead takes no text; a group repeated without bound is compared whole.) */
const opens = (it: Item): it is Item & { kind: 'group' } => it.kind === 'group' && !it.look && !unbounded(it);

/** The characters of each repeat a sequence can end with, inside groups too. */
function lastRepeats(seq: Item[]): CharSet[] {
  const out: CharSet[] = [];
  for (let k = seq.length - 1; k >= 0; k--) {
    const it = seq[k];
    if (unbounded(it)) out.push(charsOf(it));
    else if (opens(it)) for (const a of it.alts) out.push(...lastRepeats(a));
    if (!canBeEmpty(it)) break;
  }
  return out;
}

/** The characters each repeat a sequence can start with starts with, inside groups too, and whether it or something after it in the sequence can fail. */
function firstRepeats(seq: Item[]): { set: CharSet; fails: boolean }[] {
  const out: { set: CharSet; fails: boolean }[] = [];
  for (let k = 0; k < seq.length; k++) {
    const it = seq[k];
    const after = seq.slice(k + 1).some(fails);
    if (unbounded(it)) out.push({ set: firstOf(it), fails: after || fails(it) });
    else if (opens(it)) for (const a of it.alts) out.push(...firstRepeats(a).map((r) => ({ set: r.set, fails: r.fails || after })));
    if (!canBeEmpty(it)) break;
  }
  return out;
}

/** What makes a pattern backtrack, or null when nothing does. */
export function backtracks(alts: Item[][]): string | null {
  let found: string | null = null;
  // (a pattern only backtracks when something after the repeats can still fail: a character it
  // needs, a $ or \b, a lookahead; `tail` says whether what follows the sequence can)
  const failsAfter = (items: Item[], k: number, tail: boolean) => tail || items.slice(k + 1).some(fails);
  const seq = (items: Item[], tail: boolean): void => {
    for (let k = 0; k < items.length && !found; k++) {
      const it = items[k];
      if (it.kind === 'group') {
        // a repeat inside a repeat that can take the same text: (\w+\s?)+, (\w+\d)+, (a|a)*
        if (repeated(it) && !it.look && failsAfter(items, k, tail)) {
          if (it.alts.some((a) => ambiguousPass(a, []))) found = 'a repeat inside a repeat that can take the same text';
          // a pass that ends in a repeat the next pass can start with: (\w+\s+\w+)+, (\d+,\d+)+
          else if (it.alts.some((a) => { const last = [...a].reverse().find((x) => !canBeEmpty(x) || unbounded(x)); return !!last && last !== a[0] && unbounded(last) && overlaps(firstOfSeq(a), charsOf(last)); })) found = 'a repeat whose passes can split their text in more than one way';
          // two options of plain characters where one can be read as the other, or as the other and the start of another: (a|a)*, (a|aa)+
          const plain = it.alts.filter((a) => a.length > 0 && a.every((x) => x.kind === 'char' && x.q === ONCE)).map((a) => a.map(charsOf));
          for (let x = 0; x < plain.length && !found; x++) {
            for (let y = 0; y < plain.length; y++) {
              const [s, l] = [plain[x], plain[y]];
              if (x === y || s.length > l.length || (s.length === l.length && x > y)) continue;
              if (!s.every((c, n) => overlaps(c, l[n]))) continue;
              // (the same text, or the shorter and then the start of an option, or the shorter and then another option whole: (a|b|ab)+)
              const rest = l.slice(s.length);
              if (!rest.length || plain.some((t) => overlaps(rest[0], t[0]))) { found = 'a repeated choice whose options can take the same text'; break; }
            }
          }
        }
        for (const a of it.alts) seq(a, failsAfter(items, k, tail));
      }
      // two repeats side by side that can take the same characters: \s*,?\s*, \d+\d*, and in groups: (\s*)\s*, (.*)(.*)
      const sets = found ? [] : lastRepeats([it]);
      for (let j = k + 1; sets.length && j < items.length; j++) {
        const next = items[j];
        if (firstRepeats([next]).some((r) => (r.fails || failsAfter(items, j, tail)) && sets.some((c) => overlaps(r.set, c)))) { found = 'two repeats side by side that can take the same characters'; break; }
        if (!canBeEmpty(next)) break;
      }
    }
  };
  for (const a of alts) seq(a, false);
  return found;
}

/**
 * Whether a pattern used on every match (the g flag) begins with a group that may take a long run and
 * something after it can still fail: (\\*)x tries the run again from each of its characters, a time
 * that grows with the square of its length. Find the x and look back from it instead. Only this form
 * is found: \\*x, (\\+)x and (\s*,)x, or a pattern without g searched for in a long text, can take as long.
 */
export function rescansRun(alts: Item[][], flags: string): boolean {
  if (!flags.includes('g')) return false;
  return alts.some((seq) => {
    const [head, ...after] = seq;
    if (head?.kind !== 'group' || head.look) return false;
    const starred = head.alts.some((a) => a.length === 1 && a[0].kind === 'char' && a[0].q.min === 0 && unbounded(a[0]));
    return starred && after.some((x) => !canBeEmpty(x) || x.kind === 'empty' || (x.kind === 'group' && x.look));
  });
}

/** The regular-expression literals in `code` that can backtrack and don't say why that's fine, as line numbers. */
export function backtrackingPatterns(path: string, code: string): number[] {
  if (!code.includes('/')) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split('\n');
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral) {
      const text = node.getText(sf);
      const end = text.lastIndexOf('/');
      let why: string | null;
      // (a pattern this reader can't read is counted too, so a new one is looked at)
      try {
        const alts = parsePattern(text.slice(1, end), text.slice(end + 1));
        why = backtracks(alts) ?? (rescansRun(alts, text.slice(end + 1)) ? 'a run tried again from each of its characters' : null);
      } catch { why = 'a pattern this check cannot read'; }
      if (why) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
        const said = /\/\/.*\bredos-ok:/.test(lines[line]) || /\/\/.*\bredos-ok:/.test(lines[line - 1] ?? '');
        if (!said) out.push(line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'vendor' || n === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

const flagged = (re: RegExp) => backtracks(parsePattern(re.source, re.flags)) !== null;

describe('regular expressions that can backtrack on a long line say why that is fine', () => {
  it('no file gains one, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = backtrackingPatterns(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} pattern(s) that can backtrack on a long line (${was} allowed), at line(s) ${lines.join(', ')}: rewrite with one repeat, or repeats that can't take the same characters, or say why the input stays short with // redos-ok: <why>`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} pattern(s) that can backtrack, not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
  }, 60_000);

  it('finds a repeat inside a repeat and repeats side by side that take the same text', () => {
    // the textbook cases (OWASP, "Regular expression Denial of Service - ReDoS")
    expect(flagged(/^(a+)+$/)).toBe(true);
    expect(flagged(/^([a-zA-Z]+)*$/)).toBe(true);
    expect(flagged(/^(a|aa)+$/)).toBe(true);
    expect(flagged(/^(\w+\s?)+$/)).toBe(true);
    expect(flagged(/(\w|\d)+x/)).toBe(true);
    expect(flagged(/\s*,?\s*;/)).toBe(true);
    expect(flagged(/\d+\d*x/)).toBe(true);
    expect(flagged(/(?:\d+)+$/)).toBe(true);
    expect(flagged(/((?:\d+)+)\b/)).toBe(true);
    expect(flagged(/A+a+b/i)).toBe(true);
    expect(flagged(/.*.*=/)).toBe(true);
    // (passes that can split their text, options that join into another, and a repeat bounded at 10 or more)
    expect(flagged(/^(\w+\s+\w+)+$/)).toBe(true);
    expect(flagged(/^(?:\d+,\d+)+$/)).toBe(true);
    expect(flagged(/^(?:a|b|ab)+$/)).toBe(true);
    expect(flagged(/(?:x+){1,50}y/)).toBe(true);
    expect(flagged(/^(?:\w+\s*){1,20}$/)).toBe(true);
    expect(flagged(/[^]+[^]*x/)).toBe(true);
    expect(flagged(/\s*\u00a0+x/)).toBe(true);
    expect(flagged(/^\s*<[\w:]+[^>]*?\sid=/)).toBe(true);
  });

  it('finds a pattern used on every match that begins with a starred group', () => {
    const lines = (code: string) => backtrackingPatterns('a.ts', code);
    expect(lines('t.replace(/(\\\\*)x/g, "")')).toEqual([1]);
    expect(lines('t.matchAll(/(?:\\s*),/g)')).toEqual([1]);
    // (nothing after it can fail, the text's start holds it, or the run must be there and is taken whole)
    expect(lines('t.replace(/(\\\\*)/g, "")')).toEqual([]);
    expect(lines('t.replace(/^(\\\\*)x/g, "")')).toEqual([]);
    expect(lines('t.replace(/x(\\\\*)/g, "")')).toEqual([]);
    expect(lines('/(\\\\*)x/.exec(short)')).toEqual([]);
  });

  it('finds repeats side by side when one or both are in a group', () => {
    expect(flagged(/(.*)(.*)=/)).toBe(true);
    expect(flagged(/(\s*)\s*x/)).toBe(true);
    expect(flagged(/\s*(\s*)x/)).toBe(true);
    expect(flagged(/\s*(?:\s*x)/)).toBe(true);
    expect(flagged(/(?<a>\d+)((?:\d*))x/)).toBe(true);
    expect(flagged(/(,\s*)?\s*x/)).toBe(true);
    expect(flagged(/(?:a|b\s*)(?:\s*c|d)/)).toBe(true);
    expect(flagged(/(\s*),?(\s*)$/)).toBe(true);
    // (something between them that must match, characters that differ, or nothing after that can fail)
    expect(flagged(/(\s*),(\s*)x/)).toBe(false);
    expect(flagged(/(\s*x)\s*y/)).toBe(false);
    expect(flagged(/([a-z]+)(\d+)x/)).toBe(false);
    expect(flagged(/(.*)(.*)/)).toBe(false);
  });

  it('passes repeats that cannot take the same characters, and a stated reason', () => {
    expect(flagged(/^(a+b)+$/)).toBe(false);
    expect(flagged(/\s*(?:,\s*)?/)).toBe(false);
    expect(flagged(/^\d+\.\d+$/)).toBe(false);
    expect(flagged(/[a-z]+\d+/)).toBe(false);
    expect(flagged(/A+a+b/)).toBe(false);
    expect(flagged(/\n ?-{5,}[^\n]*/g)).toBe(false);
    expect(flagged(/\s*[\r\n]+\s*/g)).toBe(true);
    expect(flagged(/(a+)+/)).toBe(false);
    expect(flagged(/(?:[^"\\]|\\.)*/)).toBe(false);
    expect(flagged(/<[^>]*>/g)).toBe(false);
    expect(flagged(/(ab|cd)+/)).toBe(false);
    expect(flagged(/^(?:,\s*\w+)+$/)).toBe(false);
    expect(flagged(/^(?:\w+\s?){1,3}$/)).toBe(false);
    expect(flagged(/^(?:ab|cd|abcd)+$/)).toBe(true);
    expect(flagged(/^(?:ab|cd|ef)+$/)).toBe(false);
    expect(flagged(/[]x|[^]/)).toBe(false);
    expect(flagged(/[^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*>/)).toBe(false);
    expect(flagged(/^[\w-]+(\.[\w-]+)+$/)).toBe(false);
    expect(flagged(/[.!?]["'”’)]*\s+/)).toBe(false);
    expect(flagged(/[^\s]+\s+/)).toBe(false);
    expect(flagged(/\[[^\]]*\]+/)).toBe(false);
    const code = [
      'const a = /^(a+)+$/;',
      '// redos-ok: the name is at most 20 characters (checked above)',
      'const b = /\\s*,?\\s*;/;',
      'const c = /\\d+\\d*x/; // redos-ok: one cell',
      'const d = /[a-z]+\\d+/;',
    ].join('\n');
    expect(backtrackingPatterns('a.ts', code)).toEqual([1]);
  });
});
