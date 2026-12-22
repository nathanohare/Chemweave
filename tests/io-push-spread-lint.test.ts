// A list spread into push, unshift or splice anywhere in src: `out.push(...list)`
// passes every value as an argument, which overflows the stack past about 125,000 values, so a list
// built from a file's content (its runs, points, records) can make a reader fail with a RangeError
// (four such spreads in the Word reader were turned into loops after the review of Chemweave #1288).
// Use pushAll from src/io/min-max.ts, or a loop. KNOWN holds the spreads there were when the check
// began (in src/io), or was widened to all of src, per file (most on short lists the program makes
// itself); a file may not gain one, and a file that loses one must lower its number (the list only
// shrinks).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { pushAll } from '../src/io/min-max';

const ROOT = join(__dirname, '..');

/** Spreads into push, unshift or splice per file when the check began. */
export const KNOWN: Record<string, number> = {
  'src/chem/cleanup.ts': 2,
  'src/chem/conformer-rank.ts': 1,
  'src/chem/cycles.ts': 1,
  'src/chem/electrons.ts': 3,
  'src/chem/given-pairs.ts': 1,
  'src/chem/group-smiles.ts': 2,
  'src/chem/labels.ts': 11,
  'src/chem/markush.ts': 2,
  'src/chem/molfile.ts': 1,
  'src/chem/nmr/known-peaks.ts': 1,
  'src/chem/nmr/spectrum.ts': 1,
  'src/chem/pubchem.ts': 1,
  'src/chem/push-electrons.ts': 1,
  'src/chem/r-numbers.ts': 1,
  'src/chem/reaction-io.ts': 1,
  'src/chem/ring-views.ts': 1,
  'src/chem/scheme-tree.ts': 2,
  'src/chem/smart-scheme.ts': 2,
  'src/chem/species.ts': 2,
  'src/chem/stereo.ts': 5,
  'src/cli/files.ts': 1,
  'src/cli/office.ts': 1,
  'src/cli/ops.ts': 4,
  'src/deck/canvas.ts': 1,
  'src/deck/compare.ts': 4,
  'src/deck/deck.ts': 5,
  'src/design/diagrams.ts': 4,
  'src/design/energy.ts': 8,
  'src/design/icons.ts': 1,
  'src/design/ink-snap.ts': 1,
  'src/design/mo.ts': 5,
  'src/design/templates-diagrams.ts': 3,
  'src/design/torsion.ts': 10,
  'src/design/xray.ts': 2,
  'src/document/arrange.ts': 3,
  'src/document/navigation.ts': 1,
  'src/document/references.ts': 1,
  'src/document/sort.ts': 1,
  'src/editor/arrange.ts': 7,
  'src/editor/editor.ts': 4,
  'src/editor/frames.ts': 4,
  'src/editor/table-figs.ts': 1,
  'src/feedback.ts': 1,
  'src/io/chem-formats.ts': 6,
  'src/io/clipboard.ts': 1,
  'src/io/docx-write.ts': 5,
  'src/io/odt.ts': 1,
  'src/io/pdf-fonts.ts': 1,
  'src/io/pptx-write.ts': 1,
  'src/io/round-trip-check.ts': 2,
  'src/io/rtf.ts': 1,
  'src/io/sheet-files.ts': 1,
  'src/kb/tables.ts': 1,
  'src/keep/recovery.ts': 1,
  'src/library/online.ts': 1,
  'src/library/structures.ts': 3,
  'src/main.ts': 19,
  'src/morph/atom-map.ts': 1,
  'src/morph/clip.ts': 1,
  'src/morph/paint.ts': 1,
  'src/objects.ts': 1,
  'src/recognise/editable.ts': 2,
  'src/render/object-picture.ts': 1,
  'src/render/shape-fx.ts': 2,
  'src/render/svg.ts': 1,
  'src/si/blocks.ts': 3,
  'src/si/compile-doc.ts': 1,
  'src/si/custom-text.ts': 1,
  'src/si/merge/engine.ts': 3,
  'src/si/merge/history.ts': 1,
  'src/si/merge/values.ts': 9,
  'src/si/ms-reports.ts': 2,
  'src/si/project.ts': 7,
  'src/si/scheme-edit.ts': 4,
  'src/si/si-import-text.ts': 1,
  'src/si/si-import.ts': 2,
  'src/ui/analysis-panel.ts': 1,
  'src/ui/dashboard-ui.ts': 3,
  'src/ui/diagram-dialog.ts': 6,
  'src/ui/doc-comments.ts': 3,
  'src/ui/doc-make-editable.ts': 1,
  'src/ui/doc-mode.ts': 1,
  'src/ui/doc-proofing-ui.ts': 1,
  'src/ui/file-view-pages.ts': 1,
  'src/ui/guide-window.ts': 1,
  'src/ui/hotkeys-dialog.ts': 1,
  'src/ui/ink-review.ts': 3,
  'src/ui/insert-ref-dialog.ts': 1,
  'src/ui/key-board.ts': 1,
  'src/ui/mode-problems.ts': 1,
  'src/ui/nmr-panel.ts': 1,
  'src/ui/nmr-spectrum.ts': 1,
  'src/ui/reuse-slides.ts': 1,
  'src/ui/ribbon-editor.ts': 1,
  'src/ui/ribbon-live.ts': 1,
  'src/ui/sheet-mode.ts': 5,
  'src/ui/sheet-page-ui.ts': 1,
  'src/ui/si-front.ts': 2,
  'src/ui/si-import-dialog.ts': 1,
  'src/ui/si-mode.ts': 3,
  'src/ui/si-preview.ts': 2,
  'src/ui/si-rich.ts': 2,
  'src/ui/si-spell.ts': 1,
  'src/ui/slide-compare.ts': 1,
  'src/ui/template-icons.ts': 1,
  'src/ui/toolbox-grid.ts': 2,
  'src/ui/toolboxes.ts': 1,
  'src/workspace.ts': 1,
};

/** The lines (from 1) of the calls in `code` that spread a list into push, unshift or splice. */
export function pushSpreads(path: string, code: string): number[] {
  if (!code.includes('...')) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ['push', 'unshift', 'splice'].includes(node.expression.name.text) && node.arguments.some(ts.isSpreadElement)) {
      out.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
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

describe('spreads into push in src', () => {
  it('pushAll adds a list far longer than push(...list) can take', () => {
    const big = Array.from({ length: 1_000_000 }, (_, i) => i);
    expect(() => [0].push(...big)).toThrow(RangeError);
    const to = pushAll([-1], big);
    expect(to).toHaveLength(1_000_001);
    expect(to[1_000_000]).toBe(999_999);
  });

  it('finds the spreads, and not other calls or spreads', () => {
    const code = [
      'out.push(...list);',
      'a.b.unshift(x, ...ys);',
      'xs.splice(0, 1, ...ys);',
      'out.push(x, [...ys]);',
      'f(...xs);',
      'out.push(x);',
    ].join('\n');
    expect(pushSpreads('a.ts', code)).toEqual([1, 2, 3]);
  });

  it('no file gains one, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = pushSpreads(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} spread(s) into push, unshift or splice (${was} allowed), at line(s) ${lines.join(', ')}: use pushAll from src/io/min-max.ts`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} spread(s) into push, not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
  }, 300_000);
});
