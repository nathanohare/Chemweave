// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 888), the parts that need a page: copying a picture
// or a blank figure, the Spelling and Grammar pane, dragging a group, the Navigation Pane's
// finds, the figure preview in Split, the status bar, Replace All's message, @mentions and the
// ruler.
import { describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun } from '../src/document/document';
import type { DocView } from '../src/ui/doc-view';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const copyEvent = () => {
  const e = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: vi.fn() } });
  return e;
};

describe('Copy ▸ a picture made smaller for the clipboard', () => {
  it('is known again by the size of the picture put on the clipboard', async () => {
    const copyPicture = vi.fn(async (_src: string, _crop: unknown, _turn: unknown, _shown: unknown, sized?: (px: { w: number; h: number }) => void) => { sized?.({ w: 4000, h: 4000 }); return 'Copied the picture.'; });
    const { dm, f, ta } = await docMode({ runs: [{ text: 'See ' }, objectRun(5, {}), { text: ' here.' }], paras: [{}], objects: { 5: { kind: 'picture', src: PNG, w: 300, h: 300, px: { w: 5000, h: 5000 } } } as never }, { copyPicture });
    f.ed.select(4, 5);
    ta.dispatchEvent(copyEvent());
    await settle();
    expect(copyPicture).toHaveBeenCalled();
    expect((dm as never as { clipPicture: unknown }).clipPicture).toEqual({ w: 4000, h: 4000 });
  }, 60000);
});

describe('Copy ▸ a blank figure', () => {
  it('leaves what was copied before for Paste, instead of the blank figure', async () => {
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const copyDrawingTold = vi.fn(async () => ({ message: 'There is nothing to copy.', onClipboard: false }));
    const flash = vi.fn();
    const { dm, f, ta } = await docMode({ runs: [{ text: 'See ' }, objectRun(5, {}), { text: ' here.' }], paras: [{}], objects: { 5: { kind: 'drawing', contents: empty } } as never }, { copyDrawingTold, copyDrawing: copyDrawingTold, lastCopyStamp: () => 7, flash });
    f.ed.select(4, 5);
    ta.dispatchEvent(copyEvent());
    await settle();
    expect((dm as never as { clipFigure: unknown }).clipFigure).toBeNull();
    expect(flash).toHaveBeenCalledWith('There is nothing to copy.');
  }, 60000);
  it('pastes the figure copied before it', async () => {
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const drawn = { ...empty, atoms: [{ id: 1, x: 0, y: 0, element: 'C' }] };
    const copyDrawingTold = vi.fn(async () => ({ message: 'Copied the structure.', onClipboard: true }));
    const readPaste = vi.fn(async () => ({ drawing: drawn, own: 7 }));
    const { dm, f, ta } = await docMode({ runs: [objectRun(5, {}), { text: ' and ' }, objectRun(6, {}), { text: '.' }], paras: [{}], objects: { 5: { kind: 'drawing', contents: drawn, alt: 'Figure A' }, 6: { kind: 'drawing', contents: empty, alt: 'Figure B' } } as never }, { copyDrawingTold, copyDrawing: copyDrawingTold, lastCopyStamp: () => 7, readPaste, flash: vi.fn() });
    f.ed.select(0, 1);
    ta.dispatchEvent(copyEvent());
    await settle();
    f.ed.select(6, 7);
    ta.dispatchEvent(copyEvent());
    await settle();
    // Paste at the end gives figure A, with its alt text, not a plain structure or the blank figure B
    f.ed.select(8, 8);
    await (dm as never as { paste(e: null): Promise<void> }).paste(null);
    const pasted = f.t.runs.filter((r) => r.obj !== undefined).map((r) => (f.t.objects[r.obj!] as { alt?: string }).alt);
    expect(pasted).toEqual(['Figure A', 'Figure B', 'Figure A']);
  }, 60000);
});

