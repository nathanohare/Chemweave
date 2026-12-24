// @vitest-environment jsdom
//
// Low-severity Excel, OOXML and chart bugs (batch Excel 9): package targets and Strict names, rich
// text read from a cell, picture shapes (adjust values, flips, shapes that are not drawn), the
// ChemDraw objects a repeated structure makes, Excel's embedded pictures, and the multi-level
// category labels, caches and limits of charts.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { SheetObject, newObjectId, objectSvg } from '../src/sheet/sheet-objects';
import { resolvePath, fromStrict, Package, PackageReader } from '../src/io/ooxml';
import { boxData, boxFromCaches, newChartBox } from '../src/sheet/chart-box';
import { readChartXml, refreshChartCaches, chartXml } from '../src/io/xlsx-chart';
import { MAX_LEVEL_CHARS, type Chart, type SeriesData } from '../src/sheet/chart';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { Contents, TextRun, PictureFx } from '../src/model';
import { Doc } from '../src/model';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { PICTURE_STANDIN_NOTE } from '../src/io/picture-note';
import { defaultMaster } from '../src/deck/deck';
import { boxOf } from '../src/objects';
import { writeSheetOle, structureOle, type KeptSheetOle } from '../src/io/xlsx-ole';
import { bytesHash } from '../src/io/ooxml';
import { readPictureFx, pictureGeomXml } from '../src/io/picture-xml';
import { showsChem } from '../src/sheet/cell-text';
import { runsOf } from '../src/sheet/rich-text';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { readPptx } from '../src/io/pptx-read';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';

// The cdxmlToCdx calls of this file, counted (the real one still runs).
const cdxCalls = { n: 0 };
vi.mock('../src/io/cdx', async (orig) => {
  const real = await orig<typeof import('../src/io/cdx')>();
  return { ...real, cdxmlToCdx: (...a: Parameters<typeof real.cdxmlToCdx>) => { cdxCalls.n++; return real.cdxmlToCdx(...a); } };
});

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, pictures)))) f[k] = copyOf(v); return f; };
const edit = (f: Files, name: string, fn: (t: string) => string) => { f[name] = strToU8(fn(text(f, name))); };
const reopen = (f: Files) => readXlsx(zipSync(f));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (o: Partial<SheetObject> = {}): SheetObject => ({ id: newObjectId(), kind: 'picture', at: { row: 1, col: 1, dx: 0, dy: 0 }, w: 120, h: 80, src: PNG, ...o });
const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
const AT = { row: 0, col: 0, dx: 0, dy: 0 };

/** A workbook saved with one picture, then its drawing part edited. */
async function withPicture(o: Partial<SheetObject>, drawing?: (t: string) => string): Promise<Files> {
  const wb = new Workbook();
  wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic(o)]); });
  const f = await saved(wb);
  if (drawing) edit(f, 'xl/drawings/drawing1.xml', drawing);
  return f;
}

describe('Excel lows ▸ formulas and pictures already right', () => {
  it('SIGMA, a chemistry function, is saved as its value in any spelling and nesting (pin)', async () => {
    const wb = new Workbook(['Data']);
    wb.edit('x', () => {
      wb.sheet.setInput(0, 0, '=SIGMA("NO2")');
      wb.sheet.setInput(1, 0, '=sigma("CN", "meta")');
      wb.sheet.setInput(2, 0, '=IF(1, SIGMA ("Cl"), 0)');
    });
    const f = await saved(wb);
    const sheet = text(f, 'xl/worksheets/sheet1.xml');
    expect(sheet).not.toMatch(/<f>[^<]*sigma/i);
  });

  it('the ChemDraw object hook of an Excel structure draws the pictures in it too (pin)', () => {
    // (the hook sits in src/main.ts, which can't be loaded here: its source is checked)
    const src = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    const at = src.indexOf('chemdraw: async (s, style, notes) =>');
    expect(at).toBeGreaterThan(0);
    const hook = src.slice(at, at + 700);
    expect(hook).toContain('pictureEmfWithPictures(pic)');
  });
});

describe('Excel lows ▸ package targets from the package root', () => {
  it('takes . and .. out of a target that starts at the package root', () => {
    expect(resolvePath('xl/worksheets/sheet1.xml', '/xl/drawings/../media/./image1.png')).toBe('xl/media/image1.png');
    expect(resolvePath('xl/worksheets/sheet1.xml', '/../media/image1.png')).toBe('media/image1.png');
    expect(resolvePath('xl/worksheets/sheet1.xml', '../media/image1.png')).toBe('xl/media/image1.png');
  });

  it('reads a leading-slash relationship target with dot segments as the part it names', () => {
    const files: Files = {
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="t" Target="/xl/./worksheets/../sheets/a.xml"/></Relationships>'),
      'xl/workbook.xml': strToU8('<workbook/>'),
      'xl/sheets/a.xml': strToU8('<worksheet/>'),
    };
    expect(new PackageReader(zipSync(files)).rels('xl/workbook.xml').get('r1')?.target).toBe('xl/sheets/a.xml');
  });

});

