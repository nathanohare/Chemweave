// @vitest-environment jsdom
//
// Drawing tables, batch 11 (b): structures follow their cells when rows or columns are put in or taken
// out; tables and curves a save rewrites keep their group and stacking place; closed curves open
// closed; custom cell borders survive editing a cell's text; merged cells have no line through them.

import { describe, expect, it } from 'vitest';
import { Doc, type Entity, type TableData } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { deleteColumn, deleteRow, emptyTable, insertColumn, insertRow, layoutTable, setPart, tableRules } from '../src/table';
import { tableBorders } from '../src/io/cdxml-table';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { isPathId } from '../src/design/geo';
import { refitTableFigures } from '../src/editor/table-figs';
import { arialWidth } from '../src/text-metrics';

const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));

/** An edit followed by the refit, as the editor runs it when each change finishes. */
function change(doc: Doc, f: () => void): void {
  doc.edit('change', () => {
    f();
    const before = new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before);
    refitTableFigures(doc, before, plainMeasure(doc), layoutOf);
  });
}

/** A 3 by 3 table with a two-atom structure dropped in the middle of the cell at row 1, column 1. */
function tableWithStructure() {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const t = { ...emptyTable(3, 3, 10), align: ['center', 'center', 'center'] as ('center')[] };
  const lay = layoutOf(t);
  let tid = 0, a = 0, b = 0;
  doc.edit('build', () => {
    tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
    a = doc.addAtom(300, 300, 6).id; b = doc.addAtom(300 + L, 300, 6).id;
    doc.addBond(a, b, 1);
  });
  const cell = { x: (lay.xs[1] + lay.xs[2]) / 2, y: (lay.ys[1] + lay.ys[2]) / 2 };
  change(doc, () => doc.moveAtoms(new Set([a, b]), cell.x - (300 + L / 2), cell.y - 300));
  return { doc, tid, a, b };
}

/** Which cell the structure is in now, by where its middle is against the table's layout. */
function cellOf(doc: Doc, tid: number, a: number, b: number): { r: number; c: number } {
  const s = doc.shapes.get(tid)!;
  const lay = layoutOf(s.table!);
  const x = (doc.atoms.get(a)!.x + doc.atoms.get(b)!.x) / 2 - s.x1;
  const y = (doc.atoms.get(a)!.y + doc.atoms.get(b)!.y) / 2 - s.y1;
  const c = lay.xs.findIndex((v, i) => x >= v && x < lay.xs[i + 1]);
  const r = lay.ys.findIndex((v, i) => y >= v && y < lay.ys[i + 1]);
  return { r, c };
}

