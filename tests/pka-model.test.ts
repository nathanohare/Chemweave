// The pKa values a drawn molecule gets: measured where the pKa tables have the compound, the trained
// network's prediction elsewhere, the rules for C–H acids, and the groups the network misses left out.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PKA_VALUES } from '../src/kb/pka';
import { WHY_HBOND, WHY_INACCURATE, WHY_RADICAL, WHY_UNPROVEN, WHY_WEAK, predictPka, usePkaModel, type PkaAnswer } from '../src/chem/pka/pka-model';

let RDKit: any;
const answer = (smiles: string, withTables = true): PkaAnswer => {
  const m = RDKit.get_mol(smiles);
  try { return predictPka(m.get_json(), withTables ? RDKit : undefined)!; } finally { m.delete(); }
};

describe('before the network file is read', () => {
  it('gives no answer', async () => {
    vi.resetModules();
    const fresh = await import('../src/chem/pka/pka-model');
    expect(fresh.predictPka('{"molecules":[{"atoms":[{"z":6}],"bonds":[]}]}')).toBeNull();
  });
});

describe('pKa values of a drawn molecule', () => {
  beforeAll(async () => {
    RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const b = readFileSync('public/pka/pka-net-clean.dat');
    usePkaModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  }, 30000);

  it('uses the measured value where the tables have the compound, with its source', () => {
    // acetic acid 4.76 in water: Dippy et al., J. Chem. Soc. 1959, 2492, as compiled by R. Williams
    const a = answer('CC(=O)O');
    const oh = a.sites.find((s) => s.kind === 'acid' && s.atom === 3)!;
    expect(oh.value).toBe(4.76);
    expect(oh.solvent).toBe('water');
    expect(oh.from).toMatchObject({ how: 'measured', name: 'Acetic acid', approx: false, cid: 176 });
    expect(oh.from.how === 'measured' && oh.from.paper).toContain('Dippy');
  });

  it('finds a salt and a drawn ion under the neutral compound', () => {
    // sodium and potassium acetate: acetic acid, PubChem CID 176, 4.76 in water (Dippy et al., J. Chem. Soc. 1959, 2492)
    for (const smi of ['CC(=O)[O-].[Na+]', 'CC([O-])=O.[K+]']) {
      // (the drawn acetate is a base: 4.76 is its conjugate acid's)
      const oh = answer(smi).sites.find((s) => s.kind === 'base' && s.from.how === 'measured' && s.value === 4.76);
      expect(oh, smi).toBeDefined();
      expect(oh!.atom).toBe(smi.startsWith('CC(=O)') ? 3 : 2);
    }
  });

  it('gives strong acids their measured values, not the network\'s', () => {
    // sulfuric acid −3.0 in water (Williams' compilation); its two OH are one site
    const s = answer('OS(=O)(=O)O').sites.filter((x) => x.kind === 'acid' && x.solvent === 'water');
    expect(s).toHaveLength(1);
    expect(s[0].value).toBe(-3);
    expect(s[0].alike).toEqual([0, 4]);
    expect(s[0].from.how).toBe('measured');
  });

  it('gives the strong acids the compilations add, approximate where sources disagree', () => {
    // HCl −7.3 and triflic acid −14 in water (Reich's water table); HBr below
    const hcl = answer('Cl').sites.find((x) => x.solvent === 'water')!;
    expect(hcl.value).toBe(-7.3);
    expect(hcl.from).toMatchObject({ how: 'measured', approx: true });
    expect(answer('OS(=O)(=O)C(F)(F)F').sites[0].value).toBe(-14);
    // HBr: the Key pKa Values' −9.00 (Williams) is used over Reich's −9.8, one source per value
    const hbr = answer('Br').sites.find((x) => x.solvent === 'water')!;
    expect(hbr.value).toBe(-9);
    // hydrogen chloride drawn as a salt's acid: pyridinium chloride finds pyridine (5.14, Williams),
    // the drawn pyridinium an acid
    expect(answer('c1cc[nH+]cc1.[Cl-]').sites.find((x) => x.kind === 'acid' && x.solvent === 'water')?.value).toBe(5.14);
  });

  it('uses a cited compilation value for a strong acid where one exists', () => {
    // picric acid pKa 0.42 at 24 °C (CRC Handbook of Chemistry and Physics, 95th ed., p. 5-97, via PubChem CID 6954)
    const s = answer('Oc1c([N+](=O)[O-])cc([N+](=O)[O-])cc1[N+](=O)[O-]').sites.find((x) => x.solvent === 'water')!;
    expect(s.value).toBe(0.42);
    expect(s.from.how === 'measured' && s.from.paper).toMatch(/CRC Handbook/);
    // HF pKa 3.19 (The Merck Index, 2013, p. 888, via PubChem CID 14917)
    expect(answer('F').sites.find((x) => x.solvent === 'water')?.value).toBe(3.19);
  });

  it('names the nearest measured compound for a left-out site, as a comparison', () => {
    // propane-2-thiol's S–H is a group the model isn't checked on: the comparison is a thiol the
    // tables have, with its measured water value, never given as propane-2-thiol's own
    const a = answer('CC(C)S');
    const l = a.leftOut.find((x) => x.group === 'thiol/thiophenol SH')!;
    expect(l.nearest).toBeDefined();
    expect(l.nearest!.similarity).toBeGreaterThan(0);
    expect(l.nearest!.similarity).toBeLessThanOrEqual(1);
    expect(l.nearest!.paper).not.toBe('');
    expect(a.sites.some((x) => x.atom === l.atom && x.kind === 'acid')).toBe(false);
  });

  it('leaves out groups held by an internal hydrogen bond, thioamide N–H, and says a weak acid is weak', () => {
    // salicylic acid's phenol and the proton sponge's amines (1,8-bis(dimethylamino)naphthalene):
    // no prediction, the reason given
    expect(answer('O=C(O)c1ccccc1O').leftOut.find((x) => x.group === 'phenol/enol OH')?.why).toBe(WHY_HBOND);
    const sponge = answer('CN(C)c1cccc2cccc(N(C)C)c12');
    expect(sponge.sites.some((x) => x.solvent === 'water')).toBe(false);
    expect(sponge.leftOut.find((x) => x.kind === 'base')?.why).toBe(WHY_HBOND);
    // and its DMSO value, 7.5 (Benoit et al., Can. J. Chem. 1987, 65, 996, as in the Key pKa Values)
    expect(sponge.sites.find((x) => x.solvent === 'DMSO')?.value).toBe(7.5);
    // thiourea: no water value for its N–H (21.0 is DMSO's; Bordwell and Ji, J. Am. Chem. Soc. 1991, 113, 8398, as in the Key pKa Values)
    const tu = answer('NC(N)=S');
    expect(tu.sites.filter((x) => x.kind === 'acid' && x.solvent === 'water')).toEqual([]);
    expect(tu.sites.find((x) => x.kind === 'acid' && x.solvent === 'DMSO')?.value).toBe(21);
    // 1-propanol: its O–H listed, as too weak an acid to predict in water
    expect(answer('CCCO').leftOut.find((x) => x.kind === 'acid')?.why).toBe(WHY_WEAK);
  });

  it('never puts a peptide row\'s value on an amide N–H', () => {
    // D-leucyl-L-tyrosine 3.12, 8.38, 10.35 (Williams): the carboxyl, the amine and the phenol, none the amide's
    const a = answer('CC(C)C[C@@H](N)C(=O)N[C@@H](Cc1ccc(O)cc1)C(=O)O');
    expect(a.sites.some((x) => x.atom === 7 && x.kind === 'acid' && x.solvent === 'water')).toBe(false);
  });

  it('says so for a radical, and still gives its values', () => {
    const a = answer('[CH2]C(=O)O');
    expect(a.note).toBe(WHY_RADICAL);
    expect(a.sites.length).toBeGreaterThan(0);
  });

  it('finds a table compound drawn with stereo the table leaves out', () => {
    // alanine 2.35, 9.69 and lactic acid 3.86 in water (Williams' pKa compilation and the curated
    // site table, which draw neither with stereo)
    const ala = answer('C[C@H](N)C(=O)O').sites.filter((x) => x.solvent === 'water');
    expect(ala.map((x) => [x.kind, x.value])).toEqual([['acid', 2.35], ['base', 9.69]]);
    expect(answer('C[C@@H](O)C(=O)O').sites.find((x) => x.solvent === 'water')?.value).toBe(3.86);
  });

  it('shows measured values the network has no site for or disagrees with', () => {
    // guanidinium 13.71 (Williams; the Key pKa Values), hydrazoic acid 4.72, nitroethane 8.6 (Williams)
    expect(answer('NC(N)=N').sites.find((x) => x.kind === 'base' && x.solvent === 'water')?.value).toBe(13.71);
    expect(answer('[N-]=[N+]=N').sites.find((x) => x.solvent === 'water')?.value).toBe(4.72);
    expect(answer('CC[N+](=O)[O-]').sites.find((x) => x.solvent === 'water')?.value).toBe(8.6);
    // ammonia's 9.24 is ammonium's: a base value, though the compilation files it as the N–H (Williams; the Key pKa Values)
    const nh3 = answer('N').sites.filter((x) => x.solvent === 'water');
    expect(nh3).toEqual([expect.objectContaining({ kind: 'base', value: 9.24 })]);
    // DMAP-H⁺ 9.60 and acetaldehyde 16.7, which only the Key pKa Values give
    expect(answer('CN(C)c1ccncc1').sites.find((x) => x.kind === 'base')).toMatchObject({ value: 9.6, atom: 6 });
    expect(answer('CC=O').sites.find((x) => x.solvent === 'water')?.value).toBe(16.7);
    // methanesulfonic acid: the Key pKa Values' −0.6 over Reich's −2.6
    expect(answer('CS(=O)(=O)O').sites.find((x) => x.solvent === 'water')?.value).toBe(-0.6);
  });

  it('gives a drawn ion its own steps, and a compound\'s steps to no atom when the source doesn\'t say', () => {
    // oxalic acid 1.23, 4.19 (the Key pKa Values): hydrogen oxalate's own is 4.19
    const hox = answer('[O-]C(=O)C(=O)O').sites.filter((x) => x.solvent === 'water');
    expect(hox.find((x) => x.kind === 'acid')).toMatchObject({ value: 4.19, atom: 5, from: { how: 'measured' } });
    expect(hox.find((x) => x.kind === 'base')).toMatchObject({ value: 1.23, atom: 0, from: { how: 'measured' } });
    // succinic acid 4.19, 5.48 (Williams): the neutral acid's is 4.19 alone
    const suc = answer('O=C(O)CCC(=O)O').sites.filter((x) => x.kind === 'acid' && x.solvent === 'water' && x.group === 'carboxylic acid');
    expect(suc.map((x) => x.value)).toEqual([4.19]);
    // lysine 2.18, 8.95, 10.53 (Dawson et al.): the curated site table puts 8.95 on the α-amine and
    // 10.53 on the side chain's, as biochemistry texts assign them
    const lys = answer('NCCCCC(N)C(=O)O').sites.filter((x) => x.kind === 'base' && x.solvent === 'water');
    expect(lys.map((x) => [x.atom, x.value])).toEqual([[0, 10.53], [6, 8.95]]);
  });

  it('keeps water and DMSO values apart, water first', () => {
    // acetylacetone: 8.95 in water (the Key pKa Values, from Williams), 13.3 in DMSO (Bordwell, as compiled by Reich)
    const a = answer('CC(=O)CC(C)=O');
    const ch = a.sites.filter((x) => x.atom === 3);
    expect(ch.map((x) => x.solvent)).toEqual(['water', 'DMSO']);
    expect(ch[0].value).toBe(8.95);
    expect(ch[1].value).toBe(13.3);
  });

  it('predicts a compound the tables lack, within the accuracy target', () => {
    // acetaminophen's phenolic OH, 9.38 (PubChem CID 1983, Dissociation Constants)
    const a = answer('CC(=O)Nc1ccc(O)cc1');
    const oh = a.sites.find((x) => x.kind === 'acid' && x.atom === 8)!;
    expect(oh.from.how).toBe('predicted');
    expect(Math.abs(oh.value - 9.38)).toBeLessThan(1);
    expect(oh.range[0]).toBeLessThan(oh.value);
    expect(oh.range[1]).toBeGreaterThan(oh.value);
  });

  it('gives C–H acids next to carbonyls from the rules, marked as estimated', () => {
    // heptane-3,5-dione is in neither table
    const a = answer('CCC(=O)CC(=O)CC');
    const ch = a.sites.find((x) => x.kind === 'acid' && x.atom === 4)!;
    expect(ch.from.how).toBe('estimated');
    expect(ch.range[1] - ch.range[0]).toBe(2);
  });

  it('leaves out an azole N–H the network is inaccurate for, with the reason', () => {
    // 4-phenylimidazole: in neither table
    const a = answer('c1ccc(-c2c[nH]cn2)cc1');
    const nh = a.leftOut.find((x) => x.kind === 'acid' && x.group === 'azole/aromatic NH');
    expect(nh?.why).toBe(WHY_INACCURATE);
    expect(a.sites.some((x) => x.kind === 'acid' && x.atom === nh!.atom)).toBe(false);
    // its basic N is still predicted
    expect(a.sites.some((x) => x.kind === 'base' && x.group === 'azole N')).toBe(true);
  });

  it('lists a plain amide N–H without a value', () => {
    // N-methylacetamide's N–H: about 15 to 17 in water, and the network puts amides near 13 (no source needed: only the origin is checked)
    const a = answer('CNC(C)=O');
    expect(a.sites.some((x) => x.kind === 'acid' && x.atom === 1 && x.solvent === 'water')).toBe(false);
    expect(a.leftOut.find((x) => x.kind === 'acid' && x.atom === 1)?.why).toMatch(/^(Too weak an acid|The pKa model isn't accurate)/);
  });

  it('takes a base\'s first protonation from a row of several, which lists it last', () => {
    // ethylenediamine: Williams prints "7.52, 9.98"; 9.98 is the free base's pKaH, 7.52 the second proton's
    const a = answer('NCCN');
    const n = a.sites.find((x) => x.kind === 'base' && x.solvent === 'water')!;
    expect(n.value).toBe(9.98);
    expect(n.alike).toEqual([0, 3]);
  });

  it('finds an ion as drawn before its neutral parent', () => {
    // potassium hydrogen phthalate: the monoanion's 5.41 (Williams' compilation), not phthalic acid's first pKa
    const oh = answer('O=C([O-])c1ccccc1C(=O)O.[K+]').sites.find((x) => x.kind === 'acid' && x.solvent === 'water')!;
    expect(oh.value).toBe(5.41);
    expect(oh.from.how).toBe('measured');
  });

  it('finds the compound with drawn hydrogens, isotopes, and two organic pieces', () => {
    // acetic acid 4.76 (Williams, Dippy et al. 1959); pyridine 5.14 (Williams)
    for (const smi of ['[H]OC(=O)C', 'CC(=O)O[2H]']) {
      const m = RDKit.get_mol(smi, JSON.stringify({ removeHs: false }));
      try { expect(predictPka(m.get_json(), RDKit)!.sites.find((x) => x.kind === 'acid' && x.solvent === 'water')?.value, smi).toBe(4.76); } finally { m.delete(); }
    }
    const salt = answer('CC(=O)[O-].c1cc[nH+]cc1').sites.filter((x) => x.solvent === 'water' && x.from.how === 'measured');
    expect(salt.find((x) => x.kind === 'base')?.value).toBe(4.76);
    expect(salt.find((x) => x.kind === 'acid')?.value).toBe(5.14);
  });

  it('refuses a network file cut short', () => {
    const b = readFileSync('public/pka/pka-net-clean.dat');
    expect(() => usePkaModel(b.buffer.slice(b.byteOffset, b.byteOffset + 1_000_000))).toThrow(/incomplete/);
  });

  it('gives an empty answer with a note for a drawing it can\'t read', () => {
    expect(predictPka('not json')?.note).toMatch(/could not be read/);
    expect(predictPka('{"molecules":[{"atoms":[{"z":6}],"bonds":[{"atoms":[0,5]}]}]}')).not.toBeNull();
  });

  it('lists a weak C–H acid with the reason instead of dropping it', () => {
    // propyne's C–H (about 25 to 26 in water, far past what the network predicts; no source needed: only the reason is checked)
    const a = answer('CC#C');
    expect(a.leftOut.find((x) => x.kind === 'acid' && x.atom === 2)?.why).toBe(WHY_WEAK);
  });

  it('gives no value for a group the network hasn\'t been checked on enough', () => {
    // butylguanidine: in neither table; alkyl guanidines had too few measured compounds to check the network on
    const a = answer('CCCCNC(N)=N');
    const g = a.leftOut.find((x) => x.kind === 'base' && x.group === 'guanidine/amidine N');
    expect(g?.why).toBe(WHY_UNPROVEN);
  });

  it('uses the Key pKa Values\' water value before the compilation\'s', () => {
    // acetone C–H: 19.16 in the Key pKa Values (Chiang et al., J. Am. Chem. Soc. 1984, 106, 460); Williams prints about 20
    const ch = answer('CC(C)=O').sites.find((x) => x.kind === 'acid' && x.solvent === 'water')!;
    expect(ch.value).toBe(19.16);
  });

  it('lists nothing for sites too weak to matter in water', () => {
    // butanone's carbonyl O (pKaH about −7) and its CH3 C–H
    const a = answer('CCC(C)=O');
    expect(a.leftOut.filter((x) => x.kind === 'base')).toEqual([]);
  });

  it('gives the same values for any way the SMILES is written, through the whole lookup', () => {
    // every 25th water compound of the pKa table, plus ones whose rings map onto themselves more than
    // one way. Each drawing's atoms shuffled five times: the same values at the same atoms. Each
    // written five ways by RDKit's random SMILES: the same values (atoms then can't be told apart).
    const smiles = [...new Set(PKA_VALUES.filter((v, i) => v.solvent === 'Water' && i % 25 === 0).map((v) => v.smiles))];
    smiles.push('c1c[nH]cn1', 'c1ccc2[nH]cnc2c1', 'c1cn[nH]c1', 'O=C(O)c1ccccc1O', 'CN(C)c1cccc2cccc(N(C)C)c12', 'NC(N)=S', 'NCCCCC(N)C(=O)O');
    let seed = 7;
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const lines = (a: PkaAnswer, id: (x: number) => number | string) => [
      ...a.sites.map((s) => `${s.kind} ${s.solvent} ${s.from.how} ${s.value.toFixed(2)} ${s.alike.map(id).sort()}`),
      ...a.leftOut.map((l) => `out ${l.kind} ${l.why} ${l.alike.map(id).sort()}`),
    ].sort();
    for (const smi of smiles) {
      const m = RDKit.get_mol(smi);
      if (!m) continue;
      const json = m.get_json();
      m.delete();
      const want = lines(predictPka(json, RDKit)!, (x) => x);
      const j = JSON.parse(json), mol = j.molecules[0];
      for (let k = 0; k < 5; k++) {
        // (perm[new] = old)
        const perm = mol.atoms.map((_: unknown, i: number) => i);
        for (let i = perm.length - 1; i > 0; i--) { const r = Math.floor(rand() * (i + 1)); [perm[i], perm[r]] = [perm[r], perm[i]]; }
        const inv: number[] = [];
        perm.forEach((old: number, i: number) => { inv[old] = i; });
        const shuffled = { ...j, molecules: [{ ...mol, atoms: perm.map((old: number) => mol.atoms[old]), bonds: (mol.bonds ?? []).map((b: { atoms: number[] }) => ({ ...b, atoms: b.atoms.map((x) => inv[x]) })) }] };
        expect(lines(predictPka(JSON.stringify(shuffled), RDKit)!, (x) => perm[x]), `${smi}, shuffle ${k}`).toEqual(want);
      }
      const plain = (a: PkaAnswer) => lines(a, () => '');
      const wantPlain = plain(predictPka(json, RDKit)!);
      for (let k = 0; k < 5; k++) {
        const r = RDKit.get_mol(smi);
        const other = r.get_smiles(JSON.stringify({ doRandom: true, canonical: false }));
        r.delete();
        const o = RDKit.get_mol(other);
        try { expect(plain(predictPka(o.get_json(), RDKit)!), `${smi} written as ${other}`).toEqual(wantPlain); } finally { o.delete(); }
      }
    }
  }, 120000);

  it('puts a measured value on an atom only where the source leaves no doubt which atom it is', () => {
    // cysteine 1.71, 8.33, 10.78 in water (Dawson et al.): on its atoms from the curated site table,
    // its S–H and NH₃⁺ steps marked as overlapping (Benesch and Benesch 1955)
    const cys = answer('N[C@@H](CS)C(=O)O').sites.filter((x) => x.solvent === 'water');
    expect(cys.map((x) => x.value)).toEqual([1.71, 8.33, 10.78]);
    expect(cys.filter((x) => x.from.how === 'measured' && x.from.coupled).length).toBe(2);
    // carbonic acid 6.37, 6.35, 3.58 (Williams): bicarbonate's own steps aren't in the row, so no
    // atom of the drawn ion gets 3.58, and the row is listed as its parent's
    const hco3 = answer('OC([O-])=O');
    expect(hco3.sites.some((x) => x.value === 3.58 || x.value === 6.37)).toBe(false);
    expect(hco3.compound.some((c) => c.name === 'Carbonic acid' && c.parent)).toBe(true);
    // DMAP-H⁺ 9.6 in water, at its ring N (Key pKa Values table, Kolthoff)
    expect(answer('CN(C)c1cc[nH+]cc1').sites.find((x) => x.kind === 'acid' && x.from.how === 'measured')).toMatchObject({ value: 9.6, atom: 6 });
    // 1,3-dimethylimidazolium's C2–H, 23 in water (Key pKa Values table)
    expect(answer('Cn1cc[n+](C)c1').sites.find((x) => x.from.how === 'measured')).toMatchObject({ value: 23, atom: 6, kind: 'acid' });
    // cyanamide 1.1 in water (Williams), which doesn't say which N takes the proton, so it is the
    // compound's; 16.9, 17.0 in DMSO as an N–H acid (Bordwell)
    const cy = answer('NC#N');
    expect(cy.compound.find((c) => c.solvent === 'water')?.values).toEqual([1.1]);
    expect(cy.sites.find((x) => x.from.how === 'measured' && x.solvent === 'DMSO')?.kind).toBe('acid');
    // phenylacetone 19.8 in DMSO (Bordwell): it has two kinds of C–H acid, so the value is the
    // compound's, never the methyl's
    const pa = answer('CC(=O)Cc1ccccc1');
    expect(pa.sites.some((x) => x.from.how === 'measured')).toBe(false);
    expect(pa.compound.some((c) => c.name === 'Phenylacetone' && c.solvent === 'DMSO')).toBe(true);
    // creatinine 4.84, 9.2 (Williams): sites N–H and O–H, so never on its CH₂; sulfamic acid 1.0
    // (Williams), "the NH₃⁺ of the zwitterion", never on its O–H
    expect(answer('CN1CC(=O)N=C1N').sites.some((x) => x.from.how === 'measured' && x.solvent === 'water')).toBe(false);
    expect(answer('NS(=O)(=O)O').sites.some((x) => x.from.how === 'measured' && x.solvent === 'water')).toBe(false);
    // carbonic acid's Key pKa Values 6.35 keeps its note: it counts dissolved CO₂ (3.58 for H₂CO₃ itself)
    const h2co3 = answer('OC(O)=O').sites.find((x) => x.from.how === 'measured');
    expect(h2co3?.from.how === 'measured' && h2co3.from.note).toMatch(/dissolved CO/);
    // bicarbonate's O⁻ takes carbonic acid's first step as a base (Key pKa Values, 6.35)
    expect(answer('OC([O-])=O').sites.find((x) => x.from.how === 'measured')).toMatchObject({ kind: 'base', value: 6.35 });
  });

  it('gives a drawn ion only the steps that are certain', () => {
    // pyromellitic acid 1.92, 2.87, 4.49, 5.63 (Williams): the monoanion's O⁻ takes the first step as
    // a base; which of the other three carboxylic acids has the next isn't certain, so none gets it
    const pm = answer('O=C(O)c1cc(C(=O)O)c(C(=O)[O-])cc1C(=O)O').sites.filter((x) => x.from.how === 'measured');
    expect(pm.map((x) => [x.kind, x.value])).toEqual([['base', 1.92]]);
    // benzohydroxamic acid 13.7 in DMSO (Bordwell), its site "N–H or O–H": the compound's
    const bh = answer('O=C(NO)c1ccccc1');
    expect(bh.sites.some((x) => x.from.how === 'measured' && x.solvent === 'DMSO')).toBe(false);
    expect(bh.compound.some((c) => c.solvent === 'DMSO' && c.values[0] === 13.7)).toBe(true);
  });

  it('reads a drawing from a Molfile, a drawn H, a [2H] label and a very long chain alike', () => {
    // salicylic acid's phenol is held by its hydrogen bond from a Molfile too, as the canvas sends it
    const m = RDKit.get_mol('O=C(O)c1ccccc1O'), mb = m.get_molblock(); m.delete();
    const k = RDKit.get_mol(mb), fromMol = predictPka(k.get_json(), RDKit)!; k.delete();
    expect(fromMol.leftOut.find((x) => x.atom === 9)?.why).toBe(WHY_HBOND);
    // malonic acid 2.83 (Williams) on both carboxylic acids, with a drawn H or a [2H] on one of them
    for (const smi of ['[2H]OC(=O)CC(=O)O', '[H]OC(=O)CC(=O)O']) {
      const s = answer(smi).sites.find((x) => x.from.how === 'measured')!;
      expect(s.value, smi).toBe(2.83);
      expect(s.alike.length, smi).toBe(2);
    }
    // a chain longer than RDKit can write as SMILES still gets its prediction (no source needed: only that it answers)
    const big = answer(`${'C'.repeat(620)}C(=O)O`);
    expect(big.note).toBeUndefined();
    expect(big.sites.length).toBe(1);
  }, 30000);

  it('keeps a double bond whose stereo names a drawn H, and lists each compound of a mixture', () => {
    // maleic acid drawn with its H: the C=C stays, so both carboxylic acids are found (no source needed: only that the structure reads)
    const m = RDKit.get_mol('[H]/C(C(=O)O)=C(/[H])C(=O)O'), j = m.get_json(); m.delete();
    expect(predictPka(j, RDKit)!.sites.some((x) => x.kind === 'acid' && x.group === 'carboxylic acid')).toBe(true);
    // creatinine 4.84, 9.2 (Williams) beside pentanoic acid: creatinine's steps are still listed for it
    expect(answer('CN1CC(=O)N=C1N.CCCCC(=O)O').compound.some((c) => c.name === 'Creatinine')).toBe(true);
  });

  it('puts a curated compound\'s steps on its atoms, however it is drawn', () => {
    // glycine 2.34, 9.6 (Dawson et al., Data for Biochemical Research, 1959): the COOH and NH₃⁺
    const val = (smi: string) => answer(smi).sites.filter((x) => x.solvent === 'water').map((x) => [x.kind, x.atom, x.value, x.from.how]);
    expect(val('NCC(=O)O')).toEqual([['acid', 4, 2.34, 'measured'], ['base', 0, 9.6, 'measured']]);
    expect(val('[NH3+]CC([O-])=O')).toEqual([['acid', 0, 9.6, 'measured'], ['base', 3, 2.34, 'measured']]);
    expect(val('NCC([O-])=O')).toEqual([['base', 0, 9.6, 'measured'], ['base', 3, 2.34, 'measured']]);
    // cysteine 1.71, 8.33, 10.78 (Dawson et al.): the S–H and NH₃⁺ steps overlap (Benesch and Benesch 1955)
    const cys = answer('N[C@@H](CS)C(=O)O').sites.filter((x) => x.solvent === 'water');
    const sh = cys.find((x) => x.atom === 3)!;
    expect(sh).toMatchObject({ kind: 'acid', value: 8.33 });
    expect(sh.from.how === 'measured' && sh.from.coupled).toEqual([0]);
    // oxalic acid 1.23, 4.19 (Williams' compilation): both O–H share the first step, the second follows
    const ox = answer('OC(=O)C(=O)O').sites.find((x) => x.solvent === 'water')!;
    expect(ox).toMatchObject({ value: 1.23, alike: [0, 5] });
    expect(ox.from.how === 'measured' && ox.from.later).toEqual([4.19]);
    // dihydrogen phosphate: phosphoric acid 2.12, 7.21, 12.32 (Bjerrum et al., Stability Constants, thermodynamic):
    // its O⁻ a base at 2.12, its O–H an acid at 7.21
    expect(val('OP(=O)(O)[O-]')).toEqual([['acid', 0, 7.21, 'measured'], ['base', 4, 2.12, 'measured']]);
    // barbituric acid's N-anion is a minor form, so it gets none of the table's values
    expect(answer('O=C1CC(=O)[N-]C(=O)N1').sites.some((x) => x.value === 3.9 || x.value === 12.5)).toBe(false);
    // cysteine's COOH carries no note about the S–H and NH₃⁺ overlap
    const cooh = answer('N[C@@H](CS)C(=O)O').sites.find((x) => x.value === 1.71)!;
    expect(cooh.from.how === 'measured' && cooh.from.note).toBeFalsy();
    // barbituric acid 3.9, 12.5 (Williams): the first step is the C5–H's
    expect(answer('O=C1CC(=O)NC(=O)N1').sites.find((x) => x.value === 3.9)?.atom).toBe(2);
    // histidine 1.82, 6.0, 9.17 (Dawson et al.): the imidazole's lone-pair N a base at 6.0, whichever N carries the H
    for (const smi of ['NC(Cc1c[nH]cn1)C(=O)O', 'NC(Cc1cnc[nH]1)C(=O)O']) expect(answer(smi).sites.some((x) => x.kind === 'base' && x.value === 6 && x.solvent === 'water'), smi).toBe(true);
    // arginine 2.17, 9.04, 12.48 (Dawson et al.): the guanidine a base at 12.48, with either C=N drawn
    for (const smi of ['N=C(N)NCCCC(N)C(=O)O', 'NC(N)=NCCCC(N)C(=O)O']) expect(answer(smi).sites.some((x) => x.kind === 'base' && x.value === 12.48), smi).toBe(true);
    // tyrosine 2.20, 9.11, 10.07 (Lehninger 1975, via PubChem's HSDB record): the phenol 10.07, coupled with the amine
    const tyr = answer('NC(Cc1ccc(O)cc1)C(=O)O').sites.find((x) => x.value === 10.07)!;
    expect(tyr.kind).toBe('acid');
    expect(tyr.from.how === 'measured' && tyr.from.coupled?.length).toBe(1);
    // methionine 2.28, 9.21 (Ullmann's, via PubChem's HSDB record)
    expect(answer('CSCCC(N)C(=O)O').sites.filter((x) => x.solvent === 'water').map((x) => x.value)).toEqual([2.28, 9.21]);
    // lactic acid 3.86 (Williams) at its carboxylic acid
    expect(val('CC(O)C(=O)O')).toEqual([['acid', 5, 3.86, 'measured']]);
  });

  it('every curated entry reads, and each value is a row of the water or Key pKa Values table with its paper', () => {
    const sites = JSON.parse(readFileSync('src/kb/pka-sites.json', 'utf8')) as { papers: string[]; rows: { name: string; smiles: string; steps: [number, number, number][]; papers: number[]; basis: string; cited?: boolean }[] };
    const key = JSON.parse(readFileSync('src/kb/pka-key.json', 'utf8')) as { papers: string[]; rows: [number, string, string, string, number[]][] };
    const tabled = (v: number, paper: string) => PKA_VALUES.some((r) => r.solvent === 'Water' && r.papers.includes(paper) && r.pka.replace(/~/g, '').split(',').map(Number).some((x) => Math.abs(x - v) < 1e-9))
      || key.rows.some((r) => Number(r[3]) === v && r[4].some((i) => key.papers[i] === paper));
    // (the two the tables lack, cited from PubChem's HSDB records; no other entry may skip the check)
    const citedOnly = new Set(['Tyrosine', 'Methionine']);
    for (const e of sites.rows) {
      const m = RDKit.get_mol(e.smiles.replace(/:\d+\]/g, ']'));
      expect(m?.is_valid(), e.name).toBe(true);
      const atoms = JSON.parse(m!.get_json()).molecules[0].atoms as { impHs?: number }[];
      m?.delete();
      // (each mapped atom, as the entry's own reading of its SMILES finds it, has an H for each of its steps)
      const tokens = [...e.smiles.matchAll(/\[[^\]]+\]|Br|Cl|[BCNOPSFIbcnops]/g)].map((x) => x[0]);
      expect(tokens.length, `${e.name}: atoms`).toBe(atoms.length);
      for (const [n] of e.steps) {
        const i = tokens.findIndex((x) => x.endsWith(`:${n}]`));
        expect(i, `${e.name} site ${n}`).toBeGreaterThanOrEqual(0);
        expect(atoms[i].impHs ?? 0, `${e.name} site ${n} H`).toBeGreaterThanOrEqual(e.steps.filter((x) => x[0] === n).length);
      }
      expect(['paper', 'gap', 'symmetry', 'single']).toContain(e.basis);
      expect(!!e.cited, e.name).toBe(citedOnly.has(e.name));
      for (const [, v, p] of e.steps) {
        expect(sites.papers[p], e.name).toBeTruthy();
        if (!e.cited) expect(tabled(v, sites.papers[p]), `${e.name} ${v}`).toBe(true);
      }
    }
  });

  it('flags a row no second measurement confirms, and still shows it', () => {
    // threonine's 2.63, 10.43 (Dawson et al., Data for Biochemical Research, 1959): listed for the
    // compound with its source and a note that it is uncertain, drawn neutral or as a salt
    for (const smi of ['CC(O)C(N)C(=O)O', 'C[C@@H](O)[C@H]([NH3+])C(=O)O.[Cl-]']) {
      const c = answer(smi).compound.find((x) => x.name === 'Threonine' && x.solvent === 'water');
      expect(c?.values, smi).toEqual([2.63, 10.43]);
      expect(c?.note, smi).toMatch(/^Uncertain/);
    }
    // the Knowledge Base's row carries the same note
    expect(PKA_VALUES.find((v) => v.name === 'Threonine' && v.pka === '2.63, 10.43')?.notes).toMatch(/Uncertain/);
  });

  it('never calls a charged atom and an uncharged one alike', () => {
    for (const smi of ['OC([O-])=O', '[O-]C(=O)C(=O)O', 'CC(=O)[O-].c1cc[nH+]cc1', '[NH3+]CC([O-])=O']) {
      const m = RDKit.get_mol(smi), atoms = JSON.parse(m.get_json()).molecules[0].atoms; m.delete();
      const q = (i: number) => atoms[i].chg ?? 0;
      const a = answer(smi);
      for (const s of [...a.sites, ...a.leftOut]) expect(new Set(s.alike.map(q)).size, `${smi} atom ${s.atom}`).toBe(1);
    }
  });

  it('gives the same values for any atom order', () => {
    const one = answer('CC(=O)Nc1ccc(O)cc1', false), two = answer('Oc1ccc(NC(C)=O)cc1', false);
    const vals = (a: PkaAnswer) => a.sites.map((s) => `${s.kind} ${s.group} ${s.value.toFixed(6)}`).sort();
    expect(vals(two)).toEqual(vals(one));
  });

  it('says when an element is one the network hasn\'t learned', () => {
    const a = answer('C[As](C)(=O)O', false);
    expect(a.sites).toEqual([]);
    expect(a.note).toMatch(/element the pKa model has not learned/);
  });

  it('without the tables, every value is predicted or estimated', () => {
    expect(answer('CC(=O)O', false).sites.every((s) => s.from.how !== 'measured')).toBe(true);
  });
});
