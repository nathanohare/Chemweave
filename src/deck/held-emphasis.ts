// What emphasis effects (Grow/Shrink, Spin, Color Change, Transparency) played at earlier
// keyframes of a canvas slide have left things looking like, put into the drawing of a later
// keyframe's slide for PowerPoint and PDF (canvas-export.ts): the show keeps an effect once it has
// played, and a slide of its own starts from its drawing.

import type { Atom, Bond, Caption, Doc, Shape, TextRun } from '../model';
import type { Rect, Vec } from '../geom';
import { rotation, selectionBox, snapshot, transform, type Selection } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import { mapArrowPins, mapPin } from '../chem/pins';
import { scaleOwnWidths } from '../style';
import { mix } from '../design/plates';
import { isPenId } from '../design/geo';
import { paintedBox } from '../objects';
import { unionRect } from './canvas';
import { scaleArrow, scaleCaption, scaleShape } from './scale-drawing';
import { buildSteps, isEmphasis, mainAnims, partOf, partStates, targetOf, NO_EMPH, type Anim, type Effect, type Emph, type Part } from './animation';
import { nudgeOver } from '../chem/atom-place';

/** A part as emphasis has left it; `paras`: paragraphs of its text box with effects of their own. */
export interface Held { part: Part; emph: Emph; paras?: Map<number, Emph> }

/** The parts emphasis effects have changed once `before` has all played. */
export function heldAfter(parts: Part[], before: Anim[], size: { w: number; h: number }): Held[] {
  const main = mainAnims(before);
  if (!main.some((a) => isEmphasis(a.effect))) return [];
  const states = (list: Anim[]) => partStates(parts, list, buildSteps(list).length, -1, undefined, size);
  const paraOf = (a: Anim) => (a.target.kind === 'caption' ? a.target.para : undefined);
  const whole = states(main.filter((a) => paraOf(a) === undefined));
  const out = new Map<Part, Held>();
  for (const [part, st] of whole) if (st.emph) out.set(part, { part, emph: st.emph });
  // (a paragraph: what was done to the whole box and to it, in the order they played)
  const seen = new Set<string>();
  for (const a of main) {
    const para = paraOf(a), key = `${a.target.id}#${para}`;
    if (para === undefined || !isEmphasis(a.effect) || seen.has(key)) continue;
    seen.add(key);
    const part = partOf(parts, a.target);
    if (!part) continue;
    const e = states(main.filter((x) => paraOf(x) === undefined || (x.target.id === a.target.id && paraOf(x) === para))).get(part)?.emph;
    if (!e) continue;
    const held: Held = out.get(part) ?? { part, emph: NO_EMPH };
    out.set(part, { ...held, paras: new Map([...(held.paras ?? []), [para, e]]) });
  }
  return [...out.values()];
}

const solid = (e: Emph) => Math.max(0, Math.min(1, e.alpha));

/** Whether a drawing can't show a part see-through or in another color: a table, a chart, an equation, a video (PowerPoint can, played). */
const onlyPlayed = (doc: Doc, part: Part): boolean => part.kind === 'table'
  || (part.kind === 'picture' && [...part.sel.shapes].some((id) => { const s = doc.shapes.get(id); return !!s && !!(s.chart || s.math || s.video || s.cdObject); }));

/**
 * The see-through amounts and colors to play as the slide comes in rather than draw: of what a
 * drawing can't show see-through or in another color (a table, a chart, an equation, a video), and
 * of parts this slide's own animations (`own`) change it for, which count from the part as it is
 * drawn solid and in its own colors. Those come off `held`.
 */
export function playedFirst(doc: Doc, parts: Part[], held: Held[], own: Anim[]): { anims: Anim[]; held: Held[] } {
  const main = mainAnims(own);
  const againOf = (effect: Effect) => new Set(main.filter((a) => a.effect === effect).map((a) => partOf(parts, a.target)));
  const again = againOf('transparency'), recoloured = againOf('colour');
  const anims: Anim[] = [];
  const rest = held.map((h): Held => {
    const cant = onlyPlayed(doc, h.part);
    let emph = h.emph;
    if (solid(emph) < 1 && (again.has(h.part) || cant)) {
      anims.push({ target: targetOf(h.part), effect: 'transparency', start: 'with', dur: 0, delay: 0, opacity: +(1 - solid(emph)).toFixed(3) });
      emph = { ...emph, alpha: 1 };
    }
    if (emph.color && (recoloured.has(h.part) || cant)) {
      anims.push({ target: targetOf(h.part), effect: 'colour', start: 'with', dur: 0, delay: 0, color: emph.color });
      emph = { ...emph, color: undefined };
    }
    return emph === h.emph ? h : { ...h, emph };
  });
  return { anims, held: rest };
}

