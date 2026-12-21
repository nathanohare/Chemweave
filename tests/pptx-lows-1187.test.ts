// @vitest-environment jsdom
//
// PowerPoint files, two batches of low-severity findings: see-through colors, dotted outlines, actions and
// hidden lines that can't be kept, true/false attributes, the room beside a very wide equation.
// The files are built in code (simulated, not made by PowerPoint) after ECMA-376 Part 1.

import { describe, it, expect, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Shape, type TableData } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readViewProps } from '../src/deck/guides';
import { readMasterHF } from '../src/deck/notes-pages';
import { readPictureFx } from '../src/io/picture-xml';
import { diagramShapesXml } from '../src/io/docx-write';
import { layoutText } from '../src/text/layout';
import { drawLayout } from '../src/text/draw';
import type { Selection } from '../src/editor/editor';
import { StylePanel } from '../src/ui/style-panel';
import { REL } from '../src/io/ooxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { itemsToEmf, withDrawing } from '../src/render/emf';
import { recordPicture } from '../src/render/picture';
import { VectorContext } from '../src/render/vector';
import { dataUrl } from '../src/render/images';
import { powerPointDeck, PNG, xfrm } from './powerpoint-deck';

const HYPER = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink';
const PIXEL = dataUrl(PNG, 'image/png');
const opts: PptxOptions = {
  async picture(d) { const box = d.bounds(); return box ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box } : null; },
  async svgToPng() { return PNG; },
};
/** A shape as PowerPoint writes one: its geometry, then `look` (fill, line, effects), then `text`. */
const shape = (prst: string, look: string, o: { id?: number; x?: number; nv?: string; attrs?: string; text?: string; box?: string } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${o.id ?? 2}" name="Shape ${o.id ?? 2}"${o.attrs ?? ''}>${o.nv ?? ''}</p:cNvPr><p:cNvSpPr${o.box ?? ''}/><p:nvPr/></p:nvSpPr>` +
  `<p:spPr>${xfrm(o.x ?? 100, 100, 160, 80)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${look}</p:spPr>${o.text ? `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${o.text}</a:p></p:txBody>` : ''}</p:sp>`;
const run = (t: string, rPr = '') => `<a:r><a:rPr lang="en-US" sz="1800">${rPr}</a:rPr><a:t>${t}</a:t></a:r>`;
const contents = (body: string, web?: string) => readPptx(powerPointDeck(([rid]) => body.replaceAll('WEB', rid ?? ''), web ? [{ path: web, rel: HYPER }] : [])).slides[0].contents;
const warnings = (body: string, web = 'https://example.org/') => readPptx(powerPointDeck(([rid]) => body.replaceAll('WEB', rid), [{ path: web, rel: HYPER }])).warnings;
const dml = (xml: string) => new DOMParser().parseFromString(`<r xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${xml}</r>`, 'application/xml').documentElement;

// 80 % opaque, then half of that (ECMA-376 Part 1, 20.1.2.3.1 alpha and 20.1.2.3.2 alphaMod): 40 %, so 60 % see-through
const FORTY = '<a:srgbClr val="4472C4"><a:alpha val="80000"/><a:alphaMod val="50000"/></a:srgbClr>';

describe('see-through colors changed by alphaMod or alphaOff', () => {
  it('a shape\'s fill', () => {
    const s = contents(shape('hexagon', `<a:solidFill>${FORTY}</a:solidFill>`)).shapes[0];
    expect(s.transparency).toBeCloseTo(0.6, 3);
    // alphaOff alone (20.1.2.3.3): 25 % less than opaque
    const off = contents(shape('hexagon', '<a:solidFill><a:srgbClr val="4472C4"><a:alphaOff val="-25000"/></a:srgbClr></a:solidFill>')).shapes[0];
    expect(off.transparency).toBeCloseTo(0.25, 3);
  });

  it('a shape\'s glow and shadow', () => {
    const s = contents(shape('hexagon', `<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:effectLst><a:glow rad="63500">${FORTY}</a:glow><a:outerShdw dist="38100">${FORTY}</a:outerShdw></a:effectLst>`)).shapes[0];
    expect(s.glow?.transparency).toBeCloseTo(0.6, 3);
    expect(s.shadowOpacity).toBeCloseTo(0.4, 3);
  });

  it('text', () => {
    const c = contents(shape('rect', '<a:noFill/>', { box: ' txBox="1"', text: run('Clear', `<a:solidFill>${FORTY}</a:solidFill>`) })).captions[0];
    expect(c.runs[0].transparency).toBeCloseTo(0.6, 3);
  });

  it('a picture\'s Set Transparent Color', () => {
    // (ECMA-376 Part 1, 20.1.8.16 clrChange: the color changed to one with no opacity left)
    const blip = dml('<a:blip><a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"/></a:clrFrom><a:clrTo><a:srgbClr val="FFFFFF"><a:alphaMod val="0"/></a:srgbClr></a:clrTo></a:clrChange></a:blip>').firstElementChild!;
    expect(readPictureFx(blip, null).fx?.clear?.toLowerCase()).toBe('#ffffff');
  });

  it('a picture\'s color made only partly see-through is said to be left out, not made clear', () => {
    const to = (alpha: string) => readPictureFx(dml(`<a:blip><a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"/></a:clrFrom><a:clrTo><a:srgbClr val="FFFFFF">${alpha}</a:srgbClr></a:clrTo></a:clrChange></a:blip>`).firstElementChild!, null);
    for (const alpha of ['<a:alpha val="50000"/>', '<a:alphaMod val="90000"/>', '<a:alpha val="2000"/>']) {
      expect(to(alpha).fx?.clear).toBeUndefined();
      expect(to(alpha).dropped).toBe(true);
    }
    expect(to('<a:alpha val="0"/>').fx?.clear).toBeDefined();
    expect(to('<a:alpha val="0"/>').dropped).toBeFalsy();
  });
});

describe('a see-through gradient on a PowerPoint shape', () => {
  const grad = (a: string, b: string) => `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="4472C4">${a}</a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF">${b}</a:srgbClr></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill>`;
  it('keeps its transparency, and one that fades out stays seen', () => {
    const half = '<a:alpha val="50000"/>';
    expect(contents(shape('hexagon', grad(half, half))).shapes[0].transparency).toBeCloseTo(0.5, 3);
    // (one amount can't say a fade: the whole shape must not vanish)
    expect(contents(shape('hexagon', grad('', '<a:alpha val="0"/>'))).shapes[0].transparency).toBeUndefined();
  });
  it('is as see-through as its least see-through stop where the stops are close', () => {
    // (80 % and 85 % see-through: 20 % and 15 % opaque, in either order)
    const a = '<a:alpha val="20000"/>', b = '<a:alpha val="15000"/>';
    expect(contents(shape('hexagon', grad(a, b))).shapes[0].transparency).toBeCloseTo(0.8, 3);
    expect(contents(shape('hexagon', grad(b, a))).shapes[0].transparency).toBeCloseTo(0.8, 3);
    expect(contents(shape('hexagon', '<a:gradFill><a:gsLst/></a:gradFill>')).shapes[0].transparency).toBeUndefined();
  });
});

describe('a design shape\'s dotted outline', () => {
  const dots = (val: string) => shape('hexagon', `<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:prstDash val="${val}"/></a:ln>`);
  const slideOf = async (c: ReturnType<typeof contents>) => {
    const doc = new Doc();
    doc.restoreContents(c);
    const data: DeckData = { size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] };
    return writePptx(data, opts);
  };

  it('comes in dotted, not dashed, and saves back dotted', async () => {
    const c = contents(dots('sysDot'));
    expect(c.shapes[0].dotted).toBe(true);
    expect(contents(dots('dash')).shapes[0].dotted).toBeUndefined();
    const bytes = await slideOf(c);
    expect(strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml'])).toContain('<a:prstDash val="sysDot"/>');
    expect(readPptx(bytes).slides[0].contents.shapes[0]).toMatchObject({ kind: 'geo', dotted: true });
  });

  it('is dotted in a Word file\'s diagram too', () => {
    const doc = new Doc();
    doc.edit('Diagram', () => {
      const box = { kind: 'geo' as const, geo: 'hexagon', y1: 0, y2: 40, color: '#000000', dashed: true };
      const ids = [doc.addShape({ ...box, x1: 0, x2: 80, dotted: true }).id, doc.addShape({ ...box, x1: 120, x2: 200 }).id];
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 40, diagram: { kind: 'process', items: [] }, frame: { atoms: [], captions: [], arrows: [], shapes: ids } } as unknown as Omit<Shape, 'id'>);
    });
    const xml = diagramShapesXml(doc.contents(), doc.style);
    if (xml === null) throw new Error('not read as a diagram');
    expect(xml).toContain('<a:prstDash val="sysDot"/>');
    expect(xml).toContain('<a:prstDash val="dash"/>');
  });

  it('can be turned on and off in the Side Panel, one Undo step each', () => {
    const doc = new Doc();
    let s!: Shape;
    doc.edit('Draw', () => { s = doc.addShape({ kind: 'geo', geo: 'hexagon', x1: 0, y1: 0, x2: 80, y2: 40, color: '#000000' }); });
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    const sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([s.id]) } as unknown as Selection;
    const p = new StylePanel(section, body, doc, () => sel, () => p.refresh());
    p.refresh(true);
    // (Dashed and Dotted share a row, so the shape's settings are no taller than before)
    const checks = [...body.querySelectorAll('.style-checks label')].map((l) => l.textContent);
    expect(checks).toEqual(['Dashed', 'Dotted']);
    const tick = () => { const box = [...body.querySelectorAll('label')].find((l) => l.textContent === 'Dotted')!.querySelector('input')!; box.checked = !box.checked; box.dispatchEvent(new Event('change')); p.refresh(true); };
    tick();
    expect(doc.shapes.get(s.id)).toMatchObject({ dotted: true, dashed: true });
    tick();
    expect(doc.shapes.get(s.id)!.dotted).toBeFalsy();
    doc.undo();
    expect(doc.shapes.get(s.id)!.dotted).toBe(true);
    doc.undo();
    expect(doc.shapes.get(s.id)!.dotted).toBeFalsy();
  });

  it('is offered whichever shape was selected first, and sets only the lines and design shapes', () => {
    const doc = new Doc();
    const ids: number[] = [];
    const o = { x1: 0, y1: 0, x2: 80, y2: 40, color: '#000000' };
    doc.edit('Draw', () => { for (const s of [{ kind: 'rect' as const }, { kind: 'line' as const }, { kind: 'geo' as const, geo: 'hexagon' }]) ids.push(doc.addShape({ ...o, ...s }).id); });
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    const sel = (shapes: number[]) => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(shapes) }) as unknown as Selection;
    let now = sel(ids);
    const p = new StylePanel(section, body, doc, () => now, () => p.refresh());
    p.refresh(true);
    const dotted = () => [...body.querySelectorAll('label')].find((l) => l.textContent === 'Dotted')?.querySelector('input');
    const box = dotted()!;
    expect(box.checked).toBe(false);
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(ids.map((id) => !!doc.shapes.get(id)!.dotted)).toEqual([false, true, true]);
    p.refresh(true);
    expect(dotted()!.checked).toBe(true);
    now = sel([ids[0]]);
    p.refresh(true);
    expect(dotted()).toBeUndefined();
  });
});

