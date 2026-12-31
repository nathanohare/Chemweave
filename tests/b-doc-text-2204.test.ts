// @vitest-environment jsdom
// Small faults of Document mode left on older lists: what works in table cells, text boxes and notes, whole paragraphs with
// line breaks in them, character styles, and bookmarks; and the background of a chart from an Excel file.
// (no source needed: what files hold and say; element names from ECMA-376 part 1, 20.1 and 21.2)
import { docMode, press, type } from './doc-mode-harness';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { CharStyle, DocObject, DocText } from '../src/document/document';
import { changeCharStyle, changeStyle, newDocument, objectRun } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readOdt } from '../src/io/odt';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';
import { chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { TextEditing } from '../src/text/editing';
import { columnEdgeAt } from '../src/ui/doc-columns';
import type { DocumentMode } from '../src/ui/doc-mode';

// the windows asked with: answered by the test
const answers: { math: { tex: string; display: boolean } | null } = { math: null };
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async (_t: string, fields: { name: string; value: string }[]) => Object.fromEntries(fields.map((f) => [f.name, f.value])) }));
vi.mock('../src/ui/equation-dialog', async (orig) => ({ ...(await orig<object>()), askEquation: async () => answers.math }));
// a dictionary of the words these tests spell right
vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  return { ...real, loadSpeller: async () => new real.Speller({ english: 'the\nword\nyield\nnote\na\nof', chemistry: '', lab: '' }) };
});
afterEach(() => { answers.math = null; vi.restoreAllMocks(); });

