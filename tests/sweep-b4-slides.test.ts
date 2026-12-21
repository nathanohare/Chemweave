// @vitest-environment jsdom
// Sweep batch 4, slides and animation: one block per bug found by reading the code.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';

function deck(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addSlide('title-content');
  return d;
}

describe('Change Slide Size scales freeform shapes and tables', () => {
  it('moves and scales a freeform shape\'s corners and a table\'s columns with Ensure Fit', () => {
    const d = deck();
    d.go(1);
    d.host.edit('Shape', () => {
      d.host.addShape({ kind: 'geo', geo: 'freeform', x1: 100, y1: 100, x2: 300, y2: 200, poly: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 200, y: 200 }], lineWidth: 4 } as never);
      d.host.addShape({
        kind: 'table', x1: 100, y1: 300, x2: 300, y2: 340,
        table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', lineW: 2, rowH: [{ h: 40 }] },
      } as never);
    });
    // 960x540 to 720x540 with Ensure Fit: k = 0.75 about the middle (as the master items test does)
    d.setSize({ w: 720, h: 540 }, 'fit');
    const shapes = [...d.docOf(d.index).shapes.values()];
    const free = shapes.find((s) => s.poly)!;
    expect(free.poly![0].x).toBeCloseTo(360 + (100 - 480) * 0.75, 6);
    expect(free.poly![0].y).toBeCloseTo(270 + (100 - 270) * 0.75, 6);
    expect(free.poly![0].x).toBeCloseTo(free.x1, 6);
    expect(free.lineWidth).toBeCloseTo(3, 6);
    const table = shapes.find((s) => s.table)!.table!;
    expect(table.cols).toEqual([75, 75]);
    expect(table.rowH![0]!.h).toBeCloseTo(30, 6);
    expect(table.lineW).toBeCloseTo(1.5, 6);
  });
  it('scales a rounded corner, a shadow and an arrow\'s own widths with the slide', () => {
    const d = deck();
    d.go(1);
    d.host.edit('Shapes', () => {
      d.host.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 300, y2: 200, radius: 12, shadowSize: 8, shadowBlur: 4 } as never);
      d.host.addArrow({ tail: { x: 100, y: 300 }, head: { x: 300, y: 300 }, headLength: 10, headWidth: 4, lineWidth: 2, boldWidth: 6, shaftSpacing: 4, hashSpacing: 3 } as never);
    });
    d.setSize({ w: 720, h: 540 }, 'fit');
    const sh = [...d.docOf(d.index).shapes.values()].find((x) => x.radius !== undefined)!;
    expect(sh.radius).toBeCloseTo(9, 6);
    expect(sh.shadowSize).toBeCloseTo(6, 6);
    expect(sh.shadowBlur).toBeCloseTo(3, 6);
    const ar = [...d.docOf(d.index).arrows.values()][0];
    expect([ar.lineWidth, ar.boldWidth, ar.shaftSpacing, ar.hashSpacing]).toEqual([1.5, 4.5, 3, 2.25]);
  });
  it('moves a freeform shape\'s corners with it when slides are centred (pasted from another size)', () => {
    const d = deck();
    d.go(1);
    d.host.edit('Shape', () => d.host.addShape({ kind: 'geo', geo: 'freeform', x1: 100, y1: 100, x2: 300, y2: 200, poly: [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 200, y: 200 }] } as never));
    d.setSize({ w: 720, h: 540 }, 'centre');
    const free = [...d.docOf(d.index).shapes.values()].find((s) => s.poly)!;
    expect(free.x1).toBe(-20);
    expect(free.poly![0].x).toBe(-20);
  });
});

describe('Presentation Compare', () => {
  const caption = (d: Doc, text: string, bold: boolean, y: number) => d.edit('Add', () => d.addCaption({ x: 100, y, justify: 'left', runs: [{ text, ...(bold ? { bold: true } : {}) }] }));
  it('does not report slides as changed when two boxes share their words but differ in style', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const a = new Doc(), b = new Doc();
    caption(a, 'Yield', true, 100); caption(a, 'Yield', false, 200);
    // the same two boxes, found in the other order
    caption(b, 'Yield', false, 200); caption(b, 'Yield', true, 100);
    expect(slideDifferences({ layout: 'x', contents: a.contents(), notes: '' }, { layout: 'x', contents: b.contents(), notes: '' })).toEqual([]);
  });
  it('still reports a box whose style changed', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const a = new Doc(), b = new Doc();
    caption(a, 'Yield', true, 100);
    caption(b, 'Yield', false, 100);
    expect(slideDifferences({ layout: 'x', contents: a.contents(), notes: '' }, { layout: 'x', contents: b.contents(), notes: '' })).toEqual(['Text formatting changed (1 text box)']);
  });
  it('Accept Change brings the references the slide shows, and Undo takes them away', async () => {
    const { blankRef } = await import('../src/document/references');
    const ref = { ...blankRef('article', 'r-x'), authors: ['Smith, John'], title: 'Textbook Paper', journal: 'J. Am. Chem. Soc.', year: '2020', volume: '142', pages: '1-5', doi: '10.1000/example.1' };
    const mine = deck(), theirs = deck();
    theirs.setRefs({ list: [ref] });
    theirs.setSlideRefs([1], ['r-x']);
    expect(mine.references).toHaveLength(0);
    expect(mine.replaceSlide(1, theirs.copySlides([1]))).toBe(true);
    expect(mine.references.map((r) => r.doi)).toEqual(['10.1000/example.1']);
    expect(mine.slides[1].refs).toEqual([mine.references[0].id]);
    mine.undo();
    expect(mine.references).toHaveLength(0);
    mine.redo();
    expect(mine.references).toHaveLength(1);
  });
});

