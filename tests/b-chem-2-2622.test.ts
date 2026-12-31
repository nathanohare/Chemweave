// @vitest-environment jsdom
//
// Small faults in labels, orbitals, repeat brackets, salts and Find Structure in Files (coordinators #2622, #2134 and #2638). Each failed
// before its fix. No chemistry value is taken from the code under test: a structure is compared with the same compound written another
// way, and where a value stands on its own its source is in a comment.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Atom, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { readSpecies } from '../src/chem/species';
import { toMolfile } from '../src/chem/molfile';
import { labelSmiles } from '../src/chem/expand';
import { groupFormula } from '../src/chem/group-formula';
import { atomLabelGraph, labelGraph } from '../src/chem/labels';
import { selectedGroup } from '../src/chem/group-smiles';
import { chargeDigitAt, raisedCharge } from '../src/chem/typed-charge';
import { bracketCharge } from '../src/text/charge-digits';
import { buildVariant, combinations, genericSites, splitChoices, validPick, variantMolfile, type GenericPick } from '../src/chem/markush';
import { differentIsomers, leftOutStereo } from '../src/chem/left-out-stereo';
import { rowStructure } from '../src/chem/rgroup';
import { belongsOver, putOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { redrawPi } from '../src/chem/pi-orbitals';
import { bracketedCopy, followBrackets } from '../src/chem/bracket-refit';
import { repeatGroups } from '../src/chem/polymer';
import { emptyIndex, indexText, parseIndex, searchFiles, type SearchDeps } from '../src/library/file-index';
import { attachmentStart, groupOnly, type DrawnGroup } from '../src/chem/rgroup-draw';
import { structureDoc } from '../src/sheet/structure-doc';
import { ACS_1996 } from '../src/style';
import { addPi, build, piParts, polyene, shapesOf, sixRing, turn } from './orbital-kit';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const mockCtx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: String(s).length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
beforeAll(() => { HTMLCanvasElement.prototype.getContext = (() => mockCtx) as never; });

function editorOf(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  return new Editor(doc, new Renderer(scene, overlay), host);
}
/** A label, alone or with a chlorine bonded to it. */
function labeled(label: string, bonded = false, more: Partial<Atom> = {}): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => { const a = doc.addAtom(100, 100, 6, { label, ...more }); if (bonded) doc.addBond(a.id, doc.addAtom(130, 100, 17).id); return a.id; });
  return { doc, id };
}

describe('a complex ion’s label', () => {
  it('with 2+ or 3+ after its brackets is read as with the charge raised', () => {
    // [Co(NH3)4Cl]2+ and the like are single ions; hexaamminecobalt(III) is [Co(NH3)6]3+, tetraamminecopper(II) [Cu(NH3)4]2+ (Housecroft and
    // Sharpe, Inorganic Chemistry, 5th ed., 2018, chapter 21)
    for (const [flat, raised] of [['[Co(NH3)5Cl]2+', '[Co(NH3)5Cl]²⁺'], ['[Co(NH3)4Cl]2+', '[Co(NH3)4Cl]²⁺'], ['[Cu(NH3)4]2+', '[Cu(NH3)4]²⁺'], ['[Cr(H2O)5Cl]2+', '[Cr(H2O)5Cl]²⁺']]) {
      const { doc, id } = labeled(flat, true);
      expect(atomWarnings(doc, doc.atoms.get(id)!).join(' '), flat).not.toContain("can't be read");
      expect(labelGraph(flat, 0), flat).toEqual(labelGraph(raised, 0));
    }
    // (its charge is the 3+ written, not a 1+ and three waters)
    expect(labelGraph('[Co(NH3)5(H2O)]3+', 0)!.atoms.filter((a) => a.charge).map((a) => [a.z, a.charge])).toEqual([[27, 3]]);
  });
  it('of several metals stays unread', () => {
    // (how the metals of a dimer or a cluster are joined isn't in its formula)
    // no source needed: none of these is given a structure
    for (const t of ['[Rh2(OAc)4]2+', '[Mo6Cl14]2-', '[Fe2(CO)8]2-', '[Pt2Cl6]2-', '[Fe4S4]2+', '[V4O12]4-']) expect(labelGraph(t, 1), t).toBeNull();
  });
  it('has the digit typed before its plus raised, and a dimer’s count left', () => {
    expect(bracketCharge('[Co(NH3)4Cl]2+', 13)).toBe(1);
    expect(bracketCharge('[Co(en)2Cl]2+', 12)).toBe(1);
    expect(bracketCharge('[Co(NH3)3(H2O)2Cl]2+', 19)).toBe(1);
    expect(bracketCharge('[Rh(cod)Cl]2+', 12)).toBe(0);
    // (two digits: a count and a charge, of the dimer)
    expect(bracketCharge('[Co(NH3)4(OH)]24+', 16)).toBe(0);
    expect(bracketCharge('[Rh(cod)Cl]2-', 12)).toBe(0);
  });
  it('is not read in an oxidation state its metal isn’t known in', () => {
    // aluminum is at most 3+ and zinc 2+ (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapters 7 and 29)
    for (const t of ['Al(OH)62-', 'Zn(OH)62-', 'K2[Al(OH)6]']) expect(readSpecies(t), t).toBeNull();
    for (const [t, q] of [['Al(OH)63-', -3], ['Zn(OH)42-', -2], ['Sn(OH)62-', -2], ['Fe(CN)63-', -3], ['PtCl62-', -2], ['K2[NiF6]', 0]] as const) expect(readSpecies(t)?.charge, t).toBe(q);
  });
  it('keeps the cation written before it when three iodides follow', () => {
    const { doc, id } = labeled('K[Ni(NH3)6]I3');
    // (one K+ and three I−: the complex is 2+)
    expect(countElectrons(doc, id).map((m) => m.charge)).toEqual([2]);
    // (a ferrocenium takes one triiodide, as it does with nothing before it: K+ and I3− leave the complex neutral)
    const fc = labeled('K[FeCp2]I3');
    expect(countElectrons(fc.doc, fc.id).map((m) => m.charge)).toEqual([0]);
  });
});

