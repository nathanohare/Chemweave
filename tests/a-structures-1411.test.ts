// @vitest-environment jsdom
//
// Structure chemistry lows (batch #1411): a metal's label drawn out with several bonds or joined at
// a later atom, the label tooltip's picture, repeat groups side by side or labeled 0, 3-D models and
// Mass Fragmentation of a numbered repeat group, and racemates among generic variants.
// Structures are textbook ones made up here in code. Ligands as classed in Hartwig, Organotransition
// Metal Chemistry (University Science Books, 2010), ch. 1-2: NH3 and PPh3 give a metal a lone pair
// and keep the atoms they have as free molecules; cod binds side-on by its C=C, not by one carbon.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { addChiralFlag, structureFlag } from '../src/chem/chiral-flag';
import { respond } from '../src/worker/chem-respond';
import * as expand from '../src/chem/expand';
import * as markush from '../src/chem/markush';
import * as polymer from '../src/chem/polymer';
import { haptoJoins, drawnOutMolfile, savedMolfile, toMolfile } from '../src/chem/molfile';
import { POINTS } from '../src/editor/arrange';
import { refitNewman, structureKey } from '../src/design/newman';
import { labelTip } from '../src/chem/label-tip';
import { structureKeys } from '../src/chem/compound-numbers';
import { readMolfile } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { foundIn } from '../src/library/structures';
import { FindInFilesWindow } from '../src/ui/find-in-files';
import { KeptRuns, WantedRuns } from '../src/chem/wanted-runs';
import { fragmentSource } from '../src/chem/fragments';
import { plainMeasure } from '../src/chem/reaction';
import { assistantSmilesEach } from '../src/chem/assistant-smiles';
import { ACS_1996 } from '../src/style';
import { partAromatic } from '../src/chem/warnings';

const L = 14.4;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

const layOut = (smiles: string): string => { const r = respond(RDKit, { type: 'smilesToMol', id: 1, smiles }); return r.type === 'smilesToMol' ? r.molblock ?? '' : ''; };
const analyzed = (m: { molblock: string; map: number[] }) => {
  const r = respond(RDKit, { type: 'analyze', id: 1, mols: [{ molblock: m.molblock, map: m.map }] });
  if (r.type !== 'analyze') throw new Error('no analysis');
  return r.results[0];
};
const formula = (d: Doc) => analyzed(toMolfile(d, d.atoms.keys())).formula;
const plain = (smiles: string) => { const m = RDKit.get_mol(smiles); try { return m.get_smiles() as string; } finally { m.delete(); } };

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const between = (start: string, end: string) => { const at = main.indexOf(start); expect(at, start).toBeGreaterThan(-1); return main.slice(at, main.indexOf(end, at) + end.length); };
/** A piece of main.ts run with what it uses passed in, as tests/batch-1168-1181-struct.test.ts does. */
const runnable = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
};

/** A label at the middle with a methyl on each side. */
function betweenMethyls(label: string): { d: Doc; id: number } {
  const d = new Doc();
  let id = 0;
  d.edit('d', () => {
    id = d.addAtom(100, 100, 6, { label }).id;
    for (const dx of [-L, L]) d.addBond(id, d.addAtom(100 + dx, 100).id);
  });
  return { d, id };
}

