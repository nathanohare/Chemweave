// @vitest-environment jsdom
//
// Slides: what a click on a plain box or oval does (Action), a see-through outline, and arrows hidden in the
// Selection Pane: set here, drawn, saved to PowerPoint and CDXML, opened, and saved again. The files
// "changed in PowerPoint" are built in code (simulated, not made by PowerPoint) after ECMA-376 Part 1:
// 21.1.2.3.5 hlinkClick, 20.1.2.3.1 alpha, 19.3.1.12 cNvPr (hidden).

import { describe, it, expect, vi } from 'vitest';

// (jsdom has no canvas: the slide's place is worked out and nothing is painted)
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: () => ({ x: 0, y: 0, k: 1 }),
  drawDrawing: () => undefined,
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
}));

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Arrow, type Contents, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { hasOutline } from '../src/render/fills';
import { recordPicture } from '../src/render/picture';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { figureHeld } from '../src/editor/frames';
import { isShownStep } from '../src/chem/reaction';
import { pushArrowsOf } from '../src/chem/push-electrons';
import { writeRxnFile } from '../src/io/chem-formats';
import { LayersPanel } from '../src/ui/layers-panel';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { powerPointDeck, PNG, xfrm } from './powerpoint-deck';

const opts: PptxOptions = {
  async picture(d) { const box = d.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; },
  async svgToPng() { return PNG; },
};
const SLIDE = 'ppt/slides/slide1.xml';
const BOX = { kind: 'rect' as const, x1: 100, y1: 100, x2: 260, y2: 180, color: '#4472C4' };
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 60, y: 300 }, head: { x: 200, y: 300 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };

/** A slide saved to PowerPoint. */
async function save(c: Contents): Promise<Uint8Array> {
  const deck = Deck.design(new Doc(), { w: 720, h: 405 });
  const doc = new Doc();
  doc.restoreContents(c);
  return writePptx({ size: deck.size, master: deck.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}
const slideXml = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)[SLIDE]);
const open = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents;
function change(bytes: Uint8Array, fix: (xml: string) => string): Uint8Array {
  const files = unzipSync(bytes), was = strFromU8(files[SLIDE]), now = fix(was);
  expect(now).not.toBe(was);
  files[SLIDE] = strToU8(now);
  return zipSync(files);
}
const made = (f: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('Draw', () => f(d)); return d; };
const cdxml = (d: Doc): Doc => readCdxml(writeCdxml(d)).doc;

describe('what a click on a plain box or oval does', () => {
  for (const kind of ['rect', 'oval'] as const) {
    it(`goes to PowerPoint and back on a ${kind}, and is saved again`, async () => {
      const d = made((x) => { x.addShape({ ...BOX, kind, link: '#next' }); x.addShape({ ...BOX, kind, x1: 300, x2: 400, link: 'https://example.org/' }); });
      let bytes = await save(d.contents());
      for (let k = 0; k < 2; k++) {
        expect(slideXml(bytes).match(/<a:hlinkClick /g)).toHaveLength(2);
        expect(readPptx(bytes).warnings).toEqual([]);
        const back = open(bytes);
        expect(back.shapes.map((s) => [s.kind, s.link])).toEqual([[kind, '#next'], [kind, 'https://example.org/']]);
        bytes = await save(back);
      }
    });
  }

  it('changed, added or taken away in PowerPoint is PowerPoint\'s', async () => {
    const bytes = await save(made((x) => x.addShape({ ...BOX, link: '#next' })).contents());
    expect(open(change(bytes, (x) => x.replace('jump=nextslide', 'jump=firstslide'))).shapes[0]).toMatchObject({ kind: 'rect', link: '#first' });
    expect(open(change(bytes, (x) => x.replace(/<a:hlinkClick [^>]*?(\/>|>[\s\S]*?<\/a:hlinkClick>)/, ''))).shapes[0].link).toBeUndefined();
    const plain = await save(made((x) => x.addShape(BOX)).contents());
    const added = change(plain, (x) => x.replace(/(<p:cNvPr id="\d+" name="Rectangle \d+")\/>/, '$1><a:hlinkClick xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="" action="ppaction://hlinkshowjump?jump=lastslide"/></p:cNvPr>'));
    expect(open(added).shapes[0]).toMatchObject({ kind: 'rect', link: '#last' });
  });

  it('is kept in a CDXML file, and not on a frame round other things', () => {
    const back = cdxml(made((x) => { x.addShape({ ...BOX, link: '#next' }); }));
    expect([...back.shapes.values()].map((s) => s.link)).toEqual(['#next']);
  });

  it('works on a click in the slide show, on the box and nowhere else', () => {
    const deck = Deck.design(new Doc(), { w: 720, h: 405 });
    const doc = made((x) => { x.addShape({ ...BOX, link: '#last' }); });
    const f = new SlideFrames(deck.page(0), doc, [], 720, 405, 1, '#fff');
    expect(f.shapeActionAt(180, 140)?.link).toBe('#last');
    expect(f.shapeActionAt(300, 140)).toBeNull();
  });
});

