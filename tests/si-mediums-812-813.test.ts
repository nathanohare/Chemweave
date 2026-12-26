// @vitest-environment jsdom
// Medium findings from coordination batches #812 and #813 (SI Project).
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';
import { parseAdduct } from '../src/si/chem';
import { readTableText, readReport } from '../src/si/ms-reports';
import { drawingStructures } from '../src/si/si-import-structures';
import { updateSiFields, type SiView } from '../src/si/manuscript';
import type { DocText } from '../src/document/document';
import { otherTexts } from '../src/si/project-warnings';
import type { SiProject } from '../src/si/project';
import { applyToRaw, shiftSpans } from '../src/si/preview-edit';
import { parsePeakLists } from '../src/chem/nmr/check';
import { shownPage } from '../src/si/ms-read';
import { typeFromText } from '../src/si/si-import-spectra';

describe('Import SI', () => {
  it('reads a melting point below zero with its sign', () => {
    expect(I.parseMp('-20 °C').value).toBe('−20');
    expect(I.parseMp('−20 to −15 °C').value).toBe('−20–−15');
    // (a range's own dash is never a sign)
    expect(I.parseMp('120-122 °C').value).toBe('120–122');
  });

  it('never reads a dash after the mp label as a minus sign', () => {
    const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
    const mp = (t: string) => (I.parseCompound('1', 'aspirin', [para(t)]).values as Record<string, Record<string, string>>).mp?.value;
    expect(mp('mp – 120-122 °C.')).toBe('120–122');
    expect(mp('mp - 85 °C.')).toBe('85');
    expect(mp('mp −20 °C.')).toBe('−20');
    expect(mp('mp: -20 to -15 °C.')).toBe('−20–−15');
  });

  it('keeps a yield written as less than a value', () => {
    expect(I.parseYield('colorless oil (3 mg, <5%)')[0].percent).toBe('<5');
    expect(I.parseYield('colorless oil (3 mg, ≤5%)')[0].percent).toBe('≤5');
  });

  it('reads an EI result with no adduct printed as the radical cation, not [M+H]+', () => {
    const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
    const c = I.parseCompound('1', 'methyl benzoate', [para('HRMS (EI) calcd for C8H8O2 136.0524, found 136.0520.')]);
    expect((c.values as Record<string, Record<string, string>>).hrms.adduct).toBe('[M]+•');
    const adduct = (ion: string) => (I.parseCompound('1', 'methyl benzoate', [para(`HRMS (${ion}) calcd for C8H8O2 136.0524, found 136.0520.`)]).values as Record<string, Record<string, string>>).hrms.adduct;
    for (const ion of ['EI+', 'EI-TOF', 'GC-EI', 'EIMS', '70 eV, EI']) expect(adduct(ion), ion).toBe('[M]+•');
    for (const ion of ['ESI', 'EI−', 'EI-']) expect(adduct(ion), ion).not.toBe('[M]+•');
  });

  it('counts the charge of an abbreviation drawn as one label (BF₄⁻), kept on the atoms inside it', () => {
    // a cation (N+ with four carbons) and BF4- drawn as one Nickname node whose inner fragment holds the charge
    const atom = (id: number, x: number, extra = '') => `<n id="${id}" p="${x} 100"${extra}/>`;
    const cdxml = `<?xml version="1.0"?><CDXML><page>
      <fragment id="1" BoundingBox="0 80 60 120">${atom(2, 10, ' Element="7" Charge="1"')}${atom(3, 20)}${atom(4, 30)}${atom(5, 40)}${atom(6, 50)}</fragment>
      <fragment id="10" BoundingBox="70 90 90 110"><n id="11" p="80 100" NodeType="Nickname"><fragment id="12">
        <n id="13" p="80 100" Element="5" Charge="-1"/><n id="14" p="85 100" Element="9"/><n id="15" p="75 100" Element="9"/>
      </fragment></n></fragment></page></CDXML>`;
    const got = drawingStructures(cdxml, { molfileOf: () => 'mol' });
    expect(got.map((s) => s.charge)).toEqual([1, -1]);
  });
});

