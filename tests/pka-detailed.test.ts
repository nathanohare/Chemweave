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

  it.each(Object.entries(CH_PARENTS))('%s: its own C–H falls in its own class', (cls, p) => {
    const site = det(p.smiles).sites.find((s) => s.atom === p.atom);
    expect(site, `${p.name} atom ${p.atom}`).toBeDefined();
    expect(site!.rule).toBe(`${cls} C–H`);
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
    // indene-1-acetic acid: the carboxylic acid in water, the indene C–H in DMSO
    const acids = det('OC(=O)CC1C=Cc2ccccc21').sites.filter((s) => s.kind === 'acid');
    expect(acids.map((s) => [s.rule, s.solvent])).toEqual([['carboxylic acid', 'water'], ['carboxylic acid C–H', 'water'], ['indene C–H', 'DMSO']]);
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

  it('leaves out an amide N–H the rules give no value for', () => {
    // acetanilide's N–H (about 21 in DMSO) has no rule
    expect(det('CC(=O)Nc1ccccc1').leftOut).toContain(3);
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
    expect(html('C1=Cc2ccccc2C1', 'C9H8')).toContain('(DMSO)');
    expect(html('c1ccc(CSc2ccccc2)cc1', 'C13H12S')).toContain('1 site not estimated');
  });
});
