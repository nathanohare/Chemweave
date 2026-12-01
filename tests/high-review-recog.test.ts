// @vitest-environment jsdom
// Fixes from the outside review (high): Import Structures and Make Editable read only the part of a
// picture its crop shows; the structure reader's wedges, bracket hydrogens, radicals and D/T; the
// text reader's model in the web build; the Structure from Sequence example; split CH2 rows in the
// NMR table; ranges in PubChem's bench values.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { implicitHydrogens } from '../src/chem/elements';
import type { ReadGraph } from '../src/recognise/molscribe';
import { addReadAt, parseSymbol } from '../src/recognise/to-drawing';
import { picturePixels, selectedPictures } from '../src/ui/import-structures';
import type { Pixels } from '../src/recognise/picture';
import { LOWERCASE_D_EXAMPLE } from '../src/ui/sequence-dialog';
import { parsePeptide, threeLetter } from '../src/chem/biopolymer';
import type { NamerGraph } from '../src/chem/namer-graph';
import { protonGroups } from '../src/chem/nmr/coupling';
import { envCodes } from '../src/chem/nmr/env';
import { nmrRows, splitRows, type NmrRow } from '../src/ui/nmr-panel';
import { readDensity, readPressure } from '../src/chem/bench';

/** A picture `w` × 1 whose columns are the colours given. */
const strip = (cols: [number, number, number][]): Pixels => {
  const data = new Uint8ClampedArray(cols.length * 4);
  cols.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  return { width: cols.length, height: 1, data };
};

describe('Import Structures from Picture reads only what a cropped picture shows', () => {
  it('leaves out the part the crop hides, before anything reads or sends it', async () => {
    const RED: [number, number, number] = [255, 0, 0], BLUE: [number, number, number] = [0, 0, 255];
    // a picture whose left half (red) is cropped off: only the blue half shows
    const [pic] = selectedPictures([{ src: 'data:image/png;base64,AAAA', crop: { l: 0.5, t: 0, r: 0, b: 0 } }]);
    expect(pic.crop).toEqual({ l: 0.5, t: 0, r: 0, b: 0 });
    const px = await picturePixels(pic, async () => strip([RED, RED, BLUE, BLUE]));
    expect(px!.width).toBe(2);
    expect([...px!.data]).toEqual([0, 0, 255, 255, 0, 0, 255, 255]);
    // an uncropped picture is read whole
    const [whole] = selectedPictures([{ src: 'data:image/png;base64,AAAA' }]);
    expect((await picturePixels(whole, async () => strip([RED, BLUE])))!.width).toBe(2);
  });
});

/** A read structure: its symbols, and bonds as [a, b, type] with the type set both ways as molscribe.ts bondsFrom sets it. */
const graph = (symbols: string[], bonds: [number, number, number][]): ReadGraph => {
  const edges = symbols.map(() => symbols.map(() => 0));
  for (const [a, b, t] of bonds) { edges[a][b] = t; edges[b][a] = t === 5 ? 6 : t === 6 ? 5 : t; }
  return { smiles: '', symbols, coords: symbols.map((_, i) => [i / 10, 0]), edges, atomScores: symbols.map(() => 1), confidence: 1 };
};
const place = (g: ReadGraph) => {
  const doc = new Doc();
  let ids: number[] = [];
  doc.edit('Read', () => { ids = addReadAt(doc, g, g.symbols.map((_, i) => [i * 30, (i % 2) * 20])).ids; });
  return { doc, ids };
};
const hOf = (doc: Doc, id: number) => { const a = doc.atoms.get(id)!; return implicitHydrogens(a.z, doc.valenceSum(id), a.charge); };

