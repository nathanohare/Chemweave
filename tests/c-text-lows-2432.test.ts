// @vitest-environment jsdom
//
// Word, RTF and old .doc files and slides: small leftovers of 24 December 2026. Files are built here: WordprocessingML as
// ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1 describe them. (no source needed: the values are
// the test files' own text)

import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck, type DeckData } from '../src/deck/deck';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { readDoc } from '../src/io/doc-binary';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { PICTURE_STANDIN_FLAT_NOTE } from '../src/io/picture-note';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { Doc, type ParaStyle, type TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { layoutText } from '../src/text/layout';
import { listInfo } from '../src/text/paragraphs';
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

describe('index entries and citations of a deleted paragraph', () => {
  const del = 'del|Researcher|2026-01-02T03:04:00Z';
  const made = (gone: boolean): DocText => doc(
    [{ text: 'One\n' }, { text: 'Two', rev: del }, { text: '\n', rev: gone ? del : undefined }, { text: 'Three' }],
    [{}, { xe: [{ main: 'aspirin' }], ta: [{ long: 'A long citation', short: 'Short', cat: 1 }] } as ParaStyle, {}]);
  it('are deleted with it in a Word file', async () => {
    const xml = await docXml(made(true)), cuts = [...xml.matchAll(/<w:del .*?<\/w:del>/g)].map((m) => m[0]).join('');
    expect(cuts).toMatch(/<w:delInstrText[^>]*> ?XE /);
    expect(cuts).toMatch(/<w:delInstrText[^>]*> ?TA /);
    expect(xml).not.toContain('<w:instrText');
  });
  it('and in an .rtf file', async () => {
    const text = latin(await writeRtf(made(true), rtfDeps));
    expect(text).toMatch(/\{\\deleted[^{}]*\{\\field\{\\\*\\fldinst\{ ?XE /);
  });
  it('and come back with the paragraph', async () => {
    for (const d of [(await readDocx(await writeDocx(made(true), deps))).doc, readRtf(await writeRtf(made(true), rtfDeps)).doc]) {
      expect(d.paras[1].xe).toMatchObject([{ main: 'aspirin' }]);
      expect(d.paras[1].ta).toHaveLength(1);
      expect(rt.plainText(d.runs)).toBe('One\nTwo\nThree');
    }
  });
  it('stay fields of the text where the paragraph mark stays', async () => {
    expect(await docXml(made(false))).toMatch(/<w:instrText[^>]*> ?XE /);
    expect(latin(await writeRtf(made(false), rtfDeps))).not.toMatch(/\\deleted[^{}]*\{\\field/);
  });
});

describe('an embedded file that begins a line after a line break', () => {
  const part = { id: 'rIdC', path: 'word/rIdC.bin', type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) };
  it('is saved before that line\'s text', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}<w:altChunk r:id="rIdC"/>${P(T('After'))}`, [part]));
    const own = d.runs.find((r) => r.obj !== undefined)!;
    const xml = await docXml({ ...d, runs: [{ text: 'Before\n' }, own, { text: 'After\nLast' }], paras: [{}, { soft: true }, { soft: true }] });
    const at = ['Before', '<w:altChunk', 'After', 'Last'].map((s) => xml.indexOf(s));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // (and one in the middle of the line stays after it)
    const mid = await docXml({ ...d, runs: [{ text: 'Before\nAfter' }, own], paras: [{}, { soft: true }] });
    expect(mid.indexOf('<w:altChunk')).toBeGreaterThan(mid.indexOf('After'));
  });
});

describe('the distance of a paragraph\'s borders from its text in an .rtf file', () => {
  const words = (s: string) => [...s.matchAll(/\\(brdr[tblr])\\brdrs\\brdrw\d+\\brdrcf\d+\\brsp(\d+)/g)].map((m) => `${m[1]} ${m[2]}`);
  it('is kept', async () => {
    const d = rtf('{\\rtf1{\\colortbl;\\red0\\green0\\blue0;}\\pard\\brdrt\\brdrs\\brdrw10\\brdrcf1\\brsp200\\brdrl\\brdrs\\brdrw10\\brdrcf1\\brsp80 Text\\par\\pard End\\par}').doc;
    expect(words(latin(await writeRtf(d, rtfDeps)))).toEqual(['brdrt 200', 'brdrl 80']);
    // (in a Word file too, in points)
    expect(await docXml(d)).toMatch(/<w:top [^>]*w:space="10"/);
  });
  it('of all four at once too', async () => {
    const d = rtf('{\\rtf1{\\colortbl;\\red0\\green0\\blue0;}\\pard\\box\\brdrs\\brdrw10\\brdrcf1\\brsp120 Text\\par}').doc;
    expect(words(latin(await writeRtf(d, rtfDeps))).map((x) => x.split(' ')[1])).toEqual(['120', '120', '120', '120']);
  });
  it('is not said where it is the usual one, and never more than Word allows', async () => {
    const at = (n: number) => rtf(`{\\rtf1\\pard\\brdrt\\brdrs\\brdrw10\\brsp${n} Text\\par}`).doc.paras[0];
    expect(at(20).wpx).toBeUndefined();
    expect(at(99999).wpx).toContain('31');
    expect(at(-50).border).toBeTruthy();
  });
});

describe('a numbered list of an old .doc file whose items show only a word', () => {
  it('shows it', () => {
    const { doc: d } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part' }]));
    expect(listInfo(d.paras).map((x) => x.marker)).toEqual(['Part']);
  });
});

describe('an index of an .rtf file with page ranges in capital Roman numbers', () => {
  it('is an index here', () => {
    const { doc: d } = rtf('{\\rtf1 \\pard Text{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX}{\\fldrslt \\pard aspirin, 2, IV-VI\\par}}\\pard End\\par}');
    expect(objs(d, 'index')).toHaveLength(1);
  });
});

describe('columns in a text box with too much space between them', () => {
  const lay = (colGap: number, more: object = {}) => layoutText({ runs: [{ text: 'one two three four' }], paras: [{}], justify: 'left', wrap: 100, boxH: 24, cols: 2, colGap, ...more } as never, 10, (t, size) => [...t].length * size * 0.5);
  it('stay inside the box', () => {
    for (const l of lay(400).lines) expect(l.band![1]).toBeLessThanOrEqual(100.001);
    expect(lay(400).lines.at(-1)!.band![0]).toBeCloseTo(90);
    // (many narrow ones that fit keep the space they ask for)
    const many = lay(5, { cols: 16, boxH: 10 }).lines;
    expect(many[1].band![0] - many[0].band![1]).toBeCloseTo(5);
    // (one that fits is as it was)
    expect(lay(20).lines.at(-1)!.band).toEqual([60, 100]);
  });
});

describe('a video whose own still picture is damaged', () => {
  it('is saved with a plain one, and says so', async () => {
    const deck = new Deck(), on = new Doc(), notes: string[] = [];
    on.edit('Video', () => { on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 200, src: `data:image/bmp;base64,${btoa('no bitmap')}`, video: { src: `data:video/mp4;base64,${btoa('film')}`, start: 'click', once: true } } as never); });
    const file = await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: on, notes: '' }] } as DeckData, { async picture() { return null; }, async svgToPng() { throw new Error('no drawing here'); }, notes } as never);
    expect(Object.keys(unzipSync(file)).filter((n) => n.startsWith('ppt/media/')).map((n) => n.split('.').pop()).sort()).toEqual(['mp4', 'png']);
    expect(notes).toEqual([PICTURE_STANDIN_FLAT_NOTE]);
    expect((readPptx(file).slides[0].contents.shapes[0] as { video?: object }).video).toBeTruthy();
  });
});
