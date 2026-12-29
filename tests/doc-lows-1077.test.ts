// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 1077): what is worked out without the document window
// (each describe block names what was wrong). The window's own are in doc-lows-1077-ui.test.ts.

import { describe, expect, it, vi } from 'vitest';
import { checkDocument, checkDrawing, checkWorkbook, type Issue } from '../src/accessibility';
import { AccessibilityPane } from '../src/ui/accessibility-pane';
import { copyImage, readWebClipboard } from '../src/io/clipboard';
import { DocLayouter, keptGroups } from '../src/document/doc-layout';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText, type HeaderFooter } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { numberZone, plainHf } from '../src/document/hf-bodies';
import * as rt from '../src/richtext';
import { Doc, type ParaStyle, type TableData, type TextRun } from '../src/model';
import { itemsToEmf } from '../src/render/emf';
import { Workbook } from '../src/sheet/workbook';
import { chargeDigitEdits, chargeNote } from '../src/text/charge-digits';
import { DocPanel, type DocPanelHost } from '../src/ui/doc-panel';
import { applyPictureFormat, pictureFormatPatch } from '../src/ui/picture-dialog';

const contrast = (list: Issue[]) => list.filter((i) => i.rule === 'contrast');
const PALE = '#ffff00';
const docOf = (runs: TextRun[], more: Partial<DocText> = {}): DocText => {
  const d = newDocument();
  const n = rt.plainText(runs).split('\n').length;
  return { ...d, runs, paras: Array.from({ length: n }, () => paraFromStyle(d.styles.Normal, {})), ...more };
};

describe('Check Accessibility past 50 hard-to-read texts', () => {
  const doc = (n: number) => docOf([{ text: Array.from({ length: n }, (_, i) => `Line ${i}`).join('\n'), color: PALE }]);
  it('says how many more there are, in a document, a workbook and a drawing', () => {
    const more = (l: Issue[]) => [contrast(l).length, contrast(l).reduce((n, i) => n + (i.more ?? 0), 0)];
    expect(more(checkDocument(doc(50)))).toEqual([50, 0]);
    expect(more(checkDocument(doc(63)))).toEqual([50, 13]);
    const wb = new Workbook(['Data']);
    wb.build(() => { for (let r = 0; r < 52; r++) wb.sheets[0].setInput(r, 0, 'pale'); wb.sheets[0].patchStyle({ r1: 0, c1: 0, r2: 51, c2: 0 }, { color: PALE }); });
    expect(more(checkWorkbook(wb))).toEqual([50, 2]);
    const d = new Doc();
    d.edit('text', () => { for (let i = 0; i < 51; i++) d.addCaption({ x: 10, y: 20 * i, runs: [{ text: 'pale', color: PALE }], justify: 'left' }); });
    expect(more(checkDrawing(d))).toEqual([50, 1]);
  });
  it('shows them in the pane as a note, counted in its totals but not as an item to go to', () => {
    document.body.replaceChildren();
    const pane = new AccessibilityPane({ check: () => contrast(checkDocument(doc(63))), goTo: () => {}, fixAlt: async () => false, where: () => 'one', say: () => {} });
    pane.show();
    const el = document.querySelector<HTMLElement>('.a11y-pane')!;
    expect(el.querySelectorAll('.a11y-item')).toHaveLength(50);
    expect(el.textContent).toContain('and 13 more');
    expect(el.querySelector('.a11y-summary')!.textContent).toBe('63 warnings');
  });
});

