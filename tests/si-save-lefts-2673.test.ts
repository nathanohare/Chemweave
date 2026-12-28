// @vitest-environment jsdom
//
// Left from the review of the shared-project saves: a Found m/z fill that failed is tried again on a page left alone,
// and saying whose version stays works when the file leaves out an empty part that drawing the page puts in.
import './doc-mode-harness';
import { describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { flagsOf, type ChangedOutsideError, type Json, SiProject } from '../src/si/project';
import { makeMode, modalWindows } from './review-batch06-helpers';

modalWindows();

async function project() {
  const disk = new MemoryFolder('Example'), made = await SiProject.create(disk, 'Example'), s = await made.addSection('data', 'Data');
  await made.addCompound(s.id, undefined, 'Benzoic acid');
  const p = await SiProject.open(new JournalFolder(disk)), c = p.compounds[0]!, file = `${c.folder}/compound.json`;
  const read = async (): Promise<Json> => JSON.parse((await disk.readText(file))!) as Json;
  const outside = async (f: (x: Json) => void): Promise<void> => { const x = await read(); f(x); await disk.writeText(file, JSON.stringify(x)); };
  return { p, c, read, outside };
}
/** Yield changed there (no "flags" in the file), then here: the refusal. */
async function refused() {
  const w = await project();
  await w.p.setValue(w.c, 'yield', { percent: '40' });
  await w.outside((x) => { (x.values as Json).yield = { percent: '50' }; delete x.flags; });
  const e = await w.p.setValue(w.c, 'yield', { percent: '82' }).catch((x: unknown) => x) as ChangedOutsideError;
  return { ...w, e };
}

describe('the other version of a compound', () => {
  it('is taken although drawing the page has put an empty part in since', async () => {
    const { p, c, e, read } = await refused();
    flagsOf(c);
    p.takeTheirs(e);
    // (the value from before, typed again, is a change of its own now)
    await p.setValue(c, 'yield', { percent: '40' });
    expect((await read()).values).toMatchObject({ yield: { percent: '40' } });
  });

  it('is what a box’s value is known by after Cancel, so the old value typed again is saved', async () => {
    const { p, c, e, read } = await refused();
    const mode = makeMode() as unknown as { project: SiProject; whose(p: SiProject, e: ChangedOutsideError, mine: () => void, theirs: () => void): void };
    Object.defineProperty(mode, 'project', { value: p });
    mode.whose(p, e, () => {}, () => {});
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    await new Promise((r) => setTimeout(r, 0));
    await p.setValue(c, 'yield', { percent: '40' });
    expect((await read()).values).toMatchObject({ yield: { percent: '40' } });
  });
});

describe('a Found m/z fill that could not be saved', () => {
  it('is tried once more when the wait is over, though nothing else draws the page', async () => {
    const { p, c } = await project();
    await p.setValue(c, 'hrms', { reports: [{ file: 'report.txt' }] });
    vi.useFakeTimers();
    try {
      const mode = makeMode() as unknown as Record<string, unknown> & { paintReports(c: unknown): void };
      const page = document.createElement('div');
      page.innerHTML = '<div class="si-found-note"></div>';
      let tries = 0;
      Object.defineProperty(mode, 'project', { value: p });
      Object.defineProperty(mode, 'pick', { value: { kind: 'compound', id: c.id } });
      Object.assign(mode, {
        page,
        // (nothing was just undone)
        kept: () => ({ undone: new Map([[c.id, -1]]) }),
        reportMatch: async () => ({ file: 'report.txt', mz: 123.0441 }),
        saveFound: async () => { tries++; throw new Error('the file is locked'); },
        act: async (run: () => Promise<void>) => { await run().catch(() => {}); },
        check: () => {}, paintWarnings: () => {},
      });
      mode.paintReports(c);
      await vi.advanceTimersByTimeAsync(0);
      expect(tries).toBe(1);
      // (the draw at the end of the failed save, inside the wait)
      mode.paintReports(c);
      await vi.advanceTimersByTimeAsync(3100);
      expect(tries).toBe(2);
      // (and no more without something else drawing it)
      mode.paintReports(c);
      await vi.advanceTimersByTimeAsync(10000);
      expect(tries).toBeLessThanOrEqual(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
