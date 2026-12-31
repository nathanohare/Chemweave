// @vitest-environment jsdom
//
// Scheme and layout faults (coordinators #2757 and #2755): Smart Scheme arrows and cycles, Clean Up Reaction, a text dragged off its arrow, a wedge at a chair's S=O, boxed text in a resized group, and the search for a free place on a spread-out drawing.
// (no source needed for any structure here: each drawing is compared with itself, and the scheme's texts are made up)

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Caption } from '../src/model';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { applySchemePlan, compoundLabels, planCleanUp } from '../src/chem/scheme-layout';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { addLoop, arrangeSmart, makeSmart, readSmart, refitSmart, removeSlot } from '../src/chem/smart-scheme';
import type { Selection } from '../src/editor/arrange';
import { structuresIn } from '../src/library/structures';
import { fitArrowToText } from '../src/chem/arrow-text';
import { freeSpace } from '../src/editor/free-space';
import { placeGroupText } from '../src/editor/group-scale';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { addMolfile } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

describe('a Smart Scheme in rows', () => {
  function rows(tidy = true, perRow: number | undefined = 2) {
    const doc = new Doc(), m = plainMeasure(doc), s = sel();
    let id = 0;
    doc.edit('make', () => {
      const caps = [0, 1, 2, 3, 4].map((i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: `S${i + 1}` }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      for (let i = 0; i < 4; i++) s.arrows.add(doc.addArrow({ ...look, tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 }, step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: [], below: [], manual: true } }).id);
      id = makeSmart(doc, m, s, { layout: 'rows', ...(perRow ? { perRow } : {}) })!;
      if (tidy) arrangeSmart(doc, m, id);
    });
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    return { doc, m, id };
  }
  const drag = (doc: Doc, cap: number, dx: number, dy: number) => doc.edit('drag', () => { const c = doc.captions.get(cap)!; doc.updateCaption(cap, { x: c.x + dx, y: c.y + dy }); });

  it('keeps the first arrow of a row at the left edge when the species before or after it is moved', () => {
    const { doc, m, id } = rows(), read = readSmart(doc, m, id)!, first = read.links[2].arrow;
    const tail = { ...first.tail }, head = { ...first.head };
    expect(tail.x).toBeLessThan(read.slots[2].box.x1);
    drag(doc, read.slots[2].caption!, 0, -15);
    expect(doc.arrows.get(first.id)).toMatchObject({ tail, head });
    drag(doc, read.slots[3].caption!, 25, 0);
    const now = doc.arrows.get(first.id)!;
    expect(now.tail).toEqual(tail);
    expect(now.head.x - head.x).toBeCloseTo(25, 6);
  });

  it('keeps it there after a move up or down, and in rows of the usual three', () => {
    const { doc, m, id } = rows(), read = readSmart(doc, m, id)!, first = read.links[2].arrow, was = { tail: { ...first.tail }, head: { ...first.head } };
    drag(doc, read.slots[3].caption!, 0, 20);
    expect(doc.arrows.get(first.id)!.tail).toEqual(was.tail);
    drag(doc, read.slots[3].caption!, 0, -20);
    const back = doc.arrows.get(first.id)!;
    expect(back.tail).toEqual(was.tail);
    expect(back.head.x).toBeCloseTo(was.head.x, 6);
    expect(back.head.y).toBeCloseTo(was.head.y, 6);
    const three = rows(true, 0), r3 = readSmart(three.doc, three.m, three.id)!, wrap = r3.links[3].arrow, tail = { ...wrap.tail };
    expect(tail.x).toBeLessThan(r3.slots[1].box.x1);
    drag(three.doc, r3.slots[4].caption!, 25, 0);
    expect(three.doc.arrows.get(wrap.id)!.tail).toEqual(tail);
  });

  it('takes the arrow along with a species drawn at the start of a row', () => {
    const doc = new Doc(), m = plainMeasure(doc), s = sel();
    let id = 0;
    doc.edit('make', () => {
      const caps = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => doc.addCaption({ x: (i % 3) * 120, y: Math.floor(i / 3) * 100, runs: [{ text: `S${i + 1}` }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      for (let i = 0; i < 8; i++) {
        const a = caps[i], b = caps[i + 1], over = b.x > a.x;
        s.arrows.add(doc.addArrow({ ...look, tail: over ? { x: a.x + 35, y: a.y } : { x: a.x - 20, y: a.y + 20 }, head: over ? { x: b.x - 35, y: b.y } : { x: b.x + 20, y: b.y - 20 }, step: { reactants: ['c' + a.id], products: ['c' + b.id], above: [], below: [], manual: true } }).id);
      }
      id = makeSmart(doc, m, s, { layout: 'rows', perRow: 2 })!;
    });
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    const read = readSmart(doc, m, id)!, arrow = read.links[6].arrow, y = arrow.tail.y;
    drag(doc, read.slots[6].caption!, 0, 60);
    expect(doc.arrows.get(arrow.id)!.tail.y - y).toBeGreaterThan(30);
  });

  it('still runs the other arrows between their species', () => {
    const { doc, m, id } = rows(), read = readSmart(doc, m, id)!, second = read.links[1].arrow, was = { ...second.head };
    drag(doc, read.slots[2].caption!, 30, 0);
    expect(doc.arrows.get(second.id)!.head.x - was.x).toBeCloseTo(30, 6);
    // (and one that does start at the species before it: not laid out in rows yet)
    const line = rows(false), third = readSmart(line.doc, line.m, line.id)!.links[2].arrow, tail = { ...third.tail };
    drag(line.doc, readSmart(line.doc, line.m, line.id)!.slots[2].caption!, 20, 0);
    expect(line.doc.arrows.get(third.id)!.tail.x).not.toBe(tail.x);
  });
});

describe('a Smart Scheme cycle whose loops turn together', () => {
  it('stays so when the species before the step they turn at is taken out', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short' }, { x: 400, y: 400 }), s = sel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      id = makeSmart(doc, m, s, { layout: 'cycle' })!;
    });
    doc.edit('add', () => { expect(addLoop(doc, m, id, { kind: 'mesh', link: 1 }, 3)).toHaveLength(3); });
    const read = readSmart(doc, m, id)!, join = read.net!.joins[0];
    expect(join.kind).toBe('mesh');
    if (join.kind !== 'mesh') return;
    doc.edit('out', () => { expect(removeSlot(doc, m, id, read.links[join.a].from)).toBe(true); });
    const now = readSmart(doc, m, id)!.net!;
    expect(now.loops.map((l) => l.slots.length)).toEqual([read.net!.loops[0].slots.length - 1, 3]);
    expect(now.joins[0].kind).toBe('mesh');
  });

  it('does not put two loops at one step, one on the other', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short' }, { x: 400, y: 400 }), s = sel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      id = makeSmart(doc, m, s, { layout: 'cycle' })!;
    });
    for (const link of [0, 1]) doc.edit('add', () => { expect(addLoop(doc, m, id, { kind: 'mesh', link }, 3)).toHaveLength(3); });
    doc.edit('out', () => { expect(removeSlot(doc, m, id, readSmart(doc, m, id)!.links[1].from)).toBe(true); });
    const { slots } = readSmart(doc, m, id)!;
    slots.forEach((a, i) => slots.slice(i + 1).forEach((b) => {
      expect(a.box.x1 < b.box.x2 && b.box.x1 < a.box.x2 && a.box.y1 < b.box.y2 && b.box.y1 < a.box.y2).toBe(false);
    }));
  });
});

