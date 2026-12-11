// @vitest-environment jsdom
// Map Atoms and the Animate Reaction pairing keep isotopes and group labels apart: an ¹⁸O is never
// paired with a plain oxygen, D never with H, and a label that stands for a group (Ph, Boc) never
// with another group, nor with a carbon of the skeleton while the atom it stands for is drawn there;
// but a group still pairs with another way of writing it (TMS and SiMe3), with its drawn-out form,
// and a label written with its own atom (OMe, N3) with that atom drawn plainly.
import { describe, it, expect } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { chemMap, mapAtoms } from '../src/morph/atom-map';
import { kindOf } from '../src/morph/kind';
import { turnPairs } from '../src/morph/turn';
import { addNicknames } from '../src/chem/labels';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
const L = 14.4;
const W = L * 0.866;

type Spec = [x: number, y: number, z: number, extra?: Partial<Atom>];
/** Atoms at these points (z and anything else given) and bonds between them, by index. */
function mol(doc: Doc, atoms: Spec[], bonds: [number, number, number?][]): number[] {
  const ids = atoms.map(([x, y, z, extra]) => doc.addAtom(x, y, z, (extra ?? {}) as never).id);
  for (const [i, j, o] of bonds) doc.addBond(ids[i], ids[j], o ?? 1);
  return ids;
}
const arrowTo = (doc: Doc, x1: number, x2: number, y: number) => doc.addArrow({ tail: { x: x1, y }, head: { x: x2, y }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
/** A reaction: the starting material, an arrow, and the products, each a list of atoms and bonds. */
type Mol = [Spec[], [number, number, number?][]];
/** A reaction: starting materials (left of `arrowAt`), an arrow, and the products (40 further right). */
function reaction(left: Mol | Mol[], right: Mol[], arrowAt = 60) {
  const doc = new Doc();
  const sms: number[][] = [];
  const products: number[][] = [];
  // (one starting material: its first atom's x is a number)
  const lefts = typeof (left as Mol)[0][0]?.[0] === 'number' ? [left as Mol] : (left as Mol[]);
  doc.edit('Build', () => {
    for (const p of lefts) sms.push(mol(doc, ...p));
    for (const p of right) products.push(mol(doc, ...p));
    arrowTo(doc, arrowAt, arrowAt + 40, 100);
  });
  return { doc, sm: sms[0], sms, products, map: mapAtoms(doc, new Renderer(noCanvas, noCanvas)) };
}
/** Bromoethane, CH3–CH2–Br, drawn from x. */
const bromoethane = (x: number): Mol => [[[x, 100, 6], [x + W, 100 - L / 2, 6], [x + 2 * W, 100, 35]], [[0, 1], [1, 2]]];

describe('isotopes in Map Atoms and Animate Reaction', () => {
  // Ester hydrolysis goes by acyl–oxygen cleavage: with the alkoxy oxygen of the ester labeled with
  // ¹⁸O, the label ends up in the alcohol, not in the acid (J. Am. Chem. Soc. 1951,
  // 73, 1626; Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 10).
  // Methyl acetate, its methoxy carbon written as Me, → acetic acid + methanol, the acid drawn
  // where the ester was, so its OH sits on the ¹⁸O's place.
  function hydrolysis() {
    const doc = new Doc();
    let sm: number[] = [], acid: number[] = [], meoh: number[] = [];
    doc.edit('Build', () => {
      // CH3–C(=O)–¹⁸O–Me
      sm = mol(doc, [[0, 100, 6], [W, 100 - L / 2, 6], [W, 100 - 1.5 * L, 8], [2 * W, 100, 8, { isotope: 18 }], [3 * W, 100 - L / 2, 6, { label: 'Me' }]],
        [[0, 1], [1, 2, 2], [1, 3], [3, 4]]);
      arrowTo(doc, 60, 100, 100);
      // CH3–C(=O)–OH, the OH oxygen from water
      acid = mol(doc, [[120, 100, 6], [120 + W, 100 - L / 2, 6], [120 + W, 100 - 1.5 * L, 8], [120 + 2 * W, 100, 8]], [[0, 1], [1, 2, 2], [1, 3]]);
      // H3C–¹⁸OH
      meoh = mol(doc, [[165, 100, 6], [165 + W, 100 - L / 2, 8, { isotope: 18 }]], [[0, 1]]);
    });
    return { doc, sm, acid, meoh };
  }

  it('Animate Reaction does not pair the ester\'s ¹⁸O with the plain oxygen drawn where it was', arial(() => {
    const { doc, sm, acid, meoh } = hydrolysis();
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, sm, r), B = sceneOf(doc, [...acid, ...meoh], r);
    const { nmap } = resolve({}, A, B);
    // (the animation pairs by where atoms sit: the methanol's ¹⁸O is too far off to be paired by
    // position, so the ¹⁸O fades out and in; it never becomes the acid's oxygen)
    expect([undefined, String(meoh[1])]).toContain(nmap.get(String(sm[3])));
    expect(nmap.get(String(sm[1]))).toBe(String(acid[1]));
    // and nothing is paired with an atom of another isotope
    for (const [a, b] of nmap) expect(doc.atoms.get(Number(a))!.isotope).toBe(doc.atoms.get(Number(b))!.isotope);
  }));

  it('Animate Reaction keeps a chain the right way round when its end oxygen is ¹⁸O on one side only', arial(() => {
    // propan-1-ol drawn twice, the second without the label: the carbons pair in place, not end for end
    for (const [z, iso] of [[8, 18], [17, 37]]) {
      const doc = new Doc();
      let a: number[] = [], b: number[] = [];
      doc.edit('Build', () => {
        a = mol(doc, [[0, 100, 6], [W, 100 - L / 2, 6], [2 * W, 100, z, { isotope: iso }]], [[0, 1], [1, 2]]);
        b = mol(doc, [[200, 100, 6], [200 + W, 100 - L / 2, 6], [200 + 2 * W, 100, z]], [[0, 1], [1, 2]]);
      });
      const r = new Renderer(noCanvas, noCanvas);
      const { nmap } = resolve({}, sceneOf(doc, a, r), sceneOf(doc, b, r));
      expect(nmap.get(String(a[0]))).toBe(String(b[0]));
      expect(nmap.get(String(a[1]))).toBe(String(b[1]));
      expect(nmap.has(String(a[2]))).toBe(false);
    }
  }));

  it('Map Atoms gives the ¹⁸O and the methyl the numbers of the methanol\'s', arial(() => {
    const { doc, sm, acid, meoh } = hydrolysis();
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(m.numbers.get(meoh[1])).toBe(m.numbers.get(sm[3]));
    // (Me is one carbon: it is the methanol's carbon)
    expect(m.numbers.get(meoh[0])).toBe(m.numbers.get(sm[4]));
    // the acid's OH oxygen came from water, which is not drawn
    expect(m.numbers.has(acid[3])).toBe(false);
    expect(m.numbers.get(acid[1])).toBe(m.numbers.get(sm[1]));
  }));
});

describe('what an atom is, for Map Atoms', () => {
  /**
   * A centre with two neighbours, listed in one order in the starting material and the other in
   * the product, so a pairing by element alone swaps them (as in sweep-b4-slides-morph.test.ts).
   * `firstB` and `secondB` are the product's neighbours when they are written differently.
   */
  function mapped(centre: number, first: Partial<Atom>, second: Partial<Atom>, firstB = first, secondB = second) {
    const doc = new Doc();
    const id: Record<string, number> = {};
    doc.edit('x', () => {
      id.c = doc.addAtom(0, 0, centre).id; id.p = doc.addAtom(30, 0, 0, first as never).id; id.q = doc.addAtom(-30, 0, 0, second as never).id;
      doc.addBond(id.c, id.p, 1); doc.addBond(id.c, id.q, 1);
      id.c2 = doc.addAtom(300, 0, centre).id; id.q2 = doc.addAtom(270, 0, 0, secondB as never).id; id.p2 = doc.addAtom(330, 0, 0, firstB as never).id;
      doc.addBond(id.c2, id.q2, 1); doc.addBond(id.c2, id.p2, 1);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, [id.c, id.p, id.q], r), B = sceneOf(doc, [id.c2, id.q2, id.p2], r);
    const m = chemMap(doc, A, B, new Map());
    return [m.get(String(id.p)), m.get(String(id.q))].join() === [String(id.p2), String(id.q2)].join();
  }

  // (the z each label is given when typed: that of its first element, else carbon)
  it('does not swap a phenyl and a Boc group (tert-butyl phenylcarbamate, Boc-protected aniline)', arial(() => {
    expect(mapped(7, { z: 6, label: 'Ph' }, { z: 6, label: 'Boc' })).toBe(true);
  }));

  it('does not take a phenyl label for a carbon of the skeleton (N-methylaniline), however it is written', arial(() => {
    expect(mapped(7, { z: 6, label: 'Ph' }, { z: 6 })).toBe(true);
    expect(mapped(7, { z: 6, label: 'C6H5' }, { z: 6 })).toBe(true);
    // (benzyl methyl ether: CH2Ph is a group too, not the carbon it starts with)
    expect(mapped(8, { z: 6, label: 'CH2Ph' }, { z: 6 })).toBe(true);
  }));

  it('pairs one way of writing a group with another', arial(() => {
    // trimethylsilyl methyl ether, the TMS written as SiMe3 in the product
    expect(mapped(8, { z: 6, label: 'TMS' }, { z: 6 }, { z: 14, label: 'SiMe3' })).toBe(true);
    // methyl tosylate, Ts written as Tos
    expect(mapped(8, { z: 6, label: 'Ts' }, { z: 6 }, { z: 6, label: 'Tos' })).toBe(true);
    // ethyl phenyl ether, Et written as CH2CH3 and Ph as C6H5
    expect(mapped(8, { z: 6, label: 'Et' }, { z: 6, label: 'Ph' }, { z: 6, label: 'CH2CH3' }, { z: 6, label: 'C6H5' })).toBe(true);
  }));

  it('does not read a label by its first letters (Py is a pyridyl, not phosphorus)', arial(() => {
    expect(mapped(6, { z: 15, label: 'Py' }, { z: 15 })).toBe(true);
  }));

  it('does not swap a hydrogen and a deuterium written as D', arial(() => {
    expect(mapped(6, { z: 1 }, { z: 1, label: 'D' })).toBe(true);
  }));

  it('does not swap an ¹⁸O and a plain oxygen, with the mass in the field or in the label', arial(() => {
    expect(mapped(6, { z: 8, label: 'OH' }, { z: 8, label: 'OH', isotope: 18 })).toBe(true);
    expect(mapped(6, { z: 8, label: 'OH' }, { z: 8, label: '18OH' })).toBe(true);
    expect(mapped(6, { z: 8, label: 'OH' }, { z: 8, label: '¹⁸OH' })).toBe(true);
  }));
});

describe('group labels across a reaction in Map Atoms', () => {
  // (each a textbook reaction from Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP
  // 2012: the oxidation of an alcohol to an aldehyde; ether formation and SN2 with azide and
  // cyanide in ch. 15; carbamates, protecting groups and cleaving a methyl ether in ch. 23)
  it('pairs a phenyl label with the ring carbon it is bonded through when the ring is drawn out', arial(() => {
    // benzyl alcohol, Ph–CH2–OH, oxidized to benzaldehyde with its ring drawn out (C0–C5; C6 the CHO carbon on C0)
    const ring: Spec[] = [0, 1, 2, 3, 4, 5].map((i) => [140 + L * Math.cos((Math.PI / 3) * i), 100 + L * Math.sin((Math.PI / 3) * i), 6]);
    const { sm, products: [ald], map } = reaction(
      [[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]],
      [[[...ring, [140 + 2 * L, 100, 6], [140 + 2 * L + W, 100 - L / 2, 8]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6], [6, 7, 2]]]]);
    expect(map.numbers.get(ald[6])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(ald[7])).toBe(map.numbers.get(sm[2]));
    expect(map.numbers.get(ald[0])).toBe(map.numbers.get(sm[0]));
  }));

  it('pairs a Boc label with the carbonyl carbon of the Boc group drawn out', arial(() => {
    // tert-butyl N-methylcarbamate: Boc–NH–CH3, then the carbamate drawn out, CH3–NH–C(=O)–O–C(CH3)3
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6, { label: 'Boc' }], [W, 100 - L / 2, 7], [2 * W, 100, 6]], [[0, 1], [1, 2]]],
      [[[[110, 100, 6], [110 + W, 100 - L / 2, 7], [110 + 2 * W, 100, 6], [110 + 2 * W, 100 + L, 8], [110 + 3 * W, 100 - L / 2, 8],
        [110 + 4 * W, 100, 6], [110 + 5 * W, 100 - L / 2, 6], [110 + 4 * W, 100 + L, 6], [110 + 5 * W, 100 + L / 2, 6]],
      [[0, 1], [1, 2], [2, 3, 2], [2, 4], [4, 5], [5, 6], [5, 7], [5, 8]]]]);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(p[2])).toBe(map.numbers.get(sm[0]));
  }));

  it('pairs the oxygen of an OMe label with the oxygen it came from', arial(() => {
    // O-methylation of ethanol to ethyl methyl ether (a Williamson ether synthesis), written as OMe
    const { sm, products: [ether], map } = reaction(
      [[[0, 100, 6], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]],
      [[[[110, 100, 6], [110 + W, 100 - L / 2, 6], [110 + 2 * W, 100, 8, { label: 'OMe' }]], [[0, 1], [1, 2]]]]);
    for (let i = 0; i < 3; i++) expect(map.numbers.get(ether[i])).toBe(map.numbers.get(sm[i]));
  }));

  it('pairs methoxide\'s oxygen with the O of an OMe label (Williamson ether synthesis)', arial(() => {
    // CH3O⁻ + CH3CH2Br → CH3CH2–OMe
    const { sms: [meo, etbr], products: [ether], map } = reaction(
      [[[[0, 100, 8, { charge: -1 }]], []], bromoethane(15)],
      [[[[110, 100, 6], [110 + W, 100 - L / 2, 6], [110 + 2 * W, 100, 8, { label: 'OMe' }]], [[0, 1], [1, 2]]]]);
    expect(map.numbers.get(ether[2])).toBe(map.numbers.get(meo[0]));
    expect(map.numbers.get(ether[1])).toBe(map.numbers.get(etbr[1]));
  }));

  it('pairs a nitrogen of azide with the N3 label it becomes', arial(() => {
    // N⁻=N⁺=N⁻ + CH3CH2Br → CH3CH2–N3
    const { sms: [az], products: [p], map } = reaction(
      [[[[0, 80, 7, { charge: -1 }], [W, 80, 7, { charge: 1 }], [2 * W, 80, 7, { charge: -1 }]], [[0, 1, 2], [1, 2, 2]]], bromoethane(15)],
      [[[[110, 100, 6], [110 + W, 100 - L / 2, 6], [110 + 2 * W, 100, 7, { label: 'N3' }]], [[0, 1], [1, 2]]]]);
    expect([az[0], az[2]].map((k) => map.numbers.get(k))).toContain(map.numbers.get(p[2]));
  }));

  it('pairs the ¹⁸O of labeled methanol with an OMe label that carries it', arial(() => {
    // CH3–¹⁸OH, as its alkoxide, + CH3CH2Br → CH3CH2–¹⁸OMe
    const { sms: [meoh], products: [ether], map } = reaction(
      [[[[0, 100, 6], [W, 100 - L / 2, 8, { isotope: 18 }]], [[0, 1]]], bromoethane(30)],
      [[[[110, 100, 6], [110 + W, 100 - L / 2, 6], [110 + 2 * W, 100, 8, { label: 'OMe', isotope: 18 }]], [[0, 1], [1, 2]]]]);
    expect(map.numbers.get(ether[2])).toBe(map.numbers.get(meoh[1]));
  }));

  it('pairs an Et label with the ethyl drawn out, beside an ¹⁸O paired only as the one left over', arial(() => {
    // ethyl acetate with ¹⁸O in the ethoxy oxygen, hydrolyzed: acetic acid + ethanol carrying the
    // ¹⁸O (acyl–oxygen cleavage, J. Am. Chem. Soc. 1951, 73, 1626)
    const { sm, products: [, etoh], map } = reaction(
      [[[0, 100, 6], [W, 100 - L / 2, 6], [W, 100 - 1.5 * L, 8], [2 * W, 100, 8, { isotope: 18 }], [3 * W, 100 - L / 2, 6, { label: 'Et' }]],
        [[0, 1], [1, 2, 2], [1, 3], [3, 4]]],
      [[[[120, 100, 6], [120 + W, 100 - L / 2, 6], [120 + W, 100 - 1.5 * L, 8], [120 + 2 * W, 100, 8]], [[0, 1], [1, 2, 2], [1, 3]]],
        [[[165, 100, 6], [165 + W, 100 - L / 2, 6], [165 + 2 * W, 100, 8, { isotope: 18 }]], [[0, 1], [1, 2]]]]);
    expect(map.numbers.get(etoh[2])).toBe(map.numbers.get(sm[3]));
    expect(map.numbers.get(etoh[1])).toBe(map.numbers.get(sm[4]));
  }));

  it('pairs a phenyl label with the ipso carbon when a methyl ether is cleaved to a drawn phenol', arial(() => {
    // anisole, Ph–O–CH3, cleaved (BBr3) to phenol with its ring drawn out (C0–C5; O6 on C0)
    const ring: Spec[] = [0, 1, 2, 3, 4, 5].map((i) => [140 + L * Math.cos((Math.PI / 3) * i), 100 + L * Math.sin((Math.PI / 3) * i), 6]);
    const { sm, products: [phenol], map } = reaction(
      [[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 8], [2 * W, 100, 6]], [[0, 1], [1, 2]]],
      [[[...ring, [140 + 2 * L, 100, 8]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6]]]]);
    expect(map.numbers.get(phenol[6])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(phenol[0])).toBe(map.numbers.get(sm[0]));
    expect(phenol.slice(0, 6).map((k) => map.numbers.get(k))).not.toContain(map.numbers.get(sm[2]));
  }));

  it('keeps a Boc label from the skeleton when a drawn amine is Boc-protected with drawn Boc2O', arial(() => {
    // benzylamine, Ph–CH2–NH2, + di-tert-butyl dicarbonate → Ph–CH2–NH–Boc
    const zig = (x0: number, zs: number[]): Spec[] => zs.map((z, i) => [x0 + i * W, 100 - (i % 2) * L / 2, z]);
    // (CH3)3C–O–C(=O)–O–C(=O)–O–C(CH3)3: the chain, then the two C=O oxygens and six methyls
    const chain = zig(40, [6, 8, 6, 8, 6, 8, 6]);
    const extra: Spec[] = [[40 + 2 * W, 100 + L, 8], [40 + 4 * W, 100 + L, 8],
      [40 - W, 100 - L / 2, 6], [40, 100 + L, 6], [40 + W / 2, 100 + L, 6], [40 + 7 * W, 100 - L / 2, 6], [40 + 6 * W, 100 + L, 6], [40 + 6.5 * W, 100 + L, 6]];
    const { sms: [amine], products: [p], map } = reaction(
      [[[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [2 * W, 100, 7]], [[0, 1], [1, 2]]],
        [[...chain, ...extra], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [2, 7, 2], [4, 8, 2], [0, 9], [0, 10], [0, 11], [6, 12], [6, 13], [6, 14]]]],
      [[[[200, 100, 6, { label: 'Ph' }], [200 + W, 100 - L / 2, 6], [200 + 2 * W, 100, 7], [200 + 3 * W, 100 - L / 2, 6, { label: 'Boc' }]], [[0, 1], [1, 2], [2, 3]]]],
      140);
    expect(map.numbers.get(p[0])).toBe(map.numbers.get(amine[0]));
    expect(map.numbers.get(p[2])).toBe(map.numbers.get(amine[2]));
    expect(map.numbers.get(p[3])).not.toBe(map.numbers.get(amine[1]));
  }));

  it('keeps the acyl carbon and both phenyl labels in a Friedel–Crafts acylation drawn with labels', arial(() => {
    // benzoyl chloride + benzene (drawn) → benzophenone, Ph–CO–Ph, + Cl
    const ring: Spec[] = [0, 1, 2, 3, 4, 5].map((i) => [40 + L * Math.cos((Math.PI / 3) * i), 100 + L * Math.sin((Math.PI / 3) * i), 6]);
    const { sms: [acyl, bz], products: [ketone], map } = reaction(
      [[[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [W, 100 - 1.5 * L, 8], [2 * W, 100, 17]], [[0, 1], [1, 2, 2], [1, 3]]],
        [ring, [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]]]],
      [[[[120, 100, 6, { label: 'Ph' }], [120 + W, 100 - L / 2, 6], [120 + W, 100 - 1.5 * L, 8], [120 + 2 * W, 100, 6, { label: 'Ph' }]], [[0, 1], [1, 2, 2], [1, 3]]],
        [[[170, 100, 17]], []]], 70);
    expect(map.numbers.get(ketone[1])).toBe(map.numbers.get(acyl[1]));
    expect(map.numbers.get(ketone[2])).toBe(map.numbers.get(acyl[2]));
    expect([ketone[0], ketone[3]].map((k) => map.numbers.get(k))).toContain(map.numbers.get(acyl[0]));
    // and no carbon of the benzene is given to the acyl carbon
    for (const k of bz) expect(map.numbers.get(k)).not.toBe(map.numbers.get(ketone[1]));
  }));
});

