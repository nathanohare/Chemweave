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

  it('reads on after a template string with a value in it, and after a regular expression with a quote or bracket in it', () => {
    const kinds = (code: string) => tokens(code).join(' ');
    // (a template's pieces are strings, and what follows it is read as code)
    expect(kinds('`a ${x} b ${`${y}`} c`; f(1)')).toBe(['S', 'I', 'S', 'S', 'I', 'S', 'S', kinds(';'), kinds('f(1)')].join(' '));
    expect(kinds('`${{ a: 1 }.a}`; f(1)')).toBe(['S', kinds('({ a: 1 }.a)').split(' ').slice(1, -1).join(' '), 'S', kinds(';'), kinds('f(1)')].join(' '));
    expect(kinds('/["\'`/]+/g.test(s); f(1)')).toBe(['R', kinds('(0).test(s)').split(' ').slice(3).join(' '), kinds(';'), kinds('f(1)')].join(' '));
    expect(tokens('a / b / c').filter((t) => t === 'R')).toEqual([]);
  });

  it.each([
    ['a template string', 'const label = `${img.w} x ${img.h}`;'],
    ['a regular expression with a quote in it', 'const quoted = /^["\'`]/.test(String(img.w));'],
    // (this one alone ran on to the end of the function when read as the start of a template string)
    ['a regular expression with only a backquote in it', 'const quoted = /^[`]/.test(String(img.w));'],
  ])('finds a copy of a function that starts with %s', (_, first) => {
    const code = (name: string) => helper(name).replace('  const w = img.w', `  ${first}\n  const w = img.w`);
    const out = problems([pieces('src/a.ts', code('cropBox')), pieces('src/b.ts', code('clipRect'))], new Map([['src/b.ts', all(10)]]));
    expect(out).toEqual([expect.stringMatching(/^src\/b\.ts:2: clipRect is 100% the same as cropBox/)]);
    // (and the rest of the function is read: one that goes on differently is no copy)
    const other = `function plain(img: { w: number; h: number }) { ${first} ${Array.from({ length: 12 }, (_x, i) => `if (img.w > ${i}) { log(img.h, ${i}); }`).join(' ')} return label; }`;
    expect(problems([pieces('src/a.ts', code('cropBox')), pieces('src/b.ts', other)], new Map([['src/b.ts', all(10)]]))).toEqual([]);
  });

  it('finds a new function that copies one already there, under another name', () => {
    const old = pieces('src/a.ts', helper('cropBox'));
    const copy = pieces('src/b.ts', helper('clipRect'));
    const out = problems([old, copy], new Map([['src/b.ts', all(9)]]));
    expect(out).toEqual([expect.stringMatching(/^src\/b\.ts:2: clipRect is \d+% the same as cropBox at src\/a\.ts:2/)]);
  });

  it('finds a copy with a guard left out, and two new copies of each other (naming the later)', () => {
    const old = pieces('src/a.ts', helper('cropBox'));
    const unguarded = pieces('src/b.ts', helper('clipRect', 'true'));
    expect(problems([old, unguarded], new Map([['src/b.ts', all(9)]]))).toEqual([expect.stringMatching(/^src\/b\.ts:2: clipRect is \d+% the same as cropBox/)]);
    const both = problems([pieces('src/a.ts', helper('cropBox')), pieces('src/b.ts', helper('clipRect'))], new Map([['src/a.ts', all(9)], ['src/b.ts', all(9)]]));
    expect(both).toEqual([expect.stringMatching(/^src\/b\.ts:2: clipRect is \d+% the same as cropBox at src\/a\.ts:2/)]);
  });

  it('leaves a copy said to be meant, and code that was there before', () => {
    const old = pieces('src/a.ts', helper('cropBox'));
    const meant = pieces('src/b.ts', `// duplicate-ok: the PDF reader's own, which must not change with the canvas one${helper('clipRect')}`);
    expect(problems([old, meant], new Map([['src/b.ts', all(9)]]))).toEqual([]);
    const before = pieces('src/b.ts', helper('clipRect'));
    expect(problems([old, before], new Map())).toEqual([]);
  });

  it('finds a new word list that repeats most of one already there', () => {
    const old = pieces('src/a.ts', "export const REF = ['References', 'Bibliography', 'Literature Cited', 'Notes and References', 'Works Cited', 'Notes', 'Sources', 'Citations', 'Endnotes', 'Footnotes'];");
    const copy = pieces('src/b.ts', "const HEADS = ['References', 'Bibliography', 'Works Cited', 'Literature Cited', 'Sources', 'Notes', 'Citations', 'Endnotes', 'Further Reading'];");
    expect(problems([old, copy], new Map([['src/b.ts', all(1)]]))).toEqual([expect.stringContaining('src/b.ts:1: a list of 9 words, 8 of them already in the list at src/a.ts:1')]);
    // (a short list of common words, such as sides or element symbols, is not a copy)
    const sides = pieces('src/c.ts', "const S = ['top', 'bottom', 'left', 'right', 'between'];");
    const sides2 = pieces('src/d.ts', "const T = ['top', 'bottom', 'left', 'right', 'center'];");
    expect(problems([sides, sides2], new Map([['src/d.ts', all(1)]]))).toEqual([]);
  });

  it('takes a piece as new when most of its lines were added', () => {
    expect(isNew({ line: 1, end: 4 }, new Set([1, 2, 3]))).toBe(true);
    expect(isNew({ line: 1, end: 4 }, new Set([1, 2]))).toBe(false);
    expect(isNew({ line: 1, end: 4 }, undefined)).toBe(false);
  });
});
