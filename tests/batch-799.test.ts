// @vitest-environment jsdom
import { labelGraph } from '../src/chem/labels';
import { addNicknames, isElementList, labelGraphWithMass, removeNickname } from '../src/chem/labels';
import { kindOf } from '../src/morph/kind';
import { cleanUpWays } from '../src/chem/cleanup';
import { axialTags } from '../src/chem/axial';
import { addExplicitHydrogens } from '../src/chem/hydrogens';
// Coordinators batch #799 (structure chemistry, 2 of 5). Drawings are built here in code, with
// textbook structures (chlorobenzene and bromobenzene as the element list [Cl, Br] on benzene).
// Molfile alias lines follow BIOVIA CTfile Formats (2020): "A  nnn" and the alias text on the next line.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { expandWithMolblock } from '../src/chem/expand';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { genericNamesOf } from '../src/chem/markush';
import { genericAtoms } from '../src/si/chem';

const L = 30;
/** Benzene with one carbon carrying `label` (an element list or an R group). */
function benzeneWith(label: string): Doc {
  const d = new Doc();
  d.bulk(() => {
    const ring = Array.from({ length: 6 }, (_, i) => d.addAtom(L * Math.cos(i * Math.PI / 3), L * Math.sin(i * Math.PI / 3)).id);
    ring.forEach((id, i) => d.addBond(id, ring[(i + 1) % 6], i % 2 ? 1 : 2));
    const x = d.addAtom(2 * L, 0);
    d.updateAtom(x.id, { label });
    d.addBond(ring[0], x.id);
  });
  return d;
}

describe('generic structures: no masses for element lists and R groups (#642)', () => {
  it('the command line gives no masses for a structure with an element list or an R group', async () => {
    const { structures } = await import('../src/cli/ops');
    // (also a label the engine can't weigh, Alk, which genericNamesOf doesn't name)
    for (const label of ['[Cl, Br]', 'R1', 'Alk']) {
      const [s] = await structures(benzeneWith(label));
      expect(s.mw, label).toBeNull();
      expect(s.exactMass, label).toBeNull();
      expect(s.note, label).toMatch(/no molecular weight or exact mass/);
      // (and the note names what could be anything, an element list as more than one element)
      if (label === '[Cl, Br]') expect(s.note, label).toMatch(/^\[Cl, Br\] could be more than one element\./);
      if (label === 'R1') expect(s.note, label).toMatch(/^R1 could be anything\./);
      // (its SMILES, with * where the group is, is still given)
      if (label !== 'Alk') expect(s.smiles, label).toContain('*');
    }
  }, 30000);
  it('names [Cl,Br] and [Cl, Br] once', () => {
    const d = benzeneWith('[Cl,Br]');
    const e = benzeneWith('[Cl, Br]');
    d.bulk(() => { for (const a of e.atoms.values()) d.addAtom(a.x + 200, a.y, a.z).id; });
    const ids = new Set(d.atoms.keys());
    const second = [...d.atoms.values()].find((a) => a.x === 2 * L + 200)!;
    d.bulk(() => d.updateAtom(second.id, { label: '[Cl, Br]' }));
    expect(genericNamesOf(d, ids)).toEqual(['[Cl, Br]']);
  });
  it('SI checks name an element list by its own text, not as R', () => {
    const d = benzeneWith('[Cl, Br]');
    const ex = toMolfile(d, new Set(d.atoms.keys()), '', { files: true });
    expect(genericAtoms(ex.molblock)).toEqual(['[Cl, Br]']);
  });
  it('names a list once in SI checks and on the command line however it is spaced or ordered', () => {
    const d = benzeneWith('[Cl,Br]');
    d.bulk(() => {
      const a = d.addAtom(-L, 0).id;
      d.addBond([...d.atoms.keys()][3], a);
      d.updateAtom(a, { label: '[ Br, Cl ]' });
    });
    expect(isElementList('[ Br, Cl ]')).toBe(true);
    expect(genericNamesOf(d, new Set(d.atoms.keys()))).toEqual(['[Cl, Br]']);
    const ex = toMolfile(d, new Set(d.atoms.keys()), '', { files: true });
    expect(genericAtoms(ex.molblock)).toEqual(['[Cl, Br]']);
  });
});

