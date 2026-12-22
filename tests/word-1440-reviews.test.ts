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
import { ommlToTex } from '../src/document/math';
import { blankRef } from '../src/document/references';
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
  it.each(formats)('is kept in %s when the note starts with raised text of its own', async (_n, again) => {
    const d = noted(note('', { mark: '*', runs: [{ text: '13', sup: true }, { text: 'C data' }] }));
    const back = await again(d);
    expect(shown(back)).toBe('First*');
    expect(notesOf(back)[0]).toMatchObject({ mark: '*' });
    expect(rt.plainText(notesOf(back)[0].runs)).toBe('13C data');
  });
  it('is not taken from raised text where the number is only before the note', () => {
    const d = readRtf(u8('{\\rtf1\\ansi x{\\super 2}{\\super\\chftn}{\\footnote\\pard\\plain {\\super 2}H data}\\par}')).doc;
    expect(shown(d)).toBe('x21');
    expect(notesOf(d)[0].mark).toBeUndefined();
    expect(rt.plainText(notesOf(d)[0].runs)).toBe('2H data');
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
  it.each(['Send to <name> by 5 <Friday>', 'if a <b and c> d', 'See <https://example.org/a>', 'x <y> z', 'Press <b> for bold', 'Use <code> tags', 'if (a<b) { c = d>e; } // <i>'])('reads plain text with angle brackets as it is: %s', async (text) => {
    expect(rt.plainText((await embed('a.txt', text)).doc.runs)).toBe(`${text}\nAfter`);
  });
  it.each(['<b>Bold</b> text', '<p class="x">Bold text</p>', '<!DOCTYPE html><html><body>Bold text</body></html>', 'Bold<br/> text', '<main>Bold text</main>', '<strike>Bold</strike> text', '<figure>Bold text</figure>'])('still reads a piece of a web page: %s', async (html) => {
    expect(rt.plainText((await embed('a.html', html)).doc.runs).replace(/\s+/g, ' ')).toBe('Bold text After');
  });
  it('says when its pictures were left out, and when its tables came as text', async () => {
    const said = async (html: string) => (await embed('a.html', html)).warnings.flatMap((w) => /^(Pictures|Tables) in a web page embedded/.exec(w)?.[1] ?? []);
    expect(await said('<p>One<img src="a.png"></p>')).toEqual(['Pictures']);
    expect(await said('<table><tr><td>One</td></tr></table>')).toEqual(['Tables']);
    expect(await said('<p>One</p>')).toEqual([]);
  });
  it('keeps the kind of a line round an embedded Word file\'s paragraph', async () => {
    const inner = wordFile('<w:p><w:pPr><w:pBdr><w:top w:val="double" w:sz="8" w:space="1" w:color="FF0000"/></w:pBdr></w:pPr><w:r><w:t>Lined</w:t></w:r></w:p>');
    const { doc } = await readDocx(new Uint8Array(zipSync({ ...unzipSync(wordFile('<w:altChunk r:id="rIdA"/>', {}, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="a.docx"/>`)), 'word/a.docx': inner })));
    expect(JSON.stringify(doc.paras[0].border)).toContain('"style":"double"');
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toContain('w:val="double"');
    expect(xml).not.toContain('undefined');
  });
  /** An embedded Word file `inner` after `before`. */
  const embedWord = async (inner: DocText, before = '', times = 1): Promise<Awaited<ReturnType<typeof readDocx>>> => readDocx(new Uint8Array(zipSync({
    ...unzipSync(wordFile(before + '<w:altChunk r:id="rIdA"/>'.repeat(times), {}, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="a.docx"/>`)), 'word/a.docx': await writeDocx(inner, deps) })));
  it('a reference in an embedded Word file follows its figure\'s number in the document', async () => {
    const d = newDocument();
    const inner: DocText = { ...d, runs: [{ text: 'Figure ' }, { obj: 1, text: '\ufffc' }, { text: ' Sample B\nSee ' }, { obj: 2, text: '\ufffc' }, { text: '.' }], paras: [{ style: 'Caption' }, {}], objects: { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 } } };
    const cap = '<w:p><w:pPr><w:pStyle w:val="Caption"/></w:pPr><w:r><w:t xml:space="preserve">Figure </w:t></w:r><w:fldSimple w:instr=" SEQ Figure \\* ARABIC "><w:r><w:t>1</w:t></w:r></w:fldSimple><w:r><w:t xml:space="preserve"> Sample A</w:t></w:r></w:p>';
    const { doc } = await embedWord(inner, cap);
    expect(shown(doc)).toBe('Figure 1 Sample A\nFigure 2 Sample B\nSee Figure 2.');
    const back = (await readDocx(await writeDocx(doc, deps))).doc;
    expect(shown(back)).toBe('Figure 1 Sample A\nFigure 2 Sample B\nSee Figure 2.');
  });
  it('an embedded Word file\'s bibliography comes as its entries', async () => {
    const d = newDocument();
    // (no source needed: a made-up reference)
    const ref = (id: string, title: string) => ({ ...blankRef(), id, type: 'article', authors: ['Doe, J.'], title, journal: 'Example J.', year: '2020', volume: '1', pages: '2' });
    const inner = { ...d, runs: [{ text: 'One' }, { obj: 1, text: '\ufffc' }, { text: ' two' }, { obj: 2, text: '\ufffc' }, { text: '\nReferences\n' }, { obj: 3, text: '\ufffc' }, { text: '\nEnd' }], paras: [{}, {}, {}, {}],
      references: [ref('a', 'First'), ref('b', 'Second')], objects: { 1: { kind: 'cite', refs: ['a'] }, 2: { kind: 'cite', refs: ['b'] }, 3: { kind: 'bib' } } } as unknown as DocText;
    const lines = shown((await embedWord(inner)).doc).split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[2]).toMatch(/1.*Example J/);
    expect(lines[3]).toMatch(/2.*Example J/);
    expect(lines[4]).toBe('End');
    // (the citations in it as the numbers they show, not as ones whose reference is missing)
    expect(lines[0]).toBe('One1 two2');
  });
  it('a citation in an embedded Word file comes as the text it shows, in a footnote as well', async () => {
    const d = newDocument();
    const ref = { ...blankRef(), id: 'a', type: 'article', authors: ['Doe, J.'], title: 'First', journal: 'Example J.', year: '2020', volume: '1', pages: '2' };
    const inner = { ...d, runs: [{ text: 'Text' }, { obj: 1, text: '\ufffc' }, { text: '.' }, { obj: 2, text: '\ufffc' }, { text: '\n' }, { obj: 4, text: '\ufffc' }], paras: [{}, {}], references: [ref],
      objects: { 1: { kind: 'cite', refs: ['a'] }, 2: { kind: 'note', runs: [{ text: 'See ' }, { obj: 3, text: '\ufffc' }] }, 3: { kind: 'cite', refs: ['a'] }, 4: { kind: 'bib' } } } as unknown as DocText;
    const { doc } = await embedWord(inner);
    expect(JSON.stringify([doc.runs, doc.objects])).not.toContain('[?]');
    expect(shown(doc)).toMatch(/^Text1\./);
    expect(rt.plainText(notesOf(doc)[0].runs)).toMatch(/^See .*\d/);
  });
  it('a small part of many short runs embedded many times takes time in step with its runs, and no more than a limit', async () => {
    const open = async (times: number, k = 300) => {
      const start = performance.now();
      const { doc, warnings } = await readDocx(wordFile('<w:p><w:r><w:t>Before</w:t></w:r></w:p>' + '<w:altChunk r:id="rIdA"/>'.repeat(times), { 'word/a.html': `<p>${'<b>x</b><i>y</i>'.repeat(k)}</p>` }, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="a.html"/>`));
      return { ms: performance.now() - start, runs: doc.runs.length, lost: warnings.some((w) => /could not be read here/.test(w)) };
    };
    await open(10);
    const some = await open(50), more = await open(250), most = await open(1500, 1500);
    expect([some.lost, more.lost, most.lost]).toEqual([false, false, true]);
    expect(more.runs).toBeGreaterThan(4.9 * some.runs);
    expect(most.runs).toBeLessThan(210_000);
    // (5 times the runs: 25 times as long if it grew with their square)
    expect(more.ms).toBeLessThan(15 * Math.max(some.ms, 50));
    expect(most.ms).toBeLessThan(15_000);
  }, 60_000);
  it('a web page of more markup than can be put in is left out, not read', async () => {
    const start = performance.now();
    const { warnings } = await embed('a.html', `<p>${'<b>x</b><i>y</i>'.repeat(1_000_000)}</p>`);
    expect(warnings.some((w) => /could not be read here/.test(w))).toBe(true);
    expect(performance.now() - start).toBeLessThan(10_000);
  }, 60_000);
  it('a small part of blank lines embedded many times is refused quickly', async () => {
    const start = performance.now();
    const { doc, warnings } = await readDocx(wordFile('<w:p><w:r><w:t>Before</w:t></w:r></w:p>' + '<w:altChunk r:id="rIdA"/>'.repeat(1500), { 'word/a.txt': '\n'.repeat(20000) }, `<Relationship Id="rIdA" Type="${R}aFChunk" Target="a.txt"/>`));
    expect(doc.paras.length).toBeLessThan(110_000);
    expect(warnings.some((w) => /could not be read here/.test(w))).toBe(true);
    // (a generous limit: 50 s before)
    expect(performance.now() - start).toBeLessThan(15_000);
  });
  it('a plain text part that starts with the letters PK is text', async () => {
    expect(rt.plainText((await embed('a.txt', 'PK values')).doc.runs)).toBe('PK values\nAfter');
  });
});

describe('Unicode characters in a Symbol font run of a Rich Text file', () => {
  it('stay as they are; a letter, and one in Word\'s symbol range, are the sign the font shows', () => {
    // Adobe Symbol encoding (Symbol Set and Zapf Dingbats, Adobe 1997): 0x6D μ, 0xB8 ÷
    const text = (s: string) => rt.plainText(readRtf(u8(`{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f1\\fcharset2 Symbol;}}\\f0 5 {\\f1 ${s}}M\\par}`)).doc.runs).trim();
    expect(text('\\u181 ?')).toBe('5 µM');
    expect(text('\\u247 ?')).toBe('5 ÷M');
    expect(text('m')).toBe('5 μM');
    expect(text(`\\u${0xf0b8 - 65536} ?`)).toBe('5 ÷M');
  });
});

// ---------------------------------------------------------------- page numbers and headers

describe('a page number with a format of its own (PAGE \\* roman)', () => {
  /** A roman page number in the header, a plain one (and the number of pages, in letters) in the footer. */
  const paged = (): DocText => {
    const d = newDocument();
    return { ...d, runs: [{ text: 'Text' }], paras: [{}],
      objects: { 1: { kind: 'field', code: 'page', instr: 'PAGE \\* roman' }, 2: { kind: 'field', code: 'page' }, 3: { kind: 'field', code: 'numpages', instr: 'NUMPAGES \\* ALPHABETIC' } },
      hf: { ...d.hf, numbers: 'none', bodies: { header: { runs: [{ text: 'Page ' }, { obj: 1, text: '\ufffc' }] }, footer: { runs: [{ text: 'Sheet ' }, { obj: 2, text: '\ufffc' }, { text: ' of ' }, { obj: 3, text: '\ufffc' }] } } } };
  };
  it.each(formats)('stays that field\'s alone in %s', async (_n, again) => {
    let d = paged();
    for (let i = 0; i < 2; i++) {
      d = await again(d);
      expect(d.numFormat ?? 'decimal').toBe('decimal');
      const fields = (k: 'header' | 'footer') => (d.hf.bodies?.[k]?.runs ?? []).flatMap((r) => { const o = r.obj !== undefined ? d.objects[r.obj] : undefined; return o?.kind === 'field' ? [[o.code, o.instr?.trim().replace(/\s+/g, ' ')]] : []; });
      expect(fields('header')).toEqual([['page', 'PAGE \\* roman']]);
      expect(fields('footer')).toEqual([['page', undefined], ['numpages', 'NUMPAGES \\* ALPHABETIC']]);
    }
  });
});

it('writes a first page header that later sections share once (ECMA-376 part 1, 17.10.5)', async () => {
  const hdr = (text: string) => `<?xml version="1.0"?><w:hdr ${NSS}><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${text}</w:t></w:r></w:p></w:hdr>`;
  const n = 20, refs = (i: number) => `<w:sectPr><w:headerReference w:type="default" r:id="h${i}"/>${i === 0 ? '<w:headerReference w:type="first" r:id="hf"/>' : ''}<w:titlePg/></w:sectPr>`;
  const sections = Array.from({ length: n }, (_, i) => `<w:p>${i < n - 1 ? `<w:pPr>${refs(i)}</w:pPr>` : ''}<w:r><w:t>Part ${i}</w:t></w:r></w:p>`).join('');
  const files = unzipSync(wordFile(sections, { 'word/hf.xml': hdr('First page'), ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`word/h${i}.xml`, hdr(`Header ${i}`)])) },
    [`<Relationship Id="hf" Type="${R}header" Target="hf.xml"/>`, ...Array.from({ length: n }, (_, i) => `<Relationship Id="h${i}" Type="${R}header" Target="h${i}.xml"/>`)].join('')));
  files['word/document.xml'] = u8(strFromU8(files['word/document.xml']).replace('<w:sectPr/>', refs(n - 1)));
  const { doc } = await readDocx(new Uint8Array(zipSync(files)));
  const out = await writeDocx(doc, deps);
  const firsts = strFromU8(unzipSync(out)['word/document.xml']).match(/<w:headerReference w:type="first"/g) ?? [];
  expect(firsts).toHaveLength(1);
  // (and every section still shows it)
  const back = (await readDocx(out)).doc;
  const heads = back.paras.flatMap((p) => (p.section?.hf ? [rt.plainText(p.section.hf.bodies?.firstHeader?.runs ?? [])] : []));
  expect(heads).toHaveLength(n - 1);
  expect(new Set(heads)).toEqual(new Set(['First page']));
});

it('reads a line under a letter given as an accent (U+0332) as \\underline', () => {
  const el = new DOMParser().parseFromString('<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:acc><m:accPr><m:chr m:val="\u0332"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc></m:oMath>', 'application/xml').documentElement;
  expect(ommlToTex(el)).toBe('\\underline{x}');
});
