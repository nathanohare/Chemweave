// A ChemDraw file with a drawing extremely far from the page, or with one of its objects there, has every place
// past the limit brought in to it one number at a time by the reader (far-places.ts), which puts all the atoms of a
// far structure on one spot. Here each such object is moved near the page whole first, so it keeps its shape.

import { MAX_PLACE, middle } from './far-places';
import { withoutDoctype } from './xml';
import { maxOf, minOf } from './min-max';

/** The attributes that hold places, x and y in turn; those of three numbers a point end in 3D, and xyz. */
const PLACES = ['p', 'xyz', 'BoundingBox', 'Head3D', 'Tail3D', 'Center3D', 'MajorAxisEnd3D', 'MinorAxisEnd3D', 'CurvePoints', 'TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
/** Where the middle of a drawing that is itself extremely far off is put: about the middle of a page. */
const PAGE_MIDDLE = { x: 270, y: 360 };

/** One attribute of an object that holds places, as numbers. */
interface Held { el: Element; name: string; v: number[]; step: number }

/** Every place an object and what is in it have; those with something that isn't a number are left as they are. */
function placesIn(top: Element): Held[] {
  const out: Held[] = [], todo = [top];
  // bounded: each element of the file is taken once
  while (todo.length) {
    const el = todo.pop()!;
    for (const name of PLACES) {
      const text = el.getAttribute(name)?.trim();
      if (!text) continue;
      const v = text.split(/[\s,]+/).map(Number);
      if (v.length > 1 && v.every(Number.isFinite)) out.push({ el, name, v, step: name.endsWith('3D') || name === 'xyz' ? 3 : 2 });
    }
    for (let c = el.lastElementChild; c; c = c.previousElementSibling) todo.push(c);
  }
  return out;
}

/** The numbers along x (0) or y (1) of an object's places. */
function along(held: readonly Held[], axis: 0 | 1): number[] {
  const out: number[] = [];
  // bounded: the step is 2 or 3
  for (const h of held) for (let i = axis; i < h.v.length; i += h.step) out.push(h.v[i]);
  return out;
}

/** Whether an object has two different places past the limit, which the reader would bring to one. */
const losesShape = (held: readonly Held[]): boolean =>
  ([0, 1] as const).some((axis) => new Set(along(held, axis).filter((x) => Math.abs(x) > MAX_PLACE)).size > 1);

/** Where most of an object's places are, on each axis. */
const spotOf = (held: readonly Held[]): [number, number] => [middle(along(held, 0), MAX_PLACE), middle(along(held, 1), MAX_PLACE)];

/** The objects of a page or a group, each with its places; a group with parts too far from one another to be moved as one is given as its parts. */
function objectsIn(top: Element): Held[][] {
  const out: Held[][] = [], todo: { el: Element; deep: number }[] = [{ el: top, deep: 0 }];
  // bounded: each element of the file is taken once
  while (todo.length) { const { el: inside, deep } = todo.pop()!; for (const el of Array.from(inside.children)) {
    if (el.nodeName === 'page') continue;
    const held = placesIn(el);
    if (!held.length) continue;
    // (groups in groups only so deep: the places of all in one are gone through again at each)
    if (el.nodeName === 'group' && deep < 20 && ([0, 1] as const).some((axis) => { const v = along(held, axis); return maxOf(v) - minOf(v) > MAX_PLACE; })) todo.push({ el, deep: deep + 1 }); else out.push(held);
  } }
  return out;
}

/**
 * The file's text with each page's objects that are extremely far from it moved near it, and how many were moved;
 * null when that would change nothing, or when no object would lose its shape as it is: one far place of an object is
 * brought in by the reader, and the file keeps what it says there until the object is changed. What is near the page
 * stays where it is. The far objects are moved together, to the page where nothing else is on it, else as far off
 * as a place may be; then any still past the limit by itself.
 */
export function broughtNear(text: string): { text: string; moved: number } | null {
  const xml = new DOMParser().parseFromString(withoutDoctype(text), 'application/xml'), root = xml.documentElement;
  if (!root || xml.getElementsByTagName('parsererror').length) return null;
  const pages = [root, ...Array.from(root.children).filter((c) => c.nodeName === 'page')];
  let moved = 0;
  for (const page of pages) {
    const things = objectsIn(page);
    if (!things.some(losesShape)) continue;
    const far = things.map((held) => ({ held, at: spotOf(held) })).filter(({ at }) => at.some((v) => Math.abs(v) > MAX_PLACE));
    if (!far.length) continue;
    const by = [0, 0], alone = far.length === things.length;
    for (const axis of [0, 1] as const) {
      const at = middle(far.flatMap(({ held }) => along(held, axis)), MAX_PLACE);
      if (Math.abs(at) > MAX_PLACE) by[axis] = (alone ? (axis ? PAGE_MIDDLE.y : PAGE_MIDDLE.x) : (Math.sign(at) * MAX_PLACE) / 2) - at;
    }
    for (const { held, at } of far) {
      const shift = [...by];
      for (const axis of [0, 1] as const) {
        // (as far out as it reaches from its middle, but for a place of its own that is far off)
        let reach = 0;
        for (const x of along(held, axis)) if (Math.abs(x - at[axis]) <= MAX_PLACE / 2) reach = Math.max(reach, Math.abs(x - at[axis]));
        const most = MAX_PLACE - reach, now = at[axis] + shift[axis];
        if (Math.abs(now) > most) shift[axis] += Math.sign(now) * most - now;
      }
      moved++;
      for (const { el, name, v, step } of held) el.setAttribute(name, v.map((x, i) => (i % step < 2 ? Number((x + shift[i % step]).toFixed(4)) : x)).join(' '));
    }
  }
  return moved ? { text: new XMLSerializer().serializeToString(xml), moved } : null;
}
