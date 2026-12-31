// @vitest-environment jsdom
//
// Lows of the Document window and of Word, PowerPoint and RTF files. Every file here is built in the test itself (simulated,
// not made by Word or PowerPoint); the markup follows ECMA-376 Part 1 and RTF 1.9.1. No chemistry value is checked.
import { docMode, press } from './doc-mode-harness';
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, paraFromStyle, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { parseRev, revText } from '../src/document/revisions';
import { Deck } from '../src/deck/deck';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { Doc, type Shape, type TextRun } from '../src/model';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { layoutText } from '../src/text/layout';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const S1 = 'ppt/slides/slide1.xml', E = 12700;

// ---------------------------------------------------------------- the page

const measure = (t: string, size: number) => t.length * size * 0.5;
describe('Keep with Next before text that a picture keeps off the page', () => {
  it('does not move the heading to a page of its own', () => {
    const d = newDocument(), P = paraFromStyle(d.styles.Normal, {});
    const paras = [{}, { keepNext: true }, {}].map((p) => ({ ...P, spaceBefore: 0, spaceAfter: 0, line: 1, ...p }));
    const pic = { kind: 'picture', src: 'data:image/png;base64,', w: 100, h: 250, float: { wrap: 'topBottom', x: 0, y: 30 } } as unknown as DocObject;
    const runs: TextRun[] = [{ text: 'line\n' }, { text: OBJECT_CHAR, obj: 1 }, { text: 'Heading\n' }, { text: 'Text' }];
    const pages = (keep: boolean) => {
      const t: DocText = { ...d, runs, paras: keep ? paras : paras.map(({ keepNext: _k, ...p }) => p), objects: { 1: pic }, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50 } };
      return new DocLayouter({ measure, drawingSize: () => ({ w: 1, h: 1 }) }).layout(t).pages.length;
    };
    expect(pages(false)).toBe(2);
    expect(pages(true)).toBe(2);
  });
});

describe('a word longer than its line', () => {
  const lines = (text: string, wrap: number, m = measure) => { const l = layoutText({ runs: [{ text }], wrap, justify: 'left', boxes: true } as Parameters<typeof layoutText>[0], 10, m); return l.lines.map((x) => text.slice(x.start, x.end)); };
  it('is never cut inside an emoji with a skin tone or a flag', () => {
    // (a flag is two regional indicators: UAX #29, GB12)
    for (const [one, wrap] of [['👍🏽', 51], ['🇫🇷', 51], ['🇫🇷', 73]] as const) {
      const got = lines(one.repeat(20), wrap);
      expect(got.length).toBeGreaterThan(2);
      for (const l of got) expect(l.replaceAll(one, '')).toBe('');
    }
  });
  it('is measured no more for a tab elsewhere in its paragraph', () => {
    const cost = (n: number) => { let chars = 0; lines(`a\t${'x'.repeat(n)}`, 200, (t, size) => { chars += t.length; return measure(t, size); }); return chars; };
    expect(cost(32000) / cost(8000)).toBeLessThan(8);
  });
});

// ---------------------------------------------------------------- the Document window

type Priv = { startCell(id: number, r: number, c: number): boolean; cellRange: unknown; cellAnchor: unknown; panel: { update(): void }; updateRibbon(): void };
const cell = (text: string, more: object = {}) => ({ runs: [{ text }], paras: [more] });
const twoCells = (a: object, b: object) => ({ runs: [{ text: OBJECT_CHAR, obj: 2 }, { text: '\n' }], paras: [{}, {}], objects: { 2: { kind: 'table', table: { cols: [100, 100], rows: [[a, b]], head: 0 } } } }) as never;

describe('Copy of a heading with a word that is not bold', () => {
  it('keeps that word as it is with Keep Source Formatting', async () => {
    const N = newDocument().styles.Heading1;
    const { f, ta } = await docMode({ runs: [{ text: 'Alpha' }, { text: ' Beta', bold: true }], paras: [paraFromStyle(N, {})] });
    f.ed.select(0, f.ed.text.length);
    const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [] } });
    ta.dispatchEvent(e);
    const got = htmlToRich(set['text/html'], { keepFonts: true })!.runs.map((r) => [r.text, !!r.bold, r.size]);
    expect(got).toEqual([['Alpha', false, N.size], [' Beta', true, N.size]]);
  }, 60_000);
});

