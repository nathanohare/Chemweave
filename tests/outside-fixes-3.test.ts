// @vitest-environment jsdom
//
// Fixes found by a third look at the Word, RTF, ODT and PowerPoint work: one describe block for each item.
// Every file here is built in the test itself (simulated, not made by Word, LibreOffice, PowerPoint or any other program).
// RTF is the 1.9.1 spec (List Table: \listtable, \listoverride, \ls; Fields and \v hidden text; Bookmarks: \bkmkstart);
// Word's XML is ECMA-376 Part 1 (17.9 numbering; 17.16.5 SEQ field switches \s, \r, \h; 17.3.2.41 w:vanish; 17.3.4 w:shd
// with themeFill; 17.15.1.20 w:clrSchemeMapping; 17.13.6 bookmarks; 20.4 DrawingML in Word; 19.3.1 PowerPoint's a:xfrm);
// ODF is 1.3 Part 3 (16.9 style:master-page, 16.2 style:header).

import { describe, it, expect, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { PackageReader } from '../src/io/ooxml';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Deck } from '../src/deck/deck';
import { Doc, type Shape } from '../src/model';
import { revText } from '../src/document/revisions';
import type { DocObject } from '../src/document/document';
import { fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { listInfo } from '../src/text/paragraphs';
import { tofEntries } from '../src/document/toc';
import { ownObject } from '../src/document/own-clip';
import { wordChangedCells } from '../src/io/native-print';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const rtfText = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]);

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

// ---------------------------------------------------------------- RTF lists

describe('RTF writer ▸ a different nested bullet in a numbered list keeps the outer count', () => {
  const d = docOf([
    { text: 'One', ps: { list: 'number' } },
    { text: 'Star', ps: { list: 'bullet', level: 1, bullet: '★' } },
    { text: 'Tick', ps: { list: 'bullet', level: 1, bullet: '✓' } },
    { text: 'Two', ps: { list: 'number' } },
  ]);
  it('reads back 1., two bullets, 2.', async () => {
    const back = await readRtf(await writeRtf(d));
    expect(listInfo(back.doc.paras).map((x) => x.marker)).toEqual(['1.', '★', '✓', '2.']);
  });
  it('keeps the two outer items in one list of the list table', async () => {
    const rtf = rtfText(await writeRtf(d));
    const ls = [...rtf.matchAll(/\\ls(\d+)\\ilvl0/g)].map((m) => m[1]);
    expect(ls.length).toBe(2);
    expect(ls[0]).toBe(ls[1]);
  });
});

// ---------------------------------------------------------------- headers and footers

describe('ODT and DOCX readers ▸ a header or footer of one list item keeps its list', () => {
  const withHeader = (): DocText => {
    const d = docOf([{ text: 'Body' }]);
    d.hf = { ...d.hf, bodies: { header: { runs: [{ text: 'Item' }], paras: [{ list: 'bullet', indent: 18, firstLine: -18 } as ParaStyle] } } };
    return d;
  };
  it('ODT: the one paragraph stays a bulleted paragraph', async () => {
    const { writeOdt } = await import('../src/io/odt');
    const back = await readOdt(await writeOdt(withHeader(), deps as never));
    expect(back.doc.hf.bodies?.header?.paras?.[0]?.list).toBe('bullet');
    expect(back.doc.hf.header).toEqual(['', '', '']);
  });
  it('DOCX: the one paragraph stays a bulleted paragraph', async () => {
    const back = await readDocx(await writeDocx(withHeader(), deps));
    expect(back.doc.hf.bodies?.header?.paras?.[0]?.list).toBe('bullet');
  });
});

// ---------------------------------------------------------------- hidden caption numbers

/** An RTF file (1.9.1) whose body is `body`. */
const rtfDoc = (body: string) => rtfBytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard ${body}}`);
const seqs = (d: DocText) => Object.entries(d.objects).filter(([, o]) => o.kind === 'seq').map(([k, o]) => ({ id: Number(k), o: o as Extract<typeof o, { kind: 'seq' }> }));
/** A SEQ field whose result is hidden text (\\v), as Word writes a caption number set to Hidden. */
const hiddenSeq = (switches: string, shown: string) => `{\\field{\\*\\fldinst SEQ Figure ${switches}}{\\fldrslt {\\v ${shown}}}}`;
const plainSeq = '{\\field{\\*\\fldinst SEQ Figure \\\\* ARABIC}{\\fldrslt 1}}';

describe('Table of Figures ▸ a hidden caption number is not an entry', () => {
  it('lists only the caption that is shown, numbered after the hidden one', async () => {
    const { doc } = await readRtf(rtfDoc(`${hiddenSeq('\\\\* ARABIC', '1')}\\par Figure ${plainSeq}. Shown\\par`));
    expect(tofEntries(doc, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
});

describe('RTF reader ▸ a hidden caption number that starts again (\\s) keeps its cached number', () => {
  it('numbers the next caption after it, not after the count so far', async () => {
    const { doc } = await readRtf(rtfDoc(`${hiddenSeq('\\\\s 1', '3')}\\par Figure ${plainSeq}.\\par`));
    const [hidden, shown] = seqs(doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('3');
    expect(fieldTexts(doc).get(shown.id)).toBe('4');
    expect(fieldTexts(doc).get(hidden.id)).toBe('\u200b');
  });
});

describe('RTF and DOCX writers ▸ a hidden caption number is saved hidden', () => {
  const make = async () => (await readRtf(rtfDoc(`${hiddenSeq('\\\\s 1', '3')}\\par Figure ${plainSeq}.\\par`))).doc;
  it('RTF: its field is in hidden text, and reads back hidden with its number', async () => {
    const out = rtfText(await writeRtf(await make()));
    expect(out).toContain('{\\v {\\field{\\*\\fldinst{ SEQ Figure \\\\s 1 }}{\\fldrslt{{\\f1\\fs24 3}}}}}');
    const [hidden] = seqs((await readRtf(rtfBytes(out))).doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('3');
  });
  it('DOCX: its runs have w:vanish, and it reads back hidden with its number', async () => {
    const files = unzipSync(await writeDocx(await make(), deps));
    const xml = partOf(files, 'word/document.xml');
    const field = /<w:r>(?:(?!<\/w:r>)[\s\S])*<w:fldChar w:fldCharType="begin"\/>[\s\S]*?SEQ Figure \\s 1[\s\S]*?<w:fldChar w:fldCharType="end"\/><\/w:r>/.exec(xml)![0];
    expect(field.match(/<w:vanish\/>/g)?.length).toBeGreaterThanOrEqual(4);
    const [hidden] = seqs((await readDocx(zipSync(files))).doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('3');
  });
});

// ---------------------------------------------------------------- RTF from an earlier build

describe('RTF reader ▸ a table before a section break, in a file saved with \\pard\\plain after the table', () => {
  const withTable = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [72, 72], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
    return {
      ...d, objects: { 1: { kind: 'table', table } },
      runs: [{ ...N, text: 'One\n' }, objectRun(1, N), { ...N, text: '\nTwo' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage' } })],
    };
  };
  it('adds no empty paragraph after the table', async () => {
    const now = rtfText(await writeRtf(withTable()));
    // (an earlier build ended each table with \pard\plain before the section break)
    const earlier = now.replace('\\row\n\\sect', '\\row\n\\pard\\plain \\sect');
    expect(earlier).not.toBe(now);
    const { doc } = await readRtf(rtfBytes(earlier));
    expect(rt.plainText(doc.runs).split('\n').map((x) => x.replace('￼', 'T'))).toEqual(['One', 'T', 'Two']);
    expect(doc.paras.map((p) => !!p.section)).toEqual([false, false, true]);
  });
});

// ---------------------------------------------------------------- Word files built here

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
const tableObjects = (d: DocText) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: 'table' }> => o.kind === 'table');

describe('DOCX reader ▸ white shading on a table inside a shaded cell stays white', () => {
  const inner = '<w:tbl><w:tblPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid>'
    + '<w:tr><w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Inner</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>';
  const outer = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FF0000"/></w:tcPr>${inner}</w:tc></w:tr></w:tbl><w:p/>`;
  it('gives the inner cell white, not the outer cell\'s red', async () => {
    const { doc } = await readDocx(wordFile(outer));
    const nested = tableObjects(doc).find((t) => rt.plainText(t.table.rows[0][0].runs) === 'Inner')!;
    expect(nested.table.rows[0][0].fill).toBe('#ffffff');
  });
});