describe('Presentation Compare, structures and arrows', () => {
  const view = (d: Doc) => ({ layout: 'x', contents: d.contents(), notes: '' });
  // (a textbook stereocentre, CHFClBr, as made-up coordinates; only the mirror-image relation matters)
  /** CHFClBr drawn with a wedge to Br; `mirror` flips it left to right (the other enantiomer). */
  function centre(mirror: boolean): Doc {
    const d = new Doc();
    d.edit('Add', () => {
      const m = mirror ? -1 : 1;
      const c = d.addAtom(300, 300);
      const f = d.addAtom(300 + m * 30, 270, 0, { z: 9, label: 'F' } as never);
      const cl = d.addAtom(300 - m * 30, 270, 0, { z: 17, label: 'Cl' } as never);
      const br = d.addAtom(300 + m * 30, 330, 0, { z: 35, label: 'Br' } as never);
      const h = d.addAtom(300 - m * 30, 330, 0, { z: 1, label: 'H' } as never);
      d.addBond(c.id, f.id, 1); d.addBond(c.id, cl.id, 1); d.addBond(c.id, br.id, 1, 'wedge'); d.addBond(c.id, h.id, 1);
    });
    return d;
  }
  it('tells a wedged centre from its mirror image (the other enantiomer)', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    expect(slideDifferences(view(centre(false)), view(centre(false)))).toEqual([]);
    expect(slideDifferences(view(centre(false)), view(centre(true)))).toContain('Structure changed');
  });
  it('reports a reaction arrow turned round', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const make = (flip: boolean) => {
      const d = new Doc();
      d.edit('Add', () => d.addArrow(flip ? { tail: { x: 400, y: 200 }, head: { x: 300, y: 200 } } : { tail: { x: 300, y: 200 }, head: { x: 400, y: 200 } }));
      return d;
    };
    expect(slideDifferences(view(make(false)), view(make(false)))).toEqual([]);
    expect(slideDifferences(view(make(false)), view(make(true)))).toEqual(['Arrow changed']);
  });
  describe('arrows', () => {
    const arrowDoc = (extra: Record<string, unknown>, tail = { x: 300, y: 200 }, head = { x: 400, y: 200 }) => {
      const d = new Doc();
      d.edit('Add', () => d.addArrow({ tail, head, ...extra } as never));
      return d;
    };
    it('does not count the numbers a deck gives its own things (step roles, links to other arrows, pairings)', async () => {
      const { slideDifferences } = await import('../src/deck/compare');
      const one = arrowDoc({ step: { reactants: ['a1'], products: ['a2'], above: [], below: [] }, reagentFor: 4, morph: { pairs: [['1', '2']] }, ppt: true, pin: { head: { on: 'atom', ref: [3], at: { x: 0, y: 0 }, hand: 1, was: { x: 5, y: 5 } } } });
      const two = arrowDoc({ step: { reactants: ['a9'], products: ['a8'], above: [], below: [] }, reagentFor: 7, morph: { pairs: [['3', '4']] }, pin: { head: { on: 'atom', ref: [9], at: { x: 0, y: 0 }, hand: 1, was: { x: 50, y: 50 } } } });
      expect(slideDifferences(view(one), view(two))).toEqual([]);
    });
    it('reports a curved arrow that was only moved as moved, not changed', async () => {
      const { slideDifferences } = await import('../src/deck/compare');
      const curved = { sweep: 1.2, bez: [{ x: 0.3, y: 0.2 }, { x: 0.7, y: -0.2 }], bent: true, ellipse: { center: { x: 0.5, y: 0 }, major: { x: 1, y: 0 }, minor: { x: 0, y: 0.4 }, angular: 180 } };
      const there = arrowDoc(curved);
      const moved = arrowDoc(curved, { x: 300, y: 260 }, { x: 400, y: 260 });
      expect(slideDifferences(view(there), view(moved))).toEqual(['Moved: 1 object']);
    });
    it('does not depend on the order the fields were stored in', async () => {
      const { slideDifferences } = await import('../src/deck/compare');
      expect(slideDifferences(view(arrowDoc({ lineWidth: 2, dipole: true })), view(arrowDoc({ dipole: true, lineWidth: 2 })))).toEqual([]);
    });
    it('calls two arrows alike that point nearly the same way, whichever side of a 15 degree step they fall', async () => {
      const { slideDifferences } = await import('../src/deck/compare');
      const at = (deg: number) => arrowDoc({}, { x: 300, y: 200 }, { x: 300 + 100 * Math.cos((deg * Math.PI) / 180), y: 200 + 100 * Math.sin((deg * Math.PI) / 180) });
      // 7.4 and 7.6 degrees fell in two different 15-degree steps before
      expect(slideDifferences(view(at(7.4)), view(at(7.6)))).toEqual([]);
      expect(slideDifferences(view(at(0)), view(at(20)))).toEqual(['Arrow changed']);
    });
  });
  it('reports an animation that now acts on something else', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const text = (words: string) => {
      const d = new Doc();
      d.edit('Add', () => d.addCaption({ x: 50, y: 50, justify: 'left', runs: [{ text: words }] }));
      return d;
    };
    const anim = (id: number) => [{ target: { kind: 'caption', id }, effect: 'fade', start: 'click', dur: 1, delay: 0 } as never];
    const one = text('Alpha');
    const idA = [...one.captions.keys()][0];
    const base = (d: Doc, id: number) => ({ ...view(d), show: { anims: anim(id) } });
    expect(slideDifferences(base(one, idA), base(one, idA))).toEqual([]);
    // the same effect on other words: changed (and the ids themselves are not what is compared)
    const both = new Doc();
    both.edit('Add', () => { both.addCaption({ x: 50, y: 50, justify: 'left', runs: [{ text: 'Alpha' }] }); both.addCaption({ x: 50, y: 150, justify: 'left', runs: [{ text: 'Beta' }] }); });
    const [first, second] = [...both.captions.keys()];
    expect(slideDifferences(base(both, first), base(both, second))).toContain('Animations changed');
  });
  it('reports slides that differ only in transition, animations or hidden state', async () => {
    const { slideDifferences } = await import('../src/deck/compare');
    const base = view(new Doc());
    const same = { ...base, show: { hidden: false } };
    expect(slideDifferences(same, { ...base, show: { hidden: false } })).toEqual([]);
    expect(slideDifferences(same, { ...base, show: { hidden: true } })).toEqual(['Slide hidden']);
    expect(slideDifferences(same, { ...base, show: { transition: { kind: 'fade', dur: 1 } } })).toEqual(['Transition changed']);
    // (no effect but an After time, 0 seconds as much as 5, is a change; no effect and no time is none)
    expect(slideDifferences(same, { ...base, show: { transition: { kind: 'none', dur: 0, advanceAfter: 0 } } })).toEqual(['Transition changed']);
    expect(slideDifferences(same, { ...base, show: { transition: { kind: 'none', dur: 0, advanceAfter: 5 } } })).toEqual(['Transition changed']);
    expect(slideDifferences(same, { ...base, show: { transition: { kind: 'none', dur: 1 } } })).toEqual([]);
    expect(slideDifferences(same, { ...base, show: { anims: [{ target: { kind: 'caption', id: 1 }, effect: 'fade', start: 'click', dur: 1, delay: 0 } as never] } })).toEqual(['Animations changed']);
  });
});

