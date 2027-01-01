// Manuscript Check: tables whose columns are headed as papers head them. The values are made up and only read back
// (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { headerField, rowFields, tableRecords, type Rec } from '../src/si/ms-parse';

const box: [number, number, number, number] = [0, 0, 1, 1];
function read(columns: string[], ...rows: string[][]): Partial<Rec>[] {
  const cells = rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
  return tableRecords({ columns, bbox: box, rows: cells.map((c) => ({ cells: c, fields: rowFields(c), bbox: box })) }).map(({ text: _t, entry: _e, ...r }) => r);
}

describe('a table’s column of products', () => {
  it('may be headed Compound, Cmpd or Compd', () => {
    for (const h of ['Compound', 'Compounds', 'Cmpd', 'Compd.', 'Cpd', 'Prod.']) {
      expect(headerField(h), h).toBe('product_id');
      expect(read([h, 'Yield (%)', 'ee (%)'], ['3a', '85', '97'], ['3b', '72', '95']), h).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }, { ids: ['3b'], yield: '72', ee: '95' }]);
    }
    // (beside a column of names, and after one of substrates)
    expect(read(['Entry', 'Product', 'Cmpd', 'Yield (%)'], ['1', '4-methylbiphenyl', '3a', '85'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(read(['Entry', 'Cmpd', 'Product', 'Yield (%)'], ['1', '3a', '4-methylbiphenyl', '85'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    expect(read(['Entry', 'Compound', 'Product', 'Yield (%)'], ['1', '1a', '3a', '85'])).toEqual([{ ids: ['3a'], yield: '85' }]);
  });
  it('may be headed with their number alone', () => {
    expect(read(['Entry', '1', '2', '3', 'Yield (%)'], ['1', '1a', '2a', '3a', '85'], ['2', '1b', '2a', '(S)-3b', '72'])).toEqual([{ ids: ['3a'], yield: '85' }, { ids: ['(S)-3b'], yield: '72' }]);
    expect(read(['Entry', '3a–3k', 'Yield (%)'], ['1', '3a', '85'])).toEqual([{ ids: ['3a'], yield: '85' }]);
    // (numbers under a number, or another compound's, are none)
    expect(read(['Entry', '10', 'Yield (%)'], ['1', '85', '97'], ['2', '3a', '97'])).toEqual([]);
  });
});

describe('a column of yields and ee', () => {
  it('gives both of a cell’s numbers', () => {
    for (const [h, cell] of [['Yield (ee) (%)', '85 (97)'], ['Yield (%)/ee (%)', '85/97'], ['Yield/ee (%)', '85/97'], ['Yield (ee)b (%)', '85 (97)'], ['Yield (%) (ee, %)', '85% (97%)']]) expect(read(['Product', h], ['3a', cell]), h).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }]);
    expect(read(['Product', 'Yield (ee) (%)'], ['3a', '85 (>99)'], ['3b', '72'], ['3c', '60 (1.2 g)'], ['3d', 'n.r.'])).toEqual([{ ids: ['3a'], yield: '85', ee: '>99' }, { ids: ['3b'], yield: '72' }, { ids: ['3c'], yield: '60' }, { ids: ['3d'] }]);
    expect(read(['Product', 'Yield (%)'], ['3a', '85 (97)'])).toEqual([{ ids: ['3a'], yield: '85' }]);
  });
  it('and the column may say enantiomeric excess', () => {
    expect(read(['Product', 'Yield (%)', 'Enantiomeric excess (%)'], ['3a', '85', '97'])).toEqual([{ ids: ['3a'], yield: '85', ee: '97' }]);
    expect(read(['Product', 'Yield (%)', 'Enantiomeric ratio'], ['3a', '85', '98:2'])).toMatchObject([{ er: '98:2' }]);
  });
});