describe('Check Accessibility outside a document\'s own text', () => {
  const table: TableData = { cols: [100, 100], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'pale cell', color: PALE }] }, { runs: [{ text: 'on navy' }], fill: '#000080' }], [{ runs: [{ text: 'white on navy', color: '#ffffff' }], fill: '#000080' }, { runs: [{ text: 'fine' }] }]] };
  it('finds hard-to-read text in table cells (on their own shading), text boxes and notes', () => {
    const objects: Record<number, DocObject> = {
      1: { kind: 'table', table },
      2: { kind: 'textbox', runs: [{ text: 'pale box', color: PALE }], w: 100, float: { wrap: 'square', x: 0, y: 0 } },
      3: { kind: 'textbox', runs: [{ text: 'yellow on black', color: PALE }], w: 100, fill: '#000000', float: { wrap: 'square', x: 0, y: 0 } },
      4: { kind: 'note', runs: [{ text: 'pale note', color: PALE }] },
    };
    const got = contrast(checkDocument(docOf([{ text: 'Body' }, objectRun(4, {}), objectRun(2, {}), objectRun(3, {}), { text: '\n' }, objectRun(1, {})], { objects })));
    expect(got.map((i) => i.where).sort()).toEqual(['Text "on navy" in a table', 'Text "pale box" in a text box', 'Text "pale cell" in a table', 'Text "pale note" in a footnote']);
    expect(got.find((i) => i.where.includes('pale box'))!.place).toEqual({ kind: 'doc-object', id: 2 });
  });
  it('finds it in the headers and footers, plain ones on a dark page too, and not in ones no page shows', () => {
    const d = newDocument();
    const hf: HeaderFooter = { ...d.hf, footer: ['Example Lab', '', ''], bodies: { header: { runs: [{ text: 'pale header', color: PALE }] }, firstHeader: { runs: [{ text: 'not shown', color: PALE }] } } };
    expect(contrast(checkDocument(docOf([{ text: 'Body' }], { hf }))).map((i) => [i.where, i.place])).toEqual([['Text "pale header" in the header', { kind: 'doc-hf', section: 0, key: 'header' }]]);
    const dark = contrast(checkDocument(docOf([{ text: 'Body', color: '#ffffff' }], { hf, pageColor: '#000000' })));
    expect(dark.map((i) => i.where)).toEqual(['Text "Example Lab" in the footer']);
  });
});

describe('Check Accessibility and what no page shows', () => {
  const cell = (text: string): DocObject => ({ kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text, color: PALE }] }], [{ runs: [] }]] } });
  const where = (t: DocText) => checkDocument(t).filter((i) => i.rule === 'contrast' || i.rule === 'table-header').map((i) => [i.rule, i.where, i.place]);
  const first = (hf: HeaderFooter): DocText => docOf([{ text: 'Body' }], { hf, objects: { 1: cell('kept'), 2: cell('shown') } });
  it('leaves out a table only a header no page shows holds, and finds it once a page does', () => {
    const hf: HeaderFooter = { ...newDocument().hf, bodies: { firstHeader: { runs: [objectRun(1, {})] }, evenFooter: { runs: [objectRun(1, {})] } } };
    expect(where(first(hf))).toEqual([]);
    expect(where(first({ ...hf, firstPage: true }))).toEqual([
      ['table-header', 'Table 1', { kind: 'doc-hf', section: 0, key: 'firstHeader', id: 1 }],
      ['contrast', 'Text "kept" in a table', { kind: 'doc-hf', section: 0, key: 'firstHeader', id: 1 }],
    ]);
    // (also in the text: it is there whatever the headers show)
    expect(where({ ...first(hf), runs: [objectRun(1, {})] }).map((x) => x[2])).toEqual([{ kind: 'doc-object', id: 1 }, { kind: 'doc-object', id: 1 }]);
  });
  it('leaves out an even page\'s header, and what it holds, when the document has one page', () => {
    const hf: HeaderFooter = { ...newDocument().hf, oddEven: true, bodies: { header: { runs: [{ text: 'odd', color: PALE }] }, evenHeader: { runs: [{ text: 'even', color: PALE }, objectRun(1, {})] } } };
    const found = (text: string) => {
      const t = { ...docOf([{ text }], { hf, objects: { 1: cell('kept') } }) };
      const pages = new DocLayouter({ measure: (s, n) => s.length * n * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t).pages;
      return [pages.length > 1, checkDocument(t, '#ffffff', pages).map((i) => i.where).sort()];
    };
    expect(found('Body')).toEqual([false, ['Text "odd" in the header']]);
    expect(found('Body\n'.repeat(80))).toEqual([true, ['Table 1', 'Text "even" in the header', 'Text "kept" in a table', 'Text "odd" in the header']]);
  });
  it('goes to the header for a picture there, and to the text for one the text has too', () => {
    const pic: DocObject = { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 };
    const hf: HeaderFooter = { ...newDocument().hf, bodies: { header: { runs: [objectRun(3, {}), objectRun(4, {})] } } };
    const got = checkDocument(docOf([{ text: 'Body' }, objectRun(4, {})], { hf, objects: { 3: pic, 4: pic } })).filter((i) => i.rule === 'alt-missing').map((i) => i.place);
    expect(got).toEqual([{ kind: 'doc-object', id: 4 }, { kind: 'doc-hf', section: 0, key: 'header', id: 3 }]);
  });
  it('checks the first page\'s header a linked section shows, though its owner does not', () => {
    const hf: HeaderFooter = { ...newDocument().hf, bodies: { firstHeader: { runs: [{ text: 'pale', color: PALE }] } } };
    const t = docOf([{ text: 'One\nTwo' }], { hf });
    t.paras[1] = { ...t.paras[1], section: { kind: 'nextPage', titlePg: true } };
    expect(where(t)).toEqual([['contrast', 'Text "pale" in the header', { kind: 'doc-hf', section: 0, key: 'firstHeader' }]]);
  });
});

