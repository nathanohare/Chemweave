// @vitest-environment jsdom
//
// Word, RTF and old .doc files and slides: the lows the outside review of the group before this one found
// (coordinators #2505). Files are built here: WordprocessingML as ECMA-376 part 1 (5th edition), control words as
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

describe('an index of an .rtf file whose capital page numbers stand among other pages', () => {
  const index = (text: string, shown: string) => objs(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${text}}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`).doc, 'index').length;
  it('is an index where a page that is no capital number stands between them with no space', () => {
    expect(index('aspirin', 'aspirin II,1, IV-VI')).toBe(1);
    expect(index('aspirin', 'aspirin II,1,IV-VI')).toBe(1);
  });
  it('is no index where the numbers after the entry are its own, written with a hyphen', () => {
    // (a mixed "IV-2" is no range of capital pages, so "II" before it is the entry's own numbering)
    expect(index('factor', 'factor II, IV-2')).toBe(0);
  });
});

describe('a label of a list of an old .doc file with hyphens of its own', () => {
  it('keeps a non-breaking hyphen and drops an optional one, as the text of the file does', () => {
    const { doc: d } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\u001eA' }]));
    expect(d.paras[0].scheme).toContain('Part\u2011A');
    const { doc: o } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\u001fA' }]));
    expect(o.paras[0].scheme).toContain('PartA');
  });
  it('has a delete character as a space, as the other control characters are', async () => {
    const { doc: d } = readDoc(makeDoc([{ text: 'Item\r', pap: sprm(0x460b, 1, 0) }], [], undefined, {}, [{ nfc: 0, words: 'Part\u007fA' }]));
    expect(d.paras[0].scheme).toContain('Part A');
    const text = latin(await writeRtf(d, rtfDeps));
    expect(text.includes('\u007f')).toBe(false);
  });
});

describe('a delete character in the text of a saved .rtf file', () => {
  it('is a space, as a control character of a damaged file is', async () => {
    const d: DocText = { ...newDocument(), runs: [{ text: 'A\u007fB' }], paras: [{}] };
    const text = latin(await writeRtf(d, rtfDeps));
    expect(text).toContain('A B');
    expect(text.includes('\u007f')).toBe(false);
  });
});

describe('a picture or a video of a slide whose file is damaged', () => {
  const deckOf = async (shape: object, notes: string[]) => {
    const deck = new Deck(), on = new Doc();
    on.edit('Draw', () => { on.addShape(shape as never); });
    const slides = [{ id: 1, layout: 'blank', doc: on, notes: '' }];
    const file = await writePptx({ size: deck.size, master: deck.master, slides, sections: [{ name: 'Section 1', count: 1 }] } as never as DeckData,
      { async picture() { return null; }, async svgToPng() { return new Uint8Array([137, 80, 78, 71]); }, notes } as never);
    return strFromU8(unzipSync(file)['ppt/slides/slide1.xml']);
  };
  it('leaves out a video whose size could not be read, and says so', async () => {
    const notes: string[] = [];
    const xml = await deckOf({ kind: 'picture', x1: 100, y1: 100, x2: Number.NaN, y2: 200, src: 'data:image/png;base64,iVBORw0KGgo=', name: 'Clip 2', video: { src: 'data:video/mp4;base64,AAAA' } }, notes);
    expect(xml).not.toContain('name="Clip 2"');
    expect(xml).not.toMatch(/NaN|Infinity/);
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });
  it('keeps a video whose poster is no data address, with a plain gray in its place', async () => {
    const notes: string[] = [];
    const xml = await deckOf({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src: 'https://example.invalid/poster.png', name: 'Clip 1', video: { src: 'data:video/mp4;base64,AAAA' } }, notes);
    expect(xml).toContain('name="Clip 1"');
    expect(notes).not.toContain(PICTURE_LOST_NOTE);
  });
});

describe('a list line of only an embedded file, with hidden marks and a page break', () => {
  it('keeps the mark that says it carries the item on, in a paragraph of its own after the break', async () => {
    const { d, own } = await embedded();
    const runs = [{ text: 'Item\n' }, own, { text: '\nEnd' }];
    const item = { list: 'bullet' } as ParaStyle;
    const line = { soft: true, list: 'bullet', cont: true, pageBreak: true, marks: ['here'] } as never as ParaStyle;
    const src = { ...d, runs, paras: [item, line, {}] };
    const xml = await docXml(src);
    // (the break is written as a paragraph 1 point high, which carries no numbering and no bookmark of its own,
    // so marks put in it are lost when the file is read back: they go in a paragraph after it instead)
    const cont = /<w:p>(?:(?!<\/w:p>)[\s\S])*_ChemCont[\s\S]*?<\/w:p>/.exec(xml)?.[0] ?? '';
    expect(cont).toContain('<w:numPr>');
    expect(cont).toContain('w:name="here"');
    expect(xml.indexOf('w:type="page"')).toBeGreaterThan(0);
    expect(xml.indexOf('w:type="page"')).toBeLessThan(xml.indexOf('_ChemCont'));
    const back = (await readDocx(await writeDocx(src, deps))).doc;
    expect(back.paras[1]).toMatchObject({ pageBreak: true, marks: ['here'] });
  });

  it('keeps them after a column break too, with the item they carry on', async () => {
    const { d, own } = await embedded();
    const runs = [{ text: 'Item\n' }, own, { text: '\nEnd' }];
    const item = { list: 'bullet' } as ParaStyle;
    const line = { soft: true, list: 'bullet', cont: true, colBreak: true, marks: ['here'] } as never as ParaStyle;
    const back = (await readDocx(await writeDocx({ ...d, runs, paras: [item, line, {}] }, deps))).doc;
    expect(back.paras[1]).toMatchObject({ colBreak: true, marks: ['here'] });
  });

  it('keeps the marks of a line whose paragraph has nothing of its own to write', async () => {
    const { d, own } = await embedded();
    const runs = [{ text: 'Before\n' }, own, { text: '\nEnd' }];
    const line = { soft: true, pageBreak: true, marks: ['here'] } as never as ParaStyle;
    const back = (await readDocx(await writeDocx({ ...d, runs, paras: [{}, line, {}] }, deps))).doc;
    expect(back.paras[1]).toMatchObject({ pageBreak: true, marks: ['here'] });
    // (and the line keeps its own look, not the one-point line of a paragraph written only for a break)
    expect(back.paras[1].lineRule).toBeUndefined();
  });
});

describe('a picture of a slide whose size could not be read', () => {
  it('is left out whether it is a drawing or a photograph', async () => {
    const notes: string[] = [];
    const deck = new Deck(), on = new Doc();
    const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')}`;
    on.edit('Draw', () => {
      on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: Number.NaN, y2: 175, src: svg, name: 'Part 1' } as never);
      on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: Number.POSITIVE_INFINITY, y2: 175, src: 'data:image/png;base64,iVBORw0KGgo=', name: 'Part 2' } as never);
    });
    const slides = [{ id: 1, layout: 'blank', doc: on, notes: '' }];
    const file = await writePptx({ size: deck.size, master: deck.master, slides, sections: [{ name: 'Section 1', count: 1 }] } as never as DeckData,
      { async picture() { return null; }, async svgToPng() { return new Uint8Array([137, 80, 78, 71]); }, notes } as never);
    const xml = strFromU8(unzipSync(file)['ppt/slides/slide1.xml']);
    expect(xml).not.toContain('name="Part 1"');
    expect(xml).not.toContain('name="Part 2"');
    expect(xml).not.toMatch(/NaN|Infinity/);
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });
});

