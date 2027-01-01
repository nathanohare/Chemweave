// Reaction energy diagrams (Insert ▸ Energy Diagram): a level for each species at its energy,
// joined by dashed lines or a smooth curve over the transition states, with the energies, the
// names, an axis and the largest barrier marked. One or more pathways share the columns, so
// two routes can be drawn on one diagram. Everything is drawn as ordinary lines, curves and
// text inside an invisible frame that keeps the numbers; editing the numbers draws it again.

import { groupNumberSource, groupsInUse } from '../group-numbers';
import { Doc, copyCrossing, enhancedCenters, enhancedGroupsFor, enhancedText, usedStereoGroups, type Arrow, type Atom, type Bond, type Caption, type Contents, type Entity, type Frame, type Shape } from '../model';
import { turnMorphFor } from '../morph/turn-pairing';
import { inPolygon, type Rect, type Vec } from '../geom';
import { sweepThrough } from '../objects';
import { chemRuns } from '../text/chemtext';
import type { Measure } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import { frameBox, frameMembers, keepHideLock } from '../editor/frames';
import { shapeBox } from '../objects';
import { isInkId } from './geo';
import { isPenInk } from './ink';
import { bestRotation, crystalPlacer, defaultView, drawCrystal, WIRE_LONE_RADIUS, type CrystalSpec } from './xray';
import { COVALENT, mvec, type M3, type V3 } from '../chem/crystal';
import { elementNumber, isMetal } from '../chem/elements';
import { hydrogensOn, qmBonds, qmCharges, strandedHydrogens, type QmBond } from '../chem/qm-bonds';
import { HARTREE, type QmAtom } from '../chem/qm-output';
import { frameRedrawn } from './frame-redrawn';
import { heldGroups, repeatBracketsIn, repeatBracketsOf, repeatPairsIn } from '../chem/move-structure';
import { pairsOf, repeatGroupOf, repeatGroups, repeatLabelPlace, type RepeatGroup } from '../chem/polymer';
import { arialWidth } from '../text-metrics';
import { keepLabels, readLabels } from './frame-labels';
import { maxOf, minOf, pushAll } from '../io/min-max';
import { fixedText } from '../ui/minus-text';
import { plainText } from '../richtext';
import { freshGroups } from '../editor/groups';

/** A species at one column: its name and energy (null: this pathway has nothing in that column). */
export interface EnergyPoint {
  label: string;
  g: number | null;
  /** Its name as typed in the window with bold, italic or underline (or a position its words alone wouldn't give), while `label` still says the same words. */
  rich?: LabelPart[];
  /** Read from a Gaussian or ORCA file: its energy in hartree (so the unit can change) and its last geometry (Å). */
  eh?: number;
  geom?: QmAtom[];
  /** Each energy the file gave, in hartree (free energy G, enthalpy H, electronic energy E), so the axis can change between them. */
  ehs?: { G?: number; H?: number; E?: number };
  /** The 2-D layout of the geometry's drawn atoms (null: a hydrogen left out), y down, any scale. */
  flat?: ([number, number] | null)[];
  /** A structure drawn for this species (in the Energy Diagram window), shown beside its level in place of the file's geometry. */
  drawn?: Contents;
  /** How its file's geometry is drawn, when set for it on its own (Structure ▸ Geometry View…). */
  view?: GeomView;
  /** The charge and spin multiplicity of its file's geometry, when the file gave them: they tell a chlorine atom on its own (Cl) from a chloride (Cl⁻). */
  geomState?: [charge: number, multiplicity: number];
  /** The level of theory of the file its energy was read from (for the caption an import fills in, and the note when files differ). */
  theory?: string;
}

/** The 3-D looks a geometry can have: balls and sticks, sticks, space-filling, or thin lines. */
export type GeomLook = 'ball' | 'stick' | 'fill' | 'wire';

/**
 * How one species' geometry is drawn (review of #321: its look, the angle it is seen from, and
 * parts hidden or faded). What isn't set follows the diagram.
 */
export interface GeomView {
  /** A 3-D look, or a 2-D structure. */
  style?: GeomLook | '2d';
  /** Turned this way (Å → the page's axes, rows), instead of from the side that spreads it out most. */
  rot?: M3;
  /** Hydrogens: all of them (the default), only those on the bonds being made or broken, or none. */
  hydrogens?: 'all' | 'moving' | 'none';
  /** Atoms (by index in the file) left out, and atoms drawn faded. */
  hidden?: number[];
  faded?: number[];
  /** How far faded atoms go toward white, 0 to 1 (0.6 when not set). */
  fade?: number;
}

/** A piece of a name: plain, lowered or raised, and bold, italic or underlined. */
export interface LabelPart { text: string; sub?: boolean; sup?: boolean; bold?: boolean; italic?: boolean; underline?: boolean }

const partsText = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

/** A name's pieces to draw: as typed with its looks while they say the same words as `text`, else read from `text` (_ and ^, and formulas). */
export function labelParts(text: string, rich?: LabelPart[]): LabelPart[] {
  const read = chemRuns(text);
  // (the pieces are the name's when they say its words, or are what the window writes for them: a literal ^ typed in a name is in the pieces, though the text reads it as a raised letter)
  return rich?.length && (partsText(rich) === partsText(read) || labelFromParts(rich).label === text) ? rich : read;
}

/**
 * A name typed in the window as pieces: its text (as the drawing reads names: plain, or with _{ }
 * and ^{ } where its positions aren't those its words give), and the pieces themselves when they
 * hold more than that text says (bold, italic, underline, or a digit kept level).
 */
export function labelFromParts(parts: LabelPart[]): { label: string; rich?: LabelPart[] } {
  const plain = partsText(parts);
  const pos = (ps: LabelPart[]) => ps.flatMap((p) => [...p.text].map(() => (p.sub ? 'b' : p.sup ? 'p' : '-'))).join('');
  const label = pos(chemRuns(plain)) === pos(parts) ? plain
    : parts.map((p) => (p.sub || p.sup ? `${p.sub ? '_' : '^'}{${p.text}}` : p.text)).join('');
  const looks = parts.some((p) => p.bold || p.italic || p.underline);
  const same = pos(chemRuns(label)) === pos(parts) && partsText(chemRuns(label)) === plain;
  const clean = parts.filter((p) => p.text).map((p) => ({ text: p.text, ...(p.sub ? { sub: true } : p.sup ? { sup: true } : {}), ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}), ...(p.underline ? { underline: true } : {}) }));
  return looks || !same ? { label, rich: clean } : { label };
}

/** A bracket between two species on one pathway, marking the change from one to the other (ΔG‡ when it climbs to a transition state). */
export interface EnergyBracket { path: number; from: number; to: number }

/** How a pathway's species are joined. */
export type EnergyDash = 'solid' | 'dashed' | 'dotted';

export interface EnergyPath {
  name: string;
  /** Its name with bold, italic or underline set in the window (as a species' `rich`). */
  nameRich?: LabelPart[];
  color: string;
  points: EnergyPoint[];
  /** Its joining lines (dashed between levels and solid along a curve when not given). */
  dash?: EnergyDash;
  /**
   * The file energies its numbers are measured from, in hartree (as a species' `ehs`), kept once the first species
   * is no longer the one they were read for (that species deleted or moved); not given: the first species' own.
   */
  zero?: EnergyPoint['ehs'];
}

/** Which of a file's energies an axis quantity uses: free energy for ΔG, enthalpy for ΔH, else the electronic energy. */
export function energyKind(quantity: string): 'G' | 'H' | 'E' {
  return /^ΔG/.test(quantity) ? 'G' : /^ΔH/.test(quantity) ? 'H' : 'E';
}

/** Whether a value read from a file or the clipboard is an energy: a number, within 10^15 either way, so the difference of two still scales a diagram. */
export const soundEnergyValue = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e15;

/** A set of file energies (EnergyPoint.ehs, EnergyPath.zero) with only its sound ones, by the kinds there are; undefined when none is. */
export function soundEnergies(v: unknown): EnergyPoint['ehs'] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: NonNullable<EnergyPoint['ehs']> = {};
  for (const k of ['G', 'H', 'E'] as const) if (Object.hasOwn(v, k)) { const x = (v as Record<string, unknown>)[k]; if (soundEnergyValue(x)) out[k] = x; }
  return Object.keys(out).length ? out : undefined;
}

/**
 * An energy diagram's data, as a file, a slide or the clipboard has it, with what its pathways are measured
 * from (EnergyPath.zero) and its species' file energies (`eh`, `ehs`) made sound, or left out when they aren't: the
 * diagram is kept and the zero worked out from its numbers. Anything else in it is for the reader's own checks.
 */
export function soundEnergyZeros<T>(energy: T): T {
  const paths = (energy as { paths?: unknown } | null | undefined)?.paths;
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const read = (q: unknown): q is Record<string, unknown> => obj(q) && ('eh' in q || 'ehs' in q);
  if (!Array.isArray(paths) || !paths.some((p) => obj(p) && ('zero' in p || (Array.isArray(p.points) && p.points.some(read))))) return energy;
  return {
    ...energy,
    paths: paths.map((p: unknown) => {
      if (!obj(p)) return p;
      const { zero, ...rest } = p, sound = soundEnergies(zero);
      if (Array.isArray(p.points)) {
        rest.points = p.points.map((q: unknown) => {
          if (!read(q)) return q;
          const { eh, ehs, ...point } = q, all = soundEnergies(ehs);
          return { ...point, ...(soundEnergyValue(eh) ? { eh } : {}), ...(all ? { ehs: all } : {}) };
        });
      }
      return sound ? { ...rest, zero: sound } : rest;
    }),
  };
}

/** What a diagram's own sizes and line widths are in a drawing style while they aren't set (EnergyLook, as drawEnergy draws them), for the window's blank boxes to be stepped from. */
export function energyAutoLook(style: { captionSize: number; lineWidth: number }): Required<Pick<EnergyLook, 'labelSize' | 'valueSize' | 'axisSize' | 'levelWidth' | 'joinWidth' | 'axisWidth' | 'borderWidth'>> {
  const { captionSize: text, lineWidth: line } = style;
  // (a level is a bold line, drawn 2.5 times as wide)
  return { labelSize: text, valueSize: text, axisSize: text, levelWidth: 2.5 * line, joinWidth: line, axisWidth: line, borderWidth: line };
}

/**
 * The file energies a pathway's numbers are measured from (EnergyPath.zero): the ones kept with it, else
 * worked out from its numbers. That is the first species read from a file while the others sit where it puts
 * them; else (a diagram saved after its first species was deleted or moved) the one at zero, or, with
 * none left there, the energy the numbers themselves give. Undefined: nothing in it was read from a file.
 */
export function energyZero(p: Pick<EnergyPath, 'points' | 'zero'>, quantity: string, unit: string): EnergyPath['zero'] {
  const kept = soundEnergies(p.zero);
  if (kept) return kept;
  const k = HARTREE[unit] ?? HARTREE['kcal/mol'];
  const read = p.points.filter((q) => q?.eh !== undefined);
  if (!read.length) return undefined;
  const axis = energyKind(quantity);
  const kind = [axis, ...(['G', 'H', 'E'] as const).filter((x) => x !== axis)].find((x) => read.some((q) => q.ehs?.[x] === q.eh)) ?? axis;
  const at = (q: EnergyPoint) => q.eh ?? q.ehs?.[kind];
  const all = (q: EnergyPoint) => ({ ...q.ehs, [kind]: at(q) });
  const numbered = read.filter((q) => q.g !== null && isFinite(q.g));
  // (the numbers are rounded to 0.001, and typed copies of a paper's to 0.01)
  const near = Math.max(0.001, Math.min(0.01, (0.01 * k) / HARTREE['kcal/mol']));
  const fits = (ref: number) => numbered.every((q) => Math.abs((q.eh! - ref) * k - q.g!) <= near);
  const first = p.points.find((q) => q && at(q) !== undefined)!;
  if (fits(at(first)!)) return all(first);
  const there = numbered.find((q) => fits(q.eh!));
  return there ? all(there) : { [kind]: numbered[0].eh! - numbered[0].g! / k };
}

/** `zero` as a pathway keeps it: only while it has a file energy and the first species isn't what it is measured from. */
export function keptZero(points: EnergyPoint[], zero: EnergyPath['zero']): Pick<EnergyPath, 'zero'> {
  if (!zero || !points.some((q) => q?.eh !== undefined)) return {};
  const first = points.find((q) => q && (q.eh !== undefined || q.ehs));
  const same = (Object.entries(zero) as ['G' | 'H' | 'E', number][]).every(([x, v]) => (first?.ehs ? first.ehs[x] : first?.eh) === v);
  return same ? {} : { zero: { ...zero } };
}

export interface EnergyData {
  paths: EnergyPath[];
  /** What the axis measures (ΔG, ΔH, E) and its unit. */
  quantity: string;
  unit: string;
  /** Flat levels joined by dashed lines, or a smooth curve through them (humps at transition states). */
  style: 'levels' | 'curve';
  /** Show each energy above its level. */
  values: boolean;
  /** Decimal places for the energies shown. */
  digits: number;
  /** A vertical axis with its title, and "Reaction coordinate" along the bottom. */
  axis: boolean;
  /** Show the Y-axis title (defaults to true when axis is true). */
  yLabel?: boolean;
  /** Show the X-axis title (defaults to true when axis is true). */
  xLabel?: boolean;
  /** Mark the largest barrier on each pathway (from the lowest point before it to the highest after). */
  barrier: boolean;
  /** Optional horizontal position of the Largest Barrier (Max ΔG‡) double-arrow, as a fraction of plot width w (0 = left edge, 1 = right edge; may sit slightly outside [0, 1]). */
  barrierX?: number;
  /** Mark the overall change on each pathway (ΔG), first species to last. */
  overall?: boolean;
  /** Optional horizontal position of the Overall ΔG double-arrow, as a fraction of plot width w. */
  overallX?: number;
  /** The level of theory, written at the top left (B3LYP-D3(BJ)/def2-TZVP, SMD(THF)). */
  theory?: string;
  /** `theory` is what an import of Gaussian or ORCA files filled in, not typed by hand: a later import may replace it. */
  theoryAuto?: boolean;
  /** Draw each species' geometry (read from its file) beside its level: as balls and sticks (true or '3d') or as a 2-D structure. */
  structures?: boolean | '2d' | '3d';
  /** The 3-D look of the geometries (balls and sticks when not set); a species' own view can change it. */
  look3d?: GeomLook;
  /** On transition states' structures, the length (Å) of each bond being made or broken. */
  distances?: boolean;
  /** Where structures go: above each level (the default), above peaks and below valleys, or below each level. */
  place?: 'above' | 'auto' | 'below';
  /** Brackets between any two species, chosen by hand. */
  brackets?: EnergyBracket[];
  /**
   * Where each species sits along the reaction coordinate (one per row, any units: only their
   * spacing counts); null or missing ones are spaced evenly between their neighbors. Not set:
   * evenly spaced.
   */
  xs?: (number | null)[];
  /** How it looks, beyond its size and pathway colors; what isn't set follows the drawing style. */
  look?: EnergyLook;
  /** The plot's size in points. */
  w: number;
  h: number;
  /** How far the plot sits inside its frame on each side, as last drawn (so it is drawn again in the same place). */
  margins?: { l: number; t: number; r: number; b: number };
  /** The last drawing put its structures' repeat brackets on: one with none now had them deleted by hand (one from a version that left them out gets them). */
  repeatsDrawn?: true;
}

/** An energy diagram's own look (the Format part of its window). Sizes and widths in points. */
export interface EnergyLook {
  font?: string;
  /** Species names under (or over) their levels, and the key. */
  labelSize?: number;
  /** The energies, brackets and overall changes. */
  valueSize?: number;
  /** The axis titles. */
  axisSize?: number;
  /** The levels (bold lines by default). */
  levelWidth?: number;
  /** The lines and curves joining them. */
  joinWidth?: number;
  axisWidth?: number;
  axisColor?: string;
  /** Titles in place of the usual ones ("ΔG (kcal mol−1)" up the side, "Reaction coordinate" along the bottom). */
  yTitle?: string;
  xTitle?: string;
  /** A fill behind the whole diagram, and a border round it. */
  background?: string;
  border?: string;
  borderWidth?: number;
}

/** Where each of `n` columns sits across a plot `w` wide, from its xs (evenly spaced where not given). */
export function columnXs(n: number, w: number, xs?: (number | null)[]): number[] {
  const given = Array.from({ length: n }, (_, k) => {
    const v = xs?.[k];
    return typeof v === 'number' && isFinite(v) ? v : null;
  });
  const colW = w / Math.max(1, n);
  if (given.filter((v) => v !== null).length < 2) return given.map((_, k) => (k + 0.5) * colW);
  // fill the gaps: evenly between the given ones on either side, or stepping on from the nearest at the ends
  const pos = [...given];
  const known = pos.map((v, k) => (v !== null ? k : -1)).filter((k) => k >= 0);
  const step = (pos[known[known.length - 1]]! - pos[known[0]]!) / Math.max(1, known[known.length - 1] - known[0]);
  for (let k = 0; k < n; k++) {
    if (pos[k] !== null) continue;
    const a = known.filter((i) => i < k).pop(), b = known.find((i) => i > k);
    if (a !== undefined && b !== undefined) pos[k] = pos[a]! + ((pos[b]! - pos[a]!) * (k - a)) / (b - a);
    else if (a !== undefined) pos[k] = pos[a]! + step * (k - a);
    else pos[k] = pos[b!]! - step * (b! - k);
  }
  const lo = Math.min(...(pos as number[])), hi = Math.max(...(pos as number[]));
  if (hi - lo < 1e-9) return pos.map((_, k) => (k + 0.5) * colW);
  // the ends sit half a column in, as when evenly spaced
  return (pos as number[]).map((v) => colW / 2 + ((v - lo) / (hi - lo)) * (w - colW));
}

/**
 * A table's mark for a cell with no value: a dash alone ("-", "–", "—", or the minus sign "−"), "n/a", "n.a.",
 * "n.d." or "n/d", any case. The Energy Diagram window and the command line leave such a cell out as an empty one.
 * (Not "na" or "nd" written as one word: those are names too, sodium Na or neodymium Nd, so "Na<tab>-5" pasted is
 * the species Na and its energy.)
 */
export function noValueMark(s: string): boolean {
  return /^(?:[-–—−]+|n\s?\/\s?[ad]|n\.\s?[ad]\.?)$/i.test(s.trim());
}

/** The colours pathways take in turn. */
export const PATH_COLOURS = ['#000000', '#c00000', '#2f5597', '#548235'];

export interface EnergyPreset { id: string; name: string; blurb: string; data: Omit<EnergyData, 'w' | 'h' | 'values' | 'digits' | 'axis' | 'barrier' | 'style'> }

const pts = (list: [string, number | null][]): EnergyPoint[] => list.map(([label, g]) => ({ label, g }));

/** Starting points, with made-up numbers to be typed over. */
export const ENERGY_PRESETS: EnergyPreset[] = [
  {
    id: 'one-step', name: 'One step (SN2, E2, Diels–Alder)', blurb: 'Starting materials, one transition state, products.',
    data: { quantity: 'ΔG', unit: 'kcal/mol', paths: [{ name: '', color: '#000000', points: pts([['SM', 0], ['TS‡', 22], ['P', -8]]) }] },
  },
  {
    id: 'two-step', name: 'Two steps through an intermediate (SN1, E1)', blurb: 'An intermediate between two transition states; the first is rate-limiting.',
    data: { quantity: 'ΔG', unit: 'kcal/mol', paths: [{ name: '', color: '#000000', points: pts([['SM', 0], ['TS1‡', 24], ['Int', 12], ['TS2‡', 16], ['P', -6]]) }] },
  },
  {
    id: 'catalysed', name: 'Catalyzed vs uncatalyzed', blurb: 'The same overall change by two routes: one high barrier, or two lower ones.',
    data: {
      quantity: 'ΔG', unit: 'kcal/mol', paths: [
        { name: 'uncatalyzed', color: '#c00000', points: pts([['SM', 0], ['', null], ['TS‡', 32], ['', null], ['P', -10]]) },
        { name: 'catalyzed', color: '#000000', points: pts([['SM', 0], ['TS1‡', 17], ['Int', 4], ['TS2‡', 14], ['P', -10]]) },
      ],
    },
  },
  {
    id: 'cycle', name: 'Catalytic cycle profile', blurb: 'A cycle as a profile from resting state to product and back: oxidative addition, transmetalation, reductive elimination.',
    data: { quantity: 'ΔG', unit: 'kcal/mol', paths: [{ name: '', color: '#000000', points: pts([['Pd(0)', 0], ['TS-OA‡', 14], ['OA', -6], ['TS-TM‡', 18], ['TM', -2], ['TS-RE‡', 12], ['Pd(0) + P', -20]]) }] },
  },
  {
    id: 'blank', name: 'Blank', blurb: 'Three species to fill in.',
    data: { quantity: 'ΔG', unit: 'kcal/mol', paths: [{ name: '', color: '#000000', points: pts([['A', 0], ['TS‡', 10], ['B', -5]]) }] },
  },
];

export const ENERGY_DEFAULTS = { style: 'levels' as const, values: true, digits: 1, axis: true, barrier: false };

const clampSpanFrac = (v: number): number => Math.max(-1, Math.min(2, v));

/** The members of a drawn diagram (to put in its frame). */
export interface EnergyParts { captions: number[]; arrows: number[]; shapes: number[]; atoms?: number[];
  /** Each species drawn from its stored structure: the shift from that structure to where it was put. */
  placed?: Map<EnergyPoint, Vec>;
  /** Each species drawn from its stored structure, in drawing order: the atom made for each of its stored atoms (0 for one not made). */
  species?: number[][];
  /** Each species drawn from its stored structure, with what was made for it. */
  copies?: { q: EnergyPoint; drawn: Contents; made: ReturnType<typeof placeContents> }[] }

/** The group a thing is in, its name and the groups inside it. */
type InGroup = Pick<Atom, 'grp' | 'grpName' | 'grpPath'>;
const inGroup = ({ grp, grpName, grpPath }: InGroup): InGroup => ({ grp, grpName, grpPath: grpPath && [...grpPath] });
/** The groups, and AND and OR group numbers, the things of a species' structure have on the drawing, by their numbers in the stored one (texts by their place in its list). */
interface AsGrouped { atoms: Map<number, InGroup & { enh?: Atom['enhStereo'] }>; shapes: Map<number, InGroup>; captions: Map<number, InGroup> }

/**
 * Give species drawn again the groups their structures were in before (`had`), so a group made by hand with something
 * else, a group taken apart, or one AND group given to two species stays. A structure drawn for the first time keeps
 * the numbers it was given, or a new one where one of those is such a group's.
 */
function regroup(doc: Doc, copies: NonNullable<EnergyParts['copies']>, had: (q: EnergyPoint) => AsGrouped | undefined, own?: OwnGroups): void {
  const kept = { grp: new Set<number>(), and: new Set<number>(), or: new Set<number>() }, before = copies.map(({ q }) => had(q));
  for (const h of before) if (h) {
    for (const map of [h.atoms, h.shapes, h.captions]) for (const g of map.values()) if (g.grp !== undefined) { kept.grp.add(g.grp); for (const x of g.grpPath ?? []) kept.grp.add(x); }
    for (const { enh } of h.atoms.values()) if (enh && enh.type !== 'abs') kept[enh.type].add(enh.group ?? 1);
  }
  // (and those its own labels and lines go back into, which are in no use while they are drawn again)
  for (const g of own ? [...[...own.labels.values()].flat(), ...own.lines, ...own.arrows] : []) if (g?.grp !== undefined) { kept.grp.add(g.grp); for (const x of g.grpPath ?? []) kept.grp.add(x); }
  if (!before.some(Boolean) && !kept.grp.size) return;
  const next = groupNumberSource([...groupsInUse(doc), ...kept.grp]);
  const stereo = usedStereoGroups(doc);
  for (const type of ['and', 'or'] as const) for (const n of kept[type]) stereo[type].add(n);
  copies.forEach(({ drawn, made }, i) => {
    const h = before[i], to = new Map<number, number | undefined>(), enhTo = new Map<string, number>();
    // (a thing with no copy on the drawing before goes with the atoms its group has)
    if (h) for (const a of drawn.atoms) {
      const x = doc.atoms.get(made.ids.get(a.id) ?? NaN), g = h.atoms.get(a.id);
      if (x?.grp !== undefined && g && !to.has(x.grp)) to.set(x.grp, g.grp);
    }
    const num = (n: number): number | undefined => {
      if (!to.has(n)) to.set(n, kept.grp.has(n) ? next() : n);
      return to.get(n);
    };
    const other = (e: InGroup): InGroup | null => {
      if (e.grp === undefined) return null;
      // (the groups inside it are renumbered as it is)
      const grp = num(e.grp), grpPath = e.grpPath?.flatMap((n) => num(n) ?? []);
      return grp === e.grp && (e.grpPath ?? []).every((n, i) => n === grpPath![i]) ? null : { ...inGroup(e), grp, grpPath };
    };
    for (const a of drawn.atoms) {
      const x = doc.atoms.get(made.ids.get(a.id) ?? NaN);
      if (!x) continue;
      const g = h?.atoms.get(a.id), now = g ? inGroup(g) : other(x);
      const e = x.enhStereo, was = g?.enh;
      let enhStereo = e;
      if (e && e.type !== 'abs') {
        const n = e.group ?? 1, key = `${e.type} ${n}`;
        if (was?.type === e.type) enhStereo = { ...e, group: was.group ?? 1 };
        else if (kept[e.type].has(n)) {
          let free = enhTo.get(key);
          if (free === undefined) { for (free = 1; stereo[e.type].has(free); free++); stereo[e.type].add(free); enhTo.set(key, free); } // bounded: past the numbers in use
          enhStereo = { ...e, group: free };
        }
      }
      if (now || enhStereo !== e) doc.updateAtom(x.id, { ...(now ?? {}), ...(enhStereo !== e ? { enhStereo } : {}) });
    }
    made.captions.forEach((id, k) => { const g = h?.captions.get(k), now = g ? inGroup(g) : other(doc.captions.get(id)!); if (now) doc.updateCaption(id, now); });
    for (const [from, id] of made.shapeIds) { const g = h?.shapes.get(from), now = g ? inGroup(g) : other(doc.shapes.get(id)!); if (now) doc.updateShape(id, now); }
  });
}

