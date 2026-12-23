// @vitest-environment jsdom
//
// Exported pictures, redrawn structures, two-arrow steps and opened objects, beside
// a-export-951.test.ts. Each test fails without its fix. The photos and drawings are made here; a
// canvas and a decoder stand in for the browser's.
import { inflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { svgPng } from '../src/cli/png';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { mapAtoms } from '../src/morph/atom-map';
import { buildSteps, planOf, savedMorph } from '../src/morph/clip';
import { itemsToEmfWithPictures } from '../src/render/emf';
import { imagePixels } from '../src/render/images';
import { recordPicture } from '../src/render/picture';
import { Renderer, withMeasure } from '../src/render/renderer';
import { itemBounds, type ImageItem, type Item } from '../src/render/vector';
import { newChartBox } from '../src/sheet/chart-box';
import type { SheetObject } from '../src/sheet/sheet-objects';
import { arialWidth } from '../src/text-metrics';
import { keepMorph, type AnimateHooks } from '../src/ui/animate-dialog';
import { cropSheetPictures } from '../src/ui/sheet-print';
import { WATCH_EVERY_MS, WATCH_FOR_MS, watchObjectFile } from '../src/ui/watch-object-file';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const STALE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAAB';
type Path = Extract<Item, { kind: 'path' }>;
const paths = (items: Item[]) => items.filter((i): i is Path => i.kind === 'path');
const points = (p: Path) => p.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' ? [{ x: s.x, y: s.y }] : []));

// ---- rounded corners
function roundChart(round: number, more: Partial<Shape> = {}): Doc {
  const doc = new Doc();
  doc.edit('Insert', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 200, src: STALE, px: { w: 600, h: 400 }, look: { round }, chart: newChartBox('column', 300, 200), ...more } as never); });
  return doc;
}

describe('a chart with rounded corners in an exported picture', () => {
  it('stays shapes and text, nothing of it past the corners', () => {
    const round = 0.05, r = round * 200;
    const items = recordPicture(roundChart(round))!.items;
    expect(items.some((i) => i.kind === 'image')).toBe(false);
    expect(items.some((i) => i.kind === 'text')).toBe(true);
    expect(paths(items).length).toBeGreaterThan(3);
    for (const p of paths(items)) for (const { x, y } of points(p)) {
      expect(x).toBeGreaterThan(-0.01); expect(x).toBeLessThan(300.01);
      expect(y).toBeGreaterThan(-0.01); expect(y).toBeLessThan(200.01);
      // (past the corner's middle both ways, a point is on the round of it or inside)
      const dx = Math.max(r - x, x - (300 - r), 0), dy = Math.max(r - y, y - (200 - r), 0);
      if (dx && dy) expect(Math.hypot(dx, dy)).toBeLessThan(r + 0.1);
    }
  });

  it('still covers its whole box between the corners', () => {
    const white = itemBounds(paths(recordPicture(roundChart(0.05))!.items).filter((p) => p.fill))!;
    expect(white.x1).toBeCloseTo(0, 1);
    expect(white.x2).toBeCloseTo(300, 1);
    expect(white.y1).toBeCloseTo(0, 1);
    expect(white.y2).toBeCloseTo(200, 1);
  });
});

describe('an equation with rounded corners in an exported picture', () => {
  it('stays shapes and text', () => {
    const doc = new Doc();
    doc.edit('Insert', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 200, y2: 100, src: STALE, px: { w: 10, h: 10 }, look: { round: 0.05 }, math: { tex: 'E=mc^2', size: 12 } } as never); });
    const items = recordPicture(doc)!.items;
    expect(items.some((i) => i.kind === 'image')).toBe(false);
    expect(items.some((i) => i.kind === 'text')).toBe(true);
  });
});

/** The decoded photo's size; its red counts the photo's own columns (in 1/250ths of its width) and it is opaque. */
const photo = { w: 8000, h: 6000 };
class FakeImage {
  onload: (() => void) | null = null;
  naturalWidth = photo.w;
  naturalHeight = photo.h;
  set src(_: string) { queueMicrotask(() => this.onload?.()); }
}
class FakeCanvas {
  width = 0;
  height = 0;
  private from = { x: 0, w: photo.w };
  getContext() {
    return {
      drawImage: (_img: unknown, ...n: number[]) => { if (n.length === 8) this.from = { x: n[0], w: n[2] }; },
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4).fill(255);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[(y * w + x) * 4] = ((this.from.x + ((x + 0.5) / w) * this.from.w) / photo.w) * 250;
        return { data };
      },
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: () => {},
    };
  }
  toDataURL(type: string) { return `data:${type};base64,${`JPEG${this.width}x${this.height}`.padEnd(200, 'A')}`; }
}
function standIn() {
  vi.stubGlobal('Image', FakeImage);
  const make = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => (tag === 'canvas' ? new FakeCanvas() : make(tag))) as never);
}

