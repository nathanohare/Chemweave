import { expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';

const time = (f: () => void): number => { const t = performance.now(); f(); return Math.round(performance.now() - t); };

it('whole columns and names', () => {
  const wb = new Workbook(), s = wb.sheet, o: unknown[] = [];
  wb.edit('t', () => {
    for (let r = 0; r < 5; r++) { s.setInput(r, 0, String(r + 1)); s.setInput(r, 1, '2'); }
  });
  o.push('sumproduct ms', time(() => { wb.edit('t', () => s.setInput(0, 3, '=SUMPRODUCT(A:A,B:B)')); }), s.value(0, 3));
  o.push('rows ms', time(() => { wb.edit('t', () => s.setInput(8, 3, '=SUM(4:5)')); }), s.value(8, 3));
  wb.edit('t', () => { wb.setNames([{ name: 'Foo', formula: '=$A$2' }] as never); s.setInput(6, 4, '=Sheet1!Foo'); });
  o.push(s.value(6, 4));
  const a = wb.addSheet('S2', 1), b = wb.addSheet('S3', 2);
  wb.edit('t', () => { a.setInput(0, 0, '10'); b.setInput(0, 0, '100'); s.setInput(9, 9, '=SUM(Sheet1:S3!A1)'); });
  o.push(s.value(9, 9));
  expect(o).toBe(0);
}, 30000);

it('rank', () => {
  const wb = new Workbook(), s = wb.sheet, o: unknown[] = [];
  const n = 5000;
  wb.edit('b', () => { for (let r = 0; r < n; r++) s.setInput(r, 12, String((r * 7919) % n)); });
  o.push('rank ms for 100', time(() => { wb.edit('b', () => { for (let r = 0; r < 100; r++) s.setInput(r, 13, `=RANK(M${r + 1},$M$1:$M$${n})`); }); }), s.value(0, 13));
  expect(o).toBe(0);
}, 30000);
