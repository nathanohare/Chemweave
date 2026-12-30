// @vitest-environment jsdom
//
// Lows of NMR lists, HRMS lines, melting and boiling points and SI pictures (coordinators #2758, #2765). The temperatures, pressures, shifts and masses
// are made up: each test is of how a text is read, not of a compound.
import { describe, expect, it, vi } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { ownFlash } from '../src/chem/source-values';
import { crc32 } from '../src/render/image-header';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';
import { parseCompound, parseData } from '../src/si/si-import';
import { SiPictures } from '../src/ui/si-picture';
import { checkSpelling, spellingMenu } from '../src/ui/si-spell';
import { typingPrefs } from '../src/text/typing';

describe('physical data', () => {
  it('water lost in brackets with the melting is a melting point', () => {
    for (const t of ['120 °C (loses water, melts)', '120 °C (loses H2O, and melts)']) expect(readMeltingPoint([t]), t).toEqual({ c: 120 });
    expect(readMeltingPoint(['120 °C (loses water)'])).toBeNull();
    expect(readMeltingPoint(['120 °C (loses water, melts at 200 °C)'])).toEqual({ c: 200 });
    expect(readMeltingPoint(['120 °C (glass transition, melts)'])).toBeNull();
    // (nor is it the solvent of a melting point in an SI)
    const c = parseCompound('1', 'Example', []);
    parseData('mp 120 °C (loses water, melts) (hexane).', c);
    expect(c.values.mp).toMatchObject({ value: '120', solvent: 'hexane' });
  });
  it('water lost and a melting at a temperature of its own is a melting point there', () => {
    for (const t of ['loses water and melts at 200 °C', 'loses water with melting at 200 °C']) expect(readMeltingPoint([`120 °C (${t})`]), t).toEqual({ c: 200 });
  });
  it('water lost before a melting said to come later is none', () => {
    for (const t of ['melts afterwards', 'melts afterward', 'melts subsequently', 'melts much later', 'melts shortly after', 'melts thereafter', 'melts on further heating']) expect(readMeltingPoint([`120 °C loses water and ${t}`]), t).toBeNull();
    expect(readMeltingPoint(['120 °C loses water and melts'])).toEqual({ c: 120 });
  });
  it('a pressure is the boiling point’s own where another one after it is said to be the vapor pressure', () => {
    for (const t of ['; VP 1 mm Hg', '. VP 1 mm Hg', ' with VP 1 mm Hg', ', P = 1 mm Hg', ' -- VP 1 mm Hg', ' ⇒ VP 1 mm Hg', ' and VP 1 mm Hg', ', P 1 mm Hg']) expect(readBoilingPoint([`100 °C, 10 mm Hg, at 25 °C${t}`]), t).toMatchObject({ estimate: true, from: { c: 100 } });
    expect(readBoilingPoint(['100 °C, 10 mm Hg, at 25 °C'])).toEqual({ c: 100, estimate: false });
    expect(readBoilingPoint(['100 °C, 10 mm Hg, at 25 °C; VP 1 mm Hg at 0 °C'])).toEqual({ c: 100, estimate: false });
  });
});

