// @vitest-environment jsdom
// Adducts of main-group halides written in one label, AlCl3(OEt2) or SnCl4(THF)2: the file they are saved to, and their
// electron count. Coordination issue 2440, found in the outside review of pull request #1827.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons, countSummary, countTable, selectedComplex } from '../src/chem/electrons';
import { toMolfile } from '../src/chem/molfile';
import { molfileToSave, readKet, readMolfile, readMrv, writeKetFile, writeMrvFile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

type Mol = { get_smiles(): string; delete(): void };
let engine: { get_mol(text: string): Mol | null };
beforeAll(async () => { engine = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof engine>)(); });

const labelled = (label: string): Doc => { const doc = new Doc(); doc.edit('Draw', () => { doc.addAtom(0, 0, 6, { label }); }); return doc; };
const file = (doc: Doc): string => molfileToSave(doc, [...doc.atoms.keys()]).molblock;
const smilesOf = (text: string): string | null => { const m = engine.get_mol(text); const s = m?.get_smiles() ?? null; m?.delete(); return s; };
/** The structure as the engine writes it. */
const same = (smiles: string): string => smilesOf(smiles)!;

describe('an adduct in one label, saved', () => {
  // no source needed: each is the label's own atoms, a pair given to the metal written with the charges of an ate complex
  it.each([
    ['AlCl3(OEt2)', 'CC[O+](CC)[Al-](Cl)(Cl)Cl'],
    ['SnCl4(THF)2', 'Cl[Sn-2](Cl)(Cl)(Cl)([O+]1CCCC1)[O+]1CCCC1'],
    ['BeCl2(OEt2)2', 'CC[O+](CC)[Be-2](Cl)(Cl)[O+](CC)CC'],
    ['AlH3(NMe3)', 'C[N+](C)(C)[AlH3-]'],
    ['AlMe3(py)', 'C[Al-](C)(C)[n+]1ccccc1'],
    ['InCl3(THF)3', 'Cl[In-3](Cl)(Cl)([O+]1CCCC1)([O+]1CCCC1)[O+]1CCCC1'],
    ['AlCl3(CO)', '[O+]#C[Al-](Cl)(Cl)Cl'],
  ])('%s is a file other programs read, and the label when opened again', (label, smiles) => {
    const text = file(labelled(label));
    expect(smilesOf(text)).toBe(same(smiles));
    expect(readMolfile(text)!.atoms.map((a) => a.sym)).toEqual([label]);
  });

  // no source needed: the same rule, with the ion's own charge kept in the sum
  it.each([
    ['[Be(H2O)4]2+', '[OH2+][Be-2]([OH2+])([OH2+])[OH2+]'],
    ['Al(H2O)63+', '[OH2+][Al-3]([OH2+])([OH2+])([OH2+])([OH2+])[OH2+]'],
    ['[SnCl5(THF)]-', 'Cl[Sn-2](Cl)(Cl)(Cl)(Cl)[O+]1CCCC1'],
    ['SnCl3(THF)2+', 'Cl[Sn-](Cl)(Cl)([O+]1CCCC1)[O+]1CCCC1'],
    ['SnMe3(py)+', 'C[Sn](C)(C)[n+]1ccccc1'],
    ['AlCl4(THF)-', 'Cl[Al-2](Cl)(Cl)(Cl)[O+]1CCCC1'],
  ])('the ion %s is a file other programs read, and the label when opened again', (label, smiles) => {
    const text = file(labelled(label));
    expect(smilesOf(text)).toBe(same(smiles));
    expect(readMolfile(text)!.atoms.map((a) => [a.sym, a.charge ?? 0])).toEqual([[label, 0]]);
  });

  it('keeps a charge set beside the label', () => {
    // no source needed: the label and charge given
    for (const [label, charge] of [['Be(H2O)4', 2], ['SnCl5(THF)', -1], ['SnCl3(THF)2', 1]] as const) {
      const doc = labelled(label);
      doc.edit('Charge', () => { [...doc.atoms.values()][0].charge = charge; });
      const text = file(doc);
      expect(smilesOf(text), label).not.toBeNull();
      expect(readMolfile(text)!.atoms.map((a) => [a.sym, a.charge]), label).toEqual([[label, charge]]);
    }
  });

  it('writes a carbene donor with no radical left on its carbon', () => {
    // no source needed: the ligand's own atoms, its carbon with three bonds and a + charge
    for (const label of ['AlCl3(IMes)', 'GaCl3(IPr)', 'BeCl2(IMes)2']) {
      const text = file(labelled(label));
      expect(text, label).not.toMatch(/M {2}RAD|RAD=/);
      expect(smilesOf(text), label).not.toBeNull();
      expect(readMolfile(text)!.atoms.map((a) => a.sym), label).toEqual([label]);
    }
  });

  it('writes an isocyanide adduct, M⁻–C≡N⁺', () => {
    // no source needed: the ligand's own atoms, its C⁻'s charge given to the metal
    for (const [label, smiles] of [['AlCl3(CNtBu)', 'Cl[Al-](Cl)(Cl)C#[N+]C(C)(C)C'], ['SnCl4(tBuNC)2', 'Cl[Sn-2](Cl)(Cl)(Cl)(C#[N+]C(C)(C)C)C#[N+]C(C)(C)C']]) {
      const text = file(labelled(label));
      expect(smilesOf(text), label).toBe(same(smiles));
      expect(readMolfile(text)!.atoms.map((a) => a.sym), label).toEqual([label]);
    }
  });

  // no source needed: each is the label's own atoms and hydrogens
  it.each([
    ['AlH3(CNtBu)', 'CC(C)(C)[N+]#C[AlH3-]'], ['SnH3(CNtBu)+', 'CC(C)(C)[N+]#C[SnH3]'], ['BeH2(CNtBu)2', 'CC(C)(C)[N+]#C[BeH2-2]C#[N+]C(C)(C)C'], ['AlHMe2(CNtBu)', 'CC(C)(C)[N+]#C[AlH-](C)C'],
    ['[AlH2(THF)2]+', '[H][Al+]([H])(<-O1CCCC1)<-O1CCCC1'], ['BeH(OEt2)2+', '[H][Be+](<-O(CC)CC)<-O(CC)CC'], ['GaH2(THF)2+', '[H][Ga+]([H])(<-O1CCCC1)<-O1CCCC1'], ['AlHCl(THF)2+', '[H][Al+](Cl)(<-O1CCCC1)<-O1CCCC1'],
    ['SnH2(THF)', '[H][Sn]([H])<-O1CCCC1'], ['SnHCl(THF)2', '[H][Sn](Cl)(<-O1CCCC1)<-O1CCCC1'],
  ])('the hydride %s keeps its hydrogens', (label, smiles) => {
    const text = file(labelled(label));
    // (read once more, so hydrogens written as atoms are counted on their metal)
    expect(same(smilesOf(text)!)).toBe(same(smiles));
    expect(readMolfile(text)!.atoms.map((a) => a.sym)).toEqual([label]);
  });

  it('gives the engine an isocyanide adduct it can read, for the name and the formula', () => {
    for (const [label, smiles] of [['AlCl3(CNtBu)', 'CC(C)(C)[N+]#C[Al-](Cl)(Cl)Cl'], ['AlH3(CNtBu)', 'CC(C)(C)[N+]#C[AlH3-]']]) {
      const doc = labelled(label);
      expect(smilesOf(toMolfile(doc, doc.atoms.keys()).molblock), label).toBe(same(smiles));
    }
  });

  it('keeps coordination bonds where the metal has room for them', () => {
    // no source needed: two bonds and two given pairs, four in all
    for (const label of ['ZnCl2(THF)2', 'SnCl2(THF)2', 'TiCl4(THF)2', 'MgBr2(OEt2)2']) {
      const text = file(labelled(label));
      expect(text.split('\n').filter((l) => /^M {2}V30 \d+ 9 \d+ 1$/.test(l)), label).toHaveLength(2);
      expect(smilesOf(text), label).toContain('<-');
      expect(readMolfile(text)!.atoms.map((a) => a.sym), label).toEqual([label]);
    }
  });

  // no source needed: an alkene or arene keeps all its own hydrogens beside the metal, whose halides are as typed
  it.each([
    ['AlCl3(cod)', 'C1=CCCC=CCC1.Cl[Al](Cl)Cl'],
    ['SnCl4(nbd)', 'C1=CC2C=CC1C2.Cl[Sn](Cl)(Cl)Cl'],
    ['AlCl3(p-cymene)', 'Cc1ccc(C(C)C)cc1.Cl[Al](Cl)Cl'],
    ['AlCl3(cod)(THF)', 'C1=CCCC=CCC1.Cl[Al-](Cl)(Cl)[O+]1CCCC1'],
  ])('writes %s with its alkene or arene beside the metal, no hydrogen lost', (label, smiles) => {
    const text = file(labelled(label));
    expect(smilesOf(text)).toBe(same(smiles));
    expect(readMolfile(text)!.atoms.map((a) => a.sym)).toEqual([label]);
  });

  // no source needed: the hydrogens and the charge are the ones typed
  it.each([
    ['BeH3(THF)-', '[BeH3-2][O+]1CCCC1'],
    ['SnH5(THF)-', '[SnH5-2][O+]1CCCC1'],
    ['PbH5(THF)-', '[PbH5-2][O+]1CCCC1'],
    ['SnHCl4(THF)-', 'Cl[SnH-2](Cl)(Cl)(Cl)[O+]1CCCC1'],
  ])('keeps the hydrogens of the anion %s', (label, smiles) => {
    const text = file(labelled(label));
    expect(smilesOf(text)).toBe(same(smiles));
    expect(readMolfile(text)!.atoms.map((a) => a.sym)).toEqual([label]);
  });

  it('comes back as the label from the other chemistry formats too', () => {
    for (const label of ['AlCl3(OEt2)', 'SnCl4(THF)2']) {
      const doc = labelled(label);
      const syms = (scene: { mols: { atoms: { sym: string }[] }[] } | null) => scene?.mols.flatMap((m) => m.atoms.map((a) => a.sym));
      expect(syms(readMrv(writeMrvFile(doc).text)), `${label} MRV`).toEqual([label]);
      expect(syms(readKet(writeKetFile(doc).text)), `${label} KET`).toEqual([label]);
    }
  });

  it('an alkene or arene on an adduct with a bond, or an ion, comes back as the label', () => {
    // no source needed: the label typed, with its charge, which stands beside its metal in the file
    for (const [label, bond, charge] of [['AlCl2(cod)', 1, 0], ['AlCl2(nbd)', 1, 0], ['AlCl2(p-cymene)', 1, 0], ['SnCl3(cod)', 1, 0], ['AlCl4(cod)', 0, -1], ['SnCl3(cod)', 0, 1], ['[Al(cod)(THF)3]3+', 0, 0], ['AlCl3(cod)', 0, 0], ['AlCl2(C6Me6)', 1, 0], ['AlCl2(C6Me6)', 0, 1], ['AlCl2(cot)', 1, 0], ['AlCl2(C6H6)', 1, 0], ['GaCl3(IPr)', 0, 0], ['AlCl2(CO)', 1, 0], ['AlCl2(CNtBu)', 1, 0]] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => { const m = doc.addAtom(0, 0, 6, { label, charge }).id; if (bond) doc.addBond(doc.addAtom(-20, 0, 6).id, m); });
      const back = readMolfile(molfileToSave(doc, [...doc.atoms.keys()]).molblock)!;
      expect(back.atoms.map((a) => a.sym).filter((x) => x !== 'C'), `${label} ${charge}`).toEqual([label]);
      expect(back.atoms.length, `${label} ${charge}`).toBe(1 + bond);
    }
  });

  it('leaves an adduct drawn on the page as drawn: no charges, its dative bond kept', () => {
    const reopened = (doc: Doc) => { const m = readMolfile(file(doc))!; return { atoms: m.atoms.map((a) => `${a.sym}${a.charge ?? ''}`).sort(), dative: m.bonds.filter((b) => b.dative).length }; };
    const pair = (metal: string, donors: string[], display: 'solid' | 'dative') => {
      const doc = new Doc();
      doc.edit('Draw', () => { const m = doc.addAtom(0, 0, 6, { label: metal }).id; donors.forEach((label, k) => doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6, { label }).id, m, 1, display)); });
      return doc;
    };
    // no source needed: the labels typed above, which come back as they were typed
    for (const display of ['solid', 'dative'] as const) {
      expect(reopened(pair('AlCl3', ['THF'], display)), display).toEqual({ atoms: ['AlCl3', 'THF'], dative: 1 });
      expect(reopened(pair('SnCl4', ['THF', 'THF'], display)), display).toEqual({ atoms: ['SnCl4', 'THF', 'THF'], dative: 2 });
      expect(reopened(pair('AlCl3(OEt2)', ['THF'], display)), display).toEqual({ atoms: ['AlCl3(OEt2)', 'THF'], dative: 1 });
    }
  });

  it('opens a file saved before, with coordination bonds, as the label', () => {
    const doc = labelled('AlCl3(OEt2)');
    const now = molfileToSave(doc, [...doc.atoms.keys()], '', { v3000: true }).molblock, donor = /V30 (\d+) O .*CHG=1/.exec(now)![1];
    const before = now.replace(/ CHG=-?1/g, '').split('\n').map((l) => (l.endsWith(` 1 1 ${donor}`) || l.endsWith(` 1 ${donor} 1`) ? `${l.split(' ').slice(0, -3).join(' ')} 9 ${donor} 1` : l)).join('\n');
    expect(before).toMatch(/V30 \d+ 9 \d+ 1$/m);
    expect(readMolfile(before)!.atoms.map((a) => a.sym)).toEqual(['AlCl3(OEt2)']);
  });

  it('a group whose charges are not its donors\' stays drawn out', () => {
    // (Al⁻ with one donor's + moved to a chlorine is not the label)
    const text = file(labelled('AlCl3(OEt2)'));
    const line = /^M {2}CHG.*$/m.exec(text)![0];
    const at = (q: string) => Number(new Map([...line.slice(9).matchAll(/(\d+) +(-?\d+)/g)].map((m) => [m[2], m[1]])).get(q));
    const donor = at('1');
    const moved = text.replace(line, line.replace(String(donor).padStart(4) + '   1', '   2   1'));
    expect(moved).not.toBe(text);
    expect(readMolfile(moved)!.atoms.length).toBeGreaterThan(1);
  });
});

