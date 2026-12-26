// @vitest-environment jsdom

// Charges typed in other ways, deuterated rings and lone cations in labels, coordinators #2374. One describe for each
// line of changes/c-label-charges-2374.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { labelCharge } from '../src/label-charge';
import { Doc, type Arrow } from '../src/model';

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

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
    const again = async (doc: Doc) => (await read(readCdxml(writeCdxml(doc)).doc)).smiles;
    // no source needed: methylammonium, acetate and the ions typed
    for (const [label, smiles] of [['NH3(+)', 'C[NH3+]'], ['CO2–', 'CC(=O)[O-]'], ['CO2^-', 'CC(=O)[O-]']]) expect(await again(typed(label, 0, true).doc), label).toBe(smiles);
    for (const [label, smiles] of [['CF3(-)', 'F[C-](F)F'], ['O2(-)', '[O][O-]'], ['Ac3+', '[Ac+3]'], ['Pr3+', '[Pr+3]'], ['Np4+', '[Np+4]']]) expect(await again(typed(label).doc), label).toBe(smiles);
  });
  it('is counted once by Electron Count', () => {
    const count = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id); };
    // no source needed: the same complexes, by the usual spelling of the charge
    for (const [label, same] of [['Cp2Fe(+)', 'Cp2Fe+'], ['[Fe(CN)6](3-)', '[Fe(CN)6]3−'], ['Fe(CN)6^3-', 'Fe(CN)6³⁻'], ['PdCl4^2-', 'PdCl4²⁻'], ['PdCl3–', 'PdCl3−'], ['Fe(2+)', 'Fe²⁺']]) {
      const of = count(label), usual = count(same);
      expect(of.length, label).toBeGreaterThan(0);
      expect(of.map((c) => [c.oxidation, c.d, c.total]), label).toEqual(usual.map((c) => [c.oxidation, c.d, c.total]));
    }
  });
  it('goes from an oxygen whose pair an arrow takes, as the usual one does', () => {
    /** The product of a methoxide with this label for its oxygen that adds to formaldehyde: each atom's element, label and charge. */
    const product = (label: string) => {
      const { doc, id } = typed(label, 0, true), L = doc.style.bondLength;
      doc.edit('x', () => doc.updateAtom(id, { z: 8 }));
      const [c, o] = doc.edit('x', () => { const q = doc.addAtom(4 * L, 0, 6).id, r = doc.addAtom(5 * L, 0, 8).id; doc.addBond(q, r, 2); return [q, r]; });
      for (const [from, to] of [[{ kind: 'atom', id }, { kind: 'atom', id: c }], [{ kind: 'bond', id: doc.bondBetween(c, o)!.id }, { kind: 'atom', id: o }]] as [PushEnd, PushEnd][]) {
        const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true, fishhook: false })!;
        doc.edit('arrow', () => doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }));
      }
      const pushes = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
      return JSON.stringify(productDrawing(doc, pushes), (k, v) => (['x', 'y', 'id'].includes(k) ? undefined : v instanceof Map ? [...v.values()] : v));
    };
    const usual = product('O−');
    expect(usual).toContain('"label":"O"');
    for (const label of ['O(-)', 'O^-', 'O–']) expect(product(label), label).toBe(usual);
  });
  it('gives the warnings its usual spelling gives', () => {
    for (const [label, same] of [['O(-)', 'O−'], ['N^+', 'N+'], ['NH3(+)', 'NH3+']]) {
      expect(flagged(same), same).not.toEqual([]);
      expect(flagged(label).map((w) => w.replace(label, same)), label).toEqual(flagged(same));
    }
  });
  it('is not read from a bracket or dash inside a label', async () => {
    expect((await onMethyl('CH(OH)')).formula).not.toMatch(/[+−]/);
    expect(flagged('CO(+)2', 0, true)).not.toEqual([]);
    // (how sugars and amino acids are described, and a digit that could be a count or the charge)
    for (const label of ['D(+)', 'L(+)', 'Fe2(+)']) expect(labelCharge(label), label).toBe(0);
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
  it('is told from the other rings of the label', async () => {
    expect((await onMethyl('C6D4Ph')).formula).toBe('C13H8D4');
    expect((await alone('P(C6D4Me)3')).formula).toBe('C21H9D12P');
  });
  it('is not read beside another phenylene, and is flagged', () => {
    for (const label of ['C6D4C6H4Me', 'TsOC6D4']) expect(flagged(label, 0, true), label).not.toEqual([]);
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
    // (one charge with the same one beside it)
    expect((await alone('Ac3+', 3)).smiles).toBe('[Ac+3]');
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

describe('CO2−, SO3− and the like written from their oxygens, at the left of a bond', () => {
  const atLeft = async (label: string, charge = 0) => {
    const doc = new Doc(), id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge }); doc.addBond(doc.addAtom(14, 0, 6).id, a.id); return a.id; });
    return { smiles: (await read(doc))?.smiles, warnings: atomWarnings(doc, doc.atoms.get(id)!) };
  };
  it('have the charge on an oxygen or sulfur', async () => {
    // no source needed: each is the same anion as the label beside it
    for (const [label, same] of [['O2C−', 'CO2−'], ['O2C-', 'CO2−'], ['O2C⁻', 'CO2−'], ['O3S−', 'SO3−'], ['O2S−', 'SO2−'], ['S2C−', 'CS2−']]) {
      expect(await atLeft(label), label).toEqual({ smiles: (await onMethyl(same)).smiles, warnings: [] });
    }
    // (alone and with a long dash too, and beside a metal however the − is kept)
    for (const [label, same] of [['O2C−', 'CO2−'], ['O3S−', 'SO3−'], ['O2S−', 'SO2−']]) expect((await alone(label)).smiles, label).toBe((await alone(same)).smiles);
    expect((await atLeft('O2C–')).smiles).toBe('CC(=O)[O-]');
    expect((await atLeft('O2S', -1)).smiles).toBe((await onMethyl('SO2', -1)).smiles);
    // (a group past the carbon has its ester's oxygen first, as before; no source needed: MeO2C on a methyl is methyl acetate, drawn as the label writes it)
    expect((await atLeft('O2CMe')).smiles).toBe('COC(C)=O');
  });
});

