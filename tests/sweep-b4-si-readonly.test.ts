// @vitest-environment jsdom
//
// SI projects open read-only (bug sweep, batch 4): the page's text boxes can be read and copied,
// the cover page's buttons lock when a project becomes read-only while open, navigation commands
// work, and a table resize from the Live Preview is not made under another project's tab.
import { beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder, journalOf } from '../src/si/journal';
import { SiMode } from '../src/ui/si-mode';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
function exampleFolder(name: string): MemoryFolder {
  const f = new MemoryFolder(name);
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  return f;
}
async function openProject(name = 'Example', readOnly = false): Promise<SiProject> {
  return SiProject.open(new JournalFolder(exampleFolder(name)), { readOnly });
}
const flashes: string[] = [];
function makeMode(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: (m: string) => { flashes.push(m); }, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}
interface FakeTab { id: number; mode: string; name: string; si: SiProject; sheetState: unknown }
const tabOf = (p: SiProject, id = 1): FakeTab => ({ id, mode: 'si', name: p.title, si: p, sheetState: null });
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
beforeEach(() => { flashes.length = 0; });

describe('a read-only SI project’s page', () => {
  it('its text boxes are read-only, not disabled: their text can be selected and copied', async () => {
    const p = await openProject('ro', true);
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'compound', id: p.compounds[0].id } };
    mode.show(tab as never);
    await tick(50);
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.si-page .si-parts input')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.readOnly && !i.disabled)).toBe(true);
  });

  it('a rich text box can be focused, so the ribbon’s Select All selects its text', async () => {
    const p = await openProject('ro2', true);
    const mode = makeMode();
    const tab = tabOf(p);
    mode.show(tab as never);
    await tick(80);
    const box = document.querySelector<HTMLElement>('.si-page .si-rich');
    expect(box).toBeTruthy();
    expect(box!.contentEditable).toBe('false');
    expect(box!.tabIndex).toBe(0);
    box!.textContent ||= 'Placeholder text';
    box!.focus();
    box!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await mode.run('select-all');
    const sel = getSelection()!;
    expect(sel.rangeCount).toBe(1);
    expect(box!.contains(sel.getRangeAt(0).startContainer)).toBe(true);
    expect(sel.toString()).toBe(box!.textContent);
    expect(flashes.some((m) => /Click in a text box/.test(m))).toBe(false);
  });

  it('navigation commands (Manuscript Check, Manage References, Page Setup) are not refused', async () => {
    const p = await openProject('ro3', true);
    const mode = makeMode();
    mode.show(tabOf(p) as never);
    await tick(50);
    for (const cmd of ['manuscript-check', 'manage-references', 'cover-page']) await mode.run(cmd);
    expect(flashes.filter((m) => /open read-only/.test(m))).toEqual([]);
  });

  it('a project that becomes read-only while it is shown locks its cover page’s buttons', async () => {
    const p = await openProject('ro4');
    const mode = makeMode();
    const tab = tabOf(p);
    tab.sheetState = { pick: { kind: 'project' } };
    mode.show(tab as never);
    await tick(80);
    const cover = document.querySelector('.si-front')!;
    expect(cover).toBeTruthy();
    const buttons = [...cover.querySelectorAll<HTMLButtonElement>('button')];
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.some((b) => !b.disabled)).toBe(true);
    p.readOnly = true;
    mode.readOnlyNow(p);
    await tick(30);
    expect([...cover.querySelectorAll<HTMLButtonElement>('button')].every((b) => b.disabled)).toBe(true);
  });
});

describe('a column border resized in the Live Preview while another tab is shown', () => {
  it('is not written or put under the other project’s Undo', async () => {
    const a = await openProject('A');
    const b = await openProject('B');
    const mode = makeMode();
    mode.show(tabOf(a, 1) as never);
    await tick(50);
    const s = a.sections.find((x) => x.name === 'Reaction Optimization')!;
    const before = await a.folder.readText(`${s.folder}/tables/t-1ece4eb2.json`);
    const resize = (mode as unknown as { resizeColumns(p: SiProject, ref: unknown, c: unknown): Promise<void> }).resizeColumns(a, { obj: 1, folder: s.folder, id: 't-1ece4eb2' }, { widths: [100, 100, 100, 100, 100, 100], shift: { col: 0, by: 10 } });
    // (another project's tab is shown while the resize waits for the text boxes to be saved)
    mode.show(tabOf(b, 2) as never);
    await resize;
    await tick(50);
    expect(await a.folder.readText(`${s.folder}/tables/t-1ece4eb2.json`)).toBe(before);
    expect(journalOf(b.folder)?.history(false) ?? null).toBeNull();
  });
});
