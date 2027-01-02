// One chair of the Chairs panel as a small picture: axial groups red, equatorial ones blue, the axial
// hydrogens an axial group runs into, an arc for each contact, and the carbons' numbers. The chair is the
// Chair template's own drawing (conformers.json).

import { pushAll } from '../io/min-max';
import { templateById } from '../chem/templates';
import { isAxial, labelPieces, type ChairRing } from '../chem/chair-energy';
import { across, type RingBond } from '../chem/chair-view';
import { reversedLabel } from '../design/newman';

export const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type P = [number, number];
interface Stub { x: number; y: number; axial: boolean }
interface Corner { x: number; y: number; z: number; up: Stub; down: Stub }

/** The two drawings of the chair, each corner by its place: clockwise from the left end. */
let shapes: Corner[][] | null = null;
function corners(): Corner[][] {
  shapes ??= ['chair-ae', 'chair-ae-2'].map((id) => {
    const t = templateById(id)!;
    const at = (i: number) => ({ x: t.atoms[i][0], y: t.atoms[i][1], z: t.z?.[i] ?? 0 });
    let area = 0;
    for (let i = 0; i < 6; i++) { const p = at(i), q = at((i + 1) % 6); area += p.x * q.y - q.x * p.y; }
    const order = area > 0 ? [0, 1, 2, 3, 4, 5] : [5, 4, 3, 2, 1, 0];
    const left = order.reduce((b, i) => (at(i).x < at(b).x ? i : b), order[0]), from = order.indexOf(left);
    return order.map((_, k) => order[(from + k) % 6]).map((i): Corner => {
      const ends = t.bonds.flatMap(([a, b]) => (a === i && b >= 6 ? [b] : b === i && a >= 6 ? [a] : [])).map(at);
      const ax = Math.abs(ends[0].x - at(i).x) < Math.abs(ends[1].x - at(i).x) ? 0 : 1;
      const axial = { x: ends[ax].x, y: ends[ax].y, axial: true }, equatorial = { x: ends[1 - ax].x, y: ends[1 - ax].y, axial: false };
      return { ...at(i), ...(axial.y < at(i).y ? { up: axial, down: equatorial } : { up: equatorial, down: axial }) };
    });
  });
  return shapes;
}

/** Where C1 is drawn: the right end. */
const FIRST = 3;
/** The place a ring atom is drawn at. */
const placeOf = (r: ChairRing, pos: number): number => (pos - r.loc.indexOf(1) + FIRST + 6) % 6;
/** Which of the two drawings shows chair 0 or 1 with C1 at the right end. */
function shapeFor(r: ChairRing, chair: number): Corner[] {
  const up = isAxial(chair, 0, true), at = placeOf(r, 0);
  return corners().find((c) => c[at].up.axial === up)!;
}
/** The chair shown as Chair A: the one the ring is drawn as, else the one whose C1 has its axial bond up. */
export function firstChair(r: ChairRing): 0 | 1 {
  return r.drawn ?? (isAxial(0, r.loc.indexOf(1), true) ? 0 : 1);
}

export interface ChairLook {
  axialH: boolean; contacts: boolean; numbers: boolean;
  /** R or S by ring place, where shown. */
  rs?: ReadonlyMap<number, string>;
  /** Each group's cost, already written, where shown. */
  cost?: (group: number) => string;
  /** The ring bond its Newman projection looks down, with an eye at the front end; `whole`: and the bond across the ring. */
  seen?: RingBond & { whole: boolean };
  /** Each half of a ring bond can be clicked, to look down it from that end. */
  pick?: boolean;
}

const SCALE = 44, f = (v: number) => v.toFixed(1);
const line = (a: P, b: P, cls: string) => `<line class="${cls}" x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}"/>`;
/** About how wide text is in the labels' 15 px Arial. */
const wide = (t: string) => [...t].reduce((s, c) => s + (/[A-Z]/.test(c) ? 10.9 : /[0-9+−]/.test(c) ? 6 : /[il()\-]/.test(c) ? 5 : 8), 0);

