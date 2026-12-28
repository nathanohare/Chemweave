// @vitest-environment jsdom
//
// Coordinators #2611: the seventeen medium findings of the chemistry sweep (reading, drawing and editing).
// Each typed label is compared with the same compound written another way, which the program already read as it should,
// so no chemistry value is taken from the code under test; where a value stands on its own, its source is in a comment.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type StereoInfo } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { countElectrons } from '../src/chem/electrons';
import { labelGraph } from '../src/chem/labels';
import { expandBetween } from '../src/chem/expand-bridge';
import { lineLigands } from '../src/chem/hapto-kekule';
import { placeRing, ringDir, ringOnAtom } from '../src/chem/chemgeom';
import { writeCdxml } from '../src/io/cdxml-write';
import { LiveStereo } from '../src/chem/live-stereo';
import { readCdxml } from '../src/io/cdxml';
import { staleStereoLabels } from '../src/io/stale-stereo';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string => { const m = RDKit.get_mol(s); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };

/** A label of its own, with `bonds` plain bonds drawn to it. */
function drawn(text: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, id);
  });
  return { doc, id };
}
/** What the label stands for, as the chemistry engine writes it. */
const reads = (text: string, bonds = 0): string => { const { doc } = drawn(text, bonds); return canon(toMolfile(doc, doc.atoms.keys()).molblock); };
/** The ligands the Electron Count breakdown lists for the label, by name and type. */
const ligands = (text: string): string[] => { const { doc, id } = drawn(text); return countElectrons(doc, id).flatMap((m) => m.ligands.map((l) => `${l.name} x${l.count} ${l.type}`)); };
/** What the label weighs, as the chemistry engine says, to the hundredth. */
const mass = (text: string): string => { const { doc } = drawn(text); const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); if (!m) return 'refused'; try { return (JSON.parse(m.get_descriptors()).amw as number).toFixed(2); } finally { m.delete(); } };
/** Each metal's oxidation state, electron count and notes. */
const counted = (text: string) => { const { doc, id } = drawn(text); return countElectrons(doc, id).map((m) => [m.oxidation, m.electrons, m.notes.length]); };

describe('a label of a metal or a group read from either end', () => {
  it('keeps the count and charge of oxygens in brackets at its end after a nitro group', () => {
    for (const [one, other] of [['NO2CH2CH2(S)2', 'O2NCH2CH2(S)2'], ['NO2C6H4(O)2', 'O2NC6H4(O)2']]) {
      expect(reads(one), one).toBe(reads(other));
    }
  });
  it('keeps a dihydrogen ligand on a metal the molecule it is', () => {
    // (the first dihydrogen complex, W(CO)3(PCy3)2(H2), holds an H–H: Kubas, Ryan, Swanson, Vergamini and Wasserman,
    // J. Am. Chem. Soc. 1984, 106, 451. Two hydrides, W(H)2(CO)3(PCy3)2, are the other compound)
    expect(reads('W(H2)(CO)3(PCy3)2')).toContain('[H][H]');
    expect(reads('W(H)2(CO)3(PCy3)2')).not.toContain('[H][H]');
  });
  it('names each ligand of the electron count as it is typed', () => {
    expect(ligands('Pd(OAc)OCOCF3')).toEqual(['OAc x1 X', 'OCOCF3 x1 X']);
    expect(ligands('PdOC6H4SO3Me')).toEqual(['OC6H4SO3Me x1 X']);
    // (a sulfonate with its group in brackets is still counted, under the name without them)
    expect(ligands('CuSO3(CF3)')).toEqual(['SO3CF3 x1 X']);
    expect(ligands('PdClSO3(CF3)')).toEqual(['Cl x1 X', 'SO3CF3 x1 X']);
  });
  it('reads a CHO after two groups as an alkoxy group', () => {
    for (const [one, other] of [['EtMeCHO', 'OCHEtMe'], ['Ph2CHO', 'OCHPh2'], ['iPrMeCHO', 'OCHiPrMe']]) expect(reads(one, 1), one).toBe(reads(other, 1));
    // (an aldehyde keeps its carbonyl: one group before the CHO, or none)
    // (acetaldehyde, PubChem CID 177; benzaldehyde, PubChem CID 240)
    expect(reads('MeCHO')).toBe(canon('CC=O'));
    expect(reads('PhCHO')).toBe(canon('O=Cc1ccccc1'));
  });
  it('is read quickly when it holds thousands of groups in brackets', () => {
    // (before: 1.6 s to go through this label, which is too long to read in the end, and four times
    // that for twice as many groups; the test asks how the time grows, so that it says the same thing
    // on a busy machine as on a quiet one)
    const took = (groups: number): number => {
      const text = '4-Me' + '(CH2)'.repeat(groups) + 'C6H4';
      const at = performance.now();
      expect(labelGraph(text, 1)).toBeNull();
      return Math.max(1, performance.now() - at);
    };
    // (four times the groups took sixteen times as long; now it takes about four times as long)
    expect(took(8000) / took(2000)).toBeLessThan(12);
    // (one short enough to read is read as the same chain written without the brackets)
    expect(labelGraph('(CH2)20C6H4', 1)?.atoms.length).toBe(labelGraph('CH2'.repeat(20) + 'C6H4', 1)?.atoms.length);
  });
  it('is drawn out quickly when it holds thousands of groups on a metal', () => {
    // (before: 1.1 s to go through this label, which is too long to draw out in the end, and four times
    // that for twice as many groups; the test asks how the time grows, so that it says the same thing
    // on a busy machine as on a quiet one)
    const took = (groups: number): number => {
      const { doc } = drawn('Pd' + 'CH2'.repeat(groups));
      const at = performance.now();
      expect(toMolfile(doc, doc.atoms.keys()).molblock).not.toContain('Pd');
      return Math.max(1, performance.now() - at);
    };
    // (four times the groups took sixteen times as long; now it takes about four times as long)
    expect(took(8000) / took(2000)).toBeLessThan(12);
    // (one short enough is still drawn out)
    expect(reads('Pd' + 'CH2'.repeat(10))).toBe(reads('Pd(CH2)10'));
  });
});