describe('Spelling and Grammar ▸ Ignore Once after the text is made shorter or longer', () => {
  it('still leaves the word ignored, and stops where the check began', async () => {
    const { DocFile } = await import('../src/document/doc-file');
    const { DocProofingUI } = await import('../src/ui/doc-proofing-ui');
    const { newDocument } = await import('../src/document/document');
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'aaa bbb ccc' }], paras: [{}] } as never);
    const words = ['aaa', 'bbb', 'ccc'];
    // (the misspelled words where they are now)
    const spell = (): [number, number][] => words.flatMap((w) => { const at = f.ed.text.indexOf(w); return at < 0 ? [] : [[at, at + 3] as [number, number]]; });
    const sp = { suggestions: (w: string) => [w.slice(0, 1)] };
    const ui = new DocProofingUI({ file: () => f, speller: () => sp as never, checks: () => ({ spell: spell(), issues: [] }), addWord() {}, ignoreWord() {}, show() {}, flash() {}, focus() {} });
    ui.grammar = false;
    f.ed.select(4, 4);
    ui.spelling();
    const click = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.proof-pane button')].find((b) => b.textContent === label)!.click();
    const shown = () => document.querySelector('.proof-pane mark')?.textContent ?? null;
    expect(shown()).toBe('bbb');
    click('Ignore Once');
    expect(shown()).toBe('ccc');
    click('Ignore Once');
    // round to the start: aaa, changed to "a"
    expect(shown()).toBe('aaa');
    click('Change');
    expect(f.ed.text).toBe('a bbb ccc');
    // bbb was ignored, and the check began there: done
    expect(shown()).toBeNull();
    expect(document.querySelector('.proof-pane')?.textContent).toMatch(/The check is done/);
  }, 60000);
  it('still leaves the word ignored after typing before it', async () => {
    const { DocFile } = await import('../src/document/doc-file');
    const { DocProofingUI } = await import('../src/ui/doc-proofing-ui');
    const { newDocument } = await import('../src/document/document');
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'aaa bbb ccc' }], paras: [{}] } as never);
    const words = ['aaa', 'bbb', 'ccc'];
    const spell = (): [number, number][] => words.flatMap((w) => { const at = f.ed.text.indexOf(w); return at < 0 ? [] : [[at, at + 3] as [number, number]]; });
    const sp = { suggestions: (w: string) => [w.slice(0, 1)] };
    const ui = new DocProofingUI({ file: () => f, speller: () => sp as never, checks: () => ({ spell: spell(), issues: [] }), addWord() {}, ignoreWord() {}, show() {}, flash() {}, focus() {} });
    ui.grammar = false;
    f.ed.select(4, 4);
    ui.spelling();
    const click = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.proof-pane button')].find((b) => b.textContent === label)!.click();
    const shown = () => document.querySelector('.proof-pane mark')?.textContent ?? null;
    click('Ignore Once');
    click('Ignore Once');
    expect(shown()).toBe('aaa');
    // typed at the start of the document, not in the pane: the pane looks again, and bbb and ccc stay ignored
    f.ed.fix([{ start: 0, end: 0, text: 'Then ' }], 'typing');
    click('Change');
    expect(shown()).toBe('aaa');
    click('Change');
    expect(f.ed.text).toBe('Then a bbb ccc');
    expect(shown()).toBeNull();
  }, 60000);
});

describe('Dragging ▸ a floating figure in a group', () => {
  it('anchors every member of the group to the paragraph the dragged one was dropped beside, undone in one step', async () => {
    const atom = { atoms: [{ id: 1, x: 0, y: 0, element: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] };
    const fig = (x: number) => ({ kind: 'drawing', contents: atom, float: { wrap: 'front', x, y: 0, group: 1 } });
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), objectRun(6, {}), { text: 'One\nTwo\nThree\nFour' }], paras: [{}, {}, {}, {}], objects: { 5: fig(0), 6: fig(100) } as never });
    const tops = f.layout().paraTops;
    const before = f.t;
    // moved down as one: the dragged figure's top beside the third paragraph, the other's beside the fourth
    const moved = { ...f.t, objects: { 5: { ...fig(0), float: { ...fig(0).float, y: tops[2].y - tops[0].y + 2 } }, 6: { ...fig(100), float: { ...fig(100).float, y: tops[3].y - tops[0].y + 2 } } } } as never;
    f.ed.update(moved, 'Move');
    const p = dm as never as { dragging: unknown; view: { scroller: HTMLElement } };
    p.dragging = { kind: 'move', id: 5, from: { x: 0, y: 0 }, float: {}, moved: true, others: [[6, {}]] };
    p.view.scroller.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    const third = f.ed.text.indexOf('Three');
    // both anchors at the start of the third paragraph, the dragged one first (and selected)
    expect(f.ed.text.slice(third - 2, third)).toBe('\uFFFC\uFFFC');
    expect(f.t.runs.map((r) => r.obj).filter((x) => x !== undefined)).toEqual([5, 6]);
    expect([f.ed.start, f.ed.end]).toEqual([third - 2, third - 1]);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);
});

