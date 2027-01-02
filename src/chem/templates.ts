// Ready-made structures (ring systems, heterocycles, amino acids, sugars) and how they are put
// into a drawing: on their own, fused onto a bond, or joined to an atom. The shapes are made by
// scripts/make-templates.mjs, with a bond length of 1 and the middle at (0, 0).

import { layerByDepth } from './crossing';
import data from './templates.json';
import conformerData from './conformers.json';
import metalData from './metal-templates.json';
import ligandData from './ligand-library.json';
import { Doc, enhancedGroupsFor, isMetalAtom, outsideValence, radicalElectrons, type Atom, type Bond, type BondDisplay, type EnhancedStereo } from '../model';
import { mirrorRule, possibleStereocentres, turnedHDot } from './stereo';
import { atomDrawn, atomPickable } from '../editor/frames';
import { Vec, add, sub, mul, dot, norm, dist, angleOf, DEG } from '../geom';
import { elementNumber, implicitHydrogens, isMetal, SYMBOLS } from './elements';
import { atomAt, MERGE_FRACTION } from './chemgeom';
import { circledRingsThroughBond, circleRing, takesBonds } from './aromatic';
import { bondHapto } from './hapto';
import { atomLabelGraph } from './labels';
import { inRing } from './engine-guard';
import { labelBridge, shownTurned } from './diatomic-bridge';
import { endOfBond, keepLabelEnds, sayOnly } from './label-ends';

/**
 * x, y, element, then charge and a text label (such as CH2OH) when there is one, then the atom's
 * isotope (mass number), radical, H-Dot or H-Dash and enhanced stereo when it has any (a saved
 * template keeps a ¹³C, a radical dot, a ring-fusion H mark or an &1 label).
 */
export type TemplateAtom = [number, number, string, number?, string?, TemplateAtomMore?];
/**
 * An atom's isotope, radical, ring-fusion H mark (H-Dot or H-Dash), enhanced stereo and, for a
 * contracted label, the group it stands for (its SMILES, Atom.group), kept in a template. For a label from a ChemDraw file
 * `file` (Atom.fileLabel), 'rule' when its hydrogens are the valence rule's (Atom.hByRule too).
 */
export interface TemplateAtomMore { iso?: number; rad?: 'singlet' | 'doublet' | 'triplet'; hd?: 'dot' | 'dash'; es?: EnhancedStereo; grp?: string; file?: 'shown' | 'rule'; just?: 'left' | 'right' }
const RADICALS = ['singlet', 'doublet', 'triplet'] as const;
/** Whether every branch "(" and ring bond number in a SMILES is closed again. */
function closed(smiles: string): boolean {
  let deep = 0;
  const rings = new Set<string>();
  for (const [t] of smiles.replace(/\[[^[\]]*\]/g, '*').matchAll(/%\d\d|[()\d]/g)) {
    if (t === '(') deep++;
    else if (t === ')') { if (--deep < 0) return false; }
    else { const n = String(Number(t.replace('%', ''))); if (!rings.delete(n)) rings.add(n); }
  }
  return !deep && !rings.size;
}
/**
 * Whether a kept group is a structure Chemweave reads (a hand-edited settings file may hold any text there):
 * one that isn't would hide what the label itself stands for, so the label is read as typed instead.
 */
