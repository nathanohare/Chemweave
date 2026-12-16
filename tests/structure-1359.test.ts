// @vitest-environment jsdom
//
// Structure chemistry mediums: a saved template keeps its ring-fusion H marks and enhanced stereo,
// a stereocentre read without wedges is reported, Clean Up keeps an alkene's E or Z when a hydrogen
// bond closes a "ring" across it, and a 3-D fusion onto a ring nitrogen doesn't give it a fourth bond.

import { describe, expect, it } from 'vitest';
import { Doc, type Atom } from '../src/model';
import { freePlacement, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { readPlaced } from '../src/recognise/to-drawing';
import type { ReadGraph } from '../src/recognise/molscribe';
import { cleanUpWays } from '../src/chem/cleanup';

// ------------------------------------------------------------------ saved templates

describe('Save as Template keeps H-Dot, H-Dash and enhanced stereo', () => {
  /**
   * The two ring-fusion carbons of trans-decalin, one hydrogen toward the reader (H-Dot) and one away
   * (H-Dash): trans-decalin's fusion hydrogens are on opposite faces (Eliel & Wilen, Stereochemistry
   * of Organic Compounds, 1994, ch. 11, decalins), each centre in an AND group (&1: the racemate,
   * MDL enhanced stereo, as V3000 STEABS / STERAC).
   */
  function decalin(doc: Doc): number[] {
    const L = 14;
    return doc.edit('d', () => {
      const pts: [number, number][] = [[0, -0.5], [0, 0.5], [-0.87, 1], [-1.73, 0.5], [-1.73, -0.5], [-0.87, -1], [0.87, 1], [1.73, 0.5], [1.73, -0.5], [0.87, -1]];
      const ids = pts.map(([x, y], i) => doc.addAtom(100 + x * L, 100 + y * L, 6, i === 0 ? { hDot: 'dot', enhStereo: { type: 'and', group: 1 } } : i === 1 ? { hDot: 'dash', enhStereo: { type: 'and', group: 1 } } : {}).id);
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 6], [6, 7], [7, 8], [8, 9], [9, 0]]) doc.addBond(ids[a], ids[b]);
      return ids;
    });
  }

  it('places the fusion H marks and the AND group back after the settings file round trip', () => {
    const doc = new Doc();
    const t = templateFromAtoms(doc, decalin(doc), 'trans-Decalin', 'own-1359')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    // a drawing that already has an &1 of its own: the template's group gets a number of its own
    const out = new Doc();
    out.edit('a', () => out.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }));
    const placed = out.edit('p', () => placeTemplate(out, back, { origin: { x: 300, y: 300 }, angle: 0, scale: 14, mirror: false })).map((id) => out.atoms.get(id)!);
    expect(placed.slice(0, 2).map((a) => a.hDot)).toEqual(['dot', 'dash']);
    expect(placed.slice(2).every((a) => a.hDot === undefined && a.enhStereo === undefined)).toBe(true);
    expect(placed.slice(0, 2).map((a) => a.enhStereo)).toEqual([{ type: 'and', group: 2 }, { type: 'and', group: 2 }]);
  });

  it('turns the H marks over when the template is placed as its mirror image, so it is the same molecule', () => {
    // a mirror image turns every centre round: dot for dash keeps the configuration (IUPAC 2013, P-93.5.1.1, the H of a ring fusion shown by a dot or dash)
    const doc = new Doc();
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([templateFromAtoms(doc, decalin(doc), 'trans-Decalin', 'own-1359')!])));
    const out = new Doc();
    const placed = out.edit('p', () => placeTemplate(out, back, { origin: { x: 0, y: 0 }, angle: 0, scale: 14, mirror: true })).map((id) => out.atoms.get(id)!);
    expect(placed.slice(0, 2).map((a: Atom) => a.hDot)).toEqual(['dash', 'dot']);
  });
});

// ------------------------------------------------------------------ structure reader

