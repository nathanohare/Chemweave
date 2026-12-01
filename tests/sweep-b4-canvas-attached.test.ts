// @vitest-environment jsdom
//
// Captions tied to a structure: one moved far from its structure stays tied to it when the file is opened again (nothing
// else is near it), and changing a bond to ionic or hydrogen changes the structure's signature (so the formula and mass
// captions are worked out again). The structures are made-up chains.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { refitAttached, placeAttached, structureSig } from '../src/editor/attached';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

describe('a label moved far from its structure', () => {
  it('is still tied to it when the file is opened again', () => {
    const doc = new Doc();
    doc.beforeCommit = (before) => refitAttached(doc, before, POINTS);
    let atoms: number[] = [];
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(20, 0);
      doc.addBond(a.id, b.id);
      atoms = [a.id, b.id];
    });
    let id = 0;
    doc.edit('Label', () => {
      const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: '3a' }], justify: 'center', attach: { atoms: [...atoms], side: 'below', gap: 14, shift: 0, role: 'label' } });
      placeAttached(doc, c, POINTS);
      id = c.id;
    });
    // moved by hand well past six bond lengths away
    doc.edit('Move', () => doc.updateCaption(id, { x: 0, y: 600 }));
    const tied = (d: Doc) => [...d.captions.values()].find((c) => c.attach);
    expect(tied(doc)?.attach?.atoms.length).toBeGreaterThan(0);
    const back = readCdxml(writeCdxml(doc)).doc;
    expect(tied(back)?.attach?.atoms.length).toBe(2);
  });
});

describe('structureSig', () => {
  function sigWith(display: 'solid' | 'ionic' | 'hydrogen' | 'dative') {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 11), b = doc.addAtom(20, 0, 17);
      doc.addBond(a.id, b.id, 1, display);
      ids = [a.id, b.id];
    });
    return structureSig(doc, new Set(ids));
  }
  it('tells an ionic or a hydrogen bond from a plain one, and from each other', () => {
    const sigs = new Set(['solid', 'ionic', 'hydrogen', 'dative'].map((d) => sigWith(d as 'solid')));
    expect(sigs.size).toBe(4);
  });
});

describe('freeSpace beside a long straight arrow', () => {
  it('does not put the new rectangle on the arrow\'s shaft', async () => {
    const { freeSpace } = await import('../src/editor/free-space');
    const doc = new Doc();
    doc.edit('arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 600, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
    const c = freeSpace(doc, 100, 40, { x: 300, y: 0 }, 30);
    // a 100 x 40 rectangle centred there must clear the line y = 0
    expect(Math.abs(c.y)).toBeGreaterThanOrEqual(20);
  });
});

describe('guide ticks', () => {
  it('draw every major tick a snap to major goes to, even when major is not a multiple of minor', async () => {
    const { ticksBetween, tickNear } = await import('../src/editor/guides');
    const g = { major: 10, minor: 3, snap: 'major' as const, snapOff: false };
    const ticks = ticksBetween(0, 40, 0, g, 2);
    for (const at of [0, 10, 20, 30, 40]) expect(ticks.find((t) => Math.abs(t.at - at) < 1e-9)?.major).toBe(true);
    // (and a snap to major lands on one of them)
    expect(ticks.some((t) => t.major && Math.abs(t.at - tickNear(19, 0, g)!) < 1e-9)).toBe(true);
    // in order, with the minor ticks still there
    expect(ticks.map((t) => t.at)).toEqual([...ticks.map((t) => t.at)].sort((p, q) => p - q));
    expect(ticks.filter((t) => !t.major).length).toBeGreaterThan(8);
  });
});

describe('a structure re-centred in its table cell', () => {
  it('takes its tied label with it when the table moves', async () => {
    const { Doc: D } = await import('../src/model');
    const { emptyTable, layoutTable } = await import('../src/table');
    const { refitTableFigures } = await import('../src/editor/table-figs');
    const { plainMeasure } = await import('../src/chem/reaction');
    const { arialWidth } = await import('../src/text-metrics');
    const layoutOf = (t: import('../src/model').TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const doc = new D();
    // the editor's order when a change finishes: the table's structures, then the labels beside structures
    doc.beforeCommit = (before) => { refitTableFigures(doc, before, plainMeasure(doc), layoutOf); refitAttached(doc, before, POINTS); };
    const L = doc.style.bondLength;
    const t = { ...emptyTable(2, 2, 10), align: ['center', 'center'] as ('center')[] };
    const lay = layoutOf(t);
    let tid = 0, a = 0, b = 0, cid = 0;
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      a = doc.addAtom(300, 300, 6).id; b = doc.addAtom(300 + L, 300, 6).id;
      doc.addBond(a, b, 1);
    });
    const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
    doc.edit('drop', () => doc.moveAtoms(new Set([a, b]), cell.x - (300 + L / 2), cell.y - 300));
    doc.edit('label', () => {
      const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [a, b], side: 'below', gap: 6, shift: 0, role: 'label' } });
      placeAttached(doc, c, POINTS);
      cid = c.id;
    });
    const at = (id: number) => ({ x: doc.captions.get(id)!.x, y: doc.captions.get(id)!.y });
    const was = at(cid), atomWas = doc.atoms.get(a)!.x;
    const s = doc.shapes.get(tid)!;
    doc.edit('move the table', () => doc.updateShape(tid, { x1: s.x1 + 50, x2: s.x2 + 50 }));
    expect(doc.atoms.get(a)!.x).toBeCloseTo(atomWas + 50, 1);
    // the label went with its structure
    expect(at(cid).x).toBeCloseTo(was.x + 50, 1);
  });
});

