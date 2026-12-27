// @vitest-environment jsdom
//
// Coordinators batch #1001 (structure chemistry lows): charged and deuterated labels, metal labels
// in the electron count, query atoms, Expand Label and more.
import { describe, expect, it } from 'vitest';
import { addNicknames, labelGraph, labelOverValent, removeNickname, styleLabel } from '../src/chem/labels';
import { Doc, isMetalAtom } from '../src/model';
import { countElectrons, genericMetalNotes, roman } from '../src/chem/electrons';
import { electronsHtml } from '../src/ui/analysis-panel';
import { labelTip } from '../src/chem/label-tip';
import { isMetalLabel, leadingMetal } from '../src/chem/elements';
import { expandInPlace } from '../src/chem/expand';
import { cxLeftOutNote, cxSmilesLeftOut } from '../src/chem/reaction-io';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlDrawing, pasteDrawing, pastedElementListNote, setPasteFallback } from '../src/io/clipboard';

/** A metal of atomic number z with ligand atoms round it: [label or null, bond order, element, charge]. */
function complex(z: number, ligs: [string | null, number, number, number?][]) {
  const doc = new Doc();
  const m = doc.edit('m', () => {
    const metal = doc.addAtom(0, 0, z);
    ligs.forEach(([label, order, lz, q], i) => {
      const a = doc.addAtom(20 * Math.cos(i), 20 * Math.sin(i), lz, { ...(label ? { label } : {}), charge: q ?? 0 });
      doc.addBond(metal.id, a.id, order);
    });
    return metal.id;
  });
  return { doc, m };
}

describe('charged and deuterated chain labels (from #999)', () => {
  // A carbenium ion's charged carbon has three bonds (IUPAC Gold Book, "carbenium ion"); a neutral
  // carbon four; deuterium, like hydrogen, one. The ethyl cation C2H5+ is CH3–CH2+, and the
  // pentadeuterioethyl group C2D5 is CD3–CD2– (IUPAC 2013 Recommendations, P-82, isotopically
  // substituted compounds): two D on the carbon that joins, three on the other.
  const dOn = (label: string, ext: number) => {
    const g = labelGraph(label, ext)!;
    return g.atoms.map((a, i) => a.z === 6 ? g.bonds.filter((b) => (b.a === i || b.b === i) && g.atoms[b.a === i ? b.b : b.a].z === 1).length : -1).filter((n) => n >= 0);
  };
  it('reads C2H5+ and H5C2+ on their own as the ethyl cation, not over-valent', () => {
    for (const l of ['C2H5+', 'H5C2+']) {
      expect(labelOverValent(l, 0), l).toEqual([]);
      const g = labelGraph(l, 0)!;
      expect(g.atoms.map((a) => [a.z, a.hCount ?? 0, a.charge]).sort(), l).toEqual([[6, 2, 1], [6, 3, 0]]);
    }
  });
  it('reads C2D5 as CD2CD3, not five D on one carbon', () => {
    expect(labelOverValent('C2D5', 1)).toEqual([]);
    expect(dOn('C2D5', 1)).toEqual([2, 3]);
    expect(labelOverValent('C3D7', 1)).toEqual([]);
    expect(dOn('C3D7', 1)).toEqual([2, 2, 3]);
    expect(labelOverValent('OC2D5', 1)).toEqual([]);
  });
  it('does not read a ring or an unsaturated group written with D (C6D5, C6D6, C3D5) as a chain with room left', () => {
    // pentadeuteriophenyl C6D5 and benzene-d6 C6D6 are rings (IUPAC 2013 Recommendations, P-82);
    // as a chain of six carbons they would have 13 and 14 places, not 5 and 6: the label is still
    // marked, as it was, not read quietly as a hexyl with hydrogens missing
    for (const l of ['C6D6', 'C3D5']) expect(labelOverValent(l, 1), l).not.toEqual([]);
    // (C6D5 is that ring since: six carbons with a bond more than a chain has, and a D on each but the first)
    expect(labelOverValent('C6D5', 1)).toEqual([]);
    expect(dOn('C6D5', 1)).toEqual([0, 1, 1, 1, 1, 1]);
    const ring = labelGraph('C6D5', 1)!, c = new Set(ring.atoms.flatMap((a, i) => (a.z === 6 ? [i] : [])));
    expect([c.size, ring.bonds.filter((b) => c.has(b.a) && c.has(b.b)).length]).toEqual([6, 6]);
    // (nor is C6D11 a hexyl: it is the cyclohexyl C6H11 is, a ring of six carbons with a D on the first and two on each of the rest)
    expect(labelOverValent('C6D11', 1)).toEqual([]);
    expect(dOn('C6D11', 1)).toEqual([1, 2, 2, 2, 2, 2]);
    const cy = labelGraph('C6D11', 1)!, k = new Set(cy.atoms.flatMap((a, i) => (a.z === 6 ? [i] : [])));
    expect([k.size, cy.bonds.filter((b) => k.has(b.a) && k.has(b.b)).length]).toEqual([6, 6]);
  });
  it('reads a label written with its deuteriums first (D5C2) as C2D5 is read, or not at all, never with deuteriums bonded to nothing', () => {
    // bonded, D5C2 and D7C3 are CD2CD3 and CD2CD2CD3 (sources above); on its own D5C2+ is the ethyl
    // cation, CD3–CD2+, and D6C2 ethane-d6, CD3–CD3
    expect(dOn('D5C2', 1)).toEqual([2, 3]);
    expect(dOn('D7C3', 1)).toEqual([2, 2, 3]);
    expect(dOn('D5C2+', 0).sort()).toEqual([2, 3]);
    expect(labelGraph('D5C2+', 0)!.atoms.map((a) => a.charge).filter(Boolean)).toEqual([1]);
    expect(dOn('D6C2', 0)).toEqual([3, 3]);
    for (const l of ['D5C2', 'D7C3', 'D5C2+', 'D5C2-', 'D6C2', 'D5C6', 'D3C2', 'D5C2O', 'T5C2']) {
      const g = labelGraph(l, 0);
      for (const [i, a] of (g?.atoms ?? []).entries()) if (a.z === 1) expect(g!.bonds.filter((b) => b.a === i || b.b === i), l).toHaveLength(1);
    }
    for (const l of ['D5C2', 'D7C3', 'D5C6']) expect(labelGraph(l, 0), l).toBeNull();
  });
});

