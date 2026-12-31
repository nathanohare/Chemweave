// @vitest-environment jsdom
//
// The SI Project's screens: typing, pasting, saves that fail, and commands given while something is
// still being saved or read. The texts, labels and widths are made up, as the screens only keep
// what is typed; the project is the hand-written fixture. No chemistry values are checked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import type { Contents, ParaStyle } from '../src/model';
import { JournalFolder } from '../src/si/journal';
import { parseMarkup } from '../src/si/markup';
import { SiProject, valuesOf, type Json, type SiSection } from '../src/si/project';
import * as schemeEdit from '../src/si/scheme-edit';
import { spectrumItems } from '../src/si/spectra';
import { SiFigureEditor, type SiFigureHost } from '../src/ui/si-figure';
import { SiFrontPage } from '../src/ui/si-front';
import type { SiMode } from '../src/ui/si-mode';
import { cleanPastedHtml } from '../src/ui/si-paste-html';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import './doc-mode-harness';
import { decode, flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

type Any = Record<string, unknown>;
type Fn = (...a: unknown[]) => unknown;
/** Something's private parts, to run the one under test. */
const inside = (x: unknown): Record<string, Fn> & Any => x as Record<string, Fn> & Any;

/** The dictionary the spelling check uses now. */
const words = vi.hoisted(() => ({ now: null as unknown }));
vi.mock('../src/ui/si-spell', async (orig) => {
  const m = await orig<typeof import('../src/ui/si-spell')>();
  return { ...m, setSiDictionary: (d: Parameters<typeof m.setSiDictionary>[0]) => { words.now = d; m.setSiDictionary(d); } };
});

/** The browser commands a test runs, which jsdom doesn't have. */
let ran: [string, string][] = [];
const realExec = document.execCommand;
beforeEach(() => {
  ran = [];
  flashes.length = 0;
  document.body.replaceChildren();
  document.execCommand = ((cmd: string, _ui?: boolean, value = '') => { ran.push([cmd, value]); return true; }) as never;
});
afterEach(() => { document.execCommand = realExec; vi.restoreAllMocks(); });

const box = (text: string, more: Any = {}, multiline = true): SiRichBox => {
  const b = new SiRichBox(text, { label: (r) => r, changed: () => {}, ...more }, multiline);
  document.body.append(b.el);
  return b;
};
const paste = (at: Element, html: string, plain: string): Event => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { getData: (t: string) => (t === 'text/html' ? html : t === 'text/plain' ? plain : ''), files: [], items: [], types: [] } });
  at.dispatchEvent(e);
  return e;
};
/** Every write of a file whose path ends so fails, until the function given back is called. */
const failing = (p: SiProject, end: string): (() => void) => {
  const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
  const mine = vi.spyOn(folder, 'writeText').mockImplementation(function (this: unknown, ...a: unknown[]) {
    return String(a[0]).endsWith(end) ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a);
  });
  return () => mine.mockRestore();
};
const onPage = async (pick: (p: SiProject) => Json, over: Any = {}): Promise<{ mode: SiMode; p: SiProject; f: Awaited<ReturnType<typeof openProject>>['f']; j: JournalFolder }> => {
  const { f, j, p } = await openProject();
  const mode = makeMode(over), tab = tabOf(p);
  tab.sheetState = { pick: pick(p) };
  show(mode, tab);
  await tick(40);
  return { mode, p, f, j };
};
const type = (i: HTMLInputElement, v: string): void => { i.focus(); i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };

