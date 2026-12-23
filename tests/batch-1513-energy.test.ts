// @vitest-environment jsdom
//
// Energy diagrams, freeforms, whole-box text formatting, spaced text and SI schemes: each test fails
// on the code before its fix. Every drawing is built here. No chemistry values: energies are made up,
// and the rings are regular hexagons (pure geometry), not a molecule's data.

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Caption, type Contents, type Shape, type TextRun } from '../src/model';
import type { Rect, Vec } from '../src/geom';
import { turnAbout } from '../src/geom';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import { ENERGY_DEFAULTS, ENERGY_PRESETS, drawEnergy, drawSkeleton, placeContents, putEnergy, type EnergyData, type EnergyPath } from '../src/design/energy';
import { freeformAnchors, freeformShape, reshapeFreeform, straightThrough } from '../src/design/freeform';
import { freeformPoints } from '../src/design/geo';
import { drawTorsion, type TorsionData } from '../src/design/torsion';
import { NEWMAN_LOOK } from '../src/design/newman';
import { copyVariant } from '../src/chem/markush';
import { mergeDrawing } from '../src/io/ole-kept';
import { formatWhole } from '../src/text/format';
import { drawLayout } from '../src/text/draw';
import { caretPos, layoutText, offsetAt } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { recordPicture } from '../src/render/picture';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { drawScheme, SCHEME_DEFAULTS } from '../src/si/scheme-draw';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

const ed = <T,>(doc: Doc, f: () => T): T => { let r!: T; doc.edit('t', () => { r = f(); }); return r; };
const contents = (doc: Doc): Contents => structuredClone(doc.contents());
const hexagon = (r = 14.4): Vec[] => Array.from({ length: 6 }, (_, i) => ({ x: r * Math.cos((i * Math.PI) / 3), y: r * Math.sin((i * Math.PI) / 3) }));

/** A six-ring with a substituent on a variable attachment that covers part of it, and two bonds said to cross. */
function variableRing(): Contents {
  const doc = new Doc();
  ed(doc, () => {
    const ring = hexagon().map((p) => doc.addAtom(p.x, p.y, 6).id);
    const bonds = ring.map((a, i) => doc.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2).id);
    const pt = doc.addAtom(0, 0, 0, { multi: ring.slice(0, 3), ringOf: ring, variable: true });
    const sub = doc.addAtom(30, 0, 9);
    const b = doc.addBond(pt.id, sub.id, 1);
    doc.updateBond(b.id, { crossing: [bonds[0]] });
  });
  return contents(doc);
}
/** What the copy's attachment point and crossing bond name, checked against the copy itself. */
function copiedWhole(doc: Doc, atoms: number[]): void {
  const mine = new Set(atoms);
  const pt = atoms.map((id) => doc.atoms.get(id)!).find((a) => a.multi)!;
  expect(pt.ringOf).toHaveLength(6);
  expect(pt.ringOf!.every((id) => mine.has(id))).toBe(true);
  const crossed = [...doc.bonds.values()].find((b) => mine.has(b.a1) && b.crossing)!.crossing!;
  expect(crossed).toHaveLength(1);
  const over = doc.bonds.get(crossed[0])!;
  expect(mine.has(over.a1) && mine.has(over.a2)).toBe(true);
}
/** A drawing with things in it already, so a copy's numbers differ from the stored ones. */
function busy(): Doc {
  const doc = new Doc();
  ed(doc, () => { let last = 0; for (let i = 0; i < 9; i++) { const a = doc.addAtom(500 + 14 * i, 500, 6).id; if (last) doc.addBond(last, a, 1); last = a; } });
  return doc;
}

