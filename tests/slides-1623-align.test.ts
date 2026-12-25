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
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';
import { Editor } from '../src/editor/editor';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';
import { buildSelectGalleries } from '../src/ui/select-gallery';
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
/** What a named shape has between two marks in the slide's XML. */
const between = (b: Uint8Array, name: string, from: string, to: string) => {
  const xml = slideXml(b), at = xml.indexOf(from, xml.indexOf(`name="${name}"`));
  return xml.slice(at, xml.indexOf(to, at) + to.length);
};
const bodyPrOf = (b: Uint8Array, name: string) => between(b, name, '<a:bodyPr', '>');
const xfrmOf = (b: Uint8Array, name: string) => between(b, name, '<a:xfrm', '</a:xfrm>');

const deck = () => { const d = Deck.blank(new Doc()); d.attach(); return d; };
const setUp = <T>(doc: Doc, make: () => T): T => { let out!: T; doc.bulk(() => { out = make(); }); return out; };
const pick = (ed: Editor, ids: { captions?: number[]; shapes?: number[] }) => { ed.sel.captions = new Set(ids.captions); ed.sel.shapes = new Set(ids.shapes); };
const fixedBox = (doc: Doc, more: Partial<Caption> = {}) => setUp(doc, () => doc.addCaption({ x: 100, y: 120, runs: [{ text: 'Reflux', size: 20 }], justify: 'left', wrap: 200, boxH: 150, fit: 'fixed', ...more }));

