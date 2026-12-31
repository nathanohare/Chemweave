// Formulas as Excel writes them: =A1*2, =SUM(B2:B10), =IF(C2>500,"big","small"), =Sheet2!A1.
// Here they are split into pieces (tokens), read into a tree, and rewritten when cells move:
// copying a formula shifts its relative references, inserting or deleting rows and columns
// moves every reference that points past them, and renaming a sheet renames references to it.

import { CellRef, MAX_COLS, MAX_ROWS, colIndex, colName, formatCellRef, parseCellRef, quoteSheet, quoteSheets } from './refs';

/** A reference as written: one cell, a block of cells, or whole columns (A:C). */
export interface RefToken {
  sheet?: string;
  kind: 'cell' | 'range' | 'cols';
  a: CellRef;
  /** The other corner (ranges and whole columns). */
  b?: CellRef;
  /** Set when a rewrite left this reference pointing at cells that are gone. */
  broken?: boolean;
  /** A1#: the whole array spilled from A1. */
  spill?: boolean;
}

export type Token =
  | { t: 'num'; v: number; s: string }
  | { t: 'str'; v: string; s: string }
  | { t: 'bool'; v: boolean; s: string }
  | { t: 'err'; v: string; s: string }
  | { t: 'ref'; v: RefToken; s: string }
  | { t: 'fn'; v: string; s: string }
  | { t: 'name'; v: string; s: string }
  | { t: 'op'; v: string; s: string }
  | { t: 'ws'; s: string }
  | { t: '('; s: string }
  | { t: ')'; s: string }
  | { t: ','; s: string }
  /** An array written out: {1,2;3,4} (; starts a new row inside the braces). */
  | { t: '{'; s: string }
  | { t: '}'; s: string }
  | { t: ';'; s: string };

export class FormulaSyntaxError extends Error {}

/**
 * A function's name in capitals. A name of the workbook's own can have a letter with no capital
 * of its own (ß, which would become SS and then not be found): it stays as it is, in lower case.
 */
function inCapitals(word: string): string {
  const up = word.toUpperCase();
  return up.toLowerCase() === word.toLowerCase() ? up : word.toLowerCase();
}

const ERRORS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A', '#SPILL!', '#CALC!', '#CIRC!', '#BUSY!', '#FIELD!'];

