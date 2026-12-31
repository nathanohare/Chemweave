// @vitest-environment jsdom
// A carboxylate typed as a label between two metals: one metal on each oxygen, whichever line was drawn first, in a saved structure and in Electron Count.
// no source needed: each compound is compared with itself drawn in another order; an aluminum has three bonds of its own and a pair for the fourth.
import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

/** A metal: its element, and what it holds besides the bridges (an element or a label, each by a plain line). */
type Metal = [number, ...(number | string)[]];
/** A bridge: a label or an element between two metals of the list. */
type Bridge = [string | number, number, number];

/** A fixed row of numbers from 0 to 1, for shuffling. */
const row = (seed: number) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

function draw(metals: Metal[], bridges: Bridge[], seed: number): { doc: Doc; metals: number[] } {
  const doc = new Doc(), next = row(seed * 7919 + 1), shuffled = <T,>(list: T[]): T[] => list.map((x) => ({ x, by: seed ? next() : 0 })).sort((p, q) => p.by - q.by).map((p) => p.x);
  const ids = doc.edit('Draw', () => {
    const at = new Map<string, number>(), lines: [string, string][] = [], add = (key: string, x: number, y: number, what: number | string) => () => { at.set(key, doc.addAtom(x, y, typeof what === 'number' ? what : 6, typeof what === 'number' ? {} : { label: what }).id); };
    const atoms: (() => void)[] = [];
    metals.forEach(([z, ...held], i) => {
      atoms.push(add(`m${i}`, 60 * i, 20 * (i % 2), z));
      held.forEach((h, k) => { atoms.push(add(`h${i}.${k}`, 60 * i + 14 * Math.cos(2 * k + 1), 20 * (i % 2) + (i % 2 ? 14 : -14) + 9 * Math.sin(2 * k + 1), h)); lines.push([`m${i}`, `h${i}.${k}`]); });
    });
    bridges.forEach(([what, p, q], j) => { atoms.push(add(`b${j}`, 30 * (p + q), 25 * j - 40, what)); lines.push([`m${p}`, `b${j}`], [`m${q}`, `b${j}`]); });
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
  it.each(['OAc', 'O2CMe', 'O2CPh', 'OPiv', 'OCO2Me'])('%s has one metal on each oxygen', async (label) => {
    const got = await smiles(draw([[46], [46]], [[label, 0, 1]], 0).doc);
    expect(got).toMatch(/=\[O\]->\[Pd\]/);
    expect(got).toMatch(/\[O\]\[Pd\]|\[Pd\]\[O\]/);
  });
  // (no source needed: with a charge of its own an acetate gives each metal a pair)
  it('one with a − gives both a pair', async () => {
    const { doc } = draw([[46], [46]], [['O2CMe', 0, 1]], 0);
    doc.edit('Charge', () => doc.updateAtom([...doc.atoms.values()].find((a) => a.label)!.id, { charge: -1 }));
    expect(await smiles(doc)).toBe('CC(=[O]->[Pd])[O-]->[Pd]');
  });
  // (no source needed: each acetate, chloride, methyl and methoxide counts one, shared out over metals that are alike)
  it.each([['Rh2(OAc)4', 'Rh2,Rh2'], ['Pd3(OAc)6', 'Pd2,Pd2,Pd2'], ['Cl2Zn(OAc)2Zn', 'Zn2,Zn2'], ['[Me2Al]2(OAc)(OMe)', 'Al3,Al3']])('%s leaves its metals in one state', (name, want) => {
    const [, metals, bridges] = CASES.find((c) => c[0] === name)!;
    for (let seed = 0; seed < 8; seed++) { const made = draw(metals, bridges, seed); expect(countElectrons(made.doc, made.metals[0]).map((c) => `${c.symbol}${c.oxidation}`).join()).toBe(want); }
  });
  it.each(['[Me2Al]2(OAc)(OMe)', 'Pd3(OAc)6', 'Cl2Zn(OAc)2Zn'])('%s is the same after it is saved and opened', async (name) => {
    const [, metals, bridges] = CASES.find((c) => c[0] === name)!, { doc } = draw(metals, bridges, 3), again = readCdxml(writeCdxml(doc)).doc;
    expect(await smiles(again)).toBe(await smiles(doc));
    expect([...again.bonds.values()].every((b) => b.display === 'solid')).toBe(true);
  });
  it('a long chain of them is still written, in good time', async () => {
    const { doc } = draw(Array.from({ length: 151 }, (): Metal => [46]), Array.from({ length: 150 }, (_, i): Bridge => ['OAc', i, i + 1]), 2);
    expect(await smiles(doc)).not.toBe('');
  });
});
