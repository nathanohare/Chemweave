// @vitest-environment jsdom
//
// Stereo through Turn in 3-D and the ring shapes (coordinators #795, from #393): a double bond's E
// or Z is kept when the turn shows it edge-on, a thiane S-oxide drawn as a chair or boat keeps its
// sulfur's configuration at every angle, and the wavy bonds a chair draws for a group of no given
// face are plain again when the ring is drawn flat after an undo, a copy or a save.
//
// Sources of the molecules (all test structures written here as SMILES; E and Z, cis and trans:
// IUPAC 2013 recommendations, P-93.4.2.1 and P-93.5.1; OpenSMILES specification 3.9 for / and \):
// - (E)- and (Z)-1-methyl-4-(prop-1-en-1-yl)cyclohexane, (Z)-2-(4-methylcyclohexyl)but-2-ene (a
//   trisubstituted alkene beside the ring), (E)-1-(but-1-en-1-yl)-4-methylcyclohexane;
// - (E)- and (Z)-but-2-ene and (Z)-1-chloro-2-fluoroethene, drawn flat; but-2-ene drawn straight
//   on, its E or Z not given (OpenSMILES 3.9: a double bond with no / or \ has none);
// - (Z)-5-cyclohexylpent-3-en-1-ol and a 6-cyclohexyl-1,5-difluorohexa-2,5-diene, drawn flat
//   (a ring bond seen end-on);
// - (E)-(2-fluorovinyl)cyclohexane beside a chair or boat through Clean Up;
// - (E)-4-fluorohex-2-en-1-ol with its centre written with @ (OpenSMILES 3.8); (E)-prop-1-enyl-
//   cyclohexane;
// - (E)-pent-2-ene, its methyl moved across by hand to give (Z)-pent-2-ene; (E)-hex-2-ene and
//   (E)-1-chloro-2-fluoroethene through Clean Up;
// - (1S)- and (1R)-type allylic stereocentres beside (E)- and (Z)-alkenes: 3-chloro-3-fluoroprop-
//   1-enes and pent-3-en-2-ols, each written with @ or @@ (OpenSMILES 3.8);
// - the two diastereomers of 4-methylthiane 1-oxide, each sulfur written as its own centre;
// - 1,4-dimethylcyclohexane with cis or trans not given.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { possibleStereocentres } from '../src/chem/stereo';
import { addMolfile } from '../src/io/chem-formats';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { anglesTurn } from '../src/chem/perspective';
import { buildPose } from '../src/chem/pose3d';
import { prepareTurn, sheetTurn, structureKey, structuresOf, type PerspectiveHost } from '../src/editor/perspective';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { extractDrawing } from '../src/io/extract-drawing';
import { cleanUpOptions } from '../src/chem/cleanup';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); Resources.registerFromNodejs(); }, 30000);
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
/** The engine's CIP labels, by molfile atom index (R or S) and bond (`i-j`: E or Z). */
const labels = (doc: Doc, mb = toMolfile(doc, doc.atoms.keys()).molblock): Map<string, string> => {
  const m = RDKit.get_mol(mb);
  try {
    const t = JSON.parse(m.get_stereo_tags());
    const out = new Map<string, string>();
    for (const [i, l] of t.CIP_atoms ?? []) if (l !== '(?)') out.set(String(i), l);
    for (const [i, j, l] of t.CIP_bonds ?? []) if (l !== '(?)') out.set(`${Math.min(i, j)}-${Math.max(i, j)}`, l);
    return out;
  } finally { m.delete(); }
};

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
function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  return ed;
}
const ANGLES: [number, number, number][] = [];
for (let d = 0; d < 360; d += 10) ANGLES.push([d, 0, 0], [0, d, 0], [0, 0, d], [d, 37, 0]);

