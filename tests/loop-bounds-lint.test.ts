// Loops that a number from a file or a drawing can keep going: a `for` loop that steps by an amount
// it was given (x += step, or a while loop that steps what its condition reads: while (a > PI) a -= 2 * PI,
// which never ends for an infinite a), and a `while (true)` or `for (;;)` search. A huge, NaN or Infinity angle
// hung the app three times in one week (#1163, #1165, #1166), and a bond length next to nothing made
// one loop step 1e13 times. Each such loop needs a bound on how many times it runs (a cap, or a step
// checked to be finite and large enough), said in a comment on the loop's line or the line above it:
// `// bounded: <how>`. KNOWN holds the loops there were when the check began, per file; a file may
// not gain one, and a file that loses one must lower its number (the list only shrinks). See
// docs/developers.md, Rules for changes ("Hostile input").
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

/** Unbounded loops per file when the check began. */
export const KNOWN: Record<string, number> = {
  'src/chem/aromatic.ts': 6,
  'src/chem/compound-numbers.ts': 1,
  'src/chem/cycle-net.ts': 2,
  'src/chem/cycle-path.ts': 3,
  'src/chem/electrons.ts': 2,
  'src/chem/hapto.ts': 1,
  'src/chem/labels.ts': 2,
  'src/chem/live-stereo.ts': 1,
  'src/chem/mechanism.ts': 2,
  'src/chem/nmr/spin.ts': 1,
  'src/chem/reaction.ts': 1,
  'src/chem/scheme-tree.ts': 1,
  'src/chem/smart-scheme.ts': 1,
  'src/chem/stereo.ts': 3,
  'src/chem/torsion-profile.ts': 1,
  'src/chem/untangle.ts': 3,
  'src/cli/compare.ts': 1,
  'src/cli/files.ts': 1,
  'src/cli/live.ts': 1,
  'src/deck/guides.ts': 1,
  'src/deck/notes-look.ts': 1,
  'src/design/energy.ts': 2,
  'src/design/icons.ts': 1,
  'src/design/mo.ts': 2,
  'src/design/timescale.ts': 4,
  'src/document/compare.ts': 1,
  'src/document/document.ts': 1,
  'src/document/find.ts': 1,
  'src/document/math.ts': 2,
  'src/document/protect.ts': 2,
  'src/document/references.ts': 1,
  'src/document/revisions.ts': 2,
  'src/document/table-convert.ts': 1,
  'src/document/zotero-live.ts': 1,
  'src/editor/free-space.ts': 1,
  'src/editor/guides.ts': 2,
  'src/editor/sketch.ts': 1,
  'src/format-painter.ts': 1,
  'src/io/cdx.ts': 1,
  'src/io/cdxml-sniff.ts': 2,
  'src/io/cdxml-table.ts': 1,
  'src/io/cdxml.ts': 1,
  'src/io/cfb.ts': 1,
  'src/io/doc-binary.ts': 2,
  'src/io/docx-read.ts': 1,
  'src/io/docx-write.ts': 1,
  'src/io/files.ts': 1,
  'src/io/inflate-capped.ts': 2,
  'src/io/ods.ts': 1,
  'src/io/pdf-attached.ts': 4,
  'src/io/pdf.ts': 1,
  'src/io/png-hash.ts': 1,
  'src/io/rtf.ts': 1,
  'src/io/workspace-file.ts': 1,
  'src/io/xls.ts': 3,
  'src/io/xlsx-blocks.ts': 1,
  'src/io/xlsx-relocate.ts': 2,
  'src/io/xlsx.ts': 1,
  'src/kb/tables.ts': 2,
  'src/library/library-store.ts': 1,
  'src/library/library.ts': 1,
  'src/main.ts': 1,
  'src/morph/atom-map.ts': 1,
  'src/old-webkit.ts': 1,
  'src/palettes.ts': 1,
  'src/print-layout.ts': 1,
  'src/recognise/measure.ts': 5,
  'src/recognise/reader.ts': 1,
  'src/render/emf-read.ts': 2,
  'src/render/fills.ts': 3,
  'src/render/image-header.ts': 1,
  'src/render/images.ts': 1,
  'src/render/map-box.ts': 3,
  'src/render/pdf-page.ts': 1,
  'src/render/renderer.ts': 4,
  'src/render/tiff.ts': 1,
  'src/render/vector.ts': 1,
  'src/render/wmf-read.ts': 1,
  'src/sha.ts': 1,
  'src/sheet/analysis-tools.ts': 2,
  'src/sheet/array-formulas.ts': 1,
  'src/sheet/chart.ts': 2,
  'src/sheet/csv.ts': 1,
  'src/sheet/fn-date.ts': 1,
  'src/sheet/formula-parts.ts': 2,
  'src/sheet/formula.ts': 5,
  'src/sheet/query.ts': 2,
  'src/sheet/refs.ts': 1,
  'src/sheet/workbook.ts': 1,
  'src/si/chem.ts': 2,
  'src/si/heading-format.ts': 1,
  'src/si/journal.ts': 1,
  'src/si/ms-reports.ts': 1,
  'src/si/nmr.ts': 1,
  'src/si/preview-edit.ts': 1,
  'src/si/pyjson.ts': 2,
  'src/si/scheme-edit.ts': 1,
  'src/si/si-import-refs.ts': 1,
  'src/si/source-map.ts': 1,
  'src/si/unpack-memory.ts': 1,
  'src/table.ts': 1,
  'src/text/bidi.ts': 2,
  'src/text/draw.ts': 1,
  'src/text/hyphenate.ts': 1,
  'src/text/layout.ts': 1,
  'src/text/paragraphs.ts': 1,
  'src/ui/ai-settings.ts': 1,
  'src/ui/caption-editor.ts': 1,
  'src/ui/doc-mode.ts': 1,
  'src/ui/doc-view.ts': 1,
  'src/ui/format-favorites.ts': 1,
  'src/ui/knowledge-base.ts': 1,
  'src/ui/mode-colours.ts': 2,
  'src/ui/orientation.ts': 2,
  'src/ui/picture-dialog.ts': 2,
  'src/ui/select-gallery.ts': 1,
  'src/ui/settings-previews.ts': 4,
  'src/ui/sheet-query-ui.ts': 1,
  'src/ui/sheet-view.ts': 3,
  'src/ui/si-crop.ts': 1,
  'src/ui/slide-comments.ts': 1,
  'src/ui/slide-list.ts': 2,
  'src/ui/toolboxes.ts': 3,
  'src/workspace.ts': 3,
};

