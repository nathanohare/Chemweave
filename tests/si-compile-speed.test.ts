// What was made faster in compiling an SI gives what it gave before: styles compared without
// copying them, a folder in memory listed with one look at each file, and deuterated solvents
// looked for only where a text has a "-d" or a "d6-".
import { describe, expect, it } from 'vitest';
import { cleanStyle, normalizeRuns, sameStyle, type RunStyle } from '../src/richtext';
import { MemoryFolder } from '../src/si/folder';
import { R, formatChemistry } from '../src/si/format';

describe('two styles are the same when they are the same once cleaned', () => {
  const some = [
    {}, { bold: true }, { bold: false }, { bold: undefined }, { bold: null }, { size: 0 }, { size: 12 }, { font: '' }, { font: 'Arial' },
    { symbolFont: false }, { symbolFont: 'Symbol' }, { symbolFont: undefined }, { bold: true, italic: false }, { sub: true, size: 12 },
  ] as unknown as RunStyle[];
  it('for every pair', () => {
    for (const a of some) for (const b of some) {
      const x = cleanStyle(a), y = cleanStyle(b), keys = [...new Set([...Object.keys(x), ...Object.keys(y)])] as (keyof RunStyle)[];
      expect(sameStyle(a, b), JSON.stringify([a, b])).toBe(keys.every((k) => x[k] === y[k]));
    }
  });
  it('and runs join by it', () => {
    expect(normalizeRuns([{ text: 'a', bold: false }, { text: 'b' }, { text: 'c', bold: true }])).toEqual([{ text: 'ab' }, { text: 'c', bold: true }]);
  });
});

describe('a folder in memory', () => {
  const folder = async (): Promise<MemoryFolder> => {
    const f = new MemoryFolder();
    for (const k of ['a/b/c.txt', 'a/z.txt', 'a/.hidden', 'a/.kept/x', 'ab/no.txt', 'top.txt', '.lock']) await f.writeText(k, 'x');
    return f;
  };
  const names = async (at: string, hidden = false): Promise<string[]> => (await (await folder()).entries(at, { hidden })).map((e) => (e.folder ? `${e.name}/` : e.name));
  it('lists files and folders one level down', async () => {
    expect(await names('a')).toEqual(['b/', 'z.txt']);
    expect(await names('')).toEqual(['a/', 'ab/', 'top.txt']);
    expect(await names('a/b/')).toEqual(['c.txt']);
    expect(await names('a/z.txt')).toEqual([]);
    expect(await names('nothing')).toEqual([]);
  });
  it('lists hidden ones when asked', async () => {
    expect(await names('a', true)).toEqual(['.hidden', '.kept/', 'b/', 'z.txt']);
  });
});

describe('deuterated solvents', () => {
  const subs = (t: string): string[] => formatChemistry([R(t)]).filter((r) => r.valign === 'sub').map((r) => r.text);
  it.each(['DMSO-d6', 'DMSO‐d6', 'DMSO‑d6', 'DMSO–d6', 'd6-DMSO', 'd6‐DMSO', 'd6‑DMSO', 'd6–DMSO'])('%s gets its d and subscript', (t) => {
    expect(subs(t)).toEqual(['6']);
    expect(formatChemistry([R(t)]).filter((r) => r.italic).map((r) => r.text)).toEqual(['d']);
  });
  it('a name without digits, one of two words, and one in a sentence', () => {
    const italic = (t: string): string[] => formatChemistry([R(t)]).filter((r) => r.italic).map((r) => r.text);
    expect(italic('chloroform-d')).toEqual(['d']);
    expect(italic('d4-acetic acid')).toEqual(['d']);
    expect(italic('taken up in acetone-d6 and left')).toEqual(['d']);
    expect(italic('a two-day run, then well-dried')).toEqual([]);
  });
});
