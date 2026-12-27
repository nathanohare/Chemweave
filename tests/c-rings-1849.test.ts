// Aromatic circles on sulfur rings, arrow-drawn oxides of the halogens, electron counts with typed charges, and ligands
// written in a metal's label (coordinators #1849 and #1843), read by the real chemistry engine. One describe for each
// line of changes/c-rings-1849.md, in its order.

import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { savedMolfile } from '../src/chem/molfile';
import { drawingOfMany, structures } from '../src/cli/ops';
import { circleRings, kekulize } from '../src/chem/aromatic';
import { countElectrons } from '../src/chem/electrons';
import { metalFormula } from '../src/chem/elements';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { Doc, type Atom } from '../src/model';
import { labelSmiles } from '../src/chem/expand';
import { groupFormula } from '../src/chem/group-formula';
import { readSpecies } from '../src/chem/species';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => (await structures(d)) as unknown as Read[];
const smiles = async (d: Doc) => (await read(d)).map((s) => s.smiles).sort().join('.');
const labeled = (label: string) => { const d = new Doc(); d.edit('label', () => d.addAtom(0, 0, 6, { label })); return d; };
/** The formula of a label standing alone, its unbonded parts added up by the engine. */
const formula = async (label: string) => {
  const d = new Doc();
  d.edit('label', () => d.addAtom(0, 0, 6, { label }));
  return (await read(d)).map((s) => s.formula).join(' ');
};
// no source needed: each formula below is worked out by hand, not by the program: the metal, and each ligand's own formula
// (dppf C34H28FeP2, IMes C21H24N2, H2salen C16H16N2O2, H2TPP C44H30N4 as sold), less one H for each bond an acid gives up
const each = async (want: Record<string, string>) => { for (const [label, f] of Object.entries(want)) expect(await formula(label), label).toBe(f); };

/** The formula of the same text in a text box, or null when it isn't read as chemistry. */
const typed = (text: string) => { const s = readSpecies(text); return s && groupFormula(s.graph, 0); };
/** What Expand Label draws a label alone as. */
const expanded = (label: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label }).id; }); return labelSmiles(d.atoms.get(id)!, 0) ?? ''; };
const count = (label: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label }).id; }); return countElectrons(d, id).map((c) => `${c.oxidation} ${c.dn} ${c.electrons}`)[0]; };

describe('an aromatic circle turned on and off again', () => {
  const toggled = async (d: Doc) => { const was = await smiles(d); d.edit('on', () => circleRings(d, [])); d.edit('off', () => kekulize(d, [])); return [was, await smiles(d)]; };
  it('gives a sulfur ring its own double bonds back', async () => {
    // no source needed: each is compared with itself
    for (const s of ['c1cc2sccc2s1', 'c1cc2ccsc2s1', 'c1cc2sc3ccsc3c2s1', 'c1c[n+]([O-])cs1', 'c1cc2occc2s1', 'c1cc[se]c1', 'c1ccc2nsnc2c1', 'c1ccsc1', 'c1cncs1']) {
      const [was, now] = await toggled((await drawingOfMany([{ text: s, kind: 'smiles' }])).doc);
      expect(now, s).toBe(was);
      expect(now, s).not.toContain('[SH]');
    }
  });
  it('and so does thiazole N-oxide with its oxygen drawn on an arrow', async () => {
    const d = (await drawingOfMany([{ text: 'c1cscn1', kind: 'smiles' }])).doc;
    const n = [...d.atoms.values()].find((a) => a.z === 7)!;
    d.edit('O', () => d.addBond(n.id, d.addAtom(n.x + 30, n.y + 30, 8).id, 1, 'dative'));
    const [was, now] = await toggled(d);
    expect(now).toBe(was);
  });
});

