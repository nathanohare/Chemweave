// Presentation and Design low-severity fixes (batch 841), the ones that need no page: Shape
// Styles and a dotted outline, template pictures with a dative bond, a zoomed canvas slide's own
// widths, a two-line title edited in Outline View, a swimlane outline indented throughout, and
// the wording of some tips and names. Values are the tests' own settings; the one chemistry
// value is textbook (ammonia, NH3, keeps its three hydrogens when it gives its lone pair to
// boron trifluoride in H3N→BF3, and as an ammine ligand on a metal: Inorganic Chemistry, 5th ed.,
// Pearson, ch. 13 and the chapters on coordination complexes).

import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { stylePatch } from '../src/ui/shape-styles';
import { favoriteSummary } from '../src/ui/format-favorites';
import { paintObjects, pickObjectLook } from '../src/format-painter';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';
import { keyframeDoc } from '../src/deck/canvas-export';
import { Deck } from '../src/deck/deck';
import { applyOutline, slideOutline } from '../src/deck/outline';
import { POINTS } from '../src/editor/arrange';
import { newDiagram, putDiagram, textFromShapes } from '../src/design/diagrams';
import { MOVES, PATHS } from '../src/deck/animation';
import { DESIGN_TEMPLATES } from '../src/design/templates';

/** The text of an SVG's labels, in order. */
const texts = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe('Shape Styles ▸ a dotted outline', () => {
  it('a preset takes a dotted outline back to a solid one, as it does a dashed one', () => {
    for (const look of ['outline', 'fill', 'light', 'subtle', 'moderate', 'intense'] as const) {
      const shape: Partial<Shape> = { kind: 'rect', dashed: true, dotted: true };
      const { textColor: _t, ...patch } = stylePatch(look, '#2f6fb0');
      Object.assign(shape, patch);
      expect([look, !!shape.dashed, !!shape.dotted]).toEqual([look, false, false]);
    }
  });

  it('the Format Painter and a Format Favorite keep a dotted outline, and say so', () => {
    const d = new Doc();
    const [from, to] = d.edit('b', () => [
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 30, dotted: true, lineWidth: 1 }),
      d.addShape({ kind: 'rect', x1: 100, y1: 0, x2: 150, y2: 30, lineWidth: 1 }),
    ]);
    const none = { atoms: [], bonds: [], captions: [], arrows: [] };
    const look = pickObjectLook(d, { ...none, shapes: [from.id] })!;
    expect(favoriteSummary(look)).toContain('dotted line');
    d.edit('paint', () => paintObjects(d, { ...none, shapes: [to.id] }, look));
    expect(d.shapes.get(to.id)!.dotted).toBe(true);
  });
});

describe('Template pictures ▸ dative and hydrogen bonds', () => {
  // H3N→BF3: the nitrogen keeps its three hydrogens (Inorganic Chemistry, 5th ed., Pearson, ch. 13)
  const t: Template = {
    id: 'own-adduct', name: 'Adduct', group: 'own', attach: 0,
    atoms: [[0, 0, 'N'], [1, 0, 'B'], [1.5, -0.87, 'F'], [1.5, 0.87, 'F'], [2, 0, 'F']],
    bonds: [[0, 1, 1, 'dative'], [1, 2, 1], [1, 3, 1], [1, 4, 1]],
  } as Template;

  it('shows NH3 on the donor, not NH2, and draws the bond as an arrow', () => {
    const svg = templateIcon(t, 56);
    // the labels, in order: H3N (its 3 a subscript), B and the three F
    expect(texts(svg)).toEqual(['H', '3', 'N', 'B', 'F', 'F', 'F']);
    expect(svg).toMatch(/<text [^>]*font-size="6\.2"[^>]*>3<\/text>/);
    // the arrowhead: the only filled polygon in a picture with no wedges
    expect(svg).toMatch(/<polygon [^>]*fill="currentColor"/);
  });

  it('an ammine on a metal keeps its three hydrogens, as Doc.valenceSum counts it', () => {
    // H3N→Fe: the dative bond takes none of the nitrogen's hydrogens (same book, coordination complexes)
    const m = { id: 'own-ammine', name: 'Ammine', group: 'own', attach: 0, atoms: [[0, 0, 'N'], [1, 0, 'Fe']], bonds: [[0, 1, 1, 'dative']] } as Template;
    expect(texts(templateIcon(m, 56))).toEqual(['H', '3', 'N', 'Fe']);
    const d = new Doc();
    const n = d.edit('b', () => { const a = d.addAtom(0, 0, 7), fe = d.addAtom(14.4, 0, 26); d.addBond(a.id, fe.id, 1, 'dative'); return a; });
    expect(d.valenceSum(n.id)).toBe(0);
  });

  it('a dative bond of no length draws no NaN', () => {
    const z = { id: 'own-zero', name: 'Zero', group: 'own', attach: 0, atoms: [[0, 0, 'C'], [0, 0, 'C'], [1, 0, 'C']], bonds: [[0, 1, 1, 'dative'], [1, 2, 1]] } as Template;
    const svg = templateIcon(z, 56);
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });

  it('a hydrogen bond is drawn as round dots, as on the canvas, and an ionic bond as dashes', () => {
    const at: Template['atoms'] = [[0, 0, 'O'], [1, 0, 'O']];
    const h = templateIcon({ id: 'own-h', name: 'H bond', group: 'own', attach: 0, atoms: at, bonds: [[0, 1, 1, 'hydrogen']] } as Template, 56);
    expect(h).toMatch(/<circle [^>]*fill="currentColor"/);
    expect(h).not.toContain('stroke-dasharray');
    const ionic = templateIcon({ id: 'own-i', name: 'Ionic', group: 'own', attach: 0, atoms: at, bonds: [[0, 1, 1, 'ionic']] } as Template, 56);
    expect(ionic).toContain('stroke-dasharray');
    expect(ionic).not.toContain('<circle');
  });
});

