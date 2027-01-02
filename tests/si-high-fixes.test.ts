// @vitest-environment jsdom
// Two fixes found in review of the SI work: an import into a fresh compound (its HRMS, IR and ee
// boxes hold the program's own defaults) writes the imported result, and the Live Preview puts
// typed text in the right place in a long, heavily formatted field.

import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import { parseMarkup, plainMarkup, plainWithPlaces } from '../src/si/markup';
import * as Rd from '../src/si/si-import-read';
import * as I from '../src/si/si-import';
import * as A from '../src/si/si-import-apply';
import { hrmsAdduct } from '../src/si/fields';
import { suggestionOf } from '../src/si/suggestions';
import { applyPrintedChange, applyToRaw } from '../src/si/preview-edit';

const para = (markup: string): Rd.Para => Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0].runs));

async function newProject(): Promise<SiProject> {
  const j = new JournalFolder(new MemoryFolder('P'));
  return SiProject.create(j, 'P');
}

// 4-Methylanisole, C8H10O. [M+H]+ is C8H11O+: 8 x 12 + 11 x 1.007825 + 15.994915 - 0.000549 (the
// electron) = 123.0804 (atomic masses: IUPAC, Pure Appl. Chem. 2016, 88, 265).
const IMPORTED = [
  para('**1-Methoxy-4-methylbenzene (5a).** Prepared from 4-methylphenol (54.1 mg, 0.50 mmol). Colorless oil (49.5 mg, 81%). '
    + 'HRMS (ESI) m/z: [M+H]+ calcd for C_{8}H_{11}O 123.0804; found 123.0801. IR (ATR) 2925, 1612, 1510 cm^{-1}.'),
];