describe('an oxygen drawn on an arrow from chlorine, bromine or iodine', () => {
  const oxide = (z: number, n: number, on: Partial<Atom> & { z: number }) => {
    const d = new Doc();
    d.edit('x', () => {
      const c = d.addAtom(0, 0, z).id;
      d.addBond(c, d.addAtom(-14, 0, on.z, on).id);
      [[14, 0], [0, 14], [0, -14]].slice(0, n).forEach(([x, y]) => d.addBond(c, d.addAtom(x, y, 8).id, 1, 'dative'));
    });
    return d;
  };
  it('is that atom\'s, in perchlorate and iodosylbenzene', async () => {
    // no source needed: perchlorate is ClO4−, and iodosylbenzene C6H5IO, one molecule each
    expect((await read(oxide(17, 3, { z: 8, charge: -1 }))).map((s) => s.formula)).toEqual(['ClO4−']);
    expect((await read(oxide(53, 1, { z: 6, label: 'Ph' }))).map((s) => s.formula)).toEqual(['C6H5IO']);
    // (with an even number of bonds the chlorine has an electron alone, no pair for the arrow: O=Cl→O isn't chlorous acid)
    const d = oxide(17, 1, { z: 8 });
    d.edit('x', () => { const b = [...d.bonds.values()].find((x) => x.display !== 'dative')!; d.updateBond(b.id, { order: 2 }); });
    expect((await read(d)).map((s) => s.formula)).not.toEqual(['ClHO2']);
  });
});

describe('the electron count with a charge typed in a label', () => {
  /** The count of the drawing, and of the same with a line to each atom in place of the bond to the middle. */
  const counts = (d: Doc, metal: number) => {
    const count = () => countElectrons(d, metal).map((c) => `${c.oxidation} ${c.dn} ${c.electrons}`)[0];
    const whole = count();
    const ids = [...d.bonds.values()].filter((b) => haptoEnd(d, b)).map((b) => b.id);
    d.edit('split', () => ids.forEach((id) => splitHapto(d, id)));
    return [whole, count()];
  };
  it('has palladium(II) with an η³ carbonate, however its two minus signs are given', () => {
    // (carbonate is CO3²⁻: IUPAC Nomenclature of Inorganic Chemistry, 2005, Table IX; d⁸ and 16 electrons for Pd(II) with
    // it and two phosphines: Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., chapter 2)
    const carbonate = (one: Partial<Atom>, two: Partial<Atom>) => {
      const d = new Doc();
      const pd = d.edit('c', () => {
        const a = d.addAtom(-12, 0, 8, one).id, c = d.addAtom(0, 7, 6).id, b = d.addAtom(12, 0, 8, two).id;
        d.addBond(a, c); d.addBond(c, b); d.addBond(c, d.addAtom(0, 21, 8).id, 2);
        const m = d.addAtom(0, -25, 46, { charge: 2 }).id;
        for (const x of [-15, 15]) d.addBond(d.addAtom(x, -40, 15, { label: 'PPh3' }).id, m, 1, 'dative');
        bondHapto(d, m, [a, c, b]);
        return m;
      });
      return counts(d, pd);
    };
    for (const [one, two] of [[{ charge: -1 }, { charge: -1 }], [{ label: 'O-' }, { charge: -1 }], [{ label: 'O-' }, { label: 'O-' }]]) {
      for (const c of carbonate(one, two)) expect(c, JSON.stringify([one, two])).toBe('2 8 16');
    }
  });
  it('is the same for a Cp ring with CH− typed as with the charge drawn, on lines too', () => {
    const cp = (first: Partial<Atom>) => {
      const d = new Doc();
      const fe = d.edit('r', () => {
        const ids = Array.from({ length: 5 }, (_, i) => d.addAtom(12 * Math.cos(2 * Math.PI * i / 5), 12 * Math.sin(2 * Math.PI * i / 5), 6, i ? {} : first).id);
        ids.forEach((a, i) => d.addBond(a, ids[(i + 1) % 5], i === 1 || i === 3 ? 2 : 1));
        const m = d.addAtom(0, 40, 26, { charge: 2 }).id;
        for (const x of [-15, 0, 15]) d.addBond(d.addAtom(x, 55, 6, { label: 'CO' }).id, m);
        bondHapto(d, m, ids);
        return m;
      });
      return counts(d, fe);
    };
    const drawn = cp({ charge: -1 });
    expect(drawn[1]).toBe(drawn[0]);
    // (18 electrons, d⁶ Fe(II): Crabtree, chapter 2, the CpFe(CO)3+ cation)
    expect(drawn[0]).toBe('2 6 18');
    for (const label of ['CH-', 'CMe-']) expect(cp({ label }), label).toEqual(drawn);
  });
});

