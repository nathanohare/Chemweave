// @vitest-environment jsdom
//
// Coordinators batch #1001 (structure chemistry lows): charged and deuterated labels, metal labels
// in the electron count, query atoms, Expand Label and more.
import { describe, expect, it } from 'vitest';
import { addNicknames, labelGraph, labelOverValent, removeNickname, styleLabel } from '../src/chem/labels';
import { Doc } from '../src/model';
import { countElectrons, genericMetalNotes } from '../src/chem/electrons';
import { electronsHtml } from '../src/ui/analysis-panel';
import { labelTip } from '../src/chem/label-tip';
import { isMetalLabel, leadingMetal } from '../src/chem/elements';
import { expandInPlace } from '../src/chem/expand';
import { cxLeftOutNote, cxSmilesLeftOut } from '../src/chem/reaction-io';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';
import { readCdxml } from '../src/io/cdxml';
import { cdxmlDrawing, pastedElementListNote } from '../src/io/clipboard';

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
  it('gives PdCl2(NCMe)2 and Cu(HMPA) their ligands\' formulas', () => {
    // acetonitrile C2H3N (PubChem CID 6342) and hexamethylphosphoramide C6H18N3OP (PubChem CID 12679),
    // each a neutral ligand keeping all its hydrogens, as PdCl2(MeCN)2 does
    expect(labelTip('PdCl2(NCMe)2', [1])?.formula).toBe('C4H6Cl2N2Pd');
    expect(labelTip('PdCl2(NCCH3)2', [1])?.formula).toBe('C4H6Cl2N2Pd');
    expect(labelTip('Cu(HMPA)', [1])?.formula).toBe('C6H18CuN3OP');
    // (HMPA gives the metal a lone pair: an L ligand, as DMSO and DMF are)
    expect([alone('CuI(HMPA)').l, alone('CuI(HMPA)').oxidation]).toEqual([1, 1]);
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
    expect(cxSmilesLeftOut('a:1,zz:3')).toEqual(['fields zz']);
    expect(cxLeftOutNote('CCO |zz:1|')).toMatch(/fields zz were left out/);
    // (coordinates, labels, radicals, stereo groups and wedges are read, so nothing is said; the
    // atom numbers after a comma belong to the field before them)
    expect(cxSmilesLeftOut('(0,0,;1,0,),$R1;;$,^1:0,&1:1,2,o2:3,4,wU:1.0,c:2')).toEqual([]);
    expect(cxSmilesLeftOut('Sg:n:1,2::ht,LN:1:1.3')).toEqual(['S-groups (polymer brackets, data)', 'link nodes']);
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
