// @vitest-environment jsdom
//
// A structure with a wildcard atom (*, which stands for any atom) has no one formula or mass: the
// Analysis panel and the descriptors attached under a structure give it none, as FORMULA, MW,
// EXACTMASS, HRMS, ISOMZ and ISOABUND in a sheet refuse it. No chemistry value of the wildcard
// structure is checked; ethanol's formula is from PubChem (CID 702, "Ethanol", molecular formula
// C2H6O, https://pubchem.ncbi.nlm.nih.gov/compound/702).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { molProps } from '../src/chem/props';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { analysisHtml, analysisRuns, descriptorRuns, withLeftUnits, polymerHtml } from '../src/ui/analysis-panel';
import { hasWildcard } from '../src/chem/formula';
import { repeatGroups, expandNumbered } from '../src/chem/polymer';
import { bracketsAround } from '../src/objects';
import { stoichRows } from '../src/chem/stoich-rows';
import { rowMasses } from '../src/chem/rgroup';
import { Doc } from '../src/model';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import { Workbook } from '../src/sheet/workbook';
import { CellError } from '../src/sheet/values';
import type { FragmentResult } from '../src/worker/chem-worker';
import { respond } from '../src/worker/chem-respond';
import { toMolfile } from '../src/chem/molfile';
import { genericNamesOf } from '../src/chem/markush';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** The engine's answer for a chain of drawn carbons, with an atom labeled `label` at its end (as the Analysis panel asks it), and the generic groups the panel names. */
function analyzed(carbons: number, label: string | null): { r: FragmentResult; names: string[] } {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const out: number[] = [];
    for (let i = 0; i < carbons; i++) out.push(doc.addAtom(i * 20, 0, 6).id);
    if (label) out.push(doc.addAtom(carbons * 20, 0, 6, { label } as never).id);
    for (let i = 1; i < out.length; i++) doc.addBond(out[i - 1], out[i], 1);
    return out;
  });
  const ex = toMolfile(doc, ids);
  const res = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: ex.molblock, map: ex.map }] });
  if (res.type !== 'analyze') throw new Error('no answer');
  return { r: res.results[0], names: genericNamesOf(doc, ids) };
}

describe('the Analysis panel and attached descriptors for a wildcard atom', () => {
  it('give no exact mass or weight for *CC, and say why', async () => {
    // (a * label is no R group, so no group is named for it)
    const { r: r0, names } = analyzed(2, '*');
    expect(names).toEqual([]);
    // the panel's own run: no repeat groups left to count, so the engine's answer is kept as the core only
    const w = await withLeftUnits(new Doc(), [], { molblock: '', map: [], left: [] }, r0, async () => []);
    const r = w!.r;
    expect(r.partial).toBe(true);
    const html = analysisHtml(r0, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'], rGroups: names });
    expect(html).not.toContain('Mol. wt.');
    expect(html).not.toContain('Exact mass');
    expect(html).toContain('so there are no masses');
    const text = descriptorRuns(r, ['formula', 'exact', 'mw'], '[M+H]+', structuredClone(DEFAULT_ANALYSIS)).map((x) => x.text).join('');
    expect(text).not.toMatch(/\d\.\d/);
    expect(analysisRuns('formula', r, '[M+H]+')).toBeNull();
  });

  it('still give ethanol its masses', async () => {
    const { r: r0 } = analyzed(2, 'OH');
    const w = await withLeftUnits(new Doc(), [], { molblock: '', map: [], left: [] }, r0, async () => []);
    expect(w!.r.partial).toBeFalsy();
    const html = analysisHtml(r0, 0, '[M+H]+', { prefs: structuredClone(DEFAULT_ANALYSIS), ions: ['[M+H]+'] });
    expect(html).toContain('Mol. wt.');
    expect(r0.formula).toBe('C2H6O');
  });
});

describe('FORMULA, MW, EXACTMASS and HRMS of a wildcard SMILES in a sheet', () => {
  it('refuse with #VALUE!, as ISOMZ does', async () => {
    const engine: ChemEngine = { ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async () => ({ results: [] }) };
    const wb = new Workbook();
    const chem = new SheetChem(engine, () => ({ molblock: null }));
    wb.chem = chem;
    chem.onAnswers = () => wb.recalc();
    wb.edit('Type', () => ['=FORMULA("*CC")', '=MW("*CC")', '=EXACTMASS("*CC")', '=HRMS("*CC")', '=ISOMZ("*CC","[M+H]+",0)', '=FORMULA("CCO")']
      .forEach((f, i) => wb.sheet.setInput(0, i, f)));
    await chem.settled();
    const v = [0, 1, 2, 3, 4].map((c) => wb.sheet.value(0, c));
    for (const x of v) expect(x instanceof CellError && x.code).toBe('#VALUE!');
    expect(v.map((x) => (x as CellError).detail)).toEqual(expect.arrayContaining([expect.stringContaining('wildcard or unknown atom (*)')]));
    expect(wb.sheet.value(0, 5)).toBe('C2H6O');
  });
});

describe('one question for a wildcard atom', () => {
  it('asks the engine\'s unknownAtoms, on its own or in props, and the SMILES', () => {
    expect(hasWildcard({ unknownAtoms: true })).toBe(true);
    expect(hasWildcard({ props: { unknownAtoms: true } })).toBe(true);
    expect(hasWildcard({ smiles: '*CC' })).toBe(true);
    expect(hasWildcard({ smiles: 'CCO' })).toBe(false);
    expect(hasWildcard(null)).toBe(false);
  });
});

/** *-[CH2CH2]label-CH3: a chain of four carbons with a * before it, the middle two in brackets labeled `label`. */
function starChain(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const star = doc.addAtom(299.5, 92.8, 6, { label: '*' } as never);
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    doc.addBond(star.id, a[0].id, 1);
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

/** The Analysis panel's numbers for a drawing, as its analysisExport and withUnits (src/main.ts) make them. */
async function panelNumbers(doc: Doc) {
  const groups = repeatGroups(doc);
  const ids = [...doc.atoms.keys()];
  const x = expandNumbered(doc, ids, groups);
  const raw = x ? toMolfile(x.doc, x.ids) : toMolfile(doc, ids);
  const at = new Map(raw.map.map((id, k) => [id, k]));
  const moved = new Map<number, [number, number]>();
  for (const [bond, [p, q]] of x?.moved ?? []) { const i = at.get(p), j = at.get(q); if (i !== undefined && j !== undefined) moved.set(bond, [i, j]); }
  const ex = { ...raw, map: x ? raw.map.map((id) => (x.copies.has(id) ? -1 : id)) : raw.map, moved, left: x ? x.left : groups };
  const res = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: ex.molblock, map: ex.map }] });
  if (res.type !== 'analyze') throw new Error('no answer');
  return withLeftUnits(doc, groups, ex, res.results[0], async (molblock, cuts) => {
    const f = respond(RDKit, { type: 'fragments', id: 2, molblock, cuts });
    return f.type === 'fragments' ? f.results : null;
  });
}

