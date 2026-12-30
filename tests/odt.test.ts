// @vitest-environment jsdom
//
// OpenDocument text (.odt) in Document mode: saved, and opened again (ours and LibreOffice's).

import { crc32 } from '../src/render/image-header';
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { newDocument, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { readOdt, writeOdt, isOdt, points, zipFiles, NESTED_NOTE, ODT_BOX_NOTE, ODT_CHANGES_NOTE, ODT_TABLES_NOTE, TRACKED_DELETIONS_NOTE } from '../src/io/odt';
import { blankRef } from '../src/document/references';
import { writeRtf } from '../src/io/rtf';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function sample(): DocText {
  const d = newDocument();
  const H = d.styles.Heading1, N = d.styles.Normal;
  const runs: TextRun[] = [
    { ...runStyleOf(H), text: 'Synthesis\n' },
    { ...runStyleOf(N), text: 'Dissolve in ' },
    { ...runStyleOf(N), formula: true, text: 'CH2Cl2' },
    { ...runStyleOf(N), text: '  & stir ' },
    { ...runStyleOf(N), bold: true, color: '#c00000', text: '<1 h>' },
    { ...runStyleOf(N), obj: 1, text: '￼' },
    { ...runStyleOf(N), link: 'https://doi.org/10.1000/x', text: ' (ref)' },
    { ...runStyleOf(N), text: '\nFirst step\nSecond step\n' },
    { ...runStyleOf(N), obj: 2, text: '￼' },
    { ...runStyleOf(N), text: '\n' },
    { ...runStyleOf(N), obj: 3, text: '￼' },
  ];
  return {
    ...d, runs,
    paras: [paraFromStyle(H, { style: 'Heading1' }), paraFromStyle(N, {}), paraFromStyle(N, { list: 'number' }), paraFromStyle(N, { list: 'number' }), paraFromStyle(N, {}), { ...paraFromStyle(N, { pageBreak: true }), align: 'center' }],
    objects: {
      1: { kind: 'note', runs: [{ ...runStyleOf(N), text: 'Dry solvent.' }] },
      2: { kind: 'table', table: { cols: [100, 120], head: 1, lines: 'grid', rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '85%' }] }]] } },
      3: { kind: 'picture', src: PNG, w: 72, h: 36, px: { w: 1, h: 1 } },
    },
    page: { ...d.page, w: 595.28, h: 841.89 },
  };
}

