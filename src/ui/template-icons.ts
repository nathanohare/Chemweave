// Small pictures of the templates for the tool palettes, drawn as SVG from the template data.
// Labels are laid out the way the drawing lays them out (H2N on the left, HO pointing away from
// the bonds), at the drawing's own label size for the bond length, so a picture looks like the
// structure you get.

import { moreOf, placedHDot, templateEnhStereo, type Template } from '../chem/templates';
import { Doc, enhancedText, isOxideBond, outsideValence, type Bond } from '../model';
import { CAP, chargeInk, labelSpec, layoutLabel, type LabelLayout } from '../chem/labels';
import { elementNumber, isMetal, metalBondRoom, givesPairToMetal, saturatedOnium } from '../chem/elements';
import { arialWidth } from '../text-metrics';
import { inkCut, labelInk, ownInk, placeInk, type Ink } from '../chem/label-ink';
import { ACS_1996 } from '../style';
import { keepSome, passParam } from '../geom';
import { circleIn, ellipseAxes } from '../chem/aromatic';
import { bondHapto, chainArc, chainOrder } from '../chem/hapto';
import { carbonCharge } from '../render/renderer';
import { radicalDotSpots, RADICAL_DOT } from '../render/radical-dots';

const SHORT: Record<string, string> = {};

/** Three-letter code for an amino acid, from its name "L-Alanine (Ala, A)"; a nucleic acid's code, from "Thymidine (dT)". */
const codeOf = (t: Template) => (SHORT[t.id] ??= (t.group === 'nucleic' ? /\(([^()]+)\)$/ : /\((\w{3}),/).exec(t.name)?.[1] ?? '');
/** Templates shown with their code: on its own on a tool bar button, and under the picture in a palette. */
const CODED = new Set<Template['group']>(['amino', 'nucleic']);

/** Label size and clearance as fractions of the bond length (ACS Document 1996: 10 pt labels on 14.4 pt bonds). */
const FONT = ACS_1996.labelSize / ACS_1996.bondLength;
/** The space between a hashed bond's strokes, as a fraction of the bond length. */
const HASHES = ACS_1996.hashSpacing / ACS_1996.bondLength;
const MARGIN = ACS_1996.marginWidth / ACS_1996.bondLength;
/** Height of the three-letter code under an amino acid. */
const CODE_H = 12;

const f = (v: number) => v.toFixed(1);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function svg(size: number, body: string): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" font-family="Arial, Helvetica, sans-serif" aria-hidden="true">${body}</svg>`;
}

