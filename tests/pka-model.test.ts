// The pKa values a drawn molecule gets: measured where the pKa tables have the compound, the trained
// network's prediction elsewhere, the rules for C–H acids, and the groups the network misses left out.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { WHY_INACCURATE, predictPka, usePkaModel, type PkaAnswer } from '../src/chem/pka/pka-model';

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
      const oh = answer(smi).sites.find((s) => s.kind === 'acid' && s.from.how === 'measured' && s.value === 4.76);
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
    // HCl −7.3 and triflic acid −14 in water (Reich's water table); HBr −9.8 there and −9.00 in Williams'
    const hcl = answer('Cl').sites.find((x) => x.solvent === 'water')!;
    expect(hcl.value).toBe(-7.3);
    expect(hcl.from).toMatchObject({ how: 'measured', approx: true });
    expect(answer('OS(=O)(=O)C(F)(F)F').sites[0].value).toBe(-14);
    const hbr = answer('Br').sites.find((x) => x.solvent === 'water')!;
    expect(hbr.range).toEqual([-9.8, -9]);
    expect(hbr.from.how === 'measured' && hbr.from.approx).toBe(true);
    // hydrogen chloride drawn as a salt's acid: pyridinium chloride finds pyridine (5.14, Williams)
    expect(answer('c1cc[nH+]cc1.[Cl-]').sites.find((x) => x.kind === 'base')?.value).toBe(5.14);
  });

  it('keeps water and DMSO values apart, water first', () => {
    // acetylacetone: 8.95 and 9.0 in water (Williams), 13.3 in DMSO (Bordwell, as compiled by Reich)
    const a = answer('CC(=O)CC(C)=O');
    const ch = a.sites.filter((x) => x.atom === 3);
    expect(ch.map((x) => x.solvent)).toEqual(['water', 'DMSO']);
    expect(ch[1].value).toBe(13.3);
    expect(ch[0].range[0]).toBeLessThan(ch[0].range[1]);
  });

  it('predicts a compound the tables lack, within the accuracy target', () => {
    // acetaminophen, phenol OH 9.38 (The Merck Index, 15th ed., monograph 57)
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

  it('lists nothing for sites too weak to matter in water', () => {
    // butanone's carbonyl O (pKaH about −7) and its CH3 C–H
    const a = answer('CCC(C)=O');
    expect(a.leftOut.filter((x) => x.kind === 'base')).toEqual([]);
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
