// @vitest-environment jsdom
//
// Arrange for floating figures in documents: Position, Rotate and Flip, Bring Forward and Send
// Backward, Group, and the Selection Pane's hidden figures and names, saved in Word files.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { newDocument, paraFromStyle, type DocObject, type DocText, type Float } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { grouped, groupOf, objectName, positioned, restacked, stackOrder, turned, ungrouped } from '../src/document/arrange';
import { documentMeasure } from '../src/text/font-measure';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import type { TextRun } from '../src/model';

const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const deps: DocxDeps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const look = { font: 'Calibri', size: 11 };

function picture(float?: Float): DocObject {
  return { kind: 'picture', src: PNG, w: 100, h: 50, px: { w: 1, h: 1 }, ...(float ? { float } : {}) };
}

/** A paragraph with three floating pictures (ids 1, 2, 3). */
function threeDoc(): DocText {
  const d = newDocument();
  const runs: TextRun[] = [{ ...look, obj: 1, text: '￼' }, { ...look, obj: 2, text: '￼' }, { ...look, obj: 3, text: '￼' }, { ...look, text: 'Some text round the pictures.' }];
  const fl = (x: number): Float => ({ wrap: 'square', x, y: 0 });
  return { ...d, runs, paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: picture(fl(0)), 2: picture(fl(50)), 3: picture(fl(100)) } };
}

describe('Position', () => {
  it('puts a figure at one of nine places inside the margins, text round it', () => {
    const page = newDocument().page;
    const fl = positioned(undefined, 'bottom-right', { w: 100, h: 50 }, page);
    expect(fl).toMatchObject({ wrap: 'square', xFrom: 'margin', yFrom: 'margin' });
    expect(fl.x).toBeCloseTo(page.w - page.left - page.right - 100);
    expect(fl.y).toBeCloseTo(page.h - page.top - page.bottom - 50);
    expect(positioned({ wrap: 'topBottom', x: 3, y: 4 }, 'top-center', { w: 100, h: 50 }, page).wrap).toBe('topBottom');
    // placed there on the page
    const t = threeDoc();
    t.objects[1] = picture(fl);
    const lay = layouter().layout(t);
    const o = lay.objects.find((x) => x.id === 1)!;
    expect(o.x + o.w).toBeCloseTo(lay.pages[0].x + page.w - page.right, 0);
  });
});

describe('Rotate and flip', () => {
  it('turns a quarter at a time and flips, and saves and reads it in Word', async () => {
    let p = picture({ wrap: 'front', x: 0, y: 0 }) as Extract<DocObject, { kind: 'picture' }>;
    p = turned(p, 'left');
    expect(p.rot).toBe(270);
    p = turned(turned(p, 'right'), 'flipH');
    expect(p.rot).toBeUndefined();
    expect(p.flipH).toBe(true);
    p = turned(p, 33);
    const t = threeDoc();
    t.objects[2] = p;
    const bytes = await writeDocx(t, deps);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('<a:xfrm rot="1980000" flipH="1">');
    const { doc } = await readDocx(bytes);
    const back = Object.values(doc.objects).filter((o) => o.kind === 'picture');
    expect(back.map((o) => o.kind === 'picture' && [o.rot, o.flipH])).toContainEqual([33, true]);
    // drawn turned in a PDF
    const pages = recordPages(t, layouter().layout(t), () => null);
    expect(pages[0].items.find((i) => i.kind === 'image' && i.rot === 33)).toMatchObject({ flipH: true });
  });

  it('turns an icon from Insert > Icons (a drawing), names it in the Selection Pane, and keeps the turn in Word (laptop bench)', async () => {
    const shape = { id: 1, kind: 'geo', geo: 'icon:atom', x1: 0, y1: 0, x2: 40, y2: 40 };
    const icon = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [shape] }, float: { wrap: 'front', x: 0, y: 0 } } as unknown as Extract<DocObject, { kind: 'drawing' }>;
    const t = threeDoc();
    t.objects[2] = turned(icon, 'right');
    expect(objectName(t, 2)).toBe('Icon 2');
    expect(objectName({ objects: { 2: { ...icon, contents: { ...icon.contents, shapes: [{ ...shape, geo: 'rect' }] } } as DocObject } }, 2)).toBe('Shape 2');
    const pngDeps: DocxDeps = { async picture() { return { png: new Uint8Array([137, 80, 78, 71]), w: 40, h: 40 }; }, async svgToPng() { return new Uint8Array(); } };
    const bytes = await writeDocx(t, pngDeps);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toContain('<a:xfrm rot="5400000">');
    const { doc } = await readDocx(bytes);
    expect(Object.values(doc.objects).find((o) => o.kind === 'drawing')).toMatchObject({ rot: 90 });
    // drawn turned in a PDF: a line across the figure's top turns a quarter right about its middle
    const line = { kind: 'path' as const, segs: [{ k: 'M' as const, x: 0, y: 0 }, { k: 'L' as const, x: 40, y: 0 }], stroke: { color: '#000', width: 1, cap: 'butt' as const, join: 'miter' as const } };
    const lay = layouter().layout(t);
    const o = lay.objects.find((x) => x.id === 2)!;
    const pages = recordPages(t, lay, () => ({ items: [line], box: { x1: 0, y1: 0, x2: 40, y2: 40 } }) as never);
    const segs = (pages[0].items.find((i) => i.kind === 'path' && i.segs.length === 2) as { segs: { x: number; y: number }[] }).segs;
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    // (dx, dy) from the middle goes to (−dy, dx)
    const near = (p: { x: number; y: number }, x: number, y: number) => { expect(p.x).toBeCloseTo(x); expect(p.y).toBeCloseTo(y); };
    near(segs[0], cx + o.h / 2, cy - o.w / 2);
    near(segs[1], cx + o.h / 2, cy + o.w / 2);
  });
});

