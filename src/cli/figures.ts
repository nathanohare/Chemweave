// Figure objects for the command line and the MCP server: TLC plates, gels, MO diagrams, energy
// diagrams, torsional energy charts, Newman projections, crystal structures, equations and charts,
// made from simple settings with the same model code the app's Insert commands use (src/design/,
// src/chem/), so a file made here holds the same objects as one drawn in the app (equations aside:
// the app puts those on slides, designs and documents only). Also the chiral flag and enhanced
// stereo groups of a structure (Chemistry ▸ Stereo ▸ Chiral Flag, Chemistry ▸ Stereo ▸ Stereo Group).
//
// Everything here runs without a window: text is measured with the widths the app's pictures use
// (Arial's published widths), and 3-D models come from OpenChemLib's MMFF94s+ force field, as in
// the app, worked out in a worker thread with a time limit (model3d-node.ts). What needs the
// desktop app (xTB) is refused with a plain reason.

import { ENERGY_METHODS } from '../chem/energy-method';
import { labelLetters } from '../chem/label-ink';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Doc, type Shape, type ShapeMath, type EnhancedStereo, outsideValence } from '../model';
import type { Measure } from '../editor/arrange';
import { Renderer, withMeasure, FONT_STACK } from '../render/renderer';
import { cliMeasure } from './png-fonts';
import { recordPicture } from '../render/picture';
import { shapeBox } from '../objects';
import { VectorContext, itemBounds } from '../render/vector';
import { itemsToSvg } from '../render/svg';
import { dataUrl, fromDataUrl } from '../render/images';
import { newPlate, putPlate, TLC_LOOKS, GEL_LOOKS, LADDERS, gelSizeScale, parseMarks, scaleBandSizes, spotRows, spotText, spotColorHex, type PlateData, type PlateLane } from '../design/plates';
import { aoKind, fromAtoms, fromMolecule, moleculeHeight, MO_ATOMS, MO_MOLECULES, toRelative, type MoLevel, type MoSpec, type MoColumn } from '../design/mo';
import { putEnergy, noValueMark, ENERGY_DEFAULTS, ENERGY_PRESETS, PATH_COLOURS, type EnergyData, type EnergyPath } from '../design/energy';
import { putTorsion, TORSION_DEFAULTS, type TorsionData } from '../design/torsion';
import { putNewman, structureKey, newmanCentres, isEclipsed, NEWMAN_LOOK, type NewmanData } from '../design/newman';
import { newmanConformers, newmanView, sameAtomOrder, norm360, norm180, torsion as dihedralOf, type NewmanGroup, type NewmanMol } from '../chem/newman';
import { fitProfile, extrema } from '../chem/torsion-profile';
import { readCif } from '../chem/cif';
import { CrystalError } from '../chem/crystal';
import { crystalFromBlock } from '../ui/crystal-dialog';
import { addChiralFlag, removeStructureFlags, type ChiralFlag } from '../chem/chiral-flag';
import { centreMap } from '../chem/live-stereo';
import { toMolfile } from '../chem/molfile';
import { structureMover } from '../chem/move-structure';
import { addMolfile, readMolfile } from '../io/chem-formats';
import { shapeMathSize, shapeMathPicture } from '../deck/equation';
import type { ChartKind } from '../sheet/chart';
import { newChartBox, sampleCells, type ChartBox } from '../sheet/chart-box';
import { paintChartBox } from '../render/chart-box-paint';
import { readStructureText } from './ops';
import { elementNumber, hasImplicitH, implicitHydrogens } from '../chem/elements';
import { figureKind, inFileOrder, structureSets } from './figure-kind';
export { figureKind };
import { ask, installDom } from './engine';
import { withBooleans } from './tool-args';
import { svgPng, checkColor } from './png';
import { colorChannels } from '../render/css-color';
import { mathProblems } from '../document/math';
import { modelInWorker, scanInWorker, deadline, MODEL3D_MAX_HEAVY } from './model3d-node';
import type { Model3d } from '../chem/model3d-build';
import { trimEndChars } from '../text/space-runs';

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

