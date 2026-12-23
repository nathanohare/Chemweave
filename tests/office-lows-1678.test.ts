// @vitest-environment jsdom
//
// Low-severity bugs of presentations, spreadsheets and exported pictures (batches 1678 and 1605). No chemistry values.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { expandParas, newAnim, readTiming, timingXml, type Anim } from '../src/deck/animation';
import { Workbook } from '../src/sheet/workbook';
import { readOds } from '../src/io/ods';
import { placed } from '../src/render/emf';
import { svgSize } from '../src/render/images';
import { replaceCell } from '../src/sheet/data-tools';
import { startsAsCdxml } from '../src/io/cdxml-sniff';
import { rig, stubBrowser } from './review-batch12-harness';
import { drawingInSvg, svgWithDrawing } from '../src/io/picture-drawing';

describe('Presentation ▸ Undo of a setting made on several slides', () => {
  const steps: [string, (d: Deck) => void][] = [
    ['Hide Slide', (d) => d.setHidden(true, [1, 2])],
    ['Transition', (d) => d.setTransition({ kind: 'fade', dur: 1 } as never, [1, 2])],
    ['Rehearse Timings', (d) => d.setTimings(new Map([[1, 2], [2, 3]]))],
    ['Format Background', (d) => d.setBackground({ kind: 'solid', color: '#ff0000' } as never, [1, 2])],
  ];
  steps.push(
    ['timings recorded with narration, one step', (d) => { const n = d.historyLength; d.setTimings(new Map([[1, 2], [2, 3]])); d.setHidden(true, [1, 2]); d.joinSince(n, 'Record Slide Show Timings'); }],
    ['Accept All', (d) => d.group('Accept All Changes', () => { d.setTimings(new Map([[1, 2], [2, 3]])); d.setHidden(true, [1, 2]); })],
    ['References on Slide', (d) => d.setSlideRefs([1, 2], ['x'])],
  );
  const deck = () => { const d = Deck.blank(new Doc()); for (let i = 0; i < 3; i++) d.addSlide('blank'); return d; };
  it('goes to one of them from another slide, and stays on one of them that shows', () => {
    for (const [name, run] of steps) {
      const d = deck();
      d.go(0);
      run(d);
      d.go(3);
      d.undo();
      expect(d.index, name).toBe(1);
      d.go(2);
      d.redo();
      expect(d.index, name).toBe(2);
    }
  });
  it('goes to one that changed, not to one that had the setting already', () => {
    const fade = { kind: 'fade', dur: 1 } as never, red = { kind: 'solid', color: '#ff0000' } as never;
    const runs: [string, (d: Deck, on: number[]) => void][] = [
      ['Transition', (d, on) => d.setTransition(fade, on)],
      ['Rehearse Timings', (d, on) => d.setTimings(new Map(on.map((i) => [i, 2])))],
      ['Format Background', (d, on) => d.setBackground(red, on)],
    ];
    for (const [name, run] of runs) {
      const d = deck();
      run(d, [1]);
      run(d, [1, 2]);
      d.go(0);
      d.undo();
      expect(d.index, name).toBe(2);
    }
  });
  it('goes to a slide of any of the changes made as one step', () => {
    const d = deck();
    d.group('Accept All Changes', () => { d.setHidden(true, [1]); d.setHidden(true, [2]); });
    d.go(1);
    d.undo();
    expect(d.index).toBe(1);
    expect(d.slides.some((s) => s.hidden)).toBe(false);
  });
});