const data = (paths: EnergyPath[], more: Partial<EnergyData> = {}): EnergyData => ({
  ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: false, barrier: false, w: 300, h: 180, paths, ...more,
});
const path = (name: string, color: string, gs: (number | null)[]): EnergyPath => ({ name, color, points: gs.map((g, i) => ({ label: g === null ? '' : `S${i}`, g })) });
function drawn(d: EnergyData) {
  const doc = new Doc(), m = plainMeasure(doc);
  const parts = ed(doc, () => drawEnergy(doc, m, d, { x: 100, y: 100 }));
  const caps = parts.captions.map((id) => doc.captions.get(id)!);
  const label = (s: string) => caps.filter((c) => plainText(c.runs).startsWith(s));
  return { doc, m, parts, caps, label, box: (c: Caption) => m.captionBox(c), doubles: parts.arrows.map((id) => doc.arrows.get(id)!).filter((r) => r.headStyle === 'full' && r.tailStyle === 'full') };
}
const over = (a: Rect, b: Rect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

describe('a structure placed in an energy diagram or a diagram item', () => {
  it('ties a variable attachment to the copy of its ring, and a crossing bond to the copies', () => {
    const doc = busy();
    const made = ed(doc, () => placeContents(doc, variableRing(), 50, 60));
    copiedWhole(doc, made.atoms);
    // moving an atom that was there before leaves the attachment point where it is
    const pt = made.atoms.map((id) => doc.atoms.get(id)!).find((a) => a.multi)!, x = pt.x, y = pt.y;
    ed(doc, () => { for (const id of [...doc.atoms.keys()].slice(0, 6)) if (!made.atoms.includes(id)) doc.moveAtoms([id], 40, 40); });
    expect(doc.atoms.get(pt.id)!.x).toBeCloseTo(x, 6);
    expect(doc.atoms.get(pt.id)!.y).toBeCloseTo(y, 6);
  });

  it('and so does a copy of a generic structure\'s variant, and a drawing merged in', () => {
    const from = new Doc();
    from.restoreContents(variableRing());
    for (const copy of [(doc: Doc) => copyVariant(doc, from, 50, 60), (doc: Doc) => [...mergeDrawing(doc, from, (p) => ({ x: p.x + 50, y: p.y + 60 })).a.values()]]) {
      const doc = busy();
      copiedWhole(doc, ed(doc, () => copy(doc)));
    }
  });

  it('drops a ring of which fewer than three atoms were kept', () => {
    const c = variableRing();
    const pt = c.atoms.find((a) => a.multi)!;
    pt.ringOf = [pt.multi![0], pt.multi![1], 9001, 9002];
    const doc = busy();
    const made = ed(doc, () => placeContents(doc, c, 0, 0));
    expect(made.atoms.map((id) => doc.atoms.get(id)!).find((a) => a.multi)!.ringOf).toBeUndefined();
  });

  it('keeps its racemic groups apart from those of the other structures, and the same when drawn again', () => {
    const racemate = (): Contents => {
      const doc = new Doc();
      ed(doc, () => { const a = doc.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }).id; doc.addBond(a, doc.addAtom(14, 0, 9).id, 1, 'wedge'); });
      return contents(doc);
    };
    const doc = new Doc(), m = plainMeasure(doc);
    const d = data([{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: racemate() }, { label: 'B', g: -5, drawn: racemate() }] }]);
    const groups = () => [...doc.atoms.values()].flatMap((a) => (a.enhStereo ? [`${a.enhStereo.type}${a.enhStereo.group}`] : [])).sort();
    const id = ed(doc, () => putEnergy(doc, m, d, { x: 0, y: 0 }));
    expect(groups()).toEqual(['and1', 'and2']);
    for (let i = 0; i < 2; i++) ed(doc, () => putEnergy(doc, m, doc.shapes.get(id)!.energy!, { x: 0, y: 0 }, id));
    expect(groups()).toEqual(['and1', 'and2']);
  });
});

