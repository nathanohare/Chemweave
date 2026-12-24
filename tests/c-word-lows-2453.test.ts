// @vitest-environment jsdom
//
// Word, RTF and old .doc files and slides: what the review of the lows of 24 December 2026 found. Files are built here:
// WordprocessingML as ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1 describe them. (no source
// needed: the values are the test files' own text)

import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { readDoc } from '../src/io/doc-binary';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { PICTURE_LOST_NOTE } from '../src/io/picture-note';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { Doc, type ParaStyle, type TextRun } from '../src/model';
import { makeDoc, sprm } from './doc-binary-maker';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
type Part = { id: string; path: string; type: string; data: string | Uint8Array };
function wordFile(body: string, parts: Part[] = []): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="txt" ContentType="text/plain"/><Default Extension="bin" ContentType="application/octet-stream"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map((p) => `<Relationship Id="${p.id}" Type="${REL}/${p.type}" Target="${p.path.replace(/^word\//, '')}"/>`).join('')}</Relationships>`),
  };
  for (const p of parts) files[p.path] = typeof p.data === 'string' ? u8(p.data) : p.data;
  return new Uint8Array(zipSync(files));
}
const T = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const P = (inner: string) => `<w:p>${inner}</w:p>`;
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const docXml = async (d: DocText, more: Partial<DocxDeps> = {}) => strFromU8(unzipSync(await writeDocx(d, { ...deps, ...more }))['word/document.xml']);
const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0)));
const rtfDeps = { async picture() { return null; } };
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });

const part = { id: 'rIdC', path: 'word/rIdC.bin', type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) };
/** The embedded file of a Word file as a run, with the document it is in. */
async function embedded(): Promise<{ d: DocText; own: TextRun }> {
  const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}<w:altChunk r:id="rIdC"/>${P(T('After'))}`, [part]));
  return { d, own: d.runs.find((r) => r.obj !== undefined)! };
}
const DEL = 'del|Researcher|2026-01-02T03:04:00Z';

describe('a Summary Zoom with one damaged picture', () => {
  const DAMAGED = [`data:image/bmp;base64,${btoa('no bitmap')}`, 'nothing'];
  const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const save = async (srcs: string[], more: object = {}) => {
    const deck = new Deck(), on = new Doc(), notes: string[] = [];
    on.edit('Zoom', () => { srcs.forEach((src, k) => on.addShape({ kind: 'picture', x1: 100 + 150 * k, y1: 100, x2: 200 + 150 * k, y2: 175, src, name: `Part ${k + 1}`, link: `#slide=${k + 2}`, zoom: { summary: true }, ...more } as never)); });
    const slides = [on, ...srcs.map(() => new Doc())].map((d, k) => ({ id: k + 1, layout: 'blank', doc: d, notes: '' }));
    const file = await writePptx({ size: deck.size, master: deck.master, slides, sections: slides.map((_, k) => ({ name: `Section ${k + 1}`, count: 1 })) } as never as DeckData,
      { async picture() { return null; }, async svgToPng() { throw new Error('no drawing here'); }, notes } as never);
    return { xml: strFromU8(unzipSync(file)['ppt/slides/slide1.xml']), notes };
  };
  it('keeps its other parts, each a zoom to its slide', async () => {
    const whole = await save([PIXEL, PIXEL, PIXEL]);
    expect(whole.xml.match(/<psuz:summaryZmObj /g)).toHaveLength(3);
    for (const bad of [0, 1]) for (const src of DAMAGED) {
      const { xml, notes } = await save([0, 1, 2].map((k) => (k === bad ? src : PIXEL)));
      expect(xml).not.toContain('summaryZmObj');
      for (const k of [0, 1, 2]) expect(xml.includes(`name="Part ${k + 1}"`)).toBe(k !== bad);
      expect(xml.match(/<pslz:sldZmObj /g)).toHaveLength(2);
      expect(notes).toEqual([PICTURE_LOST_NOTE]);
    }
  });
});

describe('a damaged picture of a video that can\'t be saved either', () => {
  it('is said to be left out, not to be gray', async () => {
    const deck = new Deck(), on = new Doc(), notes: string[] = [];
    on.edit('Video', () => { on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 200, src: `data:image/bmp;base64,${btoa('no bitmap')}`, video: { src: 'nothing', start: 'click', once: true } } as never); });
    await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: on, notes: '' }] } as DeckData, { async picture() { return null; }, async svgToPng() { throw new Error('no drawing here'); }, notes } as never);
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });
});