describe('order, groups and the Selection Pane', () => {
  it('brings forward and sends backward, and keeps the order in Word', async () => {
    let t = threeDoc();
    expect(stackOrder(t)).toEqual([1, 2, 3]);
    t = restacked(t, 1, 'front');
    expect(stackOrder(t)).toEqual([2, 3, 1]);
    t = restacked(t, 3, 'backward');
    expect(stackOrder(t)).toEqual([3, 2, 1]);
    // drawn in that order
    expect(layouter().layout(t).objects.map((o) => o.id)).toEqual([3, 2, 1]);
    const { doc } = await readDocx(await writeDocx(t, deps));
    expect(stackOrder(doc).map((id) => Object.keys(doc.objects).indexOf(String(id)))).toEqual([2, 1, 0]);
  });

  it('groups figures, which then move together, and ungroups them', () => {
    let t = grouped(threeDoc(), [1, 3]);
    expect(groupOf(t, 1)).toEqual([1, 3]);
    expect(groupOf(t, 2)).toEqual([2]);
    t = grouped(t, [2, 3]);
    expect(groupOf(t, 2)).toEqual([1, 2, 3]);
    t = ungrouped(t, 1);
    expect(groupOf(t, 1)).toEqual([1]);
  });

  it('hides figures from the page, names them, and keeps both in Word', async () => {
    let t = grouped(threeDoc(), [1, 2]);
    t.objects[2] = { ...t.objects[2], float: { ...(t.objects[2] as { float: Float }).float, hidden: true, name: 'TLC plate' } } as DocObject;
    expect(objectName(t, 2)).toBe('TLC plate');
    expect(objectName(t, 3)).toBe('Picture 3');
    const lay = layouter().layout(t);
    expect(lay.objects.map((o) => o.id)).not.toContain(2);
    const bytes = await writeDocx(t, deps);
    expect(strFromU8(unzipSync(bytes)['word/document.xml'])).toMatch(/<(?:wp:docPr|pic:cNvPr) [^>]*hidden="1"/);
    const { doc } = await readDocx(bytes);
    const floats = Object.values(doc.objects).map((o) => (o as { float?: Float }).float).filter(Boolean) as Float[];
    expect(floats.find((f) => f.hidden)).toMatchObject({ name: 'TLC plate' });
    expect(floats.filter((f) => f.group !== undefined)).toHaveLength(2);
  });

  it("puts a figure's Selection Pane name on wp:docPr for Word's Selection Pane, and still reads it back as ours (laptop bench)", async () => {
    const shape = { id: 1, kind: 'geo', geo: 'icon:flask', x1: 0, y1: 0, x2: 40, y2: 40 };
    const t = threeDoc();
    t.objects[2] = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [shape] }, float: { wrap: 'front', x: 0, y: 0, name: 'Flask "flipped" & co' }, flipH: true } as unknown as DocObject;
    t.objects[3] = { ...t.objects[3], float: { ...(t.objects[3] as { float: Float }).float, name: 'TLC plate' } } as DocObject;
    const pngDeps: DocxDeps = { async picture() { return { png: new Uint8Array([137, 80, 78, 71]), w: 40, h: 40 }; }, async svgToPng() { return new Uint8Array(); } };
    const bytes = await writeDocx(t, pngDeps);
    const docXml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(docXml).toMatch(/<wp:docPr id="\d+" name="Flask &quot;flipped&quot; &amp; co"/);
    expect(docXml).toMatch(/<wp:docPr id="\d+" name="TLC plate"/);
    const { doc } = await readDocx(bytes);
    const icon = Object.values(doc.objects).find((o) => o.kind === 'drawing') as Extract<DocObject, { kind: 'drawing' }>;
    expect(icon.contents.shapes[0]).toMatchObject({ geo: 'icon:flask' });
    expect(icon).toMatchObject({ flipH: true, float: { name: 'Flask "flipped" & co' } });
    // renamed again in Word: Word's name wins, and it is still ours
    const files = unzipSync(bytes);
    files['word/document.xml'] = new Uint8Array(strToU8(docXml.replace('name="TLC plate"', 'name="Spot test"')));
    const again = await readDocx(new Uint8Array(zipSync(files)));
    const names = Object.values(again.doc.objects).map((o) => (o as { float?: Float }).float?.name).filter(Boolean);
    expect(names).toEqual(expect.arrayContaining(['Spot test', 'Flask "flipped" & co']));
  });
});

