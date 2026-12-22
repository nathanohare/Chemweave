// Decision (coordinators #1609, the maintainer, 2026-12-22): a file never holds an ion that is not drawn. Ions typed as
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
import { TOOLS } from '../../src/editor/editor';
import { RENAMED_TOOLS, TEMPLATES, templateById } from '../../src/chem/templates';
import { NICKNAMES } from '../../src/chem/labels';
import { defaultToolboxes, withRenamedTools } from '../../src/ui/toolboxes';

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
    expect(notes).toEqual(["The charges don't balance (+1 left over). The ions were written as drawn."]);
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
  it('no typed ion is left out to balance the charge, and the file and the warning say the same', () => {
    // Mg²⁺ with Cl⁻, Cl⁻ and Br⁻ typed: +2 − 3 = −1
    const doc = new Doc();
    const ids = draw(doc, '[Mg+2]', 200);
    for (const [t, x] of [['Cl-', 215], ['Cl-', 170], ['Br-', 230]] as const) type(doc, t, x);
    expect(drawingSpecies(doc).map((s) => s.text).sort()).toEqual(['Br', 'Cl', 'Cl']);
    expect(molfileToSave(doc, ids).chargeLeft).toBe(-1);
    expect(left(doc)).toEqual([-1]);
    // Mg²⁺ and Na⁺ (typed) with three Cl⁻: balanced, all four in the file
    const mixed = new Doc();
    const m = draw(mixed, '[Mg+2]', 200);
    for (const [t, x] of [['Na+', 215], ['Cl-', 230], ['Cl-', 170], ['Cl-', 245]] as const) type(mixed, t, x);
    expect(drawingSpecies(mixed)).toHaveLength(4);
    expect(molfileToSave(mixed, m).chargeLeft).toBeUndefined();
    expect(left(mixed)).toEqual([]);
  });
  it('two salts whose charges cancel keep their ions, and a salt with an unbalanced one elsewhere on the page is not flagged', () => {
    // NMe4⁺ Cl⁻ beside acetate Na⁺: the structures add up to 0, each ion is still in the file
    const doc = new Doc();
    draw(doc, 'C[N+](C)(C)C', 200);
    draw(doc, 'CC(=O)[O-]', 700);
    type(doc, 'Cl-', 250);
    type(doc, 'Na+', 750);
    expect(drawingSpecies(doc).map((s) => s.text).sort()).toEqual(['Cl', 'Na']);
    // two NH4⁺ far apart with one SO4²⁻ is balanced, whatever Mg²⁺ with one Cl⁻ further on adds up to
    const page = new Doc();
    draw(page, '[NH4+]', 200);
    draw(page, '[NH4+]', 500);
    type(page, 'SO4 2-', 215);
    draw(page, '[Mg+2]', 1200);
    type(page, 'Cl-', 1215);
    expect(left(page)).toEqual([1]);
  });
  it('a zwitterion has no charge for a typed ion to go with', () => {
    const doc = new Doc();
    draw(doc, '[NH3+]CC(=O)[O-]', 200);
    type(doc, 'Na+', 260);
    expect(drawingSpecies(doc)).toEqual([]);
    expect(left(doc)).toEqual([]);
  });
  it('a grouped salt is counted by its group, and an ion far from the structure it is saved with is flagged', () => {
    const doc = new Doc();
    const mg = draw(doc, '[Mg+2]', 200);
    doc.bulk(() => doc.updateAtom(mg[0], { grp: 4 }));
    type(doc, 'Cl-', 900, { grp: 4 });
    expect(left(doc)).toEqual([1]);
    const far = new Doc();
    draw(far, '[Mg+2]', 200);
    type(far, 'Cl-', 900);
    expect(drawingSpecies(far)).toHaveLength(1);
    expect(left(far)).toEqual([1]);
  });
  it('two grouped salts are counted each on its own', () => {
    // Al³⁺ with one Cl⁻ is +2, Na⁺ with SO₄²⁻ is −1
    const doc = new Doc();
    for (const [smi, x, ion, grp] of [['[Al+3]', 200, 'Cl-', 4], ['[Na+]', 600, 'SO4 2-', 5]] as const) {
      const at = draw(doc, smi, x);
      doc.bulk(() => doc.updateAtom(at[0], { grp }));
      type(doc, ion, x + 100, { grp });
    }
    expect(left(doc).sort()).toEqual([-1, 2]);
  });
  it('an ion in a hidden figure is not counted, as no file holds it', () => {
    const doc = new Doc();
    draw(doc, '[Mg+2]', 200);
    type(doc, 'Cl-', 215);
    const other = draw(doc, '[Cl-]', 170);
    expect(left(doc)).toEqual([]);
    doc.bulk(() => doc.addShape({ kind: 'rect', x1: 160, y1: 190, x2: 180, y2: 210, hidden: true, frame: { captions: [], arrows: [], shapes: [], atoms: other, padX: 0, padY: 0, fit: false }, energy: {} } as never));
    expect(left(doc)).toEqual([1]);
  });
  it('an abbreviation of one\'s own counts with the charge its structure has', () => {
    // (Trimam: a trimethylammonio group, +1)
    NICKNAMES.Trimam = '[N+](C)(C)C';
    try {
      const doc = new Doc();
      const ids = draw(doc, 'Cc1ccccc1', 200);
      doc.bulk(() => doc.updateAtom(ids[0], { label: 'Trimam' }));
      type(doc, 'Cl-', 280);
      expect(drawingSpecies(doc).map((s) => s.text)).toEqual(['Cl']);
      const ex = molfileToSave(doc, ids);
      expect(ex.molblock).toMatch(/ Cl /);
      expect(ex.chargeLeft).toBeUndefined();
      expect(left(doc)).toEqual([]);
    } finally { delete NICKNAMES.Trimam; }
  });
  it('a neutral compound typed beside a charged structure is no ion', () => {
    const doc = new Doc();
    const ids = draw(doc, '[NH4+]', 200);
    doc.bulk(() => doc.addCaption({ x: 300, y: 200, runs: [{ text: 'CH3NO2' }], justify: 'left', chem: true }));
    expect(drawingSpecies(doc)).toHaveLength(1);
    expect(molfileToSave(doc, ids).chargeLeft).toBeUndefined();
    const notes: string[] = [];
    drawingMolfileToKeep(doc, notes);
    expect(notes).toEqual([]);
  });
  it('a drawing with a great many typed ions is checked in a moment', () => {
    // (every cation first: each then took over the group the ones before had made, walked whole for every pair)
    const time = (n: number): [number, number[]] => {
      const doc = new Doc();
      draw(doc, '[Mg+2]', 0);
      doc.bulk(() => { for (let k = 0; k < n; k++) doc.addCaption({ x: 20 + k / 300, y: 200, runs: [{ text: k < n / 2 ? 'Na+' : 'Cl-' }], justify: 'left' }); });
      const t = performance.now();
      const got = unbalancedIons(doc, (id) => { const c = doc.captions.get(id)!; return { x1: c.x, y1: c.y, x2: c.x + 10, y2: c.y + 10 }; }, (id) => (doc.captions.get(id)!.runs[0].text === 'Na+' ? 1 : -1));
      return [performance.now() - t, [...got.values()]];
    };
    // (over 8 s before; past a few thousand ions no salt is looked for)
    const [some, found] = time(1300), [many, none] = time(6000);
    expect(some).toBeLessThan(1000);
    expect(found).toEqual([2]);
    expect(many).toBeLessThan(1000);
    expect(none).toEqual([]);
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
  it('not beside other atoms with an unpaired electron', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.bulk(() => {
      for (let k = 0; k < 5; k++) { ids.push(doc.addAtom(200 + 12 * k, 200 + (k % 2) * 7, 6).id); if (k) doc.addBond(ids[k - 1], ids[k], 1); }
      doc.updateAtom(ids[1], { radical: 'triplet' });
      for (const k of [3, 4]) doc.updateAtom(ids[k], { radical: 'doublet' });
    });
    expect(chargeAndMultiplicity(buildModel(toMolfile(doc, ids).molblock, 1, 1)!).multiplicity).toBe(1);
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
    expect(TOOLS['tpl-bicyclo440']).toEqual({ kind: 'template', id: 'cis-decalin' });
    expect(templateById('bicyclo440')!.id).toBe('cis-decalin');
    expect(templateById('bicyclo430-trans')!.id).toBe('trans-hydrindane');
  });
  it('a saved toolbox with an old one shows it under its name now, once', () => {
    const grid = { cols: 3, rows: 1, cells: ['tool:tpl-bicyclo440', null, 'tool:tpl-cis-decalin'] };
    const st = withRenamedTools({ ...defaultToolboxes(), custom: ['tool:tpl-bicyclo430-trans', 'cmd:copy', 'tool:tpl-bicyclo440', 'tool:tpl-cis-decalin'], flyouts: { templates: ['tpl-bicyclo440-trans', 'tpl-benzene'] }, grids: { main: grid } }, RENAMED_TOOLS);
    expect(st.custom).toEqual(['tool:tpl-trans-hydrindane', 'cmd:copy', 'tool:tpl-cis-decalin']);
    expect(st.flyouts).toEqual({ templates: ['tpl-trans-decalin', 'tpl-benzene'] });
    expect(st.grids!.main.cells).toEqual([null, null, 'tool:tpl-cis-decalin']);
  });
});
