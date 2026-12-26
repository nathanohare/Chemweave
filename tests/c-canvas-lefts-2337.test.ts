// @vitest-environment jsdom
//
// Coordinators #2337: mass numbers on labels, charges over arrows, Expand Label for a CH between two bonds, groups joined
// by a bond, lane names and quotes in a pasted table. Every drawing is built here.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { textRuns } from '../src/chem/arrow-text';
import { expandInPlace, expandSmiles, inPlaceSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { newDiagram } from '../src/design/diagrams';
import { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { askDiagram } from '../src/ui/diagram-dialog';
import { splitPasteLine } from '../src/ui/energy-dialog';

HTMLCanvasElement.prototype.getContext = (() => null) as never;
window.requestAnimationFrame = () => 0;
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement): void { this.open = true; };
interface Mol { get_smiles(): string; get_molblock(): string; delete(): void }
let RDKit: { get_mol(s: string): Mol | null };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canonical = (text: string): string | null => { const m = RDKit.get_mol(text), s = m?.get_smiles() ?? null; m?.delete(); return s; };
const smilesOf = (doc: Doc): string | null => canonical(toMolfile(doc, [...doc.atoms.keys()]).molblock);

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, over);
  return new Editor(doc, new Renderer(scene, over), host);
}
/** A methyl with a bond to an atom labeled `text`, as pasted into its label box. */
function onMethyl(text: string): { doc: Doc; ed: Editor; id: number } {
  const doc = new Doc(), ed = editorOf(doc);
  let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(14.4, 0, 6).id; doc.addBond(doc.addAtom(0, 0, 6).id, id, 1); });
  if (text) doc.edit('Label', () => ed.applyLabel(id, text));
  return { doc, ed, id };
}

