// @vitest-environment jsdom
//
// Leftovers of earlier fixes in documents, pictures, charts and spreadsheets. Every file is built here.
// (no source needed: what files hold and what is shown; element names from ECMA-376 part 1, 17.16.5.68, 20.1 and 21.2)
import { docMode } from './doc-mode-harness';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync, zlibSync } from 'fflate';
import { BOX_PAD, changeCharStyle, changeStyle, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { boxTextTop, movedLayout } from '../src/document/doc-layout';
import { parseToc, tocIsPart } from '../src/document/toc';
import { snapshot, transform } from '../src/editor/arrange';
import { plainMeasure } from '../src/chem/reaction';
import { arialWidth } from '../src/text-metrics';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { Doc, type TextRun } from '../src/model';
import { crc32, pngChunk } from '../src/render/image-header';
import { uprightPicture } from '../src/render/upright';
import { chartFromRange } from '../src/sheet/chart';
import { CellError } from '../src/sheet/values';
import { Workbook } from '../src/sheet/workbook';

vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  return { ...real, loadSpeller: async () => new real.Speller({ english: 'the\nword\nyield', chemistry: '', lab: '' }) };
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const SLOW = 60_000;
const settle = () => new Promise((r) => setTimeout(r, 0));
const plain = (runs: readonly TextRun[]) => runs.map((r) => r.text).join('');
interface View { scroller: HTMLDivElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number }; overlay(): Record<string, unknown> }
async function open(t: Partial<DocText>) {
  const got = await docMode(t, { flash: () => {} }), v = (got.dm as unknown as { view: View }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = () => {};
  v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  const mouse = (kind: string, x: number, y: number) => { const s = v.toScreen(x, y); v.scroller.dispatchEvent(new MouseEvent(kind, { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true })); };
  return { ...got, v, mouse };
}

describe('a structure rotated', () => {
  it('takes the atom numbers and stereo labels with a place of their own round with it', () => {
    const d = new Doc();
    let a = 0, c = 0;
    d.edit('Draw', () => {
      a = d.addAtom(0, 0).id;
      c = d.addBond(a, d.addAtom(14.4, 0).id, 2).id;
      d.updateAtom(a, { atomNumber: '1', showNumber: true, numberLabel: { dx: -3, dy: -10, size: 7 }, stereoLabel: { text: '(R)', dx: 4, dy: 12, size: 7, manual: true } });
      d.updateBond(c, { stereoLabel: { text: '(E)', dx: -5, dy: -6, size: 7, manual: true } });
    });
    const middle = (l: { dx: number; dy: number; size: number }, text: string) => [l.dx + arialWidth(text, l.size) / 2, l.dy - 0.358 * l.size];
    const now = () => [middle(d.atoms.get(a)!.numberLabel!, '1'), middle(d.atoms.get(a)!.stereoLabel!, '(R)'), middle(d.bonds.get(c)!.stereoLabel!, '(E)')];
    const was = now(), all = { atoms: new Set(d.atoms.keys()), bonds: new Set(d.bonds.keys()), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    d.edit('Rotate', () => transform(d, snapshot(d, all, plainMeasure(d)), (p) => ({ x: 14.4 - p.x, y: -p.y }), false));
    now().forEach(([x, y], i) => { expect(x).toBeCloseTo(-was[i][0], 6); expect(y).toBeCloseTo(-was[i][1], 6); });
    // (a quarter turn: x to the right goes down)
    d.edit('Rotate', () => transform(d, snapshot(d, all, plainMeasure(d)), (p) => ({ x: -p.y, y: p.x }), false));
    now().forEach(([x, y], i) => { expect(x).toBeCloseTo(was[i][1], 6); expect(y).toBeCloseTo(-was[i][0], 6); });
  });
});

describe('the left border of a table', () => {
  it('can be dragged out into the margin, as far as the page’s edge', async () => {
    const cell = (text: string) => ({ runs: [{ text }] });
    const { f, mouse } = await open({ runs: [{ text: 'the word\n' }, objectRun(1, {}), { text: '\nthe yield' }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table: { cols: [100, 100], rows: [[cell('a'), cell('b')]], head: 0, lines: 'grid' } } as DocObject } });
    const drag = (dx: number) => {
      const tb = f.layout().tables.get(1)!, x = tb.rows[0].x + tb.xs[0], y = tb.rows[0].y + tb.hs[0] / 2;
      mouse('pointerdown', x, y); mouse('pointermove', x + dx / 2, y); mouse('pointermove', x + dx, y); mouse('pointerup', x + dx, y);
      const t = (f.t.objects[1] as { table: { cols: number[]; indent?: number } }).table;
      return [t.cols, t.indent];
    };
    expect(drag(-20)).toEqual([[120, 100], -20]);
    expect(drag(20)).toEqual([[100, 100], undefined]);
    const left = f.layout().pages[0].setup.left;
    expect(drag(-500)).toEqual([[100 + left, 100], -left]);
    // (in the second of two columns, no farther than its column)
    const page = { ...newDocument().page, cols: 2 as const };
    const two = await open({ page, runs: [{ text: 'the word\n' }, objectRun(1, {}), { text: '\nthe yield' }], paras: [{}, { colBreak: true } as never, {}], objects: { 1: { kind: 'table', table: { cols: [60, 60], rows: [[cell('a'), cell('b')]], head: 0, lines: 'grid' } } as DocObject } });
    const tb = two.f.layout().tables.get(1)!, x = tb.rows[0].x + tb.xs[0], y = tb.rows[0].y + tb.hs[0] / 2;
    expect(x).toBeGreaterThan(300);
    for (const [kind, to] of [['pointerdown', x], ['pointermove', x - 60], ['pointermove', x - 200], ['pointerup', x - 200]] as const) two.mouse(kind, to, y);
    expect((two.f.t.objects[1] as { table: { cols: number[] } }).table.cols).toEqual([60, 60]);
  }, SLOW);
});

describe('a Table of Figures field', () => {
  it('is one with its label right after \\c, or with a stray quotation mark at its end', () => {
    expect(['TOC \\h \\z \\c"Figure"', 'TOC \\h \\c "Figure" "'].map((t) => parseToc(t))).toEqual([{ kind: 'tof', name: 'Figure' }, { kind: 'tof', name: 'Figure' }]);
    expect([tocIsPart('TOC \\c"Figure" \\b"Chap"'), parseToc('TOC \\c"Figure" \\b"Chap"')]).toEqual([true, { kind: 'tof', name: 'Figure' }]);
    expect(parseToc('TOC \\o "1-3" \\h')).toEqual({ kind: 'toc', levels: 3 });
  });
});

describe('an animated PNG shown turned', () => {
  it('leaves out a resolution whose checksum is wrong', async () => {
    const word = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
    const chunk = (name: string, data: ArrayLike<number>, off = 0): number[] => { const inner = [...Array.from(name, (c) => c.charCodeAt(0)), ...Array.from(data)]; return [...word(inner.length - 4), ...inner, ...word((crc32(new Uint8Array(inner)) ^ off) >>> 0)]; };
    // (one frame of gray, 2 by 1, shown a quarter turn round: Exif 2.32, 4.6.4 A, orientation 6)
    const moving = (off: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...chunk('IHDR', [...word(2), ...word(1), 8, 0, 0, 0, 0]), ...chunk('acTL', [...word(1), ...word(0)]), ...chunk('pHYs', [...word(11811), ...word(5906), 1], off),
      ...chunk('eXIf', [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]),
      ...chunk('fcTL', [...word(0), ...word(2), ...word(1), ...word(0), ...word(0), 0, 1, 0, 10, 0, 0]), ...chunk('IDAT', zlibSync(new Uint8Array([0, 1, 2]))), ...chunk('IEND', [])]);
    const has = async (off: number) => { const got = await uprightPicture({ mime: 'image/png', bytes: moving(off) }); return [!!pngChunk(got.bytes, 'acTL'), !!pngChunk(got.bytes, 'pHYs')]; };
    expect([await has(0), await has(1)]).toEqual([[true, true], [true, false]]);
  });
});