describe('Expand Label on a metal\'s label', () => {
  it('draws out PdCl2, Fe(CO)3 and WCl4 where they are, every bond kept on the metal', () => {
    // (the atoms counted from the label: PdCl2 is a Pd and two Cl)
    for (const [label, z, ligands] of [['PdCl2', 46, 2], ['Fe(CO)3', 26, 3], ['WCl4', 74, 4], ['W(CO)5', 74, 5]] as const) {
      const { d, id } = betweenMethyls(label);
      const before = formula(d);
      const smiles = expand.inPlaceSmiles(d, d.atoms.get(id)!);
      expect(smiles, label).toBeTruthy();
      d.edit('Expand Label', () => { expand.expandInPlace(d, id, layOut(smiles!)); });
      expect(d.atoms.get(id)!.z).toBe(z);
      expect(d.atoms.get(id)!.label).toBeNull();
      expect(d.degree(id)).toBe(2 + ligands);
      expect(formula(d)).toBe(before);
      // (no two atoms in one place)
      const at = [...d.atoms.values()];
      expect(at.every((p, i) => at.slice(i + 1).every((q) => Math.hypot(p.x - q.x, p.y - q.y) > L * 0.4))).toBe(true);
      d.undo();
      expect(d.atoms.get(id)!.label).toBe(label);
    }
  });

  /** Expanded where it is: the label's formula before and after, bonds between two P or two S, and the closest two atoms. */
  const expanded = (label: string) => {
    const { d, id } = betweenMethyls(label);
    const before = formula(d);
    d.edit('Expand Label', () => { expand.expandInPlace(d, id, layOut(expand.inPlaceSmiles(d, d.atoms.get(id)!)!)); });
    const at = [...d.atoms.values()], z = (n: number) => d.atoms.get(n)!.z;
    return {
      before, after: formula(d), onMetal: d.degree(id),
      chained: [...d.bonds.values()].filter((b) => z(b.a1) === z(b.a2) && z(b.a1) > 14).length,
      closest: Math.min(...at.flatMap((p, i) => at.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y)))),
    };
  };
  it('puts each PMe3, SMe2 or SMe of a metal on the metal, never one on another', () => {
    // (formulas counted by hand from PMe3 C3H9P, SMe2 C2H6S, SMe CH3S and the two methyls C2H6)
    for (const [label, whole, bonds] of [['Pd(PMe3)2', 'C8H24P2Pd', 4], ['RhCl(PMe3)2', 'C8H24ClP2Rh', 5], ['PtCl2(SMe2)2', 'C6H18Cl2PtS2', 6], ['Pd(SMe)2', 'C4H12PdS2', 4]] as const) {
      expect(expanded(label), label).toMatchObject({ before: whole, after: whole, onMetal: bonds, chained: 0 });
    }
    // a chain with two bonds free on its atoms still links: zinc's (CH2)3
    expect(formula(betweenMethyls('Zn(CH2)3').d)).toBe('C5H13Zn');
  });
  it('gives each NMe3 of a metal a coordination bond, not a fourth ordinary bond', () => {
    const { d, id } = betweenMethyls('PtCl2(NMe3)2');
    expect(expand.inPlaceSmiles(d, d.atoms.get(id)!)!.match(/<-\[N\]/g)).toHaveLength(2);
  });
  it('draws bulky ligands clear of each other', () => {
    for (const label of ['RuCl2(PPh3)3', 'Pd(PPh3)2', 'Ti(OiPr)4', 'Mo(CO)3(PPh3)3']) {
      const got = expanded(label);
      expect(got.after, label).toBe(got.before);
      expect(got.closest, label).toBeGreaterThan(L * 0.4);
    }
  });

  it('leaves a label with a side-on ligand or a metal hydride as it is', () => {
    for (const label of ['Pd(cod)', 'PdHCl']) { const { d, id } = betweenMethyls(label); expect(expand.inPlaceSmiles(d, d.atoms.get(id)!)).toBeNull(); }
  });

  it('gives a metal its ligands\' lone pairs when the label joins at the metal, a later atom of it', () => {
    const d = new Doc();
    let id = 0;
    d.edit('d', () => { id = d.addAtom(100, 100, 6, { label: 'CH3Pt(NH3)2' }).id; d.addBond(id, d.addAtom(120, 100).id, 1, 'solid', { beginAttach: 3 }); });
    const smiles = expand.oneBondSmiles(d, d.atoms.get(id)!)!;
    // both ammonia ligands bonded by their N's lone pair, never an N with four bonds
    expect(smiles.match(/<-\[NH3\]/g)).toHaveLength(2);
    d.edit('Expand Label', () => { expand.expandWithMolblock(d, id, layOut(expand.expandSmiles(d, id, smiles))); });
    expect([...d.bonds.values()].filter((b) => b.display === 'dative')).toHaveLength(2);
  });
});

