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

describe('the charge of a complex with CO2−, CS2−, SO2− or SO3− typed on its metal', () => {
  it('is the same typed or beside the label', () => {
    // no source needed: the charge is the one written, whichever way
    for (const plain of ['CO2', 'CS2', 'SO2', 'SO3']) {
      const typedOne = onIron(`${plain}−`);
      expect(typedOne[0], plain).toBe(-1);
      expect(typedOne, plain).toEqual(onIron(plain, -1));
    }
  });
  it('is on the metal it is bonded to, not on a counter-ion beside it', () => {
    for (const [label, charge] of [['CO2−', 0], ['CO2', -1]] as const) {
      const doc = new Doc();
      const [sodium, iron] = doc.edit('Draw', () => {
        const na = doc.addAtom(0, 14, 11, { charge: 1 }), c = doc.addAtom(0, 0, 6, { label, charge }), fe = doc.addAtom(14, 0, 26);
        doc.addBond(c.id, fe.id);
        doc.updateBond(doc.addBond(c.id, na.id)!.id, { display: 'ionic' });
        return [na.id, fe.id];
      });
      // no source needed: Na+ and the carboxylate's −
      expect(countElectrons(doc, iron).map((c) => [c.metal, c.charge]), label).toEqual([[sodium, 1], [iron, -1]]);
    }
  });
  it('takes a very long run of minus signs', () => {
    expect(() => onIron(`CO2${'⁻'.repeat(100000)}`)).not.toThrow();
    expect(() => labelCharge('⁻'.repeat(200000))).not.toThrow();
    // (with raised digits among them)
    for (const run of ['⁰⁻²', '²⁻', '⁻²', '⁹⁹⁹⁻', ' 3⁻', '₂3⁻', '²⁻ ']) {
      expect(() => onIron(`CO2${run.repeat(30000)}`), run).not.toThrow();
      expect(() => labelCharge(`CO2${run.repeat(30000)}`), run).not.toThrow();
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
  it('is read from the atom a ChemDraw file has it on, where the label could mean either', async () => {
    const file = (first: string, second: string) => `<?xml version="1.0"?><CDXML BondLength="14.4"><page><fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="Fragment"><fragment><n id="3" p="114 100" Element="7"${first}/><n id="4" p="128 100" Element="7"${second}/><n id="5" p="100 100" NodeType="ExternalConnectionPoint"/><b id="6" B="3" E="4"/><b id="7" B="5" E="3"/></fragment><t p="110 104"><s font="3" size="10">NN+</s></t></n><b id="8" B="1" E="2"/></fragment></page></CDXML>`;
    // no source needed: the + as the file has it
    for (const [first, second, want] of [[' Charge="1"', '', 'C[NH2+]N'], ['', ' Charge="1"', 'CN[NH3+]']]) {
      const doc = readCdxml(file(first, second)).doc;
      expect(await smiles(doc)).toBe(want);
      expect(await smiles(readCdxml(writeCdxml(doc)).doc)).toBe(want);
    }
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
    // no source needed: the letters counted, P, C and Se with 2 + 2 hydrogens typed, and one more in SeH
    const tip = (label: string) => { const { doc, id } = typed(label), a = doc.atoms.get(id)!; return labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a), 0)?.formula; };
    expect([tip('PH2CH2Se'), tip('PH2CH2SeH')]).toEqual(['CH4PSe', 'CH5PSe']);
  });
});