describe('a dashed or dotted outline, as drawn', () => {
  /** Each stroke's dashes and width, in widths of the line. */
  const strokes = (o: Partial<Shape>) => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addShape({ kind: 'geo', geo: 'hexagon', x1: 0, y1: 0, x2: 80, y2: 40, color: '#000000', ...o } as Omit<Shape, 'id'>); });
    const out: { on: number; off: number; width: number }[] = [];
    let dash: number[] = [];
    const set = vi.spyOn(VectorContext.prototype, 'setLineDash').mockImplementation((d) => { dash = [...d]; });
    const stroke = vi.spyOn(VectorContext.prototype, 'stroke').mockImplementation(function (this: VectorContext) { out.push({ on: dash[0], off: dash[1], width: this.lineWidth }); });
    try { recordPicture(doc); } finally { set.mockRestore(); stroke.mockRestore(); }
    expect(out.length).toBeGreaterThan(0);
    return out;
  };

  it('has gaps between the dots of a design shape\'s outline, thin, thick or bold', () => {
    for (const o of [{ lineWidth: 0.25 }, { lineWidth: 3 }, { lineWidth: 50 }, { bold: true }, {}]) {
      for (const s of strokes({ ...o, dashed: true, dotted: true })) {
        if (o.lineWidth) expect(s.width).toBe(o.lineWidth);
        // (a dot is a round end, as wide as the line: the next one starts clear of it)
        expect(s.on).toBeLessThan(0.02);
        expect(s.off / s.width).toBeCloseTo(2.6, 6);
      }
    }
  });

  it('has dashes as long for the width of a design shape\'s outline, thin, thick or bold', () => {
    for (const o of [{ lineWidth: 0.25 }, { lineWidth: 6 }, { bold: true }, {}]) {
      for (const s of strokes({ ...o, dashed: true })) expect([s.on / s.width, s.off / s.width]).toEqual([expect.closeTo(3, 6), expect.closeTo(3, 6)]);
    }
  });

  it('has gaps between the dots of a bold line', () => {
    for (const s of strokes({ kind: 'line', geo: undefined, bold: true, dashed: true, dotted: true })) expect(s.off / s.width).toBeCloseTo(2.6, 6);
  });
});

