// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { WarningsBox } from '../src/ui/canvas-ribbon-boxes';

// The style sheet's own rules for the box in a row short of room (body.row-tight, main.ts fitOneRow).
const rules = readFileSync('src/app.css', 'utf8').split('\n').filter((l) => l.includes('.row-tight ') && l.includes('cr-warnings')).join('\n');

/** The box in a ribbon's row of tabs, with the words a person sees in it. */
function box(): { b: WarningsBox; button: HTMLButtonElement; words: () => string } {
  const style = document.createElement('style');
  style.textContent = rules;
  document.head.append(style);
  const section = document.createElement('section');
  const row = document.createElement('div');
  row.className = 'rb-tabs';
  document.body.append(section, row);
  const b = new WarningsBox(section);
  row.append(b.button);
  const words = () => [...b.button.querySelectorAll('span')].filter((s) => getComputedStyle(s).display !== 'none').map((s) => s.textContent).join(' ');
  return { b, button: b.button, words };
}

afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); document.body.className = ''; });

describe('the warnings box in a row short of room', () => {
  it('shows the ✓ alone, with its words in the tooltip', () => {
    const { b, button, words } = box();
    b.setFile({ structures: 0, problems: [], drawings: [], text: true });
    expect(words()).toBe('✓ No structure problems');
    document.body.classList.add('row-tight');
    // (with the menu bar, the row short of room is the menus', not the ribbon's: the words stay)
    expect(words()).toBe('✓ No structure problems');
    document.body.classList.add('one-row');
    expect(words()).toBe('✓');
    expect(button.title).toMatch(/^Warnings: no structure problems\. /);
    expect(button.getAttribute('aria-label')).toMatch(/^No structure problems/);
  });

  it('keeps the number of warnings and its word', () => {
    const { b, words } = box();
    document.body.classList.add('one-row', 'row-tight');
    b.set(3);
    expect(words()).toBe('3 warnings ▾');
  });
});
