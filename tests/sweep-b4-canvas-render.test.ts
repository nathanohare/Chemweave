// @vitest-environment jsdom
//
// Rendering fixes: Triple ▸ Bold draws a bold middle line.
import { describe, it, expect } from 'vitest';
import { Doc, type Bond } from '../src/model';
import { recordPicture } from '../src/render/picture';
import { radialBands } from '../src/render/fills';
import { crossingGapsCached } from '../src/chem/crossing';
import { Renderer, withMeasure } from '../src/render/renderer';
import { ACS_1996 } from '../src/style';
import type { Seg } from '../src/render/vector';

function oneBond(order: number, display: Bond['display']): Doc {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  doc.bulk(() => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(20, 0);
    doc.addBond(a.id, b.id, order, display);
  });
  return doc;
}
const items = (doc: Doc) => recordPicture(doc)!.items.filter((i) => i.kind === 'path') as { segs: Seg[]; fill?: string; stroke?: { width: number } }[];
/** Strokes as wide as the bold width (ACS 1996: 2 pt), each one line long (a move and a line). */
const boldLines = (doc: Doc) => items(doc).filter((p) => p.stroke && Math.abs(p.stroke.width - ACS_1996.boldWidth) < 1e-9 && p.segs.length === 2).length;

describe('a bold triple bond', () => {
  it('draws its middle line bold, unlike the plain one', () => {
    expect(boldLines(oneBond(3, 'solid'))).toBe(0);
    expect(boldLines(oneBond(3, 'bold'))).toBe(1);
  });
});

describe('an atom-map number in a bold face with a bold map look', () => {
  // (the canvas ignores a font with "bold" twice and keeps the font it had)
  const fontsUsed = (face: number | undefined) => {
    const doc = new Doc();
    doc.style = { ...ACS_1996, mapLook: 'custom', mapBox: { fill: '#fbdcc2', pattern: 'none', patternColor: '#c96a2b', border: '#000000', borderWidth: 0.6, text: '#000000', bold: true, shadow: false, rounded: false } };
    let a!: ReturnType<Doc['addAtom']>;
    doc.bulk(() => {
      a = doc.addAtom(0, 0);
      doc.updateAtom(a.id, { mapNo: 3, atomNumber: '3', showNumber: true, numberLabel: { dx: 8, dy: -8, size: 8, ...(face ? { face } : {}) } });
    });
    const fonts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 }) : k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => { t[k as string] = v; if (k === 'font') fonts.push(String(v)); return true; },
    }) as unknown as CanvasRenderingContext2D;
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const r = new Renderer(noCanvas, noCanvas) as unknown as { drawAtomNumber(c: CanvasRenderingContext2D, d: Doc, a: unknown, f: string): string };
    withMeasure((t, size, _f, style) => t.length * size * (style.includes('bold') ? 0.7 : 0.5), () => r.drawAtomNumber(ctx, doc, doc.atoms.get(a.id), ''));
    return fonts;
  };
  it('writes bold once', () => {
    expect(fontsUsed(1).every((f) => !/bold\s+bold/.test(f) && /\bbold\b/.test(f))).toBe(true);
    expect(fontsUsed(1)).toHaveLength(1);
  });
  it('still makes a plain-face number bold', () => {
    expect(fontsUsed(undefined)[0]).toMatch(/^bold \d/);
  });
});

describe('crossing gaps of a hapto bond drawn to each atom', () => {
  // a line drawn for one atom of the ring is a bond of its own (a made-up one, with a negative id) for the gaps; its gaps
  // follow the atoms it runs between when they move
  it('follow the ring atom when it moves away from the crossing bond', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let spoke!: Bond, metal = 0, ring = 0;
    doc.edit('draw', () => {
      metal = doc.addAtom(100, 200).id;
      ring = doc.addAtom(80, 100).id;
      const p = doc.addAtom(60, 150), q = doc.addAtom(110, 150);
      doc.addBond(p.id, q.id);
      const real = doc.addBond(metal, doc.addAtom(100, 100).id);
      spoke = { ...real, id: -(real.id * 64 + 1), a1: metal, a2: ring, order: 1 };
    });
    const gaps = () => crossingGapsCached(doc, spoke, 1);
    expect(gaps().length).toBe(1);
    // (kept between changes: a repaint asks again for every bond)
    expect(gaps()).toBe(gaps());
    doc.edit('move', () => doc.moveAtoms([ring], 100, 0));
    expect(gaps()).toEqual([]);
  });
});

