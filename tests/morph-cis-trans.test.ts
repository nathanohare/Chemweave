// @vitest-environment jsdom
//
// Animate Reaction and Map Atoms where the cis and trans isomers of a reactant are both drawn: the isomer that is used up is
// the one whose double bond the product (or the group that leaves) has. Every drawing is made here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { mapAtoms } from '../src/morph/atom-map';
import { resolve } from '../src/morph/mapping';
import { sceneOf } from '../src/morph/scene';

/* eslint-disable @typescript-eslint/no-explicit-any */
let RDKit: any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

const Z: Record<string, number> = { C: 6, N: 7, O: 8, Cl: 17, B: 5, Br: 35 };
/** A molecule: its SMILES, and whether its benzene ring is drawn with the double bonds in the other places. */
type Mol = string | { smiles: string; other: true };

/** Which molecules of `to` the atoms of each molecule of `from` go to, in Animate Reaction and in Map Atoms. Each side is a row, left to right, with + signs. */
function goes(from: Mol[], to: Mol[]): { animate: number[][]; map: number[][] } {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let x = 0;
    const draw = (mols: Mol[]) => mols.map((m, n) => {
      const mol = RDKit.get_mol(typeof m === 'string' ? m : m.smiles), lines: string[] = mol.get_molblock().split('\n'), ring = new Set<number>();
      if (typeof m !== 'string') { const q = RDKit.get_qmol('c1ccccc1'); for (const b of JSON.parse(mol.get_substruct_match(q)).bonds) ring.add(b); q.delete(); }
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), atoms = lines.slice(4, 4 + na);
      const xs = atoms.map((l) => parseFloat(l.slice(0, 10)) * L / 1.5), ys = atoms.map((l) => parseFloat(l.slice(10, 20)) * L / 1.5), left = Math.min(...xs), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (n) doc.addCaption({ x: x - L * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const ids = atoms.map((l, i) => doc.addAtom(x + xs[i] - left, ys[i] - mid, Z[l.slice(31, 34).trim()]).id);
      for (let i = 0; i < nb; i++) {
        const l = lines[4 + na + i], order = parseInt(l.slice(6, 9));
        doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], (ring.has(i) ? 3 - order : order) as 1 | 2);
      }
      x += Math.max(...xs) - left + L * 2;
      return ids;
    });
    let a: number[][] = [], b: number[][] = [], arrow = 0;
    doc.edit('Draw', () => {
      a = draw(from);
      arrow = doc.addArrow({ tail: { x, y: 0 }, head: { x: x + L * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
      x += L * 5.5;
      b = draw(to);
    });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const pairs = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap;
    const map = mapAtoms(doc, r, { arrow });
    expect([map.steps, map.errors, map.step?.from.length, map.step?.to.length]).toEqual([1, [], a.flat().length, b.flat().length]);
    const where = (partner: (id: number) => number | undefined) => a.map((ids) => [...new Set(ids.map((id) => b.findIndex((m) => m.includes(partner(id) ?? -1))))].sort());
    return { animate: where((id) => Number(pairs.get(String(id)) ?? -1)), map: where((id) => b.flat().find((x) => map.numbers.get(x) === map.numbers.get(id))) };
  });
}

const orders = <T>(l: T[]): T[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((o) => [x, ...o])));
/** Checks, however the molecules on both sides are ordered, that each of `pairs` goes to its product and nowhere else (-1: an atom that isn't drawn after the arrow). */
function always(from: Mol[], to: Mol[], pairs: [Mol, Mol[], left?: -1][]): void {
  for (const f of orders(from)) for (const t of orders(to)) {
    const got = goes(f, t);
    for (const [m, into, left] of pairs) {
      const want = [...(left ? [left] : []), ...into.map((x) => t.indexOf(x))].sort();
      for (const how of ['animate', 'map'] as const) expect(got[how][f.indexOf(m)], `${how}: ${JSON.stringify(m)} in ${JSON.stringify(f)} > ${JSON.stringify(t)}`).toEqual(want);
    }
  }
}

