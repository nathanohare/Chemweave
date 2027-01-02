// @vitest-environment jsdom
// Diagrams, cycles, conformer shares, reaction pairing and window layout: one test per fix.
import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Resources } from 'openchemlib';
import { buildModel, searchModel, type Model3d } from '../src/chem/model3d-build';
import { bondRotamers } from '../src/chem/torsion-scan';
import { withBondRotamers } from '../src/chem/bond-rotamers';
import { equivalentForm, fittedRmsd, formsMoved, mergeConformers, symmetryOps } from '../src/chem/conformer-rank';
import { newmanConformers, torsion } from '../src/chem/newman';
import { refineWithEngine } from '../src/chem/engine3d/engine-refine';
import type { EngineRunner } from '../src/chem/engine3d/engine-client';
import { readFileSync } from 'node:fs';
import { resolve as path } from 'node:path';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { plainMeasure } from '../src/chem/reaction';
import { newPlate, type PlateData } from '../src/design/plates';
import { drawEnergy, ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { fromAtoms, fromMolecule, moleculeHeight, MO_ATOMS, MO_MOLECULES } from '../src/design/mo';
import { D_GEOMETRIES, DSPLIT_PRESETS, fromDSplit, fromDSplitPreset } from '../src/design/dsplit';
import { buildCycle, CYCLE_PRESETS, type CycleLook } from '../src/chem/cycles';
import { askMo, MO_DIATOMIC_PRESETS } from '../src/ui/mo-dialog';
import { DiagramPane } from '../src/ui/diagram-pane';
import { FloatBox } from '../src/ui/float-box';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { chemRuns } from '../src/text/chemtext';
import { lineParts, setItemText } from '../src/design/diagrams';
import { readRow } from '../src/design/diagram-rows';
import { loadIcons } from '../src/design/icons';
import { isHeader } from '../src/ui/rgroup-grid';
import { moOverlaps } from './mo-overlaps';
import { cycleOverlaps } from './cycle-overlaps';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
window.requestAnimationFrame = () => 0;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
const css = readFileSync(path(__dirname, '../src/app.css'), 'utf8');
beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  Resources.registerFromNodejs();
}, 30000);

