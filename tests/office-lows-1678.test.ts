// @vitest-environment jsdom
//
// Low-severity bugs of presentations, spreadsheets and exported pictures (batches 1678 and 1605). No chemistry values.

import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { expandParas, newAnim, readTiming, timingXml, type Anim } from '../src/deck/animation';
import { Workbook } from '../src/sheet/workbook';
import { readOds } from '../src/io/ods';
import { placed } from '../src/render/emf';
import { drawingInSvg, svgWithDrawing } from '../src/io/picture-drawing';

describe('Presentation ▸ Undo of a setting made on several slides', () => {
  const steps: [string, (d: Deck) => void][] = [
    ['Hide Slide', (d) => d.setHidden(true, [1, 2])],
    ['Transition', (d) => d.setTransition({ kind: 'fade', dur: 1 } as never, [1, 2])],
    ['Rehearse Timings', (d) => d.setTimings(new Map([[1, 2], [2, 3]]))],
    ['Format Background', (d) => d.setBackground({ kind: 'solid', color: '#ff0000' } as never, [1, 2])],
  ];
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

describe('Spreadsheet ▸ the formula bar in a percent cell', () => {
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

describe('OpenDocument ▸ a formula that reads another file', () => {
  it('names the file and its sheet', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"';
    const cell = (f: string) => `<table:table-row><table:table-cell table:formula="of:=${f}" office:value-type="float" office:value="7"><text:p>7</text:p></table:table-cell></table:table-row>`;
    const rows = ["['file:///data/runs.ods'#$Sheet1.A1]", "SUM(['file:///data/a b.ods'#$'My runs'.$B$2:.B4])", '[$Sheet1.C1]'].map(cell).join('');
    const bytes = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
      'content.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:spreadsheet><table:table table:name="Sheet1">${rows}</table:table></office:spreadsheet></office:body></office:document-content>`),
    });
    const s = readOds(bytes).book.sheets[0];
    expect([0, 1, 2].map((r) => s.cell(r, 0)?.input)).toEqual(["='file:///data/[runs.ods]Sheet1'!A1", "=SUM('file:///data/[a b.ods]My runs'!$B$2:B4)", '=Sheet1!C1']);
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
});

describe('SVG ▸ a "<svg" written in a comment before the picture', () => {
  it('is not taken for the picture: the drawing is saved in the picture itself', () => {
    const cdxml = '<CDXML><page/></CDXML>', body = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect/></svg>';
    for (const before of ['', '<!-- made from <svg width="2"> --> ', '<!-- <svg> --><!-- <svg/> -->']) {
      const out = svgWithDrawing(before + body, cdxml);
      expect(out.startsWith(before)).toBe(true);
      const root = new DOMParser().parseFromString(out, 'image/svg+xml').documentElement;
      expect(root.getElementsByTagName('metadata').length, before).toBe(1);
      expect(drawingInSvg(out)).toBe(cdxml);
    }
    // (a comment with no end holds no picture after it)
    expect(svgWithDrawing('<!-- ' + body, cdxml)).toBe('<!-- ' + body);
  });
});
