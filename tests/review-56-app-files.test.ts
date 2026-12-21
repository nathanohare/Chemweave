// Fixes from the 5.6 review, files and the command line: a copied Knowledge Base table's powers of ten,
// a time stored as a date cell on the base date, and the command line's notes about pictures.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { parseUserTable, tableTsv, type KbTable } from '../src/kb/tables';
import { readXlsx } from '../src/io/xlsx';
import { writeDrawing, type OutFormat } from '../src/cli/ops';
import { installDom } from '../src/cli/engine';
import { Doc } from '../src/model';
import type { Shape } from '../src/model';

/** What Copy gives for a pasted table's column of these cells (placeholder numbers, not chemistry). */
function copied(cells: string[]): string[] {
  const t = parseUserTable(['Entry\tValue', ...cells.map((c, i) => `Entry ${i + 1}\t${c}`)].join('\n'), 'Mine', 'mine') as KbTable;
  expect(t.columns[1].numeric, cells.join(' | ')).toBe(true);
  return tableTsv(t, t.rows.map((row) => ({ row }))).split('\n').slice(1).map((l) => l.split('\t')[1]);
}

describe('Copy of a Knowledge Base table with powers of ten', () => {
  it('writes every form a numeric column takes as a number a sheet reads', () => {
    const forms: [string, number][] = [
      ['1.5 × 10⁻⁵', 1.5e-5], ['1.5×10⁻⁵', 1.5e-5], ['1.8 x 10^-10', 1.8e-10], ['1.8 X 10^-10', 1.8e-10], ['1.5 × 10−5', 1.5e-5], ['1.5 x 10-5', 1.5e-5],
      ['−2E-5', -2e-5], ['2e−5', 2e-5], ['-3.1e+4', -3.1e4], ['3 × 10⁺⁴', 3e4], ['−2.5 × 10³', -2500], ['4 x 10 ^ +6', 4e6], ['1.0 × 10¹²', 1e12],
    ];
    const got = copied(forms.map((f) => f[0]));
    forms.forEach(([typed, value], i) => {
      expect(got[i], typed).toMatch(/^-?\d+(?:\.\d+)?E[-+]?\d+$/);
      expect(Number(got[i]), typed).toBe(value);
    });
    // (the digits typed are kept: 1.0 is not made 1)
    expect(got[got.length - 1]).toBe('1.0E12');
  });

  it('gives a number with no power of ten a plain minus, and leaves empty cells empty', () => {
    expect(copied(['−6.4', '−0.50', '7.25', '12', '', '1.5 × 10⁻⁵'])).toEqual(['-6.4', '-0.50', '7.25', '12', '', '1.5E-5']);
  });

  it('leaves a cell that is more than one number, and any other column, as it is shown', () => {
    const table = { id: 't', title: 'T', columns: [{ key: 'a', label: 'A', numeric: true }, { key: 'b', label: 'B' }], rows: [{ a: '1.5 × 10⁻⁵ (25 °C)', b: '1.5 × 10⁻⁵' }, { a: '2 x 10^3, 4', b: '−1' }] } as unknown as KbTable;
    expect(tableTsv(table, table.rows.map((row) => ({ row })))).toBe('A\tB\n1.5 × 10⁻⁵ (25 °C)\t1.5 × 10⁻⁵\n2 x 10^3, 4\t−1');
  });
});

/** A workbook of one sheet, its cells as `t="d"` date cells of these texts in row 1. */
function dates(...texts: string[]): Uint8Array {
  const cells = texts.map((t, i) => `<c r="${String.fromCharCode(65 + i)}1" t="d"><v>${t}</v></c>`).join('');
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${main}"><sheetData><row r="1">${cells}</row></sheetData></worksheet>`),
  });
}
const serials = async (...texts: string[]) => { installDom(); const s = (await readXlsx(dates(...texts))).book.sheets[0]; return texts.map((_, i) => Number(s.cell(0, i)?.input)); };