describe('a picture of a slide whose box no length can be written for', () => {
  const deckOfDoc = async (on: Doc, notes: string[]): Promise<string> => {
    const deck = new Deck();
    const file = await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: on, notes: '' }], sections: [{ name: 'Section 1', count: 1 }] } as never as DeckData,
      { async picture() { return null; }, async svgToPng() { return new Uint8Array([137, 80, 78, 71]); }, notes } as never);
    return strFromU8(unzipSync(file)['ppt/slides/slide1.xml']);
  };

  it('is left out of the group it was in, which is drawn round what is left', async () => {
    const notes: string[] = [], on = new Doc(), g = { grp: 1, grpName: 'Mine' };
    on.edit('Draw', () => {
      on.addShape({ kind: 'box', x1: 100, y1: 100, x2: 200, y2: 175, name: 'Box 1', ...g } as never);
      on.addShape({ kind: 'box', x1: 220, y1: 100, x2: 300, y2: 175, name: 'Box 2', ...g } as never);
      on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: Number.NaN, y2: 175, src: 'data:image/png;base64,iVBORw0KGgo=', name: 'Part 1', ...g } as never);
    });
    const xml = await deckOfDoc(on, notes);
    expect(xml).not.toContain('name="Part 1"');
    expect(xml).not.toMatch(/NaN|Infinity/);
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });

  it('is left out when its size is a number too big for PowerPoint to hold', async () => {
    const notes: string[] = [], on = new Doc();
    on.edit('Draw', () => {
      on.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 1e307, y2: 1e307, src: 'data:image/png;base64,iVBORw0KGgo=', name: 'Part 2' } as never);
    });
    const xml = await deckOfDoc(on, notes);
    expect(xml).not.toContain('name="Part 2"');
    expect(xml).not.toMatch(/NaN|Infinity/);
    expect(notes).toEqual([PICTURE_LOST_NOTE]);
  });
});
