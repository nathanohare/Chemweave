// @vitest-environment jsdom
/**
 * Text with a phonetic guide (w:ruby, ECMA-376 Part 1, 17.3.3.25), the small text over characters that says how they are read:
 * the text under it is read wherever Word can have it, and the same in the other formats and in pasted text. The files are
 * built here as Word writes them; none is a file saved by Word.
 */
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf } from '../src/io/rtf';
import { readOdt } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { ENCLOSED_NOTE, EQUATION_NOTE, GUIDES_NOTE, LAID_OVER_NOTE, overlaidText, withoutGuides } from '../src/io/phonetic';
import { readSiDocx } from '../src/si/si-import-read';
import { readFile } from '../src/si/ms-read';
import { htmlToRich } from '../src/text/html';
import { cleanPastedHtml, pastedLooks } from '../src/ui/si-paste-html';
import { makeDoc } from './doc-binary-maker';
import { htmlTables } from '../src/sheet/query';
import { xlsxRows } from '../src/si/ms-reports';
import { readOds } from '../src/io/ods';
import * as rt from '../src/richtext';
import type { DocText } from '../src/document/document';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns:w="${W_NS}" xmlns:r="${R}"`;
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
const t = (s: string, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${s}</w:t></w:r>`;
const guide = (base: string, over = 'かん') => `<w:ruby><w:rubyPr><w:rubyAlign w:val="distributeSpace"/><w:hps w:val="10"/><w:hpsRaise w:val="18"/><w:hpsBaseText w:val="21"/><w:lid w:val="ja-JP"/></w:rubyPr><w:rt>${t(over, '<w:sz w:val="10"/>')}</w:rt><w:rubyBase>${base}</w:rubyBase></w:ruby>`;
const p = (inner: string) => `<w:p>${inner}</w:p>`;
/** A Word file of this body, with the other parts given (their root's contents). */
const wordFile = (body: string, parts: { footnotes?: string; comments?: string; header1?: string } = {}): Uint8Array => {
  const root = { footnotes: 'footnotes', comments: 'comments', header1: 'hdr' }, rel = { footnotes: 'footnotes', comments: 'comments', header1: 'header' };
  const names = Object.keys(parts) as (keyof typeof root)[];
  const sect = parts.header1 !== undefined ? '<w:sectPr><w:headerReference w:type="default" r:id="header1"/></w:sectPr>' : '<w:sectPr/>';
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n) => `<Relationship Id="${n}" Type="${R}/${rel[n]}" Target="${n}.xml"/>`).join('')}</Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`),
    ...Object.fromEntries(names.map((n) => [`word/${n}.xml`, u8(`<?xml version="1.0"?><w:${root[n]} ${NS}>${parts[n]}</w:${root[n]}>`)])),
  });
};
const textOf = (d: DocText) => rt.plainText(d.runs);
/** The text of a saved file's part, tags taken out. */
const partText = (file: Uint8Array, part = 'word/document.xml') => strFromU8(unzipSync(file)[part]).replace(/<[^>]*>/g, '');

describe('Text with a phonetic guide in a Word file', () => {
  it('is read, with its own look, said on opening and still there when saved', async () => {
    const { doc, warnings } = await readDocx(wordFile(p(t('x ') + `<w:r><w:rPr><w:b/></w:rPr>${guide(t('漢', '<w:i/>') + t('字'))}</w:r>` + t(' y'))));
    expect(textOf(doc)).toBe('x 漢字 y');
    expect(doc.runs.find((r) => r.text === '漢')).toMatchObject({ italic: true });
    // (a run of the text with no look of its own has that of the run the guide is in)
    expect(doc.runs.find((r) => r.text === '字')).toMatchObject({ bold: true });
    expect(warnings).toEqual([GUIDES_NOTE]);
    expect(partText(await writeDocx(doc, deps))).toBe('x 漢字 y');
    expect((await readDocx(wordFile(p(t('x y'))))).warnings).toEqual([]);
  });

  it('keeps its place among what else its run holds, tracked changes and links', async () => {
    const { doc } = await readDocx(wordFile(
      p(`<w:r><w:t>a</w:t>${guide(t('漢'))}<w:tab/><w:t>b</w:t>${guide(t('字'))}<w:t>c</w:t></w:r>`)
      + p(`<w:ins w:id="1" w:author="Researcher" w:date="2026-01-02T03:04:05Z"><w:r>${guide(t('入'))}</w:r></w:ins><w:del w:id="2" w:author="Researcher" w:date="2026-01-02T03:04:05Z"><w:r>${guide('<w:r><w:delText>出</w:delText></w:r>')}</w:r></w:del>`)
      + p(`<w:hyperlink w:anchor="here"><w:r>${guide(t('先'))}</w:r></w:hyperlink><w:r>${guide(`<w:r>${guide(t('内'))}</w:r>`)}</w:r>`)));
    expect(textOf(doc)).toBe('a漢\tb字c\n入出\n先内');
    expect(doc.runs.find((r) => r.text === '入')?.rev).toMatch(/^ins\|/);
    expect(doc.runs.find((r) => r.text === '出')?.rev).toMatch(/^del\|/);
    expect(doc.runs.find((r) => r.text === '先')?.link).toBe('#here');
  });

  it('is read in tables, notes, comments, headers, content controls and fields', async () => {
    const g = `<w:r>${guide(t('漢字'))}</w:r>`;
    const field = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>QUOTE "x"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${g}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const body = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p(g)}</w:tc></w:tr></w:tbl>`
      + p(`<w:commentRangeStart w:id="5"/>${t('n')}<w:commentRangeEnd w:id="5"/><w:r><w:commentReference w:id="5"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r>`)
      + p(`<w:sdt><w:sdtPr/><w:sdtContent>${g}</w:sdtContent></w:sdt>`) + p(field);
    const { doc } = await readDocx(wordFile(body, {
      footnotes: `<w:footnote w:id="2">${p(t('note ') + g)}</w:footnote>`,
      comments: `<w:comment w:id="5" w:author="Researcher" w:date="2026-01-02T03:04:05Z">${p(t('comment ') + g)}</w:comment>`,
      header1: p(t('head ') + g),
    }));
    const all = JSON.stringify({ ...doc, kept: undefined });
    for (const at of ['note 漢字', 'comment 漢字', 'head 漢字']) expect(all.replace(/"\},\{[^{}]*"text":"/g, ''), at).toContain(at);
    const objects = Object.values(doc.objects), table = objects.find((o) => o.kind === 'table');
    expect(table?.kind === 'table' && rt.plainText(table.table.rows[0][0].runs)).toBe('漢字');
    expect(objects.find((o) => o.kind === 'field')).toMatchObject({ text: '漢字' });
    expect(textOf(doc)).toContain('\n漢字\n');
    expect(all).not.toContain('かん');
    // (saved: in every part)
    const file = await writeDocx(doc, deps), parts = unzipSync(file);
    const said = Object.keys(parts).filter((n) => /^word\/[^/]*\.xml$/.test(n)).map((n) => partText(file, n)).join('\n');
    expect(said.match(/漢字/g)!.length).toBeGreaterThanOrEqual(6);
  });

  it('is read however many one run holds, and one inside another', () => {
    const N = 1000, one = (inner: string) => `<w:ruby><w:rt/><w:rubyBase>${inner}</w:rubyBase></w:ruby>`;
    const wide = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr><w:b/></w:rPr>${`${one('<w:r><w:t>漢</w:t></w:r>')}<w:t>a</w:t>`.repeat(N)}</w:r></w:p>`, 'application/xml');
    expect(withoutGuides(wide)).toBe(true);
    expect(wide.documentElement.textContent).toBe('漢a'.repeat(N));
    // (the look of the run a guide is in, for text in a tracked change under it too)
    // (looks copied without end cost a small damaged file its memory)
    const many = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr>${'<w:b/>'.repeat(500)}</w:rPr><w:t>first</w:t>${`${one('<w:r><w:t>漢</w:t></w:r>')}<w:t>a</w:t>`.repeat(N)}</w:r></w:p>`, 'application/xml');
    withoutGuides(many);
    expect(many.documentElement.textContent).toBe(`first${'漢a'.repeat(N)}`);
    expect(many.documentElement.firstElementChild!.firstElementChild!.localName).toBe('rPr');
    expect(many.getElementsByTagNameNS(W_NS, 'b').length).toBeLessThanOrEqual(200_000);
    const kept = new DOMParser().parseFromString(`<w:p ${NS}><w:r><w:rPr><w:b/></w:rPr>${one('<w:ins><w:r><w:t>漢</w:t></w:r></w:ins>')}</w:r></w:p>`, 'application/xml');
    withoutGuides(kept);
    expect(kept.documentElement.innerHTML).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t>漢</w:t></w:r>');
    let deep = '<w:r><w:t>字</w:t></w:r>';
    for (let i = 0; i < 100; i++) deep = `<w:r>${one(deep)}</w:r>`;
    const doc = new DOMParser().parseFromString(`<w:p ${NS}>${deep}</w:p>`, 'application/xml');
    withoutGuides(doc);
    expect(doc.documentElement.textContent).toBe('字');
    expect(doc.getElementsByTagNameNS(W_NS, 'ruby')).toHaveLength(0);
  });

  it('is read by Import SI and Manuscript Check, apart from its guide', async () => {
    const file = wordFile(p(t('Acid ') + `<w:r>${guide(t('BASE'), 'guide')}</w:r>` + t(' end')));
    expect(readSiDocx('a.docx', file).paras.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Acid BASE end']);
    // (an older file's guide, an EQ field)
    const run = (x: string) => `<w:r>${x}</w:r>`, eq = 'EQ \\* jc2 \\* hps10 \\o\\ad(\\s\\up 9(guide),BASE)';
    const old = wordFile(p(t('Acid ') + run('<w:fldChar w:fldCharType="begin"/>') + run(`<w:instrText>${eq.slice(0, 20)}</w:instrText>`) + run(`<w:instrText>${eq.slice(20)}</w:instrText>`) + run('<w:fldChar w:fldCharType="end"/>') + t(' end')));
    expect(readSiDocx('a.docx', old).paras.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Acid BASE end']);
    expect(readSiDocx('a.docx', wordFile(p(t('Acid ') + `<w:fldSimple w:instr="${eq}"/>` + t(' end')))).paras.map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['Acid BASE end']);
    expect([...(await readFile('a.docx', old) as unknown as { tokens: Iterable<string> }).tokens]).toEqual(expect.arrayContaining(['base']));
    const { tokens } = await readFile('a.docx', file) as unknown as { tokens: Iterable<string> };
    expect([...tokens]).toEqual(expect.arrayContaining(['base']));
    expect([...tokens].some((x) => x.includes('guide'))).toBe(false);
  });
});

