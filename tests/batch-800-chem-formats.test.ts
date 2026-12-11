// @vitest-environment jsdom
// Chemistry file formats, medium batch 1 (coordinators #800). Every file here is written by hand in
// the test from the format's published description, and the chemistry is textbook:
// - molfiles: BIOVIA CTfile Formats (2020): the V2000 atom block's dd, the mass difference from the
//   element's usual isotope (-3 to +4), which M  ISO lines replace; the most common isotopes (¹²C, ⁷⁹Br,
//   ³⁵Cl) from NIST SRD 144, Atomic Weights and Isotopic Compositions.
// - CML: the CML schema at xml-cml.org (bondArray in its array form: atomRef1, atomRef2 and order lists).
// - ChemDoodle JSON: iChemLabs' ChemDoodle JSON format (a bond's s "ambiguous").
// - CIF: the IUCr CIF dictionary (_atom_site_type_symbol, _atom_site_occupancy); plutonium is Pu.
// - Lithium aluminum hydride is LiAlH4 (Li⁺ and AlH4⁻); NiPr2 is the diisopropylamino group N(iPr)2.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { readMolfile, readScene, readChemDoodleJson, readCmlFile, sceneToDoc, writeChemDoodleJson, writeMolFile } from '../src/io/chem-formats';
import { readCif } from '../src/chem/cif';
import { elementOf, grow, structureFromCif } from '../src/chem/crystal';
import { toMolfile } from '../src/chem/molfile';
import { isMetalLabel } from '../src/chem/elements';
import { groupStereoLoss, selectedGroup } from '../src/chem/group-smiles';
import { expandSmiles, expandWithMolblock } from '../src/chem/expand';
import { captionMore, captionMoreIn } from '../src/io/cdxml-more';
import { pagesToPrint } from '../src/page-grid';
import { writeCml } from '../src/io/cml';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';
import { axialTags } from '../src/chem/axial';
import { crystalPartialNote } from '../src/design/xray';

const newDoc = () => { const d = new Doc(); d.style = { ...ACS_1996 }; return d; };

/** A one-atom V2000 molfile with the atom line's mass difference `dd` (and any property lines). */
const oneAtom = (sym: string, dd: number, props = '') =>
  `x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 ${sym.padEnd(3)}${String(dd).padStart(2)}  0  0  0  0  0  0  0  0  0  0  0\n${props}M  END\n`;

describe('V2000 mass difference (dd) on the atom line', () => {
  it('reads an isotope given only by the mass difference', () => {
    // ¹³C is ¹²C (the most common) + 1; ⁸¹Br is ⁷⁹Br + 2; ³⁷Cl is ³⁵Cl + 2
    expect(readMolfile(oneAtom('C', 1))!.atoms[0].iso).toBe(13);
    expect(readMolfile(oneAtom('Br', 2))!.atoms[0].iso).toBe(81);
    expect(readMolfile(oneAtom('Cl', 2))!.atoms[0].iso).toBe(37);
    expect(readMolfile(oneAtom('C', 0))!.atoms[0].iso).toBeUndefined();
  });
  it('lets M  ISO replace the atom block for the whole molecule', () => {
    expect(readMolfile(oneAtom('C', 1, 'M  ISO  1   1  14\n'))!.atoms[0].iso).toBe(14);
    // an M  ISO line for another atom still sets this one's back to its usual mass (CTfile: M  ISO supersedes)
    const two = `x\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   1  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  ISO  1   2  18\nM  END\n`;
    const m = readMolfile(two)!;
    expect(m.atoms[0].iso).toBeUndefined();
    expect(m.atoms[1].iso).toBe(18);
  });
});

describe('CML bondArray in its array form', () => {
  it('reads the bonds of an ethene written with attribute arrays', () => {
    const cml = `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">
      <atomArray atomID="a1 a2" elementType="C C" x2="0 1.3" y2="0 0"/>
      <bondArray atomRef1="a1" atomRef2="a2" order="2"/></molecule></cml>`;
    const s = readCmlFile(cml)!;
    expect(s.mols[0].atoms).toHaveLength(2);
    expect(s.mols[0].bonds).toEqual([expect.objectContaining({ a: 0, b: 1, order: 2 })]);
  });
});

