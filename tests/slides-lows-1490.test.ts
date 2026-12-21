// @vitest-environment jsdom
//
// Batch #1490 (coordinators): Check Accessibility on slides, plain file names as links, typing
// after a citation in Outline View, the Format Painter, the figure check's fixes, Clear
// Formatting, and picking and reversing things on slides.
import { describe, it, expect, afterEach } from 'vitest';
import { Doc, type Shape, type TableData, type TextRun } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { checkDrawing } from '../src/accessibility';
import * as deckModule from '../src/deck/deck';
import { applyTemplate, SLIDE_TEMPLATES } from '../src/deck/templates';
import { applyOutline, outlineLooks } from '../src/deck/outline';
import * as links from '../src/links';
import { clearFormatting, retextRuns, typingStyle } from '../src/richtext';
import { paintObjects, pickObjectLook, type PickedThings } from '../src/format-painter';
import { enlargeText, useArial } from '../src/preflight-fix';
import type { PreflightIssue } from '../src/preflight';
import { gluePoint } from '../src/objects';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };

let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; last = null; });

function setup(doc = new Doc()) {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  last = ed;
  ed.setTool('select');
  return { doc, ed };
}

const contrast = (doc: Doc, opts = {}) => checkDrawing(doc, opts).filter((i) => i.rule === 'contrast');
const picked = (p: Partial<PickedThings>): PickedThings => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [], ...p });

// ---------------------------------------------------------------- Check Accessibility

describe('Check Accessibility ▸ a slide template drawn behind the text', () => {
  type Page = ReturnType<InstanceType<typeof deckModule.Deck>['page']>;
  const pageFills = (p: Page) => (deckModule as unknown as { pageFills(p: Page): Shape[] }).pageFills(p);
  const titled = (id: string, color?: string) => {
    const deck = deckModule.Deck.blank(new Doc());
    deck.setMaster(applyTemplate(deck.master, SLIDE_TEMPLATES.find((t) => t.id === id)!));
    const d = deck.docOf(0), title = [...d.captions.values()].find((c) => c.ph === 'title')!;
    d.edit('type', () => d.updateCaption(title.id, { runs: [{ text: 'Results', ...(color ? { color } : {}) }] }));
    return { deck, d };
  };

  it('a white title on the theme\'s dark band is not reported, and dark text on it is', () => {
    for (const id of ['steel-band', 'teal', 'tangerine']) {
      const { deck, d } = titled(id);
      expect(contrast(d, { behind: pageFills(deck.page(0)) }), id).toEqual([]);
    }
    const dark = titled('steel-band', '#222222');
    expect(contrast(dark.d, { behind: pageFills(dark.deck.page(0)) })).toHaveLength(1);
  });

  it('a band behind the title counts only where the slide shows it', () => {
    const { deck, d } = titled('steel-band');
    // (Hide Background Graphics: the white title is on the white slide)
    expect(contrast(d, { behind: pageFills({ ...deck.page(0), hideGraphics: true }) })).toHaveLength(1);
    // (a shape of the slide's own is over the band)
    d.edit('white', () => d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: deck.size.w, y2: deck.size.h, filled: true, fillColor: '#ffffff', z: -1 } as never));
    expect(contrast(d, { behind: pageFills(deck.page(0)) })).toHaveLength(1);
  });

  it('what is drawn on the master and in a PowerPoint template\'s artwork counts too', () => {
    const { deck, d } = titled('steel-band');
    const drawn = new Doc();
    drawn.edit('box', () => drawn.addShape({ kind: 'rect', x1: 0, y1: 0, x2: deck.size.w, y2: deck.size.h, filled: true, fillColor: '#000000' }));
    const plain = { ...deck.master, decor: undefined };
    const page = (master: object) => ({ ...deck.page(0), master: { ...plain, ...master } }) as Page;
    expect(contrast(d, { behind: pageFills(page({})) })).toHaveLength(1);
    expect(contrast(d, { behind: pageFills(page({ items: drawn.contents() })) })).toEqual([]);
    const art = { master: { contents: drawn.contents(), xml: ['<p:sp/>'], rels: [] }, size: deck.size };
    expect(contrast(d, { behind: pageFills(page({ art })) })).toEqual([]);
  });
});