/** Split a formula (without its leading =) into tokens. Throws FormulaSyntaxError on text it can't read. */
export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let braces = 0;
  const rest = () => src.slice(i);
  // (past the last ! no reference names a sheet, and past the last : none is of more than one cell: not looked for there)
  const marks = { sheet: src.lastIndexOf('!'), colon: src.lastIndexOf(':') };
  while (i < src.length) {
    const ch = src[i], code = src.charCodeAt(i);
    let m: RegExpExecArray | null;
    if ((code <= 32 || code >= 128) && /\s/.test(ch)) {
      m = /^\s+/.exec(rest())!;
      out.push({ t: 'ws', s: m[0] });
      i += m[0].length;
      continue;
    }
    if (ch === '"') {
      let j = i + 1, v = '';
      for (;;) {
        if (j >= src.length) throw new FormulaSyntaxError('A text in quotes is not closed: add the closing "');
        if (src[j] === '"') {
          if (src[j + 1] === '"') { v += '"'; j += 2; continue; }
          break;
        }
        v += src[j++];
      }
      out.push({ t: 'str', v, s: src.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (ch === '#') {
      const e = ERRORS.find((x) => src.slice(i, i + x.length).toUpperCase() === x);
      if (!e) throw new FormulaSyntaxError(`"${rest().slice(0, 8)}" is not an error value Excel knows`);
      out.push({ t: 'err', v: e, s: src.slice(i, i + e.length) });
      i += e.length;
      continue;
    }
    const ref = startsRef(code) ? readRef(src, i, marks) : null;
    if (ref) {
      out.push({ t: 'ref', v: ref.ref, s: src.slice(i, ref.end) });
      i = ref.end;
      continue;
    }
    // (a sheet's own name, from any sheet: Data!Loc, 'My data'!Loc)
    const own = i < marks.sheet ? readOwnName(src, i) : null;
    if (own) {
      out.push({ t: own.called ? 'fn' : 'name', v: own.v, s: src.slice(i, own.end) });
      i = own.end;
      continue;
    }
    if ((isDigit(code) || ch === '.') && (m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest()))) {
      out.push({ t: 'num', v: Number(m[0]), s: m[0] });
      i += m[0].length;
      continue;
    }
    if ((m = /^[\p{L}_][\p{L}\p{M}\p{Nd}_.]*/u.exec(rest()))) {
      const word = m[0];
      const after = src.slice(i + word.length);
      if (/^\s*\(/.test(after)) out.push({ t: 'fn', v: inCapitals(word), s: word });
      else if (/^(TRUE|FALSE)$/i.test(word)) out.push({ t: 'bool', v: word.toUpperCase() === 'TRUE', s: word });
      else out.push({ t: 'name', v: word, s: word });
      i += word.length;
      continue;
    }
    if ((m = /^(<>|<=|>=|[-+*/^&=<>%@])/.exec(rest()))) {
      out.push({ t: 'op', v: m[0], s: m[0] });
      i += m[0].length;
      continue;
    }
    if (ch === '(' || ch === ')' || ch === ',') {
      out.push({ t: ch, s: ch } as Token);
      i++;
      continue;
    }
    if (ch === '{' || ch === '}') {
      braces += ch === '{' ? 1 : -1;
      out.push({ t: ch, s: ch } as Token);
      i++;
      continue;
    }
    // inside {…} a ; starts a new row; elsewhere it separates arguments, as Excel in some countries writes them
    if (ch === ';') {
      out.push(braces > 0 ? { t: ';', s: ';' } : { t: ',', s: ';' });
      i++;
      continue;
    }
    throw new FormulaSyntaxError(`"${ch}" can't be used here`);
  }
  return out;
}

const isDigit = (code: number): boolean => code >= 48 && code <= 57;

/** Whether a reference can begin with this character: a letter, a digit, $, _ or ' (any past the first 128 is left to readRef). */
const startsRef = (code: number): boolean => code >= 128 || isDigit(code) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 36 || code === 39 || code === 95;

/** A name with its sheet starting at position i, Data!Loc or 'My data'!Loc, given as sheet!name with the sheet's quotes off (`called`: as a function, Data!Dbl(3), which a LAMBDA one can be). */
function readOwnName(src: string, i: number): { v: string; end: number; called: boolean } | null {
  const m = /^(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\p{Nd}_.]*))!([\p{L}_][\p{L}\p{M}\p{Nd}_.]*)(?![!:\p{L}\p{M}\p{Nd}_.])/u.exec(src.slice(i));
  if (!m || (m[1] ?? '').includes('[')) return null;
  return { v: `${m[1]?.replace(/''/g, "'") ?? m[2]}!${m[3]}`, end: i + m[0].length, called: /^\s*\(/.test(src.slice(i + m[0].length)) };
}

/** A name token's text in two: the sheet written before it (Data!Loc), if any, and the name. No name holds a !, a sheet's may. */
export function nameParts(v: string): { sheet?: string; name: string } {
  const at = v.lastIndexOf('!');
  return at < 0 ? { name: v } : { sheet: v.slice(0, at), name: v.slice(at + 1) };
}

/** A formula with the sheets written before names changed (`to` gives the new name, for the name said with it, null for a sheet that is gone, or undefined for one that stays). */
export function mapNameSheets(text: string, to: (sheet: string, name: string) => string | null | undefined): string {
  if (!text.startsWith('=') || !text.includes('!')) return text;
  // (a PivotTable's source can be a name with ? or \ in it, which no formula here can hold: the text is that name alone)
  const odd = /^=\s*(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\p{Nd}_.]*))!([\p{L}_\\][\p{L}\p{M}\p{Nd}_.?\\]*)$/u.exec(text.trimEnd());
  if (odd && /[?\\]/.test(odd[3])) {
    const now = odd[1]?.startsWith('[') ? undefined : to(odd[1]?.replace(/''/g, "'") ?? odd[2], odd[3]);
    return now === undefined ? text : now === null ? '=#REF!' : `=${quoteSheet(now)}!${odd[3]}`;
  }
  let toks: Token[];
  try { toks = tokenize(text.slice(1)); } catch { return text; }
  let changed = false;
  // (a call of a LAMBDA that went with its sheet goes with what it was given: #REF! takes nothing)
  let call = false, open = 0;
  const takesMore = (i: number) => { let j = i + 1; while (toks[j]?.t === 'ws') j++; return toks[j]?.t === '('; }; // bounded: the tokens after this one
  const out = toks.map((t, i) => {
    if (call || open) {
      if (t.t === '(') open++;
      else if (t.t === ')') open--;
      // (with a space before what it was given, or called again: Data!Add (1)(2))
      if (t.t === ')' && !open) call = takesMore(i);
      else if (t.t !== 'ws') call = false;
      return '';
    }
    if (t.t !== 'name' && t.t !== 'fn') return t.t === 'ref' ? refText(t.v) : t.s;
    const { sheet, name } = nameParts(t.v), now = sheet === undefined ? undefined : to(sheet, name);
    if (now === undefined) return t.s;
    changed = true;
    call = now === null && t.t === 'fn';
    return now === null ? '#REF!' : `${quoteSheet(now)}!${name}`;
  });
  return changed ? '=' + out.join('') : text;
}

