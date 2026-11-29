// @vitest-environment jsdom
//
// The chart pane in Document mode follows the text: when the chart's character is taken out of
// the text (Delete, Undo of the insert, Cut, any other edit) the pane closes by itself and writes
// nothing to a chart that is no longer there. (The document keeps the object itself until the
// file is saved, so the pane must look at the text, not only at the object list.)
import { describe, it, expect, afterEach } from 'vitest';
import { docMode, press } from './doc-mode-harness';
import { closeChartPane, flushChartPane, chartPaneBinding } from '../src/ui/chart-editor';
import { objectOffsets } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import type { DocumentMode } from '../src/ui/doc-mode';

type Private = { insertChart(): void };
const chartAt = (f: DocFile): number | undefined => objectOffsets(f.t.runs).get(Number(Object.keys(f.t.objects).find((k) => f.t.objects[Number(k)].kind === 'picture')));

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
});
