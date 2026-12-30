// Defined names, as Excel's Name Manager keeps them: a name for a block of cells (Yields for
// Sheet1!$C$2:$C$40), a constant (R for 0.082057) or a formula, usable in any formula in place
// of what it names. A name holding a LAMBDA is a function of the workbook's own (=Moles(B2)).
// A name belongs to the whole workbook or to one sheet; a sheet's own name wins on that sheet.

import type { Sheet } from './workbook';
import { formulaRefs, isRelativeRef, nameParts, tokenize, untokenize, type Token } from './formula';
import { Range, parseRange, typedRange, quoteSheet, colName } from './refs';
import { BUILT_IN, boundNameTokens } from './array-formulas';

export interface DefinedName {
  name: string;
  /**
   * What it stands for, as a formula: =Sheet1!$C$2:$C$40, =0.082057, =LAMBDA(n, m, n*m). Parts of a reference with no $
   * count from the cell using the name, written here as cell A1 reads them (nameRefAt), as in an .xlsx file.
   */
  formula: string;
  /** The sheet it belongs to; undefined for the whole workbook. */
  sheet?: Sheet;
  comment?: string;
  /** Hidden from the Name Manager (as add-ins make them), and kept. */
  hidden?: boolean;
}

/**
 * Why a name can't be used (null when it can): Excel's rules are a letter or _ first, then
 * letters, digits, _ and points, at most 255 characters, and nothing that reads as a cell
 * (A1, XFD99, R1C1, R or C).
 */
export function nameProblem(name: string): string | null {
  if (!name) return 'Enter a name.';
  if (name.length > 255) return 'A name can be at most 255 characters long.';
  if (/\s/.test(name)) return 'A name can\'t have spaces in it: use _ instead (Yield_A).';
  if (!/^[\p{L}_]/u.test(name)) return 'A name starts with a letter or _.';
  if (!/^[\p{L}_][\p{L}\p{M}\p{Nd}_.]*$/u.test(name)) return 'A name can contain only letters, digits, underscores (_), and periods (.).';
  if (/^(R|C|RC|R\d*C\d*|R\d+|C\d+)$/i.test(name)) return `"${name}" reads as a cell (R1C1 style), so it can't be a name.`;
  if (/^(TRUE|FALSE)$/i.test(name)) return `"${name}" can't be a name.`;
  let toks;
  try { toks = tokenize(name); } catch { return `"${name}" can't be a name.`; }
  if (toks.length !== 1 || toks[0].t !== 'name') return `"${name}" reads as a cell, so it can't be a name.`;
  return null;
}

/** Whether each name stands for other cells in each formula using it, by a reference with a part that has no $. */
const RELATIVE = new WeakMap<DefinedName, boolean>();

/** Does a name stand for other cells in each formula using it (=Sheet1!A1, not =Sheet1!$A$1)? Solver's own names never do: they keep what was typed in its window. */
export function isRelativeName(n: DefinedName): boolean {
  let is = RELATIVE.get(n);
  if (is === undefined) RELATIVE.set(n, (is = !/^solver_(adj|opt|lhs\d+|rhs\d+)$/i.test(n.name) && formulaRefs(n.formula).some(isRelativeRef)));
  return is;
}

/** Names that belong to Excel itself (print areas, filters), kept out of the Name Manager. */
export const isBuiltInName = (name: string): boolean => /^_xlnm\./i.test(name);

/** Does a list hold a name, in this scope (names are matched whatever their case)? */
export function findName(list: readonly DefinedName[], name: string, sheet: Sheet | undefined): DefinedName | undefined {
  const low = name.toLowerCase();
  return list.find((n) => n.name.toLowerCase() === low && n.sheet === sheet);
}

/** The name a formula on `home` means: the sheet's own, else the workbook's. */
export function resolveName(list: readonly DefinedName[], name: string, home: Sheet | undefined): DefinedName | undefined {
  return (home && findName(list, name, home)) || findName(list, name, undefined);
}

/** resolveName over one list of names, for many formulas: the names are put in order once. */
export function nameFinder(list: readonly DefinedName[]): (name: string, home: Sheet | undefined) => DefinedName | undefined {
  const at = new Map<Sheet | undefined, Map<string, DefinedName>>();
  for (const n of list) {
    let own = at.get(n.sheet);
    if (!own) at.set(n.sheet, (own = new Map()));
    const low = n.name.toLowerCase();
    if (!own.has(low)) own.set(low, n);
  }
  return (name, home) => {
    const low = name.toLowerCase();
    return (home && at.get(home)?.get(low)) || at.get(undefined)?.get(low);
  };
}

/** The cells a name stands for, when it is just a block of cells (=Sheet1!$C$2:$C$40); null otherwise. */
export function nameTarget(formula: string): { sheet: string | null; range: Range } | null {
  // the sheet and its ! are one optional unit, so AB5 is read as column AB, not as sheet A with B5
  const m = /^=?(?:(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\p{Nd}_.]*))!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)$/u.exec(formula.trim());
  if (!m) return null;
  const range = parseRange(m[3].toUpperCase());
  const sheet = m[1] ?? m[2];
  return range ? { sheet: sheet !== undefined ? sheet.replace(/''/g, "'") : null, range } : null;
}

