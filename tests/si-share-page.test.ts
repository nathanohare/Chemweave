// @vitest-environment jsdom
// The SI page while others' changes to a shared project wait for what is typed in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
import { SiMode } from '../src/ui/si-mode';

const real = Date.now;
let ahead = 0;
beforeEach(() => { ahead = 0; vi.spyOn(Date, 'now').mockImplementation(() => real() + ahead); });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

async function open() {
  document.body.innerHTML = '<div id="work"></div>';
  localStorage.setItem('si.livePreview', 'off');
  const host: Record<string, unknown> = { contentsOf: () => null, pictureOf: () => '', analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null };
  const m = new SiMode(new Proxy(host, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
  const project = async (title: string): Promise<SiProject> => { const p = await SiProject.create(new JournalFolder(new MemoryFolder(title)), title); p.settings.title = title; await p.saveSettings(); return p; };
  const p = await project('Before'), other = await project('Other');
  const show = (x: SiProject, id: number): void => m.show({ id, mode: 'si', name: 'x', si: x, sheetState: { pick: { kind: 'project' } } } as never);
  show(p, 1); await new Promise((r) => { setTimeout(r, 100); });
  const box = (): HTMLInputElement => document.querySelector('.si-page input[aria-label="Title"]')!;
  const type = (v: string): void => { box().focus(); box().value = v; box().dispatchEvent(new Event('input', { bubbles: true })); };
  return { m, p, other, show, box, type, isBusy: () => m.screenOf(p, () => false).isBusy() };
}

describe('others’ changes to a shared project', () => {
  it('wait for typing that changed nothing only until it has stopped', async () => {
    const { m, p, type, isBusy } = await open();
    type('Befor'); type('Before');
    expect([m.settleTyping(p, true), isBusy()]).toEqual([false, true]);
    ahead = 5000;
    expect([isBusy(), m.settleTyping(p, true), isBusy(), m.settleTyping(p, true)]).toEqual([true, true, false, false]);
  });

  it('without AutoSave, wait until the box typed in is left', async () => {
    const { m, p, box, type, isBusy } = await open();
    type('Half a ti'); ahead = 5000;
    expect([m.settleTyping(p, false), isBusy()]).toEqual([false, true]);
    box().blur();
    expect([m.settleTyping(p, false), isBusy()]).toEqual([true, false]);
    await m.saved(p);
    expect(p.settings.title).toBe('Half a ti');
  });

  it('leave the page of another tab alone that shows by the time they are in', async () => {
    const { m, p, other, show, box } = await open();
    box().focus();
    let to: ReturnType<typeof vi.spyOn> | undefined;
    await m.takeIn(p, async () => { show(other, 2); to = vi.spyOn((m as unknown as { page: HTMLElement }).page, 'scrollTop', 'set'); return true; });
    expect(m.project).toBe(other);
    expect(to).not.toHaveBeenCalled();
  });
});
