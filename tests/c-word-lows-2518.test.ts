// @vitest-environment jsdom
//
// Small faults in reading and saving Word files (coordinators #2518). The rules are Word's, from ECMA-376 Part 1 (the sections
// are named beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { writeOdt } from '../src/io/odt';
import { C4W_MULTICENTER_NOTE } from '../src/io/cml';
import { newDocument, OBJECT_CHAR, type DocText } from '../src/document/document';
import { fmtText, parseFmt, parseRev, revText } from '../src/document/revisions';
import { tablesApart } from '../src/document/split-tables';
import { resolveTable } from '../src/document/table-styles';
import type { TableData, TextRun } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const HEAD = '<?xml version="1.0"?>';
const u8 = (s: string) => new Uint8Array(strToU8(s));

/** A Word file: its body, and other parts by name (styles, comments, fontTable). */
function wordFile(body: string, parts: Record<string, string> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': u8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`),
    '_rels/.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.keys(parts).map((n) => `<Relationship Id="${n}" Type="${REL}${n}" Target="${n}.xml"/>`).join('')}</Relationships>`),
    'word/document.xml': u8(`${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(parts).map(([n, x]) => [`word/${n}.xml`, u8(HEAD + x)])),
  });
}
const p = (text: string, pPr = '', rPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const styles = (x: string) => ({ styles: `<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${x}</w:styles>` });
const read = async (f: Uint8Array) => (await readDocx(f)).doc;
const again = async (t: DocText) => read(await writeDocx(t, deps));
const textOf = (t: { runs: TextRun[] }) => t.runs.map((r) => r.text).join('');
const runWith = (t: { runs: TextRun[] }, s: string) => t.runs.find((r) => r.text.includes(s))!;
const WHO = 'w:author="Researcher" w:date="2026-01-02T03:04:05Z"';

describe('a heading with a table in its line and text after it', () => {
  // (no source needed: which text is bold is set by the test)
  it('keeps the text after the table as it is, bold or not', () => {
    const t = newDocument();
    const h = t.styles.Heading1;
    t.objects = { 5: { kind: 'table', table: { cols: [60], rows: [[{ runs: [{ text: 'a' }] }]] } } as never };
    t.runs = [{ text: 'Results', bold: true }, { text: OBJECT_CHAR, obj: 5 }, { text: 'plain ' }, { text: 'bold', bold: true }];
    t.paras = [{ style: 'Heading1' }];
    const { t: apart } = tablesApart(t, true);
    expect(runWith(apart, 'plain').bold).toBeUndefined();
    expect(runWith(apart, 'bold').bold).toBe(true);
    expect(runWith(apart, 'plain')).toMatchObject({ font: h.font, size: h.size });
  });
});

// 17.4.38 (tblBorders), 17.7.6 (tblStylePr), 17.18.2 (nil: no line)
describe('lines set on a table whose style takes off a line of its heading row', () => {
  const st = (whole: string) => styles(`<w:style w:type="table" w:customStyle="1" w:styleId="Open"><w:name w:val="Open"/><w:tblPr>${whole}</w:tblPr>`
    + '<w:tblStylePr w:type="firstRow"><w:tcPr><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/></w:tcBorders></w:tcPr></w:tblStylePr></w:style>');
  const edge = (n: string) => `<w:${n} w:val="single" w:sz="8" w:space="0" w:color="FF0000"/>`;
  const cell = (s: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(s)}</w:tc>`;
  const tbl = `<w:tbl><w:tblPr><w:tblStyle w:val="Open"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblLook w:val="0020" w:firstRow="1"/></w:tblPr>`
    + `<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${[['a', 'b'], ['c', 'd']].map((r) => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
  it('leaves that line off, whether the style gives the whole table a line there or none', async () => {
    for (const whole of ['', '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="000000"/></w:tblBorders>',
      `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((n) => `<w:${n} w:val="single" w:sz="4" w:color="000000"/>`).join('')}</w:tblBorders>`]) await check(whole);
  });
  it('has the table\'s line where a part has a thinner one than the whole style', async () => {
    const t = await read(wordFile(tbl + p(''), styles(`<w:style w:type="table" w:customStyle="1" w:styleId="Open"><w:name w:val="Open"/><w:tblPr><w:tblBorders>${['top', 'bottom', 'insideH'].map((n) => `<w:${n} w:val="single" w:sz="12" w:color="000000"/>`).join('')}</w:tblBorders></w:tblPr>`
      + '<w:tblStylePr w:type="firstRow"><w:tcPr><w:tcBorders><w:bottom w:val="single" w:sz="4" w:color="00FF00"/></w:tcBorders></w:tcPr></w:tblStylePr></w:style>')));
    const o = Object.values(t.objects).find((x) => x.kind === 'table') as { table: TableData };
    expect(resolveTable(o.table, t.tableStyles).h[1][0]).toMatchObject({ color: '#ff0000', w: 1 });
  });
  const check = async (whole: string) => {
    const t = await read(wordFile(tbl + p(''), st(whole)));
    for (const [at, file] of [['read', t], ['saved', await again(t)]] as const) {
      const o = Object.values(file.objects).find((x) => x.kind === 'table') as { table: TableData };
      const l = resolveTable(o.table, file.tableStyles);
      const none = (x: { style: string } | null) => !x || x.style === 'none';
      expect(none(l.h[0][0]), at).toBe(true);
      expect(none(l.v[0][0]), at).toBe(true);
      expect(l.v[1][0], at).toMatchObject({ color: '#ff0000', w: 1 });
      expect(l.h[2][0], at).toMatchObject({ color: '#ff0000', w: 1 });
      expect(none(l.h[1][0]), at).toBe(true);
    }
  };
});

const COMMENTED = '<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>glucose</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>';
const commentsOf = async (inner: string) => {
  const mc = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
  const t = await read(wordFile(COMMENTED, { comments: `<w:comments ${W} ${mc}><w:comment w:id="0" ${WHO}><w:p>${inner}</w:p></w:comment></w:comments>` }));
  return Object.values(t.comments ?? {});
};
// ECMA-376 Part 3, 7.5 (AlternateContent: one of its branches is used)
describe('a Word comment with text written in two ways', () => {
  it('has that text once, in its formatting too', async () => {
    const [c] = await commentsOf('<w:r><w:t xml:space="preserve">See </w:t></w:r><mc:AlternateContent><mc:Choice Requires="w14"><w:r><w:rPr><w:b/></w:rPr><w:t>Table 1</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:rPr><w:b/></w:rPr><w:t>Table 1</w:t></w:r></mc:Fallback></mc:AlternateContent>');
    expect(c.text).toBe('See Table 1');
    expect((c.runs ?? []).map((r) => r.text).join('')).toBe('See Table 1');
    const para = '<w:p><w:r><w:t>one</w:t></w:r></w:p>';
    const [whole] = await commentsOf(`<w:r><w:t>two</w:t></w:r></w:p><mc:AlternateContent><mc:Choice Requires="w14">${para}</mc:Choice><mc:Fallback>${para}</mc:Fallback></mc:AlternateContent><w:p>`);
    expect(whole.text.trim()).toBe('two\none');
  });
});
// 17.13.5.14 (del), 17.13.5.22 (moveFrom)
describe('a symbol deleted from a Word comment with changes tracked', () => {
  it('is not in the text of the comment', async () => {
    const sym = '<w:r><w:rPr><w:b/></w:rPr><w:sym w:font="Symbol" w:char="F061"/></w:r>';
    const [c] = await commentsOf(`<w:r><w:rPr><w:b/></w:rPr><w:t>Check</w:t></w:r><w:del w:id="7" ${WHO}>${sym}</w:del><w:moveFrom w:id="8" ${WHO}>${sym}</w:moveFrom><w:ins w:id="9" ${WHO}><w:r><w:t xml:space="preserve"> this</w:t></w:r></w:ins>`);
    expect(c.text).toBe('Check this');
    expect((c.runs ?? []).map((r) => r.text).join('')).toBe('Check this');
  });
});

// 17.3.3.30 (sym), 17.8.3.2 (charset)
const sym = (font: string, code: string) => `<w:p><w:r><w:sym w:font="${font}" w:char="${code}"/></w:r></w:p>`;
const fonts = (...f: [string, string][]) => ({ fontTable: `<w:fonts ${W}>${f.map(([n, c]) => `<w:font w:name="${n}"><w:charset w:val="${c}"/></w:font>`).join('')}</w:fonts>` });
describe('a Wingdings check mark in a file that calls the font an ordinary one', () => {
  it('stays a check mark', async () => {
    const plain = textOf(await read(wordFile(sym('Wingdings', 'F0FC') + sym('Webdings', 'F061'), fonts(['Wingdings', '02'], ['Webdings', '02']))));
    expect(textOf(await read(wordFile(sym('Wingdings', 'F0FC') + sym('Webdings', 'F061'), fonts(['Wingdings', '00'], ['Webdings', '00']))))).toBe(plain);
    expect(plain).not.toContain('ü');
    expect(textOf(await read(wordFile(sym('MT Extra', 'F0E5'), fonts(['MT Extra', '00']))))).toBe('\uf0e5');
  });
});
describe('a symbol from a Japanese, Korean or Chinese font', () => {
  it('is that font\'s character, not a Western European letter', async () => {
    // (B1 is the half-width katakana A, U+FF71, in Shift JIS: Unicode, CP932.TXT. In the others it is the first half of a two-byte character: CP949.TXT, CP936.TXT, CP950.TXT)
    const t = await read(wordFile(sym('Lab Jp', 'F0B1') + sym('Lab Kr', 'F0B1') + sym('Lab Sc', 'F0B1') + sym('Lab Tc', 'F0B1') + sym('Lab Kr', 'F041'), fonts(['Lab Jp', '80'], ['Lab Kr', '81'], ['Lab Sc', '86'], ['Lab Tc', '88'])));
    expect(textOf(t)).toBe('\uff71\n\uf0b1\n\uf0b1\n\uf0b1\nA');
    // (a code with no letter in the font's set is the font's own sign: 80 in Shift JIS, D2 in Greek, CP1253.TXT; a plain A stays one in Johab)
    expect(textOf(await read(wordFile(sym('Lab Jp', 'F080') + sym('Lab Gr', 'F0D2') + sym('Lab Jo', 'F041'), fonts(['Lab Jp', '80'], ['Lab Gr', 'A1'], ['Lab Jo', '82']))))).toBe('\uf080\n\uf0d2\nA');
  });
});

// 17.3.3.1 (br): each break starts a page or a column
describe('a page break and a column break at the start of a paragraph', () => {
  it('are both kept, in their order', async () => {
    const br = (type: string) => `<w:r><w:br w:type="${type}"/></w:r>`;
    for (const [a, b] of [['page', 'column'], ['column', 'page']]) {
      const t = await read(wordFile(p('First') + `<w:p>${br(a)}${br(b)}<w:r><w:t>Next</w:t></w:r></w:p>`));
      for (const file of [t, await again(t)]) expect(file.paras.map((x) => (x.pageBreak ? 'page' : '') + (x.colBreak ? 'column' : '')), `${a} ${b}`).toEqual(['', a, b]);
    }
  });
});

describe('a numbered heading that starts with two breaks', () => {
  // (no source needed: the headings, items and bookmarks counted are the ones in the file)
  it('is one item and one heading, with its bookmark on its text', async () => {
    const br = (type: string) => `<w:r><w:br w:type="${type}"/></w:r>`;
    const numbering = `<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    for (const [a, b] of [['page', 'column'], ['page', 'page']]) {
      const body = p('First') + `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:bookmarkStart w:id="3" w:name="Sec"/>${br(a)}${br(b)}<w:r><w:t>Results</w:t></w:r><w:bookmarkEnd w:id="3"/></w:p>`
        + '<w:p><w:r><w:t xml:space="preserve">See </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> REF Sec \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>Results</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
      const t = await read(wordFile(body, { numbering, ...styles('<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>') }));
      for (const file of [t, await again(t)]) {
        expect(file.paras.filter((x) => x.list && !x.cont), `${a} ${b}`).toHaveLength(1);
        expect(file.paras.filter((x) => x.style === 'Heading1'), `${a} ${b}`).toHaveLength(1);
        expect(file.paras[2], `${a} ${b}`).toMatchObject({ list: 'number', style: 'Heading1', marks: ['Sec'] });
        expect(Object.values(file.objects), `${a} ${b}`).toContainEqual(expect.objectContaining({ kind: 'field', code: 'ref', target: 'Sec' }));
      }
    }
  });
});