describe('a label joined at its metal, with the ligand written first', () => {
  const joined = (label: string, at: number, z = 6) => {
    const d = new Doc();
    d.edit('d', () => { const a = d.addAtom(100, 100, 6, { label }); d.addBond(a.id, d.addAtom(120, 100, z).id, 1, 'solid', { beginAttach: at }); });
    return d;
  };
  // Each ligand keeps the atoms it has free: H2O, NH3, PPh3 C18H15P, PMe3 C3H9P, SMe2 C2H6S; formulas counted
  // by hand as those, the metal, its halides and the methyl CH3 (ligand classes: Hartwig, ch. 1-2, as above)
  const first = [['H2OPtCl', 3, 'CH5ClOPt'], ['Cl2Pt(NH3)2', 3, 'CH9Cl2N2Pt'], ['(NH3)2PtCl2', 6, 'CH9Cl2N2Pt'], ['Cl2Pt(PPh3)2', 3, 'C37H33Cl2P2Pt'],
    ['Cl2Pd(PMe3)2', 3, 'C7H21Cl2P2Pd'], ['Me2SAuCl', 4, 'C3H9AuClS'], ['H3NPtCl', 3, 'CH6ClNPt'], ['HOPtCl', 2, 'CH4ClOPt']] as const;
  it('draws out H2OPtCl, Cl2Pt(NH3)2 and the like with every ligand on the metal', () => {
    for (const [label, at, whole] of first) {
      const d = joined(label, at), id = [...d.atoms.values()].find((a) => a.label)!.id;
      expect(formula(d), label).toBe(whole);
      const smiles = expand.oneBondSmiles(d, d.atoms.get(id)!)!;
      d.edit('Expand Label', () => { expand.expandWithMolblock(d, id, layOut(expand.expandSmiles(d, id, smiles))); });
      expect([...d.atoms.values()].some((a) => a.label === label), label).toBe(false);
      expect(formula(d), label).toBe(whole);
      // the metal holds the methyl and each ligand and halide written: none on another, none an oxo
      const metal = [...d.atoms.values()].find((a) => a.z > 40)!;
      const z = (n: number) => d.atoms.get(n)!.z;
      expect(d.neighbors(metal.id).filter((a) => a.z === 1), label).toHaveLength(0);
      expect([...d.bonds.values()].every((b) => z(b.a1) === 6 || z(b.a2) === 6 || b.a1 === metal.id || b.a2 === metal.id), label).toBe(true);
      expect([...d.bonds.values()].some((b) => b.order === 2 && (b.a1 === metal.id || b.a2 === metal.id)), label).toBe(false);
    }
  });
  it('keeps the ammonia of NH3PtCl whole when the atom it is joined to is a metal too', () => {
    // NH3 + Pt + Cl + Pd, counted by hand
    expect(formula(joined('NH3PtCl', 3, 46))).toBe('ClH3NPdPt');
    expect(formula(joined('NH3Ag', 3, 46))).toBe('AgH3NPd');
  });
  it('gives a phosphine joined at its own P no hydrogen', () => {
    // CH3 + P(C6H5)3 + Pd + Cl, the P bonded to the methyl, three phenyls and the Pd: no H on it
    for (const [label, at] of [['Ph3PPdCl', 3], ['PdCl(PPh3)', 5]] as const) expect(formula(joined(label, at)), label).toBe('C19H18ClPPd');
  });
  it('joins the methyl to the metal in the label\'s atoms in a CDXML file', () => {
    // (what ChemDraw opens: the water of H2OPtCl and the methyl both on the Pt)
    const x = new DOMParser().parseFromString(writeCdxml(joined('H2OPtCl', 3)), 'text/xml');
    const inner = x.querySelector('n > fragment')!;
    const pt = inner.querySelector('n[Element="78"]')!.getAttribute('id'), out = inner.querySelector('n[NodeType="ExternalConnectionPoint"]')!.getAttribute('id');
    const ends = [...inner.querySelectorAll('b')].map((b) => [b.getAttribute('B'), b.getAttribute('E')]);
    expect(ends.filter((e) => e.includes(pt))).toHaveLength(3);
    expect(ends.filter((e) => e.includes(out))).toEqual([[out, pt]]);
    expect(inner.querySelector('n[Element="8"]')!.getAttribute('NumHydrogens')).toBe('2');
  });
  it('counts H3NPtCl on a methyl as Pt, Cl, NH3 and CH3', () => {
    // CH3 + NH3 + Cl + Pt = CH6ClNPt, counted by hand: ammonia keeps its three hydrogens
    expect(formula(joined('H3NPtCl', 3))).toBe('CH6ClNPt');
    expect(formula(joined('(NH3)PtCl', 5))).toBe('CH6ClNPt');
  });
  it('reads Ph3PPdCl on a methyl, its P with three bonds and a lone pair', () => {
    // CH3 + P(C6H5)3 + Cl + Pd = C19H18ClPPd, counted by hand
    expect(formula(joined('Ph3PPdCl', 4))).toBe('C19H18ClPPd');
  });
  it('writes the ammonia of NH3PtCl with its three hydrogens in a CDXML file', () => {
    const inner = new DOMParser().parseFromString(writeCdxml(joined('NH3PtCl', 3)), 'text/xml');
    const n = [...inner.querySelectorAll('n[Element="7"]')];
    expect(n).toHaveLength(1);
    expect(n[0].getAttribute('NumHydrogens')).toBe('3');
  });
});