describe('DOCX reader ▸ theme fills follow the document\'s color map and the fill Word wrote', () => {
  const THEME = '<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Test">'
    + '<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="222222"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="FF0000"/></a:accent1></a:clrScheme></a:themeElements></a:theme>';
  const MAP = (bg2: string) => `<?xml version="1.0"?><w:settings ${W_NS}><w:clrSchemeMapping w:bg1="dark1" w:t1="light1" w:bg2="${bg2}" w:t2="light2" w:accent1="accent1" w:accent2="accent2" w:accent3="accent3" w:accent4="accent4" w:accent5="accent5" w:accent6="accent6" w:hyperlink="hyperlink" w:followedHyperlink="followedHyperlink"/></w:settings>`;
  const parts = (settings = '') => ({
    'word/theme/theme1.xml': THEME, ...(settings ? { 'word/settings.xml': settings } : {}),
  });
  const relsOf = (settings: boolean) => `<Relationship Id="rId8" Type="${REL}theme" Target="theme/theme1.xml"/>${settings ? `<Relationship Id="rId9" Type="${REL}settings" Target="settings.xml"/>` : ''}`;
  const cell = (shd: string) => `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${shd}</w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>`;
  const fillOf = async (shd: string, settings = '') => {
    const { doc } = await readDocx(wordFile(cell(shd), parts(settings), relsOf(!!settings)));
    return tableObjects(doc)[0].table.rows[0][0].fill;
  };
  it('takes Background 2 through the map, to dark 2 here', async () => {
    expect(await fillOf('<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="background2"/>', MAP('dark2'))).toBe('#222222');
  });
  it('keeps Background 2 as light 2 where the map says so', async () => {
    expect(await fillOf('<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="background2"/>', MAP('light2'))).toBe('#eeeeee');
  });
  it('takes the fill Word wrote beside the theme fill', async () => {
    expect(await fillOf('<w:shd w:val="clear" w:color="auto" w:fill="00FF00" w:themeFill="accent1"/>', MAP('dark2'))).toBe('#00ff00');
  });
  it('still takes the theme fill when w:fill is auto', async () => {
    expect(await fillOf('<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1"/>')).toBe('#ff0000');
  });
});

describe('DOCX reader ▸ a file with no theme is looked through once, not for every themed cell', () => {
  it('asks the package for its theme as often for 120 themed cells as for 6', async () => {
    const row = '<w:tr><w:tc><w:tcPr><w:tcW w:w="200" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1"/></w:tcPr><w:p/></w:tc></w:tr>';
    const asks = async (cells: number) => {
      const body = `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="200"/></w:tblGrid>${row.repeat(cells)}</w:tbl><w:p/>`;
      const spy = vi.spyOn(PackageReader.prototype, 'relOfType');
      try {
        await readDocx(wordFile(body));
        return spy.mock.calls.filter(([, type]) => String(type).endsWith('/theme')).length;
      } finally { spy.mockRestore(); }
    };
    const few = await asks(6);
    expect(few).toBeLessThan(10);
    expect(await asks(120)).toBe(few);
  });
});

describe('DOCX reader ▸ accepting one tracked insertion in Word changes only that cell of a drawn table', () => {
  it('keeps the look the other cells had here, which Word\'s copy of them does not hold', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const ins = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A', rev: ins }] }, { runs: [{ text: 'B', smallCaps: true }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 100, y2: 40, table }] };
    const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
    const files = unzipSync(await writeDocx(t, deps));
    const xml = partOf(files, 'word/document.xml');
    expect(xml).toContain('<w:ins ');
    // (Word accepted the insertion: the same text, no longer tracked)
    files['word/document.xml'] = strToU8(xml.replace(/<w:ins [^>]*>/g, '').replace(/<\/w:ins>/g, ''));
    const { doc } = await readDocx(zipSync(files));
    const o = Object.values(doc.objects).find((x) => x.kind === 'drawing');
    const back = o?.kind === 'drawing' ? o.contents.shapes.find((x) => x.kind === 'table')?.table : undefined;
    expect(back?.rows[0][0].runs.map((r) => r.text).join('')).toBe('A');
    expect(back?.rows[0][0].runs.every((r) => r.rev === undefined)).toBe(true);
    expect(back?.rows[0][1].runs.map((r) => !!r.smallCaps)).toEqual([true]);
  });
});

// ---------------------------------------------------------------- Word shapes

