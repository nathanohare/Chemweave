// @vitest-environment jsdom
//
// Coordinators #2405: metal, phosphine and paddlewheel labels that were misread. Structures are compared by formula and by
// the chemistry engine's own reading of the label (no source needed: the formulas are written out from the labels themselves).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { atomWarnings } from '../src/chem/warnings';
import { labelGraph, tokenize } from '../src/chem/labels';
import { metalAfterLigands } from '../src/chem/elements';
import { readSpecies, speciesFormula } from '../src/chem/species';
import { countElectrons } from '../src/chem/electrons';
import { labelCharge } from '../src/label-charge';

/** A label on an atom, with a bond to a methyl on its right where `side` says so. */
function label(text: string, side = 0): { doc: Doc; a: Atom } {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    if (side) doc.addBond(doc.addAtom(30, 0, 6).id, id, 1);
  });
  return { doc, a: doc.atoms.get(id)! };
}
type Atom = ReturnType<Doc['atoms']['get']> extends infer T ? NonNullable<T> : never;
const formula = (text: string): string | null => { const s = readSpecies(text); return s ? speciesFormula(s) : null; };
const warnings = (text: string, side = 0): string[] => { const { doc, a } = label(text, side); return atomWarnings(doc, a); };

describe('a charge typed raised at a label\'s end', () => {
  it('is the charge the label reads with, on a bond and in a text box', () => {
    for (const text of ['(PPh3)2Pd\u00b2\u207a', '(PPh3)2Pd2\u207a', '(PPh3)2Pd2+']) {
      expect(labelGraph(text, 1), text).not.toBeNull();
      expect(warnings(text, 1), text).toEqual([]);
      expect(formula(text), text).toBe('C36H30P2Pd 2+');
    }
    // (an en dash for the sign, as a file or a text box may have it)
    expect(formula('(CO)4Fe2\u2013')).toBe('C4FeO4 2\u2212');
  });
  it('is still no reading for an ion the engine can\'t take in', () => {
    // (a cluster, a fullerene or a metal's hydride, which say nothing on the line either)
    for (const text of ['Sn9\u2074\u207b', 'C60\u00b2\u207b', 'ReH9\u00b2\u207b', 'CrO4\u207b', 'Cl2\u207b'])
      expect(warnings(text, 0).join(' '), text).toContain("can't be read as chemistry");
    // (and an ion that reads as it is says no more raised than on the line)
    for (const text of ['NO3', 'HCO3', 'HSO4'])
      expect(warnings(`${text}\u207b`, 0), text).toEqual(warnings(`${text}-`, 0));
  });
  it('is no reading for an en dash that is not a charge\'s', () => {
    // (a bond's line or a hyphen the writing turned into a dash, after a group)
    for (const text of ['Me\u2013', 'MeO\u2013', 'TsO\u2013'])
      expect(labelGraph(text, 0), text).toBeNull();
    // (one after a digit is the minus the same label reads with on the line)
    expect(labelGraph('CH2\u2013', 0)).toEqual(labelGraph('CH2-', 0));
  });
});

describe('a complex in square brackets', () => {
  it('is read as the same label in round ones', () => {
    expect(labelGraph('[(PPh3)2Pd]2+', 1)).not.toBeNull();
    expect(formula('[(PPh3)2Pd]2+')).toBe('C36H30P2Pd 2+');
    expect(labelGraph('[NH4]2SO4', 1)).toEqual(labelGraph('(NH4)2SO4', 1));
    expect(labelGraph('[BF4]-', 1)).toEqual(labelGraph('BF4-', 1));
  });
  it('is no isotope and no group of its own', () => {
    expect(labelGraph('[13C]H3', 1)).toBeNull();
    expect(labelGraph('[Fe(III)(CN)6]', 1)).toBeNull();
    // (nor a count of what is in the brackets with nothing after it, a concentration's [NO]2)
    for (const text of ['[NO]2', '[M]2', '[O]2'])
      expect(labelGraph(text, 0), text).toBeNull();
  });
});