describe('the structure reader', () => {
  it('draws a wedge from its stereocentre when the centre was read after the atom it points to', () => {
    // (R)-butan-2-ol read as C, [C@@H], O, CC: the reader's wedge runs from atom 1 (the stereocentre)
    // to atom 0. A wedge's narrow end is at the stereocentre (IUPAC, Graphical representation of
    // stereochemical configuration, Pure Appl. Chem. 2006, 78, 1897, ST-1.1).
    const g = graph(['C', '[C@@H]', 'O', 'C', 'C'], [[1, 0, 5], [1, 2, 1], [1, 3, 1], [3, 4, 1]]);
    const { doc, ids } = place(g);
    const wedges = [...doc.bonds.values()].filter((b) => b.display !== 'solid');
    expect(wedges).toHaveLength(1);
    expect(wedges[0].a1).toBe(ids[1]);
    expect(wedges[0].a2).toBe(ids[0]);
    expect(wedges[0].display).toBe('wedge');
  });

  it('keeps the hydrogens written in brackets: [CH2]C is the ethyl radical, not ethane', () => {
    // ethyl radical, CH3CH2• (C2H5, one unpaired electron on the CH2): Clayden, Greeves & Warren,
    // Organic Chemistry, 2nd ed., ch. 37 (radicals)
    const { doc, ids } = place(graph(['[CH2]', 'C'], [[0, 1, 1]]));
    expect(doc.atoms.get(ids[0])!.radical).toBe('doublet');
    expect(hOf(doc, ids[0])).toBe(2);
    expect(hOf(doc, ids[1])).toBe(3);
    // an atom written without brackets, and one in brackets with its full count, stay as they were
    const plain = place(graph(['[CH3]', 'C'], [[0, 1, 1]]));
    expect(plain.doc.atoms.get(plain.ids[0])!.radical).toBeUndefined();
    expect(hOf(plain.doc, plain.ids[0])).toBe(3);
  });

  it('reads D and T as hydrogen of mass 2 and 3', () => {
    // D is ²H and T is ³H (IUPAC Nomenclature of Inorganic Chemistry, Recommendations 2005, IR-3.3.2)
    expect(parseSymbol('[D]')).toMatchObject({ z: 1, isotope: 2 });
    expect(parseSymbol('D')).toMatchObject({ z: 1, isotope: 2 });
    expect(parseSymbol('[T]')).toMatchObject({ z: 1, isotope: 3 });
    // a mass written with it is kept
    expect(parseSymbol('[2H]')).toMatchObject({ z: 1, isotope: 2 });
    const { doc, ids } = place(graph(['C', '[D]'], [[0, 1, 1]]));
    expect(doc.atoms.get(ids[1])!).toMatchObject({ z: 1, isotope: 2 });
  });
});

describe('Structure from Sequence', () => {
  it('reads its own example for small letters as the residues it names', () => {
    // a small letter is the D-amino acid (the dialog's Small letters are D-amino acids)
    const r = parsePeptide(LOWERCASE_D_EXAMPLE.seq, true);
    expect(r.problems).toEqual([]);
    expect(r.residues.map((x) => `${x.d ? 'D' : 'L'}-${threeLetter(x.code)}`).join(', ')).toBe(LOWERCASE_D_EXAMPLE.reads);
  });
});