describe('the Side Panel with cells dragged across', () => {
  it('changes the paragraphs of every one of them, in one step', async () => {
    const { dm, f } = await docMode(twoCells(cell('A'), cell('B', { lineRule: 'exact', linePt: 20 })));
    const p = dm as never as Priv, rules = () => (f.t.objects[2] as never as { table: { rows: { paras: { linePt?: number }[] }[][] } }).table.rows[0].map((c) => !!c.paras?.[0]?.linePt);
    p.startCell(2, 0, 0);
    p.cellRange = { id: 2, r0: 0, c0: 0, r1: 0, c1: 1 };
    p.panel.update();
    const rule = document.querySelector<HTMLSelectElement>('#p-rule, [data-key="p-rule"] select, select[name="p-rule"]') ?? [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'exact'))!;
    rule.value = 'multiple';
    rule.dispatchEvent(new Event('change', { bubbles: true }));
    expect(rules()).toEqual([false, false]);
    dm.run('undo');
    expect(rules()).toEqual([false, true]);
    // (Home > Shading too)
    const shades = () => (f.t.objects[2] as never as { table: { rows: { paras?: { shade?: string }[] }[][] } }).table.rows[0].map((c) => c.paras?.[0]?.shade);
    p.startCell(2, 0, 0);
    p.cellRange = { id: 2, r0: 0, c0: 0, r1: 0, c1: 1 };
    dm.paragraphs.shade('#ffee00');
    expect(shades()).toEqual(['#ffee00', '#ffee00']);
  }, 60_000);
  it('shows their settings again after Escape', async () => {
    const { dm, ta } = await docMode(twoCells(cell('A'), cell('B', { align: 'center' })));
    const p = dm as never as Priv;
    p.startCell(2, 0, 0);
    p.cellRange = { id: 2, r0: 0, c0: 0, r1: 0, c1: 1 };
    const update = vi.spyOn(p.panel, 'update'), ribbon = vi.spyOn(p, 'updateRibbon');
    press(ta, 'Escape');
    expect(p.cellRange).toBeNull();
    expect(update).toHaveBeenCalled();
    expect(ribbon).toHaveBeenCalled();
  }, 60_000);
});

// ---------------------------------------------------------------- Word and RTF

describe('an equation put in by two people and deleted by two others', () => {
  it('keeps who did what to each of its parts', async () => {
    const by = (kind: string, author: string, id: number) => `<w:${kind} w:id="${id}" w:author="${author}" w:date="2026-01-05T10:00:00Z"/>`;
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
    const file = zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
      '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NS}><w:body><w:p><m:oMath><m:r><w:rPr>${by('ins', 'Ann', 1)}${by('del', 'Cat', 2)}</w:rPr><m:t>a</m:t></m:r><m:r><w:rPr>${by('ins', 'Bob', 3)}${by('del', 'Dan', 4)}</w:rPr><m:t>+</m:t></m:r></m:oMath></w:p><w:sectPr/></w:body></w:document>`),
    });
    const who = (xml: string) => [...xml.matchAll(/<w:(ins|del) [^>]*w:author="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`);
    const { doc } = await readDocx(file);
    const out = strFromU8(unzipSync(await writeDocx(doc, {} as never))['word/document.xml']);
    expect(who(out)).toEqual(['ins Ann', 'del Cat', 'ins Bob', 'del Dan']);
  });
});