/** What adding a figure did: the new object's id, its kind as the drawing keeps it, notes, and the files it read (a CIF), which the output must not replace. */
export interface Added { id: number; kind: string; notes: string[]; read: string[] }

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
    const m: Measure = { atomBoxes: (a) => r.atomInfo(doc, a).boxes, atomInk: (a) => labelLetters(r.atomInfo(doc, a), a), captionBox: (c) => r.captionBox(c), bondSide: (b) => r.doubleSide(doc, b) };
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
/** A true-or-false setting, given as text ("false") too; anything else is refused, as for a tool's own arguments (withBooleans). */
const flag = (p: Args, key: string, d: boolean): boolean => {
  const v = withBooleans(p, { [key]: { type: 'boolean' } })[key];
  return typeof v === 'boolean' ? v : d;
};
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
    if (flag(s, 'streak', false)) words.push('streak');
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
  let gelUnit = kind !== 'gel' || p.unit === undefined || p.unit === null || p.unit === ''
    ? undefined : choice(p.unit, 'unit', ['bp', 'kb', 'kDa'], d.unit);
  if (p.lanes !== undefined) {
    const lanes = list(p.lanes, 'lanes');
    if (!lanes.length || lanes.length > 40) throw new Error('"lanes" needs 1 to 40 lanes.');
    d.lanes = lanes.map((l, i): PlateLane => {
      if (!obj(l)) throw new Error(`Lane ${i + 1} must be {"label": ..., "${kind === 'tlc' ? 'spots' : 'bands'}": [...]}.`);
      const lane: PlateLane = { label: text(l.label, String(i + 1)), marks: marksText(l, kind === 'tlc' ? 'spots' : 'bands') };
      // (true or false given as text is no marker's name)
      const ladder = typeof l.ladder === 'string' && ['', 'true', 'false'].includes(l.ladder.trim().toLowerCase()) ? flag(l, 'ladder', false) : l.ladder;
      if (kind === 'gel' && ladder !== undefined && ladder !== null && ladder !== false) {
        lane.ladder = true;
        // a marker named by its id starts from its sizes
        const named = typeof ladder === 'string' ? LADDERS.find((x) => x.id === ladder) : undefined;
        if (typeof ladder === 'string' && !named) throw new Error(`"${ladder}" is not a marker here: ${LADDERS.map((x) => x.id).join(', ')}.`);
        if (named && !lane.marks) {
          gelUnit ??= named.unit;
          const scale = gelSizeScale(named.unit, gelUnit);
          if (scale === null) throw new Error(`"${named.id}" is a marker in ${named.unit}. Use markers compatible with ${gelUnit}.`);
          lane.marks = named.sizes.map((n) => Number((n * scale).toPrecision(15))).join(', ');
        }
      }
      return lane;
    });
  }
  const looks = kind === 'tlc' ? TLC_LOOKS : GEL_LOOKS;
  d.look = choice(p.stain ?? p.dye ?? p.look, kind === 'tlc' ? 'stain' : 'dye', looks.map((x) => x.id), d.look);
  if (kind === 'tlc') {
    d.note = text(p.solvent ?? p.eluent ?? p.note, d.note);
    d.rf = flag(p, 'show_rf', d.rf);
    d.lines = flag(p, 'lines', d.lines);
  } else {
    d.note = text(p.note, d.note);
    if (gelUnit !== undefined) {
      if (p.lanes === undefined && gelUnit !== d.unit) {
        const scale = gelSizeScale(d.unit, gelUnit);
        if (scale === null) throw new Error('Give "lanes" with protein band sizes to make a gel in kDa.');
        for (const lane of d.lanes) {
          const was = spotRows(lane.marks), now = scaleBandSizes(was, d.unit, gelUnit);
          const left = was.find((x, k) => now[k] === x);
          if (left) throw new Error(`The band size "${left.rf}" can’t be converted to ${gelUnit}. Give "lanes" with the sizes in ${gelUnit}.`);
          lane.marks = spotText(now);
        }
      }
      d.unit = gelUnit;
    }
    d.sizes = flag(p, 'show_sizes', d.sizes);
  }
  d.labels = flag(p, 'show_labels', d.labels);
  d.w = size(p.width, 'width', d.w);
  d.h = size(p.height, 'height', d.h);
  if (kind === 'tlc') {
    // (read as the plate reads them, 0,45 as 0.45)
    for (const [i, l] of d.lanes.entries()) for (const { at: rf } of parseMarks(l.marks, 'tlc')) {
      if (rf > 1) notes.push(`lane ${i + 1}: Rf ${rf} is past the solvent front (Rf runs from 0 to 1)`);
    }
  }
  return { data: d, notes };
}

// ------------------------------------------------------------------ MO diagrams

function moOf(p: Args, L: number): { data: PlateData; notes: string[] } {
  const d = newPlate('mo', L);
  let spec: MoSpec | null;
  const electrons = p.electrons === undefined ? undefined : Math.round(num(p.electrons, 'electrons', 0, 200));
  if (p.molecule !== undefined && typeof p.molecule !== 'string') throw new Error(`"molecule" is a ready-made molecule's name (${MO_MOLECULES.map((m) => m.id).join(', ')}), not ${JSON.stringify(p.molecule)}.`);
  if (p.atoms !== undefined && (!Array.isArray(p.atoms) || p.atoms.some((a) => typeof a !== 'string'))) throw new Error('"atoms" names two atoms, such as ["N", "N"] or ["C", "O"].');
  if (p.levels !== undefined && (p.molecule !== undefined || p.atoms !== undefined)) throw new Error('Give one of "atoms", "molecule" or "levels".');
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
    const asked = flag(p, 'relative', true), relative = asked && levels.every((l) => l.e >= 0 && l.e <= 1);
    spec = { levels, titles: [titles[0] ?? '', titles[1] ?? '', titles[2] ?? ''], axis: flag(p, 'axis', true), rich: true, ...(relative ? { relative: true } : {}) };
    if (!relative) spec = toRelative(spec);
  } else {
    const atoms = Array.isArray(p.atoms) ? p.atoms as string[] : ['H', 'H'];
    if (atoms.length !== 2) throw new Error('"atoms" names two atoms, such as ["N", "N"] or ["C", "O"].');
    spec = fromAtoms(String(atoms[0]), String(atoms[1]), electrons, p.mixing === undefined || p.mixing === null ? undefined : flag(p, 'mixing', true));
    if (!spec) throw new Error(`"atoms" must each be one of ${MO_ATOMS.map((a) => a.id).join(', ')}.`);
  }
  // (more electrons than the diagram's orbitals hold would be dropped without a word)
  const placed = spec.levels.filter((l) => l.column === 'middle').reduce((t, l) => t + l.electrons, 0);
  if (electrons !== undefined && placed < electrons) throw new Error(`"electrons" is ${electrons}, but this diagram's molecular orbitals hold ${placed}.`);
  const pictures = flag(p, 'pictures', false);
  if (pictures && spec.molecule) throw new Error('"pictures" are drawn for "atoms" or "levels", not for a ready-made molecule.');
  const shading = choice(p.picture_shading, 'picture_shading', ['line', 'matte', 'glossy'] as const, 'line'), phases = choice(p.picture_phases, 'picture_phases', ['shaded', 'solid', 'color', 'outline'] as const, 'shaded');
  if (pictures) spec = { ...spec, pictures: true, pictureLook: phases === 'color' ? 'colour' : phases, ...(shading === 'line' ? {} : { pictureStyle: shading === 'glossy' ? '3d' : shading }) };
  d.mo = { ...spec, labelBack: 'white', ...(p.axis === undefined || p.axis === null ? {} : { axis: flag(p, 'axis', true) }) };
  d.w = size(p.width, 'width', d.w);
  // (a ready-made molecule at the height its names need, as the window has it)
  d.h = size(p.height, 'height', spec.molecule ? moleculeHeight(L) : d.h);
  // (an orbital with no picture here is said, not left to be noticed)
  const without = pictures ? [...new Set(spec.levels.filter((l) => l.column !== 'middle' && !aoKind(l.label)).map((l) => l.label))] : [];
  return { data: d, notes: without.length ? [`no picture of ${without.join(', ')}, or of a molecular orbital made from ${without.length > 1 ? 'them' : 'it'}: only s, p and hybrid orbitals have one`] : [] };
}