describe('the overall change of two pathways', () => {
  const free = (d: EnergyData, n: number) => {
    const { label, box, doubles } = drawn(d);
    const labels = label('ΔG = ').map(box);
    expect(labels).toHaveLength(n);
    expect(doubles).toHaveLength(n);
    labels.forEach((p, i) => labels.slice(i + 1).forEach((q) => expect(over(p, q)).toBe(false)));
    for (const p of labels) for (const r of doubles) expect(over(p, { x1: r.tail.x - 0.5, x2: r.tail.x + 0.5, y1: Math.min(r.tail.y, r.head.y), y2: Math.max(r.tail.y, r.head.y) })).toBe(false);
  };

  it('draws the second arrow clear of the first one\'s label', () => {
    free(data([path('a', '#c00000', [0, 20, -10]), path('b', '#0000c0', [0, 12, -12])], { overall: true }), 2);
    free(data([path('a', '#c00000', [0, 20, -10]), path('b', '#0000c0', [0, 12, -12]), path('c', '#008000', [2, 9, -14])], { overall: true, style: 'curve' }), 3);
  });
  it('and where the arrows were put by hand', () => {
    for (const overallX of [-0.1, 0.02, 0.5, 1.2]) free(data([path('a', '#c00000', [0, 20, -10]), path('b', '#0000c0', [0, 12, -12])], { overall: true, overallX }), 2);
  });
  it('keeps the first label off the second pathway\'s dashed line', () => {
    // (the second pathway ends halfway up the first one's arrow, at the height its label usually has)
    const { doc, parts, label, box } = drawn(data([path('a', '#c00000', [0, 20, -20]), path('b', '#0000c0', [0, 12, -10])], { overall: true }));
    const first = box(label('ΔG = −20.0')[0]);
    const lines = parts.shapes.map((id) => doc.shapes.get(id)!).filter((s) => s.kind === 'line' && s.y1 === s.y2 && s.color === '#0000c0' && s.dashed);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(over(first, { x1: Math.min(l.x1, l.x2), x2: Math.max(l.x1, l.x2), y1: l.y1 - 0.1, y2: l.y1 + 0.1 })).toBe(false);
  });
  it('goes on to the left, clear of the levels, where the arrows were put left of the first species', () => {
    for (const overallX of [-0.3, -0.1, 0.02]) {
      const { doubles, parts, doc } = drawn(data([path('a', '#c00000', [0, 20, -10]), path('b', '#0000c0', [0, 12, -12]), path('c', '#008000', [2, 9, -14])], { overall: true, overallX }));
      const left = Math.min(...parts.shapes.map((id) => doc.shapes.get(id)!).filter((l) => l.bold).map((l) => Math.min(l.x1, l.x2)));
      expect(doubles).toHaveLength(3);
      for (const r of doubles) expect(r.tail.x).toBeLessThan(left);
    }
  });
  it('has no label struck by a dashed line, another label or an arrow, whatever the energies', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let run = 0; run < 400; run++) {
      const n = 1 + rnd(5), overallX = [undefined, undefined, -0.3, -0.05, 0.4, 0.75, 1.2][rnd(7)];
      const paths = Array.from({ length: n }, (_, i) => path(`p${i}`, ['#000000', '#c00000', '#0000c0', '#008000', '#777777'][i], [rnd(4) ? rnd(30) / 10 : null, rnd(300) / 10, rnd(200) / 10 - 10, rnd(4) ? -rnd(200) / 10 : null]));
      const d = data(paths, { overall: true, style: rnd(2) ? 'levels' : 'curve', ...(overallX !== undefined ? { overallX } : {}) });
      const { doc, parts, label, box, doubles } = drawn(d);
      const labels = label('ΔG = ').map(box), said = JSON.stringify({ run, overallX, style: d.style, g: paths.map((p) => p.points.map((q) => q.g)) });
      // (the dashed lines to the arrows end 0.3 bond lengths past one)
      const L = doc.style.bondLength;
      const leaders = parts.shapes.map((id) => doc.shapes.get(id)!).filter((s) => s.dashed && s.y1 === s.y2 && doubles.some((r) => Math.abs(Math.abs(s.x2 - r.tail.x) - 0.3 * L) < 1e-6 && (Math.abs(s.y1 - r.tail.y) < 1e-6 || Math.abs(s.y1 - r.head.y) < 1e-6)));
      labels.forEach((p, i) => labels.slice(i + 1).forEach((q) => expect(over(p, q), said).toBe(false)));
      for (const p of labels) {
        for (const r of doubles) expect(over(p, { x1: r.tail.x - 0.1, x2: r.tail.x + 0.1, y1: Math.min(r.tail.y, r.head.y), y2: Math.max(r.tail.y, r.head.y) }), said).toBe(false);
        // (a small change's own lines reach 0.05 bond lengths into its label's edge)
        for (const s of leaders) expect(over({ ...p, x1: p.x1 + 0.06 * L, x2: p.x2 - 0.06 * L }, { x1: Math.min(s.x1, s.x2), x2: Math.max(s.x1, s.x2), y1: s.y1 - 0.1, y2: s.y1 + 0.1 }), said).toBe(false);
      }
    }
  });
  it('is one black arrow when both have the same ends', () => {
    const preset = ENERGY_PRESETS.find((p) => p.id === 'catalysed')!;
    const { label, doubles } = drawn({ ...data([]), ...preset.data, overall: true } as EnergyData);
    expect(label('ΔG = ')).toHaveLength(1);
    expect(doubles).toHaveLength(1);
    expect(doubles[0].color ?? '#000000').toBe('#000000');
  });
});