function groupReads(grp: unknown): grp is string {
  // (SMILES written with its own symbols only, OpenSMILES 3.1 to 3.4: the reader passes over any other letter)
  // (and every branch and ring it opens closed again: the reader takes an unclosed one as if it were)
  if (typeof grp !== 'string' || !closed(grp) || !/^(?:Cl|Br|[BCNOPSFIbcnops*]|\[[^[\]]+\]|[-=#$:.()/\\]|\d|%\d\d)+$/.test(grp)) return false;
  try { return !!atomLabelGraph({ group: grp }); } catch { return false; }
}
/** The group a template atom's contracted label stands for (its SMILES), when it is one Chemweave reads. */
export function templateGroupOf(more: TemplateAtomMore | undefined): string | undefined {
  return moreOf(more).group;
}
/** A template atom's extras as atom fields, leaving out anything that isn't one (a settings file edited by hand). */
export function moreOf(m: unknown): { isotope?: number; radical?: TemplateAtomMore['rad']; hDot?: 'dot' | 'dash'; enhStereo?: EnhancedStereo; group?: string; fileLabel?: boolean; hByRule?: boolean; just?: 'left' | 'right' } {
  if (!m || typeof m !== 'object') return {};
  const { iso, rad, hd, es, grp, file, just } = m as TemplateAtomMore;
  const esOk = !!es && typeof es === 'object' && (es.type === 'abs' || ((es.type === 'and' || es.type === 'or') && (es.group === undefined || (Number.isInteger(es.group) && es.group > 0))));
  return {
    ...(Number.isInteger(iso) && iso! > 0 ? { isotope: iso } : {}), ...(RADICALS.includes(rad as never) ? { radical: rad } : {}),
    ...(hd === 'dot' || hd === 'dash' ? { hDot: hd } : {}),
    ...(esOk ? { enhStereo: es!.type === 'abs' ? { type: 'abs' as const } : { type: es!.type, ...(es!.group !== undefined ? { group: es!.group } : {}) } } : {}),
    ...(groupReads(grp) ? { group: grp } : {}),
    ...(file === 'shown' || file === 'rule' ? { fileLabel: true } : {}), ...(file === 'rule' ? { hByRule: true } : {}),
    ...(just === 'left' || just === 'right' ? { just } : {}),
  };
}
/** The way a label between two bonds runs in a template, where that isn't the way it would by itself: also that of a centered one, as a template has no such labels. */
function justOf(doc: Doc, a: Atom, index: ReadonlyMap<number, number>): { just?: 'left' | 'right' } {
  if (a.just === 'left' || a.just === 'right') return { just: a.just };
  // (by the bonds the template has: not a hydrogen bond to something left out)
  const part = new Doc(), was = shownTurned(doc, a);
  part.bulk(() => {
    for (const x of [a, ...doc.neighbors(a.id)]) if (index.has(x.id) && !part.atoms.has(x.id)) part.addAtom(x.x, x.y, x.z, { ...structuredClone(x), ...(x === a ? { centred: undefined, stacked: undefined } : {}) });
    for (const bid of doc.adj.get(a.id) ?? []) { const b = doc.bonds.get(bid)!; if (index.has(b.a1) && index.has(b.a2)) part.addBond(b.a1, b.a2, b.order, b.display, structuredClone(b)); }
  });
  return shownTurned(part, part.atoms.get(a.id)!) === was ? {} : { just: was ? 'left' : 'right' };
}
/** A template atom's enhanced stereo, when it is one Chemweave reads (a hand-edited settings file's other values are not). */
export function templateEnhStereo(more: TemplateAtomMore | undefined): EnhancedStereo | undefined {
  return moreOf(more).enhStereo;
}
/** A template atom's H-Dot or H-Dash as placed: turned over (dot for dash) when the template is placed as its mirror image, so it is the same molecule. */
export function placedHDot(more: TemplateAtomMore | undefined, mirror: boolean): 'dot' | 'dash' | undefined {
  const hd = moreOf(more).hDot;
  return hd && mirror ? turnedHDot(hd) : hd;
}
/** The two atoms, the bond order, and how it is drawn when not plain. */
export type TemplateBond = [number, number, number, BondDisplay?];

export interface Template {
  id: string;
  name: string;
  /** 'own': saved by the person (Chemistry > Nicknames and Templates > Save as Template). */
  group: TemplateGroup;
  atoms: TemplateAtom[];
  bonds: TemplateBond[];
  /** The atom put on (or joined to) an atom that is clicked. */
  attach: number;
  /** The bond laid along a bond that is clicked; none for templates without rings. */
  fuse?: [number, number];
  /** 'bond': joined to a clicked atom by a new bond rather than sharing it. */
  join?: 'bond';
  /**
   * Depth of each atom, towards the viewer, for shapes drawn in perspective (conformers): the
   * template is the flat shadow of a real 3-D shape, and fusing onto it works in 3-D (fuse3d.ts).
   */
  z?: number[];
  /**
   * The 3-D shape (bond length 1) of a template drawn the textbook way, which is no true shadow
   * of it (a chair's bonds all drawn one length, axial bonds upright): fuse3d.ts fuses with this.
   */
  xyz?: [number, number, number][];
  /** Rings (atom indexes in order) drawn aromatic with a circle. */
  circle?: number[][];
  /** Aromatic bonds (by index, of those outside a circled ring) drawn as one line (Bond.plain). */
  plain?: number[];
  /** Lines and circles that go with it (a Newman projection's circle and back bonds): kind, then x1, y1, x2, y2. */
  shapes?: TemplateShape[];
  /** Hapto (η) bonds: the metal, the atoms it is bonded to the middle of (a Cp ring, a C=C), and how the bond is drawn when not plain. */
  hapto?: TemplateHapto[];
  /**
   * Variable attachments (a group on any atom of a ring): the group's atom, the ring atoms it may be
   * on, the ring its point sits in the middle of (or just those atoms), how the bond is drawn when not
   * plain, and, for groups that share one point (only one of them on any ring atom), that point's
   * number, the same for each of them (null for none, when an order follows), then the bond's order
   * when it is not single (an =O on any ring atom).
   */
  variable?: TemplateVariable[];
  /** The attach atom is a stand-in for a metal (a ligand on M): put on a clicked atom, never joined to it by a bond. */
  onMetal?: boolean;
  /**
   * Drawn in perspective with up meaning up (ferrocenyl): put on a clicked atom without being
   * turned, only flipped left to right to face the other way.
   */
  upright?: boolean;
  /**
   * Attachment points (a group's pictures in the Knowledge Base): these atoms are not drawn, and a
   * wavy line crosses the bond to each one where the group joins the rest of a molecule.
   */
  stubs?: number[];
  /** Atoms (their labels) and bonds drawn in a color of their own: the Knowledge Base's acidic hydrogen. */
  highlight?: { atoms: number[]; bonds: number[]; color: string };
  /**
   * Bonds that meet a later character of a label (Bond.beginAttach and endAttach: the last CH2 of
   * NH2CH2CH2): the bond's index, then the character at its first and its second atom (0: the first).
   */
  joins?: [number, number, number][];
  /** Which end of a label between two bonds a bond is at (Bond.beginEnd and endEnd): the bond's index, then what its first and its second atom's end says ('': nothing). */
  ends?: [number, string, string][];
}

export type TemplateHapto = [number, number[], BondDisplay?];
export type TemplateVariable = [number, number[], number[], BondDisplay?, (number | null)?, number?];

export type TemplateShape = ['line' | 'oval', number, number, number, number];

export type TemplateGroup = 'rings' | 'heterocycles' | 'amino' | 'sugars' | 'own'
  | 'conformers' | 'fused' | 'projections' | 'stereo' | 'bicyclics' | 'cycloalkanes' | 'aromatics' | 'perspective'
  | 'geometries' | 'organometallic' | 'metallocenes' | 'ligands' | 'nucleic'
  /** In the Ligand Library (Chemistry > Ligand Library) but not on the Ligands palette. */
  | 'ligand-lib';

export const TEMPLATES = [...(data as Template[]), ...(conformerData as Template[]), ...(metalData as Template[]), ...(ligandData.templates as Template[])];
const BY_ID = new Map(TEMPLATES.map((t) => [t.id, t]));
/** Old ids of templates that were in the list a second time (the bicyclo[4.4.0] and [4.3.0] rings), with the ids they have now. */
export const OLD_TEMPLATE_IDS: readonly (readonly [string, string])[] = [['bicyclo440', 'cis-decalin'], ['bicyclo440-trans', 'trans-decalin'], ['bicyclo430', 'cis-hydrindane'], ['bicyclo430-trans', 'trans-hydrindane']];
/** The same as tool names: a toolbox saved with an old one gets the new one. */
export const RENAMED_TOOLS: ReadonlyMap<string, string> = new Map(OLD_TEMPLATE_IDS.map(([id, now]) => [`tpl-${id}`, `tpl-${now}`]));
for (const [id, now] of OLD_TEMPLATE_IDS) {
  const t = BY_ID.get(now);
  if (t) BY_ID.set(id, t);
}
export const templateById = (id: string): Template | undefined => BY_ID.get(id);

/** The person's own templates, in the order they were saved. */
let OWN: Template[] = [];
export const ownTemplates = (): Template[] => OWN;

/** Use these as the person's own templates (replacing any before). */
export function setOwnTemplates(list: Template[]): void {
  for (const t of OWN) BY_ID.delete(t.id);
  OWN = list.filter((t) => !TEMPLATES.some((b) => b.id === t.id));
  for (const t of OWN) BY_ID.set(t.id, t);
}

/** Every way a bond is drawn (model.ts BondDisplay), for checking a template read from the settings file. */
const BOND_DISPLAYS = new Set<unknown>(['solid', 'wedge', 'hashWedge', 'hash', 'bold', 'dash', 'wavy', 'dative', 'hollowWedge', 'wavyWedge', 'hydrogen', 'ionic'] satisfies BondDisplay[]);

/** The bond orders the drawing has (model.ts Bond.order, and PARTIAL), for a variable attachment's order read from the settings file. */
const BOND_ORDERS = new Set<unknown>([0.5, 1, 1.5, 2, 3, 4]);

/**
 * Own templates read from the settings file, keeping only ones that make sense. `unread` is given the others as they
 * were, to keep in the file (a later version's template, with a bond this one doesn't know) and to say so.
 */
export function parseOwnTemplates(raw: unknown, unread: unknown[] = []): Template[] {
  if (!Array.isArray(raw)) return [];
  const out: Template[] = [];
  // (each template's bonds that meet a later character of a label, by its place in `out`)
  const joinsOf = new Map<number, [number, number, number][]>();
  const endsOf = new Map<number, [number, string, string][]>();
  for (const was of raw as Partial<Template>[]) {
    // (a bond with no look of its own may be written with a null one)
    const t = was && Array.isArray(was.bonds) ? { ...was, bonds: was.bonds.map((b) => (Array.isArray(b) && b[3] === null ? b.slice(0, 3) as TemplateBond : b)) } : was;
    if (!t || typeof t.id !== 'string' || typeof t.name !== 'string' || !Array.isArray(t.atoms) || !Array.isArray(t.bonds)) { if (t) unread.push(was); continue; }
    const n = t.atoms.length;
    // (a bond's order one the drawing has, and its look one it knows, as for a variable attachment's
    // bond below: a template with any other is left out; coordinators #1158)
    const atomsOk = n > 0 && t.atoms.every((a) => Array.isArray(a) && Number.isFinite(a[0]) && Number.isFinite(a[1]) && typeof a[2] === 'string');
    const bondsOk = t.bonds.every((b) => Array.isArray(b) && Number.isInteger(b[0]) && Number.isInteger(b[1]) && b[0] >= 0 && b[1] >= 0 && b[0] < n && b[1] < n && BOND_ORDERS.has(b[2]) && (b[3] === undefined || BOND_DISPLAYS.has(b[3])));
    if (!atomsOk || !bondsOk) { unread.push(was); continue; }
    const attach = Number.isInteger(t.attach) && t.attach! >= 0 && t.attach! < n ? t.attach! : 0;
    const fuse = Array.isArray(t.fuse) && t.fuse.length === 2 && t.fuse.every((i) => Number.isInteger(i) && i >= 0 && i < n) ? t.fuse : undefined;
    const idx = (i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < n;
    // (a character the label at that end has)
    const n0 = (v: unknown, atom: number) => Number.isInteger(v) && (v as number) >= 0 && ((v as number) === 0 || (v as number) < (typeof t.atoms![atom][4] === 'string' ? t.atoms![atom][4]!.length : 0));
    /** What a list says of bonds, [the bond, its first atom, its second], where each says it in a way `ok` knows. */
    const perBond = <T>(list: [number, T, T][] | undefined, ok: (v: unknown, atom: number) => boolean) => (Array.isArray(list) ? list.filter((j) => Array.isArray(j) && Number.isInteger(j[0]) && !!t.bonds![j[0]] && ok(j[1], t.bonds![j[0]][0]) && ok(j[2], t.bonds![j[0]][1])) : []);
    const joins = perBond(t.joins, n0);
    if (joins.length) joinsOf.set(out.length, joins);
    const e0 = (v: unknown, atom: number) => v === '' || v === `L:${t.atoms![atom][4]}` || v === `R:${t.atoms![atom][4]}`;
    const ends = perBond(t.ends, e0);
    if (ends.length) endsOf.set(out.length, ends);
    const hapto = Array.isArray(t.hapto) ? t.hapto.filter((h) => Array.isArray(h) && idx(h[0]) && Array.isArray(h[1]) && h[1].length >= 2 && h[1].every(idx)) : [];
    // (a variable attachment: its group's atom, outside the ring; the atoms it may be on, each once and
    // all in the ring; the ring, each atom once; and a bond display the drawing knows, or none)
    const distinct = (l: unknown[]) => new Set(l).size === l.length;
    const variable = Array.isArray(t.variable) ? t.variable.filter((v) => Array.isArray(v) && idx(v[0]) && Array.isArray(v[1]) && Array.isArray(v[2])
      && v[2].length >= 2 && v[2].every(idx) && distinct(v[2]) && v[1].length >= 2 && v[1].every((i) => v[2].includes(i)) && distinct(v[1])
      && !v[2].includes(v[0]) && (v[3] === undefined || v[3] === null || BOND_DISPLAYS.has(v[3])) && (v[4] === undefined || v[4] === null || (Number.isInteger(v[4]) && v[4] >= 0)) && (v[5] === undefined || v[5] === null || BOND_ORDERS.has(v[5])))
      // (as few slots as it needs: an empty one is written to the file as null)
      .map((v) => (v[3] !== null && v[5] !== null ? v : [v[0], v[1], v[2], ...(v[5] ? [v[3] ?? 'solid', v[4] ?? null, v[5]] : typeof v[4] === 'number' ? [v[3] ?? 'solid', v[4]] : v[3] ? [v[3]] : [])] as TemplateVariable)) : [];
    // (groups that share a point, by its number, share its atoms and ring too: a later one that
    // doesn't keeps a point of its own)
    const firstOf = new Map<number, TemplateVariable>();
    const same = (x: number[], y: number[]) => x.length === y.length && x.every((i) => y.includes(i));
    for (let k = 0; k < variable.length; k++) {
      const v = variable[k] as TemplateVariable, n = v[4];
      if (n === undefined || n === null) continue;
      const f = firstOf.get(n);
      if (!f) firstOf.set(n, v);
      else if (!same(f[1], v[1]) || !same(f[2], v[2])) variable[k] = v[5] === undefined ? [v[0], v[1], v[2], v[3] ?? 'solid'] : [v[0], v[1], v[2], v[3] ?? 'solid', null, v[5]];
    }
    // (a circled ring: three atoms or more, each once, bonded round it by aromatic bonds)
    const aromatic = (p: number, q: number) => t.bonds!.some((b) => b[2] === 1.5 && ((b[0] === p && b[1] === q) || (b[0] === q && b[1] === p)));
    const circle = Array.isArray(t.circle) ? t.circle.filter((r) => Array.isArray(r) && r.length >= 3 && r.every(idx) && distinct(r) && r.every((i, k) => aromatic(i, r[(k + 1) % r.length]))) : [];
    const plain = Array.isArray(t.plain) ? t.plain.filter((k) => Number.isInteger(k) && t.bonds![k]?.[2] === 1.5) : [];
    out.push({ id: t.id, name: t.name, group: 'own', atoms: t.atoms, bonds: t.bonds, attach, ...(fuse ? { fuse } : {}), ...(t.join === 'bond' ? { join: 'bond' as const } : {}), ...(hapto.length ? { hapto } : {}), ...(variable.length ? { variable } : {}), ...(circle.length ? { circle } : {}), ...(plain.length ? { plain } : {}) });
  }
  for (const [k, joins] of joinsOf) out[k].joins = joins;
  for (const [k, ends] of endsOf) out[k].ends = ends;
  return out;
}

/**
 * A template made from drawn atoms (and the bonds between them): one bond long, centred on
 * (0, 0). It joins things at an end atom (the leftmost with fewest bonds) and fuses along a ring
 * bond when it has one.
 */
export function templateFromAtoms(doc: Doc, ids: Iterable<number>, name: string, id: string): Template | null {
  const list = [...ids].filter((i) => { const a = doc.atoms.get(i); return !!a && !a.attach && !a.multi; });
  if (!list.length) return null;
  const index = new Map(list.map((i, k) => [i, k]));
  const bonds = [...doc.bonds.values()].filter((b) => index.has(b.a1) && index.has(b.a2));
  const L = bonds.length ? bonds.reduce((s, b) => s + dist(doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!), 0) / bonds.length : doc.style.bondLength;
  let cx = 0, cy = 0;
  for (const i of list) { const a = doc.atoms.get(i)!; cx += a.x; cy += a.y; }
  cx /= list.length; cy /= list.length;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  const atoms: TemplateAtom[] = list.map((i) => {
    const a = doc.atoms.get(i)!;
    const t: TemplateAtom = [r3((a.x - cx) / L), r3((a.y - cy) / L), SYMBOLS[a.z] || 'C'];
    // (an H-Dot or H-Dash and enhanced stereo too: ring-fusion and &1 / or1 stereo stays with the template)
    const more: TemplateAtomMore = {
      ...(a.isotope ? { iso: a.isotope } : {}), ...(a.radical ? { rad: a.radical } : {}),
      ...(a.hDot ? { hd: a.hDot } : {}), ...(a.enhStereo ? { es: { ...a.enhStereo } } : {}),
      // (and a contracted label's group, so the label placed again still stands for it, not for
      // whatever its text reads as)
      ...(a.label && a.group ? { grp: a.group } : {}),
      // (and a ChemDraw file's label's hydrogen rule: a bare N there is an amine, not an N with none)
      // (and which way a label between two bonds is shown, which says which end each bond is at: O2C)
      ...(a.label && labelBridge(doc, a) ? justOf(doc, a, index) : {}),
      ...(a.label && a.fileLabel ? { file: a.hByRule ? 'rule' as const : 'shown' as const } : {}),
    };
    const has = Object.keys(more).length > 0;
    if (a.charge || a.label || has) t.push(a.charge);
    if (a.label || has) t.push(a.label ?? '');
    if (has) t.push(more);
    return t;
  });
  const tb: TemplateBond[] = bonds.map((b) => {
    const t: TemplateBond = [index.get(b.a1)!, index.get(b.a2)!, b.order];
    if (b.display !== 'solid') t.push(b.display);
    return t;
  });
  // hapto bonds: a metal bonded to the middle of drawn atoms, all of them in the template
  // (a variable attachment, a group on any atom of a ring, is a multicenter point too, but it is not
  // a metal's hapto bond: it is kept as its own kind, so a saved template puts it back as one)
  const hapto: TemplateHapto[] = [], variable: TemplateVariable[] = [];
  // (each point with two or more groups on it, numbered, so placing the template makes it one
  // point again and not one each, which would let two of them on one ring atom; #1132, from #1090)
  const shared = new Map<number, number>();
  for (const b of doc.bonds.values()) {
    const p = doc.atoms.get(b.a1), q = doc.atoms.get(b.a2);
    const [c, m] = p?.multi ? [p, q] : q?.multi ? [q, p] : [];
    if (!c?.multi || !m || !index.has(m.id) || !c.multi.every((i) => index.has(i))) continue;
    if (c.variable) {
      const ring = c.ringOf ?? c.multi;
      if (!ring.every((i) => index.has(i))) continue;
      const v: TemplateVariable = [index.get(m.id)!, c.multi.map((i) => index.get(i)!), ring.map((i) => index.get(i)!)];
      const groups = (doc.adj.get(c.id) ?? []).filter((x) => { const e = doc.bonds.get(x)!; return index.has(e.a1 === c.id ? e.a2 : e.a1); }).length;
      if (groups > 1) {
        if (!shared.has(c.id)) shared.set(c.id, shared.size);
        v.push(b.display, shared.get(c.id)!);
      } else if (b.display !== 'solid' || b.order !== 1) v.push(b.display);
      // (a double bond, an =O on any ring atom, stays double: #321 on #1145)
      if (b.order !== 1) { if (v.length < 5) v.push(null); v.push(b.order); }
      variable.push(v);
      continue;
    }
    const h: TemplateHapto = [index.get(m.id)!, c.multi.map((i) => index.get(i)!)];
    if (b.display !== 'solid') h.push(b.display);
    hapto.push(h);
  }
  const degrees = atoms.map(() => 0);
  for (const [a, b] of tb) { degrees[a]++; degrees[b]++; }
  let attach = 0;
  for (let k = 1; k < atoms.length; k++) {
    if (degrees[k] < degrees[attach] || (degrees[k] === degrees[attach] && atoms[k][0] < atoms[attach][0])) attach = k;
  }
  // (a group picked out of a drawing joins where its one bond to the rest was: the C of CONH, and not the methyl past it)
  const cut = [...doc.bonds.values()].filter((b) => index.has(b.a1) !== index.has(b.a2) && !['hydrogen', 'ionic'].includes(b.display));
  if (cut.length === 1) attach = index.get(cut[0].a1) ?? index.get(cut[0].a2)!;
  // (a ring of the atoms saved, not one of the drawing they are only a part of)
  const ringBond = bonds.find((b) => doc.ringThroughBond(b.id, undefined, (e) => index.has(e.a1) && index.has(e.a2)) !== null);
  const out: Template = { id, name, group: 'own', atoms, bonds: tb, attach };
  if (hapto.length) out.hapto = hapto;
  if (variable.length) out.variable = variable;
  // the rings drawn with a circle, where the template has the whole ring, and the aromatic bonds
  // drawn as one line, so it is placed drawn as it was saved
  const circle = new Map<string, number[]>();
  for (const b of bonds) if (b.circle) for (const r of circledRingsThroughBond(doc, b.id)) {
    if (r.every((i) => index.has(i))) circle.set([...r].sort((x, y) => x - y).join(), r.map((i) => index.get(i)!));
  }
  if (circle.size) out.circle = [...circle.values()];
  const plain = bonds.flatMap((b, k) => (b.plain && b.order === 1.5 ? [k] : []));
  if (plain.length) out.plain = plain;
  if (ringBond) out.fuse = [index.get(ringBond.a1)!, index.get(ringBond.a2)!];
  else out.join = 'bond';
  const joins = bonds.flatMap((b, k): [number, number, number][] => (b.beginAttach || b.endAttach ? [[k, b.beginAttach ?? 0, b.endAttach ?? 0]] : []));
  if (joins.length) out.joins = joins;
  // (each label's ends as they are read in the drawing, which the template may have only one bond of)
  const endAt = (id: number, b: Bond) => { const a = doc.atoms.get(id)!; return (a.label && endOfBond(doc, a, b.id)) || ''; };
  const ends = bonds.flatMap((b, k): [number, string, string][] => { const [p, q] = [endAt(b.a1, b), endAt(b.a2, b)]; return p || q ? [[k, p, q]] : []; });
  if (ends.length) out.ends = ends;
  return out;
}

/** Where a template goes: mirrored top to bottom (or not), turned, sized and moved. */
export interface Placement {
  origin: Vec;
  scale: number;
  angle: number;
  mirror: boolean;
  /** Where every atom goes, when worked out some other way (fused in 3-D: fuse3d.ts). */
  pts?: Vec[];
}

export function placePoint(pl: Placement, x: number, y: number): Vec {
  const yy = pl.mirror ? -y : y;
  const c = Math.cos(pl.angle), s = Math.sin(pl.angle);
  return { x: pl.origin.x + pl.scale * (x * c - yy * s), y: pl.origin.y + pl.scale * (x * s + yy * c) };
}

export const templatePoints = (t: Template, pl: Placement): Vec[] => pl.pts ?? t.atoms.map(([x, y]) => placePoint(pl, x, y));

/** The template with its middle at a point, turned by an angle (radians, clockwise on screen). */
export function freePlacement(at: Vec, L: number, angle = 0): Placement {
  return { origin: at, scale: L, angle, mirror: false };
}

/** The ways of laying the template's fuse bond along the bond p–q: either way round, either side. */
export function fusePlacements(t: Template, p: Vec, q: Vec): Placement[] {
  if (!t.fuse) return [];
  const out: Placement[] = [];
  for (const mirror of [false, true]) {
    for (const [a, b] of [[p, q], [q, p]]) {
      const f1 = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, t.atoms[t.fuse[0]][0], t.atoms[t.fuse[0]][1]);
      const f2 = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, t.atoms[t.fuse[1]][0], t.atoms[t.fuse[1]][1]);
      const scale = dist(a, b) / Math.max(1e-9, dist(f1, f2));
      const angle = angleOf(sub(b, a)) - angleOf(sub(f2, f1));
      const rotF1 = { x: f1.x * Math.cos(angle) - f1.y * Math.sin(angle), y: f1.x * Math.sin(angle) + f1.y * Math.cos(angle) };
      out.push({ origin: sub(a, mul(rotF1, scale)), scale, angle, mirror });
    }
  }
  return out;
}

/**
 * The ways of putting the template's attach atom on an atom at `a` (or a bond away from it,
 * for templates joined by a bond), with the rest of the template lying towards `dir`. The turn
 * is rounded to 30° so rings stay square to the page.
 */
export function atomPlacements(t: Template, a: Vec, dir: Vec, L: number, byBond: boolean): Placement[] {
  const [px, py] = t.atoms[t.attach];
  const at = byBond ? add(a, mul(dir, L)) : a;
  const out: Placement[] = [];
  if (t.upright) {
    // as drawn, or mirrored left to right (mirrored top to bottom, turned round), whichever
    // has the template lying towards `dir` first
    const flips: [boolean, number][] = [[false, 0], [true, Math.PI]];
    if ((-px >= 0) !== (dir.x >= 0)) flips.reverse();
    for (const [mirror, angle] of flips) {
      const P = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle, mirror }, px, py);
      out.push({ origin: sub(at, mul(P, L)), scale: L, angle, mirror });
    }
    return out;
  }
  for (const mirror of [false, true]) {
    const P = placePoint({ origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror }, px, py);
    // from the attach atom towards the middle of the template
    const v = { x: -P.x, y: -P.y };
    let angle = angleOf(dir) - angleOf(v);
    angle = Math.round(angle / (30 * DEG)) * 30 * DEG;
    const rp = { x: P.x * Math.cos(angle) - P.y * Math.sin(angle), y: P.x * Math.sin(angle) + P.y * Math.cos(angle) };
    out.push({ origin: sub(at, mul(rp, L)), scale: L, angle, mirror });
  }
  return out;
}