/** A reference starting at position i: [sheet!]A1, A1:B2, A:C, 3:5. `marks`: where the last ! and the last : of the text are. */
function readRef(src: string, i: number, marks: { sheet: number; colon: number }): { ref: RefToken; end: number } | null {
  let j = i;
  let sheet: string | undefined;
  // a sheet name: 'quoted name'! or plain!
  if (src[j] === "'") {
    let k = j + 1, name = '';
    while (k < src.length) {
      if (src[k] === "'") {
        if (src[k + 1] === "'") { name += "'"; k += 2; continue; }
        break;
      }
      name += src[k++];
    }
    if (src[k] !== "'" || src[k + 1] !== '!') return null;
    sheet = name;
    j = k + 2;
  } else if (j < marks.sheet) {
    // (accented, Greek and other letters too: Excel doesn't quote Übersicht!A1)
    // (and a 3-D reference's first and last sheet, Jan:Mar!B1, where the first isn't a cell: A1:Mar!B1)
    const m = /^([\p{L}_][\p{L}\p{M}\p{Nd}_.]*(?::[\p{L}_][\p{L}\p{M}\p{Nd}_.]*)?)!/u.exec(src.slice(j));
    if (m && !(m[1].includes(':') && parseCellRef(m[1].slice(0, m[1].indexOf(':'))))) { sheet = m[1]; j += m[0].length; }
  }
  const s = src.slice(j);
  // Sheet2!#REF!: a reference to cells that are gone, as refText writes it (and Excel saves it)
  if (sheet !== undefined && s.slice(0, 5).toUpperCase() === '#REF!') {
    return { ref: { sheet, kind: 'cell', a: { row: 0, col: 0, absRow: false, absCol: false }, broken: true }, end: j + 5 };
  }
  // the character after a reference can't continue a name or open a function call
  const ends = (k: number) => !/^[\p{L}\p{M}\p{Nd}_.(!]/u.test(src.slice(j + k));
  let m: RegExpExecArray | null;
  const many = j < marks.colon;
  m = many ? /^(\$?[A-Za-z]{1,3}\$?\d{1,7}):(\$?[A-Za-z]{1,3}\$?\d{1,7})/.exec(s) : null;
  if (m && ends(m[0].length)) {
    const a = parseCellRef(m[1]), b = parseCellRef(m[2]);
    if (a && b) return { ref: { sheet, kind: 'range', a, b }, end: j + m[0].length };
  }
  m = many ? /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})/.exec(s) : null;
  if (m && ends(m[0].length)) {
    const c1 = colIndex(m[2]), c2 = colIndex(m[4]);
    if (c1 >= 0 && c2 >= 0) {
      return {
        ref: { sheet, kind: 'cols', a: { row: 0, col: c1, absCol: m[1] === '$', absRow: true }, b: { row: MAX_ROWS - 1, col: c2, absCol: m[3] === '$', absRow: true } },
        end: j + m[0].length,
      };
    }
  }
  // whole rows, 3:5: all their cells (the columns never move)
  m = many ? /^(\$?)(\d{1,7}):(\$?)(\d{1,7})/.exec(s) : null;
  if (m && ends(m[0].length)) {
    const r1 = Number(m[2]) - 1, r2 = Number(m[4]) - 1;
    if (r1 >= 0 && r2 >= 0 && r1 < MAX_ROWS && r2 < MAX_ROWS) {
      return {
        ref: { sheet, kind: 'range', a: { row: r1, col: 0, absRow: m[1] === '$', absCol: true }, b: { row: r2, col: MAX_COLS - 1, absRow: m[3] === '$', absCol: true } },
        end: j + m[0].length,
      };
    }
  }
  m = /^\$?[A-Za-z]{1,3}\$?\d{1,7}/.exec(s);
  if (m && ends(m[0].length)) {
    const a = parseCellRef(m[0]);
    if (!a) return null;
    // A1#: the array spilled from A1 (but A1#N/A is no such thing)
    const after = j + m[0].length;
    if (src[after] === '#' && !ERRORS.some((e) => src.slice(after, after + e.length).toUpperCase() === e)) return { ref: { sheet, kind: 'cell', a, spill: true }, end: after + 1 };
    return { ref: { sheet, kind: 'cell', a }, end: after };
  }
  return null;
}

/** A reference's sheet part as Excel writes it: a 3-D reference's two sheets quoted only where either needs it (Jan:Mar, 'Run 1:Run 3'). */
function sheetText(sheet: string): string {
  const at = sheet.includes('[') ? -1 : sheet.indexOf(':');
  return at < 0 ? quoteSheet(sheet) : quoteSheets(sheet.slice(0, at), sheet.slice(at + 1));
}

/** Is a reference whole rows (3:5, or $A3:$XFD5, which is the same)? Columns put in or taken out never change it. */
export const isWholeRows = (r: RefToken): boolean => r.kind === 'range' && r.a.col === 0 && r.a.absCol && r.b!.col === MAX_COLS - 1 && r.b!.absCol;

/** A reference written out again. */
export function refText(r: RefToken): string {
  const pre = r.sheet !== undefined ? `${sheetText(r.sheet)}!` : '';
  if (r.broken) return `${pre}#REF!`;
  if (r.kind === 'cell') return pre + formatCellRef(r.a) + (r.spill ? '#' : '');
  if (r.kind === 'cols') return `${pre}${r.a.absCol ? '$' : ''}${colName(r.a.col)}:${r.b!.absCol ? '$' : ''}${colName(r.b!.col)}`;
  // (as Excel writes them)
  if (isWholeRows(r)) return `${pre}${r.a.absRow ? '$' : ''}${r.a.row + 1}:${r.b!.absRow ? '$' : ''}${r.b!.row + 1}`;
  return `${pre}${formatCellRef(r.a)}:${formatCellRef(r.b!)}`;
}

