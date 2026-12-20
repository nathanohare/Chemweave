// @vitest-environment jsdom
//
// Coordination batch 825: chemistry file format low-severity fixes (CML, ChemDoodle JSON, CIF, RXN,
// CDXML, CDX, Chem4Word, and the clipboard). One describe per topic; every chemistry value has its
// source in a comment beside it, never taken from running the code. Files are built here as text.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';
import { ACS_1996 } from '../src/style';
import { readCml, writeCml } from '../src/io/cml';
import { readScene, sceneToDoc, writeChemDoodleJson, writeRxnFile, type FMol, type FScene } from '../src/io/chem-formats';
import { readCif } from '../src/chem/cif';
import { crystalTable, grow, structureFromCif } from '../src/chem/crystal';
import { crystalPartialNote } from '../src/design/xray';
import { rxnBlock } from '../src/chem/reaction-io';
import { readCdxml, lowerOwnTags, STEP_TAG, PIECE_TAG } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { applyTableTag, parseTableTag, tableBorders } from '../src/io/cdxml-table';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { dibToBmp, fromCfHtml, readPasteEvent } from '../src/io/clipboard';
import { soundContents } from '../src/io/clip-check';

afterEach(() => { vi.restoreAllMocks(); });

const parseXml = (text: string): Document => new DOMParser().parseFromString(text, 'application/xml');

// ---------------------------------------------------------------- CML

describe('CML molecules with no coordinates', () => {
  it('says how many atoms of a standalone molecule with no x2 and y2 were left out', () => {
    // a molecule whose atoms have no place in the file (the CML schema's x2 and y2 attributes are optional): ethanol's three heavy atoms (PubChem CID 702)
    const text = '<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray>'
      + '<atom id="a1" elementType="C"/><atom id="a2" elementType="C"/><atom id="a3" elementType="O"/></atomArray>'
      + '<bondArray><bond atomRefs2="a1 a2" order="S"/><bond atomRefs2="a2 a3" order="S"/></bondArray></molecule></cml>';
    const scene = readScene('cml', text);
    expect(scene?.leftOut).toBe(3);
  });

  /** A molecule made of two molecules (Chem4Word's way), each one atom with no x2 and y2: sodium chloride's two ions. */
  const twoParts = '<?xml version="1.0"?><cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1">'
    + '<molecule id="m2"><atomArray><atom id="a1" elementType="Na" formalCharge="1"/></atomArray></molecule>'
    + '<molecule id="m3"><atomArray><atom id="a2" elementType="Cl" formalCharge="-1"/></atomArray></molecule></molecule></cml>';

  it('counts each left-out atom of a molecule made of molecules once', () => {
    expect(readScene('cml', twoParts)?.leftOut).toBe(2);
  });

  it('says how many atoms were left out on the command line when no atom had a place', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    const got = await readDrawings('salt.cml', new TextEncoder().encode(twoParts));
    expect(got.unread.partial?.join(' ')).toContain('2 atoms with no place');
  });

  it('says how many atoms were left out in Batch Convert', async () => {
    const { readBatchFile } = await import('../src/io/batch-convert');
    const got = await readBatchFile('salt.cml', new TextEncoder().encode(twoParts), { style: ACS_1996, smilesToMol: async () => null, molToSmiles: async () => null });
    expect((got as { leftOut?: number }).leftOut).toBe(2);
  });
});

describe('Chem4Word names kept for identical molecules', () => {
  const NS = 'xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"';
  const doc = (body: string) => `<?xml version="1.0" encoding="utf-8"?><cml:cml ${NS}><c4w:customXmlPartGuid>g1</c4w:customXmlPartGuid>${body}</cml:cml>`;
  /** An ethane molecule (two carbons joined by a single bond), with a name when given. */
  const ethane = (id: number, dx: number, name?: string) => `<cml:molecule id="m${id}">${name ? `<cml:name dictRef="chem4word:Synonym">${name}</cml:name>` : ''}<cml:atomArray>`
    + `<cml:atom id="a${2 * id - 1}" elementType="C" x2="${dx}" y2="0"/><cml:atom id="a${2 * id}" elementType="C" x2="${dx + 20}" y2="0"/></cml:atomArray>`
    + `<cml:bondArray><cml:bond id="b${id}" atomRefs2="a${2 * id - 1} a${2 * id}" order="S"/></cml:bondArray></cml:molecule>`;
  const namesIn = (text: string) => [...text.matchAll(/<cml:molecule id="m\d+">(?:<cml:name[^>]*>([^<]*)<\/cml:name>)?/g)].map((m) => m[1] ?? null);

  it('keeps the name on the molecule that had it when only the second of two identical molecules is named', () => {
    const old = doc(ethane(1, 0) + ethane(2, 200, 'second'));
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual([null, 'second']);
  });

  it('keeps the later copy\'s name when the earlier, unnamed copy is deleted', () => {
    const old = doc(ethane(1, 0) + ethane(2, 200, 'second'));
    const c = readCml(old)!;
    // (the first ethane is the two atoms at the smaller x)
    const first = c.atoms.filter((a) => a.x < 100).map((a) => a.id);
    const left = { ...c, atoms: c.atoms.filter((a) => !first.includes(a.id)), bonds: c.bonds.filter((b) => !first.includes(b.a1) && !first.includes(b.a2)) };
    expect(namesIn(writeCml(left, 'g1', old))).toEqual(['second']);
  });

  it('keeps the later copy\'s name on it when the earlier, unnamed copy is changed', () => {
    const old = doc(ethane(1, 0) + ethane(2, 200, 'second'));
    const c = readCml(old)!;
    // the first ethane's carbon made an oxygen: methanol (C–O), no longer ethane
    const atoms = c.atoms.map((a) => (a.x < 10 ? { ...a, z: 8 } : a));
    const names = namesIn(writeCml({ ...c, atoms }, 'g1', old));
    expect(names).toHaveLength(2);
    expect(names.filter((n) => n === 'second')).toHaveLength(1);
    const text = writeCml({ ...c, atoms }, 'g1', old);
    // (the named molecule is the one of two carbons)
    expect(/<cml:molecule id="m\d+"><cml:name[^>]*>second<\/cml:name><cml:atomArray><cml:atom id="a\d+" elementType="C"[^>]*\/><cml:atom id="a\d+" elementType="C"/.test(text)).toBe(true);
  });

  it('keeps the name of a molecule with deuterium that Chem4Word wrote with the element D', () => {
    // CML's elementType "D" is deuterium (hydrogen of mass number 2); with carbon's three implicit hydrogens the molecule is CH3D, monodeuteriomethane; it is read as hydrogen with isotope 2 and must be found again
    const old = doc('<cml:molecule id="m1"><cml:name dictRef="chem4word:Synonym">monodeuteriomethane</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="D" x2="20" y2="0"/></cml:atomArray>'
      + '<cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>');
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual(['monodeuteriomethane']);
  });

  it('keeps the name of a molecule with a hydrogen bond or a partial double bond', () => {
    // CML bond orders (CML schema, bond order attribute): hbond is a hydrogen bond, partial12 is between single and double
    const old = doc('<cml:molecule id="m1"><cml:name dictRef="chem4word:Synonym">a name</cml:name><cml:atomArray>'
      + '<cml:atom id="a1" elementType="O" x2="0" y2="0"/><cml:atom id="a2" elementType="H" x2="20" y2="0"/><cml:atom id="a3" elementType="N" x2="40" y2="0"/><cml:atom id="a4" elementType="C" x2="60" y2="0"/></cml:atomArray>'
      + '<cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/><cml:bond id="b2" atomRefs2="a2 a3" order="hbond"/><cml:bond id="b3" atomRefs2="a3 a4" order="partial12"/></cml:bondArray></cml:molecule>');
    expect(namesIn(writeCml(readCml(old)!, 'g1', old))).toEqual(['a name']);
  });
});

