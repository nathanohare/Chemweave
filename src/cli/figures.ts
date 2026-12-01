// Figure objects for the command line and the MCP server: TLC plates, gels, MO diagrams, energy
// diagrams, torsional energy charts, Newman projections, crystal structures, equations and charts,
// made from simple settings with the same model code the app's Insert commands use (src/design/,
// src/chem/), so a file made here holds the same objects as one drawn in the app. Also the chiral
// flag and enhanced stereo groups of a structure (Chemistry ▸ Chiral Flag, Chemistry ▸ Stereo Group).
//
// Everything here runs without a window: text is measured with the widths the app's pictures use
// (Arial's published widths), and 3-D models come from OpenChemLib's MMFF94s+ force field, as in
// the app. What needs the desktop app (xTB) is refused with a plain reason.

import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Doc, type Shape, type ShapeMath, type EnhancedStereo } from '../model';
import type { Measure } from '../editor/arrange';
import { Renderer, withMeasure } from '../render/renderer';
import { cliMeasure } from './png-fonts';
import { recordPicture } from '../render/picture';
import { shapeBox } from '../objects';
import { VectorContext, itemBounds } from '../render/vector';
import { itemsToSvg } from '../render/svg';
import { dataUrl, fromDataUrl } from '../render/images';
import { newPlate, putPlate, TLC_LOOKS, GEL_LOOKS, LADDERS, spotColorHex, type PlateData, type PlateLane } from '../design/plates';
import { fromAtoms, fromMolecule, MO_ATOMS, MO_MOLECULES, toRelative, type MoLevel, type MoSpec, type MoColumn } from '../design/mo';
import { putEnergy, ENERGY_DEFAULTS, ENERGY_PRESETS, PATH_COLOURS, type EnergyData, type EnergyPath } from '../design/energy';
import { putTorsion, TORSION_DEFAULTS, type TorsionData } from '../design/torsion';
import { putNewman, structureKey, NEWMAN_LOOK, type NewmanData } from '../design/newman';
import { newmanView, sameAtomOrder, norm360, norm180, torsion as dihedralOf, type NewmanGroup, type NewmanMol } from '../chem/newman';
import { fitProfile, extrema } from '../chem/torsion-profile';
import { readCif } from '../chem/cif';
import { CrystalError } from '../chem/crystal';
import { crystalFromBlock } from '../ui/crystal-dialog';
import { addChiralFlag, structureFlag, type ChiralFlag } from '../chem/chiral-flag';
import { toMolfile } from '../chem/molfile';
import { addMolfile } from '../io/chem-formats';
import { shapeMathSize, shapeMathPicture } from '../deck/equation';
import { Workbook } from '../sheet/workbook';
import { chartFromRange, type ChartKind } from '../sheet/chart';
import { PX_PER_PT, sampleCells, type ChartBox } from '../sheet/chart-box';
import { paintChartBox } from '../render/chart-box-paint';
import { readStructureText } from './ops';
import { ask, installDom } from './engine';
import { svgPng } from './png';

type Args = Record<string, unknown>;

/** The figure types made here, with what each is (for the tools' descriptions and `chemweave figure --help`). */
export const FIGURE_TYPES = [
  { type: 'tlc', about: 'TLC plate: lanes of spots by Rf, a stain, and the eluent written under it' },
  { type: 'gel', about: 'Electrophoresis gel: lanes of bands by size, a marker lane, and a dye' },
  { type: 'mo', about: 'MO diagram: two atoms, a ready-made molecule, or levels given one by one' },
  { type: 'energy', about: 'Reaction energy diagram: species and their energies, on one or more pathways' },
  { type: 'torsion', about: 'Torsional energy chart of a bond from SMILES (MMFF94s+ relaxed scan)' },
  { type: 'newman', about: 'Newman (or sawhorse) projection of a bond from SMILES, with the structure it shows' },
  { type: 'crystal', about: 'Crystal structure from a CIF file or its text' },
  { type: 'equation', about: 'Equation from LaTeX' },
  { type: 'chart', about: 'Chart (column, bar, line, scatter, pie and others) from a table of data' },
] as const;

export type FigureType = (typeof FIGURE_TYPES)[number]['type'];

export const isFigureType = (t: string): t is FigureType => FIGURE_TYPES.some((f) => f.type === t);

/**
 * Where to draw a figure so its frame's top left corner lands on `corner`: drawn once on a page of
 * its own (as the app's previews are) to see how far its frame reaches past the point it is drawn at.
 */
function framedAt(doc: Doc, corner: { x: number; y: number }, put: (d: Doc, m: Measure, at: { x: number; y: number }) => number): { x: number; y: number } {
  const tmp = new Doc();
  tmp.style = { ...doc.style };
  tmp.textStyles = doc.textStyles;
  let id = 0;
  withHeadlessMeasure(tmp, (m) => tmp.bulk(() => { id = put(tmp, m, { x: 0, y: 0 }); }));
  const s = tmp.shapes.get(id);
  if (!s) return corner;
  const b = shapeBox(s);
  return { x: corner.x - b.x1, y: corner.y - b.y1 };
}

/** What adding a figure did: the new object's id, its kind as the drawing keeps it, and notes. */
export interface Added { id: number; kind: string; notes: string[] }

// ------------------------------------------------------------------ measuring text without a window

// The recording renderer never draws on screen, so it gets stand-in canvases (as render/picture.ts).
const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;

/**
 * Run `fn` with a way of measuring the drawing's text and labels in the fonts the command line's
 * pictures are drawn in (png-fonts.ts), as every picture format here measures them.
 */
