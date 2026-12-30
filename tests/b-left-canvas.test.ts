// @vitest-environment jsdom
//
// Small faults left from earlier batches: bullets pasted from Word, shapes of Word files that are wholly see-through, a 2-D
// spectrum given the nucleus 1H, and names too long for a file.

import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { replaceFile } from '../src/cli/files';
import { uniqueName } from '../src/io/batch-convert';
import { htmlToRich } from '../src/text/html';
import { SiProject } from '../src/si/project';
import { allWarnings } from '../src/si/checks';
import { buildRows, projectScope } from '../src/si/dashboard';
import type { MolFacts } from '../src/si/chem';
import { exampleFolder } from './review-batch06-helpers';

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const EMU = 12700;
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

it('a list pasted from Word keeps its bullets', () => {
  const item = (level: number, sign: string, font: string) => `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:${font}'><span style='mso-list:Ignore'>${sign}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>One</p>`;
  const bullets = (...items: string[]) => htmlToRich(items.join(''))!.paras.map((p) => [p.list, p.bullet]);
  expect(bullets(item(1, '–', 'Arial'), item(1, '§', 'Wingdings'), item(2, 'o', '"Courier New"'))).toEqual([['bullet', '–'], ['bullet', '■'], ['bullet', '○']]);
  // (the usual one of the level is not said, nor one that can't be told; a number is none)
  expect(bullets(item(1, '·', 'Symbol'), item(1, 'x', 'Webdings'), item(1, '1.', 'Arial'))).toEqual([['bullet', undefined], ['bullet', undefined], ['number', undefined]]);
  // (nor the start of a number that isn't read as one)
  expect(bullets(...['Step 1:', 'Article I', '1', '10', '1:', '一、', 'α', '[lvx]', '[ ]'].map((t) => item(1, t, 'Arial')))).toEqual(Array.from({ length: 9 }, () => ['bullet', undefined]));
  // (older Word's mark, between the comments alone: its font is the one around it, and a font's letter with none is not kept)
  const older = (mark: string) => `<p class=MsoNormal style='mso-list:l0 level1 lfo1'><!--[if !supportLists]-->${mark}<!--[endif]-->One</p>`;
  expect(bullets(older("<span style='font-family:Wingdings'>§</span>"), older('<span>§</span>'), older('<span>·</span>'), older('<span>–</span>'))).toEqual([['bullet', '■'], ['bullet', undefined], ['bullet', undefined], ['bullet', '–']]);
});

it('a rectangle or text box of Word with a wholly see-through fill has none', async () => {
  const box = (fill: string, text = '') => `<wps:wsp><wps:cNvPr id="5" name="Box 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}<a:ln w="12700"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln></wps:spPr>${text}<wps:bodyPr/></wps:wsp>`;
  const color = (alpha: string) => `<a:srgbClr val="FF0000">${alpha}</a:srgbClr>`, clear = '<a:alpha val="0"/>';
  const read = async (fill: string, text?: string) => {
    const got = await readDocx(wordFile(shapeDrawing(box(fill, text)))), o = Object.values(got.doc.objects).find((x) => x.kind === 'textbox') as { fill?: string; wfill?: string };
    return [o.fill ?? o.wfill, got.warnings.filter((w) => /fill/i.test(w)).length];
  };
  const grad = (a: string, b: string) => `<a:gradFill><a:gsLst><a:gs pos="0">${color(a)}</a:gs><a:gs pos="100000">${color(b)}</a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`;
  for (const text of ['', '<wps:txbx><w:txbxContent><w:p><w:r><w:t>One</w:t></w:r></w:p></w:txbxContent></wps:txbx>']) {
    expect(await read(`<a:solidFill>${color(clear)}</a:solidFill>`, text)).toEqual([undefined, 0]);
    expect(await read(grad(clear, clear), text)).toEqual([undefined, 0]);
    expect((await read(`<a:solidFill>${color('')}</a:solidFill>`, text))[0]).toBe('#ff0000');
    expect((await read(grad('', clear), text))[0]).toBeTruthy();
  }
});

