// @vitest-environment jsdom
// Medium findings from coordination batches #812 and #813 (SI Project).
import { describe, it, expect } from 'vitest';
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

  it('keeps a yield written as less than a value', () => {
    expect(I.parseYield('colorless oil (3 mg, <5%)')[0].percent).toBe('<5');
    expect(I.parseYield('colorless oil (3 mg, ≤5%)')[0].percent).toBe('≤5');
  });

  it('reads an EI result with no adduct printed as the radical cation, not [M+H]+', () => {
    const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
    const c = I.parseCompound('1', 'methyl benzoate', [para('HRMS (EI) calcd for C8H8O2 136.0524, found 136.0520.')]);
    expect((c.values as Record<string, Record<string, string>>).hrms.adduct).toBe('[M]+•');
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
  it('a table of calculated values only gives no found m/z (CSV and Excel alike)', async () => {
    const csv = readTableText('Ion,Calculated m/z\n[M+H]+,137.0603\n');
    expect(csv.mz).toEqual([]);
    expect(csv.calculated).toEqual([137.0603]);
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Calculated m/z</t></is></c></row><row r="2"><c r="A2"><v>137.0603</v></c></row></sheetData></worksheet>';
    const xlsx = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) });
    const d = await readReport(xlsx, 'calc.xlsx');
    expect(d.mz).toEqual([]);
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
      sections: [{ id: 'x1', type: 'xray', name: 'X-ray', folder: 'x1', items: [], data: { caption: 'Data from @cite{r-1}.' } }],
      generalProcedures: () => [],
      folder: { readText: async () => null },
    } as unknown as SiProject;
    const all = (await otherTexts(p)).map((t) => t.text).join('\n');
    expect(all).toContain('@cite{r-1}');
    expect(all).toContain('@cite{r-2}');
  });
});

describe('Live Preview editing', () => {
  it('typing after the literal asterisk of (1R*) in a compound name lands after it', () => {
    expect(applyToRaw('(1R*)-Sample__A', '(1R*)-Sample__A', 4, 4, ',2S', 'name')).toBe('(1R*,2S)-Sample__A');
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
  });
});

describe('Spectrum types', () => {
  it('Import SI names 1-D and 2-D experiments as the file-name guess does', () => {
    expect(typeFromText('1D NOESY')).toBe('1H');
    expect(typeFromText('2D NMR')).toBe('2D NMR');
    expect(typeFromText('HSQC')).toBe('2D NMR');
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
    expect(notWrote).toMatch(/p\.reload\(\)/);
    const part = body.slice(body.indexOf('if (failed) {'));
    expect(part.indexOf('p.reload()')).toBeGreaterThan(part.indexOf('} catch { back = false; }'));
  });
  it('a pasted spectrum is not saved into a compound read again meanwhile (Undo)', () => {
    const a = src.indexOf('private async pasteSpectrumNow(');
    const paste = src.slice(a, src.indexOf('\n  }\n', a));
    expect(paste.indexOf('const rev = p.revision;')).toBeGreaterThan(0);
    expect(paste.indexOf('p.revision !== rev')).toBeLessThan(paste.indexOf('await this.act('));
  });
});