describe('a contracted metal group', () => {
  it('keeps the hydrogen its SMILES gives a formyl’s or a formimidoyl’s carbon', () => {
    for (const group of ['[Pd]C=O', '[Pd]C=NC']) {
      const { doc, id } = labeled('PdX', true, { group });
      const mol = toMolfile(doc, doc.atoms.keys()).molblock;
      expect(mol, group).not.toContain('M  CHG');
      expect(mol.split('\n').filter((l) => /^ +\d+ +\d+ +9 /.test(l)), group).toEqual([]);
      expect(labelSmiles(doc.atoms.get(id)!, 1), group).not.toContain('-]');
    }
    // (a carbon with no hydrogen left is still carbon monoxide's)
    const oxo = labeled('PdX', true, { group: '[Pd]=C=O' });
    expect(toMolfile(oxo.doc, oxo.doc.atoms.keys()).molblock).toContain('M  CHG');
    // (methyl isocyanide typed on the metal is still one)
    const { doc } = labeled('Pd(CNMe)', true);
    expect(toMolfile(doc, doc.atoms.keys()).molblock).toContain('M  CHG');
  });
});

describe('a salt with both ions in brackets', () => {
  it('is not read when a mass number starts the second one', () => {
    expect(readSpecies('[NH4][2SO4]')).toBeNull();
    expect(readSpecies('[NH4]2[SO4]')?.charge).toBe(0);
    expect(readSpecies('[NH4][Cl]')?.charge).toBe(0);
    for (const t of ['[NBu4][acac]', '(NH4)(acac)', '[NEt4](tBuO)']) expect(readSpecies(t)?.charge, t).toBe(0);
  });
});

describe('a very long label', () => {
  it('has its charge looked for without an error', () => {
    const long = `${'Fe2'.repeat(130000)}O42-`;
    expect(() => { chargeDigitAt(long); raisedCharge(long); }).not.toThrow();
  });
});

describe('a nitrosyl over three metals and more', () => {
  it('gives its electrons to the same metals whatever was drawn first', () => {
    const count = (first: 'no' | 'cl') => {
      const doc = new Doc(), at: number[] = [];
      doc.edit('Draw', () => {
        for (const x of [0, 40, 80, 120]) at.push(doc.addAtom(x, 0, 25).id);
        const no = () => { const n = doc.addAtom(60, 30, 6, { label: 'NO' }).id; for (const m of at) doc.addBond(m, n); };
        const cl = () => { doc.addBond(at[0], doc.addAtom(-20, 0, 17).id); };
        if (first === 'no') { no(); cl(); } else { cl(); no(); }
      });
      return countElectrons(doc, at[0]).map((m) => m.electrons);
    };
    expect(count('no')).toEqual(count('cl'));
  });
});

