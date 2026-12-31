// @vitest-environment jsdom
// A carboxylate typed as a label between two metals: one metal on each oxygen, whichever line was drawn first, in a saved structure and in Electron Count.
// no source needed: each compound is compared with itself drawn in another order; an aluminum has three bonds of its own and a pair for the fourth.
import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readScene, sceneToDoc, writeKetFile, writeMolFile, writeSdfFile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

/** A metal: its element, and what it holds besides the bridges (an element or a label, each by a plain line). */
type Metal = [number, ...(number | string)[]];
/** A bridge: a label (`contracted OAc` keeps its group, `OAc−` has a charge) or an element between metals of the list. */
type Bridge = [string | number, ...number[]];

/** A fixed row of numbers from 0 to 1, for shuffling. */
const row = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

function draw(metals: Metal[], bridges: Bridge[], seed: number): { doc: Doc; metals: number[] } {
  const doc = new Doc(), next = row(seed * 7919 + 1), shuffled = <T,>(list: T[]): T[] => list.map((x) => ({ x, by: seed ? next() : 0 })).sort((p, q) => p.by - q.by).map((p) => p.x);
  const ids = doc.edit('Draw', () => {
    const at = new Map<string, number>(), lines: [string, string][] = [], add = (key: string, x: number, y: number, what: number | string) => () => { at.set(key, doc.addAtom(x, y, typeof what === 'number' ? what : 6, typeof what === 'number' ? {} : what === 'contracted OAc' ? { label: 'OAc', group: 'OC(=O)C' } : what === 'OAc−' ? { label: 'OAc', charge: -1 } : { label: what }).id); };
    const atoms: (() => void)[] = [];
    metals.forEach(([z, ...held], i) => {
      atoms.push(add(`m${i}`, 60 * i, 20 * (i % 2), z));
      held.forEach((h, k) => { atoms.push(add(`h${i}.${k}`, 60 * i + 14 * Math.cos(2 * k + 1), 20 * (i % 2) + (i % 2 ? 14 : -14) + 9 * Math.sin(2 * k + 1), h)); lines.push([`m${i}`, `h${i}.${k}`]); });
    });
    bridges.forEach(([what, ...on], j) => { atoms.push(add(`b${j}`, 60 * on.reduce((t, m) => t + m, 0) / on.length, 25 * j - 40, what)); for (const m of on) lines.push([`m${m}`, `b${j}`]); });
    for (const make of shuffled(atoms)) make();
    for (const [p, q] of shuffled(lines)) if (seed && next() < 0.5) doc.addBond(at.get(q)!, at.get(p)!); else doc.addBond(at.get(p)!, at.get(q)!);
    return metals.map((_, i) => at.get(`m${i}`)!);
  });
  return { doc, metals: ids };
}
const smiles = async (doc: Doc): Promise<string> => (await structures(doc)).map((s) => s.smiles).join('.');
const pair = (z: number, held: (number | string)[], ...what: (string | number)[]): [Metal[], Bridge[]] => [[[z, ...held], [z, ...held]], what.map((w): Bridge => [w, 0, 1])];