describe('ChemDoodle JSON crossed double bonds', () => {
  it('reads an "ambiguous" double bond as crossed (E or Z not known)', () => {
    const json = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 17 }, { x: -10, y: 17 }], b: [{ b: 0, e: 1, o: 2, s: 'ambiguous' }, { b: 1, e: 2 }, { b: 0, e: 3 }] }] });
    const s = readChemDoodleJson(json)!;
    expect(s.mols[0].bonds[0]).toMatchObject({ order: 2, stereo: 'wavy' });
  });
  it('keeps a crossed double bond of 2-butene through writing and reading', () => {
    const d = newDoc();
    d.edit('Build', () => {
      const a = d.addAtom(0, 0), b = d.addAtom(14, 8), c = d.addAtom(28, 0), e = d.addAtom(42, 8);
      d.addBond(a.id, b.id, 1); d.addBond(b.id, c.id, 2, 'wavy'); d.addBond(c.id, e.id, 1);
    });
    const back = sceneToDoc(readScene('cdjson', writeChemDoodleJson(d).text)!, ACS_1996, null, { fromFile: true }).doc;
    expect([...back.bonds.values()].find((b) => b.order === 2)?.display).toBe('wavy');
  });
});

describe('CIF elements and shared sites', () => {
  it('takes any element from the type symbol, Pu included', () => {
    expect(elementOf('Pu1', 'Pu')).toBe('Pu');
    expect(elementOf('Np1', 'Np')).toBe('Np');
    // a label alone keeps its old reading where the letters are unlikely as an element
    expect(elementOf('NO1', null)).toBe('N');
    expect(elementOf('CL1', null)).toBe('Cl');
    expect(elementOf('CM1', null)).toBe('C');
    // a type symbol that is a group's formula is its first element, not nobelium, polonium or copernicium
    expect(elementOf('N1', 'NO3')).toBe('N');
    expect(elementOf('P1', 'PO4')).toBe('P');
    expect(elementOf('C1', 'CN')).toBe('C');
    expect(elementOf('Pu1', 'Pu4+')).toBe('Pu');
  });
  it('still places a symmetry copy that lands on another listed site once', () => {
    // two carbons listed at ±x with the inversion operation as well: each is the other's copy
    const [block] = readCif(`data_inv
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_space_group_symop_operation_xyz
'x, y, z'
'-x, -y, -z'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.075 0 0
C2 C -0.075 0 0
`);
    expect(grow(structureFromCif(block)).atoms).toHaveLength(2);
  });
  it('draws a mixed-occupancy site as one atom, the element with the largest share, and says so', () => {
    const [block] = readCif(`data_mixed
_cell_length_a 5
_cell_length_b 5
_cell_length_c 5
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
Fe1 Fe 0.5 0.5 0.5 0.4
Mn1 Mn 0.5 0.5 0.5 0.6
O1 O 0 0 0 1
`);
    const s = structureFromCif(block);
    // one atom where the file shares the place (as Diamond's default and the CSD show such a site), the Mn
    expect(grow(s).atoms.map((a) => a.element).sort()).toEqual(['Mn', 'O']);
    expect(s.sharedSites).toEqual([{ label: 'Mn1', shares: [{ element: 'Fe', occupancy: 0.4 }, { element: 'Mn', occupancy: 0.6 }] }]);
    expect(crystalPartialNote({ sharedSites: s.sharedSites })).toBe('One site is shared by two or more elements, each drawn as the element with the largest share: Mn1 (Fe 0.4, Mn 0.6).');
    // a tie keeps the first listed; disorder parts at one place (Cl in part 1, Br in part 2) stay apart
    const tie = readCif(`data_tie\n_cell_length_a 5\n_cell_length_b 5\n_cell_length_c 5\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n_atom_site_occupancy\n_atom_site_disorder_group\nFe1 Fe 0.5 0.5 0.5 0.5 .\nMn1 Mn 0.5 0.5 0.5 0.5 .\nCl1 Cl 0.2 0.2 0.2 0.5 1\nBr1 Br 0.2 0.2 0.2 0.5 2\n`)[0];
    expect(structureFromCif(tie).atoms.map((a) => a.element)).toEqual(['Fe', 'Cl', 'Br']);
  });
});

