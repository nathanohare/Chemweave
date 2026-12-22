// @vitest-environment jsdom
//
// Structures on the Canvas: joining rings, bonds read from computed geometries, gaps where bonds
// cross, orbitals in nested groups, and structures turned in 3-D.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc, type Bond } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { joinBonds, mergeAtom } from '../src/chem/join';
import { qmBonds, qmCharges, skeletonMolfile } from '../src/chem/qm-bonds';
import type { QmAtom } from '../src/chem/qm-output';
import { drawSkeleton } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { crossingGaps, crossingGapsCached, type FrontLine } from '../src/chem/crossing';
import { makePin } from '../src/chem/pins';
import { putOrbital, redrawOrbital } from '../src/chem/orbitals';
import { buildModel } from '../src/chem/model3d-build';
import { placeView } from '../src/chem/place3d';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { plainText } from '../src/richtext';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
});
const canon = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
/** A drawing or molfile as SMILES (null when the engine refuses it, as for a carbon with five bonds). */
const read = (mb: string): string | null => { const m = RDKit.get_mol(mb); if (!m) return null; try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string | null => read(toMolfile(doc, doc.atoms.keys()).molblock);
/** Add a structure laid out from SMILES (its double bonds alternating); returns its atoms, in the SMILES's order. */
function add(doc: Doc, smi: string, x: number): number[] {
  const m = RDKit.get_mol(smi);
  try { m.set_new_coords(true); return addMolfile(doc, m.get_molblock(), x, 100); } finally { m.delete(); }
}
const bondOf = (doc: Doc, a: number, b: number) => doc.bondBetween(a, b)!;

describe('joining the bonds of two rings', () => {
  const joined = (one: string, two: string, i: number, j: number): string | null => {
    const doc = new Doc();
    doc.edit('a', () => { const p = add(doc, one, 100), q = add(doc, two, 300); joinBonds(doc, bondOf(doc, p[i], p[i + 1]).id, bondOf(doc, q[j], q[j + 1]).id); });
    return smilesOf(doc);
  };
  // (tetralin C10H12, PubChem CID 8404; naphthalene C10H8, CID 931; quinoline C9H7N, CID 7047, and
  // isoquinoline, CID 8405; cyclohexene fused on a benzene ring as in 1,2-dihydronaphthalene, CID 9938)
  it('gives tetralin from cyclohexane and either kind of benzene bond', () => {
    for (const i of [0, 1]) expect(joined('C1CCCCC1', 'C1=CC=CC=C1', 0, i)).toBe(canon('C1CCc2ccccc2C1'));
    for (const i of [0, 1]) expect(joined('C1=CC=CC=C1', 'C1CCCCC1', i, 0)).toBe(canon('C1CCc2ccccc2C1'));
  });
  it('gives naphthalene from two benzenes, whichever bonds are joined', () => {
    for (const i of [0, 1]) for (const j of [0, 1]) expect(joined('C1=CC=CC=C1', 'C1=CC=CC=C1', i, j), `${i} ${j}`).toBe(canon('c1ccc2ccccc2c1'));
  });
  it('gives anthracene or phenanthrene from naphthalene and benzene', () => {
    // (phenanthrene, PubChem CID 995: a benzene on naphthalene's 1,2 bond)
    for (const j of [0, 1]) expect(joined('C1=CC2=CC=CC=C2C=C1', 'C1=CC=CC=C1', 3, j), String(j)).toBe(canon('c1ccc2c(c1)ccc1ccccc12'));
  });
  it('gives isobenzofuran, isoindene and o-xylylene from a single bond between two double bonds', () => {
    // (isobenzofuran C8H6O, PubChem CID 5147; the others are its carbon analogs, with the same o-quinoid ring)
    for (const i of [0, 1]) {
      expect(joined('C1=CC=CO1', 'C1=CC=CC=C1', 1, i), `furan ${i}`).toBe(canon('C1=C2C=CC=CC2=CO1'));
      expect(joined('C1=CC=CC1', 'C1=CC=CC=C1', 1, i), `cyclopentadiene ${i}`).toBe(canon('C1=C2C=CC=CC2=CC1'));
      expect(joined('C=CC=C', 'C1=CC=CC=C1', 1, i), `butadiene ${i}`).toBe(canon('C=C1C=CC=CC1=C'));
    }
  });
  it('leaves saturated rings alone, and takes back in one step', () => {
    const doc = new Doc();
    doc.edit('a', () => { add(doc, 'C1CCCCC1', 100); add(doc, 'C1CCCCC1', 300); });
    const before = smilesOf(doc), ids = [...doc.atoms.keys()];
    doc.edit('Join', () => joinBonds(doc, bondOf(doc, ids[0], ids[1]).id, bondOf(doc, ids[6], ids[7]).id));
    expect(smilesOf(doc)).toBe(canon('C1CCC2CCCCC2C1')); // decalin, PubChem CID 7044
    doc.undo();
    expect(smilesOf(doc)).toBe(before);
  });
});

describe('bonds read from a computed geometry', () => {
  const at = (el: string, x: number, y = 0, z = 0): QmAtom => ({ el, x, y, z });
  const polar = (el: string, o: QmAtom, r: number, deg: number): QmAtom => at(el, o.x + r * Math.cos((deg * Math.PI) / 180), o.y + r * Math.sin((deg * Math.PI) / 180));
  // (all lengths: NIST CCCBDB, experimental geometries)
  const nitromethane = (): QmAtom[] => {
    // C–N 1.489 Å, N–O 1.224 Å, O–N–O 125.3°, C–H 1.088 Å
    const c = at('C', 0), n = at('N', 1.489);
    return [c, n, polar('O', n, 1.224, 62.65), polar('O', n, 1.224, -62.65), at('H', -0.36, 1.026, 0), at('H', -0.36, -0.513, 0.889), at('H', -0.36, -0.513, -0.889)];
  };
  const kinds = (atoms: QmAtom[]) => read(skeletonMolfile(atoms, qmBonds(atoms)).molblock);
  it('draws a nitro group with its N=O and its charges', () => {
    const atoms = nitromethane();
    const bonds = qmBonds(atoms);
    expect(kinds(atoms)).toBe(canon('C[N+](=O)[O-]')); // nitromethane, PubChem CID 6375
    const doc = new Doc();
    const texts = doc.edit('a', () => drawSkeleton(doc, plainMeasure(doc), atoms, bonds, undefined, { x1: 0, y1: 0, x2: 100, y2: 100 }, 14.4, false).captions.map((id) => plainText(doc.captions.get(id)!.runs))) as unknown as string[];
    expect([...texts].sort()).toEqual(['N+', 'O', 'O−']);
  });
  it('draws hydrazoic acid, diazomethane, nitrous oxide and nitrate with theirs', () => {
    // HN3: N–N 1.243 and 1.134 Å, H–N 1.015 Å (H–N–N 109°)
    const n1 = at('N', 0);
    expect(kinds([polar('H', n1, 1.015, 109), n1, at('N', 1.243), at('N', 2.377)])).toBe(canon('N=[N+]=[N-]')); // PubChem CID 24530
    // CH2N2: C–N 1.300, N–N 1.139, C–H 1.075 Å
    expect(kinds([at('C', 0), at('N', 1.3), at('N', 2.439), at('H', -0.48, 0.96), at('H', -0.48, -0.96)])).toBe(canon('C=[N+]=[N-]')); // PubChem CID 9550
    // N2O: N–N 1.128, N–O 1.184 Å
    const n2o = [at('N', 0), at('N', 1.128), at('O', 2.312)];
    expect([...qmCharges(n2o, qmBonds(n2o)).values()].reduce((a, b) => a + b, 0)).toBe(0);
    expect(kinds(n2o)).not.toBeNull();
    // nitrate: three equal N–O bonds (1.24 Å; Greenwood and Earnshaw, 2nd ed., p. 459, 124 pm)
    const n = at('N', 0);
    expect(kinds([n, polar('O', n, 1.24, 0), polar('O', n, 1.24, 120), polar('O', n, 1.24, 240)])).toBe(canon('[N+](=O)([O-])[O-]')); // PubChem CID 943
  });
  it('draws an N2 on a metal by one end as N≡N, with no charge', () => {
    // [Ru(NH3)5N2]2+ (textbook; N–N 1.12 Å, Greenwood and Earnshaw, 2nd ed., p. 414: N2 complexes 110 to 113 pm)
    const n2 = [at('Ru', 0), at('N', 1.95), at('N', 3.07)];
    const bonds = qmBonds(n2);
    expect(bonds.find((b) => b.i === 1 && b.j === 2)!.order).toBe(3);
    expect(qmCharges(n2, bonds).size).toBe(0);
    // a diazonium ion's N has its charge still (C–N 1.38, N–N 1.10 Å)
    const c = [at('C', 0), at('N', 1.38), at('N', 2.48)];
    expect([...qmCharges(c, qmBonds(c))]).toEqual([[1, 1]]);
  });
  it('leaves an amide, ammonia and an amine as they were', () => {
    // formamide: C=O 1.219, C–N 1.352 Å; ammonia: N–H 1.012 Å
    const c = at('C', 0);
    const formamide = [c, polar('O', c, 1.219, 90), polar('N', c, 1.352, -35), polar('H', c, 1.098, 205)];
    const n = formamide[2];
    formamide.push(polar('H', n, 1.002, -95), polar('H', n, 1.002, 25));
    expect(kinds(formamide)).toBe(canon('NC=O')); // PubChem CID 713
    const nh3 = [at('N', 0), at('H', 0.94, 0, 0.38), at('H', -0.47, 0.81, 0.38), at('H', -0.47, -0.81, 0.38)];
    expect(qmCharges(nh3, qmBonds(nh3)).size).toBe(0);
  });
});

describe('gaps where bonds cross', () => {
  it('follow the front bond\'s width when the drawing style changes, and back on Undo', () => {
    const doc = new Doc();
    const back = doc.edit('a', () => {
      const back = doc.addBond(doc.addAtom(0, 0).id, doc.addAtom(30, 0).id).id;
      doc.addBond(doc.addAtom(15, -15).id, doc.addAtom(15, 15).id, 1, 'bold', { z: 5 });
      return back;
    });
    // (the front bond as the drawing gives it: its middle line, and half its extra width)
    const lines = (o: Bond): FrontLine[] => [{ a: doc.atoms.get(o.a1)!, b: doc.atoms.get(o.a2)!, extra: (doc.style.boldWidth - doc.style.lineWidth) / 2 }];
    const b = () => doc.bonds.get(back)!;
    const gaps = () => crossingGapsCached(doc, b(), 1.5, lines);
    const first = gaps();
    expect(first.length).toBe(1);
    doc.edit('Drawing Style', () => doc.setStyle({ ...doc.style, boldWidth: doc.style.boldWidth * 3 }));
    const wide = gaps();
    expect(wide).toEqual(crossingGaps(doc, b(), 1.5, undefined, lines));
    expect(wide[0][1] - wide[0][0]).toBeGreaterThan(first[0][1] - first[0][0]);
    doc.undo();
    expect(gaps()).toEqual(first);
  });
});

describe('groups inside groups', () => {
  it('an orbital changed stays in its inner group', () => {
    const doc = new Doc();
    doc.edit('a', () => {
      const ids = putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 20, flip: false }, { x: 0, y: 0 });
      for (const id of ids) doc.updateShape(id, { grp: 1, grpPath: [1, 2], grpName: 'Orbital' });
      const now = redrawOrbital(doc, ids.map((id) => doc.shapes.get(id)!), { kind: 'sp3', look: 'colour', angle: 0, size: 20, flip: false });
      expect(now.length).toBeGreaterThan(0);
      for (const id of now) expect(doc.shapes.get(id)).toMatchObject({ grp: 1, grpPath: [1, 2], grpName: 'Orbital' });
    });
  });
});

