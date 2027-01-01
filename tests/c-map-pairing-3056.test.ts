// @vitest-environment jsdom
//
// What each pairing takes apart when a reaction is drawn. Every drawing is made here.
//
// (no source needed for the drawings themselves: each is typed as SMILES and drawn by the test)
// An acyl substitution makes and breaks the acyl group's own bond to the oxygen, not the bond on
// the other side of it: the methanol's labeled oxygen ends up in the ester (Roberts and Urey,
// J. Am. Chem. Soc. 1938, 60, 2391), and the same bond breaks when an ester is taken apart again
// (Polanyi and Szabo, Trans. Faraday Soc. 1934, 30, 508). An epoxide opened by an alcohol is
// attacked at a carbon, so a C–O bond of the ring breaks and the alcohol keeps its own oxygen
// (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 15).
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
const Z: Record<string, number> = { C: 6, N: 7, O: 8, Cl: 17, S: 16 };
function run(from: string[], to: string[]) {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let x = 0;
    const draw = (mols: string[]) => mols.map((m, n) => {
      const mol = RDKit.get_mol(m), lines: string[] = mol.get_molblock().split('\n');
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), atoms = lines.slice(4, 4 + na);
      const xs = atoms.map((l) => parseFloat(l.slice(0, 10)) * L / 1.5), ys = atoms.map((l) => parseFloat(l.slice(10, 20)) * L / 1.5), left = Math.min(...xs), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (n) doc.addCaption({ x: x - L * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
      const ids = atoms.map((l, i) => doc.addAtom(x + xs[i] - left, ys[i] - mid, Z[l.slice(31, 34).trim()]).id);
      for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2); }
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
    const A = sceneOf(doc, a.flat(), r), B = sceneOf(doc, b.flat(), r);
    const pairs = resolve({}, A, B).nmap;
    const map = mapAtoms(doc, r, { arrow });
    const zOf = (id: number) => doc.atoms.get(id)?.z;
    const SY: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 16: 'S' };
    /** An atom as C=O, CH2, O and so on: its element, with a note when it is a carbonyl carbon. */
    const kind = (id: number) => {
      const z = zOf(id) ?? 0, nb = [...doc.bonds.values()].filter((bd) => bd.a1 === id || bd.a2 === id);
      const carbonyl = z === 6 && nb.some((bd) => bd.order === 2 && zOf(bd.a1 === id ? bd.a2 : bd.a1) === 8);
      return (SY[z] ?? z) + (carbonyl ? '(=O)' : '');
    };
    // bonds broken by each pairing, as element pairs
    const bondsOf = (ids: number[]) => [...doc.bonds.values()].filter((bd) => ids.includes(bd.a1) && ids.includes(bd.a2));
    const mapPartner = (id: number) => b.flat().find((x) => map.numbers.get(x) === map.numbers.get(id));
    const animPartner = (id: number) => Number(pairs.get(String(id)) ?? -1);
    const brokenBy = (partner: (id: number) => number | undefined) => bondsOf(a.flat()).filter((bd) => {
      const p = partner(bd.a1), q = partner(bd.a2);
      return p !== undefined && q !== undefined && p > 0 && q > 0 && ![...doc.bonds.values()].some((o) => (o.a1 === p && o.a2 === q) || (o.a1 === q && o.a2 === p));
    }).map((bd) => `${kind(bd.a1)}-${kind(bd.a2)}`).sort();
    return { animate: brokenBy(animPartner), map: brokenBy(mapPartner), paired: pairs.size, atoms: a.flat().length };
  });
}
describe('a step drawn with the atoms of both sides', () => {
  it('opens an epoxide at a carbon, in Animate Reaction as in Map Atoms', () => {
    // (no source needed: drawn input; which bond breaks is Clayden, Greeves and Warren, ch. 15, above)
    // 2-methoxyethanol from ethylene oxide and methanol
    const got = run(['C1CO1', 'CO'], ['OCCOC']);
    expect([got.animate, got.map]).toEqual([['C-O'], ['C-O']]);
    expect(got.paired).toBe(got.atoms);
    // 1-ethoxy-2-methylpropan-2-ol from 2,2-dimethyloxirane and ethanol, which was right before
    expect(run(['CC1(C)CO1', 'CCO'], ['CCOCC(C)(C)O']).animate).toEqual(['C-O']);
  });

  it('takes a diester apart at both of its acyl groups', () => {
    // (no source needed: drawn input; which bond breaks is Roberts and Urey, and Polanyi and Szabo, above)
    // dimethyl malonate and two waters giving malonic acid and two methanols
    expect(run(['COC(=O)CC(=O)OC', 'O', 'O'], ['OC(=O)CC(=O)O', 'CO', 'CO']).map).toEqual(['C(=O)-O', 'O-C(=O)']);
    // lactide and two methanols giving two methyl lactates
    expect(run(['CC1OC(=O)C(C)OC1=O', 'CO', 'CO'], ['CC(O)C(=O)OC', 'CC(O)C(=O)OC']).map).toEqual(['O-C(=O)', 'O-C(=O)']);
  });

  it('gives back glycerol from a triglyceride and three methanols, with no C–C bond broken', () => {
    // (no source needed: drawn input; which bond breaks is Roberts and Urey, and Polanyi and Szabo, above)
    // tripropanoylglycerol with three methanols: three methyl propanoates and glycerol
    expect(run(['CCC(=O)OCC(OC(=O)CC)COC(=O)CC', 'CO', 'CO', 'CO'], ['CCC(=O)OC', 'CCC(=O)OC', 'CCC(=O)OC', 'OCC(O)CO']).map)
      .toEqual(['C(=O)-O', 'O-C(=O)', 'O-C(=O)']);
  });

  it('still pairs every atom of a step that does take a C–C bond apart', () => {
    // (no source needed: drawn input; a metathesis exchanges the ends of two double bonds and a
    // pinacol rearrangement moves a carbon, Clayden, Greeves and Warren, 2nd ed., chs. 36 and 37)
    const meta = run(['C=CCCC', 'CC=CC'], ['CC=CCCC', 'C=CC']);
    expect([meta.animate, meta.paired === meta.atoms]).toEqual([['C-C'], true]);
    const pinacol = run(['CC(C)(O)C(C)(C)O'], ['CC(=O)C(C)(C)C', 'O']);
    expect([pinacol.animate, pinacol.paired === pinacol.atoms]).toEqual([['C-C', 'C-O'], true]);
  });
});