describe('Box Width and Line Spacing on a picked text box', () => {
  const measure = (s: string) => s.length * 6;
  const box = { runs: [{ text: 'some words' }], justify: 'left' as const, wrap: 90, lineHeight: 14 };
  it('clears the width the lines wrap to', () => {
    expect(formatWhole(box, { kind: 'wrap', w: undefined }, {}, 12, measure).wrap).toBeUndefined();
  });
  it('sets line spacing in place of a fixed line height', () => {
    const r = formatWhole(box, { kind: 'line', v: 2 }, {}, 12, measure);
    expect(r.lineHeight).toBeUndefined();
    expect(r.lineSpacing).toBe(2);
    expect(r.wrap).toBe(90);
    // (and single spacing takes the fixed height away too)
    expect(formatWhole(box, { kind: 'line', v: 1 }, {}, 12, measure).lineHeight).toBeUndefined();
  });
  it('lets go of the old measured width when a box width is set', () => {
    expect(formatWhole({ runs: [{ text: 'some words' }], justify: 'center' as const, width: 70 }, { kind: 'wrap', w: 120 }, {}, 12, measure)).toMatchObject({ wrap: 120 });
    expect(formatWhole({ runs: [{ text: 'some words' }], justify: 'center' as const, width: 70 }, { kind: 'wrap', w: 120 }, {}, 12, measure).width).toBeUndefined();
  });
  it('keeps every other setting, and what isn\'t text formatting, under every command', () => {
    const t = { runs: [{ text: 'ab' }, { text: 'c', bold: true }], justify: 'center' as const, wrap: 90, lineHeight: 14, paras: [{ spaceAfter: 3 }], mine: 7 };
    for (const f of [{ kind: 'toggle', key: 'italic' }, { kind: 'grow', by: 1 }, { kind: 'style', patch: { color: '#ff0000' } }, { kind: 'case', mode: 'upper' }, { kind: 'clear' }, { kind: 'stereo' }, { kind: 'charges' }] as const) {
      expect(formatWhole(t, f, {}, 12, measure)).toMatchObject({ justify: 'center', wrap: 90, lineHeight: 14, paras: [{ spaceAfter: 3 }], mine: 7 });
    }
  });
  it('clears them on the canvas in one step to undo', () => {
    const doc = new Doc();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const editor = new Editor(doc, new Renderer(scene, overlay), host);
    const c = ed(doc, () => doc.addCaption({ x: 0, y: 0, ...box, chem: false }).id);
    editor.sel.captions.add(c);
    editor.formatText({ kind: 'wrap', w: undefined });
    expect(doc.captions.get(c)!.wrap).toBeUndefined();
    editor.formatText({ kind: 'line', v: 1.5 });
    expect(doc.captions.get(c)!).toMatchObject({ lineSpacing: 1.5 });
    expect(doc.captions.get(c)!.lineHeight).toBeUndefined();
    doc.undo();
    expect(doc.captions.get(c)!.lineHeight).toBe(14);
    doc.undo();
    expect(doc.captions.get(c)!.wrap).toBe(90);
  });
});

