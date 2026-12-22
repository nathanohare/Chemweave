// @vitest-environment jsdom
//
// Document mode, from the review of its layout: contents and index looks, figures in text boxes and
// floating in headers, change bars and reviewers' colors in cells, boxes and notes, line breaks in
// headers and in bordered paragraphs, and the caret in table cells.

import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocObject, type DocText, type Float } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { DocFile } from '../src/document/doc-file';
import { drawHfBodies, recordPages } from '../src/document/doc-paint';
import { REVIEW_COLOURS, revText } from '../src/document/revisions';
import { documentMeasure } from '../src/text/font-measure';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const measure = documentMeasure((s: string, size: number) => s.length * size * 0.5);
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const doc = (x: Partial<DocText>): DocText => ({ ...newDocument(), paras: [], ...x });
const picture = (w: number, h: number, more: object = {}): DocObject => ({ kind: 'picture', src: PNG, w, h, px: { w: 1, h: 1 }, ...more });
const box = (runs: TextRun[], more: object = {}): DocObject => ({ kind: 'textbox', runs, w: 150, float: { wrap: 'square', x: 0, y: 0 }, ...more } as DocObject);
const table = (cells: TextRun[][], more: object = {}): DocObject => ({ kind: 'table', table: { cols: [150, 150], rows: [cells.map((runs) => ({ runs }))], ...more } as unknown as TableData });
const by = (who: string, text: string): TextRun => ({ text, rev: revText({ kind: 'ins', author: who, date: '2026-10-14T21:00:00Z' }) });
const images = (t: DocText, lay: DocLayout, page = 0) => recordPages(t, lay, () => null)[page].items.filter((i) => i.kind === 'image');

describe('contents and index options', () => {
  const heads = { runs: [objectRun(1), { text: '\nIntroduction' }], paras: [{}, { style: 'Heading1' }] };
  const pieces = (lay: DocLayout) => lay.text.lines.filter((l) => l.block === 1).flatMap((l) => l.pieces.filter((g) => g.decor));

  it('show a changed TOC style at once', () => {
    const L = layouter();
    const t = doc({ ...heads, objects: { 1: { kind: 'toc', levels: 3 } } });
    const styled = (size: number): DocText => ({ ...t, styles: { ...t.styles, TOC1: { ...t.styles.Normal, id: 'TOC1', name: 'toc 1', size } } });
    expect(pieces(L.layout(styled(12)))[0].size).toBe(12);
    expect(pieces(L.layout(styled(20)))[0].size).toBe(20);
  });

  it('show the entries\' own look, or none, and their links, at once', () => {
    const L = layouter();
    const t = (o: object) => doc({ ...heads, objects: { 1: { kind: 'toc', levels: 3, ...o } } });
    expect(pieces(L.layout(t({ look: [{ size: 18 }] })))[0].size).toBe(18);
    const plain = pieces(L.layout(t({})));
    expect(plain[0].size).not.toBe(18);
    expect(plain[0].link).toBeTruthy();
    expect(pieces(L.layout(t({ noLinks: true }))).every((g) => !g.link)).toBe(true);
  });

  it('show an index\'s page numbers at the right at once', () => {
    const L = layouter();
    const t = (right: boolean) => doc({ runs: [{ text: 'Aldol reaction\n' }, objectRun(1)], paras: [{ xe: [{ main: 'Aldol reaction' }] }, {}], objects: { 1: { kind: 'index', ...(right ? { right } : {}) } as DocObject } });
    const end = (lay: DocLayout) => Math.max(...pieces(lay).map((g) => g.x + g.w));
    const narrow = end(L.layout(t(false)));
    expect(end(L.layout(t(true)))).toBeGreaterThan(narrow + 100);
  });
});

