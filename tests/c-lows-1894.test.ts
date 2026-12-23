// @vitest-environment jsdom
// Mass numbers an older version left on a tin label's hydrogen, temperatures read as shifts, dr cells and typed ions in
// repeat brackets (coordinators issues 1882 and 1894). Every drawing and report is made here. Outside facts used:
// - 0 °C is 273.15 K: BIPM, The International System of Units, 9th ed., 2019, section 2.3.1.
// - Tin has an isotope of mass 119 (8.59 %), carbon and oxygen of 18 and 34 none and sulfur one: IUPAC, Isotopic
//   compositions of the elements 2009, Pure Appl. Chem. 2011, 83, 397.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { toMolfile } from '../src/chem/molfile';
import { parsePeakLists } from '../src/chem/nmr/check';
import { drawingMolfileToKeep, keptMolfileDoc, readMolfile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { sameDr } from '../src/si/ms-check';
import { rowFields } from '../src/si/ms-parse';
import { peaks } from '../src/si/nmr';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles() as string; } finally { m.delete(); } };
/** CH3 and an atom labeled `label` of element `z` with the mass number `isotope`. */
const labeled = (label: string, isotope: number, z = 1): Doc => {
  const doc = new Doc();
  doc.edit('d', () => { const c = doc.addAtom(0, 0, 6), s = doc.addAtom(20, 0, z, { label, isotope }); doc.addBond(c.id, s.id); });
  return doc;
};