describe('ODT', () => {
  it('reads lengths in any unit as points', () => {
    expect(points('1in')).toBe(72);
    expect(points('2.54cm')).toBe(72);
    expect(points('12pt')).toBe(12);
  });

  it('saves a valid package: the mimetype first and uncompressed', async () => {
    const bytes = await writeOdt(sample());
    expect(isOdt(bytes)).toBe(true);
    const files = unzipSync(bytes);
    expect(Object.keys(files)[0]).toBe('mimetype');
    const content = strFromU8(files['content.xml']);
    expect(content).toContain('<text:h text:style-name="P1" text:outline-level="1">');
    expect(content).toContain('<text:s text:c="1"/>');
    expect(content).toContain('&lt;1 h&gt;');
    expect(Object.keys(files).some((k) => k.startsWith('Pictures/'))).toBe(true);
    // well-formed XML
    for (const f of ['content.xml', 'styles.xml', 'meta.xml', 'META-INF/manifest.xml']) {
      const d = new DOMParser().parseFromString(strFromU8(files[f]), 'application/xml');
      expect(d.getElementsByTagName('parsererror').length).toBe(0);
    }
  });

  it('opens what it saves', async () => {
    const { doc } = readOdt(await writeOdt(sample()));
    const text = rt.plainText(doc.runs);
    expect(text.split('\n').slice(0, 4)).toEqual(['Synthesis', 'Dissolve in CH2Cl2  & stir <1 h>￼ (ref)', 'First step', 'Second step']);
    expect(doc.paras[0].style).toBe('Heading1');
    expect(doc.paras[2].list).toBe('number');
    expect(doc.runs.find((r) => r.text === '2')?.sub).toBe(true);
    expect(doc.runs.find((r) => r.text === '<1 h>')).toMatchObject({ bold: true, color: '#c00000' });
    expect(doc.runs.find((r) => r.text === ' (ref)')?.link).toBe('https://doi.org/10.1000/x');
    const objs = Object.values(doc.objects);
    const note = objs.find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toBe('Dry solvent.');
    const tb = objs.find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && tb.table.rows.map((r) => r.map((c) => rt.plainText(c.runs)))).toEqual([['Entry', 'Yield'], ['1', '85%']]);
    expect(tb?.kind === 'table' && [tb.table.cols, tb.table.head]).toEqual([[100, 120], 1]);
    expect(objs.find((o) => o.kind === 'picture')).toMatchObject({ w: 72, h: 36, src: PNG });
    const last = doc.paras[doc.paras.length - 1];
    expect(last).toMatchObject({ align: 'center', pageBreak: true });
    expect(doc.page.w).toBeCloseTo(595.28, 1);
    expect(doc.styles.Normal.font).toBe(sample().styles.Normal.font);
  });

  it('opens a LibreOffice document', () => {
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0">
<office:font-face-decls><style:font-face style:name="Liberation Serif" svg:font-family="'Liberation Serif'"/></office:font-face-decls>
<office:automatic-styles><style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:text-align="justify" fo:margin-bottom="0.247cm" fo:line-height="150%"/></style:style><style:style style:name="T1" style:family="text"><style:text-properties fo:font-style="italic"/></style:style><style:style style:name="T2" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style></office:automatic-styles>
<office:body><office:text><text:sequence-decls/><text:h text:style-name="Heading_20_2" text:outline-level="2">Methods</text:h><text:p text:style-name="P1">The <text:span text:style-name="T1">ee</text:span> was 98%<text:span text:style-name="T2">a</text:span>,<text:s text:c="2"/>see<text:tab/>SI.</text:p><text:list text:style-name="L1"><text:list-item><text:p>one</text:p></text:list-item></text:list></office:text></office:body></office:document-content>`;
    const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"><office:styles><style:style style:name="Standard" style:family="paragraph"><style:text-properties style:font-name="Liberation Serif" fo:font-size="12pt"/></style:style><text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style></office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="21.001cm" fo:page-height="29.7cm" fo:margin-left="2cm" fo:margin-right="2cm" fo:margin-top="2cm" fo:margin-bottom="2cm"/></style:page-layout></office:automatic-styles></office:document-styles>`;
    const bytes = zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]]);
    expect(isOdt(bytes)).toBe(true);
    const { doc } = readOdt(bytes);
    expect(rt.plainText(doc.runs)).toBe('Methods\nThe ee was 98%a,  see\tSI.\none');
    expect(doc.paras[0].style).toBe('Heading2');
    expect(doc.paras[1]).toMatchObject({ align: 'justify', line: 1.5, spaceAfter: 7 });
    expect(doc.paras[2].list).toBe('number');
    expect(doc.runs.find((r) => r.text === 'ee')).toMatchObject({ italic: true, font: 'Liberation Serif', size: 12 });
    expect(doc.runs.find((r) => r.text === 'a')?.sup).toBe(true);
    expect(doc.page.left).toBeCloseTo(56.69, 1);
  });
});