const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const shapeDrawing = (wsp: string) => `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
  + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
  + `<wp:extent cx="${100 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Shape 9"/><wp:cNvGraphicFramePr/>`
  + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
const textboxes = (d: DocText) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: 'textbox' }> => o.kind === 'textbox');
const SHAPES_NOTE = 'SmartArt and drawn shapes were left out.';
const FILLS_NOTE = 'Some fills on Word text boxes and shapes are not supported, so they came in unfilled.';
// (thinned, its whole outline kept with less detail: nothing of it left out)
const PATHS_NOTE = 'Some Word shapes have more detail than can be kept here, so their outlines were kept with less detail.';

describe('DOCX reader ▸ a closed Word freeform past the point limit is cut but stays closed and filled', () => {
  it('keeps a fill-only shape, saying it was kept with less detail', async () => {
    const n = 120000;
    let pts = '';
    for (let i = 1; i <= n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts += `<a:lnTo><a:pt x="${Math.round(50 * EMU + 40 * EMU * Math.cos(a))}" y="${Math.round(50 * EMU + 40 * EMU * Math.sin(a))}"/></a:lnTo>`;
    }
    const wsp = `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
      + `<a:path w="${100 * EMU}" h="${100 * EMU}"><a:moveTo><a:pt x="${90 * EMU}" y="${50 * EMU}"/></a:moveTo>${pts}<a:close/></a:path></a:pathLst></a:custGeom>`
      + '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp>';
    const { doc, warnings } = await readDocx(wordFile(shapeDrawing(wsp)));
    const boxes = textboxes(doc);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].fill).toBe('#ff0000');
    expect(warnings).toContain(PATHS_NOTE);
  // (a file past the 100,000-point limit takes several seconds to read on a slow CI runner)
  }, 30_000);
});

describe('DOCX reader ▸ a kept Word shape whose fill cannot be read is said to come in unfilled', () => {
  // (ECMA-376 Part 1, 20.1.4.2.10 fillRef: index 1001 and up is the theme's background fills, not read here; 20.1.8.47 pattFill)
  const style = (fill: number) => `<wps:style><a:lnRef idx="0"><a:srgbClr val="112233"/></a:lnRef><a:fillRef idx="${fill}"><a:srgbClr val="4472C4"/></a:fillRef><a:effectRef idx="0"><a:srgbClr val="000000"/></a:effectRef><a:fontRef idx="minor"/></wps:style>`;
  const shape = (words: string, props: string, sty: string) => `<wps:wsp><wps:cNvPr id="5" name="Shape 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${props}</wps:spPr>${sty}`
    + `${words ? `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${words}</w:t></w:r></w:p></w:txbxContent></wps:txbx>` : ''}<wps:bodyPr/></wps:wsp>`;
  const patt = '<a:pattFill prst="ltUpDiag"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr></a:pattFill>';
  for (const [name, words] of [['text box', 'Words'], ['shape with no text', '']] as const) {
    it(`${name}: style fill index 1001`, async () => {
      const { doc, warnings } = await readDocx(wordFile(shapeDrawing(shape(words, '', style(1001)))));
      expect(textboxes(doc)).toHaveLength(1);
      expect(textboxes(doc)[0].fill).toBeUndefined();
      expect(warnings).toContain(FILLS_NOTE);
    });
    it(`${name}: its own pattern fill`, async () => {
      const { warnings } = await readDocx(wordFile(shapeDrawing(shape(words, patt, ''))));
      expect(warnings).toContain(FILLS_NOTE);
    });
    it(`${name}: its own solid fill with no color it can read comes in unfilled, and is said`, async () => {
      // (no fill, rather than white over what is behind it)
      const { doc, warnings } = await readDocx(wordFile(shapeDrawing(shape(words, '<a:solidFill><a:schemeClr val="nonsense"/></a:solidFill>', ''))));
      expect(textboxes(doc)[0].fill).toBeUndefined();
      expect(warnings).toContain(FILLS_NOTE);
    });
    it(`${name}: the group's fill (a:grpFill) is not read, and is said`, async () => {
      const { doc, warnings } = await readDocx(wordFile(shapeDrawing(shape(words, '<a:grpFill/>', ''))));
      expect(textboxes(doc)[0].fill).toBeUndefined();
      expect(warnings).toContain(FILLS_NOTE);
    });
    it(`${name}: says nothing when the fill is read`, async () => {
      const { doc, warnings } = await readDocx(wordFile(shapeDrawing(shape(words, '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>', ''))));
      expect(textboxes(doc)[0].fill).toBe('#ff0000');
      expect(warnings).not.toContain(FILLS_NOTE);
    });
  }
});

