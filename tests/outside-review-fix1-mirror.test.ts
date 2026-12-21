// @vitest-environment jsdom
//
// Outside review, follow-up: turning a structure over (Flip, Preserve Stereochemistry; Orient
// Like; Clean Up Options' flipped choices) swaps only the bonds that say which way a stereocentre
// points, dashed ones included. A ring's plain bold edge is swapped too where the chemistry engine
// reads it as a stereocentre's wedge (an earlier version of this file kept it bold as a Haworth
// drawing's perspective edge, which made each of these the mirror image at that centre:
// OC1CCCC[C@@H]1O came out as OC1CCCC[C@H]1O); where it is read for no stereocentre it stays as
// drawn (tests/stereo-cleanup-ring.test.ts). And Clean Up that finds no tidy layout keeping a ring
// double bond's geometry says so.
//
// L-alanine, PubChem CID 5950 (isomeric SMILES as PubChem lists it). A plain dashed bond is read
// as pointing away from the viewer, as a hashed one is (as ChemDraw reads it: src/chem/stereo.ts).
// trans- and cis-cyclohexane-1,2-diol, PubChem CIDs 92886 and 92903. 3-[(Z)-dec-1-en-1-yl]oxolane:
// a made-up test structure, written as SMILES in its test.
// (E)-cyclodecene: IUPAC 2013 recommendations, P-93 (configuration of double bonds): a ring double bond has E or Z from
// eight ring atoms up; cyclooctene is the smallest ring with a stable trans isomer.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { cleanUpOptions } from '../src/chem/cleanup';
import { ringBondIds } from '../src/chem/stereo';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const smilesOf = (doc: Doc) => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

function drawn(smi: string): { doc: Doc; ed: Editor; want: string } {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const want = m.get_smiles() as string;
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const pm = plainMeasure(doc);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  ed.setTool('select');
  return { doc, ed, want };
}
const selectAll = (ed: Editor, doc: Doc) => { ed.sel.atoms = new Set(doc.atoms.keys()); ed.sel.bonds = new Set(doc.bonds.keys()); };
// L- and D-alanine, PubChem CIDs 5950 and 71080 (isomeric SMILES as PubChem lists them)
const L_ALANINE = 'C[C@@H](C(=O)O)N', D_ALANINE = 'C[C@H](C(=O)O)N';
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

/**
 * L-alanine with its one stereo bond drawn as a plain dashed bond (away from the viewer). The
 * drawing gives one wedge or hashed wedge; a hashed one keeps its meaning as a dash (L-alanine),
 * a wedge turned into a dash points the other way (D-alanine).
 */
function dashedAlanine(): { doc: Doc; ed: Editor; want: string } {
  const { doc, ed } = drawn(L_ALANINE);
  const st = [...doc.bonds.values()].filter((b) => b.display === 'wedge' || b.display === 'hashWedge');
  expect(st).toHaveLength(1);
  const want = canonical(st[0].display === 'hashWedge' ? L_ALANINE : D_ALANINE);
  doc.bulk(() => doc.updateBond(st[0].id, { display: 'dash' }));
  expect(smilesOf(doc)).toBe(want);
  return { doc, ed, want };
}

// trans- and cis-cyclohexane-1,2-diol, PubChem CIDs 92886 and 92903
const TRANS_DIOL = 'C1CC[C@H]([C@@H](C1)O)O', CIS_DIOL = 'C1CC[C@@H]([C@@H](C1)O)O';

/**
 * Cyclohexane-1,2-diol with the ring bond between the two OH carbons drawn bold, as a Haworth
 * drawing's front edge: drawn from trans- or cis-cyclohexane-1,2-diol, one carbinol carbon's
 * wedge taken off and its configuration shown by that bold ring bond instead (whichever of the
 * two the bold bond shows, as drawn; `want` is that diol).
 */