describe('actions PowerPoint has on items that have none here', () => {
  const click = '<a:hlinkClick r:id="WEB"/>', hover = '<a:hlinkHover r:id="WEB"/>';
  const LOST = /actions on a click or on mouse over .* were left out/;
  const line = (nv: string) => `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="3" name="Connector 2">${nv}</p:cNvPr><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(50, 50, 100, 40)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`;
  const fill = '<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill>';

  it('are said to be left out: a click on a text box or a line, and a mouse-over on any shape', () => {
    expect(warnings(shape('rect', '<a:noFill/>', { box: ' txBox="1"', nv: click, text: run('Hello') })).some((w) => LOST.test(w))).toBe(true);
    expect(warnings(line(click)).some((w) => LOST.test(w))).toBe(true);
    expect(warnings(shape('hexagon', fill, { nv: hover })).some((w) => LOST.test(w))).toBe(true);
  });

  it('are not mentioned where the action is kept, or there is none', () => {
    expect(warnings(shape('hexagon', fill, { nv: click })).some((w) => LOST.test(w))).toBe(false);
    expect(warnings(line('')).some((w) => LOST.test(w))).toBe(false);
    // (an action set to None, as PowerPoint writes it)
    expect(warnings(line('<a:hlinkClick r:id="" action="ppaction://noaction"/>')).some((w) => LOST.test(w))).toBe(false);
    expect(warnings(line('<a:hlinkClick r:id=""/>')).some((w) => LOST.test(w))).toBe(false);
  });

  it('are said to be left out when they name nothing in the file: a custom show, a macro, a sound alone', () => {
    // (ECMA-376 Part 1, 21.1.2.3.5 hlinkClick: its action, and the a:snd played with it)
    const show = '<a:hlinkClick r:id="" action="ppaction://customshow?id=0"/>';
    const macro = '<a:hlinkClick r:id="" action="ppaction://macro?name=Go"/>';
    const sound = (action: string, id = '') => `<a:hlinkClick r:id="${id}"${action}><a:snd r:embed="" name="Chime"/></a:hlinkClick>`;
    expect(warnings(shape('hexagon', fill, { nv: show })).filter((w) => LOST.test(w))).toHaveLength(1);
    expect(warnings(shape('hexagon', fill, { nv: show.replace('hlinkClick', 'hlinkHover') })).some((w) => LOST.test(w))).toBe(true);
    const run = warnings(shape('hexagon', fill, { nv: macro }));
    expect(run.filter((w) => /run programs or macros were left out/.test(w))).toHaveLength(1);
    expect(run.some((w) => LOST.test(w))).toBe(false);
    expect(warnings(shape('hexagon', fill, { nv: sound(' action="ppaction://noaction"') })).some((w) => LOST.test(w))).toBe(true);
    // (the link is kept, its sound is not)
    expect(warnings(shape('hexagon', fill, { nv: sound('', 'WEB') })).some((w) => LOST.test(w))).toBe(true);
  });

  it('are said beside a macro, whichever comes first on the slide', () => {
    const macro = shape('rect', '<a:noFill/>', { id: 5, box: ' txBox="1"', text: run('Go'), nv: '<a:hlinkHover r:id="" action="ppaction://macro?name=Go"/>' });
    const link = shape('rect', '<a:noFill/>', { id: 6, box: ' txBox="1"', text: run('Hello'), nv: click });
    for (const body of [macro + link, link + macro]) {
      const said = warnings(body);
      expect(said.filter((w) => LOST.test(w))).toHaveLength(1);
      expect(said.filter((w) => /run programs or macros were left out/.test(w))).toHaveLength(1);
    }
  });

  it('are not said of a deck saved here, with links, a sound and a table on its slide', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const geo = { kind: 'geo' as const, geo: 'hexagon', y1: 100, y2: 160, color: '#000000' };
      ['https://example.org/', '#next', '#end', '#return'].forEach((link, k) => doc.addShape({ ...geo, x1: 100 * k, x2: 100 * k + 60, link }));
      doc.addShape({ kind: 'picture', src: PIXEL, x1: 80, y1: 300, x2: 120, y2: 340, video: { src: `data:audio/wav;base64,${btoa('RIFF\u0024\u0000\u0000\u0000WAVEfmt ')}`, audio: true } } as never);
      doc.addShape({ kind: 'picture', src: PIXEL, x1: 180, y1: 300, x2: 220, y2: 340, link: '#first' });
      doc.addShape({ kind: 'rect', x1: 300, y1: 300, x2: 340, y2: 340, color: '#000000' });
      doc.addCaption({ x: 400, y: 400, runs: [{ text: 'the page', link: 'https://example.org/a' }], justify: 'left' });
    });
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
    expect(xml).toContain('ppaction://media');
    expect(xml).toContain('jump=endshow');
    expect(readPptx(bytes).warnings.filter((w) => LOST.test(w) || /programs or macros/.test(w))).toEqual([]);
  });
});