describe('labels with their own isotope or radical in a molfile written here (#566)', () => {
  it('keeps an ¹⁸O methoxy label as the label, with its mass number', () => {
    const d = newDoc();
    d.edit('Build', () => {
      const a = d.addAtom(0, 0), o = d.addAtom(30, 0, 8, { label: 'OMe', isotope: 18 }), c = d.addAtom(60, 0);
      d.addBond(a.id, o.id, 1); d.addBond(o.id, c.id, 1);
    });
    const back = sceneToDoc(readScene('mol', writeMolFile(d).text)!, ACS_1996).doc;
    const label = [...back.atoms.values()].find((x) => x.label === 'OMe');
    expect(label?.isotope).toBe(18);
    // and saved again (review of PR #1074)
    const again = sceneToDoc(readScene('mol', writeMolFile(back).text)!, ACS_1996).doc;
    expect([...again.atoms.values()].find((x) => x.label === 'OMe')?.isotope).toBe(18);
  });
  it('keeps a radical on a methoxy label', () => {
    const d = newDoc();
    d.edit('Build', () => {
      const a = d.addAtom(0, 0), o = d.addAtom(30, 0, 8, { label: 'OMe', radical: 'doublet' });
      d.addBond(a.id, o.id, 1);
    });
    const back = sceneToDoc(readScene('mol', writeMolFile(d).text)!, ACS_1996).doc;
    expect([...back.atoms.values()].find((x) => x.label === 'OMe')?.radical).toBe('doublet');
    const again = sceneToDoc(readScene('mol', writeMolFile(back).text)!, ACS_1996).doc;
    expect([...again.atoms.values()].find((x) => x.label === 'OMe')?.radical).toBe('doublet');
  });
  it('still leaves a group with a mass number on another atom drawn out (another program\'s file)', () => {
    // MeO with ¹³C on the methyl: the OMe label would lose it
    const mb = `x\n  other\n\n  3  2  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n    2.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\n  2  3  1  0\nM  ISO  1   3  13\nM  STY  1   1 SUP\nM  SAL   1  2   2   3\nM  SMT   1 OMe\nM  END\n`;
    expect(readMolfile(mb)!.atoms.map((a) => a.sym)).toEqual(['C', 'O', 'C']);
  });
});

