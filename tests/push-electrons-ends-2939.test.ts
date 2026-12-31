// @vitest-environment jsdom
//
// Draw Next Intermediate where several arrows meet at a double bond (coordinators #2920 and #2939): which end of it takes its pair to a metal or another atom, and what
// held it to the metal before. Made-up skeletons, so no source is needed: the arrows say where each pair goes, and every atom's electrons are counted.

import { describe, expect, it } from 'vitest';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { Doc, type Arrow, type Atom } from '../src/model';

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
/**
 * A step from a list of atoms (name, element, place, charge or 'dot'), bonds "ab" or "ab2", hapto bonds "M:ab", and arrows "from>to": an atom "a", a bond "a-b" or a gap
 * "a_b"; "half" before one is a fishhook. What it says and the bonds and charges after.
 */
const step = (atoms: Record<string, [number, number, number, (number | 'dot')?]>, bonds: string[], arrows: string[]) => {
  const doc = new Doc(), id: Record<string, number> = {};
  const pair = (t: string) => [id[t[0]], id[t[1]]] as const;
  doc.edit('Draw', () => {
    for (const [n, [z, x, y, c]] of Object.entries(atoms)) id[n] = doc.addAtom(100 + x * 14.4, 100 - y * 14.4, z, c === 'dot' ? { radical: 'doublet' } : { charge: c ?? 0 } as Partial<Atom>).id;
    for (const b of bonds) if (b[1] === ':') bondHapto(doc, id[b[0]], [...b.slice(2)].map((n) => id[n])); else doc.addBond(...pair(b), Number(b[2] ?? 1));
  });
  const end = (t: string): PushEnd => { const [p, q] = [id[t[0]], id[t[2]]]; return t.length === 1 ? { kind: 'atom', id: p } : t[1] === '-' ? { kind: 'bond', id: doc.bondBetween(p, q)!.id } : { kind: 'gap', a1: p, a2: q }; };
  doc.edit('Arrows', () => {
    for (const a of arrows) {
      const [from, to] = a.replace('half ', '').split('>').map(end), p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: false })!;
      doc.addArrow({ ...ARROW, ...(a.startsWith('half') ? { headStyle: 'half' as never } : {}), tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
    }
  });
  const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, r) ?? new Doc();
  const name = (x: number) => Object.keys(id).find((n) => id[n] === x) ?? `(${(out.atoms.get(x)?.multi ?? []).map((m) => name(m)).join('')})`;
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