describe('spectra', () => {
  it('a list in square brackets with whole numbers or decimal commas is read by Check NMR Data', () => {
    const shifts = (t: string) => parsePeakReport(t).lists.flatMap((l) => l.peaks).map((p) => p.lo ?? p);
    const C = '13C NMR (101 MHz, CDCl3) ', H = '1H NMR (400 MHz, CDCl3) ';
    for (const [a, b] of [[`${C}δ [170, 128, 21]`, `${C}δ 170, 128, 21`], [`${C}δ [170,5, 128,4, 21,0].`, `${C}δ 170,5, 128,4, 21,0.`], [`${H}δ [7,26 (m, 5H), 0,12 (s, 9H)]`, `${H}δ 7,26 (m, 5H), 0,12 (s, 9H)`], [`${H}δ [7,40–7,28 (m, 5H), 3,10 (s, 3H)]`, `${H}δ 7,40–7,28 (m, 5H), 3,10 (s, 3H)`], [`${C}: [170, 128, 21]`, `${C}: 170, 128, 21`]]) {
      expect(shifts(a), a).toEqual(shifts(b));
      expect(shifts(a).length, a).toBeGreaterThan(1);
    }
    // (references cited after a frequency are none, in an SI Project's reports too)
    for (const [t, n] of [[`${C}δ 170.5, 21.0. Spectra agree with those reported (CDCl3, 101 MHz) [23, 24].`, 2], [`${H}δ 7.26 (s, 5H). Data match the literature (400 MHz) [3, 5].`, 1], [`${C}δ 170.5, 21.0 (CDCl3, 101 MHz) [12, 14–16].`, 2], [`${C}[170.5, 128.4, 21.0]`, 3], [`${C}[170,5; 128,4; 21,0]`, 3]] as const) expect([readPeaks(t).peaks.length, shifts(t).length], t).toEqual([n, n]);
    // (a reference's shift before the list is none of it)
    expect(shifts(`${C}δ [77, 78] 170.5, 21.0`)).toEqual(shifts(`${C}δ 170.5, 21.0`));
  });
  it('a flash point below zero after “=” with an en dash is below zero', () => {
    expect(['Flash point = –18 °C', 'Flash point (closed cup)=–18 °C', 'Flash point [–18 °C]', '20 °C –30 °C'].map((x) => ownFlash(x).includes('-'))).toEqual([true, true, true, false]);
  });
  it('a range with the carbon after each end is one signal after “ppm” or with the carbon in brackets', () => {
    const count = (t: string): number[] => [parsePeakReport(t).lists.flatMap((l) => l.peaks).length, readPeaks(t).peaks.length];
    for (const t of ['(ppm) 14.1 C to 14.3 C, 21.0.', 'ppm 14.1 C–14.3 C, 21.0.', '14.1 (C) to 14.3 (C), 21.0.', '29.3 (CH2)–29.7 (CH2), 21.0.', '29.3 (CH₂)–29.7 (CH₂), 21.0.', '14.1 ( C ) to 14.3 ( C ), 21.0.', '21.0, 14.1 (C) to 14.3 (C) ppm.']) expect(count(`13C NMR (101 MHz, CDCl3) δ ${t}`), t).toEqual([2, 2]);
    expect(count('13C NMR (101 MHz, CDCl3) δ 14.1 (C), 14.3 (C), 21.0.')).toEqual([3, 3]);
  });
  const hrms = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return { calcd: c.hrms_calcd, formula: (c.values.hrms as { formula?: string } | undefined)?.formula, said: c.warnings.join() }; };
  // C10H12O: M 148.0883 from NIST monoisotopic masses (¹²C 12, ¹H 1.00782503223, ¹⁶O 15.99491461957), less an electron (CODATA 2018)
  it('“calc.” in an HRMS line is read as “calcd”', () => {
    expect(hrms('HRMS (EI) m/z calc. for C10H12O 148.0883, found 148.0885.')).toMatchObject({ calcd: '148.0883', formula: 'C10H12O' });
    expect(hrms('HRMS (ESI): calc. [M+H]+ 149.0961, found 149.0960.').calcd).toBe('149.0961');
    for (const calc of ['calc.:', 'calc. =', 'calc for C10H12O']) expect(hrms(`HRMS (EI): m/z ${calc} 148.0883; found: 148.0885.`).calcd, calc).toBe('148.0883');
    for (const found of ['found', 'Found', 'Obsd.', 'Observed', 'Measured']) expect(hrms(`HRMS (EI): m/z calc. ${found} 148.0885.`).calcd, found).toBe('');
  });
  it('a formula with its adduct beside it before “calcd” is read', () => {
    // C10H13O⁺: 149.0961 from the same NIST monoisotopic masses, less an electron (CODATA 2018)
    for (const t of ['[M+H]+ C10H13O calcd', 'C10H13O [M+H]+ calcd', 'C10H13O+ [M+H]+ calcd', '[M+H]+ calcd for C10H13O']) expect(hrms(`HRMS (ESI) m/z: ${t} 149.0961, found 149.0960.`), t).toMatchObject({ calcd: '149.0961', formula: 'C10H12O' });
  });
  it('a formula without a charge before “calcd” is read', () => {
    expect(hrms('HRMS (EI): C10H12O calcd 148.0883, found 148.0885.')).toMatchObject({ calcd: '148.0883', formula: 'C10H12O' });
    expect(hrms('HRMS (ESI) m/z: C10H12O calcd 148.0883, found 148.0885.').said).toContain('no adduct is printed');
    expect(hrms('HRMS (EI) in CH2Cl2: calcd 148.0883, found 148.0885.').said).toBe('');
  });
});

