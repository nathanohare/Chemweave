// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ask } from '../src/ui/ask';
import { pageSizeFields } from '../src/ui/page-size-fields';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('Page Setup dimensions', () => {
  it('tracks presets and orientation, and allows custom dimensions', async () => {
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: 'letter', options: [
        { value: 'letter', label: 'US Letter' }, { value: 'legal', label: 'US Legal' },
        { value: 'custom', label: 'Custom Size' }, { value: 'none', label: 'No page' },
      ] },
      { name: 'way', label: 'Orientation', value: 'portrait', options: [
        { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' },
      ] },
      ...pageSizeFields(540, 720),
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const paper = d.querySelector<HTMLSelectElement>('[data-field="paper"] select')!;
    const way = d.querySelector<HTMLSelectElement>('[data-field="way"] select')!;
    const w = d.querySelector<HTMLInputElement>('[data-field="w"] input')!;
    const h = d.querySelector<HTMLInputElement>('[data-field="h"] input')!;
    expect([w.value, h.value, w.disabled, h.disabled]).toEqual(['8.5', '11', true, true]);
    paper.value = 'legal';
    paper.dispatchEvent(new Event('change', { bubbles: true }));
    expect([w.value, h.value]).toEqual(['8.5', '14']);
    way.value = 'landscape';
    way.dispatchEvent(new Event('change', { bubbles: true }));
    expect([w.value, h.value]).toEqual(['14', '8.5']);
    paper.value = 'custom';
    paper.dispatchEvent(new Event('change', { bubbles: true }));
    expect([w.disabled, h.disabled]).toEqual([false, false]);
    w.value = '12';
    paper.value = 'none';
    paper.dispatchEvent(new Event('change', { bubbles: true }));
    expect([w.value, h.value, w.disabled, h.disabled]).toEqual(['', '', true, true]);
    d.querySelector('form')!.requestSubmit();
    expect(await result).toMatchObject({ paper: 'none', w: '', h: '' });
  });

  it('fills Custom Size again after No page, and keeps a typed custom size', async () => {
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: 'custom', options: [
        { value: 'letter', label: 'US Letter' }, { value: 'legal', label: 'US Legal' },
        { value: 'custom', label: 'Custom Size' }, { value: 'none', label: 'No page' },
      ] },
      { name: 'way', label: 'Orientation', value: 'portrait', options: [
        { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' },
      ] },
      ...pageSizeFields(540, 720, 'custom'),
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const paper = d.querySelector<HTMLSelectElement>('[data-field="paper"] select')!;
    const w = d.querySelector<HTMLInputElement>('[data-field="w"] input')!;
    const h = d.querySelector<HTMLInputElement>('[data-field="h"] input')!;
    const pick = (value: string) => { paper.value = value; paper.dispatchEvent(new Event('change', { bubbles: true })); };
    w.value = '12';
    h.value = '9';
    pick('legal');
    expect([w.value, h.value]).toEqual(['8.5', '14']);
    pick('custom');
    expect([w.value, h.value]).toEqual(['12', '9']);
    pick('none');
    expect([w.value, h.value]).toEqual(['', '']);
    pick('custom');
    expect([w.value, h.value]).toEqual(['12', '9']);
    d.querySelector('form')!.requestSubmit();
    expect(await result).toMatchObject({ paper: 'custom', w: '12', h: '9' });
  });

  it('fills blank boxes with the last real size when Custom Size follows No page', async () => {
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: 'legal', options: [
        { value: 'letter', label: 'US Letter' }, { value: 'legal', label: 'US Legal' },
        { value: 'custom', label: 'Custom Size' }, { value: 'none', label: 'No page' },
      ] },
      { name: 'way', label: 'Orientation', value: 'portrait', options: [
        { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' },
      ] },
      ...pageSizeFields(540, 936, 'legal'),
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const paper = d.querySelector<HTMLSelectElement>('[data-field="paper"] select')!;
    const w = d.querySelector<HTMLInputElement>('[data-field="w"] input')!;
    const h = d.querySelector<HTMLInputElement>('[data-field="h"] input')!;
    const pick = (value: string) => { paper.value = value; paper.dispatchEvent(new Event('change', { bubbles: true })); };
    pick('none');
    expect([w.value, h.value]).toEqual(['', '']);
    pick('custom');
    expect([w.value, h.value]).toEqual(['8.5', '14']);
    d.querySelector('form')!.requestSubmit();
    expect(await result).toMatchObject({ paper: 'custom', w: '8.5', h: '14' });
  });
});

