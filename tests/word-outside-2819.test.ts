// @vitest-environment jsdom
//
// What the outside review of the fixes for small Word files that stall found (coordinators #2819). The files are written here by hand from
// the names of ECMA-376 Part 1, not made in Word.
import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readCml } from '../src/io/cml';
import { readDocx, type DocxReadDeps } from '../src/io/docx-read';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { obfuscate } from '../src/io/font-embed';
import { unzipPackage } from '../src/io/ooxml';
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const readDeps: DocxReadDeps = { cml: (x) => readCml(x), drawingSize: () => ({ w: 40, h: 40 }) };

const GUID = '7c1d9e2a5b3f4a6c8d0e1f2a3b4c5d6e';
/** Ethanol, two bonds; `more` is put in as a comment. */
const cml = (more = '') => u8(`<?xml version="1.0" encoding="utf-8"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>${GUID}</c4w:customXmlPartGuid>${more && `<!--${more}-->`}<cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="17.32" y2="10"/><cml:atom id="a3" elementType="O" x2="34.64" y2="0"/></cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="S"/></cml:bondArray></cml:molecule></cml:cml>`);
const picture = `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="508000" cy="508000"/><wp:docPr id="5" name="Group 5"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const control = `<w:sdt><w:sdtPr><w:alias w:val="Chemistry"/><w:tag w:val="${GUID}"/></w:sdtPr><w:sdtContent>${picture}</w:sdtContent></w:sdt>`;
const chemFile = (body: string, more = '') => docx(body, [['rId1', 'customXml', '../customXml/item1.xml'], ['rId9', 'image', 'media/image1.png']], { 'customXml/item1.xml': cml(more), 'word/media/image1.png': PNG });
const drawings = (doc: DocText) => Object.values(doc.objects).filter((o) => o.kind === 'drawing');
const contentsWith = (body: string) => `${p(`${mark('begin')}${code('TOC \\o "1-3" \\f')}${mark('separate')}${t('A line of its own')}${mark('end')}`)}${body}`;

describe('Word files, after the outside review of their stalls', () => {
  it('20,000 fields with no end, then as many pieces of text, open in step with their number', async () => {
    const open = `${mark('begin')}${code('SYMBOL 97')}`, n = 20_000;
    const files = [docx(p(open.repeat(n) + t('a').repeat(n))), docx(`${p(`${mark('begin')}${code('TOC \\o "1-5"')}${mark('separate')}${(mark('begin') + mark('separate')).repeat(n)}`)}${p(t('a')).repeat(n / 2)}`)];
    const plain = docx(p(open.replace('begin', 'separate').repeat(n) + t('a').repeat(n)));
    const base = await took(() => readDocx(plain));
    for (const f of files) expect(await took(() => readDocx(f))).toBeLessThan(base * 2 + 1500);
  }, 180_000);

  for (const n of [2, 40]) it(`one of ${n} Chem4Word copies left as a picture past the limit of copies, keeps its own chemistry when another copy is changed`, async () => {
    // (the first copy that is changed is the only one that opened as a drawing, of two)
    const more = 'x'.repeat(n === 2 ? 7_000_000 : 640_000), { doc } = await readDocx(chemFile(p(control).repeat(n), more), readDeps);
    expect(Object.values(doc.objects).some((o) => o.kind === 'picture')).toBe(true);
    const one = drawings(doc)[0], count = drawings(doc).length;
    if (one?.kind !== 'drawing') throw new Error('no drawing');
    expect(one.c4w?.guid).toBe(GUID);
    one.contents = { ...one.contents, bonds: one.contents.bonds.map((b) => ({ ...b, order: 2 as const })) };
    const saved = await writeDocx(doc, deps, 't');
    // (the part the picture's control names is as it was, and the changed drawing is no longer in such a control)
    expect(Object.entries(unzipSync(saved)).filter(([k, v]) => /customXml\/item\d+\.xml$/.test(k) && new TextDecoder().decode(v).includes('customXmlPartGuid')).map(([, v]) => v.length)).toEqual([cml(more).length]);
    const back = drawings((await readDocx(saved, readDeps)).doc).map((o) => (o.kind === 'drawing' ? `${o.contents.bonds.map((b) => b.order)}${o.c4w ? ' linked' : ''}` : ''));
    expect(back[0]).toBe('2,2');
    expect(back.slice(1).every((x) => x === '1,1 linked')).toBe(true);
    expect(back.length).toBeGreaterThanOrEqual(count);
  }, 120_000);

  it('references cut short past the limit are still references after saving and opening again', async () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 500, objects: Record<number, DocObject> = { 1: { kind: 'seq', name: 'Figure' } };
    for (let i = 0; i < n; i++) objects[10 + i] = { kind: 'ref', target: 1 };
    const doc: DocText = { ...newDocument(), runs: [{ text: `${'words '.repeat(1000)}Figure ` }, o(1), { text: '\n' }, ...Array.from({ length: n }, (_, i) => [o(10 + i), { text: ' ' }]).flat()], objects };
    const shown = fieldTexts(doc);
    expect(shown.get(9 + n)!.length).toBeLessThan(110);
    const live = (d: DocText) => Object.values(d.objects).filter((x) => x.kind === 'ref').length;
    const word = await readDocx(await writeDocx(doc, deps, 't'));
    expect([live(word.doc), word.warnings]).toEqual([n, []]);
    expect(live(readRtf(await writeRtf(doc)).doc)).toBe(n);
    expect(live(readOdt(await writeOdt(doc)).doc)).toBe(n);
  }, 120_000);

  it('captions show two million letters in their references before any is cut short', () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 500, objects: Record<number, DocObject> = {}, runs: { text: string; obj?: number }[] = [];
    for (let i = 1; i <= n; i++) { objects[i] = { kind: 'seq', name: 'Figure' }; objects[n + i] = { kind: 'ref', target: i }; runs.push({ text: `${'words '.repeat(600)}Figure ` }, o(i), { text: '\n' }, o(n + i), { text: '\n' }); }
    const shown = fieldTexts({ runs, objects });
    expect(shown.get(2 * n)).toHaveLength(3600 + 'Figure 500'.length);
  });

  it('8,000 captions after a paragraph of four million letters are shown in step with their number', async () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 8000, objects: Record<number, DocObject> = {}, runs: { text: string; obj?: number }[] = [{ text: 'words '.repeat(700_000) }];
    for (let i = 1; i <= n; i++) { objects[i] = { kind: 'seq', name: 'Figure' }; objects[n + i] = { kind: 'ref', target: i }; runs.push({ text: 'Figure ' }, o(i), { text: ', ' }); }
    runs.push({ text: '\n' }, ...Array.from({ length: n }, (_, i) => o(n + i + 1)));
    let shown = new Map<number, string>();
    expect(await took(() => { shown = fieldTexts({ runs, objects }); })).toBeLessThan(6000);
    expect(shown.get(2 * n)).toMatch(/Figure 8000$/);
  }, 120_000);

  it('an embedded Word file with a table of contents has the room for copies that one without has', async () => {
    const inner = (contents: boolean) => { const body = p(control).repeat(60); return chemFile(contents ? contentsWith(body) : body, 'x'.repeat(640_000)); };
    const count = async (contents: boolean) => drawings((await readDocx(docx('<w:altChunk r:id="rId1"/>', [['rId1', 'aFChunk', 'a.docx']], { 'word/a.docx': inner(contents) }), readDeps)).doc).length;
    const without = await count(false);
    expect(without).toBeGreaterThan(1);
    expect(without).toBeLessThan(60);
    expect(await count(true)).toBe(without);
  }, 120_000);

  it('a part of nothing but blanks in an embedded file is gone through about as fast as it is unpacked', async () => {
    const n = 60_000_000, room = () => ({ unpacked: 2 * n, xml: 2_000_000 });
    const blank = zipSync({ 'word/blank.bin': new Uint8Array(n).fill(32) }, { level: 1 }), other = zipSync({ 'word/data.bin': new Uint8Array(n).fill(7) }, { level: 1 });
    // (going through as many bytes once, on this machine now; looking each up in a list took three times that and more)
    const bytes = new Uint8Array(n).fill(32), known = new Uint8Array(256).fill(1);
    const pass = () => { let i = 0; while (i < bytes.length && known[bytes[i]]) i++; return i; };
    // (the least of all the rounds so far of each, measured again while over, as another program may take the time of some: a reader that is really slow is over in every one)
    let plain = Infinity, blanks = Infinity, once = Infinity;
    for (let round = 0; round < 3 || (round < 12 && blanks >= plain + 2 * once + 100); round++) {
      plain = Math.min(plain, await took(() => unzipPackage(other, room())));
      blanks = Math.min(blanks, await took(() => unzipPackage(blank, room())));
      once = Math.min(once, await took(pass));
    }
    expect(blanks).toBeLessThan(plain + 2 * once + 100);
    // (one that begins with blanks, or with zeros as a picture's data can, is XML only where "<" comes after them)
    const starts = (then: string) => { const b = new Uint8Array(3_000_000); b.set(u8(then), 2_000_000); return zipSync({ 'word/data.bin': b }); };
    expect(Object.keys(unzipPackage(starts('abc'), room()))).toEqual(['word/data.bin']);
    expect(() => unzipPackage(starts('<a/>'), room())).toThrow('too big');
  }, 120_000);

  it('references to several captions in one paragraph stay with their own through RTF', async () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), seq = (): DocObject => ({ kind: 'seq', name: 'Figure' });
    const doc = { ...newDocument(), runs: [{ text: 'Figure ' }, o(1), { text: ' and Figure ' }, o(2), { text: ', then Figure ' }, o(3), { text: ' last\nsee ' }, o(4), { text: ', ' }, o(5), { text: ', ' }, o(6)], paras: [{}, {}], objects: { 1: seq(), 2: seq(), 3: seq(), 4: { kind: 'ref', target: 1 }, 5: { kind: 'ref', target: 2 }, 6: { kind: 'ref', target: 3 } } as Record<number, DocObject> };
    const got = (await readRtf(new Uint8Array(await writeRtf(doc, {} as never)))).doc;
    const seqs = got.runs.filter((r) => r.obj !== undefined && got.objects[r.obj].kind === 'seq').map((r) => r.obj);
    expect(seqs).toHaveLength(3);
    expect(got.runs.flatMap((r) => { const x = r.obj === undefined ? undefined : got.objects[r.obj]; return x?.kind === 'ref' ? [x.target] : []; })).toEqual(seqs);
  });

  it('an embedded web page or text of hundreds of megabytes of blanks is kept, not read', async () => {
    const b = new Uint8Array(120_000_000).fill(32);
    b.set(u8('<html><p>Words'));
    const file = docx('<w:altChunk r:id="rId1"/>', [['rId1', 'aFChunk', 'a.html']], { 'word/a.html': b });
    let got!: Awaited<ReturnType<typeof readDocx>>;
    expect(await took(async () => { got = await readDocx(file, readDeps); })).toBeLessThan(15000);
    expect(Object.keys(got.doc.kept?.chunks ?? {})).toHaveLength(1);
  }, 120_000);

  it('thousands of references to something that is no caption number, after a very long paragraph, are shown at once', async () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), n = 3000, objects: Record<number, DocObject> = { 1: { kind: 'field', code: 'page' } as DocObject };
    for (let i = 2; i <= n; i++) objects[i] = { kind: 'ref', target: 1 };
    const runs = [{ text: 'words '.repeat(700_000) }, o(1), { text: '\n' }, ...Array.from({ length: n - 1 }, (_, i) => o(i + 2))];
    expect(await took(() => fieldTexts({ runs, objects }))).toBeLessThan(2500);
  }, 60_000);

  it.each([['no key', (i: number) => `none ${i}`], ['another font’s key', (i: number) => `{AAAAAAAA-2222-3333-4444-0000000000${10 + i}}`]])('fonts with %s take no room from the others', async (_, wrong) => {
    const key = '{11111111-2222-3333-4444-555555555555}', font = new Uint8Array(4 * 1024 * 1024);
    font.set([0, 1, 0, 0]);
    const names = Array.from({ length: 80 }, (_, i) => `<w:font w:name="Face ${i}"><w:embedRegular r:id="rId1" w:fontKey="${i < 79 ? wrong(i) : key}"/></w:font>`).join('');
    const file = docx(p(t('Words')), [['rId1', 'fontTable', 'fontTable.xml']], { 'word/fontTable.xml': u8(`<?xml version="1.0"?><w:fonts ${W}>${names}</w:fonts>`), 'word/_rels/fontTable.xml.rels': rels([['rId1', 'font', 'fonts/font1.odttf']]), 'word/fonts/font1.odttf': obfuscate(font, key) });
    const loaded: string[] = [];
    const got = await readDocx(file, { embeddedFont: (name) => { loaded.push(name); } });
    expect([loaded, got.warnings, says(got.doc)]).toEqual([['Face 79'], [], 'Words']);
  }, 120_000);
});
