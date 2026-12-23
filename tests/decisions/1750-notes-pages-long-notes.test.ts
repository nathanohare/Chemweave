// @vitest-environment jsdom
//
// Decision (#1750): printed notes pages keep the notes' formatting (a switch turns it off), and notes too long
// for the space under their slide go on to more pages, unless the Print screen's Long Notes scales them to
// fit one page or cuts them off.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commentPagesSvg, handoutPageSvg, handoutSetup, notesLayout, notesPageSetup, notesPagesSvg, outlinePagesSvg, type NotesPrint } from '../../src/deck/notes-pages';
import { notesLookOf } from '../../src/deck/notes-look';
import { Deck } from '../../src/deck/deck';
import { cleanOptions, defaultOptions } from '../../src/print-job';
import { openPrintScreen, type PrintSource } from '../../src/ui/print-screen';
import { Doc } from '../../src/model';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });

afterEach(() => { document.body.replaceChildren(); localStorage.clear(); });

/** Every letter half as wide as the type is high; bold a tenth wider. */
const measure = (s: string, size: number, style = '') => s.length * size * 0.5 * (style.includes('bold') ? 1.1 : 1);
const WIDE = { w: 960, h: 540 };
const master = () => new Deck(new Doc()).master;
const print = (text: string, how: Partial<NotesPrint> = {}, look = undefined as ReturnType<typeof notesLookOf>, m = master()) =>
  notesPagesSvg(m, WIDE, '<svg/>', { text, look }, 3, measure, () => '<g class="slide"/>', { long: 'pages', formatted: true, ...how });
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');
/** The notes' own lines on a page: where each is, its size and text. */
const lines = (svg: string) => [...parse(svg).querySelectorAll('text')].filter((t) => t.getAttribute('xml:space')).map((t) => ({ x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), size: Number(t.getAttribute('font-size')), text: t.textContent! }));
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('decision: notes pages print all the notes, formatted', () => {
  it('goes on to more pages, each word once and in order, inside the margins', () => {
    const text = words(1500), out = print(text);
    expect(out.length).toBeGreaterThan(2);
    expect(out.map((p) => p.includes('class="slide"'))).toEqual(out.map((_p, i) => i === 0));
    expect(out.map((p) => p.includes('Slide 3 Notes (continued)'))).toEqual(out.map((_p, i) => i > 0));
    expect(out.flatMap((p) => lines(p).map((l) => l.text)).join(' ')).toBe(text);
    const L = notesLayout(WIDE);
    out.forEach((p, i) => {
      for (const l of lines(p)) {
        expect(l.y - l.size).toBeGreaterThanOrEqual(i ? 72 : L.notes.y);
        expect(l.y).toBeLessThanOrEqual(L.page.h - 72 + 0.01);
        expect(measure(l.text, l.size)).toBeLessThanOrEqual(L.notes.w);
      }
    });
  });

  it('is one page for notes that fit, blank lines after them or none at all', () => {
    for (const t of ['', 'Short.', `Short.${'\n'.repeat(200)}`]) expect(print(t)).toHaveLength(1);
  });

  it('keeps bold, italic, underlined and struck-through words, and sets bulleted lines in', () => {
    const text = `Say this\n• ${words(40)}`;
    const look = notesLookOf(text, Array.from(text, (_c, i) => (i < 3 ? { bold: true } : i < 8 ? { italic: true, underline: true, strike: true } : {})))!;
    const [svg] = print(text, {}, look);
    const spans = [...parse(svg).querySelectorAll('tspan')].map((t) => [t.textContent, t.getAttribute('font-weight'), t.getAttribute('font-style'), t.getAttribute('text-decoration')]);
    expect(spans).toEqual([['Say', 'bold', null, null], [' this', null, 'italic', 'underline line-through']]);
    const [first, bullet, ...rest] = lines(svg);
    expect(bullet).toMatchObject({ text: '•', x: first.x });
    expect(rest.length).toBeGreaterThan(1);
    for (const l of rest) expect(l.x).toBeGreaterThan(first.x);
    expect(rest[0].y).toBe(bullet.y);
    // off: as plain text, the bullet with its words
    const plain = print(text, { formatted: false }, look)[0];
    expect(plain).not.toContain('<tspan');
    expect(lines(plain).map((l) => l.x)).toEqual(lines(plain).map(() => first.x));
    expect(lines(plain)[1].text).toMatch(/^• word0 word1/);
  });

  it('scales to fit one page, no smaller than 6 points, and loses nothing past that', () => {
    const fits = print(words(500), { long: 'shrink' });
    expect(fits).toHaveLength(1);
    expect(lines(fits[0])[0].size).toBeLessThan(12);
    expect(lines(fits[0]).map((l) => l.text).join(' ')).toBe(words(500));
    expect(lines(print('Short.', { long: 'shrink' })[0])[0].size).toBe(12);
    const over = print(words(5000), { long: 'shrink' });
    expect(lines(over[0])[0].size).toBe(6);
    expect(over.flatMap((p) => lines(p).map((l) => l.text)).join(' ')).toBe(words(5000));
    // (a Notes Master already in smaller type keeps it)
    const m = master();
    m.notesPage = { size: 5 };
    expect(lines(print('Short.', { long: 'shrink' }, undefined, m)[0])[0].size).toBe(5);
  });

  it('cuts off at the end of the page when asked, measuring no more than that', () => {
    let read = 0;
    const out = notesPagesSvg(master(), WIDE, '<svg/>', { text: 'word '.repeat(2e5) }, 1, (s, size) => { read += s.length; return measure(s, size); }, () => '', { long: 'cut', formatted: false });
    expect(out).toHaveLength(1);
    expect(read).toBeLessThan(2e5);
    // (whatever comes at the cut: a last word, or a long run of letters)
    for (let n = 150; n < 260; n++) expect(print(words(n), { long: 'cut' }), String(n)).toHaveLength(1);
    for (const t of ['a'.repeat(9000), `see https://example.org/${'q'.repeat(3000)}`]) {
      const [only, more] = print(t, { long: 'cut' });
      expect(more).toBeUndefined();
      for (const l of lines(only)) expect(measure(l.text, l.size)).toBeLessThanOrEqual(notesLayout(WIDE).notes.w);
    }
  });

  it('keeps the heading of a further page inside the margins in any type', () => {
    for (const size of [6, 12, 24, 48]) for (const landscape of [false, true]) {
      const m = master();
      m.notesPage = { size, landscape };
      const head = [...parse(print(words(1500), {}, undefined, m)[1]).querySelectorAll('text')].find((t) => /continued/.test(t.textContent!))!;
      expect(measure(head.textContent!, Number(head.getAttribute('font-size')), 'bold')).toBeLessThanOrEqual(notesLayout(WIDE, m.notesPage).notes.w);
    }
  });

  it('starts notes on the next page, or smaller, where their space is lower than one line', () => {
    // (a landscape page, a 4:3 slide's picture at three quarters of it, and type of 48 points: 36 points are left under the picture)
    const m = master(), slide = { w: 720, h: 540 };
    m.notesPage = { size: 48, landscape: true, slide: 0.75 };
    const on = (long: NotesPrint['long']) => notesPagesSvg(m, slide, '<svg/>', { text: 'Say hello' }, 3, measure, () => '<g class="slide"/>', { long, formatted: true });
    expect(notesLayout(slide, m.notesPage).notes.h).toBeLessThan(48);
    const pages = on('pages');
    expect(lines(pages[0])).toEqual([]);
    expect(lines(pages[1]).map((l) => l.text)).toEqual(['Say hello']);
    // (nothing came before it)
    expect(pages[1]).toContain('>Slide 3 Notes<');
    // (nor when the notes begin with a blank line)
    const blank = notesPagesSvg(m, slide, '<svg/>', { text: '\n\nSay hello' }, 3, measure, () => '<g class="slide"/>', { long: 'pages', formatted: true });
    expect(blank[1]).toContain('>Slide 3 Notes<');
    expect(lines(blank[1]).map((l) => l.text)).toEqual(['Say hello']);
    const [one, ...more] = on('shrink');
    expect(more).toEqual([]);
    expect(lines(one)[0].size).toBeLessThanOrEqual(36);
    expect(on('cut').map(lines)).toEqual([[]]);
  });

  it('names a font with a word that starts with a digit so that it is found', () => {
    const m = master();
    m.notesPage = { font: 'Source Sans 3' };
    m.notesHF = { header: 'Example Lab', footer: '', date: false, pageNumbers: true };
    // (CSS Fonts Level 4, font-family: such a name has to be quoted)
    for (const t of parse(print('Short.', {}, undefined, m)[0]).querySelectorAll('text')) expect(t.getAttribute('font-family')).toBe('"Source Sans 3"');
    // (handouts, comments and the outline are printed in the deck's own font)
    m.bodyFont = 'Source Sans 3';
    const plain = (s: string, size: number) => s.length * size / 2, page = { w: 612, h: 792 };
    for (const svg of [
      handoutPageSvg(m, { w: 960, h: 540 }, handoutSetup(m.handout), ['<svg/>'], 1, () => ''),
      commentPagesSvg(page, 1, [{ author: 'Researcher', date: '', text: 'Note' }], plain, m.bodyFont)[0],
      outlinePagesSvg(page, [{ no: 1, title: 'Fischer Esterification', body: null }], plain, m.bodyFont)[0],
    ]) {
      const fonts = [...parse(svg).querySelectorAll('text')].map((t) => t.getAttribute('font-family'));
      expect(new Set(fonts)).toEqual(new Set(['"Source Sans 3"']));
    }
  });

  it('measures text in a font of such a name too', async () => {
    const set: string[] = [];
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return { set font(f: string) { set.push(f); }, measureText: (t: string) => ({ width: t.length * 50 }) }; } });
    vi.resetModules();
    const { measureText } = await import('../../src/render/renderer');
    expect(measureText('Hello', 12, 'Source Sans 3')).toBe(30);
    measureText('Hello', 12, "Arial, 'Liberation Sans', sans-serif");
    expect(set).toEqual([' 100px "Source Sans 3"', " 100px Arial, 'Liberation Sans', sans-serif"]);
  });

  it('makes no page or line of blank lines and spaces alone', () => {
    expect(print(`a${'\n'.repeat(5000)}b`)).toHaveLength(2);
    expect(lines(print(`${' '.repeat(10000)}hello`)[0]).map((l) => l.text.trim())).toEqual(['hello']);
    const long = 'x'.repeat(75);
    for (const t of [`    ${long}`, `•   ${long}`]) expect(lines(print(t)[0]).map((l) => l.text.trim()).join('')).toBe(t.replace(/ /g, ''));
    expect(lines(print(`•   ${long}`)[0]).filter((l) => l.text === '•')[0].y).toBe(lines(print(`•   ${long}`)[0])[1].y);
    expect(lines(print('  set in')[0])[0].text).toBe('  set in');
  });

  it('prints with a size from a file that is no size', () => {
    expect(notesPageSetup({ slide: 'abc', font: 5, size: 'x', landscape: 1 })).toEqual({});
    expect(notesPageSetup({ slide: 0.5, font: 'Arial', size: 14, landscape: true })).toEqual({ slide: 0.5, font: 'Arial', size: 14, landscape: true });
    const odd = master();
    odd.notesPage = { slide: 'abc', font: 5 } as never;
    expect(lines(print('One', {}, undefined, odd)[0]).map((l) => l.text)).toEqual(['One']);
    for (const [size, shown] of [['abc', 12], [1e300, 96], [-3, 12], [0, 12], ['', 12], [NaN, 12]] as [never, number][]) {
      const m = master();
      m.notesPage = { size };
      expect(lines(print('One\nTwo', {}, undefined, m)[0])[0].size).toBe(shown);
      expect(print('One\n\nTwo', { long: 'shrink' }, undefined, m).flatMap((p) => lines(p).map((l) => l.text)).join('')).toBe('OneTwo');
    }
  });

  it('breaks a long run of letters between characters, none of it lost', () => {
    const out = print('漢'.repeat(9000));
    expect(out.flatMap((p) => lines(p).map((l) => l.text)).join('')).toBe('漢'.repeat(9000));
  });

  it('is chosen on the Print screen for notes pages only, and kept', async () => {
    const o = defaultOptions('slides');
    expect([o.longNotes, o.notesFormatting]).toEqual(['pages', true]);
    expect(cleanOptions('slides', { longNotes: 'shrink', notesFormatting: false })).toMatchObject({ longNotes: 'shrink', notesFormatting: false });
    expect(cleanOptions('slides', { longNotes: 'x', notesFormatting: 1 })).toMatchObject({ longNotes: 'pages', notesFormatting: true });
    const make = vi.fn(async () => ({ pages: [{ html: '<svg xmlns="http://www.w3.org/2000/svg"/>', w: 540, h: 720 }] }));
    const src: PrintSource = { mode: 'slides', title: 'Test', slides: { count: 1, current: 0, hidden: 0, comments: 0 }, makeKey: (x) => `${x.slideLayout}|${x.longNotes}|${x.notesFormatting}`, make };
    openPrintScreen(src, { print: vi.fn(), flash: vi.fn() });
    const row = (label: string) => [...document.querySelectorAll<HTMLElement>('.ps-row')].find((r) => r.textContent!.startsWith(label));
    const layout = () => row('Layout')!.querySelector('select')!;
    expect(row('Long Notes')).toBeUndefined();
    layout().value = 'notes';
    layout().dispatchEvent(new Event('change'));
    const long = row('Long Notes')!.querySelector('select')!;
    expect([...long.options].map((x) => x.text)).toEqual(['Continue on More Pages', 'Scale to Fit One Page', 'One Page, Cut Off']);
    long.value = 'shrink';
    long.dispatchEvent(new Event('change'));
    row('Notes Formatting')!.querySelector('input')!.click();
    await vi.waitFor(() => expect((make.mock.calls.at(-1) as unknown[])[0]).toMatchObject({ slideLayout: 'notes', longNotes: 'shrink', notesFormatting: false }));
  });
});