describe('Import SI into a compound page that has only the program\'s defaults', () => {
  it('writes the imported HRMS and IR, not "kept" because ESI, [M+H]+ and ATR are in their boxes', async () => {
    const p = await newProject();
    const data = await p.addSection('data', 'Products');
    await p.setIdTable(data.id, ['5a']);
    const mine = await p.addCompound(data.id);
    await p.addField(mine, { key: 'ir' });
    // (what a new page holds: the choices the program fills in, nothing typed)
    expect(valuesOf(mine).hrms).toMatchObject({ ionization: 'ESI', adduct: '', found: '' });
    const result = await A.applyPlan(p, I.analyse(IMPORTED), 'si.docx', { sectionId: data.id });
    expect(result.merged['5a'] ?? []).not.toContain('HRMS');
    expect(result.merged['5a'] ?? []).not.toContain('IR');
    expect((valuesOf(mine).hrms as Json).found).toBe('123.0801');
    expect(String((valuesOf(mine).ir as Json).bands)).toContain('2925');
  });
  it('writes only what the import gives, as on a new page: no adduct is left to read [M+H]+ for an EI result', async () => {
    const p = await newProject();
    const data = await p.addSection('data', 'Products');
    await p.setIdTable(data.id, ['5a']);
    const mine = await p.addCompound(data.id);
    // 4-Methylanisole, C8H10O, M+: 8 x 12 + 10 x 1.007825 + 15.994915 = 122.0732 (IUPAC atomic masses, as above).
    const ei = [para('**1-Methoxy-4-methylbenzene (5a).** Colorless oil (49.5 mg, 81%). HRMS (EI) m/z: calcd for C_{8}H_{10}O 122.0732; found 122.0730.')];
    const result = await A.applyPlan(p, I.analyse(ei), 'si.docx', { sectionId: data.id });
    expect(result.merged['5a'] ?? []).not.toContain('HRMS');
    const hrms = valuesOf(mine).hrms as Json;
    expect(hrms.found).toBe('122.0730');
    expect(hrms.ionization).toBe('EI');
    // (an empty adduct isn't read as [M+H]+: none is printed and there is no structure here to settle it, so the radical cation is offered)
    expect(hrms.adduct).toBeUndefined();
    expect(suggestionOf(hrms, 'adduct')!.readings[0].set.adduct).toBe('[M]+•');
    expect(hrmsAdduct(hrms)).toBe('');
    // (the same as a compound page the import makes itself)
    const fresh = await newProject();
    const again = await A.applyPlan(fresh, I.analyse(ei), 'si.docx');
    expect(suggestionOf(valuesOf(fresh.compound(again.created[0])).hrms as Json, 'adduct')!.readings[0].set.adduct).toBe('[M]+•');
  });
  it('writes an imported ee over the HPLC the page was given, and leaves the method empty when none is given', async () => {
    const withMethod = [para('**1-Methoxy-4-methylbenzene (5a).** Colorless oil (49.5 mg, 81%). 94% ee by SFC (Chiralpak AD-H, 10% iPrOH/hexanes, 1.0 mL/min, 254 nm).')];
    const noMethod = [para('**1-Methoxy-4-methylbenzene (5a).** Colorless oil (49.5 mg, 81%). [α]D 20 +5 (c 1.0, CHCl3). 94% ee.')];
    for (const [imported, method] of [[withMethod, 'SFC'], [noMethod, '']] as const) {
      const p = await newProject();
      const data = await p.addSection('data', 'Products');
      await p.setIdTable(data.id, ['5a']);
      const mine = await p.addCompound(data.id);
      await p.addField(mine, { key: 'ee' });
      expect((valuesOf(mine).ee as Json).method).toBe('HPLC');
      const result = await A.applyPlan(p, I.analyse(imported), 'si.docx', { sectionId: data.id });
      expect(result.merged['5a'] ?? []).not.toContain('Enantiomeric excess / ratio');
      const ee = valuesOf(mine).ee as Json;
      expect(ee.value).toBe('94% ee');
      expect(ee.method ?? '').toBe(method);
    }
  });
  it('still keeps a box the person changed from the default, and fills the rest around it', async () => {
    const p = await newProject();
    const data = await p.addSection('data', 'Products');
    await p.setIdTable(data.id, ['5a']);
    const mine = await p.addCompound(data.id);
    await p.addField(mine, { key: 'ir' });
    // (the person typed their own bands, and chose another adduct but no found value)
    valuesOf(mine).ir = { method: 'ATR', bands: '3000, 1700' };
    valuesOf(mine).hrms = { ionization: 'ESI', adduct: '[M+Na]+', found: '' };
    const result = await A.applyPlan(p, I.analyse(IMPORTED), 'si.docx', { sectionId: data.id });
    expect(result.merged['5a']).toEqual(expect.arrayContaining(['IR', 'HRMS']));
    expect((valuesOf(mine).ir as Json).bands).toBe('3000, 1700');
    expect((valuesOf(mine).hrms as Json).adduct).toBe('[M+Na]+');
    expect((valuesOf(mine).hrms as Json).found).toBe('');
  });
});