/** For each text of a structure given anew, the place in the old one's list of the text it was: the one with its number and words, else its words, else (as many left in both) the next. */
function sameTexts(was: Contents, now: Contents): (number | undefined)[] {
  const words = was.captions.map((t) => plainText(t.runs)), free = new Set(words.keys()), out: (number | undefined)[] = now.captions.map(() => undefined);
  for (const byId of [true, false]) now.captions.forEach((t, k) => {
    if (out[k] !== undefined) return;
    const text = plainText(t.runs), i = [...free].find((j) => words[j] === text && (!byId || was.captions[j].id === t.id));
    if (i !== undefined) { out[k] = i; free.delete(i); }
  });
  const left = out.flatMap((i, k) => (i === undefined ? [k] : []));
  if (left.length === free.size) { const rest = [...free]; left.forEach((k, n) => { out[k] = rest[n]; }); }
  return out;
}

/** The groups made by hand that a diagram's own labels (by their words, those with the same words in order), lines and arrows (by their place among them) are in. */
interface OwnGroups { labels: Map<string, (InGroup | null)[]>; /** Of the same labels, in the order they are drawn. */ inTurn: { text: string; group: InGroup | null }[]; lines: (InGroup | null)[]; arrows: (InGroup | null)[]; /** Its species as they were (speciesOrder), for lines and arrows known by their order alone. */ order: SpeciesOrder; /** Which species' energy each of the same labels is (valuesOf). */ values: Map<string, number>; /** Its pathways, each by its name and color. */ paths: string[] }

const pathsOf = (d: EnergyData | undefined): string[] => (d?.paths ?? []).map((p) => JSON.stringify([p.name, p.color]));

/** Which species a diagram's lines are of, in the order they are drawn: a line is known by its place only while this is the same. */
type SpeciesOrder = { label: string; drawn: boolean }[][];
const speciesOrder = (d: EnergyData | undefined): SpeciesOrder => (d?.paths ?? []).map((p) => p.points.map((q) => ({ label: plainText(labelParts(q.label, q.rich)), drawn: q.g !== null && isFinite(q.g) })));

/** The words each species' name had, by its words now, where the species are the same in the same order and some have only been given another name; null where they aren't, or may have changed places. */
function renamedSpecies(was: SpeciesOrder, now: SpeciesOrder): Map<string, string> | null {
  if (was.length !== now.length || was.some((p, i) => p.length !== now[i].length || p.some((q, k) => q.drawn !== now[i][k].drawn))) return null;
  const later = now.flat(), changed = was.flat().flatMap(({ label }, k) => (later[k].label === label ? [] : [{ from: label, to: later[k].label }]));
  // (a name that another of those had: they may have changed places)
  const from = new Set(changed.map((c) => c.from)), out = new Map<string, string>(), two = new Set<string>();
  if (changed.some((c) => from.has(c.to))) return null;
  for (const c of changed) { if ((out.get(c.to) ?? c.from) !== c.from) two.add(c.to); out.set(c.to, c.from); }
  for (const to of two) out.delete(to);
  return out;
}

/** Where the energies are among a diagram's own labels `texts`, in the order drawn: the place of each by its pathway and species. A level that pathways share is written once, by the first of them. Empty where one isn't there as its number is written (a label reworded by hand), or where another label, a species called 1, is written the same. */
function valuesOf(d: EnergyData | undefined, texts: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!d?.values) return out;
  let at = 0;
  const wrote = new Map<string, number>();
  for (const [pi, p] of d.paths.entries()) for (const [k, q] of p.points.entries()) {
    if (q.g === null || !isFinite(q.g) || d.paths.slice(0, pi).some((o) => o.points[k]?.g === q.g)) continue;
    const text = fixedText(q.g, d.digits), i = texts.indexOf(text, at);
    if (i < 0) return new Map();
    wrote.set(text, (wrote.get(text) ?? 0) + 1);
    out.set(`${pi}|${k}`, i);
    at = i + 1;
  }
  return texts.some((t) => wrote.has(t) && wrote.set(t, wrote.get(t)! - 1).get(t)! < 0) ? new Map() : out;
}

function groupsOfOwn(doc: Doc, f: Frame, before: EnergyData | undefined): OwnGroups | undefined {
  const of = (x: InGroup | undefined): InGroup | null => (x?.grp === undefined ? null : inGroup(x));
  const labels = new Map<string, (InGroup | null)[]>();
  for (const id of f.captions) { const c = doc.captions.get(id); if (c) { const t = plainText(c.runs), l = labels.get(t); if (l) l.push(of(c)); else labels.set(t, [of(c)]); } }
  // (the species' structures have texts and lines of their own, drawn after the diagram's: those are not its labels)
  const first = before && speciesTracker(before.paths);
  const theirs = (before?.paths ?? []).flatMap((p) => p.points.flatMap((q, k) => (q.g !== null && isFinite(q.g) && q.drawn?.atoms.length && first!(k, q) ? [q.drawn] : [])));
  for (const t of theirs.flatMap((c) => c.captions)) labels.get(plainText(t.runs))?.pop();
  const inTurn = f.captions.map((id) => { const c = doc.captions.get(id); return { text: c ? plainText(c.runs) : '', group: of(c) }; });
  inTurn.length = Math.max(0, inTurn.length - theirs.reduce((n, c) => n + c.captions.length, 0));
  const lines = f.shapes.flatMap((id) => { const s = doc.shapes.get(id); return s && energyDrawn(s) ? [of(s)] : []; });
  lines.length = Math.max(0, lines.length - theirs.reduce((n, c) => n + c.shapes.filter(energyDrawn).length, 0));
  const arrows = f.arrows.map((id) => of(doc.arrows.get(id)));
  return [...labels.values()].some((l) => l.some(Boolean)) || lines.some(Boolean) || arrows.some(Boolean) ? { labels, inTurn, lines, arrows, order: speciesOrder(before), values: valuesOf(before, inTurn.map((t) => t.text)), paths: pathsOf(before) } : undefined;
}

/**
 * Put a diagram's own labels and lines, drawn again, back in the groups they were in with something else: a label by its
 * place where nothing but numbers and names changed in a diagram of one pathway (a value that changed stays its species'; with
 * several, where a level two of them share is written once, a value by its pathway and species), else by its words, or those it had before its species was renamed (and its place among those with the same words, while there are as many), the lines and arrows by their order while the species are the same and there are as many as before. A group with nothing else left in it goes.
 */
function regroupOwn(doc: Doc, parts: EnergyParts, had: OwnGroups, d: EnergyData): void {
  const ofSpecies = new Set((parts.copies ?? []).flatMap(({ made }) => made.captions)), shapesOf = new Set((parts.copies ?? []).flatMap(({ made }) => made.shapes));
  const lines = parts.shapes.filter((id) => !shapesOf.has(id));
  const others = new Set(groupsInUse(doc)), back = new Map<number, number>();
  const put: { group: InGroup; set: (g: InGroup) => void }[] = [];
  const labels = new Map<string, number[]>();
  for (const id of parts.captions) if (!ofSpecies.has(id)) { const t = plainText(doc.captions.get(id)!.runs), l = labels.get(t); if (l) l.push(id); else labels.set(t, [id]); }
  const renamed = renamedSpecies(had.order, speciesOrder(d)), own = parts.captions.filter((id) => !ofSpecies.has(id));
  // (what a label says besides its numbers)
  const words = (t: string) => t.replace(/[\d.,+\-−–\s]/g, '');
  const inPlace = !!renamed && speciesOrder(d).filter((p) => p.some((q) => q.drawn)).length === 1 && own.length === had.inTurn.length
    && own.every((id, i) => { const t = plainText(doc.captions.get(id)!.runs); return words(renamed.get(t) ?? t) === words(had.inTurn[i].text); });
  if (inPlace) had.inTurn.forEach(({ group }, i) => { if (group) put.push({ group, set: (g) => doc.updateCaption(own[i], g) }); });
  else {
    // (with several pathways a value is known by its species, and only the other labels by their words)
    // (not where a pathway is now where another was: its values went with it)
    const paths = pathsOf(d), swapped = paths.some((p, i) => p !== had.paths[i] && had.paths.includes(p));
    const now = renamed && !swapped ? valuesOf(d, own.map((id) => plainText(doc.captions.get(id)!.runs))) : new Map<string, number>(), known = now.size > 0 && had.values.size > 0;
    const theirs = new Set(known ? had.values.values() : []), ours = new Set(known ? [...now.values()].map((i) => own[i]) : []), hadOf = new Map<string, (InGroup | null)[]>();
    if (known) for (const [key, i] of now) { const group = had.inTurn[had.values.get(key) ?? -1]?.group; if (group) put.push({ group, set: (g) => doc.updateCaption(own[i], g) }); }
    had.inTurn.forEach(({ text, group }, i) => { if (theirs.has(i)) return; const l = hadOf.get(text); if (l) l.push(group); else hadOf.set(text, [group]); });
    for (const [text, all] of labels) {
      const ids = all.filter((id) => !ours.has(id)), was = hadOf.get(text) ?? hadOf.get(renamed?.get(text) ?? text);
      if (was?.length === ids.length) was.forEach((group, i) => { if (group) put.push({ group, set: (g) => doc.updateCaption(ids[i], g) }); });
    }
  }
  const inOrder = renamed !== null;
  if (inOrder && lines.length === had.lines.length) had.lines.forEach((group, i) => { if (group) put.push({ group, set: (g) => doc.updateShape(lines[i], g) }); });
  if (inOrder && parts.arrows.length === had.arrows.length) had.arrows.forEach((group, i) => { if (group) put.push({ group, set: (g) => doc.updateArrow(parts.arrows[i], g) }); });
  for (const { group } of put) back.set(group.grp!, (back.get(group.grp!) ?? 0) + 1);
  for (const { group, set } of put) if (others.has(group.grp!) || back.get(group.grp!)! > 1) set(inGroup(group));
}

/**
 * Draw the diagram with its plot's top left corner at `at`. Returns what was made (the caller
 * puts it in a frame). Call inside an edit.
 */
export function drawEnergy(doc: Doc, m: Measure, d: EnergyData, at: Vec, avoid: readonly Avoid[] = []): EnergyParts {
  const out: EnergyParts = { captions: [], arrows: [], shapes: [] };
  const lw = doc.style.lineWidth, L = doc.style.bondLength;
  const n = Math.max(1, ...d.paths.map((p) => p.points.length));
  const all = d.paths.flatMap((p) => p.points.map((q) => q.g).filter((g): g is number => g !== null && isFinite(g)));
  if (!all.length) return out;
  const hi = Math.max(...all), lo = Math.min(...all);
  const look = d.look ?? {};
  const cols = columnXs(n, d.w, d.xs);
  // levels are as wide as the closest pair of columns allows
  // (two species given the same position don't count: they would make every level zero wide; review F430)
  const closest = cols.slice(1).reduce((mn, c, k) => {
    const apart = Math.abs(c - cols[k]);
    return apart > 1e-6 ? Math.min(mn, apart) : mn;
  }, d.w / n);
  const bar = Math.min(closest * 0.55, 4 * L);
  const y = (g: number) => (hi === lo ? at.y + d.h / 2 : at.y + ((hi - g) / (hi - lo)) * d.h);
  const x = (k: number) => at.x + (cols[k] ?? (k + 0.5) * (d.w / n));
  const sizeOf = { label: look.labelSize, value: look.valueSize, axis: look.axisSize } as const;

  const runsOf = (text: string, role: keyof typeof sizeOf, rich?: LabelPart[]) =>
    labelParts(text, rich).map((r) => ({ ...r, ...(look.font ? { font: look.font } : {}), ...(sizeOf[role] ? { size: sizeOf[role] } : {}) }));
  /** How tall a text of the diagram is when it is drawn. */
  const tall = (text: string, role: keyof typeof sizeOf, rich?: LabelPart[]): number => {
    const b = m.captionBox({ id: 0, x: 0, y: 0, runs: runsOf(text, role, rich), justify: 'left' });
    return b.y2 - b.y1;
  };

  const caption = (text: string, target: Vec, anchor: 'above' | 'below' | 'left' | 'right' | 'centre', color?: string, extra: Partial<Caption> = {}, role: 'label' | 'value' | 'axis' = 'value', rich?: LabelPart[]): Caption => {
    const runs = runsOf(text, role, rich).map((r) => ({ ...r, ...(color && color !== '#000000' ? { color } : {}) }));
    const c = doc.addCaption({ x: 0, y: 0, runs, justify: 'left', ...extra });
    const b = m.captionBox(c);
    const w = b.x2 - b.x1, h = b.y2 - b.y1;
    const want = anchor === 'above' ? { x: target.x - w / 2, y: target.y - h } : anchor === 'below' ? { x: target.x - w / 2, y: target.y }
      : anchor === 'left' ? { x: target.x - w, y: target.y - h / 2 } : anchor === 'right' ? { x: target.x, y: target.y - h / 2 } : { x: target.x - w / 2, y: target.y - h / 2 };
    doc.updateCaption(c.id, { x: want.x - b.x1, y: want.y - b.y1 });
    out.captions.push(c.id);
    return doc.captions.get(c.id)!;
  };
  // points along every line and curve drawn, so a label can be kept off them
  const ink: Vec[] = [];
  const trace = (a: Vec, b: Vec) => {
    const k = Math.min(512, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2)));
    for (let i = 0; i <= k && ink.length < 20000; i++) ink.push({ x: a.x + ((b.x - a.x) * i) / k, y: a.y + ((b.y - a.y) * i) / k });
  };
  const line = (x1: number, y1: number, x2: number, y2: number, more: Partial<Shape> = {}) => {
    trace({ x: x1, y: y1 }, { x: x2, y: y2 });
    out.shapes.push(doc.addShape({ kind: 'line', x1, y1, x2, y2, color: '#000000', ...more }).id);
  };
  const arrow = (tail: Vec, head: Vec, more: Partial<Arrow> = {}) =>
    out.arrows.push(doc.addArrow({
      tail, head, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0,
      headLength: lw * 8, headWidth: lw * 2.2, ...more,
    }).id);

  const gap = 0.25 * L;
  // (a level is a thick line: half of it on each side, and its texts stay clear of it)
  const half = (look.levelWidth ?? energyAutoLook(doc.style).levelWidth) / 2, off = Math.max(gap, half) + lw;
  const joinW = look.joinWidth ? { lineWidth: look.joinWidth } : {};
  const fmt = (g: number) => fixedText(g, d.digits);
  const valueSize = look.valueSize ?? doc.style.captionSize;
  /** On a curve, a peak's name goes over it (the curve falls away beneath). */
  const peakAt = (shown: { q: EnergyPoint }[], i: number): boolean => {
    const prev = shown[i - 1]?.q.g ?? -Infinity, next = shown[i + 1]?.q.g ?? -Infinity;
    return d.style === 'curve' && shown[i].q.g! > prev && shown[i].q.g! > next;
  };
  const shownOf = (p: EnergyPath) => p.points.map((q, k) => ({ q, k })).filter(({ q }) => q.g !== null && isFinite(q.g));
  // a name pathways share in a column goes under the lowest level drawn with it (or over the
  // highest peak, when every one of them is a peak), so it is written once, clear of the others (review F432)
  // (`paths`: how many pathways give it there; a name more than one gives is written in black)
  const nameAt = new Map<string, { g: number; peak: boolean; paths: Set<number> }>();
  d.paths.forEach((p, pi) => {
    const shown = shownOf(p);
    shown.forEach(({ q, k }, i) => {
      if (!q.label) return;
      const key = `${k}|${q.label}`, peak = peakAt(shown, i), had = nameAt.get(key);
      const better = !had || (had.peak && !peak) || (had.peak === peak && (peak ? q.g! > had.g : q.g! < had.g));
      const paths = had?.paths ?? new Set<number>();
      paths.add(pi);
      if (better) nameAt.set(key, { g: q.g!, peak, paths });
    });
  });
  /** The names written under or over the level at `g` of column `k`, each once. */
  const namesAt = (k: number, g: number): EnergyPoint[] => [...new Map(d.paths.flatMap((o) => { const q = o.points[k]; return q?.g === g && q.label && nameAt.get(`${k}|${q.label}`)?.g === g ? [[q.label, q] as const] : []; }).reverse()).values()];
  /**
   * Which side of each level of a column (by its energy) its energy and its names go, so that none is on another or
   * across a level: the energy over it and the names under it where they fit so. Null where nothing fits, or there are
   * too many levels to try.
   */
  const sidesOf = (k: number): Map<number, { under: boolean; over: boolean }> | null => {
    const gs = [...new Set(d.paths.map((o) => o.points[k]?.g).filter((g): g is number => g !== null && g !== undefined && isFinite(g)))].sort((p, q) => q - p);
    if (d.style !== 'levels' || gs.length < 2 || gs.length > 5) return null;
    const at = gs.map((g) => y(g)), values = gs.map((g) => (d.values ? tall(fmt(g), 'value') : 0));
    const names = gs.map((g) => namesAt(k, g).reduce((t, q) => t + tall(q.label, 'label', q.rich), 0));
    // (the half of a level its neighbors' texts must stay clear of; where thick levels leave no room for that, only its middle)
    let best: number[] | null = null, least = Infinity, edge = half;
    // (what the texts and the bars so far reach down to, the highest first: a text must be below both, a bar below the texts)
    const go = (i: number, text: number, bars: number, cost: number, picks: number[]): void => {
      if (cost >= least) return;
      if (i === gs.length) { best = picks; least = cost; return; }
      for (const pick of [0, 1, 2, 3]) {
        const under = !!(pick & 1), over = !!(pick & 2), value = values[i];
        if ((under && !value) || (over && !names[i])) continue;
        const up = (under ? 0 : value + (over ? gap / 2 : 0)) + (over ? names[i] : 0), down = (under ? value : 0) + (over ? 0 : names[i]);
        if (at[i] - edge < text || (up && at[i] - off - up < Math.max(text, bars))) continue;
        go(i + 1, down ? at[i] + off + down : up ? at[i] - off : text, at[i] + edge, cost + Number(under) + Number(over), [...picks, pick]);
      }
    };
    go(0, -Infinity, -Infinity, 0, []);
    if (!best && half > lw) { edge = lw; go(0, -Infinity, -Infinity, 0, []); }
    return best && new Map((best as number[]).map((pick, i) => [gs[i], { under: !!(pick & 1), over: !!(pick & 2) }]));
  };
  const columns = Array.from({ length: n }, (_, k) => sidesOf(k));
  const labelled = new Set<string>();
  // how far the text round each drawn level reaches (above and below), so a second name there goes beyond it
  const reach = new Map<string, { top: number; bottom: number }>();
  d.paths.forEach((p, pi) => {
    const color = p.color || '#000000';
    const tint = color !== '#000000' ? { color } : {};
    const shown = shownOf(p);
    shown.forEach(({ q, k }, i) => {
      const yy = y(q.g!);
      const spot = `${k}|${q.g}`;
      // a species pathways share (same column, same energy) is drawn once, by the first, in black
      const shared = d.paths.slice(0, pi).some((o) => o.points[k]?.g === q.g);
      const both = d.paths.slice(pi + 1).some((o) => o.points[k]?.g === q.g);
      const own = both ? '#000000' : color;
      const peak = peakAt(shown, i), side = columns[k]?.get(q.g!);
      /** Whether another pathway's level in the column is within `lines` lines of text of this one, above (1) or below (-1). */
      const near = (dir: 1 | -1, lines: number) => d.paths.some((o) => { const g = o.points[k]?.g, by = g === null || g === undefined || !isFinite(g) ? 0 : (yy - y(g)) * dir; return by > 1e-6 && by < lines * valueSize; });
      /** `from`, or past the text already written round a level that close, where the next text down would be on it. */
      const past = (from: number) => [...reach].filter(([at]) => at !== spot && at.startsWith(`${k}|`)).map(([, r]) => r).sort((p, q) => p.top - q.top)
        .reduce((b, r) => (r.top < b + 1.2 * valueSize && r.bottom > b ? r.bottom : b), from);
      let { top, bottom } = reach.get(spot) ?? { top: yy - (d.style === 'levels' ? off : gap), bottom: yy + (d.style === 'levels' ? off : gap + lw) };
      if (!shared) {
        if (d.style === 'levels') line(x(k) - bar / 2, yy, x(k) + bar / 2, yy, { bold: true, ...(look.levelWidth ? { lineWidth: look.levelWidth } : {}), ...(own !== '#000000' ? { color: own } : {}) });
        // on a curve, a trough's energy goes under it too (the curve rises on either side)
        // (and a level's, where another pathway's is so close over it that the two energies would be written on each
        // other, with room for it over the next one down)
        const under = d.style === 'curve' ? !peak : side ? side.under : near(1, 1.2) && !near(-1, 2.6);
        if (under && d.style === 'levels' && !side) bottom = past(bottom);
        if (d.values && under) bottom = m.captionBox(caption(fmt(q.g!), { x: x(k), y: bottom }, 'below', own)).y2;
        else if (d.values) top = m.captionBox(caption(fmt(q.g!), { x: x(k), y: top }, 'above', own)).y1 - gap / 2;
      }
      const key = `${k}|${q.label}`;
      const mine = nameAt.get(key);
      // (a pathway's own name for a species it shares with an earlier one is still written, under the first; review F431)
      if (q.label && !labelled.has(key) && mine?.g === q.g && mine.peak === peak) {
        labelled.add(key);
        const ink2 = pi && d.paths.length > 1 && !both && mine.paths.size < 2 ? color : undefined;
        if (peak || side?.over) top = m.captionBox(caption(q.label, { x: x(k), y: top }, 'above', ink2, {}, 'label', q.rich)).y1;
        else bottom = m.captionBox(caption(q.label, { x: x(k), y: d.style === 'levels' && d.values && !side && near(-1, 1.2) ? past(bottom) : bottom }, 'below', ink2, {}, 'label', q.rich)).y2;
      }
      reach.set(spot, { top, bottom });
    });
    // joined: dashed between the ends of the levels, or a smooth S from middle to middle (or
    // in the pathway's own line style)
    const dash = joinDash(d, p);
    for (let i = 0; i + 1 < shown.length; i++) {
      const a = shown[i], b = shown[i + 1];
      const ya = y(a.q.g!), yb = y(b.q.g!);
      if (d.style === 'levels') {
        line(x(a.k) + bar / 2, ya, x(b.k) - bar / 2, yb, { ...dashLook(dash), ...tint, ...joinW });
        continue;
      }
      const p0 = { x: x(a.k), y: ya }, p1 = { x: x(b.k), y: yb };
      for (let t = 0; t < 1; t += 1 / 24) trace(cosineAt(p0, p1, t), cosineAt(p0, p1, t + 1 / 24));
      // dots along a curve: short straight pieces of it, dotted
      if (dash === 'dotted') {
        for (let t = 0; t < 1 - 1e-9; t += 1 / 16) {
          const u = cosineAt(p0, p1, t), v = cosineAt(p0, p1, t + 1 / 16);
          out.shapes.push(doc.addShape({ kind: 'line', x1: u.x, y1: u.y, x2: v.x, y2: v.y, color, dashed: true, dotted: true, ...joinW }).id);
        }
        continue;
      }
      for (const piece of sCurve(p0, p1)) arrow(piece.tail, piece.head, { sweep: piece.sweep, ...(dash === 'dashed' ? { line: 'dashed' as const } : {}), ...tint, ...joinW });
    }
  });

  if (d.overall) {
    // the overall change: a double arrow past the last species (or at overallX), with dashed leader lines
    // (pathways with the same first and last species at the same energies share one, in black unless
    // all are one color)
    const changes = new Map<string, { a: { k: number; g: number }; b: { k: number; g: number }; color: string }>();
    for (const p of d.paths) {
      const shown = shownOf(p);
      if (shown.length < 2) continue;
      const a = { k: shown[0].k, g: shown[0].q.g! }, last = shown[shown.length - 1], b = { k: last.k, g: last.q.g! };
      if (Math.abs(b.g - a.g) < 1e-9) continue;
      const key = `${a.k}|${a.g}|${b.k}|${b.g}`, had = changes.get(key), color = p.color || '#000000';
      if (!had) changes.set(key, { a, b, color });
      else if (had.color !== color) had.color = '#000000';
    }
    const list = [...changes.values()];
    const custom = d.overallX !== undefined && isFinite(d.overallX);
    // the arrows (as wide as their leader lines reach past them) and labels drawn so far, to keep the next clear of
    const put: Rect[] = [], outAt: number[] = [];
    list.forEach(({ a, b, color }, i) => {
      const tint = color !== '#000000' ? { color } : {};
      const text = `${d.quantity.replace(/‡$/, '')} = ${fmt(b.g - a.g)}`;
      const ya = y(a.g), yb = y(b.g);
      // (arrows put left of the first species by hand go on to the left, with their labels there)
      const anchor = custom ? at.x + clampSpanFrac(d.overallX!) * d.w : 0;
      const side: 1 | -1 = custom && anchor < x(a.k) ? -1 : 1;
      const start = custom ? anchor + side * 1.1 * i * L : x(b.k) + bar / 2 + (0.6 + 1.1 * i) * L;
      let xx = start, mid = (ya + yb) / 2;
      // (inside the plot the dashed lines go on past the label to the last species)
      const inside = custom && side > 0 && start < x(b.k);
      if (list.length > 1 || inside) {
        const c = caption(text, { x: 0, y: 0 }, 'right', color);
        const r = m.captionBox(c), w = r.x2 - r.x1, h = r.y2 - r.y1;
        doc.removeCaption(c.id);
        out.captions.pop();
        // the label as near halfway up as keeps it off every dashed line that passes there; with no such place
        // along the arrow, above or below one of the lines
        // (an earlier pathway's only where its arrow is farther out)
        const own = [ya, yb], others = list.flatMap((o, k) => (k !== i && (k > i || (custom && side > 0) || side * (outAt[k] - start) > 0) ? [y(o.a.g), y(o.b.g)] : []));
        const clear = (v: number, ends: number[]) => ends.every((e) => Math.abs(e - v) >= h / 2 + lw);
        const along = [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9].map((f) => ya + (yb - ya) * f).find((v) => clear(v, inside ? [...own, ...others] : others));
        const all = [...own, ...others];
        mid = along ?? all.flatMap((e) => [e - h / 2 - 1.5 * lw, e + h / 2 + 1.5 * lw]).filter((v) => clear(v, all))
          .reduce((best, v) => (Math.abs(v - mid) < Math.abs(best - mid) ? v : best), Infinity);
        const boxes = (v: number): Rect[] => [
          { x1: v - 0.3 * L, x2: v + 0.3 * L, y1: Math.min(ya, yb), y2: Math.max(ya, yb) },
          { x1: side > 0 ? v + gap : v - gap - w, x2: side > 0 ? v + gap + w : v - gap, y1: mid - h / 2, y2: mid + h / 2 },
        ];
        // moved on outward, past each arrow or label in its way
        for (let n = 0; n <= 4 * put.length; n++) {
          const mine = boxes(xx);
          const hit = put.flatMap((o) => mine.flatMap((r1) => (o.x1 < r1.x2 && r1.x1 < o.x2 && o.y1 < r1.y2 && r1.y1 < o.y2 ? [side > 0 ? o.x2 - r1.x1 : r1.x2 - o.x1] : [])));
          if (!hit.length) break;
          xx += side * (Math.max(...hit) + gap);
        }
        put.push(...boxes(xx));
      }
      outAt.push(xx);
      const leaderTo = (k: number, gk: number) => {
        const from = d.style === 'curve' ? 0 : bar / 2;
        if (Math.abs(xx - x(k)) <= from + (from ? 0 : 1e-6)) return;
        const dir = xx >= x(k) ? 1 : -1;
        line(x(k) + dir * from, y(gk), xx + dir * 0.3 * L, y(gk), { dashed: true, color });
      };
      // (on a curve, an arrow in its usual place has always had the line start half a level on from the first species)
      if (custom || d.style === 'levels') leaderTo(a.k, a.g);
      else line(x(a.k) + bar / 2, ya, xx + 0.3 * L, ya, { dashed: true, color });
      // (beside the last level, its own arrow needs no line to it; one moved on does)
      if (custom || d.style === 'curve' || xx > start) leaderTo(b.k, b.g);
      trace({ x: xx, y: ya }, { x: xx, y: yb });
      arrow({ x: xx, y: ya }, { x: xx, y: yb }, { headStyle: 'full', tailStyle: 'full', ...tint });
      caption(text, { x: xx + side * gap, y: mid }, side > 0 ? 'right' : 'left', color);
    });
  }


  if (d.axis) {
    const ax = at.x - 0.6 * L, top = at.y - 1.6 * L, bottom = at.y + d.h + 2.4 * L;
    const axisLook = { ...(look.axisWidth ? { lineWidth: look.axisWidth } : {}), ...(look.axisColor && look.axisColor !== '#000000' ? { color: look.axisColor } : {}) };
    arrow({ x: ax, y: bottom }, { x: ax, y: top }, { headStyle: 'full', ...axisLook });
    if (d.yLabel !== false) {
      caption(look.yTitle?.trim() || `${d.quantity} (${d.unit.replace('/mol', ' mol^{−1}')})`, { x: ax - gap, y: (top + bottom) / 2 }, 'left', undefined, {}, 'axis');
      // the axis title reads up the page
      const t = doc.captions.get(out.captions[out.captions.length - 1])!;
      turnUp(doc, m, t, { x: ax - gap, y: (top + bottom) / 2 });
    }
    if (d.xLabel !== false) {
      caption(look.xTitle?.trim() || 'Reaction coordinate', { x: at.x + d.w / 2, y: bottom + gap }, 'below', undefined, {}, 'axis');
    }
    line(ax, bottom, at.x + d.w, bottom, axisLook);
  }

  // what is drawn so far, to keep a bracket's label clear of
  const taken = (): Rect[] => out.captions.map((id) => m.captionBox(doc.captions.get(id)!));
  // how badly a label at r would sit: text it covers counts most, then lines it crosses
  const clash = (r: Rect, others: Rect[]) =>
    others.reduce((n, o) => n + Math.max(0, Math.min(r.x2, o.x2) - Math.max(r.x1, o.x1)) * Math.max(0, Math.min(r.y2, o.y2) - Math.max(r.y1, o.y1)), 0)
    + ink.filter((q) => q.x > r.x1 - lw && q.x < r.x2 + lw && q.y > r.y1 - lw && q.y < r.y2 + lw).length;
  /**
   * A double arrow from species `fromK`'s energy to species `toK`'s, beside `toK` (its right,
   * else its left, wherever its label is clearer), with a dashed line across from `fromK`.
   */
  const span = (color: string, fromK: number, fromG: number, toK: number, toG: number, text: string) => {
    const low = Math.min(fromG, toG), high = Math.max(fromG, toG);
    const others = taken();
    // beside the second species on its right, else on its left, as near halfway up as is clear
    let side: 1 | -1 = toK >= fromK ? 1 : -1, f = 0.5, worst = Infinity;
    const sides: (1 | -1)[] = toK >= fromK ? [1, -1] : [-1, 1];
    search: for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) {
      for (const s of sides) {
        const xx = x(toK) + s * (bar / 2 + 0.4 * L);
        const c = caption(text, { x: xx + s * gap, y: y(low) + (y(high) - y(low)) * t }, s > 0 ? 'right' : 'left', color);
        const bad = clash(m.captionBox(c), others);
        doc.removeCaption(c.id);
        out.captions.pop();
        if (bad < worst) { worst = bad; side = s; f = t; }
        if (!bad) break search;
      }
    }
    const xx = x(toK) + side * (bar / 2 + 0.4 * L);
    trace({ x: xx, y: y(low) }, { x: xx, y: y(high) });
    const from = { x: xx, y: y(low) }, to = { x: xx, y: y(high) };
    arrow(from, to, { headStyle: 'full', tailStyle: 'full', ...(color !== '#000000' ? { color } : {}) });
    // the dashed line runs across from the first species' level (from its edge facing the arrow)
    const fx = x(fromK) + (xx > x(fromK) ? bar / 2 : -bar / 2);
    line(fx, y(fromG), xx + side * 0.3 * L, y(fromG), { dashed: true, color });
    caption(text, { x: xx + side * gap, y: from.y + (to.y - from.y) * f }, side > 0 ? 'right' : 'left', color);
  };
  if (d.barrier) {
    d.paths.forEach((p, pi) => {
      const b = largestBarrier(p);
      if (!b) return;
      const color = p.color || '#000000';
      const text = `${d.quantity}^‡ = ${fmt(b.high - b.low)}`;
      if (d.barrierX !== undefined && isFinite(d.barrierX)) {
        const xx = at.x + clampSpanFrac(d.barrierX) * d.w + 1.1 * pi * L;
        const leaderTo = (k: number, gk: number) => {
          if (d.style === 'curve') {
            if (Math.abs(xx - x(k)) > 1e-6) {
              const dir = xx >= x(k) ? 1 : -1;
              line(x(k), y(gk), xx + dir * 0.3 * L, y(gk), { dashed: true, color });
            }
          } else if (Math.abs(xx - x(k)) > bar / 2) {
            const dir = xx > x(k) ? 1 : -1;
            line(x(k) + dir * (bar / 2), y(gk), xx + dir * 0.3 * L, y(gk), { dashed: true, color });
          }
        };
        leaderTo(b.from, b.low);
        leaderTo(b.top, b.high);
        trace({ x: xx, y: y(b.low) }, { x: xx, y: y(b.high) });
        const from = { x: xx, y: y(b.low) }, to = { x: xx, y: y(b.high) };
        arrow(from, to, { headStyle: 'full', tailStyle: 'full', ...(color !== '#000000' ? { color } : {}) });
        const others = taken();
        const prefSide: 1 | -1 = xx >= x(b.top) ? 1 : -1;
        const sides: (1 | -1)[] = [prefSide, prefSide === 1 ? -1 : 1];
        let side: 1 | -1 = prefSide, f = 0.5, worst = Infinity;
        searchB: for (const t of [0.5, 0.35, 0.65, 0.2, 0.8, 0.1, 0.9]) {
          for (const s of sides) {
            const c = caption(text, { x: xx + s * gap, y: from.y + (to.y - from.y) * t }, s > 0 ? 'right' : 'left', color);
            const bad = clash(m.captionBox(c), others);
            doc.removeCaption(c.id);
            out.captions.pop();
            if (bad < worst) { worst = bad; side = s; f = t; }
            if (!bad) break searchB;
          }
        }
        caption(text, { x: xx + side * gap, y: from.y + (to.y - from.y) * f }, side > 0 ? 'right' : 'left', color);
        return;
      }
      span(color, b.from, b.low, b.top, b.high, text);
    });
  }

  for (const br of d.brackets ?? []) {
    const p = d.paths[br.path];
    const qa = p?.points[br.from], qb = p?.points[br.to];
    if (!qa || !qb || qa.g === null || qb.g === null || !isFinite(qa.g) || !isFinite(qb.g) || br.from === br.to) continue;
    span(p.color || '#000000', br.from, qa.g, br.to, qb.g, bracketText(d, qa, qb, fmt));
  }

  if (d.paths.length > 1) {
    // a key at the top right
    let ky = at.y - 1.2 * L;
    for (const [j, p] of d.paths.entries()) {
      const x2 = at.x + d.w, x1 = x2 - 1.6 * L;
      // (one with no name: numbered as the window's route buttons are)
      const k = caption(p.name.trim() ? p.name : `Route ${j + 1}`, { x: x1 - gap, y: ky }, 'left', p.color, {}, 'label', p.name.trim() ? p.nameRich : undefined);
      // the key shows a pathway's line style where the pathways differ in it, else its level
      const styled = d.paths.some((o) => joinDash(d, o) !== joinDash(d, p));
      line(x1, ky, x2, ky, { ...(styled ? dashLook(joinDash(d, p)) : { bold: d.style === 'levels' }), ...(p.color !== '#000000' ? { color: p.color } : {}) });
      const b = m.captionBox(k);
      ky += Math.max(b.y2 - b.y1, 0.8 * L);
    }
  }
  // the boxes of the structures drawn, to write the level of theory under them
  const drawnBoxes: Rect[] = [];
  const drawnAny = d.paths.some((p) => p.points.some((q) => q.drawn?.atoms.length));
  if (d.structures || drawnAny) {
    // each species' structure (drawn here, else its file's geometry) above its level (or as
    // `place` says), moved on until it is clear of the text, lines and other structures
    const box = Math.min(closest * 0.92, 5 * L), h = box * 0.8;
    const place = d.place ?? 'above';
    const taken: Rect[] = out.captions.map((id) => m.captionBox(doc.captions.get(id)!));
    const clear = (r: Rect) => !taken.some((o) => o.x1 < r.x2 && r.x1 < o.x2 && o.y1 < r.y2 && r.y1 < o.y2)
      && !ink.some((q) => q.x > r.x1 && q.x < r.x2 && q.y > r.y1 && q.y < r.y2);
    /**
     * The top of a structure `tall` high at the level at `yy`, clear of what is there: away from the level the way it goes
     * (`up`), else on the level's other side, else farther out on either side.
     */
    const topFor = (yy: number, up: 1 | -1, tall: number, free: (top: number) => boolean): number => {
      const start = (way: 1 | -1) => (way < 0 ? yy - gap - tall : yy + gap), other = up < 0 ? 1 : -1;
      for (const [from, to] of [[0, 40], [41, 240]]) for (const way of [up, other] as const) for (let n = from; n <= to; n++) {
        const top = start(way) + way * n * 0.25 * L;
        if (free(top)) return top;
      }
      return start(up) + up * 10 * L;
    };
    // (one structure per species: two pathways' species in one column at different energies, or
    // named differently, each get theirs; review F061)
    const first = speciesTracker(d.paths);
    d.paths.forEach((p, pi) => {
      const shown = p.points.map((q, k) => ({ q, k })).filter(({ q }) => q.g !== null && isFinite(q.g));
      shown.forEach(({ q, k }, i) => {
        const drawn = q.drawn?.atoms.length ? q.drawn : null;
        // (a species pathways share is the same column, energy and name; review F061. Two pathways that drew
        // different structures for it each get theirs: coordinators #1164, from #1145)
        if ((!drawn && (!d.structures || !q.geom?.length)) || !first(k, q)) return;
        const prev = shown[i - 1]?.q.g ?? -Infinity, next = shown[i + 1]?.q.g ?? -Infinity;
        const up = place === 'above' ? -1 : place === 'below' ? 1 : q.g! > prev && q.g! > next ? -1 : 1;
        const yy = y(q.g!);
        if (drawn) {
          // the structure as drawn, at the drawing's own size, its middle over the level's
          const b = contentsBox(drawn, L);
          const bw = b.x2 - b.x1, bh = b.y2 - b.y1;
          const at3 = (t2: number): Rect => ({ x1: x(k) - bw / 2, y1: t2, x2: x(k) + bw / 2, y2: t2 + bh });
          // (the room it takes: with its repeat brackets, which can reach far past its atoms. One structure's brackets
          // over another's atoms would repeat those as well)
          const room = withBrackets(drawn, b, doc.style.labelSize), roomAt = (t2: number): Rect => { const o = at3(t2); return { x1: o.x1 + room.x1 - b.x1, y1: o.y1 + room.y1 - b.y1, x2: o.x2 + room.x2 - b.x2, y2: o.y2 + room.y2 - b.y2 }; };
          const off = avoid.filter((o) => !o.not.has(`${pi},${k}`));
          const free = (o: Rect) => clear(o) && !off.some(({ r }) => r.x1 < o.x2 && o.x1 < r.x2 && r.y1 < o.y2 && o.y1 < r.y2);
          const top2 = topFor(yy, up, bh, (t2) => free(roomAt(t2)));
          const r = at3(top2), all = roomAt(top2);
          // (with the signs stuck to its atoms: a charge shown circled is a sign, not the atom's own label)
          const made = placeContents(doc, drawn, r.x1 - b.x1, r.y1 - b.y1, true);
          (out.placed ??= new Map()).set(q, { x: r.x1 - b.x1, y: r.y1 - b.y1 });
          taken.push(all);
          drawnBoxes.push(all);
          out.captions.push(...made.captions);
          out.shapes.push(...made.shapes);
          pushAll(out.atoms ??= [], made.atoms);
          (out.species ??= []).push(drawn.atoms.map((a) => made.ids.get(a.id) ?? 0));
          (out.copies ??= []).push({ q, drawn, made });
          return;
        }
        const at2 = (t: number): Rect => ({ x1: x(k) - box / 2, y1: t, x2: x(k) + box / 2, y2: t + h });
        const top = topFor(yy, up, h, (t) => clear(at2(t)));
        const ts = isTsLabel(q.label, q.rich);
        const bonds = qmBonds(q.geom!, ts);
        const flat2d = q.view?.style ? q.view.style === '2d' : d.structures === '2d';
        const parts = flat2d
          ? drawSkeleton(doc, m, q.geom!, bonds, q.flat, at2(top), L, ts && !!d.distances, geomHidden(q.geom!, bonds, q.view), q.geomState)
          : drawBalls(doc, m, q.geom!, bonds, at2(top), ts && !!d.distances, q.view, d.look3d);
        taken.push(at2(top));
        out.captions.push(...parts.captions);
        out.shapes.push(...parts.shapes);
      });
    });
  }

  if (d.theory?.trim()) {
    // under everything, at the left
    const all = [...out.captions.map((id) => m.captionBox(doc.captions.get(id)!)), ...out.shapes.map((id) => shapeBox(doc.shapes.get(id)!)), ...drawnBoxes];
    const low = Math.max(at.y + d.h, ...all.map((r) => r.y2));
    caption(d.theory.trim(), { x: d.axis ? at.x - 0.6 * L : at.x, y: low + gap }, 'right', undefined, { runs: [{ text: d.theory.trim(), size: doc.style.captionSize * 0.85, ...(look.font ? { font: look.font } : {}) }] });
    const c = doc.captions.get(out.captions[out.captions.length - 1])!;
    const b = m.captionBox(c);
    doc.updateCaption(c.id, { y: c.y + (low + gap - b.y1) });
  }

  return out;
}

