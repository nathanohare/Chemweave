// The sizes a figure keeps as data beside what it drew (an energy diagram, a TLC plate, gel or MO
// diagram, a torsion chart, a layout diagram), scaled with the drawing: its next edit draws it again
// from these, so they have to be the size the figure now is (Slide Size, Scale, a paste at another
// bond length, a zoomed keyframe's slide).

import type { Contents, Shape } from '../model';
import type { EnergyData } from './energy';

/**
 * The change to shape `s` when its drawing is scaled by `k`: its figure's sizes, margins and shifts.
 * `drawn`: a species' structure of an energy diagram scaled as the drawing is, about its own origin.
 * `text`: the size of its text goes with it too (Scale and Slide Size keep text its size).
 */
export function scaleFigure(s: Shape, k: number, drawn: (c: Contents) => Contents, text = false): Pick<Partial<Shape>, 'energy' | 'plate' | 'torsion' | 'diagram'> {
  const { plate: p, torsion: t, diagram: d } = s;
  const m = p?.margins;
  // (an MO diagram's electrons and pictures are measured against the diagram's size, so they go with it as they are)
  return {
    ...(s.energy ? { energy: scaleEnergy(s.energy, k, drawn, text) } : {}),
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

/**
 * An energy diagram scaled by k, as its frame and what it drew are: its plot's size and margins, its own
 * line widths, and the structures drawn for its species (kept as drawn, so they are found again on the
 * diagram when it is next drawn, not drawn a second time beside the scaled ones).
 */
function scaleEnergy(e: EnergyData, k: number, drawn: (c: Contents) => Contents, text: boolean): EnergyData {
  const mg = e.margins;
  const sizes = ['levelWidth', 'joinWidth', 'axisWidth', 'borderWidth', ...(text ? ['labelSize', 'valueSize', 'axisSize'] as const : [])] as const;
  const look = e.look && { ...e.look };
  if (look) for (const x of sizes) { const v = look[x]; if (v !== undefined) look[x] = v * k; }
  return {
    ...e, w: e.w * k, h: e.h * k,
    ...(look ? { look } : {}),
    ...(mg ? { margins: { l: mg.l * k, t: mg.t * k, r: mg.r * k, b: mg.b * k } } : {}),
    paths: e.paths.map((pa) => ({ ...pa, points: pa.points.map((q) => (q.drawn ? { ...q, drawn: drawn(q.drawn) } : q)) })),
  };
}
