// Readers that make as much as a number in the file says. A reader that repeats a string, makes an
// array or runs a loop as many times as an attribute or a header field asks (w:val="999999999",
// a repeat count, a run length, a point count) lets one small file ask for gigabytes or hours: the
// hostile-input test found three such readers in one week, each after it shipped. Each such count
// needs a cap (Math.min with a limit, a MAX_ constant, a budget) or a comment on its line or the
// line above saying why the number can't be large: `// budget: <why>`. KNOWN holds the places there
// were when the check began, per file; a file may not gain one, and a file that loses one must lower
// its number (the list only shrinks). See docs/developers.md, Checks for the standing rules.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

/** Where the readers are. */
const SCOPE = ['io', 'sheet', 'si'];

/** Counts from the file with no cap, per file, when the check began. */
export const KNOWN: Record<string, number> = {
  'src/io/cdx.ts': 1,
  'src/io/cfb.ts': 2,
  'src/io/chem-formats.ts': 2,
  'src/io/clipboard.ts': 1,
  'src/io/doc-binary.ts': 1,
  'src/io/font-embed.ts': 5,
  'src/io/office-chart.ts': 2,
  'src/io/pdf-fonts.ts': 8,
  'src/io/png-hash.ts': 6,
  'src/io/pptx-write.ts': 1,
  'src/io/xls.ts': 2,
  'src/io/xlsx-chart.ts': 1,
  'src/sheet/numfmt.ts': 1,
  'src/sheet/solver.ts': 1,
  'src/si/ms-reports.ts': 5,
  'src/si/pyjson.ts': 2,
  'src/si/si-import-refs.ts': 1,
  'src/si/si-import.ts': 1,
};

