// @vitest-environment jsdom
//
// PowerPoint files batch (coordinators #952): a ChemDraw object hidden in PowerPoint's Selection
// Pane (hidden="1") with a name of its own keeps both after the structure is changed here and
// saved (it is drawn again, not kept as the file had it), and it is hidden in the slide view,
// with the same Show and Hide as other slide items. Files are built here in code.
import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Doc } from '../src/model';
import { defaultMaster } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { Renderer } from '../src/render/renderer';
import { boxOf } from '../src/objects';

(globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} rect() {} arc() {} };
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

const slideXml = async (deck: Awaited<ReturnType<typeof readPptx>>, doc: Doc): Promise<string> => {
  const bytes = await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing);
  return strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
};

function reopen(bytes: Uint8Array): { deck: ReturnType<typeof readPptx>; doc: Doc } {
  const deck = readPptx(bytes);
  const doc = new Doc();
  doc.style = { ...deck.master.drawing };
  doc.restoreContents(deck.slides[0].contents);
  return { deck, doc };
}

describe('a hidden, named ChemDraw object edited here (coordinators #952)', () => {
  it('keeps its Selection Pane name and hidden="1" when the structure was changed and saved', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    // the structure is changed: one atom moved, so the object is drawn again
    doc.edit('Move', () => { const a = [...doc.atoms.values()][0]; doc.updateAtom(a.id, { x: a.x + 20, y: a.y + 15 }); });
    const xml = await slideXml(deck, doc);
    const frame = xml.match(/<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr [^>]*>/)![0];
    expect(frame).toContain('name="Reactant"');
    expect(frame).toContain('hidden="1"');
    // and it reads back the same
    const again = readPptx(await writePptx({ size: deck.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: deck.oleKept, picKept: deck.picKept }, drawing));
    expect([...again.slides[0].contents.atoms].every((a) => a.ole?.hidden === true && a.ole?.name === 'Reactant')).toBe(true);
  });

  it('is saved shown after Show, and Undo brings the hidden back in one step', async () => {
    const { deck, doc } = reopen(await hiddenObjectDeck());
    const set = (hide: boolean) => doc.edit(hide ? 'Hide' : 'Show', () => {
      for (const a of [...doc.atoms.values()]) { const { hidden: _h, ...rest } = a.ole!; doc.updateAtom(a.id, { ole: hide ? { ...rest, hidden: true } : rest }); }
    });
    set(false);
    expect(await slideXml(deck, doc)).not.toMatch(/<p:cNvPr [^>]*hidden="1"/);
    doc.undo();
    expect([...doc.atoms.values()].every((a) => a.ole?.hidden)).toBe(true);
  });

  it('is not drawn in the slide view while hidden, and is drawn once shown', async () => {
    const { doc } = reopen(await hiddenObjectDeck());
    const painted = () => {
      let n = 0;
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'canvas' ? {} : (..._a: unknown[]) => { if (/^(stroke|fill|fillText|strokeText)$/.test(String(k))) n++; }), set: () => true }) as unknown as CanvasRenderingContext2D;
      new Renderer(document.createElement('canvas'), document.createElement('canvas')).drawDocument(ctx, doc);
      return n;
    };
    expect(painted()).toBe(0);
    doc.edit('Show', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { ole: { id: a.ole!.id, prog: a.ole!.prog } }); });
    expect(painted()).toBeGreaterThan(0);
  });
});
