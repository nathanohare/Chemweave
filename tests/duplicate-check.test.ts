// The duplicate-code check (scripts/duplicate-check.mjs): a function or word list a branch adds
// under src/ that copies one already there.
import { describe, expect, it } from 'vitest';
import { isNew, pieces, problems, tokens } from '../scripts/duplicate-check.mjs';

const helper = (name: string, guard = 'Number.isFinite(w) && Number.isFinite(h)') => `
export function ${name}(img: { w: number; h: number }, box: { x: number; y: number; w: number; h: number }) {
  const w = img.w, h = img.h;
  if (!(${guard})) return null;
  const x = Math.max(0, Math.min(box.x, w)), y = Math.max(0, Math.min(box.y, h));
  const right = Math.max(x, Math.min(box.x + box.w, w)), bottom = Math.max(y, Math.min(box.y + box.h, h));
  return { x, y, w: right - x, h: bottom - y, area: (right - x) * (bottom - y), whole: x === 0 && y === 0 && right === w && bottom === h };
}`;
const all = (n: number) => new Set(Array.from({ length: n }, (_, i) => i + 1));

describe('the duplicate-code check', () => {
  it('makes names and literals alike, so a renamed copy has the same tokens', () => {
    expect(tokens('a + 1')).toEqual(tokens('b + 2'));
    expect(tokens("f('x')")).toEqual(tokens('g("y")'));
  });

  it('finds a new function that copies one already there, under another name', () => {
    const old = pieces('src/a.ts', helper('cropBox'));
    const copy = pieces('src/b.ts', helper('clipRect'));
    const out = problems([old, copy], new Map([['src/b.ts', all(9)]]));
    expect(out).toEqual([expect.stringMatching(/^src\/b\.ts:2: clipRect is \d+% the same as cropBox at src\/a\.ts:2/)]);
  });

  it('leaves a copy said to be meant, and code that was there before', () => {
    const old = pieces('src/a.ts', helper('cropBox'));
    const meant = pieces('src/b.ts', `// duplicate-ok: the PDF reader's own, which must not change with the canvas one${helper('clipRect')}`);
    expect(problems([old, meant], new Map([['src/b.ts', all(9)]]))).toEqual([]);
    const before = pieces('src/b.ts', helper('clipRect'));
    expect(problems([old, before], new Map())).toEqual([]);
  });

  it('finds a new word list that repeats most of one already there', () => {
    const old = pieces('src/a.ts', "export const REF = ['References', 'Bibliography', 'Literature Cited', 'Notes and References', 'Works Cited'];");
    const copy = pieces('src/b.ts', "const HEADS = ['References', 'Bibliography', 'Works Cited', 'Literature Cited', 'Sources'];");
    expect(problems([old, copy], new Map([['src/b.ts', all(1)]]))).toEqual([expect.stringContaining('src/b.ts:1: a list of 5 words, 4 of them already in the list at src/a.ts:1')]);
  });

  it('takes a piece as new when most of its lines were added', () => {
    expect(isNew({ line: 1, end: 4 }, new Set([1, 2, 3]))).toBe(true);
    expect(isNew({ line: 1, end: 4 }, new Set([1, 2]))).toBe(false);
    expect(isNew({ line: 1, end: 4 }, undefined)).toBe(false);
  });
});
