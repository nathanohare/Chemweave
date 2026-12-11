// Chemistry mediums from the outside reviews of [B]'s staging PRs #1087 and #1088 (coordinators
// #1135, #1136; known issue 191): labels with absurd typed counts, and Lock Structures with Sketch.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { possibleStereocentres } from '../src/chem/stereo';
import { Sketcher, type SketchHost } from '../src/editor/sketch';

describe('Labels with a typed count no atom holds', () => {
  it('a typed H count of 2³² does not stop the stereocenter check', () => {
    const doc = new Doc();
    const c = doc.edit('m', () => {
      const c = doc.addAtom(0, 0);
      for (const [k, label] of ['CH3', 'CH4294967296', 'OH'].entries()) doc.addBond(c.id, doc.addAtom(14 * Math.cos(k * 2), 14 * Math.sin(k * 2), 6, { label }).id, 1);
      return c.id;
    });
    expect(() => possibleStereocentres(doc, doc.atoms.keys())).not.toThrow();
    expect(possibleStereocentres(doc, [c]).size).toBeLessThanOrEqual(1);
  });

  it('a metal label with a ligand count of millions is not read for its ligands, at once', () => {
    const doc = new Doc();
    const pd = doc.edit('m', () => doc.addAtom(0, 0, 46, { label: 'PdCl1000000' }).id);
    const t0 = performance.now();
    const counts = countElectrons(doc, pd);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(counts.every((c) => c.ligands.every((g) => ((g as { count?: number }).count ?? 1) < 30))).toBe(true);
  });
});

describe('Lock Structures ▸ a ring sketched by hand over a locked structure', () => {
  const noop = () => undefined;
  const sketch = (cx: number, cy: number, rr: number) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.edit('Cyclohexane', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
    });
    const h: SketchHost = { doc, label: noop, atomKey: noop, setHot: noop, done: noop, repaint: noop, say: noop, locked: () => true };
    new Sketcher(h).stroke(Array.from({ length: 61 }, (_, i) => ({ x: cx + rr * L * Math.cos(i * Math.PI / 30), y: cy + rr * L * Math.sin(i * Math.PI / 30) })));
    const orders = [...doc.bonds.values()].filter((b) => ring.includes(b.a1) && ring.includes(b.a2)).map((b) => b.order);
    const touched = ring.some((id) => doc.neighbors(id).some((n) => !ring.includes(n.id)));
    return { orders, touched };
  };
  it('leaves the locked ring as it is, its atoms and bonds neither reused nor fused onto', () => {
    const L = new Doc().style.bondLength;
    // a circle about as big as the ring, round its middle, and one drawn across one of its bonds
    for (const [cx, cy, rr] of [[200, 200, 0.95], [200, 200, 1.05], [200 + 1.6 * L, 200, 0.9], [200, 200 + 1.6 * L, 0.9]]) {
      const { orders, touched } = sketch(cx, cy, rr);
      expect(orders.every((o) => o === 1)).toBe(true);
      expect(touched).toBe(false);
    }
  });
});

