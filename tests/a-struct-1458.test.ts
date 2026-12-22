// @vitest-environment jsdom
//
// Structure chemistry fixes of issue #1458: the Stoichiometry Table's rows, chiral axis labels
// written as helicity, saved templates (Tab's choices, what a label keeps).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Atom, type Caption, type StereoInfo } from '../src/model';
import { stoichRows, type StoichAnalyze } from '../src/chem/stoich-rows';
import { reagentSpecies } from '../src/chem/species';
import { reagentPieces } from '../src/chem/stoichiometry';
import { axialStyle, StereoPlacer, stereoDisagrees } from '../src/chem/stereo';
import { distinctChoices, drawnSignature, moleculeSignature } from '../src/chem/template-choices';
import { freePlacement, fusePlacements, parseOwnTemplates, placeTemplate, templateById, templateFromAtoms, templatePoints, type Placement, type Template } from '../src/chem/templates';
import { writeMolFile } from '../src/io/chem-formats';
import { dist } from '../src/geom';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

/** A stand-in for the chemistry engine: a "formula" for each structure asked about, so a row that was read shows (no chemistry is checked here). */
const analyze: StoichAnalyze = async (mols) => ({ results: mols.map(() => ({ formula: 'read', mw: 1 })) });
const caption = (doc: Doc, text: string, more: Partial<Caption> = {}): Caption => doc.edit('cap', () => doc.addCaption({ x: 0, y: -50, runs: [{ text }], justify: 'left', ...more }));
const rowsOf = async (...caps: [string, Partial<Caption>?][]) => {
  const doc = new Doc();
  const members = caps.map(([text, more]) => ({ role: 'Conditions' as const, atoms: [], cap: caption(doc, text, more), species: [] }));
  return (await stoichRows(doc, members, analyze)).map((r) => [r.role, r.name]);
};
const names = (text: string) => reagentPieces(text).map((p) => p.name);

describe('1458: the Stoichiometry Table and the result of a step', () => {
  it('an arrow\'s Results line is text beside the conditions, not reagents', async () => {
    expect(await rowsOf(['NaBH4, MeOH'], ['0 °C, 2 h'], ['85%, 96% ee', { results: true }])).toEqual([
      ['Reagent', 'NaBH4'], ['Reagent', 'MeOH'], ['Conditions', '0 °C, 2 h, 85%, 96% ee'],
    ]);
    // (on lines of its own, and with words no pattern would know)
    expect(await rowsOf(['quant.\nsingle diastereomer', { results: true }])).toEqual([['Conditions', 'quant., single diastereomer']]);
    expect(await rowsOf(['', { results: true }])).toEqual([]);
  });
  it('a yield, ee or dr typed with the reagents is no reagent either, and a solution in % still is one', async () => {
    for (const t of ['85%', '85% yield', '>99% ee', '96 % ee', 'yield: 85%', '10:1 dr', 'dr >20:1', '98:2 er', '5:1 E/Z', '85% (96% ee)', '90% conversion', 'NMR yield 85%', 'GC yield: 85%', '68% over 2 steps', '68% yield over two steps', 'E:Z 10:1', '10:1 E:Z']) {
      expect(await rowsOf([`NaH, ${t}`]), t).toEqual([['Reagent', 'NaH'], ['Conditions', t]]);
    }
    for (const t of ['10% HCl', '5% Pd/C', '30% H2O2', 'THF:H2O']) expect(await rowsOf([t]), t).toEqual([['Reagent', t]]);
  });
});

