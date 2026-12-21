// @vitest-environment jsdom
// Import SI keeps what the SI says: text pages taken for spectra, captions, two reference lists,
// citations, and values in forms it misread. The compounds are textbook ones; numbers are placeholders.
import { describe, expect, it } from 'vitest';
import { analyse, gpHeading, citations, compoundHeading, newCompound, newPlan, parseData, parseEe, parseHrms, parseMp, type ImportedCompound } from '../src/si/si-import';
import { isSpectrumPage, newPara, R, toLines, type DocObject, type Line, type Para } from '../src/si/si-import-read';
import type { Span } from '../src/si/ms-parse';
import type { Run } from '../src/si/markup';
import type { ImportedSection } from '../src/si/si-import-text';
import { splitEntries, type ImportedReference } from '../src/si/si-import-refs';
import { pdfSpectra } from '../src/si/si-import-spectra';
import type { PdfPages } from '../src/si/si-import-pdf';
import { applyPlan } from '../src/si/si-import-apply';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, compoundsOf, fieldKeys, valuesOf, type Json } from '../src/si/project';

const SIZE = 10;
/** Pieces of text at [x, baseline]; a string of several words 60 pt apart when `wide`. */
const row = (text: string, y: number, wide = false): Span[] => (wide ? text.split('  ') : [text]).map((t, i) => ({ text: t, x0: 60 + i * 60, x1: 60 + i * 60 + t.length * 4, y0: y - 0.8 * SIZE, y1: y + 0.2 * SIZE, size: SIZE }));
const page = (...rows: [string, boolean?][]): Line[] => toLines(rows.flatMap(([t, wide], i) => row(t, 60 + 20 * i, wide)));

describe('Import SI: which PDF pages are spectra', () => {
  const shifts = Array.from({ length: 12 }, (_, i) => [`${i + 1}  ${170 - 9 * i}.${i % 10}  ${169 - 9 * i}.${i % 10}  0.${i % 10}`, true] as [string, boolean]);
  it('a table comparing shifts is text', () => {
    expect(isSpectrumPage(page(['Table S1. Comparison of 13C NMR data (ppm)'], ['No.  Natural  Synthetic  Diff.', true], ...shifts))).toBe(false);
    // (its next page has no caption)
    expect(isSpectrumPage(page(['13C NMR (ppm)'], ...shifts))).toBe(false);
  });
  it('a few lines of a compound’s data are text', () => {
    expect(isSpectrumPage(page(['13C NMR (126 MHz, CDCl3) δ 198.1, 137.1, 133.1, 128.6,'], ['128.3, 26.6. HRMS (ESI) m/z: [M+H]+ calcd for C8H9O']))).toBe(false);
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3) 7.95 (d, J = 7.5 Hz, 2H), 7.56 (t, 1H),'], ['2.60 (s, 3H).']))).toBe(false);
  });
  it('spectra are still spectra', () => {
    const axis: [string, boolean] = ['10  9  8  7  6  5  4  3  2  1  0', true];
    expect(isSpectrumPage(page(['2a — 1H NMR (500 MHz, CDCl3)'], axis, ['δ (ppm)']))).toBe(true);
    expect(isSpectrumPage(page(['13C NMR of 2a']))).toBe(true);
    // (with its peak list printed beside it)
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3) δ 7.95 (d, J = 7.5 Hz, 2H)'], axis, ['f1 (ppm)']))).toBe(true);
    // (a chromatogram's short table of peaks)
    expect(isSpectrumPage(page(['HPLC of rac-4'], ['1  8.21  120.4  50.1', true], ['2  9.90  119.9  49.9', true]))).toBe(true);
  });
});