describe('structures turned in 3-D', () => {
  it('Place on Page from behind turns a ring fusion\'s H-Dots into H-Dashes and keeps the compound', () => {
    const doc = new Doc();
    // trans-1-decalone, its two fusion hydrogens one dot and one dash (IUPAC 2006, Graphical
    // representation of stereochemical configuration, ST-1.11); compared with itself as drawn
    const ids = doc.edit('a', () => add(doc, 'O=C1CCCC2CCCCC12', 100));
    const fusion = ids.filter((id) => doc.degree(id) === 3 && !doc.neighbors(id).some((n) => n.z === 8));
    expect(fusion).toHaveLength(2);
    doc.edit('b', () => { doc.updateAtom(fusion[0], { hDot: 'dot' }); doc.updateAtom(fusion[1], { hDot: 'dash' }); });
    const want = smilesOf(doc);
    expect(want).toContain('@');
    const ex = toMolfile(doc, doc.atoms.keys());
    const model = buildModel(ex.molblock, 1, 1)!;
    const xyz = model.conformers[0].xyz;
    const view = (turn: number, tilt: number) => model.atoms.map((_, i): [number, number, number] => {
      const p = [xyz[3 * i], -xyz[3 * i + 1], -xyz[3 * i + 2]];
      const x = p[0] * Math.cos(turn) + p[2] * Math.sin(turn), z = -p[0] * Math.sin(turn) + p[2] * Math.cos(turn);
      return [x, p[1] * Math.cos(tilt) - z * Math.sin(tilt), p[1] * Math.sin(tilt) + z * Math.cos(tilt)];
    });
    const marks: string[] = [];
    for (const [turn, tilt] of [[0, 0], [Math.PI, 0]]) {
      doc.edit('3-D Rotation', () => placeView(doc, ex.map, view(turn, tilt)));
      expect(smilesOf(doc), `${turn}`).toBe(want);
      marks.push(fusion.map((id) => doc.atoms.get(id)!.hDot).join());
      doc.undo();
    }
    expect(marks[0]).not.toBe(marks[1]);
  });

  it('a ring drawn flat or as a chair again forgets its turned 3-D places, and its groups keep up', () => {
    for (const step of ['flat', 'chair'] as const) {
      const doc = new Doc();
      const ids = doc.edit('a', () => add(doc, 'CC1CCCCC1', 100)); // methylcyclohexane
      doc.edit('Turn', () => { for (const id of ids) { const a = doc.atoms.get(id)!, depth = id % 2 ? 3 : -3; doc.updateAtom(id, { depth, xyz: [a.x, a.y, -depth] }); } });
      const got = viewRingOf(doc, ids);
      if (!('ring' in got)) throw new Error(got.why);
      doc.edit('Ring', () => stepRing(doc, got.ring, step));
      for (const id of ids) {
        const a = doc.atoms.get(id)!;
        if (got.ring.ring.includes(id)) expect(a.xyz, step).toBeUndefined();
        else if (a.xyz) expect(a.xyz, step).toEqual([a.x, a.y, -a.depth!]);
        else expect(a.depth, step).toBeUndefined();
      }
      doc.undo();
      expect(doc.atoms.get(ids[1])!.xyz).toBeDefined();
    }
  });
});

describe('joining atoms', () => {
  it('a radical\'s dot moved to the atom kept stays in its inner group', () => {
    const doc = new Doc();
    doc.edit('a', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(20, 0, 6, { radical: 'doublet', charge: 1, hideCharge: true }), c = doc.addAtom(-20, 0, 6);
      doc.addBond(a.id, c.id);
      doc.updateAtom(a.id, { charge: 1 });
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 24, y1: -4, x2: 24, y2: -4, grp: 1, grpPath: [1, 2], pin: makePin(doc, 'atom', [b.id], { x: 24, y: -4 })! });
      mergeAtom(doc, a.id, b.id);
    });
    const dots = [...doc.shapes.values()];
    expect(dots.map((s) => [s.symbol, s.grpPath])).toEqual([['Electron', [1, 2]]]);
  });
});
