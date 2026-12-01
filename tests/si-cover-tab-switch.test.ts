// @vitest-environment jsdom
//
// Two SI tabs both showing their cover page (the same page of two projects): switching from one to
// the other with a cover box still focused must not carry its text into the other project's box.
import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { SiMode } from '../src/ui/si-mode';

function makeMode(): SiMode {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Record<string, unknown> = {
    flash: () => {}, hint: () => {}, changed: () => {},
    contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null),
    sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never);
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function newProject(name: string, title?: string): Promise<SiProject> {
  const p = await SiProject.create(new JournalFolder(new MemoryFolder(name)), name);
  if (title !== undefined) p.settings.title = title;
  return p;
}
const titleBox = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.si-page input[aria-label="Title"]')!;

describe('switching SI tabs with a cover box focused', () => {
  it('does not copy the typed text into the other project', async () => {
    const A = await newProject('A', 'Title A');
    const B = await newProject('B', 'Title B');
    const mode = makeMode();
    // (both tabs show the cover page: a project pick)
    const tabA = { id: 1, mode: 'si', name: 'Title A', si: A, sheetState: { pick: { kind: 'project' } } };
    const tabB = { id: 2, mode: 'si', name: 'Title B', si: B, sheetState: { pick: { kind: 'project' } } };
    mode.show(tabA as never);
    await tick(50);
    const box = titleBox();
    expect(box.value).toBe('Title A');
    box.focus();
    box.value = 'TYPED-IN-A';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    // (Ctrl+Tab does not blur the box)
    mode.show(tabB as never);
    await tick(900);
    await mode.saved(A);
    await mode.saved(B);
    // (B shows and keeps its own title)
    expect(titleBox().value).toBe('Title B');
    expect(B.settings.title).toBe('Title B');
    // (what was typed stays in its own project)
    expect(A.settings.title).toBe('TYPED-IN-A');
    // (the title saved after the switch renames its own tab, not the one now shown)
    expect(tabA.name).toBe('TYPED-IN-A');
    expect(tabB.name).toBe('Title B');
  });

  it('renames its own tab when the title is saved after a switch to another kind of tab', async () => {
    const A = await newProject('A3', 'Title A');
    const mode = makeMode();
    const tabA = { id: 1, mode: 'si', name: 'Title A', si: A, sheetState: { pick: { kind: 'project' } } };
    mode.show(tabA as never);
    await tick(50);
    const box = titleBox();
    box.focus();
    box.value = 'TYPED-IN-A';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    // (a drawing or document tab: no SI project shows; the save finishing then must not draw a tree of no project)
    mode.show(null);
    await tick(900);
    await mode.saved(A);
    expect(A.settings.title).toBe('TYPED-IN-A');
    expect(tabA.name).toBe('TYPED-IN-A');
  });

  it('still keeps the box and its text when the same page is drawn again in the same tab', async () => {
    const A = await newProject('A2');
    const mode = makeMode();
    const tab = { id: 1, mode: 'si', name: 'A2', si: A, sheetState: { pick: { kind: 'project' } } };
    mode.show(tab as never);
    await tick(50);
    const box = titleBox();
    box.focus();
    box.value = 'HALF-TYPED';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    mode.show(tab as never);
    await tick(50);
    expect(titleBox().value).toBe('HALF-TYPED');
    expect(document.activeElement).toBe(titleBox());
  });
});