describe('Navigation Pane ▸ searching', () => {
  it('shows the finds on the pages', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Dried, then dried again.' }], paras: [{}] });
    const p = dm as never as { nav: { host: { showFound(q: string | null): void } }; overlayNow(f: unknown): { found: [number, number][] } };
    p.nav.host.showFound('dried');
    expect(p.overlayNow(f).found).toEqual([[0, 5], [12, 17]]);
    p.nav.host.showFound(null);
    expect(p.overlayNow(f).found).toEqual([]);
  }, 60000);
});

describe('Convert to Figures ▸ the preview with the window split', () => {
  it('shows in both panes and goes from both when closed from the other', async () => {
    const { FigureOffer } = await import('../src/ui/doc-figure-offer');
    const a = { proposals: null } as unknown as DocView, b = { proposals: null } as unknown as DocView;
    let active = a;
    const pane = document.createElement('div');
    document.body.append(pane);
    const offer = new FigureOffer(pane, { view: () => active, views: () => [a, b], apply() {}, redraw() {}, flash() {} });
    const o = offer as never as { proposals: unknown; paint(): void; close(): void };
    o.proposals = [{ ids: [1], rect: { x1: 0, y1: 0, x2: 10, y2: 10 }, min: { x1: 0, y1: 0, x2: 10, y2: 10 }, page: 0, on: true }];
    o.paint();
    expect(a.proposals).toHaveLength(1);
    expect(b.proposals).toHaveLength(1);
    active = b;
    o.close();
    expect(a.proposals).toBeNull();
    expect(b.proposals).toBeNull();
  });
  it('shows in the pane of a split made while it shows', async () => {
    const { dm } = await docMode({ runs: [{ text: 'One' }], paras: [{}] });
    const p = dm as never as { views: DocView[]; setSplit(on: boolean): void };
    const shown = [{ rect: { x1: 0, y1: 0, x2: 10, y2: 10 }, on: true, label: 'Figure 1' }];
    p.views[0].proposals = shown;
    p.setSplit(true);
    expect(p.views).toHaveLength(2);
    expect(p.views[1].proposals).toEqual(shown);
  }, 60000);
});

describe('Status bar ▸ typing in a header', () => {
  it('shows the header\'s page, not the body caret\'s', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [{}, { pageBreak: true }] });
    f.ed.select(0, 0);
    const p = dm as never as { startHf(page: number, kind: 'header' | 'footer'): boolean; updateStatus(): void };
    expect(f.layout().pages).toHaveLength(2);
    p.startHf(1, 'header');
    expect(f.box?.hf?.page).toBe(1);
    p.updateStatus();
    expect(document.querySelector('#doc-status')?.textContent).toMatch(/^Page 2 of 2/);
  }, 60000);
});

describe('Review ▸ the status bar\'s word count with tracked changes', () => {
  it('follows the markup view, as Word Count does', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const del = 'del|Researcher|2026-01-01T00:00:00Z';
      const { dm, f } = await docMode({ runs: [{ text: 'one two ' }, { text: 'three four', rev: del }], paras: [{}] });
      const p = dm as never as { updateStatus(): void };
      const words = () => { p.updateStatus(); vi.advanceTimersByTime(400); return /(\d+) words?/.exec(document.querySelector('#doc-status')?.textContent ?? '')?.[1]; };
      f.review = { mode: 'none' };
      expect(words()).toBe('2');
      f.review = { mode: 'simple' };
      expect(words()).toBe('2');
      f.review = { mode: 'all' };
      expect(words()).toBe('4');
    } finally { vi.useRealTimers(); }
  }, 60000);
});

