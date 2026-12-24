// @vitest-environment jsdom
//
// Mediums of coordinators #2362 and #2364: lists in embedded Word files, kept PowerPoint settings, sizes typed with commas,
// a heading above a long paragraph with footnotes, Clear All Formatting and Format Painter on part of a citation, Practice
// after a change of tab, 2D NMR headings, table cells copied with pictures, and an ee below 0 beside a dr. Files are built here:
// WordprocessingML and DrawingML as ECMA-376 part 1 (5th edition) describes them.
// (no source needed: every expected value is the test's own text, or worked out from the page's own size and the letters' fixed width)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import ts from 'typescript';
import { docMode } from './doc-mode-harness';
import { Doc, type Caption, type ParaStyle, type TextRun } from '../src/model';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { listMarkers } from '../src/text/paragraphs';
import { frameNow, runKept } from '../src/io/pptx-keep';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Deck } from '../src/deck/deck';
import { parseMarks, spotText } from '../src/design/plates';
import { clearFormatting } from '../src/richtext';
import { paintRuns } from '../src/format-painter';
import { nearHeading } from '../src/si/nmr-heading';
import { eeValue, sameEe } from '../src/si/ms-check';
import { parseValues } from '../src/si/ms-parse';
import { removeLink } from '../src/links';
import { leftOutNote } from '../src/text/html';

afterEach(() => { vi.restoreAllMocks(); });

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const u8 = (s: string) => new Uint8Array(strToU8(s));

describe('a list in a Word file embedded in another', () => {
  type Part = { id: string; path: string; type: string; data: string | Uint8Array };
  const file = (body: string, parts: Part[]) => {
    const files: Record<string, Uint8Array> = {
      '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="docx" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document"/></Types>'),
      '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
      'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map((p) => `<Relationship Id="${p.id}" Type="${REL}/${p.type}" Target="${p.path.replace('word/', '')}"/>`).join('')}</Relationships>`),
    };
    for (const p of parts) files[p.path] = typeof p.data === 'string' ? u8(p.data) : p.data;
    return new Uint8Array(zipSync(files));
  };
  const NUM = (nsid: string, fmt: string, text: string) => ({ id: 'rIdN', path: 'word/numbering.xml', type: 'numbering', data: `<?xml version="1.0"?><w:numbering ${NSS}><w:abstractNum w:abstractNumId="0"><w:nsid w:val="${nsid}"/><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>` });
  const LI = (text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const deps: DocxDeps = { async picture() { return null; } };
  const marks = (d: DocText) => listMarkers(d.paras ?? []).map((m) => (typeof m === 'string' ? m : (m as { text?: string } | null)?.text ?? ''));

  const chunk = (outer: Part, inner: Part) => file(`${LI('out one')}${LI('out two')}<w:altChunk r:id="rIdC"/>`, [outer, { id: 'rIdC', path: 'word/part.docx', type: 'aFChunk', data: file(LI('in one') + LI('in two'), [inner]) }]);

  it('keeps its own numbering through a save, not that of the outer file\'s list', async () => {
    const NUMBERS = NUM('0A1B2C3D', 'decimal', '%1.'), BULLETS = NUM('1A2B3C4D', 'bullet', '•');
    for (const [outer, inner, want] of [[BULLETS, NUMBERS, ['•', '•', '1.', '2.']], [NUMBERS, BULLETS, ['1.', '2.', '•', '•']], [NUMBERS, NUM('2A3B4C5D', 'decimal', '%1.'), ['1.', '2.', '1.', '2.']]] as const) {
      const { doc: d } = await readDocx(chunk(outer, inner));
      expect(marks(d).filter(Boolean)).toEqual(want);
      const saved = await writeDocx(d, deps);
      expect(marks((await readDocx(saved)).doc).filter(Boolean)).toEqual(want);
    }
  });
});