describe('Excel lows ▸ Strict names', () => {
  it('changes Strict namespaces and relationship types, not the words or links that hold the same address', () => {
    const S = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
    const R = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
    const out = fromStrict(`<?xml version="1.0"?><worksheet xmlns="${S}" xmlns:r="${R}"><c><is><t>see ${S}</t></is></c>` +
      `<Relationship Id="h" Type="${R}/hyperlink" Target="${S}/page" TargetMode="External"/><!-- ${S} --></worksheet>`);
    expect(out).toContain('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"');
    expect(out).toContain('xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"');
    expect(out).toContain('Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink"');
    // (a cell's own text, a link's target and a comment keep the Strict address)
    expect(out).toContain(`<t>see ${S}</t>`);
    expect(out).toContain(`Target="${S}/page"`);
    expect(out).toContain(`<!-- ${S} -->`);
  });

  it('also changes an attribute whose whole value is a Strict address (graphicData uri), not one with other words in it', () => {
    const D = 'http://purl.oclc.org/ooxml/drawingml/diagram';
    const out = fromStrict(`<p:sld xmlns:p="http://purl.oclc.org/ooxml/presentationml/main"><a:graphicData uri="${D}"/><a:hlinkClick tooltip="see ${D}"/><r Target="${D}"/></p:sld>`);
    expect(out).toContain('uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"');
    expect(out).toContain(`tooltip="see ${D}"`);
    expect(out).toContain(`Target="${D}"`);
    expect(out).toContain('xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"');
  });

  it('gives a Strict part\'s graphicData uri to the readers as the usual one', () => {
    const files: Files = {
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
      'ppt/slides/slide1.xml': strToU8('<p:sld xmlns:p="http://purl.oclc.org/ooxml/presentationml/main" xmlns:a="http://purl.oclc.org/ooxml/drawingml/main"><a:graphicData uri="http://purl.oclc.org/ooxml/drawingml/diagram"/></p:sld>'),
    };
    const got = new PackageReader(zipSync(files)).text('ppt/slides/slide1.xml');
    expect(got).toContain('uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"');
  });

  it('takes time in step with the size of the part, with or without quoted values', () => {
    const time = (text: string): number => {
      let best = Infinity;
      for (let i = 0; i < 3; i++) { const t0 = performance.now(); fromStrict(text); best = Math.min(best, performance.now() - t0); }
      return Math.max(best, 1);
    };
    const head = '<worksheet xmlns="http://purl.oclc.org/ooxml/spreadsheetml/main">';
    for (const unit of ['<c r="A1" t="s"><v>1</v></c>', '<a><b></b></a>']) {
      const small = time(head + unit.repeat(50_000) + '</worksheet>'), big = time(head + unit.repeat(400_000) + '</worksheet>');
      // (eight times the size: a pass that looked at the rest of the part for each tag would take sixty-four times as long)
      expect(big / small).toBeLessThan(24);
    }
  });
});

describe('Excel lows ▸ rich text read from a cell', () => {
  /** A one-cell workbook whose shared string is replaced by `si`. */
  async function cellWith(si: string): Promise<Workbook> {
    const wb = new Workbook();
    wb.edit('x', () => wb.sheet.setInput(0, 0, 'placeholder'));
    const f = await saved(wb);
    edit(f, 'xl/sharedStrings.xml', (t) => t.replace(/<si>.*<\/si>/s, si));
    return (await reopen(f)).book;
  }
  const r = (t: string, va = '') => `<r>${va ? `<rPr><vertAlign val="${va}"/></rPr>` : ''}<t xml:space="preserve">${t}</t></r>`;

  it('keeps a raised run (x²) beside plain CO2 as it is, without turning chemistry formatting on for the cell', async () => {
    const book = await cellWith(`<si>${r('x')}${r('2', 'superscript')}${r(' and CO2 here')}</si>`);
    const cell = book.sheets[0].cell(0, 0)!;
    expect(cell.style?.chem).toBeUndefined();
    // (the file's own runs hold the raised 2)
    expect(cell.runs?.some((x) => x.pos === 'sup' && x.text === '2')).toBe(true);
    // (and the automatic formatting leaves the plain CO2 beside it alone, on screen and on save)
    expect(showsChem(cell.style?.chem, book.sheets[0].value(0, 0), true, runsOf(cell))).toBe(false);
    const back = text(await saved(book), 'xl/sharedStrings.xml');
    expect(back).toContain('CO2 here');
    expect(back).toContain('superscript');
  });

  it('formats a formula typed over such a cell again, as any other cell (the setting does not stick)', async () => {
    const book = await cellWith(`<si>${r('x')}${r('2', 'superscript')}${r(' and CO2 here')}</si>`);
    const sheet = book.sheets[0];
    book.edit('type', () => sheet.setInput(0, 0, 'CO2'));
    const cell = sheet.cell(0, 0)!;
    expect(runsOf(cell)).toBeUndefined();
    expect(showsChem(cell.style?.chem, sheet.value(0, 0), true, runsOf(cell))).toBe(true);
  });

  it('still turns chemistry formatting on for a formula whose digits the file lowered', async () => {
    const book = await cellWith(`<si>${r('H')}${r('2', 'subscript')}${r('O')}</si>`);
    expect(book.sheets[0].cell(0, 0)?.style?.chem).toBe(true);
  });
});

describe('Excel lows ▸ picture shape adjust values', () => {
  it('keeps a picture shape\'s adjust values when the file is read and saved', async () => {
    const f = await withPicture({ clip: 'star5' }, (t) => t.replace('<a:prstGeom prst="star5"><a:avLst/>', '<a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 30000"/></a:avLst>'));
    expect(text(f, 'xl/drawings/drawing1.xml')).toContain('<a:gd name="adj" fmla="val 30000"/>');
    const { book } = await reopen(f);
    expect(book.sheet.objects[0].clip).toBe('star5');
    expect(book.sheet.objects[0].clipAdj).toEqual({ prst: 'star5', gd: '<a:gd name="adj" fmla="val 30000"/>' });
    const back = text(await saved(book), 'xl/drawings/drawing1.xml');
    expect(back).toContain('<a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 30000"/></a:avLst></a:prstGeom>');
  });

  it('writes the adjust values of a picture made here, and drops them when it is cut to another shape', async () => {
    const adj = { prst: 'roundRect', gd: '<a:gd name="adj" fmla="val 40000"/>' };
    expect(text(await saved(Object.assign(new Workbook(), {})), 'xl/workbook.xml')).toBeTruthy();
    const wb = new Workbook();
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic({ clip: 'roundRect', clipAdj: adj }), pic({ clip: 'ellipse', clipAdj: adj, at: { row: 5, col: 1, dx: 0, dy: 0 } })]); });
    const dr = text(await saved(wb), 'xl/drawings/drawing1.xml');
    expect(dr).toContain('<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 40000"/></a:avLst></a:prstGeom>');
    expect(dr).toContain('<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>');
  });

  it('writes only plain adjust values into a file (a crafted guide is left out)', async () => {
    const wb = new Workbook();
    wb.edit('add', () => { wb.sheet.setInput(0, 0, 'x'); wb.sheet.setObjects([pic({ clip: 'roundRect', clipAdj: { prst: 'roundRect', gd: '<a:gd name="x" fmla="val 1"/><evil/>' } })]); });
    const dr = text(await saved(wb), 'xl/drawings/drawing1.xml');
    expect(dr).not.toContain('<evil/>');
  });

  it('keeps the adjust values of a Word or PowerPoint picture cut to a shape', () => {
    const spPr = parse(`<spPr xmlns:a="${A}"><a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 25000"/><a:gd name="hf" fmla="val +105146"/></a:avLst></a:prstGeom></spPr>`).documentElement;
    const got = readPictureFx(null, spPr);
    expect(got.fx?.shape).toBe('star5');
    expect(got.fx?.shapeAdj).toEqual({ prst: 'star5', gd: '<a:gd name="adj" fmla="val 25000"/><a:gd name="hf" fmla="val 105146"/>' });
    const xml = pictureGeomXml(got.fx, '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>');
    expect(xml).toBe('<a:prstGeom prst="star5"><a:avLst><a:gd name="adj" fmla="val 25000"/><a:gd name="hf" fmla="val 105146"/></a:avLst></a:prstGeom>');
    // (not under another shape, which the values were not made for)
    const other: PictureFx = { ...got.fx!, shape: 'ellipse' };
    expect(pictureGeomXml(other, '')).toBe('<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>');
  });

});