/** Turn a caption to read up the page, its middle at `p` (it lies to the left of p). */
function turnUp(doc: Doc, m: Measure, c: Caption, p: Vec): void {
  const b = m.captionBox({ ...c, rot: undefined });
  const w = b.x2 - b.x1;
  // turned −90° about (x, y): the text runs up from there, its top towards the left
  const descent = b.y2 - c.y;
  doc.updateCaption(c.id, { x: p.x - descent, y: p.y + w / 2, rot: -90 });
}

/**
 * A smooth climb or fall from p0 to p1, flat at both ends (half a cosine wave), as short arcs:
 * each runs through three points of the wave, so the pieces meet smoothly.
 */
/** A point `t` of the way along the cosine S from p0 to p1 (flat at both ends). */
function cosineAt(p0: Vec, p1: Vec, t: number): Vec {
  return { x: p0.x + (p1.x - p0.x) * t, y: p0.y + ((p1.y - p0.y) * (1 - Math.cos(Math.PI * t))) / 2 };
}

export function sCurve(p0: Vec, p1: Vec, pieces = 6): { tail: Vec; head: Vec; sweep: number }[] {
  if (Math.abs(p1.y - p0.y) < 1e-6) return [{ tail: p0, head: p1, sweep: 0 }];
  const at = (t: number) => cosineAt(p0, p1, t);
  const out: { tail: Vec; head: Vec; sweep: number }[] = [];
  for (let i = 0; i < pieces; i++) {
    const tail = at(i / pieces), head = at((i + 1) / pieces);
    out.push({ tail, head, sweep: sweepThrough(tail, head, at((i + 0.5) / pieces)) });
  }
  return out;
}

/**
 * The largest climb on a pathway: from the lowest point up to the highest point after it
 * (the energetic span read simply). Columns of the low and high points, and their energies.
 */
export function largestBarrier(p: EnergyPath): { from: number; top: number; low: number; high: number } | null {
  let best: { from: number; top: number; low: number; high: number } | null = null;
  let lowK = -1, low = Infinity;
  p.points.forEach((q, k) => {
    if (q.g === null || !isFinite(q.g)) return;
    if (lowK >= 0 && q.g - low > (best ? best.high - best.low : 0)) best = { from: lowK, top: k, low, high: q.g };
    if (q.g < low) { low = q.g; lowK = k; }
  });
  return best;
}

/** How a pathway's species are joined: its own style, else dashed between levels and solid along a curve. */
export function joinDash(d: Pick<EnergyData, 'style'>, p: Pick<EnergyPath, 'dash'>): EnergyDash {
  return p.dash ?? (d.style === 'levels' ? 'dashed' : 'solid');
}

/** The pieces of a name that tell a mark from part of a name: text, and whether it is raised or lowered. */
type Pieces = { text: string; sub?: boolean; sup?: boolean }[];

/**
 * Where the ‡ that mark a transition state are in a name given as pieces (as characters, counted by code
 * point): every ‡ but one between a letter or digit and a letter set level with it ("a‡b"), which is part
 * of a name. A ‡ before a digit is a mark ("TS‡2", the second transition state), and so is one followed
 * by a raised or lowered letter (TS^{‡}_{a}).
 */
function tsMarksIn(pieces: Pieces): number[] {
  const cs = pieces.flatMap((r) => [...r.text].map((c) => ({ c, level: !r.sub && !r.sup })));
  const before = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
  const after = (x: { c: string; level: boolean } | undefined) => !!x && x.level && /\p{L}/u.test(x.c);
  const at: number[] = [];
  cs.forEach((x, i) => { if (x.c === '‡' && !(before(cs[i - 1]?.c) && after(cs[i + 1]))) at.push(i); });
  return at;
}

/** Where the ‡ that mark a transition state are in plain text (see tsMarksIn). */
export function tsMarkPlaces(label: string): number[] {
  return tsMarksIn([{ text: label }]);
}

/** A species named as a transition state: its label (with its `rich` pieces, if it has them), read as drawn (TS^{‡}_{a} is one), has a ‡ that is a mark, not part of a name (see tsMarksIn). */
export function isTsLabel(label: string, rich?: LabelPart[]): boolean {
  return label.includes('‡') && tsMarksIn(labelParts(label, rich)).length > 0;
}

/** As isTsLabel, for a name given as pieces (the window's fields), whose raised and lowered letters are not written with ^ and _ (a literal ^ stays one). */
export function isTsParts(parts: LabelPart[]): boolean {
  return tsMarksIn(parts).length > 0;
}

/** A label's parts without its transition-state marks (a ‡ that is part of a name stays). */
export function withoutTsMarks<P extends LabelPart>(parts: P[]): P[] {
  const gone = new Set(tsMarksIn(parts));
  let k = 0;
  return parts.map((p) => ({ ...p, text: [...p.text].filter(() => !gone.has(k++)).join('') })).filter((p) => p.text);
}

/** A species name as drawn, in plain text: TS^{‡} reads TS‡. */
export const labelPlain = (label: string): string => partsText(chemRuns(label));

/**
 * The name for a new transition state among species already named (`labels` as stored): TS‡ if none is
 * called that, else TS1‡, TS2‡ and so on. A name is compared as drawn, so TS^{‡} counts as TS‡.
 */
export function nextTsName(labels: Iterable<string>): string {
  const have = new Set([...labels].map((l) => labelPlain(l).trim()));
  // (a ‡ before a digit is a mark too: TS‡2 is the second transition state, so it takes the place of TS2‡)
  if (!have.has('TS‡') && ![...have].some((s) => /^TS(\d*‡|‡\d+)$/.test(s))) return 'TS‡';
  for (let k = 1; k <= 99; k++) if (!have.has(`TS${k}‡`) && !have.has(`TS‡${k}`)) return `TS${k}‡`;
  return 'TS‡';
}

const dashLook = (dash: EnergyDash): Partial<Shape> => (dash === 'dotted' ? { dashed: true, dotted: true } : dash === 'dashed' ? { dashed: true } : {});

/**
 * A bracket's label: ΔG‡ when it climbs to a transition state (a name with ‡), else ΔG, with
 * the change from the first species to the second.
 */
export function bracketText(d: Pick<EnergyData, 'quantity'>, a: EnergyPoint, b: EnergyPoint, fmt: (g: number) => string): string {
  const q = d.quantity.replace(/[‡]$|\^‡$/, '');
  const up = b.g! > a.g!;
  const ts = up && isTsLabel(b.label, b.rich);
  return `${q}${ts ? '^‡' : ''} = ${fmt(b.g! - a.g!)}`;
}

/** Where the plot goes in a diagram's frame box, and its size (when it is drawn again, or resized by hand). */
export function plotFromBox(b: Rect, d: EnergyData, L: number): { at: Vec; w: number; h: number } {
  const g = d.margins ?? { l: d.axis ? 2.6 * L : 0.3 * L, t: 2.2 * L, r: 0.3 * L, b: d.axis ? 4.6 * L : 1.6 * L };
  // (never smaller than a few bonds by hand; one that Scale has made smaller already can go down to a quarter of that)
  const least = (v: number, now: number): number => (now > 0 && now < v ? Math.min(now, v / 4) : v);
  return { at: { x: b.x1 + g.l, y: b.y1 + g.t }, w: Math.max(least(4 * L, d.w), b.x2 - b.x1 - g.l - g.r), h: Math.max(least(3 * L, d.h), b.y2 - b.y1 - g.t - g.b) };
}

/** A drawn state bar or peak on an energy diagram, for direct-manipulation hit-testing and dragging. */
export interface EnergyHitPoint {
  path: number;
  col: number;
  x: number;
  y: number;
  g: number;
  label: string;
  isPeak: boolean;
}

/** A reaction-coordinate insertion slot between adjacent states or after the last column. */
export interface EnergyGapPoint {
  path: number;
  afterCol: number;
  x: number;
  y: number;
  suggestedG: number;
  suggestTs: boolean;
}

/** Horizontal drag handle geometry for the Largest Barrier (`barrier`) or Overall ΔG (`overall`) span on pathway 0. */
export interface EnergySpanHandle {
  kind: 'barrier' | 'overall';
  x: number;
  y1: number;
  y2: number;
  xFrac: number;
}

export interface EnergyPlotGeometry {
  cols: number[];
  bar: number;
  lo: number;
  hi: number;
  yOf: (g: number) => number;
  gAtY: (py: number, step?: number) => number;
  points: EnergyHitPoint[];
  gaps: EnergyGapPoint[];
  spans: EnergySpanHandle[];
}

const barrierSideCache = new Map<string, 1 | -1>();

function autoBarrierSide(d: EnergyData, rawTopX: number, bar: number, L: number): 1 | -1 {
  const key = previewBoxKey(d, L);
  const cached = barrierSideCache.get(key);
  if (cached !== undefined) return cached;
  let side: 1 | -1 = 1;
  try {
    const tmp = new Doc();
    tmp.style = { ...tmp.style, bondLength: L };
    const noExtra: EnergyData = { ...d, brackets: undefined, structures: false };
    tmp.edit('SpanSide', () => { drawEnergy(tmp, plainMeasure(tmp), noExtra, { x: 0, y: 0 }); });
    const leftX = rawTopX - (bar / 2 + 0.4 * L);
    const rightX = rawTopX + (bar / 2 + 0.4 * L);
    const doubles = [...tmp.arrows.values()].filter((r) => r.headStyle === 'full' && r.tailStyle === 'full');
    if (doubles.some((r) => Math.abs(r.tail.x - leftX) < 1e-3) && !doubles.some((r) => Math.abs(r.tail.x - rightX) < 1e-3)) {
      side = -1;
    }
  } catch {
    side = 1;
  }
  if (barrierSideCache.size >= 32) barrierSideCache.delete(barrierSideCache.keys().next().value!);
  barrierSideCache.set(key, side);
  return side;
}

/**
 * Pure geometry and inverse energy mapping for an energy diagram whose plot sits at `at` with bond length `L`.
 * Matches `drawEnergy`'s exact column positions, bar width and vertical scale, and supplies a smooth
 * vertical span when `hi === lo` so dragging from a flat profile works cleanly.
 */
