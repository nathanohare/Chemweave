// A ChemDraw file with a drawing extremely far from the page, or with one of its objects there, has every place
// past the limit brought in to it one number at a time by the reader (far-places.ts), which puts all the atoms of a
// far structure on one spot. Here each such object is moved near the page whole first, so it keeps its shape.

import { MAX_PLACE, middle } from './far-places';
import { withoutDoctype } from './xml';

/** The attributes that hold places, x and y in turn; those of three numbers a point end in 3D. */
const PLACES = ['p', 'BoundingBox', 'Head3D', 'Tail3D', 'Center3D', 'MajorAxisEnd3D', 'MinorAxisEnd3D', 'CurvePoints', 'TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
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
      if (v.length > 1 && v.every(Number.isFinite)) out.push({ el, name, v, step: name.endsWith('3D') ? 3 : 2 });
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

/**
 * The file's text with each page's objects that are extremely far from it moved near it whole, and how many were moved;
 * null when that would change nothing, or when no object would lose its shape as it is: one far place of an object is
 * brought in by the reader, and the file keeps what it says there until the object is changed. The whole drawing is moved together where its middle is that far off, and
 * then any object that is still past the limit by itself, up to the limit.
 */
export function broughtNear(text: string): { text: string; moved: number } | null {
  const xml = new DOMParser().parseFromString(withoutDoctype(text), 'application/xml'), root = xml.documentElement;
  if (!root || xml.getElementsByTagName('parsererror').length) return null;
  const pages = [root, ...Array.from(root.children).filter((c) => c.nodeName === 'page')];
  let moved = 0;
  for (const page of pages) {
    const things = Array.from(page.children).filter((c) => c.nodeName !== 'page').map(placesIn).filter((held) => held.length);
    if (!things.some(losesShape)) continue;
    const all = things.flat();
    const by = [0, 0];
    for (const axis of [0, 1] as const) {
      const at = middle(along(all, axis), MAX_PLACE);
      if (Math.abs(at) > MAX_PLACE / 2) by[axis] = (axis ? PAGE_MIDDLE.y : PAGE_MIDDLE.x) - at;
    }
    for (const held of things) {
      const shift = [...by];
      for (const axis of [0, 1] as const) {
        const v = along(held, axis), at = middle([...v], MAX_PLACE);
        // (as far out as it reaches from its middle, but for a place of its own that is far off)
        let reach = 0;
        for (const x of v) if (Math.abs(x - at) <= MAX_PLACE / 2) reach = Math.max(reach, Math.abs(x - at));
        const most = MAX_PLACE - reach, now = at + shift[axis];
        if (Math.abs(now) > most) shift[axis] += Math.sign(now) * most - now;
      }
      if (!shift[0] && !shift[1]) continue;
      moved++;
      for (const { el, name, v, step } of held) el.setAttribute(name, v.map((x, i) => (i % step < 2 ? Number((x + shift[i % step]).toFixed(4)) : x)).join(' '));
    }
  }
  return moved ? { text: new XMLSerializer().serializeToString(xml), moved } : null;
}