describe('Check Accessibility and a page number on its own', () => {
  const at = (hf: Partial<HeaderFooter>, more: Partial<DocText> = {}) => contrast(checkDocument(docOf([{ text: 'Body', color: '#ffffff' }], { pageColor: '#000000', hf: { ...newDocument().hf, ...hf }, ...more }))).map((i) => i.where);
  it('is checked in a plain header or footer and in one typed into', () => {
    expect(at({ numbers: 'footer-center' })).toEqual(['Page number in the footer']);
    expect(at({ numbers: 'none' })).toEqual([]);
    expect(at({ numbers: 'none', bodies: { header: { runs: [objectRun(1, {})] } } }, { objects: { 1: { kind: 'field', code: 'page' } } })).toEqual(['Page number in the header']);
  });
  it('is not taken for text that reads "Page number"', () => {
    expect(contrast(checkDocument(docOf([{ text: 'Page number', color: PALE }]))).map((i) => i.where)).toEqual(['Text "Page number"']);
    expect(at({ numbers: 'none', header: ['Page number', '', ''] })).toEqual(['Text "Page number" in the header']);
  });
});

describe('Check Accessibility and a paragraph\'s shading', () => {
  it('leaves text out where the shading is a color it can not read, rather than compare it with the page', () => {
    const t = docOf([{ text: 'white', color: '#ffffff' }]);
    t.paras = t.paras.map((p) => ({ ...p, shade: 'no-such-color' }));
    expect(contrast(checkDocument(t))).toEqual([]);
  });
  it('is what is behind the text in a table cell too, where it is drawn with the cell and not as a frame of the page', () => {
    const table: TableData = { cols: [100], head: 1, rows: [[{ runs: [{ text: 'white', color: '#ffffff' }], paras: [{ shade: '#000080' }] }]] };
    const t = docOf([objectRun(1, {})], { objects: { 1: { kind: 'table', table } } });
    expect(new DocLayouter({ measure: (s, n) => s.length * n * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t).frames).toEqual([]);
    expect(contrast(checkDocument(t))).toEqual([]);
  });
  it('compares the text with the shading behind it, not the page', () => {
    const t = docOf([{ text: 'white on navy', color: '#ffffff' }, { text: '\nblack on navy' }]);
    t.paras = t.paras.map((p) => ({ ...p, shade: '#000080' }));
    expect(contrast(checkDocument(t)).map((i) => i.where)).toEqual(['Text "black on navy"']);
  });
});

describe('Check Accessibility and subscripts and superscripts', () => {
  // (#808080 on white is 3.9 to 1: enough for large text, 18 pt, and not for small)
  it('judges them at the size they are drawn at', () => {
    const at = (r: Partial<TextRun>) => contrast(checkDocument(docOf([{ text: 'n', color: '#808080', size: 20, ...r }]))).length;
    expect(at({})).toBe(0);
    expect(at({ sup: true })).toBe(1);
    expect(at({ sub: true, size: 40 })).toBe(0);
  });
  it('and those formula style sets by itself, in documents, drawings and shapes, on the lines that have them', () => {
    const run = (text: string): TextRun => ({ text, color: '#808080', size: 20, formula: true });
    const where = (runs: TextRun[]) => contrast(checkDocument(docOf(runs))).map((i) => i.where);
    expect(where([run('HCl\nH2O\nKBr')])).toEqual(['Text "H2O"']);
    // (read with the runs beside it: the 2 alone is a subscript only after the H)
    expect(where([run('H'), { ...run('2'), bold: false }, run('O')])).toEqual(['Text "2"']);
    expect(where([{ ...run('H2O'), size: 40 }])).toEqual([]);
    const drawing = (text: string) => {
      const d = new Doc();
      d.edit('text', () => {
        d.addCaption({ x: 10, y: 20, runs: [run(text)], justify: 'left' });
        d.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 200, text: { runs: [run(text)] } } as never);
      });
      return contrast(checkDrawing(d)).length;
    };
    expect([drawing('HCl'), drawing('H2O')]).toEqual([0, 2]);
  });
});