describe('conformer shares in the Newman Projection window', () => {
  // the gas constant, 8.314462618 J/(mol K) (CODATA 2018), over 4184 J/kcal, at 298.15 K
  const RT = (8.314462618 / 4184) * 298.15;
  /** The rows the window lists for a SMILES, looking down the bond between model atoms `f` and `b`. */
  async function rows(smiles: string, f: number, b: number) {
    const mol = RDKit.get_mol(smiles), block = mol.get_molblock();
    mol.delete();
    // (as the window searches: src/main.ts newmanWork)
    const model = await withBondRotamers(searchModel(block, { starts: 120, window: 6, rmsd: 0.3 })!, block, f, b, async (mb, starts, t) => bondRotamers(mb, starts, t));
    return { model, list: newmanConformers(model, model.conformers, f, b) };
  }
  /** Boltzmann shares worked out here from the energies shown, one form a row. */
  const boltzmann = (es: number[]) => { const w = es.map((e) => Math.exp(-e / RT)), sum = w.reduce((a, x) => a + x, 0); return w.map((x) => x / sum); };

  it.each([['butane', 'CCCC'], ['1,2-dichloroethane', 'ClCCCl']])('gives the two mirror-image gauche forms of %s the same share', async (_name, smiles) => {
    const { model, list } = await rows(smiles, 1, 2);
    expect(list).toHaveLength(3);
    const want = boltzmann(list.map((r) => r.energy!));
    list.forEach((r, i) => expect(r.population!).toBeCloseTo(want[i], 2));
    expect(list[1].view.dihedral * list[2].view.dihedral).toBeLessThan(0);
    // anti once, gauche in two forms (Eliel and Wilen, Stereochemistry of Organic Compounds, section 10-1)
    expect(model.conformers.map((c) => c.degeneracy ?? 1)).toEqual([1, 2]);
  }, 60000);

  it('lists propane once', async () => {
    const { model, list } = await rows('CCC', 0, 1);
    expect(model.conformers).toHaveLength(1);
    expect(model.conformers[0].degeneracy ?? 1).toBe(1);
    expect(list.map((r) => r.population)).toEqual([1]);
  }, 60000);

  it('keeps the three rotamers of (R)-butan-2-ol apart, which are no mirror images of each other', async () => {
    const { model, list } = await rows('CC[C@@H](C)O', 1, 2);
    expect(list).toHaveLength(3);
    expect(model.conformers.every((c) => !c.forms)).toBe(true);
    for (let i = 0; i < model.conformers.length; i++) for (let j = 0; j < i; j++) expect(equivalentForm(model, model.conformers[i].xyz, model.conformers[j].xyz)).toBeNull();
  }, 60000);

  it('splits the share of pentane\'s anti-gauche conformer between the pictures its four forms give', async () => {
    const { model, list } = await rows('CCCCC', 1, 2);
    // Down C2-C3: anti from aa and from ag's two forms with the far bond gauche, and so on. One aa, four ag and
    // two gg forms, and the g+g- forms far above (Eliel and Wilen, section 10-1).
    const e0 = model.conformers[0].energy!, dih = (x: number[]) => [torsion(x, 0, 1, 2, 3), torsion(x, 1, 2, 3, 4)].map((t) => Math.abs(((t + 540) % 360) - 180) > 120);
    const weight = (n: number) => model.conformers.filter((c) => dih(c.xyz).filter((a) => !a).length === n).map((c) => Math.exp(-(c.energy! - e0) / RT));
    const [aa] = weight(0), [ag] = weight(1), [gg, gx] = weight(2);
    const total = aa + 4 * ag + 2 * gg + (gx ? 4 * gx : 0);
    expect(model.conformers.slice(0, 3).map((c) => c.degeneracy ?? 1)).toEqual([1, 4, 2]);
    expect(list[0].population!).toBeCloseTo((aa + 2 * ag) / total, 2);
    expect(list[1].population!).toBeCloseTo(list[2].population!, 6);
  }, 60000);

  it('gives both gauche forms of propylbenzene the same share, whichever way round the search met its ring', async () => {
    const { list } = await rows('CCCc1ccccc1', 1, 2);
    expect(list).toHaveLength(3);
    expect(list[1].view.dihedral * list[2].view.dihedral).toBeLessThan(0);
    expect(list[1].population!).toBeCloseTo(list[2].population!, 6);
  }, 60000);

  it.each(['CC(C)CC', 'CCC(C)(C)C', 'CC(=O)OCc1ccccc1', 'C[C@H](O)[C@@H](C)O', 'CC=CCC', 'CC1CCCCC1', 'CCS(C)(=O)=O'])('works out every form of %s that a search comes across', (smiles) => {
    const mol = RDKit.get_mol(smiles), block = mol.get_molblock();
    mol.delete();
    // every conformer a long search gives, one by one, each looked for among the forms of the first that matches it
    const model = searchModel(block, { starts: 150, window: 6, rmsd: 0.3 })!;
    const heavy = model.atoms.map((a, i) => (a.z === 1 ? -1 : i)).filter((i) => i >= 0);
    // no two of a conformer's forms are one
    for (const { forms = [] } of model.conformers) forms.forEach((f, i) => { for (const g of forms.slice(0, i)) expect(fittedRmsd(f, g, heavy)).toBeGreaterThan(0.3); });
    let met = 0;
    for (let seed = 1; seed <= 6; seed++) {
      for (const one of buildModel(block, 12, seed)!.conformers) {
        const k = model.conformers.findIndex((c) => Math.abs(c.energy! - one.energy!) < 0.02 && equivalentForm(model, c.xyz, one.xyz));
        if (k < 0) continue;
        const forms = model.conformers[k].forms ?? [model.conformers[k].xyz];
        // (a methylcyclohexane's ring may be numbered either way round from the carbon with the methyl, which is no stereocenter: one shape, whose mirror image has the
        // numbers of the first. Counted as a second form it doubled the share of the chair that happened to be found both ways; coordinators #2960)
        const xyz = [one.xyz, ...(smiles === 'CC1CCCCC1' ? [one.xyz.map((v, i) => (i % 3 === 2 ? -v : v))] : [])];
        const at = forms.findIndex((f) => xyz.some((x) => fittedRmsd(f, x, heavy) < 0.3));
        expect(at, `form of conformer ${k + 1}`).toBeGreaterThanOrEqual(0);
        met++;
      }
    }
    expect(met).toBeGreaterThan(5);
  }, 120000);

  /** The hand of atom `c` from three atoms round it (the sign of their triple product). */
  const handOf = (x: number[], c: number, n: number[]) => {
    const [p, q, r] = n.map((a) => [0, 1, 2].map((k) => x[3 * a + k] - x[3 * c + k]));
    return Math.sign(p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0]));
  };

  it('lists only the atropisomer drawn of a hindered biaryl, not its mirror image', () => {
    // 2-bromo-2'-chloro-6'-fluoro-6-methylbiphenyl, the bond to the methyl drawn with a wedge at the axis atom
    const mol = RDKit.get_mol('Cc1cccc(Br)c1-c1c(Cl)cccc1F'), lines = mol.get_molblock().split('\n');
    mol.delete();
    const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6));
    const at = lines.findIndex((l, i) => i >= 4 + na && i < 4 + na + nb && [l.slice(0, 3), l.slice(3, 6)].map((t) => parseInt(t)).sort((p, q) => p - q).join() === '6,8');
    const hands = [1, 6].map((stereo) => {
      const l = [...lines];
      l[at] = `  8  6${l[at].slice(6, 9)}  ${stereo}`;
      const { conformers } = searchModel(l.join('\n'), { starts: 40, window: 6, rmsd: 0.3 })!;
      const seen = new Set(conformers.flatMap((c) => c.forms ?? [c.xyz]).map((x) => Math.sign(torsion(x, 5, 7, 8, 9))));
      expect(seen.size).toBe(1);
      return [...seen][0];
    });
    // the wedge and the hash are the two atropisomers
    expect(hands[0]).toBe(-hands[1]);
    // with no wedge drawn, both are listed
    const { conformers } = searchModel(lines.join('\n'), { starts: 40, window: 6, rmsd: 0.3 })!;
    expect(new Set(conformers.flatMap((c) => c.forms ?? [c.xyz]).map((x) => Math.sign(torsion(x, 5, 7, 8, 9)))).size).toBe(2);
  }, 60000);

  it('keeps to the atropisomer drawn when rotamers about its axis are added', () => {
    // 2-bromo-6-methylbiphenyl's axis with a chlorine and a fluorine on the other ring, one shape on each side of the plane:
    // the second is a mirror image of the first, the other atropisomer, and is a conformer only when no axis is drawn
    const mol = RDKit.get_mol('Cc1cccc(Br)c1-c1c(Cl)cccc1F'), block = mol.get_molblock();
    mol.delete();
    const m = searchModel(block, { starts: 40, window: 6, rmsd: 0.3 })!;
    const one = { ...m.conformers[0], forms: undefined, degeneracy: undefined }, other = { xyz: one.xyz.map((v, i) => (i % 3 === 2 ? -v : v)), energy: one.energy! };
    const forms = (axes?: [number, number][]) => mergeConformers(m.atoms, [one], [other], 8, m.bonds, axes).flatMap((c) => c.forms ?? [c.xyz]).length;
    expect(forms()).toBe(2);
    expect(forms([[7, 8]])).toBe(1);
  }, 60000);

  it('gives cyclooctatetraene no form with its single and double bonds exchanged', async () => {
    // tub-shaped, with fixed single and double bonds (Eliel and Wilen, section 11-5): turning the ring by one atom is no symmetry
    const { model } = await rows('C1=CC=CC=CC=C1', 0, 1);
    const ops = symmetryOps(model, model.conformers[0].xyz)!;
    const order = (i: number, j: number) => model.bonds.find((b) => (b.a === i && b.b === j) || (b.a === j && b.b === i))?.order;
    const swaps = ops.filter((op) => model.bonds.some((b) => op.perm[b.a] >= 0 && op.perm[b.b] >= 0 && order(op.perm[b.a], op.perm[b.b]) !== b.order));
    expect(ops.length).toBeGreaterThan(1);
    expect(swaps).toEqual([]);
  }, 60000);

  it('keeps the hand of a carbon with H and D in every form, also after the shapes are optimized again', async () => {
    const { model } = await rows('CC[C@H]([2H])O', 1, 2);
    const heavy = [0, 1, 2].concat(model.atoms.flatMap((a, i) => (i > 2 && a.z === 8 ? [i] : [])));
    const O = heavy[3], D = model.atoms.findIndex((a) => a.z === 1 && a.mass === 2);
    const all = model.conformers.flatMap((c) => c.forms ?? [c.xyz]);
    expect(all).toHaveLength(3); // anti and the two gauche ones
    expect(new Set(all.map((x) => handOf(x, 2, [1, O, D]))).size).toBe(1);
    const again = model.conformers.flatMap((c) => formsMoved(model, c, c.xyz));
    expect(new Set(again.map((x) => handOf(x, 2, [1, O, D]))).size).toBe(1);
  }, 60000);

  it('keeps both gauche rows and their shares after the 3-D engine optimizes the shapes', async () => {
    const { model } = await rows('CCCC', 1, 2);
    // a stand-in for the engine that leaves the shapes (no pull on any atom) and puts gauche 0.6 kcal/mol above anti
    const dihedral = (x: number[]) => {
      const p = (i: number) => x.slice(3 * i, 3 * i + 3);
      const sub = (a: number[], b: number[]) => a.map((v, k) => v - b[k]);
      const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const n1 = cross(sub(p(1), p(0)), sub(p(2), p(1))), n2 = cross(sub(p(2), p(1)), sub(p(3), p(2)));
      const dot = n1.reduce((s, v, k) => s + v * n2[k], 0) / Math.hypot(...n1) / Math.hypot(...n2);
      return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
    };
    const run: EngineRunner = async ({ shapes }) => ({ energies: shapes.map((x) => (dihedral(x) > 150 ? 0 : 0.6275)), gradients: shapes.map((x) => x.map(() => 0)) });
    const r = await refineWithEngine(model as Model3d, 8, run);
    const list = newmanConformers(r, r.conformers, 1, 2);
    const want = boltzmann([0, 0.6275, 0.6275]);
    expect(list).toHaveLength(3);
    list.forEach((x, i) => expect(x.population!).toBeCloseTo(want[i], 3));
    expect(list[1].view.dihedral).toBeCloseTo(-list[2].view.dihedral, 0);
  }, 60000);

  it('tells a vinyl from an ethyl when matching atoms, so a chiral shape is no mirror image of another', () => {
    // a carbon with H, CH3 and two three-carbon arms at the same places, one arm a propyl and one an allyl:
    // swapping the arms lays the shape on its mirror image only if the double bond is not looked at (made-up geometry)
    const p = [0, 0, 0, 0, 0, 1.5, 1.4, 0, -0.5, 2.0, 1.4, -0.5, 3.4, 1.4, -1.0, -0.7, 1.2, -0.5, -2.0, 1.2, -0.5, -2.6, 2.6, -1.0];
    const atoms = [0, 1, 2, 3, 4, 5, 6, 7].map(() => ({ z: 6 }));
    const bonds = [[0, 1, 1], [0, 2, 1], [2, 3, 1], [3, 4, 1], [0, 5, 1], [5, 6, 1], [6, 7, 2]].map(([a, b, order]) => ({ a, b, order }));
    const swap = [0, 1, 5, 6, 7, 2, 3, 4], q = swap.flatMap((j) => p.slice(3 * j, 3 * j + 3));
    expect(equivalentForm({ atoms, bonds: bonds.map((b) => ({ ...b, order: 1 })) }, p, q)).not.toBeNull();
    expect(equivalentForm({ atoms, bonds }, p, q)).toBeNull();
  });

  it('adds a form the search missed to its conformer, once', () => {
    // four carbons, the last above or below the plane of the others: mirror images (made-up geometry)
    const at = (z: number) => [0, 0, 0, 1.5, 0, 0, 2.0, 1.4, 0, 2.5, 0.9 + 1, z];
    const atoms = [0, 1, 2, 3].map(() => ({ z: 6 }));
    const out = mergeConformers(atoms, [{ xyz: at(1.3), energy: 0 }], [{ xyz: at(-1.3), energy: 0 }, { xyz: at(-1.3), energy: 0 }]);
    expect(out).toHaveLength(1);
    expect(out[0].degeneracy).toBe(2);
  });
});