describe('SI adducts', () => {
  // formulas (PubChem): methanol CH4O, acetonitrile C2H3N, dimethyl sulfoxide C2H6OS, formic acid CH2O2,
  // trifluoroacetate (the TFA counter-ion, CF3CO2−) C2F3O2
  it('reads the solvent abbreviations the Analysis panel reads (MeOH, MeCN, ACN, DMSO, FA)', () => {
    const delta = (a: string) => Object.fromEntries(parseAdduct(a).delta);
    expect(delta('[M+MeOH+H]+')).toEqual({ C: 1, H: 5, O: 1 });
    expect(delta('[M+ACN+H]+')).toEqual({ C: 2, H: 4, N: 1 });
    expect(delta('[M+MeCN+Na]+')).toEqual({ C: 2, H: 3, N: 1, Na: 1 });
    expect(delta('[M+DMSO+Na]+')).toEqual({ C: 2, H: 6, O: 1, S: 1, Na: 1 });
    expect(delta('[M+FA-H]-')).toEqual({ C: 1, H: 1, O: 2 });
    // (TFA taken away is still the anion)
    expect(delta('[M-TFA]+')).toEqual({ C: -2, F: -3, O: -2 });
  });
});

describe('HRMS report files', () => {
  // 137.0597 = [M+H]+ of methyl benzoate, C8H9O2+, from the monoisotopic masses of AME2020 (Wang et al.,
  // Chin. Phys. C 2021, 45, 030003: 1H 1.007825, 12C 12.000000, 16O 15.994915) less one electron (0.000549)
  it('a table of calculated values only gives no found m/z (CSV and Excel alike)', async () => {
    const csv = readTableText('Ion,Calculated m/z\n[M+H]+,137.0597\n');
    expect(csv.mz).toEqual([]);
    expect(csv.calculated).toEqual([137.0597]);
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Calculated m/z</t></is></c></row><row r="2"><c r="A2"><v>137.0597</v></c></row></sheetData></worksheet>';
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) });
    const d = await readReport(xlsx, 'calc.xlsx');
    expect(d.mz).toEqual([]);
  });

  it('still reads a found m/z written beside its label when another sheet holds only calculated values', async () => {
    const text = (r: string, t: string) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
    const calc = `<worksheet><sheetData><row r="1">${text('A1', 'Calculated m/z')}</row><row r="2"><c r="A2"><v>137.0597</v></c></row></sheetData></worksheet>`;
    const found = `<worksheet><sheetData><row r="1">${text('A1', 'Found m/z:')}<c r="B1"><v>137.0594</v></c></row></sheetData></worksheet>`;
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(calc), 'xl/worksheets/sheet2.xml': strToU8(found) });
    const d = await readReport(xlsx, 'calc.xlsx');
    expect(d.mz).toContain(137.0594);
    expect(d.mz).not.toContain(137.0597);
  });

  it('reads a turned (landscape) PDF page as it is shown', () => {
    // a page turned 90°: pdf.js gives a view transform that puts its text upright
    const page = { rotate: 90, view: [0, 0, 612, 792], getViewport: () => ({ transform: [0, 1, 1, 0, 0, 0], height: 612 }) };
    const shown = shownPage(page, [{ str: 'm/z', transform: [0, 1, -1, 0, 100, 200], width: 10 }]);
    expect(shown.top).toBe(612);
    expect(shown.items[0].transform).not.toEqual([0, 1, -1, 0, 100, 200]);
    // and the report reader places a page's text through it
    const src = readFileSync('src/si/ms-read.ts', 'utf8');
    const at = src.indexOf('export async function readPdf(');
    expect(src.slice(at, src.indexOf('\n}\n', at))).toMatch(/shownPage\(page,/);
  });

  it('reads an HRMS report PDF with a turned (landscape) page row by row, as it is shown', async () => {
    // a page with /Rotate 90: pdf.js's view at scale 1 is [0, 1, 1, 0, 0, 0] and 612 high; text shown
    // upright on it is set at [0, 1, -1, 0, x, y] in the page's own places (shown x = y, shown top = 612 - x)
    const piece = (str: string, x: number, y: number) => ({ str, transform: [0, 1, -1, 0, x, y], width: 30, height: 10 });
    const items = [piece('m/z', 112, 50), piece('found', 112, 150), piece('137.0597', 132, 50), piece('137.0594', 132, 150)];
    const page = { rotate: 90, view: [0, 0, 612, 792], getViewport: () => ({ transform: [0, 1, 1, 0, 0, 0], height: 612, width: 792 }), getTextContent: async () => ({ items }), cleanup: () => {} };
    vi.resetModules();
    vi.doMock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
      GlobalWorkerOptions: { workerSrc: 'worker.js' },
      getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy: async () => {} }),
    }));
    try {
      const { pdfText } = await import('../src/render/pdf-page');
      const lines = (await pdfText(new Uint8Array(4))).split('\n').map((l) => l.trim().split(/\s+/));
      expect(lines).toEqual([['m/z', 'found'], ['137.0597', '137.0594']]);
    } finally {
      vi.doUnmock('pdfjs-dist/legacy/build/pdf.mjs');
    }
  });
});

