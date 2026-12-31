// @vitest-environment jsdom
//
// SI Projects, NMR lists and HRMS lines: small faults in reading typed data, and in Formula Style, Fix All, Spelling and Crop on SI text and
// pictures. Masses are sums of the atoms' (NIST Atomic Weights and Isotopic Compositions with Relative Atomic Masses: 1H 1.00782503, 12C 12,
// 16O 15.99491462, 35Cl 34.96885268, 103Rh 102.905498) less an electron's (CODATA, 0.00054858): C10H13O+ 149.0961, Rh2C16H24Cl2+ 491.9360.
import { crc32 } from '../src/render/image-header';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseAdduct } from '../src/chem/hrms';
import { readMeltingPoint } from '../src/chem/bench';
import { parsePeakReport } from '../src/chem/nmr/check';
import { newDocument, type DocText } from '../src/document/document';
import { revText } from '../src/document/revisions';
import { findRows, parseUserTable } from '../src/kb/tables';
import type { TextRun } from '../src/model';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject } from '../src/si/project';
import { attachmentDir, spectrumItems } from '../src/si/spectra';
import { linkTypedIds, mentionCounts, type SiView } from '../src/si/manuscript';
import { readPeaks } from '../src/si/nmr';
import { parseCompound, parseData } from '../src/si/si-import';
import { typingPrefs } from '../src/text/typing';
import { formulaStyleRange } from '../src/ui/si-formula';
import { jfifWithDpi, printedSize, renderEdited } from '../src/ui/si-crop';
import { SiMode } from '../src/ui/si-mode';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { checkSpelling, spellingMenu } from '../src/ui/si-spell';

/** The words load when a test says so. */
const words = vi.hoisted(() => ({ load: () => {}, asked: () => {} }));
vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  return { ...real, loadSpeller: () => new Promise((ok) => { words.load = () => ok(new real.Speller({ english: 'none\nhere', chemistry: '', lab: '' })); words.asked(); }) };
});

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
let over = '';
beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.CSS = { highlights: new Map() };
  g.Highlight = class extends Set<Range> {};
  Range.prototype.getClientRects = function (this: Range) {
    return (this.toString() === over ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList;
  };
  // (what the browser's editing does with the selection, as far as these commands need it)
  document.execCommand = ((command: string, _ui: boolean, value: string) => {
    const r = getSelection()!.getRangeAt(0);
    if (command !== 'insertHTML') return false;
    r.deleteContents();
    r.insertNode(document.createRange().createContextualFragment(value));
    return true;
  }) as typeof document.execCommand;
  document.queryCommandState = () => false;
});
afterEach(() => { document.body.replaceChildren(); });
const boxOf = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.className = 'si-rich';
  box.contentEditable = 'true';
  box.tabIndex = 0;
  box.innerHTML = html;
  document.body.append(box);
  return box;
};