/** A tenth of the photo each way, from its middle: 800 × 600 of its own pixels. */
const tenth = { l: 0.5, t: 0.5, r: 0.4, b: 0.4 };
const pic = (mime: string, crop: ImageItem['crop'], w = 200, h = 150): ImageItem => ({ kind: 'image', x: 0, y: 0, w, h, src: `data:${mime};base64,AAAA`, crop } as ImageItem);
describe('a small crop of a photo of more than 16 million pixels', () => {
  beforeEach(standIn);
  it('keeps the photo\'s own resolution in an EMF', async () => {
    // (200 points at 288 dots an inch, within the 300 an EMF's pictures are kept to: every pixel, 3 bytes or more each)
    const emf = await itemsToEmfWithPictures([pic('image/png', tenth)], { x1: 0, y1: 0, x2: 200, y2: 150 }, imagePixels);
    expect(emf.length).toBeGreaterThan(800 * 600 * 3);
  });

  it('keeps it in a printed sheet when it is cut to a shape too', async () => {
    const o = { id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 200, h: 150, src: 'data:image/png;base64,AAAA', crop: tenth, clip: 'ellipse' } as unknown as SheetObject;
    const cut = await cropSheetPictures([o], imagePixels);
    expect(cut.missed).toBe(0);
    // (width and height at bytes 16 and 20, PNG specification 11.2.2)
    const v = new DataView(Uint8Array.from(atob(cut.objects[0].src!.split(',')[1].slice(0, 64)), (c) => c.charCodeAt(0)).buffer);
    expect([v.getUint32(16), v.getUint32(20)]).toEqual([800, 600]);
  });
});

/** The pixels of an 8-bit RGBA PNG (PNG specification, 9.2: each row starts with its filter). */
const pngPixels = (png: Uint8Array) => {
  const v = new DataView(png.slice().buffer);
  const w = v.getUint32(16), h = v.getUint32(20);
  expect([png[24], png[25]]).toEqual([8, 6]);
  const idat: Uint8Array[] = [];
  for (let at = 8; at < png.length;) {
    const n = v.getUint32(at);
    if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + n));
    at += n + 12;
  }
  const raw = inflateSync(Buffer.concat(idat)), row = w * 4 + 1, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let i = 0; i < w * 4; i++) {
    const a = i >= 4 ? out[y * w * 4 + i - 4] : 0, b = y ? out[(y - 1) * w * 4 + i] : 0, c = i >= 4 && y ? out[(y - 1) * w * 4 + i - 4] : 0;
    const f = raw[y * row], p = a + b - c;
    const near = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
    out[y * w * 4 + i] = raw[y * row + 1 + i] + [0, a, b, (a + b) >> 1, near][f];
  }
  return (x: number, y: number) => [...out.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
};

describe('Command line ▸ a very tall, thin SVG picture', () => {
  it('is made no taller than its box', async () => {
    const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#336699"/></svg>`;
    // (width and height at bytes 16 and 20, PNG specification 11.2.2; one pixel wide it would be 1000 and 16000 high)
    for (const h of [1000, 30000]) {
      const v = new DataView((await svgPng(svg(1, h), 50, 70)).slice().buffer);
      expect([v.getUint32(16), v.getUint32(20)]).toEqual([1, 70]);
    }
  }, 60000);
  it('is made, and so is a very wide one, when its thin side would be under half a pixel', async () => {
    const svg = (w: number, h: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#336699"/></svg>`;
    // (so tall that at the longest side a picture can have, 16,000 pixels, it is under half a pixel wide: pressed to its box, or to that side when only a width is asked for)
    for (const h of [32001, 40000, 1e6, 1e9]) {
      const v = new DataView((await svgPng(svg(1, h), 50, 70)).slice().buffer);
      expect([v.getUint32(16), v.getUint32(20)], String(h)).toEqual([1, 70]);
      const free = new DataView((await svgPng(svg(1, h), 50)).slice().buffer);
      expect(free.getUint32(16), String(h)).toBe(1);
      expect(free.getUint32(20), String(h)).toBeGreaterThan(15000);
      expect(free.getUint32(20), String(h)).toBeLessThanOrEqual(16000);
    }
    // (and one as wide: its box is 50 by 1)
    for (const w of [1000, 40000, 1e6, 1e9]) {
      const v = new DataView((await svgPng(svg(w, 1), 50, 70)).slice().buffer);
      expect([v.getUint32(16), v.getUint32(20)], String(w)).toEqual([50, 1]);
    }
    // (what is in it is still drawn: a file with a prolog, and a blue top half over a red one)
    const halves = `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY c "#0000ff">]><svg xmlns="http://www.w3.org/2000/svg" width="1" height="50000" viewBox="0 0 2 100000"><rect width="2" height="50000" fill="&c;"/><rect y="50000" width="2" height="50000" fill="#ff0000"/></svg>`;
    const px = pngPixels(await svgPng(halves, 50, 70));
    expect(px(0, 5)).toEqual([0, 0, 255, 255]);
    expect(px(0, 64)).toEqual([255, 0, 0, 255]);
  }, 60000);
});

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);
const renderer = () => new Renderer(noCanvas, noCanvas);