describe('Manuscript Check', () => {
  it('leaves out an SI field deleted from the text but not yet pruned (on save)', () => {
    const t = { runs: [], paras: [], objects: { 5: { kind: 'si', what: 'label', key: 'gone', text: 'Table S1' } } } as unknown as DocText;
    const view = { targets: [], pages: new Map() } as unknown as SiView;
    expect(updateSiFields(t, view).missing).toEqual([]);
  });
});

describe('SI Warnings: texts that cite references', () => {
  it("reads an X-ray section's captions and General Information's figure captions", async () => {
    const p = {
      readFrontText: async (k: string) => (k === 'general' ? '!figure{f-1} \n' : ''),
      ownerFigures: async () => ({ 'f-1': { file: 'a.png', caption: 'See @cite{r-2}.' } }),
      sections: [
        { id: 'x1', type: 'xray', name: 'X-ray', folder: 'x1', items: [], data: { file: 's.cif', caption: 'Data from @cite{r-1}.', table_caption: 'After @cite{r-3}.' } },
        // (a table that is not shown: its caption is not printed, so it cites nothing)
        { id: 'x2', type: 'xray', name: 'X-ray 2', folder: 'x2', items: [], data: { file: 's.cif', table: false, table_caption: 'After @cite{r-4}.' } },
      ],
      anchored: new Map(),
      generalProcedures: () => [],
      // (a made-up structure for the tests: tests/crystal/test-acid.cif)
      folder: { readText: async (f: string) => (f.endsWith('.cif') ? readFileSync('tests/crystal/test-acid.cif', 'utf8') : null) },
    } as unknown as SiProject;
    const all = (await otherTexts(p)).map((t) => t.text).join('\n');
    expect(all).toContain('@cite{r-1}');
    expect(all).toContain('@cite{r-2}');
    expect(all).toContain('@cite{r-3}');
    expect(all).not.toContain('@cite{r-4}');
  });
});

describe('Live Preview editing', () => {
  it('typing after the literal asterisk of (1R*) in a compound name lands after it', () => {
    expect(applyToRaw('(1R*)-Sample__A', '(1R*)-Sample__A', 4, 4, ',2S', 'name')).toBe('(1R*,2S)-Sample__A');
  });

  it('edits a compound name as a name: only an italic asterisk is markup', () => {
    // (_, ^, }, \ and # print as they are and are typed as they are)
    expect(applyToRaw('Sample A', 'Sample A', 8, 8, '_x^2}\\#', 'name')).toBe('Sample A_x^2}\\#');
    // (deleting a literal __ or a stereo asterisk deletes it)
    expect(applyToRaw('Sample__A', 'Sample__A', 6, 8, '', 'name')).toBe('SampleA');
    expect(applyToRaw('(1R*)-Sample', '(1R*)-Sample', 3, 4, '', 'name')).toBe('(1R)-Sample');
    // (in a name with typed italics a typed asterisk is escaped, and emptied italics go)
    expect(applyToRaw('*tert*-butyl', 'tert-butyl', 10, 10, '*', 'name')).toBe('*tert*-butyl\\*');
    expect(applyToRaw('*tert*-butyl', 'tert-butyl', 0, 4, '', 'name')).toBe('-butyl');
    expect(applyToRaw('*tert*-butyl', 'tert-butyl', 0, 4, 'sec', 'name')).toBe('*sec*-butyl');
  });

  it('typing into an empty stretch of custom text puts the text in it, not before it', () => {
    const out = shiftSpans([{ src: 'c:a|name|text', start: 0, end: 5 }, { src: 'custom:1', start: 5, end: 5 }, { src: 'c:a|yield|percent', start: 5, end: 9 }] as never, 5, 5, 3, 'custom:1');
    expect(out[1]).toMatchObject({ start: 5, end: 8 });
  });
});