const settle = () => new Promise((r) => setTimeout(r, 0));
const plain = (runs: readonly TextRun[]) => runs.map((r) => r.text).join('');
interface View { scroller: HTMLDivElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number }; overlay: () => Record<string, unknown> }
interface Shown { dm: DocumentMode; f: DocFile; ta: HTMLTextAreaElement; v: View; said: string[] }
/** The document in a window 1600 × 1200 pixels, at 100%. */
async function open(t: Partial<DocText>): Promise<Shown> {
  const said: string[] = [], got = await docMode(t, { flash: (m: string) => { said.push(m); } }), v = (got.dm as unknown as { view: View }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = () => {};
  v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  return { ...got, v, said };
}
/** The mouse at a place in the document (points, from the first page's top left). */
function mouse(v: View, kind: string, x: number, y: number): void {
  const s = v.toScreen(x, y);
  v.scroller.dispatchEvent(new MouseEvent(kind, { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true }));
}
const grid = (rows: string[][], more: Partial<TableData> = {}): TableData => ({ cols: rows[0].map(() => 100), rows: rows.map((r) => r.map((text): TableCell => ({ runs: [{ text }] }))), head: 0, lines: 'grid', ...more });
/** Words, an object in a paragraph of its own, more words. */
const around = (o: DocObject, para: ParaStyle = {}): Partial<DocText> => ({ runs: [{ text: 'the word\n' }, objectRun(1, {}), { text: '\nthe yield' }], paras: [{}, para, {}], objects: { 1: o } });
const tableOf = (f: DocFile): TableData => (f.t.objects[1] as { table: TableData }).table;
const boxOf = (text: string): DocObject => ({ kind: 'textbox', w: 200, runs: [{ text }] });
const inCell = (s: Shown, r = 0, c = 0) => { (s.dm as unknown as { startCell(id: number, r: number, c: number): void }).startCell(1, r, c); };

describe('a table cell typed in', () => {
  it('takes a check box form field, in one step of Undo', async () => {
    const s = await open(around({ kind: 'table', table: grid([['a', 'b']]) }));
    inCell(s);
    s.f.box!.ed.setCaret(1);
    s.dm.run('insert-form-check');
    await settle(); await settle();
    const cell = tableOf(s.f).rows[0][0].runs, id = cell.find((r) => r.obj !== undefined)?.obj;
    expect(plain(cell)).toBe('a\ufffc');
    expect(s.f.t.objects[id!]).toMatchObject({ kind: 'form', type: 'check' });
    // (and it is saved in the cell)
    const back = (await readDocx(await writeDocx(s.f.t, { async picture() { return null; } }))).doc, t = Object.values(back.objects).find((o) => o.kind === 'table') as { table: TableData };
    expect(back.objects[t.table.rows[0][0].runs.find((r) => r.obj !== undefined)!.obj!]).toMatchObject({ kind: 'form', type: 'check' });
    s.dm.run('undo');
    expect(plain(tableOf(s.f).rows[0][0].runs)).toBe('a');
  }, 60_000);
});

describe('cells dragged across', () => {
  it('all take a bullet from the Bullet Library and a multilevel list, each in one step of Undo', async () => {
    const s = await open(around({ kind: 'table', table: grid([['a', 'b'], ['c', 'd']]) }));
    const lists = () => tableOf(s.f).rows.flat().map((c) => c.paras?.[0]?.list);
    for (const [cmd, kind] of [['bulletlib-1', 'bullet'], ['multilevel-legal', 'number']]) {
      inCell(s);
      (s.dm as unknown as { cellRange: object }).cellRange = { id: 1, r0: 0, c0: 0, r1: 1, c1: 1 };
      s.dm.run(cmd);
      expect(lists(), cmd).toEqual([kind, kind, kind, kind]);
      s.dm.run('undo');
      expect(lists(), cmd).toEqual([undefined, undefined, undefined, undefined]);
    }
  }, 60_000);
});

describe('a text box typed in', () => {
  it('takes an equation, in one step of Undo', async () => {
    const s = await open(around(boxOf('a')));
    (s.dm as unknown as { startBox(id: number): void }).startBox(1);
    s.f.box!.ed.setCaret(1);
    answers.math = { tex: 'E=mc^2', display: false };
    s.dm.run('insert-equation');
    await settle(); await settle();
    const text = () => plain((s.f.t.objects[1] as { runs: TextRun[] }).runs);
    expect([text(), plain(s.f.t.runs)]).toEqual(['a\ufffc', 'the word\n\ufffc\nthe yield']);
    // (picked there, Edit Equation changes it there)
    s.f.box!.ed.select(1, 2);
    answers.math = { tex: 'E=h\\nu', display: false };
    s.dm.run('edit-equation');
    await settle(); await settle();
    const tex = () => Object.values(s.f.t.objects).flatMap((o) => (o.kind === 'math' ? [o.tex] : []));
    expect([tex(), text(), s.f.box?.id]).toEqual([['E=h\\nu'], 'a\ufffc', 1]);
    s.dm.run('undo');
    expect(tex()).toEqual(['E=mc^2']);
    s.dm.run('undo');
    expect(text()).toBe('a');
  }, 60_000);
});

describe('misspelled words in text boxes and notes', () => {
  const marked = (s: Shown) => (s.v.overlay().boxSquiggles as { id: number; start: number; end: number }[] | undefined)?.map((x) => [x.id, x.start, x.end]);
  it('are underlined, but for the one being typed, and a right-click offers the right ones', async () => {
    const s = await open({ ...around(boxOf('the wrod')), runs: [{ text: 'the word' }, objectRun(2, {}), { text: '\n' }, objectRun(1, {}), { text: '\nthe yield' }], objects: { 1: boxOf('the wrod'), 2: { kind: 'note', runs: [{ text: 'a ntoe' }] } as DocObject } });
    s.v.overlay();
    await settle();
    expect(marked(s)).toEqual(expect.arrayContaining([[1, 4, 8], [2, 2, 6]]));
    (s.dm as unknown as { startBox(id: number): void }).startBox(1);
    s.f.box!.ed.setCaret(8);
    expect(marked(s)).toEqual([[2, 2, 6]]);
    const x = s.f.box!.ed.layout().lines[0];
    mouse(s.v, 'contextmenu', x.x + x.width - 4, x.y - 2);
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === 'word');
    item!.click();
    expect(plain((s.f.t.objects[1] as { runs: TextRun[] }).runs)).toBe('the word');
    // (none in Read Mode, as in the text)
    expect(marked(s)).toEqual([[2, 2, 6]]);
    s.dm.run('view-read');
    expect(marked(s)).toBeUndefined();
  }, 60_000);
});