describe('an index entry in an endnote', () => {
  it('has the same page in Draft as in Print Layout', () => {
    const pages = (kinds: string[]) => {
      const f = new DocFile(doc({ runs: [{ text: 'Aldol' }, objectRun(1), { text: '\n' }, objectRun(2), { text: '\nlast' }], paras: [{}, {}, { pageBreak: true }],
        objects: { 1: { kind: 'note', end: true, runs: [{ text: 'See aldol' }], paras: [{ xe: [{ main: 'Aldol' }] }] }, 2: { kind: 'index' } } as unknown as DocText['objects'] }));
      let got = '';
      for (const kind of kinds) { f.view = { kind } as DocFile['view']; const lay = f.layout(); got = lay.text.lines.map((l) => l.pieces.map((p) => p.text).join('')).join('|'); }
      return /Aldol[^|]*?(\d+)/.exec(got.slice(got.indexOf('|')))?.[1];
    };
    expect(pages(['print'])).toBe('2');
    expect(pages(['draft'])).toBe('2');
    expect(pages(['print', 'draft'])).toBe('2');
  });
});

describe('structures and pictures in a text box', () => {
  const inBox = (w: number, h: number, more: object = {}, float: Float = { wrap: 'square', x: 0, y: 0 }) => doc({
    runs: [objectRun(1), { text: 'Body text' }], paras: [{}],
    objects: { 1: box([objectRun(2), { text: '\nFigure 1. Setup' }], { float, paras: [{}, {}], ...more }), 2: picture(w, h) },
  });

  it('take their room, above the caption, and are placed inside the box', () => {
    const t = inBox(100, 60);
    const lay = layouter().layout(t);
    const at = lay.objects.find((o) => o.id === 1)!, pic = lay.objects.find((o) => o.id === 2)!;
    expect(at.h).toBeGreaterThan(60 + 10);
    expect([pic.w, pic.h]).toEqual([100, 60]);
    expect(pic.x).toBeCloseTo(at.x + 7.2, 3);
    expect(pic.y).toBeGreaterThanOrEqual(at.y);
    expect(pic.y + pic.h).toBeLessThan(at.y + at.h - 10);
  });

  it('are made smaller to fit the box', () => {
    const pic = layouter().layout(inBox(400, 200)).objects.find((o) => o.id === 2)!;
    expect(pic.w).toBeCloseTo(150 - 2 * 7.2, 3);
    expect(pic.h).toBeCloseTo((150 - 2 * 7.2) / 2, 3);
  });

  it('are printed once each, where the box is', () => {
    for (const wrap of ['square', 'behind'] as const) {
      const t = inBox(100, 60, {}, { wrap, x: 40, y: 30 });
      const lay = layouter().layout(t);
      const pic = lay.objects.find((o) => o.id === 2)!;
      expect(images(t, lay)).toEqual([expect.objectContaining({ x: pic.x, y: pic.y, w: 100, h: 60 })]);
    }
  });

  it('are printed in a header\'s text box on every page', () => {
    const d = newDocument();
    const t = doc({
      runs: [{ text: 'One\nTwo' }], paras: [{}, { pageBreak: true }],
      hf: { ...d.hf, bodies: { header: { runs: [objectRun(1)] } } },
      objects: { 1: box([objectRun(2)]), 2: picture(100, 40) },
    });
    const lay = layouter().layout(t);
    expect(images(t, lay, 0)).toHaveLength(1);
    expect(images(t, lay, 1)).toHaveLength(1);
  });

  it('take their room and are printed in a footnote too', () => {
    const t = doc({ runs: [{ text: 'Text' }, objectRun(1)], paras: [{}], objects: { 1: { kind: 'note', runs: [{ text: 'See ' }, objectRun(2)] }, 2: picture(80, 40) } });
    const lay = layouter().layout(t);
    const n = lay.notes.get(1)!, pic = lay.objects.find((o) => o.id === 2)!;
    expect(n.h).toBeGreaterThan(40);
    expect(pic.y).toBeGreaterThanOrEqual(n.y - 0.01);
    expect(pic.y + pic.h).toBeLessThanOrEqual(n.y + n.h);
    expect(images(t, lay)).toEqual([expect.objectContaining({ x: pic.x, y: pic.y, w: 80, h: 40 })]);
  });

  const noteWith = (more: object, extra: Partial<DocText> = {}) => doc({ runs: [{ text: 'Text' }, objectRun(1)], paras: [{}], objects: { 1: { kind: 'note', runs: [objectRun(2)] }, 2: picture(2000, 1000, more) }, ...extra });
  const inNote = (t: DocText) => {
    const lay = layouter().layout(t), pic = lay.objects.find((o) => o.id === 2)!, pg = lay.pages[pic.page];
    return { lay, pic, left: pg.x + pg.setup.left, right: pg.x + pg.w - pg.setup.right };
  };

  it('fit a footnote\'s width beside its number, with their frame', () => {
    for (const more of [{}, { look: { frame: 6 } }]) {
      const { pic, right } = inNote(noteWith(more));
      const edge = pic.x + pic.w + (more.look?.frame ?? 0) / 2;
      expect(edge).toBeLessThanOrEqual(right + 0.01);
      expect(edge).toBeGreaterThan(right - 10);
    }
  });

  it('fit the page a footnote is on, or its column', () => {
    const d = newDocument();
    // a first section on wide paper, then the note's on narrow
    const { pic, right } = inNote(noteWith({}, { page: { ...d.page, w: 792, h: 612 }, runs: [{ text: 'Wide\nText' }, objectRun(1)], paras: [{}, { section: { kind: 'nextPage', page: { ...d.page, w: 400, h: 600 } } }] }));
    expect(pic.page).toBe(1);
    expect(pic.x + pic.w).toBeLessThanOrEqual(right + 0.01);
    expect(pic.x + pic.w).toBeGreaterThan(right - 10);
    const cols = inNote(noteWith({}, { page: { ...d.page, cols: 2 } }));
    expect(cols.lay.cols.n).toBe(2);
    expect(cols.pic.w).toBeLessThanOrEqual(cols.lay.textW);
    expect(cols.pic.w).toBeGreaterThan(cols.lay.textW - 10);
  });

  it('fit their footnote on a page with sections of two widths', () => {
    const d = newDocument(), page = d.page;
    for (let n = 30; n < 60; n++) {
      const lines = Array.from({ length: n }, (_, i) => `line ${i}`).join('\n');
      const paras = Array.from({ length: n + 1 }, () => ({}) as ParaStyle);
      paras[n] = { section: { kind: 'continuous', page: page } } as ParaStyle;
      const lay = layouter().layout(doc({ page: { ...page, left: 150, right: 150 }, runs: [{ text: 'Text' }, objectRun(1), { text: `\n${lines.split('\n').slice(1).join('\n')}\nWide` }, objectRun(3), { text: ' and more' }], paras,
        objects: { 1: { kind: 'note', runs: [objectRun(2)] }, 2: picture(2000, 1000), 3: { kind: 'note', runs: [objectRun(4)] }, 4: picture(2000, 300) } }));
      for (const [note, pic] of [[1, 2], [3, 4]]) {
        const at = lay.notes.get(note)!, p = lay.objects.find((o) => o.id === pic)!;
        expect([n, pic, p.x + p.w <= at.x + at.w + 0.01, p.h <= at.h]).toEqual([n, pic, true, true]);
      }
    }
  });

  it('fit a box or a cell with their frame', () => {
    const t = doc({ runs: [objectRun(1), { text: '\n' }, objectRun(3)], paras: [{}, {}], objects: { 1: box([objectRun(2)]), 2: picture(400, 200, { look: { frame: 6 } }), 3: table([[objectRun(4)], [{ text: 'b' }]]), 4: picture(400, 200, { look: { frame: 6 } }) } });
    const lay = layouter().layout(t);
    const at = lay.objects.find((o) => o.id === 1)!, pic = lay.objects.find((o) => o.id === 2)!, inCell = lay.objects.find((o) => o.id === 4)!;
    expect(pic.x + pic.w + 3).toBeLessThanOrEqual(at.x + at.w - 7.2 + 0.01);
    const tb = lay.tables.get(3)!;
    expect(inCell.x + inCell.w + 3).toBeLessThanOrEqual(tb.rows[0].x + tb.xs[1] - tb.pads[0][0].right + 0.01);
  });

  it('keep the text typed into the box laid out as the page draws it', () => {
    const f = new DocFile(inBox(100, 60));
    const ed = f.editBox(1)!;
    const lay = f.layout();
    const at = lay.objects.find((o) => o.id === 1)!;
    ed.setCaret(ed.text.length);
    // the caret is on the caption's line, below the picture
    expect(ed.caret().y1).toBeGreaterThan(at.y + 60);
  });

  it('are left out where the markup view hides the change they are in', () => {
    const t = inBox(100, 60);
    const o = t.objects[1] as Extract<DocObject, { kind: 'textbox' }>;
    o.runs = [{ ...o.runs[0], rev: revText({ kind: 'del', author: 'Reviewer', date: '2026-10-14T21:00:00Z' }) }, o.runs[1]];
    const L = layouter();
    L.review = { mode: 'none' };
    const lay = L.layout(t);
    expect(lay.objects.some((x) => x.id === 2)).toBe(false);
    expect(images(t, lay)).toHaveLength(0);
  });
});

