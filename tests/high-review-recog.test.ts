// @vitest-environment jsdom
// Fixes from the outside review (high): Import Structures and Make Editable read only the part of a
// picture its crop shows; the structure reader's wedges, bracket hydrogens, radicals and D/T; the
// text reader's model in the web build; the Structure from Sequence example; split CH2 rows in the
// NMR table; ranges in PubChem's bench values.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { implicitHydrogens } from '../src/chem/elements';
import type { ReadGraph } from '../src/recognise/molscribe';
import { addReadAt, parseSymbol, type Placed } from '../src/recognise/to-drawing';
import { picturePixels, selectedPictures } from '../src/ui/import-structures';
import { shownPart, type Pixels } from '../src/recognise/picture';
import { labelledAtoms } from '../src/recognise/editable';
import { LOWERCASE_D_EXAMPLE } from '../src/ui/sequence-dialog';
import { parsePeptide, threeLetter } from '../src/chem/biopolymer';
import type { NamerGraph } from '../src/chem/namer-graph';
import { protonGroups } from '../src/chem/nmr/coupling';
import { envCodes } from '../src/chem/nmr/env';
import { nmrRows, splitRows, type NmrRow } from '../src/ui/nmr-panel';
import { readDensity, readPressure, readTemperature } from '../src/chem/bench';

/** A picture `w` × 1 whose columns are the colours given. */
const strip = (cols: [number, number, number][]): Pixels => {
  const data = new Uint8ClampedArray(cols.length * 4);
  cols.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
  return { width: cols.length, height: 1, data };
};

const picture = { kind: 'picture', id: 1, x1: 0, y1: 0, x2: 4, y2: 1, src: 'data:image/png;base64,AAAA' } as const;

