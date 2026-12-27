// @vitest-environment jsdom
//
// Outside review of #1166: a chart's outer category levels past the budget are kept as empty levels
// (not a blank for each category); a cache left as it was still counts its cells read toward a cap for
// the whole chart part; a picture loaded while the canvas beside a document had the keys lays the
// document out again when the keys come back; a ChemDraw ellipse arrow's angle is left as stored, its
// curve made from it; a box in a Word group turned a quarter says it came in upright; a group's turn
// and flips are taken together (a half turn is both flips), and shapes that differ side to side aren't
// taken as the same flipped; and a custom path size written with a plus sign is read. Built here as
// Word and Excel write them.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx';
import { wordShapePaths } from '../src/io/word-shape-path';
import { Workbook } from '../src/sheet/workbook';
import { chartData, MAX_LEVEL_LABELS, type Chart } from '../src/sheet/chart';
import { boxData, newChartBox, sameBoxData } from '../src/sheet/chart-box';
import { refreshChartCaches } from '../src/io/xlsx-chart';
import { arcInBounds } from '../src/model';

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

const shape = (prst: string, text = false) => `<wps:wsp><wps:cNvPr id="6" name="Shape 6"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 60, 30)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="4472C4"/></a:solidFill></wps:spPr>`
  + (text ? '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:txbxContent></wps:txbx>' : '') + '<wps:bodyPr/></wps:wsp>';
const notes = async (xfAttrs: string, member: string) => (await readDocx(wordFile(group(200, 100, xfAttrs, member)))).warnings.join(' ');

describe('chart outer category levels past the budget (#1166 outside review)', () => {
  it('keeps a level past the character cap as an empty level, not a blank for each category', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    const rows = 1000, long = 'x'.repeat(20000);
    wb.edit('x', () => { for (let r = 0; r < rows; r++) { s.setInput(r, 0, long + r); s.setInput(r, 1, `c${r}`); s.setInput(r, 2, String(r)); } });
    const c = { id: 1, kind: 'column', at: { r: 0, c: 5 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ x: `=Sheet1!$B$1:$B$${rows}`, xLevels: `=Sheet1!$A$1:$B$${rows}`, y: `=Sheet1!$C$1:$C$${rows}` }] } as unknown as Chart;
    const d = chartData(wb, s, c);
    expect(d[0].levels).toHaveLength(1);
    expect(d[0].levels![0]).toHaveLength(0);
  });

  it('counts the cells read for a cache left as it was, so many oversized series don\'t each read the whole budget again', () => {
    const n = 900_000, series = 6;
    const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
    const ser = (k: number) => `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:cat><c:multiLvlStrRef><c:f>S${k}!$A$1:$B$${n}</c:f><c:multiLvlStrCache><c:ptCount val="${n}"/><c:lvl>${pt(0, 'a')}</c:lvl><c:lvl>${pt(0, 'g')}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`
      + `<c:val><c:numRef><c:f>S${k}!$C$1:$C$2</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>`
      + Array.from({ length: series }, (_, k) => ser(k)).join('')
      + '<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>';
    let read = 0;
    refreshChartCaches(xml, (ref) => {
      // (each level a column of n cells, two of them past the labels' budget: each series left as it was)
      if (ref.includes('$A$1:') || ref.includes('$B$1:')) { read += n; return new Array<null>(n); }
      return null;
    });
    // (no more than twice the budget, and one level more, in all)
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThanOrEqual(2 * MAX_LEVEL_LABELS + n);
  });
});

describe('a picture loaded while the canvas beside a document had the keys (#1166 outside review)', () => {
  it('lays the document out again when the keys come back to it', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('function setSplitSide(drawing: boolean): void {');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body).toContain('docFiguresCatchUp()');
    const help = src.slice(src.indexOf('function docFiguresCatchUp(): void {'));
    expect(help.slice(0, help.indexOf('\n}\n'))).toMatch(/figuresStale\(\)[\s\S]*fontsChanged\(\)/);
  });
});

describe('a ChemDraw ellipse arrow kept with an angle past a turn (#1166 outside review)', () => {
  it('is left as it is, so its angle still matches the curve made from it', () => {
    const a = { sweep: 0, ellipse: { center: { x: 0, y: 0 }, major: { x: 1, y: 0 }, minor: { x: 0, y: 0.5 }, angular: 450 } };
    expect(arcInBounds(a)).toBe(a);
  });
});