describe('labels with a mass number', () => {
  it('is read before a group and before the atom the label ends in', () => {
    // (the mass number is a left superscript of its own atom's symbol: IUPAC Red Book 2005, IR-3.2)
    expect(smilesOf(onMethyl('¹³CF₃').doc)).toBe(canonical('C[13C](F)(F)F'));
    expect(smilesOf(onMethyl('¹³CO₂Me').doc)).toBe(canonical('C[13C](=O)OC'));
    expect(smilesOf(onMethyl('¹⁸OMe').doc)).toBe(canonical('C[18O]C'));
    expect(smilesOf(onMethyl('¹⁵NO₂').doc)).toBe(canonical('C[15N+](=O)[O-]'));
    expect(smilesOf(onMethyl('H₃¹³C').doc)).toBe(canonical('C[13CH3]'));
    expect(smilesOf(onMethyl('¹³CH₂CH₃').doc)).toBe(canonical('C[13CH2]C'));
    // (a number before a group's name is no mass number, and H2 on an O with a mass number is a whole water)
    // (nor is it read where the label joins by another atom, or where it would stand for several)
    for (const text of ['¹⁰Et', '¹³Ph', 'H₂¹⁸O', '¹³CH₃CO', '¹³CH₃CH₂', '¹³CF₃C(O)', '¹³C₆H₅', '¹³C₂H₅', '²OMe', '¹⁴¹Pr³⁺', '¹⁴¹Pr⁺', '¹⁴¹PrH', '¹⁸O₂⁻', '¹⁵N₃⁻', '⁵⁷Fe₂³⁺', '¹³CH₃²⁻', '¹⁸O2⁻', '¹⁵N3-', '¹⁵N2+', '¹²⁷I3-', '¹³CH32-', '¹³CH5']) { const { doc, id } = onMethyl(text); expect(doc.atoms.get(id)).toMatchObject({ isotope: 0, label: text }); }
  });

  it('is read before a hydrogen count and a charge, and takes the place of a contracted group’s own', () => {
    // (aqua and ammonio cations: IUPAC Red Book 2005, IR-3.2 for the mass number, IR-5.4 for the charge)
    const water = onMethyl('¹⁸OH2+');
    expect(water.doc.atoms.get(water.id)).toMatchObject({ isotope: 18, label: 'OH2+' });
    expect(smilesOf(onMethyl('¹⁸OH2+').doc)).toBe(canonical('C[18OH2+]'));
    expect(smilesOf(onMethyl('¹⁵NH3+').doc)).toBe(canonical('C[15NH3+]'));
    const { doc, ed, id } = onMethyl('');
    doc.edit('Contract', () => { doc.updateAtom(id, { label: 'OMe', z: 8, group: '[18O]C' }); });
    doc.edit('Label', () => { ed.applyLabel(id, '¹⁷OMe'); });
    // (no source needed: the same formula in both, C2H6O)
    expect(smilesOf(doc)).toBe(canonical('C[17O]C'));
  });

  it('is read on an ion whose raised charge would mean something else on the line', () => {
    for (const [text, z, mass, charge] of [['¹⁵N³⁻', 7, 15, -3], ['⁵⁷Fe³⁺', 26, 57, 3], ['N²⁻', 7, 0, -2]] as const) {
      const doc = new Doc(), ed = editorOf(doc);
      let id = 0;
      doc.edit('Label', () => { id = doc.addAtom(0, 0, 6).id; ed.applyLabel(id, text); });
      const block = toMolfile(doc, [id]).molblock;
      expect(doc.atoms.get(id), text).toMatchObject({ z, isotope: mass });
      expect(Number(/M {2}CHG +1 +1 +(-?\d+)/.exec(block)?.[1]), text).toBe(charge);
    }
  });

  it('keeps the italics and other looks of its letters on the same letters', () => {
    const { doc, ed, id } = onMethyl('');
    const type = (ed as unknown as { applyTypedLabel(id: number, text: string, marks?: string): void });
    doc.edit('Label', () => { type.applyTypedLabel(id, '¹³CF₃', '../..'); });
    expect(doc.atoms.get(id)).toMatchObject({ isotope: 13, label: 'CF3', labelMarks: '/..' });
    doc.edit('Label', () => { type.applyTypedLabel(id, '⁰¹³CF₃', '.../..'); });
    expect(doc.atoms.get(id)!.labelMarks).toBe('/..');
  });

  it('is read by the Text tool at the end of a bond', () => {
    const { doc, ed, id } = onMethyl('');
    const made = (text: string): boolean => {
      let c = 0;
      doc.edit('Caption', () => { c = doc.addCaption({ x: 14.4, y: 0, runs: [{ text }], justify: 'left' }).id; });
      const done = (ed as unknown as { labelFromText(c: number, t: string, at: { x: number; y: number }): boolean }).labelFromText(c, text, { x: 14.4, y: 0 });
      if (!done) doc.undo();
      return done;
    };
    for (const text of ['²OMe', '¹H', '¹O₂']) expect(made(text), text).toBe(false);
    expect(made('¹³CH₃')).toBe(true);
    expect(doc.captions.size).toBe(0);
    expect(doc.atoms.get(id)!.isotope).toBe(13);
  });
});

/** An arrow's text with its raised characters in ^{} and its lowered ones in _{}. */
const over = (text: string): string => textRuns(text).map((r) => (r.sup ? `^{${r.text}}` : r.sub ? `_{${r.text}}` : r.text)).join('');

describe('charges over an arrow', () => {
  it('is raised before a hyphen and a word, a bracket or another plus', () => {
    expect(over('Cu2+-catalyzed')).toBe('Cu^{2+}-catalyzed');
    expect(over('Ag+-mediated')).toBe('Ag^{+}-mediated');
    expect(over('[Cu2+]')).toBe('[Cu^{2+}]');
    expect(over('Fe2++H2O2')).toBe('Fe^{2+}+H_{2}O_{2}');
    expect(over('N2+-purged')).toBe('N2+-purged');
  });

  it('is raised on Si4+ and Sb5+', () => {
    // (their usual oxidation states: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 9 and 13)
    expect(over('Si4+')).toBe('Si^{4+}');
    expect(over('Sb5+')).toBe('Sb^{5+}');
    // (compound numbers before the next reagent, and a metal with a charge of one)
    for (const text of ['S4+ NaH', 'B3+ MeI', 'Li2+']) expect(over(text)).toBe(text);
  });
});