/** Phenyl, drawn from the attachment point as in the R-Group Table's drawing window. */
function drawnPhenyl(): DrawnGroup {
  const d = structureDoc(attachmentStart(ACS_1996), ACS_1996), L = d.style.bondLength, c1 = [...d.atoms.values()].find((a) => !a.attach)!;
  d.edit('draw', () => {
    const ring = [c1.id];
    for (let i = 1; i < 6; i++) ring.push(d.addAtom(c1.x + L + L * Math.cos(Math.PI + (i * Math.PI) / 3), c1.y + L * Math.sin(Math.PI + (i * Math.PI) / 3)).id);
    ring.forEach((a, i) => d.addBond(a, ring[(i + 1) % 6], i % 2 ? 1 : 2));
  });
  return { drawing: groupOnly(d.contents()) };
}

describe('R groups', () => {
  /** A benzene ring with this label on it, and a second R group on a carbon of its own. */
  const withLabel = (label: string, more: Partial<Atom> = {}) => {
    const { doc, atoms } = sixRing();
    const r = doc.edit('R', () => { const a = doc.addAtom(200, 160, 6, { label, ...more }); doc.addBond(atoms[0], a.id); return a.id; });
    return { doc, atoms, r };
  };
  it('one typed with another in it, R1 = OR2, is filled in by Expand Generic Structure', () => {
    const { doc, atoms, r } = withLabel('R1');
    const r2 = doc.edit('R2', () => { const a = doc.addAtom(200, 260, 6, { label: 'R2' }); doc.addBond(atoms[3], a.id); return a.id; });
    const sites = genericSites(doc, doc.atoms.keys());
    const pick = sites.map((s) => (s.kind === 'rgroup' ? (s.label === 'R1' ? 'OR2' : 'Me') : ''));
    const out = buildVariant(doc, doc.atoms.keys(), sites, pick);
    expect([out.atoms.get(r)!.label, out.atoms.get(r2)!.label]).toEqual(['OMe', 'Me']);
  });
  it('typed with a drawn one in it, R1 = OR2, takes its drawing, and one typed as R2 alone is left', () => {
    const { doc, atoms, r } = withLabel('R1');
    const r2 = doc.edit('R2', () => { const a = doc.addAtom(200, 260, 6, { label: 'R2' }); doc.addBond(atoms[3], a.id); return a.id; });
    const sites = genericSites(doc, doc.atoms.keys()), ring = drawnPhenyl();
    const failed = new Set<string>(), out = buildVariant(doc, doc.atoms.keys(), sites, sites.map((s) => (s.kind !== 'rgroup' ? '' : s.label === 'R1' ? 'OR2' : ring)), failed);
    expect([...failed]).toEqual([]);
    expect([...out.atoms.values()].some((a) => /R\d/.test(a.label ?? ''))).toBe(false);
    // (three rings of six carbons, with the oxygen between two of them)
    expect([...out.atoms.values()].filter((a) => a.z === 6 && !a.label).length).toBe(18);
    const bare = buildVariant(doc, doc.atoms.keys(), sites, sites.map((s) => (s.kind !== 'rgroup' ? '' : s.label === 'R1' ? 'R2' : 'Cl')));
    expect([bare.atoms.get(r)!.label, bare.atoms.get(r2)!.label]).toEqual(['R2', 'Cl']);
  });
  it('set to H on a deuterium, an ion or a radical stays to be seen in the table', () => {
    for (const own of [{ isotope: 2 }, { charge: 1 }, { radical: 'doublet' as const }]) {
      const { doc, r } = withLabel('R1', own);
      expect(rowStructure(doc, doc.atoms.keys(), { R1: 'H' }).atoms.has(r), JSON.stringify(own)).toBe(true);
    }
    const { doc, r } = withLabel('R1');
    expect(rowStructure(doc, doc.atoms.keys(), { R1: 'H' }).atoms.has(r)).toBe(false);
  });
});

