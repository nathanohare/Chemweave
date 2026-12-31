// @vitest-environment jsdom
//
// Draw Next Intermediate where several arrows meet at a double bond (coordinators #2920 and #2939): which end of it takes its pair to a metal or another atom, and what
// held it to the metal before. Made-up skeletons, so no source is needed: the arrows say where each pair goes, and every atom's electrons are counted.

import { describe, expect, it } from 'vitest';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { LIGAND_UNCLEAR, LIGAND_UNDRAWN, productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { implicitHydrogens } from '../src/chem/elements';
import { labelHydrogens } from '../src/chem/hydrogen-count';
import { Doc, type Arrow, type Atom } from '../src/model';

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
/** The warnings of the last step. */
let warned: string[] = [];
/** Its carbons, but for the attacked one, whose hydrogens the product counts otherwise than the drawing. */
let changed: string[] = [];
/** The same with the attacked one. */
let all: string[] = [];
/**
 * A step from a list of atoms (name, element, place, charge or 'dot'), bonds "ab" or "ab2", hapto bonds "M:ab", and arrows "from>to": an atom "a", a bond "a-b" or a gap
 * "a_b"; "half" before one is a fishhook. What it says and the bonds and charges after.
 */
const step = (atoms: Record<string, [number, number, number, (number | 'dot')?]>, bonds: string[], arrows: string[]) => {
  const doc = new Doc(), id: Record<string, number> = {};
  const pair = (t: string) => [id[t[0]], id[t[1]]] as const;
  doc.edit('Draw', () => {
    for (const [n, [z, x, y, c]] of Object.entries(atoms)) id[n] = doc.addAtom(100 + x * 14.4, 100 - y * 14.4, z, c === 'dot' ? { radical: 'doublet' } : { charge: c ?? 0 } as Partial<Atom>).id;
    for (const b of bonds) if (b[1] === ':') bondHapto(doc, id[b[0]], [...b.slice(2)].map((n) => id[n])); else doc.addBond(...pair(b), Number(b.slice(2) || 1));
  });
  const end = (t: string): PushEnd => { const [p, q] = [id[t[0]], id[t[2]]]; return t.length === 1 ? { kind: 'atom', id: p } : t[1] === '-' ? { kind: 'bond', id: doc.bondBetween(p, q)!.id } : { kind: 'gap', a1: p, a2: q }; };
  doc.edit('Arrows', () => {
    for (const a of arrows) {
      const [from, to] = a.replace('half ', '').split('>').map(end), p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: false })!;
      doc.addArrow({ ...ARROW, ...(a.startsWith('half') ? { headStyle: 'half' as never } : {}), tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
    }
  });
  const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, r) ?? new Doc();
  warned = r.issues.filter((x) => x.level === 'warning').map((x) => x.text);
  const name = (x: number) => Object.keys(id).find((n) => id[n] === x) ?? `(${(out.atoms.get(x)?.multi ?? []).map((m) => name(m)).join('')})`;
  const h = (d: Doc, n: string) => { const a = d.atoms.get(id[n]); return !a ? NaN : a.label ? labelHydrogens(a.label, 6) : implicitHydrogens(6, d.valenceSum(a.id), a.charge); };
  all = Object.keys(id).filter((n) => atoms[n][0] === 6 && !Object.is(h(doc, n), h(out, n)));
  changed = all.filter((n) => !r.after.has(id[n]));
  const charge = (n: string) => { const a = out.atoms.get(id[n]); return a?.charge ? `${n}${a.charge > 0 ? '+' : '-'}${Math.abs(a.charge) > 1 ? Math.abs(a.charge) : ''}` : a?.radical ? `${n}.` : ''; };
  return { said: r.issues.filter((x) => x.level === 'error').map((x) => x.text), bonds: [...out.bonds.values()].map((b) => [name(b.a1), name(b.a2)].sort().join('') + (b.order === 1 ? '' : b.order)).sort().join(' '), charges: Object.keys(id).map(charge).filter(Boolean).join(' ') };
};