describe('undo with a diagram selected', () => {
  const editorWith = (doc: Doc): Editor => {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.paused = true;
    return ed;
  };
  const energy: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS‡', g: 20 }, { label: 'P', g: -4 }] }] };

  it.each([['an MO diagram', 'mo'], ['a TLC plate', 'tlc'], ['an energy diagram', 'energy']] as const)('keeps %s selected as one object', (_name, kind) => {
    const doc = new Doc(), ed = editorWith(doc);
    if (kind === 'energy') ed.putEnergyDiagram(energy, { x: 300, y: 300 });
    else ed.putPlateAt(newPlate(kind, doc.style.bondLength), { x: 300, y: 300 });
    const frame = [...doc.shapes.values()].find((s) => s.plate ?? s.energy)!.id;
    const one = () => [[...ed.sel.shapes], ed.sel.captions.size, ed.sel.arrows.size, ed.sel.atoms.size];
    expect(one()).toEqual([[frame], 0, 0, 0]);
    ed.nudge(10, 0);
    ed.undo();
    expect(one()).toEqual([[frame], 0, 0, 0]);
    ed.redo();
    expect(one()).toEqual([[frame], 0, 0, 0]);
  });

  it('still selects loose shapes and structures moved with the diagram', () => {
    const doc = new Doc(), ed = editorWith(doc);
    let atom = 0;
    doc.edit('scene', () => { atom = doc.addAtom(900, 900).id; });
    ed.putPlateAt(newPlate('mo', doc.style.bondLength), { x: 300, y: 300 });
    const frame = [...doc.shapes.values()].find((s) => s.plate)!.id;
    ed.sel.atoms.add(atom);
    ed.nudge(10, 0);
    ed.undo();
    expect([[...ed.sel.shapes], [...ed.sel.atoms], ed.sel.captions.size]).toEqual([[frame], [atom], 0]);
  });
});