describe('Find and Replace ▸ Replace All\'s message', () => {
  it('says one match, and "it"', async () => {
    const { DocFile } = await import('../src/document/doc-file');
    const { DocFind } = await import('../src/ui/doc-find');
    const { newDocument } = await import('../src/document/document');
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'Dried in vacuo overnight.' }], paras: [{}] } as never);
    const parent = document.createElement('div');
    document.body.append(parent);
    const flash = vi.fn();
    const find = new DocFind(parent, { file: () => f, focus: () => {}, flash, redraw: () => {} });
    find.show(true);
    (parent.querySelector('.df-find') as HTMLInputElement).value = 'vacuo';
    find.refresh();
    (parent.querySelector('.df-with') as HTMLInputElement).value = 'air';
    (parent.querySelector('[data-act="all"]') as HTMLButtonElement).click();
    expect(f.ed.text).toBe('Dried in air overnight.');
    expect(flash).toHaveBeenCalledWith('Replaced one match. Ctrl+Z restores it.');
  });
  it('says "them" for the style of several matches changed', async () => {
    const { DocFile } = await import('../src/document/doc-file');
    const { DocFind } = await import('../src/ui/doc-find');
    const { newDocument } = await import('../src/document/document');
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'in vacuo, then in vacuo again.' }], paras: [{}] } as never);
    const parent = document.createElement('div');
    document.body.append(parent);
    const flash = vi.fn();
    const find = new DocFind(parent, { file: () => f, focus: () => {}, flash, redraw: () => {} });
    find.show(true);
    (parent.querySelector('.df-find') as HTMLInputElement).value = 'vacuo';
    find.refresh();
    (find as never as { look: { italic: boolean } }).look = { italic: true };
    (parent.querySelector('[data-act="all"]') as HTMLButtonElement).click();
    expect(flash).toHaveBeenCalledWith('Changed the style of 2 matches. Ctrl+Z restores them.');
  });
});

describe('Comments ▸ the @mention list', () => {
  it('does not replace text after a moved cursor and uses the native undoable edit', async () => {
    const { mentionPicker } = await import('../src/ui/comment-cards');
    const holder = document.createElement('div');
    const ta = document.createElement('textarea');
    holder.append(ta);
    document.body.append(holder);
    const previous = document.execCommand;
    try {
      mentionPicker(ta, ['Researcher']);
      ta.value = '@Re keep this';
      ta.setSelectionRange(3, 3);
      ta.dispatchEvent(new Event('input'));
      ta.setSelectionRange(ta.value.length, ta.value.length);
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(ta.value).toBe('@Re keep this');
      ta.setSelectionRange(3, 3);
      ta.dispatchEvent(new Event('input'));
      const insert = vi.fn((_command: string, _ui?: boolean, text?: string) => {
        ta.setRangeText(text!, ta.selectionStart, ta.selectionEnd, 'end');
        return true;
      });
      document.execCommand = insert;
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      expect(insert).toHaveBeenCalledWith('insertText', false, '@Researcher ');
      expect(ta.value).toBe('@Researcher  keep this');
    } finally {
      document.execCommand = previous;
      holder.remove();
    }
  });

  it('keeps the comment open when its padding or scroll bar is pressed', async () => {
    const { mentionPicker } = await import('../src/ui/comment-cards');
    const ta = document.createElement('textarea');
    document.body.append(ta);
    mentionPicker(ta, ['Researcher', 'Reviewer']);
    ta.value = '@Re';
    ta.setSelectionRange(3, 3);
    ta.dispatchEvent(new Event('input'));
    const list = document.querySelector<HTMLElement>('.cmt-mentions')!;
    expect(list.hidden).toBe(false);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    list.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });
});

describe('Ruler ▸ a tab stop dragged straight down', () => {
  it('is taken away', async () => {
    const { Ruler } = await import('../src/ui/ruler');
    const pointer = (type: string, offsetX: number, offsetY: number) => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
      Object.defineProperty(e, 'offsetX', { value: offsetX });
      Object.defineProperty(e, 'offsetY', { value: offsetY });
      return e;
    };
    const el = document.createElement('div');
    document.body.append(el);
    const setParas = vi.fn();
    new Ruler(el, { geometry: () => ({ colLeft: 100, colRight: 700, pageLeft: 50, pageRight: 750, zoom: 1, para: { tabs: [{ pos: 72, kind: 'left' }] } as never }), setParas, focus: () => {} });
    const canvas = el.querySelector('canvas')!;
    Object.assign(canvas, { setPointerCapture() {}, releasePointerCapture() {} });
    canvas.dispatchEvent(pointer('pointerdown', 172, 20));
    canvas.dispatchEvent(pointer('pointermove', 172, 120));
    canvas.dispatchEvent(pointer('pointerup', 172, 120));
    expect(setParas).toHaveBeenCalledWith({ tabs: undefined }, 'tabs');
    // dragged down and back up to where it was: left as it is
    setParas.mockClear();
    canvas.dispatchEvent(pointer('pointerdown', 172, 20));
    canvas.dispatchEvent(pointer('pointermove', 172, 120));
    canvas.dispatchEvent(pointer('pointermove', 172, 20));
    canvas.dispatchEvent(pointer('pointerup', 172, 20));
    expect(setParas).not.toHaveBeenCalled();
  });
});
