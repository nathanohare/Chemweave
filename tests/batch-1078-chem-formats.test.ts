// @vitest-environment jsdom
// Chemistry file format lows (coordinators #1078, and two items of #1184). Every file here is written
// by hand in the test, or by Chemweave's own writers, from the formats' published descriptions; the
// chemistry is textbook:
// - molfiles: BIOVIA CTfile Formats (2020): V3000 bond type 9 is a coordination (dative) bond; the
//   SUP S-group with ATOMS=, XBONDS= and LABEL= is an abbreviation; M  RGP is a property line of the
//   properties block, after the bond block (never the three header lines).
// - Marvin documents (MRV): a bond's bondStereo with convention="MDL" takes the molfile's bond stereo
//   numbers, conventionValue 3 the "either" (cis or trans) double bond and 4 the "either" single bond,
//   as RDKit's Marvin reader and writer map them (Code/GraphMol/MarvinParse, MarvinParser.cpp and
//   MarvinWriter.cpp, Bond::EITHERDOUBLE).
// - Carbon dioxide CO2 (PubChem CID 280), carbon disulfide CS2 (CID 6348) and sulfur trioxide SO3
//   (CID 24682) are neutral molecules: as a ligand each gives the metal a lone pair and keeps its own
//   bonds (O=C=O, S=C=S, three S=O).
// - Group 13 acceptors (Al, Ga) take a fourth bond from a bridging chloride as an ate complex,
//   Cl⁺–Al⁻ (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 7).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { readCmlFile, readMolfile, readMrv, readSdfMols, writeCmlFile, writeMolFile, writeMrvFile } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

/** A palladium with the label joined to it by a dative bond (the label's first atom gives the pair). */
const onPd = (label: string) => {
  const d = newDoc();
  d.edit('Draw', () => { const pd = d.addAtom(0, 0, 46).id; const lab = d.addAtom(30, 0, 6, { label }).id; d.addBond(lab, pd, 1, 'dative'); });
  return d;
};

describe('a label joined only by a dative bond, reopened from a molfile', () => {
  for (const label of ['CO2', 'CS2', 'SO3']) {
    it(`keeps ${label} on a metal as its label, not drawn out`, () => {
      const m = readMolfile(writeMolFile(onPd(label)).text)!;
      expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', label]);
      expect(m.bonds).toEqual([expect.objectContaining({ order: 1, dative: true })]);
    });
  }

  it('reads another program’s CO2 group on a metal as the label', () => {
    // O=C=O as an abbreviation, its carbon giving palladium a pair (bond type 9, donor first)
    const file = [
      'CO2 on Pd', '  Other   2D', '',
      '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 Pd 0 0 0 0', 'M  V30 2 C 2 0 0 0', 'M  V30 3 O 2.5 -0.866 0 0', 'M  V30 4 O 2.5 0.866 0 0',
      'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 2 2 3', 'M  V30 2 2 2 4', 'M  V30 3 9 2 1', 'M  V30 END BOND',
      'M  V30 BEGIN SGROUP', 'M  V30 1 SUP 0 ATOMS=(3 2 3 4) XBONDS=(1 3) LABEL=CO2', 'M  V30 END SGROUP',
      'M  V30 END CTAB', 'M  END', '',
    ].join('\n');
    const m = readMolfile(file)!;
    expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', 'CO2']);
  });

  it('still reads labels written with the dative bond counted as a single one (NH3, THF, PPh3)', () => {
    for (const label of ['NH3', 'THF', 'PPh3', 'MeCN', 'py']) {
      const m = readMolfile(writeMolFile(onPd(label)).text)!;
      expect(m.atoms.map((a) => a.sym)).toEqual(['Pd', label]);
    }
  });

  it('keeps CO2 on a metal as its label through a Marvin document', () => {
    const s = readMrv(writeMrvFile(onPd('CO2')).text)!;
    expect(s.mols.flatMap((m) => m.atoms.map((a) => a.sym)).sort()).toEqual(['CO2', 'Pd']);
  });
});

/** N-methyl ethanimine's C=N drawn crossed (either), or a cyclohexene's ring double bond drawn so. */
const crossed = (ring: boolean) => {
  const d = newDoc();
  d.edit('Draw', () => {
    if (ring) {
      const ids = Array.from({ length: 6 }, (_, k) => d.addAtom(30 * Math.cos(k * Math.PI / 3), 30 * Math.sin(k * Math.PI / 3), 6).id);
      ids.forEach((id, k) => d.addBond(id, ids[(k + 1) % 6], k === 0 ? 2 : 1, k === 0 ? 'wavy' : undefined));
    } else {
      const c1 = d.addAtom(0, 0, 6), c2 = d.addAtom(26, 15, 6), n = d.addAtom(52, 0, 7), c3 = d.addAtom(78, 15, 6);
      d.addBond(c1.id, c2.id); d.addBond(c2.id, n.id, 2, 'wavy'); d.addBond(n.id, c3.id);
    }
  });
  return d;
};