describe('MO diagrams', () => {
  const L = 14.4;
  const open = (editing: PlateData | null = null) => {
    const pending = askMo(editing, L);
    const dlg = document.querySelector<HTMLDialogElement>('dialog.mo-dialog')!;
    const pick = (v: string) => { const p = dlg.querySelector<HTMLSelectElement>('select[name=preset]')!; expect([...p.options].map((o) => o.value)).toContain(v); p.value = v; p.dispatchEvent(new Event('change', { bubbles: true })); };
    const done = () => { dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return pending; };
    return { dlg, pick, done };
  };

  it('are inserted tall enough for a ready-made molecule picked in the window, and back at their own height after it', async () => {
    const mols = MO_MOLECULES.map((m) => m.id);
    for (const id of mols) {
      const w = open();
      const v = [...w.dlg.querySelectorAll<HTMLOptionElement>('select[name=preset] option')].map((o) => o.value).find((o) => o === id || o.endsWith(`:${id}`));
      expect(v, id).toBeDefined();
      w.pick(v!);
      const out = (await w.done())!;
      expect(out.mo!.molecule).toBe(id);
      expect(out.h).toBeGreaterThanOrEqual(22 * L - 1);
      expect(moOverlaps(out.mo!, out.w / L, out.h / L)).toEqual([]);
    }
    const w = open();
    w.pick('H,H');
    expect((await w.done())!.h).toBeLessThan(15 * L);
  });

  it('leave room for every pair of electrons under the level above, whichever two atoms are picked', () => {
    const bad: string[] = [];
    for (const p of MO_DIATOMIC_PRESETS) bad.push(...moOverlaps(fromAtoms(p.left, p.right), 15, 12).map((x) => `${p.id}: ${x}`));
    for (const a of MO_ATOMS) for (const b of MO_ATOMS) bad.push(...moOverlaps(fromAtoms(a.id, b.id), 15, 12).map((x) => `${a.id}-${b.id}: ${x}`));
    expect(bad).toEqual([]);
  }, 60000);

  it('print no two names on each other in any ready-made molecule or d-orbital splitting', () => {
    const bad: string[] = [];
    for (const m of MO_MOLECULES) bad.push(...moOverlaps(fromMolecule(m.id)!, 15, moleculeHeight(L) / L).map((x) => `${m.id}: ${x}`));
    for (const p of DSPLIT_PRESETS) bad.push(...moOverlaps(fromDSplitPreset(p.id)!, 15, 11).map((x) => `${p.id}: ${x}`));
    for (const g of D_GEOMETRIES) for (const spin of ['high', 'low'] as const) bad.push(...moOverlaps(fromDSplit({ geometry: g.id, ion: 'Co^{3+}', d: 6, spin, label: g.delta, arrow: true, readouts: true }), 15, 11).map((x) => `${g.id} ${spin}: ${x}`));
    expect(bad).toEqual([]);
  });
});

