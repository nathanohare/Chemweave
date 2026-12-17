// Three decisions by the maintainer (December 2026), one describe each:
//  1. an NMR solvent written without its deuteration is read as the fully deuterated solvent, with a
//     note for plain acetone and for methanol-d (one D) to check what was meant;
//  2. the crossed double bond style is named Double (Either);
//  3. Copy, Copy as CDXML Text and Copy as SVG copy nothing when nothing is selected.
// Structures are built here in code; no file made by another program is used.
// Chemistry sources:
// - Solvents: acetone-d6 is (CD3)2CO and methanol-d4 is CD3OD (Fulmer et al., "NMR Chemical Shifts of
//   Trace Impurities: Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to
//   the Organometallic Chemist", Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 1);
//   methanol-d is CH3OD, one deuterium (IUPAC, "Nomenclature of Organic Chemistry", Section H, Isotopically
//   Modified Compounds, Pure Appl. Chem. 1979, 51, 353: the number after -d counts the deuteriums).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { nmrSolventOf } from '../src/chem/nmr/known-peaks';
import { bondLabel } from '../src/ui/drawing-object';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { DOUBLE_STYLES } from '../src/editor/bond-styles';
import { openProject } from './review-batch06-helpers';

const listOf = (header: string) => parsePeakLists(`1H NMR (${header}) δ 2.05 (s, 3H).`)[0];
const noteOf = (header: string) => listOf(header).solventNote;
const findingsOf = (header: string) => checkData(listOf(header), [], []).findings.map((f) => f.text);

