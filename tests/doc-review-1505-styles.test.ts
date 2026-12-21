// Document mode fixes from one batch of review findings: styles and themes, similar formatting,
// Sort, table borders, the picture of an embedded workbook, comments, Outline moves, Go To, the
// Navigation pane's search, protection, text to table and back, and telling SVG pictures. Each
// describe block names what was wrong.

import { describe, it, expect } from 'vitest';
import { strFromU8 } from 'fflate';
import { clearCharStyle, deleteStyle, modifyCharStyle, modifyStyle, newDocument, newParaStyle, noteStyle, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText, type NamedStyle } from '../src/document/document';
import { setStyleSet, setTheme, setThemeColors, setThemeFonts } from '../src/document/themes';
import { goToOffset, placesOf, similarRanges } from '../src/document/goto';
import { sortParagraphs } from '../src/document/sort';
import { applyBorders, clearBorders } from '../src/document/table-styles';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl, pictureMime } from '../src/render/images';
import { Workbook } from '../src/sheet/workbook';
import { commentSpan, markComment } from '../src/document/comments';
import { changeLevel, foldHeadings, hiddenParas, moveParas, newOutline, outlineMarks } from '../src/document/doc-views';
import { headingsOf, moveHeading, searchDocument } from '../src/document/navigation';
import { allowedEdit } from '../src/document/protect';
import { tableToText, textToTable } from '../src/document/table-convert';
import { listMarkers } from '../src/text/paragraphs';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const doc = (runs: TextRun[], paras: ParaStyle[], over: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras, ...over });
const table = (rows: TableCell[][], over: Partial<TableData> = {}): TableData => ({ cols: rows[0].map(() => 100), head: 0, lines: 'grid', rows, ...over });
const textOf = (t: { runs: TextRun[] }) => rt.plainText(t.runs);
const cellOf = (t: DocText, id: number, r = 0, c = 0): TableCell => (t.objects[id] as { table: TableData }).table.rows[r][c];
const innerOf = (t: DocText, id: number) => t.objects[id] as { runs: TextRun[]; paras?: ParaStyle[] };
const soft: ParaStyle = { soft: true };
const section = { kind: 'nextPage', page: newDocument().page } as never;