describe('a file made of a drawing whose stereochemistry labels are not ready', () => {
  it('leaves out the labels of the atoms edited since they were last calculated', async () => {
    const doc = new Doc();
    let wedge = 0, centre = 0, acid = 0;
    doc.bulk(() => {
      const c = doc.addAtom(100, 100, 6, { showStereo: true }), me = doc.addAtom(87.5, 92.8), n = doc.addAtom(100, 114.4, 7), oneAcid = doc.addAtom(112.5, 92.8);
      doc.addBond(c.id, me.id); wedge = doc.addBond(c.id, n.id, 1, 'wedge').id; doc.addBond(c.id, oneAcid.id);
      doc.addBond(oneAcid.id, doc.addAtom(112.5, 78.4, 8).id, 2); doc.addBond(oneAcid.id, doc.addAtom(125, 100, 8).id);
      centre = c.id;
      acid = oneAcid.id;
    });
    // the engine answers the first time and then hangs, as one that has stopped does
    let answers = 0;
    const live = new LiveStereo(doc, async () => (answers++ ? new Promise(() => []) : [{ ok: true, atoms: [[0, 'S']], bonds: [] }]));
    doc.stereo = live;
    await live.update();
    expect((doc.stereo as StereoInfo).atom(centre)).toBe('S');
    doc.edit('flip', () => doc.updateBond(wedge, { display: 'hashWedge' }));
    void live.update();
    await Promise.resolve();
    expect((doc.stereo as StereoInfo).stale!('a', centre)).toBe(true);
    expect(writeCdxml(doc, { name: 'a.cdxml' })).toContain('(S)');
    const left = writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: true });
    expect(left).not.toContain('(S)');
    expect(left).not.toMatch(/AS="S"/);
    // (the atom still shows a label: only the label itself and the descriptor are left out)
    expect(left).toMatch(/ShowAtomStereo="yes"/);
    // (an edit anywhere in the structure counts, not only one at the centre: every label in it is worked out together)
    doc.edit('edit the acid', () => doc.updateAtom(acid, { z: 16 }));
    expect((doc.stereo as StereoInfo).stale!('a', centre)).toBe(true);
    expect(writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: true })).not.toContain('(S)');
  });
});

