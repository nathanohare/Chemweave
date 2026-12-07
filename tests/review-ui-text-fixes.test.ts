// @vitest-environment jsdom

import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { Deck } from '../src/deck/deck';
import { applyTemplate, themeFromMaster } from '../src/deck/templates';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { CommandSearch, searchCommands } from '../src/ui/command-search';
import { addInfo, hideWithTips } from '../src/ui/info-tip';
import { pickSlideTemplate } from '../src/ui/slide-templates';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
Element.prototype.scrollIntoView ??= () => {};

describe('Check Data', () => {
  // The atom labels are placeholders. C=O is a carbonyl group (IUPAC Gold Book, "carbonyl groups").
  // TMS defines 0 ppm for 1H and 13C (IUPAC Recommendations 2001, doi:10.1351/pac200173111795).
  it('skips the atom labels C1 and H1 in pasted peak lists', () => {
    expect(parsePeakLists('13C NMR δ C1 (C=O), 0 (TMS), C1 (C=O)')).toMatchObject([{ nuc: '13C', peaks: [{ value: 0 }] }]);
    expect(parsePeakLists('1H NMR δ H1 (assignment), 0 (TMS), H1 (assignment)')).toMatchObject([{ nuc: '1H', peaks: [{ value: 0 }] }]);
  });

  it.each([
    ['13C', '¹³C NMR δ', 'C₁ (C=O)'],
    ['13C', 'δC', 'C₁₂ (C=O)'],
    ['1H', 'δH', 'H₁₂ (assignment)'],
  ])('skips subscripted atom labels in a %s report headed %s', (nuc, header, label) => {
    const report = header + ' ' + label + ', 0 (TMS), ' + label;
    expect(parsePeakLists(report)).toMatchObject([{ nuc, peaks: [{ value: 0 }] }]);
    expect(parsePeakLists(label)).toEqual([]);
  });

  it('still reads an integer reference shift after a compact nucleus heading', () => {
    expect(parsePeakLists('13C NMR δC0 (TMS)')).toMatchObject([{ nuc: '13C', peaks: [{ value: 0 }] }]);
  });

  it('reads shifts that each repeat a compact δ, and shifts in brackets after atom labels', () => {
    // Residual CHCl3 in CDCl3: δH 7.26 (Gottlieb, Kotlyar, Nudelman, J. Org. Chem. 1997, 62, 7512);
    // CDCl3: δC 77.16 (Fulmer et al., Organometallics 2010, 29, 2176). TMS: 0 ppm (as above).
    const values = (text: string) => parsePeakLists(text).flatMap((l) => l.peaks.map((p) => p.value));
    expect(values('1H NMR (400 MHz, CDCl3) δ7.26 (s, 1H), δ0.00 (s, 12H)')).toEqual([7.26, 0]);
    expect(values('1H NMR (400 MHz, CDCl3) δH7.26 (s, 1H), δH0.00 (s, 12H)')).toEqual([7.26, 0]);
    expect(values('13C NMR (101 MHz, CDCl3) δ C1 (77.16), C2 (0.0)')).toEqual([77.16, 0]);
  });

  it('reads a shift written right after a point', () => {
    // (same reference shifts: CHCl3 7.26, TMS 0)
    const values = (text: string) => parsePeakLists(text).flatMap((l) => l.peaks.map((p) => p.value));
    expect(values('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), ca.0.00 (s, 12H)')).toEqual([7.26, 0]);
    expect(values('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).0.00 (s, 12H)')).toEqual([7.26, 0]);
  });
});

describe('custom slide themes', () => {
  it.each(['Oxford', 'Cambridge Blue', 'Academic Navy'])('keeps %s in PowerPoint and marks its gallery card', async (name) => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const custom = themeFromMaster(deck.master, name, 'mine-1');
    deck.setMaster(applyTemplate(deck.master, custom));
    const bytes = await writePptx({
      size: deck.size,
      master: deck.master,
      slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })),
    }, {
      async picture() { return null; },
      async svgToPng() { return new Uint8Array(); },
    });
    const saved = strFromU8(unzipSync(bytes)['ppt/theme/theme1.xml']);
    const { master } = readPptx(bytes);
    expect(saved).toContain('name="' + name + '"');
    expect(master.template).toBe(name);

    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    try {
      const choice = pickSlideTemplate(master, deck.size, null, [custom]);
      const dialog = document.querySelector<HTMLDialogElement>('dialog.slide-templates')!;
      const marked = dialog.querySelectorAll('.tg-card.current');
      dialog.close();
      await choice;
      expect(marked).toHaveLength(1);
      expect(marked[0].querySelector('strong')?.textContent).toBe(name + ' (in use)');
      expect(marked[0].parentElement?.querySelector('.tg-mine button')?.textContent).toBe('Edit');
    } finally {
      context.mockRestore();
    }
  });
});

it('runs Rotate Left 90° when Enter accepts Rotate 90 Counterclockwise', () => {
  const right = vi.fn();
  const left = vi.fn();
  const items = [
    { id: 'cmd:rotate-cw', label: 'Rotate Right 90°', place: 'Edit menu', run: right },
    { id: 'cmd:rotate-ccw', label: 'Rotate Left 90°', place: 'Edit menu', run: left },
  ];
  const search = new CommandSearch(() => items);
  search.open();
  const dialog = document.querySelector<HTMLDialogElement>('dialog.command-search')!;
  try {
    const input = dialog.querySelector('input')!;
    input.value = 'Rotate 90 Counterclockwise';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(left).toHaveBeenCalledOnce();
    expect(right).not.toHaveBeenCalled();
    const find = (direction: string) => searchCommands(items, 'Rotate 90 ' + direction).map((item) => item.id);
    expect(find('Clockwise')).toEqual(['cmd:rotate-cw']);
    for (const direction of ['Counter-clockwise', 'Counter clockwise', 'Counter cl', 'Counter-cl', 'Counter-', 'Anticlockwise']) {
      expect(find(direction)).toEqual(['cmd:rotate-ccw']);
    }
  } finally {
    dialog.remove();
  }
});

it('closes a pinned or pending info tip when the drawing bar is hidden without a click', () => {
  // Ctrl+Enter applies a structure edit with no pointer press outside the tip to close it.
  vi.useFakeTimers();
  const bar = document.createElement('div');
  const label = document.createElement('span');
  bar.append(label);
  const outside = document.createElement('h2');
  document.body.append(bar, outside);
  try {
    const icon = addInfo(label, 'Draw the structure, then apply it.')!;
    icon.click();
    expect(document.querySelectorAll('.info-pop')).toHaveLength(1);
    hideWithTips(bar);
    expect(bar.hidden).toBe(true);
    expect(document.querySelectorAll('.info-pop')).toHaveLength(0);
    expect(icon.getAttribute('aria-expanded')).toBe('false');

    // a tip about to show on hover does not appear over the hidden bar
    bar.hidden = false;
    icon.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
    hideWithTips(bar);
    vi.runAllTimers();
    expect(document.querySelectorAll('.info-pop')).toHaveLength(0);

    // a tip elsewhere stays open
    bar.hidden = false;
    addInfo(outside, 'Another window.')!.click();
    hideWithTips(bar);
    expect(document.querySelectorAll('.info-pop')).toHaveLength(1);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  } finally {
    vi.useRealTimers();
    bar.remove();
    outside.remove();
  }
});
