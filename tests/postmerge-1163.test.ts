// @vitest-environment jsdom
//
// Outside review of #1163 after it merged: a text box with an outline of its own geometry in a
// rotated Word group (ECMA-376 Part 1, 20.1.9.8 custGeom; 20.1.7.6 a group's xfrm) keeps its
// outline; a document not showing when a figure's picture loads is laid out again when it is shown;
// a curved arrow's sweep past a turn (a pasted drawing) is drawn as at most just under one; a
// ChemDraw arc on an ellipse keeps its angle in range; a chart's outer category levels past the
// character cap are kept without their text, and only kept levels use up the budget; a rotated Word
// group with no height places each connector where its turn has it; and a custom path whose size
// can't be read leaves the shape unread. Built here as Word, Excel and ChemDraw write them.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx';
import { readCdxml } from '../src/io/cdxml';
import { wordShapePaths } from '../src/io/word-shape-path';
import { pathPoints } from '../src/arrow-path';
import { Workbook } from '../src/sheet/workbook';
import { chartData, MAX_LEVEL_CHARS, type Chart } from '../src/sheet/chart';
import { refreshChartCaches } from '../src/io/xlsx-chart';
import type { DocObject } from '../src/document/document';
import { Doc } from '../src/model';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const EMU = 12700;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="${A}" `
  + 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

function wordFile(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  });
}
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
/** A group `w` × `h` pt at the column's left, its own xfrm given `xfAttrs`. */
const group = (w: number, h: number, xfAttrs: string, members: string) => '<w:p><w:r><w:drawing>'
  + '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
  + '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
  + `<wp:extent cx="${w * EMU}" cy="${h * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Group 9"/><wp:cNvGraphicFramePr/>`
  + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>'
  + `<wpg:grpSpPr><a:xfrm${xfAttrs}><a:off x="0" y="0"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm></wpg:grpSpPr>`
  + members + '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
/** A text box shaped as a triangle of its own geometry, 40 × 30 pt. */
const triBox = `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 40, 30)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
  + `<a:path w="${40 * EMU}" h="${30 * EMU}"><a:moveTo><a:pt x="0" y="${30 * EMU}"/></a:moveTo><a:lnTo><a:pt x="${20 * EMU}" y="0"/></a:lnTo><a:lnTo><a:pt x="${40 * EMU}" y="${30 * EMU}"/></a:lnTo><a:close/></a:path>`
  + '</a:pathLst></a:custGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>';
const line = (id: number, x: number) => `<wps:wsp><wps:cNvPr id="${id}" name="Straight Connector ${id}"/><wps:cNvCnPr/><wps:spPr>${xf(x, 0, 50, 0)}<a:prstGeom prst="straightConnector1"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>`;

type Box = Extract<DocObject, { kind: 'textbox' }>;
type Drawing = Extract<DocObject, { kind: 'drawing' }>;

describe('a text box of its own outline in a rotated Word group (#1163 outside review)', () => {
  it('keeps its outline, upright in its box, and says the group\'s shapes came in upright', async () => {
    const { doc, warnings } = await readDocx(wordFile(group(200, 100, ' rot="1800000"', triBox)));
    const b = Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox')!;
    expect(b.geo).toBeTruthy();
    expect(b.geo).not.toBe('rect');
    expect(warnings.join(' ')).toContain('upright');
  });

  it('keeps it turned with a group turned half way round, which leaves its box as it is, and says its text came in upright', async () => {
    const { doc, warnings } = await readDocx(wordFile(group(200, 100, ' rot="10800000"', triBox)));
    const b = Object.values(doc.objects).find((o): o is Box => o.kind === 'textbox')!;
    expect(b.geo).toBeTruthy();
    expect(warnings.join(' ')).toContain('upright');
  });
});

describe('a preset shape that points a way in a flipped Word group (#1163 review)', () => {
  it('says nothing of a shape that looks the same flipped', async () => {
    const box = `<wps:wsp><wps:cNvPr id="7" name="Process 7"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 60, 30)}<a:prstGeom prst="flowChartProcess"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;
    const { warnings } = await readDocx(wordFile(group(200, 100, ' flipH="1"', box)));
    expect(warnings.join(' ')).not.toContain('aligned upright');
  });

  it('says it came in unflipped', async () => {
    const arrow = `<wps:wsp><wps:cNvPr id="6" name="Right Arrow 6"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 60, 30)}<a:prstGeom prst="rightArrow"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></wps:spPr><wps:bodyPr/></wps:wsp>`;
    const { warnings } = await readDocx(wordFile(group(200, 100, ' flipH="1"', arrow)));
    expect(warnings.join(' ')).toContain('aligned upright');
  });
});

describe('a rotated Word group with no height (#1163 outside review)', () => {
  it('places each connector where the turn has it, not all on one line', async () => {
    // (two connectors end to end along a line, the group as high as nothing, turned a quarter turn)
    const { doc } = await readDocx(wordFile(group(100, 0, ' rot="5400000"', line(1, 0) + line(2, 50))));
    const ys = Object.values(doc.objects).filter((o): o is Drawing => o.kind === 'drawing').map((o) => o.float!.y);
    expect(ys).toHaveLength(2);
    expect(Math.abs(ys[0] - ys[1])).toBeGreaterThan(40);
  });
});

describe('a custom path whose size can\'t be read (#1163 outside review)', () => {
  it('leaves the shape unread rather than drawing it at the shape\'s own size', () => {
    const xml = `<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${A}">${xf(0, 0, 40, 40)}`
      + `<a:custGeom><a:pathLst><a:path w="${'9'.repeat(400)}" h="${40 * EMU}"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="${40 * EMU}" y="${40 * EMU}"/></a:lnTo></a:path></a:pathLst></a:custGeom></wps:spPr>`;
    const sp = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect(wordShapePaths(sp, 40, 40, { w: 40 * EMU, h: 40 * EMU })).toBeNull();
  });
});