// Findings of the outside reviews of this change, checked and fixed.

describe('outside reviews: Map Atoms and hand-chosen pairs, and labels on the product side', () => {
  // anisole, Ph–O–CH3 (Ph a label), cleaved to phenol with its ring drawn out (Clayden, Greeves and
  // Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 23: cleaving a methyl ether)
  const ring = (x: number): Spec[] => [0, 1, 2, 3, 4, 5].map((i) => [x + L * Math.cos((Math.PI / 3) * i), 100 + L * Math.sin((Math.PI / 3) * i), 6]);
  const phenolBonds: [number, number, number?][] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6]];
  it('keeps a pair chosen by hand, even where a group label would fit the atom better', arial(() => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 8], [2 * W, 100, 6]], [[0, 1], [1, 2]]);
      b = mol(doc, [...ring(200), [200 + 2 * L, 100, 8]], phenolBonds);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, a, r), B = sceneOf(doc, b, r);
    // the methyl carbon pinned to the ring carbon bonded to the oxygen, the oxygens to each other
    const forced = new Map([[String(a[2]), String(b[0])], [String(a[1]), String(b[6])]]);
    const m = chemMap(doc, A, B, new Map(), forced);
    expect(m.get(String(a[2]))).toBe(String(b[0]));
    expect(m.has(String(a[0]))).toBe(false);
  }));

  it('pairs a Ph label in the product with the ring carbon of a drawn phenol, not the new methyl', arial(() => {
    // phenol, ring drawn out, O-methylated to anisole written Ph–O–CH3
    const { sm, products: [p], map } = reaction([[...ring(20), [20 + 2 * L, 100, 8]], phenolBonds],
      [[[[140, 100, 6, { label: 'Ph' }], [140 + W, 100 - L / 2, 8], [140 + 2 * W, 100, 6]], [[0, 1], [1, 2]]]], 70);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[6]));
    expect(map.numbers.get(p[0])).toBe(map.numbers.get(sm[0]));
    expect(map.numbers.get(p[2])).not.toBe(map.numbers.get(sm[0]));
  }));

  it('gives the second Ph of benzophenone a carbon of the benzene it came from', arial(() => {
    // benzoyl chloride + benzene (drawn) → benzophenone, Ph–CO–Ph, + Cl (a Friedel–Crafts acylation, Clayden ch. 21)
    const bz: Spec[] = ring(40);
    const { sms: [acyl, benz], products: [ketone], map } = reaction(
      [[[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [W, 100 - 1.5 * L, 8], [2 * W, 100, 17]], [[0, 1], [1, 2, 2], [1, 3]]],
        [bz, [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]]]],
      [[[[120, 100, 6, { label: 'Ph' }], [120 + W, 100 - L / 2, 6], [120 + W, 100 - 1.5 * L, 8], [120 + 2 * W, 100, 6, { label: 'Ph' }]], [[0, 1], [1, 2, 2], [1, 3]]],
        [[[170, 100, 17]], []]], 70);
    const fromAcyl = map.numbers.get(acyl[0]);
    const other = [ketone[0], ketone[3]].find((k) => map.numbers.get(k) !== fromAcyl)!;
    expect(benz.map((k) => map.numbers.get(k))).toContain(map.numbers.get(other));
  }));

  it('does not give a Boc label\'s number to an isopropyl drawn on the same nitrogen', arial(() => {
    // Boc-protected aniline, Ph–NH–Boc, deprotected and alkylated to Ph–NH–CH(CH3)2: the CH is new
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 7], [2 * W, 100, 6, { label: 'Boc' }]], [[0, 1], [1, 2]]],
      [[[[140, 100, 6, { label: 'Ph' }], [140 + W, 100 - L / 2, 7], [140 + 2 * W, 100, 6], [140 + 3 * W, 100 - L / 2, 6], [140 + 2 * W, 100 + L, 6]], [[0, 1], [1, 2], [2, 3], [2, 4]]]], 70);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(p[2])).not.toBe(map.numbers.get(sm[2]));
  }));

  it('does not pair two different groups written as formulas (C6H5 and C2H5)', arial(() => {
    // benzyl bromide and 1-bromopropane, each written with its group as a formula, on one side each
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6, { label: 'C6H5' }], [W, 100 - L / 2, 6], [2 * W, 100, 35]], [[0, 1], [1, 2]]],
      [[[[140, 100, 6, { label: 'C2H5' }], [140 + W, 100 - L / 2, 6], [140 + 2 * W, 100, 35]], [[0, 1], [1, 2]]]], 70);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(p[0])).not.toBe(map.numbers.get(sm[0]));
  }));

  it('pairs a big unchanged chain ending in Ph with the same chain, its ring drawn out', arial(() => {
    // a 150-carbon chain with a phenyl at its end, redrawn with the phenyl ring drawn out
    const n = 150;
    const chain = (x: number): Spec[] => Array.from({ length: n }, (_, i) => [x + i * W, 100 - (i % 2) * L / 2, 6] as Spec);
    const cb: [number, number][] = Array.from({ length: n - 1 }, (_, i) => [i, i + 1]);
    const { sm, products: [p], map } = reaction(
      [[...chain(0), [-W, 100 - L / 2, 6, { label: 'Ph' }]], [...cb, [0, n]]],
      [[[...chain(3000), ...ring(3000 - 2 * L)], [...cb, [n + 1, n + 2, 2], [n + 2, n + 3], [n + 3, n + 4, 2], [n + 4, n + 5], [n + 5, n + 6, 2], [n + 6, n + 1], [0, n]]]], 2500);
    for (const i of [0, 75, 149]) expect(map.numbers.get(p[i])).toBe(map.numbers.get(sm[i]));
  }), 60000);
});