/** Atoms in a zigzag row from x0 (`dir` 1 to the right, -1 to the left), bonded in turn with the bond orders given. */
const chainOf = (doc: Doc, x0: number, dir: number, zs: number[], orders: number[] = []) => {
  const L = doc.style.bondLength;
  const ids = zs.map((z, i) => doc.addAtom(x0 + dir * i * L * 0.87, i % 2 ? -L / 2 : 0, z).id);
  for (let i = 1; i < ids.length; i++) doc.addBond(ids[i - 1], ids[i], orders[i - 1] ?? 1);
  return ids;
};
const sign = (doc: Doc, x: number) => {
  doc.addShape({ kind: 'line', x1: x, y1: -6, x2: x + 10, y2: -6 } as never);
  doc.addShape({ kind: 'line', x1: x, y1: -2, x2: x + 10, y2: -2 } as never);
};
const arrowAt = (doc: Doc, x1: number) =>
  doc.addArrow({ tail: { x: x1, y: -5 }, head: { x: x1 + 65, y: -5 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as never);
const set = (ids: number[]) => [...ids].sort((a, b) => a - b);

// Methylamine and ethanal give N-ethylidenemethylamine (CH3CH=NCH3) and water, the textbook imine
// formation (Clayden, Organic Chemistry, 2nd ed., ch. 11), with the ethanal drawn twice.
function imine() {
  const doc = new Doc();
  let amine: number[] = [], ald: number[] = [], copy: number[] = [], prod: number[] = [];
  doc.edit('Draw', () => {
    amine = chainOf(doc, 0, 1, [6, 7]);
    doc.addCaption({ x: 22, y: 4, runs: [{ text: '+' }], justify: 'left' });
    ald = chainOf(doc, 36, 1, [6, 6, 8], [1, 2]);
    sign(doc, 72);
    copy = chainOf(doc, 118, -1, [6, 6, 8], [1, 2]);
    arrowAt(doc, 131);
    prod = chainOf(doc, 211, 1, [6, 6, 7, 6], [1, 2, 1]);
  });
  return { doc, amine, ald, copy, prod };
}

describe('Animate Reaction: A + B = B′ → P', () => {
  it('turns only the redrawn structure, the other starting material beside it throughout', arial(() => {
    const { doc, amine, ald, copy, prod } = imine();
    const plan = planOf(doc);
    expect(plan.kinds).toEqual(['turn', 'morph']);
    expect(plan.groups.map(set)).toEqual([set([...amine, ...ald]), set([...amine, ...copy]), set(prod)]);
    const [turn] = buildSteps(doc, plan, renderer());
    expect(turn.error).toBeFalsy();
    // methylamine stays itself, and each atom of the ethanal becomes its own copy
    for (const id of amine) expect(turn.map.nmap.get(String(id))).toBe(String(id));
    expect(ald.map((id) => turn.map.nmap.get(String(id)))).toEqual(copy.map(String));
  }));

  it('keeps the pairing chosen for the turn on the redrawn structure, not on the one beside it', arial(() => {
    const { doc, amine, ald, copy } = imine();
    const plan = planOf(doc);
    const pairs: [number, number][] = [[ald[0], copy[0]], [amine[0], amine[0]]];
    keepMorph({ doc: () => doc } as unknown as AnimateHooks, plan, 0, { pairs });
    expect(amine.some((id) => doc.atoms.get(id)!.turnMorph)).toBe(false);
    expect(savedMorph(doc, plan, 0)?.pairs).toEqual([[ald[0], copy[0]]]);
  }));
});

describe('Animate Reaction: A → P = P′', () => {
  /** Ethanol to ethanal (as below), an ethanal drawn again past an equals sign: after the product, or before the ethanol. */
  const row = (before: boolean) => {
    const doc = new Doc();
    let start: number[] = [], prod: number[] = [], copy: number[] = [];
    doc.edit('Draw', () => {
      start = chainOf(doc, 0, 1, [6, 6, 8]);
      arrowAt(doc, 40);
      prod = chainOf(doc, 120, 1, [6, 6, 8], [1, 2]);
      if (!before) { sign(doc, 156); copy = chainOf(doc, 202, -1, [6, 6, 8], [1, 2]); }
    });
    return { doc, start, prod, copy };
  };
  it('turns the product into its second drawing after the reaction', arial(() => {
    const { doc, start, prod, copy } = row(false);
    const plan = planOf(doc);
    expect(plan.kinds).toEqual(['morph', 'turn']);
    expect(plan.groups.map(set)).toEqual([set(start), set(prod), set(copy)]);
    const turn = buildSteps(doc, plan, renderer())[1];
    expect(turn.error).toBeFalsy();
    expect(prod.map((id) => turn.map.nmap.get(String(id)))).toEqual(copy.map(String));
  }));

  it('takes no structure from before the arrow\'s head as the product drawn again', arial(() => {
    // (the product below the arrow's middle, wide enough that what an equals sign joins to its left is under the tail)
    const doc = new Doc();
    let start: number[] = [], prod: number[] = [], left: number[] = [];
    doc.edit('Draw', () => {
      start = chainOf(doc, 0, 1, [6, 6, 8]);
      const r = arrowAt(doc, 40);
      prod = chainOf(doc, 120, 1, [6, 6, 8], [1, 2]);
      left = chainOf(doc, 40, 1, [6, 6, 8], [1, 2]);
      for (const id of [...prod, ...left]) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { y: a.y + 60 }); }
      doc.addShape({ kind: 'line', x1: 85, y1: 54, x2: 95, y2: 54 } as never);
      doc.addShape({ kind: 'line', x1: 85, y1: 58, x2: 95, y2: 58 } as never);
      const ref = (ids: number[]) => `a${Math.min(...ids)}`;
      doc.updateArrow(r.id, { step: { reactants: [ref(start)], products: [ref(prod)], above: [], below: [], manual: true } });
    });
    expect(planOf(doc).groups.map(set)).toEqual([set(start), set(prod)]);
  }));
});