/** `maxBond`: the longest a bond is drawn, in pixels (a big picture of a small ligand stays in scale). */
export function templateIcon(t: Template, size = 44, maxBond = 12): string {
  const small = size < 40;
  // A tool bar button is too small for a whole amino acid: it shows the three-letter code.
  if (small && CODED.has(t.group)) {
    return svg(size, `<text x="${size / 2}" y="${size / 2 + 4}" font-size="12" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">${esc(codeOf(t))}</text>`);
  }
  const showCode = CODED.has(t.group);
  // ...and a sugar shows its ring, with only the ring oxygen labelled.
  const ringOnly = small && t.group === 'sugars';

  const n = t.atoms.length;
  const order = new Array(n).fill(0);
  const nbrs: number[][] = t.atoms.map(() => []);
  // bonds to a metal count only as far as the atom's usual valence allows (PPh3 on M is no PH)
  const metal = t.atoms.map(([, , el, , text]) => text === 'M' || (!text && isMetal(elementNumber(el) ?? 0)));
  const toMetal = new Array(n).fill(0), aromatic = new Array(n).fill(0);
  for (const [a, b, o, disp] of t.bonds) {
    nbrs[a].push(b); nbrs[b].push(a);
    // a dative, hydrogen or ionic bond leaves both atoms' hydrogens as they were (H3N→BF3), as Doc.valenceSum
    if (outsideValence({ display: disp ?? 'solid', order: o })) continue;
    if (metal[b]) toMetal[a] += o; else order[a] += o;
    if (metal[a]) toMetal[b] += o; else order[b] += o;
    if (o === 1.5) { aromatic[a]++; aromatic[b]++; }
  }
  // (a ring atom between aromatic bonds follows Doc.valenceSum: no H on an uncharged ring O, S, Se or Te, one on
  // a pyrrole-type N or P, none on a Cp anion's carbon; asked of a drawing made from the template)
  const counted = new Set<number>();
  const L = ACS_1996.bondLength;
  let marks: Doc | undefined;
  let ids: number[] = [];
  if (aromatic.some((c) => c > 0) || t.atoms.some((a) => a[3] || a[5]?.rad)) {
    const d = new Doc();
    marks = d;
    d.style = { ...d.style, bondLength: L, labelSize: ACS_1996.labelSize };
    d.bulk(() => {
      // (with its radical, whose electron takes the place of an H)
      ids = t.atoms.map(([x, y, el, charge, text, more]) => d.addAtom(x * L, y * L, elementNumber(el) ?? 6, { charge: charge ?? 0, label: text ?? null, radical: more?.rad }).id);
      for (const [a, b, o, disp] of t.bonds) d.addBond(ids[a], ids[b], o, disp);
    });
    aromatic.forEach((c, i) => { if (c > 0) { order[i] = d.valenceSum(ids[i]); counted.add(i); } });
  }
  // An oxide drawn with an arrow (R3N→O) and the atoms of a ligand bonded to a metal through its middle (a
  // carboxylate's O–C–O) have the hydrogens the drawing gives them, so they are asked of it, with those bonds in it
  const oxides = t.bonds.flatMap(([a, b, , disp]) => (disp === 'dative' ? [[a, b]] : []));
  if (oxides.length || t.hapto?.length) {
    const d = new Doc();
    let on: number[] = [];
    const lines: Bond[] = [];
    d.bulk(() => {
      on = t.atoms.map(([x, y, el, charge, text, more]) => {
        const { radical, group, fileLabel, hByRule, just } = moreOf(more);
        return d.addAtom(x * L, y * L, elementNumber(el) ?? 6, { charge: charge ?? 0, label: text ?? null, radical, group, fileLabel, hByRule, ...(just ? { just } : {}) }).id;
      });
      for (const [a, b, o, disp] of t.bonds) lines.push(d.addBond(on[a], on[b], o, disp));
      // (and the letter of a label each bond is attached to, as the template is drawn)
      for (const [k, begin, end] of t.joins ?? []) if (lines[k]) d.updateBond(lines[k].id, { ...(begin ? { beginAttach: begin } : {}), ...(end ? { endAttach: end } : {}) });
      for (const [m, members, disp] of t.hapto ?? []) bondHapto(d, on[m], members.map((i) => on[i]), disp ?? 'solid');
    });
    const ask = new Set<number>((t.hapto ?? []).flatMap(([, members]) => members));
    t.bonds.forEach(([, b], k) => { if (isOxideBond(d, d.bonds.get(lines[k].id)!)) ask.add(b); });
    for (const i of ask) { order[i] = d.valenceSum(on[i]); counted.add(i); }
  }
  const bondsOf = (i: number): [number, number][] => t.bonds.flatMap(([a, b, o, disp]): [number, number][] => (outsideValence({ display: disp ?? 'solid', order: o }) ? [] : a === i ? [[b, o]] : b === i ? [[a, o]] : []));
  const onium = (j: number) => { const [, , el, charge, text] = t.atoms[j]; const bs = bondsOf(j); return !text && !metal[j] && saturatedOnium(elementNumber(el) ?? 6, charge ?? 0, bs.map(([, o]) => o), bs.some(([k]) => metal[k])); };
  // (a template atom's own radical, kept with it: its electrons take valence, as Doc.valenceSum counts them)
  const radOf = (i: number) => { const r = t.atoms[i][5]?.rad; return r === 'doublet' ? 1 : r === 'singlet' || r === 'triplet' ? 2 : 0; };
  t.atoms.forEach(([, , el, charge, text], i) => {
    if (!toMetal[i] || counted.has(i)) return;
    const z = elementNumber(el) ?? 6;
    let room = text || metal[i] ? undefined : metalBondRoom(z, order[i], charge ?? 0, radOf(i));
    // (an ylide's carbanion next to its onium gives its lone pair, so keeps its hydrogens, as Doc.valenceSum: an onium
    // across a dative, hydrogen or ionic bond is no ylide's)
    if (room !== undefined && givesPairToMetal(z, charge ?? 0, bondsOf(i).filter(([j]) => metal[j]).map(([, o]) => o), bondsOf(i).some(([j]) => onium(j)))) room = 0;
    order[i] += room === undefined ? toMetal[i] : Math.min(toMetal[i], room);
  });

  // a variable attachment's group is bonded to the middle of its ring (where the drawing puts the
  // attachment point): one bond more for its label, toward that middle
  const middle = (ring: number[]) => ({ x: ring.reduce((s, i) => s + t.atoms[i][0], 0) / ring.length, y: ring.reduce((s, i) => s + t.atoms[i][1], 0) / ring.length });
  const toMiddle: { x: number; y: number }[][] = t.atoms.map(() => []);
  for (const [from, , ring, , , bo] of t.variable ?? []) { toMiddle[from].push(middle(ring)); order[from] += bo ?? 1; }

  // Labels in bond-length units, relative to their atom.
  const stub = new Set(t.stubs ?? []);
  // (an atom the picture shows no label or mark on: a sugar's substituent end in a small picture, an attachment point)
  const unmarked = (i: number) => (ringOnly && nbrs[i].length < 2) || stub.has(i);
  const layouts: (LabelLayout | null)[] = t.atoms.map(([x, y, el, charge, text, more], i) => {
    if (unmarked(i)) return null;
    const z = elementNumber(el) ?? 6;
    // (its own mass number and radical, as placing the template gives the atom: a ¹³C, a CH radical; an aromatic atom's
    // valence, asked of the drawing, holds its radical already)
    const iso = typeof more?.iso === 'number' && more.iso > 0 ? more.iso : 0;
    const spec = labelSpec(z, text ?? null, charge ?? 0, iso, order[i] + (counted.has(i) ? 0 : radOf(i)), nbrs[i].length + toMiddle[i].length);
    if (!spec) return null;
    const dirs = [...nbrs[i].map((j) => ({ x: t.atoms[j][0], y: t.atoms[j][1] })), ...toMiddle[i]].map((o) => {
      const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy) || 1;
      return { x: dx / d, y: dy / d, len: d, spread: 0.5 * ACS_1996.lineWidth / ACS_1996.bondLength };
    });
    return layoutLabel(spec, dirs, FONT, (s, sz) => arialWidth(s, sz));
  });

  // An atom's enhanced stereo (abs, &1, or1), as the drawing shows it beside the atom: on the side away from its
  // bonds, a little smaller than a label (bond-length units, relative to the atom), so a saved template that
  // keeps one shows it
  const ES_SIZE = FONT * 0.8;
  const esMarks = t.atoms.map(([x, y, , , , more], i) => {
    // (only one Chemweave reads, as placing the template gives the atom: not an "&0" or "&x" from a settings file edited by hand)
    const es = templateEnhStereo(more);
    if (!es || unmarked(i)) return null;
    // (the middle of the widest gap between its bonds, so it is never put on a bond, even where the bonds' directions
    // cancel, three at 120° or four in a cross; on equal gaps, within rounding, the one nearest above the atom)
    const angs = nbrs[i].map((j) => Math.atan2(t.atoms[j][1] - y, t.atoms[j][0] - x)).sort((a, b) => a - b);
    let dir = -Math.PI / 2, gap = -Infinity;
    angs.forEach((a, n) => {
      const g = n + 1 < angs.length ? angs[n + 1] - a : angs[0] + 2 * Math.PI - a;
      const c = a + g / 2;
      if (g - 1e-3 * Math.sin(c) > gap - 1e-3 * Math.sin(dir) + 1e-9) { gap = g; dir = c; }
    });
    const ux = Math.cos(dir), uy = Math.sin(dir);
    const text = enhancedText(es), w = arialWidth(text, ES_SIZE);
    // (the text's middle, so far out that its box clears the atom by half a label height)
    // (and clear of the atom's own label, when it has one)
    const own = Math.max(0, ...(layouts[i]?.boxes ?? []).map((b) => Math.max(-b.x1, b.x2, -b.y1, b.y2)));
    const reach = own + 0.5 * ES_SIZE + Math.abs(ux) * w / 2 + Math.abs(uy) * ES_SIZE / 2;
    return { text, w, cx: ux * reach, cy: uy * reach };
  });

  // Fit bonds, labels and drawn lines together, keeping their proportions.
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const signs: { x: number; y: number; size: number; text?: string }[] = [];
  for (const [, ax, ay, bx, by] of t.shapes ?? []) { x1 = Math.min(x1, ax, bx); x2 = Math.max(x2, ax, bx); y1 = Math.min(y1, ay, by); y2 = Math.max(y2, ay, by); }
  t.atoms.forEach(([x, y], i) => {
    x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y);
    for (const b of layouts[i]?.boxes ?? []) {
      x1 = Math.min(x1, x + b.x1); x2 = Math.max(x2, x + b.x2); y1 = Math.min(y1, y + b.y1); y2 = Math.max(y2, y + b.y2);
    }
    const e = esMarks[i];
    if (e) { x1 = Math.min(x1, x + e.cx - e.w / 2); x2 = Math.max(x2, x + e.cx + e.w / 2); y1 = Math.min(y1, y + e.cy - ES_SIZE / 2); y2 = Math.max(y2, y + e.cy + ES_SIZE / 2); }
    if (!marks || unmarked(i)) return;
    const a = marks.atoms.get(ids[i])!;
    const charge = a.charge && a.z === 6 && !layouts[i] ? carbonCharge(marks, a) : null;
    if (charge) signs.push({ x: charge.at.x / L, y: charge.at.y / L, size: charge.size / L, text: charge.text });
    const boxes = (layouts[i]?.boxes ?? []).map((b) => ({ x1: b.x1 * L, x2: b.x2 * L, y1: b.y1 * L, y2: b.y2 * L }));
    const taken = charge ? [{ x: charge.at.x - a.x, y: charge.at.y - a.y }] : [];
    for (const p of radicalDotSpots(marks, a, boxes, FONT * L, false, taken)) {
      signs.push({ x: p.x / L, y: p.y / L, size: 2 * RADICAL_DOT / L });
    }
  });
  for (const s of signs) {
    const w = s.size * (s.text?.length ?? 1) / 2;
    x1 = Math.min(x1, s.x - w); x2 = Math.max(x2, s.x + w);
    y1 = Math.min(y1, s.y - s.size / 2); y2 = Math.max(y2, s.y + s.size / 2);
  }
  const pad = small ? 2 : 3;
  const h = showCode ? size - CODE_H : size;
  const kOf = (b: number[]) => Math.min((size - 2 * pad) / Math.max(1, b[2] - b[0]), (h - 2 * pad) / Math.max(1, b[3] - b[1]), t.z && !small ? size / 3.4 : small ? 13 : maxBond);
  // (with an H-Dash's two bars, drawn in pixels below or above its atom, inside too: they reach further, in bond
  // lengths, the smaller the picture is drawn, so the fit is worked out again with them, twice to settle)
  const lwPer = ACS_1996.lineWidth / ACS_1996.bondLength;
  const dashed = t.atoms.map(([, , , , , more], i) => placedHDot(more, false) === 'dash' && !layouts[i] && !unmarked(i));
  const downOf = (i: number) => nbrs[i].some((j) => { const dy = t.atoms[j][1] - t.atoms[i][1]; return dy > 0 && Math.abs(t.atoms[j][0] - t.atoms[i][0]) < 0.02 * dy; });
  const withDashes = (k: number): number[] => {
    const b = [x1, y1, x2, y2];
    const u = Math.max(0.5, lwPer * k) / k, w = Math.max(2, 2.5 * lwPer * k) / k;
    t.atoms.forEach(([x, y], i) => {
      if (!dashed[i]) return;
      const far = downOf(i) ? y - 6.5 * u : y + 6.5 * u;
      b[0] = Math.min(b[0], x - u / 2 - w / 2); b[2] = Math.max(b[2], x - u / 2 + w / 2);
      b[1] = Math.min(b[1], far); b[3] = Math.max(b[3], far);
    });
    return b;
  };
  let bounds = [x1, y1, x2, y2];
  if (dashed.some(Boolean)) for (let pass = 0; pass < 2; pass++) bounds = withDashes(kOf(bounds));
  const k = kOf(bounds);
  const ox = size / 2 - ((bounds[0] + bounds[2]) / 2) * k, oy = h / 2 - ((bounds[1] + bounds[3]) / 2) * k;
  const P = (i: number) => ({ x: t.atoms[i][0] * k + ox, y: t.atoms[i][1] * k + oy });

  // Bonds stop short of labels, with the drawing's clearance.
  const clear: Ink[][] = t.atoms.map((_, i) => {
    const lay = layouts[i], p = P(i);
    return lay ? ownInk(lay, MARGIN).map((r) => placeInk(r, p, k)) : [];
  });
  // (past the charge too where it would touch the sign, as the drawing's bonds are)
  const signInk = t.atoms.map((_, i) => {
    const lay = layouts[i], run = lay?.runs[lay.charge ?? lay.typedCharge ?? -1], p = P(i);
    if (!run) return null;
    const boxes = chargeInk(run.text, run.dx, run.dy, run.size, (s, sz) => arialWidth(s, sz));
    const grow = (m: number) => boxes.map((b) => ({ x1: p.x + (b.x1 - m) * k, y1: p.y + (b.y1 - m) * k, x2: p.x + (b.x2 + m) * k, y2: p.y + (b.y2 + m) * k }));
    return { hit: grow(0.05 * FONT), cut: grow(0.75 * MARGIN) };
  });
  const cutOf = (i: number, p: { x: number; y: number }, to: { x: number; y: number }, ink = clear[i]) => {
    const s = signInk[i], t = inkCut(p, to, ink, MARGIN * k);
    return s?.hit.some((r) => passParam(p, to, r) > 0) ? Math.max(t, ...s.cut.map((r) => passParam(p, to, r))) : t;
  };
  /** Where a bond that meets a later character of an atom's label aims, with all the label's letters to stop at, as the drawing's (Renderer.attachPoint); null for the atom itself. */
  const joinAt = (i: number, c: number | undefined) => {
    const lay = layouts[i], text = t.atoms[i][4];
    if (!c || !lay || !text || c >= text.length) return null;
    const run = lay.runs.find((r, n) => n !== lay.charge && r.at !== undefined && c >= r.at && c < r.at + r.text.length);
    if (!run) return null;
    const p = P(i), before = c - run.at!, sign = lay.charge ?? lay.typedCharge;
    return {
      at: { x: p.x + (run.dx + arialWidth(run.text.slice(0, before), run.size) + arialWidth(run.text[before], run.size) / 2) * k, y: p.y + (run.dy - (CAP * run.size) / 2) * k },
      ink: labelInk(lay).flatMap((r, n) => (r && n !== sign ? [placeInk(r, p, k)] : [])),
    };
  };
  const joinsOf = new Map((t.joins ?? []).map(([bond, begin, end]) => [bond, [begin, end]]));
  const ends = (a: number, b: number, bond: number) => {
    const own = joinsOf.get(bond), ja = joinAt(a, own?.[0]), jb = joinAt(b, own?.[1]);
    const p = ja?.at ?? P(a), q = jb?.at ?? P(b);
    const [t1, t2] = keepSome(cutOf(a, p, q, ja?.ink), cutOf(b, q, p, jb?.ink));
    return [{ x: p.x + (q.x - p.x) * t1, y: p.y + (q.y - p.y) * t1 }, { x: q.x + (p.x - q.x) * t2, y: q.y + (p.y - q.y) * t2 }];
  };

  const parts: string[] = [];
  const line = (p: { x: number; y: number }, q: { x: number; y: number }, w = 1, dash = false) =>
    parts.push(`<line x1="${f(p.x)}" y1="${f(p.y)}" x2="${f(q.x)}" y2="${f(q.y)}" stroke-width="${w}"${dash ? ' stroke-dasharray="2 1.6"' : ''}/>`);
  const off = Math.max(1.8, (ACS_1996.bondSpacing / 100) * k);
  // π chains on a metal (an allyl, an η⁴-butadiene): plain bonds and one arc along them
  const arcs: string[] = [];
  const onArc = new Set<string>();
  const arcEnd = new Map<string, { x: number; y: number }>();
  const key = (a: number, b: number) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const circled = new Set<string>();
  for (const ring of t.circle ?? []) ring.forEach((a, i) => circled.add(key(a, ring[(i + 1) % ring.length])));
  for (const [, members] of t.hapto ?? []) {
    const set = new Set(members);
    const chain = chainOrder(members, (i) => nbrs[i].filter((j) => set.has(j)));
    if (!chain) continue;
    const pieces = chainArc(chain.map(P), off);
    if (!pieces) continue;
    chain.slice(1).forEach((b, i) => onArc.add(key(chain[i], b)));
    // the hapto bond stops at the arc, where its middle is
    const flat = pieces.flat();
    const mid = flat[Math.floor(flat.length / 2)];
    arcEnd.set(members.join(' '), flat.length % 2 ? { x: (mid.from.x + 2 * mid.ctrl.x + mid.to.x) / 4, y: (mid.from.y + 2 * mid.ctrl.y + mid.to.y) / 4 } : mid.from);
    for (const q of flat) arcs.push(`<path d="M${f(q.from.x)} ${f(q.from.y)}Q${f(q.ctrl.x)} ${f(q.ctrl.y)} ${f(q.to.x)} ${f(q.to.y)}" stroke-width="1"/>`);
  }
  parts.push(...arcs);
  /** The smallest ring (up to 8 atoms) through a bond, for which side its second line goes. */
  const ringThrough = (a: number, b: number): number[] | null => {
    const prev = new Map<number, number>([[b, -1]]);
    let front = [b];
    for (let depth = 1; depth < 8 && front.length; depth++) {
      const next: number[] = [];
      for (const i of front) for (const o of nbrs[i]) {
        if ((i === b && o === a) || prev.has(o) || metal[o]) continue;
        prev.set(o, i);
        if (o === a) { const path = [a]; let c = i; while (c !== -1) { path.push(c); c = prev.get(c)!; } return path; }
        next.push(o);
      }
      front = next;
    }
    return null;
  };
  const wedge = Math.max(1.6, 0.12 * k), boldWidth = Math.max(2.4, 0.14 * k);
  // a highlighted bond's lines go in a group of their own color (its fill is for the solid wedge: a
  // shape left open says fill="none" itself)
  const hl = t.highlight;
  const hlBonds = new Set(hl?.bonds ?? []);
  t.bonds.forEach((bd, bi) => {
    const start = parts.length;
    drawBond(bd, bi);
    if (hl && hlBonds.has(bi)) parts.splice(start, parts.length - start, `<g stroke="${esc(hl.color)}" fill="${esc(hl.color)}">${parts.slice(start).join('').replace(/ fill="currentColor"/g, '')}</g>`);
  });
  /** One line of a bond from p to q, in the bond's style (its only line, or a multiple bond's main one). */
  function drawLine(disp: Template['bonds'][number][3], p: { x: number; y: number }, q: { x: number; y: number }): void {
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d;
    if (disp === 'wedge' || disp === 'hashWedge') {
      if (disp === 'wedge') parts.push(`<polygon points="${f(p.x)},${f(p.y)} ${f(q.x + nx * wedge)},${f(q.y + ny * wedge)} ${f(q.x - nx * wedge)},${f(q.y - ny * wedge)}" fill="currentColor" stroke="none"/>`);
      else for (let s = 1; s <= 4; s++) { const u = s / 4, c = { x: p.x + dx * u, y: p.y + dy * u }; line({ x: c.x + nx * wedge * u, y: c.y + ny * wedge * u }, { x: c.x - nx * wedge * u, y: c.y - ny * wedge * u }, 0.8); }
      return;
    }
    if (disp === 'hollowWedge') {
      parts.push(`<polygon points="${f(p.x)},${f(p.y)} ${f(q.x + nx * wedge)},${f(q.y + ny * wedge)} ${f(q.x - nx * wedge)},${f(q.y - ny * wedge)}" fill="none" stroke-width="1"/>`);
      return;
    }
    if (disp === 'wavy' || disp === 'wavyWedge') {
      // a wavy bond: even waves, or waves that widen towards the far end (a wavy wedge)
      const waves = Math.max(3, Math.round(d / 3.2)), steps = waves * 4;
      let path = '';
      for (let s = 0; s <= steps; s++) {
        const u = s / steps, w = (disp === 'wavyWedge' ? wedge * u : wedge * 0.5) * Math.sin(u * waves * 2 * Math.PI);
        path += `${s ? 'L' : 'M'}${f(p.x + dx * u + nx * w)} ${f(p.y + dy * u + ny * w)}`;
      }
      parts.push(`<path d="${path}" fill="none" stroke-width="1"/>`);
      return;
    }
    if (disp === 'bold') { line(p, q, boldWidth); return; }
    if (disp === 'hash') {
      // short strokes across the bond, spread evenly end to end, as the drawing shows it
      const n = Math.max(2, Math.floor(d / Math.max(2, HASHES * k)) + 1), w = boldWidth / 2;
      for (let i = 0; i < n; i++) { const c = { x: p.x + (dx * i) / (n - 1), y: p.y + (dy * i) / (n - 1) }; line({ x: c.x + nx * w, y: c.y + ny * w }, { x: c.x - nx * w, y: c.y - ny * w }, 0.8); }
      return;
    }
    if (disp === 'dash' || disp === 'ionic') { line(p, q, 1, true); return; }
    if (disp === 'hydrogen') {
      // round dots spread evenly end to end, as the drawing shows a hydrogen bond
      const len = Math.hypot(dx, dy), n = Math.max(2, Math.floor(len / 3) + 1);
      for (let i = 0; i < n; i++) parts.push(`<circle cx="${f(p.x + (dx * i) / (n - 1))}" cy="${f(p.y + (dy * i) / (n - 1))}" r="0.7" fill="currentColor" stroke="none"/>`);
      return;
    }
    if (disp === 'dative') {
      // a coordinate bond: an arrow from the donor (the first atom) to the acceptor (its head no
      // longer than the bond, which may have no length at all)
      const head = Math.min(Math.hypot(dx, dy), Math.max(2.4, 0.22 * k)), back = { x: q.x - (dx / d) * head, y: q.y - (dy / d) * head };
      line(p, back);
      parts.push(`<polygon points="${f(q.x)},${f(q.y)} ${f(back.x + nx * head * 0.45)},${f(back.y + ny * head * 0.45)} ${f(back.x - nx * head * 0.45)},${f(back.y - ny * head * 0.45)}" fill="currentColor" stroke="none"/>`);
      return;
    }
    line(p, q);
  }
  /**
   * A bond as the drawing shows it (renderer.ts, bondPaths): the style is a single bond's whole line and a
   * double bond's main line, beside a plain one; a triple bond is bold in its middle line or plain, and a
   * quadruple one is always plain.
   */
  function drawBond([a, b, o, disp]: Template['bonds'][number], bond: number): void {
    const [p, q] = ends(a, b, bond);
    if ((o < 2 && (o !== 1.5 || circled.has(key(a, b)))) || disp === 'dative') { drawLine(disp, p, q); return; }
    const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d, ny = dx / d;
    if (o === 4) {
      // a metal–metal quadruple bond: four lines
      for (const u of [-1.5, -0.5, 0.5, 1.5]) line({ x: p.x + nx * off * u, y: p.y + ny * off * u }, { x: q.x + nx * off * u, y: q.y + ny * off * u });
      return;
    }
    // (a style no double or triple bond is drawn in is plain; so is a triple bond's middle line, unless bold)
    const main = disp === 'bold' || ((o === 2 || o === 1.5) && disp !== 'hydrogen' && disp !== 'ionic') ? disp : undefined;
    if (onArc.has(key(a, b))) { drawLine(main, p, q); return; }
    // (the lines beside a bold or hashed one stand clear of its width)
    const gap = off + (disp === 'bold' || disp === 'hash' ? (boldWidth - 1) / 2 : 0);
    if (o === 2 && disp === 'wavy') {
      // Double (Either): two lines that cross
      line({ x: p.x + (nx * gap) / 2, y: p.y + (ny * gap) / 2 }, { x: q.x - (nx * gap) / 2, y: q.y - (ny * gap) / 2 });
      line({ x: p.x - (nx * gap) / 2, y: p.y - (ny * gap) / 2 }, { x: q.x + (nx * gap) / 2, y: q.y + (ny * gap) / 2 });
      return;
    }
    if (o === 2 && !nbrs[a].some((i) => i !== b) !== !nbrs[b].some((i) => i !== a)) {
      // C=O and the like: two lines either side of the bond line, as in a drawing
      drawLine(main, { x: p.x + (nx * gap) / 2, y: p.y + (ny * gap) / 2 }, { x: q.x + (nx * gap) / 2, y: q.y + (ny * gap) / 2 });
      line({ x: p.x - (nx * gap) / 2, y: p.y - (ny * gap) / 2 }, { x: q.x - (nx * gap) / 2, y: q.y - (ny * gap) / 2 });
      return;
    }
    // (a hollow or wavy wedge with its second line beside it is a plain line, as in a drawing)
    drawLine(main === 'hollowWedge' || main === 'wavyWedge' ? undefined : main, p, q);
    // the second line goes inside its ring, else on the side where the neighbours are
    const others = [...nbrs[a], ...nbrs[b]].filter((i) => i !== a && i !== b);
    const ring = ringThrough(a, b);
    let side = 0;
    for (const i of ring ?? others) { const r = P(i); side += (r.x - p.x) * nx + (r.y - p.y) * ny; }
    const sgn = side >= 0 ? 1 : -1;
    if (o === 3 || (!others.length && o !== 1.5)) {
      line({ x: p.x + nx * gap, y: p.y + ny * gap }, { x: q.x + nx * gap, y: q.y + ny * gap });
      if (o === 3) line({ x: p.x - nx * gap, y: p.y - ny * gap }, { x: q.x - nx * gap, y: q.y - ny * gap });
    } else {
      // inner line shortened at ring atoms (not at a labelled end, which is already cut back)
      const sa = clear[a].length ? 0 : 0.16, sb = clear[b].length ? 0 : 0.16;
      line({ x: p.x + dx * sa + nx * gap * sgn, y: p.y + dy * sa + ny * gap * sgn }, { x: q.x - dx * sb + nx * gap * sgn, y: q.y - dy * sb + ny * gap * sgn }, 1, o === 1.5);
    }
  }
  // attachment points: a wavy line across the bond, where the group joins the molecule
  for (const i of stub) {
    const j = nbrs[i][0];
    if (j === undefined) continue;
    const p = P(i), q = P(j), d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const ux = (q.x - p.x) / d, uy = (q.y - p.y) / d, half = 0.42 * k, amp = 0.09 * k;
    let path = '';
    for (let s = 0; s <= 16; s++) {
      const u = -half + (2 * half * s) / 16, w = amp * Math.sin((s / 16) * 4 * Math.PI);
      path += `${s ? 'L' : 'M'}${f(p.x - uy * u + ux * w)} ${f(p.y + ux * u + uy * w)}`;
    }
    parts.push(`<path d="${path}" fill="none" stroke-width="1"/>`);
  }
  // hapto bonds: from the metal (clear of its label) to the middle of the ring or π-bond
  for (const [m, members, disp] of t.hapto ?? []) {
    const c = arcEnd.get(members.join(' ')) ?? members.reduce((acc, i) => ({ x: acc.x + P(i).x / members.length, y: acc.y + P(i).y / members.length }), { x: 0, y: 0 });
    const p = P(m);
    let u = 0;
    u = Math.max(u, cutOf(m, p, c));
    line({ x: p.x + (c.x - p.x) * u, y: p.y + (c.y - p.y) * u }, c, 1, disp === 'dash');
  }
  // variable attachments: from the group (clear of its label) to the middle of its ring
  for (const [from, , ring, disp, , bo] of t.variable ?? []) {
    const m = middle(ring), c = { x: m.x * k + ox, y: m.y * k + oy }, p = P(from);
    let u = 0;
    u = Math.max(u, cutOf(from, p, c));
    const s = { x: p.x + (c.x - p.x) * u, y: p.y + (c.y - p.y) * u }, dash = disp === 'dash' || disp === 'hash';
    // (a double or triple one, an =O on any ring atom, as lines side by side; an aromatic one as
    // two, a quadruple one as four: #321 on #1145)
    const n = bo === 1.5 || bo === 2 ? 2 : bo === 3 ? 3 : bo === 4 ? 4 : 1, d = { x: c.x - s.x, y: c.y - s.y }, l = Math.hypot(d.x, d.y) || 1, nx = -d.y / l, ny = d.x / l;
    if (disp === 'hash' && n === 1) { drawLine('hash', s, c); continue; }
    for (let j = 0; j < n; j++) { const o = (j - (n - 1) / 2) * off; line({ x: s.x + nx * o, y: s.y + ny * o }, { x: c.x + nx * o, y: c.y + ny * o }, 1, dash || (bo === 1.5 && j === 1)); }
  }
  // a Newman projection's circle and back bonds
  for (const [kind, ax, ay, bx, by] of t.shapes ?? []) {
    const p = { x: ax * k + ox, y: ay * k + oy }, q = { x: bx * k + ox, y: by * k + oy };
    if (kind === 'oval') parts.push(`<circle cx="${f((p.x + q.x) / 2)}" cy="${f((p.y + q.y) / 2)}" r="${f(Math.abs(q.x - p.x) / 2)}" stroke-width="1"/>`);
    else line(p, q);
  }
  // aromatic rings drawn with a circle (an ellipse when the ring is seen at an angle)
  for (const ring of t.circle ?? []) {
    const c = circleIn(ring.map(P));
    if (c.ellipse) {
      const ax = ellipseAxes(c.ellipse);
      const rx = Math.hypot(ax.major.x, ax.major.y), ry = Math.hypot(ax.minor.x, ax.minor.y);
      parts.push(`<ellipse cx="${f(c.center.x)}" cy="${f(c.center.y)}" rx="${f(rx)}" ry="${f(ry)}" transform="rotate(${f((Math.atan2(ax.major.y, ax.major.x) * 180) / Math.PI)} ${f(c.center.x)} ${f(c.center.y)})" stroke-width="1"/>`);
    } else {
      parts.push(`<circle cx="${f(c.center.x)}" cy="${f(c.center.y)}" r="${f(c.radius)}" stroke-width="1"/>`);
    }
  }
  // a ring-fusion H's H-Dot or H-Dash, as the drawing draws it on its carbon (Renderer.drawHDot): a filled dot on the
  // atom, or two short bars under it (over it when a bond runs straight down), so cis- and trans-decalin tell apart
  const lw = (ACS_1996.lineWidth / ACS_1996.bondLength) * k;
  t.atoms.forEach(([, , , , , more], i) => {
    const hd = placedHDot(more, false);
    if (!hd || layouts[i] || unmarked(i)) return;
    const p = P(i);
    if (hd === 'dot') { parts.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(Math.max(1, 2.5 * lw))}" fill="currentColor" stroke="none"/>`); return; }
    const down = downOf(i);
    const u = Math.max(0.5, lw), w = Math.max(2, 2.5 * lw);
    for (const s of [3.5, 6]) parts.push(`<rect x="${f(p.x - u / 2 - w / 2)}" y="${f(p.y + (down ? -s : s) * u - u / 2)}" width="${f(w)}" height="${f(u)}" fill="currentColor" stroke="none"/>`);
  });
  esMarks.forEach((e, i) => {
    if (!e) return;
    const p = P(i);
    parts.push(`<text x="${f(p.x + e.cx * k)}" y="${f(p.y + e.cy * k)}" dominant-baseline="central" text-anchor="middle" font-size="${f(ES_SIZE * k)}" fill="currentColor" stroke="none">${esc(e.text)}</text>`);
  });
  layouts.forEach((lay, i) => {
    if (!lay) return;
    const p = P(i);
    const lit = hl?.atoms.includes(i);
    for (const r of lay.runs) {
      parts.push(`<text x="${f(p.x + r.dx * k)}" y="${f(p.y + r.dy * k)}" font-size="${f(r.size * k)}"${r.italic ? ' font-style="italic"' : ''} fill="${lit ? esc(hl!.color) : 'currentColor'}" stroke="none">${esc(r.text)}</text>`);
    }
  });
  for (const s of signs) {
    const x = f(ox + k * s.x), y = f(oy + k * s.y);
    if (s.text) parts.push(`<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${f(k * s.size)}" fill="currentColor" stroke="none">${esc(s.text)}</text>`);
    else parts.push(`<circle cx="${x}" cy="${y}" r="${f(k * s.size / 2)}" fill="currentColor" stroke="none"/>`);
  }
  if (showCode) parts.push(`<text x="${size / 2}" y="${size - 2}" font-size="10" text-anchor="middle" fill="currentColor" stroke="none" font-weight="700">${esc(codeOf(t))}</text>`);
  // a large ring shows its size in the middle, so 13 and 14 tell apart at a glance
  const ringSize = t.group === 'cycloalkanes' ? /\((\d+)\)/.exec(t.name)?.[1] : undefined;
  if (ringSize && n > 0) {
    let cx = 0, cy = 0;
    for (let i = 0; i < n; i++) { const p = P(i); cx += p.x; cy += p.y; }
    parts.push(`<text x="${f(cx / n)}" y="${f(cy / n)}" dominant-baseline="central" font-size="${f(Math.max(8, size * 0.2))}" font-weight="600" text-anchor="middle" fill="currentColor" stroke="var(--panel, #fff)" stroke-width="3" paint-order="stroke" font-family="system-ui, sans-serif">${ringSize}</text>`);
  }
  return svg(size, parts.join(''));
}
