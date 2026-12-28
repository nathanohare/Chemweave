// @vitest-environment jsdom
//
// Typed complexes, ions in square brackets and ferrocenes in files, from the outside review of Chemweave #1819,
// read by the real chemistry engine. One describe for each line of changes/c-complexes-1819.md, in its order.

import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { structures } from '../src/cli/ops';
import { labelBridge } from '../src/chem/diatomic-bridge';
import { countElectrons } from '../src/chem/electrons';
import { bondHapto, haptoEnd, splitHapto } from '../src/chem/hapto';
import { metalFormula } from '../src/chem/elements';
import { withLabelCharge } from '../src/chem/label-own-marks';
import { labelGraph, unreadIon } from '../src/chem/labels';
import { readSpecies, splitCharge } from '../src/chem/species';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { labelCharge } from '../src/label-charge';
import { typingFormats } from '../src/text/chemtext';
import { Doc, type Atom } from '../src/model';
import { bracketCharge } from '../src/text/charge-digits';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => { const got = (await structures(d)) as unknown as Read[]; return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') }; };
const lone = (label: string, z: number, more: Partial<Atom> = {}) => { const d = new Doc(); d.edit('label', () => { d.addAtom(0, 0, z, { label, ...more }); }); return d; };
const cdxml = (d: Doc) => readCdxml(writeCdxml(d)).doc;
const cml = (d: Doc) => { const e = new Doc(); e.restoreContents(readCml(writeCml(d.contents(), 'x'))!); return e; };
/** Each label's formula on Canvas, and the same with what a ChemDraw file gives back. */
const formulas = async (list: readonly (readonly [string, number, string])[]) => {
  for (const [text, z, formula] of list) {
    const d = lone(text, z), got = await read(d);
    expect(got.formula, text).toBe(formula);
    expect(await read(cdxml(d)), text).toEqual(got);
  }
};

describe('an ion of one element in square brackets or with a raised minus', () => {
  it('is the same ion when a ChemDraw file is opened again', async () => {
    // no source needed: the ions typed, superoxide, ozonide, S2− and N2+
    await formulas([['O2⁻', 8, 'O2−'], ['[O2]-', 8, 'O2−'], ['[O2]⁻', 8, 'O2−'], ['[O3]-', 8, 'O3−'], ['[S2]-', 16, 'S2−'], ['[N2]+', 7, 'N2+'], ['O2²⁻', 8, 'O2 2−'], ['[S2]2-', 16, 'S2 2−'], ['[S3]2-', 16, 'S3 2−'], ['[C2]2-', 6, 'C2 2−']]);
    // (Chem4Word's files keep the atoms too)
    for (const [text, z, formula] of [['O2⁻', 8, 'O2−'], ['[O3]-', 8, 'O3−'], ['S2⁻', 16, 'S2−'], ['N3⁻', 7, 'N3−'], ['I3⁻', 53, 'I3−'], ['Br3⁻', 35, 'Br3−']] as const) expect((await read(cml(lone(text, z)))).formula, text).toBe(formula);
    // (an ion the reader has no bonds for stays unread, never one atom with a charge of 2, and an ion on a bond is none)
    expect(['Cl2⁻', '[Cl2]-', '[H3]+', '[CO2]-'].map((t) => unreadIon(t, 0, 0))).toEqual([true, true, true, true]);
    expect(['O2⁻', 'Cl2⁻', '[S2]-', '[N2]+'].map((t) => unreadIon(t, 1, 0))).toEqual([true, true, true, false]);
    expect(labelGraph('[N2]+', 1)?.atoms).toHaveLength(2);
  });
});

describe('a complex ion with its charge set apart by a space', () => {
  it('is the same ion when a ChemDraw file is opened again', async () => {
    // no source needed: the formulas and charges typed
    await formulas([['Fe(CN)6 3-', 26, 'C6FeN6 3−'], ['MoO2(O2)2 2-', 42, 'MoO6 2−'], ['Co(NH3)6 3+', 27, 'CoH18N6 3+'], ['[Fe(CN)6]1-', 26, 'C6FeN6−'], ['Fe⁺²', 26, 'Fe 2+']]);
  });
});

describe('halides before their metal with a charge of 2−', () => {
  it('are that metal’s complex ion', async () => {
    // no source needed: the formulas typed, with the charge (tetrachloridoplatinate(2−), IUPAC Red Book 2005, IR-9.2)
    await formulas([['Cl4Pt2-', 78, 'Cl4Pt 2−'], ['Cl4Pd2-', 46, 'Cl4Pd 2−'], ['Cl2Pd2-', 46, 'Cl2Pd 2−'], ['(PPh3)2ClRh2+', 45, 'C36H30ClP2Rh 2+'], ['(CO)3Cl3Re2-', 75, 'C3Cl3O3Re 2−'], ['Cl4Au-', 79, 'AuCl4−'], ['Cl3Sn-', 50, 'Cl3Sn−']]);
  });
});

describe('isocyanides, acetates and cyanamide on a metal', () => {
  it('are whole ligands, with no hydrogen added', async () => {
    // no source needed: the formulas typed (MeNC is C2H3N, PhNC C7H5N, MesNC C10H11N, acetate C2H3O2, trifluoroacetate C2F3O2, cyanamide CN2)
    await formulas([
      ['Pd(MeNC)2Cl2', 46, 'C4H6Cl2N2Pd'], ['Pd(CNMe)2Cl2', 46, 'C4H6Cl2N2Pd'], ['Pd(PhNC)2Cl2', 46, 'C14H10Cl2N2Pd'], ['Pd(CNPh)2Cl2', 46, 'C14H10Cl2N2Pd'],
      ['Pd(CF3CO2)2', 46, 'C4F6O4Pd'], ['Pd(CF3COO)2', 46, 'C4F6O4Pd'], ['Cl2Pd(O2CCF3)2', 46, 'C4Cl2F6O4Pd'], ['ClFe(CNtBu)4', 26, 'C20H36ClFeN4'], ['Zn(NCN)', 30, 'CN2Zn'],
      ['(MeNC)2PdCl2', 46, 'C4H6Cl2N2Pd'], ['(CNMes)2PdCl2', 46, 'C20H22Cl2N2Pd'], ['(MesNC)2PdCl2', 46, 'C20H22Cl2N2Pd'], ['(CNPh)2PdCl2', 46, 'C14H10Cl2N2Pd'], ['(t-BuNC)2PdCl2', 46, 'C10H18Cl2N2Pd'],
    ]);
    expect((await read(lone('Pd(CH3CO2)2', 46))).smiles).toBe((await read(lone('Pd(OAc)2', 46))).smiles);
    expect(readSpecies('Zn(NCN)')?.graph.atoms).toHaveLength(4);
  });
});

describe('EDTA', () => {
  it('is a name that is not read, never deuterium and tritium', () => {
    expect(['EDTA', 'EDTA4-', 'Na2EDTA', 'Fe(EDTA)'].map((t) => labelGraph(t, 0))).toEqual([null, null, null, null]);
    expect(labelGraph('XD', 0)?.atoms).toHaveLength(2);
  });
});

describe('Electron Count of a typed ion', () => {
  it('takes a charge digit on the line with its sign raised, and one set apart after the metal', () => {
    const count = (text: string, z: number) => { const d = lone(text, z); return countElectrons(d, [...d.atoms.keys()][0]).map(({ charge, oxidation, l, x }) => [charge, oxidation, l, x]); };
    // no source needed: the charge typed, and the oxidation state of each ion by counting its ligands (IUPAC Red Book 2005, IR-5.4.2.2)
    expect([count('Fe3⁺', 26), count('PdCl42⁻', 46), count('Fe(CO)42⁻', 26)]).toEqual([[[3, 3, 0, 0]], [[-2, 2, 0, 4]], [[-2, -2, 4, 0]]]);
    expect([count('(bpy)3Ru 2+', 44), count('Fe(CN)6 1-', 26)]).toEqual([[[2, 2, 6, 0]], [[-1, 5, 0, 6]]]);
    expect([count('(bpy)3Ru 2⁺', 44), count('Fe(CN)6 3⁻', 26), count('Fe(CN)₆3⁻', 26)]).toEqual([[[2, 2, 6, 0]], [[-3, 3, 0, 6]], [[-3, 3, 0, 6]]]);
    expect(['(bpy)3Ru 2⁺', 'Fe(CN)6 3⁻', 'Fe(CN)₆3⁻', 'PdCl4 2⁻'].map(labelCharge)).toEqual([2, -3, -3, -2]);
  });
});

describe('a ferrocene with its rings drawn as lines, in a Chem4Word structure', () => {
  const sandwich = (d: Doc, x: number, z: number, label: string | null, split: boolean, rings = [-50, 50]) => d.edit('sandwich', () => {
    const metal = d.addAtom(x, 0, z, label ? { label } : {}).id;
    for (const y of rings) {
      const ring = Array.from({ length: 5 }, (_, i) => d.addAtom(x + 14 * Math.cos(2 * Math.PI * i / 5), y + 14 * Math.sin(2 * Math.PI * i / 5), 6).id);
      ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 5], 1.5, 'solid', { circle: true }));
      bondHapto(d, metal, ring);
    }
    if (split) for (const b of [...d.bonds.values()]) if ((b.a1 === metal || b.a2 === metal) && haptoEnd(d, b)) splitHapto(d, b.id);
  });
  const charges = (d: Doc) => [...new DOMParser().parseFromString(writeCml(d.contents(), 'x'), 'application/xml').getElementsByTagNameNS('*', 'atom')].map((a) => +(a.getAttribute('formalCharge') ?? 0)).filter((q) => q).sort((p, q) => p - q);
  it('keeps its charges beside another complex, and those typed in its metal’s label', async () => {
    const two = new Doc();
    sandwich(two, 0, 26, null, false);
    sandwich(two, 300, 26, null, true);
    // (iron(II), iron(III) in ferrocenium, and cyclopentadienides, C5H5⁻: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 25)
    expect(charges(two)).toEqual([-1, -1, -1, -1, 2, 2]);
    // (zirconium(IV) with a chloride written on it: 3+)
    for (const [label, z] of [['Fe+', 26], ['ZrCl+', 40]] as const) {
      const d = new Doc();
      sandwich(d, 0, z, label, true);
      expect(charges(d), label).toEqual([-1, -1, 3]);
      expect((await read(cml(d))).formula, label).toBe((await read(d)).formula);
    }
    // (iron(0) in [CpFe(CO)2]− and molybdenum(0) in [CpMo(CO)3]−, each whole ion with one minus, which only its ring carries here: Greenwood and
    // Earnshaw, ch. 25 and 23. The carbonyls' own + and − cancel)
    for (const [label, z] of [['Fe(CO)2-', 26], ['Mo(CO)3-', 42], ['Fe(CO)2⁻', 26], ['FeCl-', 26], ['FeCl2-', 26]] as const) {
      const d = new Doc();
      sandwich(d, 0, z, label, false, [50]);
      expect(charges(d).reduce((n, q) => n + q, 0), label).toBe(-1);
    }
    // (and a label with a ligand there are no atoms for, or its charge set apart)
    for (const [label, z, q] of [['ZrCl 1+', 40, 1], ['Ru(NHC)+', 44, 1], ['Fe(EDTA)-', 26, -1], ['Fe(EDTA) 2-', 26, -2], ['FeCl 2⁺', 26, 2]] as const) for (const rings of [[50], [-50, 50]]) {
      const d = new Doc();
      sandwich(d, 0, z, label, false, rings);
      expect(charges(d).reduce((n, one) => n + one, 0), `${label} ${rings.length}`).toBe(q); // no source needed: the charge typed
    }
  });
});