export function energyPlotGeometry(d: EnergyData, at: Vec, L: number): EnergyPlotGeometry {
  const n = Math.max(1, ...d.paths.map((p) => p.points.length));
  const rawCols = columnXs(n, d.w, d.xs);
  const cols = rawCols.map((cx) => at.x + cx);
  const closest = rawCols.slice(1).reduce((mn, c, k) => {
    const apart = Math.abs(c - rawCols[k]);
    return apart > 1e-6 ? Math.min(mn, apart) : mn;
  }, d.w / n);
  const bar = Math.min(closest * 0.55, 4 * L);
  const all = d.paths.flatMap((p) => p.points.map((q) => q.g).filter((g): g is number => g !== null && isFinite(g)));
  const hi = all.length ? Math.max(...all) : 0;
  const lo = all.length ? Math.min(...all) : 0;
  const flatSpan = Math.max(20, Math.abs(hi) || 20);
  const effHi = hi === lo ? hi + flatSpan / 2 : hi;
  const effLo = hi === lo ? hi - flatSpan / 2 : lo;
  const yOf = (g: number): number => (hi === lo && g === hi ? at.y + d.h / 2 : at.y + ((effHi - g) / (effHi - effLo)) * d.h);
  const gAtY = (py: number, step = 0.5): number => {
    const raw = effHi - ((py - at.y) / Math.max(1e-6, d.h)) * (effHi - effLo);
    const snapped = step > 0 ? Math.round(raw / step) * step : raw;
    const rounded = Math.round(snapped * 1000) / 1000;
    return rounded === 0 ? 0 : rounded;
  };
  const points: EnergyHitPoint[] = [];
  const gaps: EnergyGapPoint[] = [];
  const spans: EnergySpanHandle[] = [];
  const span = Math.max(10, hi - lo || flatSpan);
  const roundHalf = (v: number) => Math.round(v * 2) / 2;

  d.paths.forEach((p, pi) => {
    const shown = p.points.map((q, k) => ({ q, k })).filter(({ q }) => q.g !== null && isFinite(q.g));
    const pathPts = shown.map(({ q, k }, i): EnergyHitPoint => {
      const interiorMax = i > 0 && i + 1 < shown.length && q.g! > shown[i - 1].q.g! && q.g! > shown[i + 1].q.g!;
      const isPeak = isTsLabel(q.label, q.rich) || interiorMax;
      return { path: pi, col: k, x: cols[k] ?? at.x + (k + 0.5) * (d.w / n), y: yOf(q.g!), g: q.g!, label: q.label, isPeak };
    });
    points.push(...pathPts);

    for (let i = 0; i + 1 < pathPts.length; i++) {
      const a = pathPts[i], b = pathPts[i + 1];
      const suggestTs = !a.isPeak && !b.isPeak;
      const bothPeaks = a.isPeak && b.isPeak;
      const suggestedG = suggestTs
        ? roundHalf(Math.max(a.g, b.g) + Math.max(6, span * 0.35))
        : bothPeaks
          ? roundHalf(Math.min(a.g, b.g) - Math.max(4, span * 0.25))
          : roundHalf((a.g + b.g) / 2);
      gaps.push({
        path: pi,
        afterCol: a.col,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        suggestedG,
        suggestTs,
      });
    }
    if (pathPts.length >= 1) {
      const last = pathPts[pathPts.length - 1];
      const suggestTs = !last.isPeak;
      const suggestedG = suggestTs
        ? roundHalf(last.g + Math.max(8, span * 0.35))
        : roundHalf(last.g - Math.max(6, span * 0.4));
      gaps.push({
        path: pi,
        afterCol: Math.max(n - 1, last.col),
        x: at.x + d.w + 0.35 * L,
        y: last.y,
        suggestedG,
        suggestTs,
      });
    }
  });

  const p0 = d.paths[0];
  if (p0 && all.length) {
    if (d.barrier) {
      const b = largestBarrier(p0);
      if (b) {
        const rawTop = rawCols[b.top] ?? (b.top + 0.5) * (d.w / n);
        const topX = at.x + rawTop;
        const hasCustom = d.barrierX !== undefined && isFinite(d.barrierX);
        const bx = hasCustom ? clampSpanFrac(d.barrierX!) : 0;
        const xx = hasCustom
          ? at.x + bx * d.w
          : topX + autoBarrierSide(d, rawTop, bar, L) * (bar / 2 + 0.4 * L);
        const rawFrac = hasCustom ? bx : Math.round(((xx - at.x) / Math.max(1, d.w)) * 1000) / 1000;
        spans.push({
          kind: 'barrier',
          x: xx,
          y1: yOf(b.low),
          y2: yOf(b.high),
          xFrac: rawFrac === 0 ? 0 : rawFrac,
        });
      }
    }
    if (d.overall) {
      const shown0 = p0.points.map((q, k) => ({ q, k })).filter(({ q }) => q.g !== null && isFinite(q.g));
      if (shown0.length >= 2) {
        const a = shown0[0], b = shown0[shown0.length - 1];
        if (Math.abs(b.q.g! - a.q.g!) >= 1e-9) {
          const lastX = cols[b.k] ?? at.x + (b.k + 0.5) * (d.w / n);
          const hasCustom = d.overallX !== undefined && isFinite(d.overallX);
          const ox = hasCustom ? clampSpanFrac(d.overallX!) : 0;
          const xx = hasCustom ? at.x + ox * d.w : lastX + bar / 2 + 0.6 * L;
          const rawFrac = hasCustom ? ox : Math.round(((xx - at.x) / Math.max(1, d.w)) * 1000) / 1000;
          spans.push({
            kind: 'overall',
            x: xx,
            y1: yOf(a.q.g!),
            y2: yOf(b.q.g!),
            xFrac: rawFrac === 0 ? 0 : rawFrac,
          });
        }
      }
    }
  }

  return { cols, bar, lo, hi, yOf, gAtY, points, gaps, spans };
}

/** Hit-test `p` against the drawn `barrier` and `overall` vertical span arrows on pathway 0. */
export function energySpanAt(d: EnergyData, at: Vec, L: number, p: Vec): ('barrier' | 'overall') | null {
  const { spans } = energyPlotGeometry(d, at, L);
  const hits = spans.filter((sp) =>
    Math.abs(p.x - sp.x) <= 0.65 * L
    && p.y >= Math.min(sp.y1, sp.y2) - 0.4 * L
    && p.y <= Math.max(sp.y1, sp.y2) + 0.4 * L,
  );
  if (!hits.length) return null;
  hits.sort((a, b) => Math.abs(p.x - a.x) - Math.abs(p.x - b.x));
  return hits[0].kind;
}

/** Convert a document X coordinate `px` into a horizontal plot fraction clamped to `[-0.15, 1.25]` and rounded to 3 decimals. */
export function xFracAtX(d: EnergyData, at: Vec, px: number): number {
  const raw = (px - at.x) / Math.max(1, d.w);
  const clamped = Math.max(-0.15, Math.min(1.25, raw));
  const rounded = Math.round(clamped * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Pure helper inserting a new species column after `afterCol` across all pathways, suggesting a `TS‡`
 * peak between two minima or an `Int`/`P` well after a peak, and remapping custom `xs` and `brackets`.
 */
export function insertEnergySpeciesAt(d: EnergyData, path: number, afterCol: number): EnergyData {
  if (!d.paths.length) return d;
  const pathIdx = Math.max(0, Math.min(path, d.paths.length - 1));
  const n = Math.max(0, ...d.paths.map((p) => p.points.length));
  const insertIdx = Math.max(0, Math.min(n, afterCol + 1));
  const atEnd = insertIdx >= n;

  const geom = energyPlotGeometry(d, { x: 0, y: 0 }, 14.4);
  const matchGap = geom.gaps.find((g) => g.path === pathIdx && (atEnd ? g.x > d.w : g.afterCol === afterCol && g.x <= d.w))
    ?? geom.gaps.find((g) => g.path === pathIdx && g.afterCol === afterCol);

  let suggestTs = false;
  let suggestedG = 0;
  if (matchGap) {
    suggestTs = matchGap.suggestTs;
    suggestedG = matchGap.suggestedG;
  } else {
    const pathPts = geom.points.filter((pt) => pt.path === pathIdx);
    const leftPt = [...pathPts].reverse().find((pt) => pt.col < insertIdx);
    const rightPt = pathPts.find((pt) => pt.col >= insertIdx);
    const span = Math.max(10, geom.hi - geom.lo || 20);
    const roundHalf = (v: number) => Math.round(v * 2) / 2;
    if (leftPt && rightPt) {
      suggestTs = !leftPt.isPeak && !rightPt.isPeak;
      suggestedG = suggestTs
        ? roundHalf(Math.max(leftPt.g, rightPt.g) + Math.max(6, span * 0.35))
        : leftPt.isPeak && rightPt.isPeak
          ? roundHalf(Math.min(leftPt.g, rightPt.g) - Math.max(4, span * 0.25))
          : roundHalf((leftPt.g + rightPt.g) / 2);
    } else if (leftPt) {
      suggestTs = !leftPt.isPeak;
      suggestedG = suggestTs ? roundHalf(leftPt.g + Math.max(8, span * 0.35)) : roundHalf(leftPt.g - Math.max(6, span * 0.4));
    } else if (rightPt) {
      suggestTs = !rightPt.isPeak;
      suggestedG = suggestTs ? roundHalf(rightPt.g + Math.max(8, span * 0.35)) : roundHalf(rightPt.g - Math.max(6, span * 0.4));
    }
  }

  const existing = new Set(d.paths[pathIdx].points.map((q) => q.label.trim()).filter(Boolean));
  let label: string;
  if (suggestTs) {
    label = nextTsName(existing);
  } else if (atEnd && !existing.has('P')) {
    label = 'P';
  } else if (!existing.has('Int') && ![...existing].some((s) => /^Int\d+$/.test(s))) {
    label = 'Int';
  } else {
    label = 'Int';
    for (let k = 1; k <= 99; k++) if (!existing.has(`Int${k}`)) { label = `Int${k}`; break; }
  }

  const paths = d.paths.map((p, j) => {
    const pts = Array.from({ length: n }, (_, k) => (p.points[k] ? { ...p.points[k] } : { label: '', g: null }));
    pts.splice(insertIdx, 0, j === pathIdx ? { label, g: suggestedG } : { label: '', g: null });
    return { ...p, points: pts };
  });

  let xs: (number | null)[] | undefined;
  if (d.xs?.some((v) => typeof v === 'number' && isFinite(v))) {
    const padded = Array.from({ length: n }, (_, k) => {
      const v = d.xs?.[k];
      return typeof v === 'number' && isFinite(v) ? v : null;
    });
    padded.splice(insertIdx, 0, null);
    xs = padded;
  }

  const brackets = d.brackets?.map((b) => ({
    ...b,
    from: b.from >= insertIdx ? b.from + 1 : b.from,
    to: b.to >= insertIdx ? b.to + 1 : b.to,
  }));

  const { xs: _oldXs, brackets: _oldBr, ...rest } = d;
  return {
    ...rest,
    paths,
    ...(xs ? { xs } : {}),
    ...(brackets ? { brackets } : {}),
  };
}

/**
 * Hit-test `p` against drawn level bars, prioritizing `preferPath` when two pathways share a spot,
 * then closest distance to the bar.
 */
export function energyLevelAt(d: EnergyData, at: Vec, L: number, p: Vec, preferPath?: number): EnergyHitPoint | null {
  const { bar, points } = energyPlotGeometry(d, at, L);
  const hx = bar / 2 + 0.55 * L, hy = 0.65 * L;
  const hits = points.filter((pt) => Math.abs(p.x - pt.x) <= hx && Math.abs(p.y - pt.y) <= hy);
  if (!hits.length) return null;
  const barDist = (pt: EnergyHitPoint) => Math.hypot(Math.max(0, Math.abs(p.x - pt.x) - bar / 2), p.y - pt.y);
  hits.sort((a, b) => {
    const da = barDist(a), db = barDist(b);
    if (Math.abs(da - db) <= 1e-6 && preferPath !== undefined && (a.path === preferPath) !== (b.path === preferPath)) {
      return a.path === preferPath ? -1 : 1;
    }
    if (Math.abs(da - db) > 1e-6) return da - db;
    return Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(p.x - b.x, p.y - b.y);
  });
  return hits[0];
}

/**
 * Immutably update `d.paths[path].points[col]` with energy `g`, omitting `eh` on that modified point
 * so manual dragging overrides an imported hartree energy just as typing over it does.
 */
export function withEnergyPoint(d: EnergyData, path: number, col: number, g: number): EnergyData {
  if (path < 0 || path >= d.paths.length || col < 0) return d;
  return {
    ...d,
    paths: d.paths.map((p, j) => {
      if (j !== path) return p;
      const points = [...p.points];
      while (points.length <= col) points.push({ label: '', g: null });
      const { eh: _eh, ...rest } = points[col];
      points[col] = { ...rest, g };
      return { ...p, points };
    }),
  };
}

/**
 * Reverse the reaction coordinate from left to right across all pathways, mirroring custom `xs`
 * relative spacing and remapping `brackets` so spans stay on the same species.
 */
export function mirrorEnergyData(d: EnergyData): EnergyData {
  const n = Math.max(0, ...d.paths.map((p) => p.points.length));
  if (n <= 1) return { ...d, paths: d.paths.map((p) => ({ ...p, points: p.points.map((q) => ({ ...q })) })) };
  const paths = d.paths.map((p) => {
    const padded = Array.from({ length: n }, (_, k) => (p.points[k] ? { ...p.points[k] } : { label: '', g: null }));
    return { ...p, points: padded.reverse() };
  });
  let xs: (number | null)[] | undefined;
  if (d.xs?.some((v) => typeof v === 'number' && isFinite(v))) {
    const padded = Array.from({ length: n }, (_, k) => {
      const v = d.xs?.[k];
      return typeof v === 'number' && isFinite(v) ? v : null;
    });
    const fin = padded.filter((v): v is number => v !== null);
    if (fin.length >= 2) {
      const lo = Math.min(...fin), hi = Math.max(...fin);
      xs = padded.reverse().map((v) => (v === null ? null : Math.round((hi + lo - v) * 1e6) / 1e6));
    } else {
      xs = padded.reverse();
    }
  }
  const brackets = d.brackets?.map((b) => ({
    ...b,
    from: n - 1 - b.from,
    to: n - 1 - b.to,
  }));
  const mirrorFrac = (v: number | undefined): number | undefined => {
    if (v === undefined || !isFinite(v)) return undefined;
    const r = Math.round((1 - v) * 1e6) / 1e6;
    return r === 0 ? 0 : r;
  };
  const barrierX = mirrorFrac(d.barrierX);
  const overallX = mirrorFrac(d.overallX);
  const { xs: _oldXs, brackets: _oldBr, barrierX: _oldBx, overallX: _oldOx, ...rest } = d;
  return {
    ...rest,
    paths,
    ...(xs ? { xs } : {}),
    ...(brackets ? { brackets } : {}),
    ...(barrierX !== undefined ? { barrierX } : {}),
    ...(overallX !== undefined ? { overallX } : {}),
  };
}

export interface EnergyPreviewTransform {
  box: Rect;
  scale: number;
  offsetX: number;
  offsetY: number;
  toCanvas: (p: Vec) => Vec;
  toDoc: (p: Vec) => Vec;
}

const previewBoxCache = new Map<string, Rect>();

/** A short number for what a species' structure looks like (its atoms, labels, text and places), so two of the same size are told apart. */
function structureMark(q: EnergyPoint): number {
  let h = 7;
  const say = (...xs: unknown[]) => { for (const c of JSON.stringify(xs)) h = (h * 31 + c.charCodeAt(0)) | 0; };
  for (const a of q.geom ?? []) say(a.el, a.x, a.y, a.z);
  if (q.view) say(q.view);
  if (q.flat) say(q.flat);
  if (q.drawn) { // (a stored drawing may hold only some of these lists)
    for (const a of q.drawn.atoms ?? []) say(a.x, a.y, a.z, a.label, a.s, a.charge);
    for (const c of q.drawn.captions ?? []) say(c.x, c.y, c.wrap, c.runs.map((r) => [r.text, r.size]));
    for (const r of q.drawn.arrows ?? []) say(r.tail, r.head, r.sweep);
    for (const s of q.drawn.shapes ?? []) say(s.x1, s.y1, s.x2, s.y2);
  }
  return h;
}

function previewBoxKey(d: EnergyData, L: number): string {
  const pts = d.paths.map((p) => `${p.name}|${p.color}|${p.dash ?? ''}:${p.points.map((q) => `${q.label}=${q.g ?? ''}:${structureMark(q)}`).join(',')}`).join(';');
  const br = (d.brackets ?? []).map((b) => `${b.path}:${b.from}-${b.to}`).join(',');
  const xs = (d.xs ?? []).join(',');
  const lk = d.look ? JSON.stringify(d.look) : '';
  return `${L}|${d.w}x${d.h}|${d.style}|${d.values}|${d.digits}|${d.axis}|${d.yLabel ?? ''}|${d.xLabel ?? ''}|${d.barrier}|${d.barrierX ?? ''}|${!!d.overall}|${d.overallX ?? ''}|${d.quantity}|${d.unit}|${d.theory ?? ''}|${String(d.structures ?? '')}|${d.look3d ?? ''}|${d.place ?? ''}|${!!d.distances}|${xs}|${br}|${lk}|${pts}`;
}

/**
 * Exact coordinate transform between a preview diagram drawn at `{ x: 0, y: 0 }` and a `<canvas>`
 * of CSS size `canvasW × canvasH` fitted with `pad = 8` (matching `paintEnergyPreview`).
 */
export function energyPreviewTransform(d: EnergyData, canvasW: number, canvasH: number, L = 14.4): EnergyPreviewTransform {
  const w = Math.max(40, canvasW || 360), h = Math.max(40, canvasH || 200);
  const key = previewBoxKey(d, L);
  let box: Rect | null = previewBoxCache.get(key) ?? null;
  if (!box && d.paths.some((p) => p.points.some((q) => q.g !== null && isFinite(q.g)))) {
    try {
      const tmp = new Doc();
      tmp.style = { ...tmp.style, bondLength: L };
      let id = 0;
      tmp.edit('Preview', () => { id = putEnergy(tmp, plainMeasure(tmp), d, { x: 0, y: 0 }); });
      const sh = tmp.shapes.get(id);
      if (sh) {
        box = shapeBox(sh);
        if (previewBoxCache.size >= 16) previewBoxCache.delete(previewBoxCache.keys().next().value!);
        previewBoxCache.set(key, box);
      }
    } catch {
      box = null;
    }
  }
  if (!box) {
    box = {
      x1: -(d.axis ? 2.6 * L : 0.6 * L),
      y1: -2.0 * L,
      x2: d.w + 0.8 * L,
      y2: d.h + (d.axis ? 3.2 * L : 1.6 * L),
    };
  }
  const bw = Math.max(1, box.x2 - box.x1), bh = Math.max(1, box.y2 - box.y1), pad = 8;
  const scale = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
  const offsetX = w / 2 - (box.x1 + bw / 2) * scale;
  const offsetY = h / 2 - (box.y1 + bh / 2) * scale;
  return {
    box,
    scale,
    offsetX,
    offsetY,
    toCanvas: (p: Vec) => ({ x: offsetX + p.x * scale, y: offsetY + p.y * scale }),
    toDoc: (p: Vec) => ({ x: (p.x - offsetX) / scale, y: (p.y - offsetY) / scale }),
  };
}

/**
 * A shape an energy diagram draws itself (drawn again with it), rather than one put on it by hand:
 * its lines, and the balls and sticks of structures read from files (not what was drawn on it with a pen).
 */
export const energyDrawn = (sh: Shape): boolean => sh.kind === 'line' || (sh.kind === 'oval' && sh.fill === 'shaded' && !sh.orb) || (sh.kind === 'geo' && isInkId(sh.geo) && !isPenInk(sh));

/** A shape's look, leaving out where it is, what it is stuck to and its numbers (a copy's are its own). */
const lookOf = (sh: Shape): string => {
  const o = structuredClone(sh) as unknown as Record<string, unknown>;
  for (const k of ['id', 'x1', 'y1', 'x2', 'y2', 'poly', 'pin', 'grp', 'bracketPair', 'hidden', 'locked']) delete o[k];
  if (o.orb && typeof o.orb === 'object') delete (o.orb as Record<string, unknown>).id;
  const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([a, b]) => [a, sorted(b)])) : v);
  return JSON.stringify(sorted(o));
};

/**
 * Draw a diagram in a frame of its own, with the plot's top left at `at`, or draw the diagram
 * in frame `id` again with new numbers (what it drew before goes; structures and pictures put
 * on it stay). Returns the frame's id. Call inside an edit.
 */