describe('guide ticks when major is a whole number of minor steps', () => {
  it('are the minor ticks, each major one marked, with none twice', async () => {
    const { ticksBetween } = await import('../src/editor/guides');
    const ticks = ticksBetween(0, 40, 0, { major: 10, minor: 2 }, 1);
    expect(ticks).toHaveLength(21);
    expect(new Set(ticks.map((t) => t.at)).size).toBe(21);
    expect(ticks.filter((t) => t.major).map((t) => t.at)).toEqual([0, 10, 20, 30, 40]);
  });
});

describe('a structure re-centred in its table cell, with a ring fill and a frame on it', () => {
  it('takes both with it when the table moves', async () => {
    const { Doc: D } = await import('../src/model');
    const { emptyTable, layoutTable } = await import('../src/table');
    const { refitTableFigures } = await import('../src/editor/table-figs');
    const { refitRingFills, fillRings } = await import('../src/chem/ring-fill');
    const { refitFrames, frameAround } = await import('../src/editor/frames');
    const { plainMeasure } = await import('../src/chem/reaction');
    const { arialWidth } = await import('../src/text-metrics');
    const layoutOf = (t: import('../src/model').TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const doc = new D();
    // the editor's order when a change finishes: ring fills, the table's structures, then frames
    doc.beforeCommit = (before) => {
      refitRingFills(doc, before);
      refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
      refitFrames(doc, before, plainMeasure(doc));
    };
    const L = doc.style.bondLength;
    const t = { ...emptyTable(2, 2, 10), align: ['center', 'center'] as ('center')[] };
    const lay = layoutOf(t);
    let tid = 0;
    const ring: number[] = [];
    doc.edit('build', () => {
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      for (let i = 0; i < 3; i++) ring.push(doc.addAtom(300 + L * Math.cos((i * 2 * Math.PI) / 3), 300 + L * Math.sin((i * 2 * Math.PI) / 3), 6).id);
      for (let i = 0; i < 3; i++) doc.addBond(ring[i], ring[(i + 1) % 3], 1);
    });
    const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
    doc.edit('drop', () => doc.moveAtoms(new Set(ring), cell.x - 300, cell.y - 300));
    doc.edit('fill', () => fillRings(doc, [], { fillColor: '#bfffbf' }));
    let frame = 0;
    doc.edit('frame', () => {
      const sel = { atoms: new Set(ring), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
      const f = frameAround(doc, sel, plainMeasure(doc))!;
      frame = doc.addShape(f).id;
    });
    const ringShape = () => [...doc.shapes.values()].find((s) => s.kind === 'ring')!;
    const was = { ring: ringShape().x1, frame: doc.shapes.get(frame)!.x1, atom: doc.atoms.get(ring[0])!.x };
    const s = doc.shapes.get(tid)!;
    doc.edit('move the table', () => doc.updateShape(tid, { x1: s.x1 + 50, x2: s.x2 + 50 }));
    expect(doc.atoms.get(ring[0])!.x).toBeCloseTo(was.atom + 50, 1);
    expect(ringShape().x1).toBeCloseTo(was.ring + 50, 1);
    expect(doc.shapes.get(frame)!.x1).toBeCloseTo(was.frame + 50, 1);
  });
});