// ---------------------------------------------------------------- ChemDoodle JSON

describe('A crossed double bond in ChemDoodle JSON', () => {
  // but-2-ene's double bond with its stereo left open (the ChemDoodle JSON format's bond "s": "ambiguous", a crossed bond; the format's documentation)
  const JSON_TEXT = JSON.stringify({
    m: [{
      a: [{ x: 0, y: 17 }, { x: 15, y: 8 }, { x: 30, y: 17 }, { x: 45, y: 8 }],
      b: [{ b: 0, e: 1 }, { b: 1, e: 2, o: 2, s: 'ambiguous' }, { b: 2, e: 3 }],
    }],
  });

  it('is read as a bond with either stereo', () => {
    const bond = readScene('cdjson', JSON_TEXT)!.mols[0].bonds[1];
    expect(bond.order).toBe(2);
    expect(bond.stereo).toBe('wavy');
  });

  it('is written again with its mark after opening and saving', () => {
    const doc = sceneToDoc(readScene('cdjson', JSON_TEXT)!, ACS_1996, null, { fromFile: true }).doc;
    const written = writeChemDoodleJson(doc).text;
    expect(written).toContain('"s":"ambiguous"');
    expect(readScene('cdjson', written)!.mols[0].bonds.some((b) => b.order === 2 && b.stereo === 'wavy')).toBe(true);
  });
});

describe('A wedge mark on a ChemDoodle double bond', () => {
  it('is read back as the writer wrote it', () => {
    // the ChemDoodle JSON format's bond "s" values: protruding and recessed (a wedge and a hash)
    for (const [s, stereo] of [['protruding', 'wedge'], ['recessed', 'hash']] as const) {
      const text = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 20, y: 0 }], b: [{ b: 0, e: 1, o: 2, s }] }] });
      expect(readScene('cdjson', text)!.mols[0].bonds[0].stereo).toBe(stereo);
    }
  });
});

// ---------------------------------------------------------------- CIF

/** A CIF with a 10 Å cubic cell (the cell tags are the CIF core dictionary's), the given lines, then these atom rows (label, type symbol, x, y, z, disorder group). */
const cifOf = (lines: string[], rows: string[]): string => [
  'data_test', '_cell_length_a 10.0', '_cell_length_b 10.0', '_cell_length_c 10.0', '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90', ...lines,
  'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', '_atom_site_disorder_group', ...rows,
].join('\n');

