// @vitest-environment jsdom
//
// Review fixes for batch 819 (B) in the Diagram and Energy Diagram windows. Tests marked
// "(sibling)" fail on the code before batch 819; the others cover gaps in the batch's own fixes.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Doc, type Contents } from '../src/model';
import { newDiagram } from '../src/design/diagrams';
import { askDiagram } from '../src/ui/diagram-dialog';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { document.body.replaceChildren(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

const chain = (): Contents => {
  const d = new Doc();
  d.edit('Chain', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14, 8, 6).id, 1); });
  return d.contents();
};

describe('a structure pasted for a Diagram item while the items change', () => {
  // Opens the window on `text`, asks to paste a structure for item `at`, runs `meanwhile` while the
  // clipboard is read, then gives the structure; returns the structures saved, by item number.
  const pasteWhile = async (text: string, at: number, meanwhile: (d: HTMLDialogElement) => void) => {
    let answer: (c: Contents) => void = () => {};
    let saved: Record<string, Contents> | undefined;
    const pending = askDiagram(newDiagram('process', text), {
      preview: () => '', scale: 1,
      structures: {},
      structureHooks: { edit: async () => null, paste: () => new Promise<Contents>((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: () => {} },
      onSaveStructures: (s) => { saved = s; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    // (an item with no structure opens its menu on a right-click)
    dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[at].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    [...dlg.querySelector<HTMLElement>('.popup-menu')!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Paste Structure')!.click();
    await tick();
    meanwhile(dlg);
    answer(chain());
    await tick();
    const has = [...dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')].map((b) => b.classList.contains('has-struct'));
    const note = dlg.textContent ?? '';
    submit(dlg);
    await pending;
    return { saved: Object.keys(saved ?? {}), has, note };
  };
  const del = (d: HTMLDialogElement, i: number) => d.querySelectorAll<HTMLButtonElement>('[data-act="delete-row"]')[i].click();
  const add = (d: HTMLDialogElement) => d.querySelector<HTMLButtonElement>('[data-act="add-row"]')!.click();

  it('goes to its item when an item before it is removed', async () => {
    const r = await pasteWhile('Reactant\nIntermediate\nProduct', 2, (d) => del(d, 0));
    expect(r.has).toEqual([false, true]);
    expect(r.saved).toEqual(['2']);
  });
  it('is not put on another item with the same name when its item is removed and one is added', async () => {
    const r = await pasteWhile('Step\nStep\nStep', 0, (d) => { del(d, 0); add(d); });
    expect(r.has).toEqual([false, false, false]);
    expect(r.saved).toEqual([]);
    expect(r.note).toMatch(/not added: its item was removed/);
  });
  it('goes to its item when items are only added after it', async () => {
    const r = await pasteWhile('Reactant\nProduct', 1, (d) => add(d));
    expect(r.has).toEqual([false, true, false]);
    expect(r.saved).toEqual(['2']);
  });
});