function labelSvg(label: string): string {
  let was = 0;
  return labelPieces(label).map((p) => {
    const at = p.sub ? 3.5 : p.sup ? -5 : 0, dy = at === was ? '' : ` dy="${at - was}"`;
    was = at;
    return `<tspan${dy}${at ? ' font-size="10.5"' : ''}${p.italic ? ' font-style="italic"' : ''}>${esc(p.text)}</tspan>`;
  }).join('');
}

/** The chair as SVG text; `name` is what a screen reader says. */
export function chairSvg(r: ChairRing, chair: number, o: ChairLook, name: string, width = 118): string {
  const R = shapeFor(r, chair), pt = (c: { x: number; y: number }): P => [c.x * SCALE, c.y * SCALE];
  const bonds: [number, string][] = [], front: string[] = [], ends: P[] = [];
  let half = width;
  const stubOf = (pos: number, up: boolean) => { const c = R[placeOf(r, pos)]; return up ? c.up : c.down; };
  const seen = o.seen ? [o.seen, ...(o.seen.whole ? [across(o.seen)] : [])] : [];
  for (let pos = 0; pos < 6; pos++) {
    const a = R[placeOf(r, pos)], q = R[placeOf(r, (pos + 1) % 6)], on = seen.some((v) => (v.f === pos && v.b === (pos + 1) % 6) || (v.b === pos && v.f === (pos + 1) % 6));
    bonds.push([(a.z + q.z) / 2, line(pt(a), pt(q), `cc-bond${on ? ' cc-seen' : ''}`)]);
  }
  const taken = new Set(r.groups.map((g) => `${g.pos}${g.up}`));
  r.groups.forEach((g, i) => {
    const c = R[placeOf(r, g.pos)], b = stubOf(g.pos, g.up), a = pt(c), z = pt(b), kind = b.axial ? 'ax' : 'eq';
    const L = Math.hypot(z[0] - a[0], z[1] - a[1]), long = L > 26;
    // (the bond stops short of its label; a bond drawn short has its label past its end)
    const t = long ? (L - 9.5) / L : 1, past = long ? 1 : 1.15;
    bonds.push([c.z + 0.01, line(a, [a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t], `cc-bond cc-${kind}`)]);
    const e: P = [a[0] + (z[0] - a[0]) * past, a[1] + (z[1] - a[1]) * past];
    const left = !b.axial && z[0] < a[0] - 6, text = left ? reversedLabel(g.label) : g.label;
    const alkyl = labelPieces(g.label)[0].italic, head = alkyl ? '' : /^[A-Z][a-z]?/.exec(g.label)?.[0] ?? '';
    // centered on the atom that is bonded (the whole label for t-Bu, whose bond is to no letter of it)
    const width = wide(text) + (alkyl ? 5 : 0), off = alkyl || !head ? (b.axial ? width / 2 : 4) : wide(head) / 2;
    const y = e[1] + (b.axial ? (g.up ? 0 : 6) : 5), x = left ? e[0] + off : e[0] - off;
    half = Math.max(half, left ? width - x + 4 : x + width + (o.cost && b.axial ? 30 : 0) + 4);
    front.push(`<text class="cc-lab cc-${kind}" data-g="${i}" x="${f(x)}" y="${f(y)}"${left ? ' text-anchor="end"' : ''}>${labelSvg(text)}</text>`);
    ends[i] = [e[0], e[1] - (b.axial && g.up ? 4 : -2)];
    if (o.cost && b.axial) front.push(`<text class="cc-cost" x="${f(x + width + 3)}" y="${f(y)}">${esc(o.cost(i))}</text>`);
  });
  // what an axial group runs into: the axial bonds on its side two places round either way
  const arcs: [number, number | null, P, P][] = [];
  r.groups.forEach((g, i) => {
    if (!isAxial(chair, g.pos, g.up)) return;
    for (const pos of [(g.pos + 2) % 6, (g.pos + 4) % 6]) {
      const j = r.groups.findIndex((x) => x.pos === pos && x.up === g.up);
      if (j > i) arcs.push([i, j, ends[i], ends[j]]);
      if (j >= 0 || !o.axialH) continue;
      const c = R[placeOf(r, pos)], a = pt(c), z = pt(stubOf(pos, g.up)), h: P = [a[0] + (z[0] - a[0]) * 0.9, a[1] + (z[1] - a[1]) * 0.9];
      const key = `${pos}${g.up}`;
      if (!taken.has(key)) {
        taken.add(key);
        bonds.push([c.z, line(a, [a[0] + (h[0] - a[0]) * 0.8, a[1] + (h[1] - a[1]) * 0.8], 'cc-hbond')]);
        front.push(`<text class="cc-h" x="${f(h[0])}" y="${f(h[1] + 4)}" text-anchor="middle">H</text>`);
      }
      arcs.push([i, null, ends[i], h]);
    }
  });
  if (o.contacts) for (const [i, j, a, b] of arcs) {
    const dy = r.groups[i].up ? -13 : 13;
    front.unshift(`<path class="cc-hit" data-g="${i}${j === null ? '' : ` ${j}`}" d="M${f(a[0])} ${f(a[1] + dy * 0.6)} Q${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2 + dy * 1.8)} ${f(b[0])} ${f(b[1] + dy * 0.75)}"/>`);
  }
  let eye: { svg: string; at: P[] } | null = null;
  if (seen.length) {
    const labels = r.groups.flatMap((g, i): P[] => { const c = R[placeOf(r, g.pos)], b = g.up ? c.up : c.down, way = !b.axial && b.x < c.x - 0.2 ? -1 : 1; return [0, 0.5, 1].map((k): P => [ends[i][0] + way * k * wide(g.label), ends[i][1]]); });
    const lines = [0, 1, 2, 3, 4, 5].map((i): [P, P] => [pt(R[i]), pt(R[(i + 1) % 6])]);
    eye = eyeOf(seen.map((v): [P, P] => [pt(R[placeOf(r, v.f)]), pt(R[placeOf(r, v.b)])]), labels, lines);
    front.push(eye.svg);
  }
  pushAll(front, numbersSvg(r, R, ends, arcs, o, eye?.at ?? []));
  if (o.pick) for (let pos = 0; pos < 6; pos++) for (const other of [(pos + 1) % 6, (pos + 5) % 6]) {
    const a = pt(R[placeOf(r, pos)]), q = pt(R[placeOf(r, other)]), m: P = [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2];
    front.unshift(`<path class="cc-pick" data-f="${pos}" data-b="${other}" d="M${f(a[0])} ${f(a[1])}L${f(m[0])} ${f(m[1])}"><title>${esc(`Look down C${r.loc[pos]}–C${r.loc[other]} from C${r.loc[pos]}`)}</title></path>`);
  }
  bonds.sort((a, b) => a[0] - b[0]);
  return `<svg viewBox="${f(-half)} -84 ${f(2 * half)} 168" role="img" aria-label="${esc(name)}">${bonds.map((x) => x[1]).join('')}${front.join('')}</svg>`;
}