/** The variable a step changes by an amount it was given (x += e, x -= e, x = x + e, x = x - e; e not a whole-number literal), or null. */
function steppedName(e: ts.Node): string | null {
  if (!ts.isBinaryExpression(e) || !ts.isIdentifier(e.left)) return null;
  const given = (r: ts.Expression) => !(ts.isNumericLiteral(r) && Number.isInteger(Number(r.text)));
  const op = e.operatorToken.kind;
  if ((op === ts.SyntaxKind.PlusEqualsToken || op === ts.SyntaxKind.MinusEqualsToken) && given(e.right)) return e.left.text;
  if (op === ts.SyntaxKind.EqualsToken && ts.isBinaryExpression(e.right)
    && (e.right.operatorToken.kind === ts.SyntaxKind.PlusToken || e.right.operatorToken.kind === ts.SyntaxKind.MinusToken)
    && ts.isIdentifier(e.right.left) && e.right.left.text === e.left.text && given(e.right.right)) return e.left.text;
  return null;
}

/** The variables a `for` loop's incrementor steps by a given amount. */
function forSteps(inc: ts.Expression | undefined): string[] {
  if (!inc) return [];
  const steps = ts.isBinaryExpression(inc) && inc.operatorToken.kind === ts.SyntaxKind.CommaToken ? [inc.left, inc.right] : [inc];
  return steps.map(steppedName).filter((n): n is string => !!n);
}

/** The variables a `while` loop's body steps by a given amount (not inside functions it defines). */
function bodySteps(body: ts.Node): string[] {
  const out: string[] = [];
  const walk = (n: ts.Node): void => {
    if (ts.isFunctionLike(n)) return;
    const name = steppedName(n);
    if (name) out.push(name);
    ts.forEachChild(n, walk);
  };
  walk(body);
  return out;
}

/** The identifiers a condition reads. */
function namesIn(e: ts.Node): Set<string> {
  const out = new Set<string>();
  const walk = (n: ts.Node): void => { if (ts.isIdentifier(n)) out.add(n.text); ts.forEachChild(n, walk); };
  walk(e);
  return out;
}