describe('the left border of a table', () => {
  const drag = (s: Shown, dx: number) => {
    const tb = s.f.layout().tables.get(1)!, x = tb.rows[0].x + tb.xs[0], y = tb.rows[0].y + tb.hs[0] / 2;
    mouse(s.v, 'pointerdown', x, y); mouse(s.v, 'pointermove', x + dx / 2, y); mouse(s.v, 'pointermove', x + dx, y); mouse(s.v, 'pointerup', x + dx, y);
  };
  it('can be dragged: the table moves in and its first column gets narrower', async () => {
    const s = await open(around({ kind: 'table', table: grid([['a', 'b']]) }));
    drag(s, 30);
    expect([tableOf(s.f).cols, tableOf(s.f).indent]).toEqual([[70, 100], 30]);
    // (back, and out into the margin, as in Word, but no farther than the page's edge)
    drag(s, -50);
    expect([tableOf(s.f).cols, tableOf(s.f).indent]).toEqual([[120, 100], -20]);
    drag(s, -500);
    expect(tableOf(s.f).indent).toBe(-s.f.layout().pages[0].setup.left);
    s.dm.run('undo');
    s.dm.run('undo');
    expect([tableOf(s.f).cols, tableOf(s.f).indent]).toEqual([[70, 100], 30]);
  }, 60_000);
  it('stays where a centered table has it', async () => {
    const s = await open(around({ kind: 'table', table: grid([['a', 'b']]) }, { align: 'center' }));
    drag(s, 30);
    expect(tableOf(s.f).cols).toEqual([100, 100]);
  }, 60_000);
  it('gives way to the border of the cell the table is in, where both are near', async () => {
    const outer = grid([['a', 'b']]);
    outer.rows[0][1] = { runs: [objectRun(2, {})] };
    const s = await open({ ...around({ kind: 'table', table: outer }), objects: { 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: grid([['c', 'd']], { cols: [40, 40] }) } } });
    const { tables } = s.f.layout(), a = tables.get(1)!, b = tables.get(2)!, x = a.rows[0].x + a.xs[1], within = b.rows[0].x + b.xs[0];
    const y = b.rows[0].y + b.hs[0] / 2, near = within - x + 1;
    expect(columnEdgeAt(s.f.layout(), s.f.t.objects, { x: within - 1, y }, near)).toMatchObject({ id: 1, c: 0 });
    expect(columnEdgeAt(s.f.layout(), s.f.t.objects, { x: within, y }, 1)).toMatchObject({ id: 2, c: -1 });
  }, 60_000);
});

describe('a paragraph with line breaks in it', () => {
  it('is indented whole by Increase Indent and Decrease Indent, whichever of its lines the cursor is in', async () => {
    const s = await open({ runs: [{ text: 'a\nb\nc\nd' }], paras: [{}, { soft: true }, { soft: true }, {}] });
    s.f.ed.setCaret(2);
    s.dm.run('doc-indent');
    const step = s.f.t.paras[0].indent!;
    expect(step).toBeGreaterThan(0);
    expect(s.f.t.paras.map((p) => p.indent)).toEqual([step, step, step, undefined]);
    press(s.ta, 'Tab', { shiftKey: true });
    expect(s.f.t.paras.map((p) => p.indent)).toEqual([undefined, undefined, undefined, undefined]);
  }, 60_000);
  it('keeps its bookmarks on its first line when Shift+Enter is pressed at its start with Track Changes on', () => {
    for (const track of [false, true]) {
      const ed = new TextEditing({ runs: [{ text: 'one' }], paras: [{ marks: ['m'] }], justify: 'left' } as never, {}, (s, z) => s.length * z, 10);
      if (track) ed.track = () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' }) as never;
      ed.setCaret(0);
      ed.enter(true, true);
      expect(ed.t.paras.map((p) => p?.marks), String(track)).toEqual([['m'], undefined]);
    }
  });
});