describe('NMR panel check', () => {
  it('reads headings with a space after the mass number ("1 H NMR", "13 C NMR")', () => {
    const lists = parsePeakLists('1 H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 2.10 (s, 3H). 13 C NMR (101 MHz) δ 170.1, 20.9.');
    expect(lists.map((l) => [l.nuc, l.peaks.length])).toEqual([['1H', 2], ['13C', 2]]);
    // (a tab or two spaces, and a decoupling note in braces, spaced too)
    const more = parsePeakLists('1\tH NMR (400 MHz) δ 7.26 (s, 1H). 13  C {1 H} NMR (101 MHz) δ 170.1, 20.9.');
    expect(more.map((l) => [l.nuc, l.peaks.length])).toEqual([['1H', 1], ['13C', 2]]);
  });
});

describe('Spectrum types', () => {
  it('Import SI names 1-D and 2-D experiments as the file-name guess does', () => {
    expect(typeFromText('1D NOESY')).toBe('1H');
    expect(typeFromText('2D NMR')).toBe('2D NMR');
    expect(typeFromText('HSQC')).toBe('2D NMR');
    // (the first nucleus named wins, and a lowercase 2d is a compound's number)
    expect(typeFromText('1H NMR of 3, with 2D NMR data in Figure S4')).toBe('1H');
    expect(typeFromText('2d NMR')).not.toBe('2D NMR');
  });
});

describe('Assistant changes to an SI project (live link)', () => {
  const src = readFileSync('src/ui/si-mode.ts', 'utf8');
  const at = src.indexOf('  async liveChange(');
  const body = src.slice(at, src.indexOf('\n  }\n', at));
  it('checks the tab, typing and open windows again after the last wait before writing', () => {
    const labels = body.indexOf('await computeLabels(');
    const write = body.indexOf('await planned.write()');
    const between = body.slice(labels, write);
    expect(between).toMatch(/if \(!front\(\)\)/);
    expect(between).toMatch(/this\.typingWhy\(\) \?\? windowBusy\?\.\(\)/);
  });
  it('reads the project back from its files after a write that failed, whether or not anything was written', () => {
    const notWrote = body.slice(body.indexOf('if (failed && !wrote) {'), body.indexOf('if (failed) {'));
    expect(notWrote).toMatch(/this\.readBack\(p\)/);
    expect(src.slice(src.indexOf('  private async readBack('), src.indexOf('  private queued<T>('))).toMatch(/await first\?\.\(\); await p\.reload\(\);/);
    const part = body.slice(body.indexOf('if (failed) {'));
    // (taken back and read back in one turn of the queue)
    const back = part.slice(part.indexOf('await this.readBack(p, async () => {'));
    expect(back.indexOf('j.takeBack(mine)')).toBeGreaterThan(0);
    expect(back.indexOf('j.takeBack(mine)')).toBeLessThan(back.indexOf('\n      });'));
    const r = src.indexOf('  private async readBack(');
    expect(src.slice(r, src.indexOf('\n  }\n', r))).toMatch(/p\.reload\(\)/);
  });
  it('a pasted spectrum is not saved into a compound read again meanwhile (Undo)', () => {
    const a = src.indexOf('private async pasteSpectrumNow(');
    const paste = src.slice(a, src.indexOf('\n  }\n', a));
    expect(paste.indexOf('const rev = p.revision;')).toBeGreaterThan(0);
    expect(paste.indexOf('p.revision !== rev')).toBeLessThan(paste.indexOf('await this.act('));
  });
  it('a pasted, named or drawn structure is not saved into a compound read again meanwhile (Undo)', () => {
    for (const name of ['private async pasteStructure(', 'private async structureFromName(', 'private editStructure(']) {
      const a = src.indexOf(name);
      const body = src.slice(a, src.indexOf('\n  }\n', a));
      expect(body.indexOf('const rev = p.revision;'), name).toBeGreaterThan(0);
      expect(body.indexOf('this.sameCompound(p, c, rev'), name).toBeGreaterThan(body.indexOf('const rev = p.revision;'));
      expect(body.indexOf('this.sameCompound(p, c, rev'), name).toBeLessThan(body.indexOf('this.putStructure(p, c,'));
    }
    // (the save of all three, in the project's queue, looks for the compound once more in its turn)
    const put = src.indexOf('private async putStructure('), save = src.slice(put, src.indexOf('\n  }\n', put));
    expect(save.indexOf('this.stillIn(p, c);')).toBeGreaterThan(save.indexOf('this.act('));
    expect(save.indexOf('p.setStructure(')).toBeGreaterThan(save.indexOf('this.stillIn(p, c);'));
    const a = src.indexOf('private sameCompound(');
    expect(src.slice(a, src.indexOf('\n  }\n', a))).toMatch(/p\.revision === rev && p\.compounds\.includes\(c\)/);
  });
});