/** The ways to put a ligand's template on a metal at `a` with its one donor atom straight along `dir`: as drawn and mirrored. */
export function donorPlacements(t: Template, donor: number, a: Vec, dir: Vec, L: number): Placement[] {
  const [px, py] = t.atoms[t.attach], [qx, qy] = t.atoms[donor], own = { origin: { x: 0, y: 0 }, scale: 1, angle: 0 };
  return [false, true].map((mirror) => {
    const P = placePoint({ ...own, mirror }, px, py), angle = angleOf(dir) - angleOf(sub(placePoint({ ...own, mirror }, qx, qy), P));
    const rp = { x: P.x * Math.cos(angle) - P.y * Math.sin(angle), y: P.x * Math.sin(angle) + P.y * Math.cos(angle) };
    return { origin: sub(a, mul(rp, L)), scale: L, angle, mirror };
  });
}

/** How crowded a placement would be: atoms of the drawing close to the new atoms. */
export function crowdingOf(doc: Doc, t: Template, pl: Placement, ignore: Set<number>, ok?: (atomId: number) => boolean): number {
  const L = pl.scale;
  let c = 0;
  for (const p of templatePoints(t, pl)) {
    for (const a of doc.atomsNear(p, L * 1.2)) {
      // (an atom that isn't drawn, a hidden figure's, takes no room)
      if (ignore.has(a.id) || !atomDrawn(doc, a.id)) continue;
      const d = dist(a, p);
      // lands on an atom: shared, not crowded (but not on a locked figure's, which a template does not join: atomAt)
      if (d < L * 0.3 && atomPickable(doc, a.id) && (!ok || ok(a.id))) continue;
      c += (L * 1.2 - d) / L;
    }
  }
  return c;
}

