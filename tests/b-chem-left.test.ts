// @vitest-environment jsdom
// Charges in repeat groups, hydrogen bonds to oxides and deuterated solvents, resonance structures of two unlike parts and of a perchlorate drawn
// halfway, the number of structures that share an ID, a typed counterion in a polymer's end groups, stereo prefixes before an ID, commas in a scheme read
// from a picture, and a damaged index of Find Structure in Files.
import { describe, expect, it } from 'vitest';
import { labelClashes } from '../src/chem/compound-numbers';
import { polymerForm } from '../src/chem/polymer-smiles';
import { visibleRepeatGroups } from '../src/chem/polymer';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { chargedWithRepeats, chargeWithRepeats, contactAtom, readSpecies } from '../src/chem/species';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { INDEX_VERSION, parseIndex } from '../src/library/file-index';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { chemWord } from '../src/recognise/scheme-extras';
import { italicSpans } from '../src/si/chem-names';
import { findIds, idBase } from '../src/si/ms-parse';
import { analyse, bareId, capitalSeries, compoundHeading } from '../src/si/si-import';
import { resolver } from '../src/si/ms-check';
import { oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { writeCdxml } from '../src/io/cdxml-write';
import { findId } from '../src/si/si-import-spectra';

const L = new Doc().style.bondLength, minus = { charge: -1 };
type At = [x: number, y: number, z?: number, more?: object];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: At[], bonds: [number, number, number?][]): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(ids[a], ids[b], order);
  });
  return doc;
}
/** Brackets round the atoms from one place to another across, in bond lengths, with their number. */
function bracket(doc: Doc, from: number, to: number, repeat: string): void {
  doc.edit('Brackets', () => {
    const [l, r] = bracketsAround({ x1: 200 + from * L, y1: 200 - L, x2: 200 + to * L, y2: 200 + L }, 'square');
    doc.addShape({ ...l, grp: 1 }); doc.addShape({ ...r, grp: 1, repeat });
  });
}

describe('charges in repeat groups', () => {
  /** O⁻ at one end, an N⁺ in brackets and, with `both`, an O⁻ at the other end. */
  const betaine = (repeat: string, both = false) => {
    const d = build([[0, 0, 8, minus], [1, 0], [2, 0, 7, { charge: 1 }], [3, 0], [4, 0, both ? 8 : 6, both ? minus : {}]], [[0, 1], [1, 2], [2, 3], [3, 4]]);
    bracket(d, 1.5, 2.5, repeat);
    return d;
  };
  it('a chain that is neutral once its numbered group is counted is no ion', () => {
    const d = betaine('2', true), groups = visibleRepeatGroups(d);
    expect(groups.map((g) => g.count)).toEqual([2]);
    expect(chargedWithRepeats(d, d.atoms.keys(), groups)).toBe(false);
    expect(chargedWithRepeats(betaine('2'), betaine('2').atoms.keys(), visibleRepeatGroups(betaine('2')))).toBe(true);
  });
  it('a repeat number of twenty digits counts as a letter does', () => {
    const d = betaine('10000000000000000000');
    expect(chargeWithRepeats(d, d.atoms.keys(), visibleRepeatGroups(d))).toBe(1);
  });
  it('a Stoichiometry Table keeps a molecule apart from a neutral polymer drawn beside it, and a polymer with its counterion', async () => {
    const analyze: StoichAnalyze = async (mols) => ({ results: mols.map(() => ({ formula: 'C', mw: 1 })) }) as never;
    const rows = async (repeat: string, z: number, more: object, both = false) => {
      const d = betaine(repeat, both);
      d.edit('Draw', () => { d.addAtom(200 + 7 * L, 200, z, more); });
      return (await stoichRows(d, [{ role: 'Reactant', atoms: [...d.atoms.keys()], species: [] } as unknown as Parameters<typeof stoichRows>[1][number]], analyze)).length;
    };
    for (const repeat of ['n', '10-20', '1.5']) expect(await rows(repeat, 6, {}), repeat).toBe(2);
    expect(await rows('n', 17, minus)).toBe(1);
    expect(await rows('3', 17, minus)).toBe(1);
    // (neutral as counted, with an O⁻ at both ends)
    expect(await rows('2', 6, {}, true)).toBe(2);
    expect(await rows('1000001', 6, {})).toBe(2);
  });
  it('a counterion typed beside a polymer is in its search parts where all its atoms are in brackets', () => {
    const d = build([[0, 0], [1, 0, 7, { charge: 1 }]], [[0, 1]]);
    bracket(d, -0.5, 1.5, 'n');
    const chloride = readSpecies('Cl-', { fragments: true })!;
    const form = polymerForm(d, [...d.atoms.keys()], [{ graph: chloride.graph, x: 200 + 5 * L, y: 200 } as never]);
    expect(form?.ends).toContain('Cl');
    expect(polymerForm(d, [...d.atoms.keys()])?.ends).toBe('');
  });
});

