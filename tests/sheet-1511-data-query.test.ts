// @vitest-environment jsdom
//
// The Query Editor's Replace Values and filters on typed columns, and tables read from JSON and web pages.

import { describe, expect, it } from 'vitest';
import { type FilterTest, type QTable, type QueryStep, htmlTables, jsonPaths, jsonTable, runSteps } from '../src/sheet/query';
import { ERR, type Value } from '../src/sheet/values';

const run = (t: QTable, steps: QueryStep[]): QTable => {
  const got = runSteps(t, steps);
  if ('error' in got) throw new Error(got.error);
  return got.table;
};
const col = (type: QTable['types'][number], ...vs: Value[]): QTable => ({ cols: ['x'], types: [type], rows: vs.map((v) => [v]) });
const replaced = (t: QTable, find: string, to: string) => run(t, [{ op: 'replace', col: 'x', find, with: to }]).rows.map((r) => r[0]);

describe('Replace Values in a typed column', () => {
  it('finds a date, a percentage and True/False as the editor shows them', () => {
    // 5 January 2024 is day 45296 of Excel's 1900 calendar, 6 January the day after
    expect(replaced(col('date', 45296, 45300, null), '2024-01-05', '2024-01-06')).toEqual([45297, 45300, null]);
    expect(replaced(col('datetime', 45296.5, 45296), '2024-01-05 12:00', '2024-01-06')).toEqual([45297, 45296]);
    expect(replaced(col('percent', 0.5, 0.05), '50.00%', '60%')).toEqual([0.6, 0.05]);
    expect(replaced(col('percent', 0.5, 0.05), '50', '60')).toEqual([0.6, 0.05]);
    expect(replaced(col('logical', true, false), 'true', 'false')).toEqual([false, false]);
    expect(replaced(col('number', 1200, 5), '1,200', '7')).toEqual([7, 5]);
  });

  it('still finds a blank, an error and a whole value only', () => {
    expect(replaced(col('date', null, 45296), '', '2024-01-05')).toEqual([45296, 45296]);
    expect(replaced(col('number', ERR.value(), 85), '#VALUE!', '0')).toEqual([0, 85]);
    expect(replaced(col('whole', 85, 185), '85', '')).toEqual([null, 185]);
    // 89.5 is not in a column of whole numbers
    expect(replaced(col('whole', 90, 89), '89.5', '1')).toEqual([90, 89]);
    expect(replaced(col('date', 45296), 'not a date', '2024-01-06')).toEqual([45296]);
  });
});

describe('Replace Values in a column of numbers and words', () => {
  it('replaces the numbers too', () => {
    const t = jsonTable('[{"x":85},{"x":"n.d."},{"x":185},{"x":true},{"x":null}]');
    expect(t.types).toEqual(['text']);
    expect(replaced(t, '85', '86')).toEqual([86, 'n.d.', 185, true, null]);
    expect(replaced(t, '85', 'n.d.')).toEqual(['n.d.', 'n.d.', 185, true, null]);
    expect(replaced(t, '85', '2024-01-05')[0]).toBe('2024-01-05');
    expect(replaced(t, '85', '')[0]).toBeNull();
    expect(replaced(t, 'true', 'no')[3]).toBe('no');
    expect(replaced(t, 'n.d.', '0')[1]).toBe('0');
    expect(replaced(t, '', '0')[4]).toBe('0');
    expect(replaced(col('any', 85, 'run 85'), '85', '86')).toEqual([86, 'run 86']);
  });
});

describe('filters on whole-number and date columns', () => {
  const left = (t: QTable, test: FilterTest, value: string) => run(t, [{ op: 'filter', col: 'x', test, value }]).rows.map((r) => r[0]);
  it('compares with the number typed, decimals and all', () => {
    const t = col('whole', 89, 90, 91);
    expect(left(t, 'gt', '89.5')).toEqual([90, 91]);
    expect(left(t, 'ge', '89.5')).toEqual([90, 91]);
    expect(left(t, 'lt', '89.5')).toEqual([89]);
    expect(left(t, 'le', '89.5')).toEqual([89]);
    expect(left(t, 'equals', '89.5')).toEqual([]);
    expect(left(t, 'notEquals', '89.5')).toEqual([89, 90, 91]);
    expect(left(t, 'equals', '90')).toEqual([90]);
    // a day is its midnight: noon on the 5th is after the 5th and before the 6th
    const d = col('date', 45296, 45297);
    expect(left(d, 'lt', '2024-01-05 12:00')).toEqual([45296]);
    expect(left(d, 'equals', '2024-01-05 12:00')).toEqual([]);
    expect(left(d, 'equals', '2024-01-05')).toEqual([45296]);
  });
});

describe('JSON under a key with a dot in it', () => {
  it('loads from every path offered', () => {
    const text = '{"run.1":[{"yield":80}],"a":{"b.c":{"d":[{"yield":70}]},"b":{"e":[{"yield":60}]}}}';
    const paths = jsonPaths(JSON.parse(text));
    expect(paths).toEqual(['run.1', 'a.b.c.d', 'a.b.e']);
    expect(paths.map((p) => jsonTable(text, p).rows)).toEqual([[[80]], [[70]], [[60]]]);
    expect(() => jsonTable(text, 'run.2')).toThrow('The JSON has nothing at "run.2"');
    expect(() => jsonTable(text, 'constructor')).toThrow(/nothing at/);
    // a path that worked before still names the nested key
    expect(jsonTable('{"a.b":[{"y":1}],"a":{"b":[{"y":2}]}}', 'a.b').rows).toEqual([[2]]);
  });
});

describe('a web table whose rowspan runs past its rows', () => {
  it('stops at the end of the table, and of its own section', () => {
    const [a] = htmlTables('<table><tr><td>A</td><td>1</td></tr><tr><td>B</td><td>2</td></tr><tr><td rowspan="5">C</td><td>3</td></tr></table>');
    expect(a.table.rows).toEqual([['A', 1], ['B', 2], ['C', 3]]);
    const [b] = htmlTables('<table><thead><tr><th rowspan="3">Name</th><th>bp</th></tr></thead><tbody><tr><td>THF</td><td>66</td></tr><tr><td rowspan="2">Toluene</td><td>111</td></tr><tr><td>112</td></tr></tbody></table>');
    expect(b.table.cols).toEqual(['Name', 'bp']);
    expect(b.table.rows).toEqual([['THF', 66], ['Toluene', 111], ['Toluene', 112]]);
  });
});
