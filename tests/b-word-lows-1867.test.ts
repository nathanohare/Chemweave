// @vitest-environment jsdom
//
// Word, RTF, OpenDocument and pasted web text: small faults. Every file read here is built here (not made by any
// program), and the text is made up. RTF is the 1.9.1 specification; Word files ECMA-376 Part 1; OpenDocument ODF 1.3 Part 3.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { htmlToRich } from '../src/text/html';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt } from '../src/io/odt';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { defaultHeaderFooter, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const HEX = Array.from(PNG, (b) => b.toString(16).padStart(2, '0')).join('');
const deps: DocxDeps = { async picture() { return { png: PNG, x: 0, y: 0, w: 100, h: 50 }; }, async svgToPng() { return PNG; } };
const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const latin = (b: Uint8Array): string => Array.from(b, (c) => String.fromCharCode(c)).join('');
const plain = (d: { runs: TextRun[] }): string => d.runs.map((r) => r.text).join('');
const docXml = async (d: DocText, more: Partial<DocxDeps> = {}): Promise<string> => strFromU8(unzipSync(await writeDocx(d, { ...deps, ...more }))['word/document.xml']);

interface P { text?: string; obj?: number; ps?: Partial<ParaStyle>; style?: string }
/** A document of these paragraphs, each of plain text or one object. */
function docOf(paras: P[], objects: Record<number, DocObject> = {}): DocText {
  const d = newDocument();
  const st = (p: P) => d.styles[(p.style ?? 'Normal') as 'Normal'];
  const runs: TextRun[] = paras.flatMap((p, i) => {
    const look = runStyleOf(st(p));
    return [...(p.obj !== undefined ? [objectRun(p.obj, look)] : [{ ...look, text: p.text ?? '' }]), ...(i < paras.length - 1 ? [{ ...look, text: '\n' }] : [])];
  });
  return { ...d, runs, objects, paras: paras.map((p) => paraFromStyle(st(p), p.ps ?? {})) };
}

describe('Pasted web text nested very deep', () => {
  const deep = (inner: string, tag = 'span') => `${`<${tag}>`.repeat(260)}${inner}${`</${tag}>`.repeat(260)}`;
  const text = (html: string) => plain(htmlToRich(html)!);
  it('keeps the spaces, tabs and blank lines of preformatted text', () => {
    expect(text(`<div>${deep('<pre>a   b\n\n\tc</pre>')}</div>`)).toBe('a   b\n\n\tc');
    // (a new line at the end is the end of its line, not an empty one)
    expect(text(`<div>${deep('<pre>a\n</pre>')}</div>`)).toBe('a');
  });
  it('keeps a line break that is all a tag holds', () => {
    expect(text(`<div>One${deep('<br>')}Two</div>`)).toBe('One\nTwo');
    // (in a list item, the second line is the same item's)
    const got = htmlToRich(`<ul><li>One${deep('<br>')}Two</li></ul>`)!;
    expect(plain(got)).toBe('One\nTwo');
    expect(got.paras?.map((p) => p.list)).toEqual(['bullet', 'bullet']);
  });
  it('keeps the space between a last line and the text after its tag', () => {
    expect(text(`<div>${deep('One<br>two ')}<b>three</b></div>`)).toBe('One\ntwo three');
    // (a block after it starts one line, not two)
    for (const next of ['<p>b</p>', '<ul><li>b</li></ul>', '<span><p>b</p></span>']) expect(text(`<div>${deep('<div>a</div>')}${next}</div>`), next).toBe('a\nb');
    expect(text(`<div><p>${deep('a<br>')}</p><p>b</p></div>`)).toBe('a\nb');
    // (as before: one line, and nothing for spaces round a block)
    expect(text(`<div>${deep(' One ')}<b>two</b></div>`)).toBe('One two');
    expect(text(`<div>${deep('One<br>two ', 'div')}<p>three</p></div>`).split('\n').map((s) => s.trimEnd())).toEqual(['One', 'two', 'three']);
  });
});

