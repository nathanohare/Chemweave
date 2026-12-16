// Mediums from the outside review of #1095 (coordinators #1142). Structures are textbook ones:
// the tolyl and cyclooctadiene isomers (IUPAC Nomenclature of Organic Chemistry, 2013
// Recommendations, P-29.6 and P-31.1.4); chelating phosphines (dppe, Xantphos), salen and the
// nitrile, carbonyl and cod complexes as classed in Hartwig, Organotransition Metal Chemistry
// (University Science Books, 2010), ch. 2 and 4, and Green, J. Organomet. Chem. 1995, 500, 127.
// Donor atoms: pyrazine and 1,4-dioxane bond one metal by one N or O (and bridge two, one each),
// 2,2'-bipyrimidine chelates by one N of each ring, and dba binds Pd(0) by its C=C, not its C=O
// (Hartwig, as above, ch. 2); PNP pincers bond by both P and the pyridine N (Gunanathan and Milstein,
// Chem. Rev. 2014, 114, 12024); PHOX by its P and its oxazoline N (Helmchen and Pfaltz, Acc. Chem.
// Res. 2000, 33, 336); a phosphine oxide's P(V) keeps no lone pair to give.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { addNicknames, labelGraph, nameStandsForGroup, removeNickname } from '../src/chem/labels';
import { givenPairs } from '../src/chem/given-pairs';
import { Doc } from '../src/model';
import { expandWithMolblock } from '../src/chem/expand';
import { readSpecies, speciesSmiles } from '../src/chem/species';
import { smilesMolblock } from '../src/chem/smiles-molfile';
import { addMolfile, readMolfile } from '../src/io/chem-formats';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';

describe('a contracted label stands for its name only when the group kept is the same structure', () => {
  it('Tol over m-tolyl is read by its group, not as p-tolyl', () => {
    expect(nameStandsForGroup({ label: 'Tol', group: 'c1ccc(C)cc1' })).toBe(true);
    // (the same group written another way: Kekulé)
    expect(nameStandsForGroup({ label: 'Tol', group: 'C1=CC=C(C)C=C1' })).toBe(true);
    expect(nameStandsForGroup({ label: 'Tol', group: 'c1cccc(C)c1' })).toBe(false);
    // (o-tolyl under p-Tol)
    expect(nameStandsForGroup({ label: 'p-Tol', group: 'c1ccccc1C' })).toBe(false);
  });
  it('COD over 1,4-cyclooctadiene is not 1,5-cyclooctadiene', () => {
    expect(nameStandsForGroup({ label: 'COD', group: 'C1=CCCC=CCC1' })).toBe(true);
    expect(nameStandsForGroup({ label: 'COD', group: 'C1=CCC=CCCC1' })).toBe(false);
  });
});