describe('superoxide, peroxide and disulfide on a metal, their charge typed', () => {
  it('are those ions, not an oxide or a hydride', async () => {
    const onIron = async (label: string, charge = 0) => {
      const doc = new Doc(), id = doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge }); doc.addBond(a.id, doc.addAtom(14, 0, 6, { label: 'Fe' }).id); return a.id; });
      const formula = (await read(doc)).formula;
      // (and saved as a ChemDraw file, which keeps the charge beside the label)
      if (label !== 'O2−') expect((await read(readCdxml(writeCdxml(doc)).doc)).formula, label).toBe(formula);
      return { formula, warnings: atomWarnings(doc, doc.atoms.get(id)!) };
    };
    // superoxide O2−, peroxide O2 2−, ozonide O3−, disulfide S2 2−, S2−, Se2 2−: IUPAC Red Book 2005, table IX
    for (const [label, formula] of [['O2⁻', 'FeO2−'], ['[O2]−', 'FeO2−'], ['O2²⁻', 'FeO2 2−'], ['[O2]2−', 'FeO2 2−'], ['O3⁻', 'FeO3−'], ['O3−', 'FeO3−'], ['S2²⁻', 'FeS2 2−'], ['S2⁻', 'FeS2−'], ['Se2²⁻', 'FeSe2 2−']]) {
      expect(await onIron(label), label).toEqual({ formula, warnings: [] });
    }
    // (typed another way, with the charge beside them, and the groups of CO2− and SO2− with it there)
    for (const [label, charge, formula] of [['O2^-', 0, 'FeO2−'], ['O₂²⁻', 0, 'FeO2 2−'], ['O3–', 0, 'FeO3−'], ['S2^2-', 0, 'FeS2 2−'], ['S2', -2, 'FeS2 2−'], ['O2', -2, 'FeO2 2−'], ['Se2', -2, 'FeSe2 2−'], ['CO2', -1, 'CFeO2−'], ['SO2', -1, 'FeO2S−'], ['O2S', -1, 'FeO2S−']] as const) {
      expect(await onIron(label, charge), label).toEqual({ formula, warnings: [] });
    }
    // (O2− on the line is an oxide, there as everywhere)
    expect((await onIron('O2−')).formula).toBe('FeO 2−');
    expect((await alone('Se2²⁻')).formula).toBe('Se2 2−');
  });
});
