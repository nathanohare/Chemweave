// @vitest-environment jsdom
//
// Word, RTF and old .doc files and slides: the lows the outside review of the group before this one found
// (coordinators #2496). Files are built here: WordprocessingML as ECMA-376 part 1 (5th edition), control words as
// Rich Text Format 1.9.1 describe them.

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

describe('an embedded file with hidden marks beside it', () => {
  it('writes the marks of a line after an embedded file after that file, never before it', async () => {
    const { d, own } = await embedded();
    const runs = [{ text: 'Before\n' }, own, { text: '\n' }, own, { text: '\nEnd' }];
    const line = { soft: true } as ParaStyle, marked = { soft: true, marks: ['here'], xe: [{ main: 'aspirin' }] } as ParaStyle;
    const xml = await docXml({ ...d, runs, paras: [{}, line, marked, {}] });
    const first = xml.indexOf('<w:altChunk'), mark = xml.indexOf('w:name="here"');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(mark).toBeGreaterThan(first);
    expect(xml.lastIndexOf('<w:altChunk')).toBeGreaterThan(mark);
  });

});

describe('an index of an .rtf file with a space before its page numbers', () => {
  it('is an index where capital Roman pages stand before a range of them', () => {
    const index = (text: string, shown: string) => objs(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${text}}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`).doc, 'index').length;
    expect(index('aspirin', 'aspirin II, IV, VI-VIII')).toBe(1);
    expect(index('aspirin', 'aspirin II, 1, IV-VI')).toBe(1);
    // (and where a range is written after a comma with no space, as a file may have it)
    expect(index('aspirin', 'aspirin II,IV-VI')).toBe(1);
  });
});

describe('a label of a list of a damaged old .doc file', () => {
  it('has a carriage return with its line feed as one space, and a form feed as a space', async () => {
    const { doc: d } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\r\nA' }]));
    expect(d.paras[0].scheme).toContain('Part A');
    const { doc: ff } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\fA' }]));
    expect(ff.paras[0].scheme).toContain('Part A');
    const text = latin(await writeRtf(ff, rtfDeps));
    expect(text).toContain('Part A');
    expect(text.includes('\u000c')).toBe(false);
  });

  it('is a space in the text of a saved .rtf file too, as a control character of a damaged file is', async () => {
    const d: DocText = { ...newDocument(), runs: [{ text: 'A\u000cB\u0001C' }], paras: [{}] };
    const text = latin(await writeRtf(d, rtfDeps));
    expect(text).toContain('A B C');
    expect(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)).toBe(false);
  });
});

describe('a picture of a slide that PowerPoint can\u2019t be given', () => {
  const deckOf = async (shape: object, notes: string[]) => {
    const deck = new Deck(), on = new Doc();
    on.edit('Draw', () => { on.addShape(shape as never); });
    const slides = [{ id: 1, layout: 'blank', doc: on, notes: '' }, { id: 2, layout: 'blank', doc: new Doc(), notes: '' }];
    const file = await writePptx({ size: deck.size, master: deck.master, slides, sections: slides.map((_, k) => ({ name: `Section ${k + 1}`, count: 1 })) } as never as DeckData,
      { async picture() { return null; }, async svgToPng() { return new Uint8Array([137, 80, 78, 71]); }, notes } as never);
    return strFromU8(unzipSync(file)['ppt/slides/slide1.xml']);
  };
  it('is said to be left out where its address holds no picture', async () => {
    const notes: string[] = [];
    const xml = await deckOf({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 175, src: `data:text/plain;base64,${btoa('not a picture')}`, name: 'Part 1' }, notes);
    expect(xml).not.toContain('name="Part 1"');
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });
  it('is drawn for a Summary Zoom part that has no width of its own', async () => {
    const notes: string[] = [];
    const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')}`;
    const xml = await deckOf({ kind: 'picture', x1: 100, y1: 100, x2: 100, y2: 175, src: svg, name: 'Part 1', link: '#slide=2', zoom: { summary: true } }, notes);
    expect(xml).toContain('summaryZmObj');
    expect(notes).toEqual([]);
  });
});