describe('the key of an energy diagram', () => {
  const key = (names: string[]) => {
    const doc = new Doc();
    const d: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120, paths: names.map((name, i) => ({ name, color: ['#000000', '#cc0000', '#0000cc'][i], points: [{ label: 'A', g: 0 }, { label: 'B', g: 10 + i }] })) };
    doc.edit('draw', () => { drawEnergy(doc, plainMeasure(doc), d, { x: 0, y: 0 }); });
    const texts = [...doc.captions.values()].map((c) => c.runs.map((r) => r.text).join(''));
    return { texts, names: d.paths.map((p) => p.name) };
  };
  it('numbers the routes that have no name', () => {
    const two = key(['', '  ']);
    expect(two.texts).toEqual(expect.arrayContaining(['Route 1', 'Route 2']));
    expect(two.texts).not.toContain('pathway');
    // (the number is only drawn, not written into the route's name)
    expect(two.names).toEqual(['', '  ']);
    expect(key(['catalyzed', '']).texts).toEqual(expect.arrayContaining(['catalyzed', 'Route 2']));
  });
});

describe('ready-made catalytic cycles', () => {
  it('print no name on another name or an arrow', () => {
    const bad: string[] = [];
    for (const p of CYCLE_PRESETS) for (const names of ['full', 'short', 'none'] as CycleLook['names'][]) for (const reagentArrows of [true, false]) for (const anticlockwise of [true, false]) {
      bad.push(...cycleOverlaps(p.spec, { names, reagentArrows, anticlockwise } as CycleLook).map((x) => `${p.id} ${names}: ${x}`));
    }
    expect(bad).toEqual([]);
  }, 60000);

  it('have the name of every loop in its middle', () => {
    for (const p of CYCLE_PRESETS) {
      const doc = new Doc(), m = plainMeasure(doc);
      buildCycle(doc, m, p.spec, { names: 'full', reagentArrows: true }, { x: 300, y: 300 });
      const at = (text: string) => [...doc.captions.values()].filter((c) => c.runs.map((r) => r.text).join('') === chemRuns(text).map((r) => r.text).join('')).map((c) => { const b = m.captionBox(c); return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }; });
      for (const loop of p.spec.loops.filter((l) => l.middle && l.middle !== l.stations[0])) {
        // much nearer the middle of the loop's own species than they are
        const s = loop.stations.flatMap(at), c = at(loop.middle).at(-1)!;
        const o = { x: s.reduce((x, q) => x + q.x, 0) / s.length, y: s.reduce((y, q) => y + q.y, 0) / s.length };
        expect(Math.hypot(c.x - o.x, c.y - o.y), `${p.id}: ${loop.middle}`).toBeLessThan(0.5 * Math.min(...s.map((q) => Math.hypot(q.x - o.x, q.y - o.y))));
      }
    }
  });
});