describe('Stoichiometry Table yield with a 0 or text weight (#674)', () => {
  it('stays blank instead of #DIV/0! or #VALUE!', async () => {
    const { stoichiometryBook, yieldRows } = await import('../src/chem/stoichiometry');
    // (made-up round weights: only the sheet's arithmetic is checked here)
    const rows = [{ role: 'Starting material', name: 'A', generic: true }, { role: 'Product', name: 'B', generic: true }] as const;
    const wb = stoichiometryBook(rows, 2);
    const sh = wb.sheet;
    const { isolated, yield: y } = yieldRows(rows.length);
    wb.edit('Isolated Mass', () => { sh.setInput(isolated, 3, '50'); sh.setInput(2, 4, '1'); });
    for (const mw of ['0', 'n/a']) {
      wb.edit('Molecular Weight', () => { sh.setInput(2, 3, mw); });
      expect(sh.value(y, 3), mw).toBe('');
    }
    wb.edit('Molecular Weight', () => { sh.setInput(2, 3, '100'); });
    expect(Number(sh.value(y, 3))).toBeCloseTo(25);
  });
  it('leaves the volume blank for a density of 0 or text, not #DIV/0! or #VALUE!', async () => {
    const { stoichiometryBook } = await import('../src/chem/stoichiometry');
    const rows = [{ role: 'Starting material', name: 'A', generic: true }, { role: 'Product', name: 'B', generic: true }] as const;
    const wb = stoichiometryBook(rows, 2);
    const sh = wb.sheet;
    wb.edit('Molecular Weight', () => { sh.setInput(1, 3, '100'); });
    for (const density of ['0', 'n/a']) {
      wb.edit('Density', () => { sh.setInput(1, 8, density); });
      expect(sh.value(1, 10), density).toBe('');
    }
  });
  it('the Reagent sheet template\'s yield stays blank for a text mass', async () => {
    const { SHEET_TEMPLATES } = await import('../src/sheet/templates');
    const wb = SHEET_TEMPLATES.find((t) => t.id === 'reagent-sheet')!.make();
    const y = wb.sheets[1];
    wb.edit('Isolated Mass', () => { y.setInput(5, 1, 'n/a'); y.setInput(4, 1, '10'); });
    expect(y.value(6, 1)).toBe('');
    wb.edit('Isolated Mass', () => { y.setInput(5, 1, '5'); });
    expect(Number(y.value(6, 1))).toBeCloseTo(50);
  });
});

describe('a typed Ar is the generic aryl group, not argon (#674)', () => {
  it('typed on an atom, and as Text to Atom', async () => {
    const { Editor } = await import('../src/editor/editor');
    const { Renderer } = await import('../src/render/renderer');
    const d = new Doc();
    let id = 0;
    d.bulk(() => { const a = d.addAtom(0, 0); id = d.addAtom(L, 0).id; d.addBond(a.id, id); });
    const canvas = document.createElement('canvas');
    canvas.getContext = () => null;
    const ed = new Editor(d, new Renderer(canvas, canvas), document.createElement('div'));
    ed.paused = true;
    d.edit('Label', () => ed.applyLabel(id, 'Ar'));
    expect(d.atoms.get(id)).toMatchObject({ label: 'Ar', z: 6 });
    // (argon still from the periodic table, which asks for the element)
    d.edit('Element', () => ed.applyLabel(id, 'Ar', true));
    expect(d.atoms.get(id)).toMatchObject({ label: null, z: 18 });
  });
});

describe('a lone generic Ar in a molfile (#674)', () => {
  it('is written as a generic atom, not argon', () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6); d.updateAtom(a.id, { label: 'Ar' }); });
    const ex = toMolfile(d, new Set(d.atoms.keys()));
    expect(ex.molblock).not.toMatch(/ Ar  /);
    expect(ex.generic.length).toBe(1);
  });
});

