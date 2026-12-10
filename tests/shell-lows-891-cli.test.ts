// Batch 891, the command line's figures: the bond a Newman projection or torsion chart looks down
// when none is given (implicit hydrogens count), a projection asked for at an eclipsed angle other
// than 0°, the 3-D time limit's message, and "rotate" rather than "turn" in its messages (S26, S70).
//
// Every structure here is built in the test from textbook SMILES; the 3-D model is mocked.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { addFigure, bondOf } from '../src/cli/figures';
import { FIGURE_TOOLS } from '../src/cli/figure-tools';
import { compareObjects, drawnObjects } from '../src/cli/compare';
import { modelInWorker, scanInWorker } from '../src/cli/model3d-node';

vi.mock('../src/cli/model3d-node', async (load) => ({
  ...await load<typeof import('../src/cli/model3d-node')>(),
  modelInWorker: vi.fn(),
}));

// (a model mocked for a test that failed before using it is not left for the next one)
beforeEach(() => { vi.mocked(modelInWorker).mockReset(); });

/** The two molfile atoms (counted from 0) the 3-D model was asked to look down, for a SMILES with no "bond" given. */
async function bondLookedDown(smiles: string): Promise<number[]> {
  let asked: number[] = [];
  vi.mocked(modelInWorker).mockImplementationOnce(async (_mb, fi, bi) => { asked = [fi, bi]; return null; });
  // (no model comes back: the bond was chosen, which is what is checked)
  await expect(addFigure(new Doc(), 'newman', { smiles })).rejects.toThrow(/No 3-D shape/);
  return asked.sort((a, b) => a - b);
}

describe('a Newman projection with no bond given', () => {
  // Connectivity of ethane (PubChem CID 6324), propane (CID 6334), ethanol (CID 702) and toluene
  // (CID 1140): each has one single bond outside a ring whose ends carry atoms or hydrogens.
  it('looks down the C–C bond of ethane, propane and ethanol, whose end atoms carry only hydrogens', async () => {
    expect(await bondLookedDown('CC')).toEqual([0, 1]);
    expect(await bondLookedDown('CCC')).toEqual([0, 1]);
    expect(await bondLookedDown('CCO')).toEqual([0, 1]);
  }, 30000);

  it("looks down toluene's ring–methyl bond", async () => {
    expect(await bondLookedDown('Cc1ccccc1')).toEqual([0, 1]);
  }, 30000);

  it("still looks down butane's middle bond first", async () => {
    expect(await bondLookedDown('CCCC')).toEqual([1, 2]);
  }, 30000);
  // Connectivity of ethanol (PubChem CID 702), acetic acid (CID 176), acetonitrile (CID 6342) and
  // propionitrile (CID 7854).
  it('looks down a bond with carbon at both ends first: the C–C of ethanol and acetic acid', async () => {
    expect(await bondLookedDown('OCC')).toEqual([1, 2]);
    expect(await bondLookedDown('OC(=O)C')).toEqual([1, 3]);
  }, 30000);

  it('passes over an end whose other bond is a triple bond (acetonitrile, propionitrile)', async () => {
    await expect(addFigure(new Doc(), 'newman', { smiles: 'CC#N' })).rejects.toThrow(/give "bond"/);
    expect(await bondLookedDown('CCC#N')).toEqual([0, 1]);
  }, 30000);

  /** A chain of atoms built by hand, each [z, label] in order, joined by single bonds. */
  const chain = (...atoms: [number, string | null][]) => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Build', () => {
      atoms.forEach(([z, label], i) => {
        const a = doc.addAtom(i * 20, 0, z);
        if (label) doc.updateAtom(a.id, { label });
        if (ids.length) doc.addBond(ids[ids.length - 1], a.id, 1);
        ids.push(a.id);
      });
    });
    return { doc, ids };
  };

  it('counts a hydrogen drawn as an atom as carrying nothing, and an abbreviation (Me, Ph) or a stated CH3 as carrying something', () => {
    // H–O–Cl drawn atom by atom (hypochlorous acid, textbook): the H carries nothing, nor the Cl
    const hocl = chain([1, 'H'], [8, null], [17, null]);
    expect(() => bondOf(hocl.doc, hocl.ids, undefined)).toThrow(/give "bond"/);
    // ethanol written C–O–H with the H as an atom of its own: the C–O bond, not the O–H
    const withH = chain([6, null], [8, null], [1, null]);
    expect(bondOf(withH.doc, withH.ids, undefined)).toEqual([withH.ids[0], withH.ids[1]]);
    // Me–Ph (toluene written with two abbreviations): their bond is the one to look down
    const mePh = chain([6, 'Me'], [6, 'Ph']);
    expect(bondOf(mePh.doc, mePh.ids, undefined)).toEqual(mePh.ids);
    // a CH3 label as a bracket atom gives it, beside a bare Cl (chloromethane, CID 6327, has no such bond)
    const ch3cl = chain([6, 'CH3'], [17, 'Cl']);
    expect(() => bondOf(ch3cl.doc, ch3cl.ids, undefined)).toThrow(/give "bond"/);
    const ch3ch3 = chain([6, 'CH3'], [6, 'CH3']);
    expect(bondOf(ch3ch3.doc, ch3ch3.ids, undefined)).toEqual(ch3ch3.ids);
  });
});

