// @vitest-environment jsdom
// R-Group Table grid (coordinators batch #798): a row copied from Excel that starts with an empty
// cell (a tab first) is still pasted as cells, the empty cell where it was pasted and the next
// one in the next column, not typed whole into the box.
import { describe, expect, it } from 'vitest';
import { rGroupGrid } from '../src/ui/rgroup-grid';

const box = (g: HTMLElement, label: string) => g.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const paste = (i: HTMLInputElement, text: string) => {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
  e.clipboardData = { getData: () => text };
  i.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('R-group grid paste', () => {
  it('pastes a row that starts with an empty cell across the columns', () => {
    const g = rGroupGrid(['R1', 'R2'], [], (i) => String(i + 1));
    document.body.append(g.el);
    expect(paste(box(g.el, 'Compound 1 R1'), '\tCl\n')).toBe(true);
    expect(box(g.el, 'Compound 1 R1').value).toBe('');
    expect(box(g.el, 'Compound 1 R2').value).toBe('Cl');
    // (one cell's text with a tab or line break round it is still typed into the box as usual)
    expect(paste(box(g.el, 'Compound 2 R1'), 'Me\t')).toBe(false);
    expect(paste(box(g.el, 'Compound 2 R1'), '\nMe')).toBe(false);
  });
});
