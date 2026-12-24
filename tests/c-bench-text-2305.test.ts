// @vitest-environment jsdom
// Boiling points, melting points and densities as PubChem's sources write them, and racemates and meso compounds as they are
// looked up. The texts and their numbers are made up to test the reading.
import { describe, expect, it } from 'vitest';
import { ask } from '../src/cli/engine';
import { readDensity, readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { addLookups, lookupOf } from '../src/chem/lookup-smiles';
import { drawnOutMolfile } from '../src/chem/molfile';
import type { Compound } from '../src/chem/pubchem';
import { densityCell, tempCell } from '../src/kb/compounds';
import { Doc } from '../src/model';
import { pubchemRuns } from '../src/ui/pubchem-panel';

const analyze = (mols: { molblock: string; map: number[] }[]) => ask<'analyze'>({ type: 'analyze', mols });
async function lookupKey(doc: Doc): Promise<{ smiles: string; lookup: string }> {
  const m = drawnOutMolfile(doc, [...doc.atoms.keys()], {}, []), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
  await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], analyze);
  return { smiles: r.smiles, lookup: lookupOf(r) };
}
type Group = { type: 'and' | 'or'; group: number };
/** 2,3-Butanediol as a zigzag, its second OH on a wedge or a hash. */
function butanediol(second: 'wedge' | 'hash', label?: string, groups: (Group | undefined)[] = []): Doc {
  const doc = new Doc();
  doc.bulk(() => {
    const at = (i: number) => (groups[i] ? { enhStereo: groups[i] } as never : {});
    const a = doc.addAtom(0, 7.2).id, b = doc.addAtom(12.5, 0, 6, at(0)).id, c = doc.addAtom(25, 7.2, 6, at(1)).id, d = doc.addAtom(37.4, 0).id;
    doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1);
    doc.addBond(b, doc.addAtom(12.5, -14.4, 8).id, 1, 'wedge');
    doc.addBond(c, doc.addAtom(25, 21.6, 8).id, 1, second);
    if (label) doc.addCaption({ x: 18, y: 45, runs: [{ text: label }], justify: 'center' });
  });
  return doc;
}

describe('a boiling point under vacuum of a compound said to decompose by "dec."', () => {
  it.each(['100 °C at 10 mm Hg (dec.)', '100 °C at 10 mm Hg, dec.', '100 °C at 10 mm Hg; dec', '100 °C at 10 mm Hg; dec. 1000 °C', '100 °C at 10 mm Hg; dec. 1000-1200 °C', '100 °C at 10 mm Hg; dec. 1000\u20111200 °C', '100 °C at 10 mm Hg; dec. 1000 ºC'])('is not carried to 1 atm: %s', (t) => {
    expect(readBoilingPoint([t])?.estimate ?? false).toBe(false);
    expect(tempCell(t, 'bp')?.estimate ?? false).toBe(false);
  });
  it.each(['100 °C at 10 mm Hg', '100 °C at 10 mm Hg (Dec. 1992)', '100 °C at 10 mm Hg (Dec 5, 1992)', '100 °C at 10 mm Hg (12-Dec-1992)', "100 °C at 10 mm Hg (Dec '92)", '100 °C at 10 mm Hg (from dec-1-ene)', '100 °C at 10 mm Hg (decane)'])('is where nothing says so: %s', (t) => {
    expect(readBoilingPoint([t])?.estimate).toBe(true);
    expect(tempCell(t, 'bp')?.estimate).toBe(true);
  });
});

describe('a temperature a compound is said to be stable to', () => {
  it.each(['Stable to 250 °C without decomposition', 'Stable up to 250 °C', 'Thermally stable to about 250 °C', 'Stable below 250 °C (482 °F)', 'stable at temperatures up to 250 °C', 'Stable until 250 °C', 'stable under 250 °C', 'Stable to >250 °C', 'Stable up to approx. 250 °C', 'Stable to at least 250 °C', 'Stable in air up to a temperature of 250 °C', 'Stable at 250 °C (482 °F)'])('is no boiling or melting point: %s', (t) => {
    expect(readBoilingPoint([t])).toBeNull();
    expect(readMeltingPoint([t])).toBeNull();
    for (const kind of ['bp', 'mp'] as const) expect(tempCell(t, kind)?.value).toBeNull();
  });
  it('leaves the one after it', () => {
    expect(readBoilingPoint(['Stable to 250 °C; boils at 300 °C'])?.c).toBe(300);
    expect(tempCell('Stable to 250 °C; boils at 300 °C', 'bp')?.value).toBe(300);
    expect(readMeltingPoint(['Stable to 50 °C; mp 200 °C'])?.c).toBe(200);
    expect(readMeltingPoint(['Stable to 300 °C; decomposes at 350 °C'])).toEqual({ c: 350, how: 'decomposes' });
  });
});