describe('Changing a style, theme or font set reaches text in cells, boxes, notes and headers', () => {
  const N = newDocument().styles.Normal;
  const look = runStyleOf(N), full = paraFromStyle(N, {});
  const setup = (over: Partial<DocText> = {}): DocText => doc(
    [{ ...look, text: 'Body ' }, objectRun(1, look), objectRun(2, look), objectRun(3, look)], [full],
    {
      objects: {
        1: { kind: 'table', table: table([[{ runs: [{ ...look, text: 'Yield' }, { ...look, font: 'Courier New', size: 14, text: ' code' }] }, { runs: [{ ...look, text: 'Full' }], paras: [{ ...full, align: 'center' }] }]]) },
        2: { kind: 'textbox', runs: [{ ...look, text: 'Box' }], w: 100, float: {} } as unknown as DocObject,
        3: { kind: 'note', runs: [{ ...runStyleOf(noteStyle(newDocument())), text: 'Note' }] },
      },
      hf: { ...newDocument().hf, bodies: { header: { runs: [{ font: N.font, size: 10, text: 'Plain' }, { ...look, text: ' as Normal' }] } } },
      ...over,
    },
  );

  it('changes text in the style, and leaves what was formatted by hand', () => {
    const t = modifyStyle(setup(), { ...N, font: 'Georgia', size: 13, spaceAfter: 12 });
    expect(cellOf(t, 1).runs).toMatchObject([{ text: 'Yield', font: 'Georgia', size: 13 }, { text: ' code', font: 'Courier New', size: 14 }]);
    expect(innerOf(t, 2).runs[0]).toMatchObject({ font: 'Georgia', size: 13 });
    // (the notes' text is Normal a point smaller)
    expect(innerOf(t, 3).runs[0]).toMatchObject({ font: 'Georgia', size: 12 });
    // (a header drawn as plain headers are stays at 10 pt; text as Normal follows)
    expect(t.hf.bodies!.header!.runs).toMatchObject([{ font: 'Georgia', size: 10 }, { font: 'Georgia', size: 13 }]);
    // (a paragraph spaced as the style follows it, its own alignment kept)
    expect(cellOf(t, 1, 0, 1).paras![0]).toMatchObject({ spaceAfter: 12, align: 'center' });
  });

  it('gives a cell with no spacing of its own none, there and back', () => {
    const t = setStyleSet(setStyleSet(setup(), 'Thesis'), 'Journal');
    expect(cellOf(t, 1).paras ?? []).toEqual([]);
    expect(cellOf(setStyleSet(setup(), 'Thesis'), 1).paras ?? []).toEqual([]);
  });

  it('changes the look an empty cell\'s text starts in', () => {
    const t0 = setup();
    t0.objects[1] = { kind: 'table', table: table([[{ runs: [{ ...look, text: '' }] }]]) };
    const t = modifyStyle(t0, { ...N, font: 'Georgia' });
    expect(cellOf(t, 1).runs).toMatchObject([{ text: '', font: 'Georgia' }]);
  });

  it('reaches the headers of a section, and a theme\'s fonts all of them', () => {
    const t0 = setup();
    t0.runs = [...t0.runs, { ...look, text: '\nNext' }];
    t0.paras = [full, { ...full, section: { kind: 'nextPage', page: t0.page, hf: { ...t0.hf, bodies: { footer: { runs: [{ ...look, text: 'Foot' }] } } } } as never }];
    const t = setThemeFonts(t0, 'Inter');
    expect(t.paras[1].section!.hf!.bodies!.footer!.runs[0].font).toBe('Inter');
    expect(cellOf(t, 1).runs.map((r) => r.font)).toEqual(['Inter', 'Courier New']);
    expect(innerOf(t, 3).runs[0].font).toBe('Inter');
  });

  it('changes, takes off and deletes character and paragraph styles there too', () => {
    const mine: NamedStyle = { ...N, id: 'Mine', name: 'Mine', size: 20, custom: true };
    const t0 = setup({ styles: { ...newDocument().styles, Mine: mine }, charStyles: { Term: { id: 'Term', name: 'Term', custom: true, color: '#c00000' } } });
    t0.objects[1] = { kind: 'table', table: table([[{ runs: [{ ...look, color: '#c00000', cstyle: 'Term', text: 'aldol' }] }, { runs: [{ ...look, size: 20, text: 'Mine' }], paras: [{ ...full, style: 'Mine' }] }]]) };
    const changed = modifyCharStyle(t0, { id: 'Term', name: 'Term', custom: true, color: '#1f5fbf' });
    expect(cellOf(changed, 1).runs[0].color).toBe('#1f5fbf');
    const gone = deleteStyle(deleteStyle(t0, 'Term'), 'Mine');
    expect(cellOf(gone, 1).runs[0]).not.toHaveProperty('cstyle', 'Term');
    expect(cellOf(gone, 1).runs[0].color).toBeUndefined();
    expect(cellOf(gone, 1, 0, 1).runs[0].size).toBe(N.size);
    expect(cellOf(gone, 1, 0, 1).paras![0].style).toBeUndefined();
    // (Clear Character Style on part of the text leaves the cells)
    expect(cellOf(clearCharStyle(t0, 0, 4), 1).runs[0].cstyle).toBe('Term');
  });
});

describe('A style deleted that text in notes and cells has', () => {
  it('leaves that text as the notes and cells round it are', () => {
    const mine: NamedStyle = { ...newDocument().styles.Normal, id: 'Mine', name: 'Mine', size: 20, spaceAfter: 20, custom: true };
    const inner = { runs: [{ ...runStyleOf(mine), text: 'Text' }], paras: [{ ...paraFromStyle(mine, {}), marks: ['here'] }] };
    const t = deleteStyle(doc([objectRun(1, {}), objectRun(2, {})], [{}], { styles: { ...newDocument().styles, Mine: mine }, objects: { 1: { kind: 'note', ...inner }, 2: { kind: 'table', table: table([[inner]]) } } }), 'Mine');
    expect(innerOf(t, 1)).toMatchObject({ paras: [{ marks: ['here'] }], runs: [{ size: noteStyle(t).size }] });
    expect(innerOf(t, 1).paras).toEqual([{ marks: ['here'] }]);
    expect(cellOf(t, 2).paras).toEqual([{ marks: ['here'] }]);
    expect(cellOf(t, 2).runs[0].size).toBe(t.styles.Normal.size);
  });
});

describe('Select Text with Similar Formatting with text selected', () => {
  it('goes by the first character selected, not the text before it', () => {
    const runs: TextRun[] = [{ text: 'plain ' }, { text: 'bold', bold: true }, { text: ' plain ' }, { text: 'more', bold: true }];
    const base = () => ({ font: 'Arial', size: 11 });
    const at = (sel: boolean) => (similarRanges as (r: TextRun[], a: number, b: typeof base, s?: boolean) => [number, number][])(runs, 6, base, sel);
    expect(at(true)).toEqual([[6, 10], [17, 21]]);
    // at a caret: as typing there would look
    expect(at(false)).toEqual([[0, 6], [10, 17]]);
  });
});

