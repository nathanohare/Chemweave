// @vitest-environment jsdom
//
// SI Project lows (coordination batch 1675): Import SI (a dr after its ratio, negative EI, a renamed
// section, an adduct typed in the review window), Manuscript Check, HRMS reports, saves that fail,
// the Spectra page's scope, and pictures that can't be printed.
//
// The projects are the example in tests/fixtures/si-example, made by hand for the tests. The values
// are made up for the readers; nothing here checks a chemistry value the program works out.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let answers: Record<string, string> | null = {};
vi.mock('../src/ui/ask', async (load) => ({ ...(await load<object>()), ask: vi.fn(async () => answers), askChoice: vi.fn(async () => 'go') }));

import { compileSi } from '../src/si/compile-doc';
import * as images from '../src/render/images';
import * as I from '../src/si/si-import';
import { defaultAdduct } from '../src/si/fields';
import * as T from '../src/si/si-import-text';
import * as Rd from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import { askImport } from '../src/ui/si-import-dialog';
import { eeValue } from '../src/si/ms-check';
import { headerField, parseValues, rowFields } from '../src/si/ms-parse';
import { readDocx } from '../src/si/ms-read';
import { splitRows, tableValues } from '../src/si/ms-reports';
import { projectWarnings } from '../src/si/project-warnings';
import { projectLayout } from '../src/si/scheme-edit';
import { SiProjectError, type Json } from '../src/si/project';
import { spectrumItems } from '../src/si/spectra';
import { siSettingsWindow } from '../src/ui/si-settings';
import { schemeLayoutFields } from '../src/ui/si-scheme';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { flashes, makeMode, modalWindows, openProject, show, tabOf, tick } from './review-batch06-helpers';
import { strToU8, zipSync } from 'fflate';

type Loose = Record<string, unknown> & Record<string, (...a: unknown[]) => Promise<unknown>>;
beforeAll(modalWindows);
beforeEach(() => { document.body.innerHTML = ''; flashes.length = 0; answers = {}; });

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const readData = (text: string): I.ImportedCompound => { const c = I.newCompound('2a', ''); I.parseData(text, c); return c; };