/** The side panel on a new document, and its fields by label. */
function panelOn(t: DocText = newDocument()) {
  document.body.replaceChildren();
  const f = new DocFile(t);
  const flashes: string[] = [];
  const host = { flash: (m: string) => { flashes.push(m); }, file: () => f, picked: () => null, focus: () => {}, run: () => false } as unknown as DocPanelHost;
  const body = document.createElement('div');
  document.body.append(body);
  new DocPanel(body, host).update();
  const set = (label: string, value: string, nth = 0) => {
    const el = [...document.querySelectorAll<HTMLLabelElement>('label')].filter((l) => l.textContent!.startsWith(label))[nth].querySelector('input')!;
    el.focus();
    el.value = value;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    return el.value;
  };
  const pick = (label: string, value: string) => {
    const el = [...document.querySelectorAll<HTMLLabelElement>('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('select')!;
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  };
  return { f, set, pick, flashes };
}

describe('the side panel\'s lengths', () => {
  it('are not taken when they leave no room for the text', () => {
    const { f, set } = panelOn();
    expect(set('Top margin', '500')).toBe('1');
    // (each side is within reason, but the two together are wider than the page)
    expect(set('Left margin', '7.4')).toBe('1');
    expect(set('Footer from bottom', '20')).toBe('0.5');
    expect(f.t.page).toMatchObject({ top: 72, left: 72 });
    expect(set('Top margin', '3')).toBe('3');
    f.ed.update({ ...f.t, page: { ...f.t.page, cols: 2 } }, 'Columns');
    expect(set('Column spacing', '99')).toBe('0.5');
    expect(set('Column spacing', '1')).toBe('1');
    expect(set('Space before', '99999')).not.toBe('99999');
    expect(set('Left indent', '-900')).toBe('0');
  });
  it('nor by a choice of columns, paper or orientation, which goes back to what the page has', () => {
    const d = newDocument();
    const { f, set, pick, flashes } = panelOn({ ...d, page: { ...d.page, w: 612, h: 792, top: 72, bottom: 72, left: 72, right: 72 } });
    const step = f.ed.lastStep;
    // (kept with one column until more are chosen, then wider than the page)
    expect(set('Column spacing', '20')).toBe('0.5');
    expect(f.ed.lastStep).toBe(step);
    expect(set('Column spacing', '3')).toBe('3');
    expect(pick('Columns', '3')).toBe('1');
    expect(f.t.page.cols).toBeUndefined();
    expect(pick('Columns', '2')).toBe('2');
    // (each column, not only the text between the margins)
    expect(set('Left margin', '4')).toBe('1');
    expect(pick('Columns', '1')).toBe('1');
    expect(set('Top margin', '8')).toBe('8');
    expect(pick('Orientation', 'landscape')).toBe('portrait');
    expect(pick('Paper', 'a4')).toBe('a4');
    expect(flashes).toHaveLength(4);
  });
  it('nor by a paragraph\'s or a style\'s indents', () => {
    const { f, set } = panelOn();
    expect(set('Left indent', '20')).toBe('0');
    expect(set('Left indent', '4')).toBe('4');
    expect(set('Right indent', '2.4')).toBe('0');
    expect(set('First line', '3')).toBe('0');
    expect(set('First line', '-1')).toBe('-1');
    expect(set('Indent (in)', '20')).toBe('0');
    expect(f.t.styles.Normal.indent).toBe(0);
    // (one a file made too large can be made smaller)
    f.ed.setSelectedParas({ indent: 900, firstLine: undefined }, 'indent');
    expect(set('Left indent', '10')).toBe('10');
  });
  it('in every section, for a column spacing applied to the whole document', () => {
    const d = newDocument();
    const narrow = { ...d.page, w: 200, h: 792, left: 36, right: 36 };
    // (the first section's page is narrow, the last, which the document's own page is, wide)
    const t: DocText = { ...docOf([{ text: 'One\nTwo' }]), page: { ...d.page, w: 612 } };
    t.paras[1] = { ...t.paras[1], section: { kind: 'nextPage', page: narrow } as never };
    const { f, set, pick, flashes } = panelOn(t);
    const pages = () => sectionsOf(f.t).map((s) => [s.page.w, s.page.colGap]);
    const wide = sectionsOf(f.t).findIndex((s) => s.page.w === 612);
    f.ed.setCaret(wide === 0 ? 0 : f.ed.text.length);
    pick('Apply to', 'all');
    const was = pages();
    expect(was.map((x) => x[0]).sort()).toEqual([200, 612]);
    set('Column spacing', '2');
    expect(pages()).toEqual(was);
    expect(flashes).toHaveLength(1);
    pick('Apply to', 'section');
    set('Column spacing', '2');
    expect(pages()[wide]).toEqual([612, 144]);
  });
  it('and say that a header or footer would be off the page, not that the text has no room', () => {
    const { set, flashes } = panelOn();
    set('Footer from bottom', '20');
    set('Header from top', '12');
    set('Left margin', '20');
    expect(flashes.map((x) => /header or footer off the page/.test(x))).toEqual([true, true, false]);
    expect(flashes[2]).toContain('no room for the text');
  });
  it('of indents, are checked in each paragraph selected, not only the one with the caret', () => {
    const t = docOf([{ text: 'One\nTwo' }]);
    t.paras[0] = { ...t.paras[0], indentRight: 360 };
    const { f, set } = panelOn(t);
    // (the caret in the second)
    f.ed.select(0, f.ed.text.length);
    expect(f.ed.currentPara().indentRight).toBeFalsy();
    set('Left indent', '2');
    expect(f.t.paras.map((p) => p.indent ?? 0)).toEqual([0, 0]);
    set('Left indent', '1');
    expect(f.t.paras.map((p) => p.indent)).toEqual([72, 72]);
  });
  it('of indents, are checked against the table cell, text box or header typed into', () => {
    const d = newDocument();
    const table: TableData = { cols: [100, 300], head: 0, rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]] };
    const objects: Record<number, DocObject> = { 1: { kind: 'table', table }, 2: { kind: 'textbox', runs: [{ text: 'box' }], w: 120, float: { wrap: 'square', x: 0, y: 0 } } };
    const t = docOf([{ text: 'Body' }, objectRun(2, {}), { text: '\n' }, objectRun(1, {})], { objects, page: { ...d.page, w: 612, left: 72, right: 72, cols: 3 } });
    const { f, set } = panelOn(t);
    const indent = (v: string) => { set('Left indent', v); return f.textEd.currentPara().indent ?? 0; };
    f.editCell(1, 0, 0);
    expect([indent('1.2'), indent('0.5')]).toEqual([0, 36]);
    f.editCell(1, 0, 1);
    expect(indent('3')).toBe(216);
    f.editBox(2);
    expect([indent('1.5'), indent('0.5')]).toEqual([0, 36]);
    // (a header is as wide as the page's text, not one of its columns)
    f.editHf(0, 'header');
    expect(indent('4')).toBe(288);
    f.endBox();
    f.ed.setCaret(0);
    expect(indent('4')).toBe(0);
  });
  it('can still be put right on a page a file gave too little room', () => {
    const d = newDocument();
    const { f, set } = panelOn({ ...d, page: { ...d.page, left: 400, right: 400 } });
    expect(set('Left margin', '3')).toBe('3');
    expect(f.t.page.left).toBe(216);
  });
});