describe('a charge typed in a ligand label is counted as a drawn one (from #999)', () => {
  it('reads permanganate with its O− typed as text as Mn(VII), charge −1, as when the charge is drawn', () => {
    // permanganate MnO4−: manganese(VII) (Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed.,
    // 1997, ch. 24); each O counted as an oxide, as the drawn O⁻ is
    const drawn = complex(25, [['O', 2, 8], ['O', 2, 8], ['O', 2, 8], ['O', 1, 8, -1]]);
    const want = countElectrons(drawn.doc, drawn.m)[0];
    expect([want.oxidation, want.charge]).toEqual([7, -1]);
    for (const typed of ['O-', 'O−']) {
      const { doc, m } = complex(25, [['O', 2, 8], ['O', 2, 8], ['O', 2, 8], [typed, 1, 8]]);
      const c = countElectrons(doc, m)[0];
      expect([c.oxidation, c.charge, c.x, c.electrons], typed).toEqual([7, -1, want.x, want.electrons]);
    }
  });
  it('reads N− typed as text as the label N with the charge drawn, with no hydrogen', () => {
    // (no source needed: the same atom two ways) a label N says the atom has no hydrogens, typed
    // with its charge or drawn with it alike; an unlabelled N⁻ has the hydrogen its valence gives, NH⁻
    const drawn = complex(46, [['Cl', 1, 17], ['Cl', 1, 17], ['N', 1, 7, -1]]);
    const want = countElectrons(drawn.doc, drawn.m)[0];
    for (const typed of ['N-', 'N−']) {
      const { doc, m } = complex(46, [['Cl', 1, 17], ['Cl', 1, 17], [typed, 1, 7]]);
      const c = countElectrons(doc, m)[0];
      expect([c.oxidation, c.charge, c.x, c.electrons], typed).toEqual([want.oxidation, want.charge, want.x, want.electrons]);
    }
  });
});

