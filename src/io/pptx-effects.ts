// A design shape's Shape Effects in PowerPoint's own words: the effect list (glow, shadow,
// reflection, soft edges, in the order the format wants them) and a bevel as a 3-D top edge.

import type { BevelKind, Shape } from '../model';
import { BEVELS } from '../render/shape-fx';
import { dmlFraction } from './dml-color';
import { emuOf, hex6 } from './ooxml';

const EMU = 12700;
const emu = (pt: number) => Math.round(pt * EMU);
const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100000);

/**
 * The effect list (with the shadow's own XML, already written, in its place) and the bevel's
 * 3-D settings, to follow a shape's line in its spPr. Empty when it has none.
 */
export function effectsXml(s: Shape, outerShdw: string): string {
  const parts: string[] = [];
  // (a number missing or damaged in a tag is written as its default, never as NaN, which PowerPoint repairs)
  const n = (v: unknown, dflt: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);
  if (s.glow && n(s.glow.size, 0) > 0) parts.push(`<a:glow rad="${emu(s.glow.size)}"><a:srgbClr val="${hex6(s.glow.color)}"><a:alpha val="${pct(1 - n(s.glow.transparency, 0))}"/></a:srgbClr></a:glow>`);
  if (outerShdw) parts.push(outerShdw);
  if (s.reflection && n(s.reflection.size, 0) > 0) {
    const r = s.reflection;
    parts.push(`<a:reflection${n(r.blur, 0) > 0 ? ` blurRad="${emu(n(r.blur, 0))}"` : ''} stA="${pct(n(r.opacity, 0.5))}" stPos="0" endA="0" endPos="${pct(r.size)}" dist="${emu(Math.max(0, n(r.dist, 0)))}" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/>`);
  }
  if (s.softEdge && n(s.softEdge, 0) > 0) parts.push(`<a:softEdge rad="${emu(s.softEdge)}"/>`);
  const list = parts.length ? `<a:effectLst>${parts.join('')}</a:effectLst>` : '';
  const bevel = s.bevel && n(s.bevel.w, 0) > 0
    ? `<a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d><a:bevelT w="${emu(s.bevel.w)}" h="${emu(Math.max(0, n(s.bevel.h, s.bevel.w)))}" prst="${BEVEL_IDS.has(s.bevel.kind) ? s.bevel.kind : 'circle'}"/></a:sp3d>`
    : '';
  return list + bevel;
}

const kid = (el: Element | null | undefined, name: string): Element | null => {
  if (!el) return null;
  for (const c of Array.from(el.children)) if (c.localName === name) return c;
  return null;
};
/** A length in EMU ("3pt" too, as Strict files may have it), or `dflt` when there is none. */
const num = (el: Element | null, attr: string, dflt: number): number => {
  const v = el?.getAttribute(attr);
  const n = v ? emuOf(v) : NaN;
  return Number.isFinite(n) ? Math.max(0, Math.min(MOST_EFFECT * EMU, n)) : dflt;
};
/** The largest shadow, glow, soft edge or bevel read, in points (22 inches, PowerPoint's largest line and type): the schema allows millions of them. */
const MOST_EFFECT = 1584;
/** An effect's length in points, from a file: from 0 to the largest read. */
export const effectPt = (v: string | null): number => { const n = v ? emuOf(v) / EMU : 0; return Number.isFinite(n) ? Math.max(0, Math.min(MOST_EFFECT, n)) : 0; };
const BEVEL_IDS = new Set<string>(BEVELS.map((b) => b.id));

/** The element that lists a shape's or picture's effects: its a:effectLst, or its a:effectDag (ECMA-376 Part 1, 20.1.8.24, 20.1.8.25), with those in its containers (a:cont, 20.1.8.20), at any depth, in one list. */
export const effectsIn = (spPr: Element | null): Element | null => {
  const list = kid(spPr, 'effectLst'), dag = list ? null : kid(spPr, 'effectDag');
  if (list || !dag || !kid(dag, 'cont')) return list ?? dag;
  const all = dag.cloneNode(false) as Element, todo = Array.from(dag.children).reverse();
  // bounded: once for each element
  for (let el = todo.pop(); el; el = todo.pop()) if (el.localName === 'cont') for (let k = el.lastElementChild; k; k = k.previousElementSibling) todo.push(k); else all.appendChild(el.cloneNode(true));
  return all;
};

/**
 * A PowerPoint shape's glow, soft edges, reflection and bevel, read from its spPr. `colour`
 * reads a colour element (with the theme's colours); `alphaOf` its see-through amount (1 solid).
 */
export function readEffects(spPr: Element | null, colour: (el: Element | null) => string | null, alphaOf: (el: Element | null) => number): Pick<Shape, 'glow' | 'softEdge' | 'reflection' | 'bevel'> {
  const out: Pick<Shape, 'glow' | 'softEdge' | 'reflection' | 'bevel'> = {};
  const fx = effectsIn(spPr);
  const glow = kid(fx, 'glow');
  if (glow) {
    const c = Array.from(glow.children)[0] ?? null;
    out.glow = { color: colour(glow) ?? '#ffc000', size: num(glow, 'rad', 0) / EMU, transparency: +(1 - alphaOf(c)).toFixed(3) };
  }
  const soft = kid(fx, 'softEdge');
  if (soft) out.softEdge = num(soft, 'rad', 0) / EMU;
  const refl = kid(fx, 'reflection');
  if (refl) {
    const blur = num(refl, 'blurRad', 0) / EMU;
    out.reflection = { size: dmlFraction(refl.getAttribute('endPos'), 1), opacity: dmlFraction(refl.getAttribute('stA'), 1), dist: num(refl, 'dist', 0) / EMU, ...(blur ? { blur } : {}) };
  }
  const top = kid(kid(spPr, 'sp3d'), 'bevelT');
  if (top) {
    const prst = top.getAttribute('prst') ?? 'circle';
    out.bevel = { kind: (BEVEL_IDS.has(prst) ? prst : 'circle') as BevelKind, w: num(top, 'w', 76200) / EMU, h: num(top, 'h', 76200) / EMU };
  }
  return out;
}