describe('a Reference beside a table in a file saved with deleted pages', () => {
  // (no source needed: the pages counted are the ones given)
  it('counts the pages that are left', async () => {
    const t = newDocument();
    const rev = 'del|Reviewer|2026-01-03T00:00:00Z';
    t.objects = { 5: { kind: 'table', table: { cols: [60], rows: [[{ runs: [{ text: 'a' }] }]] } } as never, 6: { kind: 'field', code: 'numpages' } as never, 7: { kind: 'field', code: 'ref', target: 'Mark1' } as never };
    t.runs = [{ text: 'All ' }, { text: OBJECT_CHAR, obj: 6 }, { text: OBJECT_CHAR, obj: 5 }, { text: ' pages\n' }, { text: 'Gone\n', rev }, { text: 'Gone too\n', rev }, { text: 'See ' }, { text: OBJECT_CHAR, obj: 7 }];
    t.paras = [{ marks: ['Mark1'] }, {}, {}, {}];
    // (with the count of the pages as laid out, which the program gives, and without)
    for (const pageCount of [3, undefined]) {
      const odt = strFromU8(unzipSync(await writeOdt(t, { pages: ['i', 'ii', 'iii', 'iii'], pageCount }))['content.xml']);
      const words = odt.replace(/<[^>]*>/g, '');
      expect(words.slice(words.indexOf('See '))).toContain('All 2 pages');
      expect(words.slice(0, words.indexOf('See '))).toMatch(/All 2/);
    }
  });
});