describe('Import SI', () => {
  it('reads a dr written after its ratio', () => {
    expect(I.parseDr('10:1 dr')).toEqual({ value: '10:1' });
    expect(I.parseDr('>20:1 d.r.').value).toBe('>20:1');
    expect(I.parseDr('dr 90:5:5').value).toBe('90:5:5');
    expect(readData('Colorless oil (45 mg, 90%, 10:1 dr).').values).toMatchObject({ dr: { value: '10:1' }, yield: { percent: '90' } });
    expect(readData('Yield: 45 mg, 90%, 90:5:5 dr.').values).toMatchObject({ dr: { value: '90:5:5' } });
    const c = readData('Colorless oil (45 mg, 90%). >20:1 dr. 97:3 er.');
    expect(c.values).toMatchObject({ dr: { value: '>20:1' }, ee: { value: '97:3 er' } });
    expect(c.unrecognised).toEqual([]);
    // (one in running text is that text's: nothing is cut out of it)
    const nmr = '1H NMR (400 MHz, CDCl3) of the 10:1 dr mixture: δ 7.26 (m, 5H), 3.61 (s, 3H).';
    expect((readData(nmr).values.nmr as unknown as { text: string }[])[0].text).toBe(nmr);
    const listed = '1H NMR (500 MHz, CDCl3), 10:1 dr, δ 7.45 (d, J = 8.0 Hz, 2H), 7.30 (s, 1H).';
    expect((readData(listed).values.nmr as unknown as { text: string }[])[0].text).toBe(listed);
    expect(I.isData('The crude 3:1 dr mixture was dissolved in MeOH and stirred for 2 h.')).toBe(false);
    expect(readData('Colorless oil (45 mg, 90%). 10:1 dr, obtained as a mixture of rotamers.').unrecognised.join(' ')).toContain('mixture of rotamers');
    // (a ratio with a label of its own is not the dr after it)
    for (const own of ['er 97:3 dr 10:1', 'E/Z 95:5 dr 10:1', 'rr 93:7 d.r. 10:1', '12:30 dr 10:1']) expect(I.parseDr(own).value).toBe('10:1');
    expect(readData('Colorless oil (45 mg, 90%). er 97:3 dr 10:1.').values).toMatchObject({ dr: { value: '10:1' }, ee: { value: '97:3 er' } });
    // (a time before a dr that has its own ratio after it is none)
    expect(I.parseDr('at 12:30:45 dr 5:1').value).toBe('5:1');
  });

  it('keeps the sign of negative EI, however it is spelled', () => {
    const ion = (head: string): unknown => I.parseHrms(`${head} calcd for C6F6 185.9904, found 185.9901.`)[0].ionization;
    // (no source needed: the text is only read, no mass is worked out)
    expect(ion('HRMS EI (−) m/z')).toBe('EI (−)');
    expect(ion('HREIMS− m/z')).toBe('EI−');
    expect(ion('HRMS EI− m/z')).toBe('EI−');
    expect(ion('HREIMS m/z')).toBe('EI');
    expect(ion('HRMS EI-70 eV, m/z')).toBe('EI');
    for (const dash of ['HREIMS– calcd', 'HREIMS–m/z']) expect(I.parseHrms(`${dash} 185.9904, found 185.9901.`)[0].ionization).toBe('EI');
    expect(I.parseHrms('HRESIMS-calcd 185.9904, found 185.9901.')[0].ionization).toBe('ESI');
    const c = readData('HREIMS− m/z calcd for C6F6 185.9904, found 185.9901.');
    expect(c.values.hrms).toMatchObject({ ionization: 'EI−', adduct: '[M]−•' });
  });

  it('reads the sign of negative EI after the analyzer, in words, or in the ion', () => {
    // (no source needed: only the ionization and the ion's sign are read, no mass is worked out)
    const hrms = (head: string, ion = ''): unknown[] => { const v = readData(`${head} calcd for C6F6${ion} 185.9904, found 185.9901.`).values.hrms!; return [v.ionization, v.adduct]; };
    expect(hrms('HRMS EI⁻ m/z')).toEqual(['EI⁻', '[M]−•']);
    expect(hrms('HRMS EI-TOF (−) m/z')).toEqual(['EI-TOF (−)', '[M]−•']);
    expect(hrms('HRMS EI negative m/z')).toEqual(['EI, negative', '[M]−•']);
    expect(hrms('HREIMS neg. m/z')).toEqual(['EI, negative', '[M]−•']);
    for (const ion of [' M•−', ' (M•−)', ' M•⁻', ' M•']) expect(hrms('HRMS EI (−) m/z', ion)[1]).toBe('[M]−•');
    expect(hrms('HRMS EI m/z', ' M+•')[1]).toBe('[M]+•');
    // (a hyphen before a voltage is no sign)
    for (const head of ['HREIMS- 70 eV m/z', 'HRMS EI- 70 eV m/z', 'HRMS EI-TOF m/z']) expect(hrms(head)[1]).toBe('[M]+•');
  });

  it('reads the sign of negative EI wherever it stands, and no dash as one', () => {
    // (no source needed: only the sign is read, no mass is worked out)
    const adduct = (head: string): unknown => readData(`${head} calcd for C10F8 271.9878, found 271.9878.`).values.hrms!.adduct;
    const minus = ['HRMS EI (70 eV, −)', 'HRMS EI (70 eV, -)', 'HRMS (EI, −ve)', 'HRMS EI -ve', 'HREIMS −ve', 'HRMS (EI), −ve,', 'HRMS EI\u2011', 'HRMS EI\u2010', 'HRMS (EI\u2011)', 'HRMS (EI)−', 'HRMS (EI, 70 eV)−', 'HRMS (electron impact, −)', 'HRMS (EI− mode)'];
    expect(minus.filter((h) => adduct(`${h} m/z`) !== '[M]−•')).toEqual([]);
    const plus = ['HRMS EI- TOF', 'HRMS EI- positive', 'HRMS (EI-, positive)', 'HRMS (EI, −70 eV)', 'HRMS (EI – TOF)', 'HRMS (EI) –', 'HRMS (EI) -', 'HRMS (EI+)', 'HRMS (EI-mode)'];
    expect(plus.filter((h) => adduct(`${h} m/z`) !== '[M]+•')).toEqual([]);
    // (after the instrument, or in words after the brackets)
    const later = ['HRMS EI-MS (−)', 'HRMS EI-TOF-MS (−)', 'HRMS EI-magnetic sector (−)', 'HRMS (EI) negative', 'HRMS (EI, 70 eV) negative', 'HRMS EI, 70 eV, −'];
    expect(later.filter((h) => adduct(`${h} m/z`) !== '[M]−•')).toEqual([]);
    expect(['HRMS EI-MS', 'HRMS EI-TOF-MS', 'HRMS EI-magnetic sector', 'HRMS (EI) positive'].filter((h) => adduct(`${h} m/z`) !== '[M]+•')).toEqual([]);
    // (a true minus that stands apart, and any after a slash or in square brackets)
    const apart = ['HRMS EI −', 'HREIMS −', 'HRMS (EI) −', 'HRMS (EI, 70 eV) −', 'HRMS EI/−', 'HRMS EI/-', 'HRMS EI [−]', 'HRMS EI [-]'];
    expect(apart.flatMap((h) => [`${h} m/z`, h]).filter((h) => adduct(h) !== '[M]−•')).toEqual([]);
    expect(['HRMS (EI) −70 eV,', 'HRMS EI/TOF', 'HRMS (EI+) −'].filter((h) => adduct(`${h} m/z`) !== '[M]+•')).toEqual([]);
    // (typed in the Ionization box)
    expect(['EI (70 eV, −)', 'EI -ve', '(EI)−', 'EI‑', 'electron impact, −'].map(defaultAdduct)).toEqual(Array(5).fill('[M]−•'));
    expect(['EI- TOF', 'EI- positive', 'EI, 70 eV', 'EI–TOF'].map(defaultAdduct)).toEqual(Array(4).fill('[M]+•'));
  });

  it('reads a dr or er printed with decimal commas', () => {
    expect(readData('Colorless oil (45 mg, 90%, 9,5:1 dr).').values.dr).toEqual({ value: '9.5:1' });
    expect(readData('Colorless oil (45 mg, 90%). 12,5:1 dr.').values.dr).toEqual({ value: '12.5:1' });
    expect(readData('dr = 9,5:1.').values.dr).toEqual({ value: '9.5:1' });
    expect(readData('Colorless oil (45 mg, 90%, 97,5:2,5 er).').values.ee).toEqual({ value: '97.5:2.5 er' });
    // (three parts, the first with the comma)
    expect(readData('Colorless oil (45 mg, 90%, 10,5:1:1 dr).').values.dr).toEqual({ value: '10.5:1:1' });
    expect(readData('dr = 10,5:1:1.').values.dr).toEqual({ value: '10.5:1:1' });
    // (a comma between two ratios is no decimal one)
    expect(readData('dr 10:1,97:3 er.').values).toMatchObject({ dr: { value: '10:1' }, ee: { value: '97:3 er' } });
    // (Manuscript Check reads them the same way, in text and in a table's cells)
    expect(parseValues('3a, 90%, 9,5:1 dr')).toMatchObject({ dr: '9.5:1' });
    expect(parseValues('3a, 97,5:2,5 er')).toMatchObject({ er: '97.5:2.5', ee_from_er: 95 });
    expect(rowFields({ Product: '3a', er: '97,5:2,5', dr: '9,5:1' })).toMatchObject({ er: '97.5:2.5', dr: '9.5:1' });
    expect(rowFields({ Product: '3a', 'ee / er': '94,97:3' })).toMatchObject({ ee: '94', er: '97:3' });
  });

  it('shows two ratios with only a comma between them and one label, and takes no part of them for the dr', () => {
    for (const two of ['10:1,5:1 dr', '9:1,5:1 dr']) {
      for (const text of [`Colorless oil (45 mg, 90%, ${two}).`, `Colorless oil (45 mg, 90%). ${two}.`, `Yield: 45 mg (90%). ${two}. Rf = 0.3 (hexanes).`]) {
        const c = readData(text);
        expect([text, c.values.dr]).toEqual([text, undefined]);
        expect(c.unrecognised.join(' '), text).toContain(two);
      }
      expect(parseValues(`3a, ${two}`).dr).toBeUndefined();
    }
    expect(readData('Colorless oil (45 mg, 90%, dr 10:1,5:1).').unrecognised).toEqual(['dr 10:1,5:1']);
    // (compounds' numbers before a ratio are no decimal)
    for (const text of ['Compounds 2,3: 10:1 dr.', 'Compounds 2,3:1 dr was seen.']) expect(readData(`Colorless oil. ${text}`).unrecognised.join(' ')).toContain('2,3:');
  });

  it('keeps a dr printed after an er or ee that has its label first', () => {
    for (const both of ['er 97:3, 10:1 dr', 'er = 97:3, 10:1 dr', 'er 97:3 10:1 dr', 'er 97:3 (HPLC), 10:1 dr']) for (const text of [`Colorless oil (45 mg, 90%). ${both}.`, `${both}.`]) expect([text, readData(text).values]).toMatchObject([text, { dr: { value: '10:1' }, ee: { value: '97:3 er' } }]);
    expect(readData('95% ee, 10:1 dr.').values).toMatchObject({ dr: { value: '10:1' }, ee: { value: '95% ee' } });
  });

  it('gives each of two ratios side by side to its own label', () => {
    for (const both of ['10:1 dr 97:3 er', 'd.r. 10:1 e.r. 97:3', '97:3 er 10:1 dr', 'er 97:3 dr 10:1', '10:1 dr, 97:3 er']) {
      for (const text of [`Colorless oil (45 mg, 90%, ${both}).`, `Colorless oil (45 mg, 90%). ${both}.`]) expect([text, readData(text).values]).toMatchObject([text, { dr: { value: '10:1' }, ee: { value: '97:3 er' } }]);
      expect([both, parseValues(`3a, ${both}`)]).toMatchObject([both, { dr: '10:1', er: '97:3' }]);
    }
    expect(I.parseDr('10:1 dr 5:1 rr').value).toBe('10:1');
    // (with points in the labels, or how it was measured between them)
    for (const both of ['10:1 d.r., 97:3 e.r.', '10:1 dr (NMR), 97:3 er', '10:1 d.r. (NMR); 97:3 e.r.', '10:1 dr, er 97:3']) {
      const c = readData(`Colorless oil (45 mg, 90%). ${both}.`);
      expect([both, c.values.dr.value, c.values.ee.value, c.unrecognised]).toEqual([both, '10:1', '97:3 er', []]);
    }
    for (const both of ['10:1 d.r., 94% ee', '10:1 dr (NMR), 94% ee']) expect([both, readData(`${both}.`).values]).toMatchObject([both, { dr: { value: '10:1' }, ee: { value: '94% ee' } }]);
    // (the dr of what it was made from is not the compound's)
    for (const text of ['94% ee (from 10:1 dr starting material).', 'Colorless oil (45 mg, 90%). 94% ee (from 10:1 dr starting material).']) {
      const c = readData(text);
      expect([text, c.values.dr, c.values.ee.value]).toEqual([text, undefined, '94% ee']);
      expect(c.unrecognised.join(' ')).toContain('10:1 dr');
    }
  });

  it('keeps the dr of a yield with no colon, how it was measured, and the text after it', () => {
    for (const y of ['Yield 45 mg (90%, 10:1 dr).', 'Yield = 45 mg (90%, 10:1 dr).']) expect(readData(y).values).toMatchObject({ yield: { mass: '45', percent: '90' }, dr: { value: '10:1' } });
    expect(readData('Yield 45 mg (90%, 97:3 er).').values.ee).toEqual({ value: '97:3 er' });
    expect(readData('Yield: 45 mg, 90%, 10:1 dr (NMR).').values.dr).toEqual({ value: '10:1', method: 'NMR' });
    const c = readData('Colorless oil (45 mg, 90%). 10:1 dr. The minor isomer decomposes on standing.');
    expect(c.values.dr).toEqual({ value: '10:1' });
    expect(c.unrecognised).toEqual(['The minor isomer decomposes on standing.']);
  });

  it('keeps the name typed for a section with no heading when a heading’s level changes', () => {
    const plan = I.analyse([para('Solvents were dried as reported.'), para('**Methods**'), para('Reactions were run under argon.'), para('**Notes**'), para('Nothing else.')]);
    T.outline(plan, 10);
    const sections = (): T.ImportedSection[] => plan.sections as T.ImportedSection[];
    const s = sections().find((x) => !x.heading)!;
    s.name = 'My notes';
    s.keep = false;
    T.outline(plan, 10);
    T.outline(plan, 10);
    const again = sections().find((x) => !x.heading)!;
    expect(again).not.toBe(s);
    expect([again.name, again.keep]).toEqual(['My notes', false]);
  });

  it('marks an adduct typed in the review window as typed', async () => {
    const plan = I.analyse([para('**Phenol (2).** Colorless oil (1 mg, 1%).')]);
    const hrms: Json = { ionization: 'ESI', adduct: '[M+H]+', found: '95.0' };
    plan.compounds[0].values.hrms = hrms as never;
    const read = { file_name: 'si.pdf', kind: 'pdf', paras: [], pages: 1, spectrum_pages: [], notes: [], error: '', stopped: false } as Rd.ReadResult;
    const asked = askImport(plan, read, { pictureOf: () => null, analyze: async () => null, dataSections: [], canMakeProject: false } as never);
    const d = document.querySelector('dialog.si-import')!;
    [...d.querySelectorAll<HTMLButtonElement>('button.si-imp-label')].find((b) => b.textContent!.includes('Phenol'))!.click();
    const type = (label: string, v: string): void => {
      const box = d.querySelector<HTMLInputElement>(`input[aria-label="HRMS: ${label}"]`)!;
      box.value = v;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    };
    type('Ionization', 'ESI+');
    expect(hrms.adduct_typed).toBeUndefined();
    type('Adduct', '[M+Na]+');
    expect(hrms).toMatchObject({ adduct: '[M+Na]+', adduct_typed: true });
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    await asked;
  });
});

