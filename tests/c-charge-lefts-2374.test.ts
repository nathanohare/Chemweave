// @vitest-environment jsdom

// Charges of labels typed or beside them that moved, got lost or were misread, coordinators #2374 (what #1918 left). One
// describe for each line of changes/c-charge-lefts-2374.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { NICKNAMES, addNicknames, removeNickname } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { labelCharge } from '../src/label-charge';
import { Doc } from '../src/model';

/** A label alone, or on an atom of element `on`, with a charge beside it. */
function typed(label: string, charge = 0, on = 0) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label, charge });
    if (on) doc.addBond(doc.addAtom(-14, 0, on).id, a.id);
    return a.id;
  });
  return { doc, id };
}
const smiles = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null }[])[0]?.smiles ?? null;
const read = async (label: string, charge = 0, on = 0) => smiles(typed(label, charge, on).doc);
const again = async (label: string, charge = 0, on = 0) => smiles(readCdxml(writeCdxml(typed(label, charge, on).doc)).doc);
const flagged = (label: string, charge = 0, on = 0) => { const { doc, id } = typed(label, charge, on); return atomWarnings(doc, doc.atoms.get(id)!); };
const tip = (label: string, charge = 0) => { const { doc, id } = typed(label, charge), a = doc.atoms.get(id)!; return labelTip(label, labelTipBonds(doc, a), undefined, labelTipJoins(doc, a), charge); };
const count = (label: string, charge = 0, on = 0) => { const { doc, id } = typed(label, charge, on); return countElectrons(doc, on ? [...doc.atoms.values()].find((a) => a.id !== id)!.id : id).map((c) => [c.oxidation, c.dn, c.electrons]); };

describe('a label whose last atom has its charge, with the same charge beside it', () => {
  it('keeps it on that atom in a ChemDraw file', async () => {
    // no source needed: an ammonium has its charge on N, a carboxylate on O
    for (const [label, charge, want] of [['CH2NH3+', 1, 'CC[NH3+]'], ['CH2NMe3+', 1, 'CC[N+](C)(C)C'], ['OC6H4NH3+', 1, 'COc1ccc([NH3+])cc1'], ['CH2CO2-', -1, 'CCC(=O)[O-]']] as const) {
      expect(await read(label, charge, 6), label).toBe(want);
      expect(await again(label, charge, 6), label).toBe(want);
    }
  });
  it('has its charge on the node where the atoms its file came with have none', () => {
    // (a ChemDraw node with its charge, and in it an ammonium drawn without one)
    const file = (inner: string) => `<?xml version="1.0" encoding="UTF-8" ?><!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" ><CDXML><page id="1"><fragment id="2"><n id="3" p="0 0"/><n id="4" p="14 0" NodeType="Fragment" Charge="1"><fragment id="5"><n id="6" p="14 0"/><n id="7" p="28 0" Element="7" NumHydrogens="3"${inner}/><n id="8" p="0 0" NodeType="ExternalConnectionPoint"/><b id="9" B="6" E="7"/><b id="10" B="8" E="6"/></fragment><t p="11 4"><s font="3" size="10" color="0" face="96">CH2NH3+</s></t></n><b id="11" B="3" E="4"/></fragment></page></CDXML>`;
    const doc = readCdxml(file('')).doc, a = [...doc.atoms.values()].find((x) => x.label)!;
    if (a.charge) doc.edit('Label', () => doc.updateAtom(a.id, { label: 'CH2NH3+', cdxInner: a.cdxInner && { ...a.cdxInner, label: 'CH2NH3+' } }));
    expect(writeCdxml(doc)).toMatch(/ Charge="1"/);
  });
  it('has its charge on the node where ChemDraw could not read the label, or the atoms kept do not add up to it', async () => {
    const node = (attrs: string, inner = '') => `<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1"><fragment id="2"><n id="3" p="100 100"/><n id="4" p="114.4 100" NodeType="${attrs}" Charge="1">${inner}<t p="110 103"><s font="3" size="10" face="96">CH2NH3(+)</s></t></n><b id="5" B="3" E="4"/></fragment></page></CDXML>`;
    const zero = '<fragment id="10"><n id="11" p="114.4 100"/><n id="12" p="120 100" Element="7" NumHydrogens="3" Charge="1"/><n id="14" p="125 100" Element="17" Charge="-1"/><n id="13" p="104 100" NodeType="ExternalConnectionPoint"/><b id="15" B="11" E="12"/><b id="16" B="13" E="11"/></fragment>';
    // no source needed: the charge is the one the file gives the node
    for (const xml of [node('Unspecified'), node('Fragment', zero)]) {
      const doc = readCdxml(xml).doc, a = [...doc.atoms.values()].find((x) => x.label)!;
      expect(a.charge).toBe(1);
      doc.edit('Move', () => doc.updateAtom(a.id, { x: a.x + 3 }));
      const saved = writeCdxml(doc), out = new DOMParser().parseFromString(saved, 'application/xml');
      const n = [...out.getElementsByTagName('n')].find((e) => [...e.children].some((c) => c.nodeName === 't' && /NH3|H3N/.test(c.textContent ?? '')))!;
      expect(n.getAttribute('Charge')).toBe('1');
    }
  });
  it('is still written with the charge where that is on its first atom', async () => {
    // (on the label's own node, not only on the atoms in it)
    for (const label of ['NH3+', 'NMe3+', 'PPh3+', 'SMe2+']) expect(writeCdxml(typed(label, 1, 6).doc), label).toMatch(/<n [^>]*Charge="1"[^>]*>\s*(?:<fragment|<t)/);
    expect(await again('NH3+', 1, 6)).toBe('C[NH3+]');
    // no source needed: nitrite, a listed ion on its own
    expect(await again('NO2-', -1)).toBe('O=N[O-]');
    // (permanganate on a bond has no structure, and keeps its charge)
    expect([...readCdxml(writeCdxml(typed('MnO4-', -1, 6).doc)).doc.atoms.values()].find((a) => a.label)!.charge).toBe(-1);
  });
});