/** The templates whose one-bond carbons are bond ends (axial and equatorial, up and down, a sawhorse's), not methyls. */
const BOND_END_TEMPLATE = /-(ae|subs)(-\d+)?$|^sawhorse-/;

/** How many bonds a template brings to the atom it is put on, but for a chair's axial and equatorial ones, which are left out where there is no room. */
export function bondsBrought(t: Template): number {
  const ends = !!t.z && BOND_END_TEMPLATE.test(t.id), degree = (k: number) => t.bonds.filter(([p, q]) => p === k || q === k).length;
  return t.bonds.filter(([p, q]) => (p === t.attach || q === t.attach) && !(ends && degree(p === t.attach ? q : p) === 1)).length;
}

export interface PlaceOptions {
  /** Template atom index → atom already in the drawing that it becomes. */
  existing?: Map<number, number>;
  /** Join the attach atom to this atom by a new bond. */
  bondFrom?: number;
  /** Size of the new atoms and bonds relative to the document style. */
  scale?: number;
  /** Only the atoms in `existing` are shared: others landing on drawn atoms stay separate (3-D fusions, where atoms may lie behind others). */
  noMerge?: boolean;
  /** Template atoms in `existing` whose drawn atom moves to where the template puts it (a short axial or equatorial bond end that becomes a ring atom). */
  move?: Set<number>;
  /** How far each template atom lies towards the reader, in drawing units (a 3-D fusion); by default the template's own depths. */
  depth?: number[];
  /** Depths to give drawn atoms that have none (the ring a 3-D fusion goes onto). */
  atomDepth?: Map<number, number>;
  /** An atom the template may share by landing on it: the editor passes what Lock Structures holds. */
  ok?: (atomId: number) => boolean;
}