function boldEdge(): { doc: Doc; ed: Editor; edge: number; want: string } {
  for (const smi of [TRANS_DIOL, CIS_DIOL]) {
    const { doc, ed } = drawn(smi);
    const carb = [...doc.atoms.values()].filter((a) => a.z === 8).map((o) => [...doc.adj.get(o.id)!].map((bid) => doc.bonds.get(bid)!).map((b) => (b.a1 === o.id ? b.a2 : b.a1))[0]);
    const w = [...doc.bonds.values()].find((b) => (b.display === 'wedge' || b.display === 'hashWedge') && carb.includes(b.a1))!;
    const c = w.a1, other = carb.find((x) => x !== c)!;
    const edge = doc.bondBetween(c, other)!.id;
    doc.bulk(() => {
      doc.updateBond(w.id, { display: 'solid' });
      doc.updateBond(edge, { a1: c, a2: other, display: 'bold' });
    });
    if (smilesOf(doc) === canonical(smi)) return { doc, ed, edge, want: canonical(smi) };
  }
  throw new Error('neither diol');
}

describe('turning a structure over swaps its dashed stereo bonds too', () => {
  it('Flip, Preserve Stereochemistry: a dashed bond becomes bold and the molecule is the same', () => {
    for (const axis of ['h', 'v'] as const) {
      const { doc, ed, want } = dashedAlanine();
      expect(smilesOf(doc)).toBe(want);
      selectAll(ed, doc);
      ed.flip(axis, true);
      expect([...doc.bonds.values()].some((b) => b.display === 'dash')).toBe(false);
      expect(smilesOf(doc), axis).toBe(want);
    }
  });

  it('a plain flip of a dashed stereo bond says it made the mirror image', () => {
    const { doc, ed } = dashedAlanine();
    selectAll(ed, doc);
    expect(ed.flip('h')).toBe('stereo');
  });

  it('Orient Like, turned over: the same molecule', () => {
    const { doc, ed, want } = dashedAlanine();
    expect(smilesOf(doc)).toBe(want);
    ed.reorient([{ atoms: doc.atoms.keys(), f: (p) => ({ x: 400 - p.x, y: p.y }), mirror: true }]);
    expect([...doc.bonds.values()].some((b) => b.display === 'dash')).toBe(false);
    expect(smilesOf(doc)).toBe(want);
  });
});

describe('a ring\'s bold edge read for a stereocentre is swapped like any stereo bond', () => {
  it('Flip, Keeping Configuration turns it over and keeps the molecule; a plain flip calls it a mirror image', () => {
    const { doc, ed, edge, want } = boldEdge();
    expect(smilesOf(doc)).toBe(want);
    selectAll(ed, doc);
    ed.flip('h', true);
    expect(doc.bonds.get(edge)!.display).toBe('hash');
    expect(smilesOf(doc)).toBe(want);
    expect(ed.flip('h')).toBe('stereo');
  });

  it('Clean Up Options\' flipped choices turn it over where it is read for a stereocentre, keeping the molecule', () => {
    const { doc, edge, want } = boldEdge();
    expect(smilesOf(doc)).toBe(want);
    const flipped = cleanUpOptions(doc, doc.fragments()[0]).filter((o) => /Flipped/.test(o.label));
    expect(flipped.length).toBeGreaterThan(0);
    for (const o of flipped) {
      expect(o.displays.get(edge), o.label).toBe('hash');
      const d = new Doc();
      d.bulk(() => {
        const ids = new Map<number, number>();
        for (const a of doc.atoms.values()) { const p = o.pos.get(a.id)!; ids.set(a.id, d.addAtom(p.x, p.y, a.z).id); }
        for (const b of doc.bonds.values()) d.addBond(ids.get(b.a1)!, ids.get(b.a2)!, b.order, o.displays.get(b.id) ?? b.display);
      });
      expect(smilesOf(d), o.label).toBe(want);
    }
  });

  it('Orient Like, turned over, turns it over and keeps the molecule', () => {
    const { doc, ed, edge, want } = boldEdge();
    expect(smilesOf(doc)).toBe(want);
    ed.reorient([{ atoms: doc.atoms.keys(), f: (p) => ({ x: 400 - p.x, y: p.y }), mirror: true }]);
    expect(doc.bonds.get(edge)!.display).toBe('hash');
    expect(smilesOf(doc)).toBe(want);
  });
});