describe('Manuscript Check', () => {
  const cell = (t: string): string => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const p = (t: string): string => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const table = `<w:tbl>${[['Entry', 'Product', 'Yield (%)'], ['1', '3a', '94']].map((r) => `<w:tr>${r.map(cell).join('')}</w:tr>`).join('')}</w:tbl>`;
  const whereOf = (body: string): string => {
    const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
    return JSON.stringify(readDocx('ms.docx', zipSync({ 'word/document.xml': strToU8(xml) })).records);
  };
  it('takes a sentence about a table for no caption', () => {
    expect(whereOf(p('Table S2. Scope of the reaction') + table)).toContain('Table S2');
    expect(whereOf(p('Table S2 shows the scope of the reaction.') + table)).not.toContain('Table S2');
    for (const said of ['showed the scope.', 'can be found below.', 'shows']) expect(whereOf(p(`Table S2 ${said}`) + table)).not.toContain('Table S2');
    // (the caption is found past the sentence)
    expect(whereOf(p('Table 1. Scope') + p('Table 2 lists the conditions.') + table)).toContain('Table 1');
  });
  it('reads columns headed % er and % dr', () => {
    expect([headerField('% er'), headerField('% dr'), headerField('(%) er')]).toEqual(['er', 'dr', 'er']);
    expect(rowFields({ Product: '3a', '% er': '97:3', '% dr': '90:10' })).toMatchObject({ er: '97:3', dr: '90:10' });
  });
});

