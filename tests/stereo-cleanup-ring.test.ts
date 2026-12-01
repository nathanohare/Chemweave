// @vitest-environment jsdom
//
// Clean Up Structure, the ring shapes (chairs, Fuse a Ring Here, the 3-D templates) and the
// mirror images meant to keep a molecule (Clean Up's flipped layouts, Flip and Orient Like
// keeping configuration, a template placed mirrored) never change the molecule the chemistry
// engine reads, compared as canonical isomeric SMILES; and Make Editable's Compare with Original
// card shows the picture as the page shows it.
//
// Sources of the molecules (isomeric SMILES as PubChem lists them, or as written here):
// - trans- and cis-cyclohexane-1,2-diol: PubChem CIDs 92886 and 92903.
// - trans-hydrindane ((3aS,7aS)-octahydro-1H-indene) and cis-hydrindane: PubChem CIDs 643588 and 643587.
// - trans- and cis-decalin: PubChem keeps no record of either apart from decalin (CID 7044, every
//   name and CAS number of the two goes to it). They are written as PubChem writes the
//   hydrindanes, the second ring one carbon longer: the hydrogens on C4a and C8a on opposite faces
//   (trans) or the same face (cis), IUPAC 2013 recommendations, P-93.5.1.1 (OpenSMILES
//   specification, 3.9: neighbours in the order written, an implicit H straight after the atom
//   before, a ring-closure digit where it is written).
// - 5α-androstane: PubChem CID 94144. β-D-glucopyranose: PubChem CID 64689.
// - 3-[(E)-dec-1-en-1-yl]oxolane and (Z)-1-methyl-4-(prop-1-en-1-yl)cyclohexane: made-up test
//   structures, written here as SMILES (E and Z: IUPAC 2013 recommendations, P-93).
// - 1,4-dimethylcyclohexane and 1,2,4-trimethylcyclohexane: drawn here, cis or trans as drawn.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { cleanUpOptions } from '../src/chem/cleanup';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { sheetTurn } from '../src/editor/perspective';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { comparePanes } from '../src/ui/doc-compare-card';
import type { FromPicture } from '../src/document/document';
import { ACS_1996 } from '../src/style';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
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
/** Each Clean Up Options choice, drawn on its own: the molecule it gives, by its label. */
const eachOption = (doc: Doc) => {
  const ed = editorOf(doc);
  return cleanUpOptions(doc, doc.fragments()[0]).map((o) => {
    // put in as Clean Up puts it (one undo step), read, and taken back
    ed.applyCleanUp([o]);
    const smiles = smilesOf(doc);
    doc.undo();
    return { label: o.label, smiles };
  });
};

describe('Clean Up Options\' flipped layouts keep a stereocentre shown by a ring\'s bold bond', () => {
  it('3-[(E)-dec-1-en-1-yl]oxolane, its C3 shown only by a bold ring bond', () => {
    const doc = drawn('CCCCCCCC/C=C/[C@@H]1CCOC1');
    const wedge = [...doc.bonds.values()].find((b) => b.display === 'wedge' || b.display === 'hashWedge')!;
    const centre = [wedge.a1, wedge.a2].find((id) => [...doc.adj.get(id)!].length === 3)!;
    const ring = [...doc.adj.get(centre)!].map((bid) => doc.bonds.get(bid)!).find((b) => b.id !== wedge.id && b.order === 1 && doc.atoms.get(b.a1 === centre ? b.a2 : b.a1)!.z === 6)!;
    doc.bulk(() => {
      doc.updateBond(wedge.id, { display: 'solid' });
      if (ring.a1 !== centre) doc.updateBond(ring.id, { a1: centre, a2: ring.a1 } as never);
      doc.updateBond(ring.id, { display: wedge.display === 'wedge' ? 'bold' : 'hash' });
    });
    const want = canonical('CCCCCCCC/C=C/[C@@H]1CCOC1');
    expect(smilesOf(doc)).toBe(want);
    const opts = eachOption(doc);
    expect(opts.some((o) => /Flipped/.test(o.label))).toBe(true);
    for (const o of opts) expect(o.smiles, o.label).toBe(want);
  });

  it('trans- and cis-cyclohexane-1,2-diol, one centre shown by the bold ring bond between the two', () => {
    for (const smi of [TRANS_DIOL, CIS_DIOL]) {
      const doc = boldDiol(smi);
      const opts = eachOption(doc);
      expect(opts.some((o) => /Flipped/.test(o.label))).toBe(true);
      for (const o of opts) expect(o.smiles, o.label).toBe(canonical(smi));
    }
  });
});

