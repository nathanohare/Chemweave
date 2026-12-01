// Describing a drawing object by object, and comparing a drawing with a copy another program
// saved (ChemDraw, PowerPoint, Word), for automated round-trip checks: each object of the
// original is reported as the same, changed (moved, resized, its text or settings), changed kind
// (a TLC plate that came back as loose ovals and lines, a crystal structure as a plain picture),
// or lost, and each object only the copy has as added. Objects are the ones the app picks: a
// figure (its frame and everything drawn in it) is one object, a structure is one, and each other
// text, arrow and shape is one.

import type { Doc, Shape } from '../model';
import { shapeBox } from '../objects';
import { CHIRAL_FLAGS, enhancedText } from '../model';
import { figureKind, withHeadlessMeasure } from './figures';
import { structures, type Drawing } from './ops';
import { installDom } from './engine';

type Box = { x1: number; y1: number; x2: number; y2: number };

/** One object of a drawing, as describe_objects lists it and compare_drawings compares it. */
export interface DrawnObject {
  /** Its place in the list, counting from 1. */
  n: number;
  /** What it is: a figure's kind ("TLC plate", "energy diagram"), "structure", "text", "arrow", or a shape's ("oval", "line", "picture"…). */
  kind: string;
  /** Its extent on the page, in points (y down). */
  box: Box;
  /** Its text: a text box's, a figure's labels, a chiral flag's word. */
  text?: string;
  /** What else tells it apart: a figure's settings, a structure's formula and SMILES. */
  details?: Record<string, unknown>;
  /** For a figure: how many objects are drawn inside it. */
  parts?: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const roundBox = (b: Box): Box => ({ x1: r2(b.x1), y1: r2(b.y1), x2: r2(b.x2), y2: r2(b.y2) });
const join = (bs: Box[]): Box | null => (bs.length ? { x1: Math.min(...bs.map((b) => b.x1)), y1: Math.min(...bs.map((b) => b.y1)), x2: Math.max(...bs.map((b) => b.x2)), y2: Math.max(...bs.map((b) => b.y2)) } : null);
const capText = (doc: Doc, id: number) => doc.captions.get(id)?.runs.map((r) => r.text).join('').trim() ?? '';
const shapeText = (s: Shape) => s.text?.runs.map((r) => r.text).join('').trim() ?? '';

/** A figure's settings that say what it shows (not how it looks), to tell whether a copy kept them. */
function figureDetails(s: Shape): Record<string, unknown> {
  const p = s.plate;
  if (p?.kind === 'tlc' || p?.kind === 'gel') return { lanes: p.lanes.map((l) => `${l.label}: ${l.marks}`), note: p.note };
  if (p?.kind === 'mo' && p.mo) return { titles: p.mo.titles, levels: p.mo.levels.map((l) => `${l.column} ${l.label} ×${l.n} ${l.electrons}e`) };
  if (p?.kind === 'crystal' && p.crystal) return { name: p.crystal.name, atoms: p.crystal.atoms.length, bonds: p.crystal.bonds.length };
  if (s.energy) return { quantity: s.energy.quantity, unit: s.energy.unit, paths: s.energy.paths.map((q) => q.points.map((x) => `${x.label} ${x.g ?? '-'}`).join(', ')) };
  if (s.torsion) return { unit: s.torsion.unit, extrema: s.torsion.extrema.map((x) => `${x.kind} ${Math.round(x.phi)}°`) };
  if (s.newman) return { kind: s.newman.kind, front: s.newman.front.map((g) => g.label), back: s.newman.back.map((g) => g.label), turn: s.newman.turn };
  if (s.chart) return { type: s.chart.chart.kind, data: s.chart.cells };
  if (s.math) return { tex: s.math.tex };
  return {};
}

/**
 * The objects of a drawing, in the order the file holds them: figures first (each with the parts
 * drawn in it counted, not listed), then structures, text, arrows and other shapes. With
 * `chemistry`, each structure's formula and SMILES (RDKit), as read_drawing gives them.
 */
export async function drawnObjects(doc: Doc, chemistry = true): Promise<DrawnObject[]> {
  installDom();
  const out: Omit<DrawnObject, 'n'>[] = [];
  const inFigure = { atoms: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
  // (each structure's formula and SMILES first: the measuring below is done all at once)
  const facts = chemistry && doc.atoms.size ? await structures(doc).catch(() => null) : null;
  return withHeadlessMeasure(doc, (m) => {
    const capBox = (id: number) => m.captionBox(doc.captions.get(id)!);
    // figures, and other frames that hold parts (a diagram, a frame round a scheme)
    for (const s of doc.shapes.values()) {
      const kind = figureKind(s);
      if (!kind && !s.frame) continue;
      const f = s.frame;
      if (f) {
        for (const a of f.atoms) inFigure.atoms.add(a);
        for (const c of f.captions) inFigure.captions.add(c);
        for (const a of f.arrows) inFigure.arrows.add(a);
        for (const x of f.shapes) inFigure.shapes.add(x);
      }
      inFigure.shapes.add(s.id);
      const texts = f ? f.captions.map((c) => capText(doc, c)).filter(Boolean) : [];
      out.push({
        kind: kind ?? 'frame', box: roundBox(shapeBox(s)),
        ...(texts.length ? { text: texts.join(' | ') } : {}),
        ...(kind ? { details: figureDetails(s) } : {}),
        ...(f ? { parts: f.atoms.length + f.captions.length + f.arrows.length + f.shapes.length } : {}),
      });
    }
    // structures (atoms joined by bonds), outside figures
    const frags = doc.fragments().map((ids) => [...ids].filter((id) => !inFigure.atoms.has(id))).filter((ids) => ids.length);
    const allFrags = doc.fragments();
    for (const ids of frags) {
      const atoms = ids.map((id) => doc.atoms.get(id)!);
      const boxes = atoms.flatMap((a) => { const b = m.atomBoxes(a); return b.length ? b : [{ x1: a.x, y1: a.y, x2: a.x, y2: a.y }]; });
      const bonds = new Set(ids.flatMap((id) => doc.adj.get(id) ?? []));
      const i = allFrags.findIndex((f) => f.has(ids[0]));
      const fact = facts?.[i];
      const enh = atoms.map((a) => (a.enhStereo ? enhancedText(a.enhStereo) : '')).filter(Boolean).sort();
      out.push({
        kind: 'structure', box: roundBox(join(boxes)!),
        details: {
          atoms: atoms.filter((a) => !a.multi).length, bonds: bonds.size,
          ...(fact?.formula ? { formula: fact.formula } : {}), ...(fact?.smiles ? { smiles: fact.smiles } : {}),
          ...(enh.length ? { stereoGroups: enh } : {}),
        },
      });
    }
    for (const c of doc.captions.values()) {
      if (inFigure.captions.has(c.id)) continue;
      out.push({ kind: 'text', box: roundBox(capBox(c.id)), text: capText(doc, c.id) });
    }
    for (const a of doc.arrows.values()) {
      if (inFigure.arrows.has(a.id)) continue;
      const pts = [a.tail, a.head];
      out.push({ kind: 'arrow', box: roundBox(join(pts.map((p) => ({ x1: p.x, y1: p.y, x2: p.x, y2: p.y })))!) });
    }
    for (const s of doc.shapes.values()) {
      if (inFigure.shapes.has(s.id)) continue;
      const flag = s.kind === 'symbol' && s.symbol && CHIRAL_FLAGS[s.symbol as keyof typeof CHIRAL_FLAGS];
      const kind = flag ? 'chiral flag' : s.kind === 'geo' ? `shape (${s.geo ?? 'geo'})` : s.kind;
      const t = flag ? String(s.symbol) : shapeText(s);
      out.push({ kind, box: roundBox(shapeBox(s)), ...(t ? { text: t } : {}) });
    }
    return out.map((o, i) => ({ n: i + 1, ...o }));
  });
}

// ------------------------------------------------------------------ comparing

export type CompareStatus = 'same' | 'changed' | 'changed kind' | 'lost' | 'added';

export interface CompareRow {
  status: CompareStatus;
  kind: string;
  /** The object in the original and in the copy (its number in describe_objects' list, its box). */
  original?: { n: number; box: Box };
  copy?: { n: number; box: Box };
  /** For a changed kind: what the copy has in its place, counted by kind ("6 oval, 4 text"). */
  became?: string;
  reasons?: string[];
}

export interface CompareResult {
  summary: Record<CompareStatus, number>;
  /** How far the copy's drawing as a whole sits from the original's (taken off before comparing places). */
  shift: { dx: number; dy: number };
  rows: CompareRow[];
}

const centre = (b: Box) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });
const dist = (a: Box, b: Box) => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);
const area = (b: Box) => Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
const overlap = (a: Box, b: Box) => area({ x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) });
const inside = (p: { x: number; y: number }, b: Box, pad: number) => p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad;
const moveBox = (b: Box, dx: number, dy: number): Box => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
const norm = (t: string | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Kinds a figure is made of when it comes back in pieces (ovals, lines, text…), not a figure of another kind. */
const FIGURE_KINDS = new Set(['TLC plate', 'gel', 'MO diagram', 'd-orbital splitting diagram', 'crystal structure', 'energy diagram', 'torsion chart', 'Newman projection', 'sawhorse projection', 'chart', 'equation', 'diagram', 'table', 'frame']);

/**
 * Compare a drawing with its copy, object by object. `tolerance` is how far (points) an object may
 * move or change size and still be the same (3 when not given); the copy as a whole may sit
 * elsewhere on the page (the shift is taken off first, from the extent of all objects).
 */
export function compareObjects(a: DrawnObject[], b: DrawnObject[], tolerance = 3): CompareResult {
  const ext = (xs: DrawnObject[]) => join(xs.map((o) => o.box));
  const ea = ext(a), eb = ext(b);
  const dx = ea && eb ? r2(ea.x1 - eb.x1) : 0, dy = ea && eb ? r2(ea.y1 - eb.y1) : 0;
  const bb = b.map((o) => ({ ...o, box: moveBox(o.box, dx, dy) }));
  const used = new Set<number>();
  const rows: CompareRow[] = [];
  const unmatched: DrawnObject[] = [];
  // the same kind, nearest first: pairs closer than the objects' own size
  const pairs: { i: number; j: number; d: number }[] = [];
  a.forEach((o, i) => bb.forEach((p, j) => {
    if (o.kind !== p.kind) return;
    const d = dist(o.box, p.box);
    const reach = Math.max(4 * tolerance, 0.5 * Math.hypot(o.box.x2 - o.box.x1, o.box.y2 - o.box.y1));
    if (d <= reach) pairs.push({ i, j, d });
  }));
  pairs.sort((x, y) => x.d - y.d);
  const pairOf = new Map<number, number>();
  for (const p of pairs) if (!pairOf.has(p.i) && !used.has(p.j)) { pairOf.set(p.i, p.j); used.add(p.j); }
  a.forEach((o, i) => {
    const j = pairOf.get(i);
    if (j === undefined) { unmatched.push(o); return; }
    const p = bb[j];
    const reasons: string[] = [];
    const d = dist(o.box, p.box);
    if (d > tolerance) reasons.push(`moved ${r2(d)} pt`);
    const dw = (p.box.x2 - p.box.x1) - (o.box.x2 - o.box.x1), dh = (p.box.y2 - p.box.y1) - (o.box.y2 - o.box.y1);
    if (Math.abs(dw) > tolerance || Math.abs(dh) > tolerance) reasons.push(`resized by ${r2(dw)} × ${r2(dh)} pt`);
    if (norm(o.text) !== norm(p.text)) reasons.push(`text "${norm(o.text)}" became "${norm(p.text)}"`);
    if (o.parts !== undefined && p.parts !== undefined && o.parts !== p.parts) reasons.push(`${o.parts} parts became ${p.parts}`);
    for (const k of new Set([...Object.keys(o.details ?? {}), ...Object.keys(p.details ?? {})])) {
      const x = o.details?.[k], y = p.details?.[k];
      if (!same(x, y)) reasons.push(`${k}: ${JSON.stringify(x ?? null)} became ${JSON.stringify(y ?? null)}`);
    }
    rows.push({ status: reasons.length ? 'changed' : 'same', kind: o.kind, original: { n: o.n, box: o.box }, copy: { n: p.n, box: b[j].box }, ...(reasons.length ? { reasons } : {}) });
  });
  // what is left: an object whose place the copy fills with things of other kinds changed kind
  for (const o of unmatched) {
    const pad = tolerance;
    const big = area(o.box) > 0;
    const there = bb.map((p, j) => ({ p, j })).filter(({ p, j }) => !used.has(j) && p.kind !== o.kind && (
      big ? inside(centre(p.box), o.box, pad) && (area(p.box) === 0 || overlap(o.box, p.box) >= 0.5 * area(p.box)) : dist(o.box, p.box) <= pad));
    // a figure in pieces: what is left inside it; any other object: one object of another kind in its place
    const fits = FIGURE_KINDS.has(o.kind) ? there : there.filter(({ p }) => dist(o.box, p.box) <= Math.max(pad, 0.25 * Math.hypot(o.box.x2 - o.box.x1, o.box.y2 - o.box.y1))).slice(0, 1);
    if (!fits.length) { rows.push({ status: 'lost', kind: o.kind, original: { n: o.n, box: o.box } }); continue; }
    for (const { j } of fits) used.add(j);
    const counts = new Map<string, number>();
    for (const { p } of fits) counts.set(p.kind, (counts.get(p.kind) ?? 0) + 1);
    const became = [...counts].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${n} ${k}`).join(', ');
    const only = fits.length === 1 ? fits[0] : null;
    rows.push({ status: 'changed kind', kind: o.kind, original: { n: o.n, box: o.box }, ...(only ? { copy: { n: only.p.n, box: b[only.j].box } } : {}), became });
  }
  bb.forEach((p, j) => { if (!used.has(j)) rows.push({ status: 'added', kind: p.kind, copy: { n: p.n, box: b[j].box } }); });
  const summary: Record<CompareStatus, number> = { same: 0, changed: 0, 'changed kind': 0, lost: 0, added: 0 };
  for (const r of rows) summary[r.status]++;
  return { summary, shift: { dx: -dx, dy: -dy }, rows };
}

/** Compare two drawings (as read from their files), object by object. */
export async function compareDrawings(original: Drawing, copy: Drawing, tolerance = 3): Promise<CompareResult> {
  return compareObjects(await drawnObjects(original.doc), await drawnObjects(copy.doc), tolerance);
}
