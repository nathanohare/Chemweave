// A list spread into push, unshift or splice in the readers and writers (src/io): `out.push(...list)`
// passes every value as an argument, which overflows the stack past about 125,000 values, so a list
// built from a file's content (its runs, points, records) can make a reader fail with a RangeError
// (four such spreads in the Word reader were turned into loops after the review of Chemweave #1288).
// Use pushAll from src/io/min-max.ts, or a loop. KNOWN holds the spreads there were when the check
// began, per file (most on short lists the program makes itself); a file may not gain one, and a
// file that loses one must lower its number (the list only shrinks).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { pushAll } from '../src/io/min-max';

const ROOT = join(__dirname, '..');

/** Spreads into push, unshift or splice per file when the check began. */
export const KNOWN: Record<string, number> = {
  'src/io/cdxml-write.ts': 1,
  'src/io/chem-formats.ts': 9,
  'src/io/clipboard.ts': 1,
  'src/io/docx-read.ts': 2,
  'src/io/docx-write.ts': 10,
  'src/io/odt.ts': 1,
  'src/io/ole-object.ts': 2,
  'src/io/pdf-fonts.ts': 1,
  'src/io/picture-drawing.ts': 1,
  'src/io/pptx-read.ts': 1,
  'src/io/pptx-write.ts': 3,
  'src/io/round-trip-check.ts': 2,
  'src/io/rtf.ts': 1,
  'src/io/sheet-files.ts': 1,
  'src/io/xlsx.ts': 3,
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
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('spreads into push in src/io', () => {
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
    for (const p of walk(join(ROOT, 'src', 'io'))) {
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
