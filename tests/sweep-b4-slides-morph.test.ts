// @vitest-environment jsdom
// Sweep batch 4, reaction animation (morph): pairing, frames and mapping files.
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf } from '../src/morph/scene';
import { resolve, bestPairing } from '../src/morph/mapping';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

describe('pairing atoms between two drawings', () => {
  // (the chains and the bromide are made-up skeletons placed to test how drawn atoms pair, not a reaction or any measured structure)
  it('pairs a lone ion that sits a little off its place, as well as the chain beside it', arial(() => {
    const doc = new Doc();
    const ids: Record<string, number[]> = { A: [], B: [] };
    doc.edit('x', () => {
      const chain = (x0: number, y0: number, k: 'A' | 'B') => {
        const a = doc.addAtom(x0, y0), b = doc.addAtom(x0 + 30, y0 + 15), c = doc.addAtom(x0 + 60, y0);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        ids[k].push(a.id, b.id, c.id);
      };
      chain(100, 100, 'A'); chain(100, 300, 'B');
      // a bromide beside each chain, a few points off in the second drawing
      ids.A.push(doc.addAtom(160, 100, 0, { z: 35, label: 'Br' } as never).id);
      ids.B.push(doc.addAtom(170, 308, 0, { z: 35, label: 'Br' } as never).id);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, ids.A, r), B = sceneOf(doc, ids.B, r);
    const m = resolve({} as never, A, B);
    expect(m.nmap.get(String(ids.A[3]))).toBe(String(ids.B[3]));
    expect(m.nmap.size).toBe(4);
  }));
  it('does not take a pairing that pairs one atom more only by putting it far from its place', arial(() => {
    const doc = new Doc();
    const ids: Record<string, number[]> = { A: [], B: [] };
    doc.edit('x', () => {
      const chain = (x0: number, y0: number, k: 'A' | 'B') => {
        const a = doc.addAtom(x0, y0), b = doc.addAtom(x0 + 30, y0 + 15), c = doc.addAtom(x0 + 60, y0);
        doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
        ids[k].push(a.id, b.id, c.id);
      };
      chain(100, 100, 'A'); chain(100, 300, 'B');
      ids.A.push(doc.addAtom(160, 100, 0, { z: 35, label: 'Br' } as never).id);
      // a bromide a long way from where the first drawing has it (made-up coordinates, not a structure)
      ids.B.push(doc.addAtom(560, 700, 0, { z: 35, label: 'Br' } as never).id);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, ids.A, r), B = sceneOf(doc, ids.B, r);
    const k = (id: number) => String(id);
    const chainOnly = new Map([0, 1, 2].map((i) => [k(ids.A[i]), k(ids.B[i])] as [string, string]));
    const withIon = new Map([...chainOnly, [k(ids.A[3]), k(ids.B[3])] as [string, string]]);
    // both carry the same two bonds; the one with the far ion is no better a pairing
    expect(bestPairing(A, B, [withIon, chainOnly]).size).toBe(3);
    expect(bestPairing(A, B, [chainOnly, withIon]).size).toBe(3);
  }));
});

import { frame } from '../src/morph/frame';

describe('1,2-shift', () => {
  /** w-u-v-d drawn left to right in zigzag; the u-v bond (stored one way or the other) shifts to u-d, which is double in the product. */
  const midOfSecondLine = (moverFirst: boolean, destFirst: boolean) => {
    const doc = new Doc();
    const id: Record<string, number> = {};
    doc.edit('x', () => {
      const at = (k: string, x: number, y: number) => { id[k] = doc.addAtom(x, y).id; };
      at('w', 0, 0); at('u', 40, 25); at('v', 80, 0); at('d', 120, 25);
      at('w2', 300, 0); at('u2', 340, 25); at('v2', 380, 0); at('d2', 420, 25);
      doc.addBond(id.w, id.u, 1);
      if (moverFirst) doc.addBond(id.v, id.u, 1); else doc.addBond(id.u, id.v, 1);
      doc.addBond(id.v, id.d, 1);
      doc.addBond(id.w2, id.u2, 1); if (destFirst) doc.addBond(id.d2, id.u2, 2); else doc.addBond(id.u2, id.d2, 2); doc.addBond(id.v2, id.d2, 1);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, [id.w, id.u, id.v, id.d], r), B = sceneOf(doc, [id.w2, id.u2, id.v2, id.d2], r);
    const pairs: [string, string][] = [['w', 'w2'], ['u', 'u2'], ['v', 'v2'], ['d', 'd2']].map(([a, b]) => [String(id[a]), String(id[b])]);
    const m = resolve({ pairs, exact: true, shifts: [[String(id.u), String(id.v), String(id.d)]] } as never, A, B);
    const F = frame(A, B, m, 0.9, {});
    const bond = [...A.bonds].find(([, b]) => [b.b, b.e].includes(String(id.u)) && [b.b, b.e].includes(String(id.v)))![0];
    const inner = F.lines.find((l) => l.grp === 'A' + bond && l.inner)!;
    return { x: (inner.p0.x + inner.p1.x) / 2, y: (inner.p0.y + inner.p1.y) / 2, main: F.lines.filter((l) => l.grp === 'A' + bond && !l.inner)[0] };
  };
  it('puts the new double bond\'s second line on the same side however the bonds are stored', arial(() => {
    const centre = (l: { p0: { x: number; y: number }; p1: { x: number; y: number } }) => ({ x: (l.p0.x + l.p1.x) / 2, y: (l.p0.y + l.p1.y) / 2 });
    const offs = [[false, false], [true, false], [false, true], [true, true]].map(([m, d]) => {
      const r = midOfSecondLine(m, d);
      return r.y - centre(r.main).y;
    });
    // the second line's offset from its own bond's middle, up or down: the same for all four
    expect(new Set(offs.map(Math.sign)).size).toBe(1);
    expect(Math.abs(offs[0])).toBeGreaterThan(0.1);
  }));
});

import { readMapping, MappingFileError } from '../src/morph/numbers';

describe('importing a pairing file', () => {
  const doc = new Doc();
  it('refuses a file whose steps are not a list, or that holds none of a step\'s settings', () => {
    expect(() => readMapping(doc, JSON.stringify({ stages: { pairs: {} } }), 1)).toThrow(MappingFileError);
    expect(() => readMapping(doc, JSON.stringify({ stages: 'x' }), 2)).toThrow(MappingFileError);
    expect(() => readMapping(doc, JSON.stringify({ name: 'something else' }), 1)).toThrow(MappingFileError);
    // an empty one step is still a file (a step with nothing set is written so)
    expect(readMapping(doc, '{}', 1)).toEqual([{}]);
    expect(readMapping(doc, JSON.stringify({ stages: [{}, {}] }), 2)).toEqual([{}, {}]);
    // but an empty one-step file does not stand for each of several steps: it would clear every pairing
    expect(() => readMapping(doc, '{}', 3)).toThrow(MappingFileError);
  });
});

import { chemMap } from '../src/morph/atom-map';

describe('Map Atoms', () => {
  /** A centre with two neighbours, listed in one order in the starting material and the other in the product. */
  function mapped(first: Partial<import('../src/model').Atom>, second: Partial<import('../src/model').Atom>, byHand = false) {
    const doc = new Doc();
    const id: Record<string, number> = {};
    doc.edit('x', () => {
      id.c = doc.addAtom(0, 0).id; id.p = doc.addAtom(30, 0, 0, first as never).id; id.q = doc.addAtom(-30, 0, 0, second as never).id;
      doc.addBond(id.c, id.p, 1); doc.addBond(id.c, id.q, 1);
      id.c2 = doc.addAtom(300, 0).id; id.q2 = doc.addAtom(270, 0, 0, second as never).id; id.p2 = doc.addAtom(330, 0, 0, first as never).id;
      doc.addBond(id.c2, id.q2, 1); doc.addBond(id.c2, id.p2, 1);
    });
    const r = new Renderer(noCanvas, noCanvas);
    const A = sceneOf(doc, [id.c, id.p, id.q], r), B = sceneOf(doc, [id.c2, id.q2, id.p2], r);
    // (a pair chosen by hand: the first atom with the second's partner)
    const m = chemMap(doc, A, B, new Map(), byHand ? new Map([[String(id.p), String(id.q2)]]) : new Map());
    return { m, id };
  }
  it('does not swap a hydrogen and a deuterium', arial(() => {
    const { m, id } = mapped({ z: 1 }, { z: 1, isotope: 2 });
    expect(m.get(String(id.p))).toBe(String(id.p2));
    expect(m.get(String(id.q))).toBe(String(id.q2));
  }));
  it('does not take a generic label for a carbon', arial(() => {
    const { m, id } = mapped({ z: 6, label: 'R' }, { z: 6 });
    expect(m.get(String(id.p))).toBe(String(id.p2));
    expect(m.get(String(id.q))).toBe(String(id.q2));
  }));
  it('keeps a pair chosen by hand, even of a hydrogen with a deuterium or R with Ar', arial(() => {
    const hd = mapped({ z: 1 }, { z: 1, isotope: 2 }, true);
    expect(hd.m.get(String(hd.id.p))).toBe(String(hd.id.q2));
    const rar = mapped({ z: 6, label: 'R' }, { z: 6, label: 'Ar' }, true);
    expect(rar.m.get(String(rar.id.p))).toBe(String(rar.id.q2));
  }));
});

import { keepMorph } from '../src/ui/animate-dialog';

describe('Animation pairing kept on structures after an equivalency sign', () => {
  it('keeps the earlier turn step\'s pairing on the structure between two signs', () => {
    const doc = new Doc();
    const atoms: number[] = [];
    doc.edit('x', () => { for (let i = 0; i < 3; i++) atoms.push(doc.addAtom(i * 100, 0).id); });
    // three structures (one atom each) with an equivalency sign between each pair: two turn steps
    const plan = { groups: [[atoms[0]], [atoms[1]], [atoms[2]]], arrows: [null, null], kinds: ['turn', 'turn'], poses: [null, null, null] } as never;
    const hooks = { doc: () => doc, setMorph: () => {} } as never;
    keepMorph(hooks, plan, 0, { pairs: [[atoms[0], atoms[1]]] });
    keepMorph(hooks, plan, 1, { pairs: [[atoms[1], atoms[2]]] });
    expect(doc.atoms.get(atoms[1])!.turnMorph).toEqual({ pairs: [[atoms[0], atoms[1]]] });
    expect(doc.atoms.get(atoms[2])!.turnMorph).toEqual({ pairs: [[atoms[1], atoms[2]]] });
  });
});

import { encodeGif } from '../src/morph/gif';

describe('animated GIF colours', () => {
  it('keeps all 256 colours of a picture that has exactly 256 and no white', async () => {
    const data = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < 256; i++) { data[i * 4] = i; data[i * 4 + 1] = 10; data[i * 4 + 2] = 20; data[i * 4 + 3] = 255; }
    const gif = await encodeGif(1, () => ({ data, width: 16, height: 16 }), 100);
    // the global colour table: 256 entries of three bytes after the 13-byte header
    const table = new Set<number>();
    for (let i = 0; i < 256; i++) table.add((gif[13 + 3 * i] << 16) | (gif[14 + 3 * i] << 8) | gif[15 + 3 * i]);
    for (let i = 0; i < 256; i++) expect(table.has((i << 16) | (10 << 8) | 20)).toBe(true);
  });
});

import { paced } from '../src/ui/animate-dialog';

describe('Save GIF', () => {
  it('lets the window draw in the second pass over the frames too', async () => {
    let waits = 0;
    const at = paced((i) => i, async () => { waits++; });
    // two passes over 40 frames, as the GIF writer makes (the colours, then the pixels)
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 40; i++) await at(i);
    expect(waits).toBe(10);
  });
});
