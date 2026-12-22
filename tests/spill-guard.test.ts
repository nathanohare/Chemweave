// A structure kept out of an array that has spilled (src/sheet/spill-guard.ts), where no window is
// needed: the sheet commands that use it are tested in review-56-app-ui.test.ts.

import { expect, it } from 'vitest';
import { Doc } from '../src/model';
import { fillSeries } from '../src/sheet/data-tools';
import { spillText, type SpillHit } from '../src/sheet/spill-guard';
import { Workbook } from '../src/sheet/workbook';

it('an AutoFill series of structures passes over a spilled array, and says why', () => {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); });
  const wb = new Workbook(), s = wb.sheet, refused: SpillHit[] = [];
  wb.edit('Set up', () => { s.setInput(2, 1, '=SEQUENCE(3,2)'); s.setStructure(0, 2, d.contents()); });
  wb.edit('Series', () => fillSeries(s, { r1: 0, c1: 2, r2: 4, c2: 2 }, { by: 'columns', type: 'auto', unit: 'day', step: 1, trend: false } as never, refused));
  expect([refused.map(spillText), s.spillWanted.size]).toEqual([['C3 holds part of an array from B3: change the formula there, or put the structure in another cell.'], 0]);
});
