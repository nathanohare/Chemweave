// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DocParagraphUI } from '../src/ui/doc-paragraph-ui';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('Borders and Shading preview', () => {
  it('keeps the preview and labeled controls in step and applies their choices', async () => {
    const setSelectedParas = vi.fn();
    const ed = { currentPara: () => ({}), setSelectedParas };
    const file = {};
    const ui = new DocParagraphUI({
      file: () => file as never, ed: () => ed as never, table: () => null,
      setTable: () => {}, flash: () => {}, focus: () => {},
    });
    const result = ui.bordersDialog();
    const dialog = document.querySelector<HTMLDialogElement>('dialog.ask:last-of-type')!;
    const top = dialog.querySelector<HTMLInputElement>('[data-field="top"] input')!;
    const shaded = dialog.querySelector<HTMLInputElement>('[data-field="shaded"] input')!;
    const fill = dialog.querySelector<HTMLInputElement>('[data-field="fill"] input')!;
    const topEdge = dialog.querySelector<HTMLButtonElement>('.para-border-top')!;
    const betweenEdge = dialog.querySelector<HTMLButtonElement>('.para-border-between')!;

    expect(topEdge.getAttribute('aria-label')).toBe('Top border');
    expect(betweenEdge.getAttribute('aria-label')).toBe('Border between paragraphs');
    expect(betweenEdge.title).toBe('Border between paragraphs');
    expect(fill.disabled).toBe(true);
    expect(topEdge.getAttribute('aria-pressed')).toBe('false');
    topEdge.click();
    expect(top.checked).toBe(true);
    expect(topEdge.getAttribute('aria-pressed')).toBe('true');
    top.click();
    expect(topEdge.getAttribute('aria-pressed')).toBe('false');
    betweenEdge.click();
    expect(betweenEdge.getAttribute('aria-pressed')).toBe('true');
    shaded.click();
    expect(fill.disabled).toBe(false);
    fill.value = '#aabbcc';
    shaded.click();
    expect(fill.disabled).toBe(true);
    shaded.click();
    expect(fill.value).toBe('#aabbcc');
    dialog.querySelector('form')!.requestSubmit();
    await result;
    expect(setSelectedParas).toHaveBeenCalledWith({ border: { between: { style: 'single', w: 0.5, color: '#000000' } }, shade: '#aabbcc' }, 'Borders and Shading');
  });

  it('draws a selected edge solid without zeroing its width', () => {
    const css = readFileSync('src/app.css', 'utf8');
    const rule = css.match(/\.para-border-edge\[aria-pressed='true'\]::after \{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toContain('border-style: solid');
    expect(rule![1]).not.toMatch(/border-width/);
  });
});