describe('RTF files', () => {
  const read = (body: string, head = '') => readRtf(bytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}${head}${body}}`)).doc;
  it('take a color past 255 as 255', () => {
    expect(read('\\pard\\cf1 a\\par', '{\\colortbl;\\red300\\green-5\\blue16;}').runs[0].color).toBe('#ff0010');
  });
  it('take a font size of nothing as 12 pt and a huge one as the largest there is', () => {
    expect(read('\\pard\\fs0 a\\par').runs[0].size).toBe(12);
    expect(read('\\pard\\fs-20 a\\par').runs[0].size).toBe(12);
    // (1638 pt: the largest size Word's Font box takes)
    expect(read('\\pard\\fs999999 a\\par').runs[0].size).toBe(1638);
    expect(read('\\pard\\fs21 a\\par').runs[0].size).toBe(10.5);
  });
  it('take paper too small to write on as Letter, a poster as it is, and no more than 3 m', () => {
    // twips, 20 to a point: Letter is 12240 × 15840 (RTF 1.9.1, Document Formatting Properties: the defaults of \paperw and \paperh)
    expect(read('\\pard a\\par', '\\paperw0\\paperh10').page).toMatchObject({ w: 612, h: 792 });
    // (A0 is 841 × 1189 mm, ISO 216: 47679 × 67408 twips)
    const a0 = read('\\pard a\\par', '\\paperw47679\\paperh67408').page;
    expect(a0.w).toBeCloseTo(841 * 72 / 25.4, 0);
    expect(a0.h).toBeCloseTo(1189 * 72 / 25.4, 0);
    expect(read('\\pard a\\par', '\\paperw2000000000\\paperh15840').page.w).toBeLessThanOrEqual(8504);
  });
  it('show ? for a \\\' with no two hex digits after it', () => {
    expect(plain(read("\\pard a\\'-1b\\par"))).not.toContain('\uffff');
    expect(plain(read("\\pard caf\\'e9\\par"))).toContain('café');
    // (the brace after one is still the group's end)
    const got = read("\\pard a{\\b x\\'4}y\\par");
    expect(plain(got)).toContain('ax?y');
    expect(got.runs.find((r) => r.text.includes('y'))?.bold).toBeUndefined();
  });
  it('read \\slmult1 written before its \\sl', () => {
    // RTF 1.9.1, Paragraph Formatting Properties: \slmult1, multiple line spacing relative to Single; 240 twips a line
    const one = read('\\pard\\slmult1\\sl360 a\\par').paras[0];
    expect(one.line).toBe(1.5);
    expect(one.linePt).toBeUndefined();
    expect(read('\\pard\\sl360\\slmult1 a\\par').paras[0].line).toBe(1.5);
    // (it holds until \pard: the next paragraph's \sl is a multiple too, and \slmult0 after it gives points)
    expect(read('\\pard\\slmult1\\sl360 a\\par\\sl480 b\\par').paras.map((p) => [p.line, p.linePt])).toEqual([[1.5, undefined], [2, undefined]]);
    expect(read('\\pard\\sl360\\slmult1 a\\par\\sl-480\\slmult0 b\\par').paras[1]).toMatchObject({ linePt: 24, lineRule: 'exact' });
    // (\slmult0: points; and the next paragraph, after \pard, has none of it)
    expect(read('\\pard\\slmult0\\sl360 a\\par').paras[0].linePt).toBeGreaterThan(0);
    expect(read('\\pard\\slmult1\\sl360 a\\par\\pard\\sl360 b\\par').paras[1].linePt).toBeGreaterThan(0);
  });
  it('start a list again at an override that gives no number', () => {
    const lists = String.raw`{\*\listtable{\list\listtemplateid1{\listlevel\levelnfc0\levelstartat1{\leveltext\'02\'00.;}{\levelnumbers\'01;}\fi-360\li720}\listid5}}`
      + String.raw`{\*\listoverridetable{\listoverride\listid5\listoverridecount0\ls1}{\listoverride\listid5\listoverridecount1{\lfolevel\listoverridestartat}\ls2}}`;
    const got = read('\\pard\\ls1 a\\par\\pard\\ls1 b\\par\\pard\\ls2 c\\par\\pard\\ls2 d\\par', lists);
    expect(got.paras.map((p) => p.list)).toEqual(['number', 'number', 'number', 'number']);
    expect(got.paras[2].startAt).toBe(1);
    expect(got.paras[3].startAt).toBeUndefined();
  });
  it('show a floating picture that only its shape\'s properties hold, as large as the shape, once', () => {
    const pict = `{\\pict\\pngblip\\picw40\\pich30\\picwgoal800\\pichgoal600 ${HEX}}`;
    const shp = (more: string) => `\\pard a{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright2160\\shpbottom1440\\shpwr2{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn pib}{\\sv ${pict}}}}${more}}\\par`;
    const pics = (d: DocText) => d.runs.flatMap((r) => (r.obj !== undefined && d.objects[r.obj]?.kind === 'picture' ? [d.objects[r.obj]] : []));
    // 2160 × 1440 twips
    expect(pics(read(shp('')))).toMatchObject([{ w: 108, h: 72 }]);
    expect(pics(read(shp(`{\\shprslt ${pict}}`)))).toHaveLength(1);
    // (the result, where there is one, is what is shown: one that can't be read in the properties takes nothing from it)
    expect(pics(read(shp(`{\\shprslt ${pict}}`).replace(pict, '{\\pict\\pngblip\\picw40\\pich30 }')))).toHaveLength(1);
    // (cropped, whichever is written first: 16384 of 65536 is a quarter; a hidden one is not shown; no larger than 22 inches)
    const prop = (name: string, v: number) => `{\\sp{\\sn ${name}}{\\sv ${v}}}`;
    expect(pics(read(shp(prop('cropFromLeft', 16384))))).toMatchObject([{ w: 108, h: 72, crop: { l: 0.25 } }]);
    expect(pics(read(shp(prop('fHidden', 1))))).toHaveLength(0);
    expect(pics(read(shp('').replace('shpright2160', 'shpright2000000000')))).toMatchObject([{ w: 1584, h: 72 }]);
    // (in a group: its own result shows them all)
    expect(pics(read(`\\pard {\\shpgrp{\\*\\shpinst\\shpleft0${shp('').slice('\\pard a'.length, -4)}}{\\shprslt ${pict}}}\\par`))).toHaveLength(1);
  });
});

describe('Saved RTF', () => {
  it('names only the Symbol font a symbol font', async () => {
    const d = docOf([{ text: 'ab' }]);
    d.runs = [{ ...d.runs[0], font: 'Segoe UI Symbol', text: 'a' }, { ...d.runs[0], font: 'Symbol', text: 'b' }];
    const out = latin(await writeRtf(d));
    expect(out).toMatch(/\\fcharset0 Segoe UI Symbol;/);
    expect(out).toMatch(/\\fcharset2 Symbol;/);
  });
  it('leaves out of an index what is left out of the text', async () => {
    const d = docOf([{ text: 'Kept', ps: { xe: [{ main: 'Alpha' }] } }, { text: 'Hidden', ps: { xe: [{ main: 'Beta' }] } }, { text: 'Last' }, { obj: 1 }], { 1: { kind: 'index' } as DocObject });
    const hidden = new Set(d.runs.slice(1, 4));
    const list = (s: string) => s.slice(s.indexOf('INDEX'));
    expect(list(latin(await writeRtf(d)))).toContain('Beta');
    const out = list(latin(await writeRtf(d, { gone: (r) => hidden.has(r) })));
    expect(out).toContain('Alpha');
    expect(out).not.toContain('Beta');
  });
  it('leaves out of a Word file\'s index and table of authorities what is left out of the text', async () => {
    const d = docOf([{ text: 'Kept', ps: { xe: [{ main: 'Alpha' }] } }, { text: 'Hidden', ps: { xe: [{ main: 'Beta' }] } }, { text: 'Last' }, { obj: 1 }], { 1: { kind: 'index' } as DocObject });
    const hidden = new Set(d.runs.slice(1, 4));
    const list = (s: string) => s.slice(s.indexOf(' INDEX'));
    expect(list(await docXml(d))).toContain('Beta');
    const out = list(await docXml(d, { gone: () => (r) => hidden.has(r) }));
    expect(out).toContain('Alpha');
    expect(out).not.toContain('Beta');
  });
  it('gives a heading the bookmark a link in a header\'s table goes to', async () => {
    const d = docOf([{ text: 'Methods', style: 'Heading1' }, { text: 'Text' }], {});
    const link = '#heading:0';
    d.objects = { 5: { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: 'Go', link }] }]], head: 0, lines: 'grid' } } as never };
    d.hf = { ...defaultHeaderFooter(), bodies: { header: { runs: [objectRun(5, {})], paras: [{}] } } };
    const body = { ...d, hf: { ...d.hf, bodies: { header: { runs: [{ text: 'Go', link }], paras: [{}] } } } };
    const marks = (s: string) => [...s.matchAll(/\\bkmkstart ([^}]+)\}/g)].map((m) => m[1]);
    const want = marks(latin(await writeRtf(body)));
    expect(want.length).toBeGreaterThan(0);
    expect(marks(latin(await writeRtf(d)))).toEqual(want);
  });
});

