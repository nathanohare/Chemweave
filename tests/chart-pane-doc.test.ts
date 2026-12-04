// @vitest-environment jsdom
//
// The chart pane in Document mode follows the text: when the chart's character is taken out of
// the text (Delete, Undo of the insert, Cut, any other edit) the pane closes by itself and writes
// nothing to a chart that is no longer there. (The document keeps the object itself until the
// file is saved, so the pane must look at the text, not only at the object list.)
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { docMode, press, type } from './doc-mode-harness';
import { closeChartPane, flushChartPane, chartPaneBinding } from '../src/ui/chart-editor';
import { objectOffsets, objectRun, type DocText } from '../src/document/document';
import { newChartBox } from '../src/sheet/chart-box';
import * as rt from '../src/richtext';
import type { DocFile } from '../src/document/doc-file';
import type { DocumentMode } from '../src/ui/doc-mode';

type Private = { insertChart(): void };
const chartAt = (f: DocFile): number | undefined => objectOffsets(f.t.runs).get(Number(Object.keys(f.t.objects).find((k) => f.t.objects[Number(k)].kind === 'picture')));

/** Pick a chart type in the pane. */
const click = (k: string) => document.querySelector<HTMLButtonElement>(`#chart-pane .cpane-kinds [data-kind="${k}"]`)!.click();

async function withChart(): Promise<{ dm: DocumentMode; f: DocFile; ta: HTMLTextAreaElement }> {
  const h = await docMode({ runs: [{ text: 'Before. ' }], paras: [{}] });
  h.f.ed.setCaret(h.f.t.runs.reduce((n, r) => n + r.text.length, 0));
  (h.dm as never as Private).insertChart();
  return h;
}