describe('Import Structures from Picture reads only what a cropped picture shows', () => {
  it('leaves out the part the crop hides, before anything reads or sends it', async () => {
    const RED: [number, number, number] = [255, 0, 0], BLUE: [number, number, number] = [0, 0, 255];
    // a picture whose left half (red) is cropped off: only the blue half shows
    const [pic] = await selectedPictures([{ ...picture, crop: { l: 0.5, t: 0, r: 0, b: 0 } }]);
    expect(pic.crop).toEqual({ l: 0.5, t: 0, r: 0, b: 0 });
    const px = await picturePixels(pic, async () => strip([RED, RED, BLUE, BLUE])) as Pixels;
    expect(px.width).toBe(2);
    expect([...px.data]).toEqual([0, 0, 255, 255, 0, 0, 255, 255]);
    // an uncropped picture is read whole
    const [whole] = await selectedPictures([picture]);
    expect((await picturePixels(whole, async () => strip([RED, BLUE])) as Pixels).width).toBe(2);
  });

  it('takes a side whose crop is not a number as not cropped, and says when the part shown is too large', async () => {
    const RED: [number, number, number] = [255, 0, 0], BLUE: [number, number, number] = [0, 0, 255];
    // (a damaged file's crop: the left side is no number, the right half is cropped off)
    const px = shownPart(strip([RED, RED, BLUE, BLUE]), { l: NaN, t: 0, r: 0.5, b: Infinity })!;
    expect(px.width).toBe(2);
    expect(px.height).toBe(1);
    expect([...px.data]).toEqual([255, 0, 0, 255, 255, 0, 0, 255]);
    // a crop reaching far outward makes a part too large to read: that, not an unreadable picture
    const [far] = await selectedPictures([{ ...picture, crop: { l: -5000, t: -5000, r: 0, b: 0 } }]);
    expect(await picturePixels(far, async () => strip([BLUE]))).toBe('too large');
    expect(await picturePixels(far, async () => null)).toBeNull();
  });

  it('is given the selected pictures with their crops by the command itself', () => {
    // (main.ts can't be loaded in a test: its Import Structures from Picture command is checked
    // to hand the selected pictures over through selectedPictures, which keeps each crop)
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
    const body = /async function importPicture\(\): Promise<void> \{([\s\S]*?)\n\}/.exec(main)![1];
    expect(body).toMatch(/selectedPictures\(sel\)/);
    expect(body).not.toMatch(/fromDataUrl/);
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

  it('draws a wedge from the end that can be a stereocentre when the atoms are read without stereo', () => {
    // The decoder writes its atoms plainly (C, not [C@@H]); the stereo is the bond reader's. A wedge's
    // narrow end is at the stereocentre (IUPAC, Graphical representation of stereochemical
    // configuration, Pure Appl. Chem. 2006, 78, 1897, ST-1.1), which has three or four bonds and
    // no double bond (a stereocentre is an sp3 atom with four different groups: Clayden, Greeves &
    // Warren, Organic Chemistry, 2nd ed., 2012, the chapter on stereochemistry).
    const wedgeOf = (g: ReadGraph) => {
      const { doc, ids } = place(g);
      const w = [...doc.bonds.values()].filter((b) => b.display !== 'solid');
      expect(w).toHaveLength(1);
      return { from: ids.indexOf(w[0].a1), to: ids.indexOf(w[0].a2), display: w[0].display };
    };
    // butan-2-ol, C0-C1(O2)-C3-C4, the wedge read from the methyl (atom 0) as a hash: drawn from C1
    expect(wedgeOf(graph(['C', 'C', 'O', 'C', 'C'], [[0, 1, 6], [1, 2, 1], [1, 3, 1], [3, 4, 1]]))).toEqual({ from: 1, to: 0, display: 'wedge' });
    // 3-methylbut-3-en-2-ol, CH2=C(CH3)-CH(OH)-CH3: both ends have three bonds; the sp3 one (atom 1) is the centre
    expect(wedgeOf(graph(['C', 'C', 'C', 'C', 'O', 'C'], [[0, 1, 5], [0, 2, 2], [0, 3, 1], [1, 4, 1], [1, 5, 1]]))).toEqual({ from: 1, to: 0, display: 'hashWedge' });
    // a hydrogen drawn on a stereocentre: the wedge starts at the carbon
    expect(wedgeOf(graph(['[H]', 'C', 'O', 'C', 'C'], [[0, 1, 6], [1, 2, 1], [1, 3, 1], [1, 4, 1]]))).toEqual({ from: 1, to: 0, display: 'wedge' });
  });

  it('draws a wedge between two stereocentres from the one with no other wedge', () => {
    // butane-2,3-diol, CH3-CH(OH)-CH(OH)-CH3, with both centres read as such: atom 0 has its own
    // hashed bond to its OH, so the wedge between them is atom 1's (each stereocentre is drawn with
    // one wedge or hash; IUPAC 2006, ST-1.1)
    const g = graph(['[C@@H]', '[C@H]', 'O', 'C', 'O', 'C'], [[0, 1, 5], [0, 2, 6], [0, 3, 1], [1, 4, 1], [1, 5, 1]]);
    const { doc, ids } = place(g);
    const between = [...doc.bonds.values()].find((b) => [b.a1, b.a2].includes(ids[0]) && [b.a1, b.a2].includes(ids[1]))!;
    expect(between.a1).toBe(ids[1]);
    expect(between.display).toBe('hashWedge');
    // with nothing to tell them apart, the end read first
    const tie = place(graph(['[C@@H]', '[C@H]', 'O', 'C', 'O', 'C'], [[0, 1, 5], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]]));
    const t = [...tie.doc.bonds.values()].find((b) => b.display !== 'solid')!;
    expect(t.a1).toBe(tie.ids[0]);
  });

  it('flags a stereocentre read with a bond missing instead of making it a radical', () => {
    // [C@@H] with only two bonds: a stereocentre has four groups (here three bonds and its H), so a
    // bond was missed; a radical carbon is not a stereocentre (Clayden, Greeves & Warren, Organic
    // Chemistry, 2nd ed., 2012, the chapter on radical reactions: a radical carbon is planar)
    const g = graph(['C', '[C@@H]', 'O'], [[0, 1, 1], [1, 2, 1]]);
    const doc = new Doc();
    let placed: Placed = { ids: [], problems: [] };
    doc.edit('Read', () => { placed = addReadAt(doc, g, [[0, 0], [30, 0], [60, 0]]); });
    const a = doc.atoms.get(placed.ids[1])!;
    expect(a.radical).toBeUndefined();
    expect(a.label).toBe('CH');
    expect(placed.problems.some((p) => /stereocenter/.test(p))).toBe(true);
    // and is drawn with its label where Make Editable places the atoms
    expect(labelledAtoms(g)).toEqual([false, true, true]);
    // more hydrogens written than its bonds leave room for: a misreading, so the rule's count is
    // kept (carbon has four bonds: here three and a drawn hydrogen, so no more hydrogens)
    const four = place(graph(['[C@H]', 'C', 'O', 'C', '[H]'], [[0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, 1]]));
    expect(four.doc.atoms.get(four.ids[0])!.label ?? null).toBeNull();
    expect(hOf(four.doc, four.ids[0])).toBe(0);
  });

  it('keeps the hydrogens written in brackets: [CH2]C is the ethyl radical, not ethane', () => {
    // ethyl radical, CH3CH2• (C2H5, one unpaired electron on the CH2): Clayden, Greeves & Warren,
    // Organic Chemistry, 2nd ed., 2012, the chapter on radical reactions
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
    // D is ²H and T is ³H (IUPAC Nomenclature of Inorganic Chemistry, Recommendations 2005, IR-3.3, isotopes)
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

  it('gives a CH2 proton with no geminal coupling of its own one of about 12.5 Hz', () => {
    // propane, CH3-CH2-CH3: the CH2 protons are not diastereotopic (no gem-sp3 coupling predicted),
    // so each proton of a split row gets its partner's geminal coupling (2J of an sp3 CH2 about −12
    // to −15 Hz) beside the vicinal ones to the CH3 groups (3J about 7 Hz; Pretsch et al., 4th ed.,
    // 2009, 1H NMR, coupling constants)
    const g: NamerGraph = { atoms: [atom('C', 3), atom('C', 2), atom('C', 3)], bonds: [bond(0, 1), bond(1, 2)] };
    const rows = rowsOf(g, [0.9, 1.33, 0.9]);
    const row = rows.find((r) => r.atoms[0] === 1)!;
    expect(row.j!.filter((j) => j >= 10)).toHaveLength(0);
    const split = splitRows(rows, { 1: 0.1 }, g).filter((r) => r.atoms[0] === 1);
    expect(split).toHaveLength(2);
    for (const r of split) {
      expect(r.j!.filter((j) => j >= 12 && j <= 15)).toHaveLength(1);
      expect(r.j!.some((j) => j >= 6 && j <= 8)).toBe(true);
      expect(r.mult!.startsWith('d')).toBe(true);
    }
  });

  it('gives each proton of a terminal =CH2 one coupling across the double bond and no 12.5 Hz geminal one', () => {
    // but-1-ene, CH2=CH-CH2-CH3: the =CH2 protons couple to the =CH by about 17 Hz (trans, 12 to
    // 18 Hz) and 10 Hz (cis, 6 to 12 Hz), and to each other by only 0 to 3 Hz (Pretsch et al., 4th ed.,
    // 2009, 1H NMR of alkenes; Silverstein, Webster & Kiemle, Spectrometric Identification of Organic
    // Compounds, 7th ed., 2005, the chapter on proton NMR)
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
  it('reads a value written after an abbreviation\'s point, or with an uncertainty, by its number', () => {
    // ethanol boils at 78 °C (CRC Handbook of Chemistry and Physics, physical constants of organic
    // compounds); the text is as a source writes it, run together
    expect(readTemperature(['b.p.78 °C'])).toBeCloseTo(78);
    expect(readTemperature(['m.p.-114 °C'])).toBeCloseTo(-114);
    // a value with its uncertainty is read by the value, never the uncertainty
    expect(readDensity(['1.2±0.1 g/cm3'])).toBeCloseTo(1.2);
    expect(readPressure(['5.0±0.5 kPa'])).toBeCloseTo(5);
    expect(readTemperature(['78±2 °C'])).toBeCloseTo(78);
  });
  it('reads a vapor pressure range by its first number', () => {
    // 1 mm Hg = 133.322 Pa (NIST SP 811, appendix B.8)
    expect(readPressure(['10-12 mm Hg at 25 °C'])).toBeCloseTo(1.33322, 4);
    expect(readPressure(['-5 kPa'])).toBeCloseTo(-5);
  });
});