describe('Excel lows ▸ pictures cut to a shape that is not drawn', () => {
  it('says so when an Excel picture is cut to a shape that is not drawn here, or one drawn by hand', async () => {
    const f = await withPicture({}, (t) => t.replace(/<a:prstGeom prst="rect"><a:avLst\/><\/a:prstGeom>/, '<a:prstGeom prst="notARealPreset"><a:avLst/></a:prstGeom>'));
    expect(text(f, 'xl/drawings/drawing1.xml')).toContain('notARealPreset');
    const { warnings, book } = await reopen(f);
    expect(book.sheet.objects[0].clip).toBeUndefined();
    expect(warnings.join(' ')).toContain('Crop to Shape of 1 picture');
    const hand = await withPicture({}, (t) => t.replace(/<a:prstGeom prst="rect"><a:avLst\/><\/a:prstGeom>/, '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst/></a:custGeom>'));
    expect((await reopen(hand)).warnings.join(' ')).toContain('Crop to Shape of 1 picture');
    // (a plain rectangle says nothing)
    const plain = await withPicture({});
    expect((await reopen(plain)).warnings.join(' ')).not.toContain('Crop to Shape');
  });

  it('tells a shape not drawn here from the ones that are, in a Word or PowerPoint picture', () => {
    const reshaped = (geom: string) => readPictureFx(null, parse(`<spPr xmlns:a="${A}">${geom}</spPr>`).documentElement).reshaped === true;
    expect(reshaped('<a:prstGeom prst="notARealPreset"><a:avLst/></a:prstGeom>')).toBe(true);
    expect(reshaped('<a:custGeom><a:pathLst/></a:custGeom>')).toBe(true);
    for (const known of ['rect', 'roundRect', 'ellipse', 'star5']) expect(reshaped(`<a:prstGeom prst="${known}"><a:avLst/></a:prstGeom>`)).toBe(false);
  });

  it('says so when a PowerPoint picture is cut to a shape that is not drawn here', async () => {
    const doc = new Doc();
    doc.bulk(() => doc.addShape({ kind: 'picture', x1: 20, y1: 30, x2: 100, y2: 80, src: PNG, px: { w: 1, h: 1 }, fx: { shape: 'ellipse' } } as Parameters<Doc['addShape']>[0]));
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return new Uint8Array(0); } };
    const files = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts));
    const slide = 'ppt/slides/slide1.xml';
    expect(text(files, slide)).toContain('prst="ellipse"');
    expect(readPptx(zipSync(files)).warnings.join(' ')).not.toContain('Crop to Shape');
    files[slide] = strToU8(text(files, slide).replace('prst="ellipse"', 'prst="notARealPreset"'));
    expect(readPptx(zipSync(files)).warnings.join(' ')).toContain('Crop to Shape');
  });

  it('says so when a Word picture is cut to a shape that is not drawn here', async () => {
    const deps: DocxDeps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(0); } };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N = paraFromStyle(d.styles.Normal, {});
    const t: DocText = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'a\n' }, objectRun(1, n), { ...n, text: '\nb' }]), paras: [N, N, N], objects: { 1: { kind: 'picture', src: PNG, w: 100, h: 60, fx: { shape: 'ellipse' } } } };
    const f: Files = {};
    for (const [k, v] of Object.entries(unzipSync(await writeDocx(t, deps)))) f[k] = copyOf(v);
    expect(text(f, 'word/document.xml')).toContain('prst="ellipse"');
    expect((await readDocx(zipSync(f))).warnings.join(' ')).not.toContain('Crop to Shape');
    edit(f, 'word/document.xml', (x) => x.replace('prst="ellipse"', 'prst="notARealPreset"'));
    expect((await readDocx(zipSync(f))).warnings.join(' ')).toContain('Crop to Shape');
  });
});

describe('Excel lows ▸ flipped pictures', () => {
  it('draws a flipped picture and its clip shape flipped', () => {
    const svg = objectSvg(pic({ clip: 'rightArrow', flipH: true }));
    expect(svg).toContain('transform="translate(120 0) scale(-1 1)"');
    const both = objectSvg(pic({ clip: 'rightArrow', flipH: true, flipV: true }));
    expect(both).toContain('transform="translate(120 80) scale(-1 -1)"');
    expect(objectSvg(pic({ clip: 'rightArrow' }))).not.toContain('scale(');
  });

  it('draws a flipped picture mirrored on the sheet, its clip shape with it', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(100);
    const quiet = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => quiet as never);
    const host = new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const view = new SheetView(root, host);
      const run = (o: SheetObject): string[] => {
        const ops: string[] = [];
        const ctx = new Proxy({}, { get: (_t, k) => (..._a: unknown[]) => { ops.push(`${String(k)}${k === 'scale' ? `(${_a.join(',')})` : ''}`); }, set: () => true }) as unknown as CanvasRenderingContext2D;
        view.paintObject(ctx, o, 1);
        return ops;
      };
      const flipped = run(pic({ w: 120, h: 80, clip: 'ellipse', flipH: true }));
      expect(flipped).toContain('scale(-1,1)');
      // (mirrored before the clip is set and the picture drawn, so both are)
      expect(flipped.indexOf('scale(-1,1)')).toBeLessThan(flipped.indexOf('clip'));
      expect(flipped.indexOf('scale(-1,1)')).toBeLessThan(flipped.indexOf('drawImage'));
      expect(run(pic({ w: 120, h: 80, clip: 'ellipse' })).some((op) => op.startsWith('scale'))).toBe(false);
    } finally {
      root.remove();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});