describe('Saving bibliographies, text boxes and contents (#761)', () => {
  const refsOf = () => [
    { ...blankRef('article'), id: 'r-a', authors: ['Researcher, Example'], title: 'First Example', journal: 'J. Example Lab', year: '2020', volume: '1', pages: '1–2' },
    { ...blankRef('article'), id: 'r-b', authors: ['Lab, Example'], title: 'Second Example', journal: 'J. Example Lab', year: '2021', volume: '2', pages: '3–4' },
  ];

  it('writes each bibliography entry as a paragraph of its own', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d, references: refsOf(),
      runs: [{ ...N, obj: 1, text: '￼' }, { ...N, obj: 2, text: '￼' }, { ...N, text: '\n' }, { ...N, obj: 3, text: '￼' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'cite', refs: ['r-a'] }, 2: { kind: 'cite', refs: ['r-b'] }, 3: { kind: 'bib' } },
    };
    const warned: string[] = [];
    const { doc } = readOdt(await writeOdt(t, { warn: (n) => warned.push(n) }));
    const lines = rt.plainText(doc.runs).split('\n');
    expect(lines.length).toBe(3);
    expect(lines[1]).toContain('First Example');
    expect(lines[1]).not.toContain('Second Example');
    expect(lines[2]).toContain('Second Example');
    expect(warned).toEqual([]);
  });

  it('writes a text box as a frame and opens it again with its text and place', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'Before ' }, { ...N, obj: 1, text: '￼' }, { ...N, text: ' after.' }],
      paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'textbox', runs: [{ ...N, bold: true, text: 'Boxed' }, { ...N, text: '\nSecond line' }], paras: [{ align: 'center' }, {}], w: 144, h: 50, fill: '#ffff00', float: { wrap: 'square', x: 72, y: 36, xFrom: 'page', yFrom: 'page' } } },
    };
    const bytes = await writeOdt(t);
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    expect(content).toContain('<draw:text-box fo:min-height="50pt">');
    const warnings: string[] = [];
    const { doc, warnings: read } = readOdt(bytes);
    warnings.push(...read);
    expect(warnings).toEqual([]);
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).toBe('Before  after.');
    const box = Object.values(doc.objects).find((o) => o.kind === 'textbox');
    expect(box).toMatchObject({ kind: 'textbox', w: 144, h: 50, fill: '#ffff00', float: { wrap: 'square', x: 72, y: 36, xFrom: 'page', yFrom: 'page' } });
    expect(box?.kind === 'textbox' && rt.plainText(box.runs)).toBe('Boxed\nSecond line');
    expect(box?.kind === 'textbox' && box.runs[0]).toMatchObject({ bold: true, text: 'Boxed' });
    expect(box?.kind === 'textbox' && box.paras?.[0].align).toBe('center');
  });

  it('says so when a table of contents or another object is left out', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: '￼' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 } } };
    const warned: string[] = [];
    await writeOdt(t, { warn: (n) => warned.push(n) });
    expect(warned).toEqual([ODT_TABLES_NOTE]);
  });
});

describe('Tracked changes in ODT (#763)', () => {
  it('says so when tracked deletions are left out', () => {
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"';
    const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ns}><office:body><office:text><text:tracked-changes><text:changed-region text:id="ct1"><text:deletion><office:change-info><dc:creator>Researcher</dc:creator><dc:date>2026-12-04T10:30:00</dc:date></office:change-info><text:p>for 2 h </text:p></text:deletion></text:changed-region></text:tracked-changes><text:p>Stir <text:change text:change-id="ct1"/>overnight.</text:p></office:text></office:body></office:document-content>`;
    const { doc, warnings } = readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true]]));
    expect(rt.plainText(doc.runs)).toBe('Stir overnight.');
    expect(warnings).toContain(TRACKED_DELETIONS_NOTE);
  });

  it('says so when tracked changes are accepted on saving, a note\'s too', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'Stir overnight' }, { ...N, obj: 1, text: '￼' }],
      paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'note', runs: [{ ...N, text: 'Dry' }, { ...N, rev: 'del|Researcher|2026-12-04T10:30:00Z', text: ' and degassed' }, { ...N, text: ' solvent.' }] } },
    };
    const warned: string[] = [];
    const { doc } = readOdt(await writeOdt(t, { warn: (n) => warned.push(n) }));
    expect(warned).toEqual([ODT_CHANGES_NOTE]);
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toBe('Dry solvent.');
    // (a document with no changes saves without a word)
    const quiet: string[] = [];
    await writeOdt({ ...t, objects: {} }, { warn: (n) => quiet.push(n) });
    expect(quiet).toEqual([]);
  });
});

describe('Cropped pictures in ODT (#764)', () => {
  /** A PNG's signature, header (w × h pixels) and, when given, its resolution (pHYs, pixels a meter: PNG 1.2, 4.2.4.2). */
  function pngOf(w: number, h: number, perMeter?: number): Uint8Array {
    const be = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const chunk = (type: string, data: number[]) => [...be(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, ...be(crc32(Uint8Array.from([...[...type].map((c) => c.charCodeAt(0)), ...data])))];
    return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(w), ...be(h), 8, 6, 0, 0, 0]), ...(perMeter ? chunk('pHYs', [...be(perMeter), ...be(perMeter), 1]) : []), ...chunk('IEND', [])]);
  }
  const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
  const odtWith = (png: Uint8Array, clip: string, w: string, h: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD}><office:automatic-styles><style:style style:name="fr1" style:family="graphic"><style:graphic-properties fo:clip="${clip}"/></style:style></office:automatic-styles><office:body><office:text><text:p><draw:frame draw:style-name="fr1" text:anchor-type="as-char" svg:width="${w}" svg:height="${h}"><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p></office:text></office:body></office:document-content>`), true],
    ['Pictures/a.png', png, false],
  ]);

  it('opens a picture cropped with fo:clip as cropped, the clip measured on its own size at 96 dpi', () => {
    // 200 × 100 pixels at 96 dpi is 150 × 75 pt; rect(top, right, bottom, left) cuts 15 pt, 30 pt, 0, 15 pt
    const { doc } = readOdt(odtWith(pngOf(200, 100), 'rect(15pt, 30pt, 0pt, 15pt)', '105pt', '60pt'));
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ w: 105, h: 60, px: { w: 200, h: 100 } });
    expect(pic?.kind === 'picture' && pic.crop).toEqual({ t: 0.2, r: 0.2, b: 0, l: 0.1 });
  });

  it('measures the clip at the resolution the PNG gives', () => {
    // 3937 pixels a meter is 100 dpi (3937 × 0.0254 = 99.9998): 200 × 100 pixels are 144 × 72 pt
    const { doc } = readOdt(odtWith(pngOf(200, 100, 3937), 'rect(18pt, 36pt, 0pt, 0pt)', '108pt', '54pt'));
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    expect(pic?.kind === 'picture' && pic.crop).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });

  it('saves the cropped picture as the part shown, which opens again uncropped at the same size', async () => {
    const { doc } = readOdt(odtWith(pngOf(200, 100), 'rect(15pt, 30pt, 0pt, 15pt)', '105pt', '60pt'));
    const part = pngOf(140, 80);
    const bytes = await writeOdt(doc, { cropPicture: async () => part });
    const pic = Object.values(readOdt(bytes).doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ w: 105, h: 60 });
    expect(pic?.kind === 'picture' && pic.crop).toBeUndefined();
  });
});

