// @vitest-environment jsdom
//
// Structure cells copied in Excel where different structures have one SMILES: R1 and R2 are both * there, so which end of
// the molecule each is on is told by the picture copied with the cell, or not at all, and then it is said. Every file is
// built in the test: written by Chemweave and changed the way Excel changes it. No chemistry value is compared.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Doc, type Bond } from '../src/model';
import { ACS_1996 } from '../src/style';
import { SheetChem } from '../src/sheet/sheet-chem';
import { structureMolfile } from '../src/sheet/structure-doc';
import { molProps, substructureMatches } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const DOT = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (ch) => ch.charCodeAt(0));
type Contents = ReturnType<typeof makeStructure>['contents'];
/** What a drawing shows, for a picture of its own. */
const looks = (c: Contents) => c.atoms.map((a) => `${a.label ?? a.z}${a.charge || ''} ${a.x} ${a.y}`).join() + c.bonds.map((b) => `${b.a1}${b.order}${b.a2}`).join();
const pictures: XlsxPictures = {
  box: () => ({ w: 60, h: 40 }),
  // (bytes of its own after the PNG's last chunk, as the drawings differ)
  picture: async (st) => { const more = strToU8(looks(st.contents)), out = new Uint8Array(DOT.length + more.length); out.set(DOT); out.set(more, DOT.length); return out; },
};
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name), now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };

interface A { label?: string; z?: number; charge?: number; at?: [number, number] }
/** A chain of atoms (or placed where they say), its bonds' orders, and bonds besides (from, to, order). */
const molecule = (atoms: A[], orders: number[], more: [number, number, number][] = [], wedge?: [number, Bond['display']]) => {
  const d = new Doc();
  d.begin('Draw');
  const ids = atoms.map((a, i) => { const x = d.addAtom(...(a.at ?? [i * 20, i % 2 ? 10 : 0] as [number, number])); d.updateAtom(x.id, { ...(a.label ? { label: a.label } : {}), ...(a.z ? { z: a.z } : {}), ...(a.charge ? { charge: a.charge } : {}) }); return x.id; });
  const bonds = [...orders.map((o, i) => [i, i + 1, o] as [number, number, number]), ...more].filter(([, , o]) => o).map(([a, b, o]) => d.addBond(ids[a], ids[b], o as Bond['order']));
  if (wedge) d.updateBond(bonds[wedge[0]]!.id, { display: wedge[1] });
  d.commit();
  return makeStructure({ atoms: [...d.atoms.values()], bonds: [...d.bonds.values()], captions: [], arrows: [], shapes: [] });
};
type Drawn = ReturnType<typeof molecule>;
const R1 = { label: 'R1' }, R2 = { label: 'R2' };
/** R1-CH2-O-R2 and the other way round. */
const ether = (a: A, b: A) => molecule([a, {}, { z: 8 }, b], [1, 1, 1]);

const cellOf = (t: string, at: string) => [...t.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>.*?<\/c>)/g)].find((m) => m[1] === at)?.[0];
const sheetFile = (n: number) => `xl/worksheets/sheet${n}.xml`, drawingFile = (n: number) => `xl/drawings/drawing${n}.xml`, relsFile = (n: number) => `xl/drawings/_rels/drawing${n}.xml.rels`;
const anchors = (t: string) => [...t.matchAll(/<xdr:(\w+)Anchor[^>]*>.*?<\/xdr:\1Anchor>/g)].map((m) => m[0]);