/**
 * The Newman tool's eye, side on, and its dashed arrow along the bond at the front carbon. It stands as far
 * out along the bond's own line as keeps it off the labels and the ring. For two parallel bonds the eye
 * is between them.
 */
function eyeOf(bonds: readonly [P, P][], labels: readonly P[], ring: readonly [P, P][]): { svg: string; at: P[] } {
  const [a, b] = bonds[0], L = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, u: P = [(a[0] - b[0]) / L, (a[1] - b[1]) / L], n: P = [-u[1], u[0]];
  const o: P = bonds.length > 1 ? [(a[0] + bonds[1][0][0]) / 2, (a[1] + bonds[1][0][1]) / 2] : a;
  let off = 0;
  const at = (along: number, by: number): P => [o[0] + u[0] * along + n[0] * (by + off), o[1] + u[1] * along + n[1] * (by + off)];
  const marks = [...labels, ...ring.flatMap(([p, q]) => [0, 0.25, 0.5, 0.75].map((k): P => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]))];
  // (from between two bonds the eye is past the ring, with a short arrow)
  const two = bonds.length > 1, least = two ? 36 : 24, most = two ? 80 : 64;
  let best = least, side = 0, room = -Infinity;
  for (const by of two ? [0, 8, -8, 16, -16] : [0]) for (let d = least; d <= most; d += 4) {
    off = by;
    const e = at(d + 9, 0), near = Math.min(20, ...marks.map((p) => Math.hypot(p[0] - e[0], p[1] - e[1]))) - Math.max(0, Math.abs(e[1]) - 72, Math.abs(e[0]) - 106) * 3;
    if (near > room + 0.5) { room = near; best = d; side = by; }
  }
  off = side;
  const p = (v: P) => `${f(v[0])} ${f(v[1])}`, from = two ? best - 18 : 6, tip = at(from, 0), lid1 = at(best + 4, 8), lid2 = at(best + 4, -8), corner = at(best + 18, 0), bulge = at(best - 1, 0), pupil = at(best + 5, 0);
  return { at: [0, 0.35, 0.7, 1].map((k) => at(from + (best + 18 - from) * k, 0)), svg: `<g class="cc-eye"><path class="cc-eye-way" d="M${p(at(best, 0))}L${p(at(from + 7, 0))}"/><path class="cc-eye-in" d="M${p(tip)}L${p(at(from + 8, 3.2))}L${p(at(from + 8, -3.2))}Z"/><path d="M${p(lid1)}L${p(corner)}L${p(lid2)}Q${p(bulge)} ${p(lid1)}"/><circle class="cc-eye-in" cx="${f(pupil[0])}" cy="${f(pupil[1])}" r="2.6"/></g>` };
}

