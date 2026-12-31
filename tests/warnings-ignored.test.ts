// @vitest-environment jsdom
//
// Ignored warnings and types turned off for a file: what an ignored warning lasts through and what brings it
// back, and that both are kept by every kind of file. (Textbook structures; no chemistry value is checked.)
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { StructureChecks } from '../src/chem/warnings';
import { fixWarning, ignoreWarnings, restoreWarnings, type Found } from '../src/warnings/drawing';
import { structureFound } from '../src/ui/mode-problems';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, runStyleOf } from '../src/document/document';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { plainMeasure } from '../src/chem/reaction';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);

/** A carbon at (x, 100) with five carbons on it: too many bonds. */
function crowded(doc: Doc, x = 100): number {
  let id = 0;
  doc.edit('Draw', () => {
    id = doc.addAtom(x, 100).id;
    for (let i = 0; i < 5; i++) doc.addBond(id, doc.addAtom(x + 14.4 * Math.cos(i * 1.257), 100 + 14.4 * Math.sin(i * 1.257)).id);
  });
  return id;
}
const listed = (doc: Doc, checks = new StructureChecks(doc)): Found[] => { checks.update(); return structureFound(doc, checks.list('list')); };
const types = (doc: Doc) => listed(doc).map((x) => x.f.type).sort();
function ignoreAll(doc: Doc, which: (x: Found) => boolean = () => true): void {
  const checks = new StructureChecks(doc), list = listed(doc, checks).filter(which);
  expect(list.length).toBeGreaterThan(0);
  doc.edit('Ignore Warnings', () => ignoreWarnings(doc, list, (kind, id) => (kind === 'caption' ? [] : checks.foundOn(kind, id))));
}
const saved = (doc: Doc) => readCdxml(writeCdxml(doc)).doc;

describe('an ignored warning', () => {
  it('stays ignored when the structure is moved, colored, saved, reopened, or copied', () => {
    const doc = new Doc(), id = crowded(doc);
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
    ignoreAll(doc);
    expect(types(doc)).toEqual([]);
    doc.edit('Move', () => { for (const a of [...doc.atoms.values()]) doc.updateAtom(a.id, { x: a.x * 1.5 + 40, y: a.y * 1.5, color: '#0000ff' }); });
    expect(types(doc)).toEqual([]);
    expect(types(saved(saved(doc)))).toEqual([]);
    const other = new Doc();
    other.edit('Paste', () => { other.addAtom(500, 500); insertDrawing(other, extractDrawing(doc, null), { x: 100, y: 100 }); });
    expect(types(other)).toEqual([]);
    doc.undo(); doc.undo();
    expect(doc.atoms.get(id)!.ignored).toBeUndefined();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it.each([
    ['another charge', (d: Doc, id: number) => d.updateAtom(id, { charge: -1 })],
    ['another element', (d: Doc, id: number) => d.updateAtom(id, { z: 7 })],
    ['another bond', (d: Doc, id: number) => { d.addBond(id, d.addAtom(100, 60).id); }],
    ['another bond order', (d: Doc, id: number) => d.updateBond(d.adj.get(id)![0], { order: 2 })],
    ['another neighbor', (d: Doc, id: number) => { const b = d.bonds.get(d.adj.get(id)![0])!; d.updateAtom(b.a1 === id ? b.a2 : b.a1, { z: 9 }); }],
  ] as const)('comes back with %s, and is ignored again when that is undone', (_n, change) => {
    const doc = new Doc(), id = crowded(doc);
    ignoreAll(doc);
    doc.edit('Change', () => change(doc, id));
    expect(types(doc)).toContain('structure.too-many-bonds');
    doc.undo();
    expect(types(doc)).toEqual([]);
  });

  it('is not taken along by something elsewhere in the drawing', () => {
    const doc = new Doc();
    crowded(doc);
    ignoreAll(doc);
    crowded(doc, 400);
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it('is one of two on the same atom, and the other stays; other programs are told only once both are ignored', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Isotope', () => doc.updateAtom(id, { isotope: 99 }));
    expect(types(doc)).toEqual(['structure.isotope', 'structure.too-many-bonds']);
    ignoreAll(doc, (x) => x.f.type === 'structure.isotope');
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
    expect(writeCdxml(doc)).not.toContain('IgnoreWarnings="yes"');
    expect(types(saved(doc))).toEqual(['structure.too-many-bonds']);
    ignoreAll(doc);
    expect(writeCdxml(doc)).toContain('IgnoreWarnings="yes"');
    expect(types(saved(doc))).toEqual([]);
  });

  it('from an older version or another program covers everything on the atom, now and later', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Old', () => doc.updateAtom(id, { ignoreWarnings: true }));
    const back = saved(doc);
    expect(types(back)).toEqual([]);
    const at = [...back.atoms.values()].find((a) => a.ignoreWarnings)!;
    expect(at.ignored).toBeUndefined();
    back.edit('Isotope', () => back.updateAtom(at.id, { isotope: 99, charge: 1 }));
    expect(types(back)).toEqual([]);
  });

  it('comes back alone from Restore, the others on the atom staying ignored', () => {
    const doc = new Doc(), id = crowded(doc);
    doc.edit('Old', () => doc.updateAtom(id, { isotope: 99, ignoreWarnings: true }));
    const checks = new StructureChecks(doc);
    checks.update();
    const all = structureFound(doc, checks.ignored());
    expect(all.map((x) => x.f.type).sort()).toEqual(['structure.isotope', 'structure.too-many-bonds']);
    doc.edit('Restore', () => restoreWarnings(doc, all.filter((x) => x.f.type === 'structure.isotope'), (k, i) => (k === 'caption' ? [] : checks.foundOn(k, i))));
    expect(types(doc)).toEqual(['structure.isotope']);
  });
});

describe('a type turned off for a file', () => {
  const OFF = ['structure.too-many-bonds', 'type.of-a-newer-version'];
  it('is kept by CDXML, and a file with nothing ignored or off has no trace of it', () => {
    const doc = new Doc();
    crowded(doc);
    expect(writeCdxml(doc)).not.toMatch(/warnings off|warnings ignored|IgnoreWarnings/);
    doc.edit('Turn Off Warning', () => doc.setStyle({ ...doc.style, warningsOff: OFF }));
    expect(types(doc)).toEqual([]);
    const back = saved(saved(doc));
    expect(back.style.warningsOff).toEqual(OFF);
    expect(types(back)).toEqual([]);
    doc.undo();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });

  it('is not carried into another file with a copy', () => {
    const doc = new Doc();
    crowded(doc);
    doc.edit('Turn Off Warning', () => doc.setStyle({ ...doc.style, warningsOff: OFF }));
    const other = new Doc();
    other.edit('Paste', () => insertDrawing(other, extractDrawing(doc, null), { x: 100, y: 100 }));
    expect(other.style.warningsOff).toBeUndefined();
    expect(types(other)).toEqual(['structure.too-many-bonds']);
  });

  it('is kept by .pptx, .docx and .xlsx, and is one step for Undo', async () => {
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    d.setWarningsOff(OFF, 'Turn Off Warning');
    const opts: PptxOptions = { async picture(x) { const b = x.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
    const slide = new Doc();
    crowded(slide);
    const deck = readPptx(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, opts));
    expect(deck.master.drawing?.warningsOff).toEqual(OFF);

    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setStructure(0, 0, slide.contents()));
    wb.setWarningsOff(OFF, 'Turn Off Warning');
    expect((await readXlsx(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => PNG }))).book.drawingStyle.warningsOff).toEqual(OFF);
    wb.undo();
    expect(wb.drawingStyle.warningsOff).toBeUndefined();

    const base = newDocument(), n = runStyleOf(base.styles.Normal);
    const t = { ...base, runs: [objectRun(1, n), { ...n, text: '\n' }], objects: { 1: { kind: 'drawing' as const, contents: slide.contents() } }, drawingStyle: { ...(base.drawingStyle ?? slide.style), warningsOff: OFF } };
    const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    expect((await readDocx(await writeDocx(t as never, deps))).doc.drawingStyle?.warningsOff).toEqual(OFF);
  });
});

