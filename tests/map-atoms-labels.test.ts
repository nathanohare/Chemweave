// @vitest-environment jsdom
// Map Atoms and the Animate Reaction pairing keep isotopes and group labels apart (#343, #347):
// an ¹⁸O is never paired with a plain oxygen, D never with H, and a label that stands for a
// group (Ph, Boc) never with another group or with a carbon of the skeleton.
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

describe('#347: isotopes in Map Atoms and Animate Reaction', () => {
  // Ester hydrolysis goes by acyl–oxygen cleavage: with the alkoxy oxygen of the ester labelled
  // with ¹⁸O, the label ends up in the alcohol, not in the acid (the classic ¹⁸O-labelling
  // evidence; e.g. Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 10).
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

  it('Animate Reaction does not pair the ¹⁸O with the plain oxygen drawn where it was', arial(() => {
    const { doc, sm, acid, meoh } = hydrolysis();
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, sm, r), B = sceneOf(doc, [...acid, ...meoh], r);
    const { nmap } = resolve({}, A, B);
    expect(nmap.get(String(sm[3]))).not.toBe(String(acid[3]));
    // and nothing else is paired with an atom of another isotope
    for (const [a, b] of nmap) expect(doc.atoms.get(Number(a))!.isotope).toBe(doc.atoms.get(Number(b))!.isotope);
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

describe('#343 and #347: what an atom is, for Map Atoms', () => {
  /**
   * A centre with two neighbours, listed in one order in the starting material and the other in
   * the product, so a pairing by element alone swaps them (as in sweep-b4-slides-morph.test.ts).
   */
  function mapped(centre: number, first: Partial<Atom>, second: Partial<Atom>) {
    const doc = new Doc();
    const id: Record<string, number> = {};
    doc.edit('x', () => {
      id.c = doc.addAtom(0, 0, centre).id; id.p = doc.addAtom(30, 0, 0, first as never).id; id.q = doc.addAtom(-30, 0, 0, second as never).id;
      doc.addBond(id.c, id.p, 1); doc.addBond(id.c, id.q, 1);
      id.c2 = doc.addAtom(300, 0, centre).id; id.q2 = doc.addAtom(270, 0, 0, second as never).id; id.p2 = doc.addAtom(330, 0, 0, first as never).id;
      doc.addBond(id.c2, id.q2, 1); doc.addBond(id.c2, id.p2, 1);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, [id.c, id.p, id.q], r), B = sceneOf(doc, [id.c2, id.q2, id.p2], r);
    const m = chemMap(doc, A, B, new Map());
    return { m, id };
  }
  const kept = ({ m, id }: ReturnType<typeof mapped>) => [m.get(String(id.p)), m.get(String(id.q))];
  const want = ({ id }: ReturnType<typeof mapped>) => [String(id.p2), String(id.q2)];

  it('does not swap a phenyl and a Boc group (tert-butyl phenylcarbamate, Boc-protected aniline)', arial(() => {
    const r = mapped(7, { z: 6, label: 'Ph' }, { z: 6, label: 'Boc' });
    expect(kept(r)).toEqual(want(r));
  }));

  it('does not take a phenyl label for a carbon of the skeleton (N-methylaniline)', arial(() => {
    const r = mapped(7, { z: 6, label: 'Ph' }, { z: 6 });
    expect(kept(r)).toEqual(want(r));
  }));

  it('does not swap a hydrogen and a deuterium written as D', arial(() => {
    const r = mapped(6, { z: 1 }, { z: 1, label: 'D' });
    expect(kept(r)).toEqual(want(r));
  }));

  it('does not swap an ¹⁸O and a plain oxygen written as OH', arial(() => {
    const r = mapped(6, { z: 8, label: 'OH' }, { z: 8, label: 'OH', isotope: 18 });
    expect(kept(r)).toEqual(want(r));
  }));
});

describe('#343: Map Atoms with group labels across a reaction', () => {
  it('leaves a phenyl label unpaired rather than pairing it with one carbon of a drawn ring', arial(() => {
    // Oxidation of benzyl alcohol, Ph–CH2–OH, to benzaldehyde, its ring drawn out (a textbook
    // oxidation of a primary alcohol to an aldehyde, as in Clayden, Greeves and Warren, Organic Chemistry)
    const doc = new Doc();
    let sm: number[] = [], ald: number[] = [];
    doc.edit('Build', () => {
      sm = mol(doc, [[0, 100, 6, { label: 'Ph' }], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]);
      arrowTo(doc, 50, 90, 100);
      // benzene ring (C0–C5), C6 the CHO carbon on C0, O7 its oxygen
      const cx = 140, cy = 100;
      const ring: Spec[] = [0, 1, 2, 3, 4, 5].map((i) => [cx + L * Math.cos((Math.PI / 3) * i), cy + L * Math.sin((Math.PI / 3) * i), 6]);
      ald = mol(doc, [...ring, [cx + 2 * L, cy, 6], [cx + 2 * L + W, cy - L / 2, 8]],
        [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6], [6, 7, 2]]);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    expect(m.steps).toBe(1);
    expect(m.numbers.get(ald[6])).toBe(m.numbers.get(sm[1]));
    expect(m.numbers.get(ald[7])).toBe(m.numbers.get(sm[2]));
    const ph = m.numbers.get(sm[0]);
    for (const k of ald.slice(0, 6)) expect(m.numbers.get(k)).not.toBe(ph);
  }));

  it('still pairs the oxygen of an OMe label with the oxygen it came from', arial(() => {
    // O-methylation of ethanol to ethyl methyl ether (a Williamson ether synthesis), the ether's
    // methoxy group written as OMe
    const doc = new Doc();
    let sm: number[] = [], ether: number[] = [];
    doc.edit('Build', () => {
      sm = mol(doc, [[0, 100, 6], [W, 100 - L / 2, 6], [2 * W, 100, 8]], [[0, 1], [1, 2]]);
      arrowTo(doc, 50, 90, 100);
      ether = mol(doc, [[110, 100, 6], [110 + W, 100 - L / 2, 6], [110 + 2 * W, 100, 8, { label: 'OMe' }]], [[0, 1], [1, 2]]);
    });
    const m = mapAtoms(doc, new Renderer(noCanvas, noCanvas));
    for (let i = 0; i < 3; i++) expect(m.numbers.get(ether[i])).toBe(m.numbers.get(sm[i]));
  }));
});
