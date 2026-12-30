// @vitest-environment jsdom
//
// Wrong chemistry read from drawings, arrows, reports and records (coordinators #2757).

import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { createRequire } from 'node:module';
import { Doc, type Arrow, type Atom } from '../src/model';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { leftOutStereo } from '../src/chem/left-out-stereo';
import { bondHapto } from '../src/chem/hapto';
import { implicitHydrogens } from '../src/chem/elements';
import { makeRoomForPair } from '../src/chem/lone-pairs';
import { pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { readVaporPressure } from '../src/chem/source-values';
import { readQmOutput } from '../src/chem/qm-output';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { addMolfile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { polymerForm } from '../src/chem/polymer-smiles';
import { bracketsAround } from '../src/objects';
import { build, systemOf } from './orbital-kit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };

/** A square planar metal with these ligands round it in order, each a chain of [element, order of the bond before it]. */
function square(z: number, ligands: [number, number][][]): string {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const metal = doc.addAtom(0, 0, z).id;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => {
      let last = metal;
      ligands[i].forEach(([el, order], k) => { const a = doc.addAtom(x * 14 * (k + 1), y * 14 * (k + 1), el).id; doc.addBond(last, a, order); last = a; });
    });
  });
  return leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock);
}

describe('cis and trans square planar complexes', () => {
  // (a cyanide, an alkynyl and a vinyl are X ligands, one electron each: Hartwig, Organotransition Metal Chemistry, 2010, ch. 1,
  // so Pt with two of them and two ammines is Pt(II), d8, square planar)
  it('are told apart with two cyanides, alkynyls or vinyls', () => {
    const N: [number, number][] = [[7, 1]];
    for (const x of [[[6, 1], [7, 3]], [[6, 1], [6, 3], [6, 1]], [[6, 1], [6, 2]]] as [number, number][][]) {
      const cis = square(78, [x, x, N, N]), trans = square(78, [x, N, x, N]);
      expect(cis).not.toBe('');
      expect(cis).not.toBe(trans);
    }
  });
  it('a carbonyl is still no such ligand: Pt(CO)2(NH3)2 with no charge is not Pt(II)', () => {
    const CO: [number, number][] = [[6, 1], [8, 3]], N: [number, number][] = [[7, 1]];
    expect(square(78, [CO, CO, N, N])).toBe('');
  });
});

describe('a Cp ring with a group typed on one atom', () => {
  it('keeps its minus with t-Bu and i-Pr as with tBu and iPr', () => {
    const cp = (label: string) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const ring = Array.from({ length: 5 }, (_, i) => doc.addAtom(100 + 14 * Math.cos(1.2566 * i), 100 + 14 * Math.sin(1.2566 * i), 6, i ? {} : { label }).id);
        ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 5], 1.5, 'solid', { circle: true }));
        bondHapto(doc, doc.addAtom(100, 150, 26).id, ring);
      });
      return smilesOf(doc);
    };
    expect(cp('C(tBu)')).toMatch(/\[c-\]/);
    expect(cp('C(t-Bu)')).toBe(cp('C(tBu)'));
    expect(cp('C(i-Pr)')).toBe(cp('C(iPr)'));
  });
});

