// @vitest-environment jsdom
//
// What the outside review of the fixes for lists, headers and tracked moves in Word and RTF files found (coordinators #2829). The files are
// written here by hand from the names of ECMA-376 Part 1 and RTF 1.9.1, not made in Word.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf } from '../src/io/rtf';
import { OBJECT_CHAR, newDocument, type DocObject, type DocText } from '../src/document/document';
import type { Reference } from '../src/document/references';
import { revText } from '../src/document/revisions';
import { sectionsOf } from '../src/document/sections';
import { listMarkers } from '../src/text/paragraphs';

const deps: DocxDeps = { async picture() { return null; } };
const again = async (doc: DocText): Promise<DocText> => (await readDocx(await writeDocx(doc, deps))).doc;
const u8 = (s: string) => new Uint8Array(strToU8(s));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const wordFile = (body: string, numbering: string): Uint8Array => zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
  '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}"><Relationship Id="rId2" Type="${R}numbering" Target="numbering.xml"/></Relationships>`),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  'word/numbering.xml': u8(`<?xml version="1.0"?><w:numbering ${W}>${numbering}</w:numbering>`),
});
const lvl = (i: number, fmt = 'decimal', text = `%${i + 1}.`) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const item = (text: string, numId: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('lists, headers and tracked lists of Word and RTF files', () => {
  it('an item moved in to a level that its list from Word leaves out keeps a number', async () => {
    const abs = (id: number, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:nsid w:val="0000000${id + 1}"/>${lvl(0, 'decimal', text)}</w:abstractNum>`;
    const numbering = `${abs(0, '%1.')}${abs(1, '%1)')}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>`;
    const { doc } = await readDocx(wordFile(item('A', 1) + item('B', 1) + item('C', 2) + item('D', 2), numbering));
    expect(listMarkers(doc.paras)).toEqual(['1.', '2.', '1)', '2)']);
    for (const at of [1, 2, 3]) {
      const moved = { ...doc, paras: doc.paras.map((p, i) => (i === at ? { ...p, level: 1 } : p)) };
      const got = await again(moved);
      expect([got.paras.map((p) => p.list), got.paras[at].level, listMarkers(got.paras)], `item ${at}`).toEqual([['number', 'number', 'number', 'number'], 1, listMarkers(moved.paras)]);
    }
  });

  it('an item moved in to a level that its list defines itself, or gives no number, keeps one', async () => {
    const own = `<w:lvlOverride w:ilvl="1">${lvl(1, 'lowerLetter', '%2)')}</w:lvlOverride>`, none = '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="none"/><w:lvlText w:val=""/></w:lvl>';
    for (const [more, over] of [['', own], [none, '']]) {
      const numbering = `<w:abstractNum w:abstractNumId="0"><w:nsid w:val="00000001"/>${lvl(0)}${more}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/>${over}</w:num>`;
      const { doc } = await readDocx(wordFile(['A', 'B', 'C', 'D'].map((x) => item(x, 1)).join(''), numbering));
      const moved = { ...doc, paras: doc.paras.map((p, i) => (i === 1 ? { ...p, level: 1 } : p)) };
      const got = await again(moved);
      expect([got.paras.map((p) => p.list), listMarkers(got.paras).filter((_, i) => i !== 1)]).toEqual([['number', 'number', 'number', 'number'], ['1.', '2.', '3.']]);
      expect(listMarkers(got.paras)[1]).toMatch(over ? /^a\)$/ : /^a/);
      expect(listMarkers((await again(got)).paras)).toEqual(listMarkers(got.paras));
    }
  });

  it('a list in a text box is counted apart from the lists made here in the text', async () => {
    const numbering = `<w:abstractNum w:abstractNumId="0"><w:nsid w:val="00000001"/>${lvl(0)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
    const { doc } = await readDocx(wordFile(['A', 'B', 'C', 'D'].map((x) => item(x, 1)).join(''), numbering));
    // (the second and fourth are typed here, between those of the file's own list)
    const paras = doc.paras.map((p, i) => (i % 2 ? { ...p, wpx: undefined } : p));
    const list = { list: 'number' as const, scheme: paras[1].scheme };
    const box: DocObject = { kind: 'textbox', w: 100, h: 80, runs: [{ text: 'x\ny\nz' }], paras: [list, list, list] } as DocObject;
    const at = doc.runs.map((r) => r.text).join('').indexOf('B') + 1;
    const text = doc.runs.map((r) => r.text).join('');
    const edited = { ...doc, paras, objects: { 1: box }, runs: [{ text: text.slice(0, at) }, { text: OBJECT_CHAR, obj: 1 }, { text: text.slice(at) }] };
    expect(listMarkers(edited.paras)).toEqual(['1.', '2.', '3.', '4.']);
    const got = await again(edited);
    expect(listMarkers(got.paras)).toEqual(['1.', '2.', '3.', '4.']);
  });

  const ref = (id: string, title: string): Reference => ({ id, type: 'journal', authors: ['Last, First'], title, journal: 'Example J.', year: '2001', volume: '1', issue: '', pages: '1', doi: '', url: '', publisher: '', note: '' });
  const lists: [string, DocObject][] = [['toc', { kind: 'toc', levels: 3 }], ['tof', { kind: 'tof', name: 'Figure' }], ['index', { kind: 'index' }], ['toa', { kind: 'toa' }], ['bib', { kind: 'bib' }]] as [string, DocObject][];
  it.each(lists)('a tracked %s, put in, taken out or moved, is still tracked after saving and opening again', async (_, list) => {
    for (const kind of ['ins', 'del'] as const) for (const move of [undefined, 'move1']) for (const after of [false, true]) {
      const rev = revText({ kind, author: 'Researcher', date: '2024-01-01T00:00:00Z', ...(move ? { move } : {}) });
      const seq = (): DocObject => ({ kind: 'seq', name: 'Figure' });
      const o = (obj: number) => ({ text: OBJECT_CHAR, obj });
      const doc: DocText = { ...newDocument(), references: [ref('a', 'One'), ref('b', 'Two')],
        runs: [{ text: 'First\nSecond\nFigure ' }, o(4), { text: '\nFigure ' }, o(5), { text: '\n' }, { ...o(1), rev }, { text: '\n', ...(after ? { rev } : {}) }, { text: 'End' }, o(2), o(3)],
        paras: [{ style: 'Heading1' }, { style: 'Heading1' }, { style: 'Caption' }, { style: 'Caption' }, {}, {}],
        objects: { 1: list, 2: { kind: 'cite', refs: ['a'] }, 3: { kind: 'cite', refs: ['b'] }, 4: seq(), 5: seq() } };
      const got = await again(doc);
      const at = got.runs.findIndex((r) => r.obj !== undefined && got.objects[r.obj].kind === list.kind);
      expect([got.runs[at].rev, got.runs[at + 1].text[0], got.runs[at + 1].rev], `${kind} ${move} ${after}`).toEqual([rev, '\n', after ? rev : undefined]);
    }
  });

  it.each([['Mendeley Cite', 'mendeley-cite', true], ['Mendeley Cite', 'mendeley-cite', false], ['no', undefined, false]] as const)('a tracked bibliography of %s manager, with or without entries, is still tracked after saving and opening again', async (_, citeManager, entries) => {
    for (const kind of ['ins', 'del'] as const) for (const move of [undefined, 'move1']) for (const after of [false, true]) for (const keepCitations of [false, true]) {
      const rev = revText({ kind, author: 'Researcher', date: '2024-01-01T00:00:00Z', ...(move ? { move } : {}) });
      const doc: DocText = { ...newDocument(), ...(citeManager ? { citeManager } : {}), references: [ref('a', 'One'), ref('b', 'Two')],
        runs: [{ text: 'First\n' }, { text: OBJECT_CHAR, obj: 1, rev }, { text: '\n', ...(after ? { rev } : {}) }, { text: 'End' }, ...(entries ? [{ text: OBJECT_CHAR, obj: 2 }] : [])],
        paras: [{}, {}, {}], objects: { 1: { kind: 'bib' }, ...(entries ? { 2: { kind: 'cite', refs: ['a', 'b'] } } : {}) } as DocText['objects'] };
      const got = (await readDocx(await writeDocx(doc, deps), { ...deps, async keepBibliography() { return keepCitations; } })).doc;
      const at = got.runs.findIndex((r) => r.obj !== undefined && got.objects[r.obj].kind === 'bib');
      expect([got.runs[at].rev, got.runs[at + 1].text[0], got.runs[at + 1].rev], `${kind} ${move} ${after} ${keepCitations}`).toEqual([rev, '\n', after ? rev : undefined]);
    }
  });

  it('first page footers that differ in a word are gone through once for each section', () => {
    const file = (n: number) => u8(`{\\rtf1{\\header h\\par}Text\\par ${Array.from({ length: n }, (_, i) => `\\sect\\sectd\\titlepg{\\footerf ${'{\\b a}{\\i b}'.repeat(3000)} F${i}\\par}T\\par `).join('')}}`);
    readRtf(file(1));
    const from = performance.now(), { doc } = readRtf(file(9));
    expect(performance.now() - from).toBeLessThan(4000);
    expect(new Set(sectionsOf(doc).map((s) => s.hf.bodies?.firstFooter?.runs.map((r) => r.text).join('').slice(-2))).size).toBe(10);
  }, 60_000);

  it('a long header that many sections go on with is gone through once, not for each', () => {
    const file = (n: number) => u8(`{\\rtf1{\\header ${'{\\b a}{\\i b}'.repeat(3000)}\\par}Text\\par ${Array.from({ length: n }, (_, i) => `\\sect\\sectd\\titlepg{\\footerf {\\b F${i}} x\\par}T\\par `).join('')}}`);
    readRtf(file(1));
    const from = performance.now(), { doc } = readRtf(file(20));
    expect(performance.now() - from).toBeLessThan(4000);
    const secs = sectionsOf(doc);
    expect(secs).toHaveLength(21);
    expect(secs.slice(1).map((s) => s.hf.bodies?.firstFooter?.runs.map((r) => r.text).join(''))).toEqual(Array.from({ length: 20 }, (_, i) => `F${i} x`));
    expect(new Set(secs.map((s) => s.hf.bodies?.header)).size).toBe(1);
  }, 60_000);
});
