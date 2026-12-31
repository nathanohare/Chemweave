// @vitest-environment jsdom
//
// What the outside reviews of the fixes for files that stall found (coordinators #2925, #2930, #2931): small files that freeze the program,
// and Word references and bibliographies that open as others. The files are written here by hand from the names of ECMA-376 Part 1, not
// made in Office.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { bibliography, piecesText } from '../src/document/references';
import { newDocument, OBJECT_CHAR, fieldTexts, type DocObject, type DocText } from '../src/document/document';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { Deck } from '../src/deck/deck';
import { Doc, type Shape } from '../src/model';
import { newChartBox } from '../src/sheet/chart-box';
import { newCompound, newPlan } from '../src/si/si-import';
import { addPictures, type PdfPages } from '../src/si/si-import-pdf';
import { revText } from '../src/document/revisions';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const wordFile = (body: string, rels: [string, string, string][] = [], parts: Record<string, Uint8Array> = {}): Uint8Array => zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="txt" ContentType="text/plain"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
  '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}">${rels.map(([id, type, to]) => `<Relationship Id="${id}" Type="${R}${type}" Target="${to}"/>`).join('')}</Relationships>`),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
  ...parts,
});
const t = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`, p = (s: string) => `<w:p>${s}</w:p>`;
const fld = (i: string, s: string) => `<w:fldSimple w:instr=" ${i} ">${t(s)}</w:fldSimple>`;
const bm = (s: string) => `<w:bookmarkStart w:id="1" w:name="Mark"/>${s}<w:bookmarkEnd w:id="1"/>`;
const took = async (f: () => unknown): Promise<number> => { const t0 = performance.now(); await f(); return performance.now() - t0; };

describe('a scheme cut out of a PDF', () => {
  const span = (text: string, x0: number, x1: number, y0: number) => ({ text, x0, x1, y0, y1: y0 + 12, base: y0 + 10, size: 10, bold: false, italic: false, font: '' });
  const cutsOf = async (spans: ReturnType<typeof span>[], ids = ['2a']) => {
    const cuts: number[][] = [];
    const pdf = { count: 1, spans: async () => spans, size: async () => [612, 792], cut: async (_n: number, box: number[]) => { cuts.push(box); return { data: new Uint8Array([1]), ext: '.png' }; } } as unknown as PdfPages;
    await addPictures(pdf, { ...newPlan(), compounds: ids.map((id) => Object.assign(newCompound(id, ''), { geometry: [1, 0, 0, 0] })) });
    return cuts;
  };
  it('is found at once beside a long run of letters that could each be an atom', async () => {
    for (const run of ['SEM', 'Mes']) expect(await took(() => cutsOf([span(`${run.repeat(24)}!`, 100, 500, 220), span('2a', 295, 305, 300)])), run).toBeLessThan(1500);
    expect(await took(() => cutsOf([span(`${'SEMMesCn'.repeat(20_000)}!`, 100, 500, 220), span('2a', 295, 305, 300)]))).toBeLessThan(1500);
  }, 120_000);
  it('keeps an amine, a nitro group or a small molecule over its arrow in the picture', async () => {
    for (const group of ['NH2', 'NO2', 'H2N', 'O2N', 'CO2', 'SO2', 'N2', 'H2O', 'BF3', 'CF3']) {
      const [one] = await cutsOf([span(group, 290, 312, 220), span('2a', 295, 305, 300)]);
      expect(one[1], group).toBeLessThanOrEqual(220);
    }
    // (a compound's number above it still ends the picture there)
    const [one] = await cutsOf([span('1a', 290, 312, 220), span('2a', 295, 305, 300)]);
    expect(one[1]).toBeGreaterThan(230);
    // (also one that reads as a group: a series named N2, N3, N4)
    const cuts = await cutsOf([span('N2', 100, 112, 200), span('N3', 500, 512, 200), span('N4', 295, 305, 300)], ['N2', 'N3', 'N4']);
    expect(cuts.at(-1)![1]).toBeGreaterThan(200);
  });
});

describe('a PowerPoint file', () => {
  it('has a limit on how often one large copy of a chart is read, whatever its other parts are named', async () => {
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
    const d = Deck.design(new Doc(), { w: 960, h: 540 }), doc = d.docOf(0);
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 40, y1: 80, x2: 400, y2: 296, src: 'data:image/png;base64,AA==', chart: newChartBox('column') }));
    const f = unzipSync(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts));
    const tag = Object.keys(f).find((k) => /\/tags\/tag\d+\.xml$/.test(k) && strFromU8(f[k]).includes('&quot;cells&quot;'))!;
    f[tag] = strToU8(strFromU8(f[tag]).replace(/val="(?=\{)/, () => `val="${' '.repeat(1_500_000)}`));
    // (a part with little in it, whose name is "chart" and the chart's copy's)
    const small = `chart ${tag}`, rel = 'ppt/slides/_rels/slide1.xml.rels', slide = 'ppt/slides/slide1.xml', types = '[Content_Types].xml';
    f[small] = u8('<?xml version="1.0"?><p:tagLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:tag name="NOTE" val="x"/></p:tagLst>');
    f[types] = strToU8(strFromU8(f[types]).replace('</Types>', `<Override PartName="/${encodeURI(small)}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tags+xml"/></Types>`));
    f[rel] = strToU8(strFromU8(f[rel]).replace('</Relationships>', `<Relationship Id="rIdSmall" Type="${R}tags" Target="/${encodeURI(small)}"/></Relationships>`));
    const box = (id: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Box ${id}"/><p:cNvSpPr/><p:nvPr><p:custDataLst><p:tags r:id="rIdSmall"/></p:custDataLst></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`;
    f[slide] = strToU8(strFromU8(f[slide])
      .replace(/(<mc:AlternateContent(?:(?!<\/mc:AlternateContent>).)*<p:graphicFrame>.*?<\/mc:AlternateContent>|<p:graphicFrame>.*?<\/p:graphicFrame>)/s, (x) => box(901) + box(902) + x.repeat(40)));
    // (each chart a part of its own, all with the one copy)
    const id = /<Relationship\b(?=[^>]*charts\/chart1\.xml)[^>]*\bId="([^"]+)"/.exec(strFromU8(f[rel]))![1];
    let n = 0, more = '', named = '';
    f[slide] = strToU8(strFromU8(f[slide]).replaceAll(`r:id="${id}"`, () => {
      const part = `ppt/charts/chart${100 + n++}.xml`;
      f[part] = f['ppt/charts/chart1.xml'];
      more += `<Relationship Id="rIdMore${n}" Type="${R}chart" Target="/${part}"/>`;
      named += `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`;
      return `r:id="rIdMore${n}"`;
    }));
    f[rel] = strToU8(strFromU8(f[rel]).replace('</Relationships>', `${more}</Relationships>`));
    f[types] = strToU8(strFromU8(f[types]).replace('</Types>', `${named}</Types>`));
    const got = readPptx(zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)]))));
    expect(got.slides[0].contents.shapes.filter((s: Shape) => s.chart).length).toBeGreaterThan(20);
    expect(got.warnings.some((w) => /one large piece of Chemweave data/.test(w))).toBe(true);
  }, 60_000);
});