describe('figures floating in a header or footer', () => {
  const withLogo = (float: Partial<Float>, kind: 'header' | 'footer' = 'header') => {
    const d = newDocument();
    return doc({
      runs: [{ text: 'Body' }], paras: [{}],
      hf: { ...d.hf, bodies: { [kind]: { runs: [objectRun(1), { text: 'Example Lab' }] } } },
      objects: { 1: picture(120, 50, { float: { wrap: 'square', x: 0, y: 0, ...float } }) },
    });
  };
  const logo = (t: DocText) => { const lay = layouter().layout(t); return { lay, o: lay.hfs[0].objects[0], pg: lay.pages[0] }; };

  it('go where they are lined up on the page', () => {
    const { o, pg } = logo(withLogo({ align: 'right', yFrom: 'page', y: 20 }));
    expect(o.x + o.w).toBeCloseTo(pg.x + pg.w - pg.setup.right, 3);
    expect(o.y).toBeCloseTo(pg.top + 20, 3);
  });

  it('go at their place from the page\'s edge, the margins or their paragraph', () => {
    const page = logo(withLogo({ xFrom: 'page', yFrom: 'page', x: 30, y: 15 }));
    expect([page.o.x - page.pg.x, page.o.y - page.pg.top]).toEqual([30, 15]);
    const para = logo(withLogo({ x: 10, y: 5 }));
    expect(para.o.x).toBeCloseTo(para.pg.x + para.pg.setup.left + 10, 3);
    expect(para.o.y).toBeCloseTo(para.pg.top + para.pg.setup.header + 5, 3);
    const foot = logo(withLogo({ x: 0, y: 500 }, 'footer'));
    // (never off the page)
    expect(foot.o.y + foot.o.h).toBeCloseTo(foot.pg.top + foot.pg.h, 3);
  });

  it('are drawn there in print, and not at all when hidden', () => {
    const t = withLogo({ align: 'right', yFrom: 'page', y: 20 });
    const { lay, pg } = logo(t);
    expect(images(t, lay)).toEqual([expect.objectContaining({ x: pg.x + pg.w - pg.setup.right - 120, y: pg.top + 20 })]);
    const h = withLogo({ hidden: true });
    expect(images(h, layouter().layout(h))).toHaveLength(0);
  });

  it('are drawn under the header\'s text when behind it', () => {
    const order = (wrap: Float['wrap']) => {
      const t = withLogo({ wrap });
      const drawn: string[] = [];
      const ctx = new Proxy({}, { get: (_t, k) => (k === 'fillText' ? () => drawn.push('text') : () => undefined), set: () => true }) as CanvasRenderingContext2D;
      drawHfBodies(ctx, t, layouter().layout(t), 0, () => drawn.push('picture'));
      return drawn.indexOf('picture') < drawn.indexOf('text');
    };
    expect(order('behind')).toBe(true);
    expect(order('front')).toBe(false);
  });
});

