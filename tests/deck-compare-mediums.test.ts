// @vitest-environment jsdom
// Compare Presentations (Review > Compare for slides): what counts as a change on a slide, and what
// Accept brings in from the other version.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { slideDifferences, type SlideView } from '../src/deck/compare';

const view = (draw: (d: Doc) => void): SlideView => {
  const d = new Doc();
  d.edit('draw', () => draw(d));
  return { layout: 'blank', contents: d.contents(), notes: '' };
};

describe('structures: flat square-planar centres and charges on labels', () => {
  /**
   * PtCl2(NH3)2 drawn flat with plain bonds, its ligands round the platinum in this order (from
   * east, then south, west, north): cis-platin has the two chlorides next to each other, the
   * trans isomer opposite each other (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed.,
   * Pearson 2014, §9.3.2). `turn` turns the drawing by that many quarter turns; `flip` mirrors it.
   */
  const ptcl2 = (order: string[], turn = 0, flip = false) => view((d) => {
    const pt = d.addAtom(300, 300, 78);
    order.forEach((l, i) => {
      const t = ((i + turn) * Math.PI) / 2;
      const a = d.addAtom(300 + 30 * Math.cos(t) * (flip ? -1 : 1), 300 + 30 * Math.sin(t), l === 'Cl' ? 17 : 7, l === 'Cl' ? {} : { label: 'NH3' } as never);
      d.addBond(pt.id, a.id, 1);
    });
  });
  const cis = ['Cl', 'Cl', 'N', 'N'], trans = ['Cl', 'N', 'Cl', 'N'];

  it('cis- and trans-PtCl2(NH3)2 drawn flat are different structures', () => {
    expect(slideDifferences(ptcl2(cis), ptcl2(trans))).toContain('Structure changed');
  });

  it('the same square-planar complex turned or flipped over is not a change', () => {
    expect(slideDifferences(ptcl2(cis), ptcl2(cis, 1))).toEqual([]);
    expect(slideDifferences(ptcl2(cis), ptcl2(['N', 'Cl', 'Cl', 'N'], 0, true))).toEqual([]);
    expect(slideDifferences(ptcl2(trans), ptcl2(trans, 3, true))).toEqual([]);
  });

  it('a carbon drawn as a cross with plain bonds is no stereo: CCl2F2 drawn either way is the same', () => {
    // (dichlorodifluoromethane is tetrahedral, with no stereoisomers; Clayden, Greeves and Warren,
    // Organic Chemistry, 2nd ed., OUP 2012, ch. 14)
    const cfc = (order: number[]) => view((d) => {
      const c = d.addAtom(300, 300, 6);
      order.forEach((z, i) => d.addBond(c.id, d.addAtom(300 + 30 * Math.cos((i * Math.PI) / 2), 300 + 30 * Math.sin((i * Math.PI) / 2), z).id, 1));
    });
    expect(slideDifferences(cfc([17, 17, 9, 9]), cfc([17, 9, 17, 9]))).toEqual([]);
  });

  it('a charge on an atom with a label is a change (Fe and Fe2+, a CO2 label and its radical anion)', () => {
    const one = (label: string, charge: number) => view((d) => {
      const a = d.addAtom(300, 300, label === 'Fe' ? 26 : 6, { label } as never);
      d.updateAtom(a.id, { charge });
      const b = d.addAtom(330, 300, 6);
      d.addBond(a.id, b.id, 1);
    });
    expect(slideDifferences(one('Fe', 0), one('Fe', 2))).toContain('Structure changed');
    expect(slideDifferences(one('CO2', 0), one('CO2', -1))).toContain('Structure changed');
    expect(slideDifferences(one('Fe', 2), one('Fe', 2))).toEqual([]);
  });
});
