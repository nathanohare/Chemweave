// @vitest-environment jsdom
//
// Chemistry file formats, low findings (batch 1367): files test-built here, chemistry from textbooks.

import { describe, it, expect } from 'vitest';
import { readMolfile, readMrv, readRxnFile, readSdfMols, writeMolFile, writeMrvFile, sceneToDoc, writeRxnFile, writeSdfFile } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { readCml } from '../src/io/cml';
import { toMolfile } from '../src/chem/molfile';
import { labelTip } from '../src/chem/label-tip';
import { labelGivesPair } from '../src/chem/given-pairs';
import { addFileNicknames, labelGraph, removeNickname } from '../src/chem/labels';
import { oneBondSmiles } from '../src/chem/expand';
import { countElectrons } from '../src/chem/electrons';
import { Doc, isMetalAtom } from '../src/model';

// Acetate (CH3CO2-, textbook), as a V3000 connection table (BIOVIA CTfile Formats).
const ACETATE_CTAB = [
  'M  V30 BEGIN CTAB',
  'M  V30 COUNTS 4 3 0 0 0',
  'M  V30 BEGIN ATOM',
  'M  V30 1 C 0 0 0 0',
  'M  V30 2 C 1.299 0.75 0 0',
  'M  V30 3 O 2.598 0 0 0 CHG=-1',
  'M  V30 4 O 1.299 2.25 0 0',
  'M  V30 END ATOM',
  'M  V30 BEGIN BOND',
  'M  V30 1 1 1 2',
  'M  V30 2 1 2 3',
  'M  V30 3 2 2 4',
  'M  V30 END BOND',
  'M  V30 END CTAB',
].join('\n');

describe('V3000 RXN files', () => {
  it('does not open a V3000 reaction cut short before its products as a reaction with none', () => {
    // (the COUNTS line names one reactant and one product; the file ends after the reactant)
    const cut = `$RXN V3000\n\n  test\n\nM  V30 COUNTS 1 1\nM  V30 BEGIN REACTANT\n${ACETATE_CTAB}\nM  V30 END REACTANT\n`;
    expect(readRxnFile(cut)).toBeNull();
    const whole = `${cut}M  V30 BEGIN PRODUCT\n${ACETATE_CTAB}\nM  V30 END PRODUCT\nM  END\n`;
    expect(readRxnFile(whole)!.mols.map((m) => m.role)).toEqual(['reactant', 'product']);
  });
});

describe('SD files', () => {
  it('writes text read as chemistry outside a reaction as a structure, as Save As MOL does', () => {
    // (a text box marked as chemistry holding water, H2O: one O and two H, no reaction drawn)
    const d = new Doc();
    d.edit('t', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'H2O' }], justify: 'left', chem: true }); });
    const sd = writeSdfFile(d).text;
    const mols = readSdfMols(sd);
    expect(mols).toHaveLength(1);
    expect(mols[0].atoms.map((a) => a.sym).filter((e) => e !== 'H')).toEqual(['O']);
  });
});

describe('RXN files', () => {
  it('says ionic bonds were left out only when the reaction has one, not for a structure beside it', () => {
    // (acetate to acetate, a placeholder step; sodium chloride, Na+ Cl- with an ionic bond, drawn far below it)
    const rxn = `$RXN V3000\n\n  test\n\nM  V30 COUNTS 1 1\nM  V30 BEGIN REACTANT\n${ACETATE_CTAB}\nM  V30 END REACTANT\nM  V30 BEGIN PRODUCT\n${ACETATE_CTAB}\nM  V30 END PRODUCT\nM  END\n`;
    const d = sceneToDoc(readRxnFile(rxn)!, ACS_1996).doc;
    expect(d.arrows.size).toBe(1);
    const before = writeRxnFile(d).notes ?? [];
    expect(before.join(' ')).not.toMatch(/ionic/);
    d.edit('salt', () => { d.addBond(d.addAtom(0, 600, 11, { charge: 1 }).id, d.addAtom(20, 600, 17, { charge: -1 }).id, 1, 'ionic'); });
    expect((writeRxnFile(d).notes ?? []).join(' ')).not.toMatch(/ionic/);
    // (an SD file holds every structure: there the note stays)
    expect((writeSdfFile(d).notes ?? []).join(' ')).toMatch(/ionic bonds left out/);
  });
});