describe('a ligand in brackets on a metal', () => {
  it('written with its donor atom last is read as with it first', async () => {
    await each({
      'Pd(AcO)2': 'C4H6O4Pd', 'Pd(MeO)2': 'C2H6O2Pd', 'Sc(TfO)3': 'C3F9O9S3Sc', 'Pd(PivO)2': 'C10H18O4Pd', 'Cu(BzO)2': 'C14H10CuO4',
      'Pd(PhS)2': 'C12H10PdS2', 'Pd(Et3N)2Cl2': 'C12H30Cl2N2Pd', 'Pd(CNtBu)2Cl2': 'C10H18Cl2N2Pd', 'Ti(iPrO)4': 'C12H28O4Ti', 'PdCl2(OPPh3)2': 'C36H30Cl2O2P2Pd', 'Pd(CNCy)2Cl2': 'C14H22Cl2N2Pd',
    });
    // no source needed: sums as above, each thiolate C3H7S or C4H9S and each amine or phosphine as sold
    await each({
      'Pd(iPrS)2': 'C6H14PdS2', 'Pd(SiPr)2': 'C6H14PdS2', 'Pd(iBuS)2': 'C8H18PdS2', 'Pd(nPrS)2': 'C6H14PdS2', 'Pd(nBuS)2': 'C8H18PdS2', 'Pd(iPr3N)2Cl2': 'C18H42Cl2N2Pd', 'Pd(iBu3N)2Cl2': 'C24H54Cl2N2Pd',
      'Pd(iBu3P)2Cl2': 'C24H54Cl2P2Pd', 'Pd(O2CMe)2': 'C4H6O4Pd', 'MoO2(O2CMe)2': 'C4H6MoO6', 'Pd(SiMe3)2': 'C6H18PdSi2', 'Pd(SiPr3)2': 'C18H42PdSi2',
    });
    // (another ligand in small letters after it: pyridine C5H5N, acetylacetonate C5H7O2)
    await each({ 'Pd(iPrS)2py': 'C11H19NPdS2', 'Pd(MeO)2acac': 'C7H13O4Pd' });
    expect(await smiles(labeled('Pd(MeO)2acac'))).toMatch(/^C\[O\]\[Pd\]/);
    // (bipyridine C10H8N2, phenanthroline C12H8N2)
    await each({ 'Pd(MeO)2bpy': 'C12H14N2O2Pd', 'Pd(iPrS)2bpy': 'C16H22N2PdS2', 'Pd(MeO)2phen': 'C14H14N2O2Pd' });
    for (const l of ['Pd(MeO)2bpy', 'Pd(iPrS)2bpy', 'Pd(MeO)2phen']) expect(await smiles(labeled(l)), l).toBe(await smiles(labeled(l.replace(/2(bpy|phen)$/, '2($1)'))));
    // (and a word the reader doesn't know leaves the label unread, never a CH2 on the metal)
    for (const l of ['bipy', 'dtbbpy', 'terpy', 'dba', 'dmphen', 'bphen', 'biq', 'quin', 'cymene', 'p-cymene', 'mes', 'pin', 'cat', 'ox', 'allyl', 'tBu', 'iPr']) expect(await smiles(labeled(`Pd(MeO)2${l}`)) ?? '', l).not.toMatch(/O\[CH2\]|\[CH2\]O/);
    expect(expanded('Pd(iPrS)2')).not.toMatch(/Si|Sn/);
    expect([typed('Pd(iPrS)2'), typed('Pd(iPr3N)2Cl2')]).toEqual(['C6H14PdS2', 'C18H42Cl2N2Pd']);
    // (two phosphine oxides and two chlorides: palladium(II), d⁸, 16 electrons: Crabtree, chapter 2)
    expect(count('PdCl2(OPPh3)2')).toBe('2 8 16');
  });
  it('and a group in brackets inside a ligand\'s name stays as it is', () => {
    expect(metalFormula("Pd(4,4'-(MeO)2bpy)Cl2")).toBe("Pd(4,4'-(MeO)2bpy)Cl2");
    expect(metalFormula('Pd((MeO)2bpy)Cl2')).toBe('Pd((MeO)2bpy)Cl2');
    expect(metalFormula('Pd(MeO)2')).toBe('Pd(OMe)2');
  });
});