describe('a line break pasted at the start of a paragraph', () => {
  it('leaves the paragraph’s bookmarks with its text, with Track Changes on or off', () => {
    for (const track of [false, true]) {
      const ed = new TextEditing({ runs: [{ text: 'one' }], paras: [{ marks: ['m'] }], justify: 'left' } as never, {}, (s, z) => s.length * z, 10);
      if (track) ed.track = () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' }) as never;
      ed.setCaret(0);
      ed.pastePlain('\n');
      expect(ed.t.paras.map((p) => p?.marks), String(track)).toEqual([undefined, ['m']]);
      ed.undo();
      expect(ed.t.paras.map((p) => p?.marks), String(track)).toEqual([['m']]);
    }
  });
});

describe('Suppress for Current Paragraph and Don’t Hyphenate This Paragraph', () => {
  it('leave the text alone, and say why, while a table cell is typed in', async () => {
    const s = await open(around({ kind: 'table', table: grid([['a', 'b']]) }));
    inCell(s);
    for (const cmd of ['linenums-suppress', 'hyphen-para']) {
      const n = s.said.length, was = s.f.t;
      s.dm.run(cmd);
      expect(s.f.t, cmd).toBe(was);
      expect(s.said.length, cmd).toBe(n + 1);
    }
    // (nor does the list on the ribbon stay on what was turned away)
    const list = document.querySelector<HTMLSelectElement>('#doc-linenums')!, was = list.value;
    list.value = 'suppress';
    list.dispatchEvent(new Event('change'));
    expect(list.value).toBe(was);
  }, 60_000);
});

describe('character styles', () => {
  const change = (cs: Record<string, CharStyle>, to: CharStyle, run: Partial<TextRun>) => changeCharStyle({ ...newDocument(), charStyles: cs, runs: [{ text: 'x', cstyle: to.id, ...run }] }, to);
  it('based on one whose underline is turned off lose their own kind of underline with it', () => {
    const cs: Record<string, CharStyle> = { A: { id: 'A', name: 'A', custom: true, underline: true, ukind: 'double' }, B: { id: 'B', name: 'B', basedOn: 'A', custom: true, underline: true, ukind: 'dotted' } };
    const t = changeCharStyle({ ...newDocument(), charStyles: cs, runs: [{ text: 'x', cstyle: 'B', underline: true, ukind: 'dotted' }] }, { ...cs.A, underline: false });
    for (const x of [t.charStyles!.B, t.runs[0]]) expect([!!x.underline, x.ukind]).toEqual([false, undefined]);
  });
  it('change the color of text whose own is written in capitals', () => {
    const A: CharStyle = { id: 'A', name: 'A', custom: true, color: '#AABBCC' };
    expect(change({ A }, { ...A, color: '#445566' }, { color: '#aabbcc' }).runs[0].color).toBe('#445566');
    // (a paragraph's style too)
    const t = newDocument(), N = { ...t.styles.Normal, color: '#AABBCC' };
    expect(changeStyle({ ...t, styles: { ...t.styles, Normal: N }, runs: [{ text: 'x', color: '#aabbcc' }] }, { ...N, color: '#445566' }).runs[0].color).toBe('#445566');
  });
});