describe('Map Atoms', () => {
  // Ethanol to ethanal, the textbook primary-alcohol oxidation, and on to ethanoic acid (Clayden, Organic Chemistry, 2nd ed., ch. 23)
  it('keeps the numbers through a product redrawn before the next step', arial(() => {
    const doc = new Doc();
    let start: number[] = [], copy: number[] = [], acid: number[] = [];
    doc.edit('Draw', () => {
      start = chainOf(doc, 0, 1, [6, 6, 8]);
      arrowAt(doc, 40);
      chainOf(doc, 120, 1, [6, 6, 8], [1, 2]);
      sign(doc, 156);
      copy = chainOf(doc, 202, -1, [6, 6, 8], [1, 2]);
      arrowAt(doc, 215);
      acid = chainOf(doc, 295, 1, [6, 6, 8], [1, 2]);
      const o = doc.addAtom(295 + 0.87 * doc.style.bondLength, -1.5 * doc.style.bondLength, 8).id;
      doc.addBond(acid[1], o);
    });
    const m = mapAtoms(doc, renderer());
    expect(m.steps).toBe(2);
    expect(copy.map((id) => m.numbers.get(id))).toEqual(start.map((id) => m.numbers.get(id)));
    expect(m.numbers.get(acid[0])).toBe(m.numbers.get(start[0]));
  }));
});

/** Three ethanes in a row with an arrow after each of the first two, one ChemDraw step naming both arrows. */
const twoArrowStep = (more = '') => {
  const eth = (f: number, x: number) => `<fragment id="${f}"><n id="${f + 1}" p="${x} 100"/><n id="${f + 2}" p="${x + 14.4} 100"/><b id="${f + 3}" B="${f + 1}" E="${f + 2}"/></fragment>`;
  const arrow = (id: number, x: number) => `<arrow id="${id}" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="${x + 50} 100 0" Tail3D="${x} 100 0"/>`;
  return `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1">${eth(10, 0)}${eth(20, 100)}${eth(30, 200)}${arrow(60, 30)}${arrow(61, 130)}`
    + `<scheme id="70"><step id="71" ReactionStepReactants="10" ReactionStepProducts="30" ReactionStepArrows="60 61"/>${more}</scheme></page></CDXML>`;
};
const stepsOf = (xml: string) => [...new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('step')]
  .map((s) => ({ id: s.getAttribute('id'), arrows: s.getAttribute('ReactionStepArrows'), from: s.getAttribute('ReactionStepReactants'), to: s.getAttribute('ReactionStepProducts') }));
