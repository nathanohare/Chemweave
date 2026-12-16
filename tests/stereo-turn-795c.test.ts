// @vitest-environment jsdom
//
// Stereo through Turn in 3-D and the ring shapes (coordinators #795, from #393): a double bond's E
// or Z is kept when the turn shows it edge-on, a thiane S-oxide drawn as a chair or boat keeps its
// sulfur's configuration at every angle, and the wavy bonds a chair draws for a group of no given
// face are plain again when the ring is drawn flat after an undo, a copy or a save.
//
// Sources of the molecules (all test structures written here as SMILES; E and Z, cis and trans:
// IUPAC 2013 recommendations, P-93.4.2.1 and P-93.5.1; OpenSMILES specification 3.9 for / and \):
// - (E)- and (Z)-1-methyl-4-(prop-1-en-1-yl)cyclohexane, (E)-2-methyl-1-... (a trisubstituted
//   alkene beside the ring), (E)-1-ethyl-2-(4-methylcyclohexyl)ethene;
// - (E)- and (Z)-but-2-ene and (Z)-1-chloro-2-fluoroethene, drawn flat;
// - cis- and trans-4-methylthiane 1-oxide, each sulfur written as its own centre;
// - 1,4-dimethylcyclohexane with cis or trans not given.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { anglesTurn } from '../src/chem/perspective';
import { buildPose } from '../src/chem/pose3d';
import { prepareTurn, sheetTurn, structuresOf, type PerspectiveHost } from '../src/editor/perspective';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { extractDrawing } from '../src/io/extract-drawing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); }, 30000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
/** The structure's one six-membered ring of single bonds (found from an atom of it), drawn as `shape`. */
function shaped(doc: Doc, shape: RingStep, element = 6): void {
  const at = [...doc.atoms.values()].find((a) => a.z === element && doc.degree(a.id) === 3 && [...doc.adj.get(a.id)!].every((b) => doc.bonds.get(b)!.order === 1)
    || (element !== 6 && a.z === element))!.id;
  const v = viewRingOf(doc, [at]);
  if (!('ring' in v)) throw new Error(v.why);
  doc.edit('Ring', () => stepRing(doc, v.ring, shape));
}
/** Turned as a sheet (the drawing with its depths) by these angles; false when the turn can't show a centre (the editor keeps the last angle that could). */
function turned(doc: Doc, x: number, y: number, z: number): boolean {
  const t = sheetTurn(doc, doc.atoms.keys());
  let unshown = 0;
  doc.edit('Turn', () => { unshown = t.apply(doc, anglesTurn(x, y, z), true); });
  return unshown === 0;
}
const ANGLES: [number, number, number][] = [];
for (let d = 0; d < 360; d += 10) ANGLES.push([d, 0, 0], [0, d, 0], [0, 0, d], [d, 37, 0]);

describe('Turn in 3-D keeps a double bond\'s E or Z seen edge-on (#795, from #393)', () => {
  for (const smi of ['C/C=C/C1CCC(C)CC1', 'C/C=C\\C1CCC(C)CC1', 'C/C=C(/C)C1CCC(C)CC1', 'CC/C=C/C1CCC(C)CC1']) {
    for (const shape of ['chair', 'boat'] as RingStep[]) {
      it(`${smi} beside a ${shape}, turned to every angle`, () => {
        const wrong: string[] = [];
        for (const [x, y, z] of ANGLES) {
          const doc = drawn(smi);
          shaped(doc, shape);
          expect(smilesOf(doc)).toBe(canonical(smi));
          if (turned(doc, x, y, z) && smilesOf(doc) !== canonical(smi)) wrong.push(`${x},${y},${z}: ${smilesOf(doc)}`);
        }
        expect(wrong).toEqual([]);
      });
    }
  }
  it('C/C=C/C1CCC(C)CC1 beside a chair at y = 80°, as found', () => {
    const doc = drawn('C/C=C/C1CCC(C)CC1');
    shaped(doc, 'chair');
    turned(doc, 0, 80, 0);
    expect(smilesOf(doc)).toBe(canonical('C/C=C/C1CCC(C)CC1'));
  });
  for (const smi of ['C/C=C/C', 'C/C=C\\C', 'F/C=C\\Cl']) {
    it(`${smi} drawn flat, turned edge-on`, () => {
      for (const [x, y, z] of [[90, 0, 0], [0, 90, 0], [270, 0, 0], [0, 270, 0], [90, 37, 0]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        expect(smilesOf(doc), `${x},${y},${z}`).toBe(canonical(smi));
      }
    });
  }
  it('with its real 3-D shape, at y = 150°', async () => {
    const host: PerspectiveHost = { pose: async (mb, cues, L) => buildPose(mb, cues, L), smiles: async (mb) => canonical(mb) };
    const doc = drawn('C/C=C\\C1CCC(C)CC1');
    const prep = await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host);
    doc.bulk(() => { prep.turn.apply(doc, anglesTurn(0, 150, 0), true); });
    expect(smilesOf(doc)).toBe(canonical('C/C=C\\C1CCC(C)CC1'));
  }, 120_000);
});