describe('a short text and the arrow it belongs to', () => {
  it('is not moved with the structure over it when only the other step is cleaned up', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    const { b, text, top } = doc.edit('Draw', () => {
      const bond = (x: number, y: number) => { const p = doc.addAtom(x, y), q = doc.addAtom(x + 14, y); doc.addBond(p.id, q.id); return p.id; };
      const a = bond(0, 0), b = bond(160, 6), c = bond(60, 34), d = bond(230, 34);
      // (just under the second structure of the upper step, and over the arrow of the lower one)
      const text = doc.addCaption({ x: 167, y: 24, runs: [{ text: 'H2' }], justify: 'center' }).id;
      const top = doc.addArrow({ ...look, tail: { x: 35, y: 0 }, head: { x: 95, y: 0 }, step: { reactants: ['a' + a], products: ['a' + b], above: [], below: [], manual: true } }).id;
      doc.addArrow({ ...look, tail: { x: 90, y: 34 }, head: { x: 215, y: 34 }, step: { reactants: ['a' + c], products: ['a' + d], above: ['c' + text], below: [], manual: true } });
      return { b, text, top };
    });
    const plan = planCleanUp(doc, m, [top])!;
    expect([...plan.shifts.keys()]).toEqual(['a' + b]);
    const was = { ...doc.captions.get(text)! };
    doc.edit('Clean', () => applySchemePlan(doc, m, plan));
    expect(doc.captions.get(text)).toMatchObject({ x: was.x, y: was.y });
    // (nor when the upper arrow grows to fit its text, nor is it the structure's number in the Library)
    expect(structuresIn(doc).some((x) => x.label)).toBe(false);
    const at = { ...doc.atoms.get(b)! };
    doc.edit('Fit', () => {
      const over = doc.addCaption({ x: 65, y: -10, runs: [{ text: 'a long line of reagents and conditions' }], justify: 'center' }).id, r = doc.arrows.get(top)!;
      doc.updateArrow(top, { step: { ...r.step!, above: ['c' + over] } });
      fitArrowToText(doc, m, doc.arrows.get(top)!);
    });
    expect(doc.atoms.get(b)!.x - at.x).toBeGreaterThan(20);
    expect(doc.captions.get(text)).toMatchObject({ x: was.x, y: was.y });
  });

  it('is a structure’s number once it is dragged off its arrow to under that structure', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    const { a, text } = doc.edit('Draw', () => {
      const bond = (x: number) => { const p = doc.addAtom(x, 0), q = doc.addAtom(x + 14, 0); doc.addBond(p.id, q.id); return p.id; };
      const from = bond(0), to = bond(120), label = doc.addCaption({ x: 65, y: -8, runs: [{ text: '7' }], justify: 'center' }).id;
      doc.addArrow({ ...look, tail: { x: 35, y: 0 }, head: { x: 95, y: 0 }, step: { reactants: ['a' + from], products: ['a' + to], above: ['c' + label], below: [] } });
      return { a: from, text: label };
    });
    const numbers = () => [...compoundLabels(schemeItems(doc, m), doc, doc.style.bondLength)].map(([s, l]) => [s.atoms.includes(a), l.map((x) => x.caption)]);
    expect(numbers()).toEqual([]);
    doc.edit('Drag', () => doc.updateCaption(text, { x: 7, y: 16 }));
    expect(numbers()).toEqual([[true, [text]]]);
  });
});