describe('PowerPoint settings kept in a changed file', () => {
  it('with a DOCTYPE or an entity in them are left out', () => {
    const kept = (k: object) => runKept({ text: 'x', pfx: JSON.stringify(k) } as TextRun);
    expect(kept({ end: '<a:rtl/>' })?.end).toBe('<a:rtl/>');
    expect(kept({ end: '<!DOCTYPE x><a:rtl/>' })?.end).toBeUndefined();
    expect(kept({ end: '<a:rtl/><a:rtl/>' })?.end).toBeUndefined();
    expect(kept({ end: '<!ENTITY y "z"><a:rtl/>' })?.end).toBeUndefined();
  });
  it('are written apart from the setting before them', async () => {
    const opts = { async picture() { return null; }, async svgToPng() { return null; } } as unknown as PptxOptions;
    const deck = Deck.blank(new Doc()), d = new Doc();
    d.edit('Text', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'Words', pfx: JSON.stringify({ a: 'noProof="1"' }) }] } as never); });
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts);
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']);
    expect(xml).toContain(' noProof="1"');
    expect(new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
  });
  it('in single quotes are not written twice when the text is aligned or put in columns', () => {
    const emu = (pt: number) => Math.round(pt * 12700);
    for (const settings of ["anchor='b' numCol='2' wrap='square'", 'anchor = "b" numCol ="2" wrap= "square"']) {
      const pbox = JSON.stringify({ xf: "<a:xfrm><a:off x='1270000' y='1270000'/><a:ext cx='2540000' cy='1270000'/></a:xfrm>", bp: `<a:bodyPr ${settings}/>`, ph: null, x: 100, y: 100, wrap: 200, boxH: 100, fit: null, dir: null, rot: null, cols: 2, colGap: null, d: 0, in: JSON.stringify([0, 0, 0, 0, 'b']) });
      const c = { id: 1, x: 110, y: 100, runs: [{ text: 'Words' }], wrap: 200, boxH: 100, cols: 3, inBox: { l: 0, t: 0, r: 0, b: 0, anchor: 'ctr', dy: 0 }, pbox } as unknown as Caption;
      const { bodyPr: bp, xfrm } = frameNow(c, emu)!;
      expect(xfrm).toContain(`x="${emu(110)}"`);
      expect(bp.match(/\banchor\s*=/g)).toHaveLength(1);
      expect(bp.match(/\bnumCol\s*=/g)).toHaveLength(1);
      expect(bp).toContain('anchor="ctr"');
      expect(bp).toContain('numCol="3"');
    }
  });
});

describe('gel sizes of a million and more', () => {
  const at = (text: string) => parseMarks(text, 'gel').map((m) => m.at);
  it('are read as one number', () => {
    expect(at('1,200,000')).toEqual([1200000]);
    expect(at('2,500,000')).toEqual([2500000]);
    expect(at('1,200,000, 500')).toEqual([1200000, 500]);
    expect(at('1,000,000')).toEqual([1000000]);
    expect(at('12,500,000')).toEqual([12500000]);
    expect(at('1,200,000, 48,500, 23,100')).toEqual([1200000, 48500, 23100]);
  });
  it('and a list stays a list', () => {
    expect(at('900,800,700')).toEqual([900, 800, 700]);
    expect(at('10,8,6')).toEqual([10, 8, 6]);
    expect(at('75,100, 250')).toEqual([75, 100, 250]);
    expect(at('3,000,2,000,1,000')).toEqual([3000, 2000, 1000]);
  });
  it('in the window\'s own boxes too', () => {
    expect(at(spotText([{ rf: '1,200,000' }, { rf: '500' }] as never, 'gel'))).toEqual([1200000, 500]);
  });
});

