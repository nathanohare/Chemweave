// Canvas mediums, coordinators batch #1167: Rotate, Flip, Align and Scale take the structures a
// diagram holds, and a Smart Scheme's new arrows point forward when its first arrow was drawn
// backwards. (No chemistry values: two-carbon placeholders and lettered species only.)

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { POINTS, mirrorX, rotation, snapshot, transform, units, withFrameContents, type Selection } from '../src/editor/arrange';
import { newDiagram, putDiagram, refitDiagramStructures, refitDiagrams } from '../src/design/diagrams';
import { plainMeasure } from '../src/chem/reaction';
import { addBranch, arrangeSmart, insertSlot, makeSmart, readSmart, slotName } from '../src/chem/smart-scheme';
import { forwardHeads } from '../src/chem/scheme-arrange';
import { makePin } from '../src/chem/pins';

const only = (id: number): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) });

describe('a diagram whose frame does not list the structures it holds (as after opening a file)', () => {
  function heldInDiagram() {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('process', 'A\nB\nC'), { x: 50, y: 40 }));
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((x) => x.name === 'Item 2')!;
    const p = { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
    const first = doc.edit('Draw', () => { const a = doc.addAtom(p.x - 20, p.y, 6).id; doc.addBond(a, doc.addAtom(p.x + 20, p.y, 6).id, 1); return a; });
    doc.beforeCommit = undefined;
    doc.edit('unlist', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [] } }); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([]);
    return { doc, frame, first };
  }

  it('Rotate, Flip and Scale take its structures with it', () => {
    const { doc, frame, first } = heldInDiagram();
    const sel = withFrameContents(doc, only(frame));
    for (const a of doc.fragmentOf(first)) expect(sel.atoms.has(a)).toBe(true);
    expect(sel.bonds.size).toBe(1);
    // a half turn about the frame's middle moves each atom to its mirror place through that point
    const s = doc.shapes.get(frame)!;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
    const before = [...doc.fragmentOf(first)].map((id) => ({ id, ...doc.atoms.get(id)! }));
    const snap = snapshot(doc, only(frame), POINTS);
    doc.edit('Rotate', () => transform(doc, snap, rotation(c, Math.PI), false));
    for (const a of before) {
      const now = doc.atoms.get(a.id)!;
      expect(now.x).toBeCloseTo(2 * c.x - a.x, 6);
      expect(now.y).toBeCloseTo(2 * c.y - a.y, 6);
    }
    // and a flip
    const snap2 = snapshot(doc, only(frame), POINTS);
    const x0 = doc.atoms.get(first)!.x;
    doc.edit('Flip', () => transform(doc, snap2, mirrorX(c.x), true));
    expect(doc.atoms.get(first)!.x).toBeCloseTo(2 * c.x - x0, 6);
  });

  it('Align and Distribute count it as one object with its structures', () => {
    const { doc, frame, first } = heldInDiagram();
    const us = units(doc, { ...only(frame), atoms: new Set(doc.fragmentOf(first)) }, POINTS);
    expect(us).toHaveLength(1);
    for (const a of doc.fragmentOf(first)) expect(us[0].atoms).toContain(a);
  });

  it('with Select All, its structure\'s linked label and stuck marks are part of that one object too', () => {
    const { doc, frame, first } = heldInDiagram();
    const at = doc.atoms.get(first)!;
    const [cap, mark] = doc.edit('parts', () => [
      doc.addCaption({ x: at.x, y: at.y + 20, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [first], side: 'below', gap: 4, offset: 0 } as never }),
      doc.addShape({ kind: 'circle', x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [first], { x: at.x, y: at.y - 6 }, null)! } as never),
    ]);
    const all = { ...only(frame), atoms: new Set(doc.atoms.keys()), captions: new Set([cap.id]), shapes: new Set([frame, mark.id]) };
    const us = units(doc, all, POINTS);
    expect(us).toHaveLength(1);
    expect(us[0].captions).toContain(cap.id);
    expect(us[0].shapes).toContain(mark.id);
  });
});

