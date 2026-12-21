// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { labelGraph, tokenize } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { groupGraph, selectedGroup } from '../src/chem/group-smiles';
import { groupFormula } from '../src/chem/group-formula';
import { labelSmiles, expandWithMolblock } from '../src/chem/expand';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { writeCdxml } from '../src/io/cdxml-write';

// PubChem compound records for triphenylphosphine (C18H15P), ethylenediamine
// (C2H8N2), 1,5-cyclooctadiene (C8H12) and tri-tert-butylphosphine (C12H27P).
// Neutral ligands retain their hydrogens on coordination. See Inorganic Chemistry,
// 5th ed., section 13.3.1, Table 13.1, neutral donor ligands.
describe('coordination labels, #1425', () => {
  it('reads the same complex with the phosphines first or in brackets', () => {
    for (const label of ['(PPh3)2PdCl2', '(Ph3P)2PdCl2', 'PdCl2[P(Ph)3]2']) {
      expect(labelTip(label, [1])?.formula, label).toBe('C36H30Cl2P2Pd');
      const sp = readSpecies(label);
      expect(sp, label).toBeTruthy();
      expect(speciesFormula(sp!), label).toBe('C36H30Cl2P2Pd');
    }
    expect(labelTip('Pd(PtBu3)2', [1])?.formula).toBe('C24H54P2Pd');
    expect(labelGraph('Pd(PtBu3)2', 0)?.atoms.some((a) => a.z === 78)).toBe(false);
  });

  it('distinguishes COD in a metal complex from a deuterated organic formula', () => {
    // PubChem, chloro(1,5-cyclooctadiene)rhodium(I) dimer, C16H24Cl2Rh2.
    expect(labelTip('[Rh(COD)Cl]2', [1])?.formula).toBe('C16H24Cl2Rh2');
    expect(labelTip('RHCL(COD)', [1])?.formula).toBe('C8H12ClRh');
    expect(tokenize('PhCOD').map((t) => t.text)).toEqual(['Ph', 'C', 'O', 'D']);
    expect(tokenize('RhCl(COD)').some((t) => t.text === 'COD')).toBe(true);
  });

  it('uses donor bonds in pictures, expansion, groups and CDXML', () => {
    expect(labelTip('en', [0])?.smiles).toContain('*<-');
    expect(labelTip('PPh3', [0])?.smiles).toContain('*<-');
    const d = new Doc();
    let id = 0;
    d.edit('Draw', () => { id = d.addAtom(0, 0, 6, { label: 'PtCl2(en)' }).id; });
    expect(labelSmiles(d.atoms.get(id)!, 0)).toMatch(/<-|->/);
    const g = groupGraph(d, new Set([id]), id)!;
    expect(groupFormula(g, 0)).toBe('C2H8Cl2N2Pt');
    expect(g.bonds.filter((b) => b.order === 9)).toHaveLength(2);
    expect(selectedGroup(d, [id])).toHaveProperty('error');
    const xml = writeCdxml(d);
    expect(xml.match(/Order="dative"/g)).toHaveLength(2);
    expect(xml).toContain('NumHydrogens="2"');
  });

  it('keeps the donor first when a line was drawn from the metal', () => {
    const d = new Doc();
    let pt = 0, en = 0;
    d.edit('Draw', () => {
      pt = d.addAtom(0, 0, 78).id;
      en = d.addAtom(20, 0, 6, { label: 'en' }).id;
      d.addBond(pt, en);
    });
    const g = groupGraph(d, new Set([pt, en]), pt)!;
    expect(g.bonds.some((b) => b.order === 9 && g.atoms[b.a].z === 7 && g.atoms[b.b].z === 78)).toBe(true);
    expect(writeCdxml(d)).toContain('Order="dative"');
  });

  it('keeps a V3000 coordination bond when expanding a label', () => {
    // BIOVIA CTfile Formats 2020, V3000 bond type 9, donor first.
    const mb = ['', 'Example', '', '  0  0  0  0  0  0  0  0  0  0999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 Pt 0 0 0 0', 'M  V30 2 N 1 0 0 0', 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', 'M  V30 1 9 2 1', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END'].join('\n');
    const d = new Doc();
    d.edit('Expand', () => { expandWithMolblock(d, d.addAtom(0, 0, 6, { label: 'Pt(NH3)' }).id, mb); });
    expect([...d.bonds.values()].map((b) => b.display)).toEqual(['dative']);
  });
});
