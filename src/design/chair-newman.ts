// The Newman projections of a chair (chem/chair-view.ts), drawn by the program's own Newman code
// (design/newman.ts): down one ring bond, or the whole ring down two parallel bonds at once.

import type { Doc } from '../model';
import type { Vec } from '../geom';
import type { Measure } from '../editor/arrange';
import { across, joints, seenDown, type RingBond, type SeenPair, type ViewSub } from '../chem/chair-view';
import { drawEyeMark, drawNewman, NEWMAN_LOOK, putNewman, type NewmanCentre, type NewmanData, type NewmanLook } from './newman';
import { A_VALUES, type ChairRing } from '../chem/chair-energy';
import { addCentered, chairsDrawing } from '../chem/chair-insert';
import type { NewmanPrefs } from './newman-prefs';
import type { NewmanGroup } from '../chem/newman';
import { chemRuns } from '../text/chemtext';

/** Axial, equatorial, hydrogen and contact colors, as on the chairs. */
const INK = { ax: '#b3261e', eq: '#1f5fae', h: '#6b7484' } as const;

/** R or S of an atom of the drawing. */
export type ReadRs = (atom: number) => string | undefined;

/** The projection's data: what the Newman tool keeps for one, so an inserted one can be restyled as any other. */
export function chairNewman(r: ChairRing, chair: number, v: RingBond, look: NewmanLook, ring = true, rs?: ReadRs): NewmanData {
  const seen = seenDown(r, chair, v);
  const data = (subs: readonly ViewSub[], n: number): NewmanGroup[] => subs.filter((s) => ring || s.kind !== 'ring').map((s, i) => {
    const g = s.group === undefined ? undefined : r.groups[s.group];
    if (s.kind === 'ring') return { atom: n + i, angle: s.angle, label: 'CH2', size: 0, ring: n ? 5 : 0 };
    return { atom: n + i, angle: s.angle, label: g?.label ?? 'H', size: g ? (Object.prototype.hasOwnProperty.call(A_VALUES, g.key) ? A_VALUES[g.key].a : 1) : 0 };
  });
  // (R and S as read from the whole ring: a sawhorse of it has the ring cut open, which can turn them round)
  const centre = (pos: number): NewmanCentre => { const x = rs?.(r.atoms[pos]); return { z: 6, ...(x === 'R' || x === 'S' ? { rs: x } : {}) }; };
  return { kind: 'newman', centres: [centre(v.f), centre(v.b)], front: data(seen.front, 0), back: data(seen.back, 3), turn: 0, conformer: 0, method: 'chair', source: 'angle', look: { ...look, ideal: true, rs: false } };
}

/** The settings' look with every label plain, for the colors here. */
const plain = (look: NewmanLook): NewmanLook => ({ ...look, ranks: [0, 1, 2].map(() => ({ color: '#000000', bold: false, italic: false, bond: false })) as NewmanLook['ranks'] });
const toward = (deg: number): Vec => ({ x: Math.sin((deg * Math.PI) / 180), y: -Math.cos((deg * Math.PI) / 180) });

/** One circle with its groups in the chairs' colors; the ring's bonds only when `ring`. */
function circle(doc: Doc, m: Measure, r: ChairRing, chair: number, v: RingBond, look: NewmanLook, c: Vec, ring: boolean): { front: ViewSub[]; back: ViewSub[]; R: number; end: number } {
  const seen = seenDown(r, chair, v), made = drawNewman(doc, m, chairNewman(r, chair, v, plain(look), ring), c);
  // (its labels come front carbon first, in the order given, none for the ring)
  [...seen.front, ...seen.back].filter((s) => s.kind !== 'ring').forEach((s, i) => {
    const cap = doc.captions.get(made.captions[i]);
    if (cap) doc.updateCaption(cap.id, { runs: cap.runs.map((x) => ({ ...x, color: s.group === undefined ? INK.h : s.kind === 'ax' ? INK.ax : INK.eq })) });
  });
  const R = look.radius * doc.style.bondLength;
  return { ...seen, R, end: R * (1 + look.reach) };
}

/** A small gray word (a ring carbon's number) with its middle at a point. */
function word(doc: Doc, m: Measure, text: string, at: Vec): void {
  const cap = doc.addCaption({ x: at.x, y: at.y, runs: chemRuns(text).map((x) => ({ ...x, color: INK.h, size: doc.style.captionSize * 0.8 })), justify: 'center', chem: false });
  const b = m.captionBox(cap);
  doc.updateCaption(cap.id, { x: cap.x + at.x - (b.x1 + b.x2) / 2, y: cap.y + at.y - (b.y1 + b.y2) / 2 });
}

/** Down one bond, the two ring carbons beyond it numbered; `mark`: two groups that are gauche, joined by a red arc. Call inside an edit. */
export function drawDownBond(doc: Doc, m: Measure, r: ChairRing, chair: number, v: RingBond, look: NewmanLook = NEWMAN_LOOK, mark?: SeenPair): void {
  const { front, back, R, end } = circle(doc, m, r, chair, v, look, { x: 0, y: 0 }, true), size = doc.style.captionSize;
  for (const s of [...front, ...back]) if (s.kind === 'ring') { const u = toward(s.angle), d = end + 0.75 * size; word(doc, m, `C${r.loc[s.to!]}`, { x: u.x * d, y: u.y * d }); }
  if (!mark || mark.name !== 'gauche') return;
  const p = toward(mark.front.angle), q = toward(mark.back.angle), d = (R + end) / 2, clockwise = p.x * q.y - p.y * q.x > 0;
  doc.addArrow({ tail: { x: p.x * d, y: p.y * d }, head: { x: q.x * d, y: q.y * d }, headStyle: 'none', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: ((clockwise ? 1 : -1) * Math.PI) / 3, headLength: 0, headWidth: 0, color: INK.ax, lineWidth: doc.style.lineWidth * 2 });
}

