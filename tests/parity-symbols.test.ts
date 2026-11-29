// @vitest-environment jsdom
//
// Symbols and labels brought up to ChemDraw: label alignment (Auto, Left, Center, Right, with
// ChemDraw's Above and Below as one Center choice), and ring-fusion H dots and dashes.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { labelAlignment, labelAlignPatch } from '../src/chem/label-align';
import { recordPicture } from '../src/render/picture';
import type { Item, Seg } from '../src/render/vector';

function ed<T>(doc: Doc, f: () => T): T { let r!: T; doc.edit('t', () => { r = f(); }); return r; }

describe('label alignment', () => {
  it('reads Left as a label running right (OMe) and Right as one running left (MeO)', () => {
    const doc = new Doc();
    const a = ed(doc, () => doc.addAtom(0, 0, 8, { label: 'OMe' }));
    expect(labelAlignment(a)).toBe('auto');
    expect(labelAlignPatch(doc, a, 'left')).toMatchObject({ just: 'right' });
    expect(labelAlignPatch(doc, a, 'right')).toMatchObject({ just: 'left' });
    expect(labelAlignment({ ...a, just: 'right' })).toBe('left');
    expect(labelAlignment({ ...a, just: 'left' })).toBe('right');
  });

  it('stacks a centered label away from its bonds: below an N whose ring is above it', () => {
    const doc = new Doc();
    const [n, up] = ed(doc, () => {
      const n = doc.addAtom(0, 0, 7, { label: 'NMe' });
      const c1 = doc.addAtom(-12, -8), c2 = doc.addAtom(12, -8);
      doc.addBond(n.id, c1.id); doc.addBond(n.id, c2.id);
      const m = doc.addAtom(50, 0, 7, { label: 'NMe' });
      const c3 = doc.addAtom(38, 8);
      doc.addBond(m.id, c3.id);
      return [n, m];
    });
    expect(labelAlignPatch(doc, n, 'center')).toMatchObject({ stacked: 'down', centred: true });
    expect(labelAlignPatch(doc, up, 'center')).toMatchObject({ stacked: 'up', centred: true });
    expect(labelAlignment({ ...n, stacked: 'down' })).toBe('center');
    // Auto takes the stacking and centering off again
    expect(labelAlignPatch(doc, n, 'auto')).toEqual({ just: 'auto', centred: undefined, stacked: undefined });
  });
});