describe('pairing the atoms of a condensation', () => {
  /** Numbers from 0 to 1, the same ones for the same seed (mulberry32). */
  const seeded = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const order = (n: number, random: () => number) => { const l = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
  /** The molecule with its atoms and bonds in another order, laid out again from that order. */
  const shuffled = (block: string, random: () => number): string => {
    const l = block.split('\n'), na = parseInt(l[3].slice(0, 3)), nb = parseInt(l[3].slice(3, 6));
    const atoms = order(na, random), at = new Map(atoms.map((old, i) => [old + 1, i + 1])), n3 = (n: number) => String(n).padStart(3);
    const bonds = order(nb, random).map((i) => { const b = l[4 + na + i], ends = [at.get(parseInt(b.slice(0, 3)))!, at.get(parseInt(b.slice(3, 6)))!]; if (random() < 0.5) ends.reverse(); return n3(ends[0]) + n3(ends[1]) + b.slice(6); });
    // (a charge line counts atoms too: a nitro group's M  CHG)
    const props = l.slice(4 + na + nb).map((x) => (x.startsWith('M  CHG') ? x.slice(0, 9) + x.slice(9).trim().split(/\s+/).map(Number).map((n, i) => String(i % 2 ? n : at.get(n)).padStart(4)).join('') : x));
    const mol = RDKit.get_mol([...l.slice(0, 4), ...atoms.map((i) => l[4 + i]), ...bonds, ...props].join('\n'));
    mol.set_new_coords(true);
    const out = mol.get_molblock();
    mol.delete();
    return out;
  };
  /** The structures of a SMILES side by side in a drawing; the atoms of each in the order written. */
  const draw = (doc: Doc, smiles: string[], x0: number, random?: () => number) => {
    let x = x0;
    return smiles.map((s) => {
      const mol = RDKit.get_mol(s), lines = (random ? shuffled(mol.get_molblock(), random) : mol.get_molblock()).split('\n');
      mol.delete();
      const L = doc.style.bondLength / 1.5, na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6));
      const ids: number[] = [];
      for (let i = 0; i < na; i++) {
        const l = lines[4 + i], el = l.slice(31, 34).trim();
        ids.push(doc.addAtom(x + parseFloat(l.slice(0, 10)) * L, -parseFloat(l.slice(10, 20)) * L, el === 'O' ? 8 : el === 'N' ? 7 : el === 'P' ? 15 : el === 'Cl' ? 17 : 6).id);
      }
      for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2 | 3); }
      x += 150;
      return ids;
    });
  };
  const pair = (from: string[], to: string[], pairs?: (a: number[][], b: number[][]) => [string, string][], random?: () => number) => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    let a: number[][] = [], b: number[][] = [];
    doc.edit('build', () => { a = draw(doc, from, 0, random); b = draw(doc, to, 1000, random); });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const got = resolve(pairs ? { pairs: pairs(a, b) } : {}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r));
    return { doc, a, b, to: (id: number) => Number(got.nmap.get(String(id))), size: got.nmap.size };
  });

  // The alcohol's oxygen, not the acid's, ends up in the ester: Roberts and Urey, J. Am. Chem. Soc. 1938, 60, 2391.
  // (no source needed: the two esters are drawn as input, the products of the reaction the test pairs)
  it.each([
    ['methanol', 'CO', 'COC(=O)c1ccccc1', 11],
    ['ethanol', 'CCO', 'CCOC(=O)c1ccccc1', 12],
  ])('keeps the whole of %s in the ester of benzoic acid', (_name, alcohol, ester, n) => {
    const { a, b, to, size } = pair(['OC(=O)c1ccccc1', alcohol], [ester, 'O']);
    expect(size).toBe(n);
    a[1].forEach((id, i) => expect(to(id)).toBe(b[0][i]));
    // the acid's OH leaves as water
    expect([to(a[0][0]), to(a[0][2])]).toContain(b[1][0]);
  });

  it('breaks the acid\'s C–O bond, not the alcohol\'s, when the water is not drawn', () => {
    const { a, b, to, size } = pair(['OC(=O)c1ccccc1', 'CO'], ['COC(=O)c1ccccc1']);
    a[1].forEach((id, i) => expect(to(id)).toBe(b[0][i]));
    expect(size).toBe(10);
    // (a phenol keeps its oxygen: anisole from phenol and methanol)
    const phenol = pair(['Oc1ccccc1', 'CO'], ['COc1ccccc1']);
    expect(phenol.to(phenol.a[0][0])).toBe(phenol.b[0][1]);
  });

  // An acid or its chloride gives up its own C–O or C–Cl bond, and the phenol, alcohol or amine keeps its oxygen or
  // nitrogen (acyl substitution: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 10), whatever is drawn beside the product.
  // (no source needed: the products are drawn as input)
  const ACYL: [name: string, acyl: string, other: string, product: string, byproduct: string][] = [
    ['acetic acid and phenol', 'OC(=O)C', 'Oc1ccccc1', 'CC(=O)Oc1ccccc1', 'O'],
    ['benzoic acid and 4-nitrophenol', 'OC(=O)c1ccccc1', 'Oc1ccc(N(=O)=O)cc1', 'O=C(Oc1ccc(N(=O)=O)cc1)c1ccccc1', 'O'],
    ['acetic acid and 4-methylphenol', 'CC(=O)O', 'Cc1ccc(O)cc1', 'CC(=O)Oc1ccc(C)cc1', 'O'],
    ['benzoic acid and methanol', 'OC(=O)c1ccccc1', 'CO', 'COC(=O)c1ccccc1', 'O'],
    ['acetic acid and ethanol', 'CC(=O)O', 'CCO', 'CCOC(C)=O', 'O'],
    ['acetic acid and benzyl alcohol', 'CC(=O)O', 'OCc1ccccc1', 'CC(=O)OCc1ccccc1', 'O'],
    ['acetic acid and 2-propanol', 'CC(=O)O', 'CC(C)O', 'CC(C)OC(C)=O', 'O'],
    ['acetyl chloride and phenol', 'CC(=O)Cl', 'Oc1ccccc1', 'CC(=O)Oc1ccccc1', 'Cl'],
    ['acetyl chloride and ethanol', 'CC(=O)Cl', 'CCO', 'CCOC(C)=O', 'Cl'],
    ['acetic acid and aniline', 'CC(=O)O', 'Nc1ccccc1', 'CC(=O)Nc1ccccc1', 'O'],
    ['benzoic acid and methylamine', 'OC(=O)c1ccccc1', 'CN', 'CNC(=O)c1ccccc1', 'O'],
    ['acetyl chloride and aniline', 'CC(=O)Cl', 'Nc1ccccc1', 'CC(=O)Nc1ccccc1', 'Cl'],
  ];
  for (const [name, acyl, other, product, byproduct] of ACYL) {
    it.each([['with', true], ['without', false]] as const)(`${name}: the acyl group's bond breaks, %s the byproduct drawn`, (_w, drawn) => {
      for (const first of [0, 1]) {
        const { doc, a, b, to } = pair(first ? [other, acyl] : [acyl, other], drawn ? [product, byproduct] : [product]);
        const mine = a[1 - first];
        // the phenol, alcohol or amine is whole in the product, every bond of it
        for (const id of mine) expect(b[0], `${first} ${doc.atoms.get(id)!.z}`).toContain(to(id));
        for (const bond of doc.bonds.values()) if (mine.includes(bond.a1)) expect(doc.bondBetween(to(bond.a1), to(bond.a2))).toBeTruthy();
      }
    });
  }

  // Whichever way each molecule is drawn and its atoms numbered, the bond that breaks is the same: `keeps` is the
  // reactant whole in the product, and the other one loses its leaving group.
  const more: typeof ACYL = [
    ['acetic acid and methanol', 'CC(=O)O', 'CO', 'CC(=O)OC', 'O'],
    ['acetic acid and 1-propanol', 'CC(=O)O', 'CCCO', 'CC(=O)OCCC', 'O'],
    ['propanoic acid and 1-propanol', 'CCC(=O)O', 'CCCO', 'CCC(=O)OCCC', 'O'],
    ['acetic anhydride and phenol', 'CC(=O)OC(C)=O', 'Oc1ccccc1', 'CC(=O)Oc1ccccc1', 'CC(=O)O'],
    ['acetic anhydride and ethanol', 'CC(=O)OC(C)=O', 'CCO', 'CC(=O)OCC', 'CC(=O)O'],
    ['ethyl acetate and methanol (transesterification)', 'CC(=O)OCC', 'CO', 'CC(=O)OC', 'CCO'],
    ['ethyl acetate and water (hydrolysis)', 'CC(=O)OCC', 'O', 'CC(=O)O', 'CCO'],
    ['ethyl acetate and ammonia', 'CC(=O)OCC', 'N', 'CC(=O)N', 'CCO'],
    // a tertiary alcohol loses its OH as the cation, and the acid stays whole (Clayden, ch. 15)
    ['2-methylpropan-2-ol and acetic acid', 'CC(C)(C)O', 'CC(=O)O', 'CC(=O)OC(C)(C)C', 'O'],
  ];
  it.each([...ACYL, ...more])('%s: the same bond breaks in every drawing and atom order', (_name, acyl, other, product, byproduct) => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const first = seed % 2, drawn = seed % 4 < 2;
      const { doc, a, b, to } = pair(first ? [other, acyl] : [acyl, other], drawn ? [product, byproduct] : [product], undefined, seeded(seed));
      const mine = a[1 - first];
      const whole = mine.every((id) => b[0].includes(to(id))) && [...doc.bonds.values()].every((bond) => !mine.includes(bond.a1) || !!doc.bondBetween(to(bond.a1), to(bond.a2)));
      const gone = !drawn || a[first].filter((id) => b[1].includes(to(id))).length === b[1].length;
      if (!whole || !gone) wrong.push(`seed ${seed}${first ? ', the other way round' : ''}${drawn ? '' : ', no byproduct'}`);
    }
    expect(wrong).toEqual([]);
  });

  it('closes a lactone by the acid\'s C–O bond, whichever way it is drawn', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const { doc, a, b, to } = pair(['OCCCC(=O)O'], ['O=C1CCCO1', 'O'], undefined, seeded(seed));
      const left = a[0].find((id) => to(id) === b[1][0])!;
      const c = doc.neighbors(left);
      // (the OH on the carbon that has the C=O)
      expect(c.length === 1 && doc.neighbors(c[0].id).filter((x) => x.z === 8).length, `seed ${seed}`).toBe(2);
    }
  });

  it('keeps the phenol\'s oxygen, not the alcohol\'s, in a Mitsunobu ether', () => {
    // Mitsunobu, Synthesis 1981, 1: the alcohol's oxygen leaves on phosphorus
    const { a, b, to } = pair(['Oc1ccccc1', 'CO', 'CP(C)C'], ['COc1ccccc1', 'CP(C)(C)=O']);
    expect(to(a[0][0])).toBe(b[0][1]);
    expect(b[0]).not.toContain(to(a[1][1]));
  });

  it('gives the phosphine oxide the alcohol\'s oxygen in a Mitsunobu reaction', () => {
    // The alcohol's C–O bond breaks and its oxygen leaves on phosphorus: Mitsunobu, Synthesis 1981, 1.
    const { a, b, to } = pair(['OC(=O)c1ccccc1', 'CO', 'CP(C)C'], ['COC(=O)c1ccccc1', 'CP(C)(C)=O']);
    const acidO = [a[0][0], a[0][2]].map(to), P = b[1][1];
    expect(acidO.sort()).toEqual([b[0][1], b[0][3]].sort());
    expect(to(a[2][1])).toBe(P);
  });

  it('leaves a pair chosen by hand as it was chosen', () => {
    // the methanol oxygen put by hand on the water
    const { a, b, to } = pair(['OC(=O)c1ccccc1', 'CO'], ['COC(=O)c1ccccc1', 'O'], (x, y) => [[String(x[1][1]), String(y[1][0])]]);
    expect(to(a[1][1])).toBe(b[1][0]);
  });
});

