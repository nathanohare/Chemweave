// How a slide's contents split up when saved to PowerPoint: what stays PowerPoint text,
// pictures, shapes and tables, and which structures and schemes become one picture each.
// Kept apart from the PowerPoint writer so animations can use it without loading the writer.

import { applyBase, takesAction, type Doc, type Caption, type Shape, type Arrow, type OleMark } from '../model';
import type { Rect } from '../geom';
import { layoutText, PPT_SINGLE, type Measure } from '../text/layout';
import { arialWidth } from '../text-metrics';
import { arrowPoints, shapeBox, boxOf, shapeOrder, isElbow, turnsIn } from '../objects';
import { figureHeld } from '../editor/frames';
import type { Selection } from '../editor/editor';
import type { StackItem } from '../editor/stacking';

/** A slide's contents sorted for PowerPoint. */
export interface SlideParts {
  /** Titles, text placeholders and text boxes: PowerPoint text. */
  texts: Caption[];
  /** Pictures. */
  pictures: Shape[];
  /** Boxes, ovals and lines away from structures: PowerPoint shapes. */
  shapes: Shape[];
  /** Tables: PowerPoint tables. */
  tables: Shape[];
  /** Connectors between design shapes (and elbow arrows): PowerPoint connectors. */
  connectors: Arrow[];
  /** Structures and schemes, each with the captions, arrows and shapes around it: one picture each. */
  drawings: Selection[];
  /** The drawings that are ChemDraw objects from PowerPoint (saved back as ChemDraw objects). */
  chemdraw: Map<Selection, OleMark>;
  /** Text, arrows and shapes each saved as an object of their own: a frame's picture leaves out those it holds. */
  apart: Pick<Selection, 'captions' | 'arrows' | 'shapes'>;
  /** SmartArt-style diagrams: their frame (which keeps the text), shapes and connectors, each saved as one group. */
  diagrams: SlideDiagram[];
}

export interface SlideDiagram { frame: Shape; shapes: Shape[]; connectors: Arrow[] }

/** A slide's diagrams, and what belongs to them (which is saved in their groups, not on its own). */
export function slideDiagrams(doc: Doc): { diagrams: SlideDiagram[]; shapes: Set<number>; arrows: Set<number> } {
  const diagrams: SlideDiagram[] = [];
  const shapes = new Set<number>(), arrows = new Set<number>();
  for (const sh of doc.shapes.values()) {
    if (!sh.diagram || !sh.frame) continue;
    const members = sh.frame.shapes.map((id) => doc.shapes.get(id)).filter((x): x is Shape => !!x && x.kind === 'geo');
    const links = sh.frame.arrows.map((id) => doc.arrows.get(id)).filter((x): x is Arrow => !!x);
    shapes.add(sh.id);
    for (const x of members) shapes.add(x.id);
    for (const x of links) arrows.add(x.id);
    diagrams.push({ frame: sh, shapes: shapeOrder(members), connectors: links });
  }
  return { diagrams, shapes, arrows };
}

/** A ChemDraw object kept as one (not a plain structure marked only for its name and Hide, OleMark.plain). */
const isObject = (ole: OleMark | undefined): boolean => !!ole && !ole.plain;
/**
 * Kept in a structure's picture, never PowerPoint text or a connector of its own: part of a ChemDraw object, or of a
 * plain structure hidden in the Selection Pane (whose picture is what is hidden).
 */
const inPicture = (ole: OleMark | undefined): boolean => !!ole && (!ole.plain || !!ole.hidden);

/**
 * A shape of a plain structure hidden in the Selection Pane (one converted from a ChemDraw object:
 * OleMark.plain) that PowerPoint keeps as a picture, table or shape of its own: hidden with it, as
 * the writers read a shape's own Hide (a copy; the slide's shape is left as it is).
 */
const hiddenWith = (sh: Shape): Shape => (sh.ole?.hidden && !sh.hidden ? { ...sh, hidden: true } : sh);

/**
 * What hides a hidden arrow PowerPoint has no line for (a curved or equilibrium arrow): it goes in a
 * picture of its own, which is hidden and has its name, as a hidden plain structure's (OleMark.plain).
 */
const hiddenArrow = (r: Arrow, hide = !!r.hidden): OleMark | undefined => (hide && !isObject(r.ole) ? { id: -r.id, prog: '', plain: true, ...(r.name?.trim() ? { name: r.name.trim() } : {}), hidden: true } : r.ole);

const emptySel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

/** How far a structure's box reaches past its atoms, and how near two boxes are to be one object. */
const reachOf = (doc: Doc) => ({ pad: doc.style.labelSize * 0.6, gap: 0.75 * doc.style.bondLength });