// ------------------------------------------------------------------ energy diagrams

/** A color given in any of CSS's ways, as the #rrggbb a drawing keeps (a ChemDraw file has no other), or why it is none. */
function hexColor(v: unknown, key: string, d: string): string {
  if (v === undefined || v === null || v === '') return d;
  const c = typeof v === 'string' ? colorChannels(v) : null;
  if (!c || c[3] < 1) throw new Error(`"${key}" is a color: give a name such as red, or #rrggbb, not ${JSON.stringify(v)}.`);
  return '#' + c.slice(0, 3).map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');
}

function energyOf(p: Args, L: number): EnergyData {
  const pathOf = (x: unknown, i: number): EnergyPath => {
    const q = obj(x) ? x : {};
    const pts = list(q.levels ?? q.points ?? q.species, `paths[${i}].levels`).map((s, j) => {
      if (!obj(s)) throw new Error(`Each level is {"label": ..., "energy": number or null}.`);
      const given = s.energy === null || s.energy === undefined || s.energy === '' ? (s.g ?? null) : s.energy;
      // (a level marked as having no value, "-" or "n/a" as a table has it, is left out as the window leaves it out)
      const g = typeof given === 'string' && noValueMark(given) ? null : given;
      return { label: text(s.label), g: g === null ? null : num(g, `paths[${i}].levels[${j}].energy`) };
    });
    if (!pts.length) throw new Error('A pathway needs at least one level.');
    return { name: text(q.name), color: hexColor(q.color, `paths[${i}].color`, PATH_COLOURS[i % PATH_COLOURS.length]), points: pts, ...(q.dash ? { dash: choice(q.dash, 'dash', ['solid', 'dashed', 'dotted'] as const, 'dashed') } : {}) };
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
    values: flag(p, 'show_values', ENERGY_DEFAULTS.values),
    digits: Math.round(optNum(p.digits, 'digits', ENERGY_DEFAULTS.digits, 0, 4)),
    axis: flag(p, 'axis', ENERGY_DEFAULTS.axis),
    barrier: flag(p, 'barrier', ENERGY_DEFAULTS.barrier),
    ...(p.overall === undefined || p.overall === null ? {} : { overall: flag(p, 'overall', true) }),
    ...(typeof p.theory === 'string' && p.theory.trim() ? { theory: p.theory.trim() } : {}),
    w: size(p.width, 'width', Math.round(18 * L)),
    h: size(p.height, 'height', Math.round(12 * L)),
  };
}

// ------------------------------------------------------------------ 3-D models (Newman projections, torsion charts)

/** A structure drawn from SMILES or a name into the drawing, its top left at `at`; its atom ids in SMILES order, and what reading it left out or narrowed (an any-bond drawn as a single bond). */
async function drawStructure(doc: Doc, smiles: string, at: { x: number; y: number }): Promise<{ ids: number[]; notes: string[] }> {
  const read = await readStructureText(smiles);
  let ids: number[] = [];
  doc.edit('Paste', () => {
    ids = addMolfile(doc, read.molblock, 0, 0, { either: true });
    const xs = ids.map((id) => doc.atoms.get(id)!.x), ys = ids.map((id) => doc.atoms.get(id)!.y);
    doc.moveAtoms(ids, at.x - Math.min(...xs), at.y - Math.min(...ys));
  });
  if (!ids.length) throw new Error(`"${smiles}" has no atoms to draw.`);
  return { ids, notes: [...read.warnings] };
}

/**
 * The bond to look down, as two atom numbers counted from 1 in SMILES order (front atom first),
 * or, when not given, the first single bond not in a ring between two atoms that each carry
 * something else (butane's C2–C3).
 */
