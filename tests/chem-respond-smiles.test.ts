// The worker's SMILES-only request (Expand Generic Structure's duplicate check needs the SMILES
// of up to 200 structures and nothing else): the same SMILES and the same errors as `analyze`,
// without the properties, which take most of an analysis.
// Expected SMILES, from PubChem: ethanol CCO (CID 702), acetic acid CC(=O)O (CID 176).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { respond } from '../src/worker/chem-respond';
import type { ChemResponse } from '../src/worker/chem-worker';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const molblockOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };

/** A V2000 molfile of a carbon with five single bonds to other carbons: its valence is too high to read. */
const OVERFULL = [
  '', '  test', '', '  6  5  0  0  0  0  0  0  0  0999 V2000',
  ...[[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7]].map(([x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${'0.0000'.padStart(10)} C   0  0  0  0  0  0  0  0  0  0  0  0`),
  ...[2, 3, 4, 5, 6].map((b) => `  1${String(b).padStart(3)}  1  0`), 'M  END', '',
].join('\n');

/** V3000 chain of `n` carbons: too long for the engine's SMILES calls (src/chem/engine-guard.ts). */
const chain = (n: number): string => ['', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${n} ${n - 1} 0 0 0`, 'M  V30 BEGIN ATOM',
  ...Array.from({ length: n }, (_, i) => `M  V30 ${i + 1} C ${(i * 1.3).toFixed(4)} ${((i % 2) * 0.75).toFixed(4)} 0 0`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
  ...Array.from({ length: n - 1 }, (_, i) => `M  V30 ${i + 1} 1 ${i + 1} ${i + 2}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');

describe('the smiles request', () => {
  it('gives the SMILES of each molfile, as analyze does, in order', () => {
    const mols = [{ molblock: molblockOf('CCO') }, { molblock: molblockOf('CC(=O)O') }];
    const r = respond(RDKit, { type: 'smiles', id: 7, mols });
    expect(r.type).toBe('smiles');
    if (r.type !== 'smiles') return;
    expect(r.id).toBe(7);
    expect(r.results.map((x) => x.smiles)).toEqual(['CCO', 'CC(=O)O']);
    expect(r.results.every((x) => !x.error)).toBe(true);
    const a = respond(RDKit, { type: 'analyze', id: 8, mols: mols.map((m) => ({ ...m, map: [] })) }) as Extract<ChemResponse, { type: 'analyze' }>;
    expect(r.results.map((x) => x.smiles)).toEqual(a.results.map((x) => x.smiles));
  });

  it('does no property work: the engine is asked for the SMILES and nothing else', () => {
    const calls: string[] = [];
    // an engine that notes every call made on a molecule it reads
    const spy = new Proxy(RDKit, {
      get: (t, k) => k === 'get_mol'
        ? (...args: unknown[]) => {
          const m = t.get_mol(...args);
          return new Proxy(m, { get: (mt, mk) => { const v = mt[mk]; return typeof v === 'function' ? (...a: unknown[]) => { calls.push(String(mk)); return v.apply(mt, a); } : v; } });
        }
        : t[k],
    });
    const r = respond(spy, { type: 'smiles', id: 1, mols: [{ molblock: molblockOf('CCO') }] });
    expect(r).toMatchObject({ type: 'smiles', results: [{ smiles: 'CCO' }] });
    expect(calls).not.toContain('get_json');
    expect(calls).not.toContain('get_descriptors');
    // (analyze, for comparison, does compute them)
    calls.length = 0;
    const a = respond(spy, { type: 'analyze', id: 2, mols: [{ molblock: molblockOf('CCO'), map: [] }] }) as Extract<ChemResponse, { type: 'analyze' }>;
    expect(a.results[0].props).toBeDefined();
    expect(calls).toContain('get_descriptors');
    expect('props' in (respond(RDKit, { type: 'smiles', id: 3, mols: [{ molblock: molblockOf('CCO') }] }) as { results: object[] }).results[0]).toBe(false);
  });

  it('says a structure it cannot read was not read, as analyze does, and keeps going', () => {
    const r = respond(RDKit, { type: 'smiles', id: 4, mols: [{ molblock: OVERFULL }, { molblock: molblockOf('CCO') }] });
    if (r.type !== 'smiles') throw new Error(r.type);
    const a = respond(RDKit, { type: 'analyze', id: 5, mols: [{ molblock: OVERFULL, map: [] }] }) as Extract<ChemResponse, { type: 'analyze' }>;
    expect(a.results[0].error).toBeTruthy();
    expect(r.results[0]).toEqual({ smiles: '', error: a.results[0].error });
    expect(r.results[1]).toEqual({ smiles: 'CCO' });
  });

  it('leaves the SMILES empty, without an error, for a run of atoms too long for the engine', () => {
    const r = respond(RDKit, { type: 'smiles', id: 6, mols: [{ molblock: chain(1000) }] });
    expect(r).toMatchObject({ type: 'smiles', results: [{ smiles: '' }] });
    if (r.type === 'smiles') expect(r.results[0].error).toBeUndefined();
  });
});