describe('a centered label on an atom with no bond going up or down', () => {
  const L = new Doc().style.bondLength;
  it('stacks below, for a lone atom and for one whose bonds are level', () => {
    const doc = new Doc();
    const [lone, nh2] = ed(doc, () => {
      const lone = doc.addAtom(0, 0, 7, { label: 'NH3' });
      // methylamine drawn level: C–N along the page
      const c = doc.addAtom(100, 0);
      const n = doc.addAtom(100 + L, 0, 7, { label: 'NH2' });
      doc.addBond(c.id, n.id);
      return [lone, n];
    });
    expect(labelAlignPatch(doc, lone, 'center')).toMatchObject({ stacked: 'down', centred: true });
    expect(labelAlignPatch(doc, nh2, 'center')).toMatchObject({ stacked: 'down', centred: true });
  });
  it('stacks above when a label below would run into a bond or an atom', () => {
    const doc = new Doc();
    const [n, m] = ed(doc, () => {
      const n = doc.addAtom(0, 0, 7, { label: 'NH3' });
      // a bond of another structure just under it
      const p = doc.addAtom(-L / 2, doc.style.labelSize), q = doc.addAtom(L / 2, doc.style.labelSize);
      doc.addBond(p.id, q.id);
      const m = doc.addAtom(200, 0, 7, { label: 'NH3' });
      doc.addAtom(202, doc.style.labelSize);
      return [n, m];
    });
    expect(labelAlignPatch(doc, n, 'center')).toMatchObject({ stacked: 'up' });
    expect(labelAlignPatch(doc, m, 'center')).toMatchObject({ stacked: 'up' });
  });
  it('stacks above when a label below would run into a text box or another atom\'s label', () => {
    const doc = new Doc();
    const size = doc.style.labelSize;
    const [n, m] = ed(doc, () => {
      const n = doc.addAtom(0, 0, 7, { label: 'NH3' });
      // a text box starting just under it
      doc.addCaption({ x: -2, y: size * 1.6, runs: [{ text: 'Step 2' }], justify: 'left' } as never);
      const m = doc.addAtom(300, 0, 7, { label: 'NH3' });
      // a labelled atom whose label (not its own point) reaches into the space below
      doc.addAtom(300 + size * 1.2, size * 1.4, 8, { label: 'OMe', just: 'right' });
      return [n, m];
    });
    expect(labelAlignPatch(doc, n, 'center')).toMatchObject({ stacked: 'up' });
    expect(labelAlignPatch(doc, m, 'center')).toMatchObject({ stacked: 'up' });
  });
  it('with both sides in the way, takes the side with less in the way, else below', () => {
    const doc = new Doc();
    const size = doc.style.labelSize;
    const [n, m, k] = ed(doc, () => {
      const bar = (x: number, y: number) => { const p = doc.addAtom(x - 20, y), q = doc.addAtom(x + 20, y); doc.addBond(p.id, q.id); };
      // two bonds below, one above: above
      const n = doc.addAtom(0, 0, 7, { label: 'NH3' });
      bar(0, size * 0.8); bar(0, size * 1.3); bar(0, -size * 1.1);
      // one below, two above: below
      const m = doc.addAtom(300, 0, 7, { label: 'NH3' });
      bar(300, size * 1.1); bar(300, -size * 0.8); bar(300, -size * 1.3);
      // one each: below
      const k = doc.addAtom(600, 0, 7, { label: 'NH3' });
      bar(600, size * 1.1); bar(600, -size * 1.1);
      return [n, m, k];
    });
    expect(labelAlignPatch(doc, n, 'center')).toMatchObject({ stacked: 'up' });
    expect(labelAlignPatch(doc, m, 'center')).toMatchObject({ stacked: 'down' });
    expect(labelAlignPatch(doc, k, 'center')).toMatchObject({ stacked: 'down' });
  });
  it('stays below for an atom inside a ring, where both sides are inside it', () => {
    const doc = new Doc();
    const [n, m] = ed(doc, () => {
      // a large ring with an atom inside it: both sides are inside the ring, so it stays below
      const R = 3 * L;
      const ring = Array.from({ length: 8 }, (_, i) => doc.addAtom(R * Math.cos((i * Math.PI) / 4), R * Math.sin((i * Math.PI) / 4)));
      ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 8].id));
      const n = doc.addAtom(0, -L, 7, { label: 'NH3' });
      // the same, with a bond of another structure above the atom as well
      const ring2 = Array.from({ length: 8 }, (_, i) => doc.addAtom(500 + R * Math.cos((i * Math.PI) / 4), R * Math.sin((i * Math.PI) / 4)));
      ring2.forEach((a, i) => doc.addBond(a.id, ring2[(i + 1) % 8].id));
      const m = doc.addAtom(500, -L, 7, { label: 'NH3' });
      const p = doc.addAtom(490, -L - doc.style.labelSize, 6), q = doc.addAtom(510, -L - doc.style.labelSize, 6);
      doc.addBond(p.id, q.id);
      return [n, m];
    });
    expect(labelAlignPatch(doc, n, 'center')).toMatchObject({ stacked: 'down' });
    expect(labelAlignPatch(doc, m, 'center')).toMatchObject({ stacked: 'down' });
  });
});

describe('ring-fusion H', () => {
  // a round path (arcs are recorded as curves) right round the atom
  const arcsAt = (items: Item[], x: number, y: number, fill: boolean) => items.filter((i) => {
    if (i.kind !== 'path' || !(fill ? i.fill : i.stroke)) return false;
    const segs = i.segs as Seg[];
    const curves = segs.filter((s) => s.k === 'C') as { x: number; y: number }[];
    return curves.length >= 3 && curves.every((c) => Math.hypot(c.x - x, c.y - y) < 4);
  }).length;

  it('draws an H-Dot as a filled dot on the atom and an H-Dash as two short bars under it, as ChemDraw 25 does', () => {
    const doc = new Doc();
    const [a, b] = ed(doc, () => {
      const a = doc.addAtom(0, 0, 6, { hDot: 'dot' }), b = doc.addAtom(30, 0, 6, { hDot: 'dash' });
      doc.addBond(a.id, doc.addAtom(0, 14.4).id); doc.addBond(b.id, doc.addAtom(30, 14.4).id);
      return [a, b];
    });
    const items = recordPicture(doc)!.items;
    expect(arcsAt(items, a.x, a.y, true)).toBeGreaterThan(0);
    expect(arcsAt(items, b.x, b.y, true)).toBe(0);
  });
});

describe('lone pair as a bar', () => {
  it('draws a LonePairBar as one line through its ends and a little past them, as ChemDraw 25 does', () => {
    const doc = new Doc();
    ed(doc, () => doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: 10, y1: 10, x2: 14, y2: 10 }));
    const items = recordPicture(doc)!.items;
    const segs = items.filter((i) => i.kind === 'path' && i.stroke).flatMap((i) => (i as { segs: Seg[] }).segs);
    expect(segs.some((s) => s.k === 'M' && Math.abs(s.x - (12 - 26 / 9)) < 1e-6 && Math.abs(s.y - 10) < 1e-6)).toBe(true);
    expect(segs.some((s) => s.k === 'L' && Math.abs(s.x - (12 + 26 / 9)) < 1e-6)).toBe(true);
  });
});