/** Each substituted carbon's number (and R or S) where it is farthest from everything else drawn; with numbers off, it shows only while it is pointed at in a table (.lit), as C1. */
function numbersSvg(r: ChairRing, R: Corner[], ends: P[], arcs: readonly [number, number | null, P, P][], o: ChairLook, eye: readonly P[]): string[] {
  const busy: P[] = [...eye], pt = (c: { x: number; y: number }): P => [c.x * SCALE, c.y * SCALE];
  const along = (a: P, b: P) => { for (let k = 0; k <= 10; k++) busy.push([a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10]); };
  for (let i = 0; i < 6; i++) along(pt(R[i]), pt(R[(i + 1) % 6]));
  r.groups.forEach((g, i) => {
    const c = R[placeOf(r, g.pos)], b = g.up ? c.up : c.down, way = !b.axial && b.x < c.x - 0.2 ? -1 : 1;
    along(pt(c), ends[i]);
    for (let q = 0; q <= wide(g.label); q += 8) busy.push([ends[i][0] + way * q, ends[i][1]]);
  });
  for (const [i, j, , b] of arcs) if (j === null) along([b[0], b[1] + (r.groups[i].up ? 30 : -30)], b);
  return [...new Set(r.groups.map((g) => g.pos))].map((pos) => {
    const a = pt(R[placeOf(r, pos)]), rs = o.rs?.get(pos), wideBy = rs ? 1.7 : 1;
    let best: [number, number, number] | null = null;
    for (let k = 0; k < 24; k++) for (const d of [11, 14]) {
      const x = a[0] + Math.cos(k * Math.PI / 12) * d * wideBy, y = a[1] + Math.sin(k * Math.PI / 12) * d;
      let near = Infinity;
      for (const q of busy) near = Math.min(near, Math.hypot((q[0] - x) / wideBy, q[1] - y));
      near -= d * 0.15;
      if (!best || near > best[0]) best = [near, x, y];
    }
    busy.push([best![1], best![2]]);
    const w = rs ? 41 : 20;
    return `<g class="cc-n${o.numbers ? '' : ' off'}" data-g="${r.groups.flatMap((g, i) => (g.pos === pos ? [i] : [])).join(' ')}"><rect x="${f(best![1] - w / 2)}" y="${f(best![2] - 7.5)}" width="${w}" height="15" rx="3"/><text x="${f(best![1])}" y="${f(best![2] + 3.5)}" text-anchor="middle"><tspan class="cc-c">C</tspan>${r.loc[pos]}${rs ? `<tspan dx="2.5">(</tspan><tspan font-style="italic">${esc(rs)}</tspan><tspan>)</tspan>` : ''}</text></g>`;
  });
}