/** How far the two circles are from the ring carbons between them, and from the middle: farther where one of those has groups to write. */
function wholeSize(doc: Doc, r: ChairRing, v: RingBond, look: NewmanLook): { long: number; half: number } {
  const join = joints(v), long = look.radius * doc.style.bondLength * (1 + look.reach) * (r.groups.some((g) => g.pos === join.front || g.pos === join.back) ? 2.05 : 1.45);
  return { long, half: long * Math.sin(Math.PI / 3) };
}

/** The whole ring: this bond and the one across from it side by side, joined in front and behind by the other two carbons. Call inside an edit. */
export function drawWholeRing(doc: Doc, m: Measure, r: ChairRing, chair: number, v: RingBond, look: NewmanLook = NEWMAN_LOOK): void {
  const other = across(v), to = (seenDown(r, chair, v).front.find((s) => s.kind === 'ring')!), R = look.radius * doc.style.bondLength;
  // the bond this one's front ring bond leans toward is the side the other circle is on
  const side = Math.sign(toward(to.angle).x), join = joints(v);
  const { long, half } = wholeSize(doc, r, v, look);
  const ends = [v, other].map((x, i) => {
    const c = { x: side * (i ? half : -half), y: 0 };
    return { c, ...circle(doc, m, r, chair, x, look, c, false) };
  });
  const size = doc.style.captionSize;
  for (const back of [false, true]) {
    let at: Vec = { x: 0, y: 0 };
    for (const e of ends) {
      const u = toward((back ? e.back : e.front).find((s) => s.kind === 'ring')!.angle), from = back ? R : 0;
      at = { x: e.c.x + u.x * long, y: e.c.y + u.y * long };
      doc.addShape({ kind: 'line', x1: e.c.x + u.x * from, y1: e.c.y + u.y * from, x2: at.x, y2: at.y, color: '#000000' });
    }
    const pos = back ? join.back : join.front, on = r.groups.filter((g) => g.pos === pos).map((g) => g.label);
    word(doc, m, `C${r.loc[pos]}`, { x: at.x, y: at.y - Math.sign(at.y || 1) * 0.6 * size });
    if (on.length) word(doc, m, on.join(', '), { x: at.x, y: at.y + Math.sign(at.y || 1) * 0.65 * size });
  }
}

/**
 * Both chairs side by side, the Newman tool's eye on each looking down one of its bonds, and under each what
 * it sees: a projection that can be restyled as any other, or the whole ring as lines and text. Null when the
 * ring can't be drawn as its chairs.
 */
export function chairsWithNewman(doc: Doc, r: ChairRing, order: readonly number[], v: RingBond & { whole: boolean }, prefs: Pick<NewmanPrefs, 'look' | 'markColor'>, m: Measure, rs?: ReadRs): Doc | null {
  // (two whole rings side by side, with room for the labels at their ends)
  const ends = Math.max(1, ...r.groups.map((g) => g.label.length)) * 0.7 * doc.style.captionSize;
  const got = chairsDrawing(doc, r, order, m, undefined, v.whole ? 2 * (wholeSize(doc, r, v, prefs.look).half + prefs.look.radius * doc.style.bondLength * (1 + prefs.look.reach) + ends) + doc.style.bondLength : 0);
  if (!got) return null;
  const out = got.doc, L = doc.style.bondLength;
  out.edit('Newman', () => {
    order.forEach((chair, i) => {
      const at = (pos: number): Vec => out.atoms.get(got.ids[i].get(r.atoms[pos])!)!, ring = r.atoms.map((_, pos) => at(pos));
      const x = ring.reduce((s, a) => s + a.x, 0) / 6, c = { x, y: got.base + 4.2 * L };
      const w = across(v), f = at(v.f), b = at(v.b), g = at(w.f);
      // (for the whole ring the eye is between the two bonds, past the carbon that joins them)
      const from = v.whole ? { x: (f.x + g.x) / 2 + (f.x - b.x), y: (f.y + g.y) / 2 + (f.y - b.y) } : f;
      drawEyeMark(out, from, { x: from.x - (f.x - b.x), y: from.y - (f.y - b.y) }, prefs.markColor, prefs.look.eye ?? 'plain');
      if (v.whole) {
        const had = new Set([...out.captions.keys(), ...out.shapes.keys()]);
        drawWholeRing(out, m, r, chair, v, prefs.look);
        for (const cap of [...out.captions.values()]) if (!had.has(cap.id)) out.updateCaption(cap.id, { x: cap.x + c.x, y: cap.y + c.y });
        for (const s of [...out.shapes.values()]) if (!had.has(s.id)) out.updateShape(s.id, { x1: s.x1 + c.x, y1: s.y1 + c.y, x2: s.x2 + c.x, y2: s.y2 + c.y });
      } else putNewman(out, m, chairNewman(r, chair, v, prefs.look, true, rs), c);
      addCentered(out, m, [{ text: (v.whole ? [v, w] : [v]).map((x) => `C${r.loc[x.f]} → C${r.loc[x.b]}`).join(', ') }], x, got.base + 7.6 * L);
    });
  });
  return out;
}
