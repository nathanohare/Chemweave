// Convert Ink with AI: what was read from ink, drawn where the ink was (inside the caller's edit).

import type { Rect, Vec } from '../geom';
import { rectsOverlap } from '../geom';
import type { Doc, TextRun } from '../model';
import { arrowTextFontOf, arrowTextSizeOf } from '../drawing-styles';
import { atomsBox, type Selection } from '../editor/arrange';
import { plainMeasure } from '../chem/reaction';
import { addMolfile } from '../io/chem-formats';
import type { InkItem } from './ink-read';

/** Something read from ink, ready to draw: where its ink was, a structure's molfile, an arrow's line. */
export interface InkThing { item: InkItem; box: Rect; molblock?: string | null; line?: { tail: Vec; head: Vec; sweep: number } }

/** A text's runs as it is written in a drawing, its formulas set as formulas. */
const runsOf = (text: string, look: Partial<TextRun> = {}): TextRun[] => [{ text, formula: true, ...look }];

interface Drawn { item: InkItem; /** The middle of its ink. */ mid: Vec; /** The box it takes, round its own middle. */ box: Rect; to(at: Vec): void }

const middle = (r: Rect): Vec => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });

/**
 * Draws the things where their ink was, at the drawing's own size. Structures drawn small by hand
 * can come out larger than their ink: everything is then moved apart, as little as keeps the things
 * clear of each other. Returns what was added.
 */