describe('a number typed too large to be a charge', () => {
  it('is not read as one, and an oxidation state no metal has is written in digits', () => {
    // (a molfile's atom charge is −15 to +15: BIOVIA CTfile Formats, M  CHG)
    for (const typed of ['O100-', 'O16-']) {
      const { doc, m } = complex(25, [[typed, 1, 8]]);
      expect(countElectrons(doc, m)[0].charge, typed).toBe(0);
    }
    expect(countElectrons(...(({ doc, m }) => [doc, m] as const)(complex(25, [['O2-', 1, 8]])))[0].charge).toBe(-2);
    expect([roman(-4), roman(8), roman(-1000)]).toEqual(['−IV', 'VIII', '−1000']);
  });
});

describe('metal labels with anions and ligands written out (from #994 and #1004)', () => {
  const alone = (label: string) => {
    const doc = new Doc();
    const m = doc.edit('m', () => doc.addAtom(0, 0, 6, { label }).id);
    return countElectrons(doc, m)[0];
  };
  it('reads PdOCOCH3, PdOOH and PdSO4 as one acetate, hydroperoxide or sulfate, not atom by atom', () => {
    // acetate CH3CO2− and hydroperoxide HOO− are one X each, sulfate SO4²− two (IUPAC Nomenclature of
    // Inorganic Chemistry, 2005, IR-8 and Table IX): Pd(I), Pd(I) and palladium(II) sulfate
    for (const [label, x, ox] of [['PdOCOCH3', 1, 1], ['PdO2CCH3', 1, 1], ['PdOOH', 1, 1], ['PdSO4', 2, 2], ['Pd(SO4)', 2, 2], ['Pd(OCOCH3)2', 2, 2]] as const) {
      const c = alone(label);
      expect([c.ligands.length, c.x, c.oxidation], label).toEqual([1, x, ox]);
    }
  });
  it('reads a hydrogen oxoanion or a written-out triflate after a metal as one anion, not a hydride beside it', () => {
    // hydrogen sulfate HSO4−, hydrogen carbonate HCO3− and dihydrogen phosphate H2PO4− are one X,
    // hydrogen phosphate HPO4²− two, triflate CF3SO3− one (IUPAC Nomenclature of Inorganic
    // Chemistry, 2005, IR-8 and Table IX): Pd(I), Pd(I), Pd(I), Pd(II) and Pd(I)
    for (const [label, x, ox] of [['PdHSO4', 1, 1], ['PdSO4H', 1, 1], ['PdHCO3', 1, 1], ['PdCO3H', 1, 1], ['PdH2PO4', 1, 1], ['PdPO4H2', 1, 1], ['PdHPO4', 2, 2], ['PdOSO2CF3', 1, 1], ['Pd(HSO4)2', 2, 2]] as const) {
      const c = alone(label);
      expect([c.ligands.length, c.x, c.oxidation], label).toEqual([1, x, ox]);
    }
  });
  it('gives PdCl2(NCMe)2 and Cu(HMPA) their ligands\' formulas', () => {
    // acetonitrile C2H3N (PubChem CID 6342) and hexamethylphosphoramide C6H18N3OP (PubChem CID 12679),
    // each a neutral ligand keeping all its hydrogens, as PdCl2(MeCN)2 does
    expect(labelTip('PdCl2(NCMe)2', [1])?.formula).toBe('C4H6Cl2N2Pd');
    expect(labelTip('PdCl2(NCCH3)2', [1])?.formula).toBe('C4H6Cl2N2Pd');
    expect(labelTip('Cu(HMPA)', [1])?.formula).toBe('C6H18CuN3OP');
    // (NCMe3) is a tert-butylimido, N–C(CH3)3, not acetonitrile: W(NCMe3)2 reads as W(NtBu)2 does
    // (tert-butyl, C(CH3)3: IUPAC 2013 Recommendations, P-29.6), with no C≡N
    expect(labelTip('W(NCMe3)2', [0])?.formula).toBe(labelTip('W(NtBu)2', [0])?.formula);
    expect(labelGraph('W(NCMe3)2', 0)!.bonds.some((b) => b.order === 3)).toBe(false);
    // (HMPA gives the metal a lone pair: an L ligand, as DMSO and DMF are)
    expect([alone('CuI(HMPA)').l, alone('CuI(HMPA)').oxidation]).toEqual([1, 1]);
  });
});