describe('Sort with lines after a line break (Shift+Enter)', () => {
  it('moves each paragraph whole, by its first line', () => {
    const t = sortParagraphs(doc([{ text: 'Zinc\ndust\nCopper\nwire' }], [{}, soft, {}, soft]), 0, 3, { keys: [{ type: 'text' }] });
    expect(textOf(t)).toBe('Copper\nwire\nZinc\ndust');
    expect(t.paras.map((p) => !!p.soft)).toEqual([false, true, false, true]);
  });
  it('takes in the rest of a paragraph selected in part, and leaves breaks and bookmarks at their places', () => {
    const t = sortParagraphs(doc([{ text: 'Zinc\ndust\nIron\nCopper' }], [{ marks: ['top'] }, soft, { pageBreak: true }, {}]), 1, 3, { keys: [{ type: 'text' }] });
    expect(textOf(t)).toBe('Copper\nIron\nZinc\ndust');
    expect(t.paras.map((p) => [!!p.pageBreak, p.marks, !!p.soft])).toEqual([[false, ['top'], false], [true, undefined, false], [false, undefined, false], [false, undefined, true]]);
  });
  it('keeps the lines of a paragraph that starts a section', () => {
    const t = sortParagraphs(doc([{ text: 'Intro\nZinc\ndust\nCopper\nwire' }], [{}, { section }, soft, {}, soft]), 1, 4, { keys: [{ type: 'text' }] });
    expect(textOf(t)).toBe('Intro\nCopper\nwire\nZinc\ndust');
    expect(t.paras.map((p) => [!!p.section, !!p.soft])).toEqual([[false, false], [true, false], [false, true], [false, false], [false, true]]);
  });
  it('keeps a heading of two lines at the top', () => {
    const t = sortParagraphs(doc([{ text: 'Metal\n(form)\nZinc\nCopper' }], [{}, soft, {}, {}]), 0, 3, { keys: [{ type: 'text' }], header: true });
    expect(textOf(t)).toBe('Metal\n(form)\nCopper\nZinc');
  });
});

describe('Back to the Style\'s Borders', () => {
  const pen = { style: 'single' as const, w: 1, color: '#c00000' };
  const grid = () => table([0, 1, 2].map(() => [0, 1, 2].map(() => ({ runs: [{ text: 'x' }] }))));
  it('takes the shared lines off the cells round the block too', () => {
    const b = { r0: 1, c0: 1, r1: 1, c1: 1 };
    const t = clearBorders(applyBorders(grid(), b, 'all', pen), b);
    expect(t.rows.flat().every((c) => c.borders === undefined)).toBe(true);
  });
  it('leaves the other lines of those cells', () => {
    const b = { r0: 1, c0: 1, r1: 1, c1: 1 };
    const t = clearBorders(applyBorders(grid(), { r0: 0, c0: 0, r1: 2, c1: 2 }, 'all', pen), b);
    expect(Object.keys(t.rows[0][1].borders!).sort()).toEqual(['left', 'right', 'top']);
    expect(Object.keys(t.rows[1][0].borders!).sort()).toEqual(['bottom', 'left', 'top']);
    expect(Object.keys(t.rows[0][0].borders!)).toHaveLength(4);
  });
  it('finds a merged neighbor', () => {
    const t0 = grid();
    t0.rows[0][0] = { runs: [], span: 3 };
    const b = { r0: 1, c0: 1, r1: 1, c1: 1 };
    expect(clearBorders(applyBorders(t0, b, 'all', pen), b).rows[0][0].borders).toBeUndefined();
  });
});

describe('Theme colors and fonts on styles that aren\'t headings', () => {
  const N = newDocument().styles.Normal;
  const styles = {
    ...newDocument().styles,
    Warning: { ...N, id: 'Warning', name: 'Warning', color: '#c00000', custom: true },
    Code: { ...N, id: 'Code', name: 'Code', font: 'Courier New', custom: true },
  };
  const t0 = doc([{ font: N.font, size: 11, color: '#c00000', text: 'Hot' }, { font: N.font, size: 11, text: '\n' }, { font: 'Courier New', size: 11, text: 'x = 1' }], [{ style: 'Warning' }, { style: 'Code' }], { styles: { ...styles, Caption: { ...styles.Caption, color: '#444444' } } });
  it('keep their own color', () => {
    const t = setThemeColors(t0, 'Navy');
    expect([t.styles.Warning.color, t.styles.Caption.color, t.styles.Heading1.color]).toEqual(['#c00000', '#444444', '#1f3864']);
    expect(t.runs[0].color).toBe('#c00000');
  });
  it('keep a font that isn\'t the body font', () => {
    const t = setTheme(t0, 'Report');
    expect([t.styles.Code.font, t.styles.Normal.font, t.styles.Warning.font, t.styles.Heading1.font]).toEqual(['Courier New', 'Source Serif 4', 'Source Serif 4', 'Source Sans 3']);
    expect(t.runs[t.runs.length - 1].font).toBe('Courier New');
  });
});

