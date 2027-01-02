// @vitest-environment jsdom
//
// SI Project lows (batches 1470 and 1480): NMR yields told from isolated ones in a manuscript, an er
// beside an ee, NMR headings with dashes and lists of decoupled nuclei, formula messages, names with
// ** in the Live Preview, captions of pictures that can't be printed, a damaged reference list,
// simulated patterns in Excel reports, and the app shell's linked SI, AutoSave and accessibility check.
//
// (no source needed: the yields, ee, er, m/z and shifts below are made up, and only have to come back as they were written)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NMR_HEADING, nmrSentence } from '../src/si/blocks';
import { parsePeakLists } from '../src/chem/nmr/check';
import { parseMFormulaAndCharge } from '../src/si/chem';
import { namePlainWithPlaces, nameRuns } from '../src/si/chem-names';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { MemoryFolder } from '../src/si/folder';
import { formatNmr } from '../src/si/format';
import { planField, planNmr, type LiveSiContext } from '../src/si/live-si';
import { annotateText, headerField, parseValues, rowFields, sentenceRecords, tableRecords } from '../src/si/ms-parse';
import { wordTable } from '../src/si/ms-read';
import { chooseMatch, readXlsx } from '../src/si/ms-reports';
import { applyToRaw } from '../src/si/preview-edit';
import { addFormat, PREVIEW_FORMAT_FILE, previewFormatsJson, readPreviewFormats } from '../src/si/preview-format';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import { parseMarkup } from '../src/si/markup';
import { analyse, nucleusOf as importNucleus } from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { mergeRuns, newPara, type Para } from '../src/si/si-import-read';
import { typeFromText } from '../src/si/si-import-spectra';
import { captionSrc, sectionSrc } from '../src/si/source-map';
import { PathMap } from '../src/io/same-path';
import { WORD_ENDS, findIssues, typingFormats } from '../src/text/chemtext';
import { menuCommandModes, onlyForOtherModes } from '../src/ui/command-modes';