const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
/** A document 240 points wide between its margins, 300 high, with no space between paragraphs (`#5` in a text stands for object 5). */
function docOf(ps: [string, Partial<ParaStyle>?][], objects: Record<number, DocObject> = {}): DocText {
  const d = newDocument(), s = d.styles.Normal, look = runStyleOf(s), runs: TextRun[] = [];
  ps.forEach(([text], i) => {
    for (const part of text.split(/(#\d+)/)) if (part) runs.push(/^#\d+$/.test(part) ? { ...look, text: OBJECT_CHAR, obj: Number(part.slice(1)) } : { ...look, text: part });
    if (i < ps.length - 1) runs.push({ ...look, text: '\n' });
  });
  return { ...d, runs, paras: ps.map(([, extra]) => ({ ...paraFromStyle(s, {}), spaceBefore: 0, spaceAfter: 0, line: 1, ...extra })), objects, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50, header: 20, footer: 20 } };
}
const layout = (t: DocText): DocLayout => new DocLayouter({ measure: (t: string, size: number) => t.length * size * 0.5, drawingSize: () => ({ w: 200, h: 100 }) }).layout(t);

describe('a heading above a paragraph kept together whose footnotes take it past a page', () => {
  it('has lines of the paragraph under it', () => {
    const LINES = layout(docOf(Array.from({ length: 100 }, () => ['line']))).pages[0].end;
    for (const above of [2, LINES - 4, LINES - 1]) {
      const lay = layout(docOf([...Array.from({ length: above }, (): [string] => ['line']), ['Heading', { keepNext: true }], [`${words(60)}#1${words(30)}`, { keepLines: true }]], { 1: { kind: 'note', runs: [{ text: words(130) }] } as DocObject }));
      const page = lay.paraTops[above].page, next = lay.text.lines.findIndex((l) => l.para === above + 1);
      expect(lay.pages.findIndex((p) => next >= p.first && next < p.end), `${above} lines above`).toBe(page);
    }
  });
});

const CITED: TextRun[] = [{ text: 'See ' }, { text: '12,13', cite: 'a1', bold: true, color: '#ff0000' } as unknown as TextRun, { text: ' for more', bold: true }];
const pieces = (runs: TextRun[]) => runs.filter((r) => r.cite !== undefined);
describe('Clear All Formatting on part of a citation', () => {
  it('clears all of it, in one piece', () => {
    const got = pieces(clearFormatting(CITED, 4, 6));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ text: '12,13', cite: 'a1' });
    expect(got[0].bold).toBeFalsy();
  });
});
describe('Format Painter on part of a citation', () => {
  it('paints all of it, in one piece', () => {
    const got = pieces(paintRuns(CITED, 0, 6, { italic: true }));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ text: '12,13', cite: 'a1', italic: true });
  });
});

describe('Remove Link on part of a linked citation', () => {
  it('takes the link off all of it, in one piece', () => {
    const got = pieces(removeLink(CITED.map((r) => ({ ...r, link: 'https://example.com' })), 4, 6));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ text: '12,13', cite: 'a1' });
    expect(got[0].link).toBeUndefined();
  });
});

describe('the Practice card when another tab or slide is shown', () => {
  it('closes, and stays while the structure is changed', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n'), at = main.indexOf('function practiceResonance(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const doc = new Doc(), other = new Doc(), closed = vi.fn();
    doc.edit('build', () => { doc.addAtom(0, 0, 6); });
    const watch = new Function('doc', 'editor', 'canvasRoom', 'showPracticeCard', 'closeResonanceCard', `let resonanceWatch = null; ${js}; practiceResonance({ base: { atoms: new Map() }, picked: [] }); return () => resonanceWatch?.();`)(doc, { doc }, () => ({}), () => {}, closed) as () => void;
    watch();
    doc.edit('change', () => { doc.addAtom(20, 0, 6); });
    watch();
    expect(closed).not.toHaveBeenCalled();
    doc.swap(other);
    watch();
    expect(closed).toHaveBeenCalled();
  });
});