const TRANS_DIOL = 'C1CC[C@H]([C@@H](C1)O)O', CIS_DIOL = 'C1CC[C@@H]([C@@H](C1)O)O';
/**
 * Cyclohexane-1,2-diol drawn from its SMILES, one carbinol carbon's wedge taken off and shown
 * instead by the ring bond to the other drawn bold or hashed from it (whichever shows the
 * molecule: the drawing is only made here, the test is what is done to it).
 */
function boldDiol(smi: string): Doc {
  for (const look of ['bold', 'hash'] as const) {
    const doc = drawn(smi);
    const carb = [...doc.atoms.values()].filter((a) => a.z === 8).map((o) => [...doc.adj.get(o.id)!].map((bid) => doc.bonds.get(bid)!).map((b) => (b.a1 === o.id ? b.a2 : b.a1))[0]);
    const w = [...doc.bonds.values()].find((b) => (b.display === 'wedge' || b.display === 'hashWedge') && carb.includes(b.a1))!;
    const c = w.a1, other = carb.find((x) => x !== c)!;
    const edge = doc.bondBetween(c, other)!;
    doc.bulk(() => {
      doc.updateBond(w.id, { display: 'solid' });
      doc.updateBond(edge.id, { a1: c, a2: other, display: look });
    });
    if (smilesOf(doc) === canonical(smi)) return doc;
  }
  throw new Error('no drawing');
}

const TRANS_DECALIN = 'C1CC[C@H]2CCCC[C@@H]2C1', CIS_DECALIN = 'C1CC[C@H]2CCCC[C@H]2C1';
// (3aS,7aS)-octahydro-1H-indene, PubChem CID 643588 (trans-hydrindane is chiral: the template
// draws this one of the pair; CID 638055 is the other), and cis, PubChem CID 643587
const TRANS_HYDRINDANE = 'C1CC[C@H]2CCC[C@@H]2C1', CIS_HYDRINDANE = 'C1CC[C@H]2CCC[C@H]2C1';
// PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';
// 5α-androstane, PubChem CID 94144
const ANDROSTANE_5A = 'C[C@@]12CCC[C@H]1[C@@H]3CC[C@H]4CCCC[C@@]4([C@H]3CC2)C';

function template(id: string, mirror = false): Doc {
  const doc = new Doc();
  doc.bulk(() => placeTemplate(doc, templateById(id)!, { ...freePlacement({ x: 200, y: 200 }, doc.style.bondLength), mirror }));
  return doc;
}

describe('fused rings drawn as chairs keep cis and trans', () => {
  it('the decalin and hydrindane templates', () => {
    expect(smilesOf(template('trans-decalin'))).toBe(canonical(TRANS_DECALIN));
    expect(smilesOf(template('cis-decalin'))).toBe(canonical(CIS_DECALIN));
    expect(smilesOf(template('cis-decalin-2'))).toBe(canonical(CIS_DECALIN));
    expect(smilesOf(template('trans-hydrindane'))).toBe(canonical(TRANS_HYDRINDANE));
    expect(smilesOf(template('cis-hydrindane'))).toBe(canonical(CIS_HYDRINDANE));
    expect(canonical(TRANS_DECALIN)).not.toBe(canonical(CIS_DECALIN));
  });

  it('a 5α-steroid template keeps its ring fusions (5α-androstane)', () => {
    expect(smilesOf(template('steroid-5a'))).toBe(canonical(ANDROSTANE_5A));
  });

  it('Fuse a Ring Here: a chair fused trans or cis onto a chair', () => {
    for (const onto of ['chair', 'chair-2']) {
      const base = template('chair');
      const bond = [...base.bonds.keys()][0];
      const ways = editorOf(base).ringFusions(bond, [onto]);
      expect(ways.map((w) => w.note).some((n) => n.startsWith('trans'))).toBe(true);
      expect(ways.map((w) => w.note).some((n) => n.startsWith('cis'))).toBe(true);
      for (const w of ways) {
        const doc = new Doc();
        doc.restoreContents(base.contents());
        expect(editorOf(doc).fuseRing(bond, w.id, w.index)).toBe(true);
        expect(smilesOf(doc), `${onto} ${w.note}`).toBe(canonical(w.note.startsWith('trans') ? TRANS_DECALIN : CIS_DECALIN));
      }
    }
  });
});