/** Tokens back to formula text (without the =). */
export function untokenize(tokens: Token[]): string {
  return tokens.map((t) => (t.t === 'ref' ? refText(t.v) : t.s)).join('');
}

// ---------------------------------------------------------------- the formula tree

export type Node =
  | { t: 'num'; v: number }
  /** Text; `missing` marks an empty argument slot, as in ROUND(A1,), which is worked out as "" but counts as left out (unlike a written ""). */
  | { t: 'str'; v: string; missing?: true }
  | { t: 'bool'; v: boolean }
  | { t: 'err'; v: string }
  | { t: 'ref'; v: RefToken; i?: number }
  | { t: 'name'; v: string; i?: number }
  | { t: 'neg'; x: Node }
  | { t: 'pct'; x: Node }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'fn'; name: string; args: Node[] }
  /** @x: one value where x could give several (Excel's implicit intersection). */
  | { t: 'at'; x: Node }
  /** An array written out, {1,2;3,4}: rows of values. */
  | { t: 'arr'; rows: Node[][] }
  /** A LAMBDA called where it is written: LAMBDA(x, x*2)(5). */
  | { t: 'call'; f: Node; args: Node[] };

// Excel's order: comparisons, then &, then + −, then × ÷, then ^, then %, then a leading minus
const BINARY: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

/** Read a formula (with or without its leading =) into a tree. Throws FormulaSyntaxError. */
export function parseFormula(text: string): Node {
  const src = text.startsWith('=') ? text.slice(1) : text;
  const toks = tokenize(src).filter((t) => t.t !== 'ws');
  let p = 0;
  const peek = () => toks[p];
  const expr = (minPrec: number): Node => {
    let left = unary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !(t.v in BINARY)) break;
      const prec = BINARY[t.v];
      if (prec < minPrec) break;
      p++;
      // ^ is worked out left to right in Excel, like the others
      const right = expr(prec + 1);
      left = { t: 'bin', op: t.v, l: left, r: right };
    }
    return left;
  };
  const unary = (): Node => {
    const t = peek();
    if (t && t.t === 'op' && (t.v === '-' || t.v === '+')) {
      p++;
      const x = unary();
      return t.v === '-' ? { t: 'neg', x } : x;
    }
    if (t && t.t === 'op' && t.v === '@') {
      return percents(single());
    }
    return percents(called(primary()));
  };
  /** @ and what it takes one value of: it binds tighter than %, so @A1:A3% is the percent of one cell (as in Excel, whose file has SINGLE(A1:A3)%). */
  const single = (): Node => {
    p++;
    const t = peek();
    const v = t?.t === 'op' ? t.v : '';
    return { t: 'at', x: v === '@' ? single() : v === '-' || v === '+' ? unary() : called(primary()) };
  };
  /** A LAMBDA (or a bracketed one) called straight away: LAMBDA(x, x+1)(2). */
  const called = (n: Node): Node => {
    while (peek()?.t === '(' && (n.t === 'fn' || n.t === 'call')) { p++; n = { t: 'call', f: n, args: argList('the LAMBDA') }; }
    return n;
  };
  const percents = (n: Node): Node => {
    while (peek()?.t === 'op' && (peek() as { v: string }).v === '%') { p++; n = { t: 'pct', x: n }; }
    return n;
  };
  /** Arguments after the ( up to the closing ). */
  const argList = (of: string): Node[] => {
    const args: Node[] = [];
    if (peek()?.t === ')') { p++; return args; }
    for (;;) {
      // an empty argument (as in ROUND(A1,)) counts as nothing; a written "" is text, not a left-out argument
      if (peek()?.t === ',' || peek()?.t === ')') args.push({ t: 'str', v: '', missing: true });
      else args.push(expr(1));
      const sep = toks[p++];
      if (sep?.t === ')') break;
      if (sep?.t !== ',') throw new FormulaSyntaxError(`Add a comma or ) after an argument of ${of}`);
    }
    return args;
  };
  /** {1,2;3,4}: numbers, text, TRUE/FALSE and errors; commas between columns, semicolons between rows. */
  const arrayConst = (): Node => {
    const rows: Node[][] = [[]];
    for (;;) {
      let t = toks[p++];
      let neg = false;
      if (t?.t === 'op' && (t.v === '-' || t.v === '+')) { neg = t.v === '-'; t = toks[p++]; }
      if (!t) throw new FormulaSyntaxError('An array in {} is not closed: add }');
      if (t.t === 'num') rows[rows.length - 1].push({ t: 'num', v: neg ? -t.v : t.v });
      else if (!neg && t.t === 'str') rows[rows.length - 1].push({ t: 'str', v: t.v });
      else if (!neg && t.t === 'bool') rows[rows.length - 1].push({ t: 'bool', v: t.v });
      else if (!neg && t.t === 'err') rows[rows.length - 1].push({ t: 'err', v: t.v });
      else throw new FormulaSyntaxError('An array in {} holds only numbers, text in quotes, TRUE/FALSE and errors');
      const sep = toks[p++];
      if (sep?.t === '}') break;
      if (sep?.t === ';') { rows.push([]); continue; }
      if (sep?.t !== ',') throw new FormulaSyntaxError('Separate an array\'s values with commas, and its rows with semicolons: {1,2;3,4}');
    }
    if (rows.some((r) => r.length !== rows[0].length)) throw new FormulaSyntaxError('Every row of an array in {} needs the same number of values');
    return { t: 'arr', rows };
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new FormulaSyntaxError('The formula ends too soon');
    switch (t.t) {
      case 'num': return { t: 'num', v: t.v };
      case 'str': return { t: 'str', v: t.v };
      case 'bool': return { t: 'bool', v: t.v };
      case 'err': return { t: 'err', v: t.v };
      // (i: where it was written, counting tokens other than spaces)
      case 'ref': return { t: 'ref', v: t.v, i: p - 1 };
      case 'name': return { t: 'name', v: t.v, i: p - 1 };
      case '(': {
        const e = expr(1);
        if (toks[p++]?.t !== ')') throw new FormulaSyntaxError('Unclosed parenthesis: add )');
        return e;
      }
      case 'fn': {
        if (toks[p++]?.t !== '(') throw new FormulaSyntaxError(`${t.v} needs (`);
        return { t: 'fn', name: t.v, args: argList(t.v) };
      }
      case '{': return arrayConst();
      default:
        throw new FormulaSyntaxError(`"${t.s}" can't be used here`);
    }
  };
  if (!toks.length) throw new FormulaSyntaxError('The formula is empty');
  const tree = expr(1);
  if (p < toks.length) throw new FormulaSyntaxError(`"${toks[p].s}" is not expected here`);
  return tree;
}

