// Manuscript Check: tables whose columns are headed as papers head them. The values are made up and only read back
// (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { findTables, headerField, tableRecords, type Line, type Rec, type Table } from '../src/si/ms-parse';
import { wordTable } from '../src/si/ms-read';

const records = (t: Table | null | undefined): Partial<Rec>[] => (t ? tableRecords(t).map(({ text: _t, entry: _e, ...r }) => r) : []);
/** The same table read from a Word file and from a PDF's text. */
function read(...rows: string[][]): Partial<Rec>[] {
  const word = records(wordTable(rows));
  if (rows[0].length > 2) {
    const lines = rows.flatMap((row, r) => row.flatMap((text, c): Line[] => (text ? [{ text, bbox: [20 + 200 * c, 100 + 15 * r, 30 + 200 * c + 4 * text.length, 110 + 15 * r], size: 10, bold_parts: [], starts_with_marker: false }] : [])));
    expect(records(findTables(lines)[0])).toEqual(word);
  }
  return word;
}

/** A table with a heading over two lines: the first row's words stand right over the second's, `pitch` points apart. */
function wrapped(...rows: string[][]): Partial<Rec>[] {
  const [near, far] = [12, 20].map((pitch) => wrappedAt(pitch, rows));
  expect(far).toEqual(near);
  return near;
}
function wrappedAt(pitch: number, rows: string[][]): Partial<Rec>[] {
  const lines = rows.flatMap((row, r) => row.flatMap((text, c): Line[] => (text ? [{ text, bbox: [20 + 200 * c, 100 + pitch * r, 30 + 200 * c + 4 * text.length, 110 + pitch * r], size: 10, bold_parts: [], starts_with_marker: false }] : [])));
  const word = records(wordTable(rows));
  expect(records(findTables(lines)[0])).toEqual(word);
  return word;
}