describe('a compound’s page', () => {
  it('works out the found m/z in the compound’s own project after another tab is chosen', async () => {
    const { mode, p, f } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0];
    valuesOf(c).hrms = { reports: [{ file: 'report.csv' }] };
    // (typed, and the tab left before its save's turn comes: what it does then goes by the project it was typed in)
    const type = [...document.querySelectorAll<HTMLInputElement>('[data-part="adduct"] input')][0];
    type.value = '[M+NH4]+';
    show(mode, null);
    await tick(60);
    expect(flashes).toEqual([]);
    expect(JSON.parse(decode(f, `${c.folder}/compound.json`)).values.hrms.adduct).toBe('[M+NH4]+');
  });

  it('saves a found m/z as it was typed, whatever the box shows by its turn', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0], found = document.querySelector<HTMLInputElement>('input[aria-label="HRMS Found m/z"]')!;
    // (no source needed: a made-up number, only typed and saved)
    type(found, '100.5');
    // (an earlier save's end shows the box as saved before this one's turn)
    found.value = '';
    await tick(60);
    expect((valuesOf(c).hrms as Json).found).toBe('100.5');
  });

  it('keeps changes made to the other NMR reports when one is typed in', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0];
    await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'first' }, { nucleus: '13C', text: 'second' }]);
    const body = document.createElement('div');
    inside(mode).nmrEditor(body, c);
    const boxes = inside(mode).boxes as unknown as SiRichBox[], first = boxes.at(-2)!;
    // (changed in the Live Preview, say, with the page still showing it as it was)
    await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'first' }, { nucleus: '13C', text: 'second, changed' }]);
    first.el.textContent = 'first, typed';
    first.commit();
    await tick(40);
    expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual(['first, typed', 'second, changed']);
    // (known by their ids: the first of two of one nucleus taken out and the second changed elsewhere, what is typed in the
    // first is a report of its own, and what is typed in the second is typed over the second)
    for (const [typed, texts] of [[-2, ['b, changed', 'typed']], [-1, ['typed']]] as const) {
      await p.setValue(c, 'nmr', [{ id: 'r1', nucleus: '1H', text: 'a' }, { id: 'r2', nucleus: '1H', text: 'b' }]);
      inside(mode).nmrEditor(body, c);
      const typedIn = (inside(mode).boxes as unknown as SiRichBox[]).at(typed)!;
      await p.setValue(c, 'nmr', [{ id: 'r2', nucleus: '1H', text: 'b, changed' }]);
      typedIn.el.textContent = 'typed';
      typedIn.commit();
      await tick(40);
      expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual(texts);
    }
  });

  it('leaves the next NMR report alone when one is typed in and removed, here or by another program', async () => {
    const texts = async (then: (o: { p: SiProject; c: Json; line: HTMLElement }) => Promise<void>) => {
      document.body.replaceChildren();
      const o = await openProject(), c = o.p.compounds[0];
      if (!(c.data.fields as Json[]).some((x) => x.key === 'nmr')) await o.p.addField(c, { key: 'nmr' });
      await o.p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'one' }, { nucleus: '1H', text: 'two' }]);
      const mode = makeMode(), tab = tabOf(o.p);
      tab.sheetState = { pick: { kind: 'compound', id: c.id } };
      show(mode, tab);
      await tick(60);
      const line = document.querySelector<HTMLElement>('.si-nmr')!, b = line.querySelector<HTMLElement>('.si-rich')!;
      if (then === elsewhere) await o.p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'two' }]);
      b.textContent = 'one, typed';
      b.dispatchEvent(new Event('input', { bubbles: true }));
      await then({ p: o.p, c: c as never, line });
      await tick(1000);
      return (valuesOf(c).nmr as Json[]).map((r) => r.text);
    };
    const elsewhere = async (): Promise<void> => {};
    // (a Mac's button takes no focus: the text is not saved yet when it is clicked)
    expect(await texts(async ({ line }) => { line.querySelector<HTMLButtonElement>('button')!.click(); })).toEqual(['two']);
    // (what was typed is kept, as a report of its own)
    expect(await texts(elsewhere)).toEqual(['two', 'one, typed']);
  });

  it('does not keep a value that could not be saved', async () => {
    const { p, f } = await openProject();
    const c = p.compounds[0];
    await p.setPart(c, 'yield', 'percent', '50');
    const works = failing(p, 'compound.json');
    await expect(p.setPart(c, 'yield', 'percent', '99')).rejects.toThrow('The disk is full.');
    works();
    await p.setPart(c, 'mp', 'text', '100 °C');
    expect((JSON.parse(decode(f, `${c.folder}/compound.json`)).values as Record<string, Json>).yield.percent).toBe('50');
  });
});

describe('pasting into an SI text', () => {
  it('takes a very long run of blank lines at once', () => {
    const html = `a${'<br>'.repeat(60000)}b`;
    const before = performance.now();
    expect(cleanPastedHtml(html, true)).toBe(html);
    // (well over a minute with the time going up with the square of the lines)
    expect(performance.now() - before).toBeLessThan(5000);
  });

  it('keeps no link whose id would write lines of its own in the text', () => {
    const evil = 'c:x}\n!image{../a.png}\n# Heading @{y';
    const html = `<p>See <span data-ref="${evil}">2a</span> and <span data-ref="c:c-1">2b</span></p>`;
    expect(cleanPastedHtml(html, true)).toBe('See 2a and <span class="si-mention" contenteditable="false" data-ref="c:c-1">2b</span>');
    // (dropped in as it is, too)
    const b = box('');
    b.el.innerHTML = `<div>${html.slice(3, -4)}</div>`;
    expect(parseMarkup(b.text)).toHaveLength(1);
    expect(b.text).toBe('See 2a and @{c-1}');
  });

  it('leaves a locked box as it is', () => {
    const pasted = vi.fn();
    const b = box('text', { pasteObject: pasted, objectTitle: () => 'Figure' });
    b.el.contentEditable = 'false';
    paste(b.el, '', '');
    paste(b.el, '<b>x</b>', 'x');
    expect(pasted).not.toHaveBeenCalled();
    expect(ran).toEqual([]);
  });

  it('reads a look taken off with a style as taken off', () => {
    const b = box('');
    b.el.innerHTML = '<div><b>bold <span style="font-weight: normal">plain</span></b> <i>slanted <span style="font-style: normal">upright</span></i></div>';
    expect(parseMarkup(b.text)[0].runs.filter((r) => r.bold || r.italic).map((r) => r.text.trim())).toEqual(['bold', 'slanted']);
  });
});

