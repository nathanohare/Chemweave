// @vitest-environment jsdom
//
// Small faults in the NMR readers, the sawhorse projection and Keyboard Shortcuts (coordinators issue 2490). Every report and label is made here.
// Outside facts used:
// - A lock's solvent is only what the spectrometer holds its field with, not always the sample's (T. D. W. Claridge, High-Resolution NMR
//   Techniques in Organic Chemistry, 3rd edition, 2016, chapter 3).
// - Residual CHCl3 in CDCl3 is at 7.26 ppm (G. R. Fulmer et al., Organometallics 2010, 29, 2176, Table 1).
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import { elementNumber } from '../src/chem/elements';
import { labelSpec, layoutLabel } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { drawNewman, NEWMAN_LOOK, sawhorseLabel, type NewmanData } from '../src/design/newman';
import { chordOf, Keymap, type KeyPress } from '../src/editor/keymap';
import { Doc } from '../src/model';
import { peaks, solventOf } from '../src/si/nmr';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const both = <T>(x: T): T[] => [x, x];
/** The shifts Check NMR Data and the SI Project give for a report. */
const shifts = (t: string): number[][] => [(parsePeakLists(t)[0]?.peaks ?? []).map((p) => p.value), peaks(t).map((p) => p.shift)];
/** The solvent both give for a header. */
const solvent = (header: string): string[] => { const t = `1H NMR ${header} δ 7.26 (s, 1H)`; return [reportSolvent(t)?.solvent ?? '', solventOf(t)]; };

describe('a 1H shift with its temperature in square brackets', () => {
  it('is a shift in Check NMR Data too', () => {
    // no source needed: the shifts are those written in the report
    for (const t of ['[298 K]', '[25 °C]', '[-20.0 °C]', '[293.15 K]', '(298 K)']) {
      expect(shifts(`1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.85 ${t}, 3.10 (s, 3H)`), t).toEqual(both([7.26, 6.85, 3.1]));
      expect(shifts(`1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.85 ${t}`), t).toEqual(both([7.26, 6.85]));
    }
    for (const t of ['[rt]', '[25 C]', '[+25 °C]', '[ca. 298 K]', '[298 K, CDCl3]', '[−20.0 °C]', '[RT]']) expect(shifts(`1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.85 ${t}, 3.10 (s, 3H)`), t).toEqual(both([7.26, 6.85, 3.1]));
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.85 ppm [298 K], 3.10 (s, 3H)')).toEqual(both([7.26, 6.85, 3.1]));
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 3.10 (s, 3H), -0.50 [298 K]')).toEqual(both([7.26, 3.1, -0.5]));
    // (a coupling constant or a retention time with its temperature is no shift)
    for (const t of ['; J 7.2 [298 K] Hz', ', 3J = 7.25 [298 K] Hz', '. tR = 5.25 [25 °C] min']) expect(shifts(`1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 3.10 (s, 3H)${t}`), t).toEqual(both([7.26, 3.1]));
    // (a temperature that ends the heading, given both ways: 25 °C is 298 K, 0 °C being 273.15 K, BIPM SI Brochure, 9th edition, section 2.3.1)
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 25 [298 K]: 7.26 (s, 1H)')).toEqual(both([7.26]));
    // (nor is a number with another note in the brackets)
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.85 [a], 3.10 (s, 3H)')[0]).toEqual([7.26, 3.1]);
  });
});

