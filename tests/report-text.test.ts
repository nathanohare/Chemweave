// What a problem report says of errors (src/report-text.ts): where the fault is, and nothing of what
// a person typed or opened. The structures are aspirin and butan-1-ol.

import { describe, it, expect } from 'vitest';
import { commandWord, forReport } from '../src/report-text';

describe('what a report leaves out', () => {
  it('takes out file and folder names, spaces and all', () => {
    expect(forReport('Could not read My new route.cdxml: denied')).toBe('Could not read [file].cdxml: denied');
    expect(forReport('Error: ~\\OneDrive\\Secret project\\step 2.docx is locked')).toBe('Error: [file].docx is locked');
    expect(forReport('no such folder ~/Secret/data')).toBe('no such folder [folder]');
    expect(forReport('Could not list D:\\Secret\\data')).toBe('Could not list [folder]');
    expect(forReport('\\\\server\\share\\a b.xlsx gone')).toBe('[file].xlsx gone');
    expect(forReport('opening /media/usb/Secret/x.pptx')).toBe('opening [file].pptx');
  });
  it('takes out quoted text and structures', () => {
    expect(forReport('Can’t name “my compound 4b”')).toBe('Can’t name [text]');
    expect(forReport('SMILES Parse Error: CC(=O)Oc1ccccc1C(=O)O')).toBe('SMILES Parse Error: [structure]');
    expect(forReport('bad CCCCO here')).toBe('bad [structure] here');
    expect(forReport('InChI=1S/C9H8O4/c1-6(10)13 failed')).toBe('[structure] failed');
    expect(forReport('no key \'Compound 4b\'')).toBe('no key [text]');
  });
  it('keeps what says where the fault is', () => {
    for (const t of [
      'TypeError: Cannot read properties of null (reading \'length\')',
      '    at draw (http://tauri.localhost/assets/main-abc.js:1:2)',
      'draw@tauri://localhost/assets/main-abc.js:1:2',
      '2026-01-05 12:00:00 ERROR (×2) RangeError: Maximum call stack size exceeded',
      'RangeError: Invalid array length and/or size',
      'page ended: out of memory (0xE0000008)',
      'app fault: 0xC0000005 in Chemweave.exe+0x1A2B3C',
      "thread 'main' panicked at src/lib.rs:4:5:",
      'Unexpected end of input at position 1000',
      'the boss scoops soon, no pics',
    ]) expect(forReport(t)).toBe(t);
  });
  it('keeps a command\'s own name and nothing given to it', () => {
    expect(commandWord('clean-up')).toBe('clean-up');
    expect(commandWord('style-id:My Style')).toBe('style-id');
    expect(commandWord('toolbox-own-my-ligands')).toBe('toolbox-own');
    expect(commandWord('My Style')).toBe('other');
  });
});