describe('the ribbon’s commands', () => {
  it('act on the plain box being typed in', async () => {
    const { mode } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const page = inside(mode).page as unknown as HTMLElement;
    const rich = page.querySelector<HTMLElement>('.si-rich')!, plain = page.querySelector<HTMLInputElement>('input[aria-label^="Yield"]')!;
    rich.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    plain.value = 'abc';
    plain.focus();
    await inside(mode).clipboardCommand('select-all');
    expect([plain.selectionStart ?? 0, plain.selectionEnd ?? 3]).toEqual([0, 3]);
    expect(document.activeElement).toBe(plain);
    expect(mode.insertText('±')).toBe(true);
    expect(document.activeElement).toBe(plain);
    expect(ran).toEqual([['insertText', '±']]);
    // (several lines on one; and a field in the Live Preview, folded away since, is typed in no more)
    mode.insertText('a  \n\n b');
    expect(ran.at(-1)).toEqual(['insertText', 'a b']);
    const live = (inside(mode).live as unknown as { el: HTMLElement }).el, find = document.createElement('input');
    live.append(find);
    (inside(mode) as Any).plain = find;
    const pane = inside(mode).pane as unknown as HTMLElement;
    pane.classList.remove('si-live-off');
    expect(inside(mode).plainTyped()).toBe(find);
    pane.classList.add('si-live-off');
    expect(inside(mode).plainTyped()).toBe(null);
  });

  it('leave a selection inside lowered or raised text as it is', async () => {
    const { mode } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const b = box('');
    b.el.innerHTML = '<div>X<sup>CaSO4 Ca2+</sup></div>';
    getSelection()!.selectAllChildren(b.el.querySelector('sup')!);
    inside(mode).raiseCharges();
    inside(mode).formulaStyle();
    expect(ran).toEqual([]);
    expect(flashes.filter((m) => m.startsWith('Nothing to change'))).toHaveLength(2);
  });

  it('keep the bold and italics that the selection is inside', async () => {
    const { mode } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const b = box('');
    b.el.innerHTML = '<div>in <b><i>CaSO4 Ca2+</i></b></div>';
    getSelection()!.selectAllChildren(b.el.querySelector('i')!);
    inside(mode).formulaStyle();
    inside(mode).raiseCharges();
    // (the browser puts what it is given beside the bold text, not in it)
    expect(ran.map(([, html]) => html.startsWith('<b><i>') && html.endsWith('</i></b>'))).toEqual([true, true]);
  });

  it('format nothing in the preview behind the plain box being typed in', async () => {
    const { mode } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const m = inside(mode), find = document.createElement('input'), formatted = vi.fn();
    document.body.append(find);
    // (the words of the preview were typed in last, then the plain box over it)
    const changed = vi.fn(), settings = vi.fn();
    Object.assign(m, { typedIn: 'preview', liveOn: true, preview: { format: formatted, changeCase: changed, startPainting: changed, ready: async () => { changed(); return false; } }, plain: null, projectSettings: settings });
    (m.pane as unknown as HTMLElement).classList.remove('si-live-off');
    expect(m.previewTyped).toBeTruthy();
    Object.assign(m, { plain: find, formatPreview: formatted });
    m.format('bold');
    expect(flashes.at(-1)).toContain('plain text');
    expect(m.previewTyped).toBeNull();
    m.formatPainter(false);
    await m.paragraph('center');
    flashes.length = 0;
    m.fontLauncher(document.createElement('button'));
    expect(flashes.at(-1)).toContain('plain text');
    expect(formatted).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(settings).not.toHaveBeenCalled();
  });

  it('put a found m/z filled in from a report back when it can’t be saved', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0];
    // (no source needed: made-up numbers, only filled in and put back)
    valuesOf(c).hrms = { reports: [{ file: 'a.csv' }], found: '' };
    Object.assign(inside(mode), { reportMatch: async () => ({ mz: 100.5, file: 'a.csv' }) });
    const works = failing(p, 'compound.json');
    await expect(inside(mode).saveFound(c, p)).rejects.toThrow('full');
    expect(valuesOf(c).hrms).toEqual({ reports: [{ file: 'a.csv' }], found: '' });
    works();
    await inside(mode).saveFound(c, p);
    expect((valuesOf(c).hrms as Json).found).toContain('100.5');
    // (drawn again after the save that failed, it is not tried again and again; it is once the value changes)
    valuesOf(c).hrms = { reports: [{ file: 'a.csv' }], found: '' };
    const again = failing(p, 'compound.json'), tries = vi.spyOn(p, 'saveCompound');
    inside(mode).paintReports(c);
    await tick(80);
    for (let k = 0; k < 3; k++) { inside(mode).paintReports(c); await tick(20); }
    expect(tries).toHaveBeenCalledTimes(1);
    again();
    valuesOf(c).hrms = { reports: [{ file: 'a.csv' }], found: '', adduct: '[M+H]+' };
    inside(mode).paintReports(c);
    await tick(80);
    expect((valuesOf(c).hrms as Json).found).toContain('100.5');
  });

  it('fill the found m/z in later when it could not be saved at first', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0];
    // (no source needed: made-up numbers; the value of the ion before stays until the fill is saved)
    valuesOf(c).hrms = { reports: [{ file: 'a.csv' }], found: '' };
    Object.assign(inside(mode), { reportMatch: async () => ({ mz: 100.5, file: 'a.csv' }) });
    const works = failing(p, 'compound.json'), save = p.saveCompound.bind(p), start = Date.now();
    // (a save that takes longer to fail than the wait before the next try)
    let later = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => start + later);
    const tries = vi.spyOn(p, 'saveCompound').mockImplementation((x) => { later += 4000; return save(x); });
    inside(mode).paintReports(c);
    await tick(80);
    inside(mode).paintReports(c); await tick(20);
    expect(tries).toHaveBeenCalledTimes(1);
    works();
    later += 10_000;
    try { inside(mode).paintReports(c); await tick(80); } finally { clock.mockRestore(); }
    expect((valuesOf(c).hrms as Json).found).toContain('100.5');
  });

  it('never fill the found m/z in over a file that can’t be read', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0], file = `${c.folder}/compound.json`;
    // (no source needed: a made-up number)
    valuesOf(c).hrms = { reports: [{ file: 'a.csv' }], found: '' };
    await p.saveCompound(c);
    Object.assign(inside(mode), { reportMatch: async () => ({ mz: 100.5, file: 'a.csv' }) });
    await p.folder.writeText(file, '{"id": "partly');
    const start = Date.now();
    let later = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => start + later);
    try { for (let i = 0; i < 3; i++) { inside(mode).paintReports(c); await tick(80); later += 10_000; } } finally { clock.mockRestore(); }
    expect(await p.folder.readText(file)).toBe('{"id": "partly');
  });

  it('list no report, and lose none, when that can’t be saved', async () => {
    const { p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0], bytes = new Uint8Array([1]), at = (n: string): string => `${c.folder}/hrms/${n}`;
    valuesOf(c).hrms = { found: '' };
    // (no source needed: made-up numbers, only filled in and put back)
    const fill = (found: string) => async (): Promise<void> => { (valuesOf(c).hrms as Json).found = found; };
    let works = failing(p, 'compound.json');
    await expect(p.addHrmsReport(c, 'a.csv', bytes, fill('100.5'))).rejects.toThrow('full');
    expect(valuesOf(c).hrms).toEqual({ found: '' });
    expect(await p.folder.exists(at('a.csv'))).toBe(false);
    works();
    await p.addHrmsReport(c, 'a.csv', bytes, fill('100.5'));
    const listed = JSON.stringify(valuesOf(c).hrms), trash = (await p.folder.entries('trash', { hidden: true }).catch(() => [])).length;
    expect(listed).toContain('a.csv');
    works = failing(p, 'compound.json');
    await expect(p.removeHrmsReport(c, 'a.csv', fill(''))).rejects.toThrow('full');
    await expect(p.setHrmsPrint(c, true)).rejects.toThrow('full');
    works();
    expect(JSON.stringify(valuesOf(c).hrms)).toBe(listed);
    expect(await p.folder.exists(at('a.csv'))).toBe(true);
    expect((await p.folder.entries('trash', { hidden: true }).catch(() => [])).length).toBe(trash);
  });

  it('let a found m/z from a report be cleared again', async () => {
    const { mode } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const saved: string[] = [], i = document.createElement('input');
    i.setAttribute('aria-label', 'HRMS Found m/z');
    (inside(mode).page as unknown as HTMLElement).replaceChildren(i, Object.assign(document.createElement('p'), { className: 'si-found-note' }));
    inside(mode).bind(i, () => { saved.push(i.value); });
    const p = inside(mode).project as unknown as SiProject, c = p.compounds[0];
    // (the report's value, saved already, shown in the box)
    valuesOf(c).hrms = { found: '123.0441', reports: [{ file: 'report.csv' }] };
    (inside(mode).reportMatches as unknown as Map<string, unknown>).set(c.id, null);
    inside(mode).reportMatch = async () => null;
    inside(mode).paintReports(c);
    await tick(10);
    expect(i.value).toBe('123.0441');
    type(i, '');
    expect(saved).toEqual(['']);
  });
});