describe('a geometry written before a complex', () => {
  it('is read as the complex it names', () => {
    expect(formula('cis-(PPh3)2Pt2+')).toBe('C36H30P2Pt 2+');
    expect(formula('trans-PdCl2(PPh3)2')).toBe('C36H30Cl2P2Pd');
    expect(labelGraph('fac-Mn(CO)3Cl', 1)).not.toBeNull();
    // (a name that only starts the same way is still no formula)
    expect(formula('cis-2-butene')).toBeNull();
    // (and the sides of a double bond, where no metal is named, are the label's own)
    expect(labelGraph('cis-CH=CH', 1)).toBeNull();
    expect(formula('trans-(CH2)2')).toBeNull();
  });
});

describe('an isocyanide ligand', () => {
  it('is on the metal by its own carbon, however it is written', () => {
    expect(formula('Ni(CNtBu)4')).toBe('C20H36N4Ni');
    expect(formula('(CNiPr)4Ni2+')).toBe('C16H28N4Ni 2+');
    expect(formula('(MeNC)4Ni')).toBe('C8H12N4Ni');
    // (each ligand on the metal, never a chain from one to the next)
    const g = labelGraph('Ni(CNMe)4', 0)!;
    expect(g.bonds.filter((b) => b.a === 0 || b.b === 0)).toHaveLength(4);
    // (a cyanide is no isocyanide: its nitrogen carries nothing)
    expect(formula('Fe(CN)6 3-')).toBe('C6FeN6 3\u2212');
  });
});

describe('a metal with more ligands than one takes', () => {
  it('is no single metal with that charge, however its carboxylates are spelled', () => {
    for (const text of ['(OAc)4(H2O)2Rh2+', '(AcO)4(H2O)2Rh2+', '(TFA)4(H2O)2Rh2+', '(OAc)4Rh2+'])
      expect(metalAfterLigands(text), text).toBeNull();
    // (a cyclopentadienyl in brackets of its own holds the two sites a bare one does)
    expect(metalAfterLigands('(Cp)2(CO)4Fe2+')).toBeNull();
    expect(metalAfterLigands('Cp2(CO)4Fe2+')).toBeNull();
    expect(metalAfterLigands('(PPh3)2Pd2+')).toMatchObject({ metal: 'Pd' });
  });
  it('counts a ligand\'s own donor atom, not the metal its letters spell', () => {
    // (a phosphine or an amine spelled with its groups first, read as platinum and nickel, made the label two metals')
    for (const text of ['(Ph2PtBu)2Pd2+', '(Cy2PtBu)2Pd2+', '(Me2NiPr)2Pd2+'])
      expect(metalAfterLigands(text), text).toMatchObject({ metal: 'Pd' });
    expect(formula('(Ph2PtBu)2Pd2+')).toBe('C32H38P2Pd 2+');
    expect(formula('Ph2PtBu')).toBe('C16H19P');
    // (the amine is on the metal by its nitrogen, as the same ligand written nitrogen first is)
    expect(formula('(Me2NiPr)2Pd2+')).toBe('C10H26N2Pd 2+');
    expect(formula('Me2NiPr')).toBe('C5H13N');
    // (a phosphine written P first in its own brackets stays platinum, as it was read before)
    expect(formula('[PtBu2Me]+')).toBe('C9H21Pt+');
    // (the P of PtBu3 and the N of NiPr2 at the start of their ligand are no metals either)
    expect(metalAfterLigands('(PtBu3)2Pd2+')).toMatchObject({ metal: 'Pd' });
    expect(metalAfterLigands('(NiPr2)2Pd2+')).toMatchObject({ metal: 'Pd' });
    // (a ligand that does hold a metal of its own leaves the label unread as one metal)
    expect(metalAfterLigands('(Ph3P)2Pd(PtCl3)2+')).toBeNull();
  });
});

