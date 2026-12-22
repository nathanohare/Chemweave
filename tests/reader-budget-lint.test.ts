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
  'src/io/pptx-read.ts': 1,
  'src/io/pptx-write.ts': 1,
  'src/io/xls.ts': 2,
  'src/io/xlsx-chart.ts': 1,
  'src/io/xlsx.ts': 2,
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

/** The text an expression stands for: identifiers it reads replaced by their declarations' values, a few levels deep. */
function expand(e: ts.Node, scope: ts.Node, sf: ts.SourceFile, depth = 0): string {
  let text = e.getText(sf);
  if (depth > 2) return text;
  const names = new Set<string>();
  const find = (n: ts.Node): void => { if (ts.isIdentifier(n)) names.add(n.text); ts.forEachChild(n, find); };
  find(e);
  const decl = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && names.has(n.name.text) && n.initializer) text += ` ${expand(n.initializer, scope, sf, depth + 1)}`;
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && names.has(n.left.text)) text += ` ${n.right.getText(sf)}`;
    ts.forEachChild(n, decl);
  };
  decl(scope);
  return text;
}

/** The function (or file) an expression sits in. */
function scopeOf(n: ts.Node): ts.Node {
  for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return p;
  return n.getSourceFile();
}

/** The count a node makes things by, or null: s.repeat(n), new Array(n), Array.from({ length: n }), new Uint8Array(n), for (...; i < n; i++). */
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
  // for (…; i < n; …), for (…; n > i; …), for (let i = n; i > 0; i--), while (i < n), while (n-- > 0)
  const cond = ts.isForStatement(n) ? n.condition : ts.isWhileStatement(n) ? n.expression : undefined;
  if (cond && ts.isBinaryExpression(cond)) {
    const k = cond.operatorToken.kind;
    if (k === ts.SyntaxKind.LessThanToken || k === ts.SyntaxKind.LessThanEqualsToken) return ts.isWhileStatement(n) && !ts.isIdentifier(cond.left) ? null : cond.right;
    if (k === ts.SyntaxKind.GreaterThanToken || k === ts.SyntaxKind.GreaterThanEqualsToken) {
      if (!ts.isNumericLiteral(cond.right)) return cond.left;
      // counting down to a number: the count is where it starts
      if (ts.isPostfixUnaryExpression(cond.left)) return cond.left.operand;
      if (ts.isForStatement(n) && n.initializer && ts.isVariableDeclarationList(n.initializer)) return n.initializer.declarations[0]?.initializer ?? null;
    }
  }
  return null;
}

/**
 * Whether a count reads a number from the file that nothing caps. Each part of it is looked at on
 * its own: a call that reads from the file, or a name whose value does (followed to its
 * declarations), with no cap in that part's own text, so a Math.min on another part doesn't hide
 * it; a list's .length is bounded by what was read and doesn't count.
 */
function fromFileUncapped(count: ts.Expression, scope: ts.Node, sf: ts.SourceFile): boolean {
  if (CAPPED.test(count.getText(sf))) return false;
  let found = false;
  const look = (n: ts.Node): void => {
    if (found) return;
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'length') return;
    if (ts.isCallExpression(n) && FROM_FILE.test(n.getText(sf))) { found = true; return; }
    if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) {
      const text = expand(n, scope, sf);
      if (FROM_FILE.test(text) && !CAPPED.test(text)) { found = true; return; }
    }
    ts.forEachChild(n, look);
  };
  look(count);
  return found;
}

/** The places in `code` that make as many things as a number from the file asks, with no cap and no stated budget, as line numbers. */
export function uncappedCounts(path: string, code: string): number[] {
  if (!FROM_FILE.test(code)) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split('\n');
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    const count = countOf(node);
    if (count && !ts.isNumericLiteral(count) && fromFileUncapped(count, scopeOf(node), sf)) {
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
});