describe('the values of an HRMS report under the Found box', () => {
  it('are listed with their lines, and Use puts one in the box, undone in one step', async () => {
    const { mode, p, j } = await onPage((x) => ({ kind: 'compound', id: x.compounds[0].id }));
    const c = p.compounds[0], note = Object.assign(document.createElement('p'), { className: 'si-found-note' }), picks = Object.assign(document.createElement('div'), { className: 'si-found-picks' });
    (inside(mode).page as unknown as HTMLElement).replaceChildren(note, picks);
    await p.setValue(c, 'hrms', { found: '', reports: [{ file: 'a.csv' }] });
    // (no source needed: made-up values)
    const of = { file: 'a.csv', peak: { mz: 123.0441, mono: true }, measured: false }, first = { ...of, mz: 123.0445, ppm: 3.25, line: { head: 'm/z | Intensity', row: '123.0445 | 900' } }, second = { ...of, mz: 123.0441, ppm: -0.4, unsure: true };
    const match = { ...first, ask: true, candidates: [first, second] };
    (inside(mode).reportMatches as unknown as Map<string, unknown>).set(c.id, match);
    inside(mode).reportMatch = async () => match;
    inside(mode).paintReports(c);
    await tick(20);
    expect([note.hidden, picks.hidden, (valuesOf(c).hrms as Json).found]).toEqual([true, false, '']);
    expect([...picks.children].map((r) => r.textContent)).toEqual(['Use 123.0445+3.3 ppm \u00b7 \u201cm/z | Intensity: 123.0445 | 900\u201d \u00b7 a.csv', 'Use 123.0441\u22120.4 ppm \u00b7 may be the calculated value \u00b7 a.csv']);
    picks.querySelector('button')!.click();
    await tick(60);
    // (no source needed: made-up values)
    expect(valuesOf(c).hrms).toMatchObject({ found: '123.0445', found_from: { file: 'a.csv', mz: 123.0445, picked: true } });
    const saved = async (): Promise<Json> => JSON.parse(await p.folder.readText(`${c.folder}/compound.json`)).values.hrms;
    expect((await saved()).found).toBe('123.0445');
    await j.undo();
    expect([(await saved()).found, 'found_from' in await saved()]).toEqual(['', false]);
  });
});