describe('HRMS lines', () => {
  it('a number typed below the line that is the ion’s charge is how many, not a mass number', () => {
    // no source needed: how many atoms the text says, no mass
    for (const a of ['[M+₆Li]6+', '[M+₆Li]⁶⁺', '[M-₆Li]6-']) expect(parseAdduct(a)!.parts.map((x) => [x.count, x.formula]), a).toEqual([[6, 'Li']]);
    expect(parseAdduct('[M+5H+₆Li]6+')!.parts.map((x) => [x.count, x.formula])).toEqual([[5, 'H'], [1, '[6Li]']]);
    // (the isotope still, with another charge)
    expect(parseAdduct('[M+₆Li]+')!.parts.map((x) => [x.count, x.formula])).toEqual([[1, '[6Li]']]);
  });
  const read = (line: string) => { const c = parseCompound('1', 'Example', []); parseData(line, c); return { h: c.values.hrms as Record<string, string>, w: c.warnings }; };
  // (m/z from the atomic masses of NIST and CODATA's electron mass, as summed at the top of this file)
  it('an ion printed before "calcd" is read as one after it', () => {
    expect(read('HRMS (ESI) m/z: {Rh(COD)Cl}₂⁺ calcd 491.9360, found 491.9358').h).toMatchObject({ adduct: '[M]+', formula: 'C16H24Cl2Rh2+' });
    expect(read('HRMS (ESI) m/z: [C10H13O]⁺ calcd 149.0961, found 149.0960').h).toEqual(read('HRMS (ESI) m/z calcd for [C10H13O]⁺ 149.0961, found 149.0960').h);
    // (an adduct there is the adduct)
    expect(read('HRMS (ESI) m/z: [M+H]⁺ calcd for C10H12O 149.0961, found 149.0960').h).toMatchObject({ adduct: '[M+H]+', formula: 'C10H12O' });
  });
  it('an adduct typed with spaces, or an ionization, before "calcd" stays what it is', () => {
    // no source needed: how an adduct is typed
    for (const [typed, adduct] of [['[M + H]+', '[M+H]+'], ['(M + H)⁺', '[M+H]+'], ['[M + Na]+', '[M+Na]+'], ['[M − H]−', '[M−H]−'], ['[M + NH4]+', '[M+NH4]+'], ['[M + H – H2O]+', '[M+H−H2O]+'], ['M + Na+', '[M+Na]+']]) {
      const { h, w } = read(`HRMS (ESI) m/z: ${typed} calcd 149.0961, found 149.0960`);
      expect([h.adduct, w], typed).toEqual([adduct, []]);
    }
    expect(read('HRMS ESI+ calcd 149.0961, found 149.0960').h.ionization).toBe('ESI+');
    // (methyl benzoate's radical cation, C8H8O2 136.0524, summed as the others)
    expect(read('HRMS (EI)+ calcd: 136.0524 (C8H8O2), found 136.0520').h).toMatchObject({ adduct: '[M]+•' });
    for (const by of ['(EI)+', '(EI)−', '(ESI)+', '(Q-TOF)+', '(QTOF)+', '(LC-ESI)+', '(DEI)+', '(nanoESI)+', '(FT-ICR)+', '(LIFDI)+', '(DCI-NH3)+']) expect(JSON.stringify(read(`HRMS ${by} calcd: 136.0524 (C8H8O2), found 136.0520`).h), by).toContain(by.slice(1, by.indexOf(')')));
    // (an ion in round brackets right there is one: protonated methyl benzoate, C8H9O2⁺ 137.0597, summed as the others)
    expect(read('HRMS (C8H9O2)+ calcd 137.0597, found 137.0595').h).toEqual(read('HRMS calcd for (C8H9O2)+ 137.0597, found 137.0595').h);
    expect(read('HRMS (C8H9O2)+ calcd 137.0597, found 137.0595').h.formula).toBeTruthy();
  });
  it('a formula left out as it doesn’t give the m/z is said, also with no adduct printed', () => {
    const { h, w } = read('HRMS (ESI) calcd for C10H12O 160.0000, found 160.0001');
    expect(h.formula).toBeUndefined();
    expect(w.join(' ')).toContain('C₁₀H₁₂O');
    // (nothing is said of adducts that were not tried)
    expect(read('HRMS (ESI) calcd for C10H12O 149.0961, found 149.0960').w.join(' ')).not.toContain('no usual one');
  });
});

describe('melting points and shift columns', () => {
  it('a compound that loses water on melting melts there', () => {
    // no source needed: made-up temperatures
    expect(readMeltingPoint(['120 °C (loses water on melting)'])?.c).toBe(120);
    expect(readMeltingPoint(['120 °C (loses water)'])).toBeNull();
    expect(readMeltingPoint(['120 °C (loses water but not on melting)'])).toBeNull();
    expect(readMeltingPoint(['95 °C (glass transition on melt-quenched sample)'])).toBeNull();
    const c = parseCompound('1', 'Example', []);
    parseData('Mp 120 °C (loses water on melting)', c);
    expect(c.values.mp).toEqual({ value: '120' });
    expect(readMeltingPoint(['120 °C (loses water before melting)'])).toBeNull();
    expect(readMeltingPoint(['120 °C (loses water and melts later); mp 180 °C'])?.c).toBe(180);
    for (const t of ['(loses water and melting not observed)', '(Glass transition on melted sample)']) expect(readMeltingPoint([`120 °C ${t}`])?.c, t).not.toBe(120);
    expect(readMeltingPoint(['120 °C (loses water as it melts slowly)'])?.c).toBe(120);
  });
  it('a ΔH column named by a two-dimensional spectrum holds proton shifts', () => {
    const found = (heading: string) => findRows(parseUserTable(`Atom\t${heading}\nH-2\t7.26`, 'user-a', 'Shifts')!, '7.25 ppm').length;
    expect(found('ΔH (¹H–¹³C HSQC)')).toBe(1);
    for (const h of ['ΔH (gHSQC)', 'ΔH (¹³C–¹H HSQC)', 'δH (¹³C–¹H HSQC)']) expect(found(h), h).toBe(1);
    expect(found('ΔH (kJ/mol)')).toBe(0);
  });
});

