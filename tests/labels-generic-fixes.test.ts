// @vitest-environment jsdom
//
// Three label and formula fixes:
// #351: a contracted label typed over (OMe in place of the group) stands for what it now says,
//       not the group it was contracted from; Delete on a carbon with a radical takes the radical.
// #366: Ar and Het (abbreviations for any aryl and heteroaryl group) are generic labels, as R is.
// #373: a ring written as SMILES (C1NO1, oxaziridine) is not read as a molecular formula.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { labelSmiles } from '../src/chem/expand';
import { isGenericLabel } from '../src/chem/labels';
import { rGroupsOf } from '../src/chem/rgroup';
import { parseFormula } from '../src/sheet/formula';
import { cellName } from '../src/sheet/refs';
import { evaluate, type EvalHost } from '../src/sheet/evaluate';
import { CellError, type Value } from '../src/sheet/values';
import type { MolProps } from '../src/sheet/properties';
import { readsAsFormula } from '../src/sheet/isotopes';

window.requestAnimationFrame = () => 0;

function editorFor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}

/** Propylbenzene's propyl as a chain on one ring carbon: ring carbon, then C1–C2–C3. */
function propylChain(): { doc: Doc; c1: number; rest: number[] } {
  const doc = new Doc();
  let c1 = 0;
  const rest: number[] = [];
  doc.edit('Build', () => {
    const ring = doc.addAtom(0, 0);
    const a = doc.addAtom(30, 0), b = doc.addAtom(60, 0), c = doc.addAtom(90, 0);
    doc.addBond(ring.id, a.id);
    doc.addBond(a.id, b.id);
    doc.addBond(b.id, c.id);
    c1 = a.id;
    rest.push(b.id, c.id);
  });
  return { doc, c1, rest };
}

describe('#351: a contracted label that is typed over', () => {
  it('stands for the new label, not the group it was contracted from', () => {
    const { doc, c1, rest } = propylChain();
    const ed = editorFor(doc);
    ed.sel.atoms = new Set([c1, ...rest]);
    expect(ed.contractLabel('Grp351')).toBeNull();
    // the propyl group, written from the atom where it joins (n-propyl, CCC)
    expect(labelSmiles(doc.atoms.get(c1)!, 1)).toBe('CCC');
    doc.edit('Label', () => ed.applyLabel(c1, 'OMe'));
    const a = doc.atoms.get(c1)!;
    expect(a.label).toBe('OMe');
    expect(a.group).toBeUndefined();
    // methoxy, O–CH3, from the oxygen where it joins
    expect(labelSmiles(a, 1)).toBe('OC');
    // one Undo brings the contracted label back with its group
    doc.undo();
    expect(doc.atoms.get(c1)!.label).toBe('Grp351');
    expect(labelSmiles(doc.atoms.get(c1)!, 1)).toBe('CCC');
  });

  it('a label changed any other way (Text tool, Properties pane) drops the group too', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0);
      const g = doc.addAtom(30, 0, 6, { label: 'Grp351b', group: 'CCC' });
      doc.addBond(r.id, g.id);
      id = g.id;
    });
    doc.edit('Label', () => doc.updateAtom(id, { label: 'OMe' }));
    expect(doc.atoms.get(id)!.group).toBeUndefined();
    expect(labelSmiles(doc.atoms.get(id)!, 1)).toBe('OC');
    // (a change that keeps the label keeps the group)
    doc.edit('Color', () => doc.updateAtom(id, { label: 'OMe', group: 'CCC' }));
    doc.edit('Color', () => doc.updateAtom(id, { color: '#ff0000' }));
    expect(doc.atoms.get(id)!.group).toBe('CCC');
  });

  it('Delete on a contracted label clears it to carbon, without its group', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0);
      const g = doc.addAtom(30, 0, 6, { label: 'Grp351c', group: 'CCC' });
      doc.addBond(r.id, g.id);
      id = g.id;
    });
    const ed = editorFor(doc);
    ed.atomKey(id, 'clear');
    const a = doc.atoms.get(id)!;
    expect(a.label).toBeNull();
    expect(a.group).toBeUndefined();
  });

  it('Delete on a carbon radical takes the radical off, and leaves the atom', () => {
    // the methyl radical's carbon on an ethyl: CH3–CH2•
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0);
      const c = doc.addAtom(30, 0, 6, { radical: 'doublet' });
      doc.addBond(r.id, c.id);
      id = c.id;
    });
    const ed = editorFor(doc);
    ed.atomKey(id, 'clear');
    expect(doc.atoms.has(id)).toBe(true);
    expect(doc.atoms.get(id)!.radical).toBeUndefined();
    doc.undo();
    expect(doc.atoms.get(id)!.radical).toBe('doublet');
  });
});