describe('the label tooltip\'s picture', () => {
  it('draws a cod beside its metal, as Expand Label does, not on it by one carbon', () => {
    for (const label of ['PtCl2(cod)', 'RhCl(cod)']) {
      const tip = labelTip(label)!;
      expect(tip.smiles).not.toContain('<-');
      expect(tip.smiles).toContain('.');
    }
    // a ligand bonded by lone pairs keeps its arrows
    expect(labelTip('PdCl2(PPh3)2')!.smiles.match(/<-/g)).toHaveLength(2);
  });
});

/**
 * CH3-[CH2]a-[CF2]b-CH3: two brackets round the CH2 and two round the CF2, each label on its
 * group's bracket named (r: the right one, l: the left one).
 */
function twoGroups(a: string, b: string, sides = 'rr'): { d: Doc; f: number[] } {
  const d = new Doc();
  const f: number[] = [];
  d.edit('d', () => {
    const c = [0, 1, 2, 3].map((i) => d.addAtom(100 + i * 20, 100).id);
    for (let i = 0; i < 3; i++) d.addBond(c[i], c[i + 1]);
    for (const dy of [-14, 14]) { const x = d.addAtom(140, 100 + dy, 9).id; d.addBond(c[2], x); f.push(x); }
    ([[113, 127, a, sides[0]], [133, 147, b, sides[1]]] as const).forEach(([x1, x2, text, side]) => {
      const [l, r] = bracketsAround({ x1, y1: 80, x2, y2: 120 }, 'square');
      d.addShape(side === 'l' ? { ...l, repeat: text } : l);
      d.addShape(side === 'r' ? { ...r, repeat: text } : r);
    });
  });
  return { d, f };
}