/**
 * Whether a loop's condition also counts against a fixed cap: `... && k < 1000` or
 * `k < MAX_STEPS && ...`, where k is a counter, not one of the stepped variables (x < MAX_X with
 * x += step never ends when the step is 0).
 */
function capped(cond: ts.Expression | undefined, stepped: string[]): boolean {
  if (!cond) return false;
  const parts: ts.Expression[] = [];
  const split = (e: ts.Expression): void => {
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) { split(e.left); split(e.right); } else parts.push(e);
  };
  split(cond);
  return parts.length > 1 && parts.some((e) => ts.isBinaryExpression(e)
    && (e.operatorToken.kind === ts.SyntaxKind.LessThanToken || e.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken)
    && ts.isIdentifier(e.left) && !stepped.includes(e.left.text)
    && (ts.isNumericLiteral(e.right) || (ts.isIdentifier(e.right) && /^[A-Z][A-Z0-9_]+$/.test(e.right.text))));
}

/** Whether a loop runs until a variable it steps by a given amount crosses its condition (x += step; while (a > PI) a -= 2 * PI). */
function stepsToItsCondition(node: ts.Node): boolean {
  if (ts.isForStatement(node)) {
    const stepped = forSteps(node.incrementor);
    return stepped.length > 0 && !capped(node.condition, stepped);
  }
  if ((ts.isWhileStatement(node) || ts.isDoStatement(node)) && node.expression.kind !== ts.SyntaxKind.TrueKeyword) {
    const read = namesIn(node.expression);
    const stepped = bodySteps(node.statement).filter((n) => read.has(n));
    return stepped.length > 0 && !capped(node.expression, stepped);
  }
  return false;
}

/** Whether a loop runs until something inside it stops it: while (true), for (;;). */
function endless(node: ts.Node): boolean {
  if (ts.isWhileStatement(node) || ts.isDoStatement(node)) return node.expression.kind === ts.SyntaxKind.TrueKeyword;
  return ts.isForStatement(node) && !node.condition;
}

/** The loops in `code` that need a bound and don't say one, as their line numbers. */
export function unboundedLoops(path: string, code: string): number[] {
  if (!/\bfor\b|\bwhile\b/.test(code)) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = code.split('\n');
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    if (stepsToItsCondition(node) || endless(node)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
      const said = /\/\/.*\bbounded:/.test(lines[line]) || /\/\/.*\bbounded:/.test(lines[line - 1] ?? '');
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
    if (n === 'vendor' || n === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('loops a number can keep going say their bound', () => {
  it('no file gains an unbounded loop, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = unboundedLoops(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} loop(s) without a stated bound (${was} allowed), at line(s) ${lines.join(', ')}: add a cap or a finite, large-enough step, and say it with // bounded: <how>`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} unbounded loop(s), not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
  }, 60_000);

  it('finds loops stepped by a given amount and endless searches, and takes a stated bound', () => {
    const code = [
      'for (let x = 0; x < w; x += step) f(x);',
      'for (let i = 0; i < n; i += 2) f(i);',
      'for (let i = 0; i < n; i++) f(i);',
      'for (let a = 0, b = 9; a < b; a++, b -= d) f(a);',
      'while (true) { if (g()) break; }',
      'for (;;) { if (g()) break; }',
      'do { x++; } while (true);',
      '// bounded: step is at least w / 1000 (checked above)',
      'for (let x = 0; x < w; x += step) f(x);',
      'for (let x = 0; x < w; x += 0.5) f(x); // bounded: a literal half step over w ≤ 10,000',
      'while (n < 10) n++;',
      'for (let x = 0, k = 0; x < w && k < 1000; x += step, k++) f(x);',
      'for (let x = 0; x < w && x < MAX_X; x += step) f(x);',
      'while (a > Math.PI) a -= 2 * Math.PI;',
      'while (x < end) { f(x); x = x + step; }',
      'while (i < n) { i += 1; }',
      'while (a > 0 && k < 100) { a -= d; k++; }',
      'while (q.length) { const f = () => { x += step; }; q.pop(); }',
    ].join('\n');
    expect(unboundedLoops('a.ts', code)).toEqual([1, 4, 5, 6, 7, 13, 14, 15]);
  });
});