describe('a double bond in a ring whose two atoms each have a substituent', () => {
  it('has its second line inside the ring, whichever way round the atoms are listed', () => {
    const at = [...hexagon(1.4), ...hexagon(2.9)];
    for (const turned of [false, true]) {
      const atoms = at.map((p) => ({ el: 'C', x: p.x, y: p.y, z: 0 }));
      const ring = [0, 1, 2, 3, 4, 5].flatMap((i) => {
        const j = (i + 1) % 6, swap = turned !== (i % 4 === 0);
        return [{ i: swap ? j : i, j: swap ? i : j, order: i % 2 ? 1 : 2, d: 1.4, partial: false }, { i, j: i + 6, order: 1, d: 1.5, partial: false }];
      });
      const doc = new Doc();
      const out = ed(doc, () => drawSkeleton(doc, plainMeasure(doc), atoms, ring as never, at.map((p) => [p.x, p.y]), { x1: 0, y1: 0, x2: 200, y2: 200 }, 14.4, false));
      const mid = (s: Shape) => Math.hypot((s.x1 + s.x2) / 2 - 100, (s.y1 + s.y2) / 2 - 100);
      const len = (s: Shape) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      const lines = out.shapes.map((id) => doc.shapes.get(id)!);
      const full = Math.max(...lines.map(len));
      const inner = lines.filter((s) => len(s) < 0.9 * full);
      const sides = lines.filter((s) => len(s) >= 0.9 * full);
      expect(inner).toHaveLength(3);
      // (the ring's own sides are the six lines nearest its middle)
      const side = Math.min(...sides.map(mid));
      for (const s of inner) expect(mid(s)).toBeLessThan(side);
    }
  });
});

describe('the double bonds of a long chain', () => {
  it('are drawn without going through every bond for each atom', () => {
    // (every double bond of an all-trans chain has as many neighbors on each side, so each is looked for in a ring)
    const n = 200, atoms = Array.from({ length: n }, (_, i) => ({ el: 'C', x: i * 1.2, y: (i % 2) * 0.7, z: 0 }));
    let read = 0;
    const chain = atoms.slice(1).map((_, i) => ({ j: i + 1, order: i % 2 ? 1 : 2, d: 1.4, partial: false, get i() { read++; return i; } }));
    const doc = new Doc();
    ed(doc, () => drawSkeleton(doc, plainMeasure(doc), atoms, chain as never, atoms.map((p) => [p.x, p.y]), { x1: 0, y1: 0, x2: 900, y2: 200 }, 14.4, false));
    expect(read).toBeLessThan(1_000_000);
  });
});