type Place = [number, number, number, (number | 'dot')?];
/** An alkene a=b that metal M holds by a line to each carbon or by its middle, the metal nearer a or nearer b. */
const held = (f: (ab: Record<string, Place>, lines: string[], says: string, y: number) => void) => {
  for (const y of [0.1, 0.5, 0.9]) for (const lines of [['Ma', 'Mb'], ['M:ab']]) f({ a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, y] }, ['ab2', ...lines], `${lines} ${y}`, y);
};
const fine = (bonds: string, charges: string) => ({ said: [], bonds, charges });

describe('Draw Next Intermediate of a double bond on a metal', () => {
  it('gives the metal a bond from the carbon a leaving group leaves', () => {
    held((ab, lines, says) => expect(step({ ...ab, X: [17, -1, 0] }, [...lines, 'aX'], ['a-X>X', 'a-b>M']), says).toEqual(fine('Ma ab', 'a+ b+ M- X-')));
  });
  it('takes the metal off its old places when the arrow ends in the gap at a carbon that keeps the pair of a bond of its own', () => {
    held((ab, lines, says) => expect(step({ ...ab, X: [14, -1, 0] }, [...lines, 'aX'], ['a-X>a', 'a-b>a_M']), says).toEqual(fine('Ma ab', 'a- b+ M- X+')));
  });
  it('does so with fishhooks, two to each new bond', () => {
    held((ab, lines, says, y) => expect(step({ ...ab, M: [46, 2, y, 'dot'], R: [6, -1.4, 0, 'dot'] }, lines, ['half R>R_a', 'half a-b>R_a', 'half a-b>b_M', 'half M>b_M']), says).toEqual(fine('Mb Ra ab', '')));
  });
  it('takes it off the metal it was on when its pair goes to another', () => {
    held((ab, lines, says, y) => expect(step({ ...ab, N: [30, -2, y] }, lines, ['a-b>N']).bonds, says).toMatch(/^N[ab] ab$/));
  });
  it('keeps the other end of an allyl, and the other double bond of a diene, on the metal', () => {
    const four: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, -1.4, 0, -1] }, arrows = ['N>a', 'a-b>M'];
    for (const lines of [['Ma', 'Mb', 'Mc'], ['M:abc']]) expect(step(four, ['ab2', 'bc', ...lines], arrows), `${lines}`).toEqual(fine('Mb Mc Na ab bc', 'M-'));
    expect(step({ ...four, d: [6, 2.6, 0.5] }, ['ab2', 'bc', 'cd2', 'M:abcd'], arrows)).toEqual(fine('Mb Mc Md Na ab bc cd2', 'M-'));
    // (an attack on the diene's inner carbon leaves its other double bond apart from the new bond: partial bonds to it, which take the place of no hydrogen)
    for (const lines of [['M:abcd'], ['Ma', 'Mb', 'Mc', 'Md']]) expect(step({ ...four, d: [6, 2.6, 0.5] }, ['ab2', 'bc', 'cd2', ...lines], ['N>b', 'a-b>M']), `${lines}`).toEqual(fine('Ma Mc0.5 Md0.5 Nb ab bc cd2', 'M-'));
  });
  it('leaves an alkene of an allyl drawn with a bond and a half to each side', () => {
    const three: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, -1.4, 0, -1] };
    // (two carbons are left, held by partial bonds, which take the place of no hydrogen)
    expect(step(three, ['ab1.5', 'bc1.5', 'Ma', 'Mb', 'Mc'], ['N>a', 'a-M>M'])).toEqual(fine('Mb0.5 Mc0.5 Na ab bc2', 'M-'));
    expect(step({ ...three, d: [6, 2.6, 0.5] }, ['ab1.5', 'bc1.5', 'cd1.5', 'Ma', 'Mb', 'Mc', 'Md'], ['N>a', 'a-M>M'])).toEqual(fine('Mb Mc Md Na ab bc1.5 cd1.5', 'M-'));
    // (the metal drawn on the two ends alone: an allyl, or a carbon chain with two bonds to the metal. Nothing is drawn)
    for (const x of ['a', 'c']) expect(step(three, ['ab1.5', 'bc1.5', 'Ma', 'Mc'], [`N>${x}`, `${x}-M>M`]).said, x).toEqual([LIGAND_UNCLEAR]);
  });
  it('keeps the hydrogens of the carbons that no arrow touches, whichever carbon of the ligand is attacked', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], d: [6, 2.6, 0.5], e: [6, 3.46, 0], f: [6, 4.33, 0.5], g: [6, 5.2, 0], M: [46, 1.73, 2], N: [8, -1.4, 0, -1] };
    // (no source needed: the arrows leave the two ends on the metal, a metallacyclobutane, and each has the bonds and hydrogens for four)
    const { M, N, a, b, c } = at;
    expect(step({ a, b, c, M, N }, ['ab1.5', 'bc1.5', 'Ma', 'Mb', 'Mc'], ['N>b', 'b-M>M'])).toEqual(fine('Ma Mc Nb ab bc', 'M-'));
    // each chain of three to seven, attacked at each carbon: every other carbon has the bonds and hydrogens for four
    for (const n of [3, 4, 5, 6, 7]) {
      const chain = 'abcdefg'.slice(0, n), pi = [...chain.slice(1)].map((x, i) => `${chain[i]}${x}1.5`), atoms = Object.fromEntries([...chain, 'M', 'N'].map((x) => [x, at[x]]));
      for (const x of chain) {
        const got = step(atoms, [...pi, ...[...chain].map((y) => `M${y}`)], [`N>${x}`, `${x}-M>M`]);
        expect(got.said, `${chain} at ${x}`).toEqual([]);
        expect(changed, `${chain} at ${x}: ${got.bonds}`).toEqual([]);
      }
    }
  });
  it('holds both carbons of the alkene that is left alike, whatever groups are on them', () => {
    // (the skeletons of 2-methylallyl, 1,1-dimethylallyl and isoprene: made up, so no source is needed)
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], d: [6, 2.6, 0.5], m: [6, 0.87, -1], n: [6, -0.87, -0.5], o: [6, -0.87, 0.5], M: [46, 0.87, 2], N: [8, 3, 0, -1] };
    const { a, b, c, m, n, o, M, N } = at, lines = ['Ma', 'Mb', 'Mc'];
    for (const pi of [['ab2', 'bc'], ['ab1.5', 'bc1.5']]) {
      expect(step({ a, b, c, m, M, N }, [...pi, 'bm', ...lines], ['N>c', 'c-M>M']), `${pi}`).toEqual(fine('Ma0.5 Mb0.5 Nc ab2 bc bm', 'M-'));
      expect(step({ a, b, c, n, o, M, N }, [...pi, 'an', 'ao', ...lines], ['N>c', 'c-M>M']), `${pi}`).toEqual(fine('Ma0.5 Mb0.5 Nc ab2 an ao bc', 'M-'));
      // (attacked in the middle, both ends keep a single bond)
      if (pi[0] === 'ab1.5') expect(step({ a, b, c, m, M, N }, [...pi, 'bm', ...lines], ['N>b', 'b-M>M'])).toEqual(fine('Ma Mc Nb ab bc bm', 'M-'));
    }
    expect(step(at, ['ab2', 'bc', 'cd2', 'bm', 'M:abcd'], ['N>d', 'c-d>M']).bonds).toMatch(/^Ma Mb Mc /);
  });
  it('writes a carbene out beside a ring that a metal holds by its middle', () => {
    const R = [0, 1, 2, 3, 4].map((i): Place => [6, Math.cos(1.2566 * i), Math.sin(1.2566 * i)]), [a, b, c, d, e] = R;
    const got = step({ a, b, c, d, e, M: [44, 0, 3], x: [6, 2, 0, -1], y: [7, 3, 0, 1], z: [7, 4, 0], w: [6, 2, 1.2] }, ['ab2', 'bc', 'cd2', 'de', 'ae', 'M:abcde', 'ax', 'xy', 'xw', 'yz3'], ['x-y>y']);
    expect(got.said).toEqual([]);
  });
  it('draws a step that leaves a charge on a ligand, however the ligand is drawn, and each carbon keeps its hydrogens', () => {
    // (the skeleton of a cyclopentadienyl on iron: a proton or a bromide leaves one of its carbons)
    const R = [0, 1, 2, 3, 4].map((i): Place => [6, Math.cos(1.2566 * i), Math.sin(1.2566 * i)]), names = ['a', 'b', 'c', 'd', 'e'];
    const ring = { ...Object.fromEntries(names.map((n, i) => [n, R[i]])), M: [26, 0, 3] as Place }, lines = names.map((n) => `M${n}`);
    for (const pi of [['ab2', 'bc', 'cd2', 'de', 'ae'], ['ab1.5', 'bc1.5', 'cd1.5', 'de1.5', 'ae1.5']]) for (const on of [['M:abcde'], lines]) for (const [i, x] of names.entries()) {
      const out = (k: number): [number, number] => [R[i][1] * k, R[i][2] * k], what = `${pi} ${on} at ${x}`;
      const less = step({ ...ring, H: [1, ...out(2)], B: [7, ...out(3), -1] }, [...pi, ...on, `${x}H`], ['B>H', `${x}-H>${x}`]);
      expect([less.said, less.charges, all], what).toEqual([[], `${x}-`, []]);
      const ion = step({ ...ring, X: [35, ...out(2)] }, [...pi, ...on, `${x}X`], [`${x}-X>X`]);
      expect([ion.said, ion.charges, all], what).toEqual([[], `${x}+ X-`, []]);
    }
  });
  it('draws an attack by the double bond of an allyl or a ring held by its middle', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], C: [6, -1.5, 0], O: [8, -2.4, 0.5] }, arrows = ['a-b>a_C', 'C-O>O'];
    expect(step(at, ['ab2', 'bc', 'M:abc', 'CO2'], arrows)).toEqual(fine('(abc)M CO Ca ab bc', 'b+ O-'));
    expect(all).toEqual([]);
    // (drawn with a line to each, the attacked carbon would have five bonds)
    expect(step(at, ['ab2', 'bc', 'Ma', 'Mb', 'Mc', 'CO2'], arrows).said).toEqual([LIGAND_UNDRAWN]);
  });
  it('keeps the hydrogens of every carbon of a ligand held by its middle where another is written out', () => {
    // (the skeletons of allyl and pentadienyl: made up, so no source is needed. Which carbon the arrows come to first made a difference)
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], d: [6, 2.6, 0.5], e: [6, 3.46, 0], M: [26, 1.73, 2.5] }, { a, b, c, M } = at;
    expect(step({ a, b, c, M }, ['ab2', 'bc', 'M:abc'], ['b-c>b', 'a-b>a_c']).said).toEqual([]);
    expect(all).toEqual([]);
    expect(step(at, ['ab2', 'bc', 'cd2', 'de', 'M:abcde'], ['b-c>c', 'c-d>b']).said).toEqual([]);
    expect(all).toEqual([]);
  });
  it('says so where an attack leaves a double bond in place that would have to give way', () => {
    // (four bonds and the hydrogen it had: the arrow belongs at the double bond)
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, -1.4, 0, -1] }, lines = ['ab2', 'bc', 'Ma', 'Mb', 'Mc'];
    for (const x of ['a', 'b']) expect(step(at, lines, [`N>${x}`, `${x}-M>M`]).said, x).toEqual([LIGAND_UNDRAWN]);
    for (const x of ['a', 'b']) expect(step(at, lines, [`N>${x}`, 'a-b>M']).said, x).toEqual([]);
  });
  it('leaves two double bonds of five carbons drawn with a bond and a half between them', () => {
    const five: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], d: [6, 2.6, 0.5], e: [6, 3.46, 0], M: [26, 1.73, 2], N: [8, -1.4, 0, -1] }, bonds = ['ab1.5', 'bc1.5', 'cd1.5', 'de1.5', 'Ma', 'Mb', 'Mc', 'Md', 'Me'];
    expect(step(five, bonds, ['N>a', 'a-M>M'])).toEqual(fine('Mb Mc Md Me Na ab bc2 cd de2', 'M-'));
    expect(step(five, bonds, ['N>c', 'c-M>M'])).toEqual(fine('Ma0.5 Mb0.5 Md0.5 Me0.5 Nc ab2 bc cd de2', 'M-'));
    // (in a ring of six, its sixth atom outside the chain)
    expect(step({ ...five, f: [6, 1.73, -1.5] }, [...bonds, 'ef', 'af'], ['N>a', 'a-M>M'])).toEqual(fine('Mb Mc Md Me Na ab af bc2 cd de2 ef', 'M-'));
  });
  it('leaves a ring with a circle, and a carboxylate drawn with a bond and a half to each O, as drawn when the metal goes', () => {
    const ring: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], d: [6, 1.73, -1], e: [6, 0.87, -1.5], f: [6, 0, -1], M: [46, -1, 0.5] };
    expect(step(ring, ['ab1.5', 'bc1.5', 'cd1.5', 'de1.5', 'ef1.5', 'af1.5', 'Ma'], ['a-M>M']).bonds).toBe('ab1.5 af1.5 bc1.5 cd1.5 de1.5 ef1.5');
    expect(step({ a: [8, 0, 0], b: [6, 0.87, 0.5], c: [8, 1.73, 0], M: [46, 0.87, -1] }, ['ab1.5', 'bc1.5', 'Ma', 'Mc'], ['a-M>a']).bonds).toBe('Mc ab1.5 bc1.5');
  });
  it('refuses a fifth bond at the far end of an allyl, however the metal is drawn on it', () => {
    const four: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, -1.4, 0, -1], e: [6, 3, 0], f: [6, 4, 0] };
    for (const lines of [['Ma', 'Mb', 'Mc'], ['M:abc']]) {
      for (const arrows of [['N>c'], ['e-f>c'], ['N>a', 'a-b>M', 'e-f>c']]) expect(step(four, ['ab2', 'bc', 'ef2', ...lines], arrows).said.join(), `${lines} ${arrows}`).toMatch(/more than an octet/);
      // (its bond to the metal taken by an arrow, there is room)
      if (lines.length > 1) expect(step(four, ['ab2', 'bc', 'ef2', ...lines], ['e-f>c', 'c-M>M']).said).toEqual([]);
      // (drawn with single bonds, it is counted by its Kekulé form)
      expect(step(four, ['ab', 'bc', 'ef2', ...lines], ['N>c']).said.join(), `${lines}`).toMatch(/more than an octet/);
    }
  });
  it('leaves the hydrogens of the rest of an allyl when an arrow takes one end off the metal', () => {
    // (the two carbons left on the metal are an alkene on it, held by partial bonds, which take the place of no hydrogen)
    const four: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, 3, 0, -1] };
    expect(step(four, ['ab2', 'bc', 'Ma', 'Mb', 'Mc'], ['N>c', 'c-M>M'])).toEqual(fine('Ma0.5 Mb0.5 Nc ab2 bc', 'M-'));
  });
  it('keeps the other end of an allyl on the second of two metals that share it', () => {
    const got = step({ a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.3, 2], P: [46, 1.6, 2], N: [8, -1.4, 0, -1] }, ['ab2', 'bc', 'M:abc', 'P:abc'], ['N>a', 'a-b>M']);
    expect(got.bonds).toBe('Mb Na Pc ab bc');
  });
  it('keeps an alkyne on its metal by the pair it has left when the other goes to a second metal', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, 0.5], P: [78, -2, 0.9] };
    expect(step(at, ['ab3', 'Ma', 'Mb'], ['a-b>P']).bonds).toBe('Ma Mb Pb ab2');
    expect(step(at, ['ab3', 'M:ab'], ['a-b>P']).bonds).toMatch(/M/);
  });
  it('gives each of two pairs that go to the metal a carbon of its own', () => {
    expect(step({ a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, 0.9] }, ['ab3', 'Ma', 'Mb'], ['a-b>M', 'a-b>M'])).toEqual(fine('Ma Mb ab', 'a+ b+ M-2'));
    for (const lines of [['Ma', 'Mb', 'Mc'], ['M:abc']]) expect(step({ a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2] }, ['ab2', 'bc2', ...lines], ['a-b>M', 'b-c>M']), `${lines}`).toEqual(fine('Mb Mc ab bc', 'a+ b+ M-2'));
  });
});