describe('where panes open', () => {
  const area = { x1: 0, y1: 0, x2: 1389, y2: 700 };
  const style = { x1: 1080, y1: 65, x2: 1380, y2: 290 };

  it('puts a diagram\'s quick card on the side with no toolbox over it', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('put', () => { id = doc.addShape({ kind: 'rect', x1: 888, y1: 210, x2: 1072, y2: 450, plate: newPlate('tlc', 14.4) } as never).id; });
    const pane = new DiagramPane({
      doc: () => doc, shown: () => true, selected: () => id, screenRect: (r: typeof area) => r, area: () => area, taken: () => [style],
      edit: noop, restyleEnergy: noop, restylePlate: noop, restyleNewman: noop, restyleDiagram: noop,
    } as unknown as ConstructorParameters<typeof DiagramPane>[0]);
    pane.refresh();
    const el = document.querySelector<HTMLElement>('.diagram-pane:not([hidden])')!;
    expect(parseFloat(el.style.left)).toBeLessThan(888 - 200);
    pane.hide();
  });

  it('opens a floating pane below the ribbon when the button for it is not showing', () => {
    const hidden = document.createElement('button'), box = new FloatBox('Example', noop);
    document.body.append(hidden);
    box.show(hidden); // (nothing has a size here, as a button in a closed menu has none)
    expect(parseFloat(box.el.style.top)).toBeGreaterThanOrEqual(120);
    expect(parseFloat(box.el.style.left)).toBeGreaterThan(window.innerWidth / 2);
    const shown = document.createElement('button'), under = new FloatBox('Example', noop);
    shown.getBoundingClientRect = () => ({ left: 300, right: 340, top: 40, bottom: 60, width: 40, height: 20, x: 300, y: 40 }) as DOMRect;
    under.show(shown);
    expect(under.el.style.top).toBe('66px');
  });
});

