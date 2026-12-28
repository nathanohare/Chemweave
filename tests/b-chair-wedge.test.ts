// @vitest-environment jsdom
//
// A wedge or hash drawn by hand on a chair, saved as CDXML and opened again: the structure must read
// as it did before it was saved, and a wedge that disagrees with the chair's shape is kept and said.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml, CHAIR_WEDGE_KEPT_NOTE, CHAIR_WEDGE_NOTE } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { shapedRingIn } from '../src/chem/ring-views';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';

function chair(id: string, depths: boolean): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength));
    if (!depths) for (const a of doc.atoms.values()) delete a.depth;
  });
  return doc;
}

/** The chair with each of its bonds at a ring atom of three bonds drawn as a wedge, then as a hash, one at a time. */
function* wedged(id: string, depths: boolean): Generator<{ doc: Doc; what: string }> {
  const count = chair(id, depths).bonds.size;
  for (let k = 0; k < count; k++) for (const display of ['wedge', 'hashWedge'] as const) {
    const doc = chair(id, depths), b = [...doc.bonds.values()][k];
    const at = [b.a1, b.a2].find((a) => doc.degree(a) >= 3);
    if (at === undefined) continue;
    doc.edit('Wedge', () => doc.updateBond(b.id, { display, a1: at, a2: b.a1 === at ? b.a2 : b.a1 }));
    yield { doc, what: `${id} ${display} on bond ${k}` };
  }
}

const looks = (d: Doc) => [...d.bonds.values()].map((b) => b.display).sort().join();
const throughCdx = (xml: string) => cdxToCdxml(cdxmlToCdx(xml));

describe('one wedge drawn by hand on a chair, saved and opened again', () => {
  it('keeps the configuration of a glucose chair with no depths', () => {
    let tried = 0;
    for (const { doc, what } of wedged('b-glc-chair', false)) {
      for (const xml of [writeCdxml(doc), throughCdx(writeCdxml(doc))]) {
        const back = readCdxml(xml).doc;
        expect(smilesOf(back), what).toBe(canonical(BETA_GLUCOSE));
        expect(looks(back), what).toBe(looks(doc));
        // (and after a second save)
        expect(smilesOf(readCdxml(writeCdxml(back)).doc), what).toBe(canonical(BETA_GLUCOSE));
      }
      tried++;
    }
    expect(tried).toBeGreaterThan(20);
  });

  it('is marked on a cage whatever order its bonds were drawn or changed in', () => {
    for (const id of ['bicyclo222', 'quinuclidine', 'dabco']) for (const turn of [0, 1, 2, 3, 4]) for (const { doc, what } of wedged(id, false)) {
      // (an edit that changes nothing puts each of these bonds after the others at its atoms)
      doc.edit('Same', () => { [...doc.bonds.values()].forEach((b, i) => { if ((i * 7 + turn * 3) % 5 < 2) doc.updateBond(b.id, { display: b.display }); }); });
      const xml = writeCdxml(doc), back = readCdxml(xml).doc;
      if (shapedRingIn(back, new Set(back.atoms.keys()))) expect(xml, `${what}, order ${turn}`).toContain('asDrawn');
      expect(looks(back), what).toBe(looks(doc));
    }
  });

  it('keeps a wedge that disagrees with the shape, with a note, for a chair with its depths and one without', () => {
    for (const depths of [true, false]) {
      let said = 0;
      for (const { doc, what } of wedged('trans-hydrindane', depths)) {
        const back = readCdxml(writeCdxml(doc));
        expect(smilesOf(back.doc), what).toBe(smilesOf(doc));
        expect(looks(back.doc), what).toBe(looks(doc));
        expect(back.stats.notes ?? []).not.toContain(CHAIR_WEDGE_NOTE);
        if ((back.stats.notes ?? []).includes(CHAIR_WEDGE_KEPT_NOTE)) said++;
      }
      // (some agree with the shape and some don't; fused rings with no depths have no shape to disagree with, which another note says)
      if (depths) expect(said).toBeGreaterThan(0); else expect(said).toBe(0);
      expect(said).toBeLessThan([...wedged('trans-hydrindane', depths)].length);
    }
  });

  it('keeps it in a drawing moved, saved and opened again, and beside another structure', () => {
    const [{ doc }] = [...wedged('b-glc-chair', false)].slice(1);
    doc.edit('Move', () => { for (const a of doc.atoms.values()) { a.x += 33.337; a.y -= 12.111; } });
    doc.edit('Add', () => { const p = doc.addAtom(400, 400), q = doc.addAtom(414, 408); doc.addBond(p.id, q.id, 1); });
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(smilesOf(back)).toBe(smilesOf(doc));
  });

  it('keeps it beside an ion that another program put first in the same fragment, whatever order it saves them in', () => {
    // (a sodium ion in the fragment of the ring, as a salt drawn elsewhere has it)
    const salt = writeCdxml(chair('b-glc-chair', false)).replace(/<n /, '<n id="9001" p="60 60" Element="11" Charge="1" NumHydrogens="0"/><n ');
    const was = smilesOf(readCdxml(salt).doc);
    expect(was).toContain('[Na+]');
    for (let k = 0; ; k++) {
      const { doc } = readCdxml(salt), b = [...doc.bonds.values()][k];
      if (!b) break;
      const at = [b.a1, b.a2].find((a) => doc.degree(a) >= 3);
      if (at === undefined) continue;
      doc.edit('Hash', () => doc.updateBond(b.id, { display: k % 2 ? 'wedge' : 'hashWedge', a1: at, a2: b.a1 === at ? b.a2 : b.a1 }));
      const xml = writeCdxml(doc);
      expect(smilesOf(readCdxml(xml).doc), `bond ${k}`).toBe(was);
      // (its bonds saved in the other order, after its atoms)
      const root = new DOMParser().parseFromString(xml, 'text/xml'), f = [...root.getElementsByTagName('fragment')].find((x) => x.getElementsByTagName('b').length)!;
      for (const e of [...f.children].filter((x) => x.nodeName === 'b').reverse()) f.appendChild(e);
      expect(smilesOf(readCdxml(new XMLSerializer().serializeToString(root)).doc), `bond ${k}, turned round`).toBe(was);
    }
  });

  it('keeps it with a water held to the chair by a hydrogen, ionic or dative bond', () => {
    for (const display of ['hydrogen', 'ionic', 'dative'] as const) for (const { doc, what } of wedged('b-glc-chair', false)) {
      doc.edit('Water', () => {
        const oxygen = [...doc.atoms.values()].find((a) => a.z === 8 && doc.degree(a.id) === 1)!;
        const water = doc.addAtom(oxygen.x + 30, oxygen.y + 30, 8);
        // (a dative bond from the water's oxygen)
        doc.addBond(display === 'dative' ? water.id : oxygen.id, display === 'dative' ? oxygen.id : water.id, 1, display);
      });
      const back = readCdxml(writeCdxml(doc)).doc;
      expect(smilesOf(back), `${display}, ${what}`).toBe(smilesOf(doc));
    }
  });

  it('writes nothing more for a structure without a wedge on a chair', () => {
    expect(writeCdxml(chair('b-glc-chair', false))).not.toContain('asDrawn');
    const [first] = wedged('b-glc-chair', false);
    expect(writeCdxml(first.doc)).toContain('asDrawn');
  });
});