const CASES: [string, Metal[], Bridge[]][] = [
  ['[Me2Al(OAc)]2', ...pair(13, [6, 6], 'OAc', 'OAc')],
  ['[Me2Al]2(OAc)(OMe)', ...pair(13, [6, 6], 'OAc', 'OMe')],
  ['[Me2Al]2(OAc)Cl', ...pair(13, [6, 6], 'OAc', 17)],
  ['[Me2Al]2(OAc)Cl with the Cl typed', ...pair(13, [6, 6], 'OAc', 'Cl')],
  ['[Me2Al]2(OAc)(OH)', ...pair(13, [6, 6], 'OAc', 'OH')],
  ['[Me2Al]2(OAc)(NMe2)', ...pair(13, [6, 6], 'OAc', 'NMe2')],
  ['[Me2Ga]2(OAc)(OMe)', ...pair(31, [6, 6], 'OAc', 'OMe')],
  ['Me2Al(OAc)AlMe2', ...pair(13, [6, 6], 'OAc')],
  ['Me3Al(OAc)Pd', [[13, 6, 6, 6], [46]], [['OAc', 0, 1]]],
  ['Me2Al(OAc)Pd', [[13, 6, 6], [46]], [['OAc', 0, 1]]],
  ['Pd3(OAc)6', [[46], [46], [46]], [['OAc', 0, 1], ['OAc', 0, 1], ['OAc', 1, 2], ['OAc', 1, 2], ['OAc', 2, 0], ['OAc', 2, 0]]],
  ['Pd2(OAc)2', ...pair(46, [], 'OAc', 'OAc')],
  ['Rh2(OAc)4', ...pair(45, [], 'OAc', 'OAc', 'OAc', 'OAc')],
  ['Li2(OAc)2', ...pair(3, [], 'OAc', 'OAc')],
  ['Tl2(OAc)2', ...pair(81, [], 'OAc', 'OAc')],
  ['MeZn(OAc)ZnCl', [[30, 6], [30, 17]], [['OAc', 0, 1]]],
  ['PdCl(OAc)PdMe', [[46, 17], [46, 6]], [['OAc', 0, 1]]],
  ['Cl2Zn(OAc)2Zn', [[30, 17, 17], [30]], [['OAc', 0, 1], ['OAc', 0, 1]]],
  ['[Pd(OAc)Cl]2 with one chloride bridge', ...pair(46, [6], 'OAc', 17)],
  ['a ring of Pd with OAc and O2CPh', [[46], [46], [46]], [['OAc', 0, 1], ['O2CPh', 1, 2], ['OAc', 2, 0]]],
  ['a mixed net of Al, Pd and Zn', [[13, 6, 6], [46, 17], [30]], [['OAc', 0, 1], ['OAc', 0, 2], ['O2CPh', 1, 2]]],
  ['THF on a bridged Al', ...pair(13, [6, 6, 'THF'], 'OAc')],
  ['PPh3 on one bridged Al', [[13, 6, 6, 'PPh3'], [13, 6, 6]], [['OAc', 0, 1]]],
  ['NH3 on [Me2Al(OAc)]2', [[13, 6, 6, 'NH3'], [13, 6, 6]], [['OAc', 0, 1], ['OAc', 0, 1]]],
  ['PPh3 on Pd2(OAc)2', [[46, 6, 'PPh3'], [46, 6, 'PPh3']], [['OAc', 0, 1], ['OAc', 0, 1]]],
  ['Pd3(OAc)6 with its acetates contracted', [[46], [46], [46]], [['contracted OAc', 0, 1], ['contracted OAc', 0, 1], ['contracted OAc', 1, 2], ['contracted OAc', 1, 2], ['contracted OAc', 2, 0], ['contracted OAc', 2, 0]]],
  ['[Me2Al(OAc)]2 with its acetates contracted', ...pair(13, [6, 6], 'contracted OAc', 'contracted OAc')],
  ['Pd2(OAc−)2', ...pair(46, [6], 'OAc−', 'OAc−')],
  ['Zn(OAc)(OMe)ZnCl2', [[30], [30, 17, 17]], [['OAc', 0, 1], ['OMe', 0, 1]]],
  ['Cu4(OMe)4(OAc)4', [[29], [29], [29], [29]], [0, 1, 2, 3].flatMap((i): Bridge[] => [['OAc', i, (i + 1) % 4], ['OMe', i, (i + 1) % 4]])],
  ['Zn4O(OAc)6', [[30], [30], [30], [30]], [[8, 0, 1, 2, 3], ...[[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]].map(([p, q]): Bridge => ['OAc', p, q])]],
  ['[PhPd]2(CN)(OAc)', ...pair(46, ['Ph'], 'CN', 'OAc')],
  ['ClZn(OAc)Al(OAc)Ga', [[30, 17], [13, 6, 6], [31, 6, 6]], [['OAc', 1, 2], ['O2CMe', 2, 0]]],
];

