// Every site of a molecule with its range, solvent and parent, and the sites that got no estimate.
// The parents' values and papers are checked against the Knowledge Base's Key pKa Values
// (src/kb/pka-key.json); measured values in water are from Perrin, Dissociation Constants of
// Organic Bases / Serjeant and Dempsey, Ionisation Constants of Organic Acids (as in pka.test.ts).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { estimatePka, CH_PARENTS } from '../src/chem/pka';
import { estimatePkaDetailed, type PkaResult } from '../src/chem/pka-estimate';
import KEY from '../src/kb/pka-key.json';
import { panelProps } from '../src/chem/props';
import { analysisHtml } from '../src/ui/analysis-panel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const json = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const det = (smiles: string): PkaResult => estimatePkaDetailed(json(smiles));

type Row = [number, string, string, string | number | null, number | number[] | null, string | number | null, number | number[] | null];
const rows = (KEY as unknown as { rows: Row[]; papers: string[] }).rows;
const papers = (KEY as unknown as { papers: string[] }).papers;
const first = (x: number | number[] | null) => (x === null ? null : Array.isArray(x) ? x[0] : x);
const num = (x: string | number | null) => (x === null || x === '' ? null : Number(String(x).replace('~', '')));

describe('carbon acid class parents', () => {
  it.each(Object.entries(CH_PARENTS))('%s matches the Key pKa Values', (_cls, p) => {
    if (p.reference.startsWith('Bell, The Proton in Chemistry')) return; // the two from Bell's table
    const row = rows.find((r) => r[1] === p.name && r[2] === p.smiles);
    expect(row, p.name).toBeDefined();
    const [v, refs] = p.solvent === 'water' ? [row![3], row![4]] : [row![5], row![6]];
    expect(num(v)).toBe(p.value);
    expect(papers[first(refs)!]).toBe(p.reference);
  });

  it.each(Object.entries(CH_PARENTS))('%s: its own site falls in its own class', (cls, p) => {
    const site = det(p.smiles).sites.find((s) => s.atom === p.atom);
    expect(site, `${p.name} atom ${p.atom}`).toBeDefined();
    expect(site!.rule).toBe(cls.endsWith('N–H') ? cls : `${cls} C–H`);
    expect(site!.value).toBeNull();
    expect(site!.orderValue).toBe(p.value);
    expect(site!.solvent).toBe(p.solvent);
  });
});