/** How near two boxes of splitSlide's are to be one object, and how far a structure's box reaches past its atoms. */
export const reachBeside = (doc: Doc): { gap: number; pad: number } => reachOf(doc);

/**
 * The box round everything a selection holds, as splitSlide measures it for the grouping (a
 * structure's reaches `pad` past its atoms, and text is laid out as PowerPoint lays it out). Null
 * when it holds nothing. This is not editor/arrange's selectionBox, which is what the show draws.
 */
export function partBox(doc: Doc, s: Selection, measure: Measure = arialMeasure): Rect | null {
  const { pad } = reachOf(doc);
  const out = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
  const take = (r: Rect) => { out.x1 = Math.min(out.x1, r.x1); out.y1 = Math.min(out.y1, r.y1); out.x2 = Math.max(out.x2, r.x2); out.y2 = Math.max(out.y2, r.y2); };
  const pts = [...s.atoms].map((id) => doc.atoms.get(id)).filter((a): a is NonNullable<typeof a> => !!a);
  if (pts.length) { const b = boxOf(pts); take({ x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad }); }
  for (const id of s.arrows) { const r = doc.arrows.get(id); if (r) take(boxOf(arrowPoints(r, 12, turnsIn(doc.shapes)))); }
  for (const id of s.shapes) { const sh = doc.shapes.get(id); if (sh) take(shapeBox(sh)); }
  for (const id of s.captions) {
    const c = doc.captions.get(id);
    if (!c) continue;
    const base = c.ph ? doc.textStyles?.[c.ph] : undefined;
    const lay = layoutText({ ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, measure);
    take({ x1: c.x + lay.box.x1, y1: c.y + lay.box.y1, x2: c.x + lay.box.x2, y2: c.y + lay.box.y2 });
  }
  return out.x1 === Infinity ? null : out;
}

/** The lowest atom of the structures so near the atoms in box `b` that they are one object with them (splitSlide), if any. */
export function structureBeside(doc: Doc, b: Rect): number | undefined {
  const { pad, gap } = reachOf(doc), far = 2 * pad + gap;
  let low: number | undefined;
  for (const frag of doc.fragments()) {
    const pts = [...frag].map((id) => doc.atoms.get(id)!), o = boxOf(pts);
    if (o.x1 - far > b.x2 || o.x2 + far < b.x1 || o.y1 - far > b.y2 || o.y2 + far < b.y1) continue;
    // (a piece or a ChemDraw object is an object of its own)
    if (pts.some((a) => a.piece !== undefined || isObject(a.ole))) continue;
    for (const a of pts) if (low === undefined || a.id < low) low = a.id;
  }
  return low;
}

/**
 * Sort a slide's drawing: structures, arrows, brackets and anything close to them group into
 * schemes (each saved as one picture); titles, text boxes, pictures and lone shapes stay
 * separate so PowerPoint can edit them.
 */
export function splitSlide(doc: Doc, measure: Measure = arialMeasure): SlideParts {
  const { gap, pad } = reachOf(doc);
  type Item = { box: Rect; chem: boolean; add: (s: Selection) => void; text?: Caption; shape?: Shape; piece?: number; ole?: OleMark };
  // (what a hidden figure holds is hidden with it, though it has no Hide of its own; the reader gives it back to the figure:
  // pptx-read's figureParts)
  const held = figureHeld(doc).hidden;
  const items: Item[] = [];
  const texts: Caption[] = [];
  const pictures: Shape[] = [];
  const tables: Shape[] = [];
  const geos: Shape[] = [];
  for (const frag of doc.fragments()) {
    const pts = [...frag].map((id) => doc.atoms.get(id)!);
    const b = boxOf(pts);
    const piece = pts.find((a) => a.piece !== undefined)?.piece;
    // a structure drawn onto one from a ChemDraw object (a bond added to it) is part of that object
    const ole = pts.find((a) => isObject(a.ole))?.ole ?? pts.find((a) => a.ole)?.ole ?? (held.atoms.has(pts[0].id) ? { id: -pts[0].id, prog: '', plain: true, hidden: true } : undefined);
    items.push({
      box: { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad }, chem: true, ...(piece !== undefined ? { piece } : {}), ...(ole ? { ole } : {}),
      add: (s) => {
        for (const id of frag) {
          s.atoms.add(id);
          for (const bid of doc.adj.get(id) ?? []) s.bonds.add(bid);
        }
      },
    });
  }
  const dia = slideDiagrams(doc);
  const connectors: Arrow[] = [];
  // (and lines drawn in PowerPoint stay PowerPoint lines, while they are ones PowerPoint can draw)
  // (a plain structure's arrows as any structure's, unless it is hidden: OleMark.plain)
  // (and one with a wavy line that joins no shapes goes in a picture: PowerPoint has no wavy line)
  const own = (r: Arrow) => !inPicture(r.ole) && (!!(r.from || r.to || (isElbow(r) && r.line !== 'wavy')) || pptLine(r));
  for (const r of doc.arrows.values()) if (!dia.arrows.has(r.id) && own(r)) connectors.push(held.arrows.has(r.id) && !r.hidden ? { ...r, hidden: true } : r);
  for (const r of doc.arrows.values()) if (!dia.arrows.has(r.id) && !own(r)) items.push({ box: boxOf(arrowPoints(r, 12, turnsIn(doc.shapes))), chem: true, add: (s) => s.arrows.add(r.id), ...(r.piece !== undefined ? { piece: r.piece } : {}), ...(hiddenArrow(r, held.arrows.has(r.id)) ? { ole: hiddenArrow(r, held.arrows.has(r.id)) } : {}) });
  for (const sh of doc.shapes.values()) {
    if (sh.picture) continue; // a stand-in for a picture from a ChemDraw file
    if (dia.shapes.has(sh.id)) continue;
    // everything from a ChemDraw object goes back in it (its boxes, tables and pictures too)
    if (isObject(sh.ole)) { items.push({ box: shapeBox(sh), chem: true, add: (s) => s.shapes.add(sh.id), shape: sh, ole: sh.ole }); continue; }
    if (sh.kind === 'picture') { pictures.push(hiddenWith(sh)); continue; }
    if (sh.kind === 'table') { if (sh.table) tables.push(hiddenWith(sh)); continue; }
    // a Smart Scheme's frame goes in its scheme's picture (in the scheme's ChemDraw data), so it finds its scheme again when read back
    // (and so does the dashed box a species or reagent waits in, which its steps name)
    if (sh.smart || sh.holder) { items.push({ box: shapeBox(sh), chem: true, add: (s) => s.shapes.add(sh.id), shape: sh, ...(sh.piece !== undefined ? { piece: sh.piece } : {}) }); continue; }
    // design shapes stay PowerPoint shapes even beside structures (boxes round a structure, flasks under one),
    // and so do boxes, ovals and lines drawn in PowerPoint (a white box over part of a scheme)
    // (and a box or oval with an action on a click, which a picture has no place for)
    if (sh.kind === 'geo' || (sh.link && takesAction(sh)) || (sh.ppt && (sh.kind === 'rect' || sh.kind === 'oval' || sh.kind === 'line'))) { geos.push(hiddenWith(sh)); continue; }
    // ring fills sit under their structure, in its picture (and so does an orbital's sphere or
    // ring, whose settings its picture's ChemDraw data keeps)
    const chem = sh.kind === 'bracket' || sh.kind === 'symbol' || sh.kind === 'ring' || (sh.kind === 'oval' && !!sh.orb);
    if (sh.hidden && !chem) { geos.push(sh); continue; }
    // (a hidden plain structure's shapes stay in its picture, which is what is hidden)
    items.push({ box: shapeBox(sh), chem: chem || inPicture(sh.ole), add: (s) => s.shapes.add(sh.id), shape: sh, ...(sh.piece !== undefined ? { piece: sh.piece } : {}), ...(sh.ole ? { ole: sh.ole } : {}) });
  }
  for (const c of doc.captions.values()) {
    // titles, text placeholders and text boxes are always PowerPoint text
    // (and hidden text, kept hidden in PowerPoint rather than left out of a structure's picture;
    // and linked text, such as a compound number linking back to where it was first shown, whose
    // link would be lost in a picture even when it sits under its structure)
    if (!inPicture(c.ole) && held.captions.has(c.id)) { texts.push(c.hidden ? c : { ...c, hidden: true }); continue; }
    if (!inPicture(c.ole) && (c.ph || c.wrap !== undefined || c.hidden || c.runs.some((r) => r.link))) { texts.push(c); continue; }
    const lay = layoutText({ ...c, single: PPT_SINGLE }, doc.style.captionSize, measure);
    items.push({ box: { x1: c.x + lay.box.x1, y1: c.y + lay.box.y1, x2: c.x + lay.box.x2, y2: c.y + lay.box.y2 }, chem: inPicture(c.ole), add: (s) => s.captions.add(c.id), text: c, ...(c.piece !== undefined ? { piece: c.piece } : {}), ...(c.ole ? { ole: c.ole } : {}) });
  }
  // group things that touch (within the gap), by joining groups
  const parent = items.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const near = (a: Rect, b: Rect) => a.x1 - gap <= b.x2 && b.x1 - gap <= a.x2 && a.y1 - gap <= b.y2 && b.y1 - gap <= a.y2;
  // pieces (Auto-Animate Steps) stay apart from everything else, and each is one whatever its gaps
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      // so do ChemDraw objects: each is one object, and nothing else joins it
      const oi = items[i].ole, oj = items[j].ole;
      if (isObject(oi) || isObject(oj)) { if (isObject(oi) && isObject(oj) && oi?.id === oj?.id) parent[find(i)] = find(j); continue; }
      // (a plain structure groups as any structure does, whatever its mark's id: only one hidden in the Selection Pane
      // stays apart from what is shown, so hiding its picture hides nothing else)
      // (and an arrow hidden on its own from everything: hiddenArrow)
      if (!!oi?.hidden !== !!oj?.hidden || ((oi?.id ?? 0) < 0 || (oj?.id ?? 0) < 0)) continue;
      const a = items[i].piece, b = items[j].piece;
      if (a !== undefined || b !== undefined ? a === b : near(items[i].box, items[j].box)) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Item[]>();
  items.forEach((it, i) => {
    const g = groups.get(find(i)) ?? [];
    g.push(it);
    groups.set(find(i), g);
  });
  const drawings: Selection[] = [];
  const chemdraw = new Map<Selection, OleMark>();
  const shapes: Shape[] = [];
  for (const g of groups.values()) {
    if (g.some((it) => it.chem)) {
      const s = emptySel();
      for (const it of g) it.add(s);
      drawings.push(s);
      // (a plain mark only names or hides the picture: OleMark.plain)
      const ole = g.find((it) => isObject(it.ole))?.ole ?? g.find((it) => it.ole)?.ole;
      if (ole) chemdraw.set(s, ole);
    } else {
      for (const it of g) {
        if (it.text) texts.push(it.text);
        else if (it.shape) shapes.push(it.shape);
      }
    }
  }
  // top to bottom, then left to right, as people read (and as PowerPoint tabs through them; a ChemDraw object that is only text has its text's place)
  const top = (s: Selection) => Math.min(...[...s.atoms].map((id) => doc.atoms.get(id)!.y), ...[...s.arrows].map((id) => doc.arrows.get(id)!.tail.y), ...[...s.shapes].map((id) => doc.shapes.get(id)!.y1), ...[...s.captions].map((id) => doc.captions.get(id)!.y));
  drawings.sort((a, b) => top(a) - top(b));
  const apart = {
    captions: new Set(texts.map((c) => c.id)),
    arrows: new Set([...connectors.map((r) => r.id), ...dia.arrows]),
    shapes: new Set([...[...pictures, ...shapes, ...geos, ...tables].map((s) => s.id), ...dia.shapes]),
  };
  for (const [s, ole] of chemdraw) if (ole.id < 0) for (const id of s.arrows) apart.arrows.add(id);
  return { texts, pictures, shapes: shapeOrder([...shapes, ...geos]), tables, drawings, chemdraw, connectors, apart, diagrams: dia.diagrams };
}

/** About where an object is on the slide (to tell whether two overlap), or null when it has no size. */
export function roughBox(doc: Doc, it: StackItem): Rect | null {
  switch (it.kind) {
    case 'shape': { const s = doc.shapes.get(it.ids[0]); return s ? shapeBox(s) : null; }
    case 'arrow': { const r = doc.arrows.get(it.ids[0]); return r ? boxOf(arrowPoints(r, 12, turnsIn(doc.shapes))) : null; }
    case 'caption': {
      const c = doc.captions.get(it.ids[0]);
      if (!c) return null;
      // (a title or text with no size of its own is as big as its master has it)
      const base = c.ph ? doc.textStyles?.[c.ph] : undefined;
      const lay = layoutText({ ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE }, base?.size ?? doc.style.captionSize, arialMeasure);
      return { x1: c.x + lay.box.x1, y1: c.y + lay.box.y1, x2: c.x + lay.box.x2, y2: c.y + lay.box.y2 };
    }
    case 'structure': {
      const pts = it.ids.map((id) => doc.atoms.get(id)).filter((a): a is NonNullable<typeof a> => !!a);
      if (!pts.length) return null;
      const b = boxOf(pts), pad = doc.style.labelSize * 0.6;
      return { x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad };
    }
  }
}

/**
 * A line or arrow drawn in PowerPoint that PowerPoint can still draw as a line: straight, with
 * plain heads at either end, solid or dashed (not an equilibrium, curved or crossed-out arrow
 * made of it here since).
 */
export function pptLine(r: Arrow): boolean {
  const plain = (h: Arrow['headStyle']) => h === 'none' || h === 'full';
  return !!r.ppt && !r.sweep && !r.bez && !r.equilibrium && !r.noGo && !r.dipole && !r.shaftSpacing && (r.line === 'solid' || r.line === 'dashed') && plain(r.headStyle) && plain(r.tailStyle);
}

export const arialMeasure: Measure = (t, size, _family, style) => arialWidth(t, size, /bold/.test(style));