describe('Expand Label keeps the hydrogens of an element with no hydrogen rule', () => {
  it('draws LiAlH4 as Li+ and AlH4− with four H atoms on the aluminum', () => {
    const d = newDoc();
    const a = d.edit('Build', () => d.addAtom(0, 0, 6, { label: 'LiAlH4' }));
    // the chemistry engine's molfile for [Li+].[AlH4-] (RDKit writes Al's valence, 4, in the vvv column)
    const mb = `\n     RDKit          2D\n\n  2  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 Li  0  0  0  0  0 15  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 Al  0  0  0  0  0  4  0  0  0  0  0  0\nM  CHG  2   1   1   2  -1\nM  END\n`;
    d.edit('Expand Label', () => expandWithMolblock(d, a.id, mb));
    const al = [...d.atoms.values()].find((x) => x.z === 13)!;
    expect(al.charge).toBe(-1);
    expect(d.neighbors(al.id).map((n) => n.z)).toEqual([1, 1, 1, 1]);
    expect([...d.atoms.values()].filter((x) => x.z === 3).map((x) => x.charge)).toEqual([1]);
  });
  it('puts none of LiAlH4\'s hydrogens on the lithium', () => {
    const d = newDoc();
    const a = d.edit('Build', () => d.addAtom(0, 0, 6, { label: 'LiAlH4' }));
    const mb = `\n     RDKit          2D\n\n  2  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 Li  0  0  0  0  0 15  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 Al  0  0  0  0  0  4  0  0  0  0  0  0\nM  CHG  2   1   1   2  -1\nM  END\n`;
    d.edit('Expand Label', () => expandWithMolblock(d, a.id, mb));
    const li = [...d.atoms.values()].find((x) => x.z === 3)!;
    const al = [...d.atoms.values()].find((x) => x.z === 13)!;
    const near = Math.hypot(li.x - al.x, li.y - al.y) / 2;
    for (const h of [...d.atoms.values()].filter((x) => x.z === 1)) expect(Math.hypot(h.x - li.x, h.y - li.y)).toBeGreaterThan(near);
  });
  it('expands a contracted pyridine on a metal with its dative bond kept, the ring away from the metal', () => {
    // pyridine, C5H5N (PubChem CID 1049), bound to palladium through N by a dative bond
    const d = newDoc();
    let pd = 0, lab = 0;
    d.edit('Build', () => { pd = d.addAtom(0, 0, 46).id; lab = d.addAtom(30, 0, 6, { label: 'Py1' }).id; d.addBond(lab, pd, 1, 'dative'); });
    // no * where it joins: the dative bond isn't part of the ring's valence
    expect(expandSmiles(d, lab, 'n1ccccc1')).toBe('n1ccccc1');
    // a regular hexagon, the N first, written by hand
    const ring = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((Math.PI / 3) * k), Math.sin((Math.PI / 3) * k)]);
    const sym = ['N', 'C', 'C', 'C', 'C', 'C'];
    const mb = `\n  test\n\n  6  6  0  0  0  0  0  0  0  0999 V2000\n${ring.map(([x, y], k) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${sym[k].padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`).join('\n')}\n${[1, 2, 3, 4, 5, 6].map((k) => `${String(k).padStart(3)}${String(k % 6 + 1).padStart(3)}${String(k % 2 ? 2 : 1).padStart(3)}  0`).join('\n')}\nM  END\n`;
    d.edit('Expand Label', () => expandWithMolblock(d, lab, mb));
    const n = [...d.atoms.values()].find((x) => x.z === 7)!;
    const joins = (d.adj.get(pd) ?? []).map((b) => d.bonds.get(b)!);
    expect(joins.map((b) => [b.a1 === n.id || b.a2 === n.id, b.display])).toEqual([[true, 'dative']]);
    const cs = [...d.atoms.values()].filter((x) => x.z === 6);
    expect(cs.length).toBe(5);
    for (const c of cs) expect(Math.hypot(c.x, c.y)).toBeGreaterThan(Math.hypot(n.x, n.y));
    // an ordinary single bond still takes the *
    const e = newDoc();
    let l2 = 0;
    e.edit('Build', () => { const c = e.addAtom(0, 0); l2 = e.addAtom(30, 0, 6, { label: 'Py1' }).id; e.addBond(c.id, l2, 1); });
    expect(expandSmiles(e, l2, 'c1ccncc1')).toBe('*c1ccncc1');
  });
  it('counts the bond the label hangs from once (AlH2 on a carbon gets two H)', () => {
    const d = newDoc();
    const a = d.edit('Build', () => { const c = d.addAtom(0, 0); const l = d.addAtom(30, 0, 6, { label: 'AlH2' }); d.addBond(c.id, l.id, 1); return l; });
    // *[AlH2] as the engine writes it: Al's valence 3 (two H and the attachment)
    const mb = `\n     RDKit          2D\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 *   0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 Al  0  0  0  0  0  3  0  0  0  0  0  0\n  1  2  1  0\nM  END\n`;
    d.edit('Expand Label', () => expandWithMolblock(d, a.id, mb));
    const al = [...d.atoms.values()].find((x) => x.z === 13)!;
    expect(d.neighbors(al.id).map((n) => n.z).sort()).toEqual([1, 1, 6]);
  });
});

describe('NiPr2 is diisopropylamino, not nickel', () => {
  it('is written to a molfile as N with two isopropyls', () => {
    const d = newDoc();
    d.edit('Build', () => { const c = d.addAtom(0, 0); const n = d.addAtom(30, 0, 7, { label: 'NiPr2' }); d.addBond(c.id, n.id, 1); });
    const syms = toMolfile(d, d.atoms.keys()).molblock.split('\n').slice(4).filter((l) => /^\s+-?\d+\.\d{4}\s+-?\d/.test(l)).map((l) => l.slice(31, 34).trim());
    expect(syms).not.toContain('Ni');
    expect(syms.filter((s) => s === 'N')).toHaveLength(1);
    expect(syms.filter((s) => s === 'C')).toHaveLength(7);
  });
  it('reads LiNiPr2 (lithium diisopropylamide) as Li and N, not nickel', () => {
    const d = newDoc();
    d.edit('Build', () => d.addAtom(0, 0, 3, { label: 'LiNiPr2' }));
    const syms = toMolfile(d, d.atoms.keys()).molblock.split('\n').slice(4).filter((l) => /^\s+-?\d+\.\d{4}\s+-?\d/.test(l)).map((l) => l.slice(31, 34).trim());
    expect(syms).not.toContain('Ni');
    expect(syms).toContain('Li');
  });
});

describe('generic metal labels with their ligands', () => {
  it('reads MCl2, MX2, MH, MO and MCp2 as metals, and MOM, MEM and MPM as groups', () => {
    for (const l of ['M', 'MLn', 'MCl2', 'MX2', 'MH', 'MO', 'MCp2']) expect(isMetalLabel(l), l).toBe(true);
    for (const l of ['MOM', 'MEM', 'MPM', 'MTM', 'MACHO', 'MTBE', 'MIDA', 'Me']) expect(isMetalLabel(l), l).toBe(false);
  });
});

/** Cyclohexane ring atoms (ids) built in `d`, flat, with bond length 14.4. */
function ring(d: Doc, cx: number, cy: number, n = 6): number[] {
  const ids: number[] = [];
  for (let k = 0; k < n; k++) ids.push(d.addAtom(cx + 14.4 * Math.cos((2 * Math.PI * k) / n), cy + 14.4 * Math.sin((2 * Math.PI * k) / n)).id);
  for (let k = 0; k < n; k++) d.addBond(ids[k], ids[(k + 1) % n], 1);
  return ids;
}

describe('Contract Label stereo checks (#566)', () => {
  it('refuses a ring fusion carbon shown with an H-Dot (cis-decalin)', () => {
    const d = newDoc();
    const ids = d.edit('Build', () => {
      const r = ring(d, 0, 0);
      d.updateAtom(r[0], { hDot: 'dot' });
      return r;
    });
    expect(groupStereoLoss(d, ids)).toMatch(/H-Dot/);
  });
  it('lets a terminal vinyl with one H drawn as an atom be contracted', () => {
    const d = newDoc();
    const ids = d.edit('Build', () => {
      const r = d.addAtom(0, 0), c1 = d.addAtom(14, 8), c2 = d.addAtom(28, 0), h = d.addAtom(38, -8, 1);
      d.addBond(r.id, c1.id, 1); d.addBond(c1.id, c2.id, 2); d.addBond(c2.id, h.id, 1);
      return [c1.id, c2.id, h.id];
    });
    expect(groupStereoLoss(d, ids)).toBeNull();
  });
  it('accepts a pyridine joined to a metal by a dative bond', () => {
    const d = newDoc();
    const ids = d.edit('Build', () => {
      const r = ring(d, 0, 0);
      // pyridine: N at r[0], drawn with aromatic bonds
      d.updateAtom(r[0], { z: 7 });
      for (const b of [...d.bonds.values()]) d.updateBond(b.id, { order: 1.5 });
      const pd = d.addAtom(-30, 0, 46);
      d.addBond(r[0], pd.id, 1, 'dative');
      return r;
    });
    const g = selectedGroup(d, ids);
    expect('error' in g ? g.error : null).toBeNull();
  });
  it('refuses one ring of a biaryl whose axis wedge is on the other ring', () => {
    const d = newDoc();
    const left = d.edit('Build', () => {
      const a = ring(d, 0, 0), b = ring(d, 50, 0);
      for (const r of [a, b]) {
        const bs = r.map((x, k) => d.bondBetween(x, r[(k + 1) % 6])!);
        for (const k of [0, 2, 4]) d.updateBond(bs[k].id, { order: 2 });
      }
      d.addBond(a[0], b[3], 1);
      // a methyl wedged on the right ring's atom next to the axis
      const me = d.addAtom(50 + 14.4 * Math.cos(Math.PI * 4 / 6) - 10, 14.4 * Math.sin(Math.PI * 4 / 6) + 10);
      d.addBond(b[4], me.id, 1, 'wedge');
      return a;
    });
    expect(groupStereoLoss(d, left)).toMatch(/stereo axis/);
  });
});

describe('caption settings kept in a CDXML file', () => {
  it('writes and reads back a caption\'s name, hidden, AutoFit height and direction', () => {
    const c = { id: 1, x: 0, y: 0, text: 'Note', runs: [{ text: 'Note' }], name: 'Note 1', hidden: true, boxH: 40, fit: 'fixed', dir: 'vert' } as never;
    const v = captionMore(c, undefined, 'Left|')!;
    expect(v).toMatchObject({ name: 'Note 1', hidden: true, boxH: 40, dir: 'vert', fit: 'fixed' });
    const back = { id: 1, x: 0, y: 0, text: 'Note', runs: [{ text: 'Note' }] } as never as Record<string, unknown>;
    captionMoreIn(back as never, JSON.parse(JSON.stringify(v)), 'Left|');
    expect(back).toMatchObject({ name: 'Note 1', hidden: true, boxH: 40, dir: 'vert', fit: 'fixed' });
  });
});

/** A ring of six carbons with aromatic bonds and methyls on the ring atoms `on`. */
function xylene(on: number[]): Doc {
  const d = newDoc();
  d.edit('Build', () => {
    const r = ring(d, 0, 0);
    for (const b of [...d.bonds.values()]) d.updateBond(b.id, { order: 1.5 });
    for (const k of on) { const a = d.atoms.get(r[k])!; const me = d.addAtom(a.x * 2, a.y * 2); d.addBond(a.id, me.id, 1); }
  });
  return d;
}

describe('Chem4Word names stay only on the same structure', () => {
  it('drops a name kept for o-xylene once the structure is p-xylene', () => {
    const old = writeCml(xylene([0, 1]).contents(), 'g1').replace(/(<cml:molecule id="m1">)/, '$1<cml:name>Name A</cml:name>');
    expect(old).toContain('Name A');
    // the same o-xylene keeps it; p-xylene (methyls moved apart) does not
    expect(writeCml(xylene([0, 1]).contents(), 'g1', old)).toContain('Name A');
    expect(writeCml(xylene([0, 3]).contents(), 'g1', old)).not.toContain('Name A');
  });
});

describe('template icons show the saved isotope', () => {
  it('draws a ¹³C template atom with its mass number', () => {
    const t: Template = { id: 'x', name: 'x', group: 'own', atoms: [[0, 0, 'C', 0, undefined, { iso: 13 }], [1, 0, 'C']], bonds: [[0, 1, 1]], attach: 0 } as Template;
    expect(templateIcon(t)).toMatch(/>13</);
  });
});

describe('axial ranking does not depend on the order of the bonds', () => {
  it('gives the same answer for a deep branched allene end written in two orders', () => {
    // an allene, one end with H and a deep symmetric branch (two alike arms twelve atoms long), the
    // other with H and methyl: the deep end's two groups differ (H vs carbon), so its order is decided
    // at the first sphere; what matters is that the answer is the same whichever way the file lists them
    const build = (reverse: boolean) => {
      const atoms: string[] = [];
      const bonds: [number, number, number, number][] = [];
      const add = (sym: string, x: number, y: number) => { atoms.push(`${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`); return atoms.length; };
      const c1 = add('C', 0, 0), c2 = add('C', 1.3, 0), c3 = add('C', 2.6, 0), me = add('C', 3.4, 1);
      bonds.push([c1, c2, 2, 0], [c2, c3, 2, 0], [c3, me, 1, 1]);
      const arms: number[][] = [[], []];
      for (const side of [0, 1]) {
        let prev = c1;
        for (let k = 0; k < 12; k++) { const a = add('C', -1 - k, side ? 1 + k * 0.1 : -1 - k * 0.1); bonds.push([prev, a, 1, 0]); prev = a; arms[side].push(a); }
      }
      if (reverse) bonds.reverse();
      return `x\n  test\n\n${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000\n${atoms.join('\n')}\n${bonds.map(([a, b, o, s]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(o).padStart(3)}${String(s).padStart(3)}`).join('\n')}\nM  END\n`;
    };
    const tags = (rev: boolean) => JSON.stringify(axialTags(build(rev)));
    expect(tags(true)).toBe(tags(false));
  });
});

