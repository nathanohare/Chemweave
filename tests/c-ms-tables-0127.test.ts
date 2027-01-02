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

describe('a table’s columns', () => {
  it('have a heading over two lines', () => {
    for (const [col, h] of [['ee (%)', '(recovered SM)'], ['ee (%)', 'of SM'], ['ee (%)', '(recovered (S)-1a)'], ['ee (%)', 'recovered 1a'], ['ee (%)', '(recovered SM)b'], ['ee (%)', '(%) (SM)']]) expect(wrapped(['Entry', 'Product', 'Yield (%)', 'ee (%)', col], ['', '', '', '', h], ['1', '3a', '45', '97', '40']).filter((r) => r.ids?.[0] === '3a'), h).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
    expect(records(wordTable([['Entry', 'Product', 'Yield (%)', 'ee (%)', 'ee (%)'], ['Entry', 'Product', '', '', '(recovered SM)'], ['1', '3a', '45', '97', '40']])).filter((r) => r.ids?.[0] === '3a')).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
    for (const [h, col] of [['Recovered SM', 'ee (%)'], ['Recovered 1', 'er'], ['SM', 'ee (%)']]) expect(wrapped(['', '', '', h], ['Entry', 'Product', 'Yield (%)', col], ['1', '3a', '45', '40']), h).toEqual([{ ids: ['3a'], yield: '45' }]);
  });
  it('have a note centered under its own title', () => {
    const at = (text: string, x: number, y: number): Line => ({ text, bbox: [x, y, x + 5 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    const body = [at('1', 20, 130), at('3a', 80, 130), at('45', 140, 130), at('97', 210, 130), at('40', 270, 130)];
    for (const x of [235, 245, 255, 270]) expect(records(findTables([at('Entry', 20, 100), at('Product', 80, 100), at('Yield (%)', 140, 100), at('ee (%)', 210, 100), at('ee (%)', 270, 100), at('(recovered SM)', x, 112), ...body])[0]), String(x)).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
  });
  it('are the products’ when a first cell tells of recovered material', () => {
    expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%)'], ['1', '3a', 'n.r. (SM recovered)', ''], ['2', '3b', '72', '95']).filter((x) => x.ids?.[0] === '3b')).toEqual([{ ids: ['3b'], yield: '72', ee: '95' }]);
    expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', '(SM recovered)'], ['2', '3b', '72']).filter((x) => x.ids?.[0] === '3b')).toEqual([{ ids: ['3b'], yield: '72' }]);
    expect(records(wordTable([['Entry', 'Product', 'Yield (%)', 'ee (%)'], ['', '3a', 'n.r. (SM recovered)', '90'], ['1', '3b', '72', '95']])).filter((x) => x.ids?.[0] === '3b')).toEqual([{ ids: ['3b'], yield: '72', ee: '95' }]);
    expect(wrapped(['Entry', 'Product', 'Yield (%)', 'ee (%)', 'Yield (%)', 'ee (%)'], ['', '', '(product 3)', '', '(recovered 1)', ''], ['1', '3a', '45', '97', '52', '40']).filter((x) => x.ids?.[0] === '3a')[0]?.yield).toBe('45');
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
  it('keeps its values where the first row has no entry and tells of recovered material', () => {
    for (const note of ['no reaction (SM recovered)', 'complex mixture, SM recovered', 'n.r. (SM recovered)', 'SM recovered', 'recovered SM', '(SM recovered)', 'unreacted 1a']) for (const f of ['yield', 'ee'] as const) {
      // (from a Word file and from a PDF)
      expect(read(['Entry', 'Product', f === 'yield' ? 'Yield (%)' : 'ee (%)'], ['', '3a', note], ['2', '3b', '85'], ['3', '3c', '91']).slice(1), `${f}: ${note}`).toEqual([{ ids: ['3b'], [f]: '85' }, { ids: ['3c'], [f]: '91' }]);
    }
    expect(records(wordTable([['Entry', 'Product', 'Yield (%)'], ['', '(S)-3a', 'SM recovered'], ['2', '3b', '85']]))[1]).toEqual({ ids: ['3b'], yield: '85' });
    // (a heading's second line in another column too; a product over two lines, its entry at the lower one)
    for (const [title, h] of [['Time', 'h'], ['Selectivity', 'factor'], ['Catalyst', 'loading']]) expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%)', title], ['', '', '', 'of SM', h], ['1', '3a', '45', '40', '2']).filter((r) => r.ids?.[0] === '3a').map((r) => r.ee), title).toEqual([undefined]);
    const at = (text: string, c: number, y: number): Line => ({ text, bbox: [20 + 150 * c, y, 30 + 150 * c + 4 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    expect(records(findTables([at('Entry', 0, 100), at('Product', 1, 100), at('Yield (%)', 2, 100), at('ee (%)', 3, 100), at('methyl ester', 1, 115), at('85', 2, 115), at('1', 0, 127), at('3a', 1, 127), at('97', 3, 127), at('2', 0, 145), at('3b', 1, 145), at('80', 2, 145), at('96', 3, 145)])[0])[0]).toMatchObject({ ids: ['3a'], yield: '85', ee: '97' });
    for (const note of ['rec. SM', 's.m.', 'for SM', 'alcohol recovered', '% of SM']) expect(records(wordTable([['Entry', 'Product', 'Yield (%)', 'ee (%)', 'ee (%)'], ['', '', '', '', note], ['1', '3a', '45', '97', '40']])).filter((r) => r.ids?.[0] === '3a'), note).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
  });
  it('gives each compound its own values where cells are centered or wrapped, and a recovered material no yield', () => {
    const at = (text: string, x: number, y: number): Line => ({ text, bbox: [x, y, x + 5 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    const head = [at('Entry', 20, 100), at('Product', 100, 100), at('Yield (%)', 200, 100), at('ee (%)', 300, 100)];
    const second = { ids: ['3b'], yield: '85', ee: '95' };
    for (const body of [
      [at('3a', 100, 120), at('SM recovered', 200, 120), at('3b', 100, 136), at('2', 20, 142), at('85', 200, 142), at('95', 300, 142), at('(OMe)', 100, 148)],
      [at('3a', 100, 120), at('no reaction', 200, 116), at('(SM recovered)', 200, 126), at('2', 20, 142), at('3b', 100, 142), at('85', 200, 142), at('95', 300, 142)],
    ]) expect(records(findTables([...head, ...body])[0])).toEqual([{ ids: ['3a'] }, second]);
    // (two products at one entry)
    expect(records(findTables([...head, at('3a', 100, 120), at('45', 200, 120), at('1', 20, 127), at('3b', 100, 134), at('40', 200, 134)])[0])).toEqual([{ ids: ['3a'], yield: '45' }, { ids: ['3b'], yield: '40' }]);
    for (const cell of ['unreacted 1a', 'SM recovered (90%)', '90% SM', 'recovered 1a', '95% recovered SM']) expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', cell]), cell).toEqual([{ ids: ['3a'] }]);
    for (const [cell, y] of [['45a (50 SM)', '45'], ['quant. (no SM remaining)', 'quant.'], ['45% yield (50% SM)', '45'], ['ca. 45 (50 SM)', '45'], ['45 + 50 SM', '45'], ['45 isolated, 50 recovered', '45'], ['(45) (50 SM)', '45'], ['45 (50 SM)', '45'], ['85 (95 brsm)', '85'], ['85% (recovered SM 10%)', '85'], ['45, 50% SM', '45']]) expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', cell]), cell).toEqual([{ ids: ['3a'], yield: y }]);
    for (const label of ['6A', 'trans-7a', '3a·HCl', '3a-d', '(±)-3a']) expect(read(['Entry', 'Product', 'Yield (%)'], ['', label, 'SM recovered'], ['2', '3b', '85']).filter((x) => x.ids?.[0] === '3b'), label).toEqual([{ ids: ['3b'], yield: '85' }]);
    // (one result for two lines under Product: a substituent, or two isomers)
    for (const low of ['4-Me', '4-Cl', '3a′']) for (const y of [116, 119]) expect(records(findTables([...head, at('3a', 100, 111), at(low, 100, 120), at('1', 20, y), at('85', 200, y), at('2', 20, 134), at('3b', 100, 134), at('72', 200, 134)])[0]).map((x) => [x.ids?.[0], x.yield]), low + y).toEqual([['3a', '85'], ['3b', '72']]);
    for (const [over, under] of [[['Conv. (%)', 'Yield (%)', 'ee (%)'], ['', '', 'of SM']], [['Yield (%)', 'er', 'ee (%)'], ['', '', '(recovered 1)']]]) for (const n of ['3', '(S)-3']) expect(wrapped(['Entry', 'Product', ...over], ['', n, ...under], ['1', '3a', '52', over[1] === 'er' ? '97:3' : '45', '40']).find((x) => x.ids?.[0] === '3a')?.ee).not.toBe('40');
    // (a note in a row with a number under Product is that row's: which of the two columns is the product's isn't clear, so neither is read)
    expect(wrapped(['Entry', 'Product', 'Yield (%)', 'ee (%)', 'ee (%)'], ['', '3', '', '', '(recovered SM)'], ['1', '3a', '45', '97', '40']).filter((x) => x.ids?.[0] === '3a')).toEqual([{ ids: ['3a'], yield: '45' }]);
  });
  it('have a note as their own in a row with a product, and as the column’s only under an empty product cell', () => {
    const three = ['Entry', 'Product', 'Yield (%)'];
    for (const [label, next] of [['3a (Me)', '3b (Et)'], ['(S)‑3a', '(S)‑3b'], ['3a', '3b'], ['3a + 3a′', '3b'], ['3a, R = Me', '3b']]) expect(read(three, ['', label, 'SM recovered (90%)'], ['2', next, '85']).map((x) => x.yield), label).toContain('85');
    expect(read(three, ['', '3', 'unreacted SM'], ['1', '3a', '45'], ['2', '3b', '85']).map((x) => x.yield).slice(-2)).toEqual(['45', '85']);
    for (const cell of ['90% (recovered SM)', '90 (SM)', '90% (unreacted 1a)']) expect(read(three, ['1', '3a', cell], ['2', '3b', '85']).map((x) => x.yield), cell).toEqual([undefined, '85']);
    expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%)'], ['1', '3a', '45', '90% ee (SM)']).map((x) => x.ee)).toEqual([undefined]);
    // (the first row's note is centered in a PDF)
    const mid = (text: string, col: number, y: number): Line => ({ text, bbox: [60 + col * 140 - 2.5 * text.length, y, 60 + col * 140 + 2.5 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    expect(records(findTables([mid('Entry', 0, 20), mid('Product', 1, 20), mid('Yield (%)', 2, 20), mid('3a', 1, 36), mid('no reaction (SM recovered)', 2, 36), ...['2 3b 85', '3 3c 74'].flatMap((x, i) => x.split(' ').map((c, k) => mid(c, k, 52 + 16 * i)))])[0]).filter((x) => x.yield)).toEqual([{ ids: ['3b'], yield: '85' }, { ids: ['3c'], yield: '74' }]);
  });
  it('give a yield to neither of two compounds that share it, also in a table of two halves', () => {
    const at = (text: string, x: number, y: number): Line => ({ text, bbox: [x, y, x + 5 * text.length, y + 10], size: 10, bold_parts: [], starts_with_marker: false });
    const half = (x: number): Line[] => [at('Entry', x, 90), at('Product', x + 60, 90), at('Yield (%)', x + 120, 90)];
    for (const y of [111, 115, 118]) {
      const left = [at('1', 20, y), at('3p', 80, 111), at('3q', 80, 120), at('85', 140, y)], right = [at('2', 220, 111), at('3r', 280, 111), at('60', 340, 111), at('3', 220, 120), at('3s', 280, 120), at('65', 340, 120)];
      expect(records(findTables([...half(20), ...left])[0]), String(y)).toEqual([{ ids: ['3p'] }, { ids: ['3q'] }]);
      expect(records(findTables([...half(20), ...half(220), ...left, ...right])[0]), String(y)).toEqual([{ ids: ['3p'] }, { ids: ['3q'] }, { ids: ['3r'], yield: '60' }, { ids: ['3s'], yield: '65' }]);
    }
  });
  it('has no ee of the starting material left over', () => {
    for (const h of ['ee (recovered SM)', 'ee (SM) (%)', 'ee of recovered starting material (%)', '% ee (remaining substrate)', 'ee (%) of rec. 1a', 'ee (%) (s.m.)', 'ee of recovery (%)', 'ee (%), SM', 'ee (%) (SM 1a)', 'ee (%) of starting alcohol', 'ee (%) of unconsumed 1a']) expect(read(['Entry', 'Product', 'Yield (%)', 'ee (%)', h], ['1', '3a', '45', '97', '40']), h).toEqual([{ ids: ['3a'], yield: '45', ee: '97' }]);
  });
  it('has no numbers in the locants of a name', () => {
    for (const h of ['Product']) {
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
  });
});

describe('a column of yields and ee', () => {
  it('gives both of a cell’s numbers', () => {
    for (const [h, cell] of [['Yield (ee) (%)', '85 (97)'], ['Yield (%)/ee (%)', '85/97'], ['Yield/ee (%)', '85/97'], ['Yield (ee)b (%)', '85 (97)'], ['Yield (%) (ee, %)', '85% (97%)']]) expect(read(['Entry', 'Product', h], ['1', '3a', cell]), h).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }]);
    expect(read(['Entry', 'Product', 'Yield (ee) (%)'], ['1', '3a', '85 (>99)'], ['2', '3b', '72'], ['3', '3c', '60 (1.2 g)'], ['4', '3d', 'n.r.'])).toEqual([{ ids: ['3a'], yield: '85', ee: '>99' }, { ids: ['3b'], yield: '72' }, { ids: ['3c'], yield: '60' }, { ids: ['3d'] }]);
    expect(read(['Product', 'Yield (ee) (%)a', 'Yield (ee) (%)b'], ['3a', '85 (97)', '60 (20)'])).toEqual([{ ids: ['3a'], yield: '60' }]);
for (const [cell, y, ee] of [['quant. (-96)', 'quant.', '−96'], ['quant. (98,5)', 'quant.', '98.5'], ['85 (97% ee)', '85', '97'], ['85 (−97)', '85', '−97'], ['85 (>99% ee)', '85', '>99']]) expect(read(['Entry', 'Product', 'Yield (ee) (%)'], ['1', '3a', cell]), cell).toEqual([{ ids: ['3a'], yield: y, ee }]);
    expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', '85 (97)'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    // (two results in a cell: the second is not the first product's; nor is a yield in brackets an ee)
    for (const cell of ['45 (96) / 40 (92)', '42 (>99) 48 (95)', '85 (97); 10 (20)', '60 (95) and 25 (80)', '(85)']) expect(read(['Entry', 'Product', 'Yield (ee) (%)'], ['1', '3a', cell]).map((x) => x.ee), cell).toEqual([undefined]);
    expect(read(['Entry', 'Product', 'Yield (%)'], ['1', '3a', '45 (50 SM)'], ['2', '3b', '72'])).toEqual([{ ids: ['3a'], yield: '45' }, { ids: ['3b'], yield: '72' }]);
  });
});
