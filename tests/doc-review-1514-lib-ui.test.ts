// @vitest-environment jsdom
//
// The References window's scrolling as references are picked, and the ruler's indent markers on a list item.
import { describe, expect, it, vi } from 'vitest';
import './doc-mode-harness'; // (canvases that draw nothing)
import { ReferencesDialog, type RefHolder } from '../src/ui/references-dialog';
import { blankRef, type Reference } from '../src/document/references';
import { newDocument, paraFromStyle } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';
import { Ruler, rulerGeometryOf, type RulerGeometry } from '../src/ui/ruler';
import type { ParaStyle } from '../src/model';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };

describe('the References window\'s list', () => {
  const setup = () => {
    const refs = Array.from({ length: 6 }, (_, i): Reference => ({ ...blankRef('article', `r-${i}`), title: `Paper ${i}`, authors: ['Doe, Jane'], year: '2020' }));
    const h = { key: '1', name: 'A.docx', kind: 'Document', refs: () => refs, setRefs: () => {}, citeStyle: () => 'acs', citeOptions: () => undefined, setStyle: () => {}, uses: () => new Map(), useText: () => '', deleteNote: () => '' } as unknown as RefHolder;
    document.body.replaceChildren();
    void new ReferencesDialog({ holders: () => [h], current: () => '1', flash: () => {}, pickFile: async () => null }).open();
    const d = document.querySelector<HTMLDialogElement>('dialog.refs-dialog')!;
    const seen: string[] = [];
    (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = function (this: HTMLElement) { seen.push(this.dataset.id ?? '?'); };
    const click = (i: number, mods: MouseEventInit = {}) => d.querySelectorAll<HTMLElement>('tr[data-id]')[i].dispatchEvent(new MouseEvent('click', { bubbles: true, ...mods }));
    const key = (k: string, shiftKey = false) => d.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
    const picked = () => [...d.querySelectorAll<HTMLElement>('tr.picked')].map((r) => r.dataset.id);
    return { seen, click, key, picked };
  };
  it('does not move when a row is clicked, with Ctrl or Shift or without', () => {
    const { seen, click, picked } = setup();
    click(0);
    click(4, { ctrlKey: true });
    click(5, { shiftKey: true });
    expect(picked().length).toBeGreaterThan(1);
    expect(seen).toEqual([]);
  });
  it('shows the row the arrow keys reach, also while they add to the rows picked', () => {
    const { seen, click, key, picked } = setup();
    click(0);
    key('ArrowDown', true);
    key('ArrowDown', true);
    expect(picked()).toEqual(['r-0', 'r-1', 'r-2']);
    key('ArrowDown');
    expect(picked()).toEqual(['r-3']);
    expect(seen).toEqual(['r-1', 'r-2', 'r-3']);
  });
});

describe('the ruler on a list item', () => {
  const doc = (paras: ParaStyle[], text: string) => {
    const d = newDocument();
    return new DocFile({ ...d, runs: [{ font: 'Arial', size: 10, text }], paras: paras.map((p) => ({ ...paraFromStyle(d.styles.Normal, {}), ...p })) });
  };
  const view = { toScreen: (x: number, y: number) => ({ x, y }), zoom: 1 };
  const pointer = (type: string, offsetX: number, offsetY: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(e, 'offsetX', { value: offsetX });
    Object.defineProperty(e, 'offsetY', { value: offsetY });
    return e;
  };
  /** Drag on the ruler from a place (points from the left margin) to another; what the paragraph was given. */
  const drag = (g: RulerGeometry, from: number, y: number, to: number) => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 800 });
    document.body.append(el);
    const setParas = vi.fn();
    new Ruler(el, { geometry: () => g, setParas, focus: () => {} });
    const canvas = el.querySelector('canvas')!;
    Object.assign(canvas, { setPointerCapture() {}, releasePointerCapture() {} });
    canvas.dispatchEvent(pointer('pointerdown', g.colLeft + from, y));
    canvas.dispatchEvent(pointer('pointermove', g.colLeft + to, y));
    canvas.dispatchEvent(pointer('pointerup', g.colLeft + to, y));
    return setParas.mock.calls;
  };
  /** Where the page has the caret's item's bullet or number, and its text, from the left margin. */
  const onPage = (f: DocFile, g: RulerGeometry) => {
    const l = f.layout().text.lines.find((x) => x.marker && x.para === f.t.paras.length - 1)!;
    return { mark: l.marker!.x - g.colLeft, text: l.left - g.colLeft };
  };
  const items: [string, ParaStyle, string][] = [
    ['a second-level bullet', { list: 'bullet', level: 1 }, 'Water boils'],
    ['a number in an indented list', { list: 'number', indent: 36 }, 'Water boils'],
    ['an item of several lines, the caret on its last', { list: 'bullet', level: 2 }, 'Water boils at 100 degrees Celsius. '.repeat(12)],
  ];
  for (const [name, para, text] of items) {
    it(`${name}: its markers are at the mark and the text, and each moves the item`, () => {
      const f = doc([{}, para], `Notes\n${text}`);
      const end = 6 + text.length;
      f.ed.select(end, end);
      const g = rulerGeometryOf(f, view)!;
      expect(g.para.list).toBe(para.list);
      const at = onPage(f, g), indent = para.indent ?? 0;
      expect(at.text).toBeGreaterThan(at.mark);
      // the top marker, dragged to 1.5 in: the bullet or number goes there
      const [[first, what]] = drag(g, at.mark, 5, 108);
      expect(what).toBe('indent');
      expect(first).toEqual({ indent: expect.closeTo(indent + 108 - at.mark, 1) });
      // the bottom ones: the text goes there
      for (const y of [12, 20]) expect(drag(g, at.text, y, 108)[0][0]).toEqual({ indent: expect.closeTo(indent + 108 - at.text, 1) });
      // not moved: nothing changes
      expect(drag(g, at.mark, 5, at.mark)).toEqual([]);
    });
  }
  it('a list item stops at the margin of its level, so Decrease List Level never leaves it out in the margin', () => {
    const f = doc([{ list: 'bullet', level: 2, indent: 18 }], 'Water');
    const g = rulerGeometryOf(f, view)!;
    for (const [from, y] of [[g.list!.mark + 18, 5], [g.list!.text + 18, 20]]) expect(drag(g, from, y, 0)[0][0]).toEqual({ indent: undefined });
    // (one a file has out in the margin stays where it is)
    const out = rulerGeometryOf(doc([{ list: 'bullet', level: 2, indent: -9 }], 'Water'), view)!;
    expect(drag(out, out.list!.mark - 9, 5, -20)).toEqual([]);
  });
  it('moves ordinary text\'s first line as before', () => {
    const f = doc([{ indent: 36, firstLine: 18 }], 'Water');
    const g = rulerGeometryOf(f, view)!;
    expect(drag(g, 54, 5, 72)[0][0]).toMatchObject({ indent: 36, firstLine: 36 });
  });
});