describe('Compare, accepting inserted slides one by one', () => {
  function named(titles: string[]): Deck {
    const d = Deck.blank(new Doc());
    d.attach();
    for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
    d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
      for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
    });
    return d;
  }
  const order = (d: Deck) => d.slides.map((_, i) => [...d.docOf(i).captions.values()].find((c) => c.ph === 'title')!.runs.map((r) => r.text).join(''));
  it('keeps the other version\'s order when the later one is accepted first', async () => {
    const { SlideComparePane } = await import('../src/ui/slide-compare');
    const a = named(['A', 'D']);
    const b = named(['A', 'B', 'C', 'D']);
    const pane = new SlideComparePane({ deck: () => a, flash: () => {}, changed: () => {} });
    expect(pane.start(a, b, 'b.pptx')).toBe(2);
    const box = document.querySelector('.sc-pane:not([hidden])')!;
    const accepts = () => [...box.querySelectorAll('.sc-act button')].filter((x) => x.textContent === 'Accept') as HTMLButtonElement[];
    // C first, then B
    accepts()[1].click();
    accepts()[0].click();
    expect(order(a)).toEqual(['A', 'B', 'C', 'D']);
    pane.close();
  });
});

describe('Dated timeline and Gantt dates', () => {
  it('does not read a day the month has not got (it rolled over into the next month)', async () => {
    const { placeOnAxis, parseTaskLine } = await import('../src/design/timescale');
    expect(placeOnAxis(['2026-02-31']).spans).toEqual([null]);
    expect(placeOnAxis(['Feb 30 2026']).spans).toEqual([null]);
    expect(placeOnAxis(['Apr 31']).spans).toEqual([null]);
    // 29 February is a date in a leap year (2024) and none in 2026
    expect(placeOnAxis(['Feb 29 2024']).spans[0]).not.toBeNull();
    expect(placeOnAxis(['Feb 29 2026']).spans).toEqual([null]);
    expect(placeOnAxis(['Feb 28 – Mar 2 2026']).spans[0]).not.toBeNull();
    expect(parseTaskLine('Assay: Feb 31 2026')).toBeNull();
  });
  it('does not hang on a step number too big to count along an axis', async () => {
    const { placeOnAxis, axisMarks } = await import('../src/design/timescale');
    const { axis } = placeOnAxis(['Week 9007199254740992', 'Week 3']);
    // the huge one is not a step; the other still makes an axis
    expect(axis).not.toBeNull();
    expect(axisMarks({ unit: 'step', showYear: false, stepWord: '', lo: 2 ** 53, hi: 2 ** 53 + 2 }, 5).length).toBeLessThanOrEqual(6);
  });
  it('keeps every bar a visible height when many spans overlap', async () => {
    const { diagramParts, newDiagram } = await import('../src/design/diagrams');
    const text = Array.from({ length: 40 }, (_, i) => `Task ${i}: Mar 1 – Mar 30 2026`).join('\n');
    const d = { ...newDiagram('dated-timeline', text), w: 620, h: 300 };
    const bars = diagramParts(d).shapes.filter((s) => s.name !== undefined || s.geo === 'rect' || s.geo === 'roundRect');
    const task = bars.filter((s) => s.y2 - s.y1 > 0 && s.x2 - s.x1 > 50);
    expect(task.length).toBeGreaterThanOrEqual(40);
    for (const s of task) { expect(s.y2).toBeGreaterThan(s.y1); expect(s.y1).toBeGreaterThanOrEqual(-1e-6); }
  });
});