describe('Expand Generic Structure', () => {
  it('draws cis and trans on platinum as two compounds, though they have one SMILES', async () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const pt = doc.addAtom(100, 100, 78).id;
      for (const [label, x, y] of [['R1', 0, -15], ['R2', 15, 0], ['Cl', -15, 0], ['NH3', 0, 15]] as const) doc.addBond(pt, doc.addAtom(100 + x, 100 + y, 6, { label }).id);
    });
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n'), at = main.indexOf('async function expandGeneric(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const made = new Map<Doc, GenericPick>(), said: string[] = [];
    const shown: string[] = [];
    const known: Record<string, unknown> = {
      doc, editor: { sel: { atoms: new Set(doc.atoms.keys()) }, measure: () => () => 5, clearSelection: noop, changed: noop }, sameDrawing: () => ({ left: () => false }),
      withGroupedIons: () => [...doc.atoms.keys()], typedIonsOf: () => [], genericSites, combinations, validPick, splitChoices, variantMolfile, leftOutStereo, differentIsomers, toMolfile, EXPAND_MAX: 200,
      buildVariant: (d: Doc, ids: Iterable<number>, sites: Parameters<typeof buildVariant>[2], pick: GenericPick) => { const v = buildVariant(d, ids, sites, pick); made.set(v, pick); return v; },
      rGroupLast: { rows: [], labels: [], prefix: '' }, ask: async (_t: string, fields: { name: string }[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, 'Cl, NH3'])), mode: 'all', prefix: '', dedupe: 'true' }),
      flash: (t: string) => said.push(t), flagsOfSource: () => undefined, isGenericLabel: (l: string) => /^R\d?$/.test(l), isElementList: () => false, structureBox: () => null, rightOfEverything: () => () => 0,
      rowsForLabels: () => [], rowNumbers: (n: number) => Array.from({ length: n }, (_, i) => String(i + 1)), measureText: () => 5,
      // (the engine gives one answer for the same atoms and bonds, whatever their places)
      chem: { smiles: async (mols: { molblock: string }[]) => ({ results: mols.map((m) => ({ smiles: [...m.molblock.matchAll(/ (Pt|Cl|N) /g)].map((x) => x[1]).sort().join('.') })) }) },
      drawCopies: (_d: Doc, _ids: unknown, list: Doc[]) => { for (const v of list) shown.push(made.get(v)!.join()); throw new Error('drawn'); },
    };
    const run = new Function('known', `with (known) { ${js}; return expandGeneric; }`)(new Proxy(known, { has: (t, k) => typeof k === 'string' && (k in t || !(k in globalThis)) })) as () => Promise<void>;
    await run().catch((e: Error) => { if (e.message !== 'drawn') throw e; });
    expect(said).toEqual([]);
    // (two ammines and two chlorides: Cl beside the drawn Cl is cis, across from it trans)
    expect(shown).toContain('Cl,NH3');
    expect(shown).toContain('NH3,Cl');
  });
});

