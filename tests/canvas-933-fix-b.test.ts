// Review fixes for the B side of batch 933 (chemistry: 3-D fusion, step members, compound
// numbers, curved arrows, cycle layouts and ring views).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { plainMeasure, schemeItems, rolesOf } from '../src/chem/reaction';
import { stepMembers } from '../src/chem/species';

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

describe('a Results line among the step members', () => {
  // Thionyl chloride turns an alcohol into an alkyl chloride, with HCl and SO2 as byproducts
  // (Chemistry LibreTexts, Organic Chemistry, Supplemental Modules, "Thionyl Chloride"); the
  // Results line under the arrow is written as HCl here only so that it reads as a formula.
  it('comes back as conditions text with no compound read from it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let res = 0;
    const arrowLook = { headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const, line: 'solid' as const, noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };
    doc.edit('setup', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 8);
      doc.addBond(a.id, b.id, 1);
      const c = doc.addAtom(8 * L, 0, 6), d = doc.addAtom(9 * L, 0, 17);
      doc.addBond(c.id, d.id, 1);
      doc.addCaption({ x: 3 * L, y: 1.2 * L, runs: [{ text: 'SOCl2' }] });
      res = doc.addCaption({ x: 3 * L, y: 2.6 * L, runs: [{ text: 'HCl' }], results: true }).id;
      doc.addArrow({ ...arrowLook, tail: { x: 2.5 * L, y: 0 }, head: { x: 6.5 * L, y: 0 } });
    });
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const roles = rolesOf([...doc.arrows.values()][0], items, L);
    const got = stepMembers(doc, roles, items, m).filter((w) => w.cap?.id === res);
    expect(got).toEqual([{ role: 'Conditions', atoms: [], cap: doc.captions.get(res), species: [] }]);
  });
});