/**
 * A formula tidied as Excel does it: function names and references in capitals, and a defined
 * name called like a function (a LAMBDA one) spelt as the name is (`names`: capitals → as
 * defined). Unreadable formulas come back as they are.
 */
export function normalizeFormula(text: string, names?: ReadonlyMap<string, string>): string {
  if (!text.startsWith('=')) return text;
  try {
    const toks = tokenize(text.slice(1));
    return '=' + toks.map((t) => (t.t === 'ref' ? refText(t.v) : t.t === 'fn' && !t.v.includes('!') ? names?.get(t.v) ?? names?.get(t.v.toUpperCase()) ?? t.v : t.t === 'bool' ? t.s.toUpperCase() : t.s)).join('');
  } catch {
    return text;
  }
}

/** Every reference in a formula (none when it can't be read). */
export function formulaRefs(text: string): RefToken[] {
  try {
    return tokenize(text.startsWith('=') ? text.slice(1) : text).flatMap((t) => (t.t === 'ref' ? [t.v] : []));
  } catch {
    return [];
  }
}

/** Rewrite every reference in a formula with `fn`. Formulas that can't be read are returned unchanged. */
export function mapRefs(text: string, fn: (r: RefToken) => RefToken): string {
  if (!text.startsWith('=')) return text;
  let toks: Token[];
  try {
    toks = tokenize(text.slice(1));
  } catch {
    return text;
  }
  return '=' + toks.map((t) => (t.t === 'ref' ? refText(fn(t.v)) : t.s)).join('');
}

/** A formula copied dr rows down and dc columns across: relative references move with it (Excel's copy and fill). */
export function shiftFormula(text: string, dr: number, dc: number): string {
  if (!dr && !dc) return text;
  return mapRefs(text, (r) => shiftRef(r, dr, dc));
}

/** A reference copied dr rows down and dc columns across (its $ parts stay); broken when it would leave the sheet. */
export function shiftRef(r: RefToken, dr: number, dc: number): RefToken {
  if (r.broken || (!dr && !dc)) return r;
  const move = (c: CellRef, wholeCol: boolean): CellRef | null => {
    const row = c.absRow || wholeCol ? c.row : c.row + dr;
    const col = c.absCol ? c.col : c.col + dc;
    if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null;
    return { ...c, row, col };
  };
  const a = move(r.a, r.kind === 'cols'), b = r.b ? move(r.b, r.kind === 'cols') : null;
  if (!a || (r.b && !b)) return { ...r, broken: true };
  return { ...r, a, b: b ?? undefined };
}

/** Has a reference a part with no $ (whole columns have no rows)? */
export const isRelativeRef = (r: RefToken): boolean => !r.broken && [r.a, r.b].some((c) => !!c && (!c.absCol || (r.kind !== 'cols' && !c.absRow)));

/** A row or column number gone round the sheet's edges, as often as it takes (a row is far past the last column). */
const roundEdge = (n: number, size: number): number => ((n % size) + size) % size;
/** How far one row or column is from another the shorter way, round the sheet's edge where that is nearer. */
const nearWay = (d: number, size: number): number => (d > size * 0.75 ? d - size : d < -size * 0.75 ? d + size : d);

