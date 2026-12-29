// @vitest-environment jsdom
//
// Small Word files that stalled the app, or filled its memory, as they opened (coordinators #2717, #2751). The files are written here by
// hand from the names of ECMA-376 Part 1, not made in Word.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx, type DocxReadDeps } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { writeOdt } from '../src/io/odt';
import { writeRtf } from '../src/io/rtf';
import { obfuscate } from '../src/io/font-embed';
import { formulaParts, formulaReader } from '../src/richtext';
import { layoutText } from '../src/text/layout';
import { Doc } from '../src/model';
import { OBJECT_CHAR, fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const u8 = (s: string) => new Uint8Array(strToU8(s));
const rels = (all: [id: string, type: string, target: string][]) => u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}${type}" Target="${target}"/>`).join('')}</Relationships>`);
/** A Word file of this body, with these parts beside it, and the relationships of the document. */
const docx = (body: string, linked: [id: string, type: string, target: string][] = [], more: Record<string, Uint8Array> = {}): Uint8Array => zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="docx" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
  'word/_rels/document.xml.rels': rels(linked),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  ...more,
});
const p = (s: string) => `<w:p>${s}</w:p>`, t = (s: string, pr = '') => `<w:r>${pr && `<w:rPr>${pr}</w:rPr>`}<w:t xml:space="preserve">${s}</w:t></w:r>`;
const mark = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const code = (s: string) => `<w:r><w:instrText xml:space="preserve"> ${s} </w:instrText></w:r>`;
const says = (doc: DocText) => doc.runs.map((r) => r.text).join('');
/** How long this takes, in milliseconds. */
async function took(work: () => unknown): Promise<number> { const from = performance.now(); await work(); return performance.now() - from; }