describe('NMR solvent names without a deuteration are read as the fully deuterated solvent', () => {
  it('reads plain acetone as acetone-d6 and says the deuteration was assumed', () => {
    expect(listOf('400 MHz, acetone').solvent).toBe('acetone-d6');
    expect(noteOf('400 MHz, acetone')).toBe('The solvent is given as acetone, with no deuteration: acetone-d₆ was assumed. Check that this is what was meant.');
    expect(findingsOf('400 MHz, acetone')).toContain(noteOf('400 MHz, acetone'));
  });
  it('gives no note when the acetone is written deuterated', () => {
    for (const h of ['400 MHz, acetone-d6', '400 MHz, (CD3)2CO', '400 MHz, [D6]acetone', '400 MHz, d6-acetone']) {
      expect([h, listOf(h).solvent, noteOf(h)]).toEqual([h, 'acetone-d6', undefined]);
    }
  });
  it('reads plain chloroform, DMSO and benzene as CDCl3, DMSO-d6 and C6D6 with no note', () => {
    expect([listOf('400 MHz, chloroform').solvent, noteOf('400 MHz, chloroform')]).toEqual(['CDCl3', undefined]);
    expect([listOf('400 MHz, DMSO').solvent, noteOf('400 MHz, DMSO')]).toEqual(['DMSO-d6', undefined]);
    expect([listOf('400 MHz, benzene').solvent, noteOf('400 MHz, benzene')]).toEqual(['C6D6', undefined]);
  });
  it('reads methanol-d (one D, CH3OD) as CD3OD and asks whether methanol-d4 was meant', () => {
    // (only a header reads it: a table or column does not)
    expect(nmrSolventOf('methanol-d')).toBeNull();
    expect(listOf('400 MHz, methanol-d').solvent).toBe('CD3OD');
    expect(noteOf('400 MHz, methanol-d')).toBe('The solvent is given as methanol-d (one deuterium, CH₃OD), which is read as methanol-d₄ (CD₃OD). Check whether methanol-d₄ was meant.');
    expect(findingsOf('400 MHz, methanol-d')).toContain(noteOf('400 MHz, methanol-d'));
    // (methanol-d4 itself needs no question)
    expect([listOf('400 MHz, methanol-d4').solvent, noteOf('400 MHz, methanol-d4')]).toEqual(['CD3OD', undefined]);
  });
  it('reads the plain solvent on either side of the frequency, with or without a space before MHz', () => {
    for (const [h, solvent, note] of [
      ['acetone, 400 MHz', 'acetone-d6', true], ['400MHz, acetone', 'acetone-d6', true], ['benzene, 400 MHz', 'C6D6', false],
      ['400 MHz, tetrahydrofuran', 'THF-d8', false], ['400 MHz, methanol-d', 'CD3OD', true],
    ] as const) {
      expect([h, listOf(h).solvent, !!noteOf(h)]).toEqual([h, solvent, note]);
      expect([h, siNmr.solventOf(`1H NMR (${h}) δ 2.05 (s, 3H).`), !!siNmr.solventAssumption(`1H NMR (${h}) δ 2.05 (s, 3H).`)]).toEqual([h, solvent, note]);
    }
  });
  it('reads the header solvent before one named later in the peak list, in both readers', () => {
    const text = '1H NMR (400 MHz, acetone) δ 7.26 (s, 1H), 2.50 (s, DMSO)';
    expect(listOf('400 MHz, acetone').solvent).toBe('acetone-d6');
    expect(parsePeakLists(text)[0].solvent).toBe('acetone-d6');
    expect(parsePeakLists(text)[0].solventNote).toContain('acetone-d₆ was assumed');
    expect(siNmr.solventOf(text)).toBe('acetone-d6');
    expect(siNmr.solventAssumption(text)).toContain('acetone-d₆ was assumed');
  });
  it('flags only the word acetone itself, not a name that squashes to it', () => {
    for (const h of ['400 MHz, acet-one', '400 MHz, ace tone', '400 MHz, Acetone-']) expect([h, noteOf(h)]).toEqual([h, undefined]);
    expect(noteOf('400 MHz, Acetone')).toContain('acetone-d₆ was assumed');
    expect(noteOf('400 MHz, ACETONE')).toContain('acetone-d₆ was assumed');
  });
  it('writes each note once: Check NMR Data and SI Project give the same text', () => {
    expect(noteOf('400 MHz, acetone')).toBe(siNmr.solventAssumption('1H NMR (400 MHz, acetone) δ 2.05 (s, 3H).'));
    expect(noteOf('400 MHz, methanol-d')).toBe(siNmr.solventAssumption('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H).'));
  });
  it('gives the SI spectrum header the deuterated solvent of a plain name', async () => {
    const { nmrConditions } = await import('../src/si/spectra');
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    c.data.values = { nmr: [{ id: 'r1', nucleus: '1H', text: '1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)' }] };
    // (with real subscripts: the maintainer's decision, 2026-12-16)
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'acetone-d₆']);
  });
  it('says the same in the SI Project check: solvent read, and a note for plain acetone and methanol-d', async () => {
    expect(siNmr.solventOf('1H NMR (400 MHz, acetone) δ 2.05 (s, 3H).')).toBe('acetone-d6');
    expect(siNmr.solventOf('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H).')).toBe('CD3OD');
    expect(siNmr.solventOf('1H NMR (400 MHz, benzene) δ 7.16 (s, 1H).')).toBe('C6D6');
    // (acetone elsewhere in a report is an impurity, not the solvent)
    expect(siNmr.solventOf('1H NMR δ 2.17 (s, 3H, acetone).')).toBe('');
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    const run = (text: string) => { c.data.values = { nmr: [{ id: 'r1', nucleus: '1H', text }] }; return allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message); };
    expect(run('1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)').some((m) => m.includes('acetone-d₆ was assumed'))).toBe(true);
    expect(run('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H)').some((m) => m.includes('Check whether methanol-d₄ was meant'))).toBe(true);
    // (a report of any nucleus: 19F has no solvent peaks to check but the note is still due)
    const f19 = (text: string) => { c.data.values = { nmr: [{ id: 'r2', nucleus: '19F', text }] }; return allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message); };
    expect(f19('19F NMR (376 MHz, acetone) δ -62.1 (s, 3F)').some((m) => m.includes('acetone-d₆ was assumed'))).toBe(true);
    expect(run('1H NMR (400 MHz, acetone-d6) δ 2.05 (s, 3H)').some((m) => /assumed|was meant/.test(m))).toBe(false);
  });
});

