// @vitest-environment jsdom
//
// Ink made in Word, PowerPoint and Excel (InkML in a part of the file): shown as ink here, and saved
// as the file had it while its lines are as they were; changed ones are saved as lines.
// The files are made here, with ink added as [MS-ODRAWXML] 2.1.4 and 2.2.2 and the W3C's InkML
// (Recommendation, 20 September 2011) describe it.

import { describe, it, expect } from 'vitest';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { inkLine, isPenInk } from '../src/design/ink';
import { newDocument, type DocText } from '../src/document/document';
import { inkObjectLine, isInkObject, recolorInk, removeInk, type InkObject } from '../src/document/ink-objects';
import { readDocx, writeDocx } from '../src/io/docx';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { readInkml, readOfficeInk, traceValues } from '../src/io/inkml';
import { isSheetInk, recolorSheetInk, sheetInkLine, type SheetInk } from '../src/sheet/sheet-ink';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { Workbook } from '../src/sheet/workbook';
import * as rt from '../src/richtext';

const INK_NS = 'http://www.w3.org/2003/InkML', EMU = 12700;
/** Two lines, a red pen's and a yellow highlighter's, in thousandths of a centimeter with the pen's pressure. */
const INK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<inkml:ink xmlns:inkml="${INK_NS}"><inkml:definitions>
<inkml:context xml:id="ctx0"><inkml:inkSource xml:id="src0"><inkml:traceFormat><inkml:channel name="X" type="integer" units="cm"/><inkml:channel name="Y" type="integer" units="cm"/><inkml:channel name="F" type="integer" max="32767" units="dev"/></inkml:traceFormat>
<inkml:channelProperties><inkml:channelProperty channel="X" name="resolution" value="1000" units="1/cm"/><inkml:channelProperty channel="Y" name="resolution" value="1000" units="1/cm"/><inkml:channelProperty channel="F" name="resolution" value="0" units="1/dev"/></inkml:channelProperties></inkml:inkSource></inkml:context>
<inkml:brush xml:id="br0"><inkml:brushProperty name="width" value="0.1" units="cm"/><inkml:brushProperty name="height" value="0.1" units="cm"/><inkml:brushProperty name="color" value="#E71224"/></inkml:brush>
<inkml:brush xml:id="br1"><inkml:brushProperty name="width" value="0.4" units="cm"/><inkml:brushProperty name="height" value="0.8" units="cm"/><inkml:brushProperty name="color" value="#FFFC00"/><inkml:brushProperty name="tip" value="rectangle"/><inkml:brushProperty name="rasterOp" value="maskPen"/></inkml:brush>
</inkml:definitions>
<inkml:trace contextRef="#ctx0" brushRef="#br0">1000 2000 9000,'1000'0'100,0 1000 0</inkml:trace>
<inkml:traceGroup><inkml:trace contextRef="#ctx0" brushRef="#br1">2000 4000 9000,'1000'0'0</inkml:trace></inkml:traceGroup></inkml:ink>`;
/** Its lines from their corner, in points: 1000 units to the centimeter. */
const CM = 72 / 2.54;
const LINES = [[[0, 0], [CM, 0], [CM, CM]], [[CM, 2 * CM], [CM * 2, 2 * CM]]];
const SIZE = Math.round(2 * CM * EMU);
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml';
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const root = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement;

type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
/** A file with an ink part added, related from `from`, and `put` making the change to that part that shows it. */
function withInk(bytes: Uint8Array, from: string, part: string, put: (xml: string) => string, ink = INK): Uint8Array {
  const f = unzipSync(bytes), rels = from.replace(/([^/]+)$/, '_rels/$1.rels');
  f[part] = strToU8(ink);
  f[from] = strToU8(put(text(f, from)));
  const rel = `<Relationship Id="rIdInk" Type="${REL}" Target="/${part}"/></Relationships>`;
  f[rels] = strToU8(f[rels] ? text(f, rels).replace('</Relationships>', rel) : `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel}`);
  f['[Content_Types].xml'] = strToU8(text(f, '[Content_Types].xml').replace('</Types>', `<Override PartName="/${part}" ContentType="application/inkml+xml"/></Types>`));
  return zipSync(f);
}
/** The ink parts of a saved file, each with what says so: its content type and a relationship. */
function inkParts(bytes: Uint8Array): string[] {
  const f = unzipSync(bytes), names = Object.keys(f).filter((n) => /\/ink\/ink\d+\.xml$/.test(n));
  for (const n of names) {
    expect(text(f, '[Content_Types].xml')).toContain(`<Override PartName="/${n}" ContentType="application/inkml+xml"/>`);
    expect(Object.keys(f).some((r) => r.endsWith('.rels') && text(f, r).includes(REL) && text(f, r).includes(n.slice(n.indexOf('ink/'))))).toBe(true);
  }
  return names.map((n) => text(f, n));
}
/** Every XML part can be read, and no drawing has two things with one id. */
function sound(bytes: Uint8Array, part: string): void {
  const f = unzipSync(bytes);
  for (const n of Object.keys(f)) if (/\.(xml|rels)$/.test(n)) expect([n, root(text(f, n)).getElementsByTagName('parsererror').length]).toEqual([n, 0]);
  const ids = [...root(text(f, part)).getElementsByTagNameNS('*', part.startsWith('word') ? 'docPr' : 'cNvPr')].map((e) => e.getAttribute('id'));
  expect(new Set(ids).size).toBe(ids.length);
}
const traces = (xml: string) => [...root(xml).getElementsByTagNameNS(INK_NS, 'trace')].map((t) => t.textContent);
const near = (got: { x: number; y: number }[], want: number[][], x = 0, y = 0) => {
  expect(got.length).toBe(want.length);
  got.forEach((p, i) => { expect(Math.abs(p.x - want[i][0] - x)).toBeLessThan(0.15); expect(Math.abs(p.y - want[i][1] - y)).toBeLessThan(0.15); });
};

