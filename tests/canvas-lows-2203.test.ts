// @vitest-environment jsdom
//
// Coordinators #2203: small faults left on the Canvas. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canonical = (text: string): string => { const m = RDKit.get_mol(text); try { return m.get_smiles(); } finally { m.delete(); } };
const smilesOf = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
window.requestAnimationFrame = () => 0;

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, overlay), host);
}

describe('Expand Label on a label with a bond at each end', () => {
  /** Ph–[label]–R in a zigzag, R a chain of `tail` atoms (with a wedged methyl on its first where asked). */
  function drawn(label: string, tail: number, wedge = false): { doc: Doc; ed: Editor; id: number } {
    const doc = new Doc(), L = doc.style.bondLength, s = L * Math.sin(Math.PI / 3), h = L / 2;
    let id = 0;
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4, 5].map((k) => doc.addAtom(100 + L * Math.cos((k * 60 + 30) * Math.PI / 180), 100 + L * Math.sin((k * 60 + 30) * Math.PI / 180), 6).id);
      ring.forEach((r, k) => doc.addBond(r, ring[(k + 1) % 6], k % 2 ? 2 : 1));
      const p = doc.atoms.get(ring[0])!;
      id = doc.addAtom(p.x + s, p.y - h, label.startsWith('O') ? 8 : 6, { label }).id;
      doc.addBond(ring[0], id, 1);
      let last = id;
      for (let k = 0; k < tail; k++) {
        const q = doc.atoms.get(last)!, n = doc.addAtom(q.x + s, q.y + (k % 2 ? -h : h), 6).id;
        doc.addBond(last, n, 1);
        if (!k && wedge) { const at = doc.atoms.get(n)!; doc.addBond(n, doc.addAtom(at.x, at.y + L, 6).id, 1, 'wedge'); }
        last = n;
      }
    });
    const ed = editorOf(doc);
    ed.sel = { atoms: new Set([id]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    return { doc, ed, id };
  }
  // (the molecule named by the drawing: benzanilide-type amide, ether, chain; written out by hand from the label's structure)
  const CASES: [string, string][] = [['CONH', 'CCNC(=O)c1ccccc1'], ['NHCO', 'CCC(=O)Nc1ccccc1'], ['(CH2)2', 'CCCCc1ccccc1'], ['CH2CH2CH2', 'CCCCCc1ccccc1'], ['OCH2', 'CCCOc1ccccc1'], ['CO2', 'CCOC(=O)c1ccccc1']];
  for (const [label, smiles] of CASES) it(`draws out ${label} between them`, () => {
    const { doc, ed, id } = drawn(label, 2), before = smilesOf(doc);
    const list = ed.expandableLabels();
    expect(list.map((x) => x.id)).toEqual([id]);
    expect(ed.expandLabels(list, new Map())).toBe(1);
    expect([...doc.atoms.values()].filter((a) => a.label)).toEqual([]);
    expect(smilesOf(doc)).toBe(canonical(smiles));
    expect(smilesOf(doc)).toBe(before);
    // (every bond as long as the others, and no two atoms on each other)
    const L = doc.style.bondLength, at = [...doc.atoms.values()];
    for (const b of doc.bonds.values()) { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(L, 3); }
    for (const p of at) for (const q of at) if (p.id < q.id) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(0.6 * L);
    doc.undo();
    expect(doc.atoms.get(id)!.label).toBe(label);
  });
  it('keeps the configuration of the side that moves', () => {
    const { doc, ed } = drawn('CONH', 3, true), before = smilesOf(doc);
    expect(before).toContain('@');
    ed.expandLabels(ed.expandableLabels(), new Map());
    expect(smilesOf(doc)).toBe(before);
  });
  it('leaves one in a ring', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let id = 0;
    doc.edit('Draw', () => {
      const ring = [0, 1, 2, 3, 4].map((k) => doc.addAtom(100 + L * Math.cos(k * 72 * Math.PI / 180), 100 + L * Math.sin(k * 72 * Math.PI / 180), 6, k ? {} : { label: 'CONH' }).id);
      ring.forEach((r, k) => doc.addBond(r, ring[(k + 1) % 5], 1));
      id = ring[0];
    });
    const ed = editorOf(doc);
    ed.sel = { atoms: new Set([id]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    expect(ed.expandableLabels()).toEqual([]);
  });
});
