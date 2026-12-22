// @vitest-environment jsdom
//
// The figure check's fixes on atom labels: their subscripts, and labels with a font of their own.
// (Plumbing test: the sizes and fonts are invented; no chemistry answers are checked here.)

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { recordPicture } from '../src/render/picture';
import { plainMeasure } from '../src/chem/reaction';
import { shapeBox } from '../src/objects';
import { journalById, preflight } from '../src/preflight';
import { enlargeText, useArial } from '../src/preflight-fix';

describe('figure checks', () => {
  const acs = journalById('acs')!;
  const check = (d: Doc) => { const pic = recordPicture(d, 0)!; return preflight(pic.items, pic.box, acs, 'single', 'drawn'); };
  const ctx = (d: Doc) => { const m = plainMeasure(d); return { captionBox: (id: number) => m.captionBox(d.captions.get(id)!), shapeBox: (id: number) => shapeBox(d.shapes.get(id)!) }; };
  const textIssue = (d: Doc) => check(d).issues.find((i) => i.rule === 'text-min')!;

  it.each([[1, 'the N on its atom'], [-1, 'the label written the other way (H2N)']])('Enlarge Small Text enlarges atom labels when only their subscripts are too small (%i: %s)', (side) => {
    const d = new Doc();
    // labels of 5 pt pass ACS's 4.5 pt; their subscripts (three quarters of it) don't
    d.style = { ...ACS_1996, labelSize: 5 };
    d.edit('make', () => { const n = d.addAtom(0, 0, 7), c = d.addAtom(-14.4 * side, 0); d.addBond(c.id, n.id); });
    const t = textIssue(d);
    expect(t.level).toBe('error');
    expect(t.sizes!.every((s) => s < 4)).toBe(true);
    expect(enlargeText(d, t, ctx(d))).toBe(true);
    expect(textIssue(d).level).toBe('ok');
    // just enough: the subscript is at the smallest size, not the label scaled as if it were too small
    expect(d.style.labelSize).toBeLessThan(6.5);
    d.undo();
    expect(d.style.labelSize).toBe(5);
  });

  it('Enlarge Small Text leaves the labels alone when the small text is not theirs', () => {
    const d = new Doc();
    d.edit('make', () => { d.addBond(d.addAtom(0, 0).id, d.addAtom(14.4, 0, 8).id); });
    expect(enlargeText(d, { rule: 'text-min', level: 'error', title: '', where: [{ x1: 60, y1: 60, x2: 70, y2: 64 }], sizes: [3], want: 4.5 }, ctx(d))).toBe(false);
  });

  it('Enlarge Small Text enlarges a repeat group’s label beside its bracket', () => {
    const d = new Doc();
    const id = d.edit('make', () => d.addShape({ kind: 'bracket', x1: 0, y1: 40, x2: 0, y2: 0, bracket: 'square', repeat: 'n', repeatLook: { size: 3 } }).id);
    const t = textIssue(d);
    expect(t.level).toBe('error');
    expect(enlargeText(d, t, ctx(d))).toBe(true);
    expect(d.shapes.get(id)!.repeatLook!.size).toBeGreaterThanOrEqual(4.5);
    expect(textIssue(d).level).toBe('ok');
  });

  it('Change Fonts to Arial changes atom labels with a font of their own', () => {
    const make = (labelFont: string) => {
      const d = new Doc();
      d.style = { ...ACS_1996, labelFont };
      const id = d.edit('make', () => { const o = d.addAtom(0, 0, 8); d.addBond(o.id, d.addAtom(14.4, 0).id); d.updateAtom(o.id, { font: 'Times New Roman' }); return o.id; });
      return { d, id };
    };
    const a = make('Arial');
    const f = check(a.d).issues.find((i) => i.rule === 'fonts')!;
    expect(f.fonts).toEqual(['Times New Roman']);
    expect(useArial(a.d, f.fonts!)).toBe(true);
    expect(a.d.atoms.get(a.id)!.font).toBeUndefined();
    expect(check(a.d).issues.find((i) => i.rule === 'fonts')!.level).toBe('ok');
    a.d.undo();
    expect(a.d.atoms.get(a.id)!.font).toBe('Times New Roman');
    // a drawing whose own label font isn't Arial: the label gets Arial of its own
    const b = make('Helvetica');
    expect(useArial(b.d, ['Times New Roman'])).toBe(true);
    expect(b.d.atoms.get(b.id)!.font).toBe('Arial');
    expect(b.d.style.labelFont).toBe('Helvetica');
  });
});
