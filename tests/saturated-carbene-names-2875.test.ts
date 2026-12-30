// @vitest-environment jsdom
//
// The saturated carbenes SIMes and SIPr typed as H2IMes, IMesH2, H2IPr and IPrH2 (coordinators #2875): read as IMes and IPr with two
// hydrogens on the carbon that the metal is on.
import { describe, expect, it, vi } from 'vitest';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { metalFormula } from '../src/chem/elements';
import { graphSmiles } from '../src/chem/group-smiles';
import { labelGraph, labelPieces } from '../src/chem/labels';
import { searchLigands } from '../src/chem/ligands';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const smiles = (label: string): string | null => { const g = labelGraph(label, 0); return g && graphSmiles(g); };
const formula = (label: string): string | null => { const s = readSpecies(label); return s && speciesFormula(s); };
const typed = (label: string) => {
  const doc = new Doc(), id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id);
  return { mol: toMolfile(doc, [id]).molblock.split('\n').filter((l) => /^(?: +-?\d+\.\d{4}){3} |^ *\d+ +\d+ +\d/.test(l)).map((l) => l.replace(/^(?: +-?\d+\.\d{4}){3}/, '')), count: countElectrons(doc, id).map(countSummary) };
};

describe('SIMes and SIPr by their other names', () => {
  it('are the saturated carbenes, alone', () => {
    // (1,3-bis(2,4,6-trimethylphenyl)imidazolidin-2-ylidene, PubChem CID 11228257, C21H26N2, summed as C3H4N2 and two C9H11: two CH2 in the ring and none on the carbene's carbon)
    for (const name of ['H2IMes', 'IMesH2']) {
      expect(smiles(name), name).toBe(smiles('SIMes'));
      expect(formula(name), name).toBe('C21H26N2');
    }
    for (const name of ['H2IPr', 'IPrH2']) expect(smiles(name), name).toBe(smiles('SIPr'));
  });
  it('are read as SIMes and SIPr on a metal, wherever they are in its label', () => {
    // (no source needed: each compared with the same label with the ligand's other name. The first is Grubbs's second catalyst, Scholl et al., Org. Lett. 1999, 1, 953)
    for (const label of ['RuCl2(CHPh)(SIMes)(PCy3)', '(SIMes)(PCy3)Cl2Ru=CHPh', '(SIMes)2Pd', 'Pd(SIMes)2', 'PdCl2(SIMes)', '(SIPr)AuCl', 'SIPrAuCl', 'Pd(SIPr)Cl2', '[Rh(SIPr)(cod)Cl]']) {
      const names = label.includes('SIMes') ? ['H2IMes', 'IMesH2'] : ['H2IPr', 'IPrH2'];
      for (const name of names) {
        const other = label.replace(/SI(?:Mes|Pr)/, name);
        expect(smiles(label), label).not.toBeNull();
        expect(smiles(other), other).toBe(smiles(label));
        expect(typed(other), other).toEqual(typed(label));
        expect([other, formula(other)]).toEqual([other, formula(label)]);
      }
    }
  });
  it('are read with no brackets round them, beside a halide, a metal or another ligand', () => {
    // (no source needed: each compared with the same label with the ligand's other name)
    for (const label of ['PdH2IMesCl2', 'AuClH2IMes', 'ClAuH2IPr', 'AuIPrH2OTf', 'AuIPrH2NTf2', 'AuIPrH2OH', 'AuIMesH2NCMe', 'IMesH2NiCl2', 'IMesH2OsCl2', 'IPrH2NbCl3', 'IMesH2Ni(CO)3', 'CuIMesH2OtBu']) {
      const same = label.replace(/H2I(Mes|Pr)/g, 'SI$1').replace(/I(Mes|Pr)H2/g, 'SI$1');
      expect([label, smiles(label)]).toEqual([label, smiles(same)]);
    }
    for (const two of ['IMesH2IMesH2Pd', 'H2IMesH2IMesPd']) expect(smiles(two), two).toBe(smiles('SIMesSIMesPd'));
  });
  it('have their name in a text box', () => {
    // (no source needed: a name, the same for both spellings)
    for (const name of ['H2IMes', 'IMesH2']) expect(readSpecies(name)?.name, name).toBe(readSpecies('SIMes')!.name);
    for (const name of ['H2IPr', 'IPrH2']) expect(readSpecies(name)?.name, name).toBe(readSpecies('SIPr')!.name);
    expect(readSpecies('SIMes')!.name).toContain('SIMes');
  });
  it('are not read in a hydrogen of another atom', () => {
    // (no source needed: the H2 is the carbon's, the nitrogen's or the water's)
    for (const [label, carbene] of [['CH2IMes', 'CH2(IMes)'], ['NH2IPr', 'NH2(IPr)']]) expect(smiles(label), label).toBe(smiles(carbene));
    expect(smiles('Pd(IMes)(H2O)Cl2')).toContain('C=CN');
    expect(smiles('CH2I')).toBe('[CH2]I');
    // (a ruthenium with two hydrides, and water or aniline after the ligand)
    for (const label of ['RuH2IPr', 'PdCl2IMesH2O', 'PdCl2IMesH2NPh', 'SIMesH2']) expect(metalFormula(label), label).not.toMatch(/SI(?:Mes|Pr)(?!H2)/);
  });
  it('have the 2 as a subscript, and are found in the Ligand Library', () => {
    for (const label of ['H2IMes', 'Pd(H2IMes)Cl2', '(H2IPr)AuCl', 'Pd(IMesH2)Cl2']) expect(labelPieces(label, undefined).some((p) => p.sub && p.text === '2'), label).toBe(true);
    for (const label of ['Pd(H2IMes)Br', '(IMesH2)AuCl']) expect(labelPieces(label, undefined).filter((p) => p.sub).map((p) => p.text), label).toEqual(['2']);
    expect(searchLigands('H2IMes').map((l) => l.id)).toEqual(['simes']);
    expect(searchLigands('H2IPr').map((l) => l.id)).toEqual(['sipr']);
  });
});