describe('Lone Pair', () => {
  const hydrogens = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return implicitHydrogens(a.z, doc.valenceSum(id), a.charge); };
  it('still pairs the odd electron of a sulfur, phosphorus or iodine radical', () => {
    // (no source needed: an electron added to a radical makes its anion, CH3S• to CH3S−, with nothing else changed)
    for (const [z, n, charge] of [[16, 1, 0], [34, 1, 0], [15, 2, 0], [33, 2, 0], [53, 0, 0], [16, 2, 1], [6, 3, 0], [7, 2, 0], [8, 1, 0]]) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const x = doc.addAtom(100, 100, z, { radical: 'doublet', ...(charge ? { charge } : {}) }).id;
        for (let i = 0; i < n; i++) doc.addBond(x, doc.addAtom(100 + 14 * Math.cos(i * 2), 100 + 14 * Math.sin(i * 2), 6).id);
        const h = hydrogens(doc, x);
        expect(makeRoomForPair(doc, x, (id, to) => doc.updateAtom(id, { charge: to })), `${z}`).toBe(true);
        expect([doc.atoms.get(x)!.charge ?? 0, !!doc.atoms.get(x)!.radical, hydrogens(doc, x)], `${z}`).toEqual([charge - 1, false, h]);
      });
    }
  });
  // (no source needed: boron has three valence electrons, all in its three bonds)
  it('changes nothing on a neutral boron with three bonds, or a boron radical', () => {
    const at = (bonds: number[], more: Partial<Atom> = {}) => {
      const doc = new Doc();
      return doc.edit('Draw', () => {
        const b = doc.addAtom(100, 100, 5, more).id;
        bonds.forEach((order, i) => doc.addBond(b, doc.addAtom(100 + 14 * Math.cos(i * 2), 100 + 14 * Math.sin(i * 2), 6).id, order));
        const was = smilesOf(doc), did = makeRoomForPair(doc, b, (id, to) => doc.updateAtom(id, { charge: to }));
        return [did, smilesOf(doc) === was];
      });
    };
    expect(at([1, 1])).toEqual([false, true]);
    expect(at([1, 2])).toEqual([false, true]);
    expect(at([1, 1], { radical: 'doublet' })).toEqual([false, true]);
  });
});

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
/** Atoms at places with bonds, and arrows between ends. */
function step(atoms: [number, Partial<Atom>, number, number][], bonds: [number, number, number][], arrows: (ids: number[], bondIds: number[]) => [PushEnd, PushEnd][]) {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ids = atoms.map(([z, more, x, y]) => doc.addAtom(x, y, z, more).id), made = bonds.map(([a, b, o]) => doc.addBond(ids[a], ids[b], o).id);
    for (const [from, to] of arrows(ids, made)) {
      const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true })!;
      doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
    }
  });
  const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
  const out = productDrawing(doc, r);
  return { doc, out, errors: r.issues.filter((i) => i.level === 'error').map((i) => i.text) };
}

describe('Check Arrows', () => {
  // (no source needed: N and O with a full octet and no empty orbital take no fifth or fourth bond)
  it('refuses an arrow onto NH4+, NMe3+ or OH3+', () => {
    for (const [z, label] of [[7, 'NH4+'], [8, 'OH3+'], [7, 'HNMe3+']] as const) {
      const { errors } = step([[8, { charge: -1 }, 100, 100], [z, { label }, 130, 100]], [], ([o, n]) => [[{ kind: 'atom', id: o }, { kind: 'atom', id: n }]]);
      expect(errors.length, label).toBeGreaterThan(0);
    }
  });
  it('still takes one onto a CH3+', () => {
    expect(step([[8, { charge: -1 }, 100, 100], [6, { label: 'CH3+' }, 130, 100]], [], ([o, n]) => [[{ kind: 'atom', id: o }, { kind: 'atom', id: n }]]).errors).toEqual([]);
  });
  it('lets BH4− written as a label give its hydride', () => {
    const { errors } = step([[5, { label: 'BH4-' }, 100, 100], [6, {}, 130, 100], [8, {}, 150, 100], [6, {}, 130, 120]], [[1, 2, 2], [1, 3, 1]], ([b, c, o], [co]) => [[{ kind: 'atom', id: b }, { kind: 'atom', id: c }], [{ kind: 'bond', id: co }, { kind: 'atom', id: o }]]);
    expect(errors).toEqual([]);
  });
  it('refuses a second pair from a labeled amine, which has one', () => {
    const two = (label: string) => step([[7, { label }, 100, 100], [1, { charge: 1 }, 130, 100], [1, { charge: 1 }, 70, 100]], [], ([n, a, b]) => [[{ kind: 'atom', id: n }, { kind: 'atom', id: a }], [{ kind: 'atom', id: n }, { kind: 'atom', id: b }]]).errors;
    expect(two('NMe3')).toEqual([expect.stringContaining('than its N has lone pairs')]);
    // (of the atom that is joined, though the group has more)
    expect(two('NHNH2')).toEqual([expect.stringContaining('than its N has lone pairs')]);
    expect(two('OMe2')).toEqual([]);
  });
  it('drops an R or S read from a file where an arrow changes the atom’s bonds and not its charge', () => {
    const { out, errors } = step([[8, { charge: -1 }, 80, 100], [6, { stereoLabel: 'R' } as Partial<Atom>, 100, 100], [35, {}, 120, 100], [6, {}, 100, 80], [7, {}, 100, 120]], [[1, 2, 1], [1, 3, 1], [1, 4, 1]],
      ([o, c, br], [cBr]) => [[{ kind: 'atom', id: o }, { kind: 'atom', id: c }], [{ kind: 'bond', id: cBr }, { kind: 'atom', id: br }]]);
    expect(errors).toEqual([]);
    expect([...out!.atoms.values()].filter((a) => a.stereoLabel)).toEqual([]);
  });
});