describe('a small Word file', () => {
  it('with an embedded text that starts as a zip file does and goes on for millions of lines is opened, the text kept as it is', async () => {
    const b = new Uint8Array(50_100_000).fill(10);
    b.set(u8('PK'));
    const started = Date.now();
    const { doc } = await readDocx(wordFile(`<w:altChunk r:id="rId1"/>${p(t('After'))}<w:sectPr/>`, [['rId1', 'aFChunk', 'a.txt']], { 'word/a.txt': b }));
    // (minutes, where it was read as a text)
    expect(Date.now() - started).toBeLessThan(12_000);
    expect(Object.keys(doc.kept?.chunks ?? {})).toHaveLength(1);
    expect(doc.runs.map((r) => r.text).join('')).toContain('After');
  }, 120_000);
  it('with thousands of unfinished fields in its header opens at once, its page number and text as they were', async () => {
    const begin = '<w:r><w:fldChar w:fldCharType="begin"/></w:r>', code = (s: string) => `<w:r><w:instrText xml:space="preserve"> ${s} </w:instrText></w:r>`, sep = '<w:r><w:fldChar w:fldCharType="separate"/></w:r>', end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
    const file = (inside: string) => wordFile(`${p(t('Text'))}<w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr>`, [['rId1', 'header', 'header1.xml']], { 'word/header1.xml': u8(`<?xml version="1.0"?><w:hdr ${W}>${p(inside)}</w:hdr>`) });
    expect(await took(() => readDocx(file(`<w:r>${'<w:fldChar w:fldCharType="begin"/><w:instrText>DATE</w:instrText><w:fldChar w:fldCharType="separate"/>'.repeat(8000)}${'<w:t>x</w:t>'.repeat(8000)}</w:r>`)))).toBeLessThan(6000);
    // (text in a field's instruction, or a page number's own result, is none of the header's; what follows is)
    const { doc } = await readDocx(file(`${t('Draft ')}${begin}${code('PAGE')}${t('no')}${sep}${t('7')}${end}`));
    expect(JSON.stringify(doc.hf ?? {})).toContain('Draft');
    expect(JSON.stringify(doc.hf ?? {})).not.toMatch(/no|7/);
  }, 120_000);
});