describe('Smart Scheme arrows when its first arrow was drawn backwards', () => {
  const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

  /** A → B → C in a line as a Smart Scheme, its first arrow drawn from B back to A (its head at its tail end). */
  function line() {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    doc.edit('draw', () => {
      const caps = (['A', 'B', 'C'] as const).map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      const step = (a: number, b: number) => ({ reactants: ['c' + caps[a].id], products: ['c' + caps[b].id], above: [], below: [], manual: true });
      s.arrows.add(doc.addArrow({ ...ARROW, headStyle: 'none', tailStyle: 'full', tail: { x: 84, y: 0 }, head: { x: 36, y: 0 }, step: step(0, 1) }).id);
      s.arrows.add(doc.addArrow({ ...ARROW, tail: { x: 156, y: 0 }, head: { x: 204, y: 0 }, step: step(1, 2) }).id);
    });
    let id = 0;
    doc.edit('smart', () => { id = makeSmart(doc, m, s)!; arrangeSmart(doc, m, id); });
    return { doc, m, id };
  }

  /** The end of an arrow that shows a head. */
  const tip = (r: Arrow) => (r.headStyle !== 'none' ? r.head : r.tailStyle !== 'none' ? r.tail : null);

  it('gives a species added at the end an arrow with its head at the head end, pointing to it', () => {
    const { doc, m, id } = line();
    const had = new Set(doc.arrows.keys());
    let cap: number | null = null;
    doc.edit('Add', () => { cap = insertSlot(doc, m, id, 2, 'D'); });
    expect(cap).not.toBeNull();
    const made = [...doc.arrows.values()].filter((r) => !had.has(r.id));
    expect(made).toHaveLength(1);
    expect(made[0].headStyle).toBe('full');
    expect(made[0].tailStyle).toBe('none');
    const d = doc.captions.get(cap!)!;
    const t = tip(made[0])!, other = made[0].headStyle !== 'none' ? made[0].tail : made[0].head;
    expect(Math.hypot(t.x - d.x, t.y - d.y)).toBeLessThan(Math.hypot(other.x - d.x, other.y - d.y));
    expect(readSmart(doc, m, id)!.slots.map((sl) => slotName(doc, sl))).toEqual(['A', 'B', 'C', 'D']);
  });

  it('gives a new branch an arrow with a head', () => {
    const { doc, m, id } = line();
    const had = new Set(doc.arrows.keys());
    doc.edit('Add Branch', () => { addBranch(doc, m, id, 1, 'out', 'E'); });
    const made = [...doc.arrows.values()].filter((r) => !had.has(r.id));
    expect(made.length).toBeGreaterThan(0);
    for (const r of made) expect(tip(r)).not.toBeNull();
    for (const r of made) expect([r.headStyle, r.tailStyle]).toEqual(['full', 'none']);
  });

  it('forwardHeads swaps the ends of an arrow drawn backwards only', () => {
    expect(forwardHeads({ headStyle: 'none', tailStyle: 'full' })).toEqual({ headStyle: 'full', tailStyle: 'none' });
    expect(forwardHeads({ headStyle: 'full', tailStyle: 'none' })).toEqual({ headStyle: 'full', tailStyle: 'none' });
    expect(forwardHeads({ headStyle: 'full', tailStyle: 'full' })).toEqual({ headStyle: 'full', tailStyle: 'full' });
    expect(forwardHeads({ headStyle: 'none', tailStyle: 'none' })).toEqual({ headStyle: 'none', tailStyle: 'none' });
    // (a half head's side is taken from the way it points (renderer arrowHead: perp of its own direction), and
    // the head moved to the head end points the same way, forward: so its barb keeps its side, not swapped)
    expect(forwardHeads({ headStyle: 'none', tailStyle: 'halfLeft' })).toEqual({ headStyle: 'halfLeft', tailStyle: 'none' });
  });
});
