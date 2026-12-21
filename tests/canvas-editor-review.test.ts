// @vitest-environment jsdom
//
// Canvas editor fixes found in a review: aligning and scaling what goes together (a structure and its
// label, a table and its structures, a diagram and its margins), ties kept when structures are cut or
// files reopened, drawing on crowded atoms, and commands that went past Lock Structures.

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Attachment } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

/** An editor on a page with no canvas (a context that does nothing, text five points a character). */
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

/** A chain of carbons a bond apart, from (x, y) to the right; its atoms' ids. */
function chain(doc: Doc, n: number, x: number, y: number): number[] {
  const L = doc.style.bondLength, ids: number[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(doc.addAtom(x + i * L, y, 6).id);
    if (i) doc.addBond(ids[i - 1], ids[i], 1);
  }
  return ids;
}

/** Text tied under a structure, put in its place. */
function tie(doc: Doc, ids: number[], text: string, role: Attachment['role'] = 'label'): number {
  return doc.addCaption({ x: 0, y: 0, runs: [{ text }], justify: 'center', attach: { atoms: ids, side: 'below', gap: 4, shift: 0, role } }).id;
}

const sel = (ed: any, s: Partial<Record<'atoms' | 'bonds' | 'captions' | 'arrows' | 'shapes', Iterable<number>>>) => {
  ed.sel = { atoms: new Set(s.atoms ?? []), bonds: new Set(s.bonds ?? []), captions: new Set(s.captions ?? []), arrows: new Set(s.arrows ?? []), shapes: new Set(s.shapes ?? []) };
};

describe('Align and Distribute with tied text', () => {
  /** Three propane chains, each with its label, at uneven heights and spacing. */
  function three(): { doc: Doc; ed: any; mols: number[][]; caps: number[] } {
    const { doc, ed } = editor();
    const mols: number[][] = [], caps: number[] = [];
    doc.edit('Build', () => {
      for (const [x, y] of [[0, 0], [60, 40], [200, 90]]) mols.push(chain(doc, 3, x, y));
      mols.forEach((m, i) => caps.push(tie(doc, m, String(i + 1))));
    });
    sel(ed, { atoms: mols.flat(), captions: caps });
    return { doc, ed, mols, caps };
  }
  /** Where a label sits from its structure's first atom. */
  const from = (doc: Doc, mol: number[], cap: number) => {
    const a = doc.atoms.get(mol[0])!, c = doc.captions.get(cap)!;
    return { x: +(c.x - a.x).toFixed(3), y: +(c.y - a.y).toFixed(3) };
  };

  it('moves a structure and its label as one object', () => {
    const { doc, ed, mols, caps } = three();
    const was = caps.map((c, i) => from(doc, mols[i], c));
    expect(ed.align('top')).toBe(true);
    expect(mols.map((m) => doc.atoms.get(m[0])!.y)).toEqual([0, 0, 0]);
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
    ed.undo();
    sel(ed, { atoms: mols.flat(), captions: caps });
    expect(ed.distribute('h')).toBe(true);
    // (the same width each, so equal gaps are equal steps)
    const x = mols.map((m) => doc.atoms.get(m[0])!.x);
    expect(x[1] - x[0]).toBeCloseTo(x[2] - x[1], 3);
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
  });

  it('counts a structure and its label as one thing, not two to line up', () => {
    const { ed, mols, caps } = three();
    sel(ed, { atoms: mols[0], captions: [caps[0]] });
    expect(ed.align('left')).toBe(false);
  });

  it('keeps descriptors with their structure when arranging in a row', () => {
    const { doc, ed, mols, caps } = three();
    doc.edit('Roles', () => { for (const c of caps) { const k = doc.captions.get(c)!; doc.updateCaption(c, { attach: { ...k.attach!, role: 'caption' } }); } });
    const was = caps.map((c, i) => from(doc, mols[i], c));
    expect(ed.gridCount()).toBe(3);
    ed.arrangeGrid({ kind: 'row', gap: 20 });
    expect(caps.map((c, i) => from(doc, mols[i], c))).toEqual(was);
  });
});

