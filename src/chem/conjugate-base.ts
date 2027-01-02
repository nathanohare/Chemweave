// What a structure turns into when an acidic site gives up its H⁺ (or a basic one takes one), drawn
// in the same place: the site's new lone pair and charge, the resonance structures that spread them,
// and the bond dipoles that pull on them. For showing on the drawing while a pKa site is pointed at;
// nothing here is ever put in the drawing itself.

import { ionCharge } from './species';
import type { Doc, Shape } from '../model';
import { dist, type Rect, type Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { boxOf as boxOfPoints, unionRect } from '../objects';
import { carbonCharge } from '../render/carbon-charge';
import { chargesByAtoms } from './charge-signs';
import { drawOut, drawsOut } from './draw-out';
import { elementNumber, implicitHydrogens } from './elements';
import { expandSmiles } from './expand';
import { drawPairs, pairsMissing } from './lone-pairs';
import { isLonePair, pairsOn, placedSign } from './mechanism';
import { plainMeasure } from './reaction';
import { chargeOf, structureCopy, writeAlternating, type Contributor, type Resonance } from './resonance';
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

/** From the positive end to the negative one, by the drawing's atoms, and what elements those ends are (for a bond inside a label, CF3). */
export type Dipole = readonly [from: number, to: number, zFrom?: number, zTo?: number];

export interface SiteAsk {
  /** The drawn atom the site is on (its group's label, where it is part of one), and its element. */
  atom: number;
  z: number;
  form: SiteForm;
  /** Step through its resonance structures. */
  spread?: boolean;
  /** Bonds to show the dipole of, from the positive end to the negative one. */
  dipoles?: readonly Dipole[];
  /** Other groups to show charged as they are in water: an amine as its ammonium ion, an acid as its anion. */
  ions?: readonly number[];
}

/** The most resonance structures stepped through: a student won't watch more. */
export const MOST_VIEWS = 6;

const drawnHydrogen = (doc: Doc, id: number) => doc.neighbors(id).find((n) => n.z === 1 && !n.label && doc.degree(n.id) === 1);
const undrawnHydrogens = (doc: Doc, id: number): number => {
  const a = doc.atoms.get(id)!;
  return a.label ? 0 : implicitHydrogens(a.z, doc.bondOrderSum(id), a.charge);
};

/** A label that is one atom with its hydrogens typed (OH, H2N, SH), which are the atom's own once it is drawn as the element. */
const ONE_ATOM = /^(?:H\d?)?(C|N|O|S|P|Se|Te)(?:H\d?)?$/;
const plainAtom = (doc: Doc, id: number): void => {
  const a = doc.atoms.get(id);
  // (a file can give the label and no element, which leaves the atom a carbon: the label says what it is)
  const z = a?.label && elementNumber(ONE_ATOM.exec(a.label.trim())?.[1] ?? '');
  if (z) doc.updateAtom(id, { z, label: null, fileLabel: undefined, group: undefined });
};

/** Give an atom another charge: the sign drawn for the old one goes, and lone pairs, where it shows them, are drawn anew. */
function recharge(doc: Doc, id: number, charge: number, measure: MeasureOf): void {
  const a = doc.atoms.get(id)!, pairs = pairsOn(doc, id).filter(isLonePair);
  const mine = (s: Shape) => (s.pin?.on === 'atom' ? s.pin.ref[0] === id : [...doc.atoms.values()].every((b) => dist(b, middle(boxOf(s))) >= dist(a, middle(boxOf(s)))));
  const signs = [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && /^(Circle)?(Plus|Minus)$/.test(s.symbol ?? '') && mine(s));
  for (const s of [...pairs, ...signs]) doc.removeShape(s.id);
  doc.updateAtom(id, { charge, hideCharge: undefined });
  const more = pairs.length ? pairsMissing(doc, id) : 0;
  if (more) drawPairs(doc, measure(doc), id, more);
}

/** Take an H⁺ off an atom (or put one on), a drawn H first. False where it has none to lose. Gives the way the H was, if it was drawn. */
function shiftProton(doc: Doc, id: number, by: 1 | -1, measure: MeasureOf): { way?: Vec } | null {
  plainAtom(doc, id);
  const a = doc.atoms.get(id);
  if (!a || a.label) return null;
  if (by === 1) { recharge(doc, id, a.charge + 1, measure); return {}; }
  const h = drawnHydrogen(doc, id);
  if (!h && undrawnHydrogens(doc, id) < 1) return null;
  const way = h && { x: h.x - a.x, y: h.y - a.y };
  if (h) doc.removeAtom(h.id);
  recharge(doc, id, a.charge - 1, measure);
  return way ? { way } : {};
}

/** Draw a label out in full: the atoms it became, none where it can't be. */
async function openLabel(doc: Doc, id: number, layOut: LayOut): Promise<number[]> {
  const way = drawsOut(doc, doc.atoms.get(id));
  if (!way) return [];
  const blocks = new Map<number, string>();
  if (way.smiles) {
    const mb = await layOut(expandSmiles(doc, id, way.smiles)).catch(() => null);
    if (mb) blocks.set(id, mb);
  }
  if (!way.template && !blocks.has(id)) return [];
  let made: number[] = [];
  doc.edit('open', () => { made = drawOut(doc, [way], blocks).made.get(id) ?? []; });
  return made;
}

/** The dipoles by the atoms of the copy: a label with one inside it (CF3) is drawn out, so its bonds are there to put them by. */
async function openDipoles(doc: Doc, dipoles: readonly Dipole[], layOut: LayOut): Promise<[number, number][]> {
  const out: [number, number][] = [], opened = new Map<number, number[]>();
  for (const [p, q, zp, zq] of dipoles) {
    if (p !== q) { out.push([p, q]); continue; }
    if (!opened.has(p)) opened.set(p, doc.atoms.get(p)?.label ? await openLabel(doc, p, layOut) : [...doc.atoms.keys()]);
    const made = new Set(opened.get(p));
    // (a C=O's dipole goes to its double-bonded oxygen, not to the OH beside it)
    const bond = [...doc.bonds.values()].sort((b, c) => c.order - b.order).flatMap((b): [number, number][] => [[b.a1, b.a2], [b.a2, b.a1]])
      .find(([x, y]) => made.has(x) && made.has(y) && doc.atoms.get(x)!.z === zp && doc.atoms.get(y)!.z === zq && !out.some(([i, j]) => i === x && j === y));
    if (bond) out.push(bond);
  }
  return out;
}

/** The group a site is in, drawn out where it is an abbreviation (CO2H, CH2OH): the site's own atom, or null. */
async function openSite(doc: Doc, id: number, z: number, form: SiteForm, layOut: LayOut): Promise<number | null> {
  const a = doc.atoms.get(id);
  if (!a) return null;
  if (!a.label || ONE_ATOM.test(a.label.trim())) return a.label || a.z === z ? id : null;
  const made = await openLabel(doc, id, layOut);
  const fits = made.filter((x) => { const m = doc.atoms.get(x)!; return !m.label && m.z === z && (form !== 'base' || m.charge < 0 || undrawnHydrogens(doc, x) > 0); });
  if (fits.length > 1 && z === 6) {
    // (an acidic C–H is beside what stabilizes its anion: the CH₂ of an Et on a C=O, not its CH₃)
    const pulls = (x: number) => doc.neighbors(x).some((n) => n.z === 15 || n.z === 16 || doc.bondOrderSum(n.id) !== doc.degree(n.id));
    const beside = fits.filter(pulls);
    if (beside.length === 1) return beside[0];
  }
  // (two that could be meant: better none than the wrong one)
  return fits.length === 1 ? fits[0] : null;
}

const boxOf = (s: Rect): Rect => boxOfPoints([{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]);
const middle = (b: Rect): Vec => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });

/** Draw an atom's lone pairs and charge, and say where the pair that acts and the charge are. */
function showElectrons(doc: Doc, measure: MeasureOf, id: number, form: SiteForm, way?: Vec): Rect[] {
  const m = measure(doc), a = doc.atoms.get(id)!;
  doc.bulk(() => {
    const more = form === 'acid' && a.charge > 0 ? 0 : pairsMissing(doc, id);
    if (more) drawPairs(doc, m, id, more);
    if (a.charge) chargesByAtoms(doc, m, [id]);
  });
  // (a sign squeezed in between two pairs is off its usual places, so by what it is fastened to)
  const signs = [...doc.shapes.values()].filter((s) => /^(Circle)?(Plus|Minus)$/.test(s.symbol ?? '') && ((s.pin?.on === 'atom' && s.pin.ref[0] === id) || placedSign(doc, m, s) === id)).map(boxOf);
  // (or it is written beside a carbon, or last in the atom's label)
  if (a.charge && !signs.length && (a.z !== 6 || a.label)) { const b = m.atomBoxes(a).pop(); if (b) signs.push(b); }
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
  while (out.length < found.length) {
    const now = out[out.length - 1].c;
    const left = found.filter((x) => !used.has(x.i));
    if (!left.length) break;
    const next = left.map((x) => ({ x, n: steps(now, x.c) })).sort((p, q) => p.n - q.n)[0].x;
    used.add(next.i);
    out.push(next);
  }
  // (past the most a student will watch, ring carbons go first: what the charge reaches beyond them is the point)
  for (let k = out.length - 1; k > 0 && out.length > MOST_VIEWS; k--) if (f.sites[out[k].i].z === 6) out.splice(k, 1);
  out.splice(MOST_VIEWS);
  return out.map(({ c, i }) => ({ c, at: f.sites[i].id }));
}