describe('a line with an arrowhead hidden in PowerPoint', () => {
  const line = (attrs: string, head: string) => `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="3" name="Connector 2"${attrs}/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(50, 50, 100, 40)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill>${head}</a:ln></p:spPr></p:cxnSp>`;
  const HEAD = '<a:tailEnd type="triangle"/>', SHOWN = /hidden lines with arrowheads came in shown/;
  it('is said to have come in shown; one with no arrowhead stays hidden', () => {
    expect(warnings(line(' hidden="1"', HEAD)).some((w) => SHOWN.test(w))).toBe(true);
    expect(warnings(line('', HEAD)).some((w) => SHOWN.test(w))).toBe(false);
    expect(warnings(line(' hidden="1"', '')).some((w) => SHOWN.test(w))).toBe(false);
    expect(contents(line(' hidden="1"', '')).shapes[0].hidden).toBe(true);
  });
});

describe('attributes written true or false rather than 1 or 0 (xsd:boolean)', () => {
  it('Show Guides on and Snap to Grid off are read', () => {
    const view = (guides: string, snap: string) => readViewProps(dml(`<p:slideViewPr><p:cSldViewPr showGuides="${guides}" snapToGrid="${snap}"/></p:slideViewPr>`));
    expect(view('true', 'false')).toMatchObject({ showGuides: true, snapToGrid: false });
    expect(view('1', '0')).toMatchObject({ showGuides: true, snapToGrid: false });
    expect(view('false', 'true')).toMatchObject({ showGuides: false, snapToGrid: true });
  });

  it('a notes master\'s date turned off stays off', () => {
    const hf = (dt: string) => readMasterHF(dml(`<p:hf dt="${dt}"/>`))!;
    expect(hf('false').date).toBe(false);
    expect(hf('0').date).toBe(false);
    expect(hf('true').date).toBe(true);
  });
});