describe('Marvin files', () => {
  it('keeps braces that are part of a text box\'s text, and still drops Marvin\'s formatting codes', () => {
    const d = new Doc();
    d.edit('t', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: '13C{1H} NMR' }], justify: 'left' }); });
    const back = readMrv(writeMrvFile(d).text)!;
    expect(back.texts.map((t) => t.text)).toEqual(['13C{1H} NMR']);
    const coded = '<cml><MDocument><MTextBox id="o1"><Field name="text">{D font=SansSerif,size=18,bold}{fg=#000000}NaBH4</Field><MPoint x="5" y="1.5"/><MPoint x="6" y="1"/></MTextBox></MDocument></cml>';
    expect(readMrv(coded)!.texts.map((t) => t.text)).toEqual(['NaBH4']);
  });
});

// N-methylethanimine, CH3CH=NCH3 (textbook imine), its C=N drawn crossed: either E or Z.
const imineCml = (mark: string) => `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">
<atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.3" y2="0.75"/><atom id="a3" elementType="N" x2="2.6" y2="0"/><atom id="a4" elementType="C" x2="3.9" y2="0.75"/></atomArray>
<bondArray><bond id="b1" atomRefs2="a1 a2" order="S"/><bond id="b2" atomRefs2="a2 a3" order="D">${mark}</bond><bond id="b3" atomRefs2="a3 a4" order="S"/></bondArray>
</molecule></cml>`;

describe('bond stereo marks given as MDL convention values', () => {
  it('Word (Chem4Word CML): reads a crossed double bond given as MDL conventionValue 3', () => {
    const c = readCml(imineCml('<bondStereo convention="MDL" conventionValue="3"/>'))!;
    expect(c.bonds.find((b) => b.order === 2)?.display).toBe('wavy');
  });

  // (alanine's alpha carbon, CH3-CH(NH2)-COOH as a skeleton, with its C-N bond wedged or hashed)
  const wedged = (stereo: string) => `<?xml version="1.0"?><cml><MDocument><MChemicalStruct><molecule molID="m1">
<atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.54" y2="0"/><atom id="a3" elementType="N" x2="0" y2="1.54"/><atom id="a4" elementType="C" x2="-1.54" y2="0"/></atomArray>
<bondArray><bond id="b1" atomRefs2="a1 a2" order="1"/><bond id="b2" atomRefs2="a1 a3" order="1">${stereo}</bond><bond id="b3" atomRefs2="a1 a4" order="1"/></bondArray>
</molecule></MChemicalStruct></MDocument></cml>`;
  // (BIOVIA CTfile Formats, bond stereo of a single bond: 1 wedge (up), 6 hash (down), 4 either; and
  // the CML schema's bondStereo dictRefs cml:W and cml:H)
  it('Marvin: reads wedges given as MDL values 1 and 6 and as cml:W and cml:H dictRefs', () => {
    const mark = (st: string) => readMrv(wedged(st))!.mols[0].bonds[1].stereo;
    expect(mark('<bondStereo convention="MDL" conventionValue="1"/>')).toBe('wedge');
    expect(mark('<bondStereo convention="MDL" conventionValue="6"/>')).toBe('hash');
    expect(mark('<bondStereo dictRef="cml:W"/>')).toBe('wedge');
    expect(mark('<bondStereo dictRef="cml:H"/>')).toBe('hash');
  });
});