describe('Import SI: a PDF’s spectra', () => {
  const HEIGHT = 800;
  /** Pages of [text, baseline, wide]; each cut gives back its box. */
  const pdf = (pages: [string, number, boolean?][][]): { pdf: PdfPages; cuts: number[][] } => {
    const cuts: number[][] = [];
    return { cuts, pdf: {
      spans: async (n: number) => pages[n - 1].flatMap(([t, y, wide]) => row(t, y, wide)),
      size: async () => [600, HEIGHT],
      cut: async (_n: number, box: number[]) => { cuts.push(box); return { data: new Uint8Array([1]), ext: '.png' }; },
    } as unknown as PdfPages };
  };
  const plan = (...ids: string[]) => ({ ...newPlan(), compounds: ids.map((id) => newCompound(id, '')) });
  const H1: [string, number, boolean] = ['8  7  6  5  4  3  2  1  0', 770, true];

  it('the picture goes down to the ppm axis at the foot of the page, and leaves out the page number', async () => {
    const full: [string, number, boolean?][] = [['2a 1H NMR (500 MHz, CDCl3)', 40], H1, ['f1 (ppm)', 782]];
    const one = pdf([full]);
    await pdfSpectra(one.pdf, plan('2a'), [1]);
    expect(one.cuts[0][3]).toBeGreaterThan(783);
    const two = pdf([[...full, ['S12', 796]], [...full, ['S13', 796]]]);
    await pdfSpectra(two.pdf, plan('2a'), [1, 2]);
    for (const c of two.cuts) { expect(c[3]).toBeGreaterThan(782); expect(c[3]).toBeLessThan(790); }
    // (a line of words on both pages is a footer)
    const foot = pdf([[['2a 1H NMR (500 MHz, CDCl3)', 40], ['Example Lab', 790]], [['2a 13C NMR (126 MHz, CDCl3)', 40], ['Example Lab', 790]]]);
    await pdfSpectra(foot.pdf, plan('2a'), [1, 2]);
    for (const c of foot.cuts) expect(c[3]).toBeLessThan(781);
  });

  it('an axis number or a page number names no compound', async () => {
    const got = async (lines: [string, number, boolean?][], ...ids: string[]): Promise<string[]> => (await pdfSpectra(pdf([lines]).pdf, plan(...ids), [1])).map((s) => s.cid);
    expect(await got([['1H NMR (500 MHz, CDCl3)', 40], H1], '1', '2', '3')).toEqual(['']);
    expect(await got([['1H NMR (500 MHz, CDCl3)', 40], ['S12', 795]], 'S12')).toEqual(['']);
    expect(await got([['1H NMR (500 MHz, CDCl3)', 40], ['3.02 H', 500]], '3')).toEqual(['']);
    // (a label on its own does)
    expect(await got([['1H NMR (500 MHz, CDCl3)', 40], ['3', 200], H1], '1', '2', '3')).toEqual(['3']);
    expect(await got([['1H NMR (500 MHz, CDCl3)', 40], ['(S)-2a', 200], H1], '2a', '2b')).toEqual(['2a']);
  });

  it('with no header, the ppm axis tells the nucleus', async () => {
    const type = async (...lines: [string, number, boolean?][]): Promise<string[]> => (await pdfSpectra(pdf([lines]).pdf, plan('2a'), [1])).map((s) => s.type);
    expect(await type(['2a', 40], ['10  8  6  4  2  0', 700, true], ['f1 (ppm)', 715])).toEqual(['1H']);
    expect(await type(['2a', 40], ['200  150  100  50  0', 700, true], ['ppm', 715])).toEqual(['13C']);
    // (minutes are no shifts)
    expect(await type(['2a', 40], ['0  5  10  15', 700, true], ['min', 715])).toEqual(['Other NMR']);
  });
});

describe('Import SI: reference lists', () => {
  it('an issue number doesn’t start an entry', () => {
    const list = ['(1) Smith, A. J. Org. Chem. 2010, 75 (2), 123-130.', '(2) Doe, B. Org. Lett. 2012, 14 (3), 45-48.', '(3) Roe, C. Synthesis 2001, 9.'];
    const want = list.map((t, i) => [String(i + 1), t.slice(4)]);
    expect(splitEntries(list)).toEqual(want);
    expect(splitEntries([list.join(' ')])).toEqual(want);
    const square = list.map((t) => t.replace(/\((\d)\)/g, '[$1]'));
    expect(splitEntries(square)).toEqual(square.map((t, i) => [String(i + 1), t.slice(4)]));
  });

  const heading = (t: string): Para => newPara([R(t, true)], { heading: 1 });
  const text = (...runs: (string | Run)[]): Para => newPara(runs.map((r) => (typeof r === 'string' ? R(r) : r)));
  const sup = (t: string): Run => R(t, false, false, 'super');
  const paras = [
    heading('Synthetic Procedures'), text('The route was reported before.', sup('1')),
    heading('References'), text('(1) Smith, A. J. Org. Chem. 2010, 75, 123.'), text('(2) Poe, D. Org. Lett. 2011, 13, 5.'),
    heading('Computational Details'), text('The functional was described before.', sup('1'), ' Its basis set too.', sup('2')),
    heading('References'), text('(1) Doe, B. J. Chem. Phys. 1993, 98, 5648.'),
  ];

  it('two lists are both kept, each cited by its own part', async () => {
    const plan = analyse(paras);
    const refs = plan.references as ImportedReference[];
    expect(refs.map((r) => [r.list, r.number, r.text.split(',')[0]])).toEqual([[0, '1', 'Smith'], [0, '2', 'Poe'], [1, '1', 'Doe']]);
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    await applyPlan(p, plan, 'Example.docx');
    const id = (name: string): string => String(p.references.find((r) => JSON.stringify(r).includes(name))!.id);
    const of = async (name: string): Promise<string> => p.readSectionText(p.sections.find((s) => s.name === name)!);
    expect(await of('Synthetic Procedures')).toBe(`The route was reported before.@cite{${id('Smith')}}`);
    // (a number only the first list has is that list's)
    expect(await of('Computational Details')).toBe(`The functional was described before.@cite{${id('Doe')}} Its basis set too.@cite{${id('Poe')}}`);
  });
});