// (no source needed: drawn input, /C=C/ trans and /C=C\ cis. The C=O oxygen leaves as water and the double bond takes no part,
// Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 11)
describe('an acetal made from one of two isomers', () => {
  const E = 'C/C=C/C=O', CIS = 'C/C=C\\C=O', GLYCOL = 'OCCO', E_ACETAL = 'C/C=C/C1OCCO1', Z_ACETAL = 'C/C=C\\C1OCCO1';
  it('takes the isomer that the product is', () => {
    always([E, CIS, GLYCOL], [E_ACETAL, CIS], [[E, [E_ACETAL], -1], [CIS, [CIS]], [GLYCOL, [E_ACETAL]]]);
    always([E, CIS, GLYCOL], [Z_ACETAL, E], [[CIS, [Z_ACETAL], -1], [E, [E]], [GLYCOL, [Z_ACETAL]]]);
  });
  it('takes it too where the other isn\'t drawn after the arrow, or both are', () => {
    always([E, CIS, GLYCOL], [E_ACETAL, 'O'], [[E, [E_ACETAL, 'O']]]);
    // (an excess of the trans one drawn on both sides: Map Atoms, which goes by the bonds kept, may leave it whole instead)
    for (const f of orders([E, CIS, GLYCOL])) for (const t of orders([E_ACETAL, CIS, E])) {
      const { animate, map } = goes(f, t);
      expect(animate[f.indexOf(E)], `${f} > ${t}`).toContain(t.indexOf(E_ACETAL));
      for (const how of [animate, map]) expect(how[f.indexOf(CIS)], `${f} > ${t}`).toEqual([t.indexOf(CIS)]);
    }
  });
  it('makes the isomer it is, with the other acetal there from the start', () => {
    always([E, Z_ACETAL, GLYCOL], [E_ACETAL, Z_ACETAL], [[E, [E_ACETAL], -1], [Z_ACETAL, [Z_ACETAL]]]);
  });
  it('takes the trans one of two alcohols', () => {
    const T = 'C/C=C/CO', C = 'C/C=C\\CO', KETAL = 'C/C=C/COC(C)OC/C=C/C';
    const got = goes(['CC=O', C, T, 'C/C=C/CO'], [KETAL, C]);
    for (const how of [got.animate, got.map]) expect(how.slice(1)).toEqual([[1], [0], [0]]);
  });
  it('goes by the double bond that is cis or trans, not by how a benzene ring is drawn', () => {
    const TOLYL = { smiles: 'Cc1ccccc1/C=C/C=O', other: true } as const, C = 'Cc1ccccc1/C=C\\C=O', P = 'Cc1ccccc1/C=C/C1OCCO1';
    always([TOLYL, C, GLYCOL], [P, C], [[TOLYL, [P], -1], [C, [C]]]);
  });
  it('tells a double bond in another place apart', () => {
    const TWO = 'CC/C=C/C=O', THREE = 'C/C=C/CC=O', P = 'CC/C=C/C1OCCO1';
    always([TWO, THREE, GLYCOL], [P, THREE], [[TWO, [P], -1], [THREE, [THREE]]]);
  });
  it('still finds the step among very many', () => {
    const many = Array.from({ length: 30 }, () => CIS);
    const got = goes([...many, E, GLYCOL], [E_ACETAL, ...many]).animate;
    expect(got.slice(30)).toEqual([[-1, 0], [0]]);
    expect(got.slice(0, 30).map((x) => x.length)).toEqual(many.map(() => 1));
  });
});

