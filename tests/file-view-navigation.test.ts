// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { rulesOf } from '../scripts/css-order-check.mjs';
import { Backstage } from '../src/ui/backstage';
import { fileViewSections, renderFileSection } from '../src/ui/file-view-pages';
import { closeTip } from '../src/ui/info-tip';

const noStep = 'Select a reaction step first.';

afterEach(() => {
  closeTip();
  document.body.replaceChildren();
  document.body.classList.remove('backstage-open');
});

it.each(['switching sections', 'closing File'])('dismisses a pinned section tip when %s', async (action) => {
  document.body.append(document.createElement('header'));
  const sections = fileViewSections({ developer: false });
  const bs = new Backstage({
    menus: () => sections,
    show: (i) => {
      renderFileSection(bs.pane, sections[i], { mode: 'drawing', root: document, whyCannotRun: () => null });
    },
    closed: () => { bs.pane.replaceChildren(); },
  });
  bs.openAt(0, false);
  const icon = bs.pane.querySelector<HTMLElement>('.bs-sec-title .info-icon')!;
  icon.click();
  expect(document.querySelector('.info-pop')?.parentElement).toBe(document.body);
  if (action === 'closing File') bs.close();
  else bs.openAt(1, false);
  await Promise.resolve();
  expect(document.querySelector('.info-pop')).toBeNull();
  expect(icon.getAttribute('aria-expanded')).toBe('false');
  bs.close();
});

it('keeps narrow File navigation in keyboard order with Help last', () => {
  document.body.append(document.createElement('header'));
  const sections = fileViewSections({ developer: false });
  const bs = new Backstage({ menus: () => sections, show: () => {}, closed: () => {} });
  bs.openAt(sections.findIndex((s) => s.id === 'menu-chemistry'), false);
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  expect(document.activeElement?.textContent).toBe('Help');
  const rules = rulesOf(readFileSync('src/app.css', 'utf8'));
  const navOrder = rules.filter((r) => r.selectors.some((s) => s.includes('.bs-nav')) && r.decls.some((d) => d.prop === 'order'));
  expect(navOrder).toEqual([]);
  bs.close();
});

it.each(['drawing', 'slides', 'design'])('fully checks reaction rows in File for %s', (mode) => {
  const root = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
  const sections = fileViewSections({ developer: false });
  const pane = document.createElement('div');
  const commands = ['check-balance', 'stoichiometry-table'];
  // (lazily, a step check not yet made answers "can run"; only the full check knows there is no step)
  const whyCannotRun = vi.fn((cmd: string, lazy: boolean) => !lazy && commands.includes(cmd) ? noStep : null);
  const menu = renderFileSection(pane, sections.find((s) => s.id === 'menu-chemistry')!, { mode, root, whyCannotRun });
  for (const cmd of commands) {
    const row = menu.querySelector<HTMLButtonElement>(`[data-cmd="${cmd}"]`)!;
    expect(row.getAttribute('aria-disabled')).toBe('true');
    expect(row.title.startsWith(noStep)).toBe(true);
    expect(whyCannotRun).toHaveBeenCalledWith(cmd, false);
  }
  // a top-level row is checked lazily, as when its menu opens in the menu bar
  renderFileSection(pane, sections.find((s) => s.id === 'menu-edit')!, { mode, root, whyCannotRun });
  expect(whyCannotRun).toHaveBeenCalledWith('select-all', true);
});