describe('bars by tracked changes', () => {
  const bars = (t: DocText, mode: 'simple' | 'none' = 'simple') => { const L = layouter(); L.review = { mode }; const lay = L.layout(t); return { lay, bars: lay.changeBars }; };

  it('are by a changed line in a table cell, with no change in the text', () => {
    const t = doc({ runs: [{ text: 'Text\n' }, objectRun(1)], paras: [{}, {}], objects: { 1: table([[{ text: 'plain' }], [by('Reviewer', 'new')]]) } });
    const got = bars(t);
    const row = got.lay.tables.get(1)!.rows[0];
    expect(got.bars).toHaveLength(1);
    expect(got.bars[0]).toMatchObject({ page: 0, simple: true });
    expect(got.bars[0].x).toBeLessThan(got.lay.pages[0].x + got.lay.pages[0].setup.left);
    expect(got.bars[0].y1).toBeGreaterThanOrEqual(row.y);
    expect(got.bars[0].y2).toBeLessThanOrEqual(row.y + got.lay.tables.get(1)!.hs[0] + 0.01);
    expect(bars(t, 'none').bars).toEqual([]);
  });

  it('are by a changed line in a table in a cell', () => {
    const t = doc({ runs: [objectRun(1)], paras: [{}], objects: { 1: table([[objectRun(2)], [{ text: 'b' }]]), 2: table([[by('Reviewer', 'new')], [{ text: 'c' }]]) } });
    expect(bars(t).bars).toHaveLength(1);
  });

  it('are by a changed line in a text box', () => {
    const t = doc({ runs: [objectRun(1), { text: 'Text' }], paras: [{}], objects: { 1: box([{ text: 'one\n' }, by('Reviewer', 'two')], { float: { wrap: 'square', x: 0, y: 60 } }) } });
    const got = bars(t);
    const at = got.lay.objects.find((o) => o.id === 1)!;
    expect(got.bars).toHaveLength(1);
    // (the second line's only)
    expect(got.bars[0].y1).toBeGreaterThan(at.y + 10);
    expect(got.bars[0].y2).toBeLessThanOrEqual(at.y + at.h);
  });

  it('are by a changed line in a footnote and in a header', () => {
    const d = newDocument();
    const t = doc({
      runs: [{ text: 'Text' }, objectRun(1)], paras: [{}],
      hf: { ...d.hf, bodies: { header: { runs: [by('Reviewer', 'Draft')] } } },
      objects: { 1: { kind: 'note', runs: [by('Reviewer', 'A note')] } },
    });
    const got = bars(t);
    const n = got.lay.notes.get(1)!;
    expect(got.bars).toHaveLength(2);
    expect(got.bars[0].y1).toBeLessThan(got.lay.pages[0].setup.top);
    expect(got.bars[1].y1).toBeCloseTo(n.y, 1);
  });

  it('are by the rows of a table put into a header', () => {
    const d = newDocument();
    const t = (tracked: boolean) => doc({
      runs: [by('Reviewer', 'Text')], paras: [{}],
      hf: { ...d.hf, bodies: { header: { runs: [tracked ? { ...objectRun(1), rev: by('Reviewer', '').rev } : objectRun(1)] } } },
      objects: { 1: table([[{ text: 'a' }], [{ text: 'b' }]]) },
    });
    expect(bars(t(false)).bars).toHaveLength(1);
    const got = bars(t(true)), h = got.lay.hfs[0].tables[0].tb;
    expect(got.bars).toHaveLength(2);
    expect(got.bars[0]).toMatchObject({ y1: h.rows[0].y, y2: h.rows[0].y + h.hs[0] });
  });

  it('join up where a changed line of the text is beside a changed box', () => {
    const t = doc({ runs: [objectRun(1), by('Reviewer', 'Text')], paras: [{}], objects: { 1: box([by('Reviewer', 'two')]) } });
    expect(bars(t).bars).toHaveLength(1);
  });
});