describe('A CIF with no symmetry operations for its space group', () => {
  const rows = ['C1 C 0.10 0.20 0.30 .'];

  it('says only the asymmetric unit is shown when the space group is not P 1', () => {
    // the space group P 2(1)/c, number 14 of the International Tables for Crystallography, Vol. A, has four symmetry operations
    const s = structureFromCif(readCif(cifOf(["_space_group_name_H-M_alt 'P 21/c'"], rows))[0]);
    expect(s.noSymmetry).toBe('P 21/c');
    expect(crystalPartialNote({ noSymmetry: s.noSymmetry })).toContain('P 21/c');
  });

  it('says nothing for P 1, the group with only the identity, or for a file that names none', () => {
    expect(structureFromCif(readCif(cifOf(["_space_group_name_H-M_alt 'P 1'"], rows))[0]).noSymmetry).toBeUndefined();
    expect(structureFromCif(readCif(cifOf([], rows))[0]).noSymmetry).toBeUndefined();
  });

  /** The structure of a CIF with these lines. */
  const of = (lines: string[]) => structureFromCif(readCif(cifOf(lines, rows))[0]);
  const ops = (...list: string[]) => ['loop_', '_space_group_symop_operation_xyz', ...list];

  it('says only the asymmetric unit is shown when the operations listed are only x,y,z', () => {
    expect(of(["_space_group_name_H-M_alt 'P 21/c'", ...ops('x,y,z')]).noSymmetry).toBe('P 21/c');
  });

  it('counts operations that cannot be read, rather than taking them as nothing', () => {
    const s = of(["_space_group_name_H-M_alt 'P -1'", ...ops('x,y,z', 'foo,bar,baz')]);
    expect(s.symops).toHaveLength(1);
    expect(s.unreadOps).toBe(1);
    expect(crystalPartialNote({ unreadOps: s.unreadOps })).toContain('could not be read');
  });

  it('finds the name in the full Hermann-Mauguin symbol or a DDLm dotted tag', () => {
    expect(of(["_space_group_name_H-M_full 'P 1 21/c 1'"]).noSymmetry).toBe('P 1 21/c 1');
    expect(of(["_space_group.name_H-M_alt 'P 21/c'"]).noSymmetry).toBe('P 21/c');
  });

  it('reads the operations of a DDLm dotted tag', () => {
    const s = of(["_space_group.name_H-M_alt 'P -1'", 'loop_', '_space_group_symop.operation_xyz', 'x,y,z', '-x,-y,-z']);
    expect(s.symops).toHaveLength(2);
    expect(s.noSymmetry).toBeUndefined();
  });

  it('takes P 1 written in full or with its number as P 1, and an empty name as none', () => {
    // P 1 is number 1 of the International Tables, Vol. A; its full symbol is P 1 1 1
    expect(of(["_space_group_name_H-M_alt 'P 1 1 1'"]).noSymmetry).toBeUndefined();
    expect(of(["_space_group_name_H-M_alt 'P1 (1)'"]).noSymmetry).toBeUndefined();
    expect(of(["_space_group_name_H-M_alt ''"]).noSymmetry).toBeUndefined();
  });

  it('is said among an SI project\'s warnings', async () => {
    const mod = await import(/* @vite-ignore */ '../src/' + 'si/project-warnings') as Record<string, unknown>;
    const xrayNote = mod.xrayNote as ((p: unknown, s: unknown) => Promise<string>) | undefined;
    expect(typeof xrayNote).toBe('function');
    const cif = cifOf(["_space_group_name_H-M_alt 'P 21/c'"], rows);
    const p = { folder: { where: 'memory-825', readText: async () => cif } };
    const sec = { id: 's-x', type: 'xray', name: 'X', folder: 'sections/s-x', data: { file: 'crystal.cif' }, items: [], children: [], parentId: null };
    expect(await xrayNote!(p, sec)).toContain('only the asymmetric unit is shown');
  });

  it('says nothing when the operations are listed', () => {
    const lines = ["_space_group_name_H-M_alt 'P -1'", 'loop_', '_space_group_symop_operation_xyz', 'x,y,z', '-x,-y,-z'];
    expect(structureFromCif(readCif(cifOf(lines, rows))[0]).noSymmetry).toBeUndefined();
  });
});

describe('Disordered sites on one place in a CIF', () => {
  it('keeps neither element of a site shared by chlorine and bromine silently', () => {
    // a mixed site Cl/Br (two elements on one position, as in a halogen-disordered crystal): drawn as one atom,
    // the element with the largest share (the first listed on a tie), with the site and both elements named
    // (the maintainer's decision on PR #1074, after the convention of crystallography programs)
    const s = structureFromCif(readCif(cifOf([], ['Cl1 Cl 0.10 0.20 0.30 .', 'Br1 Br 0.10 0.20 0.30 .']))[0]);
    expect(grow(s).atoms.map((a) => a.element)).toEqual(['Cl']);
    expect(s.sharedSites?.[0].shares.map((x) => x.element)).toEqual(['Cl', 'Br']);
  });

  it('keeps both atoms of two disorder parts on one place', () => {
    const s = structureFromCif(readCif(cifOf([], ['C1A C 0.10 0.20 0.30 1', 'C1B C 0.10 0.20 0.30 2']))[0]);
    expect(grow(s).atoms).toHaveLength(2);
  });

  it('still counts one atom once when two operations put it on one place', () => {
    // an atom on the origin of a group with the inversion center -x,-y,-z (P -1, number 2 of the International Tables) is its own image
    const lines = ['loop_', '_space_group_symop_operation_xyz', 'x,y,z', '-x,-y,-z'];
    const s = structureFromCif(readCif(cifOf(lines, ['C1 C 0.00 0.00 0.00 .']))[0]);
    expect(grow(s).atoms).toHaveLength(1);
  });
});

describe('The observed-reflection criterion in the crystal data table', () => {
  /** The row label of the final R indexes for observed data. */
  const label = (lines: string[]): string => {
    const block = readCif(cifOf(['_refine_ls_R_factor_gt 0.0400', ...lines], ['C1 C 0.1 0.2 0.3 .']))[0];
    return crystalTable(block).find(([key]) => key === 'r_gt')![1];
  };

  it('names the threshold the CIF gives', () => {
    // the CIF core dictionary's _reflns_threshold_expression: "Description of the criterion used to classify a reflection as 'observed'", example 'I>2\s(I)' (\s is sigma)
    expect(label(["_reflns_threshold_expression 'I>3\\s(I)'"])).toBe('Final *R* indexes [*I* > 3σ(*I*)]');
    expect(label(['_reflns_threshold_expression F>4sigma(F)'])).toBe('Final *R* indexes [*F* > 4σ(*F*)]');
  });

  it('reads the other ways the free text writes it', () => {
    // the CIF core dictionary (DDLm version 3) gives the example 'I>2u(I)', u the standard uncertainty
    expect(label(["_reflns_threshold_expression 'I>2u(I)'"])).toBe('Final *R* indexes [*I* > 2*u*(*I*)]');
    expect(label(["_reflns_threshold_expression 'I>3u(I)'"])).toBe('Final *R* indexes [*I* > 3*u*(*I*)]');
    expect(label(["_reflns_threshold_expression 'F>4.0sig(F)'"])).toBe('Final *R* indexes [*F* > 4.0σ(*F*)]');
    // ^2^ is CIF's superscript markup (CIF 1.1 text conventions), \s its sigma
    expect(label(["_reflns_threshold_expression 'F^2^>2\\s(F^2^)'"])).toBe('Final *R* indexes [*F*^{2} > 2σ(*F*^{2})]');
    expect(label(["_reflns_threshold_expression 'Fo>4sig(Fo)'"])).toBe('Final *R* indexes [*F*_{o} > 4σ(*F*_{o})]');
  });

  it('shows text of another form as the CIF gives it, never a made-up criterion', () => {
    expect(label(['_reflns_threshold_expression none'])).toBe('Final *R* indexes [none]');
    expect(label(["_reflns_threshold_expression 'I>2\\s(I) and F>0'"])).toBe('Final *R* indexes [I>2σ(I) and F>0]');
  });

  it('reads the older _reflns_observed_criterion', () => {
    // the CIF core dictionary 2.x: _reflns_observed_criterion, replaced by _reflns_threshold_expression
    expect(label(["_reflns_observed_criterion 'I>3\\s(I)'"])).toBe('Final *R* indexes [*I* > 3σ(*I*)]');
  });

  it('keeps the usual criterion when the CIF gives none', () => {
    expect(label([])).toBe('Final *R* indexes [*I* ≥ 2σ(*I*)]');
    expect(label(['_reflns_threshold_expression ?'])).toBe('Final *R* indexes [*I* ≥ 2σ(*I*)]');
  });
});