describe('the electron count of a main-group metal', () => {
  const count = (label: string) => { const doc = labelled(label); return countElectrons(doc, [...doc.atoms.keys()][0])[0]; };

  it('starts from its valence electrons, not its group number', () => {
    // Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 5, 7 and 10: Be 2s², Al 3s²3p¹, Sn 5s²5p²;
    // two electrons for each bond and each pair given: 8 for AlCl3(OEt2), 10 for SnCl2(THF)2's four with its own pair, 12 for SnCl4(THF)2
    expect(count('AlCl3(OEt2)')).toMatchObject({ oxidation: 3, dn: 0, electrons: 8, valence: 3, group: 13 });
    expect(count('SnCl4(THF)2')).toMatchObject({ oxidation: 4, dn: 0, electrons: 12, valence: 4 });
    expect(count('SnCl2(THF)2')).toMatchObject({ oxidation: 2, dn: 2, electrons: 10 });
    expect(count('BeCl2(OEt2)2')).toMatchObject({ oxidation: 2, dn: 0, electrons: 8 });
    // (and the table adds up: aluminum's three electrons, one from each chlorine, two from the ether)
    expect(countTable(count('AlCl3(OEt2)'), 'neutral').slice(1).map((r) => Number(r[2]))).toEqual([3, 3, 2, 8]);
    expect(countSummary(count('SnCl2(THF)2'))).toBe('Sn(II), 10 electrons · ML₂X₂');
    expect(count('AlCl3(OEt2)').expected).toMatchObject({ value: 8, reason: 'octet rule' });
  });

  it('leaves the transition metals as they were, and the Side Panel shows no main-group metal', () => {
    // Greenwood & Earnshaw, 2nd ed., 1997, ch. 29 (zinc 3d¹⁰4s²: ZnCl2(THF)2 has four pairs besides its ten d electrons)
    expect(count('ZnCl2(THF)2')).toMatchObject({ oxidation: 2, dn: 10, electrons: 18, valence: 12, group: 12 });
    for (const [label, shown] of [['ZnCl2(THF)2', true], ['AlCl3(OEt2)', false], ['SnCl4(THF)2', false]] as const) {
      const doc = labelled(label);
      expect(!!selectedComplex(doc, doc.atoms.keys()), label).toBe(shown);
    }
  });
});