describe('a melting point after another temperature', () => {
  it('is read after "ca.", "about" or a square bracket', () => {
    for (const v of ['ca. 200 °C', 'about 200 °C', '[200 °C]', 'approx. 200 °C', '~200 °C', 'circa 200 °C', 'ca. >200 °C', 'ca. 200 °C (392 °F)', 'about 200 °C at 5 atm']) {
      expect(readMeltingPoint([`100 °C (sublimes); ${v}`])?.c, v).toBe(200);
      expect(String(tempCell(`100 °C (sublimes); ${v}`, 'mp')?.value), v).toMatch(/^[~>]?200$/);
    }
  });
  it('is not a temperature of something else', () => {
    for (const v of ['around 150 °C loses water', 'about 5 °C lower when impure', 'ca. 25 °C: slight vapor pressure', '[25 °C] density 2.1 g/cm3', 'approx 100 °C (monohydrate)']) {
      expect(readMeltingPoint([`Decomposes at 250 °C; ${v}`]), v).toEqual({ c: 250, how: 'decomposes' });
      expect(tempCell(`Decomposes at 250 °C; ${v}`, 'mp')?.value, v).toBe(250);
    }
  });
  it('is not one of decomposition for a date after it', () => {
    for (const d of ['Dec 5, 1992', 'Dec. 5, 1992', '12-Dec-1992', 'Dec. 1992']) expect(readMeltingPoint([`250 °C (${d})`]), d).toEqual({ c: 250 });
    expect(readMeltingPoint(['250 °C (dec.)'])).toEqual({ c: 250, how: 'decomposes' });
  });
  it('is a range with a non-breaking hyphen in it', () => {
    expect(tempCell('dec. 1000\u20111200 °C', 'mp')?.value).toBe('1000–1200');
    expect(readMeltingPoint(['dec. 1000\u20111200 °C'])).toEqual(readMeltingPoint(['dec. 1000-1200 °C']));
  });
});

describe('a density against water', () => {
  it.each([['(H₂O, 4 °C = 1): 1.2', 1.2], ['(water (4 °C) = 1): 0.8', 0.8], ['Relative density (water (4 °C) = 1): 0.8', 0.8], ['Density (water = 1): 0.98', 0.98], ['Density: (H₂O, 4 °C = 1): 1.2', 1.2], ['Liquid density (water = 1 at 4 °C): 0.9', 0.9]])('is read: %s', (t, d) => {
    expect(readDensity([t])).toBe(d);
    expect(densityCell(t)?.value).toBe(d);
  });
  it('is not one against air', () => {
    for (const t of ['(air (dry) = 1): 2.1', 'Relative density (air (dry) = 1): 2.1']) {
      expect(readDensity([t]), t).toBeNull();
      expect(densityCell(t)?.value ?? null, t).toBeNull();
    }
  });
});

// (what the labels say: IUPAC Recommendations 2013, P-93.1.3, rac and rel; RS and DL are the older ways)
describe('a label that says its structure is racemic', () => {
  it('is read in its older forms, and after the number', async () => {
    for (const label of ['(RS)-3', 'DL-3', 'DL-alanine', '3-rac', '3a (rac)', '3(rac)', 'S4-rac', '(DL)-3', 'D,L-3', '3 (±)', '3 (RS)', 'rac\u20113', '3-rac, 92%']) expect((await lookupKey(butanediol('wedge', label))).lookup, label).toMatch(/ \|&1:\d+,\d+\|$/);
    for (const label of ['3-rel', '3 (rel)']) expect((await lookupKey(butanediol('wedge', label))).lookup, label).toMatch(/ \|o1:\d+,\d+\|$/);
    for (const label of ['3', 'RS-3', '3-race', '3 (R)', 'DLPC', 'DL-1017', '3-rac-4', '100 rel', '3 rel. to 4', '5 rel%', '3 (rac) or (R)']) expect((await lookupKey(butanediol('wedge', label))).lookup, label).not.toContain('|');
  }, 60_000);
  it('is not the one enantiomer a sulfur center is said to be, its S a subscript', async () => {
    const doc = butanediol('wedge', 'x');
    doc.bulk(() => { for (const c of doc.captions.values()) c.runs = [{ text: '(R' }, { text: 'S', sub: true }, { text: ')-3' }]; });
    expect((await lookupKey(doc)).lookup).not.toContain('|');
  }, 60_000);
});

