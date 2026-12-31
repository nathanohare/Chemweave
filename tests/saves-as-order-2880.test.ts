// @vitest-environment jsdom
//
// Two Save As one after another in a browser: the tab keeps the file asked for last (coordinators #2880, V3).
import { expect, it, vi } from 'vitest';
import { writeCdxml } from '../src/io/cdxml-write';
import type { FileHandle } from '../src/io/files';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';


it('Save As over the tab’s own file, slow to be looked at, does not take over after a later Save As', async () => {
  const measure = (t: string, s: number) => t.length * s * 0.5, d = new Doc();
  d.bulk(() => { d.addAtom(0, 0, 6); });
  const text = writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }), files = new Map([['a.cdxml', text]]), took: string[] = [];
  let go = (): void => {}, isSlow = false, looks = 0;
  const slow = new Promise<void>((r) => { go = r; });
  const handleOf = (name: string): FileHandle => {
    const h = {
      name, isSameEntry: async (o: unknown) => o === h,
      getFile: async () => { if (isSlow && name === 'a.cdxml') { looks++; await slow; } const t = files.get(name)!; return { lastModified: 7, size: t.length, arrayBuffer: async () => new TextEncoder().encode(t).buffer }; },
      createWritable: async () => { let held = ''; return { write: async (x: unknown) => { held = typeof x === 'string' ? x : new TextDecoder().decode(x as Uint8Array); }, close: async () => { files.set(name, held); took.push(name); } }; },
    };
    return h as unknown as FileHandle;
  };
  const own = handleOf('a.cdxml'), other = handleOf('b.cdxml'), host = new Doc();
  const ws = new Workspace(host, { leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure } as unknown as WorkspaceHooks);
  await ws.openBytes(new TextEncoder().encode(text), 'a.cdxml', { kind: 'handle', handle: own }, 'a.cdxml');
  host.edit('draw', () => { host.addAtom(40, 0); });
  ws.noteChange();
  const { active: tab } = ws, w = window as unknown as { showSaveFilePicker?: () => Promise<FileHandle> };
  isSlow = true;
  w.showSaveFilePicker = async () => own;
  const first = ws.saveAs(tab);
  await vi.waitFor(() => { expect(looks).toBeGreaterThan(0); });
  let isChosen = false;
  w.showSaveFilePicker = async () => { isChosen = true; return other; };
  const second = ws.saveAs(tab);
  await vi.waitFor(() => { expect(isChosen).toBe(true); });
  await new Promise((r) => { setTimeout(r, 20); });
  go();
  await Promise.all([first, second]);
  delete w.showSaveFilePicker;
  expect([took.sort(), tab.name, (tab.ref as { handle: FileHandle }).handle === other, tab.dirty]).toEqual([['a.cdxml', 'b.cdxml'], 'b.cdxml', true, false]);
});
