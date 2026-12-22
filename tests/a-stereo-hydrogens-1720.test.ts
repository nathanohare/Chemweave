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
const smiles = (doc: Doc, withH = false): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock), bare = RDKit.get_mol(withH ? m.get_molblock() : m.remove_hs()), out = bare.get_smiles();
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

  // (the same drawing with the plain bond made a wedge from the stereocentre, which says it with no rule about ends)
  const asWedge = (doc: Doc, bond: number, at: number): string => {
    const copy = readCdxml(writeCdxml(doc)).doc, was = doc.bonds.get(bond)!, far = was.a1 === at ? was.a2 : was.a1;
    const find = (id: number) => { const p = doc.atoms.get(id)!; return [...copy.atoms.values()].reduce((m, x) => (Math.hypot(x.x - p.x - shift.x, x.y - p.y - shift.y) < Math.hypot(m.x - p.x - shift.x, m.y - p.y - shift.y) ? x : m)); };
    const mid = (d: Doc) => { const l = [...d.atoms.values()]; return { x: l.reduce((t, a) => t + a.x, 0) / l.length, y: l.reduce((t, a) => t + a.y, 0) / l.length }; };
    const m0 = mid(doc), m1 = mid(copy), shift = { x: m1.x - m0.x, y: m1.y - m0.y };
    const b = copy.bondBetween(find(at).id, find(far).id)!;
    copy.edit('Wedge', () => copy.updateBond(b.id, { a1: find(at).id, a2: find(far).id, display: was.display === 'bold' ? 'wedge' : 'hashWedge' }));
    return smiles(copy, true);
  };

  it('stays a P–H phosphorus\'s, from either end, and beside a tert-butyl', () => {
    // no source needed: a phosphine P(H)(R)R' holds its shape, so it is a stereocentre (IUPAC 2013 recommendations, P-91.2.1)
    for (const display of ['bold', 'hash'] as const) for (const start of ['P', 'C'] as const) for (const bulky of [false, true]) {
      if (start === 'C' && bulky) continue; // (a bond that starts at a carbon with three others is that carbon's, as before)
      const doc = new Doc();
      const { p, b } = doc.edit('d', () => {
        const p = doc.addAtom(0, 0, 15), h = doc.addAtom(0, 18, 1), m = doc.addAtom(-17, -10), c = doc.addAtom(17, -10);
        doc.addBond(p.id, h.id, 1); doc.addBond(p.id, m.id, 1);
        const b = start === 'P' ? doc.addBond(p.id, c.id, 1, display) : doc.addBond(c.id, p.id, 1, display);
        for (const [x, y] of bulky ? [[34, 0], [17, -28], [34, -20]] : [[34, 0]]) doc.addBond(c.id, doc.addAtom(x, y).id, 1);
        return { p: p.id, b: b.id };
      });
      expect([display, start, bulky, stereoAnchor(doc, doc.bonds.get(b)!)]).toEqual([display, start, bulky, p]);
      // (with its hydrogen kept: the engine gives a P–H no configuration without it)
      expect(smiles(doc, true)).toContain('@');
      expect(smiles(doc, true)).toBe(asWedge(doc, b, p));
    }
  });

  it('stays an allene\'s whose hydrogen is drawn', () => {
    for (const bulky of [false, true]) for (const fromEnd of bulky ? [true] : [true, false]) {
      const doc = new Doc();
      const { end, b } = doc.edit('d', () => {
        const c1 = doc.addAtom(0, 0), c2 = doc.addAtom(20, 0), c3 = doc.addAtom(40, 0), h = doc.addAtom(-10, 17, 1), m = doc.addAtom(-10, -17);
        doc.addBond(c1.id, c2.id, 2); doc.addBond(c2.id, c3.id, 2); doc.addBond(c1.id, h.id, 1);
        const b = fromEnd ? doc.addBond(c1.id, m.id, 1, 'bold') : doc.addBond(m.id, c1.id, 1, 'bold');
        if (bulky) for (const [x, y] of [[-28, -17], [-10, -35], [5, -30]]) doc.addBond(m.id, doc.addAtom(x, y).id, 1);
        doc.addBond(c3.id, doc.addAtom(50, 17, 1).id, 1); doc.addBond(c3.id, doc.addAtom(50, -17).id, 1);
        return { end: c1.id, b: b.id };
      });
      expect([bulky, fromEnd, stereoAnchor(doc, doc.bonds.get(b)!)]).toEqual([bulky, fromEnd, end]);
    }
  });

  it('leaves an H-Dot to say its own carbon\'s configuration', () => {
    const { doc, end, c2, bond } = butanol('bold', 'CH2');
    doc.edit('Show', () => addExplicitHydrogens(doc, [end]));
    doc.edit('Dot', () => doc.updateAtom(c2, { hDot: 'dash' }));
    expect(stereoAnchor(doc, doc.bonds.get(bond)!)).toBe(end);
    // an edit beside it (the methyl made an ethyl) leaves the dot
    const methyl = doc.neighbors(c2).find((n) => n.z === 6 && n.id !== end)!;
    doc.edit('Grow', () => doc.addBond(methyl.id, doc.addAtom(34, 0).id, 1));
    expect(doc.atoms.get(c2)!.hDot).toBe('dash');
  });

  it('leaves an H-Dot its carbon when a methyl beside it is made a hydrogen, whichever end the bond starts at', () => {
    // 1-chloro-1-fluoro-2-methylpropane, the bold bond from its CH, an H-Dot on the CHClF
    const doc = new Doc();
    const { c, m, b } = doc.edit('d', () => {
      const m = doc.addAtom(-35, 0), n = doc.addAtom(-17, -30), i = doc.addAtom(-17, -10), c = doc.addAtom(0, 0, 6, { hDot: 'dot' }), f = doc.addAtom(17, -10, 9), cl = doc.addAtom(0, 20, 17);
      doc.addBond(m.id, i.id, 1); doc.addBond(n.id, i.id, 1); doc.addBond(c.id, f.id, 1); doc.addBond(c.id, cl.id, 1);
      return { c: c.id, m: m.id, b: doc.addBond(i.id, c.id, 1, 'bold').id };
    });
    const was = smiles(doc);
    expect(was).toContain('@');
    doc.edit('H', () => doc.updateAtom(m, { z: 1 }));
    expect([doc.atoms.get(c)!.hDot, stereoAnchor(doc, doc.bonds.get(b)!) === c]).toEqual(['dot', false]);
    const hand = (s: string) => (s.match(/@+/) ?? [''])[0];
    // no source needed: the same drawing with the bold bond made plain, where only the dot says anything
    const plain = readCdxml(writeCdxml(doc)).doc;
    plain.edit('Plain', () => { for (const x of plain.bonds.values()) if (x.display === 'bold') plain.updateBond(x.id, { display: 'solid' }); });
    expect(hand(smiles(doc))).not.toBe('');
    expect(smiles(doc)).toBe(smiles(plain));
  });

  it('stays an aziridine N–H\'s and a sulfoxide S–H\'s', () => {
    for (const z of [7, 16]) {
      const doc = new Doc();
      const { x, b } = doc.edit('d', () => {
        const x = doc.addAtom(0, 0, z), c1 = doc.addAtom(-10, 17), h = doc.addAtom(-10, -17, 1), c2 = z === 7 ? doc.addAtom(10, 17) : doc.addAtom(20, 0, 8);
        const b = doc.addBond(c1.id, x.id, 1, 'bold');
        doc.addBond(x.id, h.id, 1); doc.addBond(x.id, c2.id, z === 7 ? 1 : 2);
        if (z === 7) { doc.addBond(c1.id, c2.id, 1); doc.addBond(c2.id, doc.addAtom(28, 17).id, 1); }
        return { x: x.id, b: b.id };
      });
      expect([z, stereoAnchor(doc, doc.bonds.get(b)!)]).toEqual([z, x]);
    }
  });

  it('stays it beside a CD3 or CT3 typed with D and T, two ¹H, and a hydrogen in a hydrogen bond', () => {
    for (const label of ['D', 'T', '1H', 'NH'] as const) {
      const { doc, end, c2, bond } = butanol('bold', label === 'NH' ? 'CH2' : 'CH3');
      doc.edit('Show', () => {
        if (label === 'NH') {
          doc.updateAtom(end, { z: 7 });
          const h = doc.addAtom(-17, -28, 1), o = doc.addAtom(-17, -50, 8);
          doc.addBond(end, h.id, 1); doc.addBond(h.id, o.id, 1, 'hydrogen');
        } else for (const [x, y] of label === '1H' ? [[34, 0], [17, -30]] : [[34, 0], [17, -30], [34, -25]]) doc.addBond(end, doc.addAtom(x, y, 1, label === '1H' ? { isotope: 1 } : { label }).id, 1);
      });
      expect([label, stereoAnchor(doc, doc.bonds.get(bond)!)]).toEqual([label, c2]);
    }
  });

  it('is a CD\'s with its hydrogen drawn, as a D drawn on it would make it', () => {
    const { doc, end, bond } = butanol('bold', 'CH2');
    doc.edit('CD', () => { doc.updateAtom(end, { label: 'CD' }); doc.addBond(end, doc.addAtom(-17, -28, 1).id, 1); });
    expect(stereoAnchor(doc, doc.bonds.get(bond)!)).toBe(end);
  });
});
