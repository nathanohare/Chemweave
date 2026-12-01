// @vitest-environment jsdom
//
// Claimed Smart Scheme fixes (workstream W3): a species moved by hand takes its step's drawn
// reagents with the arrow, not only the typed conditions; moving one species leaves arrows that
// don't join it as they were (a row's first arrow stays straight).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { makeSmart, readSmart, refitSmart, removeSlot } from '../src/chem/smart-scheme';
import type { Selection } from '../src/editor/arrange';

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

/** n species typed as text in a line, joined by arrows; the first arrow has a drawn reagent (a C–C bond) over it. */
function scheme(n: number, layout: 'line' | 'rows', perRow?: number) {
  const doc = new Doc();
  const m = plainMeasure(doc);
  const s = sel();
  let id = 0, reagent: number[] = [];
  doc.edit('make', () => {
    const caps = Array.from({ length: n }, (_, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: `S${i + 1}` }], justify: 'center' }));
    for (const c of caps) s.captions.add(c.id);
    const a = doc.addAtom(54, -14), b = doc.addAtom(66, -14);
    doc.addBond(a.id, b.id);
    reagent = [a.id, b.id];
    for (const x of reagent) s.atoms.add(x);
    for (let i = 0; i < n - 1; i++) {
      const r = doc.addArrow({ ...look, tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 },
        step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: i === 0 ? ['a' + a.id] : [], below: [], manual: true } });
      s.arrows.add(r.id);
    }
    id = makeSmart(doc, m, s, { layout, ...(perRow ? { perRow } : {}) })!;
  });
  return { doc, m, id, reagent };
}

describe('removing a Smart Scheme species', () => {
  it('takes away only what is in the scheme: a short caption below it, outside the frame, stays', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    let id = 0, mid = 0;
    doc.edit('make', () => {
      const sp = [0, 1, 2].map((i) => { const a = doc.addAtom(i * 120 - 10, 0), b = doc.addAtom(i * 120 + 10, 0); doc.addBond(a.id, b.id); return a.id; });
      for (const a of sp) s.atoms.add(a);
      for (let i = 0; i < 2; i++) s.arrows.add(doc.addArrow({ ...look, tail: { x: i * 120 + 25, y: 0 }, head: { x: i * 120 + 95, y: 0 },
        step: { reactants: ['a' + sp[i]], products: ['a' + sp[i + 1]], above: [], below: [], manual: true } }).id);
      id = makeSmart(doc, m, s, { layout: 'line' })!;
    });
    const read = readSmart(doc, m, id)!;
    const box = read.slots[1].box;
    doc.edit('note', () => { mid = doc.addCaption({ x: (box.x1 + box.x2) / 2 - 3, y: box.y2 + 8, runs: [{ text: '7' }], justify: 'left' }).id; });
    doc.edit('remove', () => { expect(removeSlot(doc, m, id, 1)).toBe(true); });
    expect(doc.captions.has(mid)).toBe(true);
  });

  it('does nothing, without stopping, for a scheme that is no longer there', () => {
    const { doc, m, id } = scheme(3, 'line');
    doc.edit('gone', () => doc.removeShape(id));
    doc.edit('remove', () => { expect(removeSlot(doc, m, id, 1)).toBe(false); });
    expect(removeSlot(new Doc(), m, 12345, 0)).toBe(false);
  });
});

describe('moving a Smart Scheme species by hand', () => {
  it('takes the drawn reagent over its arrow along with the arrow', () => {
    const { doc, m, id, reagent } = scheme(3, 'line');
    const read = readSmart(doc, m, id)!;
    const arrow = read.links[0].arrow.id;
    const cap = read.slots[1].caption!;
    const was = { ...doc.atoms.get(reagent[0])! };
    const arrowWas = { ...doc.arrows.get(arrow)!.head };
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    doc.edit('drag', () => { const c = doc.captions.get(cap)!; doc.updateCaption(cap, { x: c.x + 60, y: c.y + 40 }); });
    const head = doc.arrows.get(arrow)!.head;
    expect(Math.hypot(head.x - arrowWas.x, head.y - arrowWas.y)).toBeGreaterThan(10);
    const now = doc.atoms.get(reagent[0])!;
    expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeGreaterThan(5);
  });

  it('moves a drawn reagent dragged along with the species (not its arrow) only once', () => {
    const { doc, m, id, reagent } = scheme(3, 'line');
    const read = readSmart(doc, m, id)!;
    const cap = read.slots[1].caption!;
    const was = { ...doc.atoms.get(reagent[0])! };
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    doc.edit('drag', () => {
      const c = doc.captions.get(cap)!;
      doc.updateCaption(cap, { x: c.x + 60, y: c.y + 40 });
      doc.moveAtoms(reagent, 60, 40);
    });
    const now = doc.atoms.get(reagent[0])!;
    expect(now.x - was.x).toBeCloseTo(60, 6);
    expect(now.y - was.y).toBeCloseTo(40, 6);
  });

  it('leaves a row\'s first arrow, which doesn\'t join the moved species, as it was', () => {
    const { doc, m, id } = scheme(5, 'rows', 2);
    const read = readSmart(doc, m, id)!;
    // the arrows not joined to species 1 (the one moved)
    const others = read.links.filter((l) => l.from !== 0 && l.to !== 0).map((l) => ({ id: l.arrow.id, tail: { ...l.arrow.tail }, head: { ...l.arrow.head } }));
    expect(others.length).toBeGreaterThan(1);
    const cap = read.slots[0].caption!;
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    doc.edit('drag', () => { const c = doc.captions.get(cap)!; doc.updateCaption(cap, { x: c.x - 20, y: c.y - 30 }); });
    for (const o of others) {
      const r = doc.arrows.get(o.id)!;
      expect(r.tail.x).toBeCloseTo(o.tail.x, 6); expect(r.tail.y).toBeCloseTo(o.tail.y, 6);
      expect(r.head.x).toBeCloseTo(o.head.x, 6); expect(r.head.y).toBeCloseTo(o.head.y, 6);
    }
  });
});