describe('Expand Label between two bonds', () => {
  it('draws out a CH with a group on it', () => {
    // (no source needed: the label's own groups written out, between the two methyl carbons drawn)
    for (const [text, want] of [['CHOH', 'CC(C)O'], ['CH(OMe)', 'CC(C)OC'], ['CHMe', 'CC(C)C'], ['CHF', 'CC(C)F'], ['CHPh', 'CC(C)c1ccccc1']]) {
      const { doc, id } = onMethyl(text);
      doc.edit('Draw', () => { doc.updateAtom(id, { label: text, z: 6 }); doc.addBond(id, doc.addAtom(28.8, 0, 6).id, 1); });
      const smiles = inPlaceSmiles(doc, doc.atoms.get(id)!);
      expect(smiles, text).not.toBeNull();
      const m = RDKit.get_mol(expandSmiles(doc, id, smiles!))!, block = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
      expect(doc.atoms.get(id)!.label, text).toBeNull();
      expect(smilesOf(doc), text).toBe(canonical(want));
    }
    // (nor where its mass number would be lost, or a group on it can't be read)
    for (const [text, more] of [['CHOH', { z: 8, isotope: 18 }], ['CHOMeCH2', {}]] as const) {
      const { doc, id } = onMethyl('');
      doc.edit('Draw', () => { doc.updateAtom(id, { label: text, z: 6, ...more }); doc.addBond(id, doc.addAtom(28.8, 0, 6).id, 1); });
      expect(inPlaceSmiles(doc, doc.atoms.get(id)!), text).toBeNull();
    }
    // (a CH2 has no room for the second bond)
    const { doc, id } = onMethyl('');
    doc.edit('Draw', () => { doc.updateAtom(id, { label: 'CH2OMe', z: 6 }); doc.addBond(id, doc.addAtom(28.8, 0, 6).id, 1); });
    expect(inPlaceSmiles(doc, doc.atoms.get(id)!)).toBeNull();
  });
});