describe('the side panel\'s style Size', () => {
  it('takes the units the Paragraph fields take', () => {
    const { f, set } = panelOn();
    expect(set('Size (pt)', '14 pt')).toBe('14');
    expect(f.t.styles.Normal.size).toBe(14);
    expect(set('Size (pt)', '0.25 in')).toBe('18');
    // (to the half point: 1 cm is 28.35 pt; and as typed before, with a bare decimal point)
    expect(set('Size (pt)', '1 cm')).toBe('28.5');
    expect(f.t.styles.Normal.size).toBe(28.5);
    expect(set('Size (pt)', '12.')).toBe('12');
    expect(set('Size (pt)', '.')).toBe('12');
    expect(set('Size (pt)', '18')).toBe('18');
    for (const v of ['0', '-3 pt', '', '99 in', 'abc']) expect(set('Size (pt)', v)).toBe('18');
  });
});

describe('Picture Format on several pictures', () => {
  const p = { x1: 10, y1: 20, x2: 110, y2: 220 };
  it('gives each picture the proportions chosen, cropped from its own', () => {
    const got = { fx: { bright: 0.2 }, ratio: 1, aspect: 1, crop: { l: 0.1, t: 0, r: 0.1, b: 0 } };
    // the first as the window showed it, the next (four times as wide as it is tall) by its own size
    expect(pictureFormatPatch(p, got, true)).toEqual({ fx: { bright: 0.2 }, crop: got.crop, x1: 10, y1: 20, x2: 110, y2: 120 });
    expect(pictureFormatPatch(p, got, false, { w: 400, h: 100 })).toEqual({ fx: { bright: 0.2 }, crop: { l: 0.375, t: 0, r: 0.375, b: 0 }, x1: 10, y1: 20, x2: 110, y2: 120 });
  });
  it('resets each to the whole picture in its own proportions, its corners in the order they were', () => {
    const back = pictureFormatPatch({ x1: 110, y1: 220, x2: 10, y2: 20 }, { reset: true, aspect: 3 }, false, { w: 400, h: 200 });
    expect(back).toEqual({ fx: undefined, crop: undefined, x1: 110, y1: 70, x2: 10, y2: 20 });
    expect('crop' in back).toBe(true);
  });
  it('leaves the others\' crop and size alone when only a setting changed or their size is not known', () => {
    expect(pictureFormatPatch(p, { fx: { bright: 0.2 } }, false, { w: 400, h: 200 })).toEqual({ fx: { bright: 0.2 } });
    expect(pictureFormatPatch(p, { reset: true, aspect: 2 }, false)).toEqual({ fx: undefined });
    expect(pictureFormatPatch(p, { reset: true, aspect: 2 }, false, { w: 0, h: 0 })).toEqual({ fx: undefined });
  });
});

