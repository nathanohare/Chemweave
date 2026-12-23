// Contents and figure lists that take the place of the lines a file had (.docx, .rtf, .odt): what must not be lost or added.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { tocEntries, tocIsPart, tocLines, tofEntries } from '../src/document/toc';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';

const deps: DocxDeps = { async picture() { return null; } };
const changed = (file: Uint8Array, part: string, f: (xml: string) => string) => { const files = unzipSync(file); files[part] = strToU8(f(strFromU8(files[part]))); return zipSync(files); };
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const kinds = (d: DocText) => Object.values(d.objects).map((o) => o.kind);
const plain = (d: DocText) => rt.plainText(d.runs);

/** Contents, a list of figures, a heading "Stability at 10⁵ Pa in H₂O" (the water in formula style) and a caption "Figure 1. Loss of CO₂". */
function sample(): DocText {
  const d = newDocument();
  return { ...d, runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nStability at 10' }, { text: '5', sup: true }, { text: '  Pa in ' }, { text: 'H2O', formula: true }, { text: '\nPlain\nFigure ' }, objectRun(3, {}), { text: '. Loss of CO' }, { text: '2', sub: true }],
    paras: [{}, {}, { style: 'Heading1' }, { style: 'Heading2' }, { style: 'Caption' }],
    objects: { 1: { kind: 'toc', levels: 3 }, 2: { kind: 'tof', name: 'Figure' }, 3: { kind: 'seq', name: 'Figure' } } } as unknown as DocText;
}
const HEAD = [{ text: 'Stability at 10' }, { text: '5', sup: true }, { text: ' Pa in H' }, { text: '2', sub: true }, { text: 'O' }];
const FIG = [{ text: 'Figure 1. Loss of CO' }, { text: '2', sub: true }];

describe('superscripts and subscripts in contents and lists of figures', () => {
  it('are in the entries and the lines on the page', () => {
    const t = sample(), entries = tocEntries(t, 3);
    expect(entries.map((e) => [e.text, e.runs])).toEqual([['Stability at 105 Pa in H2O', HEAD], ['Plain', undefined]]);
    expect(tofEntries(t, 'Figure').map((e) => [e.text, e.runs])).toEqual([['Figure 1. Loss of CO2', FIG]]);
    const pieces = tocLines(entries, () => '1', t.styles.Normal, 1, 400, (x: string) => 6 * x.length).flatMap((l) => l.pieces);
    const place = (x: string) => pieces.filter((p) => p.text === x && p.size < 11).map((p) => Math.sign(p.dy));
    expect([place('5'), place('2')]).toEqual([[-1], [1]]);
  });
  it('are saved in Word, RTF and OpenDocument files', async () => {
    const xml = strFromU8(unzipSync(await writeDocx(sample(), deps))['word/document.xml']);
    const list = xml.slice(0, xml.indexOf('w:val="Heading1"'));
    expect([...list.matchAll(/<w:vertAlign w:val="(\w+)"\/><\/w:rPr><w:t[^>]*>(\w)</g)].map((m) => [m[1], m[2]])).toEqual([['superscript', '5'], ['subscript', '2'], ['subscript', '2']]);
    const rtf = String.fromCharCode(...((await writeRtf(sample())) as unknown as { length: number } & ArrayLike<number>) as unknown as number[]);
    expect((rtf.match(/\\super\b/g) ?? []).length).toBe(2);
    expect((rtf.match(/\\sub\b/g) ?? []).length).toBe(4);
    const odt = strFromU8(unzipSync(await writeOdt(sample()))['content.xml']), sup = /style:name="(T\d+)"[^>]*><style:text-properties[^>]*super 58%/.exec(odt)?.[1];
    expect(sup).toBeDefined();
    expect(/<text:index-body>.*?<\/text:index-body>/s.exec(odt)?.[0]).toContain(`<text:span text:style-name="${sup}">5</text:span>`);
  });
});