describe('outside reviews: what an atom is', () => {
  /** A carbon with two labels, in one order and in the other order in the product: whether the labels keep their partners. */
  function keptApart(p: Partial<Atom>, q: Partial<Atom>): boolean {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 0, 6], [30, 0, 6, p], [-30, 0, 6, q], [0, 30, 8]], [[0, 1], [0, 2], [0, 3]]);
      b = mol(doc, [[300, 0, 6], [270, 0, 6, q], [330, 0, 6, p], [300, 30, 8]], [[0, 1], [0, 2], [0, 3]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const m = chemMap(doc, sceneOf(doc, a, r), sceneOf(doc, b, r), new Map());
    return m.get(String(a[1])) === String(b[2]) && m.get(String(a[2])) === String(b[1]);
  }
  /** One label on an oxygen, and another (or the same written otherwise) on the product's: whether they pair. */
  function pairs(p: Partial<Atom>, q: Partial<Atom>): boolean {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 0, 6], [30, 0, 8], [60, 0, 6, p]], [[0, 1], [1, 2]]);
      b = mol(doc, [[300, 0, 6], [330, 0, 8], [360, 0, 6, q]], [[0, 1], [1, 2]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    return chemMap(doc, sceneOf(doc, a, r), sceneOf(doc, b, r), new Map()).get(String(a[2])) === String(b[2]);
  }

  it('Ph and Cy, and allyl and propyl, are different groups', arial(() => {
    expect(keptApart({ label: 'Ph' }, { label: 'Cy' })).toBe(true);
    expect(keptApart({ label: 'Allyl' }, { label: 'Pr' })).toBe(true);
  }));

  it('a ring hydrogenated keeps its atom, and Ph3P is PPh3, its rings drawn Kekulé or aromatic', arial(() => {
    // benzyl alcohol hydrogenated to cyclohexylmethanol, both written with labels
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]],
      [[[[140, 100, 6, { label: 'Cy' }], [140 + W, 100 - L / 2, 6], [140 + 2 * W, 100, 8]], [[0, 1], [1, 2]]]], 70);
    expect(map.numbers.get(p[0])).toBe(map.numbers.get(sm[0]));
    expect(pairs({ z: 15, label: 'Ph3P' }, { z: 15, label: 'PPh3' })).toBe(true);
  }));

  it('does not swap a CD3 and a CH3 label', arial(() => {
    expect(keptApart({ label: 'CD3' }, { label: 'CH3' })).toBe(true);
    expect(keptApart({ label: 'CH3' }, { label: 'CD3' })).toBe(true);
  }));

  it('reads a contracted label by the group it keeps, and a count written as a subscript', arial(() => {
    addNicknames({ Qx: 'CCCC' });
    // Qx contracted from an ethyl (it keeps CC) though Qx now means butyl: an ethyl still, and no butyl
    expect(pairs({ label: 'Qx', group: 'CC' }, { label: 'Et' })).toBe(true);
    expect(pairs({ label: 'Qx', group: 'CC' }, { label: 'Bu' })).toBe(false);
    expect(pairs({ z: 14, label: 'SiMe₃' }, { z: 14, label: 'TMS' })).toBe(true);
  }));

  it('keeps an isotope apart on a label it can\'t read, and in a label written backwards (¹⁸O2N)', arial(() => {
    expect(pairs({ label: 'Zqx', isotope: 13 }, { label: 'Zqx' })).toBe(false);
    // (¹⁸O2N's bonds meet its nitrogen, no ¹⁸N: it pairs with a nitrogen drawn plainly, with its ¹⁸O drawn on it)
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 0, 6], [30, 0, 7, { label: '18O2N' }]], [[0, 1]]);
      b = mol(doc, [[300, 0, 6], [330, 0, 7], [345, -15, 8, { isotope: 18 }], [345, 15, 8, { isotope: 18 }]], [[0, 1], [1, 2, 2], [1, 3]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    expect(chemMap(doc, sceneOf(doc, a, r), sceneOf(doc, b, r), new Map()).get(String(a[1]))).toBe(String(b[1]));
  }));
});