const inOrder = (d: Doc): Arrow[] => [...d.arrows.values()].sort((p, q) => p.tail.x - q.tail.x);


describe('a ChemDraw step that names two arrows', () => {
  it('leaves an arrow with a step of its own that step', () => {
    const own = readCdxml(twoArrowStep('<step id="72" ReactionStepReactants="20" ReactionStepProducts="30" ReactionStepArrows="61"/>')).doc;
    const [p, q] = inOrder(own);
    expect(p.step!.products).toEqual(q.step!.products);
    expect(q.step!.reactants).not.toEqual(p.step!.reactants);
  });

  it('keeps both arrows when one is bent, in a file with an older copy of each arrow', () => {
    // (ChemDraw keeps a line graphic of each arrow for old versions, and its steps name that one)
    const older = (id: number, by: number, x: number) => `<graphic id="${id}" SupersededBy="${by}" BoundingBox="${x + 50} 100 ${x} 100" GraphicType="Line" ArrowType="FullHead" HeadSize="1000"/>`;
    const file = twoArrowStep().replace('<scheme', `${older(80, 60, 30)}${older(81, 61, 130)}<scheme`).replace('"60 61"', '"80 81"');
    for (const which of [[0], [1], [0, 1]]) {
      const d = readCdxml(file).doc;
      expect(inOrder(d).filter((a) => a.step)).toHaveLength(2);
      d.edit('Bend', () => { for (const i of which) { const a = inOrder(d)[i]; d.updateArrow(a.id, { bez: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: -0.3 }] }); } });
      const again = readCdxml(writeCdxml(d)).doc;
      expect(stepsOf(writeCdxml(d))).toHaveLength(1);
      expect(inOrder(again).map((a) => a.step?.reactants.length), String(which)).toEqual([1, 1]);
    }
  });
});

describe('the electron count of an acyl on a metal, its CO a label', () => {
  const acetyl = (label: string) => {
    const d = new Doc();
    let pt = 0;
    d.edit('a', () => { pt = d.addAtom(0, 0, 78).id; const o = d.addAtom(20, 0, label[0] === 'C' ? 6 : 8, { label }).id; d.addBond(pt, o, 1); d.addBond(o, d.addAtom(34, 0).id, 1); });
    return { d, pt };
  };
  it('has it as an X ligand, however its CO is written', () => {
    // (the covalent bond classification: J. Organomet. Chem. 1995, 500, 127)
    for (const { d, pt } of [acetyl('CO'), acetyl('OC')]) expect(countElectrons(d, pt).map((c) => c.ligands.map((l) => [l.l, l.x]))).toEqual([[[0, 1]]]);
  });
});

describe('the watch of an opened object file', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const watch = (st: { alive: boolean }) => {
    const gone = vi.fn();
    watchObjectFile({ stamp: async () => 's1', read: async () => new Uint8Array([1]), changed: () => undefined, alive: () => st.alive, gone } as Parameters<typeof watchObjectFile>[0], 's1');
    return gone;
  };

  it('says once that its document is gone, so its temporary copy can go', async () => {
    const st = { alive: true };
    const gone = watch(st);
    await vi.advanceTimersByTimeAsync(3 * WATCH_EVERY_MS);
    expect(gone).not.toHaveBeenCalled();
    st.alive = false;
    await vi.advanceTimersByTimeAsync(5 * WATCH_EVERY_MS);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('says so for a document closed after a working day too', async () => {
    const st = { alive: true };
    const gone = watch(st);
    vi.setSystemTime(Date.now() + WATCH_FOR_MS + 1000);
    await vi.advanceTimersByTimeAsync(2 * WATCH_EVERY_MS);
    st.alive = false;
    await vi.advanceTimersByTimeAsync(2 * WATCH_EVERY_MS);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it('is what removes the copy the app made, as is a failure to open it', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('async function openObjectFile(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body).toContain("invoke('ole_object_folder_remove', { dir })");
    expect(body).toContain('gone: discard');
    expect(body.slice(body.lastIndexOf('catch (e)'))).toMatch(/^catch \(e\) \{\s*discard\(\);/);
  });
});