describe('InkML', () => {
  it('reads explicit values, differences and differences of differences, each going on until the next mark (InkML 3.2.1)', () => {
    expect(traceValues('1125 18432,\'23\'43,"7"-8,3-5,7 -3,6 2,6 8,3 6', 2)).toEqual([
      // (the Recommendation's own example, its button channels left out)
      [1125, 18432], [1148, 18475], [1178, 18510], [1211, 18540], [1251, 18567], [1297, 18596], [1349, 18633], [1404, 18676],
    ]);
    expect(traceValues('10 20, * 21, \'5 !*, * *', 2)).toEqual([[10, 20], [10, 21], [15, 21], [20, 21]]);
    expect(traceValues('.5 -1.5,#1F -#a', 2)).toEqual([[0.5, -1.5], [31, -10]]);
  });

  it('reads each line in its pen: color, thickness and a highlighter\'s transparency', () => {
    const got = readInkml(root(INK));
    expect(got.map((s) => [s.look.color, Math.round(s.look.width * 100) / 100, s.look.transparency, s.highlighter])).toEqual([['#e71224', 2.83, 0, false], ['#fffc00', 22.68, 0.5, true]]);
  });

  it.each([
    ['nothing', ''], ['another kind of part', '<a/>'], ['no lines', `<ink xmlns="${INK_NS}"/>`], ['a line of words', `<ink xmlns="${INK_NS}"><trace>far away</trace></ink>`],
    ['places past any number', `<ink xmlns="${INK_NS}"><trace>${'9'.repeat(400)} 1, 2 2</trace></ink>`],
    ['no place across', INK.replace(/name="X"/, 'name="Z"')],
  ])('is no ink with %s', (_n, xml) => {
    expect(readOfficeInk(xml ? root(xml) : null, xml, { w: 10, h: 10 })).toBe(null);
  });

  it('is turned and flipped with its box', () => {
    const at = (box: object) => {
      const p = readOfficeInk(root(INK), INK, { w: 2 * CM, h: 2 * CM, ...box })!.pieces[0];
      return inkLine({ kind: 'geo', geo: p.geo, x1: p.x, y1: p.y, x2: p.x + p.w, y2: p.y + p.h })!.pts;
    };
    near(at({}), LINES[0]);
    near(at({ flipH: true }), LINES[0].map(([x, y]) => [2 * CM - x, y]));
    near(at({ rot: 90 }), LINES[0].map(([x, y]) => [2 * CM - y, x]));
  });
});

