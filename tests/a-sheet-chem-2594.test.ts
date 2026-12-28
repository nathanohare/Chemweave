// @vitest-environment jsdom
//
// Tables giving wrong chemistry (coordinators #2594): isomers and SMILES that Remove Duplicates and Highlight Duplicate Values took
// for one compound, a plate's yields typed with their unit, the enantiomeric excess template, and a chemistry formula typed over in Excel.
// That cis- and trans-diamminedichloroplatinum(II) are two compounds is from the IUPAC Red Book 2005, IR-9.3.3.3.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps } from '../src/chem/props';
import { Workbook, type ChemHost } from '../src/sheet/workbook';
import { SheetChem } from '../src/sheet/sheet-chem';
import { CellError } from '../src/sheet/values';
import { keyOf } from '../src/sheet/refs';
import type { MolProps } from '../src/sheet/properties';
import { removeDuplicates } from '../src/sheet/data-tools';
import { newCondFormat } from '../src/sheet/conditional';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { writeXlsx, readXlsx } from '../src/io/xlsx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

type P = [number, number];
const X: P[] = [[-14, -14], [14, -14], [14, 14], [-14, 14]], CROSS: P[] = [[0, -20], [20, 0], [0, 20], [-20, 0]];
/** A metal in the middle of ligands of one atom each at these places. */
const metal = (z: number, ligands: number[], at: P[]): Contents => {
  const d = new Doc();
  d.begin('Draw');
  const add = (x: number, y: number, el: number) => { const a = d.addAtom(x, y); d.updateAtom(a.id, { z: el }); return a.id; };
  const m = add(0, 0, z);
  ligands.forEach((l, i) => d.addBond(m, add(at[i][0], at[i][1], l), 1, 'solid'));
  d.commit();
  return JSON.parse(JSON.stringify({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] })) as Contents;
};
/** The same with two methyls on each ligand atom of element z. */
const withMethyls = (c: Contents, z: number): Contents => {
  const d = new Doc();
  d.restoreContents(c);
  d.reserveIds(100);
  d.begin('Draw');
  for (const a of [...d.atoms.values()].filter((x) => x.z === z)) for (const side of [1, -1]) d.addBond(a.id, d.addAtom(a.x * 1.5 - (side * a.y * 14) / 20, a.y * 1.5 + (side * a.x * 14) / 20).id, 1, 'solid');
  d.commit();
  return JSON.parse(JSON.stringify({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] })) as Contents;
};
const cis = (at = X) => metal(78, [7, 7, 17, 17], at), trans = (at = X) => metal(78, [7, 17, 7, 17], at);

/** A sheet with these drawings down column A under a heading, their molecules worked out. */
const drawnSheet = async (...drawings: Contents[]) => {
  const wb = new Workbook();
  const chem = new SheetChem({ ready: true, props: async (mols: string[]) => mols.map((m) => molProps(RDKit, m)), substructure: async () => ({ results: [] }) } as unknown as ConstructorParameters<typeof SheetChem>[0], (c) => structureMolfile(c, ACS_1996));
  chem.onAnswers = () => wb.recalc();
  wb.chem = chem;
  wb.edit('Enter', () => { wb.sheet.setInput(0, 0, 'Structure'); drawings.forEach((c, i) => wb.sheet.setStructure(1 + i, 0, c)); });
  wb.sheet.value(1, 0);
  for (let i = 0; i < 4 && chem.busy; i++) await chem.settled();
  return wb;
};
const typedSheet = (...texts: string[]) => { const wb = new Workbook(); wb.edit('Enter', () => texts.forEach((t, r) => wb.sheet.setInput(r, 0, t))); return wb; };
const remove = (wb: Workbook, last: number) => { let out = { removed: 0, kept: 0 }; wb.edit('Remove Duplicates', () => { out = removeDuplicates(wb.sheet, { r1: 0, c1: 0, r2: last, c2: 0 }, [0], true); }); return out; };
/** The rows of A1 to A(last + 1) that Highlight Duplicate Values marks. */
const marked = (wb: Workbook, last: number, first = 0): number[] => {
  wb.sheet.condFormats = [newCondFormat([{ r1: first, c1: 0, r2: last, c2: 0 }], { kind: 'duplicates', look: { fill: '#ffc7ce' } })];
  return Array.from({ length: last + 1 }, (_, r) => r).filter((r) => wb.sheet.condLook(r, 0)?.fill);
};