describe('a mass number an older version left on the hydrogen of a label', () => {
  const typed = (text: string, was = 'H3Sn', isotope = 119, z = 1): Doc => {
    document.body.innerHTML = '';
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const doc = labeled(was, isotope, z), id = [...doc.atoms.keys()][1];
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    doc.edit('Label', () => ed.applyLabel(id, text));
    return doc;
  };
  // (no source needed: the 119 is the tin's as drawn, and stays on it)
  it('stays on the tin of another tin label typed over it', () => {
    for (const text of ['Me3Sn', 'SnMe3', 'Cl3Sn', 'SnH3']) expect(smiles(typed(text)), text).toContain('[119Sn');
  });
  it('goes where the new label does not join by that element', () => {
    for (const [text, was, mass] of [['CH2SnH3', 'H3Sn', 119], ['CH3', 'HOCH2', 18], ['OH', 'H2SO4', 34]] as const) {
      const doc = typed(text, was, mass);
      expect([...doc.atoms.values()][1].isotope, text).toBe(0);
      expect(smiles(doc), text).not.toMatch(/\[\d/);
    }
  });
  it('stays on the element it can only be, where the new label joins by it', () => {
    // (no source needed: as drawn)
    for (const [text, was, mass, want] of [['SO3H', 'H2SO4', 34, '34S'], ['OMe', 'HOCH2', 18, '18O'], ['H2NCH2', 'H2NCH2', 15, '15N'], ['HSnBu3', 'H3Sn', 119, '119Sn'], ['H2SnBr', 'H2SnBr', 119, '119Sn']] as const) expect(smiles(typed(text, was, mass)), text).toContain(`[${want}`);
  });
  it('stays on a tin drawn as tin with another tin label typed over it', () => {
    const doc = typed('Me3Sn', 'SnH3', 119, 50);
    // (no source needed: as drawn)
    expect(smiles(doc)).toContain('[119Sn');
  });
  it('comes back on the tin from a CDXML file', () => {
    // (no source needed: as drawn)
    for (const label of ['H3Sn', 'SnH3']) expect(smiles(readCdxml(writeCdxml(labeled(label, 119))).doc), label).toBe('[CH3][119SnH3]');
  });
});

describe('a temperature in both units before the shifts', () => {
  const both = (t: string) => [peaks(t).map((p) => p.shift), parsePeakLists(t)[0].peaks.map((p) => p.value)];
  it('is no shift with decimals in square brackets', () => {
    expect(both('1H NMR (400 MHz, CDCl3) δ 20.0 [293.15 K]: 7.26 (s, 1H)')).toEqual([[7.26], [7.26]]);
  });
  it('is no shift where the kelvin are rounded', () => {
    for (const t of ['20.5 (294 K)', '20.4 (294 K)', '24.7 (298 K)']) expect(both(`1H NMR (400 MHz, CDCl3) (δ ${t}): 7.26 (s, 1H)`), t).toEqual([[7.26], [7.26]]);
  });
  // no source needed: the shifts as written
  it('does not take a shift after others for one', () => {
    for (const [t, want] of [
      ['7.26 (s, 1H), 6.85 (280 K)', [7.26, 6.85]], ['7.26 (s, 1H); 6.85 (280 K)', [7.26, 6.85]], ['171.4 (C=O); 25.0 (298 K)', [171.4, 25]],
      ['171, 25.0 (298 K)', [171, 25]], ['171.4 and 25.0 (298 K)', [171.4, 25]], ['8.10 (d, J(H,P) = 8.0 Hz, 1H), 6.85 (280 K)', [8.1, 6.85]],
    ] as const) expect(both(`${want[0] > 100 ? '13C NMR (101' : '1H NMR (400'} MHz, CDCl3) (δ ${t})`), t).toEqual([want, want]);
    expect(peaks('31P NMR (162 MHz, CDCl3) (δ 25.6 (299 K))').map((p) => p.shift)).toEqual([25.6]);
  });
});

describe('a dr of three parts in a cell', () => {
  const dr = (t: string) => rowFields({ dr: t }).dr;
  it('ends before a year or a count after a colon', () => {
    for (const t of ['90:5:5 : 2024', '90:5:5 : 23 examples', '90:5:5 : 2 h']) expect(dr(t), t).toBe('90:5:5');
    for (const t of ['70:20:5 : 5', '70:20:5 : 5 by NMR']) expect(dr(t).replace(/\s/g, ''), t).toBe('70:20:5:5');
    expect(dr('90:5 : 5 dr').replace(/\s/g, '')).toBe('90:5:5');
    expect(sameDr('90:5:5 : 2024', '90:5:5')).toBe(true);
  });
  it('is read whole before a footnote letter set off by a space', () => {
    for (const t of ['90:5:5 d', '90:5:5 b,c', '90:5:5a']) expect(dr(t), t).toBe('90:5:5');
  });
});

describe('an ion typed in the brackets of many units', () => {
  /** CH3–[CH2CH2NH2⁺]–CH3 with brackets labeled `repeat` and `ion` typed in them, all one group. */
  const amine = (repeat: string, ion: string): Doc => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ids = [0, 14, 28, 42, 56].map((x, i) => doc.addAtom(x, 0, i === 3 ? 7 : 6, i === 3 ? { charge: 1 } : {}).id);
      ids.slice(1).forEach((b, i) => doc.addBond(ids[i], b));
      for (const id of ids) doc.updateAtom(id, { grp: 1 });
      doc.addCaption({ x: 26, y: 18, runs: [{ text: ion }, { text: '−', script: 'super' }], grp: 1 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 7, y1: 24, x2: 7, y2: -10 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 49, y1: -10, x2: 49, y2: 24, repeat } as never);
    });
    return doc;
  };
  const nitrogens = (mb: string) => readMolfile(mb, { keepSup: true })!.atoms.filter((a) => a.sym === 'N').length;
  // no source needed: one N in each unit
  it('is kept in every unit each time the structure is saved', () => {
    for (const [n, ion] of [[300, 'BF4'], [600, 'Cl']] as const) {
      const once = drawingMolfileToKeep(amine(String(n), ion)), back = keptMolfileDoc(once, new Doc().style)!;
      expect([nitrogens(once), nitrogens(drawingMolfileToKeep(back))], ion).toEqual([n, n]);
    }
  });
});