describe('The crossed double bond style is named Double (Either)', () => {
  it('lists the style as Double (Either) and keeps its id', () => {
    const wavy = DOUBLE_STYLES.find(([id]) => id === 'wavy');
    expect(wavy?.[1]).toBe('Double (Either)');
    expect(DOUBLE_STYLES.some(([, name]) => /Crossed/.test(name))).toBe(false);
  });
  it('names it so in the Bond menu too, and nowhere as Crossed (E or Z)', () => {
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain("as(2, 'wavy', 'Double (Either)')");
    expect(main).not.toContain('Crossed (E or Z)');
  });
  it('names a crossed double bond so in the selection label and the save note', () => {
    expect(bondLabel(2, 'wavy')).toBe('Double (Either) bond');
    expect(bondLabel(1, 'wavy')).toBe('Wavy bond');
    expect(readFileSync(new URL('../src/io/chem-formats.ts', import.meta.url), 'utf8')).not.toContain('crossed (either) double bonds written');
  });
});

describe('Copy with nothing selected copies nothing', () => {
  it('greys Copy, Copy as CDXML Text and Copy as SVG with nothing selected, even with a drawing', async () => {
    const { whyNot, WHY } = await import('../src/editor/can-run');
    const nothing = { any: false, count: 0, atoms: 0, bonds: 0, captions: 0, arrows: 0, structure: false, curved: false, geo: false, pictures: 0, plainPictures: 0, brackets: false, orbitals: false, empty: false } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(whyNot(cmd, nothing), cmd).toBe(WHY.copySelect);
    expect(WHY.copySelect).toBe('Select something to copy.');
  });
  it('still copies a selection', async () => {
    const { whyNot } = await import('../src/editor/can-run');
    const one = { any: true, count: 1, atoms: 1, bonds: 0, captions: 0, arrows: 0, structure: true, curved: false, geo: false, pictures: 0, plainPictures: 0, brackets: false, orbitals: false, empty: false } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(whyNot(cmd, one), cmd).toBeNull();
  });
  it('the commands themselves stop before copying when nothing is selected', () => {
    // (main.ts cannot be imported in a test: its Copy commands are checked by their source, each body
    // from its first line to the closing brace at the start of a line: the guard is its first statement)
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    for (const fn of ['function copy(): Promise<void> {', 'function copyCdxmlText(): Promise<void> | void {', 'async function copySvgOfSelection(): Promise<void> {']) {
      const at = src.indexOf(fn);
      expect(at, fn).toBeGreaterThan(-1);
      const body = src.slice(at + fn.length, src.indexOf('\n}\n', at));
      const first = body.split('\n').find((l) => l.trim() && !l.trim().startsWith('//'));
      expect(first?.trim(), fn).toMatch(/^if \(!editor\.hasSelection\(\)\) \{ flash\(WHY\.copySelect\); return/);
    }
  });
  it('Copy as CDXML Text no longer falls back to the whole drawing', () => {
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const at = src.indexOf('function copyCdxmlText()');
    expect(src.slice(at, src.indexOf('\n}\n', at))).not.toContain('extractDrawing(withoutHidden(doc), null)');
  });
  it('the Help text, the menu tooltips and the guides say the selection, not the whole drawing', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).not.toContain('Copy the selection (or the whole drawing) as SVG');
    expect(html).not.toContain('Copy puts the selection (or the whole drawing)');
    const guide = readFileSync(new URL('../docs/guide/files-and-sharing.md', import.meta.url), 'utf8');
    expect(guide).not.toContain('copies the drawing as ChemDraw XML');
  });
});