describe('text beside an equation wider than 10,000 en spaces', () => {
  it('stays on its line, at its own height', () => {
    const eq = `<a14:m><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="4000"/><m:t>${'W'.repeat(300)}</m:t></m:r></m:oMath></m:oMathPara></a14:m>`;
    const small = '<a:r><a:rPr lang="en-US" sz="100"/><a:t>a</a:t></a:r>';
    const c = contents(shape('rect', '<a:noFill/>', { box: ' txBox="1"', text: small + eq })).captions[0];
    const above = (runs: typeof c.runs) => layoutText({ runs, paras: c.paras }, 1, (t, size) => t.length * size * 0.5).lines[0].ascent;
    expect(c.runs.length).toBeGreaterThan(1);
    expect(above(c.runs)).toBeCloseTo(above(c.runs.filter((r) => !r.text.startsWith('\u2002'))), 6);
    // (its room is as wide as the equation, to a point: spacing kept only to a hundredth of a point could be 100 points out)
    const room = c.runs.find((r) => r.text.startsWith('\u2002'))!;
    expect(room.text).toHaveLength(10000);
    const exact = room.spacing! * 1e4;
    expect(exact).toBeCloseTo(Math.round(exact), 6);
    expect(room.spacing! * 100).not.toBeCloseTo(Math.round(room.spacing! * 100), 6);
  });

  it('draws that room without measuring it space by space', () => {
    let measured = 0;
    const lay = layoutText({ runs: [{ text: '\u2002'.repeat(10000), size: 1, spacing: 0.5 }, { text: ' a b', size: 1, spacing: 0.5 }] }, 1, (t, size) => { measured += t.length; return t.length * size * 0.5; });
    measured = 0;
    const drawn: string[] = [];
    const ctx = { fillText: (t: string) => { drawn.push(t); }, fillRect: () => {}, save: () => {}, restore: () => {} };
    drawLayout(ctx as unknown as CanvasRenderingContext2D, lay, 0, 0);
    expect(drawn.join('').trim()).toBe('ab');
    expect(measured).toBeLessThan(20000);
  });
});