describe('Expand Label of a contracted chelate over another group with the same donor atoms', () => {
  // a V2000 molfile (BIOVIA CTfile Formats): atoms as [symbol, x, y], bonds as [from, to, order], from 1
  const molfile = (atoms: [string, number, number][], bonds: [number, number, number][]) => [
    '', '  test', '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([s, x, y]) => `${x.toFixed(4).padStart(10)}${(-y).toFixed(4).padStart(10)}${'0.0000'.padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(o).padStart(3)}  0`),
    'M  END',
  ].join('\n');
  it('dmpe under the label dppe is bonded to the metal by both phosphorus atoms (both L donors)', () => {
    const doc = new Doc();
    let pd!: ReturnType<Doc['addAtom']>, lab!: ReturnType<Doc['addAtom']>;
    doc.edit('e', () => {
      pd = doc.addAtom(0, 0, 46);
      lab = doc.addAtom(40, 0, 6, { label: 'dppe', group: 'P(C)(C)CCP(C)C' });
      doc.addBond(pd.id, lab.id, 1);
    });
    expect(nameStandsForGroup(lab)).toBe(false);
    // *–P(CH3)2–CH2–CH2–P(CH3)2, the * standing for the metal
    const mb = molfile([['*', 0, 0], ['P', 1, 0], ['C', 1.5, -0.87], ['C', 2, 0], ['C', 1.5, 0.87], ['C', 1.5, 1.87], ['P', 1, 2.5], ['C', 0.5, 3.37], ['C', 0, 2.5]],
      [[1, 2, 1], [2, 3, 1], [2, 4, 1], [2, 5, 1], [5, 6, 1], [6, 7, 1], [7, 8, 1], [7, 9, 1]]);
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab.id, mb); });
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    const donors = toPd.map((b) => doc.atoms.get(b.a1 === pd.id ? b.a2 : b.a1)!.z);
    expect(donors).toEqual([15, 15]);
    expect(toPd.filter((b) => b.display === 'dative')).toHaveLength(1);
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  const expanded = (label: string, group: string) => {
    const doc = new Doc();
    let pd!: ReturnType<Doc['addAtom']>, lab!: ReturnType<Doc['addAtom']>;
    doc.edit('e', () => {
      pd = doc.addAtom(0, 0, 46);
      lab = doc.addAtom(40, 0, 6, { label, group });
      doc.addBond(pd.id, lab.id, 1);
    });
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab.id, smilesMolblock(RDKit, `*${group}`)!); });
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    return toPd.map((b) => `${doc.atoms.get(b.a1 === pd.id ? b.a2 : b.a1)!.z}${b.display === 'dative' ? '>' : ''}`).sort();
  };
  it('a Xantphos with one tolyl group is bonded by its second P, not the ether O of the xanthene', () => {
    expect(expanded('Xantphos', 'P(c1ccc(C)cc1)(c1ccccc1)c1cccc2c1Oc1c(P(c3ccccc3)c3ccccc3)cccc1C2(C)C')).toEqual(['15', '15>']);
  });
  it('a salen (two X sites) over a methyl salen keeps its one bond: its phenolate O would need its H taken off', () => {
    expect(expanded('salen', 'Oc1ccc(C)cc1C=NCCN=Cc1ccccc1O')).toEqual(['8']);
  });
  it('keeps the chelate on a bold or wedged single bond, but not on an ionic one', () => {
    const on = (display: 'bold' | 'ionic') => {
      const doc = new Doc();
      let pd!: ReturnType<Doc['addAtom']>, lab!: ReturnType<Doc['addAtom']>;
      doc.edit('e', () => {
        pd = doc.addAtom(0, 0, 46);
        lab = doc.addAtom(40, 0, 6, { label: 'dppe', group: 'P(C)(C)CCP(C)C' });
        doc.addBond(pd.id, lab.id, 1, display);
      });
      doc.edit('Expand Label', () => { expandWithMolblock(doc, lab.id, smilesMolblock(RDKit, '*P(C)(C)CCP(C)C')!); });
      return [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id).length;
    };
    expect(on('bold')).toBe(2);
    expect(on('ionic')).toBe(1);
  });
  // (TsDPEN binds as an amide by its NTs, X, and as an amine by its NH2, L: Noyori & Hashiguchi, Acc. Chem. Res. 1997, 30, 97)
  it('an LX chelate joined by its X site (a Ms variant of TsDPEN by its NMs) is bonded by its NH2 too, which keeps its H', () => {
    expect(expanded('TsDPEN', 'N(C(C(N)c1ccccc1)c1ccccc1)S(=O)(=O)C')).toEqual(['7', '7>']);
  });
  it('an 8-hydroxyquinoline joined by a dative arrow from its N still leaves its OH unbonded', () => {
    const doc = new Doc();
    let pd!: ReturnType<Doc['addAtom']>, lab!: ReturnType<Doc['addAtom']>;
    const group = 'n1cccc2cc(C)cc(O)c12';
    doc.edit('e', () => {
      pd = doc.addAtom(0, 0, 46);
      lab = doc.addAtom(40, 0, 6, { label: '8-HQ', group });
      doc.addBond(pd.id, lab.id, 1, 'dative');
    });
    doc.edit('Expand Label', () => { expandWithMolblock(doc, lab.id, smilesMolblock(RDKit, group)!); });
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    expect(toPd.map((b) => doc.atoms.get(b.a1 === pd.id ? b.a2 : b.a1)!.z)).toEqual([7]);
  });
  it('never bonds a phosphine oxide P, which has no lone pair left', () => {
    // dppe monoxide under dppe: the P=O phosphorus is P(V)
    expect(expanded('dppe', 'P(C)(C)CCP(=O)(C)C')).toEqual(['15']);
  });
});

