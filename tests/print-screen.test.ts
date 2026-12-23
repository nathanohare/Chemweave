// @vitest-environment jsdom
// File ▸ Print's screen: what it previews is what it prints; the pages of comments and the outline;
// and the print settings a presentation keeps (p:prnPr in presProps.xml).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
HTMLDialogElement.prototype.showModal = function () { this.open = true; };
HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };

const { openPrintScreen, sheetsOf } = await import('../src/ui/print-screen');
import type { PrintSource } from '../src/ui/print-screen';
import { defaultOptions } from '../src/print-job';
import { commentPagesSvg, outlinePagesSvg } from '../src/deck/notes-pages';
import { deckPrintOf, printOptionsOf, printPrXml, readPrintPr } from '../src/deck/print-settings';
import { Deck } from '../src/deck/deck';
import { Doc } from '../src/model';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

const page = (i: number, w = 612, h = 792) => ({ html: `<svg><rect fill="#ff0000"/><text>Page ${i}</text></svg>`, w, h });
const wait = () => new Promise((r) => setTimeout(r, 120));
const row = (s: { el: HTMLElement }, name: string) => [...s.el.querySelectorAll('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent?.startsWith(name))!;
const choose = (s: { el: HTMLElement }, name: string, v: string) => { const f = row(s, name).querySelector('select')!; f.value = v; f.dispatchEvent(new Event('change')); };

function source(more: Partial<PrintSource> = {}): PrintSource {
  return { mode: 'document', title: 'Test', makeKey: (o) => String(o.markup), make: vi.fn(async () => ({ pages: [1, 2, 3, 4].map((i) => page(i)), current: 2 })), ...more };
}

describe('the Print screen', () => {
  beforeEach(() => localStorage.clear());

  // (jsdom lays nothing out: without a set row, the screen grew as tall as the page at Fit Width, so
  // the page was cut off with no way to scroll to the rest, and Fit Page then fitted that height)
  it('keeps the preview to the height of the window, so a taller page scrolls', () => {
    const css = readFileSync('src/app.css', 'utf8');
    const open = [...css.matchAll(/dialog\.print-screen\[open\] \{([^}]*)\}/g)].map((m) => m[1]);
    expect(open.length).toBeGreaterThan(0);
    for (const decls of open) expect(decls).toMatch(/grid-template-rows: minmax\(0, 1fr\)/);
  });

  it('fits the page inside the scroll bar, and starts each page at its top', async () => {
    const s = openPrintScreen(source(), { print: vi.fn(), flash: vi.fn() });
    const stage = s.el.querySelector<HTMLElement>('.ps-stage')!;
    // (the preview is 1000 px wide, 17 of them the scroll bar)
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600);
    Object.defineProperties(stage, { clientWidth: { value: 983 }, clientHeight: { value: 600 } });
    const top = vi.fn();
    stage.scrollTo = top as typeof stage.scrollTo;
    await wait();
    const zoom = [...s.el.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'width'))!;
    top.mockClear();
    zoom.value = 'width';
    zoom.dispatchEvent(new Event('change'));
    await wait();
    // (24 px of room on each side)
    expect(parseFloat(s.el.querySelector<HTMLElement>('.ps-frame')!.style.width)).toBeCloseTo(983 - 48, 3);
    expect(top).not.toHaveBeenCalled();
    s.el.querySelector<HTMLElement>('[title="Next Page"], [aria-label="Next Page"]')!.click();
    await wait();
    expect(top).toHaveBeenCalledWith(0, 0);
    // page 2 of the odd pages is page 3: another page in the same place
    for (let i = 0; i < 2; i++) { s.el.querySelector<HTMLElement>('[title="Previous Page"], [aria-label="Previous Page"]')!.click(); await wait(); }
    top.mockClear();
    choose(s, 'Color', 'gray');
    await wait();
    expect(top).not.toHaveBeenCalled();
    choose(s, 'Odd/Even', 'odd');
    await wait();
    expect(s.el.querySelector<HTMLInputElement>('.ps-page-no')!.value).toBe('2');
    expect(top).toHaveBeenCalledWith(0, 0);
    s.close?.();
  });

  it('keeps its scroll place for the same page, and starts another page put in its place at the top', async () => {
    // (a drawing whose page 1 is blank: Skip Blank Pages puts page 2 in its place)
    const make = async (o: { skipBlank: boolean }) => ({ pages: [1, 2, 3, 4].slice(o.skipBlank ? 1 : 0).map((i) => page(i)), current: 0 });
    const s = openPrintScreen(source({ mode: 'drawing', pageGrid: true, makeKey: (o) => String(o.skipBlank), make }), { print: vi.fn(), flash: vi.fn() });
    const top = vi.fn();
    s.el.querySelector<HTMLElement>('.ps-stage')!.scrollTo = top as never;
    await wait();
    const skip = [...s.el.querySelectorAll('label')].find((l) => /Skip Blank Pages/.test(l.textContent ?? ''))!.querySelector('input')!;
    if (skip.checked) { skip.checked = false; skip.dispatchEvent(new Event('change')); await wait(); }
    top.mockClear();
    // page 1 is the first of the odd pages too
    choose(s, 'Odd/Even', 'odd');
    await wait();
    expect(s.el.querySelector('.ps-paper')!.textContent).toBe('Page 1');
    expect(top).not.toHaveBeenCalled();
    choose(s, 'Odd/Even', 'all');
    await wait();
    const now = [...s.el.querySelectorAll('label')].find((l) => /Skip Blank Pages/.test(l.textContent ?? ''))!.querySelector('input')!;
    now.checked = true;
    now.dispatchEvent(new Event('change'));
    await wait();
    expect(s.el.querySelector('.ps-paper')!.textContent).toBe('Page 2');
    expect(top).toHaveBeenCalledWith(0, 0);
    s.close?.();
  });

  it('starts the next slide at the top when Print Comments takes away the page shown', async () => {
    const make = async (o: { markup: boolean }) => ({ pages: o.markup ? [page(1), page(100), page(2)] : [page(1), page(2)] });
    const s = openPrintScreen(source({ mode: 'slides', slides: { count: 2, current: 0, hidden: 0, comments: 1 }, makeKey: (o) => String(o.markup), make }), { print: vi.fn(), flash: vi.fn() });
    const top = vi.fn(), text = () => s.el.querySelector('.ps-paper')!.textContent;
    s.el.querySelector<HTMLElement>('.ps-stage')!.scrollTo = top as never;
    const comments = async (on: boolean) => {
      const box = [...s.el.querySelectorAll('label')].find((l) => /Print Comments/.test(l.textContent ?? ''))!.querySelector('input')!;
      if (box.checked !== on) { box.checked = on; box.dispatchEvent(new Event('change')); }
      await wait();
    };
    await wait();
    await comments(true);
    s.el.querySelector<HTMLElement>('[title="Next Page"], [aria-label="Next Page"]')!.click();
    await wait();
    expect(text()).toBe('Page 100');
    top.mockClear();
    await comments(false);
    expect(text()).toBe('Page 2');
    expect(top).toHaveBeenCalledWith(0, 0);
    s.close?.();
  });

  it('opens on the current page and prints just what it previews', async () => {
    const print = vi.fn(), src = source();
    const s = openPrintScreen(src, { print, flash: vi.fn() });
    await wait();
    expect(s.el.querySelector<HTMLInputElement>('.ps-page-no')!.value).toBe('3');
    choose(s, 'Color', 'gray');
    choose(s, 'Pages', 'custom');
    const range = s.el.querySelector<HTMLInputElement>('.ps-range')!;
    range.value = '2, 4';
    range.dispatchEvent(new Event('input'));
    await wait();
    expect(s.el.querySelector('.ps-count')!.textContent).toBe('of 2');
    const shown = s.el.querySelector('.ps-paper')!.innerHTML;
    s.el.querySelector<HTMLButtonElement>('.ps-print')!.click();
    await wait();
    const pages: string[] = print.mock.calls[0][0].pages;
    expect(pages.map((p) => /Page \d/.exec(p)![0])).toEqual(['Page 2', 'Page 4']);
    const div = document.createElement('div');
    expect(pages.map((p) => { div.innerHTML = p; return div.innerHTML; })).toContain(shown);
    expect(pages.join('')).not.toContain('#ff0000');
    // laying the pages out again never makes them again
    expect(src.make).toHaveBeenCalledTimes(1);
    expect(document.querySelector('dialog.print-screen')).toBeNull();
  });

  it('says what is wrong with a range and prints nothing', async () => {
    const print = vi.fn();
    const s = openPrintScreen(source(), { print, flash: vi.fn() });
    choose(s, 'Pages', 'custom');
    const range = s.el.querySelector<HTMLInputElement>('.ps-range')!;
    range.value = '7';
    range.dispatchEvent(new Event('input'));
    await wait();
    expect(s.el.querySelector('.ps-empty')!.textContent).toContain('There is no page 7');
    expect(s.el.querySelector<HTMLButtonElement>('.ps-print')!.disabled).toBe(true);
    s.close();
  });

  it('shows the latest choice when an earlier one takes longer to make', async () => {
    let first!: (v: { pages: ReturnType<typeof page>[] }) => void;
    const make = vi.fn().mockImplementationOnce(() => new Promise((r) => { first = r; })).mockImplementation(async () => ({ pages: [page(9)] }));
    const s = openPrintScreen(source({ make }), { print: vi.fn(), flash: vi.fn() });
    await wait();
    const box = s.el.querySelector<HTMLInputElement>('.ps-side .ps-check input')!;
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    await wait();
    first({ pages: [page(1)] });
    await wait();
    expect(s.el.querySelector('.ps-paper')!.textContent).toBe('Page 9');
    choose(s, 'Color', 'gray');
    await wait();
    expect(s.el.querySelector('.ps-paper')!.textContent).toBe('Page 9');
    s.close();
  });

  it('prints nothing once it is closed, however far along the pages are', async () => {
    let done!: (v: { pages: ReturnType<typeof page>[] }) => void;
    const print = vi.fn(), keep = vi.fn();
    const s = openPrintScreen(source({ keep, make: () => new Promise((r) => { done = r; }) }), { print, flash: vi.fn() });
    await wait();
    s.el.querySelector<HTMLButtonElement>('.ps-print')!.click();
    s.close();
    done({ pages: [page(1)] });
    await wait();
    expect(print).not.toHaveBeenCalled();
    expect(keep).not.toHaveBeenCalled();
  });

  it('goes to the last page with End and the first with Home', async () => {
    const s = openPrintScreen(source(), { print: vi.fn(), flash: vi.fn() });
    await wait();
    const stage = s.el.querySelector('.ps-stage')!, no = s.el.querySelector<HTMLInputElement>('.ps-page-no')!;
    const key = async (k: string) => { stage.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await wait(); return no.value; };
    expect(await key('End')).toBe('4');
    expect(await key('Home')).toBe('1');
  });

  it('prints the odd or even pages of a range', async () => {
    const s = openPrintScreen(source(), { print: vi.fn(), flash: vi.fn() });
    choose(s, 'Pages', 'custom');
    const range = s.el.querySelector<HTMLInputElement>('.ps-range')!;
    range.value = '2-4';
    range.dispatchEvent(new Event('input'));
    choose(s, 'Odd/Even', 'even');
    await wait();
    expect(s.el.querySelector('.ps-count')!.textContent).toBe('of 2');
    s.close();
  });

  it('counts odd slides by their own numbers, comment pages going with their slide', async () => {
    const make = vi.fn(async (_o: unknown, picked?: number[]) => ({ pages: picked!.flatMap((i) => (i === 0 ? [page(1), page(100)] : [page(i + 1)])) }));
    const s = openPrintScreen(source({ mode: 'slides', slides: { count: 4, current: 0, hidden: 0, comments: 1, selected: [1, 2] }, make }), { print: vi.fn(), flash: vi.fn() });
    choose(s, 'Odd/Even', 'odd');
    await wait();
    expect(make.mock.lastCall![1]).toEqual([0, 2]);
    expect(s.el.querySelector('.ps-count')!.textContent).toBe('of 3');
    choose(s, 'Slides', 'selection');
    choose(s, 'Odd/Even', 'all');
    await wait();
    expect(make.mock.lastCall![1]).toEqual([1, 2]);
    s.close();
  });

  it('does not keep a file\'s own settings for other files', async () => {
    const s = openPrintScreen(source({ fileOptions: { color: 'gray' } }), { print: vi.fn(), flash: vi.fn() });
    choose(s, 'Pages per Sheet', '4');
    s.close();
    const next = openPrintScreen(source(), { print: vi.fn(), flash: vi.fn() });
    expect(row(next, 'Color').querySelector('select')!.value).toBe('color');
    expect(row(next, 'Pages per Sheet').querySelector('select')!.value).toBe('4');
    next.close();
  });

  it('turns a landscape page a quarter to print at its own size among upright ones', () => {
    const got = sheetsOf({ pages: [page(1), page(2, 792, 612)] }, defaultOptions('document'), {});
    if ('error' in got) throw new Error(got.error);
    expect([got.w, got.h]).toEqual([612, 792]);
    expect(got.pages[1]).toContain('left:612pt;top:0pt;width:792pt;height:612pt;transform:rotate(90deg) scale(1)');
  });
});

