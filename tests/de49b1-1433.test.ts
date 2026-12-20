// @vitest-environment jsdom
//
// Chairs that show their configuration by their shape alone (no depths, as another program's file
// gives them) are given wedges in a CDXML or CDX file for other programs and read back plain
// (the maintainer's choice). A structure with several chairs linked in a chain, a sugar chain
// drawn as chairs, read one of its chairs as its mirror image depending on which atom the reading started
// from: the chair further along was read where the first chair's redrawing had turned it, and a
// chair turned on the page can read as its mirror image. So the file's wedges didn't match the
// reader's own reading and stayed drawn on reopening.
//
// The drawing: three β-D-glucopyranose ⁴C₁ chairs (the app's template) joined β-(1→4) through
// the anomeric oxygen, as in cellotriose (cellobiose is β-D-Glcp-(1→4)-D-Glcp: IUPAC-IUBMB,
// Nomenclature of Carbohydrates, 1996, oligosaccharides), with a 2-propyl group on the last
// anomeric oxygen, one of its bonds drawn as a plain hashed bond.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { cdxmlDrawing } from '../src/io/clipboard';
import { drawnDepthWedges } from '../src/chem/ring-views';
import { toMolfile } from '../src/chem/molfile';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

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

  it('opens again from CDXML with its bonds plain, as drawn, and saves the same again', () => {
    const doc = sugarChain(TURNS);
    expect(stereoBonds(doc)).toBe(0);
    const xml = writeCdxml(doc);
    expect(xml).toMatch(/Display="Wedge/);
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