describe('carbon lists', () => {
  const H = '13C NMR (101 MHz, CDCl3) δ ';
  const check = (list: string) => { const l = parsePeakReport(H + list).lists[0]; return [l.peaks.map((p) => [p.lo, p.hi]), l.longNote ?? null] as const; };
  const si = (list: string) => { const r = readPeaks(H + list, '13C'); return [r.peaks.map((p) => [p.shift, p.end ?? p.shift]), r.note] as const; };
  it('a bare number in square brackets after a shift is said to be left out', () => {
    for (const read of [check, si]) {
      const [peaks, note] = read('170.5 [9.8], 128.4 (CH) [12.5], 21.0');
      expect(peaks.map((p) => p[0])).toEqual([170.5, 128.4, 21]);
      expect(note).toContain('[9.8] and [12.5] were not read');
      expect(read('170.5 [H-2, 3.4], 21.0')[1]).toBeNull();
      expect(read('170.5, 60.5. [α]D 20.5 [1.2] (c 1.0, CHCl3)')[1]).toBeNull();
    }
  });
  it('a range of shifts with a label after each end is one range', () => {
    for (const read of [check, si]) for (const range of ['14.1 C to 14.3 C', '14.1 C–14.3 C', '14.1C to 14.3C']) {
      expect(read(`170.5, ${range}, 60.5`)[0], range).toEqual([[170.5, 170.5], [14.1, 14.3], [60.5, 60.5]]);
      expect(read(`170.5, ${range}`)[0], range).toEqual([[170.5, 170.5], [14.1, 14.3]]);
      expect(read(`${range}, 60.5`)[0], range).toEqual([[14.1, 14.3], [60.5, 60.5]]);
      expect(read(`170.5, ${range}, 20.1 C to 20.3 C, 60.5`)[0], range).toEqual([[170.5, 170.5], [14.1, 14.3], [20.1, 20.3], [60.5, 60.5]]);
    }
    for (const read of [check, si]) for (const list of ['C 14.1 C to 14.3 C, 60.5', ': 14.1 C to 14.3 C, 60.5', '14.123 C to 14.321 C, 60.5']) expect(read(list)[0][0].map((x) => Math.round(x * 10) / 10), list).toEqual([14.1, 14.3]);
    // (two carbons, with different labels or a negative shift, stay two)
    for (const read of [check, si]) {
      expect(read('170.5, 30.1 Cq–29.3 CH2, 14.1')[0]).toHaveLength(4);
      expect(read('170.5, 1.2 CH3 −0.5 CH3, 60.5')[0]).toHaveLength(4);
    }
  });
});

describe('Make Compound Numbers', () => {
  const target = (key: string, label: string) => ({ key, kind: 'compound', label, caption: '' });
  const view = { targets: [target('c-1ab', '1ab'), target('c-1a', '1a')], pages: new Map() } as unknown as SiView;
  const doc = (runs: TextRun[]): DocText => ({ ...newDocument(), runs, paras: [{}] }) as DocText;
  const rev = (kind: 'ins' | 'del', over?: string) => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z', ...(over ? { over: { author: over, date: '2026-01-01T00:00:00Z' } } : {}) });
  it('leaves a number of which one digit was put in before it was deleted', () => {
    const t = doc([{ text: 'Ester ' }, { text: '1', bold: true, rev: rev('del', 'Researcher') }, { text: '2', bold: true, rev: rev('del') }, { text: ' was made.' }]);
    expect(linkTypedIds(t, view).made).toBe(0);
  });
  it('counts a mention by the letters it links', () => {
    const t = linkTypedIds(doc([{ text: 'Ester ' }, { text: '1a', bold: true }, { text: 'b', bold: true, italic: true }, { text: ' was made.' }]), view).t;
    expect(Object.values(t.objects).flatMap((o) => (o.kind === 'seq' ? Object.entries(o.si ?? {}) : []))).toEqual([['a', 'c-1a']]);
    expect([...mentionCounts(t, view)]).toEqual([['c-1a', 1]]);
    const same = linkTypedIds(doc([{ text: 'Ester ' }, { text: '1a', bold: true, italic: true }, { text: 'b', bold: true, italic: true }, { text: ' was made.' }]), view).t;
    expect([...mentionCounts(same, view)]).toEqual([['c-1ab', 1]]);
  });
});