const atom = (el: string, h: number, legacy: string | null = null) => ({ el, q: 0, iso: 0, legacy, cip: legacy, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
const bond = (u: number, v: number, o = 1) => ({ u, v, o, ez: null, ring: false });
const hit = (value: number) => ({ value, spread: 0.1, radius: 3, n: 12 });

/** Rows with the multiplets from the predicted couplings, as the panel makes them. */
function rowsOf(g: NamerGraph, h1: number[]): NmrRow[] {
  const rows = nmrRows(g, g.atoms.map((a, i) => ({ atom: i, c13: a.el === 'C' ? hit(30) : null, h1: a.h ? hit(h1[i]) : null, hCount: a.h })));
  const codes = envCodes(g).map((c) => c[c.length - 1]);
  const rowOf = g.atoms.map(() => -1);
  rows.forEach((r, k) => { for (const a of r.atoms) rowOf[a] = k; });
  for (const gr of protonGroups(g, h1, codes)) { const r = rows[rowOf[gr.atoms[0]]]; if (r && g.atoms[gr.atoms[0]].el === 'C') { r.mult = gr.mult; r.j = gr.j; } }
  return rows;
}

describe('NMR table: a CH2 split into two rows', () => {
  it('gives a diastereotopic CH2 proton one geminal coupling, not two', () => {
    // (R)-butan-2-ol, CH3-CH2-CH(OH)-CH3: the CH2 next to the stereocentre has diastereotopic
    // protons, which couple to each other once (2J of an sp3 CH2 about −12 to −15 Hz; Pretsch et al.,
    // Structure Determination of Organic Compounds, 4th ed., 2009, 1H NMR, coupling constants)
    const g: NamerGraph = { atoms: [atom('C', 3), atom('C', 2), atom('C', 1, 'R'), atom('O', 1), atom('C', 3)], bonds: [bond(0, 1), bond(1, 2), bond(2, 3), bond(2, 4)] };
    const rows = rowsOf(g, [0.93, 1.48, 3.72, 2.0, 1.18]);
    const before = rows.find((r) => r.atoms[0] === 1)!;
    expect(before.j!.filter((j) => j >= 10)).toHaveLength(1);
    const split = splitRows(rows, { 1: 0.1 }, g).filter((r) => r.atoms[0] === 1);
    expect(split).toHaveLength(2);
    for (const r of split) {
      expect(r.j!.filter((j) => j >= 10)).toHaveLength(1);
      expect(r.mult!.length).toBe(r.mult!.match(/sext|sept|oct|non|[dtqp]/g)!.join('').length);
    }
  });

  it('gives each proton of a terminal =CH2 one coupling across the double bond and no 12.5 Hz geminal one', () => {
    // but-1-ene, CH2=CH-CH2-CH3: the =CH2 protons couple to the =CH by about 17 Hz (trans, 12 to
    // 18 Hz) and 10 Hz (cis, 6 to 12 Hz), and to each other by only 0 to 3 Hz (Pretsch et al., 4th ed.,
    // 2009, 1H NMR of alkenes; Silverstein, Spectrometric Identification of Organic Compounds, 7th
    // ed., ch. 3)
    const g: NamerGraph = { atoms: [atom('C', 2), atom('C', 1), atom('C', 2), atom('C', 3)], bonds: [bond(0, 1, 2), bond(1, 2), bond(2, 3)] };
    const rows = rowsOf(g, [4.95, 5.8, 2.05, 1.0]);
    const split = splitRows(rows, { 0: 0.06 }, g).filter((r) => r.atoms[0] === 0);
    expect(split.map((r) => r.pair)).toEqual(['hi', 'lo']);
    for (const r of split) {
      expect(r.j!.some((j) => Math.abs(j - 12.5) < 0.05)).toBe(false);
      expect(r.j!.filter((j) => j >= 6)).toHaveLength(1);
    }
    const big = (r: NmrRow) => r.j!.find((j) => j >= 6)!;
    expect(big(split[0])).toBeGreaterThanOrEqual(12);
    expect(big(split[0])).toBeLessThanOrEqual(18);
    expect(big(split[1])).toBeGreaterThanOrEqual(6);
    expect(big(split[1])).toBeLessThanOrEqual(12);
  });
});

describe('bench values written as a range', () => {
  // the text as PubChem's sources write a range; the value read is its first number, as for
  // temperatures ("40-42 °C"), never the second number read as negative
  it('reads a density range by its first number', () => {
    expect(readDensity(['0.86-0.88 g/cm3 at 20 °C'])).toBeCloseTo(0.86);
    expect(readDensity(['0.86 - 0.88 g/mL'])).toBeCloseTo(0.86);
  });
  it('reads a vapor pressure range by its first number', () => {
    // 1 mm Hg = 133.322 Pa (NIST SP 811, appendix B.8)
    expect(readPressure(['10-12 mm Hg at 25 °C'])).toBeCloseTo(1.33322, 4);
    expect(readPressure(['-5 kPa'])).toBeCloseTo(-5);
  });
});
