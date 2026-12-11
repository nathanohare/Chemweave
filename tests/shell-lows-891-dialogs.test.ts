// @vitest-environment jsdom
//
// Batch 891: a press on the dimmed page with the Diagram window's icon picker open closes only the
// picker, and Picture Format's Apply works with a box holding a number past its limits.

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/render/images', () => ({ loadImage: () => new Promise(() => {}) }));
// (the picture's effects are drawn with a canvas, which jsdom lacks; what is drawn is not looked at here)
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<typeof import('../src/render/picture-fx')>()), makeFxCanvas: (c: HTMLCanvasElement) => c }));
HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => undefined, set: () => true })) as never;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
  const g = await import('../src/ui/modal-guard');
  g.installModalGuard();
  await import('../src/ui/outside-click');
});

afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
});

describe('Diagram window ▸ a press outside with the icon picker open', () => {
  it('closes only the picker, not the window', async () => {
    const { askDiagram } = await import('../src/ui/diagram-dialog');
    const { newDiagram } = await import('../src/design/diagrams');
    const pending = askDiagram(newDiagram('icon-list', 'Synthesis\nAnalysis'), { preview: () => '', scale: 1 });
    const d = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
    d.querySelector<HTMLButtonElement>('.dg-icon-chip')!.click();
    expect(d.querySelector('.dg-icon-pop') ?? document.querySelector('.dg-icon-pop')).not.toBeNull();
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      d.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }));
    }
    await tick();
    expect(d.open).toBe(true);
    expect(document.querySelector('.dg-icon-pop')).toBeNull();
    d.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    expect(await pending).toBeNull();
  });
});

describe('Picture Format ▸ Apply with a number past its limits', () => {
  it('applies the settings, at the limit, instead of doing nothing', async () => {
    const { pictureFormat } = await import('../src/ui/picture-dialog');
    const got = pictureFormat({ src: 'picture.png', w: 200, h: 100 });
    const d = document.querySelector<HTMLDialogElement>('dialog.pic-dialog')!;
    const n = d.querySelector<HTMLInputElement>('input[type="number"]')!;
    n.value = String(Number(n.max) + 400);
    n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
    expect(n.value).toBe(n.max);
    // (a hidden row's box holding a number past its limits too)
    n.value = String(Number(n.max) + 400);
    d.querySelector('form')!.requestSubmit();
    const r = await Promise.race([got, tick(2000).then(() => 'still open' as const)]);
    expect(r).not.toBe('still open');
    expect(r).not.toBeNull();
  });
});

describe('Several windows ▸ OK with a number past its limits', () => {
  it('Arrange keeps the layout when a hidden box holds a number past its limits', async () => {
    const { ArrangeDialog } = await import('../src/ui/arrange-dialog');
    const undo = vi.fn();
    new ArrangeDialog({ apply: () => true, undo }).open();
    const d = document.querySelector<HTMLDialogElement>('dialog.arrange-dialog')!;
    const per = d.querySelector<HTMLInputElement>('input[type="number"]')!;
    // (Rows chosen and 40 typed in its box, then Catalytic cycle chosen, which hides the box)
    d.querySelectorAll<HTMLButtonElement>('.arrange-tile')[1].click();
    per.value = '40';
    d.querySelectorAll<HTMLButtonElement>('.arrange-tile')[4].click();
    d.querySelector('form')!.requestSubmit();
    expect(d.open).toBe(false);
    // (once, for the Rows layout the cycle replaced; none for the cycle kept)
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('Arrange in a Grid arranges with a spacing of 7.5 pt', async () => {
    const { askGridLayout } = await import('../src/ui/grid-picker');
    const got = askGridLayout(4, { cols: 2, rowGap: 7.5, colGap: 10 }, () => '');
    const d = document.querySelector<HTMLDialogElement>('dialog.grid-picker')!;
    d.querySelector('form')!.requestSubmit();
    const r = await Promise.race([got, tick(500).then(() => 'still open' as const)]);
    expect(r).toEqual({ cols: 2, rowGap: 7.5, colGap: 10 });
  });

  it('Slide Size applies a width typed below its smallest, at the smallest PowerPoint opens', async () => {
    const { pickSlideSize } = await import('../src/ui/slide-size-dialog');
    const got = pickSlideSize({ w: 720, h: 540 });
    const d = document.querySelector<HTMLDialogElement>('dialog.slide-size-dialog')!;
    const w = d.querySelector<HTMLInputElement>('input[type="number"]')!;
    w.value = '0.05';
    d.querySelector('form')!.requestSubmit();
    const r = await Promise.race([got, tick(500).then(() => 'still open' as const)]);
    expect(r).not.toBe('still open');
    expect(r).not.toBeNull();
  });
});