describe('Draw Next Intermediate of a bond whose pair goes to an atom beyond it', () => {
  it('bonds the end that the other arrows leave room at, not the nearer one', () => {
    // (the skeletons of bromine adding to an alkene as a bromonium ion, and of a pinacol's alkyl group that moves with its pair)
    expect(step({ a: [6, 0, 0], b: [6, 0, 1], X: [35, 1.5, 0.4], Y: [35, 2.7, 0.4] }, ['ab2', 'XY'], ['X>a', 'a-b>X', 'X-Y>Y'])).toEqual(fine('Xa Xb ab', 'X+ Y-'));
    expect(step({ O: [8, -1, 0], a: [6, 0, 0], b: [6, 1, 0], R: [6, 0, 1], L: [8, 2, 0, 1] }, ['Oa', 'ab', 'aR', 'bL'], ['O>O-a', 'a-R>b', 'b-L>L'])).toEqual(fine('Oa2 Rb ab', 'O+'));
    for (const y of [0.1, 0.9]) expect(step({ a: [6, 0, 0], b: [6, 0, 1], E: [35, 2, y], F: [35, 3, y], N: [8, -1.5, 0, -1] }, ['ab2', 'EF'], ['N>a', 'a-b>E', 'E-F>F']), `${y}`).toEqual(fine('Eb Na ab', 'F-'));
  });
});