describe('small Word files with many copies of one part', () => {
  it('stray object characters beside captions are gone through once, and show nothing in a reference', async () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 1500, objects: Record<number, DocObject> = {}, runs = [{ text: `Figure ${OBJECT_CHAR.repeat(300_000)}` }];
    for (let i = 1; i <= n; i++) { objects[i] = { kind: 'seq', name: 'Figure' }; objects[n + i] = { kind: 'ref', target: i }; runs.push(o(i)); }
    runs.push({ text: '\n' }, ...Array.from({ length: n }, (_, i) => o(n + i + 1)));
    let shown = new Map<number, string>();
    expect(await took(() => { shown = fieldTexts({ runs, objects }); })).toBeLessThan(2500);
    expect(shown.get(n + 1)).toBe('Figure 1');
    expect(shown.get(n + 3)).toBe('Figure 123');
  }, 120_000);

  it('4,000 captions in one paragraph, each with a reference after it, are shown in step with their number', () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 4000, objects: Record<number, DocObject> = {}, runs: { text: string; obj?: number }[] = [];
    for (let i = 1; i <= n; i++) { objects[i] = { kind: 'seq', name: 'Scheme' }; objects[n + i] = { kind: 'ref', target: i }; runs.push({ text: 'Scheme ' }, o(i), { text: ', see ' }, o(n + i), { text: '. ' }); }
    const shown = fieldTexts({ runs, objects });
    // (the first ones with all before their number, as Word shows them; the last with their own label)
    expect(shown.get(n + 2)).toBe('Scheme 1, see Scheme 1. Scheme 2');
    expect(shown.get(2 * n)).toMatch(/Scheme 4000$/);
    expect(shown.get(2 * n)!.length).toBeLessThan(5100);
    let all = 0;
    for (const s of shown.values()) all += s.length;
    expect(all).toBeLessThan(25_000_000);
  }, 60_000);

  it('4,000 SYMBOL fields with no end in one paragraph are read in step with their number', async () => {
    const file = docx(p(`${`${mark('begin')}${code('SYMBOL 97')}${mark('separate')}`.repeat(4000)}${t('Words')}`));
    let doc: DocText | undefined;
    expect(await took(async () => { doc = (await readDocx(file)).doc; })).toBeLessThan(6000);
    expect(says(doc!)).toBe('Words');
  }, 180_000);

  it('8,000 marks in one run are read in step with their number', async () => {
    const file = docx(p(`<w:r>${'<w:fldChar w:fldCharType="separate"/>'.repeat(8000)}</w:r>${mark('begin')}${code('SYMBOL 97')}<w:r>${'<w:fldChar w:fldCharType="separate"/>'.repeat(8000)}</w:r>${mark('end')}${t('Words')}`));
    expect(await took(() => readDocx(file))).toBeLessThan(6000);
  }, 180_000);

  it('16,000 formula-style runs in one paragraph are read and laid out in step with their number', async () => {
    const f = '<w:rStyle w:val="ChemFormula"/>', file = docx(p(`${t('CH', f)}${t('3', `${f}<w:vertAlign w:val="subscript"/>`)}`.repeat(8000)));
    let doc: DocText | undefined;
    expect(await took(async () => { doc = (await readDocx(file)).doc; })).toBeLessThan(5000);
    // (formula style lowers each 3 by itself, so the position set by hand is taken off)
    expect(says(doc!)).toBe('CH3'.repeat(8000));
    expect(doc!.runs.some((r) => r.sub)).toBe(false);
    const runs = Array.from({ length: 16_000 }, (_, i) => ({ text: i % 2 ? '3' : 'CH', formula: true, bold: i % 4 > 1 || undefined }));
    expect(await took(() => layoutText({ runs, justify: 'left' } as never, 10, ((x: string) => x.length * 5) as never))).toBeLessThan(5000);
  }, 180_000);

  it('a font file under many names is handed over a few times, not once for each', async () => {
    const key = '{11111111-2222-3333-4444-555555555555}', font = new Uint8Array(4 * 1024 * 1024);
    font.set([0, 1, 0, 0]);
    const names = Array.from({ length: 60 }, (_, i) => `<w:font w:name="Face ${i}"><w:embedRegular r:id="rId1" w:fontKey="${key}"/></w:font>`).join('');
    const file = docx(p(t('Words')), [['rId1', 'fontTable', 'fontTable.xml']], { 'word/fontTable.xml': u8(`<?xml version="1.0"?><w:fonts ${W}>${names}</w:fonts>`), 'word/_rels/fontTable.xml.rels': rels([['rId1', 'font', 'fonts/font1.odttf']]), 'word/fonts/font1.odttf': obfuscate(font, key) });
    let bytes = 0, faces = 0;
    const deps: DocxReadDeps = { embeddedFont: (_name, all) => { for (const f of all) { faces++; bytes += f.data.length; } } };
    const got = await readDocx(file, deps);
    expect(faces).toBeGreaterThan(1);
    expect(bytes).toBeLessThanOrEqual(40 * 1024 * 1024);
    expect(got.warnings.join(' ')).toContain('The fonts embedded in this file are very large');
    expect(says(got.doc)).toBe('Words');
  }, 120_000);

  it('a font file named with a new key each time is counted before it is unpacked', async () => {
    const key = (i: number) => `{${i.toString(16).padStart(8, '0')}-2222-3333-4444-555555555555}`, size = 4 * 1024 * 1024;
    const names = Array.from({ length: 120 }, (_, i) => `<w:font w:name="Face ${i}"><w:embedRegular r:id="rId1" w:fontKey="${key(i + 1)}"/></w:font>`).join('');
    const file = docx(p(t('Words')), [['rId1', 'fontTable', 'fontTable.xml']], { 'word/fontTable.xml': u8(`<?xml version="1.0"?><w:fonts ${W}>${names}</w:fonts>`), 'word/_rels/fontTable.xml.rels': rels([['rId1', 'font', 'fonts/font1.odttf']]), 'word/fonts/font1.odttf': new Uint8Array(size) });
    // (every copy of the part's bytes, whoever makes it)
    const slice = Uint8Array.prototype.slice;
    let copied = 0;
    Uint8Array.prototype.slice = function (this: Uint8Array, ...a: [number?, number?]) { const got = slice.apply(this, a) as Uint8Array; if (got.length === size) copied += size; return got; } as typeof slice;
    try { await readDocx(file, { embeddedFont: () => {} }); } finally { Uint8Array.prototype.slice = slice; }
    expect(copied).toBeLessThanOrEqual(12 * size);
  }, 120_000);

  it('an embedded Word file there is no more room for is kept whole, not shown without its styles', async () => {
    const pad = (n: number) => `<!--${' '.repeat(n)}-->`;
    const styles = (n: number) => u8(`<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/><w:rPr><w:b/></w:rPr></w:style>${pad(n)}</w:styles>`);
    const big = docx(`${p(t('First'))}${pad(66_000_000)}`), second = docx(p(`<w:pPr><w:pStyle w:val="Big"/></w:pPr>${t('Second')}`), [['rId1', 'styles', 'styles.xml']], { 'word/styles.xml': styles(1_500_000) });
    const got = await readDocx(docx('<w:altChunk r:id="rId1"/><w:altChunk r:id="rId2"/>', [['rId1', 'aFChunk', 'a.docx'], ['rId2', 'aFChunk', 'b.docx']], { 'word/a.docx': big, 'word/b.docx': second }));
    expect(says(got.doc)).toContain('First');
    expect(says(got.doc)).not.toContain('Second');
    expect(got.warnings.join(' ')).not.toContain('damaged');
    expect(Object.keys(got.doc.kept?.chunks ?? {})).toHaveLength(1);
  }, 180_000);

  it('references to a caption far into a long paragraph are short after a time, and those to one in a short paragraph never', () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 5000, objects: Record<number, DocObject> = { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Table' }, 3: { kind: 'ref', target: 2 } };
    for (let i = 0; i < n; i++) objects[10 + i] = { kind: 'ref', target: 1 };
    const shown = fieldTexts({ runs: [{ text: `${'words '.repeat(800)}Figure ` }, o(1), { text: '\n' }, ...Array.from({ length: n }, (_, i) => o(10 + i)), { text: '\nFigure 1 and Table ' }, o(2), { text: '\nSee ' }, o(3)], objects });
    expect(shown.get(10)).toHaveLength(4800 + 'Figure 1'.length);
    expect(shown.get(9 + n)).toMatch(/^(?:\w* )?(?:words )+Figure 1$/);
    expect(shown.get(9 + n)!.length).toBeLessThan(110);
    expect(shown.get(3)).toBe('Figure 1 and Table 1');
    let all = 0;
    for (const s of shown.values()) all += s.length;
    expect(all).toBeLessThan(3_000_000);
  });

  it('16,000 formula-style runs in one paragraph are written in step with their number', async () => {
    const runs = Array.from({ length: 16_000 }, (_, i) => ({ text: i % 2 ? '3' : 'CH', formula: true, bold: i % 4 > 1 || undefined })), doc = { ...newDocument(), runs };
    for (const [name, write] of [['docx', () => writeDocx(doc, { async picture() { return null; } } as never)], ['odt', () => writeOdt(doc)], ['rtf', () => writeRtf(doc)]] as const) expect(await took(write), name).toBeLessThan(6000);
  }, 180_000);

  it('Word files embedded in one are read up to a size for all of them together, and the rest are kept', async () => {
    const inner = (i: number) => docx(`${p(t(`Part ${i}`))}<!--${' '.repeat(8_000_000)}-->`);
    const n = 24, ids = Array.from({ length: n }, (_, i) => i + 1);
    const file = docx(ids.map((i) => `<w:altChunk r:id="rId${i}"/>`).join(''), ids.map((i) => [`rId${i}`, 'aFChunk', `part${i}.docx`]), Object.fromEntries(ids.map((i) => [`word/part${i}.docx`, inner(i)])));
    const got = await readDocx(file), text = says(got.doc);
    expect(text).toContain('Part 1');
    expect(text).toContain('Part 7');
    expect(text).not.toContain('Part 9');
    // (each part not shown is still in the document, to be saved again)
    expect(Object.values(got.doc.objects).filter((o) => o.kind === 'field')).toHaveLength(n - ids.filter((i) => new RegExp(`Part ${i}(?!\\d)`).test(text)).length);
    expect(Object.keys(got.doc.kept?.chunks ?? {}).length).toBeGreaterThan(10);
  }, 180_000);

  it('a structure many Chem4Word controls show is read again only while there is room, and a damaged one once', async () => {
    const guid = (i: number) => `{0000000${i}-2222-3333-4444-555555555555}`, n = 400;
    const cml = (i: number, more: string) => u8(`<?xml version="1.0"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema"><cml:customXmlPartGuid>${guid(i)}</cml:customXmlPartGuid>${more}</cml:cml>`);
    const control = (i: number) => `<w:sdt><w:sdtPr><w:alias w:val="Chemistry"/><w:tag w:val="${guid(i)}"/></w:sdtPr><w:sdtContent><w:r><w:pict/></w:r></w:sdtContent></w:sdt>`;
    const reads = async (i: number, make: () => unknown) => {
      let calls = 0;
      const file = docx(p(control(i).repeat(n)), [['rId1', 'customXml', '../customXml/item1.xml']], { 'customXml/item1.xml': cml(i, `<!--${'x'.repeat(640_000)}-->`) });
      const got = await readDocx(file, { cml: () => { calls++; return make() as never; } });
      return { calls, got };
    };
    const one = new Doc();
    one.edit('Draw', () => { one.addAtom(0, 0); });
    const whole = await reads(1, () => one.contents()), damaged = await reads(2, () => null);
    expect(whole.calls).toBeGreaterThan(1);
    expect(whole.calls).toBeLessThan(20);
    expect(Object.values(whole.got.doc.objects).filter((o) => o.kind === 'drawing')).toHaveLength(whole.calls);
    expect(damaged.calls).toBe(1);
  }, 120_000);

  it('formula style reads each run as it would the whole paragraph', () => {
    // (whatever the runs are cut into, and with line breaks in them or not: the positions of the paragraph's whole text)
    const letters = ['CH', '3', 'SO', '4', '2', '-', '+', '\n', 'R', '1', ' ', '(', ')', '8-12', '', 'Na'];
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 400; k++) {
      const runs = Array.from({ length: 1 + pick(9) }, () => ({ text: Array.from({ length: pick(4) }, () => letters[pick(letters.length)]).join(''), formula: true }));
      const of = formulaReader(runs), cut = (parts: { text: string; pos: string }[]) => parts.flatMap((x) => [...x.text].map((c) => c + (c === '\n' ? '' : x.pos)));
      const whole = runs.map((r) => r.text).join('').split('\n').map((line) => cut(formulaParts(line)));
      expect(runs.flatMap((_, i) => cut(of(i)))).toEqual(whole.flatMap((line, i) => (i ? ['\n', ...line] : line)));
    }
  });
});