describe('Expand Label at a stereocenter', () => {
  it('keeps R and S, whichever way the bonds go', () => {
    // (no source needed: the same drawing before and after, read by the same reader)
    const turns = [[87, 135], [274, 216], [333, 280], [40, 160], [0, 90, 200], [10, 80, 150], [70, 190, 310], [15, 100, 260]];
    for (const text of ['CHOH', 'CHF', 'COH', 'CF']) for (const ways of turns) for (const display of ['wedge', 'hash'] as const) for (const turn of [0, 45, 170]) {
      if (ways.length !== (text.startsWith('CH') ? 2 : 3)) continue;
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        id = doc.addAtom(0, 0, 6, { label: text }).id;
        ways.forEach((w, i) => {
          const t = ((w + turn) * Math.PI) / 180, near = doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 6).id;
          doc.addBond(id, near, 1, i ? 'solid' : display);
          doc.addBond(near, doc.addAtom(28.8 * Math.cos(t), 28.8 * Math.sin(t), [7, 17, 16][i]).id, 1);
        });
      });
      const before = smilesOf(doc), name = `${text} ${ways.join('/')} ${display} ${turn}`;
      expect(before, name).toContain('@');
      const m = RDKit.get_mol(expandSmiles(doc, id, inPlaceSmiles(doc, doc.atoms.get(id)!)!))!, block = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
      expect(doc.atoms.get(id)!.label, name).toBeNull();
      expect(smilesOf(doc), name).toBe(before);
    }
  });
  it('has none in a drawing or a file where its two bonds are in a straight line, which leaves its group no side', () => {
    for (const text of ['CHOH', 'CHMe']) for (const turn of [0, 45, 59, 60, 61, 90, 170, 240]) for (const display of ['wedge', 'hash'] as const) {
      const doc = new Doc(), t = (turn * Math.PI) / 180;
      let id = 0, bond = 0;
      doc.edit('Draw', () => {
        id = doc.addAtom(0, 0, 6, { label: text, enhStereo: 'abs' } as never).id;
        bond = doc.addBond(id, doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 7).id, 1, display)!.id;
        doc.addBond(id, doc.addAtom(-14.4 * Math.cos(t), -14.4 * Math.sin(t), 8).id, 1);
      });
      const before = smilesOf(doc)!, name = `${text} ${turn} ${display}`;
      expect(before, name).not.toContain('@');
      const m = RDKit.get_mol(expandSmiles(doc, id, inPlaceSmiles(doc, doc.atoms.get(id)!)!))!, block = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
      expect(smilesOf(doc), name).toBe(before);
      expect([doc.bonds.get(bond)!.display, doc.atoms.get(id)!.enhStereo], name).toEqual(['solid', undefined]);
    }
  });
  it('leaves the wedges of a metal as they are drawn', () => {
    const doc = new Doc(), bonds: number[] = [];
    let id = 0;
    doc.edit('Draw', () => {
      id = doc.addAtom(0, 0, 27, { label: 'CoCl' }).id;
      [70, 190, 310].forEach((w, i) => { const t = (w * Math.PI) / 180; bonds.push(doc.addBond(id, doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 7).id, 1, (['wedge', 'hash', 'solid'] as const)[i])!.id); });
    });
    const m = RDKit.get_mol(expandSmiles(doc, id, inPlaceSmiles(doc, doc.atoms.get(id)!)!))!, block = m.get_molblock();
    m.delete();
    doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
    expect(doc.atoms.get(id)!.label).toBeNull();
    expect(bonds.map((b) => doc.bonds.get(b)!.display)).toEqual(['wedge', 'hash', 'solid']);
  });
  it('is so where several wedges say the same, and makes none up where they contradict each other', () => {
    for (const [ways, marks, stereo] of [[[70, 190, 310], ['wedge', 'wedge', 'solid'], true], [[0, 90, 200], ['hash', 'solid', 'hash'], null], [[70, 190, 310], ['wedge', 'hash', 'solid'], false], [[0, 90, 200], ['wedge', 'hash', 'solid'], null], [[0, 90, 180], ['wedge', 'wedge', 'solid'], null], [[10, 80, 190], ['wedge', 'solid', 'wedge'], null]] as const) {
      const doc = new Doc();
      let id = 0;
      doc.edit('Draw', () => {
        id = doc.addAtom(0, 0, 6, { label: 'COH' }).id;
        ways.forEach((w, i) => {
          const t = (w * Math.PI) / 180, near = doc.addAtom(14.4 * Math.cos(t), 14.4 * Math.sin(t), 6).id;
          doc.addBond(id, near, 1, marks[i]);
          doc.addBond(near, doc.addAtom(28.8 * Math.cos(t), 28.8 * Math.sin(t), [7, 17, 16][i]).id, 1);
        });
      });
      const before = smilesOf(doc)!, name = `${ways.join('/')} ${marks.join()}`;
      if (stereo !== null) expect(before.includes('@'), name).toBe(stereo);
      const m = RDKit.get_mol(expandSmiles(doc, id, inPlaceSmiles(doc, doc.atoms.get(id)!)!))!, block = m.get_molblock();
      m.delete();
      doc.edit('Expand Label', () => { expandInPlace(doc, id, block); });
      expect(smilesOf(doc), name).toBe(before);
    }
  });
});

