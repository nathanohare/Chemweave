// What a drawn MO diagram prints on top of what: names over names, and electron arrows through the
// line of another level. Used by the sweep over every ready-made diagram.
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { drawMo, moColumns, moY, type MoSpec } from '../src/design/mo';

export function moOverlaps(spec: MoSpec, wide: number, high: number): string[] {
  const doc = new Doc(), m = plainMeasure(doc), L = doc.style.bondLength, at = { x: 0, y: 0 }, w = wide * L, h = high * L;
  const out: string[] = [];
  let parts!: ReturnType<typeof drawMo>;
  doc.bulk(() => { parts = drawMo(doc, m, spec, at, w, h); });
  const names = parts.captions.map((id) => { const c = doc.captions.get(id)!; return { text: c.runs.map((r) => r.text).join(''), box: m.captionBox(c) }; });
  names.forEach((a, i) => {
    for (const b of names.slice(0, i)) {
      const dx = Math.min(a.box.x2, b.box.x2) - Math.max(a.box.x1, b.box.x1), dy = Math.min(a.box.y2, b.box.y2) - Math.max(a.box.y1, b.box.y1);
      // (a line box is taller than the letters in it: a fifth of the text size may overlap)
      if (dx > 0.5 && dy > 0.5) out.push(`${b.text} over ${a.text}`);
    }
  });
  const { span } = moColumns(spec, at, w, L), y = moY(spec, at, h);
  for (const id of parts.arrows) {
    const a = doc.arrows.get(id)!;
    if (a.tail.x !== a.head.x || Math.abs(a.tail.y - a.head.y) > h / 2) continue;
    const top = Math.min(a.tail.y, a.head.y), foot = Math.max(a.tail.y, a.head.y);
    for (const l of spec.levels) {
      const [x1, x2] = span(l), yy = y(l.e);
      if (a.tail.x > x1 - 1 && a.tail.x < x2 + 1 && yy > top - 0.5 && yy < foot) out.push(`electrons through ${l.column} ${l.label}`);
    }
  }
  return [...new Set(out)];
}