describe('ink made in Word', () => {
  const picture = { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) };
  const file = async (ink = INK, box = 'anchor') => {
    const place = box === 'anchor'
      ? '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251659264" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>1270000</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>2540000</wp:posOffset></wp:positionV>'
      : '<wp:inline distT="0" distB="0" distL="0" distR="0">';
    const run = `<w:r><mc:AlternateContent><mc:Choice xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordprocessingInk" Requires="wpi"><w:drawing>${place}<wp:extent cx="${SIZE}" cy="${SIZE}"/>${box === 'anchor' ? '<wp:wrapNone/>' : ''}<wp:docPr id="901" name="Ink 1"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingInk"><w14:contentPart bwMode="auto" r:id="rIdInk"><w14:nvContentPartPr><w14:cNvContentPartPr/></w14:nvContentPartPr><w14:xfrm><a:off x="0" y="0"/><a:ext cx="${SIZE}" cy="${SIZE}"/></w14:xfrm></w14:contentPart></a:graphicData></a:graphic></wp:${box}></w:drawing></mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`;
    const bytes = await writeDocx({ ...newDocument(), runs: [{ text: 'Some text', size: 12 }] } as DocText, picture);
    return withInk(bytes, 'word/document.xml', 'word/ink/ink1.xml', (x) => x.replace('</w:p>', `${run}</w:p>`), ink);
  };
  const inks = (t: DocText) => Object.entries(t.objects).filter(([, o]) => isInkObject(o)).map(([id, o]) => ({ id: Number(id), o: o as InkObject }));
  const shown = (t: DocText) => inks(t).map(({ o }) => inkObjectLine(o, { x: o.float.x, y: o.float.y, w: o.w, h: o.h! }).pts);

  it('is ink here, where it was on the page, and is saved as the file had it', async () => {
    const { doc } = await readDocx(await file());
    expect(shown(doc).length).toBe(2);
    shown(doc).forEach((p, i) => near(p, LINES[i], 100, 200));
    const saved = await writeDocx(doc, picture);
    sound(saved, 'word/document.xml');
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    const again = (await readDocx(saved)).doc;
    shown(again).forEach((p, i) => near(p, LINES[i], 100, 200));
    expect(inkParts(await writeDocx(again, picture)).length).toBe(1);
  });

  it('moved as a whole is still that ink; recolored or with a line erased, it is saved as lines', async () => {
    const { doc } = await readDocx(await file());
    const moved = { ...doc, objects: Object.fromEntries(Object.entries(doc.objects).map(([id, o]) => [id, isInkObject(o) ? { ...o, float: { ...o.float, x: o.float.x + 30 } } : o])) } as DocText;
    const saved = await writeDocx(moved, picture);
    expect(inkParts(saved).length).toBe(1);
    shown((await readDocx(saved)).doc).forEach((p, i) => near(p, LINES[i], 130, 200));
    const [a, b] = inks(doc);
    const red = await writeDocx(recolorInk(doc, [b.id], { color: '#1e5bd8' }), picture);
    expect(inkParts(red).length).toBe(0);
    expect(inks((await readDocx(red)).doc).map(({ o }) => o.fill)).toEqual(['#e71224', '#1e5bd8']);
    const one = await writeDocx(removeInk({ t: doc, anchor: 0, focus: 0 }, [a.id]).t, picture);
    expect(inkParts(one).length).toBe(0);
    expect(inks((await readDocx(one)).doc).length).toBe(1);
  });

  it('damaged, or in line with the text, is left to its picture, and the text is kept', async () => {
    for (const bytes of [await file('<ink'), await file(`<ink xmlns="${INK_NS}"/>`), await file(INK, 'inline')]) {
      const { doc } = await readDocx(bytes);
      expect(inks(doc).length).toBe(0);
      expect(rt.plainText(doc.runs)).toContain('Some text');
    }
  });
});

describe('ink made in PowerPoint', () => {
  const deckOf = (docs: Doc[]) => {
    const d = new Deck(new Doc());
    d.load(docs.map((x) => d.makeSlide('blank', x.contents())), d.size, d.master);
    return writePptx({ size: d.size, master: d.master, slides: d.slides.map((x, i) => ({ layout: x.layout, doc: d.docOf(i), notes: x.notes })) } as never, { async picture() { return null; } } as never, () => 0);
  };
  const file = async (ink = INK) => withInk(await deckOf([new Doc()]), 'ppt/slides/slide1.xml', 'ppt/ink/ink1.xml', (x) => x.replace('</p:spTree>',
    `<mc:AlternateContent ${MC}><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14"><p:contentPart p14:bwMode="auto" r:id="rIdInk"><p14:nvContentPartPr><p14:cNvPr id="77" name="Ink 76"/><p14:cNvContentPartPr/><p14:nvPr/></p14:nvContentPartPr>`
    + `<p14:xfrm><a:off x="1270000" y="2540000"/><a:ext cx="${SIZE}" cy="${SIZE}"/></p14:xfrm></p:contentPart></mc:Choice><mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="77" name="Plain"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="127000" cy="127000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp></mc:Fallback></mc:AlternateContent></p:spTree>`), ink);
  const open = (bytes: Uint8Array) => { const d = new Doc(); d.restoreContents(readPptx(bytes).slides[0].contents); return d; };
  const inks = (d: Doc) => [...d.shapes.values()].filter(isPenInk);

  it('is ink here, where it was on the slide, and is saved as the file had it', async () => {
    const d = open(await file());
    expect(d.shapes.size).toBe(2);
    expect(inks(d).map((s) => s.name)).toEqual(['Ink', 'Highlighter ink']);
    inks(d).forEach((s, i) => near(inkLine(s)!.pts, LINES[i], 100, 200));
    const saved = await deckOf([d]);
    sound(saved, 'ppt/slides/slide1.xml');
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    inks(open(saved)).forEach((s, i) => near(inkLine(s)!.pts, LINES[i], 100, 200));
    expect(inks(open(saved)).length).toBe(2);
  });

  it('with one line moved is saved as lines, and is ink again', async () => {
    const d = open(await file()), s = inks(d)[1];
    d.edit('Move', () => d.updateShape(s.id, { x1: s.x1 + 40, x2: s.x2 + 40 }));
    const saved = await deckOf([d]);
    expect(inkParts(saved).length).toBe(0);
    near(inkLine(inks(open(saved))[1])!.pts, LINES[1], 140, 200);
  });

  it('damaged is what the file has for programs that don\'t know ink', async () => {
    const d = open(await file('<ink'));
    expect(inks(d).length).toBe(0);
    expect(d.shapes.size).toBe(1);
  });
});