describe('two numbered repeat groups side by side', () => {
  // CH3-[CH2]3-[CF2]2-CH3 is CH3CH2CH2CH2CF2CF2CH3: its units written out as SMILES
  const whole = 'CCCCC(F)(F)C(F)(F)C';
  it('are both drawn out, whichever bracket has each label', () => {
    for (const sides of ['rr', 'rl', 'lr', 'll']) {
      const { d } = twoGroups('3', '2', sides);
      expect(polymer.repeatGroups(d).map((g) => g.crossing.length), sides).toEqual([2, 2]);
      const m = drawnOutMolfile(d, d.atoms.keys());
      expect(m.repeatLeft, sides).toBeUndefined();
      expect(analyzed(m).smiles, sides).toBe(plain(whole));
      // no two atoms in one place
      const at = polymer.expandNumbered(d, d.atoms.keys(), polymer.repeatGroups(d))!.doc;
      const all = [...at.atoms.values()];
      expect(all.every((p, i) => all.slice(i + 1).every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 4)), sides).toBe(true);
    }
  });

  it('are kept in a molfile and read back as drawn', () => {
    for (const sides of ['rr', 'rl', 'lr', 'll']) {
      const { d } = twoGroups('3', '2', sides);
      const kept = savedMolfile(d, [...d.atoms.keys()], '', { v3000: true });
      expect(analyzed({ molblock: kept.molblock, map: [] }).smiles, sides).toBe(plain(whole));
      const back = readMolfile(kept.molblock)!;
      expect(back.atoms, sides).toHaveLength(6);
      expect(back.bonds, sides).toHaveLength(5);
      expect(back.repeats?.map((r) => r.label).sort(), sides).toEqual(['2', '3']);
      const xs = back.atoms.filter((x) => x.sym === 'C').map((x) => x.x).sort((p, q) => p - q);
      expect(xs.slice(1).every((x, i) => Math.abs(x - xs[i] - 20 / L) < 0.01), sides).toBe(true);
    }
  });

  it('leaves a group side by side with a polymer\'s n, which still can\'t be drawn out, and draws the other', () => {
    const { d } = twoGroups('n', '2');
    const x = polymer.expandNumbered(d, d.atoms.keys(), polymer.repeatGroups(d))!;
    expect(x.left.map((g) => g.text)).toEqual(['n']);
    expect(x.copies.size).toBe(3);
  });
});

/** CH3-[CH2]x-CH3 with its group labeled `text`. */
function chain(text: string, y = 100, d = new Doc()): Doc {
  d.edit('d', () => {
    const c = [0, 1, 2].map((i) => d.addAtom(100 + i * 20, y).id);
    d.addBond(c[0], c[1]); d.addBond(c[1], c[2]);
    const [l, r] = bracketsAround({ x1: 113, y1: y - 12, x2: 127, y2: y + 12 }, 'square');
    d.addShape(l); d.addShape({ ...r, repeat: text });
  });
  return d;
}

describe('a Newman projection linked to a structure with a numbered repeat group', () => {
  it('is reported to be worked out again when only the number of units changes', () => {
    const d = chain('4'), [front, back] = [...d.atoms.keys()];
    const label = [...d.shapes.values()].find((s) => s.repeat)!.id;
    const link = { atoms: [...d.atoms.keys()], front, back, key: structureKey(d, d.atoms.keys()) };
    let id = 0;
    d.edit('p', () => { id = d.addShape({ kind: 'oval', x1: 0, y1: 0, x2: 9, y2: 9, newman: { link } as never }).id; });
    const change = (repeat: string) => { const was = { ...d.shapes.get(label)! }; let stale: number[] = []; d.edit('n', () => { d.updateShape(label, { repeat }); stale = refitNewman(d, new Map([['s' + label, was]])); }); return stale; };
    expect(change('6')).toEqual([id]);
    expect(change('4')).toEqual([]);
  });
});

describe('a repeat group labeled 0', () => {
  it('is no polymer: no SMILES, formula or library entry is made of its one drawn unit', () => {
    const d = chain('0'), ids = [...d.atoms.keys()];
    const groups = polymer.repeatGroups(d);
    expect(polymer.numberedLeft(d, ids)).toBe(true);
    expect(drawnOutMolfile(d, ids).repeatLeft).toBe(true);
    expect(polymer.leftUnitsProblem(groups, groups, new Set(ids), true)).toMatch(/labeled 0/);
    expect(foundIn(d, { kind: 'drawing' })).toEqual([]);
    // the messages of Copy as SMILES, names and 3-D Model name it among the reasons
    for (const t of [polymer.REPEAT_LEFT_SMILES, polymer.REPEAT_LEFT_NAME, polymer.REPEAT_LEFT_SHAPE]) expect(t).toContain('labeled 0');
    // a letter or a range is a polymer's length
    expect(['n', '10-20', '2,3'].map((t) => polymer.repeatCount(t))).toEqual([null, null, null]);
  });
  it('keeps its label in a CDXML file', () => {
    const back = readCdxml(writeCdxml(chain('0'))).doc;
    expect([...back.shapes.values()].map((s) => s.repeat).filter((t) => t !== undefined)).toEqual(['0']);
  });
});