describe('links on text saved here, removed or added in PowerPoint', () => {
  const RELS = 'ppt/slides/_rels/slide1.xml.rels';
  type Parts = Record<string, Uint8Array>;
  const parts = async (fill: (doc: Doc) => void): Promise<Parts> => {
    const doc = new Doc();
    doc.edit('x', () => fill(doc));
    return unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts));
  };
  const reread = (p: Parts, change: (slide: string) => string) => {
    const was = strFromU8(p['ppt/slides/slide1.xml']), now = change(was);
    expect(now).not.toBe(was);
    return readPptx(zipSync(Object.fromEntries(Object.entries({ ...p, 'ppt/slides/slide1.xml': strToU8(now) }).map(([k, v]) => [k, new Uint8Array(v)])))).slides[0].contents;
  };
  // (Remove Link takes the run's a:hlinkClick away; Insert Link puts one in: ECMA-376 Part 1, 21.1.2.3.5)
  const unlink = (x: string) => x.replace(/<a:hlinkClick [^>]*?\/>|<a:hlinkClick [^>]*?>.*?<\/a:hlinkClick>/g, '');
  const page = { text: 'the page', link: 'https://example.org/a' };
  const words = (runs: { text: string }[]) => runs.map((r) => r.text).join('');

  it('a link removed from a design shape\'s text, also in a group, is gone and its words stay', async () => {
    const p = await parts((doc) => {
      const geo = { kind: 'geo' as const, geo: 'hexagon', y1: 100, y2: 200, color: '#000000' };
      doc.addShape({ ...geo, x1: 100, x2: 300, grp: 1, text: { runs: [{ text: 'See ' }, page] } });
      doc.addShape({ ...geo, x1: 400, x2: 500, grp: 1 });
    });
    const s = reread(p, unlink).shapes.find((x) => x.text)!;
    expect(words(s.text!.runs)).toBe('See the page');
    expect(s.text!.runs.some((r) => r.link)).toBe(false);
  });

  it('a link changed on the text of a shape in a group comes back changed', async () => {
    const p = await parts((doc) => {
      const geo = { kind: 'geo' as const, geo: 'hexagon', y1: 100, y2: 200, color: '#000000' };
      doc.addShape({ ...geo, x1: 100, x2: 300, grp: 1, text: { runs: [{ text: 'See ' }, page] } });
      doc.addShape({ ...geo, x1: 400, x2: 500, grp: 1 });
    });
    p[RELS] = strToU8(strFromU8(p[RELS]).replace('https://example.org/a', 'https://example.org/b'));
    const got = readPptx(zipSync(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, new Uint8Array(v)])))).slides[0].contents;
    expect(got.shapes.find((x) => x.text)!.text!.runs.find((r) => r.text === 'the page')?.link).toBe('https://example.org/b');
  });

  it('in a table with merged cells, a removed link is gone and an added one is kept, the cells as they were', async () => {
    const table: TableData = { cols: [100, 100], rows: [[{ runs: [page], span: 2 }, { runs: [] }], [{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 0, lines: 'grid' } as TableData;
    const p = await parts((doc) => { doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 300, y2: 180, table } as Omit<Shape, 'id'>); });
    expect(strFromU8(p['ppt/slides/slide1.xml'])).toContain('gridSpan="2"');
    const gone = reread(p, unlink).shapes.find((s) => s.kind === 'table')!.table!;
    expect(words(gone.rows[0][0].runs)).toBe('the page');
    expect(gone.rows[0][0].runs.some((r) => r.link)).toBe(false);
    expect((gone.rows[0][0] as { span?: number }).span).toBe(2);
    const added = reread(p, (x) => x.replace(/(<a:rPr[^>]*?)(\/>|>((?:(?!<\/a:rPr>).)*)<\/a:rPr>)(<a:t>b<\/a:t>)/, (_m, open: string, _r, inner: string | undefined, t: string) =>
      `${open}>${inner ?? ''}<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/></a:rPr>${t}`)).shapes.find((s) => s.kind === 'table')!.table!;
    expect(added.rows[1][1].runs[0].link).toBe('#next');
    expect(added.rows[0][0].runs.find((r) => r.link)?.link).toBe(page.link);
  });
});

