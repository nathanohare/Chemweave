// @vitest-environment jsdom
//
// Coordinators #1079 (outside review of Chemweave #1114): a drawing put in order makes new layers at
// each edit, so the record of painted highlights with effects took a new entry per edit and grew
// without end. The same highlight painted again replaces its record; dropping every tile clears them.

import { describe, it, expect } from 'vitest';
import { Renderer } from '../src/render/renderer';
import { Doc, HIGHLIGHT_DEFAULTS } from '../src/model';
import { VecPath } from '../src/render/vector';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
type Rec = { groups: Map<string, unknown>; ids: Set<number> };
type Priv = { notePainted: (doc: Doc, key: string, g: unknown, layer?: ReadonlySet<number>) => void; paintedFx: WeakMap<Doc, Rec>; };
const renderer = () => { const r = new Renderer(noCanvas, noCanvas); r.makePath = () => new VecPath() as unknown as Path2D; return r as unknown as Priv; };
const style = { ...HIGHLIGHT_DEFAULTS, glow: true };
/** A highlight group on these atoms (a new object each time, as each paint makes one). */
const group = (ids: number[]) => ({ style, atoms: ids.map((id) => ({ id, x: id * 10, y: 0 })), lit: [], bonds: [] });

describe('records of painted highlights with effects', () => {
  it('keeps one record for a highlight painted again in a new layer of the same atoms', () => {
    const doc = new Doc(), r = renderer();
    for (let edit = 0; edit < 50; edit++) r.notePainted(doc, 'K', group([1, 2, 3]), new Set([1, 2, 3, 4]));
    expect(r.paintedFx.get(doc)!.groups.size).toBe(1);
    expect([...r.paintedFx.get(doc)!.ids].sort()).toEqual([1, 2, 3]);
  });

  it('keeps the records of one look in two layers apart', () => {
    const doc = new Doc(), r = renderer();
    r.notePainted(doc, 'K', group([1, 2]), new Set([1, 2]));
    r.notePainted(doc, 'K', group([5, 6]), new Set([5, 6]));
    // (and another look on the same atoms is a record of its own)
    r.notePainted(doc, 'L', group([1, 2]), new Set([1, 2]));
    expect(r.paintedFx.get(doc)!.groups.size).toBe(3);
  });

  it('keeps a record with an atom the new one lacks, as its tiles may still show it', () => {
    const doc = new Doc(), r = renderer();
    r.notePainted(doc, 'K', group([1, 2, 3]), new Set([1, 2, 3]));
    r.notePainted(doc, 'K', group([1, 2]), new Set([1, 2]));
    expect(r.paintedFx.get(doc)!.groups.size).toBe(2);
    expect(r.paintedFx.get(doc)!.ids.has(3)).toBe(true);
  });
});