describe('isomers with one SMILES, drawn in cells', () => {
  it('Remove Duplicates keeps cisplatin and transplatin', async () => {
    const wb = await drawnSheet(cis(), trans());
    expect(wb.sheet.value(1, 0)).toBe(wb.sheet.value(2, 0));
    expect(remove(wb, 2)).toMatchObject({ removed: 0, kept: 2 });
  });
  it('Remove Duplicates still takes out a second cisplatin, drawn another way', async () => {
    expect(remove(await drawnSheet(cis(), trans(), cis(CROSS)), 3)).toMatchObject({ removed: 1, kept: 2 });
  });
  it('and a second triamminechloroplatinum, which has one isomer, drawn well or not', async () => {
    const skew: P[] = [[-14, -14], [2, -20], [20, 3], [-14, 14]];
    expect(remove(await drawnSheet(metal(78, [7, 7, 7, 17], X), metal(78, [7, 7, 7, 17], skew)), 2)).toMatchObject({ removed: 1, kept: 1 });
  });
  it.each([['PtCl2(SMe2)2', 16], ['PtCl2(OMe2)2', 8]])('Remove Duplicates keeps cis- and trans-%s, whose neutral ligands are drawn with plain bonds', async (_name, z) => {
    const one = (l: number[]) => { const c = metal(78, l, CROSS); return withMethyls(c, z); };
    expect(remove(await drawnSheet(one([z, z, 17, 17]), one([z, 17, z, 17]), one([z, z, 17, 17])), 3)).toMatchObject({ removed: 1, kept: 2 });
  });
  it('and two compounds whose number format hides them', async () => {
    const wb = await drawnSheet(cis(), metal(78, [7, 7, 17, 35], X), cis());
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 3, c2: 0 }, { numFmt: ';;;' });
    expect(remove(wb, 3)).toMatchObject({ removed: 1, kept: 2 });
  });
  it('Highlight Duplicate Values marks neither of cisplatin and transplatin, and both of two cisplatins', async () => {
    expect(marked(await drawnSheet(cis(), trans()), 2)).toEqual([]);
    expect(marked(await drawnSheet(cis(), trans(), cis(CROSS)), 3)).toEqual([1, 3]);
  });
});