describe('Check Accessibility ▸ text with no size of its own', () => {
  // (white on #e8630a is about 3.3 to 1 by WCAG 2.2's formula: enough for large text, 18 pt and up, and not for smaller)
  const shape = (size?: number) => ({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, fillColor: '#e8630a', text: { runs: [{ text: 'white', color: '#ffffff', ...(size ? { size } : {}) }] } }) as never;
  it('a shape\'s is judged at the size it is drawn, the master\'s body text', () => {
    const d = new Doc();
    d.textStyles = { body: { size: 24 } };
    d.edit('shape', () => d.addShape(shape()));
    expect(contrast(d)).toEqual([]);
    d.edit('small', () => d.addShape(shape(12)));
    expect(contrast(d)).toHaveLength(1);
    // (master text of 14 pt is not large)
    d.textStyles = { body: { size: 14 } };
    expect(contrast(d)).toHaveLength(2);
  });
  it('a caption\'s is judged at the drawing style\'s caption size', () => {
    const d = new Doc();
    d.background = '#e8630a';
    d.edit('caption', () => { d.setStyle({ ...d.style, captionSize: 20 }); d.addCaption({ x: 10, y: 50, runs: [{ text: 'white', color: '#ffffff' }] }); });
    expect(contrast(d)).toEqual([]);
    d.edit('style', () => d.setStyle({ ...d.style, captionSize: 10 }));
    expect(contrast(d)).toHaveLength(1);
  });
});

describe('Check Accessibility ▸ tables on slides and drawings', () => {
  const table = (patch: Partial<TableData>, cells: TextRun[][][] = [[[{ text: 'Entry' }], [{ text: 'Yield' }]], [[{ text: '1' }], [{ text: '90%' }]]]): TableData =>
    ({ cols: [60, 60], rows: cells.map((r) => r.map((runs) => ({ runs }))), head: 1, lines: 'acs', ...patch });
  const withTable = (t: TableData, more: Partial<Shape> = {}) => {
    const d = new Doc();
    d.background = '#ffffff';
    d.edit('table', () => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 120, y2: 40, table: t, ...more } as never));
    return d;
  };
  it('one with no header row is listed', () => {
    const got = checkDrawing(withTable(table({ head: 0 })), { slide: 2 }).filter((i) => i.rule === 'table-header');
    expect(got).toHaveLength(1);
    expect(got[0].where).toBe('Table 1 on slide 3');
    expect(checkDrawing(withTable(table({}))).filter((i) => i.rule === 'table-header')).toEqual([]);
    // (one row has nothing under it to head, and a hidden table is not read)
    expect(checkDrawing(withTable(table({ head: 0 }, [[[{ text: 'a' }], [{ text: 'b' }]]])))).toEqual([]);
    expect(checkDrawing(withTable(table({ head: 0 }), { hidden: true }))).toEqual([]);
  });
  it('text hard to read on its cell\'s color is listed once for the table', () => {
    const t = table({});
    t.rows[1] = t.rows[1].map((c) => ({ ...c, fill: '#222222' }));
    const got = contrast(withTable(t));
    expect(got).toHaveLength(1);
    expect(got[0].detail).toContain('#000000 on #222222');
    // (a table style's white header text is on the style's own dark fill)
    expect(contrast(withTable(table({ style: 'pp-medium2-1' })))).toEqual([]);
  });
});

// ---------------------------------------------------------------- links