/** Which drawn atom each template atom lands on (shared), worked out before any is made; adds each to `used`. */
function landingAtoms(doc: Doc, t: Template, pts: Vec[], tol: number, used: Set<number>, opts: PlaceOptions): (number | undefined)[] {
  return t.atoms.map((_, i) => {
    let id = opts.existing?.get(i);
    if (id === undefined && !opts.noMerge) {
      const hit = atomAt(doc, pts[i], tol, used, opts.ok);
      if (hit) id = hit.id;
    }
    if (id !== undefined) used.add(id);
    return id;
  });
}

/**
 * The template's bond ends (a chair's axial or equatorial bond) that placing it leaves out, on a shared atom
 * with no room for them: what placeTemplate draws, so the hover preview draws the same.
 */
export function templateBondEndsLeftOut(doc: Doc, t: Template, pl: Placement, opts: PlaceOptions = {}): Set<number> {
  const at = landingAtoms(doc, t, templatePoints(t, pl), pl.scale * MERGE_FRACTION, new Set<number>(opts.existing?.values() ?? []), opts);
  return bondEndsLeftOut(doc, t, at, opts, templatePoints(t, pl));
}

/**
 * The order of each of the template's bonds as placing it draws them (placedOrders), for the hover preview: benzene's double bonds move round
 * where the drawn ring has its own. `drawn`: the order now of the drawn bond each is put on, if there is one.
 */
export function templateOrders(doc: Doc, t: Template, pl: Placement, opts: PlaceOptions = {}): { orders: number[]; drawn: (number | undefined)[] } {
  const pts = templatePoints(t, pl), at = landingAtoms(doc, t, pts, pl.scale * MERGE_FRACTION, new Set<number>(opts.existing?.values() ?? []), opts);
  const drawn = t.bonds.map(([i, j]) => { const a = at[i], b = at[j]; return a === undefined || b === undefined || a === b ? undefined : doc.bondBetween(a, b)?.order; });
  return { orders: placedOrders(doc, t, at, bondEndsLeftOut(doc, t, at, opts, pts)), drawn };
}

