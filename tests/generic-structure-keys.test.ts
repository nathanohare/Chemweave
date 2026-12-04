// "The same structure, the same ID" (Number Compounds, Add ID Label, the ID label check) keys each
// structure by its canonical SMILES. R groups are written to the chemistry engine as "*" atoms, so
// a structure with R1 and the same one with R2 gave the same SMILES and were merged under one ID.
// With `genericKeys` each generic label's "*" carries a number of its own ([1*], [2*]).
// Mostly no chemistry values are checked here, only whether two drawings come out the same or
// different. The one value: a structure with no R group keeps its plain SMILES, ethanol CCO
// (PubChem CID 702, canonical SMILES).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { respond } from '../src/worker/chem-respond';
import { toMolfile } from '../src/chem/molfile';
import { structureKeys, type AnalyzeMols } from '../src/chem/compound-numbers';
import { Doc } from '../src/model';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** An ethyl group carrying `label` at its end (R–CH2–CH3), drawn at `x`. */
function withLabel(d: Doc, x: number, label: string): number[] {
  const c1 = d.addAtom(x, 0), c2 = d.addAtom(x + 14, 8);
  const r = d.addAtom(x - 14, 8, 6, { label });
  d.addBond(c1.id, c2.id); d.addBond(c1.id, r.id);
  return [c1.id, c2.id, r.id];
}

function smilesOf(d: Doc, frags: number[][], genericKeys?: Map<string, number>): string[] {
  const mols = frags.map((f) => ({ molblock: toMolfile(d, f, '', genericKeys ? { genericKeys } : {}).molblock }));
  const r = respond(RDKit, { type: 'smiles', id: 1, mols });
  if (r.type !== 'smiles') throw new Error('no SMILES');
  return r.results.map((x) => x.smiles);
}

describe('structure keys of generic structures', () => {
  const d = new Doc();
  let r1: number[] = [], r2: number[] = [], r1b: number[] = [], ar: number[] = [];
  d.bulk(() => { r1 = withLabel(d, 0, 'R1'); r2 = withLabel(d, 100, 'R2'); r1b = withLabel(d, 200, 'R1'); ar = withLabel(d, 300, 'Ar'); });

  it('the plain molfile gives R1 and R2 the same "*" (why a key needs more)', () => {
    const [a, b] = smilesOf(d, [r1, r2]);
    expect(a).toBe(b);
  });

  it('tells R1 from R2 and Ar, and keeps two R1 structures the same', () => {
    const keys = new Map<string, number>();
    const [a, b, c, e] = smilesOf(d, [r1, r2, r1b, ar], keys);
    expect(a).not.toBe(b);
    expect(a).not.toBe(e);
    expect(b).not.toBe(e);
    expect(a).toBe(c);
    expect(a).not.toBe('');
  });

  it('keeps generic IDs across the V2000 isotope field boundary', () => {
    // These numbers are dummy-atom IDs (BIOVIA CTfile Formats, V2000 M ISO and V3000 MASS).
    const keys = new Map(Array.from({ length: 998 }, (_, i) => [`used${i}`, i + 1] as const));
    expect(toMolfile(d, r1, '', { genericKeys: keys }).molblock).toContain('V2000');
    const large = toMolfile(d, r2, '', { genericKeys: keys }).molblock;
    expect(large).toContain('V3000');
    expect(large).toContain('MASS=1000');
    const [a, b] = smilesOf(d, [r1, r2], keys);
    expect(a).toContain('[999*]');
    expect(b).toContain('[1000*]');
  });

  it('keeps a small key apart in a structure whose other key is over 999 (both V3000)', () => {
    // (the V3000 molfile carries every key, not only the one over 999)
    const e = new Doc();
    /** Two generic labels on one propane chain: `small` at one end, `large` at the other. */
    const both = (x: number, small: string, large: string) => {
      const c1 = e.addAtom(x, 0), c2 = e.addAtom(x + 14, 8), c3 = e.addAtom(x + 28, 0);
      const s = e.addAtom(x - 14, 8, 6, { label: small }), l = e.addAtom(x + 42, 8, 6, { label: large });
      e.addBond(c1.id, c2.id); e.addBond(c2.id, c3.id); e.addBond(c1.id, s.id); e.addBond(c3.id, l.id);
      return [c1.id, c2.id, c3.id, s.id, l.id];
    };
    let one: number[] = [], two: number[] = [], a: number[] = [], b: number[] = [];
    e.bulk(() => { one = withLabel(e, 0, 'R1'); two = withLabel(e, 50, 'R2'); a = both(100, 'R1', 'R7'); b = both(200, 'R2', 'R7'); });
    // R1 and R2 take keys 1 and 2; 997 other labels follow, so R7 takes 1000
    const keys = new Map<string, number>();
    toMolfile(e, one, '', { genericKeys: keys });
    toMolfile(e, two, '', { genericKeys: keys });
    for (let i = 0; i < 997; i++) keys.set(`used${i}`, keys.size + 1);
    const [sa, sb] = smilesOf(e, [a, b], keys);
    expect(keys.size).toBe(1000);
    expect(toMolfile(e, a, '', { genericKeys: keys }).molblock).toContain('V3000');
    expect(sa).toContain('[1000*]');
    expect(sa).not.toBe(sb);
  });

  it('uses V3000 for a four-digit R-group number in an exported file', () => {
    // BIOVIA CTfile Formats, V2000 M RGP and V3000 RGROUPS.
    const doc = new Doc();
    const atoms = doc.edit('Draw', () => withLabel(doc, 0, 'R1000'));
    expect(toMolfile(doc, atoms, '', { files: true }).molblock).toContain('RGROUPS=(1 1000)');
  });

  it('writes no isotope on generic atoms without the option', () => {
    expect(toMolfile(d, r1).molblock).not.toContain('M  ISO');
  });
});

