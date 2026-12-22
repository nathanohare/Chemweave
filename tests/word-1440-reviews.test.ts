// @vitest-environment jsdom
//
// What the reviews of the Word fixes (code review #1497) found: a note's own mark (Custom mark) in the
// other formats, one deleted with Track Changes on, and parts of another format embedded in a Word file.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';

const NSS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));

type Note = Extract<DocObject, { kind: 'note' }>;
const notesOf = (d: DocText) => d.runs.flatMap((r) => (r.obj !== undefined && d.objects[r.obj]?.kind === 'note' ? [d.objects[r.obj] as Note] : []));
const shown = (d: DocText) => { const s = fieldTexts(d); return d.runs.map((r) => (r.obj === undefined ? r.text : s.get(r.obj) ?? '')).join('').trim(); };
const note = (text: string, extra: Partial<Note> = {}): Note => ({ kind: 'note', runs: [{ text }], paras: [{}], ...extra });

/** "First[note 1] second[note 2] third[note 3]" */
function noted(...notes: Note[]): DocText {
  const d = newDocument();
  const words = ['First', ' second', ' third'];
  return { ...d, runs: notes.flatMap((_n, i) => [{ text: words[i] }, { obj: i + 1, text: '\ufffc' }]), paras: [{}], objects: Object.fromEntries(notes.map((n, i) => [i + 1, n])) };
}
const formats: [string, (d: DocText) => Promise<DocText>][] = [
  ['.odt', async (d) => (await readOdt(await writeOdt(d, deps))).doc],
  ['.rtf', async (d) => readRtf(await writeRtf(d, deps)).doc],
  ['.docx', async (d) => (await readDocx(await writeDocx(d, deps))).doc],
];

describe('a note with a mark of its own', () => {
  it.each(formats)('keeps its mark in %s, and the notes after it their numbers', async (_n, again) => {
    for (const end of [undefined, true] as const) {
      const d = noted(note('About purity', { end }), note('Equal work', { mark: '*', end }), note('See text', { end }));
      expect(shown(d)).toBe(end ? 'Firsti second* thirdii' : 'First1 second* third2');
      const back = await again(d);
      expect(shown(back)).toBe(end ? 'Firsti second* thirdii' : 'First1 second* third2');
      expect(notesOf(back).map((n) => [n.mark, !!n.end, rt.plainText(n.runs).trim()])).toEqual([[undefined, !!end, 'About purity'], ['*', !!end, 'Equal work'], [undefined, !!end, 'See text']]);
    }
  });
  it.each(formats)('keeps a mark of several characters and a dagger in %s', async (_n, again) => {
    const back = await again(noted(note('One', { mark: '†' }), note('Two', { mark: '**' }), note('Three')));
    expect(shown(back)).toBe('First† second** third1');
  });
  it('writes it as each format has it', async () => {
    const d = noted(note('Equal work', { mark: '<&>' }));
    // ODF 1.3 part 3, 19.848 text:label
    expect(strFromU8(unzipSync(await writeOdt(d, deps))['content.xml'])).toContain('<text:note-citation text:label="&lt;&amp;&gt;">&lt;&amp;&gt;</text:note-citation>');
    // RTF 1.9.1, Footnotes: only \chftn is a number
    expect(strFromU8(await writeRtf(d, deps), true)).not.toContain('\\chftn');
  });
  it('is read from Rich Text only where the same superscript text is before the note and starts it', () => {
    const read = (s: string) => readRtf(u8(`{\\rtf1\\ansi ${s}\\par}`)).doc;
    const own = read('10{\\super -3}{\\super *}{\\footnote\\pard\\plain{\\super *} Equal work}');
    expect(shown(own)).toBe('10-3*');
    expect(notesOf(own)[0]).toMatchObject({ mark: '*', runs: [{ text: 'Equal work' }] });
    // a footnote whose text starts with a superscript of its own, and one with no mark at all
    const c13 = read('Value{\\super\\chftn}{\\footnote\\pard\\plain{\\super\\chftn} {\\super 13}C data}');
    expect(notesOf(c13)[0].mark).toBeUndefined();
    expect(rt.plainText(notesOf(c13)[0].runs)).toBe('13C data');
    const none = read('Value{\\super a}{\\footnote\\pard\\plain {\\super 13}C data}');
    expect(notesOf(none)[0].mark).toBeUndefined();
    expect(rt.plainText(notesOf(none)[0].runs)).toBe('13C data');
    expect(shown(none)).toBe('Valuea1');
  });
  it('is read from a Rich Text table cell', () => {
    const d = readRtf(u8('{\\rtf1\\ansi\\trowd\\cellx3000\\pard\\intbl Yield{\\super *}{\\footnote\\pard\\plain{\\super *} Isolated}\\cell\\row\\pard After\\par}')).doc;
    const table = Object.values(d.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(table.table.rows[0][0].runs.map((r) => (r.obj === undefined ? r.text : `[${(d.objects[r.obj] as Note).mark}]`)).join('')).toBe('Yield[*]');
  });
});

// ---------------------------------------------------------------- Word files

function wordFile(body: string, parts: Record<string, string> = {}, rels = ''): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    ...Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, u8(v)])),
  }));
}