describe('Draw Next Intermediate of several arrows at once', () => {
  it('gives one product whatever order the arrows are drawn in', { timeout: 60000 }, () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.7, 2] }, d: Record<string, Place> = { ...at, d: [6, 2.6, 0.5] }, two: Record<string, Place> = { a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, 0.6], P: [78, -2, 0.7] };
    const drawings: [Record<string, Place>, string[], string[]][] = [];
    for (const lines of [['M:abcd'], ['Ma', 'Mb', 'Mc', 'Md']]) drawings.push([d, ['ab2', 'bc', 'cd2', ...lines], ['M']]);
    for (const lines of [['M:abc'], ['Ma', 'Mb', 'Mc']]) drawings.push([at, ['ab2', 'bc', ...lines], ['M']], [at, ['ab2', 'bc2', ...lines], ['M']]);
    for (const lines of [['M:ab', 'P:ab'], ['Ma', 'Mb', 'Pa', 'Pb'], ['Ma', 'Mb']]) for (const n of [2, 3]) drawings.push([two, [`ab${n}`, ...lines], ['M', 'P']]);
    let pairs = 0;
    for (const [atoms, bonds, metals] of drawings) {
      const carbons = Object.keys(atoms).filter((x) => !metals.includes(x)), pi = bonds.filter((b) => /[23]$/.test(b)).map((b) => `${b[0]}-${b[1]}`), lines = bonds.filter((b) => /^[MP][a-d]$/.test(b)).map((b) => `${b[0]}-${b[1]}`);
      const arrows = [...pi, ...lines].flatMap((f) => [...metals, ...carbons].map((t) => `${f}>${t}`)).concat(pi.flatMap((f) => lines.filter((l) => f.includes(l[2])).map((l) => `${f}>${l}`)));
      for (const [i, p] of arrows.entries()) for (const [j, q] of arrows.slice(i).entries()) {
        // (every pair takes a minute: one in eleven, others for each drawing)
        if ((i * 3 + j) % 11) continue;
        const [one, other] = [step(atoms, bonds, [p, q]), step(atoms, bonds, [q, p])].map((x) => ({ ...x, said: [...x.said].sort() }));
        pairs++;
        expect(one, `${bonds} ${p} ${q}`).toEqual(other);
      }
    }
    expect(pairs).toBeGreaterThan(120);
  });
  it('gives one product of an enyne or a diyne on two metals, whatever order the arrows are drawn in', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 1, 0], c: [6, 2, 0], d: [6, 3, 0], M: [46, 1.5, 2], P: [78, 1.5, -2] };
    for (const cd of ['cd2', 'cd3']) for (const arrows of [['a-b>M', 'c-d>M'], ['a-b>M', 'c-d>P'], ['c-d>P', 'a-b>P']]) {
      const [one, other] = [arrows, [...arrows].reverse()].map((x) => step(at, ['ab3', 'bc', cd, 'M:abcd', 'P:abcd'], x));
      expect(one, `${cd} ${arrows}`).toEqual(other);
      // (no metal is on the middle of the two as well as on one of them)
      expect(one.bonds, `${cd} ${arrows}`).not.toMatch(/\(\w+\)([MP]).* \1[a-d]\b/);
    }
  });
  it('moves a group on a single bond to the atom beside it that the arrow points at', () => {
    // (the skeleton of a 1,2-methyl shift in a carbocation, and of one as the leaving group goes)
    for (const x of [-0.5, 0, 0.6]) {
      const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 1, 0, 1], R: [6, x, 1] };
      expect(step(at, ['ab', 'aR'], ['a-R>b']), `${x}`).toEqual(fine('Rb ab', 'a+'));
      expect(step({ ...at, b: [6, 1, 0], L: [17, 2, 0] }, ['ab', 'aR', 'bL'], ['a-R>b', 'b-L>L']), `${x}`).toEqual(fine('Rb ab', 'a+ L-'));
    }
    // (but a double bond's pair goes into the bond beside it, an allyl cation's)
    expect(step({ a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0, 1] }, ['ab2', 'bc'], ['a-b>c'])).toEqual(fine('ab bc2', 'a+'));
  });
  it('takes the two pairs of a middle atom from its two bonds, one to each end', () => {
    expect(step({ a: [6, 0, 0], b: [6, 1, 0], c: [6, 2, 0], T: [6, 1, 1.2, 1], U: [6, 1, -1.2, 1] }, ['ab', 'bc'], ['a-b>T', 'b-c>U']).bonds).not.toBe('Tb Ub');
  });
  it('breaks a bond to the metal that an arrow takes, beside a double bond that goes to the metal', () => {
    held((ab, lines, says) => { if (lines.length === 3) expect(step({ ...ab, O: [8, 0, 2.2, -1] }, lines, ['O>b', 'a-b>M', 'b-M>M']).bonds, says).toBe('Ma Ob ab'); });
  });
  it('moves the group, not the metal it is on, to the atom its bond to the metal points at', () => {
    // (the skeleton of a methyl on a metal that moves to a carbonyl beside it)
    for (const x of [1, 1.6]) expect(step({ R: [6, x, 1.2], C: [6, 1, 0], O: [8, 2, 0], M: [46, 0, 0.3] }, ['MR', 'MC', 'CO2'], ['M-R>C', 'C-O>O']), `${x}`).toEqual(fine('CM CO CR', 'O- M+'));
  });
  it('keeps the bond between two metals when the pair of a carbene on one goes into its bond to the other', () => {
    const at: Record<string, Place> = { W: [74, 0, 0], C: [6, 0.7, 1.2], F: [26, 1.4, 0] };
    expect(step(at, ['WC2', 'CF', 'WF'], ['W-C>C-F'])).toEqual(fine('CF2 CW FW', 'W+ F-'));
  });
  it('refuses a fourth bond beside a lone pair on an allyl drawn with lines as on one bonded by its middle', () => {
    const atoms: Record<string, Place> = { a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], O: [8, -1.4, 0, -1], e: [6, 1.2, -1.2], f: [6, 1.2, -2.2] };
    for (const lines of [['Ma', 'Mb', 'Mc'], ['M:abc']]) expect(step(atoms, ['ab2', 'bc', 'ef2', ...lines], ['O>a', 'a-b>M', 'e-f>b']).said.length, `${lines}`).toBeGreaterThan(0);
  });
  it('keeps the second metal on the middle of an alkyne that gives one pair to the first', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, 0.4], P: [78, -2, 0.6] };
    expect(step(at, ['ab3', 'M:ab', 'P:ab'], ['a-b>M']).bonds).toBe('(ab)P Ma ab2');
  });
  it('warns about an alkene drawn with a line to each carbon when its pair goes to another metal, as to its own', () => {
    const at: Record<string, Place> = { a: [6, 0, 0], b: [6, 0, 1], M: [46, 2, 0.4], P: [78, -2, 0.6] };
    for (const to of ['M', 'P']) { step(at, ['ab2', 'Ma', 'Mb'], [`a-b>${to}`]); expect(warned.join(), to).toMatch(/too few H/); }
    step(at, ['ab2', 'M:ab'], ['a-b>P']);
    expect(warned).toEqual([]);
  });
  it('leaves the far end of an allene on a metal its hydrogens', () => {
    for (const lines of [['M:abc'], ['Ma', 'Mb', 'Mc']]) expect(step({ a: [6, 0, 0], b: [6, 0.87, 0.5], c: [6, 1.73, 0], M: [46, 0.87, 2], N: [8, -1.4, 0, -1] }, ['ab2', 'bc2', ...lines], ['N>a', 'a-b>M']).bonds, `${lines}`).toBe('Mb Na ab bc2');
  });
});