describe('a curved arrow on an η²-alkene', () => {
  it('starts at the C=C, not at the point in its middle', () => {
    const doc = new Doc();
    const cc = doc.edit('Draw', () => {
      const [a, b, m] = [doc.addAtom(100, 100, 6).id, doc.addAtom(100, 114, 6).id, doc.addAtom(130, 107, 78).id], id = doc.addBond(a, b, 2).id;
      bondHapto(doc, m, [a, b]);
      return id;
    });
    expect(pushEndAt(doc, plainMeasure(doc), { x: 100, y: 107 })).toEqual({ kind: 'bond', id: cc });
  });
});

describe('a vapor pressure range written with powers of ten', () => {
  // (no source needed: made-up readings; 1.0e+2 is 100)
  it.each([
    ['1.0e+2 - 2.0e+3 Pa at 25 °C', 100, 2000], ['1.0 x 10^2 to 2.0 x 10^3 Pa', 100, 2000], ['1.0X10+2-2.0X10+3 Pa', 100, 2000], ['1.0e-3 - 2.0e-2 mm Hg', 0.001, 0.02], ['5e2–1e3 Pa', 500, 1000],
  ])('%s', (text, low, v) => { expect(readVaporPressure(text)).toMatchObject({ low, v }); });
});

describe('an ORCA output', () => {
  it('is read past a dummy or ghost atom', () => {
    // (water, with a place that has no nucleus in the middle: no source needed, the coordinates are only read back)
    for (const ghost of ['  DA     1.000000    1.000000    1.000000', '  C:     1.000000    1.000000    1.000000', '  C :    1.000000    1.000000    1.000000']) {
      const text = ['                                 * O   R   C   A *', '|  1> ! B3LYP def2-SVP', '---------------------------------', 'CARTESIAN COORDINATES (ANGSTROEM)', '---------------------------------',
        '  O      0.000000    0.000000    0.117000', ghost, '  H      0.000000    0.757000   -0.469000', '  H      0.000000   -0.757000   -0.469000', '', 'FINAL SINGLE POINT ENERGY       -76.300000000000', '                             ****ORCA TERMINATED NORMALLY****', ''].join('\n');
      const r = readQmOutput(text, 'water.out')!;
      expect(r.atoms.map((a) => a.el), ghost).toEqual(['O', 'H', 'H']);
    }
  });
});

