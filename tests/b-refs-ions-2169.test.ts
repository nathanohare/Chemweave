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
import { parseCompound, parseData, parseHrms } from '../src/si/si-import';

describe('LaTeX in references', () => {
  const ce = (x: string) => delatex(`\\ce{${x}}`);
  it('a radical\'s dot straight before an arrow or a bond is no charge', () => {
    expect([ce('NO^.->P'), ce('R^.-X'), ce('O2^.-'), ce('CO2^.- + H+')]).toEqual(['NO•->P', 'R•-X', 'O2•⁻', 'CO2•⁻ + H+']);
    expect([ce('O2^.-->O2'), ce('O2^.-Na+'), ce('NO^.+->P'), ce('O2^.-+ H+')]).toEqual(['O2•⁻->O2', 'O2•⁻Na+', 'NO•⁺->P', 'O2•⁻+ H+']);
  });
  it('a radical\'s dot before its element or in brackets is a dot', () => {
    expect([ce('^.OH'), ce('H2O + ^.CH3'), ce('NO^{(2.)-}'), ce('NO^{.}')]).toEqual(['•OH', 'H2O + •CH3', 'NO⁽²•⁾⁻', 'NO•']);
  });
  it('a font\'s command without braces round it is raised in math too', () => {
    expect([delatex('Y$^\\mathrm{2+}$'), delatex('SO$_4^\\text{2-}$'), delatex('R$^\\bullet$'), delatex('10$^6$')]).toEqual(['Y²⁺', 'SO4²⁻', 'R•', '10⁶']);
    expect([ce('R^\\bullet{}'), ce('Y^\\mathrm{2+}')]).toEqual(['R•', 'Y²⁺']);
  });
  it('a raised word stays after a command', () => {
    expect([delatex('$\\lambda^\\mathrm{max}$'), delatex('$\\alpha^{D}$'), ce('Fe^\\mathrm{III}'), ce('M^\\mathrm{n+}'), ce('^\\text{nat}Cu')]).toEqual(['λmax', 'αD', 'FeIII', 'Mⁿ⁺', 'natCu']);
  });
});

describe('Groups as authors', () => {
  it('an acronym of two parts is named whole in lists', () => {
    expect([surname('U.S. EPA'), surname('J. R. ROE'), surname('Jane Roe'), surname('IUPAC'), surname('U. S. ROE')]).toEqual(['U.S. EPA', 'ROE', 'Roe', 'IUPAC', 'ROE']);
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
    for (const [was, name] of [['Example Team', 'Example Crew'], ['Example Team', 'New Team'], ['Example Chemicals', 'Example Society'], ['The Example Team', 'the example group'], ['Example Chemicals', 'New Example'], ['Example Chemicals', 'B. Example Chemicals'], ['Example Team', 'A Team']]) expect(endNote([`${was},`], [name]), name).toEqual([`${name},`]);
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
    const roe = { family: 'Roe', given: 'John', 'non-dropping-particle': 'van' }, two = { ...item, author: [...item.author, roe] };
    const refOfTwo: Reference = { ...cites.refFromCsl(two), live: { app: 'zotero', id: '1', item: two } };
    expect(cites.cslFromRef(cites.withPeople(refOfTwo, { ...refOfTwo, authors: ['Example, Jane', refOfTwo.authors[1]] })).author).toEqual([{ family: 'Example', given: 'Jane' }, roe]);
    // (a name kept without its braces by an older file is the group still)
    expect(cites.cslFromRef({ ...ref, authors: ['Example, Jane'] })).toEqual(item);
  });
});