describe('acetonitrile written from its N in a metal label is a neutral ligand everywhere (from #994)', () => {
  // acetonitrile gives a metal its N's lone pair, an L ligand: PdCl2(MeCN)2 is palladium(II), d8,
  // 16 electrons (Green, J. Organomet. Chem. 1995, 500, 127; Miessler, Fischer and Tarr, Inorganic
  // Chemistry, 5th ed., section 13.3.3)
  const alone = (label: string) => {
    const doc = new Doc();
    const id = doc.edit('m', () => doc.addAtom(0, 0, 6, { label }).id);
    return { doc, id };
  };
  it('counts PdCl2(NCCH3)2 as Pd(II) with 16 electrons, as PdCl2(NCMe)2', () => {
    for (const label of ['PdCl2(NCMe)2', 'PdCl2(NCCH3)2', 'PdCl2(NCMe)(NCCH3)']) {
      const { doc, id } = alone(label), c = countElectrons(doc, id)[0];
      expect([c.oxidation, c.l, c.x, c.electrons], label).toEqual([2, 2, 2, 16]);
    }
  });
  it('saves both nitriles by coordination bonds from their N, never a four-valent neutral N', () => {
    // (V3000 bond type 9, coordination, from the donor to the metal: BIOVIA CTfile Formats)
    for (const label of ['PdCl2(NCMe)2', 'PdCl2(NCCH3)2']) {
      const { doc } = alone(label);
      const mb = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
      expect(mb.match(/^M {2}V30 \d+ 9 \d+ 1$/gm), label).toHaveLength(2);
      expect(mb.replaceAll(label, ''), label).toBe((() => { const d = alone('PdCl2(MeCN)2').doc; return toMolfile(d, d.atoms.keys(), '', { files: true }).molblock.replaceAll('PdCl2(MeCN)2', ''); })());
    }
  });
});

describe('an oxide beside an anion written out keeps its two X (from #1473)', () => {
  it('counts VOSO4 as V(IV) and TiOSO4 as Ti(IV)', () => {
    // vanadyl sulfate is vanadium(IV) and titanyl sulfate titanium(IV) (Greenwood & Earnshaw,
    // Chemistry of the Elements, 2nd ed., 1997, ch. 22 and 21)
    for (const label of ['VOSO4', 'VO(SO4)', 'TiOSO4']) {
      const doc = new Doc();
      const id = doc.edit('m', () => doc.addAtom(0, 0, 6, { label }).id);
      const c = countElectrons(doc, id)[0];
      expect([c.oxidation, c.x], label).toEqual([4, 4]);
    }
  });
});

describe('a generic metal written with ligands says why it is not counted (from #945)', () => {
  it('notes MCl2, M(PPh3)4 and [M]Cl2, and no abbreviation starting with M', () => {
    // (no source needed: M is a generic metal, which names no element to count)
    const doc = new Doc();
    const ids = doc.edit('m', () => ['MCl2', 'M(PPh3)4', '[M]Cl2', 'Me', 'Mes', 'MOM', 'M'].map((label, i) => doc.addAtom(40 * i, 0, 6, { label }).id));
    const notes = genericMetalNotes(doc, ids);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toContain('MCl2');
    expect(electronsHtml([], notes)).toContain('Electron count');
    expect(electronsHtml([], [])).toBe('');
  });
  it('gives no note for organic labels that start with M', () => {
    // MOM ether (methoxymethyl), MEM ether (2-methoxyethoxymethyl), mCPBA (3-chloroperbenzoic
    // acid), MTBE (methyl tert-butyl ether), molecular sieves (MS): no metal in any (Greene's
    // Protective Groups in Organic Synthesis, 5th ed., 2014; IUPAC Gold Book)
    const doc = new Doc();
    const ids = doc.edit('m', () => ['MOMO', 'MEMO', 'MOMCl', 'MCPBA', 'MTBE', 'MS', 'MMTr', 'MIDA', 'MOPS', 'MPS', 'MOF'].map((label, i) => doc.addAtom(40 * i, 0, 6, { label }).id));
    expect(genericMetalNotes(doc, ids)).toEqual([]);
  });
  it('notes ligands with R groups in them, M(PR3)4, M(OR)2 and MPR3', () => {
    const doc = new Doc();
    const ids = doc.edit('m', () => ['M(PR3)4', 'M(OR)2', 'M(NR2)4', "M(OR')2", 'MPR3', 'MCl', 'MOAc', 'MOH', 'MCH3'].map((label, i) => doc.addAtom(40 * i, 0, 6, { label }).id));
    expect(genericMetalNotes(doc, ids)).toHaveLength(9);
  });
});

