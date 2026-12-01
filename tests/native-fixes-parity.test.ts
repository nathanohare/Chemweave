// The desktop self-test compares the native reader's reading of a picture with the WebAssembly
// one's. It compared the atoms' SMILES only, which is written before the bond reader runs, so two
// readings that differ in a bond's order or in a wedge or hash (the stereochemistry) passed.

import { describe, it, expect } from 'vitest';
import { sameReading } from '../src/recognise/parity';
import type { ReadGraph } from '../src/recognise/molscribe';

// ethanol drawn with a hash on the C-O bond: atoms C, C, O
const graph = (edges: number[][]): ReadGraph => ({ smiles: 'CCO', symbols: ['C', 'C', 'O'], coords: [[0, 0], [1, 0], [2, 0]], edges, atomScores: [1, 1, 1], confidence: 1 });
const single = [[0, 1, 0], [1, 0, 1], [0, 1, 0]];

describe('native and WebAssembly readings', () => {
  it('agree when the atoms and every bond agree', () => {
    expect(sameReading(graph(single), graph(single.map((r) => [...r])))).toBe(true);
  });
  it('differ in a bond order', () => {
    expect(sameReading(graph(single), graph([[0, 1, 0], [1, 0, 2], [0, 2, 0]]))).toBe(false);
  });
  it('differ in a wedge or hash', () => {
    expect(sameReading(graph([[0, 1, 0], [1, 0, 5], [0, 6, 0]]), graph([[0, 1, 0], [1, 0, 6], [0, 5, 0]]))).toBe(false);
  });
  it('differ in the atoms, or when nothing was read', () => {
    expect(sameReading(graph(single), { ...graph(single), smiles: 'CCN' })).toBe(false);
    expect(sameReading(graph(single), { ...graph(single), symbols: ['C', 'C', 'N'] })).toBe(false);
    expect(sameReading({ ...graph([]), smiles: '' }, { ...graph([]), smiles: '' })).toBe(false);
  });
});