describe('DOCX reader ▸ a closed Word freeform with a fill that cannot be read says whether it was kept or left out', () => {
  const freeform = (fill: string, ln: string) => `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
    + `<a:path w="${100 * EMU}" h="${100 * EMU}"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="${100 * EMU}" y="0"/></a:lnTo><a:lnTo><a:pt x="${100 * EMU}" y="${100 * EMU}"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>${fill}${ln}</wps:spPr><wps:bodyPr/></wps:wsp>`;
  const patt = '<a:pattFill prst="ltUpDiag"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr></a:pattFill>';
  it('with an outline it is kept unfilled, and the fills note says so', async () => {
    const { doc, warnings } = await readDocx(wordFile(shapeDrawing(freeform(patt, '<a:ln w="12700"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln>'))));
    expect(textboxes(doc)).toHaveLength(1);
    expect(textboxes(doc)[0].fill).toBeUndefined();
    expect(warnings).toContain(FILLS_NOTE);
    expect(warnings).not.toContain(SHAPES_NOTE);
  });
  it('with no outline there is nothing to keep, and the shapes note says it was left out', async () => {
    const { doc, warnings } = await readDocx(wordFile(shapeDrawing(freeform(patt, '<a:ln><a:noFill/></a:ln>'))));
    expect(textboxes(doc)).toHaveLength(0);
    expect(warnings).toContain(SHAPES_NOTE);
    expect(warnings).not.toContain(FILLS_NOTE);
  });
});

// ---------------------------------------------------------------- RTF cross-references

describe('RTF writer ▸ a caption on a line after a line break, or a second one on a line, is bookmarked with its label', () => {
  /** Words only: a bookmark's or field's code and groups taken out. */
  const words = (rtf: string) => rtf.replace(/\{\\\*\\fldinst\{[^}]*\}\}/g, '').replace(/\{\\\*\\bkmk(?:start|end) [^}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/g, '').replace(/[{}]/g, '');
  const bookmarked = (out: string, id: number) => {
    const mark = `_Ref${100000000 + id}`;
    const start = out.indexOf(`{\\*\\bkmkstart ${mark}}`), end = out.indexOf(`{\\*\\bkmkend ${mark}}`);
    return start >= 0 && end > start ? words(out.slice(start, end)).trim() : null;
  };
  const make = (runsOf: (n: rt.RunStyle) => TextRun[], paras: Partial<ParaStyle>[], objects: Record<number, DocObject>): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return { ...d, runs: runsOf(n), paras: paras.map((p) => paraFromStyle(d.styles.Normal, p)), objects };
  };
  it('a caption on the line after a line break: the bookmark holds the label and the number', async () => {
    const t = make((n) => [{ ...n, text: 'See ' }, objectRun(2, n), { ...n, text: '\n' }, { ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Text' }], [{}, { soft: true }], { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 } });
    const out = rtfText(await writeRtf(t));
    expect(bookmarked(out, 1)).toBe('Figure 1');
  });
  it('a second caption on a line: its bookmark holds the line\'s text through its number, as its reference shows', async () => {
    const t = make((n) => [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Scheme ' }, objectRun(2, n), { ...n, text: '. See ' }, objectRun(3, n), { ...n, text: ' ' }, objectRun(4, n)], [{}],
      { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Scheme' }, 3: { kind: 'ref', target: 1 }, 4: { kind: 'ref', target: 2 } });
    const out = rtfText(await writeRtf(t));
    expect(bookmarked(out, 1)).toBe('Figure 1');
    expect(bookmarked(out, 2)).toBe('Figure 1. Scheme 1');
  });
});

describe('DOCX writer ▸ a second caption number on a line is bookmarked, and reads back as its own', () => {
  it('writes a bookmark for each number a reference points at, and each reference finds its own', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Scheme ' }, objectRun(2, n), { ...n, text: '. See ' }, objectRun(3, n), { ...n, text: ' ' }, objectRun(4, n)],
      paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Scheme' }, 3: { kind: 'ref', target: 1 }, 4: { kind: 'ref', target: 2 } } };
    const xml = partOf(unzipSync(await writeDocx(t, deps)), 'word/document.xml');
    expect(xml).toContain('w:name="_Ref100000001"');
    expect(xml).toContain('w:name="_Ref100000002"');
    const back = (await readDocx(await writeDocx(t, deps))).doc;
    const refs = Object.values(back.objects).filter((o) => o.kind === 'ref');
    const seqIds = Object.entries(back.objects).filter(([, o]) => o.kind === 'seq').map(([k]) => Number(k));
    expect(refs.map((o) => (o as { target: number }).target)).toEqual(seqIds);
  });
});

describe('RTF writer ▸ a reference to a compound number whose own mention was deleted', () => {
  it('writes no REF to a bookmark that is not written', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'A ' }, objectRun(2, n), { ...n, text: ' and ' }, objectRun(3, n)], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'seq', name: 'Compound' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'ref', target: 1 } } };
    const out = rtfText(await writeRtf(t));
    const refs = [...out.matchAll(/ REF (_Ref\d+) /g)].map((m) => m[1]);
    for (const name of refs) expect(out).toContain(`\\bkmkstart ${name}}`);
    // (the first mention left is the number now: a SEQ field)
    expect(out).toContain(' SEQ Compound ');
  });
});

describe('RTF writer ▸ a caption bookmark of this program\'s naming that a link goes to is kept', () => {
  it('writes the bookmark the link points at', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, link: '#_Ref100000009', text: 'go' }, { ...n, text: '\nTarget' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['_Ref100000009'] })] };
    const out = rtfText(await writeRtf(t));
    expect(out).toContain('\\bkmkstart _Ref100000009}');
    const back = (await readRtf(rtfBytes(out))).doc;
    expect(back.paras[1].marks).toEqual(['_Ref100000009']);
  });
});

// ---------------------------------------------------------------- PowerPoint

describe('PowerPoint reader ▸ a shape or picture with a coordinate that is not a length is kept in a default place', () => {
  const PNG_URI = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  async function saved(make: (d: Doc) => void): Promise<Record<string, Uint8Array>> {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => make(host));
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    return unzipSync(await writePptx(data, opts));
  }
  const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
  const kinds = (files: Record<string, Uint8Array>) => readPptx(zipSync(files)).slides[1].contents.shapes.map((s) => s.kind).sort();
  const patched = (files: Record<string, Uint8Array>, from: string, to: string) => {
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml).toContain(from);
    return { ...files, 'ppt/slides/slide2.xml': strToU8(xml.replace(from, to)) };
  };
  it('a box', async () => {
    const files = await saved((d) => { d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160 } as Omit<Shape, 'id'>); });
    const bad = patched(files, '<a:off x="1270000" y="1270000"/>', '<a:off x="abc" y="1270000"/>');
    expect(kinds(bad)).toEqual(['rect']);
    expect(readPptx(zipSync(bad)).warnings).toContain(BOX_NOTE);
  });
  it('a picture', async () => {
    const files = await saved((d) => { d.addShape({ kind: 'picture', x1: 100, y1: 300, x2: 180, y2: 360, src: PNG_URI, px: { w: 40, h: 30 } } as Omit<Shape, 'id'>); });
    const bad = patched(files, '<a:ext cx="1016000" cy="762000"/>', '<a:ext cx="1016000" cy="oops"/>');
    expect(kinds(bad)).toEqual(['picture']);
    expect(readPptx(zipSync(bad)).warnings).toContain(BOX_NOTE);
  });
  it('says nothing for a box that reads', async () => {
    const files = await saved((d) => { d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160 } as Omit<Shape, 'id'>); });
    expect(readPptx(zipSync(files)).warnings).not.toContain(BOX_NOTE);
  });
});

describe('PowerPoint reader ▸ a group whose size was recovered flips about its children\'s middle', () => {
  const PNG_URI = `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`;
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  it('puts the children where a group of their own size puts them', async () => {
    void PNG_URI;
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => {
      host.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, grp: 5 } as Omit<Shape, 'id'>);
      host.addShape({ kind: 'oval', x1: 300, y1: 120, x2: 400, y2: 200, grp: 5 } as Omit<Shape, 'id'>);
    });
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const files = unzipSync(await writePptx(data, opts));
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    const group = '<a:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>';
    expect(xml).toContain(group);
    const flipped = (g: string) => zipSync({ ...files, 'ppt/slides/slide2.xml': strToU8(xml.replace(group, g)) });
    const whole = readPptx(flipped(group.replace('<a:xfrm>', '<a:xfrm flipH="1">'))).slides[1].contents.shapes.map((s) => [s.kind, s.x1, s.x2]);
    const recovered = readPptx(flipped(group.replace('<a:xfrm>', '<a:xfrm flipH="1">').replace('<a:ext cx="3810000" cy="1270000"/>', '<a:ext cx="0" cy="0"/>'))).slides[1].contents.shapes.map((s) => [s.kind, s.x1, s.x2]);
    expect(whole.length).toBe(2);
    expect(recovered).toEqual(whole);
  });
});

// ================================================================ a second round of fixes

/** A SEQ field written as Word writes one: begin, code, separator, result, end, each in a run whose properties are `rpr`. */
const seqField = (code: string, result: string, shown: { code?: boolean; result?: boolean } = {}) => {
  const rp = (hidden: boolean | undefined) => (hidden ? '<w:rPr><w:vanish/></w:rPr>' : '');
  const c = rp(!shown.code), r = rp(!shown.result);
  return `<w:r>${c}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${c}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${c}<w:fldChar w:fldCharType="separate"/></w:r>`
    + `<w:r>${r}<w:t>${result}</w:t></w:r><w:r>${c}<w:fldChar w:fldCharType="end"/></w:r>`;
};
const visibleFigure = (n: number) => `<w:p><w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seqField('SEQ Figure \\* ARABIC', String(n), { code: true, result: true })}<w:r><w:t>. Shown</w:t></w:r></w:p>`;

describe('DOCX reader ▸ a plain caption number whose result is hidden text is counted and shown as nothing', () => {
  it('result only in w:vanish: not a Table of Figures entry, and the next caption counts after it', async () => {
    const body = `<w:p>${seqField('SEQ Figure \\* ARABIC', '1', { code: true })}</w:p>${visibleFigure(2)}`;
    const { doc } = await readDocx(wordFile(body));
    const [hidden, shown] = seqs(doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('1');
    expect(fieldTexts(doc).get(shown.id)).toBe('2');
    expect(tofEntries(doc, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('the whole field in w:vanish, its code too', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${seqField('SEQ Figure \\* ARABIC', '1')}</w:p>${visibleFigure(2)}`));
    expect(seqs(doc)[0].o.hidden).toBe(true);
    expect(tofEntries(doc, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('one with \\h, shown or not, is hidden and keeps its cached number', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${seqField('SEQ Figure \\h', '5', { code: true, result: true })}</w:p>${visibleFigure(6)}`));
    const [hidden] = seqs(doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('5');
    expect(tofEntries(doc, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('stays hidden, and keeps counting, through a save in Word format', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${seqField('SEQ Figure \\* ARABIC', '1', { code: true })}</w:p>${visibleFigure(2)}`));
    const back = (await readDocx(await writeDocx(doc, deps))).doc;
    const [hidden] = seqs(back);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('1');
    expect(tofEntries(back, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('a caption number read as \\h from RTF still counts after it is saved as DOCX and opened again', async () => {
    const rtf = await readRtf(rtfDoc(`{\\field{\\*\\fldinst SEQ Figure \\\\h}{\\fldrslt 1}}\\par Figure ${plainSeq}. Shown\\par`));
    const back = (await readDocx(await writeDocx(rtf.doc, deps))).doc;
    expect(seqs(back).map((x) => !!x.o.hidden)).toEqual([true, false]);
    expect(fieldTexts(back).get(seqs(back)[1].id)).toBe('2');
  });
});

describe('DOCX and RTF writers ▸ a hidden caption number with no cached number is written as the number it counts to', () => {
  const make = (): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '\n' }, objectRun(2, n), { ...n, text: '\nFigure ' }, objectRun(3, n)],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure', switches: '\\s 1 \\h', text: '', hidden: true }, 3: { kind: 'seq', name: 'Figure' } } };
  };
  it('DOCX: the hidden field\'s result is 2, and the caption after it is 3', async () => {
    const files = unzipSync(await writeDocx(make(), deps));
    const xml = partOf(files, 'word/document.xml');
    expect(/SEQ Figure \\s 1 \\h[\s\S]*?<w:t[^>]*>2<\/w:t>/.test(xml)).toBe(true);
    const back = (await readDocx(zipSync(files))).doc;
    expect(fieldTexts(back).get(seqs(back)[2].id)).toBe('3');
  });
  it('RTF: the same', async () => {
    const out = rtfText(await writeRtf(make()));
    expect(out).toContain('{\\v {\\field{\\*\\fldinst{ SEQ Figure \\\\s 1 \\\\h }}{\\fldrslt{{\\f0\\fs22 2}}}}}');
  });
});

