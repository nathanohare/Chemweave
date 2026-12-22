// Hydrogens written in a label or left off a carbon, drawn as an atom on a bond (src/chem/undrawn-hydrogens.ts).
// Hydrogen counts are those of the usual valences (IUPAC Nomenclature of Organic Chemistry, 2013, P-14.1: bonding
// numbers C 4, N 3, O 2, S 2, B 3, halogens 1), and of BH4−, AlH4−, NH4+ and H3O+ as their formulas are written.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { labelWithoutCharge } from '../src/chem/hydrogen-count';
import { plainMeasure } from '../src/chem/reaction';
import { drawUndrawnH, givesProton, isCarbonH, onlyBondsToGive, originOf, undrawnAt, undrawnCount, undrawnWays } from '../src/chem/undrawn-hydrogens';
import { angleOf, dist, normAngle, sub } from '../src/geom';

const L = new Doc().style.bondLength;
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (smi: string): string => { const m = RDKit.get_mol(smi, JSON.stringify({ removeHs: true })); try { return m.get_smiles(); } finally { m.delete(); } };
/** A drawing's SMILES, its hydrogens not drawn. */
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return canon(m.get_smiles()); } finally { m.delete(); } };
const made = (z: number, label: string | null = null, charge = 0, on: { order?: 1 | 2 | 3; n?: number } = {}) => {
  const doc = new Doc();
  let id = 0;
  doc.edit('x', () => {
    id = doc.addAtom(100, 100, z, { label, charge }).id;
    for (let i = 0; i < (on.n ?? 0); i++) { const t = Math.PI + (i * 2 * Math.PI) / 3, o = doc.addAtom(100 + L * Math.cos(t), 100 + L * Math.sin(t), 6); doc.addBond(id, o.id, on.order ?? 1); }
  });
  return { doc, id, m: plainMeasure(doc) };
};