describe('a structure cut in two', () => {
  /** Ethylbenzene drawn from its CH3, with its ID label and descriptors; the ring's and the ethyl's atoms. */
  function ethylbenzene(): { doc: Doc; ed: any; me: number; cut: number; ring: number[]; label: number; desc: number } {
    const { doc, ed } = editor();
    let me = 0, cut = 0, label = 0, desc = 0, ring: number[] = [];
    doc.edit('Build', () => {
      const L = doc.style.bondLength;
      const ethyl = chain(doc, 3, 0, 0);
      me = ethyl[0];
      cut = doc.bondBetween(ethyl[0], ethyl[1])!.id;
      ring = [ethyl[2]];
      const c = { x: 3 * L, y: 0 };
      for (let i = 1; i < 6; i++) ring.push(doc.addAtom(c.x - L * Math.cos(i * Math.PI / 3), c.y + L * Math.sin(i * Math.PI / 3), 6).id);
      ring.forEach((x, i) => doc.addBond(x, ring[(i + 1) % 6], i % 2 ? 1 : 2));
      const all = [...ethyl.slice(0, 2), ...ring];
      label = tie(doc, all, '1');
      desc = tie(doc, all, 'C8H10', 'descriptors');
    });
    return { doc, ed, me, cut, ring, label, desc };
  }

  it('keeps its descriptors with the larger piece, as its ID label', () => {
    const { doc, me, cut, ring, label, desc } = ethylbenzene();
    doc.edit('Cut', () => doc.removeBond(cut));
    doc.edit('Move', () => doc.moveAtoms([me], -20, 0));
    for (const id of [label, desc]) {
      expect(doc.captions.get(id)!.attach!.atoms).toContain(ring[0]);
      expect(doc.captions.get(id)!.attach!.atoms).not.toContain(me);
    }
    doc.edit('Delete', () => doc.removeAtom(me));
    expect(doc.captions.has(desc)).toBe(true);
  });

  it('counts a grouped counterion with the piece it is grouped with', () => {
    const { doc, me, cut, ring, desc } = ethylbenzene();
    // (each piece grouped with a one-atom chloride: the ring's is still the larger)
    doc.edit('Cut', () => {
      doc.removeBond(cut);
      const cl = doc.addAtom(0, 200, 17, { charge: -1, grp: 1 }).id;
      for (const x of doc.fragmentOf(ring[0])) doc.updateAtom(x, { grp: 1, ...(x === ring[0] ? { charge: 1 } : {}) });
      const c = doc.captions.get(desc)!;
      doc.updateCaption(desc, { attach: { ...c.attach!, atoms: [cl, ...c.attach!.atoms].sort((x, y) => x - y) } });
    });
    const at = doc.captions.get(desc)!.attach!.atoms;
    expect(at).toContain(ring[0]);
    expect([...at].some((x) => doc.atoms.get(x)!.z === 17)).toBe(true);
    expect(at).not.toContain(me);
  });
});

describe('a ring dragged from an atom', () => {
  /** Isobutane (PubChem CID 6360) and a cyclohexane ring dragged from its middle carbon. */
  function drag(over: { alt?: boolean; mid?: boolean; to?: { x: number; y: number } } = {}): { doc: Doc; at: number } {
    const { doc, ed } = editor();
    let at = 0;
    doc.edit('Build', () => {
      const L = doc.style.bondLength;
      const c = doc.addAtom(0, 0, 6);
      const ends = [90, 210, 330].map((deg) => doc.addAtom(L * Math.cos(deg * Math.PI / 180), L * Math.sin(deg * Math.PI / 180), 6).id);
      for (const e of ends) doc.addBond(c.id, e, 1, e === ends[0] ? 'wedge' : 'solid');
      at = over.mid === false ? ends[1] : c.id;
    });
    ed.tool = { kind: 'ring', size: 6, aromatic: false };
    const a = doc.atoms.get(at)!;
    const d = { start: { x: a.x, y: a.y }, startScreen: { x: 0, y: 0 }, hit: { kind: 'atom', id: at }, button: 0, moved: true, shift: false, alt: !!over.alt, ctrl: false, mode: 'draw', last: a };
    ed.finishDraw(d, over.to ?? { x: a.x + 5, y: a.y - 40 });
    return { doc, at };
  }
  it('hangs on a new bond where the atom has three bonds already', () => {
    const { doc, at } = drag();
    expect(doc.degree(at)).toBe(4);
    expect(doc.atoms.size).toBe(10);
  });
  it('hangs on a new bond with Alt, and shares an atom with room for it without', () => {
    expect(drag({ mid: false, alt: true })).toSatisfy((r: any) => r.doc.degree(r.at) === 2 && r.doc.atoms.size === 10);
    expect(drag({ mid: false })).toSatisfy((r: any) => r.doc.degree(r.at) === 3 && r.doc.atoms.size === 9);
  });
  it('leaves a bond it is dragged along as it is', () => {
    const { doc, at } = drag({ to: { x: 0, y: 40 } });
    expect(doc.degree(at)).toBe(4);
    expect([...doc.bonds.values()].filter((b) => b.display === 'wedge').length).toBe(1);
  });
});