/** Put what emphasis has done so far into a drawing (call inside a bulk change). */
export function drawHeld(d: Doc, held: Held[]): void {
  for (const h of held) {
    const there = (ids: Set<number>, map: Map<number, unknown>) => new Set([...ids].filter((id) => map.has(id)));
    const sel: Selection = { atoms: there(h.part.sel.atoms, d.atoms), bonds: there(h.part.sel.bonds, d.bonds), captions: there(h.part.sel.captions, d.captions), arrows: there(h.part.sel.arrows, d.arrows), shapes: there(h.part.sel.shapes, d.shapes) };
    if (h.part.kind === 'highlight') { recolor(d, sel, h, true); continue; }
    const turn = ((h.emph.rot % 360) + 360) % 360, k = h.emph.scale;
    const turned = turn > 1e-6 && turn < 360 - 1e-6, grown = k > 0 && Math.abs(k - 1) > 1e-6;
    if (turned || grown) {
      const c = middle(d, sel);
      if (!c) continue;
      if (grown) grow(d, sel, k, c);
      if (turned) transform(d, snapshot(d, sel, plainMeasure(d)), rotation(c, (turn * Math.PI) / 180), false, { deg: turn, which: () => true, shapes: true });
    }
    recolor(d, sel, h, false);
  }
}

/** The middle of what is in `sel`, as the show takes it (SlideFrames). */
function middle(d: Doc, sel: Selection): Vec | null {
  let b: Rect | null = selectionBox(d, sel, plainMeasure(d));
  if (!b) return null;
  for (const id of sel.shapes) b = unionRect(b, paintedBox(d.shapes.get(id)!, d.style.lineWidth));
  return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
}

/** Everything in `sel` k times as big about `c`, its sizes its own (the drawing's style stays). */
function grow(d: Doc, sel: Selection, k: number, c: Vec): void {
  const at = (p: Vec): Vec => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k });
  const st = d.style;
  // (read before anything moves: things stuck to an atom are carried by hand, below)
  const captions = [...sel.captions].map((id) => d.captions.get(id)!), arrows = [...sel.arrows].map((id) => d.arrows.get(id)!), shapes = [...sel.shapes].map((id) => d.shapes.get(id)!);
  const bonds = [...d.bonds.values()].filter((b) => sel.atoms.has(b.a1) && sel.atoms.has(b.a2));
  for (const id of sel.atoms) {
    const a = d.atoms.get(id)!, q = a.xyz && at({ x: a.xyz[0], y: a.xyz[1] });
    d.updateAtom(id, {
      ...at(a), s: (a.s ?? 1) * k, ...(a.marginWidth !== undefined ? { marginWidth: a.marginWidth * k } : {}),
      ...(a.xyz && q ? { xyz: [q.x, q.y, a.xyz[2] * k] as [number, number, number] } : {}), ...(a.depth !== undefined ? { depth: a.depth * k } : {}), ...nudgeOver(a, at),
    });
  }
  for (const b of bonds) d.updateBond(b.id, { s: (b.s ?? 1) * k, ...scaleOwnWidths(b, k) });
  for (const x of captions) d.updateCaption(x.id, { ...at(x), ...scaleCaption(x, k, (x.ph ? d.textStyles?.[x.ph]?.size : undefined) ?? st.captionSize) });
  for (const r of arrows) {
    d.updateArrow(r.id, { tail: at(r.tail), head: at(r.head), ...scaleArrow({ ...r, lineWidth: r.lineWidth ?? st.lineWidth }, k), ...(r.pin ? { pin: mapArrowPins(r.pin, at, sel.atoms) } : {}) });
  }
  for (const s of shapes) {
    const p = at({ x: s.x1, y: s.y1 }), q = at({ x: s.x2, y: s.y2 });
    const table = s.table && s.table.size === undefined ? { ...s.table, size: st.captionSize } : s.table;
    // (an outline as wide as the drawing's lines keeps that as a width of its own; a picture, table and ring fill have none)
    const lined = s.kind !== 'picture' && s.kind !== 'table' && s.kind !== 'ring' && s.lineWidth === undefined && !s.bold;
    d.updateShape(s.id, {
      x1: p.x, y1: p.y, x2: q.x, y2: q.y, ...(s.poly ? { poly: s.poly.map(at) } : {}), ...(s.pin ? { pin: mapPin(s.pin, at, sel.atoms) } : {}),
      ...scaleShape({ ...s, ...(table ? { table } : {}), ...(lined ? { lineWidth: st.lineWidth } : {}) }, k, d.textStyles?.body?.size ?? st.captionSize),
    });
  }
}

/** The runs with `change` made to each paragraph's (a line break goes with the paragraph it ends). */
function byParagraph(runs: TextRun[], change: (r: TextRun, para: number) => TextRun): TextRun[] {
  let para = 0;
  return runs.flatMap((r) => (r.text.match(/[^\n]+\n?|\n/g) ?? [r.text]).map((text) => { const out = change({ ...r, text }, para); if (text.endsWith('\n')) para++; return out; }));
}