describe('a table’s column of compounds', () => {
  it('is the products’ one where no other column can be', () => {
    for (const h of ['Compound', 'Compounds', 'Cmpd', 'Compd.', 'Cpd', 'Compound No.']) expect(read([h, 'Yield (%)', 'ee (%)'], ['3a', '85', '97'], ['3b', '72', '95']), h).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }, { ids: ['3b'], yield: '72', ee: '95' }]);
    // (two halves side by side)
    expect(read(['Compound', 'Yield (%)', 'Compound', 'Yield (%)'], ['3a', '85', '3b', '72'])).toEqual([{ ids: ['3a'], yield: '85' }, { ids: ['3b'], yield: '72' }]);
  });
  it('is nobody’s beside a column of products or substrates, or a yield of another compound', () => {
    expect(read(['Entry', 'Product', 'Compound', 'Yield (%)'], ['1', '3a', '1a', '85'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(read(['Entry', 'Compound', 'Product', 'Yield (%)'], ['1', '1a', 'biphenyl', '85'])).toEqual([]);
    expect(read(['Entry', 'Compound', 'Yield of 3 (%)'], ['1', '1a', '85'])).toEqual([]);
    expect(read(['Entry', 'Compound', '3 (%)', 'ee (%)'], ['1', '1a', '85', '97'])).toEqual([]);
    expect(read(['Entry', 'Product', 'Compound 3 (%)', 'ee (%)'], ['1', '3a', '85', '97'])).toEqual([{ ids: ['3a'], ee: '97' }]);
  });
  it('is not one of two in a row, nor beside one of products named otherwise', () => {
    expect(read(['Entry', 'Compound', 'R', 'Compound', 'Yield (%)'], ['1', '1a', 'Ph', '3a', '85'])).toEqual([]);
    for (const h of ['Major product', 'Cycloadduct', 'Compound 3 (%)']) expect(read(['Entry', 'Compound', h, 'Yield (%)', 'ee (%)'], ['1', '1a', '3a', '85', '97']), h).toEqual([]);
    expect(read(['Entry', 'Compound', 'ee of 3 (%)'], ['1', '1a', '97'])).toEqual([]);
  });
  it('is nobody’s beside a title that isn’t plain', () => {
    for (const h of ['Isolated ester 6a', 'Amide', 'Ester 6a (%)', 'Boronic acid', '6a']) expect(read(['Entry', 'Compound', h, 'Yield (%)'], ['1', '4a', '6a', '85']), h).toEqual([]);
    for (const h of ['R', 'Ar', 'R1', 'Time (h)', 'mp (°C)', 'Solvent', 'Temp. (°C)']) expect(read(['Compound', h, 'Yield (%)'], ['3a', 'Ph', '85']).map((r) => [r.ids, r.yield]), h).toEqual([[['3a'], '85']]);
  });
  it('is not the second line of another heading', () => {
    for (const h of ['Starting', 'Carbonyl', 'Nitro', 'Diazo', 'Parent', 'Racemic']) expect(wrapped(['', h, ''], ['Entry', 'compound', 'Yield (%)'], ['1', '2a', '85']), h).toEqual([]);
    for (const [h, col] of [['Recovered SM', 'ee (%)'], ['Recovered 1', 'er'], ['SM', 'ee (%)']]) expect(wrapped(['', '', '', h], ['Entry', 'Product', 'Yield (%)', col], ['1', '3a', '45', '40']), h).toEqual([{ ids: ['3a'], yield: '45' }]);
  });
  it('is not the first line of a heading over two', () => {
    for (const h of ['of 3 (%)', 'of 3a']) expect(wrapped(['Entry', 'Compound', 'Yield (%)'], ['', '', h], ['1', '1a', '85']).flatMap((r) => r.ids), h).not.toContain('1a');
    expect(wrapped(['Entry', 'Compound', 'Yield'], ['', '(ketone)', 'of 3 (%)'], ['1', '1a', '85']).flatMap((r) => r.ids)).not.toContain('1a');
    // (columns with their middles in line, where the second line starts further left)
    const at = (text: string, x: number, y: number): Line => ({ text, bbox: [x, y, x + 5 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    expect(records(findTables([at('Entry', 20, 100), at('Compound', 120, 100), at('Yield', 420, 100), at('of 3 (%)', 414, 112), at('1', 30, 130), at('1a', 130, 130), at('85', 425, 130)])[0]).flatMap((r) => r.ids)).not.toContain('1a');
  });
  it('is nobody’s under a group’s title', () => {
    expect(wrapped(['', 'Starting material', '', ''], ['Entry', 'R', 'Compound', 'Yield (%)'], ['1', 'Ph', '1a', '85'])).toEqual([]);
  });
  it('keeps the two halves of a table under a short line', () => {
    const at = (text: string, c: number, y: number): Line => ({ text, bbox: [20 + 150 * c, y, 30 + 150 * c + 4 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    const rows = [['Product', 'Yield (%)', 'Product', 'Yield (%)'], ['3a', '85', '3f', '60']];
    expect(records(findTables([at('Starting material 1', 1, 88), ...rows.flatMap((row, r) => row.map((t, c) => at(t, c, 100 + 15 * r)))])[0])).toEqual([{ ids: ['3a'], yield: '85' }, { ids: ['3f'], yield: '60' }]);
    for (const over of ['Starting material 1', 'quantum']) expect(records(wordTable([['', '', '', over], ...rows])), over).toEqual([{ ids: ['3a'], yield: '85' }, { ids: ['3f'], yield: '60' }]);
  });
  it('has the results under a group’s title and after recrystallization', () => {
    expect(records(wordTable([['', '', 'Conversion and yield', ''], ['Entry', 'Product', 'Conv. (%)', 'ee (%)'], ['1', '3a', '51', '97']]))).toEqual([{ ids: ['3a'], conversion: '51', ee: '97' }]);
    expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%) after rec.'], ['1', '3a', '45', '99'])).toEqual([{ ids: ['3a'], yield: '45', ee: '99' }]);
  });
  it('has the results under a heading that names the substrate used', () => {
    for (const h of ['Yield (%) (1 mmol substrate)', 'Yield (%) from substrate 1a', 'Yield (%) with Sm(OTf)3']) expect(read(['Entry', 'Product', h], ['1', '3a', '85']), h).toEqual([{ ids: ['3a'], yield: '85' }]);
    for (const h of ['NMR yield (%) from substrate 1a', 'GC yield (%) (0.2 mmol substrate)', 'NMR yield of recovered SM (%)', 'NMR yield (%) (unreacted SM by difference)']) expect(headerField(h), h).toBe('yield_nmr');
  });
  it('has no ee of the starting material left over', () => {
    for (const h of ['ee (recovered SM)', 'ee (SM) (%)', 'ee of recovered starting material (%)', '% ee (remaining substrate)', 'ee (%) of rec. 1a', 'ee (%) (s.m.)', 'ee of recovery (%)', 'ee (%), SM', 'ee (%) (SM 1a)', 'ee (%) of starting alcohol', 'ee (%) of unconsumed 1a']) expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%)', h], ['1', '3a', '45', '97', '40']), h).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
  });
  it('has no numbers in the locants of a name', () => {
    for (const h of ['Product', 'Compound']) {
      for (const name of ['1,4-dimethoxybenzene', '2,6-lutidine', '4,4′-dimethylbiphenyl', '2-(4-tolyl)pyridine']) expect(read(['Entry', h, 'Yield (%)'], ['1', name, '85']), name).toEqual([]);
      expect(read(['Entry', h, 'Yield (%)'], ['1', '1,4-dimethoxybenzene (3a)', '85'], ['2', '(S)-3b', '72'])).toEqual([{ ids: ['3a'], yield: '85' }, { ids: ['(S)-3b'], yield: '72' }]);
    }
  });
  it('has no yield in a quantum yield', () => {
    expect(headerField('Fluorescence quantum yield (%)')).not.toBe('yield');
    expect(read(['Entry', 'Product', 'Quantum yield (%)', 'ee (%)'], ['1', '3a', '12', '97'])).toEqual([{ ids: ['3a'], ee: '97' }]);
    for (const h of ['Quantum\nyield (%)', 'Quantum\u00a0yield (%)', 'Fluorescence quantum\nyield']) expect(records(wordTable([['Product', 'Yield (%)', h], ['3a', '85', '12']])), h).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(wrapped(['', '', 'Quantum'], ['Product', 'Yield (%)', 'yield (%)'], ['3a', '85', '12'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(read(['Product', 'Yield (%)', 'Quantum-yield (%)'], ['3a', '85', '12'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(read(['Compound', 'Emission (nm)', 'Quantum yield (%)'], ['3a', '450', '12'])).toEqual([]);
  });
});

describe('a column of yields and ee', () => {
  it('gives both of a cell’s numbers', () => {
    for (const [h, cell] of [['Yield (ee) (%)', '85 (97)'], ['Yield (%)/ee (%)', '85/97'], ['Yield/ee (%)', '85/97'], ['Yield (ee)b (%)', '85 (97)'], ['Yield (%) (ee, %)', '85% (97%)']]) expect(read(['Entry', 'Product', h], ['1', '3a', cell]), h).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }]);
    expect(read(['Entry', 'Product', 'Yield (ee) (%)'], ['1', '3a', '85 (>99)'], ['2', '3b', '72'], ['3', '3c', '60 (1.2 g)'], ['4', '3d', 'n.r.'])).toEqual([{ ids: ['3a'], yield: '85', ee: '>99' }, { ids: ['3b'], yield: '72' }, { ids: ['3c'], yield: '60' }, { ids: ['3d'] }]);
    expect(read(['Product', 'Yield (ee) (%)a', 'Yield (ee) (%)b'], ['3a', '85 (97)', '60 (20)'])).toEqual([{ ids: ['3a'], yield: '60' }]);
    for (const cell of ['quant. (-96)', 'quant. (98,5)', 'quant. (−96)']) expect(read(['Entry', 'Product', 'Yield (ee) (%)'], ['1', '3a', cell]), cell).toEqual([{ ids: ['3a'], yield: 'quant.' }]);
    expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', '85 (97)'])).toEqual([{ ids: ['3a'], yield: '85' }]);
  });
});