describe('Insert Row Above in a drawing table (#352)', () => {
  const cases: [string, (t: TableData) => TableData, { r: number; c: number }][] = [
    ['Insert Row Above', (t) => insertRow(t, 1), { r: 2, c: 1 }],
    ['Insert Row Below', (t) => insertRow(t, 2), { r: 1, c: 1 }],
    ['Insert Column Left', (t) => insertColumn(t, 1), { r: 1, c: 2 }],
    ['Insert Column Right', (t) => insertColumn(t, 2), { r: 1, c: 1 }],
    ['Delete Row above the structure', (t) => deleteRow(t, 0), { r: 0, c: 1 }],
    ['Delete Column before the structure', (t) => deleteColumn(t, 0), { r: 1, c: 0 }],
  ];
  for (const [name, op, want] of cases) {
    it(`${name} keeps the structure in its own cell, with the room kept for it`, () => {
      const { doc, tid, a, b } = tableWithStructure();
      change(doc, () => doc.updateShape(tid, { table: op(doc.shapes.get(tid)!.table!) }));
      expect(cellOf(doc, tid, a, b)).toEqual(want);
      const rows = doc.shapes.get(tid)!.table!.rows;
      expect(rows[want.r][want.c].fig).toBeDefined();
      expect(rows.flat().filter((c) => c.fig).length).toBe(1);
    });
  }

  it('deletes a structure with the row it was in, in one undo step, and undo brings both back', () => {
    const { doc, tid, a, b } = tableWithStructure();
    const was = { x: doc.atoms.get(a)!.x, y: doc.atoms.get(a)!.y };
    change(doc, () => doc.updateShape(tid, { table: deleteRow(doc.shapes.get(tid)!.table!, 1) }));
    expect(doc.atoms.has(a)).toBe(false);
    expect(doc.atoms.has(b)).toBe(false);
    expect(doc.shapes.get(tid)!.table!.rows.length).toBe(2);
    expect(doc.undo()).toBe(true);
    expect(doc.shapes.get(tid)!.table!.rows.length).toBe(3);
    expect(doc.atoms.get(a)!.x).toBeCloseTo(was.x, 6);
    expect(doc.atoms.get(a)!.y).toBeCloseTo(was.y, 6);
    expect(doc.shapes.get(tid)!.table!.rows[1][1].fig).toBeDefined();
    // an unrelated change afterwards leaves it alone
    change(doc, () => doc.addAtom(900, 900, 8));
    expect(doc.atoms.get(a)!.x).toBeCloseTo(was.x, 6);
    expect(doc.atoms.get(a)!.y).toBeCloseTo(was.y, 6);
  });

  it('deletes a structure with the column it was in', () => {
    const { doc, tid, a } = tableWithStructure();
    change(doc, () => doc.updateShape(tid, { table: deleteColumn(doc.shapes.get(tid)!.table!, 1) }));
    expect(doc.atoms.has(a)).toBe(false);
    expect(doc.undo()).toBe(true);
    expect(doc.atoms.has(a)).toBe(true);
  });

  it('keeps a structure in a cell joined down when Delete Row takes the row the cell starts in', () => {
    const { doc, tid, a, b } = tableWithStructure();
    // the cell in row 1 is joined down over row 2
    change(doc, () => { const t = doc.shapes.get(tid)!.table!; doc.updateShape(tid, { table: { ...t, rows: t.rows.map((row, r) => (r === 1 ? row.map((c, k) => (k === 1 ? { ...c, rowSpan: 2 } : c)) : row)) } }); });
    change(doc, () => doc.updateShape(tid, { table: deleteRow(doc.shapes.get(tid)!.table!, 1) }));
    expect(doc.atoms.has(a)).toBe(true);
    expect(cellOf(doc, tid, a, b)).toEqual({ r: 1, c: 1 });
    expect(doc.shapes.get(tid)!.table!.rows[1][1].fig).toBeDefined();
  });

  it('keeps a structure in a cell joined across when Delete Column takes the column the cell starts in', () => {
    const { doc, tid, a, b } = tableWithStructure();
    change(doc, () => { const t = doc.shapes.get(tid)!.table!; doc.updateShape(tid, { table: { ...t, rows: t.rows.map((row, r) => (r === 1 ? row.map((c, k) => (k === 1 ? { ...c, span: 2 } : c)) : row)) } }); });
    change(doc, () => doc.updateShape(tid, { table: deleteColumn(doc.shapes.get(tid)!.table!, 1) }));
    expect(doc.atoms.has(a)).toBe(true);
    expect(cellOf(doc, tid, a, b)).toEqual({ r: 1, c: 1 });
  });

  it('follows the cell through two row changes made in one step', () => {
    const { doc, tid, a, b } = tableWithStructure();
    change(doc, () => doc.updateShape(tid, { table: insertRow(insertRow(doc.shapes.get(tid)!.table!, 0), 0) }));
    expect(cellOf(doc, tid, a, b)).toEqual({ r: 3, c: 1 });
  });
});

// ---------------------------------------------------------------- saving and opening again

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');
const names = (e: Element) => Array.from(e.children).map((k) => k.nodeName + (k.getAttribute('id') ? '#' + k.getAttribute('id') : ''));