describe('an energy that rounds to zero', () => {
  it('has no minus sign on a torsion chart either', () => {
    const group = (label: string, angle: number) => ({ label, angle, size: 1, atom: angle });
    const doc = new Doc();
    const d = {
      profile: { a0: 2, a: [1.5, 0, 1.5], b: [0, 0, 0], shift: 0, min: 0 }, extrema: [{ phi: 0, energy: 5, kind: 'max' }, { phi: 180, energy: -0.04, kind: 'min' }, { phi: 270, energy: -0.06, kind: 'min' }],
      front: [group('CH3', 0), group('H', 120), group('H', 240)], back: [group('CH3', 180), group('H', 300), group('H', 60)],
      phi0: 180, unit: 'kcal/mol', insets: 'all', names: 'none', barriers: true, barrierColor: '#1a56db', digits: 1, w: 374, h: 115, method: '', look: structuredClone(NEWMAN_LOOK), sawhorse: false, layout: 'rows',
    } as unknown as TorsionData;
    const parts = ed(doc, () => drawTorsion(doc, plainMeasure(doc), d, { x: 100, y: 200 }));
    const said = parts.captions.map((id) => plainText(doc.captions.get(id)!.runs)).join('|');
    expect(said).toContain('0.0');
    expect(said).not.toMatch(/[−-]0\.0/);
    expect(said).toContain('−0.1');
  });
  it('is written without a minus sign', () => {
    const { caps } = drawn(data([path('', '#000000', [0, 5, -0.04])], { overall: true, brackets: [{ path: 0, from: 0, to: 2 }] }));
    const texts = caps.map((c) => plainText(c.runs));
    expect(texts.some((t) => t.includes('0.0'))).toBe(true);
    expect(texts.filter((t) => /[−-]0\.0$/.test(t))).toEqual([]);
    expect(drawn(data([path('', '#000000', [0, 5, -0.06])])).caps.map((c) => plainText(c.runs))).toContain('−0.1');
  });
});

describe('the level of theory line', () => {
  it('goes under a structure drawn below the lowest level', () => {
    const ring = new Doc();
    ed(ring, () => { const ids = hexagon().map((p) => ring.addAtom(p.x, p.y, 6).id); ids.forEach((a, i) => ring.addBond(a, ids[(i + 1) % 6], 1)); });
    const { doc, parts, label, box } = drawn(data([{ name: '', color: '#000000', points: [{ label: 'A', g: -10, drawn: contents(ring) }, { label: 'B', g: 0 }] }], { place: 'below', theory: 'Example/basis' }));
    const low = Math.max(...parts.atoms!.map((id) => doc.atoms.get(id)!.y));
    expect(box(label('Example/basis')[0]).y1).toBeGreaterThan(low);
  });
});

describe('Closed and Smooth on a turned or flipped freeform', () => {
  it('keep its corners where they are on the page', () => {
    const corners = [{ x: 0, y: 0 }, { x: 90, y: 10 }, { x: 20, y: 60 }];
    const shown = (s: Shape): Vec[] => {
      const f = freeformPoints(s)!, c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
      return freeformAnchors(f.pts, f.closed).map((p) => turnAbout({ x: s.flipH ? 2 * c.x - p.x : p.x, y: s.flipV ? 2 * c.y - p.y : p.y }, c, s.rot ?? 0));
    };
    for (const look of [{}, { flipH: true }, { flipV: true }, { rot: 90 }, { rot: 37, flipH: true }, { rot: -120, flipH: true, flipV: true }]) {
      let s = { ...freeformShape(straightThrough(corners, false), false, look), id: 1 } as Shape;
      const was = shown(s);
      for (const change of [{ smooth: true }, { closed: true }, { smooth: false }, { closed: false }]) {
        s = { ...s, ...reshapeFreeform(s, change) } as Shape;
        shown(s).forEach((p, i) => { expect(p.x).toBeCloseTo(was[i].x, 1); expect(p.y).toBeCloseTo(was[i].y, 1); });
      }
    }
  });
});