// The key as Number Compounds, Add ID Label and the ID label check make it (main.ts hands them
// structureKeys with the engine's 'analyze'), here with the same engine call.
describe('structureKeys through the engine\'s analysis', () => {
  const analyze: AnalyzeMols = async (mols) => {
    const r = respond(RDKit, { type: 'analyze', id: 1, mols });
    if (r.type !== 'analyze') throw new Error('no analysis');
    return { results: r.results };
  };
  const keyOf = (keys: Map<number, string>, f: Set<number>) => keys.get([...f][0]);

  /** A chain of four carbons drawn from (x, y), its end atoms labelled, and a methyl on its second atom when `branch`. */
  function chain(d: Doc, x: number, y: number, ends: [string, string], branch = false): Set<number> {
    const ids = [d.addAtom(x, y), d.addAtom(x + 14, y + 8), d.addAtom(x + 28, y), d.addAtom(x + 42, y + 8)];
    ids.forEach((a, i) => { if (i > 0) d.addBond(ids[i - 1].id, a.id); });
    d.updateAtom(ids[0].id, { label: ends[0] });
    d.updateAtom(ids[3].id, { label: ends[1] });
    const f = new Set(ids.map((a) => a.id));
    if (branch) { const m = d.addAtom(x + 14, y + 24); d.addBond(ids[1].id, m.id); f.add(m.id); }
    return f;
  }

  /** Ethyl with `label` on its end atom (CH3–CH2–label). */
  function ethyl(d: Doc, x: number, label: string): Set<number> {
    const c1 = d.addAtom(x, 0), c2 = d.addAtom(x + 14, 8), l = d.addAtom(x + 28, 0, 6, { label });
    d.addBond(c1.id, c2.id); d.addBond(c2.id, l.id);
    return new Set([c1.id, c2.id, l.id]);
  }

  /** Ethyl with a drawn atom of element `z` and `n` atoms labelled `r` on it (CH3–CH2–O–R1 drawn out). */
  function drawnOut(d: Doc, x: number, z: number, r: string, n = 1): Set<number> {
    const c1 = d.addAtom(x, 0), c2 = d.addAtom(x + 14, 8), h = d.addAtom(x + 28, 0, z);
    d.addBond(c1.id, c2.id); d.addBond(c2.id, h.id);
    const f = new Set([c1.id, c2.id, h.id]);
    for (let k = 0; k < n; k++) { const g = d.addAtom(x + 42, 8 * (k * 2 - 1), 6, { label: r }); d.addBond(h.id, g.id); f.add(g.id); }
    return f;
  }

  it('tells R1 from R2, and keeps copies the same', async () => {
    const d = new Doc();
    let a = new Set<number>(), b = new Set<number>(), c = new Set<number>();
    d.bulk(() => { a = chain(d, 0, 0, ['R1', 'OH']); b = chain(d, 0, 60, ['R2', 'OH']); c = chain(d, 0, 120, ['R1', 'OH']); });
    const keys = await structureKeys(d, [a, b, c], analyze);
    expect(keyOf(keys, a)).toBeTruthy();
    expect(keyOf(keys, a)).not.toBe(keyOf(keys, b));
    expect(keyOf(keys, a)).toBe(keyOf(keys, c));
  });

  it('tells which end of a structure has which of two R groups', async () => {
    const d = new Doc();
    let a = new Set<number>(), b = new Set<number>(), c = new Set<number>();
    d.bulk(() => { a = chain(d, 0, 0, ['R1', 'R2'], true); b = chain(d, 0, 80, ['R2', 'R1'], true); c = chain(d, 0, 160, ['R1', 'R2'], true); });
    const keys = await structureKeys(d, [a, b, c], analyze);
    expect(keyOf(keys, a)).not.toBe(keyOf(keys, b));
    expect(keyOf(keys, a)).toBe(keyOf(keys, c));
  });

  it('keeps the key of a structure with no R group as its plain SMILES', async () => {
    const d = new Doc();
    let a = new Set<number>();
    d.bulk(() => {
      const [c1, c2, o] = [d.addAtom(0, 0), d.addAtom(14, 8), d.addAtom(28, 0, 8)];
      d.addBond(c1.id, c2.id); d.addBond(c2.id, o.id);
      a = new Set([c1.id, c2.id, o.id]);
    });
    const keys = await structureKeys(d, [a], analyze);
    expect(keyOf(keys, a)).toBe('CCO');
  });

  it('matches the same R group written in different labels or drawn out', async () => {
    const d = new Doc();
    const f: Record<string, Set<number>> = {};
    d.bulk(() => {
      f.or1 = ethyl(d, 0, 'OR1'); f.r1o = ethyl(d, 100, 'R1O'); f.oR1 = drawnOut(d, 200, 8, 'R1'); f.or2 = ethyl(d, 300, 'OR2');
      f.co2r = ethyl(d, 400, 'CO2R'); f.coor = ethyl(d, 500, 'COOR');
      f.nr2 = ethyl(d, 600, 'NR2'); f.nRR = drawnOut(d, 700, 7, 'R', 2);
    });
    const keys = await structureKeys(d, Object.values(f), analyze);
    const k = (n: string) => keyOf(keys, f[n]);
    expect(k('or1')).toBeTruthy();
    expect(k('or1')).toBe(k('r1o'));
    expect(k('or1')).toBe(k('oR1'));
    expect(k('or1')).not.toBe(k('or2'));
    expect(k('co2r')).toBe(k('coor'));
    expect(k('nr2')).toBe(k('nRR'));
  });

  it('takes a label with spaces around it for the same group', async () => {
    const d = new Doc();
    let a = new Set<number>(), b = new Set<number>(), c = new Set<number>();
    d.bulk(() => { a = ethyl(d, 0, 'R1'); b = ethyl(d, 100, 'R1 '); c = ethyl(d, 200, 'R2'); });
    const keys = await structureKeys(d, [a, b, c], analyze);
    expect(keyOf(keys, a)).toBeTruthy();
    expect(keyOf(keys, a)).toBe(keyOf(keys, b));
    expect(keyOf(keys, a)).not.toBe(keyOf(keys, c));
  });
});