/** A drawing with a table (and a title when asked) grouped with a rectangle, written as CDXML. */
function groupedTableFile(title = false): string {
  const doc = new Doc();
  const t = { ...emptyTable(2, 2, 10), ...(title ? { title: [{ text: 'Table 1. Example' }] } : {}) };
  const lay = layoutOf(t);
  doc.edit('build', () => {
    doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 160, y2: 140 } as never);
    doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t, grp: 1 });
    doc.addShape({ kind: 'rect', x1: 200, y1: 0, x2: 260, y2: 40, grp: 1 } as never);
    doc.addShape({ kind: 'rect', x1: 0, y1: 200, x2: 60, y2: 240 } as never);
  });
  return writeCdxml(doc);
}

/** The table's text in its first cell changed, as typing in it does, and the drawing saved. */
function editedAndSaved(doc: Doc): string {
  const tid = [...doc.shapes.values()].find((s) => s.kind === 'table')!.id;
  doc.edit('Edit Table', () => doc.updateShape(tid, { table: setPart(doc.shapes.get(tid)!.table!, { r: 0, c: 0 }, { runs: [{ text: 'Entry' }] }) }));
  return writeCdxml(doc);
}

describe('A table or curve a save rewrites keeps its group and stacking place (#214)', () => {
  for (const title of [false, true]) {
    it(`keeps a table${title ? ' with a title' : ''} grouped with another object when opened, edited, saved and opened again`, () => {
      const first = readCdxml(groupedTableFile(title)).doc;
      const members = (d: Doc) => {
        const t = [...d.shapes.values()].find((s) => s.kind === 'table')!;
        const r = [...d.shapes.values()].filter((s) => s.kind === 'graphic' || s.kind === 'rect').find((s) => s.grp !== undefined);
        return { t, r };
      };
      expect(members(first).t.grp).toBeDefined();
      expect(members(first).t.grp).toBe(members(first).r?.grp);
      const again = readCdxml(editedAndSaved(first)).doc;
      expect(members(again).t.grp).toBeDefined();
      expect(members(again).t.grp).toBe(members(again).r?.grp);
      // and the ungrouped rectangles stayed out of it
      expect([...again.shapes.values()].filter((s) => s.grp === undefined && s.kind !== 'table').length).toBe(2);
    });
  }

  it('keeps the stacking number a file gave a table with a title when its text is edited', () => {
    const file = groupedTableFile(true).replace(/<group id="(\d+)">(<t |<table )/, (_m, id: string, next: string) => `<group id="${id}" Z="7">${next}`);
    // (a table group of its own, outside any other group, as ChemDraw keeps one)
    const doc = readCdxml(withTableGroupAlone(file)).doc;
    const out = parse(editedAndSaved(doc));
    const g = Array.from(out.querySelectorAll('group')).find((x) => x.querySelector(':scope > table'))!;
    expect(g.getAttribute('Z')).toBe('7');
  });

  it('keeps a closed curve in its group, at its place, when text is added to it', () => {
    const doc = readCdxml(curveFile('CurveType="1"')).doc;
    const curve = [...doc.shapes.values()].find((s) => s.kind === 'geo')!;
    expect(curve.grp).toBeDefined();
    doc.edit('Add Text', () => doc.updateShape(curve.id, { text: { runs: [{ text: 'A' }] } }));
    const out = parse(writeCdxml(doc));
    const g = out.querySelector('group[id="9"]')!;
    // (the shape's group of curves took the curve's place between the two graphics)
    expect(Array.from(g.children).map((k) => k.nodeName)).toEqual(['graphic', 'group', 'graphic']);
    expect(out.querySelector('page > curve')).toBeNull();
    const back = readCdxml(writeCdxml(doc)).doc;
    const grouped = [...back.shapes.values()].filter((s) => s.grp !== undefined);
    expect(grouped.length).toBe(3);
    expect(new Set(grouped.map((s) => s.grp)).size).toBe(1);
  });

  it('puts a curve of a structure (a perspective ring\'s ellipse) that gets text on the page, so shape and text are still there when opened again', () => {
    const pts = '0 0 0 0 0 0 40 0 40 0 40 0 40 40 40 40 40 40 0 40 0 40 0 40';
    const file = '<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1" BoundingBox="0 0 300 300"><fragment id="2">'
      + '<n id="10" p="10 10"/><n id="11" p="40 10"/><b id="12" B="10" E="11"/>'
      + `<curve id="4" BoundingBox="0 0 40 40" CurvePoints="${pts}" CurveType="1"/></fragment></page></CDXML>`;
    const doc = readCdxml(file).doc;
    const curve = [...doc.shapes.values()].find((x) => x.kind === 'geo')!;
    expect(curve).toBeDefined();
    doc.edit('Add Text', () => doc.updateShape(curve.id, { text: { runs: [{ text: 'Ring' }] } }));
    const text = writeCdxml(doc);
    expect(parse(text).querySelector('fragment group')).toBeNull();
    const back = readCdxml(text).doc;
    const shape = [...back.shapes.values()].find((x) => x.kind === 'geo');
    expect(shape?.text?.runs.map((r) => r.text).join('')).toBe('Ring');
  });

  it('takes two grouped tables out of their group when they are ungrouped', () => {
    const doc = new Doc();
    const lay = layoutOf(emptyTable(2, 2, 10));
    doc.edit('build', () => {
      doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: emptyTable(2, 2, 10), grp: 1 });
      doc.addShape({ kind: 'table', x1: 0, y1: 100, x2: lay.width, y2: 100 + lay.height, table: emptyTable(2, 2, 10), grp: 1 });
    });
    const opened = readCdxml(writeCdxml(doc)).doc;
    const tables = [...opened.shapes.values()];
    expect(tables.every((x) => x.grp !== undefined)).toBe(true);
    opened.edit('Ungroup', () => { for (const x of tables) opened.updateShape(x.id, { grp: undefined, grpPath: undefined }); });
    const text = writeCdxml(opened);
    expect([...readCdxml(text).doc.shapes.values()].every((x) => x.grp === undefined)).toBe(true);
    expect(parse(text).querySelector('page > group')).toBeNull();
  });

  it('keeps the stacking number when a title is taken off a table, or put on one', () => {
    const titled = new Doc();
    const tt = { ...emptyTable(2, 2, 10), title: [{ text: 'Table 1. Example' }] };
    const tl = layoutOf(tt);
    titled.edit('build', () => { titled.addShape({ kind: 'table', x1: 0, y1: 0, x2: tl.width, y2: tl.height, table: tt }); });
    const grouped = readCdxml(writeCdxml(titled).replace('<group id=', '<group Z="7" id=')).doc;
    const tid = [...grouped.shapes.values()].find((x) => x.kind === 'table')!.id;
    grouped.edit('Remove Title', () => grouped.updateShape(tid, { table: { ...grouped.shapes.get(tid)!.table!, title: undefined } }));
    expect(parse(writeCdxml(grouped)).querySelector('page > table')?.getAttribute('Z')).toBe('7');

    const doc = new Doc();
    const lay = layoutOf(emptyTable(2, 2, 10));
    doc.edit('build', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: emptyTable(2, 2, 10) }); });
    const dom = parse(writeCdxml(doc));
    dom.querySelector('table')!.setAttribute('Z', '5');
    const bare = readCdxml(new XMLSerializer().serializeToString(dom)).doc;
    const id = [...bare.shapes.values()][0].id;
    bare.edit('Add Title', () => bare.updateShape(id, { table: { ...bare.shapes.get(id)!.table!, title: [{ text: 'Table 1. Example' }] } }));
    expect(parse(writeCdxml(bare)).querySelector('page > group')?.getAttribute('Z')).toBe('5');
  });

  it('keeps a table in its place among the objects on the page', () => {
    const doc = readCdxml(groupedTableFile()).doc;
    const before = names(parse(writeCdxml(doc)).querySelector('page')!);
    const after = names(parse(editedAndSaved(doc)).querySelector('page')!);
    expect(after).toEqual(before);
  });
});