describe('The picture of an embedded workbook', () => {
  const book = (f: (wb: Workbook) => void) => { const wb = new Workbook(); wb.edit('fill', () => f(wb)); return wb; };
  const svgOf = (wb: Workbook) => strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes);
  const words = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)</g)].map((m) => m[1]);
  const one = (r: number, c: number) => ({ r1: r, c1: c, r2: r, c2: c });

  it('breaks wrapped text into lines, in a row tall enough for them', () => {
    const wb = book(({ sheet: s }) => {
      s.setInput(0, 0, 'Isolated yield (percent)'); s.setInput(0, 1, 'Note');
      s.patchStyle(one(0, 0), { wrap: true });
    });
    const lines = words(svgOf(wb)).filter((w) => w !== 'Note');
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('Isolated yield (percent)');
    expect(cellsPicture(wb)!.h).toBeGreaterThan(20 * 0.75);
  });
  it('breaks a word wider than its cell without cutting a letter of two code units', () => {
    const wb = book(({ sheet: s }) => { s.setInput(0, 0, '\u{1D465}'.repeat(30)); s.patchStyle(one(0, 0), { wrap: true }); });
    expect(words(svgOf(wb)).join('')).toBe('\u{1D465}'.repeat(30));
    expect(words(svgOf(wb)).every((w) => !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(w))).toBe(true);
  });
  it('keeps the words of wrapped text whole, with its line breaks and spaces', () => {
    const wb = book(({ sheet: s }) => { s.setInput(0, 0, 'a bb  ccc\n\ndddd supercalifragil e'); s.patchStyle(one(0, 0), { wrap: true, valign: 'top' }); s.setColWidth(0, 76); });
    // (ten characters to a line)
    expect(words(strFromU8(fromDataUrl(cellsPicture(wb, (t) => t.length * 7)!.src).bytes))).toEqual(['a bb  ccc', 'dddd', 'supercalif', 'ragil e']);
  });
  it('takes a very long word without spaces, drawing only the lines its cell shows', () => {
    const wb = book(({ sheet: s }) => { s.setInput(0, 0, 'CC(=O)Oc1ccccc1'.repeat(2000)); s.patchStyle(one(0, 0), { wrap: true }); s.setColWidth(0, 10); });
    let measured = 0;
    const svg = strFromU8(fromDataUrl(cellsPicture(wb, (t) => { measured += t.length; return t.length * 7; })!.src).bytes);
    // (each line measures little more than itself: not the rest of the word, nor the word again to draw it)
    expect(measured).toBeLessThan(40 * 30000);
    expect(words(svg).length).toBeGreaterThan(20);
    expect(words(svg).length).toBeLessThan(40);
  });
  it('shows data bars, icons and sparklines, and no number under Show Bar Only', () => {
    const wb = book(({ sheet: s }) => {
      s.setInput(0, 0, '4'); s.setInput(1, 0, '9'); s.setInput(0, 1, '4'); s.setInput(1, 1, '9');
      s.condFormats = [{ id: 1, ranges: [{ r1: 0, c1: 0, r2: 1, c2: 0 }], rule: { kind: 'bar', color: '#638ec6', barOnly: true } }, { id: 2, ranges: [{ r1: 0, c1: 1, r2: 1, c2: 1 }], rule: { kind: 'icons', set: 'arrows' } }] as never;
    });
    const svg = svgOf(wb);
    expect(words(svg)).toEqual(['4', '9']);
    expect(svg.match(/<linearGradient id="[^"]*"/g)).toHaveLength(2);
    expect(new Set([...svg.matchAll(/ id="([^"]*)"/g)].map((m) => m[1])).size).toBe([...svg.matchAll(/ id="/g)].length);
    expect(svg.match(/<polygon /g)).toHaveLength(2);
  });
  it('has no gridlines when they are turned off, nor round a cell with a fill', () => {
    const wb = book(({ sheet: s }) => { s.setInput(0, 0, 'a'); s.setInput(2, 2, 'b'); s.patchStyle(one(1, 1), { fill: '#ffeeaa' }); });
    expect(svgOf(wb)).toContain('stroke="#d4d4d4"');
    expect(svgOf(wb)).toContain('M64.5 0V20');
    expect(svgOf(wb)).not.toContain('M64.5 20V40');
    wb.sheet.viewOpts = { gridlines: false };
    expect(svgOf(wb)).not.toContain('stroke="#d4d4d4"');
  });
  it('shows conditional formatting, a format\'s color, strikethrough, an indent and turned text', () => {
    const wb = book(({ sheet: s }) => {
      s.setInput(0, 0, '-5'); s.patchStyle(one(0, 0), { numFmt: '0;[Red]-0' });
      s.setInput(1, 0, 'old'); s.patchStyle(one(1, 0), { strike: true, indent: 1 });
      s.setInput(2, 0, 'up'); s.patchStyle(one(2, 0), { rotate: 90 });
      s.setInput(3, 0, '9');
      s.condFormats = [{ id: 1, ranges: [one(3, 0)], rule: { kind: 'cells', op: 'gt', value: 5, look: { fill: '#c6efce' } } }];
    });
    const svg = svgOf(wb);
    expect(svg).toMatch(/fill="#f[^"]*"[^>]*>-5</i);
    expect(svg).toMatch(/<text x="12" [^>]*line-through[^>]*>old</);
    expect(svg).toContain('fill="#c6efce"');
    expect(svg).toMatch(/rotate\(-90 [^>]*>up</);
  });
  it('shows a table style\'s look', () => {
    const wb = book(({ sheet: s }) => {
      s.setInput(0, 0, 'Entry'); s.setInput(1, 0, '1');
      s.tables = [{ id: 1, name: 'Table1', range: { r1: 0, c1: 0, r2: 1, c2: 0 }, header: true, style: 'TableStyleMedium2', columns: ['Entry'], bandedRows: true }] as never;
    });
    const want = wb.sheet.shownStyleAt(0, 0);
    expect(want?.fill).toBeTruthy();
    expect(svgOf(wb)).toContain(`fill="${want!.fill}"`);
  });
});

