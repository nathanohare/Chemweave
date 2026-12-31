// What a structure turns into when an acidic site gives up its H⁺ (or a basic one takes one), drawn
// in the same place: the site's new lone pair and charge, the resonance structures that spread them,
// and the bond dipoles that pull on them. For showing on the drawing while a pKa site is pointed at;
// nothing here is ever put in the drawing itself.

import type { Doc } from '../model';
import { dist, type Rect, type Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { unionRect } from '../objects';
import { carbonCharge } from '../render/carbon-charge';
import { chargesByAtoms } from './charge-signs';
import { drawOut, drawsOut } from './draw-out';
import { implicitHydrogens } from './elements';
import { expandSmiles } from './expand';
import { drawPairs, pairsMissing } from './lone-pairs';
import { isLonePair, pairsOn, placedSign } from './mechanism';
import { plainMeasure } from './reaction';
import { chargeOf, structureCopy, type Contributor, type Resonance } from './resonance';
import { contributorDrawing, extent, flowsTo } from './resonance-draw';
import { resonanceWithGroups } from './resonance-groups';

type MeasureOf = (doc: Doc) => Measure;
type LayOut = (smiles: string) => Promise<string | null>;

/** The conjugate base; the free base, its lone pair as it is; or the protonated form (the conjugate acid). */
export type SiteForm = 'base' | 'free' | 'acid';

export interface SiteView {
  /** The structure in that form, in its own place, with its symbols and arrows. */
  doc: Doc;
  /** Round each new (or acting) lone pair and charge. */
  glow: Rect[];
  /** The dipole arrows, in `doc.arrows`. */
  dipoles: number[];
  /** Which atom has the charge or the lone pair in this structure. */
  at: number;
}

export interface SitePreview {
  form: SiteForm;
  /** One, or the resonance structures to step through. */
  views: SiteView[];
  /** Round all of them, symbols and arrows too. */
  box: Rect;
  /** What of the drawing they are shown in place of. */
  atoms: Set<number>;
  shapes: Set<number>;
}

export interface SiteAsk {
  /** The drawn atom the site is on (its group's label, where it is part of one), and its element. */
  atom: number;
  z: number;
  form: SiteForm;
  /** Step through its resonance structures. */
  spread?: boolean;
  /** Bonds to show the dipole of, from the positive end to the negative one. */
  dipoles?: readonly (readonly [number, number])[];
  /** Other groups to show charged as they are in water: an amine as its ammonium ion, an acid as its anion. */
  ions?: readonly number[];
}

/** The most resonance structures stepped through: a student won't watch more. */
export const MOST_VIEWS = 6;

const drawnHydrogen = (doc: Doc, id: number) => doc.neighbors(id).find((n) => n.z === 1 && !n.label && !n.isotope && doc.degree(n.id) === 1);
const undrawnHydrogens = (doc: Doc, id: number): number => {
  const a = doc.atoms.get(id)!;
  return a.label ? 0 : implicitHydrogens(a.z, doc.bondOrderSum(id), a.charge);
};

/** A label that is one atom with its hydrogens typed (OH, H2N, SH), which are the atom's own once it is drawn as the element. */
const ONE_ATOM = /^(?:H\d?)?(?:C|N|O|S|P|Se|Te)(?:H\d?)?$/;
const plainAtom = (doc: Doc, id: number): void => {
  const a = doc.atoms.get(id);
  if (a?.label && ONE_ATOM.test(a.label.trim())) doc.updateAtom(id, { label: null, fileLabel: undefined, group: undefined });
};

/** Take an H⁺ off an atom (or put one on), a drawn H first. False where it has none to lose. Gives the way the H was, if it was drawn. */
function shiftProton(doc: Doc, id: number, by: 1 | -1): { way?: Vec } | null {
  plainAtom(doc, id);
  const a = doc.atoms.get(id);
  if (!a || a.label) return null;
  if (by === 1) { doc.updateAtom(id, { charge: a.charge + 1 }); return {}; }
  const h = drawnHydrogen(doc, id);
  if (!h && undrawnHydrogens(doc, id) < 1) return null;
  const way = h && { x: h.x - a.x, y: h.y - a.y };
  if (h) doc.removeAtom(h.id);
  doc.updateAtom(id, { charge: a.charge - 1 });
  return way ? { way } : {};
}

/** The group a site is in, drawn out where it is an abbreviation (CO2H, CH2OH): the site's own atom, or null. */
async function openSite(doc: Doc, id: number, z: number, form: SiteForm, layOut: LayOut): Promise<number | null> {
  const a = doc.atoms.get(id);
  if (!a) return null;
  if (!a.label || ONE_ATOM.test(a.label.trim())) return a.label || a.z === z ? id : null;
  const way = drawsOut(doc, a);
  if (!way) return null;
  const blocks = new Map<number, string>();
  if (way.smiles) {
    const mb = await layOut(expandSmiles(doc, id, way.smiles)).catch(() => null);
    if (mb) blocks.set(id, mb);
  }
  if (!way.template && !blocks.has(id)) return null;
  let made: number[] = [];
  doc.edit('open', () => { made = drawOut(doc, [way], blocks).made.get(id) ?? []; });
  const fits = made.filter((x) => { const m = doc.atoms.get(x)!; return !m.label && m.z === z && (form !== 'base' || undrawnHydrogens(doc, x) > 0); });
  // (two that could be meant: better none than the wrong one)
  return fits.length === 1 ? fits[0] : null;
}

const boxOf = (s: { x1: number; y1: number; x2: number; y2: number }): Rect => ({ x1: Math.min(s.x1, s.x2), y1: Math.min(s.y1, s.y2), x2: Math.max(s.x1, s.x2), y2: Math.max(s.y1, s.y2) });
const middle = (b: Rect): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });

/** Draw an atom's lone pairs and charge, and say where the pair that acts and the charge are. */
function showElectrons(doc: Doc, measure: MeasureOf, id: number, form: SiteForm, way?: Vec): Rect[] {
  const m = measure(doc), a = doc.atoms.get(id)!;
  doc.bulk(() => {
    const more = form === 'acid' && a.charge > 0 ? 0 : pairsMissing(doc, id);
    if (more) drawPairs(doc, m, id, more);
    if (a.charge) chargesByAtoms(doc, m, [id]);
  });
  const signs = [...doc.shapes.values()].filter((s) => !isLonePair(s) && placedSign(doc, m, s) === id).map(boxOf);
  // (or it is written beside a carbon, or last in the atom's label)
  if (a.charge && !signs.length && (a.z !== 6 || a.label)) signs.push(...m.atomBoxes(a).slice(-1));
  else if (a.charge && !signs.length) { const { at, size } = carbonCharge(doc, a), h = 0.3 * size; signs.push({ x1: at.x - h, y1: at.y - h, x2: at.x + h, y2: at.y + h }); }
  if (form === 'acid') return signs;
  const pairs = pairsOn(doc, id).filter(isLonePair).map(boxOf);
  // the new pair: where the hydrogen was, or by the new charge
  const near = way ? { x: a.x + way.x, y: a.y + way.y } : signs.length ? middle(signs[0]) : null;
  const pair = near ? pairs.sort((p, q) => dist(middle(p), near) - dist(middle(q), near))[0] : pairs[0];
  return [...(pair ? [pair] : []), ...signs];
}