describe('NiPr2 and PtBu in brackets of their own are the amino and phosphino groups (from #996)', () => {
  it('reads [NiPr2], (NiPr2) and [PtBu3] as N and P, in the label reader and as no metal label', () => {
    // diisopropylamino N(iPr)2 and tri-tert-butylphosphine P(tBu)3 (IUPAC 2013 Recommendations,
    // P-62 amines and P-68.3 phosphanes): an N or a P, not nickel with praseodymium or platinum
    for (const [label, z] of [['[NiPr2]', 7], ['(NiPr2)', 7], ['[NiBu2]', 7], ['[PtBu3]', 15], ['(PtBu3)', 15]] as const) {
      expect(isMetalLabel(label), label).toBe(false);
      expect(leadingMetal(label), label).toBeNull();
    }
    // (the label reader reads round brackets as a group: Pd(NiPr2)2 and Pd(PtBu3)2)
    for (const [label, z] of [['Pd(NiPr2)2', 7], ['Pd(PtBu3)2', 15]] as const) {
      expect(labelGraph(label, 0)!.atoms.map((a) => a.z), label).toContain(z);
      expect(labelGraph(label, 0)!.atoms.map((a) => a.z), label).not.toContain(z === 7 ? 28 : 78);
    }
    // (nickel and platinum written in brackets on their own, or with ligands after them, still are)
    expect(isMetalLabel('[Ni]Cl2')).toBe(true);
    expect(isMetalLabel('L2NiPr2')).toBe(true);
  });
  it('keeps the metal of a label with the ligands written first, (PtBu3)2Pd', () => {
    // bis(tri-tert-butylphosphine)palladium(0): d10, 14 electrons (two L on group 10)
    for (const label of ['(PtBu3)2Pd', '(PtBu3)2PdCl2', '(NiPr2)3Mo']) {
      const doc = new Doc();
      const id = doc.edit('m', () => doc.addAtom(0, 0, 6, { label }).id);
      expect(isMetalAtom(doc.atoms.get(id)), label).toBe(true);
      if (label === '(PtBu3)2Pd') expect([countElectrons(doc, id)[0].oxidation, countElectrons(doc, id)[0].electrons]).toEqual([0, 14]);
    }
  });
  it('reads a bracketed nickel complex as nickel, and a charged phosphine as phosphorus', () => {
    for (const label of ['[NiBu2(PPh3)2]', '[NiPr2(PPh3)2]']) expect([isMetalLabel(label), leadingMetal(label)], label).toEqual([true, 28]);
    for (const label of ['[PtBu3+]', '[PtBu3]+', '(NiPr2)2PtBu']) expect([isMetalLabel(label), leadingMetal(label)], label).toEqual([false, null]);
  });
});

