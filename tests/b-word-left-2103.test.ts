// @vitest-environment jsdom
//
// Word and RTF files and pasted code: leftovers of 24 December 2026. Files are built here: WordprocessingML as
// ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1 describe them. (no source needed: the values are the
// test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { htmlToRich } from '../src/text/html';
import * as rt from '../src/richtext';
import { Doc, type ParaStyle, type TableData, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type DeckData } from '../src/io/pptx-write';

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
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });

const ONE = String.fromCharCode(0xfffc);

describe('Pasted code whose last tag holds only spaces or nothing', () => {
  const text = (html: string) => rt.plainText(htmlToRich(html)!.runs);
  it('keeps the line break before spaces that are text, and no empty line for tags that show nothing', () => {
    expect(text('<pre><span>a\n</span><span>\t</span></pre>')).toBe('a\n\t');
    expect(text('<pre>a\n<span><i></i><b></b></span></pre>')).toBe('a');
    expect(text('<pre>a\n<style>b { color: red }</style></pre>')).toBe('a');
    // (spaces at the end, an empty paragraph of Word's)
    for (const end of ['<span> </span>', '<o:p>&nbsp;</o:p>', '<span style="white-space:normal">\t</span>']) expect(text(`<pre><span>a\n</span>${end}</pre>`), end).toBe('a');
    const start = performance.now();
    htmlToRich(`<pre>${`<span>${'<b></b>'.repeat(48)}\n</span>`.repeat(2000)}</pre>`);
    htmlToRich(`<pre style="${'a:b;'.repeat(50000)}">${'<span>x\n</span>'.repeat(500)}</pre>`);
    expect(performance.now() - start).toBeLessThan(15000);
    expect(text('<div><span style="white-space:pre">a\n</span>\n  </div>')).toBe('a');
  }, 30000);
});

describe('A Windows bitmap without its file header', () => {
  // (a BITMAPINFOHEADER of one white point at 24 bits, as the clipboard holds one: MS-WMF 2.2.2.3)
  const dib = new Uint8Array(44);
  new DataView(dib.buffer).setUint32(0, 40, true);
  [[4, 1], [8, 1]].forEach(([at, v]) => new DataView(dib.buffer).setInt32(at, v, true));
  new DataView(dib.buffer).setUint16(12, 1, true);
  new DataView(dib.buffer).setUint16(14, 24, true);
  dib.fill(255, 40, 43);
  const d = doc([{ text: ONE, obj: 1 }], [{}], { 1: { kind: 'picture', src: `data:image/dib;base64,${btoa(String.fromCharCode(...dib))}`, w: 10, h: 10 } as DocObject });
  const isBmp = (b: Uint8Array | undefined) => !!b && b[0] === 0x42 && b[1] === 0x4d && b.length === dib.length + 14;
  it('gets one in a presentation', async () => {
    const deck = new Deck(), on = new Doc();
    on.edit('Picture', () => { on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 200, src: (d.objects[1] as { src: string }).src } as never); });
    const files = unzipSync(await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: on, notes: '' }] } as DeckData, { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } }));
    expect(isBmp(Object.entries(files).find(([n]) => n.startsWith('ppt/media/'))?.[1])).toBe(true);
  });
  it('gets one in a Word file, and is kept in an RTF file', async () => {
    const files = unzipSync(await writeDocx(d, deps));
    expect(isBmp(Object.entries(files).find(([n]) => n.startsWith('word/media/'))?.[1])).toBe(true);
    let given: Uint8Array | undefined;
    const said: string[] = [];
    const out = latin(await writeRtf(d, { ...deps, warn: (m: string) => said.push(m), pictureToPng: async (b: Uint8Array) => { given = b; return isBmp(b) ? Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) : null; } } as never));
    expect(isBmp(given)).toBe(true);
    expect(out).toContain('\\pngblip');
    expect(said).toEqual([]);
  });
});