// Findings from the outside review of PR #1139 (GPT 6.2 Sol High, GPT 6.2 Astra High, Gemini 4 Hydrogen High, GPT 6.1 Terra High)
describe('#1139 outside review: Import SI', () => {
  const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
  it('reads a hyphen or en dash touching the mp label as a separator, not a minus sign', () => {
    const mp = (t: string) => (I.parseCompound('1', 'aspirin', [para(t)]).values as Record<string, Record<string, string>>).mp?.value;
    expect(mp('mp–120–122 °C.')).toBe('120–122');
    expect(mp('mp-85 °C.')).toBe('85');
    for (const t of ['MP-85 °C', 'M.P.-85 °C', 'm.p-85 °C']) expect(I.parseMp(t).value, t).toBe('85');
    // (after a colon a dash is a sign)
    expect(I.parseMp('mp:-85 °C').value).toBe('−85');
    expect(I.parseMp('-85 °C').value).toBe('−85');
    // (a true minus sign touching the label is a sign)
    expect(mp('mp−20 °C.')).toBe('−20');
    // (a range signed at its other end is below zero at both: its first dash is a sign)
    expect(mp('mp-20 to -15 °C.')).toBe('−20–−15');
  });
  it('gives an EI result no radical cation when the ion is negative, and reads "EI-70 eV" as EI', () => {
    const adduct = (ion: string, f = 'C8H8O2') => (I.parseCompound('1', 'methyl benzoate', [para(`HRMS (${ion}) calcd for ${f} 136.0524, found 136.0520.`)]).values as Record<string, Record<string, string>>).hrms.adduct;
    expect(adduct('EI-70 eV')).toBe('[M]+•');
    expect(adduct('EI, 70 eV')).toBe('[M]+•');
    for (const ion of ['EI, negative ion', 'EI, NI']) expect(adduct(ion), ion).not.toBe('[M]+•');
    // (C6F6−•, the radical anion of hexafluorobenzene, printed with its charge: m/z 185.9910 = 6 × 12.000000 +
    // 6 × 18.998403 + 0.000549, from the AME2020 masses (Wang et al., Chin. Phys. C 2021, 45, 030003) and the electron's)
    for (const f of ['C6F6−', 'C6F6−•']) {
      const neg = (I.parseCompound('1', 'hexafluorobenzene', [para(`HRMS (EI) calcd for ${f} 185.9910, found 185.9907.`)]).values as Record<string, Record<string, string>>).hrms;
      expect(neg.adduct, f).toBe('[M]−•');
      expect(neg.formula, f).toBe('C6F6');
    }
  });
});