export function putEnergy(doc: Doc, m: Measure, d: EnergyData, at: Vec, id?: number, drawnFrom?: Vec): number {
  const old = id !== undefined ? doc.shapes.get(id) : undefined;
  // (a frame changed in another program is redrawn too, in this edit's undo step; review F1d-R01)
  frameRedrawn(doc, old);
  const was = readLabels(doc, old);
  const kept: Pick<Frame, 'atoms' | 'shapes'> = { atoms: [], shapes: [] };
  /** The brackets left on the diagram by themselves, and the room of each pair (with the structures, by pathway and column, that need not keep clear of it). */
  const staying = new Set<number>(), avoid: Avoid[] = [];
  /** The groups each species' structure was in on the diagram, by the species' point drawn now. */
  let grouped: ((q: EnergyPoint) => AsGrouped | undefined) | undefined;
  /** The groups its own labels and lines were in. */
  let ownGroups: OwnGroups | undefined;
  if (old?.frame) {
    const f = old.frame;
    // (its lines as drawn, to find the plot of a diagram whose file kept no margins; below)
    const lines = old.energy && !old.energy.margins ? f.shapes.flatMap((s) => { const sh = doc.shapes.get(s); return sh?.kind === 'line' ? [sh] : []; }) : [];
    // (its texts as they were, those of the species' structures among them; below)
    const texts = f.captions.flatMap((c) => doc.captions.get(c) ?? []);
    ownGroups = groupsOfOwn(doc, f, old.energy);
    for (const c of f.captions) doc.removeCaption(c);
    for (const r of f.arrows) doc.removeArrow(r);
    for (const s of f.shapes) {
      const sh = doc.shapes.get(s);
      // lines, and the balls and sticks of structures read from files, are drawn again
      if (sh && energyDrawn(sh)) doc.removeShape(s); else if (sh) kept.shapes.push(s);
    }
    // structures drawn for species are drawn again; ones put on the diagram by hand stay
    // (a structure of several separate molecules is found as all of them, each where it sits
    // from the others, so a lone ion put on by hand isn't taken for one of them; review F062)
    const frags: { atoms: number[]; bonds: Bond[]; first: number; sig: string; spec: string; corner: Vec }[] = [];
    const seen = new Set<number>();
    for (const a of f.atoms) {
      if (!doc.atoms.has(a) || seen.has(a)) continue;
      const atoms = [...doc.fragmentOf(a)];
      for (const x of atoms) seen.add(x);
      const placed = atoms.map((x) => doc.atoms.get(x)!);
      // (its bonds, from each atom's own: not a search of every bond in the drawing for each structure)
      const bonds = [...new Set(atoms.flatMap((x) => [...(doc.adj.get(x) ?? [])]))].flatMap((b) => doc.bonds.get(b) ?? []);
      frags.push({ atoms, bonds, first: a, sig: drawnSig(placed), spec: speciesSig({ atoms: placed, bonds }, false), corner: cornerOf(placed) });
    }
    const drawnFor = new Set<number>();
    // Each species drawn on the diagram took one structure: the old diagram's species (the new
    // settings' for a diagram that kept none), each matched to one structure only, the one nearest where
    // it was drawn (below), so a copy of a species put on the diagram by hand stays (coordinators #796, from #339).
    // Only the species drawEnergy drew: one with an energy, and once for a species pathways share
    // (the same column, energy and name), so a second pathway's point doesn't take the copy.
    const before = old.energy ?? d;
    const first = speciesTracker(before.paths);
    // (where drawEnergy puts a structure: its box centered on its column, over or under its level, moved
    // on up to 10 bond lengths to be clear of the text; a copy put anywhere else is by hand, and stays)
    const L = doc.style.bondLength, mg = before.margins;
    // (`drawnFrom`: where the plot's top left was when its structures were drawn, for a frame resized
    // since: its box now is not where they sit)
    const geo = mg ? energyPlotGeometry(before, drawnFrom ?? { x: old.x1 + mg.l, y: old.y1 + mg.t }, L) : null;
    // (where the last drawing put each species' structure, drawn again from its settings on a page of its own: a
    // structure moved on past the text is not at the level's gap; review of #1405)
    let spots: Map<EnergyPoint, Vec> | null | undefined;
    const spotOf = (q: EnergyPoint): Vec | undefined => {
      if (spots === undefined) {
        spots = null;
        if (geo || lines.length) try {
          const tmp = new Doc();
          tmp.style = { ...doc.style };
          tmp.textStyles = doc.textStyles;
          let again: EnergyParts | undefined;
          tmp.edit('Where', () => { again = drawEnergy(tmp, m, before, geo ? drawnFrom ?? { x: old.x1 + mg!.l, y: old.y1 + mg!.t } : plotFromBox(shapeBox(old), before, L).at); });
          spots = again!.placed ?? null;
          // (no margins kept, a file from before they were: the plot is where its lines are, all moved alike from those drawn here)
          if (!geo && spots) {
            const by = shiftBetween(again!.shapes.flatMap((s) => { const sh = tmp.shapes.get(s)!; return sh.kind === 'line' ? [sh] : []; }), lines);
            spots = by && new Map([...spots].map(([q, p]) => [q, { x: p.x + by.x, y: p.y + by.y }]));
          }
        } catch { spots = null; }
      }
      return spots?.get(q);
    };
    // (`bb`: the stored structure's box, when the caller has it: not worked out again for each place tried)
    const nearSpot = (q: EnergyPoint, k: number, boxX1: number, boxTop: number, bb = contentsBox(q.drawn!, L)): boolean => {
      if (!geo) return true;
      const bw = bb.x2 - bb.x1, bh = bb.y2 - bb.y1, yy = geo.yOf(q.g!), gap = 0.25 * L;
      if (Math.abs(boxX1 - ((geo.cols[k] ?? boxX1 + bw / 2) - bw / 2)) >= 0.3 * L) return false;
      if (boxTop > yy - gap - bh - 10.3 * L && boxTop < yy + gap + 10.3 * L) return true;
      // (one of many at a level, moved on farther than that)
      const sp = spotOf(q);
      return !!sp && Math.abs(boxTop - sp.y - bb.y1) < 2 * L;
    };
    // (how far a structure's box is from where drawEnergy put species `q`'s: across from its column, and up or
    // down from the gap over or under its level; with no plot geometry, nothing is nearer than another)
    const away = (q: EnergyPoint, k: number, boxX1: number, boxTop: number, bb = contentsBox(q.drawn!, L)): number => {
      if (!geo) return 0;
      const bw = bb.x2 - bb.x1, bh = bb.y2 - bb.y1, yy = geo.yOf(q.g!), gap = 0.25 * L;
      const across = Math.abs(boxX1 + bw / 2 - (geo.cols[k] ?? boxX1 + bw / 2));
      return across + Math.min(Math.abs(boxTop + bh - (yy - gap)), Math.abs(boxTop - (yy + gap)));
    };
    const drew = before.paths.flatMap((p, pi) => p.points.flatMap((q, k) => {
      if (q.g === null || !isFinite(q.g)) return [];
      const drawn = !!q.drawn?.atoms.length;
      if ((!drawn && (!before.structures || !q.geom?.length)) || !first(k, q)) return [];
      return drawn ? [{ q, k, pi }] : [];
    }));
    // Each species takes the structure nearest the place it was drawn, found by its atoms where they sit
    // (`sig`); one whose bonds are also the stored ones (`spec`) is as drawn, any other had its bonds changed
    // by hand on the diagram and is taken as the species' own, so that is what is drawn again (one copy, not
    // the stored one on top). By place, not the first one found: two species with one structure each keep
    // their own, edited or not, and a copy put on by hand elsewhere stays (coordinators #796).
    type Pick1 = { q: EnergyPoint; k: number; pi: number; found: typeof frags; parts: Contents['atoms'][]; d: Vec; edited: boolean; far: number; order: number;
      /** Found by most of its atoms rather than all (an atom changed, moved, added or deleted by hand): each atom on the diagram to its stored one, or to none for one added. */
      byAtoms?: Map<number, number | null> };
    // (first by the atoms the last drawing made for it, where the diagram kept them: whatever was done to its structure
    // by hand since, turned, moved, cleaned up or an element changed, those atoms are the species')
    const options: Pick1[] = [], matched: Pick1[] = [];
    // (a diagram drawn by an earlier version, which took species that differ only in their stereochemistry for one, has no list for the others)
    let made = f.speciesAtoms;
    if (made && made.length !== drew.length) {
      const one = speciesTracker(before.paths, (c) => speciesSig({ ...c, atoms: c.atoms.map(({ hDot: _h, enhStereo: _e, ...a }) => a) }));
      const merged = drew.map(({ q, k }) => one(k, q)), had = made;
      let n = 0;
      made = merged.filter(Boolean).length === had.length ? merged.map((yes) => (yes ? had[n++] : [])) : undefined;
    }
    if (old.energy && made) {
      const plot = geo ? { ...(drawnFrom ?? { x: old.x1 + mg!.l, y: old.y1 + mg!.t }), w: before.w, h: before.h } : { x: old.x1, y: old.y1, w: old.x2 - old.x1, h: old.y2 - old.y1 };
      const inside = (p: Vec, r: Rect, by: number) => p.x > r.x1 - 5 * L && p.x < r.x2 + 5 * L && p.y > r.y1 - by && p.y < r.y2 + by;
      // (at the plot, or where a structure of a crowded level was moved on to)
      const atPlot = (p: Vec, q: EnergyPoint): boolean => {
        if (inside(p, { x1: plot.x, y1: plot.y, x2: plot.x + plot.w, y2: plot.y + plot.h }, 10 * L)) return true;
        const sp = spotOf(q);
        if (!sp) return false;
        const bb = contentsBox(q.drawn!, L);
        return inside(p, { x1: sp.x + bb.x1, y1: sp.y + bb.y1, x2: sp.x + bb.x2, y2: sp.y + bb.y2 }, 5 * L);
      };
      const fragOf = new Map(frags.flatMap((g) => g.atoms.map((x) => [x, g] as const)));
      const held = drew.map(({ q }, i) => heldAtoms(q.drawn!, made![i], fragOf));
      // (a structure two species were joined into by hand goes to the one with more atoms in it)
      const most = new Map<(typeof frags)[number], { i: number; n: number }>();
      held.forEach((h, i) => {
        const count = new Map<(typeof frags)[number], number>();
        for (const x of h.keys()) { const g = fragOf.get(x)!; count.set(g, (count.get(g) ?? 0) + 1); }
        // (one at least half of atoms the drawing didn't make is the species' only while it has most of what is left
        // of the species and is still at the plot, where you may have added to it, turned or moved it: a species' atom
        // put on your own molecule elsewhere doesn't make that molecule the species)
        // (or while it holds a whole separate molecule of the species, one water of two molecules: atoms added to it
        // don't take it off the species, as an atom torn off one of its molecules is)
        const pieceOf = new Map(drawnPieces(drew[i].q.drawn!).flatMap((ps, k) => ps.map((a) => [a.id, k] as const)));
        // (an atom a label was drawn out as is of no stored molecule, so it says nothing of which are whole)
        const pieceAt = (id: number | null | undefined) => (id == null ? undefined : pieceOf.get(id)), noneStored = [...h.values()].every((id) => pieceAt(id) === undefined);
        const whole = (g: (typeof frags)[number]) => {
          const inG = new Set(g.atoms.flatMap((x) => pieceAt(h.get(x)) ?? []));
          // (or two or more atoms its labels were drawn out as, with all the stored ones deleted, that are half of it: fewer may be on a molecule of yours)
          return (inG.size > 0 || (noneStored && count.get(g)! > 1 && 2 * count.get(g)! >= g.atoms.length)) && [...h].every(([x, id]) => { const p = pieceAt(id); return p === undefined || fragOf.get(x) === g || !inG.has(p); });
        };
        for (const [g, n] of [...count]) if (2 * n <= g.atoms.length && ((2 * n <= h.size && !whole(g)) || !g.atoms.some((x) => h.has(x) && atPlot(doc.atoms.get(x)!, drew[i].q)))) count.delete(g);
        for (const [g, n] of count) if (n > (most.get(g)?.n ?? 0)) most.set(g, { i, n });
      });
      drew.forEach(({ q, k, pi }, i) => {
        const found = [...new Set([...held[i].keys()].map((x) => fragOf.get(x)!))].filter((g) => most.get(g)?.i === i);
        if (!found.length) return;
        for (const g of found) drawnFor.add(g.first);
        const hit = asHeld(doc, q.drawn!, found, held[i]);
        matched.push({ q, k, pi, found: hit.found, parts: hit.parts, d: hit.off, edited: hit.edited, far: 0, order: 0, ...(hit.map ? { byAtoms: hit.map } : {}) });
      });
    }
    for (const { q, k, pi } of drew) {
      if (matched.some((x) => x.q === q)) continue;
      const parts = drawnPieces(q.drawn!);
      const pieces = parts.map((ps) => {
        const own = new Set(ps.map((a) => a.id));
        return { sig: drawnSig(ps), spec: speciesSig({ atoms: ps, bonds: q.drawn!.bonds.filter((bd) => own.has(bd.a1) && own.has(bd.a2)) }, false), corner: cornerOf(ps) };
      });
      const bb = contentsBox(q.drawn!, L);
      const [lead, ...rest] = pieces;
      frags.forEach((f0, order) => {
        if (f0.sig !== lead.sig || drawnFor.has(f0.first)) return;
        const dx = f0.corner.x - lead.corner.x, dy = f0.corner.y - lead.corner.y;
        if (!nearSpot(q, k, dx + bb.x1, dy + bb.y1)) return;
        const found = [f0];
        for (const pc of rest) {
          const hit = frags.find((g) => !found.includes(g) && !drawnFor.has(g.first) && g.sig === pc.sig
            && Math.abs(g.corner.x - pc.corner.x - dx) < 0.15 && Math.abs(g.corner.y - pc.corner.y - dy) < 0.15);
          if (!hit) return;
          found.push(hit);
        }
        const edited = found.some((g, i) => g.spec !== pieces[i].spec);
        options.push({ q, k, pi, found, parts, d: { x: dx, y: dy }, edited, far: away(q, k, dx + bb.x1, dy + bb.y1), order });
      });
    }
    // (nearest first. Those at a species' place, within half a bond length of the nearest it has, all count as there:
    // among them one as drawn before an edited one, then the first in the frame, which was drawn with the diagram; so a
    // copy laid over the drawn structure by hand stays, whatever its bonds)
    const nearest = new Map<EnergyPoint, number>();
    for (const o of options) nearest.set(o.q, Math.min(nearest.get(o.q) ?? Infinity, o.far));
    const at = (o: Pick1) => o.far <= nearest.get(o.q)! + 0.5 * L;
    const rank = (o: Pick1) => (at(o) ? nearest.get(o.q)! : o.far);
    options.sort((a, b) => rank(a) - rank(b) || Number(!at(a)) - Number(!at(b)) || Number(a.edited) - Number(b.edited) || a.order - b.order);
    for (const o of options) {
      if (matched.some((x) => x.q === o.q) || o.found.some((g) => drawnFor.has(g.first))) continue;
      for (const g of o.found) drawnFor.add(g.first);
      matched.push(o);
    }
    // A species none of whose structures was found as drawn, with a structure at its place most of whose atoms
    // are its stored ones where they were drawn: that is its structure with atoms changed by hand (an element
    // changed, an atom moved, added or deleted, a bond deleted that split it), taken as the species' own, so it is
    // drawn once as edited, not left beside the stored one drawn again (coordinators #1405)
    // (each species' best, then the species with the most atoms in place first, nearest first: a structure goes to one species only)
    // (a label drawn out, its atom in the label's place deleted since: no stored atom is left to tell the shift by)
    for (const o of matched) if (o.byAtoms && ![...o.byAtoms.values()].some((id) => id !== null)) o.d = spotOf(o.q) ?? o.d;
    // (how far a shift puts the structure from where it was drawn)
    const fromSpot = (q: EnergyPoint, k: number, off: Vec, bb: Rect): number => {
      const sp = spotOf(q);
      return sp ? Math.hypot(off.x - sp.x, off.y - sp.y) : away(q, k, off.x + bb.x1, off.y + bb.y1, bb);
    };
    const looseFor = (q: EnergyPoint, k: number) => byMostAtoms(doc, q.drawn!, frags.filter((g) => !drawnFor.has(g.first)), contentsBox(q.drawn!, L), L,
      (off, bb) => nearSpot(q, k, off.x + bb.x1, off.y + bb.y1, bb), (off, bb) => fromSpot(q, k, off, bb), spotOf(q));
    const loose = drew.filter(({ q }) => !matched.some((x) => x.q === q) && (geo || spotOf(q))).map((o) => ({ ...o, hit: looseFor(o.q, o.k) }));
    loose.sort((a, b) => (b.hit?.n ?? 0) - (a.hit?.n ?? 0) || (a.hit?.far ?? 0) - (b.hit?.far ?? 0));
    for (const { q, k, pi, hit } of loose) {
      // (a structure another species took is that species': this one looks again among those left)
      const got = !hit ? null : !hit.found.some((g) => drawnFor.has(g.first)) ? hit : looseFor(q, k);
      if (!got) continue;
      for (const g of got.found) drawnFor.add(g.first);
      matched.push({ q, k, pi, found: got.found, parts: [], d: got.off, edited: true, far: 0, order: 0, byAtoms: got.map });
    }
    // The stored structure of each species found brought up to date with the diagram: bonds changed by hand,
    // each atom's charge, radical and isotope and whether its charge shows on its label (a circled charge or an
    // electron dot put on by hand changes its atom), and the signs stuck to its atoms, where they now are (one put
    // on by hand added, one moved kept where it was moved, one deleted gone), so the redraw keeps them.
    const fresh = new Map<EnergyPoint, Contents>();
    const asGrouped = new Map<EnergyPoint, AsGrouped>();
    // (a species whose structure the last drawing made, with every atom of it deleted by hand and none found: it goes from
    // the settings too, not to come back with the next change. Where File Geometries are drawn, the file's own shows, as after Remove in the window)
    // (each with its texts left where they were, a compound number: they stay as texts of the drawing)
    const deleted = new Map<Contents, Caption[]>();
    // the texts the species still on the diagram have of their own, which a deleted one's text may not take
    const claimed = new Set<Caption>();
    if (old.energy && made) {
      for (const { q } of matched) {
        const sp = q.drawn?.captions.length ? spotOf(q) : undefined;
        if (sp) for (const t of q.drawn!.captions) { const x = liveText(texts, t, sp); if (x) claimed.add(x); }
      }
    }
    if (old.energy && made) drew.forEach(({ q }, i) => {
      const own = made[i];
      if (Array.isArray(own) && own.length >= q.drawn!.atoms.length && !own.some((x) => doc.atoms.has(x)) && !matched.some((x) => x.q === q)) {
        const none: Contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }, sp = q.drawn!.captions.length ? spotOf(q) : undefined;
        fresh.set(q, none);
        deleted.set(none, sp ? q.drawn!.captions.flatMap((t) => liveText(texts, t, sp, claimed) ?? []) : []);
      }
    });
    // (any sign stuck to its atoms: one put on by hand may not be one of the frame's)
    const pinned = [...doc.shapes.values()].filter((sh) => sh.pin && !energyDrawn(sh));
    const absorbed: number[] = [];
    const bracketsOf = repeatBracketsOf(doc);
    const brackets = new Set<number>();
    const near = (p: number, q: number) => Math.abs(p - q) < 0.01;
    // (each species' own brackets still where the drawing put them are its own, whatever other atoms they are round: in a
    // diagram where one structure lies over another, a pair can hold atoms of both, or only the other's)
    const bracketFor = new Map<number, EnergyPoint>(), drawnBrackets = [...doc.shapes.values()].filter((s) => s.kind === 'bracket');
    // (and those that are no longer round any of it, their atoms deleted or moved out, or without their other half: they
    // stay on the drawing, and are no other structure's)
    const leftover = new Set<number>();
    if (drawnBrackets.length) {
      const free = (s: Shape) => !bracketFor.has(s.id) && !leftover.has(s.id);
      const liveAtoms = matched.map(({ found, byAtoms }) => byAtoms ? [...byAtoms.keys()] : found.flatMap((g) => g.atoms));
      // (each stored pair's brackets still at their places)
      const atPlace = new Map<number, EnergyPoint>(), part: { q: EnergyPoint; i: number; took: Shape[] }[] = [];
      const pairs = matched.flatMap(({ q, d: off }, i) => repeatPairsIn(q.drawn!).map(({ shapes, poly }) => ({ q, i, off, poly, stored: q.drawn!.shapes.filter((o) => shapes.includes(o.id)) })));
      const sameAs = (s: Shape, o: Shape, off: Vec, by: Vec) => near(s.x1 - off.x - by.x, o.x1) && near(s.y1 - off.y - by.y, o.y1) && near(s.x2 - off.x - by.x, o.x2) && near(s.y2 - off.y - by.y, o.y2);
      const NOWHERE = { x: 0, y: 0 };
      const took = new Map<(typeof pairs)[number], { got: Shape[]; by: Vec }>();
      // (each stored pair's brackets still at their places)
      const claimedBy = new Map<number, (typeof pairs)[number]>();
      for (const p of pairs) {
        const got: Shape[] = [];
        for (const o of p.stored) {
          const sh = drawnBrackets.find((s) => !atPlace.has(s.id) && sameAs(s, o, p.off, NOWHERE));
          if (sh) { got.push(sh); atPlace.set(sh.id, p.q); claimedBy.set(sh.id, p); }
        }
        took.set(p, { got, by: NOWHERE });
      }
      // (then a pair nudged by hand, or left behind by an atom moved inside it: a drawn pair that is
      //  still free, within half a bond length of where this species' is and moved as one, is its own.
      //  The pairs still where the drawing put them are taken first, so none of those is taken for
      //  another species', and the nearest of what is left is taken first, whichever species wants it)
      const NUDGE = 0.5 * L;
      const wants = pairs.filter((p) => took.get(p)!.got.length !== p.stored.length);
      const mine = new Map(wants.map((p) => [p, new Set(took.get(p)!.got.map((s) => s.id))]));
      const ways = wants.flatMap((p) => {
        const free = drawnBrackets.filter((s) => !claimedBy.has(s.id) || mine.get(p)!.has(s.id)), first = p.stored[0];
        return free.map((s) => ({ x: s.x1 - first.x1 - p.off.x, y: s.y1 - first.y1 - p.off.y })).flatMap((by) => {
          const far = Math.hypot(by.x, by.y);
          if (far > NUDGE) return [];
          const got = p.stored.map((o) => free.find((s) => sameAs(s, o, p.off, by)));
          return got.every((s): s is Shape => !!s) && new Set(got.map((s) => s!.id)).size === got.length ? [{ p, by, got: got as Shape[], far }] : [];
        });
      }).sort((a, b) => a.far - b.far);
      const settled = new Set<(typeof pairs)[number]>();
      for (const { p, by, got } of ways) {
        if (settled.has(p) || got.some((s) => claimedBy.has(s.id) && claimedBy.get(s.id) !== p)) continue;
        for (const sh of got) { atPlace.set(sh.id, p.q); claimedBy.set(sh.id, p); }
        took.set(p, { got, by });
        settled.add(p);
      }
      for (const p of pairs) {
        const { got, by } = took.get(p)!;
        const whole = got.length === p.stored.length && liveAtoms[p.i].some((x) => { const a = doc.atoms.get(x)!; return inPolygon({ x: a.x - p.off.x - by.x, y: a.y - p.off.y - by.y }, p.poly); });
        if (whole) for (const sh of got) bracketFor.set(sh.id, p.q); else if (got.length) part.push({ q: p.q, i: p.i, took: got });
      }
      const live = heldGroups(doc);
      for (const { q, i, took } of part) {
        // (one of the two moved or resized by hand: the pair they make now, round some of the structure, is still its own)
        const own = new Set(liveAtoms[i]);
        const now = live.find((g) => g.shapes.some((s) => took.some((t) => t.id === s)) && g.inner.some((x) => own.has(x))
          && g.shapes.every((s) => (bracketFor.get(s) ?? atPlace.get(s) ?? q) === q));
        for (const s of now?.shapes ?? []) bracketFor.set(s, q);
        for (const sh of took) if (free(sh)) leftover.add(sh.id);
      }
      // (a structure with all its atoms deleted is drawn again from the stored one, with its brackets: those it had go)
      const round = new Set(live.flatMap((g) => g.shapes));
      for (const { q, k } of drew) {
        if (matched.some((x) => x.q === q)) continue;
        const c = q.drawn!, ids = repeatBracketsIn(c), own = c.shapes.filter((o) => ids.has(o.id));
        if (!own.length) continue;
        const bb = contentsBox(c, L), empty = drawnBrackets.filter((s) => free(s) && !round.has(s.id) && !brackets.has(s.id));
        let best: { set: Shape[]; far: number } | undefined;
        for (const s of empty) {
          const dx = s.x1 - own[0].x1, dy = s.y1 - own[0].y1;
          if (!nearSpot(q, k, dx + bb.x1, dy + bb.y1, bb)) continue;
          const set = own.map((o) => empty.find((t) => t.repeat === o.repeat && near(t.x1 - dx, o.x1) && near(t.y1 - dy, o.y1) && near(t.x2 - dx, o.x2) && near(t.y2 - dy, o.y2)));
          const far = away(q, k, dx + bb.x1, dy + bb.y1, bb);
          if (set.every((t): t is Shape => !!t) && (!best || far < best.far)) best = { set, far };
        }
        for (const s of best?.set ?? []) brackets.add(s.id);
      }
    }
    for (const { q, found, parts, d: off, edited, byAtoms } of matched) {
      const c = q.drawn!;
      // (each atom on the diagram to the stored one it is a copy of, by where it sits in its piece)
      const toDrawn = new Map<number, number>();
      // (one found by most of its atoms: as matched there, an atom added by hand taking a new number)
      let nextAtom = 1 + maxOf([0, ...c.atoms.map((a) => a.id)]);
      if (byAtoms) for (const [x, id] of byAtoms) toDrawn.set(x, id ?? nextAtom++);
      if (!byAtoms) found.forEach((g, i) => {
        for (const [x, id] of pairBySpot(doc, g.atoms, g.corner, parts[i], c.bonds)) toDrawn.set(x, id);
      });
      const fromDrawn = new Map([...toDrawn].map(([x, id]) => [id, x] as const));
      const seenAs: AsGrouped = { atoms: new Map([...toDrawn].flatMap(([x, id]) => { const a = doc.atoms.get(x); return a ? [[id, { ...inGroup(a), enh: a.enhStereo }] as const] : []; })), shapes: new Map(), captions: new Map() };
      asGrouped.set(q, seenAs);
      let changed = false;
      // (an edited atom's canvas group number to the stored one, as for the signs below)
      const atomGrp = new Map<number, number>();
      const atoms = byAtoms ? atomsAsEdited(doc, c, toDrawn, off, atomGrp) : c.atoms.map((a) => {
        const live = fromDrawn.has(a.id) ? doc.atoms.get(fromDrawn.get(a.id)!) : undefined;
        if (!live) return a;
        // (everything about it as it now is: its label, charge, H mark, color, highlight and the rest)
        const kept = asLive(a, live, ATOM_OWN);
        if (kept !== a) changed = true;
        return kept;
      });
      let bonds = c.bonds;
      if (edited) {
        let next = Math.max(0, ...c.bonds.map((b) => b.id)) + 1;
        const hadAt = new Map<string, Bond>();
        for (const b of c.bonds) for (const key of [`${b.a1},${b.a2}`, `${b.a2},${b.a1}`]) if (!hadAt.has(key)) hadAt.set(key, b);
        bonds = found.flatMap((g) => g.bonds).filter((bd) => toDrawn.has(bd.a1) && toDrawn.has(bd.a2)).map((bd) => {
          const a1 = toDrawn.get(bd.a1)!, a2 = toDrawn.get(bd.a2)!;
          const had = hadAt.get(`${a1},${a2}`);
          const { id: _id, a1: _a1, a2: _a2, ...rest } = structuredClone(bd);
          return { ...rest, id: had?.id ?? next++, a1, a2 };
        });
        changed = true;
      } else {
        // (the same bonds, their color, thickness, second line, highlight or labels changed by hand)
        const liveAt = new Map<string, Bond>();
        for (const bd of found.flatMap((g) => g.bonds)) {
          const u = toDrawn.get(bd.a1), v = toDrawn.get(bd.a2);
          if (u === undefined || v === undefined) continue;
          liveAt.set(`${u},${v}`, bd);
          // (found from its other end too, where its second line is on the other hand)
          liveAt.set(`${v},${u}`, { ...bd, dpos: bd.dpos === 'left' ? 'right' : bd.dpos === 'right' ? 'left' : bd.dpos, beginAttach: bd.endAttach, endAttach: bd.beginAttach });
        }
        bonds = c.bonds.map((b) => { const live = liveAt.get(`${b.a1},${b.a2}`); return live ? asLive(b, live, BOND_OWN) : b; });
        if (bonds.some((b, i) => b !== c.bonds[i])) changed = true; else bonds = c.bonds;
      }
      // (what placing renumbered goes back to the stored structure's own numbers)
      const mine = ownNumbers(doc, c, atoms, bonds, toDrawn);
      if (mine.changed) changed = true;
      atoms.splice(0, atoms.length, ...mine.atoms);
      bonds = mine.bonds;
      // (the stored signs: each matched to its copy on the diagram and moved to where that is now; one whose atoms
      // were found but whose copy is gone was deleted by hand)
      const placedAt = new Set(toDrawn.values());
      const own = c.shapes.filter((sh) => sh.pin && !energyDrawn(sh));
      const left = [...own];
      const signs: Shape[] = [];
      let nextShape = Math.max(0, ...c.shapes.map((sh) => sh.id)) + 1;
      const mv = (p: Vec): Vec => ({ x: p.x - off.x, y: p.y - off.y });
      // (the numbers of orbitals, groups and bracket pairs in the stored structure are its own: a shape the canvas
      // renumbered takes the number of the stored one it replaces, or a new one beside them, so recoloring or moving
      // one lobe neither merges two orbitals nor splits one)
      let nextGrp = 1 + maxOf([0, ...c.shapes.map((sh) => sh.grp ?? 0), ...c.captions.map((t) => t.grp ?? 0), ...atoms.map((a) => a.grp ?? 0)]), nextOrb = 1 + maxOf([0, ...c.shapes.map((sh) => sh.orb?.id ?? 0)]), nextPair = 1 + maxOf([0, ...c.shapes.map((sh) => sh.bracketPair ?? 0)]);
      const grpMap = new Map<number, number>(atomGrp), orbMap = new Map<number, number>(), pairMap = new Map<number, number>();
      const taken = new Set<number>(atomGrp.values()), takenOrb = new Set<number>(), takenPair = new Set<number>();
      // (a canvas number is mapped first to the stored number of a shape it matches, whichever shape comes first: a
      // shape with nothing stored yet takes the same number as its orbital's other lobes)
      const keep = (map: Map<number, number>, used: Set<number>, canvas: number | undefined, kept: number | undefined): void => {
        if (canvas !== undefined && kept !== undefined && !map.has(canvas) && !used.has(kept)) { map.set(canvas, kept); used.add(kept); }
      };
      const local = (map: Map<number, number>, canvas: number | undefined, fresh: () => number): number | undefined => {
        if (canvas === undefined) return undefined;
        let n = map.get(canvas);
        if (n === undefined) map.set(canvas, (n = fresh()));
        return n;
      };
      const matched: { sh: Shape; refs: (number | undefined)[]; mine: Shape | undefined }[] = [];
      for (const sh of pinned) {
        const pin = sh.pin!;
        const ref = pin.ref.slice(0, pin.on === 'atom' ? 1 : 2);
        if (!ref.length || !ref.every((x) => toDrawn.has(x))) continue;
        const refs = pin.ref.map((x) => toDrawn.get(x));
        if (refs.some((x) => x === undefined)) continue;
        const alike = (o: Shape) => o.kind === sh.kind && o.symbol === sh.symbol && o.orb?.kind === sh.orb?.kind && o.orb?.part === sh.orb?.part && o.pin!.on === pin.on && o.pin!.ref[0] === refs[0];
        // (of the stored shapes it could be, the one whose orbital number its canvas number already maps to)
        let i = left.findIndex((o) => alike(o) && sh.orb?.id !== undefined && o.orb?.id !== undefined && o.orb.id === orbMap.get(sh.orb.id));
        if (i < 0) i = left.findIndex(alike);
        const mine = i >= 0 ? left.splice(i, 1)[0] : undefined;
        keep(grpMap, taken, sh.grp, mine?.grp); keep(orbMap, takenOrb, sh.orb?.id, mine?.orb?.id); keep(pairMap, takenPair, sh.bracketPair, mine?.bracketPair);
        matched.push({ sh, refs, mine });
      }
      for (const { sh, refs, mine } of matched) {
        const pin = sh.pin!;
        const { id: _id, ...rest } = structuredClone(sh);
        const now: Shape = { ...rest, id: mine?.id ?? nextShape++, x1: sh.x1 - off.x, y1: sh.y1 - off.y, x2: sh.x2 - off.x, y2: sh.y2 - off.y,
          ...(rest.poly ? { poly: rest.poly.map(mv) } : {}), pin: { ...pin, ref: refs as number[], ...(pin.was ? { was: mv(pin.was) } : {}) } };
        const g = local(grpMap, sh.grp, () => nextGrp++);
        if (g !== undefined) now.grp = g; else delete now.grp;
        if (now.orb) now.orb = { ...now.orb, id: local(orbMap, sh.orb?.id, () => nextOrb++) };
        const pr = local(pairMap, sh.bracketPair, () => nextPair++);
        if (pr !== undefined) now.bracketPair = pr; else delete now.bracketPair;
        const moved = !mine || !near(mine.x1, now.x1) || !near(mine.y1, now.y1) || !near(mine.x2, now.x2) || !near(mine.y2, now.y2)
          || JSON.stringify(mine.pin!.at) !== JSON.stringify(now.pin!.at) || mine.pin!.ref.join() !== now.pin!.ref.join();
        // (a look changed by hand, such as a color, counts as a change too, so the redraw keeps it)
        const restyled = !!mine && lookOf(mine) !== lookOf(now);
        if (restyled) changed = true;
        if (!mine) absorbed.push(sh.id);
        if (moved) changed = true;
        seenAs.shapes.set(now.id, inGroup(sh));
        signs.push(mine && !moved && !restyled ? mine : now);
      }
      // (a stored sign kept only when its atoms weren't found on the diagram; one deleted there goes)
      // (and, for a structure found by most of its atoms, one stuck to an atom deleted by hand)
      const now = new Set(atoms.map((a) => a.id));
      const gone = left.filter((sh) => sh.pin!.ref.slice(0, sh.pin!.on === 'atom' ? 1 : 2).every((x) => placedAt.has(x)) || (!!byAtoms && !sh.pin!.ref.every((x) => now.has(x))));
      if (gone.length) changed = true;
      // (its repeat brackets, where they now are: moved, restyled, added or deleted by hand)
      const had = repeatBracketsIn(c), stored = c.shapes.filter((sh) => had.has(sh.id));
      const held = bracketsOf(new Set(toDrawn.keys())).filter((id) => !bracketFor.has(id) && !leftover.has(id));
      const live = [...[...bracketFor].flatMap(([id, of]) => (of === q ? [id] : [])), ...held].map((id) => doc.shapes.get(id)!);
      for (const sh of live) brackets.add(sh.id);
      const rest = [...stored];
      const nowBrackets = live.length || old.energy?.repeatsDrawn ? live.map((sh) => {
        const { id: _id, bracketPair, grp, ...look } = structuredClone(sh);
        // (hidden or locked with the diagram, not by itself)
        if (old.hidden) delete look.hidden;
        if (old.locked) delete look.locked;
        const at = { x1: sh.x1 - off.x, y1: sh.y1 - off.y, x2: sh.x2 - off.x, y2: sh.y2 - off.y };
        const same = (o: Shape, tol: number) => (['x1', 'y1', 'x2', 'y2'] as const).every((k) => Math.abs(o[k] - at[k]) < tol);
        // (the stored one it is a copy of: the one where it sits, else one on the same side)
        let i = rest.findIndex((o) => same(o, 0.01));
        if (i < 0) i = rest.findIndex((o) => !!o.repeat === !!sh.repeat);
        const mine = i >= 0 ? rest.splice(i, 1)[0] : undefined;
        const id = mine?.id ?? nextShape++;
        seenAs.shapes.set(id, inGroup(sh));
        if (mine && same(mine, 0.01) && lookOf(mine) === lookOf(sh)) return mine;
        changed = true;
        const pair = mine ? mine.bracketPair : local(pairMap, bracketPair, () => nextPair++);
        const g = mine ? mine.grp : local(grpMap, grp, () => nextGrp++);
        return { ...look, ...at, id, ...(g !== undefined ? { grp: g } : {}), ...(pair !== undefined ? { bracketPair: pair } : {}) } as Shape;
      }) : rest.splice(0);
      if (rest.length) changed = true;
      // (a text of the structure typed over where it is; its looks alone are kept with the diagram's other labels, keepLabels)
      const captions = c.captions.map((t, k) => {
        const live = liveText(texts, t, off);
        if (!live) return t;
        seenAs.captions.set(k, inGroup(live));
        if (plainText(live.runs) === plainText(t.runs)) {
          // (the same words, dragged somewhere else by hand: where they are now)
          if (textAt(live, t, off)) return t;
          changed = true;
          return { ...t, x: live.x - off.x, y: live.y - off.y };
        }
        changed = true;
        const { paras: _p, width: _w, ...rest } = t;
        return { ...rest, x: live.x - off.x, y: live.y - off.y, ...(live.width !== undefined ? { width: live.width } : {}), runs: structuredClone(live.runs), ...(live.paras ? { paras: structuredClone(live.paras) } : {}) };
      });
      if (changed) {
        const ownSet = new Set(own);
        fresh.set(q, { ...c, atoms, bonds, captions, shapes: [...c.shapes.filter((sh) => !had.has(sh.id) && (!ownSet.has(sh) || (left.includes(sh) && !gone.includes(sh)))), ...signs, ...nowBrackets] });
      }
    }
    const olds = before.paths.flatMap((p, pi) => p.points.map((q, k) => ({ q, k, pi })));
    // (the settings drawn now: the same point, or one holding the same stored structure (a name, energy or column
    // changed in the window keeps it), or else one at the same pathway and column, with the same name and structure)
    // (not one whose structure another point still has: a copy put in before it has groups of its own)
    const isOld = new Set(olds.map((o) => o.q)), held = new Set(d.paths.flatMap((p) => p.points.map((q) => q.drawn)));
    const oldFor = (pi: number, k: number, q: EnergyPoint): EnergyPoint | undefined => {
      if (isOld.has(q)) return q;
      const same = olds.filter((o) => o.q.drawn === q.drawn);
      if (same.length) return (same.length === 1 ? same[0] : same.find((o) => o.pi === pi && o.k === k && o.q.label === q.label) ?? same.find((o) => o.pi === pi && o.q.label === q.label) ?? same.find((o) => o.pi === pi && o.k === k))?.q;
      const sig = speciesSig(q.drawn!);
      return olds.find((x) => x.pi === pi && x.k === k && x.q.label === q.label && x.q.drawn?.atoms.length && !held.has(x.q.drawn) && speciesSig(x.q.drawn) === sig)?.q;
    };
    const oldOf = new Map<EnergyPoint, EnergyPoint>();
    if (asGrouped.size || fresh.size) d.paths.forEach((p, pi) => p.points.forEach((q, k) => { const o = q.drawn?.atoms.length ? oldFor(pi, k, q) : undefined; if (o) oldOf.set(q, o); }));
    // (one grouped or ungrouped, or given other stereo group numbers, in the Structure editor is as given there)
    // (an atom or text added, taken out or worded anew there says nothing of the groups of the rest: only what both have is compared)
    const groupsIn = (c: Contents): Map<string, string> => new Map([
      ...c.atoms.map((a) => [`a${a.id}`, JSON.stringify([a.grp, a.grpPath, a.enhStereo?.type, a.enhStereo?.group])] as const),
      ...c.shapes.map((s) => [`s${s.id}`, JSON.stringify([s.grp, s.grpPath])] as const),
    ]);
    const regrouped = (a: Contents, b: Contents): boolean => {
      const was = groupsIn(a), of = (t: Caption) => JSON.stringify([t.grp, t.grpPath]);
      return [...groupsIn(b)].some(([k, g]) => was.has(k) && was.get(k) !== g) || sameTexts(a, b).some((i, k) => i !== undefined && of(a.captions[i]) !== of(b.captions[k]));
    };
    const regiven = new Set([...oldOf].flatMap(([q, o]) => (q !== o && q.drawn !== o.drawn && regrouped(o.drawn!, q.drawn!) ? [q] : [])));
    grouped = (q) => {
      const o = oldOf.get(q) ?? q, h = regiven.has(q) ? undefined : asGrouped.get(o);
      if (!h || !q.drawn || !o.drawn || q.drawn === o.drawn) return h;
      return { ...h, captions: new Map(sameTexts(o.drawn, q.drawn).flatMap((i, k) => { const g = i === undefined ? undefined : h.captions.get(i); return g ? [[k, g] as const] : []; })) };
    };
    if (fresh.size) {
      // (a species that pathways share, drawn once for all of them: each pathway's copy brought up to date)
      for (const [q, c] of [...fresh]) {
        const k = olds.find((o) => o.q === q)!.k, sig = speciesSig(q.drawn!);
        for (const o of olds) if (o.k === k && o.q !== q && o.q.g === q.g && o.q.label === q.label && o.q.drawn?.atoms.length && !fresh.has(o.q) && speciesSig(o.q.drawn) === sig) fresh.set(o.q, c);
      }
      const freshFor = (q: EnergyPoint): { was: Contents; up: Contents } | undefined => { const o = oldOf.get(q), up = o && fresh.get(o); return up && { was: o.drawn!, up }; };
      // (the texts of a structure given anew, from the Structure editor: one changed there is as given, one that is
      // as it was stored is as it now is on the diagram, and one taken out there stays out)
      const textsOf = (now: Contents, was: Contents, up: Contents): Caption[] => {
        const corner = (c: Contents): Vec => ({ x: minOf(c.atoms.map((a) => a.x)), y: minOf(c.atoms.map((a) => a.y)) });
        const p = corner(now), q = corner(was), by = { x: q.x - p.x, y: q.y - p.y };
        return now.captions.map((t) => {
          const i = was.captions.findIndex((o) => plainText(o.runs) === plainText(t.runs) && Math.abs(o.x - t.x - by.x) < 0.05 && Math.abs(o.y - t.y - by.y) < 0.05);
          return i >= 0 && up.captions[i] ? { ...up.captions[i], id: t.id } : { ...t, x: t.x + by.x, y: t.y + by.y };
        });
      };
      d = { ...d, paths: d.paths.map((p) => ({ ...p, points: p.points.map((q) => {
        const up = q.drawn?.atoms.length ? freshFor(q) : undefined;
        const left = up && deleted.get(up.up);
        if (up && left) {
          // (one given anew in the window, the same atoms with an orbital added, say, is drawn)
          if (q.drawn !== up.was && JSON.stringify(q.drawn) !== JSON.stringify(up.was)) return q;
          for (const { id: _i, ...rest } of left.splice(0)) doc.addCaption(rest);
          const { drawn: _d, ...bare } = q;
          return bare;
        }
        if (!up) return q;
        const now = { ...q, drawn: q.drawn === up.was ? up.up : { ...up.up, captions: textsOf(q.drawn!, up.was, up.up) } };
        oldOf.set(now, oldOf.get(q)!);
        if (regiven.has(q)) regiven.add(now);
        return now;
      }) })) };
    }
    // (the brackets that stay, but those round a structure and something else, put there by hand: a structure drawn again is
    // kept clear of them, unless it was beside or between them already)
    const stays = new Set(kept.shapes.filter((s) => doc.shapes.get(s)?.kind === 'bracket' && !brackets.has(s)));
    const speciesAtoms = stays.size ? matched.map(({ found, pi, k }) => ({ at: `${pi},${k}`, atoms: found.flatMap((g) => g.atoms) })) : [];
    if (stays.size) {
      const drawn = new Set(speciesAtoms.flatMap((x) => x.atoms));
      for (const g of heldGroups(doc)) if (!g.shapes.some((s) => leftover.has(s)) && g.inner.some((x) => drawn.has(x))) for (const s of g.shapes) stays.delete(s);
    }
    const boxes = speciesAtoms.map(({ at, atoms }) => ({ at, box: boundsOf(atoms.map((x) => doc.atoms.get(x)!)) }));
    for (const g of frags) {
      if (drawnFor.has(g.first)) for (const x of g.atoms) doc.removeAtom(x);
      else kept.atoms.push(g.first);
    }
    for (const s of absorbed) if (!kept.shapes.includes(s)) doc.removeShape(s);
    // (the repeat brackets of structures drawn again are drawn again with them)
    for (const s of brackets) doc.removeShape(s);
    kept.shapes = kept.shapes.filter((s) => !brackets.has(s));
    for (const pair of pairsOf(doc, [...stays].map((s) => doc.shapes.get(s)!))) {
      const r = boundsOf(pair.flatMap((s) => (s.pair && repeatGroupOf(doc, s)?.poly) || [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]));
      avoid.push({ r, not: new Set(boxes.filter(({ box: o }) => o.x1 <= r.x2 && r.x1 <= o.x2 && o.y1 <= r.y2 && r.y1 <= o.y2).map((o) => o.at)) });
      for (const s of pair) staying.add(s.id);
    }
    // (a sign stuck to an atom of a structure drawn again, a circled charge, goes with it: the new copy has its own,
    // and one stuck there by hand is now part of the stored structure, above)
    kept.shapes = kept.shapes.filter((s) => {
      const pin = doc.shapes.get(s)?.pin;
      if (!pin || pin.ref.slice(0, pin.on === 'atom' ? 1 : 2).every((x) => doc.atoms.has(x))) return true;
      doc.removeShape(s);
      return false;
    });
  }
  const parts = drawEnergy(doc, m, d, at, avoid);
  if ((grouped || ownGroups) && parts.copies) regroup(doc, parts.copies, grouped ?? (() => undefined), ownGroups);
  if (ownGroups) regroupOwn(doc, parts, ownGroups, d);
  // (one that would still repeat part of a structure drawn again, as it did not before, goes: the structure is what it was)
  for (let again = staying.size > 0 && !!parts.atoms?.length; again;) {
    const mine = new Set(parts.atoms);
    const hit = heldGroups(doc).find((g) => g.shapes.some((s) => staying.has(s)) && g.inner.some((x) => mine.has(x)));
    again = !!hit;
    for (const s of hit?.shapes ?? []) if (staying.delete(s)) { doc.removeShape(s); kept.shapes = kept.shapes.filter((x) => x !== s); }
  }
  // (drawn again hidden or locked, its lines stay hidden or locked with it)
  keepHideLock(doc, old, parts.shapes);
  // (room round the outermost text and structures, so a border or the picture's edge isn't on them)
  const pad = 0.5 * doc.style.bondLength;
  // (the drawn structures first: the next redraw takes the first match of a species as its own,
  // so a copy put on by hand, kept after them, stays through any number of redraws)
  const frame: Frame = { atoms: [...(parts.atoms ?? []), ...kept.atoms], ...(parts.species ? { speciesAtoms: parts.species } : {}), captions: parts.captions, arrows: parts.arrows, shapes: [...parts.shapes, ...kept.shapes], padX: pad, padY: pad, fit: true };
  const b = frameBox(doc, frame, m) ?? { x1: at.x, y1: at.y, x2: at.x + d.w, y2: at.y + d.h };
  const r = (v: number) => Math.round(v * 100) / 100;
  const { repeatsDrawn: _was, ...data } = d;
  const repeats = parts.shapes.some((s) => { const sh = doc.shapes.get(s); return sh?.kind === 'bracket' && !!sh.repeat; });
  const energy: EnergyData = { ...data, ...(repeats ? { repeatsDrawn: true as const } : {}), margins: { l: r(at.x - b.x1), t: r(at.y - b.y1), r: r(b.x2 - at.x - d.w), b: r(b.y2 - at.y - d.h) } };
  // its background and border, as the window asks
  const lk = d.look ?? {};
  const back = { filled: !!lk.background, ...(lk.background ? { fillColor: lk.background } : {}), lineWidth: lk.border ? lk.borderWidth ?? doc.style.lineWidth : 0, color: lk.border ?? '#000000' };
  // (looks set on its labels by hand stay)
  const madeLabels = keepLabels(doc, was, frame);
  if (old) { doc.updateShape(old.id, { ...b, frame, energy, ...back, madeLabels, editedOutside: undefined }); return old.id; }
  return doc.addShape({ kind: 'geo', geo: 'rect', ...b, ...back, frame, energy, name: 'Energy diagram', madeLabels }).id;
}