describe('Excel lows ▸ a picture\'s printed SVG', () => {
  it('gives the same SVG each time a clipped picture is made', () => {
    const o = pic({ clip: 'ellipse' });
    expect(objectSvg(o)).toBe(objectSvg(o));
    expect(objectSvg(o)).toContain('clip-path="url(#sh-clip-');
  });

  it('names the clip of each picture for the picture, so two pages put together do not share one', () => {
    const a = pic({ clip: 'ellipse' }), b = pic({ clip: 'ellipse' });
    const id = (svg: string) => /clipPath id="([^"]+)"/.exec(svg)![1];
    expect(id(objectSvg(a))).toContain(`sh-clip-${a.id}-`);
    expect(id(objectSvg(a))).not.toBe(id(objectSvg(b)));
  });

  it('gives the same SVG each time a drawing with a cropped picture is made, and writes a shared clip once', () => {
    const image = (x: number): Item => ({ kind: 'image', src: PNG, x, y: 0, w: 40, h: 30, crop: { l: 0.1, t: 0, r: 0, b: 0 } } as Item);
    const items = [image(0), image(0), image(60)];
    const box = { x1: 0, y1: 0, x2: 120, y2: 40 };
    const once = itemsToSvg(items, box);
    expect(itemsToSvg(items, box)).toBe(once);
    // (two pictures cut alike share the one clip; the third has its own)
    expect(once.match(/<clipPath /g)).toHaveLength(2);
  });
});

// ---------------------------------------------------------------- ChemDraw objects made once

const structure = (x: number): Contents => ({
  atoms: [{ id: 1, x: 0, y: 0, element: 'C' } as Contents['atoms'][number], { id: 2, x, y: 0, element: 'C' } as Contents['atoms'][number]],
  bonds: [{ id: 1, a1: 1, a2: 2, order: 1 } as Contents['bonds'][number]],
  captions: [], arrows: [], shapes: [],
});
const CDX_HEAD = [0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 0x04, 0x03, 0x02, 0x01];

describe('Excel lows ▸ a repeated structure in a Word or PowerPoint file', () => {
  it('draws and converts a structure used three times in a Word file once, and still writes three objects', async () => {
    const calls = { picture: 0, cdx: 0 };
    const PNGB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const deps: DocxDeps = {
      async picture() { calls.picture++; return { png: PNGB, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', w: 80, h: 40, emf: new Uint8Array([1, 0, 0, 0]) }; },
      async svgToPng() { return PNGB; },
      cdx: (c) => { calls.cdx++; return new Uint8Array([...CDX_HEAD, c.atoms[1].x, 0, 0, 0, 0]); },
      chemdrawObjects: true,
    };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'a\n' }, objectRun(1, n), { ...n, text: '\n' }, objectRun(2, n), { ...n, text: '\n' }, objectRun(3, n), { ...n, text: '\n' }, objectRun(4, n)];
    const N = paraFromStyle(d.styles.Normal, {});
    const same = (): DocObject => ({ kind: 'drawing', contents: structure(20) });
    const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N, N, N], objects: { 1: same(), 2: same(), 3: same(), 4: { kind: 'drawing', contents: structure(30) } } };
    const parts = unzipSync(await writeDocx(t, deps));
    expect(Object.keys(parts).filter((k) => /^word\/embeddings\/oleObject\d+\.bin$/.test(k))).toHaveLength(4);
    // (two different structures: two pictures and two conversions)
    expect(calls.picture).toBe(2);
    expect(calls.cdx).toBe(2);
  });

  it('converts a structure on two slides to CDX once, and still writes an object on each', async () => {
    const PPT_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const drawn = { n: 0 };
    const opts: PptxOptions = {
      async picture(doc) {
        drawn.n++;
        const b = boxOf([...doc.atoms.values()]);
        return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PPT_PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
      },
      async svgToPng() { return PPT_PNG; },
      chemdrawObjects: true,
    };
    const slide = (): Doc => { const d = new Doc(); d.edit('Draw', () => { const a = d.addAtom(300, 300), b = d.addAtom(320, 300); d.addBond(a.id, b.id, 1); }); return d; };
    cdxCalls.n = 0;
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: slide(), notes: '' }, { layout: 'blank', doc: slide(), notes: '' }] }, opts);
    const r = new PackageReader(bytes);
    const objects = r.names().filter((n) => /^ppt\/embeddings\/oleObject\d+\.bin$/.test(n));
    expect(objects).toHaveLength(2);
    expect(cdxCalls.n).toBe(1);
    // (the picture too is drawn once for the same structure)
    expect(drawn.n).toBe(1);
  });

  it('asks for a structure\'s picture again after one that could not be drawn, and gives that use the gray stand-in', async () => {
    const PPT_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const asked = { n: 0 };
    const notes: string[] = [];
    const opts: PptxOptions = {
      async picture(doc) {
        // (the first time nothing is made; the second time it is)
        if (asked.n++ === 0) return null;
        const b = boxOf([...doc.atoms.values()]);
        return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PPT_PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } };
      },
      async svgToPng() { return PPT_PNG; },
      notes,
    };
    const slide = (): Doc => { const d = new Doc(); d.edit('Draw', () => { const a = d.addAtom(300, 300), b = d.addAtom(320, 300); d.addBond(a.id, b.id, 1); }); return d; };
    const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: slide(), notes: '' }, { layout: 'blank', doc: slide(), notes: '' }] }, opts);
    expect(asked.n).toBe(2);
    expect(notes).toContain(PICTURE_STANDIN_NOTE);
    // (both structures are in the file: the first under the stand-in, the second drawn)
    const names = new PackageReader(bytes).names();
    expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(2);
    expect(names.filter((n) => /^ppt\/media\/.*\.png$/.test(n)).length).toBeGreaterThanOrEqual(2);
  });

  it('asks for a Word structure\'s picture again after one that could not be drawn, and says so for that use', async () => {
    const calls = { picture: 0 };
    const warned: string[] = [];
    const PNGB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const deps: DocxDeps = {
      async picture() { return calls.picture++ === 0 ? null : { png: PNGB, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', w: 80, h: 40 }; },
      async svgToPng() { return PNGB; },
      warn: (m) => { warned.push(m); },
    };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'a\n' }, objectRun(1, n), { ...n, text: '\n' }, objectRun(2, n)];
    const N = paraFromStyle(d.styles.Normal, {});
    const same = (): DocObject => ({ kind: 'drawing', contents: structure(20) });
    const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: same(), 2: same() } };
    await writeDocx(t, deps);
    expect(calls.picture).toBe(2);
    expect(warned).toContain(PICTURE_STANDIN_NOTE);
  });

  it('says what the converter said for each use of a structure it made ChemDraw data for once', async () => {
    const calls = { cdx: 0 };
    const warned: string[] = [];
    const PNGB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    const deps: DocxDeps = {
      async picture() { return { png: PNGB, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', w: 80, h: 40 }; },
      async svgToPng() { return PNGB; },
      cdx: (_c, _s, notes) => { calls.cdx++; notes.push('some bonds were drawn plainly'); return new Uint8Array([...CDX_HEAD, 1, 0, 0, 0, 0]); },
      warn: (m) => { warned.push(m); },
      chemdrawObjects: true,
    };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'a\n' }, objectRun(1, n), { ...n, text: '\n' }, objectRun(2, n)];
    const N = paraFromStyle(d.styles.Normal, {});
    const same = (): DocObject => ({ kind: 'drawing', contents: structure(20) });
    const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: same(), 2: same() } };
    await writeDocx(t, deps);
    expect(calls.cdx).toBe(1);
    expect(warned.filter((m) => m === 'Some bonds were drawn plainly.')).toHaveLength(2);
  });
});