describe('RTF', () => {
  const HEX = [...PNG].map((b) => b.toString(16).padStart(2, '0')).join('');
  it('does not mark a table deleted that holds a picture that is not', () => {
    const table = (what: string) => readRtf(strToU8(`{\\rtf1\\ansi{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Before {\\deleted\\revauthdel1 gone}\\par\\trowd\\cellx3000\\pard\\intbl ${what}\\cell\\deleted\\revauthdel1\\row\\pard\\plain After\\par}`)).doc;
    const mark = (d: DocText) => parseRev(d.runs.find((r) => r.obj !== undefined && d.objects[r.obj]?.kind === 'table')?.rev)?.kind;
    expect(mark(table(`{\\plain{\\pict\\pngblip\\picw40\\pich30\\picwgoal600\\pichgoal450 ${HEX}}}`))).toBeUndefined();
    expect(mark(table('{\\plain\\chftn{\\footnote\\pard\\plain\\chftn  A note}}'))).toBeUndefined();
    expect(mark(table('{\\deleted\\revauthdel1 text}'))).toBe('del');
  });
  it('keeps a whole table deleted or put in when it holds a picture or a footnote', async () => {
    const d = newDocument();
    for (const kind of ['del', 'ins'] as const) {
      const rev = revText({ kind, author: 'Researcher', date: '2026-01-05T10:00:00Z' });
      const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
      const objects: Record<number, DocObject> = {
        2: { kind: 'picture', src, w: 30, h: 22 },
        3: { kind: 'note', runs: [{ text: 'A note' }] },
        4: { kind: 'table', table: { cols: [90, 90], rows: [[{ runs: [{ text: 'Yield ' }, { text: OBJECT_CHAR, obj: 2 }] }, { runs: [{ text: 'Note' }, { text: OBJECT_CHAR, obj: 3 }] }]], head: 0, lines: 'grid' } },
        5: { kind: 'table', table: { cols: [90], rows: [[{ runs: [{ text: OBJECT_CHAR, obj: 2 }] }]], head: 0, lines: 'grid' } },
      };
      for (const id of [4, 5]) {
        const file = await writeRtf({ ...d, runs: [{ text: 'Before\n' }, { text: OBJECT_CHAR, obj: id, rev }, { text: '\nAfter' }], objects });
        const back = readRtf(file).doc;
        const at = back.runs.find((r) => r.obj !== undefined && back.objects[r.obj]?.kind === 'table');
        expect(parseRev(at?.rev)?.kind, `${kind} ${id}`).toBe(kind);
        const note = Object.values(back.objects).find((o) => o.kind === 'note');
        if (id === 4) expect(note?.kind === 'note' && note.runs.map((r) => [r.text, r.rev])).toEqual([['A note', undefined]]);
      }
    }
  });
  it('holds a picture shown at many sizes once while it makes its smaller copies', async () => {
    const big = new Uint8Array(60_000);
    big.set(PNG);
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...big))}`, n = 12;
    const d = newDocument(), held = new Set<unknown>(), had = Map.prototype.set;
    const objects = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { kind: 'picture', src, w: 40 + i, h: 30 } as DocObject]));
    const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, k: unknown, v: unknown) {
      if (v && typeof v === 'object' && 'of' in v && 'small' in v) held.add((v as { of: unknown }).of);
      return had.call(this, k, v);
    });
    let made = 0;
    try { await writeRtf({ ...d, runs: Array.from({ length: n }, (_, i) => ({ text: OBJECT_CHAR, obj: i + 1 })), objects }, { room: { again: 0, all: 1e9 }, svgToPng: async () => { made++; return PNG; } }); } finally { spy.mockRestore(); }
    expect(made).toBe(n - 1);
    expect(held.size).toBe(1);
  });
});

// ---------------------------------------------------------------- PowerPoint

const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
async function saved(make: (d: Doc) => void): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as unknown as DeckData, opts);
}
const opened = (b: Uint8Array): Doc => { const got = readPptx(b), d = new Doc(); d.restoreContents(got.slides[0].contents); return d; };
const slideOf = (b: Uint8Array) => strFromU8(unzipSync(b)[S1]);
const edited = (b: Uint8Array, change: (x: string) => string) => { const files = unzipSync(b), was = strFromU8(files[S1]), now = change(was); expect(now).not.toBe(was); return zipSync({ ...files, [S1]: strToU8(now) }); };
const box = (x: number, y: number, more: Partial<Shape> = {}): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: y, x2: x + 40, y2: y + 30, ...more });

describe('groups whose things are apart in the stacking order', () => {
  /** `n` groups of three, a loose rectangle after each one's first; `over`: it covers that first and is covered by the third, so the group can't be put together. */
  const make = (n: number, over = (_i: number) => false) => (d: Doc) => {
    for (let i = 0; i < n; i++) {
      const y = 60 * i, g = { grp: i + 1 };
      d.addShape(box(0, y, g));
      d.addShape(over(i) ? box(10, y) : box(400, y));
      d.addShape(box(100, y, g));
      d.addShape(box(over(i) ? 20 : 200, y, g));
    }
  };
  it('are each one group in PowerPoint, but for one that has something in between', async () => {
    const count = (b: Uint8Array) => slideOf(b).split('<p:grpSp>').length - 1;
    expect(count(await saved(make(6)))).toBe(6);
    const mixed = opened(await saved(make(6, (i) => i === 2)));
    expect(new Set([...mixed.shapes.values()].flatMap((s) => (s.grp === undefined ? [] : [s.grp]))).size).toBe(6);
  });
  it('keep what lies on the shadow of a text of theirs above it', async () => {
    const shadow = JSON.stringify({ fx: `<a:effectLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:outerShdw dist="${200 * E}" dir="0"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst>`, sh: 1 });
    const b = await saved((d) => {
      d.addShape(box(50, 85, { stack: 1, grp: 1, text: { runs: [{ text: 'Text', shadow: true, pfx: shadow }] } }));
      d.addShape(box(240, 85, { stack: 2, filled: true, color: '#00ff00' }));
      d.addShape(box(500, 300, { stack: 3, grp: 1 }));
    });
    const x = slideOf(b);
    expect(x).toContain(`dist="${200 * E}"`);
    expect(x.indexOf('>Text<')).toBeLessThan(x.search(/00ff00/i));
    // (it covers nothing but the shadow: it goes after the group)
    expect(x.indexOf('</p:grpSp>')).toBeLessThan(x.search(/00ff00/i));
  });
  it('leave a molecule alone in no group when the rest of its group is deleted', async () => {
    const b = await saved((d) => {
      const a = d.addAtom(100, 100, 6, { stack: 1, grp: 1 }), c = d.addAtom(114, 100, 6, { stack: 1, grp: 1 });
      d.addBond(a.id, c.id, 1);
      d.addShape(box(95, 90, { stack: 2, filled: true, color: '#00ff00' }));
      d.addShape(box(97, 92, { stack: 3, grp: 1, filled: true, color: '#ff0000' }));
    });
    const gone = edited(b, (x) => x.replace(/<p:sp>(?:(?!<\/p:sp>).)*ff0000(?:(?!<\/p:sp>).)*<\/p:sp>/is, ''));
    expect([...opened(gone).atoms.values()].map((a) => a.grp)).toEqual([undefined, undefined]);
  });
});

describe('a picture in PowerPoint', () => {
  const src = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const pic = (w: number): Omit<Shape, 'id'> => ({ kind: 'picture', src, x1: 50, y1: 50, x2: 50 + w, y2: 100 }) as Omit<Shape, 'id'>;
  it('too large for a slide’s lengths is left out, not written with a length PowerPoint can’t read', async () => {
    // (ST_PositiveCoordinate ends at 27273042316900 EMU: ECMA-376 Part 1, 20.1.10.42)
    const x = slideOf(await saved((d) => { d.addShape(pic(1e10)); }));
    expect([...x.matchAll(/c[xy]="([^"]+)"/g)].every((m) => Number(m[1]) <= 27273042316900)).toBe(true);
  });
  it('has no border where its line is wholly see-through', async () => {
    const b = await saved((d) => { d.addShape(pic(60)); });
    const clr = '<a:srgbClr val="0000FF"><a:alpha val="0"/></a:srgbClr>';
    const look = (ln: string) => [...opened(edited(b, (x) => x.replace(/(<p:pic>(?:(?!<\/p:pic>).)*)<\/p:spPr>/s, (_m, a: string) => `${a.replace(/<a:ln\b.*?(?:<\/a:ln>|\/>)/s, '')}<a:ln w="${E}">${ln}</a:ln></p:spPr>`))).shapes.values()][0].look?.lineColor;
    expect(look(`<a:solidFill>${clr}</a:solidFill>`)).toBeUndefined();
    expect(look(`<a:gradFill><a:gsLst><a:gs pos="0">${clr}</a:gs><a:gs pos="100000">${clr}</a:gs></a:gsLst></a:gradFill>`)).toBeUndefined();
    expect(look('<a:solidFill><a:srgbClr val="0000FF"/></a:solidFill>')?.toLowerCase()).toBe('#0000ff');
  });
});

// ---------------------------------------------------------------- the picture of a workbook

describe('a formula in the picture of an embedded workbook', () => {
  it('has its lowered numbers whole above the cell’s bottom', () => {
    const wb = new Workbook();
    wb.sheet.setInput(0, 0, 'H2O');
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { size: 36, chem: true });
    wb.sheet.colWidths.set(0, 200);
    wb.sheet.rowHeights.set(0, 100);
    const svg = new TextDecoder().decode(fromDataUrl(cellsPicture(wb)!.src).bytes);
    const base = Number(/<text x="[\d.]+" y="([\d.]+)"/.exec(svg)![1]), down = Number(/ dy="([\d.]+)"/.exec(svg)![1]);
    expect(down).toBeGreaterThan(5);
    expect(base + down).toBeLessThan(100);
  });
});
