// @vitest-environment jsdom
//
// Word, RTF, PowerPoint and pasted text: leftovers of coordinators #2318. Files are built here: WordprocessingML as ECMA-376
// part 1 (5th edition), control words as Rich Text Format 1.9.1 describe them. (no source needed: the values are the test files' own text)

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
import { readPptx } from '../src/io/pptx-read';
import { writeOdt } from '../src/io/odt';
import { columnsOf } from '../src/document/document';
import { toggleLooks } from '../src/sheet/rich-text';
import { dataUrlBytes } from '../src/sheet/sheet-objects';
import { lookPatch } from '../src/document/find';
import { cleanPastedHtml } from '../src/ui/si-paste-html';
import { chunkText } from '../src/io/alt-chunk';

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

const dibOf = (bits = 24) => {
  // (a BITMAPINFOHEADER of one white point, as the clipboard holds one: MS-WMF 2.2.2.3)
  const dib = new Uint8Array(44), v = new DataView(dib.buffer);
  v.setUint32(0, 40, true); v.setInt32(4, 1, true); v.setInt32(8, 1, true); v.setUint16(12, 1, true); v.setUint16(14, bits, true);
  dib.fill(255, 40, 43);
  return dib;
};
const dibUrl = (b: Uint8Array) => `data:image/dib;base64,${btoa(String.fromCharCode(...b))}`;
const deckWith = (shape: object) => {
  const deck = new Deck(), on = new Doc();
  on.edit('Picture', () => { on.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 200, ...shape } as never); });
  return { size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: on, notes: '' }] } as DeckData;
};
const pptxDeps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } };

describe('A bookmark and a form field of one name', () => {
  const starts = (xml: string) => [...xml.matchAll(/<w:bookmarkStart w:id="\d+" w:name="([^"]*)"/g)].map((m) => m[1].toLowerCase());
  const form = (name: string) => ({ kind: 'form', type: 'text', name, value: '' }) as DocObject;
  it('in different paragraphs get names of their own, and links follow the bookmark', async () => {
    const xml = await docXml(doc([{ text: 'Here\n' }, { text: 'see', link: '#Yield' }, { text: '\n' }, { text: ONE, obj: 1 }], [{ marks: ['Yield'] }, {}, {}], { 1: form('yield') }));
    const names = starts(xml);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('yield');
    const mark = /<w:bookmarkStart w:id="\d+" w:name="([^"]*)"\/>(?:<[^>]*>)*Here/.exec(xml)![1];
    expect(mark.toLowerCase()).not.toBe('yield');
    expect(xml).toContain(`w:anchor="${mark}"`);
    expect(xml).toContain('<w:ffData><w:name w:val="yield"/>');
  });
  it('that has a name given on saving does not take a bookmark\'s', async () => {
    const names = starts(await docXml(doc([{ text: 'Here\n' }, { text: ONE, obj: 1 }], [{ marks: ['Text1'] }, {}], { 1: form('') })));
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
    expect(names).toContain('text1');
  });
  it('in a paragraph with an index are one, round the field', async () => {
    const names = starts(await docXml(doc([{ text: ONE, obj: 2 }, { text: 'Name ' }, { text: ONE, obj: 1 }], [{ marks: ['Yield', 'Mass'] }], { 1: form('Yield'), 2: { kind: 'index' } as DocObject })));
    expect(names.sort()).toEqual(['mass', 'yield']);
  });
  it('in a paragraph with text and lists between are one, whichever comes first', async () => {
    const index = { kind: 'index' } as DocObject;
    for (const runs of [
      [{ text: 'A ' }, { text: ONE, obj: 1 }, { text: ONE, obj: 2 }, { text: 'B ' }, { text: ONE, obj: 3 }],
      [{ text: 'A ' }, { text: ONE, obj: 2 }, { text: ONE, obj: 1 }, { text: ONE, obj: 3 }],
    ]) expect(starts(await docXml(doc(runs, [{ marks: ['Yield', 'Mass'] }], { 1: form('Yield'), 2: index, 3: form('Mass') }))).sort()).toEqual(['mass', 'yield']);
  });
  it('after a line break in its paragraph keep the name and the link, save after save', async () => {
    let d = doc([{ text: 'Name\n' }, { text: ONE, obj: 1 }, { text: '\n' }, { text: 'see', link: '#Text1' }], [{ marks: ['Text1'] }, { soft: true }, {}], { 1: form('Text1') });
    for (let i = 0; i < 3; i++) {
      const file = await writeDocx(d, deps), xml = strFromU8(unzipSync(file)['word/document.xml']);
      expect(starts(xml)).toEqual(['text1']);
      expect(xml).toContain('w:anchor="Text1"');
      d = (await readDocx(new Uint8Array(file))).doc;
    }
  });
  it('in a table, a header or a copy get names of their own', async () => {
    const all = async (d: DocText) => Object.entries(unzipSync(await writeDocx(d, deps))).filter(([n]) => /^word\/(document|header\d*)\.xml$/.test(n)).flatMap(([, b]) => starts(strFromU8(b)));
    const cell = { runs: [{ text: 'Cell' }], paras: [{ marks: ['Yield'] }] };
    const inCell = doc([{ text: ONE, obj: 2 }, { text: '\n' }, { text: ONE, obj: 1 }], [{}, {}], { 1: form('Yield'), 2: { kind: 'table', table: { cols: [100], rows: [[cell]] } as unknown as TableData } as DocObject });
    const inHeader: DocText = { ...doc([{ text: 'Here' }], [{ marks: ['Yield'] }], { 1: form('Yield') }), hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: ONE, obj: 1 }], paras: [{}] } } } as never };
    const copied = doc([{ text: ONE, obj: 1 }, { text: '\n' }, { text: ONE, obj: 2 }], [{}, { marks: ['Yield'] }], { 1: form('Yield'), 2: form('Yield') });
    for (const d of [inCell, inHeader, copied]) {
      const names = await all(d);
      expect(names).toHaveLength(2);
      expect(new Set(names).size).toBe(2);
      expect(names).toContain('yield');
    }
  });
});

