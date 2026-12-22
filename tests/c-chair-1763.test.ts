// @vitest-environment jsdom
//
// A chair read from its shape on the page alone (no depths: made with Flatten, or from a file without
// them) stays the same molecule when it is turned on the page (coordinators #1763).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { straightenAt } from '../src/chem/chemgeom';
import { joinBonds } from '../src/chem/join';
import { rotation, snapshot, transform } from '../src/editor/arrange';
import { flatten } from '../src/editor/perspective';
import { plainMeasure } from '../src/chem/reaction';
import { toMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string): string => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };

// β-D-glucopyranose, PubChem CID 64689
const BETA_GLUCOSE = 'C([C@@H]1[C@H]([C@@H]([C@H]([C@@H](O1)O)O)O)O)O';
/** The pyranose chairs of the template library, each as it reads before it is turned. */
const SUGARS = ['b-glc-chair', 'a-glc-chair', 'b-gal-chair', 'b-man-chair'];

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;
function editorOn(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}

function chair(id: string, flipped = false): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    placeTemplate(doc, templateById(id)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength));
    const got = viewRingOf(doc, doc.atoms.keys());
    if (flipped && 'ring' in got) stepRing(doc, got.ring, 'flip');
  });
  doc.edit('Flatten', () => flatten(doc, doc.atoms.keys()));
  return doc;
}
const all = (doc: Doc) => ({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const turn = (doc: Doc, deg: number) => { const snap = snapshot(doc, all(doc), plainMeasure(doc)); doc.edit('Rotate', () => transform(doc, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false)); };

describe('a chair with no depths turned on the page', () => {
  it('stays the same molecule at every angle', () => {
    const wrong: string[] = [];
    expect(smilesOf(chair('b-glc-chair'))).toBe(canonical(BETA_GLUCOSE));
    for (const id of SUGARS) for (const flipped of [false, true]) for (let deg = 15; deg < 360; deg += 15) {
      const doc = chair(id, flipped), was = smilesOf(doc);
      expect([...doc.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
      turn(doc, deg);
      if (smilesOf(doc) !== was) wrong.push(`${id} ${flipped ? 'flipped ' : ''}${deg}`);
    }
    expect(wrong).toEqual([]);
  });

  it('stays the same molecule turned a step at a time, and as it is dragged round', () => {
    const steps = chair('b-glc-chair');
    for (let k = 1; k <= 12; k++) { turn(steps, 30); expect(smilesOf(steps), `${30 * k}°`).toBe(canonical(BETA_GLUCOSE)); }
    // (a drag turns the drawing as it was at its start, again and again)
    const drag = chair('b-glc-chair'), snap = snapshot(drag, all(drag), plainMeasure(drag));
    drag.begin('Rotate');
    for (const deg of [40, 95, 130, 180, 260, 300, 20]) {
      transform(drag, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false);
      expect(smilesOf(drag), `${deg}°`).toBe(canonical(BETA_GLUCOSE));
    }
    drag.commit();
  });

  it('is as it was after one Undo', () => {
    const doc = chair('b-glc-chair'), before = JSON.stringify([...doc.atoms.values()]);
    turn(doc, 180);
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
    doc.undo();
    expect(JSON.stringify([...doc.atoms.values()])).toBe(before);
  });

  it('gets no depths where it reads the same, or shows no configuration', () => {
    const near = chair('b-glc-chair');
    turn(near, 30);
    expect([...near.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
    const plain = new Doc();
    plain.bulk(() => placeTemplate(plain, templateById('chair')!, freePlacement({ x: 200, y: 200 }, plain.style.bondLength)));
    plain.edit('Flatten', () => flatten(plain, plain.atoms.keys()));
    turn(plain, 180);
    expect([...plain.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
  });

  it('has no depths left when it is dragged past a quarter turn and back', () => {
    const doc = chair('b-glc-chair'), before = JSON.stringify([...doc.atoms.values()]), snap = snapshot(doc, all(doc), plainMeasure(doc));
    doc.begin('Rotate');
    for (const deg of [60, 180, 0]) transform(doc, snap, rotation({ x: 200, y: 200 }, (deg * Math.PI) / 180), false);
    doc.commit();
    expect([...doc.atoms.values()].some((a) => a.depth !== undefined)).toBe(false);
    expect(JSON.parse(JSON.stringify([...doc.atoms.values()])).map((a: { id: number }) => a.id)).toEqual(JSON.parse(before).map((a: { id: number }) => a.id));
  });

  it('gives its groups depths with its ring, so a turn in 3-D takes them as one shape', () => {
    // (no source needed: a drawing's own geometry, against the template's depths)
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    const was = new Map([...doc.atoms.values()].map((a) => [a.id, a.depth!]));
    doc.edit('Flatten', () => flatten(doc, doc.atoms.keys()));
    turn(doc, 180);
    const now = [...doc.atoms.values()];
    // (the atoms bonded to the ring as the template has them; what is further out as deep as the group's first atom)
    const near = now.filter((a) => (doc.adj.get(a.id) ?? []).some((b) => { const bd = doc.bonds.get(b)!; const o = bd.a1 === a.id ? bd.a2 : bd.a1; return doc.degree(o) === 3; }));
    expect(near.length).toBeGreaterThan(10);
    for (const a of near) expect(Math.abs(a.depth! - was.get(a.id)!) / doc.style.bondLength, `atom ${a.id}`).toBeLessThan(0.35);
  });
});

describe('a chair with no depths turned over', () => {
  const mirrored = (doc: Doc): string => { const m = RDKit.get_mol(smilesOf(doc).replace(/@+/g, (x) => (x === '@' ? '@@' : '@'))); try { return m.get_smiles(); } finally { m.delete(); } };
  const flipped = (id: string, axis: 'h' | 'v', keep: boolean) => {
    const doc = chair(id), ed = editorOn(doc);
    ed.selectAll();
    return { was: smilesOf(doc), other: mirrored(doc), said: ed.flip(axis, keep), now: smilesOf(doc) };
  };

  it('stays the same molecule with Flip, Keeping Configuration', () => {
    for (const id of SUGARS) for (const axis of ['h', 'v'] as const) { const f = flipped(id, axis, true); expect(f.now, `${id} ${axis}`).toBe(f.was); }
  });

  it('is its mirror image after a plain Flip, which says so', () => {
    for (const id of SUGARS) for (const axis of ['h', 'v'] as const) { const f = flipped(id, axis, false); expect(f.now, `${id} ${axis}`).toBe(f.other); expect(f.said).toBe('stereo'); }
  });

  it('stays the same molecule turned over by Orient Like', () => {
    const doc = chair('b-glc-chair'), ed = editorOn(doc);
    ed.reorient([{ atoms: [...doc.atoms.keys()], f: (p) => ({ x: 400 - p.x, y: p.y }), mirror: true }]);
    expect(smilesOf(doc)).toBe(canonical(BETA_GLUCOSE));
  });
});

describe('a chair with no depths swung round with its structure', () => {
  /** The same act on the chair with its depths, which any turn keeps, and on it flattened. */
  const both = (act: (doc: Doc) => void): string[] => [false, true].map((flat) => {
    const doc = new Doc();
    doc.bulk(() => placeTemplate(doc, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
    if (flat) doc.edit('Flatten', () => flatten(doc, doc.atoms.keys()));
    doc.edit('Act', () => act(doc));
    return smilesOf(doc);
  });

  it('stays the same molecule when a bent alkyne it is on is made straight', () => {
    for (const bend of [60, 120, -60, -120]) {
      const [deep, flat] = both((doc) => {
        const o = [...doc.atoms.values()].filter((a) => a.z === 8 && doc.degree(a.id) === 1).sort((p, q) => q.y - p.y)[0], L = doc.style.bondLength;
        // (the big side is a chain of 14 carbons, so the chair's side swings)
        const c1 = doc.addAtom(o.x, o.y + L, 6), r = ((90 + bend) * Math.PI) / 180;
        doc.addBond(o.id, c1.id, 1);
        let at = doc.addAtom(c1.x + L * Math.cos(r), c1.y + L * Math.sin(r), 6);
        const triple = doc.addBond(c1.id, at.id, 3);
        for (let k = 0; k < 14; k++) { const n = doc.addAtom(at.x + L * Math.cos(r), at.y + L * Math.sin(r), 6); doc.addBond(at.id, n.id, 1); at = n; }
        straightenAt(doc, triple!.id);
      });
      expect(flat, `${bend}°`).toBe(deep);
    }
  });

  it('stays the same molecule when a benzene ring on it is joined to a larger structure', () => {
    for (let k = 0; k < 6; k++) {
      const [deep, flat] = both((doc) => {
        const L = doc.style.bondLength, o = [...doc.atoms.values()].filter((a) => a.z === 8 && doc.degree(a.id) === 1).sort((p, q) => q.y - p.y)[0];
        const ring = (cx: number, cy: number) => { const ids = Array.from({ length: 6 }, (_, i) => doc.addAtom(cx + L * Math.cos(((i * 60 - 90) * Math.PI) / 180), cy + L * Math.sin(((i * 60 - 90) * Math.PI) / 180), 6).id); return ids.map((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2)!); };
        const own = ring(o.x, o.y + 2 * L);
        doc.addBond(o.id, own[0].a1, 1);
        // (the larger structure: a long chain on a second benzene ring)
        const big = ring(600, 600);
        let at = doc.atoms.get(big[(k + 3) % 6].a1)!;
        for (let j = 0; j < 24; j++) { const n = doc.addAtom(at.x + L, at.y, 6); doc.addBond(at.id, n.id, 1); at = n; }
        joinBonds(doc, big[k].id, own[2].id);
      });
      expect(flat, `bond ${k}`).toBe(deep);
    }
  });
});