describe('Reading a CIF loop', () => {
  it('goes through the loop\'s values once, not once for each column', () => {
    const rows = Array.from({ length: 300 }, (_, i) => `C${i} C ${(i / 1000).toFixed(3)} 0.2 0.3 .`);
    const text = cifOf([], rows);
    const filter = Array.prototype.filter;
    let wholeLoopScans = 0;
    vi.spyOn(Array.prototype, 'filter').mockImplementation(function (this: unknown[], ...args: Parameters<typeof filter>) {
      if (this.length >= 1000) wholeLoopScans++;
      return filter.apply(this, args);
    } as never);
    const block = readCif(text)[0];
    vi.restoreAllMocks();
    expect(wholeLoopScans).toBe(0);
    expect(block.rows('_atom_site_label')).toHaveLength(300);
    expect(block.rows('_atom_site_label')[299].get('_atom_site_fract_x')).toBe('0.299');
  });
});

// ---------------------------------------------------------------- RXN

describe('An RXN file with 1000 or more molecules in a step', () => {
  /** A reaction of n single-atom reactants and one single-atom product, in one row. */
  const sceneOf = (n: number): FScene => {
    const one = (x: number, role: FMol['role']): FMol => ({ atoms: [{ sym: 'C', x, y: 0 }], bonds: [], role });
    return { mols: [...Array.from({ length: n }, (_, i) => one(i * 3, 'reactant')), one(n * 3 + 10, 'product')],
      arrows: [{ x1: n * 3 + 2, y1: 0, x2: n * 3 + 8, y2: 0 }], pluses: [], texts: [], unit: 1.5 };
  };

  it('is written as V3000, whose counts have room, not with counts written over each other', () => {
    const doc = sceneToDoc(sceneOf(1000), ACS_1996).doc;
    const text = writeRxnFile(doc).text;
    // (the V2000 counts line of 1000 reactants and 1 product would read "1000  1": four characters in a three-character column)
    expect(text.startsWith('$RXN V3000')).toBe(true);
    expect(text).toContain('M  V30 COUNTS 1000 1');
  });

  it('is refused when the RXN counts line of the reaction copy cannot hold it', () => {
    const mol = 'x\n';
    expect(() => rxnBlock({ reactants: Array.from({ length: 1000 }, () => mol), products: [mol], agents: [] })).toThrow(/at most 999/);
    expect(rxnBlock({ reactants: [mol], products: [mol], agents: [] })).toContain('$RXN');
  });
});

// ---------------------------------------------------------------- CDXML

/** A drawing with a 2 by 2 table whose bottom-right cell holds a two-atom structure, as this program writes it. */
function tableDoc(): { doc: Doc; tid: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const t = emptyTable(2, 2, 10);
  const lay = layoutTable(t, 10, (s: string, size: number) => arialWidth(s, size));
  let tid = 0;
  doc.edit('build', () => {
    tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
    const cx = (lay.xs[1] + lay.xs[2]) / 2, cy = (lay.ys[1] + lay.ys[2]) / 2;
    const a = doc.addAtom(cx - L / 2, cy, 6).id, b = doc.addAtom(cx + L / 2, cy, 6).id;
    doc.addBond(a, b, 1);
  });
  return { doc, tid };
}
const tagValues = (el: Element, name: string): string[] => Array.from(el.children).filter((k) => k.nodeName === 'objecttag' && k.getAttribute('Name') === name).map((k) => k.getAttribute('Value') ?? '');

describe('A table rewritten after it was read from a file', () => {
  it('keeps its piece tag', () => {
    const { doc } = tableDoc();
    const back = readCdxml(writeCdxml(doc, { name: 'a.cdxml' })).doc;
    const shape = [...back.shapes.values()].find((s) => s.kind === 'table')!;
    back.edit('Piece', () => back.updateShape(shape.id, { piece: 3 }));
    const table = parseXml(writeCdxml(back, { name: 'a.cdxml' }).replace(/<!DOCTYPE[^>]*>/i, '')).getElementsByTagName('table')[0];
    expect(tagValues(table, PIECE_TAG)).toEqual(['3']);
  });
});