describe('PowerPoint ▸ Reverse Order of a text animation', () => {
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main', A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const again = (lines: string[], lastFirst: boolean) => {
    const anim: Anim = { ...newAnim({ kind: 'caption', id: 1 }, 'fade'), byPara: true, ...(lastFirst ? { lastFirst } : {}) };
    const of = () => lines.map((_, k) => ({ at: [k], text: true }));
    const xml = timingXml(expandParas([anim], () => lines, (_id, k) => k), () => [5], [], () => undefined, of);
    const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="${P}" xmlns:a="${A}">${xml}</p:sld>`, 'application/xml').documentElement;
    return { xml, anims: readTiming(sld, () => ({ kind: 'caption', id: 1 }), () => undefined, of) };
  };
  it('is kept for one paragraph, in the file\'s own attribute', () => {
    // (rev, ECMA-376 Part 1, 19.5.13 bldP)
    const one = again(['One'], true);
    expect(one.xml).toContain('build="p" rev="1"');
    expect(one.anims).toMatchObject([{ byPara: true, lastFirst: true }]);
    expect(again(['One', 'Two'], true).anims).toMatchObject([{ byPara: true, lastFirst: true }]);
    for (const lines of [['One'], ['One', 'Two']]) {
      const plain = again(lines, false);
      expect(plain.xml).not.toContain('rev=');
      expect(plain.anims[0].lastFirst).toBeUndefined();
    }
  });
});

describe('PowerPoint ▸ two text animations of one box, one of them in Reverse Order', () => {
  it('does not make the other one reversed', () => {
    const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
    const target = { kind: 'caption', id: 1 } as const, of = () => [{ at: [0], text: true }];
    const anims: Anim[] = [{ ...newAnim(target, 'fade'), byPara: true, lastFirst: true }, { ...newAnim(target, 'wipe'), byPara: true }];
    const xml = timingXml(expandParas(anims, () => ['One'], (_id, k) => k), () => [5], [], () => undefined, of);
    const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="${P}">${xml}</p:sld>`, 'application/xml').documentElement;
    const back = readTiming(sld, () => target, () => undefined, of);
    expect(back.map((a) => [a.effect, a.byPara, a.lastFirst])).toEqual([['fade', true, undefined], ['wipe', true, undefined]]);
  });
  it('is read for the one the file gives it to', () => {
    // (each effect and its bldP share a grpId, ECMA-376 Part 1, 19.5.13)
    const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
    const target = { kind: 'caption', id: 1 } as const, of = () => [{ at: [0], text: true }];
    const effect = (grp: number, preset: number) => `<p:par><p:cTn fill="hold"><p:childTnLst><p:par><p:cTn fill="hold"><p:childTnLst><p:par><p:cTn presetID="${preset}" presetClass="entr" grpId="${grp}" nodeType="clickEffect"><p:childTnLst><p:set><p:cBhvr><p:cTn dur="1"/><p:tgtEl><p:spTgt spid="5"><p:txEl><p:pRg st="0" end="0"/></p:txEl></p:spTgt></p:tgtEl></p:cBhvr></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
    const sld = new DOMParser().parseFromString(`<p:sld xmlns:p="${P}"><p:timing><p:tnLst><p:par><p:cTn><p:childTnLst><p:seq><p:cTn nodeType="mainSeq"><p:childTnLst>${effect(0, 10)}${effect(1, 22)}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="5" grpId="0" build="p"/><p:bldP spid="5" grpId="1" build="p" rev="1"/></p:bldLst></p:timing></p:sld>`, 'application/xml').documentElement;
    expect(readTiming(sld, () => target, () => undefined, of).map((a) => [a.effect, a.lastFirst])).toEqual([['fade', undefined], ['wipe', true]]);
  });
});

describe('Spreadsheet ▸ the formula bar in a percent cell', () => {
  const cell = (input: string, numFmt: string) => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { s.setInput(0, 0, input); s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt }); });
    return { wb, s };
  };
  it('leaves a number alone whose format has a % that shows no percentage', () => {
    // (_% is a space as wide as a %, *% fills with it; a % for negative numbers or text only)
    for (const f of ['0_%', '#,##0_%;(#,##0_%)', '0*%', '0;0%', '0.00;-0.00%', '0%;0', '0;-0;0;@"%"']) expect(cell('5', f).s.editInput(0, 0), f).toBe('5');
    for (const f of ['0%', '0.0%;-0.0%', '0%;[Red]-0%;"none"', '0%;', '_(0%_);(0%)']) expect(cell('5', f).s.editInput(0, 0), f).toBe('500%');
  });
  it('keeps a percentage a percentage in Replace', () => {
    const replaced = (input: string, text: string, by: string, f = '0%') => {
      const { wb, s } = cell(input, f);
      wb.edit('Replace', () => replaceCell(s, 0, 0, { text }, by));
      return s.value(0, 0);
    };
    expect(replaced('0.95', '95%', '90')).toBe(0.9);
    expect(replaced('0.95', '%', '')).toBe(0.95);
    expect(replaced('95%', '%', '')).toBe(0.95);
    expect(replaced('0.005', '%', '')).toBe(0.005);
    expect(replaced('0.95', '95%', '90%')).toBe(0.9);
    expect(replaced('0.95', '95%', 'none')).toBe('none');
    expect(replaced('95', '95', '90', '0')).toBe(90);
    // (a space either side, a space before the %, and thousands with a comma)
    expect(replaced('0.95', '95%', '90 ')).toBe(0.9);
    expect(replaced('0.95', '95%', ' 90')).toBe(0.9);
    expect(replaced('55 %', '55 %', '50')).toBe(0.5);
    expect(replaced('55 %', '%', '')).toBe(0.55);
    expect(replaced('0.95', '95%', '1,200')).toBe(12);
    // (what is no percentage with a % after it goes in as it is, a number)
    expect(replaced('0.95', '95%', '1e-2')).toBe(0.01);
    expect(typeof replaced('0.95', '95%', '2026-10-22')).toBe('number');
    // (text marked with a ' stays the text it says)
    expect(replaced("'65%", '%', '')).toBe('65');
  });
  it('shows the percentage, and the value stays when it is typed again', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    const put = (r: number, input: string, numFmt: string | undefined) => { s.setInput(r, 0, input); s.patchStyle({ r1: r, c1: 0, r2: r, c2: 0 }, { numFmt }); };
    wb.edit('Fill', () => { put(0, '0.95', '0%'); put(1, '-0.0725', '0.00%'); put(2, '0.95', '0.00'); put(3, '=1/4', '0%'); put(4, '0.95', '0"%"'); put(5, '1e-12', '0%'); put(6, '0.29', '0%'); });
    expect([0, 1, 2, 3, 4, 5, 6].map((r) => s.editInput(r, 0))).toEqual(['95%', '-7.25%', '0.95', '=1/4', '0.95', '1e-12', '29%']);
    const was = [0, 1, 6].map((r) => s.value(r, 0));
    wb.edit('Type', () => { for (const r of [0, 1, 6]) s.typeInput(r, 0, s.editInput(r, 0)!); });
    expect([0, 1, 6].map((r) => s.value(r, 0))).toEqual(was);
  });
});

describe('Spreadsheet ▸ Ctrl+Enter from a percent cell', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('is 95 under a heading that says %, never 9500%, and 95% in a plain cell', () => {
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    o.wb.edit('Fill', () => { s.setInput(0, 1, 'Yield (%)'); s.setInput(0, 2, 'Note'); s.setInput(1, 0, '0.95'); s.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '0%' }); });
    view.select({ r1: 1, c1: 0, r2: 1, c2: 2 }, { r: 1, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect([0, 1, 2].map((c) => [s.value(1, c), s.styleAt(1, c)?.numFmt])).toEqual([[0.95, '0%'], [95, undefined], [0.95, '0%']]);
  });
});

describe('OpenDocument ▸ a formula that reads another file', () => {
  it('names the file and its sheet', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"';
    const cell = (f: string) => `<table:table-row><table:table-cell table:formula="of:=${f}" office:value-type="float" office:value="7"><text:p>7</text:p></table:table-cell></table:table-row>`;
    const rows = ["SUM(['file:///data/runs.ods'#$Sheet1.A1:$Sheet1.B2])", "SUM(['file:///data/runs.ods'#$Sheet1.A1:'file:///data/runs.ods'#$Sheet3.B2])", "['file:///data/runs.ods'#$Sheet1.A1]", "SUM(['file:///data/a b.ods'#$'My runs'.$B$2:.B4])", '[$Sheet1.C1]'].map(cell).join('');
    const bytes = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="Sheet1">${rows}</table:table></office:spreadsheet></office:body></office:document-content>`),
    });
    const s = readOds(bytes).book.sheets[0];
    expect([0, 1, 2, 3, 4].map((r) => s.cell(r, 0)?.input)).toEqual(["=SUM('file:///data/[runs.ods]Sheet1'!A1:B2)", "=SUM('file:///data/[runs.ods]Sheet1:Sheet3'!A1:B2)", "='file:///data/[runs.ods]Sheet1'!A1", "=SUM('file:///data/[a b.ods]My runs'!$B$2:B4)", '=Sheet1!C1']);
  });
});