describe('the drawn atoms of a numbered repeat group are one unit, not the molecule', () => {
  // CH3-[CH2]4-CH3 is hexane, six carbons (PubChem CID 8058); its drawn atoms are propane's three
  const carbons = (mb: string) => readMolfile(mb)!.atoms.filter((a) => a.sym === 'C').length;
  const kit = { drawnOutMolfile, toMolfile, repeatGroups: polymer.repeatGroups, hasNumbered: (polymer as Record<string, unknown>).hasNumbered,
    REPEAT_LEFT_SHAPE: (polymer as Record<string, unknown>).REPEAT_LEFT_SHAPE, haptoJoins, readMolfile };

  it('3-D Model builds hexane, and doesn\'t place that model on the drawing', async () => {
    const d = chain('4'), first = [...d.atoms.keys()][0];
    const flash = vi.fn(), build = vi.fn(async (_mb: string) => ({}));
    let place!: (v: unknown) => Promise<void>;
    const view = { showBusy: () => {}, page: () => {}, waiting: () => true, show: (_m: unknown, _t: string, p: typeof place) => { place = p; }, close: () => {} };
    const go = runnable<() => Promise<void>>(between('async function show3dModel(', '\n}\n'), 'show3dModel', {
      ...kit, doc: d, flash, editor: { sel: { atoms: new Set([first]) }, changed: () => {} }, WHY: { model3d: '' }, sameDrawing: () => ({ left: () => false }), compoundKey: () => 'k',
      unplaced: (s: string) => s, BIG_3D: 80, heavy3d: () => 3, labelAtoms3d: (_m: string, map: number[]) => map, big3d: '', shown3d: null, mark3d: () => {}, view3dBtn: { setAttribute: () => {} },
      model3dRequest: 0, view3dPrefs: { engine: true }, window3d: async () => view, viewer3d: null, conformerTools: () => ({}), shapes3d: { build },
      settlePendingEdits: () => {}, placeView: () => ({ unshown: 0 }), deckNow: () => null, chem: { molToSmiles: async () => 'C' }, undo: () => {}, unclearStereoMessage: () => '', partAromatic,
    });
    await go();
    expect(carbons(build.mock.calls[0][0])).toBe(6);
    const step = d.topStep;
    await place({ view: [] });
    expect(d.topStep).toBe(step);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('can\'t be placed on the page'), expect.anything());
  });

  it('a Newman projection searches the conformers of the whole molecule', () => {
    const d = chain('4'), [a, b, c] = [...d.atoms.keys()];
    const work = runnable<(f: number, k: number) => { ex: { molblock: string } }>(between('function newmanWork(', '\n}\n'), 'newmanWork', { ...kit, doc: d, chem: { stereo: async () => [] }, live: { atom: () => null }, KeptRuns, WantedRuns });
    expect(carbons(work(b, c).ex.molblock)).toBe(6);
    // (the other bond joins its methyl to the last unit, which isn't drawn)
    expect(() => work(a, b)).toThrow(/crosses a bracket/);
  });

  it('Mass Fragmentation says why it can\'t break one, rather than give propane\'s pieces', async () => {
    const flash = vi.fn(), fragments = vi.fn(async () => ({ error: 'asked' }));
    const run = async (d: Doc) => runnable<(p: unknown, q: unknown, b: number[]) => Promise<void>>(between('async function fragmentAt(', '\n}\n'), 'fragmentAt', {
      ...kit, doc: d, flash, chem: { ready: true, fragments }, sameDrawing: () => ({ left: () => false }), fragmentSource, haptoJoins,
    })({ x: 110, y: 80 }, { x: 110, y: 120 }, [[...d.bonds.keys()][0]]);
    await run(chain('4'));
    expect(fragments).not.toHaveBeenCalled();
    expect(flash.mock.calls[0][0]).toMatch(/numbered repeat group/);
    // (a structure with none, or a polymer's n, is still sent)
    await run(chain('1'));
    expect(fragments).toHaveBeenCalledTimes(1);
  });
});