describe('something read while the page changes', () => {
  it('puts no figure in a text that has gone from the page', async () => {
    const { mode, p } = await onPage(() => ({ kind: 'project' }));
    const s = p.sections.find((x) => x.type === 'custom') ?? p.sections[0];
    const gone = box('Words as they were.'), placed = vi.fn(() => '');
    inside(mode).clipboard = async () => { gone.el.remove(); return { kind: 'picture', mime: 'image/png', bytes: new Uint8Array([1, 2, 3]) }; };
    await inside(mode).pasteFigure(s, new Event('paste'), placed, new Set(), gone);
    expect(placed).not.toHaveBeenCalled();
    expect(flashes.at(-1)).toMatch(/^The page was drawn again/);
  });

  it('takes away the last project’s dictionary while the next one’s is read', async () => {
    const one = await openProject('One'), two = await openProject('Two');
    const mode = makeMode();
    show(mode, tabOf(one.p, 1));
    await tick(40);
    let read = (): void => {};
    const folder = two.p.folder as unknown as Record<string, Fn>, real = folder.readText;
    vi.spyOn(folder, 'readText').mockImplementation((...a: unknown[]) => (String(a[0]).includes('dictionary') ? new Promise((r) => { read = () => r(null); }) : real.apply(folder, a)));
    expect(words.now).not.toBeNull();
    show(mode, tabOf(two.p, 2));
    expect(words.now).toBeNull();
    await tick(40);
    read();
  });
});

