// Chemistry mediums from the outside reviews of [B]'s staging PRs #1087 and #1088 (coordinators
// #1135, #1136; known issue 191): labels with absurd typed counts.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { possibleStereocentres } from '../src/chem/stereo';

describe('Labels with a typed count no atom holds', () => {
  it('a typed H count of 2³² does not stop the stereocenter check', () => {
    const doc = new Doc();
    const c = doc.edit('m', () => {
      const c = doc.addAtom(0, 0);
      for (const [k, label] of ['CH3', 'CH4294967296', 'OH'].entries()) doc.addBond(c.id, doc.addAtom(14 * Math.cos(k * 2), 14 * Math.sin(k * 2), 6, { label }).id, 1);
      return c.id;
    });
    expect(() => possibleStereocentres(doc, doc.atoms.keys())).not.toThrow();
    expect(possibleStereocentres(doc, [c]).size).toBeLessThanOrEqual(1);
  });

  it('a metal label with a ligand count of millions is not read for its ligands, at once', () => {
    const doc = new Doc();
    const pd = doc.edit('m', () => doc.addAtom(0, 0, 46, { label: 'PdCl1000000' }).id);
    const t0 = performance.now();
    const counts = countElectrons(doc, pd);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(counts.every((c) => c.ligands.every((g) => ((g as { count?: number }).count ?? 1) < 30))).toBe(true);
  });
});
