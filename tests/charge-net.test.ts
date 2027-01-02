import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PartialChargeNet, type HeavyGraphInput } from '../src/chem/charge/charge-net';
import { chargeGraph } from '../src/chem/charge/charge-graph';
import type { NamerAtom, NamerGraph } from '../src/chem/namer-graph';
import { chargeRows, chargeText, drawnCharges, ERROR_WIDEN, molecules } from '../src/ui/charge-panel';

const buf = readFileSync('public/charges/charge-net-compact.dat');
const net = new PartialChargeNet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

const atom = (el: string, h = 0, q = 0): NamerAtom => ({ el, q, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
const bond = (u: number, v: number, o = 1) => ({ u, v, o, ez: null, ring: false });

// Acetic acid, CH3-C(=O)-OH, with the acid hydrogen drawn as an atom of its own
const acetic: NamerGraph = {
  atoms: [atom('C', 3), atom('C'), atom('O'), atom('O'), atom('H')],
  bonds: [bond(0, 1), bond(1, 2, 2), bond(1, 3), bond(3, 4)],
};

describe('partial charge input', () => {
  it('counts a drawn hydrogen on its atom and leaves it out of the graph', () => {
    const { graph, atomOf } = chargeGraph(acetic);
    expect(graph.z).toEqual([6, 6, 8, 8]);
    expect(graph.h).toEqual([3, 0, 0, 1]);
    expect(graph.edges).toEqual([[0, 1], [1, 2], [1, 3]]);
    expect(graph.bo).toEqual([1, 2, 1]);
    expect(atomOf).toEqual([0, 1, 2, 3]);
  });
  it('adds a charge drawn on a hydrogen to its atom', () => {
    const g: NamerGraph = { atoms: [atom('N', 3), atom('H', 0, 1)], bonds: [bond(0, 1)] };
    expect(chargeGraph(g).graph.q).toEqual([1]);
    expect(chargeGraph(g).graph.h).toEqual([4]);
  });
});

describe('partial charge network', () => {
  const sum = (g: HeavyGraphInput) => net.predictDrawing(g).atoms.reduce((t, a) => t + a.qUnit, 0);
  it('shares out exactly the drawn total charge', () => {
    // acetate, CH3CO2⁻: -1; ammonium, NH4⁺: +1; acetic acid: 0
    expect(sum({ z: [6, 6, 8, 8], h: [3, 0, 0, 0], q: [0, 0, 0, -1], edges: [[0, 1], [1, 2], [1, 3]], bo: [1, 2, 1] })).toBeCloseTo(-1, 4);
    expect(sum({ z: [7], h: [4], q: [1], edges: [], bo: [] })).toBeCloseTo(1, 4);
    expect(sum(chargeGraph(acetic).graph)).toBeCloseTo(0, 4);
  });
  it('gives the carbonyl carbon a positive and its oxygen a negative charge', () => {
    // the C=O bond is polarized C δ+, O δ− (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 6)
    const [, c, o] = net.predictDrawing(chargeGraph(acetic).graph).atoms;
    expect(c.qDisplay).toBeGreaterThan(0.2);
    expect(o.qDisplay).toBeLessThan(-0.2);
  });
  it('leaves out a structure with an element it does not cover', () => {
    // tetramethyltin
    const r = net.predictDrawing({ z: [50, 6, 6, 6, 6], h: [0, 3, 3, 3, 3], q: [0, 0, 0, 0, 0], edges: [[0, 1], [0, 2], [0, 3], [0, 4]], bo: [1, 1, 1, 1] });
    expect(r.unsupportedAtoms.length).toBe(5);
    expect(r.atoms.every((a) => !a.supported && Number.isNaN(a.qDisplay))).toBe(true);
  });
});

describe('partial charge list', () => {
  it('numbers atoms within their element, follows the drawing, and widens the error', () => {
    const { graph, atomOf } = chargeGraph(acetic);
    const res = net.predictDrawing(graph);
    const rows = chargeRows(acetic, res, atomOf, { map: [10, 11, 12, 13, -1] }, 'carbon');
    expect(rows.map((r) => r.label)).toEqual(['C1', 'C2', 'O1', 'O2']);
    expect(rows.map((r) => r.id)).toEqual([10, 11, 12, 13]);
    expect(rows[2].err).toBeCloseTo(ERROR_WIDEN * res.atoms[2].errorBar, 10);
    // Hydrogens Added: the OH oxygen's charge has its hydrogen's added in
    const added = chargeRows(acetic, res, atomOf, { map: [10, 11, 12, 13, -1] }, 'added');
    expect(added[3].q).toBeCloseTo(res.atoms[3].qUnit, 10);
    expect(Number.isNaN(added[3].err)).toBe(true);
    // Atoms Alone: the bare atom's charge, with no ± (the range was measured for the default only)
    const alone = chargeRows(acetic, res, atomOf, { map: [10, 11, 12, 13, -1] }, 'alone');
    expect(alone[0].q).toBeCloseTo(res.atoms[0].qBare, 10);
  });
  it('puts a whole label group\'s charge on the label', () => {
    // the COOH of acetic acid drawn as one label: its three heavy atoms share the owner 20
    const { graph, atomOf } = chargeGraph(acetic);
    const res = net.predictDrawing(graph);
    const rows = chargeRows(acetic, res, atomOf, { map: [10, -1, -1, -1, -1], owners: [10, 20, 20, 20, 20] }, 'carbon');
    const rowAtoms = rows.map((_, k) => k);
    const on = drawnCharges(rows, res, rowAtoms);
    expect(on.get(10)).toBeCloseTo(rows[0].q, 10);
    expect(on.get(20)).toBeCloseTo(res.atoms[1].qUnit + res.atoms[2].qUnit + res.atoms[3].qUnit, 10);
    // the molecule is neutral, so the methyl and the COOH label balance
    expect(on.get(10)! + on.get(20)!).toBeCloseTo(0, 3);
  });
  it('counts separate molecules, and not a salt\'s lone ion', () => {
    // acetic acid is one; methanol beside water is two; sodium chloride's Na⁺ is a lone ion, beside methanol
    const one = chargeGraph(acetic);
    expect(molecules(acetic, net.predictDrawing(one.graph), one.atomOf)).toBe(1);
    const two: NamerGraph = { atoms: [atom('C', 3), atom('O', 1), atom('O', 2)], bonds: [bond(0, 1)] };
    const t = chargeGraph(two);
    expect(molecules(two, net.predictDrawing(t.graph), t.atomOf)).toBe(2);
    const salt: NamerGraph = { atoms: [atom('C', 3), atom('O', 1), atom('Na', 0, 1), atom('Cl', 0, -1)], bonds: [bond(0, 1)] };
    const u = chargeGraph(salt), r = net.predictDrawing(u.graph);
    expect(r.atoms.filter((a) => a.isSpectatorIon).length).toBe(2);
    expect(molecules(salt, r, u.atomOf)).toBe(1);
  });
  it('writes a sign and a real minus', () => {
    expect(chargeText(0.123)).toBe('+0.12');
    expect(chargeText(-0.5)).toBe('−0.50');
    expect(chargeText(0.001)).toBe('0.00');
  });
});
