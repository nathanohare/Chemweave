// @vitest-environment jsdom

// Labels typed in unusual ways (coordinators #2277, #2299, #2300, #2310), read by the real chemistry engine. One describe for
// each line of changes/c-labels-2277.md, in its order. Each label is compared with the same substance typed or drawn the usual way.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { StructureChecks } from '../src/chem/warnings';
import { bracketCharge, dimerUnit, sureCharges } from '../src/text/charge-digits';
import { metalEnds } from '../src/chem/later-joins';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

/** A label on its own (`on` 0) or on an atom of element `on`; its element `z`. */
function labeled(label: string, z: number, on = 0) {
  const doc = new Doc();
  let metal = 0;
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, z, { label }).id;
    if (on) { metal = doc.addAtom(20, 0, on).id; doc.addBond(a, metal, 1); }
  });
  return { doc, metal };
}
const smiles = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null }[]).map((s) => s.smiles).join('.');
const read = (label: string, z: number, on = 0) => smiles(labeled(label, z, on).doc);
const warnings = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return [...c.atoms.values()].flat(); };
/** L and X of a platinum with this label on it. */
const lx = (label: string, z: number) => { const { doc, metal } = labeled(label, z, 78); return countElectrons(doc, metal).map((c) => [c.l, c.x])[0]; };

/** The label an atom of element `z` keeps with `text` typed in its label box, joined to an atom of element `on` when given. */
function typed(text: string, on = 0): { label: string | null; doc: Doc; metal: number } {
  window.requestAnimationFrame = () => 0;
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : () => ({ addColorStop: () => undefined })), set: () => true });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  const doc = new Doc(), scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  let id = 0, metal = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; if (on) { metal = doc.addAtom(20, 0, on).id; doc.addBond(id, metal, 1); } });
  ed.editLabel(id);
  const box = document.querySelector<HTMLElement>('.label-input')!;
  box.textContent = text;
  box.dispatchEvent(new Event('input'));
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  host.remove();
  return { label: doc.atoms.get(id)!.label, doc, metal };
}

describe('a label typed with lowered digits as characters', () => {
  it('is that label with plain digits, on a carbon and on a metal', async () => {
    for (const [text, plain] of [['CF₃', 'CF3'], ['CO₂⁻', 'CO2⁻'], ['C₆H₅', 'C6H5'], ['CO₂Me', 'CO2Me'], ['C₂H₄', 'C2H4'], ['C₅Me₅', 'C5Me5'], ['S₂CNEt₂', 'S2CNEt2'], ['N₃⁻', 'N3⁻']] as const) {
      expect(typed(text, 6).label, text).toBe(plain);
      const got = typed(text, 78), want = typed(plain, 78);
      expect(await smiles(got.doc), text).toBe(await smiles(want.doc));
      expect(countElectrons(got.doc, got.metal), text).toEqual(countElectrons(want.doc, want.metal));
    }
  });
  it('but stays as typed where a count would be read as a charge, or for a generic group', () => {
    expect([typed('F₂⁻').label, typed('R₁', 6).label]).toEqual(['F₂⁻', 'R₁']);
  });
});

describe('a ketone and the like written from its O', () => {
  // (acetone, dimethyl sulfoxide, dimethylformamide, benzaldehyde and trimethylphosphine oxide: PubChem CID 180, 679, 6228 and 240, and CAS 676-96-0)
  const names = [['OCMe2', 'CC(C)=O'], ['OC(CH3)2', 'CC(C)=O'], ['OSMe2', 'CS(C)=O'], ['OCHNMe2', 'CN(C)C=O'], ['OCHPh', 'O=Cc1ccccc1'], ['OPMe3', 'CP(C)(C)=O']] as const;
  it('is that molecule on its own', async () => {
    for (const [label, want] of names) expect(await read(label, 8), label).toBe(want);
  });
  it('gives a metal its lone pair', async () => {
    // no source needed: a neutral ligand is one L, and has the same hydrogens on the metal as on its own
    for (const [label] of names) expect(lx(label, 8), label).toEqual([1, 0]);
    expect(await read('OCMe2', 8, 78)).toBe('CC(C)=[O]->[Pt]');
    expect(await read('OCMe2', 8, 13)).toContain('CC(C)=[O+]');
  });
  it('but is an ether or alkoxide on a carbon or with its hydrogen', async () => {
    // no source needed: 2-methoxypropane from OCHMe2, and its group read as before with the H left out
    expect(await read('OCHMe2', 8, 6)).toBe(await read('OCMe2', 8, 6));
    expect(lx('OCHMe2', 8)).toEqual([0, 1]);
    expect(lx('OMe', 8)).toEqual([0, 1]);
  });
});

