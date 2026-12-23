// @vitest-environment jsdom
//
// Small leftovers: axial labels in ChemDraw files, words with typed accents (coordinators #1981, #2010).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { newDocument } from '../src/document/document';
import { changeCase } from '../src/richtext';
import { DocumentMode } from '../src/ui/doc-mode';

it('a chiral axis is written to a ChemDraw file as its label, not as a descriptor the format does not have', () => {
  // (BS is U, N, E or Z and AS is U, N, R, S, r, s or u: CDX SDK, Bond_CIPStereochemistry and Atom_CIPStereochemistry)
  const written = (descriptor: string) => {
    const doc = new Doc();
    const bond = doc.edit('Draw', () => { const p = doc.addAtom(0, 0).id, q = doc.addAtom(14, 0).id; return doc.addBond(p, q, 1).id; });
    doc.edit('Show', () => doc.updateBond(bond, { showStereo: true }));
    doc.stereo = { atom: () => null, bond: () => descriptor };
    const text = writeCdxml(doc), b = new DOMParser().parseFromString(text, 'application/xml').querySelector('b')!;
    return { bs: b.getAttribute('BS'), label: b.querySelector('s')?.textContent, again: [...readCdxml(text).doc.bonds.values()][0].stereoLabel?.text };
  };
  for (const d of ['Ra', 'Sa', 'M', 'P']) expect(written(d)).toEqual({ bs: null, label: `(${d})`, again: `(${d})` });
  expect(written('E')).toEqual({ bs: 'E', label: '(E)', again: '(E)' });
});

describe('accents typed as characters of their own', () => {
  // (e and U+0301, COMBINING ACUTE ACCENT: The Unicode Standard, Combining Diacritical Marks)
  const text = 'the re\u0301sume\u0301 now';
  it('are in the word a character style at the cursor is given to', () => {
    const given = (text: string, at: number) => {
      const said: string[] = [], runs: unknown[] = [];
      const ed = { text, start: at, end: at, update: (t: { runs: { text: string; cstyle?: string }[] }) => runs.push(t.runs.filter((r) => r.cstyle).map((r) => r.text).join('')) };
      const t = { ...newDocument(), runs: [{ text }] };
      (DocumentMode.prototype as unknown as { applyCharStyle(id: string): void }).applyCharStyle.call({ file: { t, box: null }, ed, host: { flash: (m: string) => said.push(m) }, focus: () => {} } as never, 'Strong');
      return runs[0] ?? said[0];
    };
    for (const at of [4, 6, 7, 12]) expect(given(text, at)).toBe('re\u0301sume\u0301');
    expect([given("'hello'", 3), given('well-known', 2)]).toEqual(['hello', 'well']);
    // (no word there: a space, and a warning sign with its variation selector)
    for (const [t, at] of [['a  b', 2], ['a \u26a0\ufe0f b', 4]] as const) expect(given(t, at)).toMatch(/^Select the text/);
  });
  it('don\'t start a word in Change Case', () => {
    const cased = (mode: 'title' | 'sentence') => changeCase([{ text }], 0, text.length, mode).map((r) => r.text).join('');
    expect(cased('title')).toBe('The Re\u0301sume\u0301 Now');
    expect(cased('sentence')).toBe('The re\u0301sume\u0301 now');
  });
});
