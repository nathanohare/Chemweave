// @vitest-environment jsdom
// Animate Reaction and Map Atoms with aromatic rings drawn with a circle or with dashed bonds: a benzene ring is the same
// ring however its double bonds are drawn, and never a cyclohexane, so a structure that stands beside the reaction goes to
// itself when one side of the arrow has it with a circle and the other with double bonds.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { addMolfile } from '../src/io/chem-formats';
import { circleRings } from '../src/chem/aromatic';
import { mapAtoms } from '../src/morph/atom-map';
import { buildSteps, planOf } from '../src/morph/clip';
import { orderOf, sceneOf } from '../src/morph/scene';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = <T>(f: () => T): T => withMeasure((t, s) => arialWidth(t, s), f);

/** How aromatic rings are drawn: with double bonds, a circle, or dashed second lines. */
type Look = 'double' | 'circle' | 'dashed';
const LOOKS: Look[] = ['double', 'circle', 'dashed'];

function draw(doc: Doc, smiles: string, look: Look, x: number): { ids: number[]; right: number } {
  const m = RDKit.get_mol(smiles);
  m.set_new_coords();
  const ids = addMolfile(doc, m.get_molblock(), 0, 0), own = new Set(ids);
  m.delete();
  const xs = ids.map((id) => doc.atoms.get(id)!.x), ys = ids.map((id) => doc.atoms.get(id)!.y);
  doc.moveAtoms(ids, x - Math.min(...xs), -(Math.min(...ys) + Math.max(...ys)) / 2);
  const bonds = [...doc.bonds.values()].filter((b) => own.has(b.a1)).map((b) => b.id);
  if (look !== 'double' && bonds.length) circleRings(doc, bonds);
  if (look === 'dashed') for (const id of bonds) if (doc.bonds.get(id)!.circle) doc.updateBond(id, { circle: undefined });
  return { ids, right: x + Math.max(...xs) - Math.min(...xs) };
}