describe('a wedge drawn at the S=O or P=O of a chair or boat', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const smiles = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

  it('keeps its R or S when the ring is turned to another shape', () => {
    // (made-up rings: a sulfoxide, a sulfoximine and a vinyl phosphine oxide)
    for (const smi of ['CC1CCS(=O)C(C)C1', 'CC1CCS(=O)(=N)C(C)C1', 'CC1CCP(=O)(C=C)C(C)C1']) for (const shape of ['chair', 'boat'] as RingStep[]) for (const mark of ['wedge', 'hashWedge'] as const) for (const which of [0, 1]) {
      const m = RDKit.get_mol(smi), doc = new Doc();
      m.set_new_coords(true);
      doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
      m.delete();
      const s = [...doc.atoms.values()].find((a) => a.z === 16 || a.z === 15)!.id;
      const ring = () => { const v = viewRingOf(doc, [s]); if (!('ring' in v)) throw new Error(v.why); return v.ring; };
      const turn = (step: RingStep) => doc.edit('Ring', () => stepRing(doc, ring(), step));
      turn(shape);
      expect(smiles(doc)).not.toMatch(/@/);
      const inRing = new Set(ring().ring), side = [...doc.adj.get(s)!].map((id) => doc.bonds.get(id)!).filter((b) => inRing.has(b.a1) && inRing.has(b.a2))[which];
      doc.edit('Wedge', () => doc.updateBond(side.id, { display: mark, a1: s, a2: side.a1 === s ? side.a2 : side.a1 }));
      const given = smiles(doc);
      expect(given).toMatch(/@/);
      for (const next of [shape === 'chair' ? 'boat' : 'chair', 'flat', shape, 'flat'] as RingStep[]) {
        turn(next);
        expect(smiles(doc), `${smi} ${shape} ${mark} ${which} ${next}`).toBe(given);
      }
    }
  });
});

