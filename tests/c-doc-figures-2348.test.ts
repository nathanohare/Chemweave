// @vitest-environment jsdom
//
// Documents: figures flipped, hidden, carried over and selected in the Selection Pane.
import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { DocFile, figures } from '../src/document/doc-file';
import { recordPages } from '../src/document/doc-paint';
import { flippedAsDrawn, flippedContents } from '../src/document/shown-figure';
import { Doc } from '../src/model';
import type { Item } from '../src/render/vector';

/** Ethylamine and its number, 1, under it. */
const amine = () => {
  const d = new Doc();
  d.edit('draw', () => {
    const a = d.addAtom(0, 0), b = d.addAtom(12, -7), n = d.addAtom(24, 0, 7, { label: 'NH2' });
    d.addBond(a.id, b.id);
    d.addBond(b.id, n.id);
    d.addCaption({ x: 12, y: 20, justify: 'center', runs: [{ text: 'amine 1' }] });
  });
  return d.contents();
};
const place = { mid: { x: 0, y: 0 } };
const page = (o: object): Item[] => {
  const t: DocText = { ...newDocument(), runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents: amine(), ...o } as DocObject } };
  const lay = new DocFile(t).layout(), at = lay.objects[0];
  place.mid = { x: at.x + at.w / 2, y: at.y + at.h / 2 };
  return recordPages(t, lay, (c, s) => figures.record(c, s).pic)[0].items;
};
type Text = Extract<Item, { kind: 'text' }>;
const words = (items: Item[]) => items.filter((x): x is Text => x.kind === 'text');
/** The label's letters and digits as read from the left. */
const label = (items: Item[]) => words(items).filter((x) => /^[NH2]+$/.test(x.text)).sort((a, b) => a.x - b.x).map((x) => x.text).join('');

describe('A structure flipped one way (Arrange > Rotate), on the page and in a PDF', () => {
  // IUPAC Recommendations 2008 for graphical representation of structures, GR-2.1.2: a label is written with the bonded atom at the bond, H2N- on the left
  for (const flip of [{ flipH: true }, { flipV: true }]) it(`has its label the right way round: ${Object.keys(flip)[0]}`, () => {
    const plain = page({}), got = page(flip);
    expect(label(plain)).toBe('NH2');
    expect(['NH2', 'H2N']).toContain(label(got));
    expect(words(got).every((x) => !x.angle)).toBe(true);
    // (its bonds where the flip puts them: the carbon at the end of the chain across the middle of its place)
    const end = (items: Item[], most: boolean, k: 'x' | 'y') => { const v = items.flatMap((x) => (x.kind === 'path' ? x.segs.flatMap((s) => (s.k === 'Z' ? [] : [s[k]])) : [])); return most ? Math.max(...v) : Math.min(...v); };
    const k = 'flipH' in flip ? 'x' : 'y', most = k === 'x', { mid } = place;
    expect(end(plain, !most, k) + end(got, most, k)).toBeCloseTo(2 * mid[k], 0);
  });
  it('has text in another font where the flip puts it, its last letter first across', () => {
    // (measured in its own font: no canvas here gives Arial's widths, so a font twice as wide is stood in)
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown }, was = proto.getContext;
    proto.getContext = () => ({ font: '', measureText: (s: string) => ({ width: s.length * 12 }) });
    try {
      const d = new Doc();
      d.edit('draw', () => { const a = d.addAtom(0, 0), b = d.addAtom(12, -7); d.addBond(a.id, b.id); d.addCaption({ x: 30, y: 0, justify: 'left', runs: [{ text: 'stirred', font: 'Courier New' }] }); });
      const o = { kind: 'drawing', contents: d.contents(), flipH: true } as Extract<DocObject, { kind: 'drawing' }>, { drawingStyle } = newDocument();
      const box = (c: typeof o.contents) => { const b = figures.record(c, drawingStyle).pic!.box; return b.x2 - b.x1; };
      expect(box(flippedAsDrawn(o, drawingStyle, () => ({ x: 0, y: 0, w: 1, h: 1 }))!.contents)).toBeCloseTo(box(o.contents), 0);
    } finally { proto.getContext = was; }
  });
  it('keeps its size when its picture grows after it was first drawn, as when R/S labels come in', () => {
    const o = { kind: 'drawing', contents: amine(), flipH: true } as Extract<DocObject, { kind: 'drawing' }>, { drawingStyle } = newDocument();
    const wide = (w: number) => flippedAsDrawn(o, drawingStyle, () => ({ x: 0, y: 0, w, h: 20 }))!;
    const first = wide(30);
    expect(wide(40).frame.w).toBe(40);
    expect(wide(40).contents).toBe(first.contents);
    // (the labels are waited for with the drawing that is drawn)
    expect(flippedContents(o, drawingStyle)).toBe(first.contents);
    expect(flippedContents({ ...o, flipV: true }, drawingStyle)).toBeNull();
  });
});
