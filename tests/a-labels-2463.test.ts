// @vitest-environment jsdom

// Labels of metal complexes and aluminum halides that were saved as other compounds, and a large group opened from a CDXML file.
// no source needed: each label is compared with the same compound written another way, which already read right

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { molfileToSave } from '../src/io/chem-formats';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { tokenize } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; get_molblock(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

/** What a label is saved as, in SMILES, or that it was refused. */
const savedOrRefused = (label: string): string => {
  const doc = new Doc();
  doc.edit('Draw', () => { doc.addAtom(0, 0, 6, { label }); });
  const m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock), s = m?.get_smiles() ?? 'refused';
  m?.delete();
  return s;
};
/** What a label is saved as. Two labels that are both refused would be the same too: one that is fails here. */
const saved = (label: string): string => { const s = savedOrRefused(label); expect(s, label).not.toBe('refused'); return s; };

describe('a tert-butylphosphine beside its metal with no brackets', () => {
  it.each([['TolPtBu2PdCl', 'PdCl(TolPtBu2)'], ['ClPdTolPtBu2', 'PdCl(TolPtBu2)'], ['PtBu2MesPdCl', 'PdCl(MesPtBu2)'], ['MePtBu2PdCl2', 'PdCl2(MePtBu2)'], ['PtBu3PdCl', 'PdCl(PtBu3)'], ['PtBu3AuCl', 'AuCl(PtBu3)'], ['iPrPtBu2PdCl', 'PdCl(iPrPtBu2)'], ['(o-Tol)PtBu2PdCl', 'PdCl(PtBu2(o-Tol))']])('%s holds no platinum', (label, as) => {
    expect(saved(label)).not.toMatch(/\[Pt/);
    expect(saved(label)).toBe(saved(as));
  });
  it.each([['PdClPhPtBu2(Me)', 'Pd(Ph)Cl(PtBu2Me)'], ['PdClMePtBu2(Ph)', 'Pd(Me)Cl(PtBu2Ph)'], ['PdMePtBu2(Cy)', 'PdMe(PtBu2Cy)'], ['AuPtBu2(Ad)Cl', 'AuCl(P(tBu)2(Ad))'], ['AuPtBu2(iPr)Cl', 'AuCl(P(tBu)2(iPr))'], ['PdClPhPtBu2Me', 'Pd(Ph)Cl(PtBu2Me)'], ['PdMePtBu2Cy', 'PdMe(PtBu2Cy)'], ['PdClMePtBu2Ph', 'Pd(Me)Cl(PtBu2Ph)']])('%s keeps its own aryl or alkyl on the metal', (label, as) => expect(saved(label)).toBe(saved(as)));
  it.each(['PtBu2(dppe)', 'PtBu2Ph2', 'PtPhBu2', 'PhPtBu2(dppe)'])('%s is still platinum', (label) => expect(saved(label)).toMatch(/\[Pt/));
});

describe('ligands counted with no brackets', () => {
  it.each([['AuMe2S', 'Au(SMe2)'], ['PtMe2S', 'Pt(SMe2)'], ['IrEt2OAc2', 'IrEt2(OAc)2'], ['PdMe2OAc2', 'PdMe2(OAc)2'], ['TiNR24', 'Ti(NR2)4'], ['TiNMe24', 'Ti(NMe2)4'], ['TiNR23Cl', 'TiCl(NR2)3'], ['ClTiNR23', 'TiCl(NR2)3'], ['RuMe2S', 'Ru(SMe2)'], ['AuMe2SCl', 'AuCl(SMe2)'], ['Me2PdOAc2', 'PdMe2(OAc)2'], ['Ph3BiOAc2', 'BiPh3(OAc)2'], ['IrEt2OPiv2', 'IrEt2(OPiv)2'], ['PdMe2OTf2', 'PdMe2(OTf)2']])('%s is %s', (label, as) => {
    expect(saved(label)).toBe(saved(as));
  });
  it.each(['PdPPh2OAc2', 'PdCH2PhOAc2'])('%s puts no acetate on the phosphorus or the benzyl', (label) => expect(savedOrRefused(label)).not.toMatch(/O\[[PC]\]/));
  it.each(['AuMe2', 'PdMe2', 'TiNR2', 'IrEt2OAc'])('%s keeps its own ligands', (label) => expect(saved(label)).not.toMatch(/S|\.|refused/));
});

describe('the dimers of aluminum, gallium and indium', () => {
  // Two halides bridge the metals of Al2Cl6 (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, §7.3.1).
  it.each([['Al2Cl6', 'Al', 'Cl'], ['Al2Br6', 'Al', 'Br'], ['Ga2Cl6', 'Ga', 'Cl'], ['(AlCl3)2', 'Al', 'Cl'], ['[AlCl3]2', 'Al', 'Cl']])('%s has two bridging halides', (label, metal, halide) => {
    expect(saved(label)).toBe(`[${halide}][${metal}-]1([${halide}])[${halide}+][${metal}-]([${halide}])([${halide}])[${halide}+]1`);
  });
  it.each([['(Me2AlCl)2', 'Me2AlCl'], ['(AlMe2Cl)2', 'AlMe2Cl'], ['(AlEtCl2)2', 'AlEtCl2'], ['(GaMe2Cl)2', 'GaMe2Cl']])('%s has two bridging chlorides and its alkyls', (label) => {
    const s = saved(label);
    expect(s.match(/Cl\+/g)).toHaveLength(2);
    expect(s).not.toMatch(/AlH|GaH|CH\]/);
  });
  it.each(['(Me3Al)2', '(AlMe3)2', '[AlMe3]2'])('%s is as Al2Me6 is', (label) => expect(saved(label)).toBe(saved('Al2Me6')));
  it('Al2Me6 is two trimethylaluminums, as no file has its three-center bonds', () => expect(saved('Al2Me6')).toBe(`${saved('AlMe3')}.${saved('AlMe3')}`));
});

it('a group of many parts opens in time that grows with their number', () => {
  const file = (n: number) => `<?xml version="1.0"?><CDXML><page id="1"><group id="2">${Array.from({ length: n }, (_, i) => `<fragment id="${3 + 4 * i}"><n id="${4 + 4 * i}" p="${i % 60 * 20} ${Math.floor(i / 60) * 20}"/><n id="${5 + 4 * i}" p="${i % 60 * 20 + 10} ${Math.floor(i / 60) * 20}"/><b id="${6 + 4 * i}" B="${4 + 4 * i}" E="${5 + 4 * i}"/></fragment>`).join('')}</group></page></CDXML>`;
  let looked = 0;
  const real = Object.getOwnPropertyDescriptor(Element.prototype, 'firstElementChild')!;
  const spy = vi.spyOn(Element.prototype, 'firstElementChild', 'get').mockImplementation(function (this: Element) { if (this.nodeName === 'group') looked++; return real.get!.call(this) as Element | null; });
  try { readCdxml(file(200)); const few = looked; looked = 0; readCdxml(file(400)); expect(looked).toBeLessThan(few * 1.5 + 20); } finally { spy.mockRestore(); }
});

describe('a chain of sulfur, selenium or tellurium on a metal, its charge raised', () => {
  const onIron = (label: string, display: 'solid' | 'dative'): string => {
    const doc = new Doc();
    doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label }).id; doc.addBond(a, doc.addAtom(30, 0, 26).id, 1, display); });
    const m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock), s = m?.get_smiles() ?? 'refused';
    m?.delete();
    expect(s, label).not.toBe('refused');
    return s;
  };
  it.each([['S4²⁻', 'S42-'], ['S₅²⁻', 'S52-'], ['[S4]2-', 'S42-'], ['[S4]²⁻', 'S42-'], ['Te2²⁻', 'Te22-'], ['Se4²⁻', 'Se42-'], ['S4²-', 'S42-'], ['S4^2-', 'S42-']])('%s is saved as %s is', (label, as) => {
    for (const display of ['solid', 'dative'] as const) {
      expect(onIron(label, display)).toBe(onIron(as, display));
      expect(onIron(label, display)).not.toMatch(/H|\*/);
    }
  });
  // no source needed: three sulfurs in a chain with one minus, as the label writes the trisulfide
  it('S3⁻ keeps its one charge and no hydrogens', () => {
    expect(onIron('S3⁻', 'solid')).toBe('[S-]S[S][Fe]');
    expect(onIron('S3⁻', 'dative')).toBe('[S]S[S-]->[Fe]');
  });
  it('S3⁻ drawn out on iron has one unpaired electron, at the end of its chain, as superoxide has', () => {
    for (const [label, atoms] of [['S3⁻', 3], ['O2⁻', 2]] as const) {
      const doc = new Doc();
      let fe = 0, id = 0;
      doc.edit('Draw', () => { fe = doc.addAtom(30, 0, 26).id; id = doc.addAtom(0, 0, 6, { label }).id; doc.addBond(id, fe, 1); });
      const from = rdkit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!))!.get_molblock();
      let ids: number[] = [];
      doc.edit('Expand', () => { ids = expandWithMolblock(doc, id, from); });
      const drawn = ids.filter((i) => i >= 0).map((i) => doc.atoms.get(i)!);
      expect(drawn.map((a) => [a.charge, a.radical ?? ''])).toEqual(drawn.map((_, i) => [0, i === atoms - 1 ? 'doublet' : '']));
      expect(drawn).toHaveLength(atoms);
      expect(doc.atoms.get(fe)!.charge).toBe(-1);
    }
  });
  it('S3⁻ is drawn with its 3 lowered and its minus raised', () => {
    expect(tokenize('S3⁻').map((t) => [t.text, t.count, t.charge])).toEqual([['S', 3, '−']]);
  });
  it.each([['Se2⁻', 'Se2-'], ['Te2⁻', 'Te2-']])('%s is still one atom, as %s is', (label, as) => {
    for (const display of ['solid', 'dative'] as const) expect(onIron(label, display)).toBe(onIron(as, display));
  });
});

describe('a label of 1,900 characters is read in a moment', () => {
  // (each took 6 seconds or more, and now a third of one)
  it.each([['CN over and over', 'CN'.repeat(950)], ['a big ligand over and over', `C(${'VANOL'.repeat(380)})`]])('%s', (_, label) => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(0, 0, 6, { label }); });
    const start = performance.now();
    atomWarnings(doc, [...doc.atoms.values()][0]);
    expect(performance.now() - start).toBeLessThan(3500);
  }, 60000);
});
