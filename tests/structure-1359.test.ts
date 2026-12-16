// @vitest-environment jsdom
//
// Structure chemistry mediums: a saved template keeps its ring-fusion H marks and enhanced stereo,
// a stereocentre read without wedges is reported, Clean Up keeps an alkene's E or Z when a hydrogen
// bond closes a "ring" across it, and a 3-D fusion onto a ring nitrogen doesn't give it a fourth bond.

import { describe, expect, it } from 'vitest';
import { Doc, PARTIAL, type Atom } from '../src/model';
import { freePlacement, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms, type Template } from '../src/chem/templates';
import { distinctChoices, drawnSignature } from '../src/chem/template-choices';
import { fusions3d } from '../src/chem/fuse3d';
import { readPlaced } from '../src/recognise/to-drawing';
import type { ReadGraph } from '../src/recognise/molscribe';
import { cleanUpWays, keepStereo } from '../src/chem/cleanup';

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
    // a mirror image turns every centre round: dot for dash keeps the configuration (IUPAC,
    // Graphical representation of stereochemical configurations, Recommendations 2006, Pure Appl.
    // Chem. 2006, 78, 1897, ST-1.11 H-Dot/H-Dash, the H of a ring fusion shown by a dot or dash)
    const doc = new Doc();
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([templateFromAtoms(doc, decalin(doc), 'trans-Decalin', 'own-1359')!])));
    const out = new Doc();
    const placed = out.edit('p', () => placeTemplate(out, back, { origin: { x: 0, y: 0 }, angle: 0, scale: 14, mirror: true })).map((id) => out.atoms.get(id)!);
    expect(placed.slice(0, 2).map((a: Atom) => a.hDot)).toEqual(['dash', 'dot']);
  });

  it('gives the fusion atoms the H marks and AND group when fused onto a drawn ring, keeping a mark of their own', () => {
    const doc = new Doc();
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([templateFromAtoms(doc, decalin(doc), 'trans-Decalin', 'own-1359')!])));
    // a drawn bond the template's fusion atoms land on: the first has an H-Dash of its own, the
    // second none
    const out = new Doc();
    const [p, q] = out.edit('a', () => {
      const a = out.addAtom(0, 0, 6, { hDot: 'dash' }), b = out.addAtom(0, 14, 6);
      out.addBond(a.id, b.id);
      return [a.id, b.id];
    });
    out.edit('p', () => placeTemplate(out, back, { origin: { x: 0, y: 7 }, angle: 0, scale: 14, mirror: false }, { existing: new Map([[0, p], [1, q]]) }));
    expect(out.atoms.get(p)!.hDot).toBe('dash');
    expect(out.atoms.get(q)!.hDot).toBe('dash');
    expect(out.atoms.get(p)!.enhStereo).toEqual({ type: 'and', group: 1 });
    expect(out.atoms.get(q)!.enhStereo).toEqual({ type: 'and', group: 1 });
    // one undo takes the marks off with the rest of the placement
    out.undo();
    expect(out.atoms.get(q)!.hDot).toBeUndefined();
    expect(out.atoms.get(q)!.enhStereo).toBeUndefined();
  });

  it('does not put an H mark on a fused carbon left with no hydrogen, nor enhanced stereo on an atom that cannot be a stereocentre', () => {
    const doc = new Doc();
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([templateFromAtoms(doc, decalin(doc), 'trans-Decalin', 'own-1359')!])));
    // a drawn chain C-C(p)-N(q)-C: fused by the decalin's central bond onto p-q, p has four carbons
    // (no hydrogen: an H-Dot or H-Dash marks a hydrogen, IUPAC 2006 ST-1.11) and q is an amine N
    // bonded to three carbons, which inverts and is no stereocentre (Eliel & Wilen 1994, 8-6, nitrogen
    // inversion); neither takes the template's marks
    const out = new Doc();
    const [p, q] = out.edit('a', () => {
      const a = out.addAtom(0, 0, 6), b = out.addAtom(0, 14, 7);
      const r = out.addAtom(0, -14, 6), s = out.addAtom(0, 28, 6);
      out.addBond(a.id, b.id); out.addBond(r.id, a.id); out.addBond(b.id, s.id);
      return [a.id, b.id];
    });
    out.edit('p', () => placeTemplate(out, back, { origin: { x: 0, y: 7 }, angle: 0, scale: 14, mirror: false }, { existing: new Map([[0, p], [1, q]]) }));
    expect(out.degree(p)).toBe(4);
    expect(out.atoms.get(p)!.hDot).toBeUndefined();
    expect(out.atoms.get(q)!.hDot).toBeUndefined();
    expect(out.atoms.get(q)!.enhStereo).toBeUndefined();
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
  // (2R,3R)-butane-2,3-diol, CH3-CH(OH)-CH(OH)-CH3: C2 and C3 are both stereocentres (Clayden,
  // Greeves & Warren, Organic Chemistry, 2nd ed., 2012, the chapter on diastereoisomers), read as
  // [C@H] and [C@@H] with one wedge between them: the wedge is C2's (its narrow end), so C3 is flat
  it('warns when two stereocentres share one wedge, which is only the first one\'s', () => {
    const shared = readPlaced(graph(['C', '[C@H]', '[C@@H]', 'C', 'O', 'O'], [[0, 1, 1], [1, 2, 5], [2, 3, 1], [1, 4, 1], [2, 5, 1]]));
    const wedge = shared.bonds.find((b) => b.display !== 'solid')!;
    expect([wedge.a, wedge.b].sort()).toEqual([1, 2]);
    expect(shared.problems.some((p) => /without a wedge or hash/.test(p))).toBe(true);
  });
  // penta-2,3-diene, CH3-CH=C=CH-CH3: a chiral allene, its chirality an axis through the middle
  // carbon, which has two double bonds and is no stereocentre (IUPAC 2013 recommendations, P-93.5.7)
  it('says nothing about an allene\'s middle carbon read as [C@]', () => {
    const allene = readPlaced(graph(['C', 'C', '[C@]', 'C', 'C'], [[0, 1, 1], [1, 2, 2], [2, 3, 2], [3, 4, 1]]));
    expect(allene.bonds.filter((b) => b.order === 2)).toHaveLength(2);
    expect(allene.problems.some((p) => /without a wedge or hash/.test(p))).toBe(false);
  });
  // a sulfoximine's S, S-methyl-S-phenylsulfoximine C[S@](=O)(=N)c1ccccc1, has two double bonds and
  // is a real stereocentre (Clayden, Greeves and Warren, Organic Chemistry 2nd ed. 2012, ch. 14 on
  // sulfur stereocentres), so it is still reported when read with no wedge
  it('still reports a sulfoximine S read as [S@] with no wedge', () => {
    const s = readPlaced(graph(['C', '[S@]', 'O', 'N', 'C'], [[0, 1, 1], [1, 2, 2], [1, 3, 2], [1, 4, 1]]));
    expect(s.problems.some((p) => /without a wedge or hash/.test(p))).toBe(true);
  });
  it('says nothing when the wedge was read', () => {
    const wedged = readPlaced(graph(['C', '[C@@H]', 'O', 'C', 'C'], [[0, 1, 1], [1, 2, 5], [1, 3, 1], [3, 4, 1]]));
    expect(wedged.problems.some((p) => /without a wedge or hash/.test(p))).toBe(false);
  });
});