describe('Excel lows ▸ pictures of Excel\'s embedded objects', () => {
  const bin = new Uint8Array([1, 2, 3]);
  const at = { col: 1, colOff: 0, row: 1, rowOff: 0 };
  const object = (ref: string, preview: number[]): KeptSheetOle => structureOle(ref, 'ChemDraw.Document.6.0', bin, { bytes: new Uint8Array(preview), ext: 'emf', type: 'image/x-emf' }, at, { ...at, col: 3, row: 3 }, { w: 40, h: 30 });
  const write = (...previews: number[][]): Package => {
    const pkg = new Package();
    writeSheetOle(pkg, previews.map((p, i) => object(`A${i + 1}`, p)), 'xl/worksheets/sheet1.xml', 'xl/drawings/vmlDrawing1.vml', 1025, { embedNo: 0, mediaNo: 0 });
    return pkg;
  };

  it('writes the same preview once for structures that look alike (pin)', () => {
    const pkg = write([5, 6, 7, 8], [5, 6, 7, 8]);
    expect(pkg.has('xl/media/image_ole1.emf')).toBe(true);
    expect(pkg.has('xl/media/image_ole2.emf')).toBe(false);
  });

  it('keeps two different previews apart even when their fingerprints are the same', () => {
    // (two 4-byte pictures with the same length and FNV-1a hash, found by search)
    const a = [40, 170, 69, 204], b = [112, 24, 157, 242];
    expect(bytesHash(new Uint8Array(a))).toBe(bytesHash(new Uint8Array(b)));
    const pkg = write(a, b);
    expect(pkg.has('xl/media/image_ole1.emf')).toBe(true);
    expect(pkg.has('xl/media/image_ole2.emf')).toBe(true);
  });
});

// ---------------------------------------------------------------- charts