export function withHeadlessMeasure<T>(doc: Doc, fn: (m: Measure) => T): T {
  installDom();
  const r = new Renderer(noCanvas, noCanvas);
  r.showWarnings = false;
  return withMeasure(cliMeasure, () => {
    r.invalidate(doc);
    const m: Measure = { atomBoxes: (a) => r.atomInfo(doc, a).boxes, captionBox: (c) => r.captionBox(c), bondSide: (b) => r.doubleSide(doc, b) };
    return fn(m);
  });
}

// ------------------------------------------------------------------ reading the settings

const num = (v: unknown, what: string, lo = -Infinity, hi = Infinity): number => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) {
    throw new Error(`"${what}" must be a number${lo > -Infinity && hi < Infinity ? ` from ${lo} to ${hi}` : lo > -Infinity ? ` of at least ${lo}` : ''}, not ${JSON.stringify(v)}.`);
  }
  return n;
};
const optNum = (v: unknown, what: string, d: number, lo = -Infinity, hi = Infinity): number => (v === undefined || v === null || v === '' ? d : num(v, what, lo, hi));
const text = (v: unknown, d = ''): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : d);
const flag = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const list = (v: unknown, what: string): unknown[] => {
  if (!Array.isArray(v)) throw new Error(`"${what}" must be a list.`);
  return v;
};
const obj = (v: unknown): v is Args => !!v && typeof v === 'object' && !Array.isArray(v);
const choice = <T extends string>(v: unknown, what: string, ok: readonly T[], d: T): T => {
  if (v === undefined || v === null || v === '') return d;
  const s = String(v).toLowerCase();
  const hit = ok.find((o) => o.toLowerCase() === s);
  if (!hit) throw new Error(`"${what}" must be one of ${ok.join(', ')}, not ${JSON.stringify(v)}.`);
  return hit;
};
/** A size in points (a figure's width or height), within reason. */
const size = (v: unknown, what: string, d: number): number => Math.round(optNum(v, what, d, 20, 5000) * 100) / 100;

// ------------------------------------------------------------------ where a new figure goes

/** The drawing's extent, or null when it is empty. */
function extent(doc: Doc): { x1: number; y1: number; x2: number; y2: number } | null {
  if (!doc.atoms.size && !doc.captions.size && !doc.arrows.size && !doc.shapes.size) return null;
  return recordPicture(doc, 0, undefined, cliMeasure)?.box ?? null;
}

/**
 * The top left corner for a new figure: `at` when given ({"x", "y"} in points), else half an inch
 * in from the page's corner below what is drawn already, as a pasted drawing goes.
 */
function cornerFor(doc: Doc, at: unknown): { x: number; y: number } {
  if (obj(at)) return { x: num(at.x, 'at.x', -1e5, 1e5), y: num(at.y, 'at.y', -1e5, 1e5) };
  if (at !== undefined && at !== null) throw new Error('"at" must be {"x": number, "y": number}, in points.');
  const b = extent(doc);
  return { x: 36, y: b ? b.y2 + 2 * doc.style.bondLength : 36 };
}

// ------------------------------------------------------------------ TLC plates and gels

