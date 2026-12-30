// @vitest-environment jsdom
//
// What an earlier pull request left: a LAMBDA in IFERROR, an ee after how it was measured
// and pastes while another project is opened. The compounds are placeholders.
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { parseValues } from '../src/si/ms-parse';
import { parseCompound, parseData } from '../src/si/si-import';
import { SiMode } from '../src/ui/si-mode';
import { SiTableEditor } from '../src/ui/si-table';


it('IFERROR gives a LAMBDA back, as it is no error', () => {
  const wb = new Workbook(['Sheet1']), s = wb.sheets[0];
  const of = (f: string): unknown => { wb.edit('x', () => s.setInput(0, 0, f)); return s.value(0, 0); };
  expect(of('=LET(g,IFERROR(LAMBDA(x,x),LAMBDA(x,0)),g(3))')).toBe(3);
  expect(of('=LET(g,IFERROR(NA(),LAMBDA(x,x*2)),g(3))')).toBe(6);
  expect(of('=IFERROR(LAMBDA(x,x)(4),5)')).toBe(4);
  // (one in a sum is an error still)
  expect(of('=IFERROR(LAMBDA(x,x)+1,0)')).toBe(0);
  expect(wb.formulaUnknown('=LET(g,IFERROR(LAMBDA(x,x),LAMBDA(x,0)),g(A1))>0', wb.sheet)).toBeNull();
});

// (no source needed: every ratio and percentage is a made-up number that is read as typed)
describe('ee, rr and E/Z', () => {
  it('Manuscript Check reads an ee below zero after its method with a hyphen, a dash or square brackets', () => {
    for (const t of ['ee (HPLC), -94%', 'ee (HPLC), –94%', 'ee (HPLC),  −94%', 'ee [HPLC], −94%', 'ee [HPLC], −94% (S)', 'ee (HPLC), -94% (S)', 'ee [HPLC, AD-H], −94% (major)']) expect(parseValues(`3a, 92%, ${t}`), t).toMatchObject({ yield: '92', ee: '−94' });
    expect(parseValues('3a, 92%, ee (HPLC), >−94%')).toMatchObject({ ee: '>−94' });
    // (a yield there is one still)
    expect(parseValues('94% ee (HPLC), 85% yield')).toEqual({ ee: '94', yield: '85' });
    expect(parseValues('ee (HPLC), -94% yield')).not.toHaveProperty('ee');
  });
  it('Import SI reads an ee after its method and column', () => {
    const read = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return [c.values.ee?.value, c.unrecognised]; };
    expect(read('ee (HPLC, AD-H), −94%')).toEqual(['−94% ee', []]);
    expect(read('ee (HPLC, Daicel Chiralpak AD-H), −94%')).toEqual(['−94% ee', []]);
    expect(read('ee (HPLC, AD-H): 94%')).toEqual(['94% ee', []]);
  });
  it('reads "E/Z ratio was 10:1", and no eluent after "rr"', () => {
    expect(parseValues('3a, 92%, E/Z ratio was 10:1').ez).toBe('10:1');
    for (const t of ['rr of 90:10 hexanes/iPrOH', 'rr 90:10 (petroleum ether/EtOAc)', 'E/Z ratio was 90:10 hexanes/EtOAc']) expect(parseValues(t), t).not.toMatchObject({ [t.startsWith('rr') ? 'rr' : 'ez']: expect.anything() });
    for (const t of ['rr 90:10', 'rr was 90:10', 'rr 90:10 92% yield', 'rr 90:10. 1H NMR', 'rr 90:10 (hexanes)', 'rr 90:10 2.5 mmol', 'rr 90:10 3b']) expect(parseValues(`3a, ${t}`).rr, t).toBe('90:10');
  });
});

it('a spectrum pasted as another project is opened is said not to be pasted', async () => {
  const said: string[] = [], c = {}, one = { revision: 1, readOnly: false, compounds: [c], hasStructure: () => true, readStructure: async () => 'mol' };
  const mode = { project: one as unknown, host: { flash: (m: string) => said.push(m) }, clipboard: async () => ({ kind: 'picture', mime: 'image/png', bytes: new Uint8Array(4) }), commitAll: async () => {},
    analyzed: new Map([['mol', { formula: 'C2H6O', labeled: true }]]), cachedFacts: async () => { mode.project = { name: 'two' }; return []; }, idOf: () => '1' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (SiMode.prototype as any).pasteSpectrumNow.call(mode, c);
  expect(said).toEqual([expect.stringContaining('Nothing was pasted')]);
});

it('text pasted into a table that is left meanwhile goes into no other box', async () => {
  const said: string[] = [], table = { t: {}, gone: false, sel: {}, seen: () => ({}), pics: { fromPasted: async () => null },
    host: { flash: (m: string) => said.push(m), readClipboard: async () => { table.gone = true; return { kind: 'none' }; } } };
  const e = { clipboardData: { getData: (k: string) => (k === 'text/plain' ? '<?xml version="1.0"?><a/>' : ''), files: [] }, target: document.body, preventDefault: () => {}, stopPropagation: () => {} };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (SiTableEditor.prototype as any).pasteEvent.call(table, e);
  await new Promise((r) => setTimeout(r, 0));
  expect(said).toEqual([expect.stringContaining('nothing was pasted')]);
});