describe('a phosphine written after a metal', () => {
  it('is the phosphine, with the groups its name writes beside its tert-butyls', () => {
    expect(formula('ClAuPtBuMe2')).toBe('C6H15AuClP');
    expect(formula('ClAuPtBu2Me')).toBe('C9H21AuClP');
    expect(formula('ClAuPtBu3')).toBe('C12H27AuClP');
    // (with nothing of a phosphine's name after it, it stays platinum)
    expect(formula('ClAuPtBu')).toBe('C4H9AuClPt');
  });
});

describe('an acyl label on a double bond to a metal', () => {
  it('is past its valence, whichever way round it is written', () => {
    const doubleOnMetal = (text: string): string[] => {
      const doc = new Doc();
      let id = 0;
      doc.edit('d', () => {
        const m = doc.addAtom(0, 0, 46).id;
        id = doc.addAtom(30, 0, 6, { label: text }).id;
        doc.addBond(m, id, 2);
      });
      return atomWarnings(doc, doc.atoms.get(id)!);
    };
    for (const text of ['PhCO', 'MeCO', 'Ac', 'Bz', 'COPh'])
      expect(doubleOnMetal(text).join(' '), text).toContain('has 5 bonds');
    // (a carbonyl ligand gives the metal its pair, so it is not)
    expect(doubleOnMetal('CO')).toEqual([]);
  });
});

/** A label's graph as elements, hydrogen counts and bonds, so that two readings can be compared whatever order they were built in. */
function shape(text: string): string | null {
  const g = labelGraph(text, 1);
  if (!g) return null;
  const atoms = g.atoms.map((a, i) => `${i}:${a.z}${a.hCount ? 'h' + a.hCount : ''}${a.charge ? 'q' + a.charge : ''}`);
  return `${atoms.join(' ')} | ${g.bonds.map((b) => `${Math.min(b.a, b.b)}-${Math.max(b.a, b.b)}:${b.order}`).sort().join(' ')}`;
}

describe('a metal\'s hydrogen and halide written after its groups', () => {
  it('are both on the metal, as they are when it is written first', () => {
    // (Me2SnHCl was read as a chain Me2Sn–H–Cl, which left the chlorine with two bonds)
    expect(formula('Me2SnHCl')).toBe('C2H7ClSn');
    expect(shape('Me2SnHCl')).toBe(shape('SnMe2HCl'));
    expect(shape('Me2SiHCl')).toBe(shape('SiMe2HCl'));
    expect(shape('Et2AlHCl')).toBe(shape('AlEt2HCl'));
    expect(shape('Me2SnHCl')).not.toBeNull();
    // (on a bond the tin has one bond more than its four, which is still said)
    expect(warnings('Me2SnHCl', 1).join(' ')).toContain('has 5 bonds');
  });
});

describe('an ester or a carbonate written before the atom it is on', () => {
  it('is joined by that atom, with halogens or an oxygen written first', () => {
    // (read as a chain, these put the C=O on the silicon or the palladium and left an O–O)
    expect(formula('F2CHCO2SiMe2')).toBeNull();
    expect(warnings('F2CHCO2SiMe2', 1)).toEqual([]);
    expect(shape('F2CHCO2SiMe2')).toBe(shape('Me2Si(O2CCHF2)'));
    expect(shape('F2CHCO2SiMe2')).not.toBeNull();
    expect(formula('Cl3CCH2OCO2Pd')).toBe('C3H2Cl3O3Pd');
    expect(warnings('Cl3CCH2OCO2Pd', 1)).toEqual([]);
    expect(shape('Cl3CCH2OCO2Pd')).toBe(shape('Pd(OCO2CH2CCl3)'));
    expect(shape('Cl3CCH2OCO2Pd')).not.toBeNull();
    // (one written with a group of its own, MeCO2SiMe2, is read as it was)
    expect(formula('MeCO2SiMe2')).toBeNull();
    expect(warnings('MeCO2SiMe2', 1)).toEqual([]);
  });
});