describe('an .odt file with one bookmark name in a paragraph and in its note', () => {
  it('keeps the paragraph’s on its line', () => {
    const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
    const mark = '<text:bookmark text:name="m"/>', note = `<text:note text:id="n" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>x<text:line-break/>${mark}y</text:p></text:note-body></text:note>`;
    const xml = `<?xml version="1.0"?><office:document-content ${NS} office:version="1.3"><office:body><office:text><text:p>${mark}a${note}<text:line-break/>b</text:p></office:text></office:body></office:document-content>`;
    const { doc } = readOdt(zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text'), 'content.xml': strToU8(xml) }));
    expect(doc.paras.map((p) => p?.marks)).toEqual([['m'], undefined]);
  });
});

describe('a chart from an Excel file', () => {
  /** The workbook with its background as Excel has it, `ground` in the file, with `more` before the chart. */
  const opened = async (fill: string, more = '') => {
    const wb = new Workbook();
    wb.edit('fill', () => [['x', 'y'], [1, 2], [2, 4], [3, 7]].forEach((row, i) => row.forEach((v, j) => wb.sheet.setInput(i, j, String(v)))));
    wb.edit('chart', () => wb.sheet.setCharts([{ ...chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 3, c2: 1 }, 'scatter'), background: '#123456' }]));
    const f = unzipSync(await writeXlsx(wb, { box: () => ({ w: 10, h: 10 }), async picture() { return null; } }));
    const xml = strFromU8(f['xl/charts/chart1.xml']), next = xml.replace(/<a:solidFill><a:srgbClr val="123456"\/><\/a:solidFill>/i, fill).replace(/<c:chart>/, `${more}<c:chart>`);
    expect(next).not.toContain('123456');
    f['xl/charts/chart1.xml'] = strToU8(next);
    f['xl/drawings/drawing1.xml'] = strToU8(strFromU8(f['xl/drawings/drawing1.xml']).replace(/name="Chart [^"]*"/, 'name="Made in Excel"'));
    return (await readXlsx(zipSync(f))).book;
  };
  const ground = async (fill: string, more = '') => (await opened(fill, more)).sheet.charts[0].background;
  const saved = async (wb: Workbook) => (await readXlsx(await writeXlsx(wb, { box: () => ({ w: 10, h: 10 }), async picture() { return null; } }))).book;
  it('has no background where every way of saying so makes it see-through', async () => {
    for (const a of ['<a:alphaMod val="0"/>', '<a:alpha val="100000"/><a:alphaOff val="-100000"/>', '<a:alpha val="0"/>']) expect(await ground(`<a:solidFill><a:srgbClr val="FF0000">${a}</a:srgbClr></a:solidFill>`), a).toBe('none');
    const stop = (pos: number, alpha: number) => `<a:gs pos="${pos}"><a:srgbClr val="FF0000"><a:alpha val="${alpha}"/></a:srgbClr></a:gs>`;
    expect(await ground(`<a:gradFill><a:gsLst>${stop(0, 0)}${stop(100000, 0)}</a:gsLst></a:gradFill>`)).toBe('none');
    const clear = '<a:srgbClr val="FF0000"><a:alpha val="0"/></a:srgbClr>';
    expect(await ground(`<a:pattFill prst="pct50"><a:fgClr>${clear}</a:fgClr><a:bgClr>${clear}</a:bgClr></a:pattFill>`)).toBe('none');
    expect(await ground(`<a:gradFill><a:gsLst>${stop(0, 0)}${stop(100000, 50000)}</a:gsLst></a:gradFill>`)).not.toBe('none');
  });
  it('has its background in the colors its own color map names', async () => {
    const map = '<c:clrMapOvr><a:overrideClrMapping bg1="dk1" tx1="lt1" bg2="dk2" tx2="accent2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></c:clrMapOvr>';
    // (tx2 is accent 2 there: ED7D31 in Office's theme, and dark 2, 44546A, without the map)
    expect(await ground('<a:solidFill><a:schemeClr val="tx2"/></a:solidFill>', map)).toBe('#ed7d31');
    expect(await ground('<a:solidFill><a:schemeClr val="tx2"/></a:solidFill>')).toBe('#44546a');
    // (saved here and opened again, and changed here and saved, too)
    let wb = await saved(await opened('<a:solidFill><a:schemeClr val="tx2"/></a:solidFill>', map));
    expect(wb.sheet.charts[0].background).toBe('#ed7d31');
    wb.edit('chart', () => wb.sheet.setCharts([{ ...wb.sheet.charts[0], title: 'Yield' }]));
    wb = await saved(wb);
    expect([wb.sheet.charts[0].title, wb.sheet.charts[0].background]).toEqual(['Yield', '#ed7d31']);
  });
});
