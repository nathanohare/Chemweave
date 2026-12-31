// Small faults in ions typed as labels, stereo beside a boron, compound IDs, schemes read from a picture and retrosynthetic arrows (coordinators
// #2741 and #2744). Each failed before its fix. No chemistry value is taken from the code under test: a structure is compared with what its text
// says, and where a value stands on its own its source is in a comment.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Arrow, type Atom, type Bond } from '../src/model';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { labelGraph } from '../src/chem/labels';
import { withLabelCharge } from '../src/chem/label-own-marks';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { unsaidWedges } from '../src/chem/label-sides';
import { metalEnds } from '../src/chem/later-joins';
import { readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { toMolfile } from '../src/chem/molfile';
import { findIds, mentionedIds } from '../src/si/ms-parse';
import { resolver } from '../src/si/ms-check';
import { chemWord } from '../src/recognise/scheme-extras';
import { dimerUnit } from '../src/text/charge-digits';
import { arrowHit } from '../src/objects';

const L = 14.4;
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** Atoms at these places with these bonds, each by the two atoms' places in the list. */
function drawing(atoms: [x: number, y: number, z: number, more?: Partial<Atom>][], bonds: [a: number, b: number, order?: number, display?: Bond['display'], more?: Partial<Bond>][] = []) {
  const doc = new Doc(), ids: number[] = [], lines: number[] = [];
  doc.edit('Draw', () => {
    for (const [x, y, z, more] of atoms) ids.push(doc.addAtom(x * L, y * L, z, more ?? {}).id);
    for (const [a, b, order, display, more] of bonds) { const id = doc.addBond(ids[a], ids[b], order ?? 1, display ?? undefined).id; if (more) doc.updateBond(id, more); lines.push(id); }
  });
  return { doc, ids, lines };
}
/** The atom of a lone label that its molfile puts the charge on, by its element and its neighbors' elements. */
function chargedAtom(label: string, charge: number): string {
  const { doc, ids } = drawing([[0, 0, 6, { label, charge }]]), l = toMolfile(doc, ids).molblock.split('\n');
  const n = Number(l[3].slice(0, 3)), m = Number(l[3].slice(3, 6)), at = Number(l.find((x) => x.startsWith('M  CHG'))!.trim().split(/\s+/)[3]);
  const el = (k: number) => l[3 + k].slice(31, 34).trim();
  const near = l.slice(4 + n, 4 + n + m).map((x) => [Number(x.slice(0, 3)), Number(x.slice(3, 6))]).filter((b) => b.includes(at)).map(([a, b]) => el(a === at ? b : a));
  return `${el(at)}(${near.sort().join('')})`;
}

describe('ions typed as one label', () => {
  it('a carbanion has its charge on the carbon that is a bond short', () => {
    // no source needed: C(CC) is an atom and its neighbors, the CH between the two C=O of the text, not the ester's full carbon or a methyl
    for (const label of ['MeO2CCHCO2Me', 'EtO2CCHCO2Et', 'MeCOCHCOMe', 'MeCOCHCO2Et', 'MeCHCO2Me']) {
      expect(chargedAtom(label, -1), label).toBe('C(CC)');
      const { doc, ids } = drawing([[0, 0, 6, { label, charge: -1 }]]);
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!), label).toEqual([]);
    }
    // (an acid's O before it, the carbon written first where that is the short one, and a CH2 that has all its bonds keeps its warning)
    expect(chargedAtom('MeCHCO2H', -1)).toBe('O(C)');
    expect(chargedAtom('CH2COMe', -1)).toBe('C(C)');
    // (and wherever an O, N or S has a hydrogen, a stronger acid than any CH: carboxylic acids pKa about 5, alcohols about 16; not on the CH)
    for (const [label, at] of [['HOC(=O)CH2', 'O(C)'], ['MeOCHCO2H', 'O(C)'], ['PhSO2CHCO2H', 'O(C)'], ['HOCH2CH2', 'O(C)'], ['HSCH2', 'S(C)'], ['H2NCH2', 'N(C)']] as const) expect(chargedAtom(label, -1), label).toBe(at);
    const { doc, ids } = drawing([[0, 0, 6, { label: 'MeO2CCH2CO2Me', charge: -1 }]]);
    expect(atomWarnings(doc, doc.atoms.get(ids[0])!)).toHaveLength(1);
  });
  it('a carbanion keeps its hydrogen, and Expand Label draws the charge on the same carbon', () => {
    for (const [label, formula] of [['MeO2CCHCO2Me', 'C5H7O4'], ['MeCHCO2Me', 'C4H7O2']]) {
      // no source needed: each formula is the count of the atoms its label writes
      const { doc, ids } = drawing([[0, 0, 6, { label, charge: -1 }]]);
      const g = withLabelCharge(labelGraph(label, 0)!, label, -1, 0), at = g.atoms.findIndex((x) => x.charge === -1);
      expect([g.atoms[at].z, g.atoms[at].hCount], formula).toEqual([6, 1]);
      const smiles = expandSmiles(doc, ids[0], oneBondSmiles(doc, doc.atoms.get(ids[0])!)), mb = RDKit.get_mol(smiles).get_molblock();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, ids[0], mb); });
      const ion = [...doc.atoms.values()].filter((x) => x.charge);
      expect(ion.map((x) => [x.z, x.charge, x.radical ?? null, doc.degree(x.id)]), label).toEqual([[6, -1, null, 2]]);
    }
  });
  it('a nitrile’s, ester’s or amide’s CH has it, bonded or alone, before and after Expand Label', () => {
    // no source needed: the CH beside the C=O or C≡N of the text, whose carbanion is a stabilized one, not the CH2 before it or the amide's N
    for (const [label, bonded] of [['CH2CHCN', false], ['CH2CHCN', true], ['CH2CHCO2Me', true], ['MeO2CCHCONH2', false]] as const) {
      const { doc, ids } = drawing([[0, 0, 6, { label, charge: -1 }], ...(bonded ? [[-1, 0, 6] as [number, number, number]] : [])], bonded ? [[1, 0]] : []);
      const at = (): number[] => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); return [m, RDKit.get_qmol('[CX3H1-;!$([CH2])](C)[$(C#N),$(C=O)]')].reduce((mol, q) => JSON.parse(mol.get_substruct_match(q)).atoms ?? []); };
      expect(at(), label).toHaveLength(3);
      const mb = RDKit.get_mol(expandSmiles(doc, ids[0], oneBondSmiles(doc, doc.atoms.get(ids[0])!)!)).get_molblock();
      doc.edit('Expand Label', () => { expandWithMolblock(doc, ids[0], mb); });
      expect(at(), label).toHaveLength(3);
    }
    // (the amide written first keeps its own)
    expect(chargedAtom('NHCOCH2', -1)).toBe('N(C)');
  });
  it('nickel’s with three groups, and its halide cation, are nickel’s', () => {
    for (const [label, charge] of [['[NiBu3]-', -1], ['[NiBu2OMe]-', -1], ['[NiBu2(PPh3)]-', -1], ['[NiPr2Cl]+', 1], ['[NiPr2Br]+', 1]] as const) {
      const { doc, ids } = drawing([[0, 0, 28, { label }]]);
      expect(labelGraph(label, 0)!.atoms[0].z, label).toBe(28);
      expect(countElectrons(doc, ids[0]).map((m) => [m.symbol, m.charge]), label).toEqual([['Ni', charge]]);
      expect(atomWarnings(doc, doc.atoms.get(ids[0])!), label).toEqual([]);
    }
    // (the amine, its ammonium and its amide, as before)
    for (const t of ['NiBu3', '[NiBu3]', '[NiPr3]+', 'NiPr2Cl', '[NiPr2Me]+', '[NiPr2]-']) expect(labelGraph(t, 0)!.atoms[0].z, t).toBe(7);
  });
  it('several hydrogens on one double bond are not read', () => {
    // no source needed: none of these is given a structure
    for (const t of ['C(=HHH)', 'C(=HH)', 'C(#HD)']) expect(labelGraph(t, 1), t).toBeNull();
  });
});