describe('Picture Format on pictures changed while others load', () => {
  it('changes them from where they are now, and leaves out one deleted, in one step of Undo', () => {
    const d = new Doc();
    d.edit('Pictures', () => { for (const x of [0, 200, 400]) d.addShape({ kind: 'picture', src: 'data:image/png;base64,', x1: x, y1: 0, x2: x + 100, y2: 100 } as never); });
    const pics = [...d.shapes.values()];
    d.edit('Move', () => { d.updateShape(pics[1].id, { x1: 250, y1: 50, x2: 350, y2: 150 }); d.removeShape(pics[2].id); });
    applyPictureFormat(d, pics, { reset: true, aspect: 2 }, [undefined, { w: 400, h: 100 }, { w: 400, h: 100 }]);
    const at = (id: number) => { const s = d.shapes.get(id); return s && [s.x1, s.y1, s.x2, s.y2]; };
    expect(pics.map((p) => at(p.id))).toEqual([[0, 0, 100, 50], [250, 50, 350, 75], undefined]);
    d.undo();
    expect(at(pics[1].id)).toEqual([250, 50, 350, 150]);
  });
});

describe('Plain Text and the page numbers', () => {
  const pic: DocObject = { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 };
  const PAGE: DocObject = { kind: 'field', code: 'page' };
  const make = (hf: Partial<HeaderFooter>): DocText => { const d = newDocument(); return { ...d, objects: { 1: PAGE, 2: PAGE, 7: pic }, hf: { ...d.hf, ...hf } }; };
  const plain = (t: DocText) => plainHf(t.hf, t, 400);
  const logo = (text: string, page?: number) => ({ runs: [objectRun(7, {}), { text }, ...(page ? [objectRun(page, {})] : [])] });
  it('turn the first page\'s own number on, or off, to keep it as it was', () => {
    const on = plain(make({ numbers: 'none', firstPage: true, onFirst: false, bodies: { header: logo('Lab\t\t', 1), firstHeader: logo('Title\t\t', 2) } }))!;
    expect(on).toMatchObject({ numbers: 'header-right', onFirst: true, header: ['Lab', '', ''], first: { header: ['Title', '', ''] } });
    const off = plain(make({ numbers: 'footer-center', firstPage: true, onFirst: true, bodies: { firstFooter: logo('Title') } }))!;
    expect(off).toMatchObject({ numbers: 'footer-center', onFirst: false, first: { footer: ['Title', '', ''] } });
  });
  it('are not taken off a plain even page\'s header because the other pages\' has none', () => {
    const t = make({ numbers: 'header-right', oddEven: true, even: { header: ['Even', '', ''], footer: ['', '', ''] }, bodies: { header: logo('Lab') } });
    expect(numberZone(t.hf, 'evenHeader')).toBe(0);
    // (no one setting gives a number on even pages only)
    expect(plain(t)).toBeNull();
    // with even pages like the others, the number that no page shows goes
    expect(plain({ ...t, hf: { ...t.hf, oddEven: undefined } })).toMatchObject({ numbers: 'none', header: ['Lab', '', ''] });
  });
  it('move from the footer\'s place to the header that shows them, as the other way round', () => {
    const up = make({ numbers: 'footer-center', bodies: { header: logo('Lab\t\t', 1), footer: logo('Group') } });
    expect(plain(up)).toMatchObject({ numbers: 'header-right', header: ['Lab', '', ''], footer: ['Group', '', ''] });
    const down = make({ numbers: 'header-right', bodies: { header: logo('Lab'), footer: logo('Group\t', 1) } });
    expect(plain(down)).toMatchObject({ numbers: 'footer-center', header: ['Lab', '', ''], footer: ['Group', '', ''] });
    // a number in both is more than plain text has
    expect(plain(make({ numbers: 'none', bodies: { header: logo('Lab\t', 1), footer: logo('Group\t', 2) } }))).toBeNull();
  });
});