describe('EMF ▸ a photo made much smaller', () => {
  it('is the average of all of it, with no stripes from a fine pattern', () => {
    // (black and white columns of 1 pixel: gray all over when made 8 times smaller)
    const w = 1600, h = 16, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set((i % w) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4);
    const got = placed({ kind: 'image', x: 0, y: 0, w: 48, h: 0.48, src: '' } as never, { w, h, rgba } as never)!;
    const px = got.pixels.rgba, reds: number[] = [];
    for (let i = 0; i < px.length; i += 4) reds.push(px[i]);
    expect(got.pixels.w).toBe(200);
    expect(Math.max(...reds) - Math.min(...reds)).toBeLessThan(8);
    expect(Math.abs(reds[0] - 127.5)).toBeLessThan(8);
  });
  it('keeps the see-through part, the colors and the last, narrower pixels', () => {
    // (left half red, right half see-through; 1601 wide, so the last block of pixels is not whole)
    const w = 1601, h = 33, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set(i % w < 800 ? [200, 10, 20, 255] : [0, 255, 0, 0], i * 4);
    const { w: W, h: H, rgba: px } = placed({ kind: 'image', x: 0, y: 0, w: 48.03, h: 0.99, src: '' } as never, { w, h, rgba } as never)!.pixels;
    expect([W, H]).toEqual([200, 4]);
    for (let y = 0; y < H; y++) {
      expect([...px.subarray((y * W + 5) * 4, (y * W + 5) * 4 + 4)]).toEqual([200, 10, 20, 255]);
      expect(px[(y * W + 150) * 4 + 3]).toBe(0);
      expect(px[(y * W + W - 1) * 4 + 3]).toBe(0);
    }
  });
});