describe('the stack in a Word file (office sampler F-W-026)', () => {
  // (each picture told apart by where it is)
  const byX = (t: DocText) => stackOrder(t).map((id) => (t.objects[id] as { float: Float }).float.x);
  const heights = (bytes: Uint8Array) => [...strFromU8(unzipSync(bytes)['word/document.xml']).matchAll(/relativeHeight="(\d+)"/g)].map((m) => Number(m[1]));

  it('saves the figures front to back as they are drawn here, a new one with no place of its own among them too', async () => {
    let t = restacked(restacked(threeDoc(), 1, 'front'), 3, 'back');
    // a new picture, put first in the text, with no place in the stack of its own
    t = { ...t, runs: [{ ...look, obj: 4, text: '￼' }, ...t.runs], objects: { ...t.objects, 4: picture({ wrap: 'square', x: 150, y: 0 }) } };
    const before = byX(t);
    const once = await writeDocx(t, deps);
    const h = heights(once);
    expect(new Set(h).size).toBe(4);
    const back = (await readDocx(once)).doc;
    expect(byX(back)).toEqual(before);
    // and the same again
    expect(heights(await writeDocx(back, deps))).toEqual(h);
  });

  it('keeps the order of a group\'s members that Word gets one by one (in two paragraphs), each in its own place', async () => {
    const three = threeDoc();
    let t: DocText = { ...three, runs: [...three.runs, { ...look, text: '\n' }, { ...look, obj: 4, text: '￼' }], paras: [...three.paras, paraFromStyle(three.styles.Normal, {})], objects: { ...three.objects, 4: picture({ wrap: 'square', x: 150, y: 0 }) } };
    t = restacked(grouped(t, [2, 4]), 4, 'back');
    const before = byX(t);
    const once = await writeDocx(t, deps);
    expect(new Set(heights(once)).size).toBe(4);
    const back = (await readDocx(once)).doc;
    expect(byX(back)).toEqual(before);
    expect(heights(await writeDocx(back, deps))).toEqual(heights(once));
  });

  it('reads a stack in the order of the text back with no place of its own, so nothing is restacked by saving', async () => {
    const once = await writeDocx(threeDoc(), deps);
    const back = (await readDocx(once)).doc;
    expect(Object.values(back.objects).map((o) => (o as { float?: Float }).float?.z)).toEqual([undefined, undefined, undefined]);
  });
});

describe('Position and the side a figure\'s text wraps on (F-W-021)', () => {
  it('puts the text on the wider side again, as Position says', () => {
    const page = newDocument().page;
    expect(positioned({ wrap: 'square', side: 'left', x: 0, y: 0 }, 'top-left', { w: 100, h: 50 }, page).side).toBeUndefined();
  });
});