describe('Raise Charge Digits\' message', () => {
  it('names each ion left once, and only the first few', () => {
    // (C12H22O11+: a count of 11 or a charge of 1, left as typed; no source needed: not a chemistry answer)
    chargeDigitEdits('C12H22O11+ '.repeat(300), () => false);
    expect(chargeNote.text.split('C12H22O11+')).toHaveLength(2);
    chargeDigitEdits(['C5H11+', 'C6H11+', 'C7H11+', 'C8H11+', 'C9H11+', 'C10H11+', 'C11H11+'].join(' '), () => false);
    expect(chargeNote.text).toMatch(/^Left C5H11\+, C6H11\+, C7H11\+, C8H11\+, C9H11\+ and 2 more as typed/);
  });
});

describe('overlapping merged cells taller together than a page', () => {
  const measure = (t: string, s: number) => t.length * s * 0.5;
  it.each([['one', []], ['two that partly overlap', [[33, 8]]]] as [string, [number, number][]][])('still keep the rows of a merge that fits on a page together: %s inside it', (_n, more) => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    // column 1 merges rows 1 to 60 (taller than a page); column 2 merges rows 31 to 36 inside it, six lines in its first row
    const rows: TableData['rows'] = Array.from({ length: 60 }, (_, r) => [
      r === 0 ? { runs: [{ text: 'Tall' }], rowSpan: 60 } : { runs: [] },
      r === 30 ? { runs: [{ text: 'a\nb\nc\nd\ne\nf' }], rowSpan: 6 } : { runs: r > 30 && r < 36 ? [] : [{ text: String(r) }] },
      more[0]?.[0] === r ? { runs: [{ text: 'g\nh\ni' }], rowSpan: more[0][1] } : { runs: more[0] && r > more[0][0] && r < more[0][0] + more[0][1] ? [] : [{ text: 'x' }] },
    ]);
    const table: TableData = { cols: [100, 100, 60], head: 0, lines: 'grid', rows };
    let split = 0, pages = 0;
    for (let k = 1; k < 45; k++) {
      const t: DocText = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Filler\n'.repeat(k) }, objectRun(1, n)]), paras: Array(k + 1).fill(N), objects: { 1: { kind: 'table', table } } };
      const tb = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t).tables.get(1)!;
      pages = Math.max(pages, new Set(tb.rows.map((r) => r.page)).size);
      if ([[30, 6], ...more].some(([at, n]) => new Set(tb.rows.slice(at, at + n).map((r) => r.page)).size > 1)) split++;
    }
    expect(pages).toBeGreaterThan(1);
    expect(split).toBe(0);
  });
  it('keep joined the ones that overlap and fit on a page together', () => {
    const groups = (merges: [number, number][], room: number) => [...keptGroups(merges, Array(60).fill(10), room)];
    expect(groups([[0, 4], [2, 6]], 60)).toEqual([[0, 6]]);
    // (no room for both: one is kept whole, and the page doesn't break inside it for the other's sake)
    expect(groups([[0, 4], [2, 6]], 50)).toEqual([[0, 4]]);
    expect(groups([[0, 4], [2, 6]], 30)).toEqual([]);
    // two that partly overlap, inside one taller than the page
    expect(groups([[0, 60], [30, 36], [33, 41]], 400)).toEqual([[30, 41]]);
    // (two that start in the same row, one of them too tall; and two joined by a third)
    expect(groups([[0, 60], [0, 6]], 400)).toEqual([[0, 6]]);
    expect(groups([[0, 3], [5, 8], [2, 6]], 400)).toEqual([[0, 8]]);
    expect(groups([], 400)).toEqual([]);
  });
  it('are grouped by looking at each merge\'s own rows, not at every group before it', () => {
    // (thousands of merges one after another, two columns of them: a step for each pair would be hundreds of millions)
    const n = 20000;
    const merges = [...Array.from({ length: n }, (_, i): [number, number] => [i * 3, i * 3 + 2]), ...Array.from({ length: n }, (_, i): [number, number] => [i * 3 + 1, i * 3 + 3])];
    let read = 0;
    const counted = merges.map((m) => new Proxy(m, { get: (o, k, r) => { read++; return Reflect.get(o, k, r); } }));
    const iter = vi.spyOn(Map.prototype, Symbol.iterator);
    const got = keptGroups(counted, Array(n * 3).fill(10), 400);
    const looks = iter.mock.calls.length;
    iter.mockRestore();
    expect(got.size).toBe(n);
    expect(got.get(3)).toBe(6);
    expect(looks).toBeLessThan(10);
    expect(read).toBeLessThan(n * 500);
    // (a file's span past the last row)
    expect([...keptGroups([[1, 1e9]], [10, 10, 10], 400)]).toEqual([[1, 3]]);
  }, 60000);
});