describe('a π system beside a P or S drawn with a double bond', () => {
  const electrons = (sites: Parameters<typeof build>[0], bonds: Parameters<typeof build>[1], ids: number[]) => { const { doc, atoms } = build(sites, bonds), s = systemOf(doc, ids.map((i) => atoms[i])); return ids.map((i) => s.atoms.find((a) => a.id === atoms[i])?.electrons ?? null); };
  // (a stabilized ylide's carbon is a carbanion, its pair shared with the C=O: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 27)
  it('a stabilized ylide has the same electrons drawn P=C as P⁺–C⁻', () => {
    const plus = electrons([{ z: 15, charge: 1 }, { charge: -1 }, {}, { z: 8 }, {}, {}, {}], [[0, 1, 1], [1, 2, 1], [2, 3, 2], [0, 4, 1], [0, 5, 1], [0, 6, 1]], [1, 2, 3]);
    expect(plus).toEqual([2, 1, 1]);
    expect(electrons([{ z: 15 }, {}, {}, { z: 8 }, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [0, 4, 1], [0, 5, 1], [0, 6, 1]], [1, 2, 3])).toEqual(plus);
    expect(electrons([{ z: 16 }, {}, {}, { z: 8 }, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [0, 4, 1], [0, 5, 1]], [1, 2, 3])).toEqual(plus);
  });
  it('a sulfine’s C=S and a sulfinylamine’s N=S are no ylide', () => {
    // (no source needed: C=S=O and N=S=O have no two single-bonded groups on S, so S⁺ would be left with fewer than three)
    expect(electrons([{}, {}, {}, { z: 16 }, { z: 8 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 2]], [2])).not.toEqual([2]);
    expect(electrons([{}, {}, { z: 7 }, { z: 16 }, { z: 8 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 2]], [2])).not.toEqual([2]);
    // (Me2S(=O)=CH–C=O, a sulfoxonium ylide, is one)
    expect(electrons([{ z: 16 }, {}, {}, { z: 8 }, {}, {}, { z: 8 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [0, 4, 1], [0, 5, 1], [0, 6, 2]], [1, 2, 3])).toEqual([2, 1, 1]);
  });
  it('a thioketone’s C=S is still a double bond', () => {
    expect(electrons([{}, {}, {}, { z: 16 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2]], [0, 1, 2, 3])).toEqual([1, 1, 1, 1]);
  });
});

describe('a chair or boat with a C=C on it', () => {
  // (no source needed: made-up structures, each turned and read back as the SMILES it was drawn from)
  const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
  it.each(['C[C@H](O)C=C1CCCCC1', 'C[C@H](O)/C=C1/CCC[C@H](C)C1', 'C[C@H](O)N=C1CCCCC1', 'C[C@H](O)CC=C1CCCCC1', 'C1CCCCC1=CC2C[C@H](C)CO2', 'C1CCCCC1=C[C@@H]1CCCO1', 'C[C@H](Cl)[C@@H](O)C=C1CCCCC1'])('keeps the configuration of its branch at every place on the ring: %s', (smi) => {
    const mol = RDKit.get_mol(smi);
    mol.set_new_coords(true);
    const molblock = mol.get_molblock();
    mol.delete();
    for (const first of ['chair', 'chair-flip', 'boat'] as RingStep[]) for (const turn of ['cw', 'ccw'] as RingStep[]) {
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, molblock, 200, 200));
      const go = (s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); return smilesOf(doc); };
      const read = [go(first), ...Array.from({ length: 6 }, () => go(turn)), go('flat')];
      expect(new Set(read), `${first} ${turn}`).toEqual(new Set([canonical(smi)]));
    }
  });
});

