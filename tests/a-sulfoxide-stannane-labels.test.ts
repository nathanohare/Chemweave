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
import { addMolfile } from '../src/io/chem-formats';
import { groupGraph, graphSmiles } from '../src/chem/group-smiles';
import { statedHLabel } from '../src/chem/hydrogen-count';
import { readPlaced } from '../src/recognise/to-drawing';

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

  it('keeps the oxo of C(O)P(CH3)2 on its carbon when the =O is drawn to the P (outside review of PR #1203)', () => {
    // (CH₃–C(=O)–P(=O)(CH₃)₂, an acylphosphine oxide, C₄H₉O₂P: the carbon keeps its own =O with the
    // methyl at it and the P, and the =O drawn to the P is the P's; phosphorus(V) of a phosphine oxide,
    // Clayden, Organic Chemistry, 2nd ed., ch. 27; the formula counts the atoms drawn)
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(-20, 0, 6), o = doc.addAtom(20, 20, 8), a = doc.addAtom(20, 0, 6, { label: 'C(O)P(CH3)2' });
      doc.addBond(c.id, a.id, 1, 'solid', { endAttach: 0 });
      doc.addBond(o.id, a.id, 2, 'solid', { endAttach: 4 });
    });
    expect(formulaOf(doc)).toBe('C4H9O2P');
  });
});

describe('a group with a bond drawn to a later atom of a label in it', () => {
  it('keeps the =O of C(O)P(CH3)2 on its carbon when the =O drawn to the P is in the group', () => {
    // (CH₃–C(=O)–P(=O)(CH₃)₂, as in the molfile test above)
    const doc = new Doc();
    let o = 0, a = 0;
    doc.edit('d', () => {
      const c = doc.addAtom(-20, 0, 6), x = doc.addAtom(20, 20, 8), y = doc.addAtom(20, 0, 6, { label: 'C(O)P(CH3)2' });
      doc.addBond(c.id, y.id, 1, 'solid', { endAttach: 0 });
      doc.addBond(x.id, y.id, 2, 'solid', { endAttach: 4 });
      o = x.id; a = y.id;
    });
    const g = groupGraph(doc, new Set([a, o]), a);
    expect(g && graphSmiles(g, 1)).toMatch(/^C\(=O\)P/);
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

  it('keeps the hydrogens of SnH3, SnH4, PbH4 and AlH3 when the saved molfile is opened again (outside review of PR #1203)', () => {
    // (plumbane PbH₄ and alane AlH₃, Greenwood & Earnshaw, ch. 10 and 7)
    const reopened = (doc: Doc): string => {
      const back = new Doc();
      back.edit('Paste', () => addMolfile(back, toMolfile(doc, [...doc.atoms.keys()]).molblock, 0, 0));
      return formulaOf(back);
    };
    const onBond = new Doc();
    let sn = 0;
    onBond.edit('d', () => { const c = onBond.addAtom(0, 0, 6); const s = onBond.addAtom(20, 0, 6); sn = s.id; onBond.addBond(c.id, s.id); });
    { const ed = editorOn(onBond); onBond.edit('Label', () => ed.applyLabel(sn, 'SnH3')); }
    expect(reopened(onBond)).toBe('CH6Sn');
    for (const [label, formula] of [['SnH4', 'H4Sn'], ['PbH4', 'H4Pb'], ['AlH3', 'AlH3']]) {
      const doc = new Doc();
      let id = 0;
      doc.edit('d', () => { id = doc.addAtom(0, 0, 6).id; });
      { const ed = editorOn(doc); doc.edit('Label', () => ed.applyLabel(id, label)); }
      expect(formulaOf(doc)).toBe(formula);
      expect(reopened(doc)).toBe(formula);
    }
  });

  it('keeps PbH4 and AlH3 read from a picture, and a metal\'s stated count is left as it was', () => {
    // (a picture read as [PbH4] or [AlH3]; iron's hydrides are no p-block hydride: left unlabelled, as before)
    const one = (sym: string) => readPlaced({ smiles: '', symbols: [sym], coords: [[0, 0]], edges: [[0]], atomScores: [1], confidence: 1 }).stated[0];
    expect(one('[PbH4]').label).toBe('PbH4');
    expect(one('[AlH3]').label).toBe('AlH3');
    expect(statedHLabel(26, 2, 0, 0)).toBeNull();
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
