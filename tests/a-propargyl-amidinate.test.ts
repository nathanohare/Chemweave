// @vitest-environment jsdom
// Follow-up to coordinators #1239 ([C] batch 41, outside review on #321): an η³-propargyl saved to a
// molfile opens again as the same anion, and an η³-amidinate whose NH ends were typed in the label box
// on 1½ bonds is the amidinate anion. Structures and files are made up here in code.
// Chemistry: propargyl C3H3 (propyne C3H4, PubChem, propyne, less one H), as an η³ ligand the anion
// C3H3⁻ on Pd⁺; formamidine CH4N2 (PubChem, formamidine), the amidinate HN–CH–NH⁻ CH3N2⁻, and
// cyclopentadienide C5H5⁻ (PubChem, cyclopentadienide), so CpFe(amidinate) is C6H8FeN2.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { writeMolFile, addMolfile } from '../src/io/chem-formats';
import { bondHapto } from '../src/chem/hapto';
import { formulaFromJson } from '../src/chem/formula';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const formulaOf = (mb: string) => {
  const m = RDKit.get_mol(mb);
  try { return m && m.is_valid() ? formulaFromJson(m.get_json()).formula : null; } finally { m?.delete(); }
};
/** The charges a molfile states (M  CHG), sorted. */
const charges = (mb: string): number[] => {
  const m = RDKit.get_mol(mb);
  try { return (JSON.parse(m.get_json()).molecules[0].atoms as { chg?: number }[]).map((a) => a.chg ?? 0).filter((c) => c).sort(); } finally { m.delete(); }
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

describe('an η³-propargyl saved and opened again', () => {
  it('opens as the propargyl anion on Pd⁺ with its CH2 end a plain carbon', () => {
    const d = new Doc();
    d.edit('a', () => {
      const pd = d.addAtom(0, 20, 46).id;
      d.addBond(pd, d.addAtom(-30, 20, 17).id, 1);
      const c = [d.addAtom(-20, -10).id, d.addAtom(0, -20).id, d.addAtom(20, -10).id];
      d.addBond(c[0], c[1], 1);
      d.addBond(c[1], c[2], 3);
      bondHapto(d, pd, c);
    });
    const saved = writeMolFile(d).text;
    const e = new Doc();
    e.edit('Paste', () => { addMolfile(e, saved, 0, 0, { fromFile: true }); });
    expect([...e.atoms.values()].filter((a) => a.z === 6).map((a) => a.label ?? null)).toEqual([null, null, null]);
    const again = toMolfile(e, e.atoms.keys()).molblock;
    expect(formulaOf(again)).toBe('C3H3ClPd');
    expect(charges(again)).toEqual([-1, 1]);
  });
});

describe('η³-amidinates saved and opened again', () => {
  it('keeps the anion with NH and N-alkyl ends in either order', () => {
    // Formamidine CH4N2 (PubChem, formamidine) loses one H to give CH3N2⁻.
    // Replacing each N–H with N–CH3 adds CH2 (IUPAC Blue Book 2013, P-29).
    for (const [left, right, want] of [['NH', 'NH', 'CH3ClN2Pd'], ['NH', 'NMe', 'C2H5ClN2Pd'], ['NMe', 'NH', 'C2H5ClN2Pd'], ['NMe', 'NMe', 'C3H7ClN2Pd']]) {
      const d = new Doc();
      d.bulk(() => {
        const pd = d.addAtom(0, 20, 46).id;
        d.addBond(pd, d.addAtom(-30, 20, 17).id);
        const a = d.addAtom(-20, -10, 7, { label: left }).id;
        const c = d.addAtom(0, -20, 6, { label: 'CH' }).id;
        const b = d.addAtom(20, -10, 7, { label: right }).id;
        d.addBond(a, c, 1);
        d.addBond(c, b, 2);
        bondHapto(d, pd, [a, c, b]);
      });
      const saved = writeMolFile(d).text;
      const e = new Doc();
      e.bulk(() => { addMolfile(e, saved, 0, 0, { fromFile: true }); });
      expect([...e.atoms.values()].some((a) => a.multi?.length === 3)).toBe(true);
      const first = toMolfile(d, d.atoms.keys()).molblock;
      const again = toMolfile(e, e.atoms.keys()).molblock;
      expect([formulaOf(first), formulaOf(saved), formulaOf(again)]).toEqual([want, want, want]);
      expect(charges(first)).toEqual([-1, 1]);
      expect(charges(again)).toEqual([-1, 1]);
    }
  });
});

describe('an η³-amidinate with NH typed on its 1½-bonded ends', () => {
  it('writes CpFe(amidinate) as C6H8FeN2 with the amidinate as the anion', () => {
    const d = new Doc();
    let n1 = 0, n2 = 0;
    d.edit('a', () => {
      const L = d.style.bondLength;
      const fe = d.addAtom(0, 0, 26).id;
      n1 = d.addAtom(-20, -30).id;
      const c = d.addAtom(0, -40).id;
      n2 = d.addAtom(20, -30).id;
      d.addBond(n1, c, 1.5);
      d.addBond(c, n2, 1.5);
      bondHapto(d, fe, [n1, c, n2]);
      const cp = Array.from({ length: 5 }, (_, i) => { const t = (-90 + i * 72) * Math.PI / 180; return d.addAtom(Math.cos(t) * L * 0.85, Math.sin(t) * L * 0.34 + 30).id; });
      for (let i = 0; i < 5; i++) d.addBond(cp[i], cp[(i + 1) % 5], 1.5, 'solid', { circle: true });
      bondHapto(d, fe, cp);
    });
    const ed = editorOn(d);
    d.edit('Label', () => { ed.applyLabel(n1, 'NH'); ed.applyLabel(n2, 'NH'); });
    expect(d.atoms.get(n1)!.z).toBe(7);
    const mb = toMolfile(d, d.atoms.keys()).molblock;
    expect([formulaOf(mb), formulaOf(writeMolFile(d).text)]).toEqual(['C6H8FeN2', 'C6H8FeN2']);
  });
});
