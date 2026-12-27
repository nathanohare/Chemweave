// @vitest-environment jsdom

// Metal complexes and Electron Count (coordinators #2233), read by the real chemistry engine. One describe for each line
// of changes/c-metals-2233.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { StructureChecks } from '../src/chem/warnings';
import { Doc, type Atom, type Bond } from '../src/model';

type At = [z: number, x: number, y: number, more?: Partial<Atom>];
type Bd = [a: number, b: number, order?: number, more?: Partial<Bond>];
function drawn(atoms: At[], bonds: Bd[]) {
  const doc = new Doc(), ids: number[] = [];
  doc.edit('Draw', () => {
    for (const [z, x, y, more] of atoms) ids.push(doc.addAtom(x, y, z, more ?? {}).id);
    for (const [a, b, order, more] of bonds) doc.addBond(ids[a], ids[b], order ?? 1, 'solid', more ?? {});
  });
  return { doc, ids };
}
const read = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null; formula: string }[]);
const smiles = async (doc: Doc) => (await read(doc)).map((s) => s.smiles).join('.');
/** Oxidation state, d electrons, electron count, L and X of each metal, from atom `i`. */
const counts = ({ doc, ids }: ReturnType<typeof drawn>, i = 0) => countElectrons(doc, ids[i]).map((c) => [c.oxidation, c.dn, c.electrons, c.l, c.x]);
const warnings = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return [...c.atoms.values()].flat(); };

/** One ligand, contracted from `group` (or its plain label), on a metal, or between two of them. */
const on = (z: number, charge: number, label: string, group?: string, metals = 1) => drawn(
  [[6, 14, 12, { label, group }], [z, 0, 0, { charge }], ...(metals > 1 ? [[z, 28, 0, { charge }] as At] : [])], [[0, 1], ...(metals > 1 ? [[0, 2] as Bd] : [])]);
const ACAC = '[O-]C(C)=CC(C)=O', SALEN = '[O-]c1ccccc1C=NCCN=Cc1ccccc1[O-]', OX = '[O-]C(=O)C(=O)[O-]';

describe('a contracted anion between two metals', () => {
  it('leaves both in the same oxidation state', () => {
    // no source needed: copper(II) is d⁹ on both sides, 9 + 4 with acac or oxalate and 9 + 8 with salen
    for (const [label, group, e] of [['acac', ACAC, 13], ['salen', SALEN, 17], ['ox', OX, 13]] as const) {
      expect(counts(on(29, 2, label, group, 2), 1).map((c) => c.slice(0, 3)), label).toEqual([[2, 9, e], [2, 9, e]]);
    }
    // (with the neutral label and neutral copper as before)
    expect(counts(on(29, 0, 'salen', undefined, 2), 1).map((c) => c[0])).toEqual([2, 2]);
  });
  it('says nothing of a charge away from the metal', () => {
    const { doc, ids } = on(29, 2, 'salen', SALEN, 2);
    expect(countElectrons(doc, ids[1]).flatMap((c) => c.notes ?? []).join()).not.toMatch(/away from the metal/);
  });
});

describe('a ring N or P on a metal, drawn with a circle', () => {
  const ring = (at: number[], orders: number[]) => drawn(
    [[30, 0, 28], [17, 0, 44], ...at.map((z, k): At => [z, 14 * Math.sin(k * 2 * Math.PI / at.length), 12 * Math.cos(k * 2 * Math.PI / at.length)])],
    [[0, 1], [0, 2], ...orders.map((o, k): Bd => [k + 2, (k + 1) % at.length + 2, o])]);
  it('is X for a pyrrolide, as with alternating bonds', () => {
    // no source needed: zinc(II) d¹⁰ with two X ligands, 10 + 4
    for (const z of [7, 15]) {
      expect(counts(ring([z, 6, 6, 6, 6], [1, 2, 1, 2, 1]))).toEqual([[2, 10, 14, 0, 2]]);
      expect(counts(ring([z, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5]))).toEqual([[2, 10, 14, 0, 2]]);
    }
  });
  it('and L for a pyridine, or for an imidazole or oxazole that has a methyl or an O too', () => {
    // no source needed: each gives zinc the N's lone pair, whatever order its atoms were drawn in
    for (const first of ['N', 'O']) for (let turn = 0; turn < 5; turn++) for (const way of [1, -1]) {
      const zs = [first === 'N' ? 7 : 8, 6, 7, 6, 6], order = [0, 1, 2, 3, 4].map((k) => (turn + way * k + 5) % 5);
      const xy = (k: number) => [14 * Math.sin(k * 2 * Math.PI / 5), 12 * Math.cos(k * 2 * Math.PI / 5)] as const;
      const made = drawn([...order.map((k): At => [zs[k], ...xy(k)]), [30, 40, 0], [17, 60, 0], ...(first === 'N' ? [[6, 0, 40] as At] : [])],
        [...[0, 1, 2, 3, 4].map((k): Bd => [order.indexOf(k), order.indexOf((k + 1) % 5), 1.5]), [order.indexOf(2), 5], [5, 6], ...(first === 'N' ? [[order.indexOf(0), 7] as Bd] : [])]);
      expect(counts(made, 5)[0].slice(3), `${first} ${order}`).toEqual([1, 1]);
    }
    expect(counts(ring([7, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]))[0].slice(3)).toEqual([1, 1]);
  });
});

