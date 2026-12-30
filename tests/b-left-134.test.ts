// @vitest-environment jsdom
// What batches 119, 131 and 116 left: an ee, rr or E/Z ratio said in other words, a dr before a sentence about it, names of converted
// files in scripts whose letters take three bytes, and outlines of a wholly see-through gradient. The compounds are placeholders; every file is built here.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { uniqueName } from '../src/io/batch-convert';
import { readDocx } from '../src/io/docx';
import { readObjects } from '../src/io/xlsx-print';
import { Workbook } from '../src/sheet/workbook';
import { parseValues } from '../src/si/ms-parse';
import { parseCompound, parseData } from '../src/si/si-import';

// (no source needed: every ratio and percentage is a made-up number that is read as typed)
describe('ratios', () => {
  it('reads an ee below zero whatever its brackets and the words after it say', () => {
    for (const t of ['ee (HPLC, AD-H), −94%', 'ee (HPLC); −94%', 'ee (HPLC), −94% (S,S) major', 'ee (HPLC), −94% (R) configuration', 'ee (HPLC), −94% (S)-3a']) expect(parseValues(t), t).toEqual({ ee: '−94' });
    expect(parseValues('ee (HPLC), −94%, >99% purity')).toMatchObject({ ee: '−94', other_percent: ['>99'] });
    // (what the brackets give is read too)
    expect(parseValues('ee (10 mg scale, 85% yield), −94%')).toMatchObject({ ee: '−94', yield: '85', scale: '10 mg' });
    expect(parseValues('enantiomeric excess (HPLC), −94%')).toEqual({ ee: '−94' });
    // (a yield after a dash is one still)
    expect(parseValues('94% ee (HPLC); 85% yield')).toEqual({ ee: '94', yield: '85' });
    expect(parseValues('ee (HPLC), −94% yield')).not.toHaveProperty('ee');
<<<<<<< HEAD
=======
    // (another material's ee is not the compound's)
    for (const of of ['starting material', 'SM', 'the substrate']) {
      expect(parseValues(`ee (${of}) = −94%, ee (product) = −62%`)).toMatchObject({ ee: '−62' });
      for (const m of ['-', '−']) expect(parseValues(`ee (${of}), ${m}94%`)).not.toHaveProperty('ee');
    }
    expect(parseValues('ee (starting material 95% ee) = −99%')).toMatchObject({ ee: '−99' });
>>>>>>> origin/staging
  });
  it('reads "rr of 10:1" and "E/Z ratio of 10:1"', () => {
    expect(['an rr of 10:1', 'E/Z ratio of 10:1', 'an E/Z of 10:1', 'E/Z = 10:1'].map((t) => { const v = parseValues(t); return v.rr ?? v.ez; })).toEqual(Array(4).fill('10:1'));
  });
  it('reads a dr with a sentence after it', () => {
    const read = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return c; };
    const c = read('White solid, 10:1 dr. The minor isomer decomposes.');
    expect([c.values.dr, c.unrecognised]).toEqual([{ value: '10:1' }, ['The minor isomer decomposes.']]);
    expect(read('White solid, 10:1 d.r. The minor isomer decomposes. It is unstable (Fig. 2).')).toMatchObject({ values: { dr: { value: '10:1' } }, unrecognised: ['The minor isomer decomposes. It is unstable (Fig. 2).'] });
    // (which of two is the compound's is not for the program to say)
    for (const t of ['White solid, 3:1 dr. After recrystallization, 20:1 dr.', 'White solid, 10:1 dr. This is the ratio of the starting material.']) expect(read(t).values.dr, t).toBeUndefined();
<<<<<<< HEAD
=======
    for (const t of ['dr = 20:1.', 'the dr was 20:1.', 'dr 20:1.']) expect(read(`White solid, 3:1 dr. After recrystallization, ${t}`).values.dr, t).toMatchObject({ value: '20:1' });
>>>>>>> origin/staging
    expect(read('White solid. The minor isomer decomposes at 10:1.').values.dr).toBeUndefined();
  });
});

it('a LET name given a LAMBDA by a LET or IFNA is taken in conditional formatting and data validation', () => {
  const wb = new Workbook(['Sheet1']), of = (f: string) => wb.formulaUnknown(f, wb.sheet);
  for (const f of ['=LET(g,LET(a,2,LAMBDA(x,x*a)),g(A1))>0', '=LET(g,LET(h,LAMBDA(x,x),h),g(A1))>0', '=LET(g,IFNA(B1,LAMBDA(x,x)),g(A1))>0']) expect([f, of(f)]).toEqual([f, null]);
  // (a LET or IFERROR that gives a number is no function)
  for (const f of ['=LET(g,LET(a,2,a),g(A1))>0', '=LET(g,LET(h,LAMBDA(x,x),h(2)),g(A1))>0', '=LET(g,IFERROR(B1,0),g(A1))>0']) expect(of(f), f).toContain('G');
});

it('names converted files within the 255 bytes a name may have (ext4, NAME_MAX)', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).length, used = new Set<string>();
  const names = ['化', '😀', 'é', 'a'].flatMap((c) => [uniqueName(c.repeat(300), 'cdxml', used), uniqueName(c.repeat(300), 'cdxml', used)]);
  for (const n of names) expect(bytes(n), n).toBeLessThanOrEqual(255);
  expect([new Set(names).size, names[6].length, names.join('').includes('\ufffd')]).toEqual([8, 126, false]);
});

describe('files of other programs', () => {
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const stops = (alpha: string) => `<a:ln w="12700"><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="0000FF"><a:alpha val="${alpha}"/></a:srgbClr></a:gs><a:gs pos="100000"><a:srgbClr val="00FF00"><a:alpha val="0"/></a:srgbClr></a:gs></a:gsLst></a:gradFill></a:ln>`;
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
  it('a freeform of Word whose outline is a wholly see-through gradient has none', async () => {
    const freeform = (ln: string) => `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
      + `<a:path w="100" h="100"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="0"/></a:lnTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>${ln}</wps:spPr><wps:bodyPr/></wps:wsp>`;
    const read = async (ln: string) => Object.values((await readDocx(wordFile(shapeDrawing(freeform(ln))))).doc.objects).filter((o) => o.kind === 'textbox').map((o) => JSON.stringify(o));
    expect(await read(stops('0'))).toEqual(await read('<a:ln><a:noFill/></a:ln>'));
    expect(await read(stops('50000'))).not.toEqual(await read('<a:ln><a:noFill/></a:ln>'));
  });
  it('a shape of Excel whose outline is a wholly see-through gradient has none', () => {
    const at = (tag: string, n: number) => `<xdr:${tag}><xdr:col>${n}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${n}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;
    const read = (ln: string) => readObjects(new DOMParser().parseFromString(`<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}"><xdr:twoCellAnchor>${at('from', 1)}${at('to', 3)}<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="2" name="Rectangle 1"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>`
      + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>${ln}</xdr:spPr></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`, 'application/xml'),
    () => null, (() => ({ from: { row: 1, col: 1, dx: 0, dy: 0 }, w: 100, h: 100, placement: 'twoCell' })) as never, [], () => false).objects[0];
    expect(read(stops('0'))).toMatchObject({ fill: '#ff0000', line: 'none' });
    expect(read(stops('50000'))).not.toMatchObject({ line: 'none' });
  });
});