describe('labels beside a boron or metal', () => {
  it('two alike arms on a BF3 and a BCl3 make the wedge’s sides unsaid', () => {
    const both = (one: number, two: number) => {
      const { doc, ids } = drawing([[0, 0, 6], [1, 0, 6, { label: 'C(CH2OH)CH2OH' }], [2, 0, 5], [2, 1, 5], [3, 0, one], [3, -0.7, one], [2, -1, one], [3, 1, two], [3, 1.7, two], [2, 2, two]],
        [[1, 0, 1, 'wedge'], [1, 2, 1, 'dative', { beginAttach: 5 }], [1, 3, 1, 'dative', { beginAttach: 11 }], [2, 4], [2, 5], [2, 6], [3, 7], [3, 8], [3, 9]]);
      return unsaidWedges(doc, doc.atoms.get(ids[1])!).length;
    };
    expect([both(9, 17), both(9, 9)]).toEqual([1, 0]);
    // (a fluorine typed as a label is one too)
    const { doc, ids } = drawing([[0, 0, 6], [1, 0, 6, { label: 'C(CH2OH)CH2OH' }], [2, 0, 5], [2, 1, 5], [3, 0, 9], [3, -0.7, 9], [2, -1, 9], [3, 1, 6, { label: 'F' }], [3, 1.7, 9], [2, 2, 9]],
      [[1, 0, 1, 'wedge'], [1, 2, 1, 'dative', { beginAttach: 5 }], [1, 3, 1, 'dative', { beginAttach: 11 }], [2, 4], [2, 5], [2, 6], [3, 7], [3, 8], [3, 9]]);
    expect(unsaidWedges(doc, doc.atoms.get(ids[1])!)).toEqual([]);
  });
  it('a line to a metal is read the same with a hydrogen bond beside it', () => {
    const ends = (touch: boolean) => {
      const { doc, ids, lines } = drawing([[0, 0, 6, { label: 'CH3CH2OH' }], [2, 0, 46], [0, 2, 8]], [[0, 1], ...(touch ? [[0, 2, 1, 'hydrogen'] as [number, number, number, Bond['display']]] : [])]);
      return metalEnds(doc, ids[0]).get(lines[0]);
    };
    expect(ends(false)?.gives).toBe(true);
    expect(ends(true)).toEqual(ends(false));
  });
  it('a boronic acid one has named LAH is no aluminum hydride', () => {
    const push = (group?: string, z = 5, label = 'LAH') => {
      const d = drawing([[0, 0, z, { label, ...(group ? { group } : {}) }]]);
      const r = d.doc.edit('Arrow', () => { const c = d.doc.addAtom(0, -40, 6, { charge: 1 }); return d.doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: c.x, y: c.y }, headStyle: 'full', tailStyle: 'none', sweep: 90 } as never); });
      return readPushes(d.doc, plainMeasure(d.doc), [r]).issues.map((i) => i.text).join(' ');
    };
    expect(push('B(O)(O)c1ccccc1')).not.toMatch(/Al–H/);
    expect(push('B(O)(O)c1ccccc1', 5, '9-BBN')).not.toMatch(/B–H/);
    expect(push(undefined, 13)).toMatch(/an Al–H bond/);
    // (the reagents themselves, contracted: diisobutylaluminum hydride and 9-borabicyclo[3.3.1]nonane)
    expect(push('[AlH](CC(C)C)CC(C)C', 13, 'DIBAL-H')).toMatch(/an Al–H bond/);
    expect(push('B1C2CCCC1CCC2', 5, '9-BBN')).toMatch(/a B–H bond/);
  });
});