describe('Expand Label in place puts no hydrogen on an atom close by (from #996)', () => {
  it('keeps the hydrogen an aluminum label is given off a nearby atom it has no bond to', () => {
    // (no source needed: where a drawn hydrogen goes, not a chemistry value) an AlH label with two
    // bonds, and a lithium drawn just where the one free direction is
    const doc = new Doc();
    const L = doc.style.bondLength;
    let al = 0, li = 0;
    doc.edit('Build', () => {
      const x = doc.addAtom(0, 0, 6, { label: 'AlH' });
      const p = doc.addAtom(L, 0), q = doc.addAtom(L * Math.cos(2 * Math.PI / 3), L * Math.sin(2 * Math.PI / 3));
      doc.addBond(x.id, p.id, 1); doc.addBond(x.id, q.id, 1);
      li = doc.addAtom(0.9 * L * Math.cos(4 * Math.PI / 3), 0.9 * L * Math.sin(4 * Math.PI / 3), 3, { charge: 1 }).id;
      al = x.id;
    });
    // the chemistry engine's molfile for the head atom, Al with valence 1 left for its hydrogen
    const mb = `\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 Al  0  0  0  0  0  1  0  0  0  0  0  0\nM  END\n`;
    doc.edit('Expand Label', () => expandInPlace(doc, al, mb));
    const lith = doc.atoms.get(li)!;
    const hs = [...doc.atoms.values()].filter((x) => x.z === 1);
    expect(hs).toHaveLength(1);
    expect(Math.hypot(hs[0].x - lith.x, hs[0].y - lith.y)).toBeGreaterThan(L / 2);
  });
});

describe('CXSMILES fields a drawing has no place for are all named (from #1089)', () => {
  it('names atom properties and fields the reader does not know, and nothing for the fields kept', () => {
    // (no source needed: field names of the CXSMILES format, not chemistry values)
    expect(cxSmilesLeftOut('atomProp:0.note.first')).toEqual(['atom properties']);
    expect(cxSmilesLeftOut('a:1,zz:3')).toEqual(['field zz']);
    expect(cxLeftOutNote('CCO |zz:1|')).toMatch(/CXSMILES field zz was left out, as a drawing cannot show it,/);
    expect(cxLeftOutNote('CCO |zz:1,yy:2|')).toMatch(/fields zz, yy were left out, as a drawing cannot show them,/);
    // (coordinates, labels, radicals, stereo groups and wedges are read, so nothing is said; the
    // atom numbers after a comma belong to the field before them)
    expect(cxSmilesLeftOut('(0,0,;1,0,),$R1;;$,^1:0,&1:1,2,o2:3,4,wU:1.0,c:2')).toEqual([]);
    expect(cxSmilesLeftOut('Sg:n:1,2::ht,LN:1:1.3')).toEqual(['S-groups (polymer brackets, data)', 'link nodes']);
  });
  it('reads a comma inside a field\'s value as part of that value, not a field of its own', () => {
    // (no source needed: CXSMILES field syntax) an atom property and a data S-group whose values hold commas
    expect(cxSmilesLeftOut('atomProp:0.note.a,b')).toEqual(['atom properties']);
    expect(cxSmilesLeftOut('SgD::note:hello, world')).not.toContainEqual(expect.stringMatching(/^fields?/));
    // (a long unknown name is shortened in the note)
    expect(cxSmilesLeftOut(`${'q'.repeat(60)}:1`)).toEqual([`field ${'q'.repeat(20)}…`]);
  });
});