/** A step, its structures in a row with '+' signs; where most atoms of each starting material go, as places among the products, and the bonds broken and made. */
function step(from: string[], to: string[], before: Look, after: Look) {
  return arial(() => {
    const doc = new Doc(), bl = doc.style.bondLength, sides: number[][][] = [[], []];
    doc.edit('Draw', () => {
      let x = 0;
      [from, to].forEach((list, side) => {
        list.forEach((s, i) => {
          if (i) doc.addCaption({ x: x - bl * 1.1, y: 4, runs: [{ text: '+' }], justify: 'left' });
          const got = draw(doc, s, side ? after : before, x);
          sides[side].push(got.ids);
          x = got.right + bl * 2;
        });
        if (!side) { doc.addArrow({ tail: { x, y: 0 }, head: { x: x + bl * 4, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }); x += bl * 5.5; }
      });
    });
    const where = (pairs: Map<number, number>) => sides[0].map((ids) => {
      const n = sides[1].map((to) => ids.filter((id) => to.includes(pairs.get(id) ?? -1)).length);
      return n.indexOf(Math.max(...n));
    });
    const r = new Renderer(noCanvas, noCanvas), [s] = buildSteps(doc, planOf(doc), r), m = mapAtoms(doc, r);
    expect(s.error).toBeFalsy();
    const products = new Map(sides[1].flat().filter((id) => m.numbers.has(id)).map((id) => [m.numbers.get(id)!, id]));
    return {
      animated: where(new Map([...s.map.nmap].map(([a, b]) => [Number(a), Number(b)]))),
      mapped: where(new Map(sides[0].flat().map((id) => [id, products.get(m.numbers.get(id)!) ?? -1]))),
      changed: [m.broken.length, m.made.length],
    };
  });
}

const ACID = 'OC(=O)C1CCCCC1', ESTER = 'COC(=O)C1CCCCC1', BENZOATE = 'COC(=O)c1ccccc1';

describe('a structure that stands beside the reaction, its rings drawn one way before and another after', () => {
  // The acid or C=O compound and the alcohol go to the ester or acetal made of them, and the third structure to itself: in an ester
  // the acyl C–O bond breaks and one is made, and in an acetal the C=O bond breaks and two C–O are made (Clayden, Greeves and
  // Warren, Organic Chemistry, 2nd ed., 2012, ch. 10 and 11).
  const cases: [string, string[], string[], number[], number[]][] = [
    ['methyl benzoate beside a cyclohexane ester', [ACID, 'CO', BENZOATE], [ESTER, BENZOATE, 'O'], [0, 0, 1], [1, 1]],
    ['the same, its product drawn first', [ACID, 'CO', BENZOATE], [BENZOATE, ESTER], [1, 1, 0], [1, 1]],
    ['a cyclohexane ester beside methyl benzoate being made', ['OC(=O)c1ccccc1', 'CO', ESTER], [BENZOATE, ESTER, 'O'], [0, 0, 1], [1, 1]],
    ['a fused ring', ['OC(=O)C1CCCC2CCCCC12', 'CO', 'COC(=O)c1cccc2ccccc12'], ['COC(=O)C1CCCC2CCCCC12', 'COC(=O)c1cccc2ccccc12', 'O'], [0, 0, 1], [1, 1]],
    ['a furan', ['OC(=O)C1CCCO1', 'CO', 'COC(=O)c1ccco1'], ['COC(=O)C1CCCO1', 'COC(=O)c1ccco1', 'O'], [0, 0, 1], [1, 1]],
    ['a pyrrole', ['OC(=O)C1CCCN1', 'CO', 'COC(=O)c1ccc[nH]1'], ['COC(=O)C1CCCN1', 'COC(=O)c1ccc[nH]1', 'O'], [0, 0, 1], [1, 1]],
    // (no source needed: structures drawn for the test; which atoms go where is from the chapters above)
    ['an acetal', ['O=CC1CCCCC1', 'OCCO', 'C1COC(O1)c1ccccc1'], ['C1COC(O1)C1CCCCC1', 'C1COC(O1)c1ccccc1', 'O'], [0, 0, 1], [1, 2]],
    ['phenol beside cyclohexanol', ['CC(=O)O', 'Oc1ccccc1', 'OC1CCCCC1'], ['CC(=O)OC1CCCCC1', 'Oc1ccccc1', 'O'], [0, 1, 0], [1, 1]],
  ];
  for (const [name, from, to, goes, changed] of cases) it(name, () => {
    for (const before of LOOKS) for (const after of LOOKS) expect(step(from, to, before, after), `${before} to ${after}`).toEqual({ animated: goes, mapped: goes, changed });
  }, 60000);

  it('keeps toluene and methylcyclohexane apart in Map Atoms', () => {
    // no source needed: neither one reacts
    for (const before of LOOKS) for (const after of LOOKS) expect(step(['Cc1ccccc1', 'CC1CCCCC1'], ['CC1CCCCC1', 'Cc1ccccc1'], before, after).mapped, `${before} to ${after}`).toEqual([1, 0]);
  }, 60000);
});

describe('a ring drawn delocalized', () => {
  const orders = (smiles: string, look: Look) => arial(() => {
    const doc = new Doc();
    doc.edit('Draw', () => { draw(doc, smiles, look, 0); });
    const sc = sceneOf(doc, doc.atoms.keys(), new Renderer(noCanvas, noCanvas));
    return [...sc.bonds.values()].filter((b) => orderOf(sc, b.b, b.e) === 2).length;
  });
  it('counts the double bonds its Kekulé structure has', () => {
    // benzene three, naphthalene five, pyrrole two, 2-pyridone's ring two and its C=O (Clayden, 2nd ed., ch. 7 and 29)
    for (const look of LOOKS) expect(['c1ccccc1', 'c1ccc2ccccc2c1', 'c1cc[nH]c1', 'O=C1C=CC=CN1', 'C1CCCCC1', 'O'].map((s) => orders(s, look)), look).toEqual([3, 5, 2, 3, 0, 0]);
  });
  it('is the same structure as the ring drawn with double bonds across an equivalency sign', () => arial(() => {
    const doc = new Doc(), ids: number[][] = [];
    doc.edit('Draw', () => {
      const sign = (x: number) => { for (const y of [-2, 2]) doc.addShape({ kind: 'line', x1: x, y1: y, x2: x + 10, y2: y } as never); };
      let got = draw(doc, 'OCc1ccccc1', 'circle', 0);
      ids.push(got.ids);
      sign(got.right + 8);
      got = draw(doc, 'OCc1ccccc1', 'double', got.right + 26);
      ids.push(got.ids);
      doc.addArrow({ tail: { x: got.right + 15, y: 0 }, head: { x: got.right + 60, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      ids.push(draw(doc, 'O=Cc1ccccc1', 'double', got.right + 75).ids);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas)), numbers = (k: number) => ids[k].map((id) => m.numbers.get(id)).sort((a, b) => a! - b!);
    // no source needed: benzyl alcohol drawn twice, then oxidized to benzaldehyde, each with the same eight atoms
    expect(numbers(0)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(numbers(1)).toEqual(numbers(0));
    expect(numbers(2)).toEqual(numbers(0));
  }));
});

describe('a group round the reacting atom that the step leaves alone', () => {
  // (where no H is written on a nitrogen of a circle ring, which one has it is the program's choice, by the order of the atoms)
  /** Where each atom goes, as places in the two SMILES. */
  const pairs = (from: string, to: string, before: Look, after: Look) => arial(() => {
    const doc = new Doc();
    let got = { ids: [] as number[], right: 0 }, start: number[] = [];
    doc.edit('Draw', () => {
      const put = (s: string, look: Look, x: number) => {
        got = draw(doc, s, look, x);
        if (look !== 'double') for (const id of got.ids) if (doc.atoms.get(id)!.ringH === 'circle') doc.updateAtom(id, { label: null, ringH: undefined });
      };
      put(from, before, 0);
      start = got.ids;
      const x = got.right + 15;
      doc.addArrow({ tail: { x, y: 0 }, head: { x: x + 60, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
      put(to, after, x + 75);
    });
    const [s] = buildSteps(doc, planOf(doc), new Renderer(noCanvas, noCanvas));
    expect(s.error).toBeFalsy();
    return new Map([...s.map.nmap].map(([a, b]) => [start.indexOf(Number(a)), got.ids.indexOf(Number(b))]));
  });
  it('goes to itself whichever nitrogen of its circle ring is drawn first', () => {
    // An organolithium adds to the C=O of a ketone, whose other groups stay as they are (Clayden, 2nd ed., ch. 9); the pyrazole,
    // joined by the last atom written, is one compound with its tautomer (ch. 29), so either nitrogen may be written with the H.
    // It has the first five places in each SMILES.
    const wrong: string[] = [];
    for (const p of ['n1[nH]ccc1', '[nH]1nccc1']) for (const q of ['n1[nH]ccc1', '[nH]1nccc1', 'c1cn[nH]c1'])
      for (const other of ['c2ccncc2', 'CC']) for (const added of ['c3ccco3', 'c3ccccc3', 'C']) {
        const m = pairs(`${p}C(=O)${other}`, `${q}C(O)(${other})${added}`, 'circle', 'circle');
        if (![0, 1, 2, 3, 4].every((a) => (m.get(a) ?? 9) < 5)) wrong.push(`${p} to ${q}, ${other} + ${added}`);
      }
    expect(wrong).toEqual([]);
  }, 60000);
});
