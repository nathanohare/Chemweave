// Review fixes for the B side of batch 933 (chemistry: 3-D fusion, step members, compound
// numbers, curved arrows, cycle layouts and ring views).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';

const L = 14.4;

describe('3-D ring fusion onto a ring with a heteroatom', () => {
  // Quinolizidine (octahydro-2H-quinolizine, PubChem CID 119036, SMILES C1CCN2CCCCC2C1) is two
  // six-membered rings sharing the nitrogen and the carbon next to it, so a six-membered chair
  // fuses onto the N-C bond of a drawn piperidine chair as it does onto a cyclohexane chair.
  it('offers the chair fusions on a bond of a drawn piperidine chair that runs through the nitrogen', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.bulk(() => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    doc.bulk(() => doc.updateAtom(ids[0], { z: 7 }));
    const through = [...doc.bonds.values()].filter((b) => b.a1 === ids[0] || b.a2 === ids[0]);
    expect(through).toHaveLength(2);
    for (const b of through) {
      const f = fusions3d(doc, templateById('chair')!, b.id);
      expect(f, `bond ${b.id}`).not.toBeNull();
      expect(f!.map((x) => x.join), `bond ${b.id}`).toEqual(['trans', 'cis', 'cis']);
    }
  });
});