describe('labels joined to a metal by a dative bond', () => {
  const onPd = (label: string, iso = 0) => {
    const d = new Doc();
    d.edit('Draw', () => { const pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, 6, { label, ...(iso ? { isotope: iso } : {}) }).id; d.addBond(lab, pd, 1, 'dative'); });
    return d;
  };
  it('writes dinitrogen and dioxygen as N≡N and O=O, not as hydrazine and hydrogen peroxide', () => {
    // (N2, N≡N, and O2, O=O, as each is; a dative bond from the ligand to the metal, V3000 bond type 9)
    for (const [label, order] of [['N2', 3], ['O2', 2]] as const) {
      const lines = writeMolFile(onPd(label)).text.split('\n');
      const bonds = lines.filter((l) => /^M {2}V30 \d+ \d+ \d+ \d+$/.test(l)).map((l) => l.split(/\s+/).slice(3, 6).map(Number));
      expect(bonds, label).toContainEqual([order, 2, 3]);
      expect(readMolfile(writeMolFile(onPd(label)).text)!.atoms.map((a) => a.sym), label).toEqual(['Pd', label]);
    }
  });

  it('reopens a 13CO2 label on a metal from a Marvin file as the label, with its mass number', () => {
    const s = readMrv(writeMrvFile(onPd('CO2', 13)).text)!;
    const atoms = s.mols.flatMap((m) => m.atoms);
    expect(atoms.map((a) => a.sym).sort()).toEqual(['CO2', 'Pd']);
    expect(atoms.find((a) => a.sym === 'CO2')?.iso).toBe(13);
  });

  it('keeps another program\'s carboxylate group labelled CO2 on a metal drawn out, not as a CO2 label with a charge', () => {
    // (a C(=O)O- group, its carbon joined to palladium by a coordination bond, V3000 type 9, labelled CO2)
    const file = [
      'CO2 on Pd', '  Other   2D', '',
      '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 Pd 0 0 0 0', 'M  V30 2 C 2 0 0 0', 'M  V30 3 O 2.5 -0.866 0 0 CHG=-1', 'M  V30 4 O 2.5 0.866 0 0',
      'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 2 3', 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
      'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
      'M  V30 END CTAB', 'M  END', '',
    ].join('\n');
    const m = readMolfile(file)!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'C', 'O', 'O']);
    expect(m.atoms.map((a) => a.charge ?? 0)).toEqual([0, 0, -1, 0]);
  });
});

describe('a label with the metal written last', () => {
  it('writes a chloride bridging titanium and a Me2Al label as AlMe2 is written: an ate complex, Cl+ and Al-', () => {
    // (the Ti-Cl-Al bridge of the Tebbe reagent, Cp2Ti(mu-Cl)(mu-CH2)AlMe2: the chloride gives aluminum its pair)
    const charges = (label: string) => {
      const d = new Doc();
      d.edit('Draw', () => { const ti = d.addAtom(0, 0, 22).id; const cl = d.addAtom(20, 0, 17).id; const al = d.addAtom(40, 0, 6, { label }).id; d.addBond(ti, cl); d.addBond(cl, al); });
      return toMolfile(d, [...d.atoms.keys()], '').molblock.split('\n').filter((l) => l.startsWith('M  CHG')).join('');
    };
    expect(charges('AlMe2')).toMatch(/M {2}CHG {2}2 {3}2 {3}1 {3}3 {2}-1/);
    expect(charges('Me2Al')).toBe(charges('AlMe2'));
  });
});

// Review fixes (batch 1367, second round).

// A Marvin document with palladium and a superatom group labelled `title` joined to it by a
// coordination bond (cxn:coord), its atoms and bonds given; `ours` marks it as written here.
const mrvOnPd = (title: string, atoms: string, bonds: string, ours = false) => `<?xml version="1.0" encoding="UTF-8"?>
<cml xmlns="http://www.chemaxon.com" version="ChemAxon file format v20.20.0${ours ? ', generated by Chemweave' : ''}"><MDocument><MChemicalStruct>
<molecule molID="m1"><atomArray><atom id="a1" elementType="Pd" x2="0" y2="0"/><atom id="a9" elementType="R" sgroupRef="sg1" x2="2" y2="0"/></atomArray>
<bondArray><bond id="b9" atomRefs2="a9 a1" convention="cxn:coord"/></bondArray>
<molecule molID="m2" id="sg1" role="SuperatomSgroup" title="${title}"><atomArray>${atoms}</atomArray><bondArray>${bonds}</bondArray></molecule>
</molecule></MChemicalStruct></MDocument></cml>`;