describe('a complex in square brackets with its counterions, in a ChemDraw file', () => {
  it('is the same compound when opened again', async () => {
    // no source needed: the formulas typed (NBu4 is C16H36N, MeCN C2H3N)
    await formulas([['K2[PtCl4]', 19, 'Cl4K2Pt'], ['[Cu(MeCN)4]BF4', 29, 'C8H12BCuF4N4'], ['[Co(NH3)6]Cl3', 27, 'Cl3CoH18N6'], ['[NBu4][PF6]', 7, 'C16H36F6NP'], ['K2[CrO4]', 19, 'CrK2O4'], ['K2[MnO4]', 19, 'K2MnO4']]);
    for (const t of ['K2[PtCl4]', '[Co(NH3)6]Cl3']) expect([...cdxml(lone(t, 19)).atoms.values()].map((a) => a.label), t).toEqual([t]);
  });
});

describe('what the first version of these changes got wrong', () => {
  it('reads I3 after a complex as Electron Count does', () => {
    // no source needed: one triiodide, or three iodides on the ammine of cobalt(III)
    const iodine = (t: string) => readSpecies(t)!.graph.atoms.filter((a) => a.z === 53).map((a) => a.charge);
    expect(['[Cu(bpy)2]I3', '[Rh(COD)2]I3', '[Cp2Fe]I3', '[Co(NH3)6]I3'].map(iodine)).toEqual([[0, -1, 0], [0, -1, 0], [0, -1, 0], [-1, -1, -1]]);
  });
  it('keeps the 2 of a carbonyl dimer a count while it is typed', () => {
    expect(['[Mn(CO)5]2-', '[Co(CO)4]2-', '[Fe(CO)4]2-', '[Fe(CN)6]4-'].map((t) => bracketCharge(t, t.length - 1))).toEqual([0, 0, 1, 1]);
  });
  it('reads a charge after square brackets the same with only its sign raised', () => {
    // no source needed: the same ions typed two ways (S2 2−, O2 2−, C2 2− with its triple bond and Hg2 2+: IUPAC Red Book 2005, table IX)
    for (const [raised, plain, q] of [['[S2]2⁻', '[S2]2-', -2], ['[O2]2⁻', '[O2]2-', -2], ['[C2]2⁻', '[C2]2-', -2], ['[S₂]2⁻', '[S2]2-', -2], ['[Hg2]2⁺', '[Hg2]2+', 2], ['[O2]⁻', '[O2]-', -1]] as const) {
      expect(labelCharge(raised), raised).toBe(q);
      const shape = (t: string) => { const g = readSpecies(t)!.graph; return [g.atoms.map((a) => a.charge), g.bonds.map((b) => b.order)]; };
      expect(shape(raised), raised).toEqual(shape(plain));
    }
  });
  it('reads a charge number set apart with only its sign raised', () => {
    // no source needed: the charges typed
    expect(['Fe(CN)6 3⁻', 'Fe(CN)₆ 3⁻', 'PtCl4 2⁻', 'SO4 2⁻', 'Fe 3⁺', 'NH4 ⁺'].map((t) => splitCharge(t))).toEqual([['Fe(CN)6', -3], ['Fe(CN)6', -3], ['PtCl4', -2], ['SO4', -2], ['Fe', 3], ['NH4', 1]].map(([body, charge]) => ({ body, charge })));
  });
  it('leaves a 1 before the sign after square brackets on the line as you type, as the charge it is', () => {
    const plain = () => ({ pos: 'base' as const, italic: false });
    const lowered = (t: string) => typingFormats(t, t.length - 1, plain).filter((e) => e.pos === 'sub').map((e) => t.slice(e.start - 1, e.end));
    expect(lowered('[Mn(CO)5]1-')).toEqual([')5']);
    expect(lowered('[Cp2Fe]1+')).toEqual(['p2']);
  });
  it('reads isocyanides named with a small letter first in a text box', () => {
    expect(['iPrNC', 'nBuNC'].map((t) => readSpecies(t)?.graph.atoms.length)).toEqual([5, 6]); // no source needed: C3H7–NC and C4H9–NC, their carbons and nitrogen
  });
  it('takes no double bond from an N2 on a metal to an oxygen or nitrogen that has no room for it', () => {
    const bridge = (z: number, groups: number) => {
      const d = new Doc();
      let n2 = 0;
      d.edit('draw', () => {
        n2 = d.addAtom(0, 0, 7, { label: 'N2' }).id;
        const far = d.addAtom(30, 0, z).id;
        d.addBond(d.addAtom(-30, 0, 26).id, n2, 1);
        d.addBond(n2, far, 2);
        for (let i = 0; i < groups; i++) d.addBond(far, d.addAtom(45, 30 * (i ? -1 : 1), 6).id, 1);
      });
      return labelBridge(d, d.atoms.get(n2)!)?.graph.atoms.map((a) => a.charge) ?? null;
    };
    // no source needed: a neutral oxygen makes two bonds and a nitrogen three
    expect([bridge(8, 1), bridge(7, 2)]).toEqual([null, null]);
    expect([bridge(6, 2), bridge(7, 1)].map((g) => g !== null)).toEqual([true, true]);
  });
});