describe('a stereocentre read without a wedge is reported', () => {
  const graph = (symbols: string[], edges: [number, number, number][]): ReadGraph => {
    const m = symbols.map(() => symbols.map(() => 0));
    for (const [a, b, t] of edges) m[a][b] = t;
    return { smiles: '', symbols, coords: symbols.map((_, i) => [i / 10, 0]), edges: m, atomScores: symbols.map(() => 1), confidence: 1 };
  };
  // (R)-butan-2-ol, CH3-CH(OH)-CH2CH3: C2 is its one stereocentre (Clayden, Greeves & Warren,
  // Organic Chemistry, 2nd ed., 2012, the chapter on stereochemistry), read as [C@@H]
  it('warns when [C@@H] has no wedge or hash on any bond', () => {
    const flat = readPlaced(graph(['C', '[C@@H]', 'O', 'C', 'C'], [[0, 1, 1], [1, 2, 1], [1, 3, 1], [3, 4, 1]]));
    expect(flat.problems.some((p) => /without a wedge or hash/.test(p))).toBe(true);
  });
  it('says nothing when the wedge was read', () => {
    const wedged = readPlaced(graph(['C', '[C@@H]', 'O', 'C', 'C'], [[0, 1, 1], [1, 2, 5], [1, 3, 1], [3, 4, 1]]));
    expect(wedged.problems.some((p) => /without a wedge or hash/.test(p))).toBe(false);
  });
});

// ------------------------------------------------------------------ Clean Up

describe('Clean Up keeps an alkene E when a hydrogen bond is drawn across it', () => {
  it('does not draw the hydrogen-bonded "ring" as a ring with the double bond turned Z', () => {
    // (E)-4-hydroxybut-2-enal, HOCH2-CH=CH-CHO, drawn E with a hydrogen bond from the OH to the
    // aldehyde O: a hydrogen bond is not a covalent bond, so it closes no ring and the C=C stays E
    // (IUPAC 2013 recommendations, P-93.4.2.1.1, E and Z from the groups on each end)
    const doc = new Doc();
    const L = 14.4;
    const ids = doc.edit('d', () => {
      const o1 = doc.addAtom(0, 0, 8), c2 = doc.addAtom(L * 0.87, L * 0.5), c3 = doc.addAtom(L * 1.73, 0), c4 = doc.addAtom(L * 2.6, L * 0.5);
      const c5 = doc.addAtom(L * 3.46, 0), o6 = doc.addAtom(L * 4.33, L * 0.5, 8);
      doc.addBond(o1.id, c2.id); doc.addBond(c2.id, c3.id); doc.addBond(c3.id, c4.id, 2); doc.addBond(c4.id, c5.id); doc.addBond(c5.id, o6.id, 2);
      doc.addBond(o1.id, o6.id, 1, 'hydrogen');
      return [o1, c2, c3, c4, c5, o6].map((a) => a.id);
    });
    const side = (p: { x: number; y: number }[]) => {
      // C2 and C5 on the same side of C3=C4 (Z, +1) or opposite sides (E, -1)
      const [, c2, c3, c4, c5] = p;
      const ux = c4.x - c3.x, uy = c4.y - c3.y;
      const a = ux * (c2.y - c3.y) - uy * (c2.x - c3.x), b = ux * (c5.y - c3.y) - uy * (c5.x - c3.x);
      return Math.sign(a) * Math.sign(b);
    };
    expect(side(ids.map((id) => doc.atoms.get(id)!))).toBe(-1);
    const ways = cleanUpWays(doc, new Set(ids));
    expect(ways.length).toBeGreaterThan(0);
    for (const w of ways) {
      const at = new Map(w.moves);
      expect(side(ids.map((id) => at.get(id) ?? doc.atoms.get(id)!))).toBe(-1);
    }
  });
});

// ------------------------------------------------------------------ 3-D fusion

describe('fusing a chair with axial and equatorial bonds at a ring nitrogen', () => {
  it('gives the shared neutral N three bonds, not four', () => {
    // fused at N, two six-membered rings make quinolizidine (octahydro-2H-quinolizine), whose
    // bridgehead N is a neutral tertiary amine with three bonds (Joule & Mills, Heterocyclic
    // Chemistry, 5th ed., 2010, quinolizines): a fourth bond would need N+
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('c', () => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, 14.4)); });
    doc.edit('n', () => doc.updateAtom(ids[0], { z: 7 }));
    const n = ids[0];
    let tried = 0;
    for (const b of [...doc.bonds.values()].filter((x) => x.a1 === n || x.a2 === n)) {
      for (const f of fusions3d(doc, templateById('chair-ae')!, b.id) ?? []) {
        doc.edit('f', () => placeTemplate(doc, templateById('chair-ae')!, { origin: { x: 0, y: 0 }, scale: f.len, angle: 0, mirror: false, pts: f.pts }, { existing: f.existing, move: f.move, noMerge: true, depth: f.depth, atomDepth: f.atomDepth }));
        expect(doc.adj.get(n)!.length).toBe(3);
        expect(doc.atoms.get(n)!.charge).toBe(0);
        doc.undo();
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(0);
  });
});