describe('Import SI: a literature sentence’s citations', () => {
  it('keeps a year, a volume and pages', () => {
    const said = 'Spectral data matched those reported in J. Org. Chem. 2010, 75, 1234-1240.';
    expect(citations(said)).toEqual([said, []]);
    expect(citations('Data matched those reported in 2015.')).toEqual(['Data matched those reported in 2015.', []]);
    expect(citations('Data matched those in J. Org. Chem. 75, 12.')).toEqual(['Data matched those in J. Org. Chem. 75, 12.', []]);
    expect(citations('Data matched those in J. Org. Chem. 2010, 75 (12).')).toEqual(['Data matched those in J. Org. Chem. 2010, 75 (12).', []]);
  });
  it('still reads citation numbers', () => {
    expect(citations('Data matched the literature.3,4')).toEqual(['Data matched the literature.', ['3', '4']]);
    expect(citations('Data matched the literature. 3')).toEqual(['Data matched the literature.', ['3']]);
    expect(citations('Data matched the literature [3-5].')).toEqual(['Data matched the literature.', ['3', '4', '5']]);
  });
  it('a number with no reference in the list stays in the sentence', async () => {
    const c = newCompound('2a', 'Acetophenone');
    parseData('Spectral data matched the literature.3', c);
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    await applyPlan(p, { ...newPlan(), compounds: [c] }, 'Example.docx');
    const [comp] = p.sections.flatMap((s) => compoundsOf(s));
    expect((valuesOf(comp).references as Json).text).toBe('Spectral data matched the literature [3].');
  });
});

describe('Import SI: captions', () => {
  const picture = (n: number): DocObject => ({ kind: 'picture', prog: '', name: '', picture: new Uint8Array([0x89, 0x50, 0x4e, 0x47, n]), picture_name: `image${n}.png`, group: 0, width_in: 3 });
  const say = (t: string, ...objects: DocObject[]): Para => newPara(t ? [R(t)] : [], { objects });
  const section = (...paras: Para[]): ImportedSection => (analyse([newPara([R('Kinetic Studies', true)], { heading: 1 }), ...paras]).sections as ImportedSection[])[0];
  const placed = (s: ImportedSection): [number, string, string][] => [...s.figures.values()].map((f) => [f.data![4], f.label, f.caption]);

  it('a sentence about a figure is text, not its caption', () => {
    const s = section(say('Figure S2 shows the curve.'), say('', picture(1)), say('Figure S1. Setup.'), say('Table S3, below, lists the rates.'), say('', picture(2)), say('Figure S2. Curve.'));
    expect(placed(s)).toEqual([[1, 'Figure S1', 'Setup.'], [2, 'Figure S2', 'Curve.']]);
    expect(s.text).toBe('Figure S2 shows the curve.\n!figure{fig1} Setup.\nTable S3, below, lists the rates.\n!figure{fig2} Curve.');
    // (nor does it end a compound's text)
    const [c] = analyse([newPara([R('Acetophenone (2a)', true)]), say('Prepared from the alcohol. The rate was followed.'), say('Figure S2 shows the curve.'), say('mp 20 °C')]).compounds;
    expect(c.procedure).toContain('Figure S2 shows the curve.');
    expect(c.values.mp).toEqual({ value: '20' });
  });

  it('captions without a full stop, above or below their pictures, are still captions', () => {
    expect(placed(section(say('', picture(1)), say('Figure S1 Setup'), say('', picture(2)), say('Figure S2 pH dependence')))).toEqual([[1, 'Figure S1', 'Setup'], [2, 'Figure S2', 'pH dependence']]);
    expect(placed(section(say('Figure S1. Setup'), say('', picture(1)), say('Figure S2. Curve'), say('', picture(2))))).toEqual([[1, 'Figure S1', 'Setup'], [2, 'Figure S2', 'Curve']]);
  });

  it('the caption right below a picture is its own, not one waiting above', () => {
    const s = section(say('Figure S1. Data are in the next part.'), say('Some text.'), say('', picture(1)), say('Figure S2. Curve.'), say('More text.'));
    expect(placed(s)).toEqual([[1, 'Figure S2', 'Curve.']]);
    expect(s.text).toBe('**Figure S1.** Data are in the next part.\nSome text.\n!figure{fig1} Curve.\nMore text.');
  });

  it('a picture in its caption’s own paragraph is kept with it', () => {
    const s = section(say('Text.'), say('Figure S1. Reaction setup.', picture(1)), say('More.'), say('', picture(2)));
    expect(placed(s)).toEqual([[1, 'Figure S1', 'Reaction setup.'], [2, '', '']]);
    expect(s.text).toBe('Text.\n!figure{fig1} Reaction setup.\nMore.\n!figure{fig2}');
  });
});