describe('pages of comments and the outline', () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  it('lists every comment and reply, on as many pages as they take, with their words made safe', () => {
    const list = Array.from({ length: 60 }, (_, i) => ({ author: 'Researcher', date: '', text: `Note ${i} <b>`, replies: [{ author: '', date: 'never', text: `Reply ${i}` }] }));
    const pages = commentPagesSvg({ w: 960, h: 540 }, 2, list, measure);
    expect(pages.length).toBeGreaterThan(1);
    const all = pages.join('');
    for (let i = 0; i < 60; i++) { expect(all).toContain(`Note ${i} &lt;b&gt;`); expect(all).toContain(`Reply ${i}<`); }
    expect(all).not.toContain('<b>');
  });
  it('writes each slide by its number, its text set in by level', () => {
    const [p] = outlinePagesSvg({ w: 612, h: 792 }, [{ no: 3, title: 'Fischer Esterification', body: [{ text: 'Acid', level: 0 }, { text: 'Alcohol', level: 1 }] }, { no: 5, title: null, body: null }], measure);
    expect(p).toContain('3. Fischer Esterification');
    expect(p).toContain('5. Untitled Slide');
    const x = (t: string) => Number(/x="([\d.]+)"/.exec(p.slice(p.lastIndexOf('<text', p.indexOf(`• ${t}`))))![1]);
    expect(x('Alcohol')).toBeGreaterThan(x('Acid'));
  });
});

