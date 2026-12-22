// The checks of a compound read each NMR report's text once in a pass, whatever number of checks
// use what is in it (they had each read it again, and Check Every Compound slowed down with every
// check added).
import { beforeEach, expect, it, vi } from 'vitest';

const runs = { peaks: [] as string[], solvent: [] as string[], frequency: [] as string[] };
vi.mock('../src/chem/nmr/frequency', async (orig) => {
  const actual = await orig<typeof import('../src/chem/nmr/frequency')>();
  return {
    ...actual,
    // (read once for each peak list, src/si/nmr.ts dataPart)
    withoutHeadingNote: (t: string) => { runs.peaks.push(t); return actual.withoutHeadingNote(t); },
    reportFrequency: (t: string) => { runs.frequency.push(t); return actual.reportFrequency(t); },
  };
});
vi.mock('../src/chem/nmr/known-peaks', async (orig) => {
  const actual = await orig<typeof import('../src/chem/nmr/known-peaks')>();
  return { ...actual, reportSolvent: (t: string) => { runs.solvent.push(t); return actual.reportSolvent(t); } };
});

import { SiProject } from '../src/si/project';
import { allWarnings } from '../src/si/checks';
import type { MolFacts } from '../src/si/chem';
import { exampleFolder } from './review-batch06-helpers';

beforeEach(() => { runs.peaks = []; runs.solvent = []; runs.frequency = []; });

it('reads each NMR report once for all the checks of a compound', async () => {
  const p = await SiProject.open(exampleFolder());
  const c = p.compounds.find((x) => Array.isArray((x.data.values as { nmr?: unknown[] })?.nmr))!;
  // (made-up reports, with ethyl acetate's shifts in CDCl3 rounded: only how often they are read is looked at)
  (c.data.values as { nmr: unknown[] }).nmr = [
    { id: 'h', nucleus: '1H', text: '¹H NMR (400 MHz, CDCl₃) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s, 3H), 1.26 (t, J = 7.1 Hz, 3H).' },
    { id: 'c', nucleus: '13C', text: '¹³C NMR (101 MHz, CDCl₃) δ 171.4, 60.5, 21.0, 14.2.' },
  ];
  const facts = { info: null, generic: [], pieces: [] } as unknown as MolFacts;
  const info = { smiles: 'CCOC(C)=O', formula: 'C4H8O2', counts: new Map(), mw: 88.1, charge: 0 }; // (no source needed: ethyl acetate, placed so the counts are checked)
  const list = allWarnings(p, c, p.idReport(), { ...facts, info, hTotal: 9, hExch: 0, uniqueCarbons: 3 } as unknown as MolFacts);
  // (the checks that use what was read ran: the counts differ from the made-up structure's)
  expect(list.map((x) => x.check)).toEqual(expect.arrayContaining(['h1', 'c13']));
  expect(runs.peaks).toHaveLength(2);
  expect(runs.solvent).toHaveLength(2);
  expect(runs.frequency).toHaveLength(2);
});