describe('a cross-reference that showed a part of its line', () => {
  const o = (obj: number) => ({ text: OBJECT_CHAR, obj });
  /** What a document read shows at its end. */
  const last = (doc: DocText): string => { const shown = fieldTexts(doc); return doc.runs.map((r) => (r.obj === undefined ? r.text : shown.get(r.obj) ?? '')).join('').trimEnd().split('\n').pop()!; };
  const PASSAGE = 'The aspirin was dried and weighed, and what was left over was recrystallized twice from hot water; the yields of all three are in Table ';
  it('to a figure after a table in the same paragraph shows the figure only', async () => {
    const { doc } = await readDocx(wordFile(p(t(PASSAGE) + fld('SEQ Table', '1') + bm(t(' Figure ') + fld('SEQ Figure', '1'))) + p(t('See ') + fld('REF Mark \\h', 'Figure 1')) + '<w:sectPr/>'));
    expect(last(doc)).toBe('See Figure 1');
    // (one that showed all of it is still a reference)
    const whole = (await readDocx(wordFile(p(bm(t(PASSAGE) + fld('SEQ Table', '1') + t(' Figure ') + fld('SEQ Figure', '1'))) + p(t('See ') + fld('REF Mark \\h', `${PASSAGE}1 Figure 1`)) + '<w:sectPr/>'))).doc;
    expect(Object.values(whole.objects).some((x) => x.kind === 'ref' || (x.kind === 'field' && x.code === 'ref'))).toBe(true);
    // (as OpenDocument and RTF files have it)
    const doc2: DocText = { ...newDocument(), runs: [{ text: PASSAGE }, o(1), { text: ' Figure ' }, o(2), { text: '\nSee ' }, o(3)], paras: [{}, {}], objects: { 1: { kind: 'seq', name: 'Table' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 2 } } as Record<number, DocObject> };
    const odt = unzipSync(await writeOdt(doc2, deps as never)), xml = strFromU8(odt['content.xml']), full = `${PASSAGE}1 Figure 1</text:sequence-ref>`;
    expect(xml).toContain(full);
    odt['content.xml'] = strToU8(xml.replace(full, 'Figure 1</text:sequence-ref>'));
    expect(last((await readOdt(zipSync(odt))).doc)).toBe('See Figure 1');
    const rtf = new TextDecoder('latin1').decode(new Uint8Array(await writeRtf(doc2, {} as never)));
    expect(last((await readRtf(u8(rtf))).doc)).toBe(`See ${PASSAGE}1 Figure 1`);
  });
  it('to some words and a field, with another field later on the line, shows no more than it did', async () => {
    for (const [first, one] of [['DOCPROPERTY Version', '1234'], ['PAGE', '1234'], ['REF Other', '1234']]) for (const [second, two] of [['PAGE', '1'], ['DOCPROPERTY Batch', '1'], ['DATE', '1/2/2024']]) {
      const { doc } = await readDocx(wordFile(p(bm(t('See Run ') + fld(first, one)) + t(' ') + fld(second, two)) + p(fld('REF Mark \\h', 'See Run 1234')) + '<w:sectPr/>'));
      expect(last(doc), `${first} ${second}`).toBe('See Run 1234');
    }
    // (one to the whole line stays a reference, also where a page number has changed since)
    for (const says of ['See Run 1234 1', 'See Run 1234 2', 'See Run 9 1']) {
      const { doc } = await readDocx(wordFile(p(bm(t('See Run ') + fld('PAGE', '1234') + t(' ') + fld('NUMPAGES', '1'))) + p(fld('REF Mark \\h', says)) + '<w:sectPr/>'));
      expect(Object.values(doc.objects).some((x) => x.kind === 'field' && x.code === 'ref'), says).toBe(true);
    }
  });
});

describe('two bibliographies kept as Word had them', () => {
  const base = (): DocText => {
    const bib = (text: string): DocObject => ({ kind: 'bib', live: { entries: [{ label: '1.', pieces: [{ text }] }], for: 'r1' } }) as DocObject;
    return { ...newDocument(), references: [{ id: 'r1', type: 'article', title: 'A paper', authors: ['Smith, Jane'], journal: '', year: '2021', volume: '', issue: '', pages: '', doi: '', url: '', publisher: '', note: '' }],
      runs: [{ text: 'Text ' }, { text: OBJECT_CHAR, obj: 1 }, { text: '\n' }, { text: OBJECT_CHAR, obj: 2, rev: revText({ kind: 'del', author: 'Researcher', date: '2024-01-01T00:00:00Z' }) }, { text: '\n' }, { text: OBJECT_CHAR, obj: 3 }], paras: [{}, {}, {}],
      objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: bib('Old work'), 3: bib('New work') } as Record<number, DocObject> };
  };
  it('each keep their own entries', async () => {
    const doc = { ...base(), citeManager: 'mendeley-cite' as const };
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml.match(/(Old|New) work/g)).toEqual(['Old work', 'New work']);
    const rtf = new TextDecoder('latin1').decode(new Uint8Array(await writeRtf(doc, {} as never)));
    expect(rtf.match(/(Old|New) work/g)).toEqual(['New work']);
    expect(strFromU8(unzipSync(await writeOdt(doc, deps as never))['content.xml']).match(/(Old|New) work/g)).toContain('New work');
    // (the text's own, where none is named: the one not deleted)
    expect(bibliography(doc).map((e) => piecesText(e.pieces))).toEqual(['New work']);
  });
});