describe('contents that list some of the headings only', () => {
  it('are told by their field code', () => {
    for (const s of ['TOC \\o "2-3" \\h', 'TOC \\o "1-3" \\b Chapter2', 'TOC \\h \\z \\a "Figure"', 'TOC \\o "1-3" \\n \\h', 'TOC \\h \\z \\t "Caption Title,1"']) expect(tocIsPart(s), s).toBe(true);
    for (const s of ['TOC \\o "1-3" \\h \\z \\u', 'TOC \\h \\z \\t "Caption,1"', 'TOC \\h \\z \\c "Figure"', 'TOC', 'TOC \\o "1-2" \\t "My Style,3"']) expect(tocIsPart(s), s).toBe(false);
  });
  const heads = (): DocText => { const d = newDocument(); return { ...d, runs: [{ text: 'HERE\nOpening\nPart\nCaption text' }], paras: [{}, { style: 'Heading1' }, { style: 'Heading2' }, { style: 'Caption' }] } as DocText; };
  const word = async (code: string, line: string) => {
    const r = (t: string) => `<w:r>${t}</w:r>`, ch = (k: string) => r(`<w:fldChar w:fldCharType="${k}"/>`);
    const p = `<w:p>${ch('begin')}${r(`<w:instrText xml:space="preserve"> ${code} </w:instrText>`)}${ch('separate')}${r(`<w:t>${line}</w:t>`)}${ch('end')}</w:p>`;
    return (await readDocx(changed(await writeDocx(heads(), deps), 'word/document.xml', (x) => x.replace(/<w:p\b(?:(?!<w:p\b).)*?HERE.*?<\/w:p>/s, p)))).doc;
  };
  const rtf = (code: string, line: string) => readRtf(bytes(`{\\rtf1{\\stylesheet{\\s1 heading 1;}{\\s2 heading 2;}{\\s3 caption;}}\\pard{\\field{\\*\\fldinst ${code.replace(/\\/g, '\\\\')} }{\\fldrslt ${line}}}\\par\\pard\\s1 Opening\\par\\pard\\s2 Part\\par\\pard\\s3 Caption text\\par}`)).doc;
  it.each(['TOC \\o "2-2" \\h', 'TOC \\o "2-3" \\h', 'TOC \\o "1-3" \\b Two'])('keep their lines in Word and RTF files: %s', async (code) => {
    for (const d of [await word(code, 'Part'), rtf(code, 'Part')]) { expect(kinds(d)).toEqual([]); expect(plain(d)).toMatch(/^Part\n/); }
    for (const d of [await word('TOC \\o "1-2" \\h', 'Opening'), rtf('TOC \\o "1-2" \\h', 'Opening')]) expect(kinds(d)).toEqual(['toc']);
  });
  it.each(['TOC \\h \\z \\t "Caption Title,1"', 'TOC \\h \\z \\t "Caption,1"'])('of captions without numbers keep them, never an empty list: %s', async (code) => {
    for (const d of [await word(code, 'Caption text'), rtf(code, 'Caption text')]) { expect(kinds(d)).toEqual([]); expect(plain(d)).toMatch(/^Caption text\n/); }
  });
});

describe('contents, index entries and form fields between the formats', () => {
  it('two headings that differ by a sign in brackets are two', () => {
    // (Wikipedia, Limonene: the two mirror images are named by their sign)
    const d = readRtf(bytes('{\\rtf1{\\stylesheet{\\s1 heading 1;}{\\s4 heading 4;}}\\pard{\\field{\\*\\fldinst TOC \\\\o "1-4" }{\\fldrslt (+)-Limonene\\tab 1\\par (-)-Limonene\\tab 2}}\\par\\pard\\s1 (+)-Limonene\\par\\pard\\s4 (-)-Limonene\\par}')).doc;
    expect(kinds(d)).toEqual([]);
    expect(plain(d)).toContain('(-)-Limonene\t2');
  });
  it('the bookmark of a contents is kept in a Word file, once', async () => {
    const t = sample();
    const xml = strFromU8(unzipSync(await writeDocx({ ...t, paras: [{ marks: ['ContentsTop'] }, ...t.paras.slice(1)] }, deps))['word/document.xml']);
    expect(xml.match(/w:name="ContentsTop"/g)).toHaveLength(1);
    const { doc } = await readDocx(await writeDocx({ ...t, paras: [{ marks: ['ContentsTop'] }, ...t.paras.slice(1)] }, deps));
    expect(doc.paras[0].marks).toEqual(['ContentsTop']);
    expect(doc.paras).toHaveLength(t.paras.length);
  });
  it('an RTF subentry after \\:, and an entry in a footnote, are kept', () => {
    // (RTF 1.9.1, Special Characters: \\: is a subentry of an index entry)
    const d = readRtf(bytes('{\\rtf1 One{\\xe {\\v Solvents\\:Methanol}}{\\footnote Note{\\xe Ether}}\\par}')).doc;
    expect(d.paras[0].xe).toMatchObject([{ main: 'Solvents', sub: 'Methanol' }]);
    const note = Object.values(d.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && note.paras?.[0].xe).toMatchObject([{ main: 'Ether' }]);
  });
  it('an RTF drop-down in hidden text stays hidden', () => {
    const field = '{\\field{\\*\\fldinst FORMDROPDOWN {\\*\\formfield{\\fftype2\\ffdefres0{\\*\\ffname Choice}{\\*\\ffl Ethanol}{\\*\\ffl Water}}}}{\\fldrslt }}';
    expect(kinds(readRtf(bytes(`{\\rtf1 One ${field}\\par}`)).doc)).toEqual(['form']);
    expect(kinds(readRtf(bytes(`{\\rtf1 One {\\v ${field}}\\par}`)).doc)).toEqual([]);
  });
});