/** As nameTarget, for names of whole columns or rows too: =Sheet1!$A:$B, =$3:$5. */
export function nameBlock(formula: string): ReturnType<typeof nameTarget> {
  const cells = nameTarget(formula);
  if (cells) return cells;
  const m = /^=?(?:(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\p{Nd}_.]*))!)?(\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)$/u.exec(formula.trim());
  const range = m && typedRange(m[3]), sheet = m?.[1] ?? m?.[2];
  return range ? { sheet: sheet !== undefined ? sheet.replace(/''/g, "'") : null, range } : null;
}

/** What a name for some cells refers to, as Excel writes it: =Sheet1!$A$1:$C$9. */
export function refersTo(sheet: string, r: Range): string {
  const cell = (row: number, col: number) => `$${colName(col)}$${row + 1}`;
  const a = cell(r.r1, r.c1), b = cell(r.r2, r.c2);
  return `=${quoteSheet(sheet)}!${a === b ? a : `${a}:${b}`}`;
}

/** A formula with a name changed (renaming in the Name Manager): LAMBDA names called as functions too (`calls`; off for a name spelled like a built-in function, which a call with no sheet before it means). */
export function renameInFormula(formula: string, from: string, to: string, calls = true, means: (sheet: string | undefined) => boolean = (sheet) => sheet === undefined): string {
  let toks;
  try { toks = tokenize(formula.startsWith('=') ? formula.slice(1) : formula); } catch { return formula; }
  let bound: Set<number>;
  try { bound = boundNameTokens(toks); } catch { bound = new Set(); }
  const low = from.toLowerCase();
  let changed = false;
  const out = toks.map((t, i) => {
    if (!bound.has(i) && (t.t === 'name' || (t.t === 'fn' && (calls || t.v.includes('!'))))) {
      const { sheet, name } = nameParts(t.v);
      if (name.toLowerCase() === low && means(sheet)) { changed = true; return sheet === undefined ? to : `${quoteSheet(sheet)}!${to}`; }
    }
    return t.t === 'ref' ? untokenize([t]) : t.s;
  });
  return changed ? (formula.startsWith('=') ? '=' : '') + out.join('') : formula;
}

/** Which names of a list are LAMBDAs, called as functions: one written in the name, or that of another name it stands for (=Moles). Each name is read once, however many are asked about. */
export function lambdaFinder(list: readonly DefinedName[]): (n: DefinedName) => boolean {
  const known = new Map<DefinedName, boolean>(), named = nameFinder(list), sheets = new Map<string, Sheet>();
  for (const { sheet } of list) if (sheet && !sheets.has(sheet.name.toLowerCase())) sheets.set(sheet.name.toLowerCase(), sheet);
  /** What a name says of itself: a LAMBDA, none, or as the name it stands for. */
  const read = (n: DefinedName): boolean | DefinedName => {
    let toks: Token[];
    try { toks = tokenize(n.formula.replace(/^=/, '')); } catch { return false; }
    if (toks[0]?.t === 'fn') return /^LAMBDA$/i.test(toks[0].v);
    if (toks.length !== 1 || toks[0].t !== 'name') return false;
    const { sheet, name } = nameParts(toks[0].v);
    return named(name, sheet === undefined ? n.sheet : sheets.get(sheet.toLowerCase())) ?? false;
  };
  return (n) => {
    const way = new Set<DefinedName>();
    let at: boolean | DefinedName = n;
    // bounded: each name once (names that stand for one another in a ring are none)
    while (typeof at !== 'boolean') { if (way.has(at)) { at = false; break; } way.add(at); at = known.get(at) ?? read(at); }
    for (const x of way) known.set(x, at);
    return at;
  };
}

/** A formula with this sheet written before the names that need it (`needs`), but for LET's and LAMBDA's own and those with a sheet already: Loc as Data!Loc. */
export function qualifyNames(formula: string, sheet: string, needs: (name: string) => boolean): string {
  let toks;
  try { toks = tokenize(formula.slice(1)); } catch { return formula; }
  // (a LAMBDA one called as a function too; a built-in function goes before a name of its spelling)
  const takes = (t: Token): boolean => (t.t === 'name' || (t.t === 'fn' && !BUILT_IN.has(t.v.toUpperCase()))) && !t.v.includes('!') && needs(t.v);
  if (!formula.startsWith('=') || !toks.some(takes)) return formula;
  let bound: Set<number>;
  try { bound = boundNameTokens(toks); } catch { bound = new Set(); }
  return '=' + toks.map((t, i) => (!bound.has(i) && takes(t) ? `${quoteSheet(sheet)}!${t.s}` : t.t === 'ref' ? untokenize([t]) : t.s)).join('');
}

/** A label from a cell made into a name, as Create from Selection does: "Yield (%)" → Yield__. */
export function nameFromLabel(label: string): string | null {
  let n = label.trim().replace(/[^\p{L}\p{M}\p{Nd}_.]/gu, '_');
  if (!n) return null;
  if (!/^[\p{L}_]/u.test(n)) n = '_' + n;
  return nameProblem(n) ? (nameProblem(n + '_') ? null : n + '_') : n;
}
