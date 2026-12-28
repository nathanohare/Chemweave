// @vitest-environment jsdom
//
// What is hidden in PowerPoint's Selection Pane or Word's is not told in alt text written to the file.
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { boxOf } from '../src/objects';

(globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} };
window.requestAnimationFrame = () => 0;
// (a canvas that measures text: 5 px a character)
const noop = () => undefined;
const ctx2d: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const drawing: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()];
    if (!pts.length) return null;
    const b = boxOf(pts);
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', png: PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
  },
  async svgToPng() { return PNG; },
  chemdrawObjects: true,
};

/** A deck with one structure saved as a ChemDraw object, then made hidden and named as PowerPoint's Selection Pane would. */
async function hiddenObjectDeck(): Promise<Uint8Array> {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const L = doc.style.bondLength;
    const a = doc.addAtom(300, 300), b = doc.addAtom(300 + L, 300);
    doc.addBond(a.id, b.id);
  });
  const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, drawing);
  const files = unzipSync(bytes);
  const name = Object.keys(files).find((n) => /^ppt\/slides\/slide1\.xml$/.test(n))!;
  const xml = strFromU8(files[name]);
  // (without our own tags, as an object another program's file has: it comes back as a ChemDraw object to save as one)
  const next = xml.replace(/(<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="\d+") name="[^"]*"/, '$1 name="Reactant" hidden="1"')
    .replace(/(<p:graphicFrame>.*?)<p:nvPr><p:custDataLst>.*?<\/p:custDataLst><\/p:nvPr>/, '$1<p:nvPr/>');
  expect(next).not.toBe(xml);
  files[name] = strToU8(next);
  return zipSync(files);
}

const descrs = (xml: string): string[] => [...xml.matchAll(/<p:cNvPr [^>]*? descr="([^"]*)"/g)].map((m) => m[1]).filter(Boolean);

describe('a ChemDraw object hidden in the PowerPoint Selection Pane', () => {
  it.each([false, true])('is saved with no alt text made from its structure (edited: %s)', async (edited) => {
    const deck = readPptx(await hiddenObjectDeck());
    const doc = new Doc();
    doc.style = { ...deck.master.drawing };
    doc.restoreContents(deck.slides[0].contents);
    if (edited) doc.edit('Move', () => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: a.x + 20, y: a.y + 15 }); });
    const xml = strFromU8(unzipSync(await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing))['ppt/slides/slide1.xml']);
    expect(descrs(xml)).toEqual([]);
  });
});

describe('a shape hidden in the Selection Pane, on a slide with nothing else', () => {
  it('is saved with no alt text made from it', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 160, y2: 140, hidden: true, text: 'answer' } as never); });
    const xml = strFromU8(unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, drawing))['ppt/slides/slide1.xml']);
    expect(descrs(xml)).toEqual([]);
  });
});