describe('Own clipboard ▸ a hidden caption number is still hidden when pasted', () => {
  it('keeps hidden with its cached number', () => {
    const got = ownObject({ kind: 'seq', name: 'Figure', hidden: true, text: '3', switches: '\\s 1' });
    expect(got).toMatchObject({ kind: 'seq', name: 'Figure', hidden: true, text: '3' });
  });
});

describe('Document mode ▸ a hidden caption number is not an invisible character in what is copied, and the Cross-reference list shows its number', () => {
  const hiddenDoc = () => ({
    runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '. Scheme' }] as never,
    paras: [{}], objects: { 1: { kind: 'seq', name: 'Figure', hidden: true, text: '3', switches: '\\s 1' } } as never,
  });
  it('plain text and HTML copied hold no zero width space', async () => {
    const { dm, f } = await docMode(hiddenDoc());
    f.ed.selectAll();
    const data = new Map<string, string>();
    dm.copy({ clipboardData: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '' }, preventDefault() {} } as never, false);
    expect(data.get('text/plain')).toBe('Figure . Scheme');
    expect(data.get('text/html')).not.toContain('\u200b');
    // (the first test here loads the document mode, which takes more than 5 seconds on a busy machine)
  }, 30_000);
  it('the Cross-reference list names a hidden caption by its number', async () => {
    const asked: { title: string; fields: { options?: { label: string }[] }[] }[] = [];
    const ui = await import('../src/ui/ask');
    const spy = vi.spyOn(ui, 'ask').mockImplementation((async (title: string, fields: { options?: { label: string }[] }[]) => { asked.push({ title, fields }); return null; }) as never);
    try {
      const { DocInsertUI } = await import('../src/ui/doc-insert-ui');
      const { DocFile } = await import('../src/document/doc-file');
      const f = new DocFile({ ...newDocument(), ...hiddenDoc() } as DocText);
      const insert = new DocInsertUI({ file: () => f, ed: () => f.ed, insertObject: () => 1, stopBox: () => {}, flash: () => {}, focus: () => {}, quickParts: () => [], setQuickParts: () => {}, author: () => 'A' } as never);
      await insert.crossReference();
      expect(asked[0].fields[0].options!.map((x) => x.label)).toEqual(['Caption: Figure 3. Scheme']);
    } finally { spy.mockRestore(); }
  });
});