describe('reviewers\' colors', () => {
  const A = REVIEW_COLOURS[0], B = REVIEW_COLOURS[1];
  const colorsOf = (lay: { lines: { pieces: { text: string; color?: string }[] }[] }) => [...new Set(lay.lines.flatMap((l) => l.pieces.filter((g) => g.text.trim() && g.color).map((g) => g.color)))];

  it('are the same in the text, table cells, text boxes, notes and headers', () => {
    const d = newDocument();
    const t = doc({
      runs: [by('First', 'Text'), objectRun(1), objectRun(3), { text: '\n' }, objectRun(2)], paras: [{}, {}],
      hf: { ...d.hf, bodies: { header: { runs: [by('Second', 'Draft')] } } },
      objects: { 1: box([by('Second', 'box')]), 2: table([[by('Second', 'cell')], [by('First', 'cell')]]), 3: { kind: 'note', runs: [by('Second', 'note')] } },
    });
    const lay = layouter().layout(t);
    expect(colorsOf(lay.text)).toContain(A);
    expect(colorsOf(lay.boxes.get(1)!)).toEqual([B]);
    expect(colorsOf(lay.tables.get(2)!.cells[0][0]!)).toEqual([B]);
    expect(colorsOf(lay.tables.get(2)!.cells[0][1]!)).toEqual([A]);
    expect(colorsOf(lay.notes.get(3)!.lay)).toEqual([B]);
    expect(colorsOf(lay.hfs[0].whole)).toEqual([B]);
  });

  it('stay the same in a cell while it is typed into', () => {
    const f = new DocFile(doc({ runs: [by('First', 'Text\n'), objectRun(1)], paras: [{}, {}], objects: { 1: table([[by('Second', 'cell')], [{ text: 'b' }]]) } }));
    expect(colorsOf(f.editCell(1, 0, 0)!.layout())).toEqual([B]);
  });
});