/** The shift from one drawing's lines to another's, the same lines in the same order; null when they aren't. */
function shiftBetween(from: Shape[], to: Shape[]): Vec | null {
  if (!from.length || from.length !== to.length) return null;
  const by = { x: to[0].x1 - from[0].x1, y: to[0].y1 - from[0].y1 };
  const off = (a: number, b: number, d: number) => Math.abs(b - a - d) > 0.15;
  return from.some((s, i) => off(s.x1, to[i].x1, by.x) || off(s.x2, to[i].x2, by.x) || off(s.y1, to[i].y1, by.y) || off(s.y2, to[i].y2, by.y)) ? null : by;
}

/** Is this text where the diagram put a structure's text `t`, `off` from the stored place? */
function textAt(x: Caption, t: Caption, off: Vec): boolean {
  // (centered and right-aligned text keeps its middle or right end while it is typed, and starts elsewhere: found by that)
  const spot = (t: Caption): Vec => {
    const by = t.wrap !== undefined ? 0 : t.justify === 'center' ? (t.width ?? 0) / 2 : t.justify === 'right' ? t.width ?? 0 : 0, a = ((t.rot ?? 0) * Math.PI) / 180;
    return { x: t.x + by * Math.cos(a), y: t.y + by * Math.sin(a) };
  };
  const at = (p: Vec, q: Vec) => Math.abs(p.x - q.x - off.x) < 0.05 && Math.abs(p.y - q.y - off.y) < 0.05;
  return at(x, t) || at(spot(x), spot(t));
}

/** The text among `texts` that is a structure's text `t` where the diagram put it, `off` from the stored place, typed over or not. */
function liveText(texts: Caption[], t: Caption, off: Vec, taken?: ReadonlySet<Caption>): Caption | undefined {
  const here = texts.find((x) => Math.abs(x.x - t.x - off.x) < 0.05 && Math.abs(x.y - t.y - off.y) < 0.05) ?? texts.find((x) => textAt(x, t, off));
  if (here) return here;
  // (dragged somewhere else by hand, a compound number say: found by what it says, where one text of
  // the diagram says that and nothing else does, so the drawing keeps it instead of losing it)
  // (never one that is where the diagram puts another species' own text, which is that species': `taken`)
  const same = texts.filter((x) => !taken?.has(x) && plainText(x.runs) === plainText(t.runs));
  return same.length === 1 ? same[0] : undefined;
}

/** The atoms still on the diagram (in one of its structures, `on`) of those a drawing made for stored structure `c` (`made`, Frame.speciesAtoms), each to its stored atom's number, or to null for one a label of it was drawn out as. */
function heldAtoms(c: Contents, made: number[], on: ReadonlyMap<number, unknown>): Map<number, number | null> {
  // (a shorter list is not this structure's)
  if (!Array.isArray(made) || made.length < c.atoms.length) return new Map();
  return new Map(made.flatMap((x, i) => (on.has(x) ? [[x, c.atoms[i]?.id ?? null] as const] : [])));
}

/**
 * How a species' structures (`found`) stand to its stored structure `c`, `held` being each of its atoms to the
 * stored one: as drawn (`map` left out: its pieces in `parts`, in the order of `found`; `edited` when their bonds
 * were changed), or edited, with each atom to its stored one, or to null for one added by hand or drawn out of a label. `off` is the shift
 * from the stored atoms to the diagram, which most of them have.
 */
function asHeld<F extends { atoms: number[]; sig: string; spec: string; corner: Vec }>(doc: Doc, c: Contents, found: F[], held: Map<number, number | null>)
  : { found: F[]; parts: Contents['atoms'][]; off: Vec; edited: boolean; map?: Map<number, number | null> } {
  const has = new Map(found.flatMap((g) => g.atoms.flatMap((x) => { const id = held.get(x); return id === undefined || id === null ? [] : [[id, g] as const]; })));
  const parts = drawnPieces(c), lead = has.get(parts[0][0].id);
  if (lead && parts.length === found.length) {
    const corners = parts.map(cornerOf), off = { x: lead.corner.x - corners[0].x, y: lead.corner.y - corners[0].y };
    const order = parts.map((ps) => has.get(ps[0].id)!);
    if (parts.every((ps, i) => order[i] && order[i].atoms.length === ps.length && ps.every((a) => has.get(a.id) === order[i]) && order[i].sig === drawnSig(ps)
      && Math.abs(order[i].corner.x - corners[i].x - off.x) < 0.15 && Math.abs(order[i].corner.y - corners[i].y - off.y) < 0.15)) {
      const edited = parts.some((ps, i) => {
        const own = new Set(ps.map((a) => a.id));
        return order[i].spec !== speciesSig({ atoms: ps, bonds: c.bonds.filter((b) => own.has(b.a1) && own.has(b.a2)) }, false);
      });
      return { found: order, parts, off, edited };
    }
  }
  const was = new Map(c.atoms.map((a) => [a.id, a] as const));
  const map = new Map<number, number | null>(found.flatMap((g) => g.atoms.map((x) => [x, held.get(x) ?? null] as const)));
  // (the middle of the atoms' shifts: that of the atoms left in place, when those are most of them)
  const middle = (list: number[]) => list.sort((p, q) => p - q)[(list.length - 1) >> 1] ?? 0;
  const moved = [...map].flatMap(([x, id]) => { const a = id === null ? undefined : was.get(id), live = doc.atoms.get(x); return a && live ? [{ x: live.x - a.x, y: live.y - a.y }] : []; });
  return { found, parts, off: { x: middle(moved.map((v) => v.x)), y: middle(moved.map((v) => v.y)) }, edited: true, map };
}

/** The energy diagram a thing belongs to (its frame's id), if any. */
export function energyFrameOf(doc: Doc, kind: 'atom' | 'bond' | 'caption' | 'arrow' | 'shape', id: number): number | null {
  if (kind === 'shape' && doc.shapes.get(id)?.energy) return id;
  for (const s of doc.shapes.values()) {
    if (!s.energy || !s.frame) continue;
    const f = s.frame;
    if (kind === 'caption' && f.captions.includes(id)) return s.id;
    if (kind === 'arrow' && f.arrows.includes(id)) return s.id;
    if (kind === 'shape' && f.shapes.includes(id)) return s.id;
    if (kind === 'atom' || kind === 'bond') {
      const atom = kind === 'atom' ? id : doc.bonds.get(id)?.a1;
      if (atom !== undefined && frameMembers(doc, f).atoms.has(atom)) return s.id;
    }
  }
  return null;
}

/**
 * At the end of a change: a diagram whose frame was resized by hand (nothing inside it moved)
 * is drawn again to fill its new box.
 */
export function refitEnergy(doc: Doc, before: ReadonlyMap<string, Entity | null>, m: Measure): void {
  for (const s of [...doc.shapes.values()]) {
    if (!s.energy || !s.frame) continue;
    const old = before.get('s' + s.id) as Shape | null | undefined;
    if (!old) continue;
    const a = shapeBox(old), b = shapeBox(s);
    if (Math.abs(a.x1 - b.x1) + Math.abs(a.y1 - b.y1) + Math.abs(a.x2 - b.x2) + Math.abs(a.y2 - b.y2) < 1e-6) continue;
    const f = s.frame;
    const touched = f.captions.some((id) => before.has('c' + id)) || f.arrows.some((id) => before.has('r' + id)) || f.shapes.some((id) => before.has('s' + id));
    if (touched) continue;
    const p = plotFromBox(b, s.energy, doc.style.bondLength);
    const mg = s.energy.margins;
    putEnergy(doc, m, { ...s.energy, w: p.w, h: p.h }, p.at, s.id, mg ? { x: a.x1 + mg.l, y: a.y1 + mg.t } : undefined);
  }
}

/** The atoms a species' view leaves out: those hidden by hand, and hydrogens as it asks. */
export function geomHidden(atoms: QmAtom[], bonds: QmBond[], view?: GeomView): Set<number> {
  const out = new Set(view?.hidden ?? []);
  const h = view?.hydrogens ?? 'all';
  if (h !== 'all') {
    const moving = new Set(bonds.filter((b) => b.partial).flatMap((b) => [b.i, b.j]));
    // (a hydrogen with no heavy atom to be counted on, as in H₂, stays: else the species draws as nothing)
    const stranded = strandedHydrogens(atoms, bonds);
    atoms.forEach((a, i) => { if ((a.el === 'H' || a.el === 'D') && !stranded.has(i) && (h === 'none' || !moving.has(i))) out.add(i); });
  }
  return out;
}

/** The side a geometry is seen from when not turned by hand: the one that spreads it out most. */
export function geomBestRotation(atoms: QmAtom[]): M3 {
  return bestRotation(atoms.map((a): V3 => [a.x, a.y, a.z]));
}

/**
 * A geometry read from a file as a 3-D figure: bonds from the covalent radii, turned to show it
 * spread out (or as its view says), in the diagram's look (balls and sticks) or its own.
 */
export function geomSpec(atoms: QmAtom[], found: QmBond[] = qmBonds(atoms), view?: GeomView, look?: GeomLook): CrystalSpec {
  const xyz = atoms.map((a): V3 => [a.x, a.y, a.z]);
  const bonds = found.filter((b) => !b.partial).map((b): [number, number] => [b.i, b.j]);
  const style: GeomLook = view?.style && view.style !== '2d' ? view.style : look ?? 'ball';
  const hidden = geomHidden(atoms, found, view);
  return {
    name: '', bonds,
    atoms: atoms.map((a, i) => ({ label: a.el + (i + 1), el: a.el, xyz: xyz[i], u: [0.02, 0.02, 0.02, 0, 0, 0], mol: 0 })),
    view: {
      ...defaultView(), rotation: view?.rot ?? bestRotation(xyz), style, labels: false, principal: false,
      ...(hidden.size ? { hiddenAtoms: [...hidden] } : {}),
      ...(view?.faded?.length ? { fadedAtoms: view.faded.filter((i) => !hidden.has(i)), fade: view.fade ?? 0.6 } : {}),
    },
  };
}

/** Parts drawn for one structure. */
interface Drawn { captions: number[]; shapes: number[] }