describe('a contracted chelate anion', () => {
  it('is counted by its name', () => {
    // no source needed: zinc(II) d¹⁰ with nacnac⁻, LX, 10 + 4, and with a porphyrin's 2−, L₂X₂, 10 + 8
    expect(counts(on(30, 2, 'nacnac', '[N-](C)C(C)=CC(C)=NC'), 1)).toEqual([[2, 10, 14, 1, 1]]);
    expect(counts(on(30, 2, 'TPP', '[N-]1C2=CC3=NC(=CC4=CC=C([N-]4)C=C4C=CC(=N4)C=C1C=C2)C=C3'), 1)).toEqual([[2, 10, 18, 2, 2]]);
    // cobalt(II) d⁷ with four donors, 7 + 8, one of them X where one OH is left
    expect(counts(on(27, 2, 'salen', SALEN), 1)).toEqual([[2, 7, 15, 2, 2]]);
    expect(counts(on(27, 2, 'salen', SALEN.replace(/\[O-\]$/, 'O')), 1)).toEqual([[2, 7, 15, 3, 1]]);
    // (not any group under the name)
    expect(counts(on(30, 2, 'nacnac', 'O(C)C'), 1)[0].slice(3)).toEqual([1, 0]);
  });
});

describe('a silyl group in a metal label', () => {
  it('leaves an imido, alkylidene or alkylidyne its own bonds', () => {
    // no source needed: as with a methyl in place of the silyl, X₂ for NR and CHR, X₃ for CR (Green, J. Organomet. Chem. 1995, 500, 127)
    for (const [text, l, x] of [['WNSiMe3Cl4', 0, 6], ['VNSiMe3Cl3', 0, 5], ['TaCHSiMe3', 0, 2], ['WCSiMe3', 0, 3]] as const) expect(counts(drawn([[74, 0, 0, { label: text }]], []))[0].slice(3), text).toEqual([l, x]);
  });
  it('is part of the ligand it is on', () => {
    // no source needed: one X ligand each; two with the chloride
    for (const text of ['PdCH2SiMe3', 'PdOSiMe3', 'PdNHSiMe3', 'PdCH2SiMe2Ph', 'PdCH2GeMe3', 'PdCH2SnMe3', 'PdCH2Si(CH3)3', 'PdOSi(CH3)3', 'PdCH2SiPh2(CH3)']) expect(counts(drawn([[46, 0, 0, { label: text }]], []))[0].slice(3), text).toEqual([0, 1]);
    expect(counts(drawn([[46, 0, 0, { label: 'PdCH2SiMe3Cl' }]], []))[0].slice(3)).toEqual([0, 2]);
  });
});

describe('a carboxylate typed from its O with a minus', () => {
  const bridged = (label: string) => drawn([[46, 0, 0, { charge: 2 }], [46, 40, 0, { charge: 2 }], [8, 20, 14, { label }], [8, 20, -14, { label }]], [[0, 2], [1, 2], [0, 3], [1, 3]]);
  it('has its charge on the O', async () => {
    // no source needed: palladium(II) acetate's bridges, as OAc- is read
    for (const label of ['O2CMe-', 'O2CCF3-', 'O2CPh-', 'O2CtBu-', 'OCOMe-', 'O2CNMe2-', 'O2COMe-', 'O2CCH2OH-']) expect(counts(bridged(label)).map((c) => c[0]), label).toEqual([2, 2]);
    // (each the same structure as its group's own name)
    for (const [label, same] of [['O2CMe-', 'OAc-'], ['O2CCF3-', 'OCOCF3-'], ['O2CPh-', 'OBz-'], ['OSO2CF3-', 'OTf-']]) {
      const drawnAs = await smiles(bridged(label).doc);
      expect(drawnAs, label).toContain('[O-]');
      expect(drawnAs, label).toBe(await smiles(bridged(same).doc));
      const lone = (text: string) => smiles(drawn([[8, 0, 0, { label: text }]], []).doc);
      expect(await lone(label), label).toBe(await lone(same));
      expect(warnings(drawn([[8, 0, 0, { label }]], []).doc), label).toEqual([]);
    }
  });
});

