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
  // ¹⁸O, the label ends up in the alcohol, not in the acid (M. L. Bender, J. Am. Chem. Soc. 1951,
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
    // ¹⁸O (acyl–oxygen cleavage, M. L. Bender, J. Am. Chem. Soc. 1951, 73, 1626)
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
