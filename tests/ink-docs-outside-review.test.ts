// @vitest-environment jsdom
// Ink in documents and on sheets: what the reviews of its first version found.
import { docMode } from './doc-mode-harness';
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { addInk, inkOnPages, isInkObject, type InkObject } from '../src/document/ink-objects';
import { DocFile } from '../src/document/doc-file';
import { searchDocument } from '../src/document/navigation';
import { findIn, replaceRanges, trackedReplaceRanges } from '../src/document/find';
import { proofedPlace, proofedRuns } from '../src/document/revisions';
import { emptyTable } from '../src/table';
import { readDocx, writeDocx } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { defaultInkLooks, type Stroke } from '../src/design/ink';
import { Workbook } from '../src/sheet/workbook';
import { isSheetInk, recolorSheetInk, sheetInkLine, sheetInkOf, type SheetInk } from '../src/sheet/sheet-ink';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { PageInk, type InkPens, type PageInkHost, type PageInkTool } from '../src/ui/page-ink';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const layouter = () => new DocLayouter({ measure: (s: string, size: number) => s.length * size * 0.5, drawingSize: () => ({ w: 200, h: 100 }) });
const STROKE: Stroke = { tool: 'pen', color: '#e53935', width: 2, pts: [{ x: 200, y: 180 }, { x: 260, y: 200 }] };
const A = '\uFFFC';
/** A document whose text has a line of ink at each * (and a table at each #). */
function marked(text: string, more: Partial<TextRun> = {}): DocText {
  const objects: Record<number, unknown> = {}, runs: TextRun[] = [];
  let id = 1;
  for (const part of text.split(/([*#])/)) {
    if (part === '*') { objects[id] = { kind: 'textbox', geo: 'ink:2:0,0,1,1', runs: [], w: 20, h: 20, fill: '#e53935', float: { wrap: 'front', xFrom: 'page', yFrom: 'page', x: 90, y: 90 } }; runs.push({ text: A, size: 12, obj: id++ }); }
    else if (part === '#') { objects[id] = { kind: 'table', table: emptyTable(2, 2, 12) }; runs.push({ text: A, size: 12, obj: id++ }); }
    else if (part) runs.push({ text: part, size: 12, ...more });
  }
  return { ...newDocument(), runs, paras: text.split('\n').map(() => ({})), objects } as unknown as DocText;
}
const reads = (t: DocText) => t.runs.map((r) => (r.obj === undefined ? r.text : isInkObject(t.objects[r.obj]) ? '*' : '#')).join('');
const ink = (t: DocText) => (r: TextRun) => r.obj !== undefined && isInkObject(t.objects[r.obj]);

describe('ink beside a table', () => {
  it('keeps the table in the file when Backspace joins the ink to it', async () => {
    const f = new DocFile(marked('Title\n#\n*After'));
    f.ed.setCaret(9);
    f.ed.backspace();
    expect(reads(f.t)).toBe('Title\n#*After');
    const kinds = (t: DocText) => Object.values(t.objects).map((o) => (isInkObject(o) ? 'ink' : o.kind)).sort();
    expect(kinds((await readDocx(await writeDocx(f.t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }))).doc)).toEqual(['ink', 'table']);
    expect(kinds((await readOdt(await writeOdt(f.t))).doc)).toEqual(['ink', 'table']);
    // (and with nothing but the ink after it)
    expect(kinds((await readDocx(await writeDocx(marked('#*'), { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }))).doc)).toEqual(['ink', 'table']);
  });
});

describe('editing the text round ink', () => {
  it('keeps the ink of paragraphs only partly replaced or deleted', () => {
    const over = (text: string, a: number, b: number, type = '') => { const f = new DocFile(marked(text)); f.ed.select(a, b); if (type) f.ed.type(type); else f.ed.backspace(); return reads(f.t); };
    // First, from its third letter, to the third letter of the next paragraph
    expect(over('Fi*rst\n*Second', 2, 11)).toBe('Fi**ond');
    expect(over('Fi*rst\n*Second', 2, 11, 'X')).toBe('Fi**Xond');
    // (a paragraph wholly chosen goes with its ink)
    expect(over('A\n*Whole\nB', 1, 8)).toBe('A\nB');
    expect(over('*Whole\nBe', 0, 8)).toBe('e');
    expect(over('*One\n*Two', 0, 9)).toBe('');
  });

  it('a tracked change marks and unmarks only the ink in it', () => {
    const t = marked('One*\nTwo\nThree*');
    const rev = JSON.stringify({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    t.runs = t.runs.map((r, i) => (r.obj === 1 && i ? { ...r, rev } : r));
    const f = new DocFile({ ...t, track: true } as DocText);
    f.ed.select(10, 15);
    f.ed.backspace();
    expect(f.t.runs.find((r) => r.obj === 1)!.rev).toBe(rev);
    expect(f.t.runs.find((r) => r.obj === 2)!.rev).toBeUndefined();
  });

  it('Enter in a list item with only ink in it ends the list', () => {
    const t = marked('One\n*');
    t.paras = [{ list: 'bullet' }, { list: 'bullet' }];
    const f = new DocFile(t);
    f.ed.setCaret(5);
    f.ed.enter(false);
    expect([reads(f.t), f.t.paras[1].list]).toEqual(['One\n*', undefined]);
  });

  it('a spelling fix or new link words over ink keep it', () => {
    const f = new DocFile(marked('a wr*nog word'));
    f.ed.fix([{ start: 2, end: 8, text: 'wrong' }], 'spell');
    expect(reads(f.t)).toBe('a *wrong word');
    const g = new DocFile(marked('see he*re now'));
    g.ed.select(4, 9);
    g.ed.setLink('https://example.org', 'there');
    expect(reads(g.t)).toBe('see *there now');
  });
});

describe('ink anchored inside a paragraph', () => {
  it('is no break in the words Find looks for, and stays when they are replaced', () => {
    const t = marked('some wo*rds here, words'), text = rt.plainText(t.runs);
    const hits = findIn(t.runs, text, 'words', {}, ink(t));
    expect(hits).toEqual([[5, 11], [18, 23]]);
    expect(searchDocument(t, 'words').length).toBe(2);
    expect(reads({ ...t, runs: replaceRanges(t.runs, hits, 'text', {}, {}, ink(t)) })).toBe('some *text here, text');
    const who = { author: 'Researcher', date: '2026-01-01T00:00:00Z' };
    const got = trackedReplaceRanges(t, hits, 'text', {}, {}, who, ink(t)).t;
    expect(reads(got)).toBe('some wo*rdstext here, wordstext');
    expect(got.runs.find((r) => r.obj !== undefined)!.rev).toBeUndefined();
  });

  it('is no break in the words the spelling and grammar checks read', () => {
    const t = marked('some wo*rds'), got = proofedRuns(t.runs, ink(t));
    expect(rt.plainText(got.runs)).toBe('some words');
    expect(proofedPlace(got.at, 5, 10)).toEqual([5, 11]);
  });

  const long = (text: string, more: Partial<TextRun> = {}) => {
    const t = { ...newDocument(), runs: [{ text, size: 12, ...more }] } as DocText, l = layouter().layout(t), top = l.pages[1].top;
    return addInk({ t, anchor: 0, focus: 0 }, l, { ...STROKE, pts: STROKE.pts.map((p) => ({ x: p.x, y: p.y + top })) })!.t;
  };
  it('leaves a link in the middle of which it is one link', () => {
    const t = long('word '.repeat(6000), { link: 'https://example.org' });
    expect(t.runs.find((r) => r.obj !== undefined)!.link).toBe('https://example.org');
  });

  it('never comes between the two halves of one character', () => {
    const text = rt.plainText(long(`${'😀'.repeat(90)} `.repeat(120)).runs), at = text.indexOf(A);
    // (in the middle of a line of them: a whole one before it and after)
    expect([text.slice(at - 2, at), text.slice(at + 1, at + 3)]).toEqual(['😀', '😀']);
  });
});

describe('Delete, and drawing, in a document', () => {
  // (Document mode loaded first: on a busy machine that alone can take longer than one test may)
  beforeAll(async () => { await import('../src/ui/doc-mode'); }, 60_000);
  const start = async () => {
    const pens = { tool: () => 'lasso', always: () => null, look: (p: 'pen' | 'highlighter') => defaultInkLooks()[p], stop: () => {}, changed: () => {}, write: async () => {}, read: async () => '' };
    const got = await docMode(marked('Some *words'), { ink: pens });
    return got;
  };
  it('Delete in the menu or the ribbon takes the ink selected, not the text after the caret', async () => {
    const { dm, f } = await start();
    f.ed.setCaret(0);
    dm.pageInk!.selected.add(1);
    (dm.pageInk as unknown as { on: unknown }).on = f;
    dm.run('delete');
    expect(reads(f.t)).toBe('Some words');
    dm.run('delete');
    expect(reads(f.t)).toBe('ome words');
  });

  it('a line drawn leaves the page where it is, wherever the caret is', async () => {
    const { dm, f } = await start();
    const reveal = vi.spyOn(dm.view, 'reveal');
    const host = (dm.pageInk as unknown as { host: PageInkHost }).host;
    host.add([STROKE]);
    expect(Object.values(f.t.objects).filter(isInkObject).length).toBe(2);
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe('ink over panes', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  const setup = (tool: PageInkTool, pane: (x: number, y: number) => unknown) => {
    const root = document.createElement('div'), el = document.createElement('div');
    root.append(el);
    document.body.append(root);
    Object.defineProperties(el, { clientWidth: { value: 500 }, clientHeight: { value: 500 } });
    const remove = vi.fn();
    const host = {
      // (below 100 the sheet is scrolled by 1000)
      el, ready: () => true, begin: () => {}, on: () => true, pane, toPage: (x: number, y: number) => ({ x, y: y < 100 ? y : y + 1000 }), toClient: (p: object) => p, scale: () => 1,
      lines: () => [{ id: 1, width: 2, pts: [{ x: 10, y: 500 }, { x: 90, y: 500 }] }, { id: 2, width: 2, pts: [{ x: 10, y: 1150 }, { x: 90, y: 1150 }] }, { id: 3, width: 2, pts: [{ x: 10, y: 40 }, { x: 90, y: 40 }] }],
      page: () => el, waiting: () => false, remove, lookOf: () => null, preview: () => {}, zoom: () => {},
    };
    const pens = { tool: () => tool, always: () => null, look: (p: 'pen' | 'highlighter') => defaultInkLooks()[p], stop: () => {}, changed: () => {} };
    const page = new PageInk(host as unknown as PageInkHost, pens as unknown as InkPens);
    const drag = (pts: [number, number][]) => ['pointerdown', ...pts.slice(1).map(() => 'pointermove'), 'pointerup'].forEach((type, i) => {
      const [x, y] = pts[Math.min(i, pts.length - 1)];
      el.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse' }));
    });
    return { remove, drag, page };
  };

  it('the eraser takes nothing scrolled out of sight between two panes', () => {
    const { remove, drag } = setup('eraser', (_x, y) => (y < 100 ? 'top' : 'below'));
    drag([[50, 30], [50, 90], [50, 160]]);
    expect(remove.mock.calls).toEqual([[[3]]]);
    drag([[50, 30], [50, 90], [50, 120], [50, 160]]);
    expect(remove.mock.lastCall).toEqual([[3, 2]]);
  });

  it('nothing is erased or selected in a pane that shows no ink', () => {
    const e = setup('eraser', (_x, y) => (y < 100 ? null : 'below'));
    e.drag([[50, 30], [50, 90], [50, 120], [50, 160]]);
    expect(e.remove.mock.calls).toEqual([[[2]]]);
    const l = setup('lasso', () => null);
    l.drag([[0, 0], [100, 0], [100, 60], [0, 60]]);
    expect(l.page.selected.size).toBe(0);
  });

  it('a split sheet takes ink in each of its panes, which all show it', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    const wb = new Workbook(), s = wb.sheets[0];
    view.show(wb, null);
    expect(view.paneAt(400, 400)).toBe(view.paneAt(60, 40));
    s.split = { rows: 5, cols: 0 };
    expect(view.paneAt(400, 40)).not.toBe(view.paneAt(400, 400));
    // (a point goes to the sheet and back to the pane it came from)
    for (const [x, y] of [[400, 40], [400, 400]]) {
      const p = view.sheetPoint(x, y), back = view.windowPoint(p.x, p.y);
      expect(view.sheetPoint(back.x, back.y)).toEqual(p);
    }
  });
});

describe('ink on a sheet', () => {
  it('made thicker at a cell\'s edge moves into the cell before, not aside', () => {
    const W = 64, H = 20;
    const at = (x: number, y: number) => { const col = Math.floor(x / W), row = Math.floor(y / H); return { row, col, dx: x - col * W, dy: y - row * H } as SheetInk['at']; };
    const o = sheetInkOf({ ...STROKE, pts: [{ x: 97.5, y: 91.5 }, { x: 150, y: 120 }] }, at)!;
    const abs = (q: SheetInk) => sheetInkLine(q).pts.map((p) => [p.x + (q.at.col * W + q.at.dx) * 0.75, p.y + (q.at.row * H + q.at.dy) * 0.75]);
    const next = recolorSheetInk(o, { width: 12 }, (dx, dy) => at(o.at.col * W + o.at.dx + dx, o.at.row * H + o.at.dy + dy));
    abs(next).forEach((p, i) => p.forEach((v, k) => expect(Math.abs(v - abs(o)[i][k])).toBeLessThan(0.05)));
    expect(next.at.col).toBeLessThan(o.at.col);
  });

  it('a line of very many points comes back from .xlsx as ink', async () => {
    const o = sheetInkOf({ ...STROKE, pts: Array.from({ length: 70_000 }, (_, i) => ({ x: 100 + (i % 97), y: 100 + (i % 89) })) }, () => ({ row: 1, col: 1, dx: 0, dy: 0 }) as SheetInk['at'])!;
    const n = sheetInkLine(o).pts.length;
    expect(n).toBeGreaterThan(30_000);
    const wb = new Workbook();
    wb.sheets[0].setObjects([o]);
    const back = (await readXlsx(await writeXlsx(wb, {} as never))).book.sheets[0].objects[0];
    expect(isSheetInk(back)).toBe(true);
    expect(sheetInkLine(back as SheetInk).pts.length).toBe(n);
  });
});
