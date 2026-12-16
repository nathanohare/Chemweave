// @vitest-environment jsdom
//
// Outside review after #1147 and #1149 merged: a Word freeform's arc with a sweep far past a whole
// turn (ECMA-376 Part 1, 20.1.9.3 arcTo; swAng in 60000ths of a degree) is read as one turn, not
// thousands of them, and a number too big to be one leaves the shape unread rather than hanging
// the reader; a Word group turned or flipped as a whole (its own a:xfrm, 20.1.7.6) turns and flips
// its connectors and moves its boxes with it, as it does its pictures; outer category labels are
// kept to MAX_LEVEL_CHARS characters in all, as a saved cache is; and a square block of category
// levels (21.2.2.115 multiLvlStrRef) runs the way its series' values run. Built here as Word and
// Excel write them.

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { wordShapePaths, MAX_PATH_POINTS } from '../src/io/word-shape-path';
import { pathPoints } from '../src/arrow-path';
import { ellipseArcPoints } from '../src/objects';
import { readDocx } from '../src/io/docx';
import { Workbook } from '../src/sheet/workbook';
import { chartData, MAX_LEVEL_CHARS, type Chart } from '../src/sheet/chart';
import * as xc from '../src/io/xlsx-chart';
import type { DocObject } from '../src/document/document';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const EMU = 12700;

/** A shape's spPr with one custom path: a move to (0, 0) and the steps given. */
function freeform(steps: string): Element {
  const xml = `<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${A}"><a:xfrm><a:off x="0" y="0"/><a:ext cx="${40 * EMU}" cy="${40 * EMU}"/></a:xfrm>`
    + `<a:custGeom><a:pathLst><a:path w="${40 * EMU}" h="${40 * EMU}"><a:moveTo><a:pt x="${40 * EMU}" y="${20 * EMU}"/></a:moveTo>${steps}</a:path></a:pathLst></a:custGeom></wps:spPr>`;
  return new DOMParser().parseFromString(xml, 'application/xml').documentElement;
}
const arc = (sw: string) => `<a:arcTo wR="${20 * EMU}" hR="${20 * EMU}" stAng="0" swAng="${sw}"/>`;

describe('a Word freeform arc with a hostile sweep (#1149 outside review, after merge)', () => {
  it('draws a sweep of a thousand turns as one turn, not thousands of curves', () => {
    const paths = wordShapePaths(freeform(arc(String(21600000 * 1000))), 40, 40, { w: 40 * EMU, h: 40 * EMU });
    // (one turn is four quarter curves: the start and 3 points each)
    expect(paths?.[0].pts.length).toBeLessThanOrEqual(13);
  });

  it('keeps where an arc of more than a turn ends, so the path goes on from there', () => {
    // (540 degrees from 0, on a circle about (20, 20): it ends at 180 degrees, (0, 20))
    const pts = wordShapePaths(freeform(arc(String(540 * 60000))), 40, 40, { w: 40 * EMU, h: 40 * EMU })![0].pts;
    expect(pts[pts.length - 1].x).toBeCloseTo(0, 3);
    expect(pts[pts.length - 1].y).toBeCloseTo(20, 3);
  });

  it('leaves a shape turned by a number too big to be one unread, rather than with no place', () => {
    const sp = freeform(arc('5400000'));
    sp.getElementsByTagNameNS(A, 'xfrm')[0].setAttribute('rot', '9'.repeat(400));
    const got = wordShapePaths(sp, 40, 40, { w: 40 * EMU, h: 40 * EMU });
    expect(got === null || got.every((p) => p.pts.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)))).toBe(true);
  });

  it('leaves a shape whose points land far off it (a path of a tiny size) unread', () => {
    const sp = freeform(`<a:lnTo><a:pt x="0" y="${40 * EMU}"/></a:lnTo>`);
    sp.getElementsByTagNameNS(A, 'path')[0].setAttribute('w', '1');
    expect(wordShapePaths(sp, 40, 40, { w: 40 * EMU, h: 40 * EMU })).toBeNull();
  });

  it('keeps no more than MAX_PATH_POINTS points of a shape with more, and says it cut it', () => {
    // (30,000 whole-turn arcs: 360,000 points)
    const got = wordShapePaths(freeform(arc('21600000').repeat(30000)), 40, 40, { w: 40 * EMU, h: 40 * EMU });
    expect(got?.cut).toBe(true);
    expect(got!.reduce((n, p) => n + p.pts.length, 0)).toBeLessThanOrEqual(MAX_PATH_POINTS);
  });
});

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + `xmlns:a="${A}" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" `
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
}
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const box = `<wps:wsp><wps:cNvPr id="1" name="Box 1"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill></wps:spPr>`
  + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Mix</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr anchor="ctr"/></wps:wsp>';