it('a 2-D spectrum entered as 1H with its name as the label is not counted as a 1H spectrum', async () => {
  const p = await SiProject.open(exampleFolder()), c = p.compounds.find((x) => Array.isArray((x.data.values as { nmr?: unknown[] })?.nmr))!;
  // (no source needed: ethyl acetate with made-up lists, to see only which of them are counted)
  const info = { smiles: 'CCOC(C)=O', formula: 'C4H8O2', counts: new Map(), mw: 88.1, charge: 0 };
  const counted = (label: string) => {
    (c.data.values as { nmr: unknown[] }).nmr = [{ id: 'h', nucleus: '1H', label, text: '¹H NMR (400 MHz, CDCl₃) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s, 3H).' }];
    return allWarnings(p, c, p.idReport(), { info, generic: [], pieces: [], hTotal: 8, hExch: 0, uniqueCarbons: 4 } as unknown as MolFacts).some((x) => x.check === 'h1');
  };
  expect(['HSQC', 'gHMBC', '1D NOE', '2D-NOESY', '¹H–¹³C HSQC', 'DQFCOSY', 'DEPT-135', '2D', 'DQF-COSY', 'g-HSQC', 'selective 1D NOE', 'multiplicity-edited HSQC', '2D NMR (HSQC)', 'hsqc', 'dept-135', '1d noe', '2d nmr', 'HSQC (CDCl₃)', 'COSY and HSQC', 'HSQC 500 MHz', 'NOESY spectrum'].filter(counted)).toEqual([]);
  // (a label that only speaks of one, or a word that begins like one, leaves the list a ¹H list)
  const others = ['', 'major rotamer', 'assigned by HSQC and COSY', 'E isomer, by NOESY', 'Dept. sample', 'Hoechst dye', 'Noel', 'inadequate shimming', 'inadequate', 'HSQC-assisted assignments', '2D NMR-assisted assignments', 'NOESY confirms E', 'DEPT-Q', '2d'];
  expect(others.filter(counted)).toEqual(others);
});

it('the SI Dashboard asks for no 1H spectrum for a report whose label names a 2-D experiment', async () => {
  const p = await SiProject.open(exampleFolder()), c = p.compounds.find((x) => Array.isArray((x.data.values as { nmr?: unknown[] })?.nmr))!;
  const state = (label: string) => {
    Object.assign(c.data.values as object, { nmr: [{ id: 'h', nucleus: '1H', label, text: '¹H NMR (400 MHz, CDCl₃) δ 2.05 (s, 3H).' }], spectra: [] });
    const scope = { ...projectScope(p), view: { split_nuclei: true } };
    return buildRows(p, scope, { idOf: (x) => x.id, warnings: () => [], label: (r) => r, formula: () => ({ formula: '', generic: [] }), hrmsPpm: () => 0 }).find((r) => r.compound === c)!.cells.get('spectra:1H')?.state;
  };
  expect(state('HSQC')).toBe('not_used');
  expect(state('major rotamer')).not.toBe('not_used');
});

it('a file with a long name can be replaced from the command line', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'long-name-'));
  try {
    const path = join(folder, `${'化'.repeat(80)}.txt`);
    await writeFile(path, 'one');
    await replaceFile(path, 'two');
    expect(await readFile(path, 'utf8')).toBe('two');
    expect(await readdir(folder)).toHaveLength(1);
  } finally { await rm(folder, { recursive: true }); }
});

it('a converted file\'s name fits in the 255 bytes that Linux gives one', () => {
  const used = new Set<string>(), bytes = (s: string) => new TextEncoder().encode(s).length;
  const names = [1, 2].map(() => uniqueName('化'.repeat(150), 'cdxml', used));
  expect(names.map(bytes).every((n) => n <= 255)).toBe(true);
  expect(names[1]).toMatch(/ \(2\)\.cdxml$/);
  // (nor cut in the middle of a character of two units)
  expect(uniqueName(`${'a'.repeat(119)}😀`, 'mol', used)).toBe(`${'a'.repeat(119)}.mol`);
  expect(uniqueName('x'.repeat(120), 'mol', used)).toBe(`${'x'.repeat(120)}.mol`);
});