describe('the fixes', () => {
  const only = (doc: Doc) => { const l = listed(doc); expect(l).toHaveLength(1); return l[0]; };
  it('add the + of a nitrogen with four bonds', () => {
    const doc = new Doc();
    let n = 0;
    doc.edit('Draw', () => { n = doc.addAtom(100, 100, 7).id; for (const [x, y] of [[86, 100], [114, 100], [100, 86], [100, 114]]) doc.addBond(n, doc.addAtom(x, y).id); });
    const f = only(doc);
    doc.edit('Add + Charge', () => { fixWarning(doc, f, plainMeasure(doc)); });
    expect(doc.atoms.get(n)!.charge).toBe(1);
    expect(types(doc)).toEqual([]);
    doc.undo();
    expect(types(doc)).toEqual(['structure.too-many-bonds']);
  });
  it('turn a bond on its own into a line in its place', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(120, 110).id); doc.addBond(doc.addAtom(300, 100).id, doc.addBond(doc.addAtom(312, 107).id, doc.addAtom(324, 100).id).a1); });
    const f = listed(doc).find((x) => x.f.type === 'structure.lone-bond')!;
    expect(f).toBeDefined();
    let made: { shape: number } | null = null;
    doc.edit('Change to Line', () => { made = fixWarning(doc, f, plainMeasure(doc)); });
    expect(doc.shapes.get(made!.shape)).toMatchObject({ kind: 'line', x1: 100, y1: 100, x2: 120, y2: 110 });
    expect(doc.atoms.size).toBe(3);
  });
});

describe('an isocyanide on a metal', () => {
  it('drawn M–C≡N–R, without its charges, is not flagged; the same nitrogen elsewhere is', () => {
    // (the usual way to draw a metal isocyanide complex: IUPAC Red Book 2005, IR-10.2)
    const draw = (z: number) => { const d = new Doc(); d.edit('Draw', () => { const m = d.addAtom(100, 100, z).id, c = d.addAtom(114, 100).id, n = d.addAtom(128, 100, 7).id, r = d.addAtom(142, 100).id; d.addBond(m, c); d.addBond(c, n, 3); d.addBond(n, r); }); return types(d); };
    expect(draw(26)).toEqual([]);
    expect(draw(6)).toEqual(['structure.too-many-bonds']);
  });
});