describe('A turned photo in saved RTF', () => {
  it('is made upright whichever of its two type names it has', async () => {
    // (a JPEG's start with an Exif orientation of 6, a quarter turn: Exif 2.32, 4.6.4, tag 0x0112; then its frame header, 40 × 30)
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9]);
    for (const mime of ['image/jpeg', 'image/jpg']) {
      const o = { kind: 'picture', src: `data:${mime};base64,${btoa(latin(jpg))}`, w: 30, h: 40 } as DocObject;
      const out = latin(await writeRtf(docOf([{ obj: 1 }], { 1: o }), { svgToPng: async () => PNG }));
      expect(out, mime).toContain('\\pngblip');
      expect(out, mime).not.toContain('\\jpegblip');
    }
  });
});

describe('The tab stops of a saved contents', () => {
  // a landscape section after a portrait one: Letter with 1 inch margins, 468 pt of text on one, 648 pt on the other
  const land = { page: { w: 792, h: 612, top: 72, right: 72, bottom: 72, left: 72 } };
  const doc = (page: object = land.page): DocText => {
    const d = docOf([{ text: 'Methods', style: 'Heading1' }, { obj: 1, ps: { section: { type: 'nextPage', page } as never } }, { text: 'End' }], { 1: { kind: 'toc', levels: 3 } });
    return { ...d, page: { ...d.page, w: 612, h: 792, top: 72, right: 72, bottom: 72, left: 72 } };
  };
  it('are at the right of its own section\'s text in a Word file', async () => {
    const xml = await docXml(doc());
    const toc = xml.slice(xml.indexOf('w:val="TOC1"'));
    // 648 pt = 12960 twips
    expect(/<w:tab w:val="right" w:leader="dot" w:pos="(\d+)"/.exec(toc)?.[1]).toBe('12960');
  });
  it('are at the right of its own section\'s text in RTF, or of one of its columns', async () => {
    const at = async (page: object) => { const s = latin(await writeRtf(doc(page))); return /\\tqr\\tldot\\tx(\d+)/.exec(s.slice(s.indexOf('TOC ')))?.[1]; };
    expect(await at(land.page)).toBe('12960');
    // two columns 36 pt apart: (648 − 36) / 2 = 306 pt
    expect(await at({ ...land.page, cols: 2, colGap: 36 })).toBe('6120');
  });
});