describe('a chair or boat with a C=C on it, read as it is drawn on the page', () => {
  /** The structure by its page positions and its stereo bonds alone, as a reader of the drawing takes it (no depths). */
  const onPage = (doc: Doc): string => {
    const ids = [...doc.atoms.keys()], bonds = [...doc.bonds.values()], pad = (v: string | number, n: number) => String(v).padStart(n);
    const mark = (b: (typeof bonds)[number]) => (b.display === 'wedge' || b.display === 'bold' || b.display === 'hollowWedge' ? 1 : b.display === 'solid' ? 0 : 6);
    const block = ['', '', '', `${pad(ids.length, 3)}${pad(bonds.length, 3)}  0  0  1  0            999 V2000`,
      ...ids.map((id) => { const a = doc.atoms.get(id)!; return `${pad((a.x / 10).toFixed(4), 10)}${pad((-a.y / 10).toFixed(4), 10)}    0.0000 ${({ 6: 'C', 7: 'N', 8: 'O', 17: 'Cl' } as Record<number, string>)[a.z].padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`; }),
      ...bonds.map((b) => `${pad(ids.indexOf(b.a1) + 1, 3)}${pad(ids.indexOf(b.a2) + 1, 3)}  ${b.order}  ${mark(b)}`), 'M  END', ''].join('\n');
    const m = RDKit.get_mol(block);
    try { return m.get_smiles(); } finally { m.delete(); }
  };
  // (no source needed: made-up structures, each turned and read back as the SMILES it was drawn from)
  it.each(['C[C@H](O)C=C1CCCCC1', 'C[C@H](O)N=C1CCCCC1', 'C[C@H](Cl)[C@@H](O)C=C1CCCCC1', 'C1CCCCC1=C[C@@H]1CCCO1'].flatMap((smi) => [[smi, 'wedges'], [smi, 'plain bold and hashed bonds']]))('shows the configuration of its branch at every place on the ring: %s, by %s', (smi, by) => {
    const mol = RDKit.get_mol(smi), canonical = mol.get_smiles();
    mol.set_new_coords(true);
    const molblock = mol.get_molblock();
    mol.delete();
    for (const first of ['chair', 'chair-flip', 'boat'] as RingStep[]) for (const turn of ['cw', 'ccw'] as RingStep[]) {
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, molblock, 200, 200));
      if (by !== 'wedges') doc.edit('Plain', () => { for (const b of [...doc.bonds.values()]) if (b.display !== 'solid') doc.updateBond(b.id, { display: b.display === 'wedge' ? 'bold' : 'hash' }); });
      const drawn = [...doc.bonds.values()].map((b) => b.display);
      const go = (s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); return [onPage(doc), smilesOf(doc)]; };
      const read = [go(first), ...Array.from({ length: 6 }, () => go(turn)), go('flat')].flat();
      expect(new Set(read), `${first} ${turn}`).toEqual(new Set([canonical]));
      expect([...doc.bonds.values()].map((b) => b.display).filter((d) => d !== 'solid')).toHaveLength(drawn.filter((d) => d !== 'solid').length);
    }
  });
  const walk = (doc: Doc, s: RingStep) => { const r = viewRingOf(doc, doc.atoms.keys()); if ('why' in r) throw new Error(r.why); doc.edit('Turn', () => stepRing(doc, r.ring, s)); };
  const drawnFrom = (smi: string) => { const mol = RDKit.get_mol(smi); mol.set_new_coords(true); const doc = new Doc(), molblock = mol.get_molblock(); mol.delete(); doc.bulk(() => addMolfile(doc, molblock, 200, 200)); return doc; };
  it.each(['chair', 'chair-flip', 'boat'] as RingStep[])('shows that of a branch drawn on once the ring was turned: %s', (first) => {
    for (const turn of ['cw', 'ccw', 'flip'] as RingStep[]) for (let k = 0; k < 6; k++) for (const down of [false, true]) {
      const doc = drawnFrom('C1CCCCC1');
      walk(doc, first);
      const at = [...doc.atoms.values()][k], all = [...doc.atoms.values()], mid = { x: all.reduce((t, a) => t + a.x, 0) / 6, y: all.reduce((t, a) => t + a.y, 0) / 6 };
      // (CH(OH)CH3 on a double bond pointing straight out from the ring, its bonds a hexagon's)
      const L = doc.style.bondLength, out = Math.atan2(at.y - mid.y, at.x - mid.x), go = (p: { x: number; y: number }, turned: number) => [p.x + L * Math.cos(out + turned), p.y + L * Math.sin(out + turned)] as const;
      doc.edit('Draw', () => {
        const c1 = doc.addAtom(...go(at, 0)), c2 = doc.addAtom(...go(c1, Math.PI / 3)), o = doc.addAtom(...go(c2, (2 * Math.PI) / 3), 8), me = doc.addAtom(...go(c2, 0));
        doc.addBond(at.id, c1.id, 2); doc.addBond(c1.id, c2.id); doc.addBond(c2.id, o.id, 1, down ? 'hashWedge' : 'wedge'); doc.addBond(c2.id, me.id);
      });
      const says = onPage(doc);
      expect(says).toContain('@');
      for (let n = 0; n < 7; n++) { expect([onPage(doc), smilesOf(doc)], `${turn} ${k} ${n}`).toEqual([says, says]); walk(doc, turn); }
      walk(doc, 'flat');
      expect([onPage(doc), smilesOf(doc)]).toEqual([says, says]);
    }
  });
  it.each(['C[C@H](O)C=C1CCCCC1', 'C[C@H](O)C=C=C1CCCCC1'])('shows that of one saved and opened again at any place, drawn with dashed bonds or hollow wedges too: %s', (smi) => {
    for (const as of [null, 'dash', 'hollowWedge'] as const) for (const first of ['chair', 'boat'] as RingStep[]) for (const turn of ['cw', 'ccw'] as RingStep[]) {
      let doc = drawnFrom(smi);
      if (as) doc.edit('Look', () => { for (const b of [...doc.bonds.values()]) if (b.display !== 'solid') doc.updateBond(b.id, { display: as }); });
      const says = smilesOf(doc);
      expect(says).toContain('@');
      for (const s of [first, ...Array<RingStep>(6).fill(turn), 'flat'] as RingStep[]) {
        walk(doc, s);
        doc = readCdxml(writeCdxml(doc)).doc;
        expect(smilesOf(doc), `${as} ${first} ${turn} ${s}`).toBe(says);
        expect(onPage(doc), `${as} ${first} ${turn} ${s}`).toBe(says);
      }
    }
  });
});

