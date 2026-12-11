// Presentation and Design low-severity fixes (coordination batch 931), the parts that need no page:
// timeline dates in the years 0 to 99, a pasted shape's effects resized with it, the Delete
// Reference note counting slides, and the Font launcher's tooltip on the Presentation ribbon.
// No chemistry values: the drawings are plain shapes and two atoms.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { placeOnAxis } from '../src/design/timescale';
import { fitPasted } from '../src/io/fit-drawing';
import { deckHolder, docHolder } from '../src/ui/ref-holders';
import { fontGroupHtml } from '../src/ui/font-group';
import type { DocFile } from '../src/document/doc-file';

describe('Timeline dates in the years 0 to 99', () => {
  it('puts 0099-01-01 in the year 99, not 1999', () => {
    // Days from 0001-01-01 to 1970-01-01 in the proleptic Gregorian calendar: 719,162 (the ordinal
    // of 1970-01-01 is 719,163 with 0001-01-01 as 1). 0001-01-01 to 0099-01-01 is 98 years of 365
    // days plus the 24 leap days of the years 4, 8, ... 96: 35,794. So 0099-01-01 is day
    // 35,794 - 719,162 = -683,368 counted from 1970-01-01.
    const { spans } = placeOnAxis(['0099-01-01']);
    expect(spans[0]?.from).toBe(-683368);
  });
});

describe('Paste resized to fit, shape effects', () => {
  it('grows a shape\'s glow, soft edge, shadow blur, pattern, reflection, bevel and a frame\'s room with the drawing', () => {
    const src = new Doc();
    let id = 0;
    src.edit('draw', () => {
      const a = src.addAtom(0, 0);
      const b = src.addAtom(10, 0);
      src.addBond(a.id, b.id, 1);
      id = src.addShape({
        kind: 'geo', geo: 'rect', x1: 0, y1: 20, x2: 40, y2: 60, filled: true,
        glow: { color: '#ff0000', size: 4, transparency: 0.5 }, softEdge: 3, shadow: true, shadowBlur: 5,
        pattern: 'dots', patternSize: 6, reflection: { size: 0.5, opacity: 0.5, dist: 2, blur: 1 }, bevel: { kind: 'circle', w: 6, h: 3 },
        frame: { atoms: [], captions: [], arrows: [], shapes: [], padX: 7, padY: 8, fit: false },
      } as never).id;
    });
    // bonds 10 pt long made 20 pt long: everything measured in points doubles
    fitPasted(src, src.style, 20);
    const s = src.shapes.get(id)!;
    expect(s.x2 - s.x1).toBeCloseTo(80);
    expect(s.glow?.size).toBeCloseTo(8);
    expect(s.softEdge).toBeCloseTo(6);
    expect(s.shadowBlur).toBeCloseTo(10);
    expect(s.patternSize).toBeCloseTo(12);
    expect(s.reflection?.dist).toBeCloseTo(4);
    expect(s.reflection?.blur).toBeCloseTo(2);
    expect(s.bevel?.w).toBeCloseTo(12);
    expect(s.frame?.padX).toBeCloseTo(14);
    expect(s.frame?.padY).toBeCloseTo(16);
  });

  it('grows a table\'s columns and text with it', () => {
    const src = new Doc();
    let id = 0;
    src.edit('draw', () => {
      const a = src.addAtom(0, 0);
      const b = src.addAtom(10, 0);
      src.addBond(a.id, b.id, 1);
      id = src.addShape({
        kind: 'table', x1: 0, y1: 20, x2: 100, y2: 40,
        table: { cols: [50, 50], rows: [[{ runs: [{ text: 'A', size: 9 }], fig: { w: 30, h: 12 }, pad: { left: 2 } }, { runs: [{ text: 'B' }] }]], head: 0, lines: 'grid', size: 10 },
      } as never).id;
    });
    fitPasted(src, src.style, 20);
    const t = src.shapes.get(id)!.table!;
    expect(t.cols).toEqual([100, 100]);
    expect(t.size).toBeCloseTo(20);
    expect(t.rows[0][0].runs[0].size).toBeCloseTo(18);
    expect(t.rows[0][1].runs[0].size).toBeUndefined();
    expect(t.rows[0][0].fig).toEqual({ w: 60, h: 24 });
    expect(t.rows[0][0].pad).toEqual({ left: 4 });
  });

  it('leaves a table\'s text size to the drawing\'s when it comes out the same', () => {
    const src = new Doc();
    let id = 0;
    src.edit('draw', () => {
      const a = src.addAtom(0, 0);
      const b = src.addAtom(10, 0);
      src.addBond(a.id, b.id, 1);
      id = src.addShape({ kind: 'table', x1: 0, y1: 20, x2: 100, y2: 40, table: { cols: [50], rows: [[{ runs: [{ text: 'A' }] }]], head: 0, lines: 'grid' } } as never).id;
    });
    // (bonds twice as long, into a style whose text is twice the size: the table's text is the target's own size)
    fitPasted(src, { ...src.style, captionSize: src.style.captionSize * 2 }, 20);
    expect(src.shapes.get(id)!.table!.size).toBeUndefined();
  });
});

describe('Delete Reference, the note', () => {
  it('counts the slides that show the references, not the uses, and says "their" for several', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.addSlide('title-content');
    // two references on the one slide, a third on another
    d.slides[0].refs = ['r1', 'r2'];
    d.slides[1].refs = ['r3'];
    const h = deckHolder('k', 'Talk', d, false, () => undefined);
    expect(h.deleteNote(['r1', 'r2'])).toBe('their lines come off the slide that shows them.');
    expect(h.deleteNote(['r1'])).toBe('its lines come off the slide that shows it.');
    expect(h.deleteNote(['r1', 'r3'])).toBe('their lines come off the 2 slides that show them.');
  });

  it('in a document, "it" for one reference however often it is cited', () => {
    // a document citing one reference twice: two citation objects in its text
    const t = {
      runs: [{ text: '￼', obj: 0 }, { text: '￼', obj: 1 }],
      objects: [{ kind: 'cite', refs: ['r1'] }, { kind: 'cite', refs: ['r1'] }],
      references: [{ id: 'r1' }],
    };
    const h = docHolder('k', 'Paper', { t } as unknown as DocFile, () => undefined);
    expect(h.uses().get('r1')).toBe(2);
    expect(h.deleteNote(['r1'])).toBe('2 citations of it show [?] or are omitted, and the bibliography omits it.');
  });

  it('in a document, counts a citation of two of them once', () => {
    const t = {
      runs: [{ text: '￼', obj: 0 }],
      objects: [{ kind: 'cite', refs: ['r1', 'r2'] }],
      references: [{ id: 'r1' }, { id: 'r2' }],
    };
    const h = docHolder('k', 'Paper', { t } as unknown as DocFile, () => undefined);
    expect(h.deleteNote(['r1', 'r2'])).toBe('a citation of them shows [?] or is omitted, and the bibliography omits them.');
  });
});

describe('Presentation Font launcher tooltip', () => {
  it('names what the Font settings hold, as Documents does, without "Sentence case." in the list', () => {
    const html = fontGroupHtml('slides');
    const tip = /data-tx="font-box"[^>]*title="([^"]*)"|title="([^"]*)"[^>]*data-tx="font-box"/.exec(html)!;
    const text = tip[1] ?? tip[2];
    expect(text).toContain('kerning');
    expect(text).toContain('text effects');
    expect(text).not.toContain('Sentence case.');
  });
});