describe('outside reviews: isotopes in Animate Reaction', () => {
  it('does not pair an ¹⁸OMe label with a plain OMe label drawn in its place', arial(() => {
    // methyl propanoate drawn twice, CH3–CH2–C(=O)–OMe, the first with its OMe oxygen ¹⁸O
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    const ester = (x: number, iso: number): Spec[] => [[x, 100, 6], [x + W, 100 - L / 2, 6], [x + 2 * W, 100, 6], [x + 2 * W, 100 + L, 8], [x + 3 * W, 100 - L / 2, 8, { label: 'OMe', isotope: iso }]];
    const bonds: [number, number, number?][] = [[0, 1], [1, 2], [2, 3, 2], [2, 4]];
    doc.edit('Build', () => { a = mol(doc, ester(0, 18), bonds); b = mol(doc, ester(200, 0), bonds); });
    const r = new Renderer(noCanvas, noCanvas);
    const { nmap } = resolve({}, sceneOf(doc, a, r), sceneOf(doc, b, r));
    expect(nmap.get(String(a[2]))).toBe(String(b[2]));
    expect(nmap.has(String(a[4]))).toBe(false);
  }));

  it('does not land an ¹⁸OH on a plain OH when a group turns about a bond', arial(() => {
    // pentan-1-ol, its end (C4, C5 and the OH) swung across the C2–C3 bond's line, the carbons
    // paired and the oxygen left to land; ¹⁸O on one side only
    const pts: [number, number][] = [[-L, L], [0, 0], [L, 0], [1.5 * L, 0.87 * L], [2.5 * L, 0.87 * L], [3 * L, 1.74 * L]];
    const bonds: [number, number, number?][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]];
    for (const iso of [0, 18]) {
      const doc = new Doc();
      let a: number[] = [], b: number[] = [];
      doc.edit('Build', () => {
        a = mol(doc, pts.map(([x, y], i) => [x, y + 100, i === 5 ? 8 : 6, i === 5 ? { isotope: iso } : undefined] as Spec), bonds);
        b = mol(doc, pts.map(([x, y], i) => [x + 200, (i >= 3 ? -y : y) + 100, i === 5 ? 8 : 6] as Spec), bonds);
      });
      const r = new Renderer(noCanvas, noCanvas);
      const A = sceneOf(doc, a, r), B = sceneOf(doc, b, r);
      const core = new Map(a.slice(0, 5).map((k, i) => [String(k), String(b[i])]));
      const got = turnPairs(A, B, core).get(String(a[5]));
      // (unlabeled, the turned OH lands on the OH: the check is about the isotope, not the turn)
      if (iso) expect(got).toBeUndefined();
      else expect(got).toBe(String(b[5]));
    }
  }));
});

