// @vitest-environment jsdom
//
// Align Text (Top, Middle, Bottom) for the text boxes, placeholders and shapes of a slide: the
// text moves in its box, the box stays, one Undo takes it back, and PowerPoint files keep it. The
// files are made here, by this program, with a text box as PowerPoint writes one put in.
import { afterEach, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Caption } from '../src/model';
import { Deck, placeholderRect, textStyles } from '../src/deck/deck';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 })
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

let last: Editor | null = null;
afterEach(() => { last?.closeCaption(); if (last) last.paused = true; last = null; });

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.replaceChildren(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  last = ed;
  ed.setTool('select');
  return ed;
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const save = (d: Deck) => writePptx({ size: d.size, master: d.master, settings: d.settings, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
function open(bytes: Uint8Array): Deck {
  const got = readPptx(bytes);
  const d = new Deck(new Doc());
  d.load(got.slides.map((s) => d.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
  d.attach();
  return d;
}
const slideXml = (b: Uint8Array) => strFromU8(unzipSync(b)['ppt/slides/slide1.xml']);
const bodyPrOf = (b: Uint8Array, name: string) => new RegExp(`name="${name}".*?(<a:bodyPr[^>]*>)`, 's').exec(slideXml(b))?.[1] ?? '';
const xfrmOf = (b: Uint8Array, name: string) => new RegExp(`name="${name}".*?(<a:xfrm.*?</a:xfrm>)`, 's').exec(slideXml(b))?.[1] ?? '';

const deck = () => { const d = Deck.blank(new Doc()); d.attach(); return d; };
const setUp = <T>(doc: Doc, make: () => T): T => { let out!: T; doc.bulk(() => { out = make(); }); return out; };
const pick = (ed: Editor, ids: { captions?: number[]; shapes?: number[] }) => { ed.sel.captions = new Set(ids.captions); ed.sel.shapes = new Set(ids.shapes); };
const fixedBox = (doc: Doc, more: Partial<Caption> = {}) => setUp(doc, () => doc.addCaption({ x: 100, y: 120, runs: [{ text: 'Reflux', size: 20 }], justify: 'left', wrap: 200, boxH: 150, fit: 'fixed', ...more }));

/** A one-slide file with a 200 × 150 pt text box of PowerPoint's at (100, 100), its margins 10 and 5 pt. */
async function withPowerPointBox(rot = 0, anchor = 't'): Promise<Uint8Array> {
  const files = unzipSync(await save(deck()));
  files['ppt/slides/slide1.xml'] = strToU8(strFromU8(files['ppt/slides/slide1.xml']).replace('</p:spTree>',
    `<p:sp><p:nvSpPr><p:cNvPr id="77" name="Steps Box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${rot ? ` rot="${rot * 60000}"` : ''}><a:off x="1270000" y="1270000"/><a:ext cx="2540000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="127000" tIns="63500" rIns="127000" bIns="63500" rtlCol="0" anchor="${anchor}"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2000"/><a:t>Reflux</a:t></a:r></a:p></p:txBody></p:sp></p:spTree>`));
  return zipSync(files);
}
const theBox = (d: Deck) => [...d.docOf(0).captions.values()].find((c) => !c.ph)!;

describe('Align Text', () => {
  it('puts the text of a text box in the middle or at the bottom, the box where it was, in one Undo', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const { id } = fixedBox(doc);
    pick(ed, { captions: [id] });
    const box = ed.r.captionFrame(doc.captions.get(id)!), top = doc.captions.get(id)!.y;
    expect(ed.alignTextLook()).toEqual({ at: 'top' });
    expect(ed.setTextBox({ kind: 'align', at: 'middle' })).toBe(true);
    const middle = doc.captions.get(id)!.y;
    expect(ed.setTextBox({ kind: 'align', at: 'bottom' })).toBe(true);
    const bottom = doc.captions.get(id)!.y;
    expect(ed.alignTextLook()).toEqual({ at: 'bottom' });
    expect(middle).toBeGreaterThan(top + 40);
    // as far again from the middle to the bottom
    expect(bottom - middle).toBeCloseTo(middle - top, 5);
    const now = ed.r.captionFrame(doc.captions.get(id)!);
    // (within the room under the last line's letters)
    expect(Math.abs(now.y1 - box.y1)).toBeLessThan(3);
    expect(Math.abs(now.y2 - box.y2)).toBeLessThan(3);
    ed.setTextBox({ kind: 'align', at: 'top' });
    expect(doc.captions.get(id)!.y).toBeCloseTo(top, 5);
    doc.undo();
    expect(doc.captions.get(id)!.y).toBeCloseTo(bottom, 5);
    doc.undo();
    doc.undo();
    expect(doc.captions.get(id)!.inBox).toBeUndefined();
    expect(doc.captions.get(id)!.y).toBe(top);
  });

  it('keeps the text in the middle when more is typed, and when the box is turned', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const { id } = fixedBox(doc, { rot: 90 });
    pick(ed, { captions: [id] });
    ed.setTextBox({ kind: 'align', at: 'middle' });
    const one = doc.captions.get(id)!;
    // (turned a quarter clockwise, down its box is to the left on the slide)
    expect(one.y).toBeCloseTo(120, 5);
    expect(one.x).toBeLessThan(60);
    doc.edit('Edit Text', () => doc.updateCaption(id, { runs: [{ text: 'Reflux\nCool\nFilter', size: 20 }] }));
    expect(doc.captions.get(id)!.x).toBeGreaterThan(one.x + 15);
  });

  it('works on titles and shapes with the text boxes picked together, and leaves a box that grows with its text alone', () => {
    const d = deck(), doc = d.host, ed = editorOf(doc);
    const title = [...doc.captions.values()].find((c) => c.ph === 'title')!;
    const base = textStyles(d.master, d.slides[0].layout).title;
    const grows = setUp(doc, () => doc.addCaption({ x: 50, y: 400, runs: [{ text: 'As tall as its text', size: 14 }], justify: 'left' }));
    const shape = setUp(doc, () => doc.addShape({ kind: 'geo', geo: 'hexagon', x1: 400, y1: 300, x2: 500, y2: 380, text: { runs: [{ text: 'Mix' }] } } as Parameters<Doc['addShape']>[0]));
    const was = placeholderRect(title, base);
    pick(ed, { captions: [title.id, grows.id], shapes: [shape.id] });
    ed.setTextBox({ kind: 'align', at: 'bottom' });
    const now = doc.captions.get(title.id)!;
    expect(now.inBox?.anchor).toBe('b');
    for (const k of ['x1', 'y1', 'x2', 'y2'] as const) expect(placeholderRect(now, base)[k], k).toBeCloseTo(was[k], 5);
    expect(doc.shapes.get(shape.id)!.textValign).toBe('bottom');
    expect(doc.captions.get(grows.id)).toEqual(grows);
    doc.undo();
    expect(doc.captions.get(title.id)).toEqual(title);
    expect(doc.shapes.get(shape.id)!.textValign).toBeUndefined();
    pick(ed, { captions: [grows.id] });
    expect(ed.alignTextLook()).toEqual({ at: 'top', grows: true });
  });

  it('comes back from a saved PowerPoint file, for a text box, a title and a shape', async () => {
    const d = deck(), doc = d.host, ed = editorOf(doc);
    const title = [...doc.captions.values()].find((c) => c.ph === 'title')!;
    doc.edit('Type', () => doc.updateCaption(title.id, { runs: [{ text: 'Esterification' }] }));
    const box = fixedBox(doc, { name: 'Steps Box' });
    pick(ed, { captions: [title.id, box.id] });
    ed.setTextBox({ kind: 'align', at: 'middle' });
    const bytes = await save(d);
    expect(bodyPrOf(bytes, 'Steps Box')).toContain('anchor="ctr"');
    const back = open(bytes), b = theBox(back), t = [...back.docOf(0).captions.values()].find((c) => c.ph === 'title')!;
    expect([b.inBox?.anchor, t.inBox?.anchor]).toEqual(['ctr', 'ctr']);
    expect(b.y).toBeCloseTo(doc.captions.get(box.id)!.y, 1);
    expect(t.y).toBeCloseTo(doc.captions.get(title.id)!.y, 1);
  });

  for (const rot of [0, 30]) it(`keeps the size, margins and place of a text box from PowerPoint${rot ? ', turned' : ''}`, async () => {
    const file = await withPowerPointBox(rot);
    const d = open(file), doc = d.host, ed = editorOf(doc);
    const read = theBox(d);
    pick(ed, { captions: [read.id] });
    for (const [at, anchor] of [['bottom', 'b'], ['middle', 'ctr'], ['top', 't']] as const) {
      ed.setTextBox({ kind: 'align', at });
      const bytes = await save(d);
      expect(xfrmOf(bytes, 'Steps Box'), at).toBe(xfrmOf(file, 'Steps Box'));
      const bp = bodyPrOf(bytes, 'Steps Box');
      expect(bp, at).toContain(`anchor="${anchor}"`);
      for (const a of ['lIns="127000"', 'tIns="63500"', 'rIns="127000"', 'bIns="63500"']) expect(bp, at).toContain(a);
      const again = theBox(open(bytes)), here = doc.captions.get(read.id)!;
      expect(again.x, at).toBeCloseTo(here.x, 1);
      expect(again.y, at).toBeCloseTo(here.y, 1);
    }
    // and moved after: the box goes by as much
    const c = doc.captions.get(read.id)!;
    ed.setTextBox({ kind: 'align', at: 'bottom' });
    const low = doc.captions.get(read.id)!;
    doc.edit('Move', () => doc.updateCaption(c.id, { x: low.x + 20, y: low.y + 10 }));
    expect(xfrmOf(await save(d), 'Steps Box')).toContain('<a:off x="1524000" y="1397000"/><a:ext cx="2540000" cy="1905000"/>');
  });

  it('puts text back at the top of a box PowerPoint had it at the bottom of', async () => {
    const d = open(await withPowerPointBox(0, 'b')), doc = d.host, ed = editorOf(doc);
    const read = theBox(d);
    pick(ed, { captions: [read.id] });
    expect(ed.alignTextLook()).toEqual({ at: 'bottom' });
    ed.setTextBox({ kind: 'align', at: 'top' });
    expect(theBox(d).y).toBeCloseTo(theBox(open(await withPowerPointBox())).y, 1);
    const bytes = await save(d);
    expect(bodyPrOf(bytes, 'Steps Box')).toMatch(/lIns="127000".*anchor="t"/);
    expect(xfrmOf(bytes, 'Steps Box')).toContain('<a:off x="1270000" y="1270000"/>');
  });

  it('is on the ribbon: it shows where the text is, and is off for a box as tall as its text', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const root = document.createElement('div');
    root.innerHTML = '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour"><select data-tx="line"></select><select data-tx="spacing"></select>'
      + '<select data-tx="dir"></select><select data-tx="valign"><option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option></select><select data-tx="cols"></select><select data-tx="fit"></select>';
    const ribbon = new SlideTextRibbon(root, {
      format: (f) => ed.formatText(f), look: () => ed.textLook(), refocus: noop, nothing: noop, say: noop,
      box: (c) => ed.setTextBox(c), boxLook: () => ed.textBoxLook(), alignLook: () => ed.alignTextLook(),
    });
    const select = root.querySelector<HTMLSelectElement>('[data-tx="valign"]')!;
    const { id } = fixedBox(doc);
    pick(ed, { captions: [id] });
    ribbon.refresh();
    expect([select.value, select.disabled]).toEqual(['top', false]);
    select.value = 'bottom';
    select.dispatchEvent(new Event('change'));
    expect(doc.captions.get(id)!.inBox?.anchor).toBe('b');
    const grows = setUp(doc, () => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'Short' }], justify: 'left' }));
    pick(ed, { captions: [grows.id] });
    ribbon.refresh();
    expect([select.value, select.disabled]).toEqual(['top', true]);
    expect(select.title).toContain('AutoFit');
  });
});