describe('a style', () => {
  it('gives its new font to text that names the old one in other capitals', () => {
    const t = { ...newDocument(), charStyles: { Code: { id: 'Code', name: 'Code', font: 'Courier New' } }, runs: [{ text: 'a', cstyle: 'Code', font: 'courier new' }, { text: 'b', cstyle: 'Code', font: 'Georgia' }], paras: [{}] } as unknown as DocText;
    expect(changeCharStyle(t, { id: 'Code', name: 'Code', font: 'Consolas' } as never).runs.map((r) => r.font)).toEqual(['Consolas', 'Georgia']);
    const N = newDocument().styles.Normal, body = { ...newDocument(), runs: [{ text: 'a', font: N.font.toUpperCase() }, { text: 'b', font: 'Georgia' }], paras: [{}] } as unknown as DocText;
    expect(changeStyle(body, { ...N, font: 'Consolas' }).runs.map((x) => x.font)).toEqual(['Consolas', 'Georgia']);
  });
});

describe('a chart with a color map of its own', () => {
  it('takes its automatic colors through the map', async () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) s.setInput(r, c, r ? String(r * (c + 1)) : 'xy'[c]); });
    wb.edit('t', () => s.setCharts([chartFromRange(s, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter')]));
    const f = unzipSync(await writeXlsx(wb, { box: () => ({ w: 10, h: 10 }), async picture() { return null; } }));
    for (const n of Object.keys(f)) if (/customXml|chemweave/i.test(n)) delete f[n];
    const map = '<c:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent3" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></c:clrMapOvr>';
    const color = async (own: string) => {
      const xml = strFromU8(f['xl/charts/chart1.xml']).replace(/<c:spPr>.*?<\/c:spPr>/gs, '').replace(/<c:marker>.*?<\/c:marker>/gs, '').replace('<c:chart>', `${own}<c:chart>`);
      const drawing = strFromU8(f['xl/drawings/drawing1.xml']).replace(/name="Chart [^"]*"/, 'name="Made elsewhere"');
      return (await readXlsx(zipSync({ ...f, 'xl/charts/chart1.xml': strToU8(xml), 'xl/drawings/drawing1.xml': strToU8(drawing) }))).book.sheet.charts[0].series[0].themeColor;
    };
    // (accents 1 and 3 of Office's theme of 2013 to 2022)
    expect([await color(''), await color(map)]).toEqual(['#4472c4', '#a5a5a5']);
  }, SLOW);
});

