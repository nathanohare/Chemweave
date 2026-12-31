// @vitest-environment jsdom
//
// What an earlier pull request left: an ee after how it was measured
// and pastes while another project is opened. The compounds are placeholders.
import { describe, expect, it } from 'vitest';
import { parseValues } from '../src/si/ms-parse';
import { parseCompound, parseData } from '../src/si/si-import';
import { SiMode } from '../src/ui/si-mode';
import { SiTableEditor } from '../src/ui/si-table';

// (no source needed: every ratio and percentage is a made-up number that is read as typed)
describe('ee, rr and E/Z', () => {
  it('Manuscript Check reads an ee below zero after its method with a hyphen, a dash or square brackets', () => {
    for (const t of ['ee (HPLC), -94%', 'ee (HPLC), –94%', 'ee (HPLC),  −94%', 'ee [HPLC], −94%', 'ee [HPLC], −94% (S)', 'ee (HPLC), -94% (S)', 'ee [HPLC, AD-H], −94% (major)']) expect(parseValues(`3a, 92%, ${t}`), t).toMatchObject({ yield: '92', ee: '−94' });
    expect(parseValues('3a, 92%, ee (HPLC), >−94%')).toMatchObject({ ee: '>−94' });
    expect(parseValues('3a, ee [HPLC, Chiralpak AD-H, 254 nm], −94%')).toEqual({ ee: '−94' });
    // (a yield there is one still)
    expect(parseValues('94% ee (HPLC), 85% yield')).toEqual({ ee: '94', yield: '85' });
    expect(parseValues('ee (HPLC), -94% yield')).not.toHaveProperty('ee');
  });
  it('Import SI reads an ee after its method and column', () => {
    const read = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return [c.values.ee?.value, c.unrecognised]; };
    expect(read('ee (HPLC, AD-H), −94%')).toEqual(['−94% ee', []]);
    expect(read('ee (HPLC, Daicel Chiralpak AD-H), −94%')).toEqual(['−94% ee', []]);
    expect(read('ee (HPLC, AD-H): 94%')).toEqual(['94% ee', []]);
    // (with the method and the column, and no yield in the eluent)
    const ee = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return c.values.ee; };
    expect(ee('ee (UPLC, Chiralpak IA), −94%')).toEqual({ value: '−94% ee', method: 'UPLC', column: 'Chiralpak IA' });
    expect(ee('ee (HPLC, AD-H), −94%')).toEqual({ value: '−94% ee', method: 'HPLC', column: 'AD-H' });
    expect(ee('ee (HPLC, Chiralpak AD-H), −94%, 85% isolated yield.')).toEqual({ value: '−94% ee', method: 'HPLC', column: 'Chiralpak AD-H' });
  });
  it('Import SI keeps a yield after an ee with what was not recognized', () => {
    const read = (t: string) => { const c = parseCompound('1', 'Example', []); parseData(t, c); return [c.values.ee?.value, c.unrecognised]; };
    expect(read('94% ee, 85% yield')).toEqual(['94% ee', ['85% yield.']]);
    expect(read('ee (HPLC, Chiralpak AD-H), −94%, 85% isolated yield.')).toEqual(['−94% ee', ['85% isolated yield.']]);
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