describe('a ligand\'s name that is all capitals or spells elements', () => {
  it('is the ligand on a metal', async () => {
    await each({
      'Pd(DPPF)Cl2': 'C34H28Cl2FeP2Pd', 'Pd(DPPP)Cl2': 'C27H26Cl2P2Pd', 'PdCl2(DPPB)': 'C28H28Cl2P2Pd', 'Pd(DPPE)Cl2': 'C26H24Cl2P2Pd',
      'Pd(PNP)Cl2': 'C23H43Cl2NP2Pd', 'Pd(IMe)2Cl2': 'C10H16Cl2N4Pd', 'Pd(PtBu2Me)2Cl2': 'C18H42Cl2P2Pd', '(PtBu2Me)2PdCl2': 'C18H42Cl2P2Pd', 'PdCl2(PtBuPh2)2': 'C32H38Cl2P2Pd',
      '(PtBu2H)2PdCl2': 'C16H38Cl2P2Pd', 'Fe(TPP)Cl': 'C44H28ClFeN4',
    });
    // (platinum with its butyl groups stays platinum)
    expect(await formula('[PtBu2Me2]')).toBe('C10H24Pt');
    expect(await formula('[PtBu2Me]+')).toBe('C9H21Pt+');
    // (NCN is cyanamide's anion too: Zn(NCN) isn't the pincer's)
    expect(await formula('Zn(NCN)')).not.toMatch(/^C1/);
  });
});

describe('a ligand that bonds a metal by two bonds', () => {
  it('gives up both its hydrogens', async () => {
    await each({
      'Fe(salen)': 'C16H14FeN2O2', 'Fe(salen)Cl': 'C16H14ClFeN2O2', 'Mn(salophen)': 'C20H14MnN2O2', 'Ti(TADDOL)Cl2': 'C31H28Cl2O4Ti', 'Zr(VANOL)2': 'C64H40O4Zr',
      'Rh2(esp)2': 'C32H40O8Rh2', 'Fe(TPP)': 'C44H28FeN4', 'Zn(Pc)': 'C32H16N8Zn', 'Zn(OEP)': 'C36H44N4Zn',
    });
  });
  it('and so in a text box', () => {
    // no source needed: the same sums as above
    const want = { '[Fe(salen)]+': 'C16H14FeN2O2+', 'Co(salen)·H2O': 'C16H16CoN2O3', 'Zn(Pc)': 'C32H16N8Zn', 'Rh2(esp)2': 'C32H40O8Rh2', 'Ti(TADDOL)Cl2': 'C31H28Cl2O4Ti', 'MoO2(cat)': 'C6H4MoO4', 'Pt(ox)(NH3)2': 'C2H6N2O4Pt' };
    expect(Object.fromEntries(Object.keys(want).map((t) => [t, typed(t)]))).toEqual(want);
  });
  it('but keeps those written in its name', async () => {
    // no source needed: H2salen's, H2TPP's and H2OEP's two hydrogens are in their names, and each is the molecule as sold
    await each({ 'Cu(H2salen)Cl2': 'C16H16Cl2CuN2O2', 'Fe(H2TPP)Cl2': 'C44H30Cl2FeN4', 'Zn(H2OEP)Cl2': 'C36H46Cl2N4Zn' });
    expect(count('Cu(H2salen)Cl2')).toMatch(/^2 9 /);
  });
  it('and so written before the metal', async () => {
    // no source needed: the same sums
    await each({ '(salen)FeCl': 'C16H14ClFeN2O2', '(salen)MnCl': 'C16H14ClMnN2O2', '(TPP)FeCl': 'C44H28ClFeN4', '(ox)Ca': 'C2CaO4' });
    expect([typed('(salen)FeCl'), count('(salen)FeCl')]).toEqual(['C16H14ClFeN2O2', count('Fe(salen)Cl')]);
  });
  it('and one of two alkali metals, one on each', async () => {
    // no source needed: sodium oxalate, disodium catecholate and dilithium BINOLate, both acid hydrogens replaced
    await each({ 'Na2(ox)': 'C2Na2O4', 'K2(ox)': 'C2K2O4', 'Na2(cat)': 'C6H4Na2O2', 'Li2(BINOL)': 'C20H12Li2O2', 'Ca(ox)': 'C2CaO4' });
  });
  it('and so with the metal written after another ligand, in a text box', () => {
    // no source needed: the same sums
    expect([typed('ClFe(salen)'), typed('Cl2Ti(TADDOL)')]).toEqual(['C16H14ClFeN2O2', 'C31H28Cl2O4Ti']);
  });
});

