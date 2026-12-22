// The Stoichiometry Table's rows from a reaction step's members: separately drawn molecules are
// a row each, a salt's ions stay one row, reagents written together are a row each with the
// conditions on one row, and text set to Plain is listed without being read as a compound.

import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { stoichiometryBook } from '../src/chem/stoichiometry';
import type { StepMember } from '../src/chem/species';

/** A stand-in for the chemistry engine: each structure's "formula" is its count of atoms (no chemistry is checked here). */
const asked: string[][] = [];
const analyze: StoichAnalyze = async (mols) => {
  asked.push(mols.map((m) => m.molblock));
  return {
    results: mols.map((m) => {
      const counts = m.molblock.split('\n')[3] ?? '';
      const n = Number(counts.slice(0, 3));
      return { formula: `n${n}`, mw: n * 10 };
    }),
  };
};

function twoMolecules(doc: Doc, chargeA = 0, chargeB = 0) {
  return doc.edit('build', () => {
    const a1 = doc.addAtom(0, 0, 6, chargeA ? { charge: chargeA } : {}), a2 = doc.addAtom(20, 0);
    doc.addBond(a1.id, a2.id, 1);
    const b1 = doc.addAtom(100, 0, 8, chargeB ? { charge: chargeB } : {}), b2 = doc.addAtom(120, 0), b3 = doc.addAtom(140, 0);
    doc.addBond(b1.id, b2.id, 1);
    doc.addBond(b2.id, b3.id, 1);
    return [a1.id, a2.id, b1.id, b2.id, b3.id];
  });
}

const caption = (doc: Doc, text: string, chem?: boolean): Caption => doc.edit('cap', () => doc.addCaption({ x: 0, y: -50, runs: [{ text }], justify: 'left', ...(chem === undefined ? {} : { chem }) }));

describe('the rows of a Stoichiometry Table', () => {
  it('gives separately drawn molecules a row each', async () => {
    const doc = new Doc();
    const atoms = twoMolecules(doc);
    const rows = await stoichRows(doc, [{ role: 'Starting material', atoms, species: [] }], analyze);
    expect(rows.map((r) => [r.role, r.name, r.mw])).toEqual([['Starting material', 'n2', 20], ['Starting material', 'n3', 30]]);
  });

  it('keeps the ions of a salt on one row', async () => {
    const doc = new Doc();
    const atoms = twoMolecules(doc, 1, -1);
    const rows = await stoichRows(doc, [{ role: 'Reagent', atoms, species: [] }], analyze);
    expect(rows.length).toBe(1);
    expect(rows[0].name).toBe('n5');
  });

  it('splits reagent text into species, with the conditions gathered together', async () => {
    const doc = new Doc();
    const cap = caption(doc, 'NaBH4 (1.5 equiv), Pd/C, MeOH, 0 °C, 2 h');
    const rows = await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], analyze);
    expect(rows.map((r) => r.name)).toEqual(['NaBH4', 'Pd/C', 'MeOH', '0 °C, 2 h']);
    expect(rows.map((r) => r.role)).toEqual(['Reagent', 'Reagent', 'Reagent', 'Conditions']);
    expect(rows[0].equiv).toBe(1.5);
    // NaBH4 and MeOH were read as compounds and sent to the engine; Pd/C is a row to type a weight on
    expect(rows[0].mw).toBeGreaterThan(0);
    expect(rows[2].mw).toBeGreaterThan(0);
    expect(rows[1].mw).toBeUndefined();
  });

  it('lists text set to Plain without reading it as a compound', async () => {
    const doc = new Doc();
    const cap = caption(doc, 'NaBH4, MeOH', false);
    asked.length = 0;
    const rows = await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], analyze);
    expect(rows.map((r) => [r.role, r.name, r.mw])).toEqual([['Reagent', 'NaBH4', undefined], ['Reagent', 'MeOH', undefined]]);
    expect(asked).toEqual([]);
  });

  it('keeps a row whose structure the engine could not read, without a weight', async () => {
    const doc = new Doc();
    const atoms = twoMolecules(doc).slice(0, 2);
    const members: StepMember[] = [{ role: 'Product', atoms, species: [] }];
    const rows = await stoichRows(doc, members, async () => null);
    expect(rows).toEqual([{ role: 'Product', name: '' }]);
  });
});