// Label reading (from #683). Atomic numbers: C 6, N 7, O 8, Si 14, P 15, S 16, Rh 45.
describe('#799 labels read as chemists write them', () => {
  const zs = (l: string) => labelGraph(l)!.atoms.map((a) => a.z);
  it('keeps names that only look like formulas whole (SEM, COD), not as S, E, M letters', () => {
    expect(zs('OSEM')).toContain(14);
    expect(zs('Rh(COD)Cl').filter((z) => z === 6).length).toBe(8);
  });
  it('reads the N of NiPr2 and the P of PtBu2 inside a label, never nickel or platinum', () => {
    expect(zs('CH2NiPr2')).toEqual([6, 7, 6, 6, 6, 6, 6, 6]);
    expect(zs('CH2PtBu2').slice(0, 2)).toEqual([6, 15]);
  });
  it('reads MeSO2 and MeSO2NH on the left as a sulfonyl, S(=O)2, not an O–O chain', () => {
    const g = labelGraph('MeSO2')!;
    expect(g.atoms[0].z).toBe(16);
    expect(g.bonds.filter((b) => b.order === 2).length).toBe(2);
    expect(g.bonds.some((b) => g.atoms[b.a].z === 8 && g.atoms[b.b].z === 8)).toBe(false);
    const h = labelGraph('MeSO2NH')!;
    expect(h.atoms[0].z).toBe(7);
    expect(h.bonds.some((b) => h.atoms[b.a].z === 8 && h.atoms[b.b].z === 8)).toBe(false);
  });
  it('joins HSCH2 and H2PCH2 by their C, as HOCH2 is', () => {
    expect(zs('HSCH2')).toEqual([6, 16]);
    expect(zs('H2PCH2')).toEqual([6, 15]);
    expect(zs('HOCH2')[0]).toBe(6);
  });
  it('reads MeS(O)2 as MeSO2, and joins HSiCH2 by its C (review)', () => {
    const g = labelGraph('MeS(O)2')!;
    expect(g.atoms[0].z).toBe(16);
    expect(g.bonds.some((b) => g.atoms[b.a].z === 8 && g.atoms[b.b].z === 8)).toBe(false);
    expect(zs('HSiCH2')).toEqual([6, 14]);
  });
  it('keeps PtBu2 and NiPr2 after a halogen or a group as platinum and nickel (ClPtBu2, ClNiPr2, Me3PtBu)', () => {
    expect(zs('ClPtBu2')).toContain(78);
    expect(zs('ClNiPr2')).toContain(28);
    expect(zs('Me3PtBu')).toContain(78);
  });
  it('still reads formulas written with three or four letters (NCO, COOH) as formulas, and a five-letter name whole', () => {
    expect(zs('H2NCO')).toEqual([6, 8, 7]);
    expect(zs('CH2COOH')).toEqual([6, 6, 8, 8]);
    // (a user's nickname spelled in element letters, here for diphenylphosphino)
    addNicknames({ BYPHOS: '*P(c1ccccc1)c1ccccc1' });
    try { expect(zs('Pd(BYPHOS)Cl2')).toContain(15); expect(zs('Pd(BYPHOS)Cl2')).not.toContain(39); } finally { removeNickname('BYPHOS'); }
  });
  it('still reads HCO as a formyl joined by its C, and MeCO2 and MeSO3 by their O', () => {
    expect(zs('HCO')[0]).toBe(6);
    expect(zs('MeCO2')[0]).toBe(8);
    expect(zs('MeSO3')[0]).toBe(8);
  });
});

// (#738 was already right: Doc.valenceSum counts a radical's electrons, so implicitHydrogens
// needs no fourth argument there. This keeps it so.)
describe('#799 Explicit Hydrogens on a radical (#738)', () => {
  it('gives the ethyl radical CH3–CH2•, five hydrogens in all, not six', () => {
    // (ethyl radical, C2H5•: IUPAC Gold Book, "radical")
    const d = new Doc();
    let n = 0;
    d.bulk(() => {
      const c1 = d.addAtom(0, 0).id, c2 = d.addAtom(30, 0, 6, { radical: 'doublet' }).id;
      d.addBond(c1, c2, 1);
      n = addExplicitHydrogens(d, [c1, c2]);
    });
    expect(n).toBe(5);
  });
});