describe('Animation XML', () => {
  it('escapes a motion path and writes only a real colour', async () => {
    const { timingXml } = await import('../src/deck/animation');
    const base = { target: { kind: 'caption', id: 1 }, start: 'click', dur: 1, delay: 0 } as const;
    const xml = timingXml([
      { ...base, effect: 'path', path: 'M 0 0 L 0.1 0.1 & <b> E' } as never,
      { ...base, effect: 'colour', color: 'red"/><evil' } as never,
    ], () => [4]);
    expect(xml).toContain('path="M 0 0 L 0.1 0.1 &amp; &lt;b&gt; E"');
    expect(xml).not.toContain('evil');
    expect(xml).toContain('<a:srgbClr val="E53935"/>');
    // and the XML is well formed
    const doc = new DOMParser().parseFromString(`<root xmlns:p="p" xmlns:a="a">${xml}</root>`, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
  });
});

describe('SVG path data', () => {
  it('stops at numbers after Z instead of going round for ever', async () => {
    const { svgPathSteps } = await import('../src/design/icons');
    expect(svgPathSteps('M0 0 L10 0 L10 10 Z M2 2 L3 3 z')).toHaveLength(7);
    expect(() => svgPathSteps('M0 0 L10 0 L10 10 Z 5 5')).toThrow(/Bad path data/);
  });
});

describe('Rulers and gridlines at no zoom', () => {
  it('give finite steps, and end, at zoom 0 or below', async () => {
    const { rulerSteps, gridLines } = await import('../src/deck/guides');
    for (const z of [0, -1, NaN]) {
      const r = rulerSteps({ units: 'in', from: 'corner' } as never, z);
      expect(Number.isFinite(r.major)).toBe(true);
      const g = gridLines({ w: 960, h: 540 }, 7.2, z, null);
      expect(g.xs.length).toBeLessThan(10);
    }
  });
});

describe('Canvas fly-over', () => {
  it('pulls back to the box round both keyframes half way, whatever their zooms are', async () => {
    const { viewBetween, keyRect } = await import('../src/deck/canvas');
    const size = { w: 960, h: 540 };
    const a = { id: 1, x: 0, y: 0, zoom: 0.5 }, b = { id: 2, x: 4000, y: 0, zoom: 2 };
    const ra = keyRect(a, size), rb = keyRect(b, size);
    const mid = viewBetween(a, b, 0.5, 'fly', size);
    // as wide as the box that holds both (here the sideways reach), not narrower
    expect(mid.x2 - mid.x1).toBeCloseTo(Math.max(rb.x2 - ra.x1, ((Math.max(ra.y2, rb.y2) - Math.min(ra.y1, rb.y1)) * size.w) / size.h), 6);
    // and it starts and ends on the keyframes
    const start = viewBetween(a, b, 0, 'fly', size), end = viewBetween(a, b, 1, 'fly', size);
    expect(start.x2 - start.x1).toBeCloseTo(ra.x2 - ra.x1, 6);
    expect(end.x2 - end.x1).toBeCloseTo(rb.x2 - rb.x1, 6);
  });
});

describe('Keyframe slides made at a zoom', () => {
  it('scale a shape\'s own-size text, rounded corner and shadow with the window', async () => {
    const { keyframeDoc } = await import('../src/deck/canvas-export');
    const { keyRect } = await import('../src/deck/canvas');
    const size = { w: 960, h: 540 };
    const d = new Doc();
    d.textStyles = { body: { size: 20 } } as never;
    let id = 0;
    d.edit('x', () => {
      id = d.addShape({ kind: 'geo', geo: 'roundRect', x1: 100, y1: 100, x2: 300, y2: 200, radius: 12, shadow: true, shadowSize: 8, shadowBlur: 4, text: { runs: [{ text: 'No size' }, { text: 'Own size', size: 30 }] } } as never).id;
    });
    // a window twice the slide's size: everything half as big
    const half = keyframeDoc(d, keyRect({ id: 1, x: 0, y: 0, zoom: 2 }, size), size);
    const s = half.shapes.get(id)!;
    expect(s.text!.runs.map((r) => r.size)).toEqual([10, 15]);
    expect(s.radius).toBe(6);
    expect(s.shadowSize).toBe(4);
    expect(s.shadowBlur).toBe(2);
  });
});

describe('Crystal drawings', () => {
  // (the displacement tensors, bond lengths and coordinates here are made-up inputs chosen to hit an edge case, not data from any crystal structure)
  const identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as never;
  /** Two atoms with a bond 3 A long at an angle; the first one's displacement tensor is not positive definite. */
  const bondAt = async (deg: number, u: [number, number, number, number, number, number]) => {
    const { crystalShapes, defaultView } = await import('../src/design/xray');
    const a = (deg * Math.PI) / 180;
    const atoms = [
      { label: 'C1', el: 'C', xyz: [0, 0, 0], u, aniso: true, mol: 0 },
      { label: 'C2', el: 'C', xyz: [3 * Math.cos(a), 3 * Math.sin(a), 0], u: [0.02, 0.02, 0.02, 0, 0, 0], aniso: true, mol: 0 },
    ] as never;
    const v = { ...defaultView(), rotation: identity, style: 'ortep' as const, principal: false, labels: false };
    return crystalShapes({ name: 'x', atoms, bonds: [[0, 1]], view: v } as never, v).filter((s) => s.kind === 'polyline' && s.points!.length === 2);
  };
  it('keeps a bond to an atom with a tensor that is not positive definite', async () => {
    // (U11 0.02, U22 -0.0199: the bond at 44.9 degrees went off the end of a huge reach and vanished)
    const bonds = await bondAt(44.9, [0.02, -0.0199, 0.02, 0, 0, 0]);
    expect(bonds).toHaveLength(1);
  });
  it('does not outline a ball that has no outline width', async () => {
    const { paintShapes } = await import('../src/design/xray');
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? undefined : (..._a: unknown[]) => { calls.push(String(k)); }), set: () => true });
    paintShapes(ctx as never, [{ kind: 'ball', depth: 0, centre: [0, 0], axes: [5, 5], angle: 0, fill: '#ff0000', stroke: '#ff0000', width: 0 } as never]);
    expect(calls).not.toContain('stroke');
    calls.length = 0;
    paintShapes(ctx as never, [{ kind: 'ball', depth: 0, centre: [0, 0], axes: [5, 5], angle: 0, fill: '#ff0000', stroke: '#000000', width: 0.6 } as never]);
    expect(calls).toContain('stroke');
  });
});

