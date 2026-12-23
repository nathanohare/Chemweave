// R-group tables: finding the R groups, putting each row's groups in place, and the table's cells.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { rGroupsOf, substituted, rowNumbers, rGroupCells, rowsForLabels, rowMolfiles } from '../src/chem/rgroup';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

/** Benzene with R1 and R2 para to each other. */
function core(): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const ids: number[] = [];
  doc.edit('core', () => {
    const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(Math.cos((i * Math.PI) / 3) * 14, Math.sin((i * Math.PI) / 3) * 14));
    ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, i % 2 ? 1 : 2));
    const r2 = doc.addAtom(42, 0, 0, { label: 'R2' });
    const r1 = doc.addAtom(-28, 0, 0, { label: 'R1' });
    doc.addBond(ring[0].id, r2.id);
    doc.addBond(ring[3].id, r1.id);
    ids.push(...ring.map((a) => a.id), r2.id, r1.id);
  });
  return { doc, ids };
}

const formulaOf = (molblock: string) => {
  const m = RDKit.get_mol(molblock);
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};

describe('R-group tables', () => {
  it('counts numbered repeats before weighing a row and refuses an unknown repeat', async () => {
    const { bracketsAround } = await import('../src/objects');
    const build = (repeat: string) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const a = doc.addAtom(0, 0);
        const b = doc.addAtom(14, 0);
        const r = doc.addAtom(28, 0, 0, { label: 'R1' });
        doc.addBond(a.id, b.id);
        doc.addBond(b.id, r.id);
        const [left, right] = bracketsAround({ x1: 7, y1: -9, x2: 21, y2: 9 }, 'square');
        doc.addShape(left);
        doc.addShape({ ...right, repeat });
      });
      return doc;
    };
    const row = (d: Doc) => rowMolfiles(d, [...d.atoms.keys()], ['R1'], [{ values: ['Me'] }])[0];
    const d = build('2');
    // CH3–[CH2]2–CH3 is butane, C4H10 (PubChem CID 7843).
    expect(formulaOf(row(d)!.molblock)).toBe('C4H10');
    expect(d.atoms.size).toBe(3);
    // (the second unit's copy is no atom of the drawing)
    expect(row(d)!.map.filter((id) => id === -1)).toHaveLength(1);
    expect(row(d)!.map.filter((id) => id !== -1).sort((x, y) => x - y)).toEqual([...d.atoms.keys()].sort((x, y) => x - y));
    // (a letter: one unit's molfile with its brackets left to count, for a formula such as (CH2)n; decision #1750)
    expect(row(build('n'))!.left.map((g) => g.text)).toEqual(['n']);
    expect(row(d)!.left).toEqual([]);
  });

  it('finds the R groups in order', () => {
    const { doc, ids } = core();
    expect(rGroupsOf(doc, ids).map((g) => g.label)).toEqual(['R1', 'R2']);
  });

  it('puts each row\'s groups in place of the R labels', () => {
    const { doc, ids } = core();
    expect(formulaOf(substituted(doc, ids, { R1: 'OMe', R2: 'H' }).molblock)).toBe('C7H8O'); // anisole
    expect(formulaOf(substituted(doc, ids, { R1: 'Cl', R2: 'CO2Et' }).molblock)).toBe('C9H9ClO2');
    expect(formulaOf(substituted(doc, ids, { R1: 'Me', R2: 'Me' }).molblock)).toBe('C8H10');
  });

  it('flags groups it can\'t read', () => {
    const { doc, ids } = core();
    expect(substituted(doc, ids, { R1: 'Zork', R2: 'H' }).unknownLabels.length).toBeGreaterThan(0);
  });

  it('builds a molfile only for the rows it weighs, none for a row with a group left empty', () => {
    const { doc, ids } = core();
    const got = rowMolfiles(doc, ids, ['R1', 'R2'], [{ values: ['OMe', 'H'] }, { values: ['', 'H'] }, { values: ['Zork', 'H'] }, { values: ['Ar', 'H'] }]);
    // anisole, C7H8O (PubChem CID 7519, https://pubchem.ncbi.nlm.nih.gov/compound/7519)
    expect(formulaOf(got[0]!.molblock)).toBe('C7H8O');
    // (a group left empty, one that can't be read and one that could be any aryl group: none)
    expect(got.slice(1)).toEqual([null, null, null]);
  });

  it('numbers the rows', () => {
    expect(rowNumbers(3, '2')).toEqual(['2a', '2b', '2c']);
    expect(rowNumbers(28, '5').slice(25)).toEqual(['5z', '5aa', '5ab']);
    expect(rowNumbers(2, '')).toEqual(['1', '2']);
  });

  it('builds the table cells, with ? where a mass couldn\'t be worked out', () => {
    const cells = rGroupCells(['R1'], [{ number: '2a', values: ['Me'] }, { number: '2b', values: ['Zork'] }],
      [{ formula: 'C7H8', mw: 92.1384, exact: 92.0626 }, null], { formula: true, mw: true, exact: false, extra: ['Yield (%)'] });
    expect(cells[0].map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['Compound', 'R1', 'Formula', 'MW', 'Yield (%)']);
    expect(cells[1].map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['2a', 'Me', 'C7H8', '92.14', '']);
    expect(cells[1][0].runs[0].bold).toBe(true);
    expect(cells[2][2].runs[0].text).toBe('?');
  });
});

describe('rowsForLabels: compounds are reused only for the same R groups by name', () => {
  const rows = [{ number: '2a', values: ['Me', 'Cl'] }, { values: ['Et', 'Br'] }];
  it('keeps the rows for the same labels and puts each row\'s groups in the new label order', () => {
    expect(rowsForLabels(rows, ['R1', 'R2'], ['R1', 'R2'])).toEqual(rows);
    expect(rowsForLabels(rows, ['R1', 'R2'], ['R2', 'R1'])).toEqual([{ number: '2a', values: ['Cl', 'Me'] }, { values: ['Br', 'Et'] }]);
  });
  it('gives nothing back for R groups with other names, even when there are as many', () => {
    expect(rowsForLabels(rows, ['R1', 'R2'], ['R1', 'R3'])).toEqual([]);
    expect(rowsForLabels(rows, ['R1', 'R2'], ['X', 'Ar'])).toEqual([]);
    expect(rowsForLabels(rows, ['R1', 'R2'], ['R1', 'R2', 'R3'])).toEqual([]);
    expect(rowsForLabels(rows, ['R1', 'R2'], ['R1'])).toEqual([]);
    expect(rowsForLabels(rows, undefined, ['R1', 'R2'])).toEqual([]);
  });
});