/** A file with a table (with a title) as the only member of the group it is in, so it is the table's own group, with a Z of its own. */
function withTableGroupAlone(file: string): string {
  const dom = parse(file);
  const g = Array.from(dom.querySelectorAll('group')).find((x) => x.querySelector(':scope > table'))!;
  const inner = g.querySelector(':scope > group') ?? g;
  // lift the table and its title out of the user's group into a group of their own, at the page level
  const own = dom.createElement('group');
  own.setAttribute('id', '77');
  own.setAttribute('Z', '7');
  for (const k of Array.from(g.children)) if (k.nodeName === 'table' || (k.nodeName === 't' && k.querySelector('objecttag'))) own.appendChild(k);
  g.parentNode!.insertBefore(own, g);
  void inner;
  return new XMLSerializer().serializeToString(dom);
}

/** A group of a graphic, a curve (with the given CurveType and attributes) and another graphic, between two graphics on the page. */
function curveFile(attrs: string): string {
  const pts = '0 0 0 0 0 0 40 0 40 0 40 0 40 40 40 40 40 40 0 40 0 40 0 40';
  return `<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1" BoundingBox="0 0 300 300">`
    + '<graphic id="3" GraphicType="Rectangle" BoundingBox="100 100 160 140" RectangleType="Plain"/>'
    + '<group id="9"><graphic id="2" GraphicType="Rectangle" BoundingBox="200 0 260 40" RectangleType="Plain"/>'
    + `<curve id="4" BoundingBox="0 0 40 40" CurvePoints="${pts}" ${attrs}/>`
    + '<graphic id="6" GraphicType="Rectangle" BoundingBox="200 60 260 100" RectangleType="Plain"/></group>'
    + '<graphic id="5" GraphicType="Rectangle" BoundingBox="0 200 60 240" RectangleType="Plain"/></page></CDXML>';
}