describe('Expand Label on a text box with a metal salt and neutral ligands in brackets', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  it('draws PdCl2(MeCN)2 as one complex, each MeCN bonded to Pd by a dative bond', () => {
    const sp = readSpecies('PdCl2(MeCN)2')!;
    expect(sp).not.toBeNull();
    const smi = speciesSmiles(sp);
    expect(smi).not.toContain('.');
    const doc = new Doc();
    doc.edit('e', () => { addMolfile(doc, smilesMolblock(RDKit, smi)!, 0, 0); });
    const pd = [...doc.atoms.values()].find((a) => a.z === 46)!;
    const toPd = [...doc.bonds.values()].filter((b) => b.a1 === pd.id || b.a2 === pd.id);
    // two Pd–Cl bonds and two N→Pd dative bonds (the N's lone pair), bis(acetonitrile)palladium(II) chloride
    expect(toPd.filter((b) => b.display === 'dative').map((b) => doc.atoms.get(b.a1)!.z)).toEqual([7, 7]);
    expect(toPd.filter((b) => b.display !== 'dative')).toHaveLength(2);
  });
  it('bonds carbon monoxide by its C, and keeps a complex in an adduct', () => {
    expect(speciesSmiles(readSpecies('Fe(CO)5')!)).not.toContain('.');
    // (the CH2Cl2 of crystallization stays apart; the complex is one molecule)
    expect(speciesSmiles(readSpecies('PdCl2(MeCN)2·CH2Cl2')!).split('.')).toHaveLength(2);
  });
  it('leaves a π ligand (cod) free rather than bonding it wrongly, and bonds dppf by both P', () => {
    // (a dative bond from one alkene carbon would misstate η2,η2-cod)
    expect(speciesSmiles(readSpecies('Ni(cod)2')!)).not.toContain('<-');
    // (dppf, whose iron is written apart, chelates by both P: coordinators batch #1181; Hartwig, as above, ch. 2)
    expect(speciesSmiles(readSpecies('PdCl2(dppf)')!).match(/<-/g)).toHaveLength(2);
    // (a π ligand left free does not take the carbonyls' bonds with it: Mo(CO)4(nbd))
    expect(speciesSmiles(readSpecies('Mo(CO)4(nbd)')!).match(/<-|->/g)).toHaveLength(4);
  });
  // the dative bonds of a species as drawn: donor element, by metal-bonded atom
  const donors = (text: string) => {
    const smi = speciesSmiles(readSpecies(text)!);
    const doc = new Doc();
    doc.edit('e', () => { addMolfile(doc, smilesMolblock(RDKit, smi)!, 0, 0); });
    return [...doc.bonds.values()].filter((b) => b.display === 'dative').map((b) => doc.atoms.get(b.a1)!.z).sort((x, y) => x - y);
  };
  it('bonds a one-site ligand by one atom, however many N or O it has (pyrazine, dioxane)', () => {
    // each a monodentate L ligand here (one M–N or M–O bond in its drawing)
    expect(donors('PdCl2(pyz)2')).toEqual([7, 7]);
    expect(donors('PdCl2(dioxane)2')).toEqual([8, 8]);
    // (2,2'-bipyrimidine chelates by two N, one in each ring, closing a five-membered ring with the metal)
    expect(donors('PdCl2(bpm)')).toEqual([7, 7]);
  });
  it('leaves dba free rather than bonding its carbonyl O (it binds by its C=C)', () => {
    expect(donors('Pd(dba)2')).toEqual([]);
  });
  it('bonds a PNP pincer by both P and its pyridine N, and PHOX by its P and its oxazoline N', () => {
    expect(donors('PdCl2(iPr-PNP)')).toEqual([7, 15, 15]);
    expect(donors('PdCl2(iPr-PHOX)')).toEqual([7, 15]);
  });
  it('draws a complex with more rings than SMILES ring numbers reach as its parts, so it can still be expanded', () => {
    // (33 PPh3, 99 rings: still drawn as the complex)
    expect(speciesSmiles(readSpecies('Pd(PPh3)33')!)).toContain('<-');
    const smi = speciesSmiles(readSpecies('Pd(PPh3)34')!);
    expect(smi).not.toMatch(/%\d{3}/);
    expect(smilesMolblock(RDKit, smi)).toBeTruthy();
  });
});