describe('OpenDocument contents and references', () => {
  const file = async (body: string) => changed(await writeOdt({ ...newDocument(), runs: [{ text: 'HERE' }], paras: [{}] }), 'content.xml', (x) => x.replace(/<text:p\b[^>]*>(?:<[^>]*>)*HERE(?:<[^>]*>)*<\/text:p>/, body));
  const toc = async (lines: string, scope = '') => readOdt(await file(`<text:table-of-content text:name="C"><text:table-of-content-source text:outline-level="3"${scope}/><text:index-body>${lines}</text:index-body></text:table-of-content><text:h text:outline-level="1">Opening</text:h><text:h text:outline-level="1">Results</text:h>`)).doc;
  it('keep a bookmark, a note or a picture past the first line', async () => {
    const two = (x: string) => `<text:p><text:bookmark text:name="top"/>Opening</text:p><text:p>${x}Results</text:p>`;
    const live = await toc(two(''));
    expect(kinds(live)).toEqual(['toc']);
    expect(live.paras[0].marks).toEqual(['top']);
    const marked = await toc(two('<text:bookmark text:name="here"/>'));
    expect(kinds(marked)).toEqual([]);
    expect(marked.paras.flatMap((p) => p.marks ?? [])).toEqual(['top', 'here']);
    expect(kinds(await toc(two('<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>Noted</text:p></text:note-body></text:note>')))).toEqual(['note']);
    expect(kinds(await toc(two('<draw:frame text:anchor-type="as-char" svg:width="2in" svg:height="1in"><draw:text-box><text:p>Boxed</text:p></draw:text-box></draw:frame>')))).toEqual(['textbox']);
  });
  it('without page numbers keep their lines', async () => {
    const source = (page: string) => `<text:table-of-content text:name="C"><text:table-of-content-source text:outline-level="1"><text:table-of-content-entry-template text:outline-level="1" text:style-name="Contents_20_1"><text:index-entry-text/>${page}</text:table-of-content-entry-template></text:table-of-content-source><text:index-body><text:p>Opening</text:p></text:index-body></text:table-of-content><text:h text:outline-level="1">Opening</text:h>`;
    expect(kinds(readOdt(await file(source(''))).doc)).toEqual([]);
    expect(kinds(readOdt(await file(source('<text:index-entry-page-number/>'))).doc)).toEqual(['toc']);
  });
  it('of one chapter keep their lines', async () => {
    const d = await toc('<text:p>Results</text:p>', ' text:index-scope="chapter"');
    expect(kinds(d)).toEqual([]);
    expect(plain(d)).toBe('Results\nOpening\nResults');
  });
  it('keep the spaces round a live reference to a caption', async () => {
    const { doc } = readOdt(await file('<text:p text:style-name="Caption">Figure <text:sequence text:ref-name="f1" text:name="Figure" text:formula="ooow:Figure+1" style:num-format="1">1</text:sequence></text:p><text:p>See<text:sequence-ref text:ref-name="f1" text:reference-format="category-and-value"> Figure 1 </text:sequence-ref>next.</text:p>'));
    expect(kinds(doc).sort()).toEqual(['ref', 'seq']);
    const text = doc.runs.map((r: TextRun) => (r.obj !== undefined ? `[${doc.objects[r.obj].kind}]` : r.text)).join('');
    expect(text).toBe('Figure [seq]\nSee [ref] next.');
  });
});