describe('outside reviews: a written group label and the atom drawn out, and long labels', () => {
  it('gives a MeO2C label the number of the acid carbon it came from, not a methyl\'s', arial(() => {
    // isobutyric acid, (CH3)2CH–CO2H, esterified to methyl isobutyrate written MeO2C–CH(CH3)2 (Clayden ch. 10)
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6], [W, 100 - L / 2, 6], [W, 100 - 1.5 * L, 6], [2 * W, 100, 6], [2 * W, 100 + L, 8], [3 * W, 100 - L / 2, 8]], [[0, 1], [1, 2], [1, 3], [3, 4, 2], [3, 5]]],
      [[[[140, 100, 6, { label: 'MeO2C' }], [140 + W, 100 - L / 2, 6], [140 + W, 100 - 1.5 * L, 6], [140 + 2 * W, 100, 6]], [[0, 1], [1, 2], [1, 3]]]], 70);
    expect(map.numbers.get(p[0])).toBe(map.numbers.get(sm[3]));
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
  }));

  it('reads a label that stands for 2000 atoms quickly', arial(() => {
    // a polyethylene chain written as one label on each side
    const t0 = Date.now();
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 8], [W, 100 - L / 2, 6, { label: '(CH2)2000H' }]], [[0, 1]]],
      [[[[140, 100, 8], [140 + W, 100 - L / 2, 6, { label: '(CH2)2000H' }]], [[0, 1]]]], 70);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
    expect(Date.now() - t0).toBeLessThan(8000);
  }), 60000);
});