describe('A closed curve opens closed (#214)', () => {
  const closed = (file: string) => {
    const doc = readCdxml(file).doc;
    const s = [...doc.shapes.values()].find((x) => x.kind === 'geo');
    return { doc, s, isClosed: !!s && isPathId(s.geo) };
  };
  it('opens a curve that says Closed with no closed bit in its CurveType as closed', () => {
    expect(closed(curveFile('CurveType="0" Closed="yes"')).isClosed).toBe(true);
  });
  it('opens a filled curve as closed', () => {
    expect(closed(curveFile('CurveType="0" FillType="Solid"')).isClosed).toBe(true);
    expect(closed(curveFile('CurveType="0" Closed="yes" FillType="Solid"')).s?.filled).toBe(true);
  });
  it('keeps it closed through a save and opening again', () => {
    const { doc, s } = closed(curveFile('CurveType="0" Closed="yes"'));
    doc.edit('Move', () => doc.updateShape(s!.id, { x1: s!.x1 + 5, x2: s!.x2 + 5 }));
    const out = parse(writeCdxml(doc));
    expect(out.querySelector('curve')!.getAttribute('Closed')).toBe('yes');
    expect(closed(writeCdxml(doc)).isClosed).toBe(true);
  });
  it('opens a curve that says Closed="1" as closed', () => {
    expect(closed(curveFile('CurveType="0" Closed="1"')).isClosed).toBe(true);
  });
  it('leaves a curve that is open and has no fill open', () => {
    expect(closed(curveFile('CurveType="0"')).isClosed).toBe(false);
  });
});

describe('Custom cell border widths survive editing the cell\'s text (#214)', () => {
  it('writes the same border widths after the text of a cell, a joined cell and the title are edited', () => {
    const t0 = { ...emptyTable(3, 3, 10), lines: 'grid' as const };
    t0.rows[1][0] = { ...t0.rows[1][0], span: 2, runs: [{ text: 'Joined' }] };
    const doc = new Doc();
    const lay = layoutOf(t0);
    doc.edit('build', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: { ...t0, title: [{ text: 'Title' }] } }); });
    const dom = parse(writeCdxml(doc));
    dom.querySelector('table page border[Side="top"]')!.setAttribute('LineWidth', '3.5');
    const opened = readCdxml(new XMLSerializer().serializeToString(dom)).doc;
    const tid = [...opened.shapes.values()][0].id;
    for (const part of [{ r: 0, c: 0 }, { r: 1, c: 0 }, 'title'] as const) {
      opened.edit('Edit Table', () => opened.updateShape(tid, { table: setPart(opened.shapes.get(tid)!.table!, part, { runs: [{ text: 'Changed' }] }) }));
      const back = readCdxml(writeCdxml(opened)).doc;
      expect([...back.shapes.values()][0].table!.edges?.[0][0].top).toBe(3.5);
    }
  });
});