describe('a box in a turned or flipped Word group (#1166 outside review)', () => {
  it('says a preset box with text in a quarter-turned group came in upright', async () => {
    expect(await notes(' rot="5400000"', shape('flowChartProcess', true))).toContain('upright');
  });

  it('takes a half turn and a flip together: a triangle turned half way and flipped top to bottom looks only flipped side to side', async () => {
    expect(await notes(' rot="10800000" flipV="1"', shape('triangle'))).not.toContain('upright');
  });

  it('says a cloud, uneven side to side, came in unflipped', async () => {
    expect(await notes(' flipH="1"', shape('cloud'))).toContain('aligned upright');
  });
});

describe('a custom path size written with a plus sign (#1166 outside review)', () => {
  it('is read as the number it is', () => {
    const xml = `<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${A}">${xf(0, 0, 40, 40)}`
      + `<a:custGeom><a:pathLst><a:path w="+${40 * EMU}" h="${40 * EMU}"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="${40 * EMU}" y="${40 * EMU}"/></a:lnTo></a:path></a:pathLst></a:custGeom></wps:spPr>`;
    const sp = new DOMParser().parseFromString(xml, 'application/xml').documentElement;
    expect(wordShapePaths(sp, 40, 40, { w: 40 * EMU, h: 40 * EMU })).not.toBeNull();
  });
});

describe('round 2 of the outside review of #1166', () => {
  it('charges a level read that gives up at an error cell the cells it went through, toward the whole part\'s cap', () => {
    const n = 900_000, series = 6;
    const pt = (i: number, v: string) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`;
    const ser = (k: number) => `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:cat><c:multiLvlStrRef><c:f>S${k}!$A$1:$B$${n}</c:f><c:multiLvlStrCache><c:ptCount val="${n}"/><c:lvl>${pt(0, 'a')}</c:lvl><c:lvl>${pt(0, 'g')}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`
      + `<c:val><c:numRef><c:f>S${k}!$C$1:$C$2</c:f><c:numCache><c:ptCount val="2"/>${pt(0, '1')}${pt(1, '2')}</c:numCache></c:numRef></c:val></c:ser>`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><c:chartSpace xmlns:c="${C}"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>`
      + Array.from({ length: series }, (_, k) => ser(k)).join('')
      + '<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>';
    let scanned = 0;
    refreshChartCaches(xml, (ref) => {
      // (each level's column gone through to its last cell, an error there: nothing read)
      if (ref.includes('$A$1:') || ref.includes('$B$1:')) { scanned += n; return null; }
      return null;
    });
    expect(scanned).toBeGreaterThan(0);
    expect(scanned).toBeLessThanOrEqual(2 * MAX_LEVEL_LABELS + n);
  });

  it('lays the document out again for a picture that loaded meanwhile, however the keys come back to it', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const body = (head: string) => { const at = src.indexOf(head); return src.slice(at, src.indexOf('\n}\n', at)); };
    for (const head of ['function setSplitSide(drawing: boolean): void {', 'function closeSplit(keepMain = false): void {', 'function finishCellStructure(keep: boolean): void {']) {
      expect(body(head)).toContain('docFiguresCatchUp()');
    }
  });

  it('counts a level with no labels the same however long, and gives it no room on the chart', () => {
    // (the first number typed two ways, so that the series are compared and not the cells)
    const box = (group: string, first: string) => {
      const made = newChartBox('column', 360, 216, [['Group', 'Run', 'Yield'], [group, 'a', first], ['', 'b', '2']]);
      made.chart.series = [{ ...made.chart.series[0], name: '=Sheet1!$C$1', x: '=Sheet1!$B$2:$B$3', xLevels: '=Sheet1!$A$2:$B$3', y: '=Sheet1!$C$2:$C$3' }];
      return made;
    };
    const kept = box('', '50%'), saved = boxData(kept).map((d) => ({ ...d, levels: [[]] }));
    expect(boxData(kept)[0].levels).toEqual([['', '']]);
    expect(sameBoxData(kept, box('', '0.5'), false, saved)).toBe(true);
    expect(sameBoxData(kept, box('g', '0.5'), false, saved)).toBe(false);
    expect(readFileSync('src/render/chart-draw.ts', 'utf8')).toContain('.filter((l) => l.some(Boolean))');
  });

  it('says nothing of a chevron or pentagon arrow flipped top to bottom, which look the same', async () => {
    expect(await notes(' flipV="1"', shape('chevron'))).not.toContain('aligned upright');
    expect(await notes(' flipV="1"', shape('homePlate'))).not.toContain('aligned upright');
  });
});