describe('A link typed as a plain file name', () => {
  it('stays a file, by its ending', () => {
    for (const f of ['handout.pdf', 'Budget.xlsx', 'Talk.v2.PPTX', 'data.zip', 'clip.mov', 'spectrum.jdx', 'scheme.cdxml']) expect(links.normalizeLink(f), f).toBe(f);
    // (endings that are countries' domains, or .xyz, and anything with a folder after the site, are web sites)
    for (const s of ['example.org', 'example.pl', 'example.md', 'example.xyz', 'sub.example.co.uk', 'example.org/handout.pdf', 'example.pdf.org']) expect(links.normalizeLink(s), s).toBe(`https://${s}`);
    expect(links.normalizeLink('www.example.zip')).toBe('https://www.example.zip');
    expect(links.normalizeLink('./notes.md')).toBe('./notes.md');
    // (picked as a web page in the link window, it is one)
    expect(links.normalizeLink('handout.pdf', 'web')).toBe('https://handout.pdf');
    // and it is saved to PowerPoint as a file beside the presentation
    expect(links.officeTarget(links.normalizeLink('handout.pdf')!)).toBe('handout.pdf');
  });
  it('is left alone in Action Settings when it was not changed', () => {
    const retyped = (links as unknown as { retypedLink(typed: string, was: string): string | null }).retypedLink;
    expect(retyped('results.custom', 'results.custom')).toBe('results.custom');
    expect(retyped('example.org', 'results.custom')).toBe('https://example.org');
    expect(retyped('example.org', '')).toBe('https://example.org');
    expect(retyped('', 'results.custom')).toBeNull();
  });
  it('in a HYPERLINK formula, an address with no https:// or www. is a file beside the workbook, as in Excel', () => {
    const at = (a: string) => links.linkOfFormula(`=HYPERLINK("${a}","Open")`);
    expect(at('Budget.xlsx')).toBe('Budget.xlsx');
    expect(at('notes.md')).toBe('notes.md');
    expect(at('www.example.org')).toBe('https://www.example.org');
    expect(at('https://example.org/a.pdf')).toBe('https://example.org/a.pdf');
    expect(at('#Sheet2!A1')).toBe('#Sheet2!A1');
    expect(at('jdoe@example.org')).toBe('mailto:jdoe@example.org');
    expect(at('10.1000/182')).toBe('https://doi.org/10.1000/182');
  });
});

// ---------------------------------------------------------------- text

describe('Outline View ▸ text typed after a citation', () => {
  const cited: TextRun[] = [{ text: 'Yield' }, { text: '1', cite: 'r1', sup: true }];
  it('is ordinary text, not more of the citation', () => {
    expect(retextRuns(cited, 'Yield1 is high')).toEqual([...cited, { text: ' is high' }]);
    // (nor of a citation before or in the middle of the text)
    expect(retextRuns([cited[1], { text: ' first' }], '1, 2 first')).toEqual([cited[1], { text: ', 2 first' }]);
    expect(retextRuns([cited[1]], 'See 1')).toEqual([{ text: 'See ' }, cited[1]]);
  });
  it('is not raised with the number either', () => {
    const doc = new Doc();
    doc.edit('body', () => doc.addCaption({ x: 0, y: 0, ph: 'title', runs: cited } as never));
    // (the outline's box gives the typed characters the look of the one before them)
    const looks = outlineLooks(doc).title!;
    const typed = [...looks, ...Array.from({ length: 8 }, () => ({ sup: true }))];
    doc.edit('outline', () => applyOutline(doc, 'Yield1 is high', null, { title: typed }));
    const runs = () => [...doc.captions.values()][0].runs;
    expect(runs()).toEqual([...cited, { text: ' is high' }]);
    doc.edit('outline', () => applyOutline(doc, 'Yield1 is higher', null, { title: [...typed, { sup: true }, { sup: true }] }));
    expect(runs()).toEqual([...cited, { text: ' is higher' }]);
  });
  it('is not part of a link, a tracked change or a slide field that ends there', () => {
    expect(retextRuns([{ text: 'here', link: 'https://example.org', color: '#0563c1', underline: true }], 'here now')[1]).toEqual({ text: ' now' });
    expect(retextRuns([{ text: 'here', link: 'https://example.org' }], 'heXre')).toEqual([{ text: 'heXre', link: 'https://example.org' }]);
    expect(retextRuns([{ text: '3', field: 'slidenum' }], '3 of 9')).toEqual([{ text: '3', field: 'slidenum' }, { text: ' of 9' }]);
    expect(retextRuns([{ text: 'a', rev: 'ins|Robin|2026-01-01T00:00:00Z' }], 'ab')[1]).toEqual({ text: 'b' });
    expect(typingStyle([{ text: '3', field: 'slidenum', bold: true }], 1, 1, {})).toEqual({ bold: true });
  });
});

describe('Clear Formatting ▸ text effects', () => {
  it('takes off the outline, no fill, shadow, double strikethrough and the rest, and keeps what the text is', () => {
    const all: TextRun = {
      text: 'ab', bold: true, outline: '#ff0000', outlineW: 2, noFill: true, transparency: 0.5, shadow: true, noKern: true, kernAt: 12,
      underline: true, ukind: 'double', ucolor: '#00ff00', strike: true, dstrike: true, raise: 3, wfx: '{}', wrx: '{}', pfx: '{}',
      link: 'https://example.org', cite: 'r1', lang: 'de-DE',
    };
    expect(clearFormatting([all], 0, 2)).toEqual([{ text: 'ab', link: 'https://example.org', cite: 'r1', lang: 'de-DE' }]);
  });
});

