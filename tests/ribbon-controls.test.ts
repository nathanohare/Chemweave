// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { fontGroupHtml, type FontMode } from '../src/ui/font-group';
import { repaintArrows, setRibbonCollapsed } from '../src/ui/ribbon-fit';

afterEach(() => {
  setRibbonCollapsed(false);
  document.body.innerHTML = '';
});

describe('ribbon dialog launchers and collapse chevron', () => {
  it('renders an accessible SVG dialog launcher in every Font group mode', () => {
    for (const mode of ['document', 'slides', 'sheet', 'si'] as FontMode[]) {
      const host = document.createElement('div');
      host.innerHTML = fontGroupHtml(mode);
      const btn = host.querySelector<HTMLButtonElement>('button.rb-launch');
      expect(btn, mode).not.toBeNull();
      expect(btn!.getAttribute('aria-label')).toBe('Font settings');
      expect(btn!.textContent?.trim()).toBe('');
      const svg = btn!.querySelector('svg');
      expect(svg, mode).not.toBeNull();
      expect(svg!.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('renders an SVG icon on the collapse button and updates aria-expanded', () => {
    document.body.innerHTML = '<div class="ribbon"><div class="rb-tabs"><button type="button" class="rb-collapse"></button></div></div>';
    const btn = document.querySelector<HTMLButtonElement>('.rb-collapse')!;
    repaintArrows();
    expect(btn.querySelector('svg')).not.toBeNull();
    expect(btn.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(btn.getAttribute('aria-label')).toContain('Collapse the ribbon');

    setRibbonCollapsed(true);
    expect(document.body.classList.contains('ribbon-collapsed')).toBe(true);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-label')).toContain('Pin the ribbon open');

    setRibbonCollapsed(false);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
  });
});
