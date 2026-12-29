// Values read from text and keyboard shortcuts: more of what coordinators issue 2534 has. Every text here is made up for the test.
// Outside facts used:
// - TMS is at 0.00 ppm (G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 2).
// - hydrogen, nitrogen and hydrogen chloride are gases at 0 °C and 1 atm (CRC Handbook of Chemistry and Physics, 97th edition, section 4).
import { describe, expect, it } from 'vitest';
import { Keymap } from '../src/editor/keymap';
import { readDensity } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakReport } from '../src/chem/nmr/check';
import { saysItBreaksDown } from '../src/chem/source-values';
import { densityCell, tempCell } from '../src/kb/compounds';
import { peaks } from '../src/si/nmr';

/** The 13C shifts Check NMR Data and the SI Project read after a header. */
const carbons = (t: string): number[][] => [parsePeakReport(`13C NMR (101 MHz, CDCl3)${t}`).lists.flatMap((l) => l.peaks.map((p) => p.value)), peaks(`13C NMR (101 MHz, CDCl3)${t}`).map((p) => p.shift)];
const BOTH = [[170.5, 21], [170.5, 21]];

describe('values read from text (coordinators issue 2534)', () => {
  it('a density against a gas at conditions given first is a gas\'s, and one beside a gas\'s pressure is not', () => {
    for (const t of ['1.5, 20 °C (H2, STP = 1)', '1.5 (HCl, gas = 1)', '1.5, 20 °C (N2, 0 °C, 1 atm = 1)', '1.5 (H2, NTP = 1)', '1.5, 20 °C (H2, 0 °C and 1 atm = 1)', '1.5, N2 = 1']) expect([t, readDensity([t]), densityCell(t)?.value ?? null]).toEqual([t, null, null]);
    for (const t of ['0.98 g/mL (HCl = 10 atm)', '0.98 g/mL (HCl = 12 bar)', '0.98 g/mL (HCl = 1 atm)']) expect([t, readDensity([t]), densityCell(t)?.value ?? null]).toEqual([t, 0.98, 0.98]);
  });
  it('no decomposition below 1 atm says that there is some at 1 atm', () => {
    for (const t of ['100 °C; no decomposition at 0.1 atm', '100 °C; no decomposition under .05 atm', '100 °C; no decomposition at 0.5 atmosphere']) expect([t, saysItBreaksDown(t)]).toEqual([t, true]);
    for (const t of ['100 °C; no decomposition at 1 atm', '100 °C; no decomposition at 1.0 atm', '100 °C; no decomposition at 0.987 atm']) expect([t, saysItBreaksDown(t)]).toEqual([t, false]);
  });
  it('a size such as 2 mm × 5 mm beside a boiling point is no pressure', () => {
    for (const t of ['100 °C (2 mm × 5 mm)', '100 °C at 2 mm × 5 mm', '100 °C (2 × 5 mm cell)', '100 °C (tube 2 mm x 5 mm)', '100 °C at 2 mm × 5 mm × 10 mm']) expect([t, tempCell(t, 'bp')?.value, readBoilingPoint([t])?.c]).toEqual([t, 100, 100]);
    // (10² mm that lost its raised digit, mercury written another way, and what is distilled as a film: not at normal pressure)
    for (const t of ['180 °C at 1 x 102 mm', '180 °C at 1x10 mm', '180 °C at 2 x 10 mm/Hg', '180 °C at 2 x 10 mm. Hg', '180 °C (2 mm × 5 mm thin film)']) expect([t, tempCell(t, 'bp')?.value === 180, readBoilingPoint([t])?.c === 180]).toEqual([t, false, false]);
    expect(tempCell('100 °C (2 mm)', 'bp')?.value).toBeGreaterThan(200);
    // (the pressure of its vapor, whatever stands before the word)
    expect([tempCell('56 °C (P_vapor = 230 mm Hg at 25 °C)', 'bp')?.value, readBoilingPoint(['56 °C (P_vapor = 230 mm Hg at 25 °C)'])?.c]).toEqual([56, 56]);
  });
  it('the zero of the standard, and a delay in seconds, are no shifts', () => {
    for (const t of [', referenced to TMS (0.0000) 170.5, 21.0', ', referenced to Me4Si (0.00) 170.5, 21.0', ', referenced to SiMe4 (0.00) 170.5, 21.0', ' 170.5, 21.0, d1 = 2.0 seconds', ' 170.5, 21.0, d1 = 2.0 sec']) expect([t, carbons(t)]).toEqual([t, BOTH]);
  });
});

describe('Keyboard Shortcuts (coordinators issue 2534)', () => {
  it('Reset leaves nothing behind for two keys of one command, in either order, nor does a file with a command that is none', () => {
    for (const keys of [['Alt+-', 'Alt+/'], ['Alt+/', 'Alt+-']]) {
      const km = new Keymap({ command: Object.fromEntries(keys.map((k) => [k, 'command print'])) });
      km.resetAction('command', 'command print');
      expect([keys, km.overrides()]).toEqual([keys, {}]);
    }
    // (a default given back that is another's old name)
    const back = new Keymap({ command: { 'Ctrl+6': 'command save', 'Ctrl+-': 'command print', 'Ctrl+[': 'command print' } });
    back.resetAction('command', 'command print');
    // (Ctrl+[ on a keyboard that has it where a US one has the -: the default written down under Ctrl+- isn't taken for its own, so it needs no entry to do nothing)
    expect(back.overrides()).toEqual({ command: { 'Ctrl+6': 'command save', 'Ctrl+-': 'command zoom-out' } });
    expect(back.lookup('command', 'Ctrl+[', { key: '[', code: 'Minus', ctrlKey: true, altKey: false, metaKey: false, shiftKey: false })).toBeUndefined();
    const km = new Keymap({});
    km.setOverrides({ command: { 'Alt+-': null, 'Alt+/': 'command nonexistent' } });
    expect(km.overrides()).toEqual({});
  });
});