/** A column chart part with one series whose categories are the multi-level reference `f` (with a cache of `lvls`, unless it is left out). */
function levelChart(f: string, lvls: string[] | null, axis = ''): string {
  const cache = lvls ? `<c:multiLvlStrCache><c:ptCount val="2"/>${lvls.join('')}</c:multiLvlStrCache>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Runs</c:v></c:tx>` +
    `<c:cat><c:multiLvlStrRef><c:f>${f}</c:f>${cache}</c:multiLvlStrRef></c:cat>` +
    `<c:val><c:numRef><c:f>Sheet1!$C$2:$C$3</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>` +
    `<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/>${axis}</c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
}
const LVLS = [`<c:lvl>${pt(0, 'THF')}${pt(1, 'Toluene')}</c:lvl>`, `<c:lvl>${pt(0, 'Pd')}</c:lvl>`];

describe('Excel lows ▸ a reference past the last cached column', () => {
  const chartOf = (...y: string[]): Chart => {
    const b = newChartBox('line');
    return { ...b.chart, series: y.map((f) => ({ ...b.chart.series[0], name: undefined, x: undefined, y: f })) } as Chart;
  };
  const cached = [{ ref: 'Sheet1!$A$1:$A$3', values: ['1', '2', '3'] }, { ref: 'Sheet1!$B$1:$B$3', values: ['4', '5', '6'] }, { ref: 'Sheet2!$A$1:$A$3', values: ['7', '8', '9'] }];

  it('keeps its own empty column, away from the next sheet\'s columns, where the sheets are kept where they are', () => {
    // (Sheet1 in A and B, Sheet2 in A put clear of it: references on Sheet1 to D and E have no cache, and must not read Sheet2's numbers)
    const chart = chartOf('=Sheet1!$B$1:$B$3', '=Sheet2!$A$1:$A$3', '=Sheet1!$D$1:$D$3', '=Sheet1!$E$1:$E$3');
    const back = boxFromCaches(chart, cached);
    const y = back.chart.series.map((x) => x.y);
    expect(y[2]).toBe('=Sheet1!$D$1:$D$3');
    // (a reference of its own: not the same column as the other one)
    expect(y[3]).toBe('=Sheet1!$E$1:$E$3');
    // (Sheet2's numbers are in a column of their own, past both)
    expect(colOf(y[1])).toBeGreaterThan(4);
    expect(back.cells[0][colOf(y[1])]).toBe('7');
  });

  it('keeps a reference before a later sheet\'s cached columns out of the sheets before it', () => {
    // (Sheet2's numbers are in D; a reference on Sheet2 to A has no cache and would have landed on Sheet1's A)
    const chart = chartOf('=Sheet1!$A$1:$A$3', '=Sheet2!$D$1:$D$3', '=Sheet2!$A$1:$A$3');
    const back = boxFromCaches(chart, [{ ref: 'Sheet1!$A$1:$A$3', values: ['1', '2', '3'] }, { ref: 'Sheet1!$B$1:$B$3', values: ['4', '5', '6'] }, { ref: 'Sheet2!$D$1:$D$3', values: ['7', '8', '9'] }]);
    const y = back.chart.series.map((x) => x.y);
    expect(back.cells[0][colOf(y[0])]).toBe('1');
    expect(back.cells[0][colOf(y[1])]).toBe('7');
    // (its own column, holding nothing)
    expect(back.cells[0][colOf(y[2])] ?? '').toBe('');
    expect(colOf(y[2])).not.toBe(colOf(y[0]));
    expect(colOf(y[2])).not.toBe(colOf(y[1]));
    expect(colOf(y[2])).toBeGreaterThanOrEqual(2);
  });

  it('keeps two such references apart where the sheets are closed up too', () => {
    // (60,000 rows with three empty columns between A and E: more padding than a box keeps where it is, so closed up)
    const n = 60_000;
    const a = (c: string) => `Sheet1!$${c}$1:$${c}$${n}`;
    const chart = chartOf(`=${a('E')}`, '=Sheet2!$A$1:$A$3', '=Sheet1!$G$1:$G$3', '=Sheet1!$H$1:$H$3');
    chart.series[0].x = `=${a('A')}`;
    const nums = Array.from({ length: n }, (_, i) => String(i + 1));
    const back = boxFromCaches(chart, [{ ref: a('A'), values: nums }, { ref: a('E'), values: nums }, { ref: 'Sheet2!$A$1:$A$3', values: ['7', '8', '9'] }]);
    const y = back.chart.series.map((x) => x.y);
    expect(y[0]).toBe(`=Sheet1!$C$1:$C$${n}`);
    // (G and H keep their distance from the run before them: E and F, each its own column, with Sheet2's numbers past both)
    expect(y[2]).toBe('=Sheet1!$E$1:$E$3');
    expect(y[3]).toBe('=Sheet1!$F$1:$F$3');
    expect(back.cells[0][colOf(y[1])]).toBe('7');
    expect(colOf(y[1])).toBeGreaterThan(colOf(y[3]));
  });
});

/** The column of the first reference in a formula, as an index. */
function colOf(f: string): number {
  const m = /!\$([A-Z]+)\$/.exec(f)!;
  return [...m[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

describe('Excel lows ▸ labels in one level', () => {
  it('keeps the outer levels of a chart set to show labels in one level, saves the setting back, and draws one level', () => {
    const got = readChartXml(parse(levelChart('Sheet1!$A$2:$B$3', LVLS, '<c:noMultiLvlLbl val="1"/>')), AT, 400, 300, 1)!;
    expect(got.chart.oneLevel).toBe(true);
    expect(got.chart.series[0].xLevels).toBe('=Sheet1!$A$2:$B$3');
    // (a regenerated save keeps the setting: Excel is not given the outer levels to show)
    expect(chartXml(got.chart, [])).toContain('<c:noMultiLvlLbl val="1"/>');
    const plain = readChartXml(parse(levelChart('Sheet1!$A$2:$B$3', LVLS)), AT, 400, 300, 1)!;
    expect(plain.chart.oneLevel).toBeUndefined();
    expect(chartXml(plain.chart, [])).toContain('<c:noMultiLvlLbl val="0"/>');
  });

  it('draws no outer level groups for a chart set to one level', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const texts: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 }) : k === 'fillText' ? (s: string) => { texts.push(s); } : k in o ? o[k as string] : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    const data = [{ name: 'Runs', xs: [1, 2], cats: ['THF', 'Toluene'], levels: [['Group A', '']], ys: [1, 2], color: '#000000', index: 0 }];
    const base = { id: 1, kind: 'column', at: AT, w: 300, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$2' }] } as Chart;
    drawChart(ctx, base, data, 300, 200);
    expect(texts).toContain('Group A');
    texts.length = 0;
    drawChart(ctx, { ...base, oneLevel: true }, data, 300, 200);
    expect(texts).not.toContain('Group A');
  });

  it('draws each label with its outer labels in front of it on one line, a group\'s label over every category it covers', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const { ctx, texts } = recorder();
    const data = [{ name: 'Runs', xs: [1, 2, 3], cats: ['THF', 'Toluene', 'THF'], levels: [['Pd', '', 'Ni']], ys: [1, 2, 3], color: '#000000', index: 0 }];
    const base = { id: 1, kind: 'column', at: AT, w: 400, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$3' }] } as Chart;
    drawChart(ctx, { ...base, oneLevel: true }, data, 400, 200);
    const shown = texts.map((t) => t.s);
    expect(shown).toContain('Pd THF');
    expect(shown).toContain('Pd Toluene');
    expect(shown).toContain('Ni THF');
  });

  it('has a Multi-level Category Labels check box in the chart settings that turns the outer levels on and off', () => {
    let chart = {
      id: 1, kind: 'column', at: AT, w: 300, h: 200, x: {}, y: {}, legend: 'right',
      series: [{ x: '=Data!$B$2:$B$3', xLevels: '=Data!$A$2:$B$3', y: '=Data!$C$2:$C$3' }],
    } as Chart;
    const wb = new Workbook(['Data']);
    const charts = new SheetCharts({ view: { sheet: wb.sheet, wb }, flash: () => {} } as never);
    charts.target = { get: () => chart, set: (c) => { chart = c; }, remove: () => {} };
    const row = () => charts.panel(chart).find((r) => r.firstElementChild?.firstChild?.textContent === 'Multi-level Category Labels');
    const box = row()!.querySelector('input')!;
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(chart.oneLevel).toBe(true);
    const again = row()!.querySelector('input')!;
    expect(again.checked).toBe(false);
    again.checked = true;
    again.dispatchEvent(new Event('change'));
    expect(chart.oneLevel).toBeUndefined();
    // (a chart whose categories have no outer levels has no such box)
    chart = { ...chart, series: [{ x: '=Data!$B$2:$B$3', y: '=Data!$C$2:$C$3' }] } as Chart;
    expect(row()).toBeUndefined();
  });

  it('takes the setting from Excel\'s file when it was changed there, and writes it back the same', async () => {
    const wb = new Workbook(['Data']);
    wb.edit('x', () => {
      [['Metal', 'Solvent', 'Runs'], ['Pd', 'THF', '1'], ['', 'Toluene', '2']].forEach((row, r) => row.forEach((t, c) => { if (t) wb.sheet.setInput(r, c, t); }));
      wb.sheet.setCharts([{ id: 1, kind: 'column', at: { row: 0, col: 4, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none', series: [{ name: 'Runs', x: '=Data!$B$2:$B$3', xLevels: '=Data!$A$2:$B$3', y: '=Data!$C$2:$C$3' }] } as Chart]);
    });
    const f = await saved(wb);
    const CHART = 'xl/charts/chart1.xml';
    expect(text(f, CHART)).toContain('<c:noMultiLvlLbl val="0"/>');
    // (the axis set to one level in Excel: our copy of the chart is taken as it is otherwise, and told so)
    edit(f, CHART, (t) => t.replace('<c:noMultiLvlLbl val="0"/>', '<c:noMultiLvlLbl val="1"/>'));
    const one = (await reopen(f)).book.sheets[0].charts[0];
    expect(one.oneLevel).toBe(true);
    expect(one.series[0].xLevels).toBe('=Data!$A$2:$B$3');
    // (and set back to all the levels in Excel)
    const g = await saved((await reopen(f)).book);
    expect(text(g, CHART)).toContain('<c:noMultiLvlLbl val="1"/>');
    edit(g, CHART, (t) => t.replace('<c:noMultiLvlLbl val="1"/>', '<c:noMultiLvlLbl val="0"/>'));
    expect((await reopen(g)).book.sheets[0].charts[0].oneLevel).toBeUndefined();
  });
});

describe('Excel lows ▸ levels with no cache', () => {
  it('reads a multi-level reference with no cache as every level its block has', () => {
    const got = readChartXml(parse(levelChart('Sheet1!$A$2:$B$3', null)), AT, 400, 300, 1)!;
    expect(got.chart.series[0].x).toBe('=Sheet1!$B$2:$B$3');
    expect(got.chart.series[0].xLevels).toBe('=Sheet1!$A$2:$B$3');
  });
});

/** A drawing context that records the text drawn, and where (its alignment as it was set). */
function recorder() {
  const texts: { s: string; x: number; align: string }[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (o, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5 })
      : k === 'fillText' ? (s: string, x: number) => { texts.push({ s, x, align: String(o.textAlign ?? 'left') }); }
      : k in o ? o[k as string] : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe('Excel lows ▸ group labels on a column chart', () => {
  it('keeps a long group label on a column chart inside the chart', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const { ctx, texts } = recorder();
    const long = 'A group label much too long for this small chart';
    const c = { id: 1, kind: 'column', at: AT, w: 150, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$3' }] } as Chart;
    drawChart(ctx, c, [{ name: 'Runs', xs: [1, 2, 3], cats: ['a', 'b', 'c'], levels: [[long, '', '']], ys: [1, 2, 3], color: '#000000', index: 0 }], 150, 200);
    const label = texts.find((t) => t.s.startsWith('A group'))!;
    expect(label).toBeDefined();
    // (drawn from its left edge: the text helper centers by moving the start)
    expect(label.x).toBeGreaterThanOrEqual(0);
    expect(label.x + label.s.length * 5).toBeLessThanOrEqual(150);
  });

  it('thins group labels from the places they are drawn at, once kept inside the chart', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const { ctx, texts } = recorder();
    const c = { id: 1, kind: 'column', at: AT, w: 160, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$3' }] } as Chart;
    // (two long labels over the first and last categories: each pushed in from its side, they would overlap, so one is left off)
    drawChart(ctx, c, [{ name: 'Runs', xs: [1, 2, 3], cats: ['a', 'b', 'c'], levels: [['Group label one', '', 'Group label two']], ys: [1, 2, 3], color: '#000000', index: 0 }], 160, 200);
    const groups = texts.filter((t) => t.s.startsWith('Group label'));
    for (const g of groups) {
      expect(g.x).toBeGreaterThanOrEqual(0);
      expect(g.x + g.s.length * 5).toBeLessThanOrEqual(160);
    }
    if (groups.length === 2) expect(groups[1].x).toBeGreaterThanOrEqual(groups[0].x + groups[0].s.length * 5);
  });
});

describe('Excel lows ▸ outer levels on a bar chart', () => {
  it('keeps the plot of a bar chart with several long outer levels inside the chart', async () => {
    const { drawChart } = await import('../src/render/chart-draw');
    const { ctx } = recorder();
    const long = (n: string) => `Group level ${n} with a very long label that is wider than its column`;
    const cats = ['Tetrahydrofuran solvent label', 'Toluene solvent label'];
    const c = { id: 1, kind: 'bar', at: AT, w: 300, h: 200, x: {}, y: {}, legend: 'none', series: [{ y: '=Data!$C$1:$C$2' }] } as Chart;
    const levels = [[long('1'), ''], [long('2'), ''], [long('3'), '']];
    const got = drawChart(ctx, c, [{ name: 'Runs', xs: [1, 2], cats, levels, ys: [1, 2], color: '#000000', index: 0 }], 300, 200);
    expect(got.plot.x + got.plot.w).toBeLessThanOrEqual(300);
    expect(got.plot.w).toBeGreaterThan(20);
  });
});

describe('Excel lows ▸ chart labels not brought up to date', () => {
  const strPart = (n: number) => `<?xml version="1.0"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart>` +
    Array.from({ length: n }, (_, i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:cat><c:strRef><c:f>Sheet1!$A$${i + 1}:$A$2</c:f><c:strCache><c:ptCount val="2"/>${pt(0, 'old')}${pt(1, 'old')}</c:strCache></c:strRef></c:cat>` +
      `<c:val><c:numRef><c:f>Sheet1!$B$1:$B$2</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>`).join('') +
    '</c:barChart></c:plotArea></c:chart></c:chartSpace>';

  it('leaves a single-level label cache past the characters a part may hold as it was, and says so', () => {
    const big = 'x'.repeat(Math.floor(MAX_LEVEL_CHARS * 0.6));
    const stale = vi.fn();
    const out = refreshChartCaches(strPart(2), (f, textual) => (textual ? [big, ''] : null), stale);
    // (the first series' labels brought up to date, the second's left as they were)
    expect(out.split(big).length - 1).toBe(1);
    expect(out).toContain('old');
    expect(out.length).toBeLessThan(MAX_LEVEL_CHARS * 0.9);
    expect(stale).toHaveBeenCalledTimes(1);
  });

  it('does not say a cache is out of date when it already holds the labels, whatever the budget', () => {
    const big = 'x'.repeat(Math.floor(MAX_LEVEL_CHARS * 0.6));
    const part = (labels: string) => `<?xml version="1.0"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart>` +
      [0, 1].map((i) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:cat><c:strRef><c:f>Sheet1!$A$1:$A$2</c:f><c:strCache><c:ptCount val="2"/>${pt(0, labels)}</c:strCache></c:strRef></c:cat></c:ser>`).join('') +
      '</c:barChart></c:plotArea></c:chart></c:chartSpace>';
    const stale = vi.fn();
    // (the first series' labels change and take most of the budget; the second's are the ones it has: nothing to bring up to date)
    refreshChartCaches(part(big), (_f, textual) => (textual ? [big, ''] : null), stale);
    expect(stale).not.toHaveBeenCalled();
  });

  it('says so when a level of a multi-level cache can\'t be read, and leaves that cache as it was', () => {
    const part = `<?xml version="1.0"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$2:$B$3</c:f><c:multiLvlStrCache><c:ptCount val="2"/>${LVLS.join('')}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    const stale = vi.fn();
    const out = refreshChartCaches(part, () => null, stale);
    expect(out).toContain('Toluene');
    expect(stale).toHaveBeenCalledTimes(1);
    // (readable and the same: nothing to say)
    const quiet = vi.fn();
    refreshChartCaches(part, (f) => (f.includes('$B$') ? ['THF', 'Toluene'] : ['Pd', null]), quiet);
    expect(quiet).not.toHaveBeenCalled();
  });

  it('brings a kept chart\'s labels up to date with one budget for its whole part (pin)', () => {
    // (the first series reads 600,000 labels, the second would take it past the million: left as it was)
    const ser = (i: number) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$1:$B$2</c:f><c:multiLvlStrCache><c:ptCount val="2"/>${LVLS.join('')}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat><c:val><c:numRef><c:f>Sheet1!$C$1:$C$2</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>`;
    const part = `<?xml version="1.0"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart>${ser(0)}${ser(1)}</c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    const stale = vi.fn();
    const out = refreshChartCaches(part, () => new Array<string | null>(600_000).fill(null), stale);
    expect(out).toContain('<c:ptCount val="600000"/>');
    expect(out).toContain('<c:ptCount val="2"/>');
    expect(stale).toHaveBeenCalledTimes(1);
  });
});

