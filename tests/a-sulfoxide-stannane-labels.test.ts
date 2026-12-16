// @vitest-environment jsdom
//
// Follow-up to coordinators #1241 ([C] batch 36, outside review on #321). Drawings are made up here in code.
// Chemistry: dimethyl sulfoxide CH₃S(=O)CH₃ is C₂H₆OS, a sulfur(IV) compound; trimethylphosphine oxide
// (CH₃)₃P=O is C₃H₉OP, phosphorus(V) (Clayden, Organic Chemistry, 2nd ed., ch. 27); methylstannane
// CH₃SnH₃ is CH₆Sn and stannane SnH₄ is H₄Sn, tin(IV) hydrides (Greenwood & Earnshaw, Chemistry of the
// Elements, 2nd ed., ch. 10).
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, [...doc.atoms.keys()]).molblock);
  expect(m).toBeTruthy();
  try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); }
};

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
let lastEditor: Editor | null = null;
afterEach(() => { if (lastEditor) lastEditor.paused = true; });
function editorOn(doc: Doc): Editor {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  lastEditor = new Editor(doc, new Renderer(scene, overlay), host);
  return lastEditor;
}

describe('a double bond drawn to the S or P of a label joins that atom', () => {
  it('writes an =O at the S of CH3SCH3 as dimethyl sulfoxide', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const o = doc.addAtom(0, 0, 8), a = doc.addAtom(20, 0, 6, { label: 'CH3SCH3' });
      doc.addBond(o.id, a.id, 2, 'solid', { endAttach: 3 });
    });
    expect(formulaOf(doc)).toBe('C2H6OS');
  });

  it('writes an =O at the P of CH3P(CH3)2 as trimethylphosphine oxide', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const o = doc.addAtom(0, 0, 8), a = doc.addAtom(20, 0, 6, { label: 'CH3P(CH3)2' });
      doc.addBond(o.id, a.id, 2, 'solid', { endAttach: 3 });
    });
    expect(formulaOf(doc)).toBe('C3H9OP');
  });
});

describe('a single bond drawn to the S of a thioether label', () => {
  // CH₃–CH₂SCH₃ drawn as CH2SCH3 with a single line at its S: no room there, so it joins the first
  // carbon, ethyl methyl sulfide C₃H₈S (Clayden, Organic Chemistry, 2nd ed., ch. 27: a thioether S is divalent)
  it('still joins the first carbon', () => {
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 6), a = doc.addAtom(20, 0, 6, { label: 'CH2SCH3' });
      doc.addBond(c.id, a.id, 1, 'solid', { endAttach: 3 });
    });
    expect(formulaOf(doc)).toBe('C3H8S');
  });
});

describe('a typed tin hydride keeps its hydrogens', () => {
  it('keeps SnH3 typed on the end of a bond as methylstannane', () => {
    const doc = new Doc();
    let sn = 0;
    doc.edit('d', () => { const c = doc.addAtom(0, 0, 6); const s = doc.addAtom(20, 0, 6); sn = s.id; doc.addBond(c.id, s.id); });
    { const ed = editorOn(doc); doc.edit('Label', () => ed.applyLabel(sn, 'SnH3')); }
    expect(doc.atoms.get(sn)!.z).toBe(50);
    expect(formulaOf(doc)).toBe('CH6Sn');
  });

  it('keeps SnH4 typed on a lone atom as stannane', () => {
    const doc = new Doc();
    let sn = 0;
    doc.edit('d', () => { sn = doc.addAtom(0, 0, 6).id; });
    { const ed = editorOn(doc); doc.edit('Label', () => ed.applyLabel(sn, 'SnH4')); }
    expect(formulaOf(doc)).toBe('H4Sn');
  });

  it('still turns a typed OH on a bond into the plain O', () => {
    const doc = new Doc();
    let o = 0;
    doc.edit('d', () => { const c = doc.addAtom(0, 0, 6); const s = doc.addAtom(20, 0, 6); o = s.id; doc.addBond(c.id, s.id); });
    { const ed = editorOn(doc); doc.edit('Label', () => ed.applyLabel(o, 'OH')); }
    expect(doc.atoms.get(o)!.label ?? null).toBeNull();
    expect(doc.atoms.get(o)!.z).toBe(8);
  });
});