describe('#1139 outside review: HRMS report files', () => {
  const text = (r: string, t: string) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
  const calcSheet = (v: string) => `<worksheet><sheetData><row r="1">${text('A1', 'Calculated m/z')}</row><row r="2"><c r="A2"><v>${v}</v></c></row></sheetData></worksheet>`;
  // 137.0597 = [M+H]+ of methyl benzoate (as above); 151.0754 = [M+H]+ of methyl phenylacetate, C9H11O2+, from the same
  // AME2020 masses (9 × 12.000000 + 11 × 1.007825 + 2 × 15.994915 − 0.000549)
  it('keeps the calculated values of every sheet that holds only calculated values', async () => {
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(calcSheet('137.0597')), 'xl/worksheets/sheet2.xml': strToU8(calcSheet('151.0754')) });
    const d = await readReport(xlsx, 'calc.xlsx');
    expect(d.mz).toEqual([]);
    expect(d.calculated).toEqual(expect.arrayContaining([137.0597, 151.0754]));
  });
  it('keeps a found m/z the report marks as found even when it equals the calculated value', async () => {
    const found = `<worksheet><sheetData><row r="1">${text('A1', 'Found m/z:')}<c r="B1"><v>137.0597</v></c></row></sheetData></worksheet>`;
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(calcSheet('137.0597')), 'xl/worksheets/sheet2.xml': strToU8(found) });
    expect((await readReport(xlsx, 'calc.xlsx')).mz).toContain(137.0597);
  });
  it('still reads a Found line under a CSV table of calculated values only', () => {
    const d = readTableText('Ion,Calculated m/z\n[M+H]+,137.0597\n\nFound m/z: 137.0594\n');
    expect(d.mz).toContain(137.0594);
    expect(d.mz).not.toContain(137.0597);
  });
  it('reads text written upright on a page with a /Rotate as written, not turned into columns', () => {
    const page = { rotate: 90, view: [0, 0, 612, 792], getViewport: () => ({ transform: [0, 1, 1, 0, 0, 0], height: 612 }) };
    const items = [{ str: 'm/z', transform: [1, 0, 0, 1, 100, 200], width: 10 }, { str: '137.0594', transform: [1, 0, 0, 1, 140, 200], width: 30 }];
    const shown = shownPage(page, items);
    expect(shown.items.map((i) => i.transform)).toEqual(items.map((i) => i.transform));
    expect(shown.top).toBe(792);
  });
  it('still turns text written turned on a page with a /Rotate of 90° or 180°', () => {
    const page = (rotate: number, transform: number[], height: number) => ({ rotate, view: [0, 0, 612, 792], getViewport: () => ({ transform, height }) });
    // (90°: as in the test above; 180°: the view turns the page half round, and text written upside down reads upright)
    const ninety = shownPage(page(90, [0, 1, 1, 0, 0, 0], 612), [{ str: 'm/z', transform: [0, 1, -1, 0, 100, 200], width: 10 }]);
    expect(ninety.top).toBe(612);
    const half = shownPage(page(180, [-1, 0, 0, 1, 612, 0], 792), [{ str: 'm/z', transform: [-1, 0, 0, -1, 500, 600], width: 10 }]);
    expect(half.items[0].transform[0]).toBeGreaterThan(0);
  });
  it('raises the reader version, so manuscripts checked before the turned-page reading are read again', async () => {
    const { READER_VERSION } = await import('../src/si/ms-read');
    expect(READER_VERSION).toBeGreaterThanOrEqual(9);
  });
});

