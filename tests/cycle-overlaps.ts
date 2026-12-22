// What a drawn catalytic cycle prints on top of what: a name over a name, or an arrow's line
// through a name. Used by the sweep over every ready-made cycle.
import { Doc } from '../src/model';
import { arrowPoints } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { buildCycle, type CycleLook, type CycleSpec } from '../src/chem/cycles';

export function cycleOverlaps(spec: CycleSpec, look: CycleLook): string[] {
  const doc = new Doc(), m = plainMeasure(doc), out = new Set<string>();
  const made = buildCycle(doc, m, spec, look, { x: 300, y: 300 });
  const names = made.captions.map((id) => { const c = doc.captions.get(id)!; return { text: c.runs.map((r) => r.text).join(''), b: m.captionBox(c) }; });
  names.forEach((p, i) => {
    for (const q of names.slice(0, i)) if (Math.min(p.b.x2, q.b.x2) - Math.max(p.b.x1, q.b.x1) > 0.5 && Math.min(p.b.y2, q.b.y2) - Math.max(p.b.y1, q.b.y1) > 0.5) out.add(`${q.text} over ${p.text}`);
    for (const r of doc.arrows.values()) if (arrowPoints(r, 60).some((v) => v.x > p.b.x1 + 0.5 && v.x < p.b.x2 - 0.5 && v.y > p.b.y1 + 0.5 && v.y < p.b.y2 - 0.5)) out.add(`arrow through ${p.text}`);
  });
  return [...out];
}
