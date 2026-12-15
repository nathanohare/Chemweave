// @vitest-environment jsdom
//
// Batch 49 (coordinators #1227): SI Project low-severity fixes. Each test fails on the code before
// the fix. The ratios, names and words are made up; what is checked is how the program reads them.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { sameDr } from '../src/si/ms-check';
import { parseHrms } from '../src/si/si-import';
import { JournalFolder } from '../src/si/journal';
import { MemoryFolder } from '../src/si/folder';
import { checkSpelling, setSiDictionary } from '../src/ui/si-spell';

const given = vi.hoisted(() => ({ personal: [] as string[][] }));
vi.mock('../src/text/spelling', async (orig) => {
  const actual = await orig<typeof import('../src/text/spelling')>();
  const speller = { setPersonal: (w: Iterable<string>) => { given.personal.push([...w]); }, ignore: () => {}, misspelled: () => [] };
  return { ...actual, loadSpeller: vi.fn(async () => speller) };
});
beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.CSS = { highlights: new Map() };
  g.Highlight = class { constructor(..._r: Range[]) {} };
});
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Manuscript Check: two dr values written as the same ratio in different numbers', () => {
  it('agree (90:10 is 18:2), while different ratios still differ', () => {
    expect(sameDr('90:10', '18:2')).toBe(true);
    expect(sameDr('80:20', '4:1')).toBe(true);
    expect(sameDr('90:10', '91:9')).toBe(false);
    expect(sameDr('10:1', '20:1')).toBe(false);
  });
});

describe('Import SI: a dash after an adduct', () => {
  it('is not read as part of the charge', () => {
    const [v] = parseHrms('HRMS (ESI) m/z: [M+H]+ − found 245.1172');
    expect(v.adduct).toBe('[M+H]+');
    const [w] = parseHrms('HRMS (ESI) m/z: [M+2H]2+ found 123.0623');
    expect(w.adduct).toBe('[M+2H]2+');
    // (a radical cation's dot after a space is still its own)
    for (const [a, want] of [['[M]+ •', '[M]+•'], ['[M]• +', '[M]•+'], ['[M]+•', '[M]+•']]) expect(parseHrms(`HRMS (EI) m/z: ${a} found 285.1234`)[0].adduct, a).toBe(want);
  });
});

describe('SI Project Undo: a change taken back after it failed part way', () => {
  it('gives back what was waiting to be redone before it', async () => {
    const j = new JournalFolder(new MemoryFolder('Example'));
    await j.step('Edit Name', async () => { await j.writeText('a.txt', 'one'); });
    await j.undo();
    expect(j.history(true)).toBe('Edit Name');
    j.begin('Assistant Change');
    const mine = j.openStep!;
    (j as unknown as { mayTakeBack?: (s: unknown) => void }).mayTakeBack?.(mine);
    await j.writeText('b.txt', 'two');
    j.end();
    expect(j.history(true)).toBeNull();
    expect(await j.takeBack(mine)).toBe(true);
    expect(j.history(true)).toBe('Edit Name');
    expect(await j.redo()).toBe('Edit Name');
    expect(await j.readText('a.txt')).toBe('one');
  });
});


describe('SI spelling: the project dictionary emptied', () => {
  it('stops spelling its old words right', async () => {
    const dict = (words: string[]) => ({ words, readOnly: false, add: async () => true });
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.textContent = 'zorbix';
    document.body.append(box);
    setSiDictionary(dict(['zorbix']));
    checkSpelling(box);
    await tick(10);
    expect(given.personal.at(-1)).toEqual(['zorbix']);
    setSiDictionary(dict([]));
    checkSpelling(box);
    expect(given.personal.at(-1)).toEqual([]);
    box.remove();
  });
});
