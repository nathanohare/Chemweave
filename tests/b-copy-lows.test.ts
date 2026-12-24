// @vitest-environment jsdom
// Lows left by the reviews of the branches for polymers and scaled bonds (coordination issues 2281 and 2294).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { structureMolfile } from '../src/sheet/structure-doc';
import { dimerUnit } from '../src/text/charge-digits';
import { ownStereoLabel, stereoSize } from '../src/chem/stereo';

describe('a bond scaled on its own, in a file whose line width has more than two decimals', () => {
  it('keeps its scale and its label however often the file is saved', () => {
    const made = new Doc();
    made.edit('Draw', () => {
      const at = [[0, 0], [10, 6], [20, 0], [30, 6]].map(([x, y]) => made.addAtom(100 + x, 100 + y).id);
      made.addBond(at[0], at[1], 1); made.addBond(at[2], at[3], 1);
      const b = made.addBond(at[1], at[2], 2)!;
      made.updateBond(b.id, { s: 0.5, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: stereoSize(made.style.labelSize) * 0.5, auto: true } });
    });
    let text = writeCdxml(made).replace(/(<CDXML[^>]*?\sLineWidth=")[^"]*"/, '$10.4567"').replace(/(<b [^>]*?LineWidth=")[^"]*"/, '$10.22835"');
    const scaled = () => { const doc = readCdxml(text).doc, b = [...doc.bonds.values()].find((x) => x.order === 2)!; return { doc, b }; };
    for (let k = 0; k < 6; k++) {
      const { doc, b } = scaled();
      expect(b.s).toBeCloseTo(0.5, 3);
      // (edited and saved again)
      doc.edit('Move', () => { doc.updateBond(b.id, { color: k % 2 ? '#ff0000' : '#0000ff' }); });
      text = writeCdxml(doc);
    }
    const { doc, b } = scaled();
    expect([Math.abs(b.s! - 0.5) < 0.0005, !!ownStereoLabel(b, doc.style.labelSize)]).toEqual([true, true]);
  });
});

it('a polymer with a label that can’t be read is refused for its label', () => {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
    for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
    doc.updateAtom(at[0], { label: 'Zzz' });
  });
  expect(structureMolfile(doc.contents(), doc.style, { molecule: true })).toMatchObject({ molblock: null, unknown: true, problem: 'Can\'t read the label Zzz' });
});

it('a complex with two halides and two acetates is a dianion, and one with acetates alone half of a dimer', () => {
  // (Pd(II), two chlorides and two acetates: four charges on a 2+ metal; dirhodium tetraacetate, [Rh(OAc)2]2.
  // no source needed: counted from the oxidation states)
  expect(['[PdCl2(OAc)2]', '[Rh(OAc)2]', '[Rh(cod)Cl]', '[TiCl2(OEt)2]'].map(dimerUnit)).toEqual([false, true, true, true]);
});