describe('Stereo through shallow and edge-on views (#1376)', () => {
  it('keeps both sulfur centres in a turned boat', () => {
    // Sulfoxide configuration: IUPAC 2013 recommendations P-93, OpenSMILES 3.8.
    const smi = 'O=[S@]1CCCC[S@]1=O';
    const doc = drawn(smi);
    shaped(doc, 'boat', 16);
    turned(doc, 40, 0, 0);
    expect(smilesOf(doc)).toBe(canonical(smi));
  });

  it('distinguishes an axial spiro system from two centres on one ring', () => {
    // IUPAC Gold Book, "axial chirality" and "chirality axis".
    const spiro = drawn('CC1CCC2(CC1)CCC(C)CC2');
    expect(possibleStereocentres(spiro, spiro.atoms.keys()).size).toBe(0);
    // 1,4-disubstituted cyclohexane: IUPAC 2013 recommendations P-93.5.1.
    const ring = drawn('CC1CCC(C)CC1');
    expect(possibleStereocentres(ring, ring.atoms.keys()).size).toBe(2);
  });

  it('keeps a centre in every Clean Up option after a quarter turn', () => {
    // The hands and double bond sides are specified by OpenSMILES 3.8 and 3.9.
    for (const smi of ['C/C=C/[C@H](F)Cl', 'CCC\\C=C\\[C@H](Cl)O']) {
      const doc = drawn(smi);
      turned(doc, 90, 0, 0);
      const ed = editorOf(doc);
      const options = cleanUpOptions(doc, doc.fragments()[0]);
      expect(options.length).toBeGreaterThan(0);
      for (const o of options) {
        ed.applyCleanUp([o]);
        expect(smilesOf(doc), `${smi} ${o.label}`).toBe(canonical(smi));
        doc.undo();
      }
    }
  });

  it('keeps both wedged ends and the sides of a macrocyclic alkene', () => {
    // OpenSMILES 3.8–3.9, IUPAC 2013 recommendations P-93.4.2.1.
    for (const smi of ['F[C@H](Cl)/C=C/[C@H](Br)I', 'C1CCCC/C=C/CCC1', 'C1CCCC/C=C\\CCC1']) {
      const doc = drawn(smi);
      turned(doc, 90, 0, 0);
      for (const v3000 of [false, true]) {
        const mb = toMolfile(doc, doc.atoms.keys(), '', { files: true, v3000 }).molblock;
        expect(canonical(mb), smi).toBe(canonical(smi));
      }
    }
  });

  it('keeps a propenyl group\'s ring centre on a chair turned in 3-D, whose wedge the turn drew', () => {
    // OpenSMILES 3.8 and 3.9 specify the centres' hands and the double bond's sides.
    const smi = 'C/C=C/[C@H]1CCCC[C@@H]1C';
    for (const shape of ['chair', 'chair-flip'] as RingStep[]) for (const t of [[165, 300, 120], [41, 344, 47], [90, 0, 76]] as const) {
      const doc = drawn(smi);
      shaped(doc, shape);
      if (!turned(doc, ...t)) continue;
      expect(smilesOf(doc), `${shape} ${t}`).toBe(canonical(smi));
    }
  });

  it('keeps an edge-on drawing\'s centres and double bonds in a saved and reopened file', () => {
    // (the file's coordinates are rounded to a hundredth of a point: OpenSMILES 3.8 and 3.9 as above)
    for (const smi of ['F[C@H](Cl)/C=C/[C@H](Br)I', 'C1CCCC/C=C/CCC1', 'C[C@@H](O)[C@H](N)C(=O)O']) {
      for (const [x, y, z] of [[90, 0, 0], [270, 0, 90], [89.2, 1.5, 33], [91, 0.4, 148]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        expect(smilesOf(readCdxml(writeCdxml(doc)).doc), `${smi} ${x},${y},${z}`).toBe(canonical(smi));
      }
    }
  });

  it('reads a tilted sheet without a double bond', () => {
    // OpenSMILES 3.8 and IUPAC 2013 recommendations P-93 specify the centre's hand.
    const smi = 'CC[C@H](F)O';
    for (const [x, y, z] of [[88, 287.5, 317.5], [209.5, 89.5, 16.5]] as const) {
      const doc = drawn(smi);
      turned(doc, x, y, z);
      expect(smilesOf(doc)).toBe(canonical(smi));
    }
  });
});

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
      }, 60_000);
    }
  }
  it('C/C=C/C1CCC(C)CC1 beside a chair at y = 80°, as found', () => {
    const doc = drawn('C/C=C/C1CCC(C)CC1');
    shaped(doc, 'chair');
    turned(doc, 0, 80, 0);
    // ((E)-1-methyl-4-(prop-1-en-1-yl)cyclohexane; E/Z: IUPAC 2013 recommendations, P-93.4.2.1)
    expect(smilesOf(doc)).toBe(canonical('C/C=C/C1CCC(C)CC1'));
  });
  for (const smi of ['C/C=C/C', 'C/C=C\\C', 'F/C=C\\Cl', 'OCC/C=C\\CC1CCCCC1', 'FC/C=C\\C\\C(F)=C/C1CCCCC1']) {
    it(`${smi} drawn flat, turned edge-on`, () => {
      for (const [x, y, z] of [[90, 0, 0], [0, 90, 0], [270, 0, 0], [0, 270, 0], [90, 37, 0]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        expect(smilesOf(doc), `${x},${y},${z}`).toBe(canonical(smi));
      }
    });
  }
  it('a double bond drawn straight on (its E or Z not given) stays so at every turn', () => {
    // but-2-ene, its four carbons in a line: neither E nor Z (a turn leaves a rounding residue
    // off the line, which says nothing)
    const inLine = ['', '  test', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
      ...[0, 1, 2, 3].map((x) => `${x.toFixed(4).padStart(10)}    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
      '  1  2  1  0', '  2  3  2  0', '  3  4  1  0', 'M  END', ''].join('\n');
    const wrong: string[] = [];
    for (const [x, y, z] of [[45, 45, 0], [0, 30, 0], ...ANGLES] as [number, number, number][]) {
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, inLine, 200, 200));
      turned(doc, x, y, z);
      if (smilesOf(doc) !== canonical('CC=CC')) wrong.push(`${x},${y},${z}: ${smilesOf(doc)}`);
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it('a stereocentre next to the double bond keeps its configuration at every turn', () => {
    // (a centre or E/Z lost seen edge-on, its bonds then in line, is another matter: only one read
    // the other way round is checked, in every trial, by the engine's labels atom by atom)
    const wrong: string[] = [];
    const angles: [number, number, number][] = [[80, 0, 0], [280, 0, 0], [90, 0, 0], [0, 90, 0], [267, 108, 0]];
    for (let x = 0; x < 360; x += 15) for (let y = 0; y < 360; y += 15) angles.push([x, y, 0]);
    for (const smi of ['C/C=C\\[C@H](F)Cl', 'C/C=C/[C@H](F)Cl', 'C/C=C/[C@H](C)O', 'C/C=C\\[C@@H](C)O', 'OC/C=C/[C@H](F)CC']) {
      const was = labels(drawn(smi));
      for (const [x, y, z] of angles) {
        const doc = drawn(smi);
        if (!turned(doc, x, y, z)) continue;
        const now = labels(doc);
        for (const [k, l] of now) if (was.get(k) && was.get(k) !== l) wrong.push(`${smi} ${x},${y},${z}: ${k} ${was.get(k)} -> ${l}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 120_000);
  it('a double bond next to a stereocentre seen edge-on keeps its E or Z (review of #795)', () => {
    // (E)-1-chloro-1-fluorobut-2-ene and (E)-4-fluorohex-2-en-1-ol, each with its centre; turned
    // so the double bond and the centre's bonds lie in a line, the branch holding the centre can't
    // be turned, so the other end is
    for (const smi of ['C/C=C/[C@H](F)Cl', 'OC/C=C/[C@H](F)CC']) {
      for (const [x, y, z] of [[0, 90, 0], [90, 0, 0]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        const got = labels(doc), was = labels(drawn(smi));
        const ez = [...was].filter(([k]) => k.includes('-'));
        expect(ez.length, smi).toBe(1);
        for (const [k, l] of ez) expect(got.get(k), `${smi} ${x},${y},${z}`).toBe(l);
      }
    }
  });
  it('a group moved across a turned double bond by hand changes its E or Z, as the picture shows', () => {
    for (const [x, y, z] of [[0, 75, 0], [0, 45, 0], [75, 0, 0]] as const) {
      const doc = drawn('C/C=C/CC');
      turned(doc, x, y, z);
      // ((E)-pent-2-ene; E/Z: IUPAC 2013 recommendations, P-93.4.2.1)
      expect(smilesOf(doc)).toBe(canonical('C/C=C/CC'));
      // the methyl on C2 mirrored across the double bond's line in the page (its depth as it was)
      const dbl = [...doc.bonds.values()].find((b) => b.order === 2)!;
      const [e, f] = [dbl.a1, dbl.a2].sort((p, q) => doc.degree(p) - doc.degree(q) || p - q);
      const me = [...doc.adj.get(e)!].map((bid) => doc.bonds.get(bid)!).map((b) => (b.a1 === e ? b.a2 : b.a1)).find((o) => o !== f)!;
      const E = doc.atoms.get(e)!, F = doc.atoms.get(f)!, M = doc.atoms.get(me)!;
      expect(doc.degree(me)).toBe(1);
      const l = Math.hypot(F.x - E.x, F.y - E.y), ux = (F.x - E.x) / l, uy = (F.y - E.y) / l;
      const vx = M.x - E.x, vy = M.y - E.y, t = vx * ux + vy * uy;
      doc.edit('Move', () => doc.updateAtom(me, { x: E.x + 2 * t * ux - vx, y: E.y + 2 * t * uy - vy }));
      // ((Z)-pent-2-ene; E/Z: IUPAC 2013 recommendations, P-93.4.2.1)
      expect(smilesOf(doc), `${x},${y},${z}`).toBe(canonical('C/C=C\\CC'));
    }
  });
  it('Clean Up of a double bond turned edge-on keeps its E or Z', () => {
    for (const smi of ['C/C=C/C', 'C/C=C/CC', 'C/C=C/CCC', 'C/C=C\\C', 'F/C=C/Cl']) {
      for (const [x, y, z] of [[0, 90, 0], [90, 0, 0], [0, 270, 0], [90, 37, 0]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        const ed = editorOf(doc);
        for (const o of cleanUpOptions(doc, doc.fragments()[0])) {
          ed.applyCleanUp([o]);
          expect(smilesOf(doc), `${smi} ${x},${y},${z} ${o.label}`).toBe(canonical(smi));
          doc.undo();
        }
      }
    }
  }, 60_000);
  it('Clean Up of a double bond beside a chair or boat turned nearly edge-on keeps its E or Z (review of #795)', () => {
    for (const smi of ['F/C=C/C1CCCCC1', 'C/C=C/C1CCC(C)CC1']) {
      for (const shape of ['chair', 'boat'] as RingStep[]) {
        for (const [x, y, z] of [[0, 80, 0], [0, 90, 0], [80, 0, 0]] as const) {
          const doc = drawn(smi);
          shaped(doc, shape);
          turned(doc, x, y, z);
          expect(smilesOf(doc)).toBe(canonical(smi));
          const ed = editorOf(doc);
          for (const o of cleanUpOptions(doc, doc.fragments()[0])) {
            ed.applyCleanUp([o]);
            expect(smilesOf(doc), `${smi} ${shape} ${x},${y},${z} ${o.label}`).toBe(canonical(smi));
            doc.undo();
          }
        }
      }
    }
  }, 60_000);
  it('Clean Up of a double bond beside a chair redrawn flat for the engine keeps its E or Z (outside review of #795)', () => {
    // (a ring whose chair shows a configuration, or none, is cleaned up from its flat stand-in,
    // which has no depths: the E or Z the depths give is read from the drawing first)
    for (const [smi, x, y] of [['F/C=C/C1CCCCC1', 120, 120], ['C/C=C/C1CCC(C)CC1', 300, 60], ['C/C=C\\C1CCC(C)CC1', 120, 30], ['C/C=C\\C1CCC(C)CC1', 300, 150]] as const) {
      const doc = drawn(smi);
      shaped(doc, 'chair');
      turned(doc, x, y, 0);
      expect(smilesOf(doc)).toBe(canonical(smi));
      const ed = editorOf(doc);
      for (const o of cleanUpOptions(doc, doc.fragments()[0]).slice(0, 2)) {
        ed.applyCleanUp([o]);
        expect(smilesOf(doc), `${smi} ${x},${y} ${o.label}`).toBe(canonical(smi));
        doc.undo();
      }
    }
  }, 60_000);
  it('keeps both exocyclic alkene configurations on chairs and boats', () => {
    // OpenSMILES 3.8–3.9, IUPAC 2013 recommendations P-93.4.2.1.
    for (const smi of ['C/C=C1/CCCC[C@H]1C', 'C/C=C1\\CCCC[C@H]1C']) {
      for (const shape of ['chair', 'boat'] as const) {
        for (const [x, y] of [[0, 0], [40, 0], [90, 0], [45, 75], [180, 30], [270, 120]] as const) {
          const doc = drawn(smi);
          shaped(doc, shape);
          if (x || y) turned(doc, x, y, 0);
          expect(smilesOf(doc), `${smi} ${shape} ${x},${y}`).toBe(canonical(smi));
        }
      }
    }
  }, 60_000);

  it('keeps the new side after dragging across a foreshortened alkene and turning again', () => {
    // E and Z: IUPAC 2013 recommendations P-93.4.2.1 and OpenSMILES 3.9.
    const doc = drawn('C/C=C/C1CCC(C)CC1');
    turned(doc, 80, 40, 0);
    const dbl = [...doc.bonds.values()].find((b) => b.order === 2)!;
    const e = [dbl.a1, dbl.a2].find((id) => doc.neighbors(id).some((a) => doc.degree(a.id) === 1))!;
    const f = e === dbl.a1 ? dbl.a2 : dbl.a1;
    const me = doc.neighbors(e).find((a) => a.id !== f)!;
    const p = doc.atoms.get(e)!, q = doc.atoms.get(f)!;
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    const ux = (q.x - p.x) / l, uy = (q.y - p.y) / l;
    const vx = me.x - p.x, vy = me.y - p.y, t = vx * ux + vy * uy;
    doc.edit('Move', () => doc.moveAtoms([me.id], 2 * (t * ux - vx), 2 * (t * uy - vy)));
    expect(doc.atoms.get(me.id)!.depth).toBeDefined();
    // Reflection across the double bond interchanges E and Z (IUPAC P-93.4.2.1).
    const want = canonical('C/C=C\\C1CCC(C)CC1');
    expect(smilesOf(doc)).toBe(want);
    turned(doc, 0, 30, 0);
    expect(smilesOf(doc)).toBe(want);
  });

  it('a group dragged across a double bond beside a chair changes its E or Z as the picture shows, and keeps it when turned (outside review of #795)', () => {
    // (E)-1-methyl-4-(prop-1-en-1-yl)cyclohexane on a chair, its alkene's methyl dragged across
    // the double bond's line in the page: it reads as the picture then shows, (Z) or (E), whatever
    // depth the turn left the methyl at, and a later turn keeps that
    const E = canonical('C/C=C/C1CCC(C)CC1'), Z = canonical('C/C=C\\C1CCC(C)CC1');
    for (const [x, y] of [[0, 60], [0, 100], [20, 60], [40, 60], [0, 0]] as const) {
      const doc = drawn('C/C=C/C1CCC(C)CC1');
      shaped(doc, 'chair');
      if (x || y) turned(doc, x, y, 0);
      expect(smilesOf(doc)).toBe(E);
      const dbl = [...doc.bonds.values()].find((b) => b.order === 2)!;
      const e = [dbl.a1, dbl.a2].find((k) => doc.neighbors(k).some((a) => doc.degree(a.id) === 1))!, f = e === dbl.a1 ? dbl.a2 : dbl.a1;
      const me = doc.neighbors(e).find((a) => a.id !== f)!, other = doc.neighbors(f).find((a) => a.id !== e)!;
      const P = doc.atoms.get(e)!, Q = doc.atoms.get(f)!;
      const l = Math.hypot(Q.x - P.x, Q.y - P.y), ux = (Q.x - P.x) / l, uy = (Q.y - P.y) / l;
      const vx = me.x - P.x, vy = me.y - P.y, t = vx * ux + vy * uy;
      doc.edit('Move', () => doc.moveAtoms([me.id], P.x + 2 * t * ux - vx - me.x, P.y + 2 * t * uy - vy - me.y));
      // (cis, Z, where the methyl and the ring are now on one side of the bond's line in the page)
      const side = (a: { x: number; y: number }) => Math.sign((Q.x - P.x) * (a.y - P.y) - (Q.y - P.y) * (a.x - P.x));
      const want = side(doc.atoms.get(me.id)!) === side(other) ? Z : E;
      expect(want, `${x},${y}`).toBe(Z);
      expect(smilesOf(doc), `${x},${y}`).toBe(want);
      for (const [x2, y2] of [[0, 30], [30, 0], [0, 60]] as const) {
        if (turned(doc, x2, y2, 0)) expect(smilesOf(doc), `${x},${y} then ${x2},${y2}`).toBe(want);
        doc.undo();
      }
      doc.undo();
      expect(smilesOf(doc)).toBe(E);
    }
  });
  it('a double bond with a long branch seen exactly end-on keeps its E or Z (outside review of #795)', () => {
    // (E)-hex-2-ene with its double bond drawn level, turned a quarter about the vertical: its two
    // carbons fall one over the other
    const s3 = Math.sqrt(3) / 2;
    const pts = [[-0.5, s3], [0, 0], [1, 0], [1.5, -s3], [2.5, -s3], [3, 0]];
    const mol = ['', '  test', '', '  6  5  0  0  0  0  0  0  0  0999 V2000',
      ...pts.map(([px, py]) => `${px.toFixed(4).padStart(10)}${py.toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
      '  1  2  1  0', '  2  3  2  0', '  3  4  1  0', '  4  5  1  0', '  5  6  1  0', 'M  END', ''].join('\n');
    for (const [x, y] of [[0, 90], [0, 270]] as const) {
      const doc = new Doc();
      doc.bulk(() => addMolfile(doc, mol, 200, 200));
      // ((E)-hex-2-ene; E/Z: IUPAC 2013 recommendations, P-93.4.2.1)
      expect(smilesOf(doc)).toBe(canonical('C/C=C/CCC'));
      turned(doc, x, y, 0);
      expect(smilesOf(doc), `${x},${y}`).toBe(canonical('C/C=C/CCC'));
    }
  });
  it('two shapes with a twisted double bond a little either way round are kept apart (outside review of #795)', () => {
    // but-2-ene with its methyls at about 76° and 104° round the bond (cosines +0.24 and −0.24)
    const key = (tz: number) => {
      const doc = new Doc();
      doc.bulk(() => {
        const [a, b, c, d] = [[-0.5, 1, 0], [0, 0, 0], [1, 0, 0], [1.5, tz, 0.97]].map(([px, py, pz]) => doc.addAtom(200 + 14.4 * px, 200 + 14.4 * py, 6, { depth: 14.4 * pz }).id);
        doc.addBond(a, b, 1); doc.addBond(b, c, 2); doc.addBond(c, d, 1);
      });
      return structureKey(doc, doc.atoms.keys());
    };
    expect(key(0.24)).not.toBe(key(-0.24));
  });
  it('a molfile saved or copied keeps E or Z seen edge-on, V2000 and V3000 alike (review of #795)', () => {
    for (const smi of ['C/C=C/C', 'C/C=C/C1CCCCC1']) {
      const was = labels(drawn(smi));
      for (const [x, y, z] of [[0, 90, 0], [90, 0, 0]] as const) {
        const doc = drawn(smi);
        turned(doc, x, y, z);
        for (const v3000 of [false, true]) {
          const got = labels(doc, toMolfile(doc, doc.atoms.keys(), '', { files: true, v3000 }).molblock);
          expect([...got], `${smi} ${x},${y},${z}${v3000 ? ' V3000' : ''}`).toEqual([...was]);
        }
      }
    }
  });
  it('with its real 3-D shape, at y = 150°', async () => {
    const host: PerspectiveHost = { pose: async (mb, cues, L) => buildPose(mb, cues, L), smiles: async (mb) => canonical(mb) };
    const doc = drawn('C/C=C\\C1CCC(C)CC1');
    const prep = await prepareTurn(doc, structuresOf(doc, doc.atoms.keys()), true, host);
    doc.bulk(() => { prep.turn.apply(doc, anglesTurn(0, 150, 0), true); });
    // ((Z)-1-methyl-4-(prop-1-en-1-yl)cyclohexane; E/Z: IUPAC 2013 recommendations, P-93.4.2.1)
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
      }, 60_000);
    }
  }
  it('a boat not turned at all (its =O read for the sulfur, not the ring bond kept from the flat drawing)', () => {
    const doc = drawn('C[C@H]1CC[S@](=O)CC1');
    shaped(doc, 'boat', 16);
    turned(doc, 0, 0, 0);
    // (4-methylthiane 1-oxide, its sulfur a centre as written (OpenSMILES 3.8); IUPAC 2013 recommendations, P-93.5.1)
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
    // (1,4-dimethylcyclohexane, cis or trans not given; IUPAC 2013 recommendations, P-93.5.1)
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
  it('one made wavy again by hand is the person\'s, and stays wavy', () => {
    const doc = chair();
    const w = [...doc.bonds.values()].find((b) => b.display === 'wavy')!;
    doc.edit('Wavy', () => doc.updateBond(w.id, { display: 'wavy' }));
    shaped(doc, 'flat');
    expect(doc.bonds.get(w.id)!.display).toBe('wavy');
  });
  it('one given another order and back is no longer the chair\'s', () => {
    const doc = chair();
    const w = [...doc.bonds.values()].find((b) => b.display === 'wavy')!;
    doc.edit('Double', () => doc.updateBond(w.id, { order: 2 }));
    doc.edit('Single', () => doc.updateBond(w.id, { order: 1 }));
    expect(doc.bonds.get(w.id)!.shapeWavy).toBeUndefined();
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