describe('ligands before their metal with only the sign of the charge raised', () => {
  it('are one metal with that charge, and isocyanides are read with or without a dash', async () => {
    // no source needed: the formulas typed, with the charge
    await formulas([['(PPh3)2ClRh2⁺', 45, 'C36H30ClP2Rh 2+'], ['(CO)4Fe2⁻', 26, 'C4FeO4 2−'], ['(PPh3)2Pd22⁺', 46, 'C36H30P2Pd2 2+'], ['(CO)5Mn1-', 25, 'C5MnO5−'],
      ['Cl2Pd(i-PrNC)2', 46, 'C8H14Cl2N2Pd'], ['Cl2Pd(n-BuNC)2', 46, 'C10H18Cl2N2Pd'], ['ClAu(t-BuNC)', 79, 'C5H9AuClN']]);
    expect(metalFormula('(PPh3)2ClRh2⁺')).toBe(metalFormula('(PPh3)2ClRh2+'));
    // (a cluster's sign, and an ion of one element, as they were)
    expect(['O2⁻', 'Al13⁻', 'MnO4⁻'].map(metalFormula)).toEqual(['O2⁻', 'Al13⁻', 'MnO4⁻']);
  });
});

describe('a metal ion with only its sign raised, or its sign first', () => {
  it('has the charge that was typed', async () => {
    // no source needed: the charges typed
    for (const [text, z, formula, charge] of [['Fe3⁺', 26, 'Fe 3+', 3], ['Cu2⁺', 29, 'Cu 2+', 2], ['Pr3⁺', 59, 'Pr 3+', 3], ['Fe⁺²', 26, 'Fe 2+', 2], ['SO4⁻²', 16, 'O4S 2−', -2]] as const) {
      await formulas([[text, z, formula]]);
      expect(labelCharge(text), text).toBe(charge);
      expect(readSpecies(text)?.graph.atoms.reduce((q, a) => q + a.charge, 0), text).toBe(charge);
    }
    // (superoxide and a cluster's one charge stay)
    expect(['O2⁻', 'Al13⁻'].map((t) => labelCharge(t))).toEqual([-1, -1]);
    expect(countElectrons(lone('Fe⁺²', 26), 1)[0]).toMatchObject({ charge: 2, oxidation: 2 });
  });
});