describe('a curved arrow swept past a turn (#1163 outside review)', () => {
  it('draws a sweep of eight turns as just under one, in at most four pieces with sane handles', () => {
    const pts = pathPoints({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: (2890 * Math.PI) / 180 } as never);
    expect(pts.length).toBeLessThanOrEqual(13);
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeLessThan(1000);
  });

  it('keeps every arrow that comes into a drawing (pasted, opened, added) to less than a turn, so the screen, hit tests and files see the arc the path does', () => {
    const d = new Doc();
    const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 10, headWidth: 2.5 } as const;
    let a = 0, b = 0;
    d.edit('arrows', () => {
      a = d.addArrow({ ...look, tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: (540 * Math.PI) / 180 }).id;
      b = d.addArrow({ ...look, tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: Number.NaN }).id;
    });
    // (540 degrees is what is left past a turn: 180; one that is no number is straight)
    expect((d.arrows.get(a)!.sweep * 180) / Math.PI).toBeCloseTo(180, 6);
    expect(d.arrows.get(b)!.sweep).toBe(0);
    // (an arrow drawn here, its sweep in bounds, is kept exactly as it was, to the last digit)
    let c = 0;
    const own = 1.2345678901234567;
    d.edit('own', () => { c = d.addArrow({ ...look, tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: own }).id; });
    expect(d.arrows.get(c)!.sweep).toBe(own);
    const copy = new Doc();
    copy.loadFrom(d);
    expect((copy.arrows.get(a)!.sweep * 180) / Math.PI).toBeCloseTo(180, 6);
  });

  it('keeps a ChemDraw arc on an ellipse to just under a turn, as it is kept and written back', () => {
    const c = [60, 60], E = (t: number) => [c[0] + 35 * Math.cos(t), c[1] + 25.4 * Math.sin(t)];
    const T = E(0.5), H = E(0.5 - (200 * Math.PI) / 180);
    const d = readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><arrow id="5" ArrowheadHead="Full" Head3D="${H[0]} ${H[1]} 0" Tail3D="${T[0]} ${T[1]} 0" Center3D="60 60 0" MajorAxisEnd3D="95 60 0" MinorAxisEnd3D="60 85.4 0" AngularSize="900"/></page></CDXML>`).doc;
    const r = d.arrows.get(5)!;
    // (900 degrees is what is left past two turns, 180, as a circle's arc is)
    expect(r.ellipse?.angular).toBeCloseTo(180, 6);
  });
});

describe('chart outer category levels past the character cap (#1163 outside review)', () => {
  it('keeps the level without its text, so the chart keeps its levels', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const rows = 1000, long = 'x'.repeat(20000);
    wb.edit('x', () => { for (let r = 0; r < rows; r++) { s.setInput(r, 0, long + r); s.setInput(r, 1, `c${r}`); s.setInput(r, 2, String(r)); } });
    const c = { id: 1, kind: 'column', at: { r: 0, c: 5 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: `=Sheet1!$B$1:$B$${rows}`, xLevels: `=Sheet1!$A$1:$B$${rows}`, y: `=Sheet1!$C$1:$C$${rows}` }] } as unknown as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].levels).toHaveLength(1);
    expect(d[0].levels![0].join('').length).toBeLessThanOrEqual(MAX_LEVEL_CHARS);
  });

  it('brings a later series\' cache up to date after one over the budget was left as it was', () => {
    const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
    const ser = (f: string, v: string) => `<c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:multiLvlStrRef><c:f>${f}</c:f><c:multiLvlStrCache><c:ptCount val="2"/><c:lvl>${pt(0, 'a')}${pt(1, 'b')}</c:lvl><c:lvl>${pt(0, v)}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`
      + `<c:val><c:numRef><c:f>Sheet1!$C$2:$C$3</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>`
      + ser('Sheet1!$A$2:$B$3', 'Old') + ser('Sheet2!$A$2:$B$3', 'Old')
      + '<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>';
    const huge = 'y'.repeat(MAX_LEVEL_CHARS + 10);
    const out = refreshChartCaches(xml, (ref) => {
      // (the first series' outer level a text past the whole budget; the second's a short new one)
      if (ref.startsWith('Sheet1!$A$')) return [huge, null];
      if (ref.startsWith('Sheet2!$A$')) return ['New', null];
      if (ref.includes('$B$')) return ['a', 'b'];
      return null;
    });
    expect(out).toContain('<c:v>New</c:v>');
  });
});

describe('a document not showing when its figure\'s picture loads (#1163 outside review)', () => {
  it('is laid out again when it is shown, by the count of pictures that loaded since', () => {
    const src = readFileSync('src/ui/doc-mode.ts', 'utf8');
    const show = src.slice(src.indexOf('  show(tab: Tab | null): void {'), src.indexOf('\n  }\n', src.indexOf('  show(tab: Tab | null): void {')));
    expect(show).toContain('figures.loadTick');
    expect(show).toContain('f.relayout()');
  });
});
