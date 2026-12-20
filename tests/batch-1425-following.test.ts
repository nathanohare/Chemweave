import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { expandNumbered, repeatGroups } from '../src/chem/polymer';
import { addChiralFlag, flagOwners } from '../src/chem/chiral-flag';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { refreshedDescriptors } from '../src/ui/analysis-panel';
import { attachFromTag, attachTag } from '../src/editor/attached';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('structures and the objects that follow them, #1425', () => {
  it('grows a chain toward the labeled closing bracket and carries its end along', () => {
    const d = new Doc();
    d.edit('Draw', () => {
      // Coordinates and repeat count are drawing fixtures.
      const ids = [0, 10, 20, 30].map((x) => d.addAtom(x, 0).id);
      for (let k = 1; k < ids.length; k++) d.addBond(ids[k - 1], ids[k]);
      const [a, b] = bracketsAround({ x1: 5, y1: -10, x2: 25, y2: 10 }, 'square');
      d.addShape(a);
      d.addShape({ ...b, repeat: '2' });
    });
    const expanded = expandNumbered(d, d.atoms.keys(), repeatGroups(d))!;
    expect([...expanded.copies].map((id) => expanded.doc.atoms.get(id)!.x).sort((a, b) => a - b)).toEqual([30, 40]);
    expect([...expanded.doc.atoms.values()].map((a) => a.x).sort((a, b) => a - b)).toEqual([0, 10, 20, 30, 40, 50]);
    expect([...d.atoms.values()].map((a) => a.x)).toEqual([0, 10, 20, 30]);
  });

  it('refreshes a fallback formula and switches back to the requested name', () => {
    // PubChem CID 6324, ethane, C2H6. R replaces one methyl group.
    const partial = { formula: 'CH3R', charge: 0, partial: true } as FragmentResult;
    const whole = { formula: 'C2H6', charge: 0 } as FragmentResult;
    const first = refreshedDescriptors(partial, ['name'], '', DEFAULT_ANALYSIS);
    expect(first.formulaFallback).toBe(true);
    expect(first.runs.some((r) => r.text === 'CH3R')).toBe(true);
    const tag = attachTag({ atoms: [], role: 'descriptors', side: 'below', shift: 0, gap: 4,
      show: ['name'], formulaFallback: first.formulaFallback });
    const saved = attachFromTag(tag)!;
    expect(saved.formulaFallback).toBe(true);
    const next = refreshedDescriptors(whole, ['name'], '', DEFAULT_ANALYSIS, undefined, null, saved.formulaFallback);
    expect(next.runs.some((r) => r.text === 'C2H6')).toBe(true);
    expect(next.runs.some((r) => r.text.includes('R'))).toBe(false);
    const named = refreshedDescriptors(whole, ['name'], '', DEFAULT_ANALYSIS, undefined, 'ethane', next.formulaFallback);
    expect(named.runs.map((r) => r.text).join('')).toContain('ethane');
    expect(named.formulaFallback).toBeUndefined();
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
