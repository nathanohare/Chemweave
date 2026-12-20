// @vitest-environment jsdom
//
// Chemistry file formats, low findings (batch 1367): files test-built here, chemistry from textbooks.

import { describe, it, expect } from 'vitest';
import { readMolfile, readMrv, readRxnFile, readSdfMols, writeMolFile, writeMrvFile, sceneToDoc, writeRxnFile, writeSdfFile } from '../src/io/chem-formats';
import { ACS_1996 } from '../src/style';
import { readCml } from '../src/io/cml';
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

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