/** A flat cyclohexane (corner at the top) with substituents: ring place and how the bond is drawn. */
function hexWith(doc: Doc, subs: [number, BondDisplay][]): number[] {
  const L = doc.style.bondLength;
  const ring: number[] = [];
  for (let k = 0; k < 6; k++) { const t = (-90 + 60 * k) * Math.PI / 180; ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id); }
  ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
  for (const [k, d] of subs) {
    const t = (-90 + 60 * k) * Math.PI / 180;
    const a = doc.atoms.get(ring[k])!;
    doc.addBond(ring[k], doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t)).id, 1, d);
  }
  return ring;
}
const step = (doc: Doc, ring: number[], s: RingStep) => {
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  doc.edit('ring', () => stepRing(doc, got.ring, s));
};

describe('Clean Up keeps a configuration shown by a ring\'s shape', () => {
  const keeps = (doc: Doc, want: string) => {
    expect(smilesOf(doc)).toBe(want);
    const opts = eachOption(doc);
    expect(opts.some((o) => /Flipped/.test(o.label))).toBe(true);
    for (const o of opts) expect(o.smiles, o.label).toBe(want);
    // and Clean Up itself leaves no depth behind to say otherwise
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys());
    ed.cleanUp();
    expect(smilesOf(doc)).toBe(want);
    expect([...doc.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
  };
  it('trans-decalin', () => keeps(template('trans-decalin'), canonical(TRANS_DECALIN)));
  it('5α-androstane', () => keeps(template('steroid-5a'), canonical(ANDROSTANE_5A)));
  it('β-D-glucopyranose drawn as a chair', () => keeps(template('b-glc-chair'), canonical(BETA_GLUCOSE)));
  it('trans-cyclohexane-1,2-diol drawn flat, then as a chair', () => {
    const doc = drawn(TRANS_DIOL);
    const ring = [...doc.atoms.values()].filter((a) => a.z === 6).map((a) => a.id);
    step(doc, ring, 'chair');
    expect([...doc.bonds.values()].some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(false);
    keeps(doc, canonical(TRANS_DIOL));
  });
});

describe('mirror images meant to keep the molecule turn depths over too', () => {
  const flipKeeps = (doc: Doc, want: string) => {
    expect(smilesOf(doc)).toBe(want);
    for (const axis of ['h', 'v'] as const) {
      const ed = editorOf(doc);
      ed.sel.atoms = new Set(doc.atoms.keys());
      ed.sel.bonds = new Set(doc.bonds.keys());
      ed.flip(axis, true);
      expect(smilesOf(doc), `Flip ${axis}, Keeping Configuration`).toBe(want);
      ed.reorient([{ atoms: doc.atoms.keys(), f: (p) => ({ x: 400 - p.x, y: p.y }), mirror: true }]);
      expect(smilesOf(doc), 'Orient Like, turned over').toBe(want);
    }
  };
  it('trans-hydrindane', () => flipKeeps(template('trans-hydrindane'), canonical(TRANS_HYDRINDANE)));
  it('5α-androstane', () => flipKeeps(template('steroid-5a'), canonical(ANDROSTANE_5A)));
  it('β-D-glucopyranose drawn as a chair', () => flipKeeps(template('b-glc-chair'), canonical(BETA_GLUCOSE)));
  it('trans-cyclohexane-1,2-diol with a bold ring bond', () => flipKeeps(boldDiol(TRANS_DIOL), canonical(TRANS_DIOL)));
  it('a plain flip of a chair says it made the mirror image', () => {
    const doc = template('b-glc-chair');
    const ed = editorOf(doc);
    ed.sel.atoms = new Set(doc.atoms.keys());
    ed.sel.bonds = new Set(doc.bonds.keys());
    expect(ed.flip('h')).toBe('stereo');
  });
  it('a template placed as its mirror image is the same molecule', () => {
    expect(smilesOf(template('steroid-5a', true))).toBe(canonical(ANDROSTANE_5A));
    expect(smilesOf(template('b-glc-chair', true))).toBe(canonical(BETA_GLUCOSE));
  });
  it('Turn in 3-D of a flat sheet: a ring\'s bold bond read for a centre, seen from behind', () => {
    const doc = boldDiol(TRANS_DIOL);
    const turn = sheetTurn(doc, doc.atoms.keys());
    // half a turn about the page's up and down: the sheet seen from behind
    doc.edit('Turn', () => turn.apply(doc, [-1, 0, 0, 0, 1, 0, 0, 0, -1]));
    expect(smilesOf(doc)).toBe(canonical(TRANS_DIOL));
  });
});

describe('a ring\'s shape shows only configurations there are', () => {
  it('no wedge is written for an atom with no configuration (adamantane, quinuclidine, DABCO, bicyclo[2.2.2]octane)', () => {
    for (const id of ['adamantane-3d', 'quinuclidine', 'dabco', 'bicyclo222']) {
      const doc = template(id);
      const mol = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
      // V2000 bond lines: the fourth number is the stereo (BIOVIA CTfile Formats)
      const stereo = mol.split('\n').filter((l) => /^\s*\d+\s+\d+\s+\d+\s+\d+\s*$/.test(l) && l.length >= 12).map((l) => Number(l.slice(9, 12)));
      expect(stereo.filter((x) => x !== 0), id).toEqual([]);
    }
  });
  it('Clean Up\'s flipped layouts leave a bold ring bond alone where no configuration is shown (methylcyclohexane C1)', () => {
    const doc = drawn('CC1CCCCC1');
    const me = [...doc.atoms.values()].find((a) => doc.degree(a.id) === 1)!;
    const c1 = [...doc.adj.get(me.id)!].map((bid) => doc.bonds.get(bid)!).map((b) => (b.a1 === me.id ? b.a2 : b.a1))[0];
    const edge = [...doc.adj.get(c1)!].map((bid) => doc.bonds.get(bid)!).find((b) => b.a1 !== me.id && b.a2 !== me.id)!;
    doc.bulk(() => doc.updateBond(edge.id, { a1: c1, a2: edge.a1 === c1 ? edge.a2 : edge.a1, display: 'bold' }));
    for (const o of cleanUpOptions(doc, doc.fragments()[0]).filter((x) => /Flipped/.test(x.label))) expect(o.displays.get(edge.id), o.label).toBe('bold');
  });
});

describe('flat, chair and flat again: the drawing comes back as it was', () => {
  it('1,4-dimethylcyclohexane (cis or trans not given): wavy on the chair, plain again when flat', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.bulk(() => { ring = hexWith(doc, [[0, 'solid'], [3, 'solid']]); });
    const want = smilesOf(doc);
    step(doc, ring, 'chair');
    expect([...doc.bonds.values()].filter((b) => b.display === 'wavy')).toHaveLength(2);
    step(doc, ring, 'flat');
    expect([...doc.bonds.values()].map((b) => b.display).filter((d) => d !== 'solid')).toEqual([]);
    expect(smilesOf(doc)).toBe(want);
  });

  it('1,2,4-trimethylcyclohexane with two methyls wedged: the plain one stays plain', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.bulk(() => { ring = hexWith(doc, [[0, 'wedge'], [1, 'hashWedge'], [3, 'solid']]); });
    const want = smilesOf(doc);
    step(doc, ring, 'chair');
    step(doc, ring, 'flat');
    expect([...doc.bonds.values()].some((b) => b.display === 'wavy')).toBe(false);
    expect(smilesOf(doc)).toBe(want);
  });
});