/** What a structure is made of, to check that only the H⁺ meant was moved. */
interface Census { heavy: string; hydrogens: number; charge: number; labels: boolean }
function census(doc: Doc): Census {
  const heavy: string[] = [];
  let hydrogens = 0, charge = 0, labels = false;
  for (const a of doc.atoms.values()) {
    charge += ionCharge(a, doc);
    const typed = a.label && ONE_ATOM.exec(a.label.trim());
    if (typed) { heavy.push(`#${elementNumber(typed[1])}`); hydrogens += [...a.label!.matchAll(/H(\d?)/g)].reduce((t, m) => t + Number(m[1] || 1), 0); }
    else if (a.label) { heavy.push(a.label); labels = true; }
    else if (a.z === 1) hydrogens++;
    else { heavy.push(`#${a.z}`); hydrogens += undrawnHydrogens(doc, a.id); }
  }
  return { heavy: heavy.sort().join(' '), hydrogens, charge, labels };
}

/** What to show for a pKa site, or null where it can't be drawn (a label that can't be read, no hydrogen to lose). */
export async function sitePreview(drawing: Doc, ask: SiteAsk, layOut: LayOut, measure: MeasureOf = plainMeasure, color?: string): Promise<SitePreview | null> {
  if (!drawing.atoms.has(ask.atom)) return null;
  const atoms = drawing.fragmentOf(ask.atom);
  const doc = structureCopy(drawing, atoms), shapes = new Set(doc.shapes.keys());
  const site = await openSite(doc, ask.atom, ask.z, ask.form, layOut);
  if (site === null) return null;
  // (the N–H of a ring drawn with a circle has its H only once the bonds are written out)
  if (doc.adj.get(site)!.some((b) => doc.bonds.get(b)!.order === 1.5) && !writeAlternating(doc)) return null;
  const dipolesHere = await openDipoles(doc, ask.dipoles ?? [], layOut);
  let shift: { way?: Vec } | null = {}, meant: Census | null = null;
  doc.bulk(() => {
    plainAtom(doc, site);
    const before = census(doc);
    // (a site drawn as its ion is in that form already; an ammonium's free base has one H⁺ less)
    const q = doc.atoms.get(site)!.charge;
    if (ask.form === 'free' ? q > 0 : ask.form === 'base' ? q >= 0 : q <= 0) shift = shiftProton(doc, site, ask.form === 'acid' ? 1 : -1, measure);
    // (a boronic acid takes OH⁻ instead)
    if (ask.form === 'base' && doc.neighbors(site).some((n) => n.z === 5)) shift = null;
    // whatever was done to draw it, it is the structure drawn with one H⁺ less (or more), or as it was where the site is in that form already
    const by = ask.form === 'free' ? (q > 0 ? -1 : 0) : ask.form === 'base' ? (q >= 0 ? -1 : 0) : q <= 0 ? 1 : 0, now = census(doc);
    if (now.heavy !== before.heavy || now.hydrogens - before.hydrogens !== by || now.charge - before.charge !== by) shift = null;
    meant = now;
    for (const id of ask.ions ?? []) {
      plainAtom(doc, id);
      const a = doc.atoms.get(id);
      if (!a || id === site || a.charge || a.label || doc.bondOrderSum(id) !== doc.degree(id)) continue;
      if (a.z === 7) shiftProton(doc, id, 1, measure);
      else if (a.z === 8) shiftProton(doc, id, -1, measure);
      if (a.z === 7 || a.z === 8) chargesByAtoms(doc, measure(doc), [id]);
    }
    // (each other group shown charged gained or lost an H⁺ with its charge)
    const now2 = census(doc);
    if (meant && (now2.heavy !== meant.heavy || now2.hydrogens - meant.hydrogens !== now2.charge - meant.charge)) shift = null;
    meant = now2;
  });
  if (!shift) return null;
  const way = (shift as { way?: Vec }).way;
  const done = (d: Doc, at: number, from?: Vec): SiteView => {
    const glow = showElectrons(d, measure, at, ask.form, from);
    let dipoles: number[] = [];
    if (dipolesHere.length) d.bulk(() => { dipoles = drawDipoles(d, dipolesHere, color); });
    return { doc: d, glow, dipoles, at };
  };
  const all = (views: SiteView[]): SitePreview => ({ form: ask.form, views, box: views.map((v) => extent(v.doc, measure(v.doc))).reduce(unionRect), atoms, shapes });
  if (ask.spread) {
    const r = await resonanceWithGroups(doc, [site], layOut, true);
    // (a carbanion beside an S=O is stabilized by its pull: no C=S structure is shown for it, as none is told)
    const onSulfur = (id: number) => doc.atoms.get(site)?.z === 6 && doc.atoms.get(id)?.z === 8 && doc.neighbors(id).some((n) => n.z === 16);
    const places = typeof r === 'string' ? [] : placesOf(r, site, ask.form).filter((p) => !onSulfur(p.at));
    if (typeof r !== 'string' && places.length > 1) {
      const same = (d: Doc) => { const c = census(d); return c.charge === meant!.charge && (c.labels || meant!.labels || (c.heavy === meant!.heavy && c.hydrogens === meant!.hydrogens)); };
      const views = places.map((p, i) => done(contributorDrawing(r, p.c, places[i + 1]?.c, measure), p.at, i ? undefined : way));
      if (views.every((v) => same(v.doc))) return all(views);
    }
  }
  return all([done(doc, site, way)]);
}