describe('ink made in Excel', () => {
  const book = () => {
    const b = new Workbook();
    b.sheets[0].objects = [{ id: 900001, kind: 'shape', shape: 'rect', at: { row: 30, col: 1, dx: 0, dy: 0 }, w: 40, h: 40 }];
    return b;
  };
  const save = (b: Workbook) => writeXlsx(b, {} as never);
  const DRAWING = 'xl/drawings/drawing1.xml';
  const file = async (ink = INK) => withInk(await save(book()), DRAWING, 'xl/ink/ink1.xml', (x) => x.replace('</xdr:wsDr>',
    `<xdr:oneCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from><xdr:ext cx="${SIZE}" cy="${SIZE}"/><mc:AlternateContent ${MC}><mc:Choice xmlns:xdr14="http://schemas.microsoft.com/office/excel/2010/spreadsheetDrawing" Requires="xdr14">`
    + `<xdr:contentPart bwMode="auto" r:id="rIdInk"><xdr14:nvContentPartPr><xdr14:cNvPr id="77" name="Ink 76"/><xdr14:cNvContentPartPr/></xdr14:nvContentPartPr><xdr14:nvPr macro=""/><xdr14:xfrm><a:off x="0" y="0"/><a:ext cx="${SIZE}" cy="${SIZE}"/></xdr14:xfrm></xdr:contentPart></mc:Choice><mc:Fallback/></mc:AlternateContent><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`), ink);
  const open = async (bytes: Uint8Array) => (await readXlsx(bytes)).book;
  const inks = (b: Workbook) => b.sheets[0].objects!.filter(isSheetInk);
  /** A line's points on the sheet, in points, from the corner of the ink's own place. */
  const shown = (b: Workbook, o: SheetInk) => {
    const s = b.sheets[0], sum = (n: number, of: (i: number) => number) => Array.from({ length: n }, (_, i) => of(i)).reduce((a, v) => a + v, 0);
    const x = sum(o.at.col, (c) => s.colWidths.get(c) ?? DEFAULT_COL_W) + o.at.dx, y = sum(o.at.row, (r) => s.rowHeights.get(r) ?? DEFAULT_ROW_H) + o.at.dy;
    return sheetInkLine(o).pts.map((p) => ({ x: p.x + x * 0.75, y: p.y + y * 0.75 }));
  };

  it('is ink over the cells it was over, and is saved as the file had it', async () => {
    const b = await open(await file()), got = inks(b).map((o) => shown(b, o));
    expect(got.length).toBe(2);
    const [x, y] = [got[0][0].x, got[0][0].y];
    got.forEach((p, i) => near(p, LINES[i], x, y));
    expect(inks(b).every((o) => o.placement === 'oneCell')).toBe(true);
    const saved = await save(b);
    sound(saved, DRAWING);
    expect(inkParts(saved).map(traces)).toEqual([traces(INK)]);
    const c = await open(saved);
    expect(c.sheets[0].objects!.length).toBe(3);
    inks(c).forEach((o, i) => near(shown(c, o), LINES[i], x, y));
  });

  it('recolored is saved as lines, and is ink again', async () => {
    const b = await open(await file()), [one] = inks(b);
    b.sheets[0].objects = b.sheets[0].objects!.map((o) => (o === one ? recolorSheetInk(one, { color: '#2e8b57' }) : o));
    const saved = await save(b);
    expect(inkParts(saved).length).toBe(0);
    expect(inks(await open(saved)).map((o) => o.line)).toEqual(['#2e8b57', '#fffc00']);
  });

  it('damaged is counted as a picture that is not shown, and the rest is read', async () => {
    const b = await open(await file('<ink'));
    expect(b.sheets[0].objects!.length).toBe(1);
  });
});