describe('A number wider than its column in an embedded workbook\'s picture', () => {
  const svgFor = (input: string, numFmt?: string) => {
    const wb = new Workbook();
    wb.edit('fill', () => { wb.sheet.setInput(0, 0, input); if (numFmt) wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt }); });
    return strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes);
  };
  const shown = (svg: string) => />([^<]+)<\/text>/.exec(svg)![1];
  it('loses decimals, never its first digits', () => {
    expect(shown(svgFor('3141592.654'))).toMatch(/^31415(93|92\.\d{1,2})$/);
    expect(Number(shown(svgFor('-3141592.654')))).toBeCloseTo(-3141593, -2);
  });
  it('is #### in a format of its own', () => {
    expect(shown(svgFor('3141592.654', '0.000'))).toMatch(/^#+$/);
    expect(shown(svgFor('3.14', '0.000'))).toBe('3.140');
  });
});

describe('New Comment beside a character of two code units', () => {
  const emoji = '\u{1F9EA}', x = '\u{1D465}';
  it('takes the whole character', () => {
    expect(commentSpan(`word ${emoji}`, 7, 7)).toEqual([5, 7]);
    expect(commentSpan(emoji, 0, 0)).toEqual([0, 2]);
    expect(commentSpan(`a ${x}${x}1`, 4, 4)).toEqual([2, 7]);
    const runs = markComment([{ text: `word ${emoji}` }], ...commentSpan(`word ${emoji}`, 7, 7)!, 1);
    expect(runs.map((r) => r.text)).toEqual(['word ', emoji]);
  });
  it('takes a character of several code points whole: a family, an emoji shown in color, a letter with its accent', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}', heart = '\u2764\uFE0F', accent = 'e\u0301';
    for (const ch of [family, heart]) expect(commentSpan(`ok ${ch}`, 3 + ch.length, 3 + ch.length)).toEqual([3, 3 + ch.length]);
    // (also where the caret is inside it, and in a later paragraph)
    expect(commentSpan(`a\n${heart}`, 3, 3)).toEqual([2, 4]);
    expect(commentSpan(`a caf${accent}s b`, 7, 7)).toEqual([2, 8]);
  });
  it('still takes a word, one character, or nothing', () => {
    expect(commentSpan('ab cd', 1, 1)).toEqual([0, 2]);
    expect(commentSpan('a (', 3, 3)).toEqual([2, 3]);
    expect(commentSpan('(', 0, 0)).toEqual([0, 1]);
    expect(commentSpan('', 0, 0)).toBeNull();
  });
});