describe('compound IDs in Manuscript Check', () => {
  it('with capital letters say racemic after them', () => {
    // no source needed: where an ID starts and ends in a text
    for (const t of ['3A(rac)', '3A-rac', '3A(±)']) expect(findIds(`The alcohol ${t} was isolated.`), t).toEqual([t]);
    const find = resolver(['3A', '5']);
    expect(find('3A(rac)')).toBe(find('rac-3A'));
    expect(findIds('Compounds 3A(rac) and 3B')).toEqual(['3A(rac)', '3B']);
    expect(findIds('3C(rac) was isolated.')).toEqual(['3C(rac)']);
    for (const t of ['over 4A MS', 'over 4A(rac) MS', 'The 1H(rac) signal', 'See 13C(±) spectrum', 'in 1M(rac) HCl']) expect(findIds(t), t).toEqual([]);
  });
  it('(1RS,2SR)-3 is one ID, the racemate’s', () => {
    // (IUPAC Recommendations 2013, P-93.1.3: rac-(1R,2S) or (1RS,2SR))
    for (const t of ['(1RS,2SR)-3', '(1RS,2SR)-3b']) expect(findIds(`The alcohol ${t} was isolated.`), t).toEqual([t]);
    expect(resolver(['3b', '5'])('(1RS,2SR)-3b')).toBe('3b');
    expect(resolver(['5', 'rac-5'])('(1RS,2SR)-5')).toBe('rac-5');
    expect(resolver(['5', 'rac-5'])('(1RS)-5')).toBe('rac-5');
    // (one hand is no racemate, and another pair of hands is a diastereomer; the same pair may start with either)
    expect(resolver(['5', 'rac-5'])('(1R,2S)-5')).toBe('(1r,2s)-5');
    expect(resolver(['5', '(1rs,2rs)-5'])('(1RS,2SR)-5')).toBe('(1rs,2sr)-5');
    expect(resolver(['5', '(1sr,2rs)-5'])('(1RS,2SR)-5')).toBe('(1sr,2rs)-5');
    expect([...mentionedIds('The diol (1RS,2SR)-3 was isolated.')]).not.toContain('1RS');
  });
  it('are not the first number of a name with descriptors', () => {
    // no source needed: these are names, none an ID, and an ID after such a prefix
    expect(findIds('(2R,3S)-2,3-dibromobutane')).toEqual([]);
    expect(findIds('A solution of (3RS,4SR)-3,4-dimethylhexane in THF')).toEqual([]);
    expect(findIds('(1RS)-1,2,3,4-tetrahydronaphthalen-1-ol')).toEqual([]);
    expect(findIds('(S,S)-3, 4 and (R)-5b')).toEqual(['(S,S)-3', '4', '(R)-5b']);
  });
});

