// Checking a project again (a label or a setting changed, a compound added) doesn't read an NMR report again whose text
// is the one read before: every compound of an SI project was read from scratch each time.
import { beforeEach, expect, it, vi } from 'vitest';

const runs = { peaks: [] as string[] };
vi.mock('../src/chem/nmr/frequency', async (orig) => {
  const actual = await orig<typeof import('../src/chem/nmr/frequency')>();
  // (read once for each peak list, src/si/nmr.ts dataPart)
  return { ...actual, withoutHeadingNote: (t: string) => { runs.peaks.push(t); return actual.withoutHeadingNote(t); } };
});

import { SiProject } from '../src/si/project';
import { KEPT_READINGS, allWarnings, keptReadings } from '../src/si/checks';
import type { MolFacts } from '../src/si/chem';
import { exampleFolder } from './review-batch06-helpers';

// (ethyl acetate, C4H8O2: 8 H and 4 kinds of carbon by its formula; the shifts, rounded, from Organometallics 2010, 29, 2176, CDCl3)
const facts = { info: { smiles: 'CCOC(C)=O', formula: 'C4H8O2', counts: new Map(), mw: 88.1, charge: 0 }, generic: [], pieces: [], hTotal: 8, hExch: 0, uniqueCarbons: 4 } as unknown as MolFacts;
const H = '1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s, 3H), 1.26 (t, J = 7.1 Hz, 3H).';
const C = '13C NMR (101 MHz, CDCl3) δ 171.4, 60.5, 21.0, 14.2.';

async function compound(): Promise<{ check: (h: string, c?: string, nucleus?: string) => string[] }> {
  const p = await SiProject.open(exampleFolder());
  const c = p.compounds.find((x) => Array.isArray((x.data.values as { nmr?: unknown[] })?.nmr))!;
  return {
    check: (h, carbon = C, nucleus = '1H') => {
      (c.data.values as { nmr: unknown[] }).nmr = [{ id: 'h', nucleus, text: h }, { id: 'c', nucleus: '13C', text: carbon }];
      return allWarnings(p, c, p.idReport(), facts).filter((x) => x.field === 'nmr').map((x) => `${x.key} ${x.fingerprint} ${x.message}`);
    },
  };
}

beforeEach(() => { runs.peaks = []; });

it('reads a report again only when its text or its nucleus changed, and says the same each time', async () => {
  const { check } = await compound();
  const first = check(H);
  expect(runs.peaks).toHaveLength(2);
  expect(check(H)).toEqual(first);
  expect(runs.peaks, 'nothing changed').toHaveLength(2);
  const less = check(H.replace('3H).', '2H).'));
  expect(runs.peaks, 'the ¹H text changed').toHaveLength(3);
  expect(less.some((x) => x.includes('add up to 7 H; the structure has 8 H'))).toBe(true);
  expect(check(H), 'typed back').toEqual(first);
  expect(runs.peaks).toHaveLength(3);
  expect(check(H, C, '19F').some((x) => x.includes('add up to')), 'the same text as another nucleus').toBe(false);
  expect(check(H)).toEqual(first);
});

it('never takes one report for another whose nucleus has a line break in it', async () => {
  const { check } = await compound();
  // (as in a project file changed by hand: the nucleus holds the first report's text up to its line break)
  const own = check('none', C, `1H\n${H}`);
  check(`${H}\nnone`);
  expect(check('none', C, `1H\n${H}`)).toEqual(own);
  // (never "add up to": that text lists no peaks)
  expect(own.some((x) => x.startsWith('h1:'))).toBe(false);
});

it('reads the same text again for another nucleus', async () => {
  const { check } = await compound();
  const text = H.replace('4.12', '4.13');
  check(text);
  const before = runs.peaks.length;
  check(text, C, '13C');
  expect(runs.peaks).toHaveLength(before + 1);
});

it('keeps no more than its limit of reports and characters, and no very long text', async () => {
  const { check } = await compound();
  check(H);
  const had = keptReadings();
  check(H, `${C} ${'x '.repeat(KEPT_READINGS.one / 2)}`);
  expect(keptReadings()).toEqual(had);
  const was = { ...KEPT_READINGS };
  try {
    KEPT_READINGS.reports = 5;
    for (let i = 0; i < 12; i++) check(H.replace('4.12', `4.${10 + i}`));
    expect(keptReadings().reports).toBe(5);
    KEPT_READINGS.reports = was.reports;
    KEPT_READINGS.characters = 600;
    for (let i = 0; i < 12; i++) check(H.replace('4.12', `4.${30 + i}`));
    expect(keptReadings().characters).toBeLessThanOrEqual(600);
    expect(keptReadings().reports).toBeGreaterThan(1);
    // (the ¹³C text, used in every check, is still kept: the one unused for longest goes first)
    runs.peaks = [];
    check(H.replace('4.12', '4.41'));
    expect(runs.peaks).toHaveLength(0);
  } finally { Object.assign(KEPT_READINGS, was); }
});
