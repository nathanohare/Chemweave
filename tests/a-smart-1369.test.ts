// @vitest-environment jsdom
//
// Coordinators batch 1369: the Smart Art window's Catalytic Cycles tab. Double-clicking the cycle
// card being customized inserted the ready-made cycle, its edits lost: the double-click's own first
// click picked the card again, which started its fields afresh.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

import { closeSmartGallery, showSmartGallery, type GalleryOptions } from '../src/ui/smart-gallery';

beforeAll(() => {
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
  }
  (Element.prototype as unknown as { setPointerCapture?: () => void }).setPointerCapture ??= () => undefined;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { closeSmartGallery(); document.body.replaceChildren(); });

const opts = (patch: Partial<GalleryOptions> = {}): GalleryOptions => ({
  anchor: null, work: { left: 0, top: 0, right: 960 },
  preview: (p) => `<svg xmlns="http://www.w3.org/2000/svg" data-id="${p.id}"/>`,
  selected: 0, canConvert: false, styleKey: 'smart-1369', ...patch,
});

describe('Catalytic Cycles: double-clicking the cycle being customized', () => {
  it('inserts it with its edits (the double-click\'s first click picks the card again)', async () => {
    const got = showSmartGallery(opts({ initialTab: 'cycles' }));
    const el = document.querySelector<HTMLElement>('.smart-gallery.smart-studio')!;
    const card = el.querySelector<HTMLButtonElement>('.sg-card[data-cycle-id="wilkinson"]')!;
    card.click();
    // (an edit to the picked cycle: its arrows for what comes in and goes out turned off)
    const reagentCheck = el.querySelector<HTMLInputElement>('.sg-cust-reagents')!;
    reagentCheck.checked = false;
    reagentCheck.dispatchEvent(new Event('change', { bubbles: true }));
    const center = el.querySelector<HTMLElement>('.sg-cust-center')!;
    // a double-click: two clicks, then dblclick
    card.click();
    card.click();
    card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.querySelector('.sg-cust-center')).toBe(center);
    expect(await got).toMatchObject({ customized: true, look: { reagentArrows: false }, cycle: { id: 'wilkinson' } });
  });
});