describe('schemes read from a picture', () => {
  it('keep the comma between an alkoxide on phosphorus and the next reagent', () => {
    // no source needed: each word is a list of two reagents, or one formula with a lowered 2
    for (const t of ['Ph2POEt,THF', 'Ph2POMe,DMF', 'Ph2POMe,Cl-', 'Ph2POEt,Cl–', 'Ph2POiPr,Cl–', 'Ph2POEt,DMAP', 'Ph2POEt,CuCl2']) expect(chemWord(t), t).toBe(t);
    expect([chemWord('POEt,Cl'), chemWord('PhPOMe,H'), chemWord('POEt,Ph')]).toEqual(['POEt2Cl', 'PhPOMe2H', 'POEt2Ph']);
  });
  it('take a chloride-bridged hexaethylbenzene complex for the dimer it is', () => {
    // ([RuCl2(C6Me6)]2 is a chloride-bridged dimer, and one of hexaethylbenzene is written the same way: M. A. Bennett, T.-N. Huang, T. W. Matheson and A. K. Smith, Inorg. Synth. 1982, 21, 74)
    expect([dimerUnit('[RuCl2C6Me6]'), dimerUnit('[RuCl2C6Et6]')]).toEqual([true, true]);
    expect(dimerUnit('[PtEt2Cl2]')).toBe(false);
  });
});

describe('a retrosynthetic arrow', () => {
  it('is clicked on the arms of its head too', () => {
    const arrow = (more: Partial<Arrow> = {}): Arrow => ({ id: 1, tail: { x: 0, y: 0 }, head: { x: 100, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'angle', headLength: 10, headWidth: 6, shaftSpacing: 8, sweep: 0, ...more }) as Arrow;
    // (its shafts are 4 to each side, and the arms end 10 behind the tip and 10 to each side)
    for (const y of [9.5, -9.5]) expect(arrowHit(arrow(), { x: 90.5, y }, 1), String(y)).toBe(true);
    expect(arrowHit(arrow(), { x: 90, y: 14 }, 1)).toBe(false);
    expect(arrowHit(arrow(), { x: 60, y: 9.5 }, 1)).toBe(false);
    // (nor has a plain arrow with one shaft any)
    expect(arrowHit(arrow({ shaftSpacing: undefined }), { x: 90.5, y: 9.5 }, 1)).toBe(false);
  });
});