describe('a molecule typed as its formula', () => {
  it('is that molecule, joined to a metal by its N or O', async () => {
    // (hydrogen cyanide, pyridine, piperidine, pyrrolidine and tetrahydrofuran: PubChem CID 768, 1049, 8082, 31268 and 8028)
    for (const [label, want, z] of [['HCN', 'C#N', 7], ['C5H5N', 'c1ccncc1', 7], ['NC5H5', 'c1ccncc1', 7], ['C5H10NH', 'C1CCNCC1', 7], ['HNC5H10', 'C1CCNCC1', 7], ['HNC4H8', 'C1CCNC1', 7], ['OC4H8', 'C1CCOC1', 8]] as const) {
      expect(await read(label, z), label).toBe(want);
      expect(lx(label, z), label).toEqual([1, 0]);
      expect(await read(label, z, 78), label).toMatch(/<-|->/);
      expect(warnings(labeled(label, z, 78).doc), label).toEqual([]);
    }
  });
  it('but a chain between two atoms is what it was', async () => {
    // no source needed: an imine CH=N, and butane-1,4-diyl with an NH, each between two methyls
    const between = (label: string, z: number) => { const { doc } = labeled(label, z, 6); doc.edit('Draw', () => doc.addBond([...doc.atoms.keys()][0], doc.addAtom(-20, 0, 6).id, 1)); return smiles(doc); };
    expect([await between('HCN', 6), await between('C4H8NH', 6)]).toEqual(['CC=NC', 'CCCCCNC']);
  });
});

describe('an acetate written O2CMe inside a label', () => {
  it('is the acetate OAc is', async () => {
    for (const [label, same, z] of [['PhI(O2CMe)2', 'PhI(OAc)2', 53], ['B(O2CMe)3', 'B(OAc)3', 5], ['Si(O2CCH3)4', 'Si(OAc)4', 14], ['Bu3SnO2CMe', 'Bu3SnOAc', 50], ['NH4O2CMe', 'NH4OAc', 7], ['PhI(O2CCF3)2', 'PhI(OCOCF3)2', 53]] as const) {
      expect(await read(label, z), label).toBe(await read(same, z));
      expect(warnings(labeled(label, z).doc), label).toEqual([]);
    }
  });
  it('but a tertiary alkylperoxide is one', async () => {
    // no source needed: four 2-phenylpropan-2-ylperoxides on tin, Sn–O–O–C
    expect((await read('Sn(O2CPhMe2)4', 50)).match(/O\[O\]|\[O\]O/g)).toHaveLength(4);
  });
});

describe('an acid written with its D or a dash', () => {
  it('is that acid', async () => {
    // no source needed: benzoic acid with its hydrogen a tritium, one C=O and no O–O
    expect(await read('TO2CPh', 8)).toBe('[3H]OC(=O)c1ccccc1');
    // benzoic acid, PubChem CID 243, and its O-deuterated form
    for (const label of ['DO2CPh', 'DOOCPh']) expect(await read(label, 6), label).toBe('[2H]OC(=O)c1ccccc1');
    expect(await read('HO2C-Ph', 6)).toBe('O=C(O)c1ccccc1');
  });
});

describe('an acid, ester, amide or aldehyde written from its other end on a metal', () => {
  it('is joined by its C=O oxygen', async () => {
    // no source needed: the oxygen with the double bond has the pair, and the ligand its hydrogens
    for (const [label, want] of [['HO2CMe', 'CC(O)=[O]->[Pt]'], ['H2NOCMe', 'CC(N)=[O]->[Pt]'], ['MeO2CMe', 'COC(C)=[O]->[Pt]'], ['OHCPh', '[Pt]<-[O]=Cc1ccccc1']] as const) {
      expect(await read(label, 6, 78), label).toBe(want);
      expect(lx(label, 6), label).toEqual([1, 0]);
    }
  });
  it('but not where its last carbon has the bond', () => {
    // no source needed: the CH2 of HO2CCH2 has two hydrogens written and one bond to make
    const { doc } = labeled('HO2CCH2', 6, 78);
    expect(metalEnds(doc, [...doc.atoms.keys()][0]).size).toBe(0);
  });
});

describe('the tooltip of OHCH', () => {
  // formaldehyde, PubChem CID 712
  it('is formaldehyde', () => expect(labelTip('OHCH', [])?.formula).toBe('CH2O'));
});

describe('the charge of a complex with acetates', () => {
  it('is raised however they are written', () => {
    // no source needed: two halides and two carboxylates on palladium(II) leave 2−
    for (const acid of ['AcO', 'CH3CO2', 'CH3COO', 'CF3CO2', 'HCO2', 'O2CH', 'OAc', 'TFA']) { const t = `[PdCl2(${acid})2]2-`; expect(bracketCharge(t, t.length - 1), acid).toBe(1); }
    expect([...sureCharges('[PdCl2(TFA)2]2-')]).toEqual([13, 14]);
  });
  it('but the count of a dimer is not', () => {
    for (const f of ['[PdCl2(HOAc)]2', '[PdCl2(HOAc)2]2', '[PdCl2(EtOAc)2]2', '[Pd(OAc)2]2']) expect(dimerUnit(f), f).toBe(true);
    expect([...sureCharges('TS23-')]).toEqual([]);
  });
  it('but a methyl ester of a ligand is none', () => {
    // no source needed: a cyclometalated benzoate ester with one chloride is half of a dimer, as with CO2Me
    for (const t of ['[PdCl(C6H4CO2CH3)]2-', '[PdCl(C6H4CO2Me)]2-']) expect([dimerUnit(t), bracketCharge(t, t.length - 1)], t).toEqual([true, 0]);
  });
});