describe('CO2, CS2, SO2 or SO3 on a metal with its − beside it', () => {
  it('is joined by its C or S, as with the − typed, also after a ChemDraw file', async () => {
    // no source needed: the same ligand as with its charge typed
    for (const label of ['CO2', 'O2C', 'CS2', 'SO2', 'SO3', 'O3S']) {
      const same = await read(`${label}−`, 0, 26);
      expect(same, label).toMatch(/\[[OS]-\]/);
      expect(await read(label, -1, 26), label).toBe(same);
      expect(await again(label, -1, 26), label).toBe(same);
      expect(await again(`${label}−`, 0, 26), label).toBe(same);
      expect(flagged(label, -1, 26), label).toEqual([]);
      expect(count(label, -1, 26), label).toEqual(count(`${label}−`, 0, 26));
    }
  });
  it('is counted the same with the − typed and beside it', () => {
    for (const label of ['CO2−', 'SO3−']) expect(count(label, -1, 26), label).toEqual(count(label, 0, 26));
  });
  it('is the same beside a counter-ion, and with its − typed another way as well', async () => {
    for (const label of ['CO2', 'SO3']) {
      const { doc, id } = typed(label, -1, 26);
      doc.edit('Draw', () => doc.updateBond(doc.addBond(id, doc.addAtom(14, 0, 11, { charge: 1 }).id)!.id, { display: 'ionic' }));
      expect(await smiles(doc), label).toContain(await read(label, -1, 26));
      for (const same of [`${label}(-)`, `${label}–`, `${label}^-`]) {
        expect(await read(same, -1, 26), same).toBe(await read(label, -1, 26));
        expect(count(same, -1, 26), same).toEqual(count(label, -1, 26));
      }
    }
  });
  it('has no false warning between a carbon and a metal', () => {
    for (const label of ['CO2', 'CS2', 'SO3']) {
      const { doc, id } = typed(label, -1, 26);
      doc.edit('Draw', () => doc.addBond(id, doc.addAtom(14, 0, 6).id));
      expect(atomWarnings(doc, doc.atoms.get(id)!), label).toEqual([]);
    }
  });
  it('still gives a lone pair with no charge', async () => {
    expect(await read('SO2', 0, 26)).toContain('->[Fe]');
  });
});

describe('a cluster or metal hydride that has no structure here', () => {
  it('is not given one by a ChemDraw file', async () => {
    for (const label of ['ReH9^2-', 'ReH9²⁻', 'ReH92–']) {
      expect(await read(label), label).toBeNull();
      expect(await again(label), label).toBeNull();
    }
    // (an ion with one is written as before) no source needed: ammonium and praseodymium(3+)
    expect(await again('NH4⁺')).toBe('[NH4+]');
    expect(await again('Pr³⁺')).toBe('[Pr+3]');
  });
});