describe('a metal with oxygen or a nitrosyl typed in its label', () => {
  it('holds the oxygen of a porphyrin end-on, however the label is written', () => {
    // (on an iron porphyrin O2 is held end-on and bent, Fe–O–O about 131°, not side-on as a peroxide:
    // Bertini, Gray, Lippard and Valentine, Bioinorganic Chemistry, 1994, chapter 4, table 4.8)
    expect(ligands('FeTPP(O2)(1-MeIm)')).toEqual(['TPP x1 L2X2', 'O2 x1 L', '1-MeIm x1 L']);
    expect(counted('FeTPP(O2)(1-MeIm)')).toEqual([[2, 18, 1]]);
    for (const [one, other] of [['Fe(TPP)O2', 'FeTPPO2'], ['Fe(TPP)(C6F5)O2', 'FeC6F5TPPO2']]) expect(reads(one), one).toBe(reads(other));
    // (a peroxide on a metal with no such macrocycle is still side-on)
    expect(ligands('Pt(O2)(PPh3)2')).toEqual(['O2 x1 X2', 'PPh3 x2 L']);
    // (the titanium and manganese porphyrins keep their side-on peroxide, and the cobalt one its superoxide:
    // Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, section 14.2.1, where dioxygen on a
    // metal is classed as superoxo or peroxo)
    expect(ligands('Ti(TPP)(O2)')).toEqual(['TPP x1 L2X2', 'O2 x1 X2']);
    expect(ligands('Mn(TPP)(O2)')).toEqual(['TPP x1 L2X2', 'O2 x1 X2']);
    expect(ligands('CoTPP(O2)(1-MeIm)')).toEqual(['TPP x1 L2X2', 'O2 x1 X', '1-MeIm x1 L']);
  });
  it('reads a pentamethylcyclopentadienyl before a nitrosyl as one, not as a pyridine', () => {
    for (const text of ['NiC5Me5NO', 'NiC5D5NO']) {
      expect(ligands(text).map((l) => l.replace(/C5D5/, 'C5Me5')), text).toEqual(ligands('NiCp*NO').map((l) => l.replace(/Cp\*/, 'C5Me5')));
    }
    expect(counted('NiC5Me5NO')).toEqual(counted('Ni(C5Me5)NO'));
    // (what follows a pyridine written as a formula is still its own ligand: PdC5H5NOAc is a pyridine and an acetate)
    expect(ligands('PdC5H5NOAc')).toEqual(['C5H5N x1 L', 'OAc x1 X']);
  });
});

describe('Expand Label on a group drawn between two bonds', () => {
  /** A chain of seven carbons – [bridge] – C(–CONH–F), with the amide arm turned by `arm` and the chain by `deg`; `beside`: the amide on the label itself. */
  function built(bridge: string, deg: number, arm: number, beside = false): { doc: Doc; id: number } {
    const doc = new Doc();
    const dir = (a: number, r: number, from = { x: 0, y: 0 }) => ({ x: from.x + r * Math.cos(a * Math.PI / 180), y: from.y + r * Math.sin(a * Math.PI / 180) });
    const id = doc.edit('Draw', () => {
      const put = (q: { x: number; y: number }, z = 6, more = {}) => doc.addAtom(q.x, q.y, z, more).id;
      const lab = put({ x: 0, y: 0 }, 6, { label: bridge });
      let left = put({ x: -20, y: 0 });
      doc.addBond(lab, left);
      for (let k = 2; k <= 7; k++) { const n = put({ x: -20 * k, y: k % 2 ? 0 : 10 }); doc.addBond(left, n); left = n; }
      const rp = dir(deg, 20), r = beside ? lab : put(rp);
      if (!beside) doc.addBond(lab, r);
      const ap = beside ? rp : dir(arm, 20, rp), am = put(ap, 6, { label: 'CONH' });
      doc.addBond(r, am);
      doc.addBond(am, put(dir(arm, 20, ap), 9));
      return lab;
    });
    return { doc, id };
  }
  const written = (doc: Doc) => canon(toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock);
  it('leaves an amide drawn beside it saying what it said', () => {
    let turned = 0;
    // (the amide one atom away from the label, and joined straight to it)
    for (const beside of [false, true]) for (const bridge of ['CH2CH2', 'CH2CH2CH2']) for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) for (const arm of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const { doc, id } = built(bridge, deg, arm, beside);
      const before = written(doc);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect(written(doc), `${bridge} ${deg} ${arm}${beside ? ' beside' : ''}`).toBe(before);
      if (before.includes('NC(=O)F')) turned++;
    }
    // (the amide is drawn both ways round among these: the drawings are not all the same compound)
    expect(turned).toBeGreaterThan(0);
  });
  it('leaves a mapped atom number on the atom it was given to', () => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, 6, { label: 'CONH', mapNo: 1 }).id;
      const l = doc.addAtom(-17, 10, 6).id, r = doc.addAtom(17, 10, 6).id;
      doc.addBond(doc.addAtom(34, 0, 6).id, r);
      doc.addBond(a, l); doc.addBond(a, r);
      return a;
    });
    const mapped = () => canon(toMolfile(doc, doc.atoms.keys(), '', { maps: true, files: true }).molblock);
    const before = mapped();
    expect(before).toContain(':1]');
    doc.edit('Expand Label', () => { expandBetween(doc, id); });
    expect(mapped()).toBe(before);
  });
});