describe('ODT writer ▸ a hidden caption number is written as nothing, not as a zero width space', () => {
  it('the paragraph text holds only what is shown', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Scheme ' }, objectRun(2, n)], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'seq', name: 'Figure', hidden: true, text: '3' }, 2: { kind: 'seq', name: 'Figure' } } };
    const { writeOdt } = await import('../src/io/odt');
    const files = unzipSync(await writeOdt(t, deps as never));
    const content = partOf(files, 'content.xml');
    expect(content).not.toContain('\u200b');
    const back = await readOdt(zipSync(files));
    expect(rt.plainText(back.doc.runs)).toBe('Figure . Scheme 2');
  });
});

describe('Table of Figures ▸ a paragraph of only zero width characters is not an entry', () => {
  it('a caption whose line shows nothing but zero width characters is left out', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [objectRun(1, n), { ...n, text: '\u200c\u200d\ufeff\n' }, { ...n, text: 'Figure ' }, objectRun(2, n), { ...n, text: '. Real' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'seq', name: 'Figure', hidden: true, text: '' }, 2: { kind: 'seq', name: 'Figure' } } };
    expect(tofEntries(t, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Real']);
  });
});

describe('DOCX writer ▸ a second caption on a line is bookmarked from the start of the line, as the RTF writer does', () => {
  it('its bookmark holds the text before it, through its number', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Scheme ' }, objectRun(2, n), { ...n, text: '. See ' }, objectRun(3, n), { ...n, text: ' ' }, objectRun(4, n)],
      paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Scheme' }, 3: { kind: 'ref', target: 1 }, 4: { kind: 'ref', target: 2 } } };
    const xml = partOf(unzipSync(await writeDocx(t, deps)), 'word/document.xml');
    /** The words from a bookmark's start to its end. */
    const held = (name: string) => {
      const tag = `" w:name="${name}"/>`;
      const at = xml.indexOf(tag);
      const id = /w:id="(\d+)$/.exec(xml.slice(0, at))![1];
      const end = xml.indexOf(`<w:bookmarkEnd w:id="${id}"/>`);
      expect(end).toBeGreaterThan(at);
      return [...xml.slice(at, end).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    };
    expect(held('_Ref100000001')).toBe('Figure 1');
    expect(held('_Ref100000002')).toBe('Figure 1. Scheme 1');
    const back = (await readDocx(await writeDocx(t, deps))).doc;
    const refs = Object.values(back.objects).filter((o) => o.kind === 'ref').map((o) => (o as { target: number }).target);
    const seqIds = Object.entries(back.objects).filter(([, o]) => o.kind === 'seq').map(([k]) => Number(k));
    expect(refs).toEqual(seqIds);
  });
});

describe('RTF writer ▸ a caption bookmark kept for a link, of another caption\'s naming, does not take a caption\'s name', () => {
  const words = (rtf: string) => rtf.replace(/\{\\\*\\fldinst\{[^}]*\}\}/g, '').replace(/\{\\\*\\bkmk(?:start|end) [^}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/g, '').replace(/[{}]/g, '');
  const held = (out: string, name: string) => {
    const start = out.indexOf(`{\\*\\bkmkstart ${name}}`), end = out.indexOf(`{\\*\\bkmkend ${name}}`);
    return start >= 0 && end > start ? words(out.slice(start, end)).trim() : null;
  };
  it('a reference finds its own caption, not the paragraph the link goes to', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // (the paragraph of "Other" holds a bookmark named as caption 1's would be, which a link goes to)
    const t: DocText = { ...d, runs: [{ ...n, text: 'See ' }, objectRun(3, n), { ...n, link: '#_Ref100000001', text: ' or go' }, { ...n, text: '\nFigure ' }, objectRun(1, n), { ...n, text: '. Mine\nOther text' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['_Ref100000001'] })],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 1 } } };
    const out = rtfText(await writeRtf(t));
    const name = /REF (_Ref\w+) /.exec(out)![1];
    expect(held(out, name)).toBe('Figure 1');
    // (the bookmark the link goes to is still written)
    expect(out).toContain('{\\*\\bkmkstart _Ref100000001}');
    // (and the reference opened again is a live one, to the caption's number)
    const back = (await readRtf(rtfBytes(out))).doc;
    const ref = Object.keys(back.objects).map(Number).find((id) => back.objects[id].kind === 'ref');
    expect(ref !== undefined && fieldTexts(back).get(ref)).toBe('Figure 1');
  });
  it('a caption in the paragraph that also holds the kept bookmark gets both, the link\'s and its own', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'See ' }, objectRun(3, n), { ...n, link: '#_Ref100000001', text: ' go\nFigure ' }, objectRun(1, n), { ...n, text: '. Mine' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['_Ref100000001'] })], objects: { 1: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 1 } } };
    const out = rtfText(await writeRtf(t));
    const name = /REF (_Ref\w+) /.exec(out)![1];
    expect(name).not.toBe('_Ref100000001');
    expect(held(out, name)).toBe('Figure 1');
    expect(out).toContain('{\\*\\bkmkstart _Ref100000001}');
  });
});

describe('RTF writer ▸ a nested list of another kind inside a list, at any level, carries the outer count on', () => {
  const markers = async (ps: Partial<ParaStyle>[]) => listInfo((await readRtf(await writeRtf(docOf(ps.map((p, i) => ({ text: 'P' + i, ps: p })))))).doc.paras).map((x) => x.marker);
  const star = (level: number): Partial<ParaStyle> => ({ list: 'bullet', level, bullet: '★' });
  const tick = (level: number): Partial<ParaStyle> => ({ list: 'bullet', level, bullet: '✓' });
  it('1. a. bullet bullet b. 2.', async () => {
    expect(await markers([{ list: 'number' }, { list: 'number', level: 1 }, star(2), tick(2), { list: 'number', level: 1 }, { list: 'number' }])).toEqual(['1.', 'a.', '★', '✓', 'b.', '2.']);
  });
  it('1. bullet bullet a. b. 2.: a numbered item at the level of the bullets does not take a bullet', async () => {
    expect(await markers([{ list: 'number' }, star(1), tick(1), { list: 'number', level: 1 }, { list: 'number', level: 1 }, { list: 'number' }])).toEqual(['1.', '★', '✓', 'a.', 'b.', '2.']);
  });
  it('1. bullet bullet 2. at the outer level, as before', async () => {
    expect(await markers([{ list: 'number' }, star(1), tick(1), { list: 'number' }])).toEqual(['1.', '★', '✓', '2.']);
  });
});