describe('Manuscript Check, an er with a slash', () => {
  it('is read as a ratio, not as an ee', () => {
    // (no source needed: ee = |major − minor| for parts that add up to 100, so 95/5 is 90% ee)
    expect([eeValue('95/5'), eeValue('97/3 er'), eeValue('97,5/2,5 er')].map((v) => v?.[1])).toEqual([90, 94, 95]);
    expect(eeValue('95% ee')?.[1]).toBe(95);
    // (the label first)
    for (const er of ['er 97/3', 'er: 97/3', 'e.r. 97/3', 'er = 97/3', 'er 97/3 (S)', 'er (97/3)', 'e.r. (97/3)', 'er (97:3)']) {
      expect([er, eeValue(er)?.[1]]).toEqual([er, 94]);
      expect(parseValues(`3a, ${er}`), er).toMatchObject({ er: '97:3', ee_from_er: 94 });
      expect(rowFields({ Product: '3a', ee: er }), er).toEqual({ product_id: '3a', er: '97:3' });
    }
    // (beside a dr, the er's own ratio, or the ee)
    expect(['10:1 dr, 97:3 er', '97:3 er, 10:1 dr', '94% ee, 10:1 dr'].map((v) => eeValue(v)?.[1])).toEqual([94, 94, 94]);
    expect(rowFields({ Product: '3a', '% er': '95/5' })).toMatchObject({ er: '95:5' });
    expect(rowFields({ Product: '3a', 'ee (%)': '95/5' })).toEqual({ product_id: '3a', er: '95:5' });
    expect(parseValues('3a, 97/3 er')).toMatchObject({ er: '97:3', ee_from_er: 94 });
  });
});