describe('Format Painter ▸ a text box\'s paragraphs', () => {
  const paint = (from: object | undefined, to: object | undefined) => {
    const doc = new Doc();
    let a = 0, b = 0;
    doc.edit('text', () => {
      a = doc.addCaption({ x: 0, y: 0, runs: [{ text: 'from' }], ...(from ? { paras: [from] } : {}) } as never).id;
      b = doc.addCaption({ x: 0, y: 50, runs: [{ text: 'one\ntwo' }], ...(to ? { paras: [to, to] } : {}) } as never).id;
    });
    const look = pickObjectLook(doc, picked({ captions: [a] }))!;
    doc.edit('paint', () => paintObjects(doc, picked({ captions: [b] }), look));
    return doc.captions.get(b)!.paras;
  };
  it('a plain text box takes off the bullets and spacing of the one painted', () => {
    expect(paint(undefined, { list: 'bullet', level: 1, spaceBefore: 6 })).toEqual([{}, {}]);
    // (plain on plain leaves no trace)
    expect(paint(undefined, undefined)).toBeUndefined();
  });
  it('a list\'s own numbering is painted, and taken off by a list without one', () => {
    expect(paint({ list: 'number', numType: 'alphaUcParenR' }, undefined)![1]).toEqual({ list: 'number', numType: 'alphaUcParenR' });
    expect(paint({ list: 'number' }, { list: 'number', numType: 'alphaUcParenR' })![0]).toEqual({ list: 'number' });
    expect(paint({ keepLines: true, noWidow: true, noHyphen: true }, undefined)![0]).toEqual({ keepLines: true, noWidow: true, noHyphen: true });
  });
});

// ---------------------------------------------------------------- the figure check's fixes

describe('Check Figure for Journal ▸ fixes on a slide\'s placeholders', () => {
  const slide = () => {
    const doc = new Doc();
    doc.textStyles = { title: { size: 40, font: 'Georgia' }, body: { size: 24, font: 'Georgia' } };
    let title = 0, own = 0, shape = 0;
    doc.edit('slide', () => {
      title = doc.addCaption({ x: 0, y: 0, ph: 'title', runs: [{ text: 'Results' }] } as never).id;
      own = doc.addCaption({ x: 0, y: 100, ph: 'body', runs: [{ text: 'a', font: 'Arial' }] } as never).id;
      shape = doc.addShape({ kind: 'rect', x1: 0, y1: 200, x2: 100, y2: 260, text: { runs: [{ text: 'in' }] } } as never).id;
    });
    return { doc, title, own, shape };
  };
  it('Use Arial changes text in the master\'s font', () => {
    const { doc, title, own } = slide();
    expect(useArial(doc, ['Georgia'])).toBe(true);
    expect(doc.captions.get(title)!.runs).toEqual([{ text: 'Results', font: 'Arial' }]);
    expect(doc.captions.get(own)!.runs).toEqual([{ text: 'a', font: 'Arial' }]);
    expect(useArial(doc, ['Georgia'])).toBe(false);
  });
  it('Enlarge Text starts from the size the text is drawn at', () => {
    const { doc, title, shape } = slide();
    const box = { x1: 0, y1: 0, x2: 100, y2: 20 }, low = { x1: 0, y1: 200, x2: 100, y2: 260 }, off = { x1: 900, y1: 900, x2: 901, y2: 901 };
    const issue = { rule: 'text-min', level: 'error', title: '', where: [box, low], sizes: [4, 4], want: 5 } as unknown as PreflightIssue;
    expect(enlargeText(doc, issue, { captionBox: (id) => (id === title ? box : off), shapeBox: () => low })).toBe(true);
    // (a quarter bigger)
    expect(doc.captions.get(title)!.runs[0].size).toBe(50);
    expect(doc.shapes.get(shape)!.text!.runs[0].size).toBe(30);
  });
});

// ---------------------------------------------------------------- picking and reversing