describe('Word table prints ▸ cell prints that are not rows of strings, or a crafted span, cost nothing and change nothing', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const table = (cells: string) => new DOMParser().parseFromString(`<w:tbl xmlns:w="${W}"><w:tr>${cells}</w:tr></w:tbl>`, 'application/xml').documentElement;
  const cell = (span = 1) => `<w:tc><w:tcPr>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}</w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>`;
  it('a null row, a row that is not a list, or an entry that is not text is no print to compare with: every cell is Word\'s', async () => {
    const { wordTablePrint, wordCellPrints } = await import('../src/io/native-print');
    const tbl = table(cell());
    const stored = wordTablePrint(tbl);
    const good = wordCellPrints(tbl);
    expect(wordChangedCells(stored, good, tbl)).toEqual([[false]]);
    for (const bad of [[null], [{ length: 1 }], [[1]], 'text', [['x'], null]]) expect(wordChangedCells(stored, bad as never, tbl)).toBeNull();
  });
  it('a row holds at most 1024 grid columns (what a table made here holds) however many a crafted span claims', async () => {
    const { wordCellPrints } = await import('../src/io/native-print');
    const rows = wordCellPrints(table(cell(1000000) + cell(1000000) + cell(1000000)));
    expect(rows[0].length).toBeLessThanOrEqual(1024);
  });
});

describe('DOCX reader ▸ a table with content controls keeps its look in the cells Word left alone', () => {
  it('only the cell with the control is Word\'s; the other keeps its small capitals', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B', smallCaps: true }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 100, y2: 40, table }] };
    const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
    const files = unzipSync(await writeDocx(t, deps));
    const xml = partOf(files, 'word/document.xml');
    const run = /<w:r>(?:(?!<\/w:r>)[\s\S])*<w:t[^>]*>A<\/w:t><\/w:r>/.exec(xml)![0];
    // (Word put a content control round the first cell's text)
    files['word/document.xml'] = strToU8(xml.replace(run, `<w:sdt><w:sdtPr><w:tag w:val="t1"/></w:sdtPr><w:sdtContent>${run}</w:sdtContent></w:sdt>`));
    const { doc } = await readDocx(zipSync(files));
    const o = Object.values(doc.objects).find((x) => x.kind === 'drawing');
    const back = o?.kind === 'drawing' ? o.contents.shapes.find((x) => x.kind === 'table')?.table : undefined;
    expect(back?.rows[0][0].runs.some((r) => r.cc)).toBe(true);
    expect(back?.rows[0][1].runs.map((r) => !!r.smallCaps)).toEqual([true]);
  });
});

describe('PowerPoint reader ▸ a group whose place or size is missing or no length still flips and turns about its children, and says so', () => {
  const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  const group = '<a:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>';
  async function made(): Promise<{ files: Record<string, Uint8Array>; xml: string }> {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => {
      host.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, grp: 5 } as Omit<Shape, 'id'>);
      host.addShape({ kind: 'oval', x1: 300, y1: 120, x2: 400, y2: 200, grp: 5 } as Omit<Shape, 'id'>);
    });
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const files = unzipSync(await writePptx(data, opts));
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml).toContain(group);
    return { files, xml };
  }
  const read = (m: { files: Record<string, Uint8Array>; xml: string }, g: string) => {
    const got = readPptx(zipSync({ ...m.files, 'ppt/slides/slide2.xml': strToU8(m.xml.replace(group, g)) }));
    return { shapes: got.slides[1].contents.shapes.map((s) => [s.kind, s.x1, s.x2]), warnings: got.warnings };
  };
  const flipped = (inner: string) => `<a:xfrm flipH="1">${inner}<a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>`;
  it('an ext that is not a length', async () => {
    const m = await made();
    const whole = read(m, group.replace('<a:xfrm>', '<a:xfrm flipH="1">'));
    const bad = read(m, flipped('<a:off x="1270000" y="1270000"/><a:ext cx="abc" cy="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
    expect(whole.warnings).not.toContain(BOX_NOTE);
  });
  it('an ext missing', async () => {
    const m = await made();
    const whole = read(m, group.replace('<a:xfrm>', '<a:xfrm flipH="1">'));
    const bad = read(m, flipped('<a:off x="1270000" y="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
  });
  it('an off that is not a length is the corner, with the children\'s size', async () => {
    const m = await made();
    const bad = read(m, flipped('<a:off x="1270000" y="oops"/><a:ext cx="3810000" cy="1270000"/>'));
    expect(bad.shapes.length).toBe(2);
    expect(bad.warnings).toContain(BOX_NOTE);
  });
});

describe('PowerPoint reader ▸ a shape with an a:xfrm lacking its place or its size, and a layout placeholder with a bad box, are kept and said', () => {
  const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  const build = async (add: (d: Doc) => void) => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => add(host));
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    return unzipSync(await writePptx(data, opts));
  };
  it('a shape with no a:off, and one with no a:ext', async () => {
    const files = await build((d) => { d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160 } as Omit<Shape, 'id'>); });
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    for (const [from, to] of [['<a:off x="1270000" y="1270000"/>', ''], ['<a:ext cx="1270000" cy="762000"/>', '']]) {
      expect(xml).toContain(from);
      const got = readPptx(zipSync({ ...files, 'ppt/slides/slide2.xml': strToU8(xml.replace(from, to)) }));
      expect(got.slides[1].contents.shapes.map((s) => s.kind)).toEqual(['rect']);
      expect(got.warnings).toContain(BOX_NOTE);
    }
  });
  it('a layout placeholder whose place is no length', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('title');
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const files = unzipSync(await writePptx(data, opts));
    // (a file with no master of ours, whose Section Header layout is the slide's: its placeholders' places are read for the layout made of it)
    const slideRels = partOf(files, 'ppt/slides/_rels/slide2.xml.rels');
    const layoutPath = 'ppt/slideLayouts/' + /slideLayouts\/(slideLayout\d+\.xml)/.exec(slideRels)![1];
    const prs = partOf(files, 'ppt/presentation.xml').replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, '');
    const layout = (bad: boolean) => partOf(files, layoutPath).replace(/ type="\w+" preserve/, ' type="secHead" preserve')
      .replace(/(<p:ph [^>]*\/><\/p:nvPr><\/p:nvSpPr><p:spPr><a:xfrm><a:off x=")\d+"/, bad ? '$1abc"' : '$&');
    const sld = partOf(files, 'ppt/slides/slide2.xml').replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/g, '');
    const open = (bad: boolean) => readPptx(zipSync({ ...files, 'ppt/presentation.xml': strToU8(prs), 'ppt/slides/slide2.xml': strToU8(sld), [layoutPath]: strToU8(layout(bad)) }));
    expect(layout(true)).not.toBe(layout(false));
    expect(open(true).warnings).toContain(BOX_NOTE);
    expect(open(false).warnings).not.toContain(BOX_NOTE);
  });
});