describe('orbitals', () => {
  const orbital = (doc: Doc, atom: number, spec: Partial<OrbitalSpec> = {}): number[] => doc.edit('Orbital', () => putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 12, ...spec }, doc.atoms.get(atom)!, atom));
  it('whose lobes show nothing, their line 0 wide, leave the double bonds as drawn', () => {
    const { doc, atoms, bonds } = polyene(4);
    addPi(doc, atoms, { sigma: true });
    expect(doc.bonds.get(bonds[0])!.sigma).toBe(true);
    doc.edit('Clear', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { transparency: 1, lineWidth: 0 }); });
    expect(doc.bonds.get(bonds[0])!.sigma).toBeUndefined();
  });
  it('are worked out again when a bond becomes a hydrogen bond at the same order', () => {
    // (enamine: the N gives its pair to the π system along the single bond, and is out of it with only a hydrogen bond there)
    const { doc, atoms, bonds } = build([{}, {}, { z: 7 }], [[0, 1, 2], [1, 2, 1]]);
    addPi(doc, atoms);
    const on = () => new Set(piParts(doc).flatMap((s) => (s.pin ? [s.pin.ref[0]] : [])));
    expect(on()).toEqual(new Set(atoms));
    doc.edit('Hydrogen bond', () => doc.updateBond(bonds[1], { display: 'hydrogen' }));
    expect(on()).toEqual(new Set(atoms.slice(0, 2)));
  });
  it('seen end-on are see-through over the label of their own atom', () => {
    const { doc, atoms } = build([{}, { z: 7 }, {}], [[0, 1, 1], [1, 2, 1]]), ids = orbital(doc, atoms[1]);
    turn(doc, [1, 0, 0], 1);
    turn(doc, [1, 0, 0], -1);
    const near = shapesOf(doc, ids).filter((s) => s.orb!.up && Math.abs(s.orb!.up[2]) > 0.9);
    expect(near.length).toBe(2);
    // (the one toward the reader is over the structure, where it is, and the N can be read through it)
    expect(near.map((s) => belongsOver(doc, s, true)).sort()).toEqual([false, true]);
    expect(near.map((s) => [!!s.orb!.front, s.transparency ?? 0]).sort()).toEqual([[false, 0], [true, 0.4]]);
    // (a carbon with no label has nothing to cover)
    const plain = build([{}, {}, {}], [[0, 1, 1], [1, 2, 1]]), on = orbital(plain.doc, plain.atoms[1]);
    turn(plain.doc, [1, 0, 0], 1);
    turn(plain.doc, [1, 0, 0], -1);
    expect(shapesOf(plain.doc, on).filter((s) => belongsOver(plain.doc, s, true)).length).toBe(1);
  });
  it('of a π system keep a link on a lobe when they are drawn again', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms);
    doc.edit('Link', () => doc.updateShape(piParts(doc)[0].id, { link: 'https://example.org' }));
    const { id } = piParts(doc)[0];
    doc.edit('Change', () => redrawPi(doc, piParts(doc), { size: 16 }));
    expect(doc.shapes.get(id)!.link).toBe('https://example.org');
    // (it goes with its lobe, not to another atom's when its own is deleted)
    const on = () => piParts(doc).filter((s) => s.link).map((s) => s.pin!.ref[0]), at = on()[0];
    doc.edit('Delete', () => doc.removeAtom(at));
    expect(on()).toEqual([]);
  });
  it('from a file with a part number their kind doesn’t have can be turned by hand', () => {
    const { doc, atoms } = polyene(4), ids = orbital(doc, atoms[1]);
    turn(doc, [1, 0, 0], 40);
    doc.edit('Number', () => { const s = shapesOf(doc, ids)[0]; doc.updateShape(s.id, { orb: { ...s.orb!, part: 7 } }); });
    expect(() => doc.edit('Rotate', () => { for (const s of shapesOf(doc, ids)) doc.updateShape(s.id, { rot: ((s.rot ?? 0) + 30) % 360 }); })).not.toThrow();
  });
});

describe('repeat brackets drawn wide', () => {
  it('keep out what is beside them, however far from their atoms they stand', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let ids: number[] = [], other = 0;
    doc.edit('Draw', () => {
      ids = [doc.addAtom(0, 0, 6).id, doc.addAtom(L, 0, 8).id];
      doc.addBond(ids[0], ids[1]);
      // (low ones, ten bonds away to each side)
      doc.addShape({ kind: 'bracket', x1: -10 * L, y1: L, x2: -10 * L, y2: -L } as Omit<Shape, 'id'>);
      doc.addShape({ kind: 'bracket', x1: 11 * L, y1: -L, x2: 11 * L, y2: L, repeat: '4' } as Omit<Shape, 'id'>);
      other = doc.addAtom(8 * L, 5 * L, 7).id;
    });
    const held = () => repeatGroups(doc).map((g) => [...g.inner].sort((a, b) => a - b));
    expect(held()).toEqual([ids]);
    // (moved level with the other atom, which is then between the brackets)
    const before = bracketedCopy(doc, new Set(ids))!;
    doc.edit('Move', () => { for (const id of ids) doc.updateAtom(id, { y: 5 * L }); followBrackets(doc, before); });
    expect(held()).toEqual([ids]);
    expect(doc.atoms.has(other)).toBe(true);
  });
});

describe('an empty placeholder', () => {
  it('shows the space set before its paragraph', () => {
    const doc = new Doc(), ed = editorOf(doc);
    const id = doc.edit('Text', () => doc.addCaption({ x: 10, y: 10, runs: [], ph: 'body', paras: [{ spaceBefore: 6, spaceAfter: 3 }] } as never).id);
    ed.sel = { atoms: new Set(), bonds: new Set(), captions: new Set([id]), arrows: new Set(), shapes: new Set() };
    expect(ed.textLook()).toMatchObject({ before: 6, after: 3 });
  });
});