describe('the Live Preview', () => {
  const SRC = 's:s-1|content|@text';
  interface Live { file: { ed: { text: string; t: { paras: ParaStyle[] }; select(a: number, b: number): void; backspace(): void } }; ta: HTMLTextAreaElement; writeNow(): Promise<void>; waiting: unknown; dirty: Set<string> }
  const preview = (text: string, more: Any = {}, paras: ParaStyle[] = []) => {
    const host = document.createElement('div');
    document.body.append(host);
    const said: string[] = [], stored = { text };
    const pv = new SiPreview(host, {
      flash: (m: string) => { said.push(m); }, labelOf: () => 'Text', read: async () => stored.text, write: async (_s: string, t: string) => { stored.text = t; }, refresh: () => {}, hoverSource: () => {}, pick: () => {}, ...more,
    } as never);
    const shown = (t: string, gen?: number): void => {
      const doc = { ...newDocument(), runs: [{ text: t }], paras: t.split('\n').map((_, i) => paras[i] ?? {}) } as DocText;
      pv.show({ compiled: { doc, sources: [{ start: 0, end: t.length, src: SRC }], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true, gen } as never);
    };
    shown(text);
    const live = pv as unknown as Live;
    const typed = (at: number, t: string): void => { live.file.ed.select(at, at); for (const ch of t) live.ta.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: ch, cancelable: true, bubbles: true })); };
    return { pv, live, said, stored, shown, typed };
  };

  it('asks for a new compile after a failed save when the one waiting is older', async () => {
    const refresh = vi.fn();
    const { pv, live, shown, typed } = preview('Some words.', { refresh, write: async () => { shown('Some words.', 0); throw new Error('The disk is full.'); } });
    typed(4, 'x');
    await live.writeNow();
    expect(refresh).toHaveBeenCalled();
    shown('Some words.', pv.generation);
    await expect(pv.ready()).resolves.toBe(true);
  });

  it('takes no typing in a field just replaced until its new words show', async () => {
    const stored = { text: 'one two three' };
    const { pv, live, said, shown, typed } = preview('one two three', {
      read: async () => stored.text, write: async (_s: string, t: string) => { stored.text = t; },
      writeFormat: async (fields: { text: string }[]) => { for (const x of fields) stored.text = x.text; },
    });
    await inside(pv).replaceEach([{ a: 0, b: 3, with: 'twenty-one' }], 'Replace');
    typed(13, '!');
    await live.writeNow();
    expect(stored.text).toBe('twenty-one two three');
    expect(said.at(-1)).toMatch(/still updating/);
    shown('twenty-one two three', pv.generation);
    typed(20, '!');
    await live.writeNow();
    expect(stored.text).toBe('twenty-one two three!');
  });

  it('keeps a list taken off with Backspace', async () => {
    const writeFormat = vi.fn(async () => {});
    const { live } = preview('An item\nMore', { writeFormat }, [{ list: 'bullet' }, {}]);
    live.file.ed.select(0, 0);
    live.file.ed.backspace();
    await tick(20);
    expect(writeFormat).toHaveBeenCalledTimes(1);
    expect(live.file.ed.t.paras[0].list).toBe('bullet');
  });
});

describe('a figure’s card and the cover page', () => {
  const PNG = new Uint8Array([137, 80, 78, 71]);
  const figure = async (more: Any = {}, readOnly = false) => {
    const o = await openProject('Example', { readOnly });
    const s = o.p.sections.find((x) => x.name === 'Reaction Optimization')!, said: string[] = [];
    if (!readOnly) await o.p.setFigureEntry(s, 'f-1', { file: 'images/old.png' });
    const host = {
      project: o.p, section: s, flash: (m: string) => { said.push(m); }, chosen: () => {}, remove: async () => {},
      pickFiles: async () => [{ name: 'new.png', bytes: PNG }], step: (label: string, f: () => Promise<void>) => o.j.step(label, f), ...more,
    } as unknown as SiFigureHost;
    const fig = new SiFigureEditor(host, 'f-1', 'Figure S1');
    document.body.append(fig.el);
    return { ...o, s, fig, said };
  };

  it('says why a command can’t be done', async () => {
    const pickFiles = vi.fn(async () => { throw new Error('The file could not be read.'); });
    const locked = await figure({ pickFiles }, true);
    await locked.fig.command('picture');
    expect(pickFiles).not.toHaveBeenCalled();
    expect(locked.said).toEqual(['This SI project is open read-only.']);
    const open = await figure({ pickFiles });
    await open.fig.command('picture');
    expect(open.said).toEqual(['The figure could not be changed: The file could not be read.']);
  });

  it('writes a new picture and shows it in one step of Undo', async () => {
    const { fig, j, f, s } = await figure();
    await fig.command('picture');
    expect(fig.state.file).toBe('images/new.png');
    expect(f.files.has(`${s.folder}/images/new.png`)).toBe(true);
    await j.undo();
    expect(f.files.has(`${s.folder}/images/new.png`)).toBe(false);
    expect(JSON.parse(decode(f, `${s.folder}/section.json`)).figures['f-1'].file).toBe('images/old.png');
  });

  it('leaves what is being typed alone when the preview waits for the saves', async () => {
    const { fig, p } = await figure();
    const label = fig.el.querySelector<HTMLInputElement>('.si-label-input')!;
    label.value = 'Figure ';
    await fig.settled();
    expect(label.value).toBe('Figure ');
    const front = new SiFrontPage({ project: p, flash: () => {}, label: () => '', mentionable: () => [], titleChanged: () => {}, redraw: () => {} } as never);
    document.body.append(front.el, front.coverSpacing);
    const n = front.coverSpacing.querySelector<HTMLInputElement>('.si-front-num')!;
    n.value = '';
    await front.settled();
    expect(n.value).toBe('');
  });
});