describe('text that starts "2d nmr ("', () => {
  it('is no deuterium heading, while d NMR and 2H NMR are', () => {
    for (const t of ['2d nmr (400 MHz', '2D NMR (CDCl3)', '2d-nmr: (', '**2D NMR (400 MHz)**', '*2D* NMR (400 MHz)', '# 2D NMR (400 MHz)', '## 2D NMR (400 MHz)', ' **2**D NMR (400 MHz)']) expect(nearHeading(t), t).toBeNull();
    expect(nearHeading('d NMR (61 MHz')?.nucleus).toBe('2H');
    expect(nearHeading('2h nmr (61 MHz')?.nucleus).toBe('2H');
    for (const t of ['²D NMR (61 MHz', '^{2}D NMR (61 MHz', '**^{2}D NMR** (61 MHz', '**²D NMR** (61 MHz']) expect(nearHeading(t)?.nucleus, t).toBe('2H');
    expect(nearHeading('2D{1H} NMR (61 MHz')?.nucleus).toBe('2H');
  });
});

describe('table cells copied with a picture in them', () => {
  it('say that the picture was left out, as copied text does', async () => {
    const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const objects = { 1: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [objectRun(2, {})] }, { runs: [{ text: 'b' }] }], [{ runs: [{ text: 'c' }] }, { runs: [{ text: 'd' }] }]] } }, 2: { kind: 'picture', data: PIC, mime: 'image/png', w: 20, h: 20 } } as never;
    const { dm, f } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects });
    const m = dm as unknown as { cellRange: unknown; copyBlock(f: unknown, b: object, data: object): void };
    const copied = (b: object) => {
      m.cellRange = { id: 1, ...b };
      const data: Record<string, string> = {};
      m.copyBlock(f, b, { setData: (k: string, v: string) => { data[k] = v; } });
      return leftOutNote(data['text/html']);
    };
    expect(copied({ r0: 0, c0: 0, r1: 0, c1: 1 })).toMatch(/picture/);
    expect(copied({ r0: 1, c0: 0, r1: 1, c1: 1 })).toBe('');
    dm.show(null);
  }, 60000);
});

describe('an ee below 0 beside a dr', () => {
  it.each(['10:1 dr, −94% ee', 'dr 10:1, -94% ee', 'ee −94%, 10:1 dr', '10:1 dr, ee = –94%', '−94% ee, 10:1 dr'])('is of the other enantiomer: %s', (t) => {
    expect(eeValue(t)?.[1]).toBe(-94);
    expect(sameEe(eeValue(t)!, eeValue('94% ee')!)).toBe(false);
  });
  it('is so in the manuscript\'s text too', () => {
    for (const t of ['92% yield, 10:1 dr, −94% ee', '92% yield, 10:1 dr, ee −94%', '−94% ee', '92% (−94% ee)', 'gave 3a in −94% ee', 'an enantiomeric excess of −94%']) expect(parseValues(t).ee, t).toBe('−94');
    expect(parseValues('<−94% ee').ee).toBe('<−94');
    expect(parseValues('92% (−94% ee)').yield).toBe('92');
    expect(parseValues('3a, ee−94%').ee).toBe('−94');
  });
  it('and with no dr beside it, whichever side the number is on', () => {
    for (const t of ['ee = −94%', 'ee −94%', 'ee−94%', '−94% ee', '−94']) expect(eeValue(t)?.[1], t).toBe(-94);
    for (const t of ['ee = 94%', '94% ee', '94', '92–94% ee', '97:3 er, 94% ee']) expect(eeValue(t)?.[1], t).toBe(94);
  });
  it.each(['10:1 dr, 94% ee (major), −50% ee (minor)', '94% ee –10:1 dr', '94% ee-10:1 dr', '94% ee−10:1 dr', '94% ee −20 °C, 10:1 dr', '10:1 dr, 92 –94% ee', '10:1 dr, 92–94% ee', '10:1 dr –94% ee', '−80% de, 10:1 dr, 94% ee',
    '10:1 dr, 94% ee', '10:1 dr – 94% ee', '94% ee – 10:1 dr', '94% ee, 10:1 dr'])('and a dash that only parts them is no minus: %s', (t) => {
    expect(eeValue(t)?.[1]).toBe(94);
  });
});
