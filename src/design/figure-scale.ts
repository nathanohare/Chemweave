// The sizes a figure keeps as data beside what it drew (a TLC plate, gel or MO diagram, a torsion
// chart, a layout diagram), scaled with the drawing: its next edit draws it again from these, so
// they have to be the size the figure now is (Slide Size, Scale, a paste at another bond length).

import type { Shape } from '../model';

/**
 * The change to shape `s` when its drawing is scaled by `k`: its figure's sizes, margins and shifts.
 * `text`: the size of its text goes with it too (Scale and Slide Size keep text its size).
 */
export function scaleFigure(s: Shape, k: number, text = false): Pick<Partial<Shape>, 'plate' | 'torsion' | 'diagram'> {
  const { plate: p, torsion: t, diagram: d } = s;
  const m = p?.margins;
  // (an MO diagram's electrons and pictures are measured against the diagram's size, so they go with it as they are)
  return {
    ...(p ? { plate: { ...p, w: p.w * k, h: p.h * k, ...(m ? { margins: { l: m.l * k, t: m.t * k, r: m.r * k, b: m.b * k } } : {}) } } : {}),
    ...(t ? { torsion: { ...t, w: t.w * k, h: t.h * k, ...(t.shifts ? { shifts: Object.fromEntries(Object.entries(t.shifts).map(([key, v]) => [key, v * k])) } : {}) } } : {}),
    ...(d ? {
      diagram: {
        ...d, w: d.w * k, h: d.h * k,
        ...(text && d.size !== undefined ? { size: d.size * k } : {}),
        ...(d.figs ? { figs: Object.fromEntries(Object.entries(d.figs).map(([line, f]) => [line, { w: f.w * k, h: f.h * k }])) } : {}),
      },
    } : {}),
  };
}