describe('Expand Generic Structure at a racemic center', () => {
  /** H and F on a center with a methyl or ethyl on either side, its wedge up, racemic (&1) or not. */
  const variant = (left: number, right: number, and: boolean): Doc => {
    const d = new Doc();
    d.edit('d', () => {
      const c = d.addAtom(100, 100, 6, and ? { enhStereo: { type: 'and', group: 1 } } : {}).id;
      d.addBond(c, d.addAtom(100, 100 - L, 9).id, 1, 'wedge');
      for (const [dx, n] of [[-1, left], [1, right]]) { let p = c; for (let i = 1; i <= n; i++) { const q = d.addAtom(100 + dx * i * 12.5, 100 + (i % 2 ? 7.2 : 0)).id; d.addBond(p, q); p = q; } }
    });
    return d;
  };
  it('takes methyl and ethyl swapped for one racemate, and for two enantiomers when it isn\'t one', () => {
    // 2-fluorobutane has one stereocenter: swapping two groups on it gives the mirror image (IUPAC P-91.2)
    const smiles = (d: Doc) => analyzed((markush as unknown as { variantMolfile(v: Doc): { molblock: string; map: number[] } }).variantMolfile(d)).smiles;
    expect(smiles(variant(1, 2, true))).toBe(smiles(variant(2, 1, true)));
    expect(smiles(variant(1, 2, false))).not.toBe(smiles(variant(2, 1, false)));
  });
  it('takes them for one racemate when it is marked with the Rac flag, as each copy is drawn', () => {
    // C(H)(F)(R1)(R2) flagged, made with R1, R2 = Me, Et and Et, Me: the same racemate (IUPAC P-91.2)
    const { genericSites, buildVariant, drawCopies } = markush;
    const variantMolfile = (markush as unknown as { variantMolfile(v: Doc, flag?: unknown): { molblock: string; map: number[] } }).variantMolfile;
    const smiles = (flag: 'Racemic' | null) => {
      const d = new Doc();
      d.edit('d', () => {
        const c = d.addAtom(100, 100).id;
        d.addBond(c, d.addAtom(100, 100 - L, 9).id, 1, 'wedge');
        d.addBond(c, d.addAtom(88, 107, 6, { label: 'R1' }).id); d.addBond(c, d.addAtom(112, 107, 6, { label: 'R2' }).id);
        if (flag) addChiralFlag(d, d.atoms.keys(), flag);
      });
      const ids = [...d.atoms.keys()], sites = genericSites(d, ids);
      const made = [['Me', 'Et'], ['Et', 'Me']].map((p) => buildVariant(d, ids, sites, p));
      const mark = structureFlag(d, ids);
      const got = made.map((v) => analyzed(variantMolfile(v, mark)).smiles as string);
      d.edit('copies', () => { drawCopies(d, ids, made, { right: 200, top: 80 }, () => POINTS); });
      return { got, flags: [...d.shapes.values()].filter((s) => s.symbol === 'Racemic').length };
    };
    const rac = smiles('Racemic'), none = smiles(null);
    expect(rac.got[0]).toBe(rac.got[1]);
    expect(rac.flags).toBe(3);
    expect(none.got[0]).not.toBe(none.got[1]);
    expect(main).toContain('variantMolfile(v, flag)');
  });
});