describe('a thiane S-oxide drawn as a chair or boat keeps its sulfur when turned (#795, from #393)', () => {
  for (const smi of ['C[C@H]1CC[S@](=O)CC1', 'C[C@H]1CC[S@@](=O)CC1']) {
    for (const shape of ['chair', 'boat'] as RingStep[]) {
      it(`${smi} as a ${shape}, turned to every angle`, () => {
        const wrong: string[] = [];
        for (const [x, y, z] of ANGLES) {
          const doc = drawn(smi);
          shaped(doc, shape, 16);
          expect(smilesOf(doc)).toBe(canonical(smi));
          if (turned(doc, x, y, z) && smilesOf(doc) !== canonical(smi)) wrong.push(`${x},${y},${z}: ${smilesOf(doc)}`);
        }
        expect(wrong).toEqual([]);
      });
    }
  }
  it('a boat not turned at all (its =O read for the sulfur, not the ring bond kept from the flat drawing)', () => {
    const doc = drawn('C[C@H]1CC[S@](=O)CC1');
    shaped(doc, 'boat', 16);
    turned(doc, 0, 0, 0);
    expect(smilesOf(doc)).toBe(canonical('C[C@H]1CC[S@](=O)CC1'));
  });
});

describe('a chair\'s wavy bonds are its own after an undo, a copy and a save (#795, from #393)', () => {
  // 1,4-dimethylcyclohexane, cis or trans not given: the chair draws both methyls wavy; drawn
  // flat again they are plain, as they were
  const chair = () => {
    const doc = drawn('CC1CCC(C)CC1');
    shaped(doc, 'chair');
    expect([...doc.bonds.values()].filter((b) => b.display === 'wavy')).toHaveLength(2);
    return doc;
  };
  const flatHasWavy = (doc: Doc) => {
    shaped(doc, 'flat');
    expect(smilesOf(doc)).toBe(canonical('CC1CCC(C)CC1'));
    return [...doc.bonds.values()].some((b) => b.display === 'wavy');
  };
  it('saved as CDXML and opened again', () => {
    expect(flatHasWavy(readCdxml(writeCdxml(chair())).doc)).toBe(false);
  });
  it('copied', () => {
    expect(flatHasWavy(extractDrawing(chair(), null))).toBe(false);
  });
  it('after an undo and redo of the chair', () => {
    const doc = chair();
    doc.undo();
    doc.redo();
    expect(flatHasWavy(doc)).toBe(false);
  });
  it('recolored (the bond changed) and still the chair\'s', () => {
    const doc = chair();
    const w = [...doc.bonds.values()].find((b) => b.display === 'wavy')!;
    doc.edit('Color', () => doc.updateBond(w.id, { color: '#c00000' }));
    expect(flatHasWavy(doc)).toBe(false);
  });
  it('one made another look by hand and wavy again is the person\'s, and stays wavy', () => {
    const doc = chair();
    const w = [...doc.bonds.values()].find((b) => b.display === 'wavy')!;
    doc.edit('Plain', () => doc.updateBond(w.id, { display: 'solid' }));
    doc.edit('Wavy', () => doc.updateBond(w.id, { display: 'wavy' }));
    shaped(doc, 'flat');
    expect(doc.bonds.get(w.id)!.display).toBe('wavy');
  });
});
