// @vitest-environment jsdom
//
// The keys in a slide show while a window is open over the program: a question has them until it is
// answered, but a tool window left open behind the show (Symbol, a spreadsheet's) has none of them.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', () => ({ paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined }));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { askChoice } from '../src/ui/ask';
import { ToolWindow } from '../src/ui/tool-window';

const noop = () => undefined;
const ctx = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
// (jsdom has no dialog methods; the program's modal-guard marks a modal window .is-modal)
HTMLDialogElement.prototype.show = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; this.classList.add('is-modal'); };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
afterEach(() => document.body.replaceChildren());

type Keys = { onKey(e: KeyboardEvent): void };
const press = (p: unknown, key: string): KeyboardEvent => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  (p as Keys).onKey(e);
  return e;
};
function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide();
  return d;
}

describe('the keys of a slide show', () => {
  it('go to the show while a tool window is open behind it', async () => {
    new ToolWindow('Example').show();
    const p = new Presenter();
    await p.start(deckOf(3), 0, { windowed: true });
    press(p, 'ArrowRight');
    expect((p as unknown as { player: { i: number } }).player.i).toBe(1);
    press(p, 'Escape');
    expect(document.querySelector('.present')).toBeNull();
  });

  it('go to a question over it until it is answered', async () => {
    const p = new Presenter();
    await p.start(deckOf(3), 0, { windowed: true });
    const got = askChoice('Open This File?', 'Example', [{ value: 'cancel', label: 'Cancel', focus: true }, { value: 'open', label: 'Open' }], 'cancel');
    expect(press(p, 'Enter').defaultPrevented).toBe(false);
    expect((p as unknown as { player: { i: number } }).player.i).toBe(0);
    document.querySelector<HTMLButtonElement>('dialog.ask button')!.click();
    expect(await got).toBe('cancel');
    press(p, 'ArrowRight');
    expect((p as unknown as { player: { i: number } }).player.i).toBe(1);
    press(p, 'Escape');
  });

  it('go to presenter view in the same way', () => {
    const view = Object.create(PresenterView.prototype) as Record<string, unknown>;
    Object.assign(view, { root: document.body, typed: '' });
    new ToolWindow('Example').show();
    expect(press(view, '2').defaultPrevented).toBe(true);
    expect(view.typed).toBe('2');
    void askChoice('Open This File?', 'Example', [{ value: 'cancel', label: 'Cancel' }], 'cancel');
    expect(press(view, '3').defaultPrevented).toBe(false);
    expect(view.typed).toBe('2');
  });
});