describe('a Newman projection asked for at an eclipsed dihedral', () => {
  it('fans its groups at 120° as at 0°, rather than drawing them on top of each other', async () => {
    // Butane connectivity: PubChem CID 7843. Coordinates are synthetic: an anti conformer, with the
    // back carbon's groups at 180°, 60° and 300° and the front's at 0°, 120° and 240° (IUPAC Gold
    // Book, "torsion angle"); at a dihedral of 120° every back group is behind a front one.
    const point = (angle: number, z: number) => [-Math.sin(angle * Math.PI / 180), Math.cos(angle * Math.PI / 180), z];
    const bond = (a: number, b: number) => ({ a, b, order: 1, aromatic: false });
    vi.mocked(modelInWorker).mockResolvedValueOnce({
      atoms: [6, 6, 6, 6, 1, 1, 1, 1].map((z) => ({ z, charge: 0 })),
      bonds: [bond(0, 1), bond(1, 2), bond(2, 3), bond(1, 4), bond(1, 5), bond(2, 6), bond(2, 7)],
      conformers: [{ xyz: [...point(0, -1), 0, 0, 0, 0, 0, 1, ...point(180, 2), ...point(120, -1), ...point(240, -1), ...point(60, 2), ...point(300, 2)], energy: null }],
    });
    const doc = new Doc();
    const { id } = await addFigure(doc, 'newman', { smiles: 'CCCC', bond: [2, 3], dihedral: 120 });
    const look = doc.shapes.get(id)!.newman!.look;
    expect(look.ideal).toBe(false);
    expect(look.fixed).toBeUndefined();
  }, 30000);
});

describe('the 3-D time limit', () => {
  it('names the whole limit, not the little left of it, when a step runs out of time', async () => {
    // (a millisecond left: the step is stopped at once)
    await expect(scanInWorker('', [], [0, 1, 2, 3], 10, () => 1)).rejects.toThrow(/longer than 60 s/);
  }, 60000);
});

describe('command line messages say rotate, not turn (S26, S70)', () => {
  it('says an object came back rotated', async () => {
    const a = new Doc(), b = new Doc();
    a.bulk(() => { a.addShape({ kind: 'oval', x1: 20, y1: 20, x2: 80, y2: 50 }); });
    b.bulk(() => { b.addShape({ kind: 'oval', x1: 20, y1: 20, x2: 80, y2: 50, rot: 45 }); });
    const r = compareObjects(await drawnObjects(a), await drawnObjects(b));
    expect(r.rows[0].reasons).toContain('rotated by 45°');
    expect(r.rows[0].reasons.join(' ')).not.toMatch(/turned/);
  });

  it('says a double bond or a ring bond can\'t rotate, and Compare Drawings names rotation and style', async () => {
    await expect(addFigure(new Doc(), 'newman', { smiles: 'CC=CC', bond: [2, 3] })).rejects.toThrow("is not a single bond, so it can't rotate.");
    const compare = FIGURE_TOOLS.find((t) => t.name === 'compare_drawings')!;
    expect(compare.description).toContain('rotated, its text, settings or style');
    expect(compare.description).not.toMatch(/\bturned\b|\blook\b/);
  });
});
