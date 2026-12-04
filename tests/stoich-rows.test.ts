// The Stoichiometry Table's rows from a reaction step's members: separately drawn molecules are
// a row each, a salt's ions stay one row, reagents written together are a row each with the
// conditions on one row, and text set to Plain is listed without being read as a compound.

import { describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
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
});
