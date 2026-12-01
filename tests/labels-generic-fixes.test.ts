// @vitest-environment jsdom
//
// Three label and formula fixes:
// #351: a contracted label typed over (OMe in place of the group) stands for what it now says,
//       not the group it was contracted from; Delete on a carbon with a radical takes the radical.
// #366: Ar and Het (abbreviations for any aryl and heteroaryl group) are generic labels, as R is.
// #373: a ring written as SMILES (C1NO1, oxaziridine) is not read as a molecular formula.

import { beforeAll, describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { createRequire } from 'node:module';
import { labelSmiles, expandWithMolblock } from '../src/chem/expand';
import { restyleAlkyl } from '../src/text/alkyl-restyle';
import { toMolfile } from '../src/chem/molfile';
import { isGenericLabel } from '../src/chem/labels';
import { rGroupsOf } from '../src/chem/rgroup';
import { writeCdxml } from '../src/io/cdxml-write';
import { parseFormula } from '../src/sheet/formula';
import { cellName } from '../src/sheet/refs';
import { evaluate, type EvalHost } from '../src/sheet/evaluate';
import { CellError, type Value } from '../src/sheet/values';
import type { MolProps } from '../src/sheet/properties';
import { readsAsFormula } from '../src/sheet/isotopes';

window.requestAnimationFrame = () => 0;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const layout = (smi: string) => { const m = RDKit.get_mol(smi); m.set_new_coords(true); try { return m.get_molblock(); } finally { m.delete(); } };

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
    // one Undo brings the contracted label back with its group, and Redo takes it off again
    doc.undo();
    expect(doc.atoms.get(c1)!.label).toBe('Grp351');
    expect(labelSmiles(doc.atoms.get(c1)!, 1)).toBe('CCC');
    doc.redo();
    expect(doc.atoms.get(c1)!.label).toBe('OMe');
    expect(doc.atoms.get(c1)!.group).toBeUndefined();
  });

  it('Alkyl Group Style changes only the look: a contracted label keeps its group', () => {
    // a 2-phenoxypropan-2-yl group, written from the carbon where it joins
    const group = 'C(C)(C)Oc1ccccc1';
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0);
      const g = doc.addAtom(30, 0, 6, { label: 'iPr-Cat', group });
      doc.addBond(r.id, g.id);
      id = g.id;
    });
    const n = restyleAlkyl(doc, 'dash', true);
    expect(n.labels).toBe(1);
    expect(doc.atoms.get(id)!.label).not.toBe('iPr-Cat');
    expect(doc.atoms.get(id)!.group).toBe(group);
    expect(labelSmiles(doc.atoms.get(id)!, 1)).toBe(group);
  });

  it('Expand Label on a contracted label draws its group, and Undo and Redo take it back and forth in one step', () => {
    const doc = new Doc();
    let x = 0;
    doc.edit('Build', () => {
      const c = doc.addAtom(0, 0), g = doc.addAtom(doc.style.bondLength, 0, 6, { label: 'Grp351e', group: 'CCC' });
      doc.addBond(c.id, g.id);
      x = g.id;
    });
    const smi = labelSmiles(doc.atoms.get(x)!, 1)!;
    expect(smi).toBe('CCC');
    doc.edit('Expand Label', () => expandWithMolblock(doc, x, layout('*' + smi)));
    // butane: four carbons once the propyl group is drawn out on the first carbon
    const carbons = () => [...doc.atoms.values()].filter((a) => a.z === 6 && !a.label).length;
    expect(carbons()).toBe(4);
    expect([...doc.atoms.values()].some((a) => a.group)).toBe(false);
    doc.undo();
    expect(doc.atoms.get(x)!.group).toBe('CCC');
    expect(doc.atoms.size).toBe(2);
    doc.redo();
    expect(carbons()).toBe(4);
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

  it('Delete on a labeled atom takes its isotope too: [13C] becomes plain carbon', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => {
      const r = doc.addAtom(0, 0);
      const c = doc.addAtom(30, 0, 6, { isotope: 13 });
      doc.addBond(r.id, c.id);
      id = c.id;
    });
    const ed = editorFor(doc);
    ed.atomKey(id, 'clear');
    expect(doc.atoms.has(id)).toBe(true);
    expect(doc.atoms.get(id)!.isotope || 0).toBe(0);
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

describe('#366: R-Group Table and attachment points', () => {
  it('a plain attachment point is a wildcard atom with no label, unlike an R group', () => {
    const doc = new Doc();
    doc.edit('Build', () => {
      const c = doc.addAtom(0, 0), p = doc.addAtom(30, 0, 0, { attach: 'Unspecified', attachNum: 1 }), r = doc.addAtom(-30, 0, 6, { label: 'Ar' });
      doc.addBond(c.id, p.id);
      doc.addBond(c.id, r.id);
    });
    const ex = toMolfile(doc, doc.atoms.keys());
    expect(ex.generic.filter(([, l]) => l).map(([, l]) => l.split('/')[0])).toEqual(['Ar']);
    expect(ex.generic.some(([, l]) => !l)).toBe(true);
  });
});

describe('#366: Ar and Het in a ChemDraw file', () => {
  it('are written as generic nicknames, as ChemDraw writes them, not as a nickname with a fragment', () => {
    const doc = new Doc();
    doc.edit('Build', () => {
      const c1 = doc.addAtom(0, 0), ar = doc.addAtom(30, 0, 6, { label: 'Ar' });
      const c2 = doc.addAtom(0, 60), het = doc.addAtom(30, 60, 6, { label: 'Het' });
      doc.addBond(c1.id, ar.id);
      doc.addBond(c2.id, het.id);
    });
    const xml = new DOMParser().parseFromString(writeCdxml(doc), 'application/xml');
    const nodes = [...xml.querySelectorAll('n')];
    for (const label of ['Ar', 'Het']) {
      const n = nodes.find((x) => x.getAttribute('GenericNickname') === label);
      expect(n?.getAttribute('NodeType')).toBe('GenericNickname');
      expect(n?.querySelector('fragment')).toBeNull();
    }
  });
});

describe('#373: a ring SMILES is not a formula', () => {
  // oxaziridine, C1NO1: CH3NO (PubChem CID 15817734), the formula formamide has too (PubChem CID 713,
  // monoisotopic mass 45.021464 Da). [M+H]+ adds a proton, 1.007276 Da (CODATA): 46.028740.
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
    for (const s of ['C1NO1', 'C1OS1', 'C1NOS1', 'C2NO2', 'C12NO1S2', '[13C]1NO1', '[2H]C1NO1', '[2H]OC']) expect(readsAsFormula(s)).toBe(false);
    // formulas: ethanol C2H6O, methane CH4, carbon dioxide CO2, cyanogen C2N2, dinitrogen tetroxide N2O4
    for (const f of ['C2H6O', 'CH4', 'CO2', 'C2N2', 'N2O4', 'C10H12N2O', 'CH2Cl2', '[13C]H4', 'C[13C]H6O', '[2H]2O', '[13C]O2']) expect(readsAsFormula(f)).toBe(true);
  });

  it('ISOMZ of a structure cell holding oxaziridine gives its own mass, not CNO\'s', () => {
    expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: 'C1NO1' }, new Set(['B2']))).toBeCloseTo(46.0287, 3);
  });

  it('a structure cell is read as its structure even when its text would read as a formula', () => {
    // (a stand-in: a structure cell whose text reads as a formula, C2N2, holding oxaziridine; the
    // structure, not the text, gives the mass, so this checks the structure is asked for first)
    mols.C2N2 = oxaziridine;
    try {
      expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: 'C2N2' }, new Set(['B2']))).toBeCloseTo(46.0287, 3);
      // typed, not drawn, C2N2 is cyanogen's formula: C2N2H+ = 2 x 12 + 2 x 14.0030740 + 1.0072765 = 53.0134 (NIST atomic masses)
      expect(calc('=ISOMZ(B2,"[M+H]+",0)', { B2: 'C2N2' })).toBeCloseTo(53.0134, 3);
    } finally { delete mols.C2N2; }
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