describe('pasting a copy with a stereo abbreviation says what opening it says (from #994)', () => {
  it('notes the abbreviation whose group has stereochemistry on paste, as on opening the file', () => {
    // (no source needed: the note a paste gives, not a chemistry value) a label with its group's
    // configuration, (S)-1-phenylethyl written with @@ as in the tests of #795
    const doc = new Doc();
    doc.edit('Build', () => { const c = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label: 'Xq', group: '[C@@H](C)c1ccccc1' }); doc.addBond(c.id, l.id, 1); });
    const text = writeCdxml(doc);
    expect((readCdxml(text).stats.notes ?? []).join(' ')).toMatch(/“Xq” in this file has stereochemistry/);
    const note = pastedElementListNote(cdxmlDrawing(text));
    expect(note).toMatch(/“Xq” in this copy has stereochemistry/);
  });
  it('notes an abbreviation whose inner fragment has stereochemistry on paste, as on opening the file', () => {
    // (no source needed: the note a paste gives) a ChemDraw-style abbreviation node holding its
    // group as an inner fragment, with an R descriptor on one of its atoms (CDX SDK,
    // Atom_CIPStereochemistry), built here by hand
    const text = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="10"><n id="11" p="10 10"/>'
      + '<n id="12" p="24 10" NodeType="Nickname"><fragment id="20"><n id="21" p="24 10" AS="R"/><n id="22" p="34 10"/><n id="24" p="24 20" Element="8"/><b id="23" B="21" E="22"/><b id="25" B="21" E="24"/></fragment>'
      + '<t p="20 14"><s font="3" size="10" face="96">Xq</s></t></n><b id="13" B="11" E="12"/></fragment></page></CDXML>';
    expect((readCdxml(text).stats.notes ?? []).join(' ')).toMatch(/“Xq” in this file has stereochemistry in its group, which isn't kept/);
    expect(pastedElementListNote(cdxmlDrawing(text))).toMatch(/“Xq” in this copy has stereochemistry in its group, which isn't kept/);
  });
  it('says it too when a paste falls back to the CDXML copied beside the drawing', async () => {
    // (no source needed: the note a paste gives)
    const doc = new Doc();
    doc.edit('Build', () => { const c = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label: 'Xq', group: '[C@@H](C)c1ccccc1' }); doc.addBond(c.id, l.id, 1); });
    const text = writeCdxml(doc), into = new Doc();
    setPasteFallback(doc, async () => cdxmlDrawing(text));
    let first = true;
    const got = await pasteDrawing(into, doc, () => ({ x: 0, y: 0 }), () => { if (first) { first = false; throw new Error('broken'); } });
    expect('sel' in got && got.note).toMatch(/its CDXML copy was pasted instead\.$/);
    // (said once, after the note: the paste shows both)
    expect('sel' in got && got.listNote).toMatch(/“Xq” in this copy has stereochemistry/);
  });
  it('notes on paste a copy abbreviation kept for another group than the person\'s own of that name', () => {
    // (no source needed: the note a paste gives) the copy's Xq is an ethyl, the person's own a propyl
    const doc = new Doc();
    doc.edit('Build', () => { const c = doc.addAtom(0, 0, 17), l = doc.addAtom(20, 0, 6, { label: 'Xq', group: 'CC' }); doc.addBond(c.id, l.id, 1); });
    const text = writeCdxml(doc);
    addNicknames({ Xq: 'CCC' });
    try {
      expect(pastedElementListNote(cdxmlDrawing(text))).toMatch(/This copy uses “Xq” for a different group from your abbreviation “Xq”/);
    } finally { removeNickname('Xq'); }
  });
});

describe('restyling a label compares groups by a Kekulé form and their hydrogens (from #1004)', () => {
  it('lets a look change the dash of an abbreviation whose other spelling is the same group written another way', () => {
    // 2-tert-butylnaphthalene's naphthyl, written aromatic and with alternating bonds, and a
    // tert-butyl with one methyl's hydrogens written out: the same groups (no source needed: two
    // spellings of one SMILES, OpenSMILES 3.5 aromaticity and 3.1 hydrogens)
    const own = { tBuNq: 'c1ccc2cc(C(C)(C)C)ccc2c1', 't-BuNq': 'C1=CC=C2C=C(C(C)(C)C)C=CC2=C1', tBuMeq: 'CC(C)(C)C', 't-BuMeq': 'CC([CH3])(C)C' };
    addNicknames(own);
    try {
      expect(styleLabel('tBuNq', undefined, 'dash').label).toBe('t-BuNq');
      expect(styleLabel('t-BuNq', undefined, 'plain').label).toBe('tBuNq');
      expect(styleLabel('tBuMeq', undefined, 'dash').label).toBe('t-BuMeq');
    } finally { for (const n of Object.keys(own)) removeNickname(n); }
  });
  it('keeps a meta and a para isomer apart, and takes an N-pyrrolyl written either way as one group', () => {
    // 3- and 4-tert-butylphenyl, one aromatic and one with alternating bonds and a written H:
    // position isomers; and a tert-butyl-N-pyrrolyl in both spellings (OpenSMILES 3.5)
    const own = { tBuArq: 'c1cc(C(C)(C)C)ccc1', 't-BuArq': 'C1=[CH]C=C(C(C)(C)C)C=C1', tBuPyq: 'n1cc(C(C)(C)C)cc1', 't-BuPyq': 'N1C=C(C(C)(C)C)C=C1' };
    addNicknames(own);
    try {
      expect(styleLabel('tBuArq', undefined, 'dash').label).toBe('tBuArq');
      expect(styleLabel('t-BuArq', undefined, 'plain').label).toBe('t-BuArq');
      expect(styleLabel('tBuPyq', undefined, 'dash').label).toBe('t-BuPyq');
    } finally { for (const n of Object.keys(own)) removeNickname(n); }
  });
});

