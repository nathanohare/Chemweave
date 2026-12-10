// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PeriodicTable } from '../src/ui/periodic-table';

HTMLDialogElement.prototype.show = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};

describe('opening the periodic table', () => {
  it('dismisses the obstruction on every invocation and preserves element selection', () => {
    document.body.innerHTML = '';
    let selected = 7;
    const onOpen = vi.fn();
    const table = new PeriodicTable((z) => { selected = z; }, () => selected, onOpen);
    table.open();
    expect(onOpen).toHaveBeenCalledTimes(1);
    const cells = [...document.querySelectorAll<HTMLButtonElement>('.pt-cell')];
    expect(cells.every((cell) => !cell.disabled)).toBe(true);
    const nitrogen = cells.find((cell) => cell.title === 'N (7)')!;
    const oxygen = cells.find((cell) => cell.title === 'O (8)')!;
    expect(nitrogen.getAttribute('aria-pressed')).toBe('true');
    oxygen.click();
    expect(nitrogen.getAttribute('aria-pressed')).toBe('false');
    expect(oxygen.getAttribute('aria-pressed')).toBe('true');
    table.open();
    expect(onOpen).toHaveBeenCalledTimes(2);
    table.close();
  });
});