describe('Clean Up keeps a stereocentre shown only by a ring\'s bold bond', () => {
  // 3-[(Z)-dec-1-en-1-yl]oxolane, a made-up test structure: an oxolane whose C3 stereocentre is
  // shown only by a plain bold or hashed ring bond, on the short side of a Z double bond, so a
  // layout that keeps the double bond's geometry turns the ring side over (IUPAC 2013, P-93)
  it('turns the ring bond over when its layout puts the stereocentre the other way round', () => {
    const { doc, ed } = drawn('CCCCCCCC/C=C\\[C@@H]1CCOC1');
    const wedge = [...doc.bonds.values()].find((b) => b.display === 'wedge' || b.display === 'hashWedge')!;
    const centre = [wedge.a1, wedge.a2].find((id) => [...doc.adj.get(id)!].length === 3)!;
    const ring = [...doc.adj.get(centre)!].map((bid) => doc.bonds.get(bid)!).find((b) => b.id !== wedge.id && b.order === 1 && doc.atoms.get(b.a1 === centre ? b.a2 : b.a1)!.z === 6)!;
    // a fixed scatter of the atoms, so Clean Up lays it out afresh
    let seed = 2 * 7919 + 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    doc.bulk(() => {
      doc.updateBond(wedge.id, { display: 'solid' });
      if (ring.a1 !== centre) doc.updateBond(ring.id, { a1: centre, a2: ring.a1 } as never);
      doc.updateBond(ring.id, { display: wedge.display === 'wedge' ? 'bold' : 'hash' });
      for (const a of doc.atoms.values()) doc.updateAtom(a.id, { x: a.x + rnd() * 50, y: a.y + rnd() * 50 });
    });
    const want = canonical('CCCCCCCC/C=C\\[C@@H]1CCOC1');
    expect(smilesOf(doc)).toBe(want);
    // every layout Clean Up offers, the mirror images too
    const opts = cleanUpOptions(doc, doc.fragments()[0]);
    expect(opts.some((o) => /Flipped/.test(o.label))).toBe(true);
    for (const o of opts) {
      const d = new Doc();
      d.bulk(() => {
        const ids = new Map<number, number>();
        for (const a of doc.atoms.values()) { const p = o.pos.get(a.id)!; ids.set(a.id, d.addAtom(p.x, p.y, a.z).id); }
        for (const b of doc.bonds.values()) d.addBond(ids.get(b.a1)!, ids.get(b.a2)!, b.order, o.displays.get(b.id) ?? b.display);
      });
      expect(smilesOf(d), o.label).toBe(want);
    }
    selectAll(ed, doc);
    ed.cleanUp();
    expect(smilesOf(doc)).toBe(want);
  });
});

describe('ring bonds, found once for a drawing', () => {
  it('are the bonds of rings, not the bonds joining them or chains', () => {
    // 4-methylbiphenyl: two benzene rings of 6 bonds, the bond joining them and the methyl's in none;
    // decalin: two six-membered rings sharing a bond, 11 bonds; ethanol: none
    for (const [smi, rings] of [['Cc1ccc(-c2ccccc2)cc1', 12], ['C1CCC2CCCCC2C1', 11], ['CCO', 0]] as const) {
      const { doc } = drawn(smi);
      const inRing = ringBondIds(doc);
      expect([...doc.bonds.values()].filter((b) => inRing.has(b.id)).length, smi).toBe(rings);
    }
  });
});

describe('Clean Up that keeps a ring double bond as drawn says why', () => {
  it('(E)-cyclodecene: left as drawn, and Clean Up says so rather than calling it tidy', () => {
    const { doc, ed, want } = drawn('C1CCCC/C=C/CCC1');
    expect(want).toMatch(/[/\\]/);
    const before = [...doc.atoms.values()].map((a) => [a.x, a.y]);
    const best = cleanUpOptions(doc, doc.fragments()[0])[0];
    expect(best.held).toBe(true);
    selectAll(ed, doc);
    expect(ed.cleanUp()).toBe('kept');
    expect([...doc.atoms.values()].map((a) => [a.x, a.y])).toEqual(before);
    expect(smilesOf(doc)).toBe(want);
  });

  it('a structure that is simply tidy is still "nothing to change"', () => {
    const { doc, ed } = drawn('C1CCCCC1');
    selectAll(ed, doc);
    ed.cleanUp();
    expect(ed.cleanUp()).not.toBe('kept');
  });
});