describe('outside reviews: labels written with their own atom, and deuterium in the animation', () => {
  it('pairs cyanide\'s carbon with the CN label it becomes (SN2 with cyanide)', arial(() => {
    // bromoethane + cyanide, C≡N⁻ drawn, → propanenitrile written Et–CN (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 15)
    const { sms: [etbr, cn], products: [p], map } = reaction(
      [bromoethane(0), [[[2 * W + 30, 100, 6, { charge: -1 }], [2 * W + 30 + L, 100, 7]], [[0, 1, 3]]]],
      [[[[150, 100, 6], [150 + W, 100 - L / 2, 6], [150 + 2 * W, 100, 6, { label: 'CN' }]], [[0, 1], [1, 2]]]], 90);
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(etbr[1]));
    expect(map.numbers.get(p[2])).toBe(map.numbers.get(cn[0]));
  }));

  it('a written group label pairs with the same group carrying a new atom (C6H5 to C6H4NO2, CH2CH3 to CH2CH2Br)', arial(() => {
    for (const [l, r] of [['C6H5', 'C6H4NO2'], ['CH2CH3', 'CH2CH2Br'], ['C6H5', 'C6H4Br']]) {
      // (a group on a CH2OH: benzyl alcohol to 4-nitrobenzyl alcohol, propanol to 3-bromopropanol, written as formulas)
      const { sm, products: [p], map } = reaction(
        [[[0, 100, 6, { label: l }], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]],
        [[[[140, 100, 6, { label: r }], [140 + W, 100 - L / 2, 6], [140 + 2 * W, 100, 8]], [[0, 1], [1, 2]]]], 70);
      for (let i = 0; i < 3; i++) expect(map.numbers.get(p[i]), `${l} ${i}`).toBe(map.numbers.get(sm[i]));
    }
  }));

  it('a label read again after its nickname changes', arial(() => {
    // Qy first an ethyl, then a butyl: Map Atoms reads what it means now
    const pairsEt = () => {
      const doc = new Doc();
      let a: number[] = [], b: number[] = [];
      doc.edit('Build', () => {
        a = mol(doc, [[0, 0, 6], [30, 0, 8], [60, 0, 6, { label: 'Qy' }]], [[0, 1], [1, 2]]);
        b = mol(doc, [[300, 0, 6], [330, 0, 8], [360, 0, 6, { label: 'Et' }]], [[0, 1], [1, 2]]);
      });
      const r = new Renderer(noCanvas, noCanvas);
      return chemMap(doc, sceneOf(doc, a, r), sceneOf(doc, b, r), new Map()).get(String(a[2])) === String(b[2]);
    };
    addNicknames({ Qy: 'CC' });
    expect(pairsEt()).toBe(true);
    addNicknames({ Qy: 'CCCC' });
    expect(pairsEt()).toBe(false);
  }));

  it('Animate Reaction does not pair a deuterium written as D with a hydrogen', arial(() => {
    // ethanol drawn twice with its O–H hydrogen drawn: D on one side, H on the other (an H/D exchange)
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 100, 6], [W, 100 - L / 2, 6], [2 * W, 100, 8], [3 * W, 100 - L / 2, 1, { label: 'D' }]], [[0, 1], [1, 2], [2, 3]]);
      b = mol(doc, [[200, 100, 6], [200 + W, 100 - L / 2, 6], [200 + 2 * W, 100, 8], [200 + 3 * W, 100 - L / 2, 1]], [[0, 1], [1, 2], [2, 3]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const { nmap } = resolve({}, sceneOf(doc, a, r), sceneOf(doc, b, r));
    expect(nmap.get(String(a[2]))).toBe(String(b[2]));
    expect(nmap.has(String(a[3]))).toBe(false);
  }));
});