describe('#1139 outside review: SI Warnings', () => {
  const cif = readFileSync('tests/crystal/test-acid.cif', 'utf8');
  const project = (sections: unknown[], anchored: unknown[] = []) => ({
    readFrontText: async () => '', ownerFigures: async () => ({}), sections, generalProcedures: () => [],
    anchored: new Map([['c1', anchored]]),
    folder: { readText: async (f: string) => (f.endsWith('.cif') ? cif : null) },
  } as unknown as SiProject);
  it("reads the captions of an X-ray structure anchored under a compound", async () => {
    const p = project([], [{ id: 'x3', type: 'xray', name: 'X-ray 3', folder: 'x3', items: [], data: { file: 's.cif', anchored: true, caption: 'Data from @cite{r-5}.' } }]);
    expect((await otherTexts(p)).map((t) => t.text).join('\n')).toContain('@cite{r-5}');
  });
  it('reads no X-ray caption the compiled document leaves out (no CIF, or one that cannot be read)', async () => {
    const p = project([
      { id: 'x4', type: 'xray', name: 'X-ray 4', folder: 'x4', items: [], data: { file: '', caption: 'See @cite{r-6}.' } },
      { id: 'x5', type: 'xray', name: 'X-ray 5', folder: 'x5', items: [], data: { file: 's.txt', caption: 'See @cite{r-7}.' } },
    ]);
    const all = (await otherTexts(p)).map((t) => t.text).join('\n');
    expect(all).not.toContain('@cite{r-6}');
    expect(all).not.toContain('@cite{r-7}');
  });
});

describe('#1139 outside review: Live Preview editing', () => {
  it('keeps the stereo asterisk of (1R*) an asterisk when the character after it is deleted', () => {
    const out = applyToRaw('(1R*)-Sample', '(1R*)-Sample', 4, 5, '', 'name');
    expect(out.replace(/\\\*/g, '*')).toBe('(1R*-Sample');
    expect(out).not.toMatch(/(^|[^\\])\*/);
  });
  it('types into an emptied stretch of custom text, not into the field that ends where it is', async () => {
    const { editKind } = await import('../src/si/preview-edit');
    const spans = [{ src: 'c:a|name|text', start: 0, end: 5 }, { src: 'custom:1', start: 5, end: 5 }, { src: 'c:a|yield|percent', start: 5, end: 9 }];
    expect(editKind(spans as never, 5, 5, 'x', 'Name 91%')).toEqual({ kind: 'field', src: 'custom:1' });
  });
});

// Round 2 of the outside review of PR #1139 (GPT 6.2 Sol High, GPT 6.2 Astra High, Gemini 4 Hydrogen High, GPT 6.1 Terra High)
describe('#1139 outside review round 2: Import SI', () => {
  const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
  it('reads a dash after a space after mp, touching the number, as a separator', () => {
    const mp = (t: string) => (I.parseCompound('1', 'aspirin', [para(t)]).values as Record<string, Record<string, string>>).mp?.value;
    expect(mp('mp –120–122 °C.')).toBe('120–122');
  });
  it('reads a negative EI charge written as a superscript minus', () => {
    // (C6F6⁻•, m/z 185.9910 = 6 × 12.000000 + 6 × 18.998403 + 0.000549, from the AME2020 masses (Wang et al.,
    // Chin. Phys. C 2021, 45, 030003) and the electron's)
    const hrms = (t: string) => (I.parseCompound('1', 'hexafluorobenzene', [para(t)]).values as Record<string, Record<string, string>>).hrms;
    const neg = hrms('HRMS (EI) calcd for C6F6⁻ 185.9910, found 185.9907.');
    expect(neg.adduct).toBe('[M]−•');
    expect(neg.formula).toBe('C6F6');
    expect(hrms('HRMS (EI⁻) calcd for C6F6 185.9910, found 185.9907.').adduct).not.toBe('[M]+•');
  });
  it('names a 1D NOESY of another nucleus by its nucleus', () => {
    expect(typeFromText('19F 1D NOESY')).toBe('19F');
    expect(typeFromText('1D NOESY')).toBe('1H');
  });
});