/** A straight arrow from (100, 20) to its head at (200, 20). */
const straight = `<wps:wsp><wps:cNvPr id="3" name="Straight Arrow Connector 3"/><wps:cNvCnPr/><wps:spPr>${xf(100, 20, 100, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>`
  + '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>';
/** A 300 × 100 pt group at the column's left, flipped left to right as a whole. */
const flipped = '<w:p><w:r><w:drawing>'
  + '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
  + '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
  + `<wp:extent cx="${300 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Group 9"/><wp:cNvGraphicFramePr/>`
  + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>'
  + `<wpg:grpSpPr><a:xfrm flipH="1"><a:off x="0" y="0"/><a:ext cx="${300 * EMU}" cy="${100 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${300 * EMU}" cy="${100 * EMU}"/></a:xfrm></wpg:grpSpPr>`
  + box + straight + '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';

type Drawing = Extract<DocObject, { kind: 'drawing' }>;
type Box = Extract<DocObject, { kind: 'textbox' }>;
const onPage = (o: Drawing, p: { x: number; y: number }) => ({ x: o.float!.x - o.frame!.x + p.x, y: o.float!.y - o.frame!.y + p.y });

const turned = flipped.replace('<a:xfrm flipH="1">', '<a:xfrm rot="5400000">');

describe('a Word group turned or flipped as a whole (#1149 outside review, after merge)', () => {
  it('turns its connectors with it a quarter turn about its middle', async () => {
    const { doc } = await readDocx(wordFile(turned));
    const arrow = Object.values(doc.objects).find((o): o is Drawing => o.kind === 'drawing' && o.contents.arrows.length === 1)!;
    const a = arrow.contents.arrows[0];
    // ((100, 20) to (200, 20) turned 90 degrees clockwise about (150, 50): (180, 0) to (180, 100))
    expect(onPage(arrow, a.tail)).toEqual({ x: expect.closeTo(180, 1), y: expect.closeTo(0, 1) });
    expect(onPage(arrow, a.head)).toEqual({ x: expect.closeTo(180, 1), y: expect.closeTo(100, 1) });
  });

  it('flips its connectors with it, as it does its pictures', async () => {
    const { doc } = await readDocx(wordFile(flipped));
    const arrow = Object.values(doc.objects).find((o): o is Drawing => o.kind === 'drawing' && o.contents.arrows.length === 1)!;
    const a = arrow.contents.arrows[0];
    // (from (200, 20) to its head at (100, 20): mirrored about the group's middle, x = 150)
    expect(onPage(arrow, a.tail).x).toBeCloseTo(200, 1);
    expect(onPage(arrow, a.head).x).toBeCloseTo(100, 1);
  });

  it('moves its boxes where the flip puts them', async () => {
    const { doc } = await readDocx(wordFile(flipped));
    const b = Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox')!;
    // (the box at 0 to 100 of 300 comes to 200 to 300)
    expect(b.float!.x).toBeCloseTo(200, 1);
  });
});