describe('a lock written before its solvent', () => {
  // no source needed: each name expected here is the one the header gives as the sample's solvent, or, with none, the lock's
  it('leaves the solvent of the sample to be read', () => {
    for (const h of ['(lock: C6D6, 90% H2O / 10% D2O)', '(400 MHz) (lock: C6D6, 90% H2O / 10% D2O)', '(400 MHz, 90% H2O / 10% D2O, lock solvent = C6D6)', '(90% H2O / 10% D2O, locked on C6D6)', '(90% H2O / 10% D2O, locked to the CDCl3 signal)']) expect(solvent(h), h).toEqual(both('D2O'));
    expect(solvent('(400 MHz, CD3OD, lock: C6D6)')).toEqual(both('CD3OD'));
    expect(solvent('(400 MHz, acetone (lock: CDCl3))')).toEqual(both('acetone-d6'));
    for (const h of ['(400 MHz, lock: CDCl3, solvent: CD3OD)', '(400 MHz, solvent: CD3OD, lock: CDCl3)', '(400 MHz, lock = CDCl3, solvent = CD3OD)', '(lock: chloroform-d, CD3OD)', '(400 MHz, lock: C6D6 insert, CD3OD)']) expect(solvent(h), h).toEqual(both('CD3OD'));
    for (const where of ['capillary', 'in capillary', 'in a capillary', 'insert', 'external tube']) for (const h of [`(400 MHz, 90% H2O / 10% D2O, lock: C6D6 ${where})`, `(400 MHz, lock: C6D6 ${where}, 90% H2O / 10% D2O)`]) expect(solvent(h), h).toEqual(both('D2O'));
    expect(solventOf('The 1H NMR spectrum (lock: C6D6, 90% H2O / 10% D2O) showed δ 7.26 (s, 1H)')).toBe('D2O');
  });
  // no source needed: CH2Cl2 has no deuterium in it, so none of the deuterated solvents the readers list is the sample's
  it('gives none for a sample in a solvent with no deuterium', () => {
    for (const h of ['(400 MHz, CH2Cl2, lock: C6D6)', '(400 MHz, CH2Cl2, locked to C6D6 at 298 K)', '(400 MHz, CH2Cl2, lock: C6D6 298 K)']) expect(solvent(h), h).toEqual(both(''));
  });
  // no source needed: a capillary beside the sample holds no solvent of the sample's
  it('gives none where only a lock in a capillary is named', () => {
    for (const h of ['(400 MHz, lock: C6D6 in a capillary)', '(400 MHz, lock: C6D6 insert)']) expect(solvent(h), h).toEqual(both(''));
  });
  // no source needed: the one solvent each header names
  it('is the solvent where no other is named, and a temperature after it is none', () => {
    for (const h of ['(400 MHz, lock: CDCl3)', '(400 MHz, CDCl3 lock)', '(400 MHz, lock: chloroform-d)', '(lock: CDCl3)', '(400 MHz, CDCl3, lock: 25 °C)', '(400 MHz, CDCl3, lock on)']) expect(solvent(h), h).toEqual(both('CDCl3'));
  });
});