describe('1458: a comma with no space after a formula', () => {
  it('parts the reagents: NaBH4,0 °C is a hydride and a temperature', async () => {
    expect(await rowsOf(['NaBH4,0 °C'])).toEqual([['Reagent', 'NaBH4'], ['Conditions', '0 °C']]);
    expect(names('K2CO3,18-crown-6')).toEqual(['K2CO3', '18-crown-6']);
    expect(names('18-crown-6,0 °C')).toEqual(['18-crown-6', '0 °C']);
    expect(names('Et2O,n-BuLi')).toEqual(['Et2O', 'n-BuLi']);
    expect(names('H2O,t-BuOH')).toEqual(['H2O', 't-BuOH']);
    expect(names('Pd(PPh3)4,1,4-dioxane')).toEqual(['Pd(PPh3)4', '1,4-dioxane']);
    // (no source needed: reagent text as typed, split at its commas; not a SMILES)
    expect(names('Boc2O,N,N-diisopropylethylamine')).toEqual(['Boc2O', 'N,N-diisopropylethylamine']);
    expect(names('NaBH4,2,6-lutidine')).toEqual(['NaBH4', '2,6-lutidine']);
  });
  it('and a comma between locants still joins them', () => {
    for (const t of ['2,6-lutidine', '1,2,3-trichlorobenzene', 'hexane-1,6-diol', 'N,N-dimethylformamide', "N,N'-dicyclohexylcarbodiimide", "2',6'-dimethoxyacetophenone", 'trans-N,N-dimethylcyclohexylamine', '0,5 h', '-0,5 °C']) expect(names(t), t).toEqual([t]);
    // (an adduct's dot, a sign in brackets or a comparison before the locant or the decimal comma)
    for (const t of ['BH3·N,N-diethylaniline', 'BH3.N,N-diethylaniline', 'BH3·1,4-oxathiane', '(±)2,3-butanediol', '(−)2,3-butanediol', '>0,5 h']) expect(names(t), t).toEqual([t]);
    // (a crown ether's last number is its own; a decimal point is no adduct's dot)
    expect(names('18-crown-6,2,6-lutidine')).toEqual(['18-crown-6', '2,6-lutidine']);
    expect(names('a)2,6-lutidine')).toEqual(['2,6-lutidine']);
    expect(names('THF/1,4-dioxane')).toEqual(['THF/1,4-dioxane']);
  });
});

describe('1458: a phase label in reagent text', () => {
  it('HCl (g) in dioxane is one reagent, read as HCl', async () => {
    const doc = new Doc();
    const cap = caption(doc, 'HCl (g) in dioxane, 0 °C');
    const rows = await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], analyze);
    expect(rows).toEqual([{ role: 'Reagent', name: 'HCl (g) in dioxane', formula: 'read', mw: 1 }, { role: 'Conditions', name: '0 °C' }]);
    expect(names('NH3 (l) at reflux')).toEqual(['NH3 (l) at reflux']);
    expect(names('CO2 (s) in acetone')).toEqual(['CO2 (s) in acetone']);
    expect((await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap: caption(doc, 'NH3 (l) at reflux'), species: [] }], analyze))[0].formula).toBe('read');
  });
  it('what follows a phase is its own reagent\'s: the next reagent, the amounts and the pressure are kept', async () => {
    const rows = async (text: string) => {
      const doc = new Doc(), cap = caption(doc, text, { x: 140, y: 90 });
      // (as stepMembers gives it: text read whole as one species is a reagent, else it is parted into reagents and conditions)
      const sp = reagentSpecies(doc, cap);
      expect(sp, text).toBeNull();
      return (await stoichRows(doc, [{ role: 'Conditions', atoms: [], cap, species: [] }], analyze)).map((r) => [r.role, r.name, r.equiv, r.formula]);
    };
    expect(await rows('HCl (g) in dioxane (2 equiv, 4 M), MeOH')).toEqual([['Reagent', 'HCl (g) in dioxane', 2, 'read'], ['Reagent', 'MeOH', undefined, 'read']]);
    expect(await rows('NH3 (l) at reflux, NaBH4')).toEqual([['Reagent', 'NH3 (l) at reflux', undefined, 'read'], ['Reagent', 'NaBH4', undefined, 'read']]);
    expect(await rows('HCl (g) in dioxane (2 equiv)')).toEqual([['Reagent', 'HCl (g) in dioxane', 2, 'read']]);
    expect(await rows('EtOH, H2 (g) at 1 atm (1.5 equiv), Pd/C, 5 h')).toEqual([['Reagent', 'EtOH', undefined, 'read'], ['Reagent', 'H2 (g) at 1 atm', 1.5, 'read'], ['Reagent', 'Pd/C', undefined, undefined], ['Conditions', '5 h', undefined, undefined]]);
  });
  it('and Copy Reaction as SMILES counts it too', () => {
    const doc = new Doc();
    doc.edit('a', () => doc.addArrow({ tail: { x: 100, y: 100 }, head: { x: 220, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }));
    const over = (text: string) => reagentSpecies(doc, caption(doc, text, { x: 140, y: 90 }))?.body;
    expect(over('HCl (g) in dioxane')).toBe('HCl');
    expect(over('NH3 (l)')).toBe('NH3');
  });
  it('and step letters still part the steps, the seventh too', () => {
    expect(names('(a) NaH (b) MeI')).toEqual(['NaH', 'MeI']);
    expect(names('(e) LDA (f) MeI (g) TFA')).toEqual(['LDA', 'MeI', 'TFA']);
    expect(names('(a) HCl (g) in ether (b) NaOH')).toEqual(['HCl (g) in ether', 'NaOH']);
    // (an (f) earlier on says nothing of a (g) after another step's letter)
    expect(names('(f) LDA (a) HCl (g) in ether')).toEqual(['LDA', 'HCl (g) in ether']);
    expect(names('(e) LDA, (f) MeI, (g) TFA')).toEqual(['LDA', 'MeI', 'TFA']);
    expect(names('(i) LDA (ii) MeI')).toEqual(['LDA', 'MeI']);
  });
});