describe('a line break (Shift+Enter) in a header', () => {
  const lines = (soft: boolean, kind: 'header' | 'footer' = 'header') => {
    const d = newDocument();
    const p: ParaStyle = { spaceAfter: 8, firstLine: 18 };
    const lay = layouter().layout(doc({ runs: [{ text: 'Body' }], paras: [{}], hf: { ...d.hf, bodies: { [kind]: { runs: [{ text: 'One\nTwo' }], paras: [p, { ...p, ...(soft ? { soft } : {}) }] } } } }));
    return lay.hfs[0].whole.lines;
  };

  it('adds no space between the two lines, nor a first-line indent', () => {
    const [a, b] = lines(false), [c, d] = lines(true);
    expect(b.y - a.y - (d.y - c.y)).toBeCloseTo(8, 3);
    expect(d.x).toBeCloseTo(c.x - 18, 3);
    // a footer with one starts as much lower
    expect(lines(true, 'footer')[0].y - lines(false, 'footer')[0].y).toBeCloseTo(8, 3);
  });
});

describe('the caret in a table cell', () => {
  it('is where the text is drawn under a thick border', () => {
    const line = { style: 'single' as const, w: 6, color: '#000000' };
    const o = table([[{ text: 'one' }], [{ text: 'two' }]]);
    if (o.kind === 'table') for (const c of o.table.rows[0]) c.borders = { top: line, bottom: line };
    const f = new DocFile(doc({ runs: [objectRun(1)], paras: [{}], objects: { 1: o } }));
    const ed = f.editCell(1, 0, 0)!;
    const tb = f.layout().tables.get(1)!;
    const cl = tb.cells[0][0]!;
    // (the row makes room for the line along its top)
    expect(tb.pads[0][0].top).toBeGreaterThanOrEqual(6);
    expect(ed.layout().lines[0].y).toBeCloseTo(tb.rows[0].y + tb.pads[0][0].top + tb.drop[0][0] - cl.box.y1 + cl.lines[0].y, 3);
  });
});