describe('labels joined to a metal by a dative bond, review fixes', () => {
  const onPd = (label: string, opts: { charge?: number } = {}) => {
    const d = new Doc();
    let pd = 0;
    d.edit('Draw', () => { pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, 6, { label, ...opts }).id; d.addBond(lab, pd, 1, 'dative'); });
    return { d, pd };
  };

  it('keeps another program\'s Marvin carboxylate group labelled CO2 on a metal drawn out, not as a CO2 label with a charge', () => {
    // (a C(=O)O- group, its carbon joined to palladium by a coordination bond, labelled CO2)
    const mrv = mrvOnPd('CO2', '<atom id="a2" elementType="C" sgroupAttachmentPoint="1" x2="2" y2="0"/><atom id="a3" elementType="O" formalCharge="-1" x2="2.8" y2="-1.3"/><atom id="a4" elementType="O" x2="2.8" y2="1.3"/>',
      '<bond id="b1" atomRefs2="a2 a3" order="1"/><bond id="b2" atomRefs2="a2 a4" order="2"/>');
    const atoms = readMrv(mrv)!.mols.flatMap((m) => m.atoms);
    expect(atoms.map((a) => a.sym).sort()).toEqual(['C', 'O', 'O', 'Pd']);
    expect(atoms.map((a) => a.charge ?? 0).sort()).toEqual([-1, 0, 0, 0]);
  });

  it('reads another program\'s N-N or O-O group labelled N2 or O2 on a metal as the label, in a molfile and a Marvin file', () => {
    // (the label's text says N2 or O2; the file's group has a single bond, V3000 bond type 1, joined by a coordination bond, type 9)
    for (const el of ['N', 'O']) {
      const file = [`${el}2 on Pd`, '  Other   2D', '', '  0  0  0     0  0            999 V3000',
        'M  V30 BEGIN CTAB', 'M  V30 COUNTS 3 2 1 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 Pd 0 0 0 0', `M  V30 2 ${el} 2 0 0 0`, `M  V30 3 ${el} 3 0 0 0`, 'M  V30 END ATOM',
        'M  V30 BEGIN BOND', 'M  V30 1 1 2 3', 'M  V30 2 9 2 1', 'M  V30 END BOND',
        'M  V30 BEGIN SGROUP', `M  V30 1 SUP 0 ATOMS=(2 2 3) XBONDS=(1 2) LABEL=${el}2`, 'M  V30 END SGROUP', 'M  V30 END CTAB', 'M  END', ''].join('\n');
      expect(readMolfile(file)!.atoms.map((a) => a.sym), el).toEqual(['Pd', `${el}2`]);
      const mrv = mrvOnPd(`${el}2`, `<atom id="a2" elementType="${el}" sgroupAttachmentPoint="1" x2="2" y2="0"/><atom id="a3" elementType="${el}" x2="3" y2="0"/>`, '<bond id="b1" atomRefs2="a2 a3" order="1"/>');
      expect(readMrv(mrv)!.mols.flatMap((m) => m.atoms).map((a) => a.sym).sort(), el).toEqual([`${el}2`, 'Pd']);
    }
  });

  it('writes a charged O2 label on a metal as an O-O chain, not as O=O with a charged oxygen', () => {
    // (an O with a double bond and a -1 charge has three bonds' worth of valence, which oxygen never takes)
    const text = writeMolFile(onPd('O2', { charge: -1 }).d).text;
    const bonds = text.split('\n').filter((l) => /^M {2}V30 \d+ \d+ \d+ \d+$/.test(l)).map((l) => l.split(/\s+/).slice(3, 6).map(Number));
    expect(bonds).toContainEqual([1, 2, 3]);
    expect(bonds).not.toContainEqual([2, 2, 3]);
  });

  it('shows an N2 or O2 label on a metal as dinitrogen or dioxygen in its tooltip, formula and electron count', () => {
    // (N2, N≡N, and O2, O=O: two-electron L ligands, as for a neutral donor on a metal; Crabtree, The
    // Organometallic Chemistry of the Transition Metals, ch. 2, the covalent (neutral ligand) model)
    // (the tooltip draws the pair given as a dative bond from the giving atom, as for PPh3 or en since PR #1308)
    for (const [label, smiles] of [['N2', '*<-N#N'], ['O2', '*<-O=O']] as const) {
      expect(labelTip(label, [0]), label).toMatchObject({ smiles, formula: label });
      const { d, pd } = onPd(label);
      const lig = countElectrons(d, pd)[0]?.ligands.find((l) => l.name === label);
      expect(lig, label).toMatchObject({ l: 1, x: 0 });
      // (the structure the engine is given: the two atoms with the bond of the species, no hydrogens)
      const mb = toMolfile(d, [...d.atoms.keys()], '').molblock.split('\n');
      expect(mb.filter((l) => /^ +\d+ +\d+ +\d+ +\d+$/.test(l)).map((l) => l.trim().split(/\s+/).map(Number)), label).toContainEqual([2, 3, label === 'N2' ? 3 : 2, 0]);
      expect(mb.some((l) => / H /.test(l)), label).toBe(false);
    }
  });

  it('keeps another program\'s 13C group labelled CO2 on a metal drawn out in a Marvin file, as in a molfile, and reads ours as the label', () => {
    const atoms = '<atom id="a2" elementType="C" isotope="13" sgroupAttachmentPoint="1" x2="2" y2="0"/><atom id="a3" elementType="O" x2="2.8" y2="-1.3"/><atom id="a4" elementType="O" x2="2.8" y2="1.3"/>';
    const bonds = '<bond id="b1" atomRefs2="a2 a3" order="2"/><bond id="b2" atomRefs2="a2 a4" order="2"/>';
    expect(readMrv(mrvOnPd('CO2', atoms, bonds))!.mols.flatMap((m) => m.atoms).map((a) => a.sym).sort()).toEqual(['C', 'O', 'O', 'Pd']);
    const ours = readMrv(mrvOnPd('CO2', atoms, bonds, true))!.mols.flatMap((m) => m.atoms);
    expect(ours.map((a) => a.sym).sort()).toEqual(['CO2', 'Pd']);
    expect(ours.find((a) => a.sym === 'CO2')?.iso).toBe(13);
  });
});

