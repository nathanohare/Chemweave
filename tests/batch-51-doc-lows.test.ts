// @vitest-environment jsdom
//
// [C] batch 51: Document mode lows (coordinators #1214). Each test fails before its fix.
import { describe, expect, it, vi } from 'vitest';
import { ReferencesDialog, type RefHolder, type HolderPanelContext } from '../src/ui/references-dialog';
import { blankRef, type Reference } from '../src/document/references';
import { Ruler } from '../src/ui/ruler';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
(HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView ??= () => {};
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} };

const ref = (id: string, title: string): Reference => ({ ...blankRef('article', id), title, year: '2020', journal: 'J. Test', volume: '12', pages: '1-9', authors: ['Doe, Jane', 'Roe, Rich'] });

function holder(key: string, name: string, refs: Reference[], style: string, panel?: RefHolder['panel']): RefHolder {
  const h = {
    key, name, kind: 'Document', list: refs,
    refs: () => h.list,
    setRefs: (_l: string, r: Reference[]) => { h.list = r; },
    citeStyle: () => style, citeOptions: () => undefined, setStyle: () => {},
    uses: () => new Map<string, number>(),
    useText: () => 'not cited', deleteNote: () => '',
    panel,
  };
  return h as never;
}

function open(holders: RefHolder[]) {
  document.body.replaceChildren();
  const w = new ReferencesDialog({ holders: () => holders, current: () => holders[0].key, flash: () => {}, pickFile: async () => null });
  void w.open();
  const d = document.querySelector<HTMLDialogElement>('dialog.refs-dialog')!;
  const rows = () => [...d.querySelectorAll<HTMLTableRowElement>('tr[data-id]')];
  const head = (key: string) => d.querySelector<HTMLTableRowElement>(`tr[data-group="${key}"]`)!;
  const button = (label: string) => [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;
  return { w, d, rows, head, button };
}

describe('References window', () => {
  it('previews a reference being edited in its own file\'s citation style', async () => {
    const a = holder('1', 'A.docx', [ref('a', 'One')], 'acs');
    const b = holder('2', 'B.docx', [ref('b', 'Two')], 'nature');
    const { rows, head, button } = open([a, b]);
    const editPreview = async (): Promise<string> => {
      button('Edit…').click();
      await new Promise((r) => setTimeout(r, 0));
      const e = document.querySelector<HTMLDialogElement>('dialog.ref-edit')!;
      const text = e.querySelector('.ref-preview')!.textContent ?? '';
      e.remove();
      return text;
    };
    rows().find((r) => r.dataset.holder === '2')!.click();
    const own = await editPreview();
    // (the other file's group picked, with B's reference still selected)
    head('1').click();
    expect(await editPreview()).toBe(own);
  });

  it('gives a group\'s own controls only its own picked references', () => {
    let ctx: HolderPanelContext | null = null;
    const panel: RefHolder['panel'] = (c) => { ctx = c; return { el: document.createElement('div'), update: () => {} }; };
    // (the same reference, by id, in a file and in My Library)
    const lib = holder('lib', 'My Library', [ref('x', 'Shared')], 'acs', panel);
    const file = holder('1', 'A.docx', [ref('x', 'Shared')], 'acs');
    const { rows } = open([lib, file]);
    const [inLib, inFile] = [rows().find((r) => r.dataset.holder === 'lib')!, rows().find((r) => r.dataset.holder === '1')!];
    inLib.click();
    inFile.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(ctx).not.toBeNull();
    expect(ctx!.picked().map((r) => r.id)).toEqual(['x']);
  });
});

describe('Ruler', () => {
  const pointer = (type: string, offsetX: number, offsetY: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
    Object.defineProperty(e, 'offsetX', { value: offsetX });
    Object.defineProperty(e, 'offsetY', { value: offsetY });
    return e;
  };
  const ruler = (para: object) => {
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 800 });
    document.body.append(el);
    const setParas = vi.fn();
    new Ruler(el, { geometry: () => ({ colLeft: 100, colRight: 700, pageLeft: 50, pageRight: 750, zoom: 1, para } as never), setParas, focus: () => {} });
    const canvas = el.querySelector('canvas')!;
    Object.assign(canvas, { setPointerCapture() {}, releasePointerCapture() {} });
    return { canvas, setParas };
  };

  it('keeps the first line short of the right indent when the left indent is dragged', () => {
    const { canvas, setParas } = ruler({ indent: 0, firstLine: 72 });
    // (the left indent's box, at the left margin, dragged far right: 600 pt of text, 72 pt first-line indent)
    canvas.dispatchEvent(pointer('pointerdown', 100, 20));
    canvas.dispatchEvent(pointer('pointermove', 660, 20));
    canvas.dispatchEvent(pointer('pointerup', 660, 20));
    expect(setParas).toHaveBeenCalledWith({ indent: 600 - 9 - 72, firstLine: 72 }, 'indent');
  });

  it('draws a tab stop dragged off the ruler faint, not the stop after it', () => {
    const strokes: { x: number; alpha: number }[] = [];
    let lastX = 0;
    const ctx = {
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
      setTransform() {}, setLineDash() {}, clearRect() {}, fillRect() {}, strokeRect() {}, fillText() {}, beginPath() {}, closePath() {}, fill() {},
      moveTo(x: number) { lastX = x; }, lineTo() {},
      stroke() { strokes.push({ x: lastX, alpha: ctx.globalAlpha }); },
    };
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    try {
      const { canvas } = ruler({ tabs: [{ pos: 72, kind: 'left' }, { pos: 144, kind: 'left' }] });
      canvas.dispatchEvent(pointer('pointerdown', 172, 20));
      strokes.length = 0;
      canvas.dispatchEvent(pointer('pointermove', 172, 120));
      const faint = strokes.filter((s) => s.alpha < 1).map((s) => s.x);
      expect(faint).toEqual([172.5]);
      expect(strokes.some((s) => s.x === 244.5 && s.alpha === 1)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});