describe('crossed (either) double bonds in Marvin and CML files', () => {
  for (const [name, write, read] of [['MRV', writeMrvFile, readMrv], ['CML', writeCmlFile, readCmlFile]] as const) {
    it(`${name}: writes and reads back a crossed double bond`, () => {
      const out = write(crossed(false));
      expect(out.text).toContain('conventionValue="3"');
      // (Marvin's own form: no note; plain CML says other readers may not know it)
      expect((out.notes ?? []).some((n) => /crossed/.test(n))).toBe(name === 'CML');
      const bonds = read(out.text)!.mols.flatMap((m) => m.bonds);
      expect(bonds.filter((b) => b.order === 2).map((b) => b.stereo)).toEqual(['wavy']);
    });

    // (the maintainer's decision, 2026-12: a save does not change a crossed double bond to a plain one
    // on its own; before, one in a six-membered ring, which is cis, was written plain)
    it(`${name}: a ring double bond drawn crossed is written crossed too`, () => {
      expect(write(crossed(true)).text).toContain('conventionValue="3"');
    });
  }

  it('reads a Marvin document’s either double bond', () => {
    const mrv = `<?xml version="1.0"?><cml><MDocument><MChemicalStruct><molecule molID="m1">
<atomArray><atom id="a1" elementType="C" x2="0" y2="0"/><atom id="a2" elementType="C" x2="1.54" y2="0"/><atom id="a3" elementType="N" x2="2.31" y2="1.33"/><atom id="a4" elementType="C" x2="3.85" y2="1.33"/></atomArray>
<bondArray><bond id="b1" atomRefs2="a1 a2" order="1"/><bond id="b2" atomRefs2="a2 a3" order="2"><bondStereo convention="MDL" conventionValue="3"/></bond><bond id="b3" atomRefs2="a3 a4" order="1"/></bondArray>
</molecule></MChemicalStruct></MDocument></cml>`;
    const bonds = readMrv(mrv)!.mols.flatMap((m) => m.bonds);
    expect(bonds.find((b) => b.order === 2)?.stereo).toBe('wavy');
  });
});

describe('a labelled group 13 metal in a chloride bridge (#1184)', () => {
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const canon = (mb: string) => { const m = RDKit.get_mol(mb); if (!m) return null; try { return m.get_smiles() as string; } finally { m.delete(); } };
  // Cl bridging Ti and an AlMe2: the label on an atom whose own element isn't the metal (as a file
  // can carry it) is written as the same ate complex as aluminum drawn with its two methyls
  const bridge = (labelled: boolean, label = 'AlMe2') => {
    const d = newDoc();
    d.edit('Draw', () => {
      const cl = d.addAtom(0, 0, 17), ti = d.addAtom(-30, 0, 22);
      const al = labelled ? d.addAtom(30, 0, 6, { label }) : d.addAtom(30, 0, 13);
      d.addBond(cl.id, ti.id); d.addBond(cl.id, al.id);
      if (!labelled) for (const dy of [-12, 12]) d.addBond(al.id, d.addAtom(45, dy, 6).id);
      d.addBond(ti.id, d.addAtom(-45, 10, 17).id);
    });
    const mb = toMolfile(d, d.atoms.keys()).molblock;
    const lines = mb.split('\n');
    const el = (n: number) => lines[3 + n].slice(31, 34).trim();
    // the formal charges by element, from the M  CHG lines (BIOVIA CTfile Formats, V2000 properties block)
    const charges: string[] = [];
    for (const l of lines.filter((x) => x.startsWith('M  CHG'))) {
      const f = l.trim().split(/\s+/).slice(3).map(Number);
      for (let i = 0; i < f.length; i += 2) charges.push(`${el(f[i])}${f[i + 1] > 0 ? '+' : '-'}`);
    }
    return { smiles: canon(mb), charges: charges.sort() };
  };
  it('writes the labelled aluminum as the drawn one: Cl⁺ giving its pair to Al⁻', () => {
    expect(bridge(false).charges).toEqual(['Al-', 'Cl+']);
    expect(bridge(true)).toEqual(bridge(false));
    expect(bridge(true, 'GaMe2').charges).toEqual(['Cl+', 'Ga-']);
  });
});

describe('CML bondArray in array form (#1078)', () => {
  // the CML schema 2.4 gives bondArray one convention for the whole array (attributeGroup convention),
  // not one per bond: no bond of an array-form list is read as dative from it
  it('reads every bond of an array-form list as an ordinary bond', () => {
    const cml = `<cml><molecule id="m1"><atomArray atomID="a1 a2 a3" elementType="Pd N C" x2="0 1 2" y2="0 0 0"/>
<bondArray convention="cxn:coord" atomRef1="a2 a2" atomRef2="a1 a3" order="1 1"/></molecule></cml>`;
    const bonds = readCmlFile(cml)!.mols.flatMap((m) => m.bonds);
    expect(bonds).toHaveLength(2);
    expect(bonds.some((b) => b.dative)).toBe(false);
  });
});

describe('M  RGP is read from the properties block only (#1184)', () => {
  // an R# atom with no M  RGP of its own, under header lines and an SD data item that read "M  RGP"
  const mol = (t: string, prog: string, cmt: string) =>
    `${t}\n${prog}\n${cmt}\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n`;
  it('leaves an R# unnumbered when only the header lines say M  RGP', () => {
    expect(readMolfile(mol('M  RGP  1   1   2', '  test', 'M  RGP  1   1   3'))!.atoms[0].sym).toBe('R#');
    const sd = readSdfMols(mol('M  RGP  1   1   2', 'M  RGP  1   1   4', 'M  RGP  1   1   3') + '> <note>\nM  RGP  1   1   5\n\n$$$$\n');
    expect(sd.map((m) => m.atoms[0].sym)).toEqual(['R#']);
  });
});