const read = (f: string): string => readFileSync(join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const main = read('src/main.ts');
/** The text of a top-level function (or object) of main.ts, from `start` to its closing brace. */
function body(start: string, end = '\n}\n'): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf(end, at) + end.length);
}
/** A part of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

describe('an NMR yield told from the isolated one', () => {
  it('in the usual column headers, whatever the nucleus and wherever the (%)', () => {
    for (const h of ['Yield (%) by NMR', 'Yield (%, NMR)', 'Yield (19F NMR)', 'Yield (¹H NMR)', 'Yield (%) (NMR)', 'Yield (1H-NMR)', 'Yield (%) determined by ¹H NMR', 'Yield [%] (GC)', 'Yield of 3a (%) (NMR)', 'Yield in % (NMR)', 'Yield (31P{1H} NMR)', 'NMR yield (%)', 'GC-MS yield', 'Yield (GC, %)', 'Yield by NMR (%)',
      'Yields (%) by NMR', 'Yield (%)b by NMR', 'Yield [%]b (GC)', 'Yield (%) - NMR', 'Yield (%) – 1H NMR', 'Yield, % (GC)', 'Yield of product 3a (%) by NMR', 'Yield (%) of 3 by GC',
      'Yield (%) by HPLC', 'Yield (%) by NMR, ee (%)', 'Yield (%) (HPLC) / ee (%)', 'Yield (NMR) (ee)', 'Yield (%) (1H NMR, CH2Br2)',
      'Yield (%) by NMR (dr)', 'Yield (%) by NMR (rr)', 'Yield (%) by NMR (conv.)', 'Yield (%) by GC (ee)', 'Yield (NMR) (dr)', 'Yield of 3a/4a (%) (NMR)']) {
      expect(headerField(h), h).toBe('yield_nmr');
    }
    for (const h of ['Yield (%)', 'Isolated yield (%)', 'Yield (%) / ee (HPLC)', 'Yield (%), HPLC ee (%)', 'Yield (%) HPLC purity', 'Yield of 3a (%)']) expect(headerField(h), h).toBe('yield');
  });
  it('and not when the method is another value’s', () => {
    for (const h of ['Yield (%), HPLC % ee', 'Yield (%), HPLC-determined ee', 'Yield (%) by HPLC (ee)', 'Yield (%), HPLC: ee (%)', 'Yield (%) (HPLC) ee', 'Yield (%), LC-MS purity', 'Yield (%) (HPLC-MS purity)', 'Yield (%), GC-MS conversion', 'Yield (%), GC/MS ratio', 'Yield (%), GC selectivity', 'Yield (%) HPLC tR (min)', 'Yield (%) after HPLC', 'Yield (%) (isolated by HPLC)', 'Yield (%) (NMR dr)', 'Yield (%), NMR ratio', 'Yield of 3a/ee (HPLC)', 'Isolated yield (%) by HPLC']) expect(headerField(h), h).toBe('yield');
    // (one yield, of a product purified by HPLC)
    expect(rowFields({ 'Isolated yield (%) by HPLC': '(40)' }).yield).toBe('40');
  });
  it('so a table of them gives no isolated yield to compare', () => {
    const t = wordTable([['Entry', 'Product', 'Yield (%) by NMR'], ['1', '2a', '85']])!;
    const [rec] = tableRecords(t);
    expect([rec.yield, rec.yield_nmr]).toEqual([undefined, '85']);
  });
  it('under a header naming both, each number is kept as what it is', () => {
    for (const h of ['Isolated yield (NMR yield) (%)', 'Yield (%) (NMR yield)', 'Isolated yield (%) (NMR)', 'Isolated (NMR) yield (%)']) {
      expect(headerField(h), h).toBe('yield');
      const f = rowFields({ Product: '2a', [h]: '85 (90)' });
      expect([f.yield, f.yield_nmr], h).toEqual(['85', '90']);
    }
    for (const h of ['NMR yield (isolated yield) (%)', 'NMR (isolated) yield (%)', 'Yield by NMR (%) (isolated)']) {
      const f = rowFields({ Product: '2a', [h]: '90 (85)' });
      expect([f.yield, f.yield_nmr], h).toEqual(['85', '90']);
    }
    // (not isolated: no isolated yield)
    const t = wordTable([['Entry', 'Product', 'Isolated yield (NMR yield)'], ['1', '2a', '– (40)']])!;
    const [rec] = tableRecords(t);
    expect([rec.yield, rec.yield_nmr]).toEqual([undefined, '40']);
    // (one number alone, and a bracket under a header that names one yield, as before)
    expect(rowFields({ 'Isolated yield (NMR yield)': '85' }).yield_nmr).toBeUndefined();
    expect(rowFields({ 'Yield (%)': '85 (90)' }).yield_nmr).toBeUndefined();
  });
  it('and only a number alone beside the first is the second yield', () => {
    const both = (cell: string): unknown[] => { const f = rowFields({ 'Isolated yield (NMR yield)': cell }); return [f.yield, f.yield_nmr]; };
    for (const c of ['85 (99% ee)', '85 (1.2 g)', '85 (2 steps)', '85 (5:1)', '85 (dr 10:1)', '85 (1 g scale)', '85/94% ee']) expect(both(c), c).toEqual(['85', undefined]);
    for (const c of ['85 (90)', '85 (90%)', '85 (90)a', '85 [90]', '85/90', '(90) 85']) expect(both(c), c).toEqual(['85', '90']);
    expect(both('85 (quant.)')).toEqual(['85', 'quant.']);
  });
  it('in a label or a sentence: "85% yield by NMR", "64% (19F NMR)"', () => {
    for (const t of ['3a was obtained in 85% yield by NMR.', '3a was obtained in 85% yield (19F NMR).', '3a, 85% (19F NMR)', '3a, 85% (¹H NMR yield)', '3a formed in 85% yield as determined by 1H NMR.']) {
      const v = parseValues(t);
      expect([v.yield, v.yield_nmr], t).toEqual([undefined, '85']);
    }
    expect(parseValues('3a was obtained in 85% yield, 94% ee by HPLC.').yield).toBe('85');
    expect(parseValues('3a was isolated in 85% yield by HPLC.').yield).toBe('85');
    expect(parseValues('3a, NMR yield: 85%').yield_nmr).toBe('85');
  });
  it('an "NMR yield of" a number, whole and with its sign', () => {
    const of: [string, string][] = [['NMR yield of 85%', '85'], ['an NMR yield of 92%', '92'], ['GC yield of 100%', '100'], ['NMR yield of >95%', '>95'], ['NMR yield of 85.5%', '85.5'], ['NMR yield of 85 %', '85'], ['NMR yield of ~85%', '85'], ['NMR yield of ca. 85%', '85'],
      ['NMR yield of 3a: 85%', '85'], ['NMR yield of 3a was 85%', '85'], ['NMR yield for 3a = 85%', '85'], ['1H NMR yield of 3a of 7%', '7'], ['HPLC yield: 64%', '64'], ['>95% yield by NMR', '>95']];
    for (const [t, v] of of) for (const said of [t, `Ketone 3a formed under these conditions after two hours with ${t}.`]) {
      const got = parseValues(said);
      expect([got.yield, got.yield_nmr], said).toEqual([undefined, v]);
    }
  });
  it('a yield by NMR or GC with another value after it, or something isolated before it', () => {
    for (const t of ['3a was obtained in 85% yield, determined by 19F NMR, with >99% conversion.', '3a was obtained in 85% yield, determined by 1H NMR, with 5:1 dr.', '3a formed in 85% yield, as determined by NMR, along with 10% of the isomer.', '3a formed in 85% yield by GC with 99% conversion.', 'Isolated aldehyde 2a gave ketone 3a in 85% yield by 1H NMR.', 'The isolated alcohol was converted into 3a in 85% yield by NMR.']) {
      const v = parseValues(t);
      expect([v.yield, v.yield_nmr], t).toEqual([undefined, '85']);
    }
    // (a purity beside it is no isolated yield)
    for (const t of ['3a, 85% yield by NMR, 98% purity', '3a, 85% yield (1H NMR), 98% HPLC purity']) expect([parseValues(t).yield, parseValues(t).yield_nmr], t).toEqual([undefined, '85']);
    expect(parseValues('3a, 85%, dr 10:1').yield).toBe('85');
    for (const t of ['3a was isolated as a white solid in 85% yield (HPLC).', '3a was isolated by filtration, which gave a solid in 85% yield (HPLC).', '3a was obtained in 85% yield, by NMR 95% purity.', '3a was obtained in 85% yield, determined by 1H NMR, with 95% purity.', '3a was obtained in 85% yield, determined by HPLC, with 94% ee.', '3a was obtained in 85% yield, determined by HPLC to be 94% ee.']) {
      const v = parseValues(t);
      expect([v.yield, v.yield_nmr], t).toEqual(['85', undefined]);
    }
  });
  it('many of them in one long paragraph are read without counting its words each time', () => {
    const split = vi.spyOn(String.prototype, 'split');
    let whole = 0;
    try {
      const t = 'gave 85% (GC) and '.repeat(200);
      parseValues(t);
      whole = split.mock.contexts.filter((c) => String(c).length > 3000).length;
    } finally { split.mockRestore(); }
    expect(whole).toBeLessThan(5);
  });
  it('a method after the yield that measured something else, or purified it, leaves the yield as it is', () => {
    for (const t of ['3a was isolated in 85% yield, determined by HPLC to be 94% ee.', '3a was obtained in 85% yield, as determined by HPLC analysis, with 94% ee.', '3a was obtained in 85% yield, measured by HPLC ee of 94%.', '3a was obtained in 85% yield, by NMR analysis as a single diastereomer.', '3a was isolated in 85% yield (HPLC).', '3a was obtained in 85% yield, by GC the conversion was 99%.']) {
      const v = parseValues(t);
      expect([v.yield, v.yield_nmr], t).toEqual(['85', undefined]);
    }
    for (const t of ['3a was obtained in 85% yield by 1H NMR with 5:1 dr.', '3a was obtained in 85% yield by NMR and 94% ee by HPLC.', '3a was obtained in 85% yield (determined by 1H NMR using mesitylene as standard).']) {
      const v = parseValues(t);
      expect([v.yield, v.yield_nmr], t).toEqual([undefined, '85']);
    }
  });
  it('an ee or a purity given with its method in a sentence is no yield', () => {
    expect(sentenceRecords('The ee of 3a was determined to be 94% (HPLC).')).toEqual([]);
    expect(sentenceRecords('The purity of 3a was 98% (HPLC).')).toEqual([]);
    const [both] = sentenceRecords('Compound 3a was obtained in 85% yield and its ee was 94% (HPLC).');
    expect([both.yield, both.yield_nmr]).toEqual(['85', undefined]);
    const [said] = sentenceRecords('The yield of 3a was 64% (NMR).');
    expect(said.yield_nmr).toBe('64');
    const [after] = sentenceRecords('Ketone 3a formed in 64% (GC) yield.');
    expect(after.yield_nmr).toBe('64');
  });
  it('nor one named after it, or beside a yield, or in a label', () => {
    for (const t of ['3a was obtained in 85% yield and 94% (HPLC) ee.', '3a was obtained in 85% yield with 99% (HPLC) purity.', '3a was obtained in 85% yield and 94% (HPLC) enantiopurity.', '3a was obtained in 85% yield and in 94% (GC) purity.', '3a was obtained in 85% yield, 94% (HPLC).']) {
      const [r] = sentenceRecords(t);
      expect([r.yield, r.yield_nmr], t).toEqual(['85', undefined]);
    }
    const label = annotateText('3a: the ee was 94% (HPLC)');
    expect([label.yield, label.yield_nmr]).toEqual([undefined, undefined]);
    expect(annotateText('3a, 85% (HPLC)').yield_nmr).toBe('85');
  });
  it('but a yield that nothing says is something else is one', () => {
    expect(sentenceRecords('3a was formed in 64% (NMR).')[0].yield_nmr).toBe('64');
    const [r] = sentenceRecords('3a was formed in 72% (NMR) and isolated in 65% yield.');
    expect([r.yield, r.yield_nmr]).toEqual(['65', '72']);
  });
});

describe('an er with something beside it in an "ee / er" column', () => {
  const er = (cell: string, h = 'ee / er'): unknown[] => { const f = rowFields({ [h]: cell }); return [f.ee, f.er]; };
  it('is kept', () => {
    expect(er('97:3 (S)')).toEqual([undefined, '97:3']);
    expect(er('94, 97:3')).toEqual(['94', '97:3']);
    expect(er('94 (97:3)', 'ee (%) (e.r.)')).toEqual(['94', '97:3']);
  });
  it('is never a ratio labeled dr, one under a header that names a dr, or one under a plain ee header', () => {
    expect(er('92 (dr 10:1)')).toEqual(['92', undefined]);
    expect(er('92 (10:1)', 'ee / er (dr)')).toEqual(['92', undefined]);
    expect(er('92 (10:1)', 'ee (%)')).toEqual(['92', undefined]);
  });
  it('nor one of another name, or that can be no er', () => {
    for (const c of ['96 (3:1 E/Z)', '96 (E/Z 3:1)', '96 (97:3 E/Z)', '96 (rr 10:1)', '96 (b:l 10:1)', '96 (B:L 10:1)', '96 (syn/anti 97:3)', '96 (20:1)', '96 (>20:1)', '96 (97:3:1)']) expect(er(c), c).toEqual(['96', undefined]);
    expect(er('97:3:1')).toEqual([undefined, undefined]);
    expect(er('98 (>99:1)')).toEqual(['98', '>99:1']);
    expect(er('97:3 (R:S)')).toEqual([undefined, '97:3']);
  });
});

describe('a count of 0 in a formula with groups', () => {
  const message = (f: string): string => { try { parseMFormulaAndCharge(f); return ''; } catch (e) { return (e as Error).message; } };
  it('is told with the whole formula and no word of a charge', () => {
    expect(message('(CH3)2C0O')).toBe('“(CH3)2C0O” has the count 0 for C: leave the element out, or type how many there are.');
    expect(message('[(CH3)2C0O]+')).not.toMatch(/charge/i);
  });
  it('as an element that isn’t one is', () => {
    expect(message('(CH3)2Zz')).toBe('Unknown element “Zz” in “(CH3)2Zz”.');
  });
});

describe('a name with ** typed to turn automatic italics off, changed in the Live Preview', () => {
  const type = (raw: string, a: number, b: number, typed: string): string => applyToRaw(raw, namePlainWithPlaces(raw).plain, a, b, typed, 'name')!;
  it('keeps its **', () => {
    expect(type('**tert-butylbenzene', 0, 1, 's')).toBe('**sert-butylbenzene');
    const out = type('**N-methylaniline', 0, 0, '4-');
    expect(namePlainWithPlaces(out).plain).toBe('4-N-methylaniline');
    expect(nameRuns(out).some((r) => r.italic)).toBe(false);
    // (at the end of a name too)
    expect(type('N-methylaniline**', 14, 15, '').endsWith('**')).toBe(true);
  });
  it('still loses italics the change emptied, and is empty once all of it is taken out', () => {
    expect(type('*tert*-butylbenzene', 0, 4, '')).toBe('-butylbenzene');
    expect(type('*a**b*-c', 0, 2, '')).toBe('-c');
    expect(type('**tert', 0, 4, '')).toBe('');
  });
});

describe('NMR headings with a dash or a list of decoupled nuclei', () => {
  const raised = (text: string): string[] => nmrSentence({ nucleus: '1H', text }, { helpers: true }).filter((r) => r.valign === 'super').map((r) => r.text);
  it('print their mass numbers raised', () => {
    for (const h of ['1H-NMR', '1H–NMR', '1H NMR']) expect(raised(`${h} (400 MHz, CDCl3) δ 7.26 (s, 1H)`), h).toEqual(['1']);
    expect(raised('13C{1H, 19F} NMR (101 MHz, CDCl3) δ 77.2')).toEqual(['13', '1', '19']);
    expect(raised('13C {1H} NMR (101 MHz, CDCl3) δ 77.2')).toEqual(['13', '1']);
  });
  it('are checked and formatted so in a document too, with integrations left alone', () => {
    const plain = () => ({ pos: 'base' as const, italic: false });
    const found = (t: string): string[] => findIssues(t, plain).filter((i) => i.kind === 'nucleus').map((i) => t.slice(i.start, i.end));
    expect(found('1H–NMR of 13C{1H, 19F} NMR')).toEqual(['1H', '13C', '1H', '19F']);
    expect(found('7.26 (m, 2H, 3H), 1.2 (s, 3H)')).toEqual([]);
    const typed = (t: string): number[] => typingFormats(t, t.length, plain).filter((e) => e.pos === 'sup').map((e) => e.start);
    expect(typed('1H–NMR')).toEqual([0]);
    // (the 13C of this word went up as the word before the space was typed)
    expect(typed('13C{1H, 19F}')).toEqual([4, 8, 9]);
  });
  it('and one with a space before its braces goes up as it is typed, key by key', () => {
    const typedAll = (t: string): number[] => {
      const up = new Set<number>();
      const look = (i: number) => ({ pos: up.has(i) ? 'sup' as const : 'base' as const, italic: false });
      for (let i = 0; i < t.length; i++) if (WORD_ENDS.includes(t[i])) for (const e of typingFormats(t.slice(0, i + 1), i, look)) if (e.pos === 'sup') up.add(e.start);
      return [...up].sort((a, b) => a - b);
    };
    expect(typedAll('13C {1H} NMR (')).toEqual([0, 1, 5]);
    expect(typedAll('13C {1H, 19F} NMR (')).toEqual([0, 1, 5, 9, 10]);
    expect(typedAll('1H–NMR (')).toEqual([0]);
    expect(typedAll('7.26 (s, 3H {OMe}), 2H - NMR tube ')).toEqual([]);
  });
  it('an integration beside other braces, and a dash between words, are left alone in both', () => {
    const plain = () => ({ pos: 'base' as const, italic: false });
    for (const t of ['7.26 (s, 3H {OMe})', 'integrates to 2H {see SI}', '2H - NMR tube', '2H – NMR tube', '(m, 2H), 1.2 (s, 3H)']) {
      expect(findIssues(t, plain).filter((i) => i.kind === 'nucleus'), t).toEqual([]);
      expect(raised(`1H NMR δ ${t}`), t).toEqual(['1']);
    }
    expect(findIssues('C6H5{2H, 3C}', plain).filter((i) => i.kind === 'nucleus').map((i) => i.start)).not.toContain(5);
    // (the 13 raised already, so a run of its own)
    const runs = formatNmr([{ text: '13', valign: 'super' } as Parameters<typeof formatNmr>[0][number], { text: 'C{1H, 19F} NMR' } as Parameters<typeof formatNmr>[0][number]]);
    expect(runs.filter((r) => r.valign === 'super').map((r) => r.text)).toEqual(['13', '1', '19']);
  });
  it('are read by Check NMR Data, each list as its own', () => {
    // (no source needed: made-up shifts, read back as written)
    for (const [h, c] of [['1H-NMR', '13C-NMR'], ['1H–NMR', '13C{1H}–NMR'], ['1H—NMR', '13C {1H, 19F} NMR'], ['1H NMR', '13C{1H, 19F}-NMR']]) {
      const got = parsePeakLists(`${h} (400 MHz, CDCl3) δ 7.26 (s, 1H), 1.20 (t, 3H). ${c} (101 MHz, CDCl3) δ 77.2, 30.1. 19F–NMR (376 MHz) δ −62.5.`);
      expect(got.map((l) => l.peaks.map((p) => p.value)), `${h} ${c}`).toEqual([[7.26, 1.2], [77.2, 30.1]]);
    }
  });
  it('are recognized by Import SI', () => {
    for (const [h, n] of [['13C{1H, 19F} NMR', '13C'], ['13C{H} NMR', '13C'], ['1H–NMR', '1H'], ['¹³C{¹H,¹⁹F}-NMR', '13C'], ['19F NMR', '19F']]) {
      expect(importNucleus(`${h} (101 MHz, CDCl3) δ 77.2.`), h).toBe(n);
      expect(typeFromText(`${h} (101 MHz, CDCl3)`), h).toBe(n);
    }
    // (a dash between words after a compound's number is no heading; an em dash in one is)
    for (const t of ['Compound 3B – NMR data match those reported.', 'Prepared from 2B – NMR data below.', 'Compound 3B — NMR data']) { expect(importNucleus(t), t).toBe(''); expect(typeFromText(t), t).toBe(''); }
    for (const t of ['1H – NMR (400 MHz, CDCl3)', '1H—NMR (400 MHz, CDCl3)', '1H — NMR (400 MHz, CDCl3)']) { expect(importNucleus(t), t).toBe('1H'); expect(typeFromText(t), t).toBe('1H'); }
    const para = (markup: string): Para => newPara(mergeRuns(parseMarkup(markup)[0].runs));
    const plan = analyse([para('**1-Bromo-4-fluorobenzene (2a).** Colorless oil (87.5 mg, 50%). ^{1}H–NMR (400 MHz, CDCl_{3}) δ 7.40 (m, 2H), 6.90 (m, 2H). ^{13}C{^{1}H, ^{19}F} NMR (101 MHz, CDCl_{3}) δ 162.0, 133.0, 117.2, 116.6.')]);
    expect((plan.compounds[0].values.nmr as Json[]).map((r) => r.nucleus)).toEqual(['1H', '13C']);
  });
});

describe('a long run of spaces in the braces of an NMR heading', () => {
  it('is read in about the time of its length', () => {
    const steps = (read: (t: string) => unknown, n: number): number => { const t = `1H{${' '.repeat(n)}`, from = performance.now(); for (let i = 0; i < 3; i++) read(t); return performance.now() - from; };
    // (each step tried once took 130 ms for 20,000 spaces when tried from each space; 100,000 would take over 3 s)
    for (const read of [importNucleus, typeFromText, (t: string) => NMR_HEADING.test(t)]) expect(steps(read, 100_000)).toBeLessThan(1500);
  });
});

describe('the list of NMR reports set back by an assistant', () => {
  async function made(): Promise<{ p: SiProject; ctx: LiveSiContext; id: string; reports: () => Json[] }> {
    const p = await SiProject.create(new MemoryFolder('Example SI'), 'Example SI');
    const s = await p.addSection('data', 'Synthesis');
    await p.setIdTable(s.id, ['2a']);
    const c = await p.addCompound(s.id, undefined, 'phenyllithium');
    await p.setValue(c, 'nmr', [
      { id: 'r-00000001', nucleus: '1H', label: '', text: '1H NMR (400 MHz, THF) δ 7.90 (d, 2H).' },
      { id: 'r-00000002', nucleus: '7Li', label: '', text: '7Li NMR (155 MHz, THF) δ 1.20.' },
    ]);
    return { p, ctx: { p, ids: p.idReport() }, id: c.id, reports: () => valuesOf(c).nmr as Json[] };
  }
  const asRead = (rs: Json[]): Json[] => rs.map((r) => ({ nucleus: r.nucleus, text: r.text }));
  it('is taken with a report of a nucleus Chemweave doesn’t list, when that report is there already', async () => {
    const m = await made();
    const list = asRead(m.reports());
    expect(planField(m.ctx, { compound: m.id, field: 'nmr', value: list }).write).toBeNull();
    const plan = planField(m.ctx, { compound: m.id, field: 'nmr', value: [...list, { nucleus: '13C', text: '13C NMR (101 MHz, THF) δ 186.0.' }] });
    await plan.write!();
    expect(m.reports().map((r) => [r.id, r.nucleus]).slice(0, 2)).toEqual([['r-00000001', '1H'], ['r-00000002', '7Li']]);
    expect(m.reports()).toHaveLength(3);
  });
  it('also with the nucleus in other capitals, and sent again as one report', async () => {
    const m = await made();
    const list = asRead(m.reports());
    expect(planField(m.ctx, { compound: m.id, field: 'nmr', value: [list[0], { ...list[1], nucleus: '7li' }] }).write).toBeNull();
    for (const nucleus of ['7Li', '7li']) expect(planNmr(m.ctx, { compound: m.id, nucleus, text: list[1].text }).write).toBeNull();
    expect(planNmr(m.ctx, { reports: list.map((r) => ({ ...r, compound: '2a' })) }).write).toBeNull();
    // (a label given for it is set on it)
    await planNmr(m.ctx, { compound: m.id, nucleus: '7Li', text: list[1].text, label: 'in THF' }).write!();
    expect(m.reports().map((r) => [r.nucleus, r.label])).toEqual([['1H', ''], ['7Li', 'in THF']]);
  });
  it('is still refused with a new or changed one, or one given twice', async () => {
    const m = await made();
    const list = asRead(m.reports());
    expect(() => planField(m.ctx, { compound: m.id, field: 'nmr', value: [list[0], { nucleus: '7Li', text: '7Li NMR (155 MHz, THF) δ 1.30.' }] })).toThrow(/7Li/);
    expect(() => planField(m.ctx, { compound: m.id, field: 'nmr', value: [...list, list[1]] })).toThrow(/7Li/);
    expect(() => planNmr(m.ctx, { compound: m.id, nucleus: '7Li', text: '7Li NMR δ 1.30.' })).toThrow(/7Li/);
  });
});

describe('an older figure caption moved while its picture can’t be printed', () => {
  const host: CompileHost = { contentsOf: () => null, sizeOf: () => null, facts: async (mols) => mols.map(() => null) };
  it.each(['a TIFF', 'a missing file', 'no file'])('keeps its formatting (%s)', async (what) => {
    const p = await SiProject.create(new MemoryFolder(), 'Example project');
    const s = await p.addSection('text', 'Example section');
    const file = await p.addSectionPicture(s, 'example.tif', new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0]));
    s.data.figures = { 'f-example': { file: what === 'a TIFF' ? file : what === 'no file' ? '' : 'gone.png' } };
    await p.saveSection(s);
    await p.writeSectionText(s, 'Before.\n!figure{f-example} Figure notes');
    // (made while the picture printed: the caption stood after the text)
    const printed = 'Before.\nFigure notes', at = printed.indexOf('Figure');
    await p.folder.writeText(PREVIEW_FORMAT_FILE, previewFormatsJson(addFormat([], sectionSrc(s.id), printed, at, at + 6, { color: '#0055aa' })));
    expect(await p.liftSectionCaptions(s)).toBe(true);
    expect((await readPreviewFormats(p.folder)).map((f) => f.src)).toEqual([captionSrc(s.id, 'figure', 'f-example')]);
    // (and it prints under “Picture missing”, looks and all: the maintainer's decision of 2026-12-21)
    const got = await compileSi(p, host, { kind: 'section', id: s.id });
    expect(got.targets).toMatchObject([{ kind: 'figure' }]);
    expect(got.doc.runs.filter((r) => r.color === '#0055aa').map((r) => r.text).join('')).toBe('Figure');
  });
});

describe('references.json with an entry that isn’t a reference', () => {
  const held = '[null, {"id": "r-1", "title": "A reference"}]';
  async function damaged(): Promise<{ p: SiProject; f: MemoryFolder }> {
    const f = new MemoryFolder('P');
    await SiProject.create(f, 'P');
    f.files.set('references.json', new TextEncoder().encode(held));
    return { p: await SiProject.open(f), f };
  }
  it('says so, and not that the list is shown empty', async () => {
    const { p } = await damaged();
    expect(p.references).toHaveLength(1);
    const said = p.warnings.filter((w) => w.includes('references.json'));
    expect(said).toHaveLength(1);
    expect(said[0]).not.toMatch(/empty|not a list/);
    expect(said[0]).toMatch(/not saved over/);
  });
  it('doesn’t stop Import SI: the rest is imported, and the references left out are said', async () => {
    const { p, f } = await damaged();
    const para = (markup: string): Para => newPara(mergeRuns(parseMarkup(markup)[0].runs));
    const plan = analyse([para('**1-Methoxy-4-methylbenzene (5a).** Colorless oil (49.5 mg, 81%). Rf = 0.55 (10% EtOAc/hexanes).')]);
    plan.references = [{ number: '1', keep: true, ref: { type: 'article', title: 'New' } }] as unknown as typeof plan.references;
    const got = await applyPlan(p, plan, 'si.docx');
    expect(got.created).toHaveLength(1);
    expect([got.references, got.references_known]).toEqual([0, 0]);
    expect(got.notes.join(' ')).toMatch(/reference was not imported.*references\.json has an entry/);
    expect(new TextDecoder().decode(f.files.get('references.json'))).toBe(held);
  });
  it('and still cites the one the list has already, by its DOI', async () => {
    const f = new MemoryFolder('P');
    await SiProject.create(f, 'P');
    f.files.set('references.json', new TextEncoder().encode('[null, {"id": "r-1", "title": "A reference", "doi": "10.1000/Example"}]'));
    const p = await SiProject.open(f);
    const para = (markup: string): Para => newPara(mergeRuns(parseMarkup(markup)[0].runs));
    const plan = analyse([para('**1-Methoxy-4-methylbenzene (5a).** Colorless oil (49.5 mg, 81%). Rf = 0.55 (10% EtOAc/hexanes).')]);
    plan.references = [{ number: '1', keep: true, ref: { type: 'article', title: 'A reference', doi: '10.1000/example' } }, { number: '2', keep: true, ref: { type: 'article', title: 'New' } }] as unknown as typeof plan.references;
    const got = await applyPlan(p, plan, 'si.docx');
    expect([got.references, got.references_known]).toEqual([0, 1]);
    expect(got.notes.join(' ')).toMatch(/One reference was not imported/);
  });
});

describe('an Excel report with a simulated pattern on another sheet', () => {
  /** A workbook of text and number cells (built here). */
  function workbook(sheets: [string, (string | number)[][]][]): Uint8Array {
    const cell = (v: string | number, r: number, c: number): string => { const at = `${'ABCD'[c]}${r + 1}`; return typeof v === 'number' ? `<c r="${at}"><v>${v}</v></c>` : `<c r="${at}" t="inlineStr"><is><t>${v}</t></is></c>`; };
    const files: Record<string, Uint8Array> = {
      'xl/workbook.xml': strToU8(`<workbook xmlns:r="r"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 7}"/>`).join('')}</sheets></workbook>`),
      'xl/_rels/workbook.xml.rels': strToU8(`<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 7}" Type="worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`),
    };
    sheets.forEach(([, rows], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`<worksheet><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`); });
    return zipSync(files);
  }
  const observed: (string | number)[][] = [['m/z', 'Intensity'], [188.1074, 1000], [189.1108, 120]];
  const simulated: (string | number)[][] = [['m/z', 'Intensity'], [188.107, 100], [189.1104, 12]];
  const found = (b: Uint8Array): number | undefined => chooseMatch([readXlsx(b)], [{ mz: 188.107, mono: true } as Parameters<typeof chooseMatch>[1][number]], 10)?.mz;
  // (no source needed: made-up peak lists, the m/z only have to come back as they were written)
  it('gives the observed peak, the pattern told by the sheet’s name', () => {
    for (const n of ['Simulated', 'Theoretical pattern', 'Calcd', 'Calibration', 'Lock mass']) {
      expect(found(workbook([['Peaks', observed], [n, simulated]])), n).toBe(188.1074);
      expect(found(workbook([[n, simulated], ['Peaks', observed]])), n).toBe(188.1074);
    }
  });
  it('or by its title', () => {
    expect(found(workbook([['Sheet1', observed], ['Sheet2', [['Simulated isotope pattern'], ...simulated]]]))).toBe(188.1074);
  });
  it('whatever the name or title is called, and with the observed peaks on a sheet with no header', () => {
    const list: (string | number)[][] = [[188.1074, 1000], [189.1108, 120], [190.1141, 9]];
    for (const n of ['Simulated', 'Calculated_pattern', 'Simulated1', 'Sample 3a simulated', 'Simulated (not measured)']) for (const other of [observed, list]) {
      expect(found(workbook([[n, simulated], ['Data', other]])), n).toBe(188.1074);
    }
    for (const t of ['Isotope pattern (simulated)', 'Simulated: C12H14NO']) expect(found(workbook([['Sheet1', observed], ['Sheet2', [[t], ...simulated]]])), t).toBe(188.1074);
    for (const n of ['calc_3a', 'Sim', 'theo', 'Predicted', 'Isotope pattern']) expect(found(workbook([[n, simulated], ['Data', observed]])), n).toBe(188.1074);
    // (a simulated m/z is never the found one beside a sheet of peaks, though none of those is near)
    expect(found(workbook([['Simulated', simulated], ['Data', [['m/z'], [205.1339]]]]))).toBeUndefined();
  });
  it('and leaves no observed value out for a word in a sheet’s name or title', () => {
    // (no source needed: made-up peak lists. 188.1089 is 10.1 ppm from 188.1070: outside the 10 ppm)
    const near: (string | number)[][] = [['m/z', 'Intensity'], [188.1072, 1000]], far: (string | number)[][] = [['m/z', 'Intensity'], [188.1089, 900]];
    for (const n of ['Calibrated', 'Calibrated peaks', 'Recalibrated spectrum', 'Lock mass corrected', 'Post-calibration', 'Calc vs exp', 'Obs vs Calc', 'HRMS calc', 'Calcd 3a', 'Simultaneous ESI', 'Peaks vs theoretical', 'Theory peaks', 'Calibration', 'SIM']) expect(found(workbook([[n, near], ['Raw', far]])), n).toBe(188.1072);
    for (const t of ['Calibration report', 'Theoretical and observed peaks', 'Calculated 188.1070, found 188.1074']) expect(found(workbook([['Sheet1', [[t], ...near]], ['Sheet2', far]])), t).toBe(188.1072);
    // (a sheet of numbers with no header is no better than it)
    const list: (string | number)[][] = [[188.1086, 1000], [189.112, 120], [190.1141, 9]];
    for (const n of ['HRMS calc', 'Calcd 3a', 'Calibration']) for (const b of [[[n, near], ['Sheet2', list]], [['Sheet2', list], [n, near]]] as [string, (string | number)[][]][][]) expect(found(workbook(b)), n).toBe(188.1072);
    // (values that were measured count as well as any other sheet's)
    for (const n of ['Calibrated peaks', 'Obs vs Calc', 'SIM scan', 'Simultaneous ESI']) expect(found(workbook([[n, near], ['Peaks', observed]])), n).toBe(188.1072);
  });
  // (no source needed: made-up peak lists, the m/z only have to come back as they were written)
  it('but keeps a sheet that says it was measured, or is the only one', () => {
    expect(readXlsx(workbook([['Peaks', observed], ['Found vs calcd', [['Found m/z'], [205.1339]]]])).mz).toContain(205.1339);
    expect(readXlsx(workbook([['Peaks', observed], ['Sheet2', [['Calibration: internal'], ['m/z'], [205.1339]]]])).mz).toContain(205.1339);
    expect(found(workbook([['Simulated', simulated], ['Notes', [['None']]]]))).toBe(188.107);
    // (two unheaded peak lists beside a simulated pattern: both are read)
    const list = [[301.1412, 5], [302.1446, 2], [303.1479, 1]];
    expect(readXlsx(workbook([['Simulated', simulated], ['Run 1', list], ['Run 2', [[401.1412, 5], [402.1446, 2], [403.1479, 1]]]])).mz).toEqual(expect.arrayContaining([301.1412, 401.1412]));
  });
});

// ---------------------------------------------------------------- the app shell

describe('documents linked to an SI closed without saving', () => {
  it('follow its file again', () => {
    const changed = vi.fn();
    const bumped: string[] = [];
    const siClosed = runnable<(si: unknown, st: unknown) => void>(body('function siClosed('), 'siClosed', { siChanged: changed, siBump: (k: string) => bumped.push(k) });
    siClosed({ key: '/w/Example.chemsi' }, { discarded: true, counter: { dirty: false } });
    expect(changed).toHaveBeenCalledWith('/w/Example.chemsi');
    changed.mockClear();
    // (saved, or a folder's project: what was compiled is what the file holds)
    siClosed({ key: 'a' }, { discarded: false, counter: { dirty: false } });
    siClosed({ key: 'a' }, undefined);
    expect(changed).not.toHaveBeenCalled();
    // (but what was compiled from it while it was open is dropped: nothing reads that project again)
    expect(bumped).toEqual(['a', 'a']);
    // (once it is closed)
    expect(main).toContain('await closeSiProject(si); siClosed(si, st); })();');
  });
});

describe('a linked SI that could not be read', () => {
  type Access = { view: (l: { path: string }) => Promise<unknown>; reread: (l: { path: string }) => Promise<void> };
  it('is read again when Update from SI asks, and not each time the panel draws', async () => {
    let there = false;
    const compile = vi.fn(async () => (there ? { title: 'Example' } : null));
    const access = runnable<Access>(body('const siAccess: SiAccess = {', '\n};\n'), 'siAccess', {
      siCompiled: new PathMap(), siVersionOf: () => '0.0', compileForLink: compile, flash: () => {}, rereadLinkedSi: async () => false,
      siLinked: new PathMap(), siBump: () => {}, ws: { tabs: [] }, samePath: (a: string, b: string) => a === b,
    });
    const link = { path: '/w/Example.chemsi' };
    expect(await access.view(link)).toBeNull();
    there = true;
    expect(await access.view(link)).toBeNull();
    expect(compile).toHaveBeenCalledTimes(1);
    await access.reread(link);
    expect(await access.view(link)).toEqual({ title: 'Example' });
    // (one that was read is not compiled again for being asked for)
    await access.reread(link);
    await access.view(link);
    expect(compile).toHaveBeenCalledTimes(2);
  });
});

describe('AutoSave of an SI project', () => {
  type T = { autoSave: boolean | null; name: string; si: { file: string | null; readOnly?: boolean } };
  function toggler(t: T, ref: { kind: string } | null, saveAs: (t: T) => Promise<boolean>) {
    const flash = vi.fn();
    const web = new Map(ref ? [[t.si, { ref, autoPaused: false }]] : []);
    const files = new Map(ref ? [] : [[t.si, { autoPaused: false }]]);
    const run = runnable<(t: T) => Promise<void>>([body('function siAutoSaveOn('), body('async function toggleSiAutoSave(')].join('\n'), 'toggleSiAutoSave', {
      siWebStates: web, siFileStates: files, flash, siNoSaveWhy: () => '', canSaveBack: () => true, saveSiFileAs: saveAs, renderTabs: () => {},
    });
    return { run, flash };
  }
  it('with no file yet is turned on by the first click, which asks where to save', async () => {
    for (const web of [true, false]) {
      const t: T = { autoSave: null, name: 'New.chemsi', si: { file: null } };
      const ref = web ? { kind: 'none' } : null;
      const saveAs = vi.fn(async () => { if (ref) ref.kind = 'handle'; else t.si.file = '/w/New.chemsi'; return true; });
      const { run } = toggler(t, ref, saveAs);
      await run(t);
      expect(saveAs).toHaveBeenCalledTimes(1);
      expect(t.autoSave).toBe(true);
      await run(t);
      expect(t.autoSave).toBe(false);
      await run(t);
      expect(t.autoSave).toBe(true);
    }
  });
  it('stays as it was when Save As is cancelled, and says why in a read-only project', async () => {
    const t: T = { autoSave: null, name: 'New.chemsi', si: { file: null } };
    await toggler(t, null, async () => false).run(t);
    expect(t.autoSave).toBeNull();
    const ro: T = { autoSave: null, name: 'Example.chemsi', si: { file: '/w/Example.chemsi', readOnly: true } };
    const { run, flash } = toggler(ro, null, async () => true);
    await run(ro);
    expect(ro.autoSave).toBeNull();
    expect(flash.mock.calls[0][0]).toMatch(/read-only/);
  });

  afterEach(() => { vi.restoreAllMocks(); });
  it('switched off stays off after Reload Project', async () => {
    const deps = (reopened: { autoSave: boolean | null }) => ({
      stampOf: async () => null, siMode: null, baseName: (f: string) => f, ANSWER_MS: 1000, inTime: async (x: unknown) => x, SHARE_MS: 1000, fileMissing: async () => false, siSlowNote: String, sameStamp: () => true, reloadSettled: async (st: { counter: { changes: number } }, p2: unknown, made: number, name: string, settle: () => Promise<void>, left: () => boolean, _: unknown, last: () => Promise<boolean>) => { await settle(); return !left() && last(); }, showError: async () => {}, flash: () => {}, renderTabs: () => {},
      ws: { tabs: { includes: () => true }, noteChange: () => {}, close: async () => true, saves: { finish: async () => {}, isSaving: () => false, hasLate: () => false, isLate: () => false } },
      siTabOf: (p: { again?: boolean }) => (p.again ? reopened : { autoSave: false }),
    });
    const p = { file: '/w/Example.chemsi', readOnly: false };
    const counter = { dirty: false, saved: 0, changes: 0 };
    const file = { autoSave: null as boolean | null };
    await runnable<(p: unknown) => Promise<void>>([body('async function reloadSiFile('), body('function keepAutoSave(')].join('\n'), 'reloadSiFile', {
      ...deps(file), siWebStates: new Map(), siFileStates: new Map([[p, { counter, autoPaused: false }]]), siFiles: async () => ({ unpack: async () => ({}), discard: async () => {} }), openSiWorking: async () => ({ again: true }),
    })(p);
    expect(file.autoSave).toBe(false);
    const web = { autoSave: null as boolean | null };
    await runnable<(p: unknown) => Promise<void>>([body('async function reloadSiWeb('), body('function keepAutoSave(')].join('\n'), 'reloadSiWeb', {
      ...deps(web), siWebStates: new Map([[p, { counter, autoPaused: false, name: 'Example.chemsi', ref: { kind: 'handle' }, saving: null }]]), siWebReloading: new WeakSet(), readRef: async () => new Uint8Array(1), openSiWeb: async () => ({ again: true }),
    })(p);
    expect(web.autoSave).toBe(false);
  });
  it('is reloaded from the file it is in once a Save As that was under way is done', async () => {
    const p = { file: '/w/Example.chemsi', readOnly: false }, read: string[] = [], saved = async (): Promise<void> => { p.file = '/w/Example 2.chemsi'; };
    await runnable<(p: unknown) => Promise<void>>(body('async function reloadSiFile('), 'reloadSiFile', {
      stampOf: async () => null, siMode: null, baseName: (f: string) => f, ANSWER_MS: 1000, inTime: async (x: unknown) => x, SHARE_MS: 1000, fileMissing: async () => false, siSlowNote: String, sameStamp: () => true, reloadSettled: async (st: { counter: { changes: number } }, p2: unknown, made: number, name: string, settle: () => Promise<void>, left: () => boolean, _: unknown, last: () => Promise<boolean>) => { await settle(); return !left() && last(); }, showError: async () => {}, keepAutoSave: () => {}, ws: { noteChange: () => {}, close: async () => true, saves: { finish: saved, isSaving: () => false, hasLate: () => false, isLate: () => false } }, siTabOf: () => ({ autoSave: null }),
      siWebStates: new Map(), siFileStates: new Map([[p, { counter: { dirty: false, saved: 0, changes: 0 }, autoPaused: false }]]), siFiles: async () => ({ unpack: async (f: string) => { read.push(f); return {}; }, discard: async () => {} }), openSiWorking: async (_: unknown, f: string) => { read.push(f); return {}; },
    })(p);
    expect(read).toEqual(['/w/Example 2.chemsi', '/w/Example 2.chemsi']);
  });
});

describe('Check Accessibility in an SI project', () => {
  it('is not offered in its File menu, and never says there are no issues', () => {
    document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(read('index.html'))![1].replace(/<script[\s\S]*?<\/script>/g, '');
    expect(onlyForOtherModes(menuCommandModes(document), 'check-accessibility', 'si')).toBe(true);
    for (const mode of ['drawing', 'slides', 'design', 'document', 'sheet']) expect(onlyForOtherModes(menuCommandModes(document), 'check-accessibility', mode), mode).toBe(false);
    document.body.innerHTML = '';
    // (the pane still open from another tab)
    const check = runnable<() => unknown>(body('function accessibilityIssues('), 'accessibilityIssues', { siActive: () => true, NO_SI_ACCESSIBILITY: 'SI projects can’t be checked', sheetActive: () => false, docActive: () => false, deckNow: () => null, checkDrawing: () => [], doc: {}, renderer: {} });
    expect(check).toThrow(/SI projects/);
    // (run from Command Search)
    expect(main).toMatch(/'check-accessibility': \(\) => \{ finishTyping\(\); if \(siActive\(\) && !accessibility\.open\) \{ flash\(NO_SI_ACCESSIBILITY/);
  });
});