/** A distance (Å) written beside the middle of a bond, on the side away from `centre`. */
function distanceLabel(doc: Doc, m: Measure, a: Vec, b: Vec, centre: Vec, len: number, size: number, avoid: Rect[] = []): number {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
  if ((mid.x - centre.x) * n.x + (mid.y - centre.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  const c = doc.addCaption({ x: 0, y: 0, runs: [{ text: len.toFixed(2), size }], justify: 'left', chem: false });
  const r = m.captionBox(c);
  const w = r.x2 - r.x1, h = r.y2 - r.y1;
  // its nearest corner just off the bond's middle
  // (moved further out while it would sit on an atom's label, with room for a subscript: CH₃)
  const pad = 0.15 * size;
  const hits = (cx: number, cy: number) => avoid.some((o) => o.x1 - pad < cx + w / 2 && cx - w / 2 < o.x2 + pad && o.y1 - pad < cy + h / 2 && cy - h / 2 < o.y2 + pad);
  let off = 0.45 * size;
  let cx = mid.x + n.x * (off + w / 2), cy = mid.y + n.y * (off + h / 2);
  for (let k = 0; k < 12 && hits(cx, cy); k++) {
    off += 0.25 * size;
    cx = mid.x + n.x * (off + w / 2);
    cy = mid.y + n.y * (off + h / 2);
  }
  doc.updateCaption(c.id, { x: cx - w / 2 - r.x1, y: cy - h / 2 - r.y1 });
  avoid.push({ x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 });
  return c.id;
}

/** A geometry as balls and sticks, the bonds being made or broken (a transition state) dashed, with their lengths when asked. */
function drawBalls(doc: Doc, m: Measure, atoms: QmAtom[], bonds: QmBond[], r: Rect, distances: boolean, view?: GeomView, look?: GeomLook): Drawn {
  const spec = geomSpec(atoms, bonds, view, look);
  const hidden = new Set(spec.view.hiddenAtoms ?? []), faded = new Set(spec.view.fadedAtoms ?? []);
  const w = r.x2 - r.x1, h = r.y2 - r.y1;
  const parts = drawCrystal(doc, m, spec, { x: r.x1, y: r.y1 }, w, h);
  const out: Drawn = { captions: [...parts.captions], shapes: [...parts.shapes] };
  const partial = bonds.filter((b) => b.partial && !hidden.has(b.i) && !hidden.has(b.j));
  if (!partial.length) return out;
  const { place, scale } = crystalPlacer(spec, { x: r.x1, y: r.y1 }, w, h);
  // the dashed bond runs from ball to ball (space-filling spheres cover it)
  const style = spec.view.style;
  // (lines: an atom with no line has a small ball, as crystalShapes draws it)
  const lined = new Set(spec.bonds.filter(([i, j]) => !hidden.has(i) && !hidden.has(j)).flat());
  const ball = (el: string, i: number) => (style === 'wire' ? (lined.has(i) ? 0 : WIRE_LONE_RADIUS) : style === 'stick' ? 0.1 : style === 'fill' ? Infinity : el === 'H' ? 0.17 : Math.max(0.15, 0.38 * (COVALENT[el] ?? 1) + 0.05)) * scale;
  const pts = atoms.map((_, i) => place(i)).filter((p): p is Vec => !!p);
  const centre = { x: pts.reduce((s, p) => s + p.x, 0) / (pts.length || 1), y: pts.reduce((s, p) => s + p.y, 0) / (pts.length || 1) };
  const lw = doc.style.lineWidth;
  for (const b of partial) {
    const p = place(b.i), q = place(b.j);
    if (!p || !q) continue;
    const L = Math.hypot(q.x - p.x, q.y - p.y);
    const ra = ball(atoms[b.i].el, b.i), rb = ball(atoms[b.j].el, b.j);
    if (L <= ra + rb) continue;
    const u = { x: (q.x - p.x) / L, y: (q.y - p.y) / L };
    const a = { x: p.x + u.x * ra, y: p.y + u.y * ra }, z = { x: q.x - u.x * rb, y: q.y - u.y * rb };
    const pale = faded.has(b.i) || faded.has(b.j);
    out.shapes.push(doc.addShape({ kind: 'line', x1: a.x, y1: a.y, x2: z.x, y2: z.y, color: pale ? '#a0a0a0' : '#000000', dashed: true, lineWidth: lw * 1.2 }).id);
    if (distances) out.captions.push(distanceLabel(doc, m, a, z, centre, b.d, doc.style.captionSize * 0.8));
  }
  return out;
}

/** The halogens an unpaired electron is put on first: the one that holds a further electron least (electron affinities I 3.06, Br 3.36, F 3.40, Cl 3.61 eV; CRC Handbook). */
const RADICAL_FIRST = ['I', 'Br', 'F', 'Cl'];

/** The charges that atoms bonded to nonmetals only, and none known yet, have by their number of bonds: NH4+ and R4N+, R3O+, R4P+ and R3S+; BF4-. */
function plainCharges(atoms: QmAtom[], bonds: QmBond[], known: ReadonlyMap<number, number>): Map<number, number> {
  const order = atoms.map(() => 0), odd = new Set<number>();
  for (const b of bonds) for (const [k, to] of [[b.i, b.j], [b.j, b.i]]) {
    order[k] += b.order;
    // (a bond being made or broken, or to a metal, says nothing of the charge; nor do P=O and S=O drawn with single bonds)
    if (b.partial || isMetal(elementNumber(atoms[to].el) ?? 0) || (/^[PS]$/.test(atoms[k].el) && !/^[CH]$/.test(atoms[to].el))) odd.add(k);
  }
  const over: Record<string, [number, number]> = { N: [4, 1], O: [3, 1], P: [4, 1], S: [3, 1], B: [4, -1] };
  return new Map(atoms.flatMap((a, k): [number, number][] => (!known.has(k) && !odd.has(k) && over[a.el]?.[0] === order[k] ? [[k, over[a.el][1]]] : [])));
}

/**
 * Whether the unpaired electrons are all accounted for with every lone halogen an ion: the other species with an odd
 * number of electrons are then radicals, but for as many cations as there is charge left (`rest`), each with a nitrogen,
 * oxygen, phosphorus or sulfur to carry it, as pyridinium and an iminium ion have. `charges`: those known.
 */
function ionsAccountFor(atoms: QmAtom[], bonds: QmBond[], charges: ReadonlyMap<number, number>, alone: ReadonlyMap<number, number>, rest: number, unpaired: number): boolean {
  const near = atoms.map((): number[] => []), seen = new Set<number>(alone.keys());
  for (const b of bonds) { near[b.i].push(b.j); near[b.j].push(b.i); }
  let odd = 0, able = 0;
  atoms.forEach((_, i) => {
    if (seen.has(i)) return;
    const all = [i];
    seen.add(i);
    let electrons = 0, holds = false;
    for (const k of all) { // bounded: by the atoms, each once
      electrons += (elementNumber(atoms[k].el) ?? 0) - (charges.get(k) ?? 0);
      holds ||= /^[NOPS]$/.test(atoms[k].el);
      for (const to of near[k]) if (!seen.has(to)) { seen.add(to); all.push(to); }
    }
    if (electrons % 2 === 0) return;
    odd++;
    if (holds) able++;
  });
  return able >= rest && odd - rest === unpaired;
}

/**
 * The charge of each atom with no bond at all (made, broken or whole) that is an ion: F⁻ coming in, Cl⁻
 * leaving, Na⁺. With the geometry's charge and spin multiplicity known (`state`), a halogen among them is the atom
 * itself, Cl and not Cl⁻, for each unpaired electron while the other atoms then have less charge to account for: Cl
 * beside CH4 with no charge, but Cl⁻ beside CH3 with one of −1. Not beside a transition metal, whose own the unpaired
 * electrons mostly are; and an alkali metal is always the ion (Na⁺ beside a radical anion). `known`: the charges the bonds give.
 */
function loneIons(atoms: QmAtom[], bonds: QmBond[], known: ReadonlyMap<number, number>, state?: EnergyPoint['geomState']): Map<number, number> {
  const out = new Map<number, number>();
  const bonded = new Set(bonds.flatMap((b) => [b.i, b.j]));
  const alkali = /^(Li|Na|K|Rb|Cs)$/;
  atoms.forEach((a, i) => {
    if (bonded.has(i)) return;
    if (RADICAL_FIRST.includes(a.el)) out.set(i, -1); else if (alkali.test(a.el)) out.set(i, 1);
  });
  if (!Array.isArray(state) || !state.every(Number.isInteger) || atoms.some((a) => isMetal(elementNumber(a.el) ?? 0) && !alkali.test(a.el))) return out;
  // (a geometry that is one halogen atom: its charge is the geometry's, Cl+ too)
  if (atoms.length === 1 && out.get(0) === -1) return state[0] ? new Map([[0, state[0]]]) : new Map();
  // (what is left for the other atoms with every one of these an ion)
  const plain = plainCharges(atoms, bonds, known);
  let rest = [...known.values(), ...out.values(), ...plain.values()].reduce((n, q) => n - q, state[0]), unpaired = state[1] - 1;
  if (rest > 0 && ionsAccountFor(atoms, bonds, new Map([...known, ...plain]), out, rest, unpaired)) return out;
  const halogens = [...out].filter(([, q]) => q < 0).map(([i]) => i).sort((i, j) => RADICAL_FIRST.indexOf(atoms[i].el) - RADICAL_FIRST.indexOf(atoms[j].el));
  for (const i of halogens) if (unpaired-- > 0 && rest > 0) { out.delete(i); rest--; }
  return out;
}

/**
 * A geometry as a 2-D structure in box `r`: heavy atoms (carbons as corners, the rest
 * labelled with their hydrogens), multiple bonds from their lengths, the bonds being made or
 * broken dashed (with their lengths when asked). Laid out by `flat` (the engine's 2-D layout)
 * when given, else the geometry seen from its best side. `state`: the geometry's charge and multiplicity, when known.
 */
export function drawSkeleton(doc: Doc, m: Measure, atoms: QmAtom[], bonds: QmBond[], flat: ([number, number] | null)[] | undefined, r: Rect, L: number, distances: boolean, hidden: Set<number> = new Set(), state?: EnergyPoint['geomState']): Drawn {
  const out: Drawn = { captions: [], shapes: [] };
  const moving = new Set(bonds.filter((b) => b.partial).flatMap((b) => [b.i, b.j]));
  const stranded = strandedHydrogens(atoms, bonds);
  const shown = (i: number) => !hidden.has(i) && (atoms[i].el !== 'H' || moving.has(i) || stranded.has(i));
  let raw: ([number, number] | null)[];
  if (flat && flat.length === atoms.length) raw = flat.map((q, i) => (hidden.has(i) ? null : q));
  else {
    // seen from the side that spreads it out most
    const keep = atoms.map((_, i) => i).filter(shown);
    const xyz = keep.map((i): V3 => [atoms[i].x, atoms[i].y, atoms[i].z]);
    const rot = bestRotation(xyz.length ? xyz : [[0, 0, 0]]);
    raw = atoms.map((a, i) => { if (!shown(i)) return null; const s = mvec(rot, [a.x, a.y, a.z]); return [s[0], -s[1]]; });
  }
  const idx = atoms.map((_, i) => i).filter((i) => raw[i]);
  if (!idx.length) return out;
  const drawn = bonds.filter((b) => raw[b.i] && raw[b.j]);
  // scaled so a bond is the drawing's bond length or less, to fit the box
  const lens = drawn.filter((b) => !b.partial).map((b) => Math.hypot(raw[b.i]![0] - raw[b.j]![0], raw[b.i]![1] - raw[b.j]![1])).sort((a, b) => a - b);
  const unit = lens.length ? lens[Math.floor(lens.length / 2)] || 1 : 1;
  const xs = idx.map((i) => raw[i]![0] / unit), ys = idx.map((i) => raw[i]![1] / unit);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const w = r.x2 - r.x1, h = r.y2 - r.y1;
  const bl = Math.min(0.8 * L, (w * 0.86) / Math.max(bw + 1, 1), (h * 0.86) / Math.max(bh + 1, 1));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const at = new Map<number, Vec>(idx.map((i) => [i, { x: (r.x1 + r.x2) / 2 + (raw[i]![0] / unit - cx) * bl, y: (r.y1 + r.y2) / 2 + (raw[i]![1] / unit - cy) * bl }]));
  const size = Math.max(5, Math.min(doc.style.captionSize, bl * 0.75));
  // labels: everything but a carbon with bonds drawn
  const labelled = new Set<number>();
  const labelOf = new Map<number, number>();
  // (a nitro group's or an azide's N⁺ and O⁻ or N⁻)
  const charges = qmCharges(atoms, bonds), ions = loneIons(atoms, bonds, charges, state);
  for (const i of idx) {
    const el = atoms[i].el;
    // a carbon is a corner unless only partial bonds reach it (a methyl coming in: CH3)
    if (el === 'C' && drawn.some((b) => !b.partial && (b.i === i || b.j === i))) continue;
    labelled.add(i);
    // (a moving hydrogen drawn as its own atom isn't counted again; one hidden is)
    const nH = el === 'H' ? 0 : hydrogensOn(atoms, bonds, i, (h) => !!raw[h]);
    const hs = nH ? 'H' + (nH > 1 ? `_${nH}` : '') : '';
    // the hydrogens go before the symbol where its one bond leaves to the right (HO–), and
    // in H₂O, H₂S and HCl on their own
    const p = at.get(i)!;
    const nbr = drawn.filter((b) => b.i === i || b.j === i).map((b) => at.get(b.i === i ? b.j : b.i)!);
    const before = !!hs && ((nbr.length === 1 && nbr[0].x > p.x + 0.2 * bl) || (nbr.length === 0 && /^(O|S|Se|F|Cl|Br|I)$/.test(el)));
    const q = charges.get(i) ?? ions.get(i) ?? 0;
    const text = (before ? hs + el : el + hs) + (q < 0 ? '^−' : q > 0 ? '^+' : '');
    const c = doc.addCaption({ x: 0, y: 0, runs: chemRuns(text).map((run) => ({ ...run, size })), justify: 'left' });
    const b = m.captionBox(c);
    // centred on the atom's symbol
    const lead = before ? m.captionBox({ ...c, runs: chemRuns(hs).map((run) => ({ ...run, size })) }) : null;
    const sym = m.captionBox({ ...c, runs: [{ text: el, size }] });
    const shift = lead ? lead.x2 - lead.x1 : 0;
    doc.updateCaption(c.id, { x: c.x + p.x - (sym.x1 + sym.x2) / 2 - shift, y: c.y + p.y - (b.y1 + b.y2) / 2 });
    out.captions.push(c.id);
    labelOf.set(i, c.id);
  }
  const sideInRing = ringSides(drawn, at);
  const line = (a: Vec, b: Vec, more: Partial<Shape> = {}) => out.shapes.push(doc.addShape({ kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, color: '#000000', ...more }).id);
  const centre = { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 };
  const labelBoxes: Rect[] = out.captions.map((id) => m.captionBox(doc.captions.get(id)!));
  for (const b of drawn) {
    let p = at.get(b.i)!, q = at.get(b.j)!;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    if (len < 1e-6) continue;
    const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len }, n = { x: -u.y, y: u.x };
    // a bond stops short of its atoms' labels: at the edge of the whole label (the 3 of CH₃ too)
    const trimAt = (k: number, from: Vec, dir: Vec) => {
      const id = labelOf.get(k);
      if (id === undefined) return 0;
      const r0 = m.captionBox(doc.captions.get(id)!), g = 0.12 * size;
      const r1 = { x1: r0.x1 - g, y1: r0.y1 + 0.1 * size, x2: r0.x2 + g, y2: r0.y2 - 0.1 * size };
      const tx = dir.x > 1e-9 ? (r1.x2 - from.x) / dir.x : dir.x < -1e-9 ? (r1.x1 - from.x) / dir.x : Infinity;
      const ty = dir.y > 1e-9 ? (r1.y2 - from.y) / dir.y : dir.y < -1e-9 ? (r1.y1 - from.y) / dir.y : Infinity;
      return Math.max(0.42 * size, Math.min(tx, ty));
    };
    let tp = labelled.has(b.i) ? trimAt(b.i, p, u) : 0, tq = labelled.has(b.j) ? trimAt(b.j, q, { x: -u.x, y: -u.y }) : 0;
    // (some of the bond always shows: a short one between wide labels is shared out)
    const room = len - 0.3 * size;
    if (tp + tq > room) { const k = Math.max(0, room) / (tp + tq); tp *= k; tq *= k; }
    p = { x: p.x + u.x * tp, y: p.y + u.y * tp };
    q = { x: q.x - u.x * tq, y: q.y - u.y * tq };
    if (b.partial) {
      line(p, q, { dashed: true });
      if (distances) out.captions.push(distanceLabel(doc, m, p, q, centre, b.d, size * 0.85, labelBoxes));
      continue;
    }
    const off = 0.18 * bl;
    if (b.order === 1) { line(p, q); continue; }
    if (b.order === 3) {
      line(p, q);
      for (const s of [1, -1]) line({ x: p.x + n.x * off * s, y: p.y + n.y * off * s }, { x: q.x + n.x * off * s, y: q.y + n.y * off * s });
      continue;
    }
    // a double bond: its second line inside the ring, or on the side with more neighbours, or either side of the middle
    const others = drawn.filter((o) => o !== b && !o.partial && (o.i === b.i || o.j === b.i || o.i === b.j || o.j === b.j))
      .map((o) => at.get([o.i, o.j].find((k) => k !== b.i && k !== b.j)!)!);
    const count = others.reduce((s, o) => s + Math.sign((o.x - p.x) * n.x + (o.y - p.y) * n.y), 0);
    // (as many on each side, as where both atoms of a ring bond have a substituent: towards the ring's middle)
    const side = count || sideInRing(b, p, n);
    if (side === 0 && (labelled.has(b.i) || labelled.has(b.j) || others.length === 0)) {
      for (const s of [0.5, -0.5]) line({ x: p.x + n.x * off * s, y: p.y + n.y * off * s }, { x: q.x + n.x * off * s, y: q.y + n.y * off * s });
      continue;
    }
    line(p, q);
    const s = side >= 0 ? 1 : -1, cut = 0.14 * len;
    line({ x: p.x + n.x * off * s + u.x * (labelled.has(b.i) ? 0 : cut), y: p.y + n.y * off * s + u.y * (labelled.has(b.i) ? 0 : cut) },
      { x: q.x + n.x * off * s - u.x * (labelled.has(b.j) ? 0 : cut), y: q.y + n.y * off * s - u.y * (labelled.has(b.j) ? 0 : cut) });
  }
  return out;
}

/** Which side of a bond (along its normal `n` from its end `p`) the middle of the smallest ring it is in lies: 1, −1, or 0 for a bond in no ring. */
function ringSides(bonds: QmBond[], at: Map<number, Vec>): (b: QmBond, p: Vec, n: Vec) => number {
  let next: Map<number, number[]> | null = null;
  return (b, p, n) => {
    if (!next) {
      next = new Map();
      for (const o of bonds) if (!o.partial) for (const [i, j] of [[o.i, o.j], [o.j, o.i]]) { const list = next.get(i); if (list) list.push(j); else next.set(i, [j]); }
    }
    // the shortest way from one end to the other without the bond itself
    const from = new Map<number, number>([[b.i, b.i]]);
    const queue = [b.i];
    for (let q = 0; q < queue.length && !from.has(b.j); q++) {
      for (const to of next.get(queue[q]) ?? []) {
        if (from.has(to) || (queue[q] === b.i && to === b.j)) continue;
        from.set(to, queue[q]);
        queue.push(to);
      }
    }
    if (!from.has(b.j)) return 0;
    let off = 0;
    for (let k = b.j; k !== b.i; k = from.get(k)!) { const a = at.get(k)!; off += (a.x - p.x) * n.x + (a.y - p.y) * n.y; }
    return Math.sign(off);
  };
}

/** The box a drawn structure takes (its atoms, with room for their labels, and any text with it). */
export function contentsBox(c: Contents, L: number): Rect {
  const pts = [...c.atoms.map((a) => ({ x: a.x, y: a.y })), ...c.captions.map((t) => ({ x: t.x, y: t.y }))];
  if (!pts.length) return { x1: 0, y1: 0, x2: 0, y2: 0 };
  const pad = 0.45 * L;
  return {
    x1: Math.min(...pts.map((p) => p.x)) - pad, y1: Math.min(...pts.map((p) => p.y)) - pad,
    x2: Math.max(...pts.map((p) => p.x)) + pad, y2: Math.max(...pts.map((p) => p.y)) + pad,
  };
}

/** Room a structure drawn on a diagram keeps clear of, but those (by pathway and column) in `not`. */
interface Avoid { r: Rect; not: ReadonlySet<string> }

/** The box round some points. */
function boundsOf(at: readonly Vec[]): Rect {
  return { x1: minOf(at.map((p) => p.x)), y1: minOf(at.map((p) => p.y)), x2: maxOf(at.map((p) => p.x)), y2: maxOf(at.map((p) => p.y)) };
}

/** A drawn structure's box `b` with its repeat brackets in it and, with the drawing's label size `size`, their counts (n, 3), as they are drawn. */
function withBrackets(c: Contents, b: Rect, size?: number): Rect {
  const pairs = repeatPairsIn(c), at = new Map(c.shapes.map((s) => [s.id, s]));
  const counts = size === undefined ? [] : pairs.flatMap((g) => g.shapes).flatMap((id) => {
    const s = at.get(id);
    if (!s?.repeat) return [];
    const z = s.repeatLook?.size || 0.75 * size, w = arialWidth(s.repeat, z), p = repeatLabelPlace(s, z, w);
    return [{ x: p.x, y: p.y - 0.72 * z }, { x: p.x + w, y: p.y + 0.21 * z }];
  });
  return boundsOf([{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }, ...pairs.flatMap((g) => g.poly), ...counts]);
}

/**
 * Put a copy of a drawn structure (its atoms, bonds, text and repeat brackets) in the drawing, moved by (dx, dy). Call inside an edit.
 * `shapes`: all it put in, `brackets` those of them that are repeat brackets, `ids`: each stored atom's number to its copy's, `shapeIds` the same of its shapes.
 */
export function placeContents(doc: Doc, c: Contents, dx: number, dy: number, withShapes = false): { atoms: number[]; captions: number[]; shapes: number[]; brackets: number[]; ids: Map<number, number>; shapeIds: Map<number, number> } {
  const ids = new Map<number, number>(), shapeIds = new Map<number, number>();
  const out = { atoms: [] as number[], captions: [] as number[], shapes: [] as number[], brackets: [] as number[], ids, shapeIds };
  // (its AND and OR groups are its own, as a paste's are: two racemates both drawn &1 are two mixtures, not one)
  const groups = c.atoms.some((a) => a.enhStereo && a.enhStereo.type !== 'abs') ? enhancedGroupsFor(doc, c.atoms.map((a) => a.enhStereo)) : (_t: 'and' | 'or', g: number) => g;
  // multicentre points after the atoms they stand for
  for (const a of [...c.atoms.filter((x) => !x.multi), ...c.atoms.filter((x) => x.multi)]) {
    const { id, ...rest } = structuredClone(a);
    if (rest.multi) {
      rest.multi = rest.multi.map((k) => ids.get(k)).filter((k): k is number => k !== undefined);
      if (rest.multi.length < 2) continue;
    }
    // (a variable attachment's ring is the copy of its ring)
    if (rest.ringOf) {
      rest.ringOf = rest.ringOf.map((k) => ids.get(k)).filter((k): k is number => k !== undefined);
      if (rest.ringOf.length < 3) delete rest.ringOf;
    }
    if (rest.enhStereo && rest.enhStereo.type !== 'abs') rest.enhStereo = { ...rest.enhStereo, group: groups(rest.enhStereo.type, rest.enhStereo.group ?? 1) };
    delete rest.turnMorph;
    const n = doc.addAtom(a.x + dx, a.y + dy, a.z, { ...rest, x: a.x + dx, y: a.y + dy });
    ids.set(id, n.id);
    out.atoms.push(n.id);
  }
  // a turn step's hand pairing names the copies of its atoms
  for (const a of c.atoms) {
    const to = ids.get(a.id), m = a.turnMorph && turnMorphFor(a.turnMorph, (x) => ids.get(x));
    if (to !== undefined && m) doc.updateAtom(to, { turnMorph: m });
  }
  const bondIds = new Map<number, number>();
  for (const bd of c.bonds) {
    const a1 = ids.get(bd.a1), a2 = ids.get(bd.a2);
    if (a1 === undefined || a2 === undefined) continue;
    const { id: _id, ...rest } = structuredClone(bd);
    bondIds.set(bd.id, doc.addBond(a1, a2, bd.order, bd.display, { ...rest, a1, a2 }).id);
  }
  copyCrossing(doc, c.bonds, bondIds);
  for (const t of c.captions) {
    const { id: _id, attach: _at, ...rest } = structuredClone(t);
    out.captions.push(doc.addCaption({ ...rest, x: t.x + dx, y: t.y + dy }).id);
  }
  // (`withShapes`: the signs and dots stuck to the atoms, a salt's circled charges, on the copies;
  // one stuck to an atom not placed, or to none, is left out)
  if (withShapes) for (const sh of c.shapes) {
    const { id: _id, ...rest } = structuredClone(sh);
    if (!rest.pin) continue;
    const ref = rest.pin.ref.map((x) => ids.get(x));
    if (ref.some((x) => x === undefined)) continue;
    rest.pin = { ...rest.pin, ref: ref as number[], ...(rest.pin.was ? { was: { x: rest.pin.was.x + dx, y: rest.pin.was.y + dy } } : {}) };
    if (rest.poly) rest.poly = rest.poly.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    const id = doc.addShape({ ...rest, x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy }).id;
    out.shapes.push(id);
    shapeIds.set(sh.id, id);
  }
  // (its repeat brackets: without them CH3-[CH2]4-CH3 would be propane)
  const repeats = repeatBracketsIn(c);
  for (const sh of c.shapes) {
    if (!repeats.has(sh.id) || sh.pin) continue;
    const { id: _id, ...rest } = structuredClone(sh);
    const id = doc.addShape({ ...rest, x1: sh.x1 + dx, y1: sh.y1 + dy, x2: sh.x2 + dx, y2: sh.y2 + dy }).id;
    out.shapes.push(id);
    shapeIds.set(sh.id, id);
    out.brackets.push(id);
  }
  // (a copy's groups and orbitals are its own, as a paste's are: two items holding the same structure
  // would otherwise share a group number and an orbital number, and read as one orbital)
  if ([...out.atoms.map((id) => doc.atoms.get(id)), ...out.captions.map((id) => doc.captions.get(id)), ...out.shapes.map((id) => doc.shapes.get(id))].some((e) => e && ('orb' in e && e.orb ? true : e.grp !== undefined || ('bracketPair' in e && e.bracketPair !== undefined)))) {
    freshGroups(doc, { atoms: new Set(out.atoms), bonds: new Set(), captions: new Set(out.captions), arrows: new Set(), shapes: new Set(out.shapes) });
  }
  return out;
}

/** A drawn structure's separate molecules (atoms joined by its bonds), each as its atoms. */
export function drawnPieces(c: Pick<Contents, 'atoms' | 'bonds'>): Contents['atoms'][] {
  const up = new Map<number, number>(c.atoms.map((a) => [a.id, a.id]));
  const root = (x: number): number => {
    let r = x;
    while (up.get(r) !== r) r = up.get(r)!;
    up.set(x, r);
    return r;
  };
  for (const b of c.bonds) if (up.has(b.a1) && up.has(b.a2)) up.set(root(b.a1), root(b.a2));
  for (const a of c.atoms) if (a.multi) for (const m of a.multi) if (up.has(m)) up.set(root(a.id), root(m));
  const pieces = new Map<number, Contents['atoms']>();
  for (const a of c.atoms) {
    const r = root(a.id);
    const list = pieces.get(r);
    if (list) list.push(a); else pieces.set(r, [a]);
  }
  return [...pieces.values()];
}

/** The top left corner of the box round some atoms. */
function cornerOf(atoms: { x: number; y: number }[]): Vec {
  let x = Infinity, y = Infinity;
  for (const a of atoms) { if (a.x < x) x = a.x; if (a.y < y) y = a.y; }
  return { x, y };
}

/**
 * Tells, point by point (`k` is the point's column: its place among all the pathway's points, shown or not), whether a point
 * is the first of its species, kept for the pathways of one diagram. Points with the same column,
 * energy and name are one species, unless both have a structure drawn and those differ (two pathways
 * that drew a structure each for it). A structure drawn by hand always shows, wherever its pathway
 * comes; a point with none drawn is the species another point drew (whichever pathway is first), or
 * else the species an earlier point had a file geometry for, and not another copy of it.
 */
function speciesTracker(paths: { points: EnergyPoint[] }[], sigOf: (c: Contents) => string = speciesSig): (k: number, q: EnergyPoint) => boolean {
  const baseOf = (k: number, q: EnergyPoint) => `${k}|${q.g}|${q.label}`;
  const hasDrawn = (q: EnergyPoint) => !!q.drawn?.atoms.length;
  const drawnAt = new Set<string>();
  for (const p of paths) p.points.forEach((q, k) => { if (q.g !== null && isFinite(q.g) && hasDrawn(q)) drawnAt.add(baseOf(k, q)); });
  const seen = new Map<string, Set<string>>();
  return (k, q) => {
    const base = baseOf(k, q);
    const sig = hasDrawn(q) ? sigOf(q.drawn!) : '';
    const had = seen.get(base);
    if (!sig && drawnAt.has(base)) return false;
    if (!had) { seen.set(base, new Set([sig])); return true; }
    // (no structure drawn here: the species an earlier point had geometry for; a drawn one that differs is another)
    if (!sig || had.has(sig)) return false;
    had.add(sig);
    return true;
  };
}

/** The repeat groups of a stored structure. */
function repeatsIn(c: Pick<Contents, 'atoms' | 'bonds'> & { shapes?: Contents['shapes'] }): RepeatGroup[] {
  const brackets = c.shapes?.filter((s) => s.kind === 'bracket') ?? [];
  if (!brackets.some((s) => s.repeat)) return [];
  const d = new Doc();
  d.restoreContents(structuredClone({ atoms: c.atoms, bonds: c.bonds, captions: [], arrows: [], shapes: brackets }));
  return repeatGroups(d).filter((g) => g.inner.length);
}

/** Bond looks whose two ends are not alike (a wedge's narrow end, a dative bond's donor); every other look reads the same from either end. */
const DIRECTED = new Set(['wedge', 'hashWedge', 'hash', 'hollowWedge', 'wavyWedge', 'dative']);

/**
 * What makes one drawn structure another species than a second: its atoms (element, charge, isotope,
 * radical, label, the hydrogen mark on a ring fusion), which of them are one enhanced stereo group (abs, and each
 * AND or OR group, whatever its number: a copy on the diagram takes the next free one) and where they sit from its corner, and its bonds (order and look, a wedge's
 * direction), so ethane and ethene, or the two ways round a stereocenter, drawn on the same points
 * differ, and what its repeat brackets say and hold: CH3-[CH2]4-CH3 is not CH3-[CH2]6-CH3. With `labels` false
 * the labels and the brackets are left out (finding a structure in a drawing again: a file
 * may write OH for an oxygen left unlabeled).
 */
export function speciesSig(c: Pick<Contents, 'atoms' | 'bonds'> & { shapes?: Contents['shapes'] }, labels = true): string {
  if (!c.atoms.length) return '';
  const x0 = minOf(c.atoms.map((a) => a.x)), y0 = minOf(c.atoms.map((a) => a.y));
  // (the label is written with its length, so a ',' or '|' in it can't run into the next field)
  const key = (a: Contents['atoms'][number]) => `${a.z}:${a.charge ?? 0}:${a.isotope ?? 0}:${a.radical ?? ''}${a.hDot ? `.${a.hDot}` : ''}:${labels ? `${(a.label ?? '').length}=${a.label ?? ''}` : ''}:${Math.round((a.x - x0) * 10)}:${Math.round((a.y - y0) * 10)}`;
  const at = new Map(c.atoms.map((a) => [a.id, key(a)]));
  const bonds = c.bonds.flatMap((b) => {
    const p = at.get(b.a1), q = at.get(b.a2);
    if (p === undefined || q === undefined) return [];
    const ends = !DIRECTED.has(b.display) && p > q ? `${q}>${p}` : `${p}>${q}`;
    return [`${ends}:${b.order}:${b.display}`];
  });
  const repeats = labels ? repeatsIn(c).map((g) => `${g.text.length}=${g.text}:${g.inner.map((id) => at.get(id)).sort().join(',')}`) : [];
  const stereo = enhancedCenters(c.atoms).map(({ type, atoms }) => `${type}=${atoms.map((a) => at.get(a.id)!).sort().join(',')}`).sort();
  return [...at.values()].sort().join(',') + '|' + bonds.sort().join(',') + (stereo.length ? `|~${stereo.join('~')}` : '') + (repeats.length ? '|' + repeats.sort().join('|') : '');
}

/** How near (points) an atom must sit to where a structure's stored atom was drawn to be that atom. */
const SAME_PLACE = 0.06;

/** A structure of fewer atoms than this is found by most of its atoms only right where it was drawn (review of #1405). */
const SMALL_SPECIES = 4;

/** At most this many stored and diagram atom pairs are tried for a structure with no known place (a huge one stays as it is). */
const MOST_PAIRS = 200000;

/**
 * The structures on the diagram (`frags`, of those not yet taken) that are a species' stored structure `c` with
 * atoms changed by hand: the shift `off` from the stored atoms to the diagram that puts most of them (at least
 * half) on an atom of the same element and at least two on an atom, at a place `near` accepts (`bb`: the stored
 * structure's box; `far`: how far that is from where the species is drawn, in points; `L`: the bond length);
 * the structures holding those atoms (and a piece of it moved whole a little by hand); and each of their atoms
 * to the stored atom it is (by place and element; by place, an element changed; by its piece, one moved; or by
 * the atoms it is bonded to, one moved), or to null (one added by hand). Null when none is.
 * `spot`: the shift that puts the stored structure where the last drawing put it, when known: then only shifts
 * within half a bond length of it count, whatever its size, so a structure put on by hand in its column (with
 * more atoms of its elements than the edited species has left) stays as it is, and a species of two atoms with
 * one of them moved or deleted is found by the other, right where it was drawn (outside review of #1287).
 * A structure of one atom is never found so (any atom of its element would be it), and without `spot` a small one
 * only within half a bond length of where it is drawn, so a structure put on by hand in its column stays (review of #1405).
 */
function byMostAtoms<F extends { atoms: number[]; first: number; sig: string; corner: Vec }>(doc: Doc, c: Contents, frags: F[], bb: Rect, L: number,
  near: (off: Vec, bb: Rect) => boolean, far: (off: Vec, bb: Rect) => number, spot?: Vec)
  : { off: Vec; found: F[]; map: Map<number, number | null>; n: number; far: number } | null {
  const stored = c.atoms.filter((a) => !a.multi);
  if (stored.length < 2 || !frags.length) return null;
  const small = stored.length < SMALL_SPECIES;
  const live = frags.flatMap((g) => g.atoms.map((x) => ({ x, a: doc.atoms.get(x)!, g }))).filter((l) => l.a && !l.a.multi);
  // (the atoms on the diagram by where they sit, to a grid of SAME_PLACE, for the count of each shift)
  const cell = (x: number, y: number) => `${Math.round(x / SAME_PLACE)},${Math.round(y / SAME_PLACE)}`;
  const grid = new Map<string, typeof live>();
  for (const l of live) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
    const key = cell(l.a.x + dx * SAME_PLACE, l.a.y + dy * SAME_PLACE);
    const list = grid.get(key);
    if (list) list.push(l); else grid.set(key, [l]);
  }
  const at = (x: number, y: number, z?: number) => (grid.get(cell(x, y)) ?? []).find((l) => (z === undefined || l.a.z === z) && Math.abs(l.a.x - x) < SAME_PLACE && Math.abs(l.a.y - y) < SAME_PLACE);
  const need = Math.ceil(stored.length / 2);
  // (each shift that puts a stored atom on an atom of its element, at the species' place: those nearest where it
  // is drawn counted first, at most 4000 of them. With `spot`, only the atoms near each stored atom's drawn place
  // are looked at, from a grid of bond lengths, so a structure of thousands of atoms isn't tried pair by pair)
  const reach = 0.5 * L;
  const tried = new Set<string>();
  const shifts: { off: Vec; f: number }[] = [];
  const consider = (s0: Contents['atoms'][number], l: (typeof live)[number]): void => {
    if (l.a.z !== s0.z) return;
    const off = { x: l.a.x - s0.x, y: l.a.y - s0.y };
    const f = spot ? Math.hypot(off.x - spot.x, off.y - spot.y) : far(off, bb);
    if ((spot || small) && f > reach) return;
    if (!near(off, bb)) return;
    const key = cell(off.x, off.y);
    if (tried.has(key)) return;
    tried.add(key);
    shifts.push({ off, f });
  };
  if (spot) {
    const coarse = new Map<string, typeof live>();
    const box = (x: number, y: number) => `${Math.floor(x / L)},${Math.floor(y / L)}`;
    for (const l of live) { const key = box(l.a.x, l.a.y); const list = coarse.get(key); if (list) list.push(l); else coarse.set(key, [l]); }
    for (const s0 of stored) {
      const tx = s0.x + spot.x, ty = s0.y + spot.y;
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const l of coarse.get(box(tx + dx * L, ty + dy * L)) ?? []) consider(s0, l);
    }
  } else {
    let pairs = 0;
    pairsLoop: for (const s0 of stored) for (const l of live) { if (++pairs > MOST_PAIRS) break pairsLoop; consider(s0, l); }
  }
  shifts.sort((p, q) => p.f - q.f);
  let best: { off: Vec; n: number; far: number } | null = null;
  for (const { off, f } of shifts.slice(0, 4000)) {
    let n = 0, placed = 0;
    for (const a of stored) {
      if (at(a.x + off.x, a.y + off.y, a.z)) { n++; placed++; } else if (at(a.x + off.x, a.y + off.y)) placed++;
    }
    // (the most atoms in place; of shifts that place as many, the one nearest where the species was drawn. A species
    // of two atoms with one moved or deleted: the other, right where it was drawn)
    const enough = placed >= 2 || (stored.length === 2 && !!spot && f < SAME_PLACE);
    if (n >= need && enough && (!best || n > best.n)) best = { off, n, far: f };
  }
  if (!best) return null;
  const { off } = best;
  // the stored atoms matched: by place and element, then by place (an element changed)
  const map = new Map<number, number | null>(), taken = new Set<number>();
  const take = (a: Contents['atoms'][number], l: (typeof live)[number] | undefined) => { if (l && !taken.has(l.x)) { map.set(l.x, a.id); taken.add(l.x); } };
  for (const a of stored) take(a, at(a.x + off.x, a.y + off.y, a.z));
  // (with the structures holding an atom at a stored atom's place whose element was changed: a separate ion or
  // piece of it with every atom's element changed, Cl made Br beside Na, is the species' too; outside review of #1287)
  const here = new Set(stored.flatMap((a) => { const l = at(a.x + off.x, a.y + off.y); return l ? [l.x] : []; }));
  const found = frags.filter((g) => g.atoms.some((x) => taken.has(x) || here.has(x)));
  const inFound = new Set(found.flatMap((g) => g.atoms));
  const tookIds = new Set([...map.values()]);
  for (const a of stored) if (!tookIds.has(a.id)) { const l = at(a.x + off.x, a.y + off.y); if (l && inFound.has(l.x)) take(a, l); }
  // then a separate piece of it none of whose atoms is in place, moved whole by hand (up to 3 bond lengths): the
  // structure left with its atoms where they sit from each other, nearest where it was (review of #1405)
  const matchedIds = new Set([...map.values()]);
  for (const piece of drawnPieces(c)) {
    const own = piece.filter((a) => !a.multi);
    if (!own.length || own.some((a) => matchedIds.has(a.id))) continue;
    // (its fingerprint with its multicentre points, as the diagram's structures' are: a piece holding one is found)
    const sig = drawnSig(piece), corner = cornerOf(piece);
    let pick: { g: F; d: number } | null = null;
    for (const g of frags) {
      if (found.includes(g) || g.sig !== sig) continue;
      const po = { x: g.corner.x - corner.x, y: g.corner.y - corner.y };
      const d = Math.hypot(po.x - off.x, po.y - off.y);
      if (d <= 3 * L && (!pick || d < pick.d)) pick = { g, d };
    }
    if (!pick) continue;
    for (const [x, id] of pairBySpot(doc, pick.g.atoms, pick.g.corner, piece, c.bonds)) { map.set(x, id); taken.add(x); matchedIds.add(id); }
    found.push(pick.g);
    for (const x of pick.g.atoms) inFound.add(x);
  }
  // then by its bonds (an atom moved): the one atom not yet matched bonded to every matched atom the stored one is bonded to
  // (each stored atom to its copy found so far, kept up to date, and each stored atom's bonded atoms: not worked out
  // again for each atom, which a structure of thousands of atoms would take long over; outside review of #1287)
  const toLive = () => new Map([...map].filter(([, id]) => id !== null).map(([x, id]) => [id!, x] as const));
  const back = toLive();
  const bonded = new Map<number, number[]>();
  for (const b of c.bonds) { for (const [p, q] of [[b.a1, b.a2], [b.a2, b.a1]]) { const list = bonded.get(p); if (list) list.push(q); else bonded.set(p, [q]); } }
  for (const a of stored) {
    if (back.has(a.id)) continue;
    const nb = (bonded.get(a.id) ?? []).map((id) => back.get(id)).filter((x): x is number => x !== undefined);
    if (!nb.length) continue;
    const cands = [...inFound].filter((x) => !taken.has(x) && !doc.atoms.get(x)?.multi && nb.every((y) => [...(doc.adj.get(x) ?? [])].some((b) => { const bd = doc.bonds.get(b); return !!bd && (bd.a1 === y || bd.a2 === y); })));
    if (cands.length === 1) { take(a, live.find((l) => l.x === cands[0])); if (taken.has(cands[0])) back.set(a.id, cands[0]); }
  }
  // (multicentre points by the atoms they stand for: matched with their stored ones where those name the same atoms)
  for (const x of inFound) {
    const m = doc.atoms.get(x);
    if (!m?.multi || taken.has(x)) continue;
    const ids = m.multi.map((y) => map.get(y)).filter((id): id is number => id !== undefined && id !== null).sort((p, q) => p - q).join();
    const own = c.atoms.find((a) => a.multi && !back.has(a.id) && [...a.multi].sort((p, q) => p - q).join() === ids);
    if (own) { map.set(x, own.id); taken.add(x); back.set(own.id, x); }
  }
  // the rest, added by hand
  for (const x of inFound) if (!map.has(x)) map.set(x, null);
  return { off, found, map, n: best.n, far: best.far };
}