describe('the chair\'s wavy bonds', () => {
  it('a wavy bond drawn by hand stays wavy through chair and back', () => {
    const doc = new Doc();
    let ring: number[] = [];
    doc.bulk(() => { ring = hexWith(doc, [[0, 'wavy'], [3, 'wedge']]); });
    const wavy = [...doc.bonds.values()].find((b) => b.display === 'wavy')!.id;
    const want = smilesOf(doc);
    step(doc, ring, 'chair');
    step(doc, ring, 'flat');
    expect(doc.bonds.get(wavy)!.display).toBe('wavy');
    expect(smilesOf(doc)).toBe(want);
  });
  it('a group of no given face next to a double bond is not drawn wavy (its E or Z kept)', () => {
    const want = canonical('C/C=C\\C1CCC(C)CC1');
    const doc = drawn('C/C=C\\C1CCC(C)CC1');
    expect(smilesOf(doc)).toBe(want);
    const ring = [...doc.atoms.values()].filter((a) => doc.degree(a.id) >= 2 && [...doc.adj.get(a.id)!].every((bid) => doc.bonds.get(bid)!.order === 1) && a.z === 6).map((a) => a.id);
    const vr = viewRingOf(doc, ring);
    if (!('ring' in vr)) throw new Error(vr.why);
    // the methyl at C4 wedged (C4's face given, C1's not)
    const c4 = vr.ring.subs.find((x) => doc.degree(x.first) === 1)!;
    doc.bulk(() => doc.updateBond(c4.bond, { a1: c4.at, a2: c4.first, display: 'wedge' }));
    for (const v of ['chair', 'chair-flip', 'boat'] as const) {
      step(doc, vr.ring.ring, v);
      expect(smilesOf(doc), v).toMatch(/[/\\]/);
      step(doc, vr.ring.ring, 'flat');
    }
  });
});