describe('Line breaks (Shift+Enter) in ODT (#765)', () => {
  function softDoc(): DocText {
    const d = newDocument();
    const H = runStyleOf(d.styles.Heading1), N = runStyleOf(d.styles.Normal);
    return {
      ...d,
      runs: [{ ...H, text: 'Synthesis of\nbenzoic acid\n' }, { ...N, text: 'First line\nsecond line\nOxidize toluene\nwith permanganate' }],
      paras: [
        paraFromStyle(d.styles.Heading1, { style: 'Heading1' }), { ...paraFromStyle(d.styles.Heading1, { style: 'Heading1' }), soft: true },
        paraFromStyle(d.styles.Normal, {}), { ...paraFromStyle(d.styles.Normal, {}), soft: true },
        paraFromStyle(d.styles.Normal, { list: 'number' }), { ...paraFromStyle(d.styles.Normal, { list: 'number' }), soft: true, cont: true },
      ],
    };
  }

  it('writes a line break as text:line-break in its paragraph, not as a new paragraph', async () => {
    const content = strFromU8(unzipSync(await writeOdt(softDoc()))['content.xml']);
    const plain = content.replace(/<\/?text:span[^>]*>/g, '');
    expect(plain).toContain('Synthesis of<text:line-break/>benzoic acid</text:h>');
    expect(content.match(/<text:h /g)).toHaveLength(1);
    expect(plain).toContain('First line<text:line-break/>second line</text:p>');
    expect(plain).toContain('Oxidize toluene<text:line-break/>with permanganate</text:p>');
  });

  it('opens what it saves with the lines as lines of their paragraphs', async () => {
    const { doc } = readOdt(await writeOdt(softDoc()));
    expect(rt.plainText(doc.runs).split('\n')).toEqual(['Synthesis of', 'benzoic acid', 'First line', 'second line', 'Oxidize toluene', 'with permanganate']);
    expect(doc.paras.map((p) => [p.style ?? '', !!p.soft])).toEqual([['Heading1', false], ['Heading1', true], ['', false], ['', true], ['', false], ['', true]]);
    expect(doc.paras[5]).toMatchObject({ list: 'number', cont: true });
  });
});