describe('the look of two controls', () => {
  it('shows which spin is on on the d-Orbital Splitting quick card', () => {
    const rule = /\.diagram-pane \.dp-seg button\[aria-checked='true'\] \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('background: var(--accent-soft)');
    expect(rule).toContain('color: var(--accent)');
  });

  it('keeps the Crystal Structure settings inside their column', () => {
    // (a fieldset is by default at least as wide as its widest row: the column cut that off)
    expect(/\.crystal-side fieldset \{([^}]*)\}/.exec(css)?.[1]).toContain('min-width: 0');
    expect(Number(/\.crystal-side \{ width: (\d+)px/.exec(css)?.[1])).toBeGreaterThanOrEqual(248);
  });
});

describe('the icon list and a cropped equation', () => {
  it('keeps a formula, abbreviation or isotope in brackets as words, before and after the icons are loaded', async () => {
    const words = ['[THF] Solvent', '[CO2] Gas', '[DMSO] Solvent', '[18F]FDG', '[NH4] salt', '[Pd] catalyst', '[PdCl2] catalyst'];
    const check = () => {
      for (const t of words) {
        expect(lineParts(t), t).toEqual({ level: 0, text: t });
        expect(readRow({ level: 0, label: t }, 'icon-list'), t).toMatchObject({ icon: null, words: t });
        expect(setItemText(t, 1, 'New'), t).toBe('New');
      }
      expect(lineParts('[flask] Synthesis')).toEqual({ level: 0, text: 'Synthesis', icon: 'icon:flask' });
      expect(readRow({ level: 0, label: '[Flask] Synthesis' }, 'icon-list')).toMatchObject({ icon: 'flask', words: 'Synthesis' });
    };
    check();
    await loadIcons();
    check();
    expect(lineParts('[nosuchicon] Synthesis').text).toBe('[nosuchicon] Synthesis');
  });

  it('draws a cropped equation at its whole size, cut to the box', () => {
    const calls: [string, number[]][] = [];
    const rec = new Proxy({ canvas: {} } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : k === 'getTransform' ? () => ({ a: 1, b: 0 }) : (...a: number[]) => { calls.push([k, a]); }), has: (_t, k) => k !== 'picture', set: () => true });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas')) as unknown as { drawPicture(c: unknown, s: unknown, x: number, y: number, w: number, h: number): void };
    const math = { tex: 'E=mc^2', size: 12 };
    const scale = (crop: object | undefined, w: number) => { calls.length = 0; r.drawPicture(rec, { kind: 'picture', x1: 0, y1: 0, x2: w, y2: 40, math, ...(crop ? { crop } : {}) }, 0, 0, w, 40); return { k: calls.find((c) => c[0] === 'scale')![1], clip: calls.some((c) => c[0] === 'clip') }; };
    const whole = scale(undefined, 100), half = scale({ l: 0.5, t: 0, r: 0, b: 0 }, 50);
    expect(whole.k[0]).toBeGreaterThan(0);
    expect(half.k).toEqual(whole.k);
    expect(half.clip).toBe(true);
    expect(whole.clip).toBe(false);
  });
});

describe('a table pasted into the R-Group Table', () => {
  it('keeps a first compound numbered S', () => {
    expect(isHeader(['S', 'Ar'], ['Ar'], 0)).toBe(false);
    expect(isHeader(['No.', 'Ar'], ['Ar'], 0)).toBe(true);
  });
});