describe('Saved Word files', () => {
  it('keep a header\'s last place when its own text has a tab in it', async () => {
    const d = docOf([{ text: 'Text' }]);
    d.hf = { ...defaultHeaderFooter(), header: ['Example Lab', '', 'A\tB'], numbers: 'none' };
    const files = unzipSync(await writeDocx(d, deps));
    const header = Object.entries(files).filter(([n]) => /word\/header\d*\.xml/.test(n)).map(([, b]) => strFromU8(b)).join('');
    expect(header).toContain('Example Lab');
    expect(header).toMatch(/>A</);
    expect(header).toMatch(/>B</);
  });
  it('write a paragraph\'s bookmark once where a bibliography stands in its line', async () => {
    const d = docOf([{ text: 'x', ps: { marks: ['here'] } }], { 1: { kind: 'toc', levels: 3 } });
    const N = d.runs[0];
    d.runs = [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }];
    const xml = await docXml(d);
    expect(xml.match(/<w:bookmarkStart [^>]*w:name="here"/g)).toHaveLength(1);
  });
  it('give a heading that goes on after a page break in its line the bookmark its contents entry goes to', async () => {
    const d = docOf([{ text: 'Results and', style: 'Heading1' }, { text: 'discussion', style: 'Heading1', ps: { pageBreak: true, soft: true } }, { obj: 1 }], { 1: { kind: 'toc', levels: 3 } });
    const xml = await docXml(d);
    const links = [...xml.matchAll(/<w:hyperlink w:anchor="([^"]+)"/g)].map((m) => m[1]);
    const marks = [...xml.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((l) => !marks.includes(l))).toEqual([]);
  });
  it('give form fields names a bookmark can have, and no two the same but for their capitals', async () => {
    const f = (name: string): DocObject => ({ kind: 'form', type: 'text', name, value: '' }) as DocObject;
    const xml = await docXml(docOf([{ obj: 1 }, { obj: 2 }, { obj: 3 }], { 1: f('2nd'), 2: f('Mass'), 3: f('mass') }));
    // (a paragraph's bookmark that is the field's name in other capitals is the field's, written once)
    const both = await docXml(docOf([{ obj: 1, ps: { marks: ['MASS'] } }], { 1: f('Mass') }));
    expect(both.match(/<w:bookmarkStart [^>]*w:name="mass"/gi)).toHaveLength(1);
    const names = [...xml.matchAll(/<w:ffData><w:name w:val="([^"]*)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(3);
    // (17.16.5 and 17.13.6.2: the field's name is a bookmark's; a bookmark's name starts with a letter)
    for (const n of names) expect(n).toMatch(/^[A-Za-z]/);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
    expect(names[1]).toBe('Mass');
  });
});

