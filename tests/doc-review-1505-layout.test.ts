// @vitest-environment jsdom
//
// Laying documents out on pages: widow and orphan control, column breaks, footnotes in columns,
// sections that start low on a page, and page numbers and placed figures in the views without pages.
import { describe, it, expect, vi } from 'vitest';
import { newDocument, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { DocFile, pageTotals, paragraphPages } from '../src/document/doc-file';
import { newOutline, screenText, type ScreenView } from '../src/document/doc-views';
import type { ParaStyle, TextRun } from '../src/model';

// (every letter as wide as any other, so where lines break doesn't hang on a font)
const measure = (t: string, size: number) => t.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const words = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');

/** A paragraph: its text (`#5` in it stands for object 5) and its settings. */
type P = [string, Partial<ParaStyle>?];
const many = (n: number, text = 'line', extra: Partial<ParaStyle> = {}): P[] => Array.from({ length: n }, () => [text, extra]);

/** A document 240 points wide between its margins, 300 high, with no space between paragraphs. */
function docOf(ps: P[], objects: Record<number, DocObject> = {}, page: Partial<DocText['page']> = {}): DocText {
  const d = newDocument();
  const s = d.styles.Normal;
  const runs: TextRun[] = [];
  ps.forEach(([text, extra], i) => {
    const look = runStyleOf(extra?.style ? d.styles[extra.style] : s);
    for (const part of text.split(/(#\d+)/)) {
      if (/^#\d+$/.test(part)) runs.push({ ...look, text: OBJECT_CHAR, obj: Number(part.slice(1)) });
      else if (part) runs.push({ ...look, text: part });
    }
    if (i < ps.length - 1) runs.push({ ...look, text: '\n' });
  });
  const paras = ps.map(([, extra]) => ({ ...paraFromStyle(extra?.style ? d.styles[extra.style] : s, {}), spaceBefore: 0, spaceAfter: 0, line: 1, ...extra }));
  return { ...d, runs, paras, objects, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50, ...page } };
}

const note = (text: string): DocObject => ({ kind: 'note', runs: [{ text }] }) as DocObject;
const TWO = { cols: 2, colGap: 20 };
const continuous = (t: DocText, page: Partial<DocText['page']>): Partial<ParaStyle> => ({ section: { kind: 'continuous', page: { ...t.page, ...page } } });

/** The page each of a paragraph's lines is on. */
function pagesOf(lay: DocLayout, para: number): number[] {
  return lay.text.lines.flatMap((l, i) => (l.para === para ? [lay.pages.findIndex((p) => i >= p.first && i < p.end)] : []));
}
/** How many one-line paragraphs fill a page. */
const LINES = (() => { const lay = layouter().layout(docOf(many(100))); return lay.pages[0].end; })();
/** The column (from 0) a paragraph's first line is in. */
const colOf = (lay: DocLayout, para: number) => { const l = lay.text.lines.find((x) => x.para === para)!; return l.x > 170 ? 1 : 0; };

/** Everything on the pages (the text's lines and the footnotes) is inside the margins, and nothing is over anything else. */
function expectClear(lay: DocLayout): void {
  for (const pg of lay.pages) {
    const boxes = [
      ...lay.text.lines.slice(pg.first, pg.end).map((l) => ({ what: `line of ${l.para}`, x1: l.x, x2: l.x + Math.max(1, l.width), y1: l.y - (l.above ?? l.ascent), y2: l.y + (l.below ?? l.descent) })),
      ...[...lay.notes.values()].filter((n) => n.page === pg.index).map((n) => ({ what: `note ${n.id}`, x1: n.x, x2: n.x + n.w, y1: n.y, y2: n.y + n.h })),
      ...lay.noteRules.filter((r) => r.page === pg.index).map((r) => ({ what: 'rule', x1: r.x, x2: r.x + r.w, y1: r.y - 0.25, y2: r.y + 0.25 })),
    ];
    const top = pg.top + pg.setup.top, foot = pg.top + pg.h - pg.setup.bottom;
    const bad: string[] = [];
    boxes.forEach((a, i) => {
      if (a.y1 < top - 0.05 || a.y2 > foot + 0.05) bad.push(`${a.what} is outside the margins of page ${pg.index}`);
      for (const b of boxes.slice(i + 1)) if (a.x1 < b.x2 - 0.05 && b.x1 < a.x2 - 0.05 && a.y1 < b.y2 - 0.05 && b.y1 < a.y2 - 0.05) bad.push(`${a.what} is over ${b.what} on page ${pg.index}`);
    });
    expect(bad).toEqual([]);
  }
}

describe('a paragraph of three lines', () => {
  const three = words(22);

  it('goes to the next page whole when only two of its lines fit', () => {
    const lay = layouter().layout(docOf([...many(LINES - 2), [three]]));
    expect(pagesOf(lay, LINES - 2)).toEqual([1, 1, 1]);
    // (and stays where all three fit)
    expect(pagesOf(layouter().layout(docOf([...many(LINES - 3), [three]])), LINES - 3)).toEqual([0, 0, 0]);
  });

  it('takes the heading above it along', () => {
    const lay = layouter().layout(docOf([...many(LINES - 3), ['Heading', { keepNext: true }], [three]]));
    expect(pagesOf(lay, LINES - 3)).toEqual([1]);
    expect(pagesOf(lay, LINES - 2)).toEqual([1, 1, 1]);
  });

  it('goes whole when a footnote on its last line takes the room', () => {
    const lay = layouter().layout(docOf([...many(LINES - 3), [`${three}#1`]], { 1: note('A note.') }));
    expect(pagesOf(lay, LINES - 3)).toEqual([1, 1, 1]);
    expect(lay.notes.get(1)!.page).toBe(1);
    expect(lay.paraTops[LINES - 3].page).toBe(1);
  });

  it('is still split when it is taller than a page', () => {
    const lay = layouter().layout(docOf([['line'], [three, { linePt: 140, lineRule: 'exact' }], ['end']]));
    expect(lay.pages.length).toBeLessThan(5);
    expect(pagesOf(lay, 1)).toHaveLength(3);
  });
});

describe('Widow/Orphan control turned off', () => {
  it('leaves the first line alone at the foot of a page', () => {
    const at = (noWidow: boolean) => pagesOf(layouter().layout(docOf([...many(LINES - 1), [words(24), noWidow ? { noWidow } : {}]])), LINES - 1);
    expect(at(true)).toEqual([0, 1, 1]);
    expect(at(false)).toEqual([1, 1, 1]);
  });

  it('leaves the last line alone at the top of a page', () => {
    const at = (noWidow: boolean) => pagesOf(layouter().layout(docOf([...many(LINES - 3), [words(30), noWidow ? { noWidow } : {}]])), LINES - 3);
    expect(at(true)).toEqual([0, 0, 0, 1]);
    expect(at(false)).toEqual([0, 0, 1, 1]);
  });

  it('keeps a heading with only the first line of the paragraph after it', () => {
    const lay = layouter().layout(docOf([...many(LINES - 2), ['Heading', { keepNext: true }], [words(24), { noWidow: true }]]));
    expect(pagesOf(lay, LINES - 2)).toEqual([0]);
    expect(pagesOf(lay, LINES - 1)).toEqual([0, 1, 1]);
  });
});

describe('a column break before a Continuous break', () => {
  it('keeps the text after it in the next column', () => {
    const t = docOf([...many(3), ['after', { colBreak: true }], ...many(9), ['below']], {}, TWO);
    t.paras[13] = { ...t.paras[13], ...continuous(t, { cols: 1 }) };
    const lay = layouter().layout(t);
    expect(t.paras.slice(0, 13).map((_p, p) => colOf(lay, p))).toEqual([0, 0, 0, ...Array.from({ length: 10 }, () => 1)]);
    // (the next section below the longer column)
    const y = (p: number) => lay.text.lines.find((l) => l.para === p)!.y;
    expect(y(13)).toBeGreaterThan(y(12));
    expectClear(lay);
  });

  it('still shares out the columns of a section without one', () => {
    const t = docOf([...many(10), ['below']], {}, TWO);
    t.paras[10] = { ...t.paras[10], ...continuous(t, { cols: 1 }) };
    const lay = layouter().layout(t);
    expect(t.paras.slice(0, 10).map((_p, p) => colOf(lay, p))).toEqual([0, 0, 0, 0, 0, 1, 1, 1, 1, 1]);
  });

  it('keeps a section that starts with one in the second column', () => {
    const t = docOf([['above'], ['a', { colBreak: true }], ...many(4), ['below']]);
    t.paras[1] = { ...t.paras[1], ...continuous(t, TWO) };
    t.paras[6] = { ...t.paras[6], ...continuous(t, { cols: 1 }) };
    const lay = layouter().layout(t);
    expect([1, 2, 3, 4, 5].map((p) => colOf(lay, p))).toEqual([1, 1, 1, 1, 1]);
    expect(colOf(lay, 6)).toBe(0);
    expectClear(lay);
    // (with three columns, its text is shared out over the second and third)
    const three = { ...t, paras: t.paras.map((p, i) => (i === 1 ? { ...p, ...continuous(t, { cols: 3, colGap: 15 }) } : p)) };
    const xs = [1, 2, 3, 4, 5].map((p) => layouter().layout(three).text.lines.find((l) => l.para === p)!.x);
    expect(xs.map((x) => Math.round(x))).toEqual([135, 135, 135, 220, 220]);
  });

  it('leaves two breaks in two columns where they are', () => {
    const t = docOf([['a'], ['b', { colBreak: true }], ['c', { colBreak: true }], ['below']], {}, TWO);
    t.paras[3] = { ...t.paras[3], ...continuous(t, { cols: 1 }) };
    const lay = layouter().layout(t);
    expect([0, 1, 2, 3].map((p) => pagesOf(lay, p)[0])).toEqual([0, 0, 1, 1]);
  });
});

describe('footnotes in columns', () => {
  it('go at the foot of their own column, clear of the other', () => {
    const ps = many(LINES * 2 + 5);
    ps[LINES + 3] = ['noted#1'];
    const lay = layouter().layout(docOf(ps, { 1: note(words(12)) }, TWO));
    const n = lay.notes.get(1)!;
    expect(n.page).toBe(0);
    expect(n.x).toBeGreaterThan(170);
    expect(n.w).toBeCloseTo(110, 6);
    // (the first column is as full as without a note)
    expect(colOf(lay, LINES - 1)).toBe(0);
    expectClear(lay);
  });

  it('several on a page, in both columns, are over nothing', () => {
    const ps = many(150);
    const objects: Record<number, DocObject> = {};
    for (let i = 1; i <= 14; i++) { ps[i * 9] = [`noted#${i}`]; objects[i] = note(words(3 + 5 * (i % 4))); }
    const lay = layouter().layout(docOf(ps, objects, TWO));
    expect(lay.notes.size).toBe(14);
    expectClear(lay);
    for (const n of lay.notes.values()) expect(n.page).toBe(pagesOf(lay, n.id * 9)[0]);
  });

  it('one taller than the room left takes its line to the next column', () => {
    const ps = many(LINES + 10);
    ps[LINES - 4] = ['noted#1'];
    const lay = layouter().layout(docOf(ps, { 1: note(words(40)) }, TWO));
    expect(colOf(lay, LINES - 5)).toBe(0);
    expect(colOf(lay, LINES - 4)).toBe(1);
    expect(lay.notes.get(1)!.x).toBeGreaterThan(170);
    expectClear(lay);
  });

  it('one taller than a column goes under both columns, on the page its line starts', () => {
    const ps = many(LINES * 3);
    ps[5] = ['noted#1'];
    const lay = layouter().layout(docOf(ps, { 1: note(words(130)) }, TWO));
    const n = lay.notes.get(1)!;
    expect(n.w).toBeCloseTo(240, 6);
    expect(n.page).toBe(1);
    expect(pagesOf(lay, 5)).toEqual([1]);
    expect(lay.paraTops[5].page).toBe(1);
    expectClear(lay);
  });

  it('one nearly as tall as the page stays on the page of its line', () => {
    // (lengths from one that fits under the line to one that doesn't)
    for (let k = 190; k <= 260; k += 5) {
      const ps = many(LINES * 2);
      ps[5] = ['noted#1'];
      const lay = layouter().layout(docOf(ps, { 1: note(words(k)) }, TWO));
      expect([k, lay.notes.get(1)!.page, pagesOf(lay, 5)]).toEqual([k, 1, [1]]);
      expect(pagesOf(lay, LINES * 2 - 1)).toEqual([2]);
    }
  });

  it('are over nothing round Continuous breaks', () => {
    // sections of one and two columns in turn, with notes in all of them, at many lengths
    for (let k = 4; k < 60; k++) {
      const ps: P[] = [];
      const objects: Record<number, DocObject> = {};
      const starts: number[] = [];
      for (let s = 0; s < 5; s++) {
        starts.push(ps.length);
        for (let i = 0; i < 5 + ((k * (s + 3)) % 23); i++) {
          const id = ps.length;
          if ((id * 7 + k) % 11 === 0 && id) { ps.push([`noted#${id}`]); objects[id] = note(words(2 + ((id * k) % 40))); } else ps.push([(id + k) % 6 ? 'line' : words(9)]);
        }
      }
      const t = docOf(ps, objects);
      starts.forEach((p, s) => { if (s) t.paras[p] = { ...t.paras[p], ...continuous(t, s % 2 ? TWO : { cols: 1 }) }; });
      const lay = layouter().layout(t);
      expect(lay.notes.size).toBe(Object.keys(objects).length);
      expectClear(lay);
      for (const n of lay.notes.values()) expect(n.page).toBe(pagesOf(lay, n.id)[0]);
    }
  });

  it('go with their lines when a Continuous break evens the columns up', () => {
    const ps: P[] = [...many(10), ['below']];
    ps[7] = ['noted#1'];
    const t = docOf(ps, { 1: note('A note.') }, TWO);
    t.paras[10] = { ...t.paras[10], ...continuous(t, { cols: 1 }) };
    const lay = layouter().layout(t);
    expect(colOf(lay, 7)).toBe(1);
    expect(lay.notes.get(1)!.x).toBeGreaterThan(170);
    expectClear(lay);
  });
});

describe('a section of two columns that starts near the foot of a page', () => {
  it('goes to the next page when not even one line fits', () => {
    const t = docOf([...many(LINES), ...many(6)]);
    t.paras[LINES] = { ...t.paras[LINES], ...continuous(t, TWO) };
    const lay = layouter().layout(t);
    expect(pagesOf(lay, LINES - 1)).toEqual([0]);
    expect(pagesOf(lay, LINES)).toEqual([1]);
    expect(colOf(lay, LINES)).toBe(0);
    expectClear(lay);
  });

  it('puts a line in each column when one fits', () => {
    const t = docOf([...many(LINES - 1), ...many(6)]);
    t.paras[LINES - 1] = { ...t.paras[LINES - 1], ...continuous(t, TWO) };
    const lay = layouter().layout(t);
    expect([0, 1, 2].map((i) => [pagesOf(lay, LINES - 1 + i)[0], colOf(lay, LINES - 1 + i)])).toEqual([[0, 0], [0, 1], [1, 0]]);
    expectClear(lay);
  });
});

describe('the work footnotes take', () => {
  it('lays each note out once for a layout, however many lines are on its page', () => {
    const ps = many(LINES - 6);
    for (let i = 1; i <= 3; i++) ps[i] = [`noted#${i}`];
    const l = layouter();
    const spy = vi.spyOn(l, 'noteText');
    l.layout(docOf(ps, { 1: note('One.'), 2: note('Two.'), 3: note('Three.') }));
    expect(spy.mock.calls.length).toBe(3);
  });
});

const VIEWS: [string, ScreenView][] = [
  ['Draft', { kind: 'draft' }], ['Web Layout', { kind: 'web', width: 500 }], ['Outline', { kind: 'outline', width: 500, outline: newOutline() }],
];

describe('page numbers in the views without pages', () => {
  const doc = () => docOf([
    ['#1'], ['Introduction', { style: 'Heading1' }], ['of #2'], ['Results', { style: 'Heading1', pageBreak: true }], ['on #3'],
    ['Methods', { style: 'Heading1', pageBreak: true }],
  ], { 1: { kind: 'toc', levels: 3 } as DocObject, 2: { kind: 'field', code: 'numpages' } as DocObject, 3: { kind: 'field', code: 'page' } as DocObject });
  const contents = (lay: DocLayout) => lay.text.lines.filter((l) => l.block === 1).map((l) => l.pieces.map((g) => g.shown ?? g.text).join('').trim().slice(-1));

  it.each(VIEWS)('are the printed pages\' in %s', (_name, view) => {
    const f = new DocFile(doc());
    const print = f.layout();
    expect(contents(print)).toEqual(['1', '2', '3']);
    f.view = view;
    const lay = f.layout();
    expect(lay.pages).toHaveLength(1);
    expect(contents(lay)).toEqual(['1', '2', '3']);
    expect([lay.fields.get(2), lay.fields.get(3)]).toEqual(['3', '2']);
  });

  const unbroken = (f: DocFile) => f.ed.update({ ...f.t, paras: f.t.paras.map((p, i) => (i === 5 ? { ...p, pageBreak: undefined } : p)) } as DocText, null, 0, 0);
  const draft = () => { const f = new DocFile(doc()); f.view = { kind: 'draft' }; f.layout(); return f; };

  it('follow a change to the text once brought up to date, and Print Layout has its own again', () => {
    const f = draft();
    expect(f.numbersOld).toBe(false);
    unbroken(f);
    expect(contents(f.layout())).toEqual(['1', '2', '3']);
    expect(f.numbersOld).toBe(true);
    f.freshNumbers();
    expect(contents(f.layout())).toEqual(['1', '2', '2']);
    expect(f.numbersOld).toBe(false);
    f.view = { kind: 'print' };
    expect(contents(f.layout())).toEqual(['1', '2', '2']);
  });

  it('don\'t lay the pages out again for a letter typed', () => {
    const f = draft();
    const spy = vi.spyOn(DocLayouter.prototype, 'layout');
    f.ed.setCaret(f.ed.text.length);
    for (const ch of 'typed') { f.ed.replaceSelection([{ text: ch }], undefined, 'type'); f.layout(); }
    const views = spy.mock.calls.map(([, only]) => !!only?.notesAtEnd);
    spy.mockRestore();
    expect(views).toEqual([true, true, true, true, true]);
  });

  it('are of the text as it is for saving and printing, and on the screen after that', () => {
    const f = draft();
    unbroken(f);
    f.layout();
    expect(contents(f.printLayout())).toEqual(['1', '2', '2']);
    expect(paragraphPages.get(f.t)).toEqual(['1', '1', '1', '2', '2', '2']);
    expect(pageTotals.get(f.t)).toBe(2);
    expect(contents(f.layout())).toEqual(['1', '2', '2']);
    expect(f.numbersOld).toBe(false);
  });

  it('stay with their headings when paragraphs are put in or taken out', () => {
    const f = draft();
    f.ed.setCaret(f.ed.text.indexOf('of '));
    f.ed.replaceSelection([{ text: 'one\ntwo\n' }]);
    expect(contents(f.layout())).toEqual(['1', '2', '3']);
    f.freshNumbers();
    f.ed.select(f.ed.text.indexOf('one'), f.ed.text.indexOf('of '));
    f.ed.replaceSelection([]);
    expect(contents(f.layout())).toEqual(['1', '2', '3']);
    // (and Undo back to text laid out before)
    f.view = { kind: 'print' };
    f.layout();
    f.view = { kind: 'draft' };
    f.ed.undo();
    f.freshNumbers();
    expect(contents(f.layout())).toEqual(['1', '2', '3']);
  });
});

describe('figures placed on the page, in the views without pages', () => {
  const pic = (float: object): DocObject => ({ kind: 'picture', src: 'data:image/png;base64,', w: 60, h: 40, float: { wrap: 'square', x: 0, ...float } }) as unknown as DocObject;
  const at = (t: DocText, view: ScreenView, id: number) => {
    const lay = layouter().layout(screenText(t, view), { notesAtEnd: true });
    return lay.objects.find((o) => o.id === id)!.y - lay.paraTops[20].y;
  };

  it.each(VIEWS)('go by their own paragraph in %s', (_name, view) => {
    for (const float of [{ y: 0, yFrom: 'margin' }, { y: 90, yFrom: 'page' }]) {
      const t = docOf([...many(20), ['#1here'], ...many(5)], { 1: pic(float) });
      expect(at(t, view, 1)).toBeCloseTo(0, 6);
      // (the document itself is not changed)
      expect((t.objects[1] as { float: object }).float).toMatchObject(float);
    }
  });

  it('two of one paragraph keep their places from each other', () => {
    const t = docOf([...many(20), ['#1#2here'], ...many(5)], { 1: pic({ y: 100, yFrom: 'margin' }), 2: pic({ y: 210, yFrom: 'page' }) });
    expect(at(t, { kind: 'draft' }, 1)).toBeCloseTo(0, 6);
    expect(at(t, { kind: 'draft' }, 2)).toBeCloseTo(60, 6);
  });
});