describe('HRMS reports', () => {
  it('read a table headed “m/z exp.” and “m/z calcd”', () => {
    // (no source needed: made-up numbers for the reader)
    const read = (head: string) => { const [rows, comma] = splitRows(`${head}\n181.0502,181.0495,3.9\n195.0650,195.0652,-1.0\n`); return tableValues(rows, comma); };
    for (const head of ['m/z exp.,m/z calcd,ppm', 'm/z found,m/z calcd,ppm']) {
      const v = read(head);
      expect([...(v?.measured ?? [])].map((x) => (Array.isArray(x) ? x[0] : x))).toEqual([181.0502, 195.065]);
      expect(v?.calculated).toEqual([181.0495, 195.0652]);
    }
  });
});

describe('A change that can’t be saved', () => {
  it('leaves the dashboard’s view and the status colors as they were', async () => {
    const { p } = await openProject();
    const mode = makeMode();
    show(mode, tabOf(p));
    const m = mode as unknown as Loose;
    (m as unknown as { pick: unknown }).pick = { kind: 'dashboard' };
    const was = JSON.stringify(p.settings);
    const save = vi.spyOn(p, 'saveSettings').mockImplementation(async () => { throw new SiProjectError('It could not be saved.'); });
    await m.dashCommand('compact');
    expect(save).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(p.settings)).toBe(was);
    await m.dashCommand('colors');
    expect(save).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(p.settings)).toBe(was);
    expect(flashes.join(' ')).toContain('It could not be saved.');
  });

  it('is written once from the Schemes page of Project Settings, so memory and file can’t differ', async () => {
    const { p } = await openProject();
    const save = vi.spyOn(p, 'saveSettings');
    let saves = 0;
    answers = Object.fromEntries(schemeLayoutFields(projectLayout(p)).filter((x) => 'value' in x).map((x) => [x.name, String(x.value ?? '')]));
    answers.gap_mm = '6';
    siSettingsWindow(p, { save: async (change: () => unknown) => { await change(); saves++; } } as never, 'schemes');
    await vi.waitFor(() => expect(saves).toBe(1));
    expect(save).not.toHaveBeenCalled();
    expect(p.settings.schemes).toMatchObject({ gap_mm: 6 });
  });

  it('of one compound doesn’t stop Apply Defaults to All Spectra for the others', async () => {
    const { p } = await openProject();
    const with2 = p.compounds.filter((c) => spectrumItems(c).length).slice(0, 2);
    expect(with2).toHaveLength(2);
    for (const c of with2) spectrumItems(c)[0][1].layout = { id_size: 14 };
    const save = p.saveCompound.bind(p);
    vi.spyOn(p, 'saveCompound').mockImplementation(async (c) => { if (c === with2[0]) throw new SiProjectError('It could not be saved.'); await save(c); });
    const mode = makeMode();
    show(mode, tabOf(p));
    const out = document.createElement('div');
    const m = mode as unknown as Loose;
    m.spectraCard.call(mode, out, p.sections.find((s) => s.type === 'spectra') ?? null);
    [...out.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Apply Defaults to All Spectra'))!.click();
    await vi.waitFor(() => expect(flashes.join(' ')).toContain('It could not be saved.'));
    expect(spectrumItems(with2[1])[0][1].layout).toBeUndefined();
    expect(spectrumItems(with2[0])[0][1].layout).toEqual({ id_size: 14 });
  });
});