describe('two groups', () => {
  it('are made one by a bond to atoms of no group between them', () => {
    const doc = new Doc();
    editorOf(doc);
    let from = 0, middle = 0;
    doc.edit('Draw', () => {
      from = doc.addAtom(0, 0, 6, { grp: 1 }).id;
      middle = doc.addAtom(28, 0, 6).id;
      const branch = doc.addAtom(28, 14, 6).id;
      doc.addBond(middle, branch, 1);
      doc.addBond(branch, doc.addAtom(28, 28, 6).id, 1);
      doc.addBond(middle, doc.addAtom(42, 0, 6, { grp: 2, grpName: 'Product' }).id, 1);
      doc.addCaption({ x: 60, y: 0, runs: [{ text: 'a' }], justify: 'left', grp: 2, grpName: 'Product' });
      doc.addCaption({ x: 0, y: 30, runs: [{ text: 'b' }], justify: 'left', grp: 1 });
    });
    doc.edit('Bond', () => { doc.addBond(from, middle, 1); });
    expect(new Set([...doc.atoms.values(), ...doc.captions.values()].map((x) => `${x.grp} ${x.grpName}`))).toEqual(new Set(['2 Product']));
    doc.undo();
    expect(doc.atoms.get(from)!.grp).toBe(1);
  });
  it('are found through atoms of no group past another one, and from two such atoms bonded', () => {
    for (const [a, z] of [[0, 1], [2, 3]]) {
      const doc = new Doc();
      editorOf(doc);
      const ids: number[] = [];
      doc.edit('Draw', () => {
        // (a group, one with a name, two atoms of none and a third group in a row; and an atom of none on the first)
        for (const more of [{ grp: 1 }, {}, {}, {}, { grp: 3 }, { grp: 2, grpName: 'Product' }]) ids.push(doc.addAtom(20 * ids.length, 0, 6, more).id);
        doc.addBond(ids[1], ids[5], 1);
        doc.addBond(ids[1], ids[2], 1);
        doc.addBond(ids[3], ids[4], 1);
        if (a) doc.addBond(ids[0], ids[3], 1); else doc.addBond(ids[2], ids[3], 1);
      });
      doc.edit('Bond', () => { doc.addBond(ids[a], ids[z], 1); });
      expect([...doc.atoms.values()].map((x) => x.grpName), `${a}`).toEqual(Array(6).fill('Product'));
    }
  });
});

describe('a lane typed in the Diagram window', () => {
  it('says so when a colon or letters past the 40th are left out', () => {
    void askDiagram(newDiagram('swimlane', 'Student: Weigh reagent'), { preview: () => undefined, scale: 1 } as never);
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const box = dlg.querySelector<HTMLInputElement>('.dg-lane-chip')!, note = dlg.querySelector<HTMLElement>('.dg-struct-note')!;
    const type = (text: string) => { box.value = text; box.dispatchEvent(new Event('input')); };
    type('Synthesis: day 1');
    expect(box.value).toBe('Synthesis day 1');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toMatch(/colon/);
    type('Synthesis');
    expect(note.hidden).toBe(true);
    type(`${'x'.repeat(20)}    ${'y'.repeat(18)}`);
    expect(note.hidden).toBe(true);
    type('x'.repeat(45));
    expect(box.value).toBe('x'.repeat(40));
    expect(note.hidden).toBe(false);
  });
});

describe('a table pasted into the Energy Diagram window', () => {
  it('keeps an earlier quoted name whole beside a quote that isn’t closed, and reads the quotes of tab-separated cells', () => {
    expect(splitPasteLine('"TS; anti";12,5;"b')).toEqual(['TS; anti', '12,5', '"b']);
    expect(splitPasteLine('"1,2-diol",0.0,"b,5')).toEqual(['1,2-diol', '0.0', '"b', '5']);
    // (as a spreadsheet copies a cell with a quote in it: RFC 4180, section 2, rule 7)
    expect(splitPasteLine('"the ""early"" TS"\t12.5')).toEqual(['the "early" TS', '12.5']);
    expect(splitPasteLine('2"\t3"')).toEqual(['2"', '3"']);
  });
});