describe('1458: chiral axes written as helicity', () => {
  // (Ra is M and Sa is P: IUPAC 2013, P-92.1.2.2.3, for a chirality axis M corresponds to R and P to S)
  afterEach(() => { axialStyle.helicity = false; });
  const labeled = (text: string): Atom => ({ id: 1, x: 0, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto', stereoLabel: { dx: 0, dy: 0, text, fromFile: true } }) as unknown as Atom;
  const rules = (d: string): StereoInfo => ({ atom: () => d, bond: () => d, asFirst: () => true }) as unknown as StereoInfo;
  it('a file\'s label that agrees gets no warning, whichever way either is written', () => {
    for (const helicity of [false, true]) {
      axialStyle.helicity = helicity;
      for (const [text, d] of [['(Ra)', 'Ra'], ['(M)', 'Ra'], ['(Sa)', 'Sa'], ['(P)', 'Sa'], ['(R)', 'R']]) expect(stereoDisagrees('a', labeled(text), rules(d)), `${text} ${d} ${helicity}`).toBeNull();
      // (and one that disagrees still does)
      expect(stereoDisagrees('a', labeled('(Sa)'), rules('Ra'))).toEqual({ file: '(Sa)', rules: helicity ? '(M)' : '(Ra)' });
      expect(stereoDisagrees('a', labeled('(P)'), rules('Ra'))).toEqual({ file: '(P)', rules: helicity ? '(M)' : '(Ra)' });
    }
  });
  it('the preview keeps room for the label it draws, (M), not a wider (Ra)', () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => doc.addAtom(i * 12, i % 2 ? 7 : 0).id);
      for (let i = 0; i < 3; i++) doc.addBond(a[i], a[i + 1]);
      return a;
    });
    doc.stereo = { atom: (x) => (x === ids[1] ? 'Ra' : x === ids[2] ? 'Sa' : null), bond: () => null };
    const asked = (helicity: boolean) => {
      axialStyle.helicity = helicity;
      const texts = new Set<string>();
      const placer = new StereoPlacer(doc, (t, size) => { texts.add(t); return t.length * size * 0.5; });
      placer.preview = true;
      placer.atom(doc.atoms.get(ids[2])!, helicity ? '(P)' : '(Sa)');
      return [...texts].sort();
    };
    expect(asked(true)).toContain('(M)');
    expect(asked(true)).not.toContain('(Ra)');
    expect(asked(false)).toContain('(Ra)');
  });
});

const L = 14.4;
/** A benzene with an F on either of two of its atoms (a variable attachment), as Save as Template keeps it. */
function variableBenzene(on: number[] = [2, 3]): Template {
  const atoms = Array.from({ length: 6 }, (_, i): [number, number, string] => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3), 'C']);
  const angle = (on.reduce((s, i) => s + i, 0) / on.length) * (Math.PI / 3);
  return {
    id: 'own-var', name: 'var', group: 'own', attach: 6, fuse: [0, 1],
    atoms: [...atoms, [1.9 * Math.cos(angle), 1.9 * Math.sin(angle), 'F']],
    bonds: [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]],
    variable: [[6, on, [0, 1, 2, 3, 4, 5]]],
  };
}
/** The ways of fusing a template onto a drawn bond, as the editor lists them. */
function fusions(doc: Doc, t: Template, bondId: number) {
  const b = doc.bonds.get(bondId)!;
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  return fusePlacements(t, p, q).map((pl: Placement) => {
    const pts = templatePoints(t, pl);
    const near = (i: number) => (dist(p, pts[i]) < dist(q, pts[i]) ? p.id : q.id);
    return { pl, existing: new Map([[t.fuse![0], near(t.fuse![0])], [t.fuse![1], near(t.fuse![1])]]) };
  });
}