/**
 * A defined name's reference as the cell at (row, col) reads it. A name's references are kept as an .xlsx file has them, as
 * cell A1 reads them: the parts with no $ count from the cell using the name, and go round the sheet's edges as in Excel
 * (=XFD1 is the cell to the left). Negative numbers turn what a cell reads back into what is kept.
 */
export function nameRefAt(r: RefToken, row: number, col: number): RefToken {
  if (r.broken || (!row && !col)) return r;
  const move = (c: CellRef): CellRef => ({
    ...c,
    row: c.absRow || r.kind === 'cols' ? c.row : roundEdge(c.row + row, MAX_ROWS),
    col: c.absCol ? c.col : roundEdge(c.col + col, MAX_COLS),
  });
  return { ...r, a: move(r.a), ...(r.b ? { b: move(r.b) } : {}) };
}

/** A defined name's formula as the cell at (row, col) reads it (nameRefAt), as Name Manager shows it. A rule's formula (data validation, conditional formatting) goes from cell to cell the same way. */
export const nameFormulaAt = (text: string, row: number, col: number): string => (row || col ? mapRefs(text, (r) => (isRelativeRef(r) ? nameRefAt(r, row, col) : r)) : text);

/**
 * A formula copied from (fromRow, fromCol) to (toRow, toCol) with Paste Special's Transpose: its
 * relative references turn with the block, so a cell to its left becomes a cell above it.
 * References with $ in them move as an ordinary copy does.
 */
export function transposeFormula(text: string, from: { row: number; col: number }, to: { row: number; col: number }, round = false): string {
  return mapRefs(text, (r) => {
    if (r.broken) return r;
    const turn = (c: CellRef, wholeCol: boolean): CellRef | null => {
      let row: number, col: number;
      // (a rule's cell more than three quarters of a sheet away is the near one the other way round: XFD1 read by A1 is the cell to its left)
      if (!c.absRow && !c.absCol && !wholeCol) { row = to.row + (round ? nearWay(c.col - from.col, MAX_COLS) : c.col - from.col); col = to.col + (round ? nearWay(c.row - from.row, MAX_ROWS) : c.row - from.row); }
      else { row = c.absRow || wholeCol ? c.row : c.row + to.row - from.row; col = c.absCol ? c.col : c.col + to.col - from.col; }
      if (round) { row = roundEdge(row, MAX_ROWS); col = roundEdge(col, MAX_COLS); }
      if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null;
      return { ...c, row, col };
    };
    const a = turn(r.a, r.kind === 'cols'), b = r.b ? turn(r.b, r.kind === 'cols') : null;
    if (!a || (r.b && !b)) return { ...r, broken: true };
    // a block turned keeps its corners in order (A1:C1 becomes A1:A3)
    if (b && r.kind === 'range') return { ...r, a: { ...a, row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) }, b: { ...b, row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) } };
    return { ...r, a, b: b ?? undefined };
  });
}

/** A defined name's formula tree as the cell at (row, col) reads it (nameRefAt), as nameFormulaAt gives its text. */
export const nameTreeAt = (n: Node, row: number, col: number): Node => (row || col ? mapTree(n, (r) => nameRefAt(r, row, col)) : n);

const bodies = new WeakMap<Node, Node>();
/** The calculation of a LAMBDA as its name was written: a name with a relative reference has a tree for each cell that uses it (nameTreeAt). */
export const writtenBody = (body: Node): Node => bodies.get(body) ?? body;

/** A formula's tree with every reference passed through `fn`. */
function mapTree(n: Node, fn: (r: RefToken) => RefToken): Node {
  switch (n.t) {
    case 'ref': {
      const r = fn(n.v);
      return r.broken ? { t: 'err', v: '#REF!' } : { ...n, v: r };
    }
    case 'neg': case 'pct': case 'at': return { t: n.t, x: mapTree(n.x, fn) };
    case 'bin': return { t: 'bin', op: n.op, l: mapTree(n.l, fn), r: mapTree(n.r, fn) };
    case 'fn': {
      const args = n.args.map((x) => mapTree(x, fn)), body = args.at(-1), was = n.args.at(-1);
      if (n.name === 'LAMBDA' && body && was && body !== was) bodies.set(body, writtenBody(was));
      return { t: 'fn', name: n.name, args };
    }
    case 'call': return { t: 'call', f: mapTree(n.f, fn), args: n.args.map((x) => mapTree(x, fn)) };
    default: return n;
  }
}

/** Rows or columns put in or taken out of a sheet. */
export interface SheetChange {
  sheet: string;
  axis: 'row' | 'col';
  /** First row or column affected. */
  at: number;
  /** How many: positive inserts, negative deletes. */
  count: number;
}

/**
 * Keep a formula pointing at the same cells after rows or columns are inserted or deleted
 * (`home` is the sheet the formula is on). References to deleted cells become #REF!; a block
 * that loses some of its rows or columns shrinks, and one with rows inserted inside it grows.
 */
