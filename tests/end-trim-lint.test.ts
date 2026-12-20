// End-anchored trims written as a regular expression: `/\s+$/`, `/\n+$/`, `/ +$/`, `/[. ]+$/`. The
// engine tries such a pattern from each character of a run and looks to the end of the text each
// time, so a run of tens of thousands of spaces or line breaks in pasted text or a file that is not at
// its end takes seconds (coordinators' batch of damaged or hostile files). Take them off with
// `trimEnd()`, or `trimEndWhere`, `trimEndNewlines` and `trimEndSpaces` from src/text/space-runs.ts,
// which read the run once. KNOWN holds those there were when the check began, per file (mostly on
// short names and labels); a file may not gain one, and a file that loses one must lower its number
// (the list only shrinks).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..');

/** End-anchored trims per file when the check began. */
export const KNOWN: Record<string, number> = {
  'src/chem/hrms.ts': 2,
  'src/chem/labels.ts': 1,
  'src/chem/nmr/frequency.ts': 1,
  'src/chem/r-numbers.ts': 1,
  'src/chem/species.ts': 1,
  'src/cli/figures.ts': 1,
  'src/document/references.ts': 2,
  'src/io/batch-convert.ts': 1,
  'src/io/docx-read.ts': 1,
  'src/io/molfile-3d.ts': 2,
  'src/io/path-name.ts': 1,
  'src/io/workspace-file.ts': 1,
  'src/keep/shared.ts': 1,
  'src/library/online.ts': 1,
  'src/main.ts': 1,
  'src/si/folder.ts': 2,
  'src/si/ids.ts': 2,
  'src/si/ms-check.ts': 1,
  'src/si/ms-parse.ts': 1,
  'src/si/ms-read.ts': 1,
  'src/si/packed.ts': 1,
  'src/si/si-import.ts': 2,
  'src/si/unpack-memory.ts': 1,
  'src/ui/si-manuscript.ts': 1,
  'src/ui/si-mode.ts': 1,
  'src/ui/watch-object-file.ts': 1,
};

/** A pattern that is one character, or one bracketed set of them, repeated to the end: `/\s+$/`, `/[ .]*$/u`. */
const END_TRIM = /^\/(?:\\[snrt]| |\[(?:[^\]\\]|\\.)*\])[+*]\$\/[a-z]*$/;

/** The lines (from 1) of the end-anchored trims in `code`. */
export function endTrims(path: string, code: string): number[] {
  if (!code.includes('$/')) return [];
  const sf = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.RegularExpressionLiteral && END_TRIM.test(node.getText(sf))) out.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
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

describe('end-anchored trims', () => {
  it('no file gains one, and the known list only shrinks', () => {
    const found: Record<string, number[]> = {};
    for (const p of walk(join(ROOT, 'src'))) {
      const path = relative(ROOT, p).replace(/\\/g, '/');
      const lines = endTrims(path, readFileSync(p, 'utf8'));
      if (lines.length) found[path] = lines;
    }
    const problems: string[] = [];
    for (const [path, lines] of Object.entries(found)) {
      const was = KNOWN[path] ?? 0;
      if (lines.length > was) problems.push(`${path}: ${lines.length} end-anchored trim(s) (${was} allowed), at line(s) ${lines.join(', ')}: use trimEnd() or a helper from src/text/space-runs.ts`);
    }
    for (const [path, was] of Object.entries(KNOWN)) {
      const n = found[path]?.length ?? 0;
      if (n < was) problems.push(`${path} now has ${n} end-anchored trim(s), not ${was}: lower its number in KNOWN (the list only shrinks)`);
    }
    expect(problems).toEqual([]);
  }, 60_000);

  it('finds the trims, and not patterns that only end at the end', () => {
    const code = [
      "a.replace(/\\s+$/, '');",
      "a.replace(/\\n+$/, '');",
      "a.replace(/ *$/, '');",
      "a.replace(/[. ]+$/u, '');",
      "a.replace(/[\\]x]+$/, '');",
      "/^\\s*$/.test(a);",
      "/\\d+$/.test(a);",
      "a.replace(/x\\s+$/, '');",
      "const s = '/\\s+$/';",
    ].join('\n');
    expect(endTrims('a.ts', code)).toEqual([1, 2, 3, 4, 5]);
  });
});
