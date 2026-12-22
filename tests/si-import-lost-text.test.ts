// @vitest-environment jsdom
// Import SI keeps what the SI says: text pages taken for spectra, captions, two reference lists,
// citations, and values in forms it misread. The compounds are textbook ones; numbers are placeholders.
import { describe, expect, it } from 'vitest';
import { analyse, citesGp, gpHeading, citations, compoundHeading, newCompound, newPlan, parseData, parseEe, parseHrms, parseMp, type ImportedCompound } from '../src/si/si-import';
import { isSpectrumPage, newPara, R, readSiPdf, toLines, type DocObject, type Line, type Para } from '../src/si/si-import-read';
import type { Span } from '../src/si/ms-parse';
import type { Run } from '../src/si/markup';
import { outline, type ImportedSection } from '../src/si/si-import-text';
import { citationMapFor, splitEntries, type ImportedReference } from '../src/si/si-import-refs';
import { pdfSpectra } from '../src/si/si-import-spectra';
import type { PdfPages } from '../src/si/si-import-pdf';
import { applyPlan } from '../src/si/si-import-apply';
import { MemoryFolder } from '../src/si/folder';
import { negativeIonization } from '../src/si/fields';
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
  it('data written without δ, and other kinds of data, are text too', () => {
    for (const rows of [
      ['13C NMR (126 MHz, CDCl3) 198.1, 137.1, 133.1, 128.6,', '128.3, 26.6.'], ['19F NMR (376 MHz, CDCl3) −62.8 (s, 3F).'],
      ['13C NMR (126 MHz, CDCl3)', 'Anal. Calcd for C8H8O: C 79.97, H 6.71. Found: C 79.9, H 6.7.'],
      ['13C NMR (126 MHz, CDCl3)', 'IR (neat) 1685 cm-1'], ['13C NMR (126 MHz, CDCl3)', 'mp 20 °C'],
    ]) expect(isSpectrumPage(page(...rows.map((t): [string] => [t]))), rows.join(' / ')).toBe(false);
  });
  it('a spectrum with its peaks listed on the page is still a spectrum', () => {
    const peaks = Array.from({ length: 10 }, (_, i) => [`${i + 1}  ${7.9 - i / 2}  ${100 + i}.5  1.0`, true] as [string, boolean]);
    const list = '1H NMR (500 MHz, CDCl3) δ 7.95 (d, J = 7.5 Hz, 2H)';
    for (const axis of ['10  9  8  7  6  5  4  3  2  1  0  f1 (ppm)', 'δ  10  9  8  7  6  5  4  3  2  1  0', '8  6  4  2']) expect(isSpectrumPage(page([list], [axis, true], ['ppm'])), axis).toBe(true);
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3)'], ['δ  10  9  8  7  6  5  4  3  2  1  0', true], ['f1 (ppm)']))).toBe(true);
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3)'], ...peaks, ['10  8  6  4  2  0', true], ['ppm']))).toBe(true);
    expect(isSpectrumPage(page(['HPLC of rac-4 (peak, min, area, %)'], ...peaks))).toBe(true);
    // (a table's column heads, 1 2 3 4, are no axis)
    expect(isSpectrumPage(page(['13C NMR (ppm)'], ['1  2  3  4', true], ...shifts))).toBe(false);
    // (an axis taken off as a running foot, on every page of full-page spectra; and a spectrum that is a picture)
    expect(isSpectrumPage(page([list]), { all: page([list], ['10  8  6  4  2  0', true]) })).toBe(true);
    expect(isSpectrumPage(page([list], ['2a']), { drawn: true })).toBe(true);
    // (peak labels alone, with no header, above such an axis)
    const labels = page(...Array.from({ length: 4 }, (_, i): [string, boolean] => [`${198 - i}.1  ${137 - i}.1  ${133 - i}.1  ${28 - i}.6`, true]));
    expect(isSpectrumPage(labels, { all: [...labels, ...page(['200  150  100  50  0', true], ['ppm'])], drawn: true })).toBe(true);
    // (a drawn chromatogram's peak table can have a caption; a table with none drawn is one)
    const areas = page(['HPLC of rac-4'], ['Table S1. Peak areas'], ...peaks.slice(0, 6));
    expect([isSpectrumPage(areas, { drawn: true }), isSpectrumPage(areas)]).toEqual([true, false]);
    // (one that is a picture, with a table of its peaks)
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3)'], ...peaks), { drawn: true })).toBe(true);
    expect(isSpectrumPage(page(['1H NMR (500 MHz, CDCl3)'], ...peaks))).toBe(false);
    expect(isSpectrumPage(page([list], ['2a']))).toBe(false);
  });
  it('a curve of many points on the page is a spectrum, a structure’s few lines are not', async () => {
    const pdfOf = (points: number): Uint8Array => {
      const text = ['1H NMR (500 MHz, CDCl3) d 7.95 (d, J = 7.5 Hz, 2H)', '2a'].map((t, i) => `BT /F1 11 Tf 72 ${700 - 20 * i} Td (${t}) Tj ET`).join('\n');
      const content = `${text}\n72 300 m ${Array.from({ length: points }, (_, i) => `${72 + i} ${300 + (i % 7)} l`).join(' ')} S`;
      const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
      let out = '%PDF-1.4\n';
      const at = objects.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
      const xref = out.length;
      out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
      return new TextEncoder().encode(out);
    };
    expect((await readSiPdf('spectrum.pdf', pdfOf(2000))).spectrum_pages).toEqual([1]);
    expect((await readSiPdf('data.pdf', pdfOf(30))).spectrum_pages).toEqual([]);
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

  it('a compound’s number at the head of a page is its label, a page number there is not', async () => {
    const got = async (pages: [string, number, boolean?][][], ...ids: string[]): Promise<string[]> => (await pdfSpectra(pdf(pages).pdf, plan(...ids), pages.map((_, i) => i + 1))).map((s) => s.cid);
    const nmr: [string, number, boolean?][] = [['1H NMR (500 MHz, CDCl3)', 100], H1];
    expect(await got([[['S3', 40], ...nmr]], 'S1', 'S3')).toEqual(['S3']);
    expect(await got([[['12', 40], ...nmr, ['S40', 795]], [['13', 40], ...nmr, ['S41', 795]]], '12', '13')).toEqual(['12', '13']);
    expect(await got([[['12', 40], ...nmr], [['13', 40], ...nmr]], '12', '13')).toEqual(['', '']);
    expect(await got([[['3 in CDCl3', 200], ...nmr]], '1', '3')).toEqual(['3']);
  });

  it('a tick of the other axis, or a repeated ppm axis, is no footer', async () => {
    const tick = pdf([[['2a 1H NMR (500 MHz, CDCl3)', 40], ['0', 750], H1]]);
    await pdfSpectra(tick.pdf, plan('2a'), [1]);
    expect(tick.cuts[0][3]).toBeGreaterThan(771);
    const delta: [string, number, boolean?][] = [['2a 1H NMR (500 MHz, CDCl3)', 40], ['δ  8  7  6  5  4  3  2  1  0', 782, true]];
    const two = pdf([delta, delta]);
    await pdfSpectra(two.pdf, plan('2a'), [1, 2]);
    for (const c of two.cuts) expect(c[3]).toBeGreaterThan(783);
  });

  it('with no header, the ppm axis tells the nucleus', async () => {
    const type = async (...lines: [string, number, boolean?][]): Promise<string[]> => (await pdfSpectra(pdf([lines]).pdf, plan('2a'), [1])).map((s) => s.type);
    expect(await type(['2a', 40], ['10  8  6  4  2  0', 700, true], ['f1 (ppm)', 715])).toEqual(['1H']);
    expect(await type(['2a', 40], ['200  150  100  50  0', 700, true], ['ppm', 715])).toEqual(['13C']);
    // (the axis, not the peaks' own shifts above it, however many)
    expect(await type(['2a', 40], ['8.1  7.6  7.4  5.2  3.9  2.6  1.2', 200, true], ['200  150  100  50  0', 700, true], ['ppm', 715])).toEqual(['13C']);
    // (a range that is another nucleus's too: 31P, 11B and 29Si spectra)
    for (const a of ['120  100  80  60  40  20  0  -20', '0  -20  -40  -60  -80  -100', '100  50  0  -50  -100']) expect(await type(['2a', 40], [a, 700, true], ['ppm', 715]), a).toEqual(['Other NMR']);
    expect(await type(['2a', 40], ['0  -50  -100  -150  -200', 700, true], ['ppm', 715])).toEqual(['19F']);
    // (a 2D spectrum has two)
    expect(await type(['2a', 40], ['f1 (ppm)', 300], ['10  8  6  4  2  0', 700, true], ['f2 (ppm)', 715])).toEqual(['Other NMR']);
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

  it('an issue number that starts a line, and an entry that starts with a number', () => {
    expect(splitEntries(['(1) Smith, A. J. Org. Chem. 2010, 75', '(2), 123-130.', '(2) Doe, B. Org. Lett. 2012.'])).toEqual([['1', 'Smith, A. J. Org. Chem. 2010, 75 (2), 123-130.'], ['2', 'Doe, B. Org. Lett. 2012.']]);
    expect(splitEntries(['(1) Smith, A. Book; Wiley, 2000 (2) 1,3-Dipolar Cycloaddition; Wiley, 1984 (3) Roe, C.']).map(([n]) => n)).toEqual(['1', '2', '3']);
    expect(splitEntries(['(1) Smith, A. J. Org. Chem. 2010, 75 (2) 123.'])).toHaveLength(1);
  });

  it('a long list in one paragraph is read quickly', () => {
    const n = 900;
    const list = Array.from({ length: n }, (_, i) => `(${i + 1}) Smith, A. J. Org. Chem. 2010, 75, 123.`).join(' ');
    const t0 = performance.now();
    expect(splitEntries([list])).toHaveLength(n);
    // (tens of milliseconds; it was over a second)
    expect(performance.now() - t0).toBeLessThan(700);
  });

  it('a reference left out of the import is not replaced by the other list’s of that number', async () => {
    const plan = analyse(paras);
    (plan.references as ImportedReference[])[0].keep = false;
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    await applyPlan(p, plan, 'Example.docx');
    expect(await p.readSectionText(p.sections.find((s) => s.name === 'Synthetic Procedures')!)).toBe('The route was reported before.^{1}');
  });

  it('a number missing from the third list is the nearest list’s before it', () => {
    const ref = (number: string, list: number): ImportedReference => ({ number, list, text: '', ref: {}, keep: true, looked_up: '' }) as unknown as ImportedReference;
    const found = [ref('1', 0), ref('2', 0), ref('1', 1), ref('2', 1), ref('1', 2), ref('2', 3)];
    const ids = new Map(found.map((_, i): [number, string] => [i, `r${i}`]));
    expect([0, 1, 2, 3].map((l) => citationMapFor(found, ids, l).get('2'))).toEqual([['r1'], ['r3'], ['r3'], ['r5']]);
  });

  it('the same paper in both lists stays in both when the outline is made again', () => {
    const plan = analyse([...paras, text('(2) Smith, A. J. Org. Chem. 2010, 75, 123.')].map((q) => (q === paras[8] ? text('(1) Smith, A. J. Org. Chem. 2010, 75, 123.') : q)));
    const lists = (): unknown[] => (plan.references as ImportedReference[]).map((r) => [r.list, r.number]);
    const before = lists();
    expect(before).toEqual([[0, '1'], [0, '2'], [1, '1'], [1, '2']]);
    outline(plan, plan.body_size);
    expect(lists()).toEqual(before);
    expect(new Set(plan.references).size).toBe(4);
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

describe('Import SI: reference lists numbered [1].', () => {
  it('each "[1]." paragraph is an entry', () => {
    expect(splitEntries(['[1]. Smith, J. J. Org. Chem. 2010, 75, 1.', '[2]. Poe, E. Org. Lett. 2011, 13, 2.', '[3]. Doe, J. Synthesis 2012, 3.']))
      .toEqual([['1', 'Smith, J. J. Org. Chem. 2010, 75, 1.'], ['2', 'Poe, E. Org. Lett. 2011, 13, 2.'], ['3', 'Doe, J. Synthesis 2012, 3.']]);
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
    // (after a compound's number or a year, and with a PDF's space before a superscript)
    expect(citations('Data matched those reported for compound 12 [3].')).toEqual(['Data matched those reported for compound 12.', ['3']]);
    expect(citations('Data matched those reported in 2010 [5].')).toEqual(['Data matched those reported in 2010.', ['5']]);
    expect(citations('Data matched the literature 3,4.')).toEqual(['Data matched the literature.', ['3', '4']]);
    expect(citations('Data matched those reported by Smith et al. 3')).toEqual(['Data matched those reported by Smith et al.', ['3']]);
  });
  it('the count at the end of a formula is no citation', () => {
    for (const t of ['Data matched those reported in CDCl3.', 'Data matched those of Pd(PPh3)4.', 'Data matched those in DMSO-d6.', 'Data matched those in Org. Synth. coll. vol. 7.']) expect(citations(t)).toEqual([t, []]);
    expect(citations('Data matched those reported in CDCl3.4')).toEqual(['Data matched those reported in CDCl3.', ['4']]);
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

  it('a caption above the next figure leaves the figure before its own', () => {
    const own = [1, 'Figure S1', 'Setup.'];
    expect(placed(section(say('Figure S1. Setup.'), say('', picture(1)), say('Figure S2. Curve.'), say('Conditions: 298 K.'), say('', picture(2))))[0]).toEqual(own);
    expect(placed(section(say('Figure S1. Setup.'), say('', picture(1)), say('Figure S2. Curve.'), say('Its data are in a file.')))).toEqual([own]);
    expect(placed(section(say('Figure S1. Setup.'), say('(a) first run'), say('', picture(1)), say('Figure S2. Curve.'), say('(a) second run'), say('', picture(2))))[0]).toEqual(own);
  });

  it('a caption in lower case is a caption, a sentence with its verb is not', () => {
    for (const t of ['Figure S1 cyclic voltammogram of 2a', 'Figure S10 in situ IR spectra', 'Figure S2, related to Figure 1. Kinetics']) expect(placed(section(say('', picture(1)), say(t)))[0][1], t).toMatch(/^Figure S\d+$/);
    for (const t of ['Figure S2a–c show the curves.', 'Figure S2 – S4 show the data.', 'Figure S2 a shows the curve.', 'Figure S2 clearly shows the curve.', 'Figure S2 plots the rate.']) expect(placed(section(say('', picture(1)), say(t))), t).toEqual([[1, '', '']]);
  });

  it('a small drawing in a caption’s line leaves the caption to the picture above', () => {
    const small: DocObject = { ...picture(2), kind: 'object', width_in: 0.5 };
    expect(placed(section(say('', picture(1)), say('Figure S1. Curve of', small)))).toEqual([[1, 'Figure S1', 'Curve of'], [2, '', '']]);
  });

  it('a sentence about the next figure stays text above a PDF’s figure', () => {
    const at = (t: string, top: number): Para => newPara([R(t)], { page: 1, top, bottom: top + 12, size: 10 });
    const s = section(at('Figure S1. Setup.', 100), at('Figure S2 shows the rate curve.', 130), at('Figure S2. Curve.', 400));
    expect(s.text).toContain('Figure S2 shows the rate curve.');
    expect([...s.figures.values()][1].top).toBeGreaterThan(141);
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
    for (const t of ['GPC', 'GPC-MALS Analysis', 'GPC – Molecular Weight Data', 'GPC. Analysis']) expect(gpHeading(t), t).toBeNull();
    for (const [t, want] of [['GP1', '1'], ['GP-A', 'A'], ['GP A', 'A'], ['GPA', 'A'], ['GPC: Amide Coupling', 'C'], ['General Procedure C', 'C']] as const) expect(gpHeading(t)![0]).toBe(want);
    const plan = analyse([newPara([R('GPC Analysis', true)], { heading: 1 }), newPara([R('Samples were dissolved in THF.')])]);
    expect(plan.gps).toEqual([]);
    expect(compoundHeading('GPC Analysis')).toBeNull();
  });

  it('GPII, GPIV and "GPC: Ring closure" head general procedures, GPC-RI does not', () => {
    for (const t of ['GPII: Amide coupling', 'GPIV. Reduction of ketones', 'GPC: Ring closure', 'GPC: Secondary amides']) expect(gpHeading(t), t).not.toBeNull();
    for (const t of ['GPC: RI detector', 'GPC-MALS', 'GPC: Data']) expect(gpHeading(t), t).toBeNull();
  });
  it('"purified by GPC" cites no general procedure, unless the SI calls one GPC', () => {
    const gp = (title: string): boolean => {
      const plan = analyse([newPara([R(title, true)]), newPara([R('The ketone was stirred with the amine.')]), newPara([R('Acetanilide (2a)', true)]), newPara([R('The residue was purified by GPC.')])]);
      expect(plan.gps.map((g) => g.label)).toEqual(['C']);
      return citesGp('The residue was purified by GPC.', plan.gps[0], false);
    };
    expect(gp('General Procedure C')).toBe(false);
    expect(gp('GPC: Amide Coupling')).toBe(true);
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
  it('reads an er in the yield brackets, and the HPLC line after it', () => {
    for (const er of ['er = 97:3', 'er 97:3', '97:3 e.r.']) expect(read(`Colorless oil (45 mg, 90%, ${er}).`).values.ee, er).toEqual({ value: '97:3 er' });
    const c = read('Colorless oil (45 mg, 90%, 97:3 er). HPLC (Chiralcel OD-H) tR (major) = 8.2 min, tR (minor) = 9.1 min; 97:3 er.');
    expect(c.values.ee).toMatchObject({ value: '97:3 er', method: 'HPLC', t_major: '8.2', t_minor: '9.1' });
    expect(c.unrecognised).toEqual([]);
    // (another value is another measurement)
    expect(read('Colorless oil (45 mg, 90%, 97:3 er). HPLC tR (major) = 8.2 min; 60:40 er.').values.ee).toEqual({ value: '97:3 er' });
    expect(read('Colorless oil (45 mg, 90%, er not determined).').unrecognised).toEqual(['er not determined']);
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
    expect(parseMp('mp >= 250 °C')).toEqual({ value: '≥250' });
    expect(parseMp('mp 98-100 °C (CH2Cl2/hexane)')).toEqual({ value: '98–100', solvent: 'CH2Cl2/hexane' });
    for (const lit of ['[lit. 89 °C]', ', lit. 89–91 °C', '(EtOAc) (lit. 89 °C)']) expect(read(`mp 88–90 °C ${lit}`).unrecognised.join(' '), lit).toContain('lit. 89');
  });

  // (no source needed: made-up lines, to check which words and numbers are read)
  it('a voltage after EI is no charge, and the found mass is read after its ion', () => {
    expect(parseHrms('HRMS-EI-70 eV m/z: [M]+• calcd for C8H8O2 136.0519, found 136.0522')[0]).toMatchObject({ ionization: 'EI', adduct: '[M]+•', found: '136.0522' });
    expect(parseHrms('HRMS-EI- m/z: calcd for C8H8O2 136.0530, found 136.0522')[0]).toMatchObject({ ionization: 'EI-' });
    expect(parseHrms('HRMS-ESI+ (ESI) m/z: calcd for C8H9O2 137.0597, found: m/z [M+H]+ 137.0599')[0]).toMatchObject({ ionization: 'ESI+', found: '137.0599' });
  });
  it('an upper bound stays with an er or ee, and an unread one is kept beside its value', () => {
    expect(parseEe('<60:40 er').value).toBe('<60:40 er');
    expect(parseEe('<5% ee').value).toBe('<5% ee');
    const c = read('Colorless oil (45 mg, 90%, 97:3 er). HPLC (Chiralcel OD-H) tR (major) = 8.2 min, er not determined.');
    expect(c.values.ee).toMatchObject({ value: '97:3 er', t_major: '8.2' });
    expect(c.unrecognised.join(' ')).toContain('er not determined');
    expect(read('Colorless oil (45 mg, 90%, e.e. not determined).').unrecognised).toEqual(['e.e. not determined']);
  });
  it('a second er, of the other diastereomer, is shown with the unrecognized text', () => {
    const c = read('dr 4:1. 97:3 er (major), 80:20 er (minor).');
    expect(c.values).toMatchObject({ dr: { value: '4:1' }, ee: { value: '97:3 er' } });
    expect(c.unrecognised.join(' ')).toContain('80:20 er (minor)');
    expect(read('Colorless oil (45 mg, 90%, 97:3 er major, 80:20 er minor).').unrecognised.join(' ')).toContain('80:20 er minor');
    expect(read('92% ee (99% ee after recrystallization).').unrecognised.join(' ')).toContain('99% ee');
    // (an ee beside the er it comes from is one value)
    expect(read('97:3 er (94% ee).').unrecognised).toEqual([]);
  });
  it('the er beside a yield is read, and an ee is no yield', () => {
    const c = read('Yield: 45 mg (90%, 97:3 er).');
    expect(c.values).toMatchObject({ yield: { mass: '45', percent: '90' }, ee: { value: '97:3 er' } });
    const d = read('Colorless oil (45 mg, ee 97%, 90% yield).');
    expect(d.values).toMatchObject({ yield: { mass: '45', percent: '90' }, ee: { value: '97% ee' } });
  });
  it('a sign in brackets after EI is the ion’s', () => {
    // C6F6: 6 × 12 + 6 × 18.998403 = 185.990419 (AME2020 atomic masses), the electron's 0.000549 added for the anion
    const c = read('HRMS-EI (−) m/z: calcd for C6F6 185.9910, found 185.9910.');
    expect(c.values.hrms).toMatchObject({ ionization: 'EI (−)', adduct: '[M]−•' });
    expect(['EI, −', 'EI, (−)', 'EI (−)', 'EI−'].map(negativeIonization)).toEqual([true, true, true, true]);
    expect(['EI, 70 eV', 'EI, -70 eV', 'EI-70 eV', 'EI (+)'].map(negativeIonization)).toEqual([false, false, false, false]);
    expect(parseHrms('HRMS (m/z: [M+H]+ = 137.0597) calcd for C8H9O2 137.0597, found 137.0599')[0].ionization).toBeUndefined();
  });
  it('m/z is no ionization method', () => {
    // (no source needed: the numbers only have to be read as they stand)
    const rest = ': [M+H]+ calcd for C8H9O 121.0648, found 121.0650';
    expect(parseHrms(`HRMS (m/z)${rest}`)[0].ionization).toBeUndefined();
    expect(parseHrms(`HRMS-ESI (m/z)${rest}`)[0].ionization).toBe('ESI');
    expect(parseHrms(`HRMS (ESI, m/z)${rest}`)[0].ionization).toBe('ESI');
    expect(parseHrms(`HRMS-ESI (TOF)${rest}`)[0].ionization).toBe('ESI, TOF');
    expect(parseHrms(`HRMS (ESI-TOF) m/z${rest}`)[0].ionization).toBe('ESI-TOF');
    for (const t of ['HRMS (M/Z)', 'HRMS (m / z)', 'HRMS (m/z, [M+H]+)', 'HRMS (m/z 121.0648)']) expect(parseHrms(t + rest)[0].ionization, t).toBeUndefined();
    expect(parseHrms(`HRMS (m/z) (ESI)${rest}`)[0].ionization).toBe('ESI');
    // (no source needed: again only read as they stand)
    expect(parseHrms('HRMS (ESI) calcd for C8H9O 121.0648, found: m/z 121.0650')[0].found).toBe('121.0650');
    expect(parseHrms('HRMS (ESI) calcd for C8H9O 121.0648, found [M+H]+ 121.0650')[0].found).toBe('121.0650');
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