describe('#1139 outside review round 2: HRMS report files', () => {
  const text = (r: string, t: string) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
  it('gives no found m/z for a text file of a calculated heading over one value', () => {
    expect(readTableText('Calculated m/z\n137.0597\n').mz).toEqual([]);
  });
  it('reads each Excel sheet on its own: a measured header with no rows says nothing of the next sheet', async () => {
    const measured = `<worksheet><sheetData><row r="1">${text('A1', 'Measured m/z')}${text('B1', 'Intensity')}</row></sheetData></worksheet>`;
    const calc = `<worksheet><sheetData><row r="1">${text('A1', 'Calculated m/z')}</row><row r="2"><c r="A2"><v>137.0597</v></c></row></sheetData></worksheet>`;
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(measured), 'xl/worksheets/sheet2.xml': strToU8(calc) });
    expect((await readReport(xlsx, 'calc.xlsx')).mz).not.toContain(137.0597);
  });
  it('says whether a page with a /Rotate was turned, and Import SI draws and measures it the same way', () => {
    const page = { rotate: 90, view: [0, 0, 612, 792], getViewport: () => ({ transform: [0, 1, 1, 0, 0, 0], height: 612 }) };
    expect(shownPage(page, [{ str: 'm/z', transform: [1, 0, 0, 1, 100, 200], width: 10 }]).turned).toBe(false);
    expect(shownPage(page, [{ str: 'm/z', transform: [0, 1, -1, 0, 100, 200], width: 10 }]).turned).toBe(true);
    const src = readFileSync('src/si/si-import-pdf.ts', 'utf8');
    const size = src.slice(src.indexOf('  async size('), src.indexOf('  async cut('));
    expect(size).toMatch(/await this\.turned\(n\)/);
    const cut = src.slice(src.indexOf('  async cut('));
    expect(cut.slice(0, cut.indexOf('getContext'))).toMatch(/const turned = await this\.turned\(n\);[\s\S]*rotation: 0/);
  });
});

describe('#1139 outside review round 2: SI Warnings and Live Preview', () => {
  // (its caption prints, under “Picture missing”: the maintainer's decision of 2026-12-21)
  it('a General Information figure whose picture is gone still cites what its caption does', async () => {
    const p = {
      readFrontText: async (k: string) => (k === 'general' ? '!figure{f-1} \n' : ''),
      ownerFigures: async () => ({ 'f-1': { file: '', caption: 'See @cite{r-8}.' } }),
      sections: [], anchored: new Map(), generalProcedures: () => [], folder: { readText: async () => null },
    } as unknown as SiProject;
    expect((await otherTexts(p)).map((t) => t.text).join('\n')).toContain('@cite{r-8}');
  });
  it('puts Bold and the other looks on part of a compound name in the side formatting, never as markup in the name', () => {
    const src = readFileSync('src/ui/si-preview.ts', 'utf8');
    expect(src).toMatch(/const inField = look !== 'unlink' && markupOf\(src\) === true && editableSrc\(src\)/);
  });
});

describe('#1139 Claude review of the round-2 fixes', () => {
  const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
  it('keeps a lone value after "mp –" below zero, and reads the separator only before a range', () => {
    const mp = (t: string) => (I.parseCompound('1', 'aspirin', [para(t)]).values as Record<string, Record<string, string>>).mp?.value;
    expect(mp('mp –20 °C.')).toBe('−20');
    expect(mp('mp –120–122 °C.')).toBe('120–122');
  });
  it('reads a superscript charge after a radical dot, C6F6•⁻', () => {
    // (m/z 185.9910 as above: Wang et al., Chin. Phys. C 2021, 45, 030003)
    const hrms = (I.parseCompound('1', 'hexafluorobenzene', [para('HRMS (EI) calcd for C6F6•⁻ 185.9910, found 185.9907.')]).values as Record<string, Record<string, string>>).hrms;
    expect(hrms.adduct).toBe('[M]−•');
  });
  it('names the nucleus of "400 MHz 19F 1D NOESY", not the M of MHz', () => {
    expect(typeFromText('400 MHz 19F 1D NOESY')).toBe('19F');
  });
  it('still offers the values of two lines of running text that name a calculated value', () => {
    // (137.0597 = [M+H]+ of methyl benzoate, as above; 137.0595 a found value)
    expect(readTableText('HRMS calcd for C8H9O2 137.0597\n[M+H]+ 137.0595\n').mz).toContain(137.0595);
  });
  it('draws a page with a /Rotate and no text read as it is shown, as before', () => {
    const page = { rotate: 90, view: [0, 0, 612, 792], getViewport: () => ({ transform: [0, 1, 1, 0, 0, 0], height: 612 }) };
    expect(shownPage(page, []).turned).toBe(true);
  });
});