describe('a phosphine with its acid written after it', () => {
  it('is the phosphine, not platinum', () => {
    expect(formula('PtBu3HCl')).toBe('C12H28ClP');
    // (read as platinum, which the formula hid: tokenize split the label PtBu3HCl, not P tBu3 H Cl)
    expect(tokenize('PtBu3HCl')[0]).toMatchObject({ text: 'P' });
    expect(labelGraph('PtBu3HCl', 0)?.atoms.map((a) => a.z)).toContain(15);
    expect(formula('PtBu3HBr')).toBe('C12H28BrP');
    // (whole as it is, so it has no bond for a structure)
    expect(warnings('PtBu3HCl', 1).join(' ')).toContain("can't be read as chemistry");
  });
});

describe('an ammonium salt in square brackets', () => {
  it('is read as the same salt in round ones, in a text box too', () => {
    expect(formula('[NH4]2SO4')).toBe(formula('(NH4)2SO4'));
    expect(formula('[NH4]2SO4')).toBe('H8N2O4S');
    expect(warnings('[NH4]2SO4', 0)).toEqual(warnings('(NH4)2SO4', 0));
  });
});

describe('a chalcogen drawn as an atom', () => {
  /** An S, Se or Te with `bonds` single bonds to carbons, or the orders given. */
  const drawn = (z: number, orders: number[], charge = 0): string[] => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => {
      id = doc.addAtom(0, 0, z, charge ? { charge } : {}).id;
      orders.forEach((o, i) => doc.addBond(doc.addAtom(30 * (i + 1), 30 * i, 6).id, id, o));
    });
    return atomWarnings(doc, doc.atoms.get(id)!);
  };
  it('is past its valence with three bonds, as the label SMe is', () => {
    expect(drawn(16, [1, 1, 1]).join(' ')).toContain('S has 3 bonds (max 2)');
    expect(drawn(34, [1, 1, 1]).join(' ')).toContain('Se has 3 bonds (max 2)');
    // (a sulfonium's charge, a sulfoxide's and a sulfone's oxo, and its two and four bonds, are its own)
    expect(drawn(16, [1, 1, 1], 1)).toEqual([]);
    expect(drawn(16, [1, 1])).toEqual([]);
    expect(drawn(16, [1, 1, 2])).toEqual([]);
    expect(drawn(16, [1, 1, 2, 2])).toEqual([]);
    expect(drawn(16, [1])).toEqual([]);
  });
  it('says the same of a dimethyl sulfide label on one bond', () => {
    expect(warnings('SMe2', 1).join(' ')).toContain('S in “SMe2” has 3 bonds (max 2)');
    expect(warnings('SMe2', 0)).toEqual([]);
  });
});

describe('a complex written in any of its spellings', () => {
  /** The metal, charge, electron count and ligands the Analysis panel counts for a label on its own. */
  function count(text: string): string {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
    const c = countElectrons(doc, id)[0];
    return c ? `${c.symbol} ${c.charge} ${c.electrons} ${c.ligands.map((l) => `${l.name}x${l.count}`).join('+')}` : 'null';
  }
  it('is counted as the plain spelling is', () => {
    // (the charge typed raised, the complex in square brackets, the geometry before it and the en dash for the sign)
    expect(count('(PPh3)2Pd\u00b2\u207a')).toBe(count('(PPh3)2Pd2+'));
    expect(count('[(PPh3)2Pd]2+')).toBe(count('(PPh3)2Pd2+'));
    expect(count('cis-(PPh3)2Pt2+')).toBe(count('(PPh3)2Pt2+'));
    expect(count('(CO)4Fe2\u2013')).toBe(count('(CO)4Fe2-'));
    expect(count('(CO)4Fe2\u207b')).toBe(count('(CO)4Fe2-'));
    // (a count of its own, so that the comparisons above are of a reading and not of two refusals)
    expect(count('(PPh3)2Pd2+')).toBe('Pd 2 12 PPh3x2');
    expect(count('(CO)4Fe2-')).toBe('Fe -2 18 COx4');
  });
  it('is counted as two metals, or not at all, where its ligands fill more places than one takes', () => {
    // (the bracketed Cp counts its two places, as the bare one does, so both spellings are left uncounted)
    expect(count('(Cp)2(CO)4Fe2+')).toBe(count('Cp2(CO)4Fe2+'));
    expect(count('(OAc)4(H2O)2Rh2+')).toBe(count('(OAc)4Rh2+'));
  });
});