describe('Merged cells have no line through them (#214)', () => {
  /** A 3 by 3 table, its top left four cells joined into one. */
  const merged = (lines: TableData['lines'], head = 1): TableData => {
    const t = { ...emptyTable(3, 3, 10), lines, head };
    t.rows[0][0] = { ...t.rows[0][0], span: 2, rowSpan: 2 };
    return t;
  };
  it('draws no line inside a cell joined across and down (grid lines)', () => {
    const t = merged('grid');
    const lay = layoutOf(t);
    for (const l of tableRules(t, lay)) {
      const inside = (x: number, y: number) => x > lay.xs[0] + 0.01 && x < lay.xs[2] - 0.01 && y > lay.ys[0] + 0.01 && y < lay.ys[2] - 0.01;
      expect(inside((l.x1 + l.x2) / 2, (l.y1 + l.y2) / 2)).toBe(false);
    }
  });
  it('saves no border inside a joined cell for ChemDraw', () => {
    const b = tableBorders(merged('grid'), 1);
    expect(b[1][1].left).toBe(0);
    expect(b[1][0].right).toBe(0);
    expect(b[0][1].left).toBe(0);
    expect(b[1][1].top).toBe(0);
    expect(b[0][0].right).toBe(0);
    expect(b[0][0].bottom).toBe(0);
    expect(b[1][0].bottom).toBe(1);
    // the cell's outside is still ruled
    expect(b[0][0].left).toBe(1);
    expect(b[1][1].right).toBe(1);
  });
  it('draws no rule under the headings through a cell joined across that line', () => {
    const t = merged('acs', 1);
    const lay = layoutOf(t);
    const y = lay.ys[1];
    const across = tableRules(t, lay).filter((l) => l.y1 === y && l.y2 === y);
    // the rule under the heading starts after the joined cell (two columns wide) on its right
    expect(across.every((l) => l.x1 >= lay.xs[2] - 0.01)).toBe(true);
    expect(tableBorders(t, 1)[0][0].bottom).toBe(0);
  });
  it('puts the rule under a joined heading at the bottom of the joined cell, not through it', () => {
    for (const head of [2, 3]) {
      const t = { ...emptyTable(4, 3, 10), lines: 'acs' as const, head };
      t.rows[0][0] = { ...t.rows[0][0], span: 2, rowSpan: 2 };
      const b = tableBorders(t, 1);
      expect(b[0][0].bottom).toBe(0);
      expect(b[0][1].bottom).toBe(0);
      // (the rule the joined cell's bottom has: the one under the headings, or the short one under a heading joined across)
      expect(b[1][0].bottom).toBe(1);
      const rules = tableRules(t, layoutOf(t));
      const lay = layoutOf(t);
      expect(rules.some((l) => l.y1 === lay.ys[1] && l.y2 === lay.ys[1])).toBe(false);
    }
  });
  for (const cols of [2, 3]) {
    it(`reads back an ACS table whose first heading cell is joined across and down, with ${cols} columns, as it was`, () => {
      const t = { ...emptyTable(3, cols, 10), lines: 'acs' as const, head: 1 };
      t.rows[0][0] = { ...t.rows[0][0], span: 2, rowSpan: 2 };
      const doc = new Doc();
      const lay = layoutOf(t);
      doc.edit('build', () => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }); });
      const back = [...readCdxml(writeCdxml(doc)).doc.shapes.values()][0].table!;
      expect(back.lines).toBe('acs');
      expect(back.head).toBe(1);
      expect(back.edges).toBeUndefined();
    });
  }
});