describe('Torsion chart frame', () => {
  it('counts the sawhorse\'s atoms and bonds as the chart\'s own', async () => {
    const { putTorsion, torsionFrameOf } = await import('../src/design/torsion');
    const { fitProfile } = await import('../src/chem/torsion-profile');
    const { extrema } = await import('../src/chem/torsion-profile');
    const { NEWMAN_LOOK } = await import('../src/design/newman');
    const { plainMeasure } = await import('../src/chem/reaction');
    // a made-up three-fold curve (the figure's drawing, not any molecule's energies, is what is looked at)
    const points = Array.from({ length: 25 }, (_, i) => ({ phi: i * 15, energy: 3 * (1 + Math.cos((3 * i * 15 * Math.PI) / 180)) }));
    const profile = fitProfile(points);
    const grp = (atom: number, angle: number, label: string) => ({ atom, angle, label, size: 1.7 });
    const data = {
      profile, extrema: extrema(profile), front: [grp(0, 0, 'CH3'), grp(1, 120, 'H'), grp(2, 240, 'H')], back: [grp(3, 60, 'CH3'), grp(4, 180, 'H'), grp(5, 300, 'H')], phi0: 60,
      unit: 'kcal/mol' as const, insets: 'none' as const, names: 'textbook' as const, barriers: false, barrierColor: '#1a56db', digits: 1,
      w: 26 * 14.4, h: 8 * 14.4, look: structuredClone(NEWMAN_LOOK), sawhorse: true, points,
    };
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('Chart', () => { id = putTorsion(doc, m, data as never, { x: 100, y: 200 }); });
    const atom = doc.shapes.get(id)!.frame!.atoms[0];
    expect(atom).toBeDefined();
    expect(torsionFrameOf(doc, 'atom', atom)).toBe(id);
    const bond = [...doc.bonds.values()].find((b) => b.a1 === atom || b.a2 === atom)!;
    expect(torsionFrameOf(doc, 'bond', bond.id)).toBe(id);
  });
});