describe('ODT lists: each level\'s kind, and numbered paragraphs', () => {
  const NSL = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  // a list style numbered at level 1 and bulleted at level 2 (ODF 1.3 Part 3, 16.31: each level has its own style)
  const LIST = '<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/></text:list-style>';
  const odtOf = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSL}><office:automatic-styles>${LIST}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);

  it('takes a nested list\'s kind from its own level of the list style', () => {
    const { doc } = readOdt(odtOf('<text:list text:style-name="L1"><text:list-item><text:p>Step</text:p><text:list><text:list-item><text:p>Detail</text:p></text:list-item></text:list></text:list-item></text:list>'));
    expect(doc.paras.map((p) => [p.list, p.level ?? 0])).toEqual([['number', 0], ['bullet', 1]]);
  });

  it('opens numbered paragraphs (text:numbered-paragraph) as list items, numbered on by their list id', () => {
    const { doc } = readOdt(odtOf('<text:numbered-paragraph text:list-id="a" text:style-name="L1" text:level="1"><text:number>1.</text:number><text:p>First</text:p></text:numbered-paragraph>'
      + '<text:p>Between</text:p>'
      + '<text:numbered-paragraph text:list-id="a" text:style-name="L1" text:level="1"><text:number>2.</text:number><text:p>Second</text:p></text:numbered-paragraph>'
      + '<text:numbered-paragraph text:list-id="a" text:style-name="L1" text:level="2"><text:p>Point</text:p></text:numbered-paragraph>'));
    expect(rt.plainText(doc.runs)).toBe('First\nBetween\nSecond\nPoint');
    expect(doc.paras.map((p) => [p.list ?? '', p.level ?? 0])).toEqual([['number', 0], ['', 0], ['number', 0], ['bullet', 1]]);
    // the second goes on from the first, as its list id says, past the paragraph between them
    expect(doc.paras[2].startAt).toBe(2);
  });

  it('opens a numbered paragraph with no list style it can find as numbered', () => {
    const { doc } = readOdt(odtOf('<text:numbered-paragraph text:list-id="b" text:style-name="Missing"><text:p>First</text:p></text:numbered-paragraph><text:numbered-paragraph text:list-id="b"><text:p>Second</text:p></text:numbered-paragraph>'));
    expect(doc.paras.map((p) => p.list)).toEqual(['number', 'number']);
  });
});

describe('ODT text boxes with sizes and places a damaged file gives', () => {
  const NSB = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const odtOf = (body: string, styles = '') => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSB}><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);

  it('reads a length that isn\'t a number as none', () => {
    expect(points('1.2.3cm')).toBeNull();
    expect(points(`${'9'.repeat(400)}cm`)).toBeNull();
  });

  it('keeps a text box\'s size and place within a page\'s, and saves numbers', async () => {
    const huge = '9'.repeat(400);
    const { doc } = readOdt(odtOf(`<text:p><draw:frame text:anchor-type="paragraph" svg:x="-50000pt" svg:y="${huge}in" svg:width="1.2.3cm" svg:height="5000cm"><draw:text-box><text:p>Boxed</text:p></draw:text-box></draw:frame></text:p>`));
    const box = Object.values(doc.objects).find((o) => o.kind === 'textbox');
    // (a length that isn't a number is none: the width 2 in, as with none, the place 0)
    expect(box).toMatchObject({ w: 144, h: 1584, float: { x: -1584, y: 0 } });
    const content = strFromU8(unzipSync(await writeOdt(doc))['content.xml']);
    expect(content).not.toMatch(/NaN|Infinity/);
  });

  it('saves a text box whose size and place aren\'t numbers with numbers', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: '￼' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'textbox', runs: [{ ...N, text: 'Boxed' }], w: NaN, h: Infinity, float: { wrap: 'square', x: NaN, y: -Infinity } } } };
    const content = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(content).not.toMatch(/NaN|Infinity/);
    const rtf = new TextDecoder().decode(await writeRtf(t));
    expect(rtf).toMatch(/\\shpleft0\\shptop0\\shpright2880\\shpbottom1440/);
  });
});