/** An arrow with a plus at its tail beside each bond, from its positive end to its negative one, on the bond's emptier side. */
export function drawDipoles(doc: Doc, pairs: readonly (readonly [number, number])[], color?: string): number[] {
  const L = doc.style.bondLength, made: number[] = [];
  for (const [p, q] of pairs) {
    const a = doc.atoms.get(p), b = doc.atoms.get(q);
    if (!a || !b || a === b) continue;
    const d = dist(a, b);
    if (d < 1e-3) continue;
    const u = { x: (b.x - a.x) / d, y: (b.y - a.y) / d }, n = { x: -u.y, y: u.x }, mid = middle(boxOf({ x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
    const free = (side: number) => {
      const c = { x: mid.x + side * n.x * 0.8 * L, y: mid.y + side * n.y * 0.8 * L };
      let near = Infinity;
      for (const x of doc.atoms.values()) if (x !== a && x !== b) near = Math.min(near, dist(x, c));
      for (const s of doc.shapes.values()) near = Math.min(near, dist(middle(boxOf(s)), c));
      return near;
    };
    const side = free(1) > free(-1) + 1e-6 ? 1 : -1, off = 0.42 * L, half = 0.45 * Math.max(d, L);
    const at = (t: number): Vec => ({ x: mid.x + side * n.x * off + u.x * t, y: mid.y + side * n.y * off + u.y * t });
    made.push(doc.addArrow({
      tail: at(-half), head: at(half), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, dipole: true,
      headLength: 0.3 * L, headWidth: 0.11 * L, lineWidth: Math.max(doc.style.lineWidth, 0.055 * L), ...(color ? { color } : {}),
    }).id);
  }
  return made;
}

/**
 * The structures that put the charge (or the lone pair) on another atom, one for each atom, each as
 * few arrows from the one before as can be. Those that part more charges, or leave an atom short of
 * electrons, are left out: only the site's own electrons are being followed.
 */
export function placesOf(r: Resonance, site: number, form: SiteForm): { c: Contributor; at: number }[] {
  const f = r.frame, start = f.at.get(site);
  if (start === undefined) return [];
  const sign = form === 'acid' ? 1 : -1;
  const own = f.sites.map((_x, i) => chargeOf(f, f.drawn, i));
  // (the charges without the one being followed; a free base has none on it to begin with)
  const rest = own.map((q, i) => (i === start ? q - (form === 'free' ? -1 : sign) : q));
  const holder = (c: Contributor): number | null => {
    const off = f.sites.flatMap((_x, i) => (chargeOf(f, c, i) !== rest[i] ? [i] : []));
    return off.length === 1 && chargeOf(f, c, off[0]) - rest[off[0]] === sign ? off[0] : null;
  };
  const first = r.list.find((c) => c.drawn) ?? r.list[0];
  if (!first) return [];
  const found = r.list.flatMap((c) => {
    const i = c === first ? start : holder(c);
    // (a carbon with six electrons is no place for the plus of a protonated group)
    return i === null || (form === 'acid' && f.sites[i].z === 6) ? [] : [{ c, i }];
  });
  const out = [found.find((x) => x.c === first)!], used = new Set([start]);
  const steps = (a: Contributor, b: Contributor) => flowsTo(r, a, b)?.length ?? 20 + a.pi.reduce((t, p, k) => t + Math.abs(p - b.pi[k]), 0);
  while (out.length < MOST_VIEWS) {
    const now = out[out.length - 1].c;
    const left = found.filter((x) => !used.has(x.i));
    if (!left.length) break;
    const next = left.map((x) => ({ x, n: steps(now, x.c) })).sort((p, q) => p.n - q.n)[0].x;
    used.add(next.i);
    out.push(next);
  }
  return out.map(({ c, i }) => ({ c, at: f.sites[i].id }));
}

/** What to show for a pKa site, or null where it can't be drawn (a label that can't be read, no hydrogen to lose). */
export async function sitePreview(drawing: Doc, ask: SiteAsk, layOut: LayOut, measure: MeasureOf = plainMeasure, color?: string): Promise<SitePreview | null> {
  if (!drawing.atoms.has(ask.atom)) return null;
  const atoms = drawing.fragmentOf(ask.atom);
  const doc = structureCopy(drawing, atoms), shapes = new Set(doc.shapes.keys());
  const site = await openSite(doc, ask.atom, ask.z, ask.form, layOut);
  if (site === null) return null;
  let shift: { way?: Vec } | null = {};
  doc.bulk(() => {
    plainAtom(doc, site);
    if (ask.form !== 'free') shift = shiftProton(doc, site, ask.form === 'base' ? -1 : 1);
    for (const id of ask.ions ?? []) {
      plainAtom(doc, id);
      const a = doc.atoms.get(id);
      if (!a || id === site || a.charge || a.label || doc.bondOrderSum(id) !== doc.degree(id)) continue;
      if (a.z === 7) shiftProton(doc, id, 1);
      else if (a.z === 8) shiftProton(doc, id, -1);
      if (a.z === 7 || a.z === 8) chargesByAtoms(doc, measure(doc), [id]);
    }
  });
  if (!shift) return null;
  const way = (shift as { way?: Vec }).way;
  const done = (d: Doc, at: number, from?: Vec): SiteView => {
    const glow = showElectrons(d, measure, at, ask.form, from);
    let dipoles: number[] = [];
    if (ask.dipoles?.length) d.bulk(() => { dipoles = drawDipoles(d, ask.dipoles!, color); });
    return { doc: d, glow, dipoles, at };
  };
  const all = (views: SiteView[]): SitePreview => ({ form: ask.form, views, box: views.map((v) => extent(v.doc, measure(v.doc))).reduce(unionRect), atoms, shapes });
  if (ask.spread) {
    const r = await resonanceWithGroups(doc, [site], layOut, true);
    const places = typeof r === 'string' ? [] : placesOf(r, site, ask.form);
    if (typeof r !== 'string' && places.length > 1) {
      const views = places.map((p, i) => done(contributorDrawing(r, p.c, places[i + 1]?.c, measure), p.at, i ? undefined : way));
      return all(views);
    }
  }
  return all([done(doc, site, way)]);
}