function bondEndsLeftOut(doc: Doc, t: Template, at: readonly (number | undefined)[], opts: PlaceOptions, pts: readonly Vec[]): Set<number> {
  // A template's plain bond end (an axial or equatorial bond of a chair) on a shared atom with no
  // room for it is left out: fused at a ring N, a chair's bond end there would give a neutral N
  // four bonds. Each shared atom's own bonds, and the template's ring bonds to it, are counted
  // first (aromatic.ts takesBonds, as noRoom below).
  const skip = new Set<number>();
  const bondEnds = !!t.z && BOND_END_TEMPLATE.test(t.id);
  const tDegree = t.atoms.map(() => 0);
  for (const [p, q] of t.bonds) { tDegree[p]++; tDegree[q]++; }
  // (only a ring drawn in perspective with its bonds, axial and equatorial or up and down, or a
  // sawhorse has such bond ends: elsewhere, a steroid's or camphor's too, a carbon on one bond is a
  // methyl of the structure, kept, and the valence check shows an atom it overfills)
  // (not the atom a join bonds to, opts.bondFrom's: left out, its join would go to the full atom)
  // (nor one that lands on an atom there already, but at the atom a drag joins, where the bond of the drag comes first)
  const free = (k: number, from: number) => at[k] === undefined || (from === t.attach && opts.bondFrom !== undefined && at[from] !== undefined && !doc.bondBetween(at[k]!, at[from]!));
  const stubOf = (k: number, from: number) => bondEnds && free(k, from) && !(opts.bondFrom !== undefined && k === t.attach) && tDegree[k] === 1 && t.atoms[k][2] === 'C' && !t.atoms[k][3] && !t.atoms[k][4] && !t.atoms[k][5]
    && t.bonds.some(([p, q, o, d]) => ((p === k && q === from) || (q === k && p === from)) && o === 1 && (!d || d === 'solid'));
  t.atoms.forEach((_, i) => {
    const sid = at[i];
    const a = sid === undefined ? undefined : doc.atoms.get(sid);
    if (!a) return;
    const stubs: number[] = [];
    let count = radicalElectrons(a);
    for (const bid of doc.adj.get(a.id) ?? []) { const bb = doc.bonds.get(bid)!; if (!outsideValence(bb)) count += bb.order; }
    for (const [p, q, o, d] of t.bonds) {
      if (p !== i && q !== i) continue;
      const k = p === i ? q : p;
      if (stubOf(k, i)) { stubs.push(k); continue; }
      const other = at[k];
      if (other !== undefined && (other === a.id || doc.bondBetween(a.id, other))) continue;
      if (!outsideValence({ display: d ?? 'solid', order: o })) count += o;
    }
    // (dropped on an atom drawn already, by a drag from another: the bond that joins them comes too)
    if (i === t.attach && opts.bondFrom !== undefined && opts.bondFrom !== a.id && !doc.bondBetween(a.id, opts.bondFrom)) count++;
    for (const k of stubs) {
      if (takesBonds(a, Math.ceil(count - 1e-6) + 1, doc)) count++;
      else skip.add(k);
    }
  });
  // The new carbon a join bonds to has its own axial and equatorial bonds: the join takes the place of the
  // one that points most nearly the way it goes, or the carbon would have five bonds.
  const from = opts.bondFrom === undefined ? undefined : doc.atoms.get(opts.bondFrom), i = t.attach;
  if (from && at[i] === undefined && t.atoms[i][2] === 'C' && t.bonds.reduce((n, [p, q, o]) => (p === i || q === i ? n + o : n), 0) > 3) {
    const to = norm(sub(from, pts[i])), along = (k: number) => dot(norm(sub(pts[k], pts[i])), to);
    const stubs = t.atoms.map((_, k) => k).filter((k) => stubOf(k, i));
    if (stubs.length) skip.add(stubs.reduce((a, k) => (along(k) > along(a) ? k : a)));
  }
  return skip;
}

/**
 * The order each of the template's bonds has once it is put down: `at` is the drawn atom each
 * template atom lands on, `skip` the bond ends left out. A bond that is drawn already has its own
 * order, or on the bond the template is fused by the template's double or aromatic one where that is to
 * go on it (never on a bond to a metal). Shared with moleculeSignature
 * (template-choices.ts), so Tab's choices are told apart by what is really drawn.
 */
export function placedOrders(doc: Doc, t: Template, at: readonly (number | null | undefined)[], skip: ReadonlySet<number> = new Set()): number[] {
  // A shared atom that already has a double bond keeps it, and the template's double bonds are
  // moved round so none lands next to it (benzene + pyridine gives quinoline, not a dihydro one).
  // So too a shared atom with no room for a double bond, with the template's bonds to it counted as
  // single: a typed NMe or NH, or an N with three bonds (aromatic.ts takesBonds, as ringDoubles has it).
  const drawn = t.bonds.map(([i, j]) => {
    const a = at[i] ?? undefined, b = at[j] ?? undefined;
    return a === undefined || b === undefined || a === b ? undefined : doc.bondBetween(a, b);
  });
  // (a drawn metal takes none of a ring's double bonds: pyrrole on a Pd–C bond makes no Pd=C)
  const full = t.atoms.map((m, i) => {
    const a = doc.atoms.get(at[i] ?? -1);
    return !!a && ((isMetalAtom(a) && !isMetal(elementNumber(m[2]) ?? 6)) || noRoomForDouble(doc, t, at, i, skip));
  });
  const taken = t.atoms.map((_, i) => full[i] || (doc.adj.get(at[i] ?? -1) ?? []).some((bid) => doc.bonds.get(bid)!.order >= 2));
  const satisfied = (i: number): boolean => taken[i];
  // Only a ring's double bonds move round it, a ring the template closes through the drawing too. One
  // outside a ring (a carbonyl's, a vinyl's) can't: it stays, also beside a drawn double bond (C=O put
  // on the carbon of a C=O gives O=C=O), and is single only on an atom with no room for it.
  const ring = ringBonds(t, taken.some(Boolean) ? drawnLinks(doc, t, at) : []);
  // A double bond of the template's that comes on a bond drawn single (pyrrole's C2=C3 fused onto a
  // cyclohexane bond) is moved off it where the ring allows (benzene, pyridine); where it doesn't, the
  // drawn bond becomes the double one, when it is a plain line, so the ring keeps its double bonds
  // (4,5,6,7-tetrahydroindole, not a dihydropyrrole).
  const single = (k: number) => drawn[k]?.order === 1;
  let doubles = taken.some(Boolean) ? rematch(t, satisfied, ring) : null;
  // (not moved in a template with two double bonds on one atom, an SO2 or an N3, which rematch would lose)
  const one = t.atoms.every((_, i) => t.bonds.filter(([p, q, o]) => o === 2 && (p === i || q === i)).length <= 1);
  if (one && t.bonds.some(([i, j, o, d], k) => ring[k] && single(k) && !d && !satisfied(i) && !satisfied(j) && (doubles ? doubles.has(k) : o === 2))) doubles = rematch(t, satisfied, ring, single) ?? doubles;
  // (only the bond it is fused by, not each bond of a drawn ring it is put down over)
  const down = t.bonds.flatMap(([i, j], k) => (drawn[k] ? [[i, j, k]] : []));
  const fused = (i: number, j: number, own: number): boolean => {
    if (down.length === 1) return true;
    if (!t.fuse?.includes(i) || !t.fuse.includes(j)) return false;
    // (a ring of the template's drawn already, from one end round to the other)
    const reach = new Set([i]);
    for (let n = -1; n !== reach.size;) { n = reach.size; for (const [p, q, k] of down) if (k !== own && (reach.has(p) || reach.has(q))) { reach.add(p); reach.add(q); } }
    return !reach.has(j);
  };
  return t.bonds.map(([i, j, order, display], k) => {
    let o = order;
    if (!ring[k]) { if (o === 2 && (full[i] || full[j])) o = 1; }
    else if (doubles && (o === 1 || o === 2) && !display) o = doubles.has(k) ? 2 : 1;
    else if (o === 2 && (satisfied(i) || satisfied(j))) o = 1;
    const b = drawn[k];
    if (!b) return o;
    // (an aromatic bond, of a ring saved with aromatic bonds and no circle, as a double one: tetralin, not
    // decalin; and onto a double bond too, whose atoms have no other)
    if (o === 1.5 && b.order === 2 && b.display === 'solid' && fused(i, j, k) && [b.a1, b.a2].every((id) => (doc.adj.get(id) ?? []).every((x) => x === b.id || doc.bonds.get(x)!.order < 1.5))) return 1.5;
    return (o === 2 || o === 1.5) && fused(i, j, k) && b.order === 1 && b.display === 'solid' && !display && !satisfied(i) && !satisfied(j) ? o : b.order;
  });
}

/**
 * Add a template to the drawing. Atoms that land on atoms already there are shared. Returns
 * the drawing's atom for each template atom (for a bond end left out, the atom it hangs from, so
 * the list stays one per template atom). Call inside an edit.
 */