export function adjustFormula(text: string, home: string, ch: SheetChange): string {
  return mapRefs(text, (r) => adjustRef(r, home, ch));
}

/** Is a reference on this sheet? (Sheet names are matched whatever their case, as they are worked out.) */
const onSheet = (r: RefToken, home: string, sheet: string) => (r.sheet ?? home).toLowerCase() === sheet.toLowerCase();

export function adjustRef(r: RefToken, home: string, ch: SheetChange): RefToken {
  if (r.broken || !onSheet(r, home, ch.sheet)) return r;
  const key = ch.axis === 'row' ? 'row' : 'col';
  if (ch.axis === 'row' ? r.kind === 'cols' : isWholeRows(r)) return r;
  const pos = (c: CellRef) => c[key];
  const set = (c: CellRef, v: number): CellRef => ({ ...c, [key]: v });
  // a block typed backwards (A10:A5) is the same block put in order
  if (r.b && pos(r.a) > pos(r.b)) r = { ...r, a: set(r.a, pos(r.b)), b: set(r.b, pos(r.a)) };
  if (ch.count > 0) {
    // (as Excel does: a cell pushed off the sheet's last row or column becomes #REF!, and a block's far end stops at the edge)
    const limit = (ch.axis === 'row' ? MAX_ROWS : MAX_COLS) - 1;
    const shift = (c: CellRef) => (pos(c) >= ch.at ? set(c, pos(c) + ch.count) : c);
    if (r.kind === 'cell') {
      const a = shift(r.a);
      return pos(a) > limit ? { ...r, broken: true } : { ...r, a };
    }
    // a block grows when rows go in below its first row
    const a = shift(r.a), b = r.b!;
    if (pos(a) > limit) return { ...r, broken: true };
    return { ...r, a, b: pos(b) >= ch.at ? set(b, Math.min(limit, pos(b) + ch.count)) : b };
  }
  const n = -ch.count, end = ch.at + n - 1;
  if (r.kind === 'cell') {
    const v = pos(r.a);
    if (v < ch.at) return r;
    if (v <= end) return { ...r, broken: true };
    return { ...r, a: set(r.a, v - n) };
  }
  const lo = pos(r.a), hi = pos(r.b!);
  if (hi < ch.at) return r;
  if (lo > end) return { ...r, a: set(r.a, lo - n), b: set(r.b!, hi - n) };
  // part or all of the block goes
  const newLo = lo < ch.at ? lo : ch.at;
  const newHi = hi > end ? hi - n : ch.at - 1;
  if (newHi < newLo) return { ...r, broken: true };
  return { ...r, a: set(r.a, newLo), b: set(r.b!, newHi) };
}

/**
 * A defined name's reference after rows or columns of a sheet moved (`move`: what becomes of an ordinary reference). As in
 * Excel, only the parts with a $ follow their cells: the others count from the cell using the name.
 */
export function moveNameRef(r: RefToken, axis: 'row' | 'col', move: (r: RefToken) => RefToken, past: (at: number, step: 1 | -1) => number): RefToken {
  const fixed = (c: CellRef) => (axis === 'row' ? c.absRow : c.absCol);
  if (!isRelativeRef(r) || (r.kind === 'cols' && axis === 'row')) return move(r);
  if (fixed(r.a) && (!r.b || fixed(r.b))) return move(r);
  if (!r.b) return r;
  // (one end of a block: $A$1:A1, the cells from A1 down to the one using the name)
  const size = axis === 'row' ? MAX_ROWS : MAX_COLS;
  const end = (c: CellRef, step: 1 | -1): CellRef | null => {
    if (!fixed(c)) return c;
    // (its row taken out: the block shrinks, to the first one left inside it)
    // bounded: a step or more on each time, at most the sheet's rows or columns
    for (let at = c[axis]; at >= 0 && at < size; at = past(at, step)) {
      const to = move({ ...r, kind: 'cell', a: { ...c, [axis]: at }, b: undefined });
      if (!to.broken) return { ...c, [axis]: to.a[axis] };
    }
    return null;
  };
  // (with nothing left on that side, written back to front, $A5:$A$1 without row 1: the first one on the other)
  const a = end(r.a, 1) ?? end(r.a, -1), b = end(r.b, -1) ?? end(r.b, 1);
  return a && b ? { ...r, a, b } : { ...r, broken: true };
}

/**
 * A defined name's reference after a block was cut and pasted (`move`: what becomes of an ordinary reference). A fixed one follows
 * the block; one with a part that counts from the cell using the name does only where the block holds it for every cell: $B1
 * when the whole of column B moved.
 */
export function moveNameRefWith(r: RefToken, block: { r1: number; c1: number; r2: number; c2: number }, move: (r: RefToken) => RefToken): RefToken {
  if (!isRelativeRef(r)) return move(r);
  const ends = r.b ? [r.a, r.b] : [r.a];
  const cols = ends.every((c) => c.absCol), rows = r.kind !== 'cols' && ends.every((c) => c.absRow);
  const whole = cols ? block.r1 === 0 && block.r2 >= MAX_ROWS - 1 : rows && block.c1 === 0 && block.c2 >= MAX_COLS - 1;
  return whole ? move(r) : r;
}