describe('a time stored as an ISO date on 1899-12-30', () => {
  it('opens as the part of a day it is', async () => {
    // (the 1900 date system's base date, ECMA-376 Part 1, 18.17.4.1: day 0 there, so 06:00 is 0.25)
    const got = await serials('1899-12-30T06:00:00', '1899-12-30T00:00:00', '1899-12-30T23:59:59', '1899-12-30T12:00:00Z');
    expect(got[0]).toBeCloseTo(0.25, 9);
    expect(got[1]).toBe(0);
    expect(got[2]).toBeCloseTo(86399 / 86400, 9);
    expect(got[3]).toBeCloseTo(0.5, 9);
  });

  it('and the first days of 1900 keep their day numbers', async () => {
    // (Excel's 1900 date system: 1 January 1900 is day 1, 1 March 1900 day 61; Microsoft Support, "Date systems in Excel")
    expect(await serials('1900-01-01', '1900-01-01T06:00:00', '1900-02-28', '1900-03-01')).toEqual([1, 1.25, 59, 61]);
  });
});

// (a 1 × 1 PNG, written by hand to the PNG specification)
const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
const LEFT_OUT = 'left out, as the command line can\'t work that in';
const PLAIN = 'picture corrections (brightness, contrast, recoloring)';

/** A drawing of ethane and these pictures, and the notes converting it gives. */
async function notes(format: OutFormat, ...pictures: Partial<Shape>[]): Promise<string[]> {
  installDom();
  const doc = new Doc();
  doc.edit('draw', () => {
    const a = doc.addAtom(0, 0), b = doc.addAtom(20, 10);
    doc.addBond(a.id, b.id);
    pictures.forEach((p, i) => doc.addShape({ kind: 'picture', x1: 40 + 50 * i, y1: 0, x2: 80 + 50 * i, y2: 20, src: PNG1, px: { w: 1, h: 1 }, ...p } as Shape));
  });
  return (await writeDrawing({ name: 'Example', doc } as never, format)).notes;
}

describe('command line: a picture left out of a PDF or EMF file', () => {
  it('is said, as for SVG and PNG, whichever setting hides part of it', async () => {
    for (const format of ['pdf', 'emf', 'svg', 'png'] as const) {
      for (const fx of [{ shape: 'ellipse' }, { clear: '#ffffff' }, { bg: { keep: [], drop: [] } }]) {
        const got = await notes(format, { fx } as Partial<Shape>);
        expect(got.filter((n) => n.includes(LEFT_OUT)), `${format} ${JSON.stringify(fx)}`).toHaveLength(1);
      }
    }
  }, 60_000);

  it('is counted apart from the pictures those formats show as gray boxes or leave out, with nothing about corrections', async () => {
    for (const format of ['pdf', 'emf'] as const) {
      const got = await notes(format, { fx: { shape: 'ellipse' } } as Partial<Shape>, { fx: { bright: 0.2 } } as Partial<Shape>, {});
      expect(got, format).toHaveLength(2);
      expect(got[0], format).toMatch(/^1 picture cut to a shape/);
      expect(got[1], format).toMatch(/^2 pictures in the drawing were /);
      expect(got.join(' '), format).not.toContain(PLAIN);
    }
    expect(await notes('pdf')).toEqual([]);
    expect(await notes('emf')).toEqual([]);
  }, 60_000);
});

describe('command line: pictures hidden in the drawing', () => {
  it('are not counted as left out or drawn without their corrections', async () => {
    for (const format of ['svg', 'png', 'pdf', 'emf'] as const) {
      for (const fx of [{ shape: 'ellipse' }, { bright: 0.2 }]) {
        for (const hide of [{ hidden: true }, { ole: { hidden: true } }]) {
          expect(await notes(format, { fx, ...hide } as unknown as Partial<Shape>), `${format} ${JSON.stringify([fx, hide])}`).toEqual([]);
        }
      }
    }
  }, 60_000);

  it('do not change the count of the ones shown', async () => {
    const got = await notes('svg', { fx: { bright: 0.2 }, hidden: true } as Partial<Shape>, { fx: { bright: 0.2 } } as Partial<Shape>, { fx: { shape: 'ellipse' }, hidden: true } as Partial<Shape>);
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/^1 picture was drawn without its picture corrections/);
  }, 60_000);
});