describe('hydrogen bonds to small molecules', () => {
  // the acceptor of a sulfoxide or a phosphine oxide is its O, of a nitrile its N, of nitromethane an O: M. H. Abraham et al., J. Chem. Soc., Perkin Trans. 2 1990, 521
  it.each([['Me2SO', 8], ['(CH3)2SO', 8], ['(CD3)2SO', 8], ['CD3CN', 7], ['CD3OD', 8], ['CD3NO2', 8]])('%s takes one by the right atom', (label, z) => {
    const g = readSpecies(label, { fragments: true })!.graph;
    expect(g.atoms[contactAtom(label, g)].z).toBe(z);
  });
  // (what Expand Label draws, and the atom of a saved file that the bond meets)
  it.each([['Me2SO', 'O=S(C)C'], ['Et2SO', 'O=S(CC)CC'], ['Me2SO2', 'O=S(C)(C)=O'], ['Me3PO', 'O=P(C)(C)C'], ['EtCOMe', 'O=C(CC)C']])('in Expand Label and in files, %s by its O', (label, smiles) => {
    const d = new Doc();
    let id = 0;
    d.edit('Draw', () => { const o = d.addAtom(0, 0, 8).id; id = d.addAtom(30, 0, 6, { label }).id; d.updateBond(d.addBond(o, id, 1).id, { display: 'hydrogen' }); });
    expect(oneBondSmiles(d, d.atoms.get(id)!)).toBe(smiles);
    const lines = toMolfile(d, d.atoms.keys(), '', { files: true } as Parameters<typeof toMolfile>[3]).molblock.split('\n');
    const z = new Map(lines.flatMap((l) => { const m = /^M {2}V30 (\d+) ([A-Z][a-z]?) /.exec(l); return m ? [[m[1], m[2]] as const] : []; })), bond = lines.map((l) => /^M {2}V30 \d+ 10 (\d+) (\d+)/.exec(l)).find(Boolean)!;
    expect([z.get(bond[1]), z.get(bond[2])]).toEqual(['O', 'O']);
    const label2 = new DOMParser().parseFromString(writeCdxml(d), 'text/xml').querySelector('n[NodeType="Fragment"]')!, nodes = [...label2.querySelectorAll('n')];
    const out = nodes.find((n) => n.getAttribute('NodeType') === 'ExternalConnectionPoint')!.getAttribute('id'), b = [...label2.querySelectorAll('b')].find((x) => x.getAttribute('B') === out || x.getAttribute('E') === out)!;
    const met = b.getAttribute('B') === out ? b.getAttribute('E') : b.getAttribute('B');
    expect(nodes.find((n) => n.getAttribute('id') === met)!.getAttribute('Element')).toBe('8');
  });
  it('one to PMe3 or Me2S is to its P or S still', () => {
    // no source needed: neither has an oxygen
    for (const label of ['PMe3', 'Me2S', 'PCl3']) { const g = readSpecies(label, { fragments: true })!.graph; expect(contactAtom(label, g)).toBe(0); }
  });
  it('chloroform-d gives its deuterium', () => {
    const g = readSpecies('CDCl3', { fragments: true })!.graph;
    expect(g.atoms[contactAtom('CDCl3', g)].z).toBe(1);
  });
});