describe('the clipboard\'s HTML read beside what is pasted', () => {
  it('is given for a table and for a structure\'s text too, and said to be missing where there is none', async () => {
    const real = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const read = async (text: string, html: string | null | undefined) => {
      const types = html === null ? ['text/plain'] : ['text/plain', 'text/html'];
      const items = html === undefined ? [] : [{ types, getType: async (k: string) => ({ text: async () => (k === 'text/html' ? html : text) }) }];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => text, read: async () => items } });
      const seen: { html?: string } = {};
      return [(await readWebClipboard(true, seen)).kind, seen.html];
    };
    const cells = '<table><tr><td>a</td><td>b</td></tr></table>';
    try {
      expect(await read('a\tb', cells)).toEqual(['table', cells]);
      expect(await read('CCO', '<p>CCO</p>')).toEqual(['text', '<p>CCO</p>']);
      expect(await read('a\tb', null)).toEqual(['table', '']);
      // (a browser that doesn't say what else is there)
      expect(await read('Text', undefined)).toEqual(['text', undefined]);
    } finally {
      if (real) Object.defineProperty(navigator, 'clipboard', real); else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });
});

describe('copying a Windows metafile picture', () => {
  it('copies it as the page shows it, not the metafile, which no browser can show', async () => {
    const srcs: string[] = [];
    vi.stubGlobal('Image', class { set src(v: string) { srcs.push(v); } });
    vi.stubGlobal('ClipboardItem', class {});
    const emf = itemsToEmf([{ kind: 'path', segs: [{ k: 'M', x: 10, y: 10 }, { k: 'L', x: 90, y: 40 }], fill: '#000000', stroke: { color: '#000000', width: 1, cap: 'round', join: 'round' } }], { x1: 0, y1: 0, x2: 100, y2: 50 });
    void copyImage(`data:image/x-emf;base64,${btoa(String.fromCharCode(...emf))}`);
    await Promise.resolve();
    vi.unstubAllGlobals();
    expect(srcs).toHaveLength(1);
    expect(srcs[0]).toMatch(/^data:image\/svg\+xml/);
  });
});