describe('Labels of atoms in a drawn frame, drawn again', () => {
  const frameOf = (doc: Doc, label: string, face?: number) => {
    let id = 0;
    doc.edit('Atom', () => { id = doc.addAtom(10, 10, 0, { label, ...(face !== undefined ? { face } : {}) } as never).id; });
    return id;
  };
  it('lets an unbolded label of a bold-face atom stay unbolded', async () => {
    const { keepLabels } = await import('../src/design/frame-labels');
    const doc = new Doc();
    const id = frameOf(doc, 'CH3', 1);
    const was = { labels: [{ text: 'CH3', runs: [{ text: 'CH3' }], atom: true }], made: [{ text: 'CH3', runs: [{ text: 'CH3', bold: true }], atom: true }] };
    doc.edit('Redraw', () => { keepLabels(doc, was as never, { captions: [], shapes: [], atoms: [id] }); });
    expect((doc.atoms.get(id)!.face ?? 0) & 1).toBe(0);
  });
  it('keeps the marks of the characters after a letter outside the basic plane', async () => {
    const { keepLabels } = await import('../src/design/frame-labels');
    const { readMark, writeMark } = await import('../src/chem/label-marks');
    const doc = new Doc();
    // X, the math italic x (two UTF-16 places), Y: Y is character 3 of the text, and the drawing has it lowered
    const label = 'X\u{1D465}Y';
    let id = 0;
    doc.edit('Atom', () => { id = doc.addAtom(10, 10, 0, { label, labelMarks: `${writeMark({})}${writeMark({})}${writeMark({})}${writeMark({ pos: 'down' })}` } as never).id; });
    // X was made bold by hand
    const was = { labels: [{ text: label, runs: [{ text: 'X', bold: true }, { text: '\u{1D465}Y' }], atom: true }], made: [{ text: label, runs: [{ text: label }], atom: true }] };
    doc.edit('Redraw', () => { keepLabels(doc, was as never, { captions: [], shapes: [], atoms: [id] }); });
    const marks = doc.atoms.get(id)!.labelMarks!;
    expect(readMark(marks[0]).bold).toBe(true);
    expect(readMark(marks[3]).pos).toBe('down');
  });
  it('does not split a letter outside the basic plane into two halves when its places carry different marks', async () => {
    const { readLabels } = await import('../src/design/frame-labels');
    const { writeMark } = await import('../src/chem/label-marks');
    const doc = new Doc();
    const label = 'X\u{1D465}Y';
    let atom = 0, frame = 0;
    doc.edit('Atom', () => {
      // (the two places of the middle letter were marked differently, as an older file may have them)
      atom = doc.addAtom(10, 10, 0, { label, labelMarks: `${writeMark({})}${writeMark({ italic: true })}${writeMark({ bold: true })}${writeMark({})}` } as never).id;
      frame = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 100, frame: { atoms: [atom], captions: [], arrows: [], shapes: [], padX: 0, padY: 0, fit: false } } as never).id;
    });
    const runs = readLabels(doc, doc.shapes.get(frame)).labels[0].runs;
    const lone = runs.filter((r) => [...r.text].some((c) => /[\uD800-\uDFFF]/.test(c) && c.length === 1));
    expect(lone).toEqual([]);
    expect(runs.map((r) => r.text).join('')).toBe(label);
  });
});

describe('MO diagram, renaming one atom\'s orbital', () => {
  const lv = (column: 'left' | 'middle' | 'right', label: string, e: number, from?: string, fromSide?: 'left' | 'right' | 'each') =>
    ({ column, label, e, n: 1, electrons: 2, ...(from ? { from } : {}), ...(fromSide ? { fromSide } : {}) });
  it('makes an orbital built from both sides use the new name on this side and the old one on the other', async () => {
    const { withLevel } = await import('../src/design/mo');
    const spec = { relative: true, titles: ['A', 'A2', 'A'], axis: false, levels: [lv('left', '1s', 0.5), lv('right', '1s', 0.5), lv('middle', 'σ', 0.2, '1s'), lv('middle', 'σ*', 0.8, '1s')] } as never;
    const left = withLevel(spec, 0, { label: '2s' }).levels;
    expect(left[2]).toMatchObject({ from: '2s, 1s', fromSide: 'each' });
    expect(left[3]).toMatchObject({ from: '2s, 1s', fromSide: 'each' });
    // the right side renamed: the pair the other way round
    const right = withLevel(spec, 1, { label: '2s' }).levels;
    expect(right[2]).toMatchObject({ from: '1s, 2s', fromSide: 'each' });
  });
  it('keeps what is made from the other side alone, and renames what is made from this side alone', async () => {
    const { withLevel } = await import('../src/design/mo');
    const spec = { relative: true, titles: ['A', 'A2', 'A'], axis: false, levels: [lv('left', '1s', 0.5), lv('right', '1s', 0.5), lv('middle', 'n', 0.4, '1s', 'right'), lv('middle', 'm', 0.6, '1s', 'left')] } as never;
    const out = withLevel(spec, 0, { label: '2s' }).levels;
    expect(out[2]).toMatchObject({ from: '1s', fromSide: 'right' });
    expect(out[3]).toMatchObject({ from: '2s', fromSide: 'left' });
  });
});

describe('TLC lane text', () => {
  // (the Rf values here are made-up lane text for the reader, not measurements of any compound)
  it('reads a decimal comma as one spot, and still reads a list', async () => {
    const { parseMarks, setMarkAt } = await import('../src/design/plates');
    expect(parseMarks('0,45').map((m) => m.at)).toEqual([0.45]);
    expect(parseMarks('0,45 faint, 0,3').map((m) => m.at)).toEqual([0.45, 0.3]);
    expect(parseMarks('0.55 faint streak, 0.30').map((m) => m.at)).toEqual([0.55, 0.3]);
    // the baseline and the front are still two spots
    expect(parseMarks('0,1').map((m) => m.at)).toEqual([0, 1]);
    expect(parseMarks('0.2, 0.7').map((m) => m.at)).toEqual([0.2, 0.7]);
    expect(setMarkAt('0,45 faint', 0, 0.5)).toBe('0.50 faint');
    // two decimal commas in a list, and a decimal with a leading zero after the comma
    expect(parseMarks('0,45,0,62').map((m) => m.at)).toEqual([0.45, 0.62]);
    expect(parseMarks('0,45; 0,62').map((m) => m.at)).toEqual([0.45, 0.62]);
    expect(parseMarks('0,01').map((m) => m.at)).toEqual([0.01]);
    // moving one spot leaves the others as they were typed
    expect(setMarkAt('0,45 faint, 0,3', 1, 0.5)).toBe('0,45 faint, 0.50');
    expect(setMarkAt('0,45,0,62', 0, 0.5)).toBe('0.50,0,62');
  });
});