describe('text with character spacing', () => {
  const measure = (s: string, size: number) => arialWidth(s, size);
  // a mathematical alpha (two UTF-16 units), an e with a combining accent, a family emoji joined with joiners, a flag
  const FAMILY = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', FLAG = '\u{1F1EF}\u{1F1F5}';
  const TEXT = `a\u{1D6FC}e\u0301${FAMILY}${FLAG}b`;
  const WHOLE = ['a', '\u{1D6FC}', 'e\u0301', FAMILY, FLAG, 'b'];
  const put = (runs: TextRun[]) => {
    const lay = layoutText({ runs, paras: [], justify: 'left' }, 12, measure);
    const seen: { t: string; x: number }[] = [];
    const ctx = new Proxy<Record<string, unknown>>({ fillText: (t: string, x: number) => seen.push({ t, x }) }, { get: (o, k: string) => o[k] ?? (() => {}), set: (o, k: string, v) => { o[k] = v; return true; } });
    drawLayout(ctx as never, lay, 0, 0);
    return { lay, seen };
  };
  it('draws emoji, math letters and accented letters whole, each once', () => {
    expect(put([{ text: TEXT, spacing: 3 }]).seen.map((s) => s.t)).toEqual(WHOLE);
  });
  it('spaces each of them once, with the caret and clicks where they are drawn', () => {
    const { lay, seen } = put([{ text: TEXT, spacing: 3 }]);
    expect(lay.lines[0].width).toBeCloseTo(arialWidth(TEXT, 12) + 3 * WHOLE.length, 6);
    let at = 0;
    WHOLE.forEach((w, i) => {
      expect(caretPos(lay, at).x).toBeCloseTo(seen[i].x, 6);
      expect(offsetAt(lay, seen[i].x + 0.01, lay.lines[0].y)).toBe(at);
      at += w.length;
    });
  });
  it('puts one emphasis mark over each of them', () => {
    const arcs: number[] = [];
    const lay = layoutText({ runs: [{ text: TEXT, spacing: 3 }], paras: [], justify: 'left' }, 12, measure);
    for (const g of lay.lines[0].pieces) g.look = { em: 'dot' } as never;
    const ctx = new Proxy<Record<string, unknown>>({ arc: (x: number) => arcs.push(x) }, { get: (o, k: string) => o[k] ?? (() => {}), set: (o, k: string, v) => { o[k] = v; return true; } });
    drawLayout(ctx as never, lay, 0, 0);
    expect(arcs).toHaveLength(WHOLE.length);
  });
  it('is split into whole characters once for a draw and once for a click, however long it is', () => {
    const spy = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    try {
      const { lay } = put([{ text: '\u0394G\u2021 = \u22121 '.repeat(100), spacing: 2 }]);
      const n = spy.mock.calls.length;
      offsetAt(lay, 400, lay.lines[0].y);
      caretPos(lay, 200);
      expect(n).toBeLessThan(700);
      expect(spy.mock.calls.length - n).toBeLessThan(5);
    } finally { spy.mockRestore(); }
  });
  it('is the same in an exported picture', () => {
    const doc = new Doc();
    ed(doc, () => doc.addCaption({ x: 0, y: 0, runs: [{ text: TEXT, spacing: 3 }], justify: 'left', chem: false }));
    expect(recordPicture(doc)!.items.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toEqual(WHOLE);
  });
});

describe('structures of an SI scheme', () => {
  const box = (c: Contents) => ({ contents: c, label: [{ text: '1' }], yieldText: '' });
  it('have racemic groups of their own', () => {
    const racemate = (): Contents => {
      const doc = new Doc();
      ed(doc, () => { const a = doc.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }).id; doc.addBond(a, doc.addAtom(14, 0, 9, { enhStereo: { type: 'and', group: 1 } }).id, 1, 'wedge'); });
      return contents(doc);
    };
    const s = drawScheme([box(racemate())], [{ top: [], bottom: [], products: [box(racemate())], topStructures: [racemate()] }], SCHEME_DEFAULTS, 500)!;
    const groups = s.contents.atoms.flatMap((a) => (a.enhStereo ? [a.enhStereo.group] : []));
    expect(groups).toHaveLength(6);
    // (three structures, each with one group of two atoms)
    expect(new Set(groups).size).toBe(3);
  });
  it('tie a variable attachment to their own ring', () => {
    const s = drawScheme([box(variableRing())], [{ top: [], bottom: [], products: [box(variableRing())] }], SCHEME_DEFAULTS, 500)!;
    const doc = new Doc();
    doc.restoreContents(s.contents);
    const half = [...doc.atoms.keys()];
    copiedWhole(doc, half.slice(0, half.length / 2));
    copiedWhole(doc, half.slice(half.length / 2));
  });
});