describe('a label on a metal written as a formula gets the same coordination bonds in its file as the text box', () => {
  const fileDonors = (text: string) => {
    const g = givenPairs(labelGraph(text, 0)!, text, { files: true })!;
    return g.bonds.filter((b) => b.order === 9).map((b) => g.atoms[b.a].z).sort((x, y) => x - y);
  };
  it('one N of each pyrazine; both P and the N of a PNP pincer; the P and N of PHOX', () => {
    expect(fileDonors('PdCl2(pyz)2')).toEqual([7, 7]);
    expect(fileDonors('PdCl2(iPr-PNP)')).toEqual([7, 15, 15]);
    expect(fileDonors('PdCl2(iPr-PHOX)')).toEqual([7, 15]);
    // (a ligand with no drawing of its own keeps the old rule: both N of en)
    expect(fileDonors('PtCl2(en)')).toEqual([7, 7]);
  });
  // (dba binds Pd(0) by a C=C, side-on, not by its carbonyl O: Hartwig 2010, ch. 2)
  it('no carbonyl O of dba bonded to Pd: dba binds by its C=C, as the text box leaves it free', () => {
    expect(fileDonors('Pd(dba)2')).toEqual([]);
    expect(fileDonors('Pd2(dba)3')).toEqual([]);
    expect(fileDonors('Pd(dba)2(PPh3)')).toEqual([15]);
  });
  it('a file saved before, with a bond from every N of each pyrazine, reads back as the label', () => {
    const label = 'PdCl2(pyz)2';
    const d = new Doc();
    d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label }); d.addBond(me.id, x.id, 1); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
    expect(readMolfile(block)?.atoms.map((a) => a.sym)).toEqual(['C', label]);
    // (as before: a coordination bond from the other N of each pyrazine too)
    const lines = block.split('\n');
    const words = lines.map((l) => l.split(/\s+/));
    const pd = words.find((w) => w[1] === 'V30' && w[3] === 'Pd')!.map(Number)[2];
    const bonded = new Set(words.filter((w) => w[1] === 'V30' && w[3] === '9').map((w) => +w[4]));
    const others = words.filter((w) => w[1] === 'V30' && /^\d+$/.test(w[2]) && w[3] === 'N' && !bonded.has(+w[2])).map((w) => +w[2]);
    expect(others).toHaveLength(2);
    const counts = lines.findIndex((l) => l.startsWith('M  V30 COUNTS'));
    const nb = +lines[counts].split(/\s+/)[4];
    lines[counts] = lines[counts].replace(/^(M {2}V30 COUNTS \d+ )(\d+)/, (_, a) => `${a}${nb + 2}`);
    lines.splice(lines.indexOf('M  V30 END BOND'), 0, ...others.map((n, k) => `M  V30 ${nb + 1 + k} 9 ${n} ${pd}`));
    expect(readMolfile(lines.join('\n'))?.atoms.map((a) => a.sym)).toEqual(['C', label]);
  });
  it('the label tip draws dba free beside the Pd, not dropped', () => {
    const tip = labelTip('Pd(dba)2')!;
    expect(tip.smiles.split('.')).toHaveLength(3);
    expect(tip.smiles).not.toContain('<-');
  });
  it('a file with dba, saved now or saved with a bond from its carbonyl O as before, reads back as the label', () => {
    // (with PPh3 beside it, so the file has coordination bonds and is written as V3000)
    const label = 'Pd(dba)(PPh3)2';
    const d = new Doc();
    d.bulk(() => { const me = d.addAtom(0, 0, 6), x = d.addAtom(30, 0, 6); d.updateAtom(x.id, { label }); d.addBond(me.id, x.id, 1); });
    const block = toMolfile(d, new Set(d.atoms.keys()), '', { files: true }).molblock;
    expect((block.match(/^M {2}V30 \d+ 9 /gm) ?? []).length).toBe(2);
    expect(readMolfile(block)?.atoms.map((a) => a.sym)).toEqual(['C', label]);
    // (as before: a coordination bond from the carbonyl O to the Pd too)
    const lines = block.split('\n');
    const atom = (sym: string) => lines.map((l) => l.split(/\s+/)).filter((w) => w[1] === 'V30' && /^\d+$/.test(w[2]) && w[3] === sym).map((w) => +w[2]);
    const pd = atom('Pd')[0], os = atom('O');
    expect(os).toHaveLength(1);
    const counts = lines.findIndex((l) => l.startsWith('M  V30 COUNTS'));
    const nb = +lines[counts].split(/\s+/)[4];
    lines[counts] = lines[counts].replace(/^(M {2}V30 COUNTS \d+ )(\d+)/, (_, a) => `${a}${nb + 1}`);
    lines.splice(lines.indexOf('M  V30 END BOND'), 0, `M  V30 ${nb + 1} 9 ${os[0]} ${pd}`);
    expect(readMolfile(lines.join('\n'))?.atoms.map((a) => a.sym)).toEqual(['C', label]);
  });
});