describe('EMF ▸ a photo squeezed one way, or cropped', () => {
  it('keeps the detail of the way that is not made smaller', () => {
    // (each row its own gray; 100 rows drawn on 100 pixels, 1600 columns on 200)
    const w = 1600, h = 100, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { const g = Math.floor(i / w) % 2 ? 255 : 0; rgba.set([g, g, g, 255], i * 4); }
    const { w: W, h: H, rgba: px } = placed({ kind: 'image', x: 0, y: 0, w: 48, h: 24, src: '' } as never, { w, h, rgba } as never)!.pixels;
    expect([W, H]).toEqual([200, 100]);
    expect([px[0], px[W * 4], px[2 * W * 4]]).toEqual([0, 255, 0]);
  });
  it('shows nothing of what the crop took off', () => {
    // (red up to 410 of 1600 pixels, blue after; cropped to the blue)
    const w = 1600, h = 16, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) rgba.set(i % w < 410 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
    const px = placed({ kind: 'image', x: 0, y: 0, w: 24, h: 0.48, src: '', crop: { l: 410 / 1600, t: 0, r: 0, b: 0 } } as never, { w, h, rgba } as never)!.pixels.rgba;
    expect([...px.subarray(0, 4)]).toEqual([0, 0, 255, 255]);
  });
});

describe('CDXML ▸ a processing instruction inside the DOCTYPE', () => {
  it('can hold an apostrophe, a bracket or a >', () => {
    for (const note of ["it's", 'a ] b', 'a > b', '"']) expect(startsAsCdxml(`<?xml version="1.0"?><!DOCTYPE CDXML [<?note ${note}?><!ELEMENT CDXML ANY>]><CDXML/>`), note).toBe(true);
    expect(startsAsCdxml('<!DOCTYPE CDXML [<?note ]><CDXML/>')).toBe(false);
  });
});

describe('SVG ▸ a "<svg" written in a comment before the picture', () => {
  it('is not taken for the picture: the drawing is saved in the picture itself', () => {
    const cdxml = '<CDXML><page/></CDXML>', body = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect/></svg>';
    for (const before of ['', '<!-- made from <svg width="2"> --> ', '<!-- <svg> --><!-- <svg/> -->', '<?note <!-- <svg> ?>', '<!DOCTYPE svg [<!ENTITY c "<!--"><!ENTITY d "<svg>">]>']) {
      const out = svgWithDrawing(before + body, cdxml);
      expect(out.startsWith(before)).toBe(true);
      const root = new DOMParser().parseFromString(out, 'image/svg+xml').documentElement;
      expect(root.getElementsByTagName('metadata').length, before).toBe(1);
      expect(drawingInSvg(out)).toBe(cdxml);
    }
    expect(svgSize('<!-- made from <svg width="2" height="3"> --><svg width="100" height="50"/>')).toEqual({ w: 100, h: 50 });
    // (a comment with no end holds no picture after it)
    expect(svgWithDrawing('<!-- ' + body, cdxml)).toBe('<!-- ' + body);
  });
});