describe('a ring drawn on an atom that is bonded to a metal', () => {
  /** The orders of the bonds at the atom a benzene is drawn on, which is bonded to `other`. */
  function ring(z: number, other: number): number[] {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0, z).id;
      doc.addBond(doc.addAtom(-20, 0, other).id, a);
      return a;
    });
    doc.edit('Ring', () => { placeRing(doc, ringOnAtom(doc.atoms.get(id)!, ringDir(doc, id), 6, 20), { aromatic: true }); });
    return [...doc.bonds.values()].filter((b) => b.a1 === id || b.a2 === id).map((b) => b.order).sort();
  }
  it('leaves a boron the three bonds it has room for', () => {
    // (boron's three bonds: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapter 6)
    expect(ring(5, 46)).toEqual(ring(5, 6));
    expect(ring(5, 46)).toEqual([1, 1, 1]);
    // (a carbon and a silicon bonded to a metal are as they were, and so is a nitrogen, whose bond to it is the lone pair it gives)
    for (const z of [6, 14]) expect(ring(z, 46), String(z)).toEqual(ring(z, 6));
    expect(ring(7, 46)).toEqual([1, 1, 2]);
  });
});

describe('a drawing with a line from every atom of a chain to one metal', () => {
  it('is read without looking through the chain again for every atom', () => {
    // (before: 1.4 s for 4,000 atoms, and four times that for 8,000; the test asks how the time grows,
    // so that it says the same thing on a busy machine as on a quiet one)
    const took = (atoms: number): number => {
      const doc = new Doc();
      let metal = 0;
      doc.edit('Draw', () => {
        metal = doc.addAtom(0, 0, 26).id;
        let last = -1;
        for (let k = 0; k < atoms; k++) {
          const a = doc.addAtom(20 + 20 * k, 40, 6).id;
          if (last >= 0) doc.addBond(last, a);
          doc.addBond(metal, a, 1, 'dative');
          last = a;
        }
      });
      const at = performance.now();
      expect(lineLigands(doc, [metal], new Set(doc.atoms.keys()))[0]?.atoms.length).toBe(atoms);
      return Math.max(1, performance.now() - at);
    };
    // (four times the atoms took sixteen times as long; now it takes about four times as long)
    expect(took(8000) / took(2000)).toBeLessThan(12);
  });
});

