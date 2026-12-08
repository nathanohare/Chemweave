// @vitest-environment jsdom
//
// A structure pasted for an item of the Diagram window while the items change (batch 819, B): it
// is not put on another item. Fails on the code before the fix.
import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { newDiagram } from '../src/design/diagrams';
import { askDiagram } from '../src/ui/diagram-dialog';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
afterEach(() => { document.body.replaceChildren(); });

const chain = (): Contents => {
  const d = new Doc();
  d.edit('Chain', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14, 8, 6).id, 1); });
  return d.contents();
};

describe('a structure pasted for a Diagram item', () => {
  it('is not put on another item when its item is removed while the clipboard is read', async () => {
    let answer: (c: Contents) => void = () => {};
    let saved: Record<string, Contents> | undefined;
    const pending = askDiagram(newDiagram('process', 'Reactant\nIntermediate\nProduct'), {
      preview: () => '', scale: 1,
      structures: { 1: chain() },
      structureHooks: { edit: async () => null, paste: () => new Promise<Contents>((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: () => {} },
      onSaveStructures: (s) => { saved = s; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[0].click();
    [...dlg.querySelector<HTMLElement>('.popup-menu')!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Paste Structure')!.click();
    await new Promise((r) => setTimeout(r, 0));
    // Reactant is removed while the paste waits: Intermediate is now the first item
    dlg.querySelectorAll<HTMLButtonElement>('[data-act="delete-row"]')[0].click();
    answer(chain());
    await new Promise((r) => setTimeout(r, 0));
    expect(dlg.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[0].classList.contains('has-struct')).toBe(false);
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await pending;
    expect(Object.keys(saved ?? {})).toEqual([]);
  });
});