describe('Map Atoms: carbonyl ligands and written labels on both sides', () => {
  it('reads a carbonyl ligand written OC on a metal as bonded through its carbon', arial(() => {
    // Ni(CO)(PPh3)3, its CO bonded to nickel through carbon, as in every terminal carbonyl
    // (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson 2014, §13.3.1): the CO
    // written OC, as it is to the left of the metal; in the product the same CO is drawn out, Ni–C≡O
    const ni = (x: number, drawn: boolean): Mol => [[
      [x, 100, 28],
      ...(drawn ? [[x - L, 100, 6], [x - 2 * L, 100, 8]] as Spec[] : [[x - L, 100, 6, { label: 'OC' }]] as Spec[]),
      [x + L, 100, 15, { label: 'PPh3' }], [x, 100 - L, 15, { label: 'PPh3' }], [x, 100 + L, 15, { label: 'PPh3' }],
    ], drawn ? [[0, 1], [1, 2, 3], [0, 3], [0, 4], [0, 5]] : [[0, 1], [0, 2], [0, 3], [0, 4]]];
    const { sm, products: [p], map } = reaction(ni(20, false), [ni(160 + 2 * L, true)], 80);
    expect(map.numbers.get(p[0])).toBe(map.numbers.get(sm[0]));
    // (the OC label's atom is the carbon of the drawn-out CO, not its oxygen)
    expect(map.numbers.get(sm[1])).toBeDefined();
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
    expect(map.numbers.get(p[2])).not.toBe(map.numbers.get(sm[1]));
  }));

  it('pairs a written CO2H, CO2Et or CH2OH label with the label it becomes, not with the chain\'s far carbon', arial(() => {
    // Fischer esterification (propanoic acid to methyl propanoate), ester hydrolysis (ethyl
    // propanoate to propanoic acid) and acetylation of 1-propanol to propyl acetate, the group
    // written as a label on both sides (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed.,
    // OUP 2012, ch. 10): the chain's atoms keep their places, end to end
    for (const [l, r] of [['CO2H', 'CO2Me'], ['CO2Et', 'CO2H'], ['CH2OH', 'CH2OAc']]) {
      const { sm, products: [p], map } = reaction(
        [[[0, 100, 6], [W, 100 - L / 2, 6], [2 * W, 100, 6, { label: l }]], [[0, 1], [1, 2]]],
        [[[[140, 100, 6], [140 + W, 100 - L / 2, 6], [140 + 2 * W, 100, 6, { label: r }]], [[0, 1], [1, 2]]]], 70);
      for (let i = 0; i < 3; i++) expect(map.numbers.get(p[i]), `${l} to ${r}, atom ${i}`).toBe(map.numbers.get(sm[i]));
    }
  }));
});

describe('Map Atoms: which written labels pair as the same atom', () => {
  it('pairs an acid or alcohol with its ester, ether or acetate, and not two esters or two ethers', () => {
    // CO2H and its methyl or ethyl ester, CH2OH and its acetate: the same atom the bonds meet and
    // the same up to the oxygen, the ester's or acetate's group added on it (Clayden, Greeves and
    // Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 10)
    const k = (label: string) => kindOf({ z: 6, label });
    const twins = (x: string, y: string) => k(x).core === k(y).core && !!k(x).bare !== !!k(y).bare;
    expect(twins('CO2H', 'CO2Me')).toBe(true);
    expect(twins('CO2Et', 'CO2H')).toBe(true);
    expect(twins('CH2OH', 'CH2OAc')).toBe(true);
    // two esters, an ether and an ester, a nitro group and a carbamate: other groups
    expect(twins('CO2Me', 'CO2Et')).toBe(false);
    expect(twins('OMe', 'OAc')).toBe(false);
    expect(twins('NO2', 'NHBoc')).toBe(false);
  });
});