describe('Slides ▸ the text of a locked or hidden figure', () => {
  const figure = (patch: { hidden?: boolean; locked?: boolean }) => {
    const { doc, ed } = setup();
    (ed as unknown as { textFirst: boolean }).textFirst = true;
    let label = 0;
    doc.edit('figure', () => {
      label = doc.addCaption({ x: 50, y: 50, runs: [{ text: 'TS', size: 20, link: 'https://example.org' }] }).id;
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 200, energy: {}, ...patch, frame: { atoms: [], captions: [label], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    const f = ed.textBoxFrame(label)!;
    const edge = { x: f.x1, y: (f.y1 + f.y2) / 2 }, middle = { x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2 };
    ed.sel.captions = new Set([label]);
    return { label, border: (ed as unknown as { textBorderAt(p: object): number | null }).textBorderAt(edge), boxes: ed.textBoxes(), link: ed.captionLinkAt(middle) };
  };
  it('is not picked by its border, and shows no handles or link', () => {
    const free = figure({});
    expect(free).toMatchObject({ border: free.label, boxes: [free.label], link: 'https://example.org' });
    expect(figure({ locked: true })).toMatchObject({ border: null, boxes: [], link: null });
    expect(figure({ hidden: true })).toMatchObject({ border: null, boxes: [], link: null });
  });
});

describe('Slides ▸ an equation in a text box\'s blank room, with things put in order', () => {
  it('is picked there, in front of or behind the text', () => {
    const { doc, ed } = setup();
    let cap = 0, eq = 0;
    doc.edit('Slide', () => {
      // ("y = ", en spaces for the equation, "+c": at 200 pt the spaces run from x 90 to 250 here)
      cap = doc.addCaption({ x: 50, y: 80, runs: [{ text: 'y = ' + '\u2002'.repeat(16) + '+c', size: 200 }], justify: 'left', wrap: 600, stack: 2 } as never).id;
      eq = doc.addShape({ kind: 'geo', geo: 'rect', x1: 92, y1: 0, x2: 248, y2: 100, filled: true, color: '#000000', stack: 1 } as never).id;
    });
    expect(ed.hitTest({ x: 170, y: 50 })).toEqual({ kind: 'shape', id: eq });
    // (the words still pick the text)
    expect(ed.hitTest({ x: 65, y: 50 })).toEqual({ kind: 'caption', id: cap });
    // (a shape reaching out of the box is not set in its line)
    doc.edit('Taller', () => doc.updateShape(eq, { y1: -300 }));
    expect(ed.hitTest({ x: 170, y: 50 })).toEqual({ kind: 'caption', id: cap });
  });
});

describe('Reverse Arrow ▸ an arrow stuck to shapes', () => {
  it('keeps each end on its shape when the shapes move, and Undo puts it back', () => {
    const { doc, ed } = setup();
    const box = (x: number) => ({ kind: 'geo', geo: 'rect', x1: x, y1: 0, x2: x + 50, y2: 50 }) as never;
    const { a, b, id } = doc.edit('Draw', () => {
      const a = doc.addShape(box(0)), b = doc.addShape(box(200));
      const from = { shape: a.id, port: 0 }, to = { shape: b.id, port: 0 };
      const r = doc.addArrow({ tail: gluePoint(a, 0), head: gluePoint(b, 0), sweep: 1, from, to, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 });
      return { a: a.id, b: b.id, id: r.id };
    });
    const before = { ...doc.arrows.get(id)! };
    ed.sel.arrows = new Set([id]);
    expect(ed.reverseArrows()).toBe(1);
    doc.edit('Move', () => doc.updateShape(a, { y1: 100, y2: 150 }));
    const r = doc.arrows.get(id)!;
    expect(r.head).toEqual(gluePoint(doc.shapes.get(a)!, 0));
    expect(r.tail).toEqual(gluePoint(doc.shapes.get(b)!, 0));
    doc.undo(); doc.undo();
    expect(doc.arrows.get(id)).toMatchObject({ tail: before.tail, head: before.head, from: before.from, to: before.to });
    // (one with a single end stuck)
    doc.edit('Loose', () => doc.updateArrow(id, { to: undefined }));
    ed.reverseArrows();
    expect(doc.arrows.get(id)!.to).toEqual({ shape: a, port: 0 });
    expect(doc.arrows.get(id)!.from).toBeUndefined();
  });
});

describe('The slide show\'s audience window in a browser', () => {
  it('leaves F11 to the browser, which fills the screen', async () => {
    document.body.innerHTML = '<div id="wait"></div>';
    await import('../src/audience');
    const press = (key: string) => { const e = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(press('F11')).toBe(false);
    expect(press('ArrowRight')).toBe(true);
  });
});