describe('PowerPoint reader ▸ a shape with a picture fill that is not kept says so', () => {
  const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
  it('a callout with a picture fill and an outline comes in with the outline, and the note', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    host.edit('make', () => { host.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160 } as Omit<Shape, 'id'>); });
    const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
    const files = unzipSync(await writePptx(data, opts));
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    // (a callout, which the library has no shape for, with a picture fill and an outline)
    const sp = /<p:spPr><a:xfrm>[\s\S]*?<\/p:spPr>/.exec(xml)![0];
    const withPic = sp.replace('prst="rect"', 'prst="chartPlus"').replace('<a:noFill/>', '<a:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>');
    expect(withPic).not.toBe(sp);
    // (as PowerPoint writes one: with no tag of ours)
    const plain = xml.replace(sp, withPic).replace('<p:nvPr><p:custDataLst><p:tags r:id="rId2"/></p:custDataLst></p:nvPr>', '<p:nvPr/>');
    const got = readPptx(zipSync({ ...files, 'ppt/slides/slide2.xml': strToU8(plain) }));
    expect(got.slides[1].contents.shapes.length).toBeGreaterThan(0);
    expect(got.warnings.some((w) => /Picture fills/.test(w))).toBe(true);
  });
});

describe('DOCX reader ▸ colors from the theme in Word shapes, run shading and paragraph shading follow the document\'s color map', () => {
  const THEME = '<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Test">'
    + '<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="222222"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="FF0000"/></a:accent1><a:accent2><a:srgbClr val="00FF00"/></a:accent2><a:hlink><a:srgbClr val="0000FF"/></a:hlink></a:clrScheme></a:themeElements></a:theme>';
  // (a dark document: background 1 is dark 1, text 1 is light 1; accent 1 is accent 2's color, the link color the first accent's: ECMA-376 Part 1, 17.15.1.20)
  const MAP = `<?xml version="1.0"?><w:settings ${W_NS}><w:clrSchemeMapping w:bg1="dark1" w:t1="light1" w:bg2="dark2" w:t2="light2" w:accent1="accent2" w:accent2="accent2" w:accent3="accent3" w:accent4="accent4" w:accent5="accent5" w:accent6="accent6" w:hyperlink="accent1" w:followedHyperlink="followedHyperlink"/></w:settings>`;
  const parts = { 'word/theme/theme1.xml': THEME, 'word/settings.xml': MAP };
  const rels = `<Relationship Id="rId8" Type="${REL}theme" Target="theme/theme1.xml"/><Relationship Id="rId9" Type="${REL}settings" Target="settings.xml"/>`;
  const box = (fill: string) => `<wps:wsp><wps:cNvPr id="5" name="Shape 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 40)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</wps:spPr>`
    + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Words</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>';
  const fillOf = async (clr: string) => textboxes((await readDocx(wordFile(shapeDrawing(box(`<a:solidFill>${clr}</a:solidFill>`)), parts, rels))).doc)[0].fill;
  it('a shape filled with Background 1 is dark 1 here', async () => { expect(await fillOf('<a:schemeClr val="bg1"/>')).toBe('#000000'); });
  it('Text 1 is light 1', async () => { expect(await fillOf('<a:schemeClr val="tx1"/>')).toBe('#ffffff'); });
  it('Accent 1 is the color of the accent the map points it to', async () => { expect(await fillOf('<a:schemeClr val="accent1"/>')).toBe('#00ff00'); });
  it('without a map entry the names stand for the theme\'s own', async () => {
    const plain = textboxes((await readDocx(wordFile(shapeDrawing(box('<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>')), { 'word/theme/theme1.xml': THEME }, `<Relationship Id="rId8" Type="${REL}theme" Target="theme/theme1.xml"/>`))).doc)[0].fill;
    expect(plain).toBe('#ffffff');
  });
  it('run shading and paragraph shading with a theme fill take the theme color through the map', async () => {
    const body = '<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="background2"/></w:pPr><w:r><w:rPr><w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1"/></w:rPr><w:t>Words</w:t></w:r></w:p>';
    const { doc } = await readDocx(wordFile(body, parts, rels));
    expect(doc.runs[0].highlight).toBe('#00ff00');
    expect(doc.paras[0].shade).toBe('#222222');
  });
});

// ---------------------------------------------------------------- fields through every file

describe('Field round trip ▸ a hidden caption number and a table\'s cell prints survive each file that holds them', () => {
  const hiddenOnes = (): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '. Shown ' }, objectRun(2, n)], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'seq', name: 'Figure', switches: '\\s 1', text: '3', hidden: true }, 2: { kind: 'seq', name: 'Figure' } } };
  };
  const hiddenOf = (t: DocText) => seqs(t).map((x) => ({ hidden: !!x.o.hidden, text: x.o.hidden ? x.o.text : undefined }));
  const WANT = [{ hidden: true, text: '3' }, { hidden: false, text: undefined }];
  it('RTF', async () => { expect(hiddenOf((await readRtf(await writeRtf(hiddenOnes()))).doc)).toEqual(WANT); });
  it('DOCX', async () => { expect(hiddenOf((await readDocx(await writeDocx(hiddenOnes(), deps))).doc)).toEqual(WANT); });
  it('own clipboard JSON', () => {
    const o = hiddenOnes().objects[1];
    expect(ownObject(JSON.parse(JSON.stringify(o)))).toEqual(o);
  });
  it('DOCX model: each drawn table keeps the print of each of its cells, by row and column', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 100, y2: 40, table }] };
    const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
    const item = partOf(unzipSync(await writeDocx(t, deps)), 'customXml/item1.xml');
    const model = JSON.parse(new DOMParser().parseFromString(item, 'application/xml').documentElement.textContent!) as { tables: Record<string, { pr?: string; cp?: string[][] }> };
    const entry = Object.values(model.tables)[0];
    expect(typeof entry.pr).toBe('string');
    expect(entry.cp?.length).toBe(1);
    expect(entry.cp?.[0].length).toBe(2);
    expect(entry.cp?.[0].every((c) => typeof c === 'string' && c.length > 0)).toBe(true);
    expect(entry.cp?.[0][0]).not.toBe(entry.cp?.[0][1]);
  });
});
