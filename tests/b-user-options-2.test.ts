// @vitest-environment jsdom
//
// Options people can choose: Units for every length, the unit of molar energies, a CSV file's
// separator, which way Enter moves in a spreadsheet, Keep Source Formatting for text pasted on a
// drawing, and the layouts of the HRMS line.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { analysisPrefs, parseAnalysisPrefs, setAnalysisPrefs } from '../src/chem/analysis-prefs';
import { bookFromText, csvText } from '../src/io/sheet-files';
import { chartPictureNow } from '../src/render/chart-box-paint';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';
import { fitPoints, fitResults, R_GAS } from '../src/sheet/fit';
import { newChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { hrmsSentence } from '../src/si/blocks';
import { molFacts } from '../src/si/chem';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { parseHrms } from '../src/si/si-import';
import { htmlToRich, richToHtml } from '../src/text/html';
import { parseLength } from '../src/ui/para-rows';
import { pasteChoices } from '../src/ui/paste-options';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';

// (modules new with these options: loaded when a test needs them, so the rest of the file runs without them)
const at = { length: '../src/ui/length-unit', energy: '../src/energy-unit', sheet: '../src/sheet/sheet-prefs' };
const lengths = () => import(/* @vite-ignore */ at.length) as Promise<typeof import('../src/ui/length-unit')>;
const energies = () => import(/* @vite-ignore */ at.energy) as Promise<typeof import('../src/energy-unit')>;
const sheets = () => import(/* @vite-ignore */ at.sheet) as Promise<typeof import('../src/sheet/sheet-prefs')>;

describe('Units', () => {
  afterEach(async () => { (await lengths()).setLengthUnit('in'); document.body.innerHTML = ''; });

  it('shows lengths kept in inches in the unit chosen, and reads them back', async () => {
    const u = await lengths();
    expect([u.inchesShown(0.75), u.inchesRead('0.5', 0.75), u.inchesText(1)]).toEqual(['0.75', 0.5, '1 in']);
    u.setLengthUnit('cm');
    expect([u.inchesShown(2), u.inchesRead('5.08', 1), u.inchesText(1)]).toEqual(['5.08', 2, '2.54 cm']);
    expect(u.inchesRead('', 1)).toBeNull();
    expect(u.inchesRead('abc', 1)).toBeNull();
  });

  it('leaves a length alone when its rounded number is only shown', async () => {
    const u = await lengths();
    u.setLengthUnit('cm');
    for (const was of [0.7, 0.75, 1 / 3, 0.0625]) expect(u.inchesRead(u.inchesShown(was), was)).toBe(was);
    for (const was of [8.255, 1.234]) expect(u.cmRead(u.cmShown(was), was)).toBe(was);
  });

  it('renames the unit beside fields already on the page, both ways, and tells who asked', async () => {
    const u = await lengths();
    const label = document.createElement('label');
    label.append(...u.unitLabel('Left indent (in)'));
    const button = document.createElement('button');
    button.dataset.lengthUnit = 'tip';
    button.title = 'Narrow: 0.75 in top and bottom, in inches (or type cm, mm or pt)';
    document.body.append(label, button);
    const told = vi.fn();
    u.onLengthUnit(told);
    u.setLengthUnit('cm');
    expect(label.textContent).toBe('Left indent (cm)');
    expect(button.title).toBe('Narrow: 1.91 cm top and bottom, in centimeters (or type in, mm or pt)');
    u.setLengthUnit('cm');
    expect(told).toHaveBeenCalledTimes(1);
    u.setLengthUnit('in');
    expect(label.textContent).toBe('Left indent (in)');
    expect(button.title).toBe('Narrow: 0.75 in top and bottom, in inches (or type cm, mm or pt)');
  });
});

describe('Lengths typed', () => {
  it('may have a decimal comma', () => {
    expect([parseLength('2,54 cm', 'in'), parseLength('1,5', 'in'), parseLength(',5 in', 'cm'), parseLength('1,2,3', 'in')]).toEqual([72, 108, 36, null]);
  });
});

describe('Molar energies', () => {
  afterEach(() => { const p = structuredClone(analysisPrefs()); delete p.units.energy; setAnalysisPrefs(p); });

  it('writes Arrhenius and Eyring fits in kcal/mol (1 cal = 4.184 J, ISO 80000-5)', () => {
    const T = [280, 300, 320, 340], KB = 1.380649e-23, H = 6.62607015e-34;
    const a = fitPoints('arrhenius', T, T.map((t) => 1e10 * Math.exp(-83680 / (R_GAS * t))))!;
    expect(fitResults(a, 4, 'kcal/mol')[0]).toBe('Ea = 20 kcal/mol');
    expect(fitResults(a)[0]).toBe('Ea = 83.68 kJ/mol');
    const e = fitPoints('eyring', T, T.map((t) => ((KB * t) / H) * Math.exp(-41.84 / R_GAS) * Math.exp(-62760 / (R_GAS * t))))!;
    // (15 + 298.15 × 0.010 = 17.98)
    expect(fitResults(e, 4, 'kcal/mol')).toEqual(['ΔH‡ = 15 kcal/mol', 'ΔS‡ = −10 cal/(mol·K)', 'ΔG‡(298 K) = 17.98 kcal/mol']);
  });

  it('keeps each place’s own unit until one is chosen, and a chart’s own unit always', async () => {
    const u = await energies();
    expect([u.fitEnergyUnit(), u.conformerEnergyUnit(), u.fitEnergyUnit('kcal/mol')]).toEqual(['kJ/mol', 'kcal/mol', 'kcal/mol']);
    const p = structuredClone(analysisPrefs());
    p.units.energy = 'kcal/mol';
    setAnalysisPrefs(p);
    expect([u.fitEnergyUnit(), u.conformerEnergyUnit(), u.fitEnergyUnit('kJ/mol'), u.fitEnergyUnit('eV')]).toEqual(['kcal/mol', 'kcal/mol', 'kJ/mol', 'kcal/mol']);
    p.units.energy = 'kJ/mol';
    setAnalysisPrefs(p);
    expect([u.fitEnergyUnit(), u.conformerEnergyUnit(), u.fromKcal(1, 'kJ/mol')]).toEqual(['kJ/mol', 'kJ/mol', 4.184]);
  });

  it('draws a chart in a document or on a slide again when the unit changes', () => {
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k === 'measureText' ? (x: string) => ({ width: 6 * x.length }) : k in t ? t[k as string] : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    let n = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => `data:image/png;base64,${n++}`);
    try {
      const box = newChartBox('column', 300, 200), first = chartPictureNow(box, 300, 200, '');
      expect(chartPictureNow(box, 300, 200, '')).toBe(first);
      const p = structuredClone(analysisPrefs());
      p.units.energy = 'kcal/mol';
      setAnalysisPrefs(p);
      expect(chartPictureNow(box, 300, 200, '')).not.toBe(first);
    } finally { vi.restoreAllMocks(); }
  });

  it('is kept with the settings, and a unit that isn’t one is left out', () => {
    const p = structuredClone(analysisPrefs());
    p.units.energy = 'kcal/mol';
    expect(parseAnalysisPrefs(JSON.parse(JSON.stringify(p))).units.energy).toBe('kcal/mol');
    expect(parseAnalysisPrefs({ units: { energy: 'eV' } }).units.energy).toBeUndefined();
  });
});