describe('a radial gradient drawn as bands (pictures and copies)', () => {
  const square = [[{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]];
  const area = (poly: { x: number; y: number }[]) => Math.abs(poly.reduce((t, u, i) => { const v = poly[(i + 1) % poly.length]; return t + u.x * v.y - v.x * u.y; }, 0)) / 2;
  const signed = (poly: { x: number; y: number }[]) => poly.reduce((t, u, i) => { const v = poly[(i + 1) % poly.length]; return t + u.x * v.y - v.x * u.y; }, 0);

  it('as rings, covers each spot once (so a translucent fill is the same all over)', () => {
    const bands = radialBands(square, '#ff0000', '#0000ff', 8, true);
    expect(bands.some((b) => b.hole)).toBe(true);
    expect(bands.reduce((t, b) => t + area(b.poly) - (b.hole ? area(b.hole) : 0), 0)).toBeCloseTo(100 * 100, 3);
    // the hole runs the other way round, so a nonzero fill leaves it empty
    for (const b of bands) if (b.hole) expect(signed(b.hole) * signed(b.poly)).toBeLessThan(0);
  });

  it('piled up (the default, for an opaque fill) covers the middle once for every band', () => {
    const bands = radialBands(square, '#ff0000', '#0000ff', 8);
    expect(bands.some((b) => b.hole)).toBe(false);
    expect(bands.reduce((t, b) => t + area(b.poly), 0)).toBeGreaterThan(2 * 100 * 100);
  });
});

describe('a translucent radial gradient in a picture', () => {
  const fills = (transparency?: number) => {
    const doc = new Doc();
    doc.edit('Box', () => { doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 60, y2: 40, filled: true, fill: 'gradient', gradRadial: true, fillColor: '#ff0000', fill2: '#0000ff', ...(transparency ? { transparency } : {}) }); });
    return (recordPicture(doc)!.items.filter((i) => i.kind === 'path' && i.fill) as { segs: Seg[] }[]);
  };
  it('is drawn as rings (a band with a hole cut in it), not nested ellipses', () => {
    const rings = fills(0.5).filter((p) => p.segs.filter((g) => g.k === 'M').length === 2);
    expect(rings.length).toBeGreaterThan(10);
  });
  it('stays nested when opaque', () => {
    expect(fills().filter((p) => p.segs.filter((g) => g.k === 'M').length === 2)).toEqual([]);
  });
});

describe('dropping tiles for a huge changed rectangle', () => {
  type Inner = { tiles: Map<string, { tx: number; ty: number; canvas: object; patch: null }>; tileDpr: number; tileScale: number; dropTiles(doc: Doc, rects: { x1: number; y1: number; x2: number; y2: number }[]): void };
  it('looks at the tiles kept, not at every place a tile could be', () => {
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const r = new Renderer(noCanvas, noCanvas) as unknown as Inner;
    r.tileDpr = 1; r.tileScale = 1;
    for (const [tx, ty] of [[0, 0], [1, 0], [0, 1]]) r.tiles.set(`${tx},${ty}`, { tx, ty, canvas: {}, patch: null });
    const far = { tx: 9, ty: 9 };
    r.tiles.set(`${far.tx},${far.ty}`, { ...far, canvas: {}, patch: null });
    const t0 = Date.now();
    // a rectangle two million units wide and tall round the origin
    r.dropTiles(new Doc(), [{ x1: -1e6, y1: -1e6, x2: 1e6, y2: 1e6 }]);
    expect(Date.now() - t0).toBeLessThan(1500);
    // every tile was inside it: all are painted again
    expect(r.tiles.size).toBe(0);
  });
  it('leaves a tile outside the rectangle alone', () => {
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const r = new Renderer(noCanvas, noCanvas) as unknown as Inner;
    r.tileDpr = 1; r.tileScale = 1;
    r.tiles.set('0,0', { tx: 0, ty: 0, canvas: {}, patch: null });
    r.tiles.set('50,50', { tx: 50, ty: 50, canvas: {}, patch: null });
    r.dropTiles(new Doc(), [{ x1: -1e6, y1: -1e6, x2: 100, y2: 100 }]);
    expect(r.tiles.has('0,0')).toBe(false);
    expect(r.tiles.has('50,50')).toBe(true);
  });
});