describe('the chart pane in Document mode', () => {
  afterEach(() => closeChartPane());

  it('opens on an inserted chart', async () => {
    const { f } = await withChart();
    expect(chartAt(f)).toBeDefined();
    expect(chartPaneBinding()).not.toBeNull();
  }, 60000);

  it('closes when the chart is deleted from the text, and a later change writes nothing', async () => {
    const { f, ta } = await withChart();
    const at = chartAt(f)!;
    const before = f.t;
    f.ed.select(at, at + 1);
    press(ta, 'Delete');
    // (the object is still kept in the list until the file is saved)
    expect(chartAt(f)).toBeUndefined();
    expect(Object.values(f.t.objects).some((o) => o.kind === 'picture')).toBe(true);
    expect(f.t).not.toBe(before);
    expect(chartPaneBinding()).toBeNull();
    expect(document.getElementById('chart-pane')!.hidden).toBe(true);
  }, 60000);

  it('writes nothing to the deleted chart: a change still waiting is dropped, not put on a ghost', async () => {
    const { f, ta } = await withChart();
    // a change made in the pane that has not reached the page yet
    document.querySelector<HTMLButtonElement>('#chart-pane .cpane-kinds [data-kind="line"]')!.click();
    const at = chartAt(f)!;
    f.ed.select(at, at + 1);
    press(ta, 'Delete');
    const after = f.t;
    flushChartPane();
    closeChartPane();
    expect(f.t).toBe(after);
  }, 60000);

  it('closes when Undo takes the inserted chart back', async () => {
    const { dm, f } = await withChart();
    expect(chartPaneBinding()).not.toBeNull();
    dm.run('undo');
    expect(chartAt(f)).toBeUndefined();
    expect(chartPaneBinding()).toBeNull();
  }, 60000);

  it('stays closed when Redo brings the chart back', async () => {
    const { dm, f } = await withChart();
    dm.run('undo');
    dm.run('redo');
    expect(chartAt(f)).toBeDefined();
    expect(chartPaneBinding()).toBeNull();
  }, 60000);

  describe('a chart inside a table cell or a text box', () => {
    type Boxes = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; stopBox(): void; editChart(id: number): void };
    const FFFC = String.fromCharCode(0xfffc);
    const flashes: string[] = [];
    beforeEach(() => { flashes.length = 0; });
    /** A document of "Before." and a table (object 2) whose cell B1 holds "Yield " and a chart (object 3), and a text box (object 4) holding "Box " and a chart (object 5). */
    async function withBoxedCharts() {
      const chart = (): DocText['objects'][number] => ({ kind: 'picture', src: 'data:image/png;base64,AA==', w: 240, h: 144, px: { w: 320, h: 192 }, chart: newChartBox('column', 240, 144) });
      const h = await docMode({
        runs: [{ text: 'Before. ' }], paras: [{}],
        objects: {
          2: { kind: 'table', table: { cols: [300, 300], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield ' }, objectRun(3, {})] }]], head: 1 } },
          3: chart(),
          4: { kind: 'textbox', runs: [{ text: 'Box ' }, objectRun(5, {})], w: 300 },
          5: chart(),
        } as never,
      }, { flash: (m: string) => { flashes.push(m); } });
      h.f.ed.update({ ...h.f.t, runs: [...h.f.t.runs, objectRun(2, {}), { text: ' ' }, objectRun(4, {})] }, 'Insert');
      return { ...h, p: h.dm as never as Boxes };
    }
    const cellText = (f: DocFile) => rt.plainText((f.t.objects[2] as unknown as { table: { rows: { runs: never }[][] } }).table.rows[0][1].runs);
    const boxText = (f: DocFile) => rt.plainText((f.t.objects[4] as unknown as { runs: never }).runs);
    /** The pane's Delete Chart (its settings are drawn a frame later, which these tests do not wait for): the pane lets go of the chart, then asks the page to delete it. */
    const deleteChart = () => { const b = chartPaneBinding()!; closeChartPane(); b.remove(); };

    it('the page\'s own Delete takes a chart out of a table cell being typed in (what the pane\'s must match)', async () => {
      const { p, f, ta } = await withBoxedCharts();
      p.startCell(2, 0, 1);
      const ed = f.box!.ed;
      expect(cellText(f)).toBe(`Yield ${FFFC}`);
      ed.select(6, 7);
      press(ta, 'Delete');
      expect(cellText(f)).toBe('Yield ');
    }, 60000);

    it('Delete Chart in the pane takes a chart out of a table cell as one step of Undo, and Undo brings it back', async () => {
      const { dm, p, f } = await withBoxedCharts();
      p.startCell(2, 0, 1);
      p.editChart(3);
      expect(chartPaneBinding()).not.toBeNull();
      deleteChart();
      expect(flashes.join(' ')).not.toMatch(/press Delete/);
      expect(cellText(f)).toBe('Yield ');
      expect(chartPaneBinding()).toBeNull();
      dm.run('undo');
      expect(cellText(f)).toBe(`Yield ${FFFC}`);
    }, 60000);

    it('Delete Chart after typing in the cell is a step of its own: one Undo brings back the chart and keeps the typing', async () => {
      const { dm, p, f, ta } = await withBoxedCharts();
      p.startCell(2, 0, 1);
      f.box!.ed.setCaret(5);
      type(ta, 'x');
      expect(cellText(f)).toBe(`Yieldx ${FFFC}`);
      p.editChart(3);
      deleteChart();
      expect(cellText(f)).toBe('Yieldx ');
      dm.run('undo');
      expect(cellText(f)).toBe(`Yieldx ${FFFC}`);
      dm.run('undo');
      expect(cellText(f)).toBe(`Yield ${FFFC}`);
    }, 60000);

    // (Checked, not a fix: the cell's own typing history and the page's steps are two lists, so a chart change made
    // between two bursts of typing shows up in the middle of Undo as "x" coming back once; nothing is lost.)
    it('a chart change made while a cell is being typed in loses nothing: Ctrl+Z goes back to how it was, and Ctrl+Y returns to the last change', async () => {
      const { dm, p, f, ta } = await withBoxedCharts();
      const kindNow = () => { const o = f.t.objects[3]; return o.kind === 'picture' ? o.chart?.chart.kind : undefined; };
      const state = () => `${cellText(f).replace(FFFC, '#')}|${kindNow()}`;
      const first = state();
      p.startCell(2, 0, 1);
      f.box!.ed.setCaret(5);
      type(ta, 'x');
      p.editChart(3);
      click('line');
      flushChartPane();
      type(ta, 'y');
      const last = state();
      expect(last).toBe('Yieldxy #|line');
      for (let n = 0; n < 6; n++) dm.run('undo');
      expect(state()).toBe(first);
      for (let n = 0; n < 6; n++) dm.run('redo');
      expect(state()).toBe(last);
    }, 60000);

    it('Delete Chart in the pane works when the cell is not being typed in any more', async () => {
      const { p, f } = await withBoxedCharts();
      p.startCell(2, 0, 1);
      p.editChart(3);
      p.stopBox();
      expect(f.box).toBeNull();
      deleteChart();
      expect(cellText(f)).toBe('Yield ');
    }, 60000);

    it('Delete Chart in the pane takes a chart out of a text box', async () => {
      const { dm, p, f } = await withBoxedCharts();
      p.startBox(4);
      p.editChart(5);
      deleteChart();
      expect(boxText(f)).toBe('Box ');
      dm.run('undo');
      expect(boxText(f)).toBe(`Box ${FFFC}`);
    }, 60000);

    it('Delete Chart in the pane takes a chart out of the text while another box is being typed in', async () => {
      const { dm, p, f } = await withBoxedCharts();
      // a chart in the text itself, and the cell open
      const at = f.t.runs.reduce((n, r) => n + r.text.length, 0);
      f.ed.setCaret(at);
      (dm as never as { insertChart(): void }).insertChart();
      const id = Number(Object.keys(f.t.objects).find((k) => !['2', '3', '4', '5'].includes(k) && f.t.objects[Number(k)].kind === 'picture'));
      const inText = () => objectOffsets(f.t.runs).get(id);
      expect(inText()).toBeDefined();
      p.startCell(2, 0, 1);
      expect(f.box).not.toBeNull();
      p.editChart(id);
      deleteChart();
      expect(inText()).toBeUndefined();
      expect(flashes.join(' ')).not.toMatch(/press Delete/);
    }, 60000);
  });

  describe('Undo and Redo with a change still waiting in the pane (the 350 ms before it reaches the page)', () => {
    afterEach(() => { vi.useRealTimers(); });
    const kindOf = (f: DocFile): string | undefined => {
      const o = Object.values(f.t.objects).find((x) => x.kind === 'picture' && x.chart);
      return o?.kind === 'picture' ? o.chart?.chart.kind : undefined;
    };
    const click = (k: string) => document.querySelector<HTMLButtonElement>(`#chart-pane .cpane-kinds [data-kind="${k}"]`)!.click();

    for (const how of ['ribbon', 'key'] as const) {
      it(`${how === 'ribbon' ? 'the ribbon or menu Undo' : 'Ctrl+Z in the page'} puts the waiting change on the page first, so it is one step that is then undone (Redo stays)`, async () => {
        const { dm, f, ta } = await withChart();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        click('line');
        vi.advanceTimersByTime(400);
        expect(kindOf(f)).toBe('line');
        // a second change, undone before it has reached the page
        click('area');
        if (how === 'ribbon') dm.run('undo'); else press(ta, 'z', { ctrlKey: true });
        expect(kindOf(f)).toBe('line');
        // (the waiting change must not land after the Undo and take Redo away)
        vi.advanceTimersByTime(1000);
        expect(kindOf(f)).toBe('line');
        expect(dm.canUndo(true)).toBe(true);
        if (how === 'ribbon') dm.run('redo'); else press(ta, 'y', { ctrlKey: true });
        expect(kindOf(f)).toBe('area');
      }, 60000);
    }
  });
});
