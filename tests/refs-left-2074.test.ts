// @vitest-environment jsdom
//
// References, a paste over two paragraphs, SI Project and notes pages: small fixes of 23 December 2026.
// Every name here is made up. mhchem's superscripts follow its manual (mhchem for LaTeX, 2021, "Charges" and "Radicals");
// the formulas and masses in Import SI's lines are made up and read as text.

import { describe, expect, it } from 'vitest';
import { delatex, groupLike } from '../src/document/references';
import { endNoteRecord, fromEndNote } from '../src/document/live-cites';
import { parsePmids } from '../src/library/online';
import { editParas } from '../src/text/paragraphs';
import type { ParaStyle } from '../src/model';
import { notesLayout } from '../src/deck/notes-pages';
import { writeCfb } from '../src/io/cfb';
import { readFile } from '../src/si/ms-read';
import { readSiFile } from '../src/si/si-import-read';
import { parseHrms } from '../src/si/si-import';

describe('References', () => {
  const cite = (...names: string[]) => fromEndNote(`<EndNote><Cite><record><contributors><authors>${names.map((n) => `<author>${n}</author>`).join('')}</authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>`)!.items[0].ref;
  const authors = (names: string[], now: string[]) => [...endNoteRecord({ ...cite(...names), authors: now }).matchAll(/<author>(.*?)<\/author>/g)].map((m) => m[1]);

  it('a person added as a group loses its braces is a person', () => {
    expect(authors(['Example Chemicals,, Inc.'], ['Example Chemicals, Inc.', 'John Example'])).toEqual(['Example Chemicals, Inc.', 'John Example']);
    expect(authors(['Example Chemicals,, Inc.'], ['Example Chemicals, Inc.', 'LI'])).toEqual(['Example Chemicals, Inc.', 'LI']);
  });
  it('a group renamed to an acronym with dots or a hyphen is a group, and one small word in common makes none', () => {
    for (const name of ['U.S. EPA', 'NIOSH-CDC', 'N.I.S.T.']) { expect(groupLike(name), name).toBe(true); expect(authors(['IUPAC,'], [name])).toEqual([`${name},`]); }
    for (const name of ['J. R. Roe', 'J.R. Roe', 'J.R. ROE', 'A.B.', 'ROE-SMITH', 'Jean-Luc', 'A. B.']) expect(groupLike(name), name).toBe(false);
    expect(authors(['The Example Team,'], ['Kim the Younger'])).toEqual(['Kim the Younger']);
  });
  it('commands and radicals are raised in \\ce', () => {
    const ce = (x: string) => delatex(`\\ce{${x}}`);
    expect([ce('Y^\\mathrm{2+}'), ce('CO2^.-'), ce('O2^{.-}'), ce('SO4^2-')]).toEqual(['Y²⁺', 'CO2•⁻', 'O2•⁻', 'SO4²⁻']);
  });
  it('a plus sign or an arrow after a raised command is the reaction\'s', () => {
    const ce = (x: string) => delatex(`\\ce{${x}}`);
    expect([ce('R^\\bullet + O2'), ce('R^\\bullet -> P'), ce('R^\\bullet-> P'), ce('NO^. + O2')]).toEqual(['R• + O2', 'R• -> P', 'R•-> P', 'NO• + O2']);
    expect([ce('Y^\\mathit{2+}'), ce('Fe^{2.5+}'), delatex('CO$_2^{.-}$')]).toEqual(['Y²⁺', 'Fe².⁵⁺', 'CO2•⁻']);
  });
  it('a list number left at the end is no PubMed ID', () => {
    expect(parsePmids('1. 31234567 2.')).toEqual(['31234567']);
    expect(parsePmids('1. 31234567 2. 31234568 3.')).toEqual(['31234567', '31234568']);
    for (const t of ['1: 31234567 2:', '3. 31234567 4.', '1. 31234567 2.\n3.', 'PMID: 31234567 2.']) expect(parsePmids(t), t).toEqual(['31234567']);
    expect(parsePmids('PMID: 31234567, 123.')).toEqual(['31234567', '123']);
    expect(parsePmids('31234567 2')).toEqual(['31234567', '2']);
    expect(parsePmids('1. 31234567 5.')).toEqual(['31234567', '5']);
  });
});

describe('Paste over parts of two paragraphs', () => {
  const xe = (main: string): ParaStyle => ({ xe: [{ main }] });
  const mains = (ps: ParaStyle[]) => ps.map((p) => p.xe?.map((x) => x.main).join() ?? '');
  it("the second one's index entry stays with what is left of it when another pasted paragraph says the same", () => {
    // Alp|ha ⏎ Be|ta, "x ⏎ y" pasted with an entry of the same words in x
    expect(mains(editParas([{}, xe('Beta')], 'Alpha\nBeta', 3, 8, 'x\ny', [xe('Beta'), {}]))).toEqual(['Beta', 'Beta']);
    expect(mains(editParas([{}, xe('Beta')], 'Alpha\nBeta', 0, 8, 'x\ny', [xe('Beta'), {}]))).toEqual(['Beta', 'Beta']);
    // (pasted over themselves: once each)
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 3, 8, 'ha\nBe', [xe('Alpha'), xe('Beta')]))).toEqual(['Alpha', 'Beta']);
    expect(mains(editParas([xe('Alpha'), xe('Beta')], 'Alpha\nBeta', 0, 8, 'Alpha\nBe', [xe('Alpha'), xe('Beta')]))).toEqual(['Alpha', 'Beta']);
  });
});

describe('SI Project', () => {
  it('says that an old-style .dot has a password', async () => {
    const wd = new Uint8Array(512); wd[0] = 0xec; wd[1] = 0xa5; wd[0x0b] = 1;
    const locked = writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(512)]]);
    for (const { error } of [await readFile('paper.dot', locked), await readSiFile('si.DOT', locked)]) expect(error).toMatch(/template \(\.dot\) protected with a password/);
  });
  it('reads a charge of two on the line after the ion', () => {
    const f = (ion: string) => parseHrms(`HRMS (ESI) m/z calcd for ${ion} 82.0651, found 82.0650`)[2];
    for (const ion of ['[C10H16N2]2+', 'C10H16N2++', '[C10H16N2]++', 'C10H16N2²⁺']) expect(f(ion), ion).toBe('C10H16N2²+');
    expect([f('[C4H4O4]2−'), f('C4H4O4−−')]).toEqual(['C4H4O4²−', 'C4H4O4²−']);
    expect([f('CH6N2++'), f('[MgC10H16N2]2+')]).toEqual(['CH6N2²+', 'MgC10H16N2²+']);
    // (one charge, and an adduct's)
    expect(f('C10H17N2+')).toBe('C10H17N2+');
    expect(parseHrms('HRMS (ESI) m/z calcd for C10H16N2 [M+2H]2+ 83.0730, found 83.0729')[0].adduct).toBe('[M+2H]2+');
  });
});

describe('Print', () => {
  it('the notes end above the footer on every notes page', () => {
    for (const landscape of [false, true]) for (const slide of [0.2, 0.42, 0.75]) for (const size of [{ w: 960, h: 540 }, { w: 720, h: 540 }, { w: 540, h: 720 }]) {
      const l = notesLayout(size, { landscape, slide });
      expect(l.notes.y + l.notes.h).toBeLessThanOrEqual(l.footer.y);
      expect(l.notes.h).toBeGreaterThanOrEqual(36);
    }
  });
});
