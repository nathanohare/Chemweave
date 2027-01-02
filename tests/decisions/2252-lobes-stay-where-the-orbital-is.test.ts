// Decision (Chemweave #2252, maintainer 2026-12-31): the lobes of a π molecular orbital are where the orbital
// is. A formal charge never moves them: it is written beside them. A new orbital has lobes of one size, from the edge
// of the labels, that show their coefficients by saturation, in full color at 0.74; sized by
// coefficient, those under the cutoff are left out and their coefficient is written, 2 pt smaller than an atom
// number, instead of a lobe too small to see.
import { describe, expect, it } from 'vitest';
import { PI_START, redrawPi, shows } from '../../src/chem/pi-orbitals';
import { coefSize } from '../../src/chem/pi-labels';
import { addPi, piParts, sixRing } from '../orbital-kit';

describe('decision: lobes stay where the orbital is (Chemweave #2252)', () => {
  it('a charge does not move a lobe', () => {
    const box = (charge: number) => { const { doc, atoms } = sixRing([{ z: 7, charge }, {}, {}, {}, {}, {}]); addPi(doc, atoms, { side: true, level: -1 }); return piParts(doc).filter((s) => s.pin!.ref[0] === atoms[0] && shows(s)).map((s) => Math.abs(s.y2 + s.y1) / 2 - doc.atoms.get(atoms[0])!.y); };
    // (NH⁺ and N have their letters in other places, so an uncharged atom of the same letters: the charge hidden)
    const { doc, atoms } = sixRing([{ z: 7, charge: 1 }, {}, {}, {}, {}, {}]);
    doc.edit('Hide', () => doc.updateAtom(atoms[0], { hideCharge: true }));
    addPi(doc, atoms, { side: true, level: -1 });
    const hidden = piParts(doc).filter((s) => s.pin!.ref[0] === atoms[0] && shows(s)).map((s) => Math.abs(s.y2 + s.y1) / 2 - doc.atoms.get(atoms[0])!.y);
    expect(box(1)).toEqual(hidden);
  });

  it('one size and a color gradient to start with, and small lobes left out for their coefficient', () => {
    expect(PI_START.equal).toBe(true);
    expect(PI_START.center).toBeUndefined();
    expect([PI_START.look, PI_START.tone]).toEqual(['colour', { at: 0.74, lowSaturation: 0, lowClear: 0.7, highSaturation: 1, highClear: 0 }]);
    expect(PI_START.cut).toBe(0.3);
    expect(coefSize(10)).toBe(5.5);
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { ...PI_START, size: 12, level: 1 });
    doc.edit('Size', () => redrawPi(doc, piParts(doc), { equal: undefined }));
    const without = atoms.filter((a) => !piParts(doc).some((s) => shows(s) && s.pin!.ref[0] === a)), written = piParts(doc).filter((s) => s.text).map((s) => s.pin!.ref[0]);
    expect(written.sort()).toEqual(without.sort());
  });
});