describe('ODT text boxes inside text boxes', () => {
  const NSB = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const odtOf = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSB}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);

  // (300 deep: the XML parser's own time grows with the square of the depth; without a limit, about 2,000 overflowed the stack)
  it('opens text boxes nested hundreds deep, leaving out those past 8, and says so', () => {
    const open = '<text:p>In<draw:frame text:anchor-type="paragraph" svg:width="2in"><draw:text-box>', close = '</draw:text-box></draw:frame></text:p>';
    const { doc, warnings } = readOdt(odtOf(open.repeat(300) + '<text:p>Deepest</text:p>' + close.repeat(300)));
    expect(Object.values(doc.objects).filter((o) => o.kind === 'textbox')).toHaveLength(8);
    expect(warnings).toContain(NESTED_NOTE);
    expect(rt.plainText(doc.runs).replace(/￼/g, '')).toBe('In');
  });

  it('says a table in a text box was left out of a text box, not a table cell', () => {
    const { warnings } = readOdt(odtOf('<text:p><draw:frame text:anchor-type="paragraph" svg:width="2in"><draw:text-box><table:table><table:table-column/><table:table-row><table:table-cell><text:p>1</text:p></table:table-cell></table:table-row></table:table></draw:text-box></draw:frame></text:p>'));
    expect(warnings).toEqual(['Tables inside text boxes were left out.']);
  });

  it('says a frame anchored to the page inside a text box was left out', () => {
    const { warnings } = readOdt(odtOf('<text:p><draw:frame text:anchor-type="paragraph" svg:width="2in"><draw:text-box><draw:frame text:anchor-type="page" svg:width="1in"><draw:text-box><text:p>Inner</text:p></draw:text-box></draw:frame><text:p>Outer</text:p></draw:text-box></draw:frame></text:p>'));
    expect(warnings).toEqual(['Pictures and text boxes anchored to the page inside a table cell, a note or a text box were left out.']);
  });
});

describe('Where ODT text boxes are anchored', () => {
  const NSB = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const odtOf = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSB}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);
  const boxOf = (doc: DocText) => Object.values(doc.objects).find((o) => o.kind === 'textbox');

  it('places a frame anchored to the page, with no style saying from where, from the page', () => {
    const { doc } = readOdt(odtOf('<text:p>Text<draw:frame text:anchor-type="page" svg:x="1in" svg:y="2in" svg:width="2in"><draw:text-box><text:p>Boxed</text:p></draw:text-box></draw:frame></text:p>'));
    expect(boxOf(doc)).toMatchObject({ float: { x: 72, y: 144, xFrom: 'page', yFrom: 'page' } });
  });

  it('keeps a text box in the line of text (as-char) in the line, and saves it so', async () => {
    const { doc } = readOdt(odtOf('<text:p>Before <draw:frame text:anchor-type="as-char" svg:width="2in"><draw:text-box><text:p>Boxed</text:p></draw:text-box></draw:frame> after</text:p>'));
    expect(boxOf(doc)).toMatchObject({ float: { inline: true, x: 0, y: 0 } });
    const bytes = await writeOdt(doc);
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    expect(content).toMatch(/<draw:frame [^>]*text:anchor-type="as-char"/);
    expect(content).not.toMatch(/<draw:frame [^>]*text:anchor-type="as-char"[^>]*svg:x=/);
    expect(boxOf(readOdt(bytes).doc)).toMatchObject({ float: { inline: true } });
  });

  it('opens a frame anchored to the page outside any paragraph, in the paragraph after it', () => {
    const { doc, warnings } = readOdt(odtOf('<draw:frame text:anchor-type="page" text:anchor-page-number="1" svg:x="1in" svg:y="1in" svg:width="2in"><draw:text-box><text:p>On the page</text:p></draw:text-box></draw:frame><text:p>First</text:p><text:p>Second</text:p>'));
    expect(warnings).toEqual([]);
    expect(rt.plainText(doc.runs)).toBe('￼First\nSecond');
    const box = boxOf(doc);
    expect(box?.kind === 'textbox' && rt.plainText(box.runs)).toBe('On the page');
    expect(box).toMatchObject({ float: { xFrom: 'page', yFrom: 'page' } });
  });

  it('opens one anchored to a later page in the first paragraph of that page', () => {
    const at = (n: number) => `<draw:frame text:anchor-type="page" text:anchor-page-number="${n}" svg:width="2in"><draw:text-box><text:p>Boxed</text:p></draw:text-box></draw:frame>`;
    const text = (body: string) => { const { doc, warnings } = readOdt(odtOf(body)); return [rt.plainText(doc.runs), warnings.length]; };
    expect(text(`${at(2)}<text:p>One</text:p><text:p>Still<text:soft-page-break/> one</text:p><text:p>Two</text:p><text:p>Two</text:p>`)).toEqual(['One\nStill one\n\ufffcTwo\nTwo', 0]);
    expect(text(`${at(3)}<text:p>One</text:p><text:soft-page-break/><text:p>Two</text:p><text:soft-page-break/><text:p>Three</text:p>`)).toEqual(['One\nTwo\n\ufffcThree', 0]);
    // (one after another on the same page, each before a paragraph)
    expect(text(`${at(1)}<text:p>One</text:p>${at(1)}<text:p>Two</text:p>${at(1)}<text:p>Three</text:p>`)).toEqual(['\ufffcOne\n\ufffcTwo\n\ufffcThree', 0]);
    // (a file that doesn't say where its pages end)
    expect(text(`${at(2)}<text:p>One</text:p><text:p>Two</text:p>`)).toEqual(['One\nTwo\n\ufffc', 1]);
  });

  it('opens one after the last paragraph in a paragraph of its own', () => {
    const { doc } = readOdt(odtOf('<text:p>Only</text:p><draw:frame text:anchor-type="page" svg:width="2in"><draw:text-box><text:p>Late</text:p></draw:text-box></draw:frame>'));
    expect(rt.plainText(doc.runs)).toBe('Only\n￼');
    expect(boxOf(doc)).toBeDefined();
  });
});