describe('SMILES that differ in their capitals only', () => {
  // no source needed: a small letter is an aromatic atom (OpenSMILES specification 1.0, section 3.5), so these are two compounds
  it.each([
    ['*c1ccccc1', '*C1CCCCC1'], // phenyl and cyclohexyl with an open end
    ['c1ccccc1>>Brc1ccccc1', 'C1CCCCC1>>BrC1CCCCC1'], // reactions
    ['c1ccccc1~[Cr]', 'C1CCCCC1~[Cr]'], // any bond
    ['[Pt]<-Sc1ccccc1', '[Pt]<-SC1CCCCC1'], // a dative bond
  ])('Remove Duplicates keeps %s and %s', (a, b) => {
    expect(remove(typedSheet('SMILES', a, b, a), 3)).toMatchObject({ removed: 1, kept: 2 });
  });
  it('Highlight Duplicate Values tells benzene from cyclohexane, with its heading in the range or above it', () => {
    expect(marked(typedSheet('SMILES', 'c1ccccc1', 'C1CCCCC1', 'c1ccccc1'), 3)).toEqual([1, 3]);
    expect(marked(typedSheet('SMILES', '*c1ccccc1', '*C1CCCCC1'), 2, 1)).toEqual([]);
  });
  it('Highlight Duplicate Values finds a SMILES again in the next column, whatever that holds', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Enter', () => [['SMILES', 'Notes'], ['CCO', 'CCO'], ['c1ccccc1', 'C1CCCCC1'], ['CC=O', 'to do']].forEach((l, r) => l.forEach((t, c) => s.setInput(r, c, t))));
    s.condFormats = [newCondFormat([{ r1: 1, c1: 0, r2: 3, c2: 1 }], { kind: 'duplicates', look: { fill: '#ffc7ce' } })];
    expect([1, 2, 3].map((r) => [0, 1].filter((c) => s.condLook(r, c)?.fill))).toEqual([[0, 1], [], []]);
  });
  it('Highlight Duplicate Values goes by the text itself where a number format hides it', () => {
    const wb = typedSheet('one', 'two', 'one');
    wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 2, c2: 0 }, { numFmt: ';;;' });
    expect(marked(wb, 2)).toEqual([0, 2]);
  });
  it('a rule on the whole column reads its heading: cobalt is not carbon monoxide', () => {
    expect(marked(typedSheet('Formula', 'Co', 'CO', 'Co'), 3)).toEqual([1, 3]);
  });
  // no source needed: the same two SMILES as above
  it('UNIQUE lists benzene and cyclohexane, and a word once whatever its capitals', () => {
    const wb = typedSheet('c1ccccc1', 'C1CCCCC1', 'c1ccccc1');
    wb.edit('Type', () => { ['Benzene', 'benzene', 'Toluene'].forEach((t, r) => wb.sheet.setInput(r, 1, t)); wb.sheet.setInput(0, 3, '=UNIQUE(A1:A3)'); wb.sheet.setInput(0, 4, '=UNIQUE(B1:B3)'); });
    expect([0, 1, 2].map((r) => wb.sheet.value(r, 3))).toEqual(['c1ccccc1', 'C1CCCCC1', null]);
    expect([0, 1, 2].map((r) => wb.sheet.value(r, 4))).toEqual(['Benzene', 'Toluene', null]);
  });
  it('Highlight Duplicate Values still ignores the capitals of words, as Excel does', () => {
    expect(marked(typedSheet('Name', 'Benzene', 'benzene', 'Toluene'), 3)).toEqual([1, 2]);
    const wb = typedSheet('5', "'5", '5', 'x');
    expect(marked(wb, 3)).toEqual([0, 2]);
  });
});

describe('the screening plate', () => {
  it.each(['header', 'cell', 'both'] as const)('a yield typed with a percent sign is as one typed without (units: %s)', (units) => {
    const plates = SHEET_TEMPLATES.map((t) => t.make(units)).filter((wb) => wb.sheets[0].name === 'Plate map');
    expect(plates.length).toBeGreaterThan(0);
    for (const wb of plates) {
      const res = wb.sheets[1];
      wb.edit('Type', () => { res.typeInput(2, 1, '90%'); res.typeInput(2, 2, '50'); res.typeInput(4, 5, '70 %'); });
      expect([res.value(2, 1), res.value(2, 2), res.value(4, 5)]).toEqual([90, 50, 70]);
    }
  });
  it('a letter typed in a well does not hide the row\'s own', () => {
    for (const wb of SHEET_TEMPLATES.map((x) => x.make('header')).filter((x) => x.sheets[0].name === 'Plate map')) {
      const res = wb.sheets[1];
      wb.edit('Type', () => { res.typeInput(2, 1, 'X'); res.typeInput(2, 2, 'OK'); res.typeInput(2, 3, '90%'); });
      expect(res.value(2, 3)).toBe(90);
    }
  });
  it('a cell beside other letters and numbers is no well', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'Yield (%) of each'); s.setInput(1, 0, 'Entry'); s.setInput(1, 1, '1'); s.setInput(2, 0, 'B'); s.typeInput(2, 1, '90%'); });
    expect(s.value(2, 1)).toBe(0.9);
  });
});

describe('the enantiomeric excess template', () => {
  const ee = (a: number, b: number) => { const wb = SHEET_TEMPLATES.find((t) => t.id === 'ee-areas')!.make('header'), s = wb.sheets[0]; wb.edit('Type', () => { s.setInput(1, 1, String(a)); s.setInput(1, 2, String(b)); }); return [3, 4, 5].map((c) => s.value(1, c)); };
  // no source needed: arithmetic, 100·|a − b|/(a + b)
  it('names no major peak for a racemate', () => expect(ee(50, 50)).toEqual(['50.0:50.0', 0, 'neither']));
  it('gives nothing for a negative area', () => expect(ee(110, -10)).toEqual(['', '', '']));
  it('still gives the rest', () => { expect(ee(95, 5)).toEqual(['95.0:5.0', 90, 'first']); expect(ee(0, 80)).toEqual(['0.0:100.0', 100, 'second']); });
});