// ------------------------------------------------------------------ Clean Up

describe('Clean Up keeps an alkene E when a hydrogen bond is drawn across it', () => {
  // (E)-4-hydroxybut-2-enal, HOCH2-CH=CH-CHO, drawn E with a bond from one end's group to the
  // other's: a hydrogen, ionic or partial bond is not a bond that holds the molecule together, so it
  // closes no ring and the C=C stays E (a dative bond does close one: ui-lows-822's chelate) (IUPAC 2013 recommendations,
  // P-93.4.2.1.1, E and Z from the groups on each end)
  const L = 14.4;
  function butenal(doc: Doc, link: (o1: number, o6: number, c3: number) => void): number[] {
    return doc.edit('d', () => {
      const o1 = doc.addAtom(0, 0, 8), c2 = doc.addAtom(L * 0.87, L * 0.5), c3 = doc.addAtom(L * 1.73, 0), c4 = doc.addAtom(L * 2.6, L * 0.5);
      const c5 = doc.addAtom(L * 3.46, 0), o6 = doc.addAtom(L * 4.33, L * 0.5, 8);
      doc.addBond(o1.id, c2.id); doc.addBond(c2.id, c3.id); doc.addBond(c3.id, c4.id, 2); doc.addBond(c4.id, c5.id); doc.addBond(c5.id, o6.id, 2);
      link(o1.id, o6.id, c3.id);
      return [o1, c2, c3, c4, c5, o6].map((a) => a.id);
    });
  }
  const side = (p: { x: number; y: number }[]) => {
    // C2 and C5 on the same side of C3=C4 (Z, +1) or opposite sides (E, -1)
    const [, c2, c3, c4, c5] = p;
    const ux = c4.x - c3.x, uy = c4.y - c3.y;
    const a = ux * (c2.y - c3.y) - uy * (c2.x - c3.x), b = ux * (c5.y - c3.y) - uy * (c5.x - c3.x);
    return Math.sign(a) * Math.sign(b);
  };
  function staysE(doc: Doc, ids: number[]): void {
    expect(side(ids.map((id) => doc.atoms.get(id)!))).toBe(-1);
    const ways = cleanUpWays(doc, new Set(ids));
    expect(ways.length).toBeGreaterThan(0);
    for (const w of ways) {
      const at = new Map(w.moves);
      expect(side(ids.map((id) => at.get(id) ?? doc.atoms.get(id)!))).toBe(-1);
    }
  }

  it('does not draw the hydrogen-bonded "ring" as a ring with the double bond turned Z', () => {
    const doc = new Doc();
    staysE(doc, butenal(doc, (o1, o6) => doc.addBond(o1, o6, 1, 'hydrogen')));
  });
  it('keeps it E when the bond across is ionic or partial', () => {
    const ionic = new Doc();
    staysE(ionic, butenal(ionic, (o1, o6) => ionic.addBond(o1, o6, 1, 'ionic')));
    const partial = new Doc();
    staysE(partial, butenal(partial, (o1, o6) => partial.addBond(o1, o6, PARTIAL)));
  });
  it('does not take a partner bonded to the alkene carbon by a hydrogen bond as one of its groups', () => {
    // a water drawn first (so the lowest-numbered neighbour of C3), hydrogen-bonded to C3 on C2's
    // side: it is no group of the alkene, so its place says nothing about E or Z
    for (const kind of ['hydrogen', 'partial'] as const) {
      const doc = new Doc();
      let w = 0;
      doc.edit('w', () => { w = doc.addAtom(L * 1.73, L, 8).id; });
      const ids = butenal(doc, (_o1, _o6, c3) => kind === 'hydrogen' ? doc.addBond(w, c3, 1, 'hydrogen') : doc.addBond(w, c3, PARTIAL));
      expect(side(ids.map((id) => doc.atoms.get(id)!))).toBe(-1);
      const ways = cleanUpWays(doc, new Set([w, ...ids]));
      expect(ways.length).toBeGreaterThan(0);
      for (const way of ways) {
        const at = new Map(way.moves);
        expect(side(ids.map((id) => at.get(id) ?? doc.atoms.get(id)!))).toBe(-1);
      }
    }
  });
  it('moves only the partner bonded to the mirrored side, not a second one bonded to that partner', () => {
    // a water hydrogen-bonded to O6 and a second water hydrogen-bonded to the first: the first moves
    // with O6's side, the second stays where it was (its bond to the first is stretched instead)
    const doc = new Doc();
    const ids = butenal(doc, () => {});
    const [w1, w2] = doc.edit('w', () => {
      const a = doc.addAtom(L * 5.3, 0, 8).id, b = doc.addAtom(L * 6.3, L, 8).id;
      doc.addBond(a, ids[5], 1, 'hydrogen'); doc.addBond(b, a, 1, 'hydrogen');
      return [a, b];
    });
    const all = [...ids, w1, w2];
    const before = all.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; });
    const after = [[-1.5, 0.87], [-0.5, 0.87], [0, 0], [1, 0], [1.5, 0.87], [2.5, 0.87], [3, 1.73], [4, 2.6]].map(([x, y]) => ({ x: x * L, y: y * L }));
    const second = { ...after[7] };
    const d = (a: number, b: number) => Math.hypot(after[a].x - after[b].x, after[a].y - after[b].y);
    const o6w = d(6, 5);
    expect(keepStereo(doc, all, before, after)).not.toBeNull();
    expect(side(after.slice(0, 6))).toBe(-1);
    // whichever side was mirrored, the second water was not taken along with it
    const moved = after[5].x !== 2.5 * L || after[5].y !== 0.87 * L;
    if (moved) expect(d(6, 5)).toBeCloseTo(o6w, 6);
    expect(after[7]).toEqual(second);
  });
  it('moves a water hydrogen-bonded to a side it mirrors along with that side', () => {
    // a water hydrogen-bonded to each end's O (O1 and O6), and a layout that comes out Z: putting it
    // back to E mirrors one side, which takes its water along (each O...O kept the length it was)
    for (const kind of ['hydrogen', 'ionic', 'partial'] as const) {
      const doc = new Doc();
      const ids = butenal(doc, () => {});
      const link = (a: number, b: number) => kind === 'partial' ? doc.addBond(a, b, PARTIAL) : doc.addBond(a, b, 1, kind);
      const [w1, w6] = doc.edit('w', () => {
        const a = doc.addAtom(-L, L, 8).id, b = doc.addAtom(L * 5.3, 0, 8).id;
        link(a, ids[0]); link(b, ids[5]);
        return [a, b];
      });
      const all = [...ids, w1, w6];
      const before = all.map((id) => { const a = doc.atoms.get(id)!; return { x: a.x, y: a.y }; });
      // O1, C2, C3, C4, C5, O6, then the two waters: C2 and C5 on the same side of C3=C4 (Z)
      const after = [[-1.5, 0.87], [-0.5, 0.87], [0, 0], [1, 0], [1.5, 0.87], [2.5, 0.87], [-2, 1.73], [3, 1.73]].map(([x, y]) => ({ x: x * L, y: y * L }));
      const d = (a: number, b: number) => Math.hypot(after[a].x - after[b].x, after[a].y - after[b].y);
      const o1w = d(6, 0), o6w = d(7, 5);
      expect(keepStereo(doc, all, before, after)).not.toBeNull();
      expect(side(after.slice(0, 6))).toBe(-1);
      expect(d(6, 0)).toBeCloseTo(o1w, 6);
      expect(d(7, 5)).toBeCloseTo(o6w, 6);
      for (let a = 0; a < after.length; a++) for (let b = a + 1; b < after.length; b++) expect(d(a, b)).toBeGreaterThan(L * 0.5);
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

  it('keeps a steroid\'s angular methyl on a shared atom: it is a group of the molecule, not a bond end', () => {
    // 5α-androstane has angular methyls (C18, C19) on C13 and C10 (IUPAC-IUB JCBN, Nomenclature of
    // steroids, Pure Appl. Chem. 1989, 61, 1783): a methyl is part of the skeleton
    const t = templateById('steroid-5a')!;
    const k = t.bonds.find(([a, b]) => a === 0 || b === 0)!;
    const host = k[0] === 0 ? k[1] : k[0];
    const doc = new Doc();
    const c = doc.edit('c', () => { const a = doc.addAtom(0, 0, 6), b = doc.addAtom(14, 0, 6); doc.addBond(a.id, b.id); return a.id; });
    const ids = doc.edit('p', () => placeTemplate(doc, t, freePlacement({ x: 0, y: 0 }, 14), { existing: new Map([[host, c]]), noMerge: true }));
    expect(ids[0]).not.toBe(c);
    expect(doc.bondBetween(c, ids[0])).toBeTruthy();
  });
});

// ------------------------------------------------------------------ template choices and joins

describe('the ways a saved template with enhanced stereo is offered', () => {
  // three centres in a row, the outer two told apart only by their enhanced-stereo groups (MDL
  // enhanced stereo, V3000 STEABS / STERAC: centres in one AND group are inverted together)
  const row = (es: ({ type: 'abs' } | { type: 'and'; group: number })[]): Template => ({
    id: 'own-row', name: 'Row', group: 'own', attach: 0,
    atoms: [[-1, 0, 'C', 0, '', { es: es[0] }], [0, 0, 'C', 0, '', { es: es[1] }], [1, 0, 'C', 0, '', { es: es[2] }]],
    bonds: [[0, 1, 1, 'bold'], [1, 2, 1, 'bold']],
  });
  const way = (angle: number) => ({ origin: { x: 50, y: 50 }, scale: 14, angle, mirror: false });

  it('tells apart two turns that group other centres together (&1 &1 &2 turned round)', () => {
    const t = row([{ type: 'and', group: 1 }, { type: 'and', group: 1 }, { type: 'and', group: 2 }]);
    expect(drawnSignature(t, way(0))).not.toBe(drawnSignature(t, way(Math.PI)));
    // (&1 &2 &1 turned round groups the same centres: the same drawing)
    const u = row([{ type: 'and', group: 1 }, { type: 'and', group: 2 }, { type: 'and', group: 1 }]);
    expect(drawnSignature(u, way(0))).toBe(drawnSignature(u, way(Math.PI)));
  });
  it('keeps both turns of a template whose ends differ only by abs and &1', () => {
    const t = row([{ type: 'abs' }, { type: 'abs' }, { type: 'and', group: 1 }]);
    const choices = [0, Math.PI].map((a) => ({ pl: way(a), existing: new Map<number, number>() }));
    expect(distinctChoices(new Doc(), t, choices, true)).toHaveLength(2);
  });
  it('reads a hand-edited enhanced-stereo value that is not one as no mark, without an error', () => {
    const t = row([{ type: 'abs' }, { type: 'abs' }, { type: 'abs' }]);
    (t.atoms[0][5] as { es: unknown }).es = { type: { toString: null } };
    expect(() => drawnSignature(t, way(0))).not.toThrow();
  });
});

describe('a sawhorse joined by a bond, its central atom landing on a full atom', () => {
  it('keeps the join on the sawhorse atom it is made to, not on the full atom', () => {
    // a neutral amine N with three bonds is full (Clayden, Greeves & Warren, Organic Chemistry, 2nd
    // ed., 2012, ch. 4): a fourth bond to it would need N+
    const t = templateById('sawhorse-staggered')!;
    const doc = new Doc();
    const [n, from] = doc.edit('a', () => {
      const nn = doc.addAtom(0, 0, 7), m1 = doc.addAtom(-14, 0, 6), m2 = doc.addAtom(0, -14, 6), x = doc.addAtom(200, 200, 6);
      doc.addBond(nn.id, m1.id); doc.addBond(nn.id, m2.id);
      return [nn.id, x.id];
    });
    doc.edit('p', () => placeTemplate(doc, t, freePlacement({ x: 0, y: 0 }, 14), { existing: new Map([[0, n]]), noMerge: true, bondFrom: from }));
    expect(doc.bondBetween(from, n)).toBeFalsy();
    expect(doc.degree(from)).toBe(1);
  });
});