describe('detailed pKa sites', () => {
  it('keeps the plain estimate unchanged', () => {
    for (const s of ['CC(=O)O', 'CC(=O)c1ccc(O)cc1', 'NCC(=O)O', 'CC(C)=O']) {
      const plain = estimatePka(json(s));
      const rule = det(s).sites.filter((x) => x.source === 'rule');
      expect(rule.map((x) => [x.atom, x.kind, x.value])).toEqual(plain.map((x) => [x.atom, x.kind, x.pka]));
    }
  });

  it('gives a rule site a range around its value', () => {
    const s = det('CC(=O)O').sites[0];
    expect(s.rule).toBe('carboxylic acid');
    expect(s.range[0]).toBeLessThan(4.76); // acetic acid, measured 4.76
    expect(s.range[1]).toBeGreaterThan(4.76);
    expect(s.strong).toBe(false);
  });

  it('flags strong acids', () => {
    expect(det('CS(=O)(=O)O').sites[0].strong).toBe(true); // methanesulfonic acid, measured −1.9
    expect(det('OP(O)(O)=O').sites[0].strong).toBe(false); // phosphoric acid, first 2.15
  });

  it('ranks a phenol O–H before the ketone C–H of the same molecule', () => {
    // 4-hydroxyacetophenone: phenol 8.05 (measured); acetone's C–H 19.16 (Key pKa Values)
    const sites = det('CC(=O)c1ccc(O)cc1').sites.filter((s) => s.kind === 'acid');
    expect(sites.map((s) => s.rule)).toEqual(['phenol OH', 'ketone C–H']);
    expect(sites[1].value).toBeNull();
    // acetone, PubChem CID 180, the parent in the Key pKa Values
    expect(sites[1].parent?.smiles).toBe('CC(C)=O');
  });

  it('marks weak C–H above about 25 as rough, and keeps DMSO sites after water ones', () => {
    // 1-methylindene with a phenol: the phenol in water, the indene C–H in DMSO, never mixed
    const acids = det('CC1C=Cc2cc(O)ccc21').sites.filter((s) => s.kind === 'acid');
    expect(acids.map((s) => [s.rule, s.solvent])).toEqual([['phenol OH', 'water'], ['indene C–H', 'DMSO']]);
    expect(det('CC#N').sites[0].approx).toBe(true); // acetonitrile 28.9
    expect(det('CC=O').sites[0].approx).toBe(false); // acetaldehyde 16.7
  });

  it('names the aromatic conjugate base as a feature', () => {
    const s = det('C1=Cc2ccccc2C1').sites[0];
    expect(s.primitives).toContainEqual({ name: 'aromatic conjugate base', cls: 'aromaticity' });
  });

  it('says which sites were left out', () => {
    // benzyl phenyl sulfide: a benzylic C–H next to sulfur, which no class covers
    const r = det('c1ccc(CSc2ccccc2)cc1');
    expect(r.sites).toEqual([]);
    expect(r.leftOut).toEqual([4]);
    // 4-nitrotoluene: the methyl is far more acidic than toluene's, so it gets no parent
    expect(det('Cc1ccc(cc1)[N+](=O)[O-]').leftOut).toEqual([0]);
    // acetic acid: nothing left out
    expect(det('CC(=O)O').leftOut).toEqual([]);
  });

  it('lists no C–H that nothing activates', () => {
    // a C–H next to a plain O, N or halogen is no more acidic than an alkane's
    for (const smi of ['CCO', 'CCOCC', 'CCN(CC)CC', 'COc1ccccc1', 'OCC(O)CO']) expect(det(smi).leftOut, smi).toEqual([]);
  });

  it('leaves out activated C–H that no parent stands for', () => {
    // each is far more acidic than its nearest parent (Bordwell, Acc. Chem. Res. 1988, 21, 456:
    // 9-cyanofluorene 8.3 and 9-methoxycarbonylfluorene 10.35 against fluorene's 22.6, in DMSO)
    const left = (smi: string, atom: number) => { const r = det(smi); expect(r.leftOut, smi).toContain(atom); expect(r.sites.some((x) => x.atom === atom), smi).toBe(false); };
    left('N#CC1c2ccccc2-c2ccccc21', 2); // 9-cyanofluorene
    left('COC(=O)C1c2ccccc2-c2ccccc21', 4); // methyl fluorene-9-carboxylate
    left('CC=CC=O', 0); // crotonaldehyde's γ-CH₃ (a vinylogous aldehyde, not propene)
    left('CC(=O)Cl', 0); // acetyl chloride, not a ketone
    left('CC(=O)SCC', 0); // S-ethyl thioacetate, not a ketone
    left('CC(=O)OC(C)=O', 0); // acetic anhydride, not an ester
    left('CS(=O)(=O)OC', 0); // methyl mesylate, not a sulfone
    left('Cn1cn[n+](C)c1', 6); // a 1,2,4-triazolium C–H, not imidazolium
    expect(det('Cn1cn[n+](C)c1').leftOut).toEqual([6]); // and not its N-methyls
    left('C[P+](C)(C)C', 0); // a tetraalkylphosphonium, not Ph₃P⁺CH₃
  });

  it('does not list the C–H of a carboxylic acid', () => {
    // it comes off only from the carboxylate, long after the O–H
    expect(det('CC(=O)O').sites.map((s) => s.rule)).toEqual(['carboxylic acid']);
    expect(det('CC(=O)O').leftOut).toEqual([]);
  });

  it('gives the pyridinium lowering only to a pyridinium, not an N-oxide', () => {
    // no source needed: each line compares two of the rule's own estimates, not a measured value
    const ox = (smi: string) => estimatePka(json(smi)).find((s) => s.group === 'oxime OH')!.pka;
    expect(ox('ON=Cc1cc[n+]([O-])cc1')).toBe(ox('ON=Cc1ccncc1'));
    expect(ox('ON=Cc1cc[n+](C)cc1')).toBeLessThan(ox('ON=Cc1ccncc1') - 2);
    // an ester on the oxime carbon is not a ketone
    expect(ox('CCOC(=O)C(C)=NO')).toBe(ox('CC(C)=NO'));
  });

  it('gives a drawn oxonium no alcohol value', () => {
    // no source needed: checks that the protonated O is left out, not its value
    const r = det('CC([OH2+])CCO');
    expect(r.sites.some((s) => s.atom === 2)).toBe(false);
    expect(r.leftOut).toContain(2);
  });

  it('leaves out an N–H whose substituents move it far from its parent', () => {
    // 4-nitroaniline's N–H is 20.9 in DMSO (Bordwell, Algrim and Vanier, J. Org. Chem. 1977, 42, 1817)
    // and trifluoroacetamide's 17.2 (Bordwell, Acc. Chem. Res. 1988, 21, 456), against aniline's 30.6
    // and acetamide's 25.5: no parent stands for them
    expect(det('Nc1ccc(cc1)[N+](=O)[O-]').sites.some((s) => s.rule.endsWith('N–H'))).toBe(false);
    const tfa = det('NC(=O)C(F)(F)F');
    expect(tfa.sites.some((s) => s.atom === 0)).toBe(false);
    expect(tfa.leftOut).toContain(0);
  });

  it('gives guanine no pyrimidinone N base value', () => {
    // guanine takes its first proton at N7 of the five-membered ring, pKa 3.3 (Dawson, Elliott,
    // Elliott and Jones, Data for Biochemical Research, Clarendon Press, 1959): the fused ring's N3
    // gets no fitted value
    const r = det('Nc1nc2[nH]cnc2c(=O)[nH]1');
    expect(r.sites.find((s) => s.kind === 'base')!.atom).toBe(6);
    expect(r.sites.some((s) => s.rule === 'pyrimidinone N')).toBe(false);
  });

  it('says nothing is left out for glycine, phosphoric acid or malonic acid', () => {
    // no source needed: checks that later protons and the C–H beside a carboxylic acid are not counted
    for (const smi of ['NCC(=O)O', 'OP(=O)(O)O', 'OC(=O)CC(=O)O']) expect(det(smi).leftOut).toEqual([]);
  });

  it('lists an amide N–H as a weak acid in DMSO', () => {
    // acetanilide's N–H: 21.5 in DMSO (Key pKa Values)
    const s = det('CC(=O)Nc1ccccc1').sites.find((x) => x.atom === 3)!;
    expect([s.rule, s.solvent, s.orderValue]).toEqual(['anilide N–H', 'DMSO', 21.5]);
  });

  it('shows weak C–H sites and says when a site was left out, in the Analysis panel', () => {
    const html = (smiles: string, formula: string) => {
      const m = RDKit.get_mol(smiles);
      try {
        const d = JSON.parse(m.get_descriptors());
        return analysisHtml({ formula, exact: d.exactmw, mw: d.amw, charge: 0, smiles, props: panelProps(RDKit, m) }, 0, '[M+H]+', {});
      } finally { m.delete(); }
    };
    // 4-hydroxyacetophenone: the ketone C–H shows a range around acetone's 19.16, no number of its own
    const a = html('CC(=O)c1ccc(O)cc1', 'C8H8O2');
    expect(a).toContain('ketone C–H');
    expect(a).toContain('Acetone, measured 19.16 in water');
    expect(a).not.toContain('not estimated');
    // indene in DMSO, labeled so; benzyl phenyl sulfide: one site left out
    expect(html('C1=Cc2ccccc2C1', 'C9H8')).toContain('In DMSO');
    // the weak acids get their own list; acetone's two methyls give one row
    const g = html('CC(C)=O', 'C3H6O').split('Weak Acids, p<i>K</i><sub>a</sub>')[1];
    expect(g.split('ketone C–H').length).toBe(2);
    expect(html('c1ccc(CSc2ccccc2)cc1', 'C13H12S')).toContain('1 site not estimated');
  });
});