describe('Text with a phonetic guide in other files and in pasted text', () => {
  // (Word's Phonetic Guide in .doc and .rtf files, and its Enclose Characters: EQ fields that lay characters over one another)
  const GUIDE = 'EQ \\* jc2 \\* "Font:MS Mincho" \\* hps10 \\o\\ad(\\s\\up 9(guide),BASE)', ROUND = 'eq \\o\\ac(○,7)';

  it('is what an EQ field lays down last', () => {
    expect(overlaidText(GUIDE)).toEqual({ text: 'BASE', note: GUIDES_NOTE });
    expect(overlaidText(ROUND)).toEqual({ text: '7', note: ENCLOSED_NOTE });
    expect(overlaidText('EQ \\o\\ac(○,\\s\\up 2(10)) \\* MERGEFORMAT')).toEqual({ text: '10', note: ENCLOSED_NOTE });
    expect(overlaidText('EQ \\o\\ad(\\s\\up 9(a, b);x\\,y)')).toEqual({ text: 'x,y', note: GUIDES_NOTE });
    // (a semicolon between the parts where the comma is the decimal sign)
    expect(overlaidText('EQ \\o\\ad(\\s\\up 9(g);1,5)')).toEqual({ text: '1,5', note: GUIDES_NOTE });
  });

  it('is all the characters where neither is a guide or a sign round the other', () => {
    expect(overlaidText('EQ \\o(x,¯)')).toEqual({ text: 'x¯', note: LAID_OVER_NOTE });
    // (a bar or a charge raised over the text is no guide: only Word's Phonetic Guide has \\* jc or \\ad)
    expect(overlaidText('EQ \\o(\\s\\up 6(–),x)')).toEqual({ text: 'x–', note: LAID_OVER_NOTE });
    // (a sulfate's index and charge, one over the other)
    expect(overlaidText('EQ \\o(\\s\\up 5(2−),\\s\\do 3(4))')).toEqual({ text: '42−', note: LAID_OVER_NOTE });
    // (a paragraph's or a cell's end in a damaged instruction ends nothing)
    expect(overlaidText('EQ \\o(a,b\r\x07c)')?.text).toBe('abc');
    for (const more of ['EQ \\f(\\o(a,b),2)', 'EQ \\o(a,b) \\f(1,2)', 'EQ \\x(\\o(a,b))', 'EQ \\* "Font:x\\o(1,2)" \\f(1,2)']) expect(overlaidText(more), more).toBeNull();
    for (const no of ['EQ \\f(1,2)', 'EQ \\o(a', 'EQ \\o(a)', 'EQ \\o(a,\\f(1,2))', 'PAGE', '']) expect(overlaidText(no), no).toBeNull();
  });

  it('is said to be left out where the field is another equation', () => {
    const { doc, warnings } = readRtf(strToU8('{\\rtf1\\ansi x {\\field{\\*\\fldinst EQ \\\\f(1,2)}{\\fldrslt }}y\\par}'));
    expect(textOf(doc)).toBe('x y');
    expect(warnings).toEqual([EQUATION_NOTE]);
    expect(readDoc(makeDoc([{ text: 'x \x13 EQ \\f(1,2)\x14\x15y\r' }])).warnings).toContain(EQUATION_NOTE);
  });

  it('is read from an .rtf file, in the text and in a cell', () => {
    const esc = (s: string) => s.replace(/\\/g, '\\\\').replace('○', '\\u9675?');
    const field = (inst: string) => `{\\field{\\*\\fldinst {${esc(inst)}}}{\\fldrslt }}`;
    const one = readRtf(strToU8(`{\\rtf1\\ansi x ${field(GUIDE)} y ${field(ROUND)}\\par}`));
    expect(textOf(one.doc)).toBe('x BASE y 7');
    expect(one.warnings).toEqual([GUIDES_NOTE, ENCLOSED_NOTE]);
    const cell = readRtf(strToU8(`{\\rtf1\\ansi\\trowd\\cellx3000\\pard\\intbl a ${field(GUIDE)}\\cell\\row\\pard z\\par}`)).doc;
    const o = Object.values(cell.objects)[0];
    expect(o.kind === 'table' && rt.plainText(o.table.rows[0][0].runs)).toBe('a BASE');
  });

  it('is read from an old .doc file, in the text, a link and a note', () => {
    const body = `x \x13 ${GUIDE} \x15 y \x13 EQ \\o(7,-)\x14\x15 \x13 HYPERLINK "https://example.org" \x14\x13 ${GUIDE}\x15\x15 n\x02\r`;
    const { doc, warnings } = readDoc(makeDoc([{ text: body, runs: [[body.indexOf('\x02'), body.indexOf('\x02') + 1, [0x55, 0x08, 1]]] }], [{ at: body.indexOf('\x02'), text: `Note \x13 ${GUIDE}\x15 end` }]));
    expect(textOf(doc).replace('\ufffc', '')).toBe('x BASE y 7- BASE n');
    expect(doc.runs.find((r) => r.link)).toMatchObject({ text: 'BASE', link: 'https://example.org' });
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    if (note) expect(note.kind === 'note' && rt.plainText(note.runs)).toBe('Note BASE end');
    expect(warnings).toEqual(expect.arrayContaining([GUIDES_NOTE, LAID_OVER_NOTE]));
  });

  it('is not read from an old .doc file where the field was deleted under Track Changes', () => {
    const body = `x \x13 ${GUIDE}\x15 y\r`, end = body.indexOf('\x15');
    expect(textOf(readDoc(makeDoc([{ text: body, runs: [[2, end, [0x00, 0x08, 1]]] }])).doc)).toBe('x  y');
  });

  it('shows in a .docx file that has it as such a field, which is saved back', async () => {
    const run = (x: string) => `<w:r>${x}</w:r>`;
    const { doc } = await readDocx(wordFile(p(t('x ') + run('<w:fldChar w:fldCharType="begin"/>') + run(`<w:instrText xml:space="preserve">${GUIDE.replace(/"/g, '&quot;')}</w:instrText>`) + run('<w:fldChar w:fldCharType="end"/>') + t(' y'))));
    expect(Object.values(doc.objects)).toEqual([expect.objectContaining({ kind: 'field', code: 'word', text: 'BASE' })]);
    expect(partText(await writeDocx(doc, deps))).toContain('\\o\\ad(\\s\\up 9(guide),BASE)');
  });

  it('is read from an .odt file without its guide', async () => {
    const X = 'urn:oasis:names:tc:opendocument:xmlns:';
    const file = zipSync({ mimetype: u8('application/vnd.oasis.opendocument.text'), 'content.xml': u8(`<?xml version="1.0"?><office:document-content xmlns:office="${X}office:1.0" xmlns:text="${X}text:1.0" office:version="1.3"><office:body><office:text><text:p>x <text:ruby><text:ruby-base>BASE</text:ruby-base><text:ruby-text>guide</text:ruby-text></text:ruby> y</text:p></office:text></office:body></office:document-content>`) });
    const { doc, warnings } = await readOdt(file);
    expect(textOf(doc)).toBe('x BASE y');
    expect(warnings).toEqual([GUIDES_NOTE]);
  });

  it('is pasted without its guide', () => {
    const html = '<p>x <ruby>BASE<rp>(</rp><rt>guide</rt><rp>)</rp></ruby> y</p>';
    expect(rt.plainText(htmlToRich(html)!.runs)).toBe('x BASE y');
    expect(pastedLooks(html).text.trim()).toBe('x BASE y');
    expect(cleanPastedHtml(html, false)).not.toContain('guide');
    expect(rt.plainText(htmlToRich('<p>x <ruby><rb>BASE</rb><rtc>guide</rtc></ruby> y</p>')!.runs)).toBe('x BASE y');
  });

  it('is read without its guide from a web page\'s table, a report in Excel and an .ods file', () => {
    expect(htmlTables('<table><tr><td>a</td><td><ruby>BASE<rp>(</rp><rt>guide</rt><rp>)</rp></ruby></td></tr></table>')[0].table.rows).toEqual([['a', 'BASE']]);
    const S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', si = '<r><t>BA</t></r><r><t xml:space="preserve">SE</t></r><rPh sb="0" eb="2"><t>guide</t></rPh><phoneticPr fontId="1"/>';
    const book = zipSync({
      'xl/sharedStrings.xml': u8(`<sst ${S}><si>${si}</si></sst>`),
      'xl/worksheets/sheet1.xml': u8(`<worksheet ${S}><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is>${si}</is></c></row></sheetData></worksheet>`),
    });
    expect(xlsxRows(book)).toEqual([[['BASE', 'BASE']]]);
    const X = 'urn:oasis:names:tc:opendocument:xmlns:';
    const ods = zipSync({ mimetype: u8('application/vnd.oasis.opendocument.spreadsheet'), 'content.xml': u8(`<?xml version="1.0"?><office:document-content xmlns:office="${X}office:1.0" xmlns:text="${X}text:1.0" xmlns:table="${X}table:1.0" office:version="1.3"><office:body><office:spreadsheet><table:table table:name="S"><table:table-row><table:table-cell office:value-type="string"><text:p><text:ruby><text:ruby-base>BASE</text:ruby-base><text:ruby-text>guide</text:ruby-text></text:ruby></text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`) });
    expect(JSON.stringify([...readOds(ods).book.sheets[0].cells.values()])).toContain('"BASE"');
  });
});