describe('An embedded object after a group of pictures in a saved Word file', () => {
  it('has the picture shape type outside the group\'s fallback, which Word passes over', async () => {
    const src = `data:image/png;base64,${btoa(latin(PNG))}`;
    const pic = (x: number): DocObject => ({ kind: 'picture', src, w: 40, h: 30, float: { wrap: 'topBottom', side: 'left', x, y: 0, group: 1 } }) as unknown as DocObject;
    const drawing = { kind: 'drawing', contents: { atoms: [{ id: 1, el: 'O', x: 0, y: 0, charge: 0 }], bonds: [], captions: [], arrows: [], shapes: [] } } as unknown as DocObject;
    const d = docOf([{ obj: 1 }, { obj: 3 }], { 1: pic(0), 2: pic(60), 3: drawing });
    d.runs = [d.runs[0], objectRun(2, d.runs[0]), ...d.runs.slice(1)];
    const xml = await docXml(d, { chemdrawObjects: true, cdx: () => new Uint8Array([1]) } as Partial<DocxDeps>);
    expect(xml).toContain('<mc:Fallback>');
    expect(xml).toContain('<w:object');
    const read = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
    expect(read.match(/<v:shapetype id="_x0000_t75"/g)).toHaveLength(1);
    expect(read.indexOf('<v:shapetype')).toBeLessThan(read.indexOf('type="#_x0000_t75"'));
  });
});

