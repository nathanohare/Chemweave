// Review fixes for batch 819 (B). Tests marked "(sibling)" fail on the code before batch 819; the
// others cover gaps in the batch's own fixes.
import { describe, expect, it } from 'vitest';
import type { NamerGraph } from '../src/chem/namer-graph';
import { nmrListHtml, nmrRows } from '../src/ui/nmr-panel';

describe('13C NMR of carbons labeled with a mass number other than 13', () => {
  // Natural carbon is about 1.1% 13C (IUPAC, Isotopic compositions of the elements 2013, Pure Appl.
  // Chem. 2016, 88, 293); a carbon labeled [14C] or [12C] is that nuclide alone at that place, with
  // no 13C to give a 13C signal. Its hydrogens still give a 1H signal.
  const hit = { value: 7, spread: 1, radius: 2, n: 5 };
  it('(sibling) the lookup gives a [14C] or [11C] carbon no 13C shift, and a [13C] one keeps it', async () => {
    const { ShiftTable } = await import('../src/chem/nmr/lookup');
    const fake = { predict: () => hit };
    const g = {
      atoms: [14, 11, 13, 0].map((iso) => ({ el: 'C', q: 0, arom: false, h: 3, iso })),
      bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 3, o: 1 }],
    };
    const out = ShiftTable.prototype.predictAll.call(fake as never, g);
    expect(out.map((s) => s.c13 !== null)).toEqual([false, false, true, true]);
    expect(out.every((s) => s.h1 !== null)).toBe(true);
  });

  // Ethane written [12C]H3–CH3: the two methyls are equivalent (the 12C label names carbon's most
  // abundant isotope), so they share a row, but only the natural carbon gives a 13C signal.
  const atom = (h: number, iso = 0) => ({ el: 'C', q: 0, iso, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 1 });
  const ethane: NamerGraph = { atoms: [atom(3, 12), atom(3)], bonds: [{ u: 0, v: 1, o: 1, ez: null, ring: false }] as never };
  const shifts = [
    { atom: 0, c13: null, h1: { ...hit, value: 0.86 }, hCount: 3 },
    { atom: 1, c13: { ...hit, value: 7.3 }, h1: { ...hit, value: 0.86 }, hCount: 3 },
  ];
  it('a [12C] grouped with an equivalent natural carbon is not counted or listed in the 13C line', () => {
    const rows = nmrRows(ethane, shifts);
    expect(rows).toHaveLength(1);
    expect(rows[0].c13?.value).toBe(7.3);
    expect(rows[0].hCount).toBe(6);
    const c = nmrListHtml(rows, '13C');
    expect(c).not.toContain('2C');
    expect(c).toMatch(/<td>2<\/td>/);
    expect(c).not.toMatch(/1, 2/);
    // (the 1H line still has both methyls' hydrogens)
    const h = nmrListHtml(rows, '1H');
    expect(h).toContain('6H');
    expect(h).toContain('1, 2');
  });
  it('the same with the [12C] written second', () => {
    const rev: NamerGraph = { ...ethane, atoms: [atom(3), atom(3, 12)] };
    const rows = nmrRows(rev, [{ ...shifts[1], atom: 0 }, { ...shifts[0], atom: 1 }]);
    expect(rows[0].c13?.value).toBe(7.3);
    expect(nmrListHtml(rows, '13C')).toMatch(/<td>1<\/td>/);
  });
});
