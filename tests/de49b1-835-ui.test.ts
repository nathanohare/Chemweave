// @vitest-environment jsdom
//
// Raise Charge Digits on a whole column: every ion in it is raised, however far down, in one undo step.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { rig, stubBrowser } from './review-batch12-harness';
import { MAX_ROWS } from '../src/sheet/refs';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Raise Charge Digits', () => {
  it('raises charges in rows past 2,000 and columns past 200 of the selection', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    // the iron(III) ion, Fe³⁺, typed with its charge on the line
    wb.edit('t', () => { s.setInput(0, 0, 'Fe3+'); s.setInput(4999, 0, 'Fe3+'); s.setInput(0, 300, 'Fe3+'); });
    mode.view.select({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 400 }, { r: 0, c: 0 });
    expect(mode.run('cell-raise-charges')).toBe(true);
    const raised = (r: number, c: number) => (s.cell(r, c)?.runs ?? []).some((run) => run.pos === 'sup');
    expect(raised(0, 0)).toBe(true);
    expect(raised(4999, 0)).toBe(true);
    expect(raised(0, 300)).toBe(true);
    wb.undo();
    expect(raised(4999, 0)).toBe(false);
  });
});

describe('A compound cell given Raise Charge Digits', () => {
  it('keeps a compound cell\'s card when it raises the charge in its name (outside review of #1302)', () => {
    const { mode, wb } = rig();
    const s = wb.sheets[0];
    // the iron(III) ion, Fe³⁺, typed with its charge on the line, made a compound cell (card made up here)
    const card = { cid: 1, name: 'Fe3+', fields: { Name: 'Fe3+' } };
    wb.edit('t', () => { s.setInput(2, 1, 'Fe3+'); s.setCompound(2, 1, card); });
    mode.view.select({ r1: 0, c1: 0, r2: 10, c2: 5 }, { r: 0, c: 0 });
    expect(mode.run('cell-raise-charges')).toBe(true);
    expect((s.cell(2, 1)?.runs ?? []).some((run) => run.pos === 'sup')).toBe(true);
    expect(s.cell(2, 1)?.compound?.name).toBe('Fe3+');
    wb.undo();
    expect(s.cell(2, 1)?.compound?.name).toBe('Fe3+');
    expect((s.cell(2, 1)?.runs ?? []).some((run) => run.pos === 'sup')).toBe(false);
  });
});
