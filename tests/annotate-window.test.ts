// @vitest-environment jsdom
// Developer ▸ Annotate Window: which part a drawn box names, the copied list, and that marking never
// runs the clicked command.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnnotateWindow, notesText, partForBox } from '../src/ui/annotate-window';

const q = (sel: string): Element => document.querySelector(sel)!;
function rect(el: Element, left: number, top: number, width: number, height: number): void {
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
}
afterEach(() => { document.body.innerHTML = ''; document.documentElement.className = ''; });

describe('partForBox', () => {
  it('names the button a small box sits on, and the group a box drawn round two buttons', () => {
    document.body.innerHTML = `<div class="rb-group" id="g"><button id="a">Cut</button><button id="b">Copy</button><div class="rb-label">Clipboard</div></div>`;
    rect(q('#g'), 0, 0, 200, 60); rect(q('#a'), 10, 10, 50, 24); rect(q('#b'), 70, 10, 50, 24);
    const at = (x: number): Element[] => (x < 65 ? [q('#a'), q('#g')] : [q('#b'), q('#g')]);
    expect(partForBox(at, { left: 12, top: 12, width: 20, height: 10 })).toBe(q('#a'));
    // spans both buttons: centered on the gap's right side, but only the group holds 80% of it
    expect(partForBox(at, { left: 8, top: 8, width: 116, height: 28 })).toBe(q('#g'));
  });
});

describe('notesText', () => {
  it('numbers each mark, names it, and adds its note', () => {
    document.body.innerHTML = `<div class="ribbon" aria-label="Canvas"><div class="rb-group"><button data-cmd="paste">Paste</button><div class="rb-label">Clipboard</div></div></div>`;
    const t = notesText([{ el: q('[data-cmd]'), box: null, note: 'Make this bigger ' }, { el: q('.rb-group'), box: { x: 1, y: 2, w: 30, h: 10 }, note: '' }], 'Chemweave 0.1, Canvas mode');
    const lines = t.split('\n');
    expect(lines[0]).toBe('Chemweave 0.1, Canvas mode');
    expect(lines[2]).toMatch(/^1\. Button "Paste" in the Clipboard group of the ribbon \(Canvas mode\)\. Find it with \[data-cmd="paste"\]/);
    expect(lines[3]).toBe('   Note: Make this bigger');
    expect(lines[4]).toMatch(/^2\. An area of 30 × 10 px, 1 px from the left and 2 px from the top of: Ribbon Group "Clipboard" in the ribbon/);
  });
});

describe('AnnotateWindow', () => {
  it('marks a clicked part without running its command, takes notes, undoes with Ctrl+Z and copies', () => {
    document.body.innerHTML = `<button id="b" title="Delete">Delete</button>`;
    const ran = vi.fn();
    q('#b').addEventListener('click', ran);
    const copy = vi.fn();
    const aw = new AnnotateWindow({ copy, context: () => 'ctx' });
    aw.start();
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [q('#b')];
    const ev = (type: string): void => { window.dispatchEvent(new PointerEvent(type, { clientX: 5, clientY: 5, button: 0, bubbles: true, cancelable: true })); };
    ev('pointerdown'); ev('pointerup');
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(ran).not.toHaveBeenCalled();
    expect(aw.list).toHaveLength(1);
    expect(q('.anw-name').textContent).toBe('Button “Delete”');
    const input = q('.anw-note input') as HTMLInputElement;
    input.value = 'too wide';
    input.dispatchEvent(new Event('input'));
    // typing in the note never reaches the app's shortcuts (main.ts calls handleKey before them)
    const zInNote = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    Object.defineProperty(zInNote, 'target', { value: input });
    expect(aw.handleKey(zInNote)).toBe(true);
    expect(aw.list).toHaveLength(1);
    (q('.anw-bar .uii-primary') as HTMLButtonElement).click();
    expect(copy).toHaveBeenCalledWith(expect.stringContaining('Note: too wide'));
    input.blur();
    aw.handleKey(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true }));
    expect(aw.list).toHaveLength(0);
    aw.handleKey(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(aw.on).toBe(false);
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(ran).toHaveBeenCalledOnce();
  });
});

describe('AnnotateWindow, round 2', () => {
  it('keeps right and middle presses from the app, and Esc in a note finishes; Ctrl+Z in an empty note removes it', () => {
    document.body.innerHTML = `<button id="b">Cut</button>`;
    const seen = vi.fn();
    document.addEventListener('pointerdown', seen, true);
    const anw = new AnnotateWindow({ copy: () => {}, context: () => '' });
    anw.start();
    for (const button of [1, 2]) q('#b').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button }));
    expect(seen).not.toHaveBeenCalled();
    anw.add(q('#b'));
    const note = document.querySelector<HTMLInputElement>('.anw-mark input')!;
    const key = (init: KeyboardEventInit): KeyboardEvent => {
      const e = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
      Object.defineProperty(e, 'target', { value: note });
      anw.handleKey(e);
      return e;
    };
    key({ key: 'z', ctrlKey: true });
    expect(document.querySelectorAll('.anw-mark').length).toBe(0);
    anw.add(q('#b'));
    key({ key: 'Escape' });
    expect(anw.on).toBe(false);
    document.removeEventListener('pointerdown', seen, true);
  });
});

describe('AnnotateWindow, round 3', () => {
  it('works its own buttons from the keyboard, never marks the page, and keeps a gone part\'s number and note', () => {
    document.body.innerHTML = `<div id="m" role="menu"><button id="b">Cut</button></div><button id="c">Copy</button>`;
    const copy = vi.fn();
    const anw = new AnnotateWindow({ copy, context: () => 'ctx' });
    anw.start();
    const done = Array.from(document.querySelectorAll<HTMLButtonElement>('.anw-bar button')).find((b) => b.textContent === 'Done')!;
    const e = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true });
    Object.defineProperty(e, 'target', { value: done });
    anw.handleKey(e);
    // left to the button, whose click Enter then makes
    expect(e.defaultPrevented).toBe(false);
    // a click on empty page marks nothing
    const real = document.elementsFromPoint;
    document.elementsFromPoint = () => [document.body, document.documentElement];
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 }));
    expect(document.querySelectorAll('.anw-mark').length).toBe(0);
    document.elementsFromPoint = real;
    anw.add(q('#b'), null, 'too wide');
    anw.add(q('#c'));
    q('#m').remove();
    (Array.from(document.querySelectorAll<HTMLButtonElement>('.anw-bar button')).find((b) => b.textContent === 'Copy Notes'))!.click();
    const text: string = copy.mock.calls[0][0];
    expect(text).toMatch(/^1\. Button "Cut".*\(no longer in the window\)\n   Note: too wide\n2\. Button "Copy"/m);
    anw.stop();
  });
});