describe('Map Atoms: an acid or alcohol label pairs with its ester only when no exact label is there', () => {
  it('keeps an unchanged monomethyl malonate (HO2C–CH2–CO2Me) atom for atom, not the acid with the ester', arial(() => {
    // Monomethyl malonate, the acid and the ester written as labels, drawn the same on both sides (a
    // step that leaves it unchanged): each label is its own partner (malonic acid half ester,
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 25)
    const half = (x: number): Mol => [[[x, 100, 6, { label: 'HO2C' }], [x + W, 100 - L / 2, 6], [x + 2 * W, 100, 6, { label: 'CO2Me' }]], [[0, 1], [1, 2]]];
    const { sm, products: [p], map } = reaction(half(0), [half(140)], 70);
    for (let i = 0; i < 3; i++) expect(map.numbers.get(p[i]), `atom ${i}`).toBe(map.numbers.get(sm[i]));
    // and with a longer chain, HO2C–(CH2)3–CO2Me (monomethyl glutarate)
    const glut = (x: number): Mol => [[[x, 100, 6, { label: 'HO2C' }], [x + W, 100 - L / 2, 6], [x + 2 * W, 100, 6], [x + 3 * W, 100 - L / 2, 6], [x + 4 * W, 100, 6, { label: 'CO2Me' }]],
      [[0, 1], [1, 2], [2, 3], [3, 4]]];
    const g = reaction(glut(0), [glut(160)], 80);
    for (let i = 0; i < 5; i++) expect(g.map.numbers.get(g.products[0][i]), `glutarate atom ${i}`).toBe(g.map.numbers.get(g.sm[i]));
  }));

  it('pairs oxalic acid written HO2C–CO2H with dimethyl oxalate written MeO2C–CO2Me', arial(() => {
    // Fischer esterification of oxalic acid to dimethyl oxalate (Clayden, Greeves and Warren,
    // Organic Chemistry, 2nd ed., OUP 2012, ch. 10): both carbons written as labels on both sides
    const { sm, products: [p], map } = reaction(
      [[[0, 100, 6, { label: 'HO2C' }], [W, 100 - L / 2, 6, { label: 'CO2H' }]], [[0, 1]]],
      [[[[140, 100, 6, { label: 'MeO2C' }], [140 + W, 100 - L / 2, 6, { label: 'CO2Me' }]], [[0, 1]]]], 70);
    expect(map.numbers.get(sm[0])).toBeDefined();
    expect(map.numbers.get(sm[1])).toBeDefined();
    expect(new Set([map.numbers.get(p[0]), map.numbers.get(p[1])])).toEqual(new Set([map.numbers.get(sm[0]), map.numbers.get(sm[1])]));
  }));
});

describe('Map Atoms: a carbonyl ligand written with its mass', () => {
  it('reads a carbonyl ligand written 18OC on a metal as bonded through its carbon, its oxygen ¹⁸O', arial(() => {
    // a terminal carbonyl is bonded to the metal through carbon (Miessler, Fischer and Tarr,
    // Inorganic Chemistry, 5th ed., Pearson 2014, §13.3.1), whatever the oxygen's mass: C¹⁸O is
    // used to follow carbonyl exchange (Crabtree, The Organometallic Chemistry of the Transition
    // Metals, 6th ed., Wiley 2014, §4.1)
    const k = kindOf({ z: 6, label: '18OC' }, 1, true);
    expect(k.attach).toBe('6');
    expect(k.key).not.toBe(kindOf({ z: 6, label: 'OC' }, 1, true).key);
    const ni = (x: number, drawn: boolean): Mol => [[
      [x, 100, 28],
      ...(drawn ? [[x - L, 100, 6], [x - 2 * L, 100, 8, { isotope: 18 }]] as Spec[] : [[x - L, 100, 6, { label: '18OC' }]] as Spec[]),
      [x + L, 100, 15, { label: 'PPh3' }], [x, 100 - L, 15, { label: 'PPh3' }], [x, 100 + L, 15, { label: 'PPh3' }],
    ], drawn ? [[0, 1], [1, 2, 3], [0, 3], [0, 4], [0, 5]] : [[0, 1], [0, 2], [0, 3], [0, 4]]];
    const { sm, products: [p], map } = reaction(ni(20, false), [ni(160 + 2 * L, true)], 80);
    expect(map.numbers.get(sm[1])).toBeDefined();
    expect(map.numbers.get(p[1])).toBe(map.numbers.get(sm[1]));
  }));
});

describe('Map Atoms: an exact label partner beats an acid–ester twin when growing from a pair', () => {
  it('pairs the unchanged ester with an ester, not an acid with it, when one acid of a methyl hydrogen methanetricarboxylate is esterified', arial(() => {
    // HC(CO2H)2(CO2Me) to HC(CO2H)(CO2Me)2: one carboxylic acid esterified (Fischer esterification,
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 10), the centre paired
    // by hand. The ester already there stays an ester; only an acid becomes the new ester
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 100, 6], [0, 100 - L, 6, { label: 'CO2H' }], [W, 100 + L / 2, 6, { label: 'CO2H' }], [-W, 100 + L / 2, 6, { label: 'CO2Me' }]],
        [[0, 1], [0, 2], [0, 3]]);
      // (the product's esters drawn before its acid, so the first one looked at is an ester)
      b = mol(doc, [[200, 100, 6], [200, 100 - L, 6, { label: 'CO2Me' }], [200 - W, 100 + L / 2, 6, { label: 'CO2Me' }], [200 + W, 100 + L / 2, 6, { label: 'CO2H' }]],
        [[0, 1], [0, 2], [0, 3]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const m = chemMap(doc, sceneOf(doc, a, r), sceneOf(doc, b, r), new Map(), new Map([[String(a[0]), String(b[0])]]));
    expect([String(b[1]), String(b[2])]).toContain(m.get(String(a[3])));
    expect([String(a[1]), String(a[2])].map((k) => m.get(k))).toContain(String(b[3]));
  }));

  it('keeps an unchanged HO2C–CH2–CO2Me beside acetic acid esterified to methyl acetate, each label with its own', arial(() => {
    // monomethyl malonate unchanged (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP
    // 2012, ch. 25) beside the Fischer esterification of acetic acid to methyl acetate (ch. 10): the
    // step has more acids on the left and more esters on the right, but the malonate's own labels
    // still pair with themselves, its CH2 paired by hand
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], acoh: number[] = [], acome: number[] = [];
    doc.edit('Build', () => {
      a = mol(doc, [[0, 100, 6], [W, 100 - L / 2, 6, { label: 'CO2Me' }], [-W, 100 - L / 2, 6, { label: 'HO2C' }]], [[0, 1], [0, 2]]);
      acoh = mol(doc, [[0, 160, 6], [W, 160 - L / 2, 6, { label: 'CO2H' }]], [[0, 1]]);
      // (the product's ester drawn before its acid)
      b = mol(doc, [[200, 100, 6], [200 + W, 100 - L / 2, 6, { label: 'CO2Me' }], [200 - W, 100 - L / 2, 6, { label: 'HO2C' }]], [[0, 1], [0, 2]]);
      acome = mol(doc, [[200, 160, 6], [200 + W, 160 - L / 2, 6, { label: 'CO2Me' }]], [[0, 1]]);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const m = chemMap(doc, sceneOf(doc, [...a, ...acoh], r), sceneOf(doc, [...b, ...acome], r), new Map(), new Map([[String(a[0]), String(b[0])]]));
    expect(m.get(String(a[1]))).toBe(String(b[1]));
    expect(m.get(String(a[2]))).toBe(String(b[2]));
  }));
});
