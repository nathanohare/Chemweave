// @vitest-environment jsdom

// What the reviews of the merge of #1848 and #1852 with staging found: each label was read as another structure with no warning.
// No source needed: each SMILES is what the label's text writes out; KPtCl3(C2H4) is Zeise's salt, a textbook compound.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { atomWarnings } from '../src/chem/warnings';
import { addNicknames, isReservedNickname, isocyanideLabel, labelDonates, noPairWithBond } from '../src/chem/labels';
import { Doc } from '../src/model';

interface Mol { get_smiles(): string }
let RDKit: { get_mol(text: string): Mol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

async function read(label: string, z = 0): Promise<{ smiles: string; flagged: boolean }> {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label });
    id = a.id;
    if (z) doc.addBond(a.id, doc.addAtom(-14, 0, z).id);
  });
  const [s] = await structures(doc) as unknown as { smiles: string | null }[];
  return { smiles: s?.smiles ? RDKit.get_mol(s.smiles)!.get_smiles() : '', flagged: atomWarnings(doc, doc.atoms.get(id)!).length > 0 };
}
const reads = async (label: string, smiles: string, z = 0) => expect([label, await read(label, z)]).toEqual([label, { smiles: RDKit.get_mol(smiles)!.get_smiles(), flagged: false }]);
const flags = async (label: string, z = 0) => expect([label, z, (await read(label, z)).flagged]).toEqual([label, z, true]);

describe('a phosphate group written before its metal', () => {
  it('is read as with the metal first, not as the acid beside a hydride', async () => {
    await reads('((EtO)2PO2)PdCl', 'CCOP(=O)(OCC)O[Pd]Cl');
    await reads('(H2PO4)K', 'O=P([O-])(O)O.[K+]');
    await reads('(O2P(OEt)2)Na', 'CCOP(=O)([O-])OCC.[Na+]');
    await reads('(S2P(OEt)2)NiCl', 'CCOP(=S)(OCC)S[Ni]Cl');
  });
});

describe('(NC) in brackets', () => {
  it('is a nitrile all round in a label that starts with one', async () => {
    await reads('(NC)2C=C(NC)2', 'N#CC(C#N)=C(C#N)C#N');
    await reads('(NC)CH2CH2(NC)', 'N#CCCC#N');
    await reads('(NC)C6H4(NC)', 'N#Cc1ccc(C#N)cc1');
  });
  it('is the cyanide on an alkali metal, and is not read on a carbon that a metal has', async () => {
    await reads('Li(NC)', '[Li+].[C-]#N');
    await reads('Na(NC)', '[Na+].[C-]#N');
    for (const label of ['CuCH2(NC)', 'LiCH2(NC)']) await flags(label, 6);
  });
});

describe('ethylene in brackets', () => {
  it('is not a vinyl anion on an alkali metal, nor an ethyl on boron or silicon', async () => {
    for (const label of ['K(C2H4)PtCl3', 'B(C2H4)', 'Si(C2H4)']) await flags(label);
    await reads('(CH2=CH2)', 'C=C');
  });
});

describe('labels given hydrogens they do not show', () => {
  it('are flagged or not read', async () => {
    await flags('((Me3Si)2N)2Ge', 46);
    for (const label of ['Na(HSO2)', '((Me2N)3P)K']) await flags(label, 46);
  });
});

describe('(NC) where the outside review found it read or thrown', () => {
  it('after a bracketed acyl or ester is flagged, not an isocyanide', async () => {
    for (const label of ['(C(=O)Me)(NC)', '(CO2Me)(NC)']) await flags(label, 6);
  });
  it('after a chain too long to read throws nothing', () => {
    for (const label of ['Me((CH2)2001)(NC)', 'Me((CH2)2001)NC']) {
      expect(() => isocyanideLabel(label)).not.toThrow();
      expect(() => labelDonates(label)).not.toThrow();
    }
  });
});

describe('ethylene with an alkali metal, and a nickname NC', () => {
  it('leaves a salt it would read with a covalent alkali metal unread', async () => {
    for (const label of ['PtCl3(CH2=CH2)K', '(H2C=CH2)KPtCl3', 'K((C2H4)PtCl3)', 'K((CH2=CH2)PtCl3)']) await flags(label);
  });
  it('a nickname can\'t take the place of the isocyano group', () => {
    expect(addNicknames({ NC: 'C1CCCCC1' })).toEqual([]);
    expect(isReservedNickname('NC')).toBe(true);
  });
});

describe('a lithiomethyl beside an ethylene on platinum', () => {
  it('is still read', async () => {
    expect((await read('LiCH2PtCl(C2H4)')).smiles).not.toBe('');
  });
});

describe('what the fix check found', () => {
  it('leaves a ligand written after the ethylene without brackets unread, and reads the salts beside a ring', async () => {
    for (const label of ['KPtCl3(C2H4)PPh3', 'KPtCl3(C2H4)NH3', 'KPtCl3(C2H4)H2O']) await flags(label);
    for (const label of ['KPtCl3(C2H4)(NH3)', 'NaCpPt(C2H4)']) expect((await read(label)).smiles, label).not.toBe('');
  });
  it('does not wait on a long label of (NC) groups after a double bond', () => {
    const start = performance.now();
    noPairWithBond(`C=C${'(NC)'.repeat(8000)}`, 1);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