describe('resonance structures', () => {
  const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
  const nitro = (x: number, turn: number): At[] => [[x, 0, 7, { charge: 1 }], [x + turn, 0.6, 8], [x + turn, -0.6, 8, minus]];
  it('two nitro groups beside a sulfoxide say how many more there are from changing both', () => {
    // two for each nitro group, 2 × 2 = 4: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford 2012, chapter 7. A sulfoxide is drawn one way or the other:
    // IUPAC, Graphical Representation Standards for Chemical Structure Diagrams, Pure Appl. Chem. 2008, 80, 277, GR-8
    for (const split of [false, true]) {
      const r = res(build([[0, 0], [1, 0.5, 16, split ? { charge: 1 } : {}], [2, 0], ...nitro(-1, -1), ...nitro(3, 1), [1, 1.5, 8, split ? minus : {}]],
        [[0, 1], [1, 2], [0, 3], [3, 4, 2], [3, 5], [2, 6], [6, 7, 2], [6, 8], [1, 9, split ? 1 : 2]]));
      expect(r.notes.join(), `${split}`).toContain('1 more equivalent structure comes from changing more than one part at once');
    }
  });
  it('a perchlorate drawn halfway beside two nitro groups leaves their count as it is, and says that it is drawn one of two ways', () => {
    const r = res(build([[0, 0], [1, 0.5], [2, 0], ...nitro(-1, -1), ...nitro(3, 1), [1, 1.5, 8], [1, 2.5, 17, { charge: 2 }], [0, 2.5, 8], [2, 2.5, 8, minus], [1, 3.5, 8, minus]],
      [[0, 1], [1, 2], [0, 3], [3, 4, 2], [3, 5], [2, 6], [6, 7, 2], [6, 8], [1, 9], [9, 10], [10, 11, 2], [10, 12], [10, 13]]));
    expect(r.list[0].why).toContain('Cl⁺–O⁻');
    // two for each nitro group and one for the perchlorate with its three Cl=O: 2 × 2 = 4, as above
    expect(r.list.map((c) => c.why).join()).toContain('one of 4 equivalent');
  });
  it('sulfur dioxide drawn with S⁺ keeps its two equivalent structures', () => {
    // [O⁻]–S⁺=O and O=S⁺–[O⁻]: Clayden, Greeves and Warren, as above
    expect(res(build([[0, 0, 16, { charge: 1 }], [-0.87, 0.5, 8, minus], [0.87, 0.5, 8]], [[0, 1], [0, 2, 2]])).list.map((c) => c.grade)).toEqual(['equivalent', 'equivalent']);
  });
  it.each([1, 2])('a perchlorate drawn with %i of its double bonds has the one with all three listed', (doubles) => {
    // ClO₃(=O)₃⁻: IUPAC, as above, GR-8
    const r = res(build([[0, 0, 17, { charge: 3 - doubles }], ...([[1, 0], [0, 1], [0, -1], [-1, 0]] as const).map(([x, y], k): At => [x, y, 8, k < doubles ? {} : minus])],
      [0, 1, 2, 3].map((k): [number, number, number] => [0, k + 1, k < doubles ? 2 : 1])));
    expect(Math.max(...r.list.map((c) => c.pi.reduce((t, n) => t + n, 0)))).toBe(3);
  });
});