describe('Formula Style in SI text', () => {
  const flashes: string[] = [];
  const style = (box: HTMLElement): void => {
    getSelection()!.selectAllChildren(box);
    flashes.length = 0;
    const m = Object.create(SiMode.prototype) as { formulaStyle(): void };
    Object.defineProperty(m, 'host', { value: { flash: (t: string) => flashes.push(t) } });
    m.formulaStyle();
  };
  it('reads no formula across a line break', () => {
    // no source needed: how methane is written
    const box = boxOf('<div>CH4 and CO<br>2 of them</div>'), r = document.createRange();
    r.selectNodeContents(box);
    formulaStyleRange(r);
    expect(box.innerHTML).toBe('<div>CH<sub>4</sub> and CO<br>2 of them</div>');
  });
  it('says so where the first letter of several paragraphs would be put in italics', () => {
    const html = '<div>d6-DMSO</div><div>H2O</div>', box = boxOf(html);
    style(box);
    expect(box.innerHTML).toBe(html);
    expect(flashes.join()).toContain('italics');
    const one = boxOf('d6-DMSO');
    style(one);
    expect(one.innerHTML).toBe('<i>d</i><sub>6</sub>-DMSO');
  });
  it('makes one range for all the paragraphs, which the browser moves at every change', () => {
    const box = boxOf('<div>in H2O</div>'.repeat(200)), made = vi.spyOn(document, 'createRange');
    style(box);
    const n = made.mock.calls.length;
    made.mockRestore();
    expect(flashes).toEqual([]);
    expect(n).toBeLessThan(50);
  });
});

it('Fix All reads the whole box for its last changes only', () => {
  const was = typingPrefs.spelling;
  typingPrefs.spelling = false;
  try {
    const box = boxOf('<div>in H2SO4 now</div>'.repeat(120));
    checkSpelling(box);
    over = 'H2SO4';
    spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
    let reads = 0;
    const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
    Object.defineProperty(box, 'innerHTML', { configurable: true, get() { reads++; return html.get!.call(this) as string; } });
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Fix All'))!.click();
    expect(box.querySelectorAll('sub')).toHaveLength(240);
    expect(reads).toBeLessThan(100);
  } finally { typingPrefs.spelling = was; }
});

it('Spelling stays off a page gone to while its words were loading', async () => {
  const page = document.createElement('div');
  document.body.append(page);
  page.innerHTML = '<div class="si-rich" contenteditable="true">none</div>';
  const flashes: string[] = [], p = {}, m = Object.create(SiMode.prototype) as { command(c: string): Promise<void> };
  for (const [k, value] of Object.entries({ project: p, pageCollapsed: false, page, pick: { kind: 'project' }, commitAll: async () => {}, host: { flash: (t: string) => flashes.push(t) } })) Object.defineProperty(m, k, { value, writable: true });
  const asked = new Promise<void>((ok) => { words.asked = ok; }), going = m.command('spelling');
  await asked;
  (m as unknown as { pick: object }).pick = { kind: 'warnings' };
  page.innerHTML = '<div class="si-rich" contenteditable="true">Na2SO4 here</div>';
  words.load();
  await going;
  expect(getSelection()!.toString()).toBe('');
  expect(flashes).toEqual([]);
});