describe('a chair whose P has two wedges that disagree', () => {
  it('keeps the one on its group through Flipped Chair', async () => {
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(), doc = new Doc();
    const smiles = (): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
    const m = RDKit.get_mol('O=P1(C=O)CCCCC1C');
    m.set_new_coords(true);
    doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
    m.delete();
    const p = [...doc.atoms.values()].find((a) => a.z === 15)!.id;
    const turn = (step: RingStep) => doc.edit('Ring', () => { const v = viewRingOf(doc, [p]); if (!('ring' in v)) throw new Error(v.why); stepRing(doc, v.ring, step); });
    turn('chair');
    const v = viewRingOf(doc, [p]), ring = new Set('ring' in v ? v.ring.ring : []);
    const at = [...doc.adj.get(p)!].map((id) => doc.bonds.get(id)!).filter((b) => b.order === 1), far = (b: (typeof at)[number]) => (b.a1 === p ? b.a2 : b.a1);
    const mark = (b: (typeof at)[number], display: 'wedge' | 'hashWedge') => doc.edit('Wedge', () => doc.updateBond(b.id, { display, a1: p, a2: far(b) }));
    mark(at.find((b) => ring.has(far(b)) && doc.degree(far(b)) === 3)!, 'hashWedge');
    mark(at.find((b) => !ring.has(far(b)))!, 'wedge');
    const given = smiles();
    expect(given).toMatch(/P@/);
    for (const step of ['flip', 'flat'] as RingStep[]) { turn(step); expect(smiles(), step).toBe(given); }
  });
});

describe('boxed text in a group that is resized', () => {
  it('keeps the middle of its box where the group puts it, in the middle or at the bottom of the box', () => {
    for (const anchor of ['t', 'ctr', 'b'] as const) {
      const doc = new Doc();
      const id = doc.edit('Draw', () => {
        const c = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'Text' }], justify: 'left', wrap: 80, boxH: 60, inBox: { l: 4, t: 4, r: 4, b: 4, anchor, dy: 0 } } as Omit<Caption, 'id'>).id;
        doc.updateCaption(c, { boxH: 60 });
        return c;
      });
      // (the box round the text, from where its first line starts: its margins and how far the text stands down in it)
      const frame = (c: Caption) => ({ x1: c.x - c.inBox!.l, y1: c.y - c.inBox!.dy, x2: c.x + c.wrap! + c.inBox!.r, y2: c.y - c.inBox!.dy + c.boxH! });
      const c = doc.captions.get(id)!, was = frame(c);
      doc.edit('Resize', () => placeGroupText(doc, [{ c, frame: was }], 1, 2, { x: 0, y: 0 }, frame));
      const now = frame(doc.captions.get(id)!);
      expect((now.y1 + now.y2) / 2, anchor).toBeCloseTo(was.y1 + was.y2, 6);
      expect((now.x1 + now.x2) / 2, anchor).toBeCloseTo((was.x1 + was.x2) / 2, 6);
    }
  });
});

describe('a free place on a very spread-out drawing', () => {
  it('is found at once, however long and narrow the drawing is', () => {
    // (one taller than wide, and one wider than tall)
    for (const turned of [false, true]) for (const [w, h] of [[60, 100], [100, 60]]) {
      const doc = new Doc(), at = (x: number, y: number) => (turned ? doc.addAtom(y, x) : doc.addAtom(x, y)).id;
      doc.edit('Draw', () => { for (const y of [0, 40]) doc.addBond(at(0, y), at(100000, y)); });
      const t = performance.now(), p = freeSpace(doc, w, h, turned ? { x: 20, y: 50000 } : { x: 50000, y: 20 }, 6);
      expect(performance.now() - t).toBeLessThan(2000);
      // (beside the drawing's middle, not at its far end)
      expect(Math.abs((turned ? p.x : p.y) - 20)).toBeGreaterThan(40);
      expect(Math.abs((turned ? p.y : p.x) - 50000)).toBeLessThan(200);
    }
    // (and one too long for a grid this fine)
    const doc = new Doc();
    doc.edit('Draw', () => { for (const x of [0, 40]) doc.addBond(doc.addAtom(x, 0).id, doc.addAtom(x, 500000).id); });
    const p = freeSpace(doc, 60, 100, { x: 20, y: 250000 }, 7.2);
    expect(Math.abs(p.y - 250000)).toBeLessThan(500);
    expect(Math.abs(p.x - 20)).toBeGreaterThan(50);
  });
});