describe('A text box in the title of a drawn table in a Word file', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const NS = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
  const box = `<w:r><w:drawing ${NS}><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1828800" cy="457200"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Text Box 1"/><wp:cNvGraphicFramePr/>`
    + '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
    + '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  it('starts the new page the title started, and the table after it does not start another', async () => {
    const table = { cols: [100], rows: [[{ runs: [{ text: 'a' }] }]], head: 0, lines: 'grid', title: [{ text: 'Table 1' }] } as unknown as TableData;
    const o = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } } as unknown as DocObject;
    const files = unzipSync(await writeDocx(docOf([{ text: 'Before' }, { obj: 1, ps: { pageBreak: true, marks: ['t1'] } }], { 1: o }), deps));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain(W);
    files['word/document.xml'] = strToU8(xml.replace('Table 1</w:t></w:r>', `Table 1</w:t></w:r>${box}`));
    const back = (await readDocx(zipSync(files))).doc;
    const boxAt = back.runs.findIndex((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'textbox');
    expect(boxAt).toBeGreaterThan(0);
    const para = plain({ runs: back.runs.slice(0, boxAt) }).split('\n').length - 1;
    expect(back.paras.map((p, i) => (p.pageBreak ? i : -1)).filter((i) => i >= 0)).toEqual([para]);
    // (and the bookmark is on the table alone)
    expect(back.paras.map((p, i) => (p.marks?.includes('t1') ? i : -1)).filter((i) => i >= 0)).toEqual([para + 1]);
  });
});

describe('OpenDocument texts', () => {
  const file = (body: string, auto = '', styles = '', layout = ''): Uint8Array => {
    const ns = ['office', 'style', 'text', 'table'].map((k) => `xmlns:${k}="urn:oasis:names:tc:opendocument:xmlns:${k}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
    return zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'content.xml': strToU8(`<office:document-content ${ns}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
      'styles.xml': strToU8(`<office:document-styles ${ns}><office:styles>${styles}</office:styles><office:automatic-styles>${layout}</office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="PL"/></office:master-styles></office:document-styles>`),
    });
  };
  const span = (props: string, parent = '') => readOdt(file('<text:p><text:span text:style-name="T1">a</text:span></text:p>', `<style:style style:name="T1" style:family="text"${parent ? ' style:parent-style-name="Hi"' : ''}><style:text-properties ${props}/></style:style>`, parent && `<style:style style:name="Hi" style:family="text"><style:text-properties ${parent}/></style:style>`)).doc.runs[0];
  it('read no spaces for a count of 0', () => {
    expect(plain(readOdt(file('<text:p>a<text:s text:c="0"/>b<text:s/>c<text:s text:c=" 3 "/>d</text:p>')).doc)).toBe('ab c   d');
  });
  it('take a transparent background as no highlight, over the one of the style it is based on', () => {
    expect(span('fo:font-weight="bold"', 'fo:background-color="#ffff00"').highlight).toBe('#ffff00');
    expect(span('fo:background-color="transparent"', 'fo:background-color="#ffff00"').highlight).toBeUndefined();
  });
  it('take the font\'s family where its name is empty', () => {
    expect(span('style:font-name="" fo:font-family="Georgia"').font).toBe('Georgia');
  });
  it('take no page or text size that cannot be laid out', () => {
    expect(span('fo:font-size="99999pt"').size).toBe(1638);
    const page = (props: string) => readOdt(file('<text:p>a</text:p>', '', '', `<style:page-layout style:name="PL"><style:page-layout-properties ${props}/></style:page-layout>`)).doc.page;
    const usual = page('');
    expect(page('fo:page-width="1pt" fo:page-height="-5in"')).toMatchObject({ w: usual.w, h: usual.h });
    expect(page('fo:page-width="900000in" fo:page-height="11in"').w).toBeLessThanOrEqual(8504);
    expect(page('fo:page-width="8in" fo:page-height="11in" fo:margin-left="-2in"')).toMatchObject({ w: 576, h: 792, left: 0 });
  });
});
