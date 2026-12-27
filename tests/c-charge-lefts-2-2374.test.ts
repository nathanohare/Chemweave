// @vitest-environment jsdom

// Charges of labels, deuterated rings and tooltips that Chemweave #1939 left, coordinators #2374. One describe for each line of
// changes/c-charge-lefts-2-2374.md, in its order.

import { afterEach, describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { addNicknames, removeNickname } from '../src/chem/labels';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { labelCharge } from '../src/label-charge';
import { Doc } from '../src/model';

/** A label alone, or on an atom of element `on`, with a charge beside it. */
function typed(label: string, charge = 0, on = 0) {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, charge }), m = on ? doc.addAtom(-14, 0, on) : null;
    if (m) doc.addBond(m.id, a.id);
    return { id: a.id, metal: m?.id ?? a.id };
  });
  return { doc, ...ids };
}
const smiles = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null }[])[0]?.smiles ?? null;

/** The complex's charge, the metal's oxidation state and its electrons, for a label on iron. */
const onIron = (label: string, charge = 0) => { const { doc, metal } = typed(label, charge, 26), c = countElectrons(doc, metal)[0]; return [c.charge, c.oxidation, c.electrons]; };

describe('the charge of a complex with an anion or a cation typed as a label', () => {
  it('is the same typed or beside the label', () => {
    // no source needed: the charge is the one written; Fe has 8 valence electrons (group 8), and a carbon on it shares one more
    for (const [text, plain, q] of [['CO2−', 'CO2', -1], ['CS2−', 'CS2', -1], ['SO3−', 'SO3', -1], ['CH2CO2−', 'CH2CO2', -1], ['CH2BF3−', 'CH2BF3', -1], ['CH2NH3+', 'CH2NH3', 1]] as const) {
      expect(onIron(text), text).toEqual([q, 1, 9]);
      expect(onIron(plain, q), plain).toEqual([q, 1, 9]);
    }
    // (an anion that gives its pair, and a charge out on a phosphine's arm)
    for (const [text, plain] of [['OH−', 'OH'], ['Cl−', 'Cl'], ['CN−', 'CN'], ['PPh2C6H4SO3−', 'PPh2C6H4SO3']] as const) {
      expect(onIron(text), text).toEqual([-1, 0, 10]);
      expect(onIron(plain, -1), plain).toEqual([-1, 0, 10]);
    }
  });
});

describe('the + of an ammonium with another nitrogen in its label', () => {
  it('stays on it in a ChemDraw file', async () => {
    // no source needed: the NH3 has the +, not the NH
    const want = await smiles(typed('NHC6H4NH3+', 0, 6).doc);
    expect(want).toContain('[NH3+]');
    expect(await smiles(readCdxml(writeCdxml(typed('NHC6H4NH3+', 1, 6).doc)).doc)).toBe(want);
  });
});

describe('C6D4 beside a naphthyl abbreviation', () => {
  afterEach(() => { removeNickname('Nyl'); });
  it('is read however the abbreviation\'s rings are drawn', async () => {
    // no source needed: the same rings, with double and single bonds by turns or aromatic
    const read: (string | null)[] = [];
    for (const rings of ['C1=CC2=CC=CC=C2C=C1', 'c1ccc2ccccc2c1']) { addNicknames({ Nyl: rings }); read.push(await smiles(typed('C6D4Nyl', 0, 6).doc)); removeNickname('Nyl'); }
    expect(read[0]!.match(/\[2H\]/g)).toHaveLength(4);
    expect(read[0]).toBe(read[1]);
  });
});

describe('an ion of several atoms with the number of its charge raised and its sign on the line', () => {
  it('has all of its charge', () => {
    // no source needed: the raised digit is the charge's number (IUPAC Red Book 2005, IR-4.3)
    expect(['S₂²–', 'O₂²−', 'Hg₂²+', 'Mo2⁴+', 'Sn9⁴-'].map(labelCharge)).toEqual([-2, -2, 2, 4, -4]);
    expect(['R²–', 'Ar²–', 'S₂–', 'Fe³'].map(labelCharge)).toEqual([0, 0, -1, 0]);
  });
});

describe('the tooltip of PH2CH2Se', () => {
  it('has a bond on the selenium, not a hydrogen', () => {
    // no source needed: CH4PSe and a bond, as PH2CH2O is
    const tip = (label: string) => { const { doc, id } = typed(label), a = doc.atoms.get(id)!; return labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a), 0)?.formula; };
    expect([tip('PH2CH2Se'), tip('PH2CH2SeH')]).toEqual(['CH4PSe', 'CH5PSe']);
  });
});