describe('a table cell in a CDXML file', () => {
  /** A one-cell table with a label of one node, its charge on the node, on an atom of its inner fragment, or nowhere. */
  const cell = (node: string, inner: string) => readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4" LabelSize="10" CaptionSize="10"><page id="1"><table id="2" BoundingBox="0 0 80 40"><page id="3" BoundingBox="0 0 80 40" BoundsInParent="0 0 80 40"><fragment id="4"><n id="5" p="40 20" NodeType="Fragment"${node}>`
    + `<fragment id="6"><n id="7" p="40 20" Element="5" NumHydrogens="0"${inner}/><n id="8" p="50 20" Element="9"/><n id="9" p="30 20" Element="9"/><n id="10" p="40 30" Element="9"/><n id="11" p="40 10" Element="9"/><b id="12" B="7" E="8"/><b id="13" B="7" E="9"/><b id="14" B="7" E="10"/><b id="15" B="7" E="11"/></fragment>`
    + `<t p="36 24"><s font="3" size="10" face="96">BF4</s></t></n></fragment></page></table></page></CDXML>`).doc;
  // (no source needed: the label and the −1 are the file's own, read back)
  it('keeps an ion written as a label a structure where its charge is only on an atom inside the label', () => {
    const onNode = cell(' Charge="-1"', ' Charge="-1"'), inside = cell('', ' Charge="-1"');
    for (const doc of [onNode, inside]) expect([...doc.atoms.values()].map((a) => [a.label, a.charge])).toEqual([['BF4', -1]]);
  });
});

describe('a reaction step in a CDXML file', () => {
  it('that names one large group thousands of times opens quickly, with each thing in it once', () => {
    const n = 1200, text = Array.from({ length: n }, (_, i) => `<t id="${i + 10}" p="${i} 200"><s font="3" size="10">x</s></t>`).join('');
    const file = (times: number) => `<?xml version="1.0"?><CDXML><page id="1"><group id="2">${text}</group><arrow id="3" Head3D="80 100 0" Tail3D="40 100 0" ArrowheadHead="Full"/><scheme id="4"><step id="5" ReactionStepArrows="3" ReactionStepReactants="${'2 '.repeat(times)}"/></scheme></page></CDXML>`;
    const once = readCdxml(file(1)).doc, from = performance.now(), many = readCdxml(file(12000)).doc, took = performance.now() - from;
    const reactants = (doc: Doc) => [...doc.arrows.values()][0].step!.reactants;
    expect(reactants(once)).toHaveLength(n);
    expect(reactants(many)).toEqual(reactants(once));
    expect(took).toBeLessThan(3000);
    // (nor one arrow, or an arrow a large group took the place of, named as often)
    const arrows = file(1).replace('ReactionStepArrows="3"', `ReactionStepArrows="${'3 '.repeat(12000)}"`).replace('<arrow id="3"', '<arrow id="3" SupersededBy="2"'), then = performance.now();
    expect(readCdxml(arrows).doc.arrows.size).toBeLessThan(3);
    expect(performance.now() - then).toBeLessThan(3000);
  }, 60_000);
});

describe('a polymer selected without a hydrogen in its brackets', () => {
  it('has the repeat unit and the hand it has with it', () => {
    // (no source needed: one drawing of CH3–[CHF]n–CH2Cl, selected two ways)
    for (const mark of ['wedge', 'hashWedge'] as const) {
      const doc = new Doc();
      const h = doc.edit('Draw', () => {
        const [a, c, b, cl] = ([[0, 0, 6], [12.5, 7.2, 6], [25, 0, 6], [37, 7, 17]] as const).map(([x, y, z]) => doc.addAtom(200 + x, 200 + y, z).id);
        doc.addBond(a, c); doc.addBond(c, b); doc.addBond(b, cl);
        doc.addBond(c, doc.addAtom(206, 219, 9).id);
        const id = doc.addAtom(219, 219, 1).id;
        doc.addBond(c, id, 1, mark);
        const [l, r] = bracketsAround({ x1: 203, y1: 196, x2: 222, y2: 226 }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: 'n' });
        return id;
      });
      const smiles = (m: string) => { const mol = RDKit.get_mol(m); try { return mol.get_smiles() as string; } finally { mol.delete(); } };
      const read = (ids: number[]) => { const f = polymerForm(doc, ids); return f && [smiles(f.molblock), f.units.map(smiles), f.groups.length]; };
      const all = [...doc.atoms.keys()], whole = read(all);
      expect(whole?.[0]).toMatch(/@/);
      expect(read(all.filter((id) => id !== h))).toEqual(whole);
    }
  });
});