describe('a ChemDraw arc arrow with a hostile angle (parallel path of the Word arc, #1149 review)', () => {
  it('draws a circular arc of a thousand turns in a few pieces, not thousands', () => {
    const pts = pathPoints({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: 2000 * 2 * Math.PI } as never);
    // (at most 8 pieces of 3 points after the start)
    expect(pts.length).toBeLessThanOrEqual(25);
  });

  it('draws an arc of an ellipse of a thousand turns in no more than a turn\'s pieces', () => {
    const got = ellipseArcPoints({ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 10 }, { x: 20, y: 0 }, { x: 0, y: 10 }, 360 * 1000);
    expect(got).not.toBeNull();
    expect(got!.length).toBeLessThanOrEqual(13);
  });
});

describe('outer category labels kept to MAX_LEVEL_CHARS characters (#1147 outside review, after merge)', () => {
  it('leaves off an outer level whose labels would pass MAX_LEVEL_CHARS in all, so saving the chart can\'t write them out', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const rows = 1000, long = 'x'.repeat(20000);
    // (an outer level of 1,000 different 20,000-character labels: 20 million characters)
    wb.edit('x', () => { for (let r = 0; r < rows; r++) { s.setInput(r, 0, long + r); s.setInput(r, 1, `c${r}`); s.setInput(r, 2, String(r)); } });
    const c = { id: 1, kind: 'column', at: { r: 0, c: 5 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: `=Sheet1!$B$1:$B$${rows}`, xLevels: `=Sheet1!$A$1:$B$${rows}`, y: `=Sheet1!$C$1:$C$${rows}` }] } as unknown as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].cats).toHaveLength(rows);
    const chars = (d[0].levels ?? []).flat().reduce((t, x) => t + x.length, 0);
    expect(chars).toBeLessThanOrEqual(MAX_LEVEL_CHARS);
  });
});

describe('a square block of category levels (#1147 outside review, after merge)', () => {
  it('runs across the columns when its series\' values run across a row, so its labels don\'t swap on the way back', () => {
    // (two categories in two levels in A1:B2, plotted by rows: the values in C3:D3, the inner level the block's last row)
    const ser = new DOMParser().parseFromString(`<c:ser xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$1:$B$2</c:f></c:multiLvlStrRef></c:cat><c:val><c:numRef><c:f>Sheet1!$C$3:$D$3</c:f></c:numRef></c:val></c:ser>`, 'application/xml').documentElement;
    const multi = ser.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/chart', 'multiLvlStrRef')[0];
    const across = (xc as { seriesAcross?: (el: Element) => boolean | undefined }).seriesAcross?.(multi);
    expect(across).toBe(true);
    const b = xc.levelBlock('Sheet1!$A$1:$B$2', 2, 2, across);
    expect(b?.ref(0)).toBe('Sheet1!$A$2:$B$2');
    expect(b?.ref(1)).toBe('Sheet1!$A$1:$B$1');
  });

  it('still runs down the rows when the values run down a column', () => {
    expect(xc.levelBlock('Sheet1!$A$1:$B$2', 2, 2, false)?.ref(0)).toBe('Sheet1!$B$1:$B$2');
  });
});

describe('a Document figure laid out while its picture loads (#1147 outside review, after merge)', () => {
  it('is said once, so the document is laid out again when the picture has loaded, and before PDF export and print', async () => {
    const { FigurePictures } = await import('../src/document/' + 'figures');
    const { imageFor } = await import('../src/render/images');
    const { Doc } = await import('../src/model');
    const { newDocument } = await import('../src/document/document');
    const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    // (jsdom never finishes decoding it: it stays loading)
    imageFor(src);
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 30, src } as never));
    const figs = new FigurePictures();
    figs.size(d.contents(), newDocument().drawingStyle);
    expect(figs.takeLoadingSeen()).toBe(true);
    expect(figs.takeLoadingSeen()).toBe(false);
    // the app lays the document out again on it: when a picture has loaded, and before a PDF or print is made
    const { readFileSync } = await import('node:fs');
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main.split('figures.takeLoadingSeen()').length - 1).toBeGreaterThanOrEqual(3);
  });
});
