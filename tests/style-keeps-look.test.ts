// @vitest-environment jsdom
//
// Changing a drawing's style: what is kept, what is redrawn, and which styles count as the same.
// (Plumbing test: the sizes, fonts and places are invented; no chemistry answers are checked here.)

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { ACS_1996, type DocStyle } from '../src/style';
import { applyStyle, parseOwnStyles, presetLike, presetNamed, sameLook } from '../src/drawing-styles';
import { recordPicture } from '../src/render/picture';

const SLIDES = presetNamed('Slides (ACS 1996 × 2)')!.style;

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 60, y: 0 }, head: { x: 140, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

/** The widths of the lines a drawing is drawn with, thinnest first. */
const strokes = (d: Doc) => [...new Set(recordPicture(d)!.items.flatMap((i) => (i.kind === 'path' && i.stroke ? [+i.stroke.width.toFixed(3)] : [])))].sort((a, b) => a - b);

describe('drawing styles', () => {
  it('keeps your own style with a margin width of 0 when settings are read', () => {
    const own = parseOwnStyles([{ ...ACS_1996, name: 'No Margin', marginWidth: 0 }]);
    expect(own).toEqual([{ ...ACS_1996, name: 'No Margin', marginWidth: 0 }]);
    // the other numbers still can't be 0
    expect(parseOwnStyles([{ ...ACS_1996, name: 'Bad', lineWidth: 0 }, { ...ACS_1996, name: 'Bad 2', marginWidth: -1 }, { ...ACS_1996, name: 'Bad 3', chainAngle: 0 }])).toEqual([]);
  });

  it('Keep their formatting keeps the line width of arrows and shapes drawn already', () => {
    const d = new Doc();
    const ids = d.edit('make', () => ({
      arrow: d.addArrow({ ...ARROW }).id,
      own: d.addArrow({ ...ARROW, lineWidth: 0.9 }).id,
      shapes: ([
        { kind: 'rect', x1: 0, y1: 20, x2: 40, y2: 40, rounded: true, shadow: true },
        { kind: 'oval', x1: 50, y1: 20, x2: 90, y2: 40, dashed: true },
        { kind: 'line', x1: 0, y1: 60, x2: 40, y2: 60 },
        { kind: 'bracket', x1: 0, y1: 100, x2: 0, y2: 70, bracket: 'square', repeat: 'n' },
        { kind: 'geo', geo: 'hexagon', x1: 100, y1: 20, x2: 140, y2: 40 },
        { kind: 'table', x1: 0, y1: 120, x2: 80, y2: 140, table: { cols: [40, 40], rows: [[{ runs: [{ text: 'a' }] }, { runs: [] }]], head: 0, lines: 'grid' } },
      ] as Omit<Shape, 'id'>[]).map((s) => d.addShape(s).id),
      bold: d.addShape({ kind: 'line', x1: 0, y1: 65, x2: 40, y2: 65, bold: true }).id,
    }));
    const before = recordPicture(d)!.items;
    expect(strokes(d)).toEqual([0.6, 0.9, 1.5]);
    d.edit('style', () => applyStyle(d, SLIDES, 'new-only'));
    expect(d.style.lineWidth).toBe(1.2);
    expect(strokes(d)).toEqual([0.6, 0.9, 1.5]);
    // every line, corner, dash, shadow and label is drawn as it was
    expect(recordPicture(d)!.items).toEqual(before);
    expect(d.arrows.get(ids.own)!.lineWidth).toBe(0.9);
    expect(d.shapes.get(ids.bold)!.bold).toBe(true);
    // undone in one step
    d.undo();
    expect(d.arrows.get(ids.arrow)!.lineWidth).toBeUndefined();
    for (const id of ids.shapes) expect(d.shapes.get(id)!.lineWidth).toBeUndefined();
  });

  it('tells a style with bold labels from the preset with the same numbers', () => {
    const bold: DocStyle = { ...ACS_1996, name: 'Bold Labels', labelFace: 97 };
    expect(sameLook(bold, ACS_1996)).toBe(false);
    expect(presetLike(bold)).toBeUndefined();
    expect(sameLook({ ...ACS_1996, captionFace: 97 }, ACS_1996)).toBe(false);
    // (the formula bits alone draw the same)
    expect(sameLook({ ...ACS_1996, labelFace: 96, captionFace: 0 }, ACS_1996)).toBe(true);
  });

  it('redraws reagent text at the new style’s arrow text size and font', () => {
    const from: DocStyle = { ...ACS_1996, name: 'From', arrowTextSize: 8, arrowTextFont: 'Georgia' }, to: DocStyle = { ...ACS_1996, name: 'To', captionSize: 12, arrowTextSize: 9, arrowTextFont: 'Verdana' };
    const d = new Doc();
    d.style = { ...from };
    const cap = (x: number, y: number, run: { size?: number; font?: string }) => d.addCaption({ x, y, runs: [{ text: 'NaH', ...run }], justify: 'left' }).id;
    const ids = d.edit('make', () => {
      d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0).id);
      d.addBond(d.addAtom(180, 0).id, d.addAtom(194.4, 0).id);
      d.addArrow({ ...ARROW });
      return { above: cap(85, -4, { size: 8, font: 'Georgia' }), below: cap(85, 14, { size: 8, font: 'Georgia' }), byHand: cap(85, -16, { size: 7 }), elsewhere: cap(0, 200, { size: 8, font: 'Georgia' }), plain: cap(0, 220, {}) };
    });
    d.edit('style', () => applyStyle(d, to, 'restyle'));
    const run = (id: number) => d.captions.get(id)!.runs[0];
    expect(run(ids.above)).toMatchObject({ size: 9, font: 'Verdana' });
    expect(run(ids.below)).toMatchObject({ size: 9, font: 'Verdana' });
    expect(run(ids.byHand)).toEqual({ text: 'NaH', size: 7 });
    expect(run(ids.elsewhere)).toMatchObject({ size: 8, font: 'Georgia' });
    expect(run(ids.plain)).toEqual({ text: 'NaH' });
    d.undo();
    expect(run(ids.above)).toMatchObject({ size: 8, font: 'Georgia' });
  });
});
