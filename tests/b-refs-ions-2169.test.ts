// @vitest-environment jsdom
//
// References and the charges of ions in Import SI: small fixes of 23 December 2026. Every name here is made up.
// mhchem's superscripts follow its manual (mhchem for LaTeX, 2021, "Charges" and "Radicals"); the formulas and masses in
// Import SI's lines are read as text, and only have to come back as printed.

import { describe, expect, it } from 'vitest';
import { delatex, shortLabel, surname, type Reference } from '../src/document/references';
import * as cites from '../src/document/live-cites';
import { editReference } from '../src/ui/references-dialog';
import { parsePmids } from '../src/library/online';
import { paraText } from '../src/si/si-import-read';
import { parseHrms } from '../src/si/si-import';

describe('LaTeX in references', () => {
  const ce = (x: string) => delatex(`\\ce{${x}}`);
  it('a radical\'s dot straight before an arrow or a bond is no charge', () => {
    expect([ce('NO^.->P'), ce('R^.-X'), ce('O2^.-'), ce('CO2^.- + H+')]).toEqual(['NO•->P', 'R•-X', 'O2•⁻', 'CO2•⁻ + H+']);
  });
  it('a radical\'s dot before its element or in brackets is a dot', () => {
    expect([ce('^.OH'), ce('H2O + ^.CH3'), ce('NO^{(2.)-}'), ce('NO^{.}')]).toEqual(['•OH', 'H2O + •CH3', 'NO⁽²•⁾⁻', 'NO•']);
  });
  it('a font\'s command without braces round it is raised in math too', () => {
    expect([delatex('Y$^\\mathrm{2+}$'), delatex('SO$_4^\\text{2-}$'), delatex('R$^\\bullet$'), delatex('10$^6$')]).toEqual(['Y²⁺', 'SO4²⁻', 'R•', '10⁶']);
    expect([ce('R^\\bullet{}'), ce('Y^\\mathrm{2+}')]).toEqual(['R•', 'Y²⁺']);
  });
});

describe('Groups as authors', () => {
  it('an acronym of two parts is named whole in lists', () => {
    expect([surname('U.S. EPA'), surname('J. R. ROE'), surname('Jane Roe'), surname('IUPAC')]).toEqual(['U.S. EPA', 'ROE', 'Roe', 'IUPAC']);
    expect(shortLabel({ authors: ['U.S. EPA'], title: 'T', year: '2020' } as Reference)).toBe('U.S. EPA 2020');
  });
  const endNote = (names: string[], now: string[]) => {
    const { ref } = cites.fromEndNote(`<EndNote><Cite><record><contributors><authors>${names.map((n) => `<author>${n}</author>`).join('')}</authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>`)!.items[0];
    return [...cites.endNoteRecord({ ...ref, authors: now }).matchAll(/<author>(.*?)<\/author>/g)].map((m) => m[1]);
  };
  it('a person put in the place of a group whose name has theirs goes to EndNote as a person', () => {
    for (const name of ['Jane Example', 'J. Example', 'Jane A. Example']) expect(endNote(['Example Chemicals,'], [name]), name).toEqual([name]);
  });
  it('a group renamed is still a group in EndNote', () => {
    for (const [was, name] of [['Example Team', 'Example Crew'], ['Example Team', 'New Team'], ['Example Chemicals', 'Example Society'], ['The Example Team', 'the example group']]) expect(endNote([`${was},`], [name]), name).toEqual([`${name},`]);
  });
  it('a group whose braces are taken off in Edit Reference goes to Zotero as a person', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    const item = { id: '1', type: 'article-journal', title: 'T', ISSN: '1', author: [{ literal: 'Example, Jane' }] };
    const ref: Reference = { ...cites.refFromCsl(item), live: { app: 'zotero', id: '1', item } };
    expect(ref.authors).toEqual(['{Example, Jane}']);
    const edit = async (authors: string) => {
      const got = editReference(ref, 'Edit Reference', 'acs', () => Promise.reject(new Error()));
      const d = document.querySelector('dialog.ref-edit') as HTMLDialogElement;
      d.querySelector('textarea')!.value = authors;
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      return cites.cslFromRef((await got)!);
    };
    expect(await edit('Example, Jane')).toEqual({ ...item, author: [{ family: 'Example', given: 'Jane' }] });
    expect(await edit('{Example, Jane}')).toEqual(item);
    // (a name kept without its braces by an older file is the group still)
    expect(cites.cslFromRef({ ...ref, authors: ['Example, Jane'] })).toEqual(item);
  });
});