describe('Stoichiometry Table rows drawn with R groups or element lists (coordinators #652)', () => {
  /** A two-atom structure whose second atom carries this label. */
  const labeled = (doc: Doc, label: string) => doc.edit('build', () => {
    const a = doc.addAtom(0, 0, 6), b = doc.addAtom(20, 0, 6, { label } as never);
    doc.addBond(a.id, b.id, 1);
    return [a.id, b.id];
  });

  it('gives a structure with an R group or an element list no formula or weight, named as its core', async () => {
    for (const label of ['R1', '[Cl, Br, I]']) {
      const doc = new Doc();
      const [row] = await stoichRows(doc, [{ role: 'Starting material', atoms: labeled(doc, label), species: [] }], analyze);
      expect(row.formula).toBeUndefined();
      expect(row.mw).toBeUndefined();
      expect(row.generic).toBe(true);
      expect(row.name).toBe('n2 (core only)');
    }
  });

  it('keeps a written name, and weighs a structure with neither', async () => {
    const doc = new Doc();
    const [named] = await stoichRows(doc, [{ role: 'Product', atoms: labeled(doc, 'R'), species: [], cap: caption(doc, 'aryl ester') }], analyze);
    expect([named.name, named.mw]).toEqual(['aryl ester', undefined]);
    const plain = new Doc();
    const [row] = await stoichRows(plain, [{ role: 'Product', atoms: labeled(plain, 'OMe'), species: [] }], analyze);
    // (the stand-in weighs 10 a molfile atom: OMe is written out as O and C, so three atoms)
    expect([row.mw, row.generic]).toEqual([30, undefined]);
  });

  it('keeps the generic starting material as the reference after failed analysis', async () => {
    const doc = new Doc();
    const members: StepMember[] = [
      { role: 'Starting material', atoms: labeled(doc, 'R'), species: [] },
      { role: 'Conditions', atoms: [], cap: caption(doc, 'MeOH'), species: [] },
    ];
    // Methanol (CH4O, 32.04 g/mol): PubChem CID 887.
    const oneError: StoichAnalyze = async () => ({
      results: [{ formula: '', mw: 0, error: 'Unreadable' }, { formula: 'CH4O', mw: 32.04 }],
    });
    for (const failed of [oneError, async () => null]) {
      const rows = await stoichRows(doc, members, failed);
      expect(rows[0]).toEqual({ role: 'Starting material', name: 'Generic structure', generic: true });
      const sh = stoichiometryBook(rows, 2).sheet;
      expect([sh.value(1, 4), sh.value(1, 5)]).toEqual([1, 2]);
    }
  });
});

describe('Stoichiometry Table with rows drawn with R groups (coordinators #652, reviews)', () => {
  // weights of benzaldehyde and sodium borohydride as typed or worked out (any numbers do: the
  // table's arithmetic is checked, not chemistry)
  it('takes an R-group starting material as the reference row, its weight typed by hand', () => {
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'ArCHO', generic: true },
      { role: 'Reagent', name: 'NaBH4', formula: 'BH4Na', mw: 37.83, equiv: 1.5 },
      { role: 'Product', name: 'ArCH2OH', generic: true },
    ], 2);
    const sh = wb.sheets[0];
    const v = (r: number, c: number) => Number(sh.value(r, c));
    expect([v(1, 4), v(1, 5)]).toEqual([1, 2]);
    expect([v(2, 4), v(2, 5)]).toEqual([1.5, 3]);
  });

  it('works out a table of R-group rows only once their weights are typed', () => {
    const wb = stoichiometryBook([
      { role: 'Starting material', name: 'R–Br', generic: true },
      { role: 'Product', name: 'R–OH', generic: true },
    ], 2);
    const sh = wb.sheets[0];
    wb.edit('Weights', () => { sh.setInput(1, 3, '106.12'); sh.setInput(2, 3, '108.14'); sh.setInput(2, 4, '1'); });
    expect(Number(sh.value(1, 5))).toBe(2);
    expect(Number(sh.value(1, 6))).toBeCloseTo(212.24, 2);
    expect(Number(sh.value(2, 5))).toBe(2);
  });
});

describe('a reagent whose equivalents need a word', () => {
  // the triple salt 2KHSO5·KHSO4·K2SO4 holds two KHSO5: read off its formula, no source needed
  it('says on its Equiv cell that Oxone holds two of its oxidant, and on no other', async () => {
    const doc = new Doc();
    const cap = caption(doc, 'Oxone (1.5 equiv), NaHCO3, 0 °C');
    const rows = await stoichRows(doc, [{ role: 'Conditions', cap, atoms: [], species: [] }] as unknown as StepMember[], analyze);
    expect(rows[0]).toMatchObject({ name: 'Oxone', equiv: 1.5 });
    const sh = stoichiometryBook([{ role: 'Starting material', name: 'A', mw: 100 }, ...rows]).sheets[0];
    expect(sh.noteAt(2, 4)?.text).toContain('1 equiv of Oxone is 2 equiv of KHSO₅');
    expect(sh.cell(2, 4)?.input).toBe('1.5');
    expect(sh.notes.size).toBe(1);
  });

  it('says it for Oxone written before the arrow too', async () => {
    const doc = new Doc();
    for (const text of ['Oxone', 'Oxone®', 'Oxone™', '1. Oxone']) {
      const cap = caption(doc, text);
      const rows = await stoichRows(doc, [{ role: 'Starting material', cap, atoms: [], species: [] }] as unknown as StepMember[], analyze);
      expect([text, rows[0].equivNote]).toEqual([text, expect.stringContaining('2 equiv of KHSO₅')]);
    }
    const rows = await stoichRows(doc, [{ role: 'Conditions', cap: caption(doc, 'Oxone®, NaHCO3'), atoms: [], species: [] }] as unknown as StepMember[], analyze);
    expect(rows[0]).toMatchObject({ name: 'Oxone®', equivNote: expect.stringContaining('KHSO₅') });
  });
});
