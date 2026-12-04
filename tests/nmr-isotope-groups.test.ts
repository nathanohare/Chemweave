import { describe, expect, it } from 'vitest';
import { protonGroups, type JGraph } from '../src/chem/nmr/coupling';
import { envCodes, groupKeys } from '../src/chem/nmr/env';
import { nmrRows } from '../src/ui/nmr-panel';
import type { NamerGraph } from '../src/chem/namer-graph';

// FCC[18F]: F0–C1H2–C2H2–18F3. Only 19F couples to H here (19F is 100% of natural fluorine, spin
// 1/2; 18F is spin 1 and short-lived: IUPAC, Nuclear spin properties, Pure Appl. Chem. 2001, 73,
// 1795). So the CH2 next to 19F has the large geminal H–F coupling (2J(H,F) 46.4 Hz in CH3F:
// Pretsch, Structure Determination of Organic Compounds, 4th ed., H–F couplings) and the CH2 next
// to 18F has only the smaller vicinal one to the far 19F. (The values compared are the app's own
// table entries for the two kinds of coupling, told apart by size: geminal over 40 Hz.)
const g: JGraph = {
  atoms: [{ el: 'F', arom: false, h: 0 }, { el: 'C', arom: false, h: 2 }, { el: 'C', arom: false, h: 2 }, { el: 'F', arom: false, h: 0, iso: 18 }],
  bonds: [{ u: 0, v: 1, o: 1 }, { u: 1, v: 2, o: 1 }, { u: 2, v: 3, o: 1 }],
};
const env = (x: JGraph) => ({ atoms: x.atoms.map((a) => ({ ...a, q: 0 })), bonds: x.bonds });
const last = () => envCodes(env(g)).map((c) => c[c.length - 1]);

describe('isotope labels in NMR groups (coordinators #459)', () => {
  it('the two CH2 of FCC[18F] are two proton groups, the 19F one split by fluorine', () => {
    // (envCodes leaves isotopes out, so both CH2 share a code)
    const codes = last();
    expect(codes[1]).toBe(codes[2]);
    const gs = protonGroups(g, [NaN, 4.6, 4.6, NaN], codes);
    const at = (i: number) => gs.find((x) => x.atoms.includes(i))!;
    expect(at(1)).not.toBe(at(2));
    expect(at(1).j.some((j) => j > 40)).toBe(true);
    expect(at(2).j.some((j) => j > 40)).toBe(false);
    // atom order doesn't matter: the same with the 18F written first
    const rev: JGraph = { atoms: [...g.atoms].reverse(), bonds: g.bonds.map(({ u, v, o }) => ({ u: 3 - u, v: 3 - v, o })) };
    const gr = protonGroups(rev, [NaN, 4.6, 4.6, NaN], [...codes].reverse());
    expect(gr.find((x) => x.atoms.includes(2))!.j.some((j) => j > 40)).toBe(true);
    expect(gr.find((x) => x.atoms.includes(1))!.j.some((j) => j > 40)).toBe(false);
  });
  it('a label naming the natural isotope ([19F]) is no label, and atoms far from a label group as before', () => {
    const nat: JGraph = { ...g, atoms: g.atoms.map((a, i) => (i === 3 ? { ...a, iso: 19 } : { ...a })) };
    expect(groupKeys(env(nat), last())).toEqual(last());
    // a 16-carbon chain labeled 13C at one end: C7 and C8, 7 and 8 bonds from the label, stay one group
    const n = 16;
    const chain = { atoms: Array.from({ length: n }, (_, i) => ({ el: 'C', q: 0, arom: false, h: i === 0 || i === n - 1 ? 3 : 2, ...(i === 0 ? { iso: 13 } : {}) })),
      bonds: Array.from({ length: n - 1 }, (_, i) => ({ u: i, v: i + 1, o: 1 })) };
    const plain = envCodes(chain).map((c) => c[c.length - 1]);
    const keys = groupKeys(chain, plain);
    expect(keys[7]).toBe(keys[8]);
    // and the ends differ: the labeled methyl and the plain one
    expect(keys[0]).not.toBe(keys[n - 1]);
  });
  it('the table gives each CH2 a row of its own', () => {
    const ng = { atoms: g.atoms.map((a) => ({ ...a, q: 0, iso: a.iso ?? 0 })), bonds: g.bonds } as unknown as NamerGraph;
    const rows = nmrRows(ng, g.atoms.map(() => ({ c13: null, h1: null })) as never);
    const ch2 = rows.filter((r) => r.atoms.includes(1) || r.atoms.includes(2));
    expect(ch2).toHaveLength(2);
  });
  it.each([0, 1])('keeps the symmetry of singly labeled benzene in Kekulé form %i', (phase) => {
    // Benzene symmetry: OpenStax Organic Chemistry, §15.2, Structure and Stability of Benzene.
    // 13C: NIST Atomic Weights and Isotopic Compositions for Carbon.
    const ng: NamerGraph = {
      atoms: Array.from({ length: 6 }, (_, i) => ({
        el: 'C', q: 0, iso: i === 0 ? 13 : 0, legacy: null, cip: null, tag: null, arom: true, xh: 0, h: 1, rad: 0, deg: 3,
      })),
      bonds: Array.from({ length: 6 }, (_, i) => ({ u: i, v: (i + 1) % 6, o: (i + phase) % 2 ? 1 : 2, ez: null, ring: true })),
    };
    const codes = envCodes(ng).map((c) => c[c.length - 1]);
    const shifts = ng.atoms.map((a, atom) => ({ atom, c13: null, h1: null, hCount: a.h }));
    const expected = [[0], [1, 5], [2, 4], [3]];
    expect(nmrRows(ng, shifts).map((r) => r.atoms)).toEqual(expected);
    expect(protonGroups(ng, ng.atoms.map(() => 0), codes).map((r) => r.atoms)).toEqual(expected);
  });
});