describe('what the outside review of this group found', () => {
  function count(text: string): string {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
    const c = countElectrons(doc, id)[0];
    return c ? `${c.symbol} ${c.charge} ${c.electrons} ${c.ligands.map((l) => `${l.name}x${l.count}`).join('+')}` : 'null';
  }
  it('reads a label whose digits are typed as subscripts, and reads on no further', () => {
    // (the text each is read as: the reading used to put the label back into the text it came from, which has
    // none of these as it is typed, and read the same text again and again)
    // (no source needed: each label is compared with the same label typed plainly, not with a value of its own)
    expect(formula('[NH\u2084]\u2082SO\u2084')).toBe(formula('[NH4]2SO4'));
    expect(formula('trans-PdCl\u2082(PPh\u2083)\u2082')).toBe(formula('trans-PdCl2(PPh3)2'));
    expect(formula('cis-(PPh\u2083)\u2082Pt\u00b2\u207a')).toBe('C36H30P2Pt 2+');
  });
  it('leaves a cluster or a metal hydride in square brackets unread, as it is without them', () => {
    for (const text of ['[Sn9]4-', '[ReH9]2-', '[C60]-', 'cis-Sn9\u2074\u207b'])
      expect(warnings(text, 0).join(' '), text).toContain("can't be read as chemistry");
    expect(labelGraph('[Sn9]4-', 0)).toBeNull();
  });
  it('counts a complex with ligands before the metal the same way, raised charge or not', () => {
    expect(count('(OAc)4(H2O)2Rh\u00b2\u207a')).toBe(count('(OAc)4(H2O)2Rh2+'));
    expect(count('(Cp)2(CO)4Fe\u00b2\u207a')).toBe(count('(Cp)2(CO)4Fe2+'));
    // (and one metal's own ligands are still counted: tris(bipyridine)ruthenium(II))
    expect(count('(bpy)3Ru\u00b2\u207a')).toBe(count('(bpy)3Ru2+'));
    expect(count('(bpy)3Ru2+')).toBe('Ru 2 18 bpyx3');
  });
  it('leaves a charge typed raised after a closing bracket where it is typed', () => {
    // (on the line its digit would count the ligands in the brackets before it)
    expect(formula('Pd(PPh3)\u00b2\u207a')).toBe('C18H15PPd 2+');
    expect(formula('[Fe(CN)5(H2O)]\u00b2\u207b')).toBe('C5H2FeN5O 2\u2212');
  });
  it('reads an amine written with a hyphen in its name, as it does without one', () => {
    expect(count('(Me2Ni-Pr)2Pd2+')).toBe(count('(Me2NiPr)2Pd2+'));
    expect(count('(Me2NiPr)2Pd2+')).toBe('Pd 2 12 N(iPr)Me2x2');
  });
  it('takes a label\u2019s own charge from a raised sign or an en dash, so it is not counted twice', () => {
    expect(labelCharge('(PPh3)2Pd\u00b2\u207a')).toBe(2);
    expect(labelCharge('(CO)4Fe2\u2013')).toBe(-2);
    expect(labelCharge('NO3\u207b')).toBe(-1);
  });
  it('leaves a metal dimer, a salt with a metal in its cation and a phosphine in their brackets', () => {
    // ([Rh(cod)Cl]2− is two units and one minus, not a charge of two (bracketCharge))
    expect(labelGraph('[Rh(cod)Cl]2-', 0)).toBeNull();
    // ([Cu(NH3)4]2SO4 in round brackets would be two coppers bonded to the sulfur, a sulfur with eight bonds:
    // it is left unread. Alone it is read as the formula of a compound, which says nothing of its own)
    expect(labelGraph('[Cu(NH3)4]2SO4', 0)).toBeNull();
    expect(warnings('[Cu(NH3)4]2SO4', 1).join(' ')).toContain("can't be read as chemistry");
    // (a phosphine's name read whole, as it is without the brackets: never platinum with butyls)
    expect(formula('[PtBu2Me]+')).toBe('C9H21Pt+');
    // (one symbol or one abbreviation in brackets is that element's ion or that group's)
    expect(formula('[Pr]\u00b3\u207a')).toBe('Pr 3+');
  });
  it('reads a long label in the time its length takes', () => {
    const many = 'PtBu'.repeat(20000);
    const started = Date.now();
    tokenize(many);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('what the second outside review of this group found', () => {
  function count(text: string): string {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
    const c = countElectrons(doc, id)[0];
    return c ? `${c.symbol} ${c.charge} ${c.electrons} ${c.ligands.map((l) => `${l.name}x${l.count}`).join('+')}` : 'null';
  }
  it('counts a neutral complex written with its metal last with its ligands', () => {
    // (no source needed: each count is the ligands' own, two phosphines of two electrons and five carbonyls of two)
    expect(count('(PPh3)2Pd')).toBe('Pd 0 14 PPh3x2');
    expect(count('(CO)5Cr')).toBe('Cr 0 16 COx5');
    // (only a charged one whose ligands fill more places than one metal takes is left uncounted, as before)
    expect(count('(OAc)4(H2O)2Rh2+')).toBe('Rh 0 9 ');
    expect(count('(OAc)4(H2O)2Rh\u00b2\u207a')).toBe('Rh 0 9 ');
  });

  it('leaves a cluster of an element that takes hydrogens unread, C60\u207b', () => {
    // (a chain of sixty carbons would carry 121 hydrogens the label never writes)
    expect(warnings('C60\u207b').join(' ')).toContain("can't be read as chemistry");
    // (a cluster of metal atoms with its sign raised on its own is still read as those atoms: it takes none)
    expect(warnings('Al13\u207b').join(' ')).not.toContain("can't be read as chemistry");
    expect(warnings('Au25\u207b').join(' ')).not.toContain("can't be read as chemistry");
  });

  it('reads PtBu after a metal as a phosphine only where three groups stand on the P', () => {
    const toks = (text: string) => tokenize(text).map((t) => t.text).join(',');
    // (PtBu3, PtBu2Me and PtBuMe2 are phosphines; PtBuMe, PtBuMe3 and PtBu3Me name none, so they are platinum)
    expect(toks('ClAuPtBu3')).toBe('Cl,Au,P,tBu');
    expect(toks('ClAuPtBu2Me')).toBe('Cl,Au,P,tBu,Me');
    expect(toks('ClAuPtBuMe2')).toBe('Cl,Au,P,tBu,Me');
    expect(toks('ClAuPtBuMe')).toBe('Cl,Au,Pt,Bu,Me');
    expect(toks('ClAuPtBuMe3')).toBe('Cl,Au,Pt,Bu,Me');
    expect(toks('ClAuPtBu3Me')).toBe('Cl,Au,Pt,Bu,Me');
  });

  it('writes an isocyanide on a main-group metal as the adduct it is', () => {
    // (the ate complex AlCl3(CNtBu) keeps its label: the charge is the metal's, not the isocyanide carbon's,
    // which is the convention main-group adducts are saved by. Only a transition metal's is M←C⁻≡N⁺–R)
    // (ten atoms: the aluminium, its three chlorines, and the isocyanide's carbon, nitrogen and four carbons)
    expect(labelGraph('AlCl3(CNtBu)', 0)?.atoms.length).toBe(10);
    expect(warnings('AlCl3(CNtBu)')).toEqual([]);
    expect(count('Ni(CNtBu)4')).toBe('Ni 0 18 tBuNCx4');
  });
});

describe('what the third outside review of this group found', () => {
  /** The metal, charge, electron count and ligands the Analysis panel counts for a label on its own. */
  function count(text: string): string {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text }).id; });
    const c = countElectrons(doc, id)[0];
    return c ? `${c.symbol} ${c.charge} ${c.electrons} ${c.ligands.map((l) => `${l.name}x${l.count}`).join('+')}` : 'null';
  }
  it('counts a ligand written before a raised charge as one ligand, not as its count', () => {
    // (pentaamminechlorocobalt(III), Co(III) d6 with six ligands: 18 electrons (Crabtree, The Organometallic
    // Chemistry of the Transition Metals, 6th ed., ch. 2). On the line the 2 of Cl²⁺ would count chlorides)
    expect(count('Co(NH3)5Cl\u00b2\u207a')).toBe('Co 2 18 NH3x5+Clx1');
  });
  it('counts no ligands for a complex of more than one metal, in brackets or not', () => {
    // (the ligands fill more places than one metal takes, so the metal is counted on its own, as the plain spelling is)
    for (const text of ['[(OAc)4(H2O)2Rh]2+', '(OAc)4(H2O)2Rh2+', '[(Cp)2(CO)4Fe]2+', 'Cp2(CO)4Fe\u00b2\u207a', '(Cp)2(CO)4Fe2+'])
      expect(count(text), text).not.toMatch(/x\d/);
    expect(count('Cp2(CO)4Fe\u00b2\u207a')).toBe(count('(Cp)2(CO)4Fe2+'));
    // (and one metal's own ligands are still counted, in square brackets too)
    expect(count('[Fe(CN)6]3-')).toBe('Fe -3 17 CNx6');
    expect(count('[Cu(MeCN)4]BF4')).toBe('Cu 1 18 MeCNx4');
  });
  it('tells a pyridine written as a formula from a ring ligand that bridges two metals', () => {
    // (hexakis(pyridine)ruthenium(II): d6 with six ligands, 18 electrons (Housecroft and Sharpe, chapter 22).
    // Its C5H5 is no cyclopentadienyl, so the label is one metal's and its brackets are read as the reading knows)
    expect(count('[Ru(NC5H5)6]2+')).toBe('Ru 2 18 NC5H5x6');
  });
});