// L-alanine is (S)-2-aminopropanoic acid, isomeric SMILES C[C@@H](C(=O)O)N (PubChem CID 5950).
describe('#799 Expand Label keeps a nickname\'s stereochemistry (#737)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RD: any;
  beforeAll(async () => { RD = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
  const canon = (mb: string) => { const m = RD.get_mol(mb); const s = m.get_smiles(); m.delete(); return s; };
  for (const crowded of [false, true]) {
    it(`draws CH3–X, X = *[C@@H](C(=O)O)N, as L-alanine${crowded ? ' when the group is placed mirrored' : ''}`, () => {
      const m = RD.get_mol('*[C@@H](C(=O)O)N');
      m.set_new_coords();
      const mb = m.get_molblock();
      m.delete();
      const d = new Doc();
      d.bulk(() => {
        const me = d.addAtom(0, 0).id, x = d.addAtom(L, 0, 6, { label: 'Xaa' }).id;
        d.addBond(me, x, 1);
        // (atoms crowding one side make the other placement, the mirrored one, the roomier)
        if (crowded) for (const [dx, dy] of [[1.5, 0.9], [2.2, 0.6], [1.6, -0.9], [2.3, -0.5]]) d.addAtom(L * dx, L * dy, 8);
        expandWithMolblock(d, x, mb);
      });
      const keep = [...d.atoms.values()].filter((a) => !(crowded && a.z === 8 && d.degree(a.id) === 0)).map((a) => a.id);
      expect(canon(toMolfile(d, keep).molblock)).toBe(canon('C[C@@H](C(=O)O)N'));
    });
  }
});

describe('#799 a mass number before a label goes on the first element written (from #902)', () => {
  it('puts ¹⁸O on the nitro group\'s two O in 18O2NCH2CH2O, not on the O the label joins by', () => {
    // O2N–CH2–CH2–O–: the 18 is written before O2, the nitro group's oxygens
    const g = labelGraphWithMass('O2NCH2CH2O', 18)!;
    const o18 = g.atoms.map((a, i) => (a.iso === 18 ? i : -1)).filter((i) => i >= 0);
    expect(o18.length).toBe(2);
    for (const i of o18) expect(g.bonds.some((b) => (b.a === i || b.b === i) && g.atoms[b.a + b.b - i].z === 7)).toBe(true);
    expect(g.atoms[0].iso ?? 0).toBe(0);
    // (Map Atoms tells it from the label with the ¹⁸O where it joins)
    expect(kindOf({ z: 8, label: '18O2NCH2CH2O', isotope: 0 }).key).not.toBe(kindOf({ z: 8, label: 'O2NCH2CH2O', isotope: 18 }).key);
  });
  it('puts ¹³C on one carbon of 13CH3CH2O, and on both of 13C2H5O', () => {
    expect(labelGraphWithMass('CH3CH2O', 13)!.atoms.filter((a) => a.iso === 13).length).toBe(1);
    expect(labelGraphWithMass('C2H5O', 13)!.atoms.filter((a) => a.iso === 13).length).toBe(2);
  });
});

// (from #911: not reproduced. A 2,2'-disubstituted biphenyl with its axis shown by a wedge, on the
// Me or on a ring bond, drawn untidily, keeps its Ra/Sa through Clean Up Structure. This keeps it so.)
/** 2-methoxy-2'-methylbiphenyl, its Me (or a ring bond) wedged, each atom moved at random by up to `jitter`. */
function biaryl(scale: number, jitter: number, ringWedge: boolean, seed: number): { d: Doc; ids: number[] } {
  let r = seed;
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647 - 0.5; };
  const d = new Doc();
  const ids: number[] = [];
  d.bulk(() => {
    const P: [number, number, number][] = [];
    const ring = (cx: number, cy: number, start: number) => { for (let k = 0; k < 6; k++) P.push([6, cx + Math.cos(start + (k * Math.PI) / 3), cy + Math.sin(start + (k * Math.PI) / 3)]); };
    ring(0, 0, 0);
    ring(3, 0, Math.PI);
    P.push([8, 1.5, 1.9], [6, 1.2, 2.8], [6, 2.5, 1.9]);
    P.forEach(([z, x, y]) => ids.push(d.addAtom(x * scale + rnd() * jitter, -y * scale + rnd() * jitter, z).id));
    const B: [number, number, number, number][] = [];
    for (let k = 0; k < 6; k++) B.push([1 + k, 1 + ((k + 1) % 6), k % 2 ? 1 : 2, 0]);
    for (let k = 0; k < 6; k++) B.push([7 + k, 7 + ((k + 1) % 6), k % 2 ? 1 : 2, ringWedge && k === 1 ? 1 : 0]);
    B.push([1, 7, 1, 0], [2, 13, 1, 0], [13, 14, 1, 0], [8, 15, 1, ringWedge ? 0 : 1]);
    for (const [a, b, o, st] of B) d.addBond(ids[a - 1], ids[b - 1], o, st ? 'wedge' : 'solid');
  });
  return { d, ids };
}