describe('previews of SI pictures', () => {
  /** A PNG's start: its size, and its resolution across and down in pixels a meter (PNG 1.2, 4.1.1 and 4.2.4.2). */
  const png = (w: number, h: number, x: number, y: number): Uint8Array => {
    const b = new Uint8Array(8 + 25 + 21 + 12), v = new DataView(b.buffer), name = (at: number, s: string): void => { for (let i = 0; i < 4; i++) b[at + i] = s.charCodeAt(i); };
    b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
    v.setUint32(8, 13); name(12, 'IHDR'); v.setUint32(16, w); v.setUint32(20, h); b.set([8, 6], 24);
    v.setUint32(33, 9); name(37, 'pHYs'); v.setUint32(41, x); v.setUint32(45, y); b[49] = 1;
    v.setUint32(29, crc32(b.subarray(12, 29))); v.setUint32(50, crc32(b.subarray(37, 50)));
    name(58, 'IEND'); v.setUint32(62, crc32(b.subarray(58, 62)));
    return b;
  };
  it('have the proportions they are printed with', async () => {
    const sizes: number[][] = [], g = globalThis as unknown as Record<string, unknown>;
    g.createImageBitmap = async () => ({ close: () => {} });
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: (_b: unknown, _x: number, _y: number, w: number, h: number) => { sizes.push([w, h]); } })) as never;
    HTMLCanvasElement.prototype.toBlob = (f: (b: unknown) => void) => { f({ arrayBuffer: async () => new ArrayBuffer(1) }); };
    URL.createObjectURL = () => 'blob:example';
    const shown = async (file: Uint8Array): Promise<void> => {
      const pictures = Object.create(SiPictures.prototype) as SiPictures;
      Object.defineProperty(pictures, 'host', { value: { section: null, project: { readSectionFile: async () => file } } });
      const box = pictures.preview('files/example.png', []);
      await vi.waitFor(() => expect(box.querySelector('img')).not.toBeNull());
    };
    // (twice as many pixels across as down for the same length: 200 × 100 pixels print as a square)
    await shown(png(200, 100, 7874, 3937));
    expect(sizes).toEqual([[100, 100]]);
    await shown(png(200, 100, 3937, 3937));
    expect(sizes).toHaveLength(1);
  });
});

describe('Fix All in SI text', () => {
  it('is undone, and done again, in one step', async () => {
    const was = typingPrefs.spelling, g = globalThis as unknown as Record<string, unknown>;
    typingPrefs.spelling = false;
    g.CSS = { highlights: new Map() };
    g.Highlight = class extends Set<Range> {};
    Range.prototype.getClientRects = function (this: Range) { return (this.toString() === 'H2SO4' ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList; };
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.contentEditable = 'true';
    box.tabIndex = 0;
    box.innerHTML = '<div>in H2SO4 now</div><div>a line</div><div>of H2SO4 too</div><div>and H2SO4</div>';
    document.body.append(box);
    // (the browser's editing: a step for each change, taken back and done again one by one, as Chromium does it)
    const undone: string[] = [], redone: string[] = [];
    const step = (from: string[], to: string[], inputType: string): boolean => {
      if (!from.length) return false;
      to.push(box.innerHTML);
      box.innerHTML = from.pop()!;
      box.dispatchEvent(new InputEvent('input', { inputType }));
      return true;
    };
    document.execCommand = ((command: string, _ui: boolean, value: string) => {
      if (command === 'undo') return step(undone, redone, 'historyUndo');
      if (command === 'redo') return step(redone, undone, 'historyRedo');
      if (command !== 'insertHTML') return false;
      undone.push(box.innerHTML);
      const r = getSelection()!.getRangeAt(0);
      r.deleteContents();
      r.insertNode(document.createRange().createContextualFragment(value));
      return true;
    }) as typeof document.execCommand;
    document.queryCommandState = () => false;
    try {
      const before = box.innerHTML;
      checkSpelling(box);
      spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
      [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Fix All'))!.click();
      const after = box.innerHTML;
      expect(box.querySelectorAll('sub')).toHaveLength(6);
      for (let i = 0; i < 2; i++) {
        document.execCommand('undo');
        await Promise.resolve();
        expect(box.innerHTML).toBe(before);
        document.execCommand('redo');
        await Promise.resolve();
        expect(box.innerHTML).toBe(after);
      }
      // (Undo of a letter typed and deleted since is only that)
      for (const text of ['x', '']) { undone.push(box.innerHTML); box.innerHTML = after + text; box.dispatchEvent(new InputEvent('input', { inputType: text ? 'insertText' : 'deleteContentBackward' })); }
      document.execCommand('undo');
      await Promise.resolve();
      expect(box.innerHTML).toBe(`${after}x`);
    } finally { typingPrefs.spelling = was; box.remove(); }
  });
});