const hex6 = (c: string | undefined): string | null => {
  const v = (c ?? '#000000').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : /^#[0-9a-f]{3}$/i.test(v) ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : null;
};

/** An open curve drawn with the pen: a line, with nothing to fill. */
export const openCurve = (s: Shape): boolean => isPenId(s.geo) && !s.filled && !s.picFill;

/**
 * Whether a shape is filled in its outline's color, so that it shows no outline: with a new fill it would get one, so a Color Change
 * gives its outline the new color too. A design shape's outline shows round a tint or a gradient of that color, and stays.
 */
export const filledAsOutline = (s: Shape): boolean =>
  !!s.filled && !s.picFill && !(s.kind === 'geo' && s.fill) && (!s.fillColor || s.fillColor.toLowerCase() === (s.color ?? '#000000').toLowerCase());

/** The color a Color Change left, and how solid a Transparency left it: text, fills and pictures see-through, lines (which have no such setting) in a color that much nearer the slide's. */
function recolor(d: Doc, sel: Selection, h: Held, highlight: boolean): void {
  const behind = hex6(d.background ?? '#ffffff') ?? '#ffffff';
  const see = (e: Emph, own = 0) => 1 - (1 - own) * solid(e);
  const ink = (e: Emph, own: string | undefined): string | undefined => {
    const c = e.color ?? own;
    if (solid(e) >= 1) return c;
    const from = hex6(c);
    return from ? mix(from, behind, 1 - solid(e)) : c;
  };
  const plain = (e: Emph) => !e.color && solid(e) >= 1;
  const e = h.emph;
  if (highlight) {
    if (plain(e)) return;
    const band = (x: Atom | Bond) => (x.highlight ? { highlight: ink(e, x.highlight) } : {});
    for (const id of sel.atoms) d.updateAtom(id, band(d.atoms.get(id)!));
    for (const id of sel.bonds) d.updateBond(id, band(d.bonds.get(id)!));
    return;
  }
  const run = (r: TextRun, x: Emph): TextRun => (plain(x) ? r : { ...r, ...(x.color ? { color: x.color } : {}), ...(solid(x) < 1 ? { transparency: see(x, r.transparency) } : {}) });
  const text = (c: Caption) => (h.paras ? byParagraph(c.runs, (r, p) => run(r, h.paras!.get(p) ?? e)) : c.runs.map((r) => run(r, e)));
  if (plain(e) && !h.paras) return;
  for (const id of sel.captions) d.updateCaption(id, { runs: text(d.captions.get(id)!) });
  if (plain(e)) return;
  for (const id of sel.atoms) d.updateAtom(id, { color: ink(e, d.atoms.get(id)!.color) });
  for (const id of sel.bonds) d.updateBond(id, { color: ink(e, d.bonds.get(id)!.color) });
  for (const id of sel.arrows) d.updateArrow(id, { color: ink(e, d.arrows.get(id)!.color) });
  for (const id of sel.shapes) d.updateShape(id, shapeLook(d.shapes.get(id)!));

  function shapeLook(s: Shape): Partial<Shape> {
    if (s.kind === 'table') return {};
    if (s.kind === 'picture') {
      // (a picture in one color all over, as the show stamps it; a chart, an equation or a video is played instead: playedFirst)
      const tint = e.color && !(s.chart || s.math || s.video || s.cdObject) ? { recolor: { kind: 'tint' as const, dark: e.color, light: e.color } } : {};
      const alpha = solid(e) < 1 ? { alpha: see(e, s.fx?.alpha) } : {};
      return Object.keys(tint).length || Object.keys(alpha).length ? { fx: { ...s.fx, ...tint, ...alpha } } : {};
    }
    const area = (s.kind === 'rect' || s.kind === 'oval' || s.kind === 'geo' || s.kind === 'ring') && !openCurve(s);
    // (Color Change colors a shape's fill, as in PowerPoint; a line, an open curve, a bracket or a symbol is that color itself)
    if (!area) return { color: ink(e, s.color) };
    const structure = h.part.kind === 'drawing';
    const fill: Partial<Shape> = e.color && (!structure || s.filled) ? { filled: true, fillColor: e.color, fill: undefined, picFill: undefined } : {};
    if (e.color && (structure || filledAsOutline(s))) fill.color = e.color;
    if (solid(e) >= 1) return fill;
    const now = { ...s, ...fill };
    return {
      ...fill,
      ...(now.filled ? { transparency: see(e, now.transparency) } : {}),
      ...(now.pattern ? { patternTransparency: see(e, now.patternTransparency) } : {}),
      // (a fill in the outline's color has no outline of its own drawn)
      ...(!now.filled || (now.fillColor && now.fillColor !== now.color) ? { color: ink({ ...e, color: undefined }, now.color) } : {}),
      ...(now.text ? { text: { ...now.text, runs: now.text.runs.map((r) => ({ ...r, transparency: see(e, r.transparency) })) } } : {}),
    };
  }
}