describe('pictures whose resolution across and down differ', () => {
  const chunk = (name: string, ...data: number[]): number[] => [0, 0, 0, data.length, ...[...name].map((c) => c.charCodeAt(0)), ...data, ...four(crc32(Uint8Array.from([...[...name].map((c) => c.charCodeAt(0)), ...data])))];
  const four = (n: number): number[] => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  /** A PNG of 600 by 300 pixels at 300 by 150 dots per inch: 2 by 2 inches. */
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', ...four(600), ...four(300), 8, 2, 0, 0, 0), ...chunk('pHYs', ...four(11811), ...four(5906), 1), ...chunk('IDAT'), ...chunk('IEND')]);
  beforeAll(() => {
    (globalThis as Record<string, unknown>).createImageBitmap = async () => ({ width: 600, height: 300, close: () => {} });
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {}, set: () => true })) as never;
    HTMLCanvasElement.prototype.toBlob = function (ok: BlobCallback, type?: string) { ok({ type, arrayBuffer: async () => png.buffer } as unknown as Blob); };
  });
  it('are read by what the file is, not by its name', async () => {
    const size = (await printedSize('figure.jpg', png))!;
    expect(size.w / size.h).toBeCloseTo(1, 3);
    const got = await renderEdited('figure.jpg', png, { original: 'figure.jpg', rotate: 0, flip: true, crop: { l: 0, t: 0, r: 0, b: 0 } });
    expect(got?.mime).toBe('image/png');
  });
  it('are cropped to the proportions they print with', async () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    URL.createObjectURL = () => 'data:,';
    URL.revokeObjectURL = () => {};
    const entry: Record<string, unknown> = { file: 'figure.png' };
    const p = { readOnly: false, folder: { readBytes: async () => png }, figureOwnerOf: async () => ({ entry, folder: '' }), setFigureEntry: async (_f: unknown, _i: string, e: object) => { Object.assign(entry, e); return true; } };
    const m = Object.create(SiMode.prototype) as Record<string, unknown>;
    for (const [k, value] of Object.entries({ project: p, commitAll: async () => {}, host: { flash: () => {} }, activeFigure: null, act: async (f: () => Promise<void>) => { await f().catch(() => {}); } })) Object.defineProperty(m, k, { value, writable: true });
    void (m.editPicture as (id: string, how: string) => Promise<void>)('f-1', 'crop');
    const ratio = await vi.waitFor(() => { const s = document.querySelector<HTMLSelectElement>('.si-crop-sides select'); if (!s) throw new Error('not open'); return s; });
    ratio.value = '1';
    ratio.dispatchEvent(new Event('change'));
    // (2 by 2 inches is square as it is)
    expect([...document.querySelectorAll<HTMLInputElement>('.si-crop-sides input')].map((x) => Math.round(Number(x.value)))).toEqual([0, 0, 0, 0]);
  });
  it('are shown on the Spectra page as they print', async () => {
    const f = new MemoryFolder('Example'), walk = (dir: string): void => {
      for (const n of readdirSync(dir)) {
        const x = join(dir, n);
        if (statSync(x).isDirectory()) walk(x);
        else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
      }
    };
    walk(FIXTURE);
    const p = await SiProject.open(new JournalFolder(f)), c = p.compounds[0];
    await p.setValue(c, 'spectra', [{ file: 'h.png', type: '1H' }]);
    delete c.data.spectra_order;
    await p.folder.writeBytes(`${c.folder}/${attachmentDir(c, spectrumItems(c)[0][0])}/h.png`, png);
    const x = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '1', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [], contentBox: async () => null, inkMap: async () => null, act: async (g: () => Promise<unknown>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.current?.src).toBeTruthy());
    expect(x.current!.aspect).toBeCloseTo(1, 3);
  });
});

it('a JPEG with its resolution in dots per centimeter keeps its proportions', () => {
  const jpg = new Uint8Array(24);
  jpg.set([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]);
  const said = (x: number, y: number) => { const b = jfifWithDpi(jpg, x, y); return [b[13], b[14] * 256 + b[15], b[16] * 256 + b[17]]; };
  expect(said(5 * 2.54, 6 * 2.54)).toEqual([2, 5, 6]);
  expect(said(300, 150)).toEqual([1, 300, 150]);
  expect(said(127, 254)).toEqual([1, 127, 254]);
});