export function bondOf(doc: Doc, ids: number[], v: unknown): [number, number] {
  if (v !== undefined) {
    const b = list(v, 'bond');
    if (b.length !== 2) throw new Error('"bond" is two atom numbers, counted from 1 in the SMILES: [2, 3].');
    const [f, k] = b.map((x, i) => {
      const n = num(x, `bond[${i}]`, 1, ids.length);
      if (!Number.isInteger(n)) throw new Error(`"bond[${i}]" must be a whole atom number.`);
      return n;
    });
    if (f === k) throw new Error('"bond" needs two different atom numbers.');
    const fa = ids[f - 1], ba = ids[k - 1];
    const bond = [...(doc.adj.get(fa) ?? [])].map((id) => doc.bonds.get(id)!).find((x) => (x.a1 === fa ? x.a2 : x.a1) === ba);
    if (!bond) throw new Error(`Atoms ${f} and ${k} are not bonded.`);
    // (a hydrogen bond, an ionic contact or a dative bond joins atoms that aren't bonded, as the app has it)
    if (bond.order !== 1 || outsideValence(bond)) throw new Error(`The bond between atoms ${f} and ${k} is not a single bond, so it can't rotate.`);
    return [fa, ba];
  }
  const degree = (a: number) => (doc.adj.get(a) ?? []).length;
  // (with its hydrogens: the atoms of ethane, propane's ends and toluene's methyl carry only those)
  const carried = (a: number) => {
    const at = doc.atoms.get(a)!;
    const label = at.label?.trim() ?? '';
    // (a hydrogen drawn as an atom of its own carries nothing: it is what the others carry)
    if (at.z === 1 || /^[HDT][+\-−]?$/.test(label)) return 0;
    // (a label such as OH, NH2 or a bracket atom's CH3 carries its own hydrogens, an abbreviation
    // such as Me, Et or Ph its atoms; a lone element (Cl, Br) nothing; an unlabeled atom, the
    // hydrogens its valence leaves)
    const h = label
      ? (/H(?![a-z])/.test(label) || elementNumber(trimEndChars(label, '+-−0123456789')) === undefined ? 1 : 0)
      : hasImplicitH(at.z) ? implicitHydrogens(at.z, doc.valenceSum(a), at.charge) : 0;
    return degree(a) + h;
  };
  const bondsAt = (a: number) => [...(doc.adj.get(a) ?? [])].map((id) => doc.bonds.get(id)!);
  // (an end whose one other bond is a triple bond, as acetonitrile's CH3–C≡N: what it carries lies on
  // the axis, so there is nothing to see around it)
  const onAxis = (a: number, other: number) => {
    const rest = bondsAt(a).filter((x) => (x.a1 === a ? x.a2 : x.a1) !== other);
    return rest.length === 1 && rest[0].order === 3;
  };
  const isCarbon = (a: number) => doc.atoms.get(a)!.z === 6;
  // first between two atoms each bonded to another drawn atom (butane's C2–C3), else between two
  // that carry another atom or a hydrogen (ethane's C–C, toluene's ring–methyl bond), there one with
  // carbon at both ends first (ethanol's and acetic acid's C–C rather than C–O)
  for (const inner of [degree, carried]) {
    const fits: [number, number][] = [];
    for (const b of doc.bonds.values()) {
      if (b.order !== 1 || outsideValence(b) || !ids.includes(b.a1) || !ids.includes(b.a2)) continue;
      if (inner(b.a1) < 2 || inner(b.a2) < 2) continue;
      if (onAxis(b.a1, b.a2) || onAxis(b.a2, b.a1)) continue;
      // (a bond in a ring: both ends are in one ring together)
      if (ringBond(doc, b.a1, b.a2)) continue;
      fits.push([b.a1, b.a2]);
    }
    const pick = inner === carried ? fits.find(([x, y]) => isCarbon(x) && isCarbon(y)) ?? fits[0] : fits[0];
    if (pick) return pick;
  }
  throw new Error('This structure has no single bond, outside a ring, between two atoms that each carry another atom or hydrogen to look down: give "bond".');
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

/** How many atoms other than hydrogen a molfile has (its atom block; a V3000 molfile is far past the limit here). */
function heavyAtoms(molblock: string): number {
  const lines = molblock.split(/\r?\n/);
  if (/V3000/.test(lines[3] ?? '')) return Infinity;
  const n = Number(lines[3]?.slice(0, 3));
  let k = 0;
  for (let i = 0; i < n; i++) if ((lines[4 + i]?.slice(31, 34).trim() ?? '') !== 'H') k++;
  return k;
}

/**
 * The 3-D model of a drawn structure for its bond front–back: its conformers (MMFF94s+, with the
 * bond's other rotamers, as the app's Newman window searches), worked out in a worker thread with a
 * time limit; and the molfile and its atom map it was made from.
 */
async function modelOf(doc: Doc, ids: number[], front: number, back: number) {
  const ex = toMolfile(doc, ids, '');
  if (ex.generic.length) throw new Error('A structure with R groups or labels that can\'t be read has no 3-D shape. Give it as SMILES with atoms only.');
  const heavy = heavyAtoms(ex.molblock);
  if (heavy > MODEL3D_MAX_HEAVY) throw new Error(`This structure has ${Number.isFinite(heavy) ? heavy : 'too many'} atoms other than hydrogen; 3-D models are made here for up to ${MODEL3D_MAX_HEAVY}, since a bigger one takes minutes. Draw the part round the bond (cut the rest down to methyl groups), or use the Chemweave app.`);
  const fi = ex.map.indexOf(front), bi = ex.map.indexOf(back);
  if (fi < 0 || bi < 0) throw new Error('The bond must be between two atoms drawn as atoms, not inside a label.');
  // (a bond the model doesn't have is no axis to look down, as the app's newmanWork has it)
  if (!readMolfile(ex.molblock)?.bonds.some((b) => (b.a === fi && b.b === bi) || (b.a === bi && b.b === fi))) {
    throw new Error('These two atoms aren\'t joined by a bond the 3-D model has, so there is nothing to look down. Give a single bond between two atoms drawn as atoms.');
  }
  const left = deadline();
  const m: Model3d | null = await modelInWorker(ex.molblock, fi, bi, left);
  if (!m || !m.conformers.length) throw new Error('No 3-D shape could be built for this structure.');
  if (!sameAtomOrder({ atoms: m.atoms, bonds: [] }, ex.molblock)) throw new Error('The 3-D model numbered this structure\'s atoms differently from the drawing, so its groups can\'t be labeled.');
  // a group drawn as a label (OTBS, CO2Et) keeps its label in the projection
  const drawn = (i: number): string | null => {
    const id = ex.map[i];
    const a = id !== undefined && id >= 0 ? doc.atoms.get(id) : undefined;
    return a?.label && (doc.adj.get(a.id) ?? []).length === 1 ? a.label : null;
  };
  return { m, ex, drawn, fi, bi, left };
}

const XTB = 'xTB energies need the Chemweave desktop app with the xtb program installed; here the MMFF94s+ force field is used. Leave "method" out or give "mmff".';

/** The command line has the force field only: the other methods are named, and said to need the desktop app. */
function onlyMmff(method: unknown): void {
  const m = choice(method, 'method', ENERGY_METHODS, 'mmff');
  if (m === 'xtb') throw new Error(XTB);
  if (m === 'engine') throw new Error('The 3-D engine needs the Chemweave desktop app; here the MMFF94s+ force field is used. Leave "method" out or give "mmff".');
}

async function newmanOf(doc: Doc, p: Args, at: { x: number; y: number }): Promise<{ data: NewmanData; centre: { x: number; y: number }; notes: string[] }> {
  onlyMmff(p.method);
  const smiles = text(p.smiles ?? p.structure).trim();
  if (!smiles) throw new Error('"smiles" is needed: the structure whose bond to look down.');
  const { ids, notes } = await drawStructure(doc, smiles, at);
  const [front, back] = bondOf(doc, ids, p.bond);
  const { m, ex, drawn, fi, bi } = await modelOf(doc, ids, front, back);
  // (the two atoms' elements, so a sawhorse of a C–O bond draws its O as O)
  const centres = newmanCentres(doc, readMolfile(ex.molblock), ex.map, fi, bi);
  // (the rows of the app's list: each picture down the bond once, gauche either way apart)
  const all = newmanConformers(m as NewmanMol, m.conformers, fi, bi, { drawn });
  // (a whole number, as the atom and group numbers are: 1.4 rounded would quietly be another conformer)
  const conf = optNum(p.conformer, 'conformer', 0, 0, all.length - 1);
  if (!Number.isInteger(conf)) throw new Error(`"conformer" is ${conf}: a conformer's number is a whole number from 0 to ${all.length - 1}.`);
  const view = all[conf].view;
  // (a dihedral asked for: the back atom turned from the conformer until the largest groups are that far apart)
  const turn = p.dihedral === undefined ? 0 : Math.round(norm180(num(p.dihedral, 'dihedral', -360, 360) - view.dihedral) * 100) / 100;
  const L = doc.style.bondLength;
  const atomsBox = ids.map((id) => doc.atoms.get(id)!);
  const centre = { x: Math.max(...atomsBox.map((a) => a.x)) + 2.6 * L, y: doc.atoms.get(front)!.y };
  const data: NewmanData = {
    kind: choice(p.kind, 'kind', ['newman', 'sawhorse'], 'newman'),
    front: view.front, back: view.back, turn,
    conformer: conf,
    ...(all[conf].energy !== null ? { energy: all[conf].energy! } : {}),
    method: m.method ?? 'MMFF94s+',
    source: p.dihedral === undefined ? 'stable' : 'angle',
    // (drawn at the angle asked, its back groups not fanned apart; where a back group would sit on a
    // front one (an eclipsed angle: 0°, 120°, 240° for butane), they are fanned as the app fans an
    // eclipsed projection)
    look: { ...structuredClone(NEWMAN_LOOK), ...(p.dihedral === undefined ? {} : { ideal: false, offset: 0, ...(isEclipsed(view.front, view.back, turn) ? {} : { fixed: true }) }) },
    link: { atoms: ids, front, back, key: structureKey(doc, ids) },
    ...(centres ? { centres } : {}),
  };
  return { data, centre, notes };
}

async function torsionOf(doc: Doc, p: Args, at: { x: number; y: number }): Promise<{ data: TorsionData; corner: { x: number; y: number }; notes: string[] }> {
  onlyMmff(p.method);
  const smiles = text(p.smiles ?? p.structure).trim();
  if (!smiles) throw new Error('"smiles" is needed: the structure whose bond is rotated.');
  const step = Math.round(optNum(p.step, 'step', 10, 5, 60));
  if (360 % step) throw new Error('"step" must divide 360 evenly, such as 10, 15 or 30.');
  const { ids, notes } = await drawStructure(doc, smiles, at);
  const [front, back] = bondOf(doc, ids, p.bond);
  const { m, ex, drawn, fi, bi, left } = await modelOf(doc, ids, front, back);
  const xyz0 = m.conformers[0].xyz;
  const v0 = newmanView(m as NewmanMol, xyz0, fi, bi, { drawn });
  if (v0.front.some((g) => g.ring !== undefined)) throw new Error('This bond is in a ring, so it can\'t rotate all the way around: there is no torsion chart for it.');
  if (!v0.front.length || !v0.back.length) throw new Error('One end of this bond carries nothing else (such as the Cl of C–Cl), so there is no torsion angle to rotate: give a bond between two atoms that each carry another atom or hydrogen.');
  // the torsion between the biggest groups on each end (as the window's first choice)
  const heavy = (gs: NewmanGroup[]) => { const h = gs.filter((g) => m.atoms[g.atom].z !== 1); return h.length ? h : gs.slice(0, 1); };
  const a = [...heavy(v0.front)].sort((x, y) => y.size - x.size)[0].atom, d = [...heavy(v0.back)].sort((x, y) => y.size - x.size)[0].atom;
  const unit = choice(p.unit, 'unit', ['kcal/mol', 'kJ/mol'], TORSION_DEFAULTS.unit);
  let points: { phi: number; energy: number }[];
  let method: string;
  if (p.points !== undefined) {
    // energies given by hand (from another program): the curve is fitted to them
    points = list(p.points, 'points').map((q, i) => {
      if (!obj(q)) throw new Error('Each of "points" is {"phi": degrees, "energy": number}.');
      return { phi: norm360(num(q.phi, `points[${i}].phi`)), energy: num(q.energy, `points[${i}].energy`) };
    });
    if (points.length < 4) throw new Error('"points" needs at least 4 angles to fit a curve to.');
    const seen = new Set<number>();
    for (const q of points) {
      const k = Math.round((q.phi % 360) * 1000) / 1000;
      if (seen.has(k)) throw new Error(`"points" gives the angle ${k}° twice (0° and 360° are the same angle); give each angle once.`);
      seen.add(k);
    }
    // (given in the chart's unit; kept in kcal/mol, as the chart keeps them: 1 kcal = 4.184 kJ, the thermochemical calorie, NIST SP 811 B.8)
    const perKcal = unit === 'kJ/mol' ? 4.184 : 1;
    const lo = Math.min(...points.map((q) => q.energy));
    points = points.map((q) => ({ phi: q.phi, energy: (q.energy - lo) / perKcal }));
    method = text(p.method_name, 'as given');
  } else {
    const r = await scanInWorker(ex.molblock, xyz0, [a, fi, bi, d], step, left);
    if (!r) throw new Error('This bond can\'t rotate (it is in a ring), or no 3-D shape could be built.');
    points = r.points.map((q) => ({ phi: q.phi, energy: q.energy }));
    method = r.relaxed ? `${r.method}, relaxed scan` : `${r.method}, rigid scan`;
  }
  const profile = fitProfile(points);
  const centres = newmanCentres(doc, readMolfile(ex.molblock), ex.map, fi, bi);
  const L = doc.style.bondLength;
  const atomsBox = ids.map((id) => doc.atoms.get(id)!);
  const corner = { x: at.x, y: Math.max(...atomsBox.map((q) => q.y)) + 2 * L };
  const data: TorsionData = {
    ...TORSION_DEFAULTS,
    profile, extrema: extrema(profile), front: v0.front, back: v0.back, phi0: norm360(dihedralOf(xyz0, a, fi, bi, d)), a, d,
    unit,
    insets: choice(p.insets, 'insets', ['all', 'minima', 'none'], TORSION_DEFAULTS.insets),
    names: choice(p.names, 'names', ['textbook', 'klyne', 'none'], TORSION_DEFAULTS.names),
    barriers: flag(p, 'barriers', TORSION_DEFAULTS.barriers),
    w: size(p.width, 'width', 26 * L), h: size(p.height, 'height', 8 * L),
    method, look: structuredClone(NEWMAN_LOOK), sawhorse: flag(p, 'sawhorse', false), points, ...(centres ? { centres } : {}), layout: choice(p.layout, 'layout', ['rows', 'follow'] as const, 'rows'),
  };
  return { data, corner, notes };
}

// ------------------------------------------------------------------ crystal structures

function crystalOf(p: Args, L: number, read: string[]): PlateData {
  let cif = text(p.cif);
  if (!cif && typeof p.cif_path === 'string' && p.cif_path.trim()) {
    const path = resolve(p.cif_path);
    try { cif = readFileSync(path, 'utf8'); } catch (e) { throw new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? `${path} is not there.` : `${path} could not be read.`); }
    read.push(path);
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
  spec.view.hydrogens = flag(p, 'hydrogens', spec.view.hydrogens);
  spec.view.labels = flag(p, 'labels', spec.view.labels);
  const d = newPlate('crystal', L);
  return { ...d, crystal: spec, w: size(p.width, 'width', d.w), h: size(p.height, 'height', d.h) };
}

// ------------------------------------------------------------------ equations

/**
 * An equation as Insert ▸ Equation keeps it: its LaTeX, and its picture for other programs. The
 * app keeps an SVG picture and makes a PNG of it when saving to ChemDraw; with no canvas here, the
 * PNG (about 300 dpi) is made now and kept, and Chemweave draws the equation from its LaTeX on opening.
 */
async function equationShape(p: Args, at: { x: number; y: number }, notes: string[]): Promise<Omit<Shape, 'id'>> {
  const tex = text(p.tex ?? p.latex).trim();
  if (!tex) throw new Error('"tex" is needed: the equation as LaTeX, such as "K_{eq} = \\frac{[B]}{[A]}".');
  const color = p.color === undefined ? '#000000' : typeof p.color === 'string' && p.color.trim() ? p.color.trim() : '';
  if (!color) throw new Error(`"color" is a color, such as #000000 or black, not ${JSON.stringify(p.color)}.`);
  await checkColor(color);
  const font = p.font === undefined ? 'Arial' : typeof p.font === 'string' && p.font.trim() && p.font.length <= 100 && !/[<>"{};]/.test(p.font) ? p.font.trim() : '';
  if (!font) throw new Error(`"font" is a font's name, such as Arial or Times New Roman, not ${JSON.stringify(p.font)}.`);
  const bad = mathProblems(tex);
  if (bad.braces) throw new Error(`The LaTeX "${tex}" has a { without its } (or a } without its {).`);
  const math: ShapeMath = { tex, size: optNum(p.size, 'size', 18, 4, 200), color, font };
  // (a width or height asked for: its text made the size that fits it, as an equation is as big as its text)
  // (as small as text of 4 points is: a line of it is about as high)
  const w0 = optNum(p.width, 'width', Infinity, 1, 5000), h0 = optNum(p.height, 'height', Infinity, 1, 5000);
  if (Math.min(w0, h0) < Infinity) {
    const own = shapeMathSize(math, cliMeasure);
    const k = Math.min(w0 / own.w, h0 / own.h);
    const want = Math.round(math.size * k * 100) / 100;
    math.size = Math.min(200, Math.max(4, want));
    if (![undefined, null, ''].includes(p.size as string)) notes.push('"size" was not used: the equation is as big as the "width" or "height" given');
    if (math.size !== want) notes.push(`an equation's text can be 4 to 200 points, so it is not as ${want > 200 ? 'big' : 'small'} as asked`);
  }
  const { w, h } = shapeMathSize(math, cliMeasure);
  const svg = new TextDecoder().decode(fromDataUrl(shapeMathPicture(math, cliMeasure)).bytes);
  const src = dataUrl(await svgPng(svg, Math.max(1, Math.round((w * 300) / 72))), 'image/png');
  if (bad.unknown.length) notes.push(`LaTeX commands not known here, shown as typed (as the app's equation window shows them): ${bad.unknown.join(', ')}`);
  return { kind: 'picture', x1: at.x, y1: at.y, x2: at.x + w, y2: at.y + h, src, px: { w: Math.round(w), h: Math.round(h) }, math };
}

// ------------------------------------------------------------------ charts

/** The most cells a chart's table may have here, counted after its rows are filled out to the longest. */
const MAX_CHART_CELLS = 100_000;

const CHART_KINDS: ChartKind[] = ['column', 'bar', 'line', 'area', 'scatter', 'pie', 'combo', 'histogram', 'box', 'bubble', 'radar'];

/**
 * A chart's picture for other programs, `w` × `h` points: drawn as the page draws it, recorded, and
 * made a PNG at 3 pixels a point (as the app's is). Throws when nothing could be drawn.
 */
export async function chartPng(box: ChartBox, w: number, h: number): Promise<string> {
  const ctx = new VectorContext();
  withMeasure(cliMeasure, () => paintChartBox(ctx as unknown as CanvasRenderingContext2D, box, 0, 0, w, h));
  if (!itemBounds(ctx.items)) throw new Error('nothing drawn');
  const svg = itemsToSvg(ctx.items, { x1: 0, y1: 0, x2: w, y2: h });
  return dataUrl(await svgPng(svg, Math.round(w * 3)), 'image/png');
}

/** A chart and its data as Insert ▸ Chart keeps them, `w` × `h` points, and its picture for other programs. */
async function chartShape(p: Args, at: { x: number; y: number }): Promise<{ shape: Omit<Shape, 'id'>; notes: string[] }> {
  const kind = choice(p.kind ?? p.chart_type, 'kind', CHART_KINDS, 'column');
  // (no data given: the sample Insert ▸ Chart starts from)
  const rows = p.data === undefined && p.cells === undefined ? sampleCells(kind) : list(p.data ?? p.cells, 'data');
  if (rows.length < 2) throw new Error('"data" is a table with a header row: [["Catalyst", "Yield (%)"], ["A", 78], ["B", 85]].');
  const cells = rows.map((r, i) => list(r, `data[${i}]`).map((c) => (c === null || c === undefined ? '' : String(c))));
  let cols = 0;
  for (const r of cells) cols = Math.max(cols, r.length);
  if (cols < 1) throw new Error('"data" has no columns.');
  // (every row is filled out to the longest: a table bigger than a chart can show is refused first)
  if (cells.length * cols > MAX_CHART_CELLS) throw new Error(`"data" is ${cells.length} rows by ${cols} columns; a chart here takes at most ${MAX_CHART_CELLS.toLocaleString('en-US')} cells.`);
  for (const r of cells) while (r.length < cols) r.push('');
  const w = size(p.width, 'width', 360), h = size(p.height, 'height', 216);
  // (as Insert ▸ Chart makes it, with each kind's own axis titles, which the settings can change)
  const box: ChartBox = newChartBox(kind, w, h, cells);
  const { chart } = box;
  if (typeof p.title === 'string' && p.title.trim()) chart.title = p.title.trim();
  if (typeof p.x_title === 'string') chart.x = { ...chart.x, title: p.x_title };
  if (typeof p.y_title === 'string') chart.y = { ...chart.y, title: p.y_title };
  if (typeof p.y2_title === 'string' && chart.y2) chart.y2 = { ...chart.y2, title: p.y2_title };
  const notes: string[] = [];
  let src: string;
  try {
    src = await chartPng(box, w, h);
  } catch (e) {
    notes.push(`the chart's picture for other programs could not be drawn here (${(e as Error).message}); the chart and its data are saved, and Chemweave draws it on opening`);
    src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApH3oiYAAAAASUVORK5CYII=';
  }
  return { shape: { kind: 'picture', x1: at.x, y1: at.y, x2: at.x + w, y2: at.y + h, src, px: { w: chart.w, h: chart.h }, chart: box, name: 'Chart' }, notes };
}

// ------------------------------------------------------------------ adding a figure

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
  const read: string[] = [];
  switch (type) {
    case 'tlc': case 'gel': case 'mo': case 'crystal': {
      const got = type === 'mo' ? moOf(params, L) : type === 'crystal' ? { data: crystalOf(params, L, read), notes: [] } : plateOf(type, params, L);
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
      if ([params.width, params.height].some((v) => v !== undefined && v !== null && v !== '')) notes.push('"width" and "height" were not used: a Newman or sawhorse projection is drawn at the size of the drawing\'s bonds');
      // (the projection is centered on its front atom, so it can reach above the structure it is drawn beside: both go down together, their top at `at`)
      const top = framedAt(doc, at, (x, m, p) => putNewman(x, m, got.data, p)).y;
      const dy = Math.max(0, top - got.centre.y);
      withHeadlessMeasure(doc, (m) => doc.edit('Newman Projection', () => {
        if (dy) structureMover(doc)(got.data.link!.atoms, { x: 0, y: dy });
        id = putNewman(doc, m, got.data, { x: got.centre.x, y: got.centre.y + dy });
      }));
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
      const sh = await equationShape(params, at, notes);
      doc.edit('Insert Equation', () => { id = doc.addShape(sh).id; });
      notes.push('in the app, Insert ▸ Equation puts equations on slides, designs and documents only; in a drawing this is a picture that keeps its LaTeX, which Chemweave draws again on opening');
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
  return { id, kind: figureKind(s) ?? s.kind, notes, read };
}

// ------------------------------------------------------------------ chiral flags and stereo groups

/**
 * One structure of a drawing: its atom ids in the file's own order (the order its atoms were read
 * or drawn in: for a structure drawn from SMILES, the SMILES's), which set_stereo's atom numbers count in.
 */
function structureAtoms(doc: Doc, index: number): number[] {
  // (numbered as info and describe_objects list them: a figure's own atoms are part of the figure, not a structure)
  const frags = structureSets(doc);
  if (!frags.length) throw new Error('The drawing has no structure.');
  if (index < 0 || index >= frags.length) throw new Error(`The drawing has ${frags.length} structure${frags.length === 1 ? '' : 's'}: "structure" goes from 1 to ${frags.length}.`);
  return inFileOrder(doc, frags[index]);
}

/** The stereocenters of a structure (atom ids), as RDKit finds them (the app's R/S labels). */
async function stereocentres(doc: Doc, ids: number[]): Promise<number[]> {
  const ex = toMolfile(doc, ids, '');
  const r = await ask<'stereo'>({ type: 'stereo', mols: [{ molblock: ex.molblock, skip: ex.inLabel, generic: ex.generic }] });
  const tags = r.results[0];
  if (!tags?.ok) return [];
  const map = centreMap(ex);
  return tags.atoms.map(([i]) => map[i]).filter((id): id is number => id !== undefined && id >= 0);
}

export interface StereoGroupArg { type: 'abs' | 'and' | 'or' | 'none'; group?: number; atoms: number[] | 'all' }

/** A structure's number ("structure", counting from 1), given as a number or as text. */
function structureArg(v: unknown): number {
  if (v === undefined || v === null || v === '') return 1;
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw new Error(`"structure" must be a whole number from 1, not ${JSON.stringify(v)}.`);
  return n;
}

/** The stereo groups asked for: a list, or its JSON text. Each atom once; no atom in two groups. */
function groupsArg(v: unknown, count: number): StereoGroupArg[] {
  if (v === undefined || v === null) return [];
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('"groups" must be a list (or its JSON text): [{"type": "and", "group": 1, "atoms": [2, 5]}].'); }
  }
  const groups = list(v, 'groups').map((g, i): StereoGroupArg => {
    if (!obj(g)) throw new Error('Each of "groups" is {"type": "abs", "and", "or" or "none", "group": number, "atoms": [atom numbers] or "all"}.');
    if (g.type === undefined || g.type === '') throw new Error(`groups[${i}] needs "type": abs, and, or, or none.`);
    const type = choice(g.type, `groups[${i}].type`, ['abs', 'and', 'or', 'none'], 'and');
    let atoms: number[] | 'all' = 'all';
    if (g.atoms !== undefined && g.atoms !== 'all') {
      const given = list(g.atoms, `groups[${i}].atoms`);
      if (!given.length) throw new Error(`groups[${i}].atoms is empty: give atom numbers (from 1 to ${count}), or leave it out for all the structure's stereocenters.`);
      atoms = [...new Set(given.map((x, j) => num(x, `groups[${i}].atoms[${j}]`, 1, count)))];
      const odd = atoms.find((n) => !Number.isInteger(n));
      if (odd !== undefined) throw new Error(`groups[${i}].atoms holds ${odd}: atom numbers are whole numbers.`);
    }
    // (a whole number, as the atom numbers and "structure" are: 1.2 and 1.4 rounded would both be group 1, and two groups meant to be apart would be written as one)
    const group = type === 'and' || type === 'or' ? optNum(g.group, `groups[${i}].group`, 1, 1, 99) : undefined;
    if (group !== undefined && !Number.isInteger(group)) throw new Error(`groups[${i}].group is ${group}: a stereo group's number is a whole number from 1 to 99.`);
    return { type, ...(group !== undefined ? { group } : {}), atoms };
  });
  if (groups.filter((g) => g.atoms === 'all').length && groups.length > 1) throw new Error('A group with all the stereocenters ("atoms" left out or "all") can\'t go with other groups: give each group its atoms.');
  const owner = new Map<number, number>();
  groups.forEach((g, i) => {
    if (g.atoms === 'all') return;
    for (const n of g.atoms) {
      const j = owner.get(n);
      if (j !== undefined) throw new Error(`Atom ${n} is in groups[${j}] and groups[${i}]: an atom is in one stereo group only.`);
      owner.set(n, i);
    }
  });
  return groups;
}

const FLAGS = { abs: 'Absolute', absolute: 'Absolute', rel: 'Relative', relative: 'Relative', rac: 'Racemic', racemic: 'Racemic', none: null } as const;

/**
 * Set a structure's chiral flag (Abs, Rel, Rac, or none) and its enhanced stereo groups, as the
 * app's Chiral Flag and Stereo Group commands (on the Chemistry menu's Stereo list) do, in one Undo
 * step. Atom numbers count from 1 in the structure's own order (the file's). Returns what was done.
 */
export async function setStereo(doc: Doc, o: { structure?: unknown; flag?: unknown; groups?: unknown }): Promise<string[]> {
  installDom();
  const ids = structureAtoms(doc, structureArg(o.structure) - 1);
  const done: string[] = [];
  // (an empty flag is never taken as "none": taking a flag off is asked for by name)
  if (o.flag !== undefined && (typeof o.flag !== 'string' || !o.flag.trim())) throw new Error(`"flag" is abs, rel, rac, or none to take it off; not ${JSON.stringify(o.flag)}.`);
  const flagName = o.flag === undefined ? undefined : choice(o.flag, 'flag', Object.keys(FLAGS), 'none') as keyof typeof FLAGS;
  const groups = groupsArg(o.groups, ids.length);
  if (flagName === undefined && !groups.length) throw new Error('Give "flag", "groups", or both.');
  const flagNow = flagName === undefined ? undefined : FLAGS[flagName];
  const centres = groups.length || flagNow ? new Set(await stereocentres(doc, ids)) : new Set<number>();
  const changes: { id: number; e: EnhancedStereo | undefined }[] = [];
  for (const g of groups) {
    const targets = g.atoms === 'all' ? ids.filter((id) => centres.has(id)) : g.atoms.map((n) => ids[n - 1]);
    if (!targets.length) throw new Error('The structure has no stereocenters to put in a group (draw its wedges, or give @ and @@ in the SMILES).');
    const notCentre = g.atoms === 'all' ? [] : g.atoms.filter((n) => !centres.has(ids[n - 1]) && !doc.atoms.get(ids[n - 1])?.enhStereo);
    if (notCentre.length) done.push(`Note: atom${notCentre.length === 1 ? '' : 's'} ${notCentre.join(', ')} ${notCentre.length === 1 ? 'is' : 'are'} not a stereocenter; set anyway, as asked`);
    const e: EnhancedStereo | undefined = g.type === 'none' ? undefined : g.type === 'abs' ? { type: 'abs' } : { type: g.type, group: g.group ?? 1 };
    for (const id of targets) changes.push({ id, e });
    const nums = targets.map((id) => ids.indexOf(id) + 1).sort((a, b) => a - b);
    done.push(`${g.type === 'none' ? 'Took out of their stereo group' : `Put in ${g.type === 'abs' ? 'abs' : `${g.type === 'and' ? '&' : 'or'}${g.group ?? 1}`}`}: atom${nums.length === 1 ? '' : 's'} ${nums.join(', ')}.`);
  }
  if (flagNow && !centres.size) done.push(`Note: the structure has no stereocenters, so a ${flagNow} flag says nothing about it; set anyway, as asked`);
  let flagId: number | null = null;
  // (the flag's width measured in the fonts the command line's pictures use, as the app measures it with its own)
  const width = (t: string, size: number) => cliMeasure(t, size, FONT_STACK, '');
  doc.edit(flagName !== undefined && !groups.length ? 'Chiral Flag' : 'Stereo Group', () => {
    for (const c of changes) doc.updateAtom(c.id, { enhStereo: c.e });
    if (flagName !== undefined) {
      removeStructureFlags(doc, ids);
      if (flagNow) flagId = addChiralFlag(doc, ids, flagNow as ChiralFlag, width);
    }
  });
  if (flagName !== undefined) done.push(flagNow ? `Chiral flag set: ${flagNow}${flagId === null ? ' (not placed)' : ''}.` : 'Chiral flag taken off.');
  return done;
}