/** Text that reads a number out of the file. */
const FROM_FILE = /\.getAttribute(?:NS)?\(|\b(?:attr|val|numVal|intAttr|numAttr|xmlAttr)\(|\bparse(?:Int|Float)\(|\bNumber\(|\.get(?:Uint|Int|Float)(?:8|16|32|64)\(|\bu(?:8|16|32)\(|\bread(?:U?Int|Uint|Float)\w*\(/;
/** Text that caps a number. */
const CAPPED = /Math\.min\(|\bclamp\w*\(|\bMAX_\w*|\b\w*LIMIT\w*\b|\b\w*BUDGET\w*\b|\b[A-Z_]*CAP\b|\bbudget\b|\bcap\(/;

/** The parts of a condition joined by && (or ||), without their brackets. */
function partsOf(cond: ts.Expression, op: ts.SyntaxKind): ts.Expression[] {
  if (ts.isParenthesizedExpression(cond)) return partsOf(cond.expression, op);
  return ts.isBinaryExpression(cond) && cond.operatorToken.kind === op ? [...partsOf(cond.left, op), ...partsOf(cond.right, op)] : [cond];
}

/** The names a sum or product counts up with: i in "2 + 8 * i", c in "c - start" (not start), out.length in itself; none in "xs[i]". */
function countersIn(e: ts.Expression): string[] {
  if (ts.isParenthesizedExpression(e)) return countersIn(e.expression);
  if (ts.isBinaryExpression(e)) {
    const k = e.operatorToken.kind;
    if (k === ts.SyntaxKind.MinusToken) return countersIn(e.left);
    return k === ts.SyntaxKind.PlusToken || k === ts.SyntaxKind.AsteriskToken ? [...countersIn(e.left), ...countersIn(e.right)] : [];
  }
  return ts.isNumericLiteral(e) ? [] : ts.isPrefixUnaryExpression(e) || ts.isPostfixUnaryExpression(e) ? [e.operand.getText()] : ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) ? [e.getText()] : [];
}

/** Whether a for loop's last part makes a name larger: k++, ++k, k += 2 (also beside another, "k++, i--"). */
function countsUp(e: ts.Expression, name: string): boolean {
  if (ts.isBinaryExpression(e)) return e.operatorToken.kind === ts.SyntaxKind.CommaToken ? countsUp(e.left, name) || countsUp(e.right, name) : e.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken && e.left.getText() === name;
  return (ts.isPostfixUnaryExpression(e) || ts.isPrefixUnaryExpression(e)) && e.operator === ts.SyntaxKind.PlusPlusToken && e.operand.getText() === name;
}

/** What one comparison of a loop's condition counts to, and the names it counts with, or null when it is no count. */
function boundOf(n: ts.ForStatement | ts.WhileStatement | ts.DoStatement, cond: ts.Expression): { count: ts.Expression; of: string[] } | null {
  if (!ts.isBinaryExpression(cond)) return null;
  const k = cond.operatorToken.kind;
  // (a name or a list's length, "while (i < n)", "while (out.length < n)"; any other left side of a while is no counter)
  const counter = (e: ts.Expression) => ts.isIdentifier(e) || ts.isPrefixUnaryExpression(e) || ts.isPostfixUnaryExpression(e) || (ts.isPropertyAccessExpression(e) && e.name.text === 'length');
  if (k === ts.SyntaxKind.LessThanToken || k === ts.SyntaxKind.LessThanEqualsToken) return !ts.isForStatement(n) && !counter(cond.left) ? null : { count: cond.right, of: countersIn(cond.left) };
  if (k === ts.SyntaxKind.GreaterThanToken || k === ts.SyntaxKind.GreaterThanEqualsToken) {
    if (!ts.isNumericLiteral(cond.right)) return { count: cond.left, of: countersIn(cond.right) };
    // counting down to a number: the count is where it starts (in a loop that counts up, "k >= 0" is a
    // lower bound, no count and no cap)
    if (ts.isPostfixUnaryExpression(cond.left)) return cond.left.operator === ts.SyntaxKind.MinusMinusToken ? { count: cond.left.operand, of: countersIn(cond.left) } : null;
    if (ts.isForStatement(n) && n.incrementor && countsUp(n.incrementor, cond.left.getText())) return null;
    const start = ts.isForStatement(n) && n.initializer && ts.isVariableDeclarationList(n.initializer) ? n.initializer.declarations.find((d) => d.name.getText() === cond.left.getText())?.initializer : undefined;
    if (start) return { count: start, of: countersIn(cond.left) };
  }
  return null;
}

/**
 * The counts a loop runs to that the file can make large: each part of its condition. Parts joined
 * by && that count with the same name cap each other, so "i < n && i < MAX_ROWS" and
 * "i < n && 2 + 8 * i < bytes.length" have none; one on another name needs a `// budget:` comment.
 */
function loopCounts(n: ts.ForStatement | ts.WhileStatement | ts.DoStatement, large: (count: ts.Expression) => boolean): ts.Expression[] {
  const cond = ts.isForStatement(n) ? n.condition : n.expression;
  if (!cond) return [];
  return partsOf(cond, ts.SyntaxKind.BarBarToken).flatMap((side) => {
    const bounds = partsOf(side, ts.SyntaxKind.AmpersandAmpersandToken).flatMap((p) => boundOf(n, p) ?? []);
    return bounds.filter((b) => large(b.count) && !bounds.some((c) => c !== b && c.of.some((x) => b.of.includes(x)) && !large(c.count))).map((b) => b.count);
  });
}

/** The count a node makes things by, or null: s.repeat(n), new Array(n), Array.from({ length: n }), new Uint8Array(n). (A loop's: loopCounts.) */
function countOf(n: ts.Node): ts.Expression | null {
  if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'repeat' && n.arguments.length === 1) return n.arguments[0];
  if ((ts.isNewExpression(n) || ts.isCallExpression(n)) && ts.isIdentifier(n.expression) && /^(?:Array|(?:Ui|I)nt(?:8|16|32)Array|Uint8ClampedArray|Float(?:32|64)Array|Big(?:Ui|I)nt64Array)$/.test(n.expression.text)
    && n.arguments?.length === 1 && !ts.isArrayLiteralExpression(n.arguments[0]) && !ts.isStringLiteral(n.arguments[0])) return n.arguments[0];
  if (ts.isCallExpression(n) && n.expression.getText() === 'Array.from' && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
    const len = n.arguments[0].properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'length');
    if (len && ts.isPropertyAssignment(len)) return len.initializer;
  }
  if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && /^pad(?:Start|End)$/.test(n.expression.name.text) && n.arguments.length >= 1) return n.arguments[0];
  if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && /^(?:Shared)?ArrayBuffer$/.test(n.expression.text) && n.arguments?.length) return n.arguments[0];
  // list.length = n
  if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left) && n.left.name.text === 'length') return n.right;
  return null;
}

/** The text of a call's name with its bracket, as FROM_FILE and CAPPED look for: "x.getAttribute(…)" is ".getAttribute(". */
function calleeText(n: ts.CallExpression): string {
  const f = n.expression;
  return ts.isPropertyAccessExpression(f) ? `${ts.isIdentifier(f.expression) ? f.expression.text : ''}.${f.name.text}(` : ts.isIdentifier(f) ? `${f.text}(` : '';
}

/**
 * Whether an expression is itself a cap: Math.min(…), clamp(…), a MAX_ limit or a budget. A cap
 * somewhere inside it, on another part, is not one.
 */
function isCap(e: ts.Node): boolean {
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return isCap(e.expression);
  if (ts.isCallExpression(e)) return CAPPED.test(calleeText(e));
  if (ts.isIdentifier(e)) return CAPPED.test(e.text);
  return ts.isPropertyAccessExpression(e) && CAPPED.test(e.name.text);
}

/** What a condition says is no more than a cap when it is true (or, with `when` false, when it is not): the n of "n < MAX_ROWS", or of "n > MAX_ROWS" when that is false; as text. */
function cappedWhen(cond: ts.Expression, when: boolean): string[] {
  if (ts.isParenthesizedExpression(cond)) return cappedWhen(cond.expression, when);
  if (ts.isPrefixUnaryExpression(cond) && cond.operator === ts.SyntaxKind.ExclamationToken) return cappedWhen(cond.operand, !when);
  if (!ts.isBinaryExpression(cond)) return [];
  const k = cond.operatorToken.kind;
  if (k === (when ? ts.SyntaxKind.AmpersandAmpersandToken : ts.SyntaxKind.BarBarToken)) return [...cappedWhen(cond.left, when), ...cappedWhen(cond.right, when)];
  const less = k === ts.SyntaxKind.LessThanToken || k === ts.SyntaxKind.LessThanEqualsToken, more = k === ts.SyntaxKind.GreaterThanToken || k === ts.SyntaxKind.GreaterThanEqualsToken;
  if (!less && !more) return [];
  const [small, large] = less === when ? [cond.left, cond.right] : [cond.right, cond.left];
  return isCap(large) ? [small.getText()] : [];
}

/** The values given to each name under a node: its declarations' and those assigned to it later. */
const valuesIn = new WeakMap<ts.Node, Map<string, ts.Expression[]>>();
function valuesUnder(scope: ts.Node): Map<string, ts.Expression[]> {
  let all = valuesIn.get(scope);
  if (!all) {
    const m = (all = new Map<string, ts.Expression[]>());
    const add = (k: string, v: ts.Expression) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) add(n.name.text, n.initializer);
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left)) add(n.left.text, n.right);
      ts.forEachChild(n, visit);
    };
    visit(scope);
    valuesIn.set(scope, all);
  }
  return all;
}

