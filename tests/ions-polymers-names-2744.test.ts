// @vitest-environment jsdom
//
// An ion typed over an ion (coordinators #2744), what is attached to a polymer (#2737) and a custom abbreviation inside a longer label (#2738).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_ANALYSIS } from '../src/chem/analysis-prefs';
import { labelSmiles } from '../src/chem/expand';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { applyCharge, Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { descriptorRuns, tiedDescriptorRuns } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const chargeIn = (doc: Doc, id: number): number => Number(/M {2}CHG +1 +\d+ +(-?\d+)/.exec(toMolfile(doc, [id]).molblock)?.[1] ?? 0);

describe('an ion typed over an ion', () => {
  /** The charge written after `text` is typed over an atom of element `z` and charge `charge`. */
  const over = (z: number, charge: number, text: string, sign?: boolean): number => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    const doc = new Doc(), ed = new Editor(doc, new Renderer(scene, overlay), host), id = doc.edit('Draw', () => doc.addAtom(0, 0, z, { charge }).id);
    if (sign) doc.edit('Charge', () => applyCharge(doc, id, charge, true, () => ({ x: 6, y: -6 })));
    doc.edit('Label', () => { ed.applyLabel(id, text); });
    if (sign) expect([...doc.shapes.values()].map((s) => s.symbol)).toEqual(text === '⁴⁰Ar⁺' ? ['CirclePlus'] : []);
    return chargeIn(doc, id);
  };
  it('has the charge typed, and not the old one too', () => {
    expect(over(7, -3, 'O-')).toBe(-1);
    expect(over(26, 3, 'Fe2+')).toBe(2);
    expect(over(26, 3, 'Na+')).toBe(1);
    expect(over(8, -1, 'NMe3+')).toBe(1);
    expect(over(26, 3, '⁴⁰Ca²⁺')).toBe(2);
    // (a circled sign of the old charge goes, or takes the new one)
    expect(over(8, -1, 'NMe3+', true)).toBe(1);
    expect(over(8, -1, '⁴⁰Ar⁺', true)).toBe(1);
  });
  it('keeps the atom’s charge where none is typed, and one typed again once', () => {
    expect(over(7, 1, 'NMe3')).toBe(1);
    expect(over(7, 1, 'NMe3+')).toBe(1);
    expect(over(8, -1, 'S-')).toBe(-1);
    // (nor does the last charge of a salt take it off)
    for (const [z, charge, text] of [[8, -1, 'O-Na+'], [8, -1, 'CO2-Na+'], [7, 1, 'NMe3+Cl-']] as const) expect(over(z, charge, text), text).toBe(charge);
  });
});

describe('what is attached to a polymer', () => {
  // (the formula as the Analysis panel gives it, and the masses of one unit with its ends, butane's: PubChem CID 7843)
  const polymer = { formula: 'C2H6(C2H4)n', exact: 58.0783, mw: 58.12, charge: 0, polymer: true } as unknown as FragmentResult;
  const text = (runs: { text: string }[]) => runs.map((x) => x.text).join('');
  it('is its formula with the unit in brackets, and no mass of one unit', () => {
    expect(text(descriptorRuns(polymer, ['formula', 'mw', 'exact', 'mz', 'ea'], '', DEFAULT_ANALYSIS))).toMatch(/C2H6\(C2H4\)n$/);
    expect(text(descriptorRuns(polymer, ['mw'], '', DEFAULT_ANALYSIS))).toBe('');
    expect(text(tiedDescriptorRuns(polymer, ['mw'], '', DEFAULT_ANALYSIS))).toContain('C2H6(C2H4)n');
  });
});

describe('a custom abbreviation of a formyl on a metal inside a longer label', () => {
  afterEach(() => { for (const n of ['PdX', 'CoX', 'Iso', 'Fm']) removeNickname(n); });
  // (no source needed: the abbreviation's own SMILES, with what the label adds to its metal)
  it('keeps the hydrogen on its carbon, and a carbon monoxide beside it is one', () => {
    addNicknames({ PdX: '[Pd]C=O', CoX: '[Co]=C=O' });
    const read = (label: string) => { const doc = new Doc(), id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id); return labelSmiles(doc.atoms.get(id)!, 0); };
    expect(read('PdXCl')).toBe('[Pd](C=O)Cl');
    expect(read('ClPdX')).toBe('Cl[Pd]C=O');
    expect(read('(PdX)')).toBe('[Pd]C=O');
    expect(read('PdX(PPh3)2')).toMatch(/^\[Pd\]\(C=O\)\(<-\[P\]/);
    expect(read('[PdXCl2]-')).toBe('[Pd-](C=O)(Cl)Cl');
    // (on a drawn bond too, where the label's atoms are read in another order)
    const bonded = (label: string) => { const doc = new Doc(); doc.edit('Draw', () => { doc.addBond(doc.addAtom(-20, 0, 6).id, doc.addAtom(0, 0, 6, { label }).id); }); return toMolfile(doc, doc.atoms.keys()).molblock; };
    for (const label of ['PdX(PPh3)2', 'PdXCl2', 'Cl2PdX', 'PdX(OAc)', 'PdX(NH3)2', 'trans-PdX(PPh3)2']) expect(bonded(label), label).not.toContain('M  CHG');
    expect(read('PdX(CO)')).toBe('[Pd](C=O)<-[C-]#[O+]');
    // (one with no metal of its own is what it is on that metal: an isocyanide, a carbonyl)
    addNicknames({ Iso: '[C-]#[N+]C', Fm: 'C=O' });
    expect(read('Pd(Iso)2')).toBe('[Pd](<-[C-]#[N+]C)<-[C-]#[N+]C');
    expect(read('PdFm')).toContain('[C-]#[O+]');
    expect(read('CoXCl')).toBe('[Co](<-[C-]#[O+])Cl');
  });
});