/**
 * Keep a formula pointing at cells that were moved (Cut and Paste): a reference to a cell of the
 * block, or to a range inside it, follows the block by dr rows and dc columns, fixed ($) or not,
 * as in Excel. Whole columns (A:C) follow when the block is whole columns holding all of them.
 * References to anything else stay as they are. With `to`, the block goes to
 * another sheet of that name, and the references that follow it name that sheet.
 */
export function moveRefs(text: string, home: string, sheet: string, block: { r1: number; c1: number; r2: number; c2: number }, dr: number, dc: number, to?: string): string {
  const inside = (c: CellRef) => c.row >= block.r1 && c.row <= block.r2 && c.col >= block.c1 && c.col <= block.c2;
  const move = (c: CellRef): CellRef => ({ ...c, row: c.row + dr, col: c.col + dc });
  const there = to !== undefined && to.toLowerCase() !== sheet.toLowerCase() ? { sheet: to } : {};
  return mapRefs(text, (r) => {
    if (r.broken || !onSheet(r, home, sheet)) return r;
    if (r.kind === 'cols') {
      const held = block.r1 === 0 && block.r2 >= MAX_ROWS - 1 && [r.a, r.b!].every((c) => c.col >= block.c1 && c.col <= block.c2);
      return held ? { ...r, ...there, a: move(r.a), b: move(r.b!) } : r;
    }
    if (r.kind === 'cell') return inside(r.a) ? { ...r, ...there, a: move(r.a) } : r;
    return inside(r.a) && inside(r.b!) ? { ...r, ...there, a: move(r.a), b: move(r.b!) } : r;
  });
}

/** A formula's references that name no sheet, made to name this one (a formula cut and pasted onto another sheet keeps pointing where it did). */
export function qualifyRefs(text: string, sheet: string): string {
  return mapRefs(text, (r) => (r.sheet === undefined ? { ...r, sheet } : r));
}

/** A formula after a sheet is deleted: what it pointed at on that sheet is #REF! (a new sheet of the same name is not what it meant). `order`: the sheets as they stood before, for 3-D references. `nameOn`: the sheet a name said with it goes on being said with (the workbook's own, which any sheet can say), undefined for one that went. */
export function breakSheetInFormula(text: string, name: string, order: readonly string[] = [], nameOn: (name: string) => string | undefined = () => undefined): string {
  const gone = name.toLowerCase();
  return mapRefs(mapNameSheets(text, (s, n) => (s.toLowerCase() === gone ? nameOn(n) ?? null : undefined)), (r) => {
    if (r.sheet === undefined || r.broken) return r;
    if (r.sheet.toLowerCase() === gone) return { ...r, broken: true };
    // (a 3-D reference that began or ended at it: at the next sheet inside its span, as in Excel)
    const place = (n: string) => order.findIndex((x) => x.toLowerCase() === n.toLowerCase());
    const at = elsewhere(r.sheet) || place(r.sheet) >= 0 ? -1 : r.sheet.indexOf(':');
    if (at < 0) return r;
    const ends = [r.sheet.slice(0, at), r.sheet.slice(at + 1)], i = place(ends[0]), j = place(ends[1]);
    if (!ends.some((n) => n.toLowerCase() === gone)) return r;
    // (nor is there a span left when its other end is no sheet)
    if (i < 0 || j < 0 || i === j) return { ...r, broken: true };
    const step = Math.sign(j - i), a = order[ends[0].toLowerCase() === gone ? i + step : i], b = order[ends[1].toLowerCase() === gone ? j - step : j];
    return { ...r, sheet: a === b ? a : `${a}:${b}` };
  });
}

/** Whether a reference's sheet part names a file ([1]Jan, or with its folder; a sheet's own name holds none of these). */
const elsewhere = (sheet: string): boolean => /[[\\/]/.test(sheet);

/**
 * A reference's sheet part with its sheets renamed (`to` gives a sheet's new name, or undefined): the one sheet it
 * names, or the first and last of a 3-D reference's (Jan:Mar!B2; a sheet's own name holds no colon). A sheet of
 * another workbook ([1]Jan:Mar, or with its folder) is not one of these.
 */
export function renamedSheetPart(sheet: string, to: (name: string) => string | undefined): string {
  const one = to(sheet);
  if (one !== undefined) return one;
  if (elsewhere(sheet)) return sheet;
  const at = sheet.indexOf(':');
  if (at < 0) return sheet;
  const a = sheet.slice(0, at), b = sheet.slice(at + 1);
  return `${to(a) ?? a}:${to(b) ?? b}`;
}

/** Rename a sheet in a formula's references. */
export function renameSheetInFormula(text: string, from: string, to: string): string {
  const name = (n: string) => (n.toLowerCase() === from.toLowerCase() ? to : undefined);
  return mapRefs(mapNameSheets(text, name), (r) => (r.sheet !== undefined ? { ...r, sheet: renamedSheetPart(r.sheet, name) } : r));
}