describe('A paragraph\'s bookmark named as a form field in its text box', () => {
  it('is written once, round the field', async () => {
    const box = { kind: 'textbox', w: 100, h: 50, runs: [{ text: ONE, obj: 2 }], paras: [{}] } as unknown as DocObject;
    const xml = await docXml(doc([{ text: `Text${ONE}`.slice(0, 4) }, { text: ONE, obj: 1 }], [{ marks: ['Yield', 'Mass'] }], { 1: box, 2: { kind: 'form', type: 'text', name: 'yield', value: '' } as DocObject }));
    const names = [...new Set([...xml.matchAll(/<w:bookmarkStart w:id="(\d+)" w:name="([^"]*)"/g)].map((m) => `${m[1]} ${m[2].toLowerCase()}`))].map((x) => x.split(' ')[1]);
    expect(names.sort()).toEqual(['mass', 'yield']);
    // (a note is written without its form fields, so the paragraph keeps the bookmark)
    const note = await docXml(doc([{ text: 'Text' }, { text: ONE, obj: 1 }], [{ marks: ['Yield'] }], { 1: { kind: 'note', runs: [{ text: ONE, obj: 2 }], paras: [{}] } as unknown as DocObject, 2: { kind: 'form', type: 'text', name: 'yield', value: '' } as DocObject }));
    expect(note).toContain('w:name="Yield"');
  });
});

describe('An RTF index with a space before its page numbers', () => {
  const index = (entry: string, line: string) => objs(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${entry}}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${line}\\par}}\\pard End\\par}`).doc, 'index').length;
  it('is found with pages of several kinds, and an entry that ends in a number', () => {
    for (const [entry, line] of [['compound 1', 'compound 1 2, 5'], ['aspirin', 'aspirin iv, 5'], ['aspirin', 'aspirin 4, S3'], ['aspirin', 'aspirin 4, IV'], ['aspirin', 'aspirin 4, passim'], ['aspirin', 'aspirin 1, 3 '], ['aspirin', 'aspirin iv-vi, 9'], ['aspirin', 'aspirin xl'], ['aspirin', 'aspirin 4, 5,']]) expect(index(entry, line), line).toBe(1);
  });
  it('is kept as text where a line can be another entry', () => {
    for (const line of ['vitamin C', 'vitamin D', 'vitamin C, 4', 'vitamin B12, 4', 'vitamin B12', 'vitamin 1 2']) expect(index('vitamin', line), line).toBe(0);
    expect(index('factor', 'factor VIII')).toBe(0);
  });
});

describe('Styles kept from a Word file that name styles not in it', () => {
  it('are written without them', async () => {
    const st = (type: string, id: string, more = '') => `<w:style w:type="${type}" w:customStyle="1" w:styleId="${id}"><w:name w:val="${id}"/>${more}</w:style>`;
    const on = (what: string, id: string) => `<w:${what} w:val="${id}"/>`;
    const styles = `<?xml version="1.0"?><w:styles ${NSS}>${st('character', 'Same')}${st('paragraph', 'Same')}${st('character', 'Mark', on('basedOn', 'Mark') + on('link', 'Same'))}${st('table', 'Grid', on('basedOn', 'Gone'))}${st('paragraph', 'Body', on('basedOn', 'Gone') + on('next', 'Gone') + on('link', 'Gone'))}${st('paragraph', 'Good', on('basedOn', 'Body') + on('next', 'Good') + on('link', 'GoodChar'))}${st('character', 'GoodChar', on('link', 'Good'))}${st('paragraph', 'One', on('basedOn', 'Two'))}${st('paragraph', 'Two', on('basedOn', 'Three'))}${st('paragraph', 'Three', on('basedOn', 'One'))}</w:styles>`;
    const { doc: d } = await readDocx(wordFile(P(T('Text')), [{ id: 'rIdS', path: 'word/styles.xml', type: 'styles', data: styles }]));
    const xml = strFromU8(unzipSync(await writeDocx(d, deps))['word/styles.xml']);
    const of = (id: string) => [...xml.slice(xml.indexOf(`w:styleId="${id}"`)).split('</w:style>')[0].matchAll(/<w:(basedOn|next|link) w:val="([^"]*)"/g)].map((m) => `${m[1]} ${m[2]}`);
    // (three based on each other in a ring: one link is left out)
    expect([...of('One'), ...of('Two'), ...of('Three')]).toHaveLength(2);
    expect({ Mark: of('Mark'), Grid: of('Grid'), Body: of('Body'), Good: of('Good'), GoodChar: of('GoodChar') }).toEqual({
      Mark: ['basedOn DefaultParagraphFont'], Grid: ['basedOn TableNormal'], Body: [], Good: ['basedOn Body', 'next Good', 'link GoodChar'], GoodChar: ['link Good'],
    });
  });
});

describe('A note\'s own mark', () => {
  const note = async (runs: string) => {
    const notes = `<?xml version="1.0"?><w:footnotes ${NSS}><w:footnote w:id="2">${P(runs)}</w:footnote></w:footnotes>`;
    const { doc: d } = await readDocx(wordFile(P(T('Yield') + '<w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>corresponding</w:t></w:r>'), [{ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: notes }]));
    return objs(d, 'note').map((n) => rt.plainText(n.runs)).join();
  };
  it('is not taken off the start of a longer word in two pieces', async () => {
    expect(await note('<w:r><w:t>corresponding</w:t><w:t>ly</w:t></w:r>')).toBe('correspondingly');
    expect(await note(T('corresponding') + T('author'))).toBe('author');
  });
});