describe('a CDXML text label turned to run the other way', () => {
  // ethanol's chain ending in an OMe label, written by hand after the public CDXML specification
  const HEAD = '<?xml version="1.0" encoding="UTF-8" ?><!DOCTYPE CDXML SYSTEM "http://www.camsoft.com/xml/cdxml.dtd"><CDXML BoundingBox="0 0 200 100" LineWidth="0.6" BoldWidth="2" BondLength="14.4" LabelFont="3" LabelSize="10" LabelFace="96" CaptionFont="3" CaptionSize="10"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 200 100" HeightPages="1" WidthPages="1">';
  const ome = HEAD + '<fragment id="2"><n id="3" p="50 50"/><n id="4" p="62 57"/><n id="5" p="74 50" Element="8" NumHydrogens="0"><t id="6" p="70 54" BoundingBox="70 46 86 54" LabelJustification="Left" LabelAlignment="Left"><s font="3" size="10" color="0" face="96">OMe</s></t></n><b id="7" B="3" E="4"/><b id="8" B="4" E="5"/></fragment></page></CDXML>';
  it('is written as MeO and reads back as OMe', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const d = readCdxml(ome).doc;
    const a = [...d.atoms.values()].find((x) => x.label === 'OMe')!;
    d.bulk(() => d.updateAtom(a.id, { just: 'left' }));
    const out = writeCdxml(d, { name: 't.cdxml' });
    const t = new DOMParser().parseFromString(out.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml').getElementsByTagName('n')[2].getElementsByTagName('t')[0];
    expect(t.textContent).toBe('MeO');
    expect([...readCdxml(out).doc.atoms.values()].find((x) => x.label !== null)?.label).toBe('OMe');
  });
  it('keeps each run\'s color, font and size when it turns', async () => {
    const { readCdxml } = await import('../src/io/cdxml');
    const { writeCdxml } = await import('../src/io/cdxml-write');
    // the O in color 2 at 12 pt, the Me in black at 10 pt (CDXML colortable: 0 black, 1 white, 2 on the table's entries)
    const twoLooks = ome.replace('<color r="0" g="0" b="0"/>', '<color r="0" g="0" b="0"/><color r="1" g="0" b="0"/>')
      .replace('<s font="3" size="10" color="0" face="96">OMe</s>', '<s font="3" size="12" color="4" face="96">O</s><s font="3" size="10" color="0" face="96">Me</s>');
    const d = readCdxml(twoLooks).doc;
    const a = [...d.atoms.values()].find((x) => x.label === 'OMe')!;
    d.bulk(() => d.updateAtom(a.id, { just: 'left' }));
    const out = writeCdxml(d, { name: 't.cdxml' });
    const t = new DOMParser().parseFromString(out.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml').getElementsByTagName('n')[2].getElementsByTagName('t')[0];
    expect(t.textContent).toBe('MeO');
    const runs = [...t.getElementsByTagName('s')].map((x) => [x.textContent, x.getAttribute('color'), x.getAttribute('size')]);
    expect(runs).toEqual([['Me', '0', '10'], ['O', '4', '12']]);
  });
});

describe('CML written before radical="divalent1" was added (#566, already fixed by #1006)', () => {
  it('reads a carbene carbon with spinMultiplicity 1 and its hydrogenCount as a singlet', () => {
    // :CH2, singlet methylene, as the older writer put it: spinMultiplicity="1" (CML schema) and hydrogenCount="2"
    const cml = '<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray><atom id="a1" elementType="C" x2="0" y2="0" hydrogenCount="2" spinMultiplicity="1"/></atomArray></molecule></cml>';
    expect(readCmlFile(cml)!.mols[0].atoms[0].rad).toBe(1);
  });
});

// Findings of the outside review of PR #1074.
describe('outside review of batch #800', () => {
  const syms = (d: Doc) => toMolfile(d, d.atoms.keys()).molblock.split('\n').slice(4).filter((l) => /^\s+-?\d+\.\d{4}\s+-?\d/.test(l)).map((l) => l.slice(31, 34).trim());
  it('reads NiPr2 after any atom as diisopropylamino: CONiPr2, an amide, and SO2NiPr2, a sulfonamide', () => {
    for (const label of ['CONiPr2', 'SO2NiPr2']) {
      const d = newDoc();
      d.edit('Build', () => { const c = d.addAtom(0, 0); const n = d.addAtom(30, 0, 6, { label }); d.addBond(c.id, n.id, 1); });
      expect(syms(d), label).not.toContain('Ni');
      expect(syms(d), label).not.toContain('Pr');
      expect(syms(d).filter((s) => s === 'N'), label).toHaveLength(1);
    }
    // (after a metal's ligands it is still nickel with its alkyls)
    const d = newDoc();
    d.edit('Build', () => d.addAtom(0, 0, 28, { label: '(PPh3)2NiPr2' }));
    expect(syms(d)).toContain('Ni');
  });
  it('reads a CIF actinide written in capitals, or named only by its label, as that element', () => {
    expect(elementOf('Pu1', 'PU')).toBe('Pu');
    expect(elementOf('Cm1', 'CM')).toBe('Cm');
    expect(elementOf('Pu1', null)).toBe('Pu');
    expect(elementOf('Th1', undefined)).toBe('Th');
    // (a group's formula still names its first atom)
    expect(elementOf('N1', 'NO3')).toBe('N');
    expect(elementOf('P1', 'PO4')).toBe('P');
    expect(elementOf('C1', 'CN')).toBe('C');
    expect(elementOf('N1', 'NO')).toBe('N');
    // (and nothing past curium: CF3, HS and OG are carbon, hydrogen and oxygen; a label in capitals keeps its reading)
    expect(elementOf('C1', 'CF3')).toBe('C');
    expect(elementOf('H1', 'HS')).toBe('H');
    expect(elementOf('O1', 'OG')).toBe('O');
    expect(elementOf('CM1', null)).toBe('C');
  });
  it('keeps a deuterium given by an A line when the file has M  ISO lines too', () => {
    // CH3D, written by hand after the BIOVIA CTfile Formats V2000 layout: the D as an alias, ¹³C by M  ISO
    const mb = `x\n  other\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nA    2\nD\nM  ISO  1   1  13\nM  END\n`;
    const m = readMolfile(mb)!;
    expect(m.atoms[0].iso).toBe(13);
    expect(m.atoms[1]).toMatchObject({ sym: 'H', iso: 2 });
    // (also when the atom line gave it a mass difference too)
    const dd = mb.replace('    1.0000    0.0000    0.0000 H   0  0', '    1.0000    0.0000    0.0000 H   1  0');
    expect(readMolfile(dd)!.atoms[1]).toMatchObject({ sym: 'H', iso: 2 });
  });
  it('reads a molfile written here whose M  SAL names an atom it doesn\'t have', () => {
    const mb = `x\n  Chemweave\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  STY  1   1 SUP\nM  SAL   1  1   9\nM  SMT   1 OMe\nM  END\n`;
    expect(() => readMolfile(mb)).not.toThrow();
  });
  it('reads a CML bondArray in array form taking only the entries each list has', () => {
    // one long atomRef list beside many attributes of one entry each: rows × attributes before
    const n = 5000;
    const ids = Array.from({ length: n }, (_, k) => `a${k + 1}`);
    const extra = Array.from({ length: 2000 }, (_, k) => ` x${k}="1"`).join('');
    const cml = `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray atomID="${ids.join(' ')}" elementType="${ids.map(() => 'C').join(' ')}" x2="${ids.map((_, k) => k).join(' ')}" y2="${ids.map(() => 0).join(' ')}"/>`
      + `<bondArray atomRef1="${ids.slice(0, -1).join(' ')}" atomRef2="${ids.slice(1).join(' ')}" order="${ids.slice(1).map(() => 1).join(' ')}"${extra}/></molecule></cml>`;
    const t = performance.now();
    const m = readCmlFile(cml)!.mols[0];
    expect(m.bonds).toHaveLength(n - 1);
    expect(performance.now() - t).toBeLessThan(2500);
  }, 60000);
  it('keeps a Chem4Word name when a plain bond is drawn the other way round', () => {
    const build = (reverse: boolean) => {
      const d = newDoc();
      d.edit('Build', () => {
        const r = ring(d, 0, 0);
        for (const b of [...d.bonds.values()]) d.updateBond(b.id, { order: 1.5 });
        for (const k of [0, 1]) { const a = d.atoms.get(r[k])!; const me = d.addAtom(a.x * 2, a.y * 2); if (reverse) d.addBond(me.id, a.id, 1); else d.addBond(a.id, me.id, 1); }
      });
      return d;
    };
    const old = writeCml(build(false).contents(), 'g1').replace(/(<cml:molecule id="m1">)/, '$1<cml:name>Name A</cml:name>');
    expect(writeCml(build(true).contents(), 'g1', old)).toContain('Name A');
  });
  it('holds a caption\'s AutoFit height from a file to what a drawing can be', () => {
    const back = { id: 1, x: 0, y: 0, text: 'Note', runs: [{ text: 'Note' }] } as never as Record<string, unknown>;
    captionMoreIn(back as never, { boxH: 1e12, fit: 'fixed' }, 'Left|');
    expect(back.boxH).toBeLessThanOrEqual(100000);
  });
  it('prints no more than 10,000 pages of a huge page grid, and only those in use when blank pages are skipped', () => {
    const e = { c0: 0, c1: 0, r0: 0, r1: 50_000_000 };
    const t = performance.now();
    expect(pagesToPrint(e, new Set(['0,0', '0,7']), true)).toEqual([{ c: 0, r: 0 }, { c: 0, r: 7 }]);
    expect(pagesToPrint(e, new Set(), false)).toHaveLength(10000);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