/** The ways that make a new ring, not those that lay the template back over the drawn one. */
const newRings = (doc: Doc, t: Template, list: ReturnType<typeof fusions>) => {
  const drawn = [...doc.atoms.values()];
  return list.filter((c) => templatePoints(t, c.pl).filter((p) => drawn.some((a) => dist(a, p) < 3)).length === 2);
};

describe('1458: Tab\'s ways of fusing a template with a variable attachment', () => {
  it('an F on either of two neighboring atoms, fused onto the 2,3 bond of pyridine, is two compounds', () => {
    // (counted by hand: the F is at C5 or C6 of the quinoline one way round, at C7 or C8 the other)
    const doc = new Doc();
    doc.edit('t', () => placeTemplate(doc, templateById('pyridine')!, freePlacement({ x: 100, y: 100 }, L)));
    const n = [...doc.atoms.values()].find((a) => a.z === 7)!;
    const beside = (id: number) => doc.adj.get(id)!.map((k) => { const b = doc.bonds.get(k)!; return b.a1 === id ? b.a2 : b.a1; });
    const c2 = beside(n.id)[0], c3 = beside(c2).find((x) => x !== n.id)!;
    const t = variableBenzene();
    const all = newRings(doc, t, fusions(doc, t, doc.bondBetween(c2, c3)!.id));
    const kept = distinctChoices(doc, t, all, true);
    expect(all.length).toBe(2);
    expect(new Set(all.map((c) => moleculeSignature(doc, t, c))).size).toBe(2);
    expect(kept.length).toBe(2);
    // (on benzene, both ways round are one compound)
    const benzene = new Doc();
    benzene.edit('t', () => placeTemplate(benzene, templateById('benzene')!, freePlacement({ x: 100, y: 100 }, L)));
    expect(distinctChoices(benzene, t, newRings(benzene, t, fusions(benzene, t, [...benzene.bonds.keys()][0])), true).length).toBe(1);
  });
  it('a ring fused onto a drawn ring with a variable attachment: the ways that differ by it are kept', () => {
    // (pyridine fused beside a fluorine that is on either of two atoms: the N near it or away from it)
    const doc = new Doc();
    const ids = doc.edit('t', () => placeTemplate(doc, variableBenzene(), freePlacement({ x: 100, y: 100 }, L)));
    const pyridine = templateById('pyridine')!;
    const count = (d: Doc, bond: number) => distinctChoices(d, pyridine, newRings(d, pyridine, fusions(d, pyridine, bond)), true).length;
    const plain = new Doc();
    plain.edit('t', () => placeTemplate(plain, templateById('benzene')!, freePlacement({ x: 100, y: 100 }, L)));
    expect(count(doc, doc.bondBetween(ids[0], ids[1])!.id)).toBeGreaterThan(count(plain, [...plain.bonds.keys()][0]));
  });
  it('a way that lays the attachment over the drawn one adds nothing, and is skipped', () => {
    // (counted by hand: a new ring with its F near the bond or away from it, or a second F on the drawn ring;
    // the fourth way is the drawing itself)
    const t = variableBenzene();
    const drawn = () => { const doc = new Doc(); return { doc, ids: doc.edit('t', () => placeTemplate(doc, t, freePlacement({ x: 100, y: 100 }, L))) }; };
    const { doc, ids } = drawn();
    const ways = distinctChoices(doc, t, fusions(doc, t, doc.bondBetween(ids[0], ids[1])!.id), true);
    expect(ways.length).toBe(3);
    for (const w of ways) {
      const d = drawn().doc;
      d.edit('p', () => placeTemplate(d, t, w.pl));
      for (const a of d.atoms.values()) if (a.z === 9) expect(d.neighbors(a.id).filter((n) => n.multi)).toHaveLength(1);
    }
  });
  it('and the atoms a group may be on count in the drawing compared alone', () => {
    const a = variableBenzene([2, 3]), b: Template = { ...a, variable: [[6, [1, 2, 3, 4], [0, 1, 2, 3, 4, 5]]] };
    const pl = freePlacement({ x: 0, y: 0 }, L);
    expect(drawnSignature(a, pl)).not.toBe(drawnSignature(b, pl));
    expect(drawnSignature(a, pl)).toBe(drawnSignature(variableBenzene([3, 2]), pl));
  });
});