describe('Canvas slides ▸ a zoomed keyframe exported as a slide', () => {
  it('scales a structure\'s own label gap, bond widths and 3-D place with the window', () => {
    const d = new Doc();
    d.edit('b', () => {
      const a = d.addAtom(100, 100, 7, { marginWidth: 2, xyz: [100, 100, 3], depth: -3 });
      const b = d.addAtom(114.4, 100, 6);
      d.addBond(a.id, b.id, 1, 'solid', { boldWidth: 3, hashSpacing: 2.5 });
    });
    const size = { w: 960, h: 540 };
    // a window half the slide's width: everything twice as big
    const out = keyframeDoc(d, { x1: 0, y1: 0, x2: 480, y2: 270 }, size);
    const a = [...out.atoms.values()].find((x) => x.z === 7)!;
    const b = [...out.bonds.values()][0];
    expect(a.marginWidth).toBeCloseTo(4);
    // its 3-D place stays where the atom is, its depth scaled with it
    expect(a.xyz).toEqual([a.x, a.y, 6]);
    expect(a.depth).toBeCloseTo(-6);
    expect(b.boldWidth).toBeCloseTo(6);
    expect(b.hashSpacing).toBeCloseTo(5);
  });
});

describe('Outline View ▸ a title on two lines', () => {
  it('an edit after the break keeps the break and the look of the second line', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('title-content');
    const doc = d.docOf(0);
    const title = [...doc.captions.values()].find((c) => c.ph === 'title')!;
    doc.edit('fill', () => doc.updateCaption(title.id, { runs: [{ text: 'Results\n' }, { text: 'Second line', color: '#c00000', bold: true }] }));
    const shown = slideOutline(doc).title!;
    expect(shown).toBe('Results Second line');
    doc.edit('Outline', () => applyOutline(doc, shown + 's', slideOutline(doc).body));
    expect(doc.captions.get(title.id)!.runs).toEqual([{ text: 'Results\n' }, { text: 'Second lines', color: '#c00000', bold: true }]);
  });
});

describe('Design ▸ a swimlane outline indented throughout', () => {
  it('a step retyped in its shape keeps its lane', () => {
    const doc = new Doc();
    const frame = doc.edit('d', () => putDiagram(doc, POINTS, newDiagram('swimlane', '\tChemist: Mix\n\tAnalyst: Run'), { x: 0, y: 0 }));
    const step = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    doc.edit('type', () => doc.updateShape(step.id, { text: { runs: [{ ...step.text!.runs[0], text: 'Run again' }] } }));
    expect(textFromShapes(doc, doc.shapes.get(frame)!)).toBe('\tChemist: Mix\n\tAnalyst: Run again');
  });
});

describe('Animations ▸ the Custom Path tip', () => {
  it('describes the path, not where to click (S28)', () => {
    const tip = PATHS.find((p) => p.id === 'custom')!.tip;
    expect(tip).not.toMatch(/click/i);
    expect(tip).toContain('custom path');
  });
});

describe('Animations ▸ the keyframe move tips', () => {
  it('have no colon of their own, as the list puts one after the name', () => {
    for (const m of MOVES) expect(`${m.name}: ${m.tip}`.split(':').length).toBe(2);
  });
});

describe('Design ▸ the Five milestones template', () => {
  it('names its line Timeline, one word, as the app writes it', () => {
    const t = DESIGN_TEMPLATES.find((x) => x.id === 'timeline')!;
    const names = t.boxes.map((b) => (b as { name?: string }).name).filter(Boolean);
    expect(names).toContain('Timeline');
    expect(names).not.toContain('Time line');
  });
});