describe('the Analysis panel for a wildcard atom with repeat groups', () => {
  it('gives a numbered group with a * no masses', async () => {
    const w = await panelNumbers(starChain('5000'));
    expect(w!.r.partial).toBe(true);
    const text = descriptorRuns(w!.r, ['exact', 'mw'], '[M+H]+', structuredClone(DEFAULT_ANALYSIS)).map((x) => x.text).join('');
    expect(text).not.toMatch(/\d\.\d/);
  }, 30000);

  it('gives a polymer with a * end its units\' masses but none for its ends', async () => {
    const w = await panelNumbers(starChain('n'));
    expect(w!.r.partial).toBe(true);
    expect(w!.polymer!.wildEnds).toBe(true);
    const html = polymerHtml(w!.polymer!);
    // the CH2CH2 unit: C2H4, 2 × 12 + 4 × 1.007825 = 28.0313 (AME2020 atomic masses, Wang et al., Chin. Phys. C 2021, 45, 030003)
    expect(html).toContain('28.0313');
    expect(html).toContain('a wildcard atom (*)');
    expect(html.match(/g\/mol/g)?.length).toBe(1);
  }, 30000);
});

describe('the Stoichiometry Table and the R-Group Table for a wildcard atom', () => {
  it('give a species with a * no formula or weight, as a generic structure', async () => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(20, 0, 8);
      doc.addBond(a.id, b.id, 1);
      return [a.id, b.id];
    });
    // (a stand-in engine that says the structure has a * in it; its numbers are made up)
    const rows = await stoichRows(doc, [{ role: 'Starting material', atoms: ids, species: [] }], async (mols) => ({ results: mols.map(() => ({ formula: 'CH3O', mw: 31, smiles: '*CO' })) }));
    expect(rows[0].generic).toBe(true);
    expect(rows[0].mw).toBeUndefined();
    expect(rows[0].formula).toBeUndefined();
  });

  it('give an R-group row whose compound has a * a "?"', async () => {
    const out = await rowMasses(['a', 'b'], [true, true], async () => ({ results: [{ formula: 'CH3O', mw: 31, exact: 31, props: { unknownAtoms: true } }, { formula: 'CH4O', mw: 32, exact: 32, smiles: 'CO' }] }));
    expect(out[0]).toBeNull();
    expect(out[1]).toMatchObject({ formula: 'CH4O' });
  });
});