/** A one-slide file with a 200 × 150 pt text box of PowerPoint's at (100, 100), its margins 10 and 5 pt. */
async function withPowerPointBox(rot = 0, anchor = 't', more: { xfrm?: string; body?: string } = {}): Promise<Uint8Array> {
  const files = unzipSync(await save(deck()));
  files['ppt/slides/slide1.xml'] = strToU8(strFromU8(files['ppt/slides/slide1.xml']).replace('</p:spTree>',
    `<p:sp><p:nvSpPr><p:cNvPr id="77" name="Steps Box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${rot ? ` rot="${rot * 60000}"` : ''}${more.xfrm ?? ''}><a:off x="1270000" y="1270000"/><a:ext cx="2540000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" lIns="127000" tIns="63500" rIns="127000" bIns="63500" rtlCol="0" anchor="${anchor}"${more.body ?? ''}><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="2000"/><a:t>Reflux</a:t></a:r></a:p></p:txBody></p:sp></p:spTree>`));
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
    // about as far again from the middle to the bottom (the first line's top is PowerPoint's when aligned)
    expect(Math.abs(bottom - middle - (middle - top))).toBeLessThan(3);
    const now = ed.r.captionFrame(doc.captions.get(id)!);
    expect(now.y1).toBeCloseTo(box.y1, 5);
    // (within the room under the last line's letters)
    expect(Math.abs(now.y2 - box.y2)).toBeLessThan(3);
    ed.setTextBox({ kind: 'align', at: 'top' });
    expect(doc.captions.get(id)!.y).toBeCloseTo(top, 5);
    expect(doc.captions.get(id)!.inBox).toBeUndefined();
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

  it('shows the text at the bottom or in the middle while it is typed, where it is once done', () => {
    for (const at of ['bottom', 'middle'] as const) {
      const doc = new Doc(), ed = editorOf(doc), id = fixedBox(doc).id;
      pick(ed, { captions: [id] });
      ed.setTextBox({ kind: 'align', at });
      const low = doc.captions.get(id)!;
      ed.typeInto(id);
      const typing = ed['captionEd']!, was = typing.box();
      expect((typing as unknown as { at: { y: number } }).at.y).toBe(low.y);
      typing.ed.move('textEnd', false);
      typing.ed.type('\nCool\nFilter');
      const now = typing.box(), grown = now.y2 - now.y1 - (was.y2 - was.y1);
      expect(grown).toBeGreaterThan(20);
      // (to within the room between lines, which this page without slide styles counts its own way)
      expect(Math.abs(now.y2 - was.y2 - (at === 'middle' ? grown / 2 : 0))).toBeLessThan(3);
      const y = (typing as unknown as { at: { y: number } }).at.y;
      ed.closeCaption();
      // (no jump when typing stops, and the box is where it was)
      const done = doc.captions.get(id)!;
      expect(done.y).toBeCloseTo(y, 6);
      expect(done.y - done.inBox!.dy).toBeCloseTo(low.y - low.inBox!.dy, 6);
    }
  });

  it('keeps the text in the middle of a shape while it is typed', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const id = setUp(doc, () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 400, y2: 300, text: { runs: [{ text: 'Reflux', size: 20 }] } } as never)).id;
    ed.editGeoText(id);
    const t = ed['captionEd']!, middle = () => (t.box().y1 + t.box().y2) / 2, was = middle();
    t.ed.type('Cool\nFilter\n');
    expect(middle()).toBeCloseTo(was, 6);
  });

  it('types in a shape flipped top to bottom where its text is drawn, upside down', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const id = setUp(doc, () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 400, y2: 300, flipV: true, textValign: 'bottom', text: { runs: [{ text: 'Reflux', size: 20 }] } } as never)).id;
    ed.editGeoText(id);
    const t = ed['captionEd'] as unknown as { at: { x: number; y: number }; turn: number; ed: { type(s: string): void } };
    expect(t.turn).toBe(180);
    // (its bottom is the top of the shape as it is flipped)
    expect(t.at.y).toBeLessThan(200);
    const from = t.at.y;
    t.ed.type('Cool\n');
    expect(t.at.y).toBeGreaterThan(from);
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
    // (off only when nothing selected can be aligned)
    pick(ed, { captions: [grows.id, title.id] });
    expect(ed.alignTextLook()).toEqual({ at: 'top' });
    pick(ed, { captions: [grows.id], shapes: [shape.id] });
    expect(ed.alignTextLook()).toEqual({ at: 'middle' });
    // a title put in the middle and back at the top is where it was
    pick(ed, { captions: [title.id] });
    ed.setTextBox({ kind: 'align', at: 'middle' });
    ed.setTextBox({ kind: 'align', at: 'top' });
    expect(doc.captions.get(title.id)!.y).toBeCloseTo(title.y, 5);
    // typing in a shape: that shape's
    pick(ed, { shapes: [shape.id] });
    Object.assign(ed, { captionEd: { isOpen: true, commit: noop, close: noop, destroy: noop }, captionEdId: null });
    expect(ed.alignTextLook()).toEqual({ at: 'middle' });
    Object.assign(ed, { captionEd: null });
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

  const boxes: [string, number, { xfrm?: string; body?: string }][] = [['', 0, {}], [', turned', 30, {}], [' with its text running down', 0, { body: ' vert="vert"' }], [' with its text running up, turned', 30, { body: ' vert="vert270"' }],
    [', flipped across', 0, { xfrm: ' flipH="1"' }], [', flipped up and down', 0, { xfrm: ' flipV="1"' }]];
  for (const [how, rot, more] of boxes) it(`keeps the size, margins and place of a text box from PowerPoint${how}`, async () => {
    const file = await withPowerPointBox(rot, 't', more);
    const d = open(file), doc = d.host, ed = editorOf(doc);
    const read = theBox(d), frame = ed.r.captionFrame(read);
    pick(ed, { captions: [read.id] });
    for (const [at, anchor] of [['bottom', 'b'], ['middle', 'ctr'], ['top', 't']] as const) {
      ed.setTextBox({ kind: 'align', at });
      // (the box that shows stays where it was, before it is turned)
      if (!read.rot) expect(ed.r.captionFrame(doc.captions.get(read.id)!).y1, at).toBeCloseTo(frame.y1, 3);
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

  it('says on its button why it is off, and leaves the tooltips of the other galleries alone', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="rb-selgal" data-size="icon" data-name="Align Text" title="Align Text"><select title="Align Text: where"><option value="top">Top</option></select></div>'
      + '<div class="rb-selgal" data-name="Wrap Text" title="Wrap Text"><select title="Wrap"><option value="a">Square</option></select></div>';
    buildSelectGalleries(root);
    const [one, two] = root.querySelectorAll('select'), [a, b] = root.querySelectorAll<HTMLButtonElement>('.rb-fly-btn');
    one.disabled = two.disabled = true;
    one.title = 'As tall as its text';
    await Promise.resolve();
    expect([a.disabled, a.title, b.disabled, b.title]).toEqual([true, 'As tall as its text', true, 'Wrap Text']);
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

describe('Align Text ▸ a long title on the Steel Band template', () => {
  it('is where it was in its box after Middle and then Top', () => {
    const d = deck();
    d.setMaster(applyTemplate(d.master, SLIDE_TEMPLATES.find((t) => t.id === 'steel-band')!));
    d.addSlide('title-content');
    const ed = editorOf(d.host), title = [...d.host.captions.values()].find((c) => c.ph === 'title')!;
    d.host.edit('Type', () => d.host.updateCaption(title.id, { runs: [{ text: 'Palladium-catalyzed cross-coupling of aryl halides with boronic acids in water at room temperature, and its scope' }] }));
    const was = d.host.captions.get(title.id)!;
    // (a title made smaller to fit starts at the top of its box, one on a new slide too)
    expect(was.inBox).toBeDefined();
    pick(ed, { captions: [title.id] });
    ed.setTextBox({ kind: 'align', at: 'middle' });
    ed.setTextBox({ kind: 'align', at: 'top' });
    const now = d.host.captions.get(title.id)!;
    expect(now.y).toBeCloseTo(was.y, 3);
    expect(now.inBox).toEqual(was.inBox);
  });
});