describe('Excel lows ▸ labels and names saved in a chart', () => {
  const column = (): Chart => {
    const b = newChartBox('column');
    return { ...b.chart, series: [{ ...b.chart.series[0], name: '=Sheet1!$B$1', x: '=Sheet1!$A$2:$A$3', y: '=Sheet1!$B$2:$B$3' }] } as Chart;
  };
  const big = 'y'.repeat(Math.floor(MAX_LEVEL_CHARS * 0.6));

  it('saves no more than the characters a chart may hold in its category labels and series names', () => {
    const data: SeriesData[] = [{ name: big, xs: [1, 2], cats: [big, big], ys: [1, 2], color: '#000000', index: 0 }];
    const out = chartXml(column(), data);
    expect(out.length).toBeLessThan(MAX_LEVEL_CHARS * 1.3);
  });

  it('counts the outer levels\' labels in the same total', () => {
    const chart = { ...column(), series: [{ ...column().series[0], x: '=Sheet1!$B$2:$B$3', xLevels: '=Sheet1!$A$2:$B$3' }] } as Chart;
    const data: SeriesData[] = [{ name: 'Runs', xs: [1, 2], cats: [big, ''], levels: [[big, big]], ys: [1, 2], color: '#000000', index: 0 }];
    expect(chartXml(chart, data).length).toBeLessThan(MAX_LEVEL_CHARS * 1.3);
  });

  it('limits the labels of a histogram or box and whisker chart the same way', () => {
    const chart = { ...column(), kind: 'box' } as Chart;
    const data: SeriesData[] = [{ name: big, xs: [1, 2], cats: [big, big], ys: [1, 2], color: '#000000', index: 0 }];
    expect(chartXml(chart, data).length).toBeLessThan(MAX_LEVEL_CHARS * 1.3);
  });
});

