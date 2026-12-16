// Loops that a number from a file or a drawing can keep going: a `for` loop that steps by an amount
// it was given (x += step), and a `while (true)` or `for (;;)` search. A huge, NaN or Infinity angle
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
  'src/chem/aromatic.ts': 4,
  'src/chem/cycle-net.ts': 2,
  'src/chem/electrons.ts': 1,
  'src/chem/hapto.ts': 1,
  'src/chem/live-stereo.ts': 1,
  'src/chem/mechanism.ts': 2,
  'src/chem/nmr/spin.ts': 1,
  'src/chem/reaction.ts': 1,
  'src/chem/scheme-tree.ts': 1,
  'src/chem/stereo.ts': 3,
  'src/chem/torsion-profile.ts': 1,
  'src/chem/untangle.ts': 1,
  'src/cli/compare.ts': 1,
  'src/cli/files.ts': 1,
  'src/cli/live.ts': 1,
  'src/deck/guides.ts': 1,
  'src/deck/notes-look.ts': 1,
  'src/design/energy.ts': 2,
  'src/design/icons.ts': 1,
  'src/design/timescale.ts': 4,
  'src/document/find.ts': 1,
  'src/document/math.ts': 2,
  'src/document/protect.ts': 2,
  'src/document/references.ts': 1,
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
  'src/io/docx-write.ts': 1,
  'src/io/files.ts': 1,
  'src/io/inflate-capped.ts': 2,
  'src/io/pdf-attached.ts': 4,
  'src/io/rtf.ts': 1,
  'src/io/workspace-file.ts': 1,
  'src/io/xlsx-blocks.ts': 1,
  'src/io/xlsx-relocate.ts': 1,
  'src/io/xlsx.ts': 1,
  'src/library/library-store.ts': 1,
  'src/library/library.ts': 1,
  'src/main.ts': 1,
  'src/morph/atom-map.ts': 1,
  'src/old-webkit.ts': 1,
  'src/palettes.ts': 1,
  'src/print-layout.ts': 1,
  'src/recognise/measure.ts': 5,
  'src/recognise/reader.ts': 1,
  'src/render/fills.ts': 3,
  'src/render/images.ts': 1,
  'src/render/map-box.ts': 3,
  'src/render/tiff.ts': 1,
  'src/sha.ts': 1,
  'src/sheet/analysis-tools.ts': 2,
  'src/sheet/array-formulas.ts': 1,
  'src/sheet/chart.ts': 2,
  'src/sheet/formula.ts': 4,
  'src/sheet/query.ts': 2,
  'src/sheet/refs.ts': 1,
  'src/sheet/workbook.ts': 1,
  'src/si/chem.ts': 2,
  'src/si/journal.ts': 1,
  'src/si/ms-reports.ts': 1,
  'src/si/nmr.ts': 1,
  'src/si/pyjson.ts': 2,
  'src/si/scheme-edit.ts': 1,
  'src/si/si-import-refs.ts': 1,
  'src/si/source-map.ts': 1,
  'src/si/unpack-memory.ts': 1,
  'src/table.ts': 1,
  'src/text/bidi.ts': 1,
  'src/text/draw.ts': 1,
  'src/text/layout.ts': 1,
  'src/ui/ai-settings.ts': 1,
  'src/ui/caption-editor.ts': 1,
  'src/ui/doc-mode.ts': 1,
  'src/ui/doc-view.ts': 1,
  'src/ui/format-favorites.ts': 1,
  'src/ui/knowledge-base.ts': 1,
  'src/ui/mode-colours.ts': 1,
  'src/ui/orientation.ts': 2,
  'src/ui/picture-dialog.ts': 2,
  'src/ui/select-gallery.ts': 1,
  'src/ui/settings-previews.ts': 4,
  'src/ui/sheet-query-ui.ts': 1,
  'src/ui/si-crop.ts': 1,
  'src/ui/slide-comments.ts': 1,
  'src/ui/slide-list.ts': 1,
  'src/ui/toolboxes.ts': 2,
  'src/workspace.ts': 3,
};

/** Whether a `for` loop's step is an amount it was given: x += e or x -= e with e not a whole-number literal. */
function stepsByGivenAmount(inc: ts.Expression | undefined): boolean {
  if (!inc) return false;
  const steps = ts.isBinaryExpression(inc) && inc.operatorToken.kind === ts.SyntaxKind.CommaToken ? [inc.left, inc.right] : [inc];
  return steps.some((e) => ts.isBinaryExpression(e)
    && (e.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || e.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken)
    && !(ts.isNumericLiteral(e.right) && Number.isInteger(Number(e.right.text))));
}

/** Whether a loop's condition also counts against a fixed cap: `... && k < 1000` or `k < MAX_STEPS && ...`. */
function capped(cond: ts.Expression | undefined): boolean {
  if (!cond) return false;
  const parts: ts.Expression[] = [];
  const split = (e: ts.Expression): void => {
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) { split(e.left); split(e.right); } else parts.push(e);
  };
  split(cond);
  return parts.length > 1 && parts.some((e) => ts.isBinaryExpression(e)
    && (e.operatorToken.kind === ts.SyntaxKind.LessThanToken || e.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken)
    && (ts.isNumericLiteral(e.right) || (ts.isIdentifier(e.right) && /^[A-Z][A-Z0-9_]+$/.test(e.right.text))));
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
    if ((ts.isForStatement(node) && stepsByGivenAmount(node.incrementor) && !capped(node.condition)) || endless(node)) {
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
    ].join('\n');
    expect(unboundedLoops('a.ts', code)).toEqual([1, 4, 5, 6, 7]);
  });
});