describe('Reference lines on slides', () => {
  it('lines wrapped at a space are no wider than their words', async () => {
    const { layoutEntries } = await import('../src/deck/slide-refs');
    // every character 5 points wide, so the widths are known
    const measure = (t: string) => t.length * 5;
    const lines = layoutEntries([{ id: 'a', label: '', pieces: [{ text: 'alpha beta gamma delta' }] }] as never, 60, 10, measure);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.width).toBe(l.pieces.map((p) => p.text).join('').length * 5);
    expect(lines[0].pieces[0].text).toBe('alpha beta');
  });
});

describe('Pasting slides with links to slides', () => {
  const linked = (n: number): Deck => {
    const d = Deck.blank(new Doc());
    d.attach();
    for (let i = 1; i < n; i++) d.addSlide('title-content');
    return d;
  };
  const linksOf = (d: Deck, i: number) => [...d.docOf(i).captions.values()].flatMap((c) => c.runs.flatMap((r) => (r.link ? [r.link] : [])));
  const addLink = (d: Deck, i: number, to: number) => {
    d.go(i);
    d.host.edit('Text', () => d.host.addCaption({ x: 50, y: 200, justify: 'left', runs: [{ text: 'See', link: `#slide=${to}` }] }));
  };
  it('send a link to a slide pasted along to the copy, in another deck', () => {
    const a = linked(3), b = linked(3);
    addLink(a, 1, a.slides[2].id);
    a.go(0);
    b.attach();
    // both slides are copied: the link follows the copy of slide 3
    const n = b.pasteSlides(a.copySlides([1, 2]), false, 2);
    expect(n).toBe(2);
    expect(linksOf(b, 3)).toEqual([`#slide=${b.slides[4].id}`]);
  });
  it('let go of a link to a slide that was not pasted, in another deck (it would name some other slide there)', () => {
    const a = linked(3), b = linked(3);
    addLink(a, 1, a.slides[2].id);
    b.pasteSlides(a.copySlides([1]), false, 2);
    expect(linksOf(b, 3)).toEqual([]);
  });
  it('also send links in a shape\'s text and in a table\'s cells along', () => {
    const a = linked(3), b = linked(3);
    a.go(1);
    const target = a.slides[2].id;
    a.host.edit('Shapes', () => {
      a.host.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 100, y2: 60, text: { runs: [{ text: 'Go', link: `#slide=${target}` }] } } as never);
      a.host.addShape({
        kind: 'table', x1: 100, y1: 300, x2: 300, y2: 340,
        table: { cols: [100, 100], rows: [[{ runs: [{ text: 'a', link: `#slide=${target}` }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid', lineW: 1, rowH: [{ h: 40 }] },
      } as never);
    });
    b.pasteSlides(a.copySlides([1, 2]), false, 2);
    const shapes = [...b.docOf(3).shapes.values()];
    const own = b.slides[4].id;
    expect(shapes.find((x) => x.text)!.text!.runs[0].link).toBe(`#slide=${own}`);
    expect(shapes.find((x) => x.table)!.table!.rows[0][0].runs[0].link).toBe(`#slide=${own}`);
    // and when the slide it names was not pasted, the link goes (the text stays)
    const c = linked(3);
    c.pasteSlides(a.copySlides([1]), false, 2);
    const cs = [...c.docOf(3).shapes.values()];
    expect(cs.find((x) => x.text)!.text!.runs[0].link).toBeUndefined();
    expect(cs.find((x) => x.table)!.table!.rows[0][0].runs[0].link).toBeUndefined();
  });
  describe('Accept in Compare (another version of the same presentation)', () => {
    it('keeps links to slides that are here, and points a slide\'s link to itself at the slide', () => {
      const mine = linked(3);
      const theirs = linked(3);
      // (two versions of one presentation number their slides alike)
      theirs.slides.forEach((s, k) => { s.id = mine.slides[k].id; });
      addLink(theirs, 1, theirs.slides[2].id);
      theirs.go(1);
      theirs.host.edit('Self', () => theirs.host.addCaption({ x: 50, y: 300, justify: 'left', runs: [{ text: 'Top', link: `#slide=${theirs.slides[1].id}` }] }));
      const own = mine.slides[1].id;
      expect(mine.replaceSlide(1, { ...theirs.copySlides([1]), version: true })).toBe(true);
      expect(mine.slides[1].id).toBe(own);
      expect(linksOf(mine, 1).sort()).toEqual([`#slide=${own}`, `#slide=${mine.slides[2].id}`].sort());
    });
    it('points the link of a copy to itself at the copy, when the slide has no number here to keep', () => {
      const mine = linked(3);
      const theirs = linked(3);
      theirs.go(1);
      theirs.host.edit('Self', () => theirs.host.addCaption({ x: 50, y: 300, justify: 'left', runs: [{ text: 'Top', link: `#slide=${theirs.slides[1].id}` }] }));
      mine.replaceSlide(1, { ...theirs.copySlides([1]), version: true });
      expect(linksOf(mine, 1)).toEqual([`#slide=${mine.slides[1].id}`]);
    });
  });
  it('keep a link in the same deck', () => {
    const a = linked(3);
    addLink(a, 1, a.slides[2].id);
    const target = a.slides[2].id;
    a.pasteSlides(a.copySlides([1]), false, 2);
    expect(linksOf(a, 3)).toEqual([`#slide=${target}`]);
  });
});

describe('Pattern fills', () => {
  it('name only the patterns there are (not "__proto__" or "constructor")', async () => {
    const { isPatternId, patternBit } = await import('../src/deck/background');
    expect(isPatternId('pct50')).toBe(true);
    for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(isPatternId(bad)).toBe(false);
      expect(() => patternBit(bad as never, 1, 1)).not.toThrow();
    }
  });
});

describe('a comment still being written (not yet saved on the slide)', () => {
  async function pane() {
    (Element.prototype as { scrollIntoView?: () => void }).scrollIntoView ??= () => {};
    const { SlideComments } = await import('../src/ui/slide-comments');
    const { setReviewAuthor } = await import('../src/document/revisions');
    setReviewAuthor('Researcher');
    const d = deck();
    d.go(1);
    const section = document.createElement('section');
    const host = document.createElement('div');
    document.body.append(section, host);
    const view = { scale: 1, ox: 0, oy: 0 } as never;
    const pc = new SlideComments(section, host, { deck: () => d, anchor: () => ({ x: 100, y: 100 }), view: () => view, askName: async () => true, flash: () => {}, focus: () => {}, reveal: () => {} });
    await pc.add();
    return { pc, d, host };
  }
  const mouse = (type: string, x: number, y: number) => new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
  it('keeps the new place when its marker is dragged', async () => {
    const { host } = await pane();
    const m = host.querySelector<HTMLElement>('.slide-cmt-marker')!;
    (m as unknown as { setPointerCapture: () => void }).setPointerCapture = () => {};
    const start = m.style.transform;
    m.dispatchEvent(mouse('pointerdown', 0, 0));
    m.dispatchEvent(mouse('pointermove', 60, 40));
    m.dispatchEvent(mouse('pointerup', 60, 40));
    const after = host.querySelector<HTMLElement>('.slide-cmt-marker')!.style.transform;
    expect(after).not.toBe(start);
    const nums = (t: string) => t.match(/-?\d+/g)!.map(Number);
    expect(nums(after)[0] - nums(start)[0]).toBe(60);
    expect(nums(after)[1] - nums(start)[1]).toBe(40);
  });
  it('Delete Comment takes the draft off the screen', async () => {
    const { pc, host } = await pane();
    expect(host.querySelectorAll('.slide-cmt-marker').length).toBe(1);
    pc.remove();
    expect(host.querySelectorAll('.slide-cmt-marker').length).toBe(0);
  });
  it('Delete All Comments takes the draft off the screen too', async () => {
    const { pc, host } = await pane();
    pc.removeAll();
    expect(host.querySelectorAll('.slide-cmt-marker').length).toBe(0);
  });
});

describe('the slide list', () => {
  async function made(n: number) {
    (Element.prototype as { scrollIntoView?: () => void }).scrollIntoView = () => {};
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true })) as never;
    const { SlideList } = await import('../src/ui/slide-list');
    const d = Deck.blank(new Doc());
    d.attach();
    for (let i = 1; i < n; i++) d.addSlide('title-content');
    const el = document.createElement('div');
    document.body.append(el);
    const calls = { add: 0, open: 0 };
    const list = new SlideList(el, { go: (i) => d.go(i), remove() {}, duplicate() {}, add: () => { calls.add++; }, copy() {}, cut() {}, paste() {}, menu() {} });
    list.show(d);
    return { d, list, el, calls };
  }
  it('Shift-click after a drag-and-drop ranges from the dropped slide', async () => {
    const { d, list } = await made(5);
    const l = list as unknown as { dragFrom: number[] | null; dropAt: () => unknown; onDrop: (e: unknown) => void; onClick: (e: unknown, i: number) => void; pickedList(): number[] };
    l.onClick({ shiftKey: false }, 0);
    // drag slide 0 to the end
    l.dragFrom = [0];
    l.dropAt = () => ({ at: 5, mark: { x: 0, y: 0, vertical: false } });
    l.onDrop({ clientX: 0, clientY: 0, preventDefault() {} });
    expect(d.index).toBe(4);
    l.onClick({ shiftKey: true }, 2);
    expect(l.pickedList()).toEqual([2, 3, 4]);
  });
  it('Enter on a section fold button folds it and does not add a slide', async () => {
    const { d, el, calls } = await made(4);
    const sec = d.addSection(0, 'A');
    d.go(1);
    const { SlideList } = await import('../src/ui/slide-list');
    el.replaceChildren();
    const list = new SlideList(el, { go: (i) => d.go(i), remove() {}, duplicate() {}, add: () => { calls.add++; }, copy() {}, cut() {}, paste() {}, menu() {} });
    list.show(d);
    const fold = el.querySelector<HTMLElement>(`.sl-sec[data-section="${sec}"] .sl-sec-fold`)!;
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    fold.dispatchEvent(ev);
    expect(calls.add).toBe(0);
    expect(ev.defaultPrevented).toBe(false);
  });
});