describe('Outline and a heading of two lines (Shift+Enter)', () => {
  const H: ParaStyle = { style: 'Heading1' };
  const HS: ParaStyle = { ...H, soft: true };
  const t = () => doc([{ text: 'Intro\nResults\nand more\nText\nEnd' }], [{}, H, HS, {}, H]);
  it('moves both lines, up and down', () => {
    const up = moveParas(t(), newOutline(), 1, 1, -1)!;
    expect(textOf(up.t)).toBe('Results\nand more\nIntro\nText\nEnd');
    expect(up.t.paras.map((p) => !!p.soft)).toEqual([false, true, false, false, false]);
    // (another paragraph steps over both)
    expect(textOf(moveParas(t(), newOutline(), 3, 3, -1)!.t)).toBe('Intro\nText\nResults\nand more\nEnd');
    expect(textOf(moveParas(t(), newOutline(), 0, 0, 1)!.t)).toBe('Results\nand more\nIntro\nText\nEnd');
  });
  it('folds from the first line, which has the only mark', () => {
    const o = foldHeadings(t(), newOutline(), 1, 1, true);
    expect(o.collapsed).toEqual([1]);
    expect([...hiddenParas(t(), o)]).toEqual([3]);
    expect(outlineMarks(t(), newOutline()).map((m) => [m.para, m.kind])).toEqual([[0, 'body'], [1, 'open'], [3, 'body'], [4, 'empty']]);
    expect([...hiddenParas(t(), { ...newOutline(), level: 1 })]).toEqual([0, 3]);
  });
  it('is dragged and changed in level whole', () => {
    const m = moveHeading(t(), 1, 5)!;
    expect(textOf(m.t)).toBe('Intro\nEnd\nResults\nand more\nText');
    expect(m.t.paras.map((p) => p.style)).toEqual([undefined, 'Heading1', 'Heading1', 'Heading1', undefined]);
    expect(changeLevel(t(), newOutline(), 1, 1, 'demote').paras.map((p) => p.style)).toEqual([undefined, 'Heading2', 'Heading2', undefined, 'Heading1']);
  });
  it('is not split by a section break that stays at its place', () => {
    const page = newDocument().page;
    const s = doc([{ text: 'One\ntwo\nThree' }], [{}, soft, { section: { kind: 'nextPage', page } as never }]);
    const moved = moveParas(s, newOutline(), 2, 2, -1)!;
    expect(textOf(moved.t)).toBe('Three\nOne\ntwo');
    expect(moved.t.paras.map((p) => !!p.section)).toEqual([false, true, false]);
  });
});

describe('Sections and paragraphs of two lines moved', () => {
  const kinds = (t: DocText) => t.paras.map((p) => (p.section as { kind?: string } | undefined)?.kind);
  const cont = { ...(section as object), kind: 'continuous' } as never;
  it('keeps both of two section breaks next to each other', () => {
    const t = doc([{ text: 'X\nY\nHead\nsecond' }], [{}, { section }, { section: cont }, soft]);
    const up = moveParas(moveParas(t, newOutline(), 2, 2, -1)!.t, newOutline(), 1, 1, -1)!.t;
    expect([textOf(up), kinds(up)]).toEqual(['Head\nsecond\nX\nY', [undefined, undefined, 'nextPage', 'continuous']]);
    const h = doc([{ text: 'X\nY\nHead\nsecond' }], [{}, { section }, { section: cont, style: 'Heading1' }, { ...soft, style: 'Heading1' }]);
    expect(kinds(moveHeading(h, 2, 0)!.t)).toEqual([undefined, undefined, 'nextPage', 'continuous']);
  });
  it('keeps both where only the paragraphs before have room for them', () => {
    const t = doc([{ text: 'H\nh\nX\nY' }], [{ style: 'Heading1' }, { ...soft, style: 'Heading1' }, { section, style: 'Heading1' }, { section: cont, style: 'Heading1' }]);
    const m = moveHeading(t, 0, 4)!.t;
    expect([textOf(m), kinds(m)]).toEqual(['X\nY\nH\nh', [undefined, 'nextPage', 'continuous', undefined]]);
  });
  it('leaves a break where no paragraph moved, also at a line after a line break', () => {
    const t = doc([{ text: 'A\nB\nC\nD' }], [{}, { ...soft, section }, {}, {}]);
    const m = moveParas(t, newOutline(), 3, 3, -1)!.t;
    expect([textOf(m), kinds(m), m.paras.map((p) => !!p.soft)]).toEqual(['A\nB\nD\nC', [undefined, 'nextPage', undefined, undefined], [false, true, false, false]]);
  });
  it('moves a chapter title of two lines that starts a section whole', () => {
    const H: ParaStyle = { style: 'Heading1' };
    const t = doc([{ text: 'Intro\nText\nChapter\ntitle\nBody' }], [H, {}, { ...H, section }, { ...H, ...soft }, {}]);
    expect(headingsOf(t).map((h) => [h.para, h.text])).toEqual([[0, 'Intro'], [2, 'Chapter title']]);
    expect(outlineMarks(t, newOutline()).map((m) => m.para)).toEqual([0, 1, 2, 4]);
    const m = moveHeading(t, 2, 0)!.t;
    expect([textOf(m), m.paras.findIndex((p) => p.section)]).toEqual(['Chapter\ntitle\nBody\nIntro\nText', 2]);
  });
});