describe('A ring fill turned into a group', () => {
  it('keeps its piece tag', async () => {
    const { fillRings } = await import('../src/chem/ring-fill');
    const { ACS_1996: style } = await import('../src/style');
    const doc = new Doc();
    doc.style = { ...style };
    doc.bulk(() => {
      const ids = Array.from({ length: 6 }, (_, i) => { const t = (Math.PI / 3) * i + Math.PI / 6; return doc.addAtom(style.bondLength * Math.cos(t), style.bondLength * Math.sin(t)).id; });
      ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6]));
    });
    doc.edit('Fill', () => fillRings(doc, [], { fillColor: '#bfffbf' }));
    const text = writeCdxml(doc, { name: 'a.cdxml' });
    expect(text).toContain('<ColoredMolecularArea');
    const back = readCdxml(text).doc;
    const ring = [...back.shapes.values()].find((s) => s.kind === 'ring')!;
    // (a shadow is something ChemDraw's ring fill cannot show, so the fill is written as a group of curves)
    back.edit('Shadow', () => back.updateShape(ring.id, { shadow: true, piece: 4 }));
    const out = parseXml(writeCdxml(back, { name: 'a.cdxml' }).replace(/<!DOCTYPE[^>]*>/i, ''));
    expect(out.getElementsByTagName('ColoredMolecularArea')).toHaveLength(0);
    const groups = Array.from(out.getElementsByTagName('group')).filter((g) => tagValues(g, PIECE_TAG).length);
    expect(groups.map((g) => tagValues(g, PIECE_TAG))).toEqual([['4']]);
  });
});

describe('Step tags on a curve reaction arrow', () => {
  it('go onto the curve when the file is saved, where ChemDraw keeps them', () => {
    const text = '<CDXML><page id="1"><curve id="5" CurvePoints="0 0 10 5 20 0" CurveType="1"/>'
      + `<scheme id="9"><step id="10" ReactionStepArrows="5"><objecttag TagType="String" Name="${STEP_TAG}" Value="{&quot;manual&quot;:true}" Visible="no"/></step></scheme></page></CDXML>`;
    const root = parseXml(text).documentElement;
    lowerOwnTags(root);
    const curve = root.getElementsByTagName('curve')[0];
    expect(tagValues(curve, STEP_TAG)).toEqual(['{"manual":true}']);
    expect(tagValues(root.getElementsByTagName('step')[0], STEP_TAG)).toEqual([]);
  });
});

describe('A hand-damaged tag on a table', () => {
  it('is read as far as it holds, not thrown on', () => {
    const t = { ...emptyTable(2, 2, 10) };
    const damaged = JSON.stringify({ v: 1, head: 1, lines: 'acs', spans: 5, cellAlign: [null, 'left'], figs: 'x', rowSpans: [3, null], fills: { a: 1 } });
    const tag = parseTableTag(damaged);
    expect(tag).not.toBeNull();
    const back = applyTableTag(t, tag, { lines: 'acs', head: 1 });
    expect(back.rows).toHaveLength(2);
  });

  /** The table a 2 by 2 table becomes with this tag (its other fields sound). */
  const applied = (fields: Record<string, unknown>) => applyTableTag({ ...emptyTable(2, 2, 10) }, parseTableTag(JSON.stringify({ v: 1, head: 1, lines: 'acs', ...fields }).replace('"HUGE"', '1e999')), { lines: 'acs', head: 1 });

  it('never takes a row or column named by text such as "constructor"', () => {
    expect(() => applied({ cellAlign: [['constructor', 'length', 'left']] })).not.toThrow();
    expect(applied({ cellAlign: [['constructor', 'length', 'left']] }).rows.flat().every((c) => !c.align)).toBe(true);
  });

  it('leaves out sizes that are not finite or are absurd', () => {
    // (1e999 is read by JSON.parse as Infinity)
    const t = applied({ figs: [[0, 0, 'HUGE', 10]], size: 1e300 });
    expect(t.rows.flat().every((c) => !c.fig || (Number.isFinite(c.fig.w) && Number.isFinite(c.fig.h)))).toBe(true);
    expect(t.size).not.toBe(1e300);
  });

  it('takes only whole numbers of 2 or more as spans, and only alignments as text', () => {
    expect(applied({ spans: [[0, 0, '2']] }).rows[0][0].span).not.toBe('2');
    expect(applied({ spans: [[0, 0, 1.5]] }).rows[0][0].span).not.toBe(1.5);
    expect(applied({ rowSpans: [[0, 0, 1.5]] }).rows[0][0].rowSpan).not.toBe(1.5);
    expect(applied({ align: [5, {}] }).align).not.toEqual([5, {}]);
  });

  it('takes a negative number of heading rows as none', () => {
    expect(parseTableTag(JSON.stringify({ v: 1, head: -3, lines: 'acs' }))?.head).toBe(0);
  });
});