describe('compound IDs', () => {
  it('the number of different structures under one ID counts salts and ions at their most', () => {
    // no source needed: a count of the keys given, three ions (Na⁺, Cl⁻, K⁺) and three bromides
    const keys = ['[Na+]', '[Cl-]', '[K+]', '[Cl-] . [Na+]', '[Cl-] . [K+]', '[Br-]', '[Br-] . [Li+]', '[Br-] . [Rb+]', '[Br-] . [Cs+]'];
    for (const list of [keys, [...keys].reverse()]) expect([...labelClashes(list.map((key, caption) => ({ caption, text: '1', key }))).values()][0]).toContain('used for 6 different structures');
  });
  it.each(['(1r,4r)-3a', '(aR)-3a', '(Rp)-3a', '(M)-3a', '(P)-3a', '(E/Z)-3a', '(3aR,7aS)-3a', '(1R,2S)–3a', 'rac–3a', '(±)–3a'])('Import SI finds the ID in a heading and a spectrum title with %s', (id) => {
    expect(compoundHeading(`Ethyl 4-hydroxycyclohexane-1-carboxylate (${id})`)).toEqual(['Ethyl 4-hydroxycyclohexane-1-carboxylate', '3a']);
    expect(findId(`1H NMR of ${id}`, new Set(['3a']))).toBe('3a');
  });
  it.each(['(3aR,7aS)-3a', '(1r,4r)-3a', '(aR)-3a', '(E/Z)-3a', "(1'S)-3a"])('Check Data finds the ID in %s', (id) => {
    expect(findIds(`Compound ${id} was made.`)).toEqual([id]);
    expect(idBase(id)).toBe('3a');
  });
  it('and none in a name, a loss in a mass spectrum or a solid', () => {
    expect(findIds('(3aR,7aS)-3a,4,7,7a-tetrahydroisobenzofuran-1,3-dione was added')).toEqual([]);
    expect(findIds('(aR)-2,2′-dimethoxy-1,1′-binaphthyl was added')).toEqual([]);
    expect(findIds('MS (EI) (M)-15, (M)-18; the solid (s)-2 was filtered')).toEqual([]);
    expect(compoundHeading('Sodium hydroxide ((s)-2)')).toBe(null);
  });
  it('the letters of a racemate\'s RS and SR are italic in a name', () => {
    // CIP stereodescriptors are written in italics: IUPAC Recommendations 2013, P-91.2.1.1
    const name = '(1RS,2SR)-2-methylcyclohexan-1-ol', at = new Set(italicSpans(name).flatMap(([a, b]) => Array.from({ length: b - a }, (_, k) => a + k)));
    expect([...name].filter((_, i) => at.has(i)).join('')).toBe('RSSR');
    expect(italicSpans('Au25(SR)18')).toEqual([]);
  });
  it('a long list of prefixes that ends in no ID is read at once', () => {
    // (were there two ways to read each one, this would never end)
    const many = Array.from({ length: 60 }, () => '1aR').join(',');
    expect(compoundHeading(`Name (${many},x)-3a)`)).not.toEqual(['Name', '3a']);
    expect(findIds(`(${many},x)-3a`)).not.toContain('3a');
  });
});

describe('words of a scheme read from a picture', () => {
  it.each([['Ph2POEt,MeI,THF', 'Ph2POEt,MeI,THF'], ['CH2Cl,THF', 'CH2Cl2,THF'], ['CHCl,MeOH', 'CHCl3,MeOH'], ['CH2Cl,THF,MeOH', 'CH2Cl2,THF,MeOH'], ['K2CO3,MeI,DMF', 'K2CO3,MeI,DMF'], ['BnOH,Et,Zn', 'BnOH,Et2Zn'], ['KOH,Me,Py', 'KOH,Me2Py'], ['2,6-Me,Py', '2,6-Me2Py'], ['KOH,MeOH,H,O', 'KOH,MeOH,H2O']])('%s', (read, meant) => {
    expect(chemWord(read)).toBe(meant);
  });
});

describe('a damaged index of Find Structure in Files', () => {
  it('leaves out a place below zero or a list of too many atoms, and takes any file name', () => {
    // no source needed: which entries are kept
    const good = { spot: { kind: 'slide', slide: 2 }, atoms: [1, 2], smiles: 'C' }, file = (structure: object) => JSON.stringify({ size: 1, modified: 1, read: 1, structures: [structure] });
    const text = `{"version":${INDEX_VERSION},"files":{"__proto__":${file(good)},"/good":${file(good)},"/slide":${file({ ...good, spot: { kind: 'slide', slide: -1 } })},"/atoms":${file({ ...good, atoms: Array.from({ length: 5000 }, (_, k) => k) })}}}`;
    const files = parseIndex(text).files;
    expect(Object.keys(files)).toEqual(['__proto__', '/good']);
  });
});