describe('New Style from a paragraph', () => {
  it('leaves the paragraph\'s own settings on it', () => {
    const own: ParaStyle = { indentRight: 20, linePt: 14, lineRule: 'exact', keepLines: true, noWidow: true, rtl: true };
    const { t, id } = newParaStyle(doc([{ text: 'Text' }], [own]), 'Mine', 0, {});
    expect(t.paras[0]).toMatchObject({ ...own, style: id });
    expect(t.styles[id]).toMatchObject({ keepLines: true, noWidow: true, rtl: true });
  });
});

describe('Go To Field', () => {
  it('counts form fields, indexes, tables of authorities and SI fields', () => {
    const objects = { 1: { kind: 'form', type: 'text' }, 2: { kind: 'index' }, 3: { kind: 'toa', cat: 0 }, 4: { kind: 'si', what: 'yield', key: 'a', text: '95%' }, 5: { kind: 'field', code: 'hidden' } } as unknown as DocText['objects'];
    const t = doc([1, 2, 3, 4, 5].map((id) => objectRun(id, {})), [{}], { objects });
    expect(placesOf('field', t, null)).toEqual([0, 1, 2, 3]);
  });
});

describe('Go To and things in table cells', () => {
  it('goes to the table for a note, equation or picture in it, numbered as they are shown', () => {
    const note = (text: string): DocObject => ({ kind: 'note', runs: [{ text }] });
    const inner = table([[{ runs: [objectRun(5, {})] }]]);
    const objects = { 1: note('a'), 2: { kind: 'table', table: table([[{ runs: [objectRun(3, {})] }, { runs: [objectRun(4, {}), objectRun(6, {})] }]]) }, 3: note('b'), 4: { kind: 'table', table: inner }, 5: { kind: 'math', src: 'x' }, 6: { kind: 'picture', src: '', w: 1, h: 1 }, 7: note('c') } as unknown as DocText['objects'];
    const t = doc([{ text: 'ab' }, objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nend' }, objectRun(7, {})], [{}, {}, {}], { objects });
    expect(placesOf('footnote', t, null)).toEqual([2, 4, 9]);
    expect(goToOffset('footnote', '3', t, null, 0)).toBe(9);
    expect(placesOf('equation', t, null)).toEqual([4]);
    expect(placesOf('graphic', t, null)).toEqual([4]);
  });
});

describe('Go To Comment', () => {
  it('counts each comment once, also one inside another', () => {
    const t = doc([{ text: 'A ' }, { text: 'long ', cmt: '1' }, { text: 'word', cmt: '1,2' }, { text: ' here', cmt: '1' }, { text: ' and ' }, { text: 'last', cmt: '3' }], [{}]);
    expect(placesOf('comment', t, null)).toEqual([2, 7, 21]);
  });
});

describe('The Navigation pane\'s search', () => {
  it('finds words in footnotes, endnotes and text boxes, in their place', () => {
    const objects = { 1: { kind: 'note', runs: [{ text: 'dried over silica' }] }, 2: { kind: 'textbox', runs: [{ text: 'Silica gel' }], w: 100, float: {} }, 3: { kind: 'note', end: true, runs: [{ text: 'silica' }] }, 9: { kind: 'note', runs: [{ text: 'silica, not in the text' }] } } as unknown as DocText['objects'];
    const t = doc([{ text: 'a' }, objectRun(2, {}), objectRun(1, {}), { text: ' silica' }, objectRun(3, {})], [{}], { objects });
    const hits = searchDocument(t, 'silica') as { box?: { id: number; kind: string }; start: number; match: string }[];
    expect(hits.map((h) => [h.box?.kind, h.box?.id, h.start])).toEqual([['textbox', 2, 0], ['footnote', 1, 11], [undefined, undefined, 4], ['endnote', 3, 0]]);
  });
});

describe('Protection and the headers\' pictures and boxes', () => {
  const pic = (over: object = {}): DocObject => ({ kind: 'picture', src: 'data:,', w: 10, h: 10, ...over } as DocObject);
  const t0 = doc([{ text: 'Body' }], [{}], { objects: { 1: pic(), 2: { kind: 'textbox', runs: [{ text: 'Lab' }], w: 50, float: {} } as unknown as DocObject }, hf: { ...newDocument().hf, bodies: { header: { runs: [objectRun(1, {}), objectRun(2, {})] } } }, protect: { edit: 'readOnly' } });
  it('turns away a change to one', () => {
    expect(allowedEdit(t0, { ...t0, objects: { ...t0.objects, 1: pic({ look: { shadow: 'soft' } }) } })).toBe(false);
    expect(allowedEdit(t0, { ...t0, objects: { ...t0.objects, 2: { ...t0.objects[2], runs: [{ text: 'Other' }] } as DocObject } })).toBe(false);
    expect(allowedEdit(t0, { ...t0 })).toBe(true);
  });
});

describe('Convert Text to Table after a page break', () => {
  it('keeps the page break before the table, and back', () => {
    const t = doc([{ text: 'Cover\na\tb\nend' }], [{}, { pageBreak: true }, {}]);
    const got = textToTable(t, 1, 1, { sep: 'tab', width: 400 });
    expect(got.t.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
    expect(tableToText(got.t, got.id, 'tab')!.t.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
  });
});

describe('Convert Text to Table and back', () => {
  const N = paraFromStyle(newDocument().styles.Normal, {});
  it('keeps bullets, styles, indents and spacing', () => {
    const paras: ParaStyle[] = [{ ...N, list: 'bullet' }, { ...N, style: 'Caption', spaceAfter: 3 }, { ...N, indent: 24, spaceBefore: 5, align: 'center' }];
    const got = textToTable(doc([{ text: 'one\ntwo\nthree' }], paras), 0, 2, { sep: 'para', cols: 1, width: 400 });
    expect(cellOf(got.t, got.id, 0).paras).toEqual([{ list: 'bullet' }]);
    expect(cellOf(got.t, got.id, 1).paras![0]).toMatchObject({ style: 'Caption', spaceAfter: 3 });
    expect(cellOf(got.t, got.id, 2).paras![0]).toEqual({ indent: 24, spaceBefore: 5 });
    const back = tableToText(got.t, got.id, 'para')!.t;
    expect(back.paras.slice(0, 3)).toEqual(paras);
  });
  it('keeps the numbers of a numbered list as they were', () => {
    const list: ParaStyle = { ...N, list: 'number' };
    const got = textToTable(doc([{ text: 'zero\none\ttwo\nthree\tfour' }], [list, list, list]), 1, 2, { sep: 'tab', width: 400 });
    const markers = [0, 1].map((r) => listMarkers(cellOf(got.t, got.id, r).paras!)[0]);
    expect(markers).toEqual(['2.', '3.']);
    // (the second cell had no number of its own)
    expect(cellOf(got.t, got.id, 0, 1).paras).toBeUndefined();
    expect(tableToText(got.t, got.id, 'tab')!.t.paras.slice(0, 3)).toEqual([list, list, list]);
  });
  it('keeps a centered or left paragraph so, with tabs too', () => {
    for (const align of ['center', undefined] as const) {
      const got = textToTable(doc([{ text: 'a\tb' }], [{ ...N, align }]), 0, 0, { sep: 'tab', width: 400 });
      expect(tableToText(got.t, got.id, 'tab')!.t.paras[0].align).toBe(align);
    }
  });
  it('gives each paragraph of a cell its own settings', () => {
    const t = doc([objectRun(1, {})], [{}], { objects: { 1: { kind: 'table', table: table([[{ runs: [{ text: 'a\nb' }], paras: [{ style: 'Heading2' }, { list: 'bullet' }] }, { runs: [{ text: 'c' }] }]]) } } });
    const back = tableToText(t, 1, 'tab')!.t;
    expect(textOf(back)).toBe('a\nb\tc');
    expect(back.paras).toMatchObject([{ style: 'Heading2' }, { ...N, list: 'bullet' }]);
  });
});

describe('Telling an SVG picture', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it('goes by the file\'s root, not a drawing inside it', () => {
    const page = '<!DOCTYPE html><html><body><svg width="16" height="16"></svg><p>Text</p></body></html>';
    expect(pictureMime('page.html', bytes(page))).toBeNull();
    expect(pictureMime('notes.txt', bytes('Use <svg > here'))).toBeNull();
    expect(pictureMime('x', bytes('<?xml version="1.0"?><!-- a --><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe('image/svg+xml');
    expect(pictureMime('x', bytes('\uFEFF<svg width="1"></svg>'))).toBe('image/svg+xml');
    expect(pictureMime('drawing.svg', bytes('junk <svg width="1"></svg>'))).toBe('image/svg+xml');
  });
});