describe('BYCOL and BYROW', () => {
  it('give the LAMBDA whole columns and rows with their empty cells', () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { ['3', '1', '2'].forEach((v, i) => s.setInput(i, 0, v)); s.setInput(0, 1, '5'); });
    const gives = (f: string) => { wb.edit('t', () => s.setInput(0, 7, `=${f}`)); wb.recalc(); const v = s.value(0, 7); return v instanceof CellError ? v.code : v; };
    // (1,048,576 rows and 16,384 columns; four cells of A:B are filled, and none of rows 10 and 11)
    expect(gives('SUM(BYCOL(A:B,LAMBDA(c,COUNTBLANK(c))))')).toBe(2 * 1048576 - 4);
    expect(gives('SUM(BYCOL(A:B*1,LAMBDA(c,ROWS(c))))')).toBe(2 * 1048576);
    expect(gives('SUM(BYROW(10:11,LAMBDA(r,COUNTBLANK(r))))')).toBe(2 * 16384);
    expect([gives('SUM(BYCOL(A:B,LAMBDA(c,SUM(c))))'), gives('SUM(BYCOL(A:B+1,LAMBDA(c,SUM(c))))'), gives('SUM(BYCOL(A1:B3,LAMBDA(c,ROWS(c))))')]).toEqual([11, 11 + 2 * 1048576, 6]);
  });
});

describe('an underlined word in a shape', () => {
  it.each([false, true])('gets its corrections with a right-click (picked before: %s)', async (picked) => {
    const { f, v, mouse } = await open({ runs: [{ text: 'the word\n' }, objectRun(1, {}), { text: '\nthe yield' }], paras: [{}, {}, {}], objects: { 1: { kind: 'textbox', w: 200, h: 80, geo: 'rect', runs: [{ text: 'the wrod' }] } as unknown as DocObject } });
    v.overlay();
    await settle();
    v.overlay();
    const at = f.layout().objects.find((o) => o.id === 1)!, bl = f.layout().boxes.get(1)!, line = movedLayout(bl, at.x + BOX_PAD.x, boxTextTop(f.t.objects[1] as never, at, bl)).lines[0], end = line.pieces[line.pieces.length - 1];
    // (the page in view, so nothing scrolls when the shape is typed in)
    v.scroller.scrollTop = 0;
    if (picked) { mouse('pointerdown', at.x + 1, at.y + 1); mouse('pointerup', at.x + 1, at.y + 1); }
    mouse('contextmenu', end.x + end.w - 4, line.y - 2);
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === 'word')!.click();
    expect(plain((f.t.objects[1] as { runs: TextRun[] }).runs)).toBe('the word');
  }, SLOW);
});

describe('Indent in the Styles pane', () => {
  it('leaves room for the text in every section that the style is used in', async () => {
    const base = newDocument(), narrow = { ...base.page, left: 270, right: 270 };
    // (the first section 468 points wide, the second 72, the cursor in the first)
    const set = async (last: object) => {
      const { dm, f } = await docMode({ runs: [{ text: 'Wide\nNarrow' }], paras: [{}, { ...last, section: { kind: 'nextPage', hf: base.hf, page: narrow } }] } as never);
      f.ed.select(0, 0);
      const field = (dm as never as { panel: { fields: Map<string, HTMLInputElement> } }).panel.fields.get('s-indent')!;
      field.value = '60 pt';
      field.dispatchEvent(new Event('change', { bubbles: true }));
      return f.t.styles.Normal.indent ?? 0;
    };
    expect([await set({}), await set({ style: 'Quote' }), await set({ style: 'Heading1' })]).toEqual([0, 0, 60]);
  }, SLOW);
});
