// @vitest-environment jsdom
//
// Documents: links and compound numbers in table cells, boxes and notes, the columns of pasted tables, Word's
// bracketed lists, and bookmarks moved between a header and a footer. No chemistry values.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { withoutTaken } from '../src/document/bookmarks';
import { htmlToRich } from '../src/text/html';
import { emptyTable } from '../src/table';
import { listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';
import type { DocFile } from '../src/document/doc-file';
import type { TextLayout } from '../src/text/layout';

interface Inside { linkAtPoint(p: { x: number; y: number }): string | null; siFieldAt(f: DocFile, p: { x: number; y: number }): number | null }

/** The middle of a piece of laid-out text, `lay` being drawn at (dx, dy). */
const middle = (lay: TextLayout, dx: number, dy: number, which: (g: { text: string; obj?: number }) => boolean) => {
  for (const l of lay.lines) for (const g of l.pieces) if (which(g) && !(g as { decor?: boolean }).decor) return { x: dx + g.x + g.w / 2, y: dy + l.y - 2 };
  throw new Error('not laid out');
};

const LINK = 'https://example.org/';
const made = () => {
  const table = emptyTable(2, 2, 10);
  table.cols = [150, 150];
  table.rows[1][1] = { runs: [{ text: 'See ' }, { text: 'here', link: LINK }, { text: ' ' }, objectRun(5, {})] };
  return docMode({
    runs: [{ text: 'Text\n' }, objectRun(1, {}), { text: '\nA note' }, objectRun(2, {}), { text: ' and a box ' }, objectRun(3, {}), { text: '\n' }, objectRun(5, {})],
    paras: [{}, {}, {}, {}],
    siLink: { path: '/si/project.json', title: 'Project SI' },
    objects: { 1: { kind: 'table', table }, 2: { kind: 'note', runs: [{ text: 'Note ' }, { text: 'here', link: LINK }, { text: ' ' }, objectRun(6, {})] }, 3: { kind: 'textbox', runs: [{ text: 'Box ' }, { text: 'here', link: LINK }], w: 150 }, 5: { kind: 'seq', name: 'Compound', si: { '': 'c-1' } }, 6: { kind: 'seq', name: 'Compound', si: { '': 'c-2' } } },
  } as never);
};
const places = (f: DocFile) => {
  const lay = f.layout();
  const tb = lay.tables.get(1)!, cl = tb.cells[1][1]!, m = tb.pads[1][1];
  const cell = { x: tb.rows[1].x + tb.xs[1] + m.left, y: tb.rows[1].y + m.top + tb.drop[1][1] - cl.box.y1 };
  const box = lay.objects.find((o) => o.id === 3)!;
  const here = (g: { text: string }) => g.text.includes('here');
  return {
    cell: middle(cl, cell.x, cell.y, here), number: middle(cl, cell.x, cell.y, (g) => g.obj === 5),
    note: middle(lay.notes.get(2)!.lay, 0, 0, here), noteNumber: middle(lay.notes.get(2)!.lay, 0, 0, (g) => g.obj === 6),
    // (a text box keeps 7.2 points at its sides and 3.6 above, as Word's does: ECMA-376 Part 1, 20.1.2.1.1, lIns 91440 EMU and tIns 45720 EMU)
    box: middle(lay.boxes.get(3)!, box.x + 7.2, box.y + 3.6 - lay.boxes.get(3)!.box.y1, here),
  };
};

describe('A link in a table cell, text box or note', () => {
  it('is found under the pointer before the text is typed in', async () => {
    const { dm, f } = await made();
    const at = places(f), inside = dm as unknown as Inside;
    expect([at.cell, at.note, at.box].map((p) => inside.linkAtPoint(p))).toEqual([LINK, LINK, LINK]);
    expect(inside.linkAtPoint({ x: at.cell.x - 60, y: at.cell.y })).toBeNull();
  }, 60000);
});

describe('A compound number in a table cell', () => {
  it('leads to its compound in the linked SI, as one in the text does', async () => {
    const { dm, f } = await made();
    const inside = dm as unknown as Inside, p = places(f).number;
    expect(inside.siFieldAt(f, p)).toBe(5);
    expect(inside.siFieldAt(f, places(f).noteNumber)).toBe(6);
    // (also while the cell is typed in)
    f.editCell(1, 1, 1);
    expect(inside.siFieldAt(f, p)).toBe(5);
    expect(inside.siFieldAt(f, { x: p.x, y: p.y - 40 })).toBeNull();
  }, 60000);
});

describe('A table pasted into a document', () => {
  const lines = async (rows: string[][]) => {
    const { dm, f } = await docMode({ runs: [{ text: '' }], paras: [{}] });
    const html = `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
    const d = dm as unknown as { host: Record<string | symbol, unknown> }, was = d.host;
    d.host = new Proxy({}, { get: (_t, k) => (k === 'readPaste' ? async () => ({ html, text: 'a\tb' }) : k === 'measure' ? (s: string, size: number) => s.length * size * 0.45 : k === 'labelsAllow' ? undefined : was[k]) });
    await dm.paste(null);
    const [id, o] = Object.entries(f.t.objects).find(([, x]) => x.kind === 'table')!;
    const wide = o.kind === 'table' ? o.table.cols.reduce((a, b) => a + b, 0) : NaN;
    return { wide, lines: f.layout().tables.get(Number(id))!.cells.map((r) => r.map((c) => c?.lines.length ?? 0)) };
  };
  it('has columns wide enough for the longest text of each to stay on one line', async () => {
    expect((await lines([['Name of the sample', 'Amount used'], ['The longest name of them all', '95']])).lines).toEqual([[1, 1], [1, 1]]);
  }, 60000);
  it('that is too wide for the page keeps its short texts on one line', async () => {
    const got = await lines([[Array(60).fill('word').join(' '), 'Amount used']]);
    expect(got.lines[0][0]).toBeGreaterThan(1);
    expect(got.lines[0][1]).toBe(1);
    // (Letter paper with margins of an inch: 6.5 inches of text)
    expect(got.wide).toBeLessThanOrEqual(6.5 * 72);
  }, 60000);
});

describe('A list copied from Word', () => {
  const item = (n: string, text: string) => `<p style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">${n}<span>&nbsp;&nbsp; </span></span>${text}</p>`;
  const markers = (...ns: string[]) => { const paras = htmlToRich(ns.map((n) => item(n, 'One')).join(''))!.paras; return listMarkers(paras).map((m) => (typeof m === 'string' ? m : (m as { text?: string } | null)?.text)); };
  it('keeps numbers in square brackets as numbers', () => {
    expect(markers('[1]', '[2]')).toEqual(['[1]', '[2]']);
    expect(markers('[4]', '[5]')).toEqual(['[4]', '[5]']);
    expect(markers('(1)', '(2)')).toEqual(['(1)', '(2)']);
    // (what is no number in brackets stays a bullet)
    for (const n of ['1]', '[5)', '[S1]', '[1.', '[1]a', '[lvx]']) expect(htmlToRich(item(n, 'One'))!.paras[0].list).toBe('bullet');
    expect(htmlToRich(item('·', 'One'))!.paras[0].list).toBe('bullet');
  });
});

describe('Text cut from a header and pasted into a footer', () => {
  it('takes its bookmark along', () => {
    const d = newDocument();
    const hf = () => ({ ...d.hf, bodies: { header: { runs: [{ text: 'Left' }], paras: [{ marks: ['Moved', 'Stays'] }] } } });
    const t = { ...d, runs: [{ text: 'A\nB' }], paras: [{ section: { kind: 'nextPage', hf: hf() } }, {}], hf: hf() } as unknown as DocText;
    const now = withoutTaken(t, [{ marks: ['Moved'] }, {}]);
    expect(now.hf.bodies!.header!.paras![0].marks).toEqual(['Stays']);
    expect(now.paras[0].section!.hf!.bodies!.header!.paras![0].marks).toEqual(['Stays']);
    expect(withoutTaken(t, [{ marks: ['Other'] }, {}])).toBe(t);
  });
  it('takes it along through Cut and Paste, and back with Undo', async () => {
    let clip: { text?: string; html?: string } = {};
    const bodies = { header: { runs: [{ text: 'Alpha one\nBeta two\nEnd' }], paras: [{ marks: ['A'] }, { marks: ['B'] }, {}] }, footer: { runs: [{ text: 'Foot\nLast' }], paras: [{}, {}] } };
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], hf: { bodies } } as never, { readPaste: async () => clip });
    const p = dm as unknown as { startHf(page: number, kind: 'header' | 'footer'): boolean; stopBox(): void };
    const marks = () => (['header', 'footer'] as const).map((k) => f.t.hf.bodies![k]!.paras!.flatMap((x) => x.marks ?? []));
    const move = async (a: number, b: number) => {
      p.startHf(0, 'header');
      f.box!.ed.select(a, b);
      const set: Record<string, string> = {}, e = new Event('cut', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
      ta.dispatchEvent(e);
      clip = { text: set['text/plain'], html: set['text/html'] };
      p.stopBox();
      p.startHf(0, 'footer');
      f.box!.ed.select(4, 4);
      await dm.paste(null);
      p.stopBox();
    };
    // (from inside the first paragraph to inside the second: the first one's stays)
    await move(6, 14);
    expect(marks()).toEqual([['A'], ['B']]);
    f.ed.undo(); f.ed.undo();
    expect(marks()).toEqual([['A', 'B'], []]);
  }, 60000);
  it('comes back whole with one Undo pressed while still in the footer, and goes again with Redo', async () => {
    let clip: { text?: string; html?: string } = {};
    const bodies = { header: { runs: [{ text: 'Alpha one\nBeta two\nEnd' }], paras: [{ marks: ['A'] }, { marks: ['B'] }, {}] }, footer: { runs: [{ text: 'Foot\nLast' }], paras: [{}, {}] } };
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], hf: { bodies } } as never, { readPaste: async () => clip });
    const p = dm as unknown as { startHf(page: number, kind: 'header' | 'footer'): boolean; stopBox(): void; undoStep(redo: boolean): void };
    const now = () => (['header', 'footer'] as const).map((k) => [rt.plainText(f.t.hf.bodies![k]!.runs), (f.t.hf.bodies![k]!.paras ?? []).flatMap((x) => x.marks ?? []).join()]);
    p.startHf(0, 'header');
    f.box!.ed.select(6, 14);
    const set: Record<string, string> = {}, e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    p.stopBox();
    p.startHf(0, 'footer');
    f.box!.ed.select(4, 4);
    f.box!.ed.type('!');
    const before = now();
    await dm.paste(null);
    const after = now();
    expect(after).not.toEqual(before);
    p.undoStep(false);
    expect(now()).toEqual(before);
    p.undoStep(true);
    expect(now()).toEqual(after);
  }, 60000);
  it('comes back a paste at a time with Undo when it is pasted twice, and figures put in twice too', async () => {
    let clip: { text?: string; html?: string } = {};
    const bodies = { header: { runs: [{ text: 'Alpha one\nBeta two\nEnd' }], paras: [{ marks: ['A'] }, { marks: ['B'] }, {}] }, footer: { runs: [{ text: 'Foot\nLast' }], paras: [{}, {}] } };
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Body' }], paras: [{}], hf: { bodies } } as never, { readPaste: async () => clip });
    const p = dm as unknown as { startHf(page: number, kind: 'header' | 'footer'): boolean; stopBox(): void; undoStep(redo: boolean): void; insertObject(o: unknown): number };
    const foot = () => { const b = f.t.hf.bodies!.footer!; return [b.runs.map((r) => (r.obj === undefined ? r.text : '#')).join(''), (b.paras ?? []).flatMap((x) => x.marks ?? []).join()]; };
    p.startHf(0, 'header');
    f.box!.ed.select(0, 14);
    const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    p.stopBox();
    for (const put of [() => dm.paste(null), async () => { p.insertObject({ kind: 'field', code: 'page' }); }]) {
      p.startHf(0, 'footer');
      f.box!.ed.select(4, 4);
      const seen = [foot()];
      await put();
      seen.push(foot());
      await put();
      seen.push(foot());
      expect(new Set(seen.map(String)).size).toBe(3);
      p.undoStep(false);
      expect(foot()).toEqual(seen[1]);
      p.undoStep(false);
      expect(foot()).toEqual(seen[0]);
      // (with nothing before them, one more puts neither back)
      if (seen[0][0] === 'Foot\nLast') { p.undoStep(false); expect(foot()).toEqual(seen[0]); }
      p.undoStep(true);
      expect(foot()).toEqual(seen[1]);
      p.undoStep(true);
      expect(foot()).toEqual(seen[2]);
      p.stopBox();
    }
  }, 60000);
});