/**
 * What of an atom and a bond is not taken as it now is on the diagram: where it is, the numbers placing it
 * gave it (put back by ownNumbers and the group maps), and a turn step's pairing. Everything else is, also
 * a setting added to Atom or Bond later: what was changed by hand must never go when the diagram is redrawn.
 */
const ATOM_OWN: ReadonlySet<string> = new Set<keyof Atom>(['id', 'x', 'y', 'grp', 'grpPath', 'multi', 'ringOf', 'enhStereo', 'turnMorph']);
const BOND_OWN: ReadonlySet<string> = new Set<keyof Bond>(['id', 'a1', 'a2', 'crossing']);

/** `stored` with every setting of its copy on the diagram but its own (`own`): itself when they are the same. */
function asLive<T extends object>(stored: T, live: T, own: ReadonlySet<string>): T {
  // (0, false, '' and null read as not set; numbers to a thousandth, as files keep them)
  const flat = (v: unknown): string => (v ? JSON.stringify(v, (_k, x: unknown) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : x)) : '');
  const was = stored as Record<string, unknown>, now = live as Record<string, unknown>;
  // (a size of 1 is the drawing's own; what a label stands for, as ChemDraw keeps it, goes with a changed label only)
  const set = (k: string, v: unknown): string => (k === 's' && v === 1 ? '' : flat(v));
  const other = [...new Set([...Object.keys(stored), ...Object.keys(live)])].filter((k) => !own.has(k) && set(k, was[k]) !== set(k, now[k]));
  if (!other.includes('label')) other.splice(0, other.length, ...other.filter((k) => k !== 'cdxInner'));
  if (!other.length) return stored;
  const out: Record<string, unknown> = { ...was };
  for (const k of other) { if (now[k] === undefined) delete out[k]; else out[k] = structuredClone(now[k]); }
  return out as T;
}

/**
 * The atoms of stored structure `c` as the diagram now has them (`toDrawn`: each atom there to its stored atom's
 * number, a new number for one added; `off`: the shift from the stored structure to the diagram): a stored atom
 * kept as it was where its copy is as drawn, else as its copy now is; an atom added there added; one deleted there gone.
 */
function atomsAsEdited(doc: Doc, c: Contents, toDrawn: Map<number, number>, off: Vec, grps: Map<number, number>): Contents['atoms'] {
  const was = new Map(c.atoms.map((a) => [a.id, a] as const));
  const near = (p: number, q: number) => Math.abs(p - q) < 0.01;
  // (`grps`, filled here: each group number the canvas gave the atoms to the stored structure's own, by the stored
  // atom each is, or a new one beside them; so an edited atom stays in its group with those kept as stored, not in
  // a group of its own; outside review of #1287)
  const used = new Set<number>();
  for (const [x, id] of toDrawn) {
    const g = doc.atoms.get(x)?.grp, mine = was.get(id)?.grp;
    if (g !== undefined && mine !== undefined && !grps.has(g) && !used.has(mine)) { grps.set(g, mine); used.add(mine); }
  }
  let nextGrp = 1 + maxOf([0, ...c.atoms.map((a) => a.grp ?? 0), ...c.shapes.map((sh) => sh.grp ?? 0), ...c.captions.map((t) => t.grp ?? 0)]);
  const grpOf = (g: number): number => { let n = grps.get(g); if (n === undefined) grps.set(g, (n = nextGrp++)); return n; };
  return [...toDrawn].flatMap(([x, id]) => {
    const live = doc.atoms.get(x);
    if (!live) return [];
    const a = was.get(id);
    if (a && a.z === live.z && near(a.x + off.x, live.x) && near(a.y + off.y, live.y) && asLive(a, live, ATOM_OWN) === a) return [a];
    const { id: _id, turnMorph: _t, grp, ...rest } = structuredClone(live);
    // (its stereo group, and the atoms a multicentre point names: ownNumbers)
    return [{ ...rest, id, x: live.x - off.x, y: live.y - off.y, ...(grp !== undefined ? { grp: grpOf(grp) } : {}), ...(a?.turnMorph ? { turnMorph: a.turnMorph } : {}) } as Contents['atoms'][number]];
  });
}

/**
 * The way back of placeContents' renumbering, for the atoms and bonds a species is to be stored with: the AND and OR
 * groups, the atoms a multicentre point stands for and its ring, and the bonds a bond crosses, all as they are on the
 * diagram now, in the stored structure `c`'s own numbers (`toDrawn`: each atom there to its stored atom's number).
 */
function ownNumbers(doc: Doc, c: Contents, atoms: Contents['atoms'], bonds: Contents['bonds'], toDrawn: ReadonlyMap<number, number>): { atoms: Contents['atoms']; bonds: Contents['bonds']; changed: boolean } {
  const was = new Map(c.atoms.map((a) => [a.id, a] as const));
  const live = new Map<number, Atom>();
  for (const [x, id] of toDrawn) { const a = doc.atoms.get(x); if (a) live.set(id, a); }
  // each group there to the stored one most of its atoms were in (of as many, the one of the same number), and one
  // that is new, or split off by hand, to its own number, or the next one free
  const groups = { and: new Map<number, number>(), or: new Map<number, number>() };
  for (const type of ['and', 'or'] as const) {
    const used = new Set<number>(), pairs = new Map<string, { from: number; to: number; n: number }>();
    for (const a of c.atoms) {
      if (a.enhStereo?.type !== type) continue;
      const to = a.enhStereo.group ?? 1, e = live.get(a.id)?.enhStereo;
      used.add(to);
      if (e?.type !== type) continue;
      const from = e.group ?? 1, key = `${from},${to}`, had = pairs.get(key);
      if (had) had.n++; else pairs.set(key, { from, to, n: 1 });
    }
    const map = groups[type], taken = new Set<number>();
    for (const { from, to } of [...pairs.values()].sort((p, q) => q.n - p.n || Number(q.from === q.to) - Number(p.from === p.to))) {
      if (!map.has(from) && !taken.has(to)) { map.set(from, to); taken.add(to); }
    }
    for (const a of live.values()) {
      if (a.enhStereo?.type !== type || map.has(a.enhStereo.group ?? 1)) continue;
      const from = a.enhStereo.group ?? 1;
      let to = from;
      if (used.has(to)) for (to = 1; used.has(to); to++);
      used.add(to);
      map.set(from, to);
    }
  }
  // (a diagram drawn before its copies named their own atoms and bonds still has the stored numbers there: then the
  // stored ones are right, less any gone since)
  const back = (list: number[], stored: number[] | undefined, map: ReadonlyMap<number, number>, kept: ReadonlySet<number>): number[] =>
    (stored && (list.join() === stored.join() || !list.every((x) => map.has(x))) ? stored : list.map((x) => map.get(x))).filter((x): x is number => x !== undefined && kept.has(x));
  let changed = false;
  const kept = new Set(atoms.map((a) => a.id));
  const outAtoms = atoms.map((a) => {
    const now = live.get(a.id);
    if (!now) return a;
    const e = now.enhStereo;
    const enhStereo = e && e.type !== 'abs' ? { ...e, group: groups[e.type].get(e.group ?? 1)! } : e;
    const multi = now.multi && back(now.multi, undefined, toDrawn, kept);
    const ring = now.ringOf && back(now.ringOf, was.get(a.id)?.ringOf, toDrawn, kept), ringOf = ring && ring.length > 2 ? ring : undefined;
    if ((enhStereo ? enhancedText(enhStereo) : '') === (a.enhStereo ? enhancedText(a.enhStereo) : '') && multi?.join() === a.multi?.join() && ringOf?.join() === a.ringOf?.join()) return a;
    changed = true;
    const { enhStereo: _e, multi: _m, ringOf: _r, ...rest } = a;
    return { ...rest, ...(enhStereo ? { enhStereo } : {}), ...(multi ? { multi } : {}), ...(ringOf ? { ringOf } : {}) };
  });
  if (bonds === c.bonds) return { atoms: outAtoms, bonds, changed };
  const at = new Map<string, Bond>(bonds.flatMap((b) => [[`${b.a1},${b.a2}`, b], [`${b.a2},${b.a1}`, b]] as const));
  const ids = new Map<number, number>(), liveBond = new Map<number, Bond>();
  for (const x of toDrawn.keys()) for (const id of doc.adj.get(x) ?? []) {
    const bd = doc.bonds.get(id), b = bd && at.get(`${toDrawn.get(bd.a1)},${toDrawn.get(bd.a2)}`);
    if (b) { ids.set(id, b.id); liveBond.set(b.id, bd!); }
  }
  const wasBond = new Map(c.bonds.map((b) => [b.id, b] as const)), keptBonds = new Set(bonds.map((b) => b.id));
  return { atoms: outAtoms, changed, bonds: bonds.map((b) => {
    const list = liveBond.get(b.id)?.crossing;
    const crossing = list ? back(list, wasBond.get(b.id)?.crossing, ids, keptBonds) : [];
    const { crossing: _c, ...rest } = b;
    return crossing.length ? { ...rest, crossing } : rest;
  }) };
}

/**
 * An atom's part of a drawn structure's fingerprint: its element and where it sits from `from`. Not its
 * charge: a circled charge put on by hand changes its atom's, and the structure is still the one drawn there.
 */
function drawnKey(a: { x: number; y: number; z: number }, from: Vec): string {
  return `${a.z}:${Math.round((a.x - from.x) * 10)}:${Math.round((a.y - from.y) * 10)}`;
}

/**
 * The atoms `xs` of a structure on the diagram (its corner at `from`), each with the number of the stored atom of `piece` it
 * is a copy of: the one of its element at its place. Atoms on one spot, two variable attachments of a ring, go by what
 * they hold: the atoms each is bonded to, then those it stands for; of as many, in the order placeContents drew them.
 */
function pairBySpot(doc: Doc, xs: number[], from: Vec, piece: Contents['atoms'], bonds: Contents['bonds']): Map<number, number> {
  const corner = cornerOf(piece), out = new Map<number, number>();
  const mine = new Map(piece.map((a) => [a.id, a] as const));
  const spots = new Map<string, { stored: Contents['atoms']; live: number[] }>();
  for (const a of [...piece.filter((x) => !x.multi), ...piece.filter((x) => x.multi)]) {
    const key = drawnKey(a, corner), spot = spots.get(key);
    if (spot) spot.stored.push(a); else spots.set(key, { stored: [a], live: [] });
  }
  for (const x of [...xs].sort((p, q) => p - q)) spots.get(drawnKey(doc.atoms.get(x)!, from))?.live.push(x);
  // (looked up only where atoms share a spot: a species of thousands of pieces has none)
  let joined: Map<number, number[]> | undefined;
  const bondsOf = (): Map<number, number[]> => {
    const to = new Map<number, number[]>();
    for (const b of bonds) for (const [p, q] of [[b.a1, b.a2], [b.a2, b.a1]]) { const l = to.get(p); if (l) l.push(q); else to.set(p, [q]); }
    return to;
  };
  const keys = (ats: ({ x: number; y: number; z: number } | undefined)[], at: Vec) => ats.map((a) => (a ? drawnKey(a, at) : '')).sort().join();
  for (const { stored, live } of spots.values()) {
    if (stored.length < 2) { if (live.length) out.set(live[0], stored[0].id); continue; }
    const next = (joined ??= bondsOf());
    const was = stored.map((a) => [keys((next.get(a.id) ?? []).map((id) => mine.get(id)), corner), keys((a.multi ?? []).map((m) => mine.get(m)), corner)]);
    const now = live.map((x) => [
      keys([...(doc.adj.get(x) ?? [])].flatMap((id) => { const b = doc.bonds.get(id); return b ? [doc.atoms.get(b.a1 === x ? b.a2 : b.a1)] : []; }), from),
      keys((doc.atoms.get(x)!.multi ?? []).map((m) => doc.atoms.get(m)), from),
    ]);
    // the most alike first (both keys, the bonded atoms, those it stands for, any), in number order: each takes the
    // first stored atom left that says the same, so many atoms on one spot aren't all compared with each other
    const took = new Set<number>();
    for (const say of [(k: string[]) => k.join('|'), (k: string[]) => k[0], (k: string[]) => k[1], () => '']) {
      const left = new Map<string, number[]>();
      stored.forEach((a, k) => { if (took.has(a.id)) return; const w = say(was[k]), l = left.get(w); if (l) l.push(a.id); else left.set(w, [a.id]); });
      for (const l of left.values()) l.reverse();
      live.forEach((x, i) => {
        const id = out.has(x) ? undefined : left.get(say(now[i]))?.pop();
        if (id !== undefined) { out.set(x, id); took.add(id); }
      });
    }
  }
  return out;
}

/** A drawn structure's fingerprint wherever it is put: its atoms and where they sit from its corner (so it is found again to be drawn anew). */
export function drawnSig(atoms: { x: number; y: number; z: number }[]): string {
  if (!atoms.length) return '';
  const x0 = minOf(atoms.map((a) => a.x)), y0 = minOf(atoms.map((a) => a.y));
  // (not labels: a file may write OH for an oxygen we leave unlabelled)
  return atoms.map((a) => drawnKey(a, { x: x0, y: y0 })).sort().join(',');
}