/** One lane's spots or bands as the window types them ("0.45, 0.2 faint streak"), from a list or text. */
function marksText(lane: Args, key: 'spots' | 'bands'): string {
  if (typeof lane.marks === 'string') return lane.marks;
  const items = lane[key] ?? lane.marks;
  if (items === undefined) return '';
  if (typeof items === 'string') return items;
  return list(items, key).map((s, i) => {
    if (typeof s === 'number' || typeof s === 'string') return String(num(s, `${key}[${i}]`, 0));
    if (!obj(s)) throw new Error(`Each of "${key}" is a number or {"${key === 'spots' ? 'rf' : 'size'}": number, ...}.`);
    const at = num(s.rf ?? s.size ?? s.at, `${key}[${i}].${key === 'spots' ? 'rf' : 'size'}`, 0);
    const words: string[] = [String(at)];
    const strength = choice(s.strength, `${key}[${i}].strength`, ['normal', 'faint', 'strong'], 'normal');
    if (strength !== 'normal') words.push(strength);
    const sz = choice(s.spot_size ?? s.width, `${key}[${i}].spot_size`, ['normal', 'small', 'large'], 'normal');
    if (sz !== 'normal') words.push(sz);
    if (s.streak === true) words.push('streak');
    if (typeof s.color === 'string' && s.color.trim()) {
      const c = s.color.trim().toLowerCase();
      if (!spotColorHex(c) && !/^#[0-9a-f]{6}$/.test(c)) throw new Error(`"${s.color}" is not a spot color: give a word (red, blue, purple…) or #rrggbb.`);
      words.push(c);
    }
    return words.join(' ');
  }).join(', ');
}

function plateOf(kind: 'tlc' | 'gel', p: Args, L: number): { data: PlateData; notes: string[] } {
  const d = newPlate(kind, L);
  const notes: string[] = [];
  if (p.lanes !== undefined) {
    const lanes = list(p.lanes, 'lanes');
    if (!lanes.length || lanes.length > 40) throw new Error('"lanes" needs 1 to 40 lanes.');
    d.lanes = lanes.map((l, i): PlateLane => {
      if (!obj(l)) throw new Error(`Lane ${i + 1} must be {"label": ..., "${kind === 'tlc' ? 'spots' : 'bands'}": [...]}.`);
      const lane: PlateLane = { label: text(l.label, String(i + 1)), marks: marksText(l, kind === 'tlc' ? 'spots' : 'bands') };
      if (kind === 'gel' && l.ladder !== undefined && l.ladder !== false) {
        lane.ladder = true;
        // a marker named by its id starts from its sizes
        const named = typeof l.ladder === 'string' ? LADDERS.find((x) => x.id === l.ladder) : undefined;
        if (typeof l.ladder === 'string' && !named) throw new Error(`"${l.ladder}" is not a marker here: ${LADDERS.map((x) => x.id).join(', ')}.`);
        if (named && !lane.marks) { lane.marks = named.sizes.join(', '); d.unit = named.unit; }
      }
      return lane;
    });
  }
  const looks = kind === 'tlc' ? TLC_LOOKS : GEL_LOOKS;
  d.look = choice(p.stain ?? p.dye ?? p.look, kind === 'tlc' ? 'stain' : 'dye', looks.map((x) => x.id), d.look);
  if (kind === 'tlc') {
    d.note = text(p.solvent ?? p.eluent ?? p.note, d.note);
    d.rf = flag(p.show_rf, d.rf);
    d.lines = flag(p.lines, d.lines);
  } else {
    d.note = text(p.note, d.note);
    d.unit = choice(p.unit, 'unit', ['bp', 'kb', 'kDa'], d.unit);
    d.sizes = flag(p.show_sizes, d.sizes);
  }
  d.labels = flag(p.show_labels, d.labels);
  d.w = size(p.width, 'width', d.w);
  d.h = size(p.height, 'height', d.h);
  if (kind === 'tlc') {
    for (const [i, l] of d.lanes.entries()) for (const part of l.marks.split(/[,;]/)) {
      const rf = parseFloat(part);
      if (Number.isFinite(rf) && rf > 1) notes.push(`lane ${i + 1}: Rf ${rf} is past the solvent front (Rf runs from 0 to 1)`);
    }
  }
  return { data: d, notes };
}

// ------------------------------------------------------------------ MO diagrams

function moOf(p: Args, L: number): { data: PlateData; notes: string[] } {
  const d = newPlate('mo', L);
  let spec: MoSpec | null;
  const electrons = p.electrons === undefined ? undefined : Math.round(num(p.electrons, 'electrons', 0, 200));
  if (typeof p.molecule === 'string') {
    spec = fromMolecule(p.molecule, electrons);
    if (!spec) throw new Error(`"${p.molecule}" is not a ready-made molecule here: ${MO_MOLECULES.map((m) => m.id).join(', ')}.`);
  } else if (p.levels !== undefined) {
    const levels = list(p.levels, 'levels').map((l, i): MoLevel => {
      if (!obj(l)) throw new Error(`Level ${i + 1} must be {"column", "label", "energy", ...}.`);
      const n = Math.round(optNum(l.orbitals ?? l.n, `levels[${i}].orbitals`, 1, 1, 5));
      return {
        column: choice(l.column, `levels[${i}].column`, ['left', 'middle', 'right'] as MoColumn[], 'middle'),
        label: text(l.label),
        e: num(l.energy ?? l.e, `levels[${i}].energy`),
        n,
        electrons: Math.round(optNum(l.electrons, `levels[${i}].electrons`, 0, 0, 2 * n)),
        ...(typeof l.from === 'string' && l.from.trim() ? { from: l.from.trim() } : {}),
      };
    });
    if (!levels.length) throw new Error('"levels" needs at least one level.');
    const titles = Array.isArray(p.titles) ? p.titles.map((t) => text(t)) : ['', '', ''];
    // (energies given in any units, such as eV: made 0 to 1 as the window keeps them)
    const relative = levels.every((l) => l.e >= 0 && l.e <= 1) && p.relative !== false;
    spec = { levels, titles: [titles[0] ?? '', titles[1] ?? '', titles[2] ?? ''], axis: flag(p.axis, true), rich: true, ...(relative ? { relative: true } : {}) };
    if (!relative) spec = toRelative(spec);
  } else {
    const atoms = Array.isArray(p.atoms) ? p.atoms : ['H', 'H'];
    if (atoms.length !== 2) throw new Error('"atoms" names two atoms, such as ["N", "N"] or ["C", "O"].');
    spec = fromAtoms(String(atoms[0]), String(atoms[1]), electrons, typeof p.mixing === 'boolean' ? p.mixing : undefined);
    if (!spec) throw new Error(`"atoms" must each be one of ${MO_ATOMS.map((a) => a.id).join(', ')}.`);
  }
  d.mo = { ...spec, labelBack: 'white', ...(typeof p.axis === 'boolean' ? { axis: p.axis } : {}) };
  d.w = size(p.width, 'width', d.w);
  d.h = size(p.height, 'height', d.h);
  return { data: d, notes: [] };
}

// ------------------------------------------------------------------ energy diagrams

function energyOf(p: Args, L: number): EnergyData {
  const pathOf = (x: unknown, i: number): EnergyPath => {
    const q = obj(x) ? x : {};
    const pts = list(q.levels ?? q.points ?? q.species, `paths[${i}].levels`).map((s, j) => {
      if (!obj(s)) throw new Error(`Each level is {"label": ..., "energy": number or null}.`);
      const g = s.energy === null || s.energy === undefined || s.energy === '' ? (s.g ?? null) : s.energy;
      return { label: text(s.label), g: g === null ? null : num(g, `paths[${i}].levels[${j}].energy`) };
    });
    if (!pts.length) throw new Error('A pathway needs at least one level.');
    return { name: text(q.name), color: text(q.color, PATH_COLOURS[i % PATH_COLOURS.length]), points: pts, ...(q.dash ? { dash: choice(q.dash, 'dash', ['solid', 'dashed', 'dotted'] as const, 'dashed') } : {}) };
  };
  // (nothing given: the window's Blank starting point, three species to fill in)
  const blank = p.paths === undefined && p.levels === undefined && p.species === undefined;
  const paths = blank ? structuredClone(ENERGY_PRESETS.find((x) => x.id === 'blank')!.data.paths)
    : p.paths !== undefined ? list(p.paths, 'paths').map(pathOf) : [pathOf({ levels: p.levels ?? p.species }, 0)];
  if (!paths.length) throw new Error('"paths" needs at least one pathway.');
  // every pathway as long as the longest (a pathway with nothing in a column has null there)
  const n = Math.max(...paths.map((x) => x.points.length));
  for (const x of paths) while (x.points.length < n) x.points.push({ label: '', g: null });
  return {
    ...ENERGY_DEFAULTS,
    paths,
    quantity: text(p.quantity, 'ΔG'),
    unit: text(p.unit, 'kcal/mol'),
    style: choice(p.style, 'style', ['levels', 'curve'], ENERGY_DEFAULTS.style),
    values: flag(p.show_values, ENERGY_DEFAULTS.values),
    digits: Math.round(optNum(p.digits, 'digits', ENERGY_DEFAULTS.digits, 0, 4)),
    axis: flag(p.axis, ENERGY_DEFAULTS.axis),
    barrier: flag(p.barrier, ENERGY_DEFAULTS.barrier),
    ...(typeof p.overall === 'boolean' ? { overall: p.overall } : {}),
    ...(typeof p.theory === 'string' && p.theory.trim() ? { theory: p.theory.trim() } : {}),
    w: size(p.width, 'width', Math.round(18 * L)),
    h: size(p.height, 'height', Math.round(12 * L)),
  };
}

// ------------------------------------------------------------------ 3-D models (Newman projections, torsion charts)

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
let oclReady = false;

/** OpenChemLib's force field tables, loaded once (beside the built command line, or from its package). */
async function loadOcl(): Promise<void> {
  if (oclReady) return;
  const { Resources } = await import('openchemlib');
  const beside = join(here, 'ocl-resources.json');
  const file = existsSync(beside) ? beside : join(dirname(require.resolve('openchemlib')), 'resources.json');
  if (!existsSync(file)) throw new Error('The 3-D model builder\'s tables (ocl-resources.json) were not found next to the command line.');
  Resources.registerFromNodejs(file);
  oclReady = true;
}

/** A structure drawn from SMILES or a name into the drawing, its top left at `at`; its atom ids in SMILES order. */
async function drawStructure(doc: Doc, smiles: string, at: { x: number; y: number }): Promise<number[]> {
  const read = await readStructureText(smiles);
  let ids: number[] = [];
  doc.edit('Paste', () => {
    ids = addMolfile(doc, read.molblock, 0, 0);
    const xs = ids.map((id) => doc.atoms.get(id)!.x), ys = ids.map((id) => doc.atoms.get(id)!.y);
    doc.moveAtoms(ids, at.x - Math.min(...xs), at.y - Math.min(...ys));
  });
  if (!ids.length) throw new Error(`"${smiles}" has no atoms to draw.`);
  return ids;
}

/**
 * The bond to look down, as two atom numbers counted from 1 in SMILES order (front atom first),
 * or, when not given, the first single bond not in a ring between two atoms that each carry
 * something else (butane's C2–C3).
 */
function bondOf(doc: Doc, ids: number[], v: unknown): [number, number] {
  if (v !== undefined) {
    const b = list(v, 'bond');
    if (b.length !== 2) throw new Error('"bond" is two atom numbers, counted from 1 in the SMILES: [2, 3].');
    const [f, k] = b.map((x, i) => Math.round(num(x, `bond[${i}]`, 1, ids.length)));
    const fa = ids[f - 1], ba = ids[k - 1];
    const bond = [...(doc.adj.get(fa) ?? [])].map((id) => doc.bonds.get(id)!).find((x) => x.a1 === ba || x.a2 === ba);
    if (!bond) throw new Error(`Atoms ${f} and ${k} are not bonded.`);
    if (bond.order !== 1) throw new Error(`The bond between atoms ${f} and ${k} is not a single bond, so it can't turn.`);
    return [fa, ba];
  }
  const degree = (a: number) => (doc.adj.get(a) ?? []).length;
  for (const b of doc.bonds.values()) {
    if (b.order !== 1 || !ids.includes(b.a1) || !ids.includes(b.a2)) continue;
    if (degree(b.a1) < 2 || degree(b.a2) < 2) continue;
    // (a bond in a ring: both ends are in one ring together)
    if (ringBond(doc, b.a1, b.a2)) continue;
    return [b.a1, b.a2];
  }
  throw new Error('This structure has no single bond between two inner atoms to look down: give "bond".');
}

/** Whether the bond a–b is in a ring (another way round from a to b). */
function ringBond(doc: Doc, a: number, b: number): boolean {
  const seen = new Set<number>([a]);
  const todo = [...(doc.adj.get(a) ?? [])].map((id) => doc.bonds.get(id)!).map((x) => (x.a1 === a ? x.a2 : x.a1)).filter((x) => x !== b);
  for (const t of todo) seen.add(t);
  while (todo.length) {
    const x = todo.pop()!;
    if (x === b) return true;
    for (const id of doc.adj.get(x) ?? []) {
      const bd = doc.bonds.get(id)!;
      const y = bd.a1 === x ? bd.a2 : bd.a1;
      if (y === b && x !== a) return true;
      if (!seen.has(y)) { seen.add(y); todo.push(y); }
    }
  }
  return false;
}

/** The 3-D model of a drawn structure: its conformers (MMFF94s+), and the molfile and its atom map it was made from. */
async function modelOf(doc: Doc, ids: number[]) {
  await loadOcl();
  const { searchModel } = await import('../chem/model3d-build');
  const ex = toMolfile(doc, ids, '');
  if (ex.generic.length) throw new Error('A structure with R groups or labels that can\'t be read has no 3-D shape. Give it as SMILES with atoms only.');
  const m = searchModel(ex.molblock, { starts: 120, window: 6, rmsd: 0.3 });
  if (!m || !m.conformers.length) throw new Error('No 3-D shape could be built for this structure.');
  if (!sameAtomOrder({ atoms: m.atoms, bonds: [] }, ex.molblock)) throw new Error('The 3-D model numbered this structure\'s atoms differently from the drawing, so its groups can\'t be labeled.');
  // a group drawn as a label (OTBS, CO2Et) keeps its label in the projection
  const drawn = (i: number): string | null => {
    const id = ex.map[i];
    const a = id !== undefined && id >= 0 ? doc.atoms.get(id) : undefined;
    return a?.label && (doc.adj.get(a.id) ?? []).length === 1 ? a.label : null;
  };
  return { m, ex, drawn };
}

const XTB = 'xTB energies need the Chemweave desktop app with the xtb program installed; here the MMFF94s+ force field is used. Leave "method" out or give "mmff".';

async function newmanOf(doc: Doc, p: Args, at: { x: number; y: number }): Promise<{ data: NewmanData; centre: { x: number; y: number }; notes: string[] }> {
  if (choice(p.method, 'method', ['mmff', 'xtb'], 'mmff') === 'xtb') throw new Error(XTB);
  const smiles = text(p.smiles ?? p.structure).trim();
  if (!smiles) throw new Error('"smiles" is needed: the structure whose bond to look down.');
  const ids = await drawStructure(doc, smiles, at);
  const [front, back] = bondOf(doc, ids, p.bond);
  const { m, ex, drawn } = await modelOf(doc, ids);
  const fi = ex.map.indexOf(front), bi = ex.map.indexOf(back);
  const conf = Math.round(optNum(p.conformer, 'conformer', 0, 0, m.conformers.length - 1));
  const view = newmanView(m as NewmanMol, m.conformers[conf].xyz, fi, bi, { drawn });
  // (a dihedral asked for: the back atom turned from the conformer until the largest groups are that far apart)
  const turn = p.dihedral === undefined ? 0 : Math.round(norm180(num(p.dihedral, 'dihedral', -360, 360) - view.dihedral) * 100) / 100;
  const L = doc.style.bondLength;
  const atomsBox = ids.map((id) => doc.atoms.get(id)!);
  const centre = { x: Math.max(...atomsBox.map((a) => a.x)) + 2.6 * L, y: doc.atoms.get(front)!.y };
  const data: NewmanData = {
    kind: choice(p.kind, 'kind', ['newman', 'sawhorse'], 'newman'),
    front: view.front, back: view.back, turn,
    conformer: conf,
    ...(m.conformers[conf].energy !== null && m.conformers[conf].energy !== undefined ? { energy: m.conformers[conf].energy! - (m.conformers[0].energy ?? 0) } : {}),
    method: 'MMFF94s+',
    source: p.dihedral === undefined ? 'stable' : 'angle',
    look: structuredClone(NEWMAN_LOOK),
    link: { atoms: ids, front, back, key: structureKey(doc, ids) },
  };
  return { data, centre, notes: [] };
}

async function torsionOf(doc: Doc, p: Args, at: { x: number; y: number }): Promise<{ data: TorsionData; corner: { x: number; y: number }; notes: string[] }> {
  if (choice(p.method, 'method', ['mmff', 'xtb'], 'mmff') === 'xtb') throw new Error(XTB);
  const smiles = text(p.smiles ?? p.structure).trim();
  if (!smiles) throw new Error('"smiles" is needed: the structure whose bond is turned.');
  const ids = await drawStructure(doc, smiles, at);
  const [front, back] = bondOf(doc, ids, p.bond);
  const { m, ex, drawn } = await modelOf(doc, ids);
  const fi = ex.map.indexOf(front), bi = ex.map.indexOf(back);
  const xyz0 = m.conformers[0].xyz;
  const v0 = newmanView(m as NewmanMol, xyz0, fi, bi, { drawn });
  if (v0.front.some((g) => g.ring !== undefined)) throw new Error('This bond is in a ring, so it can\'t turn all the way around: there is no torsion chart for it.');
  // the torsion between the biggest groups on each end (as the window's first choice)
  const heavy = (gs: NewmanGroup[]) => { const h = gs.filter((g) => m.atoms[g.atom].z !== 1); return h.length ? h : gs.slice(0, 1); };
  const a = [...heavy(v0.front)].sort((x, y) => y.size - x.size)[0].atom, d = [...heavy(v0.back)].sort((x, y) => y.size - x.size)[0].atom;
  const step = Math.round(optNum(p.step, 'step', 10, 5, 60));
  const notes: string[] = [];
  let points: { phi: number; energy: number }[];
  let method: string;
  if (p.points !== undefined) {
    // energies given by hand (from another program): the curve is fitted to them
    points = list(p.points, 'points').map((q, i) => {
      if (!obj(q)) throw new Error('Each of "points" is {"phi": degrees, "energy": number}.');
      return { phi: norm360(num(q.phi, `points[${i}].phi`)), energy: num(q.energy, `points[${i}].energy`) };
    });
    if (points.length < 4) throw new Error('"points" needs at least 4 angles to fit a curve to.');
    const lo = Math.min(...points.map((q) => q.energy));
    points = points.map((q) => ({ phi: q.phi, energy: q.energy - lo }));
    method = text(p.method_name, 'as given');
  } else {
    const { scanTorsion } = await import('../chem/torsion-scan');
    const r = scanTorsion(ex.molblock, xyz0, [a, fi, bi, d], { step });
    if (!r) throw new Error('This bond can\'t turn (it is in a ring), or no 3-D shape could be built.');
    points = r.points.map((q) => ({ phi: q.phi, energy: q.energy }));
    method = r.relaxed ? `${r.method}, relaxed scan` : `${r.method}, rigid scan`;
  }
  const profile = fitProfile(points);
  const L = doc.style.bondLength;
  const atomsBox = ids.map((id) => doc.atoms.get(id)!);
  const corner = { x: at.x, y: Math.max(...atomsBox.map((q) => q.y)) + 2 * L };
  const data: TorsionData = {
    ...TORSION_DEFAULTS,
    profile, extrema: extrema(profile), front: v0.front, back: v0.back, phi0: norm360(dihedralOf(xyz0, a, fi, bi, d)), a, d,
    unit: choice(p.unit, 'unit', ['kcal/mol', 'kJ/mol'], TORSION_DEFAULTS.unit),
    insets: choice(p.insets, 'insets', ['all', 'minima', 'none'], TORSION_DEFAULTS.insets),
    names: choice(p.names, 'names', ['textbook', 'klyne', 'none'], TORSION_DEFAULTS.names),
    barriers: flag(p.barriers, TORSION_DEFAULTS.barriers),
    w: size(p.width, 'width', 26 * L), h: size(p.height, 'height', 8 * L),
    method, look: structuredClone(NEWMAN_LOOK), sawhorse: flag(p.sawhorse, false), points, layout: choice(p.layout, 'layout', ['rows', 'follow'] as const, 'rows'),
  };
  return { data, corner, notes };
}

// ------------------------------------------------------------------ crystal structures

function crystalOf(p: Args, L: number): PlateData {
  let cif = text(p.cif);
  if (!cif && typeof p.cif_path === 'string') {
    try { cif = readFileSync(p.cif_path, 'utf8'); } catch { throw new Error(`${p.cif_path} could not be read.`); }
  }
  if (!cif.trim()) throw new Error('Give "cif" (the CIF file\'s text) or "cif_path" (the file).');
  const blocks = readCif(cif);
  if (!blocks.length) throw new Error('No data block (data_...) was found in the CIF.');
  const name = text(p.block);
  const block = name ? blocks.find((b) => b.name === name) : blocks[0];
  if (!block) throw new Error(`The CIF has no data block "${name}": it has ${blocks.map((b) => b.name).join(', ')}.`);
  let spec;
  try {
    spec = crystalFromBlock(block);
  } catch (e) {
    throw new Error(e instanceof CrystalError ? `The CIF's structure could not be drawn: ${e.message}` : `The CIF could not be read: ${(e as Error).message}`);
  }
  if (!spec.atoms.length) throw new Error('The CIF has no atoms.');
  if (p.style !== undefined) spec.view.style = choice(p.style, 'style', ['ortep', 'ball', 'stick', 'fill', 'wire'] as const, 'ortep');
  if (typeof p.hydrogens === 'boolean') spec.view.hydrogens = p.hydrogens;
  if (typeof p.labels === 'boolean') spec.view.labels = p.labels;
  const d = newPlate('crystal', L);
  return { ...d, crystal: spec, w: size(p.width, 'width', d.w), h: size(p.height, 'height', d.h) };
}

// ------------------------------------------------------------------ equations

/**
 * An equation as Insert ▸ Equation keeps it: its LaTeX, and its picture for other programs. The
 * app keeps an SVG picture and makes a PNG of it when saving to ChemDraw; with no canvas here, the
 * PNG (about 300 dpi) is made now and kept, and Chemweave draws the equation from its LaTeX on opening.
 */
async function equationShape(p: Args, at: { x: number; y: number }): Promise<Omit<Shape, 'id'>> {
  const tex = text(p.tex ?? p.latex).trim();
  if (!tex) throw new Error('"tex" is needed: the equation as LaTeX, such as "K_{eq} = \\frac{[B]}{[A]}".');
  const math: ShapeMath = { tex, size: optNum(p.size, 'size', 18, 4, 200), color: text(p.color, '#000000'), font: text(p.font, 'Arial') };
  const { w, h } = shapeMathSize(math, cliMeasure);
  const svg = new TextDecoder().decode(fromDataUrl(shapeMathPicture(math, cliMeasure)).bytes);
  const src = dataUrl(await svgPng(svg, Math.max(1, Math.round((w * 300) / 72))), 'image/png');
  return { kind: 'picture', x1: at.x, y1: at.y, x2: at.x + w, y2: at.y + h, src, px: { w: Math.round(w), h: Math.round(h) }, math };
}

// ------------------------------------------------------------------ charts

const CHART_KINDS: ChartKind[] = ['column', 'bar', 'line', 'area', 'scatter', 'pie', 'combo', 'histogram', 'box', 'bubble', 'radar'];

/** A chart and its data as Insert ▸ Chart keeps them, `w` × `h` points, and its picture for other programs. */
async function chartShape(p: Args, at: { x: number; y: number }): Promise<{ shape: Omit<Shape, 'id'>; notes: string[] }> {
  const kind = choice(p.kind ?? p.chart_type, 'kind', CHART_KINDS, 'column');
  // (no data given: the sample Insert ▸ Chart starts from)
  const rows = p.data === undefined && p.cells === undefined ? sampleCells(kind) : list(p.data ?? p.cells, 'data');
  if (rows.length < 2) throw new Error('"data" is a table with a header row: [["Catalyst", "Yield (%)"], ["A", 78], ["B", 85]].');
  const cells = rows.map((r, i) => list(r, `data[${i}]`).map((c) => (c === null || c === undefined ? '' : String(c))));
  const cols = Math.max(...cells.map((r) => r.length));
  if (cols < 1) throw new Error('"data" has no columns.');
  for (const r of cells) while (r.length < cols) r.push('');
  const wb = new Workbook(['Sheet1']);
  const sheet = wb.sheet;
  wb.build(() => cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') sheet.setInput(r, c, t); })));
  const chart = chartFromRange(sheet, { r1: 0, c1: 0, r2: cells.length - 1, c2: cols - 1 }, kind);
  const w = size(p.width, 'width', 360), h = size(p.height, 'height', 216);
  chart.at = { row: 0, col: 0, dx: 0, dy: 0 };
  chart.w = Math.round(w * PX_PER_PT);
  chart.h = Math.round(h * PX_PER_PT);
  if (typeof p.title === 'string' && p.title.trim()) chart.title = p.title.trim();
  if (typeof p.x_title === 'string') chart.x = { ...chart.x, title: p.x_title };
  if (typeof p.y_title === 'string') chart.y = { ...chart.y, title: p.y_title };
  const box: ChartBox = { chart, cells };
  // its picture for other programs: drawn as the page draws it, recorded, and made a PNG (as the app's is)
  const notes: string[] = [];
  let src: string;
  try {
    const ctx = new VectorContext();
    withMeasure(cliMeasure, () => paintChartBox(ctx as unknown as CanvasRenderingContext2D, box, 0, 0, w, h));
    const b = itemBounds(ctx.items);
    if (!b) throw new Error('nothing drawn');
    const svg = itemsToSvg(ctx.items, { x1: 0, y1: 0, x2: w, y2: h });
    src = dataUrl(await svgPng(svg, Math.round(w * 3)), 'image/png');
  } catch (e) {
    notes.push(`the chart's picture for other programs could not be drawn here (${(e as Error).message}); the chart and its data are saved, and Chemweave draws it on opening`);
    src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
  }
  return { shape: { kind: 'picture', x1: at.x, y1: at.y, x2: at.x + w, y2: at.y + h, src, px: { w: chart.w, h: chart.h }, chart: box, name: 'Chart' }, notes };
}

// ------------------------------------------------------------------ adding a figure

/** The kind of object a figure is, as the drawing keeps it (what compare_drawings and describe_objects report). */
export function figureKind(s: Shape): string | null {
  if (s.plate) return s.plate.kind === 'mo' && s.plate.mo?.dsplit ? 'd-orbital splitting diagram' : ({ tlc: 'TLC plate', gel: 'gel', mo: 'MO diagram', crystal: 'crystal structure' } as const)[s.plate.kind];
  if (s.energy) return 'energy diagram';
  if (s.torsion) return 'torsion chart';
  if (s.newman) return s.newman.kind === 'sawhorse' ? 'sawhorse projection' : 'Newman projection';
  if (s.chart) return 'chart';
  if (s.math) return 'equation';
  if (s.diagram) return 'diagram';
  if (s.table) return 'table';
  return null;
}

/**
 * Add a figure to the drawing (one Undo step, as the app's Insert command is), below what is
 * there unless `params.at` says where. Throws with a plain reason for settings that can't be used.
 */
export async function addFigure(doc: Doc, type: FigureType, params: Args): Promise<Added> {
  installDom();
  const L = doc.style.bondLength;
  const at = cornerFor(doc, params.at);
  let id = -1;
  let notes: string[] = [];
  switch (type) {
    case 'tlc': case 'gel': case 'mo': case 'crystal': {
      const got = type === 'mo' ? moOf(params, L) : type === 'crystal' ? { data: crystalOf(params, L), notes: [] } : plateOf(type, params, L);
      notes = got.notes;
      const put = (d: Doc, m: Measure, p: { x: number; y: number }) => putPlate(d, m, got.data, p);
      const where = type === 'crystal' ? at : framedAt(doc, at, put);
      withHeadlessMeasure(doc, (m) => doc.edit(type === 'tlc' ? 'TLC Plate' : type === 'gel' ? 'Gel' : type === 'mo' ? 'MO Diagram' : 'Crystal Structure', () => { id = put(doc, m, where); }));
      break;
    }
    case 'energy': {
      const d = energyOf(params, L);
      const put = (x: Doc, m: Measure, p: { x: number; y: number }) => putEnergy(x, m, d, p);
      const where = framedAt(doc, at, put);
      withHeadlessMeasure(doc, (m) => doc.edit('Energy Diagram', () => { id = put(doc, m, where); }));
      break;
    }
    case 'newman': {
      const got = await newmanOf(doc, params, at);
      notes = got.notes;
      withHeadlessMeasure(doc, (m) => doc.edit('Newman Projection', () => { id = putNewman(doc, m, got.data, got.centre); }));
      break;
    }
    case 'torsion': {
      const got = await torsionOf(doc, params, at);
      notes = got.notes;
      const put = (x: Doc, m: Measure, p: { x: number; y: number }) => putTorsion(x, m, got.data, p);
      const where = framedAt(doc, got.corner, put);
      withHeadlessMeasure(doc, (m) => doc.edit('Torsional Energy Chart', () => { id = put(doc, m, where); }));
      break;
    }
    case 'equation': {
      const sh = await equationShape(params, at);
      doc.edit('Insert Equation', () => { id = doc.addShape(sh).id; });
      notes.push('in the app, equations go on slides, designs and documents; in a drawing it is a picture that keeps its LaTeX');
      break;
    }
    case 'chart': {
      const got = await chartShape(params, at);
      notes = got.notes;
      doc.edit('Insert Chart', () => { id = doc.addShape(got.shape).id; });
      break;
    }
  }
  const s = doc.shapes.get(id);
  if (!s) throw new Error('The figure could not be made.');
  return { id, kind: figureKind(s) ?? s.kind, notes };
}

// ------------------------------------------------------------------ chiral flags and stereo groups

/** One structure of a drawing: its atom ids in the file's own order (for a structure drawn from SMILES, the SMILES's). */
function structureAtoms(doc: Doc, index: number): number[] {
  const frags = doc.fragments().filter((f) => [...f].some((id) => !doc.atoms.get(id)?.multi));
  if (!frags.length) throw new Error('The drawing has no structure.');
  if (index < 0 || index >= frags.length) throw new Error(`The drawing has ${frags.length} structure${frags.length === 1 ? '' : 's'}: "structure" goes from 1 to ${frags.length}.`);
  return [...frags[index]];
}

/** The stereocenters of a structure (atom ids), as RDKit finds them (the app's R/S labels). */
async function stereocentres(doc: Doc, ids: number[]): Promise<number[]> {
  const ex = toMolfile(doc, ids, '');
  const r = await ask<'stereo'>({ type: 'stereo', mols: [{ molblock: ex.molblock, skip: ex.inLabel, generic: ex.generic }] });
  const tags = r.results[0];
  if (!tags?.ok) return [];
  return tags.atoms.map(([i]) => ex.map[i]).filter((id): id is number => id !== undefined && id >= 0);
}

export interface StereoGroupArg { type: 'abs' | 'and' | 'or' | 'none'; group?: number; atoms?: number[] | 'all' }

/**
 * Set a structure's chiral flag (Abs, Rel, Rac, or none) and its enhanced stereo groups, as
 * Chemistry ▸ Chiral Flag and Chemistry ▸ Stereo Group do, in one Undo step. Atom numbers count
 * from 1 in the structure's own order. Returns what was done.
 */
export async function setStereo(doc: Doc, o: { structure?: number; flag?: string; groups?: unknown }): Promise<string[]> {
  installDom();
  const ids = structureAtoms(doc, (o.structure ?? 1) - 1);
  const done: string[] = [];
  const flagName = o.flag === undefined ? undefined : choice(o.flag, 'flag', ['abs', 'rel', 'rac', 'none', 'absolute', 'relative', 'racemic'], 'none');
  const groups: StereoGroupArg[] = o.groups === undefined ? [] : list(o.groups, 'groups').map((g, i) => {
    if (!obj(g)) throw new Error('Each of "groups" is {"type": "abs", "and" or "or", "group": number, "atoms": [atom numbers]}.');
    const type = choice(g.type, `groups[${i}].type`, ['abs', 'and', 'or', 'none'], 'and');
    const atoms = g.atoms === undefined || g.atoms === 'all' ? 'all' : list(g.atoms, `groups[${i}].atoms`).map((x, j) => Math.round(num(x, `groups[${i}].atoms[${j}]`, 1, ids.length)));
    return { type, ...(type === 'and' || type === 'or' ? { group: Math.round(optNum(g.group, `groups[${i}].group`, 1, 1, 99)) } : {}), atoms };
  });
  if (flagName === undefined && !groups.length) throw new Error('Give "flag", "groups", or both.');
  const centres = groups.length ? new Set(await stereocentres(doc, ids)) : new Set<number>();
  const changes: { id: number; e: EnhancedStereo | undefined }[] = [];
  for (const g of groups) {
    const targets = g.atoms === 'all' || g.atoms === undefined ? [...centres] : g.atoms.map((n) => ids[n - 1]);
    if (!targets.length) throw new Error('The structure has no stereocenters to put in a group (draw its wedges, or give @ and @@ in the SMILES).');
    const notCentre = g.atoms === 'all' ? [] : (g.atoms ?? []).filter((n) => !centres.has(ids[n - 1]) && !doc.atoms.get(ids[n - 1])?.enhStereo);
    if (notCentre.length) done.push(`Note: atom${notCentre.length === 1 ? '' : 's'} ${notCentre.join(', ')} ${notCentre.length === 1 ? 'is' : 'are'} not a stereocenter; set anyway, as asked`);
    const e: EnhancedStereo | undefined = g.type === 'none' ? undefined : g.type === 'abs' ? { type: 'abs' } : { type: g.type, group: g.group ?? 1 };
    for (const id of targets) changes.push({ id, e });
    const nums = targets.map((id) => ids.indexOf(id) + 1).sort((a, b) => a - b);
    done.push(`${g.type === 'none' ? 'Took out of their stereo group' : `Put in ${g.type === 'abs' ? 'abs' : `${g.type === 'and' ? '&' : 'or'}${g.group ?? 1}`}`}: atom${nums.length === 1 ? '' : 's'} ${nums.join(', ')}.`);
  }
  let flagId: number | null = null;
  const flagNow = flagName === undefined ? undefined : ({ abs: 'Absolute', absolute: 'Absolute', rel: 'Relative', relative: 'Relative', rac: 'Racemic', racemic: 'Racemic', none: null } as const)[flagName as 'abs'];
  doc.edit(flagName !== undefined && !groups.length ? 'Chiral Flag' : 'Stereo Group', () => {
    for (const c of changes) doc.updateAtom(c.id, { enhStereo: c.e });
    if (flagName !== undefined) {
      const near = structureFlag(doc, ids);
      if (near) doc.removeShape(near.id);
      if (flagNow) flagId = addChiralFlag(doc, ids, flagNow as ChiralFlag);
    }
  });
  if (flagName !== undefined) done.push(flagNow ? `Chiral flag set: ${flagNow}${flagId === null ? ' (not placed)' : ''}.` : 'Chiral flag taken off.');
  return done;
}