describe('a label whose ligands are written without brackets', () => {
  it('reads halides in brackets of their own as the bare ones are read', () => {
    for (const [one, other] of [['Pd(Cl)2OEt2', 'PdCl2OEt2'], ['Mg(Br)2OEt2', 'MgBr2OEt2'], ['V(Cl)3OEt2', 'VCl3OEt2']]) expect(reads(one), one).toBe(reads(other));
    // (an alkoxide of the metal's usual state is still an alkoxide)
    expect(reads('Ti(Cl)2(OiPr)2')).toBe(reads('TiCl2(OiPr)2'));
    // (a group in brackets that starts with a halogen is the group, not that many halides)
    expect(reads('Ti(F3C)2OEt2')).toBe(reads('Ti(CF3)2(OEt)2'));
    expect(reads('Zr(F5C6)2OMe2')).toBe(reads('Zr(C6F5)2(OMe)2'));
  });
  it('reads a thiocyanate or a cyanate as the salt in brackets is read', () => {
    // (the salt in brackets is written as its ions, the one without them with its bonds drawn: the same compound either way)
    for (const [one, other] of [['CaSCN2', 'Ca(SCN)2'], ['BaSCN2', 'Ba(SCN)2'], ['MgSCN2', 'Mg(SCN)2'], ['SrOCN2', 'Sr(OCN)2']]) {
      expect(mass(one), one).toBe(mass(other));
    }
    // (calcium cyanamide, CaCN2, is still the cyanamide and not two cyanides: Greenwood and Earnshaw,
    // Chemistry of the Elements, 2nd ed., 1997, chapter 8)
    expect(reads('CaCN2')).not.toBe(reads('Ca(CN)2'));
  });
  it('reads a leading N2 on a bond as the azo group the abbreviation gives', () => {
    for (const [one, other] of [['N2CH2CH3', 'N2Et'], ['N2CHMe2', 'N2iPr'], ['N2CH2CH2CH3', 'N2Pr']]) expect(reads(one, 1), one).toBe(reads(other, 1));
    // (a diazo compound of its own, with room for the N2, is still one: ethyl diazoacetate, PubChem CID 7295)
    expect(reads('N2CHCO2Et')).toBe(canon('CCOC(=O)C=[N+]=[N-]'));
    // (a carbon written with a bond short, N2CHPh on a bond, is read as it was, as the diazo compound it names)
    expect(reads('N2CHPh', 1)).toBe(canon('CC(=[N+]=[N-])c1ccccc1'));
  });
});

describe('a thiolate bridging an aluminum and a transition metal', () => {
  /** Which atom the bridging sulfur gives its pair to (the dative bond's other end), with `extra` drawn on the aluminum. */
  function bridged(extra: 'none' | 'partial' | 'hydrogen'): string {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const al = doc.addAtom(-20, 0, 13, { label: 'AlMe2' }).id;
      const pd = doc.addAtom(20, 0, 46).id;
      const s = doc.addAtom(0, 20, 16, { label: 'SPh' }).id;
      doc.addBond(s, al); doc.addBond(s, pd);
      if (extra === 'partial') doc.addBond(al, doc.addAtom(-40, -20, 8).id, 0.5);
      if (extra === 'hydrogen') doc.addBond(al, doc.addAtom(-40, -20, 8).id, 1, 'hydrogen');
    });
    const text = toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock;
    const atoms = [...text.matchAll(/^M {2}V30 (\d+) ([A-Z][a-z]?) /gm)].map((m) => [m[1], m[2]] as const);
    const dative = /^M {2}V30 \d+ 9 (\d+) (\d+)$/m.exec(text);
    return dative ? `${atoms.find(([i]) => i === dative[1])?.[1]}→${atoms.find(([i]) => i === dative[2])?.[1]}` : 'none';
  }
  it('gives it to the same metal whatever contacts are drawn on the aluminum', () => {
    expect(bridged('none')).toBe('S→Pd');
    expect(bridged('partial')).toBe('S→Pd');
    expect(bridged('hydrogen')).toBe('S→Pd');
  });
});