describe('undrawn hydrogens', () => {
  it.each<[string, number, string | null, number, number, number]>([
    ['BH4−', 5, null, -1, 0, 4], ['BH4− typed', 5, 'BH4-', 0, 0, 4], ['AlH4−', 13, 'AlH4-', 0, 0, 4], ['water', 8, null, 0, 0, 2], ['H2O typed', 8, 'H2O', 0, 0, 2],
    ['H3O+', 8, null, 1, 0, 3], ['H3O+ typed', 8, 'H3O+', 0, 0, 3], ['NH4+', 7, null, 1, 0, 4], ['HCl', 17, null, 0, 0, 1], ['an alcohol', 8, null, 0, 1, 1], ['an ether', 8, null, 0, 2, 0],
    ['an amine', 7, null, 0, 1, 2], ['a CH2', 6, null, 0, 2, 2], ['EtOH', 6, 'EtOH', 0, 0, 1], ['AcOH', 6, 'AcOH', 0, 0, 1], ['HOAc', 6, 'HOAc', 0, 0, 1], ['TsOH', 6, 'TsOH', 0, 0, 1],
    ['CF3CO2H', 6, 'CF3CO2H', 0, 0, 1], ['H2SO4', 16, 'H2SO4', 0, 0, 1], ['Et3N', 7, 'Et3N', 0, 0, 0], ['COOH, a group on its own', 6, 'COOH', 0, 0, 0], ['CH2OH on its own', 6, 'CH2OH', 0, 0, 0], ['NHBoc on its own', 7, 'NHBoc', 0, 0, 0], ['OMe on a carbon', 8, 'OMe', 0, 1, 0], ['Br−', 35, null, -1, 0, 0],
  ])('%s', (_n, z, label, charge, n, count) => {
    const { doc, id } = made(z, label, charge, { n });
    expect(undrawnCount(doc, id)).toBe(count);
  });

  it('an atom with no lone pair gives a bond, one with a full shell gives a proton, and a carbon is asked for by resting on it', () => {
    const ask = (z: number, label: string | null, charge = 0, n = 0) => { const { doc, id } = made(z, label, charge, { n }); return [onlyBondsToGive(doc, id), givesProton(doc, id), isCarbonH(doc, id)]; };
    expect(ask(5, null, -1)).toEqual([true, true, false]);
    expect(ask(13, 'AlH4-')[0]).toBe(true);
    // (a cation gives no electrons)
    expect(ask(7, null, 1)).toEqual([false, true, false]);
    expect(ask(8, 'H3O+')).toEqual([false, true, false]);
    expect(ask(8, null)).toEqual([false, true, false]);
    expect(ask(6, 'EtOH')).toEqual([false, true, false]);
    // (BH3 has room for the electrons itself)
    expect(ask(5, null)).toEqual([true, false, false]);
    expect(ask(6, null, 0, 2)).toEqual([false, false, true]);
    expect(ask(6, 'CH3', 0, 1)).toEqual([false, false, true]);
  });

  // (no source needed: each label is the same formula with its acid hydrogen taken off)
  it.each<[string, number, string, number, string | null, number]>([
    ['EtOH', 6, 'EtOH', 0, 'OEt', 8], ['HOAc', 6, 'HOAc', 0, 'OAc', 8], ['TsOH', 6, 'TsOH', 0, 'OTs', 8], ['CF3CO2H', 6, 'CF3CO2H', 0, 'O2CCF3', 8], ['HNO3', 7, 'HNO3', 0, 'ONO2', 8],
    ['H2O', 8, 'H2O', 0, null, 8], ['BH4-', 5, 'BH4-', 0, null, 5], ['AlH4-', 13, 'AlH4-', 0, 'AlH3', 13], ['H3O+', 8, 'H3O+', 0, null, 8], ['NH4+', 7, 'NH4+', 0, null, 7], ['PhSH', 6, 'PhSH', 0, 'SPh', 16],
  ])('%s leaves the rest of its label', (_n, z, label, charge, left, el) => {
    const { doc, id, m } = made(z, label, charge);
    const n = undrawnCount(doc, id), o = originOf(doc, m, id), way = undrawnWays(doc, m, id)[0], at = undrawnAt(doc, m, { atom: id, way });
    let got: ReturnType<typeof drawUndrawnH> = null;
    doc.edit('x', () => { got = drawUndrawnH(doc, m, { atom: id, way }); });
    const a = doc.atoms.get(id)!, h = doc.atoms.get(got!.h)!;
    expect([a.label, a.z]).toEqual([left, el]);
    expect(undrawnCount(doc, id)).toBe(/^(EtOH|HOAc|TsOH|CF3|HNO3|PhSH)/.test(label) ? 0 : n - 1);
    expect(dist(h, a)).toBeCloseTo(L, 5);
    expect(dist(h, at)).toBeLessThan(1e-6);
    // (the O of EtOH stays where it was written)
    expect(dist(a, o)).toBeLessThan(1e-6);
    doc.undo();
    expect(doc.atoms.get(id)!.label).toBe(label);
    expect(doc.atoms.size).toBe(1);
  });

  // (no source needed: a molecule and the same one with a hydrogen drawn have the same formula and charge, both read by RDKit)
  it.each(['CH3COOH', 'CH3CO2H', 'PhCO2H', 'PhCOOH', 'EtCO2H', 'CH3CH2COOH', 'CCl3CO2H', 'CF3COOH', 'HOOCCOOH', 'HOOCCH2COOH', 'NH2CH2COOH', '(CH3)3CCOOH', '(CH3)2CHOH', 'CH3CH2OH', 'HOAc', 'TsOH', 'PhSH', 'HCO2H'])('%s with its acid hydrogen drawn is the same molecule, and leaves its anion', (label) => {
    const { doc, id, m } = made(6, label), was = smilesOf(doc);
    let h = 0;
    doc.edit('x', () => { h = drawUndrawnH(doc, m, { atom: id, way: undrawnWays(doc, m, id)[0] })!.h; });
    expect(smilesOf(doc)).toBe(was);
    doc.edit('x', () => { doc.removeAtom(h); doc.updateAtom(id, { charge: -1 }); });
    const ion = smilesOf(doc);
    expect(ion).toMatch(/\[[OS]-\]/);
    // (the ion with its proton back is the acid)
    expect(canon(ion.replace(/\[([OS])-\]/, '$1'))).toBe(was);
  });

  it('a base written as one label (NaOH) offers no hydrogen', () => {
    for (const label of ['NaOH', 'KOH', 'LiOH', 'NaSH']) { const { doc, id } = made(8, label); expect(undrawnCount(doc, id)).toBe(0); }
  });

  // (no source needed: what was typed, NH2 with its two hydrogens, still has two)
  it.each([[7, 'NH2'], [7, 'NH'], [8, 'OH'], [6, 'CH3'], [6, 'CH2'], [16, 'SH'], [14, 'SiH3'], [13, 'AlH3']])('%s typed on its own as %s keeps its hydrogens', (z, label) => {
    const { doc, id, m } = made(z as number, label as string), n = undrawnCount(doc, id);
    doc.edit('typed', () => { doc.updateAtom(id, { asTyped: true }); });
    doc.edit('x', () => { drawUndrawnH(doc, m, { atom: id, way: undrawnWays(doc, m, id)[0] }); });
    expect(undrawnCount(doc, id)).toBe(n - 1);
  });

  it('the O of EtOH and of a typed H2O is where it is written, not at the first letter', () => {
    const x = (z: number, label: string) => { const { doc, id, m } = made(z, label); return originOf(doc, m, id).x - 100; };
    expect(x(6, 'EtOH')).toBeGreaterThan(7);
    expect(x(8, 'H2O')).toBeGreaterThan(7);
    expect(x(5, 'BH4-')).toBe(0);
  });

  it('an alcohol\'s hydrogen is 120° from its bond, on the side the arrow comes from', () => {
    const { doc, id, m } = made(8, null, 0, { n: 1 });
    for (const y of [-1, 1]) {
      const [way] = undrawnWays(doc, m, id, { x: 0.3, y });
      expect(Math.sign(way.y)).toBe(y);
      const g = normAngle(angleOf(way) - angleOf(sub(doc.neighbors(id)[0], doc.atoms.get(id)!)));
      expect(Math.min(g, 2 * Math.PI - g)).toBeCloseTo((2 * Math.PI) / 3, 5);
    }
  });

  it('the first hydrogen of an ion on its own faces the arrow', () => {
    const { doc, id, m } = made(8, null, 1);
    expect(undrawnWays(doc, m, id, { x: -1, y: 0.1 })[0].x).toBeCloseTo(-1, 5);
    expect(undrawnWays(doc, m, id, { x: 1, y: 0.1 })[0].x).toBeCloseTo(1, 5);
  });
});