describe('a carbene in a metal\'s label', () => {
  it('gains no hydrogen', async () => {
    await each({ 'Pd(IMes)Cl2': 'C21H24Cl2N2Pd', 'Pd(SIMes)Cl2': 'C21H26Cl2N2Pd', 'Ni(IPr)Cl2': 'C27H36Cl2N2Ni', 'Ni(CAAC)2': 'C40H62N2Ni' });
  });
  it('nor in a saved file', async () => {
    const RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
    for (const [label, n] of [['Pd(IMes)Cl2', 1], ['Ni(CAAC)2', 2]] as const) {
      const d = labeled(label), m = RDKit.get_mol(savedMolfile(d, [...d.atoms.keys()], '').molblock);
      // (the carbene carbon as [C], with no hydrogen, giving the metal its pair)
      expect(m.get_smiles().match(/\[CH2?\]/g), label).toBeNull();
      expect(m.get_smiles().match(/\[C\]/g), label).toHaveLength(n);
      m.delete();
    }
  });
  it('stays bonded to the metal in Expand Label', () => {
    for (const [label, n] of [['Pd(IMes)Cl2', 1], ['Ni(CAAC)2', 2]] as const) {
      expect(expanded(label), label).not.toContain('.');
      expect(expanded(label).match(/<-\[C\]/g), label).toHaveLength(n);
    }
  });
});

describe('a metal with two oxo groups and other ligands', () => {
  it('has the ligands on the metal, not on an oxygen', async () => {
    await each({
      'MoO2(cat)': 'C6H4MoO4', 'MoO2(BINOL)': 'C20H12MoO4', 'MoO2Cl2(THF)2': 'C8H16Cl2MoO4', 'MoO2Cl2(DMF)2': 'C6H14Cl2MoN2O4', 'UO2(THF)2': 'C8H16O4U', 'UO2(ox)2': 'C4O10U',
      'MoO2(acac)2': 'C10H14MoO6', 'MoO2(OH)2': 'H2MoO4', MoO2Cl2: 'Cl2MoO2', 'UO2(NO3)2': 'N2O8U',
    });
  });
  it('is counted with both oxygens as oxides', async () => {
    // (MoO2(acac)2 and MoO2Cl2(THF)2 are molybdenum(VI), d⁰, and VO(acac)2 is vanadium(IV), d¹: Greenwood and Earnshaw,
    // Chemistry of the Elements, 2nd ed., 1997, chapters 22 and 23)
    for (const label of ['MoO2(acac)2', 'MoO2Cl2(THF)2', 'MoO2(cat)', 'MoO2(OtBu)2']) expect(count(label), label).toMatch(/^6 0 /);
    expect(count('VO(acac)2')).toMatch(/^4 1 /);
    // (and a peroxide beside them: chromium(VI), molybdenum(VI) and titanium(IV); ibid., chapters 21 and 23)
    // (a halide before the peroxide: on the metal, no chlorate or bromate: no source needed, each O2 a ligand of its own as in MoO2(Cl)(O2))
    for (const x of ['Cl', 'Br', 'I']) expect(await smiles(labeled(`MoO2${x}(O2)`)), x).toBe(await smiles(labeled(`MoO2(${x})(O2)`)));
    for (const label of ['CrO(O2)2', 'MoO2(O2)', 'MoO(O2)2']) expect(count(label), label).toMatch(/^6 0 /);
    expect(count('TiO(O2)')).toMatch(/^4 0 /);
    // (and one with no oxide beside it, drawn as a peroxide on the metal: Pt(O2)(PPh3)2 is platinum(II), d⁸, 16 electrons; ibid., chapter 27)
    expect(count('Pt(PPh3)2(O2)')).toMatch(/^2 8 16/);
  });
});

describe('the electron count of a label', () => {
  it('reads a complex in square brackets, and a phosphine with tert-butyl groups as one', () => {
    // no source needed: the count is compared with the same label without its brackets
    for (const label of ['Pd(OAc)2', 'PdCl2(PPh3)2', 'Pd(CNtBu)2Cl2', 'Pd(DPPF)Cl2', 'Pd(Et3N)2Cl2']) expect(count(`[${label}]`), label).toBe(count(label));
    // (palladium(II), d⁸, 16 electrons, with two phosphines and two chlorides: Crabtree, chapter 2)
    for (const label of ['[PdCl2(PPh3)2]', 'Pd(PtBu2Et)2Cl2', 'Pd(PtBu2H)2Cl2', 'Pd(PtBuPh2)2Cl2', 'Pd(P(tBu)2Et)2Cl2']) expect(count(label), label).toBe('2 8 16');
    // (platinum(IV), d⁶, with four alkyls or halides, each two of its 14 electrons)
    for (const label of ['[PtBu2Cl2]', '[PtBu2Me2]']) expect(count(label), label).toBe('4 6 14');
  });
});
