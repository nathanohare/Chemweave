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
import { themeLook } from '../src/io/chart-theme';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { Doc, type TextRun } from '../src/model';
import { crc32, pngChunk } from '../src/render/image-header';
import { uprightPicture } from '../src/render/upright';
import { chartFromRange } from '../src/sheet/chart';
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

describe('a structure with a resized worked-out stereo label', () => {
  it('keeps the label on its side of the atom when it is rotated', () => {
    const d = new Doc();
    let a = 0;
    d.edit('Draw', () => { a = d.addAtom(0, 0).id; d.updateAtom(a, { showStereo: true, stereoLabel: { text: '', dx: 4, dy: 12, size: 9 } }); });
    d.stereo = { atom: (id: number) => (id === a ? 'S' : null), bond: () => null } as unknown as Doc['stereo'];
    const middle = () => { const l = d.atoms.get(a)!.stereoLabel!; return [l.dx + arialWidth('(S)', l.size) / 2, l.dy - 0.358 * l.size]; };
    const was = middle(), all = { atoms: new Set([a]), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    d.edit('Rotate', () => transform(d, snapshot(d, all, plainMeasure(d)), (p) => ({ x: -p.x, y: -p.y }), false));
    expect(middle()[0]).toBeCloseTo(-was[0], 6);
    expect(middle()[1]).toBeCloseTo(-was[1], 6);
  });
});

describe('a chart on a slide or page whose color map swaps accents', () => {
  it('gives its automatic series the swapped accents', () => {
    const chart = { kind: 'column', series: [{ name: 'a', values: [1] }, { name: 'b', values: [2] }] } as unknown as Parameters<typeof themeLook>[0];
    const theme = { accent1: '112233', accent2: '445566', accent3: '778899', accent4: 'aabbcc', accent5: 'ddeeff', accent6: '102030' };
    themeLook(chart, theme, { accent1: 'accent2', accent2: 'accent1' });
    expect([chart.series.map((s) => s.themeColor), chart.themePalette!.slice(0, 2)]).toEqual([['#445566', '#112233'], ['#445566', '#112233']]);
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
    // (nor one that starts in the first column and goes on in the second: there it would lie over the first)
    const long = await open({ page, runs: [{ text: 'the word\n' }, objectRun(1, {}), { text: '\nthe yield' }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table: { cols: [60, 60], rows: Array.from({ length: 50 }, () => [cell('a'), cell('b')]), head: 0, lines: 'grid' } } as DocObject } });
    const lt = long.f.layout().tables.get(1)!, lx = lt.rows[0].x + lt.xs[0], ly = lt.rows[0].y + lt.hs[0] / 2;
    expect([lt.rows[0].x < 300, lt.rows.some((r) => r.x > 300 && r.page === 0)]).toEqual([true, true]);
    for (const [kind, to] of [['pointerdown', lx], ['pointermove', lx - 20], ['pointermove', lx - 40], ['pointerup', lx - 40]] as const) long.mouse(kind, to, ly);
    expect((long.f.t.objects[1] as { table: { cols: number[] } }).table.cols).toEqual([60, 60]);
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
