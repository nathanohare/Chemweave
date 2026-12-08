// @vitest-environment jsdom
// Editing a TLC plate or a gel keeps its size as it was (a plate resized by dragging is not a whole number of points).
import { afterEach, describe, expect, it } from 'vitest';
import { askPlate } from '../src/ui/plate-dialog';
import type { PlateData } from '../src/design/plates';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

describe('Edit Gel window', () => {
  afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });
  it('gives back the size it was opened with when OK is pressed without changing it', async () => {
    const editing = { kind: 'gel', lanes: [{ label: '1', marks: '1.2' }], look: 'etbr', w: 120.37, h: 99.62, rf: false, lines: false, labels: true, note: '', unit: 'kb', sizes: true } as PlateData;
    const got = askPlate('gel', editing, 14.4);
    document.querySelector('dialog.plate-dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.w).toBeCloseTo(120.37, 9);
    expect(out.h).toBeCloseTo(99.62, 9);
  });
});