/** Whether a block, loop or list of case lines declares a name itself (not in a block inside it). */
function declares(n: ts.Node, name: string): boolean {
  const list = ts.isBlock(n) || ts.isSourceFile(n) || ts.isCaseOrDefaultClause(n) ? n.statements.flatMap((s) => (ts.isVariableStatement(s) ? [s.declarationList] : []))
    : ts.isForStatement(n) && n.initializer && ts.isVariableDeclarationList(n.initializer) ? [n.initializer] : [];
  return list.some((l) => l.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === name));
}

/** The values a name can hold where it is read: those given to it in the nearest block that declares it, so another "n" elsewhere in the function (with its own cap) is not taken for this one; in the whole function when none does. */
function valuesOf(id: ts.Identifier): ts.Expression[] {
  let p: ts.Node = id;
  while (p.parent && !ts.isFunctionLike(p) && !declares(p, id.text)) p = p.parent;
  return valuesUnder(p).get(id.text) ?? [];
}

/**
 * Whether a count reads a number from the file that nothing caps. Each part of it is looked at on
 * its own: a call that reads from the file, or a name whose value does (followed to its
 * declarations, a few levels deep). A capped part (isCap) is passed over, and only that part, so
 * a Math.min on one factor doesn't hide the other, here or in a name's value; a name capped before
 * it is read ("n = Math.min(n, MAX_ROWS)") is capped until it is given another value. Of a choice
 * ("n > MAX_ROWS ? 0 : n") each side is looked at, less what the choice itself caps there. A list's .length is bounded by
 * what was read and doesn't count.
 */
function fromFileUncapped(count: ts.Node, depth = 0): boolean {
  if (isCap(count)) return false;
  if (ts.isPropertyAccessExpression(count)) return count.name.text !== 'length' && fromFileUncapped(count.expression, depth);
  if (ts.isCallExpression(count) && FROM_FILE.test(calleeText(count))) return true;
  if (ts.isIdentifier(count)) {
    if (depth > 3) return false;
    const values = [...valuesOf(count)].sort((a, b) => a.pos - b.pos);
    const cap = values.findLastIndex((v) => isCap(v) && v.end <= count.pos);
    return values.slice(cap + 1).some((v) => fromFileUncapped(v, depth + 1));
  }
  // (what a choice is made on is no part of its value)
  if (ts.isConditionalExpression(count)) {
    const side = (e: ts.Expression, when: boolean) => !cappedWhen(count.condition, when).includes(e.getText()) && fromFileUncapped(e, depth);
    return side(count.whenTrue, true) || side(count.whenFalse, false);
  }
  return ts.forEachChild(count, (c) => fromFileUncapped(c, depth) || undefined) ?? false;
}