describe('a borane cage, however its charge is given', () => {
  it('is said to have no structure, not read as a chain', async () => {
    for (const [label, charge] of [['B12H12⁻²', 0], ['B12H12--', 0], ['B12H12', -2], ['[B12H12]', -2], ['B12H12²⁻', -1], ['B12H12²⁻', -2], ['B12H11I(2-)', 0], ['B12H11I²⁻', 0], ['B12Cl12²⁻', 0], ['B12H10FCl²⁻', 0]] as const) {
      expect(await read(label, charge), label).toBeNull();
      expect(flagged(label, charge), label).not.toEqual([]);
    }
    // no source needed: tetrahydridoborate(1−) is no cage
    expect(await read('BH4', -1)).toBe('[BH4-]');
  });
});

describe('a charge in brackets with its sign first, and a diazonium N2 with its + in brackets or after ^', () => {
  it('is that charge', async () => {
    // no source needed: iron(II), sulfate and a methyldiazonium ion
    for (const [label, on, want] of [['Fe(+2)', 0, '[Fe+2]'], ['SO4(-2)', 0, 'O=S(=O)([O-])[O-]'], ['N2(+)', 6, 'C[N+]#N'], ['N2^+', 6, 'C[N+]#N']] as const) {
      expect(await read(label, 0, on), label).toBe(want);
      expect(await again(label, 0, on), label).toBe(want);
    }
    expect(count('Fe(+2)')).toEqual(count('Fe²⁺'));
    expect(labelCharge('Fe(+2)')).toBe(2);
    // (how sugars and sulfoxides are described)
    expect(labelCharge('D(+)')).toBe(0);
  });
});

describe('superoxide typed O2(-) with the same − beside it', () => {
  it('is one ion with one charge', async () => {
    // no source needed: superoxide, O2 with one −
    const want = await read('O2', -1);
    expect(want).toBe('[O][O-]');
    for (const label of ['O2(-)', 'O2^-']) {
      expect(await read(label, -1), label).toBe(want);
      expect(await again(label, -1), label).toBe(want);
      expect(flagged(label, -1), label).toEqual([]);
    }
  });
  it('has one charge in a ChemDraw file on a carbon too', async () => {
    for (const label of ['O2-', 'O2−', 'O3-', 'S2-', 'O2(-)', 'O2^-']) {
      const want = await read(label, -1, 6);
      expect(want, label).toBeTruthy();
      expect(await again(label, -1, 6), label).toBe(want);
      expect(writeCdxml(typed(label, -1, 6).doc).match(/ Charge="-1"/g)?.length, label).toBe(2);
      expect(writeCdxml(typed(label, -1, 6).doc), label).not.toContain('Charge="-2"');
    }
  });
});

describe('Electron Count and a charge after ^ or with a dash after its raised number', () => {
  it('has the charge its usual spelling has', () => {
    for (const [label, same] of [['[Rh2(OAc)4(H2O)2]^2+', '[Rh2(OAc)4(H2O)2]²⁺'], ['[Mo2Cl8]^4-', '[Mo2Cl8]⁴⁻'], ['PtCl₄²–', 'PtCl₄²⁻'], ['[Fe(CN)₆]³–', '[Fe(CN)₆]³⁻']]) {
      expect(count(label).length, label).toBe(1);
      expect(count(label), label).toEqual(count(same));
    }
    expect([count('[Mo2]^4+'), labelCharge('[Mo2]^4+'), labelCharge('[Hg2]^2+')]).toEqual([count('[Mo2]⁴⁺'), 4, 2]);
    // (the ² of R²– or Ar²– says which group it is, and the dash is no charge)
    for (const label of ['R²–', 'Ar²–', 'OR²–']) expect(labelCharge(label), label).toBe(0);
    // (after a cluster's count the digit is still unclear)
    expect(countElectrons(typed('Sn9^2-').doc, typed('Sn9^2-').id)[0].notes.join()).toContain('or its charge');
    // no source needed: platinum(II) in tetrachloroplatinate(2−), and the charges typed
    expect(count('PtCl₄²–')[0][0]).toBe(2);
    expect([labelCharge('SO₄²–'), labelCharge('PO₄³–'), labelCharge('(CO)4Fe²-')]).toEqual([-2, -3, -2]);
  });
});