describe('Marvin text boxes, review fixes', () => {
  it('keeps braces typed in a text box and drops only Marvin\'s own formatting codes', () => {
    const texts = ['J{H=7}', '{J = 7 Hz}', '{Boc}2O', '13C{1H}', '{b}bold{/b}'];
    for (const t of texts) {
      const d = new Doc();
      d.edit('t', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: t }], justify: 'left' }); });
      expect(readMrv(writeMrvFile(d).text)!.texts.map((x) => x.text), t).toEqual([t]);
    }
    // (another program's text box: its codes taken out, its own braces kept)
    const box = (field: string) => `<cml><MDocument><MTextBox id="o1"><Field name="text">${field}</Field><MPoint x="5" y="1.5"/><MPoint x="6" y="1"/></MTextBox></MDocument></cml>`;
    expect(readMrv(box('{D font=SansSerif,size=18}{fg=#000000}J{H=7} and {Boc}2O, 13C{1H}'))!.texts[0].text).toBe('J{H=7} and {Boc}2O, 13C{1H}');
    expect(readMrv(box('{size=12}{b}NaBH4{/b}'))!.texts[0].text).toBe('NaBH4');
  });
});

describe('a label with the metal written last, review fixes', () => {
  it('reads Et2AlCl and ClAlEt2 as aluminum, joined by the Al: a chloride bridging titanium and either is written as an ate complex', () => {
    // (diethylaluminum chloride, Et2AlCl: aluminum with two ethyl groups and a chloride; a chloride
    // bridging Ti and it gives the Al its pair, Cl+ and Al-, as for AlMe2 above)
    const written = (label: string) => {
      const d = new Doc();
      let al = 0;
      d.edit('Draw', () => { const ti = d.addAtom(0, 0, 22).id; const cl = d.addAtom(20, 0, 17).id; al = d.addAtom(40, 0, 6, { label }).id; d.addBond(ti, cl); d.addBond(cl, al); });
      const mb = toMolfile(d, [...d.atoms.keys()], '').molblock.split('\n');
      return { metal: isMetalAtom(d.atoms.get(al)), syms: mb.filter((l) => /^ +-?\d+\.\d+ +-?\d/.test(l)).map((l) => l.slice(31, 34).trim()), chg: mb.filter((l) => l.startsWith('M  CHG')).join('') };
    };
    for (const label of ['Et2AlCl', 'ClAlEt2']) {
      const w = written(label);
      expect(w.metal, label).toBe(true);
      // (Ti, the bridging Cl, then the label's atoms from its Al)
      expect(w.syms.slice(0, 3), label).toEqual(['Ti', 'Cl', 'Al']);
      expect(w.chg, label).toMatch(/M {2}CHG {2}2 {3}2 {3}1 {3}3 {2}-1/);
    }
  });
});