describe('a contracted label over a group of more than 300 atoms', () => {
  it('is still compared atom by atom: a chain joined at its second carbon is not the chain joined at its end', () => {
    const label = '(CH2)300CH3';
    expect(nameStandsForGroup({ label, group: 'C'.repeat(301) })).toBe(true);
    expect(nameStandsForGroup({ label, group: `C(C)${'C'.repeat(299)}` })).toBe(false);
  });
  it('tells apart a three-armed alkyl joined at the end of one arm or another (the same atoms and bonds)', () => {
    // arms of 99, 100 and 101 carbons on one carbon: 301 atoms either way
    const arm = (n: number) => 'C'.repeat(n);
    const byFirst = `${arm(99)}C(${arm(100)})${arm(101)}`;
    const bySecond = `${arm(100)}C(${arm(99)})${arm(101)}`;
    addNicknames({ Zarm: byFirst });
    try {
      expect(nameStandsForGroup({ label: 'Zarm', group: byFirst })).toBe(true);
      expect(nameStandsForGroup({ label: 'Zarm', group: bySecond })).toBe(false);
    } finally { removeNickname('Zarm'); }
  });
});

describe('a contracted label over a ring that joins the structure by a ring atom', () => {
  // (pyrrole's N has no double bond: its lone pair is part of the aromatic sextet; Clayden, Organic Chemistry, 2nd ed., ch. 29)
  it('reads an N-pyrrolyl group the same written aromatic or alternating (the N joins, so it has no double bond)', () => {
    addNicknames({ Zpyl: 'n1cccc1' });
    try {
      expect(nameStandsForGroup({ label: 'Zpyl', group: 'N1C=CC=C1' })).toBe(true);
      expect(nameStandsForGroup({ label: 'Zpyl', group: 'n1cccc1' })).toBe(true);
      // (a 2-pyrrolyl joins by a C: another group)
      expect(nameStandsForGroup({ label: 'Zpyl', group: 'c1ccc[nH]1' })).toBe(false);
    } finally { removeNickname('Zpyl'); }
  });
  it('still reads bpy and phen, joined by a pyridine N\'s lone pair, the same written aromatic or alternating', () => {
    expect(nameStandsForGroup({ label: 'bpy', group: 'n1ccccc1c1ccccn1' })).toBe(true);
    expect(nameStandsForGroup({ label: 'phen', group: 'n1cccc2c1c1ncccc1cc2' })).toBe(true);
  });
});

describe('a contracted label over a group of many separate parts', () => {
  it('is compared quickly: the lone atoms are matched last, after the parts that differ', () => {
    // (a nickname of a thousand lone chloride ions and a cyclohexane, against as many and two cyclopropanes)
    addNicknames({ Zparts: `C.${'[Cl-].'.repeat(1000)}C1CCCCC1` });
    try {
      const start = performance.now();
      expect(nameStandsForGroup({ label: 'Zparts', group: `C.${'[Cl-].'.repeat(1000)}C1CC1.C1CC1` })).toBe(false);
      // (about 450 ms before, matching the lone ions first; a few ms now)
      expect(performance.now() - start).toBeLessThan(200);
    } finally { removeNickname('Zparts'); }
  });
});

describe('a contracted label over a large symmetric group', () => {
  // a tree of quaternary carbons, three branches at each, four levels deep (121 C)
  const tree = (depth: number): string => (depth ? `C(${tree(depth - 1)})(${tree(depth - 1)})${tree(depth - 1)}` : 'C');
  it('is compared quickly, and one leaf moved still tells them apart', () => {
    const t = tree(4);
    // (the same tree written with its branches in another order, and with one leaf carbon moved down a level)
    const reordered = `C(${tree(3)})(C(${tree(2)})(${tree(2)})${tree(2)})${tree(3)}`;
    const moved = t.replace(/C\(C\)\(C\)C$/, 'C(C)(CC)');
    addNicknames({ Ztree: t });
    try {
      const start = performance.now();
      expect(nameStandsForGroup({ label: 'Ztree', group: reordered })).toBe(true);
      expect(nameStandsForGroup({ label: 'Ztree', group: moved })).toBe(false);
      expect(performance.now() - start).toBeLessThan(5000);
    } finally { removeNickname('Ztree'); }
  });
});