describe('#366: Ar and Het are generic labels', () => {
  it('isGenericLabel says so for Ar and Het, as for R and Ar1', () => {
    for (const l of ['Ar', 'Het', 'R', 'Ar1', 'X']) expect(isGenericLabel(l)).toBe(true);
    for (const l of ['Ph', 'OMe', 'Me']) expect(isGenericLabel(l)).toBe(false);
  });

  it('an Ar or Het on a benzene ring is an R group (R-Group Table, Expand Generic Structure)', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Build', () => {
      const ring: number[] = [];
      for (let k = 0; k < 6; k++) ring.push(doc.addAtom(30 * Math.cos(k * Math.PI / 3), 30 * Math.sin(k * Math.PI / 3)).id);
      for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], k % 2 ? 1 : 2);
      const ar = doc.addAtom(60, 0, 6, { label: 'Ar' });
      const het = doc.addAtom(-60, 0, 6, { label: 'Het' });
      doc.addBond(ring[0], ar.id);
      doc.addBond(ring[3], het.id);
      ids.push(...ring, ar.id, het.id);
    });
    expect(rGroupsOf(doc, ids).map((g) => g.label)).toEqual(['Ar', 'Het']);
  });
});

describe('#373: a ring SMILES is not a formula', () => {
  // oxaziridine, C1NO1: CH3NO, the formula formamide has (PubChem CID 713, monoisotopic mass
  // 45.021464 Da). [M+H]+ adds a proton, 1.007276 Da (CODATA): 46.028740.
  const oxaziridine: MolProps = {
    formula: 'CH3NO', mw: 45.041, exact: 45.021464, charge: 0, smiles: 'C1NO1',
    inchikey: '', clogp: 0, tpsa: 0, hbd: 1, hba: 2, rotb: 0,
  };
  const mols: Record<string, MolProps> = { C1NO1: oxaziridine };
  function host(cells: Record<string, Value>, drawn: Set<string>): EvalHost {
    const at = (row: number, col: number) => cells[cellName(row, col)] ?? null;
    return {
      value: (_s, row, col) => at(row, col),
      block: () => [[null]],
      hasSheet: () => true,
      hasStructure: (_s, row, col) => drawn.has(cellName(row, col)),
      molecule: (src) => {
        const key = 'smiles' in src ? src.smiles : String(at(src.row, src.col) ?? '');
        if (!key) return null;
        return mols[key] ?? new CellError('#VALUE!', 'unreadable');
      },
    } as EvalHost;
  }
  const calc = (f: string, cells: Record<string, Value>, drawn = new Set<string>()) => {
    const v = evaluate(parseFormula(f), host(cells, drawn));
    return v instanceof CellError ? v.code : v;
  };

  it('readsAsFormula leaves C1NO1 and other small rings as SMILES, and still reads formulas', () => {
    for (const s of ['C1NO1', 'C1OS1', 'C1NOS1']) expect(readsAsFormula(s)).toBe(false);
    // formulas: ethanol C2H6O, methane CH4, carbon dioxide CO2, cyanogen C2N2, dinitrogen tetroxide N2O4
    for (const f of ['C2H6O', 'CH4', 'CO2', 'C2N2', 'N2O4', 'C10H12N2O', 'CH2Cl2', '[13C]H4']) expect(readsAsFormula(f)).toBe(true);
  });

  it('ISOMZ of a structure cell holding oxaziridine gives its own mass, not CNO\'s', () => {
    expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: 'C1NO1' }, new Set(['B2']))).toBeCloseTo(46.0287, 3);
  });

  it('ISOMZ of C1NO1 typed as text reads it as SMILES too', () => {
    expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: 'C1NO1' })).toBeCloseTo(46.0287, 3);
    expect(calc('=ISOMZ("C1NO1","[M+H]+",0)', {})).toBeCloseTo(46.0287, 3);
  });

  it('a typed formula still works: ethanol C2H6O', () => {
    // C2H7O+: 2 × 12 + 7 × 1.00782503 + 15.99491462 − 0.00054858 (electron) = 47.049141 (NIST atomic masses)
    expect(calc('=ISOMZ(B3,"[M+H]+",0)', { B3: 'C2H6O' })).toBeCloseTo(47.0491, 3);
  });
});