describe('Live Preview: typing in a long, heavily formatted field', () => {
  // 600 bold letters with a space after each: 2400 marker characters between the first and the
  // last formatted word, more than a character-by-character diff of the stored text takes on.
  const N = 600;
  const raw = '**x** '.repeat(N);
  const printed = 'x '.repeat(N);

  it('puts typed text at the place it was typed, not at the start of the formatting', () => {
    // after the space that follows the 300th "x"
    const out = applyToRaw(raw, printed, 600, 600, 'Q', true);
    expect(out === ('**x** '.repeat(300) + 'Q' + '**x** '.repeat(N - 300))).toBe(true);
  });
  it('types inside a formatted word, after its letter', () => {
    const out = applyToRaw(raw, printed, 601, 601, 'Q', true);
    expect(out === ('**x** '.repeat(300) + '**xQ** ' + '**x** '.repeat(N - 301))).toBe(true);
  });
  it('replaces a letter in the middle, keeping its formatting', () => {
    const out = applyToRaw(raw, printed, 600, 601, 'y', true);
    expect(out === ('**x** '.repeat(300) + '**y** ' + '**x** '.repeat(N - 301))).toBe(true);
  });
  it('still refuses a change to words the program adds, in a long field', () => {
    // each "x" printed with a word of the program's after it (the stored text doesn't hold it)
    const shown = 'x [program] '.repeat(N);
    expect(applyToRaw(raw, shown, 600 * 6 + 2, 600 * 6 + 5, '', true)).toBeNull();
  });
  it('lines up a hyphen printed as an en dash far from the start', () => {
    const range = '**a** 7.39-7.30 '.repeat(N);
    const shown = 'a 7.39–7.30 '.repeat(N);
    const at = 'a 7.39–7.30 '.repeat(300).length + 2;   // the "7" of the 301st range
    const out = applyToRaw(range, shown, at, at + 1, '8', true);
    expect(out === ('**a** 7.39-7.30 '.repeat(300) + '**a** 8.39-7.30 ' + '**a** 7.39-7.30 '.repeat(N - 301))).toBe(true);
  });
  it('makes a change written as hunks in the right place, too', () => {
    const now = printed.slice(0, 600) + 'Q' + printed.slice(600);
    expect(applyPrintedChange(raw, printed, now, true) === '**x** '.repeat(300) + 'Q' + '**x** '.repeat(N - 300)).toBe(true);
  });
  it('refuses, rather than guess, a place in a stretch too different from the stored text to line up', () => {
    const stored = 'a'.repeat(3000) + ' end', shown = 'b'.repeat(3000) + ' end';
    expect(applyToRaw(stored, shown, 1500, 1500, 'Q', false)).toBeNull();
    expect(applyToRaw(stored, shown, 1500, 1501, 'Q', false)).toBeNull();
    expect(applyToRaw(stored, shown, shown.length, shown.length, 'Q', false)).toBe(stored + 'Q');
    // at the stretch's far end the next character is known: before it, not after the unknown stretch's last character
    expect(applyToRaw(stored, shown, 3000, 3000, 'Q', false)).toBe('a'.repeat(3000) + 'Q end');
    expect(applyToRaw('**' + stored + '**', shown, 3000, 3000, 'Q', true)).toBe('**' + 'a'.repeat(3000) + 'Q end**');
    // (a rewrite that runs to the very end has no character after it to go before)
    expect(applyToRaw('a'.repeat(3000), 'b'.repeat(3000), 3000, 3000, 'Q', false)).toBeNull();
  });
  it('stays fast for a very long field', () => {
    const big = '*x* '.repeat(50000), shown = 'x '.repeat(50000);
    const t = Date.now();
    const out = applyToRaw(big, shown, 50000, 50000, 'Q', true);
    expect(out === ('*x* '.repeat(25000) + 'Q' + '*x* '.repeat(25000))).toBe(true);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('Stored markup read without its markers, with where each character is', () => {
  const link = (ref: string): string => (ref.startsWith('cite:') ? `@cite{${ref.slice(5)}}` : ref.startsWith('struct:') ? `@struct{${ref.slice(7)}}` : `@{${ref.slice(2)}}`);
  const samples = [
    'plain', '**bold** and *it* and __under__', 'H_{2}O and x^{2}, E^{a_{b}}', 'a\\*b\\^{c} \\# \\\\ d', '# Heading **b**\nbody',
    '!align{center} centered *x*', '!figure{f-1a2b} The *caption*', 'see @{c-7f3a} and @cite{r-1, r-2}!', 'one\r\ntwo\n\n__three__', 'ends in a lone return\r', 'a\r\r\nb', 'open }brace and _x and ^y',
  ];
  for (const raw of samples) {
    it(`agrees with the parser: ${JSON.stringify(raw)}`, () => {
      const { plain, at } = plainWithPlaces(raw);
      expect(plain).toBe(plainMarkup(raw, link).replace(/@cite\{r-1,r-2\}/, '@cite{r-1, r-2}'));
      // each character is at its own place in the stored text (an escaped one after its backslash)
      at.forEach((k, i) => expect(raw[k]).toBe(plain[i]));
    });
  }
});