describe('crossing gaps of a hapto spoke when another bond comes to cross it', () => {
  it('appear after the bond is drawn', () => {
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    let spoke!: Bond, far = 0;
    doc.edit('draw', () => {
      const metal = doc.addAtom(100, 200).id, ring = doc.addAtom(80, 100).id;
      const p = doc.addAtom(300, 150), q = doc.addAtom(350, 150);
      far = q.id;
      doc.addBond(p.id, q.id);
      const real = doc.addBond(metal, doc.addAtom(100, 100).id);
      spoke = { ...real, id: -(real.id * 64 + 1), a1: metal, a2: ring, order: 1 };
    });
    expect(crossingGapsCached(doc, spoke, 1)).toEqual([]);
    // the far bond's end is dragged across the spoke
    doc.edit('move', () => doc.moveAtoms([far], -270, 0));
    expect(crossingGapsCached(doc, spoke, 1).length).toBe(1);
  });
});

describe('the box round a bold atom-map number', () => {
  it('is as wide as the bold number, not the plain one', () => {
    // (the same text, measured wider in bold here: 0.7 against 0.5 of the size)
    const plain = bold(undefined, false), own = bold(1, false), look = bold(undefined, true);
    expect(own).toBeGreaterThan(plain);
    expect(look).toBeGreaterThan(plain);
  });
  function bold(face: number | undefined, boldLook: boolean): number {
    const doc = new Doc();
    doc.style = { ...ACS_1996, mapLook: 'custom', mapBox: { fill: '#fbdcc2', pattern: 'none', patternColor: '#c96a2b', border: '#000000', borderWidth: 0.6, text: '#000000', bold: boldLook, shadow: false, rounded: true } };
    let a!: ReturnType<Doc['addAtom']>;
    doc.bulk(() => {
      a = doc.addAtom(0, 0);
      doc.updateAtom(a.id, { mapNo: 3, atomNumber: '3', showNumber: true, numberLabel: { dx: 8, dy: -8, size: 8, ...(face ? { face } : {}) } });
    });
    let width = 0;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k) => (k === 'roundRect' ? (_x: number, _y: number, w: number) => { width = w; } : k in t ? t[k as string] : () => undefined),
      set: (t, k, v) => { t[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const r = new Renderer(noCanvas, noCanvas) as unknown as { drawAtomNumber(c: CanvasRenderingContext2D, d: Doc, a: unknown, f: string): string };
    withMeasure((t, size, _f, style) => t.length * size * (style.includes('bold') ? 0.7 : 0.5), () => r.drawAtomNumber(ctx, doc, doc.atoms.get(a.id), ''));
    return width;
  }
});

describe('a bold triple bond in a morph frame scene', () => {
  const widthOf = async (order: number, display: Bond['display']) => {
    const { sceneOf } = await import('../src/morph/scene');
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const ids: number[] = [];
    doc.bulk(() => {
      const a = doc.addAtom(0, 0), b = doc.addAtom(20, 0);
      doc.addBond(a.id, b.id, order, display);
      ids.push(a.id, b.id);
    });
    const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    const sc = sceneOf(doc, ids, new Renderer(noCanvas, noCanvas));
    return [...sc.bonds.values()][0].w;
  };
  it('is as wide as a bold bond; a plain one is the line width', async () => {
    expect(await widthOf(3, 'bold')).toBe(ACS_1996.boldWidth);
    expect(await widthOf(3, 'solid')).toBe(ACS_1996.lineWidth);
  });
});