it('reads the mark of a note deleted with Track Changes on (w:delText), and saves it so', async () => {
  const file = wordFile('<w:p><w:r><w:t>Text</w:t></w:r><w:del w:id="1" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:delText>*</w:delText></w:r></w:del></w:p>',
    { 'word/footnotes.xml': `<?xml version="1.0"?><w:footnotes ${NSS}><w:footnote w:id="2"><w:p><w:r><w:t>* Equal work</w:t></w:r></w:p></w:footnote></w:footnotes>` },
    `<Relationship Id="rId2" Type="${R}footnotes" Target="footnotes.xml"/>`);
  const { doc } = await readDocx(file);
  expect(shown(doc)).toBe('Text*');
  expect(notesOf(doc)[0].mark).toBe('*');
  const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
  expect(xml).toMatch(/customMarkFollows="1"[^>]*\/><w:delText[^>]*>\*<\/w:delText>/);
});

describe('parts of another format embedded in a Word file (w:altChunk, ECMA-376 part 1, 17.17.2.1)', () => {
  const embed = (path: string, data: string) => readDocx(wordFile('<w:altChunk r:id="rIdA"/><w:p><w:r><w:t>After</w:t></w:r></w:p>', { [`word/${path}`]: data }, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="${path}"/>`));
  it.each(['Send to <name> by 5 <Friday>', 'if a <b and c> d', 'See <https://example.org/a>', 'x <y> z'])('reads plain text with angle brackets as it is: %s', async (text) => {
    expect(rt.plainText((await embed('a.txt', text)).doc.runs)).toBe(`${text}\nAfter`);
  });
  it.each(['<b>Bold</b> text', '<p class="x">Bold text</p>', '<!DOCTYPE html><html><body>Bold text</body></html>', 'Bold<br/> text'])('still reads a piece of a web page: %s', async (html) => {
    expect(rt.plainText((await embed('a.html', html)).doc.runs).replace(/\s+/g, ' ')).toBe('Bold text After');
  });
  it('says when its pictures were left out and its tables came as text', async () => {
    const said = async (html: string) => (await embed('a.html', html)).warnings.some((w) => w.startsWith('Pictures in a web page embedded'));
    expect(await said('<p>One<img src="a.png"></p>')).toBe(true);
    expect(await said('<table><tr><td>One</td></tr></table>')).toBe(true);
    expect(await said('<p>One</p>')).toBe(false);
  });
  it('keeps the kind of a line round an embedded Word file\'s paragraph', async () => {
    const inner = wordFile('<w:p><w:pPr><w:pBdr><w:top w:val="double" w:sz="8" w:space="1" w:color="FF0000"/></w:pBdr></w:pPr><w:r><w:t>Lined</w:t></w:r></w:p>');
    const { doc } = await readDocx(new Uint8Array(zipSync({ ...unzipSync(wordFile('<w:altChunk r:id="rIdA"/>', {}, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="a.docx"/>`)), 'word/a.docx': inner })));
    expect(JSON.stringify(doc.paras[0].border)).toContain('"style":"double"');
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toContain('w:val="double"');
    expect(xml).not.toContain('undefined');
  });
});