describe('an embedded file in a line after a line break', () => {
  it('is saved with no empty line where the line has only a bookmark or an index entry besides', async () => {
    const { d, own } = await embedded();
    const xml = await docXml({ ...d, runs: [{ text: 'Before\n' }, own], paras: [{}, { soft: true, marks: ['here'], xe: [{ main: 'aspirin' }] } as ParaStyle] });
    expect(xml).not.toContain('<w:br/>');
    expect(xml).toMatch(/w:name="here"/);
    expect(xml).toMatch(/> ?XE /);
    expect(xml.indexOf('<w:altChunk')).toBeGreaterThan(xml.indexOf('w:name="here"'));
  });
  it('keeps such a bookmark and index entry on the page of the file, after a page break', async () => {
    const { d, own } = await embedded();
    const made: DocText = { ...d, runs: [{ text: 'Before\n' }, own, { text: '\nEnd' }], paras: [{}, { soft: true, pageBreak: true, marks: ['here'], xe: [{ main: 'aspirin' }] } as ParaStyle, {}] };
    const xml = await docXml(made), at = ['Before', 'w:type="page"', 'w:name="here"', ' XE ', '<w:altChunk', '>End<'].map((s) => xml.indexOf(s));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    const back = (await readDocx(await writeDocx(made, deps))).doc;
    expect(back.paras.filter((p) => p.pageBreak)).toHaveLength(1);
    expect(back.paras[0].xe).toBeUndefined();
  });
  it('keeps the bookmark and index entry of a paragraph with nothing else in it', async () => {
    const { d, own } = await embedded();
    const made: DocText = { ...d, runs: [{ text: 'Before\n' }, own, { text: '\nEnd' }], paras: [{}, { marks: ['here'], xe: [{ main: 'aspirin' }] } as ParaStyle, {}] };
    const back = (await readDocx(await writeDocx(made, deps))).doc, again = (await readDocx(await writeDocx(back, deps))).doc;
    for (const x of [back, again]) {
      expect(x.paras.flatMap((p) => p.marks ?? [])).toEqual(['here']);
      expect(x.paras.flatMap((p) => p.xe ?? [])).toMatchObject([{ main: 'aspirin' }]);
    }
    expect(again.paras).toHaveLength(back.paras.length);
  });
  it('leaves the text after it part of the list item above', async () => {
    const { d, own } = await embedded();
    const item = { list: 'bullet' } as ParaStyle, on = { ...item, cont: true, soft: true } as ParaStyle;
    for (const runs of [[{ text: 'Item\n' }, own, { text: 'more\nNext' }], [{ text: 'Item\n' }, own, own, { text: 'more\nNext' }]]) {
      const back = (await readDocx(await writeDocx({ ...d, runs, paras: [item, on, item] }, deps))).doc;
      const lines = back.runs.map((r) => r.text).join('').split('\n'), at = lines.indexOf('more');
      expect(at).toBeGreaterThan(0);
      expect(back.paras[at]).toMatchObject({ list: 'bullet', cont: true });
      expect(back.paras[lines.indexOf('Next')].cont).toBeFalsy();
    }
  });
});

describe('index entries of a paragraph whose text is deleted', () => {
  const gone = (xml: string) => /<w:delInstrText[^>]*> ?XE /.test(xml);
  it('are kept as they are where an embedded file in it stays', async () => {
    const { d, own } = await embedded();
    const made = (rev?: string): DocText => ({ ...d, runs: [{ text: 'One\n' }, { text: 'Two', rev: DEL }, { ...own, rev }, { text: '\n', rev: DEL }, { text: 'Three' }], paras: [{}, { xe: [{ main: 'aspirin' }] } as ParaStyle, {}] });
    expect(gone(await docXml(made()))).toBe(false);
    expect(gone(await docXml(made(DEL)))).toBe(true);
  });
  it('go with it where a list is in it', async () => {
    const made = (rev?: string): DocText => doc([{ text: 'One\n' }, { text: 'Two', rev: DEL }, { text: '\ufffc', obj: 1, rev }, { text: '\n', rev: DEL }, { text: 'Three' }],
      [{}, { xe: [{ main: 'aspirin' }] } as ParaStyle, {}], { 1: { kind: 'index' } as DocObject });
    expect(gone(await docXml(made(DEL)))).toBe(true);
    expect(gone(await docXml(made()))).toBe(false);
  });
});

describe('a paragraph border of an .rtf file given twice', () => {
  const words = (s: string) => [...s.matchAll(/\\(brdr[tblr])\\brdrs\\brdrw\d+\\brdrcf\d+(?:\\brsp(\d+))?/g)].map((m) => `${m[1]} ${m[2] ?? ''}`.trim());
  const read = (s: string) => rtf(`{\\rtf1{\\colortbl;\\red0\\green0\\blue0;}\\pard${s} Text\\par}`).doc;
  it('has only the distance given with it the second time', async () => {
    const again = read('\\brdrt\\brdrs\\brdrw10\\brsp200\\brdrt\\brdrs\\brdrw10'), once = read('\\brdrt\\brdrs\\brdrw10');
    expect(again.paras[0]).toEqual(once.paras[0]);
    // (one side of a box: the other three keep theirs)
    const box = words(latin(await writeRtf(read('\\box\\brdrs\\brdrw10\\brsp120\\brdrt\\brdrs\\brdrw10'), rtfDeps)));
    expect(box.filter((x) => x.endsWith(' 120'))).toHaveLength(3);
    expect(box).not.toContain('brdrt 120');
  });
  it('and a distance with no digits is none', () => {
    expect(read('\\brdrt\\brdrs\\brdrw10\\brsp-').paras[0].wpx).toBeUndefined();
  });
});

describe('an index of an .rtf file with a space before its page numbers', () => {
  it('is an index where they are a range in capital Roman numbers', () => {
    const index = (text: string, shown: string) => objs(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${text}}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`).doc, 'index').length;
    expect(index('aspirin', 'aspirin IV-VI')).toBe(1);
    expect(index('aspirin', 'aspirin IV-VI, 2')).toBe(1);
    expect(index('aspirin', 'aspirin II, IV-VI')).toBe(1);
    // (an entry that ends in a capital number of its own is still one)
    expect(index('factor VIII', 'factor VIII IV-VI')).toBe(1);
  });
});

describe('a line break in the label of a list of a damaged old .doc file', () => {
  it('is a space, here and in the files saved', async () => {
    const { doc: d } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\nA' }]));
    expect(d.paras[0].scheme).toContain('Part A');
    expect(latin(await writeRtf(d, rtfDeps))).toContain('Part A');
  });
});
