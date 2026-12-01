// @vitest-environment jsdom
//
// Clean Up Structure and the ring shapes (chairs, Fuse a Ring Here, the decalin templates) never
// change the molecule the chemistry engine reads, compared as canonical isomeric SMILES before and
// after; and Make Editable's Compare with Original card shows the picture as the page shows it.
//
// - A stereocentre shown only by a ring's plain bold bond, beside an (E) double bond (IUPAC 2013
//   recommendations, P-93, configuration of double bonds): Clean Up Options' flipped layouts keep
//   it (a made-up test structure, as in the earlier Clean Up tests).
// - Decalin and hydrindane drawn as chairs: trans- and cis-decalin are decahydronaphthalene with
//   the hydrogens on C4a and C8a on opposite or the same faces (IUPAC 2013 recommendations,
//   P-93.5.1.1, cis and trans in rings). In SMILES (OpenSMILES specification, section 3.9,
//   tetrahedral centres: neighbours in the order written, an implicit H straight after the atom
//   before, a ring-closure digit where it is written), C1CC[C@H]2CCCC[C@@H]2C1 has the two
//   hydrogens on opposite faces (trans) and C1CC[C@H]2CCCC[C@H]2C1 on the same face (cis); worked
//   by hand on a flat drawing, the same for the hydrindanes with a five-membered second ring.
// - 5α-androstane: PubChem CID 94144, isomeric SMILES as PubChem lists it.
// - 1,4-dimethylcyclohexane drawn without cis or trans keeps plain bonds through chair and back.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { cleanUpOptions } from '../src/chem/cleanup';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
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
const eachOption = (doc: Doc) => cleanUpOptions(doc, doc.fragments()[0]).map((o) => {
  const d = new Doc();
  d.bulk(() => {
    const ids = new Map<number, number>();
    for (const a of doc.atoms.values()) { const p = o.pos.get(a.id)!; ids.set(a.id, d.addAtom(p.x, p.y, a.z).id); }
    for (const b of doc.bonds.values()) d.addBond(ids.get(b.a1)!, ids.get(b.a2)!, b.order, o.displays.get(b.id) ?? b.display);
  });
  return { label: o.label, smiles: smilesOf(d) };
});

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
    const want = smilesOf(doc);
    expect(want).toMatch(/@/);
    expect(want).toMatch(/[/\\]/);
    const opts = eachOption(doc);
    expect(opts.some((o) => /Flipped/.test(o.label))).toBe(true);
    for (const o of opts) expect(o.smiles, o.label).toBe(want);
  });

  it('cyclohexane-1,2-diol with a bold ring bond between its two OH carbons', () => {
    const doc = drawn('OC1CCCCC1O');
    const oh = [...doc.atoms.values()].filter((a) => a.z === 8).map((o) => [...doc.adj.get(o.id)!].map((bid) => doc.bonds.get(bid)!).map((b) => (b.a1 === o.id ? b.a2 : b.a1))[0]);
    const edge = [...doc.bonds.values()].find((b) => oh.includes(b.a1) && oh.includes(b.a2))!.id;
    doc.bulk(() => doc.updateBond(edge, { display: 'bold' }));
    const want = smilesOf(doc);
    expect(want).toMatch(/@/);
    for (const o of eachOption(doc)) expect(o.smiles, o.label).toBe(want);
  });
});

const TRANS_DECALIN = 'C1CC[C@H]2CCCC[C@@H]2C1', CIS_DECALIN = 'C1CC[C@H]2CCCC[C@H]2C1';
const TRANS_HYDRINDANE = 'C1CC[C@H]2CCC[C@@H]2C1', CIS_HYDRINDANE = 'C1CC[C@H]2CCC[C@H]2C1';
// 5α-androstane, PubChem CID 94144
const ANDROSTANE_5A = 'C[C@@]12CCC[C@H]1[C@@H]3CC[C@H]4CCCC[C@@]4([C@H]3CC2)C';

describe('fused rings drawn as chairs keep cis and trans', () => {
  const template = (id: string) => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    return doc;
  };
  it('the decalin and hydrindane templates', () => {
    expect(smilesOf(template('trans-decalin'))).toBe(canonical(TRANS_DECALIN));
    expect(smilesOf(template('cis-decalin'))).toBe(canonical(CIS_DECALIN));
    expect(smilesOf(template('cis-decalin-2'))).toBe(canonical(CIS_DECALIN));
    expect(smilesOf(template('trans-hydrindane'))).toBe(canonical(TRANS_HYDRINDANE));
    expect(smilesOf(template('cis-hydrindane'))).toBe(canonical(CIS_HYDRINDANE));
    expect(canonical(TRANS_DECALIN)).not.toBe(canonical(CIS_DECALIN));
  });

  it('a 5α-steroid template keeps its ring fusions', () => {
    const got = smilesOf(template('steroid-5a'));
    // (the drawing may show either mirror image: the same relative configuration)
    const m = RDKit.get_mol(ANDROSTANE_5A);
    const mirror = (m.get_smiles() as string).replace(/@@?/g, (x: string) => (x === '@' ? '@@' : '@'));
    m.delete();
    expect([canonical(ANDROSTANE_5A), canonical(mirror)]).toContain(got);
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