describe('CSV separator', () => {
  afterEach(async () => { (await sheets()).sheetPrefs.csv = 'comma'; });

  const book = (): Workbook => {
    const wb = new Workbook(['Sheet1']);
    const rows = [['Name', 'Note'], ['1,2-diol', 'a;b'], ['tab\there', 'he said "no"']];
    rows.forEach((r, i) => r.forEach((v, j) => wb.sheets[0].setInput(i, j, v)));
    return wb;
  };

  it('separates with commas unless Settings says otherwise', async () => {
    const { sheetPrefs } = await sheets();
    expect(csvText(book().sheets[0]).split('\r\n')[0]).toBe('Name,Note');
    sheetPrefs.csv = 'semicolon';
    expect(csvText(book().sheets[0]).split('\r\n').slice(0, 2)).toEqual(['Name;Note', '"1,2-diol";"a;b"']);
    sheetPrefs.csv = 'tab';
    expect(csvText(book().sheets[0]).split('\r\n')[0]).toBe('Name\tNote');
  });

  it.each(['comma', 'semicolon', 'tab'] as const)('opens again with the same cells (%s)', async (sep) => {
    (await sheets()).sheetPrefs.csv = sep;
    const again = bookFromText(csvText(book().sheets[0]), 'x.csv');
    const s = again.sheets[0];
    const cell = (r: number, c: number) => String(s.value(r, c) ?? '');
    expect([cell(0, 0), cell(0, 1), cell(1, 0), cell(1, 1), cell(2, 0), cell(2, 1)]).toEqual(['Name', 'Note', '1,2-diol', 'a;b', 'tab\there', 'he said "no"']);
  });

  it('is kept with the settings', () => {
    expect([DEFAULT_SETTINGS.csvSeparator, DEFAULT_SETTINGS.sheetEnter]).toEqual(['comma', 'down']);
    const s = parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, csvSeparator: 'tab', sheetEnter: 'right' }));
    expect([s.csvSeparator, s.sheetEnter]).toEqual(['tab', 'right']);
    const bad = parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, csvSeparator: 'constructor', sheetEnter: 'toString' }));
    expect([bad.csvSeparator, bad.sheetEnter]).toEqual(['comma', 'down']);
  });
});