describe('PubMed IDs', () => {
  it('a list number with a colon left at the end is no ID after a mark', () => {
    for (const t of ['PMID: 31234567 2:', 'PMID: 31234567 2: Doe J', 'PMID: 31234567\n2:\nPMID: 31234567']) expect(parsePmids(t), t).toEqual(['31234567']);
    expect(parsePmids('PMID: 31234567, 123:')).toEqual(['31234567', '123']);
  });
  it('a list number left at the end without its full stop is no ID', () => {
    expect(parsePmids('1. 31234567 2. 31234568 3')).toEqual(['31234567', '31234568']);
    expect(parsePmids('31234567 2')).toEqual(['31234567', '2']);
    expect(parsePmids('1. 31234567 5')).toEqual(['31234567', '5']);
  });
  it('the numbers of a list of short IDs are none', () => {
    expect(parsePmids('1. 123 2. 456')).toEqual(['123', '456']);
    expect(parsePmids('1. 123\n2. 456\n3. 789')).toEqual(['123', '456', '789']);
    expect(parsePmids('123 456 789')).toEqual(['123', '456', '789']);
    expect(parsePmids('1. 2. 3.')).toEqual(['1', '2', '3']);
  });
});

describe('Charges in Import SI', () => {
  const f = (ion: string) => parseHrms(`HRMS (ESI) m/z calcd for ${ion} 82.0651, found 82.0650`)[2];
  it('of two hyphens or three plus signs are read', () => {
    expect([f('C4H4O4--'), f('[C4H4O4]--'), f('C10H16N2+++')]).toEqual(['C4H4O4²−', 'C4H4O4²−', 'C10H16N2³+']);
    // (typed for a dash, beside the ion's adduct)
    expect(parseHrms('HRMS (ESI) [M+H]+ m/z calcd for C10H16N2-- 165.1386, found 165.1385')[2]).toBe('C10H16N2-');
  });
  it('after round brackets are read', () => {
    expect([f('(C10H16N2)2+'), f('(C4H4O4)2−')]).toEqual(['C10H16N2²+', 'C4H4O4²−']);
  });
  it('of a complex ion with groups in brackets are read', () => {
    expect([f('[Fe(CN)6]4−'), f('[Fe(CN)6]⁴⁻'), f('[Co(NH3)6]3+'), f('[Fe(CN)5(NO)]2-')]).toEqual(['FeC6N6⁴−', 'FeC6N6⁴−', 'CoN6H18³+', 'FeC5N5NO²−']);
    // (letters that are a ligand's name, not elements)
    expect([f('[Rh(COD)2]+'), f('[Pd(OAc)3]−')]).toEqual(['', '']);
  });
  it('of a radical ion are read wherever its dot stands', () => {
    for (const ion of ['C10H16N2•²⁺', 'C10H16N2² •⁺', 'C10H16N2²••⁺', '[C10H16N2]2•+', 'C10H16N2 2•+', '[C10H16N2]•²⁺']) expect(f(ion), ion).toBe('C10H16N2²+');
    expect(f('C10H16N2•+')).toBe('C10H16N2+');
  });
  it('are not a raised range of citations', () => {
    expect([f('C10H16N2²–³'), f('C10H16N2¹²–¹⁴')]).toEqual(['C10H16N2', 'C10H16N2']);
    expect(f('C4H4O4²–')).toBe('C4H4O4²−');
  });
  const run = (text: string, valign?: 'super' | 'sub', bold = false) => ({ text, bold, ...(valign ? { valign } : {}) });
  const read = (...raised: ReturnType<typeof run>[]) => paraText({ runs: [run('in C10H16N'), run('2', 'sub'), ...raised, run(' now')] } as unknown as Parameters<typeof paraText>[0]);
  it('are not a raised range with a space after its dash', () => {
    expect(read(run('2– ', 'super'), run('4', 'super', true))).toBe('in C10H16N22– 4 now');
    expect(read(run('2–', 'super'), run(' ', 'super', true), run('4', 'super'))).toBe('in C10H16N22– 4 now');
  });
  it('are read with a radical\'s dot in a run of its own', () => {
    expect(read(run('2', 'super'), run('•', 'super', true), run('+', 'super'))).toBe('in C10H16N2²•+ now');
    expect(read(run('2•', 'super'), run('+', 'super', true))).toBe('in C10H16N2²•+ now');
    expect(read(run('•', 'super', true), run('2+', 'super'))).toBe('in C10H16N2•²+ now');
    expect(read(run('2+', 'super'), run('3', 'super', true))).toBe('in C10H16N2²+3 now');
  });
});