describe('a racemate read by the Assistant and by Find Structure in Files', () => {
  // (tests for paths that had none: they pass a racemate on as one, &1 in CXSMILES, as drawn)
  const racemate = () => {
    const d = new Doc();
    d.edit('d', () => {
      const c = d.addAtom(100, 100).id;
      d.addBond(c, d.addAtom(100, 100 - L, 9).id, 1, 'wedge');
      d.addBond(c, d.addAtom(88, 107).id); d.addBond(c, d.addAtom(112, 107, 17).id);
      addChiralFlag(d, d.atoms.keys(), 'Racemic');
    });
    return d;
  };
  const molToSmiles = async (molblock: string) => { const r = respond(RDKit, { type: 'molToSmiles', id: 1, molblock }); return r.type === 'molToSmiles' ? r.smiles : null; };
  it('sends the Assistant the racemate\'s SMILES', async () => {
    const doc = racemate();
    expect((await assistantSmilesEach(doc, [new Set(doc.atoms.keys())], molToSmiles, plainMeasure))[0]).toMatch(/\|.*&1/);
  });
  it('searches the files for the racemate typed', async () => {
    const doc = racemate();
    const from = main.indexOf('toSmiles: async (text) =>', main.indexOf('const findHost = {'));
    const src = `const h = { ${main.slice(from, main.indexOf('\n  },\n', from) + 5)} };`;
    const h = runnable<{ toSmiles(t: string): Promise<string> }>(src, 'h', {
      chem: { ready: true }, engineDownText: () => '', textToStructure: async () => ({ notes: [], contents: {} }), noteOnTop: () => {}, structureDoc: () => doc, ACS_1996, drawnOutMolfile,
      REPEAT_LEFT_SMILES: polymer.REPEAT_LEFT_SMILES, weighMolfiles: async (mbs: string[]) => Promise.all(mbs.map(async (m) => ({ smiles: await molToSmiles(m) }))),
    });
    expect(await h.toSmiles('x')).toMatch(/\|.*&1/);
  });
});

describe('a drawing of many bracketed structures', () => {
  it('has its repeat groups worked out once, not again for each structure', async () => {
    // repeatGroups goes through every atom of the drawing for each bracket pair, counted here: worked
    // out once, twice the structures is twice the passes; once for each structure, four times
    const passes = async (n: number) => {
      const d = new Doc();
      for (let i = 0; i < n; i++) chain('3', 100 + i * 60, d);
      const fragments = [...d.atoms.keys()].filter((_, i) => i % 3 === 0).map((id) => d.fragmentOf(id));
      const seen = vi.spyOn(d.atoms, 'values');
      expect(foundIn(d, { kind: 'drawing' })).toHaveLength(n);
      const found = seen.mock.calls.length;
      seen.mockClear();
      await structureKeys(d, fragments, async (mols) => ({ results: mols.map(() => ({ smiles: 'C' })) }));
      return { found, keyed: seen.mock.calls.length };
    };
    const few = await passes(15), many = await passes(30);
    expect(few.found).toBeGreaterThan(0);
    expect(few.keyed).toBeGreaterThan(0);
    expect(many.found / few.found).toBeLessThan(3);
    expect(many.keyed / few.keyed).toBeLessThan(3);
  });
});

describe('Find Structure in Files, when its index can\'t be read', () => {
  (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
  (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
  it('searches, and doesn\'t write over the index with this folder\'s files alone', async () => {
    for (const fails of [true, false]) {
      const write = vi.fn(async () => {});
      const w = new FindInFilesWindow({
        flash: () => {}, pickFolder: async () => '/f', listFolder: async () => ({ files: [{ path: '/f/a.cdxml', size: 10, modified: 1 }], complete: true }),
        selected: async () => 'nothing selected', toSmiles: async (t: string) => t,
        deps: { read: async (p: string) => new TextEncoder().encode(p), found: async () => [{ spot: { kind: 'drawing' as const }, atoms: [1], molblock: 'CCO' }], smiles: async (m: string[]) => m, contains: async (_q: string, s: string[]) => s.map(() => true) },
        index: { read: async () => { if (fails) throw new Error('busy'); return { version: 1, files: {} } as never; }, write },
        open: async () => {}, lastFolder: { get: () => '/f', set: () => {} },
      });
      document.body.replaceChildren();
      await w.open();
      const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
      q.value = 'CCO';
      q.dispatchEvent(new Event('input', { bubbles: true }));
      await w.search();
      expect(document.querySelectorAll('.find-table tbody tr[data-n]')).toHaveLength(1);
      expect(write).toHaveBeenCalledTimes(fails ? 0 : 1);
    }
  });
});
