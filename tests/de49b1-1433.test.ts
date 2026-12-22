// @vitest-environment jsdom
//
// Chairs that show their configuration by their shape alone (no depths, as another program's file
// gives them) were given wedges in a CDXML or CDX file for other programs by earlier versions, and
// such a file is read back plain (the maintainer's choice). A structure with several chairs linked in a chain, a sugar chain
// drawn as chairs, read one of its chairs as its mirror image depending on which atom the reading started
// from: the chair further along was read where the first chair's redrawing had turned it, and a
// chair turned on the page can read as its mirror image. So the file's wedges didn't match the
// reader's own reading and stayed drawn on reopening.
//
// The drawing: three β-D-glucopyranose ⁴C₁ chairs (the app's template) joined β-(1→4) through
// the anomeric oxygen, as in cellotriose (cellobiose is β-D-Glcp-(1→4)-D-Glcp: IUPAC-IUBMB,
// Nomenclature of Carbohydrates, 1996, oligosaccharides), with a 2-propyl group on the last
// anomeric oxygen, one of its bonds drawn as a plain hashed bond.
//
// The configuration it must read as: β-D-glucopyranose as PubChem lists it (CID 64689), each unit
// written here the same way round so that a unit's O1 or O4 can be given its neighbour in place of
// its H (OpenSMILES specification, 3.9: a centre's neighbours in the order written, so swapping the
// group written in one place keeps the centre's tag).
// The trans-decalin chain counts its stereocentres: five on the sugar, the two fusion carbons
// and the decalin carbon the sugar is bonded to.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { cdxmlDrawing } from '../src/io/clipboard';
import { drawnDepthWedges } from '../src/chem/ring-views';
import { toMolfile } from '../src/chem/molfile';
import { wedgedChairCdxml } from './chair-wedge-files';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';
// (the same, from O1 round the ring: O1, C1, O5, C5 (C6), C4 (O4), C3, C2)
const unit = (o1: string, o4: string, n: number) => `${o1}[C@@H]${n}O[C@H](CO)[C@@H](${o4})[C@H](O)[C@H]${n}O`;
// (the drawing's chain: 2-propyl on the last sugar's O1, each sugar's O4 the next one's O1)
const CHAIN = unit('CC(C)O', unit('O', unit('O', 'O', 3), 2), 1);