describe('Compare with Original shows the picture as the page shows it', () => {
  /** A canvas context that keeps its transform, and where each drawImage's corners land. */
  function recording() {
    const drawn: { x: number; y: number }[][] = [];
    let m = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    const mul = (n: number[]) => { const [a, b, c, d, e, f] = m; m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f]; };
    const at = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
    const g = {
      fillStyle: '', fillRect() {}, save() { stack.push(m); }, restore() { m = stack.pop() ?? [1, 0, 0, 1, 0, 0]; },
      translate(x: number, y: number) { mul([1, 0, 0, 1, x, y]); }, rotate(t: number) { mul([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]); },
      scale(x: number, y: number) { mul([x, 0, 0, y, 0, 0]); }, transform(...n: number[]) { mul(n); }, setTransform(...n: number[]) { m = n; },
      drawImage(...a: number[]) {
        const [x, y, w, h] = a.length === 9 ? a.slice(5) : a.length === 5 ? a.slice(1) : [a[1], a[2], 0, 0];
        // corners of the image: its top left, top right and bottom left
        drawn.push([at(x, y), at(x + w, y), at(x, y + h)]);
      },
    };
    return { g, drawn };
  }
  const run = (pic: Partial<FromPicture['picture']>) => {
    const rec = recording();
    const getContext = HTMLCanvasElement.prototype.getContext;
    const Img = window.Image;
    HTMLCanvasElement.prototype.getContext = (() => rec.g) as never;
    // an image that is there at once, 100 by 50 pixels
    (window as unknown as { Image: unknown }).Image = class { onload: (() => void) | null = null; naturalWidth = 100; naturalHeight = 50; set src(_s: string) { this.onload?.(); } };
    try {
      const fp: FromPicture = { picture: { kind: 'picture', src: 'data:image/png;base64,', w: 200, h: 100, ...pic }, at: { x: 0, y: 0, w: 200, h: 100 }, style: 'default' };
      const panes = comparePanes(new Doc().contents(), fp, ACS_1996);
      const c = panes.querySelector('canvas')!;
      return { w: parseFloat(c.style.width), h: parseFloat(c.style.height), cw: c.width, ch: c.height, corners: rec.drawn[0] };
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
      (window as unknown as { Image: unknown }).Image = Img;
    }
  };
  const near = (p: { x: number; y: number }, x: number, y: number) => { expect(p.x).toBeCloseTo(x, 3); expect(p.y).toBeCloseTo(y, 3); };

  it('as stored: the picture fills the side, the right way up', () => {
    const r = run({});
    expect(r.w).toBeGreaterThan(r.h);
    near(r.corners[0], 0, 0);
    near(r.corners[1], r.cw, 0);
  });
  it('turned 90° clockwise: the side is upright, the picture\'s top left at the top right', () => {
    const r = run({ rot: 90 });
    expect(r.h).toBeGreaterThan(r.w);
    expect(r.h / r.w).toBeCloseTo(2, 1);
    near(r.corners[0], r.cw, 0);
    near(r.corners[1], r.cw, r.ch);
    near(r.corners[2], 0, 0);
  });
  it('flipped across: the picture\'s top left at the top right', () => {
    const r = run({ flipH: true });
    near(r.corners[0], r.cw, 0);
    near(r.corners[1], 0, 0);
  });
  it('flipped up and down: the picture\'s top left at the bottom left', () => {
    const r = run({ flipV: true });
    near(r.corners[0], 0, r.ch);
  });
});