describe('The Spectra page', () => {
  it('saves what is typed for the scope it was typed in when the keyboard changes the scope', async () => {
    const { p } = await openProject();
    const c = p.compounds.find((k) => spectrumItems(k).length)!;
    const page = { src: 'data:image/png;base64,AAAA', w: 792, h: 612 };
    const x = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [page, page], contentBox: async () => null, inkMap: async () => null,
      act: async (g: () => Promise<unknown>) => { await g(); }, chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"]')).toBeTruthy(), { timeout: 3000 });
    const item = x.current!.item;
    const box = x.el.querySelector<HTMLInputElement>('input[data-key="id_size"]')!;
    x.setScope(false);
    const now = x.el.querySelector<HTMLInputElement>('input[data-key="id_size"]') ?? box;
    now.focus();
    now.value = '15';
    await x.command('scope-file');
    await tick(20);
    expect((item.pages as Json)?.['1']).toEqual({ id_size: 15 });
    expect(item.layout).toBeUndefined();
  });
});

describe('Pictures that can’t be printed', () => {
  const be = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (type: string, data: number[]): number[] => [...be(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  /** A 200 × 100 PNG's chunks (PNG 1.2, 3.2); CRCs left 0, which the readers don't check. */
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk('IHDR', [...be(200), ...be(100), 8, 6, 0, 0, 0]), ...chunk('IDAT', new Array(40).fill(1)), ...chunk('IEND', [])]);
  const host = { drawingFiles: () => null, contentsOf: () => null, facts: async (m: string[]) => m.map(() => null), pdfPages: async () => null } as never;

  it('a TIFF figure, and an older picture paragraph’s missing file, are named in the project’s checks', async () => {
    const { p, f } = await openProject();
    await p.addTextFigure('general', Uint8Array.from([0x49, 0x49, 42, 0]), 'tif', { stem: 'plate' });
    const id = Object.keys(await p.ownerFigures('general')).pop()!;
    f.files.set('front/images/there.png', png);
    await p.writeFrontText('general', `Text.\n!figure{${id}} One\n!image{images/gone.png} Two\n!image{images/there.png} Three`);
    const said = (await projectWarnings(p)).map((w) => w.text ?? (w as unknown as Json).message).join('\n');
    expect(said).toMatch(/\.tif is a kind of picture that can't be printed/);
    expect(said.match(/a figure's picture is missing/g)).toHaveLength(1);
  });

  it('a PNG whose file ends too soon is said in the compile notes', async () => {
    const cut = images.pngCutShort;
    expect([cut(png), cut(png.slice(0, -4)), cut(png.slice(0, 60)), cut(strToU8('GIF89a'))]).toEqual([false, true, true, false]);
    const { p, f } = await openProject();
    f.files.set('front/images/whole.png', png);
    f.files.set('front/images/part.png', png.slice(0, 60));
    await p.writeFrontText('general', 'Text.\n!image{images/whole.png} One\n!image{images/part.png} Two');
    const { notes } = await compileSi(p, host);
    expect(notes.filter((n) => n.includes('is incomplete'))).toHaveLength(1);
    expect(notes.join('\n')).toContain('part.png is incomplete');
  });
});