export function placeTemplate(doc: Doc, t: Template, pl: Placement, opts: PlaceOptions = {}): number[] {
  const pts = templatePoints(t, pl), firstNew = doc.idMark;
  const tol = pl.scale * MERGE_FRACTION;
  const extra = opts.scale && opts.scale !== 1 ? { s: opts.scale } : {};
  const ids: number[] = [];
  const used = new Set<number>(opts.existing?.values() ?? []);
  const shared = new Set<number>();
  // a template drawn in perspective: each atom's depth, so crossing bonds overlap the right way
  // (a template placed as its mirror image has its depths turned over too, so it is the same
  // molecule: its wedges are turned over below)
  const depth = opts.depth ?? (t.z && t.z.length === t.atoms.length && !pl.pts ? t.z.map((z) => z * pl.scale * (pl.mirror ? -1 : 1)) : undefined);
  for (const [id, d] of opts.atomDepth ?? []) if (doc.atoms.get(id)?.depth === undefined) doc.updateAtom(id, { depth: d });
  // (a saved template's AND and OR groups get numbers of their own, so its &1 doesn't join a drawn &1)
  // (read only when the template has some: it is a pass over the whole drawing, on every hover preview)
  const tEs = t.atoms.map((a) => moreOf(a[5]).enhStereo);
  const groupFor = tEs.some((e) => e && e.type !== 'abs') ? enhancedGroupsFor(doc, tEs) : (_t: 'and' | 'or', g: number) => g;
  // which drawn atom each template atom lands on (shared), worked out before any is made
  const at = landingAtoms(doc, t, pts, tol, used, opts);
  const skip = bondEndsLeftOut(doc, t, at, opts, pts);
  const sharedMarks: [number, 'dot' | 'dash' | undefined, EnhancedStereo | undefined][] = [];
  t.atoms.forEach(([, , el, charge, label, more], i) => {
    let id = at[i];
    // (a bond end left out is the atom it hangs from, in the list of atoms placed)
    if (skip.has(i)) { ids.push(-1); return; }
    const { group, fileLabel, hByRule, ...m } = moreOf(more), hDot = placedHDot(more, pl.mirror);
    const es = m.enhStereo && m.enhStereo.type !== 'abs' ? { type: m.enhStereo.type, group: groupFor(m.enhStereo.type, m.enhStereo.group ?? 1) } : m.enhStereo;
    if (id !== undefined) {
      shared.add(id);
      if (opts.move?.has(i)) doc.updateAtom(id, { x: pts[i].x, y: pts[i].y, ...(depth ? { depth: depth[i], nudge: undefined } : {}) });
      else if (depth && doc.atoms.get(id)!.depth === undefined) doc.updateAtom(id, { depth: depth[i] });
      // (a shared atom keeps its own H mark and enhanced stereo; one with none takes the
      // template's, as placed: a saved trans-decalin fused onto a drawn ring keeps its fusion H's;
      // given below, once every bond is made, only where the atom can still carry it)
      const own = doc.atoms.get(id)!;
      if ((hDot && !own.hDot) || (es && !own.enhStereo)) sharedMarks.push([id, hDot && !own.hDot ? hDot : undefined, es && !own.enhStereo ? es : undefined]);
    } else {
      const z = elementNumber(el) ?? 6;
      id = doc.addAtom(pts[i].x, pts[i].y, z, { ...extra, ...(charge ? { charge } : {}), ...(label ? { label, ...(group ? { group } : {}), ...(fileLabel ? { fileLabel } : {}), ...(hByRule ? { hByRule } : {}) } : {}), ...m, ...(hDot ? { hDot } : {}), ...(es ? { enhStereo: es } : {}), ...(depth ? { depth: depth[i] } : {}) }).id;
    }
    used.add(id);
    ids.push(id);
  });
  for (const i of skip) { const [p, q] = t.bonds.find(([p, q]) => p === i || q === i)!; ids[i] = ids[p === i ? q : p]; }
  // (worked out before the template's bonds are made)
  const orders = placedOrders(doc, t, at, skip);
  const added: number[] = [];
  t.bonds.forEach(([i, j, , display], k) => {
    const a = ids[i], b = ids[j];
    if (skip.has(i) || skip.has(j) || a === b) return;
    const o = orders[k], drawn = doc.bondBetween(a, b);
    if (drawn) {
      if (o !== drawn.order) doc.updateBond(drawn.id, { order: o, ...(o === 1.5 && t.plain?.includes(k) ? { plain: true } : {}) });
      return;
    }
    // (a mirror image needs its stereo bonds turned over to keep the same molecule: below, once
    // every bond is there, as which atom a plain bold bond is read for depends on them all)
    added.push(doc.addBond(a, b, o, display ?? 'solid', o === 1.5 && t.plain?.includes(k) ? { ...extra, plain: true } : extra).id);
  });
  if (pl.mirror) {
    const rule = mirrorRule(doc);
    const turned = added.map((id) => [id, rule(doc.bonds.get(id)!)] as const);
    for (const [id, d] of turned) if (d !== doc.bonds.get(id)!.display) doc.updateBond(id, { display: d });
  }
  // (a bond's character of a label, at an end the template drew: a shared atom keeps its own label)
  for (const [k, begin, end] of t.joins ?? []) {
    const [i, j] = t.bonds[k], b = doc.bondBetween(ids[i], ids[j]);
    if (!b || !added.includes(b.id)) continue;
    const own = { ...(begin && !shared.has(ids[i]) ? { beginAttach: begin } : {}), ...(end && !shared.has(ids[j]) ? { endAttach: end } : {}) };
    if (Object.keys(own).length) doc.updateBond(b.id, own);
  }
  for (const [k, begin, end] of t.ends ?? []) {
    const [i, j] = t.bonds[k], b = doc.bondBetween(ids[i], ids[j]);
    if (!b || !added.includes(b.id)) continue;
    doc.updateBond(b.id, { ...(begin && !shared.has(ids[i]) ? { beginEnd: begin } : {}), ...(end && !shared.has(ids[j]) ? { endEnd: end } : {}) });
  }
  for (const [m, members, display] of t.hapto ?? []) bondHapto(doc, ids[m], members.map((i) => ids[i]), display ?? 'solid');
  // (a point numbered in the template is made once, for all its groups)
  const points = new Map<number, number>();
  for (const [from, members, ring, display, point, order] of t.variable ?? []) {
    const multi = members.map((i) => ids[i]);
    // (a "ring" of two atoms is just the atoms it may be on: a point with no ring of its own, as
    // from a file)
    const ringOf = ring.length < 3 ? undefined : ring.map((i) => ids[i]);
    let pt = point === undefined || point === null ? undefined : points.get(point);
    if (pt === undefined) {
      const at = doc.centreOf({ multi, ringOf });
      if (!at) continue;
      pt = doc.addAtom(at.x, at.y, 0, { multi, ...(ringOf ? { ringOf } : {}), variable: true, ...extra }).id;
      if (point !== undefined && point !== null) points.set(point, pt);
    }
    // (an =O placed on an atom already there with no room for a double bond, an O already
    // bonded, is bonded singly rather than overbonded: #321 on #1145)
    let bo = order ?? 1;
    const fa = doc.atoms.get(ids[from]);
    if (bo > 1 && fa && shared.has(ids[from])) {
      let used = radicalElectrons(fa);
      for (const bid of doc.adj.get(ids[from]) ?? []) { const bb = doc.bonds.get(bid)!; if (!outsideValence(bb)) used += bb.order; }
      if (!takesBonds(fa, Math.ceil(used - 1e-6) + bo, doc)) bo = 1;
    }
    if (!doc.bondBetween(ids[from], pt)) doc.addBond(ids[from], pt, bo, display ?? 'solid', extra);
  }
  // (a label between two of its bonds, CONH, keeps which it meets at each end however the template is turned to fit)
  if (t.atoms.some((m, i) => m[4] && !skip.has(i) && !shared.has(ids[i]))) {
    const own = templatePoints(t, { origin: { x: 0, y: 0 }, scale: 1, angle: 0, mirror: false });
    const before = new Map(own.flatMap((p, i) => (skip.has(i) ? [] : [[`a${ids[i]}`, { ...doc.atoms.get(ids[i])!, x: p.x, y: p.y }] as const])));
    for (const [, members, ring, , point] of t.variable ?? []) {
      const pt = point === undefined || point === null ? undefined : points.get(point), on = ring.length < 3 ? members : ring;
      for (const c of pt !== undefined ? [pt] : doc.centresOf.get(ids[members[0]]) ?? []) if (c >= firstNew) before.set(`a${c}`, { ...doc.atoms.get(c)!, x: on.reduce((n, i) => n + own[i].x, 0) / on.length, y: on.reduce((n, i) => n + own[i].y, 0) / on.length });
    }
    keepLabelEnds(doc, before, (id) => id >= firstNew);
  }
  // (a label with one bond in the template, the CONH of an acetamide, gets its second here)
  if (opts.bondFrom !== undefined && ids[t.attach] >= firstNew) sayOnly(doc, ids[t.attach]);
  if (opts.bondFrom !== undefined && !doc.bondBetween(opts.bondFrom, ids[t.attach])) doc.addBond(opts.bondFrom, ids[t.attach], 1, 'solid', extra);
  // A shared atom takes the template's H mark only when it is still a carbon with one hydrogen
  // (three bonds, as a ring-fusion CH: IUPAC 2006 ST-1.11, H-Dot/H-Dash mark that hydrogen), and its
  // enhanced stereo only when it can still be a stereocentre: fused by its central bond onto a ring
  // bond whose atoms have a group of their own, a decalin's fusion carbon has four carbons, no H.
  if (sharedMarks.length) {
    const centres = possibleStereocentres(doc, sharedMarks.flatMap(([id]) => [...doc.fragmentOf(id)]));
    for (const [id, hDot, es] of sharedMarks) {
      const a = doc.atoms.get(id)!;
      const cov = (doc.adj.get(id) ?? []).filter((bid) => !outsideValence(doc.bonds.get(bid)!));
      const oneH = a.z === 6 && !a.label && !a.charge && !a.radical && cov.length === 3 && implicitHydrogens(6, doc.valenceSum(id), 0) === 1;
      if (hDot && oneH) doc.updateAtom(id, { hDot });
      if (es && centres.has(id)) doc.updateAtom(id, { enhStereo: es });
    }
  }
  if (depth) layerByDepth(doc, ids);
  for (const ring of t.circle ?? []) circleRing(doc, ring.map((i) => ids[i]));
  for (const [kind, x1, y1, x2, y2] of t.shapes ?? []) {
    const a = placePoint(pl, x1, y1), b = placePoint(pl, x2, y2);
    if (kind === 'oval') {
      // a circle stays a circle when turned: keep it square on its middle
      const r = Math.hypot(b.x - a.x, b.y - a.y) / 2 / Math.SQRT2;
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      doc.addShape({ kind: 'oval', x1: c.x - r, y1: c.y - r, x2: c.x + r, y2: c.y + r });
    } else {
      doc.addShape({ kind: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    }
  }
  return ids;
}

/**
 * Whether the drawn atom template atom `i` lands on (`at`: each one's drawn atom) has no room for a double
 * bond of the template's (or for all of them, when it has two outside a ring, as a sulfone's S), with the
 * template's other bonds to it counted as single.
 */
export function noRoomForDouble(doc: Doc, t: Template, at: readonly (number | null | undefined)[], i: number, skip?: ReadonlySet<number>): boolean {
  const id = at[i];
  const a = typeof id === 'number' ? doc.atoms.get(id) : undefined;
  if (!a) return false;
  let used = radicalElectrons(a);
  for (const bid of doc.adj.get(a.id) ?? []) { const bb = doc.bonds.get(bid)!; if (!outsideValence(bb)) used += bb.order; }
  const drawn = (p: number | null | undefined, q: number | null | undefined) => typeof p === 'number' && typeof q === 'number' && !!doc.bondBetween(p, q);
  const doubles: number[] = [];
  t.bonds.forEach(([p, q, o], k) => {
    if ((p !== i && q !== i) || skip?.has(p) || skip?.has(q) || at[p] === at[q] || drawn(at[p], at[q])) return;
    used++;
    if (o === 2) doubles.push(k);
  });
  const ring = doubles.length > 1 ? ringBonds(t) : [];
  return !takesBonds(a, Math.ceil(used - 1e-6) + Math.max(1, doubles.filter((k) => !ring[k]).length), doc);
}

/** Whether each of the template's bonds is in a ring, its own or one it closes through the drawing (`links`). */
const ringBonds = (t: Template, links: [number, number][] = []): boolean[] => inRing(t.atoms.length, [...t.bonds.map(([a, b]): [number, number] => [a, b]), ...links]).slice(0, t.bonds.length);

/** The pairs of template atoms that the drawing joins without a bond of the template's (`at`: the drawn atom each lands on). */
export function drawnLinks(doc: Doc, t: Template, at: readonly (number | null | undefined)[]): [number, number][] {
  const on = at.flatMap((id, i) => (id === null || id === undefined ? [] : [[i, id] as const]));
  const out: [number, number][] = [];
  on.forEach(([i, a], k) => {
    if (k + 1 === on.length) return;
    const frag = doc.fragmentOf(a);
    for (const [j, b] of on.slice(k + 1)) if (a !== b && frag.has(b) && !t.bonds.some(([p, q]) => (p === i && q === j) || (p === j && q === i))) out.push([i, j]);
  });
  return out;
}

/**
 * Places for the template's ring double bonds when some of its atoms already have one in the
 * drawing: every other ring atom that had a double bond gets exactly one again. Returns the indexes
 * of the bonds to make double (none that `not` rules out), or null when no arrangement works.
 */
export function rematch(t: Template, satisfied: (i: number) => boolean, ring = ringBonds(t), not?: (k: number) => boolean): Set<number> | null {
  const conj = new Set<number>();
  t.bonds.forEach(([a, b, o], k) => { if (o === 2 && ring[k]) { conj.add(a); conj.add(b); } });
  const need = [...conj].filter((i) => !satisfied(i));
  const needs = new Set(need);
  const cand = t.bonds.map(([a, b, o, d], k) => ({ a, b, o, d, k })).filter((c) => ring[c.k] && (c.o === 1 || c.o === 2) && !c.d && !not?.(c.k) && needs.has(c.a) && needs.has(c.b));
  const mate = new Map<number, number>();
  const solve = (): boolean => {
    // the atom with fewest choices first
    let pick = -1;
    let opts: typeof cand = [];
    for (const i of need) {
      if (mate.has(i)) continue;
      const o = cand.filter((c) => (c.a === i && !mate.has(c.b)) || (c.b === i && !mate.has(c.a)));
      if (pick < 0 || o.length < opts.length) { pick = i; opts = o; }
    }
    if (pick < 0) return true;
    for (const c of opts) {
      mate.set(c.a, c.k); mate.set(c.b, c.k);
      if (solve()) return true;
      mate.delete(c.a); mate.delete(c.b);
    }
    return false;
  };
  return solve() ? new Set(mate.values()) : null;
}

/** Turn an angle to the nearest 15° (for dragging a template round). */
export const snap15 = (a: number): number => Math.round(a / (15 * DEG)) * 15 * DEG;