describe('compounds that differ by their stereo prefix only', () => {
  // no source needed: opposite descriptors are opposite hands (IUPAC Recommendations 2013, P-93)
  it.each([['(aR)-3a', '(aS)-3a'], ['(R)-3a', '(S)-3a'], ['(3aR,7aS)-6a', '(3aS,7aR)-6a'], ['(Rp)-4', '(Sp)-4'], ['(E)-4b', '(Z)-4b'], ['(E)-4b', '(E/Z)-4b'], ['cis-5a', 'trans-5a'], ['syn-5a', 'anti-5a'], ['(R,S)-5', '(R,R)-5']])('Check Manuscript: the SI’s %s is not %s', (si, ms) => {
    const find = resolver([si]);
    expect(find(ms)).toBe(ms.toLowerCase());
    expect(find(si)).toBe(si);
  });
  it.each([['(R)-3a', '3a'], ['(1R)-3a', '(R)-3a'], ['(1R,2S)-5', '(R,S)-5'], ['(1R,2S)-5', '(2S,1R)-5'], ['(1R,2S)-5', 'cis-5'], ['(1R,2S)-5', '(R)-5'], ['(3R*)-5', '(3R)-5'], ['(R)-3a', 'rac-3a']])('Check Manuscript: the SI’s %s is %s still', (si, ms) => {
    expect(resolver([si])(ms)).toBe(si);
  });
  type Para = Parameters<typeof analyse>[0][number];
  const para = (text: string): Para => ({ runs: [{ text }], page: 1, size: 10, objects: [] } as unknown as Para);
  const ids = (...heads: string[]) => analyse(heads.flatMap((h) => [para(h), para('White solid.')])).compounds.map((c) => c.cid);
  it('Import SI: two headings that differ in it keep it', () => {
    expect(ids('Heptahelicene ((M)-3a)', 'Heptahelicene ((P)-3a)', 'Benzophenone (4)')).toEqual(['(M)-3a', '(P)-3a', '4']);
    expect(ids('Carvone ((R)–2)', 'Carvone ((S)–2)')).toEqual(['(R)-2', '(S)-2']);
    expect(ids('Carvone (2)', 'Carvone (ent-2)')).toEqual(['2', 'ent-2']);
    expect(ids('Compound (R)-3A', 'Compound (S)-3A', 'Compound 3B')).toEqual(['(R)-3A', '(S)-3A', '3B']);
  });
  it('Import SI: one heading alone has the number, and so have two that are written the same', () => {
    expect(ids('Carvone ((R)-2)', 'Benzophenone (4)')).toEqual(['2', '4']);
    expect(ids('Carvone ((R)-2)', 'Carvone ((R)-2)')).toEqual(['2', '2']);
    expect(ids('2-Methylbutan-1-ol ((S)-2)', 'Pentane (5)')).toEqual(['2', '5']);
  });
  it('Import SI: a spectrum and a drawing’s label go to the one they name', () => {
    const cids = ['(M)-3a', '(P)-3a'], series = capitalSeries(cids);
    expect(findId('1H NMR of (P)-3a', cids)).toBe('(P)-3a');
    expect(findId('(M)-3a 13C NMR', cids)).toBe('(M)-3a');
    expect(findId('1H NMR of 3a', cids)).toBe('');
    expect(bareId('(P)–3a', series)).toBe('(P)-3a');
    expect(bareId('(P)-3a', capitalSeries(['3a']))).toBe('3a');
    expect(capitalSeries(['(1R,2S)-3A']).has('3')).toBe(true);
  });
  it('a name with a capital letter after its numbers is no compound', () => {
    expect(findIds('(aR)-2,2′-Bis(diphenylphosphino)-1,1′-binaphthyl, 78% yield')).toEqual([]);
    expect(findIds('(R)-2,2′-Bis(diphenylphosphino)-1,1′-binaphthyl')).toEqual([]);
    expect(findIds('(3aR,7aS)-3a,4,7,7a-Tetrahydroisobenzofuran-1,3-dione')).toEqual([]);
    expect(findIds('(R)-3a, 78% yield')).toEqual(['(R)-3a']);
  });
});