/** The places in `code` that make as many things as a number from the file asks, with no cap and no stated budget, as line numbers. */
export function uncappedCounts(path: string, code: string): number[] {
  if (!FROM_FILE.test(code)) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split('\n');
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    const large = (count: ts.Expression) => !ts.isNumericLiteral(count) && fromFileUncapped(count);
    const count = countOf(node);
    if ((count && large(count)) || ((ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) && loopCounts(node, large).length)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
      const said = /\/\/.*\bbudget:/.test(lines[line]) || /\/\/.*\bbudget:/.test(lines[line - 1] ?? '');
      if (!said) out.push(line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('readers cap what a number in the file can make', () => {
  it('no reader gains an uncapped count, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    // (the file readers: src/io, and the spreadsheet's and SI project's own readers)
    for (const p of SCOPE.flatMap((d) => walk(join(ROOT, 'src', d)))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = uncappedCounts(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} count(s) from the file with no cap (${was} allowed), at line(s) ${lines.join(', ')}: cap it (Math.min with a MAX_ limit) or say why it stays small with // budget: <why>`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} uncapped count(s), not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
  }, 60_000);

  it('finds a repeat, an array or a loop sized by a number from the file, and takes a cap or a stated budget', () => {
    const code = [
      'function a(el: Element) { return "x".repeat(Number(el.getAttribute("n"))); }',
      'function b(el: Element) { const n = parseInt(el.getAttribute("n") ?? "0", 10); return new Array(n).fill(0); }',
      'function c(v: DataView) { const n = v.getUint32(0, true); const out = []; for (let i = 0; i < n; i++) out.push(i); return out; }',
      'function d(el: Element) { const n = Math.min(Number(el.getAttribute("n")), MAX_ROWS); return Array.from({ length: n }, () => 0); }',
      'function e(el: Element) { const n = Number(el.getAttribute("n")); return " ".repeat(n); } // budget: n is a column count, checked ≤ 16,384 by the caller',
      'function f(xs: string[]) { for (let i = 0; i < xs.length; i++) g(xs[i]); }',
      'function g(w: number) { return new Float32Array(w * 4); }',
      'function h(el: Element) { const n = Number(el.getAttribute("n")); return new Uint8Array(n); }',
      'function i(el: Element, rows: string[]) { const n = Number(el.getAttribute("n")); return new Array(n * rows.length); }',
      'function j(el: Element) { const n = Number(el.getAttribute("n")), m = Math.min(Number(el.getAttribute("m")), MAX_COLS); return new Array(n * m); }',
      'function k(v: DataView) { let n = v.getUint16(0); const out = []; while (n-- > 0) out.push(0); return out; }',
      'function l(v: DataView) { const out = []; for (let i = v.getUint32(0); i > 0; i--) out.push(i); return out; }',
      'function m(el: Element) { return "".padEnd(Number(el.getAttribute("w"))); }',
      'function o(v: DataView, xs: number[]) { xs.length = v.getUint32(4); return new ArrayBuffer(v.getUint32(0)); }',
      'function p(el: Element, rows: string[]) { return new Array(rows.length * 2); }',
    ].join('\n');
    expect(uncappedCounts('a.ts', code)).toEqual([1, 2, 3, 8, 9, 10, 11, 12, 13, 14, 14]);
  });

  it('a cap on one part of a count hides only that part', () => {
    const code = [
      'function a(el: Element) { const n = Number(el.getAttribute("n")), m = Number(el.getAttribute("m")); return new Array(n * Math.min(m, MAX_COLS)); }',
      'function b(el: Element) { const n = Number(el.getAttribute("n")), m = Number(el.getAttribute("m")); const size = n * Math.min(m, MAX_COLS); return new Array(size); }',
      'function c(el: Element) { return new Array(Number(el.getAttribute("n")) + MAX_COLS); }',
      'function d(el: Element) { const n = Number(el.getAttribute("n")), m = Number(el.getAttribute("m")); return new Array(Math.min(n, MAX_ROWS) * Math.min(m, MAX_COLS)); }',
      'function e(el: Element) { const n = Number(el.getAttribute("n")); return new Array(Math.min(n * 2, MAX_ROWS)); }',
      'function f(el: Element) { let n = Number(el.getAttribute("n")); n = Math.min(n, MAX_ROWS); return new Array(n * 2); }',
      'function g(el: Element) { const n = Number(el.getAttribute("n")); return new Array(n > 0 ? Math.min(n, MAX_ROWS) : 1); }',
      'function h(el: Element) { const n = Number(el.getAttribute("n")); return new Array(n > MAX_ROWS ? MAX_ROWS : n); }',
      // (a choice on a cap covers only what it is made on)
      'function k1(el: Element) { const n = Number(el.getAttribute("n")), m = Number(el.getAttribute("m")); return new Array(m > MAX_COLS ? 1 : n); }',
      'function k2(el: Element) { const n = Number(el.getAttribute("n")); return new Array(n > MAX_ROWS ? n : 1); }',
      'function k3(el: Element) { const n = Number(el.getAttribute("n")); return new Array(n > 0 && n <= MAX_ROWS ? n : 0); }',
      'function k4(el: Element) { const n = Number(el.getAttribute("n")), k = !(n < 0 || n > MAX_ROWS) ? n : 0; return new Array(k); }',
      // (a name capped, then given another number; one capped only after it is used)
      'function k5(el: Element) { let n = Math.min(Number(el.getAttribute("n")), MAX_ROWS); use(n); n = Number(el.getAttribute("m")); return new Array(n); }',
      'function k6(el: Element) { let n = Number(el.getAttribute("n")); const a = new Array(n); n = Math.min(n, MAX_ROWS); return [a, n]; }',
      // (another n, with a cap of its own, in another block)
      'function i(el: Element) { if (el.id) { const n = Math.min(Number(el.id), 5); use(n); } else { const n = Number(el.getAttribute("n")); return new Array(n); } }',
    ].join('\n');
    expect(uncappedCounts('a.ts', code)).toEqual([1, 2, 3, 9, 10, 13, 14, 15]);
  });

  it('reads each part of a loop condition, and a while that tests a length', () => {
    const code = [
      'function a(v: DataView, into?: number[]) { const n = v.getUint32(0); for (let k = 0; k < n && into; k++) into.push(k); }',
      'function b(v: DataView, into?: number[]) { const n = v.getUint32(0); for (let k = 0; into && (k < n); k++) into.push(k); }',
      'function c(v: DataView) { const n = v.getUint32(0), out = []; while (out.length < n) out.push(0); }',
      'function d(v: DataView) { const n = v.getUint32(0), out = []; while (n > out.length && ok) out.push(0); }',
      'function e(v: DataView) { const n = v.getUint32(0); let i = 0; do { use(i++); } while (i < n); }',
      'function f(v: DataView) { const n = v.getUint32(0); let i = 0; while (more || i < n) i++; }',
      // (another part of the condition that caps the same counter)
      'function g(v: DataView) { const n = v.getUint32(0); for (let k = 0; k < n && k < MAX_ROWS; k++) use(k); }',
      'function h(v: DataView, b: Uint8Array) { const n = v.getUint32(0); for (let k = 0; k < n && 8 + 4 * k < b.length; k++) use(k); }',
      'function i(v: DataView) { const s = v.getUint32(0), e = v.getUint32(4); for (let c = s; c <= e && c - s < 256; c++) use(c); }',
      'function j(v: DataView, out: number[]) { while (out.length < 100) out.push(v.getUint8(out.length)); }',
      // (one that caps something else, or an item rather than the counter, does not)
      'function k(v: DataView, b: number[]) { const n = v.getUint32(0); for (let k = 0; k < n && b[k] < 5; k++) use(k); }',
      'function l(v: DataView, depth: number) { const n = v.getUint32(0); for (let k = 0; k < n && depth < 5; k++) use(k); }',
      // (a lower bound caps nothing)
      'function n(v: DataView) { const n = v.getUint32(0); for (let k = 0; k < n && k >= 0; k++) use(k); }',
      'function o(v: DataView) { const n = v.getUint32(0); for (let k = 0; k >= 0 && k < n; k += 2) use(k); }',
      'function p(v: DataView) { const n = v.getUint32(0); let k = 0; while (k < n && k++ >= 0) use(k); }',
      'function q(v: DataView) { for (let k = v.getUint32(0); k >= 0; k--) use(k); }',
      'function m(v: DataView) { let room = 100; const s = v.getUint32(0); for (let c = s; room > 0; c++) room--; }',
    ].join('\n');
    expect(uncappedCounts('a.ts', code)).toEqual([1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16]);
  });
});