describe('Enter in a spreadsheet', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : k in t ? t[k as string] : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
  });
  afterEach(async () => { (await sheets()).sheetPrefs.enter = 'down'; vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

  const press = async (move: 'down' | 'right' | 'up' | 'left' | 'none', shiftKey = false): Promise<[number, number]> => {
    (await sheets()).sheetPrefs.enter = move;
    const host = new Proxy({} as Record<string, unknown>, { get: (t, k) => (k in t ? t[k as string] : () => false) }) as unknown as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    const v = new SheetView(root, host);
    v.show(new Workbook(['Sheet1']));
    v.selectCell(5, 5);
    (v as unknown as { scroller: HTMLElement }).scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
    const a = (v as unknown as { sel: { active: { r: number; c: number } } }).sel.active;
    return [a.r, a.c];
  };

  it.each([['down', 6, 5, 4, 5], ['right', 5, 6, 5, 4], ['up', 4, 5, 6, 5], ['left', 5, 4, 5, 6], ['none', 5, 5, 5, 5]] as const)('moves %s, and the other way with Shift', async (move, r, c, sr, sc) => {
    expect(await press(move)).toEqual([r, c]);
    expect(await press(move, true)).toEqual([sr, sc]);
  });
});

describe('Keep Source Formatting', () => {
  it('is in the Paste menu of drawings, designs and slides', () => {
    for (const m of ['drawing', 'design'] as const) expect(pasteChoices(m).find((c) => c?.label === 'Keep Source Formatting')).toEqual({ label: 'Keep Source Formatting', cmd: 'paste-keep', enabled: true });
    expect(pasteChoices('slides', false)[1]).toEqual({ label: 'Keep Source Formatting', cmd: 'paste-keep', enabled: true });
    expect(pasteChoices('slides', true)[1]!.cmd).toBe('paste-slides-keep');
    // (with slides copied, text copied since has its own)
    expect(pasteChoices('slides', true).find((c) => c?.cmd === 'paste-keep')!.label).toBe('Paste Text (Keep Source Formatting)');
  });

  it('is run by the menu, and only it keeps the fonts and sizes', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    expect(src).toContain("c.cmd === 'paste-keep' ? paste(true)");
    const body = src.slice(src.indexOf('async function pasteText('), src.indexOf('/** How a cycle from the gallery'));
    expect(body).toContain('htmlToRich(html, { keepFonts: keep })');
  });

  it('keeps the font and size of text copied in Chemweave, also where the text named none', () => {
    const copied = richToHtml({ runs: [{ text: 'Plain ' }, { text: 'big', size: 24, font: 'Georgia' }], paras: [{}] }, { looks: [{ size: 18, font: 'Calibri' }] });
    expect(htmlToRich(copied, { keepFonts: true })!.runs).toEqual([{ text: 'Plain ', size: 18, font: 'Calibri' }, { text: 'big', size: 24, font: 'Georgia' }]);
    expect(htmlToRich(copied)!.runs[0]).toEqual({ text: 'Plain ' });
  });

  it('gives each paragraph of a document the look of its own style', () => {
    const looks = [{ size: 16, font: 'Georgia', bold: true }, { size: 12, font: 'Times New Roman' }];
    const copied = richToHtml({ runs: [{ text: 'Title\nText, ' }, { text: 'plain', italic: true }], paras: [{}, {}] }, { looks });
    expect(htmlToRich(copied, { keepFonts: true })!.runs).toEqual([
      { text: 'Title\n', ...looks[0] }, { text: 'Text, ', ...looks[1] }, { text: 'plain', ...looks[1], italic: true },
    ]);
    expect(htmlToRich(copied)!.runs.map((r) => r.text).join('')).toBe('Title\nText, plain');
  });

  it('leaves out sizes and fonts that aren’t ones, and brings a size into range', () => {
    const bad = richToHtml({ runs: [{ text: 'Plain' }], paras: [{}] }, { looks: [{ size: {}, font: [1] } as never] });
    const run = htmlToRich(bad, { keepFonts: true })!.runs[0];
    expect([run.text, typeof run.size === 'object', typeof run.font === 'object']).toEqual(['Plain', false, false]);
    expect(htmlToRich('<p style="font-size:99999pt">x</p>', { keepFonts: true })!.runs[0].size).toBe(4000);
  });
});