describe('Electron Count of halides before a metal with isocyanides', () => {
  it('counts each halide and each isocyanide', () => {
    // CNR is a two-electron donor and a halide an X ligand: Pd(II) 16 e−, Fe(I) 17 e− (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., section 13.3 and table 13.1)
    const count = (t: string, z: number) => countElectrons(lone(t, z), 1).map((c) => [c.oxidation, c.l, c.x, c.electrons]);
    expect(count('Cl2Pd(MeNC)2', 46)).toEqual([[2, 2, 2, 16]]);
    expect(count('ClFe(CNtBu)4', 26)).toEqual([[1, 4, 1, 17]]);
    expect(count('Cl2Pd(O2CCF3)2⁻', 46)).toEqual(count('Cl2Pd(O2CCF3)2-', 46));
  });
});

describe('halides before a metal with a raised charge or one set apart', () => {
  it('are one metal with its ligands and that charge', async () => {
    // no source needed: the formulas typed, with the charge
    const list = [['Cl2Pd(O2CCF3)2²⁻', 46, 'C4Cl2F6O4Pd 2−'], ['Cl2Pd(O2CMe)2 2-', 46, 'C4H6Cl2O4Pd 2−'], ['Cl2Pd(O2CMe)2⁻²', 46, 'C4H6Cl2O4Pd 2−'], ['Cl2Pd(i-PrNC)2²⁺', 46, 'C8H14Cl2N2Pd 2+']] as const;
    await formulas(list);
    // (each acetate by one oxygen, no O–O bond, and each isocyanide a C≡N of its own)
    for (const [text, z] of list) expect((await read(lone(text, z))).smiles, text).toMatch(/^O=C\(\[O\]\[Pd|^CC\(=O\)\[O\]\[Pd|^\[C-\]#\[N\+\]/);
    expect(metalFormula('Cl2Pd(O2CMe)2²⁻')).toBe('PdCl2(OAc)2−−');
  });
});

describe('a ligand with a charge of 2− beside its name', () => {
  it('has one on each donor in a ChemDraw file and on hover', async () => {
    // no source needed: salen, oxalate and catecholate each have two acidic oxygens
    for (const label of ['salen', 'ox', 'cat']) {
      const d = lone(label, 8, { charge: -2 }), got = await read(d);
      expect(got.smiles.match(/\[O-\]/g), label).toHaveLength(2);
      expect(await read(cdxml(d)), label).toEqual(got);
      const g = withLabelCharge(labelGraph(label)!, label, -2, 0);
      expect(g.atoms.filter((a) => a.charge).map((a) => [a.z, a.charge]), label).toEqual([[8, -1], [8, -1]]);
    }
  });
});

describe('an ion of a metalloid with only its sign raised, and a metal with one halide and a minus', () => {
  it('has the charge where it belongs', async () => {
    // no source needed: the charges typed; a halogen bonded to a metal has none itself
    await formulas([['Sb3⁺', 51, 'Sb 3+'], ['Ge4⁺', 32, 'Ge 4+'], ['P5⁺', 15, 'P 5+'], ['S6⁺', 16, 'S 6+'], ['FeCl⁻', 26, 'ClFe−'], ['CuI-', 29, 'CuI−']]);
    expect(labelGraph('FeCl-')!.atoms.map((a) => [a.z, a.charge])).toEqual([[26, -1], [17, 0]]);
    expect(labelCharge('Sb3⁺')).toBe(3);
  });

  it('keeps the minus on a halogen where the metal has no bond more than it needs', () => {
    // no source needed: there is no AlCl3−, SnCl− or SnCl2− with only the halides typed; SnCl3−, PbCl3− and InCl4− have the charge on the metal
    const at = (t: string) => labelGraph(t, 0)!.atoms.filter((a) => a.charge).map((a) => [a.z, a.charge]);
    for (const t of ['AlCl3-', 'SnCl-', 'SnCl2-', 'InCl3-', 'BiCl3-']) expect(at(t), t).toEqual([[17, -1]]);
    expect(['SnCl3-', 'PbCl3-', 'InCl4-', 'BiCl4-', 'ZnCl3-'].map((t) => at(t)[0])).toEqual([[50, -1], [82, -1], [49, -1], [83, -1], [30, -1]]);
  });

  it('is the metal ion with the sign first, Pr⁺³, not a propyl', () => {
    // no source needed: praseodymium, actinium and neptunium with the charge typed
    const one = (t: string) => labelGraph(t, 0)!.atoms.map((a) => [a.z, a.charge]);
    expect(['Pr⁺³', 'Ac⁺³', 'Np⁺⁴'].map(one)).toEqual([[[59, 3]], [[89, 3]], [[93, 4]]]);
  });
});

describe('Electron Count of ammonia, ethylene, a hydride or two halides on a metal written after its groups', () => {
  it('counts them as with the metal first', () => {
    // cisplatin Pt(II) 16 e−, Zeise's anion Pt(II) 16 e−, HRh(CO)(PPh3)3 Rh(I) 18 e− (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., chapter 13)
    const count = (t: string, z: number) => countElectrons(lone(t, z), 1).map((c) => [c.oxidation, c.electrons]);
    expect(count('Cl2Pt(NH3)2', 78)).toEqual([[2, 16]]);
    expect(count('Cl3Pt(C2H4)⁻', 78)).toEqual([[2, 16]]);
    expect(count('HRh(CO)(PPh3)3', 45)).toEqual([[1, 18]]);
    expect(count('ClBrPd(PPh3)2', 46)).toEqual([[2, 16]]);
  });
});

describe('typed salts of chlorometallates and isocyanides with a dash', () => {
  it('are read in a text box', () => {
    // no source needed: two cations of 1+ leave the iron complex 2−; C3H7–NC and C4H9–NC
    const charge = (t: string) => readSpecies(t)?.graph.atoms.find((a) => a.z === 26)?.charge;
    expect(['K2[FeCl4]', '[NEt4]2[FeCl4]', 'K[FeCl4]'].map(charge)).toEqual([-2, -2, -1]);
    expect(['i-PrNC', 'n-BuNC'].map((t) => readSpecies(t)?.graph.atoms.length)).toEqual([5, 6]);
    expect(splitCharge('Hg₂2⁺')).toEqual({ body: 'Hg2', charge: 2 });
    expect(bracketCharge('[Mn(CO)5]3-', 10)).toBe(1);
  });

  it('are read before a ligand in small letters, and with a charge typed as two raised signs', () => {
    // no source needed: the same ligands with the name the reader knows, and two minuses are 2−
    expect(['ClPd(i-PrNC)py', 'ClPd(CNMe)py', 'ClPd(OC)py'].map(metalFormula)).toEqual(['PdCl(iPrNC)py', 'PdCl(MeNC)py', 'PdCl(CO)py']);
    expect(['Cl2Pd(O2CCF3)2⁻⁻', 'Cl2Pd(O2CCF3)2¹⁻'].map(metalFormula)).toEqual(['PdCl2(TFA)2−−', 'PdCl2(TFA)2−']);
  });
});
