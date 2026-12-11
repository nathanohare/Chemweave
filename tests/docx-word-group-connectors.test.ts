// @vitest-environment jsdom
//
// A group of Word's shapes (wpg:wgp, [MS-ODRAWXML] 2.4), as a diagram changed in Word opens: its
// connectors (prstGeom straightConnector1 and bentConnector3, ECMA-376 Part 1, 20.1.10.56, drawn
// as presetShapeDefinitions.xml has them) come in as arrows with Word's line ends (20.1.8.38
// headEnd, 20.1.8.57 tailEnd), a shape of its own geometry (20.1.9.8 custGeom) as a freeform, its
// boxes keep their height, and a group aligned on the page (20.4.3.1 align) keeps each member's
// own place in it. Built here as Word writes them.

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { bezPoints } from '../src/objects';
import type { DocObject } from '../src/document/document';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const EMU = 12700;

/** A Letter page with 1 in margins: 12240 − 2 × 1440 twips = 468 pt of text width. */
function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
}

const xf = (x: number, y: number, w: number, h: number, more = '') => `<a:xfrm${more}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const box = (id: number, text: string, x: number, anchor: string) => `<wps:wsp><wps:cNvPr id="${id}" name="Box ${id}"/><wps:cNvSpPr/><wps:spPr>${xf(x, 0, 100, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="DDEEFF"/></a:solidFill></wps:spPr>`
  + `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr${anchor}/></wps:wsp>`;
const line = '<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:tailEnd type="triangle"/></a:ln>';
/** A straight arrow from (100, 20) to (200, 20), as a connector between the boxes. */
const straight = `<wps:wsp><wps:cNvPr id="3" name="Straight Arrow Connector 3"/><wps:cNvCnPr/><wps:spPr>${xf(100, 20, 100, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom>${line}</wps:spPr><wps:bodyPr/></wps:wsp>`;
/** An elbow arrow from (50, 40) to (250, 80): along to x = 150 (adj1 50%), down, then along. */
const bent = `<wps:wsp><wps:cNvPr id="4" name="Elbow Connector 4"/><wps:cNvCnPr/><wps:spPr>${xf(50, 40, 200, 40)}<a:prstGeom prst="bentConnector3"><a:avLst/></a:prstGeom>${line.replace('000000', '2F5597')}</wps:spPr><wps:bodyPr/></wps:wsp>`;
/** A red triangle of its own geometry, 40 × 30 pt at (120, 60). */
const tri = `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(120, 60, 40, 30)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
  + `<a:path w="${40 * EMU}" h="${30 * EMU}"><a:moveTo><a:pt x="0" y="${30 * EMU}"/></a:moveTo><a:lnTo><a:pt x="${20 * EMU}" y="0"/></a:lnTo><a:lnTo><a:pt x="${40 * EMU}" y="${30 * EMU}"/></a:lnTo><a:close/></a:path>`
  + `</a:pathLst></a:custGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;

const group = (positionH: string, members: string) => `<w:p><w:r><w:drawing>`
  + `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
  + `<wp:simplePos x="0" y="0"/>${positionH}<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${300 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Group 9"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>`
  + `<wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${300 * EMU}" cy="${100 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${300 * EMU}" cy="${100 * EMU}"/></a:xfrm></wpg:grpSpPr>`
  + members + `</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const AT_LEFT = '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>';
const diagram = group(AT_LEFT, box(1, 'Mix', 0, ' anchor="ctr"') + box(2, 'Heat', 200, '') + straight + bent + tri);

type Drawing = Extract<DocObject, { kind: 'drawing' }>;
type Box = Extract<DocObject, { kind: 'textbox' }>;
const text = (o: Box) => o.runs.map((r) => r.text).join('');
/** Where a point of a figure's drawing is, from the group's top left (the group sits at 0, 0). */
const onPage = (o: Drawing, p: { x: number; y: number }) => ({ x: o.float!.x - o.frame!.x + p.x, y: o.float!.y - o.frame!.y + p.y });

describe('A Word group\'s connectors, freeforms and boxes', () => {
  it('reads its connectors as arrows where Word draws them, with their heads and color', async () => {
    const { doc, warnings } = await readDocx(wordFile(diagram));
    const arrows = Object.values(doc.objects).filter((o): o is Drawing => o.kind === 'drawing' && o.contents.arrows.length === 1);
    expect(arrows).toHaveLength(2);
    const [s, b] = arrows;
    const sa = s.contents.arrows[0], ba = b.contents.arrows[0];
    // the straight one: from (100, 20) to its head at (200, 20), 1 pt wide
    expect(onPage(s, sa.tail).x).toBeCloseTo(100, 1);
    expect(onPage(s, sa.tail).y).toBeCloseTo(20, 1);
    expect(onPage(s, sa.head).x).toBeCloseTo(200, 1);
    expect(onPage(s, sa.head).y).toBeCloseTo(20, 1);
    expect(sa).toMatchObject({ headStyle: 'full', tailStyle: 'none', lineWidth: 1 });
    expect(sa.bez).toBeUndefined();
    // the elbow: from (50, 40) to (250, 80), through its corners at (150, 40) and (150, 80), in its color
    expect(onPage(b, ba.tail)).toEqual({ x: expect.closeTo(50, 1), y: expect.closeTo(40, 1) });
    expect(onPage(b, ba.head)).toEqual({ x: expect.closeTo(250, 1), y: expect.closeTo(80, 1) });
    const path = (bezPoints(ba) ?? []).map((p) => onPage(b, p));
    for (const corner of [{ x: 150, y: 40 }, { x: 150, y: 80 }]) expect(path.some((p) => Math.hypot(p.x - corner.x, p.y - corner.y) < 0.01)).toBe(true);
    expect(ba.color).toBe('#2f5597');
    // in the group with the rest
    const g = Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox')!.float.group;
    expect(g).toBeTypeOf('number');
    expect(arrows.every((o) => o.float?.group === g)).toBe(true);
    expect(warnings.some((w) => w.includes('drawn shapes were left out'))).toBe(false);
  });

  it('reads a shape of its own geometry as a freeform with its fill, where Word has it', async () => {
    const { doc } = await readDocx(wordFile(diagram));
    const free = Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox' && !!o.geo?.startsWith('path:'));
    expect(free).toMatchObject({ w: 40, h: 30, fill: '#ff0000', float: { x: 120, y: 60 } });
  });

  it('keeps the height of its plain boxes, a box with its text in the middle as a shape', async () => {
    const { doc } = await readDocx(wordFile(diagram));
    const boxes = Object.values(doc.objects).filter((o): o is Box => o.kind === 'textbox' && !o.geo?.startsWith('path:'));
    expect(boxes.find((o) => text(o) === 'Mix')).toMatchObject({ w: 100, h: 40, geo: 'rect' });
    const heat = boxes.find((o) => text(o) === 'Heat')!;
    expect(heat).toMatchObject({ w: 100, h: 40 });
    expect(heat.geo).toBeUndefined();
  });

  it('saves the arrows and opens them again', async () => {
    const { doc } = await readDocx(wordFile(diagram));
    const again = (await readDocx(await writeDocx(doc, deps))).doc;
    expect(Object.values(again.objects).filter((o) => o.kind === 'drawing' && o.contents.arrows.length === 1)).toHaveLength(2);
  });

  it('reads a shape the library has no shape for as a box with its fill, and says so, rather than leaving it out', async () => {
    // (a U-turn arrow, 20.1.10.56 uturnArrow, with no text)
    const uturn = `<wps:wsp><wps:cNvPr id="6" name="U-Turn Arrow 6"/><wps:cNvSpPr/><wps:spPr>${xf(0, 50, 60, 40)}<a:prstGeom prst="uturnArrow"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="00B050"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;
    const { doc, warnings } = await readDocx(wordFile(group(AT_LEFT, box(1, 'Mix', 0, '') + uturn)));
    expect(Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox' && o.fill === '#00b050')).toMatchObject({ geo: 'rect', w: 60, h: 40, float: { x: 0, y: 50 } });
    expect(warnings).toContain('Some Word shapes came in as boxes.');
    expect(warnings.some((w) => w.includes('drawn shapes were left out'))).toBe(false);
  });

  it('reads a connector on its own, not in a group, as an arrow', async () => {
    const lone = `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="4" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${AT_LEFT}<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
      + `<wp:extent cx="${100 * EMU}" cy="0"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="7" name="Straight Arrow Connector 7"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${straight.replace(xf(100, 20, 100, 0), xf(0, 0, 100, 0))}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
    const { doc, warnings } = await readDocx(wordFile(lone));
    const d = Object.values(doc.objects).find((o): o is Drawing => o.kind === 'drawing');
    expect(d?.contents.arrows).toHaveLength(1);
    expect(onPage(d!, d!.contents.arrows[0].head).x - onPage(d!, d!.contents.arrows[0].tail).x).toBeCloseTo(100, 1);
    expect(warnings.some((w) => w.includes('drawn shapes were left out'))).toBe(false);
  });

  it('keeps a connector in line with the text in the line', async () => {
    const inline = `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${100 * EMU}" cy="0"/><wp:docPr id="8" name="Straight Arrow Connector 8"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${straight.replace(xf(100, 20, 100, 0), xf(0, 0, 100, 0))}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    const { doc } = await readDocx(wordFile(inline));
    const d = Object.values(doc.objects).find((o): o is Drawing => o.kind === 'drawing');
    expect(d?.contents.arrows).toHaveLength(1);
    expect(d?.float).toBeUndefined();
  });

  it('places each member of a group centered on the page at its own place in it', async () => {
    const centered = group('<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>', box(1, 'Mix', 0, '') + box(2, 'Heat', 200, ''));
    const { doc } = await readDocx(wordFile(centered));
    const boxes = Object.values(doc.objects).filter((o): o is Box => o.kind === 'textbox');
    // (the 300 pt group centered in 468 pt of text width starts 84 pt in)
    expect(boxes.find((o) => text(o) === 'Mix')!.float).toMatchObject({ x: 84 });
    expect(boxes.find((o) => text(o) === 'Heat')!.float).toMatchObject({ x: 284 });
    expect(boxes.every((o) => o.float.align === undefined)).toBe(true);
  });
});