describe('a metal ion or a group cation with its charge beside it', () => {
  it('has no warning and no open bond in its tooltip', () => {
    for (const [label, charge] of [['Ac', 3], ['Pr', 3], ['Np', 4]] as const) {
      expect(flagged(label, charge), label).toEqual([]);
      expect(tip(label, charge), label).toBeNull();
    }
    // no source needed: ethyl, phenyl and tosyl cations, C2H5+, C6H5+ and C7H7SO2+
    for (const [label, formula] of [['Et', 'C2H5'], ['Ph', 'C6H5'], ['Ts', 'C7H7O2S']] as const) {
      expect(tip(label, 1)!.smiles, label).not.toContain('*');
      expect(tip(label, 1)!.formula, label).toContain(formula);
    }
    expect(tip('Ph', 1)!.smiles).toContain('=');
    // (a group with no charge still has its bond)
    expect(tip('Et')!.smiles).toContain('*');
  });
});

describe('the tooltip of a phosphine, arsine or stibine on its own', () => {
  it('is the whole molecule', () => {
    // no source needed: P(C7H7)3 and As(C6H5)3
    for (const [label, formula] of [['P(C6H4Me)3', 'C21H21P'], ['P(Tol)3', 'C21H21P'], ['As(C6H5)3', 'C18H15As']]) {
      expect(tip(label)!.smiles, label).not.toContain('*');
      expect(tip(label)!.formula, label).toBe(formula);
    }
    // (the O of a phosphinomethoxy group has its bond to give)
    for (const label of ['PPh2CH2', 'PPh2CH2O']) expect(tip(label)!.smiles, label).toContain('*');
    // no source needed: triphenylarsane and tris(nitrophenyl)phosphane
    for (const [label, formula] of [['AsPh3', 'C18H15As'], ['P(C6H4NO2)3', 'C18H12N3O6P']]) {
      expect(tip(label)!.smiles, label).not.toContain('*');
      expect(tip(label)!.formula, label).toBe(formula);
    }
    for (const label of ['PPh2', 'P(O)Ph2', 'PO(OMe)2', 'PPh2CH2', 'PPh2NH']) expect(tip(label)!.smiles, label).toContain('*');
  });
});

describe('a fluorophenyl phosphine with deuterium', () => {
  it('is read, with four deuterium atoms on each ring', async () => {
    // no source needed: P(C6H4F)3 with its twelve H replaced by D
    const got = await structures(typed('P(4-FC6D4)3').doc) as unknown as { formula: string }[];
    expect(got[0].formula).toBe('C18D12F3P');
    // (a ring of a ligand beside it could be the one meant: not read, as with C6D4C6H4Me)
    expect(await read('C6D4Amphos', 0, 6)).toBeNull();
  });
  it('is no slower for an abbreviation with very many bonds between its atoms, from a damaged file', async () => {
    const name = 'Zzq', rings = Array.from({ length: 7 }, () => [] as string[]);
    // (seven carbons in a row, each joined to the next by many bonds of one kind, double and single by turns: no ring)
    for (let i = 0; i < 6; i++) for (let k = 0; k < 28; k++) for (const at of [i, i + 1]) rings[at].push(`${i % 2 ? '-' : '='}%${10 + (i % 2) * 30 + k}`);
    addNicknames({ [name]: rings.map((r) => `C${r.join('')}`).join('.') });
    expect(NICKNAMES[name]).toBeTruthy();
    try {
      const start = performance.now();
      await read(`C6D4${name}`, 0, 6);
      expect(performance.now() - start).toBeLessThan(3000);
    } finally { removeNickname(name); }
  });
});

describe('O2C, O3S, O2S or S2C alone with its − beside it', () => {
  it('is flagged as with the − typed, not read as a peroxide or disulfide', async () => {
    for (const label of ['O2C', 'O3S', 'O2S', 'S2C']) {
      expect(await read(label, -1), label).toBeNull();
      expect(flagged(label, -1), label).toHaveLength(1);
      expect(flagged(label, -1)[0], label).toContain("can't be read");
    }
  });
});