describe('a carboxylate between two metals', () => {
  it.each(CASES)('%s is one structure, whichever line was drawn first', async (_, metals, bridges) => {
    const got = new Set<string>(), states = new Set<string>();
    for (let seed = 0; seed < 12; seed++) {
      const made = draw(metals, bridges, seed);
      got.add(await smiles(made.doc));
      states.add(countElectrons(made.doc, made.metals[0]).map((c) => `${c.symbol}${c.oxidation}/${c.electrons}`).sort().join());
    }
    expect([...got]).toHaveLength(1);
    expect([...states]).toHaveLength(1);
    // (and one that can be written, with no hydrogen given to a metal)
    expect([...got][0]).not.toMatch(/\[(?:Al|Ga|Zn|Pd|Li|Rh|Tl)H/);
    expect([...got][0]).not.toBe('');
  });
  it.each(['OAc', 'O2CMe', 'O2CPh', 'OPiv', 'OCO2Me', 'contracted OAc'])('%s has one metal on each oxygen', async (label) => {
    const got = await smiles(draw([[46], [46]], [[label, 0, 1]], 0).doc);
    expect(got).toMatch(/=\[O\]->\[Pd\]/);
    expect(got).toMatch(/\[O\]\[Pd\]|\[Pd\]\[O\]/);
  });
  // (no source needed: with a charge of its own an acetate gives each metal a pair)
  // (no source needed: a carbene gives its pair and a hydrogen bond is no bond, so each zinc has two bonds and each aluminum three)
  it.each(['a drawn N-heterocyclic carbene on one metal', 'a water hydrogen-bonded to it'])('%s takes no part in the sum', async (what) => {
    for (let seed = 0; seed < 6; seed++) {
      const carbene = what.includes('carbene'), { doc, metals } = draw(...pair(carbene ? 30 : 13, carbene ? [17] : [6, 6], 'OAc', 'OAc'), seed);
      doc.edit('More', () => {
        if (!carbene) { doc.addBond(doc.addAtom(0, 90, 8, { label: 'OH2' }).id, [...doc.atoms.values()].find((a) => a.label === 'OAc')!.id, 1, 'hydrogen'); return; }
        const c = doc.addAtom(-20, 0, 6).id, ring = [doc.addAtom(-30, 10, 7).id, doc.addAtom(-45, 6, 6).id, doc.addAtom(-45, -6, 6).id, doc.addAtom(-30, -10, 7).id];
        doc.addBond(metals[0], c);
        doc.addBond(c, ring[0]); doc.addBond(ring[0], ring[1]); doc.addBond(ring[1], ring[2], 2); doc.addBond(ring[2], ring[3]); doc.addBond(ring[3], c);
        for (const n of [ring[0], ring[3]]) doc.addBond(n, doc.addAtom(-30, n === ring[0] ? 24 : -24, 6).id);
      });
      expect(countElectrons(doc, metals[0]).map((m) => m.oxidation)).toEqual(carbene ? [2, 2] : [3, 3]);
    }
  });
  it('one with a − gives both a pair', async () => {
    const { doc } = draw([[46], [46]], [['O2CMe', 0, 1]], 0);
    doc.edit('Charge', () => doc.updateAtom([...doc.atoms.values()].find((a) => a.label)!.id, { charge: -1 }));
    expect(await smiles(doc)).toBe('CC(=[O]->[Pd])[O-]->[Pd]');
  });
  // (no source needed: each acetate, chloride, methyl and methoxide counts one, shared out over metals that are alike)
  it.each([['Rh2(OAc)4', 'Rh2,Rh2'], ['Pd3(OAc)6', 'Pd2,Pd2,Pd2'], ['Cl2Zn(OAc)2Zn', 'Zn2,Zn2'], ['Zn4O(OAc)6', 'Zn2,Zn2,Zn2,Zn2'], ['Cu4(OMe)4(OAc)4', 'Cu2,Cu2,Cu2,Cu2'], ['Zn(OAc)(OMe)ZnCl2', 'Zn2,Zn2'], ['Pd3(OAc)6 with its acetates contracted', 'Pd2,Pd2,Pd2'], ['[Me2Al]2(OAc)(OMe)', 'Al3,Al3']])('%s leaves its metals in one state', (name, want) => {
    const [, metals, bridges] = CASES.find((c) => c[0] === name)!;
    for (let seed = 0; seed < 8; seed++) { const made = draw(metals, bridges, seed); expect(countElectrons(made.doc, made.metals[0]).map((c) => `${c.symbol}${c.oxidation}`).join()).toBe(want); }
  });
  it.each(['[Me2Al]2(OAc)(OMe)', 'Pd3(OAc)6', 'Pd3(OAc)6 with its acetates contracted', 'Cl2Zn(OAc)2Zn'])('%s is the same after it is saved and opened', async (name) => {
    const [, metals, bridges] = CASES.find((c) => c[0] === name)!, { doc } = draw(metals, bridges, 3), again = readCdxml(writeCdxml(doc)).doc;
    expect(await smiles(again)).toBe(await smiles(doc));
    expect([...again.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
  });
  // (no source needed: pyridine, phosphines and THF give a pair, however they are drawn; pyrrolide counts one, so Pd(OAc)2PdCl(pyrrolide) has two of the same state)
  const ring = (doc: Doc, metal: number, size: 5 | 6, order: number, typed = false): void => {
    const at = Array.from({ length: size }, (_, i) => doc.addAtom(-60 + 14 * Math.cos((2 * Math.PI * i) / size), 14 * Math.sin((2 * Math.PI * i) / size), i ? 6 : 7, !i && typed ? { label: 'N' } : {}).id);
    at.forEach((a, i) => doc.addBond(a, at[(i + 1) % size], order === 1.5 ? 1.5 : size === 6 ? (i % 2 ? 2 : 1) : i % 2 ? 2 : 1));
    doc.addBond(metal, at[0]);
  };
  it.each([['drawn with double bonds', 2, false], ['drawn with a circle', 1.5, false], ['drawn with a circle, its N typed', 1.5, true]] as const)('a pyridine %s gives a pair, and a pyrrolide shares an electron', async (_, order, typed) => {
    for (let seed = 0; seed < 6; seed++) {
      const py = draw([[46], [46, 17, 17]], [['OAc', 0, 1], ['OAc', 0, 1]], seed);
      py.doc.edit('Pyridines', () => { ring(py.doc, py.metals[0], 6, order, typed); ring(py.doc, py.metals[0], 6, order, typed); });
      expect(countElectrons(py.doc, py.metals[0]).map((c) => c.oxidation)).toEqual([2, 2]);
      const al = [order, 2].map((o) => { const made = draw([[13, 6, 6], [13, 6, 6]], [['OAc', 0, 1], ['OAc', 0, 1]], seed); made.doc.edit('Pyridine', () => ring(made.doc, made.metals[0], 6, o, typed)); return made.doc; });
      expect(await smiles(al[0])).toBe(await smiles(al[1]));
      expect(await smiles(al[0])).toMatch(/^CC1=\[O\+\]/);
      const pyrrolide = draw([[46], [46, 17]], [['OAc', 0, 1], ['OAc', 0, 1]], seed);
      pyrrolide.doc.edit('Pyrrolide', () => ring(pyrrolide.doc, pyrrolide.metals[0], 5, order, typed));
      expect(countElectrons(pyrrolide.doc, pyrrolide.metals[0]).map((c) => c.oxidation)).toEqual([2, 2]);
    }
  });
  it('a neutral ligand typed in the metal\'s label takes no part in the sum', () => {
    for (let seed = 0; seed < 6; seed++) for (const [label, z, held, ox] of [['Pd(PPh3)2', 46, [17, 17], 2], ['ZnCl(THF)', 30, [17, 'THF'], 2], ['AlMe2(THF)', 13, [6, 6], 3], ['Pd(PPh3)Cl', 46, [17], 2]] as const) {
      const { doc, metals } = draw([[z], [z, ...held]], [['OAc', 0, 1], ['OAc', 0, 1]], seed);
      doc.edit('Label', () => doc.updateAtom(metals[0], { label }));
      expect(countElectrons(doc, metals[1]).map((c) => c.oxidation), label).toEqual([ox, ox]);
    }
  });
  it('one with a − on aluminum or gallium gives the metal no hydrogen', async () => {
    for (const z of [13, 31, 49]) for (const other of [[z, 6, 6], [46]] as Metal[]) for (let seed = 0; seed < 4; seed++) {
      const got = await smiles(draw([[z, 6, 6], other], [['OAc−', 0, 1]], seed).doc);
      expect(got).not.toBe('');
      expect(got).not.toMatch(/\[(?:Al|Ga|In)H/);
    }
  });
  it.each(['[Me2Al(OAc)]2', 'Pd2(OAc)2', 'Pd2(OAc−)2', 'Me2Al(OAc)Pd', 'ClZn(OAc)Al(OAc)Ga'])('%s is the same after it is saved as MOL, SDF or KET and opened', async (name) => {
    const [, metals, bridges] = CASES.find((c) => c[0] === name)!, { doc } = draw(metals, bridges, 3), want = await smiles(doc);
    const files = { mol: writeMolFile, sdf: writeSdfFile, ket: writeKetFile };
    for (const kind of ['mol', 'sdf', 'ket'] as const) {
      const again = sceneToDoc(readScene(kind, files[kind](doc).text)!, doc.style, null, { fromFile: true }).doc;
      expect([...again.atoms.values()].filter((a) => a.label === 'OAc' || a.label === 'O2CMe'), kind).toHaveLength(bridges.length);
      expect(await smiles(again), kind).toBe(want);
    }
  });
  it('a long chain of them is still written, in good time', async () => {
    const { doc } = draw(Array.from({ length: 151 }, (): Metal => [46]), Array.from({ length: 150 }, (_, i): Bridge => ['OAc', i, i + 1]), 2);
    expect(await smiles(doc)).not.toBe('');
  });
});