describe('a bridging acetate label is LX over its two metals (from #1004)', () => {
  it('gives one metal X and the other L, as a bridging Cl does', () => {
    // A μ-acetate bonded to two metals by its two O (κO:κO′) is a three-electron LX ligand shared
    // between them, as a μ-halide is: X to one metal, L to the other (Green, J. Organomet. Chem.
    // 1995, 500, 127, the covalent bond classification of bridging ligands)
    for (const label of ['OAc', 'AcO', 'Cl']) {
      const doc = new Doc();
      const pd = doc.edit('m', () => { const a = doc.addAtom(0, 0, 46), b = doc.addAtom(60, 0, 46), o = doc.addAtom(30, 20, 8, { label }); doc.addBond(a.id, o.id, 1); doc.addBond(b.id, o.id, 1); return a.id; });
      const cs = countElectrons(doc, pd);
      expect(cs.map((c) => [c.l, c.x]).sort(), label).toEqual([[0, 1], [1, 0]]);
    }
  });
  it('counts each drawn OAc− against the metal it is X to: two between two Pd2+ leave both Pd(II)', () => {
    // palladium(II) acetate's Pd2(μ-OAc)2 unit: every Pd is Pd(II) (Greenwood & Earnshaw, 2nd ed.,
    // 1997, ch. 27)
    const doc = new Doc();
    const pd = doc.edit('m', () => {
      const a = doc.addAtom(0, 0, 46, { charge: 2 }), b = doc.addAtom(60, 0, 46, { charge: 2 });
      for (const y of [20, -20]) { const o = doc.addAtom(30, y, 8, { label: 'OAc', charge: -1 }); doc.addBond(a.id, o.id, 1); doc.addBond(b.id, o.id, 1); }
      return a.id;
    });
    const cs = countElectrons(doc, pd);
    expect(cs.map((c) => [c.oxidation, c.l, c.x, c.charge])).toEqual([[2, 1, 1, 1], [2, 1, 1, 1]]);
    expect(cs.flatMap((c) => c.notes)).toEqual([]);
  });
});

describe('a C=C in a label with two of one larger group on an end is not marked either (from #1002)', () => {
  const either = (label: string) => {
    const d = new Doc();
    d.edit('a', () => { const c = d.addAtom(0, 0); const x = d.addAtom(30, 0, 6, { label }); d.addBond(c.id, x.id, 1); });
    // (a bond line of the molfile with order 2 and stereo 3, "either cis or trans": BIOVIA CTfile Formats, V2000 bond block)
    return toMolfile(d, d.atoms.keys()).molblock.split('\n').some((s) => /^\s*\d+\s+\d+\s+2\s+3/.test(s));
  };
  it('reads CH=CEt2, CH=CPh2 and CH=C(OMe)2 as having no cis or trans, as CH=CMe2', () => {
    // a C=C with two identical groups on one of its carbons has no E/Z isomers (IUPAC Gold Book,
    // "cis, trans"; IUPAC 2013 Recommendations P-93.5.1.4.1): 2-ethylbut-1-enyl, 2,2-diphenylethenyl
    for (const l of ['CH=CMe2', 'CH=CEt2', 'CH=CPh2', 'CH=C(OMe)2', 'CH=C(Et)CH2CH3']) expect(either(l), l).toBe(false);
    // (two different groups on it still may be either)
    for (const l of ['CH=CMeEt', 'CH=CPhMe', 'CH=CHMe']) expect(either(l), l).toBe(true);
  });
});