// (no source needed: drawn input; the acyl group's own bond breaks and the alcohol stays whole, the same book, ch. 10)
describe('an ester made or taken apart where two isomers are drawn', () => {
  it('takes the acid chloride or the alcohol that the ester has', () => {
    const E = 'C/C=C/C(=O)Cl', C = 'C/C=C\\C(=O)Cl', P = 'C/C=C/C(=O)OC';
    always([E, C, 'CO'], [P, C], [[E, [P], -1], [C, [C]]]);
    const T = 'C/C=C/CO', CA = 'C/C=C\\CO', Q = 'C/C=C/COC(C)=O';
    always([T, CA, 'CC(=O)Cl'], [Q, CA], [[T, [Q]], [CA, [CA]]]);
  });
  const TE = 'C/C=C/COC(C)=O', CE = 'C/C=C\\COC(C)=O', T = 'C/C=C/CO', C = 'C/C=C\\CO', P = 'CC(=O)OC';
  it('takes the ester whose alcohol leaves', () => {
    always([TE, CE, 'CO'], [P, T, CE], [[TE, [P, T]], [CE, [CE]]]);
    // (with one of them not drawn after the arrow, Animate Reaction only: Map Atoms goes by the bonds kept there)
    for (const f of orders([TE, CE, 'CO'])) for (const left of [CE, T]) for (const t of orders([P, left])) {
      const got = goes(f, t).animate;
      expect(got[f.indexOf(TE)], `${f} > ${t}`).toContain(t.indexOf(P));
      if (left === CE) expect(got[f.indexOf(CE)], `${f} > ${t}`).toEqual([t.indexOf(CE)]);
      else expect(got[f.indexOf(TE)], `${f} > ${t}`).toContain(t.indexOf(T));
    }
  });
  it('sends the group that leaves to its own isomer', () => {
    always([TE, 'CO'], [P, T, C], [[TE, [P, T]]]);
    always([CE, 'CO'], [P, T, C], [[CE, [P, C]]]);
  });
  it('does not take an alcohol that was there from the start for the one that leaves', () => {
    const AMIDE = 'CC(=O)NC', N = 'CN';
    // (each reactant first and last, not every order: four molecules in every order take minutes)
    for (const f of [[TE, CE, N, C], [CE, TE, N, C], [C, N, CE, TE], [N, TE, C, CE]]) {
      for (const t of orders([AMIDE, CE, C])) {
        const got = goes(f, t);
        for (const how of [got.animate, got.map]) expect([TE, CE, C].map((m) => how[f.indexOf(m)].filter((x) => x >= 0)), `${f} > ${t}`).toEqual([[t.indexOf(AMIDE)], [t.indexOf(CE)], [t.indexOf(C)]]);
      }
      // (with the one that leaves drawn too)
      const t = [AMIDE, CE, C, T], got = goes(f, t);
      for (const how of [got.animate, got.map]) expect([TE, CE, C].map((m) => how[f.indexOf(m)]), `${f} > ${t}`).toEqual([[0, 3], [1], [2]]);
    }
  });
});

// (no source needed: drawn input, in which the C=C takes no part)
describe('any other reaction where two isomers are drawn', () => {
  const E = 'C/C=C/C=O', CIS = 'C/C=C\\C=O';
  it('takes the isomer that the imine is', () => {
    const EI = 'C/C=C/C=NC', ZI = 'C/C=C\\C=NC';
    always([E, CIS, 'CN'], [EI, CIS], [[E, [EI], -1], [CIS, [CIS]], ['CN', [EI]]]);
    always([E, CIS, 'CN'], [ZI, E], [[CIS, [ZI], -1], [E, [E]], ['CN', [ZI]]]);
    // (both react, or the other isomer of the product was there)
    always([E, CIS], [EI, ZI], [[E, [EI], -1], [CIS, [ZI], -1]]);
    always([E, ZI, 'CN'], [EI, ZI], [[E, [EI], -1], [ZI, [ZI]]]);
  });
  it('takes the isomer that the alcohol is', () => {
    const T = 'C/C=C/CO', C = 'C/C=C\\CO';
    always([E, CIS], [T, CIS], [[E, [T]], [CIS, [CIS]]]);
    always([E, CIS], [C, E], [[CIS, [C]], [E, [E]]]);
    always([E, CIS], [T, C], [[E, [T]], [CIS, [C]]]);
    always([E, CIS], [T], [[E, [T]]]);
  });
  it('takes the one left out where the double bond itself reacts', () => {
    always([E, CIS], ['CCCC=O', CIS], [[E, ['CCCC=O']], [CIS, [CIS]]]);
  });
  it('goes by the group that takes the place of a halogen', () => {
    const EB = 'C/C=C/Br', ZB = 'C/C=C\\Br', EP = 'C/C=C/c1ccccc1', ZP = 'C/C=C\\c1ccccc1', B = 'OB(O)c1ccccc1';
    always([EB, ZB, B], [EP, ZB], [[EB, [EP], -1], [ZB, [ZB]]]);
    always([EB, ZB, B], [EP], [[EB, [EP], -1]]);
    always([EB, ZB, B], [ZP], [[ZB, [ZP], -1]]);
  });
  it('still finds it among many', () => {
    const many = Array.from({ length: 20 }, () => CIS), got = goes([...many, E], ['C/C=C/CO', ...many]);
    for (const how of [got.animate, got.map]) expect(how[20]).toEqual([0]);
  });
});
