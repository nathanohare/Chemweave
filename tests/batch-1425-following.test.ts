import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { addChiralFlag, flagOwners } from '../src/chem/chiral-flag';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { tiedDescriptorRuns } from '../src/ui/analysis-panel';
import { attachFromTag, attachTag } from '../src/editor/attached';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('structures and the objects that follow them, #1425', () => {
  it('refreshes a fallback formula and switches back to the requested name', () => {
    // PubChem CID 6324, ethane, C2H6. R replaces one methyl group: CH3R.
    const partial = { formula: 'CH3R', charge: 0, partial: true } as FragmentResult;
    const whole = { formula: 'C2H6', charge: 0 } as FragmentResult;
    const text = (runs: { text: string }[]) => runs.map((r) => r.text).join('');
    expect(text(tiedDescriptorRuns(partial, ['name'], '', DEFAULT_ANALYSIS))).toBe('CH3R');
    // (the box's mark that its text is the stand-in formula is kept in the file)
    const tag = attachTag({ atoms: [], role: 'descriptors', side: 'below', shift: 0, gap: 4, show: ['name'], formulaFallback: true });
    expect(attachFromTag(tag)!.formulaFallback).toBe(true);
    // whole again with no name found: the whole structure's formula, not the one with the R
    const next = text(tiedDescriptorRuns(whole, ['name'], '', DEFAULT_ANALYSIS, undefined, null, true));
    expect(next).toBe('C2H6');
    // and the name once it is found
    expect(text(tiedDescriptorRuns(whole, ['name'], '', DEFAULT_ANALYSIS, undefined, 'ethane', true))).toContain('ethane');
    // (main.ts marks the box from what it shows: a stand-in only when that gives no text)
    const main = readFileSync('src/main.ts', 'utf8');
    const i = main.indexOf('async function refreshDescriptors(');
    expect(main.slice(i, main.indexOf('\n}\n', i))).toMatch(/formulaFallback: fallback/);
  });

  it('does not reserve a structure for a hidden chiral flag', () => {
    const d = new Doc(), L = d.style.bondLength;
    let left = 0, right = 0, old = 0, fresh = 0;
    d.edit('Draw', () => {
      left = d.addAtom(0, 0).id;
      right = d.addAtom(L, 0).id;
      d.addBond(left, d.addAtom(-L, 0).id);
      d.addBond(right, d.addAtom(2 * L, 0).id);
      old = addChiralFlag(d, [left], 'Absolute')!;
    });
    d.edit('Hide', () => { d.updateShape(old, { hidden: true }); });
    expect(flagOwners(d).size).toBe(0);
    d.edit('Draw flag', () => {
      fresh = d.addShape({ kind: 'symbol', symbol: 'Relative', x1: -1, x2: 1, y1: 1, y2: 3 }).id;
    });
    expect(d.shapes.get(fresh)?.pin?.ref).toEqual([left]);
    expect(flagOwners(d).get(left)?.id).toBe(fresh);
    expect(flagOwners(d).has(right)).toBe(false);
  });
});