describe('the Spectra page', () => {
  const page = async () => {
    const o = await openProject();
    const c = o.p.compounds.find((k) => spectrumItems(k).length)!;
    const x = new SiSpectraPage({
      project: o.p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }, { src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: (g: () => Promise<unknown>) => tick(5).then(g).catch(() => {}), chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"]')).toBeTruthy(), { timeout: 3000 });
    return { ...o, c, x, item: x.current!.item as Json };
  };

  it('saves what is typed before another spectrum is shown', async () => {
    const { x, item } = await page();
    const list = [...x.el.querySelectorAll<HTMLButtonElement>('.si-spectra-list button')];
    expect(list.length).toBeGreaterThan(1);
    // (typed, and still in the box: a button takes no focus on a Mac)
    x.el.querySelector<HTMLInputElement>('[data-key="text:title"]')!.value = 'My header';
    list[1].click();
    await tick(40);
    expect(item.title).toBe('My header');
  });

  it('takes back a setting that could not be saved', async () => {
    const { x, p, c, item, f } = await page();
    const works = failing(p, 'compound.json');
    await inside(x).set('id_size', 31);
    expect(item).not.toHaveProperty('pages.1.id_size');
    expect(x.el.querySelector<HTMLInputElement>('[data-key="id_size"]')!.value).not.toBe('31');
    works();
    await p.saveCompound(c);
    expect(decode(f, `${c.folder}/compound.json`)).not.toContain('31');
  });
});

describe('a scheme’s page', () => {
  const page = async (more: Any = {}) => {
    const o = await openProject();
    const scheme = o.p.schemes.find((k) => schemeEdit.editorData(k).steps.length)!, said: string[] = [];
    const x = new SiSchemePage({
      project: o.p, scheme, flash: (m: string) => { said.push(m); }, label: (r: string) => r, mentionable: () => [], contentsOf: () => null,
      molfileOf: () => ({ molblock: 'mol\n' }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
      readClipboard: async () => ({}), idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, step: (l: string, f: () => Promise<unknown>) => tick(5).then(() => o.j.step(l, f)), ...more,
    } as never);
    document.body.append(x.el);
    await x.paint();
    const step = schemeEdit.editorData(scheme).steps[0], above = (): HTMLElement => x.el.querySelector<HTMLElement>('.si-cond-top')!;
    x.picked = { kind: 'step', id: step.id, which: 'top' };
    return { ...o, x, scheme, step, above, said };
  };

  it('keeps conditions typed just before a command, saved before it', async () => {
    const { x, above, j, step } = await page();
    above().textContent = 'typed now';
    await x.command('align', 'right');
    expect(above().textContent).toBe('typed now');
    expect(step.top).toBe('typed now');
    expect(j.history(false)).toBe('Align Conditions');
    // (a name typed just before: the page stays the one the command acts on, and the tree gets the name)
    const calls: string[] = [], two = await page({ redraw: () => { calls.push('redraw'); }, renamed: () => { calls.push('renamed'); } });
    two.x.el.querySelector<HTMLInputElement>('.si-scheme-name')!.value = 'New Name';
    await two.x.command('align', 'left');
    expect(two.scheme.data.name).toBe('New Name');
    expect(calls).toEqual(['renamed']);
  });

  it('puts a drawn structure in the conditions shown by then, and nowhere when their step is gone', async () => {
    let drawn = (_: Contents): void => {};
    const { x, above, scheme, p, f, step, said } = await page({ editStructure: (_c: unknown, _t: string, done: (c: Contents) => void) => { drawn = done; } });
    const one = { atoms: [{}] } as never;
    await x.command('insert-structure');
    await x.paint();
    drawn(one);
    await tick(60);
    expect(above().querySelector('[data-ref^="struct:"]')).toBeTruthy();
    // (the whole page drawn anew, with other conditions by then)
    await x.command('insert-structure');
    await schemeEdit.setConditions(p, scheme, step.id, 'top', 'Newer text');
    x.el.remove();
    drawn(one);
    await tick(60);
    expect(step.top).toMatch(/^Newer text@struct\{s-[^}]+\}$/);
    document.body.append(x.el);
    await x.paint();
    await x.command('insert-structure');
    const files = f.files.size;
    schemeEdit.editorData(scheme).steps.splice(schemeEdit.editorData(scheme).steps.findIndex((s) => s.id === step.id), 1);
    await p.saveScheme(scheme);
    drawn(one);
    await tick(60);
    expect(f.files.size).toBe(files);
    expect(said.at(-1)).toMatch(/^The structure could not be added/);
  });

  it('saves conditions, a label and a yield again that could not be saved', async () => {
    const { x, above, scheme, p, f, said } = await page();
    const works = failing(p, 'scheme.json');
    above().textContent = 'typed cond';
    const at = (name: string) => [...x.el.querySelectorAll<HTMLInputElement>('.si-scheme-box input')].find((i) => (i.getAttribute('aria-label') ?? '').includes(name))!;
    const lab = at('label'), yl = at('ield');
    lab.value = 'typed label';
    yl.value = '12%';
    x.commit();
    await tick(80);
    expect(said.length).toBe(3);
    works();
    x.commit();
    await tick(80);
    const saved = decode(f, `${scheme.folder}/scheme.json`);
    for (const t of ['typed cond', 'typed label', '12%']) expect(saved).toContain(t);
  });

  it('keeps typing that could not be saved, and does no command over it', async () => {
    const { x, above, scheme, p, f, said } = await page();
    const works = failing(p, 'scheme.json');
    const shown = above(), steps = schemeEdit.editorData(scheme).steps.length;
    shown.textContent = 'typed cond';
    await x.command('add-step');
    await tick(40);
    expect(said).toHaveLength(1);
    // (drawn again for another reason: the box with the typing stays)
    await x.paint();
    expect(above()).toBe(shown);
    expect(shown.textContent).toBe('typed cond');
    works();
    await x.command('add-step');
    await tick(40);
    expect(schemeEdit.editorData(scheme).steps).toHaveLength(steps + 1);
    expect(above().textContent).toBe('typed cond');
    expect(decode(f, `${scheme.folder}/scheme.json`)).toContain('typed cond');
  });

  it('does not save typing by itself over what another program saved there meanwhile', async () => {
    const { x, above, scheme, f, said, step } = await page();
    const rel = `${scheme.folder}/scheme.json`, theirs = JSON.parse(decode(f, rel)) as Json;
    // (told of at the first save, whoever asked for it)
    ((theirs.editor as Json).steps as Json[]).find((s) => s.id === step.id)!.top = 'theirs';
    f.files.set(rel, new TextEncoder().encode(JSON.stringify(theirs)));
    above().textContent = 'mine';
    await x.command('add-step');
    await tick(40);
    expect(said).toHaveLength(1);
    expect(decode(f, rel)).toContain('theirs');
    await x.command('add-step');
    await tick(40);
    expect(decode(f, rel)).toContain('theirs');
    expect(decode(f, rel)).not.toContain('mine');
    expect(above().textContent).toBe('theirs');
    // (refused, then typed again as it was, before anything is drawn again: it replaces theirs)
    const two = JSON.parse(decode(f, rel)) as Json;
    ((two.editor as Json).steps as Json[]).find((s) => s.id === step.id)!.top = 'theirs too';
    f.files.set(rel, new TextEncoder().encode(JSON.stringify(two)));
    // (typed again, it replaces theirs)
    above().textContent = 'mine';
    x.commit();
    await tick(40);
    expect(decode(f, rel)).toContain('theirs too');
    above().dispatchEvent(new Event('input', { bubbles: true }));
    x.commit();
    await tick(40);
    expect(decode(f, rel)).toContain('mine');
  });
});

describe('a table’s card', () => {
  const TABLE = 't-1ece4eb2';
  const table = async (more: Any = {}) => {
    const o = await openProject();
    const s: SiSection = o.p.sections.find((x) => x.name === 'Reaction Optimization')!, said: string[] = [];
    const labelled = vi.fn();
    const e = new SiTableEditor({
      project: o.p, section: s, flash: (m: string) => { said.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {},
      textWidth: () => 468, painter: () => null, stopPainting: () => {}, labelChanged: labelled, step: (l: string, f: () => Promise<void>) => o.j.step(l, f),
      pickFiles: async () => [{ name: 'new.png', bytes: new Uint8Array([137, 80, 78, 71]) }], ...more,
    } as unknown as SiTableHost, TABLE, 'Table S1');
    document.body.append(e.el);
    await e.load();
    return { ...o, s, e, said, labelled };
  };

  it('keeps the looks of one cell pasted into a cell', async () => {
    const { e } = await table({ readClipboard: async () => ({ kind: 'text', text: 'CH2' }) });
    const cell = e.el.querySelector<HTMLElement>('td .si-rich')!;
    cell.focus();
    paste(cell, '<table><tr><td>CH<sub>2</sub></td></tr></table>', 'CH2');
    await tick(20);
    expect(ran).toEqual([['insertHTML', 'CH<sub>2</sub>']]);
  });

  it('leaves no picture, and no step of Undo, when the table can’t be saved', async () => {
    const { e, f, j, p, said } = await table();
    const files = [...f.files.keys()], undo = j.history(false);
    failing(p, '.json');
    await e.command('picture');
    expect([...f.files.keys()]).toEqual(files);
    expect(j.history(false)).toBe(undo);
    expect(said).toEqual(['The table could not be saved: The disk is full.']);
  });

  it('saves a label and footnotes again that could not be saved', async () => {
    const { e, p, s, labelled } = await table();
    const label = e.el.querySelector<HTMLInputElement>('.si-label-input')!, notes = e.el.querySelector<HTMLElement>('.si-tnotes .si-rich')!;
    const works = failing(p, '.json');
    type(label, 'Table A');
    notes.textContent = 'a) New note.';
    await e.commit();
    await tick(10);
    expect(labelled).not.toHaveBeenCalled();
    works();
    await e.commit();
    await tick(10);
    const t = (await p.readTable(s, TABLE))!;
    expect(t.label).toBe('Table A');
    expect(t.footnotes).toEqual(['a) New note.']);
    expect(labelled).toHaveBeenCalledTimes(1);
  });
});