describe('Excel lows ▸ an error cell in a whole column', () => {
  it('brings every series\' levels up to date when an earlier one gave up at an error cell in a whole column', () => {
    // (three series: the first two's blocks are whole columns with an error cell at row 5, which give up; the third is small)
    const ser = (i: number, f: string) => `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:cat><c:multiLvlStrRef><c:f>${f}</c:f><c:multiLvlStrCache><c:ptCount val="2"/>${LVLS.join('')}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat><c:val><c:numRef><c:f>Sheet1!$C$1:$C$2</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}</c:numCache></c:numRef></c:val></c:ser>`;
    const part = `<?xml version="1.0"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart>${ser(0, 'Sheet1!$A$1:$B$1048576')}${ser(1, 'Sheet1!$A$1:$B$1048576')}${ser(2, 'Sheet1!$E$1:$F$2')}</c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    const out = refreshChartCaches(part, (f, _text, work) => {
      if (f.includes('1048576')) { if (work) work.cells = 5; return null; }
      return f.includes('$F$') ? ['NEW1', 'NEW2'] : ['Ni', null];
    });
    expect(out).toContain('NEW1');
  });
});

describe('Excel lows ▸ a Word chart edited past the point limit', () => {
  it('has a value put past the first 100,000 points, though those are unchanged, and says so when it only claims more', async () => {
    const PNGB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
    const deps: DocxDeps = { async picture() { return { png: PNGB, w: 80, h: 40 }; }, async svgToPng() { return PNGB; } };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
    const N = paraFromStyle(d.styles.Normal, {});
    const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 200, h: 120, chart: newChartBox('line') } } };
    const f: Files = {};
    for (const [k, v] of Object.entries(unzipSync(await writeDocx(t, deps)))) f[k] = copyOf(v);
    // unchanged: ours again, and nothing said
    const { warnings: none } = await readDocx(zipSync(f));
    expect(none.join(' ')).not.toContain('more data than can be kept');
    const whole = f['word/charts/chart1.xml'];
    // a point added far down, in Word: the first points are the same, but the chart was changed
    edit(f, 'word/charts/chart1.xml', (x) => x.replace(/(<c:numCache>(?:<c:formatCode>[^<]*<\/c:formatCode>)?)<c:ptCount val="\d+"\/>([\s\S]*?)<\/c:numCache>/, (_m, head: string, pts: string) => `${head}<c:ptCount val="100001"/>${pts}<c:pt idx="100000"><c:v>5</c:v></c:pt></c:numCache>`));
    edit(f, 'word/charts/chart1.xml', (x) => x.replace(/(<c:val><c:numRef><c:f>[^<]*:\$[A-Z]+\$)\d+/, '$1100002'));
    const far = await readDocx(zipSync(f));
    expect(far.warnings).toEqual(none);
    expect(Object.values(far.doc.objects).flatMap((o) => (o.kind === 'picture' && o.chart ? boxData(o.chart)[0].ys[100_000] : []))).toEqual([5]);
    f['word/charts/chart1.xml'] = whole;
    edit(f, 'word/charts/chart1.xml', (x) => x.replace(/<c:ptCount val="\d+"\/>/g, '<c:ptCount val="100001"/>'));
    const { warnings } = await readDocx(zipSync(f));
    expect(warnings).toContain('Some charts have more data than can be kept here, so some of their numbers were left out.');
  });
});