// (a meso compound has a mirror plane or inversion center, so is achiral: IUPAC Gold Book, "meso-compound". 2,3-Butanediol's
// zigzag with one OH up and one down has the inversion center; with both up it is one of the enantiomers)
describe('a meso compound', () => {
  it('is looked up as itself, whatever its label or groups say', async () => {
    const and = { type: 'and', group: 1 } as const, or = { type: 'or', group: 1 } as const;
    for (const doc of [butanediol('hash', 'rac-3'), butanediol('hash', undefined, [and, and]), butanediol('hash', undefined, [or, or])]) {
      const k = await lookupKey(doc);
      expect(k.smiles).toContain('@');
      expect(k.lookup).toBe(k.smiles);
    }
  }, 60_000);
  it('is asked of the engine once more, and a single center not at all', async () => {
    let asked = 0;
    const count = (mols: { molblock: string; map: number[] }[]) => { asked++; return analyze(mols); };
    const calls = async (doc: Doc) => {
      const m = drawnOutMolfile(doc, [...doc.atoms.keys()], {}, []), [r] = (await analyze([{ molblock: m.molblock, map: m.map }])).results;
      asked = 0;
      await addLookups(doc, [{ r, atoms: doc.atoms.keys(), species: undefined }], [], count);
      return asked;
    };
    expect(await calls(butanediol('hash', 'rac-3'))).toBe(1);
    const one = butanediol('hash', 'rac-3');
    one.bulk(() => { for (const b of one.bonds.values()) if (b.display === 'hash') b.display = 'plain'; });
    expect(await calls(one)).toBe(0);
  }, 60_000);
  it('is one far from the middle of the page too', async () => {
    const doc = butanediol('hash', 'rac-3');
    doc.bulk(() => { for (const a of doc.atoms.values()) { a.x += 5e6; a.y += 5e6; } for (const c of doc.captions.values()) { c.x += 5e6; c.y += 5e6; } });
    expect(drawnOutMolfile(doc, [...doc.atoms.keys()], {}, []).molblock).toContain('V3000');
    const k = await lookupKey(doc);
    expect(k.lookup).toBe(k.smiles);
  }, 60_000);
  it('is not one with a group of only some of its centers, nor the chiral diastereomer', async () => {
    const and = { type: 'and', group: 1 } as const;
    expect((await lookupKey(butanediol('hash', undefined, [and]))).lookup).toContain('|');
    expect((await lookupKey(butanediol('hash', undefined, [and, { type: 'and', group: 2 }]))).lookup).toContain('|');
    expect((await lookupKey(butanediol('wedge', undefined, [and, and]))).lookup).toContain('|');
  }, 60_000);
});

describe('Insert Hazards under a racemate', () => {
  const c = { cid: 1, title: 'x', iupac: '', cas: [], hazards: { signal: 'Warning', pictograms: [], statements: [{ code: 'H319', text: 'Causes serious eye irritation' }] }, meltingPoint: [], boilingPoint: [], density: [] } as unknown as Compound;
  const text = (...a: Parameters<typeof pubchemRuns>) => pubchemRuns(...a)?.map((r) => r.text).join('');
  it('says they are the enantiomer\'s', () => {
    expect(text('pchaz', c, 'drawn')).toBe('Warning (enantiomer)\nH319 Causes serious eye irritation');
    expect(text('pchaz', { ...c, hazards: { ...c.hazards, signal: null } } as Compound, 'drawn')).toBe('Hazards of the enantiomer\nH319 Causes serious eye irritation');
    expect(text('pchaz', c)).toBe('Warning\nH319 Causes serious eye irritation');
    expect(text('pchaz', c, 'without')).toBe('Warning\nH319 Causes serious eye irritation');
  });
});