describe('a see-through outline', () => {
  const kinds: [string, Partial<Shape>][] = [
    ['a box', { kind: 'rect' }], ['an oval', { kind: 'oval' }], ['a filled box with its own line color', { kind: 'rect', filled: true, fillColor: '#FFC000' }],
    ['a line', { kind: 'line' }], ['a design shape', { kind: 'geo', geo: 'hexagon', lineWidth: 3 }],
  ];
  for (const [name, look] of kinds) {
    it(`of ${name} is drawn, saved to PowerPoint and CDXML, and opened again`, async () => {
      const d = made((x) => { x.addShape({ ...BOX, ...look, lineTransparency: 0.4 } as Omit<Shape, 'id'>); });
      const bytes = await save(d.contents());
      // (alpha is how opaque it is: 60 %)
      expect(/<a:ln [^>]*><a:solidFill>[\s\S]*?<a:alpha val="60000"\/>/.test(slideXml(bytes))).toBe(true);
      const back = open(bytes).shapes[0];
      expect(back.lineTransparency).toBeCloseTo(0.4, 5);
      expect(back.kind).toBe(look.kind);
      expect(back.transparency).toBeUndefined();
      expect(slideXml(await save({ ...open(bytes) }))).toContain('<a:alpha val="60000"/>');
      expect([...cdxml(d).shapes.values()][0].lineTransparency).toBeCloseTo(0.4, 5);
      const drawn = JSON.stringify(recordPicture(d));
      const solid = made((x) => { x.addShape({ ...BOX, ...look } as Omit<Shape, 'id'>); });
      expect(drawn).not.toBe(JSON.stringify(recordPicture(solid)));
    });
  }

  it('made in PowerPoint is read, on a box with no fill too', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Rectangle 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(100, 100, 160, 80)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln w="50800"><a:solidFill><a:srgbClr val="4472C4"><a:alpha val="25000"/></a:srgbClr></a:solidFill></a:ln></p:spPr></p:sp>`;
    const s = readPptx(powerPointDeck(() => sp)).slides[0].contents.shapes[0];
    expect(s.lineTransparency).toBeCloseTo(0.75, 5);
    expect(s.lineWidth).toBeCloseTo(4, 2);
    expect(s.filled).toBeFalsy();
  });

  it('changed in PowerPoint is PowerPoint\'s', async () => {
    const bytes = await save(made((x) => { x.addShape({ ...BOX, lineTransparency: 0.4 }); }).contents());
    expect(open(change(bytes, (x) => x.replace('<a:alpha val="60000"/>', '<a:alpha val="10000"/>'))).shapes[0].lineTransparency).toBeCloseTo(0.9, 5);
    expect(open(change(bytes, (x) => x.replace('<a:alpha val="60000"/>', ''))).shapes[0].lineTransparency).toBeUndefined();
  });

  it('is set in the Side Panel in one Undo, only on what has an outline', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => { for (const x of [{}, { filled: true }]) ids.push(doc.addShape({ ...BOX, ...x }).id); });
    expect(ids.map((id) => hasOutline(doc.shapes.get(id)!))).toEqual([true, false]);
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    const sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids) } as unknown as Selection;
    const p = new StylePanel(section, body, doc, () => sel, () => p.refresh());
    p.refresh(true);
    const row = [...body.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Outline Transparency (%)'))!;
    const input = (row.querySelector('input') ?? row.parentElement!.querySelector('input'))!;
    input.value = '30';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(ids.map((id) => doc.shapes.get(id)!.lineTransparency)).toEqual([0.3, undefined]);
    doc.undo();
    expect(ids.map((id) => doc.shapes.get(id)!.lineTransparency)).toEqual([undefined, undefined]);
  });
});

describe('an arrow hidden in the Selection Pane', () => {
  const kinds: [string, Partial<Arrow>][] = [['a reaction arrow', {}], ['a line with an arrowhead', { ppt: true }], ['a curved arrow', { sweep: 120 }], ['an equilibrium arrow', { equilibrium: true }], ['an elbow arrow', { elbow: true, head: { x: 200, y: 360 } }]];
  for (const [name, look] of kinds) {
    it(`${name} is saved to PowerPoint hidden, and opened hidden`, async () => {
      const d = made((x) => { x.addArrow({ ...ARROW, ...look, hidden: true }); x.addArrow({ ...ARROW, ...look, tail: { x: 60, y: 320 }, head: { x: 200, y: look.head ? 380 : 320 } }); });
      let bytes = await save(d.contents());
      for (let k = 0; k < 2; k++) {
        expect(slideXml(bytes).match(/<p:cNvPr [^>]*hidden="1"/g)).toHaveLength(1);
        const back = open(bytes);
        expect(back.arrows.map((r) => !!r.hidden).sort()).toEqual([false, true]);
        expect(back.arrows.find((r) => r.hidden)!.tail.y).toBeCloseTo(300, 0);
        bytes = await save(back);
      }
      expect([...cdxml(d).arrows.values()].map((r) => !!r.hidden)).toEqual([true, false]);
    });
  }

  it('hidden or shown in PowerPoint is PowerPoint\'s', async () => {
    const shown = await save(made((x) => { x.addArrow({ ...ARROW, ppt: true }); }).contents());
    expect(open(change(shown, (x) => x.replace(/(<p:nvCxnSpPr><p:cNvPr id="\d+" name="[^"]*")/, '$1 hidden="1"'))).arrows[0].hidden).toBe(true);
    const hid = await save(made((x) => { x.addArrow({ ...ARROW, ppt: true, hidden: true }); }).contents());
    expect(open(change(hid, (x) => x.replace(' hidden="1"', ''))).arrows[0].hidden).toBeFalsy();
  });

  it('is neither drawn nor counted, and its eye hides and shows it in one Undo each', () => {
    const doc = made((x) => { x.addArrow(ARROW); });
    const id = [...doc.arrows.keys()][0];
    const section = document.createElement('section');
    const panel = new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    const eye = () => { panel.show(doc, true); return [...section.querySelectorAll('button')].find((b) => b.title === 'Hide' || b.title === 'Show')!; };
    const ink = () => JSON.stringify(recordPicture(doc));
    const before = ink();
    eye().click();
    expect(doc.arrows.get(id)!.hidden).toBe(true);
    expect(figureHeld(doc).hidden.arrows.has(id)).toBe(true);
    expect(ink()).not.toBe(before);
    eye().click();
    expect(doc.arrows.get(id)!.hidden).toBeFalsy();
    expect(ink()).toBe(before);
    doc.undo();
    expect(doc.arrows.get(id)!.hidden).toBe(true);
    doc.undo();
    expect(doc.arrows.get(id)!.hidden).toBeFalsy();
  });
});

describe('what else reads a hidden arrow, a plain box with an action and a see-through outline', () => {
  /** A one-atom molecule (by atomic number) on each side of an arrow. */
  const step = (x: Doc, y: number, left: number, right: number, hidden?: true) => {
    x.addAtom(40, y - 3, left); x.addAtom(240, y - 3, right);
    return x.addArrow({ ...ARROW, tail: { x: 80, y: y - 3 }, head: { x: 200, y: y - 3 }, ...(hidden ? { hidden } : {}) }).id;
  };

  it('a hidden curved arrow pushes no electrons', () => {
    const d = made((x) => { x.addArrow({ ...ARROW, sweep: 120 }); x.addArrow({ ...ARROW, sweep: 120, hidden: true }); });
    expect(pushArrowsOf(d, d.arrows.keys())).toHaveLength(1);
  });

  it('an RXN file gets the step that shows, not a hidden one drawn before it', () => {
    const d = made((x) => { step(x, 60, 9, 17, true); step(x, 300, 7, 8); });
    const shown = made((x) => { step(x, 300, 7, 8); });
    const body = (t: string) => t.split('\n').slice(4).join('\n');
    expect(body(writeRxnFile(d).text)).toBe(body(writeRxnFile(shown).text));
  });

  it('a hidden arrow is not a reaction step', () => {
    let id = 0;
    const d = made((x) => { id = step(x, 60, 9, 17); });
    expect(isShownStep(d, d.arrows.get(id)!)).toBe(true);
    d.edit('Hide', () => d.updateArrow(id, { hidden: true }));
    expect(isShownStep(d, d.arrows.get(id)!)).toBe(false);
  });

  it('a box with an action beside a structure is saved as a box with its action', async () => {
    const d = made((x) => {
      const a = x.addAtom(110, 120).id, b = x.addAtom(125, 130).id;
      x.addBond(a, b, 1);
      x.addShape({ ...BOX, x1: 100, y1: 110, x2: 140, y2: 140, link: '#next' });
    });
    const bytes = await save(d.contents());
    expect(slideXml(bytes)).toContain('jump=nextslide');
    expect(open(bytes).shapes.filter((s) => s.kind === 'rect').map((s) => s.link)).toEqual(['#next']);
  });

  it('a PowerPoint text box with a see-through outline stays a text box', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="TextBox 1"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(100, 100, 160, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFF2CC"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="4472C4"><a:alpha val="50000"/></a:srgbClr></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en-US" sz="1800"/><a:t>Step 1</a:t></a:r></a:p></p:txBody></p:sp>`;
    const c = readPptx(powerPointDeck(() => sp)).slides[0].contents;
    expect(c.captions.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Step 1']);
    expect(c.shapes.some((s) => s.kind === 'geo')).toBe(false);
  });

  it('Hide All leaves a figure\'s own arrows to the figure, so showing the figure shows them', () => {
    let arrow = 0, frame = 0;
    const doc = made((x) => {
      arrow = x.addArrow(ARROW).id;
      frame = x.addShape({ ...BOX, x1: 40, y1: 260, x2: 240, y2: 340, energy: { levels: [] }, frame: { atoms: [], captions: [], arrows: [arrow], shapes: [], padX: 4, padY: 4, fit: false } } as unknown as Omit<Shape, 'id'>).id;
    });
    const section = document.createElement('section');
    const panel = new LayersPanel(section, { select: () => {}, selected: () => [], edit: (label, f) => doc.edit(label, f) });
    panel.show(doc, true);
    [...section.querySelectorAll('button')].find((b) => /Hide All/.test(b.title + b.textContent))!.click();
    expect(doc.shapes.get(frame)!.hidden).toBe(true);
    expect(doc.arrows.get(arrow)!.hidden).toBeFalsy();
  });

  it('a transparency out of range in a saved file is brought into range', async () => {
    const d = made((x) => { x.addShape({ ...BOX, lineTransparency: 0.4 }); });
    const c = d.contents();
    c.shapes[0].lineTransparency = 7;
    const back = open(await save(c)).shapes[0];
    expect(back.lineTransparency ?? 0).toBeLessThanOrEqual(1);
  });
});
