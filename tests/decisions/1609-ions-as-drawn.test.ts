// Decision (the maintainer, 2026-12-22): a file never holds an ion that is not drawn. Ions typed as
// text are written once each; when they leave a charge, a chemical warning and the message after the
// save say so, and nothing is changed. Also: a carbene drawn as a triplet starts at multiplicity 3 in
// xTB Refine and the QM input (a triplet has 2S + 1 = 3, IUPAC Gold Book "multiplicity",
// doi:10.1351/goldbook.M04062), and the decalin and hydrindane templates are listed once.
import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../../src/model';
import { addMolfile, drawingMolfileToKeep, drawingSpecies, molExportNotes, molfileNote, molfileToSave } from '../../src/io/chem-formats';
import { unbalancedIons, unbalancedText } from '../../src/chem/counterion';
import { captionSpecies } from '../../src/chem/species';
import { plainMeasure } from '../../src/chem/reaction';
import { toMolfile } from '../../src/chem/molfile';
import { buildModel, searchModel, DEFAULT_SEARCH } from '../../src/chem/model3d-build';
import { chargeAndMultiplicity } from '../../src/chem/qm-input';
import { TEMPLATES, templateById } from '../../src/chem/templates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); }, 60000);
const draw = (doc: Doc, smi: string, x: number, y = 200) => {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const before = new Set(doc.atoms.keys());
  doc.bulk(() => addMolfile(doc, m.get_molblock(), x, y));
  m.delete();
  return [...doc.atoms.keys()].filter((id) => !before.has(id));
};
const type = (doc: Doc, text: string, x: number, more: { grp?: number } = {}) => doc.bulk(() => doc.addCaption({ x, y: 200, runs: [{ text }], justify: 'left', ...more }));
const left = (doc: Doc) => {
  const m = plainMeasure(doc);
  return [...unbalancedIons(doc, (id) => m.captionBox(doc.captions.get(id)!), (id) => captionSpecies(doc, doc.captions.get(id)!, m)?.charge ?? null).values()];
};

describe('decision: ions are saved as drawn, and an unbalanced charge is flagged', () => {
  it('Mg²⁺ with one Cl⁻ typed is saved with one Cl⁻, and the save says the charge left over', () => {
    const doc = new Doc();
    const ids = draw(doc, '[Mg+2]', 200);
    type(doc, 'Cl-', 215);
    expect(drawingSpecies(doc).map((s) => s.text)).toEqual(['Cl']);
    const ex = molfileToSave(doc, ids);
    expect(ex.chargeLeft).toBe(1);
    expect(molExportNotes(ex).join(' ')).toMatch(/charges don't balance \(\+1 left over\)/);
    expect(molfileNote('Saved x.mol', ex)).toMatch(/don't balance/);
    const notes: string[] = [];
    drawingMolfileToKeep(doc, notes);
    expect(notes.join(' ')).toMatch(/don't balance/);
    expect(left(doc)).toEqual([1]);
    expect(unbalancedText(1)).toMatch(/\+1/);
  });
  it('a balanced salt, loose or grouped, or two cations sharing one dianion, has no warning', () => {
    const doc = new Doc();
    const ids = draw(doc, '[Mg+2]', 200);
    type(doc, 'Cl-', 215);
    type(doc, 'Cl-', 170);
    expect(molfileToSave(doc, ids).chargeLeft).toBeUndefined();
    expect(left(doc)).toEqual([]);
    const two = new Doc();
    draw(two, '[NH4+]', 200);
    draw(two, '[NH4+]', 600);
    type(two, 'SO4 2-', 215);
    expect(left(two)).toEqual([]);
  });
  it('a grouped salt is counted by its group, and an ion far from any structure is not flagged', () => {
    const doc = new Doc();
    const mg = draw(doc, '[Mg+2]', 200);
    doc.bulk(() => doc.updateAtom(mg[0], { grp: 4 }));
    type(doc, 'Cl-', 900, { grp: 4 });
    expect(left(doc)).toEqual([1]);
    const far = new Doc();
    draw(far, '[Mg+2]', 200);
    type(far, 'Cl-', 900);
    expect(left(far)).toEqual([]);
  });
  it('a charged structure with no ion typed has nothing said', () => {
    const doc = new Doc();
    const ids = draw(doc, 'C[N+](C)(C)C', 200);
    expect(molfileToSave(doc, ids).chargeLeft).toBeUndefined();
    expect(left(doc)).toEqual([]);
  });
});

describe('decision: a drawn triplet carbene starts at multiplicity 3', () => {
  const carbene = (radical?: 'singlet' | 'triplet', n = 1) => {
    // (dimethylcarbene, CH3–C–CH3)
    const doc = new Doc();
    const ids: number[] = [];
    doc.bulk(() => {
      for (let k = 0; k < n; k++) {
        const a = doc.addAtom(200 + 100 * k, 200, 6), b = doc.addAtom(212 + 100 * k, 207, 6), c = doc.addAtom(224 + 100 * k, 200, 6);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        doc.updateAtom(b.id, { ...(radical ? { radical } : {}) });
        ids.push(a.id, b.id, c.id);
      }
    });
    return toMolfile(doc, ids).molblock;
  };
  it('in the quick model and the conformer search', () => {
    expect(chargeAndMultiplicity(buildModel(carbene('triplet'), 1, 1)!).multiplicity).toBe(3);
    expect(chargeAndMultiplicity(searchModel(carbene('triplet'), { ...DEFAULT_SEARCH, starts: 2 })!).multiplicity).toBe(3);
  });
  it('not for a singlet, no radical, or two carbenes, whose coupling is not drawn', () => {
    expect(chargeAndMultiplicity(buildModel(carbene('singlet'), 1, 1)!).multiplicity).toBe(1);
    expect(chargeAndMultiplicity(buildModel(carbene(), 1, 1)!).multiplicity).toBe(1);
    expect(chargeAndMultiplicity(buildModel(carbene('triplet', 2), 1, 1)!).multiplicity).toBe(1);
  });
});

describe('decision: decalin and hydrindane templates are listed once', () => {
  it('no two templates are the same picture, and the old ids still work', () => {
    const seen = new Map<string, string>();
    for (const t of TEMPLATES.filter((x) => /decalin|hydrindane/i.test(x.name))) {
      const key = JSON.stringify([t.atoms, t.bonds]);
      expect(seen.get(key), `${t.id} repeats ${seen.get(key)}`).toBeUndefined();
      seen.set(key, t.id);
    }
    expect(templateById('bicyclo440')!.id).toBe('cis-decalin');
    expect(templateById('bicyclo430-trans')!.id).toBe('trans-hydrindane');
  });
});