describe('Contract Label', () => {
  /** A chain of carbons with an oxygen on its first. */
  const chain = (n: number) => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < n; i++) { ids.push(doc.addAtom(i * 10, (i % 2) * 5, 6).id); if (i) doc.addBond(ids[i - 1], ids[i]); } doc.addBond(ids[0], doc.addAtom(-10, 0, 8).id); });
    return { doc, ids };
  };
  it('refuses a chain too long for a label, and folds one that isn’t', () => {
    const long = chain(5000), fits = chain(1999);
    expect(selectedGroup(long.doc, long.ids)).toMatchObject({ error: expect.stringContaining('too many for a label') as string });
    const got = selectedGroup(fits.doc, fits.ids) as { smiles: string };
    expect(got.smiles).toBe('C'.repeat(1999));
    const { doc, id } = labeled('Long', true, { group: got.smiles });
    expect(groupFormula(atomLabelGraph(doc.atoms.get(id)!, 1)!, 1)).toBe('C1999H3999');
  });
  it('writes branches and rings as before', () => {
    const { doc, atoms } = sixRing();
    doc.edit('Add', () => { const c = doc.addAtom(260, 200, 6).id; doc.addBond(atoms[1], c); for (const z of [9, 17, 35]) doc.addBond(c, doc.addAtom(270 + z, 200 + z, z).id); doc.addBond(atoms[0], doc.addAtom(200, 160, 8).id); });
    const group = [...doc.atoms.keys()].slice(0, -1), got = selectedGroup(doc, group) as { smiles: string };
    expect(got.smiles).toMatch(/^C1=C\(C\(F\)\(Cl\)Br\)C=CC=C1$|^C1=CC=CC=C1C\(F\)\(Cl\)Br$|^C1C?=/);
  });
});

describe('Find Structure in Files', () => {
  /** A square planar platinum with these at the right, bottom, left and top. */
  const planar = (z: number[]): string => {
    const doc = new Doc();
    doc.edit('Draw', () => { const pt = doc.addAtom(100, 100, 78).id; z.forEach((el, i) => { const a = doc.addAtom(100 + 15 * [1, 0, -1, 0][i], 100 + 15 * [0, 1, 0, -1][i], el).id; if (el === 17) doc.addBond(pt, a); else doc.addBond(a, pt, 1, 'dative'); }); });
    return toMolfile(doc, doc.atoms.keys(), '', { coordination: true }).molblock;
  };
  // (cis has the two chlorines beside each other, trans across: Housecroft and Sharpe, 5th ed., 2018, chapter 19)
  const cis = planar([17, 17, 7, 7]), trans = planar([17, 7, 17, 7]);
  it('Exact finds cisplatin and not transplatin, which have one SMILES', async () => {
    // no source needed: the engine's answer for both, stood in for
    const smiles = 'N[Pt](N)(Cl)Cl';
    const deps: SearchDeps = {
      read: async (path) => new TextEncoder().encode(path),
      found: async (bytes) => [{ spot: { kind: 'drawing' } as never, atoms: [1], molblock: new TextDecoder().decode(bytes) === '/cis' ? cis : trans }],
      smiles: async (l) => l.map(() => smiles), contains: async (_q, l) => l.map(() => true),
    };
    const files = ['/cis', '/trans'].map((path) => ({ path, size: 1, modified: 1 }));
    const hits = async (mode: 'exact' | 'contains') => (await searchFiles(files, smiles, mode, emptyIndex(), deps, undefined, leftOutStereo(cis))).hits.map((h) => [h.path, h.exact]);
    expect(await hits('exact')).toEqual([['/cis', true]]);
    expect(await hits('contains')).toEqual([['/cis', true], ['/trans', false]]);
    // (kept in the index file)
    const ix = emptyIndex();
    await searchFiles(files, smiles, 'exact', ix, deps);
    expect(parseIndex(indexText(ix)).files['/cis'].structures[0].isomer).toBe(leftOutStereo(cis));
    // (nothing known of the isomer asked for: both)
    expect((await searchFiles(files, smiles, 'exact', emptyIndex(), deps)).hits.length).toBe(2);
  });
});