export function drawThings(doc: Doc, things: InkThing[]): Selection {
  const sel: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() },
     m = plainMeasure(doc), { bondLength: L, lineWidth: lw } = doc.style;
  const all = things.map((t) => t.box);
  const from = middle({ x1: Math.min(...all.map((b) => b.x1)), y1: Math.min(...all.map((b) => b.y1)), x2: Math.max(...all.map((b) => b.x2)), y2: Math.max(...all.map((b) => b.y2)) });
  const box = (id: number) => m.captionBox(doc.captions.get(id)!);
  const put = (id: number, to: { x?: number; y1?: number; y2?: number; y?: number }) => {
    const c = doc.captions.get(id)!, b = box(id), mid = middle(b);
    doc.updateCaption(id, { x: c.x + (to.x === undefined ? 0 : to.x - mid.x), y: c.y + (to.y1 !== undefined ? to.y1 - b.y1 : to.y2 !== undefined ? to.y2 - b.y2 : to.y !== undefined ? to.y - mid.y : 0) });
  };
  const caption = (runs: TextRun[], justify: 'left' | 'center') => { const { id } = doc.addCaption({ x: 0, y: 0, runs, justify }); sel.captions.add(id); return id; };
  // each thing drawn round the page's corner first, to see how much room it takes
  const drawn = things.flatMap(({ item, box: ink, molblock, line }): Drawn[] => {
    const mid = middle(ink);
    if (item.kind === 'structure' && molblock) {
      const ids = addMolfile(doc, molblock, 0, 0), b = atomsBox(doc, ids, m), c = middle(b);
      for (const id of ids) { sel.atoms.add(id); for (const x of doc.adj.get(id) ?? []) sel.bonds.add(x); }
      return [{ item, mid, box: { x1: b.x1 - c.x, y1: b.y1 - c.y, x2: b.x2 - c.x, y2: b.y2 - c.y }, to: (at: Vec) => doc.moveAtoms(ids, at.x - c.x, at.y - c.y) }];
    }
    if (item.kind === 'text') {
      const id = caption(runsOf(item.text), 'left'), b = box(id), c = middle(b);
      return [{ item, mid, box: { x1: b.x1 - c.x, y1: b.y1 - c.y, x2: b.x2 - c.x, y2: b.y2 - c.y }, to: (at: Vec) => put(id, at) }];
    }
    if (item.kind === 'arrow' && line) {
      const look = { size: arrowTextSizeOf(doc.style), font: arrowTextFontOf(doc.style) };
      const [above, below] = [item.above, item.below].map((t) => (t ? caption(runsOf(t, look), 'center') : null));
      const wide = Math.max(0, ...[above, below].flatMap((id) => (id === null ? [] : [box(id).x2 - box(id).x1])));
      const tall = (id: number | null) => (id === null ? 0 : box(id).y2 - box(id).y1);
      const arc = item.arrow === 'curved' || item.arrow === 'fishhook', d = { x: line.head.x - line.tail.x, y: line.head.y - line.tail.y }, long = Math.hypot(d.x, d.y) || 1;
      const level = !arc && Math.abs(d.x) >= Math.abs(d.y);
      // (as long as its text needs, and never so short that it is only a head)
      const half = Math.max(long, arc ? 0 : lw * 25, level ? wide + L * 0.6 : 0) / 2, way = { x: (d.x / long) * half, y: (d.y / long) * half };
      const retro = item.arrow === 'retro', both = item.arrow === 'resonance';
      const { id } = doc.addArrow({
        tail: { x: -way.x, y: -way.y }, head: way, headStyle: item.arrow === 'equilibrium' || (item.arrow === 'fishhook' && line.sweep > 0) ? 'halfLeft' : item.arrow === 'fishhook' ? 'halfRight' : 'full',
        tailStyle: item.arrow === 'equilibrium' ? 'halfLeft' : both ? 'full' : 'none',
        headType: retro ? 'angle' : 'solid', line: 'solid', noGo: false, equilibrium: item.arrow === 'equilibrium', sweep: line.sweep,
        ...(retro ? { shaftSpacing: lw * 6, headLength: lw * 6, headWidth: lw * 1.5 } : { headLength: lw * 10, headWidth: lw * 2.5 }),
      });
      sel.arrows.add(id);
      const off = 0.3 * look.size + (retro || item.arrow === 'equilibrium' ? lw * 3 : 0);
      // (text at an upright arrow goes beside it: what is "over" it at its left)
      const side = Math.abs(way.x) + off + wide / 2;
      const span = level ? { x: half, up: Math.abs(way.y) + (above === null ? 2 : off + tall(above)), down: Math.abs(way.y) + (below === null ? 2 : off + tall(below)) } : { x: wide ? side + wide / 2 : Math.abs(way.x) + 2, up: Math.abs(way.y), down: Math.abs(way.y) };
      const c = middle({ x1: line.tail.x, y1: line.tail.y, x2: line.head.x, y2: line.head.y });
      return [{ item, mid: c, box: { x1: -span.x, y1: -span.up, x2: span.x, y2: span.down }, to: (at: Vec) => {
        doc.updateArrow(id, { tail: { x: at.x - way.x, y: at.y - way.y }, head: { x: at.x + way.x, y: at.y + way.y } });
        if (above !== null) put(above, level ? { x: at.x, y2: at.y - off } : { x: at.x - side, y: at.y });
        if (below !== null) put(below, level ? { x: at.x, y1: at.y + off } : { x: at.x + side, y: at.y });
      } }];
    }
    return [];
  });
  const at = (p: Vec, k: number): Vec => ({ x: from.x + (p.x - from.x) * k, y: from.y + (p.y - from.y) * k });
  const pad = L * 0.2;
  // (an electron-pushing arrow lies over the structures it is about)
  const solid = drawn.filter(({ item: a }) => !(a.kind === 'arrow' && (a.arrow === 'curved' || a.arrow === 'fishhook')));
  const clashes = (k: number) => {
    const boxes = solid.map((d) => { const c = at(d.mid, k); return { x1: c.x + d.box.x1 - pad, y1: c.y + d.box.y1 - pad, x2: c.x + d.box.x2 + pad, y2: c.y + d.box.y2 + pad }; });
    let n = 0;
    boxes.forEach((a, i) => { for (const b of boxes.slice(i + 1)) if (rectsOverlap(a, b)) n++; });
    return n;
  };
  let k = 1, fewest = clashes(1);
  for (let t = 1.1; fewest && t <= 5; t += 0.1) { // bounded: 40 sizes, from 1.1 to 5
    const n = clashes(t);
    if (n < fewest) { fewest = n; k = t; }
  }
  for (const d of drawn) d.to(at(d.mid, k));
  return sel;
}