describe('what the fourth outside review of this group found', () => {
  /** The metal, charge, electron count and ligands the Analysis panel counts for a label, with a charge set on the atom where `charge` says so. */
  function count(text: string, charge = 0): string {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text, charge }).id; });
    const c = countElectrons(doc, id)[0];
    return c ? `${c.symbol} ${c.charge} ${c.electrons} ${c.ligands.map((l) => `${l.name}x${l.count}`).join('+')}` : 'null';
  }
  it('leaves a raised charge raised after an abbreviation or a count, where the digits would count groups', () => {
    // (hexaamminecobalt(III) and pentaamminemethylcobalt(III), Co(III) d6 with six ligands each: 18 electrons
    // (Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., ch. 2). Written on the line the
    // 3 of NH3³⁺ would count ammines and the 2 of Me²⁺ methyls)
    expect(count('Co(NH3)5NH3³⁺')).toBe('Co 3 18 NH3x6');
    expect(count('Co(NH3)5Me²⁺')).toBe('Co 2 18 NH3x5+Mex1');
    // (and the charge of a metal's own symbol still comes down to the line, where no count follows it:
    // tetracarbonylferrate(−II), Fe(−II) d10 with four carbonyls, 18 electrons (Crabtree, ch. 2))
    expect(count('(CO)4Fe²⁻')).toBe('Fe -2 18 COx4');
  });
  it('reads a sign typed twice over as that charge', () => {
    // (the same tetracarbonylferrate, its 2− typed as two raised minus signs)
    expect(count('(CO)4Fe⁻⁻')).toBe('Fe -2 18 COx4');
    expect(labelCharge('(CO)4Fe⁻⁻')).toBe(-2);
  });
  it('reads a raised charge digit before a sign written on the line, and an en dash typed twice', () => {
    // (the same tetracarbonylferrate, 2−, however its digit and its sign are typed)
    for (const text of ['(CO)4Fe²-', '(CO)4Fe²−', '(CO)4Fe²–', '(CO)4Fe⁻⁻', '(CO)4Fe2-'])
      expect(labelCharge(text), text).toBe(-2);
    expect(labelCharge('SO4––')).toBe(-2);
    // (and raised digits that write no charge still count atoms)
    expect(labelCharge('Co(NH3)5Cl²⁺')).toBe(2);
  });
  it('counts a complex whose metal is neither first nor last in its brackets', () => {
    // (chlorobis(triphenylphosphine)palladium(II): Pd(II) d8 with two phosphines and a chloride, 14 electrons
    // (Crabtree, ch. 2); and the cisplatin-like Pt(IV) ammine chloride, d6 with six ligands, 18 electrons)
    expect(count('[(PPh3)2PdCl]+')).toBe('Pd 1 14 PPh3x2+Clx1');
    expect(count('[(NH3)4PtCl2]2+')).toBe(count('[Pt(NH3)4Cl2]2+'));
  });
  it('counts a bracketed complex whose charge is set with the Charge tool', () => {
    // (bis(triphenylphosphine)palladium(II), d8 with two phosphines: 12 electrons (Crabtree, ch. 2))
    expect(count('[(PPh3)2Pd]', 2)).toBe('Pd 2 12 PPh3x2');
    expect(count('[(PPh3)2Pd]', 2)).toBe(count('(PPh3)2Pd', 2));
    // (and the paddlewheel's four bridging carboxylates are two metals' however the axial ligands are written)
    expect(count('[(OAc)4(H2O)2Rh]', 2)).toBe('null');
    expect(count('(H2O)2(OAc)4Rh2+')).not.toMatch(/x\d/);
  });
  it('leaves an ion of a few atoms in square brackets unread, as it is without them', () => {
    // (a carbon dioxide radical anion and a dichloride: no reading draws them, so neither spelling is read)
    for (const text of ['[CO2]-', '[Cl2]-', 'Cl2⁻'])
      expect(warnings(text).join(' '), text).toContain('can\'t be read as chemistry');
  });
  it('takes a geometry off a complex only, not off a phosphine or an amine whose letters spell a metal', () => {
    // (tri-tert-butylphosphine, P(C4H9)3 = C12H27P: the Pt of its PtBu is the P of the phosphine, so a cis- before
    // it names no complex's geometry and is not dropped; the label is left unread instead of read without it)
    expect(formula('PtBu3')).toBe('C12H27P');
    for (const text of ['cis-PtBu3', 'cis-CH=CHPtBu2'])
      expect(warnings(text).join(' '), text).toContain('can\'t be read as chemistry');
    // (and a complex still has its geometry taken off: trans-dichlorobis(triphenylphosphine)palladium(II))
    expect(formula('trans-PdCl2(PPh3)2')).toBe('C36H30Cl2P2Pd');
    // (ammonium hexachloroplatinate, (NH4)2PtCl6: the brackets round the ammonium are the salt's, so the
    // nitrogen keeps its four bonds and no bond is drawn to the platinum)
    expect(warnings('[NH4]2PtCl6').join(' ')).not.toMatch(/5 bonds/);
  });
});