describe('Lock Structures ▸ other Sketch strokes over a locked structure', () => {
  const noop = () => undefined;
  const setUp = () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids = doc.edit('Ethane', () => { const a = doc.addAtom(200, 200).id, b = doc.addAtom(200 + L, 200).id; doc.addBond(a, b, 1); return [a, b]; });
    const said: string[] = [];
    const labels: number[] = [];
    const h: SketchHost = { doc, label: (id: number) => { labels.push(id); }, atomKey: (id: number) => { labels.push(id); }, setHot: noop, done: noop, repaint: noop, say: (m: string) => { said.push(m); }, locked: () => true };
    return { doc, L, ids, h, said, labels, sk: new Sketcher(h) };
  };
  it('a chain drawn from a locked atom, or a scribble over it, changes nothing', () => {
    const { doc, L, sk, said } = setUp();
    const n = doc.atoms.size, m = doc.bonds.size;
    sk.stroke([{ x: 200 + L, y: 200 }, { x: 200 + 1.5 * L, y: 200 - 0.8 * L }, { x: 200 + 2 * L, y: 200 - 1.6 * L }]);
    sk.stroke(Array.from({ length: 40 }, (_, i) => ({ x: 190 + (i % 2) * 0.8 * L + i, y: 195 + (i % 2) * 6 })));
    expect([doc.atoms.size, doc.bonds.size]).toEqual([n, m]);
    expect(said.length).toBeGreaterThan(0);
  });
  it('a chain whose ink stops short of a locked atom, but whose bonds squared to a bond long would reach it, changes nothing', () => {
    const { doc, L, sk } = setUp();
    const n = doc.atoms.size, m = doc.bonds.size;
    // (a zigzag of four short strokes at ±30°, ending over a bond short of the locked atom at (200, 200): squared to
    // four whole bonds it ends on that atom)
    const s = 0.65 * L, c30 = Math.cos(Math.PI / 6), x0 = 200 - 4 * L * c30;
    const corners = [0, 1, 2, 3, 4].map((i) => ({ x: x0 + i * s * c30, y: 200 - (i % 2) * s * 0.5 }));
    const ink = corners.slice(1).flatMap((q, j) => Array.from({ length: 10 }, (_, i) => ({ x: corners[j].x + (q.x - corners[j].x) * i / 10, y: corners[j].y + (q.y - corners[j].y) * i / 10 }))).concat([corners[4]]);
    sk.stroke(ink);
    const locked = [...doc.atoms.values()].filter((x) => x.x === 200 && x.y === 200)[0];
    expect(doc.neighbors(locked.id).length).toBe(1);
    expect(doc.bonds.size - m).toBe(0);
    expect(doc.atoms.size - n).toBe(0);
  });
  it('a chain drawn away from the locked structure may still close on its own atoms', () => {
    const { doc, L, sk } = setUp();
    const m = doc.bonds.size;
    // (three sides of a square a bond long, the fourth drawn short: squared, it closes the ring on its first atom)
    const c = [{ x: 400, y: 400 }, { x: 400 + L, y: 400 }, { x: 400 + L, y: 400 + L }, { x: 400, y: 400 + L }, { x: 400, y: 400 + 0.4 * L }];
    const ink = c.slice(1).flatMap((q, j) => Array.from({ length: 10 }, (_, i) => ({ x: c[j].x + (q.x - c[j].x) * i / 10, y: c[j].y + (q.y - c[j].y) * i / 10 }))).concat([c[4]]);
    sk.stroke(ink);
    expect(doc.bonds.size - m).toBe(4);
  });
  it('a chain ending by an atom of a locked structure drawn with longer bonds changes nothing and leaves nothing to undo', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    // (a locked ethane drawn with bonds twice the style's length)
    doc.edit('Ethane', () => { const a = doc.addAtom(200, 200).id, b = doc.addAtom(200 + 2 * L, 200).id; doc.addBond(a, b, 1); });
    const steps = doc.undoLabels().length;
    const said: string[] = [];
    const h: SketchHost = { doc, label: noop, atomKey: noop, setHot: noop, done: noop, repaint: noop, say: (m: string) => { said.push(m); }, locked: () => true };
    const sk = new Sketcher(h);
    // (straight up toward the locked atom from below, ending 0.6 of a bond short of it)
    for (const short of [0.55, 0.6, 0.65]) {
      const ink = Array.from({ length: 21 }, (_, i) => ({ x: 200, y: 200 + 2.6 * L - i * (2.6 - short) * L / 20 }));
      sk.stroke(ink);
    }
    expect([doc.atoms.size, doc.bonds.size, doc.undoLabels().length]).toEqual([2, 1, steps]);
  });
  it('a circle round a lone locked atom draws no ring over it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.edit('Atom', () => doc.addAtom(200, 200));
    const h: SketchHost = { doc, label: noop, atomKey: noop, setHot: noop, done: noop, repaint: noop, say: noop, locked: () => true };
    new Sketcher(h).stroke(Array.from({ length: 61 }, (_, i) => ({ x: 200 + 1.0 * L * Math.cos(i * Math.PI / 30), y: 200 + 1.0 * L * Math.sin(i * Math.PI / 30) })));
    expect(doc.atoms.size).toBe(1);
  });
});