describe('Import SI: headings and values', () => {
  it('"GPC Analysis" is no general procedure', () => {
    expect(gpHeading('GPC Analysis')).toBeNull();
    expect(gpHeading('GPC')).toBeNull();
    for (const [t, want] of [['GP1', '1'], ['GP-A', 'A'], ['GP A', 'A'], ['GPA', 'A'], ['GPC: Amide Coupling', 'C'], ['General Procedure C', 'C']] as const) expect(gpHeading(t)![0]).toBe(want);
    const plan = analyse([newPara([R('GPC Analysis', true)], { heading: 1 }), newPara([R('Samples were dissolved in THF.')])]);
    expect(plan.gps).toEqual([]);
    expect(compoundHeading('GPC Analysis')).toBeNull();
  });

  const read = (t: string): ImportedCompound => { const c = newCompound('2a', ''); parseData(t, c); return c; };

  it('reads an er written after its ratio', () => {
    expect(parseEe('HPLC (Chiralcel OD-H, 254 nm) tR (major) = 8.2 min; 97:3 er')).toMatchObject({ value: '97:3 er', t_major: '8.2' });
    expect(parseEe('>99:1 e.r.').value).toBe('>99:1 er');
    expect(parseEe('er = 97:3').value).toBe('97:3 er');
    expect(read('97:3 er; HPLC (Chiralcel OD-H) tR (major) = 8.2 min').values.ee).toMatchObject({ value: '97:3 er', t_major: '8.2' });
    expect(read('Colorless oil (45 mg, 90%, 97:3 er).').values.ee).toEqual({ value: '97:3 er' });
    expect(read('Colorless oil (45 mg, 90%, >99% ee).').values.ee).toEqual({ value: '>99% ee' });
  });
  it('shows an ee or er it could not read', () => {
    const c = read('HPLC (Chiralcel OD-H) tR (major) = 8.2 min, er not determined');
    expect(c.values.ee).toMatchObject({ t_major: '8.2' });
    expect(c.unrecognised.join(' ')).toContain('er not determined');
  });

  it('keeps the limit and the literature value of a melting point', () => {
    expect(parseMp('mp: >250 °C')).toEqual({ value: '>250' });
    expect(parseMp('mp ≥ 300 °C (dec.)')).toMatchObject({ value: '≥300' });
    expect(parseMp('mp –20 °C')).toEqual({ value: '−20' });
    expect(read('mp >250 °C').values.mp).toEqual({ value: '>250' });
    const c = read('mp 98-100 °C (lit. 99-101 °C)');
    expect(c.values.mp).toEqual({ value: '98–100' });
    expect(c.unrecognised).toEqual(['(lit. 99-101 °C)']);
  });

  it('m/z is no ionization method', () => {
    // (no source needed: the numbers only have to be read as they stand)
    const rest = ': [M+H]+ calcd for C8H9O 121.0648, found 121.0650';
    expect(parseHrms(`HRMS (m/z)${rest}`)[0].ionization).toBeUndefined();
    expect(parseHrms(`HRMS-ESI (m/z)${rest}`)[0].ionization).toBe('ESI');
    expect(parseHrms(`HRMS (ESI, m/z)${rest}`)[0].ionization).toBe('ESI');
    expect(parseHrms(`HRMS-ESI (TOF)${rest}`)[0].ionization).toBe('ESI, TOF');
    expect(parseHrms(`HRMS (ESI-TOF) m/z${rest}`)[0].ionization).toBe('ESI-TOF');
    expect(parseHrms('HRMS (ESI) calcd for C8H9O 121.0648, found, 121.0650')[0].found).toBe('121.0650');
  });

  it('an imported name has its box when the section leaves Name out', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Compounds');
    await p.setDefaultFields(s.id, [{ key: 'yield' }]);
    await applyPlan(p, { ...newPlan(), compounds: [newCompound('2a', 'Acetophenone')] }, 'Example.docx', { sectionId: s.id });
    const [c] = compoundsOf(p.section(s.id));
    expect(fieldKeys(c)).toContain('name');
  });
});