describe('1458: Save as Template and labels from a ChemDraw file', () => {
  const again = (doc: Doc, mirror = false) => {
    const t = parseOwnTemplates(JSON.parse(JSON.stringify([templateFromAtoms(doc, doc.atoms.keys(), 'x', 'own-x')])))[0];
    const out = new Doc();
    out.edit('p', () => placeTemplate(out, t, { ...freePlacement({ x: 100, y: 100 }, L), mirror }));
    return { t, out };
  };
  it('keeps which character of a label a bond meets, at either end of the bond', () => {
    for (const end of ['beginAttach', 'endAttach'] as const) for (const mirror of [false, true]) {
      const doc = new Doc();
      doc.edit('d', () => {
        const a = doc.addAtom(0, 0, 7, { label: 'NH2CH2CH2', fileLabel: true }), b = doc.addAtom(L, 0, 8);
        doc.addBond(...(end === 'beginAttach' ? [a.id, b.id] : [b.id, a.id]) as [number, number], 1, 'solid', { [end]: 6 });
      });
      const { out } = again(doc, mirror);
      const b = [...out.bonds.values()][0];
      expect([b.beginAttach, b.endAttach]).toEqual(end === 'beginAttach' ? [6, undefined] : [undefined, 6]);
      expect(out.atoms.get(end === 'beginAttach' ? b.a1 : b.a2)!.label).toBe('NH2CH2CH2');
    }
  });
  it('keeps a bare N\'s hydrogens: methylamine is still CH5N', async () => {
    // (methylamine, CH3NH2, whose SMILES is CN; an N with no hydrogens would be C[N]: hand-worked, Daylight's rule for atoms outside brackets)
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(0, 0), n = doc.addAtom(L, 0, 7, { label: 'N', fileLabel: true, hByRule: true });
      doc.addBond(c.id, n.id);
    });
    const smiles = (d: Doc) => { const m = RDKit.get_mol(writeMolFile(d).text); try { return m.get_smiles() as string; } finally { m.delete(); } };
    expect(smiles(doc)).toBe('CN');
    const { out } = again(doc);
    expect(smiles(out)).toBe('CN');
    const n = [...out.atoms.values()].find((a) => a.z === 7)!;
    expect([n.label, n.fileLabel, n.hByRule]).toEqual(['N', true, true]);
    // (a file's label with its count written keeps none of the rule)
    doc.edit('d', () => doc.updateAtom([...doc.atoms.values()].find((a) => a.z === 7)!.id, { hByRule: undefined }));
    expect([...again(doc).out.atoms.values()].find((a) => a.z === 7)).toMatchObject({ label: 'N', fileLabel: true });
    expect([...again(doc).out.atoms.values()].find((a) => a.z === 7)!.hByRule).toBeUndefined();
  });
  it('a settings file edited by hand: places a label doesn\'t have, or a bond, are left out', () => {
    const base = { id: 'own-x', name: 'x', atoms: [[0, 0, 'N', 0, 'NH2', { file: 'odd' }], [1, 0, 'C']], bonds: [[0, 1, 1]], attach: 0 };
    for (const joins of ['x', [[5, 1, 0]], [[0, 9, 0]], [[0, 0, 1]], [[0, -1, 0]], [[0, 1.5, 0]], [null], [{}]]) expect(parseOwnTemplates([{ ...base, joins }])[0]).not.toHaveProperty('joins');
    const t = parseOwnTemplates([{ ...base, joins: [[0, 1, 0]] }])[0];
    expect((t as { joins?: unknown }).joins).toEqual([[0, 1, 0]]);
    const out = new Doc();
    out.edit('p', () => placeTemplate(out, t, freePlacement({ x: 0, y: 0 }, L)));
    expect([...out.atoms.values()][0].fileLabel).toBeUndefined();
  });
});