describe('electron count of a label with the metal written last', () => {
  it('counts a Cl2Pd label by its palladium and the two chlorides written before it', () => {
    // (triphenylphosphine on palladium: a two-electron L ligand; Crabtree, ch. 2)
    const d = new Doc();
    let pd = 0;
    d.edit('Draw', () => { pd = d.addAtom(0, 0, 6, { label: 'Cl2Pd' }).id; const p = d.addAtom(30, 0, 15, { label: 'PPh3' }).id; d.addBond(p, pd, 1, 'dative'); });
    const c = countElectrons(d, pd);
    expect(c).toHaveLength(1);
    expect(c[0].ligands.map((l) => l.name)).toContain('PPh3');
    // (two one-electron X ligands, as in PdCl2: issue 1293)
    expect(c[0].ligands.find((l) => l.name === 'Cl')).toMatchObject({ x: 1 });
    expect(c[0].x).toBe(2);
    expect(c[0].notes.join(' ')).not.toMatch(/isn't read for its ligands/);
  });
});

describe('RXN and SD notes, review fixes', () => {
  it('says quadruple bonds were written as single only when the reaction has one, not for a structure beside it', () => {
    const rxn = `$RXN V3000\n\n  test\n\nM  V30 COUNTS 1 1\nM  V30 BEGIN REACTANT\n${ACETATE_CTAB}\nM  V30 END REACTANT\nM  V30 BEGIN PRODUCT\n${ACETATE_CTAB}\nM  V30 END PRODUCT\nM  END\n`;
    const d = sceneToDoc(readRxnFile(rxn)!, ACS_1996).doc;
    // (the Re-Re quadruple bond of the octachlorodirhenate ion, [Re2Cl8]2-, drawn far below the reaction, its chlorides left off)
    d.edit('Re2', () => { d.addBond(d.addAtom(0, 600, 75).id, d.addAtom(20, 600, 75).id, 4); });
    expect((writeRxnFile(d).notes ?? []).join(' ')).not.toMatch(/quadruple/);
    expect((writeSdfFile(d).notes ?? []).join(' ')).toMatch(/quadruple/);
  });

  it('names text marked as chemistry that can\'t be read as a structure, left out of an SD file', () => {
    const d = new Doc();
    d.edit('t', () => { d.addCaption({ x: 100, y: 100, runs: [{ text: 'not a formula' }], justify: 'left', chem: true }); });
    expect((writeSdfFile(d).notes ?? []).join(' ')).toMatch(/"not a formula"/);
  });
});

describe('Word (Chem4Word CML) bond stereo dictRefs', () => {
  it('reads wedges given as cml:W and cml:H dictRefs, as the Marvin reader does', () => {
    // (the CML schema's bondStereo dictRefs: cml:W a wedge, cml:H a hash)
    const cml = (ref: string) => `<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">
<atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.54" y2="0"/><atom id="a3" elementType="N" x2="0" y2="1.54"/></atomArray>
<bondArray><bond id="b1" atomRefs2="a1 a2" order="S"/><bond id="b2" atomRefs2="a1 a3" order="S"><bondStereo dictRef="${ref}"/></bond></bondArray></molecule></cml>`;
    expect(readCml(cml('cml:W'))!.bonds.map((b) => b.display)).toContain('wedge');
    expect(readCml(cml('cml:H'))!.bonds.map((b) => b.display)).toContain('hashWedge');
  });
});

// Outside review fixes (batch 1367).

describe('Marvin text boxes, outside review fixes', () => {
  it('opens a Marvin file with a damaged text box quickly, keeping the text as written', () => {
    // (a text box whose formatting code is never closed: the reader reads it in time linear in its length)
    const field = `{${'fg='.repeat(28)}NaBH4`;
    const mrv = `<cml><MDocument><MTextBox id="o1"><Field name="text">${field}</Field><MPoint x="5" y="1.5"/><MPoint x="6" y="1"/></MTextBox></MDocument></cml>`;
    const t0 = performance.now();
    const texts = readMrv(mrv)!.texts.map((x) => x.text);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(texts).toEqual([field]);
    // (a closed list of codes, as Marvin writes them, still comes out)
    const box = (f: string) => `<cml><MDocument><MTextBox id="o1"><Field name="text">${f}</Field><MPoint x="5" y="1.5"/><MPoint x="6" y="1"/></MTextBox></MDocument></cml>`;
    expect(readMrv(box('{fg=#000000,font=Helvetica,size=12,}NaBH4'))!.texts[0].text).toBe('NaBH4');
    expect(readMrv(box('{font=Helvetica, size=12}NaBH4'))!.texts[0].text).toBe('NaBH4');
  });
});

describe('a label with the metal written last, outside review fixes', () => {
  it('joins Me2AlO, Me2AlNH and Me2AlCH2 by their last atom, not by the aluminum', () => {
    // (a dimethylaluminum alkoxide, amide or alkyl, R–O–AlMe2, R–NH–AlMe2, R–CH2–AlMe2: the O, N or C
    // carries both the structure and the aluminum; Elschenbroich, Organometallics, 3rd ed., ch. 7, aluminum)
    for (const [label, z] of [['Me2AlO', 8], ['Me2AlNH', 7], ['Me2AlCH2', 6]] as const) {
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(z);
      const al = g.atoms.findIndex((a) => a.z === 13);
      expect(g.bonds.some((b) => (b.a === 0 && b.b === al) || (b.b === 0 && b.a === al)), label).toBe(true);
    }
    // (with only one-bond groups after it, still read from the aluminum: Et2AlCl, as before)
    expect(labelGraph('Et2AlCl', 1)!.atoms[0].z).toBe(13);
  });

  it('writes a dative bond to ClAlEt2 or EtAlCl2 to the aluminum, the acceptor, not to a chlorine or carbon', () => {
    // (ammonia giving its lone pair to an alkylaluminum chloride, a Lewis acid: the adduct H3N→AlEt2Cl,
    // its N–Al bond at the aluminum; Elschenbroich, Organometallics, 3rd ed., ch. 7, aluminum)
    for (const label of ['ClAlEt2', 'EtAlCl2']) {
      const d = new Doc();
      d.edit('Draw', () => { const al = d.addAtom(0, 0, 6, { label }).id; const n = d.addAtom(30, 0, 7, { label: 'NH3' }).id; d.addBond(n, al, 1, 'dative'); });
      const lines = writeMolFile(d).text.split('\n');
      const syms = lines.filter((l) => /^M {2}V30 \d+ [A-Z][a-z]? -?\d/.test(l)).map((l) => l.split(/\s+/)[3]);
      const coord = lines.find((l) => /^M {2}V30 \d+ 9 \d+ \d+$/.test(l))!.split(/\s+/).slice(4, 6).map(Number);
      expect(coord.map((k) => syms[k - 1]).sort(), label).toEqual(['Al', 'N']);
    }
  });
});

describe('electron count of a label with the metal written last, outside review fixes', () => {
  it('counts ClPd, BrPd and HPd by their palladium, not as a halogen or hydrogen with a Pd ligand', () => {
    // (triphenylphosphine on palladium: a two-electron L ligand; Crabtree, The Organometallic Chemistry
    // of the Transition Metals, ch. 2)
    for (const label of ['ClPd', 'BrPd', 'HPd']) {
      const d = new Doc();
      let pd = 0;
      d.edit('Draw', () => { pd = d.addAtom(0, 0, 6, { label }).id; const p = d.addAtom(30, 0, 15, { label: 'PPh3' }).id; d.addBond(p, pd, 1, 'dative'); });
      const c = countElectrons(d, pd);
      expect(c, label).toHaveLength(1);
      expect(c[0].ligands.map((l) => l.name), label).toContain('PPh3');
      expect(c[0].ligands.map((l) => l.name), label).not.toContain('Pd');
      // (its halide or hydride is one X ligand, as in PdCl: issue 1293)
      expect(c[0].x, label).toBe(1);
      expect(c[0].notes.join(' '), label).not.toContain("isn't read for its ligands");
    }
  });
});

describe('charged O2 labels on a metal, outside review fixes', () => {
  it('keeps a plain bond from a metal to a charged O2 label an ordinary bond in a file, not a coordination bond', () => {
    // (a superoxo ligand, M–O–O⁻ written as O2 with a − on a single bond: an X ligand joined by an
    // ordinary bond, its O giving no lone pair; Crabtree, ch. 2 and the dioxygen complexes of ch. 4)
    const d = new Doc();
    d.edit('Draw', () => { const co = d.addAtom(0, 0, 27).id; const o = d.addAtom(30, 0, 8, { label: 'O2', charge: -1 }).id; d.addBond(co, o, 1); });
    const bonds = writeMolFile(d).text.split('\n').filter((l) => /^M {2}V30 \d+ \d+ \d+ \d+$/.test(l)).map((l) => Number(l.split(/\s+/)[3]));
    expect(bonds).not.toContain(9);
    // (the one rule the molfile writer, the CDXML writer, the tooltip and Contract share says the same;
    // uncharged, dioxygen gives its pair, as an L ligand)
    const o = [...d.atoms.values()][1];
    const b = [...d.bonds.values()][0];
    expect(labelGivesPair(d, o, b, { files: true })).toBe(false);
    expect(labelGivesPair(d, o, b)).toBe(false);
    const e = new Doc();
    e.edit('Draw', () => { const m = e.addAtom(0, 0, 27).id; const n = e.addAtom(30, 0, 7, { label: 'N2' }).id; e.addBond(m, n, 1); });
    expect(labelGivesPair(e, [...e.atoms.values()][1], [...e.bonds.values()][0], { files: true })).toBe(true);
  });

  it('expands a charged O2 label on a metal as the O–O chain the charge goes on, as the file writer does, not as O=O', () => {
    // (an O with a double bond and a −1 charge has three bonds' worth of valence, which oxygen never takes)
    const d = new Doc();
    let o = 0;
    d.edit('Draw', () => { const co = d.addAtom(0, 0, 27).id; o = d.addAtom(30, 0, 8, { label: 'O2', charge: -1 }).id; d.addBond(o, co, 1, 'dative'); });
    expect(oneBondSmiles(d, d.atoms.get(o)!)).not.toMatch(/=/);
    // (uncharged, dioxygen: O=O)
    const e = new Doc();
    let o2 = 0;
    e.edit('Draw', () => { const co = e.addAtom(0, 0, 27).id; o2 = e.addAtom(30, 0, 8, { label: 'O2' }).id; e.addBond(o2, co, 1, 'dative'); });
    expect(oneBondSmiles(e, e.atoms.get(o2)!)).toBe('O=O');
  });
});

describe('abbreviations named like dinitrogen or dioxygen, outside review fixes', () => {
  it('keeps the bonds of an abbreviation named N2 or O2 that a file brings as defined, not as N≡N or O=O', () => {
    // (ethane's two carbons, CH3CH3, defined under the name: its C–C bond single)
    for (const name of ['N2', 'O2']) {
      addFileNicknames({ [name]: 'CC' });
      try {
        const g = labelGraph(name, 0)!;
        expect(g.atoms.filter((a) => !a.dummy).map((a) => a.z), name).toEqual([6, 6]);
        expect(g.bonds.map((b) => b.order), name).toEqual([1]);
      } finally { removeNickname(name); }
    }
    // (no such abbreviation: dinitrogen, N≡N)
    expect(labelGraph('N2', 0)!.bonds.map((b) => b.order)).toEqual([3]);
  });
});

describe('V3000 RXN files, outside review fixes', () => {
  it('does not open a V3000 reaction cut short inside its product, or without its COUNTS line, as a reaction', () => {
    const start = `$RXN V3000\n\n  test\n\nM  V30 COUNTS 1 1\nM  V30 BEGIN REACTANT\n${ACETATE_CTAB}\nM  V30 END REACTANT\nM  V30 BEGIN PRODUCT\n`;
    const product = ACETATE_CTAB.split('\n');
    // (cut right after the product's BEGIN CTAB, after its END BOND, and before its END PRODUCT)
    expect(readRxnFile(`${start}${product[0]}\n`)).toBeNull();
    expect(readRxnFile(`${start}${product.slice(0, -1).join('\n')}\n`)).toBeNull();
    expect(readRxnFile(`${start}${ACETATE_CTAB}\n`)).toBeNull();
    // (a COUNTS line is required by the format, BIOVIA CTfile Formats, V3000 Rxnfile; without it a
    // file cut short can't be told from a whole one)
    expect(readRxnFile(`${start.replace('M  V30 COUNTS 1 1\n', '')}${ACETATE_CTAB}\nM  V30 END PRODUCT\nM  END\n`)).toBeNull();
    // (a connection table without its own COUNTS line, cut before it)
    const bare = ACETATE_CTAB.split('\n').filter((l) => !l.includes('COUNTS')).join('\n');
    expect(readRxnFile(`${start}${bare}\nM  V30 END PRODUCT\nM  END\n`)).toBeNull();
    expect(readRxnFile(`${start}${ACETATE_CTAB}\nM  V30 END PRODUCT\nM  END\n`)!.mols.map((m) => m.role)).toEqual(['reactant', 'product']);
  });
});

describe('SD notes, outside review fixes', () => {
  it('does not name chemical text inside a hidden figure as text that can\'t be read as a structure', () => {
    // (water, H2O, as a text box set to Chemical, in an energy diagram's frame that is hidden)
    const d = new Doc();
    d.edit('t', () => {
      const c = d.addCaption({ x: 100, y: 100, runs: [{ text: 'H2O' }], justify: 'left', chem: true });
      d.addShape({ kind: 'rect', x1: 80, y1: 80, x2: 160, y2: 120, hidden: true, energy: { levels: [] }, frame: { atoms: [], captions: [c.id], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } } as never);
    });
    expect((writeSdfFile(d).notes ?? []).join(' ')).not.toMatch(/H2O/);
  });
});