describe('PubMed IDs', () => {
  it('a list number with a colon left at the end is no ID after a mark', () => {
    for (const t of ['PMID: 31234567 2:', 'PMID: 31234567 2: Doe J', 'PMID: 31234567, 2: Doe J', 'PMID: 31234567\n2:\nPMID: 31234567']) expect(parsePmids(t), t).toEqual(['31234567']);
    expect(parsePmids('PMID: 31234567, 123:')).toEqual(['31234567', '123']);
    expect(parsePmids('PMIDs: 123 456: notes')).toEqual(['123', '456']);
  });
  it('a list number left at the end without its full stop is no ID', () => {
    expect(parsePmids('1. 31234567 2. 31234568 3')).toEqual(['31234567', '31234568']);
    expect(parsePmids('31234567 2')).toEqual(['31234567', '2']);
    expect(parsePmids('1. 31234567 5')).toEqual(['31234567', '5']);
  });
  it('the numbers of a list of short IDs are none', () => {
    expect(parsePmids('1. 123 2. 456')).toEqual(['123', '456']);
    expect(parsePmids('1. 123 2. 456 3')).toEqual(['123', '456']);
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
    expect([f('(C10H16N2)2+'), f('(C4H4O4)2−'), f('(C10H16N2)++')]).toEqual(['C10H16N2²+', 'C4H4O4²−', 'C10H16N2²+']);
  });
  it('of a complex ion with groups in brackets are read', () => {
    expect([f('[Fe(CN)6]4−'), f('[Fe(CN)6]⁴⁻'), f('[Co(NH3)6]3+'), f('[Fe(CN)5(NO)]2-')]).toEqual(['FeC6N6⁴−', 'FeC6N6⁴−', 'CoN6H18³+', 'FeC5N5NO²−']);
    // (letters that are a ligand's name, not elements: 1,5-cyclooctadiene C8H12,
    // acetate C2H3O2, triphenylphosphine C18H15P: PubChem CID 8135, 175 and 11776)
    expect([f('[Rh(COD)2]+'), f('[Pd(OAc)3]−'), f('[Ru(CO)2(PPh3)]+')]).toEqual(['RhC16H24+', 'PdC6H9O6−', 'RuC2O2C18H15P+']);
    expect(f('[Ru(CO)2(Unknown)]+')).toBe('');
    expect([f('[Zn(OH)4]2–'), f('[Fe(CN)6] 4−'), f('[Pt(Cl)4]2-'), f('[Co(NH3)6]3⁺')]).toEqual(['ZnO4H4²−', 'FeC6N6⁴−', 'PtCl4²−', 'CoN6H18³+']);
  });
  const read1 = (name: string, line: string) => { const c = parseCompound('1', name, []); parseData(line, c); return [c.values.hrms?.adduct, c.values.hrms?.formula]; };
  it('of a metal\'s complex are its own, with no H added or lost', () => {
    // (m/z from IUPAC's 2021 atomic masses: ferrocenium C10H10Fe+ 186.0126, as printed with it)
    expect(read1('Complex 2', 'HRMS (ESI) m/z: calcd for [Fe(C5H5)2]+ 186.0126; found 186.0125.')).toEqual(['[M]+', 'C10H10Fe+']);
    expect(read1('Complex 2', 'HRMS (ESI) m/z: found 52.9880, calcd for [Fe(CN)6]4−.')).toEqual(['[M]4−', 'C6FeN6⁴⁻']);
    // (the same with its numbers printed as subscripts)
    expect(read1('Complex 2', 'HRMS (ESI) m/z: found 52.9880, calcd for [Fe(CN)₆]₄−.')).toEqual(['[M]4−', 'C6FeN6⁴⁻']);
  });
  it('typed as two hyphens are one where the m/z says so', () => {
    // (benzoate-like C10H13O2−, m/z 165.0921: the mass only has to fit one charge)
    expect(read1('Acid 3', 'HRMS (ESI) m/z: calcd for C10H13O2-- 165.0921; found 165.0920.')).toEqual(['[M−H]−', 'C10H14O2']);
  });
  it('of a radical ion are read wherever its dot stands', () => {
    for (const ion of ['C10H16N2•²⁺', 'C10H16N2² •⁺', 'C10H16N2²••⁺', '[C10H16N2]2•+', 'C10H16N2 2•+', '[C10H16N2]•²⁺', 'C10H16N2•2+', 'C10H16N2⁺⁺']) expect(f(ion), ion).toBe('C10H16N2²+');
    expect(f('C10H16N2•+')).toBe('C10H16N2+');
  });
  it('are not a raised range of citations', () => {
    expect([f('C10H16N2²–³'), f('C10H16N2¹²–¹⁴'), f('C10H16N2²– ³')]).toEqual(['C10H16N2', 'C10H16N2', 'C10H16N2']);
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
    // (and with a footnote's letter after it)
    expect(read(run('2−', 'super'), run('a', 'super', true))).toBe('in C10H16N2²−a now');
  });
});