/** The template's atoms: 2–4, 6, 8, 10 the ring (C5, O5, C1, C2, C3, C4), 5 O1, 11 O4. */
function sugarChain(turns: number[]): Doc {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const t = templateById('b-glc-chair')!;
  doc.bulk(() => {
    // the 2-propyl group first, so a save reads the structure from the far end of the chain
    const ch = doc.addAtom(0, 0).id, m1 = doc.addAtom(0, 0).id, m2 = doc.addAtom(0, 0).id;
    doc.addBond(ch, m1, 1, 'solid');
    doc.addBond(ch, m2, 1, 'hash');
    let o1: number | null = null;
    turns.forEach((deg, k) => {
      const ids = placeTemplate(doc, t, freePlacement({ x: 5000 * (k + 1), y: 0 }, L, (deg * Math.PI) / 180));
      if (o1 !== null) {
        // (the next sugar's O4 laid on this one's O1, which becomes the glycosidic oxygen)
        const at = doc.atoms.get(o1)!, o4 = doc.atoms.get(ids[11])!;
        const dx = at.x - o4.x, dy = at.y - o4.y;
        for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + dx, y: a.y + dy }); }
        doc.removeAtom(ids[11]);
        doc.addBond(ids[10], o1, 1, 'solid');
      }
      o1 = ids[5];
    });
    const o = doc.atoms.get(o1!)!;
    doc.updateAtom(ch, { x: o.x + L, y: o.y });
    doc.updateAtom(m1, { x: o.x + 1.5 * L, y: o.y + 0.87 * L });
    doc.updateAtom(m2, { x: o.x + 1.5 * L, y: o.y - 0.87 * L });
    doc.addBond(ch, o1!, 1, 'solid');
    // (as another program's file gives it: the chairs' shape alone, no depths)
    for (const a of doc.atoms.values()) if (a.depth !== undefined) doc.updateAtom(a.id, { depth: undefined });
  });
  return doc;
}

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc, order: number[]): string => { const m = RDKit.get_mol(toMolfile(doc, order).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

const TURNS = [0, 90, 60];
const stereoBonds = (d: Doc) => [...d.bonds.values()].filter((b) => b.display === 'wedge' || b.display === 'hashWedge').length;
const looks = (d: Doc) => [...d.bonds.values()].map((b) => b.display).sort().join();
const sig = (m: Map<number, { display: string; a1: number }>) => [...m].map(([k, v]) => `${k}:${v.display}:${v.a1}`).sort().join(' ');

describe('a chain of sugars drawn as chairs', () => {
  it('reads the same configuration whichever atom the reading starts from', () => {
    const doc = sugarChain(TURNS);
    const got = new Set([...doc.atoms.keys()].map((id) => sig(drawnDepthWedges(doc, doc.fragmentOf(id)))));
    expect(got.size).toBe(1);
    // (and the chemistry engine is shown the same structure for the atoms taken in either order)
    const ids = [...doc.atoms.keys()];
    const forward = smilesOf(doc, ids);
    expect(forward).toContain('@');
    expect(smilesOf(doc, [...ids].reverse())).toBe(forward);
  });

  it('reads each chair as the β-D-glucose it is drawn as, β-(1→4) linked', () => {
    const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
    // (the unit as written here is PubChem's β-D-glucopyranose)
    expect(canon(unit('O', 'O', 1))).toBe(canon(BETA_GLUCOSE));
    for (const turns of [TURNS, [0, 0, 0], [0, -45, 30], [20, 60, -70]]) {
      const doc = sugarChain(turns);
      const ids = [...doc.atoms.keys()];
      expect(smilesOf(doc, ids), turns.join()).toBe(canon(CHAIN));
      expect(smilesOf(doc, [...ids].reverse()), turns.join()).toBe(canon(CHAIN));
    }
  });

  it('reads the same whatever order its rings were drawn in', () => {
    // (the same drawing, its atoms and bonds made again in another order, so its rings are come to
    // in another order)
    const doc = sugarChain(TURNS);
    const atoms = [...doc.atoms.values()];
    const order = atoms.map((_, k) => (k * 17) % atoms.length);
    expect(new Set(order).size).toBe(atoms.length);
    const other = new Doc();
    const id = new Map<number, number>();
    other.bulk(() => {
      for (const k of order) { const { id: was, ...a } = atoms[k]; id.set(was, other.addAtom(a.x, a.y, a.z, a).id); }
      for (const b of [...doc.bonds.values()].reverse()) other.addBond(id.get(b.a1)!, id.get(b.a2)!, b.order, b.display);
    });
    const smi = smilesOf(doc, [...doc.atoms.keys()]);
    expect(smilesOf(other, [...other.atoms.keys()])).toBe(smi);
    const back = readCdxml(writeCdxml(other)).doc;
    expect(stereoBonds(back)).toBe(0);
    expect(smilesOf(back, [...back.atoms.keys()])).toBe(smi);
  });

  it('a sugar drawn as a chair on a trans-decalin drawn as two chairs reads the same from every atom', () => {
    // (the decalin keeps its template's depths, as fused chairs are read by them; the sugar, shape
    // alone, bonded through its anomeric oxygen to a decalin carbon that isn't at the fusion)
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.bulk(() => {
      const dec = placeTemplate(doc, templateById('trans-decalin')!, freePlacement({ x: 0, y: 0 }, L, 0));
      const sug = placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 0, y: 0 }, L, 0));
      const at = (id: number) => doc.atoms.get(id)!;
      const c = dec.filter((id) => doc.degree(id) === 2).sort((p, q) => at(q).x - at(p).x)[0];
      const minX = Math.min(...sug.map((id) => at(id).x));
      const dx = at(c).x + L - minX, dy = at(c).y - at(sug[5]).y;
      for (const id of sug) doc.updateAtom(id, { x: at(id).x + dx, y: at(id).y + dy, depth: undefined });
      doc.addBond(c, sug[5], 1, 'solid');
    });
    const got = new Set([...doc.atoms.keys()].map((id) => sig(drawnDepthWedges(doc, doc.fragmentOf(id)))));
    expect(got.size).toBe(1);
    const ids = [...doc.atoms.keys()];
    const forward = smilesOf(doc, ids);
    expect(forward.match(/@+/g)!.length).toBe(8);
    expect(smilesOf(doc, [...ids].reverse())).toBe(forward);
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(stereoBonds(back)).toBe(0);
    expect(smilesOf(back, [...back.atoms.keys()])).toBe(forward);
  });

  it('opens again from CDXML with its bonds plain, as drawn, and saves the same again', () => {
    const doc = sugarChain(TURNS);
    expect(stereoBonds(doc)).toBe(0);
    const xml = writeCdxml(doc);
    expect(xml).not.toMatch(/Display="(Wedge|WedgedHash)/);
    const old = wedgedChairCdxml(doc);
    expect(old).toMatch(/Display="Wedge/);
    expect(stereoBonds(readCdxml(old).doc)).toBe(0);
    expect(looks(readCdxml(old).doc)).toBe(looks(doc));
    const back = readCdxml(xml).doc;
    expect(stereoBonds(back)).toBe(0);
    expect(looks(back)).toBe(looks(doc));
    expect(writeCdxml(back)).toBe(xml);
  });

  it('opens again from CDX with its bonds plain', () => {
    const doc = sugarChain(TURNS);
    const back = readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(doc)))).doc;
    expect(stereoBonds(back)).toBe(0);
    expect(looks(back)).toBe(looks(doc));
  });

  it('pastes from a copied CDXML with its bonds plain', () => {
    const doc = sugarChain(TURNS);
    const pasted = cdxmlDrawing(writeCdxml(doc));
    expect(stereoBonds(pasted)).toBe(0);
    expect(looks(pasted)).toBe(looks(doc));
  });
});
