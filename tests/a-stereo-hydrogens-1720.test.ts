// @vitest-environment jsdom
//
// A plain bold or hashed bond between a CH2 or CH3 and a stereocentre says the same with that carbon's
// hydrogens drawn as with them left out. The structure is butan-2-ol and its configuration is read by the
// chemistry engine (RDKit), the drawing with no hydrogens being the reference for the ones with them.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
import { stereoAnchor } from '../src/chem/stereo';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock), bare = RDKit.get_mol(m.remove_hs()), out = bare.get_smiles();
  m.delete(); bare.delete();
  return out;
};
/** Butan-2-ol, the bond from `from` (its CH2 or its C1 methyl) to the carbinol carbon drawn as `display`. */
function butanol(display: BondDisplay, from: 'CH2' | 'CH3') {
  const doc = new Doc();
  return doc.edit('Draw', () => {
    const c4 = doc.addAtom(-35, 0), c3 = doc.addAtom(-17, -10), c2 = doc.addAtom(0, 0), c1 = doc.addAtom(17, -10), o = doc.addAtom(0, 20, 8);
    doc.addBond(c4.id, c3.id, 1);
    doc.addBond(c3.id, c2.id, 1, from === 'CH2' ? display : 'solid');
    const b = from === 'CH3' ? doc.addBond(c1.id, c2.id, 1, display) : doc.addBond(c2.id, c1.id, 1);
    doc.addBond(c2.id, o.id, 1);
    return { doc, end: from === 'CH2' ? c3.id : c1.id, c2: c2.id, bond: from === 'CH2' ? doc.bondBetween(c3.id, c2.id)!.id : b.id };
  });
}

describe('a plain bold or hashed bond from a carbon whose hydrogens are drawn', () => {
  it('stays the stereocentre\'s when they are shown, one or all, and after saving', () => {
    for (const from of ['CH2', 'CH3'] as const) for (const display of ['bold', 'hash', 'dash'] as const) {
      const { doc, end, c2, bond } = butanol(display, from), was = smiles(doc);
      expect(was, `${from} ${display}`).toContain('@');
      doc.edit('Show', () => addExplicitHydrogens(doc, [end]));
      expect([from, display, stereoAnchor(doc, doc.bonds.get(bond)!), smiles(doc)]).toEqual([from, display, c2, was]);
      expect(smiles(readCdxml(writeCdxml(doc)).doc)).toBe(was);
      // one of them hidden again, as an arrow to one hydrogen leaves it
      const h = doc.neighbors(end).find((n) => n.z === 1)!;
      doc.edit('Hide one', () => doc.removeAtom(h.id));
      expect(smiles(doc), `${from} ${display}, one hidden`).toBe(was);
    }
  });

  it('stays it beside an aldehyde, an amine, a vinyl group and a CD3 too', () => {
    // no source needed: 1-X-1-fluoro-1-chloromethanes, one stereocentre each, written by hand
    for (const [build, bare] of [
      [(doc: Doc, c: number) => { const o = doc.addAtom(-35, 0, 8); doc.addBond(c, o.id, 2); }, 'O=C[C@'],
      [(doc: Doc, c: number) => { doc.updateAtom(c, { z: 7 }); const m = doc.addAtom(-35, 0); doc.addBond(c, m.id, 1); }, 'CN[C@'],
      [(doc: Doc, c: number) => { const m = doc.addAtom(-35, 0); doc.addBond(c, m.id, 2); }, 'C=C[C@'],
      [(doc: Doc, c: number) => { for (const [x, y] of [[-35, 0], [-17, -30], [-30, -25]]) { const d = doc.addAtom(x, y, 1, { isotope: 2 }); doc.addBond(c, d.id, 1); } }, '[C@'],
    ] as const) {
      const doc = new Doc();
      const at = doc.edit('Draw', () => {
        const c = doc.addAtom(-17, -10), x = doc.addAtom(0, 0), f = doc.addAtom(17, -10, 9), cl = doc.addAtom(0, 20, 17);
        doc.addBond(c.id, x.id, 1, 'bold'); doc.addBond(x.id, f.id, 1); doc.addBond(x.id, cl.id, 1);
        build(doc, c.id);
        return c.id;
      });
      const was = smiles(doc);
      expect(was).toContain(bare);
      doc.edit('Show', () => addExplicitHydrogens(doc, [at]));
      expect(smiles(doc)).toBe(was);
    }
  });

  it('is still its own where that carbon can be a stereocentre: a deuterium beside its hydrogen', () => {
    const { doc, end, c2, bond } = butanol('bold', 'CH2');
    // no source needed: CHD has four different groups here
    doc.edit('D', () => { const d = doc.addAtom(-17, -30, 1, { isotope: 2 }); doc.addBond(end, d.id, 1); });
    expect(stereoAnchor(doc, doc.bonds.get(bond)!)).toBe(end);
    expect(c2).not.toBe(end);
  });
});