// 17.3.2.9 (dstrike), 17.3.2.37 (strike)
describe('text with a double strikethrough of its character style turned off', () => {
  it('keeps the strikethrough of its paragraph style', async () => {
    const st = (para: string) => styles(`<w:style w:type="paragraph" w:customStyle="1" w:styleId="Old1"><w:name w:val="Old1"/><w:rPr><w:${para}/></w:rPr></w:style><w:style w:type="character" w:customStyle="1" w:styleId="Gone"><w:name w:val="Gone"/><w:rPr><w:dstrike/></w:rPr></w:style>`);
    const body = p('x', '<w:pStyle w:val="Old1"/>', '<w:rStyle w:val="Gone"/><w:dstrike w:val="0"/>');
    const t = await read(wordFile(body, st('strike')));
    expect(!!runWith(t, 'x').strike).toBe(true);
    expect(!!runWith(t, 'x').dstrike).toBe(false);
    expect(!!runWith(await read(wordFile(body, st('dstrike'))), 'x').strike).toBe(false);
  });
});

describe('a tracked change with a damaged date', () => {
  // (no source needed: what is written is what is read)
  it('has no move or other person made out of the date', () => {
    const back = parseRev(revText({ kind: 'del', author: 'Researcher', date: '2026-01-02|Mark|Reviewer|x' }))!;
    expect(back).toEqual({ kind: 'del', author: 'Researcher', date: '2026-01-02/Mark/Reviewer/x' });
    expect(parseFmt(fmtText({ author: 'Researcher', date: '2026|01', old: { bold: true } }))!.old).toEqual({ bold: true });
  });
});

describe('the note on a hapto complex in a Chem4Word structure', () => {
  // (no source needed: ionicHapto writes ions only for ligands bound by an odd number of atoms)
  it('says which complexes are written as ions', () => {
    expect(C4W_MULTICENTER_NOTE).toContain('an odd number of atoms');
  });
});