describe('a Summary Zoom named and hidden', () => {
  it('keeps both through a save and a reopening', async () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    for (let i = 1; i < 5; i++) d.addSlide('blank');
    const ids = d.slides.map((s) => s.id);
    const firsts = [ids[1], ids[3]];
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    d.insertSummary(1, (sd) => {
      firsts.forEach((first, k) => sd.addShape({ kind: 'picture', x1: 100 + 300 * k, y1: 200, x2: 340 + 300 * k, y2: 335, src, px: { w: 1, h: 1 }, link: `#slide=${first}`, zoom: { summary: true, to: `#slide=${ids[2 + 2 * k]}` }, grp: 7, grpName: 'Contents', hidden: true }));
    }, firsts, ['One', 'Two']);
    const bytes = await writePptx({ size: d.size, master: d.master, sections: d.sectionCounts(), slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
    expect(strFromU8(unzipSync(bytes)['ppt/slides/slide2.xml'])).toContain('psuz:summaryZm');
    const zooms = readPptx(bytes).slides[1].contents.shapes.filter((s) => s.zoom);
    expect(zooms).toHaveLength(2);
    expect(zooms.map((s) => [s.zoom!.summary, s.hidden, s.grpName])).toEqual([[true, true, 'Contents'], [true, true, 'Contents']]);
  });
});

describe('structure pictures from elsewhere pasted on a layout', () => {
  // Alanine connectivity and stereocenter: https://pubchem.ncbi.nlm.nih.gov/compound/5950
  // An AND number names a group's members (BIOVIA CTfile Formats, 2020, V3000 collections): two drawings' &1 are two groups.
  const alanine = (): Uint8Array => {
    const doc = new Doc();
    doc.bulk(() => {
      const c = doc.addAtom(100, 100, 6, { enhStereo: { type: 'and', group: 1 } });
      const at = [doc.addAtom(87.5, 92.8), doc.addAtom(100, 114.4, 7), doc.addAtom(112.5, 92.8)];
      doc.addBond(c.id, at[0].id);
      doc.addBond(c.id, at[1].id, 1, 'wedge');
      doc.addBond(c.id, at[2].id);
      doc.addBond(at[2].id, doc.addAtom(112.5, 78.4, 8).id, 2);
      doc.addBond(at[2].id, doc.addAtom(125, 100, 8).id);
    });
    return withDrawing(itemsToEmf([], doc.bounds()!), writeCdxml(doc));
  };
  it('have their stereo groups numbered apart, as on a slide', () => {
    const pic = (rid: string, id: number, x: number) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id - 1}"/><p:cNvPicPr/><p:nvPr userDrawn="1"/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, 50, 60, 50)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const media = [1, 2, 3].map((k) => ({ path: `ppt/media/pasted${k}.emf`, rel: REL.image, bytes: alanine(), type: 'image/x-emf' }));
    const got = readPptx(powerPointDeck(() => '', [], { body: (rids) => rids.map((r, k) => pic(r, 5 + k, 50 + 150 * k)).join(''), parts: media }));
    const found: number[] = [];
    // (the layout's artwork, wherever the master keeps it)
    JSON.stringify(got.master, (k, v) => { if (k === 'enhStereo' && v) found.push(v.group); return v; });
    expect(found.sort()).toEqual([1, 2, 3]);
  });
});
