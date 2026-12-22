// Ink on a sheet (the Draw tab): each line is a shape over the cells whose id holds its points
// (design/ink.ts), anchored to the cell under its top left corner as other shapes are.
import { isInkId } from '../design/geo';
import { inkColor, inkLine, inkShape, inkSteps, inkWidthPatch } from '../design/ink';
import { newObjectId } from './sheet-objects';
/** Whether an object on a sheet is a line of ink. */
export const isSheetInk = (o) => o?.kind === 'shape' && isInkId(o.geo);
/** Points to a pixel at 100%. */
const PT = 0.75;
const rd = (x) => Math.round(x * 100) / 100;
const shapeOf = (o) => ({ id: 0, kind: 'geo', geo: o.geo, x1: 0, y1: 0, x2: o.w * PT, y2: o.h * PT, flipH: o.flipH, flipV: o.flipV });
const drawn = new WeakMap();
/** A line of ink's points from its top left corner and its width, in points, as turned. */
export function sheetInkLine(o) {
    const had = drawn.get(o);
    if (had)
        return had;
    const line = inkLine(shapeOf(o));
    drawn.set(o, line);
    return line;
}
/** The line where it shows when it is turned (Office's Rotate). */
export function turnedInk(o) {
    const { pts } = sheetInkLine(o);
    if (!o.rot)
        return pts;
    const a = (o.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = (o.w * PT) / 2, cy = (o.h * PT) / 2;
    return pts.map((p) => ({ x: cx + (p.x - cx) * c - (p.y - cy) * s, y: cy + (p.x - cx) * s + (p.y - cy) * c }));
}
/** A line of ink's path in pixels, `z` to each pixel at 100%, as SVG and Path2D take it. */
export function sheetInkPath(o, z = 1) {
    return inkSteps(sheetInkLine(o).pts).map((s) => `${s[0]}${rd((s[1] / PT) * z)} ${rd((s[2] / PT) * z)}`).join('');
}
export function sheetInkLook(o) {
    const transparency = o.clear ?? 0;
    return { pen: transparency ? 'highlighter' : 'pen', look: { color: inkColor(o.line), width: sheetInkLine(o).width, transparency } };
}
/** A stroke (points on the sheet) as an object to put on it; `anchor` gives the cell of a place in pixels at 100%. */
export function sheetInkOf(s, anchor) {
    // (a line drawn over the edge of the sheet goes along it)
    const edge = s.width / 2 + 0.5;
    const sh = inkShape({ ...s, pts: s.pts.map((p) => ({ x: Math.max(edge, p.x), y: Math.max(edge, p.y) })) });
    if (!sh)
        return null;
    return {
        id: newObjectId(), kind: 'shape', geo: sh.geo, at: anchor(sh.x1 / PT, sh.y1 / PT), w: rd((sh.x2 - sh.x1) / PT), h: rd((sh.y2 - sh.y1) / PT),
        line: s.color, ...(sh.transparency ? { clear: sh.transparency } : {}), placement: 'oneCell',
    };
}
/** A line of ink in another color, thickness or transparency; `moved` gives the cell its corner is in once it has moved (pixels at 100%). */
export function recolorSheetInk(o, patch, moved) {
    const next = { ...o };
    if (patch.color)
        next.line = patch.color;
    if (patch.transparency !== undefined) {
        if (patch.transparency)
            next.clear = patch.transparency;
        else
            delete next.clear;
    }
    if (patch.width) {
        const p = inkWidthPatch(shapeOf(o), patch.width);
        if (p.geo)
            Object.assign(next, { geo: p.geo, w: rd((p.x2 - p.x1) / PT), h: rd((p.y2 - p.y1) / PT), at: moved(p.x1 / PT, p.y1 / PT) });
    }
    return next;
}