describe('a label on a metal that starts with CH3', () => {
  const pt = (label: string) => drawn([[78, 0, 0], [6, 14, 0, { label }]], [[0, 1]]);
  it('is bonded by its other end', async () => {
    // no source needed: one X ligand each, the same group as its usual name
    for (const [label, same] of [['CH3O', 'OMe'], ['CH3S', 'SMe'], ['CH3NH', 'NHMe'], ['CH3CH2O', 'OEt'], ['CH3CH2', 'Et'], ['CH3OCH2', 'CH2OMe'], ['CH3NMe', 'NMe2'], ['CH3CHCH3', 'iPr'], ['CH3CMe2', 'tBu']]) {
      expect(await smiles(pt(label).doc), label).toBe(await smiles(pt(same).doc));
      expect(counts(pt(label))[0].slice(3), label).toEqual([0, 1]);
      expect(warnings(pt(label).doc), label).toEqual([]);
    }
  });
  it('bridges two metals by its O', async () => {
    const two = (label: string) => drawn([[78, 0, 0], [78, 40, 0], [8, 20, 14, { label }]], [[0, 2], [1, 2]]);
    // no source needed: X on one metal and the O's lone pair on the other, as OMe
    expect(await smiles(two('CH3O').doc)).toBe(await smiles(two('OMe').doc));
    expect(counts(two('CH3O')).map((c) => c.slice(3))).toEqual(counts(two('OMe')).map((c) => c.slice(3)));
  });
  it('shows the group and its place in the tooltip', () => {
    const tip = (label: string) => { const { doc, ids } = pt(label), a = doc.atoms.get(ids[1])!; return labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a))?.formula; };
    // no source needed: methoxide and ethoxide, one bond each
    expect([tip('CH3O'), tip('CH3CH2O'), tip('OEt')]).toEqual(['CH3O', 'C2H5O', 'C2H5O']);
  });
  it('but not one that is a whole molecule', () => {
    // no source needed: each gives a lone pair, L
    for (const label of ['CH3OH', 'CH3NH2', 'CH3CN']) expect(counts(pt(label))[0].slice(3), label).toEqual([1, 0]);
  });
});

/** A ring or chain of carbons bonded to a metal by its middle. */
function onMiddle(z: number, orders: number[], open = false, label?: string) {
  const n = open ? orders.length + 1 : orders.length;
  const { doc, ids } = drawn([[z, 0, 60, label ? { label } : {}], ...Array.from({ length: n }, (_, i): At => [6, 14 * Math.cos(i * 2 * Math.PI / n), 14 * Math.sin(i * 2 * Math.PI / n)])], orders.map((o, i): Bd => [i + 1, (i + 1) % n + 1, o]));
  doc.edit('Hapto', () => bondHapto(doc, ids[0], ids.slice(1)));
  return doc;
}

describe('a ligand drawn with a line to each atom', () => {
  it('says nothing of an atom on a bond', () => {
    for (const [orders, open] of [[[2, 1, 2, 1, 2, 1], false], [[2, 1, 2], true], [[2, 1, 2, 1, 1], false]] as const) {
      const doc = onMiddle(24, [...orders], open);
      doc.edit('Split', () => { for (const b of [...doc.bonds.values()].filter((x) => haptoEnd(doc, x))) splitHapto(doc, b.id); });
      // (the metal straight above the ligand, in line with some of its atoms)
      doc.edit('Move', () => { const m = [...doc.atoms.values()].find((a) => a.z === 24)!, [p, q] = [...doc.atoms.values()].filter((a) => a.z === 6); doc.updateAtom(m.id, { x: p.x + 4 * (p.x - q.x), y: p.y + 4 * (p.y - q.y) }); });
      expect(warnings(doc).filter((w) => /sits on a bond/.test(w))).toEqual([]);
    }
  });
});

describe('a Cp on aluminum or magnesium', () => {
  it('leaves the metal no hydrogens', async () => {
    // no source needed: one C5H5 ring and the metal
    for (const [z, label, want] of [[13, undefined, 'C5H5Al'], [13, 'Al', 'C5H5Al'], [12, undefined, 'C5H5Mg'], [31, undefined, 'C5H5Ga']] as const) {
      expect((await read(onMiddle(z, [2, 1, 2, 1, 1], false, label)))[0].formula, `${want} ${label}`).toBe(want);
    }
  });
});

describe('a ligand written before the metal in a label', () => {
  it('has no bond too many', () => {
    const text = (label: string, beginAttach: number) => warnings(drawn([[6, 0, 0, { label }], [6, 30, 0]], [[0, 1, 1, { beginAttach }]]).doc);
    expect(text('NH3PtCH2', 5)).toEqual([]);
    expect(text('H3NPtCl', 3)).toEqual([]);
    // (five bonds are still too many)
    expect(text('NH4PtCH2', 5).join()).toMatch(/N in/);
  });
});