describe('a stereocentre\'s hydrogen', () => {
  // (no source needed: the same drawing before and after, read by RDKit)
  it.each([[90, 210, 330], [150, 30, 270], [90, 210, 0], [180, 0, 90], [120, 240, 0], [200, 340, 90], [90, 170, 10], [90, 150, 30], [90, 200, 0]])('keeps its configuration once drawn, bonds at %s, %s and %s°', (...at) => {
    const wrong: unknown[] = [];
    for (const toward of [undefined, { x: 1, y: 0.2 }, { x: -1, y: 0.2 }]) for (const look of ['wedge', 'hashWedge', 'hollowWedge', 'bold', 'hash', 'dash'] as const) for (const inward of [false, true]) for (let w = 0; w < 3; w++) for (const second of ['none', 'same', 'other'] as const) {
      const doc = new Doc();
      let c = 0;
      doc.edit('x', () => {
        c = doc.addAtom(100, 100, 6).id;
        at.forEach((t, i) => { const r = (t * Math.PI) / 180, o = doc.addAtom(100 + L * Math.cos(r), 100 + L * Math.sin(r), [8, 7, 6][i]); const plain = i === w && inward && !look.includes('edge'); doc.addBond(plain ? o.id : c, plain ? c : o.id, 1, i === w ? look : second === 'none' || i !== (w + 1) % 3 ? 'solid' : /^hash|dash/.test(look) === (second === 'same') ? 'hashWedge' : 'wedge'); });
      });
      const m = plainMeasure(doc), was = smilesOf(doc);
      doc.edit('h', () => { drawUndrawnH(doc, m, { atom: c, way: undrawnWays(doc, m, c, toward)[0] }); });
      // (two wedges that don't settle it without the hydrogen may with it)
      if (was.includes('@') && smilesOf(doc) !== was) wrong.push([toward, look, w, second, was, smilesOf(doc), Math.round(angleOf(sub([...doc.atoms.values()].find((x) => x.z === 1)!, doc.atoms.get(c)!)) * 180 / Math.PI)]);
    }
    expect(wrong).toEqual([]);
  });
});

// (a digit before the sign counts atoms after a group or hydrogens, and is the charge of an element on its own: IUPAC
// Nomenclature of Inorganic Chemistry, 2005, IR-4.3 and IR-5.4)
it.each([['NHMe2+', 7, 'NHMe2'], ['NBu4+', 7, 'NBu4'], ['NH3+', 7, 'NH3'], ['CO2−', 6, 'CO2'], ['BF4-', 5, 'BF4'], ['Fe3+', 26, 'Fe'], ['Fe+2', 26, 'Fe'], ['SO42−', 16, 'SO4'], ['CO32-', 6, 'CO3'], ['HPO42-', 15, 'HPO4'], ['H2PO4-', 15, 'H2PO4'], ['PO43-', 15, 'PO4'], ['Cr2O72-', 24, 'Cr2O7'], ['UO22+', 92, 'UO2'], ['S2O82-', 16, 'S2O8'], ['C2O42-', 6, 'C2O4'], ['Hg22+', 80, 'Hg2'], ['MnO4-', 25, 'MnO4'], ['B12H122-', 5, 'B12H12'], ['C5H11+', 6, 'C5H11'], ['O−', 8, 'O'], ['NMe2', 7, 'NMe2']])('%s without its charge', (label, z, bare) => {
  expect(labelWithoutCharge(label, z)).toBe(bare);
});