describe('How ODT text boxes look when saved', () => {
  const boxDoc = (boxes: Record<number, Extract<DocObject, { kind: 'textbox' }>>): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const ids = Object.keys(boxes).map(Number);
    return { ...d, runs: ids.map((id) => ({ ...N, obj: id, text: '￼' })), paras: [paraFromStyle(d.styles.Normal, {})], objects: boxes };
  };
  const box = (extra: Partial<Extract<DocObject, { kind: 'textbox' }>> = {}): Extract<DocObject, { kind: 'textbox' }> => ({ kind: 'textbox', runs: [{ text: 'Boxed' }], w: 144, float: { wrap: 'square', x: 0, y: 0 }, ...extra });

  it('saves a text box\'s line as the frame\'s border, which opens again', async () => {
    const bytes = await writeOdt(boxDoc({ 1: box({ look: { frame: 2, frameColor: '#c00000' } }) }));
    const content = strFromU8(unzipSync(bytes)['content.xml']);
    expect(content).toContain('fo:border="2pt solid #c00000"');
    const again = Object.values(readOdt(bytes).doc.objects).find((o) => o.kind === 'textbox');
    expect(again).toMatchObject({ look: { frame: 2, frameColor: '#c00000' } });
  });

  it('says so when a shape or a gradient fill is saved as a plain box', async () => {
    const warned: string[] = [];
    await writeOdt(boxDoc({ 1: box({ geo: 'ellipse' }), 2: box({ fill: '#ffff00', wfill: '<a:gradFill/>' }) }), { warn: (n) => warned.push(n) });
    expect([...new Set(warned)]).toEqual([ODT_BOX_NOTE]);
  });

  it('gives each frame a name of its own', async () => {
    const named = (name: string) => box({ float: { wrap: 'square', x: 0, y: 0, name } });
    const content = strFromU8(unzipSync(await writeOdt(boxDoc({ 1: named('Notes'), 2: named('Notes'), 3: named('Text Box 1'), 4: box() })))['content.xml']);
    const names = [...content.matchAll(/draw:name="([^"]*)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(4);
    expect(new Set(names).size).toBe(4);
  });
});

describe('Merged cells in ODT tables', () => {
  const NST = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const odtOf = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NST}><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);

  it('keeps a merge a damaged file gives past the table within it, and saves it so', async () => {
    const cell = (t: string, extra = '') => `<table:table-cell${extra}><text:p>${t}</text:p></table:table-cell>`;
    const { doc } = readOdt(odtOf(`<table:table><table:table-column table:number-columns-repeated="2"/><table:table-row>${cell('A', ' table:number-columns-spanned="1000000" table:number-rows-spanned="1e999"')}${cell('B')}</table:table-row><table:table-row>${cell('C')}${cell('D')}</table:table-row></table:table>`));
    const tb = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && tb.table.rows[0][0]).toMatchObject({ span: 2, rowSpan: 2 });
    const content = strFromU8(unzipSync(await writeOdt(doc))['content.xml']);
    expect(content).toContain('table:number-columns-spanned="2" table:number-rows-spanned="2"');
  });

  it('saves a merge past the table as far as the table', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: '￼' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table: { cols: [72, 72], lines: 'grid', rows: [[{ runs: [{ text: 'A' }], span: 9, rowSpan: 9 }, { runs: [{ text: '' }] }], [{ runs: [{ text: '' }] }, { runs: [{ text: '' }] }]] } } } };
    const content = strFromU8(unzipSync(await writeOdt(t))['content.xml']);
    expect(content).toContain('table:number-columns-spanned="2" table:number-rows-spanned="2"');
  });
});