describe('the caret in a box when the page is laid out again', () => {
  const del = (text: string): TextRun => ({ text, rev: revText({ kind: 'del', author: 'Reviewer', date: '2026-10-14T21:00:00Z' }) });
  // a tall deleted line above the box and the table: No Markup takes it away and both move up
  const f0 = () => new DocFile(doc({
    runs: [del('Gone '.repeat(200)), { text: '\n' }, objectRun(1), { text: 'Text\n' }, objectRun(2)], paras: [{}, {}, {}],
    objects: { 1: box([{ text: 'box' }], { float: { wrap: 'topBottom', x: 0, y: 0 } }), 2: table([[{ text: 'cell' }], [{ text: 'b' }]]) },
  }));
  const drift = (f: DocFile) => {
    const b = f.box!, y = b.ed.caret().y1;
    const lay = f.layout();
    const top = b.cell ? lay.tables.get(b.id)!.rows[b.cell.r].y : lay.objects.find((o) => o.id === b.id)!.y;
    return y - top;
  };

  it('moves with it when Display for Review changes', () => {
    for (const open of [(f: DocFile) => f.editCell(2, 0, 0), (f: DocFile) => f.editBox(1)]) {
      const f = f0();
      open(f);
      const was = drift(f), y = f.box!.ed.caret().y1;
      f.review = { mode: 'none' };
      expect(drift(f)).toBeCloseTo(was, 3);
      expect(f.box!.ed.caret().y1).toBeLessThan(y - 20);
    }
  });

  it('moves with it when a command changes the document above it', () => {
    for (const open of [(f: DocFile) => f.editCell(2, 0, 0), (f: DocFile) => f.editBox(1)]) {
      const f = f0();
      open(f);
      const was = drift(f), y = f.box!.ed.caret().y1;
      f.ed.update({ ...f.t, paras: [{ ...f.t.paras[0], spaceBefore: 100 }, ...f.t.paras.slice(1)] } as DocText, 'Paragraph');
      expect(drift(f)).toBeCloseTo(was, 3);
      expect(f.box!.ed.caret().y1).toBeGreaterThan(y + 50);
    }
  });

  it('moves with it when fonts or figures arrive, and in another view', () => {
    const f = f0();
    f.editCell(2, 0, 0);
    const lay = f.box!.ed.layout();
    f.relayout();
    expect(f.box!.ed.layout()).not.toBe(lay);
    const was = drift(f);
    f.view = { ...f.view, kind: 'web', width: 900 } as never;
    expect(drift(f)).toBeCloseTo(was, 3);
  });
});

describe('a line break in a paragraph with borders', () => {
  const line = { style: 'single' as const, w: 1, color: '#000000' };
  const frames = (border: ParaStyle['border'], second: ParaStyle) => layouter().layout(doc({
    runs: [{ text: 'One\nTwo\nAfter' }], paras: [{ firstLine: 18, border }, { firstLine: 18, border, ...second }, {}],
  })).frames;
  const all = { top: line, bottom: line, left: line, right: line };

  it('stays in one box, first-line indent or not', () => {
    const got = frames(all, { soft: true });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ top: line, bottom: line });
  });

  it('has no line between its lines, nor room for one, as two paragraphs have', () => {
    const b = { ...all, between: line };
    const two = frames(b, {}), one = frames(b, { soft: true });
    expect(two[0].between?.ys).toHaveLength(1);
    expect(one).toHaveLength(1);
    expect(one[0].between).toBeUndefined();
    expect(one[0].y2 - one[0].y1).toBeLessThan(two[0].y2 - two[0].y1);
  });

  it('goes on in one box with the next paragraph when that has the same settings, and not when it hasn\'t', () => {
    const b = { ...all, between: line };
    const three = (next: ParaStyle) => layouter().layout(doc({
      runs: [{ text: 'One\nTwo\nThree' }], paras: [{ firstLine: 18, border: b }, { firstLine: 18, border: b, soft: true }, { border: b, ...next }],
    })).frames;
    const same = three({ firstLine: 18 });
    expect(same).toHaveLength(1);
    // (the one line between the two paragraphs)
    expect(same[0].between?.ys).toHaveLength(1);
    expect(three({})).toHaveLength(2);
  });
});