describe('a group on the left of a sawhorse', () => {
  /** A label as the canvas draws it on an atom whose bond leaves to the right. */
  const drawn = (label: string): string => layoutLabel(labelSpec(6, label, 0, 0, 1, 1)!, [{ x: 1, y: 0 }], 10, (t, s) => t.length * s).runs.slice().sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
  /** The structure a label on a methyl's carbon is read as. */
  const read = (label: string, el: string, order = 1): string => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(20, 0, 6).id, doc.addAtom(0, 0, elementNumber(el)!, { label }).id, order); });
    expect([...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)), label).toEqual([]);
    const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
    try { return m.get_smiles(); } finally { m.delete(); }
  };
  it('is written with its bond at the right atom and read as the same group', () => {
    // no source needed: each is the same group, written from its other end
    for (const [label, left] of [['C≡CH', 'HC≡C'], ['CH=CH2', 'H2C=CH'], ['CH2CH=CH2', 'H2C=CHCH2'], ['CH2C≡CH', 'HC≡CCH2'], ['C≡CCH3', 'H3CC≡C'], ['CH=CHCH3', 'H3CCH=CH'], ['CH=CHPh', 'PhCH=CH'], ['C≡N', 'N≡C'], ['CH=O', 'O=CH'],
      ['CH=CHCO2H', 'HO2CCH=CH'], ['CH=NOH', 'HON=CH'], ['CH=C(CH3)2', '(H3C)2C=CH'], ['C≡CSiMe3', 'Me3SiC≡C'], ['N=C=O', 'O=C=N']]) {
      const s = sawhorseLabel(label, true);
      expect(drawn(s.label), label).toBe(left);
      expect(read(s.label, s.el), label).toBe(read(label, s.el));
      expect(sawhorseLabel(label, false).label, label).toBe(label);
    }
  });
  it('typed for the left already stays, and is on its own atom', () => {
    // no source needed: HC≡C, H2C=CH and N≡C are joined by their last C
    for (const label of ['HC≡C', 'H2C=CH', 'PhCH=CH', 'O=CH', 'N≡C', 'H2C=CHCH2']) expect(sawhorseLabel(label, true), label).toEqual({ el: 'C', label });
    expect(sawhorseLabel('O=C=N', true)).toEqual({ el: 'N', label: 'O=C=N' });
  });
  it('is read with the bond it has', () => {
    // no source needed: the same group, written from its other end
    const s = sawhorseLabel('CHCH=CH2', true, 2);
    expect(drawn(s.label)).toBe('H2C=CHCH');
    expect(read(s.label, s.el, 2)).toBe(read('CHCH=CH2', 'C', 2));
  });
  it('that the canvas turns round itself, or draws in no other way, stays as typed', () => {
    for (const label of ['CO2CH3', 'CH2CH3', 'CH(CH3)2', 'B(OH)2', 'NO2', 'N3', 'CF3', 'Ph', 'iPr', '(CH2)3OH', 'H', 'OH', 'C(=O)CH3']) expect(sawhorseLabel(label, true).label, label).toBe(label);
  });
  it('is drawn so in the projection', () => {
    const doc = new Doc(), g = (label: string, angle: number) => ({ label, angle, size: 1 });
    const d = { kind: 'sawhorse', front: [g('CH=CH2', 270), g('H', 30), g('H', 150)], back: [g('CH=CH2', 90), g('H', 210), g('H', 330)], turn: 0, look: { ...NEWMAN_LOOK } } as unknown as NewmanData;
    doc.edit('Draw', () => { drawNewman(doc, {} as never, d, { x: 0, y: 0 }); });
    const vinyl = [...doc.atoms.values()].filter((a) => a.label?.includes('=')).sort((p, q) => p.x - q.x).map((a) => a.label);
    expect(vinyl).toEqual(['H2C=CH', 'CH=CH2']);
  });
});

describe('Unassign in Keyboard Shortcuts', () => {
  // a German keyboard's - key, where a US one has /: Alt+/ before
  const minus = { key: '-', code: 'Slash', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false } as KeyPress;
  it('does not bring back a shortcut kept under the key’s old name, also after the keys are saved', () => {
    const chord = chordOf(minus)!;
    expect(chord).toBe('Alt+-');
    const km = new Keymap({ command: { 'Alt+/': 'command save' } });
    expect(km.lookup('command', chord, minus)).toBe('command save');
    km.bind('command', chord, 'command print', minus);
    // (as the Unassign button does, with no key pressed)
    km.bind('command', chord, null);
    expect(km.lookup('command', chord, minus)).toBeUndefined();
    expect(km.isDefault('command', chord)).toBe(true);
    expect(new Keymap(km.overrides()).lookup('command', chord, minus)).toBeUndefined();
    // (the older shortcut is still there under its own name)
    expect(km.lookup('command', 'Alt+/')).toBe('command save');
  });
  it('and putting an action back to its keys does not either', () => {
    const chord = chordOf(minus)!, km = new Keymap({ command: { 'Alt+/': 'command save' } });
    km.bind('command', chord, 'command print', minus);
    km.resetAction('command', 'command print');
    expect(km.lookup('command', chord, minus)).toBeUndefined();
  });
  it('a file of thousands of shortcuts is read in no time', () => {
    const many: Record<string, string | null> = {};
    for (let i = 0; i < 20000; i++) many[`Alt+${i}-`] = null; // bounded: a fixed count
    const at = performance.now();
    new Keymap({ command: many });
    expect(performance.now() - at).toBeLessThan(1500);
  });
  it('writes nothing down where there is no older shortcut', () => {
    const km = new Keymap({ command: { 'Alt+-': 'command print' } });
    km.bind('command', 'Alt+-', null);
    expect(km.overrides()).toEqual({});
  });
});
