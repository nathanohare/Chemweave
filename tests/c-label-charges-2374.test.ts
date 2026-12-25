// @vitest-environment jsdom

// Charges typed in other ways, deuterated rings and lone cations in labels, coordinators #2374. One describe for each
// line of changes/c-label-charges-2374.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

/** A label alone, or on a CH3. */
function typed(label: string, charge = 0, onMethyl = false) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, charge });
    if (onMethyl) doc.addBond(doc.addAtom(-14, 0, 6).id, a.id);
    return a.id;
  });
  return { doc, id };
}
const read = async (doc: Doc) => (await structures(doc) as unknown as { formula: string; smiles: string }[])[0];
const alone = async (label: string, charge = 0) => read(typed(label, charge).doc);
const onMethyl = async (label: string, charge = 0) => read(typed(label, charge, true).doc);
const flagged = (label: string, charge = 0, bonded = false) => { const { doc, id } = typed(label, charge, bonded); return atomWarnings(doc, doc.atoms.get(id)!); };
const tip = (label: string) => { const { doc, id } = typed(label), ext = labelTipBonds(doc, doc.atoms.get(id)!); return { ext, formula: labelTip(label, ext)?.formula }; };

describe('a charge typed in brackets, after a caret or with an en dash', () => {
  it('is the charge its usual spelling has', async () => {
    // no source needed: each is the same ion as the label beside it
    for (const [label, same] of [['NH3(+)', 'NH3+'], ['NMe3(+)', 'NMe3+'], ['CO2–', 'CO2−'], ['CO2(-)', 'CO2−'], ['CO2^-', 'CO2−'], ['SO3–', 'SO3−'], ['O–', 'O−']]) {
      expect(await onMethyl(label), label).toEqual(await onMethyl(same));
      expect(flagged(label, 0, true), label).toEqual([]);
    }
    for (const [label, same] of [['Fe^2+', 'Fe²⁺'], ['SO4(2-)', 'SO4²⁻'], ['SO4^2-', 'SO4²⁻'], ['Fe(CN)6^3-', 'Fe(CN)6³⁻']]) expect((await alone(label)).smiles, label).toBe((await alone(same)).smiles);
  });
  it('is one charge with the same one beside the label', async () => {
    // no source needed: iron(II), sulfate and ammonium ions
    for (const [label, charge, smiles] of [['Fe^2+', 2, '[Fe+2]'], ['SO4^2-', -2, 'O=S(=O)([O-])[O-]'], ['NH4(+)', 1, '[NH4+]']] as const) {
      expect((await alone(label, charge)).smiles, label).toBe(smiles);
      expect(flagged(label, charge), label).toEqual([]);
    }
  });
  it('is kept in a ChemDraw file', async () => {
    for (const label of ['NH3(+)', 'CO2–', 'CO2^-']) {
      const { doc } = typed(label, 0, true);
      expect(await read(readCdxml(writeCdxml(doc)).doc), label).toEqual(await read(doc));
    }
  });
  it('is not read from a bracket or dash inside a label', async () => {
    expect((await onMethyl('CH(OH)')).formula).not.toMatch(/[+−]/);
    expect(flagged('CO(+)2', 0, true)).not.toEqual([]);
  });
});

describe('a ring with deuterium', () => {
  it('has it on the carbons that would have hydrogen', async () => {
    // no source needed: the same groups with hydrogen, H replaced by D
    expect((await onMethyl('C6D4Me')).formula).toBe('C8H6D4');
    expect((await onMethyl('MeC6D4')).smiles).toBe((await onMethyl('C6D4Me')).smiles);
    expect((await onMethyl('OC6D4NO2')).formula).toBe('C7H3D4NO3');
    expect((await alone('CD3C6D4SO3H')).formula).toBe('C7HD7O3S');
    expect((await onMethyl('C6D11')).formula).toBe('C7H3D11');
  });
  it('is not read where the ring can\'t be told, and is flagged', () => {
    for (const label of ['C6D4Ph', 'C6D4C6D4Me']) expect(flagged(label, 0, true), label).not.toEqual([]);
  });
});

describe('the ions Ac3+ and Pr3+, and carbonic acid', () => {
  it('are read as those, with no warning', async () => {
    // no source needed: the metals' usual ions, and (HO)2C=O
    for (const [label, smiles] of [['Ac3+', '[Ac+3]'], ['Pr3+', '[Pr+3]'], ['H2CO3', 'O=C(O)O']]) {
      expect((await alone(label)).smiles, label).toBe(smiles);
      expect(flagged(label), label).toEqual([]);
      expect(tip(label).ext, label).toEqual([]);
    }
    expect(tip('Ac3+').formula).toBeUndefined();
    expect(tip('H2CO3').formula).toBe('CH2O3');
  });
});

describe('the tooltip of a group\'s cation typed alone', () => {
  it('is the whole cation, with no bond open', () => {
    // no source needed: each group's formula with its charge
    for (const [label, formula] of [['Et+', 'C2H5+'], ['Et⁺', 'C2H5+'], ['Ts+', 'C7H7O2S+'], ['Ph⁺', 'C6H5+'], ['Pr+', 'C3H7+']]) expect(tip(label), label).toEqual({ ext: [], formula });
    // (a group's own + leaves its bond open: an ammonium)
    expect(tip('NMe3+').ext).toEqual([1]);
  });
});