describe('HRMS line', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

  const line = async (settings: Record<string, unknown>, value: Record<string, string> = { ionization: 'ESI', adduct: '[M+Na]+', found: '145.0625' }): Promise<string> => {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    Object.assign(p.settings, settings);
    const s = await p.addSection('data', 'Compounds');
    const c = await p.addCompound(s.id, undefined, 'alcohol');
    // 2-phenylethanol, C8H10O
    await p.setStructure(c, RDKit.get_mol('OCCc1ccccc1').get_molblock());
    await p.setValue(c, 'hrms', value);
    return hrmsSentence(p, c, molFacts(RDKit, await p.readStructure(c))).map((r) => r.text).join('');
  };

  // The m/z of [C8H10O + Na]+ from NIST monoisotopic masses (C 12, H 1.00782503223, O 15.99491461957,
  // Na 22.9897692820) less an electron (0.00054858 u): 96 + 10.0782503 + 15.9949146 + 22.9897693 − 0.0005486 = 145.0624.
  // 0.0001 in 145 is 0.7 ppm; the program compares with its unrounded 145.06239, 0.00011 away: 0.8 ppm.
  it.each([
    [undefined, 'HRMS (ESI) m/z: [M+Na]⁺ calcd for C8H10NaO 145.0624; found 145.0625.'],
    ['formula-first', 'HRMS (ESI) m/z: calcd for C8H10NaO [M+Na]⁺ 145.0624; found 145.0625.'],
    ['ion-last', 'HRMS (ESI) m/z: calcd for C8H10NaO 145.0624 [M+Na]⁺; found 145.0625.'],
    ['with-error', 'HRMS (ESI) m/z: [M+Na]⁺ calcd for C8H10NaO 145.0624; found 145.0625 (+0.7 ppm).'],
  ])('prints %s, which Import SI reads back', async (format, want) => {
    const got = await line(format ? { hrms_line_format: format } : {});
    expect(got.replace('[M+Na]+', '[M+Na]⁺')).toBe(want);
    const [value, calcd, formula] = parseHrms(got);
    expect(value).toMatchObject({ ionization: 'ESI', adduct: '[M+Na]+', found: '145.0625' });
    expect([calcd, formula]).toEqual(['145.0624', 'C8H10NaO']);
  });

  it('prints as before for a format it doesn’t know, and without a found mass', async () => {
    expect(await line({ hrms_line_format: 'constructor' })).toBe(await line({}));
    expect(await line({ hrms_line_format: 'with-error' }, { ionization: 'ESI', adduct: '[M+Na]+' })).not.toContain('ppm');
  });
});
