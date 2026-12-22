// @vitest-environment jsdom
//
// A ring drawn in perspective (a chair, or fused chairs) is saved as it is drawn, with no wedges
// added, so it looks the same in every program (the maintainer's choice, coordinators #1629). The
// files saved before that, whose chairs have wedges for other programs (coordinators #388), still
// open with their bonds plain, and lose the wedges when saved again.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml, CHAIR_WEDGE_NOTE } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { wedgedChairCdxml } from './chair-wedge-files';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

// (3aS,7aS)-octahydro-1H-indene (trans-hydrindane), PubChem CID 643588: the template draws this one of the pair
const TRANS_HYDRINDANE = 'C1CC[C@H]2CCC[C@@H]2C1';
// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';

function template(id: string): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  return doc;
}

const WEDGES = /Display="(Wedge|WedgedHash|HollowWedge)/;
const looks = (d: Doc) => [...d.bonds.values()].map((b) => b.display).sort().join();
/** How far any atom of `a` is from the nearest one of its element in `b`. */
const moved = (a: Doc, b: Doc) => Math.max(...[...a.atoms.values()].map((p) => Math.min(...[...b.atoms.values()].filter((q) => q.z === p.z).map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));

describe('a structure drawn as chairs, saved as CDXML and CDX (#1629)', () => {
  for (const [id, smi] of [['trans-hydrindane', TRANS_HYDRINDANE], ['b-glc-chair', BETA_GLUCOSE]] as const) {
    it(`is saved as drawn, with no wedges, and opens again the same (${id})`, () => {
      const doc = template(id);
      expect(looks(doc)).toMatch(/^solid(,solid)*$/);
      const xml = writeCdxml(doc);
      expect(xml).not.toMatch(/Display=/);
      expect(cdxToCdxml(cdxmlToCdx(xml))).not.toMatch(WEDGES);
      for (const back of [readCdxml(xml).doc, readCdxml(cdxToCdxml(cdxmlToCdx(xml))).doc]) {
        expect(looks(back)).toBe(looks(doc));
        // (the file has two decimals)
        expect(moved(doc, back)).toBeLessThan(0.02);
        expect(smilesOf(back)).toBe(canonical(smi));
      }
    });
    it(`opens plain from a file an earlier version gave wedges, which go when it is saved again (${id})`, () => {
      const old = wedgedChairCdxml(template(id));
      expect(old).toMatch(WEDGES);
      const { doc, stats } = readCdxml(old);
      expect(stats.notes ?? []).not.toContain(CHAIR_WEDGE_NOTE);
      expect(looks(doc)).toMatch(/^solid(,solid)*$/);
      const saved = writeCdxml(doc);
      expect(saved).not.toMatch(/Display=/);
      expect(saved).not.toContain('Chem Illustrator bond look');
      expect(smilesOf(readCdxml(saved).doc)).toBe(canonical(smi));
    });
  }

  it('keeps a wedge drawn by hand on a chair, and no other', () => {
    const doc = template('b-glc-chair');
    // (a ring carbon's bond to its OH, narrow at the ring)
    const b = [...doc.bonds.values()].find((x) => { const [p, q] = [x.a1, x.a2].map((i) => doc.atoms.get(i)!); return p.z !== q.z && [p, q].some((a) => a.z === 8 && doc.degree(a.id) === 1) && [p, q].some((a) => a.z === 6 && doc.degree(a.id) === 3); })!;
    const c = doc.atoms.get(b.a1)!.z === 6 ? b.a1 : b.a2;
    doc.edit('Wedge', () => doc.updateBond(b.id, { display: 'wedge', a1: c, a2: b.a1 === c ? b.a2 : b.a1 }));
    expect(writeCdxml(doc).match(/Display="[^"]*"/g)).toEqual(['Display="WedgeBegin"']);
  });

  it('draws plain, with a note, a wedge another program changed in the file against the shape its depths keep (review; the maintainer\'s choice, #321 on #1148)', () => {
    const xml = wedgedChairCdxml(template('trans-hydrindane'));
    const m = xml.match(/Display="(Wedge|WedgedHash)(Begin|End)"/)!;
    const other = m[1] === 'Wedge' ? 'WedgedHash' : 'Wedge';
    const changed = xml.replace(m[0], `Display="${other}${m[2]}"`);
    const back = readCdxml(changed);
    // (so the drawing, the file saved again and the engine all show the configuration the depths give)
    expect([...back.doc.bonds.values()].some((b) => b.display === (other === 'Wedge' ? 'wedge' : 'hashWedge'))).toBe(false);
    expect(back.stats.notes ?? []).toContain(CHAIR_WEDGE_NOTE);
  });
});