/** A workbook of sheets with these structures from A2 down, saved; every structure of it has one SMILES. */
const book = async (sheets: Drawn[][]) => {
  const wb = new Workbook(sheets.map((_, i) => `Sheet${i + 1}`));
  wb.chem = new SheetChem({ ready: true, props: async (mols) => mols.map((m) => molProps(RDKit, m)), substructure: async (q, mols) => substructureMatches(RDKit, q, mols) }, (c) => structureMolfile(c, ACS_1996));
  wb.edit('Draw', () => sheets.forEach((list, i) => { wb.sheets[i].setCell(0, 0, { input: 'Drawing' }); list.forEach((x, r) => wb.sheets[i].setCell(r + 1, 0, { structure: x })); }));
  wb.recalc();
  await wb.chem.settled();
  wb.recalc();
  const f: Files = {};
  for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, pictures)))) { f[k] = new Uint8Array(v.length); f[k].set(v); }
  expect(new Set(sheets.flatMap((list, i) => list.map((_, r) => cellOf(text(f, sheetFile(i + 1)), `A${r + 2}`)!.replace(/r="A\d+"/, '')))).size).toBe(1);
  return f;
};
/** Excel copies the cell (sheet, cell) to another, with its picture or without. */
const copy = (f: Files, [from, a]: [number, string], [to, b]: [number, string], picture = true) => {
  const c = cellOf(text(f, sheetFile(from)), a)!.replace(`r="${a}"`, `r="${b}"`);
  edit(f, sheetFile(to), (t) => {
    const was = cellOf(t, b), row = t.indexOf(`<row r="${b.slice(1)}"`), end = t.indexOf('</row>', row);
    return was ? t.replace(was, `${c} `) : row < 0 ? t.replace('</sheetData>', `<row r="${b.slice(1)}">${c}</row></sheetData>`) : t.slice(0, end) + c + t.slice(end);
  });
  if (!picture) return;
  const col = b.charCodeAt(0) - 65, row = Number(b.slice(1)) - 1;
  const own = anchors(text(f, drawingFile(from))).find((x) => x.includes(`name="Structure ${a}"`))!, rid = /r:embed="([^"]+)"/.exec(own)![1];
  const target = [...text(f, relsFile(from)).matchAll(/<Relationship [^>]*>/g)].map((m) => m[0]).find((x) => x.includes(`Id="${rid}"`))!;
  if (from !== to) edit(f, relsFile(to), (t) => t.replace('</Relationships>', `${target.replace(`Id="${rid}"`, 'Id="rIdCopy"')}</Relationships>`));
  const put = own.replace(/(<xdr:from><xdr:col>)\d+(.*?<xdr:row>)\d+/, `$1${col}$2${row}`).replace(/(<xdr:to><xdr:col>)\d+(.*?<xdr:row>)\d+/, `$1${col}$2${row}`).replace(`r:embed="${rid}"`, from === to ? `r:embed="${rid}"` : 'r:embed="rIdCopy"');
  edit(f, drawingFile(to), (t) => t.replace('</xdr:wsDr>', `${put}</xdr:wsDr>`));
};
/** The pictures made smaller by another program (their bytes aren't the saved ones). */
const compress = (f: Files) => { for (const k of Object.keys(f)) if (/^xl\/media\//.test(k)) f[k] = DOT; };
const open = async (f: Files) => {
  const { book: wb, warnings } = await readXlsx(zipSync(f));
  return {
    /** A cell's labels in their order, or its text. */
    at: (sheet: number, r: number, c: number) => { const x = wb.sheets[sheet - 1].cell(r, c); return x?.structure ? x.structure.contents.atoms.map((a) => a.label).filter(Boolean).join(' ') : `text ${x?.input}`; },
    cell: (sheet: number, r: number, c: number) => wb.sheets[sheet - 1].cell(r, c),
    objects: wb.sheets.map((s) => s.objects.length),
    said: warnings.filter((w) => /same SMILES/.test(w)),
  };
};
const ONE = ['1 structure copied or moved in another program could be any of several with the same SMILES: its cell shows the SMILES instead.'];

describe('a structure copied in Excel to a sheet with another at the same address', () => {
  const two = () => book([[ether(R1, R2)], [ether(R2, R1)]]);
  it('is the one its picture shows', async () => {
    const f = await two();
    copy(f, [1, 'A2'], [2, 'C2']);
    const got = await open(f);
    expect([got.at(1, 1, 0), got.at(2, 1, 0), got.at(2, 1, 2)]).toEqual(['R1 R2', 'R2 R1', 'R1 R2']);
    expect(got.objects).toEqual([0, 0]);
    expect(got.said).toEqual([]);
  });
  it('shows its SMILES, and says so, where the picture was changed', async () => {
    const f = await two();
    copy(f, [1, 'A2'], [2, 'C2']);
    compress(f);
    const got = await open(f);
    expect([got.at(1, 1, 0), got.at(2, 1, 0)]).toEqual(['R1 R2', 'R2 R1']);
    expect(got.at(2, 1, 2)).toMatch(/^text .*\*/);
    expect(got.cell(2, 1, 2)?.style?.numFmt).toBeUndefined();
    expect(got.said).toEqual(ONE);
  });
  it('takes the place of the one it was copied over', async () => {
    const f = await two();
    copy(f, [1, 'A2'], [2, 'A2']);
    const got = await open(f);
    expect([got.at(1, 1, 0), got.at(2, 1, 0)]).toEqual(['R1 R2', 'R1 R2']);
    expect(got.said).toEqual([]);
  });
  it('shows its SMILES over the other where the pictures were changed, and says so', async () => {
    const f = await two();
    copy(f, [1, 'A2'], [2, 'A2']);
    compress(f);
    const got = await open(f);
    expect(got.at(1, 1, 0)).toBe('R1 R2');
    expect(got.at(2, 1, 0)).toMatch(/^text .*\*/);
    expect(got.cell(2, 1, 0)?.style?.numFmt).toBeUndefined();
    expect(got.said).toEqual(ONE);
  });
  it('leaves both as they are in a file nobody copied in', async () => {
    for (const changed of [false, true]) {
      const f = await two();
      if (changed) compress(f);
      const got = await open(f);
      expect([got.at(1, 1, 0), got.at(2, 1, 0), ...got.said]).toEqual(['R1 R2', 'R2 R1']);
    }
  });
});

describe('a structure copied in Excel without its picture', () => {
  const pictureless = async (a: Drawn, b: Drawn) => {
    const f = await book([[a, b]]);
    copy(f, [1, 'A3'], [1, 'C3'], false);
    const got = await open(f);
    expect(got.cell(1, 1, 0)?.structure && got.cell(1, 2, 0)?.structure).toBeTruthy();
    return { ...got, copy: got.cell(1, 2, 2) };
  };
  const unsure = async (a: Drawn, b: Drawn) => {
    const { copy: c, said } = await pictureless(a, b);
    expect([c?.structure, c?.style?.numFmt]).toEqual([undefined, undefined]);
    expect(c?.input).toContain('*');
    expect(said).toEqual(ONE);
  };
  it('shows the SMILES where another has its double bond at the other label', async () => {
    await unsure(molecule([R1, {}, {}, {}, R2], [1, 2, 1, 1]), molecule([R1, {}, {}, {}, R2], [1, 1, 2, 1]));
  });
  it('shows the SMILES where another has its charge at the other label', async () => {
    await unsure(molecule([R1, { charge: 1 }, {}, R2], [1, 1, 1]), molecule([R1, {}, { charge: 1 }, R2], [1, 1, 1]));
  });
  it('shows the SMILES where another has its labels on the other sides of a double bond', async () => {
    const alkene = (a: A, b: A) => molecule([{ ...a, at: [0, 0] }, { at: [10, 17] }, { at: [30, 17] }, { at: [40, 0] }, { ...b, at: [0, 34] }], [1, 2, 1], [[1, 4, 1]]);
    await unsure(alkene(R1, R2), alkene(R2, R1));
  });
  it('shows the SMILES where another has its wedge the other way', async () => {
    const center = (way: Bond['display']) => molecule([{ ...R1, at: [0, 0] }, { at: [17, 10] }, { ...R2, at: [34, 0] }, { at: [17, 30] }], [1, 1], [[1, 3, 1]], [2, way]);
    await unsure(center('wedge'), center('hashWedge'));
  });
  it('is the structure where all with its SMILES are the same, a ring drawn either way too', async () => {
    const hex = [0, 1, 2, 3, 4, 5].map((i) => ({ at: [30 * Math.cos(i * Math.PI / 3), 30 * Math.sin(i * Math.PI / 3)] as [number, number] }));
    const ring = (first: number) => molecule([...hex, { ...R1, at: [60, 0] }, { ...R2, at: [-60, 0] }], [first, 3 - first, first, 3 - first, first], [[5, 0, 3 - first], [0, 6, 1], [3, 7, 1]]);
    for (const [a, b] of [[ether(R1, R2), ether(R1, R2)], [ring(1), ring(2)]]) {
      const { copy: c, said } = await pictureless(a, b);
      expect(c?.structure?.contents.atoms.map((x) => x.label).filter(Boolean)).toEqual(['R1', 'R2']);
      expect(said).toEqual([]);
    }
  });
  it('is not taken for another whose own cell was cleared', async () => {
    const f = await book([[ether(R1, R2), ether(R2, R1)]]);
    copy(f, [1, 'A3'], [1, 'C5'], false);
    edit(f, sheetFile(1), (t) => t.replace(cellOf(t, 'A2')!, ''));
    edit(f, drawingFile(1), (t) => t.replace(anchors(t)[0], ''));
    const got = await open(f);
    expect(got.at(1, 2, 0)).toBe('R2 R1');
    expect(got.at(1, 4, 2)).toMatch(/^text .*\*/);
    expect(got.said).toEqual(ONE);
  });
});

describe('structures sorted in Excel', () => {
  it('go with their pictures, where another sheet has others at the same addresses', async () => {
    for (const changed of [false, true]) {
      const f = await book([[ether(R1, R2), ether(R2, R1)], [ether(R2, R1), ether(R1, R2)]]);
      // (the two rows change places, each picture with its cell)
      edit(f, drawingFile(1), (t) => { const [a, b] = anchors(t), move = (x: string, r: number) => x.replace(/<xdr:row>\d+/g, `<xdr:row>${r}`); return t.replace(a, 'FIRST').replace(b, move(b, 1)).replace('FIRST', move(a, 2)); });
      if (changed) compress(f);
      const got = await open(f);
      expect(got.at(2, 1, 0)).toBe('R2 R1');
      expect([got.at(1, 1, 0), got.at(1, 2, 0), ...got.said]).toEqual(['R2 R1', 'R1 R2']);
    }
  });
});
