// @vitest-environment jsdom
//
// A ChemDraw file may give any bond length above zero (CDXML BondLength): one tiny next to the
// drawing once made a curved arrow to the gap between two labelled atoms step along the gap an
// endless number of times. Kept apart from the other tests of #1163's follow-up because, before the
// fix, this never finishes rather than fails.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow } from '../src/chem/mechanism';

describe('a curved arrow to a gap between labels in a drawing of a tiny bond length (#1163 outside review)', () => {
  it('finishes', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let a1 = 0, a2 = 0, b = 0;
    doc.bulk(() => {
      // two labelled atoms close together, their labels over the gap's middle
      a1 = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      a2 = doc.addAtom(8, 0, 6, { label: 'CO2Me' }).id;
      const c = doc.addAtom(0, 40, 6).id, d = doc.addAtom(20, 40, 6).id;
      b = doc.addBond(c, d, 2).id;
    });
    doc.style = { ...doc.style, bondLength: 1e-12 };
    const t = Date.now();
    pushArrow(doc, m, { kind: 'bond', id: b }, { kind: 'gap', a1, a2 });
    expect(Date.now() - t).toBeLessThan(5000);
  });
});