describe('a chemistry formula typed over in Excel', () => {
  // no source needed: any number will do for the molecular weight here, only where it is found again is tested
  const chem: ChemHost = { smiles: (text) => ({ smiles: text, inchikey: text, mw: 46.069 }) as unknown as MolProps, structure: () => new CellError('#VALUE!') };
  /** A saved workbook with cells changed in the file, as Excel saves them, opened again. */
  const reopened = async (fill: (s: Workbook['sheet']) => void, change: Record<string, string>, host = chem) => {
    const wb = new Workbook();
    wb.chem = host;
    wb.edit('Type', () => fill(wb.sheet));
    const files = unzipSync(await writeXlsx(wb, async () => null as never));
    const path = 'xl/worksheets/sheet1.xml';
    let xml = strFromU8(files[path]);
    let changed = 0;
    xml = xml.replace(/(<c r="([A-Z]+\d+)"[^>]*>)<v>[^<]*<\/v>/g, (w: string, cell: string, ref: string) => { if (!(ref in change)) return w; changed++; return `${cell}<v>${change[ref]}</v>`; });
    expect(changed).toBe(Object.keys(change).length);
    files[path] = strToU8(xml);
    return (await readXlsx(zipSync(files))).book.sheet;
  };
  const at = (s: Workbook['sheet'], r: number, c: number) => s.cells.get(keyOf(r, c))?.input;
  // no source needed: any number will do, as above
  it('is not put in another cell that holds the same number', async () => {
    const s = await reopened((x) => { x.setInput(0, 0, 'CCO'); x.setInput(0, 1, '=MW($A$1)'); x.setInput(4, 1, '46.069'); }, { B1: '999' });
    expect([at(s, 0, 1), at(s, 4, 1)]).toEqual(['999', '46.069']);
  });
  it('but follows its row where a sort in Excel moved it', async () => {
    // rows 1 and 2 changed places: the number typed in B2 is in B1 now
    const s = await reopened((x) => { x.setInput(0, 1, '=MW($A$9)'); x.setInput(0, 2, '1'); x.setInput(1, 1, '7'); x.setInput(1, 2, '2'); x.setInput(8, 0, 'CCO'); }, { B1: '7', B2: '46.069', C1: '2', C2: '1' });
    expect(at(s, 0, 1)).toBe('7');
    expect(at(s, 1, 1)).toBe('=MW($A$9)');
  });
  it('and where a sort of its column alone did, past a plain number', async () => {
    const s = await reopened((x) => { x.setInput(8, 0, 'CCO'); x.setInput(0, 1, '=MW($A$9)'); x.setInput(1, 1, '7'); }, { B1: '7', B2: '46.069' });
    expect([at(s, 0, 1), at(s, 1, 1)]).toEqual(['7', '=MW($A$9)']);
  });
  // no source needed: any two numbers will do, as above
  it('but not where the number typed is one that is still in its own cell', async () => {
    const s = await reopened((x) => { x.setInput(0, 0, 'CCO'); x.setInput(0, 1, '=MW($A$1)'); x.setInput(1, 1, '7'); x.setInput(4, 1, '46.069'); }, { B1: '7' });
    expect([at(s, 0, 1), at(s, 1, 1), at(s, 4, 1)]).toEqual(['7', '7', '46.069']);
  });
  // no source needed: any two numbers will do, as above
  it('is not moved where the number typed is another formula\'s', async () => {
    const two: ChemHost = { ...chem, smiles: (text) => ({ smiles: text, inchikey: text, mw: text === 'O' ? 18.015 : 46.069 }) as unknown as MolProps };
    const s = await reopened((x) => { x.setInput(0, 0, 'CCO'); x.setInput(0, 1, '=MW($A$1)'); x.setInput(1, 0, 'O'); x.setInput(1, 1, '=MW($A$2)'); x.setInput(4, 1, '46.069'); }, { B1: '18.015' }, two);
    expect([at(s, 0, 1), at(s, 1, 1), at(s, 4, 1)]).toEqual(['18.015', '=MW($A$2)', '46.069']);
  });
});