describe('Huge or non-finite ids in a CDXML file', () => {
  const file = (id: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6"><page id="1" BoundingBox="0 0 300 300"><fragment id="${id}"><n id="2" p="10 10"/><n id="3" p="30 10"/><b id="4" B="2" E="3"/></fragment></page></CDXML>`;

  it('keep an id up to 2^32 - 1, the largest a CDX object id (a UINT32) can be, and no larger', () => {
    // ChemDraw's CDX format documentation: each object's ID is a UINT32, 0 to 4,294,967,295
    const atomFile = (id: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6"><page id="1" BoundingBox="0 0 300 300"><fragment id="2"><n id="${id}" p="10 10"/></fragment></page></CDXML>`;
    expect([...readCdxml(atomFile('4294967295')).doc.atoms.keys()]).toEqual([4294967295]);
    expect([...readCdxml(atomFile('4294967296')).doc.atoms.keys()]).not.toEqual([4294967296]);
  });

  it.each(['1e20', '1e400', '9007199254740993'])('give new objects ids of their own when an id is %s', (id) => {
    const doc = readCdxml(file(id)).doc;
    const first = doc.newId(), second = doc.newId();
    expect(Number.isSafeInteger(first)).toBe(true);
    expect(second).not.toBe(first);
  });
});

describe('A table cell structure whose id was reused', () => {
  /** The table drawing as a file whose cell structure has this id. */
  function fileWithFragmentId(id: string): string {
    const { doc } = tableDoc();
    const xml = parseXml(writeCdxml(doc, { name: 'a.cdxml' }).replace(/<!DOCTYPE[^>]*>/i, ''));
    xml.getElementsByTagName('fragment')[0].setAttribute('id', id);
    return new XMLSerializer().serializeToString(xml);
  }

  it('is saved again when the id has a quote in it', () => {
    const doc = readCdxml(fileWithFragmentId('a"b')).doc;
    expect(() => writeCdxml(doc, { name: 'a.cdxml' })).not.toThrow();
  });
});

describe('Turning off Show Carbon', () => {
  it('also clears the file\'s other carbon label setting, so it stays off when the file is opened again', () => {
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6"><page id="1" BoundingBox="0 0 300 300"><fragment id="2">'
      // (both settings, as Chemweave writes Show Carbon: each counts only for its kind of carbon, and this one ends a chain; review of #1026)
      + '<n id="3" p="10 10" ShowTerminalCarbonLabels="yes" ShowNonTerminalCarbonLabels="yes"/><n id="4" p="30 10"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';
    const doc = readCdxml(file).doc;
    const atom = [...doc.atoms.values()].find((a) => a.showCarbon)!;
    expect(atom).toBeDefined();
    doc.edit('Hide Carbon', () => doc.updateAtom(atom.id, { showCarbon: false }));
    const text = writeCdxml(doc, { name: 'a.cdxml' });
    expect(text).not.toContain('ShowNonTerminalCarbonLabels');
    expect([...readCdxml(text).doc.atoms.values()].some((a) => a.showCarbon)).toBe(false);
  });
});

// ---------------------------------------------------------------- CDX

describe('A drawing far from the origin saved as CDX', () => {
  const file = (x: number) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="0.6"><page id="1" BoundingBox="0 0 300 300"><fragment id="2"><n id="3" p="${x} 10"/><n id="4" p="${x + 14.4} 10"/><b id="5" B="3" E="4"/></fragment></page></CDXML>`;
  const xOf = (cdx: Uint8Array) => Number((/<n id="3" p="([-\d.]+) /.exec(cdxToCdxml(cdx)) ?? [])[1]);

  it('stops at the edge of what CDX holds and says so, not wrapping to the other side', () => {
    // CDX keeps a coordinate as a signed 32-bit whole number of 1/65536 point (ChemDraw's CDX format documentation): -32768 to 32767.99998 points
    const notes: string[] = [];
    const x = xOf(cdxmlToCdx(file(40000), notes));
    expect(x).toBeGreaterThan(32767);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('32,767');
  });

  it('counts the positions stopped at the edge, not the numbers of a box round them', () => {
    // two atoms beyond the edge, in a structure whose bounding box is beyond it too: two positions
    const text = file(40000).replace('<fragment id="2">', '<fragment id="2" BoundingBox="40000 5 40020 15">');
    const notes: string[] = [];
    cdxmlToCdx(text, notes);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^2 positions /);
  });

  it('keeps an angle of more than a turn as the same angle, never stopped at the edge as a position', () => {
    // 40,000 degrees is 111 whole turns and 40 degrees (40,000 - 111 × 360 = 40)
    const notes: string[] = [];
    const back = cdxToCdxml(cdxmlToCdx(file(10).replace('<CDXML LineWidth="0.6">', '<CDXML LineWidth="0.6" ChainAngle="40000">'), notes));
    expect(Number(/ChainAngle="([-\d.]+)"/.exec(back)?.[1])).toBeCloseTo(40, 3);
    expect(notes).toEqual([]);
  });

  it('says nothing, and changes nothing, for a drawing within the range', () => {
    const notes: string[] = [];
    expect(xOf(cdxmlToCdx(file(30000), notes))).toBe(30000);
    expect(notes).toEqual([]);
  });
});

describe('Objects nested deeply in a CDX file', () => {
  it('are refused with a message when read, not read until the stack overflows', () => {
    // about 20,000 group headers, each a 0x8000 object tag with its id, then the 20,001 ends of objects
    const depth = 20000;
    const bytes = new Uint8Array(depth * 6 + (depth + 1) * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < depth; i++) view.setUint16(i * 6, 0x8000, true);
    expect(() => cdxToCdxml(bytes)).toThrow(/cannot be read/);
  });

  const nested = (n: number) => `<?xml version="1.0"?><CDXML><page id="1">${'<group id="2">'.repeat(n)}<fragment id="3"><n id="4" p="10 10"/></fragment>${'</group>'.repeat(n)}</page></CDXML>`;

  it('are refused with a message when written', () => {
    expect(() => cdxmlToCdx(nested(1100))).toThrow(/nested too deeply/);
    expect(() => cdxmlToCdx(nested(20))).not.toThrow();
  });

  it('as deep as a CDXML file opens with are saved as CDX too', () => {
    // 300 groups in each other opens as a CDXML file, so it can be saved as CDX and read back
    const text = nested(300);
    expect(readCdxml(text).doc.atoms.size).toBe(1);
    const back = cdxToCdxml(cdxmlToCdx(writeCdxml(readCdxml(text).doc, { cdx: true })));
    expect(readCdxml(back).doc.atoms.size).toBe(1);
  });

  it('in a CDXML file thousands deep are refused with a message saying the file cannot be read', () => {
    let got: unknown = null;
    try { readCdxml(nested(5000)); } catch (e) { got = e; }
    expect(got).toBeInstanceOf(Error);
    expect((got as Error).constructor).toBe(Error);
    expect((got as Error).message).toMatch(/cannot be read/);
  }, 15_000); // (up to 5.5 s on a slow Checks machine, near the 5 s default; kept at 15 s, as the limit is this test's only check that the work stays bounded)
});

// ---------------------------------------------------------------- clipboard

describe('A damaged CDXML text pasted into a sheet, a document or a canvas', () => {
  it('is pasted as text', async () => {
    const text = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page><fragment id="2"><n id="3" p="1 1"';
    const event = { clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : ''), files: [], types: ['text/plain'] } } as unknown as ClipboardEvent;
    const got = await readPasteEvent(event, true);
    expect(got.kind).toBe('text');
  });
});

describe('Damaged CDXML in the web version\'s own clipboard format', () => {
  it('is pasted as text when nothing else is on the clipboard', async () => {
    const { readWebClipboard, WEB_FORMAT } = await import('../src/io/clipboard');
    const text = '<?xml version="1.0" encoding="UTF-8" ?><CDXML><page><fragment id="2"><n id="3" p="1 1"';
    const item = { types: [WEB_FORMAT], getType: async () => ({ text: async () => text }) };
    vi.stubGlobal('ClipboardItem', { supports: (t: string) => t === WEB_FORMAT });
    const clipboard = { readText: async () => '', read: async () => [item] };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
    try {
      const got = await readWebClipboard();
      expect(got.kind).toBe('text');
    } finally {
      vi.unstubAllGlobals();
      delete (navigator as unknown as { clipboard?: unknown }).clipboard;
    }
  });
});

describe('A bitmap on the Windows clipboard', () => {
  const view = (n: number) => { const b = new Uint8Array(n); return { b, v: new DataView(b.buffer) }; };

  it('too short for its header is refused with a message, not a RangeError', () => {
    expect(() => dibToBmp(new Uint8Array(20))).toThrow(/cut short/);
    const { b, v } = view(30);
    v.setUint32(0, 40, true);
    expect(() => dibToBmp(b)).toThrow(/cut short/);
  });

  it('with the old core header has its three-byte palette counted', () => {
    // BITMAPCOREHEADER (12 bytes: size, width, height, planes, bit count at 10) and an RGBTRIPLE palette of 3 bytes an entry (Microsoft's bitmap storage documentation)
    // (two rows of two 8-bit pixels, each row padded to 4 bytes)
    const { b, v } = view(12 + 256 * 3 + 8);
    v.setUint32(0, 12, true); v.setUint16(4, 2, true); v.setUint16(6, 2, true); v.setUint16(8, 1, true); v.setUint16(10, 8, true);
    expect(new DataView(dibToBmp(b).buffer).getUint32(10, true)).toBe(14 + 12 + 256 * 3);
  });

  it('whose pixels are cut short is refused, so the paste takes the text instead', () => {
    // BITMAPINFOHEADER, 4 by 4 pixels of 24 bits: each row 12 bytes (a whole number of 4-byte words), 48 bytes of pixels
    const { b, v } = view(40 + 20);
    v.setUint32(0, 40, true); v.setInt32(4, 4, true); v.setInt32(8, 4, true); v.setUint16(12, 1, true); v.setUint16(14, 24, true);
    expect(() => dibToBmp(b)).toThrow(/cut short/);
    const whole = view(40 + 48);
    whole.b.set(b.subarray(0, 40));
    expect(() => dibToBmp(whole.b)).not.toThrow();
  });

  it('with an OS/2 2.x header is refused for that reason', () => {
    // an OS/2 2.x bitmap header can be 16 to 64 bytes long; one of 16 is shorter than BITMAPINFOHEADER's 40
    const { b, v } = view(16 + 64);
    v.setUint32(0, 16, true); v.setUint32(4, 2, true); v.setUint32(8, 2, true); v.setUint16(12, 1, true); v.setUint16(14, 24, true);
    expect(() => dibToBmp(b)).toThrow(/OS\/2/);
  });

  it('holding a PNG (bit count 0) has no palette before its pixels', () => {
    // biBitCount 0 with BI_PNG (5): the pixels are a PNG file and there is no color table (Microsoft's BITMAPINFOHEADER documentation)
    const { b, v } = view(40 + 30);
    v.setUint32(0, 40, true); v.setInt32(4, 1, true); v.setInt32(8, 1, true); v.setUint16(12, 1, true); v.setUint16(14, 0, true); v.setUint32(16, 5, true);
    expect(new DataView(dibToBmp(b).buffer).getUint32(10, true)).toBe(14 + 40);
  });

  it('packed by four masks (BI_ALPHABITFIELDS) has them counted', () => {
    // BITMAPINFOHEADER compression 6, BI_ALPHABITFIELDS: the color table is four DWORD masks (Microsoft's bitmap compression documentation)
    const { b, v } = view(40 + 16 + 4);
    v.setUint32(0, 40, true); v.setUint32(4, 1, true); v.setUint32(8, 1, true); v.setUint16(12, 1, true); v.setUint16(14, 32, true); v.setUint32(16, 6, true);
    expect(new DataView(dibToBmp(b).buffer).getUint32(10, true)).toBe(14 + 40 + 16);
  });
});

describe('HTML Format clipboard data', () => {
  const html = '<html><body><!--StartFragment-->x<!--EndFragment--></body></html>';
  /** Clipboard data as Windows programs write it: ten-digit offsets in the header, the HTML, then what follows. */
  const data = (after: string): Uint8Array => {
    const head = (s: number, e: number) => `Version:0.9\r\nStartHTML:${String(s).padStart(10, '0')}\r\nEndHTML:${String(e).padStart(10, '0')}\r\n`;
    const start = head(0, 0).length;
    return new TextEncoder().encode(head(start, start + html.length) + html + after);
  };

  it('ends at EndHTML', () => {
    expect(fromCfHtml(data('<p>after the end</p>'))).toBe(html);
  });

  it('ends before the NUL padding after it', () => {
    expect(fromCfHtml(data('\0\0\0'))).toBe(html);
  });

  it('runs to the end of </html> when EndHTML counts characters, not bytes, in text that is not ASCII', () => {
    // "é" is two bytes in UTF-8, so an EndHTML counted in characters is one byte short of the end
    const body = '<html><body><!--StartFragment-->é<!--EndFragment--></body></html>';
    const head = (s: number, e: number) => `Version:0.9\r\nStartHTML:${String(s).padStart(10, '0')}\r\nEndHTML:${String(e).padStart(10, '0')}\r\n`;
    const start = head(0, 0).length;
    expect(fromCfHtml(new TextEncoder().encode(head(start, start + body.length) + body))).toBe(body);
  });

  it('reads its offsets from the header only, not from the HTML', () => {
    const head = `Version:0.9\r\nStartHTML:${String(35).padStart(10, '0')}\r\n`;
    expect(head.length).toBe(35);
    // (an EndHTML in the HTML's own text, pointing into the middle of it, is not the header's)
    const body = `<html><body>EndHTML:${String(head.length + 14).padStart(10, '0')} written in the text</body></html>`;
    const text = head + body;
    expect(fromCfHtml(new TextEncoder().encode(text))).toBe(body);
  });

  it('gives the fragment when StartHTML is -1', () => {
    // StartHTML and EndHTML may be -1 when there is no HTML context (Microsoft's HTML Clipboard Format documentation)
    const frag = '<b>bold</b>';
    const head = (s: number, e: number) => `Version:1.0\r\nStartHTML:-1\r\nEndHTML:-1\r\nStartFragment:${String(s).padStart(10, '0')}\r\nEndFragment:${String(e).padStart(10, '0')}\r\n`;
    const start = head(0, 0).length + '<!--StartFragment-->'.length;
    const text = head(start, start + frag.length) + '<!--StartFragment-->' + frag + '<!--EndFragment-->';
    expect(fromCfHtml(new TextEncoder().encode(text))).toBe(frag);
  });

  it('with no markup at all is nothing, not its last character', () => {
    expect(fromCfHtml(new TextEncoder().encode('Version:0.9\r\nStartHTML:-1'))).toBe('');
  });
});

describe('A ChemDraw file whose picture settings hold a color that is not text', () => {
  it('opens with those settings left out, so saving it as Word or PowerPoint has only colors to write', () => {
    // a 1 by 1 PNG (the PNG specification's smallest image: signature, IHDR, IDAT, IEND)
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const doc = new Doc();
    doc.edit('Picture', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 20, y2: 20, src: png, fx: { clear: '#ffffff' } }); });
    const text = writeCdxml(doc, { name: 'a.cdxml' });
    const tag = 'Chem Illustrator picture format';
    expect(text).toContain(tag);
    const bad = JSON.stringify({ clear: 5, recolor: { kind: 'tint', dark: 5, light: '#ffffff' }, bg: { tol: 'wide' } }).replace(/"/g, '&quot;');
    const damaged = text.replace(/(Name="Chem Illustrator picture format" Value=")[^"]*(")/, `$1${bad}$2`);
    expect(damaged).not.toBe(text);
    const shape = [...readCdxml(damaged).doc.shapes.values()].find((x) => x.kind === 'picture')!;
    expect(shape).toBeDefined();
    const fx = (shape.fx ?? {}) as Record<string, unknown>;
    expect(fx.clear).toBeUndefined();
    expect(fx.recolor).toBeUndefined();
    expect(typeof (fx.bg as { tol?: unknown } | undefined)?.tol).not.toBe('string');
  });
});

// ---------------------------------------------------------------- pasted drawings

describe('A pasted drawing with an empty table or a picture setting of the wrong type', () => {
  /** The contents of a drawing with one shape (a table or a picture), as the clipboard format carries them. */
  const contentsWith = (shape: Record<string, unknown>) => {
    const doc = new Doc();
    doc.edit('Shape', () => { doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }); });
    const raw = JSON.parse(JSON.stringify(doc.contents()));
    Object.assign(raw.shapes[0], shape);
    return raw;
  };

  it('is not accepted when the table has no rows', () => {
    const t = { ...emptyTable(2, 2, 10), rows: [] };
    expect(soundContents(contentsWith({ kind: 'table', table: t }))).toBeNull();
    expect(soundContents(contentsWith({ kind: 'table', table: emptyTable(2, 2, 10) }))).not.toBeNull();
  });

  it('is not accepted when the table\'s rows and columns do not make a table', () => {
    const base = emptyTable(2, 2, 10);
    const bad = [
      { ...base, rows: [[]] },
      { ...base, cols: [] },
      { ...base, rows: [base.rows[0], [base.rows[1][0]]] },
      { ...base, head: 99 },
      { ...base, rows: [[{ ...base.rows[0][0], span: 99 }, base.rows[0][1]], base.rows[1]] },
      { ...base, rows: [[{ ...base.rows[0][0], rowSpan: 99 }, base.rows[0][1]], base.rows[1]] },
    ];
    for (const t of bad) expect(soundContents(contentsWith({ kind: 'table', table: t }))).toBeNull();
    expect(soundContents(contentsWith({ kind: 'table', table: { ...base, rows: [[{ ...base.rows[0][0], span: 2 }, base.rows[0][1]], base.rows[1]] } }))).not.toBeNull();
  });

  it('draws no borders for a table of no rows or columns', () => {
    expect(tableBorders({ ...emptyTable(2, 2, 10), rows: [] }, 1)).toEqual([]);
    expect(tableBorders({ ...emptyTable(2, 2, 10), cols: [] }, 1).every((row) => row.length === 0)).toBe(true);
  });

  it('is not accepted when a recolor is a number where a color is text', () => {
    const picture = { kind: 'picture', src: 'data:image/png;base64,AAAA' };
    expect(soundContents(contentsWith({ ...picture, fx: { recolor: { kind: 'tint', dark: 5, light: '#ffffff' } } }))).toBeNull();
    expect(soundContents(contentsWith({ ...picture, fx: { bg: { tol: 'wide' } } }))).toBeNull();
    expect(soundContents(contentsWith({ ...picture, fx: { recolor: { kind: 'tint', dark: '#000000', light: '#ffffff' }, bg: { tol: 0.2 } } }))).not.toBeNull();
  });
});