describe('An RTF index with a separator of its own', () => {
  const index = (sep: string, entry: string, line: string) => objs(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${entry}}}\\par{\\field{\\*\\fldinst INDEX ${sep ? `\\\\e "${sep}"` : ''}}{\\fldrslt \\pard ${line}\\par}}\\pard End\\par}`).doc, 'index').length;
  it('that comes between the pages too is read as one', () => {
    for (const line of ['aspirin; 4; 5', 'aspirin; 4', 'aspirin; 4, 5', 'aspirin; iv; 12', 'aspirin; 4; 5; 6']) expect(index('; ', 'aspirin', line), line).toBe(1);
    for (const line of ['vitamin; C', 'aspirin; 4; tablets']) expect(index('; ', 'vitamin', line), line).toBe(0);
  });
  it('or ranges of Roman pages after a comma is read as one', () => {
    for (const line of ['aspirin, iv-vi', 'aspirin, iv-vi, 9', 'aspirin\\tab iv-vi']) expect(index('', 'aspirin', line), line).toBe(1);
    expect(index('', 'aspirin', 'aspirin, vi-tamin')).toBe(0);
  });
});

describe('A bitmap that no program can show', () => {
  const bad = dibUrl(dibOf(5)), good = dibUrl(dibOf());
  const d = (src: string) => doc([{ text: ONE, obj: 1 }], [{}], { 1: { kind: 'picture', src, w: 10, h: 10 } as DocObject });
  const media = (b: Uint8Array) => Object.keys(unzipSync(b)).filter((n) => /\.(bmp|dib)$/i.test(n)).length;
  it('is left out of Word, OpenDocument and PowerPoint files with a note, and a good one is not', async () => {
    for (const [src, n] of [[bad, 0], [good, 1]] as const) {
      for (const [kind, save] of [
        ['docx', (warn: (m: string) => void) => writeDocx(d(src), { ...deps, warn } as never)],
        ['odt', (warn: (m: string) => void) => writeOdt(d(src), { ...deps, warn } as never)],
        ['pptx', (warn: (m: string) => void) => { const notes: string[] = []; return writePptx(deckWith({ src }), { ...pptxDeps, notes } as never).then((b) => { notes.forEach(warn); return b; }); }],
      ] as const) {
        const said: string[] = [];
        expect(media(await save((m) => said.push(m))), kind).toBe(n);
        expect(said.length > 0, `${kind} ${n}: ${said.join()}`).toBe(!n);
      }
    }
  });
  it('is left out as a background, a fill and a spreadsheet\'s picture too', async () => {
    for (const [src, n] of [[bad, 0], [good, 1]] as const) {
      const fill = deckWith({ kind: 'geo', geo: 'rect', picFill: { src } }), back = deckWith({ kind: 'rect' });
      (back.slides[0] as { background?: object }).background = { kind: 'picture', src, px: { w: 1, h: 1 }, fit: 'stretch' };
      for (const deck of [fill, back]) {
        const notes: string[] = [];
        expect(media(await writePptx(deck, { ...pptxDeps, notes } as never))).toBe(n);
        expect(notes.length > 0, `${deck === fill ? 'fill' : 'background'} ${n}`).toBe(!n);
      }
      expect(!!dataUrlBytes(src)).toBe(!!n);
    }
  });
  it('but that is another kind of picture is kept', () => {
    // (the eight bytes every PNG begins with: W3C PNG specification, 5.2)
    expect(dataUrlBytes(`data:image/bmp;base64,${btoa('\x89PNG\r\n\x1a\n\0\0\0\rIHDR')}`)).not.toBeNull();
  });
});

describe('A bitmap without its file header on a slide', () => {
  it('keeps its background removal and sharpening', async () => {
    const file = await writePptx(deckWith({ src: dibUrl(dibOf()), fx: { bg: { tol: 0.2 }, sharpen: 0.3 } }), pptxDeps as never);
    const pic = readPptx(file).slides[0].contents.shapes[0] as { fx?: { bg?: object; sharpen?: number } };
    expect(pic.fx?.bg).toMatchObject({ tol: 0.2 });
    expect(pic.fx?.sharpen).toBe(0.3);
  });
});

const pasted = (html: string) => { const got = htmlToRich(html); return got ? rt.plainText(got.runs) : ''; };
describe('Pasted code whose last line is a tab', () => {
  it('keeps its line break', () => {
    expect(pasted('<pre>a\n<span>\t\n</span></pre>')).toBe('a\n\t');
    expect(pasted('<pre>a\n<span style="mso-tab-count:1">  </span></pre>')).toBe('a\n\t');
  });
});

describe('Text a page hides', () => {
  it('is not pasted', () => {
    expect(pasted('<p>Yield<span style="display:none"> secret</span> 92%</p>')).toBe('Yield 92%');
    expect(pasted('<p>a</p><p style="DISPLAY: none !important; mso-hide:all">b</p><p>c</p>')).toBe('a\nc');
    expect(pasted('<p>a<span style="display:inline">b</span></p>')).toBe('ab');
    expect(pasted('<p hidden>x</p><p>a<span style="mso-hide:all">b</span></p><div style="display:none"><p>y</p></div><p>c</p>')).toBe('a\nc');
    expect(pasted('<table><tr><td>1</td><td style="display:none">2</td><td>3</td></tr></table>')).toContain('2');
    expect(cleanPastedHtml('<p>a<span style="display:none">b</span></p>', true)).toBe('a');
    let deep = '<span style="display:none">no</span>yes';
    for (let i = 0; i < 400; i++) deep = `<span>${deep}</span>`;
    expect(pasted(`<p>${deep}</p>`)).toBe('yes');
  });
  it('is read from HTML a file holds', () => {
    expect(rt.plainText(htmlToRich('<p>a<span style="display:none">b</span></p>', { hidden: true } as never)!.runs)).toBe('ab');
    const chunk = chunkText(u8('<html><body><p>a<span style="display:none">b</span></p></body></html>'), () => newDocument(), () => {})!;
    expect(rt.plainText(chunk.runs).trim()).toBe('ab');
  });
});

describe('A line put on over text partly with a double one', () => {
  it('is one single line', () => {
    const runs: TextRun[] = [{ text: 'ab' }, { text: 'cd', underline: true, ukind: 'double', strike: true, dstrike: true } as TextRun];
    expect(rt.toggleStyle(runs, 0, 4, 'underline').some((r) => r.ukind)).toBe(false);
    expect(rt.toggleStyle(runs, 0, 4, 'underline').every((r) => r.underline)).toBe(true);
    expect(rt.toggleStyle(runs, 0, 4, 'strike').some((r) => r.dstrike)).toBe(false);
    expect(lookPatch({ underline: true } as never)).toHaveProperty('ukind', undefined);
    expect(toggleLooks([{}, { underline: true, ukind: 'double' }] as never, 0, 2, 'underline')).toEqual([{ underline: true }, { underline: true }]);
  });
});

describe('Page settings that leave the page no room', () => {
  it('put the header and the columns on the paper', () => {
    const page = rtf('{\\rtf1 \\paperw12240\\paperh15840\\headery30000\\footery30000 \\pard Text\\par}').doc.page;
    expect([page.header, page.footer]).toEqual([36, 36]);
    const near = rtf('{\\rtf1 \\paperw12240\\paperh15840\\headery2000 \\pard Text\\par}').doc.page;
    expect(near.header).toBe(100);
    const c = columnsOf({ ...newDocument().page, cols: 3, colGap: 900 }, 468);
    expect(c.w * 3 + c.gap * 2).toBeLessThanOrEqual(468.001);
    expect(columnsOf({ ...newDocument().page, cols: 2, colGap: 36 }, 468)).toEqual({ n: 2, gap: 36, w: 216 });
  });
});