describe('the outside findings on these fixes', () => {
  it('reads an acyl or sulfoxide end after a nitro group as its other spelling is', () => {
    for (const [one, other] of [['NO2CH2C(O)', 'O2NCH2C(O)'], ['NO2CH2S(O)', 'O2NCH2S(O)'], ['NO2CH(Me)C(O)', 'O2NCH(Me)C(O)']]) expect(reads(one, 1), one).toBe(reads(other, 1));
    // (no source needed: the nitromethyl ketone drawn out atom by atom, its methyl the bond's other end)
    expect(reads('NO2CH2C(O)', 1)).toBe(canon('CC(=O)C[N+](=O)[O-]'));
  });
  it('keeps the dioxo porphyrins of ruthenium, osmium, molybdenum and tungsten', () => {
    // (trans-dioxoruthenium(VI) porphyrins: Groves and Quinn, J. Am. Chem. Soc. 1985, 107, 5790)
    for (const m of ['Ru', 'Os', 'Mo', 'W']) expect(ligands(`${m}(TPP)O2`), m).toEqual(['TPP x1 L2X2', 'O x2 X2']);
    expect(reads('Fe(TPP)(1-MeIm)O2')).toBe(reads('Fe(TPP)(1-MeIm)(O2)'));
  });
  it('counts the bonds of the carbon after or before N2, however its groups are written', () => {
    for (const [one, smiles] of [['N2CH(Me)CH2CH3', 'CN=NC(C)CC'], ['N2CH=CH2', 'CN=NC=C'], ['N2CH(OH)CH3', 'CN=NC(C)O']]) expect(reads(one, 1), one).toBe(canon(smiles));
    // (no source needed: the hydrazine it was read as before; a carbon with three groups and an N2 is none: refused, not read as another compound)
    expect(reads('Me(CH2CH3)CHN2')).not.toBe(canon('CCC(C)NN'));
  });
  it('keeps hydrides in brackets on a main-group metal hydrides', () => {
    expect(reads('AlCl(H2)')).toBe(canon('[AlH2]Cl'));
  });
  it('still uses a ligand type set by hand by the name the ligand had before', () => {
    const { doc, id } = drawn('PdOCOCF3');
    const type = () => countElectrons(doc, id)[0].ligands.find((l) => l.name === 'OCOCF3')?.type;
    expect(type()).toBe('X');
    doc.edit('type', () => { doc.updateAtom(id, { ecount: { types: { 'OAc|X': 'LX' } } }); });
    expect(type()).toBe('LX');
    // (one set by its own name goes first)
    doc.edit('type', () => { doc.updateAtom(id, { ecount: { types: { 'OAc|X': 'LX', 'OCOCF3|X': 'L' } } }); });
    expect(type()).toBe('L');
  });
  it('takes an acetate for a counterion however it is spelled', () => {
    expect(counted('Pt(NH3)4(OAc)OCOCH3').map((c) => c.slice(0, 2))).toEqual(counted('Pt(NH3)4(OAc)2').map((c) => c.slice(0, 2)));
  });
});

/** A bromo compound with one stereocenter, as a file has it, with or without the label's text; its engine never answers. */
function fromFile(text: boolean): Doc {
  const tag = '<objecttag TagType="Unknown" Name="stereo"><t p="105 95"><s font="3" size="8" color="0">(S)</s></t></objecttag>';
  const { doc } = readCdxml(`<?xml version="1.0"?><CDXML BondLength="14.4"><page id="9"><fragment id="8">
<n id="1" p="100 100" AS="S"${text ? ' ShowAtomStereo="yes"' : ''}>${text ? tag : ''}</n>
<n id="2" p="87.5 92.8"/><n id="3" p="100 114.4" Element="7" NumHydrogens="2"><t p="100 114.4"><s font="3" size="10" face="96">NH2</s></t></n>
<n id="4" p="112.5 92.8"/><n id="5" p="125 100"/><n id="6" p="137.5 92.8" Element="35"><t p="137.5 92.8"><s font="3" size="10" face="96">Br</s></t></n>
<b id="11" B="1" E="2"/><b id="12" B="1" E="3" Display="WedgeBegin"/><b id="13" B="1" E="4"/><b id="14" B="4" E="5"/><b id="15" B="5" E="6"/>
</fragment></page></CDXML>`);
  doc.stereo = new LiveStereo(doc, () => new Promise(() => []));
  return doc;
}

describe('what a file keeps of a label that could not be worked out again', () => {
  const saved = (doc: Doc) => writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: true });
  const far = (doc: Doc) => { const br = [...doc.atoms.values()].find((a) => a.z === 35)!; doc.edit('F', () => doc.updateAtom(br.id, { z: 9 })); };
  it('stays while nothing in the structure has changed', () => {
    expect(saved(fromFile(true))).toMatch(/AS="S"[\s\S]*\(S\)/);
    expect(saved(fromFile(false))).toContain('AS="S"');
  });
  it('goes, with its descriptor, once an atom anywhere in the structure has', () => {
    for (const text of [true, false]) {
      const doc = fromFile(text);
      far(doc);
      const out = saved(doc);
      expect(out).not.toContain('(S)');
      expect(out).not.toContain('AS="S"');
      // (it is still asked to be shown, where it was)
      expect(out.includes('ShowAtomStereo="yes"')).toBe(text);
    }
  });
  it('is told before the drawing is moved to its first page', () => {
    const doc = fromFile(true), was = staleStereoLabels(doc);
    doc.edit('Move', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x + 500 }); });
    expect(writeCdxml(doc, { name: 'a.cdxml', staleStereoOut: was })).toContain('(S)');
    expect(saved(doc)).not.toContain('(S)');
  });
});