describe('print settings kept in a presentation', () => {
  it('go to PowerPoint and back', async () => {
    const d = new Deck(new Doc());
    const o = { ...defaultOptions('slides'), slideLayout: '6' as const, color: 'gray' as const, hiddenSlides: false, scaling: 'fit' as const };
    d.setSettings({ ...d.settings, print: deckPrintOf(o, 6) }, 'Print Settings');
    const bytes = await writePptx({ size: d.size, master: d.master, settings: d.settings, slides: d.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, {} as never);
    expect(strFromU8(unzipSync(bytes)['ppt/presProps.xml'])).toContain('<p:prnPr prnWhat="handouts6" clrMode="gray" hiddenSlides="0" scaleToFitPaper="1" frameSlides="0"/>');
    expect(printOptionsOf(readPptx(bytes).settings!.print!)).toEqual({ slideLayout: '6', color: 'gray', hiddenSlides: false, frame: false, scaling: 'fit' });
  });
  it('follow the Handout Master again when they have its number of slides', () => {
    const p = deckPrintOf({ ...defaultOptions('slides'), slideLayout: 'master' }, 6);
    expect(p.what).toBe('handouts6');
    expect(printOptionsOf(p, 6).slideLayout).toBe('master');
    expect(printOptionsOf(p, 4).slideLayout).toBe('6');
  });
  it('are PowerPoint\'s own where the file says nothing or something unknown', () => {
    const read = (xml: string) => readPrintPr(new DOMParser().parseFromString(`<p:presentationPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">${xml}</p:presentationPr>`, 'application/xml').documentElement);
    expect(read('')).toBeUndefined();
    expect(read('<p:prnPr prnWhat="posters" clrMode="sepia"/>')).toEqual({ what: 'slides', color: 'clr', hidden: false, fit: false, frame: false });
    expect(printPrXml(undefined)).toBe('');
  });
});
