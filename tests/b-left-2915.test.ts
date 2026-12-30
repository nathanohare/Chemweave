// @vitest-environment jsdom
//
// What an earlier pull request left: a LAMBDA in IFERROR, an ee after how it was measured, boxes of Word with a wholly see-through fill, long names of pictures
// and pastes while another project is opened. The compounds are placeholders; every file is built here.
import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx';
import { saveCopy } from '../src/io/save-copy';
import { Workbook } from '../src/sheet/workbook';
import { parseValues } from '../src/si/ms-parse';
import { parseCompound, parseData } from '../src/si/si-import';
import { SiMode } from '../src/ui/si-mode';

const asked = vi.hoisted(() => ({ name: '' }));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<object>()), saveFileDialog: async (name: string) => { asked.name = name; return null; } }));

it('IFERROR gives a LAMBDA back, as it is no error', () => {
  const wb = new Workbook(['Sheet1']), s = wb.sheets[0];
  const of = (f: string): unknown => { wb.edit('x', () => s.setInput(0, 0, f)); return s.value(0, 0); };
  expect(of('=LET(g,IFERROR(LAMBDA(x,x),LAMBDA(x,0)),g(3))')).toBe(3);
  expect(of('=LET(g,IFERROR(NA(),LAMBDA(x,x*2)),g(3))')).toBe(6);
  expect(of('=IFERROR(LAMBDA(x,x)(4),5)')).toBe(4);
  expect(wb.formulaUnknown('=LET(g,IFERROR(LAMBDA(x,x),LAMBDA(x,0)),g(A1))>0', wb.sheet)).toBeNull();
});

// (no source needed: every ratio and percentage is a made-up number that is read as typed)
describe('ee, rr and E/Z', () => {
  it('Manuscript Check reads an ee below zero after its method with a hyphen, a dash or square brackets', () => {
    for (const t of ['ee (HPLC), -94%', 'ee (HPLC), –94%', 'ee (HPLC),  −94%', 'ee [HPLC], −94%']) expect(parseValues(`3a, 92%, ${t}`), t).toMatchObject({ yield: '92', ee: '−94' });
    expect(parseValues('3a, 92%, ee (HPLC), >−94%')).toMatchObject({ ee: '>−94' });
    // (a yield there is one still)
    expect(parseValues('94% ee (HPLC), 85% yield')).toEqual({ ee: '94', yield: '85' });
    expect(parseValues('ee (HPLC), -94% yield')).not.toHaveProperty('ee');
  });
  it('Import SI reads an ee after its method and column', () => {
    const read = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return [c.values.ee?.value, c.unrecognised]; };
    expect(read('ee (HPLC, AD-H), −94%')).toEqual(['−94% ee', []]);
    expect(read('ee (HPLC, AD-H): 94%')).toEqual(['94% ee', []]);
  });
  it('reads "E/Z ratio was 10:1", and no eluent or time of day after "rr"', () => {
    expect(parseValues('3a, 92%, E/Z ratio was 10:1').ez).toBe('10:1');
    for (const t of ['rr of 90:10 hexanes/iPrOH', '3a rr 10:15 h']) expect(parseValues(t), t).not.toHaveProperty('rr');
    expect(parseValues('3a, 92%, rr 90:10').rr).toBe('90:10');
  });
});

describe('a box of Word with a wholly see-through fill', () => {
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
    + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const EMU = 12700;
  /** A Letter page with 1 in margins, the body given, and any further parts (with their relationships). */
  function wordFile(body: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
    return zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
      ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
    });
  }
  const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
  const shapeDrawing = (wsp: string) => `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
    + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
    + `<wp:extent cx="${100 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Shape 9"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
  const FILLS = ['<a:solidFill><a:srgbClr val="FF0000"><a:alpha val="0"/></a:srgbClr></a:solidFill>', '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"><a:alpha val="0"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"><a:alpha val="0"/></a:srgbClr></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>'];
  const box = (fill: string, text: string): string => `<wps:wsp><wps:cNvPr id="5" name="Rectangle 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></wps:spPr>${text}<wps:bodyPr/></wps:wsp>`;
  it('comes in with none, and nothing is said of its fill', async () => {
    const read = async (fill: string, text: string) => { const got = await readDocx(wordFile(shapeDrawing(box(fill, text)))); return [Object.values(got.doc.objects).map((o) => JSON.stringify(o)), got.warnings]; };
    for (const text of ['', '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Text</w:t></w:r></w:p></w:txbxContent></wps:txbx>']) for (const fill of FILLS) expect(await read(fill, text), fill).toEqual(await read('<a:noFill/>', text));
  });
});

it('a picture named after a long title in a script of three-byte letters fits on a disk', async () => {
  await saveCopy(`${'化'.repeat(120)}.png`, { description: 'PNG', extension: 'png' } as never, async () => {});
  expect(new TextEncoder().encode(asked.name).length).toBeLessThanOrEqual(255);
  expect(asked.name.endsWith('化.png')).toBe(true);
  await saveCopy('Chart 1.5 eq.png', { description: 'PNG', extension: 'png' } as never, async () => {});
  expect(asked.name).toBe('Chart 1.5 eq.png');
});

it('a spectrum pasted as another project is opened is said not to be pasted', async () => {
  const said: string[] = [], c = {}, one = { revision: 1, readOnly: false, compounds: [c], hasStructure: () => true, readStructure: async () => 'mol' };
  const mode = { project: one as unknown, host: { flash: (m: string) => said.push(m) }, clipboard: async () => ({ kind: 'picture', mime: 'image/png', bytes: new Uint8Array(4) }), commitAll: async () => {},
    analyzed: new Map([['mol', { formula: 'C2H6O', labeled: true }]]), cachedFacts: async () => { mode.project = { name: 'two' }; return []; }, idOf: () => '1' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (SiMode.prototype as any).pasteSpectrumNow.call(mode, c);
  expect(said).toEqual([expect.stringContaining('Nothing was pasted')]);
});
