// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ask } from '../src/ui/ask';
import { followTypedSize, pageSizeFields, pageSizeOf } from '../src/ui/page-size-fields';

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

  /** Page Setup's window on a Custom Size, with its boxes and a way to type in them as a person does. */
  const custom = () => {
    const result = ask('Page Setup', [
      { name: 'paper', label: 'Paper', value: 'custom', options: [{ value: 'letter', label: 'US Letter' }, { value: 'custom', label: 'Custom Size' }] },
      { name: 'way', label: 'Orientation', value: 'portrait', options: [{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }], follow: followTypedSize },
      ...pageSizeFields(540, 720, 'custom'),
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const box = (name: string) => d.querySelector<HTMLInputElement>(`[data-field="${name}"] input, [data-field="${name}"] select`)!;
    const put = (name: string, value: string) => { box(name).value = value; box(name).dispatchEvent(new Event('change', { bubbles: true })); };
    const now = () => [box('w').value, box('h').value, box('way').value];
    return { put, now, apply: async () => { d.querySelector('form')!.requestSubmit(); return pageSizeOf((await result)!); } };
  };

  it('keeps a custom width and height as typed, whatever Orientation said', async () => {
    const c = custom();
    c.put('w', '14');
    c.put('h', '8.5');
    expect(c.now()).toEqual(['14', '8.5', 'landscape']);
    // (inside the half-inch margins, in points)
    expect(await c.apply()).toEqual({ w: 13 * 72, h: 7.5 * 72 });
    expect(pageSizeOf({ paper: 'custom', way: 'portrait', w: '14', h: '8.5' })).toEqual({ w: 13 * 72, h: 7.5 * 72 });
  });

  it('swaps a custom width and height when the other Orientation is picked, and back', async () => {
    const c = custom();
    c.put('w', '9');
    c.put('h', '12');
    c.put('way', 'landscape');
    expect(c.now()).toEqual(['12', '9', 'landscape']);
    c.put('way', 'landscape');
    expect(c.now()).toEqual(['12', '9', 'landscape']);
    c.put('way', 'portrait');
    expect(c.now()).toEqual(['9', '12', 'portrait']);
    c.put('h', '9');
    c.put('way', 'landscape');
    expect(c.now()).toEqual(['9', '9', 'landscape']);
    expect(await c.apply()).toEqual({ w: 576, h: 576 });
  });

  it('turns a paper size to the Orientation picked', () => {
    expect(pageSizeOf({ paper: 'letter', way: 'landscape', w: '', h: '' })).toEqual({ w: 720, h: 540, name: 'letter' });
    expect(pageSizeOf({ paper: 'letter', way: 'portrait', w: '', h: '' })).toEqual({ w: 540, h: 720, name: 'letter' });
  });
});
