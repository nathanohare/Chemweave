// @vitest-environment jsdom
// Lows left by the reviews of the branches for polymers and scaled bonds (coordination issues 2281 and 2294).

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { bracketsAround } from '../src/objects';
import { structureMolfile } from '../src/sheet/structure-doc';
import { dimerUnit } from '../src/text/charge-digits';
import { ownStereoLabel, stereoSize } from '../src/chem/stereo';

describe('a bond scaled on its own, in a file whose line width has more than two decimals', () => {
  it('keeps them in a CDX file too, and a bond with only a bold width of its own gets no scale', () => {
    for (const s of [0.375, 0.5, 0.75, 1.5, 2]) {
      const doc = new Doc();
      doc.style = { ...doc.style, lineWidth: 0.4567 };
      doc.edit('Draw', () => {
        const at = [[0, 0], [10, 6], [20, 0], [30, 6]].map(([x, y]) => doc.addAtom(100 + x, 100 + y).id);
        doc.updateBond(doc.addBond(at[0], at[1], 1)!.id, { boldWidth: 3 }); doc.addBond(at[2], at[3], 1);
        doc.updateBond(doc.addBond(at[1], at[2], 2)!.id, { s, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: stereoSize(doc.style.labelSize) * s, auto: true } });
      });
      const once = readCdxml(writeCdxml(doc).replace(/(<CDXML[^>]*?\sLineWidth=")[^"]*"/, '$10.4567"').replace(/(<b [^>]*?LineWidth=")(?!0\.46")[^"]*"/, `$1${(0.4567 * s).toFixed(6)}"`)).doc;
      once.edit('Move', () => { for (const a of once.atoms.values()) once.updateAtom(a.id, { x: a.x + 1 }); });
      const back = readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(once)))).doc, bonds = [...back.bonds.values()], b = bonds.find((x) => x.order === 2)!;
      expect([s, Math.abs(b.s! - s) < 0.001, !!ownStereoLabel(b, back.style.labelSize)]).toEqual([s, true, true]);
    }
    const bold = new Doc();
    bold.edit('Draw', () => { const a = bold.addAtom(0, 0).id, c = bold.addAtom(14, 0).id; bold.addBond(a, c, 1); });
    const doc = readCdxml(writeCdxml(bold).replace(/(<CDXML[^>]*?\sLineWidth=")[^"]*"/, '$10.4567"')).doc;
    doc.edit('Bold', () => { for (const b of doc.bonds.values()) doc.updateBond(b.id, { boldWidth: 3 }); });
    expect([...readCdxml(writeCdxml(doc)).doc.bonds.values()].map((b) => b.s ?? 1)).toEqual([1]);
  });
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
    const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
    doc.addShape(l); doc.addShape({ ...r, repeat: 'n' });
  });
  expect(structureMolfile(doc.contents(), doc.style, { molecule: true })).toMatchObject({ molblock: null, unknown: true, problem: 'Can\'t read the label Zzz' });
});

it('a complex with two halides and two acetates is a dianion, and one with acetates alone half of a dimer', () => {
  // (Pd(II), two chlorides and two acetates: four charges on a 2+ metal; dirhodium tetraacetate, [Rh(OAc)2]2.
  // no source needed: counted from the oxidation states)
  expect(['[PdCl2(OAc)2]', '[PdCl(OAc)3]', '[PdCl2(O2CMe)2]', '[PdCl2(OCOCH3)2]', '[PdCl2(O2CCF3)2]'].map(dimerUnit)).toEqual([false, false, false, false, false]);
  expect(['[Rh(OAc)2]', '[Rh(cod)Cl]', '[TiCl2(OEt)2]', '[RuCl2(OAc)]'].map(dimerUnit)).toEqual([true, true, true, true]);
});