describe('#799 Clean Up Structure keeps a biaryl\'s axis (#911)', () => {
  it('gives the same Ra/Sa after every way it offers', () => {
    for (const ringWedge of [false, true]) for (let seed = 1; seed < 8; seed++) {
      const { d, ids } = biaryl(30, 25, ringWedge, seed);
      const before = axialTags(toMolfile(d, ids).molblock).bonds.map((b) => b[2]);
      expect(before.length).toBe(1);
      for (const w of cleanUpWays(d, new Set(ids))) {
        const e = biaryl(30, 25, ringWedge, seed);
        e.d.bulk(() => { for (const [id, p] of w.moves) e.d.updateAtom(id, { x: p.x, y: p.y }); for (const [id, ds] of w.displays) e.d.updateBond(id, { display: ds }); });
        expect(axialTags(toMolfile(e.d, e.ids).molblock).bonds.map((b) => b[2])).toEqual(before);
      }
    }
  });
});

describe('#799 fixes from the outside review of PR #1080', () => {
  it('names no R group in a whole label that is a known reagent: LDA, TEA, NaHMDS, TBAF', () => {
    // (lithium diisopropylamide, triethylamine, sodium bis(trimethylsilyl)amide and
    // tetrabutylammonium fluoride, as J. Org. Chem.'s "Standard Abbreviations and Acronyms" lists
    // them: their letters L, A, E and M are not generic atoms there)
    for (const label of ['LDA', 'TEA', 'NaHMDS', 'TBAF']) {
      const d = new Doc();
      d.bulk(() => { d.updateAtom(d.addAtom(0, 0).id, { label }); });
      expect(genericNamesOf(d, d.atoms.keys()), label).toEqual([]);
    }
    // (an R group written in a label is still one: OR1)
    expect(genericNamesOf(benzeneWith('OR1'), benzeneWith('OR1').atoms.keys())).toEqual(['R1']);
    // (bonded to a ring, the label is read letter by letter, not as the reagent: still named)
    const bonded = benzeneWith('TEA');
    expect(genericNamesOf(bonded, bonded.atoms.keys())).not.toEqual([]);
  });
  it('the command line gives a generic structure\'s charge, and no SMILES or one unit\'s charge when a numbered group is left undrawn', async () => {
    const { structures } = await import('../src/cli/ops');
    const { bracketsAround } = await import('../src/objects');
    const { REPEAT_ATOM_CAP } = await import('../src/chem/polymer');
    // R-N+(CH3)3, a quaternary ammonium ion with an R group: charge +1 (IUPAC Gold Book,
    // "quaternary ammonium compounds", R4N+)
    const q = new Doc();
    q.bulk(() => {
      const n = q.addAtom(0, 0);
      q.updateAtom(n.id, { z: 7, charge: 1 });
      for (const [x, y] of [[L, 0], [0, L], [0, -L]]) q.addBond(n.id, q.addAtom(x, y).id);
      const r = q.addAtom(-L, 0);
      q.updateAtom(r.id, { label: 'R' });
      q.addBond(n.id, r.id);
    });
    const [s] = await structures(q);
    expect(s.mw).toBeNull();
    expect(s.charge).toBe(1);
    // R–CH2–[CH2–CH2]big–CH3: the numbered group too big to draw out, so the SMILES would be of one unit
    const p = new Doc();
    p.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => p.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) p.addBond(a[i].id, a[i + 1].id, 1);
      p.updateAtom(a[0].id, { label: 'R' });
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      p.addShape(l);
      p.addShape({ ...r, repeat: String(REPEAT_ATOM_CAP) });
    });
    const [g] = await structures(p);
    expect(g.mw).toBeNull();
    expect(g.smiles).toBeNull();
    // with a charged atom in the undrawn unit, the charge is counted unit by unit, as the formula is
    const c = new Doc();
    c.edit('d', () => {
      const a = [0, 1, 2, 3].map((i) => c.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 3; i++) c.addBond(a[i].id, a[i + 1].id, 1);
      c.updateAtom(a[0].id, { label: 'R' });
      c.updateAtom(a[1].id, { z: 7, charge: 1 });
      const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
      c.addShape(l);
      c.addShape({ ...r, repeat: String(REPEAT_ATOM_CAP) });
    });
    const [h] = await structures(c);
    expect(h.smiles).toBeNull();
    expect(h.mw).toBeNull();
    // (its charge is counted unit by unit too, one N+ in each unit: never the one unit's +1)
    expect(h.charge).toBe(Number(REPEAT_ATOM_CAP));
  });
  it('SI checks read an atom alias only after the counts line, never a title that reads "A  1"', () => {
    // a * atom with no alias in a molfile whose title line is "A  1": the next header line is no alias
    const mb = ['A  1', '  Example Program', '', '  1  0  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 *   0  0  0  0  0  0  0  0  0  0  0  0', 'M  END'].join('\n');
    expect(genericAtoms(mb)).toEqual(['R']);
    // an alias's own text is never read as a property line, even one that reads "M  RGP" or "A  2"
    const two = ['', '  Example Program', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 *   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 R#  0  0  0  0  0  0  0  0  0  0  0  0', '  1  2  1  0',
      'M  RGP  1   2   1', 'A    1', 'M  RGP  1   2   9', 'M  END'].join('\n');
    expect(genericAtoms(two)).toEqual(['M  RGP  1   2   9', 'R1']);
  });
  it('reads COD after a carbon as C, O and D (a deuterated aldehyde, CH2COD), and as the diene in a metal complex', async () => {
    // (CH2C(=O)D: acetaldehyde-1-d's CDO group; 1,5-cyclooctadiene is C8H12, eight C)
    const { labelGraph: lg } = await import('../src/chem/labels');
    const carbons = (t: string) => lg(t)!.atoms.filter((a) => a.z === 6).length;
    expect(carbons('CH2COD')).toBe(2);
    expect(carbons('Rh(COD)Cl')).toBe(8);
    expect(carbons('NiCOD')).toBe(8);
    // (the diene wherever a metal complex writes it: after another ligand, a halide or a count, or
    // before the metal; reviewers' cases)
    for (const t of ['RhCl(COD)', 'PdCl2(COD)', 'PtCl2(COD)', 'Ir(H)(COD)', '(COD)PtCl2', 'NiBr2COD']) expect(carbons(t), t).toBeGreaterThanOrEqual(8);
  });
  it('joins HPCH3 by its P: the C, with three H, has no room for the bond', async () => {
    const { labelGraph: lg } = await import('../src/chem/labels');
    expect(lg('HPCH3')!.atoms[0].z).toBe(15);
    expect(lg('HSCH3')!.atoms[0].z).toBe(16);
    // (H2PCH2, HSCH2, HSiCH2 and HSeCH2 still join by their C, which has room)
    for (const t of ['H2PCH2', 'HSCH2', 'HSiCH2', 'HSeCH2']) expect(lg(t)!.atoms[0].z, t).toBe(6);
  });
  it('Expand Label reads charges after the counts line only, never a title that reads "M  CHG"', () => {
    // a hydroxy group (*–O) whose molfile title happens to read as a charge on its O
    const mb = ['M  CHG  1   2   1', '  Example Program', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 *   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0', '  1  2  1  0', 'M  END'].join('\n');
    const d = new Doc();
    let made: number[] = [];
    d.bulk(() => {
      const c = d.addAtom(0, 0).id, x = d.addAtom(L, 0, 6, { label: 'OH' }).id;
      d.addBond(c, x, 1);
      made = expandWithMolblock(d, x, mb);
    });
    const o = made.map((id) => d.atoms.get(id)).find((a) => a?.z === 8);
    expect(o).toBeDefined();
    expect(o!.charge).toBe(0);
  });
  it('reads a very long label in linear time', async () => {
    const { tokenize } = await import('../src/chem/labels');
    const label = 'CH2'.repeat(30000);
    const t0 = performance.now();
    const toks = tokenize(label);
    expect(toks.length).toBe(60000);
    // (a rescan of the tokens so far for each one took many seconds here)
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
